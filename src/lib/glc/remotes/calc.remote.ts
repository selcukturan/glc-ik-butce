import { command, query } from '$app/server';
import { and, eq, sql } from 'drizzle-orm';
import * as v from 'valibot';
import { requirePermission } from '#lib/server/acl.js';
import { approvalList, blockersOf, prepareVersion, publishVersion, rejectVersion } from '../server/approval.js';
import { lastRun, startCalculation } from '../server/calc.js';
import { writeAudit } from '../server/audit.js';
import { entryFilter, getContext, getVersion, hasScope, lockDraft, personFilter, requireVersion, UserError, type Context } from '../server/context.js';
import { db } from '../server/db/index.js';
import { entries, paymentTypes, persons, resultSummary, versions } from '../server/db/schema.js';
import { guard } from '../server/guard.js';

const RESOURCE = 'butce.hesap.hesaplama';
const APPROVAL = 'butce.yonetim.onay';
const id = v.pipe(v.number(), v.integer());

/** Hesaplayan her veriyi görmek zorunda değildir ama hiç kapsamı olmayan başlatamaz */
function workVersion(ctx: Context) {
	if (!hasScope(ctx.scope)) throw new UserError('Veri kapsamınız yok');
	return requireVersion(ctx);
}

export const getCalculation = query(async () => {
	await requirePermission(RESOURCE, 'list'); // 🔒
	return guard(async () => {
		const ctx = await getContext();
		if (!ctx.version) return null;
		const inScope = hasScope(ctx.scope);
		// Kapsamı olmayan yalnızca versiyonun adını görür
		const run = inScope ? await lastRun(ctx.version.id) : null;
		// Versiyon hesaptan sonra okunur: hesap arada biterse bitmiş hesabın yanında eski "güncel değil" bilgisi kalmasın
		const version = await getVersion(ctx.version.id);
		if (!version) return null;
		const [blockers, people, visible, totals] = await Promise.all([
			inScope ? blockersOf(db, version, ctx.scope) : [],
			db.$count(persons, eq(persons.versionId, version.id)),
			db
				.select({ id: persons.id, code: persons.code, name: persons.name })
				.from(persons)
				.where(sql`${persons.versionId} = ${version.id} and ${personFilter(ctx.scope) ?? sql`true`}`),
			ctx.scope.all
				? db
						.select({ year: sql<number>`${resultSummary.month} / 100`, amount: sql<number>`sum(${resultSummary.amount})`.mapWith(Number) })
						.from(resultSummary)
						.where(eq(resultSummary.versionId, version.id))
						.groupBy(sql`1`)
						.orderBy(sql`1`)
				: []
		]);
		// Uyarıda yalnızca kapsamdaki kişiler ve girişler görünür; silinmiş girişin uyarısını tam kapsam görür
		const nameOf = new Map(visible.map((p) => [p.id, `${p.code} ${p.name}`]));
		const entryRows = await db
			.select({ id: entries.id, type: paymentTypes.name })
			.from(entries)
			.innerJoin(paymentTypes, eq(paymentTypes.id, entries.paymentTypeId))
			.where(and(eq(entries.versionId, version.id), entryFilter(ctx.scope)));
		const typeOf = new Map(entryRows.map((e) => [e.id, e.type]));
		const warnings = ((run?.warnings ?? []) as { code: string; personId?: number; entryId?: number; month?: number; value?: number; year?: number; name?: string }[])
			.filter((w) => (w.personId === undefined || nameOf.has(w.personId)) && (w.entryId === undefined || ctx.scope.all || typeOf.has(w.entryId)))
			.map(({ personId, entryId, ...w }) => ({
				...w,
				person: personId === undefined ? undefined : nameOf.get(personId),
				entry: entryId === undefined ? undefined : typeOf.get(entryId)
			}));
		return {
			version,
			hasScope: inScope,
			fullScope: ctx.scope.all,
			empty: !inScope || people === 0,
			// Kurumun kişi ve satır sayısını yalnızca bütün verileri gören bilir; diğerlerinde ilerleme yüzdedir
			people: ctx.scope.all ? people : null,
			blockers,
			totals,
			run: run && {
				...run,
				...(!ctx.scope.all && { progress: Math.floor((run.progress * 100) / Math.max(1, run.total)), total: 100, lineCount: null }),
				warnings: undefined,
				startedAt: run.startedAt.toISOString(),
				finishedAt: run.finishedAt?.toISOString() ?? null
			},
			warnings
		};
	});
});

export const calculate = command(async () => {
	await requirePermission(RESOURCE, 'create'); // 🔒
	await guard(async () => startCalculation(workVersion(await getContext())));
	await getCalculation().refresh();
});

/** 270 saati aşan kişilerde saatin sınıra indirilmesi teklifi: kabul ya da geri alma */
export const limitOvertime = command(v.boolean(), async (value) => {
	await requirePermission(RESOURCE, 'create'); // 🔒
	await guard(async () => {
		const version = workVersion(await getContext());
		await db.transaction(async (tx) => {
			await lockDraft(tx, version.id);
			const [after] = await tx.update(versions).set({ limitYearlyOvertime: value }).where(eq(versions.id, version.id)).returning();
			await writeAudit(tx, versions, [{ before: { ...after, limitYearlyOvertime: version.limitYearlyOvertime }, after }]);
		});
	});
	await getCalculation().refresh();
});

/** Birinci onay */
export const prepare = command(async () => {
	await requirePermission(RESOURCE, 'update'); // 🔒
	await guard(async () => prepareVersion(requireVersion(await getContext())));
	await getCalculation().refresh();
});

export const getApprovals = query(async () => {
	await requirePermission(APPROVAL, 'list'); // 🔒
	return guard(approvalList);
});

/** İkinci onay */
export const publish = command(id, async (versionId) => {
	await requirePermission(APPROVAL, 'update'); // 🔒
	await guard(() => publishVersion(versionId));
	await getApprovals().refresh();
});

export const reject = command(v.object({ versionId: id, reason: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(500)) }), async ({ versionId, reason }) => {
	await requirePermission(APPROVAL, 'update'); // 🔒
	await guard(() => rejectVersion(versionId, reason));
	await getApprovals().refresh();
});
