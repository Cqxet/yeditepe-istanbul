# Yedi Tepe — İstanbul

Tarayıcıda çalışan açık dünya İstanbul sürüş oyunu. Beylikdüzü'nden Kartal'a gerçek OpenStreetMap
yolları ve binaları, Boğaz köprüleri, tramvaylar, vapurlar, trafik ve yayalar. Three.js (WebGL2) + Vite.

## Çalıştırma

```
npm install
npm run dev
```

Derleme: `npm run build` (çıktı `dist/`).

## Klasörler

- `src/` — oyun kodu; `src/gfx/` atmosfer, bulut, su (FFT), malzeme ve son işlem
- `public/tiles/` — üretilmiş harita karoları
- `public/models/`, `public/people/`, `public/textures/` — araç, insan ve doku dosyaları
- `scripts/build-tiles.mjs` — karo üretici (`npm run tiles`; `.cache/` içinde OSM PBF, DEM ve bina verisi ister)
- `scripts/build-vehicles.mjs` — araç GLB üretici (`.cache/veh/` içinde kaynak modelleri ister)

Kaynak veriler (`.cache/`) depoda yoktur; oyunu çalıştırmak için gerekmez.

## Kaynaklar ve lisanslar

- Harita: © OpenStreetMap katkıda bulunanlar (ODbL)
- Ek binalar: Microsoft Building Footprints (ODbL)
- Bina yükseklik düzeltmesi: GHSL GHS-BUILT-H R2023A, Avrupa Komisyonu Ortak Araştırma Merkezi (CC BY 4.0) — `scripts/ghsl-factors.py` → `public/tiles/ghsl.bin`
- Yükseklik: AWS Terrain Tiles (Terrarium)
- Araç/tekne modelleri ve gölgelendirici uyarlamaları: [Earth Online](https://github.com/duolahypercho/earthonline) (Apache-2.0), bkz. `public/models/LICENSE-earthonline.txt` ve `NOTICE-earthonline.txt`
- İnsan modelleri: Microsoft Rocketbox (MIT), bkz. `public/people/LICENSE-rocketbox.md`
- Dokular: Poly Haven ve ambientCG (CC0), ez-tree (MIT), bkz. `public/textures/KAYNAK.txt`
- Three.js (MIT); Basis Universal kod çözücü (`public/basis/`, Apache-2.0)

Araç marka ve model adları sahiplerine aittir; projenin bu markalarla bağlantısı yoktur.
