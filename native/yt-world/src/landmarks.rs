use crate::{MeshBuf, MAT_METAL, MAT_MOSQUE, MAT_WALL, srgb_hex};
use std::f32::consts::TAU;

fn xform(ox: f32, oy: f32, oz: f32, ca: f32, sa: f32, lx: f32, ly: f32, lz: f32) -> [f32; 3] {
    [ox + lx * ca - lz * sa, oy + ly, oz + lx * sa + lz * ca]
}

#[allow(clippy::too_many_arguments)]
fn add_box(
    buf: &mut MeshBuf,
    ox: f32, oy: f32, oz: f32, ca: f32, sa: f32,
    cx: f32, y0: f32, cz: f32, w: f32, h: f32, d: f32,
    col: [f32; 3], mat: u32,
) {
    let hw = w * 0.5;
    let hd = d * 0.5;
    let y1 = y0 + h;
    let p = |dx: f32, y: f32, dz: f32| xform(ox, oy, oz, ca, sa, cx + dx, y, cz + dz);
    let k = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
    for i in 0..4 {
        let [a, b] = k[i];
        let [c, e] = k[(i + 1) % 4];
        buf.quad(p(a, y0, b), p(a, y1, b), p(c, y1, e), p(c, y0, e), col, [0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0, 0.0], mat, 0.0);
    }
    buf.quad(p(-hw, y1, -hd), p(-hw, y1, hd), p(hw, y1, hd), p(hw, y1, -hd), col, [0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0, 0.0], mat, 0.0);
}

#[allow(clippy::too_many_arguments)]
fn add_cyl(
    buf: &mut MeshBuf,
    ox: f32, oy: f32, oz: f32, ca: f32, sa: f32,
    cx: f32, y0: f32, cz: f32, r_bot: f32, r_top: f32, h: f32, segs: usize,
    col: [f32; 3], mat: u32,
) {
    let y1 = y0 + h;
    let p = |dx: f32, y: f32, dz: f32| xform(ox, oy, oz, ca, sa, cx + dx, y, cz + dz);
    for i in 0..segs {
        let t0 = (i as f32 / segs as f32) * TAU;
        let t1 = ((i + 1) as f32 / segs as f32) * TAU;
        buf.quad(
            p(t0.cos() * r_bot, y0, t0.sin() * r_bot),
            p(t0.cos() * r_top, y1, t0.sin() * r_top),
            p(t1.cos() * r_top, y1, t1.sin() * r_top),
            p(t1.cos() * r_bot, y0, t1.sin() * r_bot),
            col,
            [0.0; 8],
            mat,
            0.0,
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn add_cone(
    buf: &mut MeshBuf,
    ox: f32, oy: f32, oz: f32, ca: f32, sa: f32,
    cx: f32, y0: f32, cz: f32, r: f32, h: f32, segs: usize,
    col: [f32; 3], mat: u32,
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
            [0.0; 6],
            mat,
            0.0,
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn add_cable_seg(
    buf: &mut MeshBuf,
    ox: f32, oy: f32, oz: f32, ca: f32, sa: f32,
    a: [f32; 3], b: [f32; 3], rad: f32, col: [f32; 3],
) {
    let pa = xform(ox, oy, oz, ca, sa, a[0], a[1], a[2]);
    let pb = xform(ox, oy, oz, ca, sa, b[0], b[1], b[2]);
    let dx = pb[0] - pa[0];
    let dy = pb[1] - pa[1];
    let dz = pb[2] - pa[2];
    let l = (dx * dx + dy * dy + dz * dz).sqrt().max(1e-4);
    let ux = dx / l;
    let uz = dz / l;
    let rx = -uz * rad;
    let rz = ux * rad;
    let p_a0 = [pa[0] - rx, pa[1] - rad, pa[2] - rz];
    let p_a1 = [pa[0] + rx, pa[1] + rad, pa[2] + rz];
    let p_b0 = [pb[0] - rx, pb[1] - rad, pb[2] - rz];
    let p_b1 = [pb[0] + rx, pb[1] + rad, pb[2] + rz];
    buf.quad(p_a0, p_a1, p_b1, p_b0, col, [0.0; 8], MAT_METAL, 0.0);
    let q_a0 = [pa[0] - rx, pa[1] + rad, pa[2] - rz];
    let q_a1 = [pa[0] + rx, pa[1] - rad, pa[2] + rz];
    let q_b0 = [pb[0] - rx, pb[1] + rad, pb[2] - rz];
    let q_b1 = [pb[0] + rx, pb[1] - rad, pb[2] + rz];
    buf.quad(q_a0, q_a1, q_b1, q_b0, col, [0.0; 8], MAT_METAL, 0.0);
}

fn build_suspension_bridge(buf: &mut MeshBuf, x: f32, z: f32, ang: f32, span: f32, tower_h: f32, deck_y: f32, half_w: f32) {
    let (sa, ca) = ang.sin_cos();
    let tower_c = srgb_hex(0xd2dae3);
    let cable_c = srgb_hex(0xc8d0da);
    let deck_c = srgb_hex(0x6d747c);
    let half_span = span * 0.5;

    // Two H-frame suspension towers
    for sx in [-half_span, half_span] {
        for sz in [-half_w, half_w] {
            add_box(buf, x, 0.0, z, ca, sa, sx, -4.0, sz, 7.5, tower_h + 4.0, 6.2, tower_c, MAT_METAL);
        }
        // Horizontal cross-beams
        for by in [deck_y - 3.0, deck_y + (tower_h - deck_y) * 0.36, deck_y + (tower_h - deck_y) * 0.68, tower_h - 4.0] {
            add_box(buf, x, 0.0, z, ca, sa, sx, by, 0.0, 5.2, 4.2, half_w * 2.0, tower_c, MAT_METAL);
        }
        // Concrete foundation piers in water
        add_box(buf, x, 0.0, z, ca, sa, sx, -6.0, 0.0, 14.0, 10.0, half_w * 2.4, srgb_hex(0xa8a49c), MAT_WALL);
    }

    // Main aerodynamic bridge deck box (spanning cleanly across the Bosphorus)
    add_box(buf, x, 0.0, z, ca, sa, 0.0, deck_y - 3.2, 0.0, span * 1.42, 3.2, half_w * 1.88, deck_c, MAT_METAL);

    // Main catenary suspension cables + vertical hangers
    let sag = (tower_h - deck_y) * 0.88;
    let steps = 28usize;
    for sz in [-half_w, half_w] {
        // Center main span parabolic cable
        for i in 0..steps {
            let t0 = (i as f32 / steps as f32) * 2.0 - 1.0;
            let t1 = ((i + 1) as f32 / steps as f32) * 2.0 - 1.0;
            let x0 = t0 * half_span;
            let x1 = t1 * half_span;
            let y0 = tower_h - sag * (1.0 - t0 * t0);
            let y1 = tower_h - sag * (1.0 - t1 * t1);
            add_cable_seg(buf, x, 0.0, z, ca, sa, [x0, y0, sz], [x1, y1, sz], 0.72, cable_c);
            // Vertical hanger cable every step
            if i > 0 {
                add_cable_seg(buf, x, 0.0, z, ca, sa, [x0, deck_y, sz], [x0, y0, sz], 0.24, cable_c);
            }
        }
        // Backstay side cables down to shore anchorages
        for dir in [-1.0_f32, 1.0] {
            let ax = dir * half_span;
            let bx = dir * (half_span + span * 0.26);
            add_cable_seg(buf, x, 0.0, z, ca, sa, [ax, tower_h, sz], [bx, deck_y - 4.0, sz], 0.68, cable_c);
        }
    }
}

fn build_galata_tower(buf: &mut MeshBuf, x: f32, base_y: f32, z: f32) {
    let stone = srgb_hex(0xc8b191);
    let dark = srgb_hex(0x4b4238);
    let lead = srgb_hex(0x636d75);
    let gold = srgb_hex(0xd9b04a);

    // Cylindrical medieval Genoese stone tower
    add_cyl(buf, x, base_y, z, 1.0, 0.0, 0.0, -4.0, 0.0, 8.2, 7.6, 44.0, 20, stone, MAT_MOSQUE);
    // Observation gallery overhang + arched windows band
    add_cyl(buf, x, base_y, z, 1.0, 0.0, 0.0, 39.5, 0.0, 8.6, 8.8, 2.2, 20, stone, MAT_MOSQUE);
    add_cyl(buf, x, base_y, z, 1.0, 0.0, 0.0, 41.7, 0.0, 7.2, 7.2, 4.5, 20, dark, MAT_MOSQUE);
    add_cyl(buf, x, base_y, z, 1.0, 0.0, 0.0, 46.0, 0.0, 7.8, 7.8, 1.2, 20, stone, MAT_MOSQUE);
    // Iconic conical lead roof + golden finial
    add_cone(buf, x, base_y, z, 1.0, 0.0, 0.0, 47.2, 0.0, 7.9, 17.5, 20, lead, MAT_METAL);
    add_cyl(buf, x, base_y, z, 1.0, 0.0, 0.0, 64.5, 0.0, 0.22, 0.14, 4.2, 8, gold, MAT_METAL);
}

/// Prism around local `(cx, cz)` with per-call rotation `rot`, optional caps
/// and the `extra` channel (1.0 on `MAT_VEHICLE_GLASS` = night glow).
#[allow(clippy::too_many_arguments)]
fn ring(
    buf: &mut MeshBuf,
    ox: f32, oz: f32, ca: f32, sa: f32,
    cx: f32, cz: f32, y0: f32, y1: f32, r0: f32, r1: f32, segs: usize, rot: f32,
    col: [f32; 3], mat: u32, extra: f32, caps: (bool, bool),
) {
    let segs = segs.max(3);
    let p = |i: usize, r: f32, y: f32| {
        let t = rot + (i as f32 / segs as f32) * TAU;
        xform(ox, 0.0, oz, ca, sa, cx + t.cos() * r, y, cz + t.sin() * r)
    };
    for i in 0..segs {
        buf.quad(p(i, r0, y0), p(i, r1, y1), p(i + 1, r1, y1), p(i + 1, r0, y0), col, [0.0; 8], mat, extra);
    }
    if caps.1 {
        let c = xform(ox, 0.0, oz, ca, sa, cx, y1, cz);
        for i in 0..segs {
            buf.tri(c, p(i + 1, r1, y1), p(i, r1, y1), col, [0.0; 6], mat, extra);
        }
    }
    if caps.0 {
        let c = xform(ox, 0.0, oz, ca, sa, cx, y0, cz);
        for i in 0..segs {
            buf.tri(c, p(i, r0, y0), p(i + 1, r0, y0), col, [0.0; 6], mat, extra);
        }
    }
}

/// Thin bar between two local points (railings, mullions, braces).
#[allow(clippy::too_many_arguments)]
fn bar_local(buf: &mut MeshBuf, ox: f32, oz: f32, ca: f32, sa: f32, a: [f32; 3], b: [f32; 3], half: f32, col: [f32; 3], mat: u32) {
    let pa = xform(ox, 0.0, oz, ca, sa, a[0], a[1], a[2]);
    let pb = xform(ox, 0.0, oz, ca, sa, b[0], b[1], b[2]);
    let (dx, dz) = (pb[0] - pa[0], pb[2] - pa[2]);
    let l = dx.hypot(dz);
    let (sx, sz) = if l > 1e-4 { (-dz / l * half, dx / l * half) } else { (half, 0.0) };
    let q = |p: [f32; 3], s: f32, t: f32| [p[0] + sx * s, p[1] + half * t, p[2] + sz * s];
    buf.quad(q(pa, -1.0, 1.0), q(pa, 1.0, 1.0), q(pb, 1.0, 1.0), q(pb, -1.0, 1.0), col, [0.0; 8], mat, 0.0);
    buf.quad(q(pa, 1.0, -1.0), q(pb, 1.0, -1.0), q(pb, 1.0, 1.0), q(pa, 1.0, 1.0), col, [0.0; 8], mat, 0.0);
    buf.quad(q(pa, -1.0, 1.0), q(pb, -1.0, 1.0), q(pb, -1.0, -1.0), q(pa, -1.0, -1.0), col, [0.0; 8], mat, 0.0);
    buf.quad(q(pa, 1.0, -1.0), q(pa, -1.0, -1.0), q(pb, -1.0, -1.0), q(pb, 1.0, -1.0), col, [0.0; 8], mat, 0.0);
}

/// Kız Kulesi (Maiden's Tower) — high-detail procedural model.
///
/// Local frame: origin = tower axis at sea level, local `+X` points to the
/// Salacak shore. Height ≈ 31 m to the finial. Contents:
/// * irregular islet rock with breakwater boulders,
/// * octagonal stone quay platform with a parapet and a boat pier (iskele)
///   towards Salacak with mooring bollards and lanterns,
/// * two-storey stone hall with arched (warm-lit at night) windows and a
///   tiled hip roof, plus a small lead-domed annex,
/// * octagonal stone base (burç) with plinth and string course, octagonal
///   shaft, corbelled lighthouse gallery with railing, glazed lantern room with
///   a glowing light core, lead conical cap (kurşun külah) and gilded finial.
fn build_maidens_tower(buf: &mut MeshBuf, x: f32, z: f32) {
    use crate::transit::MAT_VEHICLE_GLASS;
    use crate::{MAT_COBBLE, MAT_ROOF_TILE};
    use std::f32::consts::{FRAC_PI_8, PI};

    let stone = srgb_hex(0xe6dfcf);
    let stone_l = srgb_hex(0xf1ebde);
    let stone_d = srgb_hex(0xb9ae98);
    let paving = srgb_hex(0xc9bfab);
    let rock = srgb_hex(0x6f6a61);
    let roof = srgb_hex(0x9c4f3a);
    let lead = srgb_hex(0x5f6870);
    let iron = srgb_hex(0x22262a);
    let gold = srgb_hex(0xd9b04a);
    let window = srgb_hex(0x2c3238);
    let glow = srgb_hex(0xffe9b8);
    let core = srgb_hex(0xffffff);

    // Orient local +X towards the Salacak shore.
    let [sx, sz] = yt_data::to_xz(41.0205, 29.0055);
    let ang = (sz - z).atan2(sx - x);
    let (ca, sa) = (ang.cos(), ang.sin());
    let bx = |cx: f32, y0: f32, cz: f32, w: f32, h: f32, d: f32, col: [f32; 3], mat: u32, buf: &mut MeshBuf| {
        add_box(buf, x, 0.0, z, ca, sa, cx, y0, cz, w, h, d, col, mat);
    };

    // ---- Islet rock (irregular) + boulders ----
    let isl_cx = -3.0;
    let segs = 20usize;
    let rr = |t: f32| 26.0 + 2.6 * (3.0 * t).sin() + 1.8 * (5.0 * t + 1.3).cos();
    for i in 0..segs {
        let t0 = i as f32 / segs as f32 * TAU;
        let t1 = (i + 1) as f32 / segs as f32 * TAU;
        let p = |t: f32, r: f32, y: f32| xform(x, 0.0, z, ca, sa, isl_cx + t.cos() * r, y, t.sin() * r * 0.82);
        buf.quad(p(t0, rr(t0) + 3.0, -3.5), p(t0, rr(t0), 0.9), p(t1, rr(t1), 0.9), p(t1, rr(t1) + 3.0, -3.5), rock, [0.0; 8], MAT_WALL, 0.0);
    }
    for k in 0..10 {
        let t = k as f32 * 0.63 + 0.4;
        if t.cos() > 0.85 {
            continue; // keep the pier side clear
        }
        let r = rr(t) + 1.6;
        let (cx, cz) = (isl_cx + t.cos() * r, t.sin() * r * 0.82);
        let s = 1.6 + 0.9 * ((k * 7 % 5) as f32 / 5.0);
        bx(cx, -1.5, cz, s * 1.4, s, s, if k % 2 == 0 { rock } else { stone_d }, MAT_WALL, buf);
    }

    // ---- Octagonal quay platform + parapet ----
    let plat_r = 22.5;
    let plat_y0 = 0.9;
    let plat_y1 = 1.9;
    ring(buf, x, z, ca, sa, isl_cx, 0.0, plat_y0, plat_y1, plat_r, plat_r, 8, FRAC_PI_8, stone_d, MAT_WALL, 0.0, (false, false));
    ring(buf, x, z, ca, sa, isl_cx, 0.0, plat_y1, plat_y1, plat_r, 0.0, 8, FRAC_PI_8, paving, MAT_COBBLE, 0.0, (false, false));
    for i in 0..8 {
        let t0 = FRAC_PI_8 + i as f32 / 8.0 * TAU;
        let t1 = FRAC_PI_8 + (i + 1) as f32 / 8.0 * TAU;
        let mid = 0.5 * (t0 + t1);
        if mid.cos() > 0.9 {
            continue; // opening onto the boat pier
        }
        let a = [isl_cx + t0.cos() * (plat_r - 0.3), plat_y1 + 0.45, t0.sin() * (plat_r - 0.3)];
        let b = [isl_cx + t1.cos() * (plat_r - 0.3), plat_y1 + 0.45, t1.sin() * (plat_r - 0.3)];
        bar_local(buf, x, z, ca, sa, a, b, 0.45, stone_l, MAT_WALL);
    }
    // Quay lanterns on short posts around the parapet.
    for i in 0..8 {
        let t = i as f32 / 8.0 * TAU;
        if t.cos() > 0.9 {
            continue;
        }
        let (cx, cz) = (isl_cx + t.cos() * (plat_r - 0.3), t.sin() * (plat_r - 0.3));
        ring(buf, x, z, ca, sa, cx, cz, plat_y1 + 0.9, plat_y1 + 1.9, 0.07, 0.06, 6, 0.0, iron, MAT_METAL, 0.0, (false, false));
        ring(buf, x, z, ca, sa, cx, cz, plat_y1 + 1.9, plat_y1 + 2.35, 0.14, 0.2, 6, 0.0, glow, MAT_VEHICLE_GLASS, 1.0, (true, false));
        ring(buf, x, z, ca, sa, cx, cz, plat_y1 + 2.35, plat_y1 + 2.6, 0.24, 0.02, 6, 0.0, iron, MAT_METAL, 0.0, (false, false));
    }

    // ---- Boat pier (iskele) towards Salacak ----
    let pier_x0 = isl_cx + plat_r - 1.5;
    let pier_x1 = pier_x0 + 15.0;
    let pier_cx = 0.5 * (pier_x0 + pier_x1);
    bx(pier_cx, -2.5, 0.0, pier_x1 - pier_x0, 4.0, 6.0, stone_d, MAT_WALL, buf);
    bx(pier_cx, 1.5, 0.0, pier_x1 - pier_x0, 0.12, 6.2, paving, MAT_COBBLE, buf);
    for k in 0..4 {
        let px = pier_x0 + 3.0 + k as f32 * 3.8;
        for side in [-1.0_f32, 1.0] {
            let pz = side * 2.6;
            ring(buf, x, z, ca, sa, px, pz, 1.62, 2.05, 0.16, 0.14, 8, 0.0, iron, MAT_METAL, 0.0, (false, false));
            ring(buf, x, z, ca, sa, px, pz, 2.05, 2.15, 0.22, 0.2, 8, 0.0, iron, MAT_METAL, 0.0, (true, true));
        }
    }
    for side in [-1.0_f32, 1.0] {
        let (px, pz) = (pier_x1 - 0.8, side * 2.4);
        ring(buf, x, z, ca, sa, px, pz, 1.62, 4.6, 0.08, 0.06, 8, 0.0, iron, MAT_METAL, 0.0, (false, false));
        ring(buf, x, z, ca, sa, px, pz, 4.6, 5.15, 0.16, 0.24, 6, 0.0, glow, MAT_VEHICLE_GLASS, 1.0, (true, false));
        add_cone(buf, x, 0.0, z, ca, sa, px, 5.15, pz, 0.28, 0.32, 6, iron, MAT_METAL);
    }

    // ---- Stone hall (two storeys) with arched windows + tiled hip roof ----
    let (hx, hz, hw, hd) = (-11.0, 0.0, 15.0, 13.0);
    let hall_y1 = 9.2;
    bx(hx, plat_y1, hz, hw, hall_y1 - plat_y1, hd, stone, MAT_MOSQUE, buf);
    bx(hx, plat_y1, hz, hw + 0.5, 0.7, hd + 0.5, stone_d, MAT_WALL, buf);
    bx(hx, 5.3, hz, hw + 0.3, 0.3, hd + 0.3, stone_l, MAT_WALL, buf);
    bx(hx, hall_y1, hz, hw + 0.7, 0.45, hd + 0.7, stone_l, MAT_WALL, buf);
    // Windows: lower floor dark, upper floor warm-lit (restaurant) at night.
    for floor in 0..2 {
        let (y0, h, col, mat, extra) = if floor == 0 { (2.9, 1.9, window, MAT_WALL, 0.0) } else { (6.3, 2.1, glow, MAT_VEHICLE_GLASS, 1.0) };
        for i in 0..5 {
            let wx = hx - hw * 0.5 + 1.6 + i as f32 * (hw - 3.2) / 4.0;
            for side in [-1.0_f32, 1.0] {
                let wz = hz + side * (hd * 0.5 + 0.06);
                let p = |dx: f32, y: f32| xform(x, 0.0, z, ca, sa, wx + dx, y, wz);
                let (a, b, c, d) = if side > 0.0 {
                    (p(-0.5, y0), p(0.5, y0), p(0.5, y0 + h), p(-0.5, y0 + h))
                } else {
                    (p(0.5, y0), p(-0.5, y0), p(-0.5, y0 + h), p(0.5, y0 + h))
                };
                buf.quad(a, b, c, d, col, [0.0; 8], mat, extra);
                // Arch head
                buf.tri(d, c, p(0.0, y0 + h + 0.45), col, [0.0; 6], mat, extra);
            }
        }
    }
    {
        let ry = hall_y1 + 0.45;
        let (rl, rw) = (hw * 0.5 + 0.8, hd * 0.5 + 0.8);
        let rh = 3.4;
        let c = |a: f32, b: f32| xform(x, 0.0, z, ca, sa, hx + a * rl, ry, hz + b * rw);
        let ra = xform(x, 0.0, z, ca, sa, hx - (rl - rw), ry + rh, hz);
        let rb = xform(x, 0.0, z, ca, sa, hx + (rl - rw), ry + rh, hz);
        let uv = [0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0, 0.0];
        buf.quad(c(-1.0, -1.0), ra, rb, c(1.0, -1.0), roof, uv, MAT_ROOF_TILE, 0.0);
        buf.quad(c(1.0, 1.0), rb, ra, c(-1.0, 1.0), roof, uv, MAT_ROOF_TILE, 0.0);
        buf.tri(c(-1.0, 1.0), ra, c(-1.0, -1.0), roof, [0.0, 0.0, 0.5, 1.0, 1.0, 0.0], MAT_ROOF_TILE, 0.0);
        buf.tri(c(1.0, -1.0), rb, c(1.0, 1.0), roof, [0.0, 0.0, 0.5, 1.0, 1.0, 0.0], MAT_ROOF_TILE, 0.0);
    }
    // Lead-domed annex on the north-east corner.
    let (ax, az) = (5.5, 8.0);
    bx(ax, plat_y1, az, 7.0, 4.6, 6.0, stone, MAT_MOSQUE, buf);
    bx(ax, plat_y1 + 4.6, az, 7.4, 0.35, 6.4, stone_l, MAT_WALL, buf);
    ring(buf, x, z, ca, sa, ax, az, plat_y1 + 4.95, plat_y1 + 5.6, 2.4, 2.4, 12, 0.0, stone_l, MAT_MOSQUE, 0.0, (false, false));
    ring(buf, x, z, ca, sa, ax, az, plat_y1 + 5.6, plat_y1 + 7.0, 2.5, 1.7, 12, 0.0, lead, MAT_METAL, 0.0, (false, false));
    ring(buf, x, z, ca, sa, ax, az, plat_y1 + 7.0, plat_y1 + 7.7, 1.7, 0.2, 12, 0.0, lead, MAT_METAL, 0.0, (false, false));
    ring(buf, x, z, ca, sa, ax, az, plat_y1 + 7.7, plat_y1 + 8.6, 0.06, 0.03, 4, 0.0, gold, MAT_METAL, 0.0, (false, false));

    // ---- Tower: octagonal stone base (burç) ----
    let oct = FRAC_PI_8;
    ring(buf, x, z, ca, sa, 0.0, 0.0, plat_y1, plat_y1 + 0.8, 6.3, 6.1, 8, oct, stone_d, MAT_WALL, 0.0, (false, true));
    ring(buf, x, z, ca, sa, 0.0, 0.0, plat_y1 + 0.8, 11.6, 5.7, 5.35, 8, oct, stone, MAT_MOSQUE, 0.0, (false, false));
    ring(buf, x, z, ca, sa, 0.0, 0.0, 11.6, 12.1, 5.8, 5.8, 8, oct, stone_l, MAT_WALL, 0.0, (true, true));
    // Octagonal shaft
    ring(buf, x, z, ca, sa, 0.0, 0.0, 12.1, 18.4, 4.5, 4.3, 8, oct, stone, MAT_MOSQUE, 0.0, (false, false));
    // Windows on alternating faces of base and shaft (face normals at k·π/4).
    for k in 0..8 {
        let t = k as f32 * PI / 4.0;
        let (c, s) = (t.cos(), t.sin());
        for (r, y0, h, w) in [(5.55, 5.2, 2.4, 1.1), (4.42, 13.6, 2.8, 0.9)] {
            if (k % 2 == 1 && r > 5.0) || (k % 2 == 0 && r < 5.0) {
                continue;
            }
            let (tx, tz) = (-s, c);
            let p = |u: f32, y: f32| xform(x, 0.0, z, ca, sa, c * (r + 0.05) + tx * u, y, s * (r + 0.05) + tz * u);
            let (a, b, cc, d) = (p(w * 0.5, y0), p(-w * 0.5, y0), p(-w * 0.5, y0 + h), p(w * 0.5, y0 + h));
            buf.quad(a, b, cc, d, window, [0.0; 8], MAT_WALL, 0.0);
            buf.tri(d, cc, p(0.0, y0 + h + w * 0.5), window, [0.0; 6], MAT_WALL, 0.0);
        }
    }
    // Corbels under the gallery
    for k in 0..16 {
        let t = (k as f32 + 0.5) / 16.0 * TAU;
        let (cx, cz) = (t.cos() * 4.55, t.sin() * 4.55);
        bar_local(buf, x, z, ca, sa, [cx, 17.7, cz], [cx * 1.18, 18.4, cz * 1.18], 0.16, stone_l, MAT_WALL);
    }
    // Lighthouse gallery (balcony) slab + railing
    ring(buf, x, z, ca, sa, 0.0, 0.0, 18.4, 18.8, 5.7, 5.7, 8, oct, stone_l, MAT_WALL, 0.0, (true, true));
    let rail_r = 5.45;
    let corners: Vec<[f32; 2]> = (0..8).map(|i| {
        let t = oct + i as f32 / 8.0 * TAU;
        [t.cos() * rail_r, t.sin() * rail_r]
    }).collect();
    for i in 0..8 {
        let a = corners[i];
        let b = corners[(i + 1) % 8];
        for j in 0..3 {
            let f = j as f32 / 3.0;
            let p = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
            bar_local(buf, x, z, ca, sa, [p[0], 18.8, p[1]], [p[0], 19.85, p[1]], 0.035, iron, MAT_METAL);
        }
        bar_local(buf, x, z, ca, sa, [a[0], 19.85, a[1]], [b[0], 19.85, b[1]], 0.045, iron, MAT_METAL);
        bar_local(buf, x, z, ca, sa, [a[0], 19.3, a[1]], [b[0], 19.3, b[1]], 0.025, iron, MAT_METAL);
    }
    // Glazed lantern room + mullions + glowing light core (the beacon)
    ring(buf, x, z, ca, sa, 0.0, 0.0, 18.8, 19.3, 3.5, 3.5, 8, oct, stone_l, MAT_WALL, 0.0, (false, false));
    ring(buf, x, z, ca, sa, 0.0, 0.0, 19.3, 21.9, 3.3, 3.3, 8, oct, glow, MAT_VEHICLE_GLASS, 1.0, (false, false));
    for i in 0..8 {
        let t = oct + i as f32 / 8.0 * TAU;
        let (cx, cz) = (t.cos() * 3.34, t.sin() * 3.34);
        bar_local(buf, x, z, ca, sa, [cx, 19.3, cz], [cx, 21.9, cz], 0.07, iron, MAT_METAL);
    }
    ring(buf, x, z, ca, sa, 0.0, 0.0, 19.6, 21.4, 0.9, 0.9, 8, 0.0, core, MAT_VEHICLE_GLASS, 1.0, (true, true));
    // Cornice + lead conical cap (kurşun külah) + gilded finial
    ring(buf, x, z, ca, sa, 0.0, 0.0, 21.9, 22.4, 3.95, 3.95, 8, oct, iron, MAT_METAL, 0.0, (true, false));
    ring(buf, x, z, ca, sa, 0.0, 0.0, 22.4, 22.9, 3.95, 3.7, 16, 0.0, lead, MAT_METAL, 0.0, (false, false));
    add_cone(buf, x, 0.0, z, ca, sa, 0.0, 22.9, 0.0, 3.7, 6.0, 16, lead, MAT_METAL);
    ring(buf, x, z, ca, sa, 0.0, 0.0, 28.6, 29.0, 0.12, 0.34, 8, 0.0, gold, MAT_METAL, 0.0, (false, false));
    ring(buf, x, z, ca, sa, 0.0, 0.0, 29.0, 29.5, 0.34, 0.08, 8, 0.0, gold, MAT_METAL, 0.0, (false, false));
    ring(buf, x, z, ca, sa, 0.0, 0.0, 29.5, 31.2, 0.07, 0.03, 6, 0.0, gold, MAT_METAL, 0.0, (false, true));
}

fn build_camlica_tower(buf: &mut MeshBuf, x: f32, base_y: f32, z: f32) {
    let white = srgb_hex(0xe8ecef);
    let glass = srgb_hex(0x3a4d5c);
    let steel = srgb_hex(0xcad2d9);

    // Sculpted futuristic tulip tower silhouette (369 m)
    add_cyl(buf, x, base_y, z, 1.0, 0.0, 0.0, -5.0, 0.0, 14.0, 9.5, 45.0, 16, white, MAT_MOSQUE);
    add_cyl(buf, x, base_y, z, 1.0, 0.0, 0.0, 40.0, 0.0, 9.5, 13.5, 85.0, 16, white, MAT_MOSQUE);
    add_cyl(buf, x, base_y, z, 1.0, 0.0, 0.0, 125.0, 0.0, 13.5, 17.0, 42.0, 16, glass, MAT_METAL);
    add_cyl(buf, x, base_y, z, 1.0, 0.0, 0.0, 167.0, 0.0, 17.0, 7.5, 48.0, 16, white, MAT_MOSQUE);
    // Tall radio/TV mast
    add_cyl(buf, x, base_y, z, 1.0, 0.0, 0.0, 215.0, 0.0, 3.2, 0.5, 154.0, 12, steel, MAT_METAL);
}

/// Build always-visible monumental Istanbul landmarks into one merged static mesh.
pub fn build_global_landmarks() -> (Vec<crate::WorldVertex>, Vec<u32>) {
    let mut buf = MeshBuf::new();

    // 1. 15 Temmuz Sehitler Koprusu (Bosphorus Bridge) — matching src/landmarks.js coordinates
    build_suspension_bridge(&mut buf, 4839.1, -4433.7, 0.9009, 1074.0, 165.0, 64.0, 18.0);

    // 2. Fatih Sultan Mehmet Koprusu (FSM Bridge)
    build_suspension_bridge(&mut buf, 7087.5, -9498.5, -0.0601, 1090.0, 160.0, 64.0, 19.5);

    // 3. Yavuz Sultan Selim Koprusu (3rd Bridge)
    build_suspension_bridge(&mut buf, 11337.7, -21858.5, 0.5399, 1408.0, 322.0, 72.0, 28.0);

    // 4. Galata Kulesi (41.0256, 28.9742 -> x=-218.5, z=-2233.6, hill ~35m)
    let [gx, gz] = yt_data::to_xz(41.0256, 28.9742);
    build_galata_tower(&mut buf, gx, 35.0, gz);

    // 5. Kiz Kulesi (Maiden's Tower — 41.0211, 29.0041)
    let [kx, kz] = yt_data::to_xz(41.0211, 29.0041);
    build_maidens_tower(&mut buf, kx, kz);

    // 6. Camlica Kulesi (x=7455, z=-1213, baseY=218)
    build_camlica_tower(&mut buf, 7455.0, 218.0, -1213.0);

    (buf.verts, buf.indices)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::transit::MAT_VEHICLE_GLASS;

    #[test]
    fn maidens_tower_is_detailed_and_lit() {
        let [kx, kz] = yt_data::to_xz(41.0211, 29.0041);
        let mut buf = MeshBuf::new();
        build_maidens_tower(&mut buf, kx, kz);
        assert!(buf.verts.len() > 2500, "detail: {} verts", buf.verts.len());
        assert!(buf.indices.iter().all(|&i| (i as usize) < buf.verts.len()));
        let mut top: f32 = 0.0;
        let mut max_r: f32 = 0.0;
        for v in &buf.verts {
            assert!(v.pos.iter().chain(v.normal.iter()).all(|c| c.is_finite()));
            top = top.max(v.pos[1]);
            max_r = max_r.max((v.pos[0] - kx).hypot(v.pos[2] - kz));
        }
        assert!((29.0..34.0).contains(&top), "finial height {top}");
        assert!(max_r < 40.0, "footprint radius {max_r}");
        // Glowing beacon high up + lit windows / lanterns lower down.
        let glow: Vec<f32> = buf.verts.iter().filter(|v| v.mat_id == MAT_VEHICLE_GLASS && v.extra > 0.5).map(|v| v.pos[1]).collect();
        assert!(glow.iter().any(|&y| y > 19.0 && y < 22.5), "lantern room glows");
        assert!(glow.iter().any(|&y| y < 10.0), "windows / quay lanterns glow");
        // Lead cap above the lantern, octagonal stone base below it.
        assert!(buf.verts.iter().any(|v| v.mat_id == MAT_METAL && v.pos[1] > 25.0));
        assert!(buf.verts.iter().any(|v| v.mat_id == MAT_MOSQUE && v.pos[1] > 11.0 && v.pos[1] < 12.0));
    }

    #[test]
    fn global_landmarks_still_build() {
        let (v, i) = build_global_landmarks();
        assert!(!v.is_empty() && i.len() % 3 == 0);
        assert!(i.iter().all(|&k| (k as usize) < v.len()));
    }
}
