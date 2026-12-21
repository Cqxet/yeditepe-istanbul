/**
 * Node-beam (düğüm–kiriş) deformasyon modeli (Aşama 9).
 *
 * R5 kararı: araç dinamiği rijit gövde olarak kalır; deformasyon AYRI bir
 * katmandır. Bu modül o katmanın çekirdeğidir: kütleli düğümler ve aralarında
 * eksenel kirişler. Henüz araç gövdesine bağlanmadı (çarpışma algılama ve
 * görsel örgü Aşama 10+); bağımsız olarak doğrulanır.
 *
 * Kiriş (i, j): uzunluk l, dinlenme uzunluğu l₀, birim doğrultu n = (x_j − x_i)/l
 *   gerinim       ε = (l − l₀)/l₀
 *   kuvvet        F = k·(l − l₀) + c·(v_j − v_i)·n      (i'ye +F·n, j'ye −F·n)
 *   plastiklik    |ε| > ε_akma ise l₀, gerinim tam ε_akma olacak biçimde
 *                 kaydırılır (ideal plastik); depolanamayan elastik enerji
 *                 W_p += ½k·[(l − l₀,eski)² − (l − l₀,yeni)²] plastik iş sayılır
 *   kırılma       toplam gerinim |l − l_ilk|/l_ilk > ε_kırılma ise kiriş kalıcı olarak devre dışı; içindeki
 *                 elastik enerji kırılma kaybı sayılır.
 * Zemin ve duvar: yarı uzaylar; ceza (penalty) yayı + sönüm, Coulomb
 * sürtünmesi (düzenlenmiş: hız eşiğinin altında doğrusal).
 *
 * Entegrasyon: yarı örtük (simplektik) Euler, alt adımlı. Kararlılık için
 * alt adım Δt ≤ güvenlik·2/ω_maks, ω_maks² ≈ 2·Σk_düğüm/m_düğüm (ceza
 * yayları dahil). Enerji hesabı: kinetik + elastik + yerçekimi potansiyeli;
 * sönüm, plastik iş ve sürtünme ayrıca biriktirilir (denge testi için).
 */
import { Vec3 } from '../math/vec3.ts';

export interface BeamMaterial {
  /** Eksenel rijitlik k, N/m (kiriş başına). */
  readonly stiffness: number;
  /** Eksenel sönüm c, N·s/m. */
  readonly damping: number;
  /** Akma gerinimi (pozitif); Infinity: tamamen elastik. */
  readonly yieldStrain: number;
  /** Kırılma gerinimi (pozitif); Infinity: kırılmaz. */
  readonly breakStrain: number;
}

export interface HalfSpace {
  /** Yüzeyin bir noktası ve dışa (serbest tarafa) birim normal. */
  readonly point: Readonly<Vec3>;
  readonly normal: Readonly<Vec3>;
  /** Ceza yayı rijitliği (düğüm başına), N/m, ve sönüm N·s/m. */
  readonly stiffness: number;
  readonly damping: number;
  readonly friction: number;
}

export interface NodeBeamStats {
  kinetic: number;
  elastic: number;
  gravityPotential: number;
  /** Biriken kayıplar, J. */
  dampingLoss: number;
  plasticWork: number;
  fractureLoss: number;
  contactLoss: number;
  brokenBeams: number;
  substeps: number;
}

export class NodeBeamBody {
  readonly n: number;
  readonly x: Float64Array;
  readonly v: Float64Array;
  readonly mass: Float64Array;
  readonly fixed: Uint8Array;
  readonly f: Float64Array;
  /** Kiriş tabloları. */
  beamI: Int32Array = new Int32Array(0);
  beamJ: Int32Array = new Int32Array(0);
  restLength: Float64Array = new Float64Array(0);
  initialLength: Float64Array = new Float64Array(0);
  beamMaterial: BeamMaterial[] = [];
  broken: Uint8Array = new Uint8Array(0);
  readonly contacts: HalfSpace[] = [];
  gravity = new Vec3(0, 0, -9.80665);
  /** Kararlılık güvenlik katsayısı (Δt_alt = güvenlik·2/ω_maks). */
  safety = 0.3;
  readonly stats: NodeBeamStats = { kinetic: 0, elastic: 0, gravityPotential: 0, dampingLoss: 0, plasticWork: 0, fractureLoss: 0, contactLoss: 0, brokenBeams: 0, substeps: 0 };
  private maxDt = Infinity;

  constructor(positions: readonly Readonly<Vec3>[], masses: readonly number[] | number) {
    this.n = positions.length;
    this.x = new Float64Array(3 * this.n);
    this.v = new Float64Array(3 * this.n);
    this.f = new Float64Array(3 * this.n);
    this.mass = new Float64Array(this.n);
    this.fixed = new Uint8Array(this.n);
    positions.forEach((p, i) => {
      this.x[3 * i] = p.x; this.x[3 * i + 1] = p.y; this.x[3 * i + 2] = p.z;
      const m = typeof masses === 'number' ? masses : masses[i]!;
      if (!(m > 0)) throw new Error(`node-beam: düğüm ${i} kütlesi > 0 olmalı`);
      this.mass[i] = m;
    });
  }

  /** Kirişleri ekler (dinlenme uzunluğu mevcut konumlardan). */
  setBeams(pairs: readonly (readonly [number, number])[], material: BeamMaterial | readonly BeamMaterial[]): void {
    const m = pairs.length;
    this.beamI = new Int32Array(m); this.beamJ = new Int32Array(m);
    this.restLength = new Float64Array(m); this.initialLength = new Float64Array(m);
    this.broken = new Uint8Array(m);
    this.beamMaterial = [];
    pairs.forEach(([i, j], b) => {
      if (i === j || i < 0 || j < 0 || i >= this.n || j >= this.n) throw new Error(`node-beam: geçersiz kiriş ${i}–${j}`);
      this.beamI[b] = i; this.beamJ[b] = j;
      const L = this.length(i, j);
      if (!(L > 0)) throw new Error(`node-beam: kiriş ${i}–${j} sıfır uzunlukta`);
      this.restLength[b] = L; this.initialLength[b] = L;
      const mat = Array.isArray(material) ? (material as readonly BeamMaterial[])[b]! : (material as BeamMaterial);
      if (!(mat.stiffness > 0) || !(mat.damping >= 0) || !(mat.yieldStrain > 0) || !(mat.breakStrain > 0)) throw new Error('node-beam: malzeme değerleri geçersiz');
      this.beamMaterial.push(mat);
    });
    this.updateStableStep();
  }

  addContact(h: HalfSpace): void {
    const nl = Math.hypot(h.normal.x, h.normal.y, h.normal.z);
    this.contacts.push({ ...h, normal: new Vec3(h.normal.x / nl, h.normal.y / nl, h.normal.z / nl) });
    this.updateStableStep();
  }

  length(i: number, j: number): number {
    const x = this.x;
    return Math.hypot(x[3 * j]! - x[3 * i]!, x[3 * j + 1]! - x[3 * i + 1]!, x[3 * j + 2]! - x[3 * i + 2]!);
  }

  setVelocity(v: Readonly<Vec3>): void {
    for (let i = 0; i < this.n; i++) { this.v[3 * i] = v.x; this.v[3 * i + 1] = v.y; this.v[3 * i + 2] = v.z; }
  }

  /** Kararlı alt adımı yeniden hesaplar (kiriş ve temas eklenince otomatik). */
  updateStableStep(): void {
    const ks = new Float64Array(this.n), cs = new Float64Array(this.n);
    for (let b = 0; b < this.beamI.length; b++) {
      const k = this.beamMaterial[b]!.stiffness, c = this.beamMaterial[b]!.damping;
      const i = this.beamI[b]!, j = this.beamJ[b]!;
      ks[i] = ks[i]! + k; ks[j] = ks[j]! + k;
      cs[i] = cs[i]! + c; cs[j] = cs[j]! + c;
    }
    let dt = Infinity;
    const kc = this.contacts.reduce((a, h) => a + h.stiffness, 0);
    const cc = this.contacts.reduce((a, h) => a + h.damping, 0);
    for (let i = 0; i < this.n; i++) {
      const w = Math.sqrt((2 * ks[i]! + kc) / this.mass[i]!);
      const zeta = (2 * cs[i]! + cc) / (2 * this.mass[i]! * Math.max(w, 1e-12));
      // Sönümlü simplektik Euler kararlılığı: Δt < 2/ω·(√(1+ζ²) − ζ)
      if (w > 0) dt = Math.min(dt, (2 / w) * (Math.sqrt(1 + zeta * zeta) - zeta));
    }
    this.maxDt = this.safety * dt;
  }

  get stableStep(): number {
    return this.maxDt;
  }

  /** dt kadar ilerler (gerekirse alt adımlarla). */
  step(dt: number): void {
    const nSub = Math.max(1, Math.ceil(dt / this.maxDt));
    const h = dt / nSub;
    for (let s = 0; s < nSub; s++) this.substep(h);
    this.stats.substeps = nSub;
    this.updateEnergies();
  }

  private substep(h: number): void {
    const { x, v, f, mass, fixed } = this;
    const g = this.gravity;
    for (let i = 0; i < this.n; i++) {
      f[3 * i] = mass[i]! * g.x; f[3 * i + 1] = mass[i]! * g.y; f[3 * i + 2] = mass[i]! * g.z;
    }
    const st = this.stats;
    // Kirişler
    for (let b = 0; b < this.beamI.length; b++) {
      if (this.broken[b]) continue;
      const i = this.beamI[b]!, j = this.beamJ[b]!, mat = this.beamMaterial[b]!;
      let dx = x[3 * j]! - x[3 * i]!, dy = x[3 * j + 1]! - x[3 * i + 1]!, dz = x[3 * j + 2]! - x[3 * i + 2]!;
      const l = Math.hypot(dx, dy, dz);
      if (l === 0) continue;
      dx /= l; dy /= l; dz /= l;
      let l0 = this.restLength[b]!;
      const strain = (l - l0) / l0;
      // Kırılma toplam (mühendislik) gerinimine göre: plastik uzama dahil.
      const total = (l - this.initialLength[b]!) / this.initialLength[b]!;
      if (Math.abs(total) > mat.breakStrain) {
        this.broken[b] = 1; st.brokenBeams++;
        st.fractureLoss += 0.5 * mat.stiffness * (l - l0) ** 2;
        continue;
      }
      if (Math.abs(strain) > mat.yieldStrain) {
        // İdeal plastik: dinlenme uzunluğu, gerinim akma sınırında kalacak biçimde kayar.
        const target = l / (1 + Math.sign(strain) * mat.yieldStrain);
        st.plasticWork += 0.5 * mat.stiffness * ((l - l0) ** 2 - (l - target) ** 2);
        l0 = target;
        this.restLength[b] = l0;
      }
      const vr = (v[3 * j]! - v[3 * i]!) * dx + (v[3 * j + 1]! - v[3 * i + 1]!) * dy + (v[3 * j + 2]! - v[3 * i + 2]!) * dz;
      const F = mat.stiffness * (l - l0) + mat.damping * vr;
      st.dampingLoss += mat.damping * vr * vr * h;
      f[3 * i] = f[3 * i]! + F * dx; f[3 * i + 1] = f[3 * i + 1]! + F * dy; f[3 * i + 2] = f[3 * i + 2]! + F * dz;
      f[3 * j] = f[3 * j]! - F * dx; f[3 * j + 1] = f[3 * j + 1]! - F * dy; f[3 * j + 2] = f[3 * j + 2]! - F * dz;
    }
    // Temaslar
    for (const c of this.contacts) {
      const nx = c.normal.x, ny = c.normal.y, nz = c.normal.z;
      for (let i = 0; i < this.n; i++) {
        const d = (x[3 * i]! - c.point.x) * nx + (x[3 * i + 1]! - c.point.y) * ny + (x[3 * i + 2]! - c.point.z) * nz;
        if (d >= 0) continue;
        const vn = v[3 * i]! * nx + v[3 * i + 1]! * ny + v[3 * i + 2]! * nz;
        const Fn = Math.max(0, -c.stiffness * d - c.damping * vn);
        // Kayıp = −v_n·(F_n + k·d): ceza yayının enerjisi elastikte sayıldığından,
        // F_n'nin yaydan farkı (sönüm, ya da F_n ≥ 0 kırpması) harcanan güçtür.
        st.contactLoss += -vn * (Fn + c.stiffness * d) * h;
        // Teğetsel sürtünme (düzenlenmiş Coulomb)
        const tx = v[3 * i]! - vn * nx, ty = v[3 * i + 1]! - vn * ny, tz = v[3 * i + 2]! - vn * nz;
        const vt = Math.hypot(tx, ty, tz);
        const Ft = c.friction * Fn * Math.min(1, vt / 0.05);
        const fx = Fn * nx - (vt > 0 ? (Ft * tx) / vt : 0);
        const fy = Fn * ny - (vt > 0 ? (Ft * ty) / vt : 0);
        const fz = Fn * nz - (vt > 0 ? (Ft * tz) / vt : 0);
        st.contactLoss += Ft * vt * h;
        f[3 * i] = f[3 * i]! + fx; f[3 * i + 1] = f[3 * i + 1]! + fy; f[3 * i + 2] = f[3 * i + 2]! + fz;
      }
    }
    // Yarı örtük Euler
    for (let i = 0; i < this.n; i++) {
      if (fixed[i]) { v[3 * i] = v[3 * i + 1] = v[3 * i + 2] = 0; continue; }
      const im = h / mass[i]!;
      v[3 * i] = v[3 * i]! + f[3 * i]! * im; v[3 * i + 1] = v[3 * i + 1]! + f[3 * i + 1]! * im; v[3 * i + 2] = v[3 * i + 2]! + f[3 * i + 2]! * im;
      x[3 * i] = x[3 * i]! + v[3 * i]! * h; x[3 * i + 1] = x[3 * i + 1]! + v[3 * i + 1]! * h; x[3 * i + 2] = x[3 * i + 2]! + v[3 * i + 2]! * h;
    }
  }

  /** Kinetik, elastik (kirişler + ceza yayları) ve yerçekimi enerjilerini günceller. */
  updateEnergies(): void {
    const { x, v, mass } = this;
    let ke = 0, pe = 0, ee = 0;
    const g = this.gravity;
    for (let i = 0; i < this.n; i++) {
      ke += 0.5 * mass[i]! * (v[3 * i]! ** 2 + v[3 * i + 1]! ** 2 + v[3 * i + 2]! ** 2);
      pe -= mass[i]! * (g.x * x[3 * i]! + g.y * x[3 * i + 1]! + g.z * x[3 * i + 2]!);
    }
    for (let b = 0; b < this.beamI.length; b++) {
      if (this.broken[b]) continue;
      const dl = this.length(this.beamI[b]!, this.beamJ[b]!) - this.restLength[b]!;
      ee += 0.5 * this.beamMaterial[b]!.stiffness * dl * dl;
    }
    for (const c of this.contacts) {
      for (let i = 0; i < this.n; i++) {
        const d = (x[3 * i]! - c.point.x) * c.normal.x + (x[3 * i + 1]! - c.point.y) * c.normal.y + (x[3 * i + 2]! - c.point.z) * c.normal.z;
        if (d < 0) ee += 0.5 * c.stiffness * d * d;
      }
    }
    this.stats.kinetic = ke; this.stats.gravityPotential = pe; this.stats.elastic = ee;
  }

  /** Toplam doğrusal momentum, kg·m/s. */
  momentum(out = new Vec3()): Vec3 {
    out.set(0, 0, 0);
    for (let i = 0; i < this.n; i++) out.set(out.x + this.mass[i]! * this.v[3 * i]!, out.y + this.mass[i]! * this.v[3 * i + 1]!, out.z + this.mass[i]! * this.v[3 * i + 2]!);
    return out;
  }

  /** Kalıcı deformasyon: kirişlerin dinlenme uzunluğu değişimlerinin en büyüğü, m. */
  maxPermanentSet(): number {
    let m = 0;
    for (let b = 0; b < this.restLength.length; b++) m = Math.max(m, Math.abs(this.restLength[b]! - this.initialLength[b]!));
    return m;
  }
}

/**
 * Dikdörtgen kafes: nx×ny×nz düğüm, aralık h; kenar, yüz köşegenleri ve
 * hacim köşegenleri kiriş (çapraz bağlarla kayma rijitliği). Toplam kütle
 * düğümlere eşit dağıtılır.
 */
export function boxLattice(
  nx: number, ny: number, nz: number, spacing: Readonly<Vec3>, origin: Readonly<Vec3>, totalMass: number, material: BeamMaterial,
): NodeBeamBody {
  const pos: Vec3[] = [];
  const id = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) pos.push(new Vec3(origin.x + i * spacing.x, origin.y + j * spacing.y, origin.z + k * spacing.z));
  const body = new NodeBeamBody(pos, totalMass / pos.length);
  const pairs: Array<[number, number]> = [];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    for (let dk = 0; dk <= 1; dk++) for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (dk === 0 && (dj < 0 || (dj === 0 && di <= 0))) continue;
      const a = i + di, b = j + dj, c = k + dk;
      if (a < 0 || b < 0 || a >= nx || b >= ny || c >= nz) continue;
      pairs.push([id(i, j, k), id(a, b, c)]);
    }
  }
  body.setBeams(pairs, material);
  return body;
}
