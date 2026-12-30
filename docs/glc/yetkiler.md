# Yetkiler

Kullanıcılara yetki veren yönetici ve uygulamayı geliştirenler için. Ekranların kullanımı: [kullanim.md](kullanim.md).

## İki ayrı soru

| Soru                           | Nerede verilir             | Verilmezse                                    |
| ------------------------------ | -------------------------- | --------------------------------------------- |
| Hangi ekranda ne yapabilir?    | **Ayarlar → Yetkiler**     | Ekran menüde görünmez, sunucu isteği reddeder |
| Hangi şirketin verisini görür? | **Yönetim → Veri kapsamı** | Ekran açılır ama bütçe verisi görünmez        |

Bütçeyle çalışan kullanıcıya ikisi de gerekir. En üst roller de veri kapsamı verilmeden kişi, ödeme ve rapor göremez.

## Hazır roller

Kurulumla gelen yetkilerdir; **Ayarlar → Yetkiler** ekranından değiştirilebilir. "Tam", o ekrandaki bütün işlemler demektir.

| Ekran                                                                   | Yönetici | Bütçe hazırlayan | Yayın onaylayan            | Rapor kullanıcısı        |
| ----------------------------------------------------------------------- | -------- | ---------------- | -------------------------- | ------------------------ |
| Bütçe dönemi                                                            | -        | Tam              | Listeleme                  | -                        |
| Muhasebe ve bütçe kodları                                               | Tam      | Tam              | -                          | -                        |
| Onay                                                                    | -        | Listeleme        | Yayına alma, geri gönderme | -                        |
| Veri kapsamı                                                            | Tam      | -                | -                          | -                        |
| Personel, bordro icmali, bütçe dışı kişiler                             | -        | Tam              | -                          | -                        |
| Ücret kuralları, enflasyon oranları                                     | -        | Tam              | -                          | -                        |
| Yasal tutarlar                                                          | Tam      | Tam              | -                          | -                        |
| Ödeme ekranları (yinelenen, fazla mesai, prim, yemek ve sigortalar, ek) | -        | Tam              | -                          | -                        |
| Hesaplama                                                               | -        | Tam              | -                          | -                        |
| Raporlar ve aktarım                                                     | -        | Tam              | Kişi bazlı rapor dışında   | Kişi bazlı rapor dışında |
| Tanımlar                                                                | Tam      | Tam              | -                          | -                        |

- Yönetici, "Admin" ve "Super Admin" rolleridir. "System" ve "Developer" bütün ekranlara izinlidir.
- Diğer hazır roller ve demo kullanıcı bütçe ekranlarını göremez.
- Birden çok rolü olan kullanıcı, rollerinin izinlerinin toplamını alır. Kullanıcıya özel verilen izin ya da yasak, rolünkinden önce gelir.

## İşlemlerin anlamı

Bütün işlemler için önce ekranın **erişim** izni gerekir.

| İşlem        | Giriş ekranları ve tanımlar             | Başka anlam taşıdığı yer                                                    |
| ------------ | --------------------------------------- | --------------------------------------------------------------------------- |
| Listeleme    | Satırları ve ayrıntılarını görmek       | Bütçe dönemi: çalışılacak versiyonu seçmek                                  |
| Görüntüleme  | Ayrıca denetlenmez, listeleme yeter     | Raporlar: kişi adları ve ücretleriyle **kişi bazlı rapor**                  |
| Ekleme       | Yeni satır, yükleme önizlemesi          | Hesaplama: hesabı başlatmak, fazla mesai sınırını uygulamak                 |
| Güncelleme   | Satırı değiştirmek, bekleyeni onaylamak | Hesaplama: **onaya göndermek**. Onay: yayına almak, geri göndermek          |
| Silme        | Satır silmek, son yüklemeyi geri almak  | Bordro icmali: icmali, ondan gelen ödemeleri ve bütçe dışı kayıtları silmek |
| Dışa aktarma | Ekrandaki satırları indirmek            | Raporlar: rapor ve aktarım dosyası                                          |

## Birden çok izin isteyen işlemler

| İşlem                      | Gereken izinler                                                                                                             |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Dosyadan yükleme           | O ekranda ekleme ve güncelleme                                                                                              |
| Bordro icmali yükleme      | Bordro icmali, Bütçe dışı kişiler, Yinelenen ödemeler, Yemek ve sigortalar: ekleme. Personel ve kadro: ekleme ve güncelleme |
| Hazır yasal tutarlar       | Yasal tutarlar: ekleme ve güncelleme                                                                                        |
| Başlangıç seti             | Setin yazdığı bütün tanım ve kod ekranları ile Yasal tutarlar: ekleme ve güncelleme                                         |
| Örnek veri                 | Başlangıç setininkiler, Bütçe dönemi: ekleme, bütün giriş ekranları: ekleme ve güncelleme                                   |
| Kişi bazlı raporu indirme  | Raporlar: görüntüleme ve dışa aktarma                                                                                       |
| Yayımlanmamış raporu görme | Raporlar: listeleme ve ayrıca Hesaplama ya da Onay: listeleme                                                               |

İzinlerden biri eksikse yükleme düğmesi görünmez ya da işlem reddedilir; hiçbir satır kaydedilmez.

## Veri kapsamı

Kapsam üç biçimde verilir: **Bütün veriler**, seçilen şirketler ya da seçilen maliyet merkezleri.

- **Kişiler:** şirketi ya da maliyet merkezlerinden biri kapsamda olanlar. Maliyeti bölünen kişi, merkezlerinden yalnızca biri kapsamda olsa da görünür; SGK matrahı bölünmeden, bütün olarak gösterilir.
- **Ödemeler:** kapsamdaki kişiye, şirkete ya da maliyet merkezine yazılanlar. Bütün kuruma yazılan ödemeyi yalnızca "Bütün veriler" kapsamı görür.
- **Raporlar:** yalnızca kapsamdaki maliyet merkezlerinin tutarları.
- **Kapsamla süzülmeyenler:** tanımlar, kodlar, yasal tutarlar, ücret kuralları, enflasyon oranları ve iş günü takvimi. Bunları ekranın yetkisi olan herkes görür.

"Bütün veriler" kapsamı isteyen işlemler: onaya göndermek, yayına almak, geri göndermek, versiyon silmek, örnek veri yüklemek ve süresi dolan versiyonları kişilerden arındırmak. Hesaplamak için herhangi bir kapsam yeter.

## Değişmez kurallar

- Kimse kendi veri kapsamını değiştiremez; bu yüzden en az iki kullanıcı gerekir.
- Onaya gönderen kişi aynı versiyonu yayına alamaz. Bu kural Veri kapsamı ekranındaki ayardan kapatılabilir.
- Yalnızca taslak versiyon değiştirilir. Yetkisi ne olursa olsun kimse onay bekleyen ya da yayımlanmış versiyona girdi yazamaz.
- Yapılan değişiklikler ve indirmeler, kullanıcısıyla birlikte kaydedilir.

## Geliştirenler için

- Yetkiler PocketBase'de, veri kapsamı PostgreSQL'dedir (`user_scopes`).
- Her remote fonksiyon `requirePermission(kaynak, işlem)` ile başlar; `permission.test.ts` unutulanı yakalar. Ekranda düğmeyi gizlemek koruma değildir.
- **Başka ekranın verisine yazan işlem, o ekranın iznini de ister.** Örnek: `sheets/payroll.ts` içindeki `PAYROLL_WRITES`; sunucu ve ekran aynı listeyi kullanır. Bilinçli iki istisna:
  - **İşe alım satırı**, yeni kişinin temel ücretini de yazar; Personel ve kadro izni yeter, çünkü ücret o satırın kendi kolonudur.
  - **İcmali silmek**, ondan gelen ödemeleri (onaylananlar dahil) ve bütçe dışı kayıtları da siler; Bordro icmali ekranındaki silme izni yeter, çünkü yalnızca icmalin yazdıkları silinir.
- Kişi, ödeme ve rapor sorguları `personFilter`, `entryFilter` ve `centerFilter` ile süzülür.
- Hazır rollerin izinleri `.slc-production/pocketbase/pb_migrations/` altındaki `glc_butce` dosyalarındadır. Yeni ekran yeni bir geçiş dosyasıyla eklenir ve bu belgeye yazılır.
- İzinlerin nasıl hesaplandığı: [Yetki sistemi](../tr/d02_layout.md#yetki-sistemi).
