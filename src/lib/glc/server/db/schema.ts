import { sql } from 'drizzle-orm';
import { bigint, boolean, check, index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const companies = pgTable('companies', {
	id: uuid().primaryKey().defaultRandom(),
	code: text().notNull().unique(),
	name: text().notNull().unique(), // XLSX şablonları şirkete adıyla bağlanır
	manufacturing: boolean().notNull().default(false), // imalat sektörü: teşvik ve kurumlar vergisi oranları farklı
	treasuryIncentive: boolean('treasury_incentive').notNull().default(true), // 2 puan Hazine indirimi; şirketlerin çoğunda açık
	active: boolean().notNull().default(true),
	createdBy: text('created_by').notNull(), // PocketBase sys_users.id
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

// Kim, neyi, ne zaman değiştirdi. Yalnızca eklenir; değişiklikle aynı transaction içinde yazılır (bkz. server/audit.ts)
export const auditLog = pgTable(
	'audit_log',
	{
		id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
		tableName: text('table_name').notNull(),
		recordId: text('record_id').notNull(),
		action: text({ enum: ['create', 'update', 'delete'] }).notNull(),
		before: jsonb().$type<Record<string, unknown>>(), // güncellemede yalnızca değişen alanlar
		after: jsonb().$type<Record<string, unknown>>(),
		userId: text('user_id').notNull(), // PocketBase sys_users.id
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [index('audit_log_record_idx').on(table.tableName, table.recordId), check('audit_log_action_check', sql`${table.action} in ('create', 'update', 'delete')`)]
);
