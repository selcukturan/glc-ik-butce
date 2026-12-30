import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm';
import * as v from 'valibot';
import { prepareBudget } from '../engine/budget.js';
import { mulDiv } from '../engine/money.js';
import { dateToYm, daysIn, monthOf, yearOf, type YM } from '../engine/month.js';
import type { EngineEntry } from '../engine/types.js';
import { COMPARED, IGNORE, paidAmount, payrollColumns, payrollScreen, type PayrollPreview, type PayrollType } from '../sheets/payroll.js';
import { fold, type Column, type Option, type RefName, type Row, type ScreenDef } from '../sheets/types.js';
import { chunk, writeAudit, type Change, type Transaction } from './audit.js';
import { entryFilter, getContext, lockDraft, personFilter, requireDraft, requireVersion, UserError, type Context, type VersionInfo } from './context.js';
import { db } from './db/index.js';
import { absences, entries, paymentTypes, payrollColumns as savedColumns, persons } from './db/schema.js';
import { loadEngine } from './engine-input.js';
import { checkPerson } from './sheets/inputs.js';
import { INSURANCE_KINDS, loadRefs, type Refs } from './sheets/refs.js';
import { parseRow, type Values } from './sheets/store.js';
import { PERSON_COLUMNS } from '../sheets/definitions.js';

type Person = typeof persons.$inferSelect;
type NewEntry = typeof entries.$inferInsert;
const cell = v.nullable(v.union([v.pipe(v.string(), v.maxLength(2_000)), v.pipe(v.number(), v.finite()), v.boolean()]));

export const payrollUpload = v.object({
	versionId: v.number(),
	headers: v.pipe(v.array(v.pipe(v.string(), v.maxLength(300))), v.maxLength(300)),
	rows: v.pipe(v.array(v.object({ line: v.number(), cells: v.pipe(v.array(cell), v.maxLength(300)) })), v.minLength(1), v.maxLength(20_000)),
	/** Kullanıcının bu yüklemede seçtiği eşlemeler */
	mapping: v.record(v.pipe(v.string(), v.maxLength(300)), v.pipe(v.string(), v.maxLength(40)))
});
export type PayrollUpload = v.InferOutput<typeof payrollUpload>;

const PERSON_KEYS = new Set(PERSON_COLUMNS.map((c) => c.key));
const REFS = [...new Set(PERSON_COLUMNS.flatMap((c) => (c.ref ? [c.ref] : [])))];
/** Bütçe hesabının kullanmadığı ama planın istediği bilgi sütunları; boş kalan sayısı bildirilir */
const EXPECTED = [...COMPARED.map((c) => c.key), 'taxBase'];

const loadTypes = async (): Promise<(PayrollType & { prorated: boolean })[]> =>
	db
		.select({ id: paymentTypes.id, name: paymentTypes.name, group: paymentTypes.group, kind: paymentTypes.kind, prorated: paymentTypes.prorated })
		.from(paymentTypes)
		.orderBy(asc(paymentTypes.id));

/** Dosya başlığı → sütun: bu yüklemenin seçimi, saklanan eşleme, şablonun başlığı, ödeme türünün adı */
function resolveHeaders(headers: string[], chosen: Record<string, string>, saved: Map<string, string>, columns: Column[], types: PayrollType[]): Record<string, string> {
	const keys = new Set(columns.map((c) => c.key));
	const byHeader = new Map(columns.map((c) => [fold(c.header), c.key]));
	for (const t of types) if (!byHeader.has(fold(t.name))) byHeader.set(fold(t.name), `paid:${t.id}`);
	const out: Record<string, string> = {};
	for (const h of headers) {
		if (!h.trim()) continue;
		const wanted = chosen[h] ?? saved.get(fold(h)) ?? byHeader.get(fold(h)) ?? '';
		out[h] = wanted === IGNORE || keys.has(wanted) ? wanted : '';
	}
	return out;
}

interface Plan {
	preview: PayrollPreview;
	create: { values: Values; payroll: Record<string, number>; after: After }[];
	update: { existing: Person; values: Values; payroll: Record<string, number>; after: After }[];
}
interface After {
	entries: Omit<NewEntry, 'personId' | 'versionId'>[];
	absence: { reason: 'left' | 'unpaid_leave' | 'zero_wage'; startDate: string } | null;
}

const firstDay = (m: YM) => `${yearOf(m)}-${String(monthOf(m)).padStart(2, '0')}-01`;

/** Dosyadaki sicil; Excel'in attığı baştaki sıfırlar tamamlanır */
function findPerson(refs: Refs, code: string, company: string | null): number | null | undefined {
	const names = /^\d+$/.test(code) ? [code, ...Array.from({ length: 8 }, (_, n) => code.padStart(n + 1, '0'))] : [code];
	for (const n of names) {
		const id = (company ? refs.persons!.find(`${n} | ${company}`) : undefined) ?? refs.persons!.find(n);
		if (id !== undefined) return id as number | null;
	}
	return undefined;
}

async function plan(ctx: Context, version: VersionInfo, args: PayrollUpload): Promise<Plan> {
	const [types, saved, refs, existing, absent, old] = await Promise.all([
		loadTypes(),
		db.select().from(savedColumns),
		loadRefs(ctx, [...REFS, 'persons']),
		db
			.select()
			.from(persons)
			.where(and(eq(persons.versionId, version.id), personFilter(ctx.scope))),
		// Önceki icmalden gelenler yeniden yazılır; burada yalnızca elle girilenler
		db
			.select({ personId: absences.personId, startDate: absences.startDate, returnDate: absences.returnDate })
			.from(absences)
			.where(and(eq(absences.versionId, version.id), eq(absences.source, 'manual'))),
		db.$count(entries, and(eq(entries.versionId, version.id), eq(entries.source, 'payroll'), entryFilter(ctx.scope)))
	]);
	if (!types.some((t) => t.kind === 'wage')) throw new UserError('Önce "Temel ücret" ödeme türünü tanımlayın.');
	const columns = payrollColumns(types);
	const mapping = resolveHeaders(args.headers, args.mapping, new Map(saved.map((s) => [fold(s.header), s.target])), columns, types);
	const preview: PayrollPreview = {
		mapping,
		create: 0,
		update: 0,
		entries: 0,
		estimated: 0,
		replaced: old,
		onlyInFile: [],
		onlyInList: [],
		left: [],
		away: [],
		stillAway: [],
		blanks: [],
		errors: []
	};
	const out: Plan = { preview, create: [], update: [] };

	const byKey = new Map(columns.map((c) => [c.key, c]));
	const at = new Map<string, number>();
	args.headers.forEach((h, i) => {
		const key = mapping[h];
		if (!key || key === IGNORE) return;
		if (at.has(key)) preview.errors.push({ line: 0, column: key, message: 'Bu bilgiye birden çok sütun bağlı: {value}', params: { value: h } });
		else at.set(key, i);
	});
	const wage = types.find((t) => t.kind === 'wage')!;
	const needed = ['code', 'expectedDays', 'paidDays', `paid:${wage.id}`].filter((k) => !at.has(k));
	for (const k of needed)
		preview.errors.push({ line: 0, column: k, message: 'Zorunlu sütun dosyada yok ya da eşlenmedi: {value}', params: { value: byKey.get(k)!.header } });
	if (preview.errors.length) return out;

	const complete = PERSON_COLUMNS.every((c) => !c.required || at.has(c.key));
	const mapped = columns.filter((c) => at.has(c.key) && c.key !== 'remark');
	const personById = new Map(existing.map((p) => [p.id, p]));
	const away = new Set(absent.map((a) => a.personId));
	const start = firstDay(version.firstMonth);
	const awayAtStart = new Set(absent.filter((a) => a.startDate < start && (a.returnDate === null || a.returnDate > start)).map((a) => a.personId));
	const memo = new Map<string, unknown>();
	const seen = new Map<string, number>();
	const blanks = new Map<string, number>();

	for (const row of args.rows) {
		const cells: Row = Object.fromEntries([...at].map(([key, i]) => [key, row.cells[i] ?? null]));
		const text = (key: string) => (cells[key] === null || cells[key] === undefined ? '' : String(cells[key]).trim());
		const code = text('code');
		const fail = (column: string, message: string, params?: Record<string, string | number>) => preview.errors.push({ line: row.line, column, message, params });
		if (!code) {
			// Toplam satırı gibi sicilsiz satırlar kişi değildir
			if (text('name')) fail('code', 'Zorunlu alan.');
			continue;
		}
		const found = findPerson(refs, code, text('companyId') || null);
		if (found === null) {
			fail('code', 'Birden çok kayıt var, "{value} | Şirket" biçiminde yazın.', { value: code });
			continue;
		}
		const current = found === undefined ? undefined : personById.get(found);
		const who = `${code} ${current?.name ?? text('name')}`.trim();
		const duplicate = `${text('companyId')}/${current?.id ?? code}`;
		if (seen.has(duplicate)) {
			fail('code', 'Dosyada aynı kayıt birden çok kez var (satır {line}).', { line: seen.get(duplicate)! });
			continue;
		}
		seen.set(duplicate, row.line);
		if (!current && !complete) {
			preview.onlyInFile.push(who);
			continue;
		}

		// Var olan kişide boş hücre eski bilgiyi silmez; yeni kişide zorunlu alanlar aranır
		const used = mapped.filter((c) => !PERSON_KEYS.has(c.key) || !current || text(c.key) !== '');
		const { values, errors } = parseRow(used, cells, refs);
		errors.forEach((e) => preview.errors.push({ ...e, line: row.line }));
		if (errors.length) continue;
		const person = Object.fromEntries(Object.entries(values).filter(([k]) => PERSON_KEYS.has(k)));
		if (current) person.code = current.code;
		const merged = { ...current, ...person } as Values;
		const problems = await checkPerson(merged, { ctx, refs, existing: current, memo, upload: true });
		problems.forEach((e) => preview.errors.push({ ...e, line: row.line }));
		if (problems.length) continue;

		const payroll: Record<string, number> = {};
		for (const [k, x] of Object.entries(values)) if (!PERSON_KEYS.has(k) && typeof x === 'number') payroll[k] = x;
		if (values.net === true) payroll.wageIsNet = 1;
		for (const k of EXPECTED) if (payroll[k] === undefined) blanks.set(k, (blanks.get(k) ?? 0) + 1);
		const { expectedDays = 0, paidDays = 0 } = payroll;
		if (paidDays > expectedDays) {
			fail('paidDays', 'Ödenen gün, olması gereken günden çok olamaz.');
			continue;
		}
		const after: After = { entries: [], absence: null };
		const exit = merged.exitDate as string | null;
		const paidWage = payroll[`full:${wage.id}`] || payroll[`paid:${wage.id}`] || 0;
		if (exit && dateToYm(exit) < version.firstMonth) {
			after.absence = { reason: 'left', startDate: exit };
			preview.left.push(who);
		} else if (paidDays === 0 || paidWage === 0) {
			after.absence = { reason: paidDays === 0 ? 'unpaid_leave' : 'zero_wage', startDate: firstDay(version.lastPayrollMonth) };
			preview.away.push(who);
		} else after.entries = entriesOf(payroll, values.net === true, types, version.firstMonth);
		// Elle girilmiş bütçe dışı kaydı değiştirilmez
		if (current && away.has(current.id)) after.absence = null;
		if (current && after.entries.length && awayAtStart.has(current.id)) preview.stillAway.push(who);
		preview.entries += after.entries.length;
		preview.estimated += after.entries.filter((e) => e.estimated).length;
		Object.assign(person, { jobTypeId: merged.jobTypeId, partRatio: merged.partRatio });
		Object.assign(person, { taxBase: payroll.taxBase ?? null, carry1: payroll.carryOut ?? 0, carry2: 0 });
		if (current) out.update.push({ existing: current, values: person, payroll, after });
		else out.create.push({ values: person, payroll, after });
	}
	preview.create = out.create.length;
	preview.update = out.update.length;
	const inFile = new Set(out.update.map((u) => u.existing.id));
	preview.onlyInList = existing.filter((p) => !inFile.has(p.id) && !p.code.startsWith('YENI-')).map((p) => `${p.code} ${p.name}`);
	preview.blanks = [...blanks].map(([k, count]) => ({ header: byKey.get(k)!.header, count }));
	if (out.create.length + out.update.length === 0 && preview.errors.length === 0)
		preview.errors.push({ line: 0, column: '', message: 'Dosyadaki hiçbir kişi personel listesinde yok.' });
	return out;
}

/** Yinelenen ödemelerin 30 günlük tam tutarları. Tam tutar boşsa ödenen ÷ ödenen gün × olması gereken gün. */
function entriesOf(payroll: Record<string, number>, wageIsNet: boolean, types: (PayrollType & { prorated: boolean })[], startMonth: YM): After['entries'] {
	const { expectedDays, paidDays } = payroll;
	const out: After['entries'] = [];
	for (const t of types) {
		if (t.group !== 'recurring') continue;
		const base = { paymentTypeId: t.id, startMonth, pending: true, source: 'payroll' as const };
		if (t.kind === 'meal' && payroll.mealDaily) {
			out.push({ ...base, kind: 'meal', daily: true, net: true, amount: payroll.mealDaily });
			continue;
		}
		const paid = payroll[`paid:${t.id}`] ?? 0;
		const full = payroll[`full:${t.id}`];
		const convert = full === undefined && t.prorated && paidDays !== expectedDays;
		const amount = full ?? (convert ? mulDiv(paid, expectedDays, paidDays) : paid);
		if (amount <= 0) continue;
		const insurance = (INSURANCE_KINDS as readonly string[]).includes(t.kind);
		out.push({ ...base, kind: insurance ? 'insurance' : t.kind === 'meal' ? 'meal' : 'recurring', net: t.kind === 'wage' && wageIsNet, amount, estimated: convert });
	}
	return out;
}

async function writeContext(wanted: number): Promise<{ ctx: Context; version: VersionInfo }> {
	const ctx = await getContext();
	const version = requireVersion(ctx);
	if (version.id !== wanted) throw new UserError('Üzerinde çalıştığınız versiyon başka bir sekmede değişti. Sayfayı yenileyin.');
	return { ctx, version };
}

export async function previewPayroll(args: PayrollUpload): Promise<PayrollPreview> {
	const { ctx, version } = await writeContext(args.versionId);
	// Kilitli versiyon önizlemede söylenir, kaydederken değil
	requireDraft(version.status);
	return (await plan(ctx, version, args)).preview;
}

export async function applyPayroll(args: PayrollUpload): Promise<PayrollPreview> {
	const { ctx, version } = await writeContext(args.versionId);
	const { preview, create, update } = await plan(ctx, version, args);
	if (preview.errors.length) return preview;
	const versionId = version.id;
	await db.transaction(async (tx) => {
		await lockDraft(tx, versionId);
		await clearPayroll(tx, ctx, versionId, new Set(update.map((u) => u.existing.id)));
		const done: { id: number; after: After }[] = [];
		const people: Change[] = [];
		for (const part of chunk(create, 1_000)) {
			const rows = await tx
				.insert(persons)
				.values(part.map((c) => ({ ...(c.values as typeof persons.$inferInsert), versionId, payroll: c.payroll })))
				.returning();
			rows.forEach((after, i) => {
				people.push({ after });
				done.push({ id: after.id, after: part[i].after });
			});
		}
		for (const u of update) {
			const [after] = await tx
				.update(persons)
				.set({ ...u.values, payroll: u.payroll })
				.where(eq(persons.id, u.existing.id))
				.returning();
			people.push({ before: u.existing, after });
			done.push({ id: after.id, after: u.after });
		}
		await writeAudit(tx, persons, people, ctx.userId);
		const rows = done.flatMap((d) => d.after.entries.map((e): NewEntry => ({ ...e, versionId, personId: d.id })));
		const saved: Change[] = [];
		for (const part of chunk(rows, 1_000)) for (const after of await tx.insert(entries).values(part).returning()) saved.push({ after });
		await writeAudit(tx, entries, saved, ctx.userId);
		const gone = done.flatMap((d) => (d.after.absence ? [{ versionId, personId: d.id, source: 'payroll' as const, ...d.after.absence }] : []));
		const away: Change[] = [];
		for (const part of chunk(gone, 1_000)) for (const after of await tx.insert(absences).values(part).returning()) away.push({ after });
		await writeAudit(tx, absences, away, ctx.userId);
		// Seçilen eşlemeler sonraki yüklemede hazır gelir
		for (const [header, target] of Object.entries(args.mapping)) {
			if (!target) continue;
			await tx
				.insert(savedColumns)
				.values({ header: fold(header), target })
				.onConflictDoUpdate({ target: savedColumns.header, set: { target } });
		}
		await settleCarry(tx, ctx, version);
	});
	return preview;
}

/**
 * Önceki icmalin tutarları, ondan gelen ödemeler ve bütçe dışı kayıtları; kişiler ve elle girilenler kalır.
 * @param rewritten yeni icmalin yeniden yazacağı kişiler: değişiklikleri o yazımda kaydedilir
 */
async function clearPayroll(tx: Transaction, ctx: Context, versionId: number, rewritten = new Set<number>()): Promise<void> {
	const old = await tx
		.delete(entries)
		.where(and(eq(entries.versionId, versionId), eq(entries.source, 'payroll'), entryFilter(ctx.scope)))
		.returning();
	await writeAudit(
		tx,
		entries,
		old.map((before) => ({ before })),
		ctx.userId
	);
	const back = await tx
		.delete(absences)
		.where(
			and(
				eq(absences.versionId, versionId),
				eq(absences.source, 'payroll'),
				inArray(absences.personId, tx.select({ id: persons.id }).from(persons).where(personFilter(ctx.scope)))
			)
		)
		.returning();
	await writeAudit(
		tx,
		absences,
		back.map((before) => ({ before })),
		ctx.userId
	);
	const filled = and(eq(persons.versionId, versionId), isNotNull(persons.payroll), personFilter(ctx.scope));
	const before = new Map((await tx.select().from(persons).where(filled)).map((p) => [p.id, p]));
	const cleared = await tx.update(persons).set({ payroll: null, taxBase: null, carry1: 0, carry2: 0 }).where(filled).returning();
	await writeAudit(
		tx,
		persons,
		cleared.filter((p) => !rewritten.has(p.id)).map((after) => ({ before: before.get(after.id), after })),
		ctx.userId
	);
}

export async function removePayroll(versionId: number): Promise<void> {
	const { ctx, version } = await writeContext(versionId);
	await db.transaction(async (tx) => {
		await lockDraft(tx, version.id);
		await clearPayroll(tx, ctx, version.id);
	});
}

/**
 * Önceki aydan gelip bu ay kullanılmayan devir, bir sonraki ayda son kez kullanılabilir. İcmalde yalnızca toplamı bulunduğu
 * için ne kadarının kullanıldığını ayın yeniden hesabı söyler.
 */
async function settleCarry(tx: Transaction, ctx: Context, version: VersionInfo): Promise<void> {
	const people = await tx
		.select()
		.from(persons)
		.where(and(eq(persons.versionId, version.id), isNotNull(persons.payroll), personFilter(ctx.scope)));
	if (!people.some((p) => p.payroll!.carryIn)) return;
	const before = new Map(people.map((p) => [p.id, p]));
	const changes: Change[] = [];
	for (const c of await recalculate(tx, version, people)) {
		if (c.unusedCarry <= 0) continue;
		const [after] = await tx.update(persons).set({ carry2: c.unusedCarry }).where(eq(persons.id, c.personId)).returning();
		changes.push({ before: before.get(c.personId), after });
	}
	await writeAudit(tx, persons, changes, ctx.userId);
}

export interface PayrollCheck {
	personId: number;
	unusedCarry: number;
	/** COMPARED anahtarı → uygulamanın hesabı, kuruş */
	values: Record<string, number>;
}

/** İş günü takvimi icmalin ayını içermez; hafta içi gün sayısı kullanılır */
const weekdays = (m: YM) =>
	Array.from({ length: daysIn(m) }, (_, i) => new Date(Date.UTC(yearOf(m), monthOf(m) - 1, i + 1)).getUTCDay()).filter((d) => d !== 0 && d !== 6).length;

/** İcmalin ayı, icmaldeki ödemelerle yeniden hesaplanır */
async function recalculate(reader: Transaction | typeof db, version: VersionInfo, people: Person[]): Promise<PayrollCheck[]> {
	const month = version.lastPayrollMonth;
	const { input } = await loadEngine(reader, { ...version, firstMonth: month, lastMonth: month }, false); // matrah icmalden gelir
	const engine = new Map(input.persons.map((p) => [p.id, p]));
	const wage = input.types.find((t) => t.kind === 'wage')!;
	const payrollOf = new Map(people.map((p) => [p.id, p.payroll!]));
	const list = people.flatMap((p) => {
		const x = p.payroll!;
		if (!x.paidDays || !x.expectedDays || !x[`paid:${wage.id}`]) return [];
		return [
			{
				...engine.get(p.id)!,
				days: mulDiv(30, x.paidDays, x.expectedDays),
				away: [],
				taxBase: Math.max(0, (x.taxBase ?? 0) - (x.monthTaxBase ?? 0)),
				carry1: x.carryIn ?? 0,
				carry2: 0,
				taxDeduction: (x.disability ?? 0) + (x.otherDeductions ?? 0)
			}
		];
	});
	let id = 0;
	const paid: EngineEntry[] = list.flatMap((p) => {
		const x = payrollOf.get(p.id)!;
		return input.types.flatMap((t) => {
			const { amount, net } = paidAmount(x, t);
			if (amount <= 0) return [];
			return [{ ...EMPTY_ENTRY, id: ++id, paymentTypeId: t.id, scope: { personId: p.id }, startMonth: month, amount, net }];
		});
	});
	const budget = prepareBudget({
		...input,
		followingYears: 0,
		workdays: { [month]: input.workdays[month] ?? weekdays(month) },
		persons: list,
		entries: paid,
		types: input.types.map((t) => ({ ...t, prorated: false })),
		raises: []
	});
	return list.flatMap((p, i) => {
		const r = budget.payslip(i);
		if (!r) return [];
		const x = payrollOf.get(p.id)!;
		const incentive = Object.values(r.incentives).reduce((a, b) => a + b, 0);
		return [
			{
				personId: p.id,
				unusedCarry: r.carryOut2,
				values: {
					sgkBase: r.sgkBase,
					employeeSgk: r.employeeSgk,
					employeeUnemployment: r.employeeUnemployment,
					employerSgk: r.employerSgk,
					employerUnemployment: r.employerUnemployment,
					incentive,
					monthTaxBase: r.taxBase,
					computedTax: r.computedTax,
					taxExemption: r.taxExemption,
					tax: r.tax,
					stampExemption: r.stampExemption,
					stamp: r.stamp,
					gross: r.gross,
					netPaid: r.net - (x.withheld ?? 0),
					cost: r.cost
				}
			}
		];
	});
}
const EMPTY_ENTRY: Omit<EngineEntry, 'id' | 'paymentTypeId' | 'scope' | 'amount'> = {
	kind: 'recurring',
	excludeJobTypes: [],
	excludeJobs: [],
	excludePersons: [],
	includePersons: [],
	method: 'person',
	net: false,
	startMonth: null,
	daily: false,
	months: {},
	annual: null,
	people: 0,
	overtimeType: null,
	hoursTotal: false,
	weighted: false,
	raiseAfter: null,
	fromPayroll: true
};

export interface PayrollScreen {
	version: VersionInfo | null;
	editable: boolean;
	screen: ScreenDef;
	options: Partial<Record<RefName, Option[]>>;
	pending: number;
	rows: { id: number; code: string; name: string; payroll: Record<string, number>; check: Record<string, number> | null }[];
	/** Kontrol yapılamadıysa nedeni */
	problem: { message: string; params?: Record<string, string | number> } | null;
}

export async function loadPayroll(): Promise<PayrollScreen> {
	const ctx = await getContext();
	const { version } = ctx;
	const [types, refs] = await Promise.all([loadTypes(), loadRefs(ctx, REFS)]);
	const { personNames: _, ...tables } = refs;
	const out: PayrollScreen = {
		version,
		editable: version?.status === 'draft',
		screen: payrollScreen(types),
		options: Object.fromEntries(Object.entries(tables).map(([k, t]) => [k, t!.options])),
		pending: 0,
		rows: [],
		problem: null
	};
	if (!version) return out;
	const people = await db
		.select()
		.from(persons)
		.where(and(eq(persons.versionId, version.id), isNotNull(persons.payroll), personFilter(ctx.scope)))
		.orderBy(asc(persons.code));
	let checks = new Map<number, PayrollCheck>();
	if (people.length) {
		try {
			checks = new Map((await recalculate(db, version, people)).map((c) => [c.personId, c]));
		} catch (err) {
			if (!(err instanceof UserError)) throw err;
			out.problem = { message: err.message, params: err.params };
		}
		out.pending = await db.$count(
			entries,
			and(
				eq(entries.versionId, version.id),
				eq(entries.pending, true),
				inArray(
					entries.personId,
					people.map((p) => p.id)
				)
			)
		);
	}
	out.rows = people.map((p) => ({ id: p.id, code: p.code, name: p.name, payroll: p.payroll!, check: checks.get(p.id)?.values ?? null }));
	return out;
}
