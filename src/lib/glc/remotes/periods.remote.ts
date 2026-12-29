import { command, query } from '$app/server';
import * as v from 'valibot';
import { requirePermission } from '#lib/server/acl.js';
import { guard } from '../server/guard.js';
import { createPeriod, createScenario, createVersion, deleteVersion, listPeriods, selectVersion, updatePeriod } from '../server/periods.js';

const RESOURCE = 'butce.yonetim.donem';
const id = v.pipe(v.number(), v.integer());
const month = v.pipe(
	v.number(),
	v.integer(),
	v.check((m) => m >= 200001 && m <= 210012 && m % 100 >= 1 && m % 100 <= 12)
);
const name = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100));
const period = { name, lastPayrollMonth: month, firstMonth: month, lastMonth: month };

export const getPeriods = query(async () => {
	await requirePermission(RESOURCE, 'list'); // 🔒
	return guard(listPeriods);
});

export const addPeriod = command(v.object(period), async (values) => {
	await requirePermission(RESOURCE, 'create'); // 🔒
	await guard(() => createPeriod(values));
	await getPeriods().refresh();
});

export const changePeriod = command(v.object({ id, ...period }), async ({ id, ...values }) => {
	await requirePermission(RESOURCE, 'update'); // 🔒
	await guard(() => updatePeriod(id, values));
	await getPeriods().refresh();
});

export const addScenario = command(v.object({ periodId: id, name, copyFrom: v.nullable(id) }), async (args) => {
	await requirePermission(RESOURCE, 'create'); // 🔒
	await guard(() => createScenario(args.periodId, args.name, args.copyFrom));
	await getPeriods().refresh();
});

export const addVersion = command(v.object({ scenarioId: id, note: v.nullable(v.pipe(v.string(), v.maxLength(300))), copyFrom: v.nullable(id) }), async (args) => {
	await requirePermission(RESOURCE, 'create'); // 🔒
	await guard(() => createVersion(args.scenarioId, args.note, args.copyFrom));
	await getPeriods().refresh();
});

/** Üzerinde çalışılan versiyon kullanıcının kendi seçimidir: listeleme izni yeter */
export const chooseVersion = command(id, async (versionId) => {
	await requirePermission(RESOURCE, 'list'); // 🔒
	await guard(() => selectVersion(versionId));
	await getPeriods().refresh();
});

export const removeVersion = command(id, async (versionId) => {
	await requirePermission(RESOURCE, 'delete'); // 🔒
	await guard(() => deleteVersion(versionId));
	await getPeriods().refresh();
});
