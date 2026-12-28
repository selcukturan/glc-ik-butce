import { and, asc, desc, eq, gte, ilike, lt, lte, sql, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { config } from '#lib/app/config.js';
import { MAX, MIN, type FilterField, type FilterValues } from '#lib/components/ui/datatable/utils/filter.js';
import { parseSort } from '#lib/components/ui/datatable/utils/sort.js';
import { wallToUtc } from '#lib/utils/timezone.js';

/**
 * Tablo tanımındaki (defineTable) filtre ve sıralamadan Drizzle koşulu. PocketBase'deki `TABLE.filters.toPb`'nin karşılığı.
 * Alan adları yalnızca `columns` eşlemesinden alınır, değerler parametre olarak gider: istemci ham SQL gönderemez.
 *
 * @example
 * const COLUMNS = { code: companies.code, name: companies.name };
 * db.select().from(companies)
 *   .where(filterSql(TABLE.filters.fields, params.filterData, COLUMNS, { codes: ['code'] }))
 *   .orderBy(...sortSql(params.options.sort, COLUMNS, companies.id));
 */
export type SqlColumns = Record<string, PgColumn>;

type FilterSqlOptions = {
	// Teknik kod alanları: Türkçe büyük/küçük harf kuralı uygulanmaz ('TITLE' ILIKE 'title' Türkçede yanlış döner)
	codes?: readonly string[];
	timeZone?: string; // datetime filtrelerinin gün sınırları
};

const columnOf = (columns: SqlColumns, field: string): PgColumn => {
	if (!Object.hasOwn(columns, field)) throw new Error(`SQL kolonu tanımlı değil: ${field}`);
	return columns[field];
};

/** LIKE özel karakterleri (%, _ ve \) düz metin olarak aransın */
export const escapeLike = (value: string) => value.replace(/[\\%_]/g, '\\$&');

export function filterSql(
	fields: readonly FilterField[],
	values: FilterValues,
	columns: SqlColumns,
	{ codes = [], timeZone = config.timezone }: FilterSqlOptions = {}
): SQL | undefined {
	const parts: SQL[] = [];
	for (const { field, type } of fields) {
		const column = columnOf(columns, field);
		const value = values[field] ?? '';
		const min = values[field + MIN] ?? '';
		const max = values[field + MAX] ?? '';

		if (type === 'text') {
			if (!value) continue;
			const pattern = `%${escapeLike(value)}%`;
			parts.push(codes.includes(field) ? sql`${column} collate "C" ilike ${pattern}` : ilike(column, pattern));
		} else if (type === 'bool') {
			if (value) parts.push(eq(column, value === 'true'));
		} else if (type === 'select') {
			if (value) parts.push(eq(column, value));
		} else if (type === 'number') {
			if (min) parts.push(gte(column, Number(min.replace(',', '.'))));
			if (max) parts.push(lte(column, Number(max.replace(',', '.'))));
		} else if (type === 'date') {
			if (min) parts.push(gte(column, min));
			if (max) parts.push(lte(column, max));
		} else {
			// datetime: bitiş dakikası sonuna kadar dahil; geçersiz değer atlanır (filters.toPb ile aynı)
			const from = wallToUtc(min, timeZone);
			const to = wallToUtc(max, timeZone);
			if (from) parts.push(gte(column, from));
			if (to) parts.push(lt(column, new Date(to.getTime() + 60_000)));
		}
	}
	return and(...parts);
}

/** Sıralama metni → ORDER BY. Sona `tieBreaker` (id) eklenir: eşit satırlar sayfalar arasında yer değiştirmez. */
export function sortSql(sort: string | undefined, columns: SqlColumns, tieBreaker: PgColumn): SQL[] {
	return [...parseSort(sort).map(({ field, dir }) => (dir === 'desc' ? desc : asc)(columnOf(columns, field))), asc(tieBreaker)];
}
