# Kullanım kılavuzu

Bütçeyi hazırlayan, onaylayan ve raporlayan kişiler için. Kurulum: [kurulum.md](kurulum.md).

## Kim ne yapar

| Rol               | Yaptığı                                                                  | Görmediği                                    |
| ----------------- | ------------------------------------------------------------------------ | -------------------------------------------- |
| Yönetici (Admin)  | Kullanıcı açar, rol ve veri kapsamı verir; tanımları ve kodları düzenler | Ücretler, kişiler, raporlar                  |
| Bütçe hazırlayan  | Dönemi açar, bütün girdileri girer, hesaplar, onaya gönderir             | -                                            |
| Yayın onaylayan   | Versiyonları karşılaştırır; yayına alır ya da gerekçesiyle geri gönderir | Girdi ekranları, kişi bazlı rapor            |
| Rapor kullanıcısı | Yayımlanmış bütçenin raporunu ve aktarım dosyasını alır                  | Kişi adları ve ücretler, yayımlanmamış bütçe |

Rol, hangi ekranların açılacağını belirler. Hangi şirketin verisinin görüleceğini **Yönetim → Veri kapsamı** belirler; kapsam verilmeyen kullanıcı hiçbir bütçe verisi görmez. Onaya göndermek, yayına almak ve geri göndermek için kapsam **Bütün veriler** olmalıdır; hesaplamak için herhangi bir kapsam yeter. Kimse kendi kapsamını değiştiremez, bu yüzden en az iki kullanıcı gerekir. Ayrıntısı: [yetkiler.md](yetkiler.md).

## Örnek bütçeyle denemek

Hiç şirket ve dönem yokken **Yönetim → Bütçe dönemi** ekranında **Örnek veriyle dene** düğmesi görünür. İki uydurma şirket, 60 kişi ve bütün girdiler yüklenir. Ardından **Bütçe hesaplama → Hesaplama** ekranında **Hesapla** düğmesine basın ve raporlara bakın.

Gerçek bütçeye geçerken örnek versiyon Bütçe dönemi ekranından, örnek şirketler Tanımlar altından silinir. Yayına alınmış versiyon silinemez; örneği yayına almayacaksanız denemeyi ayrı bir kurulumda yapın.

## Bütçe hazırlama sırası

1. **Başlangıç seti** (Bütçe dönemi ekranı, yalnızca ödeme türü tanımlı değilken): genel şirket ya da üretim şirketi için hazır ödeme türleri, görev tipleri, örnek kodlar ve açıklanmış yasal tutarlar.
2. **Tanımlar:** şirket, organizasyon, maliyet merkezi, görev ve diğerleri.
3. **Muhasebe ve bütçe kodları:** her ödeme türü ve işveren payı bir muhasebe ve bir bütçe koduna bağlanır.
4. **Bütçe dönemi:** son bordro ayı, ilk ve son hesaplama ayı. 2028 bütçesi için örnek: son bordro 08.2027, hesaplama 09.2027 ile 12.2028 arası.
5. **Kişiler:** Bordro icmali ya da personel listesi yüklenir. İcmal kişi bilgilerini de taşıdığı için ayrıca liste gerekmez.
6. **Parametreler:** zam oranları, sonraki 4 yılın enflasyonu, yasal tutarlar.
7. **Ödemeler:** yinelenen, fazla mesai, prim, yemek ve sigortalar, ek ödemeler.
8. **Hesapla**, uyarıları inceleyin, **Onaya gönder**.
9. Onaylayan **Yönetim → Onay** ekranında yayına alır. Yayındaki versiyon değişmez; düzeltme için yeni versiyon açılır.

## Senaryo ve versiyon

Bir dönemde birden çok senaryo (Temel, İyimser gibi), senaryoda birden çok versiyon olur. Bütçe dönemi ekranında seçtiğiniz versiyon bütün ekranlarda geçerlidir ve her ekranın üstünde yazar. Yeni versiyon, başka bir versiyonun bütün girdileriyle açılabilir. Dönemin tarihleri yalnızca bütün versiyonları taslakken ve hiçbirinde kişi yokken değişir.

## Dosyayla çalışma

Her giriş ekranında üç düğme vardır:

- **Şablon:** boş dosya; açılır listeleri ve "Açıklama" sayfası hazırdır.
- **Yükle:** dosya önce denetlenir. Kaç satırın ekleneceği, değişeceği ve hataları gösterilir. Tek hata varsa hiçbir satır kaydedilmez.
- **Dışa aktar:** ekrandaki bütün satırlar. Dosyadaki **No** sütunu kaydın kimliğidir: düzeltip geri yüklerseniz aynı kayıtlar güncellenir.

Sayılar Excel'de sayı hücresi olmalıdır. Metin olarak yazılmışsa `1.234,56` ve `1,234.56` okunur; `50,000` gibi belirsiz tutar hata verir.

Ödeme ekranlarında **Yüklemeyi geri al**, son yüklemenin eklediği satırları siler; yüklemenin güncellediği eski satırlara dokunmaz.

### Bordro icmali

Şirketin kendi XLSX dosyası da yüklenebilir. İcmal kişileri, bütçe dışı kişileri ve ödemeleri de yazdığı için o ekranların yetkisi de gerekir: [yetkiler.md](yetkiler.md#birden-çok-izin-isteyen-işlemler). Tanınmayan sütunlar bir kez eşlenir ve hatırlanır. Uygulama o ayı yeniden hesaplayıp farkları kişi bazında gösterir. Net ücretlide "Temel ücretin brütü" boşsa net tutar brüte çevrilerek karşılaştırılır. Yinelenen ödemeler "kontrol bekliyor" olarak taşınır; onaylanmadan versiyon onaya gönderilemez.

O ay ödemesi olmayan kişi bütçe dışına alınır. Düzeltilmiş icmal yeniden yüklenince ya da icmal silinince bu kayıt da kalkar. Elle girilen ya da değiştirilen bütçe dışı kaydına icmal dokunmaz; ödemesi olduğu hâlde bu yüzden bütçe dışında kalanlar önizlemede listelenir.

## Ödeme girişi

- **Kapsam:** şirket, organizasyon, maliyet merkezi, sınıf, görev, görev tipi ya da tek sicil. Birden çoğu doluysa hepsine uyan kişiler alınır.
- **Hesaplama şekli:** kişi bazında ve birim maliyette yazılan tutar herkese aynen verilir, dağıtımda toplam tutar kişilere bölünür.
- **Zam:** tutarlar zamsız yazılır; zam ücret kurallarından eklenir.
- **Kime ne kadar yazılacak?** Kaydetmeden önce formun altındaki önizleme, tutarı alacak ve hariç kalacak kişileri gösterir.

## Raporlar ve aktarım

Aylık özet, 5 yıllık plan, kişi bazlı döküm ve versiyon karşılaştırma. Kişiye tıklayınca her tutarın hangi kuralla hesaplandığı görünür. **Aktarım dosyası** yalnızca yayımlanmış versiyonda açılır ve beş sayfa içerir: genel tutar, kişi sayısı, çalışma şekli, sözleşme türü, sonraki 4 yıl.

## Bilinmesi gerekenler

- Yeni yılın yasal tutarları açıklanınca **Yasal tutarlar** ekranına eklenir. Tutarı olmayan yılda son bilinen tutar kullanılır; "Tahmini artış" girilmişse o oranla artırılır ve uyarı verilir. Tutar, oran, SGK, vergi dilimi ve teşvik sayfaları bütün versiyonlarda ortaktır ve versiyon seçmeden açılır; "Kişi teşvikleri" ile "Tahmini artış" seçili taslağa yazılır.
- Asgari ücret yıl içinde değişirse vergi istisnası, her ayın kendi asgari ücreti üzerinden yıl başından biriktirilir. Bu yorumu mali müşavirinizle doğrulayın.
- Biriken vergi matrahı bilinmiyorsa tahmin edilir ve uyarı verilir. Bordro icmali yüklemek en doğru yoldur.
- Stajyerin SGK oranları boş gelir; kurum kendi oranlarını girmelidir.
- Saklama süresi (varsayılan 10 yıl) dolan versiyonlar Veri kapsamı ekranında listelenir. **Kişilerden arındır**, kişi verisini kalıcı siler; şirket raporu ve aktarım kalır.
- 1.0 öncesi sürümler deneme sürümüdür. Sonuçları kullanmadan önce kendi bordronuzla ve mali müşavirinizle karşılaştırın.
