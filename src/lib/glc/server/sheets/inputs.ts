import { and, count, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { dateToYm } from '../../engine/month.js';
import {
	ABSENCE_SCREEN,
	BONUS_SCREEN,
	EXTRA_SCREEN,
	INFLATION_SCREEN,
	MEAL_SCREEN,
	OVERTIME_SCREEN,
	PERSON_SCREEN,
	RAISE_SCREEN,
	RECURRING_SCREEN
} from '../../sheets/definitions.js';
import { monthLabel, type Row, type RowError, type UploadSheets } from '../../sheets/types.js';
import { writeAudit, type Change, type Transaction } from '../audit.js';
import { personFilter, UserError, type Context } from '../context.js';
import { db } from '../db/index.js';
import {
	absencePayments,
	absences,
	budgetCodes,
	costCenters,
	entries,
	inflationRates,
	jobs,
	organizations,
	overtimeWeights,
	paymentTypes,
	persons,
	raises,
	workdays
} from '../db/schema.js';
import { screenStore, type DbRow, type Parsed, type PrepareArgs, type Store, type Values } from './store.js';

const FULL = 1_000_000;

const inPeriod = (ctx: Context, month: number | null | undefined, column: string): RowError[] => {
	const v = ctx.version!;
	if (month == null || (month >= v.firstMonth && month <= v.lastMonth)) return [];
	return [{ column, message: 'Ay, {a} ile {b} arasında olmalı.', params: { a: monthLabel(v.firstMonth), b: monthLabel(v.lastMonth) } }];
};

async function cached<T>(memo: Map<string, unknown>, key: string, load: () => Promise<T>): Promise<T> {
	if (!memo.has(key)) memo.set(key, load());
	return memo.get(key) as Promise<T>;
}

// ------------------------------------------------------------------ Personel

/** Kapsamı sınırlı kullanıcı, kapsamı dışına kişi yazamaz */
function personInScope(ctx: Context, v: Values): boolean {
	const s = ctx.scope;
	return s.all || s.companies.includes(v.companyId) || [v.costCenter1Id, v.costCenter2Id, v.costCenter3Id].some((c) => s.costCenters.includes(c));
}

/** YENI-0001, YENI-0002… Gerçek sicillerle karışmaz. Aynı dosyada elle yazılmış geçici siciller de atlanır. */
export async function nextTempCode(memo: Map<string, unknown>, versionId: number): Promise<string> {
	const last = await cached(memo, 'tempCode', async () => {
		const [row] = await db
			.select({ n: sql<number>`coalesce(max(substring(${persons.code} from 6)::int), 0)`.mapWith(Number) })
			.from(persons)
			.where(and(eq(persons.versionId, versionId), sql`${persons.code} ~ '^YENI-[0-9]{1,8}$'`));
		const sheets = memo.get('uploadSheets') as UploadSheets | undefined;
		const written = (sheets?.persons ?? []).map((r) => Number(/^YENI-([0-9]{1,8})$/.exec(String(r.cells.code ?? '').trim())?.[1] ?? 0));
		return { n: written.reduce((a, b) => Math.max(a, b), row.n) };
	});
	return `YENI-${String(++last.n).padStart(4, '0')}`;
}

const companyOfOrganization = (memo: Map<string, unknown>) =>
	cached(memo, 'orgs', async () => new Map((await db.select().from(organizations)).map((o) => [o.id, o.companyId])));
const companyOfCenter = (memo: Map<string, unknown>) =>
	cached(memo, 'centers', async () => new Map((await db.select().from(costCenters)).map((c) => [c.id, c.companyId])));

export async function checkPerson(values: Values, { ctx, memo, existing }: PrepareArgs): Promise<RowError[]> {
	const errors: RowError[] = [];
	const add = (column: string, message: string) => errors.push({ column, message });
	const [jobType, orgs, centers] = await Promise.all([
		cached(memo, 'jobType', async () => new Map((await db.select().from(jobs)).map((j) => [j.id, j.jobTypeId]))),
		companyOfOrganization(memo),
		companyOfCenter(memo)
	]);
	values.jobTypeId ??= jobType.get(values.jobId);
	values.partRatio ??= existing?.partRatio ?? FULL;
	if (values.partRatio === 0) add('partRatio', 'Oran 0 olamaz.');
	if (values.exitDate && values.exitDate < values.hireDate) add('exitDate', 'Çıkış, girişten önce olamaz.');
	let total = 0;
	for (const n of [1, 2, 3]) {
		const center = values[`costCenter${n}Id`];
		const rate = values[`rate${n}`] ?? null;
		if (n > 1 && (center === null) !== (rate === null || rate === 0))
			add(center === null ? `costCenter${n}Id` : `rate${n}`, 'Maliyet merkezi ve oranı birlikte yazılır.');
		if (center !== null && centers.get(center) !== values.companyId) add(`costCenter${n}Id`, 'Maliyet merkezi bu şirkette tanımlı değil.');
		if (center !== null) total += rate ?? 0;
	}
	if (total !== FULL) add('rate1', 'Oranların toplamı %100 olmalı.');
	if (orgs.get(values.organizationId) !== values.companyId) add('organizationId', 'Organizasyon bu şirkette tanımlı değil.');
	if (errors.length === 0 && !personInScope(ctx, values)) add('companyId', 'Bu şirket ya da maliyet merkezi yetki kapsamınızda değil.');
	return errors;
}

const wageType = (memo: Map<string, unknown>) =>
	cached(memo, 'wageType', async () => {
		const [t] = await db.select().from(paymentTypes).where(eq(paymentTypes.kind, 'wage'));
		if (!t) throw new UserError('Önce "Temel ücret" ödeme türünü tanımlayın.');
		return t.id;
	});

const PERSON_STORE_BASE = { table: persons, versioned: true, scoped: 'person' as const };

export const PERSON_STORE = screenStore(PERSON_SCREEN, {
	persons: {
		...PERSON_STORE_BASE,
		async prepare(values, args) {
			// Sicil boşsa: güncellemede eski sicil kalır, yeni kişide geçici sicil üretilir
			if (!values.code) values.code = args.existing?.code ?? (await nextTempCode(args.memo, args.ctx.version!.id));
			return checkPerson(values, args);
		}
	},
	// İşe alım satırı: kişi sayısı kadar kişi ve temel ücret girişi açılır. Listede her kişi ayrı satırdır.
	hires: {
		...PERSON_STORE_BASE,
		where: sql`${persons.code} ~ '^YENI-'`,
		async prepare(values, args) {
			const errors: RowError[] = [];
			const { lastMonth } = args.ctx.version!;
			Object.assign(values, { rate1: FULL, costCenter2Id: null, rate2: null, costCenter3Id: null, rate3: null, exitDate: args.existing?.exitDate ?? null });
			if (dateToYm(values.hireDate) > lastMonth) errors.push({ column: 'hireDate', message: 'Giriş, son hesaplama ayından sonra olamaz.' });
			if (args.existing && values.people !== 1) errors.push({ column: 'people', message: 'Açılmış kişide sayı 1’dir; başka kişi için yeni satır ekleyin.' });
			if (!args.existing && values.people < 1) errors.push({ column: 'people', message: 'En az 1 olmalı.' });
			await wageType(args.memo);
			errors.push(...(await checkPerson(values, args)));
			if (errors.length) return errors;
			values.code = args.existing?.code ?? (await nextTempCode(args.memo, args.ctx.version!.id));
			values.name = args.existing?.name ?? values.code;
		},
		async enrich(records, ctx) {
			const wages = await wagesOf(
				ctx.version!.id,
				records.map((r) => r.id as number)
			);
			for (const r of records) Object.assign(r, { people: 1, net: wages.get(r.id as number)?.net ?? null, wage: wages.get(r.id as number)?.amount ?? null });
		},
		write: writeHires
	},
	// Çıkış satırı kişinin kendi alanlarıdır: kaydetmek kişiyi günceller, silmek çıkışı kaldırır
	exits: {
		...PERSON_STORE_BASE,
		where: isNotNull(persons.exitDate),
		async enrich(records) {
			for (const r of records) r.personId = r.id;
		},
		async prepare(values, { memo, ctx }): Promise<RowError[]> {
			const hire = await cached(
				memo,
				'hire',
				async () =>
					new Map((await db.select({ id: persons.id, d: persons.hireDate }).from(persons).where(eq(persons.versionId, ctx.version!.id))).map((p) => [p.id, p.d]))
			);
			return values.exitDate < hire.get(values.personId)! ? [{ column: 'exitDate', message: 'Çıkış, girişten önce olamaz.' }] : [];
		},
		write: (tx, { create, update }, ctx) =>
			writeExits(
				tx,
				[...create, ...update].map((r) => ({ id: r.values.personId, exitDate: r.values.exitDate, exitReason: r.values.exitReason })),
				ctx
			),
		remove: (tx, records, ctx) =>
			writeExits(
				tx,
				records.map((r) => ({ id: r.id as number, exitDate: null, exitReason: null })),
				ctx
			)
	}
});

async function writeExits(tx: Transaction, rows: { id: number; exitDate: string | null; exitReason: string | null }[], ctx: Context): Promise<void> {
	const changes: Change[] = [];
	for (const { id, ...set } of rows) {
		const [before] = await tx.select().from(persons).where(eq(persons.id, id));
		const [after] = await tx.update(persons).set(set).where(eq(persons.id, id)).returning();
		changes.push({ before, after });
	}
	await writeAudit(tx, persons, changes, ctx.userId);
}

async function writeHires(tx: Transaction, { create, update }: { create: Parsed[]; update: (Parsed & { existing: DbRow })[] }, ctx: Context): Promise<void> {
	const { id: versionId, firstMonth } = ctx.version!;
	const [wage] = await tx.select().from(paymentTypes).where(eq(paymentTypes.kind, 'wage'));
	const people: Change[] = [];
	const wages: Change[] = [];
	const wageRow = (personId: number, v: Values) => ({
		versionId,
		kind: 'recurring' as const,
		paymentTypeId: wage.id,
		personId,
		startMonth: firstMonth,
		net: v.net as boolean,
		amount: v.wage as number
	});
	// Bir satırdaki kişiler ardışık geçici sicil alır; ilk sicil prepare'de üretildi
	let next = 0;
	for (const { values } of create) {
		const { people: count, net, wage: amount, ...person } = values;
		next = Math.max(next, Number(values.code.slice(5)));
		for (let n = 0; n < count; n++) {
			const code = `YENI-${String(next++).padStart(4, '0')}`;
			const [after] = await tx
				.insert(persons)
				.values({ ...(person as typeof persons.$inferInsert), versionId, code, name: code })
				.returning();
			people.push({ after });
			const [entry] = await tx
				.insert(entries)
				.values(wageRow(after.id, { net, wage: amount }))
				.returning();
			wages.push({ after: entry });
		}
	}
	const current = await wagesOf(
		versionId,
		update.map((u) => u.existing.id as number),
		tx
	);
	for (const { values, existing } of update) {
		const { people: _, net, wage: amount, ...person } = values;
		const personId = existing.id as number;
		const [before] = await tx.select().from(persons).where(eq(persons.id, personId));
		const [after] = await tx.update(persons).set(person).where(eq(persons.id, personId)).returning();
		people.push({ before, after });
		const old = current.get(personId);
		if (!old) {
			const [entry] = await tx
				.insert(entries)
				.values(wageRow(personId, { net, wage: amount }))
				.returning();
			wages.push({ after: entry });
		} else if (old.net !== net || old.amount !== amount) {
			const [entry] = await tx.update(entries).set({ net, amount, pending: false }).where(eq(entries.id, old.entryId)).returning();
			wages.push({ before: { ...entry, net: old.net, amount: old.amount }, after: entry });
		}
	}
	await writeAudit(tx, persons, people, ctx.userId);
	await writeAudit(tx, entries, wages, ctx.userId);
}

/** Kişiye girilmiş en son temel ücret */
export async function wagesOf(
	versionId: number,
	ids: number[],
	reader: Transaction | typeof db = db
): Promise<Map<number, { net: boolean; amount: number; entryId: number }>> {
	if (ids.length === 0) return new Map();
	const rows = await reader
		.select({ personId: entries.personId, net: entries.net, amount: entries.amount, id: entries.id, source: entries.source })
		.from(entries)
		.innerJoin(paymentTypes, eq(paymentTypes.id, entries.paymentTypeId))
		.where(and(eq(entries.versionId, versionId), eq(paymentTypes.kind, 'wage'), isNotNull(entries.personId)));
	const wanted = new Set(ids);
	const out = new Map<number, { net: boolean; amount: number; entryId: number }>();
	for (const r of rows.sort((a, b) => Number(b.source === 'payroll') - Number(a.source === 'payroll') || a.id - b.id))
		if (wanted.has(r.personId!)) out.set(r.personId!, { net: r.net, amount: r.amount, entryId: r.id });
	return out;
}

// ------------------------------------------------------------------ Bütçe dışı

export const ABSENCE_STORE = screenStore(ABSENCE_SCREEN, {
	absences: {
		table: absences,
		versioned: true,
		scoped: 'person',
		// Elle değiştirilen kaydı sonraki icmal silmesin
		touched: { source: 'manual' },
		prepare(values): RowError[] {
			if (!values.returnDate) return [];
			if (values.reason === 'left') return [{ column: 'returnDate', message: 'İşten ayrılmış kişi için dönüş yazılmaz; dönen kişi yeni kişi olarak eklenir.' }];
			if (values.returnDate <= values.startDate) return [{ column: 'returnDate', message: 'Dönüş, başlangıçtan sonra olmalı.' }];
			if (!values.wage) return [{ column: 'wage', message: 'Dönüş tarihi varsa dönüşteki ücret zorunludur.' }];
			if (values.net === null) return [{ column: 'net', message: 'Ücretin brüt mü net mi olduğunu seçin.' }];
			return [];
		}
	},
	absencePayments: { table: absencePayments, versioned: true, scoped: 'person' }
});

// ------------------------------------------------------------------ Parametreler

const raiseStore = (byJob: boolean): Omit<Store, 'def'> => ({
	table: raises,
	versioned: true,
	where: byJob ? isNotNull(raises.jobId) : isNull(raises.jobId),
	prepare(values, { ctx }) {
		if (!byJob) values.jobId = null;
		const errors = inPeriod(ctx, values.month, 'month');
		if (values.recurring === null && values.extra === null) errors.push({ column: 'recurring', message: 'En az bir oran girilmeli.' });
		return errors;
	},
	// Oranın kapsamdaki kaç kişiye uygulandığı: genel oranda, aynı dönemde kendi görev oranı olanlar sayılmaz
	async enrich(records, ctx) {
		const version = ctx.version!;
		const [people, byJobs] = await Promise.all([
			db
				.select({ jobId: persons.jobId, n: count() })
				.from(persons)
				.where(and(eq(persons.versionId, version.id), personFilter(ctx.scope)))
				.groupBy(persons.jobId),
			db
				.select()
				.from(raises)
				.where(and(eq(raises.versionId, version.id), isNotNull(raises.jobId)))
		]);
		for (const r of records) {
			const special = new Set(byJobs.filter((x) => x.month === r.month && (r.recurring === null || x.recurring !== null)).map((x) => x.jobId));
			r.people = people.filter((p) => (byJob ? p.jobId === r.jobId : !special.has(p.jobId))).reduce((a, p) => a + p.n, 0);
		}
	}
});
export const RAISE_STORE = screenStore(RAISE_SCREEN, { general: raiseStore(false), byJob: raiseStore(true) });

export const INFLATION_STORE = screenStore(INFLATION_SCREEN, {
	inflation: {
		table: inflationRates,
		versioned: true,
		async enrich(records) {
			const names = new Map((await db.select().from(budgetCodes)).map((c) => [c.id, c.name]));
			for (const r of records) r.budgetName = names.get(r.budgetCodeId);
		}
	}
});

// ------------------------------------------------------------------ Ödeme girişleri

const SCOPE_KEYS = ['personId', 'companyId', 'organizationId', 'costCenterId', 'classId', 'jobId', 'jobTypeId'];

async function checkScope(values: Values, { ctx, memo }: PrepareArgs): Promise<RowError[]> {
	const used = SCOPE_KEYS.filter((k) => values[k] != null);
	if (used.length === 0) return [{ column: 'companyId', message: 'En az bir kapsam sütunu doldurulmalı.' }];
	if (values.personId != null) {
		if (used.length > 1) return [{ column: 'personId', message: 'Sicil no, diğer kapsam sütunlarıyla birlikte kullanılmaz.' }];
		return [];
	}
	// Şirketi uymayan satır hiç kimseyle eşleşmez
	const organization = values.organizationId == null ? undefined : (await companyOfOrganization(memo)).get(values.organizationId);
	const center = values.costCenterId == null ? undefined : (await companyOfCenter(memo)).get(values.costCenterId);
	const company = values.companyId ?? organization;
	if (values.companyId != null && organization !== undefined && organization !== company)
		return [{ column: 'organizationId', message: 'Organizasyon bu şirkette tanımlı değil.' }];
	if (company !== undefined && center !== undefined && center !== company) return [{ column: 'costCenterId', message: 'Maliyet merkezi bu şirkette tanımlı değil.' }];
	const s = ctx.scope;
	if (s.all || s.companies.includes(values.companyId) || s.costCenters.includes(values.costCenterId)) return [];
	return [{ column: 'companyId', message: 'Toplu giriş, yetkili olduğunuz bir şirkete ya da maliyet merkezine bağlı olmalı.' }];
}

const LIST_KEYS = ['excludeJobTypes', 'excludeJobs', 'excludePersons', 'includePersons'];
type Kind = (typeof entries.$inferSelect)['kind'];

/** Ay ya da toplam tutar girilmemiş satır kaydedilmez */
const checkMonths = (values: Values, ctx: Context): RowError[] => {
	const sum = Object.values(values.months as Record<string, number>).reduce((a, b) => a + b, 0);
	const { firstMonth, lastMonth } = ctx.version!;
	if ((values.annualYear ?? null) !== null || (values.annualAmount ?? null) !== null) {
		if (values.annualYear === null) return [{ column: 'annualYear', message: 'Yıllık tutarın yılı yazılmalı.' }];
		if (!values.annualAmount) return [{ column: 'annualAmount', message: 'Yıllık tutar yazılmalı.' }];
		if (values.annualYear * 100 + 12 < firstMonth || values.annualYear * 100 + 1 > lastMonth) return [{ column: 'annualYear', message: 'Yıl, bütçe döneminin dışında.' }];
		return [];
	}
	return sum > 0 ? [] : [{ column: '', message: 'En az bir aya değer yazılmalı.' }];
};

function entryStore(kind: Kind, o: { type?: string; check?: (values: Values, args: PrepareArgs) => RowError[]; constants?: Values } = {}): Omit<Store, 'def'> {
	return {
		table: entries,
		versioned: true,
		where: eq(entries.kind, kind),
		scoped: 'entry',
		constants: { kind, ...o.constants },
		touched: { pending: false },
		async prepare(values, args) {
			if (o.type) {
				const id = await cached(args.memo, `type:${o.type}`, async () => {
					const [t] = await db
						.select()
						.from(paymentTypes)
						.where(eq(paymentTypes.kind, o.type as 'bonus'));
					return t?.id;
				});
				if (!id) throw new UserError('Önce bu ekranın ödeme türünü "Ödeme türleri" ekranında tanımlayın.');
				values.paymentTypeId = id;
			}
			for (const k of LIST_KEYS) if (k in values) values[k] ??= [];
			// Kişiye girilen satırda dağıtım anlamsızdır
			if (values.personId != null && 'method' in values) values.method = 'person';
			const errors = await checkScope(values, args);
			if ('startMonth' in values) errors.push(...inPeriod(args.ctx, values.startMonth, 'startMonth'));
			if ('months' in values) errors.push(...checkMonths(values, args.ctx));
			return [...errors, ...(o.check?.(values, args) ?? [])];
		},
		decorate(cells: Row, record: DbRow) {
			if (!('origin' in cells)) return;
			cells.origin = record.pending
				? record.estimated
					? 'Kontrol bekliyor, hesaplandı'
					: 'Kontrol bekliyor'
				: record.source === 'payroll'
					? 'İcmalden, onaylı'
					: record.source === 'upload'
						? 'Yüklendi'
						: 'Girildi';
		}
	};
}

const positive = (key: string) => (values: Values) => (values[key] > 0 ? [] : [{ column: key, message: '0’dan büyük olmalı.' }]);

export const RECURRING_STORE = screenStore(RECURRING_SCREEN, { recurring: entryStore('recurring') });
export const MEAL_STORE = screenStore(MEAL_SCREEN, {
	meals: entryStore('meal', {
		type: 'meal',
		// Günlük net tutar; icmalden aylık brüt gelmişse öyle kalır
		check(values, { existing }) {
			if (!existing || existing.daily) Object.assign(values, { daily: true, net: true, method: 'unit' });
			return [];
		}
	}),
	workdays: { table: workdays, versioned: true, prepare: (values, { ctx }) => inPeriod(ctx, values.month, 'month') },
	insurances: entryStore('insurance', {
		check(values, { existing }) {
			values.familyAmount ??= 0;
			values.net = existing?.source === 'payroll' ? existing.net : true;
			return [];
		}
	})
});
export const OVERTIME_STORE = screenStore(OVERTIME_SCREEN, {
	overtime: entryStore('overtime', { type: 'overtime' }),
	weights: {
		table: overtimeWeights,
		versioned: true,
		scoped: 'person',
		prepare: (values): RowError[] =>
			(values.jobId === null) === (values.personId === null) ? [{ column: 'jobId', message: 'Görev ya da sicilden yalnızca biri yazılmalı.' }] : []
	}
});
export const BONUS_STORE = screenStore(BONUS_SCREEN, { bonus: entryStore('bonus', { type: 'bonus' }) });
export const EXTRA_STORE = screenStore(EXTRA_SCREEN, {
	extra: entryStore('extra'),
	unassigned: entryStore('unassigned', { constants: { method: 'distribute' }, check: positive('people') })
});
