/* RESONANCE aura.js (au-v1): campo magnetico y descargas alrededor de la nave, con el color del nivel. Crece con el nivel
   de la escalera y late en cada pulso. Solo decoracion: ?aura=0 lo apaga. [TUNE] */
(function (root) {
  'use strict';
  const OFF = /[?&]aura=0/.test(location.search) || (/modo=carriles/.test(location.search) && !/[?&]aura=1/.test(location.search));
  const COL = { 'cry-me-a-reverb': [0x6f8cff, 0xc070ff], 'nueva-anormalidad': [0xffa030, 0x9dff3a], 'ganimedes': [0xbfe6ff, 0xffc070] };
  const ARCS = 9, SEG = 7, LOOPS = 4, PTS = 48;
  let S = null, dead = false;
  function make(T, res) {
    const g = new T.Group(); g.matrixAutoUpdate = false; res.scene.add(g);
    const mat = (C, o) => { const m = new C(Object.assign({ transparent: true, blending: T.AdditiveBlending, depthWrite: false, fog: false }, o)); m.userData.legacy = true; return m; };
    // tamano de la nave en sus propios ejes
    res.shipGroup.updateWorldMatrix(true, true);
    const inv = res.shipGroup.matrixWorld.clone().invert(), box = new T.Box3(), v = new T.Box3();
    res.shipGroup.traverse(n => { if (n.isMesh) { if (!n.geometry.boundingBox) n.geometry.computeBoundingBox(); box.union(v.copy(n.geometry.boundingBox).applyMatrix4(n.matrixWorld).applyMatrix4(inv)); } });
    if (box.isEmpty()) { res.scene.remove(g); return null; }
    const c = box.getCenter(new T.Vector3()), h = box.getSize(new T.Vector3()).multiplyScalar(0.5);
    const ageo = new T.BufferGeometry(); ageo.setAttribute('position', new T.BufferAttribute(new Float32Array(ARCS * SEG * 6), 3));
    const arcs = new T.LineSegments(ageo, mat(T.LineBasicMaterial)); arcs.frustumCulled = false; g.add(arcs);
    const loops = [];
    for (let i = 0; i < LOOPS; i++) {                 // lineas de campo: elipses que salen de la trompa y vuelven por la cola
      const s = i % 2 ? 1 : -1, tilt = (i < 2 ? 0.25 : -0.45), p = [];
      for (let k = 0; k <= PTS; k++) { const a = k / PTS * Math.PI * 2, r = h.x * 1.35 * (1 - Math.cos(a)) * 0.5;
        p.push(new T.Vector3(c.x + s * r * Math.cos(tilt), c.y + r * Math.sin(tilt) * 1.6, c.z + h.z * 1.15 * Math.sin(a))); }
      const line = new T.Line(new T.BufferGeometry().setFromPoints(p), mat(T.LineBasicMaterial)); line.frustumCulled = false; g.add(line); loops.push({ line, p });
    }
    const sgeo = new T.BufferGeometry(); sgeo.setAttribute('position', new T.BufferAttribute(new Float32Array(LOOPS * 3 * 3), 3));
    const cv = document.createElement('canvas'); cv.width = cv.height = 32; const x = cv.getContext('2d'), gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
    const sparks = new T.Points(sgeo, mat(T.PointsMaterial, { size: 0.45, sizeAttenuation: true, map: new T.CanvasTexture(cv) })); sparks.frustumCulled = false; g.add(sparks);
    return { g, arcs, loops, sparks, c, h, scene: res.scene, last: -1 };
  }
  root.AURA = {
    apply(res, t, cm, run) {
      if (OFF || dead || !res._shipReady) return;
      if (!S || S.scene !== res.scene) S = make(root.THREE, res);
      if (!S) return;
      const P = COL[cm.world] || COL['ganimedes'], beat = 60 / cm.bpm, ph = (((t - cm.startMark) / beat) % 1 + 1) % 1;
      const lv = run.ladder ? run.ladder.level : 2, pulse = Math.pow(1 - ph, 3), k = 0.55 + 0.11 * lv;
      S.g.matrix.copy(res.shipGroup.matrixWorld); S.g.matrixWorldNeedsUpdate = true;
      const step = Math.floor(t * 18);
      if (step !== S.last) {                            // descargas: se redibujan 18 veces por segundo
        S.last = step; const a = S.arcs.geometry.attributes.position.array; let j = 0;
        const rnd = () => Math.random() - 0.5, pick = () => [S.c.x + rnd() * 2.1 * S.h.x, S.c.y + rnd() * 1.6 * S.h.y, S.c.z + rnd() * 1.9 * S.h.z];
        for (let i = 0; i < ARCS; i++) {
          const A = pick(), B = pick(); let prev = A;
          for (let s = 1; s <= SEG; s++) { const u = s / SEG, q = [0, 1, 2].map(n => A[n] + (B[n] - A[n]) * u + (s < SEG ? rnd() * 0.22 * S.h.x : 0));
            a[j++] = prev[0]; a[j++] = prev[1]; a[j++] = prev[2]; a[j++] = q[0]; a[j++] = q[1]; a[j++] = q[2]; prev = q; }
        }
        S.arcs.geometry.attributes.position.needsUpdate = true;
        S.arcs.geometry.setDrawRange(0, Math.min(ARCS, 4 + lv) * SEG * 2);
      }
      S.arcs.material.color.setHex(P[1]); S.arcs.material.opacity = k * (0.6 + 0.4 * pulse);
      S.loops.forEach((l, i) => { l.line.material.color.setHex(P[i < 2 ? 0 : 1]); l.line.material.opacity = k * (0.3 + 0.45 * pulse); });
      const sp = S.sparks.geometry.attributes.position.array; let j = 0;
      S.loops.forEach((l, i) => { for (let n = 0; n < 3; n++) { const q = l.p[Math.floor((((t * (0.55 + i * 0.07) + n / 3) % 1) + 1) % 1 * PTS)]; sp[j++] = q.x; sp[j++] = q.y; sp[j++] = q.z; } });
      S.sparks.geometry.attributes.position.needsUpdate = true; S.sparks.material.color.setHex(P[0]); S.sparks.material.opacity = Math.min(1, k + 0.3);
    },
    fail(e) { dead = true; if (S) S.g.visible = false; console.warn('aura failed (game continues)', e); }
  };
})(window);
