import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import { writeAudit } from './audit.js';
import { failLost } from './calc.js';
import { getContext, UserError } from './context.js';
import { db } from './db/index.js';
import { budgetPeriods, calcRuns, entries, overtimeWeights, persons, resultLines, resultMonths, scenarios, versions } from './db/schema.js';
import { getSettings } from './settings.js';

// Saklama süresi dolan versiyonlar kişilerden arındırılır: kişiler, kişi bazlı girişler, bordro satırları ve değişiklik
// kaydındaki içerik silinir. Şirket raporu ve bütçe aktarımı kişi bilgisi taşımayan özetten okunduğu için kalır.

/** Değişiklik kaydında içeriği kişisel veri olan tablolar */
const PERSONAL = ['persons', 'absences', 'absence_payments', 'person_incentives', 'overtime_weights', 'entries'];

/** Dönem bu yıldan önce bittiyse süresi dolmuştur. 0: sınırsız. */
export const expiredBefore = (retentionYears: number, today = new Date()): number | null =>
	retentionYears > 0 ? (today.getFullYear() - retentionYears) * 100 + 1 : null;

export async function expiredVersions() {
	const limit = expiredBefore((await getSettings()).retentionYears);
	if (limit === null) return [];
	return db
		.select({ id: versions.id, no: versions.no, status: versions.status, scenario: scenarios.name, period: budgetPeriods.name })
		.from(versions)
		.innerJoin(scenarios, eq(scenarios.id, versions.scenarioId))
		.innerJoin(budgetPeriods, eq(budgetPeriods.id, scenarios.periodId))
		.where(and(lt(budgetPeriods.lastMonth, limit), isNull(versions.anonymizedAt)))
		.orderBy(budgetPeriods.lastMonth, versions.id);
}

export async function anonymizeExpired(): Promise<number> {
	const { scope } = await getContext();
	if (!scope.all) throw new UserError('Kişi verisini yalnızca bütün verileri gören kullanıcı silebilir.');
	const { retentionYears } = await getSettings();
	const ids = (await expiredVersions()).map((r) => r.id);
	if (!ids.length) return 0;
	for (const id of ids) await failLost(id);
	await db.transaction(async (tx) => {
		// Hesap da aynı satırı kilitleyerek başlar: süren hesap silinen kişilerin satırlarını geri yazmasın
		const before = await tx.select().from(versions).where(inArray(versions.id, ids)).for('no key update');
		if (await tx.$count(calcRuns, and(inArray(calcRuns.versionId, ids), eq(calcRuns.status, 'running')))) throw new UserError('Hesap sürüyor, bitmesini bekleyin.');
		const list = sql.join(ids, sql`, `);
		for (const table of PERSONAL) {
			const own = sql`select id::text from ${sql.identifier(table)} where version_id in (${list})`;
			// Silinmiş kaydın versiyonu, kendi ekleme ya da silme satırındadır
			const deleted = sql`select record_id from audit_log where table_name = ${table} and coalesce(after, before) ->> 'versionId' in (${sql.join(
				ids.map((id) => sql`${String(id)}`),
				sql`, `
			)})`;
			await tx.execute(sql`update audit_log set before = null, after = null where table_name = ${table}
				and (created_at < now() - make_interval(years => ${retentionYears}::int) or record_id in (${own}) or record_id in (${deleted}))`);
		}
		await tx.delete(entries).where(and(inArray(entries.versionId, ids), sql`${entries.personId} is not null`));
		await tx.update(entries).set({ excludePersons: [], includePersons: [] }).where(inArray(entries.versionId, ids));
		await tx.delete(overtimeWeights).where(and(inArray(overtimeWeights.versionId, ids), sql`${overtimeWeights.personId} is not null`));
		await tx.delete(persons).where(inArray(persons.versionId, ids));
		await tx.delete(resultLines).where(inArray(resultLines.versionId, ids));
		await tx.delete(resultMonths).where(inArray(resultMonths.versionId, ids));
		await tx.update(calcRuns).set({ warnings: [], error: null }).where(inArray(calcRuns.versionId, ids));
		// Kişisiz taslak yeniden hesaplanıp kalan özeti silmesin
		const after = await tx
			.update(versions)
			.set({ anonymizedAt: sql`now()`, status: sql`case when ${versions.status} = 'published' then 'published' else 'archived' end` })
			.where(inArray(versions.id, ids))
			.returning();
		const old = new Map(before.map((r) => [r.id, r]));
		await writeAudit(
			tx,
			versions,
			after.map((r) => ({ before: old.get(r.id), after: r }))
		);
	});
	return ids.length;
}
