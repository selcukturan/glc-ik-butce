import { cleanSheetName, columnName } from '#lib/utils/xlsx-write.js';
import { normalizeHeader, readXlsx, type XlsxSheet } from '#lib/utils/xlsx-read.js';
import {
	boolLabels,
	columnsOf,
	type Cell,
	type Column,
	type Option,
	type PeriodInfo,
	type RefName,
	type Row,
	type ScreenDef,
	type SheetDef,
	type UploadSheets
} from './types.js';

/**
 * Çok sayfalı XLSX: şablon, dışa aktarma ve rapor. Altyapının yazıcısı (utils/xlsx-write.ts) tek sayfalıdır; burada sayfa
 * sayısı, seçim listesi, yüzde ve para biçimi eklenir. Tarayıcıda ve Node'da çalışır.
 */

type Style = 'text' | 'money' | 'percent' | 'number' | 'date';
export interface OutColumn {
	header: string;
	style?: Style;
	/** Açılır liste */
	list?: string[];
	width?: number;
	required?: boolean;
}
export interface OutSheet {
	name: string;
	columns: OutColumn[];
	rows: Cell[][];
	/** Açıklama sayfası: başlık satırı yoktur */
	plain?: boolean;
}

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const esc = (s: string) =>
	s
		// eslint-disable-next-line no-control-regex
		.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');

// cellXfs sırası: 0 genel, 1 başlık, 2 zorunlu başlık, 3 metin, 4 para, 5 yüzde, 6 tarih
const STYLE_ID: Record<Style, number> = { number: 0, text: 3, money: 4, percent: 5, date: 6 };
const STYLES =
	`${HEAD}<styleSheet xmlns="${NS}"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.00##%"/></numFmts>` +
	'<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
	'<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
	'<fill><patternFill patternType="solid"><fgColor rgb="FFDCE6F1"/><bgColor indexed="64"/></patternFill></fill></fills>' +
	'<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
	'<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="7">' +
	'<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
	'<xf numFmtId="49" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/>' +
	'<xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1"/>' +
	'<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
	'<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
	'<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
	'<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
	'<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

/** Şablonda biçim ve açılır listenin uygulandığı satır sayısı */
const EMPTY_ROWS = 2_000;
const LIST_SHEET = 'Listeler';

function cellXml(value: Cell, ref: string, style: Style): string {
	if (value === null || value === '') return '';
	const s = STYLE_ID[style];
	if (typeof value === 'number') return `<c r="${ref}"${s ? ` s="${s}"` : ''}><v>${value}</v></c>`;
	if (typeof value === 'boolean') return `<c r="${ref}" t="b"><v>${value ? 1 : 0}</v></c>`;
	if (style === 'date') {
		const ms = Date.parse(`${value}T00:00:00Z`);
		if (/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(ms)) return `<c r="${ref}" s="${s}"><v>${ms / 86_400_000 + 25_569}</v></c>`;
	}
	return `<c r="${ref}" s="3" t="inlineStr"><is><t xml:space="preserve">${esc(value.slice(0, 32_000))}</t></is></c>`;
}

export async function writeWorkbook(sheets: OutSheet[]): Promise<Uint8Array<ArrayBuffer>> {
	const all = sheets.map((s) => ({ ...s, name: cleanSheetName(s.name) }));
	// Açılır listeler ayrı sayfada durur: virgüllü ad ve uzun liste hücre içine yazılamaz
	const lists: string[][] = [];
	const listRange = (values: string[]) => {
		lists.push(values);
		const col = columnName(lists.length);
		return `'${LIST_SHEET}'!$${col}$1:$${col}$${values.length}`;
	};
	const parts = all.map((s) => {
		const names = s.columns.map((_, i) => columnName(i + 1));
		const xml: string[] = [];
		if (!s.plain)
			xml.push(
				`<row r="1">${s.columns.map((c, i) => `<c r="${names[i]}1" s="${c.required ? 2 : 1}" t="inlineStr"><is><t xml:space="preserve">${esc(c.header)}</t></is></c>`).join('')}</row>`
			);
		const first = s.plain ? 1 : 2;
		s.rows.forEach((row, r) => {
			xml.push(`<row r="${r + first}">${row.map((v, i) => cellXml(v, `${names[i]}${r + first}`, s.columns[i].style ?? 'text')).join('')}</row>`);
		});
		const end = Math.max(EMPTY_ROWS, s.rows.length + 200);
		const validations = s.columns
			.map((c, i) =>
				c.list?.length
					? `<dataValidation type="list" allowBlank="1" sqref="${names[i]}2:${names[i]}${end}"><formula1>${esc(listRange(c.list))}</formula1></dataValidation>`
					: ''
			)
			.filter(Boolean);
		const cols = s.columns
			.map(
				(c, i) =>
					`<col min="${i + 1}" max="${i + 1}" width="${c.width ?? Math.min(50, Math.max(12, c.header.length + 3))}" style="${STYLE_ID[c.style ?? 'text']}" customWidth="1"/>`
			)
			.join('');
		return (
			`${HEAD}<worksheet xmlns="${NS}">` +
			(s.plain ? '' : '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>') +
			`<cols>${cols}</cols><sheetData>${xml.join('')}</sheetData>` +
			(validations.length ? `<dataValidations count="${validations.length}">${validations.join('')}</dataValidations>` : '') +
			'</worksheet>'
		);
	});
	if (lists.length) {
		const rows = Math.max(...lists.map((l) => l.length));
		const xml = Array.from(
			{ length: rows },
			(_, r) => `<row r="${r + 1}">${lists.map((l, i) => cellXml(l[r] ?? null, `${columnName(i + 1)}${r + 1}`, 'text')).join('')}</row>`
		);
		all.push({ name: LIST_SHEET, columns: [], rows: [] });
		parts.push(`${HEAD}<worksheet xmlns="${NS}"><sheetData>${xml.join('')}</sheetData></worksheet>`);
	}
	const files: Record<string, string> = {
		'[Content_Types].xml':
			`${HEAD}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
			'<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
			'<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
			all
				.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
				.join('') +
			'</Types>',
		'_rels/.rels': `${HEAD}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
		'xl/workbook.xml': `${HEAD}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets>${all.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
		'xl/_rels/workbook.xml.rels': `${HEAD}<Relationships xmlns="${PKG}/relationships">${all.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${all.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
		'xl/styles.xml': STYLES
	};
	parts.forEach((xml, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = xml));
	return zip(files);
}

// ------------------------------------------------------------------ Giriş sayfaları

const styleOf = (c: Column): Style => {
	if (c.type === 'money') return 'money';
	if (c.type === 'rate') return 'percent';
	if (c.type === 'factor' || c.type === 'hours' || c.type === 'int') return 'number';
	return c.type === 'date' ? 'date' : 'text';
};

/** Dışa aktarılan satırın kimliği: dosya yeniden yüklenince aynı kayıt güncellenir */
const ID_HEADER = 'No';
type Options = Partial<Record<RefName, Option[]>>;

const listOf = (c: Column, options: Options): string[] | undefined => {
	if (c.type === 'bool') return boolLabels(c);
	if (c.type === 'choice') return c.options!.map((o) => o.label);
	return c.type === 'ref' && c.ref !== 'persons' ? options[c.ref!]?.map((o) => o.value) : undefined;
};

export function screenSheets(screen: ScreenDef, period: PeriodInfo | null, options: Options, rows: Record<string, Row[]> | null): OutSheet[] {
	const data = screen.sheets.map((s): OutSheet => {
		const columns = columnsOf(s, period);
		const out: OutColumn[] = columns.map((c) => ({ header: c.header, style: styleOf(c), list: listOf(c, options), required: c.required }));
		const toRow = (r: Row) => columns.map((c) => (typeof r[c.key] === 'boolean' ? boolLabels(c)[r[c.key] ? 0 : 1] : (r[c.key] ?? null)));
		if (!rows) return { name: s.name, columns: out, rows: [] };
		return {
			name: s.name,
			columns: [{ header: ID_HEADER, style: 'number', width: 8 }, ...out],
			rows: (rows[s.key] ?? []).map((r) => [/^\d+$/.test(String(r.id)) ? Number(r.id) : r.id, ...toRow(r)])
		};
	});
	const text = (s: string): Cell[] => [s, null, null];
	const notes: Cell[][] = [
		text(screen.title),
		...screen.help.map(text),
		text('Mavi zeminli başlıklar zorunludur. Tutarlar TL’dir. Sayfa ve başlık adları değiştirilmemelidir.'),
		...(rows ? [text('"No" sütunu kaydın kimliğidir: dolu satır var olan kaydı günceller, boş satır yeni kayıt ekler.')] : []),
		text(''),
		['Sayfa ve sütun', 'Zorunlu mu?', 'Açıklama'],
		...screen.sheets.flatMap((s) =>
			columnsOf(s, null).map((c): Cell[] => [`${s.name}: ${c.header}`, c.required ? 'Evet' : c.type === 'info' ? 'Yalnızca bilgi' : 'Hayır', c.note ?? null])
		)
	];
	return [
		{
			name: 'Açıklama',
			plain: true,
			columns: [
				{ header: '', width: 60 },
				{ header: '', width: 16 },
				{ header: '', width: 80 }
			],
			rows: notes
		},
		...data
	];
}

export class WorkbookError extends Error {
	constructor(
		message: string,
		readonly params?: Record<string, string | number>
	) {
		super(message);
	}
}

/** Sayfadaki başlık satırı: ilk beş satırdan, beklenen başlıkların en çoğunu taşıyan */
export function findHeader(sheet: XlsxSheet, headers: string[]): { row: number; index: Map<string, number> } {
	const wanted = new Set(headers.map(normalizeHeader));
	let best = { row: 0, index: new Map<string, number>() };
	for (let r = 0; r < Math.min(5, sheet.rows.length); r++) {
		const index = new Map<string, number>();
		sheet.rows[r].forEach((v, i) => {
			const h = v === null ? '' : normalizeHeader(typeof v === 'number' ? monthHeader(v) : String(v));
			if (wanted.has(h) && !index.has(h)) index.set(h, i);
		});
		if (index.size > best.index.size) best = { row: r, index };
	}
	return best;
}
/** Başlık '09.2027' Excel'de 9,2027 sayısına dönüşmüş olabilir */
const monthHeader = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(4).padStart(7, '0'));

/** Dosyayı okur; sayfalar adıyla, sütunlar başlığıyla bulunur. Tanınmayan sayfalar atlanır, tanınmayan sütunlar `ignored` listesine yazılır. */
export async function readWorkbook(file: Blob, sheets: SheetDef[], period: PeriodInfo | null, ignored: string[] = []): Promise<UploadSheets> {
	const book = await readXlsx(file);
	const byName = new Map(book.sheets.map((s) => [normalizeHeader(s.name), s]));
	const out: UploadSheets = {};
	for (const def of sheets) {
		const sheet = byName.get(normalizeHeader(def.name)) ?? (sheets.length === 1 && book.sheets.length === 1 ? book.sheets[0] : undefined);
		if (!sheet) continue;
		const columns = columnsOf(def, period);
		const { row, index } = findHeader(sheet, [ID_HEADER, ...columns.map((c) => c.header)]);
		const missing = columns.filter((c) => c.required && !index.has(normalizeHeader(c.header)));
		if (missing.length)
			throw new WorkbookError('"{sheet}" sayfasında zorunlu sütunlar yok: {columns}', { sheet: def.name, columns: missing.map((c) => c.header).join(', ') });
		const idAt = index.get(normalizeHeader(ID_HEADER));
		// Dönem dışındaki ay gibi, dolu olup okunmayan sütunlar sessizce atlanmaz
		const read = new Set(index.values());
		sheet.rows[row].forEach((h, i) => {
			if (h !== null && String(h).trim() !== '' && !read.has(i) && sheet.rows.some((r, n) => n > row && r[i] !== null && r[i] !== undefined))
				ignored.push(`${def.name}: ${h}`);
		});
		const rows: UploadSheets[string] = [];
		for (let r = row + 1; r < sheet.rows.length; r++) {
			const cells: Row = {};
			let filled = false;
			for (const c of columns) {
				const at = index.get(normalizeHeader(c.header));
				if (at === undefined || c.type === 'info') continue;
				const v = sheet.rows[r][at];
				cells[c.key] = v;
				if (v !== null && String(v).trim() !== '') filled = true;
			}
			if (!filled) continue;
			const id = idAt === undefined ? '' : String(sheet.rows[r][idAt] ?? '').trim();
			if (id) cells._id = id;
			rows.push({ line: r + 1, cells });
		}
		out[def.key] = rows;
	}
	if (Object.keys(out).length === 0) throw new WorkbookError('Dosyada bu ekranın sayfalarından biri yok: {sheets}', { sheets: sheets.map((s) => s.name).join(', ') });
	return out;
}

// ------------------------------------------------------------------ ZIP (deflate-raw)

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});
const crc32 = (bytes: Uint8Array) => {
	let c = 0xffffffff;
	for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
};

async function zip(files: Record<string, string>): Promise<Uint8Array<ArrayBuffer>> {
	const encoder = new TextEncoder();
	const body: Uint8Array<ArrayBuffer>[] = [];
	const directory: Uint8Array<ArrayBuffer>[] = [];
	let offset = 0;
	for (const [path, content] of Object.entries(files)) {
		const name = encoder.encode(path);
		const raw = encoder.encode(content);
		const data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
		const meta = new DataView(new ArrayBuffer(26));
		meta.setUint16(0, 20, true);
		meta.setUint16(2, 0x0800, true); // UTF-8 ad
		meta.setUint16(4, 8, true);
		meta.setUint16(8, 0x21, true);
		meta.setUint32(10, crc32(raw), true);
		meta.setUint32(14, data.length, true);
		meta.setUint32(18, raw.length, true);
		meta.setUint16(22, name.length, true);
		const local = new Uint8Array(30);
		new DataView(local.buffer).setUint32(0, 0x04034b50, true);
		local.set(new Uint8Array(meta.buffer), 4);
		body.push(local, name, data);
		const entry = new Uint8Array(46);
		const view = new DataView(entry.buffer);
		view.setUint32(0, 0x02014b50, true);
		view.setUint16(4, 20, true);
		entry.set(new Uint8Array(meta.buffer), 6);
		view.setUint32(42, offset, true);
		directory.push(entry, name);
		offset += local.length + name.length + data.length;
	}
	const end = new DataView(new ArrayBuffer(22));
	end.setUint32(0, 0x06054b50, true);
	end.setUint16(8, Object.keys(files).length, true);
	end.setUint16(10, Object.keys(files).length, true);
	end.setUint32(
		12,
		directory.reduce((a, p) => a + p.length, 0),
		true
	);
	end.setUint32(16, offset, true);
	return new Uint8Array(await new Blob([...body, ...directory, end.buffer as ArrayBuffer]).arrayBuffer());
}
