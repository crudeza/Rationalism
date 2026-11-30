/* RESONANCE profiles/hd/render3d.js — real Three.js renderer wired to the W3 ship kit (ships_manifest.json)
   and the W4 environment kit (env_manifest.json) for the silence set pieces. Additive and optional: index.html
   tries to init this; if it throws (no WebGL, a GLB 404s, a slow network) the game falls back to the existing
   core/cine.js 2D gray-box renderer and keeps playing — 3D must never block play, same rule as audio.

   Pivot convention: pivot_local in ships_manifest.json is in Blender's Z-up axes (a custom property set before
   each piece was exported). Every GLB was exported with each piece's own origin at world (0,0,0) first, using
   Blender's glTF exporter, which converts Blender -> glTF (Y-up) as (x, z, -y). bToThree() below applies the
   same conversion to pivot_local so a piece's mesh (already in glTF axes) lines up with its pivot position.

   v2 changes (first playtest feedback): the assembled ship faced backwards (engine toward the camera) — fixed
   with a constant 180° yaw baked into a "rig" group so it doesn't fight the per-frame pitch/roll. The ghost
   ship was too big/opaque and blocked play — shrunk and faded further. The GLB road tiles made the ship look
   "eaten" by the road surface — replaced with a translucent hover-road (procedural, no GLB) and the ship/ghost
   now hover a bit above it. */
(function (root) {
  const ENV_MANIFEST = 'env_manifest.json', SHIPS_MANIFEST = 'ships_manifest.json';
  const SLOTS = ['HULL', 'WING_L', 'WING_R', 'ENGINE', 'POD_L', 'POD_R', 'TRAIL', 'DECAL'];
  const ROAD_HALF_W = 7.2;        // playable half-width in world units
  const ROAD_SEG_LEN = 40;        // tile length; purely visual, independent of the GLB road kit now
  const ROAD_SEGS = 8;            // pooled segments, recycled -> an endless hover-road
  const ROAD_SPEED = 26;          // [TUNE] cosmetic scroll speed only, same spirit as the 2D beat-lines
  const LOOK_Z = 150, DMAX = 1.6, LOOK = 2.0; // DMAX/LOOK must match the values used in index.html's 2D path
  const HOVER_SHIP = 0.65, HOVER_GHOST = 0.4; // clearance above the translucent road so neither ship sinks into it
  const GHOST_ALPHA = 0.16, GHOST_SCALE = 0.5; // v2: smaller and fainter so it stops competing with real play
  const SIL_KEYS = ['nebula', 'ringed_planet', 'light_creature']; // cycles by flight index, one per silence/outro

  function bToThree(v) { return new THREE.Vector3(v[0], v[2], -v[1]); }

  function supported() {
    try {
      const c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl')))
        && typeof THREE !== 'undefined' && typeof THREE.GLTFLoader !== 'undefined';
    } catch (e) { return false; }
  }

  async function getJSON(u) { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); }

  const RES3D = {
    active: false, ready: false, profile: 'hd', portrait: false,
    scene: null, camera: null, renderer: null, ships: null, env: null,
    shipGroup: null, ghostGroup: null, roadGroup: null, cueGroup: null, silenceGroup: null,
    _cache: {}, _loader: null, _roadTiles: [], _ringPool: [], _gatePool: [], _silencePieces: {}, _silenceActive: null,
    _shipReady: false,

    setProfile(p) { this.profile = (p === 'lite') ? 'lite' : 'hd'; },

    async init(canvas) {
      if (!supported()) throw new Error('WebGL or GLTFLoader not available');
      const draco = new THREE.DRACOLoader();
      draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');
      this._loader = new THREE.GLTFLoader(); this._loader.setDRACOLoader(draco);

      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
      this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(58, innerWidth / Math.max(1, innerHeight), 0.1, 400);
      this.scene.add(new THREE.HemisphereLight(0x8fb8ff, 0x100818, 0.9));
      const sun = new THREE.DirectionalLight(0xbfe0ff, 1.1); sun.position.set(-8, 14, 6); this.scene.add(sun);

      this.roadGroup = new THREE.Group(); this.shipGroup = new THREE.Group(); this.ghostGroup = new THREE.Group();
      this.cueGroup = new THREE.Group(); this.silenceGroup = new THREE.Group();
      [this.roadGroup, this.silenceGroup, this.cueGroup, this.shipGroup, this.ghostGroup].forEach(gr => this.scene.add(gr));

      this.env = await getJSON(ENV_MANIFEST).catch(e => { console.warn('env manifest failed (silence pieces will be skipped)', e); return { pieces: {} }; });
      this.ships = await getJSON(SHIPS_MANIFEST);
      this._buildRoad();
      this.resize(innerWidth, innerHeight);
      this.ready = true; this.active = true;
    },

    resize(w, h) {
      if (!this.renderer) return;
      this.renderer.setSize(w, h, false);
      // portrait phones are narrow: a fixed FOV reads as "zoomed in" because the *horizontal* FOV shrinks with
      // the aspect ratio even though the vertical one doesn't — widen the FOV and back off a bit to compensate,
      // same idea as 05_BLENDER_KIT's "portrait gets its own camera" note for the 2D path.
      this.portrait = h > w;
      this.camera.fov = this.portrait ? 76 : 58;
      this.camera.aspect = w / Math.max(1, h); this.camera.updateProjectionMatrix();
    },

    async _load(path) {
      if (!path) return null;
      if (this._cache[path]) return this._cache[path];
      const p = new Promise((resolve, reject) => this._loader.load(path, g => resolve(g.scene), undefined, reject))
        .catch(e => { console.warn('GLB failed', path, e); return null; });
      this._cache[path] = p; return p;
    },

    _clone(obj, ghost) {
      const o = obj.clone(true);
      if (ghost) o.traverse(n => { if (n.isMesh) { n.material = n.material.clone(); n.material.transparent = true; n.material.opacity = GHOST_ALPHA; n.material.depthWrite = false; } });
      return o;
    },

    /* equipped: save.parts.equipped, e.g. {HULL:'gemini:HULL', WING_L:'halo:WING_L', ...} (ship builder, W5).
       Parts load into an inner "rig" group so a one-time facing fix (rotation.y) never fights the per-frame
       pitch/roll/position the main render loop sets directly on shipGroup/ghostGroup. */
    async buildShip(equipped, ghost) {
      const container = ghost ? this.ghostGroup : this.shipGroup;
      while (container.children.length) container.remove(container.children[0]);
      const rig = new THREE.Group();
      rig.rotation.y = Math.PI; // v2 fix: the assembled ship faced backwards (engine forward) — flip once, here
      if (ghost) rig.scale.setScalar(GHOST_SCALE);
      container.add(rig);
      const tasks = SLOTS.map(async slot => {
        const id = (equipped && equipped[slot]) || 'gemini:' + slot;
        const ship = id.split(':')[0];
        const def = this.ships.ships[ship] && this.ships.ships[ship].slots[slot];
        if (!def) return;
        const prof = def[this.profile] || def.hd;
        const scene = await this._load(prof.glb);
        if (!scene) return;
        const piece = this._clone(scene, ghost);
        piece.position.copy(bToThree(def.pivot_local || [0, 0, 0]));
        rig.add(piece);
      });
      await Promise.allSettled(tasks);
      if (!ghost) this._shipReady = true;
    },

    /* v2: the GLB road_straight/road_widen tiles visually "ate" the ship (opaque, same height). Replaced with a
       translucent hover-road: a faint plane plus neon edge lines and a dashed centre line, no GLB involved —
       easy to swap back to (or mix with) the real W4 road kit later once there's a look everyone likes. */
    _buildRoad() {
      const w = ROAD_HALF_W * 2;
      const mkTile = () => {
        const g = new THREE.Group();
        const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, ROAD_SEG_LEN),
          new THREE.MeshBasicMaterial({ color: 0x1b2030, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
        plane.rotation.x = -Math.PI / 2; g.add(plane);
        const edgeMat = new THREE.LineBasicMaterial({ color: 0x7cf, transparent: true, opacity: 0.55 });
        [-1, 1].forEach(side => {
          const pts = [new THREE.Vector3(side * w / 2, 0.02, -ROAD_SEG_LEN / 2), new THREE.Vector3(side * w / 2, 0.02, ROAD_SEG_LEN / 2)];
          g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), edgeMat));
        });
        const dash = new THREE.Line(new THREE.BufferGeometry().setFromPoints(
          [new THREE.Vector3(0, 0.02, -ROAD_SEG_LEN / 2), new THREE.Vector3(0, 0.02, ROAD_SEG_LEN / 2)]),
          new THREE.LineDashedMaterial({ color: 0x5a6688, dashSize: 1.4, gapSize: 1.2, transparent: true, opacity: 0.5 }));
        dash.computeLineDistances(); g.add(dash);
        return g;
      };
      for (let i = 0; i < ROAD_SEGS; i++) {
        const tile = mkTile(); tile.position.set(0, 0, -i * ROAD_SEG_LEN);
        this.roadGroup.add(tile); this._roadTiles.push(tile);
      }
    },

    _scrollRoad(dt) {
      const total = ROAD_SEGS * ROAD_SEG_LEN;
      this._roadTiles.forEach(t => { t.position.z += ROAD_SPEED * dt; if (t.position.z > ROAD_SEG_LEN * 1.2) t.position.z -= total; });
    },

    async _silencePiece(key) {
      if (this._silencePieces[key]) return this._silencePieces[key];
      const def = this.env.pieces[key]; if (!def) return null;
      const scene = await this._load((def[this.profile] || def.hd).glb);
      const obj = scene ? this._clone(scene, false) : null;
      if (obj) { obj.visible = false; this.silenceGroup.add(obj); this._silencePieces[key] = obj; }
      return obj;
    },

    _poolMesh(pool, geo, mat, state) {
      const COL = { pending: 0xe6e9f2, perfect: 0x88ff88, good: 0xffdd66, miss: 0xff5555 };
      let m = pool.find(r => !r.inUse);
      if (!m) { const mesh = new THREE.Mesh(geo(), mat()); this.cueGroup.add(mesh); m = { mesh, inUse: false }; pool.push(m); }
      m.inUse = true; m.mesh.visible = true; m.mesh.material.color.setHex(COL[state] || COL.pending);
      return m.mesh;
    },
    _ring(state) { return this._poolMesh(this._ringPool, () => new THREE.TorusGeometry(1, 0.1, 8, 20), () => new THREE.MeshBasicMaterial({ transparent: true }), state); },
    _gate(state) { return this._poolMesh(this._gatePool, () => new THREE.BoxGeometry(ROAD_HALF_W * 1.7, 0.12, 0.12), () => new THREE.MeshBasicMaterial({ transparent: true }), state); },

    /* ctx: {run, cm, t, cp (CINE.pose result), cam (run.cam, 0..1), op (outro progress 0..1), dt, ghostPath} */
    render(ctx) {
      if (!this.ready) return;
      const { run, t, cp, cam, op, dt, ghostPath } = ctx;
      this._scrollRoad(dt || 0);

      if (this._shipReady) {
        this.shipGroup.visible = true;
        this.shipGroup.position.x = run.ship.x * ROAD_HALF_W * 0.82;
        this.shipGroup.position.y = HOVER_SHIP + run.lift * 2.4;
        this.shipGroup.rotation.set(run.pitch, 0, run.roll);
      } else this.shipGroup.visible = false;

      let gx = null;
      if (ghostPath) gx = RESPROG.ghostX(ghostPath, t);
      if (gx != null && this.ghostGroup.children.length) {
        this.ghostGroup.visible = true; this.ghostGroup.position.set(gx * ROAD_HALF_W * 0.82, HOVER_GHOST, 0);
      } else this.ghostGroup.visible = false;

      // chase camera: pulls in close during flights/flips (cam 0..1); D-20 cinematics add a small yaw/roll on top
      const base = this.portrait ? { dist: 21, height: 6.6 } : { dist: 14, height: 4.6 }; // zoom out further on phones
      const dist = base.dist - 6 * cam, height = base.height - 1.2 * cam;
      this.camera.position.set(this.shipGroup.position.x * 0.35 + (cp ? cp.yaw * 10 : 0), height, dist * (1 - 0.3 * (op || 0)));
      this.camera.rotation.z = -run.roll * 0.2 * cam + (cp ? cp.roll : 0);
      this.camera.lookAt(this.shipGroup.position.x * 0.2, 1.2, -18 * (1 - 0.4 * cam));

      // silence set piece (W4 kit): one per flight, cycling nebula -> ringed planet -> light creature
      if (run.flying) {
        const key = SIL_KEYS[run.fi % SIL_KEYS.length];
        if (this._silenceActive !== key) {
          Object.values(this._silencePieces).forEach(o => { o.visible = false; });
          this._silenceActive = key;
          this._silencePiece(key).then(o => { if (o && this._silenceActive === key) o.visible = true; });
        }
        const o = this._silencePieces[this._silenceActive];
        if (o) { o.visible = true; o.position.set(10, 8, -70); o.rotation.y += (dt || 0) * 0.15; }
      } else if (this._silenceActive) {
        const o = this._silencePieces[this._silenceActive]; if (o) o.visible = false; this._silenceActive = null;
      }

      // cues: time-to-arrival maps linearly to world Z (D-17); real perspective gives the foreshortening for free
      this._ringPool.concat(this._gatePool).forEach(r => { r.inUse = false; r.mesh.visible = false; });
      const cues = run.cues;
      for (let i = Math.max(0, run.next - 8); i < cues.length; i++) {
        const q = cues[i], d = (q.t - t) / LOOK; if (d > DMAX) break; if (d < -0.2) continue;
        const z = -Math.max(d, 0) / DMAX * LOOK_Z, alpha = d < 0 ? Math.max(0, 1 + d * 5) : 1;
        if (q.type === 'ring') { const mesh = this._ring(q.state); mesh.position.set(q.x * ROAD_HALF_W * 0.82, HOVER_SHIP, z); mesh.material.opacity = alpha; }
        else { const mesh = this._gate(q.state); mesh.position.set(0, HOVER_SHIP, z); mesh.material.opacity = alpha; }
      }
      this.renderer.render(this.scene, this.camera);
    }
  };
  root.RES3D = RES3D;
  RES3D.supported = supported;
})(typeof window !== 'undefined' ? window : globalThis);
