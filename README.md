# Yedi Tepe — İstanbul

Tarayıcıda çalışan açık dünya İstanbul sürüş oyunu. Beylikdüzü'nden Kartal'a gerçek OpenStreetMap
yolları ve binaları, Boğaz köprüleri, tramvaylar, vapurlar, trafik ve yayalar. Three.js (WebGL2) + Vite.

## Çalıştırma

```
npm install
npm run dev
```

Derleme: `npm run build` (çıktı `dist/`).

## Araç fiziği

Oyuncu aracı kendi fizik motorumuzla sürülür: [fizik-motoru](https://github.com/Cqxet/fizik-motoru) (gövde, dört süspansiyon,
Magic Formula lastikler, motor, şanzıman, diferansiyel, fren, ABS/TCS/ESC). Kopyası `vendor/fizik-motoru/` altında, kaynak commit
`VENDOR.md`'de. Oyun tarafı `src/physics/`: 240 Hz sabit adım ve görüntü ara değerlemesi, köprü/tünel için yüksekliğe duyarlı zemin
sorgusu, otomatik vites (S ile geri vites), katalogdaki araçların fizik tanımları. Tam veri yalnızca BMW E46 M3 için var; diğer araçlar
kataloğun kütle, güç, azami hız, tutuş, ölçü ve çekiş bilgisiyle E46'dan türetilir (tahmini). Binalar, duvarlar ve araçlarla çarpışma
oyunun mevcut kurallarıyla çözülüp gövdeye yazılır. Trafik araçları eski hafif modelde kalır.

Testler (tarayıcı gerekmez, Node 22.18+): `npm test`

## Sürüş testi ve ölçümler (geliştirme sürümü)

`npm run dev` ile açılan oyunda:

- `?surus=mahmutbey` (`sultanahmet`, `levent`, `galata`, `15temmuz`) elle sürüş testini açar; oyun içinde I tuşu da açar. Mavi oklar görevi gösterir. K: tamam, J: burada sorun var, I: sıradaki görev, Shift+I: sıradaki bölge, Y: başa dön, U: paneli gizle. Kayıt: `.shots/surus/`
- `?net=0` eski yol ağıyla açar (karşılaştırma için)
- `?fizik=0` eski (bisiklet modeli) sürüşle açar; varsayılan sürüş fizik-motoru'dur (karşılaştırma için)
- `?sehir=0` fotoğraf tabanlı cephe/meydan malzemesini, yakın 3D cephe detayını ve güçlü temas gölgesini kapatır (önce/sonra ölçümü için)
- `?dizi=1` çizilen geometrinin işlemci kopyasını tutar (geometri okuyan testler ister)

Başsız testler (Chrome ya da Edge, ek paket yok; `<adres>` çalışan geliştirme sunucusu):

| Komut | Ne ölçer |
|---|---|
| `node scripts/test/surus.mjs <adres> <etiket> oto hepsi` | Beş bölgede otomatik sürüş (`alan`: kaplama taraması, `canli`: trafikle gerçek zamanlı) |
| `node scripts/test/trafik.mjs <adres> <etiket> mahmutbey 120 777,1,2` | Trafik davranışı, sabit tohumla |
| `node scripts/test/fps.mjs <adres> <etiket>` | CPU ve GPU kare süresi, FPS |
| `node scripts/test/bellek.mjs <adres> <etiket>` | Karo kurma süresi, bellek tepesi, sızıntı |
| `node scripts/test/uzun-surus.mjs <adres> <etiket> 20` | 20 dakikalık gerçek zamanlı sürüşte kare süresi ve bellek |
| `node src/dev/net-bosluk.mjs hepsi` | Yol yüzeyindeki boşluklar (karo dosyalarından) |
| `node src/dev/net-kot.mjs hepsi` | Yükseklik basamakları |
| `node src/dev/net-bina.mjs hepsi` | Yola taşan binalar (`HAM=1`: kural uygulanmadan) |

Çevrimdışı denetimler bütün haritada bellek ister: `node --max-old-space-size=7000 src/dev/net-bosluk.mjs hepsi`

## Klasörler

- `src/` — oyun kodu; `src/gfx/` atmosfer, bulut, su (FFT), malzeme ve son işlem
- `public/tiles/` — üretilmiş harita karoları
- `public/models/`, `public/people/`, `public/textures/` — araç, insan ve doku dosyaları
- `scripts/build-tiles.mjs` — karo üretici (`npm run tiles`; `.cache/` içinde OSM PBF, DEM ve bina verisi ister)
- `scripts/build-net-all.mjs` — yol ağı v2 üretici (`npm run net`, ~30 dk; `public/tiles/net/`). Karolara dokunmaz; `.cache/osm/Istanbul.osm.pbf` ister. Tek bölge: `node scripts/build-net.mjs --range x0,x1,z0,z1`
- `scripts/net/` — yol ağı üreticisinin parçaları (geometri, yükseklik, şeritler, bina kuralı `bina.mjs`)
- `scripts/build-vehicles.mjs` — araç GLB üretici (`.cache/veh/` içinde kaynak modelleri ister)

Kaynak veriler (`.cache/`) depoda yoktur; oyunu çalıştırmak için gerekmez.

## Kaynaklar ve lisanslar

- Harita: © OpenStreetMap katkıda bulunanlar (ODbL)
- Ek binalar: Microsoft Building Footprints (ODbL)
- Bina yükseklik düzeltmesi: GHSL GHS-BUILT-H R2023A, Avrupa Komisyonu Ortak Araştırma Merkezi (CC BY 4.0) — `scripts/ghsl-factors.py` → `public/tiles/ghsl.bin`
- Yükseklik: AWS Terrain Tiles (Terrarium)
- Araç/tekne modelleri ve gölgelendirici uyarlamaları: [Earth Online](https://github.com/duolahypercho/earthonline) (Apache-2.0), bkz. `public/models/LICENSE-earthonline.txt` ve `NOTICE-earthonline.txt`
- Citroën DS3 Racing modeli (`public/models/hq/ds3_real.glb`): [amogusstrikesback2, Sketchfab](https://sketchfab.com/3d-models/citroen-ds3-racing-e2b307d999634221a1f2446f1fcff37d); sayfada CC BY 4.0 yazıyor, ancak özgün dokularda Gameloft / Asphalt 8 yazısı var (**hak sahipliği doğrulanmadı**). Değişiklikler: plakalar, kabartma dokusu ve ışık kartlarının bir kısmı çıkarıldı, boya maskesi eklendi
- İnsan modelleri: Microsoft Rocketbox (MIT), bkz. `public/people/LICENSE-rocketbox.md`
- Dokular: Poly Haven ve ambientCG (CC0), ez-tree (MIT), bkz. `public/textures/KAYNAK.txt`
- Three.js (MIT); Basis Universal kod çözücü (`public/basis/`, Apache-2.0)

Araç marka ve model adları sahiplerine aittir; projenin bu markalarla bağlantısı yoktur.
