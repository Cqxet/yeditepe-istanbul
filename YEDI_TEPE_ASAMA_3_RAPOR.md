# Yedi Tepe – Aşama 3: Yeni Nesil Yol Ağı

**Durum:** Altı aşama tamam, İstanbul geneline yayıldı. "Ölçüldü" denen her sayı gerçek bir çalıştırmadan gelir.
**Dal:** `feat/yol-agi-v2`. Aşama etiketleri (`a3-*`) yalnız yerel depoda. Başlangıç noktası `main` `beaf6a6`.
**Ham sonuçlar:** `.shots/maptest/`, `.shots/nettest/`, `.shots/perf/` (git dışı, yalnız bu makinede).

---

## 0. Özet

| Kabul ölçütü | Sonuç |
|---|---|
| 4→2 geçişinde ani kopma yok | ⚠️ Büyük ölçüde. Dört test bölgesinde 25 cm'den büyük kenar basamağı **276 → 9** (2.1) |
| Ana yol ile katılım yolu kesintisiz | ⚠️ 10.662 ayrım/katılım çözüldü, **1.414'ü eski hâlinde** kaldı (2.2; blok payları dahil) |
| Araç farklı kottaki komşu yola geçmiyor | ✅ Kat testleri 187/188 ve 180/181; eski ağ 186/188 ve 180/181. Kalan ikisi kat geçişi değil (2.4) |
| Kavşak yüzeyinde boşluk/çakışma yok | ⚠️ Çakışma yaklaşık **%90**, ince yarık **%34–46** azaldı; sıfır değil (2.1) |
| Yapay zekâ trafiği doğru şeritte | ⚠️ Şerit merkezinden sapma p95 0,14 m, üst üste binme 142 → 55. Mahmutbey'de 5 ters yön örneği var (2.5) |
| Tüp ve köprü testleri bozulmadı | ✅ Tüp 202/203, kol 24/24, köprü 6/6, tünel 28/32: **eski sürümle aynı** (2.3) |
| Performans karşılaştırıldı | ✅ FPS ortalamada 1–3 düştü; karo kurma **%26 uzadı**, harita verisi **60,5 MB büyüdü** (3) |

---

## 1. Tasarım

### 1.1 Etki analizi: yol verisini kim kullanıyor
| Tüketici | Eskiden | Artık |
|---|---|---|
| Çizim (`world.js` `prepareRoads`, `buildRoads`) | genişlikten eşit iki kenar, yuvarlak kavşak diski | istasyon başına sol/sağ kenar, kavşak poligonu |
| Arazi oturtma, kaldırım, aydınlatma | yarı genişlik | aynı kenarlar ve poligonlar |
| Fizik (`groundAt`, `carSeg`) | en uygun kotlu yol | bağlantı grafiğinde erişilebilen yollar |
| Trafik (`entities.js`) | şeridi genişlikten tahmin | OSM şeritleri, kesit kuralı, bağlayıcı eğriler |
| Tüp, rampa, asma köprü | `portals/ramps/decks` | **dokunulmadı**; rampaya değen yollar eski geometride |

### 1.2 Temel karar: karolar yeniden üretilmedi
- `public/tiles/{x}_{z}.json` **değişmedi**. Yol eksenleri yatayda hiç oynamadı.
- Yeni bilgi yan dosyada: `public/tiles/net/{x}_{z}.json`.
- Yan dosya yoksa ya da yol özeti (`h`) karoyla uyuşmuyorsa o karo eski yöntemle kurulur.
- **Neden:** karoları yeniden üretmek tüp, rampa, bina ve arazi sonuçlarını da değiştirirdi; regresyonun kaynağı ayırt edilemezdi.

### 1.3 "Çözülemeyen eski hâlinde kalır" kuralı
Üretici bir kavşağı ya da ayrımı güvenle çözemezse yeni geometri **uydurmaz**, eskisini bırakır ve nedenini sayar (2.2).

### 1.4 Aşamalar ve geri dönüş noktaları
| Aşama | Etiket |
|---|---|
| 1–2. Veri modeli, OSM eşleştirme, eski/yeni karşılaştırma aracı | `a3-1-veri-modeli` |
| 3–5. Kesit, geçiş, katılım/ayrılma, kavşak poligonu; pilot (Edirnekapı–Topkapı, 25 karo) | `a3-2-uretici-pilot` |
| 6a. Çizim, arazi, araç fiziği | `a3-3-cizim-fizik` |
| 6b. Trafik | `a3-4-trafik` |
| İkinci bölgede doğrulama (Mahmutbey) | `a3-5-ikinci-bolge` |
| İstanbul geneli | `a3-6-istanbul-geneli` |

**Geri dönüş yolları:** geliştirme sunucusunda `?net=0` eski ağı açar; `src/world.js` içindeki `NET_V2` sabiti `false` yapılırsa üretimde de kapanır; ya da bir etikete dönülür.

---

## 2. Sonuçlar

### 2.1 Statik geometri (ölçüldü, `src/dev/net-dogrula.mjs`)
Eski → yeni. Her bölge 25–36 karo.

| Bölge (karo) | Çakışma m² | İnce yarık m² | 25 cm üstü kenar basamağı | En büyük basamak (yeni) | Kavşak–yol dikişi kopuk |
|---|---|---|---|---|---|
| Pilot (−11..−7, −8..−4) | 92.520 → 9.262 | 1.567 → 915 | 63 → 3 | 3,88 m | 0 / 7.746 |
| Mahmutbey (−30..−26, −16..−12) | 79.277 → 6.595 | 1.089 → 592 | 57 → 2 | 0,38 m | 0 / 6.950 |
| 2..6, −12..−8 | 56.608 → 5.922 | 657 → 415 | 52 → 2 | 4,64 m | 0 / 5.590 |
| 8..13, 0..5 | 138.103 → 14.963 | 1.584 → 1.041 | 104 → 2 | 7,22 m | 0 / 9.062 |

- 7,22 m'lik basamağa oyunda bakıldı: üst üste binen iki yoldan birinin kenarı ortak sınıra çekilmiş, görünür kopma yok. 3,88 ve 4,64 m'likler **tek tek incelenmedi**.
- Eskide kaplı olup yenide boş kalan alan bölge başına 0,9–2,0 bin m². Çoğu basamakların ve disk uçlarının kalkmasından; tamamı gözle doğrulanmadı.

### 2.2 Bütün harita (ölçüldü)
- 207.740 yolun tamamı OSM ile eşleşti. 5.449 karo, 137.493 kavşak poligonu.
- Üretim: 32,8 dakika, 6 paralel iş, iş başına en çok 5,8 GB bellek.
- **Kot denetimi** (`src/dev/net-kot.mjs`, 30 sn):

| Denetim | İlk üretim | Son |
|---|---|---|
| Ortak düğümde yeni kot kopması (> 15 cm) | 937 (en çok 1,52 m) | **2** (en çok 0,25 m) |
| Kavşak yüzeyi ile yol ekseni arasında > 50 cm fark | 1.367 m, en çok 1,80 m | **57 m**, en çok 0,72 m (3.446 km eksende) |
| Kavşak içinde yol ekseninde kaplamasız nokta | 121 kayıt | 55 poligonda toplam 10,7 m; her biri en çok 36 cm |

**Eski hâlinde kalanlar.** Sayılar üretim bloklarının paylarını da içerir, yani gerçek adetten **yüksektir**:

| Neden | Adet |
|---|---|
| Kavşak: yol kotları tek yüzeye sığmıyor | 1.604 |
| Kavşak: harita sınırı | 1.000 |
| Kavşak: parçalı / dar kol / eksen dışı / üçgenleme / rampa / kol ucu / çok büyük | 470 / 368 / 257 / 142 / 137 / 107 / 3 |
| Ayrım/katılım: kot çelişkisi, uyuşmazlığı ya da bitmeyen | 1.414 |
| Şerit geçişi: yer yok | 1.886 |

### 2.3 Sürüş regresyonu (ölçüldü, `mapTest.all`)
| Test | `main` | Yeni ağ |
|---|---|---|
| Tüp yolları | 202 / 203 | 202 / 203 |
| Birleşen kollar | 24 / 24 | 24 / 24 |
| Asma köprüler | 6 / 6 | 6 / 6 |
| Uzun tüneller | 28 / 32 | 28 / 32 |
| Tüp içinde bina duvarı | 1 tüp, 3 üçgen | aynı |

Başarısız 5 koşu iki sürümde de **aynı yerler**: tüp 141, ağız 197, 232, 460 ve 461 (nedenleri Aşama 2 raporu, 2.6).

**Bölge taraması (20 bölge):** çıkmaz 1.021 (aynı), kot basamağı 0 (aynı), dikiş 0 (aynı), yol üstünde arazi 110 → 107. Dört sayı yükseldi:

| Sayı | `main` → yeni | Açıklama |
|---|---|---|
| dik eğim segmenti | 933 → 1.182 | Yollara ara istasyon eklendi, parça sayısı arttı. Uzunluk olarak 8.903 → 8.938 m |
| kopuk bağlantı | 28 → 50 | Tarayıcı aynı yolun sonraki parçasını komşu yol sayıyor. Aynı yol hariç tutulunca ilk üretimde 8 → 10'du; fazladan ikisi düzeltilen kot kopmalarıydı |
| katman uyuşmazlığı | 49 → 124 | 851 km'de 75 → 180 m. Artış kavşak yüzeyinin eksenden 40–49 cm ayrıldığı yerlerden; **gerçek bir fark** |
| yola taşan bina | 212 → 244 | 334 → 376 m. Eski sürümde de aynı nokta iki yüklemede farklı sonuç verdi; **kök neden kesinleşmedi** |

### 2.4 Rota ve kat sürüşleri (ölçüldü, `netTest`)
| Test | Eski ağ | Yeni ağ (son veri) |
|---|---|---|
| Pilot, 97 rota × 350 m | 73 temiz | **84 temiz** |
| Pilot, farklı kotlu yollar | 186 / 188 | **187 / 188** |
| Mahmutbey, farklı kotlu yollar | 180 / 181 | 180 / 181 |
| Mahmutbey, 96 rota | 84 temiz | 92 temiz (**İstanbul geneli üretimden önceki veriyle**; tekrarlanmadı) |

Pilotta kalan 13 hata: 10 "rotadan çıktı" (çoğu iki sürümde de aynı keskin dönüşler; test sürücüsünün 14 m/s'deki sınırı), 1 park etmiş araca takılma, 2 kot sıçraması (0,31 ve 0,44 m).
Kat testinde kalanlar: (−4575, −2078) noktasında 53 cm kot sıçraması ve Mahmutbey'de bir keskin dönüş.

### 2.5 Trafik (ölçüldü, 6 yer × 120 sn, son veri)
| | Eski ağ | Yeni ağ |
|---|---|---|
| Üst üste binen araç örneği (pilot + Mahmutbey) | 45 + 97 = 142 | 39 + 16 = **55** |
| Kaplama dışı | 0 | **2** (Mahmutbey) |
| Kot hatası | 0 | 0 |
| Ters yön örneği | 0 | **5** (Mahmutbey) |
| Yana sıçrama örneği (pilot / Mahmutbey) | 0 / 20 | 8 / **59** (çoğu 25–30 cm) |
| Ortalama hız, pilot / Mahmutbey (m/s) | 13,1 / 12,3 | 15,5 / **10,6** |
| Trafik hesabı, adım başına | 0,68–0,77 ms | 0,45–0,49 ms |

- Trafik rastgele: aynı test kot düzeltmesinden önceki veride 12 üst üste binme vermişti. Son değişiklik mi, rastgelelik mi **ayrıştırılmadı**.
- Mahmutbey'de trafik eskisinden yavaş ve daha çok duruyor.

### 2.6 Yapılmayan testler
- Pilot ve Mahmutbey dışında rota, kat ve trafik testi yok; diğer yerlerde yalnız statik denetim ve `mapTest` bölgeleri var.
- Oyuncu eliyle sürüş denenmedi; bütün sürüşler test sürücüsüyle.
- Köprü altı açıklık denetimi (≥ 4,5 m) yazılmadı.
- `harita-tarama.mjs` yeniden çalıştırılmadı; yalnız ham karolara bakıyor ve karolar değişmedi.

---

## 3. Performans ve bellek (ölçüldü)

RTX 3050 Laptop, i5-12500H, 1920×1080, **yalnız yüksek kalite**, 4 nokta, dönüşümlü ikişer tur. Arka planda tarayıcıda video ve masaüstü uygulamaları açıktı. Orta kalite ve Aşama 2'deki diğer 4 nokta ölçülmedi.

| Nokta | FPS `main` (tur 1 / 2) | FPS yeni (tur 1 / 2) | GPU ms | CPU ms |
|---|---|---|---|---|
| sultanahmet | 53 / 53 | 52 / 52 | 18,8 → 19,2 | 15,1 → 14,9 |
| 15-temmuz | 96 / 88 | 91 / 87 | 10,9 → 11,3 | 5,0 → 4,4 |
| levent | 68 / 66 | 66 / 65 | 14,9 → 15,3 | 5,4 → 5,1 |
| bagcilar | 54 / 52 | 51 / 51 | 18,9 → 19,7 | 7,3 → 7,3 |

GPU süresi dört noktada da 0,3–0,8 ms yüksek: küçük ama tutarlı.

| Karo maliyeti (5 yer, yaklaşık 25'er karo) | `main` | Yeni |
|---|---|---|
| Kurma süresi toplamı | 5,10 sn | 6,44 sn (**+%26**) |
| En uzun tek parça | 10–26 ms | 11–20 ms |
| Geometri belleği (25 karolu 4 yer) | 117–240 MB | 123–246 MB (**+%2–4**) |
| Harita verisi (sıkıştırılmamış) | 162,6 MB | 223,1 MB (**+60,5 MB**; gzip ile yaklaşık +30 MB) |

JS yığını ölçümü gürültülü (aynı yerde 0,8–2,2 GB; `main`'de de). Kesintisiz test döngüsünde 4,5–4,9 GB'a çıkıp geri indi ve bir koşuda **sayfa çöktü**. `main`'in aynı döngüdeki tepe değeri ölçülmedi. Normal oyunda görülmedi, uzun oturum denenmedi.

---

## 4. Veri modeli (`public/tiles/net/{x}_{z}.json`)

| Alan | İçerik |
|---|---|
| `v`, `h`, `n` | sürüm, karodaki yolların özeti, yol sayısı |
| `m` | yol başına 7 sayı: OSM kimliği, sınıf (`_link` ayrı), `layer`, ileri şerit, geri şerit, ileri ve geri `turn:lanes` dizini |
| `t` | `turn:lanes` metinleri |
| `g` | değişen yollar: `x` ara istasyonlar; `l`, `r` sol/sağ kenar (cm); `y` kot farkı (cm); `j` kavşak; `h` çizilmeyen parça; `s` ortak kenar; `g` ayrım bölgesi; `u` genişleme yanı; `a`, `z` uç gönyeleri |
| `jd` | artık çizilmeyen eski kavşak diskleri |
| `J` | kavşak poligonları: kimlik, sınıf, noktalar, üçgenler, kenar halkası, ışıklı mı (`s`) |

- Kavşak noktaları fark kodlamasıyla paketlendi (kayıpsız): 131,9 → 60,5 MB.
- Çizim ve trafik **aynı** kesit kuralını kullanır (`section()`, `src/roadnet.js`).
- Kavşak kimliği konum özetidir. Haritada 5 çift çakışıyor, aralarında 7–37 km var; birlikte yüklenmezler.
- OSM'de etiket kapsamı: `lanes` otoyolda %99,7, ana caddede (primary) %60, mahalle yolunda %2,6. `turn:lanes` en çok %10. Etiketsiz yollarda şerit sayısı hâlâ genişlikten türetiliyor.

---

## 5. Değişen dosyalar

| Dosya | İş |
|---|---|
| `src/roadnet.js` (yeni) | veri modeli, kesit kuralı, paketleme, ışık durumu |
| `src/world.js` | çizim, arazi, fizik zemini; eski yol korunuyor |
| `src/entities.js` | şerit ağı, bağlayıcı eğriler, kavşak hakkı |
| `src/main.js` | farklı kottaki yol engel sayılıyor |
| `scripts/build-net.mjs`, `build-net-all.mjs`, `scripts/net/*` (yeni) | üretici: `npm run net` ya da `node scripts/build-net.mjs --range x0,x1,z0,z1` |
| `src/dev/nettest.js`, `net-dogrula.mjs`, `net-kot.mjs` (yeni) | testler |
| `src/dev/maptest.js` | küçük uyarlama |
| `public/tiles/net/` (yeni) | 5.449 karo + `index.json` |
| `README.md`, `package.json` | üretici komutu |

Yeni bağımlılık yok.

---

## 6. Yolda bulunan ve düzeltilen hatalar
1. **Bağlantı yolu kavşağa kot farkıyla giriyordu** (937 düğüm). İlk İstanbul üretiminden sonra bulundu; harita ikinci kez üretildi. Düğümler artık sabit.
2. **Kavşak kot koruması ham kota bakıyordu**, 1,8 m'ye varan farkı kaçırmıştı.
3. **Kavşak içinde ince yarıklar:** eksen denetimi 1 m'de birdi, 0,12 m'ye indi.
4. **Köprü yolu ile 3 m alttaki bağlantı aynı poligona giriyordu;** kol kesimi artık kotu hesaba katıyor.
5. **Trafik uzun katılım bölgelerinde üst üste biniyordu;** hak verme kuralı düzeltildi.

---

## 7. Trafik ışığı planı (uygulanmadı)
**Hazır olan:** ışıklı kavşak bayrağı (`J.s`) ve süre fonksiyonu `signalState(id, eksen, zaman)` (yeşil 16, sarı 3, kırmızı 2 sn).
**Yapılacak:**
1. Poligon kollarını karşılıklı eksen gruplarına ayır.
2. Lambaların görüntüsünü aynı fonksiyona bağla; bugün `signalLensMaterial` kendi 60 sn'lik döngüsünü çalıştırıyor.
3. Trafik kavşak hakkı isterken ışığa baksın, dur çizgisinde beklesin.

Üçü birlikte açılmalı; yoksa araçlar görünen ışığa uymaz.

---

## 8. Kalan sorunlar
1. Çözülemeyen kavşak ve ayrımlar eski görünümde (2.2).
2. Kavşak yüzeyi bazı yokuşlu kavşaklarda eksenden 40–72 cm ayrılıyor.
3. Mahmutbey trafiği: düşük hız, 5 ters yön, 2 kaplama dışı, 59 yana sıçrama örneği; çoğu dar U dönüşlerinde.
4. (−4950, −3650) çok kollu düğümü çözülemedi (`kol_dar`).
5. 3,88 ve 4,64 m'lik kenar basamakları incelenmedi.
6. Karo kurma süresi %26 uzadı; hızlı sürüşte etkisi ayrıca ölçülmedi.
7. Uzun test döngüsündeki bellek tepesi ve bir sayfa çökmesi (3).
8. "Yola taşan bina" artışının kök nedeni kesin değil (2.3).
9. Şerit çizgilerinde eskiden beri olan kopuk parçalar sürüyor.

## 9. Önerilen sıra
1. Elle sürüşle birkaç büyük kavşağı kontrol et.
2. Mahmutbey U dönüşlerini düzelt (yalnız trafik kodu, harita üretimi gerekmez).
3. Bellek tepesini `main` ile aynı döngüde karşılaştır.
4. Trafik ışığı (Bölüm 7).
