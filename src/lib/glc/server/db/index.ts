import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { PGDATABASE, PGHOST, PGPASSWORD, PGPORT, PGUSER } from '$app/env/private';
import * as schema from './schema.js';

// Bağlantı havuzu sunucu sürecinde bir kez kurulur; ilk sorguda bağlanır. Geliştirmede Vite bu dosyayı yeniden
// yüklediğinde yeni havuz açılmasın diye globalThis'te tutulur.
const store = globalThis as typeof globalThis & { __glcPool?: pg.Pool };

function createPool() {
	const pool = new pg.Pool({
		host: PGHOST,
		port: PGPORT,
		database: PGDATABASE,
		user: PGUSER,
		password: PGPASSWORD,
		max: 10,
		connectionTimeoutMillis: 5_000,
		application_name: 'glc'
	});
	// Boştaki bağlantı koparsa (veritabanı yeniden başladı) dinleyici yoksa süreç kapanır
	pool.on('error', (err) => console.error('[pg] Boştaki bağlantı koptu:', err.message));
	// adapter-node: HTTP istekleri bittikten sonra
	process.once('sveltekit:shutdown', () => pool.end());
	return pool;
}

export const pool = (store.__glcPool ??= createPool());
export const db = drizzle({ client: pool, schema });
