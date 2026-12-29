# Kurulum ve teknik kararlar

GLC İK Bütçe'yi kendi bilgisayarında çalıştırmak, geliştirmek ve canlıya almak isteyenler için. Hızlı başlangıç: [README](../../README.tr.md). Ekranların kullanımı: [kullanim.md](kullanim.md).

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

### İlk kullanıcılar

Bütçe ekranları hazır demo hesabına bilerek kapalıdır ve kimse kendi veri kapsamını değiştiremez. Bu yüzden iki kullanıcı açılır:

1. PocketBase panelinde (<http://localhost:8299/_/>) `sys_users` koleksiyonuna yeni kullanıcı ekleyin: `role` alanında **Admin 1**, `verified` açık.
2. Uygulamaya bu kullanıcıyla girin, **Ayarlar → Kullanıcılar** ekranından **Bütçe hazırlayan** rolünde ikinci kullanıcıyı açın.
3. **Bütçe → Yönetim → Veri kapsamı** ekranında ikinci kullanıcıya **Bütün veriler** verin.
4. İkinci kullanıcıyla girin. **Bütçe dönemi** ekranındaki **Örnek veriyle dene**, uydurma bir bütçe kurar.

Arayüz geliştirmede İngilizce açılır; dil üst çubuktan, varsayılanı Ayarlar → Uygulama ekranından değişir.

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
export const getScreen = query(screen, async (key) => {
	await requirePermission(key, 'list'); // 🔒 yetki PocketBase'den
	return loadScreen(STORES[key]); // veri PostgreSQL'den, kullanıcının kapsamıyla süzülür
});
```

PocketBase koleksiyon kuralları veriyi ikinci kez korur, PostgreSQL'de bu yoktur. Bu yüzden her remote fonksiyon `requirePermission` ile başlar; `permission.test.ts` bunu denetler.

## Veri kuralları

- Tutarlar kuruş olarak `bigint({ mode: 'number' })`, oranlar tam sayıdır.
- `sum(bigint)` PostgreSQL'den metin döner; `.mapWith(Number)` gerekir.
- Kullanıcı bağlantısı PocketBase kaydının `id` metnidir (`created_by`). İki veritabanı arasında yabancı anahtar yoktur.
- Drizzle 1.0'a geçiş kolay kalsın diye `relations()` ve `drizzle-valibot` kullanılmaz.

## Kodun yapısı

| Klasör (`src/lib/glc/`) | İşi                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------ |
| `engine/`               | Hesap motoru. Veritabanını ve ekranı bilmez; 36 onaylı senaryoyla sınanır                  |
| `sheets/`               | Giriş ekranlarının kolon tanımı. Tablo, form, şablon, yükleme ve doğrulama bundan üretilir |
| `server/`               | Kayıt, veri kapsamı, hesaplama, onay, raporlar, saklama süresi                             |
| `remotes/`              | Ekranların uçları                                                                          |
| `starter/`              | Başlangıç setleri, yasal tutar paketleri (`legal/<yıl>.json`), uydurma örnek veri          |
| `i18n/`                 | İngilizce çeviri. Anahtar Türkçe metnin kendisidir; eksiği `i18n.test.ts` yakalar          |

Yeni kolon eklemek için `sheets/definitions.ts` içindeki tanım ve `schema.ts` yeterlidir. Yeni yılın yasal tutarları `starter/legal/` altına yeni dosya olarak eklenir.

Hesap sunucu sürecinde arka planda çalışır. 4.983 kişi, 16 ay ve sonraki 4 yıl (3,3 milyon satır) geliştirme bilgisayarında 30 saniye sürdü, uygulama en çok 394 MB bellek kullandı.

## Canlıya alma

`docker-compose-production.yml` uygulama, PocketBase ve PostgreSQL'i kurar. `.env.production` içindeki `ORIGIN` kendi adresiniz olmalıdır.

```bash
POSTGRES_PASSWORD=... docker compose -f docker-compose-production.yml up -d --build
```

Coolify'da Docker Compose kaynağı olarak bu dosya seçilir ve `POSTGRES_PASSWORD` değişkeni girilir.

`.env.production` içindeki `GLC_REMOVE_DEMO=1` ilk kurulumda parolaları herkese açık hazır hesapları kapatır, altyapının tanıtım menülerini gizler ve Ayarlar'ı yönetici rollerine bırakır. Uygulama veritabanına `PGUSER` (`glc_app`) ile bağlanır: okur ve yazar, tablo oluşturamaz ya da silemez. Tabloları açılışta `PGOWNER` kurar.

### İlk yönetici

Hazır hesap gelmez. PocketBase paneline girecek süper kullanıcı sunucuda açılır:

```bash
docker exec c_pocketbase_glc /pb/pocketbase superuser upsert eposta@kurum.com 'uzun-bir-parola'
```

Panel yalnızca `127.0.0.1:8298`'dedir; SSH tüneliyle girilir: `ssh -L 8298:127.0.0.1:8298 sunucu`, ardından <http://localhost:8298/_/>. Orada [ilk kullanıcılar](#ilk-kullanıcılar) açılır.

### Yerelde canlı provası

`npm run slc:production:docker` aynı imajları <http://localhost:5757> adresinde açar. Verisi ayrıdır ve hazır hesap gelmez; süper kullanıcı komutunda konteyner adı `c_pocketbase_glc_yerel`, panel portu `8297`'dir.

### Gerçek veriden önce

- [ ] **Yedek:** PocketBase kendi panelinden, PostgreSQL her gece `pg_dump` ile yedeklenir; yedekler şifrelenip sunucu dışına kopyalanır ve ayda bir geri yükleme denenir.

  ```bash
  docker exec c_postgres_glc_canli pg_dump -U glc -Fc glc > glc.dump
  docker exec -i c_postgres_glc_canli pg_restore -U glc -d glc --clean --if-exists < glc.dump
  ```

- [ ] **İstek sınırı:** PocketBase panelinde açılır ([ayrıntı](../tr/d05_deployment.md#rate-limiting-istek-sınırı)).
- [ ] **İki adımlı giriş** henüz yoktur; altyapının giriş sayfasına eklenmelidir. O zamana kadar uygulamanın önüne ek bir doğrulama katmanı koyun (örneğin Cloudflare Access).
- [ ] **Giriş sayfası** silinmiş demo hesabının bilgilerini hazır gösterir. Giriş yapılamaz ama kaldırılması altyapıda bekleyen bir iştir.
- [ ] **Saklama süresi** Veri kapsamı ekranında kurumun kuralına göre ayarlanır.

Gerçek personel verisi hiçbir zaman depoya, teste, ekran görüntüsüne ya da yapay zekâ aracına girmez.
