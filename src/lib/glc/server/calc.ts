import { and, desc, eq, sql } from 'drizzle-orm';
import { prepareBudget } from '../engine/budget.js';
import { PPM } from '../engine/money.js';
import { addMonths, monthRange, type YM } from '../engine/month.js';
import type { Line, PersonMonth } from '../engine/types.js';
import { FOLLOWING_YEARS } from '../sheets/types.js';
import { currentUserId, type Transaction } from './audit.js';
import { getVersion, UserError, type VersionInfo } from './context.js';
import { db } from './db/index.js';
import { calcRuns, resultHeads, resultItems, resultLines, resultMonths, resultRules, resultSummary, versions } from './db/schema.js';
import { loadEngine } from './engine-input.js';

// Hesap sunucu sürecinde arka planda çalışır: kişiler küçük parçalarla işlenir, arada diğer isteklere sıra verilir.
// Sonuç tek transaction'da yazılır: hesap yarıda kalırsa önceki sonuç olduğu gibi durur.

/** Bu süreçte çalışan hesaplar; kayıtta "çalışıyor" olup burada olmayan hesap, sunucu yeniden başlayınca yarım kalmıştır */
const store = globalThis as typeof globalThis & { __glcRuns?: Set<number> };
const running = (store.__glcRuns ??= new Set<number>());

const BATCH = 50_000;
const SLICE_MS = 40;
const WARNING_LIMIT = 5_000;

export async function startCalculation(version: VersionInfo): Promise<void> {
	await failLost(version.id);
	const userId = currentUserId();
	// Onayla aynı satır kilitlenir: ya hesap başlar ve onay bekletilir ya da versiyon kilitlenir ve hesap başlamaz
	const run = await db.transaction(async (tx) => {
		const [current] = await tx.select({ status: versions.status }).from(versions).where(eq(versions.id, version.id)).for('no key update');
		if (current?.status !== 'draft') throw new UserError('Yalnızca taslak versiyon hesaplanır.');
		const [row] = await tx.insert(calcRuns).values({ versionId: version.id, status: 'running', userId }).onConflictDoNothing().returning();
		if (!row) throw new UserError('Bu versiyonun hesabı zaten çalışıyor.');
		// Kayıt görünür olmadan işaretlenir: araya giren istek hesabı yarım kalmış saymasın
		running.add(row.id);
		return row;
	});
	void execute(run.id, version).finally(() => running.delete(run.id));
}

/** Sunucu yeniden başlayınca yarım kalan hesabı kapatır */
export async function failLost(versionId: number): Promise<void> {
	const rows = await db
		.select({ id: calcRuns.id })
		.from(calcRuns)
		.where(and(eq(calcRuns.versionId, versionId), eq(calcRuns.status, 'running')));
	for (const { id } of rows)
		if (!running.has(id))
			await db.update(calcRuns).set({ status: 'failed', error: 'Sunucu yeniden başladı, hesap yarım kaldı.', finishedAt: new Date() }).where(eq(calcRuns.id, id));
}

export async function lastRun(versionId: number) {
	await failLost(versionId);
	const [run] = await db.select().from(calcRuns).where(eq(calcRuns.versionId, versionId)).orderBy(desc(calcRuns.id)).limit(1);
	return run ?? null;
}

async function execute(runId: number, { id: versionId }: VersionInfo): Promise<void> {
	try {
		// Okuma başlamadan güncel sayılır; hesap sürerken biri girdi değiştirirse yeniden eskir
		await db.update(versions).set({ stale: false }).where(eq(versions.id, versionId));
		const version = (await getVersion(versionId))!;
		const { lineCount, warnings } = await db.transaction((tx) => calculate(tx, runId, version));
		await db.update(calcRuns).set({ status: 'done', finishedAt: new Date(), lineCount, warnings }).where(eq(calcRuns.id, runId));
	} catch (err) {
		// Sorgu hatasının metni parametreleri (ücret) içerir: günlüğe yalnızca kodu yazılır
		const cause = err instanceof Error ? (err.cause as { code?: string } | undefined) : undefined;
		if (!(err instanceof UserError)) console.error('Hesap hatası:', cause ? (cause.code ?? 'veritabanı') : err);
		const message = err instanceof UserError ? JSON.stringify({ message: err.message, params: err.params }) : 'Hesap tamamlanamadı. Ayrıntı sunucu günlüğünde.';
		await db
			.update(calcRuns)
			.set({ status: 'failed', error: message, finishedAt: new Date() })
			.where(eq(calcRuns.id, runId))
			.catch(() => undefined);
		await db
			.update(versions)
			.set({ stale: true })
			.where(eq(versions.id, versionId))
			.catch(() => undefined);
	}
}

const ints = (values: (number | null)[]) => sql`${sql.param(values)}::int[]`;
const bigints = (values: number[]) => sql`${sql.param(values)}::bigint[]`;

async function calculate(tx: Transaction, runId: number, version: VersionInfo) {
	const versionId = version.id;
	const data = await loadEngine(tx, version);
	const plan = prepareBudget(data.input);
	const { lastMonth } = version;
	const following = monthRange(addMonths(lastMonth, 1), addMonths(lastMonth, FOLLOWING_YEARS * 12));

	for (const table of [resultLines, resultMonths, resultSummary, resultHeads, resultItems, resultRules]) await tx.delete(table).where(eq(table.versionId, versionId));

	// Motorun sıra numaraları → tablodaki kimlikler. Yeni kalem ve kural yazma sırasında eklenir.
	const itemIds: number[] = [];
	const ruleIds = new Map<string, number>();
	const saveItems = async () => {
		const added = data.items.slice(itemIds.length);
		if (added.length === 0) return;
		const rows = await tx
			.insert(resultItems)
			.values(added.map((i) => ({ ...i, versionId })))
			.returning({ id: resultItems.id });
		itemIds.push(...rows.map((r) => r.id));
	};
	const saveRules = async (rules: Iterable<string>) => {
		const added = [...new Set(rules)].filter((r) => !ruleIds.has(r));
		if (added.length === 0) return;
		const rows = await tx
			.insert(resultRules)
			.values(added.map((rule) => ({ versionId, rule })))
			.returning();
		for (const r of rows) ruleIds.set(r.rule, r.id);
	};

	let lineCount = 0;
	let lines: { personId: number | null; line: Line }[] = [];
	let personMonths: { personId: number; m: PersonMonth }[] = [];
	const flush = async () => {
		await saveItems();
		await saveRules(lines.map((l) => l.line.rule));
		if (lines.length)
			await tx.execute(sql`insert into result_lines (version_id, person_id, month, cost_center_id, item_id, rule_id, amount)
				select ${versionId}, * from unnest(${ints(lines.map((l) => l.personId))}, ${ints(lines.map((l) => l.line.month))}, ${ints(lines.map((l) => l.line.costCenterId))},
					${ints(lines.map((l) => itemIds[l.line.item]))}, ${ints(lines.map((l) => ruleIds.get(l.line.rule)!))}, ${bigints(lines.map((l) => l.line.amount))})`);
		if (personMonths.length)
			await tx.execute(sql`insert into result_months (version_id, person_id, month, days, sgk_base, carry_new, carry_used, cost)
				select ${versionId}, * from unnest(${ints(personMonths.map((x) => x.personId))}, ${ints(personMonths.map((x) => x.m.month))}, ${ints(personMonths.map((x) => x.m.days))},
					${bigints(personMonths.map((x) => x.m.sgkBase))}, ${bigints(personMonths.map((x) => x.m.carryNew))}, ${bigints(personMonths.map((x) => x.m.carryUsed))}, ${bigints(personMonths.map((x) => x.m.cost))})`);
		lineCount += lines.length;
		lines = [];
		personMonths = [];
	};

	const summary = new Map<string, { month: YM; costCenterId: number; item: number; amount: number; people: number }>();
	const summarize = (l: Line, people: number) => {
		const key = `${l.month}/${l.costCenterId}/${l.item}`;
		const row = summary.get(key);
		if (row) {
			row.amount += l.amount;
			row.people += people;
		} else summary.set(key, { month: l.month, costCenterId: l.costCenterId, item: l.item, amount: l.amount, people });
	};
	const heads = new Map<string, { month: YM; costCenterId: number; workTypeId: number; contractTypeId: number | null; people: number }>();
	const countHead = (i: number, month: YM) => {
		const { workTypeId, contractTypeId } = data.people[i];
		for (const s of data.input.persons[i].splits) {
			const key = `${month}/${s.costCenterId}/${workTypeId}/${contractTypeId}`;
			const row = heads.get(key);
			if (row) row.people += s.rate;
			else heads.set(key, { month, costCenterId: s.costCenterId, workTypeId, contractTypeId, people: s.rate });
		}
	};

	const warnings: Record<string, unknown>[] = [...data.notices, ...data.warnings, ...plan.warnings].map((w) => ({ ...w }));
	await db.update(calcRuns).set({ total: plan.count }).where(eq(calcRuns.id, runId));
	let slice = Date.now();
	for (let i = 0; i < plan.count; i++) {
		const r = plan.person(i);
		const rateOf = new Map(data.input.persons[i].splits.map((s) => [s.costCenterId, s.rate]));
		const counted = new Set<string>();
		let carried = false;
		for (const line of r.lines) {
			lines.push({ personId: r.personId, line });
			// Aynı kalemin iki satırı (farklı kural) kişiyi iki kez saydırmaz
			const key = `${line.month}/${line.costCenterId}/${line.item}`;
			summarize(line, counted.has(key) ? 0 : (rateOf.get(line.costCenterId) ?? PPM));
			counted.add(key);
			if (line.month > lastMonth) carried = true;
		}
		for (const m of r.months) {
			personMonths.push({ personId: r.personId, m });
			countHead(i, m.month);
		}
		if (carried) for (const m of following) countHead(i, m);
		if (warnings.length < WARNING_LIMIT) warnings.push(...r.warnings.map((w) => ({ ...w })));
		if (lines.length >= BATCH) {
			await flush();
			await db
				.update(calcRuns)
				.set({ progress: i + 1 })
				.where(eq(calcRuns.id, runId));
		}
		if (Date.now() - slice > SLICE_MS) {
			await new Promise((resolve) => setImmediate(resolve));
			slice = Date.now();
		}
	}
	for (const line of plan.unassigned()) {
		lines.push({ personId: null, line });
		summarize(line, 0);
	}
	await flush();

	const rows = [...summary.values()];
	for (let n = 0; n < rows.length; n += BATCH) {
		const part = rows.slice(n, n + BATCH);
		await tx.execute(sql`insert into result_summary (version_id, month, cost_center_id, item_id, amount, people)
			select ${versionId}, * from unnest(${ints(part.map((r) => r.month))}, ${ints(part.map((r) => r.costCenterId))}, ${ints(part.map((r) => itemIds[r.item]))},
				${bigints(part.map((r) => r.amount))}, ${bigints(part.map((r) => r.people))})`);
	}
	const headRows = [...heads.values()];
	for (let n = 0; n < headRows.length; n += 5_000) await tx.insert(resultHeads).values(headRows.slice(n, n + 5_000).map((h) => ({ ...h, versionId })));
	await db.update(calcRuns).set({ progress: plan.count }).where(eq(calcRuns.id, runId));
	return { lineCount, warnings };
}
