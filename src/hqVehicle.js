import * as THREE from 'three';
import { AAA_PROFILES } from './aaaProfiles.js';
import { makeAAAPlateTex } from './aaaVehicle.js';

// Gerçek yüksek kaliteli PBR sanatçı modelleri (public/models/hq/*.glb) için materyal & aksesuar yükseltici.
// Modelin gerçek kaporta kıvrımlarına, panjuruna, farlarına ve jantlarına DOKUNMAZ —
// yalnızca:
// 1) Body dokusunun alfa kanalındaki piksel-kusursuz boya maskesiyle (A=1 boyalı sac, A=0 panjur/krom/fitil)
//    gerçek clearcoat metalik boya renklendirmesi uygular (panjur, krom, egzoz, AO gölgeleri bozulmaz!),
// 2) Gerçek fotoğrafik Optics far/stop dokusuna gece ve fren parıltısı verir,
// 3) Gerçek camlara yüksek yansımalı otomotiv camı, jantlara PBR metalik parlaklık verir,
// 4) Yalnızca araç altı yumuşak temas gölgesi (AO) ve taksi/polis için tavan tepeliği/çakar barı ekler.

const cache = new Map();
function cached(k, fn) { if (!cache.has(k)) cache.set(k, fn()); return cache.get(k); }

function makeUnderShadowMat() {
  return cached('hqUnderShadow', () => {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 512;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 256, 512);
    const grd = g.createRadialGradient(128, 256, 20, 128, 256, 232);
    grd.addColorStop(0, 'rgba(0,0,0,0.84)');
    grd.addColorStop(0.55, 'rgba(0,0,0,0.62)');
    grd.addColorStop(0.84, 'rgba(0,0,0,0.20)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.save(); g.scale(0.58, 1.0); g.translate(92, 0);
    g.fillStyle = grd; g.fillRect(-100, 0, 500, 512); g.restore();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  });
}

function makeTaxiSignTex(variant = 'yellow') {
  return cached(`hqSign:${variant}`, () => {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 192;
    const g = c.getContext('2d');
    if (variant === 'turkuaz') {
      const grd = g.createLinearGradient(0, 0, 0, 192);
      grd.addColorStop(0, '#5ce1eb'); grd.addColorStop(0.5, '#1caab5'); grd.addColorStop(1, '#117e87');
      g.fillStyle = grd; g.fillRect(0, 0, 512, 192);
    } else if (variant === 'vip') {
      g.fillStyle = '#111215'; g.fillRect(0, 0, 512, 192);
    } else {
      const grd = g.createLinearGradient(0, 0, 0, 192);
      grd.addColorStop(0, '#ffe066'); grd.addColorStop(0.5, '#ffc82c'); grd.addColorStop(1, '#e5a412');
      g.fillStyle = grd; g.fillRect(0, 0, 512, 192);
    }
    const sq = 24, chk = variant === 'vip' ? '#e5b83b' : '#141414';
    for (let i = 0; i < Math.ceil(512 / sq); i++) {
      if (i % 2 === 0) { g.fillStyle = chk; g.fillRect(i * sq, 0, sq, 18); }
      if (i % 2 === 1) { g.fillStyle = chk; g.fillRect(i * sq, 174, sq, 18); }
    }
    g.strokeStyle = chk; g.lineWidth = 8; g.strokeRect(4, 4, 504, 184);
    g.fillStyle = variant === 'vip' ? '#f5cd53' : variant === 'turkuaz' ? '#ffffff' : '#111111';
    g.font = '900 104px "Segoe UI", Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(variant === 'vip' ? 'VIP TAKSİ' : 'TAKSİ', 248, 102);
    g.fillStyle = '#16a34a'; g.beginPath(); g.arc(470, 96, 13, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#111'; g.lineWidth = 3; g.stroke();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  });
}

// Boya maskeli (alpha=1 boya, alpha=0 panjur/krom/trim) yüksek kaliteli Physical Car Paint materyali
export function createHQBodyMaterial(origMat, paintHex = 0xf2b01e, instanced = false) {
  const uPaint = { value: new THREE.Color(paintHex) };
  const mat = instanced
    ? new THREE.MeshStandardMaterial({
        map: origMat.map || null,
        roughnessMap: origMat.roughnessMap || null,
        metalnessMap: origMat.metalnessMap || null,
        roughness: 0.92,
        metalness: 0.85,
        envMapIntensity: 1.55,
      })
    : new THREE.MeshPhysicalMaterial({
        map: origMat.map || null,
        roughnessMap: origMat.roughnessMap || null,
        metalnessMap: origMat.metalnessMap || null,
        roughness: 0.92,
        metalness: 0.85,
        clearcoat: 1.0,
        clearcoatRoughness: 0.045,
        envMapIntensity: 1.85,
      });

  if (mat.map) {
    mat.map.anisotropy = 8;
    mat.map.colorSpace = THREE.SRGBColorSpace;
  }

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uPaintColor = uPaint;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uPaintColor;
        float hqPaintMask;`
      )
      .replace(
        '#include <map_fragment>',
        `hqPaintMask = 0.0;
        #ifdef USE_MAP
          vec4 sampledDiffuseColor = texture2D( map, vMapUv );
          hqPaintMask = sampledDiffuseColor.a;
          vec3 targetCol = ${instanced ? 'vColor.rgb' : 'uPaintColor'};
          vec3 tinted = sampledDiffuseColor.rgb * targetCol;
          diffuseColor.rgb = mix(sampledDiffuseColor.rgb, tinted, hqPaintMask);
          diffuseColor.a = 1.0;
        #endif`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.16, hqPaintMask);`
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.34, hqPaintMask);`
      );
    if (instanced) {
      // InstancedMesh instanceColor'ı doğrudan diffuseColor ile çarpıp panjuru boyamasın — sadece hqPaintMask'te uygula!
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        ''
      );
    }
  };
  mat.customProgramCacheKey = () => (instanced ? 'hq_car_body_inst_v1' : 'hq_car_body_hero_v1');
  mat.userData.uPaintColor = uPaint;
  return mat;
}

export function upgradeHQVehicle({ type, color, root, chassis, model, wheels, spec }) {
  const profile = AAA_PROFILES[type] || AAA_PROFILES.egea;
  const paintHex = color ?? spec.colors?.[0] ?? 0xf2b01e;
  const created = [];
  const disposables = [];
  const track = (parent, obj) => { parent.add(obj); created.push(obj); return obj; };

  const bodyMats = [];
  const heroPaintMats = [];
  const opticsMats = [];
  const brakeGlow = [], posGlow = [];
  const isHero = Boolean(spec.hero);

  // Gerçek GLB materyallerini yüksek kaliteli fiziksel otomotiv materyallerine dönüştür
  const upgradeMeshMat = (m) => {
    const rawName = m.name || '';
    const name = rawName.toLowerCase();

    // 1) Stüdyo Hero Araçlar (egea_real, leon_real, polo_real, crafter_real, astra_real — iç mekânsız!)
    if (isHero) {
      if (rawName === '__HERO_PAINT__') {
        const nm = new THREE.MeshPhysicalMaterial({
          color: paintHex,
          normalMap: m.normalMap || null,
          roughness: 0.16,
          metalness: 0.28,
          clearcoat: 1.0,
          clearcoatRoughness: 0.045,
          envMapIntensity: 1.45,
          side: THREE.DoubleSide,
        });
        heroPaintMats.push(nm);
        disposables.push(nm);
        return nm;
      }
      if (rawName === '__HERO_BODY__') { // çok renkli kaporta (DS3): doku + alfada boya maskesi
        const nm = createHQBodyMaterial(m, paintHex, false);
        nm.roughness = 0.55; nm.metalness = 0.1;
        nm.side = THREE.DoubleSide;
        bodyMats.push(nm);
        disposables.push(nm);
        return nm;
      }
      if (rawName.startsWith('__HERO_GLOW__')) { // siyah zeminli ışıma kartı: yalnız yanınca görünür
        const nm = new THREE.MeshBasicMaterial({ map: m.map, blending: THREE.AdditiveBlending, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
        (rawName.endsWith('brake') ? brakeGlow : posGlow).push(nm);
        disposables.push(nm);
        return nm;
      }
      if (rawName === '__HERO_LENS__') {
        const nm = new THREE.MeshPhysicalMaterial({
          color: 0xf4f8ff,
          roughness: 0.04,
          metalness: 0.05,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          transparent: true,
          opacity: 0.22,
          depthWrite: false,
          envMapIntensity: 1.8,
          side: THREE.DoubleSide,
        });
        disposables.push(nm);
        return nm;
      }
      if (rawName === '__HERO_GLASS__') {
        const nm = new THREE.MeshPhysicalMaterial({
          color: 0x05090e,
          roughness: 0.03,
          metalness: 0.20,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          transparent: true,
          opacity: 0.90,
          envMapIntensity: 1.9,
          side: THREE.DoubleSide,
        });
        disposables.push(nm);
        return nm;
      }
      if (rawName.startsWith('__HERO_LIGHT__')) {
        const nm = m.clone();
        const isRearGlass = name.includes('faros_glass') || name.includes('tail') || name.includes('red');
        nm.emissive = nm.emissive || new THREE.Color(0xffffff);
        if (isRearGlass) {
          nm.color.setHex(0x881010);
          nm.emissive.setHex(0xd81810);
        } else if (nm.color && nm.color.r > nm.color.b * 1.4) {
          nm.emissive.setHex(0xff2210);
        } else {
          nm.emissive.setHex(0xeef5ff);
        }
        nm.emissiveIntensity = 0.22;
        nm.envMapIntensity = 1.8;
        opticsMats.push(nm);
        disposables.push(nm);
        return nm;
      }
      // Diğer tüm stüdyo materyalleri (krom, jant, lastik, fren diski, amblem) orijinal PBR haliyle korunsun!
      const nm = m.clone();
      if (nm.envMapIntensity !== undefined) nm.envMapIntensity = 1.6;
      if (nm.map) nm.map.anisotropy = 8;
      disposables.push(nm);
      return nm;
    }

    // 2) 10'lu PBR Araç Paketi (alfa kanalında boya maskesi)
    if (name.includes('body')) {
      const nm = createHQBodyMaterial(m, paintHex, false);
      bodyMats.push(nm);
      disposables.push(nm);
      return nm;
    }
    if (name.includes('glass')) {
      const nm = new THREE.MeshPhysicalMaterial({
        color: profile.glass?.tint ?? 0x070d14,
        roughness: 0.03,
        metalness: 0.18,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        transparent: true,
        opacity: Math.max(0.62, profile.glass?.op ?? 0.65),
        envMapIntensity: 2.1,
        side: THREE.DoubleSide,
      });
      disposables.push(nm);
      return nm;
    }
    if (name.includes('optics')) {
      const nm = new THREE.MeshPhysicalMaterial({
        map: m.map || null,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: m.map || null,
        emissiveIntensity: 0.25,
        roughness: 0.06,
        metalness: 0.20,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 2.0,
        side: THREE.DoubleSide,
      });
      if (nm.map) { nm.map.anisotropy = 8; nm.map.colorSpace = THREE.SRGBColorSpace; }
      opticsMats.push(nm);
      disposables.push(nm);
      return nm;
    }
    // Wheel (lastik + alaşım jant)
    const nm = new THREE.MeshStandardMaterial({
      map: m.map || null,
      roughnessMap: m.roughnessMap || null,
      metalnessMap: m.metalnessMap || null,
      roughness: 0.85,
      metalness: 0.80,
      envMapIntensity: 1.55,
    });
    if (nm.map) { nm.map.anisotropy = 8; nm.map.colorSpace = THREE.SRGBColorSpace; }
    disposables.push(nm);
    return nm;
  };

  const applyToTree = (obj) => {
    obj.traverse((o) => {
      if (!o.isMesh) return;
      const mn = (o.material?.name || '').toLowerCase();
      const isGlass = (o.name || '').toLowerCase().includes('glass') || mn.includes('glass') || mn.includes('lens') || mn.includes('glow');
      o.castShadow = !isGlass;
      o.receiveShadow = true;
      if (Array.isArray(o.material)) o.material = o.material.map(upgradeMeshMat);
      else if (o.material) o.material = upgradeMeshMat(o.material);
    });
  };
  applyToTree(model);
  for (const w of wheels) applyToTree(w.spin);

  // 1) Araç altı yumuşak temas gölgesi (asfalta sağlam oturma hissi)
  const underShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(spec.W * 1.18, spec.L * 1.06).rotateX(-Math.PI / 2),
    makeUnderShadowMat()
  );
  underShadow.position.set(0, 0.022, 0);
  underShadow.renderOrder = 1;
  track(root, underShadow);

  // 2) Tavan özel donanımları (yalnızca Taksi tepeliği ve Polis çakar barı — kaportaya kutu yapıştırma YOK!)
  const pianoMat = new THREE.MeshPhysicalMaterial({ color: 0x0b0c0f, roughness: 0.08, metalness: 0.15, clearcoat: 1.0 });
  const strobeRedMat = new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff1010, emissiveIntensity: 0.4, roughness: 0.1 });
  const strobeBlueMat = new THREE.MeshStandardMaterial({ color: 0x1a75ff, emissive: 0x0d6efd, emissiveIntensity: 0.4, roughness: 0.1 });
  disposables.push(pianoMat, strobeRedMat, strobeBlueMat);

  let signMatLocal = null;
  let hasStrobe = false;

  const roofY = (spec.roofH ?? spec.H) - 0.014;
  if (type === 'taxi' || type === 'turkuaz' || type === 'siyahtaksi') {
    const variant = type === 'turkuaz' ? 'turkuaz' : type === 'siyahtaksi' ? 'vip' : 'yellow';
    const sTex = makeTaxiSignTex(variant);
    signMatLocal = new THREE.MeshStandardMaterial({ map: sTex, emissiveMap: sTex, emissive: 0xffffff, emissiveIntensity: 0.25, roughness: 0.18 });
    disposables.push(signMatLocal);
    const signGrp = new THREE.Group();
    signGrp.position.set(0, roofY, -0.10);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.025, 0.22), pianoMat);
    base.position.y = 0.012; signGrp.add(base);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.155, 0.18), signMatLocal);
    body.position.y = 0.10; body.castShadow = true; signGrp.add(body);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.020, 0.14), pianoMat);
    cap.position.y = 0.185; signGrp.add(cap);
    track(chassis, signGrp);
  } else if (type === 'polis' || type === 'polissuv') {
    hasStrobe = true;
    const whiteMat = new THREE.MeshPhysicalMaterial({ color: 0xeff2f5, roughness: 0.2, clearcoat: 0.8 });
    disposables.push(whiteMat);
    const bar = new THREE.Group();
    bar.position.set(0, roofY, -0.08);
    bar.add(new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.036, 0.24), pianoMat));
    const rPod = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.075, 0.20), strobeRedMat);
    rPod.position.set(-0.34, 0.045, 0); bar.add(rPod);
    const bPod = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.075, 0.20), strobeBlueMat);
    bPod.position.set(0.34, 0.045, 0); bar.add(bPod);
    const mid = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.21), whiteMat);
    mid.position.set(0, 0.046, 0); bar.add(mid);
    track(chassis, bar);
  }

  // 3) İnce kabartmalı TR plaka (tampon ön & arka merkezine sıfır)
  const isPol = type === 'polis' || type === 'polissuv';
  const extraPlates = { polo: '34 PL 2021', astra: '34 OP 2012', crafter: '34 CR 2024', ds3: '34 DS 2011' };
  const plateText = extraPlates[type] || profile.plate;
  const plateMat = new THREE.MeshStandardMaterial({ map: makeAAAPlateTex(plateText, isPol ? 'police' : 'tr'), roughness: 0.30, metalness: 0.12 });
  disposables.push(plateMat);
  const fz = spec.L * 0.5;
  const fPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.11), plateMat);
  fPlate.position.set(0, spec.plateF?.[0] ?? Math.min(0.48, spec.H * 0.30), (spec.plateF?.[1] ?? fz) + 0.008);
  track(chassis, fPlate);
  const rPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.11), plateMat);
  rPlate.position.set(0, spec.plateR?.[0] ?? Math.min(0.62, spec.H * 0.42), (spec.plateR?.[1] ?? -fz) - 0.008);
  rPlate.rotation.y = Math.PI;
  track(chassis, rPlate);

  let strobeT = 0;
  return {
    objects: created,
    setColor(hex) {
      for (const bm of bodyMats) bm.userData.uPaintColor.value.setHex(hex);
      for (const hm of heroPaintMats) hm.color.setHex(hex);
    },
    update(steerAngle, brakeOn, headPower, dt = 0.016) {
      const optGlow = brakeOn ? 1.55 : headPower > 0 ? 1.15 : 0.18;
      for (const om of opticsMats) om.emissiveIntensity = optGlow;
      for (const g of brakeGlow) g.opacity = brakeOn ? 1 : 0;
      for (const g of posGlow) g.opacity = headPower > 0 ? 0.9 : 0.15;
      if (signMatLocal) signMatLocal.emissiveIntensity = headPower > 0 ? 1.1 : 0.22;
      if (hasStrobe) {
        strobeT += dt;
        const ph = Math.floor(strobeT * 8.5) % 4;
        strobeRedMat.emissiveIntensity = (ph === 0 || ph === 1) ? 4.8 : 0.35;
        strobeBlueMat.emissiveIntensity = (ph === 2 || ph === 3) ? 4.8 : 0.35;
      }
    },
    setVisible(on) {
      for (const o of created) o.visible = on;
    },
    dispose() {
      for (const o of created) o.removeFromParent();
      for (const d of disposables) d.dispose();
    },
  };
}
