import { boolean, date, integer, PgDialect, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { getTableColumns, type SQL } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { defineFilters } from '#lib/components/ui/datatable/utils/filter.js';
import { escapeLike, filterSql, sortSql } from './filter-sql.js';

const t = pgTable('t', { id: uuid(), code: text(), name: text(), count: integer(), active: boolean(), day: date(), at: timestamp({ withTimezone: true }), kind: text() });
const { fields } = defineFilters({
	code: 'text',
	name: 'text',
	count: 'number',
	active: 'bool',
	day: 'date',
	at: 'datetime',
	kind: { type: 'select', options: ['a', 'b'] }
});
const toQuery = (sql: SQL | undefined) => (sql ? new PgDialect().sqlToQuery(sql) : undefined);
const where = (values: Record<string, string>) => toQuery(filterSql(fields, values, getTableColumns(t), { codes: ['code'], timeZone: 'Europe/Istanbul' }));

describe('filterSql', () => {
	it('filtre yoksa koşul yok', () => expect(where({ name: '', count__min: '' })).toBeUndefined());

	it('metin: değer parametre olur, LIKE karakterleri kaçırılır', () => {
		expect(where({ name: "50%_\\ ' or 1=1" })).toMatchObject({ sql: '"t"."name" ilike $1', params: ["%50\\%\\_\\\\ ' or 1=1%"] });
		expect(escapeLike('a%b_c\\d')).toBe('a\\%b\\_c\\\\d');
	});

	it('teknik kod Türkçe harf kuralı olmadan aranır', () =>
		expect(where({ code: 'title' })).toMatchObject({ sql: '"t"."code" collate "C" ilike $1', params: ['%title%'] }));

	it('sayı, tarih, seçim ve evet-hayır', () => {
		expect(where({ count__min: '1,5', count__max: '3', active: 'false', kind: 'a', day__min: '2027-01-01', day__max: '2027-01-31' })).toMatchObject({
			sql: '("t"."count" >= $1 and "t"."count" <= $2 and "t"."active" = $3 and "t"."day" >= $4 and "t"."day" <= $5 and "t"."kind" = $6)',
			params: [1.5, 3, false, '2027-01-01', '2027-01-31', 'a']
		});
	});

	it('tarih-saat uygulama saat diliminde; bitiş dakikası dahil', () => {
		expect(where({ at__min: '2027-01-01T00:00', at__max: '2027-01-01T23:59' })).toMatchObject({
			sql: '("t"."at" >= $1 and "t"."at" < $2)',
			params: ['2026-12-31T21:00:00.000Z', '2027-01-01T21:00:00.000Z']
		});
	});

	it('eşlemede olmayan alan hata verir', () => expect(() => filterSql(fields, { name: 'x' }, { code: t.code })).toThrow('SQL kolonu tanımlı değil'));
});

describe('sortSql', () => {
	const order = (sort: string) => sortSql(sort, { name: t.name, code: t.code }, t.id).map((part) => toQuery(part)?.sql);
	it('sırayı ve yönü korur, sona id ekler', () => expect(order('-name,code')).toEqual(['"t"."name" desc', '"t"."code" asc', '"t"."id" asc']));
	it('bilinmeyen alan (toString dahil) hata verir', () => {
		expect(() => order('password')).toThrow();
		expect(() => order('toString')).toThrow();
	});
});
