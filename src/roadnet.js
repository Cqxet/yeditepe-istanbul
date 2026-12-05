// Yol ağı v2: oyunun (world.js, entities.js) ve üreticinin (scripts/build-net.mjs) ortak kuralları.
// Saf hesap: THREE ya da DOM kullanmaz. Veri biçimi: YEDI_TEPE_ASAMA_3_RAPOR.md, Bölüm 2.
//
// Karo verisi (d.r) değişmez. public/tiles/net/{karo}.json yanında durur ve yalnız şunları ekler:
//   m  yol başına 7 sayı: OSM yol no, sınıf, katman (layer), ileri şerit, geri şerit, ileri/geri dönüş metni (t dizini + 1)
//   g  geometrisi değişen yollar: araya eklenen istasyonlar (x), kenar uzaklıkları (l, r; cm), kot düzeltmesi (y; cm),
//      kavşak poligonu içinde kalan parçalar (j), çizilmeyen parçalar (h), komşu kaplamayla ortak kenarlar (s), gönye uçları (a, z)
//   J  kavşak poligonları: köşeler (cm), üçgenler, düğüm, sinyal
//   jd çizilmeyecek eski kavşak diskleri
// Yol ekseni (x, z) hiç oynamaz: rampalar, tüpler ve köprü tabliyeleri eksene göre kurulu.

export const CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'road', 'living_street', 'service', 'pedestrian',
  'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'footway', 'steps'];
export const LINK0 = 11, LINK1 = 15; // CLASSES içinde _link aralığı
export const isLink = (c) => c >= LINK0 && c <= LINK1;
export const META = 7;

// Karo yol listesinin özeti: net dosyası başka bir karo üretimine aitse kullanılmaz
export function roadsHash(list) {
  let h = 2166136261;
  for (const r of list) {
    for (const v of [r.p.length, r.p[0], r.p[1], r.p[2], r.p[r.p.length - 1], Math.round(r.w * 10), r.k]) h = Math.imul(h ^ (v | 0), 16777619);
  }
  return h >>> 0;
}

// Sol-normal + gönye (world.js prepareRoads ile aynı kural). a / z: uçlardan önceki / sonraki nokta [x, z] ya da null
export function normals(P, a, z) {
  const n = P.length / 3, L = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    let px = 0, pz = 0, qx = 0, qz = 0;
    if (i > 0) { px = P[i * 3] - P[i * 3 - 3]; pz = P[i * 3 + 2] - P[i * 3 - 1]; } else if (a) { px = P[0] - a[0]; pz = P[2] - a[1]; }
    if (i < n - 1) { qx = P[i * 3 + 3] - P[i * 3]; qz = P[i * 3 + 5] - P[i * 3 + 2]; } else if (z) { qx = z[0] - P[i * 3]; qz = z[1] - P[i * 3 + 2]; }
    const pl = Math.hypot(px, pz), ql = Math.hypot(qx, qz);
    if (pl > 0.01) { px /= pl; pz /= pl; } else { px = qx / (ql || 1); pz = qz / (ql || 1); }
    if (ql > 0.01) { qx /= ql; qz /= ql; } else { qx = px; qz = pz; }
    let tx = px + qx, tz = pz + qz;
    const tl = Math.hypot(tx, tz);
    if (tl < 0.2) { tx = qx; tz = qz; } else { tx /= tl; tz /= tl; }
    const m = 1 / Math.max(0.62, tx * qx + tz * qz);
    L[i * 2] = tz * m; L[i * 2 + 1] = -tx * m;
  }
  return L;
}

// Yeni istasyonları ekle. P: Float32Array (x,y,z)…, f: parça bayrakları, x: [parça, t×1000, …] sıralı → { P, f, map }
export function insertStations(P, f, x) {
  const n = P.length / 3, NP = [], NF = [], map = new Int32Array(n);
  let q = 0;
  for (let i = 0; i < n; i++) {
    map[i] = NP.length / 3;
    NP.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
    if (i === n - 1) break;
    NF.push(f[i]);
    for (; q < x.length && x[q] === i; q += 2) {
      const t = x[q + 1] / 1000;
      for (let c = 0; c < 3; c++) NP.push(P[i * 3 + c] + (P[i * 3 + 3 + c] - P[i * 3 + c]) * t);
      NF.push(f[i]);
    }
  }
  return { P: Float32Array.from(NP), f: Uint8Array.from(NF), map };
}

// ---------- Şeritler ----------
// Yön kuralı: yol a→b; + yan sol. Sağdan trafik: ileri şeritler (a→b) çift yönlü yolda eksenin sağında (−).
// Şerit numarası sürüş yönünde soldan sağa, 0'dan başlar (OSM turn:lanes ile aynı sıra).
const SHOULDER = [0.8, 0.4, 0.3, 0.2];

// Kesitte şerit merkezleri. l, r: kenar uzaklıkları (m, ikisi de +), nF / nB: ileri / geri şerit, k: görsel sınıf
// → dir yönündeki q. şeridin merkezi, a→b yönüne göre + sol
export function laneCenter(l, r, nF, nB, k, dir, q) {
  const sh = SHOULDER[Math.min(3, k)], n = nF + nB;
  const L = l - sh, W = (l + r - 2 * sh) / Math.max(1, n); // soldan: geri şeritler (ters sırada), sonra ileri şeritler
  const at = dir > 0 ? nB + q : nB - 1 - q;
  return L - (at + 0.5) * W;
}
export function laneWidth(l, r, nF, nB, k) { return (l + r - 2 * SHOULDER[Math.min(3, k)]) / Math.max(1, nF + nB); }

// Kesit: bir istasyonda gerçekten kullanılan şerit bandı ve şerit sayısı. Çizgiler (world.js) ve trafik (entities.js) aynı sonucu kullanır.
// side: genişlemenin hangi yanda olduğu (1 sol, 2 sağ; ayrılma/katılma payı, g[ri].u), link: bağlantı yolu, pk: park şeridi payı (m)
// Yol daralırken şeritler sıkışmaz: sığmayan şerit kalkar (4→3→2). → out = [l, r, ileri, geri]
export function section(l, r, w, nF, nB, k, side, link, pk, out) {
  const ex = l + r - w;
  if (side && ex > 0) { if (side === 1) l -= ex; else if (side === 2) r -= ex; } else if (link) { l = Math.min(l, w / 2); r = Math.min(r, w / 2); }
  l -= pk; r -= pk;
  const n = nF + nB, sh = 2 * SHOULDER[Math.min(3, k)], min = Math.min(2.75, 0.85 * ((w - 2 * pk - sh) / n)), use = l + r - sh;
  if (use / n < min && n > 1) {
    const m = Math.max(1, Math.floor(use / min + 0.02));
    if (!nB) nF = Math.min(nF, m); else { const a = Math.max(1, Math.round((nF * m) / n)), b = Math.max(1, m - a); nF = Math.min(nF, a); nB = Math.min(nB, b); }
  }
  out[0] = l; out[1] = r; out[2] = nF; out[3] = nB;
  return out;
}
// Etiketli şerit sayısı genişliğe sığmıyorsa (ya da şerit 6 m'den geniş çıkıyorsa) genişlikten tahmin kullanılır
export function saneLanes(w, ow, k, nF, nB, link) {
  const lw = (w - 2 * SHOULDER[Math.min(3, k)]) / Math.max(1, nF + nB);
  return nF < 1 || lw < 2.2 || (lw > 6 && !link) ? guessLanes(w, ow) : [nF, nB];
}

// Etiket yoksa şerit sayısı (genişlikten; entities.js'in eski kuralıyla aynı sonuçları verir)
export function guessLanes(w, ow) {
  if (ow) return [Math.max(1, Math.floor((w + 0.2) / 3.4)), 0];
  const n = Math.max(1, Math.floor((w + 0.4) / 6.8));
  return [n, n];
}

// ---------- Şerit bağlantıları ----------
export const T_LEFT = 1, T_THROUGH = 2, T_RIGHT = 4, T_UTURN = 8, T_MERGE_L = 16, T_MERGE_R = 32, T_SLIGHT_L = 64, T_SLIGHT_R = 128;
const TURN = { left: T_LEFT, sharp_left: T_LEFT, slight_left: T_SLIGHT_L, through: T_THROUGH, right: T_RIGHT, sharp_right: T_RIGHT, slight_right: T_SLIGHT_R, reverse: T_UTURN, merge_to_left: T_MERGE_L, merge_to_right: T_MERGE_R };
// "left|through;right" → [maske, …] (soldan sağa); şerit sayısı tutmazsa null
export function parseTurns(s, n) {
  if (!s) return null;
  const a = s.split('|').map((q) => q.split(';').reduce((m, t) => m | (TURN[t.trim()] || 0), 0));
  return a.length === n && a.some(Boolean) ? a : null;
}

// Bir yaklaşmadan çıkan kollara şerit–şerit bağlantısı.
// inn: { n, turns } (n şerit, turns: maskeler ya da null); outs: [{ n, ang, link }] ang: dönüş açısı, + sola (rad)
// → [{ i: giriş şeridi, o: çıkış kolu, j: çıkış şeridi }]
export function connectLanes(inn, outs) {
  const N = inn.n, list = outs.map((o, i) => ({ ...o, i })).sort((a, b) => b.ang - a.ang); // soldan sağa
  if (!list.length || !N) return [];
  const res = [], add = (i, o, j) => { if (i >= 0 && i < N && j >= 0 && j < o.n && !res.some((q) => q.i === i && q.o === o.i && q.j === j)) res.push({ i, o: o.i, j }); };
  const through = list.reduce((b, o) => (Math.abs(o.ang) - (o.link ? 0 : 0.2) < Math.abs(b.ang) - (b.link ? 0 : 0.2) ? o : b), list[0]);
  if (list.length === 1) { // düz devam: azalan şerit komşuya katılır, artan şerit kenardan açılır
    const o = list[0], d = N - o.n, t = inn.turns;
    // hangi yandan azalıyor: merge_to_right ya da sol şeritte bitiş işareti varsa soldan, yoksa sağdan
    const fromLeft = d > 0 && t && t[0] & T_MERGE_R ? Math.min(d, t.filter((m) => m & T_MERGE_R).length) : 0;
    for (let i = 0; i < N; i++) add(i, o, Math.max(0, Math.min(o.n - 1, i - fromLeft)));
    if (d < 0) for (let j = N; j < o.n; j++) add(N - 1, o, j);
    return res;
  }
  if (inn.turns) {
    const dirOf = (o) => (o === through ? T_THROUGH : o.ang > 0.5 ? T_LEFT | (o.ang > 2.5 ? T_UTURN : 0) : o.ang < -0.5 ? T_RIGHT : o.ang > through.ang ? T_SLIGHT_L | T_LEFT : T_SLIGHT_R | T_RIGHT);
    for (const o of list) {
      const m = dirOf(o), L = [];
      for (let i = 0; i < N; i++) {
        const q = inn.turns[i];
        if (q & m || (o === through && (!q || q & (T_MERGE_L | T_MERGE_R)))) L.push(i);
      }
      // sağa dönüşte sağa, sola dönüşte sola yaslı eşle
      L.forEach((i, c) => add(i, o, o.ang < -0.2 ? o.n - L.length + c : c));
      if (L.length && o.ang < -0.2 && L.length > o.n) L.forEach((i) => add(i, o, 0));
    }
    if (res.length && list.every((o) => res.some((q) => q.o === o.i))) return res;
    res.length = 0; // işaretler kollarla uyuşmuyor: geometriden türet
  }
  // işaret yok: ayrılma (dar açı) ya da kavşak
  const spread = list[0].ang - list[list.length - 1].ang, total = list.reduce((a, o) => a + o.n, 0);
  if (spread < 0.9 && Math.abs(list[0].ang) < 0.9 && Math.abs(list[list.length - 1].ang) < 0.9) {
    // ayrılma: şeritler soldan sağa paylaşılır; eksik kalan şerit ayrım noktasında iki kola birden gider
    let i = 0;
    list.forEach((o, c) => {
      const left = list.slice(c + 1).reduce((a, q) => a + q.n, 0);
      if (total <= N) { for (let j = 0; j < o.n; j++) add(i + j, o, j); if (c === list.length - 1) for (let q = i + o.n; q < N; q++) add(q, o, o.n - 1); i += o.n; return; }
      const start = Math.max(0, Math.min(N - 1, c === 0 ? 0 : N - left - o.n));
      for (let j = 0; j < o.n; j++) add(Math.min(N - 1, start + j), o, j);
      i = start + o.n;
    });
    return res;
  }
  for (const o of list) {
    if (o === through) { // düz: bütün şeritler; çıkış darsa kenardakiler komşuya katılır
      const skip = list.some((q) => q.ang > 0.5) && N > o.n ? Math.min(1, N - o.n) : 0;
      for (let i = 0; i < N; i++) add(i, o, Math.max(0, Math.min(o.n - 1, i - skip)));
    } else if (o.ang > through.ang) add(0, o, 0); else add(N - 1, o, o.n - 1);
  }
  return res;
}

// Katılma: aynı düğümde aynı yola giren başka kollar varken giriş şeridi i hangi çıkış şeridine bağlanır.
// before: soldaki girişlerin toplam şeridi, N: bu giriş, M: çıkış. Sağdan katılan bağlantı sağ şeritlere açılır.
export function mergeLane(i, before, N, M) { const st = Math.max(0, Math.min(before, M - N)); return Math.max(0, Math.min(M - 1, st + i)); }

// Kavşak bağlayıcısı: giriş noktası/yönü ile çıkış noktası/yönü arası kübik Bezier; u 0…1
export function connector(a, ta, b, tb, u, out) {
  const d = Math.hypot(b[0] - a[0], b[2] - a[2]), dot = ta[0] * tb[0] + ta[1] * tb[1];
  const c = d * (dot > 0 ? 0.36 + 0.06 * (1 - dot) : 0.42 + 0.14 * -dot), v = 1 - u;
  const w0 = v * v * v, w1 = 3 * v * v * u, w2 = 3 * v * u * u, w3 = u * u * u;
  out[0] = a[0] * w0 + (a[0] + ta[0] * c) * w1 + (b[0] - tb[0] * c) * w2 + b[0] * w3;
  out[1] = a[1] + (b[1] - a[1]) * (u * u * (3 - 2 * u));
  out[2] = a[2] * w0 + (a[2] + ta[1] * c) * w1 + (b[2] - tb[1] * c) * w2 + b[2] * w3;
  return out;
}

// ---------- Tam sayı dizisi ↔ kısa metin (kavşak poligonları; kayıpsız) ----------
// Her bileşen (step aralıklı) bir öncekinden farkla yazılır. Fark z = zigzag; ilk karakter a (0–90):
// a < 60 → z = a; a < 90 → z = 60 + (a − 60)·91 + b; a = 90 → üç karakter daha (z < 753.571).
const A91 = Array.from({ length: 92 }, (_, i) => String.fromCharCode(35 + i)).filter((c) => c.charCodeAt(0) !== 92).join(''); // ters bölü JSON'da iki karakter tutar
const D91 = new Uint8Array(128); for (let i = 0; i < 91; i++) D91[A91.charCodeAt(i)] = i;
export function packInts(a, step = 1) {
  let s = '';
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - (i >= step ? a[i - step] : 0), z = d < 0 ? -d * 2 - 1 : d * 2;
    if (z < 60) s += A91[z]; else if (z < 2790) s += A91[60 + Math.floor((z - 60) / 91)] + A91[(z - 60) % 91]; else if (z < 753571) s += A91[90] + A91[Math.floor(z / 8281)] + A91[Math.floor(z / 91) % 91] + A91[z % 91]; else throw new Error('packInts: ' + d);
  }
  return s;
}
export function unpackInts(s, step = 1) {
  const o = [];
  for (let i = 0; i < s.length;) {
    let z = D91[s.charCodeAt(i++)];
    if (z === 90) { z = D91[s.charCodeAt(i)] * 8281 + D91[s.charCodeAt(i + 1)] * 91 + D91[s.charCodeAt(i + 2)]; i += 3; } else if (z >= 60) z = 60 + (z - 60) * 91 + D91[s.charCodeAt(i++)];
    const d = z & 1 ? -(z + 1) / 2 : z / 2;
    o.push(d + (o.length >= step ? o[o.length - step] : 0));
  }
  return o;
}
export const packJunc = (J) => ({ ...J, p: packInts(J.p, 3), t: packInts(J.t), b: J.b.map((r) => packInts(r)) });
export const unpackJunc = (J) => (typeof J.p === 'string' ? { ...J, p: unpackInts(J.p, 3), t: unpackInts(J.t), b: J.b.map((r) => unpackInts(r)) } : J);

// ---------- Trafik ışığı altyapısı ----------
// Sinyalli kavşağın kolları yön eksenine göre iki gruba ayrılır; durum yalnız zamandan ve kavşak numarasından hesaplanır
// (saklanan durum yok, her karo ve her araç aynı sonucu bulur).
export const SIGNAL = { green: 16, amber: 3, red: 2 }; // sn; red: iki grup arasında her yöne kırmızı
// Tek saat: trafik adımı ilerletir (entities.js), lamba gölgelendiricisi aynı değeri okur (gfx/materials.js). Oyun duraklayınca ikisi de durur.
export const signalClock = { t: 0 };
export const SIGNAL_T = (SIGNAL.green + SIGNAL.amber + SIGNAL.red) * 2;
// s: [program, eksen açısı°] (karo kaydındaki S listesi); (dx, dz): araç gidiş yönü → 0 ana eksen, 1 kesen
export const signalAxis = (s, dx, dz) => { const a = (s[1] * Math.PI) / 180; return Math.abs(dx * Math.sin(a) + dz * Math.cos(a)) >= 0.7071 ? 0 : 1; };
// ışığa uyan giriş: araç trafiğinin sürdüğü, kavşağa doğru akan kol (end: kavşağa bakan uç, 1 = b, -1 = a)
export const signalEntry = (s, end) => s.k <= 3 && s.w >= 4 && !s.hid && !s.j && (end > 0 || !s.ow);
// lambanın çevrim içindeki kayması (0…1): evre = fract(saat / SIGNAL_T + kayma); 0 = yeşilin başı
export const signalShift = (id, axis) => { const v = (((id % 97) * 1.7) / SIGNAL_T + (axis ? 0.5 : 0)) % 1; return v; };
export function signalState(id, axis, time) {
  const half = SIGNAL.green + SIGNAL.amber + SIGNAL.red, T = half * 2;
  const t = (((time + (id % 97) * 1.7) % T) + T) % T - axis * half, s = t < 0 ? t + T : t;
  return s < SIGNAL.green ? 'G' : s < SIGNAL.green + SIGNAL.amber ? 'A' : 'R';
}

// ---------- Karo yolu + net kaydı → sürülen geometri ----------
// P0, f0: karodan okunan köşeler (m) ve parça bayrakları; e: g[ri] kaydı ya da undefined
// → { P, f, hl, hr, map, jn, hid, sh, gore, a, z } (dizi alanları yoksa null)
export function applyNet(P0, f0, w, e, ox, oz) {
  let P = P0, f = f0, map = null;
  if (e && e.x) ({ P, f, map } = insertStations(P0, f0, e.x));
  const n = P.length / 3, half = w / 2, hl = new Float32Array(n).fill(half), hr = new Float32Array(n).fill(half);
  const R = { P, f, hl, hr, map, jn: null, hid: null, sh: null, gore: null, wide: null, a: null, z: null };
  if (!e) return R;
  if (e.l) for (let i = 0; i < n; i++) hl[i] = e.l[i] / 100;
  if (e.r) for (let i = 0; i < n; i++) hr[i] = e.r[i] / 100;
  if (e.y) { if (P === P0) P = R.P = P0.slice(); for (let i = 0; i < n; i++) P[i * 3 + 1] += e.y[i] / 100; }
  const un = (runs, T) => { if (!runs) return null; const a = new T(n - 1); for (let q = 0; q < runs.length; q += 3) a.fill(runs[q + 2], runs[q], runs[q + 1]); return a; };
  R.jn = un(e.j, Int32Array); R.hid = un(e.h, Uint8Array); R.sh = un(e.s, Uint8Array); R.gore = un(e.g, Uint8Array); R.wide = un(e.u, Uint8Array);
  if (e.a) R.a = [ox + e.a[0] / 100, oz + e.a[1] / 100];
  if (e.z) R.z = [ox + e.z[0] / 100, oz + e.z[1] / 100];
  return R;
}
