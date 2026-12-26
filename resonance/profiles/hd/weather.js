/* RESONANCE weather + ship contact shadow. One set per song:
   cry-me-a-reverb: rain, splashes, blue mist · nueva-anormalidad: embers and sodium smoke · ganimedes: wind-blown ice and cold mist.
   Particles move in the vertex shader (no per-particle CPU work). ?fx=0 turns the weather off; ?q=low halves it. */
(function (root) {
  'use strict';
  const QS = (typeof location !== 'undefined') ? location.search : '';
  const OFF = /[?&]fx=0\b/.test(QS), DENS = /[?&]q=low\b/.test(QS) ? 0.5 : 1;

  function canvasTex(T, size, draw) { const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size); return new T.CanvasTexture(c); }
  const radial = (stops) => (x, s) => { const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); stops.forEach(a => g.addColorStop(a[0], a[1])); x.fillStyle = g; x.fillRect(0, 0, s, s); };
  /* soft, lumpy cloud: many faint blobs that fade before the border */
  const cloud = (x, s) => {
    let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 70; i++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * s * 0.3, cx = s / 2 + Math.cos(a) * d, cy = s / 2 + Math.sin(a) * d * 0.6, rad = s * (0.07 + r() * 0.13);
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, rad); g.addColorStop(0, 'rgba(255,255,255,0.13)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
    }
  };

  /* particle volume in front of the camera: seed in 0..1, wrapped in a box, moved by uVel */
  const VOL = 'attribute vec3 seed; uniform float uT; uniform vec3 uVel, uBox, uOrg; uniform float uWob;' +
    'vec3 place(){ vec3 p = seed * uBox + uVel * uT * (0.75 + 0.5 * fract(seed.x * 17.3));' +
    ' p.x += sin(uT * 1.7 + seed.z * 40.0) * uWob; p = mod(p, uBox); return p + uOrg; }';
  const PT_FS = 'uniform vec3 uCol; uniform float uAlpha, uShape; varying float vA;' +
    'void main(){ vec2 q = gl_PointCoord - 0.5; float d = mix(length(q) * 2.0, (abs(q.x) + abs(q.y)) * 2.0, uShape);' +
    ' float a = clamp(1.0 - d, 0.0, 1.0); gl_FragColor = vec4(uCol, a * uAlpha * vA); }';

  function create(T, res, scene, zPerS) {
    const add = T.AdditiveBlending, mats = [];
    const vol = (vel, box, org, wob) => ({ uT: { value: 0 }, uVel: { value: new T.Vector3(...vel) }, uBox: { value: new T.Vector3(...box) }, uOrg: { value: new T.Vector3(...org) }, uWob: { value: wob || 0 } });
    const seeds = (n, per) => { const a = new Float32Array(n * per * 3); for (let i = 0; i < n; i++) { const s = [Math.random(), Math.random(), Math.random()]; for (let k = 0; k < per; k++) a.set(s, (i * per + k) * 3); } return a; };
    function geometry(n, per) {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(new Float32Array(n * per * 3), 3));
      g.setAttribute('seed', new T.BufferAttribute(seeds(n, per), 3));
      if (per === 2) { const e = new Float32Array(n * 2); for (let i = 0; i < n; i++) e[i * 2 + 1] = 1; g.setAttribute('end', new T.BufferAttribute(e, 1)); }
      return g;
    }
    function finish(obj) { obj.frustumCulled = false; obj.renderOrder = 4; mats.push(obj.material); return obj; }
    function points(n, col, alpha, size, shape, u) {
      const m = new T.ShaderMaterial({ uniforms: Object.assign(u, { uCol: { value: new T.Color(...col) }, uAlpha: { value: alpha }, uShape: { value: shape }, uSize: { value: size } }),
        vertexShader: VOL + 'uniform float uSize; varying float vA; void main(){ vec3 p = place(); vec4 mv = viewMatrix * vec4(p,1.0); vA = smoothstep(0.0, 12.0, -mv.z);' +
          ' gl_PointSize = clamp(uSize * (0.5 + fract(seed.y * 9.1)) * 500.0 / max(1.0, -mv.z), 1.0, 14.0); gl_Position = projectionMatrix * mv; }',
        fragmentShader: PT_FS, transparent: true, depthWrite: false, blending: add });
      return finish(new T.Points(geometry(Math.round(n * DENS), 1), m));
    }
    function streaks(n, col, alpha, len, u) {
      const m = new T.ShaderMaterial({ uniforms: Object.assign(u, { uCol: { value: new T.Color(...col) }, uAlpha: { value: alpha }, uLen: { value: len } }),
        vertexShader: VOL + 'attribute float end; uniform float uLen; varying float vA; void main(){ vec3 p = place() - normalize(uVel) * uLen * end;' +
          ' vec4 mv = viewMatrix * vec4(p,1.0); vA = (1.0 - end) * smoothstep(3.0, 16.0, -mv.z); gl_Position = projectionMatrix * mv; }',
        fragmentShader: 'uniform vec3 uCol; uniform float uAlpha; varying float vA; void main(){ gl_FragColor = vec4(uCol, uAlpha * vA); }',
        transparent: true, depthWrite: false, blending: add });
      return finish(new T.LineSegments(geometry(Math.round(n * DENS), 2), m));
    }
    /* rain rings on the road: they are born, grow and fade, and slide back with the road */
    function splashes(n, col) {
      const m = new T.ShaderMaterial({ uniforms: { uT: { value: 0 }, uCol: { value: new T.Color(...col) }, uV: { value: zPerS } },
        vertexShader: 'attribute vec3 seed; uniform float uT, uV; varying float vL; void main(){ float c = uT * (2.2 + seed.y) + seed.z * 7.0, l = fract(c), id = floor(c);' +
          ' float rx = fract(sin(id * 12.9 + seed.x * 78.2) * 437.5), rz = fract(sin(id * 4.7 + seed.y * 39.4) * 135.9); vL = l;' +
          ' vec3 p = vec3((rx - 0.5) * 22.0, 0.07, -rz * 60.0 + l * uV * 0.12); vec4 mv = viewMatrix * vec4(p,1.0);' +
          ' gl_PointSize = clamp((0.15 + l * 0.6) * 500.0 / max(1.0, -mv.z), 1.0, 22.0); gl_Position = projectionMatrix * mv; }',
        fragmentShader: 'uniform vec3 uCol; varying float vL; void main(){ vec2 q = (gl_PointCoord - 0.5) * vec2(2.0, 5.0); float r = length(q);' +
          ' float a = smoothstep(0.45, 0.75, r) * (1.0 - smoothstep(0.75, 1.0, r)); gl_FragColor = vec4(uCol, a * (1.0 - vL) * 0.55); }',
        transparent: true, depthWrite: false, blending: add });
      return finish(new T.Points(geometry(Math.round(n * DENS), 1), m));
    }
    const cloudTex = canvasTex(T, 256, cloud);
    /* mist banks: soft sprites low on both sides of the road, scrolling towards the camera */
    function mist(n, col, alpha, additive, rise) {
      const g = new T.Group(), list = [], L = 220;
      for (let i = 0; i < Math.round(n * DENS); i++) {
        const s = new T.Sprite(new T.SpriteMaterial({ map: cloudTex, color: new T.Color(...col), transparent: true, opacity: 0, depthWrite: false, fog: false, blending: additive ? add : T.NormalBlending }));
        const side = i % 2 ? 1 : -1, w = 24 + Math.random() * 26;
        s.scale.set(w, w * 0.45, 1); s.renderOrder = 3;
        list.push({ s, x: side * (13 + Math.random() * 24), y: Math.random() * (rise || 4), z: Math.random() * L, v: 0.2 + Math.random() * 0.2 }); g.add(s);
      }
      g.userData.step = t => list.forEach(b => {
        const d = L - ((b.z + t * zPerS * b.v) % L);   // distance ahead of the ship
        b.s.position.set(b.x, b.y, 14 - d);
        b.s.material.opacity = alpha * Math.min(1, (L - d) / 50) * Math.min(1, d / 40);
      });
      return g;
    }

    const SETS = {
      'cry-me-a-reverb': () => [
        streaks(1700, [0.55, 0.72, 1.0], 0.55, 3.4, vol([-3, -48, zPerS * 0.3], [70, 34, 130], [-35, 0, -115])),
        splashes(130, [0.55, 0.72, 1.0]),
        mist(26, [0.10, 0.18, 0.62], 0.34, true)
      ],
      'nueva-anormalidad': () => [
        points(520, [1.0, 0.45, 0.08], 1.0, 0.3, 0, vol([1.5, 5, zPerS * 0.16], [70, 26, 130], [-35, 0, -115], 1.2)),
        points(110, [0.55, 1.0, 0.15], 0.75, 0.22, 0, vol([-1, 3, zPerS * 0.12], [60, 20, 120], [-30, 0, -105], 1.8)),
        mist(32, [0.36, 0.18, 0.06], 0.5, false, 9)
      ],
      'ganimedes': () => [
        points(900, [0.75, 0.92, 1.0], 0.95, 0.28, 1, vol([9, -2.5, zPerS * 0.28], [80, 30, 130], [-40, 0, -115], 0.8)),
        streaks(320, [0.65, 0.86, 1.0], 0.42, 6.0, vol([28, -1, zPerS * 0.35], [90, 22, 130], [-45, 0, -115])),
        points(90, [1.0, 0.72, 0.35], 0.7, 0.24, 1, vol([7, -1.5, zPerS * 0.2], [60, 24, 110], [-30, 0, -95], 1)),
        mist(30, [0.26, 0.36, 0.52], 0.42, true)
      ]
    };

    /* ship: soft contact shadow cast away from the sun (-8,14,6), plus a faint pool of engine light so it reads on the dark road */
    const disc = canvasTex(T, 128, radial([[0, 'rgba(255,255,255,1)'], [0.5, 'rgba(255,255,255,0.7)'], [1, 'rgba(255,255,255,0)']]));
    const flat = (color, blending, order) => {
      const m = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: disc, color, transparent: true, depthWrite: false, fog: false, blending }));
      m.rotation.x = -Math.PI / 2; m.renderOrder = order; m.visible = false; scene.add(m); return m;
    };
    const glow = flat(0x2a5cff, add, 1), shadow = flat(0x000000, T.NormalBlending, 2);
    const box = new T.Box3(), size = new T.Vector3();
    let world = '', live = [], W = 0, D = 0, frames = 0;
    function swap(id) {
      live.forEach(o => { scene.remove(o); o.traverse(n => { if (n.geometry && !n.isSprite) n.geometry.dispose(); if (n.material) n.material.dispose(); }); });
      mats.length = 0; world = id;
      live = (!OFF && SETS[id]) ? SETS[id]() : [];
      live.forEach(o => scene.add(o));
      glow.material.color.set(id === 'nueva-anormalidad' ? 0xff7a14 : id === 'ganimedes' ? 0x7fb8ff : 0x2a5cff);
    }
    function update(ctx) {
      const id = (ctx.cm && ctx.cm.world) || '';
      if (id !== world) swap(id);
      const t = ctx.t;
      live.forEach(o => { if (o.userData.step) o.userData.step(t); else if (o.material.uniforms) o.material.uniforms.uT.value = t; });
      const s = res.shipGroup;
      if (!s || !s.visible || !s.children.length) { glow.visible = shadow.visible = false; return; }
      if (frames++ % 60 === 0 && Math.abs(ctx.run.roll) < 0.05) { box.setFromObject(s); box.getSize(size); if (size.x > 0.5) { W = size.x; D = size.z; } }
      if (!W) return;
      const h = Math.max(0.1, s.position.y), fade = Math.max(0.2, 1 - h / 9);
      shadow.visible = glow.visible = true;
      shadow.position.set(s.position.x + h * 0.57, 0.09, s.position.z - h * 0.43);
      shadow.scale.set(W * (1.05 + h * 0.06) * Math.max(0.35, Math.abs(Math.cos(ctx.run.roll))), D * 0.95, 1);
      shadow.material.opacity = 0.85 * fade;
      glow.position.set(s.position.x, 0.08, s.position.z);
      glow.scale.set(W * 2.1, D * 1.7, 1); glow.material.opacity = 0.34 * fade;
    }
    return { update, get parts() { return live; }, get hidden() { return live.concat([glow, shadow]); } };
  }
  root.WEATHER = { create };
})(typeof window !== 'undefined' ? window : this);
