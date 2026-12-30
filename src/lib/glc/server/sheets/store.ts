import { and, eq, getTableColumns, inArray, isNull, or, type SQL } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import * as v from 'valibot';
import {
	columnsOf,
	formatCell,
	parseCell,
	type Cell,
	type Column,
	type ListedRow,
	type Option,
	type RefName,
	type Row,
	type RowError,
	type ScreenDef,
	type SheetDef,
	type UploadPreview,
	type UploadSheets
} from '../../sheets/types.js';
import { chunk, writeAudit, type Change, type Transaction } from '../audit.js';
import {
	entryFilter,
	getContext,
	lockDraft,
	personFilter,
	requireDraft,
	requireVersion,
	staleDrafts,
	throwUserError,
	UserError,
	type Context,
	type VersionInfo
} from '../context.js';
import { throwDbError } from '../db-error.js';
import { guard } from '../guard.js';
import { db } from '../db/index.js';
import * as schema from '../db/schema.js';
import { loadRefs, type RefId, type Refs } from './refs.js';

/**
 * Giriş sayfalarının sunucu tarafı: listeleme, tek satır kaydetme, silme ve XLSX yükleme aynı doğrulamadan geçer.
 * Bir sayfa çoğunlukla yalnızca tanımı ve tablosuyla yazılır; ek denetim `prepare`, ek bilgi kolonu `decorate` ile verilir.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Values = Record<string, any>;
export type DbRow = Values & { id: number | string };

export interface Parsed {
	line: number;
	/** Var olan kaydın kimliği; yeni satırda undefined */
	id?: number | string;
	values: Values;
}

export interface PrepareArgs {
	ctx: Context;
	refs: Refs;
	/** Güncellenen kayıt */
	existing?: DbRow;
	/** Yüklemenin bütün satırları boyunca ortak yer (sıra üretme, önbellek) */
	memo: Map<string, unknown>;
	/** Dosyadan mı geldi? */
	upload: boolean;
}

export interface Store {
	def: SheetDef;
	table: PgTable & { id: PgColumn; versionId?: PgColumn };
	/** Versiyona bağlı mı? Değilse bütün versiyonların ortak tanımıdır. */
	versioned: boolean;
	/** Tablonun bu sayfaya düşen kısmı */
	where?: SQL;
	/** Eklenen satırın sabit alanları */
	constants?: Values;
	/** Kullanıcının kapsamı neye göre uygulanır? */
	scoped?: 'person' | 'entry';
	/** `prepare`'in ihtiyaç duyduğu ek başvurular */
	refs?: RefName[];
	/** Değerleri tamamlar ve satır denetimi yapar */
	prepare?: (values: Values, args: PrepareArgs) => RowError[] | void | Promise<RowError[] | void>;
	/** Yüklemeden önce bir kez: `memo`'yu doldurur */
	before?: (args: PrepareArgs) => Promise<void>;
	/** Bilgi kolonları ve kayıttan farklı gösterilen hücreler */
	decorate?: (cells: Row, record: DbRow, refs: Refs, ctx: Context) => void;
	/** Kayda başka tablolardan alan ekler (listede ve değişiklik karşılaştırmasında kullanılır) */
	enrich?: (records: DbRow[], ctx: Context) => Promise<void>;
	/** Tabloya bire bir yazılmayan sayfa: kaydetmenin tamamı */
	write?: (tx: Transaction, rows: { create: Parsed[]; update: (Parsed & { existing: DbRow })[] }, ctx: Context) => Promise<void>;
	/** Satır silme yerine alan boşaltma gibi özel silme */
	remove?: (tx: Transaction, records: DbRow[], ctx: Context) => Promise<void>;
	/** Elle değiştirilen satıra yazılan alanlar (kontrol bekliyor işareti kalkar) */
	touched?: Values;
}

export interface ScreenStore {
	def: ScreenDef;
	stores: Record<string, Store>;
}

export const screenStore = (def: ScreenDef, stores: Record<string, Omit<Store, 'def'>>): ScreenStore => ({
	def,
	stores: Object.fromEntries(def.sheets.map((s) => [s.key, { ...stores[s.key], def: s }]))
});

// ------------------------------------------------------------------ Remote fonksiyonların parametreleri

const cellSchema = v.nullable(v.union([v.pipe(v.string(), v.maxLength(4_000)), v.pipe(v.number(), v.finite()), v.boolean()]));
const cellsSchema = v.record(v.pipe(v.string(), v.maxLength(60)), cellSchema);
const sheetKey = v.pipe(v.string(), v.maxLength(60));
const versionId = v.nullable(v.pipe(v.number(), v.integer()));
const rowId = v.pipe(v.string(), v.maxLength(40));

export const rowSchema = v.object({ versionId, sheet: sheetKey, id: v.nullable(rowId), cells: cellsSchema });
export const removeSchema = v.object({ versionId, sheet: sheetKey, ids: v.pipe(v.array(rowId), v.minLength(1), v.maxLength(20_000)) });
export const uploadSchema = v.object({
	versionId,
	sheets: v.record(sheetKey, v.pipe(v.array(v.object({ line: v.number(), cells: cellsSchema })), v.maxLength(20_000)))
});
export const approveSchema = v.object({ versionId, sheet: sheetKey, ids: v.pipe(v.array(rowId), v.maxLength(20_000)) });
export type ApproveArgs = v.InferOutput<typeof approveSchema>;
export type RowArgs = v.InferOutput<typeof rowSchema>;
export type RemoveArgs = v.InferOutput<typeof removeSchema>;
export type UploadArgs = v.InferOutput<typeof uploadSchema>;

// ------------------------------------------------------------------ Okuma

const storeOf = (screen: ScreenStore, key: string): Store => {
	const store = Object.hasOwn(screen.stores, key) ? screen.stores[key] : undefined;
	if (!store) throw new UserError('Sayfa bulunamadı.');
	return store;
};

const refNames = (store: Store): RefName[] => [...store.def.columns.flatMap((c) => (c.ref ? [c.ref] : [])), ...(store.refs ?? [])];

export async function readRecords(store: Store, ctx: Context, ids?: (string | number)[]): Promise<DbRow[]> {
	const { table } = store;
	const filters: (SQL | undefined)[] = [store.where];
	if (store.versioned) {
		if (!ctx.version) return [];
		filters.push(eq(table.versionId!, ctx.version.id));
	}
	if (store.scoped === 'entry') filters.push(entryFilter(ctx.scope));
	if (store.scoped === 'person') filters.push(personScopeOf(table, ctx));
	if (ids) filters.push(inArray(table.id, ids));
	return (await db
		.select()
		.from(table as PgTable)
		.where(and(...filters))) as DbRow[];
}

function personScopeOf(table: Store['table'], ctx: Context): SQL | undefined {
	const filter = personFilter(ctx.scope);
	if (!filter) return undefined;
	const { persons } = schema;
	const column = (getTableColumns(table as PgTable) as Record<string, PgColumn>).personId ?? table.id;
	const visible = inArray(column, db.select({ id: persons.id }).from(persons).where(filter));
	// Kişisi boş olabilen tabloda (fazla mesai ağırlıkları) göreve yazılan satır bütün versiyonundur, herkese görünür
	return column.notNull ? visible : or(isNull(column), visible);
}

function toCells(store: Store, columns: Column[], record: DbRow, refs: Refs, ctx: Context): ListedRow {
	const cells: Row = {};
	for (const c of columns) {
		const raw = c.group ? record[c.group]?.[c.key.slice(1)] : record[c.key];
		if (c.type === 'ref') cells[c.key] = raw === null || raw === undefined ? null : (refs[c.ref!]?.labels.get(raw as RefId) ?? '?');
		else if (c.type === 'refs') cells[c.key] = ((raw as RefId[] | null) ?? []).flatMap((x) => refs[c.ref!]?.labels.get(x) ?? []).join('; ') || null;
		else cells[c.key] = formatCell(c, raw);
	}
	if ('personName' in cells) cells.personName = refs.personNames.get(record.personId) ?? null;
	store.decorate?.(cells, record, refs, ctx);
	return { ...cells, id: String(record.id) };
}

export interface ScreenData {
	version: VersionInfo | null;
	/** Sayfa anahtarı → versiyona bağlı mı? Bir ekranda ikisi birlikte olabilir (yasal tutarlar). */
	versioned: Record<string, boolean>;
	/** Sayfa anahtarı → ortak tanımsa ya da versiyon taslaksa true */
	editable: Record<string, boolean>;
	rows: Record<string, ListedRow[]>;
	options: Partial<Record<RefName, Option[]>>;
}

export async function loadScreen(screen: ScreenStore): Promise<ScreenData> {
	try {
		const ctx = await getContext();
		const stores = Object.values(screen.stores);
		const [refs, ...lists] = await Promise.all([loadRefs(ctx, stores.flatMap(refNames)), ...stores.map((s) => readRecords(s, ctx))]);
		await Promise.all(stores.map((s, i) => (lists[i].length ? s.enrich?.(lists[i], ctx) : undefined)));
		const { personNames: _, ...tables } = refs;
		return {
			version: ctx.version,
			versioned: Object.fromEntries(stores.map((s) => [s.def.key, s.versioned])),
			editable: Object.fromEntries(stores.map((s) => [s.def.key, !s.versioned || ctx.version?.status === 'draft'])),
			rows: Object.fromEntries(
				stores.map((s, i) => {
					const columns = columnsOf(s.def, ctx.version);
					return [s.def.key, lists[i].map((r) => toCells(s, columns, r, refs, ctx))];
				})
			),
			options: Object.fromEntries(Object.entries(tables).map(([k, t]) => [k, t!.options]))
		};
	} catch (err) {
		throwUserError(err);
		throwDbError(err);
	}
}

// ------------------------------------------------------------------ Doğrulama

const COMPANY_REFS: RefName[] = ['organizations', 'costCenters'];

function resolveRef(c: Column, name: string, refs: Refs, company: string | undefined): { value: RefId } | { error: string; params: Record<string, string> } {
	const table = refs[c.ref!]!;
	const text = name.trim();
	let id = company && COMPANY_REFS.includes(c.ref!) ? (table.find(`${text} | ${company}`) ?? table.find(text)) : table.find(text);
	// Excel sayı gibi görünen kodun başındaki sıfırları atar
	if (id === undefined && c.ref === 'persons' && /^\d+$/.test(text)) {
		const padded = [...Array(8).keys()].map((n) => table.find(text.padStart(n + 1, '0'))).filter((x) => x != null);
		if (new Set(padded).size === 1) id = padded[0];
	}
	if (id === undefined) return { error: 'Tanımlı değil: {value}', params: { value: text } };
	if (id === null) return { error: 'Birden çok kayıt var, "{value} | Şirket" biçiminde yazın.', params: { value: text } };
	return { value: id };
}

export function parseRow(columns: Column[], cells: Row, refs: Refs): { values: Values; errors: RowError[] } {
	const values: Values = {};
	const errors: RowError[] = [];
	const companyColumn = columns.find((c) => c.ref === 'companies');
	const company = companyColumn && cells[companyColumn.key] != null ? String(cells[companyColumn.key]) : undefined;
	for (const c of columns) {
		if (c.type === 'info') continue;
		const raw: Cell = cells[c.key] ?? null;
		const blank = raw === null || (typeof raw === 'string' && raw.trim() === '');
		const fail = (message: string, params?: Record<string, string | number>) => errors.push({ column: c.key, message, params });
		let value: unknown = null;
		if (blank) {
			if (c.required) fail('Zorunlu alan.');
			if (c.type === 'bool' && typeof c.initial === 'boolean') value = c.initial;
			if (c.type === 'refs') value = [];
		} else if (c.type === 'ref') {
			const r = resolveRef(c, String(raw), refs, company);
			if ('error' in r) fail(r.error, r.params);
			else value = r.value;
		} else if (c.type === 'refs') {
			const ids: RefId[] = [];
			for (const name of String(raw).split(';')) {
				if (!name.trim()) continue;
				const r = resolveRef(c, name, refs, company);
				if ('error' in r) fail(r.error, r.params);
				else if (!ids.includes(r.value)) ids.push(r.value);
			}
			value = ids;
		} else {
			const r = parseCell(c, raw);
			if ('error' in r) fail(r.error, r.params);
			else value = r.value;
		}
		if (c.group) {
			values[c.group] ??= {};
			if (value !== null) values[c.group][c.key.slice(1)] = value;
		} else values[c.key] = value;
	}
	return { values, errors };
}

const keyOf = (keys: string[], values: Values) => JSON.stringify(keys.map((k) => values[k] ?? null));
const sameValue = (a: unknown, b: unknown) => JSON.stringify(sorted(a) ?? null) === JSON.stringify(sorted(b) ?? null);
const sorted = (x: unknown): unknown =>
	x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x;

interface Checked {
	store: Store;
	create: Parsed[];
	update: (Parsed & { existing: DbRow })[];
	same: number;
	errors: (RowError & { line: number })[];
}

/** Satırları okur, eşleştirir ve denetler; hiçbir şey yazmaz */
async function checkRows(
	store: Store,
	ctx: Context,
	refs: Refs,
	rows: { line: number; id?: string | null; cells: Row }[],
	upload: boolean,
	memo = new Map<string, unknown>()
): Promise<Checked> {
	const columns = columnsOf(store.def, ctx.version);
	const existing = await readRecords(store, ctx);
	await store.enrich?.(existing, ctx);
	const byId = new Map(existing.map((r) => [String(r.id), r]));
	const { keys } = store.def;
	const byKey = new Map(keys ? existing.map((r) => [keyOf(keys, r), r]) : []);
	memo.set('records', existing);
	const out: Checked = { store, create: [], update: [], same: 0, errors: [] };
	const seen = new Map<string, number>();
	await store.before?.({ ctx, refs, memo, upload });

	for (const row of rows) {
		const { values, errors } = parseRow(columns, row.cells, refs);
		const fail = (e: RowError) => out.errors.push({ ...e, line: row.line });
		errors.forEach(fail);
		if (errors.length) continue;

		// "No" kolonu dışa aktarılan satırın kimliğidir; yoksa doğal anahtarla eşleşir
		const wanted = row.id ?? (row.cells._id === null || row.cells._id === undefined ? undefined : String(row.cells._id));
		let current = wanted === undefined ? undefined : byId.get(wanted);
		if (wanted !== undefined && !current) {
			fail({ column: '', message: 'Kayıt bulunamadı ya da silinmiş (No: {value}).', params: { value: wanted } });
			continue;
		}
		const args: PrepareArgs = { ctx, refs, existing: current, memo, upload };
		if (keys && !current) args.existing = current = byKey.get(keyOf(keys, values));
		const problems = await store.prepare?.(values, args);
		if (problems?.length) {
			problems.forEach(fail);
			continue;
		}
		if (keys) {
			const key = keyOf(keys, values);
			const other = byKey.get(key);
			if (other && other !== current) {
				fail({ column: keys.at(-1)!, message: 'Bu kayıt zaten var.' });
				continue;
			}
			if (seen.has(key)) {
				fail({ column: keys.at(-1)!, message: 'Dosyada aynı kayıt birden çok kez var (satır {line}).', params: { line: seen.get(key)! } });
				continue;
			}
			seen.set(key, row.line);
		}
		if (!current) out.create.push({ line: row.line, values });
		else if (Object.entries(values).every(([k, x]) => sameValue(x, current[k]))) out.same++;
		else out.update.push({ line: row.line, id: current.id, values, existing: current });
	}
	return out;
}

async function write(tx: Transaction, checked: Checked, ctx: Context, extra: Values = {}): Promise<void> {
	const { store, create, update } = checked;
	if (store.write) return store.write(tx, checked, ctx);
	const saved: { before?: DbRow; after: DbRow }[] = [];
	const base = { ...store.constants, ...(store.versioned ? { versionId: ctx.version!.id } : {}), ...extra };
	const table = store.table as PgTable;
	for (const part of chunk(create, 1_000)) {
		const rows = (await tx
			.insert(table)
			.values(part.map((p) => ({ ...base, ...p.values })))
			.returning()) as DbRow[];
		for (const after of rows) saved.push({ after });
	}
	for (const { id, values, existing } of update) {
		const [after] = (await tx
			.update(table)
			.set({ ...values, ...store.touched })
			.where(eq(store.table.id, id))
			.returning()) as DbRow[];
		if (!after) throw new UserError('Kayıt bu sırada silinmiş. Sayfayı yenileyin.');
		saved.push({ before: existing, after });
	}
	await writeAudit(tx, table, saved as Change[], ctx.userId);
}

async function openForWrite(tx: Transaction, stores: Store[], ctx: Context): Promise<void> {
	if (stores.some((s) => s.versioned)) await lockDraft(tx, ctx.version!.id);
	if (stores.some((s) => !s.versioned)) await staleDrafts(tx);
}

/** Kullanıcı başka sekmede versiyon değiştirdiyse yazma eski versiyona da yenisine de gitmez */
async function writeContext(stores: Store[], wanted: number | null): Promise<Context> {
	const ctx = await getContext();
	if (stores.some((s) => s.versioned) && requireVersion(ctx).id !== wanted)
		throw new UserError('Üzerinde çalıştığınız versiyon başka bir sekmede değişti. Sayfayı yenileyin.');
	return ctx;
}

// ------------------------------------------------------------------ Yazma

export type SaveResult = { errors: RowError[] };

/** Satırı kaydetmeden denetler; kaydedilecek değerleri döner */
export async function checkRow(screen: ScreenStore, args: RowArgs): Promise<{ store: Store; ctx: Context; errors: RowError[]; values: Values }> {
	const store = storeOf(screen, args.sheet);
	const ctx = await writeContext([store], args.versionId);
	const refs = await loadRefs(ctx, refNames(store));
	const { errors, create, update } = await checkRows(store, ctx, refs, [{ line: 0, id: args.id, cells: args.cells }], false);
	const [existing] = args.id === null ? [] : await readRecords(store, ctx, [args.id]);
	return { store, ctx, errors: errors.map(({ column, message, params }) => ({ column, message, params })), values: { ...existing, ...(create[0] ?? update[0])?.values } };
}

export function saveRow(screen: ScreenStore, args: RowArgs): Promise<SaveResult> {
	return guard(async () => {
		const store = storeOf(screen, args.sheet);
		const ctx = await writeContext([store], args.versionId);
		const refs = await loadRefs(ctx, refNames(store));
		const checked = await checkRows(store, ctx, refs, [{ line: 0, id: args.id, cells: args.cells }], false);
		if (checked.errors.length) return { errors: checked.errors.map(({ column, message, params }) => ({ column, message, params })) };
		if (args.id === null && checked.update.length + checked.same > 0) return { errors: [{ column: store.def.keys!.at(-1)!, message: 'Bu kayıt zaten var.' }] };
		// Kontrol bekleyen satır değiştirilmeden kaydedilirse de onaylanmış sayılır
		if (checked.same && args.id !== null && store.touched) {
			const [existing] = await readRecords(store, ctx, [args.id]);
			checked.update.push({ line: 0, id: existing.id, values: {}, existing });
		}
		await db.transaction(async (tx) => {
			await openForWrite(tx, [store], ctx);
			await write(tx, checked, ctx);
		});
		return { errors: [] };
	});
}

export function removeRows(screen: ScreenStore, args: RemoveArgs): Promise<void> {
	return guard(async () => {
		const store = storeOf(screen, args.sheet);
		const ctx = await writeContext([store], args.versionId);
		const records = await readRecords(store, ctx, args.ids);
		if (records.length === 0) return;
		await db.transaction(async (tx) => {
			await openForWrite(tx, [store], ctx);
			if (store.remove) return store.remove(tx, records, ctx);
			for (const part of chunk(records, 5_000))
				await tx.delete(store.table as PgTable).where(
					inArray(
						store.table.id,
						part.map((r) => r.id)
					)
				);
			await writeAudit(
				tx,
				store.table as PgTable,
				records.map((before) => ({ before }) as Change),
				ctx.userId
			);
		});
	});
}

/** İcmalden gelen, kontrol bekleyen girişler: seçilenler ya da (ids boşsa) sayfadaki bekleyenlerin hepsi onaylanır */
export function approveRows(screen: ScreenStore, args: ApproveArgs): Promise<number> {
	return guard(async () => {
		const store = storeOf(screen, args.sheet);
		if (!store.touched) throw new UserError('Bu sayfada onay yok.');
		const ctx = await writeContext([store], args.versionId);
		const records = (await readRecords(store, ctx, args.ids.length ? args.ids : undefined)).filter((r) => r.pending);
		if (records.length === 0) return 0;
		await db.transaction(async (tx) => {
			await openForWrite(tx, [store], ctx);
			for (const part of chunk(records, 5_000))
				await tx
					.update(store.table as PgTable)
					.set(store.touched!)
					.where(
						inArray(
							store.table.id,
							part.map((r) => r.id)
						)
					);
			await writeAudit(
				tx,
				store.table as PgTable,
				records.map((before) => ({ before, after: { ...before, ...store.touched } }) as Change),
				ctx.userId
			);
		});
		return records.length;
	});
}

/** Yüklemede sayfa sırası önemlidir: önce gelen sayfanın yeni kayıtları sonrakinde kullanılabilir (kodlar → eşleme) */
const uploadOrder = (screen: ScreenStore, sheets: UploadSheets) => {
	const order = Object.values(screen.stores).filter((s) => sheets[s.def.key]?.length);
	const provides = (s: Store) => ['accountCodes', 'budgetCodes', 'jobTypes', 'companies', 'persons', 'hires'].indexOf(s.def.key);
	return order.sort((a, b) => Number(provides(b) >= 0) - Number(provides(a) >= 0));
};

export function previewUpload(screen: ScreenStore, args: UploadArgs): Promise<UploadPreview> {
	return guard(() => runUpload(screen, args, false));
}
export function applyUpload(screen: ScreenStore, args: UploadArgs): Promise<UploadPreview> {
	return guard(() => runUpload(screen, args, true));
}

/**
 * Önizleme ile kayıt aynı denetimden geçer; önizleme hiçbir şey yazmaz. Aynı dosyada tanımlanan kodu kullanan satır da
 * geçerlidir (kodlar ve eşleme birlikte yüklenir). Hatalı satır varsa hiçbir satır kaydedilmez.
 */
async function runUpload(screen: ScreenStore, args: UploadArgs, commit: boolean): Promise<UploadPreview> {
	const stores = uploadOrder(screen, args.sheets);
	if (stores.length === 0) throw new UserError('Dosyada dolu satır yok.');
	const ctx = await writeContext(stores, args.versionId);
	// Kilitli versiyon önizlemede söylenir, kaydederken değil
	if (stores.some((s) => s.versioned)) requireDraft(requireVersion(ctx).status);
	const result: UploadPreview = { sheets: [], errors: [], notices: [] };
	// Zamanla sıralanır; aynı anda yapılan iki yükleme rastgele ekle ayrılır
	const batch = `${new Date().toISOString()}-${crypto.randomUUID().slice(0, 8)}`;
	const added = new Map<RefName, Set<string>>();
	// Sayfalar aynı önbelleği kullanır: iki sayfa aynı geçici sicili üretmesin
	const memo = new Map<string, unknown>([['uploadSheets', args.sheets]]);

	const checkedAll: Checked[] = [];
	for (const store of stores) {
		const refs = await loadRefs(ctx, refNames(store));
		// Bu dosyada tanımlanan ama henüz kaydedilmeyen kodlar
		for (const [name, labels] of added) for (const label of labels) if (refs[name] && refs[name]!.find(label) === undefined) refs[name]!.add(`new:${label}`, label);
		const checked = await checkRows(store, ctx, refs, args.sheets[store.def.key], true, memo);
		checkedAll.push(checked);
		const provides = store.def.key as RefName;
		const keyColumn = store.def.keys?.at(-1);
		if (keyColumn) added.set(provides, new Set(checked.create.map((r) => String(r.values[keyColumn]))));
		result.sheets.push({ key: store.def.key, create: checked.create.length, update: checked.update.length, same: checked.same });
		result.errors.push(...checked.errors.map((e) => ({ ...e, sheet: store.def.key })));
	}
	if (!commit || result.errors.length) return result;

	await db.transaction(async (tx) => {
		await openForWrite(tx, stores, ctx);
		for (const checked of checkedAll) {
			await linkNew(tx, checked);
			const hasBatch = 'batch' in getTableColumns(checked.store.table as PgTable);
			await write(tx, checked, ctx, hasBatch ? { batch, source: 'upload' } : {});
		}
	});
	return result;
}

/** 'new:kod' başvurularını, aynı transaction'da az önce eklenen kayıtların kimliğine çevirir */
async function linkNew(tx: Transaction, checked: Checked): Promise<void> {
	const pending = checked.store.def.columns.filter((c) => c.type === 'ref');
	const source: Partial<Record<RefName, { table: PgTable & { id: PgColumn }; label: PgColumn }>> = {
		accountCodes: { table: schema.accountCodes, label: schema.accountCodes.code },
		budgetCodes: { table: schema.budgetCodes, label: schema.budgetCodes.code }
	};
	for (const c of pending) {
		for (const row of [...checked.create, ...checked.update]) {
			const value = row.values[c.key];
			if (typeof value !== 'string' || !value.startsWith('new:')) continue;
			const from = source[c.ref!];
			if (!from) throw new UserError('Önce tanımları yükleyin: {value}', { value: value.slice(4) });
			const [found] = await tx
				.select({ id: from.table.id })
				.from(from.table)
				.where(eq(from.label, value.slice(4)));
			row.values[c.key] = found.id;
		}
	}
}
