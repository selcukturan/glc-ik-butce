import { asc, eq } from 'drizzle-orm';
import { currentUserId, writeAudit } from './audit.js';
import { getScope, UserError, type DataScope } from './context.js';
import { db } from './db/index.js';
import { companies, costCenters, userScopes } from './db/schema.js';

/** Bütün kullanıcıların kapsamları ve seçilebilecek şirket ile maliyet merkezleri */
export async function loadScopes() {
	const [rows, companyRows, centerRows] = await Promise.all([
		db.select().from(userScopes),
		db.select({ id: companies.id, name: companies.name }).from(companies).orderBy(asc(companies.name)),
		db
			.select({ id: costCenters.id, code: costCenters.code, name: costCenters.name, company: companies.name })
			.from(costCenters)
			.innerJoin(companies, eq(companies.id, costCenters.companyId))
			.orderBy(asc(companies.name), asc(costCenters.code))
	]);
	const scopes: Record<string, DataScope> = {};
	for (const r of rows) {
		const s = (scopes[r.userId] ??= { all: false, companies: [], costCenters: [] });
		if (r.costCenterId !== null) s.costCenters.push(r.costCenterId);
		else if (r.companyId !== null) s.companies.push(r.companyId);
		else s.all = true;
	}
	return { scopes, companies: companyRows, costCenters: centerRows };
}

/**
 * Kapsamı değiştirir. Kimse kendi kapsamını değiştiremez: en üst rol, ücretleri görme yetkisini kendine veremez.
 */
export async function saveScope(userId: string, scope: DataScope): Promise<void> {
	if (userId === currentUserId()) throw new UserError('Kendi veri kapsamınızı değiştiremezsiniz; başka bir yönetici değiştirmeli.');
	const before = await getScope(userId);
	const rows = scope.all
		? [{ userId }]
		: [...scope.companies.map((companyId) => ({ userId, companyId })), ...scope.costCenters.map((costCenterId) => ({ userId, costCenterId }))];
	await db.transaction(async (tx) => {
		await tx.delete(userScopes).where(eq(userScopes.userId, userId));
		if (rows.length) await tx.insert(userScopes).values(rows);
		await writeAudit(tx, userScopes, [{ before: { id: userId, ...before }, after: { id: userId, ...scope } }]);
	});
}
