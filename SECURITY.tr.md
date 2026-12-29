[🇬🇧 English](SECURITY.md)

# Güvenlik Politikası

## Desteklenen sürümler

Güvenlik düzeltmeleri yalnızca son sürüme gelir. Proje `0.x` aşamasında: bildirmeden önce en yeni sürüme güncelleyin.

| Sürüm           | Destek |
| --------------- | ------ |
| son `0.1.x`     | ✅     |
| eski / `-alpha` | ❌     |

## Güvenlik açığı bildirme

Güvenlik sorunları için lütfen **herkese açık issue açmayın**. Özel olarak bildirin:

1. Deponun **Security** sekmesi → **Report a vulnerability** ([doğrudan bağlantı](https://github.com/selcukturan/glc-ik-butce/security/advisories/new)).
2. Sorunu, etkilenen dosya ya da sayfayı ve yeniden üretme adımlarını yazın.

İlk yanıt bir hafta içinde gelir. Düzeltme yayınlandığında bildirim, isterseniz adınızla, güvenlik duyurusu (security advisory) olarak yayımlanır.

## Kapsam

- **Kapsamda:** bu depodaki kod: remote fonksiyonlar, yetki kontrolleri (ACL), PocketBase kuralları ve hook'ları, oturum yönetimi, Docker ve dağıtım dosyaları.
- **Altyapı:** [sveltekitpocketbase.slc.tr](https://github.com/selcukturan/sveltekitpocketbase.slc.tr) kaynaklı açıkları o depoya bildirin.
- **Kapsam dışı:** SvelteKit, PocketBase ya da diğer bağımlılıklardaki açıklar (o projelere bildirin) ve kendi sunucu kurulumunuzdaki zayıflıklar.
