import { and, asc, between, desc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { YM } from '../engine/month.js';
import { FOLLOWING_YEARS } from '../sheets/types.js';
import { getContext, getVersion, hasScope, personFilter, UserError, type DataScope, type VersionInfo } from './context.js';
import { db } from './db/index.js';
import {
	budgetPeriods,
	companies,
	contractTypes,
	costCenters,
	persons,
	resultHeads,
	resultItems,
	resultLines,
	resultMonths,
	resultRules,
	resultSummary,
	scenarios,
	versions,
	workTypes
} from './db/schema.js';

// Raporların hepsi hesabın yazdığı sonuç tablolarından okunur ve kullanıcının veri kapsamıyla süzülür.

/** Kapsamdaki maliyet merkezleri; şirket kapsamı şirketin bütün merkezleridir */
function centerFilter(scope: DataScope): SQL | undefined {
	if (scope.all) return undefined;
	const parts: SQL[] = [];
	if (scope.companies.length) parts.push(inArray(costCenters.companyId, scope.companies));
	if (scope.costCenters.length) parts.push(inArray(costCenters.id, scope.costCenters));
	return parts.length ? or(...parts) : sql`false`;
}

/** Rapor için seçilebilen versiyonlar. Yalnızca rapor yetkisi olan kullanıcı taslakları görmez. */
export async function reportVersions(drafts: boolean) {
	const rows = await db
		.select({
			id: versions.id,
			no: versions.no,
			status: versions.status,
			stale: versions.stale,
			scenario: scenarios.name,
			period: budgetPeriods.name,
			firstMonth: budgetPeriods.firstMonth,
			lastMonth: budgetPeriods.lastMonth
		})
		.from(versions)
		.innerJoin(scenarios, eq(scenarios.id, versions.scenarioId))
		.innerJoin(budgetPeriods, eq(budgetPeriods.id, scenarios.periodId))
		.where(
			and(
				drafts ? undefined : inArray(versions.status, ['published', 'archived']),
				sql`exists (select 1 from ${resultItems} where ${resultItems.versionId} = ${versions.id})`
			)
		)
		.orderBy(desc(budgetPeriods.lastMonth), asc(scenarios.id), desc(versions.no));
	const { version, scope } = await getContext();
	const preferred = rows.find((r) => r.id === version?.id) ?? rows.find((r) => r.status === 'published') ?? rows[0];
	return { versions: rows, selected: preferred?.id ?? null, hasScope: hasScope(scope) };
}

export async function openVersion(versionId: number, drafts: boolean): Promise<{ version: VersionInfo; scope: DataScope }> {
	const [version, { scope }] = await Promise.all([getVersion(versionId), getContext()]);
	if (!version || (!drafts && version.status !== 'published' && version.status !== 'archived')) throw new UserError('Versiyon bulunamadı.');
	return { version, scope };
}

export interface SummaryRow {
	company: string;
	costCenter: string;
	account: string;
	budget: string;
	item: string;
	/** Kolon sırasıyla kuruş */
	amounts: number[];
}
export interface Summary {
	/** Ay (yyyyaa) ya da yıl */
	columns: number[];
	rows: SummaryRow[];
	/** Kolon başına kişi sayısı; yıllıkta ayların ortalaması */
	people: number[];
}

const code = (c: string, name: string) => (c ? `${c} ${name}` : '');

/** Yıl verilirse aylık, verilmezse 5 yıllık plan (bütçe yılı ve sonraki 4 yıl) */
export async function summaryOf(version: VersionInfo, scope: DataScope, year: number | null): Promise<Summary> {
	const budgetYear = Math.floor(version.lastMonth / 100);
	const period: [YM, YM] = year === null ? [budgetYear * 100 + 1, (budgetYear + FOLLOWING_YEARS) * 100 + 12] : [year * 100 + 1, year * 100 + 12];
	const column = year === null ? sql<number>`${resultSummary.month} / 100` : sql<number>`${resultSummary.month}`;
	const rows = await db
		.select({
			company: companies.name,
			centerCode: costCenters.code,
			centerName: costCenters.name,
			accountCode: resultItems.accountCode,
			accountName: resultItems.accountName,
			budgetCode: resultItems.budgetCode,
			budgetName: resultItems.budgetName,
			item: resultItems.name,
			column,
			amount: sql<number>`sum(${resultSummary.amount})`.mapWith(Number)
		})
		.from(resultSummary)
		.innerJoin(costCenters, eq(costCenters.id, resultSummary.costCenterId))
		.innerJoin(companies, eq(companies.id, costCenters.companyId))
		.innerJoin(resultItems, eq(resultItems.id, resultSummary.itemId))
		.where(and(eq(resultSummary.versionId, version.id), between(resultSummary.month, ...period), centerFilter(scope)))
		.groupBy(
			companies.name,
			costCenters.code,
			costCenters.name,
			resultItems.accountCode,
			resultItems.accountName,
			resultItems.budgetCode,
			resultItems.budgetName,
			resultItems.name,
			column
		);
	const columns = [...new Set(rows.map((r) => r.column))].sort((a, b) => a - b);
	const at = new Map(columns.map((c, i) => [c, i]));
	const out = new Map<string, SummaryRow>();
	for (const r of rows) {
		const row: Omit<SummaryRow, 'amounts'> = {
			company: r.company,
			costCenter: `${r.centerCode} ${r.centerName}`,
			account: code(r.accountCode, r.accountName),
			budget: code(r.budgetCode, r.budgetName),
			item: r.item
		};
		const key = Object.values(row).join('\u0000');
		let entry = out.get(key);
		if (!entry) out.set(key, (entry = { ...row, amounts: columns.map(() => 0) }));
		entry.amounts[at.get(r.column)!] += r.amount;
	}
	const heads = await db
		.select({ month: resultHeads.month, people: sql<number>`sum(${resultHeads.people})`.mapWith(Number) })
		.from(resultHeads)
		.innerJoin(costCenters, eq(costCenters.id, resultHeads.costCenterId))
		.where(and(eq(resultHeads.versionId, version.id), between(resultHeads.month, ...period), centerFilter(scope)))
		.groupBy(resultHeads.month);
	const people = columns.map((c) => {
		const list = heads.filter((h) => (year === null ? Math.floor(h.month / 100) === c : h.month === c));
		return list.reduce((a, h) => a + h.people, 0) / 1_000_000 / (year === null ? 12 : 1);
	});
	return { columns, rows: [...out.values()], people };
}

/** Kişi bazlı aylık maliyet; tutar kapsamdaki maliyet merkezlerine düşen paydır */
export async function personReport(version: VersionInfo, scope: DataScope, year: number) {
	const rows = await db
		.select({
			id: persons.id,
			code: persons.code,
			name: persons.name,
			company: companies.name,
			center: costCenters.code,
			month: resultLines.month,
			amount: sql<number>`sum(${resultLines.amount})`.mapWith(Number)
		})
		.from(resultLines)
		.innerJoin(persons, eq(persons.id, resultLines.personId))
		.innerJoin(companies, eq(companies.id, persons.companyId))
		.innerJoin(costCenters, eq(costCenters.id, resultLines.costCenterId))
		.where(and(eq(resultLines.versionId, version.id), between(resultLines.month, year * 100 + 1, year * 100 + 12), centerFilter(scope)))
		.groupBy(persons.id, persons.code, persons.name, companies.name, costCenters.code, resultLines.month);
	const columns = [...new Set(rows.map((r) => r.month))].sort((a, b) => a - b);
	const at = new Map(columns.map((c, i) => [c, i]));
	const out = new Map<number, { id: number; code: string; name: string; company: string; centers: string[]; amounts: number[] }>();
	for (const r of rows) {
		let p = out.get(r.id);
		if (!p) out.set(r.id, (p = { id: r.id, code: r.code, name: r.name, company: r.company, centers: [], amounts: columns.map(() => 0) }));
		p.amounts[at.get(r.month)!] += r.amount;
		if (!p.centers.includes(r.center)) p.centers.push(r.center);
	}
	return { columns, rows: [...out.values()].map(({ centers, ...p }) => ({ ...p, center: centers.sort().join(', ') })) };
}

/** Bir kişinin bir yılının satırları; her satır onu belirleyen kuralla */
export async function personDetail(version: VersionInfo, scope: DataScope, personId: number, year: number) {
	const [person] = await db
		.select()
		.from(persons)
		.where(and(eq(persons.id, personId), eq(persons.versionId, version.id), personFilter(scope)));
	if (!person) throw new UserError('Kayıt bulunamadı.');
	const period = between(resultLines.month, year * 100 + 1, year * 100 + 12);
	const [lines, months] = await Promise.all([
		db
			.select({
				month: resultLines.month,
				center: costCenters.code,
				item: resultItems.name,
				account: resultItems.accountCode,
				budget: resultItems.budgetCode,
				rule: resultRules.rule,
				amount: resultLines.amount
			})
			.from(resultLines)
			.innerJoin(costCenters, eq(costCenters.id, resultLines.costCenterId))
			.innerJoin(resultItems, eq(resultItems.id, resultLines.itemId))
			.innerJoin(resultRules, eq(resultRules.id, resultLines.ruleId))
			.where(and(eq(resultLines.versionId, version.id), eq(resultLines.personId, personId), period, centerFilter(scope)))
			.orderBy(asc(resultLines.month), asc(resultLines.itemId)),
		db
			.select()
			.from(resultMonths)
			.where(and(eq(resultMonths.versionId, version.id), eq(resultMonths.personId, personId), between(resultMonths.month, year * 100 + 1, year * 100 + 12)))
			.orderBy(asc(resultMonths.month))
	]);
	return { code: person.code, name: person.name, lines, months: months.map(({ versionId: _v, personId: _p, ...m }) => m) };
}

/**
 * Aktarım dosyasının tabloları: bütçe yılının aylık genel tutarı, kişi sayısı, çalışma şekli ve sözleşme türü; sonraki
 * 4 yılın aylık genel tutarı. Kişi sayısı bölünmüş kişide oranıncadır.
 */
export async function transferTables(version: VersionInfo, scope: DataScope) {
	const year = Math.floor(version.lastMonth / 100);
	const general = (from: number, to: number) =>
		db
			.select({
				company: companies.name,
				center: costCenters.code,
				account: resultItems.accountCode,
				budget: resultItems.budgetCode,
				month: resultSummary.month,
				amount: sql<number>`sum(${resultSummary.amount})`.mapWith(Number),
				// Aynı koda giden birden çok ödeme kişiyi çoğaltmaz: en çok kişisi olan ödemenin sayısı
				people: sql<number>`max(${resultSummary.people})`.mapWith(Number)
			})
			.from(resultSummary)
			.innerJoin(costCenters, eq(costCenters.id, resultSummary.costCenterId))
			.innerJoin(companies, eq(companies.id, costCenters.companyId))
			.innerJoin(resultItems, eq(resultItems.id, resultSummary.itemId))
			.where(and(eq(resultSummary.versionId, version.id), between(resultSummary.month, from * 100 + 1, to * 100 + 12), centerFilter(scope)))
			.groupBy(companies.name, costCenters.code, resultItems.accountCode, resultItems.budgetCode, resultSummary.month)
			.orderBy(asc(companies.name), asc(costCenters.code), asc(resultItems.accountCode), asc(resultItems.budgetCode), asc(resultSummary.month));
	const heads = async () => {
		const rows = await db
			.select({
				company: companies.name,
				center: costCenters.code,
				month: resultHeads.month,
				workType: workTypes.name,
				contract: contractTypes.name,
				people: resultHeads.people
			})
			.from(resultHeads)
			.innerJoin(costCenters, eq(costCenters.id, resultHeads.costCenterId))
			.innerJoin(companies, eq(companies.id, costCenters.companyId))
			.innerJoin(workTypes, eq(workTypes.id, resultHeads.workTypeId))
			.leftJoin(contractTypes, eq(contractTypes.id, resultHeads.contractTypeId))
			.where(and(eq(resultHeads.versionId, version.id), between(resultHeads.month, year * 100 + 1, year * 100 + 12), centerFilter(scope)))
			.orderBy(asc(companies.name), asc(costCenters.code), asc(resultHeads.month));
		const group = (label: (r: (typeof rows)[number]) => string) => {
			const out = new Map<string, { company: string; center: string; month: number; label: string; people: number }>();
			for (const r of rows) {
				const key = [r.company, r.center, r.month, label(r)].join('\u0000');
				const old = out.get(key);
				if (old) old.people += r.people;
				else out.set(key, { company: r.company, center: r.center, month: r.month, label: label(r), people: r.people });
			}
			return [...out.values()];
		};
		return { total: group(() => ''), workTypes: group((r) => r.workType), contracts: group((r) => r.contract ?? '') };
	};
	const [current, following, headTables] = await Promise.all([general(year, year), general(year + 1, year + FOLLOWING_YEARS), heads()]);
	return { year, current, following, ...headTables };
}

/** Kişisi belli olmayan ödemelerin toplamı: kişi bazlı raporda görünmez, farkı açıklar */
export async function unassignedTotal(version: VersionInfo, scope: DataScope, year: number): Promise<number> {
	const [row] = await db
		.select({ amount: sql<number>`coalesce(sum(${resultLines.amount}), 0)`.mapWith(Number) })
		.from(resultLines)
		.innerJoin(costCenters, eq(costCenters.id, resultLines.costCenterId))
		.where(and(eq(resultLines.versionId, version.id), isNull(resultLines.personId), between(resultLines.month, year * 100 + 1, year * 100 + 12), centerFilter(scope)));
	return row.amount;
}
