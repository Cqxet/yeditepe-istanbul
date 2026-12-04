# Yedi Tepe – Aşama 2: Harita Doğrulama ve Yol Ağı Mimarisi

**Durum:** Testler, düzeltmeler ve ölçümler tamamlandı. "Ölçüldü" denen her şey gerçek bir çalıştırmadan gelir; tahminler "Tahmin" diye işaretlidir. Kalan sorunlar Bölüm 7'de.
**Dal:** `test/harita-dogrulama`. `public/models/ds3.glb` ve `.claude/` commit dışında kalmalı.
**Ham sonuçlar:** `.shots/maptest/` ve `.shots/perf/` (git dışı, yalnız bu makinede).

---

## 0. Özet

| Adım | Durum |
|---|---|
| 1. Mimariyi incele | ✅ |
| 2. Kalıcı testler (`src/dev/maptest.js`, `src/dev/harita-tarama.mjs`) | ✅ |
| 3. Temel çalıştırma (`once`) | ✅ |
| 4. Kök nedenler, Topkapı dahil | ✅ |
| 5. Performans (8 nokta, rampa araştırması, görsel regresyon) | ✅ |
| 6. Düzeltmeler ve tam yeniden test | ✅ 5 test başarısız kaldı (2.6) |
| 7. Yol ağı mimarisi analizi | ✅ yeni model yalnız tasarım, uygulanmadı |

**Sürüş testleri, önce → sonra (ölçüldü; `once` → `son2`, son kod):**

| Test | Önce | Sonra |
|---|---|---|
| Tüp yolları | 162 / 203 temiz | **202 / 203** |
| Ağızda birleşen ikinci kollar | test yoktu, kollar alçalmıyordu | **24 / 24** |
| Asma köprüler | 6 / 6 | **6 / 6** |
| Uzun (ışınlamalı) tüneller | 1 / 32 (**test düzeneği hatalıydı**, 2.3) | **28 / 32** |
| Tüpün içinde çizilen bina duvarı | 34 tüp, 480 üçgen | **1 tüp, 3 üçgen** |

Performansta ölçülebilir kayıp yok (Bölüm 5). Sekiz şehir noktasının görüntüsü değişmedi (5.4).

---

## 1. Kurulan testler

### 1.1 Oyun içi testler: `src/dev/maptest.js`
Yalnız DEV'de yüklenir (üretim paketinde olmadığı derlemeyle doğrulandı). `__yt.boot()` sonrası konsoldan:

| Komut | Ne yapar |
|---|---|
| `await __yt.mapTest.tubes({only?, v?, trace?})` | Her tüp yolunu otopilotla sürer: giriş rampası + gövde + çıkış rampası. İkizlerde iki yön ayrı. |
| `await __yt.mapTest.branches()` | Aynı ağızda birleşen ikinci yol kollarını sürer. |
| `await __yt.mapTest.bridges()` | 3 asma köprü × 2 yön. |
| `await __yt.mapTest.tunnels({only?})` | Uzun tünellerde ağza girer, ışınlanmayı ve çıkış rampasını doğrular. |
| `await __yt.mapTest.walls()` | Tüp gövdesinin içinde çizilen bina duvarı üçgenlerini sayar. |
| `await __yt.mapTest.scan()` | 20 bölge × 3×3 karo statik tarama. |
| `await __yt.mapTest.all(tag)` | Hepsini koşar, `.shots/maptest/<tag>.json`'a yazar. Ölçülen süre 9–17 dk. |

Başarı ölçütü: zeminin adım başına sıçraması < 0,3 m ve araç–zemin kopması < 0,3 m. Ayrıca takılma (hız < 1,5 m/s, 2 sn), rotadan çıkma (yanal > 6 m) ve katman hatası (|araç y − rota y| > 1,5 m, 0,4 sn) olmamalı.

**Uyarı:** test sürerken `src/*.js` düzenlenirse Vite sayfayı yeniler ve sonuçlar kaybolur.

### 1.2 Şehir geneli statik tarama: `src/dev/harita-tarama.mjs`
`node --max-old-space-size=4096 src/dev/harita-tarama.mjs <tag>`, yaklaşık 76 sn. Karo dikişleri, delikler, bina–yol ve bina–tüp çakışması, yol ağı istatistikleri. **Ham karo verisine bakar:** çalışma anında yapılan kırpmalar (3.6) bu sayılara yansımaz.

### 1.3 Yardımcı
- `src/world.js` dışa aktarımı: `ramps`, `getDecks` (salt okunur).
- DEV bayrakları: `?rampa=0` (rampa ve tüp yok), `?tup=0` (yalnız tüp yok). 5.3'te kullanıldı.
- Rampa öncesi kodun (f682268) worktree'si: `../yt-rampa-oncesi`. Ölçümler bitti, `git worktree remove ../yt-rampa-oncesi` ile kaldırılabilir.

---

## 2. Sonuçlar

### 2.1 Tüpler: 203 yol (ölçüldü)

| Sonuç | Önce (`once`) | Sonra (`son2`) |
|---|---|---|
| temiz | 162 | **202** |
| yol kotu sıçraması | 28 | 0 |
| yolun üstünde kaldı (katman) | 7 | 0 |
| takıldı | 3 | 0 |
| rotadan çıktı | 2 | 1 |
| yolun altına düştü | 1 | 0 |

Ara adımlar: yalnız süreklilik düzeltmesi (3.4) ile 196, ikinci kollar ve duvar düzeltmesiyle (3.5) 202.
Hızlı alt küme (tüp 8–13, 31, 32, 76, 117): 3/10 → 9/10 → 10/10.

### 2.2 Asma köprüler: 6/6 temiz, önce ve sonra (ölçüldü)
15 Temmuz, FSM ve YSS, iki yönde. Diğer köprü ve viyadükler **sürüş testine sokulmadı**; yalnız statik taramada yer aldılar.

### 2.3 Uzun tüneller: 32 koşu (ölçüldü)
`once` 1 temiz, `son2` **28 temiz**. Bu fark yalnız oyun düzeltmesi **değildir**: `once` koşusundaki test düzeneği hatalıydı, o yüzden "1/32" oyunun gerçek hâlini göstermez. Testte düzeltilenler:
- ışınlanma beklenirken 600 hızlı adımdan sonra vazgeçiliyordu; artık gerçek zamanla bekleniyor;
- önceki koşunun bekleyen ışınlanması ve 4 saniyelik bekleme süresi sonraki koşuya taşıyordu;
- çatalda araç hangi yolda olduğu bilinmeden başlatılıyordu; artık rotanın kendi yoluna oturtuluyor;
- rampasız ağızda düz, uydurma bir rota kullanılıyordu; artık gerçek karo yolu izleniyor. Yol yoksa koşu "veri kusuru" diye sınıflanıyor ve **temiz sayılmıyor**.

Oyun tarafındaki gerçek hata 3.2'de.

### 2.4 Bölge taraması: 20 bölge, 473.733 örnek nokta (ölçüldü)
Önce ve sonra **tüm sayılar aynı**. Düzeltmeler bu sınıfları ne iyileştirdi ne bozdu.

| Kontrol | Adet | Not |
|---|---|---|
| dikiş (karo kenarında kot farkı) | 0 | |
| kot basamağı (0,25–4,5 m) | 0 | |
| kopuk bağlantı | 28 | |
| çıkmaz | 1.021 | çoğu sokak sonu olabilir; ayrıştırılmadı |
| karo kenarında çıkmaz | 2 | |
| dik eğim (> %20) | 933 | Levent 215. Meşru olup olmadığı **doğrulanmadı** |
| yol üstünde arazi | 110 | 46'sı karo kenarında; `conformTerrain` kenar köşelerini atlıyor |
| katman uyuşmazlığı | 49 | |
| yola taşan bina | 212 | |
| bina altı geçit adayı | 91 | |

### 2.5 Şehir geneli tarama (ölçüldü, `tarama-once` = `tarama-son`, birebir aynı)
- **Dikişler:** 13.051 karo çifti, 0 farklı.
- **Delikler:** 20 iç delik (deniz karoları), hiçbir yol deliğe açılmıyor. Dış sınırda 329 yol ucu var. Sınırda `groundAt` null döndüğünden araç düşmüyor, duruyor (kod okuması; sürüşle denenmedi).
- **Bina–yol (733.500 bina):** 422 bina yol ekseninde, 34.276 şerit kenarına taşıyor, 7.005 kaldırımda, 64 geçit adayı. En kötü bölgeler: 4. Levent (%12,8), Bağcılar (%7,58), Sancaktepe, Sultangazi, Ümraniye.
- **Bina–tüp:** 34 tüpte 69 bina (ham veri; çizimde 3.6 ile çözüldü).
- **Yol ağı:** 27.432 uç-düğüm kavşağı, kollar arasında > 0,5 m kot farkı yok; 1.847 ani genişlik değişimi (≥ 2,5 m); 644 katılım/ayrılma adayı. Yalnız uç-düğüm kavşakları sayıldı, çünkü yollar kavşak disklerinde kırpılıyor.

### 2.6 Hâlâ başarısız olan 5 koşu (ölçüldü)
| Koşu | Sonuç | Neden |
|---|---|---|
| Tüp 141, Tekstilkent–Atışalanı Kavşağı | rotadan çıktı (15 m/s, yanal ≈ 6,0 m) | keskin viraj; 9 m/s ile temiz. Test otopilotunun sınırı |
| Ağız 197 | takıldı | tünel çıkışından ~7 m sonra firkete viraj; otopilot duvara yanaşıyor, geri vites bilmiyor. Oyuncunun geçebildiği **elle denenmedi** |
| Ağız 232, Masalcı Sokağı | iki ağız aynı noktada | veri kusuru (232/233) |
| Ağız 460 ve 461 | ağza yol bağlanmıyor | veri kusuru |

---

## 3. Bulunan hatalar ve kök nedenleri

### 3.1 Karşılıklı iki tünel ağzı aynı rampayı paylaşınca yol alçaltılmıyordu ✅
- **Belirti:** tüp 117 (Habibler) "takıldı": tüp yolu 175,6'da bitiyor, devamı 178,6'da kalıyordu.
- **Kök neden:** iki tünel arası kısa açık kesimde iki ağız aynı yolu ters yönde rampa olarak kullanıyor. `rampAt` yalnız en yakın rampayı döndürüyordu. İlk veride 458 rampadan 12 çift çakışıyordu.
- **Düzeltme:** `rampAt`, aynı noktada (yanal ≤ en iyi + 0,75 m, kot ±1 m) çakışan rampaların alçaltmasını toplar, en büyük D ile sınırlar.

### 3.2 Uzun tünel çıkışında araç yanlış kota konuyordu ✅
- **Kök neden:** `resolveTunnel` kotu `findNearestRoad`'dan alıyordu; bu fonksiyon yatayda en yakın yolu verir, kotu bilmez. Örnek: tünel 88 çıkışında yol 128'de, araç 121,6'ya konuyor ve arazinin altında sıkışıyordu.
- **Düzeltme:** önce ağzın kotundaki yol, olmazsa kotu yakın en yakın yol, o da olmazsa ağız kotu. 32 koşuluk testte doğrulandı (2.3).

### 3.3 Test yapaylığı: rampasız ağızda 30 m düz uzatma ✅
Rota gövde kotunda düz uzatılıp araziye giriyordu (tüp 76). Artık ağza bağlanan gerçek yol izleniyor.

### 3.4 Üst üste binen farklı kotlu yollarda araç komşu yola tırmanıyor ya da düşüyordu ✅
- **Kök neden:** `roadProbe`, araç kotunun +1 m bandındaki adaylardan en yükseğini seçiyordu.
- **Düzeltme:** araç bir önceki adımda üstünde olduğu segmenti (`carSeg`) geçiriyor. Aynı segment ya da ona düğümden bağlı olan segment şerit içindeyse ve kotu 1 m'den yakınsa o seçiliyor. `canStand`, `here`, `placeCar` eğim örneklemesi bunu kullanıyor; konum 3 m'den fazla atlarsa (ışınlanma, yeniden doğma) tercih siliniyor.
- İlk taslaktaki 0,25 m eşiği kaldırıldı: kollar ayrılırken fark önce birkaç santimetredir, araç o sırada öteki kola geçip kenarından düşüyordu.
- **Yan bulgu ve düzeltme:** sıkışma kurtarma kodu aracı yarma duvarından yukarı çıkarabiliyordu (~4 m). Artık yalnız zemin araçtan 1,1 m'den az yüksekse geçerli, değilse araç duvardan sekiyor.
- Trafik ve yayalar bu parametreyi geçmiyor, davranışları değişmedi.

### 3.5 Topkapı kümesi ve ağızda birleşen kollar ✅
- **Kök neden 1:** bir tünel ağzında iki yol birleşiyorsa (ör. ağız 26) yalnız biri alçaltılıyordu; öteki ağzın önünde yüksekte kalıyordu.
- **Kök neden 2:** ağız 19 ve 245'te rampa izi devam yolunda 180° geri dönüyordu.
- Buna 3.4'teki komşu kola geçme ekleniyordu.
- **Düzeltme (`scripts/build-ramps.mjs`):** iz geri dönüyorsa kesiliyor (19/245: uzunluk 128→86 m, derinlik 6,4→5,8 m); ağızda birleşen ikinci kollar da aynı derinlikle rampa oluyor. 458 → 482 rampa (24 yeni kol, en dik eğim 0,19). `public/tiles/ramps.json` yeniden üretildi; tüplerden yalnız 8 numara değişti.
- **Çizim düzeltmesi (`src/world.js`):** kollar eklenince çatallarda bir kolun istinat duvarı öteki kolun şeridinden çapraz geçiyor, kolların arasında da arazi kesik kalıp deniz görünüyordu. Duvarın başka bir alçaltılmış yolun şeridine giren parçası artık çizilmiyor, toprak şerit komşu yarmanın kenarında bitiyor, kesilen arazi parçasının altına taban ve yan yüz örülüyor.
- **Doğrulama:** kollu 23 ağzın tamamının çekimine bakıldı. **Kalan:** ağız 112'de duvar dibinde ve ağız 53'ün yanındaki kavşakta küçük mavi aralıklar.

### 3.6 Tüp gövdesine giren binalar ✅ (1 küçük kalıntı)
- 69 binanın 60'ında yalnız bina eteği (tabanın 5 m altı) tüpe giriyordu, 9'unda taban da tavanın altındaydı (tüp 10, 25×2, 26, 38, 65, 102, 136, 139; çoğu ağzın hemen üstünde).
- **Düzeltme:** duvarın yalnız tüpün üstüne gelen kısmı, tüp tavanının hemen üstüne kadar açılıyor (`tubeGaps`). Tüp bina tabanından yüksekse (yamaç, tüp 139) altındaki duvar korunuyor.
- **Ölçüldü:** 34 tüp / 480 üçgen → 1 tüp / 3 üçgen (tüp 3, [7120, 145, −1950]).

---

## 4. Yapılan değişiklikler

| Dosya | Değişiklik |
|---|---|
| `src/main.js` | `carSeg` sürekliliği, sıkışma kurtarma sınırı, `resolveTunnel` çıkış kotu, DEV kancaları |
| `src/world.js` | `rampAt` toplamı; `roadProbe`/`groundAt` `prefer` ve `seg`; `tubeGaps`; çatalda duvar kırpması, şerit kısaltması, yarma tabanı; DEV bayrakları; `ramps`/`getDecks` |
| `scripts/build-ramps.mjs` | geri dönen izin kesilmesi, ikinci kollar |
| `public/tiles/ramps.json` | yeniden üretildi (482 rampa) |
| `src/dev/maptest.js` | yeni: oyun içi testler |
| `src/dev/harita-tarama.mjs` | yeni: şehir geneli statik tarama |

Hepsi `son2` koşusu, statik tarama ve üretim derlemesiyle sınandı.

---

## 5. Performans (ölçüldü)

**Düzen:** Radeon RX 570, 1920×1080, gerçek zamanlı tarayıcı. "Önce" = rampa öncesi kod (f682268, ayrı worktree), "sonra" = bu dalın son kodu. Her nokta iki tur, tabloda ortalama. Tarayıcı paneli gizlendiğinde alınan ölçümler atılıp tekrarlandı. YOL_HARITASI.md'deki eski FPS değerleri başka bir makinede (RTX 3050 Laptop) alındığı için bunlarla karşılaştırılamaz.

### 5.1 Kare süresi (ms), önce → sonra
| Nokta | Yüksek GPU | Yüksek CPU | Orta GPU | Orta CPU |
|---|---|---|---|---|
| sultanahmet | 30,7 → 30,1 | 31,4 → 31,0 | 22,9 → 21,9 | 23,5 → 22,3 |
| galata-koprusu | 24,2 → 23,6 | 24,9 → 23,9 | 18,4 → 16,7 | 20,0 → 16,7 |
| kadikoy-sokak | 27,2 → 27,2 | 11,8 → 10,6 | 22,0 → 21,9 | 11,6 → 10,1 |
| kadikoy-gece | 28,4 → 28,3 | 13,6 → 12,3 | 21,3 → 20,9 | 12,1 → 10,6 |
| 15-temmuz | 21,1 → 21,3 | 8,7 → 7,4 | 16,2 → 16,1 | 11,4 → 9,2 |
| levent | 28,7 → 28,9 | 9,9 → 9,3 | 20,9 → 21,0 | 11,4 → 10,0 |
| bagcilar | 39,2 → 39,0 | 15,7 → 12,0 | 25,4 → 25,2 | 12,4 → 10,9 |
| beykoz | 20,4 → 20,3 | 7,6 → 6,3 | 14,4 → 14,2 | 6,7 → 4,7 |

GPU farkları ölçüm gürültüsü düzeyinde. CPU her noktada biraz düşük görünüyor; bu dalda CPU'yu hızlandıran bir değişiklik hedeflenmedi, bu yüzden kazanç diye sayılmamalı.

### 5.2 FPS (son kod, tur 1 / tur 2) ve bellek
| Nokta | Yüksek | Orta | JS bellek, önce → sonra (MB) | Yüklü karo |
|---|---|---|---|---|
| sultanahmet | 30 / 35 | 44 / 46 | 549 → 645 | 14 |
| galata-koprusu | 43 / 41 | 58 / 60 | 656 → 750 | 28 |
| kadikoy-sokak | 38 / 36 | 45 / 46 | 582 → 656 | 19 |
| kadikoy-gece | 35 / 35 | 48 / 48 | 593 → 660 | 19 |
| 15-temmuz | 48 / 46 | 62 / 63 | 702 → 775 | 22 |
| levent | 35 / 34 | 48 / 47 | 655 → 626 | 25 |
| bagcilar | 26 / 26 | 40 / 40 | 708 → 919 | 25 |
| beykoz | 48 / 50 | 70 / 71 | 559 → 577 | 16 |

**Bellek sonucu kesin değil.** Değer çöp toplama zorlanmadan okundu ve çok oynuyor: bu dalın bir önceki ara sürümünde aynı noktalar 455–773 MB ölçüldü, yani çoğu noktada rampa öncesinden **düşüktü**. Son koşu 8 noktanın 7'sinde rampa öncesinden yüksek. Üçgen sayısı, geometri sayısı (en çok +17) ve karo sayısı neredeyse aynı. Gerçek bir artış olup olmadığı yığın dökümüyle **ayrıca doğrulanmadı**.

### 5.3 Rampa ve tüp sisteminin maliyeti
`drive` ile tüp 117 güzergâhı, 22 m/s, 25 sn, 1500 kare, orta kalite, 846×889. Isınma koşusu hariç üç ölçüm:

| Düzen | p50 (ms) | > 33 ms kare |
|---|---|---|
| rampa öncesi kod | 14,1 / 11,3 / 10,2 | 1 / 5 / 3 |
| bu dal, ara sürüm | 9,7 / 10,2 / 10,3 | 1 / 2 / 1 |
| aynı, `?rampa=0` | 10,4 / 10,5 (üçüncüsü geçersiz: panel gizlendi) | 1 / 1 |
| aynı, `?tup=0` | 10,6 / 10,3 / 10,6 | 0 / 1 / 1 |
| **bu dal, son kod** | 10,8 / 10,9 / 10,4 | 1 / 2 / 2 |

Karo işleme ortalaması her düzende ≈ 1,0–1,3 ms. **Sonuç:** rampa ve tüp sisteminin bu güzergâhta ölçülebilir bir maliyeti yok. Önceki rapordaki "olası kayıp kaynakları" tahminleri doğrulanmadı. Her sürüşte bir adet 65–95 ms'lik kare var; rampa öncesi kodda da var (61–78 ms), kaynağı incelenmedi.

### 5.4 Görsel regresyon
- 8 şehir noktası, `yol-son` ↔ son kod: en çok **%0,8** değişen piksel. Aynı kodun iki çekimi arasındaki gürültü %0,6'ya kadar çıkıyor.
- Tüp içi 3 kare: en çok %0,4.
- Tünel ağzı kareleri: en çok %11 (tunel-56-yol). Gözle bakıldı: fark, birbirinin üstüne binen iki şeridin arasından geçen gereksiz duvarın kalkması (3.5) ve ağaç gürültüsü.

---

## 6. Yol ağı mimarisi: değerlendirme ve öneri

### 6.1 Mevcut veri modelinin sınırları (kod ve veri incelemesi)
- **Şerit sayısı yok:** OSM `lanes` yalnız genişliğe çevriliyor (`w = lanes·3.2 + 0.8`, k0'da 3.5 + 1.6, en çok 24 m). Trafik şeridi genişlikten geri tahmin ediyor (tek yön `floor((w+0.2)/3.4)`). 4→2 geçişi 1.847 "ani genişlik değişimi" olarak görünüyor; bunlar daralma (taper) değil, basamak.
- **Bağlantı yolu bilgisi kayıp:** `_link` sınıfları ana sınıfa katlanıyor. Katılım ve ayrılma ayırt edilemiyor (644 aday yalnız geometriden).
- **`turn:lanes` kullanılmıyor;** kavşakta şerit–şerit bağlantısı yok.
- **Kavşak modeli:** yollar kavşak diskinde (`j`: merkez, yarıçap, sınıf, eğim) kırpılıyor. Disk yuvarlak; gerçek kavşak çokgeni ve bağlantı eğrileri yok.
- **Katman yok:** `layer` yalnız build sırasında kullanılıyor; çalışma anında yalnız kot var. Fizik "kotu en uygun yolu" bulmaya çalışıyor. Üst üste binen farklı kotlu yollar (3.4, 3.5) bu yüzden hatalıydı; `carSeg` sürekliliği oyuncu aracı için ara çözüm, trafik hâlâ eski kuralla seçiyor.
- **Yüzey birleşimi:** her yol kendi şeridini ayrı mesh olarak çiziyor; birleşim yeri disk ve `weldRoadEnds` (0.6 m, ≤ 2.2 m fark) ile gizleniyor.
- **Köprü ve alt geçit:** köprüler `br` bayrağı ve `deckLift` ile yükseltiliyor. Alt geçitte açıklık (clearance) kontrolü yok.

**Yeterli mi?**
- Düz kent dokusu için yeterli.
- Çok katlı kavşaklar (Topkapı, Habibler, Mecidiyeköy türü), ayrılma ve katılma ile 4→2 daralmalar için **yetersiz**.
- Sorunlar fizikte birikiyor (yanlış yola binme) ve görselde basamak olarak görünüyor.

### 6.2 Önerilen model (uygulanmadı, yalnız tasarım)
1. **Bölüm (section) tabanlı yol:**
   - her yol parçası, istasyon aralıklarına bölünmüş şerit listesi taşır (genişlik, tip, yön);
   - şerit sayısı değişimi açık bir "taper" bölümüyle yapılır (uzunluk ≈ 30–60 m).
2. **Bağlantı yolu ve gore:**
   - `_link` korunur;
   - ayrılma ve katılmada gore noktası (iki kaplamanın ayrıldığı istasyon) hesaplanır;
   - gore'dan önce tek kaplama, sonra iki ayrı kaplama çizilir.
3. **Kavşak çokgeni + bağlayıcılar:**
   - disk yerine kollara göre çokgen;
   - kol şeritleri arasında bağlayıcı eğriler (`turn:lanes` varsa ondan);
   - sinyal grupları buna bağlanır.
4. **Katman kimliği + dikey profil:**
   - her yol `layer` (veya kot bandı) taşır;
   - fizik yalnız aracın bulunduğu katmanın ve ona bağlı yolların yüzeylerini aday sayar (3.4'teki `prefer`, bunun ara çözümü);
   - köprü ve alt geçitlerde açıklık kontrolü (≥ 4.5 m) build'de doğrulanır.
5. **Build zamanı doğrulama:** yukarıdakiler `scripts/build-tiles.mjs`'e taşınır. `harita-tarama.mjs` CI benzeri bir kapı olur.

**Gerekçe:** bugünkü hataların büyük kısmı (yanlış yola binme, basamaklı daralma, kavşak boşlukları) bilgi kaybından geliyor. Bilgi OSM'de var (lanes, `_link`, layer, turn:lanes) ama build'de atılıyor.

**Riskler:**
- Karo formatı değişir; tüm karolar yeniden üretilir ve önbellek geçersiz olur.
- Yol mesh, trafik ve fizik birlikte değişir; geniş regresyon yüzeyi oluşur.
- Bellek ve karo boyutu artar (ölçülmedi).
- OSM'de `lanes` ve `turn:lanes` kapsamı İstanbul'da eksik olabilir (ölçülmedi).

**Önerilen sıra:**
1. `prefer` sürekliliği (düşük risk): **yapıldı** (3.4).
2. Build'de `_link` ve `layer`'ı koru, çalışma anında katman filtresi ekle (orta risk).
3. Şerit bölümleri ve taper (yüksek risk).
4. Kavşak çokgeni (yüksek risk).

Büyük adımlar ayrı dallarda, öncesi ve sonrası `mapTest.all` ve tarama karşılaştırmasıyla yapılmalı.

---

## 7. Çözülmemiş sorunlar
1. Beş sürüş koşusu başarısız (2.6): ikisi viraj/otopilot, üçü veri kusuru.
2. Yola taşan binalar: 422 eksende, 34.276 şerit kenarında. Veri kaynaklı, düzeltilmedi.
3. Karo kenarında yol üstü arazi: 46 nokta. Düzeltilmedi.
4. 933 dik eğim segmentinin ve 1.021 çıkmazın meşruluğu doğrulanmadı.
5. Asma köprüler dışındaki köprü ve viyadükler sürüş testine sokulmadı.
6. JS bellek ölçümü gürültülü; gerçek bir artış olup olmadığı belli değil (5.2).
7. Ağız 112 ve 53 yanında küçük mavi aralıklar; tüp 3'te 3 üçgenlik duvar kalıntısı (3.5, 3.6).
8. Ayrılma, katılma ve şerit daralması hâlâ basamak olarak görünüyor; bu veri modelinin sınırı (Bölüm 6).

## 8. Sonraki adım önerileri (öncelik sırasıyla)
1. Bellek: çöp toplama sonrası yığın dökümüyle rampa öncesi ve son kodu karşılaştır.
2. Build'de `_link` ve `layer` bilgisini koru, çalışma anında katman filtresi ekle (6.2-4, orta risk).
3. Karo kenarındaki 46 arazi taşmasını `conformTerrain`'de gider.
4. Diğer köprü ve viyadükleri `bridges()` testine ekle.
5. Şerit bölümleri ve daralma (6.2-1, yüksek risk, ayrı dalda).
