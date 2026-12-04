# GHSL yükseklik düzeltme oranları (0.9d)
#
# Oyundaki binaların ~%93'ünün yüksekliği tahmindir (OSM'de kat/yükseklik yok). Bu betik her 100 m'lik oyun karesi için
# bir oran hesaplar: o karedeki tahmini-yükseklikli konut binalarının alan ağırlıklı ortalaması, GHSL'in uydudan ölçtüğü
# ortalama bina yüksekliğine doğru %70 çekilir. Oyun (world.js, farCity.js) binaları inşa ederken bu oranı uygular.
#
# Girdi : .cache/ghsl/GHS_BUILT_H_ANBH_E2018_GLOBE_R2023A_54009_100_V1_0_R5_C21.tif
#         (https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_BUILT_H_GLOBE_R2023A/GHS_BUILT_H_ANBH_E2018_GLOBE_R2023A_54009_100/V1-0/tiles/ , CC BY 4.0)
#         public/tiles/*.json (mevcut karolar)
# Çıktı : public/tiles/ghsl.bin (uint8, oran×100, 100 = değişiklik yok), public/tiles/ghsl.json (ızgara bilgisi)
# Gerekli: python 3, numpy, pillow
# Kullanım: python scripts/ghsl-factors.py
import json, math, os
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TIF = os.path.join(ROOT, '.cache', 'ghsl', 'GHS_BUILT_H_ANBH_E2018_GLOBE_R2023A_54009_100_V1_0_R5_C21.tif')
TILES = os.path.join(ROOT, 'public', 'tiles')
STRENGTH, LO, HI = 0.7, 0.5, 1.6
GHSL_BIAS = 1.05  # gerçek kat bilgili 51 bin binada GHSL ortalaması gerçeğin ~%5 altında
CELL = 100

# ---- GHSL (Mollweide ESRI:54009, 100 m), 3×3 yumuşatılmış ----
Image.MAX_IMAGE_PIXELS = None
G = np.array(Image.open(TIF)).astype(np.float32)
G[G <= 0] = np.nan
pad = np.pad(G, 1, constant_values=np.nan)
stack = np.stack([pad[1 + dy:1 + dy + G.shape[0], 1 + dx:1 + dx + G.shape[1]] for dy in (-1, 0, 1) for dx in (-1, 0, 1)])
with np.errstate(all='ignore'):
    GS = np.nanmean(stack, axis=0)
GX0, GY0, GPX, R = 1959000.0, 5000000.0, 100.0, 6378137.0

idx = json.load(open(os.path.join(TILES, 'index.json'), encoding='utf8'))
OLAT, OLON = idx['origin']['lat'], idx['origin']['lon']
MX, MZ = 111320 * math.cos(math.radians(OLAT)), 110574
TX0, TX1, TZ0, TZ1 = idx['range']
TILE = idx['tile']
X0, Z0 = TX0 * TILE, TZ0 * TILE
W, H = (TX1 - TX0 + 1) * TILE // CELL, (TZ1 - TZ0 + 1) * TILE // CELL

def ghsl_at(x, z):
    phi, lam = math.radians(OLAT - z / MZ), math.radians(OLON + x / MX)
    th = phi
    for _ in range(12):
        th -= (2 * th + math.sin(2 * th) - math.pi * math.sin(phi)) / (2 + 2 * math.cos(2 * th))
    mx, my = 2 * math.sqrt(2) / math.pi * R * lam * math.cos(th), math.sqrt(2) * R * math.sin(th)
    r, c = int((GY0 - my) // GPX), int((mx - GX0) // GPX)
    return GS[r, c] if 0 <= r < GS.shape[0] and 0 <= c < GS.shape[1] else np.nan

def adjustable(style, h):  # world.js'teki ghslAdjustable ile aynı kural
    k = (h - 0.9) / 3.15
    real = k >= 1 and abs(k - round(k)) < 0.02  # OSM building:levels'tan gelmiş
    return style in (0, 1) and h < 36 and not real

# ---- karelerdeki tahmini-yükseklikli binaların alan ağırlıklı ortalaması ----
acc = np.zeros((H, W, 2), np.float64)
for f in os.listdir(TILES):
    if not f.endswith('.json') or not f[0] in '-0123456789' or '_' not in f: continue
    tx, tz = map(int, f[:-5].split('_'))
    for b in json.load(open(os.path.join(TILES, f), encoding='utf8')).get('b', []):
        h = b['h'] / 10
        if not adjustable(b.get('s'), h): continue
        p = b['p']; n = len(p) // 2
        if n < 3: continue
        xs = [tx * TILE + p[k * 2] / 10 for k in range(n)]; zs = [tz * TILE + p[k * 2 + 1] / 10 for k in range(n)]
        a = abs(sum(xs[k] * zs[(k + 1) % n] - xs[(k + 1) % n] * zs[k] for k in range(n))) / 2
        cx, cz = int((sum(xs) / n - X0) // CELL), int((sum(zs) / n - Z0) // CELL)
        if 0 <= cx < W and 0 <= cz < H:
            acc[cz, cx, 0] += a * h; acc[cz, cx, 1] += a

# ---- oran ızgarası ----
out = np.full((H, W), 100, np.uint8)
ks = []
for cz in range(H):
    for cx in range(W):
        a = acc[cz, cx, 1]
        if a <= 0: continue
        g = ghsl_at(X0 + (cx + 0.5) * CELL, Z0 + (cz + 0.5) * CELL)
        if not np.isfinite(g): continue
        f0 = min(HI, max(LO, g * GHSL_BIAS / (acc[cz, cx, 0] / a)))
        k = 1 + STRENGTH * (f0 - 1)
        out[cz, cx] = int(round(k * 100)); ks.append(k)

out.tofile(os.path.join(TILES, 'ghsl.bin'))
json.dump({'x0': X0, 'z0': Z0, 'cell': CELL, 'w': W, 'h': H, 'scale': 100,
           'kaynak': 'GHSL GHS-BUILT-H ANBH E2018 R2023A (JRC, CC BY 4.0)', 'guc': STRENGTH},
          open(os.path.join(TILES, 'ghsl.json'), 'w', encoding='utf8'), ensure_ascii=False)
ks = np.array(ks)
print(f"izgara {W}x{H}, duzeltilen kare {len(ks):,}; oran p10 {np.percentile(ks,10):.2f} medyan {np.median(ks):.2f} p90 {np.percentile(ks,90):.2f}")
