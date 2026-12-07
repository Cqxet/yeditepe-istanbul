// Yol ağı v2 — OSM yol etiketlerini okuma ve mevcut karo yollarına eşleme.
// Karolar (public/tiles) yeniden üretilmez: build-tiles.mjs'in attığı etiketler (layer, _link, lanes, turn:lanes…)
// aynı PBF'ten okunur ve karo segmentlerine geometriyle (aynı eksen, aynı yön) bağlanır.
import fs from 'node:fs';
import path from 'node:path';
import { readPbf } from '../osmpbf.mjs';

export const TILE = 500;
const ORIGIN = { lat: 41.0054, lon: 28.9768 }; // build-tiles.mjs ile aynı
const MX = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180), MZ = 110574;

// build-tiles.mjs ROAD tablosundaki sınıflar (görsel sınıf k)
export const CLASS_K = {
  motorway: 0, trunk: 0, primary: 1, secondary: 1, tertiary: 2, unclassified: 2, residential: 2, road: 2, living_street: 3, service: 3, pedestrian: 4,
  motorway_link: 0, trunk_link: 0, primary_link: 1, secondary_link: 1, tertiary_link: 2, footway: 5, steps: 5,
};
export const CLASSES = Object.keys(CLASS_K);
const KEEP = ['highway', 'layer', 'lanes', 'lanes:forward', 'lanes:backward', 'turn:lanes', 'turn:lanes:forward', 'turn:lanes:backward', 'oneway', 'junction', 'bridge', 'tunnel', 'covered', 'service', 'placement', 'width', 'name', 'ref', 'destination', 'area', 'footway', 'indoor'];

// PBF → { ways: [{ id, t, n: [düğüm indisi] }], X, Z, sig: Map(düğüm indisi → 1 trafik ışığı) }
export function readRoads(pbf) {
  const ways = [], need = new Set();
  readPbf(pbf, {
    node() {}, relation() {},
    way(id, t, refs) {
      if (!t.highway || CLASS_K[t.highway] === undefined || t.area === 'yes' || refs.length < 2) return;
      if (t.footway === 'sidewalk' || t.footway === 'crossing' || t.indoor === 'yes') return;
      const o = {};
      for (const k of KEEP) if (t[k] !== undefined) o[k] = t[k];
      ways.push({ id, t: o, n: refs });
      for (const r of refs) need.add(r);
    },
  });
  const idx = new Map(), X = [], Z = [], sig = new Set();
  readPbf(pbf, {
    way() {}, relation() {},
    node(id, la, lo, t) {
      if (!need.has(id)) return;
      idx.set(id, X.length);
      if (t && t.highway === 'traffic_signals') sig.add(X.length);
      X.push((lo - ORIGIN.lon) * MX); Z.push(-(la - ORIGIN.lat) * MZ);
    },
  });
  for (const w of ways) w.n = w.n.map((r) => idx.get(r)).filter((q) => q !== undefined);
  return { ways, X, Z, sig };
}

export function listTiles(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')).tiles;
}

// Karo segmentine en uygun OSM kenarını bulur. Önce birebir (≤0,15 m), sonra düzenlenmiş veri için gevşek (≤2,5 m, aynı sınıf).
export function makeMatcher(osm) {
  const C = 40, grid = new Map(), eW = [], eI = [];
  const { X, Z } = osm;
  osm.ways.forEach((w, wi) => {
    for (let i = 1; i < w.n.length; i++) {
      const a = w.n[i - 1], b = w.n[i], e = eW.length;
      eW.push(wi); eI.push(i - 1);
      for (let p = Math.floor((Math.min(X[a], X[b]) - 3) / C); p <= Math.floor((Math.max(X[a], X[b]) + 3) / C); p++)
        for (let q = Math.floor((Math.min(Z[a], Z[b]) - 3) / C); q <= Math.floor((Math.max(Z[a], Z[b]) + 3) / C); q++) {
          const k = p * 100003 + q;
          const g = grid.get(k);
          if (g) g.push(e); else grid.set(k, [e]);
        }
    }
  });
  // → { wi, i, dir: +1 karo yönü OSM yönüyle aynı, exact } ya da null
  return function match(ax, az, bx, bz, k) {
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, L = Math.hypot(bx - ax, bz - az);
    if (L < 0.05) return null;
    const ux = (bx - ax) / L, uz = (bz - az) / L;
    let best = null, bs = 1e9;
    for (const e of grid.get(Math.floor(mx / C) * 100003 + Math.floor(mz / C)) || []) {
      const w = osm.ways[eW[e]], a = w.n[eI[e]], b = w.n[eI[e] + 1];
      const dx = X[b] - X[a], dz = Z[b] - Z[a], l = Math.hypot(dx, dz);
      if (l < 0.05) continue;
      const cos = (ux * dx + uz * dz) / l;
      if (Math.abs(cos) < (L < 2 ? 0.85 : 0.97)) continue;
      const t = ((mx - X[a]) * dx + (mz - Z[a]) * dz) / (l * l);
      if (t < -0.02 || t > 1.02) continue;
      const d = Math.abs((mx - X[a]) * dz - (mz - Z[a]) * dx) / l, kk = CLASS_K[w.t.highway];
      if (d > 2.5 || (d > 0.15 && kk !== k)) continue;
      const s = d + (kk !== k ? 0.1 : 0) + (1 - Math.abs(cos)) * 2;
      if (s < bs) { bs = s; best = { wi: eW[e], i: eI[e], dir: cos > 0 ? 1 : -1, exact: d <= 0.15 }; }
    }
    return best;
  };
}
