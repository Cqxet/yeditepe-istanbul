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
- [x] **Çatı eklentileri** (dal `feat/0.9c-cati-detaylari`, commit edilmedi):
  - Düz çatı: parapet (stile göre 0,9–1,1 m; gecekonduda seyrek), klima dış üniteleri, su depoları (beyaz/mavi/siyah/paslanmaz), uydu antenleri, güneş enerjili şofben (apartman/gecekondu, güneye eğik).
  - Kiremit çatı: tuğla baca, anten.
  - `world.js` → `flatRoofDetails` / `pitchedRoofDetails`. Karo başına tek birleşik nesne (çizim çağrısı +1), gölgesiz, `Q_WORLD.roofDd` ile yüksek/orta 3×3, düşük yalnızca bulunulan karo.
  - Ölçüm: eklentili/eklentisiz GPU farkı gürültü içinde (Bağcılar +398 bin üçgen). Görüntüler: `.shots/cati/`.
- [ ] **Cephe kabartmaları:** tarihi cumbalı evlerde gerçek 3D cumba çıkmaları ve dükkân tenteleri.

### 0.9d Gerçek veri araştırması ve GHSL yükseklik denemesi (2026-12-03, deneme aşamasında)
- [x] Ücretsiz kaynaklar araştırıldı:
  - Google Photorealistic 3D Tiles: geometri çıkarma yasak, önbellek/çevrimdışı yok, kota ~1.000/ay → oyuna uygun değil.
  - Google Open Buildings: Türkiye'yi kapsamıyor.
  - İBB: bina bina veri ücretli, açık olanı mahalle özeti.
- [x] Overture (2026-11-18) İstanbul ölçümü: 804 bin bina; kaynak yalnızca OSM (610 bin) + Microsoft (194 bin); yükseklik/kat yalnızca %7,1 (oyunla aynı); çatı tipi %1,4, cephe rengi %0,04 → Overture'a geçmek kazanç getirmiyor.
- [x] GHSL (GHS-BUILT-H ANBH 2018, 100 m, CC BY 4.0) karşılaştırması:
  - Semt ortalamalarında oyun 19 semtin 15'inde ±2 m içinde. Sapmalar: Şişli −5 m, Sarıyer +9 m, Ataşehir +6 m, Beyoğlu −2 m.
  - GHSL bina bazında zayıf: gerçek kat bilgili 51 bin binada korelasyon 0,32, ort. sapma 7,2 m. Yalnızca mahalle karakteri için uygun.
- [x] Deneme: `public/tiles-ghsl/` (git dışı), oyun `?tiles=tiles-ghsl` ile (yalnız geliştirme modu). Tahmini yükseklikli konut binaları kare ortalaması GHSL'e %70 çekildi (636 bin bina; tipik mahalle ~%11 alçaldı). Uzak şehir silüeti (`farb/`) henüz düzeltilmedi. Önce/sonra: `.shots/fark-ghsl-once-ghsl-sonra/`.
- [x] Kalıcı hâle getirildi (karolar değişmeden): `scripts/ghsl-factors.py` her 100 m oyun karesi için oran üretir → `public/tiles/ghsl.bin` (206 KB) + `ghsl.json`. `world.js` → `ghslHeight()` binaları inşa ederken, `farCity.js` uzak silüette uygular. Dosya yoksa ya da `?ghsl=0` (geliştirme) ise düzeltme yok. Kaynak verisi `.cache/ghsl/`. Atıf: açılış ekranı ve README.
- [ ] Faz 1.1'de üretim hattına (`build-tiles.mjs`) taşınabilir; şimdilik ayrı adım olarak kalıyor.

### 0.9e Gerçekçi grafik pilotu: Ortaköy meydanı (2026-12-03)
Amaç: küçük bir bölgede "oyun gibi" görünümden gerçekçiliğe; beğenilirse şehre yayılacak. Test noktası `ortakoy-meydan` (`src/dev/shots.js`), önce kareleri `.shots/ortakoy/`.
- [x] **1. Zemin:**
  - Boş kentsel zeminin türü (bahçe/otopark/meydan/avlu) rastgele seçiliyordu; Ortaköy meydanına "bahçe" düşmüştü. `squares.js` → `SQUARE_ZONES`: gerçek meydanlar enlem/boylam sınırıyla tanımlanır, içinde zemin her zaman meydan.
  - Fotoğraf tabanlı taş: Poly Haven `cobblestone_square` (Rob Tuytel, CC0, 1K) → `public/textures/pbr/`. Renk + (normal, pürüzlülük, AO tek dokuda). Tekrarı kırmak için 0°/90° iki örnek gürültüyle karıştırılıyor. Yalnızca pilot bölgesinde (`G.uPilot`), arazi ve kaldırım gölgelendiricilerinde.
  - Maliyet: meydan ekranı kapladığında ~+1 ms GPU (iki ölçüm). Şehre yayılırsa uzakta tek örneğe düşürülebilir.
- [x] **2. Cephe malzemeleri:**
  - Poly Haven (CC0, 1K, renk + normal + pürüzlülük + AO): `painted_plaster_wall` (boyalı sıva), `grey_plaster_02` (eski sıva), `medieval_blocks_03` (kesme taş), `concrete_wall_008` (brüt beton), `brick_wall_02` (tuğla) → `public/textures/pbr/` (13,2 MB). `materials.js` → `PILOT_WALLS`, iki doku dizisi `uPilotWallA` / `uPilotWallN`.
  - Pilot bölgesinde eski katman fotoğraf malzemesine eşlenir. Sıvada binanın rengi korunur, fotoğraftan yüzey deseni alınır; taş/beton/tuğlada fotoğrafın rengi. Tarihi kâgir binaların ~%14'ü çıplak kesme taş. Taş binalarda prosedürel blok çizgileri kapatıldı (fotoğrafta gerçek bloklar var).
  - Maliyet: cephe yakın plan ölçülebilir fark yok (iki ölçüm, −0,3/−0,5 ms gürültü). Ekran kartı belleği ~+56 MB (iki 5 katmanlı 1K dizi, mip dahil). Test noktası `ortakoy-cephe`.
- [x] **3. Cephe derinliği** (`world.js` → `facadeDetails`, pilot bölgesine değen binalar):
  - 3D saçak kornişi (iki kademe, modern rezidans/cam/sanayi hariç), kat silmeleri (tarihi kâgir/taş/ahşap), denizlik (13 cm çıkıntı), pervaz, tarihi binalarda pencere alınlığı. Gölge düşürür.
  - Gölgelendiricinin pencere yerleşimi JS'te kopyalandı (`upperWindow`, `groundShop`). GPU'nun hash'i JS'te tutmadığı için pilot bölgesinde dükkân/pencere tipi kararları tam sayı formülüyle (`pilotBh3`, `pilotCid`, değerler (k+0,5)/13) hem gölgelendiricide hem JS'te aynı veriliyor → 3D parçalar boyalı pencere/tabela ile hizalı.
  - Okunur Türkçe tabelalar: 16 genel esnaf (KUMPİR, WAFFLE, ECZANE, ÇAY BAHÇESİ, BALIK EKMEK, TEKEL BAYİİ, MARKET…; marka yok), tuvalde üretilen atlas, 3D pano, gece ışıklı.
  - Maliyet (120 kare × 3 tekrar ortanca, `ortakoy-meydan`): detaylı 17,40 / gölgesiz 17,18 / detaysız 16,89 ms → ~0,5 ms. ~39 bin üçgen.
  - Bilinen: kepenkler henüz yok; balkon kapılarına da pervaz geliyor; bölge sınırına taşan binaların dışarıda kalan duvarlarında karar farkı olabilir.
- [x] **4. Meydan eşyaları** (`squares.js`, yalnızca pilot bölgesi):
  - Yeni kit parçaları: çizgili tenteli üç tür pazar tezgâhı, camlı kumpir tezgâhı, dökme demir çift fenerli klasik lamba, siyah demir korkuluk, kayık (sivri gövde, mavi şerit, ahşap küpeşte/oturak, motor kapağı).
  - Meydan içi: rastgele yerine sabit düzen (tezgâh sıraları ve satıcıları, kumpirci, ağaç çukuru + bank, lamba + çöp kutusu).
  - Rıhtım: kıyı arazi taramasıyla bulunamıyordu (kıyı aslında `buildShore`'daki 1,32 m'lik taş rıhtım duvarı, arazi denize yavaş iniyor). Eşyalar kıyı çizgisini (`d.cl`) izleyerek diziliyor: 1,85 m'de bir korkuluk, 14 m'de bir lamba, denize bakan banklar (oturan insanlarla), 6–10 m açıkta 6 demirli kayık. Doğal kıyıda rıhtım olmadığı için eşya da yok.
  - Maliyet (120 kare × 3, `ortakoy-meydan`): ölçülebilir fark yok (gürültü içinde). ~52 bin üçgen, 7 instanced mesh. Test noktası `ortakoy-rihtim`.
- [x] **5. Ortaköy Camii özel modeli** (`landmarks.js` → `ortakoyCami`, simge yapı listesine eklendi; genel cami kalıbı orada artık çizilmiyor):
  - Plan TDV İslâm Ansiklopedisi'ne göre: ~12,25 m kare harim (dışta 16 m, köşe payeleriyle), pandantifli sağır kasnak üzerinde tek kubbe, kuzeyde (meydan yanı) iki katlı hünkâr kasrı ve taçkapı, kasrın harime bitiştiği köşelerde iki ince yivli tek şerefeli minare. Konum ve yön OSM ayak izinden.
  - Neo-barok cephe: iki sıra kemerli pencere (söve, kayıt, denizlik, kilit taşı), sütunlar, kat silmesi, kitabe panosu, saçak kornişi; her cephenin büyük kemerinde yelpaze biçimli dev pencere; köşe payelerinin üstünde kubbeli fenerler. Gece pencereler yanıyor.
  - Yeni: simge yapılara `pad` (zemin kotu). Kaba yükseklik verisinde (~10 m hücre) cami alanı 4 m eğimliydi; bir yanı gömülüp öbür yanı havada kalıyordu. `world.js` → `flattenPads` ayak izinde araziyi 1,6 m'ye düzler, 14 m'de yumuşakça eski haline döner (deniz hücrelerine dokunmaz).
  - Maliyet: malzemeye göre birleştirilmiş 5 mesh, ~16 bin üçgen; ölçülebilir fark yok. Test noktası `ortakoy-cami`.
- [x] **6. Işık ayarı** (GTAO ve ekran uzayı temas gölgeleri zaten vardı; pilotta güçlendirildi):
  - Cephe: binanın zeminle birleştiği ilk ~1,9 m'de ortam gölgelemesi (`fAo`, yalnızca dolaylı ışığı keser; artık ışık hesabına bağlı) ve ilk 0,8 m'de hafif dip kiri. Yalnızca pilot bölgesi.
  - Son işlem (`post.js`): pilot bölgesinde yakın AO `pow(v, 1.7)` ile koyulaştırıldı, temas gölgesi şiddeti 0,42 → 0,62. Bölge sınırında 10 m yumuşak geçiş.
  - Ortaköy Camii gece projektörle aydınlanıyor (`M.floodStone`, gece ışıklarıyla birlikte açılır).
  - Geliştirmede `?pilot=0` pilotu kapatır (karşılaştırma için; simge yapı ve zemin düzlemesi kalır).
- [x] **Kontrol (12 test noktası, pilot kapalı ↔ açık, `.shots/fark-pilot-kapali-pilot-acik/`):** pilot dışındaki 8 noktada fark yalnızca hareket eden araç, vapur ve kuşlar (%0–0,9 piksel). GPU süresi (120 kare × 3 ortanca, yüksek ayar, 1280×720), kapalı → açık: `ortakoy-meydan` 16,78 → 16,65, `ortakoy-cami` 16,47 → 16,09, `ortakoy-cephe` 18,61 → 18,40, `sultanahmet` 15,74 → 15,81 ms. Yani bu bilgisayarda ölçülebilir maliyet yok. Zayıf laptopta ayrıca denenmeli. Ek ekran kartı belleği ~56 MB (cephe dokuları).
- [x] **Düzeltme: klasik lambalar gece yanmıyordu** (dal `fix/pilot-fener-isik`): fener camları ayrı parça (`lampOldGlass`) olarak sokak lambası ampul malzemesiyle (`lampBulbMat`) çiziliyor; lamba konumları `d.sqLights` ile lamba haritasına (`lampPos`) ekleniyor → meydan ve rıhtım zemini aydınlanıyor; her fenere hale. Gece kareleri: `.shots/fener/`.
- [x] **Karar (2026-12-21):** kullanıcı "Ortaköy'ü yay" dedi → 0.9m. Önerilen sıra (önerilen: 1. zemin ve cephe malzemeleri tüm meydanlara, 2. cephe derinliği yakın mesafede her yere, 3. rıhtım eşyaları tüm sahil şeridine, 4. simge camiler tek tek özel model).
- [ ] **İstanbul sokak yoğunluğu:** kavşak trafik ışıkları, İETT otobüs durakları, çöp konteynerleri, kaldırım dubaları, park çalıları ve sahil/meydan detayları.
- [ ] **Performans kuralı:** tüm yeni geometri karo içi birleştirilmiş (`merged`) / `InstancedMesh` olacak ve 1080p Orta ayarda ≥ 60 FPS korunacak.

### 0.9f Yolları güzelleştirme (her yerde) (dal `feat/yol-guzellestirme`, 2026-12-04)
Test noktaları `yol-*` (`src/dev/shots.js`; otoyol, Barbaros, sahil yolu, Kadıköy/Bağcılar dar sokak, Balat arnavut kaldırımı; sürücü gözü + 18 m yukarıdan). Önce kareleri `.shots/yol-once/`.
- [x] **1. Asfalt yüzeyi:**
  - Asfalta yola hizalı köşe verisi (`aRd`: yol boyunca m, yanal m, yarı genişlik, şerit sayısı). Kavşak dolgusunda 0 (eski desen).
  - Gölgelendirici (`roadMaterial`): şerit başına iki koyu, cilalı tekerlek izi; şerit ortasında kesik yağ izi; bordür dibinde koyu oluk (yağmurda su birikir), kenardan ~1,2 m içeriye toz ve döküntü; yola hizalı enine kazı yamaları ve kenara yakın uzun kanal dolguları (katran derzli); şerit sınırlarında dalgalı katran yılanı; enine çatlaklar (bazıları dolgulu). Eski dünya eksenli yamalar ve örümcek ağı çatlaklar kaldırıldı/hafifletildi. Fotoğraf dokusu döndürülmüş ikinci örnekle karıştırılıyor (tekrar kırıcı). Ton hafif sıcak (mavimsi değil).
  - Maliyet (orta, 1920×1080, 60 kare ortalama GPU): `yol-otoyol-ust` 21,24 → 21,62 ms, `yol-barbaros` 22,75 → 20,28 ms → gürültü içinde. Kareler `.shots/yol-sonra2/`.
- [x] **2. Yol çizgileri** (`lineMaterial`, `buildRoads`):
  - Boya aşınıyor: geniş bölgelerde seyrelir, kenarları kırık (yakında delik delik); hafif sararma ve kir; ıslakta koyulaşır.
  - Gece far ışığında geri yansıma (cam boncuklu boya): farın aydınlattığı çizgi sürücüye parlak döner (`uHeadPos/uHeadDir/uHeadPow`).
  - Kavşağa giren şeritlerde 45 cm dur çizgisi (ana cadde, 8 m'den geniş sokak); ana caddelerde her giriş şeridine düz ok. Sağdan trafik: a→b yönü yolun sağ yarısı, tek yönlüde tüm genişlik. Test noktası `yol-kavsak-ust`.
- [x] **3. Bordür, ızgara, rögar:**
  - Bordür taşı ayrı beton parça (16 cm, pahlı üst kenar, eskimiş gri); kaldırım taşı bordürün arkasından başlar.
  - Asfalt gölgelendiricisinde (geometri yok): bordür dibinde ~34 m'de bir 90×48 cm döküm yağmur ızgarası (çerçeve + yarıklar), şeritlerde ~47 m'de bir Ø 66 cm kabartma desenli rögar kapağı ve etrafında onarım halkası. Metal pürüzlülüğü ayrı.
- [x] **4. Yol kenarları ve kavşaklar:**
  - Banket: kaldırımsız asfalt yolun kenarında 1–1,5 m toprak/çakıl şeridi (`shoulderMaterial`), dış kenarı düzensiz (gürültüyle kesilir), dışa doğru seyrek ot. Kavşakta ve başka yolun üstüne taşacaksa çizilmez.
  - Arazi yolu/kaldırımı delmesin (`conformTerrain`): 10,4 m'lik arazi ızgarası rampa aralarında yolun üstüne çıkıyordu (otoyoldaki düz yeşil alan). Yol üstündeki örnek noktalarda arazi yolun 12 cm altına inene kadar üçgen köşeleri alçaltılır; karo kenarına dokunulmaz, 2,5 m'den derin taşma tünel sayılır. Not: test kameraları araziye göre konumlandığı için yol kenarındaki noktalarda kamera biraz aşağı indi (Ortaköy, Galata karelerinde fark bundan).
  - Yol uçlarının kot kaynağı (`weldRoadEnds`): yatayda 0,6 m içinde buluşan yol uçlarının kotu ortalanır, fark 20 m'ye yayılır (0,15–2,2 m arası basamaklar).
  - Kavşak dolgusu 10 yerine 24 kenarlı; altındaki yoldan 0,2–3 m yüksekte kalacaksa çizilmez.
  - Bilinen: `yol-otoyol`'da Çevre Yolu kolu ile Mecidiyeköy Viyadüğü yatayda üst üste biniyor, aralarında 1 m kot farkı var (OSM verisi); genel kuralla düzeltilmedi.
- [x] **5. Arnavut kaldırımı ve yaya yolları:** pilotta kullanılan fotoğraf tabanlı taş (Poly Haven `cobblestone_square`) artık tüm arnavut kaldırımlı yollarda (servis, yaya caddesi, patika; `paverMaterial` 'cob'), 90–160 m arasında eski dokuya geçer.
- [x] **Kontrol:** 15 yol noktası (`.shots/yol-son/`), yol dışı 12 noktada taban ↔ son (`.shots/fark-taban-yol-son/`): 9 noktada %0,1–1,6 (gürültü), Ortaköy meydan/cephe ve Galata'da kamera kayması. GPU (orta, 1920×1080, 60 kare ortalama), taban → son: `yol-barbaros` 20,85 → 20,96, `yol-balat` 26,03 → 25,59, `yol-otoyol-ust` 20,53 → 21,30, `yol-bagcilar` 23,69 → 23,72 ms → gürültü içinde. Konsol temiz.

### 0.9g Kaldırımlar ve sokak donatısı (dal `feat/kaldirim`, 2026-12-04)
Test noktaları `kaldirim-sisli`, `kaldirim-kadikoy`, `kaldirim-bakirkoy` (+ `-ust`). Önce `.shots/kaldirim-once/`, sonra `.shots/kaldirim-sonra/`, yan yana `.shots/fark-kaldirim-once-kaldirim-sonra/`.
- [x] **Yola hizalı kilit parke** (`paverMaterial`, kaldırım tamponu `sideB`'ye `aRd` = yol boyunca m, bordürden uzaklık m, 1, yol sınıfı):
  - 20×10 cm şaşırtmalı parke, derzler `fwidth` ile yumuşatılmış (uzakta titremez); ara ara kırmızımsı ve kırık taş; bina dibinde ve bordür yanında kir; taş başına hafif eğim (normal).
  - Ana caddede (yol sınıfı ≤ 1) bordürden ~0,8 m içeride 30 cm sarı hissedilebilir yüzey (kabartmalı).
  - Hizalı veri olmayan yerlerde (meydan, eski dünya eksenli kaldırım) eski doku kalır.
- [x] **Sokak donatısı** (`squares.js` geometrileri, `world.js` `buildProps` yerleşimi):
  - Kavşak ağzında bolar dizisi (ana cadde veya 7 m'den geniş yol; bordürden 0,3 m, 1,5 m arayla).
  - Trafik lambası: giriş yönünün sağ kaldırımında, kavşak ucundan 4,9 m geride; geniş yolda kollu tip. Lamba camları ayrı malzeme (`signalLensMaterial`): 60 sn'lik döngü (yeşil %45, sarı %5, kırmızı %50), 40 m'lik hücre başına rastgele evre, dik yöndeki girişler ters evrede; gece parlıyor.
  - Ana caddede ~300 m'de bir otobüs durağı (çarpışmalı); kaldırımlı yollarda çöp kutusu (ana caddede ~45 m, diğerlerinde ~70 m arayla).
- [x] **Kontrol:** 9 nokta, değişen piksel %2–8 (kaldırım ve donatı). GPU (orta, 1920×1080, 60 kare ortalama), aynı oturumda taban ↔ sonra iki tur: `yol-barbaros` 24,1/21,1 → 24,0/23,8, `yol-otoyol-ust` 21,9/23,1 → 22,8/23,0, `yol-bagcilar` 23,6/25,3 → 25,6/25,6 ms → gürültü içinde (en fazla ~+1 ms). Çizim çağrısı +50–70 (donatı türü başına karo başına bir InstancedMesh). Donatıyı gizlemek ya da parke gölgelendiricisini kapatmak GPU süresini ölçülebilir değiştirmedi. `npm run build` temiz.
  - İleride: lamba camları renk başına ayrı çizim (karo başına 6); tek geometri + renk özniteliğiyle 2'ye inebilir.

### 0.9h Kasma: arabadan iniş ve kamera geçişlerinde donma (dal `fix/kasma`, 2026-12-04)
- [x] **Sebep:** oyuncu aracının far ışığı (`SpotLight`) far kapalıyken gizleniyordu (`entities.js`). Yaya moduna geçince sahnedeki spot ışık sayısı değişiyor, three.js bu yüzden sahnedeki **tüm** malzemelerin gölgelendiricilerini yeniden derliyordu. Ölçüm: ilk inişte tek kare 15.977 ms (49 program).
- [x] **Düzeltme:** far ışığı hep görünür, kapalıyken şiddeti 0. Kokpit ve yürüyen karakter açılışta (yükleme ekranı arkasında) arka planda derleniyor (`prewarm`, `renderer.compileAsync`).
- [x] **Sonuç** (`__yt.vehicleEvents()`, ilk tur, en uzun kare): iniş 15.977 → 105 ms, iç kamera 256 → 70 ms, biniş 374 → 97 ms. İkinci turda hepsi < 30 ms. Kalan tek seferlik 1–3 program: karakterin gölge (derinlik) gölgelendiricisi, içeriden görülen çift yüzlü cam.
- [x] Sürüşteki takılmalar → 0.9i.

### 0.9i Sürüşteki takılmalar, grafik düşürmeden (dal `fix/surus-kasma`, 2026-12-04)
- [x] **Lamba ışık haritası GPU'da:** her lamba toplamalı bir kare olarak 512×512 hedefe çizilir (aynı düşüş formülü, aynı piksel merkezleri). Eskiden işlemcide tabloya basılıp 4 MB doku yükleniyordu: Barbaros'ta karo yüklenirken tek karede 15–16 ms → ~0. Not: three.js örnekli geometrinin ilk tamponunu önbelleğe alıyor; kapasite aşılınca geometri baştan kurulmalı (aynı geometride tampon değiştirmek haritayı boş bırakıyordu).
- [x] **Çim ve lamba haritası ayrı karelerde** (her 10 karede 0. ve 5. kare).
- [x] **Karo inşası kare bütçesine bağlı:** döngüler sabit sayaç yerine süreye bakar (`over()`, 5 ms). `buildRoads` ve `conformTerrain` adım adım çalışır; yol hazırlığı, arazi uyumu, arazi, yollar, raylar ayrı adımlar; bina birleştirme, donatı bölümleri, simge yapılar arasında bekleme noktası.
- [x] **Karo silme ve LOD:** karede en fazla bir karo silinir, kare doluysa ertelenir (en geç 15 karede bir, 6'dan fazla birikmişse her kare). Karo sınırı geçişinde LOD yalnız uzaklık sınıfı değişen karolara uygulanır.
- [x] **Yeni malzemeler arka planda derlenir:** henüz derlenmemiş malzemeli nesne derleme bitene kadar katman 1'de bekler (çizilmez), hazır olunca katman 0'a döner (`guard`). Karonun tamamını gizlemek denendi ve bırakıldı: bütün geometri tek karede GPU'ya yüklenip 70–120 ms takılma yapıyordu.
- [x] **Sonuç** (`__yt.drive`, 90 km/s, 30 sn, taban → son): sahil yolu 33 ms'yi aşan kare 43 → 8, p99 40,3 → 28,3 ms, en uzun 163 → 41 ms; Barbaros 28 → 3, p99 38,0 → 28,9 ms, en uzun 48 → 37,5 ms. Görüntü: 11 gündüz/gece karesi aynı oturumdaki tabanla %0,0–0,8 (trafik); çim zaman zaman çekime yetişmiyor (çekim aracı zamanlaması, iki yönde de görüldü).
- [ ] Kalan: ara sıra 8–11 ms'lik tek bina grubu adımı; temel kare GPU'da 17–23 ms (görünür pencerede tekrar ölçülmeli; okyanus/bulut güncellemesini seyreltmek, tam çözünürlüklü son işlem geçişi 2,9 ms).

### 0.9j Tünel ve alt geçit ağızları (dal `feat/tunel-agzi`, 2026-12-04)
- [x] **Sorun:** 233 tünelin 466 ağzı, düz arazinin üstünde duran sabit 8,6 m'lik gri bir kutuydu. Arkası ve üstü boştu, içi düz siyah bir yüzeydi, çift tüplerde iki kutu iç içe geçiyordu. Ölçüm: ağzın üstündeki ve arkasındaki arazi yol seviyesinde (−3…+4 m). Yol tünele inmiyor (geçiş ışınlamayla yapılıyor).
- [x] **Gömülü ağız (cut-and-cover):** alın duvarı (açıklık 5,4 m, lento 1,3 m, yan ayaklar, koyu harpuşta) ve arkasında tünelin ilk 15–20 m'sini örten toprak tümsek. Tümsek arazi malzemesiyle çizilir (çim, dik şevde kaya geçişi kendiliğinden gelir) ve 2 m ızgarayla araziye oturur. Şev yanlarda ve arkada 1:2 iner. Yol veya bina gelirse önünde dikleşir (uzaklık dönüşümüyle). Alın duvarı yana doğru tümseğin kesitini izleyen eğimli kanatlara dönüşür.
- [x] **İç kısım:** duvar, tavan ve zemin derine doğru kararır, tavanda ışık bantları var, dipte siyah kapak. Derinlik, tümseğin tavanı örttüğü yere kadar. Tünel gövdesi boyunca arazi tabanın altına indirilir (yoksa tepe içeriden görünüyordu), tümsek oyulmadan önceki yüzeye kadar geri doldurur.
- [x] **Çift tüpler** (çift yönlü yolun iki ağzı, biri 24 m'ye kadar geride ya da komşu karoda olabilir) başlangıçta gruplanır ve tek alın duvarında birleşir.
- [x] Yapı artık karo inşasında, zaman bütçesine bağlı adımlarla kurulur (eskiden açılışta tek, kırpılmayan bir ağdı). `portals` dizisi ve ışınlama değişmedi. Barbaros ve Dolmabahçe sürüşünde 6 ms'yi aşan tünel adımı yok.
- [x] Çekimler `tunel-once` → `tunel-sonra` (8 kare: Taşkışla, Dolmabahçe, Barbaros, Cumhuriyet, Vecdi Diker; kuşbakışı ve sürücü gözü).
- [ ] Bilinen: üstünden eş seviyede yol geçen alt geçitlerde tümsek alçalır, alın duvarı arkası boş kalabilir (yolun gerçekten inmesi ayrı bir iş → 0.9k). Tümseğin üstünde yürüme/sürüş fiziği yok (yalnız görsel). Çok yakın ikiz tüplerde yolun kenar duvarı komşu tüpün içinde görünebiliyor.

### 0.9k Yol tünele iner: rampa yarması (dal `feat/tunel-rampa`, 2026-12-04)
- [x] **Rampa verisi:** `scripts/build-ramps.mjs` mevcut karolardan her ağza inen yaklaşım yolunu izler. Karo sınırında kesik parçaları uç uca ekler, ilk kavşakta (başka yolun düğümü), köprüde ya da 140 m'de durur. Ağzın arkasındaki arazi zaten yüksekse daha az iner. Çıktı `public/tiles/ramps.json` (110 KB): 466 ağzın 458'inde rampa var, derinlik medyanı 6,1 m, uzunluk medyanı 113 m. Eğim hedefi %7,5, en fazla %10, iki uçta eğimsiz geçiş. Aynı dosyada her ağız için tünelin üstünden eş seviyede geçen ilk yola uzaklık var (318 ağızda 45 m içinde). Karolar yeniden üretilirse bu betik de çalıştırılmalı.
- [x] **Yol iner:** rampa üstündeki yol 4 m'lik parçalara bölünür ve ağza doğru alçaltılır. Kavşak diskleri, trafik, yaya, lambalar ve fizik aynı kotu kullanır. Ağız ve çıkış kotu (ışınlama) da iner. Sürüş testi: Taşkışla'nın iki ağzında araç 5–6 m inip ağızda tünele giriyor.
- [x] **Yarma:** iki yanda başlıklı istinat duvarı. Arazi oyulmaz: yarmaya ya da tünel gövdesine (taban–tavan arası) giren arazi hücresi 5×5 alt parçayla aynı yüzeyde yeniden örülür, kesime girenler atılır. Duvar arkasında arazi renginde bir şerit kenarı örter. Fizikte yarma içinde yol, dışında arazi geçerli. Çim ve ağaç yarmaya / tünel gövdesine konmaz.
- [x] **Ağız:** döşeme arazi seviyesine indiği için alın duvarı yerden ~1 m korkuluk kadar çıkar, tümsek alçak bir sete döner. Üstünden geçen yollar artık mantıklı. İç derinlik ve arazi deliği karo yükleme sırasından bağımsız (hazır hesaplanmış uzaklıktan). Farklı derinliğe inen ikiz tüpler yine tek duvarda birleşir. Tümsek ve duvar arkası şeridi komşu yarmanın üstüne taşmaz.
- [x] Çekimler `tunel-sonra` → `tunel-rampa` (aynı 8 kare).
- [ ] Ölçüm (`__yt.drive`, Dolmabahçe, 22 m/sn, ön yüklemesiz zorlama testi, 1500 kare): 33 ms'yi aşan kare 25 → 40, p50 24,1 → 25 ms. En uzun 230–270 ms'lik kareler önceki sürümde de var: gölge geçişinde geç derlenen gölgelendiriciler, ayrı iş. Karo adımlarında tünel kaynaklı 6 ms'yi aşan adım yok.
- [ ] Bilinen: yarma duvarı rampa boyunca sürekli; yarmanın içine bağlanan yan yol olursa (veride kavşaktan önce durduğu için az) duvar onu keser. Rampa olmayan 8 ağız eski haliyle (yer seviyesinde) kalır.

### 0.9l Köprü yolları ve içinden geçilen alt geçitler (dal `feat/tunel-rampa`, 2026-12-04)
- [x] **Köprü yolları:** OSM tabliye kotu kule dibinde çöküyordu (FSM doğu: 62 m → 57 m, yamaçta yine 65 m). Yol kirişin altında kalıyor, yan açıklıkta inip çıkıyordu. `scripts/build-decks.mjs` → `public/tiles/decks.json`: her köprü, yaka ve yön için kule ile yan açıklık ucu arasındaki yol noktalarının üst zarfı alınır, oyun yolu bu zarfa yükseltir (en çok: 15 Temmuz 1,4 m, FSM 6,8 m, YSS 11,1 m). Uçlarda özgün kotla birleştiği için yol kesilmez. Yükseltilen yaklaşımın altındaki arazi sete kadar doldurulur. Fizik aynı profili kullanır.
- [x] **İçinden geçilen tüpler:** 1 km'den kısa tünellerde ışınlama yerine gerçek tüp var (233 tünelin 203'ü). `build-ramps.mjs` iki ağzı Hermite eğrisiyle bağlar (yarıçap ≥ 35 m, eğim ≤ %15), uzunluğu veri uzunluğuna ±%6 uydurur. Çift yönlü ikizler ortak gövdede birleşir (159 tüp, 44 ortak gövdeli). Tüp, üstünden geçen yolun 6,3 m altına ve arazinin altına iner (en derin 8 m), uçlarda rampa kotuyla birleşir. Tüp yolları karo yol biçiminde üretilir: araç fiziği, trafik ağı, şerit çizgileri aynı yoldan gelir. Görsel: duvar, kaldırım, tavan, 7 m'de bir ışık. Ağız açık (siyah kapak yok), ikiz ağızlar tüp genişliğinde tek açıklık.
- [x] Sürüş testi (oyuncu aracı, 70 örnek tüp, 15 m/sn otomatik): 67'si temiz, araç öbür ağızdan tam hızla çıkıyor. 3'ünde (ti 10, 168, 37) ağızda tek 0,5–0,64 m'lik sarsıntı var. Trafik araçları tüpten geçiyor (gezinme düğümleri iki uçta bağlı). Üretim derlemesi temiz.
- [x] Çekimler: `kopru-once` → `kopru-sonra` (FSM doğu yol/üst, FSM batı, YSS batı), `tunel-rampa` → `tunel-tup` (5 ağız karesi + Taşkışla, Barbaros ve 4 numaralı tüpün iç kareleri).
- [ ] Bilinen: 1 km'den uzun 30 tünel hâlâ ışınlıyor. Tüp güzergâhı gerçek tünel ekseni değil, iki ağız arası eğri (OSM'de tünel geometrisi karoda yok). Ağız düğümüne bağlanan, rampaya alınmamış dik yan yollar küçük sarsıntı yapıyor (yukarıdaki 3 tüp). Bazı tüplerin içine üstteki binanın gövdesi giriyor (Taşkışla'da iki kutu görünüyor); bina temelinin tüp hacmine göre kırpılması ayrı iş.

---

### 0.9m Ortaköy pilotunu şehre yayma (dal `feat/ortakoy-sehre-yayilim`, 2026-12-21)
- [x] **Cephe malzemeleri her yerde:** fotoğraf tabanlı sıva/eski sıva/kesme taş/beton/tuğla (0.9e'deki Poly Haven CC0 dokuları, yeni doku yok) bütün binalarda. Modern mantolamada (stil 7) sıva deseni yarı şiddette. Dükkân/pencere tipi kararı her yerde tam sayı formülüyle (3D detayla hizalı).
- [x] **Meydan taşı:** boş zemin "meydan" olan her yerde fotoğraf tabanlı taş; 140–260 m arasında prosedürel taşa yumuşak geçiş (uzakta doku tekrarı görünmesin). Kaldırımların yola hizalı parkesi aynen kaldı (Ortaköy içinde pilottaki gibi taş).
- [x] **Işık:** bina dibi ortam gölgelemesi ve dip kiri, güçlendirilmiş yakın AO (`pow 1.7`) ve temas gölgesi (0,62) her yerde.
- [x] **Yakın 3D cephe detayı** (`world.js` → `addFacadeEdge`, `updateFacadeCells`, `buildFacadeCell`): saçak kornişi, kat silmesi, denizlik, pervaz, alınlık ve okunur tabelalar. Bütün şehirde kurmak yoğun karoda 1–2 milyon üçgen ediyor (tahmin, `-6_-6` en yoğunu), bu yüzden kenarlar 100 m'lik hücrelere ayrılıyor; yalnızca oyuncuya yakın hücreler zaman dilimli kuruluyor (yüksek 180 m, orta 120 m, düşük kapalı), 60 m ötede bırakılıyor. Gölgeyi yüksekte 80 m içi düşürüyor, ortada düşürmüyor. Tahmini ek üçgen: yüksekte 0,4–1,3 milyon, ortada 0,2–0,4 milyon (yoğun semtte).
- [x] Geliştirmede `?sehir=0` hepsini kapatır (aynı derlemede önce/sonra; Ortaköy pilotu `?pilot=0` ile ayrıca).
- [ ] **Ölçüm (yapılmadı):** geliştirme ortamında tarayıcı yoktu. RTX 3050'de: `node scripts/test/fps.mjs <adres>/?sehir=0 once` ve `node scripts/test/fps.mjs <adres> sonra` (dönüşümlü iki kez), `bellek.mjs` ile karo kurma süresi ve `uzun-surus.mjs` ile sürüşte takılma (adım günlüğünde `cephe-detay`).
- [ ] Sırada (öneri): rıhtım eşyaları bütün sahil şeridine, cumba/tente kabartmaları, simge camiler.
### 0.9n Araç fiziği: fizik-motoru entegrasyonu (dal `feat/fizik-motoru`, 2026-12-21)
- [x] `vendor/fizik-motoru/`: physics-core ve vehicle-data, fizik-motoru `phase-10/garage-3d` (`2aa570e`), değiştirilmeden; npm çalışma alanı. Yenileme: `scripts/sync-fizik-motoru.sh`.
- [x] `src/physics/playerPhysics.js`: 240 Hz sabit adım (`World.advance`), görüntü ara değerlemesi, eksen eşlemesi (fizik z yukarı ↔ oyun y yukarı), dışarıdan taşınmayı (ışınlanma, tünel, yeniden doğma, araç değişimi) algılayıp aracı yeniden yerleştirme.
- [x] Zemin: `world.groundAt` gövdenin yüksekliğiyle sorgulanır (köprü üstü / altı, tünel ayrımı), normal 30 cm'lik farkla; yol kuru/ıslak asfalt (`uWet`), yol dışı "kentsel zemin" (μ 0,8, tahmini).
- [x] `src/physics/autoDriver.js`: otomatik vites (devir sınırının %93'ünde yukarı), kalkışta devir kontrollü debriyaj, durunca S ile geri vites, rampalı pedal ve hızla azalan direksiyon.
- [x] `src/physics/vehicleParams.js`: 38 katalog aracı E46'dan türetilir (kütle, dingil, iz, teker, güç, azami hız, tutuş, çekiş düzeni; atalet eşdeğer kutudan, son dişli azami hızdan, sürükleme alanı güç dengesinden). E46 dışındaki değerler tahminidir.
- [x] Çarpışma: binalar/duvarlar/bariyerler/su eski kurallarla (köşe yoklaması, kayma, sekme) kare sonunda; araç–araç `carpisma.js` ile. Düzeltme gövdenin düzlemsel konum/hızına yazılır.
- [x] Testler (`npm test`, 8): E46 0–100 5,34 s (fizik-motoru 5,39), 100–0 37,9 m (36,20), bütün araçlar geçerli, azami hızlar kataloğa ±%12, köprü katmanı, yön/işaret, çarpışma arayüzü, adım süresi (~45 µs, Node).
- [ ] Tarayıcıda denenmedi (geliştirme ortamında tarayıcı yok): elle sürüş, kaldırım/kavşak basamakları, tünel ağızları, köprü kenarı, çarpışma hissi. `?fizik=0` eski sürüşle karşılaştırır.
- [ ] Bilinen: çarpışma gerçek 3B temas değil (düzlemsel, kare başına); Togg (elektrikli) içten yanmalı motorla yaklaşık; trafik araçları eski modelde.
- [x] **Düzeltme (2026-12-21, canlıdan gelen bildirim: sekmede kontrolden çıkma, zeminden fırlama):** lastiğe 0,3 m'den yüksek ani kot sıçraması (duvar, istinat, başka katmandaki yol) verilince yay kuvveti gövdeyi metrelerce fırlatıyordu; böyle sıçrama artık lastik için engel (teker eski kotunda kalır, gerçekten üstündeyse saniyede 0,4 m ile yükselir). Zemin verisi olmayan noktada teker düzlemi sürer (eskiden 50 m aşağı verilip araç gömülüyordu). Oyunun çarpışmasında aracın sürerek çıkabileceği basamak 1,75 m'den 0,35 m'ye indi; yol üstünde yarım saniye takılınca araç basamağın üstüne kaldırılır. Güvenlik ağı: yukarı hız 6 m/s, yalpa/yunuslama hızı 4 rad/s ile sınırlı. 5 yeni test (14/14).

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
