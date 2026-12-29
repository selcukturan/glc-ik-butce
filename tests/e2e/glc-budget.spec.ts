import { expect, test, type Browser, type Page } from '@playwright/test';
import { sampleDefinitions, sampleInputs, SAMPLE_PERIOD } from '../../src/lib/glc/starter/sample';
import { db, pickFile, pickPayroll, removeCreatedBy, roleByLabel, rows, uploadSheets, urlOf } from './helpers/glc';
import { createUser, loginAs, remove, roleOf, superuserLogin } from './helpers/pb-admin';

// Bütçenin baştan sona akışı, uydurma örnek veriyle: tanım, veri kapsamı, dönem, yükleme, hesap, onay, yayın ve rapor.
// Her rol kendi geçici kullanıcısıyla girer. Test yalnızca bu kullanıcıların eklediği kayıtları siler. Tanımlar boşsa
// başlangıç setini kendi yükler; doluysa setteki adların (Temel ücret, Tam zamanlı gibi) tanımlı olmasını bekler.
const STAMP = Date.now().toString(36);
const TAG = ` ${STAMP}`;
const PERIOD_NAME = `Test bütçesi${TAG}`;
const PERIOD = { firstMonth: SAMPLE_PERIOD.firstMonth, lastMonth: SAMPLE_PERIOD.lastMonth };
const ROLES = { preparer: 'Bütçe hazırlayan', approver: 'Yayın onaylayan', reader: 'Rapor kullanıcısı' };
type Who = 'admin' | keyof typeof ROLES;

const ids: Partial<Record<Who, string>> = {};
const pages: Partial<Record<Who, Page>> = {};
const email = (who: Who) => `e2e-${who}-${STAMP}@slc.tr`;
const as = async (browser: Browser, who: Who) => (pages[who] ??= await loginAs(browser, email(who)));

const dialog = (page: Page) => page.locator('dialog[open]');
const names = (page: Page, col: string) => page.getByRole('grid').locator(`[data-slc-table-datacell][data-col="${col}"]`);
const count = async (table: string, version: number) => (await rows<{ n: number }>(`select count(*)::int as n from ${table} where version_id = $1`, [version]))[0].n;
const versionsOf = () =>
	rows<{ id: number; no: number; status: string }>(
		`select v.id, v.no, v.status from versions v join scenarios s on s.id = v.scenario_id join budget_periods p on p.id = s.period_id where p.name = $1 order by v.no`,
		[PERIOD_NAME]
	);

test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.use({ actionTimeout: 15_000 });

test.beforeAll(async () => {
	await superuserLogin();
	ids.admin = await createUser(email('admin'), `Yönetici${TAG}`, await roleOf('admin'));
	for (const who of ['preparer', 'approver', 'reader'] as const) ids[who] = await createUser(email(who), `${ROLES[who]}${TAG}`, await roleByLabel(ROLES[who]));
	// İlk kapsamı kurulumda veritabanı yöneticisi verir (docs/glc/kurulum.md)
	await db.query('insert into user_scopes (user_id) values ($1)', [ids.admin]);
});
test.afterAll(async () => {
	for (const page of Object.values(pages)) await page.context().close();
	await removeCreatedBy(Object.values(ids));
	await db.end();
	for (const id of Object.values(ids)) await remove('sys_users', id);
});

test('veri kapsamı: verilmeden hiçbir veri görünmez; kimse kendininkini değiştiremez', async ({ browser }) => {
	const reader = await as(browser, 'reader');
	await reader.goto(urlOf('butce.rapor.rapor'));
	await expect(reader.getByText('Veri kapsamınız yok')).toBeVisible();

	const admin = await as(browser, 'admin');
	await admin.goto(urlOf('butce.yonetim.kapsam'));
	const row = (who: Who) =>
		admin
			.getByTestId('scopes')
			.getByRole('row')
			.filter({ hasText: email(who) });
	await expect(row('admin')).toContainText('Kendiniz');
	await expect(row('admin').getByRole('button')).toHaveCount(0);
	for (const who of ['preparer', 'approver'] as const) {
		await row(who).getByRole('button', { name: 'Değiştir' }).click();
		await dialog(admin).getByText('Bütün veriler', { exact: true }).click();
		await dialog(admin).getByRole('button', { name: 'Kaydet' }).click();
		await expect(row(who)).toContainText('Bütün veriler');
	}
});

test('dönem açılır; tanımlar ve girdiler dosyadan yüklenir', async ({ browser }) => {
	const page = await as(browser, 'preparer');
	await page.goto(urlOf('butce.yonetim.donem'));
	await expect(page.getByRole('button', { name: 'Yeni dönem' })).toBeVisible();
	if ((await rows('select 1 from payment_types limit 1')).length === 0) {
		await page.getByRole('button', { name: 'Üretim şirketi' }).click();
		await expect(page.getByTestId('starter')).toHaveCount(0);
	}
	await page.getByRole('button', { name: 'Yeni dönem' }).click();
	await dialog(page).getByLabel('Ad').fill(PERIOD_NAME);
	await dialog(page).getByLabel('Son bordro ayı').fill('08.2027');
	await dialog(page).getByLabel('İlk hesaplama ayı').fill('09.2027');
	await dialog(page).getByLabel('Son hesaplama ayı').fill('12.2028');
	await dialog(page).getByRole('button', { name: 'Kaydet' }).click();
	await expect(page.getByTestId('period').filter({ hasText: PERIOD_NAME })).toContainText('Seçili');

	for (const [screen, sheets] of sampleDefinitions(TAG)) await uploadSheets(page, screen, null, sheets);
	for (const [screen, sheets] of sampleInputs(TAG)) await uploadSheets(page, screen, PERIOD, sheets);
	const [v] = await versionsOf();
	expect(await count('persons', v.id)).toBe(63); // 60 kişi ve 3 işe alım
});

test('şirketler: Türkçe arama, aynı ad ve değişiklik kaydı', async ({ browser }) => {
	const page = await as(browser, 'admin');
	await page.goto(urlOf('butce.tanim.sirket'));
	const create = async (name: string) => {
		await page.getByRole('button', { name: 'Oluştur', exact: true }).first().click();
		await dialog(page).getByLabel('Şirket').fill(name);
		await dialog(page).getByRole('button', { name: 'Oluştur', exact: true }).click();
	};
	await create(`Işık${TAG}`);
	await expect(dialog(page)).toHaveCount(0);
	await create(`Işık${TAG}`);
	await expect(dialog(page).getByText('Bu kayıt zaten var.')).toBeVisible();
	await dialog(page).getByLabel('Şirket').fill(`İlgi${TAG}`);
	await dialog(page).getByRole('button', { name: 'Oluştur', exact: true }).click();
	await expect(dialog(page)).toHaveCount(0);

	const search = page.getByRole('searchbox', { name: 'Ara' });
	for (const [text, found] of [
		['ışık', 'Işık'],
		['ilgi', 'İlgi']
	]) {
		await search.fill(`${text}${TAG}`);
		await expect(names(page, '2')).toHaveText([`${found}${TAG}`]);
	}
	await page.getByRole('grid').getByRole('button', { name: 'Güncelle' }).click();
	await dialog(page).getByLabel('Şirket').fill(`İlgili${TAG}`);
	await dialog(page).getByRole('button', { name: 'Güncelle', exact: true }).click();
	await expect(dialog(page)).toHaveCount(0);
	await search.fill(`ilgili${TAG}`);
	await expect(names(page, '2')).toHaveText([`İlgili${TAG}`]);
	const audits = await rows(
		`select a.action, a.before, a.after, a.user_id from audit_log a join companies c on c.id::text = a.record_id where c.name = $1 and a.table_name = 'companies' order by a.id`,
		[`İlgili${TAG}`]
	);
	expect(audits).toMatchObject([
		{ action: 'create', before: null, after: { name: `İlgi${TAG}` }, user_id: ids.admin },
		{ action: 'update', before: { name: `İlgi${TAG}` }, after: { name: `İlgili${TAG}` }, user_id: ids.admin }
	]);
});

test('hatalı dosyanın hiçbir satırı kaydedilmez, hata satırıyla gösterilir', async ({ browser }) => {
	const page = await as(browser, 'preparer');
	const [v] = await versionsOf();
	const before = await count('entries', v.id);
	await page.goto(urlOf('butce.hesap.ek'));
	await expect(page.getByRole('button', { name: 'Yükle', exact: true })).toBeVisible();
	const good = { paymentTypeId: 'Bayram ve izin harçlığı', personId: '00001', method: 'Kişi bazında', net: 'Net', m202802: 100 };
	await pickFile(page, 'butce.hesap.ek', PERIOD, { extra: [good, { ...good, personId: '99999' }] });
	await expect(page.getByTestId('upload-errors')).toContainText('Tanımlı değil: 99999');
	await expect(dialog(page).getByRole('button', { name: 'Kaydet' })).toBeDisabled();
	await dialog(page).getByRole('button', { name: 'Kapat' }).click();
	expect(await count('entries', v.id)).toBe(before);

	// Doğru yükleme topluca geri alınır
	await uploadSheets(page, 'butce.hesap.ek', PERIOD, { extra: [good, { ...good, personId: '00002' }] });
	expect(await count('entries', v.id)).toBe(before + 2);
	await page.getByRole('button', { name: 'Yüklemeyi geri al' }).click();
	await dialog(page).getByRole('button', { name: 'Yüklemeyi geri al' }).click();
	await expect.poll(() => count('entries', v.id)).toBe(before);
});

const calculate = async (page: Page) => {
	await page.goto(urlOf('butce.hesap.hesaplama'));
	await page.getByRole('button', { name: 'Hesapla', exact: true }).click();
	await expect(page.getByTestId('calc')).toContainText('Hesap güncel', { timeout: 60_000 });
	await expect(page.getByTestId('calc')).not.toContainText('Hesap güncel değil');
};
const submit = async (page: Page) => {
	await page.getByRole('button', { name: 'Onaya gönder' }).click();
	await dialog(page).getByRole('button', { name: 'Onaya gönder' }).click();
	await expect.poll(async () => (await versionsOf())[0].status).toBe('prepared');
};

test('hesaplanır; girdi değişince eskir ve onaya gönderilemez; özet satırların toplamıdır', async ({ browser }) => {
	const page = await as(browser, 'preparer');
	await calculate(page);
	const [v] = await versionsOf();
	const [sums] = await rows(
		`select (select sum(amount) from result_lines where version_id = $1) as lines, (select sum(amount) from result_summary where version_id = $1) as summary`,
		[v.id]
	);
	expect(Number(sums.lines)).toBeGreaterThan(0);
	expect(sums.summary).toBe(sums.lines);

	await page.goto(urlOf('butce.parametre.enflasyon'));
	await uploadSheets(page, 'butce.parametre.enflasyon', PERIOD, { inflation: [{ budgetCodeId: '101', y2029: 0.22, y2030: 0.18, y2031: 0.15, y2032: 0.15 }] });
	await page.goto(urlOf('butce.hesap.hesaplama'));
	await expect(page.getByTestId('calc')).toContainText('Hesap güncel değil');
	await expect(page.getByTestId('blockers')).toContainText('Hesaptan sonra girdi değişti');
	await expect(page.getByRole('button', { name: 'Onaya gönder' })).toBeDisabled();
	await calculate(page);
	await submit(page);
});

test('onaylayan geri gönderir, sonra yayına alır; yayındaki versiyon değiştirilemez', async ({ browser }) => {
	const approver = await as(browser, 'approver');
	const waiting = approver.getByTestId('waiting').filter({ hasText: PERIOD_NAME });
	await approver.goto(urlOf('butce.yonetim.onay'));
	await waiting.getByRole('button', { name: 'Geri gönder' }).click();
	await dialog(approver).getByLabel('Gerekçe').fill('Prim tutarı gözden geçirilsin');
	await dialog(approver).getByRole('button', { name: 'Geri gönder' }).click();
	await expect(waiting).toHaveCount(0);

	const preparer = await as(browser, 'preparer');
	await preparer.goto(urlOf('butce.yonetim.donem'));
	await expect(preparer.getByTestId('period').filter({ hasText: PERIOD_NAME })).toContainText('Geri gönderildi: Prim tutarı gözden geçirilsin');
	await calculate(preparer);
	await submit(preparer);

	await approver.reload();
	await waiting.getByRole('button', { name: 'Yayına al' }).click();
	await dialog(approver).getByRole('button', { name: 'Yayına al' }).click();
	await expect.poll(async () => (await versionsOf())[0].status).toBe('published');

	await preparer.goto(urlOf('butce.hesap.ek'));
	await expect(preparer.getByRole('grid')).toBeVisible();
	await expect(preparer.getByRole('button', { name: 'Yükle', exact: true })).toHaveCount(0);
	await expect(preparer.getByRole('button', { name: 'Oluştur', exact: true })).toHaveCount(0);
});

test('rapor kullanıcısı yalnızca kendi şirketini görür, kişi bazlı raporu görmez', async ({ browser }) => {
	const [v] = await versionsOf();
	const [company] = await rows<{ id: string; name: string }>('select id, name from companies where name like $1', [`Örnek Lojistik%${TAG}`]);
	const admin = await as(browser, 'admin');
	await admin.goto(urlOf('butce.yonetim.kapsam'));
	const row = admin
		.getByTestId('scopes')
		.getByRole('row')
		.filter({ hasText: email('reader') });
	await row.getByRole('button', { name: 'Değiştir' }).click();
	await dialog(admin).getByRole('combobox', { name: 'Şirketler' }).click();
	await admin.getByRole('option', { name: company.name }).click();
	await admin.keyboard.press('Escape');
	await dialog(admin).getByRole('button', { name: 'Kaydet' }).click();
	await expect(row).toContainText(company.name);

	const reader = await as(browser, 'reader');
	await reader.goto(`${urlOf('butce.rapor.rapor')}?versiyon=${v.id}`);
	const report = reader.getByTestId('report');
	await reader.getByRole('combobox', { name: 'Gruplama' }).click();
	await reader.getByRole('option', { name: 'Şirket ile başla' }).click();
	await expect(report).toContainText(company.name);
	await expect(report).not.toContainText('Örnek Gıda');
	await expect(reader.getByRole('tab', { name: 'Kişi bazlı' })).toHaveCount(0);
	const [{ total }] = await rows<{ total: string }>(
		`select sum(r.amount) / 100.0 as total from result_summary r join cost_centers c on c.id = r.cost_center_id where r.version_id = $1 and r.month / 100 = 2028 and c.company_id = $2`,
		[v.id, company.id]
	);
	await expect(report).toContainText(new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(total)));

	const download = reader.waitForEvent('download');
	await reader.getByRole('button', { name: 'Aktarım dosyası' }).click();
	expect((await download).suggestedFilename()).toBe('aktarim-2028.xlsx');
});

test('yeni versiyon yayındakinin girdileriyle açılır; icmal yüklenir, silinir; versiyon silinir', async ({ browser }) => {
	const page = await as(browser, 'preparer');
	await page.goto(urlOf('butce.yonetim.donem'));
	const period = page.getByTestId('period').filter({ hasText: PERIOD_NAME });
	await period.getByRole('button', { name: 'Versiyon', exact: true }).click();
	await dialog(page).getByRole('button', { name: 'Kaydet' }).click();
	await expect(period.getByTestId('version')).toHaveCount(2);
	const [first, second] = await versionsOf();
	expect(second.status).toBe('draft');
	for (const table of ['persons', 'entries', 'raises', 'workdays', 'inflation_rates']) expect(await count(table, second.id), table).toBe(await count(table, first.id));

	// Bordro icmali: tam tutarlar kontrol bekleyen ödeme olarak taşınır, icmal silinince gider
	await page.goto(urlOf('butce.veri.icmal'));
	await expect(page.getByRole('button', { name: 'Yükle', exact: true })).toBeVisible();
	const [person] = await rows<Record<string, string>>(
		`select c.name as "Şirket", p.code as "Sicil no", p.name as "Ad soyad", p.hire_date::text as "İşe giriş tarihi", o.name as "Organizasyon", m.code as "Maliyet merkezi 1", j.name as "Görev", s.name as "Personel sınıfı", w.name as "Çalışma şekli"
			from persons p join companies c on c.id = p.company_id join organizations o on o.id = p.organization_id join cost_centers m on m.id = p.cost_center1_id
			join jobs j on j.id = p.job_id join personnel_classes s on s.id = p.class_id join work_types w on w.id = p.work_type_id where p.version_id = $1 and p.code = '00002'`,
		[second.id]
	);
	await pickPayroll(page, {
		...person,
		'Oran 1': 1,
		'Haftalık çalışma saati': 45,
		'Olması gereken SGK günü': 30,
		'Ödenen SGK günü': 30,
		'Ücret brüt mü net mi': 'Brüt',
		'Temel ücret, ödenen': 60_000,
		'Biriken gelir vergisi matrahı': 408_000
	});
	await expect(page.getByTestId('payroll-errors')).toHaveCount(0);
	await dialog(page).getByRole('button', { name: 'Kaydet' }).click();
	await expect(page.getByText('08.2027 bordrosu, 1 kişi')).toBeVisible();
	const pending = () => rows(`select amount::int from entries where version_id = $1 and source = 'payroll' and pending`, [second.id]);
	expect(await pending()).toEqual([{ amount: 6_000_000 }]);
	await page.getByRole('button', { name: 'İcmali sil' }).click();
	await dialog(page).getByRole('button', { name: 'Sil', exact: true }).click();
	await expect.poll(pending).toEqual([]);

	await page.goto(urlOf('butce.yonetim.donem'));
	await period.getByRole('button', { name: 'Sil: v2' }).click();
	await dialog(page).getByRole('button', { name: 'Sil', exact: true }).click();
	await expect(period.getByTestId('version')).toHaveCount(1);
	expect(await count('persons', second.id)).toBe(0);
});

test('yetkisiz kullanıcı: menüde yok, sayfa kapalı, sunucu doğrudan istense de vermez', async ({ browser }) => {
	const admin = await as(browser, 'admin');
	const request = admin.waitForRequest((r) => r.url().includes('/_app/remote/') && r.url().includes('getScopes'));
	await admin.goto(urlOf('butce.yonetim.kapsam'));
	const url = (await request).url();
	expect(await (await admin.request.get(url)).text()).toContain('retentionYears');

	const context = await browser.newContext({ storageState: 'tests/e2e/.auth/user.json' }); // demo kullanıcı
	const demo = await context.newPage();
	await demo.goto(urlOf('butce.yonetim.kapsam'));
	await expect(demo.getByTestId('forbidden')).toBeVisible();
	await expect(demo.getByRole('link', { name: 'Bütçe', exact: true })).toHaveCount(0);
	const body = await (await demo.request.get(url)).text();
	expect(body).toContain('403');
	expect(body).not.toContain('retentionYears');
	await context.close();
});
