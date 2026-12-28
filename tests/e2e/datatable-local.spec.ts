import { test, expect, type Page } from '@playwright/test';
import { sortRows } from '../../src/lib/components/ui/datatable/utils/sort.ts';

// Yerel veri (dt.createLocalList): satırlar sayfanın dizisinden, sıralama tarayıcıda. Demo sayfası: 200 satır, '-price'.
// Kolonlar: 0 işlemler, 1 id, 2 ürün, 3 miktar, 4 fiyat, 5 stokta
const grid = (page: Page) => page.getByRole('grid');
const cell = (page: Page, row: number, col: number) => grid(page).locator(`[data-slc-table-datacell][data-row="${row}"][data-col="${col}"]`);
const active = (page: Page) => grid(page).locator('[data-slc-table-datacell][data-active]');
const idOf = async (page: Page, row: number) => Number(await cell(page, row, 1).textContent());
const open = async (page: Page) => {
	await page.goto('/app/data-table/demos/local');
	await expect(cell(page, 0, 4)).toHaveText('199,5');
};

test('sortRows: sayı, metin (dile göre), tarih, çoklu alan; boşlar iki yönde de sonda; dizi değişmez', () => {
	const names = (rows: { v: unknown }[]) => rows.map((row) => row.v);
	const of = (...values: unknown[]) => values.map((v) => ({ v }));
	expect(names(sortRows(of(10, null, 9, 0), 'v', 'tr'))).toEqual([0, 9, 10, null]);
	expect(names(sortRows(of(10, null, 9, undefined), '-v', 'tr'))).toEqual([10, 9, null, undefined]);
	expect(names(sortRows(of('', 'Zarf', 'Çanta', 'Defter', 'Cam'), 'v', 'tr'))).toEqual(['Cam', 'Çanta', 'Defter', 'Zarf', '']);
	const [early, late] = [new Date('2026-01-05'), new Date('2026-11-02')];
	expect(names(sortRows(of(late, early), 'v', 'tr'))).toEqual([early, late]);
	const invalid = new Date('geçersiz');
	expect(names(sortRows(of(10, NaN, 2), 'v', 'tr'))).toEqual([2, 10, NaN]);
	expect(names(sortRows(of(2, NaN, 10), '-v', 'tr'))).toEqual([10, 2, NaN]);
	expect(names(sortRows(of(late, invalid, early), 'v', 'tr'))).toEqual([early, late, invalid]);
	const rows = [
		{ a: 1, b: 'x' },
		{ a: 2, b: 'y' },
		{ a: 1, b: 'z' }
	];
	expect(sortRows(rows, 'a,-b', 'tr').map((row) => row.b)).toEqual(['z', 'x', 'y']);
	expect(rows.map((row) => row.b)).toEqual(['x', 'y', 'z']);
	expect(sortRows(rows, '', 'tr')).toEqual(rows);
});

test('başlık tıklaması tarayıcıda sıralar, sayfalama yok', async ({ page }) => {
	await open(page);
	await grid(page).getByRole('columnheader', { name: 'Ürün' }).click();
	await expect(cell(page, 0, 2)).toHaveText('Bardak 103');
	await expect(page.getByText('Sıralama: name')).toBeVisible();
	await expect(page.getByText(/kayıt ekle/)).toHaveCount(0); // demo verisi düğmesi yok
});

test('hücre düzenleme: değer yazılır; sıralı kolonda satır yeni yerine gider, aktif hücre kaydı izler', async ({ page }) => {
	await open(page);
	await cell(page, 1, 2).click();
	await page.keyboard.press('Enter');
	await page.keyboard.type('Yeni ad');
	await page.keyboard.press('Enter');
	await expect(cell(page, 1, 2)).toHaveText('Yeni ad');

	const id = await idOf(page, 3);
	await cell(page, 3, 4).click();
	await page.keyboard.press('Enter');
	await page.keyboard.type('999');
	await page.keyboard.press('Enter');
	await expect(cell(page, 0, 4)).toHaveText('999');
	expect(await idOf(page, 0)).toBe(id);
});

test('yapıştırma: her hücre yazılır', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await open(page);
	await page.evaluate(() => navigator.clipboard.writeText('Bir\t11\nİki\t22'));
	await cell(page, 0, 2).click();
	await page.keyboard.press('Control+v');
	await expect(cell(page, 0, 2)).toHaveText('Bir');
	await expect(cell(page, 0, 3)).toHaveText('11');
	await expect(cell(page, 1, 2)).toHaveText('İki');
	await expect(cell(page, 1, 3)).toHaveText('22');
});

test('satır eklenince ve silinince kaydırma ve aktif kayıt korunur', async ({ page }) => {
	await open(page);
	await grid(page).evaluate((el) => (el.scrollTop = 2000));
	await expect(cell(page, 55, 2)).toBeVisible();
	await cell(page, 55, 2).click();
	const name = await active(page).textContent();
	const top = await grid(page).evaluate((el) => el.scrollTop);

	await page.getByRole('button', { name: 'Satır ekle' }).click();
	await expect(page.getByText('201 satır')).toBeVisible();
	expect(await grid(page).evaluate((el) => el.scrollTop)).toBe(top);
	await expect(active(page)).toHaveText(name!);

	// Üstteki satır silinince kayıt bir yukarı kayar, aktif hücre onu izler
	await cell(page, 54, 0)
		.getByRole('button', { name: 'Sil' })
		.evaluate((el: HTMLElement) => el.click());
	await expect(page.getByText('200 satır')).toBeVisible();
	await expect(cell(page, 54, 2)).toHaveText(name!);
	await expect(active(page)).toHaveText(name!);
	expect(await grid(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(1500);
});
