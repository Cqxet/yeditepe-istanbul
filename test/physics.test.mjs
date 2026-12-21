// Oyun ↔ fizik-motoru entegrasyon testleri (tarayıcısız): node --test test/
// Hedefler fizik-motoru'nun E46 doğrulama anlık görüntüsünden (physics-tests/test/e46-validation.test.ts, commit 2aa570e):
// 0–100 km/sa 5,39 s, 100–0 km/sa 36,20 m. Oyundaki sürücü otomatik vitesli ve kalkış debriyajı farklı olduğundan pay bırakıldı.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG } from '../src/vehicleCatalog.js';
import { vehicleParamsFor } from '../src/physics/vehicleParams.js';
import { Vehicle, FlatGround, SURFACES } from '@ccs/physics-core';
import { specOf, E46_SPEC, setup, drive, accel, braking, topSpeed, flat } from './helpers.mjs';

test('E46: oyunun fizik katmanından 0–100 km/sa fizik-motoru telemetrisine uyar (5,39 s ±%6)', () => {
  const t = accel(E46_SPEC);
  assert.ok(Math.abs(t - 5.39) / 5.39 < 0.06, `0–100 = ${t.toFixed(2)} s`);
});

test('E46: 100–0 km/sa frenleme mesafesi fizik-motoru telemetrisine uyar (36,20 m ±%8)', () => {
  const d = braking(E46_SPEC);
  assert.ok(Math.abs(d - 36.2) / 36.2 < 0.08, `100–0 = ${d.toFixed(1)} m`);
});

test('katalogdaki bütün araçlar geçerli fizik tanımına dönüşür', () => {
  for (const t of Object.keys(CATALOG)) {
    const p = vehicleParamsFor(specOf(t));
    assert.doesNotThrow(() => new Vehicle(p, new FlatGround(SURFACES.dryAsphalt)), t);
  }
});

test('katalog araçları: azami hız kataloğa yakın (±%12), hızlanma güç/ağırlıkla sıralı', () => {
  const rows = [];
  for (const t of ['clio', 'taxi', 'leon', 'bmw3', 'coupe', 'super', 'crafter', 'bus']) {
    const s = specOf(t), v = topSpeed(s, t === 'bus' ? 90 : 60);
    assert.ok(Math.abs(v - s.vmax) / s.vmax < 0.12, `${t}: ${v.toFixed(0)} km/sa, katalog ${s.vmax}`);
    if (t !== 'bus') rows.push([t, s.kw / s.kg, accel(s)]);
  }
  rows.sort((a, b) => b[1] - a[1]);
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i][2] >= rows[i - 1][2] * 0.9, `güç/ağırlık sırası bozuk: ${rows[i - 1][0]} ${rows[i - 1][2].toFixed(2)} s, ${rows[i][0]} ${rows[i][2].toFixed(2)} s`);
});

// köprü: x ekseni boyunca 8 m yüksekte tabliye (|z| < 6), altında 0 m'de yol. Oyunun groundAt'ı gibi: yükseklik ipucunun altındaki en yakın yüzey.
const bridge = (x, z, yHint) => (Math.abs(z) < 6 && yHint >= 7 ? { y: 8, road: true } : { y: 0, road: true });

test('köprü/tünel: yüksekliğe duyarlı zemin sorgusu aracı kendi katmanında tutar', () => {
  const top = setup(specOf('leon'), bridge, { x: -40, y: 8, z: 0, heading: Math.PI / 2, speed: 15 });
  const a = drive(top, { up: true }, 5).pose;
  assert.ok(Math.abs(a.y - 8) < 0.3, `tabliyede kalmalı, y = ${a.y.toFixed(2)}`);
  assert.ok(a.x > 30, `ilerlemeli, x = ${a.x.toFixed(1)}`);
  const under = setup(specOf('leon'), bridge, { x: -40, y: 0, z: 0, heading: Math.PI / 2, speed: 15 });
  const b = drive(under, { up: true }, 5).pose;
  assert.ok(Math.abs(b.y) < 0.3, `alttaki yolda kalmalı, y = ${b.y.toFixed(2)}`);
});

test('oyun koordinatları: W ileri (yön h için sin h, cos h), A sola döner, S durunca geri vites', () => {
  const ph = setup(specOf('golf'), flat(), { x: 0, y: 0, z: 0, heading: 0, speed: 0 });
  drive(ph, {}, 0.5);
  const f = drive(ph, { up: true }, 3).pose;
  assert.ok(f.z > 5 && Math.abs(f.x) < 0.5, `heading 0'da +z ileri: x ${f.x.toFixed(2)} z ${f.z.toFixed(2)}`);
  const h0 = f.heading;
  const l = drive(ph, { up: true, left: true }, 1.5).pose;
  assert.ok(l.heading > h0 + 0.1, `A ile yön artar (oyundaki eski modelle aynı işaret): ${h0.toFixed(2)} → ${l.heading.toFixed(2)}`);
  const ph2 = setup(specOf('golf'));
  drive(ph2, {}, 0.5);
  const r = drive(ph2, { down: true }, 4).pose;
  assert.ok(r.speed < -1 && r.gear === -1, `geri vites: hız ${r.speed.toFixed(2)}, vites ${r.gear}`);
});

test('çarpışma arayüzü: düzlemsel hız ve konum düzeltmesi gövdeye yazılır, ara değerleme sıçramaz', () => {
  const ph = setup(specOf('taxi'), flat(), { x: 0, y: 0, z: 0, heading: 0, speed: 15 });
  drive(ph, {}, 0.2);
  const pl = ph.getPlanar();
  ph.setPlanar({ dx: 0, dz: -0.5, vx: -0.22 * pl.vx, vz: -0.22 * pl.vz, w: 0 });
  const p = ph.getPose();
  assert.ok(p.speed < 0 && p.speed > -5, `duvardan seker: ${p.speed.toFixed(2)}`);
  ph.advance(1 / 480); // yarım adım: ara değerleme düzeltilmiş konumdan başlamalı
  const q = ph.getPose();
  assert.ok(Math.abs(q.z - p.z) < 0.2, `ara değerleme sıçradı: ${p.z.toFixed(2)} → ${q.z.toFixed(2)}`);
});

test('performans: adım başına süre 240 Hz bütçesinin küçük bir payı (< 400 µs, Node)', () => {
  const ph = setup(specOf('leon'));
  drive(ph, {}, 0.5);
  ph.setKeys({ up: true, left: true });
  const n = 2400, t0 = process.hrtime.bigint();
  for (let i = 0; i < n; i++) ph.advance(1 / 240);
  const us = Number(process.hrtime.bigint() - t0) / 1000 / n;
  assert.ok(us < 400, `adım ${us.toFixed(0)} µs`);
  console.log(`  adım başına ${us.toFixed(0)} µs (bütçe 4167 µs)`);
});

test('negatif ya da geçersiz kare süresi fizik saatini durdurmaz', () => {
  const ph = setup(specOf('egea'));
  assert.doesNotThrow(() => { ph.advance(-0.004); ph.advance(NaN); ph.advance(1 / 60); });
  assert.equal(ph.halted, false);
});
