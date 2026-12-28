import { isHttpError, isValidationError } from '@sveltejs/kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { changedFields } from './audit-diff.js';
import { throwDbError, throwDbFormError } from './db-error.js';

const caught = (fn: () => never) => {
	try {
		fn();
	} catch (err) {
		return err;
	}
};
// Drizzle'ın sardığı hata: mesajda sorgu parametreleri, ayrıntıda kayıttaki değerler var
const wrapped = (code: string, constraint?: string) =>
	new Error('Failed query: insert … params: GIZLI', {
		cause: Object.assign(new Error('pg GIZLI'), { code, constraint, table: 'companies', detail: 'Key (name)=(GIZLI)' })
	});

describe('PostgreSQL hataları', () => {
	const log = vi.spyOn(console, 'error');
	beforeEach(() => void log.mockImplementation(() => {}));
	afterEach(() => log.mockReset());

	it('tekil kısıt ilgili form alanına yazılır', () => {
		const err = caught(() => throwDbFormError(wrapped('23505', 'companies_code_unique'), { companies_code_unique: 'code' }));
		expect(isValidationError(err) && err.issues).toEqual([{ message: 'err_not_unique', path: ['code'] }]);
	});

	it('eşlenmemiş kısıt ve diğer hatalar genel mesajdır; değerler sızmaz', () => {
		for (const err of [
			caught(() => throwDbFormError(wrapped('23505', 'baska'), {})),
			caught(() => throwDbError(wrapped('08006'))),
			caught(() => throwDbError('metin'))
		]) {
			expect(isHttpError(err, 500) && err.body.message).toBe('error_db_operation');
		}
		expect(log).toHaveBeenCalled();
		expect(JSON.stringify(log.mock.calls)).not.toContain('GIZLI');
	});
});

describe('changedFields', () => {
	it('yalnızca değişen alanlar; fark yoksa undefined', () => {
		const createdAt = new Date(0);
		expect(changedFields({ id: '1', name: 'Cam', active: true, createdAt }, { id: '1', name: 'Çam', active: true, createdAt: new Date(0) })).toEqual({
			before: { name: 'Cam' },
			after: { name: 'Çam' }
		});
		expect(changedFields({ a: null }, { a: null })).toBeUndefined();
	});
});
