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

  const dashMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.82 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.65, metalness: 0.15 });
  const chromeMat = new THREE.MeshPhysicalMaterial({ color: 0xdce2e8, metalness: 0.94, roughness: 0.12 });
  const linerMat = new THREE.MeshStandardMaterial({ color: 0x585550, roughness: 0.95 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x121316, roughness: 0.52 });
  // ayna gerçek yansıma çizmez (pahalı); gökyüzü/yol yansıtıyormuş gibi açık gri-mavi
  const mirrorMat = new THREE.MeshPhysicalMaterial({ color: 0x5c6a78, emissive: 0x222c36, roughness: 0.12, metalness: 0.72, clearcoat: 0.9 });
  const paintMat = new THREE.MeshPhysicalMaterial({ color: 0xebaa10, roughness: 0.28, metalness: 0.26, clearcoat: 0.72, clearcoatRoughness: 0.14 });

  // Dijital üst gösterge (Taksilerde canlı taksimetre, Polis'te MDT/Çakar, Togg'da EV batarya, İETT/Dolmuş'ta hat ekranı)
  const mc = document.createElement('canvas');
  mc.width = 256; mc.height = 96;
  const mg = mc.getContext('2d');
  const meterTex = new THREE.CanvasTexture(mc);
  meterTex.colorSpace = THREE.SRGBColorSpace;
  const meterMat = new THREE.MeshStandardMaterial({ map: meterTex, emissive: 0xffffff, emissiveMap: meterTex, emissiveIntensity: 1.15, roughness: 0.25 });
  let tripMeters = 0;
  function drawDashDisplay(type, kmh) {
    mg.fillStyle = '#090a0c';
    mg.fillRect(0, 0, 256, 96);
    mg.strokeStyle = '#2c3038'; mg.lineWidth = 4; mg.strokeRect(3, 3, 250, 90);
    if (type === 'polis' || type === 'polissuv') {
      mg.fillStyle = '#0f47a1'; mg.fillRect(8, 8, 240, 30);
      mg.fillStyle = '#ffffff'; mg.font = 'bold 17px sans-serif'; mg.textAlign = 'center';
      mg.fillText('EMNİYET MDT · 112 ACİL', 128, 29);
      mg.fillStyle = '#38bdf8'; mg.font = 'bold 20px monospace';
      mg.fillText(`RADAR: ${Math.round(kmh)} km/h`, 128, 62);
      mg.fillStyle = '#ef4444'; mg.font = 'bold 14px sans-serif';
      mg.fillText('● ÇAKAR AKTİF · DEVRIYE', 128, 84);
    } else if (type === 'togg') {
      mg.fillStyle = '#14b8a6'; mg.font = 'bold 24px monospace'; mg.textAlign = 'left';
      mg.fillText('TOGG T10X', 14, 34);
      mg.fillStyle = '#e2e8f0'; mg.font = 'bold 22px monospace'; mg.textAlign = 'right';
      mg.fillText('%88', 242, 34);
      mg.fillStyle = '#22c55e'; mg.fillRect(14, 48, 198, 12);
      mg.strokeStyle = '#475569'; mg.lineWidth = 2; mg.strokeRect(14, 48, 228, 12);
      mg.fillStyle = '#94a3b8'; mg.font = 'bold 14px sans-serif'; mg.textAlign = 'left';
      mg.fillText('MENZİL: 412 km · EV', 14, 82);
    } else if (type === 'bus' || type === 'dolmus') {
      mg.fillStyle = '#ffb300'; mg.font = 'bold 24px monospace'; mg.textAlign = 'center';
      mg.fillText(type === 'bus' ? '34AS KADIKÖY' : 'TAKSİM · KADIKÖY', 128, 40);
      mg.fillStyle = '#e2e8f0'; mg.font = 'bold 15px sans-serif';
      mg.fillText(type === 'bus' ? 'İETT · SONRAKİ: EMİNÖNÜ' : 'SARI DOLMUŞ · 34 M 4018', 128, 74);
    } else {
      const tl = 42.0 + (tripMeters / 1000) * 28.0;
      mg.fillStyle = '#ff3b2f'; mg.font = 'bold 42px monospace'; mg.textAlign = 'right';
      mg.fillText(`${tl.toFixed(2)} TL`, 242, 50);
      mg.fillStyle = '#22c55e'; mg.font = 'bold 16px sans-serif'; mg.textAlign = 'left';
      mg.fillText(kmh > 1 ? 'MEŞGUL · TARİFE 1' : 'BOŞ · İSTANBUL', 14, 80);
      mg.fillStyle = '#f59e0b'; mg.textAlign = 'right';
      mg.fillText(`${(tripMeters / 1000).toFixed(2)} km`, 242, 80);
    }
    meterTex.needsUpdate = true;
  }

  // Orta konsol multimedya / İstanbul navigasyon ekranı
  const nc = document.createElement('canvas');
  nc.width = 256; nc.height = 144;
  const ng = nc.getContext('2d');
  ng.fillStyle = '#0c131d'; ng.fillRect(0, 0, 256, 144);
  ng.strokeStyle = '#1f497a'; ng.lineWidth = 10;
  ng.beginPath(); ng.moveTo(0, 120); ng.quadraticCurveTo(120, 60, 256, 30); ng.stroke();
  ng.strokeStyle = '#38bdf8'; ng.lineWidth = 3;
  ng.beginPath(); ng.moveTo(20, 130); ng.lineTo(128, 72); ng.lineTo(220, 20); ng.stroke();
  ng.fillStyle = '#f59e0b'; ng.beginPath(); ng.arc(128, 72, 6, 0, Math.PI * 2); ng.fill();
  ng.fillStyle = '#e2e8f0'; ng.font = 'bold 14px sans-serif'; ng.fillText('İSTANBUL NAV · FM 92.0', 12, 22);
  const navTex = new THREE.CanvasTexture(nc);
  navTex.colorSpace = THREE.SRGBColorSpace;
  const navMat = new THREE.MeshStandardMaterial({ map: navTex, emissive: 0xffffff, emissiveMap: navTex, emissiveIntensity: 0.55, roughness: 0.2 });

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

    // kaput: ön cam dibinden tampona, iki yan çamurluk yükseltisiyle gerçekçi otomotiv profili
    if (nose > 0.3) {
      const hood = box(W * 0.94, 0.04, nose, paintMat, 0, belt - 0.06, shieldZ + nose / 2);
      hood.rotation.x = Math.atan2(0.14, nose);
      for (const sx of [-1, 1]) {
        const ridge = box(W * 0.16, 0.022, nose * 0.96, paintMat, sx * W * 0.36, belt - 0.042, shieldZ + nose / 2);
        ridge.rotation.x = Math.atan2(0.14, nose);
      }
    }
    // gösterge paneli: üstü kaput hizasında (kaput üzerinden görünsün), arka yüzü gözden ~0,55 m önde
    const dashD = 0.42, dashTop = belt - 0.02;
    box(W - 0.14, 0.34, dashD, dashMat, 0, dashTop - 0.17, shieldZ - dashD / 2);
    box(W - 0.14, 0.02, 0.2, trimMat, 0, dashTop, shieldZ - 0.08); // ön cam dibi örtüsü
    // gösterge yuvası: direksiyon üst yayının tam içinden engelsiz okunan hız/devir kadranları
    const gz = shieldZ - dashD - 0.005, gy = eyeY - 0.245;
    const bTop = Math.max(dashTop, gy + 0.072), bBot = gy - 0.072;
    box(0.40, bTop - bBot, 0.14, dashMat, seatX, (bTop + bBot) / 2, gz + 0.07);
    const gauge = new THREE.Mesh(new THREE.PlaneGeometry(0.33, 0.125), gaugeMat);
    gauge.position.set(seatX, gy, gz - 0.016);
    gauge.rotation.set(-0.08, Math.PI, 0);
    group.add(gauge);
    box(0.42, 0.016, 0.06, dashMat, seatX, bTop + 0.008, gz + 0.012); // gösterge siperliği
    // orta konsol multimedya ekranı + klima menfezleri + taksilerde canlı dijital taksimetre
    box(0.24, 0.145, 0.025, trimMat, 0, dashTop - 0.068, gz - 0.01);
    const navScr = new THREE.Mesh(new THREE.PlaneGeometry(0.215, 0.12), navMat);
    navScr.position.set(0, dashTop - 0.068, gz - 0.024);
    navScr.rotation.y = Math.PI;
    group.add(navScr);
    for (const vx of [-0.15, 0.15]) {
      box(0.055, 0.07, 0.022, dashMat, vx, dashTop - 0.068, gz - 0.008);
      box(0.058, 0.006, 0.025, chromeMat, vx, dashTop - 0.033, gz - 0.008);
    }
    const hasDisplay = ['taxi', 'turkuaz', 'siyahtaksi', 'polis', 'polissuv', 'togg', 'bus', 'dolmus'].includes(type);
    if (hasDisplay) {
      box(0.18, 0.072, 0.06, dashMat, 0, dashTop + 0.044, gz + 0.04);
      const tm = new THREE.Mesh(new THREE.PlaneGeometry(0.162, 0.056), meterMat);
      tm.position.set(0, dashTop + 0.044, gz + 0.009);
      tm.rotation.y = Math.PI;
      group.add(tm);
      drawDashDisplay(type, 0);
    }
    // Kaputun dibinde görünen ön cam silecekleri
    if (nose > 0.3) {
      for (const wx of [-0.22, 0.24]) {
        const wpr = box(0.46, 0.012, 0.015, wheelMat, wx, dashTop + 0.018, shieldZ + 0.06);
        wpr.rotation.y = -0.08;
      }
    }

    // direksiyon (krom halkalı + amblemli, kadranı kapatmadan doğal sürüş yüksekliğinde)
    wheel = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.019, 14, 42), wheelMat);
    wheel.add(rim);
    for (const a of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.165, 0.017), trimMat);
      sp.position.set(Math.sin(a) * 0.082, -Math.cos(a) * 0.082, 0);
      sp.rotation.z = a;
      wheel.add(sp);
      const sc = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.105, 0.020), chromeMat);
      sc.position.set(Math.sin(a) * 0.092, -Math.cos(a) * 0.092, -0.002);
      sc.rotation.z = a;
      wheel.add(sc);
    }
    wheel.add(new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.058, 0.048, 24).rotateX(Math.PI / 2), wheelMat));
    const hornRing = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.004, 8, 24), chromeMat);
    hornRing.position.z = -0.025;
    wheel.add(hornRing);
    const tilt = tall ? 0.95 : 0.36; // üst yay öne yatık; otobüs/kamyonda daha yatık
    const holder = new THREE.Group();
    holder.position.set(seatX, eyeY - 0.455, eyeZ + 0.42);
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
    // dikiz aynası: siyah ince çerçeveli + parlak ayna camlı
    box(0.212, 0.062, 0.022, dashMat, 0, roofY - 0.11, roofZ + 0.062);
    const mirGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.196, 0.048), mirrorMat);
    mirGlass.position.set(0, roofY - 0.11, roofZ + 0.050);
    mirGlass.rotation.y = Math.PI;
    group.add(mirGlass);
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
      if (lastDraw >= 0) tripMeters += Math.abs(speed) * Math.min(0.2, Math.max(0, (now - lastDraw) / 1000));
      if (now - lastDraw > 100) {
        const kmh = Math.abs(speed) * 3.6;
        drawGauges(kmh, rpm || 0);
        if (['taxi', 'turkuaz', 'siyahtaksi', 'polis', 'polissuv', 'togg', 'bus', 'dolmus'].includes(playerCar.type)) drawDashDisplay(playerCar.type, kmh);
        lastDraw = now;
      }
    },
    setNight(k) {
      gaugeMat.emissiveIntensity = 0.35 + k * 1.2;
      meterMat.emissiveIntensity = 0.85 + k * 1.2;
      navMat.emissiveIntensity = 0.45 + k * 0.5;
      mirrorMat.emissiveIntensity = 1 - k * 0.92; // gece pozlaması yükselince ayna beyaza çıkmasın
    },
  };
}
