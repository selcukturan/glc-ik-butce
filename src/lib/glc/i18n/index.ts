import { getSelectedLang } from '#lib/app/localization/index.js';
import { EN } from './en.js';

/**
 * Bütçe ekranlarının çevirisi. Anahtar, Türkçe metnin kendisidir: XLSX başlıkları ve sunucu iletileri de aynı metni
 * kullanır, böylece tek kaynak yeter. İngilizcesi en.ts'te; eksik çeviri i18n.test.ts'te yakalanır, ekranda Türkçe görünür.
 */
export function g(text: string, params?: Record<string, string | number>): string {
	let out = getSelectedLang() === 'en' ? (EN[text] ?? text) : text;
	if (params) for (const [k, v] of Object.entries(params)) out = out.replaceAll(`{${k}}`, String(v));
	return out;
}
