# Yedi Tepe – Aşama 5 Raporu: Yol Kotları, Yan Yol Ağızları, Araç Fiziği

Dal: `feat/asama-5` (yerel, GitHub'a gönderilmedi). Başlangıç: Aşama 4 (`feat/asama-4`).
Eski yol ağı geliştirme sürümünde hâlâ açılabilir: adrese `?net=0`. Son kodla denendi (ölçüldü): yol ağı karosu istenmiyor (0 istek; normal adreste 35), zemin sorgusu çalışıyor, sayfa hatası yok.

Etiketler: **ölçüldü** = test ya da sayım çıktısı, **gözlendi** = ekran görüntüsü veya iz kaydıyla bakıldı, **tahmin** = ölçülmedi.
Bu raporda "insan sürüşü" yok: elle sürüşü ben yapamam. Otomatik pilotun sonuçları ile insanın bakacağı yerler ayrı tutuldu (bölüm 6 ve `SURUS_KONTROL_LISTESI.md`).

## Özet

| Hedef | Sonuç (hepsi ölçüldü, aksi yazmıyorsa) |
|---|---|
| Hakim Sokağı havalanması | **Çözüldü.** Kavşakta 0,4 m oluk giderildi, araca yay-sönümleyici süspansiyon geldi (yapıştırma yok). Hakim testi 4/8 → **8/8 temiz**, en büyük kopma 0,35 → 0,17 m |
| 15 Temmuz'daki iki nokta | **İkisi de çözüldü:** (4652,6; −4977,3) yerel kot düzeltmesiyle, (4798,3; −5374,7) fizikle (orası yaya yolu; Aşama 4 raporundaki "katılma kolu" yanlıştı) |
| Yan yol ağızları | Eğime ve sınıfa göre 6–100 m'lik kübik geçiş; gerçek kottan sapma sınırlı. Eğim kırılması **1.991 → 703**. Bedel: %20–30'dan dik uzunluk ve gerçek kottan sapma arttı (bölüm 4) |
| Kavşak kot farkı (672) | Kot farkıyla v1'de kalan **6**. Ama ana yolun şeridine rampa taşıyan yüzeyleri yakalayan yeni güvence 609 kavşağı v1'de bıraktı; toplam **615** |
| Kaplama boşlukları | 144 / 115 m → **121 / 79 m**; 1 m'den uzun 18 → **5** (kalan en büyük 6,6 m) |
| Bina–yol | Kenar çakışması 474 bina / 0,77 km → **429 / 0,56 km**; otoyolda 204 → 3 m (34 Microsoft taşıt izi boş taban); kırpılamayan 106 → 72. Bina silinmedi |
| Otomatik pilot (5 bölge) | 273/277 → **275/277** |
| Regresyon | Tüp, kol, köprü, tünel **aynı** (202/203, 24/24, 6/6, 28/32). Katman uyuşmazlığı 79 → 58 |
| Trafik | Sıçrama, kaplama dışı, kırmızıda geçen **0**. **Gerileme:** Muallim Naci kavşağında araçlar zeminin 0,6 m üstünde (bolgeler 777: 79 örnek). Ayrıca pilot 3'te tek bir ters yön örneği |
| FPS, bellek, uzun sürüş | Aşama 4 ile aynı koşulda yeniden ölçüldü. FPS 69,5 → 68,8 (fark ölçüm oynaması içinde); bellek tepesi 836 → 828 MB; 20 dakikalık sürüşte büyüme yok |
| İnsan sürüşü | **Yapılmadı.** Ekran görüntüsü ve koordinat kaydı eklendi; bakılacak 33 yer `SURUS_KONTROL_LISTESI.md` dosyasında |

**Bu gece en önemli iki bulgu:**
- Ara sürümde araç Muallim Naci Caddesi'nde 1,5 m havalanıyordu. Kavşak yüzeyi, ağzı v1'de kalan bir yan yolun tırmanışını ana yolun şeridine taşımıştı. Bulunup düzeltildi.
- Ama aynı kavşakta trafik araçları için küçük bir gerileme kaldı (bölüm 7.1, Aşama 6 önerisi 1).

---

## 1. Bulunan sorunlar

Önem sırasıyla. Hepsi bu aşamada bulundu ya da Aşama 4'ten devredildi.

1. **Levent, Hakim Sokağı (%27):** araç tepede ve alt kavşakta zeminden kopuyordu. Aşama 4 kodu ve karosuyla bu gece ölçüldü: 8 sürüşten 4'ü temiz, en büyük kopma 0,35 m, sıçrama 0,48 m. İki ayrı neden çıktı: kavşak yüzeyinde 0,4 m'lik oluk ve araç fiziğinde düşey hareketin süzgeçle yapılması (bölüm 2).
2. **15 Temmuz, iki geometri basamağı** (Aşama 4'ten):
   - (4652,6; −4977,3): yan yol caddeye 0,47 m yüksekten bağlanıyordu.
   - (4798,3; −5374,7): 0,3 m sıçrama.
3. **Yan yol ağızları:** Aşama 4'teki düzleme her ağızda en kısa %20'lik geçişi seçiyordu. Eğim kırılması 608 → 1.991'e çıkmıştı.
4. **Kavşak kot farkı:** 672 kavşak eski sistemde (v1) kalıyordu.
5. **Kalan kaplama boşlukları:** 144 boşluk; 1 m'den uzun 18 tane.
6. **Bina–yol:** 474 bina kaplama kenarına giriyordu, 106 bina kırpılamamıştı.
7. **Bu aşamanın kendi ara sürümlerinde çıkıp düzeltilen gerileme ve hatalar** (ayrıntı bölüm 2):
   - Uzun ağız geçişi yokuşta yolu gerçek kotunun 2,4 m altına sarkıttı; arazi yolun üstünde kaldı (harita taraması 108 → 310).
   - Sapma sınırı bazı ağızları v1'de bıraktı; 15 Temmuz'da trafik araçları yüzeyin 1 m altında kaldı.
   - Muallim Naci Caddesi'nde (4844; −5635) kavşak yüzeyi bir yan yolun 3 m'lik tırmanışını ana yolun şeridine taşıdı; araç 1,5 m havalandı (otomatik pilot, 15 Temmuz 3 görev).

## 2. Kök nedenler

**Hakim Sokağı havalanması (ölçüldü, iz kaydıyla).**
- *Kavşak yüzeyi:* kulak kırpma üçgenlemesi eğimli kolun alçak köşesinden karşı köşeye uzun, ince üçgenler kuruyordu. Kenar boyunca kot doğrusal kaldığı için iç noktalar arasında 0,4 m'lik oluk açılıyordu (1985,7; −7852,3).
- *Kavşak köşe kotu:* köşe noktaları eksen örneklerinin uzaklık ağırlıklı ortalamasıydı. Dik kolun köşesi karşı yolun kotunu alıp kolun 0,5 m üstünde kalıyordu.
- *Araç fiziği:* gövde kotu zemine saniyede 18 kat yaklaşan bir süzgeçle bağlıydı. Tepede zemin ani düşünce gövde 26 m/sn² ile sabit "düşüyor", çıkışta ise zemine yapışıyordu. Fiziksel bir yay ya da sönüm yoktu.

**15 Temmuz (4652,6; −4977,3) (ölçüldü).** Yan yol 229744147 ana yoldan çıkınca 14 m'de 2,8 m tırmanıp öteki kavşağa ulaşıyor. Ağız düzlenemiyor, kavşak kot farkıyla v1'de kalıyordu. Şehir genelindeki kurallar bunu güvenle çözemedi; yerel düzeltme gerekti.

**15 Temmuz (4798,3; −5374,7) (ölçüldü).**
- **Aşama 4 raporunda yanlış yazdım:** 1106158076 bir katılma kolu değil, bir **yaya yoludur** (footway).
- Bu yaya yolunun ucu caddenin kaplamasına kendi kotuyla 0,3 m yüksekten giriyor.
- Araç fiziğinin "kendi yolunda kal" kuralı yola eksene uzaklıkla puan veriyordu. Yaya yolunun ekseni daha yakın olduğu için araç ona geçiyordu.

**Yan yol ağzı eğim kırılması (ölçüldü).** Aşama 4 düzlemesi sabit en kısa geçişi seçiyordu. Dik sokakta geçiş bitince yol kendi eğimine bir anda dönüyordu.

**Ara sürüm gerilemeleri (ölçüldü):**
- *Yolun gerçek kotunun altına sarkması:* yokuşta düz başlayan kübik geçiş uzadıkça özgün profilin altına iniyordu (Sarıbal Arkası Sokağı, 55 m'de 2,4 m).
- *Trafiğin yüzey altında kalması:* sapma sınırına uyan geçiş çok dik çıkınca ağız v1'de kaldı (bütün harita: v1'de kalan dik ağız 2.197 → 3.411). 15 Temmuz'da servis yolu Muallim Naci Caddesi'nin kaplaması içinde 8 m'de 1,6 m tırmanıyordu.
- *Ana yolda rampa:* bunun için eklediğim gevşek seçim bu kez "en ucuz" geçişi alıyordu. Sahil Çıkmazı Sokağı gerçek kotunun 3,6 m üstüne kalktı.
  - Aynı yerde ağzı v1'de kalan başka bir yan yolun 3 m'lik tırmanışı ana kaplamanın içinde başlıyordu.
  - Kavşak yüzeyi yalnız kolların ekseninde denetleniyordu. Ana yolun şeritlerine taşınan 2 m'lik rampayı görmedi.

**Otoyoldaki binalar (ölçüldü).** Derin (≥ 2 m) kaplama çakışmasındaki 35 otoyol binasının 35'i de OSM'de yok. Bunlar Microsoft Building Footprints verisinde şeritteki TIR ve otobüslerin bina sanılması (28–67 m²).

**İki büyük boşluk (ölçüldü).** İki yol tek düğümde U dönüşüyle birleşince uç gönyesinin yönü tersine dönüyor, son dörtgen kendi üstüne bükülüyordu: (−17095; −10414) 3,6 m ve (−13936; −10843) 4,6 m.

## 3. Yapılan değişiklikler

| Commit | Dosya | Ne değişti |
|---|---|---|
| `459f7def` | `scripts/build-net.mjs` | Yan yol ağzında değişken uzunluklu (6–100 m) kübik kot geçişi. Kenarda eğim 0, sonda yolun kendi kotu ve eğimi. Uzunluk yol sınıfına ve eğime göre en kısa uygun değer. Köprü, tünel ve rampaya girmez. Kavşak kesim basamağı sayacı |
| `391681f6` | `scripts/net/shape.mjs` | Kavşak yüzeyi kotu: kolların eksene dik izdüşümü, kaplama kenarına uzaklıkla ağırlıklı; eğimli kollarda kaplamanın iki yanına ara nokta |
| `2b9a7d6d`, `a058c1fc` | `src/world.js` | Fizik: aynı kottaki araç kaplaması yaya yolunun ucuna tercih edilir; araç yolundaki araç için yaya yolu süreklilik adayı değil |
| `ed5c2901` | `scripts/build-net.mjs`, `scripts/net/yerel-kot.json` (yeni) | Elle onaylanan yerel kot düzeltmesi. İlk ve tek kayıt: 15 Temmuz (4646; −4988) düğümü 1,3 m indirildi, etki 30 m'de söner. Köprü ve tünel değişmez |
| `92cf7a14` | `scripts/build-net.mjs`, `scripts/net/preview.mjs` | U dönüşünde (100°'den keskin) uç gönyesi yok |
| `f217cccf` | `scripts/net/shape.mjs` | Kavşak üçgenlemesi: iç noktalardan sonra Delaunay kenar çevirme |
| `5019dc6d` | `src/main.js` | Araç fiziği: düşey yay-sönümleyici süspansiyon, eğime göre çekiş (aşağıda) |
| `303aaa99` | `scripts/net/bina.mjs`, `src/world.js` | Otoyol şeridindeki Microsoft taşıt izleri boş taban olarak yazılır; oyun çizmez, çarpışmaz. OSM binalarına dokunulmaz |
| `febdebe1` | `src/dev/surus.js` | Elle sürüş: J işareti ekran görüntüsünü de kaydeder; `?git=x,z[,yön]` başlangıç noktası |
| `b70ede12` | `scripts/build-net.mjs` | Ağız geçişinde gerçek kottan sapma sınırı: ağız farkının ötesinde 0,35 m |
| `6efffcf6`, `df479fbb` | `scripts/build-net.mjs` | Sınıra uyan geçiş çok dikse sapması en küçük dik olmayan geçiş alınır, o da 1 m'yi aşarsa ağız v1'de kalır |
| `df479fbb`, `fcdecb87` | `scripts/build-net.mjs` | Şerit güvencesi: kümenin en üst sınıf yolunun şeritlerinde yüzey kendi kotundan 0,5 m'den çok saparsa kavşak v1'de kalır. Kesişen ya da Y ayrımındaki eş sınıf kolun kaplaması sayılmaz |
| `6b2890fa` | `public/tiles/net/*.json` | Yol ağı bütün harita için yeniden üretildi. Ana karolar (`public/tiles/*.json`) değişmedi |
| – | `SURUS_KONTROL_LISTESI.md` (yeni) | İnsan sürücünün bakacağı yerler, adres ve tuşlarla |

**Araç fiziği ayrıntısı (`src/main.js`).**
- Gövde, iki aksın altındaki zemine (ağırlık merkezinin izdüşümü) yay (k = 78 1/sn²) ve sönümleyici (c = 10,5 1/sn) ile bağlı.
- Yay yalnız iter. Tepede yük kalkarsa gövde serbest düşer; yapıştırma yok. Gövde zeminin en çok 8 cm altına inebilir (tampon).
- Zeminin düşey hızı = ileri hız × dingil boyunca eğim. Kare farkından hesaplanınca kaldırım basamağı 6–9 m/sn'lik bir "fırlatma" veriyordu.
- Çekiş, fren ve el freni cos(eğim) ile çarpılır; araç havadayken sıfırdır.
- Zeminden 12 cm'den çok ayrılan araç "havada" sayılır.

**Bilerek yapılmayanlar:**
- Görsel kalite düşürülmedi.
- Hiçbir bina silinmedi; otoyoldaki 34 taşıt izi yalnız boş taban olarak yazıldı.
- Ana karolar yeniden üretilmedi.

## 4. Ölçümler: Aşama 4 → Aşama 5

Bütün harita, son karolar (`6b2890fa`), çevrimdışı denetimler. **Hepsi ölçüldü.** "A5 ara" sütunu bu gece bulunan rampa hatası düzeltilmeden önceki karolardır (`98fb7530`); bir sonraki adımın bedelini göstermek için yazıldı.

**Kavşak ve ağız (üretici sayaçları, blok payları dahil):**

| | Aşama 4 | A5 ara | **Aşama 5** |
|---|---|---|---|
| Kavşak kot farkı yüzünden v1'de | 672 | 52 | **6** |
| Kavşak şerit güvencesiyle v1'de (yeni) | – | – | **609** |
| Kot nedeniyle v1'de kalan kavşak toplamı | 672 | 52 | **615** |
| Kavşak poligonu | – | – | 223.173 |
| Kavşak kesim basamağı ≥ 10 / 20 / 35 cm | – | 743 / 151 / 53 | **635 / 97 / 17** |
| Yan yol ağzı düzeltilen | 52.077 | 48.538 | 49.460 |
| Ağız v1'de: dik | – | 3.411 | **2.489** |
| Ağız: sapma sınırını en çok 1 m aşan gevşek geçiş | – | – | 922 |
| Ağız: gevşek geçiş de 1 m'den çok sapacağı için v1'de | – | – | 302 |
| Ayrım: kot çelişkisi / uyuşmazlığı / bitmeyen | 931 / 326 / 14 | 946 / 328 / 14 | 944 / 328 / 14 |

Notlar:
- "A5 ara"daki 52, ana yolun şeridine rampa taşıyan kavşakları da kuruyordu. Şerit güvencesi bunlardan 609'unu yakaladı (bölüm 2). Muallim Naci Caddesi örneğinde rampa 2 m'ydi; Levent bölgesinde yakalananların çoğu 0,5–0,8 m (ölçüldü, 3.968 kavşaktan 19'u).
- Bu 609 kavşak artık v1 yüzeyinde (Aşama 3 kalitesi). Aşama 4'te bunlardan kaçının yüzeyle kurulduğu ayrıca sayılmadı. Yükseklik yüzünden v1'de kalan toplam (615) Aşama 4'ün 672'sinden az, ama "A5 ara"daki 52'den çok. 52 sayısı yanlış güveni gösteriyordu.

**Kaplama ve kot denetimleri:**

| Denetim | Aşama 4 | A5 ara | **Aşama 5** |
|---|---|---|---|
| Kaplama boşluğu (`net-bosluk`) | 144 / 115 m | 121 / 79 m | **121 / 79 m** |
| Boşluk > 1 m / > 3 m | 18 / 3 | 5 / 1 | **5 / 1** |
| Kavşak yüzeyi – yol ekseni > 50 cm (`net-kot`) | 154 poligon, 55,1 m | 6 / 2,02 m | **1 / 0,12 m** (en çok 0,51) |
| Ortak düğümde kot kopması > 15 cm | 2 (0,25 m) | 2 | 2 (0,25 m) |
| Kavşak içinde kaplamasız eksen | 58 poligon, 11,5 m | 60 / 12,4 m | 59 / 12,2 m |

**Eğim ve gerçek kottan sapma** (k ≤ 3, w ≥ 4, köprü ve tünel hariç; 17.282 km):

| | v1 (gerçek kot) | Aşama 4 | A5 ara | **Aşama 5** |
|---|---|---|---|---|
| %20'den dik | 135,4 km | 155,9 km | 172,5 km | **172,6 km** |
| %25'ten dik | 38,8 km | 48,4 km | 49,6 km | **54,6 km** |
| %30'dan dik | 10,2 km | 12,8 km | 11,3 km | **14,1 km** |
| %40'tan dik | 0,60 km | 0,78 km | 0,61 km | **0,64 km** |
| Eğim kırılması > %18 (adet) | 461 | 1.991 | 708 | **703** |
| Gerçek kottan > 0,5 m sapan | – | 127,2 km | 208,4 km | **217,0 km** |
| > 1 m | – | 23,6 km | 32,3 km | **37,3 km** |
| > 2 m | – | 0,69 km | 0,34 km | **1,16 km** |

**Bedel (ölçüldü):**
- Yan yol ağzı geçişi Aşama 4'teki "en kısa %20" kuralından yumuşak kübik eğriye geçti. Eğim kırılması 1.991 → 703 (−%65); en dik %40+ kısım 0,78 → 0,64 km.
- Karşılığında geçişler uzadı:
  - Yol, gerçek kotundan daha uzun bir boyda sapıyor (> 1 m: 23,6 → 37,3 km).
  - %20 / %25 / %30'dan dik uzunluk arttı.
- Son adımda dik ağızlara 1 m'ye kadar gevşek geçiş verildi (922 ağız). Bu adım 2 m'den çok sapan uzunluğu 0,34'ten 1,16 km'ye, %30'dan diki 11,3'ten 14,1 km'ye çıkardı. Bunun yerine ağzı v1'de bırakmak trafik araçlarını yüzeyin altında bırakıyordu (bölüm 2).
- `net-kot`'un kendi ölçüsünde (yalnız kotu v2 ile değişen yollar) %20'den dik uzunluk 140,8 → 135,3 km. İki ölçü farklı yol kümelerine bakıyor; ikisi de doğru, çelişki değil.

**Kalan boşluklar (> 1 m, ölçüldü).** 13'ü kapandı, yenisi çıkmadı:

| Uzunluk | Yer | Yol |
|---|---|---|
| 6,6 m | (4563,2; 815,5) | k1, 1245747180 |
| 1,5 m | (−5786,6; −1056,3) | k1, 1245643561 |
| 1,5 m | (10677,3; 3178,5) | k3, 1027469301 |
| 1,4 m | (−17331,9; −8347,1) | k1, 233149235 |
| 1,1 m | (13020,8; 9475,4) | k1, 1192513786 |

Köprü ayakları ve üst geçitler kapatılmadı: denetim yalnız yolun kendi katındaki kaplamaya bakar (kot farkı en çok 1 m).

**Bina–yol (`net-bina.mjs`, 20.260 km yol):**

| | Aşama 4 | **Aşama 5** |
|---|---|---|
| Yol ekseni bina içinde | 12 bina, 21,6 m | 12 bina, 21,7 m (değişmedi) |
| Kaplamanın bir kısmı bina içinde | 474 bina, 0,77 km | **429 bina, 0,56 km** |
| Bunun otoyolda (k0) olanı | 203,9 m | **2,9 m** |
| Kırpılamayan bina | 106 | **72** |
| Otoyolda boş taban yazılan taşıt izi (OSM'de yok) | – | 34 |

- Otoyoldaki düşüş Microsoft taşıt izlerinden geldi (bölüm 2).
- Kırpılamayanların 106 → 72 düşüşü de aynı yerden: 106 − 34 taşıt izi = 72. Kalan 72 OSM binası; bina kuralı değişmedi, tabanları çok küçüleceği için yerinde bırakıldılar (bölüm 7).
- Kalan 429 kenar çakışmasının 304 m'si sokaklarda (k2), 116 m'si ana yollarda (k1).

## 5. Regresyon ve performans

**Harita regresyonu** (ölçüldü: `node scripts/test/harita.mjs`, son kod ve son karolar, 04:56–06:08). Yöntem ve koşullar Aşama 4 ile aynı; hiçbir test silinmedi, koşulu değiştirilmedi.

| Test | Aşama 4 | **Aşama 5** |
|---|---|---|
| Tüp yolları | 202 / 203 | **202 / 203** |
| Birleşen kollar | 24 / 24 | **24 / 24** |
| Asma köprüler | 6 / 6 | **6 / 6** |
| Uzun tüneller | 28 / 32 | **28 / 32** |
| Tüp içinde bina duvarı | 1 tüp, 3 üçgen | aynı |

Başarısız olanlar Aşama 4'tekilerle aynı: tüp 141 (Tekstilkent – Atışalanı Kavşağı) ve tünel ağızları 197, 232, 460, 461.

**Statik tarama:**

| Ölçü | Aşama 4 | **Aşama 5** | Not |
|---|---|---|---|
| Çıkmaz | 1.021 | 1.021 | |
| Kopuk bağlantı | 51 | 52 | +1; ayrıca bakılmadı |
| Kot basamağı | 0 | 0 | |
| Katman uyuşmazlığı | 79 | **58** | |
| Yolun üstünde arazi | 108 | 110 | +2. Ara sürümde 310'a çıkmıştı (yolun gerçek kotun altına sarkması); sapma sınırıyla geri geldi |
| Yolun üstünde arazi, karo kenarında | 47 | 49 | Karo kenarındaki arazi yola uydurulmuyor (Aşama 4'te de vardı) |
| Yola taşan bina | 14 | 14 | |
| Bina altı geçit | 44 | 44 | |
| Dik eğimli parça | 2.255 | **2.221** | Örnek nokta 529.384 → 530.401 |
| Dikiş | 0 | 0 | |

**Hakim Sokağı** (ölçüldü, iki rota × iki yön × 14 ve 20 m/sn, rota kotları son karodan):

| | Aşama 4 kodu + karosu | **Aşama 5** |
|---|---|---|
| Temiz sürüş | 4 / 8 | **8 / 8** |
| En büyük zeminden kopma | 0,35 m | **0,17 m** |
| En büyük zemin sıçraması | 0,48 m | **0,04 m** |

Aşama 4 sütunu bu gece Aşama 4'ün kodu ve karolarıyla, aynı test ve aynı hızlarla ölçüldü. Kalan 0,17 m'lik kopma tepede, (1882; −7913) çevresinde; test bunu temiz sayıyor. İnsan sürüşünde nasıl hissedildiği kontrol listesinde (A1). Bu ara sürümde yay modelinin ilk hali kaldırım basamağında 1,5–1,7 m fırlatıyordu; düzeltildi (bölüm 3).

**Trafik** (ölçüldü: `node scripts/test/trafik.mjs <adres> <etiket> <küme> 360 <tohumlar>`). İki sürüm bu gece aynı komutla, aynı süre ve tohumlarla, sırayla ölçüldü. Aşama 4 sütunu Aşama 4'ün kodu ve karolarıyla alındı. Aşama 4 raporundaki trafik tablosu farklı sürelerle koşulmuştu; bu tablo onun yerine geçer.

Sütunlar: sıçrama / ters yön / kaplama dışı / üst üste / yükseklik.

| Küme, tohum | Aşama 4 | **Aşama 5** | Kırmızıda geçen (A4 / A5) |
|---|---|---|---|
| mahmutbey, 777 | 0 / 0 / 0 / 4 / 0 | 0 / 0 / 0 / 12 / 0 | ışıksız |
| mahmutbey, 1 | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / **64** / 0 | ışıksız |
| mahmutbey, 2 | 0 / 0 / 0 / 12 / 0 | 0 / 0 / 0 / 17 / 0 | ışıksız |
| mahmutbey, 3 | 0 / 0 / 0 / 7 / 0 | 0 / 0 / 0 / 0 / 0 | ışıksız |
| mahmutbey, 4 | 0 / 0 / 0 / 8 / 0 | 0 / 0 / 0 / 7 / 0 | ışıksız |
| isik, 777 | 0 / 0 / 0 / 1 / 1 | 0 / 0 / 0 / 3 / 0 | 0 / 0 |
| isik, 1 | 0 / 0 / 0 / 3 / 0 | 0 / 0 / 0 / 5 / 0 | 0 / 0 |
| isik, 2 | 0 / 0 / 0 / 0 / 1 | 0 / 0 / 0 / 7 / 0 | 0 / 0 |
| bolgeler, 777 | 0 / 0 / 0 / 0 / 7 | 0 / 0 / 0 / 1 / **88** | 0 / 0 |
| bolgeler, 1 | 0 / 0 / 0 / 17 / 8 | 0 / 0 / 0 / 1 / 13 | 0 / 0 |
| pilot, 777 | 0 / 0 / 0 / 60 / 0 | 0 / 0 / 0 / 8 / 0 | 0 / 0 |
| pilot, 3 | 0 / 0 / 0 / 25 / 0 | 0 / **1** / 0 / 25 / 0 | 0 / 0 |

Notlar:
- **Sıçrama, kaplama dışı ve kırmızıda geçen** iki sürümde de bütün koşularda 0.
- **Yükseklik (gerileme):** bolgeler 777'deki 88 örneğin 79'u tek yerde: 15 Temmuz, Muallim Naci Caddesi (4854; −5635). Araçlar zeminin 0,6 m üstünde. Kalan örnekler iki sürümde de olan Sultanahmet (−247; 201) noktası (0,4 m).
  - Neden (ölçüldü): Sahil Çıkmazı Sokağı'nın ağzı artık v1'de kalıyor (gevşek geçiş de 1 m'den çok sapacaktı). Bu yolun v1 kotu ana yolun kaplaması içinde 0,9 m yükseliyor.
  - Aşama 4'ün kısa düzlemesi bu kısmı ana yolun kotuna indiriyordu.
  - Aynı kavşak Aşama 5'te şerit güvencesiyle v1'e döndü; araç sürüşünde temiz (bölüm 6), trafik araçlarında değil.
- **Üst üste** bir yakınlık ölçüsü, çarpışma değil. Koşudan koşuya çok oynuyor (Aşama 4'te pilot 777: 60, Aşama 5'te 8). Mahmutbey tohum 1'deki 64'ün 63'ü tek bir araç çiftinden (−13046; −5940); ara sürümde de aynıydı (ölçüldü). Nedenine bakılmadı.
- **Ters yön 1** (pilot 3, (−3708,3; −2559,8), yol 963199956, tek örnek): ara sürümde de vardı, Aşama 4'te yok. Nedenine bakılmadı.
- Işıklı kümelerde lambası olmayan ya da evresi farklı kol 0.

**FPS** (ölçüldü: `node scripts/test/fps.mjs`, 1920×1080, yüksek kalite, dikey eşitleme yok, headless Chrome, RTX 3050 Laptop, i5-12500H).
- Sürümler dönüşümlü ölçüldü: A5 → A4 → A4 → A5. Her ölçüm 2 tur; tablo dört turun ortalaması.
- Ölçüm sırasında başka test koşmadı. Kullanıcının uygulamaları (Chrome, Spotify, Discord) kapatılmıştı; yalnız Görev Yöneticisi açıktı.
- Bu yüzden mutlak değerler Aşama 4 raporundakinden ~8 FPS yüksek; o ölçüm açık bir Chrome penceresiyle alınmıştı. Aşama 4 sütunu bu gece yeniden ölçüldü.

| Nokta | Aşama 4 FPS | **Aşama 5 FPS** | CPU ms (A4 / A5) | GPU ms (A4 / A5) |
|---|---|---|---|---|
| sultanahmet | 65,25 | **66,50** | 13,69 / 13,98 | 15,27 / 14,87 |
| 15-temmuz | 88,50 | **88,00** | 4,61 / 5,29 | 11,44 / 11,50 |
| levent | 73,25 | **71,00** | 4,38 / 4,59 | 13,71 / 14,11 |
| bagcilar | 58,50 | **58,25** | 5,28 / 5,59 | 17,13 / 17,20 |
| galata-koprusu | 91,25 | **89,25** | 10,91 / 11,10 | 10,96 / 11,11 |
| yol-otoyol | 57,75 | **57,25** | 5,39 / 5,45 | 17,38 / 17,45 |
| yol-bagcilar | 52,25 | **51,50** | 5,55 / 5,74 | 19,16 / 19,38 |
| **Ortalama** | **69,5** | **68,8** | 7,12 / 7,39 | 15,01 / 15,09 |

- Karede 13,40 / 13,38 milyon üçgen, iki sürümde de 1.133 çizim çağrısı.
- Fark −0,7 FPS (%1). Aynı sürümün iki ölçümü arasındaki fark da 1,4 FPS'e kadar çıktı; yani fark ölçüm oynaması içinde.
- Yine de 7 noktanın 6'sında A5 biraz düşük ve CPU ortalaması +0,27 ms. Kaynağı ölçülmedi. Yeni süspansiyon karede iki zemin sorgusu yapıyor; bunun etkisi bu kadar olabilir (**tahmin**).
- Görsel kalite değiştirilmedi.

**Karo kurma ve bellek** (ölçüldü: `node scripts/test/bellek.mjs`; aynı 60 duraklı güzergâh, 3 tur; iki sürüm bu gece aynı koşulda):

| | Aşama 4 | **Aşama 5** |
|---|---|---|
| Karo kurma süresi (toplam) | 35,4 sn | **34,8 sn** |
| En uzun tek kurma dilimi | 19,8 ms | 22,7 ms |
| Bellek tepesi (JS + diziler) | 836 MB | **828 MB** |
| Tur sonunda canlı bellek (1. / 3. tur) | 386 / 386 MB | 386 / 386 MB |
| Geometri / doku sayısı tur sonunda | 516–517 / 118 | 517 / 118 |

**Sızıntı yok:** üç turda canlı bellek, geometri ve doku sayısı sabit (ölçüldü).

**Uzun sürüş** (ölçüldü: `node scripts/test/uzun-surus.mjs <adres> <etiket> 20`).
- 20 dakika gerçek zamanlı sürüş: oyun döngüsü, trafik, yayalar ve ışıklar açık.
- Kamera 30 m/sn ile Beylikdüzü–Kadıköy güzergâhında gidiyor, sonra geri dönüyor (36 km).
- İki sürüm bu gece aynı koşulda sırayla ölçüldü.

| | Aşama 4 | **Aşama 5** |
|---|---|---|
| Ortalama FPS (başsız, gerçek zamanlı) | 49,5 | **49,6** |
| CPU ortalaması / kare | 9,11 ms | 9,18 ms |
| 33 ms'yi aşan kare | 2.102 / 58.262 | 2.066 / 58.331 |
| 50 ms'yi aşan kare | 10 | 14 |
| En uzun kare | 300 ms | 300 ms |
| Bellek tepesi (JS + diziler) | 817 MB | **777 MB** |
| Canlı bellek: ilk / en çok / son | 494 / 654 / 435 MB | 493 / 658 / 438 MB |
| Sekme işlemi (en az – en çok) | 829 – 1.162 MB | 825 – 1.132 MB |
| GPU işlemi (en az – en çok) | 1.666 – 2.020 MB | 1.673 – 2.038 MB |

- **İki sürüm uzun sürüşte aynı:** bellek büyümüyor; canlı bellek yoğun bölgede yükselip seyrek bölgede iniyor.
- 33 ms'yi aşan kare sayısı Aşama 4 raporundaki 326'dan çok yüksek, ama iki sürümde de aynı (2.102 / 2.066). Bu karelerin çoğu 33,6–33,8 ms. Başsız tarayıcının kare zamanlaması eşiğin hemen üstünde kalıyor; koşul farkından geliyor, sürüm farkından değil (ölçüldü: aynı gece iki sürüm aynı sonuç). Kare zamanlamasının neden değiştiğine bakılmadı.

## 6. Otomatik pilot ve insan sürüşü

**İkisi ayrı tutuldu.**
- *Otomatik pilot:* ölçer. Her görevi aynı biçimde sürer; kesin ve göz bulgularını koordinatıyla yazar.
- *İnsan sürüşü:* bu aşamada **yapılmadı.** Ben gerçek bir oyuncu gibi klavyeyle süremem. Sistem hazır; bakılacak yerler `SURUS_KONTROL_LISTESI.md` dosyasında ve bölüm 8'de. Pilotun "temiz" dediği yer, insan gözünün de temiz bulacağı anlamına gelmez.

**Elle sürüş için eklenenler (gözlendi, bir kez denendi):**
- J tuşu işaretle birlikte o anın ekran görüntüsünü `.shots/surus/elle-<bölge>-<saat>-isaret<N>.png` olarak kaydeder; kayıtta konum, yön, hız ve yol kimliği vardır.
- `?git=x,z[,yön]` aracı doğrudan o noktaya koyar. Kontrol listesindeki her satırın adresi bununla açılır.

**Otomatik pilot** (ölçüldü: `node scripts/test/surus.mjs <adres> a5 oto hepsi`, son kod ve son karolar, 04:56–06:33):

| Bölge | Aşama 4 (son) | **Aşama 5** | Kalan bulgu |
|---|---|---|---|
| Mahmutbey | 114 / 114 | **113 / 114** | Bağlantı kolunda 0,5 m kaplama boşluğu, −0,42 m düşüş (−12262,3; −5634,4) |
| Sultanahmet | 38 / 39 | **39 / 39** | – |
| Levent | 46 / 47 | **47 / 47** | Hakim Sokağı artık temiz |
| Galata Köprüsü | 51 / 51 | **51 / 51** | – |
| 15 Temmuz | 24 / 26 | **25 / 26** | Leylekyuvası Sokağı'na çıkan sokakta (4064,6; −5712,3) 0,64 m kot basamağı |
| **Toplam** | 273 / 277 | **275 / 277** | 105,6 km |

- Aşama 4'te kalan dört bulgudan üçü kapandı: Hakim Sokağı, 15 Temmuz'daki iki geometri basamağı ve Sultanahmet'teki tekrarlanmayan çarpma kaydı.
- **Mahmutbey'deki yeni bulgu:** bu görev Aşama 4'te temizdi.
  - Bu noktada yol kotları Aşama 4 ile aynı ve iki sürümde de kavşak yüzeyi yok (ölçüldü). Geometri değişmedi.
  - Fark büyük olasılıkla yeni süspansiyondan geliyor: eski süzgeç 0,5 m'lik boşluğun üstünden aracı taşıyordu, yeni yay aracı içine düşürüyor (**tahmin**, ayrıca denenmedi).
  - Boşluk listesinde (`net-bosluk`) yok. Denetim 0,5 m'de bir örnekliyor; bu kadar kısa bir boşluk iki örneğin arasında kalabilir (**tahmin**).
- **15 Temmuz'daki yeni bulgu:** yol 217529324'te (k2, %17).
  - v1'de bu virajda yol 1,2 m'lik basamaklar halinde iniyordu (Aşama 4 bunu olduğu gibi bırakmıştı).
  - Aşama 5'te kot yumuşak iniyor. Ama viraj içinde iki parçanın kesişiminde her parça kendi kotunda enine düz kalıyor ve 0,64 m fark çıkıyor.
  - Araç 3,5 m/sn ile virajın iç kenarından geçerken buna basıyor (iz kaydıyla).
- **Ara sürüm uyarısı:** bu gece ara karolarla (`98fb7530`) yapılan koşuda 15 Temmuz 23 / 26'ydı. Muallim Naci'de araç 1,5 m havalanıyordu (bölüm 2). Son karolarda bu yer temiz.

## 7. Çözülemeyen sorunlar

Önem sırasıyla. Hepsi ölçüldü ya da iz kaydıyla bakıldı; nedeni bilinmeyenler öyle yazıldı.

1. **15 Temmuz, Muallim Naci Caddesi kavşağı (4849,4; −5635,3) – trafik gerilemesi.**
   - Yan yol 229738029 düğümden çıkınca 7 m içinde 3 m tırmanıyor (v1 verisi, %40). Ağzı düzlenemiyor.
   - Sahil Çıkmazı Sokağı'nın gevşek geçişi de 1 m'den çok sapacağı için o da v1'de kalıyor. Kavşak şerit güvencesiyle v1'de.
   - Araç sürüşü temiz, ama trafik araçları burada zeminin 0,6 m üstünde görünüyor (bolgeler 777: 79 örnek; Aşama 4: 0).
   - Ayrıca v1'deki yan yol şeridi caddenin kaplamasının 1,8 m üstünden geçiyor. Aşama 4'te de böyleydi; yukarıdan bakan bir sorgu (ör. kamera, yaya) o yüzeyi bulur.
2. **Kot nedeniyle v1'de kalan 615 kavşak** (609 şerit güvencesi + 6 kot farkı).
   - Bu yerlerde yüzey Aşama 3–4 kalitesinde: yollar kendi kotunda üst üste biner.
   - Aşama 4'te bu sayı 672'ydi. Bu gecenin ara sürümündeki 52 ise ana yolun şeridine rampa taşıyan yüzeyleri saymıyordu.
3. **Y ayrımı ve çok katlı ayrım (incelendi, uygulanmadı).**
   - Ayrım kot çelişkisi 944, kot uyuşmazlığı 328, bitmeyen 14; Aşama 4'te 931 / 326 / 14.
   - Bunlar bir kolu yukarı, öbürü aşağı giden ayrımlar. Tek düzlem yüzey ya kolu kırar ya da duvar yapar.
   - Gereken şey ayrımda iki yüzey ve aralarında bir dikiş. Bu yeni bir yüzey türü; bu aşamaya sığmadı.
   - 609 şerit güvencesi kavşağının bir kısmı da aynı türden (**tahmin**, tek tek ayrılmadı).
4. **Viraj içinde kot basamağı:** Leylekyuvası Sokağı'na çıkan sokak (4064,6; −5712,3), 0,64 m. Dik (%17) ve keskin virajda gönyeli parçalar kendi kotunda enine düz; iç köşede iki parça farklı kotta kesişiyor. Aynı durum başka dik virajlarda da olabilir; sayılmadı.
5. **Mahmutbey bağlantı kolu (−12262,3; −5634,4):** 0,5 m'lik boşluk ve −0,42 m düşüş. Geometri Aşama 4 ile aynı; yeni süspansiyon aracı boşluğa düşürüyor olabilir (**tahmin**).
6. **6,6 m kaplama boşluğu (4563,2; 815,5).** Zincirleme ayrımlar var; 4587,4'teki ayrım kot çelişkisiyle v1'de kalıyor ve kol arada kırpılıyor. Kalan dört boşluk 1,1–1,5 m.
7. **Güzeldere Caddesi (1666; −8409):** yol 885834297'nin kol uç kapağı (86,77) ile kavşak yüzeyi (86,50) üst üste. Pilot önceki bir karoda bir kez takıldı, son iki koşuda temiz geçti.
8. **Eğim ve gerçek kottan sapma (bedel, bölüm 4):**
   - %20 / %25 / %30'dan dik uzunluk Aşama 4'ten fazla.
   - Gerçek kottan 2 m'den çok sapan 1,16 km (Aşama 4: 0,69 km).
   - Eğim kırılması ise üçte birine indi.
9. **Bina:**
   - 429 bina hâlâ kaplama kenarına giriyor (0,56 km).
   - 72 OSM binası kırpılamadı.
   - 12 binanın içinden yol ekseni geçiyor (21,7 m).
   - Silinen 34 taşıt izi uzak bina katmanında (`farb`) hâlâ görünebilir; bakılmadı.
10. **Karo kenarında arazi** yola uydurulmuyor (yolun üstünde arazi 49 yer, Aşama 4'te 47).
11. **Trafik:** Mahmutbey'de tek bir araç çiftinin 63 kez üst üste örneklenmesi (−13046; −5940) ve pilot 3'te bir ters yön. Nedenlerine bakılmadı.
12. **İnsan sürüşü yapılmadı.** Bakılacak yerler bölüm 8'de.

## 8. Elle kontrol edilecek yerler

Ayrıntılı liste, adresler ve tuşlar `SURUS_KONTROL_LISTESI.md` dosyasında. Her satırda bir `?surus=<bölge>&git=x,z,yön` adresi var; J ile işaretlenen yerin ekran görüntüsü ve koordinatı `.shots/surus/` altına kaydedilir. Dosyayı doldurup verdiğinde işaretli yerleri koordinattan bulurum.

Öncelik sırası:
1. **A1–A3 Hakim Sokağı:** yeni süspansiyon insan elinde nasıl hissediliyor? Tepede yaylanma, inişte fren, yokuşta kalkış.
2. **A14 Muallim Naci kavşağı (4849; −5635)** ve **A15 Leylekyuvası virajı (4064,6; −5712,3):** bu gece bulunan iki yer.
3. **A11 genel süspansiyon:** kaldırım kenarı, hız kesici, sert fren.
4. **A4, A5 15 Temmuz'daki iki eski basamak**, A6–A7 otoyoldaki taşıt izleri, A8–A13 boşluklar.
5. **B1–B15:** beş bölgede insan gözü isteyen maddeler (Aşama 4'ten).
6. **C1–C3:** yerinde bırakılan bina çakışmaları.

## 9. Kendi hatalarım

- **Testler koşarken kaynak dosyası değiştirdim.** Geliştirme sunucusu (Vite) değişince sayfayı yeniden yükler. Harita regresyonu ve otomatik sürüş testleri yarıda bozuldu ve baştan koşuldu (yaklaşık 2 saat kayıp). Bundan sonra testler sürerken `src/` değiştirilmedi.
- **Bir testi başka bir arka plan komutunun içinden başlattım.** Ana komut bitince alt süreç öldü, otomatik sürüş yalnız 3 bölgede koştu. Uzun testler artık ayrı ayrı başlatılıyor.
- **Sapma sınırı için eklediğim gevşek seçim yeni bir hata getirdi.** Sahil Çıkmazı Sokağı'nı gerçek kotunun 3,6 m üstüne kaldırdı. Gece otomatik pilot 15 Temmuz'da yakaladı; harita üretimi durdurulup düzeltildi (`df479fbb`).
- **Şerit güvencesinin ilk sürümü fazla katıydı.** Bütün haritada 779 kavşağı v1'e döndürdü; kesişen eğimli eş yolları da sayıyordu. Daraltılıp yeniden üretildi (`fcdecb87`).
- **Aşama 4 raporunda 1106158076'yı katılma kolu sandım;** yaya yoluymuş (bölüm 2).
- Hakim Sokağı testinde bir ara "katman" bulgusu çıktı. Bunun nedeni test rotasında eski kotların kalmasıydı; rota kotları tazelenince bulgu kayboldu. Bir test sonucunu yanlış okumaya yakındım.

## 10. Aşama 6 önerileri

1. **Ağzı v1'de kalan yan yol için ana kaplama içi düzleme.** Geçiş atlansa bile yolun ana kaplamanın içindeki kısmı ana yolun kotunda tutulmalı. Muallim Naci trafik gerilemesinin doğrudan çözümü. Küçük ve geri alınabilir bir değişiklik.
2. **Y ayrımında iki yüzeyli kavşak:** 944 ayrım kot çelişkisi ve şerit güvencesindeki 609 kavşağın bir kısmı için.
3. **Dik virajda enine eğim:** gönyeli parçalar iç köşede ortak kota bağlanmalı (Leylekyuvası).
4. **Yerel kot aracına ikinci kayıt:** Muallim Naci yan yolu 229738029'un 7 m'de 3 m'lik tırmanışı büyük olasılıkla veri hatası. Önce yerinde (uydu görüntüsü ya da insan sürüşü) bakılmalı.
5. **İnsan sürüşü turu:** `SURUS_KONTROL_LISTESI.md`.
6. **Test süreleri:**
   - Bütün harita üretimi 24–40 dk, harita regresyonu 72 dk, otomatik sürüş 97 dk.
   - Bu gece iki kez yarıda kesilip baştan başlatıldılar.
   - Bölgesel üretim ve hedefli testlerle süre kısaltılabilir. Aşama 6'ya bırakıldı, istediğin gibi.
7. **Kalan boşluklar** (6,6 m ve 4 küçük) ve Mahmutbey'deki 0,5 m'lik bağlantı kolu boşluğu.
