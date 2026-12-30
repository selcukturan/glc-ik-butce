import { and, count, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { followingYears } from '../sheets/types.js';
import { currentUserId, writeAudit, type Transaction } from './audit.js';
import { entryFilter, getScope, requireFullScope, type DataScope, UserError, type VersionInfo } from './context.js';
import { db } from './db/index.js';
import { budgetCodes, budgetPeriods, calcRuns, entries, inflationRates, resultItems, scenarios, versions } from './db/schema.js';
import { getSettings } from './settings.js';

export interface Blocker {
	message: string;
	params?: Record<string, string | number>;
	/** Eksiğin giderildiği ekran */
	href?: string;
}

const H = '/app/butce';

/**
 * Versiyonun onaya gönderilmesini engelleyenler (plan: kontrol bekleyen, eksik kod, eksik oran, güncel olmayan hesap).
 * Kontrol bekleyenlerden yalnızca kapsamdakiler sayılır; onaya zaten yalnızca bütün verileri gören gönderir.
 */
export async function blockersOf(tx: Transaction | typeof db, version: VersionInfo, scope: DataScope): Promise<Blocker[]> {
	const out: Blocker[] = [];
	const runs = await tx.selectDistinct({ status: calcRuns.status }).from(calcRuns).where(eq(calcRuns.versionId, version.id));
	if (runs.some((r) => r.status === 'running')) out.push({ message: 'Hesap sürüyor, bitmesini bekleyin.' });
	else if (!runs.some((r) => r.status === 'done')) out.push({ message: 'Versiyon henüz hesaplanmadı.' });
	else if (version.stale) out.push({ message: 'Hesaptan sonra girdi değişti, yeniden hesaplayın.' });

	const pending = await tx
		.select({ kind: entries.kind, n: count() })
		.from(entries)
		.where(and(eq(entries.versionId, version.id), eq(entries.pending, true), entryFilter(scope)))
		.groupBy(entries.kind);
	const waiting = (recurring: boolean) => pending.filter((p) => (p.kind === 'recurring') === recurring).reduce((a, p) => a + p.n, 0);
	const recurring = waiting(true);
	const other = waiting(false);
	if (recurring) out.push({ message: 'Kontrol bekleyen yinelenen ödeme: {count}', params: { count: recurring }, href: `${H}/hesap/yinelenen` });
	if (other) out.push({ message: 'Kontrol bekleyen yemek ve sigorta: {count}', params: { count: other }, href: `${H}/hesap/yemek-sigorta` });

	const uncoded = await tx
		.selectDistinct({ name: resultItems.name })
		.from(resultItems)
		.where(and(eq(resultItems.versionId, version.id), eq(resultItems.accountCode, '')));
	if (uncoded.length) out.push({ message: 'Muhasebe ve bütçe kodu eksik: {names}', params: { names: uncoded.map((r) => r.name).join(', ') }, href: `${H}/yonetim/kod` });

	const used = (
		await tx
			.selectDistinct({ code: resultItems.budgetCode })
			.from(resultItems)
			.where(and(eq(resultItems.versionId, version.id), ne(resultItems.budgetCode, '')))
	).map((r) => r.code);
	if (used.length) {
		const rows = await tx
			.select({ code: budgetCodes.code, rates: inflationRates.rates })
			.from(budgetCodes)
			.leftJoin(inflationRates, and(eq(inflationRates.budgetCodeId, budgetCodes.id), eq(inflationRates.versionId, version.id)))
			.where(inArray(budgetCodes.code, used));
		const years = followingYears(version);
		const missing = rows.filter((r) => years.some((y) => r.rates?.[y] === undefined)).map((r) => r.code);
		if (missing.length) out.push({ message: 'Enflasyon oranı eksik bütçe kodları: {names}', params: { names: missing.join(', ') }, href: `${H}/parametre/enflasyon` });
	}
	return out;
}

/** Birinci onay: hazırlayan onaylar, girdiler kilitlenir */
export async function prepareVersion(version: VersionInfo): Promise<void> {
	const userId = currentUserId();
	const scope = await getScope(userId);
	requireFullScope(scope);
	await db.transaction(async (tx) => {
		const [before] = await tx.select().from(versions).where(eq(versions.id, version.id)).for('no key update');
		if (before?.status !== 'draft') throw new UserError('Yalnızca taslak versiyon onaya gönderilir.');
		const [first] = await blockersOf(tx, { ...version, stale: before.stale }, scope);
		if (first) throw new UserError(first.message, first.params);
		const [after] = await tx
			.update(versions)
			.set({ status: 'prepared', preparedBy: userId, preparedAt: new Date(), rejectReason: null })
			.where(eq(versions.id, version.id))
			.returning();
		await writeAudit(tx, versions, [{ before, after }], userId);
	});
}

/** İkinci onay: versiyon kalıcı olarak kilitlenir, dönemin yayındaki eski versiyonu arşive geçer */
export async function publishVersion(id: number): Promise<void> {
	const userId = currentUserId();
	requireFullScope(await getScope(userId));
	await db.transaction(async (tx) => {
		// Aynı dönemde iki yayın aynı anda verilmesin
		await tx.execute(sql`select pg_advisory_xact_lock(hashtext('glc.publish'))`);
		const before = await lockPrepared(tx, id);
		if ((await getSettings(tx)).separateApprovers && before.preparedBy === userId) throw new UserError('Yayın onayını, birinci onayı veren kişiden başkası vermeli.');
		const [scenario] = await tx.select().from(scenarios).where(eq(scenarios.id, before.scenarioId));
		const old = await tx
			.select({ id: versions.id })
			.from(versions)
			.innerJoin(scenarios, eq(scenarios.id, versions.scenarioId))
			.where(and(eq(scenarios.periodId, scenario.periodId), eq(versions.status, 'published')));
		for (const o of old) {
			const [was] = await tx.select().from(versions).where(eq(versions.id, o.id));
			const [archived] = await tx.update(versions).set({ status: 'archived' }).where(eq(versions.id, o.id)).returning();
			await writeAudit(tx, versions, [{ before: was, after: archived }], userId);
		}
		const [after] = await tx.update(versions).set({ status: 'published', publishedBy: userId, publishedAt: new Date() }).where(eq(versions.id, id)).returning();
		await writeAudit(tx, versions, [{ before, after }], userId);
	});
}

/** Yayın onayı verilmedi: versiyon gerekçesiyle taslağa döner */
export async function rejectVersion(id: number, reason: string): Promise<void> {
	requireFullScope(await getScope(currentUserId()));
	await db.transaction(async (tx) => {
		const before = await lockPrepared(tx, id);
		const [after] = await tx.update(versions).set({ status: 'draft', rejectReason: reason, preparedBy: null, preparedAt: null }).where(eq(versions.id, id)).returning();
		await writeAudit(tx, versions, [{ before, after }]);
	});
}

async function lockPrepared(tx: Transaction, id: number) {
	const [row] = await tx.select().from(versions).where(eq(versions.id, id)).for('update');
	if (row?.status !== 'prepared') throw new UserError('Versiyon yayın onayı beklemiyor.');
	return row;
}

/** Onay ekranı: yayın onayı bekleyenler ve sonuçlanmış versiyonlar */
export async function approvalList() {
	const me = currentUserId();
	const [rows, settings, scope] = await Promise.all([
		db
			.select({
				id: versions.id,
				no: versions.no,
				note: versions.note,
				status: versions.status,
				preparedBy: versions.preparedBy,
				preparedAt: versions.preparedAt,
				publishedAt: versions.publishedAt,
				scenario: scenarios.name,
				period: budgetPeriods.name,
				periodId: budgetPeriods.id
			})
			.from(versions)
			.innerJoin(scenarios, eq(scenarios.id, versions.scenarioId))
			.innerJoin(budgetPeriods, eq(budgetPeriods.id, scenarios.periodId))
			.where(ne(versions.status, 'draft'))
			.orderBy(desc(budgetPeriods.lastMonth), desc(versions.preparedAt)),
		getSettings(),
		getScope(me)
	]);
	return rows.map(({ preparedBy, preparedAt, publishedAt, ...r }) => ({
		...r,
		preparedAt: preparedAt?.toISOString() ?? null,
		publishedAt: publishedAt?.toISOString() ?? null,
		/** scope: kullanıcı bütün verileri görmüyor; same: birinci onayı kendisi verdi ve iki onayı farklı kişiler vermeli */
		blocked: !scope.all ? ('scope' as const) : settings.separateApprovers && preparedBy === me ? ('same' as const) : null
	}));
}
