// Araç–araç çarpışması: dikdörtgen gövdeler (SAT), kütleli darbe (itme), sürtünme.
// Oyuncu aracı, trafik araçları, park etmiş ve bırakılmış araçlar aynı darbe hesabını kullanır.
//
// Trafik aracının iki durumu var:
//  - Şeritte (a.cr): hafif darbede şerit konumuna yan kayma (ox, oz) ve yön sapması (oh) eklenir; sürtünmeyle
//    durur, sürücü sonra yavaşça şeridine döner. Boyuna darbe şerit hızına (a.speed) yazılır.
//  - Kaza (a.wr): sert darbede şeritten kopar, serbest gövde olarak kayar ve döner, sürtünmeyle durur.
//    Görüş dışına çıkınca kaldırılır (entities.js yeniden doğurur).
// Park etmiş araç el frenlidir: yavaş temasta kımıldamaz; daha sert darbede bırakılmış araca (loose) dönüşür
// ve itilebilir olur (yeri kalıcı değişir, trafik onu engel sayar).
import { specOf } from './vehicleModels.js';

const E_REST = 0.2;        // çarpışma esnekliği (araç gövdesi ezilir: düşük)
const MU_T = 0.35;         // gövdeler arası sürtünme (teğet darbe sınırı)
const WRECK_DV = 3.5;      // bu hız değişiminden (m/sn) sonra trafik aracı şeritten kopar
const WRECK_W = 0.9;       // ya da bu dönme hızından (rad/sn)
const PARK_HOLD = 1.0;     // park etmiş aracı kımıldatmak için en az yaklaşma hızı (m/sn)
const LANE_MAX = 1.6, YAW_MAX = 0.7; // şeritte kalabilecek en büyük kayma (m) ve yön sapması (rad)

const towards = (v, t, d) => (v > t ? Math.max(t, v - d) : Math.min(t, v + d));
const massOf = (type) => specOf(type).kg || 1400;
const inertiaOf = (m, L, W) => (m * (L * L + W * W)) / 12;

// Gövde pozu: merkez (x, z), yön h (ileri = (sin h, cos h), sağ = (cos h, −sin h)), yarı boy hl, yarı en hw
function corners(p) {
  const fx = Math.sin(p.h), fz = Math.cos(p.h), rx = fz, rz = -fx, out = [];
  for (const [a, b] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) out.push([p.x + fx * p.hl * a + rx * p.hw * b, p.z + fz * p.hl * a + rz * p.hw * b]);
  return out;
}
function inside(p, x, z, pad = 0) {
  const dx = x - p.x, dz = z - p.z, fx = Math.sin(p.h), fz = Math.cos(p.h);
  return Math.abs(dx * fx + dz * fz) <= p.hl + pad && Math.abs(dx * fz - dz * fx) <= p.hw + pad;
}
// Ayıran eksen testi. Değme varsa {pen, nx, nz (B'den A'ya), cx, cz (değme noktası)}, yoksa null.
export function obb(A, B) {
  const sa = Math.sin(A.h), ca = Math.cos(A.h), sb = Math.sin(B.h), cb = Math.cos(B.h);
  const dx = A.x - B.x, dz = A.z - B.z;
  let best = null;
  for (const [ax, az] of [[sa, ca], [ca, -sa], [sb, cb], [cb, -sb]]) {
    const ra = A.hl * Math.abs(sa * ax + ca * az) + A.hw * Math.abs(ca * ax - sa * az);
    const rb = B.hl * Math.abs(sb * ax + cb * az) + B.hw * Math.abs(cb * ax - sb * az);
    const d = dx * ax + dz * az, pen = ra + rb - Math.abs(d);
    if (pen <= 0) return null;
    if (!best || pen < best.pen) best = { pen, nx: d < 0 ? -ax : ax, nz: d < 0 ? -az : az };
  }
  let sx = 0, sz = 0, n = 0;
  for (const [x, z] of corners(A)) if (inside(B, x, z, 0.02)) { sx += x; sz += z; n++; }
  for (const [x, z] of corners(B)) if (inside(A, x, z, 0.02)) { sx += x; sz += z; n++; }
  if (n) { best.cx = sx / n; best.cz = sz / n; } else { best.cx = (A.x + B.x) / 2; best.cz = (A.z + B.z) / 2; }
  return best;
}

// Gövde: {x, z, vx, vz, w, inv (1/kütle; 0 = sabit), iI (1/eylemsizlik)}. Dönme: w > 0 burnu sağa çevirir;
// merkezden r = (rx, rz) uzaktaki noktanın hızı v + w·(rz, −rx).
function applyJ(b, jx, jz, rx, rz) {
  if (!b.inv) return;
  b.vx += jx * b.inv; b.vz += jz * b.inv;
  b.w += (rz * jx - rx * jz) * b.iI;
}
function relVel(A, B, rax, raz, rbx, rbz) {
  return [A.vx + A.w * raz - (B.vx + B.w * rbz), A.vz - A.w * rax - (B.vz - B.w * rbx)];
}
// A ile B arasındaki darbe; normal darbenin büyüklüğünü döndürür (yaklaşmıyorlarsa 0)
export function impulse(A, B, c) {
  const rax = c.cx - A.x, raz = c.cz - A.z, rbx = c.cx - B.x, rbz = c.cz - B.z;
  let [rvx, rvz] = relVel(A, B, rax, raz, rbx, rbz);
  const vn = rvx * c.nx + rvz * c.nz;
  if (vn >= 0) return 0;
  const crA = raz * c.nx - rax * c.nz, crB = rbz * c.nx - rbx * c.nz;
  const k = A.inv + B.inv + crA * crA * A.iI + crB * crB * B.iI;
  if (k <= 0) return 0;
  const j = (-(1 + E_REST) * vn) / k;
  applyJ(A, j * c.nx, j * c.nz, rax, raz);
  applyJ(B, -j * c.nx, -j * c.nz, rbx, rbz);
  // teğet sürtünme: gövdeler birbirine yapışmadan sürtünerek kayar
  [rvx, rvz] = relVel(A, B, rax, raz, rbx, rbz);
  const tx = -c.nz, tz = c.nx, vt = rvx * tx + rvz * tz;
  const ctA = raz * tx - rax * tz, ctB = rbz * tx - rbx * tz;
  const kt = A.inv + B.inv + ctA * ctA * A.iI + ctB * ctB * B.iI;
  if (kt > 0) {
    const jt = Math.max(-MU_T * j, Math.min(MU_T * j, -vt / kt));
    applyJ(A, jt * tx, jt * tz, rax, raz);
    applyJ(B, -jt * tx, -jt * tz, rbx, rbz);
  }
  return j;
}

// ---- Trafik aracı ----
const poseOfCar = (a) => ({ x: a.x, z: a.z, h: a.heading, hl: a.L / 2, hw: a.W / 2 });
function bodyOfCar(a) {
  const m = massOf(a.type), fx = Math.sin(a.heading), fz = Math.cos(a.heading);
  const b = { x: a.x, z: a.z, inv: 1 / m, iI: 1 / inertiaOf(m, a.L, a.W), vx: 0, vz: 0, w: 0 };
  if (a.wr) { b.vx = a.wr.vx; b.vz = a.wr.vz; b.w = a.wr.w; } else {
    b.vx = fx * a.speed + (a.cr ? a.cr.vx : 0); b.vz = fz * a.speed + (a.cr ? a.cr.vz : 0); b.w = a.cr ? a.cr.w : 0;
  }
  b.vx0 = b.vx; b.vz0 = b.vz; b.w0 = b.w;
  return b;
}
function toWreck(a, vx, vz, w) {
  a.wr = { vx, vz, w, t: 0, still: 0 };
  a.cr = null; a.speed = 0; a.brake = true; a.bump = 0;
}
// Darbe sonrası gövde hızını trafik aracının durumuna yaz
function commitCar(a, b) {
  if (a.wr) { a.wr.vx = b.vx; a.wr.vz = b.vz; a.wr.w = b.w; return; }
  const dvx = b.vx - b.vx0, dvz = b.vz - b.vz0;
  const fx = Math.sin(a.heading), fz = Math.cos(a.heading), rx = fz, rz = -fx;
  // arkadan itilen araç şeridinde hızlanır (boyuna); yandan sert darbe, dönme ya da önden sert darbe şeritten koparır
  const dLong = dvx * fx + dvz * fz, dLat = dvx * rx + dvz * rz;
  if (Math.abs(dLat) > WRECK_DV * 0.7 || Math.abs(b.w) > WRECK_W || dLong < -WRECK_DV * 1.5) { toWreck(a, b.vx, b.vz, b.w); return; }
  const c = a.cr || (a.cr = { ox: 0, oz: 0, vx: 0, vz: 0, w: 0, oh: 0 });
  a.speed = Math.max(0, a.speed + dvx * fx + dvz * fz);
  const dl = dvx * rx + dvz * rz;
  c.vx += rx * dl; c.vz += rz * dl;
  c.w = b.w;
  a.bump = Math.max(a.bump || 0, 0.8); // sürücü irkilir, fren yapar
}
// Trafik aracını konumca kaydır (iç içe geçmeyi gidermek için)
function shiftCar(a, dx, dz) {
  a.x += dx; a.z += dz;
  if (!a.wr) { const c = a.cr || (a.cr = { ox: 0, oz: 0, vx: 0, vz: 0, w: 0, oh: 0 }); c.ox += dx; c.oz += dz; }
}

// Şeritteki araç: entities.js şerit konumunu ve yönünü hesapladıktan sonra çağırır. Kaymayı ekler, söndürür, şeride döndürür.
// (Bir sonraki karede yön yumuşatması öncesinde a.heading'den a.cr.oh çıkarılır.)
export function railStep(a, dt) {
  const c = a.cr;
  if (!c) return;
  const sp = Math.hypot(c.vx, c.vz);
  if (sp > 0) { const k = Math.max(0, sp - 7.5 * dt) / sp; c.vx *= k; c.vz *= k; } // lastik yanal sürtünmesi
  c.ox += c.vx * dt; c.oz += c.vz * dt;
  c.w = towards(c.w, 0, 5 * dt);
  c.oh += c.w * dt;
  if (sp < 0.3) { // kayma bitti: sürücü şeridine döner (giderken daha çabuk)
    const d = Math.hypot(c.ox, c.oz), back = (0.15 + 0.12 * a.speed) * dt;
    if (d > 0) { const k = Math.max(0, d - Math.min(0.9 * dt, back)) / d; c.ox *= k; c.oz *= k; }
  }
  if (Math.abs(c.w) < 0.2) c.oh = towards(c.oh, 0, (0.1 + 0.08 * a.speed) * dt);
  a.x += c.ox; a.z += c.oz; a.heading += c.oh;
  if (Math.hypot(c.ox, c.oz) > LANE_MAX || Math.abs(c.oh) > YAW_MAX) {
    toWreck(a, Math.sin(a.heading) * a.speed + c.vx, Math.cos(a.heading) * a.speed + c.vz, c.w);
  } else if (sp < 0.01 && Math.abs(c.w) < 0.01 && Math.hypot(c.ox, c.oz) < 0.01 && Math.abs(c.oh) < 0.003) a.cr = null;
}

// Gövde binaya giriyor mu (köşeler ve kenar ortaları). props: eşya/korkuluk/araç kutuları da engel (kendi kutusu olmayan gövde için)
function hitsWorld(world, p, y, props = false) {
  const fx = Math.sin(p.h), fz = Math.cos(p.h), rx = fz, rz = -fx;
  for (const [a, b] of [[1, 1], [1, -1], [-1, -1], [-1, 1], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (world.hitsBuilding(p.x + fx * p.hl * a + rx * p.hw * b, p.z + fz * p.hl * a + rz * p.hw * b, y + 0.9, !props)) return true;
  }
  return false;
}
// Serbest gövdeyi bir adım ilerlet: boyuna fren, yanal kayma sürtünmesi, dönme sönümü, bina engeli, zemin kotu
function slide(world, s, pose, y, dt, brake, side, props = false) {
  const fx = Math.sin(pose.h), fz = Math.cos(pose.h), rx = fz, rz = -fx;
  const vl = towards(s.vx * fx + s.vz * fz, 0, brake * dt), vt = towards(s.vx * rx + s.vz * rz, 0, side * dt);
  s.vx = fx * vl + rx * vt; s.vz = fz * vl + rz * vt;
  s.w = towards(s.w, 0, 3.5 * dt);
  const next = { ...pose, x: pose.x + s.vx * dt, z: pose.z + s.vz * dt, h: pose.h + s.w * dt };
  if (hitsWorld(world, next, y, props)) { s.vx *= -0.25; s.vz *= -0.25; s.w *= 0.5; return pose; }
  return next;
}
const groundY = (world, x, z, y) => { const g = world.groundAt(x, z, y + 0.5); return g && !g.water ? g.y : y; };

// Kazalı trafik aracı: entities.js şerit mantığı yerine çağırır. false dönerse araç kaldırılır.
export function wreckStep(a, dt, world, dP, cam, cars) {
  const w = a.wr;
  w.t += dt;
  const p = slide(world, w, poseOfCar(a), a.y, dt, 5, 8, true); // trafik aracının kendi kutusu yok: korkuluk ve park araçları da engel
  a.x = p.x; a.z = p.z; a.heading = p.h;
  const gy = groundY(world, a.x, a.z, a.y);
  a.y += (gy - a.y) * Math.min(1, dt * 10);
  a.pitch *= Math.max(0, 1 - dt * 4);
  a.speed = 0; a.brake = true;
  const moving = Math.hypot(w.vx, w.vz) > 0.2 || Math.abs(w.w) > 0.05;
  if (moving) {
    w.still = 0;
    // kayan kaza aracı başka trafik aracına çarpar
    const A = poseOfCar(a);
    for (const b of cars) {
      if (b === a || !b.active || Math.abs(b.y - a.y) > 2.2 || Math.abs(b.x - a.x) > 12 || Math.abs(b.z - a.z) > 12) continue;
      const c = obb(A, poseOfCar(b));
      if (!c) continue;
      const ba = bodyOfCar(a), bb = bodyOfCar(b);
      impulse(ba, bb, c);
      a.wr.vx = ba.vx; a.wr.vz = ba.vz; a.wr.w = ba.w;
      commitCar(b, bb);
      const sa = ba.inv / (ba.inv + bb.inv);
      a.x += c.nx * c.pen * sa; a.z += c.nz * c.pen * sa;
      shiftCar(b, -c.nx * c.pen * (1 - sa), -c.nz * c.pen * (1 - sa));
    }
  } else w.still += dt;
  const hidden = dP > 38 && (dP > 130 || (a.x - cam.x) * cam.dx + (a.z - cam.z) * cam.dz < 0);
  if (w.still > 3 && hidden) return false;
  if (w.t > 120 && dP > 60) return false;
  return true;
}

// ---- Oyuncu ve park/bırakılmış araçlar ----
export function createCrash(world, traffic) {
  const loosePose = (r) => { const s = specOf(r.type); return { x: r.x, z: r.z, h: r.h, hl: s.L / 2, hw: s.W / 2 }; };
  const sliding = new Map(); // bırakılmış araç → {vx, vz, w}
  const boxOf = (r) => { const s = specOf(r.type), fx = Math.sin(r.h), fz = Math.cos(r.h), a = s.L / 2, b = s.W / 2; return new Float32Array([r.x + fx * a + fz * b, r.z + fz * a - fx * b, r.x + fx * a - fz * b, r.z + fz * a + fx * b, r.x - fx * a - fz * b, r.z - fz * a + fx * b, r.x - fx * a + fz * b, r.z - fz * a - fx * b]); };
  function movePoly(r) {
    if (r.poly) world.removePoly(r.poly);
    r.poly = world.addLoosePoly(boxOf(r), r.y + specOf(r.type).H);
  }
  function looseBody(r) {
    const s = specOf(r.type), m = massOf(r.type), v = sliding.get(r);
    return { x: r.x, z: r.z, inv: 1 / m, iI: 1 / inertiaOf(m, s.L, s.W), vx: v ? v.vx : 0, vz: v ? v.vz : 0, w: v ? v.w : 0 };
  }

  const api = {
    // Nokta, yakındaki itilebilir bir araç kutusunun içinde mi (main.js bina sınamasında bunları engel saymaz).
    // Çarpışma bir testte kapatıldıysa (player değiştirildi) park araçları eskisi gibi duvar sayılır.
    carAt(x, z, y) {
      if (api.player !== player0) return false;
      for (const r of traffic.near) if (!r.gone && Math.abs(r.y - y) < 2.5 && inside(loosePose(r), x, z, 0.35)) return true;
      return false;
    },
    // Oyuncu aracını trafik ve park araçlarıyla çöz. blocked(x, z): oyuncu bu konuma itilemez (bina).
    player(cs, spec, blocked) {
      const m = spec.kg || 1400, fx = Math.sin(cs.heading), fz = Math.cos(cs.heading), rx = fz, rz = -fx;
      const A = { x: cs.x, z: cs.z, inv: 1 / m, iI: 1 / inertiaOf(m, spec.L, spec.W), vx: fx * cs.speed + rx * cs.lat, vz: fz * cs.speed + rz * cs.lat, w: cs.yaw };
      const pose = () => ({ x: cs.x, z: cs.z, h: cs.heading, hl: spec.L / 2, hw: spec.W / 2 });
      let hits = 0, carHits = 0, maxJ = 0;
      // iç içe geçmeyi gider: oyuncunun payı itilemiyorsa hepsi öteki gövdeye
      const separate = (c, B, moveOther) => {
        let sa = B.inv ? A.inv / (A.inv + B.inv) : 1;
        if (blocked(cs.x + c.nx * c.pen * sa, cs.z + c.nz * c.pen * sa)) sa = 0; // oyuncu binaya sıkışır: öteki gövde (itilebilirse) tamamını alır
        if (sa > 0) { cs.x += c.nx * c.pen * sa; cs.z += c.nz * c.pen * sa; A.x = cs.x; A.z = cs.z; }
        if (B.inv && sa < 1) moveOther(-c.nx * c.pen * (1 - sa), -c.nz * c.pen * (1 - sa));
      };
      for (const a of traffic.cars) {
        if (!a.active || Math.abs(a.y - cs.y) > 2.2 || Math.abs(a.x - cs.x) > 14 || Math.abs(a.z - cs.z) > 14) continue;
        const c = obb(pose(), poseOfCar(a));
        if (!c) continue;
        const B = bodyOfCar(a);
        maxJ = Math.max(maxJ, impulse(A, B, c));
        commitCar(a, B);
        separate(c, B, (dx, dz) => shiftCar(a, dx, dz));
        hits++; carHits++;
      }
      for (const r of traffic.near.slice()) {
        if (r.gone || Math.abs(r.y - cs.y) > 2.2 || Math.abs(r.x - cs.x) > 14 || Math.abs(r.z - cs.z) > 14) continue;
        const c = obb(pose(), loosePose(r));
        if (!c) continue;
        let rec = r, B = looseBody(r);
        // el frenli park aracı: yavaş temasta duvar gibi; sert darbede bırakılmış araca dönüşür
        const [rvx, rvz] = relVel(A, B, c.cx - A.x, c.cz - A.z, c.cx - B.x, c.cz - B.z);
        const vn = rvx * c.nx + rvz * c.nz;
        if (r.tile && vn > -PARK_HOLD) { B.inv = 0; B.iI = 0; } else if (r.tile) {
          traffic.take({ kind: 'park', ref: r });
          rec = traffic.dropCar(r.x, r.y, r.z, r.h, r.type, r.color);
          B = looseBody(rec);
        }
        maxJ = Math.max(maxJ, impulse(A, B, c));
        if (B.inv) sliding.set(rec, { vx: B.vx, vz: B.vz, w: B.w });
        separate(c, B, (dx, dz) => { rec.x += dx; rec.z += dz; movePoly(rec); });
        hits++;
      }
      if (!hits) return null;
      cs.speed = A.vx * fx + A.vz * fz;
      cs.lat = Math.max(-14, Math.min(14, A.vx * rx + A.vz * rz));
      cs.yaw = A.w;
      return { hits, car: carHits, j: maxJ }; // car: trafik aracıyla temas sayısı
    },
    // İtilmiş bırakılmış araçları kaydır (el freni: boyuna da yanal kadar sürtünür)
    step(dt) {
      for (const [r, s] of sliding) {
        if (r.gone) { sliding.delete(r); continue; }
        const p = slide(world, s, loosePose(r), r.y, dt, 7, 8);
        r.x = p.x; r.z = p.z; r.h = p.h;
        r.y += (groundY(world, r.x, r.z, r.y) - r.y) * Math.min(1, dt * 10);
        movePoly(r);
        if (Math.hypot(s.vx, s.vz) < 0.05 && Math.abs(s.w) < 0.02) sliding.delete(r);
      }
    },
  };
  const player0 = api.player;
  return api;
}
