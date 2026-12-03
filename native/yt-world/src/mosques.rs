use crate::{MeshBuf, MAT_MOSQUE, MAT_METAL, srgb_hex};
use std::f32::consts::TAU;

const STONES: [u32; 5] = [0xe3d9c6, 0xd9cdb6, 0xe9e2d4, 0xcfc4af, 0xdcd2c2];
const LEAD: u32 = 0x8f989d;
const LEAD_D: u32 = 0x636d75;
const WIN: u32 = 0x35312b;
const GOLD: u32 = 0xd9b04a;

fn xform(ox: f32, oy: f32, oz: f32, ca: f32, sa: f32, lx: f32, ly: f32, lz: f32) -> [f32; 3] {
    [ox + lx * ca - lz * sa, oy + ly, oz + lx * sa + lz * ca]
}

fn add_box(
    buf: &mut MeshBuf,
    ox: f32,
    oy: f32,
    oz: f32,
    ca: f32,
    sa: f32,
    cx: f32,
    y0: f32,
    cz: f32,
    w: f32,
    h: f32,
    d: f32,
    col: [f32; 3],
    mat: u32,
) {
    let hw = w * 0.5;
    let hd = d * 0.5;
    let y1 = y0 + h;
    let p = |dx: f32, y: f32, dz: f32| xform(ox, oy, oz, ca, sa, cx + dx, y, cz + dz);
    let k = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
    for i in 0..4 {
        let [a, b] = k[i];
        let [c, e] = k[(i + 1) % 4];
        buf.quad(
            p(a, y0, b),
            p(a, y1, b),
            p(c, y1, e),
            p(c, y0, e),
            col,
            [0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0, 0.0],
            mat,
            0.0,
        );
    }
    buf.quad(
        p(-hw, y1, -hd),
        p(-hw, y1, hd),
        p(hw, y1, hd),
        p(hw, y1, -hd),
        col,
        [0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0, 0.0],
        mat,
        0.0,
    );
}

#[allow(clippy::too_many_arguments)]
fn add_cyl(
    buf: &mut MeshBuf,
    ox: f32,
    oy: f32,
    oz: f32,
    ca: f32,
    sa: f32,
    cx: f32,
    y0: f32,
    cz: f32,
    r: f32,
    h: f32,
    segs: usize,
    col: [f32; 3],
    mat: u32,
) {
    let y1 = y0 + h;
    let p = |dx: f32, y: f32, dz: f32| xform(ox, oy, oz, ca, sa, cx + dx, y, cz + dz);
    for i in 0..segs {
        let t0 = (i as f32 / segs as f32) * TAU;
        let t1 = ((i + 1) as f32 / segs as f32) * TAU;
        let (x0, z0) = (t0.cos() * r, t0.sin() * r);
        let (x1, z1) = (t1.cos() * r, t1.sin() * r);
        buf.quad(
            p(x0, y0, z0),
            p(x0, y1, z0),
            p(x1, y1, z1),
            p(x1, y0, z1),
            col,
            [0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0, 0.0],
            mat,
            0.0,
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn add_cone(
    buf: &mut MeshBuf,
    ox: f32,
    oy: f32,
    oz: f32,
    ca: f32,
    sa: f32,
    cx: f32,
    y0: f32,
    cz: f32,
    r: f32,
    h: f32,
    segs: usize,
    col: [f32; 3],
    mat: u32,
) {
    let tip = xform(ox, oy, oz, ca, sa, cx, y0 + h, cz);
    let p = |dx: f32, y: f32, dz: f32| xform(ox, oy, oz, ca, sa, cx + dx, y, cz + dz);
    for i in 0..segs {
        let t0 = (i as f32 / segs as f32) * TAU;
        let t1 = ((i + 1) as f32 / segs as f32) * TAU;
        buf.tri(
            p(t0.cos() * r, y0, t0.sin() * r),
            tip,
            p(t1.cos() * r, y0, t1.sin() * r),
            col,
            [0.0, 0.0, 0.5, 1.0, 1.0, 0.0],
            mat,
            0.0,
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn add_dome(
    buf: &mut MeshBuf,
    ox: f32,
    oy: f32,
    oz: f32,
    ca: f32,
    sa: f32,
    cx: f32,
    y0: f32,
    cz: f32,
    rx: f32,
    ry: f32,
    rz: f32,
    segs: usize,
    rings: usize,
    col: [f32; 3],
    mat: u32,
) {
    let p = |dx: f32, y: f32, dz: f32| xform(ox, oy, oz, ca, sa, cx + dx, y, cz + dz);
    for r in 0..rings {
        let phi0 = (r as f32 / rings as f32) * std::f32::consts::FRAC_PI_2;
        let phi1 = ((r + 1) as f32 / rings as f32) * std::f32::consts::FRAC_PI_2;
        let (cr0, sr0) = (phi0.cos(), phi0.sin());
        let (cr1, sr1) = (phi1.cos(), phi1.sin());
        for i in 0..segs {
            let t0 = (i as f32 / segs as f32) * TAU;
            let t1 = ((i + 1) as f32 / segs as f32) * TAU;
            let a = p(t0.cos() * cr0 * rx, y0 + sr0 * ry, t0.sin() * cr0 * rz);
            let b = p(t0.cos() * cr1 * rx, y0 + sr1 * ry, t0.sin() * cr1 * rz);
            let c = p(t1.cos() * cr1 * rx, y0 + sr1 * ry, t1.sin() * cr1 * rz);
            let d = p(t1.cos() * cr0 * rx, y0 + sr0 * ry, t1.sin() * cr0 * rz);
            if r + 1 == rings {
                buf.tri(a, b, d, col, [0.0; 6], mat, 0.0);
            } else {
                buf.quad(a, b, c, d, col, [0.0; 8], mat, 0.0);
            }
        }
    }
}

pub fn build_mosques(buf: &mut MeshBuf, list: &[[i32; 8]], ox: f32, oz: f32) {
    let lead = srgb_hex(LEAD);
    let lead_d = srgb_hex(LEAD_D);
    let win = srgb_hex(WIN);
    let gold = srgb_hex(GOLD);

    for r in list {
        let x = ox + r[0] as f32 / 10.0;
        let z = oz + r[1] as f32 / 10.0;
        let y = r[2] as f32 / 10.0;
        let mut ang = r[3] as f32 / 1000.0;
        let mut hu = r[4] as f32 / 10.0;
        let mut hv = r[5] as f32 / 10.0;
        let mn = r[6];
        let rnd = r[7] as f32 / 1000.0;
        if hv > hu {
            std::mem::swap(&mut hu, &mut hv);
            ang += std::f32::consts::FRAC_PI_2;
        }
        let (sa, ca) = ang.sin_cos();
        let stone = srgb_hex(STONES[(rnd * STONES.len() as f32) as usize % STONES.len()]);

        let courtyard = hu / hv.max(0.1) > 1.45 && hv > 13.0;
        let hall_u = if courtyard { hv } else { hu };
        let cu = if courtyard { hu - hall_u } else { 0.0 };
        let s = hall_u.min(hv);
        let big = s > 11.0;
        let body_h = (s * if big { 0.82 } else { 0.7 }).max(4.2);

        add_box(buf, x, y, z, ca, sa, cu, -3.0, 0.0, hall_u * 2.0, body_h + 3.0, hv * 2.0, stone, MAT_MOSQUE);
        add_box(buf, x, y, z, ca, sa, cu, body_h, 0.0, hall_u * 1.98 + 0.6, 0.5, hv * 2.0 + 0.6, lead_d, MAT_METAL);

        let nw = (hall_u / 3.0).round().max(2.0) as usize;
        let rows: &[f32] = if big { &[0.22, 0.6] } else { &[0.35] };
        for i in 0..nw {
            for &row in rows {
                let u = cu - hall_u + ((i as f32 + 0.5) * hall_u * 2.0) / nw as f32;
                for sg in [-1.0_f32, 1.0] {
                    add_box(buf, x, y, z, ca, sa, u, body_h * row, sg * hv, 1.2, body_h * 0.22, 0.16, win, MAT_MOSQUE);
                }
                let v = -hv + ((i as f32 + 0.5) * hv * 2.0) / nw as f32;
                for sg in [-1.0_f32, 1.0] {
                    add_box(buf, x, y, z, ca, sa, cu + sg * hall_u, body_h * row, v, 0.16, body_h * 0.22, 1.2, win, MAT_MOSQUE);
                }
            }
        }

        let rad = s * if big { 0.56 } else { 0.74 };
        let drum_h = (s * 0.2).max(1.2);
        let mut top_y = body_h + 0.5;
        if big {
            let s2 = s * 0.74;
            add_box(buf, x, y, z, ca, sa, cu, top_y, 0.0, s2 * 2.0, s * 0.24, s2 * 2.0, stone, MAT_MOSQUE);
            for [a, b] in [[1.0_f32, 0.0], [-1.0, 0.0], [0.0, 1.0], [0.0, -1.0]] {
                add_dome(buf, x, y, z, ca, sa, cu + a * rad * 0.86, top_y, b * rad * 0.86, rad * 0.8, rad * 0.62, rad * 0.8, 12, 5, lead, MAT_METAL);
            }
            for [a, b] in [[1.0_f32, 1.0], [-1.0, 1.0], [1.0, -1.0], [-1.0, -1.0]] {
                add_cyl(buf, x, y, z, ca, sa, cu + a * s2 * 0.96, top_y - s * 0.19, b * s2 * 0.96, s * 0.15, s * 0.5, 10, stone, MAT_MOSQUE);
                add_dome(buf, x, y, z, ca, sa, cu + a * s2 * 0.96, top_y + s * 0.31, b * s2 * 0.96, s * 0.17, s * 0.15, s * 0.17, 10, 4, lead, MAT_METAL);
            }
            top_y += s * 0.24;
        }
        add_cyl(buf, x, y, z, ca, sa, cu, top_y, 0.0, rad * 1.02, drum_h, 16, stone, MAT_MOSQUE);
        add_cyl(buf, x, y, z, ca, sa, cu, top_y + drum_h * 0.32, 0.0, rad * 1.035, drum_h * 0.45, 16, win, MAT_MOSQUE);
        add_dome(buf, x, y, z, ca, sa, cu, top_y + drum_h, 0.0, rad, rad * 0.88, rad, 18, 7, lead, MAT_METAL);
        add_cyl(buf, x, y, z, ca, sa, cu, top_y + drum_h + rad * 0.88, 0.0, 0.12, 1.8, 6, gold, MAT_METAL);

        if courtyard {
            let aw = 3.4;
            let ah = (body_h * 0.55).min(6.5);
            let u0 = -hu;
            let u1 = cu - hall_u;
            add_box(buf, x, y, z, ca, sa, u0 + aw * 0.5, -3.0, 0.0, aw, ah + 3.0, hv * 2.0, stone, MAT_MOSQUE);
            for sg in [-1.0_f32, 1.0] {
                add_box(buf, x, y, z, ca, sa, (u0 + u1) * 0.5, -3.0, sg * (hv - aw * 0.5), u1 - u0, ah + 3.0, aw, stone, MAT_MOSQUE);
            }
            let nd = ((hv * 2.0) / 4.4).round().max(2.0) as usize;
            for i in 0..nd {
                add_dome(buf, x, y, z, ca, sa, u0 + aw * 0.5, ah, -hv + ((i as f32 + 0.5) * hv * 2.0) / nd as f32, 1.75, 1.25, 1.75, 8, 4, lead, MAT_METAL);
            }
        }

        // Minarets
        let mh = (16.0 + s * if big { 2.1 } else { 1.5 }).min(74.0);
        let mr = (0.75 + s * 0.035).min(1.9);
        let mut spots = Vec::new();
        if mn >= 4 {
            spots.push([cu - hall_u, -hv]);
            spots.push([cu - hall_u, hv]);
            spots.push([cu + hall_u, -hv]);
            spots.push([cu + hall_u, hv]);
            if mn >= 6 {
                spots.push([-hu - 1.0, -hv]);
                spots.push([-hu - 1.0, hv]);
            }
        } else if mn >= 2 {
            spots.push([cu - hall_u, -hv]);
            spots.push([cu - hall_u, hv]);
        } else {
            spots.push([cu - hall_u, if rnd > 0.5 { hv } else { -hv }]);
        }
        for (i, [lx, lz]) in spots.into_iter().enumerate() {
            let h = if mn >= 6 && i >= 4 { mh * 0.82 } else { mh };
            let dir_x = if lx - cu >= 0.0 { 1.0 } else { -1.0 };
            let dir_z = if lz >= 0.0 { 1.0 } else { -1.0 };
            let ex = lx + dir_x * mr * 0.6;
            let ez = lz + dir_z * mr * 0.6;
            add_box(buf, x, y, z, ca, sa, ex, -1.5, ez, mr * 2.6, h * 0.18 + 3.0, mr * 2.6, stone, MAT_MOSQUE);
            add_cyl(buf, x, y, z, ca, sa, ex, h * 0.16, ez, mr, h * 0.62, 10, stone, MAT_MOSQUE);
            let balcs: &[f32] = if big { &[0.5, 0.66] } else { &[0.62] };
            for &b in balcs {
                add_cyl(buf, x, y, z, ca, sa, ex, h * b - 0.45, ez, mr * 1.75, 0.9, 10, stone, MAT_MOSQUE);
            }
            add_cyl(buf, x, y, z, ca, sa, ex, h * 0.65, ez, mr * 0.82, h * 0.14, 10, stone, MAT_MOSQUE);
            add_cone(buf, x, y, z, ca, sa, ex, h * 0.79, ez, mr * 1.15, h * 0.17, 10, lead_d, MAT_METAL);
            add_cyl(buf, x, y, z, ca, sa, ex, h * 0.96, ez, 0.1, 1.6, 6, gold, MAT_METAL);
        }
    }
}
