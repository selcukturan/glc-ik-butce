import { t } from '#lib/app/localization/index.js';

/**
 * Bağımlılıksız XLSX okuyucu. Yalnızca tarayıcıda çalışır (DecompressionStream + DOMParser; Node'da DOMParser yok). Yazıcı:
 * xlsx-write.ts.
 *
 * Okur: .xlsx içindeki sayfaların hücre değerleri. Paylaşılan metin (biçimli parçalar birleştirilir), satır içi metin,
 * formül sonucu metin, sayı, mantıksal değer, hata ("#DIV/0!" gibi metin; türü 'e'). Formülün kendisi değil, dosyada
 * kayıtlı son değeri okunur. Tarih biçimli sayılar ISO metne çevrilir ("2024-10-07", saat varsa "2024-10-15T14:30:00");
 * 1904 tarih sistemi desteklenir. Sayılar görünüm biçiminden bağımsızdır ("1.000,00" görünen hücre 1000).
 * Okumaz: .xls, parolalı dosya, ZIP64, birleştirilmiş hücre bilgisi, yorumlar, görseller, biçim/renk.
 * Hücre gerçekte metinse ("07.10.24") metin kalır; ayrıştırmak çağıranın işidir. Saat-yalnız hücreler 1899-12-31
 * (1904 sisteminde 1904-01-01) tarihli ISO metin olarak döner.
 *
 * @example
 * // Tarayıcıda; satırlar sonra bir remote command'a gönderilir
 * const book = await readXlsx(file); // File | Blob | ArrayBuffer | Uint8Array
 * const rows = readTable(book.sheets[0], {
 *   headerRow: 1,
 *   columns: { Tarih: 'date', Ürün: 'name', Tutar: 'amount' },
 *   isRow: (r) => r.name !== null || r.amount !== null // isteğe bağlı; varsayılan: eşlenen alanlardan biri dolu
 * }); // → [{ rowNumber: 2, date: '2024-10-07', name: 'Defter', amount: 45 }, …]
 * const total = book.sheets[0].cell('D39'); // tek hücre adresle
 *
 * Tarayıcıdan gelen veriye güvenilmez: sunucu her satırı yeniden doğrular (command + valibot şeması, satır sayısına üst sınır).
 * Doğrulama iletisinde rowNumber kullanılır ("12. satır: tutar geçersiz").
 */

export type CellValue = string | number | boolean | null;
/** s: metin, n: sayı, b: mantıksal, d: tarih (ISO metin), e: hata (metin) */
export type CellType = 's' | 'n' | 'b' | 'd' | 'e';

export interface XlsxSheet {
	name: string;
	/** rows[i][j]: (i+1). satır, (j+1). sütun; boş hücreler null. Bütün satırlar aynı uzunlukta. */
	rows: CellValue[][];
	/** Tek hücre, ör. cell('D39'); boşsa ya da sayfa dışındaysa null. */
	cell(ref: string): CellValue;
	cellType(ref: string): CellType | null;
}

export interface XlsxBook {
	sheets: XlsxSheet[];
	sheet(name: string): XlsxSheet | undefined;
}

/** Okunamayan dosya. message kullanıcıya gösterilir (seçili dilde); key çeviri anahtarıdır (hata türünü ayırmak için). */
export class XlsxError extends Error {
	override name = 'XlsxError';
	constructor(
		readonly key: string,
		params?: Record<string, string | number>
	) {
		super(t(key, params));
	}
}

/** "B12" → { row: 12, col: 2 } (1 tabanlı) */
export function parseRef(ref: string): { row: number; col: number } {
	const m = /^\$?([A-Z]{1,3})\$?(\d+)$/i.exec(ref.trim());
	if (!m) throw new XlsxError('xlsx_err_ref', { ref });
	let col = 0;
	for (const ch of m[1].toUpperCase()) col = col * 26 + ch.charCodeAt(0) - 64;
	return { row: Number(m[2]), col };
}

// ---------------------------------------------------------------------------------------------------------------
// ZIP

/** Açılmış parça (sayfa, metinler) ve sayfa boyutu sınırları: bozuk ya da kötü niyetli dosya sekmeyi dondurmasın */
const MAX_PART_BYTES = 100 * 1024 * 1024;
const MAX_CELLS = 2_000_000;
/** 9999-12-31'den sonraki ilk seri gün (1900 ve 1904 tarih sistemi) */
const SERIAL_END = 2_958_466;
const SERIAL_END_1904 = 2_957_004;

interface ZipEntry {
	method: number;
	offset: number;
	size: number;
}

function openZip(bytes: Uint8Array) {
	const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (bytes.length >= 4 && dv.getUint32(0) === 0xd0cf11e0) throw new XlsxError('xlsx_err_xls');
	if (bytes.length < 22 || dv.getUint32(0, true) !== 0x04034b50) throw new XlsxError('xlsx_err_not_xlsx');

	// End of Central Directory: sondan geriye (en fazla 64 KB yorum)
	let eocd = -1;
	for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
		if (dv.getUint32(i, true) === 0x06054b50) {
			eocd = i;
			break;
		}
	}
	if (eocd < 0) throw new XlsxError('xlsx_err_zip');
	const count = dv.getUint16(eocd + 10, true);
	let p = dv.getUint32(eocd + 16, true);
	if (count === 0xffff || p === 0xffffffff || (eocd >= 20 && dv.getUint32(eocd - 20, true) === 0x07064b50)) throw new XlsxError('xlsx_err_zip64');

	const decoder = new TextDecoder();
	const entries = new Map<string, ZipEntry>();
	for (let i = 0; i < count; i++) {
		if (p + 46 > bytes.length || dv.getUint32(p, true) !== 0x02014b50) throw new XlsxError('xlsx_err_zip');
		const flags = dv.getUint16(p + 8, true);
		const method = dv.getUint16(p + 10, true);
		const size = dv.getUint32(p + 20, true);
		const nameLen = dv.getUint16(p + 28, true);
		const extraLen = dv.getUint16(p + 30, true);
		const commentLen = dv.getUint16(p + 32, true);
		const offset = dv.getUint32(p + 42, true);
		const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen));
		if (flags & 1) throw new XlsxError('xlsx_err_encrypted');
		if (size === 0xffffffff || offset === 0xffffffff) throw new XlsxError('xlsx_err_zip64');
		entries.set(name, { method, offset, size });
		p += 46 + nameLen + extraLen + commentLen;
	}

	async function read(name: string): Promise<Uint8Array | null> {
		const e = entries.get(name);
		if (!e) return null;
		if (e.offset + 30 > bytes.length || dv.getUint32(e.offset, true) !== 0x04034b50) throw new XlsxError('xlsx_err_part', { name });
		const start = e.offset + 30 + dv.getUint16(e.offset + 26, true) + dv.getUint16(e.offset + 28, true);
		if (start + e.size > bytes.length) throw new XlsxError('xlsx_err_part', { name });
		const data = bytes.subarray(start, start + e.size);
		if (e.method === 0) return data;
		if (e.method !== 8) throw new XlsxError('xlsx_err_method', { method: e.method, name });
		const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
		const chunks: Uint8Array<ArrayBuffer>[] = [];
		let total = 0;
		try {
			for (const reader = stream.getReader(); ;) {
				const { done, value } = await reader.read();
				if (done) break;
				total += value.length;
				if (total > MAX_PART_BYTES) {
					void reader.cancel().catch(() => {});
					throw new XlsxError('xlsx_err_too_large');
				}
				chunks.push(value);
			}
			return new Uint8Array(await new Blob(chunks).arrayBuffer());
		} catch (err) {
			throw err instanceof XlsxError ? err : new XlsxError('xlsx_err_part', { name });
		}
	}

	return { read, has: (name: string) => entries.has(name) };
}

// ---------------------------------------------------------------------------------------------------------------
// XML yardımcıları (önekten bağımsız: localName ile)

function parseXml(bytes: Uint8Array, name: string): Document {
	const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'application/xml');
	if (doc.getElementsByTagName('parsererror').length) throw new XlsxError('xlsx_err_part', { name });
	return doc;
}

const all = (el: Document | Element, name: string) => Array.from(el.getElementsByTagNameNS('*', name));
const first = (el: Document | Element, name: string) => el.getElementsByTagNameNS('*', name)[0] ?? null;
const kids = (el: Element, name: string) => Array.from(el.children).filter((c) => c.localName === name);
const kid = (el: Element, name: string) => kids(el, name)[0] ?? null;

/** OOXML metin kaçışları: _x000D_ → \r */
const unescapeX = (s: string) => s.replace(/_x([0-9A-Fa-f]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));

/** <si> / <is>: düz <t> ya da biçimli <r><t> parçaları; fonetik (<rPh>) atlanır */
function richText(el: Element): string {
	let s = '';
	for (const c of Array.from(el.children)) {
		if (c.localName === 't') s += c.textContent ?? '';
		else if (c.localName === 'r') for (const part of kids(c, 't')) s += part.textContent ?? '';
	}
	return unescapeX(s);
}

/** Bir parçanın ilişkileri: Id → { type, path }. Hedef yolu parçanın klasörüne göre çözülür. */
async function readRels(zip: ReturnType<typeof openZip>, part: string) {
	const dir = part.slice(0, part.lastIndexOf('/') + 1);
	const relsPath = `${dir}_rels/${part.slice(dir.length)}.rels`;
	const bytes = await zip.read(relsPath);
	const rels = new Map<string, { type: string; path: string }>();
	if (!bytes) return rels;
	for (const r of all(parseXml(bytes, relsPath), 'Relationship')) {
		if (r.getAttribute('TargetMode') === 'External') continue;
		rels.set(r.getAttribute('Id') ?? '', { type: r.getAttribute('Type') ?? '', path: resolvePath(dir, r.getAttribute('Target') ?? '') });
	}
	return rels;
}

function resolvePath(dir: string, target: string): string {
	const parts = (target.startsWith('/') ? target.slice(1) : dir + target).split('/');
	const out: string[] = [];
	for (const p of parts) {
		if (p === '..') out.pop();
		else if (p !== '.' && p !== '') out.push(p);
	}
	return out.join('/');
}

// ---------------------------------------------------------------------------------------------------------------
// Tarih biçimleri

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

/** Tırnaklı metin, [..] blokları ([$-41F], [Red]), kaçışlı karakterler atıldıktan sonra d/m/y/h içeren biçim tarihtir. */
export function isDateFormat(code: string): boolean {
	const s = code
		.replace(/"[^"]*"/g, '')
		.replace(/\[[^\]]*\]/g, '')
		.replace(/\\./g, '')
		.replace(/[_*]./g, '');
	return /[dmyh]/i.test(s);
}

/** Seri sayı → ISO metin. 1900 sisteminde Excel'in 29.02.1900 hatası nedeniyle 61'den küçük seriler bir gün kayar. */
export function serialToIso(serial: number, date1904 = false): string {
	let days = Math.floor(serial);
	let secs = Math.round((serial - days) * 86400);
	if (secs === 86400) {
		days++;
		secs = 0;
	}
	if (!date1904 && days < 61) days++;
	const ms = Date.UTC(date1904 ? 1904 : 1899, date1904 ? 0 : 11, date1904 ? 1 : 30) + days * 86400000 + secs * 1000;
	const iso = new Date(ms).toISOString();
	return secs ? iso.slice(0, 19) : iso.slice(0, 10);
}

// ---------------------------------------------------------------------------------------------------------------
// Okuyucu

export async function readXlsx(file: Blob | ArrayBuffer | Uint8Array): Promise<XlsxBook> {
	const bytes = file instanceof Uint8Array ? file : file instanceof ArrayBuffer ? new Uint8Array(file) : new Uint8Array(await file.arrayBuffer());
	const zip = openZip(bytes);

	// Ana belge: _rels/.rels'teki officeDocument, yoksa xl/workbook.xml
	const rootRels = await readRels(zip, '');
	const wbPath = [...rootRels.values()].find((r) => r.type.endsWith('/officeDocument'))?.path ?? 'xl/workbook.xml';
	const wbBytes = await zip.read(wbPath);
	if (!wbBytes) throw new XlsxError('xlsx_err_not_workbook');
	const wb = parseXml(wbBytes, wbPath);
	const wbRels = await readRels(zip, wbPath);
	const relOf = (suffix: string) => [...wbRels.values()].find((r) => r.type.endsWith(suffix))?.path;

	const pr = first(wb, 'workbookPr')?.getAttribute('date1904');
	const date1904 = pr === '1' || pr === 'true';

	// Paylaşılan metinler
	const strings: string[] = [];
	const sstPath = relOf('/sharedStrings');
	const sstBytes = sstPath ? await zip.read(sstPath) : null;
	if (sstBytes) for (const si of all(parseXml(sstBytes, sstPath!), 'si')) strings.push(richText(si));

	// Stil sırası → tarih mi
	const dateStyle: boolean[] = [];
	const stylesPath = relOf('/styles');
	const stylesBytes = stylesPath ? await zip.read(stylesPath) : null;
	if (stylesBytes) {
		const st = parseXml(stylesBytes, stylesPath!);
		const custom = new Map<number, string>();
		for (const f of all(st, 'numFmt')) custom.set(Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') ?? '');
		const cellXfs = first(st, 'cellXfs');
		if (cellXfs)
			for (const xf of kids(cellXfs, 'xf')) {
				const id = Number(xf.getAttribute('numFmtId') ?? 0);
				const code = custom.get(id);
				dateStyle.push(code !== undefined ? isDateFormat(code) : BUILTIN_DATE_FORMATS.has(id));
			}
	}

	const sheets: XlsxSheet[] = [];
	for (const s of all(wb, 'sheet')) {
		const name = s.getAttribute('name') ?? '';
		const rid = s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? '';
		const path = wbRels.get(rid)?.path;
		const sheetBytes = path ? await zip.read(path) : null;
		if (!path || !sheetBytes) continue; // grafik sayfası vb.
		sheets.push(readSheet(name, parseXml(sheetBytes, path), strings, dateStyle, date1904));
	}
	if (!sheets.length) throw new XlsxError('xlsx_err_no_sheet');
	return { sheets, sheet: (name) => sheets.find((s) => s.name === name) };
}

function readSheet(name: string, doc: Document, strings: string[], dateStyle: boolean[], date1904: boolean): XlsxSheet {
	const values: CellValue[][] = [];
	const types: (CellType | null)[][] = [];
	let width = 0;
	const sheetData = first(doc, 'sheetData');
	let rowNo = 0;
	for (const rowEl of sheetData ? kids(sheetData, 'row') : []) {
		rowNo = Number(rowEl.getAttribute('r')) || rowNo + 1;
		let colNo = 0;
		for (const c of kids(rowEl, 'c')) {
			const ref = c.getAttribute('r');
			colNo = ref ? parseRef(ref).col : colNo + 1;
			const cell = readCell(c, strings, dateStyle, date1904);
			if (!cell) continue;
			(values[rowNo - 1] ??= [])[colNo - 1] = cell.value;
			(types[rowNo - 1] ??= [])[colNo - 1] = cell.type;
			width = Math.max(width, colNo);
		}
	}
	// Dizi sık doldurulur: uzak tek bir dolu hücre (ör. XFD1048576) milyarlarca boş hücre üretirdi
	if (values.length * width > MAX_CELLS) throw new XlsxError('xlsx_err_too_wide', { name, rows: values.length, cols: width });
	const rows: CellValue[][] = Array.from({ length: values.length }, (_, i) => Array.from({ length: width }, (_, j) => values[i]?.[j] ?? null));
	return {
		name,
		rows,
		cell(ref) {
			const { row, col } = parseRef(ref);
			return rows[row - 1]?.[col - 1] ?? null;
		},
		cellType(ref) {
			const { row, col } = parseRef(ref);
			return types[row - 1]?.[col - 1] ?? null;
		}
	};
}

function readCell(c: Element, strings: string[], dateStyle: boolean[], date1904: boolean): { value: string | number | boolean; type: CellType } | null {
	const type = c.getAttribute('t') ?? 'n';
	if (type === 'inlineStr') {
		const is = kid(c, 'is');
		return is ? { value: richText(is), type: 's' } : null;
	}
	const v = kid(c, 'v')?.textContent;
	if (v == null) return null;
	switch (type) {
		case 's': {
			const s = strings[Number(v)];
			return s === undefined ? null : { value: s, type: 's' };
		}
		case 'str':
			return { value: unescapeX(v), type: 's' };
		case 'b':
			return { value: v === '1' || v === 'true', type: 'b' };
		case 'e':
			return { value: v, type: 'e' };
		case 'd':
			return { value: v.replace(/T00:00:00(\.0+)?Z?$/, ''), type: 'd' };
		default: {
			if (v === '') return null;
			const n = Number(v);
			if (!Number.isFinite(n)) return { value: v, type: 's' };
			// Excel'in gösteremediği (negatif, 9999 sonrası) seri tarih değildir: sayı kalır
			if (dateStyle[Number(c.getAttribute('s') ?? 0)] && n >= 0 && n < (date1904 ? SERIAL_END_1904 : SERIAL_END)) return { value: serialToIso(n, date1904), type: 'd' };
			return { value: n, type: 'n' };
		}
	}
}

// ---------------------------------------------------------------------------------------------------------------
// Başlıklı tablo

export type TableRow<K extends string> = { rowNumber: number } & Record<K, CellValue>;

export interface ReadTableOptions<K extends string> {
	/** Başlık satırı (Excel satır numarası, 1 tabanlı) */
	headerRow: number;
	/** Beklenen başlık → alan adı, ör. { Tutar: 'amount' } */
	columns: Record<string, K>;
	/** Satır veri mi? İlk false'ta okuma durur. Varsayılan: eşlenen alanlardan biri dolu. */
	isRow?: (row: Record<K, CellValue>) => boolean;
}

/** Başlık karşılaştırması: boşluk ve satır sonları atılır, büyük/küçük harf ve I/İ/ı/i farkı yok sayılır. */
export const normalizeHeader = (s: string) => s.replace(/\s+/g, '').toLocaleUpperCase('tr-TR').replace(/İ/g, 'I');

const isBlank = (v: CellValue) => v === null || (typeof v === 'string' && v.trim() === '');

export function readTable<K extends string>(sheet: XlsxSheet, opts: ReadTableOptions<K>): TableRow<K>[] {
	const header = sheet.rows[opts.headerRow - 1] ?? [];
	const found = header.map((v) => (v === null ? '' : normalizeHeader(String(v))));
	const index = new Map<K, number>();
	const missing: string[] = [];
	for (const [title, key] of Object.entries(opts.columns) as [string, K][]) {
		const i = found.indexOf(normalizeHeader(title));
		if (i < 0) missing.push(title);
		else index.set(key, i);
	}
	if (missing.length) throw new XlsxError('xlsx_err_template', { name: sheet.name, row: opts.headerRow, headers: missing.join(', ') });

	const isRow = opts.isRow ?? ((r: Record<K, CellValue>) => Object.values<CellValue>(r).some((v) => !isBlank(v)));
	const out: TableRow<K>[] = [];
	for (let i = opts.headerRow; i < sheet.rows.length; i++) {
		const rec = {} as Record<K, CellValue>;
		for (const [key, col] of index) rec[key] = sheet.rows[i][col];
		if (!isRow(rec)) break;
		out.push({ rowNumber: i + 1, ...rec });
	}
	return out;
}
