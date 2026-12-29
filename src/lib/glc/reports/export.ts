import type { OutSheet } from '../sheets/workbook.js';
import { DIMENSIONS, sum, type AmountRow, type Dimension } from './tree.js';

// Raporların XLSX sayfaları. Dosya her dilde aynı (Türkçe) başlıklarla üretilir; tutarlar TL'dir.

const tl = (kurus: number) => kurus / 100;
const people = (micro: number) => Math.round(micro / 10_000) / 100;

/** Özet ve karşılaştırma: ara toplamsız düz satırlar, Excel'de süzülüp toplanabilir */
export function summarySheet(name: string, columns: string[], rows: AmountRow[], withTotal: boolean): OutSheet {
	const dims = Object.keys(DIMENSIONS) as Dimension[];
	return {
		name,
		columns: [
			...dims.map((d) => ({ header: DIMENSIONS[d], width: 28 })),
			...[...columns, ...(withTotal ? ['Toplam'] : [])].map((header) => ({ header, style: 'money' as const, width: 18 }))
		],
		rows: rows.map((r) => [...dims.map((d) => r[d]), ...r.amounts.map(tl), ...(withTotal ? [tl(sum(r.amounts))] : [])])
	};
}

export interface PersonRow {
	code: string;
	name: string;
	company: string;
	center: string;
	amounts: number[];
}
export const personSheet = (name: string, columns: string[], rows: PersonRow[]): OutSheet => ({
	name,
	columns: [
		...['Sicil no', 'Ad soyad', 'Şirket', 'Maliyet merkezi'].map((header) => ({ header, width: 22 })),
		...[...columns, 'Toplam'].map((header) => ({ header, style: 'money' as const, width: 16 }))
	],
	rows: rows.map((r) => [r.code, r.name, r.company, r.center, ...r.amounts.map(tl), tl(sum(r.amounts))])
});

interface General {
	company: string;
	center: string;
	account: string;
	budget: string;
	month: number;
	amount: number;
	people: number;
}
interface Heads {
	company: string;
	center: string;
	month: number;
	label: string;
	people: number;
}
export interface Transfer {
	year: number;
	current: General[];
	following: General[];
	total: Heads[];
	workTypes: Heads[];
	contracts: Heads[];
}

/** Aktarım dosyası: bütçe yılının 4 tablosu ve sonraki 4 yılın genel tutarı */
export function transferSheets(t: Transfer): OutSheet[] {
	const time = [
		{ header: 'Yıl', style: 'number' as const },
		{ header: 'Ay', style: 'number' as const }
	];
	const count = { header: 'Kişi sayısı', style: 'number' as const };
	const general = (name: string, rows: General[]): OutSheet => ({
		name,
		columns: [
			...['Şirket', 'Maliyet merkezi', 'Muhasebe kodu', 'Bütçe kodu'].map((header) => ({ header, width: 22 })),
			...time,
			{ header: 'Tutar', style: 'money', width: 18 },
			count
		],
		rows: rows.map((r) => [r.company, r.center, r.account, r.budget, Math.floor(r.month / 100), r.month % 100, tl(r.amount), people(r.people)])
	});
	const heads = (name: string, rows: Heads[], label?: string): OutSheet => ({
		name,
		columns: [...['Şirket', 'Maliyet merkezi', ...(label ? [label] : [])].map((header) => ({ header, width: 22 })), ...time, count],
		rows: rows.map((r) => [r.company, r.center, ...(label ? [r.label] : []), Math.floor(r.month / 100), r.month % 100, people(r.people)])
	});
	return [
		general('Genel tutar', t.current),
		heads('Kişi sayısı', t.total),
		heads('Çalışma şekli', t.workTypes, 'Çalışma şekli'),
		heads('Sözleşme türü', t.contracts, 'Sözleşme türü'),
		general('Sonraki 4 yıl', t.following)
	];
}
