/// <reference types="node" />
import { test, expect, type Page } from '@playwright/test';
import { deflateRawSync } from 'node:zlib';
import { writeXlsx, type XlsxSheet } from '../../src/lib/utils/xlsx-write.ts';
import { unzip } from './helpers/xlsx.ts';

// Excel yazıcı (xlsx-write.ts, Node'da) ve okuyucu (xlsx-read.ts, DOMParser için tarayıcıda: modülü dev sunucusu verir).
type Reader = typeof import('../../src/lib/utils/xlsx-read');
const MODULE = '/src/lib/utils/xlsx-read.ts';
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** ZIP: parça başına ham veri; method 0 sıkıştırmasız, 8 deflate. Okuyucu CRC'ye bakmaz, 0 yazılır. */
function zip(files: Record<string, string | Buffer>, method: 0 | 8 = 0): Buffer {
	const locals: Buffer[] = [];
	const directory: Buffer[] = [];
	let offset = 0;
	for (const [path, content] of Object.entries(files)) {
		const name = Buffer.from(path);
		const raw = Buffer.from(content);
		const data = method === 8 ? deflateRawSync(raw) : raw;
		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(method, 8);
		local.writeUInt16LE(name.length, 26);
		const entry = Buffer.alloc(46);
		entry.writeUInt32LE(0x02014b50, 0);
		entry.writeUInt16LE(method, 10);
		entry.writeUInt32LE(data.length, 20);
		entry.writeUInt16LE(name.length, 28);
		entry.writeUInt32LE(offset, 42);
		locals.push(local, name, data);
		directory.push(entry, name);
		offset += 30 + name.length + data.length;
	}
	const dir = Buffer.concat(directory);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(Object.keys(files).length, 8);
	end.writeUInt16LE(Object.keys(files).length, 10);
	end.writeUInt32LE(dir.length, 12);
	end.writeUInt32LE(offset, 16);
	return Buffer.concat([...locals, dir, end]);
}

/** Tek sayfalı en küçük kitap */
const book = (sheet: string, { pr = '', styles = '' } = {}) => ({
	'xl/workbook.xml': `<workbook ${NS}>${pr}<sheets><sheet name="Liste" sheetId="1" r:id="rId1"/></sheets></workbook>`,
	'xl/_rels/workbook.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="/xl/worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
	'xl/worksheets/sheet1.xml': `<worksheet ${NS}><sheetData>${sheet}</sheetData></worksheet>`,
	...(styles ? { 'xl/styles.xml': styles } : {})
});

/** Dosyayı tarayıcıda okur: ilk sayfanın satırları ve istenen hücrelerin türleri; hatada key ve ileti */
const read = (page: Page, data: Uint8Array, refs: string[] = []) =>
	page.evaluate(
		async ({ base64, refs, path }) => {
			const { readXlsx, XlsxError } = (await import(/* @vite-ignore */ path)) as Reader;
			const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
			try {
				const [sheet] = (await readXlsx(bytes)).sheets;
				return { name: sheet.name, rows: sheet.rows, types: refs.map((ref) => sheet.cellType(ref)) };
			} catch (error) {
				if (!(error instanceof XlsxError)) throw error;
				return { key: error.key, message: error.message };
			}
		},
		{ base64: Buffer.from(data).toString('base64'), refs, path: MODULE }
	);

const sheet: XlsxSheet = {
	sheetName: 'Stok',
	header: ['Ürün', 'Tarih', 'An', 'Fiyat', 'Formül', 'İşaretli', 'Onay', 'Boş'],
	rows: [
		['Şemsiye <A&B>', { date: '2026-12-18' }, { datetime: '2026-12-18T14:30:15' }, 45.5, { formula: 'ROUND(D2/2,2)&""', value: 22.75 }, { danger: -3 }, true, ''],
		['=1+1', { date: Date.UTC(9999, 11, 31) }, { datetime: '2026-01-02 08:05' }, 0, null, { warning: '007' }, false, null]
	]
};

test('yazılan dosya aynı değerlerle okunur: metin, tarih, sayı, formül sonucu, işaretli, boolean, boş', async ({ page }) => {
	await page.goto('/login');
	const result = await read(page, await writeXlsx(sheet), ['A3', 'B2', 'C2', 'D2', 'E2', 'F3', 'G2', 'H2', 'H3']);
	expect(result).toEqual({
		name: 'Stok',
		rows: [
			sheet.header,
			['Şemsiye <A&B>', '2026-12-18', '2026-12-18T14:30:15', 45.5, 22.75, -3, true, ''],
			['=1+1', '9999-12-31', '2026-01-02T08:05:00', 0, null, '007', false, null]
		],
		types: ['s', 'd', 'd', 'n', 'n', 's', 'b', 's', null]
	});
});

test('yazıcı: formül ve işaretli hücrenin XML karşılığı; plain ile başlık düz, filtre ve dondurma yok; geçersiz tarih hata', async () => {
	const files = unzip(Buffer.from(await writeXlsx(sheet)));
	const xml = files['xl/worksheets/sheet1.xml'];
	expect(xml).toContain('<c r="E2"><f>ROUND(D2/2,2)&amp;&quot;&quot;</f><v>22.75</v></c>');
	expect(xml).toContain('<c r="F2" s="4"><v>-3</v></c>');
	expect(xml).toMatch(/<c r="F3" s="5" t="s">/);
	expect(xml).toContain('<autoFilter');
	expect(xml).not.toContain('r="H3"'); // null yazılmaz
	expect((files['xl/styles.xml'].split('<cellXfs')[1].match(/<xf /g) ?? []).length).toBe(6);

	const plain = unzip(Buffer.from(await writeXlsx({ ...sheet, plain: true })));
	expect(plain['xl/worksheets/sheet1.xml']).toMatch(/<c r="A1" t="s">/);
	expect(plain['xl/worksheets/sheet1.xml']).not.toMatch(/autoFilter|<pane/);
	expect(plain['xl/workbook.xml']).not.toContain('definedName');

	for (const date of ['2026-02-31', '18.12.2026', '']) await expect(writeXlsx({ sheetName: 'a', header: ['x'], rows: [[{ date }]] }), date).rejects.toThrow(RangeError);
});

test('başka programın dosyası: satır içi ve biçimli metin, hata, 1904 tarihi, özel tarih biçimi, atlanan satır ve hücre', async ({ page }) => {
	await page.goto('/login');
	const styles = `<styleSheet ${NS}><numFmts><numFmt numFmtId="164" formatCode="[$-41F]d mmmm yyyy"/><numFmt numFmtId="165" formatCode="0.00&quot; adet&quot;"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>`;
	const rows =
		'<row r="1"><c r="A1" t="inlineStr"><is><t>Satır içi</t></is></c><c r="C1" t="inlineStr"><is><r><t>Bi</t></r><r><t>çimli</t></r></is></c></row>' +
		'<row r="3"><c r="B3" t="str"><f>"x"</f><v>a_x000D_b</v></c><c r="C3" t="e"><v>#N/A</v></c><c r="D3" s="1"><v>0</v></c><c r="E3" s="2"><v>12</v></c><c r="F3" s="1"><v>-5</v></c></row>';
	const result = await read(page, zip(book(rows, { pr: '<workbookPr date1904="1"/>', styles })), ['B3', 'C3', 'D3', 'E3', 'F3']);
	expect(result).toEqual({
		name: 'Liste',
		rows: [
			['Satır içi', null, 'Biçimli', null, null, null],
			[null, null, null, null, null, null],
			[null, 'a\rb', '#N/A', '1904-01-01', 12, -5]
		],
		types: ['s', 'e', 'd', 'n', 'n']
	});
});

test('readTable: başlık harf, I/İ ve boşluk farkıyla eşleşir; boş satırda durur; eksik başlık hata', async ({ page }) => {
	await page.goto('/login');
	const bytes = await writeXlsx({
		sheetName: 'Gider',
		header: ['TUTAR', 'EVRAK\nİSMİ', 'Not'],
		rows: [
			[45, 'Defter', 'a'],
			[null, 'Kalem', 'b'],
			[null, ' ', 'c'],
			[9, 'Silgi', 'd']
		]
	});
	const result = await page.evaluate(
		async ({ data, path }) => {
			const { readXlsx, readTable } = (await import(/* @vite-ignore */ path)) as Reader;
			const [sheet] = (await readXlsx(new Uint8Array(data))).sheets;
			const columns = { 'Evrak ismi': 'name', tutar: 'amount' } as const;
			const all = readTable(sheet, { headerRow: 1, columns, isRow: () => true }).length;
			const missing = (() => {
				try {
					return readTable(sheet, { headerRow: 1, columns: { Tutar: 'a', Tarih: 'b' } }).length;
				} catch (error) {
					return (error as Error).message;
				}
			})();
			return { rows: readTable(sheet, { headerRow: 1, columns }), all, missing, cell: sheet.cell('A5'), outside: sheet.cell('Z99') };
		},
		{ data: [...bytes], path: MODULE }
	);
	expect(result).toEqual({
		rows: [
			{ rowNumber: 2, name: 'Defter', amount: 45 },
			{ rowNumber: 3, name: 'Kalem', amount: null }
		],
		all: 4,
		missing: 'Yanlış şablon: "Gider" sayfasının 1. satırında şu başlıklar yok: Tarih',
		cell: 9,
		outside: null
	});
});

test('okunamayan dosya anlaşılır hata verir; büyük dosya sekmeyi dondurmaz', async ({ page }) => {
	await page.goto('/login');
	const small = book('<row r="1"><c r="A1"><v>1</v></c></row>');
	const encrypted = zip(small);
	encrypted.writeUInt16LE(1, encrypted.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 8);
	const cut = zip(small);
	cut.writeUInt32LE(0x7fffffff, cut.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 20);
	const cases: [key: string, data: Buffer][] = [
		['xlsx_err_xls', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, ...Array(60).fill(0)])],
		['xlsx_err_not_xlsx', Buffer.from('ad;tutar\nx;1\n')],
		['xlsx_err_encrypted', encrypted],
		['xlsx_err_part', cut],
		['xlsx_err_not_workbook', zip({ 'a.txt': 'x' })],
		['xlsx_err_too_wide', zip(book('<row r="1048576"><c r="XFD1048576"><v>1</v></c></row>'))],
		['xlsx_err_too_large', zip({ 'xl/workbook.xml': Buffer.alloc(101 * 1024 * 1024, 0x20) }, 8)]
	];
	for (const [key, data] of cases) {
		const result = await read(page, data);
		expect(result, key).toMatchObject({ key });
		expect(result.message, key).not.toContain('not found'); // çevirisi var
	}
	expect(await read(page, zip(small))).toMatchObject({ rows: [[1]] });
});
