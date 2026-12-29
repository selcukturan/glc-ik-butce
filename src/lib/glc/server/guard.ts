import { throwUserError, UserError } from './context.js';
import { throwDbError } from './db-error.js';

/** Sunucu işinin hataları: kullanıcıya gösterilecek olan 400, bilinen kısıtlar anlaşılır ileti, diğerleri genel hata */
export async function guard<T>(work: () => Promise<T>): Promise<T> {
	try {
		return await work();
	} catch (err) {
		throwUserError(err);
		for (let e = err; e instanceof Error; e = e.cause) {
			const { code } = e as Error & { code?: string };
			if (code === '23503') throwUserError(new UserError('Bu kayıt başka kayıtlarda kullanılıyor, silinemez.'));
			if (code === '23505') throwUserError(new UserError('Bu kayıt zaten var.'));
		}
		throwDbError(err);
	}
}
