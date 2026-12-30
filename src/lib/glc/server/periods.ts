import { and, asc, desc, eq, inArray, isNotNull, ne, notBetween, or, sql } from 'drizzle-orm';
import { monthDiff, type YM } from '../engine/month.js';
import { currentUserId, writeAudit, type Transaction } from './audit.js';
import { getContext, getVersion, lockDraft, UserError } from './context.js';
import { db } from './db/index.js';
import { budgetPeriods, persons, raises, scenarios, userVersions, versions, workdays } from './db/schema.js';

// Bütçe dönemi → senaryo → versiyon. Yeni bütçe bir senaryo ve boş bir versiyonla açılır.

export async function listPeriods() {
	const [ctx, periods, allScenarios, allVersions] = await Promise.all([
		getContext(),
		db.select().from(budgetPeriods).orderBy(desc(budgetPeriods.lastMonth), asc(budgetPeriods.name)),
		db.select().from(scenarios).orderBy(asc(scenarios.id)),
		db
			.select({
				id: versions.id,
				scenarioId: versions.scenarioId,
				no: versions.no,
				note: versions.note,
				status: versions.status,
				stale: versions.stale,
				rejectReason: versions.rejectReason,
				createdAt: versions.createdAt,
				publishedAt: versions.publishedAt,
				anonymizedAt: versions.anonymizedAt
			})
			.from(versions)
			.orderBy(desc(versions.no))
	]);
	return {
		selected: ctx.version?.id ?? null,
		canDelete: ctx.scope.all,
		periods: periods.map((p) => ({
			...p,
			scenarios: allScenarios.filter((s) => s.periodId === p.id).map((s) => ({ ...s, versions: allVersions.filter((v) => v.scenarioId === s.id) }))
		}))
	};
}
export type PeriodList = Awaited<ReturnType<typeof listPeriods>>;

export interface PeriodValues {
	name: string;
	lastPayrollMonth: YM;
	firstMonth: YM;
	lastMonth: YM;
}

function checkPeriod(p: PeriodValues) {
	if (p.lastPayrollMonth >= p.firstMonth) throw new UserError('İlk hesaplama ayı, son bordro ayından sonra olmalı.');
	const months = monthDiff(p.firstMonth, p.lastMonth) + 1;
	if (months < 12) throw new UserError('Hesaplama en az 12 ay sürmeli: bütçe yılı, son hesaplama ayıyla biten 12 aydır.');
	if (months > 24) throw new UserError('Hesaplama en çok 24 ay sürebilir.');
	if (p.lastMonth % 100 !== 12) throw new UserError('Son hesaplama ayı Aralık olmalı.');
}

const select = (tx: Transaction, userId: string, versionId: number) =>
	tx.insert(userVersions).values({ userId, versionId }).onConflictDoUpdate({ target: userVersions.userId, set: { versionId } });

export async function createPeriod(values: PeriodValues): Promise<void> {
	checkPeriod(values);
	const userId = currentUserId();
	await db.transaction(async (tx) => {
		const [period] = await tx.insert(budgetPeriods).values(values).returning();
		await writeAudit(tx, budgetPeriods, [{ after: period }]);
		await addScenario(tx, userId, period.id, 'Temel', null);
	});
}

/** Tarihler yalnızca bütün versiyonlar taslakken ve hiçbirinde kişi yokken değişir: girilmiş aylar dönemin dışında kalmasın */
export async function updatePeriod(id: number, values: PeriodValues): Promise<void> {
	checkPeriod(values);
	await db.transaction(async (tx) => {
		const [before] = await tx.select().from(budgetPeriods).where(eq(budgetPeriods.id, id)).for('update');
		if (!before) throw new UserError('Kayıt bulunamadı.');
		const moved = before.firstMonth !== values.firstMonth || before.lastMonth !== values.lastMonth || before.lastPayrollMonth !== values.lastPayrollMonth;
		if (moved) {
			const filled = await tx
				.select({ id: versions.id })
				.from(versions)
				.innerJoin(scenarios, eq(scenarios.id, versions.scenarioId))
				.leftJoin(persons, eq(persons.versionId, versions.id))
				.where(and(eq(scenarios.periodId, id), or(ne(versions.status, 'draft'), isNotNull(persons.id))))
				.limit(1);
			if (filled.length) throw new UserError('Kişi girilmiş ya da versiyonu kilitlenmiş dönemin tarihleri değişmez. Yeni dönem açıp versiyonu oraya kopyalayın.');
			await tx
				.update(versions)
				.set({ stale: true })
				.where(inArray(versions.scenarioId, tx.select({ id: scenarios.id }).from(scenarios).where(eq(scenarios.periodId, id))));
		}
		const [after] = await tx.update(budgetPeriods).set(values).where(eq(budgetPeriods.id, id)).returning();
		await writeAudit(tx, budgetPeriods, [{ before, after }]);
	});
}

async function addVersion(tx: Transaction, userId: string, scenarioId: number, note: string | null): Promise<number> {
	const [{ no }] = await tx
		.select({ no: sql<number>`coalesce(max(${versions.no}), 0) + 1`.mapWith(Number) })
		.from(versions)
		.where(eq(versions.scenarioId, scenarioId));
	const [version] = await tx.insert(versions).values({ scenarioId, no, note, createdBy: userId }).returning();
	await writeAudit(tx, versions, [{ after: version }]);
	return version.id;
}

async function addScenario(tx: Transaction, userId: string, periodId: number, name: string, copyFrom: number | null): Promise<void> {
	const [scenario] = await tx.insert(scenarios).values({ periodId, name }).returning();
	await writeAudit(tx, scenarios, [{ after: scenario }]);
	const versionId = await addVersion(tx, userId, scenario.id, null);
	if (copyFrom !== null) await copyInputs(tx, copyFrom, versionId);
	await select(tx, userId, versionId);
}

export const createScenario = (periodId: number, name: string, copyFrom: number | null) =>
	db.transaction((tx) => addScenario(tx, currentUserId(), periodId, name, copyFrom));

export async function createVersion(scenarioId: number, note: string | null, copyFrom: number | null): Promise<void> {
	const userId = currentUserId();
	await db.transaction(async (tx) => {
		// Aynı anda iki versiyon aynı numarayı almasın
		const [scenario] = await tx.select().from(scenarios).where(eq(scenarios.id, scenarioId)).for('update');
		if (!scenario) throw new UserError('Senaryo bulunamadı.');
		const versionId = await addVersion(tx, userId, scenarioId, note);
		if (copyFrom !== null) await copyInputs(tx, copyFrom, versionId);
		await select(tx, userId, versionId);
	});
}

export async function selectVersion(versionId: number): Promise<void> {
	if (!(await getVersion(versionId))) throw new UserError('Versiyon bulunamadı.');
	const userId = currentUserId();
	await db.transaction((tx) => select(tx, userId, versionId));
}

/** Yalnızca taslak silinir. Boş kalan senaryo ve dönem de silinir. */
export async function deleteVersion(versionId: number): Promise<void> {
	const { scope } = await getContext();
	if (!scope.all) throw new UserError('Versiyonu yalnızca bütün verileri gören kullanıcı silebilir.');
	await db.transaction(async (tx) => {
		await lockDraft(tx, versionId);
		const [before] = await tx.delete(versions).where(eq(versions.id, versionId)).returning();
		await writeAudit(tx, versions, [{ before }]);
		if (await tx.$count(versions, eq(versions.scenarioId, before.scenarioId))) return;
		const [scenario] = await tx.delete(scenarios).where(eq(scenarios.id, before.scenarioId)).returning();
		await writeAudit(tx, scenarios, [{ before: scenario }]);
		if (await tx.$count(scenarios, eq(scenarios.periodId, scenario.periodId))) return;
		const [period] = await tx.delete(budgetPeriods).where(eq(budgetPeriods.id, scenario.periodId)).returning();
		await writeAudit(tx, budgetPeriods, [{ before: period }]);
	});
}

/**
 * Bir versiyonun bütün girdilerini boş bir versiyona kopyalar. Kişilerin kimliği değişir; hariç ve dahil listeleri yeni
 * kimliklere çevrilir. Dönem farklıysa dönemin dışında kalan aylar atılır, yinelenen ödemeler ilk aydan başlar.
 */
export async function copyInputs(tx: Transaction, from: number, to: number): Promise<void> {
	const [source, target] = await Promise.all([versionPeriod(tx, from), versionPeriod(tx, to)]);
	if (source.anonymized) throw new UserError('Kişilerden arındırılmış versiyon kopyalanamaz.');

	await tx.execute(sql`insert into persons (version_id, company_id, code, name, hire_date, exit_date, exit_reason, organization_id, cost_center1_id, rate1, cost_center2_id, rate2,
			cost_center3_id, rate3, job_id, job_type_id, class_id, work_type_id, contract_type_id, weekly_hours, part_ratio, tax_base, carry1, carry2, payroll)
		select ${to}, company_id, code, name, hire_date, exit_date, exit_reason, organization_id, cost_center1_id, rate1, cost_center2_id, rate2,
			cost_center3_id, rate3, job_id, job_type_id, class_id, work_type_id, contract_type_id, weekly_hours, part_ratio, tax_base, carry1, carry2, payroll
		from persons where version_id = ${from} order by id`);
	// Eşleme bir kez hesaplanır; satır satır aranırsa 5.000 kişide yavaşlar
	await tx.execute(sql`create temp table person_map on commit drop as
		select o.id as old_id, n.id as new_id from persons o join persons n on n.version_id = ${to} and n.company_id = o.company_id and n.code = o.code where o.version_id = ${from}`);
	const remap = (column: string) => sql.raw(`coalesce((select array_agg(m.new_id order by m.new_id) from person_map m where m.old_id = any(${column})), '{}')`);

	await tx.execute(sql`insert into absences (version_id, person_id, reason, start_date, return_date, net, wage, source)
		select ${to}, m.new_id, a.reason, a.start_date, a.return_date, a.net, a.wage, a.source from absences a join person_map m on m.old_id = a.person_id`);
	await tx.execute(sql`insert into absence_payments (version_id, person_id, payment_type_id, net, amount)
		select ${to}, m.new_id, a.payment_type_id, a.net, a.amount from absence_payments a join person_map m on m.old_id = a.person_id`);
	await tx.execute(sql`insert into person_incentives (version_id, person_id, kind, until, rd_time, education)
		select ${to}, m.new_id, i.kind, i.until, i.rd_time, i.education from person_incentives i join person_map m on m.old_id = i.person_id`);
	await tx.execute(sql`insert into entries (version_id, kind, payment_type_id, person_id, company_id, organization_id, cost_center_id, class_id, job_id, job_type_id,
			exclude_job_types, exclude_jobs, exclude_persons, include_persons, method, net, start_month, amount, family_amount, daily, months, annual_year, annual_amount,
			people, overtime_type, hours_total, weighted, pending, source, estimated, batch)
		select ${to}, e.kind, e.payment_type_id, m.new_id, e.company_id, e.organization_id, e.cost_center_id, e.class_id, e.job_id, e.job_type_id,
			e.exclude_job_types, e.exclude_jobs, ${remap('e.exclude_persons')}, ${remap('e.include_persons')}, e.method, e.net, e.start_month, e.amount, e.family_amount, e.daily, e.months,
			e.annual_year, e.annual_amount, e.people, e.overtime_type, e.hours_total, e.weighted, e.pending, e.source, e.estimated, e.batch
		from entries e left join person_map m on m.old_id = e.person_id where e.version_id = ${from} order by e.id`);
	await tx.execute(sql`insert into overtime_weights (version_id, job_id, person_id, value)
		select ${to}, w.job_id, m.new_id, w.value from overtime_weights w left join person_map m on m.old_id = w.person_id where w.version_id = ${from}`);
	await tx.execute(
		sql`insert into raises (version_id, month, job_id, recurring, extra) select ${to}, month, job_id, recurring, extra from raises where version_id = ${from}`
	);
	await tx.execute(sql`insert into workdays (version_id, month, days, note) select ${to}, month, days, note from workdays where version_id = ${from}`);
	await tx.execute(
		sql`insert into inflation_rates (version_id, budget_code_id, rates) select ${to}, budget_code_id, rates from inflation_rates where version_id = ${from}`
	);
	await tx.execute(sql`insert into legal_estimates (version_id, year, rate) select ${to}, year, rate from legal_estimates where version_id = ${from}`);
	await tx.execute(sql`update versions set limit_yearly_overtime = (select limit_yearly_overtime from versions where id = ${from}) where id = ${to}`);

	if (source.firstMonth === target.firstMonth && source.lastMonth === target.lastMonth) return;
	const { firstMonth: first, lastMonth: last } = target;
	await tx.delete(raises).where(and(eq(raises.versionId, to), notBetween(raises.month, first, last)));
	await tx.delete(workdays).where(and(eq(workdays.versionId, to), notBetween(workdays.month, first, last)));
	await tx.execute(sql`update entries set start_month = ${first} where version_id = ${to} and start_month < ${first} and kind <> 'unassigned'`);
	await tx.execute(sql`update entries set months = coalesce((select jsonb_object_agg(key, value) from jsonb_each(months) where key::int between ${first} and ${last}), '{}')
		where version_id = ${to} and months <> '{}'`);
	await tx.execute(sql`delete from entries where version_id = ${to} and (start_month > ${last} or (kind = 'unassigned' and start_month < ${first})
		or (kind in ('overtime', 'bonus', 'extra') and months = '{}' and (annual_year is null or annual_year * 100 + 12 < ${first})))`);
	// Biriken matrah ve devir önceki dönemin son bordrosundandır
	await tx.update(persons).set({ taxBase: null, carry1: 0, carry2: 0, payroll: null }).where(eq(persons.versionId, to));
}

async function versionPeriod(tx: Transaction, id: number) {
	const [p] = await tx
		.select({ firstMonth: budgetPeriods.firstMonth, lastMonth: budgetPeriods.lastMonth, anonymized: versions.anonymizedAt })
		.from(versions)
		.innerJoin(scenarios, eq(scenarios.id, versions.scenarioId))
		.innerJoin(budgetPeriods, eq(budgetPeriods.id, scenarios.periodId))
		.where(eq(versions.id, id));
	if (!p) throw new UserError('Versiyon bulunamadı.');
	return p;
}
