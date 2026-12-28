import { boolean, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const companies = pgTable('companies', {
	id: uuid().primaryKey().defaultRandom(),
	code: text().notNull().unique(),
	name: text().notNull(),
	active: boolean().notNull().default(true),
	createdBy: text('created_by').notNull(), // PocketBase sys_users.id
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});
