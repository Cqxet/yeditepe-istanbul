import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { chain } from './gfx/materials.js';

// Gerçekçi insanlar: Microsoft Rocketbox modelleri (MIT). Yürüyüş/koşu/bekleme/oturma pozları kodla üretilir,
// kemik matrisleri bir kez dokuya pişirilir; herkes tek seferde instanced çizilir.
export const AVATARS = [
  'male-adult-01', 'female-adult-01', 'male-adult-02', 'female-adult-02', 'male-adult-04', 'female-adult-04', 'male-adult-06', 'female-adult-06',
  'male-adult-08', 'female-adult-08', 'male-adult-10', 'female-adult-10', 'male-adult-12', 'female-adult-12', 'male-adult-14', 'female-adult-14',
  'male-adult-16', 'business-female-01', 'male-adult-18', 'business-male-01', 'business-male-04', 'female-child-01', 'male-child-01', 'delivery-male-01',
];
const CLIP = { walk: [0, 32], run: [32, 24], idle: [56, 24], phone: [80, 8], talk: [88, 16], sit: [104, 8] };
const ROWS = 112, CAP = 14, JOINTS = 80;
const TAU = Math.PI * 2, rad = Math.PI / 180;
const bump = (t, c, w) => { let d = Math.abs(t - c); d = Math.min(d, 1 - d); return Math.exp(-((d / w) ** 2)); };

const SKIN_PARS = /* glsl */ `
  attribute vec4 skinIndex; attribute vec4 skinWeight; attribute vec4 aA; attribute vec3 aB; uniform sampler2D uBones;
  void pRow(float j, float r0, float r1, float k, out vec4 a, out vec4 b, out vec4 c) {
    int x = int(j + 0.5) * 3; ivec2 p = ivec2(x, int(r0 + 0.5)), q = ivec2(x, int(r1 + 0.5));
    a = mix(texelFetch(uBones, p, 0), texelFetch(uBones, q, 0), k);
    b = mix(texelFetch(uBones, p + ivec2(1, 0), 0), texelFetch(uBones, q + ivec2(1, 0), 0), k);
    c = mix(texelFetch(uBones, p + ivec2(2, 0), 0), texelFetch(uBones, q + ivec2(2, 0), 0), k);
  }
  void pSkin(out vec4 R0, out vec4 R1, out vec4 R2) {
    R0 = R1 = R2 = vec4(0.0);
    for (int i = 0; i < 4; i++) {
      float w = skinWeight[i];
      if (w < 0.004) continue;
      vec4 a, b, c;
      pRow(skinIndex[i], aA.x, aA.y, aA.z, a, b, c);
      if (aA.w > 0.005) { vec4 a2, b2, c2; pRow(skinIndex[i], aB.x, aB.y, aB.z, a2, b2, c2); a = mix(a, a2, aA.w); b = mix(b, b2, aA.w); c = mix(c, c2, aA.w); }
      R0 += a * w; R1 += b * w; R2 += c * w;
    }
  }
`;
const patchVertex = (shader, bones, withNormal) => {
  shader.uniforms.uBones = { value: bones };
  shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${SKIN_PARS}`);
  if (withNormal) shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', 'vec4 pR0, pR1, pR2; pSkin(pR0, pR1, pR2);\nvec3 objectNormal = normalize(vec3(dot(pR0.xyz, normal), dot(pR1.xyz, normal), dot(pR2.xyz, normal)));');
  else shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', 'vec4 pR0, pR1, pR2; pSkin(pR0, pR1, pR2);\n#include <begin_vertex>');
  shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = vec3(dot(pR0, vec4(position, 1.0)), dot(pR1, vec4(position, 1.0)), dot(pR2, vec4(position, 1.0)));');
};

// ---------- Pozları pişir ----------
function bake(skinned) {
  const sk = skinned.skeleton, bones = sk.bones, root = bones[0];
  let top = root;
  while (top.parent) top = top.parent;
  top.updateMatrixWorld(true);
  const by = {};
  top.traverse((o) => { if (o.isBone || /^Bip01/.test(o.name)) by[o.name.replace(/_/g, ' ')] = o; });
  const B = (n) => by[`Bip01 ${n}`];
  const all = Object.values(by);
  const q0 = new Map(), w0 = new Map(), wp = (o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  for (const o of all) { q0.set(o, o.quaternion.clone()); w0.set(o, o.getWorldQuaternion(new THREE.Quaternion())); }
  const pw = new Map(all.map((o) => [o, o.parent.getWorldQuaternion(new THREE.Quaternion())]));
  const up = new THREE.Vector3(0, 1, 0);
  const fwd = wp(B('L Toe0')).sub(wp(B('L Foot'))).setY(0).normalize();
  const lat = new THREE.Vector3().crossVectors(up, fwd).normalize(); // sol taraf
  const rot = (axis, deg) => new THREE.Quaternion().setFromAxisAngle(axis, deg * rad);
  const feet = ['L Foot', 'R Foot', 'L Toe0', 'R Toe0'].map(B), feetY = feet.map((o) => wp(o).y);
  const legL = wp(B('L Thigh')).distanceTo(wp(B('L Calf'))) + wp(B('L Calf')).distanceTo(wp(B('L Foot')));
  const D = new Map();
  const set = (n, q) => { const o = B(n); if (o) D.set(o, D.has(o) ? q.clone().multiply(D.get(o)) : q); };
  // T pozundan kolları indir
  const arm = {};
  for (const [s, sg] of [['L', 1], ['R', -1]]) {
    const u = wp(B(`${s} UpperArm`)), dir = wp(B(`${s} Hand`)).sub(u).normalize();
    const want = new THREE.Vector3(0, -1, 0).addScaledVector(lat, 0.085 * sg).addScaledVector(fwd, 0.02).normalize();
    arm[s] = new THREE.Quaternion().setFromUnitVectors(dir, want);
  }
  const inv = (s, axis) => axis.clone().applyQuaternion(arm[s].clone().invert());
  // pose: { hip:[L,R], knee:[L,R], ank:[L,R], sh:[L,R], el:[L,R], abd, lean, yaw, head, twist }
  function apply(p) {
    D.clear();
    for (const [i, s] of [[0, 'L'], [1, 'R']]) {
      const sg = i ? -1 : 1;
      set(`${s} Thigh`, rot(lat, -p.hip[i]));
      if (p.spread) set(`${s} Thigh`, rot(fwd, p.spread * sg));
      set(`${s} Calf`, rot(lat, p.knee[i]));
      set(`${s} Foot`, rot(lat, -p.ank[i]));
      set(`${s} UpperArm`, arm[s]);
      set(`${s} UpperArm`, rot(fwd, (p.abd || 0) * sg));
      set(`${s} UpperArm`, rot(lat, -p.sh[i]));
      set(`${s} Forearm`, rot(inv(s, lat), -p.el[i]));
      for (const f of ['1', '2', '3', '4']) { set(`${s} Finger${f}`, rot(inv(s, fwd), -16 * sg)); set(`${s} Finger${f}1`, rot(inv(s, fwd), -22 * sg)); set(`${s} Finger${f}2`, rot(inv(s, fwd), -14 * sg)); }
    }
    set('Pelvis', rot(up, p.yaw || 0));
    set('Spine', rot(lat, (p.lean || 0)));
    set('Spine1', rot(up, -(p.yaw || 0) * 0.9));
    set('Spine2', rot(up, -(p.yaw || 0) * 0.8 + (p.twist || 0)));
    set('Neck', rot(lat, (p.head || 0) * 0.4));
    set('Head', rot(lat, (p.head || 0) * 0.6 - (p.lean || 0) * 0.7));
    set('Head', rot(up, p.look || 0));
    for (const o of all) {
      const d = D.get(o), b = q0.get(o);
      if (d) { const P = pw.get(o); o.quaternion.copy(P).invert().multiply(d).multiply(P).multiply(b); } else o.quaternion.copy(b);
    }
    top.updateMatrixWorld(true);
  }
  const W = JOINTS * 3, data = new Float32Array(W * ROWS * 4);
  const m = new THREE.Matrix4(), face = new THREE.Matrix4().makeRotationY(-Math.atan2(fwd.x, fwd.z)), shiftM = new THREE.Matrix4();
  const put = (row, sit) => {
    let dy = 1e9;
    feet.forEach((o, i) => { dy = Math.min(dy, wp(o).y - feetY[i]); });
    if (sit) dy = Math.min(wp(feet[0]).y - feetY[0], wp(feet[1]).y - feetY[1]);
    shiftM.makeTranslation(0, -dy, 0).premultiply(face);
    bones.forEach((b, j) => {
      m.multiplyMatrices(b.matrixWorld, sk.boneInverses[j]).premultiply(shiftM);
      const e = m.elements, o = (row * W + j * 3) * 4;
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) data[o + r * 4 + c] = e[c * 4 + r];
    });
  };
  const gait = (t, run) => {
    const leg = (u) => (run
      ? { hip: 22 + 38 * Math.cos(TAU * (u + 0.06)), knee: 18 + 26 * bump(u, 0.14, 0.09) + 86 * bump(u, 0.66, 0.15), ank: 14 * bump(u, 0.22, 0.1) - 24 * bump(u, 0.42, 0.09) }
      : { hip: 9 + 20 * Math.cos(TAU * (u + 0.02)), knee: 4 + 13 * bump(u, 0.13, 0.08) + 54 * bump(u, 0.72, 0.115), ank: -6 * bump(u, 0.06, 0.05) + 9 * bump(u, 0.44, 0.13) - 17 * bump(u, 0.62, 0.08) });
    const a = leg(t), b = leg((t + 0.5) % 1), c = Math.cos(TAU * t);
    const amp = run ? 38 : 19;
    return { hip: [a.hip, b.hip], knee: [a.knee, b.knee], ank: [a.ank, b.ank], sh: [-amp * c, amp * c], el: run ? [82 - 14 * c, 82 + 14 * c] : [16 - 9 * c, 16 + 9 * c], abd: run ? 6 : 2, lean: run ? 11 : 3, yaw: (run ? 8 : 5) * c, head: run ? -4 : 1 };
  };
  const still = (t, o = {}) => { const s = Math.sin(TAU * t); return { hip: [2, 1], knee: [3, 5], ank: [1, 2], sh: [2 + s, 1 + s], el: [13 + s * 2, 15 + s * 2], abd: 2, lean: 1 + s * 0.8, yaw: 0, head: 2, spread: 2.5, ...o }; };
  for (let i = 0; i < 32; i++) { apply(gait(i / 32, false)); put(CLIP.walk[0] + i); }
  for (let i = 0; i < 24; i++) { apply(gait(i / 24, true)); put(CLIP.run[0] + i); }
  for (let i = 0; i < 24; i++) { const t = i / 24; apply(still(t * 2, { look: 14 * Math.sin(TAU * t), twist: 3 * Math.sin(TAU * t) })); put(CLIP.idle[0] + i); }
  for (let i = 0; i < 8; i++) { apply(still(i / 8, { sh: [34, 2], el: [108, 14], head: 22, abd: 5 })); put(CLIP.phone[0] + i); }
  for (let i = 0; i < 16; i++) { const t = i / 16; apply(still(t, { sh: [12 + 8 * Math.sin(TAU * t), 18 + 14 * Math.sin(TAU * t + 1)], el: [52 + 24 * Math.sin(TAU * t), 64 + 30 * Math.sin(TAU * t + 1.4)], look: 5 * Math.sin(TAU * t) })); put(CLIP.talk[0] + i); }
  for (let i = 0; i < 8; i++) { const s = Math.sin((TAU * i) / 8); apply({ hip: [84, 82], knee: [82, 80], ank: [0, 0], sh: [24, 22], el: [42 + s, 46 + s], abd: 8, lean: -4 + s * 0.8, yaw: 0, head: 6, spread: 6 }); put(CLIP.sit[0] + i, true); }
  const tex = new THREE.DataTexture(data, W, ROWS, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return { tex, legL };
}

export function createPeople(scene, renderer) {
  const base = import.meta.env.BASE_URL;
  const ktx = new KTX2Loader().setTranscoderPath(`${base}basis/`).detectSupport(renderer);
  const loader = new GLTFLoader().setKTX2Loader(ktx).setMeshoptDecoder(MeshoptDecoder);
  const avs = AVATARS.map(() => null);
  const ready = [];

  async function loadOne(i) {
    const id = AVATARS[i];
    const [hi, lo] = await Promise.all([loader.loadAsync(`${base}people/${id}_lod1.glb`), loader.loadAsync(`${base}people/${id}_lod3.glb`)]);
    const skinned = (g) => { const l = []; g.scene.traverse((o) => { if (o.isSkinnedMesh) l.push(o); }); return l; };
    const H = skinned(hi), L = skinned(lo);
    const baked = bake(H[0]);
    const bakedLo = bake(L[0]);
    const mats = {};
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    const matOf = (src, bones, key) => {
      const k = src.name.split('_').pop() + key;
      if (mats[k]) return mats[k];
      const m = new THREE.MeshStandardMaterial({ map: src.map, normalMap: src.normalMap, roughness: /head/.test(src.name) ? 0.62 : 0.8, metalness: 0 });
      if (m.normalMap) m.normalScale.set(0.8, 0.8);
      if (/opacity/.test(src.name)) { m.alphaTest = 0.35; m.side = THREE.DoubleSide; }
      return (mats[k] = chain(m, (s) => patchVertex(s, bones, true), `yt-people-${k.includes('opacity') ? 'o' : 's'}`));
    };
    // tek çizim grubu: örnek nitelikleri aynı kişinin bütün parçalarında ortak
    const group = (list, tex, key) => {
      const im = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 16), 16), aA = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4), aB = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3);
      for (const q of [im, aA, aB]) q.setUsage(THREE.DynamicDrawUsage);
      const meshes = list.map((o) => {
        const g = new THREE.BufferGeometry();
        for (const k of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) if (o.geometry.attributes[k]) g.setAttribute(k, o.geometry.attributes[k]);
        g.setIndex(o.geometry.index);
        g.setAttribute('aA', aA); g.setAttribute('aB', aB);
        const m = new THREE.InstancedMesh(g, matOf(o.material, tex, key), CAP);
        m.instanceMatrix = im;
        m.frustumCulled = false;
        m.count = 0; m.visible = false;
        m.castShadow = key === 'h' && !/opacity/.test(o.material.name); m.receiveShadow = true;
        const dm = depth.clone();
        dm.onBeforeCompile = (s) => patchVertex(s, tex, false);
        dm.customProgramCacheKey = () => 'yt-people-depth';
        m.customDepthMaterial = dm;
        scene.add(m);
        return m;
      });
      return { meshes, im, aA, aB, n: 0 };
    };
    // uzak sürüm dokularını yakın sürümden alır
    const hiMat = {};
    for (const o of H) hiMat[o.material.name.split('_').pop()] = o.material;
    for (const o of L) { const src = hiMat[o.material.name.split('_').pop()]; if (src) { for (const t of [o.material.map, o.material.normalMap]) if (t && t !== src.map && t !== src.normalMap) t.dispose(); o.material = src; } }
    avs[i] = { hi: group(H, baked.tex, 'h'), lo: group(L, bakedLo.tex, 'l'), child: /child/.test(id), legL: baked.legL };
    ready.push(i);
  }
  (async () => { for (let i = 0; i < AVATARS.length; i += 3) await Promise.all([0, 1, 2].map((k) => (i + k < AVATARS.length ? loadOne(i + k).catch((e) => console.warn('kişi modeli yüklenemedi', AVATARS[i + k], e)) : 0))); ktx.dispose?.(); })();

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), S = new THREE.Vector3();
  const frame = (clip, t, o) => { const [s, n] = CLIP[clip], f = (((t % 1) + 1) % 1) * n, a = Math.floor(f) % n; o[0] = s + a; o[1] = s + ((a + 1) % n); o[2] = f - Math.floor(f); return o; };
  const fa = [0, 0, 0], fb = [0, 0, 0];
  return {
    avs, ready,
    begin() { for (const a of avs) if (a) { a.hi.n = 0; a.lo.n = 0; } },
    // av: model sırası, clipA/tA ana poz, clipB/tB ve ağırlık wB
    put(av, x, y, z, h, sc, dist, clipA, tA, clipB, tB, wB = 0, sy = 1) {
      const a = avs[av];
      if (!a) return;
      const g = dist < 34 ? a.hi : a.lo;
      if (g.n >= CAP) return;
      const i = g.n++;
      M.compose(V.set(x, y, z), Q.setFromAxisAngle(UP, h), S.set(sc, sc * sy, sc));
      M.toArray(g.im.array, i * 16);
      frame(clipA, tA, fa);
      g.aA.array.set([fa[0], fa[1], fa[2], wB], i * 4);
      if (wB > 0) { frame(clipB, tB, fb); g.aB.array.set(fb, i * 3); }
    },
    end() {
      for (const a of avs) if (a) for (const g of [a.hi, a.lo]) {
        for (const m of g.meshes) { m.count = g.n; m.visible = g.n > 0; }
        if (g.n) { g.im.needsUpdate = true; g.aA.needsUpdate = true; g.aB.needsUpdate = true; }
      }
    },
  };
}
