import * as THREE from 'three';
import { AAA_PROFILES } from './aaaProfiles.js';

// AAA Araç Vitrin Motoru — Oyundaki TÜM 34 araç için gerçeklerine birebir yakın AAA yükseltme
// Her araç: marka panjuru & 3D arması, LED projektör & marka DRL imzası, füme LED stop / boydan boya ışık barı,
// 7 farklı gerçekçi jant tasarımı + delikli fren diski + sabit 3D fren kaliperi + tam kapalı iç davlumbaz,
// kabartmalı TR plakalar, kapıyla açılan 3D ayna/kapı kolu/kaplama, animasyonlu polis/ambulans çakarları,
// İETT / Dolmuş ışıklı hat tabelaları ve camdan görünen 3D iç mekân.

// ---------- Prosedürel Yüksek Çözünürlüklü Dokular (Önbellekli) ----------
const texCache = new Map();
function cachedTex(key, builder) {
  if (!texCache.has(key)) texCache.set(key, builder());
  return texCache.get(key);
}

// Kabartmalı Türk plakası (512×128) — resmi polis plakasında mavi zemin destekli
export function makeAAAPlateTex(text = '34 T 2026', style = 'tr') {
  return cachedTex(`plate:${style}:${text}`, () => {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    const isPol = style === 'police';
    g.fillStyle = '#121316'; g.fillRect(0, 0, 512, 128);
    g.fillStyle = isPol ? '#0f47a1' : '#f2f3f5'; g.fillRect(8, 8, 496, 112);
    g.strokeStyle = isPol ? '#e8eef7' : '#141518'; g.lineWidth = 5; g.strokeRect(12, 12, 488, 104);
    g.fillStyle = '#0d47a1'; g.fillRect(14, 14, 54, 100);
    g.fillStyle = '#ffffff'; g.font = 'bold 28px Arial, sans-serif'; g.textAlign = 'center';
    g.fillText('TR', 41, 98);
    g.font = '900 70px "Segoe UI", Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillText(text, 289, 69);
    g.fillStyle = isPol ? '#ffffff' : '#111214'; g.fillText(text, 287, 66);
    for (const vx of [92, 474]) {
      g.fillStyle = '#b6bcc4'; g.beginPath(); g.arc(vx, 64, 5, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#555'; g.lineWidth = 1.5; g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  });
}

// Marka arma dokuları (256×256 yuvarlak/kalkan/yazı)
function makeBrandEmblemTex(kind) {
  return cachedTex(`emb:${kind}`, () => {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 256, 256);
    if (kind === 'bmw') {
      g.fillStyle = '#111215'; g.beginPath(); g.arc(128, 128, 122, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#d8dee6'; g.lineWidth = 10; g.stroke();
      const r = 78;
      g.fillStyle = '#1d75c8';
      g.beginPath(); g.moveTo(128, 128); g.arc(128, 128, r, Math.PI, Math.PI * 1.5); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(128, 128); g.arc(128, 128, r, 0, Math.PI * 0.5); g.closePath(); g.fill();
      g.fillStyle = '#f4f6f8';
      g.beginPath(); g.moveTo(128, 128); g.arc(128, 128, r, Math.PI * 1.5, Math.PI * 2); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(128, 128); g.arc(128, 128, r, Math.PI * 0.5, Math.PI); g.closePath(); g.fill();
      g.strokeStyle = '#d8dee6'; g.lineWidth = 6; g.beginPath(); g.arc(128, 128, r, 0, Math.PI * 2); g.stroke();
    } else if (kind === 'vw') {
      g.fillStyle = '#111419'; g.beginPath(); g.arc(128, 128, 118, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#e5ebf2'; g.lineWidth = 16; g.stroke();
      g.strokeStyle = '#e5ebf2'; g.lineWidth = 16; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(64, 58); g.lineTo(128, 140); g.lineTo(192, 58); g.stroke();
      g.beginPath(); g.moveTo(54, 110); g.lineTo(96, 200); g.lineTo(128, 142); g.lineTo(160, 200); g.lineTo(202, 110); g.stroke();
    } else if (kind === 'ford') {
      g.fillStyle = '#0d3f8f'; g.beginPath(); g.ellipse(128, 128, 120, 62, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#e2e8f0'; g.lineWidth = 10; g.stroke();
      g.fillStyle = '#ffffff'; g.font = 'italic 900 72px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('Ford', 128, 132);
    } else if (kind === 'toyota') {
      g.fillStyle = '#111317'; g.beginPath(); g.ellipse(128, 128, 116, 78, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#e2e8f0'; g.lineWidth = 12;
      g.beginPath(); g.ellipse(128, 128, 108, 70, 0, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.ellipse(128, 106, 70, 26, 0, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.ellipse(128, 130, 30, 62, 0, 0, Math.PI * 2); g.stroke();
    } else if (kind === 'honda') {
      g.fillStyle = '#15181e'; g.fillRect(28, 42, 200, 172);
      g.strokeStyle = '#e5ebf2'; g.lineWidth = 14; g.strokeRect(32, 46, 192, 164);
      g.fillStyle = '#e5ebf2'; g.font = '900 132px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('H', 128, 134);
    } else if (kind === 'skoda') {
      g.fillStyle = '#15191c'; g.beginPath(); g.arc(128, 128, 116, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#e2e8f0'; g.lineWidth = 14; g.stroke();
      g.fillStyle = '#38b54a'; g.beginPath(); g.moveTo(56, 148); g.lineTo(188, 92); g.lineTo(154, 152); g.lineTo(192, 168); g.lineTo(94, 168); g.closePath(); g.fill();
    } else if (kind === 'seat') {
      g.strokeStyle = '#e5ebf2'; g.lineWidth = 22; g.lineCap = 'round';
      g.beginPath(); g.moveTo(190, 68); g.lineTo(82, 68); g.lineTo(68, 112); g.lineTo(188, 138); g.lineTo(174, 188); g.lineTo(66, 188); g.stroke();
    } else if (kind === 'nissan') {
      g.strokeStyle = '#e5ebf2'; g.lineWidth = 14;
      g.beginPath(); g.arc(128, 128, 96, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#111418'; g.fillRect(20, 102, 216, 52);
      g.strokeRect(20, 102, 216, 52);
      g.fillStyle = '#e5ebf2'; g.font = '900 38px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('NISSAN', 128, 129);
    } else if (kind === 'hyundai') {
      g.fillStyle = '#12151a'; g.beginPath(); g.ellipse(128, 128, 116, 68, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#e2e8f0'; g.lineWidth = 12; g.stroke();
      g.fillStyle = '#e2e8f0'; g.font = 'italic 900 94px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('H', 128, 132);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  });
}

// Yazılı metalik arma şeridi (RANGE ROVER, FORD vb.)
function makeTextPlaqueTex(text, fg = '#e8edf2', bg = 'transparent', fontPx = 68) {
  return cachedTex(`plaque:${text}:${fg}:${bg}`, () => {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 96;
    const g = c.getContext('2d');
    if (bg !== 'transparent') { g.fillStyle = bg; g.fillRect(0, 0, 512, 96); } else g.clearRect(0, 0, 512, 96);
    g.fillStyle = fg;
    g.font = `900 ${fontPx}px "Segoe UI", Arial, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 256, 50);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  });
}

// Işıklı Taksi Tepeliği (Sarı / Turkuaz / VIP Siyah-Altın)
function makeAAATaxiSignTex(variant = 'yellow') {
  return cachedTex(`taxisign:${variant}`, () => {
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
    const sq = 24;
    const chk = variant === 'vip' ? '#e5b83b' : '#141414';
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

// Yan kapı & gövde özel kaplama dokuları (Taksi, Turkuaz, VIP, Polis, Ambulans, Dolmuş, İETT)
function makeLiveryTex(kind, plateText = '', isFront = true) {
  return cachedTex(`liv:${kind}:${plateText}:${isFront ? 1 : 0}`, () => {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 160;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 512, 160);

    if (kind === 'taxiYellow' || kind === 'taxiTurkuaz' || kind === 'taxiVip') {
      const sq = 32;
      const c1 = kind === 'taxiVip' ? '#d4a72c' : '#121316';
      const c2 = kind === 'taxiYellow' ? '#f4b41a' : kind === 'taxiTurkuaz' ? '#ffffff' : '#121316';
      for (let i = 0; i < 16; i++) {
        g.fillStyle = i % 2 === 0 ? c1 : c2; g.fillRect(i * sq, 16, sq, 26);
        g.fillStyle = i % 2 === 1 ? c1 : c2; g.fillRect(i * sq, 42, sq, 26);
      }
      g.fillStyle = c1; g.fillRect(0, 12, 512, 4); g.fillRect(0, 68, 512, 4);
      if (isFront && plateText) {
        g.fillStyle = kind === 'taxiVip' ? '#f0c850' : kind === 'taxiTurkuaz' ? '#ffffff' : '#121316';
        g.font = '900 42px "Segoe UI", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(plateText, 256, 114);
      }
    } else if (kind === 'polis') {
      // Türk Polisi Mavi-Beyaz Battenburg dama + POLİS 112
      const sq = 32;
      for (let i = 0; i < 16; i++) {
        g.fillStyle = i % 2 === 0 ? '#0d4ea6' : '#f4f7fb'; g.fillRect(i * sq, 10, sq, 24);
        g.fillStyle = i % 2 === 1 ? '#0d4ea6' : '#f4f7fb'; g.fillRect(i * sq, 34, sq, 24);
      }
      g.fillStyle = '#0a3a82'; g.fillRect(0, 60, 512, 68);
      g.fillStyle = '#ffffff'; g.font = '900 54px "Segoe UI", Arial, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(isFront ? 'POLİS' : '112 ACİL', 256, 95);
      g.fillStyle = '#0d4ea6'; g.fillRect(0, 130, 512, 10);
    } else if (kind === 'ambulans') {
      // 112 Sağlık Bakanlığı kırmızı kuşak + Hilal + 112 ACİL AMBULANS
      g.fillStyle = '#d91a21'; g.fillRect(0, 14, 512, 44);
      g.fillStyle = '#ffffff'; g.font = '900 32px "Segoe UI", Arial, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('T.C. SAĞLIK BAKANLIĞI · 112', 256, 37);
      // Kırmızı hilal (sol)
      g.fillStyle = '#d91a21';
      g.beginPath(); g.arc(64, 108, 34, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#f6f6f4';
      g.beginPath(); g.arc(76, 108, 28, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#d91a21'; g.font = '900 54px "Segoe UI", Arial, sans-serif';
      g.textAlign = 'left'; g.fillText('AMBULANS', 118, 110);
      g.fillStyle = '#0d4ea6'; g.fillRect(0, 148, 512, 10);
    } else if (kind === 'dolmus') {
      // Sarı Dolmuş siyah-beyaz şerit + DOLMUŞ
      const sq = 32;
      for (let i = 0; i < 16; i++) {
        g.fillStyle = i % 2 === 0 ? '#111215' : '#ffffff'; g.fillRect(i * sq, 18, sq, 28);
      }
      g.fillStyle = '#111215'; g.fillRect(0, 46, 512, 54);
      g.fillStyle = '#ffd54f'; g.font = '900 40px "Segoe UI", Arial, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(`DOLMUŞ · ${plateText}`, 256, 74);
    } else if (kind === 'iett') {
      // İETT İstanbul kurumsal şerit
      g.fillStyle = '#ffffff'; g.fillRect(0, 18, 512, 58);
      g.fillStyle = '#d71920'; g.fillRect(0, 76, 512, 18);
      g.fillStyle = '#15181e'; g.font = '900 46px "Segoe UI", Arial, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('İETT · İSTANBUL', 256, 48);
    }

    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  });
}

// Işıklı LED hat / güzergâh tabelası (İETT Otobüsü & Sarı Dolmuş)
function makeLedBoardTex(line1, line2, fg = '#ffb300', bg = '#08090b') {
  return cachedTex(`ledboard:${line1}:${line2}:${fg}`, () => {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, 512, 128);
    g.strokeStyle = '#242830'; g.lineWidth = 6; g.strokeRect(3, 3, 506, 122);
    g.fillStyle = fg;
    g.font = '900 50px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(line1, 256, 46);
    g.font = 'bold 30px sans-serif';
    g.fillText(line2, 256, 94);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  });
}

// Kamyon arka kırmızı-beyaz reflektif uyarı bandı
function makeChevronTex() {
  return cachedTex('chevron', () => {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#f4f6f8'; g.fillRect(0, 0, 512, 64);
    g.fillStyle = '#d91a21';
    for (let x = -64; x < 576; x += 64) {
      g.beginPath(); g.moveTo(x, 64); g.lineTo(x + 32, 64); g.lineTo(x + 64, 0); g.lineTo(x + 32, 0); g.closePath(); g.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

// Delikli fırçalanmış çelik fren diski (256×256)
function makeBrakeRotorTex() {
  return cachedTex('rotor', () => {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#7e848c'; g.fillRect(0, 0, 256, 256);
    for (let r = 42; r < 122; r += 2) {
      g.strokeStyle = r % 4 === 0 ? 'rgba(255,255,255,0.18)' : 'rgba(20,24,28,0.22)';
      g.lineWidth = 1.2; g.beginPath(); g.arc(128, 128, r, 0, Math.PI * 2); g.stroke();
    }
    g.fillStyle = '#1d2024';
    for (let a = 0; a < 12; a++) {
      const baseA = (a / 12) * Math.PI * 2;
      for (let k = 0; k < 3; k++) {
        const rr = 64 + k * 20, ang = baseA + k * 0.14;
        g.beginPath(); g.arc(128 + Math.cos(ang) * rr, 128 + Math.sin(ang) * rr, 3.5, 0, Math.PI * 2); g.fill();
      }
    }
    g.fillStyle = '#2c3036'; g.beginPath(); g.arc(128, 128, 46, 0, Math.PI * 2); g.fill();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

// Lastik sırtı + yanak dokusu (256×256) — gerçekçi koyu grafit kauçuk
function makeTireTreadTex() {
  return cachedTex('tread', () => {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#32363c'; g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#141619';
    for (const x of [48, 98, 158, 208]) g.fillRect(x - 6, 0, 12, 256);
    g.strokeStyle = '#181b1f'; g.lineWidth = 5;
    for (let y = 0; y < 256; y += 22) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(44, y + 12); g.stroke();
      g.beginPath(); g.moveTo(256, y); g.lineTo(212, y + 12); g.stroke();
      g.beginPath(); g.moveTo(106, y); g.lineTo(150, y + 10); g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 5);
    return t;
  });
}

// Araç altı yumuşak temas gölgesi (Ambient Occlusion Shadow Plane)
function makeUnderShadowTex() {
  return cachedTex('underShadow', () => {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 512;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 256, 512);
    const grd = g.createRadialGradient(128, 256, 20, 128, 256, 230);
    grd.addColorStop(0, 'rgba(0,0,0,0.82)');
    grd.addColorStop(0.55, 'rgba(0,0,0,0.62)');
    grd.addColorStop(0.82, 'rgba(0,0,0,0.22)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.save(); g.scale(0.56, 1.0); g.translate(100, 0);
    g.fillStyle = grd; g.fillRect(-100, 0, 500, 512); g.restore();
    for (const [tx, ty] of [[56, 118], [200, 118], [56, 392], [200, 392]]) {
      const wg = g.createRadialGradient(tx, ty, 4, tx, ty, 38);
      wg.addColorStop(0, 'rgba(0,0,0,0.75)'); wg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = wg; g.fillRect(tx - 40, ty - 40, 80, 80);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

// ---------- Ortak AAA Materyal Kit'i ----------
let sharedKit = null;
const caliperMats = new Map();
function getCaliperMat(hex) {
  if (!caliperMats.has(hex)) {
    caliperMats.set(hex, new THREE.MeshPhysicalMaterial({ color: hex, metalness: 0.42, roughness: 0.25, clearcoat: 0.85 }));
  }
  return caliperMats.get(hex);
}

function getKit() {
  if (sharedKit) return sharedKit;
  const rotorTex = makeBrakeRotorTex();
  const treadTex = makeTireTreadTex();
  sharedKit = {
    chrome: new THREE.MeshPhysicalMaterial({ color: 0xe8edf2, metalness: 0.96, roughness: 0.08, clearcoat: 0.5, envMapIntensity: 2.0 }),
    satinSilver: new THREE.MeshPhysicalMaterial({ color: 0xc2c9d1, metalness: 0.78, roughness: 0.24, clearcoat: 0.4, envMapIntensity: 1.5 }),
    piano: new THREE.MeshPhysicalMaterial({ color: 0x0b0c0f, metalness: 0.15, roughness: 0.08, clearcoat: 1.0, clearcoatRoughness: 0.05, envMapIntensity: 1.6 }),
    carbon: new THREE.MeshPhysicalMaterial({ color: 0x16181c, metalness: 0.35, roughness: 0.22, clearcoat: 0.95, clearcoatRoughness: 0.08, envMapIntensity: 1.7 }),
    plastic: new THREE.MeshStandardMaterial({ color: 0x1a1c20, metalness: 0.05, roughness: 0.78 }),
    tire: new THREE.MeshStandardMaterial({ color: 0xb8bec6, map: treadTex, bumpMap: treadTex, bumpScale: 0.018, metalness: 0.03, roughness: 0.78 }),
    wheelWell: new THREE.MeshStandardMaterial({ color: 0x0a0b0d, roughness: 0.96, side: THREE.DoubleSide }),
    rimAlloy: new THREE.MeshPhysicalMaterial({ color: 0xdbe0e6, metalness: 0.92, roughness: 0.14, clearcoat: 0.8, envMapIntensity: 1.9 }),
    rimGunmetal: new THREE.MeshPhysicalMaterial({ color: 0x3b4048, metalness: 0.86, roughness: 0.22, clearcoat: 0.65, envMapIntensity: 1.7 }),
    rimGold: new THREE.MeshPhysicalMaterial({ color: 0xc9a857, metalness: 0.90, roughness: 0.18, clearcoat: 0.75, envMapIntensity: 1.85 }),
    rimSteel: new THREE.MeshStandardMaterial({ color: 0xb0b6be, metalness: 0.72, roughness: 0.34 }),
    rimDark: new THREE.MeshStandardMaterial({ color: 0x1a1d22, metalness: 0.65, roughness: 0.34 }),
    rotor: new THREE.MeshStandardMaterial({ map: rotorTex, metalness: 0.86, roughness: 0.28 }),
    caliperRed: getCaliperMat(0xc81e1a),
    lensGlass: new THREE.MeshPhysicalMaterial({ color: 0xdff2ff, roughness: 0.03, metalness: 0.05, transparent: true, opacity: 0.34, clearcoat: 1.0, envMapIntensity: 2.2 }),
    exhaustDark: new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.95 }),
    seatFabric: new THREE.MeshStandardMaterial({ color: 0x1e2024, roughness: 0.92 }),
    seatLeather: new THREE.MeshStandardMaterial({ color: 0x26201c, roughness: 0.52, metalness: 0.05 }),
    seatSportRed: new THREE.MeshStandardMaterial({ color: 0xa81818, roughness: 0.70 }),
    seatAccent: new THREE.MeshStandardMaterial({ color: 0xd9a116, roughness: 0.72 }),
    seatBusBlue: new THREE.MeshStandardMaterial({ color: 0x1e4d8c, roughness: 0.88 }),
    dashDark: new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.76 }),
    mirrorGlass: new THREE.MeshPhysicalMaterial({ color: 0xcfdbe6, metalness: 0.95, roughness: 0.04, envMapIntensity: 2.2 }),
    amberLed: new THREE.MeshStandardMaterial({ color: 0xffa61a, emissive: 0xff8c00, emissiveIntensity: 0.7, roughness: 0.2 }),
    redStripe: new THREE.MeshStandardMaterial({ color: 0xd91a21, roughness: 0.25, metalness: 0.2 }),
    whiteGloss: new THREE.MeshPhysicalMaterial({ color: 0xeff2f5, roughness: 0.22, metalness: 0.1, clearcoat: 0.8 }),
    chevronMat: new THREE.MeshStandardMaterial({ map: makeChevronTex(), roughness: 0.35 }),
    underShadowMat: new THREE.MeshBasicMaterial({
      map: makeUnderShadowTex(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
  };
  return sharedKit;
}

// ---------- GLB Modelin Gerçek YEREL Sınırlarını Milimetrik Ölç (Dünya konumundan bağımsız!) ----------
function measureBounds(model, spec) {
  const bPaint = new THREE.Box3(), bAll = new THREE.Box3(), bGlass = new THREE.Box3(), bHead = new THREE.Box3(), bTail = new THREE.Box3();
  const tmpBox = new THREE.Box3();
  const relMat = new THREE.Matrix4();
  model.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    if (/^Door_/.test(o.parent?.name || '') || /^Wheel_/.test(o.parent?.name || '')) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    // Yalnızca `model` içindeki yerel dönüşümleri uygula (chassis/root dünya konumunu ASLA katma!)
    relMat.identity();
    let cur = o;
    const chain = [];
    while (cur && cur !== model) { chain.push(cur); cur = cur.parent; }
    for (let i = chain.length - 1; i >= 0; i--) {
      chain[i].updateMatrix();
      relMat.multiply(chain[i].matrix);
    }
    tmpBox.copy(o.geometry.boundingBox).applyMatrix4(relMat);
    if (tmpBox.isEmpty()) return;
    bAll.union(tmpBox);
    const cls = o.name.split('_').pop();
    if (cls === 'paint') bPaint.union(tmpBox);
    else if (cls === 'glass') bGlass.union(tmpBox);
    else if (cls === 'head') bHead.union(tmpBox);
    else if (cls === 'tail') bTail.union(tmpBox);
  });
  const base = bAll.isEmpty() ? new THREE.Box3(new THREE.Vector3(-spec.W / 2, 0.2, -spec.L / 2), new THREE.Vector3(spec.W / 2, spec.H, spec.L / 2)) : bAll;
  const frontZ = Number.isFinite(base.max.z) ? base.max.z : spec.L / 2;
  const rearZ = Number.isFinite(base.min.z) ? base.min.z : -spec.L / 2;
  const halfW = Math.min(spec.W / 2, Math.max(Math.abs(base.min.x), Math.abs(base.max.x))) || spec.W / 2;
  const paintMaxY = bPaint.isEmpty() ? spec.H : bPaint.max.y;
  const glassMaxY = bGlass.isEmpty() ? spec.H : bGlass.max.y;
  const roofY = Math.min(spec.H, Math.max(paintMaxY, glassMaxY));
  const minY = bPaint.isEmpty() ? 0.22 : bPaint.min.y;
  const headX = !bHead.isEmpty() ? Math.min(halfW * 0.84, Math.max(Math.abs(bHead.min.x), Math.abs(bHead.max.x)) * 0.78) : halfW * 0.66;
  const tailX = !bTail.isEmpty() ? Math.min(halfW * 0.84, Math.max(Math.abs(bTail.min.x), Math.abs(bTail.max.x)) * 0.76) : halfW * 0.68;
  const glassMinZ = bGlass.isEmpty() ? rearZ * 0.72 : bGlass.min.z;
  const glassMaxZ = bGlass.isEmpty() ? frontZ * 0.42 : bGlass.max.z;
  const glassMinY = bGlass.isEmpty() ? roofY * 0.62 : bGlass.min.y;
  return { frontZ, rearZ, halfW, W: halfW * 2, L: frontZ - rearZ, minY, roofY, glassMinZ, glassMaxZ, glassMinY, headX, tailX };
}

// ---------- 7 Farklı AAA 3D Tekerlek Tasarımı (Dönen Lastik+Jant+Rotor + SABİT Kaliper) ----------
function buildAAAWheel(style, isLeft, isFront, R = 0.34, W = 0.225, caliperHex = 0xc81e1a) {
  const K = getKit();
  const side = isLeft ? 1 : -1;
  const spinGroup = new THREE.Group();
  const staticGroup = new THREE.Group();

  const rimRatio = style === 'commercial' ? 0.54 : style === 'offroad6' ? 0.56 : style === 'forgedSuper' ? 0.68 : style === 'turbine' ? 0.64 : 0.60;
  const rInner = R * rimRatio;
  const hw = W * 0.5;

  // 1) Bombe yanaklı dişli lastik profili
  const pts = [
    new THREE.Vector2(rInner, -hw * 0.88),
    new THREE.Vector2(rInner + 0.025, -hw * 0.98),
    new THREE.Vector2(R * 0.84, -hw * 1.03),
    new THREE.Vector2(R * 0.96, -hw * 0.95),
    new THREE.Vector2(R, -hw * 0.82),
    new THREE.Vector2(R, hw * 0.82),
    new THREE.Vector2(R * 0.96, hw * 0.95),
    new THREE.Vector2(R * 0.84, hw * 1.03),
    new THREE.Vector2(rInner + 0.025, hw * 0.98),
    new THREE.Vector2(rInner, hw * 0.88),
  ];
  const tireGeo = new THREE.LatheGeometry(pts, 30);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, K.tire);
  tire.castShadow = true;
  tire.receiveShadow = true;
  spinGroup.add(tire);

  // 2) Jant dış çemberi & koyu iç tambur
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(rInner * 0.98, rInner * 0.98, W * 0.82, 26, 1, true).rotateZ(Math.PI / 2), K.rimDark);
  spinGroup.add(barrel);

  const lipMat = style === 'commercial' ? K.rimSteel : style === 'forgedSuper' ? K.rimGold : style === 'offroad6' ? K.rimGunmetal : K.rimAlloy;
  const lip = new THREE.Mesh(new THREE.TorusGeometry(rInner * 0.98, R * 0.036, 10, 30).rotateY(Math.PI / 2), lipMat);
  lip.position.x = side * (hw * 0.80);
  spinGroup.add(lip);

  const faceX = side * (hw * 0.70);

  // 3) Tasarıma göre jant kolları
  if (style === 'commercial') {
    // Ağır ticari / İETT / Kamyonet derin çelik jant + 8 delikli disk + çıkıntılı göbek
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(rInner * 0.94, rInner * 0.65, W * 0.24, 24).rotateZ(Math.PI / 2), K.rimSteel);
    dish.position.x = faceX - side * (hw * 0.22);
    spinGroup.add(dish);
    const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(rInner * 0.36, rInner * 0.42, W * 0.30, 18).rotateZ(Math.PI / 2), K.rimGunmetal);
    hubCap.position.x = faceX - side * 0.01;
    spinGroup.add(hubCap);
    const holeGeo = new THREE.CylinderGeometry(rInner * 0.11, rInner * 0.11, 0.03, 10).rotateZ(Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const hole = new THREE.Mesh(holeGeo, K.exhaustDark);
      hole.position.set(faceX - side * 0.02, Math.cos(a) * rInner * 0.66, Math.sin(a) * rInner * 0.66);
      spinGroup.add(hole);
    }
    const lugGeo = new THREE.CylinderGeometry(0.010, 0.010, 0.026, 6).rotateZ(Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const lug = new THREE.Mesh(lugGeo, K.chrome);
      lug.position.set(faceX + side * 0.01, Math.cos(a) * rInner * 0.32, Math.sin(a) * rInner * 0.32);
      spinGroup.add(lug);
    }
  } else if (style === 'turbine') {
    // Mercedes / Range Rover / Togg 15-kollu lüks türbin alaşım
    const spGeo = new THREE.BoxGeometry(0.014, rInner * 0.84, 0.013);
    for (let i = 0; i < 15; i++) {
      const a = (i / 15) * Math.PI * 2;
      const pvt = new THREE.Group();
      pvt.position.set(faceX - side * 0.01, 0, 0);
      pvt.rotation.x = a;
      const m = new THREE.Mesh(spGeo, i % 3 === 0 ? K.rimAlloy : K.rimGunmetal);
      m.position.set(0, rInner * 0.50, 0.015);
      m.rotation.z = side * -0.06;
      pvt.add(m);
      spinGroup.add(pvt);
    }
  } else if (style === 'blade5') {
    // Tucson / Qashqai / Captur / Clio / i20 5-bıçaklı çift renkli modern alaşım
    const bGeo = new THREE.BoxGeometry(0.018, rInner * 0.82, 0.044);
    const inGeo = new THREE.BoxGeometry(0.022, rInner * 0.78, 0.020);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const pvt = new THREE.Group();
      pvt.position.set(faceX - side * 0.01, 0, 0);
      pvt.rotation.x = a;
      const b = new THREE.Mesh(bGeo, K.piano);
      b.position.set(0, rInner * 0.49, 0);
      const face = new THREE.Mesh(inGeo, K.rimAlloy);
      face.position.set(side * 0.004, rInner * 0.50, 0.014);
      pvt.add(b, face);
      spinGroup.add(pvt);
    }
  } else if (style === 'offroad6') {
    // Duster / Ranger / Polis SUV 6 kalın arazi kolu
    const sGeo = new THREE.BoxGeometry(0.024, rInner * 0.82, 0.036);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const pvt = new THREE.Group();
      pvt.position.set(faceX - side * 0.016, 0, 0);
      pvt.rotation.x = a;
      const m = new THREE.Mesh(sGeo, K.rimGunmetal);
      m.position.set(0, rInner * 0.49, 0);
      m.rotation.z = side * -0.10;
      pvt.add(m);
      spinGroup.add(pvt);
    }
  } else if (style === 'forgedSuper') {
    // Süper Spor 5×2 ultra-ince dövme altın/antrasit Y-kollar + kırmızı merkez kilit somunu
    const spGeo = new THREE.BoxGeometry(0.014, rInner * 0.84, 0.013);
    for (let i = 0; i < 5; i++) {
      const baseA = (i / 5) * Math.PI * 2;
      for (const spread of [-0.18, 0.18]) {
        const pvt = new THREE.Group();
        pvt.position.set(faceX - side * 0.01, 0, 0);
        pvt.rotation.x = baseA + spread;
        const m = new THREE.Mesh(spGeo, K.rimGold);
        m.position.set(0, rInner * 0.52, spread * 0.07);
        m.rotation.z = side * -0.11;
        pvt.add(m);
        spinGroup.add(pvt);
      }
    }
    // Yarış merkez kilidi (center-lock)
    const lock = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.046, 0.04, 6).rotateZ(Math.PI / 2), K.caliperRed);
    lock.position.x = faceX + side * 0.005;
    spinGroup.add(lock);
  } else {
    // diamond10 (Egea/Taksi/Passat/Corolla) veya ySport (BMW/Golf/Leon/Civic/Coupe)
    const isY = style === 'ySport';
    const spGeo = new THREE.BoxGeometry(0.016, rInner * 0.82, isY ? 0.015 : 0.018);
    const dkGeo = new THREE.BoxGeometry(0.012, rInner * 0.76, 0.012);
    const spMat = isY ? K.rimAlloy : K.rimAlloy;
    for (let i = 0; i < 5; i++) {
      const baseA = (i / 5) * Math.PI * 2;
      for (const spread of isY ? [-0.18, 0.18] : [-0.14, 0.14]) {
        const pvt = new THREE.Group();
        pvt.position.set(faceX - side * 0.008, 0, 0);
        pvt.rotation.x = baseA + spread;
        const m = new THREE.Mesh(spGeo, spMat);
        m.position.set(0, rInner * 0.50, spread * (isY ? 0.075 : 0.055));
        m.rotation.z = side * (isY ? -0.10 : -0.07);
        pvt.add(m);
        spinGroup.add(pvt);
      }
      if (!isY) {
        const dpvt = new THREE.Group();
        dpvt.position.set(faceX - side * 0.022, 0, 0);
        dpvt.rotation.x = baseA + Math.PI / 5;
        const dm = new THREE.Mesh(dkGeo, K.rimDark);
        dm.position.set(0, rInner * 0.48, 0);
        dpvt.add(dm);
        spinGroup.add(dpvt);
      }
    }
  }

  // 4) Merkez kapak + 5 krom bijon (commercial ve forgedSuper hariç)
  if (style !== 'commercial' && style !== 'forgedSuper') {
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.056, 0.032, 20).rotateZ(Math.PI / 2), K.piano);
    hub.position.x = faceX - side * 0.01;
    spinGroup.add(hub);
    const hubRing = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.004, 8, 20).rotateY(Math.PI / 2), K.chrome);
    hubRing.position.x = faceX + side * 0.006;
    spinGroup.add(hubRing);
    const lugGeo = new THREE.CylinderGeometry(0.0075, 0.0075, 0.018, 6).rotateZ(Math.PI / 2);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const lug = new THREE.Mesh(lugGeo, K.chrome);
      lug.position.set(faceX - side * 0.004, Math.cos(a) * 0.042, Math.sin(a) * 0.042);
      spinGroup.add(lug);
    }
  }

  // 5) Delikli çelik fren diski (döner) & SABİT 3D Fren Kaliperi (dönmez!)
  if (style !== 'commercial') {
    const rScale = style === 'forgedSuper' ? 0.84 : 0.74;
    const rotor = new THREE.Mesh(new THREE.CylinderGeometry(rInner * rScale, rInner * rScale, 0.018, 24).rotateZ(Math.PI / 2), K.rotor);
    rotor.position.x = faceX - side * 0.068;
    spinGroup.add(rotor);

    const calH = style === 'forgedSuper' ? 0.135 : 0.105;
    const cal = new THREE.Mesh(new THREE.BoxGeometry(0.054, calH, 0.072), getCaliperMat(caliperHex));
    cal.position.set(faceX - side * 0.066, 0.02, isFront ? -rInner * 0.58 : rInner * 0.58);
    cal.rotation.x = isFront ? 0.18 : -0.18;
    staticGroup.add(cal);
  }

  return { spinGroup, staticGroup };
}

// ---------- Marka Özgü Ön Panjur & 3D Arma İnşaatçısı ----------
function buildFrontGrille(profile, B, track, chassis, drlMat) {
  const K = getKit();
  const fz = B.frontZ;
  const gy = profile.y.grille;
  const grp = new THREE.Group();
  const zOff = profile.brand === 'police' ? -0.055 : 0.004;
  grp.position.set(0, gy, fz + zOff);
  const gType = profile.grille;

  const addEmbPlane = (kind, w, h, y, z) => {
    const mat = new THREE.MeshStandardMaterial({ map: makeBrandEmblemTex(kind), transparent: true, roughness: 0.18, metalness: 0.45 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(0, y, z);
    grp.add(m);
    return mat;
  };
  const disposables = [];

  if (gType === 'bmwKidney') {
    // BMW İkonik Çift Böbrek Panjur + Kaput Üstü Mavi-Beyaz BMW Arması
    for (const sx of [-1, 1]) {
      const kf = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.21, 0.042), K.chrome);
      kf.position.set(sx * 0.20, 0, 0);
      grp.add(kf);
      const ki = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.175, 0.048), K.piano);
      ki.position.set(sx * 0.20, 0, 0.004);
      grp.add(ki);
      for (let i = -2; i <= 2; i++) {
        const sl = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.165, 0.052), K.chrome);
        sl.position.set(sx * 0.20 + i * 0.052, 0, 0.006);
        grp.add(sl);
      }
    }
    disposables.push(addEmbPlane('bmw', 0.088, 0.088, 0.145, -0.02));
  } else if (gType === 'mercStar') {
    // Mercedes-Benz Panjur + Yatay Krom Çıta + 3D 3 Kollu Yıldız!
    const fw = Math.min(1.04, B.W * 0.56);
    grp.add(new THREE.Mesh(new THREE.BoxGeometry(fw, 0.22, 0.042), K.piano));
    const surround = new THREE.Mesh(new THREE.BoxGeometry(fw + 0.03, 0.24, 0.03), K.chrome);
    surround.position.z = -0.006; grp.add(surround);
    for (const sy of [-0.035, 0.035]) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(fw - 0.06, 0.016, 0.050), K.chrome);
      slat.position.y = sy; grp.add(slat);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.009, 10, 28), K.chrome);
    ring.position.set(0, 0, 0.032); grp.add(ring);
    const starHub = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.014, 24).rotateX(Math.PI / 2), K.piano);
    starHub.position.set(0, 0, 0.022); grp.add(starHub);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.065, 0.014), K.chrome);
      arm.position.set(Math.sin(a) * 0.032, Math.cos(a) * 0.032, 0.032);
      arm.rotation.z = -a;
      grp.add(arm);
    }
  } else if (gType === 'toggTulip') {
    // Togg T10X Kapalı Lale Desenli Parlak Siyah EV Panjur + Işıklı Ok Elmas Arma
    const fw = 1.06;
    grp.add(new THREE.Mesh(new THREE.BoxGeometry(fw, 0.24, 0.042), K.piano));
    const frame = new THREE.Mesh(new THREE.BoxGeometry(fw + 0.03, 0.26, 0.030), K.chrome);
    frame.position.z = -0.006; grp.add(frame);
    for (let i = -4; i <= 4; i++) {
      if (i === 0) continue;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.19, 0.048), K.chrome);
      rib.position.set(i * 0.105, 0, 0.005);
      rib.rotation.z = i * 0.03; // Lale yaprağı açısı
      grp.add(rib);
    }
    // Togg çift ok / elmas arması
    for (const sx of [-1, 1]) {
      const arr = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.042, 0.016), drlMat);
      arr.position.set(sx * 0.032, 0, 0.028);
      arr.rotation.z = Math.PI / 4;
      grp.add(arr);
    }
  } else if (gType === 'tucsonJewel') {
    // Hyundai Tucson Parametrik Mücevher Panjur + Yanlarda Işıklı Kanat LED Hücreleri
    grp.add(new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.24, 0.042), K.piano));
    for (let row = -1; row <= 1; row++) {
      for (let col = -4; col <= 4; col++) {
        const isWing = Math.abs(col) >= 3;
        const cell = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.046, 0.050), isWing ? drlMat : K.rimGunmetal);
        cell.position.set(col * 0.118, row * 0.068, 0.005);
        cell.rotation.z = col < 0 ? 0.12 : -0.12;
        grp.add(cell);
      }
    }
    disposables.push(addEmbPlane('hyundai', 0.13, 0.075, 0.01, 0.034));
  } else if (gType === 'rangeGrid') {
    // Range Rover Saten Gümüş Dikdörtgen Izgara + RANGE ROVER Kaput Yazısı
    grp.add(new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.25, 0.042), K.piano));
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.27, 0.032), K.satinSilver);
    frame.position.z = -0.005; grp.add(frame);
    for (let r = -1; r <= 1; r++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.00, 0.024, 0.050), K.satinSilver);
      bar.position.y = r * 0.072; grp.add(bar);
    }
    const rrMat = new THREE.MeshStandardMaterial({ map: makeTextPlaqueTex('RANGE ROVER', '#e2e8f0', 'transparent', 56), transparent: true, roughness: 0.2, metalness: 0.65 });
    const rr = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.12), rrMat);
    rr.position.set(0, 0.195, -0.01);
    grp.add(rr);
    disposables.push(rrMat);
  } else if (gType === 'vwSlats' || gType === 'vwGolf') {
    const isGolf = gType === 'vwGolf';
    const fw = isGolf ? 0.96 : 1.02;
    grp.add(new THREE.Mesh(new THREE.BoxGeometry(fw, isGolf ? 0.13 : 0.19, 0.040), K.piano));
    for (const sy of isGolf ? [0] : [-0.055, -0.018, 0.018, 0.055]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(fw - 0.04, 0.012, 0.048), isGolf ? drlMat : K.chrome);
      bar.position.y = sy; grp.add(bar);
    }
    if (isGolf) {
      const redBar = new THREE.Mesh(new THREE.BoxGeometry(fw - 0.04, 0.015, 0.050), K.redStripe);
      redBar.position.y = -0.042; grp.add(redBar);
    }
    disposables.push(addEmbPlane('vw', 0.105, 0.105, 0, 0.030));
  } else if (gType === 'renaultDiamond') {
    grp.add(new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.18, 0.040), K.piano));
    for (const sy of [-0.045, 0.045]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.90, 0.012, 0.048), K.chrome);
      bar.position.y = sy; grp.add(bar);
    }
    // 3D Krom Renault Elmas (Losange) Arması
    const dia = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.013, 6, 4), K.chrome);
    dia.scale.set(0.72, 1.15, 1.0);
    dia.position.set(0, 0.01, 0.030);
    grp.add(dia);
  } else if (gType === 'toyotaSport') {
    grp.add(new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.14, 0.040), K.piano));
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.016, 0.048), K.chrome);
    trim.position.y = 0.055; grp.add(trim);
    disposables.push(addEmbPlane('toyota', 0.115, 0.082, 0, 0.028));
  } else if (gType === 'hondaWing') {
    // Honda Solid Wing Face kalın üst bar + H arması
    grp.add(new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.18, 0.042), K.piano));
    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.048, 0.052), K.chrome);
    wing.position.y = 0.055; grp.add(wing);
    disposables.push(addEmbPlane('honda', 0.10, 0.088, 0.005, 0.032));
  } else if (gType === 'fordHex' || gType === 'rangerBar') {
    const isRanger = gType === 'rangerBar';
    const fw = isRanger ? 1.18 : Math.min(1.06, B.W * 0.56);
    const fh = isRanger ? 0.34 : 0.24;
    grp.add(new THREE.Mesh(new THREE.BoxGeometry(fw, fh, 0.044), K.piano));
    const frame = new THREE.Mesh(new THREE.BoxGeometry(fw + 0.03, fh + 0.026, 0.032), isRanger ? K.plastic : K.chrome);
    frame.position.z = -0.006; grp.add(frame);
    if (isRanger) {
      const twinBar = new THREE.Mesh(new THREE.BoxGeometry(fw - 0.04, 0.09, 0.055), K.plastic);
      grp.add(twinBar);
      const fdMat = new THREE.MeshStandardMaterial({ map: makeTextPlaqueTex('F O R D', '#e2e8f0', 'transparent', 76), transparent: true, roughness: 0.3 });
      const fd = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.13), fdMat);
      fd.position.set(0, 0, 0.034); grp.add(fd);
      disposables.push(fdMat);
    } else {
      for (const sy of [-0.06, 0, 0.06]) {
        const sl = new THREE.Mesh(new THREE.BoxGeometry(fw - 0.08, 0.014, 0.050), K.rimGunmetal);
        sl.position.y = sy; grp.add(sl);
      }
      disposables.push(addEmbPlane('ford', 0.145, 0.075, 0.02, 0.032));
    }
  } else if (gType === 'skodaButterfly') {
    grp.add(new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.22, 0.042), K.piano));
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.00, 0.245, 0.032), K.chrome);
    frame.position.z = -0.006; grp.add(frame);
    for (let i = -5; i <= 5; i++) {
      const v = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.19, 0.048), K.rimGunmetal);
      v.position.set(i * 0.08, 0, 0.004); grp.add(v);
    }
    disposables.push(addEmbPlane('skoda', 0.095, 0.095, 0.145, -0.01));
  } else if (gType === 'seatHex') {
    grp.add(new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.20, 0.040), K.piano));
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.225, 0.030), K.chrome);
    frame.position.z = -0.006; grp.add(frame);
    disposables.push(addEmbPlane('seat', 0.09, 0.09, 0, 0.028));
  } else if (gType === 'nissanV') {
    // Nissan V-Motion krom V çerçeve
    grp.add(new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.23, 0.042), K.piano));
    for (const sx of [-1, 1]) {
      const vLeg = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.28, 0.052), K.chrome);
      vLeg.position.set(sx * 0.28, -0.01, 0.006);
      vLeg.rotation.z = sx * -0.48;
      grp.add(vLeg);
    }
    disposables.push(addEmbPlane('nissan', 0.11, 0.11, 0.02, 0.032));
  } else if (gType === 'daciaDC') {
    // Dacia yeni nesil geometrik beyaz/krom DC link panjuru
    grp.add(new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.20, 0.042), K.piano));
    for (const sx of [-1, 1]) {
      for (const k of [0.18, 0.34]) {
        const dash = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.024, 0.050), K.whiteGloss);
        dash.position.set(sx * k, 0, 0.005); grp.add(dash);
      }
      const cBar = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.068, 0.052), K.whiteGloss);
      cBar.position.set(sx * 0.042, 0, 0.006); grp.add(cBar);
    }
  } else if (gType === 'hyundaiCascade') {
    grp.add(new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.22, 0.040), K.piano));
    for (const sy of [-0.06, 0, 0.06]) {
      const sl = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.012, 0.046), K.rimGunmetal);
      sl.position.y = sy; grp.add(sl);
    }
    disposables.push(addEmbPlane('hyundai', 0.12, 0.07, 0.01, 0.028));
  } else if (gType === 'superAero') {
    // Süper Spor / Kupe: sivri aerodinamik buruna gömülü zarif altın kalkan arma (kutu panjur yok!)
    const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.012, 16).rotateX(Math.PI / 2), K.rimGold);
    badge.position.set(0, profile.cls === 'super' ? 0.25 : 0.14, profile.cls === 'super' ? -0.26 : -0.10);
    badge.rotation.x = -0.95;
    grp.add(badge);
  } else if (gType === 'busFront') {
    // İETT Otobüsü krom ön çıta + silecek altı ızgara
    const trim = new THREE.Mesh(new THREE.BoxGeometry(B.W * 0.84, 0.036, 0.030), K.chrome);
    trim.position.set(0, 0.36, 0.015); grp.add(trim);
    const vent = new THREE.Mesh(new THREE.BoxGeometry(B.W * 0.56, 0.22, 0.035), K.piano);
    vent.position.set(0, 0.05, 0.01); grp.add(vent);
  } else if (gType === 'truckFront') {
    // Kamyonet 4 krom çıtalı ağır ticari kabin panjuru
    const fw = B.W * 0.68;
    grp.add(new THREE.Mesh(new THREE.BoxGeometry(fw, 0.42, 0.045), K.piano));
    for (const sy of [-0.13, -0.045, 0.045, 0.13]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(fw - 0.08, 0.028, 0.055), K.chrome);
      bar.position.y = sy; grp.add(bar);
    }
  } else {
    // fiat3bar (Egea / Taksi / Doblo)
    const fw = Math.min(0.96, B.W * 0.52);
    grp.add(new THREE.Mesh(new THREE.BoxGeometry(fw, 0.20, 0.04), K.piano));
    for (const gy2 of [-0.06, 0, 0.06]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(fw - 0.06, 0.014, 0.048), K.chrome);
      bar.position.y = gy2; grp.add(bar);
    }
    const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.02, 20).rotateX(Math.PI / 2), K.chrome);
    badge.position.set(0, 0.01, 0.022); grp.add(badge);
    const badgeIn = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.022, 20).rotateX(Math.PI / 2), K.caliperRed);
    badgeIn.position.set(0, 0.01, 0.023); grp.add(badgeIn);
  }

  track(chassis, grp);
  return disposables;
}

// ---------- Camların Arkasından Görünen Gerçek 3D İç Mekân ----------
function buildVisibleInterior(profile, B, taxiMeterGlowMat) {
  const K = getKit();
  const g = new THREE.Group();
  g.name = 'AAA_Interior';

  const box = (w, h, d, mat, x, y, z, rx = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    if (rx) m.rotation.x = rx;
    g.add(m);
    return m;
  };

  const cls = profile.cls;
  const seatMat = profile.interior === 'sport' ? K.seatSportRed : profile.interior === 'luxury' ? K.seatLeather : profile.interior === 'bus' ? K.seatBusBlue : K.seatFabric;
  const cabW = Math.min(B.W - 0.34, 2.2);
  const dashZ = Math.min(B.glassMaxZ - 0.24, B.frontZ - 0.65);
  const dashY = profile.y.belt - 0.04;
  const driverX = Math.min(cabW * 0.28, 0.44);

  // Ön torpido + kadran siperliği + orta ekran
  box(cabW, 0.24, 0.40, K.dashDark, 0, dashY, dashZ);
  box(0.38, 0.10, 0.22, K.dashDark, driverX, dashY + 0.13, dashZ - 0.04);
  box(0.24, 0.14, 0.04, K.piano, 0, dashY + 0.08, dashZ - 0.10, -0.18);

  if (profile.interior === 'taxi') {
    box(0.14, 0.055, 0.06, K.plastic, 0, dashY + 0.16, dashZ - 0.02);
    box(0.11, 0.028, 0.01, taxiMeterGlowMat, 0, dashY + 0.16, dashZ - 0.052);
  } else if (profile.interior === 'police') {
    // Polis MDT bilgi ekranı (mavi parıltılı)
    box(0.22, 0.15, 0.03, K.plastic, 0.04, dashY + 0.17, dashZ - 0.04, -0.15);
    const mdt = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x1d8cf8, emissiveIntensity: 1.3 });
    box(0.19, 0.11, 0.01, mdt, 0.04, dashY + 0.17, dashZ - 0.056, -0.15);
  }

  // Direksiyon simidi (dışarıdan bakınca da direksiyonla döner!)
  const steerWheel = new THREE.Group();
  steerWheel.position.set(driverX, dashY + 0.06, dashZ - 0.26);
  steerWheel.rotation.x = cls === 'bus' || cls === 'truck' ? 0.85 : 0.42;
  const swR = cls === 'bus' || cls === 'truck' ? 0.21 : 0.17;
  steerWheel.add(new THREE.Mesh(new THREE.TorusGeometry(swR, 0.019, 10, 26), K.plastic));
  steerWheel.add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.035, 16).rotateX(Math.PI / 2), K.dashDark));
  for (const a of [0, 2.1, -2.1]) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.025, swR * 0.86, 0.015), K.chrome);
    sp.position.set(Math.sin(a) * swR * 0.44, -Math.cos(a) * swR * 0.44, 0);
    sp.rotation.z = a;
    steerWheel.add(sp);
  }
  g.add(steerWheel);

  if (cls === 'bus') {
    // Otobüs şoför koltuğu + koridor boyunca mavi yolcu koltuk sıraları
    box(0.56, 0.14, 0.54, K.seatFabric, driverX, dashY - 0.30, dashZ - 0.68);
    box(0.54, 0.68, 0.12, K.seatFabric, driverX, dashY + 0.08, dashZ - 0.94, -0.14);
    for (let z = dashZ - 2.0; z > B.rearZ + 1.4; z -= 1.05) {
      for (const sx of [-0.76, 0.76]) {
        box(0.76, 0.12, 0.44, seatMat, sx, dashY - 0.22, z);
        box(0.76, 0.56, 0.10, seatMat, sx, dashY + 0.08, z - 0.20, -0.14);
      }
    }
  } else {
    // Ön 2 koltuk + orta konsol
    const seatZ = dashZ - 0.72;
    const seatY = dashY - 0.30;
    box(0.22, 0.26, 0.95, K.dashDark, 0, seatY + 0.04, seatZ);
    for (const sx of [-driverX, driverX]) {
      box(0.46, 0.12, 0.46, seatMat, sx, seatY, seatZ);
      box(0.44, 0.54, 0.11, seatMat, sx, seatY + 0.30, seatZ - 0.24, -0.18);
      box(0.06, 0.50, 0.14, seatMat, sx - 0.21, seatY + 0.29, seatZ - 0.21, -0.18);
      box(0.06, 0.50, 0.14, seatMat, sx + 0.21, seatY + 0.29, seatZ - 0.21, -0.18);
      box(0.21, 0.16, 0.09, seatMat, sx, seatY + 0.64, seatZ - 0.30, -0.12);
      if (profile.interior === 'taxi') box(0.28, 0.025, 0.12, K.seatAccent, sx, seatY + 0.46, seatZ - 0.25, -0.18);
    }
    // 4 kapılılarda arka koltuk sırası (2 kapılı kupe/süper spor ve kamyonet hariç)
    if (cls !== 'super' && cls !== 'coupe' && cls !== 'truck') {
      const rz = Math.max(B.glassMinZ + 0.45, seatZ - 0.78);
      if (rz < seatZ - 0.45) {
        box(cabW * 0.90, 0.14, 0.44, seatMat, 0, seatY + 0.02, rz);
        box(cabW * 0.90, 0.50, 0.12, seatMat, 0, seatY + 0.30, rz - 0.22, -0.20);
        for (const hx of [-cabW * 0.28, 0, cabW * 0.28]) box(0.19, 0.14, 0.08, seatMat, hx, seatY + 0.60, rz - 0.28);
      }
    }
    // İç dikiz aynası
    box(0.20, 0.052, 0.022, K.piano, 0, B.roofY - 0.16, dashZ - 0.30);
    box(0.02, 0.08, 0.02, K.plastic, 0, B.roofY - 0.10, dashZ - 0.28);
  }

  return { group: g, steerWheel };
}

// ---------- ANA AAA ARAÇ YÜKSELTİCİ (TÜM 34 ARAÇ) ----------
export function upgradeVehicleToAAA({ type, root, chassis, model, wheels, doors, paintMat, glassMat, headMat, tailMat, signMat, spec }) {
  const profile = AAA_PROFILES[type] || AAA_PROFILES.egea;
  const K = getKit();
  const B = measureBounds(model, spec);
  const created = [];
  const disposables = [];
  const track = (parent, obj) => { parent.add(obj); created.push(obj); return obj; };

  // Dinamik per-araç ışık materyalleri
  const drlMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf4f8ff, emissiveIntensity: 2.0, roughness: 0.1 });
  const brakeLedMat = new THREE.MeshStandardMaterial({ color: 0xff2214, emissive: 0xff1608, emissiveIntensity: 1.4, roughness: 0.12 });
  const revLedMat = new THREE.MeshStandardMaterial({ color: 0xe8eff5, emissive: 0xdce8ff, emissiveIntensity: 0.25, roughness: 0.15 });
  const plateLedMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xeef5ff, emissiveIntensity: 1.5 });
  const taxiMeterGlowMat = new THREE.MeshStandardMaterial({ color: 0xff3b2f, emissive: 0xff3b2f, emissiveIntensity: 1.8, roughness: 0.2 });
  const strobeRedMat = new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff1010, emissiveIntensity: 0.4, roughness: 0.1 });
  const strobeBlueMat = new THREE.MeshStandardMaterial({ color: 0x1a75ff, emissive: 0x0d6efd, emissiveIntensity: 0.4, roughness: 0.1 });
  disposables.push(drlMat, brakeLedMat, revLedMat, plateLedMat, taxiMeterGlowMat, strobeRedMat, strobeBlueMat);

  // 1) Çift katmanlı showroom clearcoat boya & yarı saydam yansımalı cam & füme yakut stop camı
  paintMat.roughness = profile.paint.rough;
  paintMat.metalness = profile.paint.metal;
  paintMat.clearcoat = profile.paint.cc;
  paintMat.clearcoatRoughness = profile.paint.ccR;
  paintMat.envMapIntensity = profile.paint.env;
  paintMat.normalMap = null;
  paintMat.needsUpdate = true;

  glassMat.color.setHex(profile.glass.tint);
  glassMat.roughness = 0.03;
  glassMat.metalness = 0.18;
  glassMat.opacity = profile.glass.op;
  glassMat.envMapIntensity = 1.9;
  glassMat.needsUpdate = true;

  tailMat.color.setHex(0x4a0808);
  tailMat.emissive.setHex(0xaa0b05);
  tailMat.emissiveIntensity = 0.35;
  tailMat.roughness = 0.08;
  tailMat.metalness = 0.15;
  tailMat.needsUpdate = true;

  // 2) 4 Tekerleği AAA jant + fren diski + SABİT kaliper + tam kapalı DoubleSide davlumbazla değiştir!
  const wR = spec.R || 0.34;
  const wW = profile.tireW || 0.23;
  const linerR = wR * 1.24;
  const linerGeo = new THREE.CylinderGeometry(linerR, linerR, wW + 0.14, 22, 1, true, 0, Math.PI).rotateZ(Math.PI / 2);
  const backWallGeo = new THREE.CircleGeometry(linerR, 22).rotateY(Math.PI / 2);
  disposables.push(linerGeo, backWallGeo);

  for (const w of wheels) {
    for (const child of w.spin.children) child.visible = false;
    const isLeft = w.pivot.position.x > 0;
    const sx = isLeft ? 1 : -1;
    const { spinGroup, staticGroup } = buildAAAWheel(profile.wheel, isLeft, w.isFront, wR, wW, profile.caliper);
    track(w.spin, spinGroup);
    track(w.pivot, staticGroup);
    // Çamurluk içi tam kapalı mat davlumbaz (gökyüzü sızması sıfır)
    const liner = new THREE.Mesh(linerGeo, K.wheelWell);
    liner.position.set(w.pivot.position.x - sx * 0.05, w.pivot.position.y + 0.015, w.pivot.position.z);
    track(chassis, liner);
    const back = new THREE.Mesh(backWallGeo, K.wheelWell);
    back.position.set(w.pivot.position.x - sx * (wW * 0.65 + 0.03), w.pivot.position.y + 0.015, w.pivot.position.z);
    track(chassis, back);
  }

  // Gövde alt kapalı taban + yumuşak temas gölgesi (AO)
  const underBody = new THREE.Mesh(new THREE.BoxGeometry(Math.max(1.1, B.W * 0.76), 0.14, B.L * 0.84), K.wheelWell);
  underBody.position.set(0, Math.max(0.20, B.minY + 0.08), (B.frontZ + B.rearZ) * 0.5);
  track(chassis, underBody);

  const underShadow = new THREE.Mesh(new THREE.PlaneGeometry(spec.W * 1.24, spec.L * 1.08).rotateX(-Math.PI / 2), K.underShadowMat);
  underShadow.position.set(0, 0.025, 0.02);
  underShadow.renderOrder = 1;
  track(root, underShadow);

  // 3) Camların arkasından görünen 3D iç mekân
  const interior = buildVisibleInterior(profile, B, taxiMeterGlowMat);
  track(chassis, interior.group);

  // 4) Marka Özgü Ön Panjur & 3D Arma
  const fz = B.frontZ;
  const rz = B.rearZ;
  disposables.push(...buildFrontGrille(profile, B, track, chassis, drlMat));

  // 5) Alt Ön Tampon / Hava Girişi / Splitter / Skid Plate / Bullbar / Sis Farları / Bi-LED Farlar & Marka DRL
  const lowW = Math.min(B.W * 0.54, 1.12);
  if (profile.cls !== 'bus' && profile.cls !== 'truck' && profile.cls !== 'super' && profile.cls !== 'coupe') {
    const lowGrill = new THREE.Mesh(new THREE.BoxGeometry(lowW, 0.12, 0.040), K.piano);
    lowGrill.position.set(0, profile.y.low, fz - 0.035);
    track(chassis, lowGrill);
  }
  if (profile.frontExtra === 'acc') {
    const acc = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.085, 0.016), K.piano);
    acc.position.set(0, profile.y.low + 0.005, fz - 0.01);
    track(chassis, acc);
  } else if (profile.frontExtra === 'carbonSplitter' || profile.frontExtra === 'sportLip') {
    const lip = new THREE.Mesh(new THREE.BoxGeometry(B.W * 0.72, 0.024, 0.12), profile.frontExtra === 'carbonSplitter' ? K.carbon : K.piano);
    lip.position.set(0, Math.max(0.11, B.minY + 0.015), fz - (profile.cls === 'super' ? 0.16 : 0.06));
    track(chassis, lip);
  } else if (profile.frontExtra === 'chromeLip') {
    const cl = new THREE.Mesh(new THREE.BoxGeometry(B.W * 0.58, 0.018, 0.04), K.chrome);
    cl.position.set(0, profile.y.low - 0.055, fz - 0.032);
    track(chassis, cl);
  } else if (profile.frontExtra === 'skidFront') {
    const sk = new THREE.Mesh(new THREE.BoxGeometry(B.W * 0.62, 0.10, 0.07), K.satinSilver);
    sk.position.set(0, profile.y.low - 0.04, fz - 0.015);
    sk.rotation.x = 0.25;
    track(chassis, sk);
  } else if (profile.frontExtra === 'bullbar') {
    // Polis SUV ağır hizmet ön koruma demiri (pushbar) + gizli kırmızı/mavi LED çakarlar
    const bb = new THREE.Group();
    bb.position.set(0, profile.y.grille - 0.04, fz + 0.06);
    for (const sx of [-0.34, 0.34]) {
      const up = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.56, 0.075), K.plastic);
      up.position.set(sx, 0, 0); bb.add(up);
    }
    for (const by of [-0.14, 0.04, 0.22]) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.74, 12).rotateZ(Math.PI / 2), K.plastic);
      bar.position.set(0, by, 0.01); bb.add(bar);
    }
    const pRed = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.036, 0.03), strobeRedMat);
    pRed.position.set(-0.18, 0.14, 0.035); bb.add(pRed);
    const pBlue = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.036, 0.03), strobeBlueMat);
    pBlue.position.set(0.18, 0.14, 0.035); bb.add(pBlue);
    track(chassis, bb);
  } else if (profile.frontExtra === 'policeStrobe' || profile.frontExtra === 'ambulansStrobe') {
    const isAmb = profile.frontExtra === 'ambulansStrobe';
    const sL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.032, 0.024), isAmb ? strobeBlueMat : strobeRedMat);
    sL.position.set(-0.22, profile.y.grille, fz + 0.018);
    track(chassis, sL);
    const sR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.032, 0.024), strobeBlueMat);
    sR.position.set(0.22, profile.y.grille, fz + 0.018);
    track(chassis, sR);
  }

  // Ön Projektör LED Farlar + Marka DRL İmzaları + Sis Farları
  const hx = Math.min(B.halfW * 0.76, Math.max(B.headX, B.halfW * 0.56));
  const hy = profile.y.head;
  const hz = fz - (profile.cls === 'super' ? 0.22 : profile.cls === 'coupe' ? 0.16 : 0.11);
  for (const sx of [-1, 1]) {
    if (profile.fog) {
      const fogRing = new THREE.Mesh(new THREE.TorusGeometry(0.050, 0.009, 8, 18), K.chrome);
      fogRing.position.set(sx * Math.min(B.halfW * 0.78, hx + 0.06), profile.y.fog, fz - 0.04);
      fogRing.rotation.y = sx * 0.22;
      track(chassis, fogRing);
      const fogBulb = new THREE.Mesh(new THREE.CylinderGeometry(0.040, 0.040, 0.02, 16).rotateX(Math.PI / 2), drlMat);
      fogBulb.position.set(sx * Math.min(B.halfW * 0.78, hx + 0.06), profile.y.fog, fz - 0.05);
      fogBulb.rotation.y = sx * 0.22;
      track(chassis, fogBulb);
    }

    // 3D Bi-LED projektör merceği
    const proj = new THREE.Mesh(new THREE.SphereGeometry(0.034, 14, 10), K.lensGlass);
    proj.position.set(sx * hx, hy, hz);
    track(chassis, proj);
    const projCore = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.026, 14).rotateX(Math.PI / 2), drlMat);
    projCore.position.set(sx * hx, hy, hz - 0.012);
    track(chassis, projCore);

    // Marka DRL ışık imzası
    const dType = profile.drl;
    if (dType === 'bmwAngel') {
      // BMW ikiz L-şekilli Angel Eye
      for (const ox of [-0.07, 0.06]) {
        const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.012, 0.016), drlMat);
        b1.position.set(sx * (hx + ox), hy - 0.034, hz - 0.005);
        b1.rotation.y = sx * 0.25;
        track(chassis, b1);
        const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.055, 0.016), drlMat);
        b2.position.set(sx * (hx + ox + 0.035), hy - 0.01, hz - 0.005);
        track(chassis, b2);
      }
    } else if (dType === 'mercBrow') {
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.014, 0.016), drlMat);
      brow.position.set(sx * hx, hy + 0.036, hz - 0.004);
      brow.rotation.y = sx * 0.30; brow.rotation.z = sx * 0.08;
      track(chassis, brow);
    } else if (dType === 'seatTri') {
      // Seat Leon üçgen LED imzası
      const tri = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.008, 6, 3), drlMat);
      tri.position.set(sx * hx, hy - 0.01, hz + 0.005);
      tri.rotation.y = sx * 0.28;
      track(chassis, tri);
    } else if (dType === 'daciaY') {
      const y1 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.014, 0.016), drlMat);
      y1.position.set(sx * hx, hy, hz + 0.002); y1.rotation.y = sx * 0.25;
      track(chassis, y1);
      const y2 = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.012, 0.016), drlMat);
      y2.position.set(sx * (hx - 0.08), hy + 0.025, hz + 0.008); y2.rotation.z = sx * -0.5;
      track(chassis, y2);
    } else if (dType === 'rangeQuad') {
      for (const ox of [-0.07, 0.06]) {
        const sq = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.055, 0.016), drlMat);
        sq.position.set(sx * (hx + ox), hy, hz + 0.02);
        track(chassis, sq);
      }
    } else if (dType === 'superBlade') {
      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.015, 0.020), drlMat);
      bl.position.set(sx * hx, hy + 0.01, hz + 0.01);
      bl.rotation.set(0.25, sx * 0.42, sx * 0.32);
      track(chassis, bl);
    } else if (dType !== 'tucsonWings') {
      // cDrl / boomerang / cleanBar
      const drl = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.013, 0.018), drlMat);
      drl.position.set(sx * hx, hy - 0.032, hz - 0.005);
      drl.rotation.y = sx * 0.30;
      drl.rotation.z = sx * (dType === 'boomerang' ? 0.14 : -0.06);
      track(chassis, drl);
    }
  }

  // 6) Arka Yüz: Marka Stop İmzaları / Boydan Boya LED Bar / Spoiler / GT Kanat / Difüzör & Egzozlar
  const ty = profile.y.tail;
  const tx = Math.min(B.halfW * 0.76, Math.max(B.tailX, B.halfW * 0.56));

  if (profile.tail === 'lightbar') {
    // Togg T10X / Tucson / Leon / Megane / i20 / Polis SUV: Boydan boya parlak kırmızı arka LED ışık barı (bagaj içine tam oturan!)
    const fullBar = new THREE.Mesh(new THREE.BoxGeometry(tx * 1.66, 0.022, 0.020), brakeLedMat);
    fullBar.position.set(0, ty, rz + 0.032);
    track(chassis, fullBar);
    for (const sx of [-1, 1]) {
      const lo = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.018, 0.020), brakeLedMat);
      lo.position.set(sx * tx * 0.92, ty - 0.044, rz + 0.036);
      lo.rotation.y = sx * -0.18;
      track(chassis, lo);
    }
  } else if (profile.tail === 'rangeVert' || profile.tail === 'verticalVan') {
    // Range Rover / Vito / Doblo / Transit / Dolmuş / Ambulans / Ranger dikey arka LED sütunları
    const vH = profile.cls === 'van' ? 0.44 : 0.30;
    const vx = B.halfW - (profile.cls === 'pickup' ? 0.18 : 0.14);
    const vz = rz + (profile.cls === 'pickup' ? 0.04 : 0.014);
    for (const sx of [-1, 1]) {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.085, vH + 0.04, 0.024), K.piano);
      housing.position.set(sx * vx, ty, vz);
      track(chassis, housing);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.036, vH, 0.028), brakeLedMat);
      blade.position.set(sx * vx, ty, vz - 0.004);
      track(chassis, blade);
      const rev = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.055, 0.028), revLedMat);
      rev.position.set(sx * vx, ty - vH * 0.34, vz - 0.006);
      track(chassis, rev);
    }
  } else if (profile.tail === 'superLouver') {
    // Süper Spor: İnce agresif çift LED bıçak + motor üstü parlak ızgara panjurları (louvers)!
    for (const sx of [-1, 1]) {
      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.024, 0.024), brakeLedMat);
      bl.position.set(sx * tx, ty, rz + 0.018);
      bl.rotation.y = sx * -0.18;
      track(chassis, bl);
    }
    // Arka motor kapağı karbon havalandırma panjurları
    for (let i = 0; i < 5; i++) {
      const lv = new THREE.Mesh(new THREE.BoxGeometry(0.86 - i * 0.04, 0.018, 0.085), K.carbon);
      lv.position.set(0, B.roofY - 0.14 - i * 0.055, rz + 0.65 + i * 0.18);
      lv.rotation.x = 0.24;
      track(chassis, lv);
    }
  } else if (profile.tail === 'busRear') {
    for (const sx of [-1, 1]) {
      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.10, 0.024), brakeLedMat);
      bl.position.set(sx * (B.halfW - 0.28), ty, rz + 0.005);
      track(chassis, bl);
    }
  } else {
    // smokedBlade / bmwL / cTail / daciaY
    for (const sx of [-1, 1]) {
      const tUp = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.016, 0.018), brakeLedMat);
      tUp.position.set(sx * tx, ty + 0.032, rz + 0.025);
      tUp.rotation.y = sx * -0.20;
      track(chassis, tUp);
      const tLo = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.016, 0.018), brakeLedMat);
      tLo.position.set(sx * tx, ty - 0.034, rz + 0.022);
      tLo.rotation.y = sx * -0.20;
      track(chassis, tLo);
      if (profile.tail === 'cTail' || profile.tail === 'bmwL') {
        const vert = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.075, 0.018), brakeLedMat);
        vert.position.set(sx * (tx + 0.12), ty, rz + 0.036);
        track(chassis, vert);
      }
      const rev = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.014, 0.016), revLedMat);
      rev.position.set(sx * (tx - 0.05), ty, rz + 0.018);
      rev.rotation.y = sx * -0.16;
      track(chassis, rev);
    }
  }

  // Arka cam içi 3. fren lambası (kamyon hariç)
  if (profile.cls !== 'truck' && profile.cls !== 'pickup') {
    const thirdBrake = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.018, 0.020), brakeLedMat);
    thirdBrake.position.set(0, B.roofY - 0.14, Math.max(rz + 0.16, B.glassMinZ + 0.26));
    track(chassis, thirdBrake);
  }

  // Arka ekstra detaylar (bagaj krom çıtası, RANGE ROVER yazısı, skid plate, basamak, kamyon chevron)
  if (profile.rearExtra === 'trunkChrome') {
    const tt = new THREE.Mesh(new THREE.BoxGeometry(Math.min(0.96, B.W * 0.52), 0.020, 0.018), K.chrome);
    tt.position.set(0, ty + 0.01, rz + 0.012);
    track(chassis, tt);
  } else if (profile.rearExtra === 'rangeLetters') {
    const rrMat = new THREE.MeshStandardMaterial({ map: makeTextPlaqueTex('RANGE ROVER', '#e2e8f0', 'transparent', 56), transparent: true, roughness: 0.2, metalness: 0.65 });
    const rr = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.12), rrMat);
    rr.position.set(0, ty + 0.04, rz - 0.012); rr.rotation.y = Math.PI;
    track(chassis, rr);
    disposables.push(rrMat);
  } else if (profile.rearExtra === 'chevronBumper') {
    const ch = new THREE.Mesh(new THREE.BoxGeometry(B.W * 0.94, 0.12, 0.04), K.chevronMat);
    ch.position.set(0, profile.y.diff, rz - 0.01);
    track(chassis, ch);
  } else if (profile.rearExtra === 'rearStep') {
    const st = new THREE.Mesh(new THREE.BoxGeometry(B.W * 0.68, 0.050, 0.12), K.plastic);
    st.position.set(0, profile.y.diff, rz + 0.04);
    track(chassis, st);
  }

  // Spoiler & Süper Spor GT Kanat
  if (profile.spoiler === 'lip') {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(B.W * 0.74, 0.028, 0.085), profile.cls === 'coupe' ? K.carbon : K.piano);
    sp.position.set(0, ty + 0.13, rz + 0.16);
    sp.rotation.x = -0.18;
    track(chassis, sp);
  } else if (profile.spoiler === 'hatch') {
    const hs = new THREE.Mesh(new THREE.BoxGeometry(B.W * 0.62, 0.032, 0.14), K.piano);
    hs.position.set(0, B.roofY - 0.065, Math.max(rz + 0.22, B.glassMinZ + 0.18));
    hs.rotation.x = 0.08;
    track(chassis, hs);
  } else if (profile.spoiler === 'gtWing') {
    // Süper Spor karbon kuğu-boynu (swan-neck) GT kanat!
    const wingY = ty + 0.34;
    const wingZ = rz + 0.14;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(B.W * 0.88, 0.026, 0.24), K.carbon);
    blade.position.set(0, wingY, wingZ);
    blade.rotation.x = -0.10;
    blade.castShadow = true;
    track(chassis, blade);
    for (const sx of [-1, 1]) {
      const endp = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.13, 0.28), K.carbon);
      endp.position.set(sx * B.W * 0.44, wingY - 0.01, wingZ);
      track(chassis, endp);
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.28, 0.10), K.carbon);
      pylon.position.set(sx * 0.34, wingY - 0.14, wingZ + 0.03);
      pylon.rotation.x = 0.15;
      track(chassis, pylon);
    }
  }

  // Arka Difüzör & Egzoz Çıkışları (EV Togg'da egzoz yok, Coupe 4 çıkış, Super merkez ikiz yarış egzozu!)
  if (profile.cls !== 'bus' && profile.cls !== 'truck') {
    const diffMat = profile.rearExtra === 'carbonDiff' ? K.carbon : profile.rearExtra === 'skidPlate' ? K.satinSilver : K.piano;
    const diffW = Math.min(B.W * 0.62, 1.24);
    const diffZ = rz + (profile.cls === 'super' ? 0.22 : 0.12);
    const diff = new THREE.Mesh(new THREE.BoxGeometry(diffW, 0.10, 0.10), diffMat);
    diff.position.set(0, profile.y.diff, diffZ);
    track(chassis, diff);

    if (profile.rearExtra === 'carbonDiff' || profile.rearExtra === 'evDiffuser') {
      for (const fx of [-0.30, -0.10, 0.10, 0.30]) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.095, 0.12), K.carbon);
        fin.position.set(fx, profile.y.diff - 0.01, diffZ - 0.01);
        track(chassis, fin);
      }
    }

    const addPipe = (ex, r = 0.040) => {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.10, 18, 1, true).rotateX(Math.PI / 2), K.chrome);
      pipe.position.set(ex, profile.y.diff - 0.01, diffZ - 0.02);
      track(chassis, pipe);
      const pIn = new THREE.Mesh(new THREE.CircleGeometry(r * 0.86, 14).rotateY(Math.PI), K.exhaustDark);
      pIn.position.set(ex, profile.y.diff - 0.01, diffZ - 0.064);
      track(chassis, pIn);
    };
    if (profile.exhaust === 'dual') {
      const ex = diffW * 0.38;
      addPipe(-ex, 0.040); addPipe(ex, 0.040);
    } else if (profile.exhaust === 'quad') {
      const ex = diffW * 0.38;
      addPipe(-ex - 0.05, 0.038); addPipe(-ex + 0.05, 0.038);
      addPipe(ex - 0.05, 0.038); addPipe(ex + 0.05, 0.038);
    } else if (profile.exhaust === 'center2') {
      addPipe(-0.085, 0.048); addPipe(0.085, 0.048);
    }
  }

  // 7) Kabartmalı 3D Çerçeveli Türk Plakaları (Ön & Arka) + Gece Arka Plaka LED'i
  const isPolPlate = profile.brand === 'police';
  const plateMat = new THREE.MeshStandardMaterial({ map: makeAAAPlateTex(profile.plate, isPolPlate ? 'police' : 'tr'), roughness: 0.30, metalness: 0.12 });
  disposables.push(plateMat);

  const fPlateBox = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.135, 0.026), K.piano);
  fPlateBox.position.set(0, profile.y.plateF, fz + 0.006);
  track(chassis, fPlateBox);
  const fPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.118), plateMat);
  fPlate.position.set(0, profile.y.plateF, fz + 0.021);
  track(chassis, fPlate);

  const rPlateBox = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.135, 0.024), K.piano);
  rPlateBox.position.set(0, profile.y.plateR, rz - 0.006);
  track(chassis, rPlateBox);
  const rPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.118), plateMat);
  rPlate.position.set(0, profile.y.plateR, rz - 0.020);
  rPlate.rotation.y = Math.PI;
  track(chassis, rPlate);
  for (const lx of [-0.12, 0.12]) {
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.012, 0.016), plateLedMat);
    led.position.set(lx, profile.y.plateR + 0.075, rz - 0.006);
    track(chassis, led);
  }

  // 8) Tavan & Özel Donanımlar (Taksi Tepeliği, Çakarlı Polis/Ambulans Barı, İETT Klima/LED Hat, Dolmuş Hat, Tavan Rayı, Kamyon Rüzgarlığı)
  if (profile.roof === 'taxiSign' || profile.roof === 'turkuazSign' || profile.roof === 'vipTaxiSign') {
    const variant = profile.roof === 'turkuazSign' ? 'turkuaz' : profile.roof === 'vipTaxiSign' ? 'vip' : 'yellow';
    const sTex = makeAAATaxiSignTex(variant);
    const signGrp = new THREE.Group();
    signGrp.position.set(0, B.roofY - 0.008, -0.10);
    const sBase = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.028, 0.24), K.piano);
    sBase.position.y = 0.014; signGrp.add(sBase);
    signMat.map = sTex; signMat.emissiveMap = sTex; signMat.emissive.setHex(0xffffff); signMat.roughness = 0.18; signMat.needsUpdate = true;
    const sBody = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.165, 0.19), signMat);
    sBody.position.y = 0.11; sBody.castShadow = true; signGrp.add(sBody);
    const sCap = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.022, 0.15), K.piano);
    sCap.position.y = 0.20; signGrp.add(sCap);
    track(chassis, signGrp);
  } else if (profile.roof === 'policeBar') {
    // Türk Polisi: GLB'nin yerleşik alçak tavan barına sıfır oturan animasyonlu kırmızı-mavi parlak LED çakar modülleri!
    const bar = new THREE.Group();
    bar.position.set(0, B.roofY + 0.06, -0.14);
    const redPod = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.075, 0.22), strobeRedMat);
    redPod.position.set(-0.34, 0, 0); bar.add(redPod);
    const bluePod = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.075, 0.22), strobeBlueMat);
    bluePod.position.set(0.34, 0, 0); bar.add(bluePod);
    track(chassis, bar);
  } else if (profile.roof === 'ambulansBar') {
    // 112 Ambulans: Düz tavana sıfır oturan mavi LED çakar barı + arka köşe çakarları + eğimli alında ters SNALUBMA
    const bar = new THREE.Group();
    bar.position.set(0, B.roofY + 0.005, 0.68);
    bar.add(new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.042, 0.24), K.whiteGloss));
    for (const sx of [-0.44, 0.44]) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.085, 0.20), strobeBlueMat);
      pod.position.set(sx, 0.046, 0); bar.add(pod);
    }
    track(chassis, bar);
    for (const sx of [-0.70, 0.70]) {
      const rPod = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.16), strobeBlueMat);
      rPod.position.set(sx, B.roofY + 0.025, rz + 0.30);
      track(chassis, rPod);
    }
    const browMat = new THREE.MeshStandardMaterial({ map: makeTextPlaqueTex('SNALUBMA', '#d91a21', '#f6f6f4', 64), roughness: 0.3, polygonOffset: true, polygonOffsetFactor: -3 });
    const brow = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 0.18), browMat);
    brow.position.set(0, B.roofY - 0.16, 1.18);
    brow.rotation.x = -0.58;
    track(chassis, brow);
    disposables.push(browMat);
  } else if (profile.roof === 'rails') {
    // SUV & Station Wagon Gümüş Tavan Rayları
    const railLen = Math.min(2.1, (B.glassMaxZ - B.glassMinZ) * 0.72);
    const railZ = (B.glassMaxZ + B.glassMinZ) * 0.5 - 0.12;
    for (const sx of [-1, 1]) {
      const rx = sx * (B.halfW * 0.64);
      const rBar = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.038, railLen), K.satinSilver);
      rBar.position.set(rx, B.roofY + 0.032, railZ);
      track(chassis, rBar);
      for (const lz of [-railLen * 0.44, railLen * 0.44]) {
        const foot = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.042, 0.08), K.plastic);
        foot.position.set(rx, B.roofY + 0.01, railZ + lz);
        track(chassis, foot);
      }
    }
  } else if (profile.roof === 'rack') {
    // Ford Transit Ticari Tavan Portbagaj
    const rack = new THREE.Group();
    rack.position.set(0, B.roofY + 0.04, -0.35);
    for (const sx of [-0.66, 0.66]) {
      const sideR = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 2.75), K.satinSilver);
      sideR.position.set(sx, 0.03, 0); rack.add(sideR);
    }
    for (let z = -1.25; z <= 1.25; z += 0.625) {
      const cross = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.03, 0.045), K.satinSilver);
      cross.position.set(0, 0.03, z); rack.add(cross);
    }
    track(chassis, rack);
  } else if (profile.roof === 'busAC') {
    // İETT Otobüsü: Tavan 2× dev HVAC klima ünitesi + ön & yan ışıklı LED hat tabelaları!
    for (const az of [1.2, -2.4]) {
      const ac = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.28, 2.85), K.whiteGloss);
      ac.position.set(0, B.roofY + 0.12, az);
      ac.castShadow = true;
      track(chassis, ac);
      const grill = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.03, 2.2), K.plastic);
      grill.position.set(0, B.roofY + 0.265, az);
      track(chassis, grill);
    }
    // Ön cam üstü parlak kehribar LED hat tabelası (34AS · KADIKÖY - TAKSİM)
    const ledTex = makeLedBoardTex('34AS  KADIKÖY', 'TAKSİM · BEŞİKTAŞ · MECİDİYEKÖY', '#ffb300');
    const ledMat = new THREE.MeshStandardMaterial({ map: ledTex, emissive: 0xffffff, emissiveMap: ledTex, emissiveIntensity: 1.5, roughness: 0.2 });
    disposables.push(ledMat);
    const fBoardBox = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.36, 0.06), K.piano);
    fBoardBox.position.set(0, B.roofY - 0.50, fz - 0.34);
    fBoardBox.rotation.x = -0.14;
    track(chassis, fBoardBox);
    const fBoard = new THREE.Mesh(new THREE.PlaneGeometry(1.78, 0.31), ledMat);
    fBoard.position.set(0, B.roofY - 0.50, fz - 0.305);
    fBoard.rotation.x = -0.14;
    track(chassis, fBoard);
    const sBoard = new THREE.Mesh(new THREE.PlaneGeometry(1.20, 0.24), ledMat);
    sBoard.position.set(-B.halfW - 0.018, B.roofY - 0.68, 2.2);
    sBoard.rotation.y = -Math.PI / 2;
    track(chassis, sBoard);
  } else if (profile.roof === 'windDeflector') {
    // Kamyonet kabin üstü aerodinamik rüzgarlık!
    const def = new THREE.Mesh(new THREE.BoxGeometry(B.W * 0.84, 0.68, 0.95), paintMat);
    def.position.set(0, B.roofY + 0.24, fz - 0.96);
    def.rotation.x = -0.45;
    track(chassis, def);
  } else if (profile.roof === 'markerLights') {
    // Dolmuş tavan sarı konum lambaları + ön cam içi ışıklı hat tabelası!
    for (const mx of [-0.55, 0, 0.55]) {
      const mk = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.04, 0.06), K.amberLed);
      mk.position.set(mx, B.roofY - 0.06, B.glassMaxZ + 0.02);
      track(chassis, mk);
    }
    const dTex = makeLedBoardTex('TAKSİM · BEŞİKTAŞ', 'KADIKÖY  DOLMUŞ', '#ffea00', '#0a1628');
    const dMat = new THREE.MeshStandardMaterial({ map: dTex, emissive: 0xffffff, emissiveMap: dTex, emissiveIntensity: 1.25, roughness: 0.2 });
    disposables.push(dMat);
    const dBoard = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.22), dMat);
    dBoard.position.set(0, profile.y.belt + 0.28, B.glassMaxZ - 0.20);
    dBoard.rotation.x = -0.35;
    track(chassis, dBoard);
  }

  // Köpekbalığı yüzgeci (shark-fin) tavan anteni
  if (profile.sharkFin) {
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0); finShape.lineTo(0.16, 0); finShape.lineTo(0.03, 0.068); finShape.quadraticCurveTo(0.0, 0.06, 0, 0);
    const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.026, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.005, bevelSegments: 2 });
    finGeo.rotateY(Math.PI / 2); finGeo.translate(-0.013, 0, 0.08);
    disposables.push(finGeo);
    const fin = new THREE.Mesh(finGeo, K.piano);
    fin.position.set(0, B.roofY - 0.024, Math.max(rz + 0.65, B.glassMinZ + 0.42));
    track(chassis, fin);
  }

  // Çift ön cam sileceği
  for (const [wx, rot] of [[-0.22, -0.08], [0.28, -0.14]]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(Math.min(0.54, B.W * 0.28), 0.014, 0.018), K.plastic);
    arm.position.set(wx, profile.y.belt + 0.12, B.glassMaxZ + 0.05);
    arm.rotation.set(0.45, rot, 0.06);
    track(chassis, arm);
  }

  // 9) Yan Gövde Donanımları (Basamak, Ranger Rollbar, Range Rover Solungaç, Kamyon Yan Koruma, Süper Spor Aero Kanatçık, İETT/Dolmuş/Ambulans Gövde Kaplaması)
  if (profile.side === 'steps' || profile.side === 'rollbarSteps') {
    for (const sx of [-1, 1]) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.045, B.L * 0.42), K.plastic);
      step.position.set(sx * (B.halfW + 0.02), B.minY - 0.02, 0.15);
      track(chassis, step);
      const sTrim = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.032, B.L * 0.40), K.satinSilver);
      sTrim.position.set(sx * (B.halfW + 0.085), B.minY - 0.02, 0.15);
      track(chassis, sTrim);
    }
  }
  if (profile.side === 'rollbarSteps') {
    // Ford Ranger Siyah Boru Spor Roll-Bar + Kasa İçi Havuz Kaplaması
    const rbZ = B.glassMinZ - 0.12;
    const rbTop = B.roofY - 0.04;
    const topBar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, B.W * 0.78, 12).rotateZ(Math.PI / 2), K.plastic);
    topBar.position.set(0, rbTop, rbZ); track(chassis, topBar);
    for (const sx of [-1, 1]) {
      const rx = sx * (B.W * 0.39);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.62, 12), K.plastic);
      post.position.set(rx, rbTop - 0.30, rbZ); track(chassis, post);
      const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.030, 0.85, 12), K.plastic);
      brace.position.set(rx, rbTop - 0.28, rbZ - 0.36); brace.rotation.x = 0.85; track(chassis, brace);
    }
    const liner = new THREE.Mesh(new THREE.BoxGeometry(B.W * 0.80, 0.06, Math.abs(rbZ - rz) - 0.25), K.plastic);
    liner.position.set(0, profile.y.belt - 0.18, (rbZ + rz) * 0.5);
    track(chassis, liner);
  } else if (profile.side === 'gills') {
    // Range Rover ikonik dikey gümüş ön kapı solungaçları
    for (const sx of [-1, 1]) {
      const gill = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.42, 0.12), K.satinSilver);
      gill.position.set(sx * (B.halfW + 0.005), profile.y.belt - 0.24, 0.92);
      track(chassis, gill);
    }
  } else if (profile.side === 'underrun') {
    // Kamyonet alüminyum yan koruma demirleri + kehribar kasa konum lambaları
    for (const sx of [-1, 1]) {
      for (const uy of [0.46, 0.64]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.07, 2.75), K.satinSilver);
        bar.position.set(sx * (B.halfW - 0.04), uy, 0.45);
        track(chassis, bar);
      }
      for (const mz of [1.4, -0.4, -2.4]) {
        const mk = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.12), K.amberLed);
        mk.position.set(sx * (B.halfW + 0.008), 1.15, mz);
        track(chassis, mk);
      }
    }
  } else if (profile.side === 'intakeAero') {
    // Süper Spor / Kupe karbon yan marşpiyel & hava giriş kanatçığı
    for (const sx of [-1, 1]) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, B.L * 0.46), K.carbon);
      skirt.position.set(sx * (B.halfW + 0.005), B.minY + 0.03, -0.05);
      track(chassis, skirt);
    }
  } else if (profile.side === 'busMirrors') {
    // İETT Otobüsü dev kavisli kollu yan aynalar
    for (const sx of [-1, 1]) {
      const mGrp = new THREE.Group();
      mGrp.position.set(sx * (B.halfW + 0.01), 2.15, fz - 0.18);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.045, 0.045), K.plastic);
      arm.position.set(sx * 0.12, 0.14, 0.12); mGrp.add(arm);
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.42, 0.16), K.piano);
      body.position.set(sx * 0.24, 0, 0.18); mGrp.add(body);
      const gl = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.36), K.mirrorGlass);
      gl.position.set(sx * 0.24, 0, 0.095); gl.rotation.y = Math.PI; mGrp.add(gl);
      track(chassis, mGrp);
    }
  }

  // Gövdeye yapışık büyük yan kaplamalar (Ambulans, Dolmuş, İETT — sürgülü/arka kapı farkını aşar!)
  if (profile.livery === 'ambulans' || profile.livery === 'dolmus' || profile.livery === 'iett') {
    const livMat = new THREE.MeshStandardMaterial({ map: makeLiveryTex(profile.livery, profile.plate, true), transparent: true, roughness: 0.34, metalness: 0.08, polygonOffset: true, polygonOffsetFactor: -3 });
    disposables.push(livMat);
    const panelLen = profile.cls === 'bus' ? 5.6 : 2.95;
    const panelH = profile.cls === 'bus' ? 0.68 : 0.62;
    const panelY = profile.cls === 'bus' ? 1.15 : 1.05;
    const panelZ = profile.cls === 'bus' ? -0.2 : -0.58;
    for (const sx of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(panelLen, panelH), livMat);
      strip.position.set(sx * (B.halfW + 0.018), panelY, panelZ);
      strip.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      strip.castShadow = false; strip.receiveShadow = true;
      track(chassis, strip);
    }
  }

  // (Polis modellerinde GLB kaputunda zaten yerleşik POLİS yazısı mevcut — çakışma olmaması için ikincil düzlem eklenmez)

  // 10) Kapılara Bağlı 3D Aynalar (LED sinyalli), 3D Kapı Kolları & Kapıyla Açılan Kaplama Şeritleri!
  // Şasi koordinatından kapı-yerel koordinata çevrim (targetWorldY - door.position.y) sayesinde tüm 34 GLB'de sıfır kayma!
  const doorLivF = (profile.livery === 'taxiYellow' || profile.livery === 'taxiTurkuaz' || profile.livery === 'taxiVip' || profile.livery === 'polis')
    ? new THREE.MeshStandardMaterial({ map: makeLiveryTex(profile.livery, profile.plate, true), transparent: true, roughness: 0.35, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -3 })
    : null;
  const doorLivR = doorLivF
    ? new THREE.MeshStandardMaterial({ map: makeLiveryTex(profile.livery, profile.plate, false), transparent: true, roughness: 0.35, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -3 })
    : null;
  if (doorLivF) disposables.push(doorLivF, doorLivR);

  const handleMat = (profile.cls === 'super' || profile.cls === 'coupe' || profile.brand === 'bmw') ? paintMat : K.chrome;

  for (const sideKey of ['FL', 'FR', 'RL', 'RR']) {
    const door = doors[sideKey];
    if (!door) continue;
    // Arka çift kanatlı kargo kapılarını (transit/ambulans/truck RL/RR) yan kapı aksesuarından hariç tut!
    if (Math.abs(door.position.z - rz) < 0.45) continue;
    if (profile.cls === 'bus') continue;

    const isLeft = sideKey.endsWith('L');
    const isFront = sideKey.startsWith('F');
    const sx = isLeft ? 1 : -1;

    // Kapının yerel Z sınırlarını doğrudan ölç
    const dBox = new THREE.Box3();
    door.traverse((o) => { if (o.isMesh && o.geometry) { o.geometry.computeBoundingBox(); dBox.union(o.geometry.boundingBox); } });
    const dMinZ = dBox.isEmpty() ? -1.05 : dBox.min.z;
    const dMaxZ = dBox.isEmpty() ? 0 : dBox.max.z;
    const dLen = Math.max(0.65, dMaxZ - dMinZ);
    const dMidZ = (dMinZ + dMaxZ) * 0.5;
    const skinX = sx * Math.max(0.018, Math.min(0.045, B.halfW - Math.abs(door.position.x) + 0.012));

    // 3D Kapı Kolu (tam bel çizgisinin hemen altında)
    const handleWorldY = profile.y.belt - 0.02;
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.026, 0.145), handleMat);
    handle.position.set(skinX + sx * 0.008, handleWorldY - door.position.y, dMinZ + 0.22);
    track(door, handle);

    // Kapı kaplaması (Sarı Taksi / Turkuaz / VIP / Polis) — gölgesiz, sac yüzeyine yapışık, kapıyla açılır!
    if (doorLivF) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(0.96, dLen * 0.86), profile.livery === 'polis' ? 0.30 : 0.23), isFront ? doorLivF : doorLivR);
      strip.position.set(skinX + sx * 0.002, (profile.y.belt - 0.22) - door.position.y, dMidZ);
      strip.rotation.y = isLeft ? Math.PI / 2 : -Math.PI / 2;
      strip.castShadow = false; strip.receiveShadow = true;
      track(door, strip);
    }

    // Ön kapılarda 3D Yan Ayna (Süper Spor'da GLB çamurluk aynaları zaten özgün — çift ayna oluşmasın!)
    if (isFront && profile.cls !== 'super') {
      const mGrp = new THREE.Group();
      const mirWorldY = Math.max(profile.y.belt + 0.08, B.glassMinY + 0.03);
      mGrp.position.set(skinX - sx * 0.005, mirWorldY - door.position.y, dMaxZ - 0.22);
      if (profile.side === 'commercialMirrors' || profile.cls === 'truck') {
        // Büyük ticari/kamyonet çift kollu dikey ayna
        const armU = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.024, 0.03), K.plastic);
        armU.position.set(sx * 0.08, 0.10, 0); mGrp.add(armU);
        const armL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.024, 0.03), K.plastic);
        armL.position.set(sx * 0.08, -0.10, 0); mGrp.add(armL);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.28, 0.12), K.plastic);
        cap.position.set(sx * 0.16, 0, -0.02); mGrp.add(cap);
        const gl = new THREE.Mesh(new THREE.PlaneGeometry(0.105, 0.24), K.mirrorGlass);
        gl.position.set(sx * 0.16, 0, -0.082); gl.rotation.y = Math.PI; mGrp.add(gl);
      } else {
        // Aerodinamik binek/SUV/spor yan ayna (gövde rengi kapak + siyah alt + amber LED sinyal + ayna camı)
        const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.04, 0.06), K.piano);
        stalk.position.x = sx * 0.04; mGrp.add(stalk);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.092, 0.092), profile.cls === 'super' ? K.carbon : paintMat);
        cap.position.set(sx * 0.125, 0.02, -0.02); cap.rotation.y = sx * -0.18; cap.castShadow = true; mGrp.add(cap);
        const capBot = new THREE.Mesh(new THREE.BoxGeometry(0.152, 0.028, 0.094), K.piano);
        capBot.position.set(sx * 0.125, -0.02, -0.02); capBot.rotation.y = sx * -0.18; mGrp.add(capBot);
        const turnLed = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.012, 0.018), K.amberLed);
        turnLed.position.set(sx * 0.13, 0.005, 0.030); turnLed.rotation.y = sx * -0.18; mGrp.add(turnLed);
        const mGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.076), K.mirrorGlass);
        mGlass.position.set(sx * 0.125, 0.02, -0.068); mGlass.rotation.y = Math.PI + sx * -0.18; mGrp.add(mGlass);
      }
      track(door, mGrp);
    }
  }

  let strobeT = 0;
  const hasStrobe = profile.roof === 'policeBar' || profile.roof === 'ambulansBar';

  return {
    objects: created,
    update(steerAngle, brakeOn, headPower, dt = 0.016) {
      interior.steerWheel.rotation.z = -steerAngle * 2.2;
      brakeLedMat.emissiveIntensity = brakeOn ? 3.5 : headPower > 0 ? 1.5 : 0.7;
      tailMat.emissiveIntensity = brakeOn ? 1.8 : headPower > 0 ? 0.55 : 0.18;
      drlMat.emissiveIntensity = headPower > 0 ? 3.4 : 1.7;
      plateLedMat.emissiveIntensity = headPower > 0 ? 2.4 : 0.0;
      taxiMeterGlowMat.emissiveIntensity = headPower > 0 ? 2.4 : 1.1;
      if (hasStrobe) {
        strobeT += dt;
        const phase = Math.floor(strobeT * 8.5) % 4;
        const isAmb = profile.roof === 'ambulansBar';
        if (isAmb) {
          strobeBlueMat.emissiveIntensity = (phase === 0 || phase === 2) ? 4.8 : 0.6;
        } else {
          strobeRedMat.emissiveIntensity = (phase === 0 || phase === 1) ? 4.6 : 0.35;
          strobeBlueMat.emissiveIntensity = (phase === 2 || phase === 3) ? 4.8 : 0.35;
        }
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

// Geriye dönük uyumluluk
export function upgradeTaxiToAAA(opts) {
  return upgradeVehicleToAAA({ ...opts, type: 'taxi' });
}
