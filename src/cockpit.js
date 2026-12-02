import * as THREE from 'three';

// Araç içi (birinci şahıs) kokpit: dış model gizlenir, yerine aracın ölçülerinden üretilen basit bir kokpit çizilir.
// Kokpit oyuncu aracının gövdesine (chassis) bağlıdır: yalpalama/yunuslama ile birlikte hareket eder.
// Yerel eksen: +z ileri, +y yukarı, +x sol (sürücü tarafı; Türkiye'de soldan direksiyon).

// Kaput uzunluğu (ön cam dibinden tampona): kabinli araçlarda neredeyse yok
const NOSE = { bus: 0.25, truck: 0.35, transit: 0.95, ambulans: 0.95, vito: 1.0, doblo: 1.05 };

export function createCockpit(playerCar) {
  const group = new THREE.Group();
  group.visible = false;
  playerCar.chassis.add(group);

  const dashMat = new THREE.MeshStandardMaterial({ color: 0x1b1d21, roughness: 0.85 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x2b2e34, roughness: 0.7 });
  const linerMat = new THREE.MeshStandardMaterial({ color: 0x5e5a55, roughness: 0.95 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.55 });
  // ayna gerçek yansıma çizmez (pahalı); gökyüzü/yol yansıtıyormuş gibi açık gri-mavi
  const mirrorMat = new THREE.MeshStandardMaterial({ color: 0x7d8a96, emissive: 0x3a4652, roughness: 0.25, metalness: 0.4 });
  const paintMat = new THREE.MeshStandardMaterial({ color: 0xf2b01e, roughness: 0.35, metalness: 0.2 });

  // Gösterge: tuvale çizilen hız ve devir saatleri, gece kendi ışığıyla görünür
  const gc = document.createElement('canvas');
  gc.width = 512; gc.height = 192;
  const g2 = gc.getContext('2d');
  const gaugeTex = new THREE.CanvasTexture(gc);
  gaugeTex.colorSpace = THREE.SRGBColorSpace;
  const gaugeMat = new THREE.MeshStandardMaterial({ map: gaugeTex, emissive: 0xffffff, emissiveMap: gaugeTex, emissiveIntensity: 0.35, roughness: 0.4 });

  function drawGauges(kmh, rpm) {
    g2.fillStyle = '#0b0c0e';
    g2.fillRect(0, 0, 512, 192);
    const dial = (cx, v, max, step, label) => {
      const R = 82, a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
      g2.strokeStyle = '#3a3d44'; g2.lineWidth = 6;
      g2.beginPath(); g2.arc(cx, 96, R, a0, a1); g2.stroke();
      g2.strokeStyle = '#d8d4c8'; g2.lineWidth = 3; g2.fillStyle = '#d8d4c8'; g2.font = 'bold 15px sans-serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
      for (let s = 0; s <= max; s += step) {
        const a = a0 + ((a1 - a0) * s) / max, c = Math.cos(a), si = Math.sin(a);
        g2.beginPath(); g2.moveTo(cx + c * (R - 12), 96 + si * (R - 12)); g2.lineTo(cx + c * R, 96 + si * R); g2.stroke();
        g2.fillText(String(label(s)), cx + c * (R - 28), 96 + si * (R - 28));
      }
      const a = a0 + (a1 - a0) * Math.min(1, Math.max(0, v / max));
      g2.strokeStyle = '#ff6a2a'; g2.lineWidth = 4;
      g2.beginPath(); g2.moveTo(cx, 96); g2.lineTo(cx + Math.cos(a) * (R - 8), 96 + Math.sin(a) * (R - 8)); g2.stroke();
      g2.fillStyle = '#ff6a2a'; g2.beginPath(); g2.arc(cx, 96, 6, 0, Math.PI * 2); g2.fill();
    };
    dial(128, kmh, 240, 20, (s) => s);
    dial(384, rpm, 8000, 1000, (s) => s / 1000);
    g2.fillStyle = '#f4efe2'; g2.font = 'bold 30px sans-serif'; g2.textAlign = 'center';
    g2.fillText(String(Math.round(kmh)), 128, 150);
    g2.font = '13px sans-serif'; g2.fillStyle = '#9a968d';
    g2.fillText('km/h', 128, 172);
    g2.fillText('x1000 d/dk', 384, 172);
    gaugeTex.needsUpdate = true;
  }

  let built = '', wheel = null, eye = new THREE.Vector3(), lastDraw = -1;

  const box = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.receiveShadow = true; group.add(m); return m; };
  // a'dan b'ye uzanan ince çubuk (ön direkler)
  const strut = (a, b, t, mat) => {
    const len = a.distanceTo(b), m = new THREE.Mesh(new THREE.BoxGeometry(t, len, t * 1.6), mat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  function build(type, spec) {
    for (const c of [...group.children]) { group.remove(c); c.geometry?.dispose(); }
    const { L, W, H } = spec;
    const tall = H >= 1.8;
    const nose = NOSE[type] ?? (tall ? 1.25 : 1.35);
    const front = L / 2;
    const shieldZ = front - nose; // ön cam dibi
    const eyeY = tall ? Math.min(H - 0.42, 2.3) : H - 0.27;
    const belt = eyeY - (tall ? 0.5 : 0.3); // kapı/kaput çizgisi: gözün altında (otobüste panel görünsün)
    const eyeZ = shieldZ - 0.95;
    const seatX = W * 0.2;
    eye.set(seatX, eyeY, eyeZ);
    const hw = W / 2 - 0.06;

    // kaput: ön cam dibinden tampona, panelle aynı hizadan başlayıp hafif aşağı eğimli
    if (nose > 0.3) {
      const hood = box(W * 0.94, 0.04, nose, paintMat, 0, belt - 0.06, shieldZ + nose / 2);
      hood.rotation.x = Math.atan2(0.14, nose);
    }
    // gösterge paneli: üstü kaput hizasında (kaput üzerinden görünsün), arka yüzü gözden ~0,55 m önde
    const dashD = 0.42, dashTop = belt - 0.02;
    box(W - 0.14, 0.34, dashD, dashMat, 0, dashTop - 0.17, shieldZ - dashD / 2);
    box(W - 0.14, 0.02, 0.2, trimMat, 0, dashTop, shieldZ - 0.08); // ön cam dibi örtüsü
    // gösterge yuvası: panelin üstünde, sürücü önünde çıkıntı; göstergeler direksiyonun üst yayının üzerinden görünür
    // yükseklik göze göre: direksiyonun üst yayının (göz −0,29 m) üzerinden görünür, yuva ince ki yolu kapatmasın
    const gz = shieldZ - dashD - 0.005, gy = eyeY - 0.25;
    const bTop = Math.max(dashTop, gy + 0.065), bBot = gy - 0.065;
    box(0.38, bTop - bBot, 0.14, dashMat, seatX, (bTop + bBot) / 2, gz + 0.07);
    const gauge = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.112), gaugeMat);
    gauge.position.set(seatX, gy, gz - 0.002);
    gauge.rotation.set(0.15, Math.PI, 0);
    group.add(gauge);
    box(0.4, 0.015, 0.05, dashMat, seatX, bTop + 0.01, gz + 0.015); // gösterge siperliği (göstergeleri kapatmasın)
    // orta konsol ekranı
    box(0.22, 0.13, 0.02, trimMat, 0, dashTop - 0.12, gz - 0.01);

    // direksiyon
    wheel = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.02, 10, 36), wheelMat);
    wheel.add(rim);
    for (const a of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.17, 0.018), wheelMat);
      sp.position.set(Math.sin(a) * 0.085, -Math.cos(a) * 0.085, 0);
      sp.rotation.z = a;
      wheel.add(sp);
    }
    wheel.add(new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 20).rotateX(Math.PI / 2), wheelMat));
    const tilt = tall ? 0.95 : 0.38; // üst yay öne yatık; otobüs/kamyonda daha yatık
    const holder = new THREE.Group();
    holder.position.set(seatX, eyeY - 0.46, eyeZ + 0.42);
    holder.rotation.x = tilt;
    holder.add(wheel);
    group.add(holder);
    // direksiyon kolonu
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.4, 12), dashMat);
    col.position.set(0, 0, 0.22); col.rotation.x = Math.PI / 2;
    holder.add(col);

    // ön direkler: panel köşesinden ön cam başlığına (başlık gözün ~0,45 m önünde, kabinlide daha önde)
    const roofY = H - 0.06, roofZ = tall ? shieldZ - 0.2 : eyeZ + 0.45;
    for (const s of [-1, 1]) strut(new THREE.Vector3(s * hw, dashTop, shieldZ - 0.02), new THREE.Vector3(s * (hw - 0.08), roofY, roofZ), 0.05, trimMat);
    // tavan başlığı ve döşeme
    box(W - 0.1, 0.1, 0.3, trimMat, 0, roofY - 0.02, roofZ - 0.1);
    box(W - 0.1, 0.03, 2.2, linerMat, 0, roofY + 0.02, roofZ - 1.3);
    // güneşlikler
    for (const s of [-1, 1]) box(0.36, 0.02, 0.18, linerMat, s * W * 0.22, roofY - 0.08, roofZ - 0.16);
    // dikiz aynası: ön cam başlığında, ortada
    box(0.2, 0.055, 0.02, mirrorMat, 0, roofY - 0.11, roofZ + 0.06);
    box(0.02, 0.06, 0.02, trimMat, 0, roofY - 0.06, roofZ + 0.07);
    // kapılar (cam çizgisinin altı) ve kapı üst pervazı
    for (const s of [-1, 1]) {
      box(0.06, belt - 0.35, 1.6, dashMat, s * hw, 0.35 + (belt - 0.35) / 2, eyeZ + 0.1);
      box(0.1, 0.04, 1.6, trimMat, s * (hw - 0.02), belt, eyeZ + 0.1);
      // orta direk (yana bakınca görünür)
      box(0.08, roofY - belt, 0.12, trimMat, s * (hw - 0.02), belt + (roofY - belt) / 2, eyeZ - 0.55);
    }
    lastDraw = -1;
  }

  return {
    group,
    // kamera için sürücü göz konumu (gövdenin yerel ekseninde)
    eye,
    setActive(on) {
      group.visible = on;
    },
    update(speed, steer, rpm, now) {
      const spec = playerCar.spec;
      if (!spec) return;
      const key = `${playerCar.type}|${spec.L}`;
      if (key !== built) { build(playerCar.type, spec); built = key; }
      if (playerCar.color != null) paintMat.color.setHex(playerCar.color);
      if (wheel) wheel.rotation.z += (-steer * 2.4 - wheel.rotation.z) * 0.35;
      if (now - lastDraw > 100) { drawGauges(Math.abs(speed) * 3.6, rpm || 0); lastDraw = now; }
    },
    setNight(k) {
      gaugeMat.emissiveIntensity = 0.35 + k * 1.2;
      mirrorMat.emissiveIntensity = 1 - k * 0.92; // gece pozlaması yükselince ayna beyaza çıkmasın
    },
  };
}
