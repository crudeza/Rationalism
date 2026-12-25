/* RESONANCE engine FX: nozzle core, halo, plume, electric arcs and sparks. Positions are the real nozzles of each engine part. */
(function (root) {
  'use strict';
  // nozzle centres in the ship's glTF axes (x, up, -rear), radius r
  const ENGINES = {
    1: { col: [0.50, 1.00, 0.10], noz: [[-1.55, 0.0, -5.06, 0.30], [1.55, 0.0, -5.06, 0.30]] },
    2: { col: [0.48, 0.22, 1.00], noz: [[0.0, 0.3, -4.55, 0.34]] },
    3: { col: [1.00, 0.16, 0.42], noz: [[0.0, 0.2, -4.14, 0.42]] }
  };
  function glowTexture(T) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,255,255,0.75)'); g.addColorStop(0.45, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new T.CanvasTexture(c);
  }
  const PLUME_VS = 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }';
  const PLUME_FS = 'uniform vec3 uCol; uniform float uT, uGain, uPulse; varying vec2 vUv; varying vec3 vN; varying vec3 vV;' +
    'void main(){ float y = vUv.y; float n = 0.5 + 0.5 * sin(vUv.x * 37.7 + sin(y * 19.0 - uT * 31.0) * 2.0) * sin(y * 43.0 - uT * 47.0 + vUv.x * 12.6);' +
    ' float soft = 0.35 + 0.65 * pow(abs(dot(normalize(vN), normalize(vV))), 1.6); float a = pow(max(0.0, 1.0 - y), 1.7) * (0.55 + 0.45 * n) * soft;' +
    ' vec3 c = mix(vec3(1.0), uCol, smoothstep(0.0, 0.35, y)); gl_FragColor = vec4(c * uGain * (1.0 + 0.6 * uPulse), a); }';
  const PT_VS = 'attribute float aLife; attribute float aSize; attribute vec3 aCol; uniform float uScale; varying float vL; varying vec3 vC; void main(){ vL = aLife; vC = aCol; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = aSize * (1.0 - aLife * 0.6) * uScale * (900.0 / max(1.0, -mv.z)); gl_Position = projectionMatrix * mv; }';
  const PT_FS = 'varying float vL; varying vec3 vC; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; float a = clamp(1.0 - r, 0.0, 1.0); a *= a; float k = pow(max(0.0, 1.0 - vL), 1.2); gl_FragColor = vec4(vC * (1.4 + 2.6 * k) * a, a * k); }';

  function create(T, res, renderer, scene, zPerS) {
    const tex = glowTexture(T), add = T.AdditiveBlending, N = 700, ARC = 10;
    const group = new T.Group(); group.matrixAutoUpdate = false; scene.add(group);
    const light = new T.PointLight(0xffffff, 0, 9, 2); scene.add(light);
    // sparks (world space)
    const geo = new T.BufferGeometry(), P = new Float32Array(N * 3), LIFE = new Float32Array(N).fill(1), SIZE = new Float32Array(N), COL = new Float32Array(N * 3);
    const born = new Float32Array(N).fill(-9), from = new Float32Array(N * 3), spin = new Float32Array(N * 3), dur = new Float32Array(N).fill(0.4);
    [['position', P, 3], ['aLife', LIFE, 1], ['aSize', SIZE, 1], ['aCol', COL, 3]].forEach(a => geo.setAttribute(a[0], new T.BufferAttribute(a[1], a[2])));
    const pmat = new T.ShaderMaterial({ uniforms: { uScale: { value: 1 } }, vertexShader: PT_VS, fragmentShader: PT_FS, transparent: true, blending: add, depthWrite: false, fog: false });
    const pts = new T.Points(geo, pmat); pts.frustumCulled = false; pts.renderOrder = 7; scene.add(pts);
    let rig = null, key = '', nozzles = [], head = 0, acc = 0, arcClock = 0;
    const v = new T.Vector3();

    function sprite(col, gain) {
      const m = new T.SpriteMaterial({ map: tex, color: new T.Color(col[0], col[1], col[2]).multiplyScalar(gain), transparent: true, blending: add, depthWrite: false, fog: false });
      const s = new T.Sprite(m); s.renderOrder = 6; return s;
    }
    function plume(r, len, col, gain) {
      const g = new T.CylinderGeometry(r * 0.08, r, len, 24, 12, true); g.translate(0, len / 2, 0); g.rotateX(-Math.PI / 2);
      const m = new T.ShaderMaterial({ uniforms: { uCol: { value: new T.Color(col[0], col[1], col[2]) }, uT: { value: 0 }, uGain: { value: gain }, uPulse: { value: 0 } },
        vertexShader: PLUME_VS, fragmentShader: PLUME_FS, transparent: true, blending: add, depthWrite: false, side: T.DoubleSide, fog: false });
      const o = new T.Mesh(g, m); o.renderOrder = 5; o.frustumCulled = false; return o;
    }
    function build(ids) {
      while (group.children.length) { const c = group.children[0]; group.remove(c); if (c.material) c.material.dispose(); if (c.geometry && !c.isSprite) c.geometry.dispose(); }
      nozzles = [];
      ids.forEach(id => ENGINES[id].noz.forEach(n => {
        const col = ENGINES[id].col, r = n[3], z = { p: new T.Vector3(n[0], n[1], n[2]), r, col };
        z.core = sprite([0.5 + col[0] * 0.5, 0.5 + col[1] * 0.5, 0.5 + col[2] * 0.5], 1.6);
        z.halo = sprite(col, 0.75);
        z.outer = plume(r * 1.25, r * 16.0, col, 1.3);
        z.inner = plume(r * 0.65, r * 9.0, col, 2.6);
        const ag = new T.BufferGeometry(); z.arc = new Float32Array(ARC * 3 * 2 * 3); ag.setAttribute('position', new T.BufferAttribute(z.arc, 3));
        z.arcs = new T.LineSegments(ag, new T.LineBasicMaterial({ color: new T.Color(col[0], col[1], col[2]).multiplyScalar(2.4), transparent: true, blending: add, depthWrite: false, fog: false }));
        z.arcs.frustumCulled = false; z.arcs.renderOrder = 6;
        [z.core, z.halo, z.outer, z.inner].forEach(o => o.position.copy(z.p));
        group.add(z.halo, z.outer, z.inner, z.core, z.arcs); nozzles.push(z);
      }));
    }
    /* three jagged bolts of ARC segments that leave the nozzle rim and curl backwards */
    function jitterArcs(z) {
      const a = z.arc; let k = 0;
      for (let b = 0; b < 3; b++) {
        let th = Math.random() * 6.283, x = z.p.x + Math.cos(th) * z.r, y = z.p.y + Math.sin(th) * z.r, zz = z.p.z;
        for (let s = 0; s < ARC * 2; s++) {
          if (k >= a.length) break;
          th += (Math.random() - 0.5) * 1.3; const rad = z.r * (1.0 + Math.sin(s / (ARC * 2) * 3.14) * 0.9 + (Math.random() - 0.5) * 0.5);
          const nx = z.p.x + Math.cos(th) * rad, ny = z.p.y + Math.sin(th) * rad, nz = zz - z.r * 0.22;
          if (s % 2 === 0) { a[k++] = x; a[k++] = y; a[k++] = zz; a[k++] = nx; a[k++] = ny; a[k++] = nz; }
          x = nx; y = ny; zz = nz;
        }
      }
      z.arcs.geometry.attributes.position.needsUpdate = true;
    }
    function update(ctx) {
      const sg = res.shipGroup, r = sg && sg.children[0];
      if (!r || !r.children.length) { group.visible = pts.visible = false; light.intensity = 0; return; }
      if (r !== rig || r.children.length + ':' !== key.slice(0, key.indexOf(':') + 1)) {
        const ids = []; r.traverse(n => { const m = /^ENGINE_0([123])/.exec(n.name); if (m && ids.indexOf(+m[1]) < 0) ids.push(+m[1]); });
        if (ids.length) { rig = r; key = r.children.length + ':' + ids.join(); build(ids); }
      }
      group.visible = pts.visible = sg.visible;
      if (!nozzles.length || !sg.visible) { light.intensity = 0; return; }
      r.updateWorldMatrix(true, false); group.matrix.copy(r.matrixWorld); group.matrixWorldNeedsUpdate = true;
      const t = ctx.t, dt = Math.min(0.1, ctx.dt || 0.016), cm = ctx.cm || {};
      const beat = ((t - (cm.beatOffset || 0)) * (cm.bpm || 130)) / 60, pulse = Math.exp(-(beat - Math.floor(beat)) * 5);
      const k = r.matrixWorld.getMaxScaleOnAxis(); light.distance = 9 * k;
      const flick = 0.92 + 0.08 * Math.sin(t * 53) * Math.sin(t * 31);
      arcClock -= dt; const rearc = arcClock <= 0; if (rearc) arcClock = 0.05;
      nozzles.forEach(z => {
        const c = z.r * (2.6 + 0.5 * pulse) * flick, h = z.r * (7.5 + 3.5 * pulse);
        z.core.scale.set(c, c, 1); z.halo.scale.set(h, h, 1);
        [z.outer, z.inner].forEach(o => { o.material.uniforms.uT.value = t; o.material.uniforms.uPulse.value = pulse; o.scale.set(1, 1, flick * (1 + 0.25 * pulse)); });
        if (rearc) { jitterArcs(z); z.arcs.visible = Math.random() < 0.55 + 0.45 * pulse; }
      });
      acc += dt * 320;
      while (acc >= 1) {
        acc -= 1; const i = head = (head + 1) % N, z = nozzles[(Math.random() * nozzles.length) | 0], th = Math.random() * 6.283, rr = Math.random() * z.r;
        v.set(z.p.x + Math.cos(th) * rr, z.p.y + Math.sin(th) * rr, z.p.z).applyMatrix4(r.matrixWorld);
        from[i * 3] = v.x; from[i * 3 + 1] = v.y; from[i * 3 + 2] = v.z;
        spin[i * 3] = th; spin[i * 3 + 1] = (Math.random() < 0.5 ? -1 : 1) * (9 + Math.random() * 9); spin[i * 3 + 2] = k * (0.12 + Math.random() * 0.5);
        born[i] = t; dur[i] = 0.25 + Math.random() * 0.4; SIZE[i] = k * (Math.random() < 0.07 ? 0.7 : 0.14 + Math.random() * 0.22);
        for (let j = 0; j < 3; j++) COL[i * 3 + j] = z.col[j];
      }
      for (let i = 0; i < N; i++) {
        const age = t - born[i];
        if (age < 0 || age > dur[i]) { LIFE[i] = 1; P[i * 3 + 1] = -999; continue; }
        const u = age / dur[i], a = spin[i * 3] + spin[i * 3 + 1] * age, w = spin[i * 3 + 2] * Math.sin(u * 3.14);   // curved, magnetic paths
        LIFE[i] = u; P[i * 3] = from[i * 3] + Math.cos(a) * w; P[i * 3 + 1] = from[i * 3 + 1] + Math.sin(a) * w; P[i * 3 + 2] = from[i * 3 + 2] + age * zPerS * 0.16;
      }
      ['position', 'aLife', 'aSize', 'aCol'].forEach(n => { geo.attributes[n].needsUpdate = true; });
      pmat.uniforms.uScale.value = Math.max(0.5, renderer.domElement.height / 720);
      const z0 = nozzles[0]; v.set(0, z0.p.y + 0.6, z0.p.z - 0.8).applyMatrix4(r.matrixWorld);
      light.position.copy(v); light.color.setRGB(z0.col[0], z0.col[1], z0.col[2]); light.intensity = 1.6 + 1.6 * pulse;
    }
    return { update, group, points: pts, get count() { return nozzles.length; } };
  }
  root.ENGINEFX = { create };
})(typeof window !== 'undefined' ? window : this);
