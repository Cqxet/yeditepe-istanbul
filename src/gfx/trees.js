import * as THREE from 'three';
import { G } from './materials.js';

// Gerçek yaprak kartlı ağaçlar. Yaprak dokuları: ez-tree (MIT), çınar kartları Earth Online arbor-cards (CC0),
// kabuk ambientCG Bark001 (CC0). Gövde/dal/kart geometrisi burada yordamsal üretilir.

const A = 2048;
const CELL = {
  aspen: [0, 0, 768, 768], pine: [768, 0, 768, 768], oak: [0, 768, 768, 768], ash: [768, 768, 768, 768], bark: [0, 1536, 2048, 512], grass: [1536, 0, 512, 512],
};
const uvRect = ([x, y, w, h]) => [(x + 2) / A, 1 - (y + h - 2) / A, (w - 4) / A, (h - 4) / A];

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

class Geo {
  constructor() { this.p = []; this.n = []; this.u = []; this.w = []; this.i = []; }
  v(p, n, u, w) { this.p.push(...p); this.n.push(...n); this.u.push(...u); this.w.push(w); return this.p.length / 3 - 1; }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('aSway', new THREE.Float32BufferAttribute(this.w, 1));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

function limb(G2, a, b, r0, r1, seg, rings) {
  const d = new THREE.Vector3().subVectors(b, a), L = d.length();
  d.normalize();
  const x = new THREE.Vector3(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize(), z = new THREE.Vector3().crossVectors(d, x);
  const base = G2.p.length / 3;
  for (let j = 0; j <= rings; j++) {
    const t = j / rings, r = r0 + (r1 - r0) * t;
    for (let i = 0; i <= seg; i++) {
      const an = (i / seg) * Math.PI * 2, c = Math.cos(an), s = Math.sin(an);
      const n = [x.x * c + z.x * s, x.y * c + z.y * s, x.z * c + z.z * s];
      G2.v([a.x + d.x * L * t + n[0] * r, a.y + d.y * L * t + n[1] * r, a.z + d.z * L * t + n[2] * r], n, [(i / seg) * Math.max(0.25, r0 * 2.2), (t * L) * 0.32], (a.y + (b.y - a.y) * t) * 0.02);
      if (j && i) { const k = base + j * (seg + 1) + i; G2.i.push(k - seg - 2, k - seg - 1, k, k - seg - 2, k, k - 1); }
    }
  }
}

// Yaprak kartı: taban noktası, yön, boy
function card(G2, o, dir, up, len, wid, rect, center, flip) {
  const s = new THREE.Vector3().crossVectors(dir, up).normalize(), [u0, v0, uw, vh] = rect;
  const P = (a, b) => [o.x + s.x * a + dir.x * b, o.y + s.y * a + dir.y * b, o.z + s.z * a + dir.z * b];
  const k = G2.p.length / 3;
  for (const [a, b, u, v] of [[-wid / 2, 0, 0, 0], [wid / 2, 0, 1, 0], [wid / 2, len, 1, 1], [-wid / 2, len, 0, 1]]) {
    const p = P(a, b);
    const n = new THREE.Vector3(p[0] - center.x, (p[1] - center.y) * 0.9 + 0.5, p[2] - center.z).normalize();
    G2.v(p, [n.x, n.y, n.z], [u0 + (flip ? 1 - u : u) * uw, v0 + v * vh], 0.08 + b * 0.10);
  }
  G2.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
}

function tree(kind, seed, lod) {
  const r = rng(seed), bark = new Geo(), leaf = new Geo();
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  if (kind === 'pine') { // fıstık çamı: uzun gövde, şemsiye taç
    const top = V((r() - 0.5) * 0.5, 6.4, (r() - 0.5) * 0.5);
    limb(bark, V(0, -0.3, 0), top, 0.26, 0.15, lod ? 5 : 8, lod ? 1 : 3);
    const nb = lod ? 5 : 9, c = V(0, 6.6, 0);
    for (let i = 0; i < nb; i++) {
      const an = (i / nb) * 6.283 + r(), l = 1.5 + r() * 1.5, st = V(0, 4.9 + r() * 1.3, 0).lerp(top, 0.2), e = V(st.x + Math.cos(an) * l, st.y + 0.9 + r() * 0.5, st.z + Math.sin(an) * l);
      limb(bark, st, e, 0.07, 0.03, 4, 1);
    }
    const rect = uvRect(CELL.pine), n = lod ? 46 : 150;
    for (let i = 0; i < n; i++) {
      const an = r() * 6.283, rad = Math.sqrt(r()) * 2.9, y = 6.3 + (1 - (rad / 2.9) ** 2) * 1.15 + (r() - 0.6) * 0.6;
      const o = V(Math.cos(an) * rad * 0.86, y - 0.4, Math.sin(an) * rad * 0.86), d = V(Math.cos(an) * 0.75 + (r() - 0.5), 0.55 + r() * 0.5, Math.sin(an) * 0.75 + (r() - 0.5)).normalize();
      card(leaf, o, d, V(r() - 0.5, 1, r() - 0.5), (lod ? 1.7 : 1.05) * (0.8 + r() * 0.5), lod ? 1.7 : 1.05, rect, c, r() > 0.5);
    }
  } else if (kind === 'cypress') {
    limb(bark, V(0, -0.3, 0), V(0, 7.6, 0), 0.16, 0.03, 5, 1);
    const rect = uvRect(CELL.pine), n = lod ? 60 : 190;
    for (let i = 0; i < n; i++) {
      const t = i / n, y = 0.5 + t * 8.2, rad = 0.82 * Math.pow(Math.sin(Math.PI * Math.min(0.96, t * 0.86 + 0.12)), 0.8) + 0.05, an = i * 2.39996;
      const o = V(Math.cos(an) * rad * 0.45, y - 0.35, Math.sin(an) * rad * 0.45), d = V(Math.cos(an) * 0.42, 1.0, Math.sin(an) * 0.42).normalize();
      card(leaf, o, d, V(-Math.sin(an) + (r() - 0.5) * 0.6, 0.1, Math.cos(an) + (r() - 0.5) * 0.6), (lod ? 1.5 : 1.0) * (0.8 + 0.4 * r()), lod ? 1.1 : 0.72, rect, V(0, y, 0), r() > 0.5);
    }
  } else { // plane (çınar) / oak / ash
    const H = 5.0, c = V(0, H + 0.2, 0), rt = kind === 'plane' ? null : uvRect(CELL[kind]);
    const top = V((r() - 0.5) * 0.4, 3.0, (r() - 0.5) * 0.4);
    limb(bark, V(0, -0.35, 0), top, 0.30, 0.2, lod ? 5 : 9, lod ? 1 : 3);
    const nb = lod ? 4 : 8, ends = [];
    for (let i = 0; i < nb; i++) {
      const an = (i / nb) * 6.283 + r() * 0.6, l = 1.4 + r() * 0.9, e = V(top.x + Math.cos(an) * l, top.y + 1.2 + r() * 1.5, top.z + Math.sin(an) * l);
      limb(bark, top, e, 0.12, 0.05, lod ? 3 : 5, 1);
      ends.push(e);
      if (!lod) for (let k = 0; k < 2; k++) { const e2 = V(e.x + (r() - 0.5) * 1.6, e.y + 0.3 + r() * 1.1, e.z + (r() - 0.5) * 1.6); limb(bark, e, e2, 0.05, 0.02, 3, 1); ends.push(e2); }
    }
    const n = lod ? 90 : 330;
    for (let i = 0; i < n; i++) {
      // taç kabuğuna yakın, dal uçları çevresinde kümelenmiş kartlar
      const b = ends[Math.floor(r() * ends.length)], an = r() * 6.283, v = Math.acos(1 - 1.7 * r()), k = 0.55 + 0.45 * Math.cbrt(r());
      const sh = V(Math.sin(v) * Math.cos(an) * 2.45 * k, H + 0.1 + Math.cos(v) * 1.95 * k, Math.sin(v) * Math.sin(an) * 2.45 * k);
      const o = sh.lerp(b, 0.22 * r());
      const d = V(o.x - c.x + (r() - 0.5) * 1.6, (o.y - c.y) * 0.5 + (r() - 0.62) * 1.5, o.z - c.z + (r() - 0.5) * 1.6).normalize();
      const len = (kind === 'plane' ? (lod ? 2.1 : 1.35) : lod ? 2.2 : 1.45) * (0.75 + 0.5 * r());
      const rect = rt || [(Math.floor(r() * 2) * 256 + 2) / 512, 2 / 512, 252 / 512, 508 / 512];
      card(leaf, o, d, V(r() - 0.5, 1, r() - 0.5), len, kind === 'plane' ? len * 0.66 : len * 0.95, rect, c, r() > 0.5);
    }
  }
  return { bark: bark.build(), leaf: leaf.build() };
}

export function createTrees() {
  const base = import.meta.env.BASE_URL + 'textures/';
  const tl = new THREE.TextureLoader();
  const ez = tl.load(base + 'ez-atlas.png'), plane = tl.load(base + 'plane-cards.png');
  for (const t of [ez, plane]) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; }
  const barkTex = tl.load(base + 'ez-atlas.png', (t) => {
    // kabuk şeridini kendi dokusuna al (tekrarlanabilir)
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    c.getContext('2d').drawImage(t.image, 0, 1536, 512, 512, 0, 0, 512, 512);
    barkMat.map = new THREE.CanvasTexture(c);
    barkMat.map.wrapS = barkMat.map.wrapT = THREE.RepeatWrapping;
    barkMat.map.colorSpace = THREE.SRGBColorSpace;
    barkMat.map.anisotropy = 4;
    barkMat.needsUpdate = true;
  });
  barkTex.colorSpace = THREE.SRGBColorSpace;
  const sway = (s) => {
    s.uniforms.uTime = G.uTime;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aSway; uniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec2 swp = vec2(instanceMatrix[3].x, instanceMatrix[3].z);
        #else
          vec2 swp = vec2(0.0);
        #endif
        float swt = uTime * 1.3 + dot(swp, vec2(0.31, 0.17));
        transformed.x += sin(swt) * aSway * 0.16 + sin(uTime * 4.1 + position.x * 3.0 + position.y * 2.0 + swt) * aSway * 0.12;
        transformed.z += cos(swt * 0.87) * aSway * 0.14 + sin(uTime * 3.7 + position.z * 3.0 + swt) * aSway * 0.10;`);
  };
  const leafMat = (map, key) => {
    const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.72, metalness: 0 });
    m.alphaToCoverage = true;
    const own = m.onBeforeCompile;
    m.onBeforeCompile = (s, r) => {
      THREE.Material.prototype.onBeforeCompile.call(m, s, r);
      sway(s);
      s.uniforms.uSunW = G.uSunW; s.uniforms.uSunC = G.uSunC;
      // yapraklar küresel normal kullanır: iki yüz de aynı normal, ışık geçirgenliği eklenir
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uSunW, uSunC;')
        .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          { vec3 sl = (viewMatrix * vec4(uSunW, 0.0)).xyz; float back = max(dot(normalize(vViewPosition), -sl), 0.0); float wrap = clamp(0.5 - 0.5 * dot(normal, sl), 0.0, 1.0);
            reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 1.12, 0.55) * uSunC * 0.318 * (0.14 * wrap + 0.42 * pow(back, 4.0)); }`);
    };
    m.customProgramCacheKey = () => 'yt-leaf-' + key;
    return m;
  };
  const barkMat = new THREE.MeshStandardMaterial({ color: 0xa89a88, roughness: 0.95 });
  barkMat.onBeforeCompile = (s, r) => { THREE.Material.prototype.onBeforeCompile.call(barkMat, s, r); sway(s); };
  barkMat.customProgramCacheKey = () => 'yt-bark';
  const ezMat = leafMat(ez, 'ez'), planeMat = leafMat(plane, 'plane');

  const kinds = {};
  for (const [k, seed] of [['plane', 11], ['oak', 23], ['ash', 37], ['pine', 5], ['cypress', 71]]) {
    kinds[k] = { hi: tree(k, seed, 0), lo: tree(k, seed + 1, 1), mat: k === 'plane' ? planeMat : ezMat };
  }

  // ---- Çim: oyuncu çevresinde örneklenen öbekler ----
  const tuft = new Geo();
  const gr = uvRect(CELL.grass);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI, d = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), k = tuft.p.length / 3;
    for (const [x, y, u, v] of [[-0.5, 0, 0, 0], [0.5, 0, 1, 0], [0.5, 0.5, 1, 1], [-0.5, 0.5, 0, 1]]) tuft.v([d.x * x, y - 0.02, d.z * x], [0, 1, 0], [gr[0] + u * gr[2], gr[1] + v * gr[3]], y * 0.5);
    tuft.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const grassMat = leafMat(ez, 'grass');
  grassMat.alphaTest = 0.32;
  grassMat.color.setHex(0x7f9448);
  const GMAX = 4200;
  const grass = new THREE.InstancedMesh(tuft.build(), grassMat, GMAX);
  grass.frustumCulled = false;
  grass.receiveShadow = true;
  grass.count = 0;

  return { kinds, barkMat, grass, GMAX, shared: [barkMat] };
}
