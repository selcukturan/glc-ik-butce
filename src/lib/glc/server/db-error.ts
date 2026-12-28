import { error, invalid } from '@sveltejs/kit';

// PostgreSQL hataları. Drizzle hatayı sarar: asıl kod ve kısıt adı err.cause içindedir. Drizzle'ın mesajı sorgu
// parametrelerini, PostgreSQL'in ayrıntısı kayıttaki değerleri içerir: ikisi de ne günlüğe ne istemciye yazılır.
type PgError = { code: string; constraint?: string; table?: string };

const UNIQUE_VIOLATION = '23505';

function pgErrorOf(err: unknown): PgError | undefined {
	for (let e = err; e instanceof Error; e = e.cause) {
		const { code } = e as Error & { code?: unknown };
		if (typeof code === 'string') return e as Error & PgError;
	}
	return undefined;
}

/** Sorgu ve komutlarda: hatayı günlüğe (değerler olmadan) yazar, kullanıcıya genel mesaj verir. */
export function throwDbError(err: unknown): never {
	const pg = pgErrorOf(err);
	console.error('PostgreSQL Hatası:', pg ? { code: pg.code, constraint: pg.constraint, table: pg.table } : err instanceof Error ? err.name : typeof err);
	error(500, 'error_db_operation', { type: 'general', errorId: '' });
}

/**
 * Form kaydında: tekil kısıt hatası ilgili alanın altında "Bu değer zaten kullanılıyor" olur, diğerleri throwDbError.
 * @param constraints kısıt adı → form alanı (ör. { companies_code_unique: 'code' })
 */
export function throwDbFormError(err: unknown, constraints: Record<string, string>): never {
	const pg = pgErrorOf(err);
	const field = pg?.code === UNIQUE_VIOLATION && pg.constraint ? constraints[pg.constraint] : undefined;
	if (field) invalid({ message: 'err_not_unique', path: [field] });
	throwDbError(err);
}

/** Kayıt yok (silinmiş ya da kapsam dışı) */
export function throwNotFound(): never {
	error(404, 'error_not_found', { type: 'general', errorId: '' });
}
