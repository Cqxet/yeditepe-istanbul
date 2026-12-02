# Yedi Tepe — Yol Haritası (İstanbul → Türkiye)

Bu liste adım adım işlenir. Her madde bitince işaretlenir.

## Çalışma kuralları
- Her adım kendi dalında (`fix/...`, `feat/...`) yapılır. `main` dalına doğrudan dokunulmaz.
- **Commit, push ve Vercel'e gönderim yalnızca açık onayla yapılır.**
- Her adım bitince 8 test karesiyle önce/sonra karşılaştırması yapılır (aşağıda).
- Bir adım bitmeden sonrakine geçilmez. Kullanıcı bakıp onay verir.

## Görsel test (adım 0.3'te kuruldu)
1. `npx vite --port 5173`, tarayıcıda `http://localhost:5173`
2. Konsolda: `await __yt.boot(); await __yt.shotAll('once')` → `.shots/once/` (8 kare, ≈12 sn, 1280×720)
3. Değişikliği yap, sayfa yenilenince: `await __yt.boot(); await __yt.shotAll('sonra')`
4. `node scripts/compare-shots.mjs once sonra` → tablo + `.shots/fark-once-sonra/` (sol önce, orta sonra, sağ fark)
- Taban gürültüsü (kod değişmeden iki tur): kare başına %0–1 değişen piksel. **%1 üstü gerçek farktır.**
- Noktalar `src/dev/shots.js` → `SHOTS`. Tek nokta: `await __yt.shot('levent', 'deneme')`.
- Çekim sırasında saat, bulutlar ve su sabitlenir; otomatik gölge kapatma devre dışıdır. Sayfa arka plandayken de çalışır.

---

## Faz 0 — İstanbul'u cilala (genişlemeden önce)

Buradaki sorunlar genişleyince milyonlarca binada tekrarlanacak, o yüzden önce bunlar.

### 0.1 Pencere ve cephe karıncalanması ✅ (yapıldı, `main`'e birleştirildi)
- [x] Neden: bina tohum değeri (`vF`) enterpolasyonla geliyordu, hash fonksiyonu küçük hataları büyütüp piksel piksel farklı stil seçtiriyordu.
- [x] Düzeltme: `src/gfx/materials.js` içinde `vF` → `flat varying` (2 satır).
- [x] Kadıköy'de önce/sonra doğrulandı, konsol temiz.
- [x] Kullanıcı onayıyla commit (dal: `fix/pencere-karincalanma`).

### 0.2 Aynı hatanın başka yerlerde olup olmadığını kontrol et ✅ (yapıldı, `main`'e birleştirildi)
- [x] `src/farCity.js`: `vSeed` aynı hatayı taşıyordu. Yalnızca gece ışıklı pencereleri etkiliyordu (uzak silüette tuz-biber gibi tek piksel ışıklar). `flat` yapıldı.
- [x] Tüm `varying`'ler tarandı. Başka etkilenen yok: `vPave`, `vA`, `vGW` yumuşak geçiş için, hash'e girmiyor.
- [x] Gece, 140 m yükseklikten Kadıköy'den doğuya bakarak önce/sonra karşılaştırıldı. Konsol temiz.
- Aynı dalda (`fix/pencere-karincalanma`), çünkü aynı hata ailesi.

### 0.3 Görsel test noktaları ve karşılaştırma aracı ✅ (yapıldı, `main`'e birleştirildi)
- [x] 8 nokta: Sultanahmet, Galata Köprüsü, Kadıköy sokak, Kadıköy gece silüeti, 15 Temmuz, Levent, Bağcılar, Beykoz (Adalar yerine gece silüeti alındı, 0.2'yi test ediyor).
- [x] `src/dev/shots.js` (yalnızca `npm run dev`), `vite.config.js` (kareleri diske yazan, yalnızca dev sunucusunda çalışan eklenti), `scripts/compare-shots.mjs`, `main.js` DEV bloğuna `boot`, `freezeTime`, `renderNow`, `freezePerf`. `.shots/` git dışı.
- [x] Oyun koduna tek etki: `main.js` animasyon döngüsünde `frozenElapsed` (normalde `null`, davranış değişmez). Yayın derlemesinde araçtan iz olmadığı doğrulandı.
- [x] 8 kare ≈12 sn. Taban gürültüsü %0–1.
- Kareler çekilirken fark edilenler (0.7 için): Sultanahmet meydanı sıradan apartmanlarla dolu; Levent gökdelen camları düz desen.
- Dal: `fix/pencere-karincalanma` üzerinde. Commit'te ayrı commit olarak (`test: görsel test kareleri aracı`) ayrılabilir.

### 0.4 Hızlı seyahat dar sokağa bırakmasın ✅ (yapıldı, `main`'e birleştirildi)
- [x] Neden: en yakın yol seçiliyordu (servis aralıkları dahil). Ayrıca OSM'de "cadde/sokak" olup 2,8–3,8 m girilmiş yollar vardı (Kapalıçarşı, Galata, Karaköy, Maltepe).
- [x] Düzeltme: `world.js` → `findSpawnRoad`: puan = uzaklık + ceza. Cezalar: servis yolu +150, <4 m +200, <5,5 m +80, iki yanı bina +60, iki yönde de 40 m'den kısa +100. Otoyol cezasız (15 Temmuz noktası köprünün kendisi).
- [x] `main.js` → `resolveFastTravel`: önü 30 m'de bitiyorsa (4 m'den dar devamlar sayılmaz) araç yolun açık tarafına döner. Bulunamazsa eski davranış.
- [x] Test aracı: `await __yt.checkTravel('etiket')` → 38 noktanın her birine gider, yol sınıfı/genişlik/uzaklık/yan binaları ölçer, araç görüntüsünü kaydeder.
- [x] Sonuç: sorunlu nokta 14/38 → 0/38. Ortalama uzaklık 35 m → 59 m (en fazla 235 m, Haydarpaşa). Karşılaştırma: `.shots/hizli-seyahat-ONCE.png` / `SONRA.png`.
- Kalan küçükler: Süleymaniye'de araç T kavşağında binaya bakıyor (dönülebilir). Haydarpaşa istasyonun arka yolunda. Gerekirse nokta koordinatları (`landmarks.js` → `FAST_TRAVEL_SPOTS`) elle düzeltilebilir.

### 0.5 Performans ölçümü ✅ (yapıldı, `main`'e birleştirildi)
- [x] Yöntem: FPS sayacı yerine her karenin GPU süresi (WebGL zamanlayıcı sorgusu) ve CPU süresi. Tarayıcının kare sınırından (panel, vsync, arka plan) bağımsız. "En fazla FPS" = 1000 / max(GPU, CPU). 1920×1080 gerçek piksel, RTX 3050 Laptop.
- [x] Araç: `await __yt.profile('etiket')` → `.shots/perf/<etiket>.json` (≈72 sn). `main.js` döngüsü adlandırılmış `frame` fonksiyonu oldu (davranış aynı).
- [x] Ölçüm gürültüsü: aynı noktada iki ölçüm arası ±1 ms. 1 ms altı farklar anlamsız.

Kalite × nokta (GPU ms / CPU ms → en fazla FPS):

| Nokta | Yüksek | Orta | Düşük | Üçgen (yüksek) |
|---|---|---|---|---|
| Sultanahmet | 13,4 / 12,1 → 74 | 14,1 / 12,3 → 71 | 9,6 / 7,7 → 104 | 10,0 M |
| Galata Köprüsü | 11,7 / 11,3 → 86 | 10,9 / 9,8 → 92 | 7,7 / 5,2 → 130 | 8,3 M |
| Kadıköy sokak | 13,5 / 4,5 → 74 | 14,9 / 5,5 → 67 | 10,0 / 4,1 → 100 | 10,4 M |
| Kadıköy gece | 15,5 / 5,6 → 65 | 14,4 / 5,8 → 69 | 10,5 / 4,3 → 96 | 10,7 M |
| 15 Temmuz | 12,4 / 5,9 → 81 | 12,2 / 4,6 → 82 | 8,3 / 3,9 → 121 | 10,4 M |
| Levent | 15,0 / 4,3 → 67 | 15,4 / 5,0 → 65 | 10,2 / 4,2 → 98 | 13,6 M |
| **Bağcılar** | **19,5** / 5,1 → **51** | **19,9** / 5,8 → **50** | 12,8 / 4,1 → 78 | **18,3 M** |
| Beykoz | 12,9 / 3,2 → 78 | 10,7 / 3,0 → 94 | 7,1 / 2,1 → 140 | 8,2 M |

Bulgular:
- **Orta ayar yüksekle aynı.** Orta yalnızca SSR'ı kapatıp MSAA'yı 2'ye indiriyor, ikisi de neredeyse bedava. Ayar şu an anlamsız.
- **Son işlem efektleri neredeyse bedava.** AO, SSR, bloom, ışık huzmesi ve MSAA'yı tek tek kapatmak ±1 ms içinde, gürültü düzeyinde.
- **En pahalı 3 kalem:**
  1. **Sahne geometrisi ve cephe gölgelendiricisi:** gölgesiz ve trafiksiz bile ~10 ms GPU. Bağcılar'da 18 M üçgen. Gölgelendiricinin payı henüz ayrıca ölçülmedi.
  2. **Gölgeler:** üçgenlerin yaklaşık yarısı gölge geçişinde (10,6 M → 5,1 M). Maliyet 1,6–2,5 ms GPU ve Sultanahmet'te 6 ms'ye kadar CPU (1.676 → 1.150 çizim çağrısı). 4096 → 2048 harita fark etmiyor.
  3. **Trafik ve yayalar:** 1,2–1,7 ms GPU, 1,6–3,2 ms CPU.
- 60 FPS için bütçe 16,7 ms. Bağcılar dışında her nokta sınırın üstünde, ama payı dar (65–90 FPS üst sınır). Bağcılar yüksek ve orta ayarda 50 FPS'te kalıyor.

### 0.6 Performans iyileştirme (0.5'in sonucuna göre) ✅ (yapıldı, `main`'e birleştirildi)
- [x] Ölçüldü (`__yt.breakdown(nokta, {hide})`: kare içi her render çağrısının GPU süresi, istenen nesne grubunu gizleyerek):
  - Bağcılar'da 18,6 ms'nin 15,8 ms'si ana sahne geçişi (gölge dahil). Son işlem, bulut ve atmosfer toplam ~2,7 ms.
  - Çözünürlük 1080p → 720p (%56 daha az piksel) GPU'yu yalnızca %5–22 düşürüyor: piksel boyama darboğaz değil.
  - Cephe gölgelendiricisi darboğaz değil: cepheleri gizlemek süreyi düşürmüyor.
  - Sokak eşyası, balkon, park etmiş araba ve lambalar gizlenince ana geçiş −3,3 ms. En büyük kalem.
  - Bağcılar'daki üçgenlerin kaynağı: balkonlar 2,75 M (hepsi gölge düşürüyor, gölge üçgenlerinin ~%70'i), uzak şehir kutuları 2,1 M (171 bin kutu, gölgesiz), park etmiş arabalar 1,5 M, lambalar 0,7 M.
- [x] **Balkonlar:** karo başına tek parça yerine 250 m'lik parçalar. Ekran dışı parçalar çizilmiyor, gölgeyi yalnızca 200 m içindekiler düşürüyor. Sonuç: Bağcılar üçgen 18,3 → 13,9 M, GPU ~19,5 → ~18,3 ms. 15 Temmuz ~12,4 → ~10,9 ms. Levent ~15,0 → ~14,1 ms. Görüntü farkı yok (8 karede ≤ %0,4).
  - Not: 125 m'lik parçalar denendi. Çizim çağrısı 9 → 188'e çıktı ve kazancı yedi. 250 m dengeli.
- [x] Denendi, etkisiz, geri alındı: en dış halkada (500 m – 1,25 km) küçük eşyaları gizlemek. Çizim çağrısı değişmedi.
- [x] Ölçüm güvenilirliği: aynı kodla iki ölçüm çoğu noktada < 0,5 ms farklı, ama ara sıra 2–3 ms sapma oluyor. 1 ms'lik kazançlar için en az iki ölçüm gerekli.
- [x] **"Orta" (ve "Düşük") ayar anlamlı yapıldı** (dal: `perf/orta-kalite-60fps`; **Yüksek** bugünkü görüntüyü koruyor):
  - `src/world.js`: `world.setQuality(q)` + `updateDynamicLOD` eklendi. Orta ayarda balkonlar 280 m içinde görünür ve gölge düşürmez, park etmiş araçlar 480 m içindeki karolarda görünür, sokak lambaları 3×3 karoda (`dd <= 1`) kalır. Düşük ayarda balkon 160 m, park 300 m, meydan eşyası merkez karo.
  - `src/main.js`: Orta ayarda gölge kamerası `420 m → 210 m`; trafik ve yaya yoğunluğu ölçeği yüksek `1.0`, orta `0.55`, düşük `0.35`.
  - `src/farCity.js`: Uzak şehir kutuları yüklenirken hacme göre büyükten küçüğe sıralanır; `far.setQuality(q)` orta ayarda sektör yarıçapını `3 → 2` ve yoğunluğu `%45` yapar (silüeti tutan büyük binalar kalır, küçükler seyrelir), düşükte `%25`.
- [x] **Doğrulama (1920×1080, 2 tur `profile`, `.shots/perf/orta06-1.json` & `orta06-2.json`):**
  - **Orta ayar her noktada 16,7 ms (60 FPS) hedefinin çok altında (8,6–12,7 ms → 78–118 FPS):**
    - Bağcılar: **17,8 → 12,7 ms** (56 → **78–79 FPS**, 14,0 → 10,7 M üçgen)
    - Sultanahmet: **14,3 → 12,0 ms** (70 → **82–84 FPS**)
    - Kadıköy sokak / gece: **14,9 → 12,1 / 12,0 ms** (67 → **81–85 FPS**)
    - Levent: **14,4 → 11,1 ms** (70 → **90–91 FPS**)
    - Galata Köprüsü / 15 Temmuz / Beykoz: **8,6 / 9,1 / 8,7 ms** (**110–118 FPS**)
  - **Düşük ayar:** Bağcılar 12,7 → **8,0 ms (125 FPS)**, tüm noktalar 124–184 FPS.
  - **Görsel karşılaştırma (`compare-shots.mjs`):**
    - `balkon` vs `orta06-high`: 7 noktada %0,0–0,4 fark (Sultanahmet %1,3 — hareket eden tramvay). Yüksek ayar değişmedi.
    - `orta06-high` vs `orta06-med`: %1,1–6,4 fark (`.shots/fark-orta06-high-orta06-med/`), uzak silüet ve yakın çevre bütünlüğü korunuyor.
- [x] Kullanıcı onayıyla commit ve `main`'e birleştirme (dal: `perf/orta-kalite-60fps`).

### 0.6b Araç içi (birinci şahıs) kamera ✅ (kullanıcı isteği, yapıldı, `main`'e birleştirildi)
- [x] Eski hâli: V ile "Sürücü / Birinci Şahıs" vardı ama kamera dış modelin kabuğunun içine giriyordu (kaput yok, ızgaranın arkası, havada direkler).
- [x] `src/cockpit.js`: birinci şahısta dış model gizlenir, aracın ölçülerinden (L/W/H) kokpit üretilir. İçinde: aracın renginde kaput, gösterge paneli, hız ve devir göstergeleri (tuvale çizilir, gece aydınlatmalı), direksiyonla dönen direksiyon simidi, ön ve orta direkler, tavan, güneşlikler, ayna.
- [x] Kokpit gövdeye bağlı: viraj ve frende yalpalama hissedilir. Fare ile etrafa bakılır, C ile arkaya.
- [x] Otomobil, minibüs (Transit/Vito/Doblo/ambulans: kısa kaput), otobüs ve kamyonet (kabinli, yüksek göz) ayrı oranlarla.
- [x] Birinci şahısta kameranın yakın kırpma düzlemi 0,4 → 0,12 m (kokpit gözden ~0,3 m'de). Diğer modlarda eskisi gibi.
- [x] Test: taksi, otobüs, Transit, spor araba, gece. Takip kamerasına dönüşte dış model geri geliyor. `.shots/kokpit-araclar.png`.
- [ ] Bilinen eksikler: arkaya bakınca (C) arka koltuk/cam yok; ayna gerçek yansıma göstermiyor (pahalı); birinci şahısta aracın kendi gölgesi düşmüyor. Elle sürüşte hissi senin denemen lazım.

### 0.7 Binaların tekdüzeliği + cephe karıncalanma (moiré) temizliği ✅ (yapıldı, `main`'e birleştirildi)
- [x] Mevcut 5 stil (`0` tarihi kâgir, `1` apartman, `2` cam giydirme, `3` taş anıt, `4` sanayi) ve gölgelendirici dalları incelendi; sabit 3,3 m kolon genişliği, tekdüze gökdelenler ve `fw` sınırının `0.2`'ye kırpılması yüzünden gökdelenlerde/uzak cephelerde oluşan çapraz moiré tespit edildi.
- [x] **Cephe & uzak şehir anti-aliasing (`src/gfx/materials.js`, `src/farCity.js`):**
  - `rawFw = fwidth(vFuv)` tabanlı `cellAA` / `detAA` ve `stripAA()` eklendi: piksel başına birden fazla hücre/şerit düştüğünde (gökdelen cam kayıtları, panjur `26×`, perde `sin`, oluklu sac, tabela harfleri, oda içi raflar) desen analitik ortalamasına yumuşakça eriyor.
  - Specular anti-aliasing: uzak/eğik cam yüzeylerde `roughness` yükseltilip metaliklik yumuşatıldı → Levent gökdelenlerindeki çapraz moiré tamamen temizlendi.
  - `farCity.js`: gündüz uzak bina pencerelerine `fwidth(g)` yumuşatması eklendi, gece silüeti (`kadikoy-gece`) korundu.
- [x] **9 İstanbul mimari stili (`src/world.js` + `src/gfx/materials.js`, dal: `feat/cephe-cesitlilik-ve-aa`):**
  - `5` **Cumbalı ahşap Osmanlı/İstanbul evi:** tarihi bölgelerdeki alçak/küçük yapılara (`h ≤ 14,5 m`, `ar < 280 m²`), yatay yalı baskısı, taş zemin kaide, cumba altı gölge, ahşap söve/kepenk ve aşı/hardal/çivit/fıstık paleti.
  - `6` **70'ler betonarme / mozaik apartman:** orta boy apartmanlara (`h 9–24 m`), yatay parapet/döşeme bantları, geniş şerit pencereler, mozaik/beton doku.
  - `7` **Yeni nesil rezidans / mantolama:** yüksek apartmanlara ve alçak ticari binalara (`h < 28 m`), iki tonlu antrasit/ahşap vurgu panelleri, geniş Fransız pencereler, koyu zemin kaide.
  - `8` **Gecekondu / müstakil küçük ev:** alçak yapılara (`h ≤ 8,5 m`, `ar < 175 m²`), kaba sıva / yarı tuğla üst kat ve asimetrik küçük pencereler.
  - `2` **Gökdelenler (3 alt-tip):** yatay spandrel bantlı mavi/yeşilimsi, dikey kolonlu gümüş, bronz/füme kafesli + 10 katta bir mekanik/havalandırma kat bandı.
  - Stile ve binaya göre değişen kolon genişliği (`2,6–4,4 m`), kat yüksekliği (`2,95–3,35 m`) ve daha gerçekçi İstanbul esnaf tabela paleti.
- [x] **Çatı çeşitliliği (`src/world.js`):** stile ve yüksekliğe göre kiremit / düz teras oranları ayrıştırıldı (ahşap ev %92, tarihi kâgir %78, gecekondu %58, klasik apartman %35–55, 70'ler betonarme %30, modern rezidans %15, gökdelen %0 kiremit).
- [x] **Doğrulama:**
  - Görsel karşılaştırma: `.shots/fark-orta06-high-cephe07b/` (8 nokta, %1,7–19,5 belirgin mimari çeşitlilik; Levent moiré temiz, Kadıköy gece silüeti temiz, konsol/shader hatası yok).
  - Performans (1920×1080, 2 tur `profile`, `.shots/perf/cephe07-1.json` & `cephe07-2.json`): Orta ayarda tüm 8 nokta **9,1–13,7 ms (73–110 FPS)**, Düşük ayarda **112–164 FPS**, Yüksek ayarda **58–90 FPS**. `npm run build` temiz.
- [x] Kullanıcı onayıyla commit ve `main`'e birleştirme (dal: `feat/cephe-cesitlilik-ve-aa`).

### 0.8 Faz 0 kapanışı ✅
- [x] Tüm Faz 0 dallarını kullanıcı onayıyla birleştir.
- [x] Kullanıcı onayıyla GitHub `main`'e (Vercel otomatik deploy) gönder.

---

## Faz 0.9 — Web AAA Grafik & Araç Yükseltmesi (Dal: `feat/gfx-aaa-isik-yansima`)

RTX 3050 Laptop (4 GB VRAM) üzerinde 1080p Orta ayarda **≥ 60 FPS** hedefini koruyarak web görselliğini ve araç kalitesini üst seviyeye taşıma paketi.

### 0.9a AAA Görsel Paket 1 — Işık, Gölgeler, Islak Yol SSR & Arazi ✅ (yapıldı, `main`'e birleştirildi)
- [x] **Sürüklenen bulut gölgeleri (`src/gfx/materials.js`, `src/gfx/sky.js`):** gökyüzündeki bulut örtüsüyle senkronize güneş gölgesi modülasyonu (`uCloudWind`, `uCloudCover`, `uLpSunW`, `uLpSunC`).
- [x] **Sıcak şehir çoklu yansıma GI dolgusu:** gölgede kalan cephe ve yollara sıcak atmosferik dolgu ışığı.
- [x] **Dinamik çift LED oyuncu far huzmesi (`src/main.js`, `src/gfx/materials.js`):** araçtan yola ve yakındaki cephelere uzanan gerçek zamanlı far aydınlatması (`uHeadPos`, `uHeadDir`, `uHeadPow`).
- [x] **Islak asfalt yağmur halkaları & SSR yansıma (`src/gfx/post.js`, `src/gfx/materials.js`):** ekran uzayı kısa menzilli **Contact Shadows** (8 adım) + yağmurlu/ıslak yolda gerçek yansıma (`0.04 < water <= 0.48`).
- [x] **Arazi eğim kayalık geçişi:** dik yamaçlarda otomatik taş/kaya dokusu harmanlama.
- [x] **Doğrulama (`gfx1b`):** 0 konsol/WebGL hatası, Orta ayar tüm 8 noktada **70–101 FPS (9,9–14,3 ms)**, Yüksek 55–88 FPS, Düşük 109–158 FPS.

### 0.9b Tüm 34 Araç Gerçekçi AAA Filo Yükseltmesi ✅ (yapıldı, `main`'e birleştirildi)
- [x] **34 araçlık gerçek tasarım kataloğu (`src/aaaProfiles.js`) & modüler AAA araç motoru (`src/aaaVehicle.js`):** oyundaki tüm 34 araç için yerel GLB sınır ölçümüne dayalı milimetrik hizalı gerçek marka/model yükseltmesi.
- [x] **7 özgün 3D jant & fren sistemi:** `diamond10` (10 kollu elmas kesim), `ySport` (BMW/Golf/Leon/Civic/Kupe Y-kol), `turbine` (Mercedes/Togg/Range Rover 15 kollu lüks türbin), `blade5` (Tucson/Qashqai/Captur/Clio/i20 çift renk 5 bıçak), `offroad6` (Duster/Ranger/Polis SUV arazi), `commercial` (İETT/Kamyonet/Transit/Dolmuş/Ambulans derin çelik), `forgedSuper` (Süper Spor altın dövme + kırmızı merkez kilit + büyük Brembo kaliper) + delikli fren diski + sabit kaliper + tam kapalı iç davlumbaz.
- [x] **19 marka ön panjuru & 3D armalar + marka DRL & stop imzaları:** BMW çift böbrek + kaput arması + ikiz L Angel-Eye, Mercedes 3 kollu yıldız + yatay çıta + Multibeam kaş, Togg T10X lale desenli kapalı EV panjur + ışıklı elmas ok + boydan boya kırmızı arka LED bar (egzozsuz EV difüzör), Hyundai Tucson parametrik mücevher LED kanatlar, Range Rover saten ızgara + `RANGE ROVER` yazısı + dikey yan solungaçlar, VW Passat/Golf, Renault elmas + C-DRL, Honda Solid Wing, Ford Ranger `FORD` bar + spor roll-bar + yan basamaklar, Skoda dikey kelebek, Seat üçgen DRL, Nissan V-Motion, Dacia DC link + Y-LED, Süper Spor kuğu-boynu karbon GT kanat + motor panjurları + merkez ikiz egzoz, Spor Kupe 4 egzoz.
- [x] **Türk kamu, taksi ve toplu taşıma kimliği:** İstanbul Sarı / Turkuaz / VIP Siyah Taksi tepelikleri ve damalı kapı şeritleri; Türk Polisi (`polis`, `polissuv`) Battenburg mavi-beyaz dama + `POLİS 112` + resmi mavi plaka + **animasyonlu kırmızı/mavi LED çakarlar**; 112 Ambulans kırmızı hilal + `T.C. SAĞLIK BAKANLIĞI · 112 AMBULANS` + ters `SNALUBMA` alın yazısı + **animasyonlu mavi çakar barı**; İETT Otobüsü ışıklı `34AS KADIKÖY` LED hat tabelası + 2× tavan kliması + dev aynalar + mavi yolcu koltukları; Sarı Dolmuş `TAKSİM · BEŞİKTAŞ · KADIKÖY` hat panosu & kaplama; Kamyonet kabin rüzgarlığı + yan koruma demiri + reflektif arka tampon.
- [x] **1. şahıs kokpit (`src/cockpit.js`) & trafik boyası (`src/entities.js`):** taksilerde canlı TL sayan taksimetre, Polis'te Emniyet MDT/radar ekranı, Togg'da EV batarya/menzil göstergesi, İETT/Dolmuş'ta hat ekranı; 96 AI trafik aracında showroom metalik parlaklık iyileştirmesi.
- [x] **Doğrulama:** 34/34 araç tarayıcıda gerçek RTX 3050 üzerinde yüklendi ve doğrulandı (**0 konsol/WebGL hatası**), 12 temsilci aracın ön/arka yakın plan kareleri (`.shots/aaa-filo-v3/`) incelendi, `npm run build` temiz geçti.

### 0.9b Gerçek Sanatçı Yapımı 10 HQ PBR Araç Paketi (`public/models/hq/`) ✅ (yapıldı, `main`'e birleştirildi)
- [x] `scripts/import-car-pack.py`: `generic_passenger_car_pack.glb` içindeki 10 yüksek kaliteli PBR araç (`sedan`, `hatchback`, `compact`, `coupe`, `sport`, `suv`, `offroad`, `pickup`, `minivan`, `wagon`) ayrı temiz `.glb` dosyalarına bölündü (25,5 MB → toplam 5,6 MB WebP), `y = 0` zemine ve `+Z` ileri eksenine oturtuldu, 4 bağımsız `Wheel_FL..RR` ekseni çıkarıldı ve `MetallicRoughness` haritasından piksel-kusursuz boya maskesi alfa kanalına işlendi.
- [x] `src/hqVehicle.js`, `src/vehicleModels.js`, `src/entities.js`: 29 binek/SUV/spor/pickup/minivan/taksi/polis aracı gerçek PBR sanatçı modellerine bağlandı; panjur, krom, fotoğrafik far/stop optikleri ve AO gölgeleri bozulmadan clearcoat boya renklendirmesi + taksi tepeliği + animasyonlu polis çakar barı eklendi.
- [x] Galata Köprüsü'nde 12 temsilci aracın ön/arka vitrin kareleri (`.shots/hq-pack-v1/`) doğrulandı (**0 konsol/WebGL hatası**, `npm run build` temiz).

### 0.9c Gerçek 2K PBR Şehir, Asfalt, Cami & 3D Bina Silüetleri (Paket 2) ⏳ (sırada, akılda tutuldu)
- [ ] **3D çatı & cephe kabartmaları:** çatı parapet duvarları, bacalar, klima dış üniteleri, uydu/TV antenleri, su depoları, tarihi cumbalı evlerde gerçek 3D cumba çıkmaları ve dükkan tenteleri.
- [ ] **İstanbul sokak yoğunluğu:** kavşak trafik ışıkları, İETT otobüs durakları, çöp konteynerleri, kaldırım dubaları, park çalıları ve sahil/meydan detayları.
- [ ] **Performans kuralı:** tüm yeni geometri karo içi birleştirilmiş (`merged`) / `InstancedMesh` olacak ve 1080p Orta ayarda ≥ 60 FPS korunacak.

---

## Faz 1 — Altyapı: haritanın büyüyebilmesi

Amaç: İstanbul'un görüntüsü hiç değişmeden, sistemin 1.600 km'lik bir ülkeyi taşıyabilir hale gelmesi.

### 1.1 Mevcut boru hattını belgeleyip ölç
- [ ] `scripts/build-tiles.mjs` adımlarını çıkar: PBF okuma → yollar → binalar (OSM + Microsoft) → DEM → karolar → `far.bin`, `farb/`, `lines.json`, `bridges.json`, `index.json`, `map_overview.json`, `overview.png`.
- [ ] Kaynak verileri yeniden indir (`.cache/` depoda yok): İstanbul PBF, Terrarium DEM z14, Microsoft bina verisi. Hangi URL'den, ne boyutta, kaydet.
- [ ] Mevcut çıktıyı birebir yeniden üretebildiğini doğrula (dosya dosya karşılaştır).
- Bitti sayılır: Tek komutla bugünkü `public/tiles` aynen üretilebiliyor. Bu yapılmadan hiçbir şeye dokunulmaz.

### 1.2 Kayan merkez (floating origin)
- [ ] Sorun: `config.js` → tek `ORIGIN` (Sultanahmet), düz projeksiyon (`MX`, `MZ` sabit). Yüzlerce km uzakta float32 hassasiyeti bozulur (titreme) ve `cos(lat)` sabit olduğu için mesafeler kayar.
- [ ] Dünya koordinatını "bölge + yerel ofset" olarak tut. Oyuncu belli bir mesafeyi (ör. 2 km) aşınca sahneyi kaydır.
- [ ] Kayma noktalarını bul ve uyarlamak için listele: `toXZ`/`toLatLon` kullanan her yer, gölgelendiricilerdeki `vGW` tabanlı desenler (dünya koordinatına bağlı gürültü kaymasın), gölge haritası, lamba haritası (`createLampMap`), okyanus, bulutlar, trafik/yaya/tramvay/vapur konumları.
- [ ] Test: İstanbul'da 30 km sürüş, sahne kayması anında görsel sıçrama olmamalı.
- Bitti sayılır: İstanbul aynı görünüyor, oyuncu kaydırmalardan haberdar olmuyor.

### 1.3 Ülke çapında karo adresleme
- [ ] Şu an karo anahtarı `tx_tz` ve tek bir `index.json` tüm karoları listeliyor (İstanbul'da 7.140 karo). Türkiye'de milyonlarca karo olur, tek liste olmaz.
- [ ] Hiyerarşik dizin: ülke → bölge (ör. 32×32 km) → karo. Bölge dizinleri ihtiyaç oldukça yüklensin.
- [ ] Karo koordinatlarını küresel bir projeksiyona bağla (ör. tüm Türkiye için tek bir TM/UTM benzeri projeksiyon).
- Bitti sayılır: İstanbul yeni adreslemeyle aynen yükleniyor.

### 1.4 Bölge bölge karo üretimi
- [ ] Üretici şu an tüm PBF'yi belleğe alıyor (5,2 milyon nokta sınırı). Türkiye PBF'si için bu imkânsız.
- [ ] `osmium extract` ile bölge kesimi + bölge başına üretim. Bölge sınırlarında yol ve binaların kesintisiz eklenmesi (kenar payı ile üret, karoya kırp).
- [ ] Bellek sınırı: her bölge 4 GB altında üretilebilmeli.
- Bitti sayılır: İstanbul iki bölgeye bölünerek üretildiğinde, tek parça üretimle aynı karoları veriyor.

### 1.5 Uzak arazi ve uzak bina katmanı (LOD)
- [ ] `far.bin` tek dosya, tüm İstanbul. Ülke için seviyeli (LOD) uzak arazi gerekli: yakında detaylı, uzakta kaba.
- [ ] `farb/` uzak bina kütleleri için de aynı mantık.
- Bitti sayılır: Bir tepeden bakınca ufka kadar arazi görünüyor, bellek sabit kalıyor.

### 1.6 Karoları Vercel dışında barındırma
- [ ] Seçenekleri karşılaştır (Cloudflare R2, S3 + CDN, vb.): maliyet, bant genişliği, CORS. Karar kullanıcının.
- [ ] Karo adresini yapılandırılabilir yap (`BASE_URL` yerine ayrı bir `TILE_URL`).
- [ ] Sıkıştırma: karolar şu an JSON (172 MB). İkili formata geçişi ve boyut kazancını ölç.
- Bitti sayılır: Oyun Vercel'den, karolar ayrı servisten geliyor, İstanbul aynı çalışıyor.

### 1.7 İstanbul'a özel içeriği veriye dönüştür
- [ ] Şu an koda gömülü: semtler (`config.js` NB listesi), anıtlar (`landmarks.js`), camiler (`mosques.js`), meydanlar (`squares.js`), vapurlar (`ferries.js`), köprüler.
- [ ] Bunları şehir başına veri dosyalarına taşı (ör. `cities/istanbul.json`). Kod genel kalsın.
- Bitti sayılır: İstanbul aynı görünüyor ama özel içerik koddan değil veriden geliyor.

---

## Faz 2 — İlk genişleme: Gebze–İzmit

Kartal'dan doğuya kesintisiz sürüş, altyapının gerçek testi.

- [ ] 2.1 Kocaeli (Gebze → İzmit) bölgelerini üret.
- [ ] 2.2 Kartal → Gebze → İzmit kesintisiz sürüş testi (D-100 ve TEM).
- [ ] 2.3 Semt listesi ve hızlı seyahat noktaları (Gebze, Darıca, Dilovası, Körfez, İzmit merkez).
- [ ] 2.4 Osmangazi Köprüsü (özel model gerekir).
- [ ] 2.5 Performans: 0.5'teki ölçümü yeni bölgelerde tekrarla.
- Bitti sayılır: Sultanahmet'ten İzmit'e durmadan sürülebiliyor.

## Faz 3 — Marmara

- [ ] 3.1 Yalova, Bursa, Sakarya, Tekirdağ, Kırklareli, Edirne, Çanakkale, Balıkesir (her biri ayrı adım).
- [ ] 3.2 Çanakkale Köprüsü, feribot hatları (Yalova, Eskihisar–Topçular, Bandırma).
- [ ] 3.3 Her ilde önce sürülebilirlik, sonra özel içerik.

## Faz 4 — Büyük şehirlerin özel içeriği

- [ ] Ankara, İzmir, Antalya, Bursa, Konya, Adana, Gaziantep, Trabzon, Eskişehir, Kayseri (her biri ayrı adım).
- [ ] Her şehir için: semtler, 5–15 simge yapı, meydanlar, toplu taşıma hatları.

## Faz 5 — Şehirlerarası ağ ve kırsal

- [ ] Otoyol ve devlet yolları ağı.
- [ ] Kırsal için daha düşük ayrıntı seviyesi: tarla, orman, köy kümeleri.
- [ ] Sürüş mesafeleri için hızlı seyahat ve şehirler arası yolculuk tasarımı (gerçek ölçekte İstanbul–Ankara saatler sürer).

## Faz 6 — Kalan bölgeler

- [ ] Ege, Akdeniz, İç Anadolu, Karadeniz, Doğu ve Güneydoğu Anadolu (bölge bölge).

---

## Açık kararlar (kullanıcının)
- Karoların barındırılacağı servis ve bütçe (1.6).
- Kırsalda ne kadar ayrıntı istendiği (Faz 5).
- Gerçek ölçek mi, kısaltılmış mesafeler mi (Faz 5).
