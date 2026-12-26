/* RESONANCE cinematic.js (cn-v1): cinematic finish for the HD profile (visual upgrade, phase 3).
   Optional and isolated. render3d.js calls into it through a few hooks; if anything here throws, RES3D falls back
   to its plain render. URL switches:
     ?cine=0     off (compare with the old look)        ?cine=1   force on (also in the lite profile)
     ?q=low      no bloom, no mirror (sky + PBR only)   ?q=med    bloom at 2x MSAA        ?q=high (default)
   What it does:
     - space skybox + image based lighting (PMREM) so metallic GLB parts have something to reflect: a Poly Haven CC0 night
       HDRI (profiles/hd/sky/night_sky_2k.jpg, from Poly Haven CC0 "rogland_clear_night") expanded to HDR with neon
       studio panels; procedural canvas sky is the fallback (?sky=0 forces the procedural sky)
     - PBR materials do ACES + sRGB inside their own shader; legacy materials (gates, walls, ribbon...) are untouched
     - HDR render target + UnrealBloom (threshold 1.0): only emissive > 1 and overlapping additive glows bloom
     - KHR_materials_emissive_strength is read from the GLB json (three r128 ignores it)
     - Fresnel atmosphere shells on planets, kit towers instead of boxes, glossy road plates, ship mirror, engine trail */
(function (root) {
  'use strict';
  const qs = (typeof location !== 'undefined') ? location.search : '';
  const MODE = /[?&]cine=0\b/.test(qs) ? 0 : /[?&]cine=1\b/.test(qs) ? 2 : 1;
  const Q = (qs.match(/[?&]q=(low|med|high)\b/) || [])[1] || 'high';
  const Z_PER_S = (root.RES3D && root.RES3D._internals && root.RES3D._internals.Z_PER_S) || 150 / (2 * 1.6);   // taken from render3d.js (it includes ?speed)
  const TAU = Math.PI * 2;
  const wanted = profile => MODE === 2 || (MODE === 1 && profile === 'hd');

  /* ---- small helpers ---- */
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

  /* ---- procedural space: skybox colours, and a copy with bright light panels used only for reflections ---- */
  function skyCanvas(withLights) {
    const W = 2048, H = 1024, c = mk(W, H), x = c.getContext('2d'), r = rng(20261217);
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#02030a'); g.addColorStop(0.34, '#050818'); g.addColorStop(0.5, '#090b1e'); g.addColorStop(0.66, '#050818'); g.addColorStop(1, '#02030a');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.globalCompositeOperation = 'lighter';
    const pal = [[170, 40, 150], [40, 120, 210], [110, 50, 190], [20, 160, 170]];
    for (let i = 0; i < 52; i++) {
      const cx = r() * W, cy = H * (0.26 + 0.48 * r()), rad = 90 + r() * 280, p = pal[i % 4], a = 0.012 + 0.02 * r();
      for (const ox of [0, -W, W]) {
        const gr = x.createRadialGradient(cx + ox, cy, 0, cx + ox, cy, rad);
        gr.addColorStop(0, 'rgba(' + p + ',' + a + ')'); gr.addColorStop(1, 'rgba(' + p + ',0)');
        x.fillStyle = gr; x.fillRect(cx + ox - rad, cy - rad, rad * 2, rad * 2);
      }
    }
    for (let i = 0; i < 3400; i++) {
      const px = r() * W, py = Math.acos(1 - 2 * r()) / Math.PI * H, b = Math.pow(r(), 3.5), s = 0.4 + b * 1.1, k = r();
      const col = k < 0.14 ? '255,214,170' : k < 0.3 ? '170,200,255' : '240,244,255';
      const lat = Math.abs(py / H - 0.5) * Math.PI, sx = Math.min(4, 1 / Math.max(0.25, Math.cos(lat)));
      x.fillStyle = 'rgba(' + col + ',' + (0.16 + 0.6 * b) + ')';
      x.beginPath(); x.ellipse(px, py, s * 0.7 * sx, s * 0.7, 0, 0, TAU); x.fill();
    }
    if (withLights) {   // bright coloured panels: only seen as reflections on metal
      x.globalCompositeOperation = 'source-over';
      const panel = (cx, cy, w, h, col) => { const gr = x.createRadialGradient(cx, cy, 0, cx, cy, w); gr.addColorStop(0, 'rgba(' + col + ',0.95)'); gr.addColorStop(0.5, 'rgba(' + col + ',0.45)'); gr.addColorStop(1, 'rgba(' + col + ',0)'); x.fillStyle = gr; x.fillRect(cx - w, cy - h, w * 2, h * 2); };
      for (const [cx, cy, w, h, col] of [[300, 430, 220, 60, '60,220,255'], [900, 470, 260, 50, '255,70,200'], [1500, 420, 240, 60, '60,220,255'], [1900, 480, 200, 50, '255,70,200'], [1100, 300, 300, 120, '150,120,255'], [620, 600, 200, 50, '255,70,200'], [60, 400, 200, 55, '60,220,255'], [1250, 440, 230, 50, '255,70,200'], [1700, 330, 260, 90, '120,160,255'], [450, 520, 180, 45, '60,220,255']]) { panel(cx, cy, w, h, col); panel(cx - W, cy, w, h, col); panel(cx + W, cy, w, h, col); }
    }
    return c;
  }

  /* ---- nebula + star overlay for the authored sky (drawn additively over the CC0 HDRI) ---- */
  function nebulaOverlay(W, H) {
    const c = mk(W, H), x = c.getContext('2d'), r = rng(99123);
    x.globalCompositeOperation = 'lighter';
    const pal = [[120, 40, 180], [40, 120, 210], [190, 40, 150], [30, 170, 180], [90, 60, 220]];
    for (let i = 0; i < 54; i++) {
      const cx = r() * W, cy = H * (0.14 + 0.58 * r()), rad = 60 + r() * 300, p = pal[i % 5], a = 0.05 + 0.11 * r();
      for (const ox of [0, -W, W]) {
        const gr = x.createRadialGradient(cx + ox, cy, 0, cx + ox, cy, rad);
        gr.addColorStop(0, 'rgba(' + p + ',' + a + ')'); gr.addColorStop(0.45, 'rgba(' + p + ',' + (a * 0.45) + ')'); gr.addColorStop(1, 'rgba(' + p + ',0)');
        x.fillStyle = gr; x.beginPath(); x.ellipse(cx + ox, cy, rad * 1.7, rad * 0.5, r() * 0.6, 0, TAU); x.fill();
      }
    }
    for (let i = 0; i < 1500; i++) {
      const px = r() * W, py = H * (0.02 + 0.96 * r()), b = Math.pow(r(), 3.0), s = 0.5 + b * 1.7;
      const col = r() < 0.2 ? '255,220,190' : r() < 0.5 ? '180,205,255' : '240,246,255';
      x.fillStyle = 'rgba(' + col + ',' + (0.10 + 0.65 * b) + ')';
      x.beginPath(); x.arc(px, py, s * 0.6, 0, TAU); x.fill();
    }
    return c;
  }

  /* ---- night sky + IBL: Poly Haven CC0 HDRI "rogland_clear_night" (CC0), authored by make_sky_rog.py into
     profiles/hd/sky/night_sky_2k.jpg (deep-indigo grade, 2048x1024, 245 KB). The same image is the visible skybox
     and, expanded back to HDR with neon studio panels added, the PMREM environment. If the file is missing the
     procedural skyCanvas() above stays in place, so the old look is the fallback. ?sky=0 keeps the procedural sky. */
  const SKY_URL = 'profiles/hd/sky/night_sky_2k.jpg';
  const SKY_YAW = (function () { const m = qs.match(/[?&]yaw=(-?[0-9.]+)/); return m ? +m[1] : 0.55; })();   // azimuth of the dome [TUNE, ?yaw= for look-dev]
  const sstep = (a, b, x) => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
  const SRGB_LUT = (function () { const t = new Float32Array(256); for (let i = 0; i < 256; i++) { const c = i / 255; t[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); } return t; })();
  /* float32 -> IEEE half bits */
  const f2h = (function () { const fb = new Float32Array(1), ib = new Uint32Array(fb.buffer); return function (v) { fb[0] = v; const x = ib[0]; const s = (x >> 16) & 0x8000, e = ((x >> 23) & 0xff) - 112, m = x & 0x7fffff; if (e <= 0) return s; if (e >= 31) return s | 0x7bff; return s | (e << 10) | (m >> 13); }; })();
  /* soft studio panels in (u, v, radiusU, radiusV, r, g, b, intensity): only ever seen as reflections on metal / glass */
  const PANELS = [
    [0.08, 0.36, 0.075, 0.10, 0.30, 0.82, 1.00, 9.0], [0.20, 0.43, 0.045, 0.035, 0.30, 0.82, 1.00, 6.0],
    [0.36, 0.33, 0.070, 0.085, 1.00, 0.32, 0.72, 7.0], [0.52, 0.40, 0.050, 0.040, 0.70, 0.50, 1.00, 5.0],
    [0.66, 0.30, 0.080, 0.095, 0.30, 0.82, 1.00, 8.0], [0.80, 0.42, 0.055, 0.045, 1.00, 0.32, 0.72, 7.5],
    [0.92, 0.35, 0.070, 0.080, 0.30, 0.82, 1.00, 6.5], [0.44, 0.58, 0.16, 0.05, 1.00, 0.45, 0.75, 2.2],
    [0.72, 0.60, 0.14, 0.05, 0.35, 0.70, 1.00, 2.2]
  ];
  /* 8-bit sky image -> HDR equirect (HalfFloat RGBA DataTexture). LDR -> linear, shadows x0.5, highlights expanded up to ~x10,
     so the nebula core, bright stars and the added neon panels hold real HDR energy for PMREM. */
  function hdrFromSky(img, T) {
    const W = 1024, H = 512, c = mk(W, H), x = c.getContext('2d');
    x.drawImage(img, 0, 0, W, H);
    const src = x.getImageData(0, 0, W, H).data, out = new Uint16Array(W * H * 4), L = SRGB_LUT;
    for (let py = 0; py < H; py++) {
      const v = (py + 0.5) / H;
      for (let px = 0; px < W; px++) {
        const i = (py * W + px) * 4, r = L[src[i]], g = L[src[i + 1]], b = L[src[i + 2]];
        const y = 0.2126 * r + 0.7152 * g + 0.0722 * b, k = 0.55 + 10.0 * Math.pow(sstep(0.22, 0.90, y), 1.7);
        let R = r * k, G = g * k, B = b * k;
        const u = (px + 0.5) / W;
        for (let j = 0; j < PANELS.length; j++) {
          const p = PANELS[j]; let du = Math.abs(u - p[0]); if (du > 0.5) du = 1 - du;
          const a = du / p[2], d = v - p[1], q = a * a + (d * d) / (p[3] * p[3]);
          if (q < 1) { const f = (1 - q); const f2 = f * f * p[7] * (0.65 + 0.35 * f); R += p[4] * f2; G += p[5] * f2; B += p[6] * f2; }
        }
        out[i] = f2h(R); out[i + 1] = f2h(G); out[i + 2] = f2h(B); out[i + 3] = f2h(1);
      }
    }
    const tex = new T.DataTexture(out, W, H, T.RGBAFormat, T.HalfFloatType);
    tex.mapping = T.EquirectangularReflectionMapping; tex.minFilter = tex.magFilter = T.LinearFilter; tex.generateMipmaps = false; tex.flipY = false; tex.needsUpdate = true;
    return tex;
  }

  /* ---- glossy road plate textures (one texture = one grid cell): normal map + roughness ---- */
  function roadTextures(T) {
    const N = 256, r = rng(777), h = new Float32Array(N * N), rough = mk(N, N), nc = mk(N, N);
    const B = 14;                                              // bevelled border
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const d = Math.min(x, y, N - 1 - x, N - 1 - y); h[y * N + x] = d < B ? -(1 - d / B) * 1.0 : 0.04 * (r() - 0.5);
    }
    const dot = (cx, cy) => { for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const q = Math.hypot(x, y); if (q < 4) h[(cy + y) * N + cx + x] += 0.6 * (1 - q / 4); } };
    dot(26, 26); dot(N - 27, 26); dot(26, N - 27); dot(N - 27, N - 27);
    for (let i = 0; i < 14; i++) { let x = r() * N, y = r() * N, a = r() * TAU; const L = 16 + r() * 50; for (let s = 0; s < L; s++) { x += Math.cos(a); y += Math.sin(a); const ix = x | 0, iy = y | 0; if (ix > B && iy > B && ix < N - B && iy < N - B) h[iy * N + ix] -= 0.25; } }
    const ni = nc.getContext('2d').createImageData(N, N), S = 3.2;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const hx = h[y * N + (x + 1) % N] - h[y * N + (x + N - 1) % N], hy = h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x];
      let nx = -hx * S, ny = hy * S, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      const o = (y * N + x) * 4; ni.data[o] = (nx * .5 + .5) * 255; ni.data[o + 1] = (ny * .5 + .5) * 255; ni.data[o + 2] = (nz * .5 + .5) * 255; ni.data[o + 3] = 255;
    }
    nc.getContext('2d').putImageData(ni, 0, 0);
    const rx = rough.getContext('2d'), ri = rx.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const sm = 0.5 + 0.5 * Math.sin(x * 0.045 + Math.sin(y * 0.031) * 2.0) * Math.sin(y * 0.052 + Math.sin(x * 0.027) * 2.0);
      const v = Math.max(0.08, Math.min(1, 0.16 + 0.3 * sm * sm + (h[y * N + x] < -0.2 ? 0.35 : 0) + 0.05 * r()));
      const o = (y * N + x) * 4; ri.data[o] = ri.data[o + 1] = ri.data[o + 2] = v * 255; ri.data[o + 3] = 255;
    }
    rx.putImageData(ri, 0, 0);
    const norm = new T.CanvasTexture(nc), rf = new T.CanvasTexture(rough);
    for (const t of [norm, rf]) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(2, 2); t.anisotropy = 8; t.encoding = T.LinearEncoding; }
    return { norm, rough: rf };
  }

  const PBR_OUT = [
    '{',
    '  vec3 cc = max(gl_FragColor.rgb, vec3(0.0)) * uCineExp;',
    '  vec3 tm = clamp((cc * (2.51 * cc + 0.03)) / (cc * (2.43 * cc + 0.59) + 0.14), 0.0, 1.0);',
    '  vec3 sr = mix(tm * 12.92, 1.055 * pow(max(tm, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, tm));',
    '  float mx = max(max(cc.r, cc.g), cc.b);',
    '  gl_FragColor.rgb = sr * (1.0 + 0.3 * max(mx - 1.0, 0.0));',
    '}'
  ].join('\n');

  /* PBR (MeshStandard/Physical) materials tone map and sRGB-encode themselves, and keep a >1 excess for the bloom.
     Materials flagged userData.legacy keep the old raw-colour path. Done once, on the prototype, so cloned materials get it too. */
  /* ---- global ACES (?aces=0 turns it off) -------------------------------------------------------------------
     Every scene material ends by turning its on-screen colour back into linear light (inverse of ACES + sRGB), so the
     whole frame (blending, reflections, bloom) is linear HDR and ONE ACES curve runs in the final grade pass.
     A single opaque or additive layer keeps the colour it was authored with; what changes is how light adds up.
     uAces stays 0 unless the HDR composer is really drawing, so the plain render path is untouched. */
  const ACES_WANTED = !/[?&]aces=0\b/.test(qs);
  const ACES_HEAD = 'uniform float uAces; uniform float uAdd;\n';
  const ACES_END = [
    'if (uAces > 0.5) {',
    '  float acK = mix(1.0, max(clamp(gl_FragColor.a, 0.0, 1.0), 0.004), uAdd);',
    '  vec3 acC = max(gl_FragColor.rgb, vec3(0.0)) * acK;',
    '  vec3 acY = min(mix(acC / 12.92, pow((acC + 0.055) / 1.055, vec3(2.4)), step(0.04045, acC)), vec3(0.933));',
    '  vec3 acA = 2.51 - 2.43 * acY, acB = 0.59 * acY - 0.03;',
    '  vec3 acX = (acB + sqrt(acB * acB + 0.56 * acY * acA)) / (2.0 * acA);',
    '  gl_FragColor.rgb = acX * (1.0 + 2.0 * max(acC - 0.97, vec3(0.0))) / acK;',
    '}'
  ].join('\n');
  function installACES(T, U) {
    const proto = T.Material.prototype, base = proto.onBeforeCompile;
    Object.defineProperty(proto, 'onBeforeCompile', {
      configurable: true,
      get() {
        const own = this._obc || base, mat = this;
        return function (sh, r) {
          own.call(mat, sh, r);
          if (mat.isRawShaderMaterial || (mat.userData && mat.userData.noAces)) return;
          const fs = sh.fragmentShader, i = fs.lastIndexOf('}');
          sh.uniforms.uAces = U.aces; sh.uniforms.uAdd = { value: (mat.transparent || mat.blending === T.AdditiveBlending) ? 1 : 0 };   // translucent layers keep their weight
          sh.fragmentShader = ACES_HEAD + fs.slice(0, i) + ACES_END + '\n' + fs.slice(i);
        };
      },
      set(f) { this._obc = f; }
    });
    proto.customProgramCacheKey = function () { return (this._obc || base).toString(); };
  }

  function installPBR(T, U) {
    const proto = T.MeshStandardMaterial.prototype;
    if (proto._cineInstalled) return; proto._cineInstalled = true;
    if (ACES_WANTED) installACES(T, U);
    proto.onBeforeCompile = function (shader) {
      if (this.userData && this.userData.legacy) return;
      shader.uniforms.uCineExp = U.exp;
      shader.fragmentShader = 'uniform float uCineExp;\n' + shader.fragmentShader.replace('#include <encodings_fragment>', PBR_OUT);
    };
    proto.customProgramCacheKey = function () { return (this.userData && this.userData.legacy) ? 'cine-legacy' : 'cine-pbr'; };
  }

  function atmosMaterial(T, col, power, gain) {
    const m = new T.ShaderMaterial({
      uniforms: { uCol: { value: new T.Color(col) }, uPow: { value: power }, uGain: { value: gain }, uA: { value: 1 } },
      vertexShader: 'varying vec3 vN; varying vec3 vP; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vP = -mv.xyz; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform vec3 uCol; uniform float uPow; uniform float uGain; uniform float uA; varying vec3 vN; varying vec3 vP;' +
        'void main(){ float f = pow(1.0 - clamp(dot(normalize(vN), normalize(vP)), 0.0, 1.0), uPow); gl_FragColor = vec4(uCol * f * uGain, f * uA); }',
      transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.FrontSide, fog: false
    });
    m.userData.atmos = true;
    return m;
  }

  /* planet ring: radial bands + gaps + a bright inner edge, additive so the bloom picks it up */
  function ringMaterial(T) {
    return new T.ShaderMaterial({
      uniforms: { uCol: { value: new T.Color(0xff5ad0) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: [
        'uniform vec3 uCol; varying vec3 vP;',
        'void main(){',
        '  float r = length(vP.xz); float u = (r / 31.4 - 0.72) / 0.28;',
        '  if (u < 0.0 || u > 1.0) discard;',
        '  float bands = 0.5 + 0.5 * sin(u * 46.0 + sin(u * 17.0) * 2.2);',
        '  float g1 = smoothstep(0.012, 0.05, abs(u - 0.30));',
        '  float g2 = smoothstep(0.012, 0.05, abs(u - 0.60));',
        '  float g3 = smoothstep(0.010, 0.04, abs(u - 0.85));',
        '  float edge = smoothstep(0.0, 0.06, u) * smoothstep(0.0, 0.08, 1.0 - u);',
        '  float a = edge * g1 * g2 * g3 * (0.16 + 0.30 * bands);',
        '  gl_FragColor = vec4(uCol * (0.30 + 0.85 * bands), a);',
        '}'
      ].join('\n'),
      transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false
    });
  }

  /* final grade: slight chromatic aberration, vignette, grain and a touch of contrast */
  const BLOOM_K = 0.6, BLOOM_TH = 1.8;   // bloom in linear light [TUNE]
  const GradeShader = {
    uniforms: { tDiffuse: { value: null }, uAces: { value: 0 }, uExp: { value: 1 }, uT: { value: 0 }, uVig: { value: 0.62 }, uCA: { value: 0.0016 }, uGrain: { value: 0.035 }, uTint: { value: [1, 1, 1] }, uShadow: { value: [0, 0, 0] }, uSat: { value: 1.0 }, uCon: { value: 1.045 }, uBlack: { value: 0.0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'uniform sampler2D tDiffuse; uniform float uT; uniform float uVig; uniform float uCA; uniform float uGrain; uniform vec3 uTint; uniform vec3 uShadow; uniform float uSat; uniform float uCon; uniform float uBlack; varying vec2 vUv;',
      'uniform float uAces; uniform float uExp;',
      'vec3 shown(vec3 c){ if (uAces < 0.5) return c; c = max(c, vec3(0.0)) * uExp;',
      '  vec3 t = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);',
      '  return mix(t * 12.92, 1.055 * pow(max(t, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, t)); }',
      'float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
      'void main(){',
      '  vec2 d = vUv - 0.5; float r2 = dot(d, d);',
      '  vec2 off = d * uCA * (0.35 + r2 * 2.2);',
      '  vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);',
      '  col = shown(col); if (uAces > 0.5) col = pow(col, vec3(1.08));',   // keep the blacks deep: light adds up more in linear
      '  float vig = 1.0 - uVig * smoothstep(0.12, 0.62, r2);',
      '  col *= vig;',
      '  col = max(col - uBlack, 0.0) / (1.0 - uBlack);',
      '  float lum = dot(col, vec3(0.299, 0.587, 0.114));',
      '  col = mix(vec3(lum), col, uSat) * uTint;',
      '  col += uShadow * (1.0 - smoothstep(0.0, 0.35, lum));',
      '  col = (col - 0.36) * uCon + 0.36;',
      '  col += (h(vUv * 1024.0 + fract(uT) * 37.0) - 0.5) * uGrain;',
      '  gl_FragColor = vec4(max(col, 0.0), 1.0);',
      '}'
    ].join('\n')
  };

  /* ---------------------------------------------------------------- instance */
  function create(res, P) {
    const T = root.THREE, R = res.renderer, scene = res.scene, camera = res.camera;
    const U = { aces: { value: 0 }, exp: { value: 1.0 }, rim: { value: new T.Color(0.35, 0.7, 1.0) } };
    const S = {
      res, ok: false, exposure: 1.0, emScale: 0.3, q: Q, towerKit: [], prox: null, kitH: [], mirSrc: null, mirN: -1,
      eng: { col: new T.Color(0.4, 0.9, 1.0), rear: 2.2, half: 0.7, y: 0.2, acc: 0 }
    };
    installPBR(T, U);
    S.rim = U.rim;   // Fresnel rim colour, set per song by worldlook.js

    /* sky + IBL: procedural fallback first (always valid), then the authored CC0 night sky replaces both when it loads */
    const skyTex = new T.CanvasTexture(skyCanvas(false)); skyTex.encoding = T.LinearEncoding; skyTex.anisotropy = 4;
    const sky = new T.Mesh(new T.SphereGeometry(600, 64, 32), new T.MeshBasicMaterial({ map: skyTex, side: T.BackSide, fog: false, depthWrite: false, toneMapped: false }));
    sky.renderOrder = -100; sky.frustumCulled = false; sky.userData.legacy = true; scene.add(sky); S.sky = sky; S.skyTex = skyTex;
    try {
      const iblTex = new T.CanvasTexture(skyCanvas(true)); iblTex.encoding = T.sRGBEncoding; iblTex.mapping = T.EquirectangularReflectionMapping;
      const pm = new T.PMREMGenerator(R); S.ibl = pm.fromEquirectangular(iblTex); pm.dispose(); iblTex.dispose();
      scene.environment = S.ibl.texture;
    } catch (e) { console.warn('cine IBL failed', e); }
    try {   // ships reflect a studio of their own, so they read whatever the sky is doing
      const c = mk(512, 256), x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 256);
      g.addColorStop(0, '#2a3350'); g.addColorStop(0.5, '#10162a'); g.addColorStop(1, '#1b1420'); x.fillStyle = g; x.fillRect(0, 0, 512, 256);
      [[256, 40, 150, 34, '255,246,235', 1], [60, 110, 50, 70, '80,210,255', 0.95], [450, 110, 50, 70, '255,90,190', 0.95], [256, 200, 200, 36, '255,170,90', 0.45]].forEach(b => {
        x.save(); x.translate(b[0], b[1]); x.scale(b[2], b[3]); const r = x.createRadialGradient(0, 0, 0, 0, 0, 1);
        r.addColorStop(0, 'rgba(' + b[4] + ',' + b[5] + ')'); r.addColorStop(0.6, 'rgba(' + b[4] + ',' + b[5] * 0.45 + ')'); r.addColorStop(1, 'rgba(' + b[4] + ',0)');
        x.fillStyle = r; x.fillRect(-1, -1, 2, 2); x.restore(); });
      const st = new T.CanvasTexture(c); st.encoding = T.sRGBEncoding; st.mapping = T.EquirectangularReflectionMapping;
      const pm2 = new T.PMREMGenerator(R); S.shipEnv = pm2.fromEquirectangular(st); pm2.dispose(); st.dispose();
    } catch (e) { console.warn('ship env failed', e); }
    S.loadSky = function () {
      if (S._skyTried || /[?&]sky=0\b/.test(qs)) return; S._skyTried = true;
      try {
        const applySky = function (t) {
          try {
            const img = t.image || t;                      // TextureLoader hands back a Texture; its .image is the decoded bitmap
            /* composite the CC0 HDRI with the procedural nebula + extra stars, so the sky has depth instead of a flat plate */
            const W = 2048, H = 1024, cv = mk(W, H), cx = cv.getContext('2d');
            cx.drawImage(img, 0, 0, W, H);
            /* deep-space grade: sink the horizon glow and the ground hemisphere of the HDRI, so the sky reads
               as space and the wet road reflects darkness instead of a bright horizon band */
            const hg = cx.createLinearGradient(0, H * 0.30, 0, H);
            hg.addColorStop(0.00, 'rgba(4,6,16,0)');
            hg.addColorStop(0.20, 'rgba(4,6,16,0.66)');
            hg.addColorStop(0.34, 'rgba(3,5,14,0.56)');
            hg.addColorStop(0.56, 'rgba(3,5,12,0.80)');
            hg.addColorStop(1.00, 'rgba(2,3,10,0.92)');
            cx.globalCompositeOperation = 'source-over'; cx.fillStyle = hg; cx.fillRect(0, 0, W, H);
            cx.globalCompositeOperation = 'lighter'; cx.drawImage(nebulaOverlay(W, H), 0, 0);
            const skyCv = new T.CanvasTexture(cv);
            skyCv.encoding = T.sRGBEncoding; skyCv.anisotropy = Math.min(8, R.capabilities.getMaxAnisotropy()); skyCv.wrapS = T.RepeatWrapping; skyCv.needsUpdate = true;
            const mat = sky.material; mat.map = skyCv; mat.needsUpdate = true;
            if (S.skyTex) { try { S.skyTex.dispose(); } catch (e) {} } S.skyTex = skyCv;
            const hdr = hdrFromSky(cv, T), pm = new T.PMREMGenerator(R), rt = pm.fromEquirectangular(hdr);
            pm.dispose(); hdr.dispose();
            if (S.ibl) { try { S.ibl.dispose(); } catch (e) {} }
            S.ibl = rt; scene.environment = rt.texture; S.skyImg = img;
          } catch (e) { console.warn('cine sky apply failed (procedural sky stays)', e); }
        };
        /* missing / offline HDRI: build the same sky (nebula, stars, HDR panels for reflections) over the procedural canvas */
        new T.TextureLoader().load(SKY_URL, applySky, undefined, function () { applySky({ image: skyCanvas(false) }); });
      } catch (e) { console.warn('cine sky load failed', e); }
    };
    S.loadSky();

    /* HDR composer with bloom */
    S._size = { w: 0, h: 0, pr: 1 };
    function buildComposer(w, h, pr) {
      if (S.q === 'low') return null;
      const hasF = R.extensions.has('EXT_color_buffer_float') || R.extensions.has('EXT_color_buffer_half_float') || R.capabilities.isWebGL2;
      const type = hasF ? T.HalfFloatType : T.UnsignedByteType, opt = { type, format: T.RGBAFormat, minFilter: T.LinearFilter, magFilter: T.LinearFilter };
      let rt;
      try { rt = new T.WebGLMultisampleRenderTarget(Math.max(2, w * pr | 0), Math.max(2, h * pr | 0), opt); rt.samples = S.q === 'high' ? 4 : 2; }
      catch (e) { rt = new T.WebGLRenderTarget(Math.max(2, w * pr | 0), Math.max(2, h * pr | 0), opt); }
      const comp = new T.EffectComposer(R, rt); comp.setPixelRatio(pr); comp.setSize(w, h);
      comp.addPass(new T.RenderPass(scene, camera));
      const bloom = new T.UnrealBloomPass(new T.Vector2(w * pr, h * pr), 0.5, 0.4, 1.3);
      { const hp = bloom.materialHighPassFilter; hp.fragmentShader = hp.fragmentShader.replace('vec4 texel = texture2D( tDiffuse, vUv );', 'vec4 texel = texture2D( tDiffuse, vUv ); if ( ! ( texel.r >= 0.0 && texel.r < 60000.0 && texel.g >= 0.0 && texel.g < 60000.0 && texel.b >= 0.0 && texel.b < 60000.0 ) ) texel = vec4( 0.0, 0.0, 0.0, 1.0 );'); hp.needsUpdate = true; }
      bloom.renderTargetBright.texture.type = type; bloom.renderTargetsHorizontal.concat(bloom.renderTargetsVertical).forEach(t => { t.texture.type = type; });
      comp.addPass(bloom);
      const grade = new T.ShaderPass(GradeShader); S.grade = grade; comp.addPass(grade);
      const out = new T.ShaderPass(T.CopyShader); out.renderToScreen = true; comp.addPass(out);
      /* post-processing materials must not be converted */
      [bloom.materialHighPassFilter, bloom.compositeMaterial, bloom.materialCopy, bloom.basic, grade.material, out.material, comp.copyPass && comp.copyPass.material]
        .concat(bloom.separableBlurMaterials).forEach(m => { if (m) m.userData.noAces = true; });
      S.acesOk = ACES_WANTED && type === T.HalfFloatType;
      if (S.acesOk) {
        /* linear light: brighter sources, so a higher threshold and a gentler strength. worldlook keeps setting the per-song value */
        let k = bloom.strength, th = bloom.threshold;
        Object.defineProperty(bloom, 'strength', { configurable: true, get: () => k * BLOOM_K, set: v => { k = v; } });
        Object.defineProperty(bloom, 'threshold', { configurable: true, get: () => Math.max(th, BLOOM_TH), set: v => { th = v; } });
      }
      S.bloom = bloom; return comp;
    }
    S.resize = function (w, h, pr) {
      S._size = { w, h, pr };
      if (S.comp) { try { S.comp.setPixelRatio(pr); S.comp.setSize(w, h); } catch (e) { console.warn('cine resize', e); } }
      S.skyUp && S.skyUp();
    };
    S.makeComp = function () {
      const z = R.getSize(new T.Vector2()), pr = R.getPixelRatio();
      try { S.comp = buildComposer(z.x, z.y, pr); S.ok = true; } catch (e) { console.warn('cine composer failed, plain render', e); S.comp = null; S.ok = false; }
      if (S.q === 'low') S.ok = false;                  // low: render3d draws directly (PBR still tone maps itself)
    };
    S.makeComp();
    S.render = function () {
      if (!S.comp) { R.render(scene, camera); return; }
      S.comp.render();
    };

    /* ---- per GLB: emissive strength from the json, planet atmospheres ---- */
    /* living skin: the vertex colour is a mask (r back, g extremities, b belly); veins and dots are computed in the shader, so they stay sharp up close */
    function bioSkin(scene) {
      const time = { get value() { return (performance.now() / 1000) % 1000; } };
      scene.traverse(n => {
        if (!n.isMesh || !n.geometry.attributes.color) return;
        n.geometry.computeBoundingSphere(); const rad = n.geometry.boundingSphere.radius || 1;
        const patch = m => {
          m.onBeforeCompile = sh => {
            sh.uniforms.uT = time; sh.uniforms.uR = { value: rad }; sh.uniforms.uCineExp = U.exp;
            sh.fragmentShader = 'uniform float uCineExp;\n' + sh.fragmentShader.replace('#include <encodings_fragment>', PBR_OUT);
            sh.vertexShader = 'varying vec3 vObj;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vObj = position;');
            sh.fragmentShader = 'uniform float uT, uR; varying vec3 vObj;\n' + sh.fragmentShader.replace('#include <color_fragment>', '')
              .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
              { vec3 q = vObj / uR * 9.0;
                float f = sin(q.x * 1.7 + sin(q.z * 2.3)) + sin(q.z * 1.9 + sin(q.y * 2.9)) + sin(q.y * 2.1 + sin(q.x * 1.3));
                float w = max(fwidth(f), 0.02), vein = 1.0 - smoothstep(0.06, 0.06 + w * 1.5, abs(f));
                vec3 c = fract(q * 1.6) - 0.5; float dw = max(fwidth(length(c)), 0.02), dot_ = 1.0 - smoothstep(0.16 - dw, 0.16 + dw, length(c));
                float wave = 0.55 + 0.45 * sin(length(vObj) / uR * 9.0 - uT * 2.4);
                diffuseColor.rgb *= 0.35 + 0.5 * vColor.b;
                totalEmissiveRadiance *= 0.25;
                totalEmissiveRadiance += vec3(0.05, 0.85, 1.0) * vein * (0.3 + vColor.r) * wave * 1.5
                  + vec3(1.0, 0.2, 0.8) * dot_ * vColor.r * 1.2 + vec3(0.45, 0.3, 1.0) * vColor.g * wave * 1.4;
                /* cheap subsurface: light that crosses the thin edges, stronger against the sun */
                vec3 V = normalize(vViewPosition), L = normalize((viewMatrix * vec4(-8.0, 14.0, 6.0, 0.0)).xyz);
                float thin = pow(1.0 - clamp(abs(dot(normal, V)), 0.0, 1.0), 1.6), back = pow(clamp(dot(V, -normalize(L + normal * 0.4)), 0.0, 1.0), 3.0);
                totalEmissiveRadiance += mix(vec3(0.05, 0.45, 0.9), vec3(0.9, 0.15, 0.55), vColor.r) * (thin * 0.55 + back * 0.9) * (0.8 + 0.2 * wave); }`);
          };
          m.customProgramCacheKey = () => 'cine-bio';
          m.extensions = { derivatives: true }; m.needsUpdate = true;
          m.clone = function () { const c = this.constructor.prototype.clone.call(this); patch(c); return c; };
          return m;
        };
        (Array.isArray(n.material) ? n.material : [n.material]).forEach(patch);
      });
    }
    /* Fresnel rim on the ships: separates them from the dark city */
    function rimLight(m) {
      m.onBeforeCompile = sh => {
        sh.uniforms.uCineExp = U.exp; sh.uniforms.uRim = U.rim;
        sh.fragmentShader = 'uniform float uCineExp; uniform vec3 uRim;\n' + sh.fragmentShader.replace('#include <encodings_fragment>', PBR_OUT)
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += uRim * pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 3.0) * 0.9;');
      };
      m.customProgramCacheKey = () => 'cine-rim';
      m.clone = function () { const c = this.constructor.prototype.clone.call(this); rimLight(c); return c; };
    }
    /* three r128 only reads the second UV set for AO: models that map every texture to TEXCOORD_1 were sampled with the wrong UVs */
    function fixUV2(g) {
      const J = g.parser && g.parser.json; if (!J || !J.materials) return;
      const uv1 = new Set(J.materials.filter(m => { const p = m.pbrMetallicRoughness || {}; return [p.baseColorTexture, m.normalTexture, m.emissiveTexture].some(t => t && t.texCoord === 1); }).map(m => m.name));
      if (!uv1.size) return;
      g.scene.traverse(n => {
        if (!n.isMesh || !n.material || !uv1.has(n.material.name) || !n.geometry.attributes.uv2) return;
        n.geometry = n.geometry.clone(); n.geometry.setAttribute('uv', n.geometry.attributes.uv2);
      });
    }
    S.onGLB = function (g, path) {
      try { fixUV2(g); } catch (e) { console.warn('uv fix', e); }
      if (/manta|shoal_fish|light_creature/.test(path)) try { bioSkin(g.scene); } catch (e) { console.warn('bio skin', e); }
      const J = g.parser && g.parser.json, str = {};
      if (J && J.materials) J.materials.forEach(m => { const e = m.extensions && m.extensions.KHR_materials_emissive_strength; if (e && e.emissiveStrength) str[m.name] = e.emissiveStrength; });
      const isShip = /\/ships\//.test(path);
      g.scene.traverse(n => {
        if (!n.isMesh) return;
        (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => {
          if (!m || !m.isMeshStandardMaterial) return;
          if (str[m.name] && m.emissive) m.emissiveIntensity = str[m.name] * S.emScale;
          if (/\/tower_0\d\.glb/.test(path)) {
            const isPlate = m.name === 'TWR_PLATE';
            m.metalness = isPlate ? 0.04 : Math.min(m.metalness, 0.22);
            m.roughness = isPlate ? 0.88 : m.roughness;
            m.color.multiplyScalar(isPlate ? 1.12 : 1.05);
            m.envMapIntensity = isPlate ? 0.42 : 1.2;      // the cladding must stay dark blue steel, not mirror the purple nebula
            m.emissiveIntensity *= isPlate ? 0.9 : 0.85;
          }
          if (isShip) { if (S.shipEnv) m.envMap = S.shipEnv.texture; m.envMapIntensity = 2.0; m.metalness = Math.min(m.metalness, 0.85); if (!m.transparent) rimLight(m); }
          if (/far_ring\.glb/.test(path)) {
            /* the huge distant ring is the city's landmark gate: dark lacquer rim glowing hot pink, dim hub */
            if (m.name === 'ENV_DARK_METAL') { m.color.setHex(0x2a0a20); m.emissive.setHex(0xd83cb8); m.emissiveIntensity = 0.62; m.metalness = 0.55; m.roughness = 0.45; m.envMapIntensity = 0.7; }
            else if (m.name === 'ENV_GLOW_CYAN') { m.color.setHex(0xff62d6); m.emissive.setHex(0xff62d6); m.emissiveIntensity = 1.05; }
            else if (m.name === 'ENV_GLOW_VIOLET') { m.emissiveIntensity = 0.22; }
          }
          if (/traffic_convoy\.glb/.test(path) && m.name === 'ENV_GLOW_AMBER') m.emissiveIntensity *= 0.5;
        });
        /* the planet ring ships as a flat violet annulus: replace it with banded additive neon */
        if (n.material && n.material.name === 'ENV_PLANET_RING') n.material = ringMaterial(T);
      });
      const a = /ringed_planet\.glb/.test(path) ? { r: 18.0, col: 0x7fa8ff, pow: 3.0, gain: 0.8 } : /\/moon\.glb/.test(path) ? { r: 16.0, col: 0x9fb8e0, pow: 4.0, gain: 0.55 } : null;
      if (a && !g.scene.userData.atmos) {
        const shell = new T.Mesh(new T.SphereGeometry(a.r * 1.045, 48, 24), atmosMaterial(T, a.col, a.pow, a.gain));
        shell.name = 'ATMOS'; shell.renderOrder = 3; shell.onBeforeRender = function (r_, s_, c_, g_, mat) { if (mat.uniforms) mat.uniforms.uA.value = mat.opacity; };
        g.scene.add(shell); g.scene.userData.atmos = true;
      }
    };

    /* ---- road: glossy plates under the existing glowing grid, plus the ship mirror ---- */
    S.attachRoad = function () {
      const tx = roadTextures(T);
      const mat = new T.MeshStandardMaterial({ color: 0x050913, metalness: 0.96, roughness: 0.92, roughnessMap: tx.rough, normalMap: tx.norm, normalScale: new T.Vector2(1.0, 1.0), transparent: true, opacity: 0.93, depthWrite: false, side: T.DoubleSide, fog: false, envMapIntensity: 1.6 });
      const mesh = new T.Mesh(res._ribbon.geometry, mat); mesh.renderOrder = -5; mesh.frustumCulled = false; mesh.position.y = -0.015;
      res.roadGroup.add(mesh); S.roadMesh = mesh;
      if (S.q !== 'low' && /mirror=1/.test(location.search)) {   // off: under a see-through road it read as the ship sunk in the track
        S.mirror = new T.Group(); S.mirror.scale.set(1, -1, 1); S.mirShip = new T.Group(); S.mirror.add(S.mirShip); S.mirror.visible = false; scene.add(S.mirror);
      }
      S.loadTowers();
      S.makeEngine();
    };

    /* ---- kit towers instead of boxes, plus dim additive reflections under the wet road ---- */
    S.loadTowers = function () {
      Promise.all([1, 2, 3, 4].map(i => res._load('profiles/hd/env/tower_0' + i + '.glb').then(sc => sc, () => null))).then(list => {
        let kit = list.filter(Boolean); if (!kit.length) return;
        if (root.TOWERKIT && !/towers=old/.test(location.search)) kit = root.TOWERKIT.create(T, kit);
        S.kitH = kit.map(sc => { const b = new T.Box3().setFromObject(sc); return b.max.y - b.min.y || 75; });
        S.towerKit = kit;
        /* additive mirror copies: a wet road only really reflects the lit windows, so the dark panels drop out */
        S.mirKit = S.mirror ? kit.map(sc => {
          const c = sc.clone(true);
          c.traverse(n => {
            if (!n.isMesh) return;
            n.material = Array.isArray(n.material) ? n.material.map(m => m.clone()) : n.material.clone();
            (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => {
              m.blending = T.AdditiveBlending; m.transparent = true; m.opacity = 0.24; m.depthWrite = false;
              m.emissiveIntensity = (m.emissiveIntensity || 1) * 0.85; m.color.multiplyScalar(0.18); m.envMapIntensity = 0;
            });
          });
          return c;
        }) : null;
        S.mirProx = { near: [] };
        const mkProx = (boxes, mir) => boxes.map((m, k) => {
          const g = new T.Group(); kit.forEach(src => { const c = src.clone(true); c.visible = false; g.add(c); }); g.visible = false; g.userData.v = -1; res.roadGroup.add(g);
          if (mir && S.mirKit) { const mg = new T.Group(); S.mirKit.forEach(src => { const c = src.clone(true); c.visible = false; mg.add(c); }); mg.visible = false; S.mirror.add(mg); mir.push(mg); }
          return g;
        });
        S.farBoxes = (res._far || []).map(o => o.m); S.prox = { near: mkProx(res._towers || [], S.mirProx.near), far: mkProx(S.farBoxes, null) };
      });
    };
    S.syncTowers = function () {
      if (!S.prox) return;
      const one = (boxes, prox, mir, always) => { for (let k = 0; k < boxes.length; k++) {
        const m = boxes[k], p = prox[k]; if (!p) continue;
        if (!always && !m.visible) { p.visible = false; if (mir && mir[k]) mir[k].visible = false; continue; }
        const id = always ? k : (m.userData.k | 0);          // far: fixed slot. near: the tower's own index along the song
        const v = (Math.imul(id + 1, 2654435761) >>> 16) % S.kitH.length;
        if (p.userData.v !== v) { p.userData.v = v; p.children.forEach((c, i) => { c.visible = i === v; }); if (mir && mir[k]) mir[k].children.forEach((c, i) => { c.visible = i === v; }); }
        p.rotation.y = (id * 1.7) % TAU;
        const H = m.scale.y, sc = H / S.kitH[v];
        p.visible = true; p.position.set(m.position.x, m.position.y - H / 2, m.position.z); p.scale.set(sc * 1.22, sc, sc * 1.22); m.visible = false;
        if (mir && mir[k]) { const q = mir[k]; q.visible = true; q.position.copy(p.position); q.rotation.copy(p.rotation); q.scale.copy(p.scale); }
      } };
      one(res._towers || [], S.prox.near, S.mirProx.near); one(S.farBoxes, S.prox.far, null, true);
    };

    /* ---- ship mirror (flipped copy seen through the semi-transparent road) ---- */
    S.syncMirror = function () {
      const m = S.mirror; if (!m) return;
      const sg = res.shipGroup, rig = sg && sg.children[0];
      if (!rig || !rig.children.length) { m.visible = false; return; }
      if (S.mirSrc !== rig || S.mirN !== rig.children.length) {
        while (S.mirShip.children.length) S.mirShip.remove(S.mirShip.children[0]);
        S.mirShip.add(rig.clone(true)); S.mirSrc = rig; S.mirN = rig.children.length;
        sg.updateMatrixWorld(true); const b = new T.Box3().setFromObject(rig);
        S.eng.rear = Math.max(0.5, b.max.z - sg.position.z); S.eng.half = Math.max(0.2, (b.max.x - b.min.x) * 0.16); S.eng.y = (b.min.y + b.max.y) / 2 - sg.position.y;
        let best = 0; rig.traverse(n => { if (n.isMesh && n.material && n.material.emissiveIntensity > best && n.material.emissive && n.material.emissive.getHex() !== 0) { best = n.material.emissiveIntensity; S.eng.col.copy(n.material.emissive); } });
        if (S.eng.mat) S.eng.mat.uniforms.uCol.value.copy(S.eng.col);
      }
      m.visible = sg.visible; S.mirShip.position.copy(sg.position); S.mirShip.rotation.copy(sg.rotation);
    };

    /* ---- engine FX live in enginefx.js ---- */
    S.makeEngine = function () {
      if (!root.ENGINEFX) { console.warn('enginefx.js not loaded'); return; }
      try { S.fx = root.ENGINEFX.create(T, res, R, scene, Z_PER_S); } catch (e) { console.warn('engine fx failed', e); }
    };
    S.engine = function (ctx) { if (S.fx) { try { S.fx.update(ctx); } catch (e) { console.warn('engine fx disabled', e); S.fx.group.visible = S.fx.points.visible = false; S.fx = null; } } };

    /* ---- per frame (called by render3d.js just before drawing) ---- */
    S.frame = function (ctx) {
      U.exp.value = S.exposure;
      U.aces.value = (S.acesOk && S.ok && S.comp) ? 1 : 0;
      if (S.grade) { S.grade.uniforms.uAces.value = U.aces.value; S.grade.uniforms.uExp.value = 1.0; }
      if (S.grade) S.grade.uniforms.uT.value = ctx.t;
      sky.position.copy(camera.position); sky.rotation.y = SKY_YAW + ctx.t * 0.003;
      if (root.WORLDLOOK) { try { root.WORLDLOOK.sync(res, S, ctx); } catch (e) { if (!S._wlErr) { S._wlErr = 1; console.warn('worldlook failed, default look', e); } } }
      S.syncTowers(); S.syncMirror(); S.engine(ctx);
      if (root.WEATHER && !S._wxErr) { try { if (!S.wx) S.wx = root.WEATHER.create(T, res, scene, Z_PER_S); S.wx.update(ctx); } catch (e) { S._wxErr = 1; console.warn('weather failed (game continues without it)', e); } }
      if (root.ROADFX && !S._rfErr) { try { if (!S.rf) S.rf = root.ROADFX.create(T, res, R, scene, camera, Z_PER_S);
        if (S.rf.setLinear) S.rf.setLinear(U.aces.value);
        S.rf.update(ctx, (S.wx ? S.wx.hidden : []).concat(S.fx ? [S.fx.group, S.fx.points] : [])); } catch (e) { S._rfErr = 1; console.warn('road fx failed (game continues without it)', e); } }
    };
    return S;
  }

  root.CINE3D = { wanted, create, mode: MODE, quality: Q };
})(typeof window !== 'undefined' ? window : this);
