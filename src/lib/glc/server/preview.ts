import { and, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import { previewEntry, type ExcludeReason } from '../engine/preview.js';
import type { RowError } from '../sheets/types.js';
import { writeAudit, type Transaction } from './audit.js';
import { entryFilter, getContext, lockDraft, requireVersion, UserError, type Context } from './context.js';
import { db } from './db/index.js';
import { entries } from './db/schema.js';
import { loadEngine, toEngineEntry } from './engine-input.js';
import { checkRow, type RowArgs, type ScreenStore } from './sheets/store.js';

export interface PreviewResult {
	errors: RowError[];
	month?: number;
	hours?: boolean;
	total?: number;
	/** İlk SHOWN kişi; sayılar bütün kişilerindir */
	included?: { name: string; value: number }[];
	includedCount?: number;
	excluded?: { name: string; reason: ExcludeReason }[];
	excludedCount?: number;
}
const SHOWN = 300;
/** Kaydedilmemiş giriş, kaydedilince en yeni giriş olur */
const UNSAVED = Number.MAX_SAFE_INTEGER;

/** Giriş kaydedilirse kime ne kadar yazılacağı ve kimin hariç kalacağı */
export async function previewRow(screen: ScreenStore, args: RowArgs): Promise<PreviewResult> {
	const { store, ctx, errors, values } = await checkRow(screen, args);
	if (errors.length) return { errors };
	if (store.table !== entries) throw new UserError('Bu sayfada dağılım yok.');
	const data = await loadEngine(db, requireVersion(ctx), false);
	const row = { ...EMPTY, ...store.constants, ...values, id: args.id === null ? UNSAVED : Number(args.id) } as typeof entries.$inferSelect;
	const result = previewEntry(data.input, toEngineEntry(row));
	if (!result) return { errors: [{ column: '', message: 'Giriş, hesaplanan aylara tutar yazmıyor.' }] };
	const name = (i: number) => `${data.people[i].code} ${data.people[i].name}`;
	return {
		errors: [],
		month: result.month,
		hours: row.kind === 'overtime',
		total: result.included.reduce((a, x) => a + x.value, 0),
		included: result.included.slice(0, SHOWN).map((x) => ({ name: name(x.index), value: x.value })),
		includedCount: result.included.length,
		excluded: result.excluded.slice(0, SHOWN).map((x) => ({ name: name(x.index), reason: x.reason })),
		excludedCount: result.excluded.length
	};
}

const EMPTY: Omit<typeof entries.$inferSelect, 'id' | 'kind' | 'versionId' | 'paymentTypeId' | 'createdAt'> = {
	personId: null,
	companyId: null,
	organizationId: null,
	costCenterId: null,
	classId: null,
	jobId: null,
	jobTypeId: null,
	excludeJobTypes: [],
	excludeJobs: [],
	excludePersons: [],
	includePersons: [],
	method: 'person',
	net: false,
	startMonth: null,
	amount: 0,
	familyAmount: 0,
	daily: false,
	months: {},
	annualYear: null,
	annualAmount: null,
	people: null,
	overtimeType: null,
	hoursTotal: false,
	weighted: false,
	pending: false,
	source: 'manual',
	estimated: false,
	batch: null
};

// ------------------------------------------------------------------ Son yüklemeyi geri alma

const kindsOf = (screen: ScreenStore) =>
	Object.values(screen.stores)
		.filter((s) => s.table === entries)
		.map((s) => s.constants!.kind as (typeof entries.$inferSelect)['kind']);

const uploaded = (screen: ScreenStore, ctx: Context, batch?: string) =>
	and(
		eq(entries.versionId, requireVersion(ctx).id),
		inArray(entries.kind, kindsOf(screen)),
		batch === undefined ? isNotNull(entries.batch) : eq(entries.batch, batch),
		entryFilter(ctx.scope)
	);

/** Ekrana dosyadan eklenen son satırlar; geri alınacak yükleme yoksa null */
export async function lastUpload(screen: ScreenStore): Promise<{ batch: string; count: number } | null> {
	return lastBatch(db, screen, await getContext());
}

async function lastBatch(reader: Transaction | typeof db, screen: ScreenStore, ctx: Context): Promise<{ batch: string; count: number } | null> {
	if (!ctx.version || kindsOf(screen).length === 0) return null;
	const [last] = await reader.select({ batch: entries.batch }).from(entries).where(uploaded(screen, ctx)).orderBy(desc(entries.batch)).limit(1);
	return last ? { batch: last.batch!, count: await reader.$count(entries, uploaded(screen, ctx, last.batch!)) } : null;
}

export async function undoUpload(screen: ScreenStore, args: { versionId: number; batch: string }): Promise<number> {
	const ctx = await getContext();
	if (requireVersion(ctx).id !== args.versionId) throw new UserError('Üzerinde çalıştığınız versiyon başka bir sekmede değişti. Sayfayı yenileyin.');
	return db.transaction(async (tx) => {
		await lockDraft(tx, args.versionId);
		// Ekrandaki bilgi eskimiş olabilir: yalnızca son yükleme geri alınır
		if ((await lastBatch(tx, screen, ctx))?.batch !== args.batch) throw new UserError('Bu arada yeni bir yükleme yapılmış. Sayfayı yenileyin.');
		const rows = await tx
			.delete(entries)
			.where(uploaded(screen, ctx, args.batch))
			.returning();
		await writeAudit(
			tx,
			entries,
			rows.map((before) => ({ before })),
			ctx.userId
		);
		return rows.length;
	});
}
