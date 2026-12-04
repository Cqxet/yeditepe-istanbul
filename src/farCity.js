import * as THREE from 'three';
import { ghslHeight } from './world.js';

// Uzak İstanbul: tüm metropolün kaba arazisi + sektör sektör yüklenen bina kütleleri.
// Detaylı karosu yüklenmiş yerler bir maske dokusuyla gizlenir.

const SECTOR = 2000;
const FAR_R = 3; // sektör yarıçapı (≈ 6 km)
const WALL = [[0.86, 0.77, 0.65], [0.89, 0.85, 0.79], [0.62, 0.69, 0.75], [0.84, 0.76, 0.63], [0.76, 0.76, 0.74]];
const ROOF = [[0.66, 0.36, 0.26], [0.60, 0.45, 0.38], [0.50, 0.53, 0.56], [0.58, 0.42, 0.34], [0.58, 0.58, 0.57]];

export function createFarCity(scene, range, base) {
  const [TX0, TX1, TZ0, TZ1] = range;
  const W = TX1 - TX0 + 1, H = TZ1 - TZ0 + 1;
  const data = new Uint8Array(W * H);
  const mask = new THREE.DataTexture(data, W, H, THREE.RedFormat);
  mask.magFilter = mask.minFilter = THREE.NearestFilter;
  mask.needsUpdate = true;
  const uniforms = { uMask: { value: mask }, uRange: { value: new THREE.Vector4(TX0 * 500, TZ0 * 500, W * 500, H * 500) }, uNight: { value: 0 } };
  const maskFn = `
    uniform sampler2D uMask; uniform vec4 uRange;
    float tileLoaded(vec2 p) { vec2 uv = (p - uRange.xy) / uRange.zw; return texture2D(uMask, uv).r; }
  `;

  const terrMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  terrMat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vWXZ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWXZ = position.xz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vWXZ;\n${maskFn}`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (tileLoaded(vWXZ) > 0.5) discard;');
  };

  const boxGeo = new THREE.BoxGeometry(2, 1, 2);
  boxGeo.translate(0, 0.5, 0);
  const blockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  blockMat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${maskFn}\nvarying vec3 vWP; varying float vUp; flat varying float vSeed;\nattribute vec3 roofCol; varying vec3 vRoof;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 wc = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        if (tileLoaded(wc.xz) > 0.5) transformed = vec3(0.0, -1.0e4, 0.0);
        vWP = (instanceMatrix * vec4(position, 1.0)).xyz;
        vUp = normal.y; vSeed = fract(wc.x * 0.137 + wc.z * 0.213); vRoof = roofCol;`);
    s.fragmentShader = s.fragmentShader
      // vSeed bina başına sabit: flat olmazsa enterpolasyon hatası h21'de büyür, gece ışıklı pencereler karıncalanır
      .replace('#include <common>', `#include <common>\nvarying vec3 vWP; varying float vUp; flat varying float vSeed; varying vec3 vRoof; uniform float uNight;
        float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float winLit = 0.0;
        if (vUp > 0.5) diffuseColor.rgb = vRoof;
        else {
          vec2 g = vec2((vWP.x + vWP.z) / 3.4, vWP.y / 3.1);
          vec2 c = floor(g), f = fract(g);
          vec2 gfw = fwidth(g);
          float gaa = 1.0 - smoothstep(0.18, 0.55, max(gfw.x, gfw.y));
          float distFade = 1.0 - smoothstep(900.0, 2600.0, length(vWP.xz - cameraPosition.xz));
          float fade = distFade * gaa;
          vec2 e = clamp(gfw * 0.75, vec2(0.02), vec2(0.25));
          float wx = smoothstep(0.22 - e.x, 0.22 + e.x, f.x) * (1.0 - smoothstep(0.72 - e.x, 0.72 + e.x, f.x));
          float wy = smoothstep(0.25 - e.y, 0.25 + e.y, f.y) * (1.0 - smoothstep(0.78 - e.y, 0.78 + e.y, f.y));
          float w = wx * wy;
          diffuseColor.rgb *= 1.0 - 0.42 * w * fade - 0.14 * (1.0 - fade);
          float rnd = h21(c + vSeed * 91.0);
          winLit = step(0.66, rnd) * mix(0.28, w, distFade);
        }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.70, 0.38) * winLit * uNight * 0.55;');
  };

  const secKeys = new Set();
  const sectors = new Map(); // key -> mesh | null (yükleniyor)
  let terr = null;
  let farR = FAR_R;
  let density = 1;
  let lastCx = 0, lastCz = 0;

  function applySectorQuality(key, m) {
    if (!m) return;
    const [sx, sz] = key.split('_').map(Number);
    m.visible = Math.abs(sx - lastCx) <= farR && Math.abs(sz - lastCz) <= farR;
    m.count = Math.max(1, Math.round(m.userData.fullCount * density));
  }

  async function loadTerrain() {
    const buf = await (await fetch(`${base}far.bin`)).arrayBuffer();
    const dv = new DataView(buf);
    const w = dv.getUint16(0, true), h = dv.getUint16(2, true), x0 = dv.getInt16(4, true) * 10, z0 = dv.getInt16(6, true) * 10;
    const pos = new Float32Array(w * h * 3), col = new Float32Array(w * h * 3);
    const PAL = { 0: 0x97917f, 1: 0x6f8a54, 2: 0x50703c, 3: 0x647d50, 4: 0xb3ab9c, 5: 0xd0c39e, 6: 0x5c8f50, 7: 0x878a5a, 8: 0x35566e, 9: 0x27506b };
    const c = new THREE.Color();
    const hs = new Float32Array(w * h);
    for (let k = 0; k < w * h; k++) {
      const i = k % w, j = (k / w) | 0, y = dv.getInt16(8 + k * 2, true) / 10, cls = dv.getUint8(8 + w * h * 2 + k);
      hs[k] = y;
      pos[k * 3] = x0 + i * 125; pos[k * 3 + 1] = y < 0 ? -4 : y - 0.6; pos[k * 3 + 2] = z0 + j * 125;
      c.setHex(PAL[cls] ?? 0x97917f).multiplyScalar(0.86 + 0.2 * Math.abs(Math.sin(i * 12.9 + j * 78.2) % 1));
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
    const idx = [];
    for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
      const a = j * w + i, b = a + 1, e = a + w, f = e + 1;
      if (hs[a] < 0 && hs[b] < 0 && hs[e] < 0 && hs[f] < 0) continue;
      idx.push(a, e, b, b, e, f);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    terr = new THREE.Mesh(g, terrMat);
    terr.frustumCulled = false;
    scene.add(terr);
  }

  async function loadSector(key) {
    sectors.set(key, null);
    try {
      const buf = await (await fetch(`${base}farb/${key}.bin`)).arrayBuffer();
      const dv = new DataView(buf), n = buf.byteLength / 16;
      const [sx, sz] = key.split('_').map(Number);
      // Büyük/yüksek binalar önce gelsin: orta/düşük ayarda count azaltılınca silüet korunur
      const order = new Uint32Array(n);
      const score = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        order[i] = i;
        const o = i * 16;
        score[i] = dv.getUint16(o + 6, true) * Math.sqrt(dv.getUint16(o + 8, true) * dv.getUint16(o + 10, true));
      }
      order.sort((a, b) => score[b] - score[a]);
      const g = boxGeo.clone();
      const roof = new Float32Array(n * 3);
      const m = new THREE.InstancedMesh(g, blockMat, n);
      m.userData.fullCount = n;
      const M = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
      for (let i = 0; i < n; i++) {
        const o = order[i] * 16;
        const st = dv.getUint8(o + 14), r = dv.getUint8(o + 15) / 255, k = 0.8 + r * 0.28;
        p.set(sx * SECTOR + dv.getInt16(o, true) / 10, dv.getInt16(o + 4, true) / 10 - 2, sz * SECTOR + dv.getInt16(o + 2, true) / 10);
        // yakın binalarla aynı GHSL düzeltmesi (silüet tutarlı kalsın)
        s.set(dv.getUint16(o + 8, true) / 10, ghslHeight(st, dv.getUint16(o + 6, true) / 10, p.x, p.z) + 2, dv.getUint16(o + 10, true) / 10);
        q.setFromAxisAngle(up, -dv.getInt16(o + 12, true) / 1000);
        m.setMatrixAt(i, M.compose(p, q, s));
        const wc = WALL[st] || WALL[1], rc = ROOF[st] || ROOF[1];
        m.setColorAt(i, c.setRGB(wc[0] * k, wc[1] * k, wc[2] * k, THREE.SRGBColorSpace));
        c.setRGB(rc[0] * k, rc[1] * k, rc[2] * k, THREE.SRGBColorSpace);
        roof.set([c.r, c.g, c.b], i * 3);
      }
      g.setAttribute('roofCol', new THREE.InstancedBufferAttribute(roof, 3));
      m.computeBoundingSphere();
      m.matrixAutoUpdate = false;
      if (!sectors.has(key)) { g.dispose(); m.dispose(); return; }
      applySectorQuality(key, m);
      sectors.set(key, m);
      scene.add(m);
    } catch (e) {
      console.warn('Uzak sektör yüklenemedi', key, e);
      sectors.delete(key);
      secKeys.delete(key);
    }
  }

  return {
    async init() {
      const keys = await (await fetch(`${base}farb/index.json`)).json();
      keys.forEach((k) => secKeys.add(k));
      await loadTerrain();
    },
    update(x, z) {
      const cx = Math.floor(x / SECTOR), cz = Math.floor(z / SECTOR);
      const moved = cx !== lastCx || cz !== lastCz;
      lastCx = cx; lastCz = cz;
      const inflight = [...sectors.values()].filter((v) => !v).length;
      if (inflight < 2) {
        let best = null, bd = 1e9;
        for (let a = -farR; a <= farR; a++) for (let b = -farR; b <= farR; b++) {
          const k = `${cx + a}_${cz + b}`;
          if (!secKeys.has(k) || sectors.has(k)) continue;
          const d = a * a + b * b;
          if (d < bd) { bd = d; best = k; }
        }
        if (best) loadSector(best);
      }
      for (const [k, m] of sectors) {
        const [sx, sz] = k.split('_').map(Number);
        if (m && (Math.abs(sx - cx) > FAR_R + 1 || Math.abs(sz - cz) > FAR_R + 1)) {
          scene.remove(m);
          m.geometry.dispose();
          m.dispose();
          sectors.delete(k);
        } else if (m && moved) {
          applySectorQuality(k, m);
        }
      }
    },
    setQuality(q) {
      farR = q === 'high' ? FAR_R : 2;
      density = q === 'high' ? 1 : q === 'medium' ? 0.45 : 0.25;
      for (const [k, m] of sectors) applySectorQuality(k, m);
    },
    setTileLoaded(tx, tz, on) {
      const i = (tz - TZ0) * W + (tx - TX0);
      if (i < 0 || i >= data.length) return;
      data[i] = on ? 255 : 0;
      mask.needsUpdate = true;
    },
    setNight(v) { uniforms.uNight.value = v; },
  };
}
