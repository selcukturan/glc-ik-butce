import { writeAudit, type Transaction } from './audit.js';
import { db } from './db/index.js';
import { glcSettings } from './db/schema.js';

export interface GlcSettings {
	/** İki onayı farklı kişiler verir; tek kişilik kurumlar kapatabilir */
	separateApprovers: boolean;
	/** Yayından kalkan ya da taslak kalan versiyonun kişi verisi kaç yıl tutulur; 0: sınırsız */
	retentionYears: number;
}
const DEFAULTS: GlcSettings = { separateApprovers: true, retentionYears: 10 };

export async function getSettings(tx: Transaction | typeof db = db): Promise<GlcSettings> {
	const rows = await tx.select().from(glcSettings);
	return { ...DEFAULTS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
}

export async function saveSettings(values: GlcSettings): Promise<void> {
	await db.transaction(async (tx) => {
		const before = await getSettings(tx);
		for (const [key, value] of Object.entries(values)) {
			await tx.insert(glcSettings).values({ key, value }).onConflictDoUpdate({ target: glcSettings.key, set: { value } });
		}
		await writeAudit(tx, glcSettings, [{ before: { id: 'settings', ...before }, after: { id: 'settings', ...values } }]);
	});
}
