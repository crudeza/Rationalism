/* RESONANCE cinematic.js (cn-v1): cinematic finish for the HD profile (visual upgrade, phase 3).
   Optional and isolated. render3d.js calls into it through a few hooks; if anything here throws, RES3D falls back
   to its plain render. URL switches:
     ?cine=0     off (compare with the old look)        ?cine=1   force on (also in the lite profile)
     ?grade=0   no colour grade pass (saturation / vignette)
     ?q=low      no bloom, no mirror (sky + PBR only)   ?q=med    bloom at 2x MSAA        ?q=high (default)
   What it does:
     - space skybox + image based lighting (PMREM) so metallic GLB parts have something to reflect
     - PBR materials do ACES + sRGB inside their own shader; legacy materials (gates, walls, ribbon...) are untouched
     - HDR render target + UnrealBloom (threshold 1.0): only emissive > 1 and overlapping additive glows bloom
     - KHR_materials_emissive_strength is read from the GLB json (three r128 ignores it)
     - Fresnel atmosphere shells on planets, kit towers instead of boxes, glossy road plates, ship mirror, engine trail */
(function (root) {
  'use strict';
  const qs = (typeof location !== 'undefined') ? location.search : '';
  const MODE = /[?&]cine=0\b/.test(qs) ? 0 : /[?&]cine=1\b/.test(qs) ? 2 : 1;
  const Q = (qs.match(/[?&]q=(low|med|high)\b/) || [])[1] || 'high';
  const GRADE_ON = !/[?&]grade=0\b/.test(qs);   // ?grade=0 turns the colour grade off (compare)
  let Z_PER_S = 150 / (2 * 1.6);          // overwritten in create() from RES3D._internals (render3d.js owns the world scale)
  const TAU = Math.PI * 2;
  const wanted = profile => MODE === 2 || (MODE === 1 && profile === 'hd');

  /* ---- small helpers ---- */
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

  /* ---- procedural space: skybox colours, and a copy with bright light panels used only for reflections ---- */
  function skyCanvas(withLights) {
    const W = 2048, H = 1024, c = mk(W, H), x = c.getContext('2d'), r = rng(20261217);
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#02030a'); g.addColorStop(0.3, '#050818'); g.addColorStop(0.45, '#0e1630'); g.addColorStop(0.5, '#16223f'); g.addColorStop(0.55, '#0e1630'); g.addColorStop(0.7, '#050818'); g.addColorStop(1, '#02030a');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.globalCompositeOperation = 'lighter';
    const pal = [[110, 70, 120], [50, 90, 140], [80, 70, 130], [40, 110, 120]];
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
      for (const [cx, cy, w, h, col] of [[300, 420, 340, 70, '205,220,245'], [1000, 400, 420, 110, '190,205,235'], [1650, 430, 320, 70, '205,220,245'], [700, 520, 280, 40, '255,225,190'], [1400, 330, 360, 100, '150,170,215']]) { panel(cx, cy, w, h, col); panel(cx - W, cy, w, h, col); panel(cx + W, cy, w, h, col); }
    }
    return c;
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
      const v = Math.max(0.04, Math.min(1, 0.06 + 0.2 * sm * sm + (h[y * N + x] < -0.2 ? 0.3 : 0) + 0.03 * r()));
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
    '  vec3 sr = mix(tm * 12.92, 1.055 * pow(tm, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, tm));',
    '  float mx = max(max(cc.r, cc.g), cc.b);',
    '  gl_FragColor.rgb = sr * (1.0 + 0.3 * max(mx - 1.0, 0.0));',
    '}'
  ].join('\n');

  /* PBR (MeshStandard/Physical) materials tone map and sRGB-encode themselves, and keep a >1 excess for the bloom.
     Materials flagged userData.legacy keep the old raw-colour path. Done once, on the prototype, so cloned materials get it too. */
  function installPBR(T, U) {
    const proto = T.MeshStandardMaterial.prototype;
    if (proto._cineInstalled) return; proto._cineInstalled = true;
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

  /* ---------------------------------------------------------------- instance */
  function create(res, P) {
    const T = root.THREE, R = res.renderer, scene = res.scene, camera = res.camera;
    const U = { exp: { value: 1.0 } };
    const S = {
      res, ok: false, exposure: 1.0, emScale: 0.4, roadMin: 0.60, roadMax: 0.97, grade: { sat: 0.80, vig: 0.28, teal: 0.05 }, q: Q, towerKit: [], prox: null, kitH: [], mirSrc: null, mirN: -1,
      eng: { col: new T.Color(0.4, 0.9, 1.0), rear: 2.2, half: 0.7, y: 0.2, acc: 0 }
    };
    if (res._internals && res._internals.Z_PER_S) Z_PER_S = res._internals.Z_PER_S;
    const SK = (res._internals && res._internals.SHIP_K) || 1, SPD = (res._internals && res._internals.SPEED_K) || 1;
    installPBR(T, U);

    /* sky + IBL */
    const skyTex = new T.CanvasTexture(skyCanvas(false)); skyTex.encoding = T.LinearEncoding; skyTex.anisotropy = 4;
    const sky = new T.Mesh(new T.SphereGeometry(600, 48, 24), new T.MeshBasicMaterial({ map: skyTex, side: T.BackSide, fog: false, depthWrite: false, toneMapped: false }));
    sky.renderOrder = -100; sky.frustumCulled = false; sky.userData.legacy = true; scene.add(sky); S.sky = sky;
    try {
      const iblTex = new T.CanvasTexture(skyCanvas(true)); iblTex.encoding = T.sRGBEncoding; iblTex.mapping = T.EquirectangularReflectionMapping;
      const pm = new T.PMREMGenerator(R); S.ibl = pm.fromEquirectangular(iblTex); pm.dispose(); iblTex.dispose();
      scene.environment = S.ibl.texture;
    } catch (e) { console.warn('cine IBL failed', e); }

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
      const bloom = new T.UnrealBloomPass(new T.Vector2(w * pr, h * pr), 0.42, 0.38, hasF ? 1.1 : 0.9);
      bloom.renderTargetBright.texture.type = type; bloom.renderTargetsHorizontal.concat(bloom.renderTargetsVertical).forEach(t => { t.texture.type = type; });
      comp.addPass(bloom);
      const out = GRADE_ON ? new T.ShaderPass({
        uniforms: { tDiffuse: { value: null }, uSat: { value: S.grade.sat }, uVig: { value: S.grade.vig }, uTeal: { value: S.grade.teal } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform sampler2D tDiffuse; uniform float uSat; uniform float uVig; uniform float uTeal; varying vec2 vUv;' +
          'void main(){ vec4 c = texture2D(tDiffuse, vUv); float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));' +
          ' vec3 col = mix(vec3(l), c.rgb, uSat);' +                                            // desaturate
          ' col += vec3(-0.4, 0.2, 0.6) * uTeal * (1.0 - smoothstep(0.0, 0.5, l));' +           // cool shadows
          ' vec2 d = vUv - 0.5; col *= 1.0 - uVig * smoothstep(0.25, 0.85, length(d) * 1.35);' + // vignette
          ' gl_FragColor = vec4(col, c.a); }'
      }) : new T.ShaderPass(T.CopyShader);
      out.renderToScreen = true; comp.addPass(out); S.gradePass = out;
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
    S.onGLB = function (g, path) {
      const J = g.parser && g.parser.json, str = {};
      if (J && J.materials) J.materials.forEach(m => { const e = m.extensions && m.extensions.KHR_materials_emissive_strength; if (e && e.emissiveStrength) str[m.name] = e.emissiveStrength; });
      g.scene.traverse(n => {
        if (!n.isMesh) return;
        (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => {
          if (!m || !m.isMeshStandardMaterial) return;
          if (str[m.name] && m.emissive) m.emissiveIntensity = str[m.name] * S.emScale;
          if (/\/tower_0\d\.glb/.test(path)) { m.metalness = Math.min(m.metalness, 0.35); m.color.multiplyScalar(1.8); m.envMapIntensity = 1.5; }
        });
      });
      const a = /ringed_planet\.glb/.test(path) ? { r: 18.0, col: 0x5fa8ff, pow: 3.2, gain: 1.15 } : /\/moon\.glb/.test(path) ? { r: 16.0, col: 0x9fb8e0, pow: 4.0, gain: 0.55 } : null;
      if (a && !g.scene.userData.atmos) {
        const shell = new T.Mesh(new T.SphereGeometry(a.r * 1.045, 48, 24), atmosMaterial(T, a.col, a.pow, a.gain));
        shell.name = 'ATMOS'; shell.renderOrder = 3; shell.onBeforeRender = function (r_, s_, c_, g_, mat) { if (mat.uniforms) mat.uniforms.uA.value = mat.opacity; };
        g.scene.add(shell); g.scene.userData.atmos = true;
      }
    };

    /* ---- road: glossy plates under the existing glowing grid, plus the ship mirror ---- */
    S.attachRoad = function () {
      const tx = roadTextures(T);
      const mat = new T.MeshStandardMaterial({ color: 0x0b1326, metalness: 0.95, roughness: 1.0, roughnessMap: tx.rough, normalMap: tx.norm, normalScale: new T.Vector2(0.35, 0.35), transparent: true, opacity: 0.97, depthWrite: false, side: T.DoubleSide, fog: true, envMapIntensity: 1.4 });
      /* mirror road: opacity follows Fresnel. Far / grazing road is an almost opaque mirror (0.97); road seen steeply (near the ship) keeps
         0.60 so the flipped ship underneath still shows through. [TUNE]: uRoadMin, uRoadMax */
      const baseOBC = T.MeshStandardMaterial.prototype.onBeforeCompile;
      mat.onBeforeCompile = function (shader) {
        baseOBC.call(this, shader);
        shader.uniforms.uRoadMin = { value: S.roadMin }; shader.uniforms.uRoadMax = { value: S.roadMax };
        shader.fragmentShader = 'uniform float uRoadMin; uniform float uRoadMax;\n' + shader.fragmentShader.replace('gl_FragColor = vec4( outgoingLight, diffuseColor.a );',
          'float rdF = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 3.0); gl_FragColor = vec4( outgoingLight, mix(uRoadMin, uRoadMax, rdF) );');
      };
      mat.customProgramCacheKey = function () { return 'cine-road'; };
      const mesh = new T.Mesh(res._ribbon.geometry, mat); mesh.renderOrder = -5; mesh.frustumCulled = false; mesh.position.y = -0.015;
      res.roadGroup.add(mesh); S.roadMesh = mesh;
      if (S.q !== 'low') {
        S.mirror = new T.Group(); S.mirror.scale.set(1, -1, 1); S.mirShip = new T.Group(); S.mirror.add(S.mirShip); S.mirror.visible = false; scene.add(S.mirror);
      }
      S.loadTowers();
      S.makeEngine();
    };

    /* ---- kit towers instead of boxes ---- */
    S.loadTowers = function () {
      Promise.all([1, 2, 3, 4].map(i => res._load('profiles/hd/env/tower_0' + i + '.glb').then(sc => sc, () => null))).then(list => {
        const kit = list.filter(Boolean); if (!kit.length) return;
        S.kitH = kit.map(sc => { const b = new T.Box3().setFromObject(sc); return b.max.y - b.min.y || 75; });
        S.kitHW = kit.map(sc => { const b = new T.Box3().setFromObject(sc); return Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2 || 5; });
        S.towerKit = kit;
        const mkProx = (boxes) => boxes.map((m, k) => { const g = new T.Group(); g.add(kit[k % kit.length].clone(true)); g.visible = false; g.userData.v = k % kit.length; g.rotation.y = (k * 1.7) % TAU; res.roadGroup.add(g); return g; });
        S.farBoxes = (res._far || []).map(o => o.m); S.prox = { near: mkProx(res._towers || []), far: mkProx(S.farBoxes) };
      });
    };
    S.syncTowers = function () {
      if (!S.prox) return;
      /* bh = half width of the box proxy per unit of its x scale. The kit tower keeps its proportions (uniform scale), so its real
         half width is kitHW * sc; push it sideways until its inner edge sits where the box's inner edge was (towers never reach the road). */
      const one = (boxes, prox, always, bh) => { for (let k = 0; k < boxes.length; k++) {
        const m = boxes[k], p = prox[k]; if (!p) continue;
        if (!always && !m.visible) { p.visible = false; continue; }
        const H = m.scale.y, sc = H / S.kitH[p.userData.v], ex = Math.max(0, S.kitHW[p.userData.v] * sc - bh * m.scale.x) * (m.userData.sd || 0);
        p.visible = true; p.position.set(m.position.x + ex, m.position.y - H / 2, m.position.z); p.scale.setScalar(sc); m.visible = false;
      } };
      one(res._towers || [], S.prox.near, false, 1.1); one(S.farBoxes, S.prox.far, true, 0.5);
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
        S.eng.rear = Math.max(0.5 * SK, b.max.z - sg.position.z); S.eng.half = Math.max(0.2 * SK, (b.max.x - b.min.x) * 0.16); S.eng.y = (b.min.y + b.max.y) / 2 - sg.position.y;
        let best = 0; rig.traverse(n => { if (n.isMesh && n.material && n.material.emissiveIntensity > best && n.material.emissive && n.material.emissive.getHex() !== 0) { best = n.material.emissiveIntensity; S.eng.col.copy(n.material.emissive); } });
        if (S.eng.mat) S.eng.mat.uniforms.uCol.value.copy(S.eng.col);
      }
      m.visible = sg.visible; S.mirShip.position.copy(sg.position); S.mirShip.rotation.copy(sg.rotation); S.mirShip.scale.copy(sg.scale);
    };

    /* ---- engine trail: additive soft points streaming back along the road ---- */
    S.makeEngine = function () {
      const N = 260, geo = new T.BufferGeometry();
      S.eng.pos = new Float32Array(N * 3); S.eng.life = new Float32Array(N).fill(1); S.eng.size = new Float32Array(N);
      S.eng.bt = new Float32Array(N).fill(-9); S.eng.b = new Float32Array(N * 3); S.eng.v = new Float32Array(N * 2); S.eng.i = 0; S.eng.N = N;
      geo.setAttribute('position', new T.BufferAttribute(S.eng.pos, 3)); geo.setAttribute('aLife', new T.BufferAttribute(S.eng.life, 1)); geo.setAttribute('aSize', new T.BufferAttribute(S.eng.size, 1));
      const mat = new T.ShaderMaterial({
        uniforms: { uCol: { value: S.eng.col.clone() }, uScale: { value: 1 } },
        vertexShader: 'attribute float aLife; attribute float aSize; uniform float uScale; varying float vL; void main(){ vL = aLife; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSize * (1.0 - aLife * 0.6) * uScale * (260.0 / max(1.0, -mv.z)); gl_Position = projectionMatrix * mv; }',
        fragmentShader: 'uniform vec3 uCol; varying float vL; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; float a = clamp(1.0 - r, 0.0, 1.0); a *= a; float k = pow(max(0.0, 1.0 - vL), 1.3); gl_FragColor = vec4(uCol * (1.5 + 3.0 * k) * a, a * k); }',
        transparent: true, blending: T.AdditiveBlending, depthWrite: false, fog: false
      });
      S.eng.mat = mat; const pts = new T.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = 6; scene.add(pts); S.eng.pts = pts;
    };
    S.engine = function (t, dt) {
      const e = S.eng, sg = res.shipGroup; if (!e.pts || !sg || !S.mirSrc) return;
      e.pts.visible = sg.visible;
      const L = Math.min(0.3, 0.4 / SPD); e.acc += dt * (33 / L);
      while (e.acc >= 1) { e.acc -= 1;
        const i = e.i = (e.i + 1) % e.N, o = [-1, 0, 1][(Math.random() * 3) | 0];
        e.b[i * 3] = sg.position.x + o * e.half; e.b[i * 3 + 1] = sg.position.y + e.y; e.b[i * 3 + 2] = e.rear;
        e.v[i * 2] = (Math.random() - 0.5) * 0.8 * SK; e.v[i * 2 + 1] = (Math.random() - 0.35) * 0.6 * SK; e.bt[i] = t; e.size[i] = (0.35 + Math.random() * 0.5) * SK;
      }
      for (let i = 0; i < e.N; i++) {
        const age = t - e.bt[i];
        if (age < 0 || age > L) { e.life[i] = 1; e.size[i] = 0; e.pos[i * 3 + 1] = -999; continue; }
        e.life[i] = age / L; e.pos[i * 3] = e.b[i * 3] + e.v[i * 2] * age; e.pos[i * 3 + 1] = e.b[i * 3 + 1] + e.v[i * 2 + 1] * age; e.pos[i * 3 + 2] = e.b[i * 3 + 2] + age * Z_PER_S * 0.82;
      }
      const g = e.pts.geometry; g.attributes.position.needsUpdate = true; g.attributes.aLife.needsUpdate = true; g.attributes.aSize.needsUpdate = true;
      e.mat.uniforms.uScale.value = Math.max(0.5, R.domElement.height / 720);
    };

    /* ---- per frame (called by render3d.js just before drawing) ---- */
    S.frame = function (ctx) {
      U.exp.value = S.exposure;
      sky.position.copy(camera.position); sky.rotation.y = ctx.t * 0.006;
      S.syncTowers(); S.syncMirror(); S.engine(ctx.t, Math.min(0.1, ctx.dt || 0.016));
    };
    return S;
  }

  root.CINE3D = { wanted, create, mode: MODE, quality: Q };
})(typeof window !== 'undefined' ? window : this);
