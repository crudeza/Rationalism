/* RESONANCE render3d.js (rd-v2) — the one 3D renderer, two budgets: profile 'hd' and profile 'lite' (D-22).
   Same gameplay core, same cue maps, same code path; the profile only changes budgets (GLB variant, pixel ratio,
   antialias, rows in the road mesh, spike count, environment map). profiles/lite is no longer a 2D canvas: the
   old 2D gray-box in index.html is test scaffolding only (?2d=1), not a playable fallback.

   rd-v1 over glb-v4:
   - D-21: two prototypes for the cue gate, both angular: 'mercury' (faceted translucent hex frame, mirror
     material) and 'nova' (diamond frame + core + star spikes + glow). Pick with RES3D.setGateStyle() / ?gate=.
   - D-23: the road curves and climbs/drops automatically. It is "world bending": the ship stays on the local
     plane and the road ahead is offset relative to where the ship is now. The player still only steers
     left/right (D-14 unchanged). Curve is a pure function of SONG TIME, so the road, the beat lines and every
     cue are anchored to the music clock (z = -(tau - t) * Z_PER_S), never to a cosmetic scroll speed.
   - Cues keep the exact same lane math as before: world x = road centre + cue.x * LANE. Hit size on screen now
     follows run.cfg.span, so the Span upgrade is visible.
   Pivot convention for ships is unchanged (see bToThree).

   rd-v2 (scenery director, D-25 / D-30 proposal): a layer of GLB scenery from the W4 kit driven by SONG TIME only
   (never frame time), so it never touches judging and every run of a song looks the same:
   - overhead: gantries and floating signs pass over the road on phrase-sized beats;
   - side: neon signs, holograms leaning over the road, per-level landmarks (crystals / monolith), anchored to the road;
   - far parallax: giant background pieces that slowly approach and fade, far traffic crossing, a manta, a shoal of fish;
   - silences: the big set piece no longer sits still: it flies past (enters from the horizon, crosses to a side).
   Everything is optional: a piece missing from env_manifest.json is skipped. The look of each level is the THEMES table. */
(function (root) {
  const ENV_MANIFEST = 'env_manifest.json', SHIPS_MANIFEST = 'ships_manifest.json';
  const SLOTS = ['HULL', 'WING_L', 'WING_R', 'ENGINE', 'POD_L', 'POD_R', 'TRAIL', 'DECAL'];
  /* ---- WORLD SCALE (scale pass, 2026-12-18). Every number below was tuned for the old world (road 14.4 wide, 46.9 u/s,
     towers 15-25 high). The knobs below change the relationship ship : road : speed : environment. All can be tried live
     from the address bar:  ?ship=0.6  ?road=1.6  ?speed=4  ?env=1   (1/1/1/1 = the old proportions, except env which is
     already in the new absolute units). [TUNE] */
  const QS = (typeof location !== 'undefined') ? location.search : '';
  const qn = (k, d) => { const m = QS.match(new RegExp('[?&]' + k + '=([0-9.]+)')), v = m ? parseFloat(m[1]) : NaN; return v > 0 ? v : d; };
  const SHIP_K = qn('ship', 0.6);    // ship size (1 = old). Smaller ship, same road: the ship stops dominating the screen
  const ROAD_K = qn('road', 1.6);    // road / lane width and camera rig (1 = old)
  const SPEED_K = qn('speed', 3);    // world units per second of song time (1 = old 46.875 u/s). Cues sit at z = -(dt) * Z_PER_S,
                                     // so this also spreads rings and walls through a longer space
  const ENV_K = qn('env', 1);        // size of the buildings / colossi (absolute units, see TW_* and FAR_* below)
  const PS = ROAD_K * 2.2;           // scale of road-side scenery pieces (neon, holograms, landmarks)
  const FK = 4 * ENV_K;              // scale of far scenery (traffic, creatures)
  const FS = 6 * ENV_K;              // scale of far parallax pieces (planets, colossi)
  const SILK = 5 * ENV_K;            // scale of silence set pieces
  const GANTRY_S = ROAD_K * 2;
  const ROAD_HALF_W = 7.2 * ROAD_K, LANE = ROAD_HALF_W * 0.82;
  const LOOK_Z = 150, DMAX = 1.6, LOOK = 2.0;           // must match the values used in index.html
  const Z_PER_S = LOOK_Z / (LOOK * DMAX) * SPEED_K;     // world units per second of song time (46.875 * SPEED_K)
  const ROAD_AHEAD = 9;   // seconds of road drawn ahead, so the track runs off to the horizon [TUNE]
  const T_BACK = 0.3, T_AHEAD = LOOK * DMAX + 0.1;      // cues are drawn over [t - T_BACK, t + T_AHEAD]
  const T_VIS = ROAD_AHEAD;                             // road furniture (dashes, beat lines, pylons, towers) is drawn this far ahead
  const LONG = Math.max(1, SPEED_K * 0.7);              // road plates are longer than wide, so the grid does not strobe at speed
  const FOG_NEAR = 60 * SPEED_K, FOG_FAR = Math.round(ROAD_AHEAD * Z_PER_S * 0.93), CAM_FAR = 9000;
  const HOVER_SHIP = 0.65 * SHIP_K, HOVER_GHOST = 0.4 * SHIP_K;
  const PYL_W = 0.6 * ROAD_K, PYL_H = 9 * ROAD_K;
  const TW_TOP0 = 90, TW_TOPR = 420, TW_BOT = 500, TW_GAP0 = 25, TW_GAPR = 70;   // near towers (m, before ENV_K)
  const FAR_H0 = 700, FAR_HR = 1500, FAR_LAT0 = 220, FAR_LATR = 900, FAR_BOT = 400, FAR_R = 2700, FAR_Z0 = 2500;   // colossi
  const GHOST_ALPHA = 0.16, GHOST_SCALE = 0.5;
  const TWO_PI = Math.PI * 2;
  const FOG_COL = 0x16223f;   // = sky horizon glow (cinematic.js skyCanvas), so distance fades into haze, not black [TUNE]

  /* ---- scenery director tables ([TUNE] everything; the level themes are a proposal until the owner confirms them) ---- */
  const SIL_KEYS = ['light_creature', 'manta', 'ringed_planet', 'nebula', 'far_colossus', 'far_ring'];
  const SIL_D = 7;   // seconds one fly-by takes; a long silence chains several pieces
  /* x = lateral distance from the road centre, y = height, s = scale, a = max opacity */
  const SILSPEC = {
    nebula: { x: 110, y: 28, s: 1.0, a: 0.5 }, ringed_planet: { x: 120, y: 46, s: 2.2, a: 1 },
    light_creature: { x: 38, y: 20, s: 3.6, a: 1 }, manta: { x: 30, y: 30, s: 2.8, a: 1 },
    far_colossus: { x: 150, y: -30, s: 1.2, a: 1 }, far_ring: { x: 0, y: 95, s: 0.9, a: 1 }
  };
  const FARSPEC = {
    far_spire: { x: 170, y: -80, s: 1.0 }, far_colossus: { x: 150, y: -40, s: 1.1 }, far_ring: { x: 30, y: 110, s: 1.0, spin: 1 },
    moon: { x: 130, y: 70, s: 1.3, spin: 1 }, ringed_planet: { x: 140, y: 50, s: 2.4, spin: 1 }, nebula: { x: 120, y: 35, s: 1.0 }
  };
  const THEMES = {
    'cry-me-a-reverb':   { far: ['far_spire', 'far_ring', 'ringed_planet'], land: ['crystal_spire'], holo: ['holo_head', 'holo_wave', 'holo_globe'], neon: ['neon_ring', 'neon_bars', 'neon_arrow'] },
    'nueva-anormalidad': { far: ['far_ring', 'far_colossus', 'far_spire'], land: ['monolith'],       holo: ['holo_globe', 'holo_wave'],            neon: ['neon_arrow', 'neon_bars'] },
    'ganimedes':         { far: ['moon', 'ringed_planet', 'far_colossus'], land: ['crystal_spire', 'monolith'], holo: ['holo_wave', 'holo_head'],  neon: ['neon_ring', 'neon_arrow'] },
    'default':           { far: ['far_spire', 'far_ring'], land: ['crystal_spire'], holo: ['holo_wave'], neon: ['neon_bars', 'neon_arrow'] }
  };
  const TRAFFIC = ['traffic_craft', 'traffic_convoy', 'traffic_drone'];
  const TRAFFIC_SCALE = { traffic_craft: 3.2, traffic_convoy: 2.4, traffic_drone: 3.2 };
  const NEON_SCALE = { neon_ring: 1.6, neon_arrow: 1.3, neon_bars: 1.3 };

  /* Budgets per profile ([TUNE]). Post-effects (bloom/aberration) are not implemented yet in either. */
  const PROFILES = {
    hd:   { glb: 'hd',   pr: 2,   aa: true,  rows: 120, pylonStep: 0.5, env: true,  spikes: 4, innerRing: true,  maxFps: 60, speedN: 150, farN: 16,
            dir: { far: 3, traffic: 6, manta: 2, fish: 14, holo: true, sky: true, land: true } },
    lite: { glb: 'lite', pr: 1.5, aa: false, rows: 64, pylonStep: 1.0, env: false, spikes: 2, innerRing: false, speedN: 50, farN: 6,
            dir: { far: 2, traffic: 3, manta: 1, fish: 6, holo: false, sky: false, land: true } }
  };
  const GATE_STYLES = ['mercury', 'nova'];
  const DECOR = 1.72;   // decorative outer ring radius relative to the Good zone (~ 1 / 0.6, the size rings had before D-34)
  /* R2 (D-29 resolved as "both, selectable"): mercury is free; mini-nova unlocks with Full Resonance on this song.
     Derived from save.songs[id].full, so save schema v1 is untouched. Change the song here to move the unlock. */
  const GATE_UNLOCK = { mercury: null, nova: 'cry-me-a-reverb' };
  function gateUnlocked(style, save) {
    const need = GATE_UNLOCK[style]; if (!need) return true;
    try { if (/[?&]gate=nova/.test(location.search)) return true; } catch (e) { /* test override */ }
    return !!(save && save.songs && save.songs[need] && save.songs[need].full);
  }

  /* Curve amplitude per difficulty and orientation (readability first: elite is dense, phones are narrow). */
  const TIER_K = { easy: 1, normal: 0.8, elite: 0.55 };
  const AX = 28 * SPEED_K * 0.7, AY = 14 * SPEED_K * 0.7;   // AY: hill height (was 6.5; steeper so the road visibly climbs and drops) [TUNE]                                // world units, before the factors above

  const ss = u => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
  const lerp = (a, b, u) => a + (b - a) * u;
  const fadeUV = (u, e) => ss(u / e) * ss((1 - u) / e);   // 0 at both ends of a 0..1 pass, 1 in the middle
  function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) || 1; }
  function rng(seed) { let s = seed % 2147483647 || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
  function bToThree(v) { return new THREE.Vector3(v[0], v[2], -v[1]); }

  function supported() {
    try {
      const c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl')))
        && typeof THREE !== 'undefined' && typeof THREE.GLTFLoader !== 'undefined';
    } catch (e) { return false; }
  }
  async function getJSON(u) { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); }

  /* ---------- procedural textures / env map (no external requests) ---------- */
  /* 2x2 checker, mipmapped: tiles stay crisp up close and average out in the distance (no shimmer) */
  function checkerTex() {
    const c = document.createElement('canvas'); c.width = c.height = 2; const x = c.getContext('2d');
    x.fillStyle = '#1c2450'; x.fillRect(0, 0, 2, 2); x.fillStyle = '#2f3b86'; x.fillRect(0, 0, 1, 1); x.fillRect(1, 1, 1, 1);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
  }
  const h01 = k => { const x = Math.sin(k * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const TILE = ROAD_HALF_W / 2;
  function glowTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }
  function makeEnv(renderer) {
    try {
      if (!THREE.PMREMGenerator) return null;
      const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, 0, 128);
      g.addColorStop(0, '#04060c'); g.addColorStop(0.42, '#18243c'); g.addColorStop(0.5, '#a8e8ff'); g.addColorStop(0.58, '#2a1030'); g.addColorStop(1, '#04060c');
      x.fillStyle = g; x.fillRect(0, 0, 256, 128);
      x.fillStyle = '#ff77aa'; x.fillRect(30, 26, 34, 5); x.fillRect(150, 90, 40, 5);
      x.fillStyle = '#ffffff'; x.fillRect(96, 14, 18, 4); x.fillRect(210, 40, 22, 4);
      const tex = new THREE.CanvasTexture(c); tex.mapping = THREE.EquirectangularReflectionMapping;
      const pm = new THREE.PMREMGenerator(renderer); const rt = pm.fromEquirectangular(tex);
      const env = rt.texture; tex.dispose(); pm.dispose(); return env;
    } catch (e) { console.warn('env map failed, mercury falls back to Phong', e); return null; }
  }

  /* ---------- gate factories (D-21). Each returns {group, update(o)} with o = {state, alpha, R, t, k, id} ---------- */
  const PENDING = { mercury: 0xfff0d8, nova: 0xffc98a };   // warm white: gameplay objects own the warm hue, the world is cool
  const STATE_COL = { perfect: 0x7fe3a0, good: 0xf2c75c, miss: 0xf0605a };

  function makeMercury(P, env) {
    const group = new THREE.Group(); group.rotation.order = 'YXZ';
    const mat = (env && P.env)
      ? new THREE.MeshStandardMaterial({ color: PENDING.mercury, metalness: 1, roughness: 0.1, envMap: env, flatShading: true, transparent: true, opacity: 0.8, emissive: 0x000000 })
      : new THREE.MeshPhongMaterial({ color: PENDING.mercury, specular: 0xffffff, shininess: 90, flatShading: true, transparent: true, opacity: 0.8, emissive: 0x000000 });
    mat.userData.legacy = true;   // gates keep their own look: the cinematic PBR output transform skips them
    mat.onBeforeCompile = sh => {   // Fresnel rim: the ring reads against the city
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuse * pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 2.0) * 0.8;');
    };
    mat.customProgramCacheKey = () => 'gate-rim';
    // radialSegments 4 = diamond-section tube, tubularSegments 6 = hexagonal frame: all facets, no curves
    const ring = new THREE.Mesh(Gates.mercRing, mat); group.add(ring);
    let inner = null;
    if (P.innerRing) { inner = new THREE.Mesh(Gates.mercInner, mat); group.add(inner); }
    const paneMat = new THREE.MeshBasicMaterial({ color: PENDING.mercury, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const pane = new THREE.Mesh(Gates.mercPane, paneMat); group.add(pane);
    const addM = c => new THREE.MeshBasicMaterial({ color: c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const outerMat = addM(PENDING.mercury), haloMat = addM(PENDING.mercury), goodMat = addM(0xffffff);
    const outer = new THREE.Mesh(Gates.mercOuter, outerMat), halo = new THREE.Mesh(Gates.mercHalo, haloMat), good = new THREE.Mesh(Gates.mercGood, goodMat);
    group.add(outer); group.add(halo); group.add(good);
    return {
      group,
      update(o) {
        const col = STATE_COL[o.state] || PENDING.mercury;
        mat.color.setHex(col); mat.emissive.setHex(col); if (mat.emissiveIntensity !== undefined) mat.emissiveIntensity = 0.28;
        paneMat.color.setHex(col);
        mat.opacity = 0.8 * o.alpha; paneMat.opacity = 0.1 * o.alpha;
        const grow = o.state === 'perfect' || o.state === 'good' ? 1 + o.k * 0.9 : o.state === 'miss' ? 1 - o.k * 0.3 : 1 + 0.03 * Math.sin(o.t * 7 + o.id);
        group.scale.setScalar(o.R * grow);
        ring.rotation.z = o.t * 0.5 + o.id; if (inner) inner.rotation.z = -o.t * 0.9;
        good.rotation.z = ring.rotation.z; outer.rotation.z = -o.t * 0.25 + o.id;
        outerMat.color.setHex(col); haloMat.color.setHex(col); goodMat.color.setHex(col);
        outer.scale.setScalar(o.bc || 1); halo.scale.setScalar(o.bc || 1);
        outerMat.opacity = 0.55 * o.alpha; haloMat.opacity = 0.09 * o.alpha; goodMat.opacity = (0.8 + 0.2 * Math.sin(o.t * 8 + o.id)) * o.alpha;
      }
    };
  }

  function makeNova(P, glow) {
    const group = new THREE.Group(); group.rotation.order = 'YXZ';
    const mk = c => new THREE.MeshBasicMaterial({ color: c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const ringMat = mk(0xfff0d8), spikeMat = mk(PENDING.nova), coreMat = mk(0xffffff);
    const ring = new THREE.Mesh(Gates.novaRing, ringMat); ring.rotation.z = Math.PI / 4; group.add(ring); // 4 tubular segments = diamond frame
    const spikes = new THREE.Group(); group.add(spikes);
    for (let k = 0; k < P.spikes; k++) {
      const m = new THREE.Mesh(Gates.novaSpike, spikeMat);
      const len = k % 2 === 0 ? 1.4 : 0.8;
      m.scale.set(0.07, len, 0.07); m.rotation.z = k * Math.PI / P.spikes; spikes.add(m);
    }
    const core = new THREE.Mesh(Gates.novaCore, coreMat); group.add(core);
    const outerMat = mk(0xfff0d8), goodMat = mk(0xffffff);
    const outer = new THREE.Mesh(Gates.novaOuter, outerMat), good = new THREE.Mesh(Gates.novaGood, goodMat); outer.rotation.z = Math.PI / 4; good.rotation.z = Math.PI / 4; group.add(outer); group.add(good);
    const sprMat = new THREE.SpriteMaterial({ map: glow, color: PENDING.nova, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const spr = new THREE.Sprite(sprMat); spr.scale.set(3.2, 3.2, 1); group.add(spr);
    return {
      group,
      update(o) {
        const sc = STATE_COL[o.state];
        ringMat.color.setHex(sc || 0xfff0d8); spikeMat.color.setHex(sc || PENDING.nova);
        sprMat.color.setHex(sc || PENDING.nova);
        ringMat.opacity = o.alpha * 0.9; spikeMat.opacity = o.alpha * 0.85; coreMat.opacity = o.alpha; sprMat.opacity = o.alpha * 0.55;
        const pulse = 1 + 0.12 * Math.sin(o.t * 9 + o.id * 1.7);
        const grow = o.state === 'perfect' || o.state === 'good' ? 1 + o.k * 1.2 : o.state === 'miss' ? 1 - o.k * 0.4 : 1;
        group.scale.setScalar(o.R * grow);
        spikes.scale.setScalar(pulse); spikes.rotation.z = o.t * 0.4 + o.id;
        core.scale.setScalar(0.9 + 0.2 * Math.sin(o.t * 11 + o.id));
        ring.rotation.z = Math.PI / 4 - o.t * 0.3; good.rotation.z = ring.rotation.z; outer.rotation.z = Math.PI / 4 + o.t * 0.2;
        outerMat.color.setHex(sc || 0xfff0d8); goodMat.color.setHex(sc ? sc : 0xffffff); outer.scale.setScalar(o.bc || 1);
        outerMat.opacity = o.alpha * 0.55; goodMat.opacity = o.alpha * (0.8 + 0.2 * Math.sin(o.t * 8 + o.id));
      }
    };
  }

  const Gates = {}; // shared geometries, created once in init()
  function buildGateGeometries(P) {
    Gates.mercRing = new THREE.TorusGeometry(1, 0.11, 4, 6);
    Gates.mercInner = new THREE.TorusGeometry(0.7, 0.04, 4, 6);
    Gates.mercPane = new THREE.CircleGeometry(0.96, 6);
    Gates.mercOuter = new THREE.TorusGeometry(DECOR, 0.05, 4, 6);     // decorative: the old, bigger look (1 / HIT_CORE)
    Gates.mercHalo = new THREE.RingGeometry(1.0, DECOR, 6);
    Gates.mercGood = new THREE.TorusGeometry(1, 0.035, 4, 6);         // the real Good zone, drawn as a bright inner ring
    Gates.novaOuter = new THREE.TorusGeometry(DECOR, 0.03, 4, 4);
    Gates.novaGood = new THREE.TorusGeometry(1, 0.022, 4, 4);
    Gates.novaRing = new THREE.TorusGeometry(1, 0.045, 4, 4);
    Gates.novaSpike = new THREE.OctahedronGeometry(1, 0);
    Gates.novaCore = new THREE.IcosahedronGeometry(0.22, 0);
  }

  const RES3D = {
    active: false, ready: false, profile: 'hd', portrait: false, gateStyle: 'mercury',
    scene: null, camera: null, renderer: null, ships: null, env: null, envMap: null, glow: null,
    shipGroup: null, ghostGroup: null, roadGroup: null, cueGroup: null, silenceGroup: null, dirGroup: null,
    _cache: {}, _loader: null, _dir: null, _shipReady: false,
    _gates: [], _pads: [], _pulses: [], _w: 1, _h: 1, _pr: 1,
    _cm: null, _cv: null, _tmp: { x: 0, y: 0 }, _tmp2: { x: 0, y: 0 }, _base: { x: 0, y: 0 }, _slope: { x: 0, y: 0 }, _bd: { x: 0, y: 0 },
    _pa: 0, _pc: 0, _pn: 0, _prDropped: false,

    setProfile(p) { this.profile = (p === 'lite') ? 'lite' : 'hd'; },
    isGateUnlocked(style, save) { return gateUnlocked(style, save); },
    /* keeps a <select> in step with the save: locks mini-nova until earned and falls back to mercury if it is locked */
    syncGateSelect(sel, save) {
      const ok = gateUnlocked('nova', save), o = Array.prototype.find.call(sel.options, x => x.value === 'nova');
      if (o) { o.disabled = !ok; o.textContent = ok ? 'mini-nova' : 'mini-nova (locked: Full Resonance on Cry Me A Reverb)'; }
      if (!ok && sel.value === 'nova') { sel.value = 'mercury'; this.setGateStyle('mercury'); }
      return this.gateStyle;
    },
    setGateStyle(s) {
      s = GATE_STYLES.includes(s) ? s : 'mercury';
      if (s === this.gateStyle && this._gates.length) return;
      this.gateStyle = s;
      this._gates.forEach(g => this.cueGroup && this.cueGroup.remove(g.inst.group)); this._gates.length = 0;
    },

    async init(canvas) {
      if (!supported()) throw new Error('WebGL or GLTFLoader not available');
      const P = PROFILES[this.profile];
      const draco = new THREE.DRACOLoader();
      draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');
      this._loader = new THREE.GLTFLoader(); this._loader.setDRACOLoader(draco);

      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: P.aa, alpha: true });
      this._pr = Math.min(P.pr, window.devicePixelRatio || 1);
      this.renderer.setPixelRatio(this._pr);
      this.scene = new THREE.Scene();
      this.scene.fog = new THREE.Fog(FOG_COL, FOG_NEAR, FOG_FAR);
      this.camera = new THREE.PerspectiveCamera(58, innerWidth / Math.max(1, innerHeight), 0.4, CAM_FAR);
      this.scene.add(new THREE.HemisphereLight(0x8fb8ff, 0x100818, 0.9));
      const sun = new THREE.DirectionalLight(0xbfe0ff, 1.1); sun.position.set(-8, 14, 6); this.scene.add(sun);

      buildGateGeometries(P);
      this.glow = glowTexture();
      this.envMap = P.env ? makeEnv(this.renderer) : null;
      /* cinematic finish (profiles/hd/cinematic.js): optional, isolated; any failure falls back to the plain render */
      this._cine = null;
      try { if (root.CINE3D && root.CINE3D.wanted(this.profile)) this._cine = root.CINE3D.create(this, P); } catch (e) { console.warn('cinematic finish failed to start, using plain render', e); this._cine = null; }

      this.roadGroup = new THREE.Group(); this.shipGroup = new THREE.Group(); this.ghostGroup = new THREE.Group();
      this.cueGroup = new THREE.Group(); this.silenceGroup = new THREE.Group(); this.dirGroup = new THREE.Group();
      [this.roadGroup, this.silenceGroup, this.dirGroup, this.cueGroup, this.shipGroup, this.ghostGroup].forEach(gr => this.scene.add(gr));
      this._dir = { tmpl: {}, load: {}, pool: {}, frame: 0, silT0: null, silBase: 0 };

      this.env = await getJSON(ENV_MANIFEST).catch(e => { console.warn('env manifest failed (scenery will be skipped)', e); return { pieces: {} }; });
      this.ships = await getJSON(SHIPS_MANIFEST);
      this._buildRoad(P);
      this._setCurve(null, 'normal');
      this.resize(innerWidth, innerHeight);
      this.ready = true; this.active = true;
    },

    resize(w, h) {
      if (!this.renderer) return;
      this._w = w; this._h = h;
      this.renderer.setPixelRatio(this._pr);
      this.renderer.setSize(w, h, false);
      if (this._cine) this._cine.resize(w, h, this._pr);
      // portrait phones: widen the vertical FOV so the horizontal one doesn't shrink (v3 fix), back off the camera in render()
      this.portrait = h > w;
      this.camera.fov = this.portrait ? 76 : 58;
      this.camera.aspect = w / Math.max(1, h); this.camera.updateProjectionMatrix();
      if (this._cm) this._setCurve(this._cm, this._tier);   // curve amplitude depends on orientation
    },

    /* ---------- D-23: road curve = pure function of song time ---------- */
    setWorld(cm, tier) { this._cm = cm; this._tier = tier || 'normal'; this._setCurve(cm, this._tier); if (this._dir) this._dirPrep(); },
    _setCurve(cm, tier) {
      const r = rng(hash((cm && cm.world) || 'rd')), pick = (a, b) => a + (b - a) * r();
      const k = (TIER_K[tier] || 1) * (this.portrait ? 0.6 : 1);
      const cv = {
        x: [[1, TWO_PI / pick(22, 34), r() * TWO_PI], [0.45, TWO_PI / pick(11, 17), r() * TWO_PI], [0.2, TWO_PI / pick(6, 9), r() * TWO_PI]],
        y: [[1, TWO_PI / pick(16, 26), r() * TWO_PI], [0.4, TWO_PI / pick(8, 12), r() * TWO_PI]],
        ax: AX * k, ay: AY * k, start: cm ? cm.startMark : 0, end: cm ? cm.duration : 1e9, dens: null, res: 0.5
      };
      if (cm) { // song density (cues per second per phrase), smoothed on a 0.5 s grid: busier phrases bend a little more
        const per = cm.phrases.map(p => 0), len = cm.phrases.map(p => Math.max(0.5, p.t1 - p.t0));
        cm.cues.forEach(c => { if (per[c.phrase] !== undefined) per[c.phrase]++; });
        const dd = per.map((n, i) => n / len[i]), mx = Math.max(1e-6, ...dd), n = Math.ceil(cm.duration / cv.res) + 3, D = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          const tt = i * cv.res; let j = cm.phrases.findIndex(p => tt >= p.t0 && tt < p.t1); if (j < 0) j = tt < cm.phrases[0].t0 ? 0 : cm.phrases.length - 1;
          D[i] = dd[j] / mx;
        }
        // light box blur so phrase borders do not make the amplitude jump
        const B = new Float32Array(n); for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let d = -4; d <= 4; d++) { const q = i + d; if (q >= 0 && q < n) { s += D[q]; c++; } } B[i] = s / c; }
        cv.dens = B;
      }
      this._cv = cv;
    },
    _amp(tau) {
      const c = this._cv; let e = ss((tau - c.start) / 8) * (1 - ss((tau - (c.end - 6)) / 4));
      let d = 0.5;
      if (c.dens) { const f = Math.max(0, tau) / c.res, i = Math.min(c.dens.length - 2, Math.floor(f)), u = Math.min(1, f - i); d = c.dens[i] * (1 - u) + c.dens[i + 1] * u; }
      return e * (0.55 + 0.45 * d);
    },
    _c(tau, out) { // road centre offset (world units) at song time tau
      const c = this._cv, a = this._amp(tau); let x = 0, y = 0;
      for (const w of c.x) x += w[0] * Math.sin(tau * w[1] + w[2]);
      for (const w of c.y) y += w[0] * Math.sin(tau * w[1] + w[2]);
      out.x = x * c.ax * a; out.y = y * c.ay * a; return out;
    },
    _dc(tau, out) { // d(centre)/d(tau), world units per second
      const h = 0.04, a = this._c(tau + h, this._tmp2), bx = a.x, by = a.y, b = this._c(tau - h, this._tmp2);
      out.x = (bx - b.x) / (2 * h); out.y = (by - b.y) / (2 * h); return out;
    },

    async _load(path) {
      if (!path) return null;
      if (this._cache[path]) return this._cache[path];
      const p = new Promise((resolve, reject) => this._loader.load(path, g => { try { if (this._cine) this._cine.onGLB(g, path); } catch (e) { console.warn('cine onGLB', e); } resolve(g.scene); }, undefined, reject))
        .catch(e => { console.warn('GLB failed', path, e); return null; });
      this._cache[path] = p; return p;
    },
    _clone(obj, ghost) {
      const o = obj.clone(true);
      if (ghost) o.traverse(n => { if (n.isMesh) { n.material = n.material.clone(); n.material.transparent = true; n.material.opacity = GHOST_ALPHA; n.material.depthWrite = false; } });
      return o;
    },

    async buildShip(equipped, ghost) {
      const container = ghost ? this.ghostGroup : this.shipGroup;
      while (container.children.length) container.remove(container.children[0]);
      const rig = new THREE.Group();
      rig.rotation.y = Math.PI; // the assembled ship faces backwards in glTF axes: flip once here (v2 fix)
      if (ghost) rig.scale.setScalar(GHOST_SCALE);
      container.add(rig);
      const P = PROFILES[this.profile];
      const tasks = SLOTS.map(async slot => {
        const id = (equipped && equipped[slot]) || 'gemini:' + slot;
        const ship = id.split(':')[0];
        const def = this.ships.ships[ship] && this.ships.ships[ship].slots[slot];
        if (!def) return;
        const prof = def[P.glb] || def.hd;
        const scene = await this._load(prof.glb);
        if (!scene) return;
        const piece = this._clone(scene, ghost);
        piece.position.copy(bToThree(def.pivot_local || [0, 0, 0]));
        rig.add(piece);
      });
      await Promise.allSettled(tasks);
      if (!ghost) this._shipReady = true;
    },

    /* ---------- road: one dynamic ribbon + edge lines + dashes + beat lines + pylons, all rebuilt per frame from tau ---------- */
    _buildRoad(P) {
      const N = this._rows = P.rows, W = ROAD_HALF_W;
      const mkLine = (n, mat, seg) => {
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
        const o = seg ? new THREE.LineSegments(geo, mat) : new THREE.Line(geo, mat); o.frustumCulled = false; this.roadGroup.add(o); return o;
      };
      // translucent ribbon
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
      const idx = []; for (let i = 0; i < N - 1; i++) { const a = 2 * i, b = a + 1, c = a + 2, d = a + 3; idx.push(a, c, b, b, c, d); }
      geo.setIndex(idx);
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(N * 2 * 2), 2));
      this._ribbon = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
        uniforms: { uT: { value: 0 }, uCol: { value: new THREE.Color(0x6f93c4) } },
        vertexShader: 'varying vec2 vUv; varying float vD; void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.); vD=-mv.z; gl_Position=projectionMatrix*mv; }',
        /* energy-field road: translucent, tile grid as glowing lines (width grows with distance to avoid aliasing), bright shoulders,
           a slow pulse travelling forward. uv is in tile units anchored to song time, so the grid scrolls exactly with the road. */
        fragmentShader: 'varying vec2 vUv; varying float vD; uniform float uT; uniform vec3 uCol;' +
          'void main(){ vec2 g=vec2(vUv.x*2.,vUv.y*2.); vec2 e=abs(fract(g-.5)-.5);' +
          ' float w=.035+vD*.0014*' + (3.6 / TILE).toFixed(4) + '; float line=1.-smoothstep(0.,w,min(e.x,e.y));' +
          ' float lf=1.-smoothstep(' + (60 * SPEED_K).toFixed(1) + ',' + (200 * SPEED_K).toFixed(1) + ',vD); float ff=1.-smoothstep(' + (220 * SPEED_K).toFixed(1) + ',' + (520 * SPEED_K).toFixed(1) + ',vD);' +
          ' float ex=min(vUv.x,2.-vUv.x); float edge=exp(-ex*10.);' +
          ' float pulse=.5+.5*sin(g.y*.7-uT*3.);' +
          ' float a=(.03+.03*pulse)*ff+line*lf*(.12+.1*pulse)+edge*.3*(.35+.65*ff);' +
          ' gl_FragColor=vec4(uCol,clamp(a,0.,1.)); }'
      }));
      this._ribbon.frustumCulled = false; this.roadGroup.add(this._ribbon);
      const edge = c => new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.35, fog: false });
      this._edgeL = mkLine(N, edge(0x8fb0d8), false); this._edgeR = mkLine(N, edge(0x8fb0d8), false);
      this._dashPeriod = 0.3; this._dashMax = 64;
      this._dash = mkLine(this._dashMax * 2, new THREE.LineBasicMaterial({ color: 0x5a6688, transparent: true, opacity: 0.55 }), true);
      this._beatMax = 48;
      this._beat = mkLine(this._beatMax * 2, new THREE.LineBasicMaterial({ color: 0x2e3a5a, transparent: true, opacity: 0.8 }), true);
      this._bar = mkLine(this._beatMax * 2, new THREE.LineBasicMaterial({ color: 0x9fb4e8, transparent: true, opacity: 0.9 }), true);
      // pylons on both shoulders, anchored to song time so they stream past in sync with the music
      this._pylons = [];
      const pg = new THREE.BoxGeometry(PYL_W * 0.22, PYL_H, PYL_W * 0.22);   // postes finos
      const pm = [new THREE.MeshBasicMaterial({ color: 0x8fb0d8, transparent: true, opacity: 0.5 }), new THREE.MeshBasicMaterial({ color: 0x8fb0d8, transparent: true, opacity: 0.5 })];
      const per = Math.ceil((T_VIS + T_BACK) / P.pylonStep) + 2;
      for (let i = 0; i < per; i++) for (let s = 0; s < 2; s++) { const m = new THREE.Mesh(pg, pm[s]); m.visible = false; this.roadGroup.add(m); this._pylons.push({ m, side: s ? 1 : -1 }); }
      this._pylonStep = P.pylonStep;
      // dark towers of uneven height on both shoulders, light caps (Skydreams look), anchored to song time
      this._towerStep = P.pylonStep * 4.4; this._towers = [];
      const tg = new THREE.BoxGeometry(2.2, 1, 2.2), side = new THREE.MeshBasicMaterial({ color: 0x10183a }), cap = new THREE.MeshBasicMaterial({ color: 0x2a3550 });
      const tn = Math.ceil((T_VIS + T_BACK) / this._towerStep) + 2;
      for (let i = 0; i < tn * 2; i++) { const m = new THREE.Mesh(tg, [side, side, cap, side, side, side]); m.visible = false; this.roadGroup.add(m); this._towers.push(m); }
      this._buildSpeed(P);
      if (this._cine) { try { this._cine.attachRoad(); } catch (e) { console.warn('cine road', e); } }
    },

    /* background speed layer: streaks and far towers that move FASTER than the road, so the run feels like 300+ km/h.
       Driven by song time (never frame time), faint lean into the road's bend so it does not float apart. */
    _buildSpeed(P) {
      const n = this._sN = Math.round(P.speedN * 2.2), f = this._fN = P.farN, r = rng(1234567), SK = SPEED_K;
      this._sp = { bx: new Float32Array(n), by: new Float32Array(n), ph: new Float32Array(n), m: new Float32Array(n), L: new Float32Array(n), c: new Float32Array(n) };
      for (let i = 0; i < n; i++) {
        const s = r() < 0.5 ? -1 : 1;
        this._sp.bx[i] = s * (ROAD_HALF_W + (4 + r() * 90) * ROAD_K); this._sp.by[i] = (-4 + r() * 46) * ROAD_K;
        this._sp.ph[i] = r() * 260 * SK; this._sp.m[i] = 1.7 + r() * 1.3; this._sp.L[i] = (8 + r() * 30) * SK * 0.7; this._sp.c[i] = r() < 0.5 ? 0 : 1;
      }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3)); geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
      this._streaks = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      this._streaks.frustumCulled = false; this.roadGroup.add(this._streaks);
      /* far colossi: huge dark megastructures rising from an abyss, drifting past at a little over road speed (parallax) */
      const side = new THREE.MeshBasicMaterial({ color: 0x0a1226 }), cap = new THREE.MeshBasicMaterial({ color: 0x1f2a4a }), bg = new THREE.BoxGeometry(1, 1, 1);
      this._far = [];
      for (let i = 0; i < f; i++) {
        const m = new THREE.Mesh(bg, [side, side, cap, side, side, side]), s = i % 2 ? 1 : -1;
        const h = (FAR_H0 + r() * FAR_HR) * ENV_K, w = h * 0.22; m.scale.set(w, h, w); m.userData.sd = s; this.roadGroup.add(m);
        this._far.push({ m, bx: s * (ROAD_HALF_W + (FAR_LAT0 + r() * FAR_LATR) * ENV_K + w / 2), h, ph: r() * FAR_R, k: 1.0 + r() * 0.12 });
      }
    },
    _updateSpeed(t) {
      const sp = this._sp, n = this._sN, SK = SPEED_K, R = 260 * SK, Z = Z_PER_S, c = this._tmp, b = this._base;
      const pa = this._streaks.geometry.attributes.position.array, ca = this._streaks.geometry.attributes.color.array;
      for (let i = 0; i < n; i++) {
        const q = sp.m[i], z = -240 * SK + (((sp.ph[i] + t * Z * q) % R) + R) % R, len = sp.L[i] * q;
        this._c(t + Math.max(0, -z) / Z, c); const ox = (c.x - b.x) * 0.6, oy = (c.y - b.y) * 0.6;
        const x = sp.bx[i] + ox, y = sp.by[i] + oy, f = Math.min(1, (240 * SK + z) / (50 * SK)) * Math.max(0, Math.min(1, (24 * ROAD_K - z) / (25 * SK))), k = f * 0.4, j = i * 6;
        pa[j] = x; pa[j + 1] = y; pa[j + 2] = z; pa[j + 3] = x; pa[j + 4] = y; pa[j + 5] = z - len;
        ca[j] = sp.c[i] ? 0.55 * k : 0.85 * k; ca[j + 1] = sp.c[i] ? 0.68 * k : 0.78 * k; ca[j + 2] = sp.c[i] ? 0.85 * k : 0.7 * k; ca[j + 3] = ca[j + 4] = ca[j + 5] = 0;
      }
      this._streaks.geometry.attributes.position.needsUpdate = true; this._streaks.geometry.attributes.color.needsUpdate = true;
      for (const o of this._far) {
        const z = -FAR_Z0 + (((o.ph + t * Z * o.k) % FAR_R) + FAR_R) % FAR_R; this._c(t + Math.max(0, -z) / Z, c);
        o.m.position.set(o.bx + (c.x - b.x) * 0.5, (c.y - b.y) * 0.5 - FAR_BOT * ENV_K + o.h / 2, z);
      }
    },

    _updateRoad(t) {
      const N = this._rows, span = T_BACK + ROAD_AHEAD, W = ROAD_HALF_W, b = this._base, c = this._tmp;
      const rp = this._ribbon.geometry.attributes.position.array, el = this._edgeL.geometry.attributes.position.array, er = this._edgeR.geometry.attributes.position.array;
      for (let i = 0; i < N; i++) {
        const tau = t - T_BACK + i * span / (N - 1); this._c(tau, c);
        const rx = c.x - b.x, ry = c.y - b.y, z = -(tau - t) * Z_PER_S;
        rp[6 * i] = rx - W; rp[6 * i + 1] = ry; rp[6 * i + 2] = z; rp[6 * i + 3] = rx + W; rp[6 * i + 4] = ry; rp[6 * i + 5] = z;
        el[3 * i] = rx - W; el[3 * i + 1] = ry + 0.02; el[3 * i + 2] = z; er[3 * i] = rx + W; er[3 * i + 1] = ry + 0.02; er[3 * i + 2] = z;
      }
      const ua = this._ribbon.geometry.attributes.uv.array;
      for (let i = 0; i < N; i++) { const tau = t - T_BACK + i * span / (N - 1), v = tau * Z_PER_S / (TILE * 2 * LONG); ua[4 * i] = 0; ua[4 * i + 1] = v; ua[4 * i + 2] = W / TILE; ua[4 * i + 3] = v; }
      this._ribbon.geometry.attributes.uv.needsUpdate = true; this._ribbon.material.uniforms.uT.value = t;
      this._ribbon.geometry.attributes.position.needsUpdate = true; this._edgeL.geometry.attributes.position.needsUpdate = true; this._edgeR.geometry.attributes.position.needsUpdate = true;

      // centre dashes, anchored to absolute time
      const P = this._dashPeriod, dp = this._dash.geometry.attributes.position.array; let n = 0;
      for (let k = Math.ceil((t - T_BACK) / P); k * P < t + T_VIS && n < this._dashMax; k++, n++) {
        const t0 = k * P, t1 = t0 + P * 0.45;
        this._c(t0, c); dp[6 * n] = c.x - b.x; dp[6 * n + 1] = c.y - b.y + 0.02; dp[6 * n + 2] = -(t0 - t) * Z_PER_S;
        this._c(t1, c); dp[6 * n + 3] = c.x - b.x; dp[6 * n + 4] = c.y - b.y + 0.02; dp[6 * n + 5] = -(t1 - t) * Z_PER_S;
      }
      this._dash.geometry.setDrawRange(0, n * 2); this._dash.geometry.attributes.position.needsUpdate = true;

      // beat lines across the road (bar lines brighter), anchored to the beat grid
      const cm = this._cm;
      let nb = 0, nr = 0; const bp = this._beat.geometry.attributes.position.array, rpb = this._bar.geometry.attributes.position.array;
      if (cm) {
        const per = 60 / cm.bpm;
        for (let k = Math.ceil((t - T_BACK - cm.beatOffset) / per); ; k++) {
          const tb = cm.beatOffset + k * per; if (tb > t + T_VIS || nb >= this._beatMax || nr >= this._beatMax) break;
          const mb = ((((tb - cm.startMark) / per) % cm.beatsPerBar) + cm.beatsPerBar) % cm.beatsPerBar, isBar = mb < 0.02 || mb > cm.beatsPerBar - 0.02;
          this._c(tb, c); const rx = c.x - b.x, ry = c.y - b.y + 0.03, z = -(tb - t) * Z_PER_S, arr = isBar ? rpb : bp, j = isBar ? nr++ : nb++;
          arr[6 * j] = rx - W; arr[6 * j + 1] = ry; arr[6 * j + 2] = z; arr[6 * j + 3] = rx + W; arr[6 * j + 4] = ry; arr[6 * j + 5] = z;
        }
      }
      this._beat.geometry.setDrawRange(0, nb * 2); this._beat.geometry.attributes.position.needsUpdate = true;
      this._bar.geometry.setDrawRange(0, nr * 2); this._bar.geometry.attributes.position.needsUpdate = true;

      // pylons
      const st = this._pylonStep; let pi = 0;
      // los postes toman los dos colores del nivel (un color por lado)
      const pc = { 'cry-me-a-reverb': [0x3f6bff, 0xa347ff], 'nueva-anormalidad': [0xc9660c, 0x4f8f1e], 'ganimedes': [0x6fa8e0, 0xd08a30] }[cm.world];
      if (pc && this._pylons.length > 1) { this._pylons[0].m.material.color.setHex(pc[0]); this._pylons[1].m.material.color.setHex(pc[1]); }
      for (let k = Math.ceil((t - T_BACK) / st); k * st < t + T_VIS; k++) {
        const tau = k * st; this._c(tau, c); const rx = c.x - b.x, ry = c.y - b.y, z = -(tau - t) * Z_PER_S;
        for (let s = 0; s < 2 && pi < this._pylons.length; s++, pi++) { const p = this._pylons[pi]; p.m.visible = true; p.m.position.set(rx + p.side * (W + 1.5 * ROAD_K), ry + PYL_H / 2, z); }
      }
      for (; pi < this._pylons.length; pi++) this._pylons[pi].m.visible = false;
      const ts = this._towerStep; let ti = 0;
      const fk = root.FLIGHT ? root.FLIGHT.k(t) : 0;   // vuelo: las torres cercanas se achican (?torres=arriba|entre)
      for (let k = Math.ceil((t - T_BACK) / ts); k * ts < t + T_VIS; k++) {
        const tau = k * ts; this._c(tau, c); const rx = c.x - b.x, ry = c.y - b.y, z = -(tau - t) * Z_PER_S;
        for (let s = 0; s < 2 && ti < this._towers.length; s++, ti++) {
          const m = this._towers[ti], top0 = (TW_TOP0 + h01(k * 2 + s) * TW_TOPR) * ENV_K, top = fk ? lerp(top0, root.FLIGHT.top(h01(k * 2 + s)), fk) : top0, bot = TW_BOT * ENV_K, H = top + bot, sd = s ? 1 : -1, bw = H * 0.2 / 2.2;
          m.visible = true; m.userData.sd = sd; m.userData.k = k * 2 + s; m.scale.set(bw, H, bw);
          m.position.set(rx + sd * (W + (TW_GAP0 + h01(k * 3 + s + 7) * TW_GAPR) * ENV_K + 1.1 * bw), ry - bot + H / 2, z);
        }
      }
      for (; ti < this._towers.length; ti++) this._towers[ti].visible = false;
      this._updateSpeed(t);
    },

    /* =====================================================================================================
       SCENERY DIRECTOR (rd-v2). All motion is a function of song time t, never of frame time.
       Pools: one clone per (category, piece, index) with its own materials (so opacity and fog are per instance).
       Every pooled object touched this frame is shown; the rest are hidden at the end of _dirUpdate.
       ===================================================================================================== */
    _dirThemeFor() { const w = this._cm && this._cm.world; return THEMES[w] || THEMES['default']; },
    _dirNeed(key) {
      const D = this._dir; if (!D || D.tmpl[key] !== undefined || D.load[key]) return;
      const def = this.env && this.env.pieces && this.env.pieces[key];
      if (!def) { D.tmpl[key] = null; return; }
      D.load[key] = true;
      const test = key === 'traffic_convoy' && /[?&]carguero=1/.test(location.search);   // prueba Tripo: reemplaza al convoy
      this._load(test ? 'profiles/hd/env/traffic_carguero_test.glb' : (def[PROFILES[this.profile].glb] || def.hd).glb).then(s => { D.tmpl[key] = s || null; }).catch(() => { D.tmpl[key] = null; });
    },
    _dirPrep() {
      const th = this._dirThemeFor(), keys = new Set(['gantry', 'skysign', 'manta', 'shoal_fish'].concat(TRAFFIC, th.far, th.land, th.holo, th.neon, SIL_KEYS));
      keys.forEach(k => this._dirNeed(k));
    },
    /* returns the pooled instance, or null while its GLB is still loading / missing. fog=false for far pieces (the scene fog ends at 190 u) */
    _dirGet(cat, key, i, fog) {
      const D = this._dir, tm = D.tmpl[key];
      if (!tm) { if (tm === undefined) this._dirNeed(key); return null; }
      const id = cat + '/' + key, pool = D.pool[id] || (D.pool[id] = []);
      while (pool.length <= i) {
        const o = tm.clone(true);
        o.traverse(n => {
          if (!n.isMesh) return;
          n.material = Array.isArray(n.material) ? n.material.map(m => m.clone()) : n.material.clone();
          (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => { m.fog = !!fog; m.userData.base = m.opacity; m.userData.tr = m.transparent; });
          n.frustumCulled = false;
        });
        o.visible = false; o.userData.a = 1; this.dirGroup.add(o); pool.push(o);
      }
      const o = pool[i]; o.userData.f = D.frame; o.visible = true; return o;
    },
    _dirAlpha(o, a) {
      a = Math.max(0, Math.min(1, a));
      if (Math.abs(o.userData.a - a) < 0.004) return;
      o.userData.a = a;
      o.traverse(n => {
        if (!n.isMesh) return;
        (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => { m.opacity = (m.userData.base === undefined ? 1 : m.userData.base) * a; m.transparent = !!m.userData.tr || a < 0.999; });
      });
      if (a < 0.01) o.visible = false;
    },
    /* sideways drift so a far object follows the road's bend a little (parallax), at the depth z it sits at */
    _bend(t, z, k) { const c = this._c(t + Math.max(0, -z) / Z_PER_S, this._tmp), b = this._base, o = this._bd; o.x = (c.x - b.x) * k; o.y = (c.y - b.y) * k; return o; },
    /* height the group origin needs so no part of the model (at its current roll and pitch) goes under the road */
    _clear(group) {
      const rig = group.children[0]; if (!rig || !rig.children.length) return 0;
      if (group.userData.boxRig !== rig || group.userData.boxN !== rig.children.length) {
        const q = group.quaternion.clone(), p = group.position.clone();
        group.position.set(0, 0, 0); group.quaternion.identity(); group.updateMatrixWorld(true);
        group.userData.box = new THREE.Box3().setFromObject(rig); group.userData.boxRig = rig; group.userData.boxN = rig.children.length;
        group.position.copy(p); group.quaternion.copy(q);
      }
      const b = group.userData.box, v = this._clearV || (this._clearV = new THREE.Vector3()); let low = 0;
      for (let i = 0; i < 8; i++) { v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyEuler(group.rotation); low = Math.min(low, v.y); }
      return -low;
    },
    /* put an object on the road at song time tau: lat = sideways from the road centre, lift = height over the road */
    _place(o, tau, t, lat, lift, yawX) {
      const c = this._c(tau, this._tmp), sl = this._dc(tau, this._slope), b = this._base;
      o.position.set(c.x - b.x + lat, c.y - b.y + lift, -(tau - t) * Z_PER_S);
      o.rotation.set(Math.atan2(sl.y, Z_PER_S) * 0.6, Math.atan2(-sl.x, Z_PER_S) + (yawX || 0), 0);
    },
    /* items on a regular grid of song time inside [t - T_BACK, t + win]: cb(k, tau) */
    _dirSlots(t, interval, off, win, cb) {
      const cm = this._cm; if (interval <= 0) return;
      for (let k = Math.ceil((t - T_BACK - off) / interval); ; k++) {
        const tau = off + k * interval; if (tau > t + win) break;
        if (tau < cm.startMark - 4 || tau > cm.duration - 1) continue;
        cb(k, tau);
      }
    },

    _dirUpdate(t, run) {
      const D = this._dir, cm = this._cm; if (!D || !cm || !this.env) return;
      D.frame++;
      const P = PROFILES[this.profile].dir, th = this._dirThemeFor(), W = ROAD_HALF_W;
      const per = 60 / cm.bpm, bar = cm.beatsPerBar * per, m0 = cm.startMark;
      const ph = (((t - cm.beatOffset) / per) % 1 + 1) % 1, pulse = Math.pow(1 - ph, 3);
      const mod = (a, n) => ((a % n) + n) % n;
      const sideOf = k => (Math.abs(k) & 1) ? 1 : -1;
      /* reglas de movimiento (por ahora solo Nueva Anormalidad, ?reglas=0 las apaga): lo fijo queda quieto y lo que
         se mueve va por el eje del viaje. Derecha avanza con la nave, izquierda viene de frente. */
      const rules = cm.world === 'nueva-anormalidad' && !/[?&]reglas=0/.test(QS);
      const fly = root.FLIGHT ? root.FLIGHT.k(t) * ROAD_HALF_W * 3 : 0;   // compensa la bajada de la ciudad en el vuelo

      /* --- overhead: gantries every 4 bars, floating signs in between (they pass above the camera and the ship) --- */
      {
        const I = (P.sky ? 2 : 4) * bar, win = ROAD_AHEAD, N = Math.ceil((T_BACK + win) / I) + 1;
        this._dirSlots(t, I, m0 + 2 * bar, win, (k, tau) => {
          const o = this._dirGet('ovh', 'gantry', mod(k, N), true); if (!o) return;
          this._place(o, tau, t, 0, 0, 0); o.scale.setScalar(GANTRY_S);
        });
        if (P.sky) this._dirSlots(t, I, m0 + 4 * bar, win, (k, tau) => {
          const o = this._dirGet('ovh', 'skysign', mod(k, N), true); if (!o) return;
          this._place(o, tau, t, 0, (12.5 + Math.sin(t * 1.1 + k) * 0.6) * GANTRY_S, 0); o.rotation.z = Math.sin(t * 0.9 + k) * 0.06; o.scale.setScalar(1.15 * GANTRY_S);
        });
      }
      /* --- side neon signs every 2 bars, alternating sides, turned toward the road --- */
      {
        const kinds = th.neon, L = kinds.length, I = bar, win = ROAD_AHEAD * 0.8, N = Math.ceil((T_BACK + win) / (I * L)) + 1;
        this._dirSlots(t, I, m0 + bar, win, (k, tau) => {
          const kind = kinds[mod(k, L)], o = this._dirGet('neon', kind, mod(Math.floor(k / L), N), true); if (!o) return;
          const side = sideOf(k); this._place(o, tau, t, side * (W + 5.5 * PS), 3.4 * PS, -side * 0.6);
          const s = (NEON_SCALE[kind] || 1.3) * PS; o.scale.set(s, s * (kind === 'neon_bars' ? 1 + 0.22 * pulse : 1), s);
        });
      }
      /* --- holograms leaning over the road, flickering; the wave bars jump on the beat --- */
      if (P.holo || th.holo.indexOf('holo_wave') >= 0) {
        const kinds = P.holo ? th.holo : ['holo_wave'], L = kinds.length, I = (P.holo ? 3 : 6) * bar, win = ROAD_AHEAD * 0.9, N = Math.ceil((T_BACK + win) / (I * L)) + 1;
        this._dirSlots(t, I, m0 + 3 * bar, win, (k, tau) => {
          const kind = kinds[mod(k, L)], o = this._dirGet('holo', kind, mod(Math.floor(k / L), N), true); if (!o) return;
          const side = sideOf(k + 1); this._place(o, tau, t, side * (W + 9 * PS), -1.5 * PS, 0);
          o.rotation.z = side * 0.28; o.scale.setScalar(2.4 * PS); if (kind === 'holo_wave') o.scale.y = 2.4 * PS * (1 + 0.4 * pulse);
          this._dirAlpha(o, 0.72 + 0.28 * Math.sin(t * 23 + k * 7) * Math.sin(t * 5.3 + k));
        });
      }
      /* --- per-level landmarks (crystals / monolith) further out, big, slowly turning --- */
      if (P.land) {
        const kinds = th.land, L = kinds.length, I = 4 * bar, win = ROAD_AHEAD, N = Math.ceil((T_BACK + win) / (I * L)) + 1;
        this._dirSlots(t, I, m0 + 5 * bar, win, (k, tau) => {
          const kind = kinds[mod(k, L)], o = this._dirGet('land', kind, mod(Math.floor(k / L), N), true); if (!o) return;
          const side = sideOf(k); this._place(o, tau, t, side * (W + (28 + h01(k) * 14) * PS), -10 * PS, 0);
          if (!rules) o.rotation.y += t * 0.05; o.scale.setScalar(1.6 * PS);
        });
      }
      /* --- far parallax: giant pieces approach slowly from the horizon and fade out before they reach the lane --- */
      for (let i = 0; i < P.far; i++) {
        const rate = (8 + ((i * 3) % 4)) * SPEED_K * 1.5, span = 2000, cyc = span / rate, off = i * cyc * 0.37, u = ((t + off) % cyc) / cyc, n = Math.floor((t + off) / cyc);
        const key = th.far[mod(i + n, th.far.length)], spec = FARSPEC[key] || { x: 150, y: 0, s: 1 }, o = this._dirGet('far', key, i, false); if (!o) continue;
        const side = ((n + i) & 1) ? 1 : -1, z = -2600 + u * span, bd = this._bend(t, z, 0.4);
        o.position.set(side * spec.x * FS + bd.x, spec.y * FS + bd.y, z); o.scale.setScalar(spec.s * FS);
        o.rotation.set(0, (spec.spin ? t * 0.03 : 0) - side * 0.25, 0);
        this._dirAlpha(o, ss(u / 0.12) * (1 - ss((u - 0.7) / 0.3)));
      }
      /* --- far traffic crossing: small craft, convoys and drones sliding across the horizon --- */
      for (let i = 0; i < P.traffic; i++) {
        const key = TRAFFIC[i % 3], Pt = 15 + 3.5 * i, off = i * 5.3, u = ((t + off) % Pt) / Pt, n = Math.floor((t + off) / Pt);
        const o = this._dirGet('trf', key, Math.floor(i / 3), false); if (!o) continue;
        if (rules) {
          const side = (i & 1) ? -1 : 1, span = 900, run = span + 40;
          const vrel = Z_PER_S * (side > 0 ? 0.3 : 1.4);                 // los alcanzás despacio / te cruzan rápido
          const d = span - ((t * vrel + i * run / P.traffic) % run), tau = t + d / Z_PER_S, c = this._c(tau, this._tmp);
          const lat = side * (ROAD_HALF_W + 16 + (i % 3) * 8), h = 16 + (i % 3) * 6;
          o.position.set(c.x - this._base.x + lat, c.y - this._base.y + h + fly, -d);
          o.rotation.set(0, side > 0 ? 0 : Math.PI, 0); o.scale.setScalar(TRAFFIC_SCALE[key] * 0.45);
          this._dirAlpha(o, 1 - ss((d - 0.75 * span) / (0.25 * span)));
          continue;
        }
        const dir = ((n + i) & 1) ? 1 : -1, z = -(230 + (i % 4) * 40) * FK, bd = this._bend(t, z, 0.3);
        o.position.set((u * 2 - 1) * 300 * FK * dir + bd.x, (14 + ((i * 13) % 34) + (key === 'traffic_drone' ? Math.sin(t * 2 + i) * 2 : 0)) * FK + bd.y, z);
        o.rotation.set(0, dir > 0 ? -Math.PI / 2 : Math.PI / 2, 0); o.scale.setScalar(TRAFFIC_SCALE[key] * FK);
        this._dirAlpha(o, fadeUV(u, 0.08));
      }
      /* --- creatures: manta gliding across the sky, and a shoal of light fish --- */
      for (let j = 0; j < P.manta; j++) {
        const Pm = 36 + 10 * j, off = j * 17, u = ((t + off) % Pm) / Pm, n = Math.floor((t + off) / Pm), o = this._dirGet('cre', 'manta', j, false); if (!o) continue;
        const dir = ((n + j) & 1) ? 1 : -1, z = -(190 + j * 60) * FK, bd = this._bend(t, z, 0.3);
        o.position.set((u * 2 - 1) * 220 * FK * dir + bd.x, (48 + 12 * Math.sin(u * 6 + j)) * FK + bd.y, z);
        o.rotation.set(0, dir > 0 ? -Math.PI / 2 : Math.PI / 2, Math.sin(t * 1.7 + j) * 0.18); o.scale.setScalar(2.4 * FK);
        if (rules) {   // la manta te pasa por arriba, en el sentido del viaje
          o.position.set(dir * (50 + j * 25) * FK * 0.5, (30 + 3 * Math.sin(u * 6 + j)) * FK + bd.y, (60 - u * 700) * FK * 0.5);
          o.rotation.y = 0;
        }
        this._dirAlpha(o, fadeUV(u, 0.1));
      }
      if (P.fish > 0) {
        const Pf = 30, u = (t % Pf) / Pf, n = Math.floor(t / Pf), dir = (n & 1) ? 1 : -1, cx = (u * 2 - 1) * 180 * FK * dir, cy = (24 + 6 * Math.sin(t * 0.5)) * FK, z = -150 * FK, bd = this._bend(t, z, 0.3);
        const head = dir > 0 ? -Math.PI / 2 : Math.PI / 2, a = fadeUV(u, 0.1);
        for (let i = 0; i < P.fish; i++) {
          const o = this._dirGet('cre', 'shoal_fish', i, false); if (!o) break;
          const ang = i * 2.399, rr = (6 + (i % 4) * 3) * FK;
          o.position.set(cx + Math.cos(ang) * rr + bd.x, cy + Math.sin(ang * 1.3) * 4 * FK + Math.sin(t * 2 + i) * 1.2 * FK + bd.y, z + ((i % 5) - 2) * 5 * FK);
          o.rotation.set(0, head + Math.sin(t * 2.2 + i) * 0.25, 0); o.scale.setScalar(1.8 * FK); this._dirAlpha(o, a);
          if (rules) {   // el cardumen acompaña y se adelanta
            o.position.x = dir * 45 * FK + Math.cos(ang) * rr; o.position.z = (30 - u * 420) * FK + ((i % 5) - 2) * 5 * FK;
            o.rotation.y = Math.sin(t * 2.2 + i) * 0.25;
          }
        }
      }
      /* --- silences: the big set piece is no longer a still blob: it enters from the horizon and flies past to one side --- */
      if (run && run.flying) {
        if (D.silT0 === null) { D.silT0 = t; D.silBase++; }
        const p = Math.max(0, (t - D.silT0) / SIL_D), idx = Math.floor(p), u = p - idx, sel = D.silBase + idx;
        const key = SIL_KEYS[mod(sel, SIL_KEYS.length)], spec = SILSPEC[key], o = spec && this._dirGet('sil', key, 0, false);
        if (o) {
          const side = (sel & 1) ? 1 : -1, z = lerp(-2800, 220, u), bd = this._bend(t, Math.min(z, -20), 0.4);
          o.position.set(side * spec.x * SILK * (1 - 0.5 * ss(u)) + bd.x, spec.y * SILK + bd.y, z);
          o.rotation.set(0, t * 0.1 + side * 0.4, 0); o.scale.setScalar(spec.s * SILK);
          this._dirAlpha(o, fadeUV(u, 0.18) * spec.a);
        }
      } else D.silT0 = null;

      for (const id in D.pool) for (const o of D.pool[id]) if (o.userData.f !== D.frame) o.visible = false;
    },

    /* ---------- pools ---------- */
    _gate() {
      let g = this._gates.find(x => !x.inUse);
      if (!g) {
        const inst = this.gateStyle === 'nova' ? makeNova(PROFILES[this.profile], this.glow) : makeMercury(PROFILES[this.profile], this.envMap);
        this.cueGroup.add(inst.group); g = { inst, inUse: false, id: this._gates.length }; this._gates.push(g);
      }
      g.inUse = true; g.inst.group.visible = true; return g;
    },
    _pad(state) {
      const COL = { pending: 0xb9a98a, perfect: 0x7fe3a0, good: 0xf2c75c, miss: 0xf0605a };
      let p = this._pads.find(x => !x.inUse);
      if (!p) { const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); this.cueGroup.add(mesh); p = { mesh, inUse: false }; this._pads.push(p); }
      p.inUse = true; p.mesh.visible = true; p.mesh.material.color.setHex(COL[state] || COL.pending); return p.mesh;
    },
    _pulse(state) {
      const COL = { pending: 0xfff0d8, perfect: 0x7fe3a0, good: 0xf2c75c, miss: 0xf0605a };
      let m = this._pulses.find(x => !x.inUse);
      if (!m) { const mesh = new THREE.Mesh(new THREE.BoxGeometry(ROAD_HALF_W * 1.7, 0.12, 0.12), new THREE.MeshBasicMaterial({ transparent: true })); mesh.rotation.order = 'YXZ'; this.cueGroup.add(mesh); m = { mesh, inUse: false }; this._pulses.push(m); }
      m.inUse = true; m.mesh.visible = true; m.mesh.material.color.setHex(COL[state] || COL.pending); return m.mesh;
    },

    _perf() { // frame-rate guard: if the average frame is slower than ~28 fps for 3 s, drop the pixel ratio once
      const n = performance.now();
      if (this._pn) { const d = n - this._pn; if (d < 250) { this._pa += d; this._pc++; if (this._pa > 3000) {
        if (this._pa / this._pc > 36 && this._pr > 1 && !this._prDropped) { this._pr = 1; this._prDropped = true; this.resize(this._w, this._h); }
        this._pa = 0; this._pc = 0; } } }
      this._pn = n;
    },

    /* ctx: {run, cm, t, cp (CINE.pose), cam (0..1), op (outro 0..1), dt, ghostPath} */
    render(ctx) {
      if (!this.ready) return;
      const { run, t, cp, cam, op, dt, ghostPath } = ctx;
      this._perf();
      if (ctx.cm && ctx.cm !== this._cm) this.setWorld(ctx.cm, run.tier);
      this._c(t, this._base);
      this._updateRoad(t);
      try { this._dirUpdate(t, run); } catch (e) { if (!this._dirErr) { this._dirErr = true; console.warn('scenery director failed (game continues without it)', e); } }

      if (this._shipReady) {
        this.shipGroup.visible = true;
        this.shipGroup.position.x = run.ship.x * LANE;
        this.shipGroup.scale.setScalar(SHIP_K);
        this.shipGroup.position.y = Math.max(HOVER_SHIP, this._clear(this.shipGroup) + 0.3 * SHIP_K) + run.lift * 2.4 * ROAD_K;
        this.shipGroup.rotation.set(run.pitch, 0, run.roll);
      } else this.shipGroup.visible = false;

      if (root.AURA) { try { root.AURA.apply(this, t, cm, run); } catch (e) { root.AURA.fail(e); } }

      /* centre reticle: a small diamond on the road at the ship's centre line = the only point the gates judge */
      if (!this._ret) {
        this._ret = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.26, 4), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
        this._ret.scale.setScalar(ROAD_K); this._ret.rotation.x = -Math.PI / 2; this._ret.rotation.z = Math.PI / 4; this.cueGroup.add(this._ret);
      }
      this._ret.visible = !!this._shipReady; this._ret.position.set(run.ship.x * LANE, 0.06, 0);
      let gx = null;
      if (ghostPath) gx = RESPROG.ghostX(ghostPath, t);
      if (gx != null && this.ghostGroup.children.length) {
        this.ghostGroup.visible = true; this.ghostGroup.position.set(gx * LANE, HOVER_GHOST, 0); this.ghostGroup.scale.setScalar(SHIP_K);
      } else this.ghostGroup.visible = false;

      // chase camera. It also leans a little into the road ahead (D-23), capped so cues never leave the frame.
      const RK = ROAD_K, base = this.portrait ? { dist: 21 * RK, height: 6.6 * RK } : { dist: 14 * RK, height: 4.6 * RK };
      const dist = base.dist - 6 * RK * cam, height = base.height - 1.2 * RK * cam;
      const la = this._c(t + 0.9, this._tmp), lx = Math.max(-5 * RK, Math.min(5 * RK, (la.x - this._base.x) * 0.22)), ly = Math.max(-2 * RK, Math.min(2 * RK, (la.y - this._base.y) * 0.3));
      this.camera.position.set(this.shipGroup.position.x * 0.35 + (cp ? cp.yaw * 10 * RK : 0), height, dist * (1 - 0.3 * (op || 0)));
      this.camera.rotation.z = -run.roll * 0.2 * cam + (cp ? cp.roll : 0);
      this.camera.lookAt(this.shipGroup.position.x * 0.2 + lx, 1.2 * RK + ly, -18 * RK * 1.5 * (1 - 0.4 * cam));

      // cues: z from song time (D-17: linear in time-to-arrival), x/y from the road curve at that time
      this._gates.forEach(g => { g.inUse = false; g.inst.group.visible = false; });
      this._pads.forEach(p => { p.inUse = false; p.mesh.visible = false; });
      this._pulses.forEach(p => { p.inUse = false; p.mesh.visible = false; });
      /* R2: the drawn gate is exactly the Good zone (core: span * HIT_CORE), judged on the ship's centre line only */
      const core = run.cfg && run.cfg.core != null ? run.cfg.core : ((root.RES && root.RES.HIT_CORE) || 0.6);
      const R = Math.max(0.55 * ROAD_K, (run.cfg ? run.cfg.span : 0.2) * core * LANE), cues = run.cues, sl = this._slope, c = this._tmp;
      for (let i = Math.max(0, run.next - 8); i < cues.length; i++) {
        const q = cues[i], u = q.t - t; if (u > T_AHEAD - 0.1) break; if (u < -0.4) continue;
        const k = u < 0 ? Math.min(1, -u / 0.4) : 0, fade = Math.min(1, (T_AHEAD - 0.1 - u) / 0.5), alpha = Math.max(0, (1 - k) * Math.max(0, fade));
        const tau = Math.max(q.t, t); this._c(tau, c); this._dc(tau, sl);
        const rx = c.x - this._base.x, ry = c.y - this._base.y, z = -(tau - t) * Z_PER_S;
        const yaw = Math.atan2(-sl.x, Z_PER_S), pit = Math.atan2(sl.y, Z_PER_S);
        if (q.type === 'ring') {
          const px = rx + q.x * LANE, g = this._gate();
          g.inst.group.position.set(px, ry + HOVER_SHIP + 0.2 * SHIP_K, z); g.inst.group.rotation.set(pit, yaw, 0);
          const bc = 1 + 3 * ss(Math.max(0, u) / T_AHEAD);   // far gates: only the decorative rings and the pad grow, the Good ring stays exact (D-34)
          g.inst.update({ state: q.state, alpha, R, t, k, id: g.id, bc });
          const pad = this._pad(q.state); pad.position.set(px, ry + 0.04, z); pad.rotation.set(-Math.PI / 2 + pit, 0, 0); pad.scale.set(2 * R * DECOR * bc, 2.2 * ROAD_K * 1.5 * bc, 1); pad.material.opacity = 0.22 * alpha;
        } else if (!this._wallFx) {   // the old flat bar is replaced by the energy wall (energywall.js)
          const mesh = this._pulse(q.state); mesh.position.set(rx, ry + HOVER_SHIP, z); mesh.rotation.set(pit, yaw, 0); mesh.material.opacity = alpha;
        }
      }
      if (this._cine) { try { this._cine.frame(ctx); } catch (e) { if (!this._cineErr) { this._cineErr = true; console.warn('cine frame failed', e); } } }
      if (root.FAUNA) { try { root.FAUNA.apply(this, t, cm, Z_PER_S); } catch (e) { root.FAUNA.fail(e); } }
      if (root.TUNNEL) { try { root.TUNNEL.apply(this, t, cm, Z_PER_S); } catch (e) { root.TUNNEL.fail(e); } }
      if (root.PARALLAX) { try { root.PARALLAX.apply(this, t, cm.world, run.ship.x); } catch (e) { root.PARALLAX.fail(e); } }
      if (root.FLIGHT) { this._zps = Z_PER_S; try { root.FLIGHT.apply(this, t); } catch (e) { if (!this._flErr) { this._flErr = true; console.warn('flight failed (game continues)', e); } } }
      if (this._cine && this._cine.ok && !this._cineErr) { try { this._cine.render(); } catch (e) { this._cineErr = true; console.warn('cine render failed, plain render from now on', e); this.renderer.render(this.scene, this.camera); } }
      else this.renderer.render(this.scene, this.camera);
    },

    /* ---------- energy wall adapter (profiles/hd/energywall.js) ----------
       Same road math as the cues: a point at song time tau is (rx, ry, z) with rx/ry from _c(tau) minus the centre
       at the current time, and z = -(tau - t) * Z_PER_S. The frame comes from the road's own tangent (_dc), so a wall
       sits exactly on the road where the ship will be. */
    setFxClock(t) { this._t = t; },
    fxAdapter() {
      this._wallFx = true;
      const self = this, p0 = new THREE.Vector3(), tc = { x: 0, y: 0 }, tb = { x: 0, y: 0 }, dv = { x: 0, y: 0 };
      const R = { x: 1, y: 0, z: 0 };
      return {
        scene: this.scene, camera: this.camera, look: 2.0, fxScale: ROAD_K * 2, shipScale: SHIP_K,
        roadWidth: () => 2 * ROAD_HALF_W,
        laneOffset: x => x * LANE,
        shipHeight: () => HOVER_SHIP,
        wallHeight: () => 3.4 * ROAD_K * 2.2,
        wingSpan: () => 1.2 * SHIP_K,
        scroll: v => v.set(0, 0, Z_PER_S),
        viewportHeight: () => (self.renderer && self.renderer.domElement ? self.renderer.domElement.height : innerHeight),
        frameAt(dt, o) {
          const t = self._t || 0, tau = t + dt;
          self._c(tau, tc); self._c(t, tb); self._dc(tau, dv);
          // road point, on the surface (ry is the road's height relative to the current centre)
          o.p.set(tc.x - tb.x, tc.y - tb.y + 0.02, -(tau - t) * Z_PER_S);
          // forward = along the road (away from the camera), from the centre's slope
          let fx = dv.x, fy = dv.y, fz = -Z_PER_S; const m = Math.hypot(fx, fy, fz);
          fx /= m; fy /= m; fz /= m;
          o.f.set(fx, fy, fz);
          // right = forward x up, up = right x forward (keeps the wall upright on a slope)
          o.r.set(-fz, 0, fx).normalize();
          o.u.set(o.r.y * fz - o.r.z * fy, o.r.z * fx - o.r.x * fz, o.r.x * fy - o.r.y * fx).normalize();
          return o;
        }
      };
    },
    debug() {
      const D = this._dir, pools = {}; if (D) for (const id in D.pool) pools[id] = D.pool[id].length;
      return { profile: this.profile, gate: this.gateStyle, gates: this._gates.length, pads: this._pads.length, pr: this._pr, rows: this._rows,
        scenery: D ? { loaded: Object.keys(D.tmpl).filter(k => D.tmpl[k]).length, missing: Object.keys(D.tmpl).filter(k => D.tmpl[k] === null), pools, failed: !!this._dirErr } : null };
    }
  };
  root.RES3D = RES3D;
  RES3D.supported = supported;
  RES3D.PROFILES = PROFILES; RES3D.GATE_STYLES = GATE_STYLES; RES3D.THEMES = THEMES;
  RES3D._internals = { hash, rng, Z_PER_S, T_BACK, T_AHEAD, LANE, ROAD_HALF_W, SHIP_K, ROAD_K, SPEED_K, ENV_K };
})(typeof window !== 'undefined' ? window : globalThis);
