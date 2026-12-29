import { command, query } from '$app/server';
import * as v from 'valibot';
import { requirePermission } from '#lib/server/acl.js';
import { guard } from '../server/guard.js';
import { legalPackages, loadLegal, loadSample, loadStarter, needsStarter } from '../server/starter.js';
import { sampleDefinitions, sampleInputs } from '../starter/sample.js';
import { starterSheets } from '../starter/sets.js';
import { getPeriods } from './periods.remote.js';
import { getScreen } from './sheet.remote.js';

const TYPES = 'butce.tanim.odeme_turu';
const LEGAL = 'butce.parametre.yasal';

/** Hazır set yazdığı her ekranın ekleme ve güncelleme iznini ister: aynı adlı kayıt varsa güncellenir */
async function requireScreens(sets: [screen: string, sheets: unknown][]): Promise<void> {
	for (const screen of new Set([...sets.map(([s]) => s), LEGAL])) {
		await requirePermission(screen, 'create'); // 🔒
		await requirePermission(screen, 'update'); // 🔒
	}
}

/** Tanımlar boş mu? Başlangıç seti yalnızca boş kurulumda önerilir. */
export const getStarterState = query(async () => {
	await requirePermission(TYPES, 'list'); // 🔒
	return guard(needsStarter);
});

export const applyStarter = command(v.picklist(['general', 'production']), async (key) => {
	await requirePermission(TYPES, 'create'); // 🔒
	await requireScreens(starterSheets(key));
	await guard(() => loadStarter(key));
	await getStarterState().refresh();
});

/** Örnek veri tanımlara, döneme ve bütün girdilere yazar */
export const applySample = command(async () => {
	await requirePermission(TYPES, 'create'); // 🔒
	await requirePermission('butce.yonetim.donem', 'create'); // 🔒
	await requireScreens([...starterSheets('production'), ...sampleDefinitions(), ...sampleInputs()]);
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
