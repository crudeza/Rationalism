/* flight.js (fl-v2): tramo sin pista, vuelo en riel. Solo visual: no toca core.js, cue maps ni el juicio.
   Todo sale del tiempo de la canción. ?vuelo=0 lo apaga; ?vuelo=test lo corre al inicio en cualquier canción. */
(function (root) {
  const R = root.RES3D; if (!R || /[?&]vuelo=0/.test(location.search)) return;
  const TEST = /[?&]vuelo=test/.test(location.search), LAND = 1.8;
  // altura de las torres sobre la pista durante el vuelo (la pista queda unos 35 m debajo de la nave) [TUNE]
  const ABOVE = /[?&]torres=arriba/.test(location.search), TOP0 = ABOVE ? 4 : 30, TOPR = ABOVE ? 20 : 80;
  const WIN = { 'nueva-anormalidad': [199.958, 203.595, 232.688] }; // despegue, en vuelo, aterrizaje [TUNE]
  const ss = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  let W = 6;
  function win() {
    const cm = R._cm; if (!cm) return null;
    if (TEST) return [cm.startMark, cm.startMark + 3.6, cm.phrases[4].t0];
    return WIN[cm.world] || null;
  }
  function k(t) {
    const w = win(); if (!w || t <= w[0] || t >= w[2]) return 0;
    return Math.min(ss((t - w[0]) / (w[1] - w[0])), ss((w[2] - t) / LAND));
  }
  // el recorrido: curvas cada 2 frases y picadas cada 2 compases, sobre la curva de la pista
  const curve = R._c;
  R._c = function (tau, out) {
    curve.call(this, tau, out);
    const a = k(tau); if (!a) return out;
    const w = win(), bar = 240 / this._cm.bpm, p = 2 * Math.PI * (tau - w[1]);
    out.x += a * W * 1.4 * Math.sin(p / (8 * bar));
    out.y += a * W * 0.9 * Math.sin(p / (2 * bar));
    return out;
  };
  let guide = null; const N = 60, AHEAD = 4;
  function makeGuide() {
    guide = [-1, 1].map(side => {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
      const l = new THREE.Points(g, new THREE.PointsMaterial({ color: 0x9fd4ff, size: 0.45, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      l.frustumCulled = false; l.userData.side = side; R.cueGroup.add(l); return l;
    });
  }
  root.FLIGHT = {
    k,
    top: h => TOP0 + h * TOPR,
    apply(res, t) {
      const a = k(t), rib = res._ribbon; if (!rib) return;
      const pa = rib.geometry.attributes.position.array; W = Math.abs(pa[0] - pa[3]) / 2 || W;
      // al subir, la pista y la ciudad caen; la nave y los aros quedan en su lugar
      res.roadGroup.position.y = res.dirGroup.position.y = -a * W * 3;
      const hide = res.roadGroup.children.filter(o => o.geometry === rib.geometry)
        .concat(res._edgeL, res._edgeR, res._dash, res._beat, res._bar, res._pylons.map(p => p.m));
      for (const o of hide) {
        if (a > 0.95) { if (o.visible) { o.userData.fl = 1; o.visible = false; } }
        else if (o.userData.fl) { o.userData.fl = 0; o.visible = true; }
      }
      const D = res._dir; if (D && D.pool && a > 0.2) for (const id in D.pool) if (id.startsWith('ovh/')) for (const o of D.pool[id]) o.visible = false;
      // carteles de neón y hologramas: se abren hacia afuera y bajan para dejar libre el recorrido
      if (D && D.pool && a > 0) {
        const c = res._tmp;
        for (const id in D.pool) {
          if (!id.startsWith('neon/') && !id.startsWith('holo/')) continue;
          for (const o of D.pool[id]) {
            if (!o.visible) continue;
            res._c(t - o.position.z / res._zps, c);
            o.position.x += (o.position.x >= c.x - res._base.x ? 1 : -1) * a * W * 4;
            o.position.y -= a * W;
          }
        }
      }
      if (a > 0.2) res._pads.forEach(p => { p.mesh.visible = false; });
      if (res._ret) res._ret.position.y = Math.max(0.06, a * res.shipGroup.position.y * 0.5);
      if (!guide) { if (!a) return; makeGuide(); }
      for (const l of guide) {
        l.visible = a > 0.05; if (!l.visible) continue;
        l.material.opacity = 0.9 * a;
        const p = l.geometry.attributes.position, c = res._tmp, step = AHEAD / N;
        for (let i = 0; i < N; i++) {
          const u = i * step + step - (t % step), tau = t + u; res._c(tau, c);
          p.setXYZ(i, c.x - res._base.x + l.userData.side * W, c.y - res._base.y + 0.4, -u * res._zps);
        }
        p.needsUpdate = true;
      }
    }
  };
})(window);
