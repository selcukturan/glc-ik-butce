# Değişiklikler: GLC İK Bütçe

Uygulamanın kendi notları. Altyapının notları: [CHANGELOG.tr.md](CHANGELOG.tr.md).

## [Yayınlanmamış]

### Eklendi

- **Hesap motoru:** 16 aylık bordro, SGK tavan devri, gelir ve damga vergisi, netten brüte, dağıtım ve birim maliyet, teşvikler, sonraki 4 yıl için enflasyon. 36 test senaryosu kuruşu kuruşuna tutar.
- **Bütün giriş ekranları:** tanımlar, kodlar, yasal tutarlar, personel ve kadro, bütçe dışı kişiler, ücret kuralları, enflasyon, yinelenen ve ek ödemeler, fazla mesai, prim, yemek ve sigortalar. Her birinde şablon, yükleme ve dışa aktarma.
- **Bordro icmali:** şablonla ya da şirketin kendi dosyasıyla; ayın bordrosu yeniden hesaplanıp farklar gösterilir.
- **Dağılım önizlemesi** ve son yüklemeyi geri alma.
- Uygulamaya özel ana sayfa metinleri, logo, favicon ve paylaşım görselleri.
- **Dönem, senaryo, versiyon** ve iki adımlı onay; geri gönderme gerekçesiyle.
- **Raporlar:** aylık özet, 5 yıllık plan, kişi bazlı, versiyon karşılaştırma ve aktarım dosyası.
- **Veri kapsamı:** kullanıcı yalnızca verilen şirket ve maliyet merkezlerini görür; kimse kendi kapsamını değiştiremez. Onay adımları bütün verileri gören kullanıcı ister.
- **Değişiklik ve indirme kaydı**; saklama süresi dolan versiyonların kişilerden arındırılması.
- **Başlangıç setleri**, 2026 ve 2027 yasal tutar paketleri, uydurma örnek veri.
- **Türkçe ve İngilizce** arayüz.
- **Güvenli kurulum:** canlıda hazır hesap gelmez, uygulama veritabanına kısıtlı kullanıcıyla bağlanır. `npm run slc:production:docker` canlının yerel provasını kurar.

### Bilinen eksikler

- İki adımlı giriş yoktur.
- Gerçekleşen bordroyla karşılaştırma 1.1 sürümünde eklenecek.
