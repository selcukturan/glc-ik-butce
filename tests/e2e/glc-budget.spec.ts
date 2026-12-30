import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { sampleDefinitions, sampleInputs, SAMPLE_PERIOD } from '../../src/lib/glc/starter/sample';
import { db, pickFile, pickPayroll, removeCreatedBy, roleByLabel, rows, setFile, setPayroll, uploadSheets, urlOf } from './helpers/glc';
import { api, createUser, list, loginAs, remove, roleOf, superuserLogin } from './helpers/pb-admin';

// Bütçenin baştan sona akışı, uydurma örnek veriyle: tanım, veri kapsamı, dönem, yükleme, hesap, onay, yayın ve rapor.
// Her rol kendi geçici kullanıcısıyla girer. Test yalnızca bu kullanıcıların eklediği kayıtları siler. Tanımlar boşsa
// başlangıç setini kendi yükler; doluysa setteki adların (Temel ücret, Tam zamanlı gibi) tanımlı olmasını bekler.
const STAMP = Date.now().toString(36);
const TAG = ` ${STAMP}`;
const PERIOD_NAME = `Test bütçesi${TAG}`;
const PERIOD = { firstMonth: SAMPLE_PERIOD.firstMonth, lastMonth: SAMPLE_PERIOD.lastMonth };
const ROLES = { preparer: 'Bütçe hazırlayan', limited: 'Bütçe hazırlayan', approver: 'Yayın onaylayan', reader: 'Rapor kullanıcısı' };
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

/** Seçilen iki hücrenin arası: tablonun alt çubuğundaki toplam, hücrelerde yazan tutarların toplamıdır */
const checkRangeSum = async (page: Page, cells: Locator) => {
	const size = await cells.count();
	expect(size).toBeGreaterThan(1);
	await cells.first().click();
	await cells.last().click({ modifiers: ['Shift'] });
	const cents = (await cells.allInnerTexts()).reduce((a, x) => a + (Number(x.replace(/\D/g, '')) || 0) * (x.trim().startsWith('-') ? -1 : 1), 0);
	expect(cents).not.toBe(0);
	const sum = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 }).format(cents / 100);
	await expect(page.locator('.slc-table-range-info')).toContainText(`${size} hücre · Toplam: ${sum} ·`);
};

const APPROVAL_SCOPE = 'Onay için veri kapsamınız "Bütün veriler" olmalı.';
const companyLike = async (name: string) => (await rows<{ id: string; name: string }>('select id, name from companies where name like $1', [`${name}%${TAG}`]))[0];
/** Kapsamı ekrandan geçmeden değiştirir: açık sayfadaki düğme eskiyken sunucunun denetimi sınanır */
const forceScope = async (who: Who, scope: { company?: string } | null) => {
	await rows('delete from user_scopes where user_id = $1', [ids[who]]);
	if (scope) await rows('insert into user_scopes (user_id, company_id) values ($1, $2)', [ids[who], scope.company ?? null]);
};

/** Hazırlayanın bir iznini kapatır; dönen fonksiyon geri verir */
const denyPreparer = async (key: string, operation: string) => {
	const [resource] = await list('acl_resources', `key = "${key}"`);
	const [action] = await list('acl_actions', `key = "${operation}"`);
	const denied = await api('collections/acl_permissions/records', {
		method: 'POST',
		body: JSON.stringify({ resource: resource.id, action: action.id, user: ids.preparer, effect: 'deny', label: `Test${TAG}`, search_label: `test${TAG}` })
	});
	return () => remove('acl_permissions', denied.id);
};

test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.use({ actionTimeout: 15_000 });

test.beforeAll(async () => {
	await superuserLogin();
	ids.admin = await createUser(email('admin'), `Yönetici${TAG}`, await roleOf('admin'));
	for (const who of ['preparer', 'limited', 'approver', 'reader'] as const) ids[who] = await createUser(email(who), `${ROLES[who]}${TAG}`, await roleByLabel(ROLES[who]));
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
	// Versiyon seçilmeden açılan ekran hata vermez, ne yapılacağını söyler
	for (const screen of ['butce.veri.personel', 'butce.parametre.ucret_kurali']) {
		await page.goto(urlOf(screen));
		await expect(page.getByText('Versiyon seçilmedi')).toBeVisible();
	}
	await page.goto(urlOf('butce.yonetim.donem'));
	await expect(page.getByRole('button', { name: 'Yeni dönem' })).toBeVisible();
	if ((await rows('select 1 from payment_types limit 1')).length === 0) {
		// Set, yazdığı her ekranın iznini ister
		const allow = await denyPreparer('butce.yonetim.kod', 'update');
		const answer = page.waitForResponse((r) => r.url().includes('applyStarter'));
		await page.getByRole('button', { name: 'Üretim şirketi' }).click();
		expect(await (await answer).text()).toContain('403');
		expect(await rows('select 1 from job_types limit 1')).toEqual([]);
		await allow();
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
	// Yöneticinin versiyonu yoktur: ortak yasal tutarlar yine açıktır, versiyona bağlı sayfa versiyon ister
	await page.goto(urlOf('butce.parametre.yasal'));
	await expect(page.getByRole('grid')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Oluştur', exact: true })).toBeVisible();
	await page.getByRole('tab', { name: 'Tahmini artış' }).click();
	await expect(page.getByText('Versiyon seçilmedi')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Oluştur', exact: true })).toHaveCount(0);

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

	// Denetim sürerken pencere kapatılsa da ikinci dosya seçilemez: aynı pencere yeniden açılır
	let release = () => {};
	const held = new Promise<void>((resolve) => (release = resolve));
	const isPreview = (url: URL) => url.pathname.endsWith('/previewUpload');
	await page.route(isPreview, async (route) => {
		await held;
		await route.continue();
	});
	let choosers = 0;
	page.on('filechooser', () => choosers++);
	const picked = pickFile(page, 'butce.hesap.ek', PERIOD, { extra: [good] });
	await expect(dialog(page).getByRole('status')).toBeVisible();
	await dialog(page).getByRole('button', { name: 'Kapat' }).click();
	await expect(dialog(page)).toHaveCount(0);
	await page.getByRole('button', { name: 'Yükle', exact: true }).click();
	await expect(dialog(page).getByRole('status')).toBeVisible();
	expect(choosers).toBe(0);
	release();
	await picked;
	await page.unroute(isPreview);
	await dialog(page).getByRole('button', { name: 'Kapat' }).click();

	// Doğru yükleme topluca geri alınır
	await uploadSheets(page, 'butce.hesap.ek', PERIOD, {
		extra: [
			{ ...good, id: ' ' },
			{ ...good, personId: '00002' }
		]
	});
	expect(await count('entries', v.id)).toBe(before + 2);
	// Aynı anda yapılan iki yükleme aynı işareti almaz
	const [{ batch }] = await rows<{ batch: string }>('select batch from entries where version_id = $1 and batch is not null order by batch desc limit 1', [v.id]);
	expect(batch).toMatch(/^\d{4}-\d\d-\d\dT.+Z-[0-9a-f]{8}$/);
	await page.getByRole('button', { name: 'Yüklemeyi geri al' }).click();
	await dialog(page).getByRole('button', { name: 'Yüklemeyi geri al' }).click();
	await expect.poll(() => count('entries', v.id)).toBe(before);
});

test('kapsam çekmecesi yenilenince dolu açılır; sınırlı kullanıcı başka şirketin fazla mesai ağırlığını görmez', async ({ browser }) => {
	const [v] = await versionsOf();
	const mine = await companyLike('Örnek Lojistik');
	const admin = await as(browser, 'admin');
	await admin.goto(urlOf('butce.yonetim.kapsam'));
	const row = admin
		.getByTestId('scopes')
		.getByRole('row')
		.filter({ hasText: email('limited') });
	await row.getByRole('button', { name: 'Değiştir' }).click();
	await dialog(admin).getByRole('combobox', { name: 'Şirketler' }).click();
	await admin.getByRole('option', { name: mine.name }).click();
	await admin.keyboard.press('Escape');
	await dialog(admin).getByRole('button', { name: 'Kaydet' }).click();
	await expect(row).toContainText(mine.name);
	await row.getByRole('button', { name: 'Değiştir' }).click();
	await expect(dialog(admin)).toBeVisible();
	await admin.reload();
	await expect(dialog(admin).getByRole('combobox', { name: 'Şirketler' })).toContainText(mine.name);
	await dialog(admin).getByRole('button', { name: 'Kaydet' }).click();
	await expect(dialog(admin)).toHaveCount(0);
	expect(await rows('select company_id from user_scopes where user_id = $1', [ids.limited])).toEqual([{ company_id: mine.id }]);

	// Biri kapsamda, biri dışarıda iki kişi ve bütün versiyonun olan bir görev ağırlığı
	const [inside] = await rows<{ code: string }>('select code from persons where version_id = $1 and company_id = $2 order by code limit 1', [v.id, mine.id]);
	const [outside] = await rows<{ code: string }>('select code from persons where version_id = $1 and company_id <> $2 order by code limit 1', [v.id, mine.id]);
	const [job] = await rows<{ name: string }>('select j.name from persons p join jobs j on j.id = p.job_id where p.version_id = $1 limit 1', [v.id]);
	const preparer = await as(browser, 'preparer');
	await uploadSheets(preparer, 'butce.hesap.mesai', PERIOD, {
		weights: [
			{ personId: inside.code, value: 1.5 },
			{ personId: outside.code, value: 2 },
			{ jobId: job.name, value: 1.2 }
		]
	});

	const limited = await as(browser, 'limited');
	await limited.goto(urlOf('butce.yonetim.donem'));
	await limited.getByTestId('period').filter({ hasText: PERIOD_NAME }).getByRole('button', { name: 'Seç', exact: true }).click();
	await expect(limited.getByTestId('period').filter({ hasText: PERIOD_NAME })).toContainText('Seçili');
	await limited.goto(urlOf('butce.hesap.mesai'));
	await limited.getByRole('tab', { name: 'Ağırlıklar' }).click();
	const grid = limited.getByRole('grid');
	await expect(grid).toContainText(inside.code);
	await expect(grid).toContainText(job.name);
	await expect(grid).not.toContainText('?');
	await pickFile(limited, 'butce.hesap.mesai', PERIOD, { weights: [{ personId: outside.code, value: 3 }] });
	await expect(limited.getByTestId('upload-errors')).toContainText(`Tanımlı değil: ${outside.code}`);
	expect(await count('overtime_weights', v.id)).toBe(3);
	await rows('delete from overtime_weights where version_id = $1', [v.id]);

	// Zammın etkilediği kişi sayısı da yalnızca kapsamdakileri sayar
	const [{ n }] = await rows<{ n: number }>('select count(*)::int as n from persons where version_id = $1 and company_id = $2', [v.id, mine.id]);
	expect(n).toBeLessThan(await count('persons', v.id));
	await limited.goto(urlOf('butce.parametre.ucret_kurali'));
	await expect(names(limited, '5')).toHaveText([String(n), String(n)]);
});

test('ödeme girişinde maliyet merkezi seçilen şirketin olmalı', async ({ browser }) => {
	const page = await as(browser, 'preparer');
	const mine = await companyLike('Örnek Lojistik');
	const [other] = await rows<{ code: string; company: string }>(
		'select c.code, x.name as company from cost_centers c join companies x on x.id = c.company_id where x.name like $1 and x.id <> $2 limit 1',
		[`%${TAG}`, mine.id]
	);
	await page.goto(urlOf('butce.hesap.ek'));
	await expect(page.getByRole('button', { name: 'Yükle', exact: true })).toBeVisible();
	const row = { paymentTypeId: 'Bayram ve izin harçlığı', companyId: mine.name, method: 'Kişi bazında', net: 'Net', m202802: 100 };
	await pickFile(page, 'butce.hesap.ek', PERIOD, { extra: [{ ...row, costCenterId: `${other.code} | ${other.company}` }] });
	await expect(page.getByTestId('upload-errors')).toContainText('Maliyet merkezi bu şirkette tanımlı değil.');
});

test('dönem çekmecesi yenilenince dolu açılır', async ({ browser }) => {
	const page = await as(browser, 'preparer');
	await page.goto(urlOf('butce.yonetim.donem'));
	await page.getByTestId('period').filter({ hasText: PERIOD_NAME }).getByRole('button', { name: 'Güncelle' }).click();
	await expect(dialog(page)).toBeVisible();
	await page.reload();
	await expect(dialog(page).getByLabel('Ad')).toHaveValue(PERIOD_NAME);
	await expect(dialog(page).getByLabel('Son hesaplama ayı')).toHaveValue('12.2028');
});

test('onayla aynı anda başlatılan hesap, kilitlenen versiyonu hesaplamaz', async ({ browser }) => {
	const page = await as(browser, 'preparer');
	const [v] = await versionsOf();
	await page.goto(urlOf('butce.hesap.hesaplama'));
	const button = page.getByRole('button', { name: 'Hesapla', exact: true });
	await expect(button).toBeEnabled();
	const client = await db.connect();
	try {
		await client.query('begin');
		await client.query(`update versions set status = 'prepared' where id = $1`, [v.id]);
		await button.click();
		// Sunucunun isteği satır kilidinde bekler, onay ondan önce tamamlanır
		await expect
			.poll(async () => (await client.query(`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)).rowCount)
			.toBeGreaterThan(0);
		await client.query('commit');
	} finally {
		await client.query('rollback');
		client.release();
	}
	await expect(page.getByText('Yalnızca taslak versiyon hesaplanır.').first()).toBeVisible();
	expect(await count('calc_runs', v.id)).toBe(0);
	await rows(`update versions set status = 'draft' where id = $1`, [v.id]);
});

const calculate = async (page: Page) => {
	await page.goto(urlOf('butce.hesap.hesaplama'));
	const [v] = await versionsOf();
	const done = async () => (await rows(`select 1 from calc_runs where version_id = $1 and status = 'done'`, [v.id])).length;
	const before = await done();
	await page.getByRole('button', { name: 'Hesapla', exact: true }).click();
	// Ekranda önceki hesabın yazısı durabilir: yenisinin bittiği kayıttan anlaşılır
	await expect.poll(done, { timeout: 60_000 }).toBe(before + 1);
	await expect(page.getByRole('button', { name: 'Hesapla', exact: true })).toBeEnabled();
	await expect(page.getByTestId('calc')).toContainText('Hesap güncel');
	await expect(page.getByTestId('calc')).not.toContainText('Hesap güncel değil');
};
const submit = async (page: Page) => {
	await page.getByRole('button', { name: 'Onaya gönder' }).click();
	await dialog(page).getByRole('button', { name: 'Onaya gönder' }).click();
	await expect.poll(async () => (await versionsOf())[0].status).toBe('prepared');
};

test('hesap sürerken girdi kaydedilir, hesabın bitmesini beklemez', async ({ browser }) => {
	const page = await as(browser, 'preparer');
	const [v] = await versionsOf();
	const client = await db.connect();
	try {
		// Süren hesabın tuttuğu kilit: sonuç satırı, bitmemiş transaction içinde versiyona bağlanır
		await client.query('begin');
		await client.query(`insert into result_rules (version_id, rule) values ($1, 'test')`, [v.id]);
		await uploadSheets(page, 'butce.parametre.enflasyon', PERIOD, { inflation: [{ budgetCodeId: '101', y2029: 0.21, y2030: 0.18, y2031: 0.15, y2032: 0.15 }] });
	} finally {
		await client.query('rollback');
		client.release();
	}
});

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

	// Kapsamı daralan hazırlayan hesaplar ama onaya gönderemez; hiç kapsamı kalmayan hesaplayamaz
	const mine = await companyLike('Örnek Lojistik');
	await expect(page.getByRole('button', { name: 'Onaya gönder' })).toBeEnabled();
	await forceScope('preparer', { company: mine.id });
	await page.getByRole('button', { name: 'Onaya gönder' }).click();
	await dialog(page).getByRole('button', { name: 'Onaya gönder' }).click();
	await expect(page.getByText(APPROVAL_SCOPE).first()).toBeVisible();
	expect((await versionsOf())[0].status).toBe('draft');
	await calculate(page);
	await expect(page.getByTestId('blockers')).toContainText(APPROVAL_SCOPE);
	await expect(page.getByTestId('calc')).not.toContainText('kişi');
	// Kontrol bekleyenlerden yalnızca kapsamdakiler sayılır
	const waiting = page.getByTestId('blockers').getByText('Kontrol bekleyen yinelenen ödeme');
	const setPending = (sign: '=' | '<>', pending: boolean) =>
		rows(
			`update entries set pending = $3 where id = (select e.id from entries e join persons p on p.id = e.person_id
				where e.version_id = $1 and e.kind = 'recurring' and p.company_id ${sign} $2 order by e.id limit 1)`,
			[v.id, mine.id, pending]
		);
	await setPending('<>', true);
	await page.reload();
	await expect(page.getByTestId('blockers')).toContainText(APPROVAL_SCOPE);
	await expect(waiting).toHaveCount(0);
	await setPending('=', true);
	await page.reload();
	await expect(waiting).toContainText(': 1');
	await setPending('<>', false);
	await setPending('=', false);
	// Kapsam dışındaki girişin uyarısı ne ekranda ne sunucunun yanıtındadır
	const [foreign] = await rows<{ id: number }>('select e.id from entries e join persons p on p.id = e.person_id where e.version_id = $1 and p.company_id <> $2 limit 1', [
		v.id,
		mine.id
	]);
	await rows(`update calc_runs set warnings = $2 where id = (select max(id) from calc_runs where version_id = $1)`, [
		v.id,
		JSON.stringify([{ code: 'no_match', entryId: foreign.id, month: 202802, value: 987654321 }])
	]);
	const request = page.waitForRequest((r) => r.url().includes('getCalculation'));
	await page.reload();
	const url = (await request).url();
	const answer = async () => (await page.request.get(url)).text();
	expect(await answer()).toContain('fullScope');
	expect(await answer()).not.toContain('987654321');
	await forceScope('preparer', {});
	expect(await answer()).toContain('987654321');
	await forceScope('preparer', { company: mine.id });
	await expect(page.getByRole('button', { name: 'Onaya gönder' })).toBeDisabled();
	await forceScope('preparer', null);
	const runs = await count('calc_runs', v.id);
	await page.getByRole('button', { name: 'Hesapla', exact: true }).click();
	await expect(page.getByText('Veri kapsamınız yok').first()).toBeVisible();
	expect(await count('calc_runs', v.id)).toBe(runs);
	await forceScope('preparer', {});
	await page.reload();
	await submit(page);
});

test('onaylayan geri gönderir, sonra yayına alır; yayındaki versiyon değiştirilemez', async ({ browser }) => {
	const approver = await as(browser, 'approver');
	const waiting = approver.getByTestId('waiting').filter({ hasText: PERIOD_NAME });
	await approver.goto(urlOf('butce.yonetim.onay'));
	await expect(waiting).toBeVisible();
	// Bütün verileri görmeyen ne yayına alabilir ne geri gönderebilir
	await forceScope('approver', { company: (await companyLike('Örnek Lojistik')).id });
	await waiting.getByRole('button', { name: 'Yayına al' }).click();
	await dialog(approver).getByRole('button', { name: 'Yayına al' }).click();
	await expect(approver.getByText(APPROVAL_SCOPE).first()).toBeVisible();
	await waiting.getByRole('button', { name: 'Geri gönder' }).click();
	await dialog(approver).getByLabel('Gerekçe').fill('Yetkisiz deneme');
	const rejected = approver.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/_app/remote/'));
	await dialog(approver).getByRole('button', { name: 'Geri gönder' }).click();
	expect(await (await rejected).text()).toContain('Onay için veri kapsamınız');
	expect((await versionsOf())[0].status).toBe('prepared');
	await approver.reload();
	await expect(waiting).toContainText(APPROVAL_SCOPE);
	await expect(waiting.getByRole('button', { name: 'Yayına al' })).toBeDisabled();
	await expect(waiting.getByRole('button', { name: 'Geri gönder' })).toBeDisabled();
	await forceScope('approver', {});
	await approver.reload();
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
	// Ortak yasal tutar kilitli versiyondan etkilenmez, versiyonun kendi oranı kilitlidir
	await preparer.goto(urlOf('butce.parametre.yasal'));
	await expect(preparer.getByRole('button', { name: 'Oluştur', exact: true })).toBeVisible();
	await preparer.getByRole('tab', { name: 'Tahmini artış' }).click();
	await expect(preparer.getByTestId('version-bar')).toBeVisible();
	await expect(preparer.getByRole('button', { name: 'Oluştur', exact: true })).toHaveCount(0);
	// Kilitli versiyonun sayfası dosyada da olsa önizlemede reddedilir
	await setFile(preparer, 'butce.parametre.yasal', PERIOD, { estimates: [{ year: 2028, rate: 0.3 }] });
	await expect(dialog(preparer).getByRole('alert')).toContainText('Versiyon kilitli');
	await expect(preparer.getByTestId('upload-summary')).toHaveCount(0);
	await preparer.goto(urlOf('butce.veri.icmal'));
	await expect(preparer.getByTestId('version-bar')).toBeVisible();
	await setPayroll(preparer, { 'Sicil no': '00002' });
	await expect(dialog(preparer).getByRole('alert')).toContainText('Versiyon kilitli');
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

	await checkRangeSum(reader, names(reader, '2'));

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

	// Sicilsiz kişi, elle yazılmış geçici sicil ve işe alım aynı dosyada: geçici siciller çakışmaz
	const [, sample] = sampleInputs(TAG).find(([screen]) => screen === 'butce.veri.personel')!;
	const { code: _, ...unnamed } = sample.persons[1];
	await uploadSheets(page, 'butce.veri.personel', PERIOD, { persons: [unnamed, { ...unnamed, code: 'YENI-0005' }], hires: [{ ...sample.hires[0], people: 2 }] });
	expect(await rows(`select code from persons where version_id = $1 and code like 'YENI-%' order by code`, [second.id])).toEqual(
		[1, 2, 3, 5, 6, 7, 8].map((n) => ({ code: `YENI-000${n}` }))
	);

	// Bordro icmali: tam tutarlar kontrol bekleyen ödeme olarak taşınır, icmal silinince gider
	await page.goto(urlOf('butce.veri.icmal'));
	await expect(page.getByRole('button', { name: 'Yükle', exact: true })).toBeVisible();
	const [person] = await rows<Record<string, string>>(
		`select c.name as "Şirket", p.code as "Sicil no", p.name as "Ad soyad", p.hire_date::text as "İşe giriş tarihi", o.name as "Organizasyon", m.code as "Maliyet merkezi 1", j.name as "Görev", s.name as "Personel sınıfı", w.name as "Çalışma şekli"
			from persons p join companies c on c.id = p.company_id join organizations o on o.id = p.organization_id join cost_centers m on m.id = p.cost_center1_id
			join jobs j on j.id = p.job_id join personnel_classes s on s.id = p.class_id join work_types w on w.id = p.work_type_id where p.version_id = $1 and p.code = '00002'`,
		[second.id]
	);
	const payroll = {
		...person,
		'Oran 1': 1,
		'Haftalık çalışma saati': 45,
		'Olması gereken SGK günü': 30,
		'Ödenen SGK günü': 30,
		'Ücret brüt mü net mi': 'Brüt',
		'Temel ücret, ödenen': 60_000,
		'Biriken gelir vergisi matrahı': 408_000
	};
	// İcmalin yazdığı ekranlardan birinde yetki yoksa icmal yüklenemez: açık sayfada sunucu, yenilenince ekran engeller
	for (const [screen, action] of [
		['butce.veri.personel', 'update'],
		['butce.veri.disi', 'create'],
		['butce.hesap.yinelenen', 'create'],
		['butce.hesap.yemek_sigorta', 'create']
	]) {
		await pickPayroll(page, payroll);
		const allow = await denyPreparer(screen, action);
		await dialog(page).getByRole('button', { name: 'Kaydet' }).click();
		await expect(dialog(page).getByRole('alert'), screen).toBeVisible();
		// Önizleme de reddedilir: listede olup dosyada olmayanların adını gösterir
		await setPayroll(page, payroll);
		await expect(page.getByTestId('payroll-summary')).toHaveCount(0);
		await expect(dialog(page).getByRole('alert'), screen).toBeVisible();
		expect(await rows('select 1 from persons where version_id = $1 and payroll is not null', [second.id])).toEqual([]);
		await page.reload();
		await expect(page.getByTestId('version-bar')).toBeVisible();
		await expect(page.getByRole('button', { name: 'Yükle', exact: true })).toHaveCount(0);
		await allow();
		await page.reload();
		await expect(page.getByRole('button', { name: 'Yükle', exact: true })).toBeVisible();
	}
	await pickPayroll(page, payroll);
	await expect(page.getByTestId('payroll-errors')).toHaveCount(0);
	await dialog(page).getByRole('button', { name: 'Kaydet' }).click();
	await expect(page.getByText('08.2027 bordrosu, 1 kişi')).toBeVisible();
	const pending = () => rows(`select amount::int from entries where version_id = $1 and source = 'payroll' and pending`, [second.id]);
	expect(await pending()).toEqual([{ amount: 6_000_000 }]);
	await page.getByRole('button', { name: 'İcmali sil' }).click();
	await dialog(page).getByRole('button', { name: 'Sil', exact: true }).click();
	await expect.poll(pending).toEqual([]);
	const [log] = await rows<{ before: Record<string, unknown>; after: Record<string, unknown> }>(
		`select a.before, a.after from audit_log a join persons p on p.id::text = a.record_id where a.table_name = 'persons' and p.version_id = $1 and p.code = '00002' order by a.id desc limit 1`,
		[second.id]
	);
	expect(log).toMatchObject({ before: { taxBase: 40_800_000 }, after: { taxBase: null, payroll: null } });

	// Net ücretlinin brüt karşılığı boşsa net tutar brüte çevrilir: hesaplanan net, icmaldekini tutar
	await pickPayroll(page, { ...payroll, 'Ücret brüt mü net mi': 'Net', 'Net ödeme': 60_000 });
	await dialog(page).getByRole('button', { name: 'Kaydet' }).click();
	await expect(page.getByRole('grid')).toContainText('Tutuyor');
	// Seçim toplamı da TL'dir: brüt toplam ve SGK matrahının farkı
	await pickPayroll(page, { ...payroll, 'Brüt toplam': 80_123.45, 'SGK matrahı': 50_000 });
	await dialog(page).getByRole('button', { name: 'Kaydet' }).click();
	await expect(page.getByRole('grid')).toContainText('80.123,45');
	await checkRangeSum(page, names(page, '5').or(names(page, '6')));

	// Yanlışlıkla ödemesiz yüklenen kişi, düzeltilmiş icmalle bütçeye döner; icmal silinince de kaydı kalmaz
	const absences = () =>
		rows(`select a.source, a.return_date from absences a join persons p on p.id = a.person_id where a.version_id = $1 and p.code = '00002'`, [second.id]);
	const unpaid = { ...payroll, 'Ödenen SGK günü': 0, 'Temel ücret, ödenen': 0 };
	const stillAway = dialog(page).getByText('Ödemesi olup elle girilen kayıtla bütçe dışında kalanlar; kayıt değişmez (1)');
	const saveFile = async (file: typeof payroll) => {
		await pickPayroll(page, file);
		await dialog(page).getByRole('button', { name: 'Kaydet' }).click();
		await expect(dialog(page)).toHaveCount(0);
	};
	const removeAll = async () => {
		await page.getByRole('button', { name: 'İcmali sil' }).click();
		await dialog(page).getByRole('button', { name: 'Sil', exact: true }).click();
		await expect(page.getByText('bordrosu henüz yüklenmedi')).toBeVisible();
	};
	await saveFile(unpaid);
	expect(await absences()).toEqual([{ source: 'payroll', return_date: null }]);
	await pickPayroll(page, payroll);
	await expect(stillAway).toHaveCount(0);
	await dialog(page).getByRole('button', { name: 'Kaydet' }).click();
	await expect(dialog(page)).toHaveCount(0);
	expect(await absences()).toEqual([]);
	expect(await pending()).toEqual([{ amount: 6_000_000 }]);
	await saveFile(unpaid);
	await removeAll();
	expect(await absences()).toEqual([]);
	// Elle değiştirilen kayıt artık kullanıcınındır: icmal silmez, önizleme söyler
	await saveFile(unpaid);
	await uploadSheets(page, 'butce.veri.disi', PERIOD, { absences: [{ personId: '00002', reason: 'Ücreti 0', startDate: '2027-08-01' }] });
	expect(await absences()).toEqual([{ source: 'manual', return_date: null }]);
	await page.goto(urlOf('butce.veri.icmal'));
	await expect(page.getByRole('button', { name: 'Yükle', exact: true })).toBeVisible();
	await pickPayroll(page, payroll);
	await expect(stillAway).toBeVisible();
	await dialog(page).getByRole('button', { name: 'Kaydet' }).click();
	await expect(dialog(page)).toHaveCount(0);
	expect(await absences()).toEqual([{ source: 'manual', return_date: null }]);

	// İki şirkette aynı sicil ve ad: listede olmayanlar sayfayı bozmadan gösterilir
	const stranger = {
		'Sicil no': 'X-1',
		'Ad soyad': 'Deneme Kişi',
		'Olması gereken SGK günü': 30,
		'Ödenen SGK günü': 30,
		'Ücret brüt mü net mi': 'Brüt',
		'Temel ücret, ödenen': 60_000
	};
	const others = [await companyLike('Örnek Gıda'), await companyLike('Örnek Lojistik')];
	await pickPayroll(page, ...others.map((c) => ({ Şirket: c.name, ...stranger })));
	await expect(dialog(page).getByText('Dosyada olup personel listesinde olmayanlar, kaydedilmez (2)')).toBeVisible();

	await page.goto(urlOf('butce.yonetim.donem'));
	await period.getByRole('button', { name: 'Sil: v2' }).click();
	await dialog(page).getByRole('button', { name: 'Sil', exact: true }).click();
	await expect(period.getByTestId('version')).toHaveCount(1);
	expect(await count('persons', second.id)).toBe(0);
});

test('kilitli versiyonu olan dönemin tarihi değişmez; değişince taslağın hesabı eskir', async ({ browser }) => {
	const page = await as(browser, 'preparer');
	const name = `Kişisiz${TAG}`;
	const [p] = await rows<{ id: number }>(
		'insert into budget_periods (name, last_payroll_month, first_month, last_month) values ($1, 203012, 203101, 203112) returning id',
		[name]
	);
	try {
		const [s] = await rows<{ id: number }>(`insert into scenarios (period_id, name) values ($1, 'Temel') returning id`, [p.id]);
		await rows(`insert into versions (scenario_id, no, status, stale, created_by) values ($1, 1, 'prepared', false, $2)`, [s.id, ids.preparer]);
		await page.goto(urlOf('butce.yonetim.donem'));
		await page.getByTestId('period').filter({ hasText: name }).getByRole('button', { name: 'Güncelle' }).click();
		await dialog(page).getByLabel('Son hesaplama ayı').fill('12.2032');
		await dialog(page).getByRole('button', { name: 'Kaydet' }).click();
		await expect(page.getByText('versiyonu kilitlenmiş dönemin tarihleri değişmez').first()).toBeVisible();
		await rows(`update versions set status = 'draft' where scenario_id = $1`, [s.id]);
		await dialog(page).getByRole('button', { name: 'Kaydet' }).click();
		await expect(dialog(page)).toHaveCount(0);
		expect(await rows('select stale from versions where scenario_id = $1', [s.id])).toEqual([{ stale: true }]);
	} finally {
		await rows('delete from budget_periods where id = $1', [p.id]);
	}
});

test('hesap sürerken arındırılmaz; karşılaştırmada güncel olmayan versiyonun adı yazar', async ({ browser }) => {
	const page = await as(browser, 'preparer');
	const admin = await as(browser, 'admin');
	const [published] = await versionsOf();
	const name = `Eski${TAG}`;
	const settings = await rows<{ key: string; value: unknown }>('select key, value from glc_settings');
	// 100 yıllık süre yalnızca bu dönemi kapsar, başka bütçeye dokunmaz
	const [p] = await rows<{ id: number }>(
		'insert into budget_periods (name, last_payroll_month, first_month, last_month) values ($1, 190012, 190101, 190112) returning id',
		[name]
	);
	try {
		const [s] = await rows<{ id: number }>(`insert into scenarios (period_id, name) values ($1, 'Eski senaryo') returning id`, [p.id]);
		const [v] = await rows<{ id: number }>('insert into versions (scenario_id, no, created_by) values ($1, 1, $2) returning id', [s.id, ids.preparer]);
		await rows(`insert into result_items (version_id, item, name, account_code, account_name, budget_code, budget_name) values ($1, 'x', 'x', 'x', 'x', 'x', 'x')`, [
			v.id
		]);

		const columns = 'company_id, code, name, hire_date, organization_id, cost_center1_id, rate1, job_id, job_type_id, class_id, work_type_id, weekly_hours, part_ratio';
		await rows(`insert into persons (version_id, ${columns}) select $1, ${columns} from persons where version_id = $2 order by id limit 1`, [v.id, published.id]);

		await page.goto(`${urlOf('butce.rapor.rapor')}?versiyon=${published.id}`);
		await expect(page.getByTestId('report')).toBeVisible();
		await expect(page.getByText('Hesap güncel değil')).toHaveCount(0);
		await page.getByRole('tab', { name: 'Versiyon karşılaştırma' }).click();
		await page.getByRole('combobox', { name: 'Karşılaştırılan versiyon' }).click();
		await page.getByRole('option', { name }).click();
		await expect(page.getByText('Hesap güncel değil: Eski senaryo v1')).toBeVisible();

		await forceScope('admin', {});
		await admin.goto(urlOf('butce.yonetim.kapsam'));
		const years = admin.getByLabel('Kişi verisi saklama süresi, yıl (0: sınırsız)');
		await years.fill('99');
		await years.fill('100');
		await admin.getByRole('button', { name: 'Kaydet', exact: true }).click();
		await expect(admin.getByRole('button', { name: 'Kaydet', exact: true })).toHaveCount(0);
		await expect(admin.getByTestId('expired')).toHaveText(new RegExp(`: ${name}, Eski senaryo v1 `));
		const clean = async () => {
			await admin.getByRole('button', { name: 'Kişilerden arındır' }).click();
			await dialog(admin).getByRole('button', { name: 'Arındır', exact: true }).click();
		};

		await rows('insert into user_versions (user_id, version_id) values ($1, $2) on conflict (user_id) do update set version_id = excluded.version_id', [
			ids.preparer,
			v.id
		]);
		await page.goto(urlOf('butce.hesap.hesaplama'));
		await expect(page.getByRole('button', { name: 'Hesapla', exact: true })).toBeEnabled();
		const client = await db.connect();
		try {
			// Hesap, girdileri okurken bu kilitte bekler
			await client.query('begin');
			await client.query('lock table raises in access exclusive mode');
			await page.getByRole('button', { name: 'Hesapla', exact: true }).click();
			await expect.poll(async () => (await client.query(`select 1 from calc_runs where version_id = $1 and status = 'running'`, [v.id])).rowCount).toBe(1);
			await clean();
			await expect(admin.getByText('Hesap sürüyor, bitmesini bekleyin.').first()).toBeVisible();
		} finally {
			await client.query('rollback');
			client.release();
		}
		await expect.poll(async () => (await rows(`select 1 from calc_runs where version_id = $1 and status = 'running'`, [v.id])).length).toBe(0);
		await clean();
		await expect.poll(async () => (await rows('select status from versions where id = $1 and anonymized_at is not null', [v.id]))[0]?.status).toBe('archived');
		expect(await count('persons', v.id)).toBe(0);
		expect(await count('persons', published.id)).toBeGreaterThan(0);
	} finally {
		await rows('delete from glc_settings');
		for (const { key, value } of settings) await rows('insert into glc_settings (key, value) values ($1, $2)', [key, JSON.stringify(value)]);
		await forceScope('admin', null);
		await rows('delete from budget_periods where id = $1', [p.id]);
	}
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
