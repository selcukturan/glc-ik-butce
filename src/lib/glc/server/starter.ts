import { count } from 'drizzle-orm';
import { starterSheets, type StarterKey } from '../starter/sets.js';
import type { Row, UploadSheets } from '../sheets/types.js';
import { SAMPLE_PERIOD, sampleDefinitions, sampleInputs } from '../starter/sample.js';
import { getContext, UserError } from './context.js';
import { db } from './db/index.js';
import { budgetPeriods, companies, paymentTypes } from './db/schema.js';
import { createPeriod } from './periods.js';
import { STORES } from './sheets/index.js';
import { applyUpload } from './sheets/store.js';

// Hazır tanımlar ve yasal tutar paketleri, dosyadan yüklenmiş gibi aynı denetimden geçer. Var olan kayıt değişmez ya da
// güncellenir (doğal anahtarıyla); hiçbir şey silinmez.

const PACKAGES = import.meta.glob<{ year: number; sheets: Record<string, Row[]> }>('../starter/legal/*.json', { eager: true, import: 'default' });
export const legalPackages = Object.values(PACKAGES).sort((a, b) => a.year - b.year);

const toUpload = (sheets: Record<string, Row[]>): UploadSheets =>
	Object.fromEntries(Object.entries(sheets).map(([key, rows]) => [key, rows.map((cells, i) => ({ line: i + 1, cells }))]));

async function load(screen: string, sheets: Record<string, Row[]>, versionId: number | null = null): Promise<number> {
	const result = await applyUpload(STORES[screen], { versionId, sheets: toUpload(sheets) });
	const [first] = result.errors;
	if (first) throw new UserError('{sheet}, satır {line}: {message}', { sheet: first.sheet, line: first.line, message: first.message });
	return result.sheets.reduce((a, s) => a + s.create + s.update, 0);
}

export async function needsStarter(): Promise<boolean> {
	const [{ n }] = await db.select({ n: count() }).from(paymentTypes);
	return n === 0;
}

export async function loadStarter(key: StarterKey): Promise<void> {
	if (!(await needsStarter())) throw new UserError('Ödeme türleri zaten tanımlı; başlangıç seti yalnızca boş kurulumda yüklenir.');
	for (const [screen, sheets] of starterSheets(key)) await load(screen, sheets);
	for (const p of legalPackages) await load('butce.parametre.yasal', p.sheets);
}

export async function loadLegal(year: number): Promise<number> {
	const found = legalPackages.find((p) => p.year === year);
	if (!found) throw new UserError('Paket bulunamadı.');
	return load('butce.parametre.yasal', found.sheets);
}

/** Uydurma örnek bütçe: tanımlar, 60 kişi ve bütün girdiler. Yalnızca hiç şirket ve dönem yokken yüklenir. */
export async function loadSample(): Promise<void> {
	const { scope } = await getContext();
	if (!scope.all) throw new UserError('Örnek veriyi yalnızca bütün verileri gören kullanıcı yükleyebilir. Kapsam, "Veri kapsamı" ekranından verilir.');
	if ((await db.$count(companies)) + (await db.$count(budgetPeriods)) > 0) throw new UserError('Örnek veri yalnızca boş kurulumda yüklenir.');
	if (await needsStarter()) await loadStarter('production');
	for (const [screen, sheets] of sampleDefinitions()) await load(screen, sheets);
	await createPeriod(SAMPLE_PERIOD);
	const { version } = await getContext();
	for (const [screen, sheets] of sampleInputs()) await load(screen, sheets, version!.id);
}
