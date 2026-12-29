import { command, query } from '$app/server';
import * as v from 'valibot';
import { requirePermission } from '#lib/server/acl.js';
import { pb, read } from '#lib/server/pb-helpers.js';
import { Collections } from '#lib/types/pocketbase-types.js';
import { currentUserId } from '../server/audit.js';
import { guard } from '../server/guard.js';
import { loadScopes, saveScope } from '../server/scopes.js';
import { anonymizeExpired, expiredVersions } from '../server/retention.js';
import { getSettings, saveSettings } from '../server/settings.js';

const RESOURCE = 'butce.yonetim.kapsam';
type User = { id: string; label: string; email: string; expand?: { role?: { label: string }[] } };

export const getScopes = query(async () => {
	await requirePermission(RESOURCE, 'list'); // 🔒
	const [users, data, settings, expired] = await Promise.all([
		read(pb().collection(Collections.SysUsers).getFullList({ fields: 'id,label,email,expand.role.label', expand: 'role', sort: 'label' })) as Promise<User[]>,
		guard(loadScopes),
		guard(() => getSettings()),
		guard(expiredVersions)
	]);
	const me = currentUserId();
	return {
		...data,
		settings,
		expired,
		users: users.map((u) => ({
			id: u.id,
			name: u.label || u.email,
			email: u.email,
			roles: (u.expand?.role ?? []).map((r) => r.label).join(', '),
			self: u.id === me,
			scope: data.scopes[u.id] ?? null
		}))
	};
});

const scopeSchema = v.object({
	userId: v.pipe(v.string(), v.regex(/^[a-z0-9]{15}$/)),
	all: v.boolean(),
	companies: v.pipe(v.array(v.pipe(v.string(), v.uuid())), v.maxLength(500)),
	costCenters: v.pipe(v.array(v.pipe(v.number(), v.integer())), v.maxLength(5_000))
});
export const setScope = command(scopeSchema, async ({ userId, ...scope }) => {
	await requirePermission(RESOURCE, 'update'); // 🔒
	await guard(() => saveScope(userId, scope));
	await getScopes().refresh();
});

const settingsSchema = v.object({ separateApprovers: v.boolean(), retentionYears: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(100)) });
export const setSettings = command(settingsSchema, async (values) => {
	await requirePermission(RESOURCE, 'update'); // 🔒
	await guard(() => saveSettings(values));
	await getScopes().refresh();
});

/** Saklama süresi dolan versiyonları kişilerden arındırır. Geri alınamaz. */
export const anonymize = command(async () => {
	await requirePermission(RESOURCE, 'update'); // 🔒
	await guard(anonymizeExpired);
	await getScopes().refresh();
});
