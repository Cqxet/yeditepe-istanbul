// Araç GLB üretici: .cache/veh içindeki kaynak modelleri (Earth Online, Apache-2.0) gerçek araç ölçülerine
// oturtur, marka/modele özgü parçaları kodla ekler ve oyuna uygun sade GLB yazar -> public/models
// Kullanım: node scripts/build-vehicles.mjs
import fs from 'node:fs';
import path from 'node:path';

const SRC = '.cache/veh', OUT = 'public/models';
fs.mkdirSync(OUT, { recursive: true });

// [kaynak gövde, uzunluk, genişlik, yükseklik, dingil mesafesi, ön taşma] (metre)
const CATALOG = {
  leon: { src: 'compactHatch', name: 'Seat Leon', L: 4.368, W: 1.8, H: 1.456, wb: 2.683, fo: 0.888, kit: 'leon' },
  egea: { src: 'sedan', name: 'Fiat Egea', L: 4.532, W: 1.792, H: 1.497, wb: 2.636, fo: 0.91 },
  clio: { src: 'compactHatch', name: 'Renault Clio', L: 4.05, W: 1.798, H: 1.44, wb: 2.583, fo: 0.83 },
  corolla: { src: 'sedan', name: 'Toyota Corolla', L: 4.63, W: 1.78, H: 1.435, wb: 2.7, fo: 0.95 },
  passat: { src: 'sedanLuxe', name: 'VW Passat', L: 4.767, W: 1.832, H: 1.456, wb: 2.791, fo: 0.885 },
  bmw3: { src: 'sedanLuxe', name: 'BMW 3 Serisi', L: 4.709, W: 1.827, H: 1.435, wb: 2.851, fo: 0.8 },
  duster: { src: 'compactSuv', name: 'Dacia Duster', L: 4.341, W: 1.804, H: 1.693, wb: 2.673, fo: 0.83 },
  togg: { src: 'compactSuv', name: 'Togg T10X', L: 4.599, W: 1.886, H: 1.676, wb: 2.89, fo: 0.83 },
  octavia: { src: 'wagon', name: 'Skoda Octavia Combi', L: 4.689, W: 1.829, H: 1.468, wb: 2.686, fo: 0.9 },
  doblo: { src: 'minivan', name: 'Fiat Doblo', L: 4.403, W: 1.848, H: 1.79, wb: 2.755, fo: 0.87 },
  ranger: { src: 'pickup', name: 'Ford Ranger', L: 5.37, W: 1.918, H: 1.884, wb: 3.27, fo: 0.9 },
  transit: { src: 'deliveryVan', name: 'Ford Transit', L: 5.531, W: 2.059, H: 2.55, wb: 3.3, fo: 1.02 },
  coupe: { src: 'coupe', name: 'Spor Kupe', L: 4.5, W: 1.85, H: 1.3, wb: 2.6, fo: 0.9 },
  golf: { src: 'compactHatch', name: 'VW Golf', L: 4.284, W: 1.789, H: 1.456, wb: 2.636, fo: 0.87 },
  focus: { src: 'compactHatchSport', name: 'Ford Focus', L: 4.378, W: 1.825, H: 1.471, wb: 2.7, fo: 0.88 },
  i20: { src: 'compactHatchSport', name: 'Hyundai i20', L: 4.04, W: 1.775, H: 1.45, wb: 2.58, fo: 0.82 },
  megane: { src: 'sedanSport', name: 'Renault Megane', L: 4.632, W: 1.814, H: 1.443, wb: 2.711, fo: 0.92 },
  civic: { src: 'sedanSport', name: 'Honda Civic', L: 4.674, W: 1.802, H: 1.415, wb: 2.735, fo: 0.9 },
  mercedes: { src: 'sedanLuxe', name: 'Mercedes E Serisi', L: 4.949, W: 1.88, H: 1.468, wb: 2.961, fo: 0.84 },
  qashqai: { src: 'compactHatchCross', name: 'Nissan Qashqai', L: 4.425, W: 1.835, H: 1.625, wb: 2.665, fo: 0.9 },
  captur: { src: 'compactHatchCross', name: 'Renault Captur', L: 4.227, W: 1.797, H: 1.576, wb: 2.639, fo: 0.83 },
  tucson: { src: 'compactSuv', name: 'Hyundai Tucson', L: 4.5, W: 1.865, H: 1.65, wb: 2.68, fo: 0.9 },
  range: { src: 'fullSizeSuv', name: 'Range Rover', L: 5.052, W: 1.99, H: 1.87, wb: 2.997, fo: 0.85 },
  vito: { src: 'minivan', name: 'Mercedes Vito', L: 5.14, W: 1.928, H: 1.91, wb: 3.2, fo: 0.9 },
  super: { src: 'exoticCoupe', name: 'Süper Spor', L: 4.57, W: 1.96, H: 1.2, wb: 2.65, fo: 1.05 },
  polis: { src: 'patrolSedan', name: 'Polis (Sedan)', L: 4.67, W: 1.82, H: 1.62, wb: 2.75, fo: 0.92, kit: 'polis' },
  polissuv: { src: 'patrolSuv', name: 'Polis (SUV)', kit: 'polis' },
  ambulans: { src: 'deliveryVan', name: 'Ambulans', L: 5.981, W: 2.059, H: 2.62, wb: 3.75, fo: 1.02, kit: 'ambulans' },
  bus: { src: 'cityBus', name: 'İETT Otobüsü' },
  truck: { src: 'boxTruck', name: 'Kamyonet' },
};

// ---------- GLB oku ----------
function readGlb(file) {
  const b = fs.readFileSync(file), jl = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + jl)), bin = b.subarray(20 + jl + 8);
  const CT = { 5120: [1, 'readInt8'], 5121: [1, 'readUInt8'], 5122: [2, 'readInt16LE'], 5123: [2, 'readUInt16LE'], 5125: [4, 'readUInt32LE'], 5126: [4, 'readFloatLE'] };
  const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const acc = (i) => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], [sz, fn] = CT[a.componentType], n = NC[a.type], st = v.byteStride || sz * n, off = (v.byteOffset || 0) + (a.byteOffset || 0);
    const out = new Float64Array(a.count * n);
    const nrm = a.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType] : 1;
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = bin[fn](off + k * st + c * sz) / nrm;
    return out;
  };
  const mul = (A, B) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += A[k * 4 + r] * B[c * 4 + k]; return o; };
  const local = (n) => {
    if (n.matrix) return n.matrix;
    const [x, y, z, w] = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1], t = n.translation || [0, 0, 0];
    return [(1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0, 2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0, 2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0, t[0], t[1], t[2], 1];
  };
  const parts = [], pivots = {};
  const walk = (i, M, chain) => {
    const n = j.nodes[i], W = mul(M, local(n)), ch = [...chain, n.name || ''];
    if (/^(Wheel|Door)_(FL|FR|RL|RR)$/.test(n.name || '')) pivots[n.name] = [W[12], W[13], W[14]];
    if (n.mesh != null) for (const p of j.meshes[n.mesh].primitives) {
      const P = acc(p.attributes.POSITION), N = p.attributes.NORMAL != null ? acc(p.attributes.NORMAL) : new Float64Array(P.length), I = p.indices != null ? acc(p.indices) : Float64Array.from({ length: P.length / 3 }, (_, q) => q);
      const pos = new Float64Array(P.length), nor = new Float64Array(P.length);
      for (let k = 0; k < P.length; k += 3) {
        for (let r = 0; r < 3; r++) { pos[k + r] = W[r] * P[k] + W[4 + r] * P[k + 1] + W[8 + r] * P[k + 2] + W[12 + r]; nor[k + r] = W[r] * N[k] + W[4 + r] * N[k + 1] + W[8 + r] * N[k + 2]; }
      }
      const m = j.materials[p.material] || {};
      parts.push({ chain: ch, mat: m.name || '', color: (m.pbrMetallicRoughness?.baseColorFactor || [0.5, 0.5, 0.5]).slice(0, 3), pos, nor, idx: Array.from(I) });
    }
    for (const c of n.children || []) walk(c, W, ch);
  };
  const I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const r of j.scenes[j.scene || 0].nodes) walk(r, I4, []);
  return { parts, pivots };
}

// ---------- Sınıflandırma ----------
function classOf(mat) {
  if (/Paint|LiveryBody/.test(mat)) return mat === LIVERY2 ? 'detail' : 'paint';
  if (/HeadlampLens/.test(mat)) return null; // saydam dış mercek: gövde camı gibi görünmesin
  if (/Glass/.test(mat)) return 'glass';
  if (/Headlamp|DRL/.test(mat)) return 'head';
  if (/Taillamp/.test(mat)) return 'tail';
  return 'detail';
}
// iki renkli polis gövdesinde ikinci renk (lacivert)
let LIVERY2 = '';
const DARK = { VehicleLiveryWhite: [0.02, 0.07, 0.34], VehicleLiveryBodyWhite: [0.02, 0.07, 0.34], VehicleEmergencyRed: [0.95, 0.03, 0.03], VehicleEmergencyBlue: [0.03, 0.12, 1], VehicleVoid: [0.006, 0.006, 0.007], VehicleTyre: [0.012, 0.012, 0.013], VehicleMirror: [0.35, 0.38, 0.42], VehiclePlate: [0.85, 0.85, 0.85], VehicleLampReflector: [0.55, 0.56, 0.58], VehicleIndicator: [0.75, 0.25, 0.02] };

function groupOf(p) {
  for (const c of p.chain) { const m = /^(Wheel|Door)_(FL|FR|RL|RR)$/.exec(c); if (m) return c; }
  return 'Body';
}

// ---------- Gerçek ölçülere oturtma ----------
function makeWarp(model, spec) {
  const { parts, pivots } = model;
  let z0 = 1e9, z1 = -1e9, hw = 0, H = 0;
  for (const p of parts) { const g = groupOf(p); const isMirror = p.chain.some((c) => /Mirror|Handle/.test(c)); for (let k = 0; k < p.pos.length; k += 3) { if (g === 'Body') { z0 = Math.min(z0, p.pos[k + 2]); z1 = Math.max(z1, p.pos[k + 2]); H = Math.max(H, p.pos[k + 1]); } if (!isMirror && /VehiclePaint|LiveryBody/.test(p.mat)) hw = Math.max(hw, Math.abs(p.pos[k])); } }
  const fa = pivots.Wheel_FL[2], ra = pivots.Wheel_RL[2], R = pivots.Wheel_FL[1];
  if (!spec.L) { const c = (z0 + z1) / 2; return { fx: (x) => x, fy: (y) => y, fz: (z) => z - c, dims: { L: z1 - z0, W: hw * 2, H, R } }; }
  const tz1 = spec.L / 2, tfa = tz1 - spec.fo, tra = tfa - spec.wb, tz0 = -spec.L / 2, A = 0.44;
  const src = [z0, ra - A, ra + A, fa - A, fa + A, z1], dst = [tz0, tra - A, tra + A, tfa - A, tfa + A, tz1];
  const fz = (z) => {
    for (let i = 0; i < 5; i++) if (z <= src[i + 1] || i === 4) { const f = (z - src[i]) / (src[i + 1] - src[i]); return dst[i] + f * (dst[i + 1] - dst[i]); }
  };
  const sx = spec.W / (2 * hw), yb = Math.min(0.72, H * 0.45), sy = (spec.H - yb) / (H - yb);
  return { fx: (x) => x * sx, fy: (y) => (y <= yb ? y : yb + (y - yb) * sy), fz, dims: { L: spec.L, W: spec.W, H: spec.H, R } };
}

function warpModel(model, spec) {
  const w = makeWarp(model, spec);
  const pv = {};
  for (const [k, p] of Object.entries(model.pivots)) pv[k] = [w.fx(p[0]), p[1] <= 0.5 ? p[1] : w.fy(p[1]), w.fz(p[2])];
  for (const p of model.parts) {
    const g = groupOf(p);
    if (g.startsWith('Wheel')) { // tekerlek katı cisim: yalnız taşınır
      const a = model.pivots[g], b = pv[g];
      for (let k = 0; k < p.pos.length; k += 3) { p.pos[k] += b[0] - a[0]; p.pos[k + 1] += b[1] - a[1]; p.pos[k + 2] += b[2] - a[2]; }
      continue;
    }
    for (let k = 0; k < p.pos.length; k += 3) { p.pos[k] = w.fx(p.pos[k]); p.pos[k + 1] = w.fy(p.pos[k + 1]); p.pos[k + 2] = w.fz(p.pos[k + 2]); }
  }
  return { parts: model.parts, pivots: pv, dims: w.dims };
}

// ---------- Gövdeye izdüşüm (önden/arkadan ışın) ----------
function projector(model, sign) {
  const tris = [];
  for (const p of model.parts) {
    if (groupOf(p) !== 'Body' && !groupOf(p).startsWith('Door')) continue;
    for (let i = 0; i < p.idx.length; i += 3) tris.push([p.pos, p.idx[i] * 3, p.idx[i + 1] * 3, p.idx[i + 2] * 3]);
  }
  return (x, y) => {
    let best = null;
    for (const [P, a, b, c] of tris) {
      const ax = P[a], ay = P[a + 1], bx = P[b], by = P[b + 1], cx = P[c], cy = P[c + 1];
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
      if (u < -0.001 || v < -0.001 || u + v > 1.001) continue;
      const z = u * P[a + 2] + v * P[b + 2] + (1 - u - v) * P[c + 2];
      if (best === null || z * sign > best * sign) best = z;
    }
    return best;
  };
}
// Yüzeye yapışan şerit: pts [[x,y]...], kalınlık w
function ribbon(parts, proj, sign, pts, w, mat, color, off = 0.006) {
  const pos = [], nor = [], idx = [];
  const dens = [];
  for (let i = 1; i < pts.length; i++) { const n = Math.max(1, Math.ceil(Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) / 0.05)); for (let k = i === 1 ? 0 : 1; k <= n; k++) dens.push([pts[i - 1][0] + ((pts[i][0] - pts[i - 1][0]) * k) / n, pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * k) / n]); }
  for (let i = 0; i < dens.length; i++) {
    const a = dens[Math.max(0, i - 1)], b = dens[Math.min(dens.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
    for (const s of [1, -1]) { const x = dens[i][0] + nx * w * 0.5 * s, y = dens[i][1] + ny * w * 0.5 * s; const z = proj(x, y); pos.push(x, y, (z ?? NaN) + off * sign); nor.push(0, 0, sign); }
    if (i) { const k = (i - 1) * 2; idx.push(k, k + 1, k + 3, k, k + 3, k + 2, k, k + 3, k + 1, k, k + 2, k + 3); }
  }
  const ok = idx.filter((_, q) => { const t = Math.floor(q / 3) * 3; return [0, 1, 2].every((r) => Number.isFinite(pos[idx[t + r] * 3 + 2])); });
  for (let q = 2; q < pos.length; q += 3) if (!Number.isFinite(pos[q])) pos[q] = 0;
  if (ok.length) parts.push({ chain: ['Kit'], mat, color, pos: Float64Array.from(pos), nor: Float64Array.from(nor), idx: ok });
}
function polygon(parts, proj, sign, ring, mat, color, off) {
  // dışbükey çokgeni ızgara ile yüzeye giydir
  const pos = [], nor = [], idx = [], N = 8, cx = ring.reduce((a, p) => a + p[0], 0) / ring.length, cy = ring.reduce((a, p) => a + p[1], 0) / ring.length;
  const put = (x, y) => { const z = proj(x, y); pos.push(x, y, (z ?? NaN) + off * sign); nor.push(0, 0, sign); return pos.length / 3 - 1; };
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], g = [];
    for (let u = 0; u <= N; u++) { g.push([]); for (let v = 0; v <= N; v++) { const ex = a[0] + ((b[0] - a[0]) * v) / N, ey = a[1] + ((b[1] - a[1]) * v) / N; g[u].push(put(cx + ((ex - cx) * u) / N, cy + ((ey - cy) * u) / N)); } }
    for (let u = 0; u < N; u++) for (let v = 0; v < N; v++) { const q = [g[u][v], g[u + 1][v], g[u + 1][v + 1], g[u][v + 1]]; for (const t of [[0, 1, 2], [0, 2, 3], [0, 2, 1], [0, 3, 2]]) idx.push(q[t[0]], q[t[1]], q[t[2]]); }
  }
  const ok = [];
  for (let t = 0; t < idx.length; t += 3) if ([0, 1, 2].every((r) => Number.isFinite(pos[idx[t + r] * 3 + 2]))) ok.push(idx[t], idx[t + 1], idx[t + 2]);
  for (let q = 2; q < pos.length; q += 3) if (!Number.isFinite(pos[q])) pos[q] = 0;
  if (ok.length) parts.push({ chain: ['Kit'], mat, color, pos: Float64Array.from(pos), nor: Float64Array.from(nor), idx: ok });
}

const GLYPH = {
  P: [[[0, 0], [0, 1], [0.6, 1], [0.78, 0.85], [0.78, 0.65], [0.6, 0.5], [0, 0.5]]], I: [[[0.4, 0], [0.4, 1]]], M: [[[0, 0], [0, 1], [0.4, 0.4], [0.8, 1], [0.8, 0]]], B: [[[0, 0], [0, 1], [0.55, 1], [0.7, 0.85], [0.7, 0.65], [0.55, 0.5], [0, 0.5], [0.6, 0.5], [0.78, 0.35], [0.78, 0.15], [0.6, 0], [0, 0]]], U: [[[0, 1], [0, 0.2], [0.2, 0], [0.6, 0], [0.8, 0.2], [0.8, 1]]], // 0..1 kutuda çizgiler
  L: [[[0, 1], [0, 0], [0.7, 0]]], E: [[[0.75, 1], [0, 1], [0, 0], [0.75, 0]], [[0, 0.5], [0.6, 0.5]]], O: [[[0, 0.2], [0, 0.8], [0.2, 1], [0.6, 1], [0.8, 0.8], [0.8, 0.2], [0.6, 0], [0.2, 0], [0, 0.2]]], N: [[[0, 0], [0, 1], [0.75, 0], [0.75, 1]]], S: [[[0.8, 0.85], [0.6, 1], [0.15, 1], [0, 0.8], [0.1, 0.6], [0.7, 0.42], [0.8, 0.2], [0.65, 0], [0.15, 0], [0, 0.15]]], T: [[[0, 1], [0.8, 1]], [[0.4, 1], [0.4, 0]]], A: [[[0, 0], [0.4, 1], [0.8, 0]], [[0.15, 0.36], [0.65, 0.36]]],
};
function text(parts, proj, sign, str, x, y, h, mat, color, off = 0.012) {
  // arkadan/önden okunur: x ekseni bakışa göre aynalanır
  const dir = sign > 0 ? 1 : -1;
  let cx = 0;
  const W = str.length * h * 0.98;
  for (const ch of str) { for (const st of GLYPH[ch] || []) ribbon(parts, proj, sign, st.map(([u, v]) => [x + dir * (cx + u * h * 0.8 - W / 2), y + (v - 0.5) * h]), h * 0.17, mat, color, off); cx += h * 0.98; }
}

// Seat Leon (2020): kıyıdan kıyıya arka LED şerit, üçgen LED imza, altıgen ızgara, LEON yazısı
function leonKit(m, lite) {
  m.parts = m.parts.filter((p) => !(p.chain.includes('Grille_Front_Assembly') && /Chrome|Alloy/.test(p.mat)));
  const F = projector(m, 1), B = projector(m, -1), P = m.parts, chrome = [0.62, 0.64, 0.67], red = [0.7, 0.015, 0.01], white = [0.9, 0.93, 1];
  const hw = m.dims.W / 2;
  // arka: boydan boya kırmızı LED
  for (const [y, w] of [[0.945, 0.034]]) ribbon(P, B, -1, [[-hw * 0.82, y], [-hw * 0.4, y + 0.006], [hw * 0.4, y + 0.006], [hw * 0.82, y]], w, 'VehicleTaillamp', red, 0.014);
  ribbon(P, B, -1, [[-hw * 0.8, 0.908], [hw * 0.8, 0.908]], 0.026, 'VehicleTrimBlack', [0.008, 0.008, 0.008], 0.01);
  if (!lite) text(P, B, -1, 'LEON', 0, 0.815, 0.072, 'VehicleChrome', chrome);
  // ön: altıgen ızgara + çerçeve
  const hex = [[-0.46, 0.655], [-0.4, 0.725], [0.4, 0.725], [0.46, 0.655], [0.34, 0.5], [-0.34, 0.5]];
  polygon(P, F, 1, hex, 'VehicleVoid', [0.008, 0.008, 0.009], 0.024);
  ribbon(P, F, 1, [...hex, hex[0]], 0.016, 'VehicleChrome', chrome, 0.03);
  if (!lite) for (let i = 1; i < 5; i++) { const y = 0.5 + i * 0.044, hw2 = 0.33 + (y - 0.5) * 0.62; ribbon(P, F, 1, [[-Math.min(0.44, hw2), y], [Math.min(0.44, hw2), y]], 0.007, 'VehicleTrimGloss', [0.05, 0.05, 0.055], 0.029); }
  text(P, F, 1, 'S', 0.012, 0.625, 0.1, 'VehicleChrome', [0.8, 0.82, 0.85], 0.036);
  // üçgen gündüz farı imzası
  for (const s of [-1, 1]) ribbon(P, F, 1, [[s * hw * 0.9, 0.742], [s * hw * 0.62, 0.712], [s * hw * 0.56, 0.664], [s * hw * 0.7, 0.682]], 0.016, 'VehicleDRL', white, 0.016);
  // ön hava girişi bıçakları
  for (const s of [-1, 1]) ribbon(P, F, 1, [[s * 0.5, 0.34], [s * 0.74, 0.4]], 0.02, 'VehicleTrimGloss', [0.02, 0.02, 0.022], 0.014);
}

function boxPart(P, x0, x1, y0, y1, z0, z1, mat, color) {
  const F = [[[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], 1, 0, 0], [[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0], -1, 0, 0], [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], 0, 1, 0], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 0, 0, 1], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], 0, 0, -1]];
  const pos = [], nor = [], idx = [];
  for (const f of F) { const b = pos.length / 3; for (let i = 0; i < 4; i++) { pos.push(...f[i]); nor.push(f[4], f[5], f[6]); } idx.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  P.push({ chain: ['Kit'], mat, color, pos: Float64Array.from(pos), nor: Float64Array.from(nor), idx });
}
function polisKit(m) {
  const B = projector(m, -1), F = projector(m, 1);
  text(m.parts, B, -1, 'POLIS', 0, m.dims.H * 0.52, 0.11, 'VehicleDecal', [0.02, 0.07, 0.34]);
  text(m.parts, F, 1, 'POLIS', 0, m.dims.H * 0.5, 0.08, 'VehicleDecal', [0.02, 0.07, 0.34]);
}
function ambulansKit(m, lite) {
  const P = m.parts, hw = m.dims.W / 2, L = m.dims.L, H = m.dims.H, red = [0.8, 0.02, 0.03];
  for (const s of [-1, 1]) boxPart(P, s > 0 ? hw - 0.02 : -hw - 0.012, s > 0 ? hw + 0.012 : -hw + 0.02, 0.98, 1.2, -L * 0.46, L * 0.12, 'VehicleDecal', red);
  boxPart(P, -hw * 0.7, hw * 0.7, H - 0.02, H + 0.13, L * 0.2, L * 0.2 + 0.28, 'VehicleEmergencyBlue', [0.03, 0.12, 1]);
  boxPart(P, -hw * 0.6, hw * 0.6, H - 0.02, H + 0.1, -L * 0.46, -L * 0.46 + 0.2, 'VehicleEmergencyBlue', [0.03, 0.12, 1]);
  if (!lite) text(P, projector(m, -1), -1, 'AMBULANS', 0, 1.75, 0.14, 'VehicleDecal', red);
}

// ---------- Birleştir + yaz ----------
function collect(model, split) {
  const G = {}; // group -> class -> {pos,nor,col,idx}
  for (const p of model.parts) {
    if (p.chain.some((c) => /^Badge|EmblemAndTrim/.test(c))) continue;
    const cls = classOf(p.mat);
    if (!cls) continue;
    let g = groupOf(p);
    if (!split) g = 'Body';
    const o = ((G[g] ||= {})[cls] ||= { pos: [], nor: [], col: [], idx: [], map: new Map() });
    const c = DARK[p.mat] || p.color, pv = split && g !== 'Body' ? model.pivots[g] : [0, 0, 0];
    const base = o.pos.length / 3;
    const lit = cls === 'head' ? [1, 1, 1] : cls === 'tail' ? [1, 1, 1] : c;
    for (let k = 0; k < p.pos.length; k += 3) {
      o.pos.push(p.pos[k] - pv[0], p.pos[k + 1] - pv[1], p.pos[k + 2] - pv[2]);
      const l = Math.hypot(p.nor[k], p.nor[k + 1], p.nor[k + 2]) || 1;
      o.nor.push(p.nor[k] / l, p.nor[k + 1] / l, p.nor[k + 2] / l);
      o.col.push(...lit);
    }
    for (const i of p.idx) o.idx.push(base + i);
  }
  return G;
}
// aynı köşeleri kaynat (boyut için)
function weld(o) {
  const map = new Map(), pos = [], nor = [], col = [], re = [];
  for (let i = 0; i < o.pos.length / 3; i++) {
    const k = [0, 1, 2].map((r) => Math.round(o.pos[i * 3 + r] * 4000)).join() + '|' + [0, 1, 2].map((r) => Math.round(o.nor[i * 3 + r] * 60)).join() + '|' + [0, 1, 2].map((r) => Math.round(o.col[i * 3 + r] * 255)).join();
    let j = map.get(k);
    if (j === undefined) { j = pos.length / 3; map.set(k, j); for (let r = 0; r < 3; r++) { pos.push(o.pos[i * 3 + r]); nor.push(o.nor[i * 3 + r]); col.push(o.col[i * 3 + r]); } }
    re.push(j);
  }
  const idx = [];
  for (let t = 0; t < o.idx.length; t += 3) { const [a, b, c] = [re[o.idx[t]], re[o.idx[t + 1]], re[o.idx[t + 2]]]; if (a !== b && b !== c && a !== c) idx.push(a, b, c); }
  return { pos, nor, col, idx };
}
function writeGlb(file, G, pivots, extras) {
  const views = [], accs = [], meshes = [], nodes = [], chunks = [];
  let off = 0;
  const push = (buf, target) => { const pad = (4 - (buf.length % 4)) % 4; const b = pad ? Buffer.concat([buf, Buffer.alloc(pad)]) : buf; views.push({ buffer: 0, byteOffset: off, byteLength: buf.length, target, ...(target === 34962 ? {} : {}) }); chunks.push(b); off += b.length; return views.length - 1; };
  const MATS = ['paint', 'detail', 'glass', 'head', 'tail'];
  let tris = 0;
  const groupNodes = [];
  for (const [g, cl] of Object.entries(G)) {
    const prims = [];
    for (const [c, raw] of Object.entries(cl)) {
      const o = weld(raw), n = o.pos.length / 3;
      if (!o.idx.length) continue;
      tris += o.idx.length / 3;
      const pb = Buffer.alloc(n * 12), nb = Buffer.alloc(n * 4), cb = Buffer.alloc(n * 4);
      const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
      for (let i = 0; i < n; i++) for (let r = 0; r < 3; r++) { const v = Math.fround(o.pos[i * 3 + r]); pb.writeFloatLE(v, i * 12 + r * 4); mn[r] = Math.min(mn[r], v); mx[r] = Math.max(mx[r], v); nb.writeInt8(Math.max(-127, Math.min(127, Math.round(o.nor[i * 3 + r] * 127))), i * 4 + r); cb[i * 4 + r] = Math.max(0, Math.min(255, Math.round(Math.max(0, o.col[i * 3 + r]) * 255))); }
      for (let i = 0; i < n; i++) cb[i * 4 + 3] = 255;
      const pv = push(pb, 34962), nv = push(nb, 34962); views[nv].byteStride = 4;
      const ib = Buffer.alloc(o.idx.length * (n > 65535 ? 4 : 2)); o.idx.forEach((v, i) => (n > 65535 ? ib.writeUInt32LE(v, i * 4) : ib.writeUInt16LE(v, i * 2)));
      const iv = push(ib, 34963);
      const attr = { POSITION: accs.push({ bufferView: pv, componentType: 5126, count: n, type: 'VEC3', min: mn, max: mx }) - 1, NORMAL: accs.push({ bufferView: nv, componentType: 5120, normalized: true, count: n, type: 'VEC3' }) - 1 };
      if (c === 'detail') { const cv = push(cb, 34962); views[cv].byteStride = 4; attr.COLOR_0 = accs.push({ bufferView: cv, componentType: 5121, normalized: true, count: n, type: 'VEC4' }) - 1; }
      prims.push({ attributes: attr, indices: accs.push({ bufferView: iv, componentType: n > 65535 ? 5125 : 5123, count: o.idx.length, type: 'SCALAR' }) - 1, material: MATS.indexOf(c), c });
    }
    const kids = prims.map((p) => { const c = p.c; delete p.c; meshes.push({ name: `${g}_${c}`, primitives: [p] }); nodes.push({ name: `${g}_${c}`, mesh: meshes.length - 1 }); return nodes.length - 1; });
    nodes.push({ name: g, children: kids, ...(g !== 'Body' && pivots[g] ? { translation: pivots[g] } : {}) });
    groupNodes.push(nodes.length - 1);
  }
  const bin = Buffer.concat(chunks);
  const json = { asset: { version: '2.0', generator: 'yedi-tepe build-vehicles', extras }, extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'], scene: 0, scenes: [{ nodes: groupNodes }], nodes, meshes, accessors: accs, bufferViews: views, buffers: [{ byteLength: bin.length }], materials: MATS.map((name) => ({ name, pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], roughnessFactor: 0.4, metallicFactor: 0.2 } })) };
  let js = Buffer.from(JSON.stringify(json)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const hd = Buffer.alloc(20); hd.write('glTF', 0); hd.writeUInt32LE(2, 4); hd.writeUInt32LE(12 + 8 + js.length + 8 + bin.length, 8); hd.writeUInt32LE(js.length, 12); hd.writeUInt32LE(0x4e4f534a, 16);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  fs.writeFileSync(file, Buffer.concat([hd, js, bh, bin]));
  return [tris, fs.statSync(file).size];
}

const index = {};
for (const [id, spec] of Object.entries(CATALOG)) {
  const line = [id];
  let dims, pivots;
  for (const [lod, split] of [['lod1', true], ['lod2', false]]) {
    const file = path.join(SRC, `${spec.src}-${lod}.glb`);
    if (!fs.existsSync(file)) { console.log('YOK', file); continue; }
    LIVERY2 = spec.src === 'patrolSuv' ? 'VehicleLiveryBodyWhite' : '';
    const m = warpModel(readGlb(file), spec);
    if (spec.kit === 'leon') leonKit(m, lod === 'lod2');
    if (spec.kit === 'polis') polisKit(m);
    if (spec.kit === 'ambulans') ambulansKit(m, lod === 'lod2');
    const G = collect(m, split);
    const [t, b] = writeGlb(path.join(OUT, `${id}${split ? '' : '-lod'}.glb`), G, m.pivots, { source: `Earth Online ${spec.src}-${lod}.glb, Apache-2.0, (c) 2026 Duola; ölçüleri ve parçaları değiştirildi` });
    line.push(`${lod}: ${t} üçgen ${(b / 1024) | 0} KB`);
    if (split) { dims = m.dims; pivots = m.pivots; }
  }
  if (!dims) continue;
  const r3 = (v) => Math.round(v * 1000) / 1000;
  index[id] = { name: spec.name, L: r3(dims.L), W: r3(dims.W), H: r3(dims.H), R: r3(dims.R), wz: [r3(pivots.Wheel_FL[2]), r3(pivots.Wheel_RL[2])], wx: r3(Math.abs(pivots.Wheel_FL[0])), doors: Object.keys(pivots).filter((k) => k.startsWith('Door')) };
  console.log(line.join(' | '));
}
for (const b of ['fishingBoat-a', 'motorYacht-a', 'sailYacht-a', 'sailYacht-b']) if (fs.existsSync(path.join(SRC, `${b}-lod2.glb`))) fs.copyFileSync(path.join(SRC, `${b}-lod2.glb`), path.join(OUT, `${b}.glb`));
for (const f of ['LICENSE-earthonline.txt', 'NOTICE-earthonline.txt']) if (fs.existsSync(path.join(SRC, f))) fs.copyFileSync(path.join(SRC, f), path.join(OUT, f));
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index, null, 1));
