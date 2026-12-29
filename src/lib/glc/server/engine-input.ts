import { eq } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { prepareBudget } from '../engine/budget.js';
import { PPM } from '../engine/money.js';
import { addMonths, dateToYm, monthOf, yearOf, type YM } from '../engine/month.js';
import type { BudgetInput, CompanyIncentive, EngineEntry, EnginePerson, ItemKey, Warning } from '../engine/types.js';
import type { IncentiveKind } from '../engine/payroll.js';
import { INCENTIVE_OPTIONS } from '../sheets/definitions.js';
import { FOLLOWING_YEARS } from '../sheets/types.js';
import type { Transaction } from './audit.js';
import { UserError, type VersionInfo } from './context.js';
import type { db } from './db/index.js';
import {
	absencePayments,
	absences,
	accountCodes,
	accountMappings,
	budgetCodes,
	companies,
	entries,
	incentives,
	inflationRates,
	legalEstimates,
	legalValues,
	overtimeWeights,
	paymentTypes,
	personIncentives,
	persons,
	raises,
	sgkRates,
	taxBrackets,
	workdays,
	workTypes
} from './db/schema.js';
import { buildLegal, type LegalNotice } from './legal.js';
import { SHARE_ITEMS } from './sheets/refs.js';

// Versiyonun girdilerini hesap motorunun okuduğu biçime çevirir. Motor veritabanını bilmez (engine/).

type Reader = Transaction | typeof db;

export interface ItemInfo {
	item: string;
	name: string;
	accountCode: string;
	accountName: string;
	budgetCode: string;
	budgetName: string;
}

export interface EngineData {
	input: BudgetInput;
	/** resolve() ile dağıtılan kimlikler: sıra numarası → kalem ve kodları */
	items: ItemInfo[];
	warnings: Warning[];
	notices: LegalNotice[];
	people: (typeof persons.$inferSelect)[];
	entries: (typeof entries.$inferSelect)[];
}

const dayBefore = (iso: string) => new Date(Date.parse(iso) - 86_400_000).toISOString().slice(0, 10);

export function toEngineEntry(e: typeof entries.$inferSelect): EngineEntry {
	const daily = e.kind === 'meal' && e.daily;
	const unassigned = e.kind === 'unassigned';
	return {
		id: e.id,
		kind: e.kind === 'meal' || e.kind === 'insurance' ? 'recurring' : e.kind === 'bonus' ? 'extra' : e.kind,
		paymentTypeId: e.paymentTypeId,
		scope: {
			personId: e.personId,
			companyId: e.companyId,
			organizationId: e.organizationId,
			costCenterId: e.costCenterId,
			classId: e.classId,
			jobId: e.jobId,
			jobTypeId: e.jobTypeId
		},
		excludeJobTypes: e.excludeJobTypes,
		excludeJobs: e.excludeJobs,
		excludePersons: e.excludePersons,
		includePersons: e.includePersons,
		method: e.method,
		net: e.net,
		startMonth: unassigned ? null : e.startMonth,
		amount: e.amount + e.familyAmount,
		daily,
		months: unassigned ? { [e.startMonth!]: e.amount } : e.months,
		annual: e.annualYear !== null && e.annualAmount !== null ? { year: e.annualYear, amount: e.annualAmount } : null,
		people: e.people ?? 0,
		overtimeType: e.overtimeType,
		hoursTotal: e.hoursTotal,
		weighted: e.weighted,
		raiseAfter: null,
		fromPayroll: e.source === 'payroll'
	};
}

/** Şirkete özel satır, bütün şirketler için yazılanın yerine geçer */
export function companyIncentives(rows: (typeof incentives.$inferSelect)[], list: (typeof companies.$inferSelect)[]): CompanyIncentive[] {
	const out: CompanyIncentive[] = [];
	for (const c of list) {
		// Sıra önemli: imalat satırı, geçerli olduğu aylarda genel Hazine teşvikinin yerine geçer
		for (const { value: kind } of INCENTIVE_OPTIONS) {
			const treasury = kind === 'treasury' || kind === 'treasury_mfg';
			if (treasury && (!c.treasuryIncentive || (kind === 'treasury_mfg' && !c.manufacturing))) continue;
			const own = rows.filter((r) => r.kind === kind && r.companyId === c.id);
			const used = own.length ? own : rows.filter((r) => r.kind === kind && r.companyId === null);
			for (const r of used)
				if (r.open && r.value) out.push({ companyId: c.id, kind: (treasury ? 'treasury' : kind) as IncentiveKind, value: r.value, from: r.validFrom, to: r.validTo });
		}
	}
	return out;
}

/** @param estimate icmalden matrahı gelmeyenlerin vergi matrahı tahmin edilsin mi? Dağılım önizlemesi matrahı kullanmaz. */
export async function loadEngine(tx: Reader, version: VersionInfo, estimate = true): Promise<EngineData> {
	const { id: versionId, firstMonth, lastMonth } = version;
	const own = (table: { versionId: PgColumn }) => eq(table.versionId, versionId);
	const people = await tx.select().from(persons).where(own(persons)).orderBy(persons.id);
	const entryRows = await tx.select().from(entries).where(own(entries)).orderBy(entries.id);
	const absenceRows = await tx.select().from(absences).where(own(absences));
	const paymentRows = await tx.select().from(absencePayments).where(own(absencePayments));
	const personRows = await tx.select().from(personIncentives).where(own(personIncentives));
	const raiseRows = await tx.select().from(raises).where(own(raises)).orderBy(raises.month);
	const dayRows = await tx.select().from(workdays).where(own(workdays));
	const weightRows = await tx.select().from(overtimeWeights).where(own(overtimeWeights));
	const inflationRows = await tx.select().from(inflationRates).where(own(inflationRates));
	const estimateRows = await tx.select().from(legalEstimates).where(own(legalEstimates));
	const types = await tx.select().from(paymentTypes);
	const works = await tx.select().from(workTypes);
	const companyRows = await tx.select().from(companies);
	const incentiveRows = await tx.select().from(incentives);
	const mappings = await tx.select().from(accountMappings);
	const accounts = new Map((await tx.select().from(accountCodes)).map((c) => [c.id, c]));
	const budgets = new Map((await tx.select().from(budgetCodes)).map((c) => [c.id, c]));

	const legal = buildLegal(
		{
			values: await tx.select().from(legalValues),
			sgk: await tx.select().from(sgkRates),
			brackets: await tx.select().from(taxBrackets),
			estimates: new Map(estimateRows.map((r) => [r.year, r.rate])),
			workTypes: works
		},
		firstMonth,
		lastMonth
	);
	if (legal.missing.length) throw new UserError('Yasal tutarlar eksik: {names}', { names: legal.missing.join(', ') });
	const wageType = types.find((t) => t.kind === 'wage');
	if (!wageType) throw new UserError('Önce "Temel ücret" ödeme türünü tanımlayın.');

	const byPerson = <T extends { personId: number }>(rows: T[]) => Map.groupBy(rows, (r) => r.personId);
	const absencesOf = byPerson(absenceRows);
	const incentivesOf = byPerson(personRows);
	const enginePersons = people.map((p): EnginePerson => ({
		id: p.id,
		companyId: p.companyId,
		organizationId: p.organizationId,
		jobId: p.jobId,
		jobTypeId: p.jobTypeId,
		classId: p.classId,
		workTypeId: p.workTypeId,
		hireDate: p.hireDate,
		exitDate: p.exitDate,
		partRatio: p.partRatio,
		splits: (
			[
				[p.costCenter1Id, p.rate1],
				[p.costCenter2Id, p.rate2],
				[p.costCenter3Id, p.rate3]
			] as const
		).flatMap(([costCenterId, rate]) => (costCenterId === null || !rate ? [] : [{ costCenterId, rate }])),
		taxBase: p.taxBase ?? 0,
		carry1: p.carry1,
		carry2: p.carry2,
		away: (absencesOf.get(p.id) ?? []).map((a) => ({ from: a.startDate, to: a.returnDate === null ? null : dayBefore(a.returnDate) })),
		incentives: (incentivesOf.get(p.id) ?? []).map((i) => ({
			kind: i.kind as IncentiveKind,
			until: i.until,
			rdTime: i.rdTime ?? PPM,
			education: i.education ?? 0
		}))
	}));

	// Dönüşte sorulan ücret ve ödemeler, dönüş ayından başlayan kişiye özel girişlerdir; o aya kadarki zamlar eklenmez
	const returns: EngineEntry[] = [];
	const returnEntry = (personId: number, month: YM, paymentTypeId: number, net: boolean, amount: number): EngineEntry => ({
		id: -(returns.length + 1),
		kind: 'recurring',
		paymentTypeId,
		scope: { personId },
		excludeJobTypes: [],
		excludeJobs: [],
		excludePersons: [],
		includePersons: [],
		method: 'person',
		net,
		startMonth: month,
		amount,
		daily: false,
		months: {},
		annual: null,
		people: 0,
		overtimeType: null,
		hoursTotal: false,
		weighted: false,
		raiseAfter: month,
		fromPayroll: false
	});
	const paymentsOf = byPerson(paymentRows);
	for (const [personId, list] of absencesOf) {
		const back = list.filter((a) => a.returnDate !== null).sort((a, b) => (a.returnDate! < b.returnDate! ? 1 : -1))[0];
		if (!back) continue;
		const month = Math.max(firstMonth, dateToYm(back.returnDate!));
		if (back.wage) returns.push(returnEntry(personId, month, wageType.id, back.net ?? false, back.wage));
		for (const x of paymentsOf.get(personId) ?? []) returns.push(returnEntry(personId, month, x.paymentTypeId, x.net, x.amount));
	}

	const names = new Map<string, string>([
		...types.map((t): [string, string] => [`p:${t.id}`, t.name]),
		...SHARE_ITEMS,
		...INCENTIVE_OPTIONS.map((o): [string, string] => [`i:${o.value}`, o.label])
	]);
	names.set('i:treasury', 'Hazine teşviki');
	const items: ItemInfo[] = [];
	const itemIds = new Map<string, number>();
	const mappingOf = Map.groupBy(mappings, (m) => m.item);
	const resolve = (item: ItemKey, costCenterId: number, classId: number) => {
		const score = (m: (typeof mappings)[number]) => (m.costCenterId === null ? 0 : 2) + (m.classId === null ? 0 : 1);
		const best = (mappingOf.get(item.startsWith('i:') ? 'incentive' : item) ?? [])
			.filter((m) => (m.costCenterId ?? costCenterId) === costCenterId && (m.classId ?? classId) === classId)
			.sort((a, b) => score(b) - score(a))[0];
		const key = `${item}/${best?.accountCodeId}/${best?.budgetCodeId}`;
		let id = itemIds.get(key);
		if (id === undefined) {
			const account = best && accounts.get(best.accountCodeId)!;
			const budget = best && budgets.get(best.budgetCodeId)!;
			id = items.length;
			itemIds.set(key, id);
			items.push({
				item,
				name: names.get(item) ?? item,
				accountCode: account?.code ?? '',
				accountName: account?.name ?? '',
				budgetCode: budget?.code ?? '',
				budgetName: budget?.name ?? ''
			});
		}
		return { id, budgetCodeId: best?.budgetCodeId ?? null };
	};
	const rates = new Map(inflationRows.map((r) => [r.budgetCodeId, r.rates]));

	const input: BudgetInput = {
		firstMonth,
		lastMonth,
		followingYears: FOLLOWING_YEARS,
		legal: legal.of,
		workdays: Object.fromEntries(dayRows.map((d) => [d.month, d.days])),
		persons: enginePersons,
		entries: [...entryRows.map(toEngineEntry), ...returns],
		types,
		raises: raiseRows,
		noBulkOvertime: works.filter((w) => !w.bulkOvertime).map((w) => w.id),
		weights: weightRows,
		limitYearlyOvertime: version.limitYearlyOvertime,
		incentives: companyIncentives(incentiveRows, companyRows),
		resolve,
		inflation: (budgetCodeId, year) => (budgetCodeId === null ? null : (rates.get(budgetCodeId)?.[year] ?? null))
	};
	const warnings = estimate ? estimateTaxBases(input, people) : [];
	return { input, items, warnings, notices: legal.notices, people, entries: entryRows };
}

/**
 * İcmalden biriken vergi matrahı gelmeyen kişilerde, yıl başından ilk hesaplama ayına kadar bugünkü yinelenen ödemelerin
 * alındığı varsayılır. Sonuç kişilere yazılır ve uyarı döner.
 */
function estimateTaxBases(input: BudgetInput, people: { taxBase: number | null; hireDate: string }[]): Warning[] {
	const { firstMonth } = input;
	if (monthOf(firstMonth) === 1) return [];
	const missing = input.persons.filter(
		(p, i) => people[i].taxBase === null && dateToYm(people[i].hireDate) < firstMonth && !p.away.some((a) => a.to === null && dateToYm(a.from) < firstMonth)
	);
	if (missing.length === 0) return [];
	const january = yearOf(firstMonth) * 100 + 1;
	const ids = new Set(missing.map((p) => p.id));
	const plan = prepareBudget({
		...input,
		firstMonth: january,
		lastMonth: addMonths(firstMonth, -1),
		followingYears: 0,
		persons: missing.map((p) => ({ ...p, carry1: 0, carry2: 0 })),
		entries: input.entries
			.filter((e) => e.kind === 'recurring' && e.id > 0 && !e.daily && (e.scope.personId == null || ids.has(e.scope.personId)))
			.map((e) => ({ ...e, startMonth: january })),
		raises: []
	});
	return missing.map((p, i) => {
		p.taxBase = plan.person(i).taxBase;
		return { code: 'no_tax_base', personId: p.id, value: p.taxBase } satisfies Warning;
	});
}
