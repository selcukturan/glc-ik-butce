// drizzle/ altındaki geçiş dosyalarını uygular. Yerelde `npm run db:migrate`, canlıda uygulama konteyneri açılırken (Dockerfile.app) çalışır.
// Bağlantı bilgisi PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD ortam değişkenlerinden okunur (pg'nin kendi adları).
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

const client = new pg.Client();
await client.connect();
try {
	await client.query('select pg_advisory_lock(727501)'); // iki dağıtım aynı anda geçiş çalıştırmasın
	await migrate(drizzle(client), { migrationsFolder: 'drizzle' });
	console.log('PostgreSQL geçişleri uygulandı');
} finally {
	await client.end();
}
