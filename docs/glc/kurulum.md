# Kurulum ve teknik kararlar

GLC İK Bütçe'yi kendi bilgisayarında çalıştırmak, geliştirmek ve canlıya almak isteyenler için. Hızlı başlangıç: [README](../../README.tr.md).

## Yapı

Uygulama, herkese açık [sveltekitpocketbase.slc.tr](https://github.com/selcukturan/sveltekitpocketbase.slc.tr) altyapısının üzerine kuruludur.

- **PocketBase** yalnızca sistem yönetimi içindir: kullanıcı, yetki, menü, ayar.
- **PostgreSQL** bütün bütçe verisini tutar; erişim Drizzle iledir.
- Bütçe kodu yeni dosyalardadır: `src/lib/glc/`, `src/routes/(app)/app/butce/`, `drizzle/`, `scripts/`.
- Toplu girdi ve çıktı ilk aşamada XLSX'tir. Ek paket gerekmez; altyapıda okuyucu ve yazıcı vardır (`src/lib/utils/xlsx-read.ts`, `xlsx-write.ts`).

## Geliştirme ortamı

Gereksinimler: Node.js 24+, Docker (Compose v2), Git.

```bash
git clone https://github.com/selcukturan/glc-ik-butce.git
cd glc-ik-butce
npm ci
npm run pb
npm run pg
npm run db:migrate
npm run dev
```

| Servis     | Geliştirme            | Canlı                         |
| ---------- | --------------------- | ----------------------------- |
| Uygulama   | http://localhost:5756 | `127.0.0.1:5756`              |
| PocketBase | http://localhost:8299 | `127.0.0.1:8298`              |
| PostgreSQL | `127.0.0.1:5457`      | dışarıya kapalı, yalnız iç ağ |

Ayarlar `.env.development` ve `.env.production` dosyalarındadır. Geliştirme PostgreSQL'inin şifresi depoda yazılıdır ve port yalnızca `127.0.0.1`'e açıktır. Geliştirme PocketBase'i ise tüm ağ arayüzlerini dinler ve hazır hesaplarının parolası herkese açıktır; güvenmediğiniz bir ağda çalıştırmayın.

### Bütçe ekranlarına erişim

Bütçe ekranları yalnızca yönetici rollerine açıktır; hazır demo hesabı bilerek erişemez. İlk yöneticiyi PocketBase panelinden (<http://localhost:8299/_/>) ekleyin: `sys_users` koleksiyonunda yeni kullanıcı, `role` alanında Admin rolü, `verified` açık. Diğer rollere yetki uygulamadaki Ayarlar → Yetkiler → İzinler ekranından verilir.

### Veritabanı şemasını değiştirmek

1. `src/lib/glc/server/db/schema.ts` dosyasını düzenleyin.
2. `npm run db:generate -- --name=degisiklik` ile geçiş dosyasını üretin ve okuyun.
3. `npm run db:migrate` ile uygulayın.

`drizzle/` dosyaları depoya girer. Uygulanmış bir geçiş dosyası sonradan değiştirilmez; yenisi eklenir.

## PostgreSQL ve Türkçe

Hazır `postgres:18.7` imajı kullanılır; Türkçe kurallar ilk kurulumda ICU ile verilir: `--locale-provider=icu --icu-locale=tr-TR`.

- **Türkçe kural teknik kodları da etkiler.** `lower('TITLE_ID')` sonucu `tıtle_ıd` olur, `'TITLE' ILIKE 'title'` yanlış döner. Teknik kodlarda `lower`, `upper`, `ILIKE` kullanılmaz; gerekirse `lower(kod COLLATE "C")` yazılır.
- **Dil ayarı yalnızca ilk kurulumda uygulanır.** Değiştirmek için yedek alınıp yeniden kurulur.
- **Veri klasörü** 18'den itibaren `/var/lib/postgresql`'dir (`/data` yok).
- **Sürüm sabittir.** 18'den 19'a yalnızca imaj adını değiştirerek geçilemez; yedekten yüklenir.
- Ay adları veritabanından değil arayüzden gelir (`to_char(..., 'TMMonth')` İngilizce döner).

## Bağlantı

`src/lib/glc/server/db/index.ts` sunucuda bir bağlantı havuzu kurar; bağlantı ilk sorguda açılır, `sveltekit:shutdown` olayında kapanır. `hooks.server.ts` değişmez. Canlıda geçişler uygulama konteyneri açılırken uygulanır; başarısızsa uygulama başlamaz.

Remote fonksiyon kalıbı:

```ts
export const getList = query(TABLE.listParamsSchema, async (params) => {
	await requirePermission('butce.tanim.sirket', 'list'); // yetki PocketBase'den
	return db.select().from(companies).orderBy(asc(companies.name)); // veri PostgreSQL'den
});
```

PocketBase koleksiyon kuralları veriyi ikinci kez korur, PostgreSQL'de bu yoktur. Bu yüzden her remote fonksiyon `requirePermission` ile başlar; `permission.test.ts` bunu denetler.

## Veri kuralları

- Tutarlar kuruş olarak `bigint({ mode: 'number' })`, oranlar tam sayıdır.
- `sum(bigint)` PostgreSQL'den metin döner; `.mapWith(Number)` gerekir.
- Kullanıcı bağlantısı PocketBase kaydının `id` metnidir (`created_by`). İki veritabanı arasında yabancı anahtar yoktur.
- Drizzle 1.0'a geçiş kolay kalsın diye `relations()` ve `drizzle-valibot` kullanılmaz.

## Canlıya alma

`docker-compose-production.yml` uygulama, PocketBase ve PostgreSQL'i kurar. `.env.production` içindeki `ORIGIN` kendi adresiniz olmalıdır.

```bash
POSTGRES_PASSWORD=... docker compose -f docker-compose-production.yml up -d --build
```

Coolify'da Docker Compose kaynağı olarak bu dosya seçilir ve `POSTGRES_PASSWORD` değişkeni girilir.

### Gerçek veriden önce

Bu maddeler henüz tamamlanmadı; gerçek ücret verisi girilmeden önce kapatılmalıdır.

- [ ] **Hazır hesaplar:** parolaları herkese açık demo kullanıcı ve PocketBase süper kullanıcısı silinir ya da parolaları değiştirilir ([ayrıntı](../tr/d05_deployment.md#hazır-hesaplar-ilk-iş)).
- [ ] **"Herkes" rolü** çoğu kaynakta her işleme izinli gelir; daraltılır.
- [ ] **Giriş sayfası** demo hesabını hazır doldurur; kaldırılır.
- [ ] **Veritabanı kullanıcısı:** uygulama veritabanı sahibi olarak bağlanır; yalnızca okuma ve yazma yetkili ikinci bir kullanıcıya geçilir.
- [ ] **Yedek:** PocketBase kendi panelinden, PostgreSQL her gece `pg_dump -Fc` ile yedeklenir; yedekler şifrelenip sunucu dışına kopyalanır ve geri yükleme denenir.

Gerçek personel verisi hiçbir zaman depoya, teste, ekran görüntüsüne ya da yapay zekâ aracına girmez.
