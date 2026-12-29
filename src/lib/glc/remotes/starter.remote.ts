import { command, query } from '$app/server';
import * as v from 'valibot';
import { requirePermission } from '#lib/server/acl.js';
import { guard } from '../server/guard.js';
import { legalPackages, loadLegal, loadSample, loadStarter, needsStarter } from '../server/starter.js';
import { getPeriods } from './periods.remote.js';
import { getScreen } from './sheet.remote.js';

const TYPES = 'butce.tanim.odeme_turu';
const LEGAL = 'butce.parametre.yasal';

/** Tanımlar boş mu? Başlangıç seti yalnızca boş kurulumda önerilir. */
export const getStarterState = query(async () => {
	await requirePermission(TYPES, 'list'); // 🔒
	return guard(needsStarter);
});

export const applyStarter = command(v.picklist(['general', 'production']), async (key) => {
	await requirePermission(TYPES, 'create'); // 🔒
	await requirePermission(LEGAL, 'create'); // 🔒
	await guard(() => loadStarter(key));
	await getStarterState().refresh();
});

/** Örnek veri her ekrana yazar: tanım, yasal tutar, dönem ve personel ekleme izni gerekir */
export const applySample = command(async () => {
	await requirePermission(TYPES, 'create'); // 🔒
	await requirePermission(LEGAL, 'create'); // 🔒
	await requirePermission('butce.yonetim.donem', 'create'); // 🔒
	await requirePermission('butce.veri.personel', 'create'); // 🔒
	await guard(loadSample);
	await Promise.all([getStarterState().refresh(), getPeriods().refresh()]);
});

export const getLegalYears = query(async () => {
	await requirePermission(LEGAL, 'list'); // 🔒
	return legalPackages.map((p) => p.year);
});

export const applyLegal = command(v.number(), async (year) => {
	await requirePermission(LEGAL, 'create'); // 🔒
	await requirePermission(LEGAL, 'update'); // 🔒
	const count = await guard(() => loadLegal(year));
	await getScreen(LEGAL).refresh();
	return count;
});
