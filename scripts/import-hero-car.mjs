#!/usr/bin/env node
// Evrensel Gerçek Stüdyo Araç GLB İçe Aktarıcı (İç mekân temizleme + sadeleştirme + WebP + Meshopt)
// Kullanım: node scripts/import-hero-car.mjs
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplify, quantize, meshopt, textureCompress, flatten, join } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';

const OUT_DIR = 'C:/Users/Safak/Desktop/Projeler/yeditepe-istanbul/public/models/hq';
const INDEX_PATH = path.join(OUT_DIR, 'index.json');

// İçe aktarılacak gerçek stüdyo araçları
const HERO_CARS = [
  {
    id: 'egea_real',
    src: 'c:/Users/Safak/Downloads/fiat_tipo__egea.glb',
    targetL: 4.53,
    paintMats: ['pab_v55_paint'],
    glassMats: ['pab_v55_glass'],
    lensMats: [],
    lensNodeRe: /headlightglass|bump_front/i,
    lightMats: ['pab_v55_running', 'pab_v55_taillight', 'pab_v55_reverselight', 'pab_v55_red'],
    wheelRegex: /wheel321|tire/i,
  },
  {
    id: 'leon_real',
    src: 'c:/Users/Safak/Downloads/2022_seat_leon_fr_e-hybrid_-_5_door.glb',
    targetL: 4.37,
    paintMats: ['carpaint'],
    glassMats: ['glass', 'dark_glass'],
    lensMats: [],
    lensNodeRe: /EXT_DEL_FAROSCRISTAL/i,
    lightMats: ['faros', 'faros_glass'],
    wheelRegex: /EXT_LLANTA1_/i,
  },
  {
    id: 'polo_real',
    src: 'c:/Users/Safak/Downloads/2021_volkswagen_polo_plus.glb',
    targetL: 4.07,
    paintMats: ['carpaint_C1'],
    glassMats: ['black_glass', 'Default_OBJ.012'],
    lensMats: [],
    lensNodeRe: /headlight_glass/i,
    lightMats: ['BAD_L'],
    wheelRegex: null,
  },
  {
    id: 'crafter_real',
    src: 'c:/Users/Safak/AppData/Local/Temp/crafter_custom (1).glb',
    targetL: 5.85,
    paintMats: ['Car Paint'],
    glassMats: ['glassClear', 'glassTint', 'windowShape', 'glassShape', 'glassShape.001'],
    lensMats: ['whiteGlassShape'],
    lensNodeRe: /headlight/i,
    lightMats: ['glow_white', 'diodShape', 'Rearlams_redShape', 'Rearlams_whiteShape'],
    wheelRegex: null,
  },
  {
    id: 'astra_real',
    src: 'c:/Users/Safak/Downloads/opel_astra_gtc_2012.glb',
    targetL: 4.47,
    paintMats: ['bodypaint'],
    glassMats: ['windshilds'],
    lensMats: ['glass'],
    lensNodeRe: null,
    lightMats: ['red_glass', 'red_chrome'],
    wheelRegex: null,
  },
];

// İç mekân, motor içi, alt mekanik ve stüdyo zeminlerini temizleyen kurallar (kelime sınırı ile: 'paint_' ve 'seat' markasını koru!)
const STRIP_NODE_RE = /(^i_|^int$|\bint_|_int_|inner_|steer|seats_|_seats|asientos|salpicadero|cockpit|hmi|paspaslar|salon_seats|curtain|seat_belt|tapete|chairs|warm_box|reposabrazos|suelotecho|tapamaletero|compresores|cordonmaletero|ejesmaletero|engine|engbay|radiator|fueltank|needle_|strut|subframe|halfshaft|driveshaft|coilover|swaybar|tierod|lowerarm|upperarm|trailingarm|hub_f|hub_r|brace|intercooler|transmission|decals_gauges|foto koe|^diff$)/i;
const KEEP_NODE_RE = /(int_faros|int_chapapuerta)/i;
const STRIP_MAT_RE = /(leather|wood|speakers_dark|^sym$|^symbols$|speedometer|checkengine|highbeam|^int\.0|foto_koe|inner_car|inner_door|chairs|tapete|salpicadero|reposa_br|techo|tablero_|puertas$|curtain|seat_belt|brightleather|darkleather|brightplastic|doorpanel|doorshape|20_-_default22)/i;

function mat4Mul(a, b) {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}
function applyPt(m, x, y, z) {
  return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
}
function mat4Det3(m) {
  return (
    m[0] * (m[5] * m[10] - m[6] * m[9]) -
    m[4] * (m[1] * m[10] - m[2] * m[9]) +
    m[8] * (m[1] * m[6] - m[2] * m[5])
  );
}
function flipWinding(doc, prim) {
  const idx = prim.getIndices();
  if (idx) {
    const src = idx.getArray();
    const dst = src instanceof Uint32Array ? new Uint32Array(src) : new Uint16Array(src);
    for (let i = 0; i + 2 < dst.length; i += 3) { const t = dst[i + 1]; dst[i + 1] = dst[i + 2]; dst[i + 2] = t; }
    prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(dst));
  } else {
    const pos = prim.getAttribute('POSITION');
    if (pos) {
      const n = pos.getCount();
      const dst = n > 65535 ? new Uint32Array(n) : new Uint16Array(n);
      for (let i = 0; i + 2 < n; i += 3) { dst[i] = i; dst[i + 1] = i + 2; dst[i + 2] = i + 1; }
      prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(dst));
    }
  }
}
function applyNormal(m, x, y, z, flip) {
  // Gerçek sütun-öncelikli (column-major) kofaktör matrisi C: (M^-1)^T = C / det(M)
  // M = [[m0, m4, m8], [m1, m5, m9], [m2, m6, m10]]
  const c00 = +(m[5] * m[10] - m[9] * m[6]);
  const c01 = -(m[1] * m[10] - m[9] * m[2]);
  const c02 = +(m[1] * m[6]  - m[5] * m[2]);
  const c10 = -(m[4] * m[10] - m[8] * m[6]);
  const c11 = +(m[0] * m[10] - m[8] * m[2]);
  const c12 = -(m[0] * m[6]  - m[4] * m[2]);
  const c20 = +(m[4] * m[9]  - m[8] * m[5]);
  const c21 = -(m[0] * m[9]  - m[8] * m[1]);
  const c22 = +(m[0] * m[5]  - m[4] * m[1]);
  let nx = c00 * x + c01 * y + c02 * z;
  let ny = c10 * x + c11 * y + c12 * z;
  let nz = c20 * x + c21 * y + c22 * z;
  if (flip) { nx = -nx; ny = -ny; nz = -nz; }
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

function getMeshWorldBox(node) {
  const mesh = node.getMesh();
  if (!mesh) return null;
  const wm = node.getWorldMatrix();
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  let has = false;
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    if (!pos) continue;
    const arr = pos.getArray();
    for (let i = 0; i < arr.length; i += 3) {
      const [px, py, pz] = applyPt(wm, arr[i], arr[i + 1], arr[i + 2]);
      if (px < min[0]) min[0] = px; if (px > max[0]) max[0] = px;
      if (py < min[1]) min[1] = py; if (py > max[1]) max[1] = py;
      if (pz < min[2]) min[2] = pz; if (pz > max[2]) max[2] = pz;
      has = true;
    }
  }
  return has ? { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]], ctr: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2] } : null;
}

await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder': MeshoptEncoder,
});

async function processCar(cfg) {
  console.log(`\n=== Processing ${cfg.id} from ${path.basename(cfg.src)} ===`);
  const doc = await io.read(cfg.src);
  const root = doc.getRoot();
  const scene = root.getDefaultScene() || root.listScenes()[0];

  // 1) İç mekân düğümlerini ve stüdyo zeminlerini temizle
  let strippedNodes = 0, strippedPrims = 0;
  for (const node of [...root.listNodes()]) {
    const nm = node.getName() || '';
    // Üst atalarında strip kelimesi var mı kontrol et
    let bad = false;
    let cur = node;
    while (cur) {
      const cn = cur.getName() || '';
      if (STRIP_NODE_RE.test(cn) && !KEEP_NODE_RE.test(cn)) { bad = true; break; }
      cur = cur.getParentNode();
    }
    if (bad) {
      node.setMesh(null);
      strippedNodes++;
      continue;
    }
    const mesh = node.getMesh();
    if (mesh) {
      for (const prim of [...mesh.listPrimitives()]) {
        const mat = prim.getMaterial();
        const mn = mat?.getName() || '';
        if (STRIP_MAT_RE.test(mn) && !cfg.paintMats.includes(mn) && !cfg.glassMats.includes(mn)) {
          mesh.removePrimitive(prim);
          prim.dispose();
          strippedPrims++;
        }
      }
      if (mesh.listPrimitives().length === 0) node.setMesh(null);
    }
  }

  // Stüdyo zemin / dev düzlem temizleyici (paint mesh uzunluğunun >2.2x'i ve ince düzlemse sil!)
  let paintLen = 0;
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const isPaint = mesh.listPrimitives().some((p) => cfg.paintMats.includes(p.getMaterial()?.getName() || ''));
    if (isPaint) {
      const b = getMeshWorldBox(node);
      if (b) paintLen = Math.max(paintLen, b.size[0], b.size[1], b.size[2]);
    }
  }
  if (paintLen > 0) {
    for (const node of root.listNodes()) {
      const b = getMeshWorldBox(node);
      if (!b) continue;
      const mx = Math.max(...b.size), mn = Math.min(...b.size);
      if (mx > paintLen * 2.1 && mn < paintLen * 0.05) {
        console.log(`  Stripping studio floor plane: ${node.getName()} (size=${b.size.map((v) => v.toFixed(2))})`);
        node.setMesh(null);
        strippedNodes++;
      }
    }
  }
  await doc.transform(prune());
  console.log(`  Stripped ${strippedNodes} interior/studio nodes, ${strippedPrims} interior prims`);

  // 2) Far camlarını (şeffaf polikarbon) kabin camlarından (koyu füme) ayır!
  const clearLensMat = doc.createMaterial('__HERO_LENS__')
    .setBaseColorFactor([0.92, 0.96, 1.0, 0.22])
    .setMetallicFactor(0.05)
    .setRoughnessFactor(0.04)
    .setAlphaMode('BLEND')
    .setDoubleSided(true);

  if (cfg.lensNodeRe) {
    for (const node of root.listNodes()) {
      const nm = node.getName() || '';
      if (!cfg.lensNodeRe.test(nm)) continue;
      const mesh = node.getMesh();
      if (!mesh) continue;
      for (const prim of mesh.listPrimitives()) {
        const mn = prim.getMaterial()?.getName() || '';
        if (cfg.glassMats.includes(mn)) prim.setMaterial(clearLensMat);
      }
    }
  }

  // Materyalleri etiketle: Paint -> __HERO_PAINT__, Glass -> __HERO_GLASS__ (koyu füme), Lens -> __HERO_LENS__, Lights -> __HERO_LIGHT__
  for (const mat of root.listMaterials()) {
    const nm = mat.getName() || '';
    if (nm === '__HERO_LENS__') continue;
    if (cfg.paintMats.includes(nm)) {
      mat.setName('__HERO_PAINT__');
      mat.setBaseColorFactor([1, 1, 1, 1]);
      mat.setBaseColorTexture(null);
      mat.setMetallicRoughnessTexture(null);
      mat.setMetallicFactor(0.28);
      mat.setRoughnessFactor(0.16);
      for (const ext of mat.listExtensions()) ext.dispose();
    } else if (cfg.lensMats?.includes(nm)) {
      mat.setName('__HERO_LENS__');
      mat.setBaseColorFactor([0.92, 0.96, 1.0, 0.22]);
      mat.setMetallicFactor(0.05);
      mat.setRoughnessFactor(0.04);
      mat.setAlphaMode('BLEND');
      mat.setDoubleSided(true);
      for (const ext of mat.listExtensions()) ext.dispose();
    } else if (cfg.glassMats.includes(nm)) {
      mat.setName('__HERO_GLASS__');
      mat.setBaseColorFactor([0.04, 0.07, 0.10, 0.90]);
      mat.setMetallicFactor(0.20);
      mat.setRoughnessFactor(0.04);
      mat.setAlphaMode('BLEND');
      mat.setDoubleSided(true);
      // KHR_materials_transmission kaldır (iç mekân olmadığı için koyu yansımalı cam daha gerçekçi ve hızlı!)
      for (const ext of mat.listExtensions()) ext.dispose();
    } else if (cfg.lightMats.includes(nm)) {
      mat.setName(`__HERO_LIGHT__${nm}`);
    }
  }

  // 3) Tüm dış sınırları dünya uzayında ölç, ölçekle, +Z ileri / y=0 zemin / x=0 merkez olarak fırınla!
  const allMin = [1e9, 1e9, 1e9], allMax = [-1e9, -1e9, -1e9];
  const nodeBoxes = new Map();
  for (const node of root.listNodes()) {
    const b = getMeshWorldBox(node);
    if (!b) continue;
    nodeBoxes.set(node, b);
    for (let k = 0; k < 3; k++) {
      if (b.min[k] < allMin[k]) allMin[k] = b.min[k];
      if (b.max[k] > allMax[k]) allMax[k] = b.max[k];
    }
  }
  const rawW = allMax[0] - allMin[0], rawH = allMax[1] - allMin[1], rawL = allMax[2] - allMin[2];
  const scale = cfg.targetL / rawL;
  const cx = (allMin[0] + allMax[0]) * 0.5;
  const gy = allMin[1];
  const cz = (allMin[2] + allMax[2]) * 0.5;

  // Her düğümün dünya matrisini doğrudan köşe koordinatlarına pişir (temiz hiyerarşi + sıfır ölçek karmaşası)
  const wheelClusters = []; // { cx, cy, cz, R, nodes: [] }
  for (const node of [...root.listNodes()]) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const wm = node.getWorldMatrix();
    const b = nodeBoxes.get(node);
    const isWheel = cfg.wheelRegex && cfg.wheelRegex.test(node.getName() || '');
    // Tekerlek düğümüyse aynı köşedeki lastik+jantı tek kümede topla
    let cluster = null;
    if (isWheel && b) {
      const wx = (b.ctr[0] - cx) * scale, wy = (b.ctr[1] - gy) * scale, wz = (b.ctr[2] - cz) * scale;
      cluster = wheelClusters.find((c) => Math.hypot(c.cx - wx, c.cz - wz) < 0.35);
      if (!cluster) {
        cluster = { cx: wx, cy: wy, cz: wz, R: ((b.size[1] + b.size[2]) * 0.25) * scale, nodes: [] };
        wheelClusters.push(cluster);
      }
      cluster.R = Math.max(cluster.R, (b.size[1] * 0.5) * scale);
      cluster.nodes.push({ node, wm });
      continue;
    }

    // Gövde mesh'inin köşelerini (x-cx)*s, (y-gy)*s, (z-cz)*s olarak fırınla (negatif ölçekte üçgen sarımını düzelt!)
    const negDet = mat4Det3(wm) < 0;
    const clonedMesh = mesh.clone();
    for (const prim of clonedMesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (pos) {
        const src = pos.getArray(), dst = new Float32Array(src.length);
        for (let i = 0; i < src.length; i += 3) {
          const [px, py, pz] = applyPt(wm, src[i], src[i + 1], src[i + 2]);
          dst[i] = (px - cx) * scale;
          dst[i + 1] = (py - gy) * scale;
          dst[i + 2] = (pz - cz) * scale;
        }
        prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(dst));
      }
      const nrm = prim.getAttribute('NORMAL');
      if (nrm) {
        const src = nrm.getArray(), dst = new Float32Array(src.length);
        for (let i = 0; i < src.length; i += 3) {
          const [nx, ny, nz] = applyNormal(wm, src[i], src[i + 1], src[i + 2], negDet);
          dst[i] = nx; dst[i + 1] = ny; dst[i + 2] = nz;
        }
        prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(dst));
      }
      if (negDet) flipWinding(doc, prim);
    }
    node.setMesh(clonedMesh);
  }

  // Temiz yeni sahne kökü oluştur (eski iç içe FBX dönüşümlerini tamamen kaldır!)
  const keepBodyNodes = [];
  for (const node of [...root.listNodes()]) {
    if (wheelClusters.some((c) => c.nodes.some((e) => e.node === node))) continue;
    if (node.getMesh()) {
      const nn = doc.createNode(node.getName() || 'BodyPart').setMesh(node.getMesh());
      keepBodyNodes.push(nn);
    }
  }

  const newWheelNodes = [];
  let wxAbs = rawW * scale * 0.42, wzF = rawL * scale * 0.30, wzR = -rawL * scale * 0.30, wR = 0.33;
  if (wheelClusters.length === 4) {
    wheelClusters.sort((a, b) => b.cz - a.cz);
    const fronts = wheelClusters.slice(0, 2).sort((a, b) => b.cx - a.cx);
    const rears = wheelClusters.slice(2, 4).sort((a, b) => b.cx - a.cx);
    const named = [['Wheel_FL', fronts[0]], ['Wheel_FR', fronts[1]], ['Wheel_RL', rears[0]], ['Wheel_RR', rears[1]]];
    wzF = (fronts[0].cz + fronts[1].cz) * 0.5;
    wzR = (rears[0].cz + rears[1].cz) * 0.5;
    wxAbs = Math.max(...wheelClusters.map((c) => Math.abs(c.cx)));
    wR = Math.max(...wheelClusters.map((c) => c.R));

    for (const [wName, cl] of named) {
      const wParent = doc.createNode(wName).setTranslation([+cl.cx.toFixed(4), +cl.cy.toFixed(4), +cl.cz.toFixed(4)]);
      for (const { node, wm } of cl.nodes) {
        const negDet = mat4Det3(wm) < 0;
        const cm = node.getMesh().clone();
        for (const prim of cm.listPrimitives()) {
          const pos = prim.getAttribute('POSITION');
          if (pos) {
            const src = pos.getArray(), dst = new Float32Array(src.length);
            for (let i = 0; i < src.length; i += 3) {
              const [px, py, pz] = applyPt(wm, src[i], src[i + 1], src[i + 2]);
              dst[i] = (px - cx) * scale - cl.cx;
              dst[i + 1] = (py - gy) * scale - cl.cy;
              dst[i + 2] = (pz - cz) * scale - cl.cz;
            }
            prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(dst));
          }
          const nrm = prim.getAttribute('NORMAL');
          if (nrm) {
            const src = nrm.getArray(), dst = new Float32Array(src.length);
            for (let i = 0; i < src.length; i += 3) {
              const [nx, ny, nz] = applyNormal(wm, src[i], src[i + 1], src[i + 2], negDet);
              dst[i] = nx; dst[i + 1] = ny; dst[i + 2] = nz;
            }
            prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(dst));
          }
          if (negDet) flipWinding(doc, prim);
        }
        wParent.addChild(doc.createNode(`${wName}_${node.getName()}`).setMesh(cm));
      }
      newWheelNodes.push(wParent);
    }
  }

  // Eski kök çocuklarını temizleyip yeni temiz gövde + tekerlek düğümlerini ekle
  for (const ch of [...scene.listChildren()]) scene.removeChild(ch);
  const bodyGrp = doc.createNode('HeroBody');
  for (const n of keepBodyNodes) bodyGrp.addChild(n);
  scene.addChild(bodyGrp);
  for (const wn of newWheelNodes) scene.addChild(wn);

  // 4) Tavan yüksekliğini (anteni hariç tutarak) boyalı kaportadan ölç + WebP + Quantize + Meshopt!
  await doc.transform(dedup(), prune());

  let roofH = 0;
  let curTris = 0;
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
    const idx = p.getIndices(), pos = p.getAttribute('POSITION');
    curTris += (idx ? idx.getCount() : pos ? pos.getCount() : 0) / 3;
    if (pos && p.getMaterial()?.getName() === '__HERO_PAINT__') {
      const a = pos.getArray();
      for (let i = 0; i < a.length; i += 3) {
        if (Math.abs(a[i]) < 0.45 && Math.abs(a[i + 2]) < 0.75 && a[i + 1] > roofH) roofH = a[i + 1];
      }
    }
  }
  if (roofH < rawH * scale * 0.6) roofH = rawH * scale;
  console.log(`  Exterior tris (factory-smooth, no destructive simplify): ${Math.round(curTris)} | roofH=${roofH.toFixed(3)}`);

  const transforms = [];
  if (root.listTextures().length > 0) {
    transforms.push(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 82 }));
  }
  transforms.push(
    dedup(),
    prune(),
    quantize(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' })
  );
  await doc.transform(...transforms);

  let finalTris = 0;
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
    const idx = p.getIndices(), pos = p.getAttribute('POSITION');
    finalTris += (idx ? idx.getCount() : pos ? pos.getCount() : 0) / 3;
  }

  const outPath = path.join(OUT_DIR, `${cfg.id}.glb`);
  await io.write(outPath, doc);
  const kb = Math.round(fs.statSync(outPath).size / 1024);
  const spec = {
    L: +(rawL * scale).toFixed(3),
    W: +(rawW * scale).toFixed(3),
    H: +(rawH * scale).toFixed(3),
    roofH: +roofH.toFixed(3),
    R: +wR.toFixed(3),
    wx: +wxAbs.toFixed(3),
    wz: [+wzF.toFixed(3), +wzR.toFixed(3)],
    hero: true,
  };
  console.log(`  SAVED ${cfg.id}.glb -> ${kb} KB | ${Math.round(finalTris)} tris | wheels=${newWheelNodes.length} | L=${spec.L} W=${spec.W} H=${spec.H} roofH=${spec.roofH}`);
  return spec;
}

const index = fs.existsSync(INDEX_PATH) ? JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8')) : {};
for (const cfg of HERO_CARS) {
  index[cfg.id] = await processCar(cfg);
}
fs.writeFileSync(INDEX_PATH, JSON.stringify(index, null, 2));
console.log('\nAll 5 hero cars imported and public/models/hq/index.json updated!');
