[🇬🇧 English](README.md)

# GLC İK Bütçe

İnsan kaynakları departmanının personel bütçesini hazırlaması için açık kaynak web uygulaması. Bordroyu kendisi hesaplar, dışarıdan bir sisteme bağlanmaz. Alan adı: [ikbutce.tr](https://ikbutce.tr).

> [!NOTE]
> Geliştirme aşamasındadır; bütçe ekranları ve hesap motoru henüz yazılmadı.

## Yapı

| Katman                       | Teknoloji                               |
| ---------------------------- | --------------------------------------- |
| Arayüz ve sunucu             | SvelteKit (remote functions), Svelte 5  |
| Kullanıcı, yetki, menü, ayar | PocketBase                              |
| Bütçe verisi                 | PostgreSQL 18 (ICU Türkçe), Drizzle ORM |

Bütçe kodu `src/lib/glc/`, veritabanı geçişleri `drizzle/` altındadır.

## Hızlı başlangıç

Gereksinimler: Node.js 24+, Docker (Compose v2), Git.

```bash
git clone https://github.com/selcukturan/glc-ik-butce.git
cd glc-ik-butce
npm ci
npm run pb           # PocketBase (Docker): http://localhost:8299
npm run pg           # PostgreSQL (Docker): 127.0.0.1:5457
npm run db:migrate   # PostgreSQL tablolarını kurar
npm run dev          # uygulama: http://localhost:5756
```

Portlar ve geliştirme ayarları `.env.development` dosyasındadır. Şema değişince: `npm run db:generate -- --name=degisiklik`, ardından `npm run db:migrate`.

> [!WARNING]
> Kurulum, **parolaları herkese açık** iki hazır hesap oluşturur (demo kullanıcı ve PocketBase süper kullanıcı). Bunları yalnızca kendi bilgisayarınızda kullanın; sunucuda ilk iş silin ya da parolalarını değiştirin: [Hazır hesaplar](docs/tr/d05_deployment.md#hazır-hesaplar-ilk-iş). Depoya gerçek personel verisi eklemeyin.

## Altyapı ve belgeler

Uygulama [sveltekitpocketbase.slc.tr](https://github.com/selcukturan/sveltekitpocketbase.slc.tr) altyapısının üzerine kuruludur. [docs/](docs/tr/README.md) ve [CHANGELOG.tr.md](CHANGELOG.tr.md) altyapıyı anlatır; oradaki portlar ve adresler altyapınındır.

## Lisans

[MIT](LICENSE)
