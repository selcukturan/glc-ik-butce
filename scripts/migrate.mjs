// drizzle/ altındaki geçiş dosyalarını uygular. Yerelde `npm run db:migrate`, canlıda uygulama konteyneri açılırken (Dockerfile.app) çalışır.
// Bağlantı bilgisi PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD ortam değişkenlerinden okunur (pg'nin kendi adları).
// PGOWNER verilirse (canlı) geçişleri o kullanıcı çalıştırır; PGUSER, yalnızca okuyan ve yazan kullanıcı olarak açılır.
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

const { PGOWNER, PGUSER, PGPASSWORD } = process.env;
const client = new pg.Client({ user: PGOWNER || PGUSER });
await client.connect();
try {
	await client.query('select pg_advisory_lock(727501)'); // iki dağıtım aynı anda geçiş çalıştırmasın
	await migrate(drizzle(client), { migrationsFolder: 'drizzle' });
	if (PGOWNER && PGOWNER !== PGUSER) await grantAppUser();
	console.log('PostgreSQL geçişleri uygulandı');
} finally {
	await client.end();
}

/** Tablo oluşturamaz, değiştiremez, silemez. Her açılışta çalışır: yeni tablolar ve değişen şifre de geçerli olur. */
async function grantAppUser() {
	const user = client.escapeIdentifier(PGUSER);
	const { rowCount } = await client.query('select 1 from pg_roles where rolname = $1', [PGUSER]);
	await client.query(`${rowCount ? 'alter' : 'create'} role ${user} login password ${client.escapeLiteral(PGPASSWORD)}`);
	await client.query(`grant usage on schema public to ${user}`);
	await client.query(`grant select, insert, update, delete on all tables in schema public to ${user}`);
	await client.query(`grant usage, select on all sequences in schema public to ${user}`);
}
