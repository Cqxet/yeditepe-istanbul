import * as THREE from 'three';

function makeCanvasTex(w, h, draw, srgb = true, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeRng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// Fotoğraf dokusu (Poly Haven, CC0): yüklenene kadar yordamsal doku görünür
function photo(tex, url) {
  const img = new Image();
  img.onload = () => { tex.dispose(); tex.image = img; tex.needsUpdate = true; };
  img.src = import.meta.env.BASE_URL + url;
  return tex;
}

export function createTextures() {
  const rnd = makeRng(410054);

  // ---------- Asfalt (çizgisiz, dünya-UV ile döşenir; kavşakta çakışma görünmez) ----------
  const roadAsphalt = makeCanvasTex(512, 512, (g, W, H) => {
    g.fillStyle = '#54575c';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 26000; i++) {
      const v = 60 + Math.floor(rnd() * 56);
      g.fillStyle = `rgba(${v},${v},${v + 3},0.34)`;
      g.fillRect(rnd() * W, rnd() * H, 1.6, 1.6);
    }
    // büyük lekeler + yama
    for (let i = 0; i < 26; i++) {
      const x = rnd() * W, y = rnd() * H, r = 20 + rnd() * 60;
      const gr = g.createRadialGradient(x, y, 2, x, y, r);
      gr.addColorStop(0, rnd() < 0.5 ? 'rgba(28,30,34,0.20)' : 'rgba(120,122,126,0.13)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    g.strokeStyle = 'rgba(24,25,28,0.35)';
    g.lineWidth = 1.2;
    for (let i = 0; i < 9; i++) {
      g.beginPath();
      let x = rnd() * W, y = rnd() * H;
      g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (rnd() - 0.5) * 60; y += (rnd() - 0.5) * 60; g.lineTo(x, y); }
      g.stroke();
    }
  });

  const stones = (base, lo, span, rows, cols) => makeCanvasTex(512, 512, (g, W, H) => {
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);
    const rh = H / rows, cw = W / cols;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const x = c * cw + off, y = r * rh;
        const shade = lo + Math.floor(rnd() * span), warm = Math.floor(rnd() * 12);
        g.fillStyle = `rgb(${shade + warm},${shade + Math.floor(warm * 0.6)},${shade})`;
        g.fillRect(x + 1.5, y + 1.5, cw - 3, rh - 3);
        g.fillStyle = 'rgba(255,255,255,0.12)';
        g.fillRect(x + 2, y + 2, cw - 4, 2);
      }
    }
  });
  const roadCobble = stones('#5a5854', 112, 48, 24, 16);
  const sidewalkTex = stones('#8f8a82', 158, 22, 16, 16);

  // ---------- Arazi detay gürültüsü (köşe rengiyle çarpılır) ----------
  const groundTex = makeCanvasTex(512, 512, (g, W, H) => {
    g.fillStyle = '#e8e8e6';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 26000; i++) {
      const v = 196 + Math.floor(rnd() * 58);
      g.fillStyle = `rgba(${v},${v},${v - 5},0.35)`;
      g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 3, 1 + rnd() * 3);
    }
  });

  // ---------- Ray dokuları ----------
  const tramTrackTex = makeCanvasTex(128, 128, (g, W, H) => {
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(60,58,55,0.55)';
    g.fillRect(22, 0, 14, H);
    g.fillRect(W - 36, 0, 14, H);
    g.fillStyle = '#b9c2cc';
    g.fillRect(26, 0, 5, H);
    g.fillRect(W - 31, 0, 5, H);
  });
  const railTrackTex = makeCanvasTex(256, 256, (g, W, H) => {
    g.fillStyle = '#7d766d';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 9000; i++) {
      const v = 84 + Math.floor(rnd() * 70);
      g.fillStyle = `rgb(${v},${v - 4},${v - 10})`;
      g.fillRect(rnd() * W, rnd() * H, 3, 3);
    }
    g.fillStyle = '#8f8a82';
    for (let y = 4; y < H; y += 43) g.fillRect(34, y, W - 68, 17);
    for (const x of [78, W - 90]) {
      g.fillStyle = '#4a3a30';
      g.fillRect(x, 0, 12, H);
      g.fillStyle = '#cfd6dd';
      g.fillRect(x + 4, 0, 4, H);
    }
  });

  // ---------- Alaturka kiremit ----------
  const roofTileTex = makeCanvasTex(256, 256, (g, W, H) => {
    g.fillStyle = '#b9b2ac';
    g.fillRect(0, 0, W, H);
    for (let y = 0; y < H; y += 16) for (let x = 0; x < W; x += 16) {
      const s = Math.floor(rnd() * 46);
      g.fillStyle = `rgb(${205 + s},${200 + s},${196 + s})`;
      g.fillRect(x + 1, y + 1, 14, 14);
      g.fillStyle = 'rgba(0,0,0,0.26)';
      g.fillRect(x, y + 13, 16, 3);
      g.fillStyle = 'rgba(0,0,0,0.14)';
      g.fillRect(x + 12, y, 4, 16);
    }
  });
  const roofFlatTex = makeCanvasTex(256, 256, (g, W, H) => {
    g.fillStyle = '#d4d2ce';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 5000; i++) {
      const v = 170 + Math.floor(rnd() * 70);
      g.fillStyle = `rgba(${v},${v},${v - 3},0.4)`;
      g.fillRect(rnd() * W, rnd() * H, 3, 3);
    }
    g.fillStyle = 'rgba(60,60,60,0.2)';
    for (let y = 0; y < H; y += 64) g.fillRect(0, y, W, 2);
  });

  const haloTex = makeCanvasTex(128, 128, (g, W, H) => {
    const gr = g.createRadialGradient(W / 2, H / 2, 2, W / 2, H / 2, W / 2);
    gr.addColorStop(0, 'rgba(255,244,210,1)');
    gr.addColorStop(0.22, 'rgba(255,212,135,0.65)');
    gr.addColorStop(0.55, 'rgba(255,180,90,0.18)');
    gr.addColorStop(1, 'rgba(255,160,60,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
  }, true, false);

  photo(roadAsphalt, 'textures/asphalt.jpg');
  photo(groundTex, 'textures/concrete.jpg');

  return { roadAsphalt, roadCobble, sidewalkTex, groundTex, tramTrackTex, railTrackTex, roofTileTex, roofFlatTex, haloTex };
}
