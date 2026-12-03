// Yedi Tepe Native (Rust + wgpu) — AAA Post-Processing Pipeline:
// Half-Res Horizon-Search GTAO + Depth-Aware Bilateral Blur + Screen-Space Contact Shadows +
// Bosphorus Water & Wet Asphalt SSR + 5-Mip Karis HDR Bloom + Subpixel FXAA + ACES Filmic Finish.
// Adapted from Earth Online surfaces_ao.wgsl / look_finish.wgsl (Apache-2.0, (c) 2026 Duola).

struct FrameUniforms {
    view_proj: mat4x4<f32>,
    inv_view_proj: mat4x4<f32>,
    view: mat4x4<f32>,
    proj: mat4x4<f32>,
    inv_proj: mat4x4<f32>,
    inv_view: mat4x4<f32>,
    sun_vp: mat4x4<f32>,
    cam_pos: vec4<f32>,
    sun_dir: vec4<f32>,
    sun_col: vec4<f32>,
    sky_col: vec4<f32>,
    ground_col: vec4<f32>,
    fog_col: vec4<f32>,
    tile_range: vec4<f32>,
    post_params: vec4<f32>,
    disc_col: vec4<f32>,
    res_flags: vec4<f32>,      // xy = render res, z = ao_enable, w = ssr_enable
    bloom_flags: vec4<f32>,    // x = bloom_strength, y = fxaa_enable, z = near, w = far
};

@group(0) @binding(0) var<uniform> U: FrameUniforms;
@group(0) @binding(1) var t_sky: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;

@group(1) @binding(0) var t_a: texture_2d<f32>;       // primary color / HDR / bloom src
@group(1) @binding(1) var t_b: texture_2d<f32>;       // secondary (AO / bloom base)
@group(1) @binding(2) var t_depth: texture_depth_2d;  // scene depth
@group(1) @binding(3) var<uniform> P: vec4<f32>;      // pass-specific params (dir/px/first/etc.)

const PI: f32 = 3.14159265;

struct PostOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_quad(@builtin(vertex_index) vi: u32) -> PostOut {
    var p = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
    var o: PostOut;
    o.pos = vec4<f32>(p[vi], 0.0, 1.0);
    o.uv = vec2<f32>(p[vi].x * 0.5 + 0.5, 0.5 - p[vi].y * 0.5);
    return o;
}

fn ign(p: vec2<f32>) -> f32 {
    return fract(52.9829189 * fract(dot(p, vec2<f32>(0.06711056, 0.00583715))));
}

fn gh(p: vec2<f32>) -> f32 {
    var q = fract(p * vec2<f32>(123.34, 456.21));
    q += dot(q, q + 45.32);
    return fract(q.x * q.y);
}

fn gn(p: vec2<f32>) -> f32 {
    let i = floor(p);
    var f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(gh(i), gh(i + vec2<f32>(1.0, 0.0)), f.x),
        mix(gh(i + vec2<f32>(0.0, 1.0)), gh(i + vec2<f32>(1.0, 1.0)), f.x),
        f.y
    );
}

fn gf(p: vec2<f32>) -> f32 {
    return gn(p) * 0.55 + gn(p * 2.13 + vec2<f32>(7.1, 3.7)) * 0.28 + gn(p * 4.37 + vec2<f32>(3.3, 9.1)) * 0.17;
}

fn raw_d(uv: vec2<f32>) -> f32 {
    let dim = vec2<f32>(textureDimensions(t_depth));
    let ic = vec2<i32>(clamp(uv * dim, vec2<f32>(0.0), dim - vec2<f32>(1.0)));
    return textureLoad(t_depth, ic, 0);
}

fn view_pos(uv: vec2<f32>, d: f32) -> vec3<f32> {
    let ndc = vec4<f32>(uv.x * 2.0 - 1.0, (1.0 - uv.y) * 2.0 - 1.0, d, 1.0);
    let p = U.inv_proj * ndc;
    return p.xyz / p.w;
}

fn project_uv(vp: vec3<f32>) -> vec3<f32> {
    let cp = U.proj * vec4<f32>(vp, 1.0);
    let ndc = cp.xyz / cp.w;
    return vec3<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5, ndc.z);
}

fn sample_sky(dir: vec3<f32>) -> vec3<f32> {
    let d = normalize(dir);
    let u = atan2(d.z, d.x) / (2.0 * PI) + 0.5;
    let v = 0.5 - asin(clamp(d.y, -1.0, 1.0)) / PI;
    return textureSampleLevel(t_sky, s_lin, vec2<f32>(fract(u), clamp(v, 0.002, 0.998)), 0.0).rgb;
}

// ==================== PASS A1: HALF-RES GTAO ====================
fn gtao_arc(h: f32, n: f32) -> f32 {
    return 0.25 * (-cos(2.0 * h - n) + cos(n) + 2.0 * h * sin(n));
}

fn gtao_trace(uv: vec2<f32>, vp: vec3<f32>, nrm: vec3<f32>, vdir: vec3<f32>, radius: f32, max_px: f32, steps: i32, nz: f32, fpow: f32) -> f32 {
    let res = U.res_flags.xy;
    let reach = min(radius * U.proj[1][1] * 0.5 * res.y / max(-vp.z, 0.1), max_px);
    if (reach < 1.5) {
        return 1.0;
    }
    var vis = 0.0;
    for (var s = 0; s < 2; s++) {
        let phi = (f32(s) + nz) * 1.5707963;
        let dir = vec2<f32>(cos(phi), sin(phi));
        let sd = vec3<f32>(dir.x, -dir.y, 0.0);
        let t_vec = sd - vdir * dot(sd, vdir);
        let ax = normalize(cross(sd, vdir));
        let np = nrm - ax * dot(nrm, ax);
        let nl = length(np) + 1e-5;
        let n = sign(dot(t_vec, np)) * acos(clamp(dot(np, vdir) / nl, -1.0, 1.0));
        var h0 = -1.0;
        var h1 = -1.0;
        for (var i = 0; i < 8; i++) {
            if (i >= steps) { break; }
            var t = (f32(i) + 0.35 + 0.65 * fract(nz * 7.13 + f32(i) * 0.618)) / f32(steps);
            t = t * t;
            let off = dir * max(t * reach, 1.0 + f32(i)) / res;
            for (var sg = 0; sg < 2; sg++) {
                let q = uv + select(-off, off, sg == 0);
                if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) { continue; }
                let d = raw_d(q);
                if (d >= 0.99995) { continue; }
                let w = view_pos(q, d) - vp;
                let l = length(w);
                let fall = clamp(1.0 - pow(l / radius, fpow), 0.0, 1.0);
                let c = mix(-1.0, dot(w / max(l, 1e-4), vdir), fall);
                if (sg == 0) { h1 = max(h1, c); } else { h0 = max(h0, c); }
            }
        }
        let a0 = n + max(-acos(clamp(h0, -1.0, 1.0)) - n, -1.5707963);
        let a1 = n + min( acos(clamp(h1, -1.0, 1.0)) - n,  1.5707963);
        vis += nl * (gtao_arc(a0, n) + gtao_arc(a1, n));
    }
    return clamp(vis * 0.5, 0.0, 1.0);
}

@fragment
fn fs_gtao(in: PostOut) -> @location(0) vec4<f32> {
    let d = raw_d(in.uv);
    if (d >= 0.99995) {
        return vec4<f32>(1.0, 1.0, 0.0, 1e5);
    }
    var vp = view_pos(in.uv, d);
    let px = 1.0 / U.res_flags.xy;
    let r = view_pos(in.uv + vec2<f32>(px.x, 0.0), raw_d(in.uv + vec2<f32>(px.x, 0.0))) - vp;
    let l = vp - view_pos(in.uv - vec2<f32>(px.x, 0.0), raw_d(in.uv - vec2<f32>(px.x, 0.0)));
    let u = view_pos(in.uv - vec2<f32>(0.0, px.y), raw_d(in.uv - vec2<f32>(0.0, px.y))) - vp;
    let b = vp - view_pos(in.uv + vec2<f32>(0.0, px.y), raw_d(in.uv + vec2<f32>(0.0, px.y)));
    let dx = select(l, r, dot(r, r) < dot(l, l));
    let dy = select(b, u, dot(u, u) < dot(b, b));
    var nrm = normalize(cross(dx, dy));
    let vdir = normalize(-vp);
    if (dot(nrm, vdir) < 0.0) { nrm = -nrm; }
    vp += nrm * (0.004 * -vp.z * 0.2 + 0.015);
    let nz = ign(in.pos.xy);
    let near_ao = select(1.0, mix(gtao_trace(in.uv, vp, nrm, vdir, 3.4, 96.0, 6, nz, 2.0), 1.0, smoothstep(150.0, 250.0, -vp.z)), -vp.z < 250.0);
    let far_ao = gtao_trace(in.uv, vp, nrm, vdir, 24.0, 260.0, 7, fract(nz + 0.5), 3.6);
    return vec4<f32>(near_ao, far_ao, 0.0, -vp.z);
}

// ==================== PASS A2: BILATERAL DEPTH-AWARE AO BLUR ====================
@fragment
fn fs_ao_blur(in: PostOut) -> @location(0) vec4<f32> {
    let c = textureSampleLevel(t_a, s_lin, in.uv, 0.0);
    var s = c.xy;
    var w = 1.0;
    for (var i = -3; i <= 3; i++) {
        if (i == 0) { continue; }
        let q = textureSampleLevel(t_a, s_lin, in.uv + P.xy * f32(i), 0.0);
        let k = exp(-abs(q.w - c.w) / (0.08 + c.w * 0.014)) * (1.0 - abs(f32(i)) * 0.15);
        s += q.xy * k;
        w += k;
    }
    return vec4<f32>(s / w, 0.0, c.w);
}

// ==================== PASS B: COMPOSITE (GTAO + CONTACT SHADOWS + BOSPHORUS SSR + AERIAL FOG) ====================
fn multi_bounce_ao(v: f32, alb: vec3<f32>) -> vec3<f32> {
    let x = 2.0404 * alb - 0.3324;
    let y = -4.7951 * alb + 0.6417;
    let z = 2.7552 * alb + 0.6903;
    return max(vec3<f32>(v), ((v * x + y) * v + z) * v);
}

@fragment
fn fs_composite(in: PostOut) -> @location(0) vec4<f32> {
    let hdr = textureSampleLevel(t_a, s_lin, in.uv, 0.0);
    var col = min(hdr.rgb, vec3<f32>(350.0));
    let d = raw_d(in.uv);
    if (d >= 0.99995) {
        return vec4<f32>(col, 1.0);
    }

    let vp = view_pos(in.uv, d);
    let wp = (U.inv_view * vec4<f32>(vp, 1.0)).xyz;
    let rd_raw = wp - U.cam_pos.xyz;
    let dist = length(rd_raw);
    let rd = rd_raw / max(dist, 1e-4);
    let water = 1.0 - clamp(hdr.a, 0.0, 1.0);

    // 1. GTAO + Screen-Space Contact Shadows on solid geometry
    if (U.res_flags.z > 0.5 && water < 0.5) {
        let px = 2.0 / U.res_flags.xy;
        var ao_s = vec2<f32>(0.0);
        var ao_w = 0.0;
        for (var x = 0; x < 2; x++) {
            for (var y = 0; y < 2; y++) {
                let q = textureSampleLevel(t_b, s_lin, in.uv + (vec2<f32>(f32(x), f32(y)) - 0.5) * px, 0.0);
                let k = exp(-abs(q.w - (-vp.z)) / (0.09 + (-vp.z) * 0.016)) + 1e-4;
                ao_s += q.xy * k;
                ao_w += k;
            }
        }
        let ao = ao_s / ao_w;
        let vis = min(ao.x, mix(1.0, ao.y, 0.65));
        let lum = dot(col, vec3<f32>(0.2126, 0.7152, 0.0722));
        let alb = clamp(col / (lum * 1.6 + 0.05), vec3<f32>(0.0), vec3<f32>(1.0)) * 0.55;
        col *= multi_bounce_ao(vis, alb);

        // 8-step micro contact shadows (tires, curbs, building bases, balcony ledges)
        if (dist < 90.0 && U.sun_dir.y > 0.06 && U.sun_col.w > 0.05) {
            let s_dir_v = normalize((U.view * vec4<f32>(normalize(U.sun_dir.xyz), 0.0)).xyz);
            let cs_fade = 1.0 - smoothstep(45.0, 90.0, dist);
            let jit = ign(in.pos.xy + vec2<f32>(3.7, 11.3));
            var occ = 0.0;
            for (var ci = 1; ci <= 8; ci++) {
                let st = (f32(ci) - 0.35 + 0.7 * jit) * 0.20;
                let sp = vp + s_dir_v * st;
                if (sp.z > -0.25) { break; }
                let cu = project_uv(sp);
                if (cu.x < 0.0 || cu.x > 1.0 || cu.y < 0.0 || cu.y > 1.0) { break; }
                let cd = raw_d(cu.xy);
                if (cd < 0.99995) {
                    let cz = view_pos(cu.xy, cd).z;
                    let dz = cz - sp.z;
                    if (dz > 0.035 && dz < 0.45) {
                        occ = max(occ, 1.0 - f32(ci) / 9.0);
                    }
                }
            }
            col *= 1.0 - occ * 0.44 * cs_fade;
        }
    }

    // 2. Bosphorus Water Screen-Space Reflections (real city skyline, mosques, bridges & night lights!)
    if (U.res_flags.w > 0.5 && water > 0.5) {
        let t_w = U.cam_pos.w;
        let eps = 0.5;
        let d1 = vec2<f32>(t_w * 0.55, t_w * 0.28);
        let d2 = vec2<f32>(-t_w * 0.38, t_w * 0.62);
        let h0 = gf(wp.xz * 0.085 + d1) * 0.6 + gf(wp.xz * 0.24 + d2 + vec2<f32>(19.3, 7.1)) * 0.4;
        let hx = gf((wp.xz + vec2<f32>(eps, 0.0)) * 0.085 + d1) * 0.6 + gf((wp.xz + vec2<f32>(eps, 0.0)) * 0.24 + d2 + vec2<f32>(19.3, 7.1)) * 0.4;
        let hz = gf((wp.xz + vec2<f32>(0.0, eps)) * 0.085 + d1) * 0.6 + gf((wp.xz + vec2<f32>(0.0, eps)) * 0.24 + d2 + vec2<f32>(19.3, 7.1)) * 0.4;
        let wfade = 1.0 - smoothstep(200.0, 2600.0, dist);
        let wn = normalize(vec3<f32>((h0 - hx) / eps * 0.22 * wfade, 1.0, (h0 - hz) / eps * 0.22 * wfade));
        var r_dir = reflect(rd, wn);
        r_dir.y = abs(r_dir.y) + 0.004;
        r_dir = normalize(r_dir);

        let vd = (U.view * vec4<f32>(r_dir, 0.0)).xyz;
        var t_ray = 1.4;
        var prev = 0.0;
        var hit = vec2<f32>(-1.0);
        let jit = ign(in.pos.xy);
        for (var i = 0; i < 44; i++) {
            let tt = t_ray * (1.0 + 0.14 * jit);
            let q = vp + vd * tt;
            if (q.z > -0.3) { break; }
            let cu = project_uv(q);
            if (cu.x < 0.0 || cu.x > 1.0 || cu.y < 0.0 || cu.y > 1.0) { break; }
            let sd = raw_d(cu.xy);
            if (sd < 0.99995) {
                let sz = view_pos(cu.xy, sd).z;
                let dz = sz - q.z;
                if (dz > 0.0 && dz < 3.5 + tt * 0.095) {
                    var lo_t = prev;
                    var hi_t = tt;
                    var best_uv = cu.xy;
                    for (var j = 0; j < 4; j++) {
                        let m = 0.5 * (lo_t + hi_t);
                        let qq = vp + vd * m;
                        let c2 = project_uv(qq);
                        let s2 = view_pos(c2.xy, raw_d(c2.xy)).z;
                        if (s2 > qq.z) { hi_t = m; } else { lo_t = m; }
                        best_uv = c2.xy;
                    }
                    hit = best_uv;
                    break;
                }
            }
            prev = tt;
            t_ray = t_ray * 1.14 + 0.4;
            if (t_ray > 4800.0) { break; }
        }
        if (hit.x >= 0.0) {
            let hc = textureSampleLevel(t_a, s_lin, hit, 0.0);
            if (hc.a > 0.5) {
                let edge = smoothstep(vec2<f32>(0.0), vec2<f32>(0.07), hit) * (1.0 - smoothstep(vec2<f32>(0.93), vec2<f32>(1.0), hit));
                let fres = 0.04 + 0.96 * pow(1.0 - max(dot(wn, -rd), 0.0), 4.5);
                let refl_sky = sample_sky(r_dir) * 0.92;
                let delta = (min(hc.rgb, vec3<f32>(40.0)) - refl_sky) * fres * edge.x * edge.y * 0.92;
                col = max(col + delta, col * 0.25);
            }
        }
    } else if (U.res_flags.w > 0.5 && water > 0.04 && water <= 0.48 && dist < 200.0) {
        // Wet asphalt puddle SSR
        let wet_k = clamp(water / 0.42, 0.0, 1.0) * (1.0 - smoothstep(120.0, 200.0, dist));
        let r_dir = reflect(rd, vec3<f32>(0.0, 1.0, 0.0));
        if (r_dir.y > 0.01) {
            let vd = (U.view * vec4<f32>(r_dir, 0.0)).xyz;
            var t_ray = 0.5;
            var hit = vec2<f32>(-1.0);
            let jit = ign(in.pos.xy);
            for (var i = 0; i < 22; i++) {
                let tt = t_ray * (1.0 + 0.14 * jit);
                let q = vp + vd * tt;
                if (q.z > -0.3) { break; }
                let cu = project_uv(q);
                if (cu.x < 0.0 || cu.x > 1.0 || cu.y < 0.0 || cu.y > 1.0) { break; }
                let sd = raw_d(cu.xy);
                if (sd < 0.99995) {
                    let sz = view_pos(cu.xy, sd).z;
                    let dz = sz - q.z;
                    if (dz > 0.0 && dz < 1.5 + tt * 0.08) { hit = cu.xy; break; }
                }
                t_ray = t_ray * 1.2 + 0.25;
            }
            let fres = 0.05 + 0.95 * pow(1.0 - max(-rd.y, 0.0), 4.0);
            var rc = sample_sky(r_dir);
            if (hit.x >= 0.0) {
                let hc = textureSampleLevel(t_a, s_lin, hit, 0.0);
                let edge = smoothstep(vec2<f32>(0.0), vec2<f32>(0.08), hit) * (1.0 - smoothstep(vec2<f32>(0.92), vec2<f32>(1.0), hit));
                rc = mix(rc, min(hc.rgb, vec3<f32>(30.0)), edge.x * edge.y);
            }
            col = mix(col, rc, clamp(fres * wet_k * 0.78, 0.0, 0.78));
        }
    }

    // 3. Atmospheric Aerial Perspective & Height Fog (applied cleanly AFTER AO & SSR!)
    let hk = 1.0 / max(U.post_params.y, 60.0);
    let dy = rd.y * dist;
    let avg = select(
        exp(-U.cam_pos.y * hk) * (1.0 - exp(-dy * hk)) / (dy * hk),
        exp(-U.cam_pos.y * hk),
        abs(dy) < 1.0
    );
    let od = U.fog_col.w * dist * clamp(avg, 0.0, 3.0) + U.fog_col.w * 0.16 * dist;
    let fog_f = clamp(1.0 - exp(-od), 0.0, 1.0);
    let hd = normalize(vec3<f32>(rd.x, max(rd.y, 0.035), rd.z));
    let fc = sample_sky(hd) * 0.92 + U.sun_col.rgb * pow(max(dot(rd, normalize(U.sun_dir.xyz)), 0.0), 8.0) * 0.035;
    col = mix(col, fc, fog_f);

    return vec4<f32>(col, 1.0);
}

// ==================== PASS C: 5-MIP KARIS HDR BLOOM ====================
fn sample_bloom(uv: vec2<f32>, first: f32) -> vec3<f32> {
    var c = textureSampleLevel(t_a, s_lin, uv, 0.0).rgb;
    if (first > 0.5) {
        c = min(c, vec3<f32>(48.0));
        let l = max(c.r, max(c.g, c.b));
        let soft = smoothstep(0.75, 2.0, l);
        c *= soft;
    }
    return c;
}

@fragment
fn fs_bloom_down(in: PostOut) -> @location(0) vec4<f32> {
    let px = P.xy;
    let first = P.z;
    let a = sample_bloom(in.uv + vec2<f32>(-1.0,  1.0) * px, first);
    let b = sample_bloom(in.uv + vec2<f32>( 1.0,  1.0) * px, first);
    let c = sample_bloom(in.uv + vec2<f32>(-1.0, -1.0) * px, first);
    let d = sample_bloom(in.uv + vec2<f32>( 1.0, -1.0) * px, first);
    let e = sample_bloom(in.uv, first);
    let f = sample_bloom(in.uv + vec2<f32>(-2.0,  2.0) * px, first);
    let g = sample_bloom(in.uv + vec2<f32>( 2.0,  2.0) * px, first);
    let h = sample_bloom(in.uv + vec2<f32>(-2.0, -2.0) * px, first);
    let i = sample_bloom(in.uv + vec2<f32>( 2.0, -2.0) * px, first);
    let j = sample_bloom(in.uv + vec2<f32>( 0.0,  2.0) * px, first);
    let k = sample_bloom(in.uv + vec2<f32>( 0.0, -2.0) * px, first);
    let l = sample_bloom(in.uv + vec2<f32>(-2.0,  0.0) * px, first);
    let m = sample_bloom(in.uv + vec2<f32>( 2.0,  0.0) * px, first);

    let q0 = (a + b + c + d) * 0.25;
    let q1 = (f + j + l + e) * 0.25;
    let q2 = (j + g + e + m) * 0.25;
    let q3 = (l + e + h + k) * 0.25;
    let q4 = (e + m + k + i) * 0.25;
    let out_c = q0 * 0.5 + (q1 + q2 + q3 + q4) * 0.125;
    return vec4<f32>(out_c, 1.0);
}

@fragment
fn fs_bloom_up(in: PostOut) -> @location(0) vec4<f32> {
    let p = P.xy;
    var c = textureSampleLevel(t_a, s_lin, in.uv, 0.0).rgb * 4.0;
    c += (textureSampleLevel(t_a, s_lin, in.uv + vec2<f32>(p.x, 0.0), 0.0).rgb
        + textureSampleLevel(t_a, s_lin, in.uv - vec2<f32>(p.x, 0.0), 0.0).rgb
        + textureSampleLevel(t_a, s_lin, in.uv + vec2<f32>(0.0, p.y), 0.0).rgb
        + textureSampleLevel(t_a, s_lin, in.uv - vec2<f32>(0.0, p.y), 0.0).rgb) * 2.0;
    c += textureSampleLevel(t_a, s_lin, in.uv + p, 0.0).rgb
       + textureSampleLevel(t_a, s_lin, in.uv - p, 0.0).rgb
       + textureSampleLevel(t_a, s_lin, in.uv + vec2<f32>(p.x, -p.y), 0.0).rgb
       + textureSampleLevel(t_a, s_lin, in.uv + vec2<f32>(-p.x, p.y), 0.0).rgb;
    let base = textureSampleLevel(t_b, s_lin, in.uv, 0.0).rgb;
    return vec4<f32>(mix(base, c / 16.0, 0.62), 1.0);
}

// ==================== PASS D: ACES FILMIC FINISH + SUBPIXEL FXAA + CAS SHARPEN ====================
fn rrt(x: vec3<f32>) -> vec3<f32> {
    let a = x * (x + 0.0245786) - 0.000090537;
    let b = x * (0.983729 * x + 0.4329510) + 0.238081;
    return a / b;
}

fn aces_tonemap(hdr_in: vec3<f32>) -> vec3<f32> {
    var c = hdr_in * U.post_params.x;
    let pk = max(max(c.r, c.g), c.b) / 0.6;
    let st = 0.9;
    let hd = max(pk, st);
    c *= (st + 0.75 * log((hd - st) / 0.75 + 1.0)) / hd;
    let x = c / 0.6;
    let v = vec3<f32>(
        dot(vec3<f32>(0.59719, 0.35458, 0.04823), x),
        dot(vec3<f32>(0.07600, 0.90834, 0.01566), x),
        dot(vec3<f32>(0.02840, 0.13383, 0.83777), x)
    );
    let r = rrt(v);
    var d = clamp(vec3<f32>(
        dot(vec3<f32>( 1.60475, -0.53108, -0.07367), r),
        dot(vec3<f32>(-0.10208,  1.10813, -0.00605), r),
        dot(vec3<f32>(-0.00327, -0.07276,  1.07602), r)
    ), vec3<f32>(0.0), vec3<f32>(1.0));
    let L = vec3<f32>(0.213, 0.715, 0.072);
    d = clamp(mix(vec3<f32>(dot(d, L)), d, U.post_params.z), vec3<f32>(0.0), vec3<f32>(1.0));
    let con = U.post_params.w;
    let toe = pow(d * 2.0, vec3<f32>(con)) * 0.5;
    let sh = 1.0 - pow((1.0 - d) * 2.0, vec3<f32>(con)) * 0.5;
    d = mix(toe, sh, step(vec3<f32>(0.5), d));
    // Earth Online Coastal-Heat subtle shadow/highlight split tint
    let l = dot(d, L);
    d += vec3<f32>(-0.004, 0.001, 0.008) * smoothstep(0.0, 0.14, l) * (1.0 - smoothstep(0.14, 0.50, l));
    d += vec3<f32>( 0.011, 0.005, -0.009) * smoothstep(0.50, 0.90, l) * (1.0 - smoothstep(0.96, 1.0, l));
    return clamp(d, vec3<f32>(0.0), vec3<f32>(1.0));
}

fn luma(c: vec3<f32>) -> f32 {
    return dot(c, vec3<f32>(0.299, 0.587, 0.114));
}

fn sample_graded(uv: vec2<f32>) -> vec3<f32> {
    let base = textureSampleLevel(t_a, s_lin, uv, 0.0).rgb;
    let bl = textureSampleLevel(t_b, s_lin, uv, 0.0).rgb;
    return aces_tonemap(base + bl * U.bloom_flags.x);
}

@fragment
fn fs_finish(in: PostOut) -> @location(0) vec4<f32> {
    let px = 1.0 / U.res_flags.xy;
    var c = sample_graded(in.uv);

    // Subpixel FXAA + gentle CAS sharpen
    if (U.bloom_flags.y > 0.5) {
        let c_nw = sample_graded(in.uv + vec2<f32>(-px.x, -px.y));
        let c_ne = sample_graded(in.uv + vec2<f32>( px.x, -px.y));
        let c_sw = sample_graded(in.uv + vec2<f32>(-px.x,  px.y));
        let c_se = sample_graded(in.uv + vec2<f32>( px.x,  px.y));
        let lm = luma(c);
        let l_nw = luma(c_nw);
        let l_ne = luma(c_ne);
        let l_sw = luma(c_sw);
        let l_se = luma(c_se);
        let l_min = min(lm, min(min(l_nw, l_ne), min(l_sw, l_se)));
        let l_max = max(lm, max(max(l_nw, l_ne), max(l_sw, l_se)));
        let range = l_max - l_min;

        if (range > max(0.04, l_max * 0.10)) {
            var dir = vec2<f32>(
                -((l_nw + l_ne) - (l_sw + l_se)),
                 ((l_nw + l_sw) - (l_ne + l_se))
            );
            let dir_red = max((l_nw + l_ne + l_sw + l_se) * 0.03125, 0.0078125);
            let rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + dir_red);
            dir = clamp(dir * rcp, vec2<f32>(-6.0), vec2<f32>(6.0)) * px;

            let a = 0.5 * (sample_graded(in.uv + dir * (1.0 / 3.0 - 0.5)) + sample_graded(in.uv + dir * (2.0 / 3.0 - 0.5)));
            let b = a * 0.5 + 0.25 * (sample_graded(in.uv + dir * -0.5) + sample_graded(in.uv + dir * 0.5));
            let lb = luma(b);
            c = select(b, a, lb < l_min || lb > l_max);
        } else {
            // Subtle crisp detail sharpening on non-edge surfaces
            let avg = (c_nw + c_ne + c_sw + c_se) * 0.25;
            c = clamp(c + (c - avg) * 0.16, vec3<f32>(0.0), vec3<f32>(1.0));
        }
    }

    let cu = in.uv - 0.5;
    c *= 1.0 - smoothstep(0.16, 0.58, dot(cu, cu)) * 0.18;
    c += (ign(in.pos.xy) - 0.5) / 255.0;

    let lin = pow(clamp(c, vec3<f32>(0.0), vec3<f32>(1.0)), vec3<f32>(2.2));
    return vec4<f32>(lin, 1.0);
}
