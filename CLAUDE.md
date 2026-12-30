# GLC İK Bütçe

İnsan kaynakları personel bütçesi uygulaması. SvelteKit (remote functions) + Svelte 5; kullanıcı, yetki, menü ve ayarlar PocketBase'de, bütün bütçe verisi PostgreSQL'de (Drizzle). Depo herkese açıktır. Kurulum ve kararlar: [docs/glc/kurulum.md](docs/glc/kurulum.md). Kullanım: [docs/glc/kullanim.md](docs/glc/kullanim.md). Yetkiler: [docs/glc/yetkiler.md](docs/glc/yetkiler.md). Altyapının kuralları: [docs/tr/README.md](docs/tr/README.md).

## Kod nerede

- Bütçe kodu yalnızca kendi klasörlerinde: `src/lib/glc/`, `src/routes/(app)/app/butce/`, `drizzle/`, `scripts/`. Geri kalanı [altyapıdan](https://github.com/selcukturan/sveltekitpocketbase.slc.tr) gelir; gerekmedikçe değiştirilmez, yoksa altyapı güncellemesi çakışır.
- `CHANGELOG*.md` ve `docs/tr`, `docs/en` altyapınındır. Uygulamanın notları `CHANGELOG.glc.md` ve `docs/glc/` altına yazılır.

## Kurallar

- **Her remote fonksiyon `requirePermission` ile başlar.** PostgreSQL'de PocketBase'in koleksiyon kuralları gibi ikinci bir koruma yoktur; unutulan bir denetim veriyi açar.
- **Gerçek personel verisi kullanılmaz:** koda, teste, örnek dosyaya, ekran görüntüsüne ya da yapay zekâ aracına girmez. Örnek veri uydurmadır. Canlı şifre depoya yazılmaz.
- **Türkçe harf:** veritabanı ICU `tr-TR` kullanır; `lower('TITLE_ID')` sonucu `tıtle_ıd` olur. Teknik kodlarda `lower`, `upper`, `ILIKE` kullanılmaz; gerekirse `lower(kod COLLATE "C")`.
- **Tutarlar** kuruş olarak `bigint({ mode: 'number' })`, oranlar tam sayıdır. `sum(bigint)` metin döner: `.mapWith(Number)`.
- **Drizzle:** `relations()` ve `drizzle-valibot` kullanılmaz (1.0'a geçiş kolay kalsın). Birleştirme `leftJoin` / `innerJoin`, doğrulama altyapının `input.*` şemalarıyla yazılır.
- **Veritabanı bağlantısı** `src/lib/glc/server/db/index.ts` içindedir: `import { db }`. `hooks.server.ts` değiştirilmez.
- **Geçişler:** şema değişince `npm run db:generate -- --name=...`, sonra `npm run db:migrate`. Uygulanmış geçiş dosyası değiştirilmez, yenisi eklenir.
- **Paketler** sabit sürümle (`^` olmadan) eklenir.
- **Giriş ekranları** tek tanımdan üretilir: `sheets/definitions.ts` (kolonlar) ve `server/sheets/` (kayıt, denetim). Sayfa dosyası yalnızca `SheetScreen` çağırır. Kolon adları onaylı XLSX şablonlarınındır, değiştirilmez.
- **Veri kapsamı:** kişi, giriş ve rapor sorgusu `personFilter` / `entryFilter` / `centerFilter` ile süzülür. Girdi yazan her işlem `lockDraft` ile başlar.
- **Hesap motoru** (`engine/`) veritabanı ve ekran içe aktarmaz. Kural değişirse önce senaryo testi yazılır.
- **Çeviri:** bütçe ekranlarında `g('Türkçe metin')`; İngilizcesi `src/lib/glc/i18n/en.ts` dosyasına yazılır, eksiği test yakalar. Menü adları altyapının `tr.ts` ve `en.ts` dosyalarındadır.

## Komutlar

```bash
npm run pb           # PocketBase, 8299
npm run pg           # PostgreSQL, 5457
npm run db:migrate
npm run dev          # http://localhost:5756
npm run check && npm run lint && npm run build
npm run test:unit
npm run test:e2e
```
