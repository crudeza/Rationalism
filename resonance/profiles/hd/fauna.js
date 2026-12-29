/* RESONANCE fauna.js (fa-v1): criaturas propias de cada nivel, a los costados y por encima, avanzando en el sentido del
   viaje. Cry Me A Reverb medusas, Nueva Anormalidad bandadas, Ganimedes serpientes de hielo. ?fauna=0 las apaga. [TUNE] */
(function (root) {
  'use strict';
  const OFF = /[?&]fauna=0/.test(location.search);
  const EVERY = 12, SLOW = 0.3, FAR = 420;     // pulsos entre criaturas, velocidad relativa, distancia de aparicion
  const KIND = { 'cry-me-a-reverb': 'jelly', 'nueva-anormalidad': 'flock', 'ganimedes': 'serpent' };
  let pool = [], scene = null, world = null, dead = false;
  function build(T, kind) {
    const g = new T.Group();
    const mat = (C, color, opacity, add) => { const m = new C({ color, transparent: true, opacity, depthWrite: false, side: T.DoubleSide, blending: add ? T.AdditiveBlending : T.NormalBlending }); m.userData.legacy = true; m.userData.op = opacity; return m; };
    const u = g.userData = { kind, mats: [] };
    const M = (C, c, o, a) => { const m = mat(C, c, o, a); u.mats.push(m); return m; };
    if (kind === 'jelly') {
      u.bell = new T.Group(); g.add(u.bell);
      u.bell.add(new T.Mesh(new T.SphereGeometry(5, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), M(T.MeshBasicMaterial, 0x4a5cff, 0.4, true)));
      u.bell.add(new T.Mesh(new T.SphereGeometry(3, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), M(T.MeshBasicMaterial, 0xb06bff, 0.35, true)));
      const rim = new T.Mesh(new T.TorusGeometry(4.9, 0.12, 6, 40), M(T.MeshBasicMaterial, 0x9fb6ff, 0.8, true)); rim.rotation.x = Math.PI / 2; rim.position.y = -0.75; u.bell.add(rim);
      u.tails = []; for (let i = 0; i < 9; i++) { const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(new Float32Array(14 * 3), 3));
        const l = new T.Line(geo, M(T.LineBasicMaterial, i % 2 ? 0x7f8cff : 0xc58bff, 0.55, true)); l.frustumCulled = false; g.add(l); u.tails.push(l); }
    } else if (kind === 'flock') {
      const body = M(T.MeshBasicMaterial, 0xb8620f, 0.9, false), eye = M(T.MeshBasicMaterial, 0xff8a14, 0.9, true);
      u.birds = []; for (let i = 0; i < 22; i++) { const b = new T.Group(), w = [];
        [-1, 1].forEach(s => { const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(new Float32Array([0, 0, -0.7, s * 2.4, 0, 0.3, 0, 0, 0.6]), 3));
          const m = new T.Mesh(geo, body); b.add(m); w.push(m); });
        const e = new T.Mesh(new T.BoxGeometry(0.4, 0.4, 0.4), eye); e.position.z = -0.7; b.add(e);
        b.userData = { w, x: (i % 7 - 3) * 3.2 + (i % 3), y: (i % 4) * 1.8 + (i % 5) * 0.5, z: Math.abs(i % 7 - 3) * 3 + (i % 3) * 2.5 }; g.add(b); u.birds.push(b); }
    } else {
      const skin = M(T.MeshBasicMaterial, 0x5f8fb8, 0.55, false), glow = M(T.MeshBasicMaterial, 0x9fd0ff, 0.45, true);
      u.seg = []; for (let i = 0; i < 26; i++) { const r = 2.4 * (1 - i / 30), s = new T.Group();
        s.add(new T.Mesh(new T.OctahedronGeometry(r, 1), skin));
        const fin = new T.Mesh(new T.ConeGeometry(r * 0.14, r * 1.1, 4), glow); fin.position.y = r * 1.0; s.add(fin); g.add(s); u.seg.push(s); }
    }
    return g;
  }
  function animate(o, t, beatPhase) {
    const u = o.userData, p = Math.pow(1 - beatPhase, 2);
    if (u.kind === 'jelly') {
      u.bell.scale.set(1 + 0.16 * p, 1 - 0.14 * p, 1 + 0.16 * p);
      u.tails.forEach((l, i) => { const a = l.geometry.attributes.position.array, th = i / 9 * Math.PI * 2, r = 3.6 * (1 + 0.16 * p);
        for (let k = 0; k < 14; k++) { const w = Math.sin(t * 2.4 - k * 0.5 + i) * k * 0.14; a[k * 3] = Math.cos(th) * r * (1 - k * 0.04) + w; a[k * 3 + 1] = -0.8 - k * 0.95; a[k * 3 + 2] = Math.sin(th) * r * (1 - k * 0.04) + w * 0.5; }
        l.geometry.attributes.position.needsUpdate = true; });
    } else if (u.kind === 'flock') {
      u.birds.forEach((b, i) => { const d = b.userData; b.position.set(d.x + Math.sin(t * 1.3 + i) * 1.2, d.y + Math.sin(t * 2 + i * 0.7) * 0.8, d.z);
        const f = Math.sin(t * 9 + i * 1.7) * 0.7; d.w[0].rotation.z = -f; d.w[1].rotation.z = f; });
    } else {
      u.seg.forEach((s, i) => { s.position.set(Math.sin(t * 1.5 - i * 0.38) * 5 * Math.min(1, i / 8), Math.cos(t * 1.1 - i * 0.3) * 2.5, i * 2.6); s.rotation.z = Math.sin(t - i * 0.2) * 0.3; });
    }
  }
  root.FAUNA = {
    apply(res, t, cm, zps) {
      if (OFF || dead) return;
      const kind = KIND[cm.world];
      if (scene !== res.scene || world !== cm.world) {
        pool.forEach(o => { if (o.parent) o.parent.remove(o); }); pool = []; scene = res.scene; world = cm.world;
        if (kind) for (let i = 0; i < 4; i++) { const o = build(root.THREE, kind); o.visible = false; o.traverse(n => { n.frustumCulled = false; }); res.scene.add(o); pool.push(o); }
      }
      if (!kind) return;
      const beat = 60 / cm.bpm, per = EVERY * beat, v = zps * SLOW, air = root.FLIGHT ? root.FLIGHT.k(t) : 0;
      const ph = (((t - cm.startMark) / beat) % 1 + 1) % 1;
      let used = 0;
      for (let n = Math.floor((t - cm.startMark) / per); used < pool.length; n++) {
        const tau = cm.startMark + n * per, d = (tau - t) * v + 90;     // distancia por delante
        if (d > FAR) break;
        if (d < -20 || n < 0) continue;
        const o = pool[used++]; o.scale.setScalar(1.3); const side = n % 2 ? 1 : -1, c = res._c(t + Math.max(0, d) / zps, res._tmp);
        o.position.set(c.x - res._base.x + side * (13 + (n % 3) * 5), c.y - res._base.y + 23 + (n % 4) * 3 + air * 34, -d);
        animate(o, t + n * 1.7, ph);
        const a = Math.min(1, (FAR - d) / 250) * Math.min(1, (d + 20) / 60);
        o.userData.mats.forEach(m => { m.opacity = m.userData.op * a; });
        o.visible = a > 0.01;
      }
      for (let i = used; i < pool.length; i++) pool[i].visible = false;
    },
    fail(e) { dead = true; pool.forEach(o => { o.visible = false; }); console.warn('fauna failed (game continues)', e); }
  };
})(window);
