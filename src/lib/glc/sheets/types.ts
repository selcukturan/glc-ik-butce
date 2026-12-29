import { monthRange, type YM } from '../engine/month.js';

/**
 * Bir giriş sayfasının kolon tanımı. Tablo, form, XLSX şablonu, dışa aktarma, yükleme ve doğrulama aynı tanımdan üretilir.
 * Saf modül: hem sunucu hem tarayıcı kullanır.
 */

/** Ekran ile sunucu arasında ve XLSX'te taşınan hücre. Tutar TL, oran kesir (0,3), ay 'aa.yyyy', liste 'a;b'. */
export type Cell = string | number | boolean | null;
export type Row = Record<string, Cell>;
export type ListedRow = Row & { id: string };

export type RefName =
	| 'companies'
	| 'organizations'
	| 'costCenters'
	| 'jobTypes'
	| 'jobs'
	| 'classes'
	| 'workTypes'
	| 'contractTypes'
	| 'recurringTypes'
	| 'insuranceTypes'
	| 'extraTypes'
	| 'items'
	| 'accountCodes'
	| 'budgetCodes'
	| 'persons';

export type ScalarType = 'text' | 'code' | 'money' | 'rate' | 'factor' | 'hours' | 'int' | 'date' | 'month' | 'bool' | 'choice' | 'ref' | 'refs' | 'info';

export interface Option {
	value: string;
	label: string;
}

export interface Column {
	key: string;
	/** XLSX başlığı ve ekrandaki ad (Türkçe; ekranda çevrilir) */
	header: string;
	type: ScalarType;
	/** Kaydın alanı; verilmezse key. Ay ve yıl kolonlarında ortak nesnenin adı (months, rates). */
	group?: string;
	required?: boolean;
	/** Şablondaki açıklama ve formdaki ipucu */
	note?: string;
	/** choice: kayıttaki değer → sayfadaki metin; bool: [doğru, yanlış] metinleri */
	options?: Option[];
	ref?: RefName;
	/** Negatif olamaz kuralının dışında üst sınır (oranda 1 = %100) */
	max?: number;
	width?: number;
	/** Tabloda gösterilmez, formda ve XLSX'te vardır */
	formOnly?: boolean;
	/** Yeni satırda formun başlangıç değeri */
	initial?: Cell;
}

export interface SheetDef {
	key: string;
	/** XLSX sayfa adı ve sekme adı */
	name: string;
	columns: Column[];
	/** Aynı kayıt sayılan satırlar: yüklemede yenisi eklenmez, var olan güncellenir */
	keys?: string[];
	/** Bütçe dönemindeki her ay için bir kolon */
	months?: 'money' | 'hours';
	/** Bütçe yılından sonraki 4 yıl için bir oran kolonu */
	years?: boolean;
	/** Ekranda ve XLSX'te bulunur ama satır eklenmez, silinmez (yalnızca düzenlenir) */
	fixed?: boolean;
	defaultSort?: string;
}

export interface ScreenDef {
	/** Yetki kaynağı (acl_resources.key) */
	resource: string;
	file: string;
	title: string;
	/** Şablonun "Açıklama" sayfası ve ekrandaki yardım */
	help: string[];
	sheets: SheetDef[];
}

export interface PeriodInfo {
	firstMonth: YM;
	lastMonth: YM;
}

export const FOLLOWING_YEARS = 4;

export const monthLabel = (m: YM) => `${String(m % 100).padStart(2, '0')}.${Math.floor(m / 100)}`;
export function parseMonth(s: string): YM | null {
	const m = /^\s*(\d{1,2})[./-](\d{4})\s*$/.exec(s) ?? /^\s*(\d{4})-(\d{2})(?:-\d{2})?\s*$/.exec(s);
	if (!m) return null;
	const [month, year] = m[1].length === 4 ? [Number(m[2]), Number(m[1])] : [Number(m[1]), Number(m[2])];
	return month >= 1 && month <= 12 && year >= 2000 && year <= 2100 ? year * 100 + month : null;
}

export const followingYears = (p: PeriodInfo) => Array.from({ length: FOLLOWING_YEARS }, (_, i) => Math.floor(p.lastMonth / 100) + 1 + i);

/** Tanımdaki kolonlar ve döneme göre üretilen ay ya da yıl kolonları */
export function columnsOf(sheet: SheetDef, period: PeriodInfo | null): Column[] {
	if (!period || (!sheet.months && !sheet.years)) return sheet.columns;
	const extra: Column[] = sheet.months
		? monthRange(period.firstMonth, period.lastMonth).map((m) => ({
				key: `m${m}`,
				header: monthLabel(m),
				type: sheet.months!,
				group: 'months',
				width: 100
			}))
		: followingYears(period).map((y) => ({ key: `y${y}`, header: String(y), type: 'rate' as const, group: 'rates', width: 90 }));
	return [...sheet.columns, ...extra];
}

/** Karşılaştırma metni: boşluk ve büyük/küçük harf farkı yok sayılır (Türkçe kuralıyla) */
export const fold = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleUpperCase('tr-TR');

/**
 * '1.234,56', '1,234.56', '1234.56', '%30', '30%' ya da sayı → sayı; okunamazsa null. İki ayırıcı varsa sondaki ondalıktır.
 * Tek nokta tutarda binliktir ('1.234'), oran ve katsayıda (`fraction`) ondalıktır.
 */
export function toNumber(v: Cell, fraction = false): number | null {
	if (typeof v === 'number') return Number.isFinite(v) ? v : null;
	if (typeof v !== 'string') return null;
	let s = v.replace(/[\s₺]|TL$/gi, '');
	const percent = s.startsWith('%') || s.endsWith('%');
	if (percent) s = s.replace(/%/g, '');
	if (/^-?\d{1,3}(,\d{3})+\.\d+$/.test(s)) s = s.replace(/,/g, '');
	else if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
	else if (!fraction && !percent && /^-?[1-9]\d{0,2},\d{3}$/.test(s))
		return null; // '50,000' tutarda 50 mi 50.000 mi belli değil: tahmin edilmez
	else if (!fraction && !percent && /^-?[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
	else s = s.replace(',', '.');
	if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
	const n = Number(s);
	return percent ? n / 100 : n;
}

const DECIMALS: Partial<Record<ScalarType, number>> = { money: 100, hours: 100, rate: 1_000_000, factor: 1_000_000, int: 1 };

export type Parsed = { value: unknown } | { error: string; params?: Record<string, string | number> };

/** Başvurusu olmayan hücreyi kayıt değerine çevirir. Boş hücre null'dır. */
export function parseCell(col: Column, raw: Cell): Parsed {
	const v = typeof raw === 'string' ? raw.trim() : raw;
	if (v === null || v === undefined || v === '') return { value: null };
	switch (col.type) {
		case 'text':
		case 'info':
		case 'code': {
			const s = String(v);
			if (s.length > 200) return { error: 'En çok 200 karakter yazılabilir.' };
			return { value: s };
		}
		case 'money':
		case 'hours':
		case 'rate':
		case 'factor':
		case 'int': {
			const n = toNumber(v, col.type === 'rate' || col.type === 'factor');
			if (n === null) return { error: 'Sayı okunamadı.' };
			if (n < 0) return { error: 'Eksi değer yazılamaz.' };
			if (col.max !== undefined && n > col.max) return { error: 'En çok {max} olabilir.', params: { max: col.max } };
			const scale = DECIMALS[col.type]!;
			const scaled = Math.round(n * scale);
			if (col.type === 'int' && scaled !== n) return { error: 'Tam sayı olmalı.' };
			if (Math.abs(scaled - n * scale) > 1e-4 * Math.max(1, scale / 1e4)) return { error: 'Ondalık basamak sayısı çok fazla.' };
			if (scaled > 1e14) return { error: 'Değer çok büyük.' };
			return { value: scaled };
		}
		case 'date': {
			const s = String(v);
			const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s) ?? null;
			const d = m ? [m[1], m[2], m[3]] : (/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s)?.slice(1).reverse() ?? null);
			if (!d) return { error: 'Tarih okunamadı. Örnek: 07.08.2027' };
			const iso = `${d[0]}-${d[1].padStart(2, '0')}-${d[2].padStart(2, '0')}`;
			const t = new Date(`${iso}T00:00:00Z`);
			return Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== iso ? { error: 'Böyle bir tarih yok.' } : { value: iso };
		}
		case 'month': {
			// Excel '09.2027' yazılan hücreyi 9,2027 sayısı olarak saklayabilir
			const month = parseMonth(typeof v === 'number' ? v.toFixed(4) : String(v));
			return month === null ? { error: 'Ay okunamadı. Örnek: 09.2027' } : { value: month };
		}
		case 'bool': {
			if (typeof v === 'boolean') return { value: v };
			const s = fold(String(v));
			const [yes, no] = boolLabels(col);
			if (s === fold(yes)) return { value: true };
			if (s === fold(no)) return { value: false };
			return { error: '"{a}" ya da "{b}" olmalı.', params: { a: yes, b: no } };
		}
		case 'choice': {
			const s = fold(String(v));
			const o = col.options?.find((x) => fold(x.label) === s || x.value === v);
			return o ? { value: o.value } : { error: 'Listede yok: {value}', params: { value: String(v) } };
		}
		default:
			throw new Error(`parseCell: ${col.type}`);
	}
}

export const boolLabels = (col: Column): [string, string] => (col.options ? [col.options[0].label, col.options[1].label] : ['Evet', 'Hayır']);

/** Kayıt değerini hücreye çevirir */
export function formatCell(col: Column, value: unknown): Cell {
	if (value === null || value === undefined) return null;
	const scale = DECIMALS[col.type];
	if (scale) return Number(value) / scale;
	if (col.type === 'month') return monthLabel(Number(value));
	if (col.type === 'choice') return col.options?.find((o) => o.value === value)?.label ?? String(value);
	return value as Cell;
}

export interface RowError {
	/** Kolon anahtarı; satırın geneli için boş */
	column: string;
	message: string;
	params?: Record<string, string | number>;
}

export interface UploadRow {
	/** Dosyadaki satır numarası */
	line: number;
	cells: Row;
}
export type UploadSheets = Record<string, UploadRow[]>;

export interface UploadPreview {
	sheets: { key: string; create: number; update: number; same: number }[];
	errors: (RowError & { sheet: string; line: number })[];
	/** Kaydı engellemeyen bilgi (yalnızca bir dosyada bulunan kişiler gibi) */
	notices: { message: string; params?: Record<string, string | number> }[];
}
