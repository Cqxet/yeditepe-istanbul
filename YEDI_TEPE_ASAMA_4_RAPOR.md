# Yedi Tepe – Aşama 4 Raporu: Gerçek Sürüş Doğrulaması, Trafik ve Performans

Dal: `feat/asama-4` (yerel, GitHub'a gönderilmedi). Başlangıç: Aşama 3 (`c702182a`).
Geri dönüş etiketleri: `a4-1-karo`, `a4-2-trafik-uretici`, `a4-3-trafik`, `a4-4-isik`, `a4-5-surus`, `a4-6-harita`, `a4-7-cami`, `a4-8-fizik`.
Eski yol ağı geliştirme sürümünde hâlâ açılabilir: adrese `?net=0`.

Etiketler: **ölçüldü** = test ya da sayım çıktısı, **gözlendi** = ekran görüntüsü veya iz kaydıyla bakıldı, **tahmin** = ölçülmedi.

## Özet

| Hedef | Sonuç |
|---|---|
| Elle sürüş testi (5 bölge) | Sistem kuruldu (`?surus=bölge`). Aynı görevleri otomatik pilot da sürüyor. **Elle sürüşü insan olarak ben yapamadım**; insan gözü isteyen 15 madde ayrıca listelendi (bölüm 4) |
| Yol kaplamasında boşluk | Bütün haritada 419 boşluk / 1.018 m → **144 / 115 m**; 1 m'den uzun olanlar 219 → **18** (ölçüldü) |
| Mahmutbey trafiği | Sıçrama 53 → **0**, ters yön 6 → **0**, kaplama dışı 0 → 0 (tohum 777); 5 tohumun hepsinde 0 / 0 / 0 (ölçüldü) |
| Trafik ışıkları | Lamba ve araç aynı kayıt ve aynı saat; ışıklı 7 koşuda kırmızıda geçen araç **0** (ölçüldü) |
| Yola taşan bina | Kök neden bulundu; yol ekseni bina içinde: 3,48 km → **21,6 m** (ölçüldü). Hiçbir bina silinmedi |
| Kavşak kot farkı yüzünden eski sistemde kalan | 1.604 → **672** (ölçüldü, blok payları dahil) |
| Regresyon (tüp, kol, köprü, tünel) | Korundu: 202/203, 24/24, 6/6, 28/32; başarısızlar Aşama 3'tekilerle aynı (ölçüldü) |
| FPS, bellek | FPS Aşama 3 ile aynı (61,4 / 61,6), main'den ~2,5 düşük. Karo kurma %41 hızlı, bellek tepesi 954 → 868 MB, 20 dk sürüşte büyüme yok (ölçüldü) |

---

## 1. Değişen dosyalar

| Dosya | Ne değişti |
|---|---|
| `src/world.js` | Karo kurma hızlandırıldı; yol tercihi (kot ve yön maliyeti, gönyeli parça fiziği, daralan kolda uç kapağı kuralı); bina kuralının oyundaki karşılığı (kırpılmış taban, geçit, cami dikdörtgeni); ışık lambaları programdan |
| `src/entities.js` | Trafik: tekrarlanabilir tohum, tek kavşak çizgisi, erken şerit seçimi, fermuar katılma, eğrilikten hız, ışıkta durma / sarıda karar, sinyal çizgisine yakın doğmama |
| `src/main.js` | Yokuş inişinde düşey hız birikmesi giderildi; dar yolda ve geçitte bina köşesi çarpması yok sayılır; `carDir`, `carSpec` |
| `src/roadnet.js`, `src/gfx/materials.js` | Küçük uyumluluk değişiklikleri |
| `scripts/build-net.mjs` | Yan kol ağzı düzleme (4c), boşluk onarımı, kavşak kot farkı düzeltmesi, köşede bina varsa küçük kavşak yarıçapı, ayrım (gore) sınırları, bina kuralının çağrılması |
| `scripts/net/bina.mjs` (yeni) | Yol–kaldırım–bina kuralı |
| `scripts/net/shape.mjs` | Kavşak köşe yarıçapı ayarı |
| `src/dev/surus.js` (yeni) | Elle / otomatik / canlı sürüş testi, gözcü |
| `src/dev/maptest.js`, `src/dev/nettest.js` | Takip pilotu (pure-pursuit), trafik ve ışık ölçümleri |
| `src/dev/net-bosluk.mjs`, `net-bina.mjs` (yeni) | Bütün haritada kaplama boşluğu ve yol–bina çakışması denetimi |
| `scripts/test/*.mjs` (yeni) | Başsız tarayıcı test sürücüsü ve testler: `surus`, `trafik`, `fps`, `bellek`, `uzun-surus`, `harita`, `karo-ozet`, `karo-profil` |
| `public/tiles/net/*.json` | Yol ağı bütün harita için **bir kez** yeniden üretildi (25,8 dk). Ana karolar (`public/tiles/*.json`) değişmedi. Sonra yalnız 5 cami karosu yenilendi |
| `README.md` | Sürüş testi ve test komutları |

## 2. Kök nedenler

**Yol kaplamasında boşluk (ölçüldü).** Yeni denetim (`net-bosluk.mjs`) bütün haritayı yol ekseninin ±1,2 m'sinde taradı. Aşama 3'te 419 yerde kaplama yoktu; Aşama 3 taramaları bunu görmüyordu. Nedenler:
1. Katılma düğümü yolun ortasında: kolun ucu ile ana yol arasında kaplama kalmıyordu.
2. Üst üste binen daralmalar yolu neredeyse sıfır genişliğe indiriyordu.
3. Bölünmüş yolun iki yönü birbirini kırpıyor, ortada kaplama kalmıyordu.

**Mahmutbey trafiği (ölçüldü, iz kaydıyla).** Aşama 3 bulguları: 5 ters yön, 2 kaplama dışı, 59 yana sıçrama, yavaş ya da duran U dönüşleri, üst üste binen araçlar. Nedenler:
- Keskin köşede yol ekseninin normali ters dönüyordu: şerit çizgisi bir anda yolun öbür yanına geçiyordu (ters yön ve sıçrama).
- Güzergâh yalnız ~40 m ileriye planlanıyordu; şerit kavşak eğrisi kurulduktan sonra değiştiriliyordu (kavşak içinde yana sıçrama).
- Hız gerçek çizgiden değil parça açılarından hesaplanıyordu (U dönüşünde gereksiz yavaşlama ya da savrulma).
- Katılan kolun araçları daralıp biten şeridi izliyordu (kaplama dışı, üst üste).
- Katılmada iki kola eşit süreli geçiş hakkı veriliyordu (karşılıklı bekleme).

**15 Temmuz ve "kot farkı" kavşaklarının çoğu (iz kaydıyla).** Dik yan yollar ana yolun ekseninde kendi eğimiyle başlıyordu. Tek kaplamanın içinde farklı kotta iki yüzey oluşuyordu; araç ekseni daha yakın diye yan yolun yüzeyine geçip 0,5–1 m sıçrıyordu.

**Yola taşan 244 bina (ölçüldü).** Tarama yol eksenini örnekler. Örneklerin hepsi dar yolda (< 4 m) ve servis yolundaydı:
- Karoda cami yalnız onu çevreleyen dikdörtgen olarak durur; eğri tabanlı ya da avlulu camide dikdörtgen sokağın üstüne taşar (2,33 km'si buydu).
- OSM'nin kendisi bazı binaları dar sokağın üstüne çiziyor. Geçit kuralı yalnız k ≤ 2 ve 4 m'den geniş yollara bakıyordu.
- Eski sayı karo yükleme sırasına da bağlıydı: komşu karonun yolları yüklenmemişse bina o yolu "görmüyordu". Aşama 3'te aynı noktanın iki yüklemede farklı sonuç vermesinin nedeni buydu.

**Sürüşte basamaklar (iz kaydıyla).**
- Hakim Sokağı'ndaki −0,65 m basamaklar benim eklediğim kot tercihinden çıktı: dik yokuşta araç bir önceki parçanın ucunda asılı kalıyordu.
- Mahmutbey'de (−12717,8; −6040,4) 0,4 m basamak bir fizik hatasıydı. Daralan katılma kolunda kaplamanın kenarı eksenin öbür yanına geçer. Araç "kendi yolunda kal" kuralıyla kolun komşu parçalarının uç kotunu (82,61 m) alıyor, altındaki ana yolu (82,37 m) bırakıyordu.

**Işıklar (ölçüldü).** Lamba görseli ile aracın okuduğu sinyal ayrı saatlerden besleniyordu; kavşak bölgesi ışığı bilmiyordu.

**Bellek (ölçüldü).** Sızıntı yok: aynı güzergâhın üç turunda geometri (517) ve doku (118) sayısı sabit. Tepe yüksekliğinin nedeni, kurulan karonun işlemci kopyasının (çizilen geometri dizileri) yükleme bittikten sonra da tutulmasıydı. Aşama 3'te aralıksız testte görülen 4,9 GB ve tek sayfa çökmesi yeniden üretilemedi; bu yüzden kesin nedeni bilinmiyor.

## 3. Yapılan düzeltmeler

**Yol ağı üreticisi (bütün harita, bir kez):**
- *Yan kol ağzı düzleme:* yan yolun son 35 m'si ana yolun kenar kotuna yumuşakça indirilir. 52.077 ağız düzeltildi (toplam 18,8 km kot değişikliği).
- *Boşluk onarımı:* 538 boşluk kapandı.
- *Kavşak kot farkı düzeltmesi:* 465 kavşak eski sisteme düşmeden kurtuldu.
- *Ayrım sınırları:* ana yol dışında kot uyuşmazlığı sınırı 1,6 → 2,2 m, eğim sınırı %12 → %17. Otoyol sınırları değişmedi.
- *Kavşak köşesinde bina:* köşe dolgusu binaya giriyorsa yarıçap küçülür (13.820 kavşak).
- *Bina kuralı:* bölüm 7.

Sonuç blok sınırından bağımsız: dört test bölgesi ayrı üretildiğinde 133 karonun hepsi bütün harita çıktısıyla **bayt bayt aynı** (ölçüldü).

**Trafik (`src/entities.js`):**
- Köşede ters dönen normal düzeltildi; güzergâh kavşak eğrisi kurulmadan önce yeterince ileriye planlanır.
- Kavşak eğrisi ile giriş ve çıkış şeridi tek çizgi; şerit kavşaktan önce seçilir.
- Gerekirse son düz kısımda en çok 1,7 m/sn yanal hızla şerit değiştirilir; hedef şerit doluysa ertelenir, sonra yavaşlayıp arkaya girilir.
- Aynı yöne katılan çizgilerde fermuar düzeni; açıyla kesişenler bekler.
- Hız çizginin gerçek eğriliğinden çıkar (yanal ivme 3 m/sn²).
- Tohum verilince trafik tekrarlanabilir: aynı tohum aynı sonucu verir.

**Işıklar:** tek program kaydı ve tek saat; lamba aynı kayıttan yakılır. Sarıda rahat durabilen durur, duramayan geçer; çizgiyi geçmiş araç kavşağı boşaltır. Araç, sinyal çizgisinin hemen önünde duramayacağı hızla doğmaz.

**Fizik (`src/world.js`, `src/main.js`):**
- Yol tercihinde kot farkı, ucu geçme ve yön de maliyet.
- Gönyeli parça: virajda kot, çizilen yamuk parçayla aynı.
- Daralan kolda uç kapağı kuralı.
- Uzun inişte düşey hız birikmesi giderildi.

**Karo kurma:** kavşak yüzeyi sorgusu ızgaraya alındı, en yakın yol araması erken biter. Üretilen geometri eskisiyle bire bir aynı (`karo-ozet.mjs`, FNV özeti ölçüldü).

## 4. Elle sürüş testi sonuçları

**Sistem.** `npm run dev` → adrese `?surus=mahmutbey` (`sultanahmet`, `levent`, `galata`, `15temmuz`).
- Mavi oklar görevi gösterir. K: tamam, J: sorun işaretle, I: sıradaki görev, Shift+I: sıradaki bölge, Y: başa dön, U: paneli gizle.
- Gözcü her sürüşte çalışır: yol boşluğu, kot basamağı, bağlantısız yola geçiş, yoldan kopma, takılma, sürüş alanında bina ya da kaldırım.
- Kayıt `.shots/surus/` klasörüne yazılır. Panel, işaretleme ve kayıt ekran görüntüsüyle denendi (gözlendi).

**Otomatik pilot aynı görevleri sürdü (ölçüldü, son kod ve son harita, etiket `s6`):**

| Bölge | Aşama 3 kodu + yeni pilot | İlk sürüm (eski pilot) | **Son** |
|---|---|---|---|
| Galata Köprüsü | 49 / 51 | 44 / 51 | **51 / 51** |
| Sultanahmet | 37 / 39 | – | **38 / 39** |
| Levent | 43 / 47 | 24 / 32 | **46 / 47** |
| 15 Temmuz Şehitler Köprüsü | 23 / 26 | 9 / 24 | **24 / 26** |
| Mahmutbey | – (koşu yarıda kaldı) | – | **114 / 114** |

Toplam 277 görevden 273'ü temiz, 104,1 km. Görev türleri: bağlantı kolu, şerit değiştirme, ana yol, sokak, köprü / viyadük, tünel / alt geçit. Şerit değiştirme görevlerinin hepsi temiz (ölçüldü). Bu, şerit değişiminin her test bölgesinde yapılabildiğini gösteriyor.

**Kalan bulgular (iz kaydıyla doğrulandı):**
- *Levent, Hakim Sokağı (2015,9; −8002,7):* yol %27 eğimli. Araç tepede kısa süre zeminden kopuyor. Veri eğimi gerçek; sorun yolun kendisi değil, aracın bu eğimde sıçraması.
- *15 Temmuz (4652,6; −4977,3):* yan yol 229744147 Muallim Naci Caddesi'ne 0,47 m yüksekten bağlanıyor. Kavşak kot farkı yüzünden eski sistemde kalmış.
- *15 Temmuz (4798,3; −5374,7):* katılma kolu 1106158076 ana yoldan 0,3 m yüksek; ayrım eski sistemde.
- *Sultanahmet, Cömertler Sokağı (−675; 152,7):* bir koşuda "engele çarptı" kaydı. Aynı görev yeniden sürülünce tekrarlanmadı; büyük olasılıkla anlık trafik ya da yaya teması.

**Kaplama taraması (`alan`, ölçüldü).** Beş bölgede 332.648 nokta, 574.867 m² kaplama, 2 m × ~1 m ızgarayla tarandı (k ≤ 2, w ≥ 4):

| Bölge | Boşluk | Kot > 0,3 m | Eşya / park aracı |
|---|---|---|---|
| Mahmutbey | 1 yer (10 nokta) | 2 yer (4) | 224 yer |
| Sultanahmet | 0 | 0 | 28 |
| Levent | 0 | 12 yer (24) | 127 |
| Galata | 0 | 3 yer (4) | 17 |
| 15 Temmuz | 0 | 7 yer (19) | 39 |

- "Kot" yerlerinin hepsi 0,30–0,46 m, çoğu yan yol ağzında ya da katılmada eski sistemde kalan yüzeyler.
- Mahmutbey'deki tek boşluk otoyolda (−13762; −6497, yol 705066428): kaplamanın 1,24 m üstünde başka bir yüzey var (üst geçit ya da köprü ayağı). Ayrıca bakılmadı.
- "Eşya / park" kaplama üstündeki park aracı, durak ve benzeri; sürüşü engelleyebilir ama yol hatası değil.

**Canlı sürüş (`canli`, ölçüldü).** Oyun döngüsü, trafik ve ışıklar açık; pilot gerçek klavye olayı gönderdi, bölge başına 180 sn.
- 3,71 km sürüldü, hepsi yolda.
- Kesin bulgu 1: 15 Temmuz'da bilinen eski sistem kavşağı (4651,9; −4978,0), −0,63 m.
- Sultanahmet Alemdar Caddesi'nde araç trafiğin arkasında kaldı (119 adım trafik teması) ve ilerleyemedi. 15 Temmuz'da da bir takılma trafikten.
- Kare süresi ortalama 20–24 ms, %99 değeri 30–35 ms. Başsız tarayıcıda, aynı anda başka test koşarken ölçüldü.

**İnsan gözü isteyen maddeler (sürülmedi, oyuncu bakmalı).** Her bölgenin panelinde yazar:
- *Mahmutbey:* katılma kollarının doğallığı; gişe ve yan yol ayrımlarında şeridin nereye gittiği; trafiğin yol vermesi.
- *Sultanahmet:* dar sokakta kaldırım ve bina köşesi; Arnavut kaldırımı ile asfalt birleşiminde görünür boşluk; tramvay hattı boyunca sürüş.
- *Levent:* Büyükdere alt / üst geçitlerinde yön seçimi; kule çevresindeki yan yollara giriş çıkış; çok şeritli bölümde çizgi uyumu.
- *Galata:* köprü girişlerinde zemin basamağı; tramvay yolu ile şerit ayrımı; kıyı kavşaklarında çizgi ve oklar.
- *15 Temmuz:* tabliye–viyadük birleşimi; katılımdan köprüye girerken korkuluğa takılma; uzun sürüşte kamera ve zemin titremesi.

## 5. Trafik sonuçları

Ölçüldü, son kod, `scripts/test/trafik.mjs` (her biri 6 ya da 10 dakikalık oyun süresi).

| Küme, tohum | Aşama 3 sıçrama / ters yön / kaplama dışı / üst üste | **Aşama 4** | Kırmızıda geçen | Ort. hız m/sn (A3 → A4) |
|---|---|---|---|---|
| mahmutbey, 777 | 53 / 6 / 0 / 0 | **0 / 0 / 0 / 1** | ışıksız | 12,31 → 12,89 |
| mahmutbey, 1 | 63 / 6 / 0 / 21 | **0 / 0 / 0 / 0** | ışıksız | 11,67 → 13,38 |
| mahmutbey, 2 | 39 / 2 / 1 / 230 | **0 / 0 / 0 / 2** | ışıksız | 11,64 → 13,49 |
| mahmutbey, 3 (görülmemiş) | 33 / 6 / 0 / 18 | **0 / 0 / 0 / 7** | ışıksız | 11,51 → 13,73 |
| mahmutbey, 4 (görülmemiş) | 58 / 3 / 1 / 0 | **0 / 0 / 0 / 0** | ışıksız | 11,45 → 13,07 |
| bolgeler, 777 | 1 / 0 / 0 / 77 | **0 / 0 / 0 / 0**; kot hatası 1 | 0 (yeşil 25, sarı 3, kırmızı anı 0) | 10,36 → 10,88 |
| bolgeler, 1 | – (ölçülmedi) | **0 / 0 / 0 / 0**; kot hatası 1 | 0 (yeşil 27, sarı 2, kırmızı anı 1) | – → 11,51 |
| pilot, 777 | 3 / 0 / 0 / 122 | **0 / 0 / 0 / 3** | 0 (yeşil 79, sarı 3, kırmızı anı 0) | 15,91 → 14,65 |
| pilot, 3 | 14 / 4 / 0 / 9 | **0 / 0 / 0 / 1** | 0 (yeşil 78, sarı 3, kırmızı anı 0) | 16,94 → 13,96 |
| isik, 777 | – (küme yoktu) | **0 / 0 / 0 / 0** | 0 (yeşil 233, sarı 16, kırmızı anı 0) | – → 11,72 |
| isik, 1 | – (küme yoktu) | **0 / 0 / 0 / 5** | 0 (yeşil 226, sarı 16, kırmızı anı 0) | – → 11,26 |
| isik, 2 | – (küme yoktu) | **0 / 0 / 0 / 0** | 0 (yeşil 224, sarı 13, kırmızı anı 0) | – → 11,28 |

Notlar:
- Tohum 3 ve 4 düzeltmeler yapılırken hiç kullanılmadı. Yalnız onlara uydurulmuş bir çözüm olmadığını göstermek içindir.
- "Üst üste" yan yana iki aracın 6 m'den yakın ve yanal 1,2 m içinde örneklendiği an sayısıdır. Çarpışma değil yakınlık ölçüsüdür.
- Işıklı kümede bütün kollar lambalı ve lamba ile araç aynı evrede (`evreFarkli` 0).
- Bölgeler tohum 1'de "R:1": araç çizgiyi kırmızının son anında geçmiş, 1,2 m sonra ışık yeşil olmuş. Kırmızı ihlali sayacı (`kirmizida`) 0.
- İşlemci: trafik adımı 0,43–0,68 ms (paralel koşularda). Aşama 3 tek koşuda yaklaşık 0,42 ms. Paralel ölçüm milisaniye karşılaştırması için güvenilir değil.

## 6. Kavşak ve yol geometrisi

Ölçüldü; üretici sayaçları, blok payları dahil (gerçek sayıdan biraz yüksek).

| Eski sistemde kalan | Aşama 3 | Aşama 4 |
|---|---|---|
| Kavşak: kot farkı | 1.604 | **672** (465'i yeni düzeltmeyle kurtuldu) |
| Kavşak: harita sınırı | 1.000 | 1.000 |
| Kavşak: parçalı / dar kol / eksen dışı / üçgenleme / rampa / kol ucu / çok büyük | 470 / 368 / 257 / 142 / 137 / 107 / 3 | 488 / 373 / 251 / 140 / 137 / 106 / 3 |
| Ayrım: kot çelişkisi + uyuşmazlığı + bitmeyen | 950 + 425 + 14 = 1.389 | 931 + 326 + 14 = **1.271** |
| Şerit geçişi: yer yok | 1.886 | **1.886** (değişmedi) |

**Kaplama denetimleri (bütün harita):**

| Denetim | Aşama 3 | Aşama 4 |
|---|---|---|
| Kaplama boşluğu (`net-bosluk`) | 419 / 1.018 m; > 1 m: 219; > 3 m: 141 | **144 / 115 m; > 1 m: 18; > 3 m: 3** |
| Ortak düğümde kot kopması > 15 cm | 2 (en çok 0,25 m) | 2 (en çok 0,25 m) |
| Kavşak yüzeyi – yol ekseni > 50 cm | 153 poligon, 56,7 m | 154 poligon, 55,1 m |
| Kavşak içinde kaplamasız eksen | 55 poligon, 10,7 m | 58 poligon, 11,5 m |
| %20'den dik yol uzunluğu (k ≤ 3, w ≥ 4, köprü / tünel hariç) | 136,1 km / 17.282 km (%0,79) | **155,9 km (%0,90)** |
| Eğim kırılması > 18 % (adet) | 608 | **1.991** |

**Bedel.** Yan kol ağzı düzleme 52.077 ağızdaki basamağı kaldırdı, ama dik arazide yan yolun son 35 m'si dikleşti. Dik yol payı %0,79'dan %0,90'a çıktı, eğim kırılmaları arttı. Kırılmaların çoğu 0,16–0,3 m'lik yumuşak geçişler; sürüş testinde "göz" bulgusu olarak görünüyorlar, araç takılmıyor (ölçüldü). Daha düzgün bir eğri sonraki aşamanın işi (bölüm 12).

**Bilerek zorlanmayanlar.**
- *Kot farkı yüzünden eski sistemde kalan 672 kavşak:* çoğu bir kolu yokuş yukarı, öteki aşağı giden Y ayrımı. Tek düzlem yüzey ya kolu kırar ya da duvar yapar.
- *Yer olmadığı için yapılamayan 1.886 şerit geçişi:* geçiş için gereken uzunluk iki kavşak arasında yok. Zorlanırsa kavşağın içinde şerit kayar; Mahmutbey sıçramalarının nedeni buydu.

## 7. Bina–yol çakışması

**Tek kural** (`scripts/net/bina.mjs`), öncelik: kaplama > bina > kaldırım.
- Kaplamanın içine giren duvar kaplama kenarı + 0,15 m'ye çekilir. Yeni taban her zaman eski tabanın içinde kalır; bina hiçbir yönde büyümez, yeri değişmez.
- Yol binanın içinden geçiyorsa (OSM'de bina altı geçit) bina kesilmez, geçit olur: araç geçer, üst kat kalır.
- Cami dikdörtgeni kaplamadan çıkana dek en ucuz kenarından kısaltılır. Yol dikdörtgenin ortasından geçiyorsa (cami ve avlusu) yolsuz kalan büyük parça bırakılır.
- Kaldırım şeridine giren binada kaldırım yol verir (144,7 km kaldırım bina içinde kalıyor; bina oynatılmaz).
- **Hiçbir bina silinmedi.** Stil ve renk eski tabandan, duvar, çatı ve çarpışma kırpılmış tabandan gelir.

**Sonuç (ölçüldü, `net-bina.mjs`, bütün harita, 20.260 km yol):**

| | Ham (kural yok) | Aşama 4 |
|---|---|---|
| Yol ekseni bina içinde | 3,48 km (2,33 km'si cami) | **21,6 m** |
| Kaplamanın bir kısmı bina içinde (yarım kesit) | ~125 km, 38.967 bina | **0,77 km, 474 bina** |
| Kırpılan bina | – | 61.393 / 732.419 (%8,4) |
| Kırpılan cami | – | 608 (5'i avlulu) |
| Kırpılamayan bina | – | 106 (taban çok küçülürdü; yerinde kaldı) |
| Duvar 1,5 m'den çok çekilen | – | 4.973 |

- Kalan 21,6 m eksen çakışmasının 9 m'si sokaklarda (k2), 12,6 m'si servis yollarında (k3).
- Kalan kenar çakışmasının 204 m'si otoyolda (k0): çoğu viyadük altı ya da kenarı, ayrıca bakılmadı.
- Kırpılan binada alan kaybı medyanı %1,6, yani 2,3 m² (pilot bölgede ölçüldü).
- Gözlendi:
  - Talatpaşa'da (1775; −8125) yolun yarısını kapatan bina yoldan çekildi.
  - Beylikdüzü tarafında (−25289; −1861 ve −24722; −1650) iki avlulu caminin dikdörtgeni (64×123 m ve 104×70 m) sokakların üstüne çiziliyordu. 39×65 m ve 49×56 m'ye indi.

## 8. Eski / yeni FPS

Ölçüldü: `node scripts/test/fps.mjs`, 1920×1080, yüksek kalite, dikey eşitleme yok, headless Chrome (RTX 3050 Laptop, i5-12500H). Yedi sabit kamera noktası, her sürüm iki tur, turların ortalaması. Sürümler aynı koşulda sırayla ölçüldü; ölçüm sırasında başka test koşmadı.
- FPS = 1000 / max(CPU ortalaması, GPU ortalaması).
- CPU: ana iş parçacığında bir karenin süresi.
- GPU: zamanlayıcı sorgusu.

| Nokta | main FPS | Aşama 3 FPS | **Aşama 4 FPS** | CPU ms (main / A3 / A4) | GPU ms (main / A3 / A4) |
|---|---|---|---|---|---|
| sultanahmet | 56,5 | 54,5 | **53,5** | 15,61 / 17,7 / 17,47 | 17,86 / 18,48 / 18,79 |
| 15-temmuz | 87 | 82,5 | **82,5** | 5,66 / 6,54 / 6,85 | 11,8 / 12,33 / 12,3 |
| levent | 68,5 | 63,5 | **64** | 6,17 / 5,63 / 5,48 | 14,59 / 15,79 / 15,55 |
| bagcilar | 53 | 54 | **52,5** | 9,04 / 9,81 / 6,98 | 18,79 / 18,61 / 19,19 |
| galata-koprusu | 80,5 | 80,5 | **81,5** | 11,87 / 11,75 / 11,39 | 12,45 / 12,47 / 12,25 |
| yol-otoyol | 53,5 | 50,5 | **50,5** | 7,23 / 7,21 / 7,19 | 18,75 / 19,94 / 19,79 |
| yol-bagcilar | 48 | 45,5 | **45** | 6,45 / 6,9 / 7,6 | 20,72 / 21,98 / 22,02 |
| **Ortalama** | 63,9 | 61,6 | **61,4** | 8,86 / 9,36 / 8,99 | 16,42 / 17,09 / 17,13 |

Karede ortalama 13,87 / 13,39 / 13,38 milyon üçgen, 1.161 / 1.150 / 1.130 çizim çağrısı.

**Sonuç:**
- **Aşama 4, Aşama 3 ile aynı** (61,4 / 61,6 FPS; fark ölçüm oynaması içinde). Bu aşamanın değişiklikleri kare süresini artırmadı, görsel kalite düşürülmedi.
- **main'e göre ~2,5 FPS düşük kalıyor.** Fark Aşama 3'teki yeni yol ağından geliyor ve GPU tarafında (+0,7 ms). Üçgen ve çizim sayısı main'den az; bu yüzden nedenin üst üste çizilen yol ve kavşak yüzeyleri (fazla piksel boyama) olması muhtemel. Bu bir **tahmin**, ölçülmedi.
- Sultanahmet ve yol-bağcılar'da CPU %95 değeri yüksek (30 ms'ye kadar). Üç sürümde de var; tek tek kare takılmaları.

## 9. Bellek

**Karo kurma ve bellek tepesi** (ölçüldü, `node scripts/test/bellek.mjs`). Beylikdüzü'nden Kadıköy'e 60 durak, aynı güzergâh 3 tur; her durakta karolar kurulup bir kare çiziliyor. Sürümler sırayla, aynı koşulda.

| | main | Aşama 3 | **Aşama 4** |
|---|---|---|---|
| Karo kurma süresi (toplam) | 50,8 sn | 63,2 sn | **37,2 sn** |
| En uzun tek kurma dilimi | 16,7 ms | 20,7 ms | **16,2 ms** |
| Bellek tepesi (JS + diziler) | 964 MB | 954 MB | **868 MB** |
| Tur sonunda canlı bellek (1. / 3. tur) | 382 / 383 MB | 390 / 390 MB | 386 / 386 MB |
| Geometri / doku sayısı tur sonunda | 517 / 118 | 517 / 118 | 517 / 118 |

- Karo kurma Aşama 3'e göre %41, main'e göre %27 kısa.
- Bellek tepesi Aşama 3'e göre 86 MB düşük. Kurulan karonun işlemci dizileri yüklemeden sonra bırakılıyor; geometri okuyan testler `?dizi=1` ile tutar.
- Bina kuralı karo verisine kırpılmış taban ekledi. Tepe, bu kural gelmeden önce ölçülen 810 MB'tan 868 MB'a çıktı; kurma süresi 35,0 sn'den 37,2 sn'ye.
- **Sızıntı yok:** aynı güzergâhın üç turunda canlı bellek, geometri ve doku sayısı sabit. Karo silinince GPU kaynakları bırakılıyor.

**Sorulan sorular:**
- *Gereksiz tutulan karo geometrisi:* vardı (işlemci kopyası), bırakıldı.
- *Kullanılmayan malzeme ve geometri:* geometri ve doku sayısı turlar boyunca sabit, birikme yok.
- *Kaldırılan karonun GPU kaynakları:* bırakılıyor (aynı sayım).
- *Yol ve kavşak geometrisi yeniden kullanılabilir mi:* her karo kendi birleşik geometrisini kuruyor. Çizim çağrısı zaten main'den az olduğu için ayrıca denenmedi.
- *İki kez saklanan veri:* yol ağı ek dosyası ile karo kendi yollarını ayrı tutuyor. İkisi farklı bilgi (ağ geometrisi / OSM yolu); birleştirilmedi.

**Uzun sürüş** (ölçüldü, `node scripts/test/uzun-surus.mjs <adres> <etiket> 20`). 20 dakika gerçek zamanlı sürüş: oyun döngüsü, trafik, yayalar ve ışıklar açık; kamera 30 m/sn ile Beylikdüzü–Kadıköy güzergâhında gidiyor (33,3 km), sonra geri dönüyor; toplam 36 km. Bellek 30 sn'de bir, çöp toplama sonrası canlı değer ve işlem belleği dakikada bir okundu.

| | main | **Aşama 4** |
|---|---|---|
| Ortalama FPS (başsız, gerçek zamanlı) | 46,5 | 45,3 |
| CPU ortalaması / kare | 9,4 ms | 10,0 ms |
| 33 ms'yi aşan kare | 1.655 / 53.819 | **326 / 52.760** |
| 50 ms'yi aşan kare | 14 | 15 |
| En uzun kare | 300 ms | 334 ms |
| Bellek tepesi (JS + diziler) | 974 MB | **759 MB** |
| Canlı bellek: ilk / en çok / son | 507 / 644 / 456 MB | 494 / 655 / 435 MB |
| Sekme işlemi (en az – en çok) | 816 – 1.399 MB | 833 – 1.150 MB |
| GPU işlemi (en az – en çok) | 1.733 – 2.075 MB | 1.702 – 2.033 MB |

- **Uzun sürüşte bellek büyümüyor:** canlı bellek yoğun bölgede yükselip seyrek bölgede iniyor; 20. dakikada başlangıçtan düşük. Aynı yolun ikinci kez geçildiği tur yalnız 2,7 km; uzun tur karşılaştırması 3 turluk karo testinde (yukarıda). Aşama 3'teki 4,9 GB'a yaklaşan bir değer görülmedi.
- En uzun kareler iki sürümde de aynı iki yerde: ilk yükleme (300 / 334 ms) ve 27. km (250 / 284 ms). İkincisinin nedenine bakılmadı.
- 33 ms'yi aşan kare sayısı yeni sürümde 5 kat az. Nedeni ayrıca incelenmedi; karo kurma dilimlerinin kısalmasıyla uyumlu (**tahmin**).

## 10. Regresyon

Ölçüldü: `node scripts/test/harita.mjs` (`__yt.mapTest.all`), son kod ve son harita. Sürüş yöntemi ve koşullar Aşama 3 ile aynı; hiçbir test silinmedi, koşulu değiştirilmedi.

| Test | Aşama 3 | **Aşama 4** |
|---|---|---|
| Tüp yolları | 202 / 203 | **202 / 203** |
| Birleşen kollar | 24 / 24 | **24 / 24** |
| Asma köprüler | 6 / 6 | **6 / 6** |
| Uzun tüneller | 28 / 32 | **28 / 32** |
| Tüp içinde bina duvarı | 1 tüp, 3 üçgen | aynı |

Satır satır karşılaştırmada sonucu değişen sürüş yok.
- Kalan tüp 141 (Tekstilkent – Atışalanı Kavşağı) rotadan çıkıyor; Aşama 3'te de öyleydi.
- Tünel ağızları 197, 232, 460, 461 aynı. 197 takılıyor, diğer üçü veri sorunu: iki ağız aynı noktada ya da ağza yol bağlanmıyor.

**Statik tarama (aynı yöntem):**

| Ölçü | Aşama 3 | Aşama 4 | Not |
|---|---|---|---|
| Çıkmaz | 1.021 | 1.021 | |
| Kopuk bağlantı | 50 | 51 | |
| Kot basamağı | 0 | 0 | |
| Katman uyuşmazlığı | 124 | **79** | |
| Yola taşan bina | 244 | **14** | bina kuralı |
| Bina altı geçit | 91 | 44 | kırpılan bina artık yolun üstünde değil |
| Dik eğimli parça | 1.182 | **2.255** | yan kol ağzı düzlemenin bedeli (bölüm 6); örnek nokta da 515.571 → 529.384 |
| Dikiş | 0 | 0 | |

**Diğer regresyon ölçümleri:**
- Trafik: bölüm 5.
- Sürüş: bölüm 4.
- Üretim derlemesi (`vite build`) hatasız. Geliştirme araçları (`surus.js`, `maptest.js`) pakete girmiyor.
- Karo geometrisi özeti: karo kurma hızlandırması üçgenleri değiştirmedi (`karo-ozet.mjs`, Aşama 4'ün başında ölçüldü).

## 11. Çözülemeyen sorunlar

Önem sırasıyla:

1. **15 Temmuz'da iki gerçek geometri basamağı** (ölçüldü):
   - (4652,6; −4977,3): yan yol 229744147 caddeye 0,47 m yüksekten bağlanıyor; kavşak kot farkı yüzünden eski sistemde. Canlı sürüşte −0,63 m.
   - (4798,3; −5374,7): katılma kolu 1106158076 ana yoldan 0,3 m yüksek; ayrım eski sistemde.
   - Araç geçiyor ama sarsılıyor. Çözümü yerel kot düzeltmesi ister; bütün şehre uygulanan kurallar bunu güvenle yapamadı.
2. **Eski sistemde kalan kavşak ve ayrımlar** (bölüm 6): 672 kot farkı, 1.271 ayrım, 1.886 yer olmayan şerit geçişi. Oyunda araç geçebiliyor; bu yerlerde yüzey Aşama 3 kalitesinde.
3. **Levent, Hakim Sokağı** (%27 eğim): araç tepede kısa süre havalanıyor. Yolun verisi doğru; aracın süspansiyon ve tutunma davranışı bu eğim için ayarlı değil.
4. **Dikleşen yan yol ağızları:** %20'den dik yol 136 → 156 km, eğim kırılması 608 → 1.991. Sürüşte "göz" bulgusu, takılma yok.
5. **Kalan kaplama boşlukları:** 144 boşluk, toplam 115 m. 1 m'den uzun 18 tane; en büyükleri 6,6 m (4563; 816), 4,6 m (−13936; −10843), 3,6 m (−17095; −10414). Tek tek bakılmadı.
6. **Bina:**
   - 474 bina kaplamanın kenarına hâlâ giriyor (0,77 km yarım kesit); 204 m'si otoyolda.
   - 106 bina kırpılamadı (taban çok küçülürdü).
   - Kaldırım şeridindeki 69.768 binada kaldırım yol veriyor (bilerek).
7. **Elle sürüş yapılmadı.** Sistem hazır, otomatik ve canlı kipte koştu; insan gözü isteyen 15 madde bölüm 4'te.
8. **Aşama 3'teki 4,9 GB bellek ve sayfa çökmesi** yeniden üretilemedi; nedeni kesinleşmedi (bölüm 9'daki uzun sürüş testinde görülmedi).
9. **Ölçüm koşulu:** FPS ve bellek, kullanıcının açık Chrome penceresi dururken ölçüldü. Sürümler aynı koşulda sırayla ölçüldü; mutlak değerler kullanıcı oturumunda biraz farklı olabilir.

## 12. Sonraki aşama önerileri

1. **Yerel kot düzeltme aracı:** eski sistemde kalan kot farkı kavşakları için, bölgeye özel elle onaylanan kot profili. Önce 15 Temmuz'daki iki nokta.
2. **Yan yol ağzı için daha uzun ve yumuşak geçiş:** sabit 35 m yerine eğime göre uzunluk. Dik yol ve eğim kırılması artışını geri almak için.
3. **Y ayrımında iki düzlemli kavşak yüzeyi:** bir kolu yukarı, öteki aşağı giden kavşaklar (672'nin çoğu).
4. **Araç fiziği:** çok dik sokakta (> %20) tutunma ve süspansiyon; Hakim Sokağı'ndaki havalanma.
5. **Elle sürüş turu:** `?surus=` ile beş bölge, bölüm 4'teki 15 madde; J ile işaretlenen yerler `.shots/surus/` dosyasından bu rapordaki listeye eklenir.
6. **Kalan 18 büyük kaplama boşluğu ve 474 kenar binası** için tek tek inceleme listesi (`net-bosluk`, `net-bina LISTE=` çıktıları hazır).
7. **Bellek:** uzun oturumda çökme yeniden görülürse `uzun-surus.mjs`'i 60+ dakikayla ve GPU işlemi belleğini izleyerek koşmak.
