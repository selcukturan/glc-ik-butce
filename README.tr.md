[🇬🇧 English](README.md)

# GLC İK Bütçe

İnsan kaynakları departmanının personel bütçesini hazırlaması için açık kaynak web uygulaması. Bordroyu kendisi hesaplar, dışarıdan bir sisteme bağlanmaz. Alan adı: [ikbutce.net](https://ikbutce.net).

> [!NOTE]
> 1.0 öncesi deneme sürümüdür. Sonuçları kullanmadan önce kendi bordronuzla ve mali müşavirinizle karşılaştırın.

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

İlk kullanıcıları açmak ve örnek bütçeyi yüklemek: [kurulum](docs/glc/kurulum.md#ilk-kullanıcılar). Ekranların kullanımı: [kullanım kılavuzu](docs/glc/kullanim.md).

Portlar ve geliştirme ayarları `.env.development` dosyasındadır. Şema değişince: `npm run db:generate -- --name=degisiklik`, ardından `npm run db:migrate`.

> [!WARNING]
> Geliştirme kurulumu, **parolaları herkese açık** iki hazır hesap oluşturur (demo kullanıcı ve PocketBase süper kullanıcı); yalnızca kendi bilgisayarınızda kullanın. Canlı kurulumda bu hesaplar kapalıdır: [Canlıya alma](docs/glc/kurulum.md#canlıya-alma). Depoya gerçek personel verisi eklemeyin.

## Altyapı ve belgeler

Uygulama [sveltekitpocketbase.slc.tr](https://github.com/selcukturan/sveltekitpocketbase.slc.tr) altyapısının üzerine kuruludur. [docs/](docs/tr/README.md) ve [CHANGELOG.tr.md](CHANGELOG.tr.md) altyapıyı anlatır; oradaki portlar ve adresler altyapınındır.

## Lisans

[MIT](LICENSE)
