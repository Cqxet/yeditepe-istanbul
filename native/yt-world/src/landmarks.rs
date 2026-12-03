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

fn build_maidens_tower(buf: &mut MeshBuf, x: f32, z: f32) {
    let stone = srgb_hex(0xe4dccb);
    let rock = srgb_hex(0x7c766c);
    let roof = srgb_hex(0x8e4c3a);
    let lead = srgb_hex(0x626b73);
    let gold = srgb_hex(0xd9b04a);

    // Islet rock & quay platform
    add_cyl(buf, x, 0.0, z, 1.0, 0.0, 0.0, -2.5, 0.0, 24.0, 21.0, 4.2, 16, rock, MAT_WALL);
    // Courtyard walls
    add_box(buf, x, 1.7, z, 1.0, 0.0, 0.0, 0.0, 0.0, 22.0, 5.5, 18.0, stone, MAT_MOSQUE);
    add_box(buf, x, 7.2, z, 1.0, 0.0, 0.0, 0.0, 0.0, 22.6, 1.2, 18.6, roof, MAT_WALL);
    // Central white square tower + cupola + spire
    add_box(buf, x, 1.7, z, 1.0, 0.0, 0.0, 0.0, 0.0, 9.5, 19.0, 9.5, stone, MAT_MOSQUE);
    add_cyl(buf, x, 20.7, z, 1.0, 0.0, 0.0, 0.0, 0.0, 4.8, 4.8, 3.2, 14, stone, MAT_MOSQUE);
    add_cone(buf, x, 23.9, z, 1.0, 0.0, 0.0, 0.0, 0.0, 5.0, 6.5, 14, lead, MAT_METAL);
    add_cyl(buf, x, 30.4, z, 1.0, 0.0, 0.0, 0.0, 0.0, 0.16, 0.12, 3.0, 8, gold, MAT_METAL);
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
