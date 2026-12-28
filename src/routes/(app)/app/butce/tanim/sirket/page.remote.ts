import { form, query, requested } from '$app/server';
import { eq } from 'drizzle-orm';
import { ResultAsync } from 'neverthrow';
import { requirePermission } from '#lib/server/acl.js';
import { currentUserId, writeAudit } from '#lib/glc/server/audit.js';
import { throwDbError, throwDbFormError, throwNotFound } from '#lib/glc/server/db-error.js';
import { filterSql, sortSql } from '#lib/glc/server/filter-sql.js';
import { db } from '#lib/glc/server/db/index.js';
import { companies } from '#lib/glc/server/db/schema.js';
import { TABLE, createFormSchema, oneParamsSchema, updateFormSchema } from './page.shared';

// Yetki kaynağı (acl_resources.key). PostgreSQL'de ikinci bir koruma yok: her fonksiyon requirePermission ile başlar.
const RESOURCE = 'butce.tanim.sirket';

// Filtre ve sıralamada kullanılabilen kolonlar (TABLE'daki alanlar)
const COLUMNS = {
	code: companies.code,
	name: companies.name,
	manufacturing: companies.manufacturing,
	treasuryIncentive: companies.treasuryIncentive,
	active: companies.active,
	createdAt: companies.createdAt
};
// Tekil kısıt → form alanı
const CONSTRAINTS = { companies_code_unique: 'code', companies_name_unique: 'name' };

// Tablo tarihleri metin bekler
const toItem = ({ createdAt, ...row }: typeof companies.$inferSelect) => ({ ...row, createdAt: createdAt.toISOString() });
const wrap = <T>(promise: Promise<T>) => ResultAsync.fromPromise(promise, (err) => err);

export const getList = query(TABLE.listParamsSchema, async (params) => {
	await requirePermission(RESOURCE, 'list'); // 🔒

	const { page, perPage } = params;
	const where = filterSql(TABLE.filters.fields, params.filterData, COLUMNS, { codes: ['code'] });
	const result = await wrap(
		Promise.all([
			db
				.select()
				.from(companies)
				.where(where)
				.orderBy(...sortSql(params.options.sort, COLUMNS, companies.id))
				.limit(perPage)
				.offset((page - 1) * perPage),
			db.$count(companies, where)
		])
	);
	if (result.isErr()) throwDbError(result.error);

	const [rows, totalItems] = result.value;
	return { items: rows.map(toItem), page, perPage, totalItems, totalPages: Math.ceil(totalItems / perPage) };
});

export const getOne = query(oneParamsSchema, async ({ id }) => {
	await requirePermission(RESOURCE, 'view'); // 🔒

	const result = await wrap(db.select().from(companies).where(eq(companies.id, id)).execute());
	if (result.isErr()) throwDbError(result.error);
	const [company] = result.value;
	if (!company) throwNotFound();
	return toItem(company);
});

export const createForm = form(createFormSchema, async (values) => {
	await requirePermission(RESOURCE, 'create'); // 🔒

	const result = await wrap(
		db.transaction(async (tx) => {
			const [created] = await tx
				.insert(companies)
				.values({ ...values, createdBy: currentUserId() })
				.returning();
			await writeAudit(tx, companies, { after: created });
			return created.id;
		})
	);
	if (result.isErr()) throwDbFormError(result.error, CONSTRAINTS);

	await requested(getList, 1).refreshAll();
	return { id: result.value };
});

export const updateForm = form(updateFormSchema, async ({ id, ...values }) => {
	await requirePermission(RESOURCE, 'update'); // 🔒

	const result = await wrap(
		db.transaction(async (tx) => {
			// for update: aynı anda iki düzenlemede kayıttaki eski değerler doğru kalsın
			const [before] = await tx.select().from(companies).where(eq(companies.id, id)).for('update');
			if (!before) return undefined;
			const [after] = await tx.update(companies).set(values).where(eq(companies.id, id)).returning();
			await writeAudit(tx, companies, { before, after });
			return after.id;
		})
	);
	if (result.isErr()) throwDbFormError(result.error, CONSTRAINTS);
	if (!result.value) throwNotFound();

	await requested(getList, 1).refreshAll();
	return { id: result.value };
});
