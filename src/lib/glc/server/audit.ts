import { getRequestEvent } from '$app/server';
import { getTableName } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import type { db } from './db/index.js';
import { auditLog } from './db/schema.js';
import { changedFields } from './audit-diff.js';

type Row = { id: string | number } & Record<string, unknown>;
export type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export interface Change {
	before?: Row;
	after?: Row;
}

/** Oturumdaki kullanıcı (PocketBase sys_users.id). requirePermission'dan sonra çağrılır. */
export function currentUserId(): string {
	const id = getRequestEvent().locals.user?.id;
	if (!id) throw new Error('Oturum yok: önce requirePermission çağrılmalı');
	return id;
}

/** Tek ekleme komutundaki satır sayısı: PostgreSQL bir sorguda en çok 65.535 parametre alır */
export const chunk = <T>(rows: T[], size: number): T[][] => Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));

/**
 * Değişiklik kaydı. Yalnızca transaction alır: kayıt yazılamazsa değişiklik de geri alınır.
 * before yoksa ekleme, after yoksa silme, ikisi de varsa güncelleme (yalnızca değişen alanlar; değişiklik yoksa yazılmaz).
 *
 * @example
 * await db.transaction(async (tx) => {
 *   const [created] = await tx.insert(companies).values(values).returning();
 *   await writeAudit(tx, companies, [{ after: created }]);
 * });
 */
export async function writeAudit(tx: Transaction, table: PgTable, changes: Change[], userId = currentUserId()): Promise<void> {
	const rows: (typeof auditLog.$inferInsert)[] = [];
	for (const { before, after } of changes) {
		const id = (after ?? before)?.id;
		if (id === undefined) throw new Error('Değişiklik kaydı için before ya da after gerekli');
		const base = { tableName: getTableName(table), recordId: String(id), userId };
		if (before && after) {
			const diff = changedFields(before, after);
			if (diff) rows.push({ ...base, action: 'update', ...diff });
		} else rows.push({ ...base, action: after ? 'create' : 'delete', before, after });
	}
	for (const part of chunk(rows, 5_000)) await tx.insert(auditLog).values(part);
}

/** Kim hangi raporu ya da listeyi indirdi. İçerik değil, yalnızca adı, süzgeci ve satır sayısı yazılır. */
export async function writeDownload(tx: Transaction | typeof db, name: string, detail: Record<string, unknown>): Promise<void> {
	await tx.insert(auditLog).values({ tableName: name, recordId: String(detail.versionId ?? ''), action: 'download', after: detail, userId: currentUserId() });
}
