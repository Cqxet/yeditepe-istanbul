import * as THREE from 'three';
import { QUAD_VS, SKY_SAMPLE_GLSL } from './atmosphere.js';
import { WAVE_GLSL } from './ocean.js';
import { G } from './materials.js';

// HDR son işlem hattı. AO (ufuk arama) ve görüntü dönüşümü Earth Online surfaces_ao.wgsl / look_finish.wgsl'den
// uyarlandı (Apache-2.0, (c) 2026 Duola; değiştirildi): GTAO, SSR (su), hava perspektifi, ışık huzmesi, bloom, otomatik pozlama, film eğrisi.

const COMMON = /* glsl */ `
  precision highp float; precision highp sampler2D;
  varying vec2 vUv;
  uniform sampler2D tDepth; uniform mat4 uInvProj, uInvView, uProj, uView; uniform vec2 uRes; uniform float uNear, uFar;
  float rawD(vec2 uv) { return textureLod(tDepth, uv, 0.0).r; }
  vec3 viewPos(vec2 uv, float d) { vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
  float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

export function createPost(renderer, sky, ocean) {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const sc = new THREE.Scene();
  sc.add(quad);
  const H = THREE.HalfFloatType;
  const rt = (w, h, o = {}) => new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), { type: H, depthBuffer: false, ...o });
  const opts = { ao: true, ssr: true, bloom: true, shafts: true, samples: 4 };
  const base = { tDepth: { value: null }, uInvProj: { value: new THREE.Matrix4() }, uInvView: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() }, uView: { value: new THREE.Matrix4() }, uRes: { value: new THREE.Vector2() }, uNear: { value: 0.4 }, uFar: { value: 14000 } };
  const mk = (frag, uniforms = {}, vs = QUAD_VS) => new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: COMMON + frag, uniforms: { ...base, ...uniforms }, depthTest: false, depthWrite: false, toneMapped: false });

  // ---------- AO ----------
  const aoMat = mk(/* glsl */ `
    float arc(float h, float n) { return 0.25 * (-cos(2.0 * h - n) + cos(n) + 2.0 * h * sin(n)); }
    float gtao(vec2 uv, vec3 P, vec3 N, vec3 V, float radius, float maxPx, int steps, float noise, float fpow) {
      float reach = min(radius * uProj[1][1] * 0.5 * uRes.y / max(-P.z, 0.1), maxPx);
      if (reach < 1.5) return 1.0;
      float vis = 0.0;
      for (int s = 0; s < 2; s++) {
        float phi = (float(s) + noise) * 1.5707963;
        vec2 dir = vec2(cos(phi), sin(phi));
        vec3 sd = vec3(dir, 0.0), T = sd - V * dot(sd, V), ax = normalize(cross(sd, V)), Np = N - ax * dot(N, ax);
        float nl = length(Np) + 1e-5, n = sign(dot(T, Np)) * acos(clamp(dot(Np, V) / nl, -1.0, 1.0));
        float h0 = -1.0, h1 = -1.0;
        for (int i = 0; i < 12; i++) {
          if (i >= steps) break;
          float t = (float(i) + 0.35 + 0.65 * fract(noise * 7.13 + float(i) * 0.618)) / float(steps); t *= t;
          vec2 off = dir * max(t * reach, 1.0 + float(i)) / uRes;
          for (int sg = 0; sg < 2; sg++) {
            vec2 q = uv + (sg == 0 ? off : -off);
            if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) continue;
            float d = rawD(q); if (d >= 1.0) continue;
            vec3 w = viewPos(q, d) - P; float l = length(w);
            float fall = clamp(1.0 - pow(l / radius, fpow), 0.0, 1.0);
            float c = mix(-1.0, dot(w / max(l, 1e-4), V), fall);
            if (sg == 0) h1 = max(h1, c); else h0 = max(h0, c);
          }
        }
        float a0 = n + max(-acos(clamp(h0, -1.0, 1.0)) - n, -1.5707963), a1 = n + min(acos(clamp(h1, -1.0, 1.0)) - n, 1.5707963);
        vis += nl * (arc(a0, n) + arc(a1, n));
      }
      return clamp(vis * 0.5, 0.0, 1.0);
    }
    void main() {
      float d = rawD(vUv);
      if (d >= 1.0) { gl_FragColor = vec4(1.0, 1.0, 1.0, 1e5); return; }
      vec3 P = viewPos(vUv, d); vec2 px = 1.0 / uRes;
      vec3 r = viewPos(vUv + vec2(px.x, 0), rawD(vUv + vec2(px.x, 0))) - P, l = P - viewPos(vUv - vec2(px.x, 0), rawD(vUv - vec2(px.x, 0)));
      vec3 u = viewPos(vUv + vec2(0, px.y), rawD(vUv + vec2(0, px.y))) - P, b = P - viewPos(vUv - vec2(0, px.y), rawD(vUv - vec2(0, px.y)));
      vec3 dx = dot(r, r) < dot(l, l) ? r : l, dy = dot(u, u) < dot(b, b) ? u : b;
      vec3 N = normalize(cross(dx, dy)), V = normalize(-P);
      if (dot(N, V) < 0.0) N = -N;
      P += N * (0.004 * -P.z * 0.2 + 0.01);
      float nz = ign(gl_FragCoord.xy);
      float nearAo = -P.z < 260.0 ? mix(gtao(vUv, P, N, V, 3.2, 110.0, 7, nz, 2.0), 1.0, smoothstep(160.0, 260.0, -P.z)) : 1.0;
      float farAo = gtao(vUv, P, N, V, 26.0, 340.0, 10, fract(nz + 0.5), 4.0);
      gl_FragColor = vec4(nearAo, farAo, 0.0, -P.z);
    }`);
  const aoBlur = mk(/* glsl */ `
    uniform sampler2D tAo; uniform vec2 uDir;
    void main() {
      vec4 c = texture2D(tAo, vUv); vec2 s = c.xy; float w = 1.0;
      for (int i = -3; i <= 3; i++) { if (i == 0) continue; vec4 q = texture2D(tAo, vUv + uDir * float(i)); float k = exp(-abs(q.w - c.w) / (0.06 + c.w * 0.012)) * (1.0 - abs(float(i)) * 0.16); s += q.xy * k; w += k; }
      gl_FragColor = vec4(s / w, 0.0, c.w);
    }`, { tAo: { value: null }, uDir: { value: new THREE.Vector2() } });

  // ---------- Sahne birleştirme: AO + SSR + hava perspektifi ----------
  const compMat = mk(/* glsl */ `
    uniform sampler2D tHdr, tAo; uniform float uAoK, uSsr, uFogD, uFogH, uFogFill, uMist; uniform vec4 uPilot; uniform float uCity;
    uniform vec3 uCam; uniform vec3 uFogSun;
    ${SKY_SAMPLE_GLSL}
    ${WAVE_GLSL}
    vec3 mb(float v, vec3 a) { vec3 x = 2.0404 * a - 0.3324, y = -4.7951 * a + 0.6417, z = 2.7552 * a + 0.6903; return max(vec3(v), ((v * x + y) * v + z) * v); }
    vec2 aoAt(vec2 uv, float z) {
      vec2 px = 2.0 / uRes; vec2 s = vec2(0.0); float w = 0.0;
      for (int x = 0; x < 2; x++) for (int y = 0; y < 2; y++) { vec4 q = texture2D(tAo, uv + (vec2(x, y) - 0.5) * px); float k = exp(-abs(q.w - z) / (0.08 + z * 0.015)) + 1e-4; s += q.xy * k; w += k; }
      return s / w;
    }
    void main() {
      vec4 c = texture2D(tHdr, vUv);
      vec3 col = min(c.rgb, vec3(400.0));
      float d = rawD(vUv);
      if (d >= 1.0) {
        vec3 sd = normalize((uInvView * vec4(viewPos(vUv, 0.5), 0.0)).xyz);
        vec3 sf = skyClear(normalize(vec3(sd.x, max(sd.y, 0.035) + 0.25, sd.z))) * uFogFill;
        col = mix(col, sf, uMist * 0.96 * exp(-max(sd.y, 0.0) * 0.8));
        gl_FragColor = vec4(col, 1.0); return;
      }
      vec3 P = viewPos(vUv, d); vec3 W = (uInvView * vec4(P, 1.0)).xyz;
      vec3 rd = W - uCam; float dist = length(rd); rd /= dist;
      float water = 1.0 - clamp(c.a, 0.0, 1.0);
      if (uAoK > 0.0 && water < 0.5) {
        vec2 ao = aoAt(vUv, -P.z);
        float v = min(ao.x, mix(1.0, ao.y, 0.62));
        // gerçekçi grafik pilotu: yakın AO ve temas gölgeleri daha belirgin (sınırda 10 m'de yumuşak geçiş)
        float pk = clamp(min(min(W.x - uPilot.x, uPilot.z - W.x), min(W.z - uPilot.y, uPilot.w - W.z)) / 10.0, 0.0, 1.0);
        pk = max(pk, uCity); // pilot şehre yayıldı
        v = mix(v, pow(v, 1.7), pk);
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        vec3 alb = clamp(col / (lum * 1.6 + 0.05), 0.0, 1.0) * 0.55;
        col *= mix(vec3(1.0), mb(v, alb), uAoK);
        // Ekran-uzayı mikro temas gölgeleri (Contact Shadows: tekerlek, kaldırım, yaya ve bina dipleri)
        if (dist < 85.0 && uSkySun.y > 0.06) {
          vec3 sDirV = normalize((uView * vec4(uSkySun, 0.0)).xyz);
          float csFade = 1.0 - smoothstep(45.0, 85.0, dist);
          float jit = ign(gl_FragCoord.xy + vec2(3.7, 11.3));
          float occ = 0.0;
          float stepL = 0.19;
          for (int ci = 1; ci <= 8; ci++) {
            float st = (float(ci) - 0.35 + 0.7 * jit) * stepL;
            vec3 sp = P + sDirV * st;
            if (sp.z > -0.25) break;
            vec4 cp = uProj * vec4(sp, 1.0);
            vec2 cuv = cp.xy / cp.w * 0.5 + 0.5;
            if (cuv.x < 0.0 || cuv.x > 1.0 || cuv.y < 0.0 || cuv.y > 1.0) break;
            float cd = rawD(cuv);
            if (cd < 1.0) {
              float cz = viewPos(cuv, cd).z;
              float dz = cz - sp.z;
              if (dz > 0.035 && dz < 0.42) { occ = max(occ, 1.0 - float(ci) / 9.0); }
            }
          }
          col *= 1.0 - occ * mix(0.42, 0.62, pk) * csFade * uAoK;
        }
      }
      // Islak asfalt / su birikintisi SSR (0.04 < water <= 0.48 -> binaların, lambaların ve gökyüzünün gerçek yansıması)
      if (uSsr > 0.0 && water > 0.04 && water <= 0.48 && dist < 240.0) {
        float wetK = clamp(water / 0.42, 0.0, 1.0) * (1.0 - smoothstep(140.0, 240.0, dist));
        vec3 N = vec3(0.0, 1.0, 0.0);
        vec3 R = reflect(rd, N);
        if (R.y > 0.01) {
          vec3 vd = (uView * vec4(R, 0.0)).xyz;
          float t = 0.5, prev = 0.0; vec2 hit = vec2(-1.0); float jit = ign(gl_FragCoord.xy);
          for (int i = 0; i < 28; i++) {
            float tt = t * (1.0 + 0.14 * jit); vec3 q = P + vd * tt;
            if (q.z > -0.3) break;
            vec4 cp = uProj * vec4(q, 1.0); vec2 uv = cp.xy / cp.w * 0.5 + 0.5;
            if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
            float sd = rawD(uv);
            if (sd < 1.0) {
              float sz = viewPos(uv, sd).z; float dz = sz - q.z;
              if (dz > 0.0 && dz < 1.4 + tt * 0.08) { hit = uv; break; }
            }
            prev = tt; t = t * 1.18 + 0.25;
            if (t > 260.0) break;
          }
          float fres = 0.05 + 0.95 * pow(1.0 - max(dot(-rd, N), 0.0), 4.0);
          vec3 reflC = skyFull(R);
          float rW = 0.55;
          if (hit.x >= 0.0) {
            vec4 hc = texture2D(tHdr, hit);
            vec2 e = smoothstep(vec2(0.0), vec2(0.08), hit) * (1.0 - smoothstep(vec2(0.92), vec2(1.0), hit));
            reflC = mix(reflC, min(hc.rgb, vec3(35.0)), e.x * e.y);
            rW = 0.92;
          }
          col = mix(col, reflC, clamp(fres * wetK * rW * uSsr * 0.85, 0.0, 0.82));
        }
      }
      if (uSsr > 0.0 && water > 0.5) {
        vec4 w = waveAt(W.xz, dist);
vec3 N = waterN(w, waterGust(W.xz), -rd), R = reflect(rd, N); R.y = abs(R.y) + 0.004; R = normalize(R);
        vec3 vd = (uView * vec4(R, 0.0)).xyz, o = P; float t = 1.2, prev = 0.0; vec2 hit = vec2(-1.0); float jit = ign(gl_FragCoord.xy);
        for (int i = 0; i < 52; i++) {
          float tt = t * (1.0 + 0.16 * jit); vec3 q = o + vd * tt;
          if (q.z > -0.3) break;
          vec4 cp = uProj * vec4(q, 1.0); vec2 uv = cp.xy / cp.w * 0.5 + 0.5;
          if (uv.x < 0.0 || uv.x > 1.0 || uv.y > 1.0 || uv.y < 0.0) break;
          float sd = rawD(uv);
          if (sd < 1.0) { float sz = viewPos(uv, sd).z; float dz = sz - q.z; if (dz > 0.0 && dz < 3.0 + tt * 0.09) { float lo = prev, hi = tt; for (int j = 0; j < 5; j++) { float m = 0.5 * (lo + hi); vec3 qq = o + vd * m; vec4 c2 = uProj * vec4(qq, 1.0); vec2 u2 = c2.xy / c2.w * 0.5 + 0.5; float s2 = viewPos(u2, rawD(u2)).z; if (s2 > qq.z) hi = m; else lo = m; uv = u2; } hit = uv; break; } }
          prev = tt; t = t * 1.13 + 0.35;
          if (t > 5200.0) break;
        }
        if (hit.x >= 0.0) {
          vec4 hc = texture2D(tHdr, hit);
          if (hc.a > 0.5) {
            vec2 e = smoothstep(vec2(0.0), vec2(0.07), hit) * (1.0 - smoothstep(vec2(0.93), vec2(1.0), hit));
            vec3 dl = (min(hc.rgb, vec3(40.0)) - skyFull(R)) * waterF(N, -rd) * e.x * e.y * uSsr * water * 0.92;
            col = max(col + dl, col * 0.3);
          }
        }
      }
      // yükseklik sisi + hava perspektifi
      float y0 = uCam.y, dy = rd.y * dist, hk = 1.0 / uFogH;
      float avg = abs(dy) < 1.0 ? exp(-y0 * hk) : exp(-y0 * hk) * (1.0 - exp(-dy * hk)) / (dy * hk);
      float od = uFogD * dist * clamp(avg, 0.0, 3.0) + uFogD * 0.18 * dist;
      float f = 1.0 - exp(-od);
      vec3 hd = normalize(vec3(rd.x, max(rd.y, 0.035) + uMist * 0.25, rd.z));
      vec3 fc = skyClear(hd) * uFogFill + uFogSun * pow(max(dot(rd, uSkySun), 0.0), 8.0) * 0.06;
      col = mix(col, fc, clamp(f, 0.0, 1.0));
      gl_FragColor = vec4(col, 1.0);
    }`, { ...sky, ...ocean.wave, tHdr: { value: null }, tAo: { value: null }, uPilot: G.uPilot, uCity: G.uCity, uAoK: { value: 1 }, uSsr: { value: 1 }, uFogD: { value: 1e-4 }, uFogH: { value: 260 }, uFogFill: { value: 1 }, uMist: { value: 0 }, uCam: { value: new THREE.Vector3() }, uFogSun: { value: new THREE.Color() } });

  // ---------- Bloom ----------
  const down = mk(/* glsl */ `
    uniform sampler2D t; uniform vec2 uPx; uniform float uFirst;
    vec3 s(vec2 o) { vec3 c = texture2D(t, vUv + o * uPx).rgb; if (uFirst > 0.5) c = min(c, vec3(60.0)); return c; }
    float kw(vec3 c) { return uFirst > 0.5 ? 1.0 / (1.0 + max(c.r, max(c.g, c.b)) * 0.25) : 1.0; }
    void main() {
      vec3 a = s(vec2(-1, 1)), b = s(vec2(1, 1)), c = s(vec2(-1, -1)), d = s(vec2(1, -1));
      vec3 e = s(vec2(0)), f = s(vec2(-2, 2)), g = s(vec2(2, 2)), h = s(vec2(-2, -2)), i = s(vec2(2, -2)), j = s(vec2(0, 2)), k = s(vec2(0, -2)), l = s(vec2(-2, 0)), m = s(vec2(2, 0));
      vec3 q0 = (a + b + c + d) * 0.25, q1 = (f + j + l + e) * 0.25, q2 = (j + g + e + m) * 0.25, q3 = (l + e + h + k) * 0.25, q4 = (e + m + k + i) * 0.25;
      float w0 = kw(q0) * 0.5, w1 = kw(q1) * 0.125, w2 = kw(q2) * 0.125, w3 = kw(q3) * 0.125, w4 = kw(q4) * 0.125;
      gl_FragColor = vec4((q0 * w0 + q1 * w1 + q2 * w2 + q3 * w3 + q4 * w4) / (w0 + w1 + w2 + w3 + w4), 1.0);
    }`, { t: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
  const up = mk(/* glsl */ `
    uniform sampler2D t, tB; uniform vec2 uPx; uniform float uR;
    void main() {
      vec2 p = uPx; vec3 c = texture2D(t, vUv).rgb * 4.0;
      c += (texture2D(t, vUv + p * vec2(1, 0)).rgb + texture2D(t, vUv - p * vec2(1, 0)).rgb + texture2D(t, vUv + p * vec2(0, 1)).rgb + texture2D(t, vUv - p * vec2(0, 1)).rgb) * 2.0;
      c += texture2D(t, vUv + p).rgb + texture2D(t, vUv - p).rgb + texture2D(t, vUv + p * vec2(1, -1)).rgb + texture2D(t, vUv + p * vec2(-1, 1)).rgb;
      gl_FragColor = vec4(mix(texture2D(tB, vUv).rgb, c / 16.0, uR), 1.0);
    }`, { t: { value: null }, tB: { value: null }, uPx: { value: new THREE.Vector2() }, uR: { value: 0.62 } });
  // ---------- Işık huzmeleri ----------
  const shaft = mk(/* glsl */ `
    uniform sampler2D tHdr; uniform vec2 uSunUv; uniform vec3 uSunTint; uniform float uOn;
    void main() {
      if (uOn < 0.01) { gl_FragColor = vec4(0.0); return; }
      vec2 dv = (uSunUv - vUv) / 40.0; vec2 p = vUv + dv * ign(gl_FragCoord.xy); float a = 0.0, w = 1.0;
      for (int i = 0; i < 40; i++) { if (p.x > 0.0 && p.x < 1.0 && p.y > 0.0 && p.y < 1.0) { float sk = step(1.0, rawD(p)); a += sk * w; } w *= 0.965; p += dv; }
      float r = length((uSunUv - vUv) * vec2(uRes.x / uRes.y, 1.0));
      gl_FragColor = vec4(uSunTint * (a / 26.0) * exp(-r * 2.4) * uOn, 1.0);
    }`, { tHdr: { value: null }, uSunUv: { value: new THREE.Vector2() }, uSunTint: { value: new THREE.Color() }, uOn: { value: 0 } });
  // ---------- Pozlama ----------
  const lumMat = mk(/* glsl */ `
    uniform sampler2D t; void main() { float s = 0.0, w = 0.0; for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) { vec2 u = (vec2(x, y) + 0.5) / 8.0; float k = 1.0 - 0.7 * length(u - vec2(0.5, 0.42)); vec3 c = texture2D(t, u).rgb; s += log(max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 1e-4)) * k; w += k; } gl_FragColor = vec4(exp(s / w)); }`, { t: { value: null } });
  const adapt = mk(/* glsl */ `
    uniform sampler2D tNew, tOld; uniform float uK; void main() { float n = texture2D(tNew, vec2(0.5)).r, o = texture2D(tOld, vec2(0.5)).r; if (!(o > 0.0)) o = n; gl_FragColor = vec4(mix(o, n, uK)); }`, { tNew: { value: null }, tOld: { value: null }, uK: { value: 1 } });
  // ---------- Görüntü dönüşümü ----------
  const finMat = mk(/* glsl */ `
    uniform sampler2D tHdr, tBloom, tShaft, tExp; uniform float uBloom, uKey, uMinE, uMaxE, uNight, uSat, uCon, uVig, uTime, uFade, uSharp; uniform vec3 uShTint, uHiTint;
    vec3 rrt(vec3 x) { vec3 a = x * (x + 0.0245786) - 0.000090537, b = x * (0.983729 * x + 0.4329510) + 0.238081; return a / b; }
    vec3 aces(vec3 c) {
      vec3 v = c / 0.6;
      v = vec3(dot(vec3(0.59719, 0.35458, 0.04823), v), dot(vec3(0.07600, 0.90834, 0.01566), v), dot(vec3(0.02840, 0.13383, 0.83777), v));
      v = rrt(v);
      return clamp(vec3(dot(vec3(1.60475, -0.53108, -0.07367), v), dot(vec3(-0.10208, 1.10813, -0.00605), v), dot(vec3(-0.00327, -0.07276, 1.07602), v)), 0.0, 1.0);
    }
    vec3 srgb(vec3 c) { return mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308)))); }
    float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
    void main() {
      vec2 px = 1.0 / uRes;
      vec3 c = texture2D(tHdr, vUv).rgb;
      vec3 nb = texture2D(tHdr, vUv + vec2(px.x, 0)).rgb + texture2D(tHdr, vUv - vec2(px.x, 0)).rgb + texture2D(tHdr, vUv + vec2(0, px.y)).rgb + texture2D(tHdr, vUv - vec2(0, px.y)).rgb;
      c = max(c + (c - nb * 0.25) * uSharp * clamp(1.0 - abs(dot(c - nb * 0.25, vec3(0.333))) / (dot(c, vec3(0.333)) + 0.05), 0.0, 1.0), vec3(0.0));
      c = mix(c, texture2D(tBloom, vUv).rgb, uBloom) + texture2D(tShaft, vUv).rgb;
      float avg = texture2D(tExp, vec2(0.5)).r;
      float e = clamp(uKey / max(avg, 1e-4), uMinE, uMaxE);
      // gece görüşü: loş yerde renk solar
      float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(c, vec3(y) * vec3(0.92, 0.98, 1.12), 0.45 * uNight * (1.0 - smoothstep(0.02, 0.28, y * e)));
      c *= e;
      float pk = max(max(c.r, c.g), c.b) / 0.6, st = 0.9, hd = max(pk, st);
      c *= (st + 0.75 * log((hd - st) / 0.75 + 1.0)) / hd;
      vec3 d = srgb(aces(c));
      const vec3 L = vec3(0.213, 0.715, 0.072);
      d = clamp(mix(vec3(dot(d, L)), d, uSat), 0.0, 1.0);
      vec3 toe = pow(d * 2.0, vec3(uCon)) * 0.5, sh = 1.0 - pow((1.0 - d) * 2.0, vec3(uCon)) * 0.5;
      d = mix(toe, sh, step(0.5, d));
      float l = dot(d, L);
      d += uShTint * smoothstep(0.0, 0.12, l) * (1.0 - smoothstep(0.12, 0.5, l)) + uHiTint * smoothstep(0.5, 0.9, l) * (1.0 - smoothstep(0.96, 1.0, l));
      vec2 cu = vUv - 0.5; d *= 1.0 - smoothstep(0.14, 0.55, dot(cu, cu)) * uVig;
      d += (h(gl_FragCoord.xy) + h(gl_FragCoord.yx * 1.31) - 1.0) / 255.0;
      gl_FragColor = vec4(clamp(d, 0.0, 1.0), 1.0);
    }`, { tHdr: { value: null }, tBloom: { value: null }, tShaft: { value: null }, tExp: { value: null }, uBloom: { value: 0.07 }, uKey: { value: 0.18 }, uMinE: { value: 0.02 }, uMaxE: { value: 8 }, uNight: { value: 0 }, uSat: { value: 1.06 }, uCon: { value: 1.06 }, uVig: { value: 0.22 }, uTime: { value: 0 }, uFade: { value: 0 }, uSharp: { value: 0.18 }, uShTint: { value: new THREE.Color(-0.004, 0.0, 0.01) }, uHiTint: { value: new THREE.Color(0.012, 0.004, -0.01) } });

  let hdr, comp, ao1, ao2, mips = [], ups = [], shaftRT, lum, ex = [], W = 0, HH = 0, exi = 0, first = true;
  function dispose() { for (const r of [hdr, comp, ao1, ao2, shaftRT, lum, ...mips, ...ups, ...ex]) if (r) r.dispose(); }
  function resize(w, h, samples) {
    if (w === W && h === HH && hdr && hdr.samples === samples) return;
    dispose();
    W = w; HH = h;
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    depth.minFilter = depth.magFilter = THREE.NearestFilter;
    hdr = rt(w, h, { samples, depthBuffer: true, depthTexture: depth });
    comp = rt(w, h);
    const hw = w >> 1, hh = h >> 1;
    ao1 = rt(hw, hh, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); ao2 = rt(hw, hh, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    shaftRT = rt(w >> 2, h >> 2);
    mips = []; ups = [];
    let a = w >> 1, b = h >> 1;
    for (let i = 0; i < 6; i++) { mips.push(rt(a, b)); ups.push(rt(a, b)); a >>= 1; b >>= 1; }
    lum = rt(1, 1); ex = [rt(1, 1), rt(1, 1)];
    first = true;
  }
  const run = (m, target) => { quad.material = m; renderer.setRenderTarget(target); renderer.render(sc, cam); };
  const v = new THREE.Vector3();

  return {
    opts, compMat, finMat, shaft,
    resize,
    render(scene, camera, time, dt, sunDir) {
      const size = renderer.getDrawingBufferSize(new THREE.Vector2());
      resize(size.x, size.y, opts.samples);
      base.tDepth.value = hdr.depthTexture;
      base.uProj.value.copy(camera.projectionMatrix); base.uInvProj.value.copy(camera.projectionMatrixInverse);
      base.uView.value.copy(camera.matrixWorldInverse); base.uInvView.value.copy(camera.matrixWorld);
      base.uNear.value = camera.near; base.uFar.value = camera.far;
      const tm = renderer.toneMapping;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.setRenderTarget(hdr);
      renderer.setClearColor(0x000000, 1);
      renderer.clear();
      renderer.render(scene, camera);
      const info = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
      const auto = renderer.info.autoReset;
      renderer.info.autoReset = false;
      const sm = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;

      base.uRes.value.set(W, HH);
      if (opts.ao) {
        run(aoMat, ao1);
        aoBlur.uniforms.tAo.value = ao1.texture; aoBlur.uniforms.uDir.value.set(2 / W, 0); run(aoBlur, ao2);
        aoBlur.uniforms.tAo.value = ao2.texture; aoBlur.uniforms.uDir.value.set(0, 2 / HH); run(aoBlur, ao1);
      }
      const cu = compMat.uniforms;
      cu.tHdr.value = hdr.texture; cu.tAo.value = ao1.texture; cu.uCam.value.setFromMatrixPosition(camera.matrixWorld);
      cu.uAoK.value = opts.ao ? 1 : 0; cu.uSsr.value = opts.ssr ? 1 : 0;
      run(compMat, comp);

      // güneş huzmesi
      v.copy(sunDir).multiplyScalar(5000).add(cu.uCam.value).project(camera);
      const front = sunDir.x * -camera.matrixWorld.elements[8] + sunDir.y * -camera.matrixWorld.elements[9] + sunDir.z * -camera.matrixWorld.elements[10];
      const off = Math.max(Math.abs(v.x), Math.abs(v.y));
      shaft.uniforms.uSunUv.value.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5);
      shaft.uniforms.uOn.value = opts.shafts && front > 0 && off < 1.7 ? (1 - Math.max(0, (off - 0.9) / 0.8)) : 0;
      run(shaft, shaftRT);

      if (opts.bloom) {
        let src = comp, sw = W, sh = HH;
        for (let i = 0; i < mips.length; i++) { down.uniforms.t.value = src.texture; down.uniforms.uPx.value.set(1 / sw, 1 / sh); down.uniforms.uFirst.value = i === 0 ? 1 : 0; run(down, mips[i]); src = mips[i]; sw = mips[i].width; sh = mips[i].height; }
        let cur = mips[mips.length - 1];
        for (let i = mips.length - 2; i >= 0; i--) { up.uniforms.t.value = cur.texture; up.uniforms.tB.value = mips[i].texture; up.uniforms.uPx.value.set(1 / cur.width, 1 / cur.height); run(up, ups[i]); cur = ups[i]; }
        finMat.uniforms.tBloom.value = cur.texture;
        lumMat.uniforms.t.value = mips[4].texture;
      } else { finMat.uniforms.tBloom.value = comp.texture; lumMat.uniforms.t.value = comp.texture; }
      run(lumMat, lum);
      adapt.uniforms.tNew.value = lum.texture; adapt.uniforms.tOld.value = ex[exi].texture; adapt.uniforms.uK.value = first ? 1 : 1 - Math.exp(-dt * 1.6);
      run(adapt, ex[1 - exi]); exi = 1 - exi; first = false;

      const fu = finMat.uniforms;
      fu.tHdr.value = comp.texture; fu.tShaft.value = shaftRT.texture; fu.tExp.value = ex[exi].texture; fu.uTime.value = time % 10;
      run(finMat, null);
      renderer.toneMapping = tm;
      renderer.shadowMap.autoUpdate = sm;
      renderer.info.autoReset = auto;
      renderer.info.render.calls = info.calls; renderer.info.render.triangles = info.triangles;
    },
    snapExposure() { first = true; },
  };
}
