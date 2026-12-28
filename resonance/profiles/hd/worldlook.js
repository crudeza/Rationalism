/* RESONANCE worldlook.js (wl-v1): per-song visual identity for the HD profile (V5). Optional and isolated.
   cinematic.js calls WORLDLOOK.sync(res, S, ctx) once per frame; it only does work when the world changes
   (and re-tints towers every ~2 s, since towers are created lazily). If anything throws, the game keeps its default look.
   Never touches mechanics, cues, physics or controls. All numbers are [TUNE].
   Looks (owner-approved 2026-12-19):
     cry-me-a-reverb   deep blue + violet, rain and humidity, reflections
     nueva-anormalidad industrial dystopia: sodium orange + sickly green, concrete and rust
     ganimedes         ice and ochre of a Jovian moon, cold light
   ?look=0 turns it off (compare with the old single look). */
(function (root) {
  'use strict';
  const OFF = /[?&]look=0\b/.test((typeof location !== 'undefined') ? location.search : '');
  const LOOKS = {
    'cry-me-a-reverb': {
      fog: 0x060b26, hemi: [0x4a68ff, 0x110a2e, 0.95], sun: [0x7c98ff, 1.0],
      sky: [0.62, 0.78, 1.45], tint: [0.92, 0.97, 1.12], shadow: [0.001, 0.004, 0.018],
      sat: 1.06, con: 1.20, black: 0.030, bloom: 0.46,
      rim: [0.25, 0.45, 1.0], towers: { body: [0.018, 0.028, 0.075], winA: [0.22, 0.55, 1.0], winB: [0.6, 0.3, 1.0], neonA: [0.2, 0.45, 1.0], neonB: [0.6, 0.22, 1.0] },
      twrBase: [0.75, 0.88, 1.2], twrEm: [0.55, 0.8, 1.7]
    },
    'nueva-anormalidad': {
      fog: 0x1a1308, hemi: [0xff9a3c, 0x0a1607, 0.85], sun: [0xffa955, 1.0],
      sky: [1.4, 0.95, 0.55], tint: [1.09, 1.0, 0.84], shadow: [0.003, 0.010, 0.0],
      sat: 1.0, con: 1.24, black: 0.034, bloom: 0.36,
      rim: [1.0, 0.48, 0.08], towers: { style: 1, body: [0.075, 0.045, 0.028], winA: [1.0, 0.55, 0.1], winB: [0.5, 0.85, 0.18], neonA: [1.0, 0.42, 0.04], neonB: [0.45, 0.85, 0.12] },
      twrBase: [1.1, 0.95, 0.78], twrEm: [1.7, 1.05, 0.4]
    },
    'ganimedes': {
      fog: 0x131a22, hemi: [0xd0e4ff, 0x2b2014, 1.0], sun: [0xeaf4ff, 1.2],
      sky: [0.92, 1.0, 1.15], tint: [0.97, 1.0, 1.05], shadow: [0.012, 0.008, 0.0],
      sat: 0.80, con: 1.14, black: 0.026, bloom: 0.34,
      rim: [0.7, 0.88, 1.0], towers: { style: 2, body: [0.06, 0.085, 0.12], winA: [0.72, 0.9, 1.0], winB: [1.0, 0.68, 0.3], neonA: [0.55, 0.82, 1.0], neonB: [0.95, 0.62, 0.22] },
      twrBase: [0.95, 0.98, 1.08], twrEm: [1.25, 1.3, 1.5]
    }
  };
  const st = { world: null, lights: null, tick: 0 };

  function findLights(scene) {
    const o = { hemi: null, sun: null };
    scene.traverse(n => { if (n.isHemisphereLight && !o.hemi) o.hemi = n; if (n.isDirectionalLight && !o.sun) o.sun = n; });
    return o;
  }
  function tintTowers(scene, L) {
    scene.traverse(n => {
      if (!n.isMesh || !n.material) return;
      (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => {
        if (!m || !m.name || !/^TWR_|^PBR_TWR|tower/i.test(m.name)) return;
        if (!m.userData.wl0) m.userData.wl0 = { c: m.color ? m.color.clone() : null, e: m.emissive ? m.emissive.clone() : null };
        const b = m.userData.wl0;
        if (b.c && m.color) m.color.copy(b.c).multiply(new root.THREE.Color(L.twrBase[0], L.twrBase[1], L.twrBase[2]));
        if (b.e && m.emissive) m.emissive.copy(b.e).multiply(new root.THREE.Color(L.twrEm[0], L.twrEm[1], L.twrEm[2]));
      });
    });
  }
  /* carteles, hologramas y el anillo lejano toman los dos colores del nivel, con tope de brillo para que no se quemen a
     blanco. ?carteles=0 deja los colores originales. [TUNE] */
  const SIGNS = { 'cry-me-a-reverb': [0x3f6bff, 0xa347ff], 'nueva-anormalidad': [0xff7a10, 0x6fc22a], 'ganimedes': [0x8fc8ff, 0xffaa40] };
  const SIGNS_ON = !/[?&]carteles=0\b/.test((typeof location !== 'undefined') ? location.search : '');
  function tintSigns(scene, id) {
    const P = SIGNS[id]; if (!P || !SIGNS_ON) return;
    scene.traverse(n => {
      if (!n.isMesh || !n.material) return;
      (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => {
        if (!m || !m.name || !m.emissive || !m.color) return;
        const glow = /^ENV_(GLOW_(CYAN|PINK|VIOLET)|HOLO)/.test(m.name);
        const rim = m.name === 'ENV_DARK_METAL' && m.emissive.getHex() !== 0;   // aro del anillo gigante
        if (!glow && !rim) return;
        const second = rim || /PINK|VIOLET|BRIGHT/.test(m.name);
        m.emissive.setHex(P[second ? 1 : 0]);
        m.color.setHex(P[second ? 1 : 0]).multiplyScalar(rim ? 0.08 : 0.25);
        if (m.userData.wlI === undefined) m.userData.wlI = m.emissiveIntensity;
        m.emissiveIntensity = Math.min(m.userData.wlI, rim ? 0.4 : 0.6);
      });
    });
  }
  function apply(res, S, id) {
    const L = LOOKS[id]; if (!L) return;
    const T = root.THREE, scene = res.scene;
    if (scene.fog) scene.fog.color.setHex(L.fog);
    if (!st.lights) st.lights = findLights(scene);
    if (st.lights.hemi) { st.lights.hemi.color.setHex(L.hemi[0]); st.lights.hemi.groundColor.setHex(L.hemi[1]); st.lights.hemi.intensity = L.hemi[2]; }
    if (st.lights.sun) { st.lights.sun.color.setHex(L.sun[0]); st.lights.sun.intensity = L.sun[1]; }
    if (S.sky && S.sky.material) S.sky.material.color.setRGB(L.sky[0], L.sky[1], L.sky[2]);
    if (S.bloom) S.bloom.strength = L.bloom;
    tintTowers(scene, L);
    tintSigns(scene, id);
    if (S.rim) S.rim.value.setRGB(L.rim[0], L.rim[1], L.rim[2]);
  }
  function grade(S, L) {
    if (!S.grade) return false;
    const u = S.grade.uniforms; if (!u.uTint) return false;
    u.uTint.value = L.tint.slice(); u.uShadow.value = L.shadow.slice();
    u.uSat.value = L.sat; u.uCon.value = L.con; u.uBlack.value = L.black; return true;
  }
  function sync(res, S, ctx) {
    if (OFF) return;
    const id = res._cm && res._cm.world, L = LOOKS[id]; if (!L) return;
    if (root.TOWERKIT && root.TOWERKIT.look) root.TOWERKIT.look(L.towers);   // the kit is created lazily
    const changed = st.world !== id || (S.grade && st.gradeFor !== S.grade);
    if (changed) {
      apply(res, S, id);
      if (grade(S, L)) st.gradeFor = S.grade;
      st.world = id;
    } else if ((++st.tick % 30) === 0) { tintTowers(res.scene, L); tintSigns(res.scene, id); }   // towers are created lazily
  }
  root.WORLDLOOK = { LOOKS, sync, version: 'wl-v1' };
})(typeof window !== 'undefined' ? window : this);
