import pg from 'pg';
import { loadEnv } from 'vite';
import { expect, type Page } from '@playwright/test';
import type { Row } from '../../../src/lib/glc/sheets/types';
import { list } from './pb-admin';

// Bütçe testlerinin yardımcıları. Dev sunucusunun kullandığı PostgreSQL'e bağlanır (.env.development, PG*).
const env = loadEnv('development', process.cwd(), 'PG');
export const db = new pg.Pool({ host: env.PGHOST, port: Number(env.PGPORT), database: env.PGDATABASE, user: env.PGUSER, password: env.PGPASSWORD, max: 1 });
export const rows = async <T = Record<string, unknown>>(sql: string, values: unknown[] = []): Promise<T[]> => (await db.query(sql, values)).rows as T[];

export const roleByLabel = async (label: string) => (await list('acl_roles', `label = "${label}"`))[0].id;

/** Yetki kaynağından sayfa adresi: butce.tanim.maliyet_merkezi → /app/butce/tanim/maliyet-merkezi */
export const urlOf = (resource: string) => `/app/${resource.replaceAll('.', '/').replaceAll('_', '-')}`;

export interface Period {
	firstMonth: number;
	lastMonth: number;
}

/** Ekranın XLSX dosyasını sayfada üretir ve yükleme alanına verir; dosya gerçek okuyucudan ve denetimden geçer */
export async function setFile(page: Page, screen: string, period: Period | null, sheets: Record<string, Row[]>) {
	await page.evaluate(
		async ([screen, period, sheets]) => {
			const load = (path: string) => import(/* @vite-ignore */ path);
			const { SCREENS } = await load('/src/lib/glc/sheets/definitions.ts');
			const { screenSheets, writeWorkbook } = await load('/src/lib/glc/sheets/workbook.ts');
			const bytes = await writeWorkbook(screenSheets(SCREENS[screen], period, {}, sheets));
			const data = new DataTransfer();
			data.items.add(new File([bytes], 'test.xlsx'));
			const input = document.querySelector<HTMLInputElement>('[data-testid="upload-input"]')!;
			input.files = data.files;
			input.dispatchEvent(new Event('change', { bubbles: true }));
		},
		[screen, period, Object.fromEntries(Object.entries(sheets).map(([k, r]) => [k, r.map((x) => ({ id: null, ...x }))]))] as const
	);
}

export async function pickFile(...args: Parameters<typeof setFile>) {
	await setFile(...args);
	await expect(args[0].getByTestId('upload-summary')).toBeVisible();
}

/** Bordro icmali dosyası: kişi başına başlık → değer; sütunlar ilk kişininkilerdir */
export async function setPayroll(page: Page, ...people: Record<string, string | number>[]) {
	await page.evaluate(async (people) => {
		const load = (path: string) => import(/* @vite-ignore */ path);
		const { writeWorkbook } = await load('/src/lib/glc/sheets/workbook.ts');
		const bytes = await writeWorkbook([
			{ name: 'Bordro icmali', columns: Object.keys(people[0]).map((header) => ({ header })), rows: people.map((p) => Object.values(p)) }
		]);
		const data = new DataTransfer();
		data.items.add(new File([bytes], 'icmal.xlsx'));
		const input = document.querySelector<HTMLInputElement>('[data-testid="payroll-input"]')!;
		input.files = data.files;
		input.dispatchEvent(new Event('change', { bubbles: true }));
	}, people);
}

export async function pickPayroll(...args: Parameters<typeof setPayroll>) {
	await setPayroll(...args);
	await expect(args[0].getByTestId('payroll-summary')).toBeVisible();
}

export async function uploadSheets(page: Page, screen: string, period: Period | null, sheets: Record<string, Row[]>) {
	await page.goto(urlOf(screen));
	await expect(page.getByRole('button', { name: 'Yükle', exact: true })).toBeVisible();
	await pickFile(page, screen, period, sheets);
	const dialog = page.locator('dialog[open]');
	await expect(dialog.getByTestId('upload-errors')).toHaveCount(0);
	await dialog.getByRole('button', { name: 'Kaydet' }).click();
	await expect(dialog).toHaveCount(0);
}

// Silme sırası: başvuran önce. Dönem silinince versiyonları ve bütün girdileri de silinir.
const TABLES = [
	'budget_periods',
	'user_scopes',
	'account_mappings',
	'incentives',
	'legal_values',
	'sgk_rates',
	'tax_brackets',
	'cost_centers',
	'organizations',
	'companies',
	'payment_types',
	'jobs',
	'job_types',
	'personnel_classes',
	'work_types',
	'contract_types',
	'account_codes',
	'budget_codes'
];

/** Yalnızca verilen kullanıcıların eklediklerini siler: kimin eklediği değişiklik kaydındadır */
export async function removeCreatedBy(users: string[]) {
	await db.query('delete from user_scopes where user_id = any($1)', [users]);
	const removeAll = async () => {
		for (const table of TABLES)
			await db.query(`delete from ${table} where id::text in (select record_id from audit_log where table_name = $1 and action = 'create' and user_id = any($2))`, [
				table,
				users
			]);
	};
	// Yarıda kesilen testin son isteği sunucuda sürüyor olabilir: silinen kayda o sırada başvuran satır yazılırsa baştan silinir
	for (let attempt = 1; ; attempt++) {
		try {
			await removeAll();
			break;
		} catch (err) {
			if ((err as { code?: string }).code !== '23503' || attempt === 5) throw err;
			await new Promise((resolve) => setTimeout(resolve, 1_000));
		}
	}
	await db.query('delete from audit_log where user_id = any($1)', [users]);
}
