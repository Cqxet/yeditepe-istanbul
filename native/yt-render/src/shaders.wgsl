// Yedi Tepe Native (Rust + wgpu) — AAA HDR World, 9-Style Parallax Interior Facade, Sky, Bosphorus Water & HQ Cars Shaders
// Lighting, interior mapping and weathering inspired by Earth Online (Apache-2.0, (c) 2026 Duola).

struct FrameUniforms {
    view_proj: mat4x4<f32>,
    inv_view_proj: mat4x4<f32>,
    view: mat4x4<f32>,
    proj: mat4x4<f32>,
    inv_proj: mat4x4<f32>,
    inv_view: mat4x4<f32>,
    sun_vp: mat4x4<f32>,
    cam_pos: vec4<f32>,        // xyz = camera world pos, w = time
    sun_dir: vec4<f32>,        // xyz = toward sun, w = night (0..1)
    sun_col: vec4<f32>,        // rgb = key radiance, w = shadow_strength
    sky_col: vec4<f32>,        // rgb = hemi sky, w = wet (0..1)
    ground_col: vec4<f32>,     // rgb = hemi ground, w = cloud_cover (0..1)
    fog_col: vec4<f32>,        // rgb = horizon/fog tint, w = fog_density
    tile_range: vec4<f32>,     // xy = min_xz, zw = span_xz
    post_params: vec4<f32>,    // x = exposure, y = fog_height, z = sat, w = contrast
    disc_col: vec4<f32>,       // rgb = sun disc radiance, w = disc_radius
    res_flags: vec4<f32>,      // xy = render res, z = ao_enable (0/1), w = ssr_enable (0/1)
    bloom_flags: vec4<f32>,    // x = bloom_strength, y = fxaa_enable, z = near, w = far
};

@group(0) @binding(0) var<uniform> U: FrameUniforms;
@group(0) @binding(1) var t_sky: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_shadow: texture_depth_2d;
@group(0) @binding(4) var s_shadow: sampler_comparison;
@group(0) @binding(5) var t_tile_mask: texture_2d<f32>;

const PI: f32 = 3.14159265;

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

fn hue3(h: f32) -> vec3<f32> {
    return clamp(abs(fract(h + vec3<f32>(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, vec3<f32>(0.0), vec3<f32>(1.0));
}

fn sky_uv(dir: vec3<f32>) -> vec2<f32> {
    let d = normalize(dir);
    let u = atan2(d.z, d.x) / (2.0 * PI) + 0.5;
    let v = 0.5 - asin(clamp(d.y, -1.0, 1.0)) / PI;
    return vec2<f32>(fract(u), clamp(v, 0.002, 0.998));
}

fn sample_sky(dir: vec3<f32>) -> vec3<f32> {
    return textureSampleLevel(t_sky, s_lin, sky_uv(dir), 0.0).rgb;
}

fn tile_loaded(xz: vec2<f32>) -> f32 {
    let uv = (xz - U.tile_range.xy) / U.tile_range.zw;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
        return 0.0;
    }
    return textureSampleLevel(t_tile_mask, s_lin, uv, 0.0).r;
}

// 12-tap IGN-rotated Poisson disk PCF soft sun shadow
const POISSON12: array<vec2<f32>, 12> = array<vec2<f32>, 12>(
    vec2<f32>(-0.326, -0.406), vec2<f32>(-0.840, -0.074), vec2<f32>(-0.696,  0.457),
    vec2<f32>(-0.203,  0.621), vec2<f32>( 0.962, -0.195), vec2<f32>( 0.473, -0.480),
    vec2<f32>( 0.519,  0.767), vec2<f32>( 0.185, -0.893), vec2<f32>( 0.507,  0.064),
    vec2<f32>( 0.896,  0.412), vec2<f32>(-0.322, -0.933), vec2<f32>(-0.792, -0.598)
);

fn sample_shadow(wpos: vec3<f32>, nrm: vec3<f32>, frag_xy: vec2<f32>) -> f32 {
    if (U.sun_col.w <= 0.01) {
        return 1.0;
    }
    let sc = U.sun_vp * vec4<f32>(wpos + nrm * 0.35, 1.0);
    let ndc = sc.xyz / sc.w;
    let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    let in_bounds = uv.x >= 0.01 && uv.x <= 0.99 && uv.y >= 0.01 && uv.y <= 0.99 && ndc.z >= 0.0 && ndc.z <= 1.0;
    let depth = clamp(ndc.z - 0.00048, 0.0, 1.0);
    let ang = ign(frag_xy) * 2.0 * PI;
    let ca = cos(ang);
    let sa = sin(ang);
    let rad = 1.65 / 2048.0;
    var s = 0.0;
    for (var i = 0u; i < 12u; i++) {
        let p = POISSON12[i];
        let o = vec2<f32>(p.x * ca - p.y * sa, p.x * sa + p.y * ca) * rad;
        s += textureSampleCompare(t_shadow, s_shadow, uv + o, depth);
    }
    let lit = s / 12.0;
    let edge = smoothstep(0.01, 0.09, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));
    let final_lit = select(1.0, mix(1.0, lit, edge), in_bounds);
    return mix(1.0, final_lit, U.sun_col.w);
}

fn cloud_shadow(wpos: vec3<f32>) -> f32 {
    let cover = U.ground_col.w;
    if (U.sun_dir.y <= 0.05 || cover <= 0.08) {
        return 1.0;
    }
    let h_alt = max(1300.0 - wpos.y, 100.0);
    let wind = vec2<f32>(9000.0, 4000.0) + vec2<f32>(U.cam_pos.w * 4.5, U.cam_pos.w * 2.1);
    let cp = wpos.xz + U.sun_dir.xz * (h_alt / max(U.sun_dir.y, 0.24)) + wind * 0.45;
    let cm = gn(cp * 0.00055) * 0.68 + gn(cp * 0.00145 + vec2<f32>(17.3, 9.1)) * 0.32;
    let cov = smoothstep(0.86 - cover * 0.62, 1.02 - cover * 0.36, cm);
    return 1.0 - cov * 0.38 * smoothstep(0.05, 0.22, U.sun_dir.y);
}

fn shade_pbr(wpos: vec3<f32>, nrm: vec3<f32>, albedo: vec3<f32>, rough: f32, metal: f32, emissive: vec3<f32>, sh: f32) -> vec3<f32> {
    let N = normalize(nrm);
    let V = normalize(U.cam_pos.xyz - wpos);
    let L = normalize(U.sun_dir.xyz);
    let H = normalize(V + L);

    let ndl = max(dot(N, L), 0.0);
    let ndv = max(dot(N, V), 0.001);
    let ndh = max(dot(N, H), 0.0);
    let vdh = max(dot(V, H), 0.0);

    let f0 = mix(vec3<f32>(0.04), albedo, metal);
    let fres = f0 + (1.0 - f0) * pow(1.0 - vdh, 5.0);
    let a = max(rough * rough, 0.018);
    let a2 = a * a;
    let denom = ndh * ndh * (a2 - 1.0) + 1.0;
    let D = a2 / max(PI * denom * denom, 1e-4);
    let spec = (D * fres) / max(4.0 * ndl * ndv + 0.07, 0.07);
    let kd = (1.0 - fres) * (1.0 - metal);

    let cs = cloud_shadow(wpos);
    let direct = (kd * albedo / PI + spec) * U.sun_col.rgb * ndl * sh * cs;

    // Hemisphere + warm Istanbul sunlit city multi-bounce fill
    let up_k = N.y * 0.5 + 0.5;
    let hemi = mix(U.ground_col.rgb, U.sky_col.rgb, up_k);
    let bounce = U.sun_col.rgb * vec3<f32>(0.042, 0.032, 0.022) * max(U.sun_dir.y, 0.05) * (1.0 - abs(N.y) * 0.45);
    let R = reflect(-V, N);
    let env_refl = sample_sky(vec3<f32>(R.x, max(R.y, 0.03), R.z));
    let fres_v = f0 + (max(vec3<f32>(1.0 - rough), f0) - f0) * pow(1.0 - ndv, 4.0);
    let indirect = kd * albedo * (hemi + bounce) + env_refl * fres_v * (1.0 - rough * 0.68) * 0.85;

    return direct + indirect + emissive;
}

// ==================== SHADOW PASS ====================
struct WorldIn {
    @location(0) pos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) color: vec3<f32>,
    @location(4) mat_id: u32,
    @location(5) extra: f32,
};

@vertex
fn vs_shadow_world(v: WorldIn) -> @builtin(position) vec4<f32> {
    return U.sun_vp * vec4<f32>(v.pos, 1.0);
}

struct FacadeIn {
    @location(0) pos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) fuv: vec2<f32>,
    @location(3) color: vec3<f32>,
    @location(4) af: vec4<f32>,
};

@vertex
fn vs_shadow_facade(v: FacadeIn) -> @builtin(position) vec4<f32> {
    return U.sun_vp * vec4<f32>(v.pos, 1.0);
}

// ==================== SKY DOME PASS ====================
struct SkyOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) ndc: vec2<f32>,
};

@vertex
fn vs_sky(@builtin(vertex_index) vi: u32) -> SkyOut {
    var p = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
    var o: SkyOut;
    o.pos = vec4<f32>(p[vi], 0.99999, 1.0);
    o.ndc = p[vi];
    return o;
}

@fragment
fn fs_sky(in: SkyOut) -> @location(0) vec4<f32> {
    let p_far = U.inv_view_proj * vec4<f32>(in.ndc, 1.0, 1.0);
    let dir = normalize(p_far.xyz / p_far.w - U.cam_pos.xyz);
    var col = sample_sky(dir);

    let sdir = normalize(U.sun_dir.xyz);
    let cos_s = dot(dir, sdir);
    let ang = acos(clamp(cos_s, -1.0, 1.0));
    let disc = 1.0 - smoothstep(U.disc_col.w * 0.85, U.disc_col.w * 1.45, ang);
    let corona = pow(max(cos_s, 0.0), 32.0) * 0.25 + pow(max(cos_s, 0.0), 4.0) * 0.05;
    col += (U.disc_col.rgb * disc + U.sun_col.rgb * corona * (1.0 - U.sun_dir.w)) * step(0.0, dir.y);

    // Volumetric-style 2-layer Istanbul sky clouds with sunlit silver/golden rim & shaded undersides
    let cover = U.ground_col.w;
    if (dir.y > 0.02 && cover > 0.05) {
        let t = 1850.0 / max(dir.y, 0.045);
        let wind = vec2<f32>(9000.0, 4000.0) + vec2<f32>(U.cam_pos.w * 7.0, U.cam_pos.w * 3.0);
        let cp = U.cam_pos.xz + dir.xz * t + wind;
        let n1 = gf(cp * 0.00026);
        let n2 = gf(cp * 0.00088 + vec2<f32>(5.2, 11.4));
        let d_raw = n1 * 0.68 + n2 * 0.32;
        let d = smoothstep(0.84 - cover * 0.56, 1.04 - cover * 0.32, d_raw);

        // Offset sample toward sun for self-shadowing (3D puffy volume feel!)
        let cp_sun = cp + sdir.xz * 260.0;
        let d_sun = gf(cp_sun * 0.00026) * 0.68 + gf(cp_sun * 0.00088 + vec2<f32>(5.2, 11.4)) * 0.32;
        let lit_top = clamp((d_raw - d_sun) * 3.2 + 0.55, 0.15, 1.0);
        let silver = pow(max(cos_s, 0.0), 10.0) * (1.0 - d * 0.65) * 0.85;

        let horizon_fade = smoothstep(0.02, 0.16, dir.y);
        let c_dark = U.sky_col.rgb * 0.52;
        let c_bright = U.sky_col.rgb * 0.72 + U.sun_col.rgb * (0.48 + silver);
        let c_col = mix(c_dark, c_bright, lit_top) * mix(1.0, 0.10, U.sun_dir.w);
        col = mix(col, c_col, d * horizon_fade * 0.88);
    }

    // Crisp pinpoint stars at night
    if (U.sun_dir.w > 0.4 && dir.y > 0.04) {
        let cell3 = floor(dir * 520.0);
        let sr = gh(cell3.xz + vec2<f32>(cell3.y * 37.3, cell3.y * 19.7));
        if (sr > 0.9982) {
            let fade_h = smoothstep(0.04, 0.22, dir.y);
            col += vec3<f32>(1.2, 1.28, 1.45) * (sr - 0.9982) * 420.0 * U.sun_dir.w * fade_h;
        }
    }

    return vec4<f32>(col, 1.0);
}

// ==================== STATIC WORLD PASS ====================
struct WorldOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) wpos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) color: vec3<f32>,
    @location(4) @interpolate(flat) mat_id: u32,
    @location(5) extra: f32,
};

@vertex
fn vs_world(v: WorldIn) -> WorldOut {
    var o: WorldOut;
    o.clip = U.view_proj * vec4<f32>(v.pos, 1.0);
    o.wpos = v.pos;
    o.normal = v.normal;
    o.uv = v.uv;
    o.color = v.color;
    o.mat_id = v.mat_id;
    o.extra = v.extra;
    return o;
}

struct TransitInstIn {
    @location(6) m0: vec4<f32>,
    @location(7) m1: vec4<f32>,
    @location(8) m2: vec4<f32>,
    @location(9) m3: vec4<f32>,
};

@vertex
fn vs_transit(v: WorldIn, inst: TransitInstIn) -> WorldOut {
    let model = mat4x4<f32>(inst.m0, inst.m1, inst.m2, inst.m3);
    let wp = (model * vec4<f32>(v.pos, 1.0)).xyz;
    let rot3 = mat3x3<f32>(inst.m0.xyz, inst.m1.xyz, inst.m2.xyz);
    let wn = normalize(rot3 * v.normal);
    var o: WorldOut;
    o.clip = U.view_proj * vec4<f32>(wp, 1.0);
    o.wpos = wp;
    o.normal = wn;
    o.uv = v.uv;
    o.color = v.color;
    o.mat_id = v.mat_id;
    o.extra = v.extra;
    return o;
}

@fragment
fn fs_world(in: WorldOut) -> @location(0) vec4<f32> {
    var col = in.color;
    var rough = 0.88;
    var metal = 0.02;
    var nrm = normalize(in.normal);
    var out_a = 1.0; // 1.0 = solid, <0.96 = wet road SSR mask, 0.0 = water
    let tp = in.wpos.xz;
    let dist = length(U.cam_pos.xyz - in.wpos);
    let wet = U.sky_col.w;

    if (in.mat_id == 0u) {
        let green = smoothstep(0.02, 0.11, col.g - max(col.r, col.b));
        let n1 = gf(tp * 0.05);
        let n2 = gf(tp * 0.55);
        let grass = mix(vec3<f32>(0.055, 0.088, 0.022), vec3<f32>(0.125, 0.138, 0.045), n1) * (0.75 + 0.45 * n2);
        col = mix(col * (0.72 + 0.45 * n1) * (0.88 + 0.24 * n2), grass, green);
        let slope = 1.0 - smoothstep(0.74, 0.91, nrm.y);
        if (slope > 0.01) {
            let rock = mix(vec3<f32>(0.22, 0.20, 0.17), vec3<f32>(0.35, 0.31, 0.26), gf(tp * 0.26 + vec2<f32>(in.wpos.y * 0.35))) * (0.78 + 0.4 * n2);
            col = mix(col, rock, slope * 0.82);
        }
        if (in.extra > 0.5) {
            let sb = vec2<f32>(tp.x / 0.8, tp.y / 0.4);
            let sf = abs(fract(sb) - 0.5);
            let jt = max(smoothstep(0.47, 0.495, sf.x), smoothstep(0.45, 0.49, sf.y));
            let pk = 1.0 - smoothstep(30.0, 110.0, dist);
            col = vec3<f32>(0.32, 0.30, 0.27) * (0.82 + 0.36 * n1) * (1.0 - 0.45 * jt * pk);
        }
        // Subtle terrain micro-relief normal bump
        let nk = 1.0 - smoothstep(20.0, 95.0, dist);
        if (nk > 0.01) {
            let h0 = gn(tp * 2.2);
            let hx = gn((tp + vec2<f32>(0.15, 0.0)) * 2.2);
            let hz = gn((tp + vec2<f32>(0.0, 0.15)) * 2.2);
            nrm = normalize(nrm + vec3<f32>((h0 - hx) * 0.45 * nk, 0.0, (h0 - hz) * 0.45 * nk));
        }
        rough = 0.95;
    } else if (in.mat_id == 1u) {
        // Asphalt with patches, cracks, micro-grain normal bump & wet puddle SSR mask
        let kd = 1.0 - smoothstep(55.0, 210.0, dist);
        let pc = floor(tp / vec2<f32>(7.0, 5.0));
        let ph = gh(pc);
        let big = gf(tp * 0.09);
        let mid = gf(tp * 0.55);
        col = col * vec3<f32>(0.155, 0.160, 0.170) * (0.78 + 0.38 * big) * (0.9 + 0.2 * mid);
        col *= mix(1.0, 0.72 + 0.45 * gh(pc + vec2<f32>(5.0, 2.0)), step(0.80, ph) * 0.65);
        let cq = tp * 0.35 + vec2<f32>(gn(tp * 0.8), gn(tp * 0.8 + vec2<f32>(11.0, 3.0))) * 1.5;
        let cr = abs(gn(cq) - 0.5);
        let crack = (1.0 - smoothstep(0.0, 0.018, cr)) * smoothstep(0.45, 0.72, gn(tp * 0.07 + vec2<f32>(3.0, 1.0)));
        col *= 1.0 - 0.45 * crack * kd;
        let puddle = wet * smoothstep(0.48, 0.62, gf(tp * 0.23 + vec2<f32>(40.0, 12.0)));
        col *= mix(1.0, 0.48, wet * 0.8) * mix(1.0, 0.72, puddle);
        rough = mix(mix(0.80, 0.22, wet * 0.8), 0.03, puddle);
        let nk = (1.0 - smoothstep(18.0, 75.0, dist)) * (1.0 - puddle);
        if (nk > 0.01) {
            let h0 = gn(tp * 6.5);
            let hx = gn((tp + vec2<f32>(0.08, 0.0)) * 6.5);
            let hz = gn((tp + vec2<f32>(0.0, 0.08)) * 6.5);
            nrm = normalize(nrm + vec3<f32>((h0 - hx) * 0.28 * nk, 0.0, (h0 - hz) * 0.28 * nk));
        }
        if (wet > 0.05) {
            out_a = 1.0 - clamp(puddle * 0.38 + wet * 0.08, 0.0, 0.44);
        }
    } else if (in.mat_id == 2u || in.mat_id == 3u) {
        let s = select(0.55, 0.28, in.mat_id == 2u);
        let g = tp / s;
        let f = abs(fract(g) - 0.5);
        let jt = max(smoothstep(0.44, 0.49, f.x), smoothstep(0.44, 0.49, f.y));
        let pk = 1.0 - smoothstep(25.0, 95.0, dist);
        let tone = select(0.55, 0.36, in.mat_id == 2u);
        col = col * tone * (0.78 + 0.38 * gf(tp * 0.18)) * (1.0 - 0.38 * jt * pk);
        rough = mix(0.86, 0.24, wet * 0.7);
    } else if (in.mat_id == 4u) {
        col *= 0.88;
        rough = 0.62;
    } else if (in.mat_id == 5u) {
        // Terracotta tiled roof with directional tile ridge normal bump
        let rl = dot(col, vec3<f32>(0.3, 0.6, 0.1));
        col = mix(vec3<f32>(rl), col, 0.56) * 0.84;
        let rib = sin(in.uv.x * 22.0);
        let row = fract(in.uv.y * 4.0);
        let pk = 1.0 - smoothstep(35.0, 145.0, dist);
        col *= (0.64 + 0.50 * gf(tp * 0.32 + vec2<f32>(in.wpos.y))) * mix(1.0, 0.86 + 0.20 * (rib * 0.5 + 0.5) * smoothstep(0.0, 0.18, row), pk);
        col = mix(col, vec3<f32>(0.15, 0.14, 0.12), smoothstep(0.58, 0.82, gf(tp * 0.85 + vec2<f32>(13.0, 7.0))) * 0.42);
        nrm = normalize(nrm + vec3<f32>(cos(in.uv.x * 22.0) * 0.18 * pk, 0.0, (0.5 - row) * 0.16 * pk));
        rough = 0.82;
    } else if (in.mat_id == 6u) {
        col *= 0.65 + 0.5 * gf(tp * 0.28 + vec2<f32>(in.wpos.y));
        rough = 0.90;
    } else if (in.mat_id == 7u || in.mat_id == 8u) {
        let mp = select(vec2<f32>(in.wpos.x + in.wpos.z, in.wpos.y), tp, abs(nrm.y) > 0.7);
        let pk = 1.0 - smoothstep(45.0, 180.0, dist);
        let bq = vec2<f32>(mp.x / 0.9 + 0.5 * floor(mp.y / 0.45), mp.y / 0.45);
        let be = abs(fract(bq) - 0.5);
        let jt = max(smoothstep(0.45, 0.495, be.x), smoothstep(0.43, 0.495, be.y)) * pk;
        col *= (0.78 + 0.36 * gf(mp * 0.14)) * (0.90 + 0.20 * gf(mp * 1.4)) * (1.0 - 0.28 * jt);
        rough = 0.82;
    }
    var emis = vec3<f32>(0.0);
    if (in.mat_id == 10u) {
        col *= 0.80 + 0.38 * gf(in.wpos.xz * 0.4 + vec2<f32>(in.wpos.y));
        rough = 0.92;
    } else if (in.mat_id == 11u) {
        // Metallic bridge steel, mosque lead domes, balcony railings
        rough = 0.32;
        metal = 0.62;
    } else if (in.mat_id == 12u) {
        // Painted ferry hull / tram / Marmaray bodywork
        rough = 0.28;
        metal = 0.14;
    } else if (in.mat_id == 13u) {
        // Transit glazing, cabin windows & headlights (warm glow at dusk/night)
        rough = 0.06;
        metal = 0.62;
        let night_k = smoothstep(0.05, 0.85, U.sun_dir.w);
        if (in.extra > 0.5) {
            emis = vec3<f32>(1.0, 0.78, 0.42) * (0.12 + night_k * 2.2);
        } else {
            let luma = dot(col, vec3<f32>(0.299, 0.587, 0.114));
            if (luma > 0.25) {
                emis = col * (0.45 + night_k * 2.8);
            }
        }
    }

    let sh = sample_shadow(in.wpos, nrm, in.clip.xy);
    let lit = shade_pbr(in.wpos, nrm, col, rough, metal, emis, sh);
    return vec4<f32>(lit, out_a);
}

// ==================== 9-STYLE ISTANBUL PARALLAX INTERIOR FACADE PASS ====================
struct FacadeOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) wpos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) fuv: vec2<f32>,
    @location(3) color: vec3<f32>,
    @location(4) @interpolate(flat) af: vec4<f32>,
};

@vertex
fn vs_facade(v: FacadeIn) -> FacadeOut {
    var o: FacadeOut;
    o.clip = U.view_proj * vec4<f32>(v.pos, 1.0);
    o.wpos = v.pos;
    o.normal = v.normal;
    o.fuv = v.fuv;
    o.color = v.color;
    o.af = v.af;
    return o;
}

fn box2(p: vec2<f32>, lo: vec2<f32>, hi: vec2<f32>, fw: vec2<f32>) -> f32 {
    let a = smoothstep(lo - fw, lo + fw, p) * (1.0 - smoothstep(hi - fw, hi + fw, p));
    return a.x * a.y;
}

fn strip_aa(coord: f32, freq: f32, thresh: f32, avg: f32) -> f32 {
    let fw = fwidth(coord * freq);
    let fade = 1.0 - smoothstep(0.25, 0.75, fw);
    let f = fract(coord * freq);
    let edge = clamp(fw * 0.7, 0.01, 0.25);
    let v = smoothstep(thresh - edge, thresh + edge, f) * (1.0 - smoothstep(1.0 - edge, 1.0, f));
    return mix(avg, v, fade);
}

// True 3D Parallax Interior Mapping behind windows (Earth Online rooms.wgsl concept)
fn sample_room(p: vec2<f32>, d: vec3<f32>, sz: vec2<f32>, depth: f32, id: vec2<f32>, is_shop: bool) -> vec4<f32> {
    let inv = 1.0 / (abs(d) + vec3<f32>(1e-4));
    let tx = select(p.x, sz.x - p.x, d.x > 0.0) * inv.x;
    let ty = select(p.y, sz.y - p.y, d.y > 0.0) * inv.y;
    let tz = depth * inv.z;
    let t = min(min(tx, ty), tz);
    let h = vec3<f32>(p, 0.0) + d * t;
    let zz = clamp(-h.z / depth, 0.0, 1.0);

    let r1 = gh(id + vec2<f32>(1.7, 3.1));
    let r2 = gh(id + vec2<f32>(4.3, 9.2));
    let r3 = gh(id + vec2<f32>(8.9, 2.4));
    var wall = mix(vec3<f32>(0.58, 0.52, 0.44), vec3<f32>(0.50, 0.54, 0.58), r1);
    wall = mix(wall, hue3(r2) * 0.30 + 0.26, step(0.70, r3) * 0.50);

    var col = wall;
    var lamp = 0.0;
    if (t == tz) {
        // Back wall: door, framed painting, sofa or shop shelves
        let q = clamp(h.xy / sz, vec2<f32>(0.0), vec2<f32>(1.0));
        if (!is_shop) {
            let door = box2(q, vec2<f32>(0.66, 0.0), vec2<f32>(0.86, 0.74), vec2<f32>(0.02)) * step(0.5, r1);
            col = mix(col, vec3<f32>(0.24, 0.16, 0.10), door);
            let art = box2(q, vec2<f32>(0.16 + 0.1 * r2, 0.46), vec2<f32>(0.42 + 0.12 * r2, 0.74), vec2<f32>(0.02));
            col = mix(col, hue3(r3) * 0.42 + 0.12, art);
            let sofa = box2(q, vec2<f32>(0.08, 0.0), vec2<f32>(0.56, 0.28), vec2<f32>(0.02));
            col = mix(col, hue3(r2 + 0.3) * 0.26 + 0.10, sofa);
        } else {
            let row = fract(q.y * 5.0);
            let shelf = step(0.16, row) * step(row, 0.68) * step(0.10, q.y) * step(q.y, 0.88);
            col = mix(vec3<f32>(0.26, 0.24, 0.22), hue3(gh(floor(q * vec2<f32>(8.0, 5.0)) + id)) * 0.32 + 0.25, shelf * 0.55);
        }
    } else if (t == ty) {
        if (d.y > 0.0) {
            col = vec3<f32>(0.68, 0.66, 0.62);
            let c = vec2<f32>(h.x / sz.x - 0.5, zz - 0.45);
            lamp = 1.0 - smoothstep(0.08, 0.14, length(c * vec2<f32>(1.0, 1.3)));
        } else {
            col = select(vec3<f32>(0.26, 0.18, 0.11), vec3<f32>(0.38, 0.36, 0.33), is_shop);
        }
    } else {
        col = wall * 0.82;
    }

    let ao = (1.0 - 0.48 * zz) * mix(0.72, 1.0, smoothstep(0.0, 0.25, h.y / max(sz.y, 0.1)));
    return vec4<f32>(col * ao, lamp);
}

@fragment
fn fs_facade(in: FacadeOut) -> @location(0) vec4<f32> {
    var g_nw = normalize(in.normal);
    var g_t = normalize(vec3<f32>(g_nw.z, 0.0, -g_nw.x));
    let g_b = vec3<f32>(0.0, 1.0, 0.0);
    let vw_vec = U.cam_pos.xyz - in.wpos;
    let cd = length(vw_vec);
    let vw = vw_vec / max(cd, 1e-4);

    // Align tangent direction with fuv.x
    let sgn_d = dot(dpdx(in.fuv), vec2<f32>(1.0, 0.0)) * dot(dpdx(in.wpos), g_t)
              + dot(dpdy(in.fuv), vec2<f32>(1.0, 0.0)) * dot(dpdy(in.wpos), g_t);
    let sgn = select(1.0, -1.0, sgn_d < 0.0);
    g_t *= sgn;
    let vt = vec3<f32>(dot(vw, g_t), dot(vw, g_b), max(dot(vw, g_nw), 0.04));

    let seed = in.af.x;
    let style = floor(in.af.y + 0.5);
    let bw = in.af.z;
    let nfl = in.af.w;
    let cell = floor(in.fuv);
    let fr = fract(in.fuv);
    let gr = 1.0 - step(0.5, cell.y);
    let fh = mix(3.1, 3.5, gr);
    let found = step(in.fuv.y, 0.0);

    let raw_fw = fwidth(in.fuv);
    let max_fw = max(raw_fw.x, raw_fw.y);
    let cell_aa = 1.0 - smoothstep(0.16, 0.50, max_fw);
    let det_aa = 1.0 - smoothstep(0.04, 0.18, max_fw);
    let fw = clamp(raw_fw * 0.85, vec2<f32>(0.003), vec2<f32>(0.32));
    let near_k = (1.0 - smoothstep(45.0, 120.0, cd)) * det_aa;

    let wm = vec2<f32>(in.fuv.x * bw, in.wpos.y);
    let bh = gh(vec2<f32>(seed * 91.7, 3.1));
    let bh2 = gh(vec2<f32>(seed * 37.3, 8.2));
    let bh3 = gh(vec2<f32>(seed * 53.9, 1.4));

    var wall_c = in.color;
    var rough = 0.84;
    var metal = 0.0;
    var emis = vec3<f32>(0.0);
    var n_pert = vec2<f32>(0.0);

    // Weathering, rain streaks & plaster/stone micro-normal relief
    let mott = gf(wm * 0.22 + vec2<f32>(seed * 70.0));
    let fine = mix(0.5, gf(wm * 2.1), det_aa);
    let age_k = select(select(1.0, 1.35, style > 7.5), 0.35, style > 6.5 && style < 7.5);
    wall_c *= mix(1.0, 0.82 + 0.32 * mott, age_k);
    wall_c *= mix(1.0, 0.93 + 0.14 * fine, age_k);
    let streak = gn(vec2<f32>(wm.x * 2.6 + seed * 31.0, floor(in.fuv.y) * 0.3)) * gn(vec2<f32>(wm.x * 8.5, wm.y * 0.35));
    wall_c *= 1.0 - 0.34 * (1.0 - fr.y) * smoothstep(0.35, 0.75, streak) * (1.0 - gr) * det_aa * age_k;
    let splash = smoothstep(1.3, 0.0, in.fuv.y * 3.1) * (0.35 + 0.65 * gf(vec2<f32>(wm.x * 1.1, 2.0)));
    wall_c = mix(wall_c, wall_c * vec3<f32>(0.50, 0.47, 0.43), splash * 0.68 * age_k);

    if (near_k > 0.01) {
        let b0 = gn(wm * 3.2);
        let bx = gn((wm + vec2<f32>(0.08, 0.0)) * 3.2);
        let by = gn((wm + vec2<f32>(0.0, 0.08)) * 3.2);
        n_pert = vec2<f32>(b0 - bx, b0 - by) * 0.55 * near_k;
    }

    // Style-specific details
    if (style < 0.5 || (style > 2.5 && style < 3.5)) {
        let ledge = smoothstep(0.945 - fw.y, 0.955 + fw.y, fr.y) * (1.0 - found) * cell_aa;
        wall_c *= 1.0 + 0.16 * ledge;
        wall_c *= 1.0 - 0.30 * smoothstep(0.89, 0.945, fr.y) * (1.0 - ledge) * cell_aa;
        n_pert.y += ledge * 0.4;
        if (style > 2.5 && near_k > 0.05) {
            let bk = vec2<f32>(wm.x / 0.9 + 0.5 * floor(wm.y / 0.45), wm.y / 0.45);
            let bf = abs(fract(bk) - 0.5);
            let jt = smoothstep(0.45, 0.49, max(bf.x, bf.y));
            wall_c *= mix(1.0, (0.86 + 0.26 * gh(floor(bk))) * (1.0 - 0.42 * jt), near_k);
        }
    } else if (style > 3.5 && style < 4.5) {
        wall_c *= 0.90 + 0.10 * strip_aa(wm.x, 4.0, 0.08, 0.92);
        rough = 0.58;
    } else if (style > 4.5 && style < 5.5) {
        if (gr > 0.5 || found > 0.5) {
            wall_c = mix(vec3<f32>(0.48, 0.45, 0.40), wall_c * 0.65, 0.35) * (0.88 + 0.22 * mott);
        } else {
            wall_c *= 0.87 + 0.15 * strip_aa(wm.y, 4.5, 0.14, 0.86);
            let trim_v = (1.0 - smoothstep(0.04, 0.06 + fw.x, min(fr.x, 1.0 - fr.x))) * cell_aa;
            let trim_c = mix(vec3<f32>(0.72, 0.66, 0.56), vec3<f32>(0.12, 0.07, 0.04), step(0.55, bh2));
            wall_c = mix(wall_c, trim_c, trim_v * 0.65);
        }
        rough = 0.78;
    } else if (style > 5.5 && style < 6.5) {
        let band = (1.0 - smoothstep(0.22, 0.26 + fw.y, fr.y)) * (1.0 - gr) * (1.0 - found) * cell_aa;
        wall_c = mix(wall_c, mix(wall_c * 0.78, vec3<f32>(0.45, 0.43, 0.40), 0.35), band * 0.75);
    } else if (style > 6.5 && style < 7.5) {
        let acc_col = select(0.0, 1.0, ((cell.x + floor(seed * 3.0)) % 3.0) < 0.5);
        let accent = select(select(vec3<f32>(0.18, 0.21, 0.24), vec3<f32>(0.32, 0.17, 0.08), bh2 < 0.78), vec3<f32>(0.08, 0.09, 0.11), bh2 < 0.45);
        wall_c = mix(wall_c, accent, acc_col * (1.0 - gr) * 0.82);
        if (gr > 0.5) {
            wall_c = mix(wall_c, vec3<f32>(0.08, 0.09, 0.10), 0.75);
        }
        rough = 0.66;
    } else if (style > 7.5 && cell.y >= 1.5 && bh2 > 0.45) {
        wall_c = mix(wall_c, vec3<f32>(0.42, 0.16, 0.10) * (0.85 + 0.3 * mott), 0.75);
        rough = 0.92;
    }

    // Window openings
    var lo = vec2<f32>(2.0);
    var hi = vec2<f32>(-1.0);
    var shop = false;
    var curtainwall = false;
    let cid = gh(vec2<f32>(cell.x, seed * 61.0));
    let cw_var = select(select(2.0, 1.0, bh < 0.70), 0.0, bh < 0.36);
    let mech_floor = (style > 1.5 && style < 2.5) && cell.y > 4.5 && (cell.y % 10.0) > 8.5;

    if (found < 0.5) {
        if (style < 0.5) {
            if (gr > 0.5) {
                if (bh3 < 0.56) { shop = true; lo = vec2<f32>(0.05, 0.06); hi = vec2<f32>(0.95, 0.70); }
                else { lo = vec2<f32>(0.27, 0.24); hi = vec2<f32>(0.73, 0.76); }
            } else {
                let ww = 0.18 + 0.06 * bh2;
                lo = vec2<f32>(0.5 - ww, 0.16); hi = vec2<f32>(0.5 + ww, 0.80);
            }
        } else if (style < 1.5) {
            let ph = abs((cell.x + floor(seed * 4.0)) % 4.0);
            if (gr > 0.5) {
                if (bh3 < 0.48) { shop = true; lo = vec2<f32>(0.04, 0.05); hi = vec2<f32>(0.96, 0.72); }
                else { lo = vec2<f32>(0.20, 0.30); hi = vec2<f32>(0.80, 0.74); }
            } else if (ph > 0.5 && ph < 1.5) {
                lo = vec2<f32>(0.10, 0.03); hi = vec2<f32>(0.90, 0.76);
            } else {
                lo = vec2<f32>(0.17, 0.30); hi = vec2<f32>(0.83, 0.76);
            }
        } else if (style < 2.5) {
            curtainwall = true;
            if (gr > 0.5) { shop = true; lo = vec2<f32>(0.04, 0.02); hi = vec2<f32>(0.96, 0.92); }
            else if (mech_floor) { lo = vec2<f32>(0.08, 0.16); hi = vec2<f32>(0.92, 0.84); }
            else if (cw_var < 0.5) { lo = vec2<f32>(0.02, 0.26); hi = vec2<f32>(0.98, 0.90); }
            else if (cw_var < 1.5) { lo = vec2<f32>(0.13, 0.08); hi = vec2<f32>(0.87, 0.94); }
            else { lo = vec2<f32>(0.05, 0.16); hi = vec2<f32>(0.95, 0.94); }
        } else if (style < 3.5) {
            lo = vec2<f32>(0.33, 0.14); hi = vec2<f32>(0.67, 0.80);
        } else if (style < 4.5) {
            if (gr < 0.5 && (abs(cell.y) % 2.0) > 0.5) { lo = vec2<f32>(0.06, 0.52); hi = vec2<f32>(0.94, 0.80); }
        } else if (style < 5.5) {
            if (gr > 0.5) { lo = vec2<f32>(0.26, 0.24); hi = vec2<f32>(0.74, 0.76); }
            else { lo = vec2<f32>(0.24, 0.14); hi = vec2<f32>(0.76, 0.84); }
        } else if (style < 6.5) {
            if (gr > 0.5 && bh3 < 0.52) { shop = true; lo = vec2<f32>(0.04, 0.05); hi = vec2<f32>(0.96, 0.72); }
            else { lo = vec2<f32>(0.06, 0.32); hi = vec2<f32>(0.94, 0.76); }
        } else if (style < 7.5) {
            if (gr > 0.5 && bh3 < 0.60) { shop = true; lo = vec2<f32>(0.04, 0.04); hi = vec2<f32>(0.96, 0.82); }
            else { lo = vec2<f32>(0.12, 0.10); hi = vec2<f32>(0.88, 0.82); }
        } else if (cid > 0.18) {
            let sx = (cid - 0.5) * 0.10;
            lo = vec2<f32>(0.26 + sx, 0.32); hi = vec2<f32>(0.74 + sx, 0.72);
        }
    }

    let cm = vec2<f32>(bw, fh);
    let has_open = select(0.0, 1.0, hi.x > lo.x);
    let open_frac = has_open * clamp((hi.x - lo.x) * (hi.y - lo.y), 0.0, 1.0);
    let in_w = select(0.0, mix(open_frac, box2(fr, lo, hi, fw), cell_aa), has_open > 0.5);

    var out_c = wall_c;

    // Stone window trim, sill & drop shadow on historical & classic buildings
    if (has_open > 0.5 && !curtainwall && !shop && cell_aa > 0.05) {
        let m = vec2<f32>(0.10) / cm;
        let trim = box2(fr, lo - m, hi + m, fw) * (1.0 - in_w) * cell_aa;
        let tc = select(mix(wall_c, vec3<f32>(0.64, 0.63, 0.60), 0.42), mix(wall_c * 1.20, vec3<f32>(0.62, 0.59, 0.53), 0.50), style < 0.5);
        out_c = mix(out_c, tc * (0.85 + 0.2 * fine), trim * select(0.45, 0.88, style < 0.5));
        let sill = box2(fr, vec2<f32>(lo.x - 0.14 / bw, lo.y - 0.12 / fh), vec2<f32>(hi.x + 0.14 / bw, lo.y), fw) * cell_aa;
        out_c = mix(out_c, vec3<f32>(0.54, 0.52, 0.48), sill * 0.85);
        let shd = box2(fr, vec2<f32>(lo.x - 0.04, lo.y - 0.30 / fh), vec2<f32>(hi.x + 0.04, lo.y - 0.12 / fh), fw * 2.5) * cell_aa;
        out_c *= 1.0 - 0.28 * shd;
    }

    // Shop fascia sign & striped awning
    if (shop && !curtainwall && cell_aa > 0.05) {
        let band = box2(fr, vec2<f32>(0.02, 0.73), vec2<f32>(0.98, 0.93), fw) * cell_aa;
        let sid = vec2<f32>(floor(cell.x * 0.5 + seed * 7.0), seed * 44.0);
        let sh_r = gh(sid);
        let sc = select(
            select(
                select(vec3<f32>(0.58, 0.38, 0.10), vec3<f32>(0.09, 0.24, 0.16), sh_r < 0.68),
                vec3<f32>(0.09, 0.17, 0.30),
                sh_r < 0.50
            ),
            select(vec3<f32>(0.42, 0.09, 0.08), vec3<f32>(0.07, 0.08, 0.10), sh_r < 0.22),
            sh_r < 0.36
        );
        // Anti-aliased Turkish shop lettering blocks
        let tq = vec2<f32>(fract(in.fuv.x * 0.5) * 2.0 * bw, (fr.y - 0.73) / 0.20);
        let lx = tq.x * 4.2;
        let gl = gh(vec2<f32>(floor(lx), sid.x * 3.0));
        let lf = vec2<f32>(fract(lx), tq.y);
        let text_aa = (1.0 - smoothstep(0.18, 0.55, fwidth(lx))) * (1.0 - smoothstep(65.0, 160.0, cd));
        let ink = step(0.22, lf.x) * step(lf.x, 0.78) * step(0.28, lf.y) * step(lf.y, 0.72) * step(0.7, lx) * step(lx, 3.0 + 4.5 * sh_r) * step(0.14, gl);
        let ic = vec3<f32>(0.94, 0.91, 0.84);
        out_c = mix(out_c, mix(sc, ic, ink * text_aa), band);
        emis += band * mix(sc * 0.35, ic * 2.6, ink * text_aa) * step(0.28, gh(sid + vec2<f32>(9.0, 2.0))) * U.sun_dir.w;

        let aw = box2(fr, vec2<f32>(0.02, 0.665), vec2<f32>(0.98, 0.74), fw) * step(0.58, gh(sid + vec2<f32>(11.0, 3.0))) * cell_aa;
        let aw_s = strip_aa(in.fuv.x, 5.0, 0.5, 0.5);
        out_c = mix(out_c, mix(sc * 1.15, vec3<f32>(0.78, 0.75, 0.70), aw_s), aw);
    }

    // Parallax 3D room interior + window recess + reflective glass + warm night bloom lighting
    if (in_w > 0.005) {
        let wid = cell + vec2<f32>(seed * 97.0, seed * 53.0);
        let wr = gh(wid);
        let dep = select(0.20, 0.08, curtainwall);
        let pm = fr * cm;
        let a_m = lo * cm;
        let b_m = hi * cm;
        let pk = (1.0 - smoothstep(65.0, 145.0, cd)) * cell_aa;
        let ipu = mix(pm, pm - (vt.xy / vt.z) * dep, pk);
        let is_reveal = cell_aa > 0.18 && (ipu.x < a_m.x || ipu.y < a_m.y || ipu.x > b_m.x || ipu.y > b_m.y);

        let lit_prob = select(select(0.45, 0.68, shop), 0.34, curtainwall);
        let is_lit = step(1.0 - lit_prob, wr) * U.sun_dir.w;
        let warm = mix(vec3<f32>(1.0, 0.74, 0.40), vec3<f32>(0.95, 0.92, 0.86), step(0.75, gh(wid + vec2<f32>(4.0, 1.0))));

        var win_col: vec3<f32>;
        var win_em = vec3<f32>(0.0);
        var g_rough = 0.78;
        var g_metal = 0.0;

        if (is_reveal) {
            // Recessed window jamb / lintel shadow
            win_col = wall_c * 0.52;
        } else {
            let wp = clamp((ipu - a_m) / max(b_m - a_m, vec2<f32>(0.01)), vec2<f32>(0.0), vec2<f32>(1.0));
            let frame_m = max(
                step(wp.x, 0.05) + step(0.95, wp.x),
                step(wp.y, 0.04) + step(0.96, wp.y)
            ) * det_aa;
            let mullion = (1.0 - smoothstep(0.018, 0.042, abs(wp.x - 0.5))) * select(0.85, 0.30, curtainwall) * det_aa;
            let is_frame = clamp(frame_m + mullion, 0.0, 1.0);

            // 3D parallax interior room behind glass
            let sz = max(b_m - a_m, vec2<f32>(0.6));
            let room_d = select(3.2, 4.5, shop);
            var interior = vec3<f32>(0.08, 0.09, 0.10);
            var room_lamp = 0.0;
            if (cd < 160.0 && cell_aa > 0.1) {
                let rm = sample_room(wp * sz, vec3<f32>(-vt.x, -vt.y, -vt.z), sz, room_d, wid, shop);
                interior = rm.rgb;
                room_lamp = rm.a;
            }
            let day_int = interior * mix(0.18, 0.55, select(0.0, 1.0, shop)) * (1.0 - U.sun_dir.w * 0.7);
            let glass_tint = select(
                vec3<f32>(0.04, 0.06, 0.08),
                select(
                    select(vec3<f32>(0.10, 0.08, 0.06), vec3<f32>(0.08, 0.13, 0.17), cw_var < 1.5),
                    vec3<f32>(0.06, 0.11, 0.16),
                    cw_var < 0.5
                ),
                curtainwall
            );
            let spec_aa = clamp(max_fw * 1.4, 0.0, 0.75);
            g_rough = mix(select(0.10, 0.06, curtainwall), 0.62, spec_aa);
            g_metal = mix(select(0.32, 0.68, curtainwall), 0.10, spec_aa);

            let glass_base = mix(mix(glass_tint, day_int, 0.55 * (1.0 - select(0.0, 0.65, curtainwall))), vec3<f32>(0.20, 0.20, 0.21), is_frame);
            win_col = glass_base;
            g_rough = mix(g_rough, 0.65, is_frame);
            g_metal = mix(g_metal, 0.1, is_frame);

            // Warm interior lighting & bloom at night (with ceiling lamp hotspot!)
            let em_str = (0.75 + 1.15 * gh(wid + vec2<f32>(8.0, 2.0))) * is_lit * select(1.0, 0.25, mech_floor) * (1.0 - is_frame);
            win_em = (interior * warm * 1.6 + warm * room_lamp * 3.8) * em_str;
        }

        out_c = mix(out_c, win_col, in_w);
        rough = mix(rough, g_rough, in_w);
        metal = mix(metal, g_metal, in_w);
        emis += win_em * in_w;
    }

    let top_k = smoothstep(0.8, 0.0, nfl - in.fuv.y);
    out_c *= 1.0 - 0.20 * top_k;

    let final_n = normalize(g_nw + g_t * n_pert.x * (1.0 - in_w) + g_b * n_pert.y * (1.0 - in_w));
    let sh = sample_shadow(in.wpos, g_nw, in.clip.xy);
    let lit = shade_pbr(in.wpos, final_n, out_c, rough, metal, emis, sh);
    return vec4<f32>(lit, 1.0);
}

// ==================== FAR TERRAIN & FAR CITY BLOCKS ====================
@fragment
fn fs_far_terrain(in: WorldOut) -> @location(0) vec4<f32> {
    if (tile_loaded(in.wpos.xz) > 0.5) {
        discard;
    }
    let nrm = normalize(in.normal);
    let lit = shade_pbr(in.wpos, nrm, in.color, 0.96, 0.0, vec3<f32>(0.0), 1.0);
    return vec4<f32>(lit, 1.0);
}

struct FarBoxVert {
    @location(0) pos: vec3<f32>,
    @location(1) normal: vec3<f32>,
};

struct FarBoxInst {
    @location(2) pos_rot: vec4<f32>,
    @location(3) scale_seed: vec4<f32>,
    @location(4) wall_col: vec4<f32>,
    @location(5) roof_col: vec4<f32>,
};

struct FarBlockOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) wpos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) color: vec3<f32>,
    @location(3) @interpolate(flat) seed: f32,
};

@vertex
fn vs_far_block(v: FarBoxVert, inst: FarBoxInst) -> FarBlockOut {
    var o: FarBlockOut;
    if (tile_loaded(inst.pos_rot.xz) > 0.5) {
        o.clip = vec4<f32>(0.0, 0.0, -2.0, 1.0);
        o.wpos = vec3<f32>(0.0);
        o.normal = vec3<f32>(0.0, 1.0, 0.0);
        o.color = vec3<f32>(0.0);
        o.seed = 0.0;
        return o;
    }
    let s = sin(inst.pos_rot.w);
    let c = cos(inst.pos_rot.w);
    let p = v.pos * inst.scale_seed.xyz;
    let rp = vec3<f32>(p.x * c - p.z * s, p.y, p.x * s + p.z * c) + inst.pos_rot.xyz;
    let rn = vec3<f32>(v.normal.x * c - v.normal.z * s, v.normal.y, v.normal.x * s + v.normal.z * c);
    o.clip = U.view_proj * vec4<f32>(rp, 1.0);
    o.wpos = rp;
    o.normal = rn;
    o.color = select(inst.wall_col.rgb, inst.roof_col.rgb, v.normal.y > 0.5);
    o.seed = inst.scale_seed.w;
    return o;
}

@fragment
fn fs_far_block(in: FarBlockOut) -> @location(0) vec4<f32> {
    var col = in.color;
    var emis = vec3<f32>(0.0);
    let nrm = normalize(in.normal);
    if (nrm.y < 0.5) {
        let g = vec2<f32>((in.wpos.x + in.wpos.z) / 3.4, in.wpos.y / 3.1);
        let c = floor(g);
        let f = fract(g);
        let gfw = fwidth(g);
        let gaa = 1.0 - smoothstep(0.18, 0.55, max(gfw.x, gfw.y));
        let df = 1.0 - smoothstep(900.0, 2600.0, length(in.wpos.xz - U.cam_pos.xz));
        let fade = df * gaa;
        let e = clamp(gfw * 0.75, vec2<f32>(0.02), vec2<f32>(0.25));
        let wx = smoothstep(0.22 - e.x, 0.22 + e.x, f.x) * (1.0 - smoothstep(0.72 - e.x, 0.72 + e.x, f.x));
        let wy = smoothstep(0.25 - e.y, 0.25 + e.y, f.y) * (1.0 - smoothstep(0.78 - e.y, 0.78 + e.y, f.y));
        let w = wx * wy;
        col *= 1.0 - 0.40 * w * fade - 0.14 * (1.0 - fade);
        let rnd = gh(c + vec2<f32>(in.seed * 91.0, in.seed * 43.0));
        let win_lit = step(0.66, rnd) * mix(0.28, w, df);
        emis = vec3<f32>(1.0, 0.70, 0.38) * win_lit * U.sun_dir.w * 0.85;
    }
    let lit = shade_pbr(in.wpos, nrm, col, 0.90, 0.02, emis, 1.0);
    return vec4<f32>(lit, 1.0);
}

// ==================== BOSPHORUS WATER PASS (alpha = 0.0 -> triggers SSR in post.wgsl!) ====================
struct WaterOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) wpos: vec3<f32>,
};

@vertex
fn vs_water(@builtin(vertex_index) vi: u32) -> WaterOut {
    var quad = array<vec2<f32>, 6>(
        vec2<f32>(-1.0, -1.0), vec2<f32>( 1.0, -1.0), vec2<f32>( 1.0,  1.0),
        vec2<f32>(-1.0, -1.0), vec2<f32>( 1.0,  1.0), vec2<f32>(-1.0,  1.0)
    );
    let r = 16000.0;
    let wp = vec3<f32>(U.cam_pos.x + quad[vi].x * r, 0.0, U.cam_pos.z + quad[vi].y * r);
    var o: WaterOut;
    o.clip = U.view_proj * vec4<f32>(wp, 1.0);
    o.wpos = wp;
    return o;
}

@fragment
fn fs_water(in: WaterOut) -> @location(0) vec4<f32> {
    let t = U.cam_pos.w;
    let p = in.wpos.xz;
    let dist = length(U.cam_pos.xyz - in.wpos);
    let fade = (1.0 - smoothstep(180.0, 2200.0, dist)) * (1.0 - smoothstep(0.0, 5000.0, dist) * 0.65);

    let eps = 0.45;
    let d1 = vec2<f32>(t * 0.55, t * 0.28);
    let d2 = vec2<f32>(-t * 0.38, t * 0.62);
    let h0 = gf(p * 0.085 + d1) * 0.60 + gf(p * 0.24 + d2 + vec2<f32>(19.3, 7.1)) * 0.40;
    let hx = gf((p + vec2<f32>(eps, 0.0)) * 0.085 + d1) * 0.60 + gf((p + vec2<f32>(eps, 0.0)) * 0.24 + d2 + vec2<f32>(19.3, 7.1)) * 0.40;
    let hz = gf((p + vec2<f32>(0.0, eps)) * 0.085 + d1) * 0.60 + gf((p + vec2<f32>(0.0, eps)) * 0.24 + d2 + vec2<f32>(19.3, 7.1)) * 0.40;

    let gx = (h0 - hx) / eps * 0.34;
    let gz = (h0 - hz) / eps * 0.34;
    let N = normalize(vec3<f32>(gx * fade, 1.0, gz * fade));
    let V = normalize(U.cam_pos.xyz - in.wpos);
    let R = reflect(-V, N);
    let r_up = normalize(vec3<f32>(R.x, abs(R.y) + 0.02, R.z));

    let fres = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    let deep = vec3<f32>(0.010, 0.044, 0.068) * (U.sky_col.rgb + U.sun_col.rgb * max(U.sun_dir.y, 0.06) * 0.35);
    let refl = sample_sky(r_up) * 0.92;

    let L = normalize(U.sun_dir.xyz);
    let H = normalize(V + L);
    let sun_spec = pow(max(dot(N, H), 0.0), 210.0) * U.sun_col.rgb * 2.2 * smoothstep(0.0, 0.1, L.y);

    let col = mix(deep, refl, clamp(fres, 0.05, 0.90)) + sun_spec;
    return vec4<f32>(col, 0.0); // alpha 0.0 = water flag for SSR in post.wgsl
}

// ==================== HQ PBR INSTANCED VEHICLES PASS ====================
@group(1) @binding(0) var t_car_body: texture_2d<f32>;
@group(1) @binding(1) var t_car_optics: texture_2d<f32>;
@group(1) @binding(2) var t_car_wheel: texture_2d<f32>;

struct CarVertIn {
    @location(0) pos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) part_id: u32,
};

struct CarInstIn {
    @location(4) pos_yaw: vec4<f32>,
    @location(5) paint: vec4<f32>,
};

struct CarOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) wpos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) paint: vec3<f32>,
    @location(4) @interpolate(flat) part_id: u32,
};

@vertex
fn vs_car(v: CarVertIn, inst: CarInstIn) -> CarOut {
    // Apply road-slope pitch (stored in inst.paint.w) around local X, then heading yaw around Y
    let sp = sin(inst.paint.w);
    let cp = cos(inst.paint.w);
    let pp = vec3<f32>(v.pos.x, v.pos.y * cp + v.pos.z * sp, -v.pos.y * sp + v.pos.z * cp);
    let pn = vec3<f32>(v.normal.x, v.normal.y * cp + v.normal.z * sp, -v.normal.y * sp + v.normal.z * cp);

    let s = sin(inst.pos_yaw.w);
    let c = cos(inst.pos_yaw.w);
    let rp = vec3<f32>(pp.x * c + pp.z * s, pp.y, -pp.x * s + pp.z * c) + inst.pos_yaw.xyz;
    let rn = vec3<f32>(pn.x * c + pn.z * s, pn.y, -pn.x * s + pn.z * c);
    var o: CarOut;
    o.clip = U.view_proj * vec4<f32>(rp, 1.0);
    o.wpos = rp;
    o.normal = rn;
    o.uv = v.uv;
    o.paint = inst.paint.rgb;
    o.part_id = v.part_id;
    return o;
}

@fragment
fn fs_car(in: CarOut) -> @location(0) vec4<f32> {
    let nrm = normalize(in.normal);
    var col = vec3<f32>(0.1);
    var rough = 0.20;
    var metal = 0.45;
    var emis = vec3<f32>(0.0);

    let s_body = textureSample(t_car_body, s_lin, in.uv);
    let s_opt = textureSample(t_car_optics, s_lin, in.uv);
    let s_whl = textureSample(t_car_wheel, s_lin, in.uv);

    if (in.part_id == 0u) {
        let mask = s_body.a;
        col = mix(s_body.rgb, s_body.rgb * in.paint, mask);
        rough = mix(0.42, 0.09, mask);
        metal = mix(0.25, 0.62, mask);
    } else if (in.part_id == 1u) {
        col = vec3<f32>(0.012, 0.018, 0.028);
        rough = 0.04;
        metal = 0.78;
    } else if (in.part_id == 2u) {
        col = s_opt.rgb;
        rough = 0.08;
        metal = 0.20;
        emis = s_opt.rgb * (0.35 + U.sun_dir.w * 3.5);
    } else {
        col = s_whl.rgb;
        rough = 0.40;
        metal = 0.42;
    }

    let sh = sample_shadow(in.wpos, nrm, in.clip.xy);
    let lit = shade_pbr(in.wpos, nrm, col, rough, metal, emis, sh);
    return vec4<f32>(lit, 1.0);
}
