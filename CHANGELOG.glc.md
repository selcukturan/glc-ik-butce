# Değişiklikler: GLC İK Bütçe

Uygulamanın kendi notları. Altyapının notları: [CHANGELOG.tr.md](CHANGELOG.tr.md).

## [Yayınlanmamış]

### Eklendi

- **Şirketler ekranı** (Bütçe → Tanımlar): listeleme, sıralama, filtre, ekleme ve düzenleme. Şirket silinmez, pasif yapılır.
- **Değişiklik kaydı:** kim, neyi, ne zaman değiştirdi (`audit_log`); değişiklikle aynı transaction içinde yazılır.
- **Yetki:** bütçe ekranları yalnızca yönetici rollerine açık gelir; "Herkes" ve demo kullanıcı erişemez.
- PostgreSQL yardımcıları (`src/lib/glc/server/`): filtre ve sıralama, hata çevirisi, değişiklik kaydı.
