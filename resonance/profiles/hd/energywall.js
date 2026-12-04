/* ENERGYWALL v1 — RESONANCE: the Pulse cue is now an anti-tank energy field across the road.
   The player barrel-rolls (same input as the old Pulse press) and the ship breaks through it on the beat.

   Pieces
   - GLSL: wall (hex lattice field + dissolve + block ripple), shards, roll vortex ribbons, impact overlay.
   - create(THREE, adapter, opts): manager. Walls are pooled, one per pulse cue, driven only by run.cues[].state,
     so core.js is untouched (pending -> perfect/good = break, miss = blocked).
   - makeRoller(): barrel-roll angle with chaining (dense pulse runs keep spinning instead of restarting).
   - SHADERS: raw GLSL strings, so they can be compiled/previewed without three.js.

   Adapter (supplied by the 3D renderer; r128 ShaderMaterial, world units)
     required: scene, camera,
               frameAt(dt, out) -> out={p,r,u,f} Vector3s: road point / right / up / forward, dt seconds AHEAD of the ship (dt<0 = behind)
               roadWidth()      -> world width of the playable lane
               laneOffset(x)    -> world right-offset of the ship for lane x in -1..1
     optional: wallHeight(), shipHeight(), wingSpan(), wingtips(a,b), scroll(v) (world units/s the world moves
               under a fixed ship; omit for a world the ship drives through), viewportHeight(), look (seconds shown ahead)  */
(function (root) {
'use strict';
const TAU = Math.PI * 2;

/* ============================== GLSL ============================== */
const common = `
float hash21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash21(i),hash21(i+vec2(1.,0.)),f.x),mix(hash21(i+vec2(0.,1.)),hash21(i+vec2(1.,1.)),f.x),f.y);}
float hexDist(vec2 p){p=abs(p);return max(dot(p,normalize(vec2(1.,1.7320508))),p.x);}
vec4 hexCoords(vec2 uv){vec2 r=vec2(1.,1.7320508),h=r*.5;vec2 a=mod(uv,r)-h,b=mod(uv-h,r)-h;
  vec2 gv=dot(a,a)<dot(b,b)?a:b;return vec4(gv,uv-gv);}   // xy = local coords, zw = cell id
`;

const wallVert = `
varying vec2 vUv;
uniform float uStrain; uniform vec2 uHit,uSize;
void main(){
  vUv=uv; vec3 p=position;
  vec2 d=(uv-uHit)*uSize;
  p.z-=uStrain*exp(-dot(d,d)*.05)*.9;          /* the field dents away from the incoming ship */
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}`;

const wallFrag = `
varying vec2 vUv;
uniform float uTime,uCharge,uBreak,uBlock,uFade,uCell;
uniform vec2 uHit,uSize;
uniform vec3 uColA,uColB,uHot;
${common}
void main(){
  vec2 qs=uSize/uCell;                 /* wall size in hex-cell units: everything below is scale free */
  vec2 q=vUv*qs;
  vec4 hc=hexCoords(q);
  float cell=hash21(hc.zw);
  float edge=.5-hexDist(hc.xy);        /* 0 on a cell border, .5 at the centre */
  float line=smoothstep(.075,.0,edge);
  float halo=smoothstep(.22,.0,edge)*.3;
  float sw=fract(vUv.y*1.6-uTime*(.22+.5*uCharge)+cell*.4);
  float sweep=smoothstep(.0,.1,sw)*smoothstep(.5,.1,sw);
  float flick=.6+.4*sin(uTime*(5.+cell*9.)+cell*40.);
  float fill=(.07+.5*sweep*flick)*smoothstep(.0,.3,edge);
#ifndef LITE
  float arc=smoothstep(.04,.0,abs(vnoise(vec2(q.x*.8+uTime*1.6,q.y*.45-uTime*.7))-.5))*.55;
#else
  float arc=0.;
#endif
  float base=1.-smoothstep(.0,.8,q.y);                         /* hazard-striped foot */
  float stripes=step(.5,fract((q.x+q.y)*.7));
  float post=smoothstep(.45,.0,min(q.x,qs.x-q.x));             /* side posts */
  float top=smoothstep(.4,.0,qs.y-q.y);                        /* top rail */
  float scan=.88+.12*sin(q.y*9.-uTime*9.);

  /* ship broke through: dissolve front travelling out from the hit, white-hot rim, shock ring */
  vec2 hp=(vUv-uHit)*qs;
  float dist=length(hp*vec2(1.,.9));
  float brk=step(.0001,uBreak);
  float front=uBreak*(qs.x*1.05+6.);
  float k=dist+(cell*.7+vnoise(q*.6)*.5)*3.-front;
  float live=mix(1.,smoothstep(-.05,.35,k),brk);
  float rim=brk*exp(-abs(k-.15)*4.5)*(1.-uBreak*.6)*(.25+.75*smoothstep(.2,.0,edge));   /* flares along cell edges, not whole cells */
  float ring=brk*exp(-pow((dist-front*1.1)*1.6,2.))*(1.-uBreak);

  /* ship was blocked (miss): ripple + flash at the impact point, wall stays solid */
  float bk=step(.0001,uBlock)*(1.-uBlock);
  float rip=sin(dist*1.5-uBlock*14.)*exp(-dist*.18)*bk;
  float impact=exp(-dist*.28)*bk*bk;

  vec3 col=mix(uColA,uColB,clamp(vUv.y*.9+.2*sin(q.x*.35+uTime*.8),0.,1.));
  float e=line+halo+fill+arc+post*.8+top*.8+base*(.35+.65*stripes);
  e*=scan*(1.+uCharge*.9);
  e+=rip*.45;
  vec3 rgb=col*e*live;
  rgb+=uHot*(rim*2.2+ring*.9+impact*1.1);
  rgb*=uFade;
  rgb=1.-exp(-rgb*1.25);               /* soft clamp: additive layers never burn out flat */
  gl_FragColor=vec4(rgb,1.);           /* blended ONE,ONE */
}`;

const shardVert = `
attribute vec3 aVel; attribute vec4 aInfo;     /* birth, life, size (world units), seed */
uniform float uNow,uPixel,uDrag; uniform vec3 uGrav,uScroll;
varying float vA,vHeat,vSeed;
void main(){
  float age=uNow-aInfo.x, k=age/aInfo.y;
  if(age<0.||k>1.){gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=0.;vA=0.;vHeat=0.;vSeed=0.;return;}
  vec3 p=position+aVel*(1.-exp(-age*uDrag))/uDrag+.5*uGrav*age*age+uScroll*age;
  vec4 mv=modelViewMatrix*vec4(p,1.);
  gl_Position=projectionMatrix*mv;
  gl_PointSize=min(64.,aInfo.z*uPixel/max(.1,-mv.z)*(1.-k*.5));
  vA=(1.-k)*(1.-k); vHeat=1.-k; vSeed=aInfo.w;
}`;

const shardFrag = `
varying float vA,vHeat,vSeed;
uniform vec3 uColA,uHot;
void main(){
  vec2 c=gl_PointCoord-.5;
  float ang=vSeed*6.2831+vHeat*4.,cs=cos(ang),sn=sin(ang);
  c=mat2(cs,-sn,sn,cs)*c; c.x*=1.+vSeed*.9;
  float d=abs(c.x)+abs(c.y)*1.6;                /* sharp diamond splinter */
  float m=smoothstep(.5,.38,d), core=smoothstep(.26,.0,d);
  vec3 col=mix(uColA,uHot,clamp(vHeat*core+.25,0.,1.));
  gl_FragColor=vec4(col*(m*.9+core*1.6)*vA,1.);
}`;

const trailVert = `
attribute vec3 aDir; attribute float aSide,aAge;
uniform float uWidth; varying float vAge,vSide;
void main(){
  vAge=aAge; vSide=aSide;
  vec4 mv=modelViewMatrix*vec4(position,1.);
  vec3 t=(modelViewMatrix*vec4(aDir,0.)).xyz; t.z=0.;
  vec3 n=normalize(vec3(-t.y,t.x,0.)+vec3(1e-5,0.,0.));      /* screen-facing ribbon */
  float w=uWidth*(1.-aAge)*(.35+.65*smoothstep(0.,.08,aAge));
  mv.xyz+=n*aSide*w;
  gl_Position=projectionMatrix*mv;
}`;

const trailFrag = `
varying float vAge,vSide;
uniform vec3 uCol,uHot; uniform float uGlow;
void main(){
  float a=1.-vAge, core=1.-abs(vSide);
  float helix=.75+.25*sin(vAge*70.);
  vec3 c=mix(uCol,uHot,core*core*a)*a*a*(.3+core*1.4)*helix*uGlow;
  gl_FragColor=vec4(c,1.);
}`;

const overlayVert = `varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const overlayFrag = `
varying vec2 vUv;
uniform float uT,uAspect,uPower; uniform vec2 uCenter; uniform vec3 uHot,uColA;
void main(){
  vec2 p=(vUv-uCenter)*vec2(uAspect,1.);
  float r=length(p), k=1.-uT, on=step(uT,.999);
  float ring=exp(-pow((r-uT*1.5)*7.,2.))*k;
  float ang=atan(p.y,p.x);
  float rays=pow(.5+.5*sin(ang*17.+floor(ang*3.)*7.),10.)*exp(-r*2.2)*k*k;
  float flash=exp(-uT*10.)*.35*exp(-r*.9);
  vec3 c=(uHot*ring*1.3+uColA*rays*.9+uHot*flash)*uPower*on;
  gl_FragColor=vec4(c,1.);
}`;

const SHADERS = { common, wallVert, wallFrag, shardVert, shardFrag, trailVert, trailFrag, overlayVert, overlayFrag };

/* ============================== roller ============================== */
/* Barrel roll angle (radians, around the ship's forward axis). Each press adds one full turn; presses made while
   still spinning chain into the same motion, so back-to-back walls never "snap back" between rolls. */
function makeRoller() {
  const r = { angle: 0, target: 0, rolling: false, lastPress: -9, MAX_TURNS: 3, MIN_RATE: 9, K: 12 };
  r.press = function (now) {
    if (r.target - r.angle < (r.MAX_TURNS - .5) * TAU) r.target += TAU;
    r.lastPress = now == null ? 0 : now; r.rolling = true;
  };
  r.update = function (dt) {
    const rem = r.target - r.angle;
    if (rem <= 0.0005) { r.angle = 0; r.target = 0; r.rolling = false; return r.angle; }   // a whole turn is identity
    const step = Math.min(rem, Math.max(rem * (1 - Math.exp(-dt * r.K)), r.MIN_RATE * dt));
    r.angle += step; r.rolling = (r.target - r.angle) > 0.05;
    return r.angle;
  };
  r.reset = function () { r.angle = r.target = 0; r.rolling = false; r.lastPress = -9; };
  return r;
}

/* ============================== manager ============================== */
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp01 = x => Math.min(1, Math.max(0, x));

function create(THREE, ad, opt) {
  opt = opt || {};
  const lite = opt.quality === 'lite';
  const LOOK = ad.look || 2.0;
  const V3 = THREE.Vector3;
  const colA = new THREE.Color(1.0, .36, .10), colB = new THREE.Color(1.0, .15, .62);
  const hot = new THREE.Color(1.0, .93, .82), cyan = new THREE.Color(.45, .82, 1.0);
  const group = new THREE.Group(); group.name = 'energywall'; ad.scene.add(group);
  const addBlend = { transparent: true, depthWrite: false, blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };
  let T = 0, lastBreak = -9, hitWorld = new V3(), ovT0 = -9, ovDur = .7;
  const F = { p: new V3(), r: new V3(), u: new V3(), f: new V3() };
  const tmpN = new V3(), tmpS = new V3(), tmpP = new V3(), vScroll = new V3(), vA = new V3(), vB = new V3();
  const M = new THREE.Matrix4();

  /* ---- walls ---- */
  const wallGeo = new THREE.PlaneGeometry(1, 1, lite ? 10 : 28, lite ? 5 : 14);
  const POOL = lite ? 4 : 6, walls = [], active = new Map();
  for (let i = 0; i < POOL; i++) {
    const mat = new THREE.ShaderMaterial(Object.assign({
      uniforms: { uTime: { value: 0 }, uCharge: { value: 0 }, uBreak: { value: 0 }, uBlock: { value: 0 }, uFade: { value: 1 },
        uCell: { value: 1 }, uStrain: { value: 0 }, uHit: { value: new THREE.Vector2(.5, .2) }, uSize: { value: new THREE.Vector2(18, 9) },
        uColA: { value: colA }, uColB: { value: colB }, uHot: { value: hot } },
      vertexShader: wallVert, fragmentShader: wallFrag, side: THREE.DoubleSide, defines: lite ? { LITE: 1 } : {} }, addBlend));
    const mesh = new THREE.Mesh(wallGeo, mat);
    mesh.matrixAutoUpdate = false; mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 20;
    group.add(mesh);
    walls.push({ mesh, mat, u: mat.uniforms, q: null, phase: 'idle', tr: 0, power: 1, hx: .5, hy: .2 });
  }

  /* ---- shards (ring buffer of splinters) ---- */
  const MAXS = lite ? 120 : 320;
  const sGeo = new THREE.BufferGeometry();
  const sPos = new Float32Array(MAXS * 3), sVel = new Float32Array(MAXS * 3), sInf = new Float32Array(MAXS * 4);
  for (let i = 0; i < MAXS; i++) { sInf[i * 4] = -1e3; sInf[i * 4 + 1] = 1; }
  sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  sGeo.setAttribute('aVel', new THREE.BufferAttribute(sVel, 3));
  sGeo.setAttribute('aInfo', new THREE.BufferAttribute(sInf, 4));
  const shU = { uNow: { value: 0 }, uPixel: { value: 600 }, uDrag: { value: 2.2 }, uGrav: { value: new V3(0, -9, 0) },
    uScroll: { value: new V3() }, uColA: { value: colA }, uHot: { value: hot } };
  const shards = new THREE.Points(sGeo, new THREE.ShaderMaterial(Object.assign({ uniforms: shU, vertexShader: shardVert, fragmentShader: shardFrag }, addBlend)));
  shards.frustumCulled = false; shards.renderOrder = 22; group.add(shards);
  let sIdx = 0;
  function emitShards(n, o, r, u, f, power) {
    for (let i = 0; i < n; i++) {
      const k = sIdx; sIdx = (sIdx + 1) % MAXS;
      const a = Math.random() * TAU, sp = (3 + Math.random() * 9) * (.6 + .6 * power), rad = Math.random() * 1.6;
      const cx = Math.cos(a), cy = Math.sin(a) * .8, cz = (Math.random() * .9 - .2) * .6;
      sPos[k * 3] = o.x + (r.x * cx + u.x * cy) * rad; sPos[k * 3 + 1] = o.y + (r.y * cx + u.y * cy) * rad; sPos[k * 3 + 2] = o.z + (r.z * cx + u.z * cy) * rad;
      sVel[k * 3] = (r.x * cx + u.x * cy - f.x * cz) * sp; sVel[k * 3 + 1] = (r.y * cx + u.y * cy - f.y * cz) * sp; sVel[k * 3 + 2] = (r.z * cx + u.z * cy - f.z * cz) * sp;
      sInf[k * 4] = T; sInf[k * 4 + 1] = .55 + Math.random() * .6; sInf[k * 4 + 2] = (.25 + Math.random() * .5) * (lite ? 1.3 : 1); sInf[k * 4 + 3] = Math.random();
    }
    sGeo.attributes.position.needsUpdate = sGeo.attributes.aVel.needsUpdate = sGeo.attributes.aInfo.needsUpdate = true;
  }

  /* ---- roll vortex ribbons (one per wing tip) ---- */
  const NR = lite ? 14 : 26, RLIFE = .42;
  const trU = { uWidth: { value: .45 }, uCol: { value: cyan }, uHot: { value: hot }, uGlow: { value: 1 } };
  const trMat = new THREE.ShaderMaterial(Object.assign({ uniforms: trU, vertexShader: trailVert, fragmentShader: trailFrag, side: THREE.DoubleSide }, addBlend));
  function Ribbon() {
    this.hist = [];
    const g = this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(NR * 6); this.dir = new Float32Array(NR * 6); this.side = new Float32Array(NR * 2); this.age = new Float32Array(NR * 2);
    const idx = [];
    for (let i = 0; i < NR; i++) { this.side[i * 2] = -1; this.side[i * 2 + 1] = 1; }
    for (let i = 0; i < NR - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('aDir', new THREE.BufferAttribute(this.dir, 3));
    g.setAttribute('aSide', new THREE.BufferAttribute(this.side, 1)); g.setAttribute('aAge', new THREE.BufferAttribute(this.age, 1));
    g.setIndex(idx); g.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(g, trMat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 21; group.add(this.mesh);
  }
  Ribbon.prototype.push = function (v) { this.hist.unshift({ x: v.x, y: v.y, z: v.z, t: T }); if (this.hist.length > NR) this.hist.pop(); };
  Ribbon.prototype.shift = function (v, dt) { for (const h of this.hist) { h.x += v.x * dt; h.y += v.y * dt; h.z += v.z * dt; } };
  Ribbon.prototype.build = function () {
    const H = this.hist; while (H.length && T - H[H.length - 1].t > RLIFE) H.pop();
    const n = H.length; if (n < 2) { this.geo.setDrawRange(0, 0); return; }
    for (let i = 0; i < n; i++) {
      const h = H[i], a = H[Math.max(i - 1, 0)], b = H[Math.min(i + 1, n - 1)], age = clamp01((T - h.t) / RLIFE);
      for (let s = 0; s < 2; s++) {
        const o = (i * 2 + s) * 3;
        this.pos[o] = h.x; this.pos[o + 1] = h.y; this.pos[o + 2] = h.z;
        this.dir[o] = a.x - b.x; this.dir[o + 1] = a.y - b.y; this.dir[o + 2] = a.z - b.z; this.age[i * 2 + s] = age;
      }
    }
    this.geo.attributes.position.needsUpdate = this.geo.attributes.aDir.needsUpdate = this.geo.attributes.aAge.needsUpdate = true;
    this.geo.setDrawRange(0, (n - 1) * 6);
  };
  Ribbon.prototype.clear = function () { this.hist.length = 0; this.geo.setDrawRange(0, 0); };
  const ribL = new Ribbon(), ribR = new Ribbon();

  /* ---- impact overlay: child of the camera, shockwave ring + speed rays ---- */
  const ovU = { uT: { value: 1 }, uAspect: { value: 1 }, uPower: { value: 1 }, uCenter: { value: new THREE.Vector2(.5, .5) }, uHot: { value: hot }, uColA: { value: colA } };
  const ovMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial(Object.assign({ uniforms: ovU, vertexShader: overlayVert, fragmentShader: overlayFrag, depthTest: false }, addBlend)));
  ovMesh.position.z = -1.2; ovMesh.renderOrder = 999; ovMesh.frustumCulled = false; ovMesh.visible = false;
  if (!ad.camera.parent) ad.scene.add(ad.camera);
  ad.camera.add(ovMesh);
  function flashOverlay(power, dur) { ovT0 = T; ovDur = dur; ovU.uPower.value = power;
    hitWorld.project(ad.camera); ovU.uCenter.value.set(hitWorld.x * .5 + .5, hitWorld.y * .5 + .5); }

  /* ---- wall life cycle ---- */
  function alloc() { for (const w of walls) if (w.phase === 'idle') return w; return null; }
  function release(w) { active.delete(w.q); w.q = null; w.phase = 'idle'; w.mesh.visible = false; }
  function dims() { const W = ad.roadWidth(), H = ad.wallHeight ? ad.wallHeight() : W * .5; return { W, H }; }
  function place(w, fr, W, H) {
    tmpN.copy(fr.f).negate(); M.makeBasis(fr.r, fr.u, tmpN); M.scale(tmpS.set(W, H, 1));
    tmpP.copy(fr.p).addScaledVector(fr.u, H * .5); M.setPosition(tmpP);
    w.mesh.matrix.copy(M); w.mesh.matrixWorldNeedsUpdate = true;
  }
  function resolve(w, st, run) {
    const { W, H } = dims(), off = ad.laneOffset(run.ship.x), hgt = ad.shipHeight ? ad.shipHeight() : H * .22;
    w.tr = T; w.hx = clamp01(.5 + off / W); w.hy = clamp01(hgt / H);
    w.u.uHit.value.set(w.hx, w.hy);
    hitWorld.copy(F.p).addScaledVector(F.r, off).addScaledVector(F.u, hgt);
    if (st === 'miss') { w.phase = 'block'; w.power = 1; flashOverlay(.35, .45); return; }
    w.phase = 'break'; w.power = st === 'perfect' ? 1 : .7;
    const dense = T - lastBreak < .35; lastBreak = T;
    emitShards(Math.round((lite ? 28 : 70) * w.power * (dense ? .55 : 1)), hitWorld, F.r, F.u, F.f, w.power);
    flashOverlay(.45 + .55 * w.power, .7);
  }

  function update(s) {
    const dt = Math.min(.1, Math.max(0, s.dt || 0)); T += dt;
    const run = s.run, t = s.t, cues = run.cues;
    if (ad.scroll) ad.scroll(vScroll); else vScroll.set(0, 0, 0);
    shU.uScroll.value.copy(vScroll); shU.uNow.value = T;
    const vh = ad.viewportHeight ? ad.viewportHeight() : (root.innerHeight || 800) * (root.devicePixelRatio || 1);
    shU.uPixel.value = vh / (2 * Math.tan((ad.camera.fov || 60) * Math.PI / 360));

    /* spawn one wall per upcoming pulse cue */
    for (let i = Math.max(0, (run.next | 0) - 16); i < cues.length; i++) {
      const q = cues[i], d = q.t - t;
      if (d > LOOK + .15) break;
      if (q.type !== 'pulse' || d < -.25 || active.has(q)) continue;
      const w = alloc(); if (!w) continue;
      w.q = q; w.phase = 'arrive'; w.tr = 0; w.mesh.visible = true; active.set(q, w);
      w.u.uBreak.value = 0; w.u.uBlock.value = 0; w.u.uFade.value = 1; w.u.uStrain.value = 0;
    }

    const { W, H } = dims();
    for (const w of Array.from(active.values())) {
      const q = w.q, d = q.t - t, st = q.state || 'pending', u = w.u;
      ad.frameAt(w.phase === 'arrive' && st === 'pending' ? Math.max(d, 0) : d, F);   // an unresolved wall waits at the ship's nose
      if (w.phase === 'arrive' && st !== 'pending') resolve(w, st, run);
      place(w, F, W, H);
      u.uTime.value = T; u.uCell.value = W / 14; u.uSize.value.set(W, H);
      if (w.phase === 'arrive') {
        const hgt = ad.shipHeight ? ad.shipHeight() : H * .22;
        u.uHit.value.set(clamp01(.5 + ad.laneOffset(run.ship.x) / W), clamp01(hgt / H));
        u.uCharge.value = Math.pow(clamp01(1 - d / 1.2), 1.5);
        u.uStrain.value = sstep(.35, 0, d) * .9;
        if (d < -1.5) release(w);
      } else if (w.phase === 'break') {
        const p = (T - w.tr) / .85; u.uStrain.value = 0; u.uCharge.value = 1;
        u.uBreak.value = Math.max(.0005, 1 - Math.pow(1 - clamp01(p), 3));
        u.uFade.value = 1 - sstep(.8, 1, p);
        if (p >= 1.1) release(w);
      } else if (w.phase === 'block') {
        const p = (T - w.tr) / .6; u.uStrain.value = 0; u.uCharge.value = 1;
        u.uBlock.value = Math.max(.0005, clamp01(p)); u.uFade.value = 1 - sstep(.35, 1, p);
        if (p >= 1.05) release(w);
      }
    }

    /* roll vortex: two ribbons at the wing tips while the ship spins (the 3D ship itself is rotated by the renderer) */
    ribL.shift(vScroll, dt); ribR.shift(vScroll, dt);
    if (s.rolling) {
      if (ad.wingtips) ad.wingtips(vA, vB);
      else {
        ad.frameAt(0, F); const off = ad.laneOffset(run.ship.x), hgt = ad.shipHeight ? ad.shipHeight() : H * .22, span = ad.wingSpan ? ad.wingSpan() : 1.2, a = s.rollAngle || 0;
        const cx = Math.cos(a) * span, cy = Math.sin(a) * span;
        vA.copy(F.p).addScaledVector(F.r, off + cx).addScaledVector(F.u, hgt + cy);
        vB.copy(F.p).addScaledVector(F.r, off - cx).addScaledVector(F.u, hgt - cy);
      }
      ribL.push(vA); ribR.push(vB);
    }
    ribL.build(); ribR.build();

    /* impact overlay */
    const ot = (T - ovT0) / ovDur;
    if (ot >= 0 && ot < 1) {
      const fov = (ad.camera.fov || 60) * Math.PI / 360, h = 2 * Math.tan(fov) * 1.2, asp = ad.camera.aspect || 1;
      ovMesh.scale.set(h * asp, h, 1); ovU.uAspect.value = asp; ovU.uT.value = ot; ovMesh.visible = true;
    } else ovMesh.visible = false;
  }

  function reset() {
    for (const w of walls) { w.phase = 'idle'; w.q = null; w.mesh.visible = false; }
    active.clear(); ribL.clear(); ribR.clear(); ovMesh.visible = false; ovT0 = -9; lastBreak = -9;
    for (let i = 0; i < MAXS; i++) sInf[i * 4] = -1e3; sGeo.attributes.aInfo.needsUpdate = true;
  }
  function dispose() {
    reset(); ad.scene.remove(group); ad.camera.remove(ovMesh);
    wallGeo.dispose(); sGeo.dispose(); ribL.geo.dispose(); ribR.geo.dispose(); ovMesh.geometry.dispose(); ovMesh.material.dispose(); trMat.dispose(); shards.material.dispose();
    for (const w of walls) w.mat.dispose();
  }
  return { update, reset, dispose, group, walls, get active() { return active.size; } };
}

root.ENERGYWALL = { create, makeRoller, SHADERS, version: 'ew-v1' };
if (typeof module !== 'undefined') module.exports = root.ENERGYWALL;
})(typeof window !== 'undefined' ? window : globalThis);
