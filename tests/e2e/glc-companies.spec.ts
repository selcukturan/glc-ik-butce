import pg from 'pg';
import { loadEnv } from 'vite';
import { test as adminTest, expect } from './helpers/admin-test';
import type { Page } from '@playwright/test';

// Bütçe → Tanımlar → Şirketler (PostgreSQL). `page` geçici bir yöneticiyle açılır; demo kullanıcının yetkisi yoktur.
// Testin eklediği şirketlerin kodu E2E-<damga>- ile başlar; sonunda kayıtları ve değişiklik kayıtlarıyla silinir.
const URL = '/app/butce/tanim/sirket';
const STAMP = `E2E-${Date.now().toString(36)}`;
const env = loadEnv('development', process.cwd(), 'PG');
const db = new pg.Pool({ host: env.PGHOST, port: Number(env.PGPORT), database: env.PGDATABASE, user: env.PGUSER, password: env.PGPASSWORD, max: 1 });

const test = adminTest;
test.describe.configure({ mode: 'serial' });

test.afterAll(async () => {
	await db.query(`delete from audit_log where table_name = 'companies' and record_id in (select id::text from companies where code like $1)`, [`${STAMP}-%`]);
	await db.query('delete from companies where code like $1', [`${STAMP}-%`]);
	await db.end();
});

const drawer = (page: Page) => page.locator('dialog[open]');
const names = (page: Page) => page.getByRole('grid').locator('[data-slc-table-datacell][data-col="2"]');
const audits = async (code: string) =>
	(await db.query(`select a.action, a.before, a.after, a.user_id from audit_log a join companies c on c.id::text = a.record_id where c.code = $1 order by a.id`, [code]))
		.rows;

async function create(page: Page, code: string, name: string) {
	await page.getByRole('button', { name: 'Oluştur', exact: true }).first().click();
	await drawer(page).getByLabel('Kod').fill(code);
	await drawer(page).getByLabel('Şirket').fill(name);
	await drawer(page).getByRole('button', { name: 'Oluştur', exact: true }).click();
}

test('ekleme; ad Türkçe sıralanır ve büyük-küçük harf ayrımı olmadan aranır', async ({ page }) => {
	await page.goto(URL);
	for (const [i, name] of ['İlgi', 'Çam', 'Işık', 'Cam'].entries()) {
		await create(page, `${STAMP}-${i}`, `${name} ${STAMP}`);
		await expect(drawer(page)).toHaveCount(0);
	}
	// Kod filtresi: küçük harfle de bulunur (Türkçe kuralda 'I' ile 'i' eşleşmez)
	await page.goto(URL);
	const filter = page.getByRole('textbox', { name: 'Kod' });
	await filter.fill(STAMP.toLowerCase());
	await filter.press('Enter');
	await expect(names(page)).toHaveText(['Cam', 'Çam', 'Işık', 'İlgi'].map((name) => `${name} ${STAMP}`));

	const byName = page.getByRole('textbox', { name: 'Şirket' });
	for (const [text, found] of [
		['ışık', 'Işık'],
		['ilgi', 'İlgi'],
		['ÇAM', 'Çam']
	]) {
		await byName.fill(text);
		await byName.press('Enter');
		await expect(names(page)).toHaveText([`${found} ${STAMP}`]);
	}
});

test('aynı kod alanın altında hata verir; geçersiz kod gönderilmez', async ({ page }) => {
	await page.goto(URL);
	await create(page, `${STAMP}-0`, `Başka ${STAMP}`);
	await expect(drawer(page).getByText('Bu değer zaten kullanılıyor.')).toBeVisible();
	await drawer(page).getByLabel('Kod').fill('ŞİRKET');
	await drawer(page).getByRole('button', { name: 'Oluştur', exact: true }).click();
	await expect(drawer(page).getByText(/Yalnızca İngilizce harf/)).toBeVisible();
});

test('düzenleme kaydedilir; değişiklik kaydı kimin neyi değiştirdiğini tutar', async ({ page }) => {
	await page.goto(URL);
	const filter = page.getByRole('textbox', { name: 'Kod' });
	await filter.fill(`${STAMP}-3`);
	await filter.press('Enter');
	await expect(names(page)).toHaveText([`Cam ${STAMP}`]);
	await page.getByRole('grid').getByRole('button', { name: 'Güncelle' }).click();
	await expect(drawer(page).getByLabel('Şirket')).toHaveValue(`Cam ${STAMP}`);
	await drawer(page).getByLabel('Şirket').fill(`Camcı ${STAMP}`);
	await drawer(page).getByRole('button', { name: 'Güncelle', exact: true }).click();
	await expect(names(page)).toHaveText([`Camcı ${STAMP}`]);

	const [created, updated, ...rest] = await audits(`${STAMP}-3`);
	expect(rest).toEqual([]);
	expect(created).toMatchObject({ action: 'create', before: null, after: { name: `Cam ${STAMP}`, active: true, treasuryIncentive: true, manufacturing: false } });
	expect(updated).toMatchObject({ action: 'update', before: { name: `Cam ${STAMP}` }, after: { name: `Camcı ${STAMP}` } });
	expect(updated.user_id).toBeTruthy();
	expect(updated.user_id).toBe(created.user_id);
});

test('yetkisiz kullanıcı: menüde yok, sayfa 403, sunucu listeyi doğrudan istense de vermez', async ({ page, browser }) => {
	const request = page.waitForRequest((r) => r.url().includes('/_app/remote/') && r.url().includes('/getList'));
	await page.goto(URL);
	const listUrl = (await request).url();
	expect(await (await page.request.get(listUrl)).text()).toContain('totalItems'); // yönetici alır

	const context = await browser.newContext({ storageState: 'tests/e2e/.auth/user.json' }); // demo kullanıcı
	const demo = await context.newPage();
	await demo.goto(URL);
	await expect(demo.getByTestId('forbidden')).toBeVisible();
	await expect(demo.getByRole('link', { name: 'Bütçe', exact: true })).toHaveCount(0);
	const body = await (await demo.request.get(listUrl)).text();
	expect(body).toContain('403');
	expect(body).not.toContain('totalItems');
	await context.close();
});
