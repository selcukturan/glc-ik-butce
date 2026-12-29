import { command, query } from '$app/server';
import * as v from 'valibot';
import { can } from '#lib/app/acl/access.js';
import { getAcl, requirePermission } from '#lib/server/acl.js';
import { writeDownload } from '../server/audit.js';
import { UserError } from '../server/context.js';
import { db } from '../server/db/index.js';
import { guard } from '../server/guard.js';
import { openVersion, personDetail, personReport, reportVersions, summaryOf, transferTables, unassignedTotal } from '../server/reports.js';

const RESOURCE = 'butce.rapor.rapor';
const id = v.pipe(v.number(), v.integer());
const year = v.pipe(v.number(), v.integer(), v.minValue(2000), v.maxValue(2110));

/** Taslak ve onay bekleyen sonucu yalnızca hazırlayan ve onaylayan görür; rapor kullanıcısı yayındakini görür */
const seesDrafts = async () => {
	const { access } = await getAcl();
	return can(access, 'butce.hesap.hesaplama', 'list') || can(access, 'butce.yonetim.onay', 'list');
};

export const getReportVersions = query(async () => {
	await requirePermission(RESOURCE, 'list'); // 🔒
	return guard(async () => reportVersions(await seesDrafts()));
});

export const getSummary = query(v.object({ versionId: id, year: v.nullable(year) }), async (args) => {
	await requirePermission(RESOURCE, 'list'); // 🔒
	return guard(async () => {
		const { version, scope } = await openVersion(args.versionId, await seesDrafts());
		return summaryOf(version, scope, args.year);
	});
});

export const getPersonReport = query(v.object({ versionId: id, year }), async (args) => {
	await requirePermission(RESOURCE, 'view'); // 🔒 kişi bazlı
	return guard(async () => {
		const { version, scope } = await openVersion(args.versionId, await seesDrafts());
		const [report, unassigned] = await Promise.all([personReport(version, scope, args.year), unassignedTotal(version, scope, args.year)]);
		return { ...report, unassigned };
	});
});

export const getPersonDetail = query(v.object({ versionId: id, personId: id, year }), async (args) => {
	await requirePermission(RESOURCE, 'view'); // 🔒 kişi bazlı
	return guard(async () => {
		const { version, scope } = await openVersion(args.versionId, await seesDrafts());
		return personDetail(version, scope, args.personId, args.year);
	});
});

/** Aktarım yalnızca yayındaki (ya da arşivdeki) versiyondan alınır; indirme kaydı aynı istekte yazılır */
export const getTransfer = command(id, async (versionId) => {
	await requirePermission(RESOURCE, 'export'); // 🔒
	return guard(async () => {
		const { version, scope } = await openVersion(versionId, await seesDrafts());
		if (version.status !== 'published' && version.status !== 'archived') throw new UserError('Aktarım, versiyon yayına alınınca açılır.');
		const tables = await transferTables(version, scope);
		await writeDownload(db, 'aktarim', { versionId });
		return tables;
	});
});

const downloadSchema = v.object({
	versionId: id,
	report: v.picklist(['summary', 'plan', 'persons', 'compare']),
	filter: v.pipe(v.string(), v.maxLength(500)),
	rows: v.number()
});
/** Dosya ekrandaki tablodan tarayıcıda üretilir; burada yetki denetlenir ve indirme kaydı yazılır */
export const logDownload = command(downloadSchema, async ({ report, ...detail }) => {
	await requirePermission(RESOURCE, 'export'); // 🔒
	if (report === 'persons') await requirePermission(RESOURCE, 'view');
	await guard(() => writeDownload(db, `rapor.${report}`, detail));
});
