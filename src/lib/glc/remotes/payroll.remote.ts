import { command, query } from '$app/server';
import * as v from 'valibot';
import { requirePermission } from '#lib/server/acl.js';
import { writeDownload } from '../server/audit.js';
import { db } from '../server/db/index.js';
import { guard } from '../server/guard.js';
import { applyPayroll as apply, loadPayroll, payrollUpload, previewPayroll as preview, removePayroll as remove } from '../server/payroll.js';
import { PAYROLL_WRITES } from '../sheets/payroll.js';

const RESOURCE = 'butce.veri.icmal';

/** Önizleme de personel listesinden ad gösterir: kaydetmeyle aynı izinleri ister */
async function requireWrites(): Promise<void> {
	for (const [screen, action] of PAYROLL_WRITES) await requirePermission(screen, action); // 🔒
}

export const getPayroll = query(async () => {
	await requirePermission(RESOURCE, 'list'); // 🔒
	return guard(loadPayroll);
});

export const previewPayroll = command(payrollUpload, async (args) => {
	await requirePermission(RESOURCE, 'create'); // 🔒
	await requireWrites();
	return guard(() => preview(args));
});

export const applyPayroll = command(payrollUpload, async (args) => {
	await requirePermission(RESOURCE, 'create'); // 🔒
	await requireWrites();
	const result = await guard(() => apply(args));
	if (!result.errors.length) await getPayroll().refresh();
	return result;
});

export const removePayroll = command(v.number(), async (versionId) => {
	await requirePermission(RESOURCE, 'delete'); // 🔒
	await guard(() => remove(versionId));
	await getPayroll().refresh();
});

/** Karşılaştırma dosyası tarayıcıda üretilir; burada yetki denetlenir ve indirme kaydı yazılır */
export const logPayroll = command(v.object({ versionId: v.number(), rows: v.number() }), async (detail) => {
	await requirePermission(RESOURCE, 'export'); // 🔒
	await guard(() => writeDownload(db, RESOURCE, detail));
});
