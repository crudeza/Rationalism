/* RESONANCE tunnel.js (tn-v1): tramos de arcos sobre la pista. Cada 16 compases hay 2 compases con un arco por pulso, asi
   la nave cruza uno en cada beat y ese arco se enciende. Una forma por cancion. Solo decoracion: ?arcos=0 lo apaga. [TUNE] */
(function (root) {
  'use strict';
  const OFF = /[?&]arcos=0/.test(location.search);
  const EVERY = 64, LEN = 8, FIRST = 16, AHEAD = 5, R = 18;   // pulsos, pulsos, pulsos, segundos, radio
  const LOOK = {
    'cry-me-a-reverb': { kind: 'arch', a: 0x3f6bff, b: 0xa347ff, body: 0x141a3a },
    'nueva-anormalidad': { kind: 'frame', a: 0xff8a14, b: 0x7fd62a, body: 0x2a1c12 },
    'ganimedes': { kind: 'hex', a: 0xa8d8ff, b: 0xffb454, body: 0x1b2a3a }
  };
  let pool = [], parent = null, world = null, dead = false;
  function rib(T, L) {
    const g = new T.Group();
    const mat = c => { const m = new T.MeshBasicMaterial({ color: c, transparent: true, fog: true }); m.userData.legacy = true; return m; };
    const body = mat(L.body), lamp = mat(L.a), alt = mat(L.b);
    const add = (geo, m, x, y, rz) => { const o = new T.Mesh(geo, m); o.position.set(x || 0, y || 0, 0); o.rotation.z = rz || 0; g.add(o); return o; };
    if (L.kind === 'arch') {             // arco redondo con filo de neon y cables colgando
      add(new T.TorusGeometry(R, 0.7, 6, 40, Math.PI), body);
      add(new T.TorusGeometry(R - 0.8, 0.16, 5, 40, Math.PI), lamp);
      [-9, -4, 6, 11].forEach((x, i) => { const top = Math.sqrt(R * R - x * x), h = 1.5 + (i % 3);
        add(new T.BoxGeometry(0.08, h, 0.08), body, x, top - h / 2); add(new T.BoxGeometry(0.3, 0.3, 0.3), alt, x, top - h); });
    } else if (L.kind === 'frame') {     // portico industrial: columnas, viga, canos y focos de sodio
      const w = R - 1, h = R - 2;
      [-1, 1].forEach(s => { add(new T.BoxGeometry(1.6, h + 3, 1.6), body, s * w, (h - 3) / 2); add(new T.BoxGeometry(0.2, h * 0.7, 0.2), alt, s * (w - 1), h * 0.45);
        add(new T.BoxGeometry(0.8, 9, 0.8), body, s * (w - 3), h - 3, s * 0.8); });
      add(new T.BoxGeometry(2 * w + 3, 1.6, 1.6), body, 0, h);
      add(new T.BoxGeometry(2 * w, 0.5, 0.5), body, 0, h + 1.8);
      [-8, 0, 8].forEach(x => add(new T.BoxGeometry(3, 0.35, 0.9), lamp, x, h - 1));
    } else {                             // anillo hexagonal de estacion, con agujas de hielo
      add(new T.TorusGeometry(R, 0.8, 4, 6, Math.PI), body);
      add(new T.TorusGeometry(R - 1, 0.18, 4, 6, Math.PI), lamp);
      for (let i = 1; i < 6; i++) { const a = i / 6 * Math.PI, x = Math.cos(a) * (R - 2.2), y = Math.sin(a) * (R - 2.2);
        add(new T.ConeGeometry(0.35, 2.6, 5), i % 2 ? lamp : alt, x, y, a + Math.PI / 2); }
    }
    g.userData = { lamp, alt, body, a: new T.Color(L.a), b: new T.Color(L.b) };
    return g;
  }
  root.TUNNEL = {
    apply(res, t, cm, zps) {
      if (OFF || dead) return;
      const L = LOOK[cm.world];
      if (parent !== res.scene || world !== cm.world) {
        pool.forEach(o => { if (o.parent) o.parent.remove(o); }); pool = []; parent = res.scene; world = cm.world;
        if (L) for (let i = 0; i < 16; i++) { const o = rib(root.THREE, L); o.visible = false; res.scene.add(o); pool.push(o); }
      }
      if (!L) return;
      const beat = 60 / cm.bpm, t0 = cm.startMark, air = root.FLIGHT ? root.FLIGHT.k(t) : 0;
      let used = 0;
      for (let n = Math.ceil((t - 0.15 - t0) / beat); used < pool.length && t0 + n * beat < t + AHEAD; n++) {
        const q = ((n - FIRST) % EVERY + EVERY) % EVERY, tau = t0 + n * beat;
        if (n < FIRST || q >= LEN || air > 0.98) continue;
        const c = res._c(tau, res._tmp), o = pool[used++];
        o.position.set(c.x - res._base.x, c.y - res._base.y, -(tau - t) * zps);
        const c2 = res._c(tau + 0.05, res._tmp2 || (res._tmp2 = res._tmp.clone())), c1x = o.position.x + res._base.x;
        o.rotation.y = -Math.atan2(c2.x - c1x, 0.05 * zps);
        const u = o.userData, hit = Math.max(0, 1 - Math.abs(tau - t) / 0.16);     // se enciende al cruzarlo
        const alpha = Math.min(1, (AHEAD - (tau - t)) / 1.5) * (1 - air);
        u.lamp.color.copy(u.a).multiplyScalar(0.55 + 1.3 * hit); u.alt.color.copy(u.b).multiplyScalar(0.55 + 1.3 * hit);
        u.lamp.opacity = u.alt.opacity = u.body.opacity = alpha;
        o.visible = alpha > 0.01;
      }
      for (let i = used; i < pool.length; i++) pool[i].visible = false;
    },
    fail(e) { dead = true; pool.forEach(o => { o.visible = false; }); console.warn('tunnel failed (game continues)', e); }
  };
})(window);
