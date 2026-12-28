import { getRequestEvent } from '$app/server';
import type { PgTable } from 'drizzle-orm/pg-core';
import { getTableName } from 'drizzle-orm';
import type { db } from './db/index.js';
import { auditLog } from './db/schema.js';
import { changedFields } from './audit-diff.js';

type Row = { id: string } & Record<string, unknown>;
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Oturumdaki kullanıcı (PocketBase sys_users.id). requirePermission'dan sonra çağrılır. */
export function currentUserId(): string {
	const id = getRequestEvent().locals.user?.id;
	if (!id) throw new Error('Oturum yok: önce requirePermission çağrılmalı');
	return id;
}

/**
 * Değişiklik kaydı. Yalnızca transaction alır: kayıt yazılamazsa değişiklik de geri alınır.
 * before yoksa ekleme, after yoksa silme, ikisi de varsa güncelleme (yalnızca değişen alanlar; değişiklik yoksa yazılmaz).
 *
 * @example
 * await db.transaction(async (tx) => {
 *   const [created] = await tx.insert(companies).values(values).returning();
 *   await writeAudit(tx, companies, { after: created });
 * });
 */
export async function writeAudit(tx: Transaction, table: PgTable, change: { before?: Row; after?: Row }): Promise<void> {
	const { before, after } = change;
	const id = (after ?? before)?.id;
	if (!id) throw new Error('Değişiklik kaydı için before ya da after gerekli');
	const base = { tableName: getTableName(table), recordId: id, userId: currentUserId() };

	if (before && after) {
		const diff = changedFields(before, after);
		if (diff) await tx.insert(auditLog).values({ ...base, action: 'update', ...diff });
		return;
	}
	await tx.insert(auditLog).values({ ...base, action: after ? 'create' : 'delete', before, after });
}
