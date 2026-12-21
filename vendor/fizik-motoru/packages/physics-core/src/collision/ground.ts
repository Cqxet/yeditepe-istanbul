/**
 * Zemin sorgusu: bir (x, y) noktasında zeminin yüksekliği, normali ve yüzey
 * tipi. Dünya çerçevesi z yukarı.
 *
 * Aşama 3'te test için analitik zeminler (düz, eğimli, fonksiyonla tanımlı)
 * ve ızgara yükseklik alanı vardır. Pist geometrisi (üçgen ağ) Aşama 7'de
 * aynı arayüzle eklenecek (requirements-review R15).
 *
 * Lastik teması bu sorguyu tekerlek başına adımda bir kez yapar: temas
 * noktasının altındaki yerel düzlem (yükseklik + normal) kullanılır. Yerel
 * düzlem yaklaşımı, dalga boyu lastik temas izinden (~0.15 m) uzun olan
 * yüzey şekilleri için geçerlidir. Keskin basamaklar (kerb kenarı) için
 * kısmi yaklaşımdır; bilinen bir sınırdır.
 */
import { Vec3 } from '../math/vec3.ts';
import type { SurfaceParams } from '../tires/surface.ts';

export interface GroundSample {
  /** Zemin yüksekliği, m. */
  height: number;
  /** Birim yüzey normali (yukarı yönlü). */
  readonly normal: Vec3;
  surface: SurfaceParams;
}

export function createGroundSample(surface: SurfaceParams): GroundSample {
  return { height: 0, normal: new Vec3(0, 0, 1), surface };
}

export interface Ground {
  sample(x: number, y: number, out: GroundSample): GroundSample;
}

/** z = h, normal +z. */
export class FlatGround implements Ground {
  readonly height: number;
  readonly surface: SurfaceParams;
  constructor(surface: SurfaceParams, height = 0) {
    this.surface = surface;
    this.height = height;
  }
  sample(_x: number, _y: number, out: GroundSample): GroundSample {
    out.height = this.height;
    out.normal.set(0, 0, 1);
    out.surface = this.surface;
    return out;
  }
}

/**
 * Eğimli düzlem: z = h0 + gx·x + gy·y (gx, gy eğim, ör. %10 → 0.1).
 * Normal: (−gx, −gy, 1)/√(1 + gx² + gy²).
 */
export class PlaneGround implements Ground {
  readonly gradientX: number;
  readonly gradientY: number;
  readonly height0: number;
  readonly surface: SurfaceParams;
  private readonly n: Vec3;
  constructor(surface: SurfaceParams, gradientX: number, gradientY = 0, height0 = 0) {
    this.surface = surface;
    this.gradientX = gradientX;
    this.gradientY = gradientY;
    this.height0 = height0;
    this.n = new Vec3(-gradientX, -gradientY, 1);
    this.n.normalize();
  }
  sample(x: number, y: number, out: GroundSample): GroundSample {
    out.height = this.height0 + this.gradientX * x + this.gradientY * y;
    out.normal.copy(this.n);
    out.surface = this.surface;
    return out;
  }
}

/**
 * Yüksekliği ve gradyanı analitik verilen zemin (tümsek, dalga, kerb profili)
 * ve konuma göre yüzey seçimi.
 */
export class FunctionGround implements Ground {
  private readonly fn: (x: number, y: number, grad: { gx: number; gy: number }) => number;
  private readonly surfaceAt: (x: number, y: number) => SurfaceParams;
  private readonly grad = { gx: 0, gy: 0 };
  constructor(
    heightAndGradient: (x: number, y: number, grad: { gx: number; gy: number }) => number,
    surfaceAt: (x: number, y: number) => SurfaceParams,
  ) {
    this.fn = heightAndGradient;
    this.surfaceAt = surfaceAt;
  }
  sample(x: number, y: number, out: GroundSample): GroundSample {
    const g = this.grad;
    g.gx = 0;
    g.gy = 0;
    out.height = this.fn(x, y, g);
    out.normal.set(-g.gx, -g.gy, 1);
    out.normal.normalize();
    out.surface = this.surfaceAt(x, y);
    return out;
  }
}

/**
 * Düzenli ızgara yükseklik alanı, çift doğrusal (bilinear) interpolasyon.
 * Normal, interpolasyon yüzeyinin analitik gradyanından gelir (hücre içinde
 * sürekli, hücre kenarlarında yükseklik sürekli). Izgara dışında kenar
 * değerleri sabit uzatılır.
 */
export class HeightfieldGround implements Ground {
  readonly originX: number;
  readonly originY: number;
  readonly spacing: number;
  readonly nx: number;
  readonly ny: number;
  readonly heights: Float64Array;
  private readonly surfaceAt: (x: number, y: number) => SurfaceParams;

  constructor(
    originX: number,
    originY: number,
    spacing: number,
    nx: number,
    ny: number,
    heights: Float64Array,
    surfaceAt: (x: number, y: number) => SurfaceParams,
  ) {
    if (heights.length !== nx * ny) throw new Error(`HeightfieldGround: ${heights.length} ≠ ${nx}×${ny}`);
    if (!(spacing > 0) || nx < 2 || ny < 2) throw new Error('HeightfieldGround: geçersiz ızgara');
    for (const h of heights) if (!Number.isFinite(h)) throw new Error('HeightfieldGround: sonlu olmayan yükseklik');
    this.originX = originX;
    this.originY = originY;
    this.spacing = spacing;
    this.nx = nx;
    this.ny = ny;
    this.heights = heights;
    this.surfaceAt = surfaceAt;
  }

  sample(x: number, y: number, out: GroundSample): GroundSample {
    const s = this.spacing;
    let fx = (x - this.originX) / s, fy = (y - this.originY) / s;
    let clampX = false, clampY = false;
    if (fx < 0) { fx = 0; clampX = true; } else if (fx > this.nx - 1) { fx = this.nx - 1; clampX = true; }
    if (fy < 0) { fy = 0; clampY = true; } else if (fy > this.ny - 1) { fy = this.ny - 1; clampY = true; }
    const i = Math.min(Math.floor(fx), this.nx - 2), j = Math.min(Math.floor(fy), this.ny - 2);
    const u = fx - i, v = fy - j;
    const h = this.heights, nx = this.nx;
    const h00 = h[j * nx + i]!, h10 = h[j * nx + i + 1]!, h01 = h[(j + 1) * nx + i]!, h11 = h[(j + 1) * nx + i + 1]!;
    out.height = (1 - u) * (1 - v) * h00 + u * (1 - v) * h10 + (1 - u) * v * h01 + u * v * h11;
    const gx = clampX ? 0 : ((1 - v) * (h10 - h00) + v * (h11 - h01)) / s;
    const gy = clampY ? 0 : ((1 - u) * (h01 - h00) + u * (h11 - h10)) / s;
    out.normal.set(-gx, -gy, 1);
    out.normal.normalize();
    out.surface = this.surfaceAt(x, y);
    return out;
  }
}
