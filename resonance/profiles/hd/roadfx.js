/* RESONANCE road FX, one overlay on the road ribbon:
   - planar reflection of the city, gates and walls (mirrored camera into a low-res target; the ship is left out so it never looks sunk)
   - per-song caustics: rain water (cry), ember light (nueva), ice (ganimedes)
   ?reflect=0 off, ?reflect=1 forced on. Without the flag it switches itself off if the game stays under 45 fps. */
(function (root) {
  'use strict';
  const QS = (typeof location !== 'undefined') ? location.search : '';
  const FLAG = (QS.match(/[?&]reflect=([01])\b/) || [])[1];
  const Q = (QS.match(/[?&]q=(low|med|high)\b/) || [])[1] || 'high';
  const SONG = {   // reflection strength, ripple, caustic kind, caustic colour, caustic strength [TUNE]
    'cry-me-a-reverb': [0.95, 0.005, 0, [0.20, 0.45, 1.0], 0.55],
    'nueva-anormalidad': [0.65, 0.003, 1, [1.0, 0.36, 0.04], 0.42],
    'ganimedes': [0.70, 0.003, 2, [0.55, 0.80, 1.0], 0.38]
  };
  const VS = 'uniform mat4 uTex; varying vec4 vProj; varying vec3 vW; varying float vLat;' +
    'uniform float uLatMax; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vLat = uv.x / uLatMax; vProj = uTex * w; gl_Position = projectionMatrix * viewMatrix * w; }';
  const FS = `uniform sampler2D uMap; uniform float uLin, uOn, uStr, uRip, uKind, uCau, uT, uScroll; uniform vec3 uCol;
  varying vec4 vProj; varying vec3 vW; varying float vLat;
  vec3 shown(vec3 c){ if (uLin < 0.5) return c; vec3 t = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
    return mix(t * 12.92, 1.055 * pow(max(t, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, t)); }   // the mirror target holds linear light
  vec2 h2(vec2 p){ return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453); }
  float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
    return mix(mix(h2(i).x,h2(i+vec2(1,0)).x,f.x), mix(h2(i+vec2(0,1)).x,h2(i+vec2(1,1)).x,f.x), f.y); }
  void main(){
    float dist = length(cameraPosition - vW);
    float flatK = 1.0 - smoothstep(1.0, 7.0, abs(vW.y));                 // the mirror is a plane: fade where the road climbs or drops
    float far = 1.0 - smoothstep(55.0, 150.0, dist);
    vec2 p = vec2(vW.x, uScroll - vW.z);
    vec3 col = vec3(0.0);
    if (uOn > 0.5) {
      vec3 V = normalize(cameraPosition - vW);
      float fres = 0.3 + 0.7 * pow(1.0 - clamp(V.y, 0.0, 1.0), 3.0);
      vec2 uv = vProj.xy / vProj.w;
      vec2 n = vec2(noise(p * vec2(0.9, 0.22) + uT * 1.3), noise(p * vec2(0.7, 0.3) - uT * 1.1)) - 0.5;
      uv += n * uRip * 3.0;
      vec3 r = texture2D(uMap, uv).rgb * 0.36;                            // vertical blur: a wet, rough surface
      for (int i = 1; i <= 2; i++) { float o = float(i) * 0.006; r += (texture2D(uMap, uv + vec2(0.0, o)).rgb + texture2D(uMap, uv - vec2(0.0, o)).rgb) * 0.16; }
      col += min(shown(r), vec3(1.4)) * fres * uStr * flatK;
    }
    float c = 0.0;
    if (uKind < 0.5) {                                                    // water
      vec2 q = p * vec2(0.55, 0.14);
      q += 0.7 * vec2(sin(q.y * 1.7 + uT * 2.1), cos(q.x * 1.5 - uT * 1.7));
      float a = abs(sin(q.x + sin(q.y + uT)) + sin(q.y + sin(q.x - uT * 0.8)));
      c = pow(max(0.0, 1.0 - a), 5.0);
    } else if (uKind < 1.5) {                                             // ember light
      float a = noise(p * vec2(0.28, 0.06) + vec2(0.0, uT * 0.4)), b = noise(p * vec2(0.6, 0.11) - vec2(uT * 0.9, 0.0));
      c = smoothstep(0.34, 0.75, a * b) * (0.75 + 0.25 * sin(uT * 9.0 + a * 30.0));
    } else {                                                              // ice: cell edges
      vec2 q = p * vec2(0.42, 0.09), i = floor(q), f = fract(q); float d1 = 8.0, d2 = 8.0;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)); float d = length(g + h2(i + g) - f);
        if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
      c = 1.0 - smoothstep(0.0, 0.07, d2 - d1);
    }
    float edge = 0.18 + 0.82 * smoothstep(0.25, 1.0, abs(vLat * 2.0 - 1.0));   // keep the lane the cues use calm
    col += uCol * c * uCau * edge * far;
    gl_FragColor = vec4(col * far, 1.0);
  }`;

  function create(T, res, R, scene, camera, zPerS) {
    const vcam = new T.PerspectiveCamera(), tex = new T.Matrix4(), size = new T.Vector2();
    const useReflect = FLAG !== '0' && (FLAG === '1' || Q !== 'low');
    let rt = null, on = useReflect, mesh = null, frames = 0, from = performance.now(), slow = 0, age = 0;
    const mat = new T.ShaderMaterial({
      uniforms: { uMap: { value: null }, uTex: { value: tex }, uLatMax: { value: 1 }, uLin: { value: 0 }, uOn: { value: 0 }, uStr: { value: 0.7 }, uRip: { value: 0.005 }, uKind: { value: 0 }, uCau: { value: 0.2 }, uCol: { value: new T.Color() }, uT: { value: 0 }, uScroll: { value: 0 } },
      vertexShader: VS, fragmentShader: FS, transparent: true, blending: T.AdditiveBlending, depthWrite: false, fog: false, side: T.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    });
    const n = new T.Vector3(0, 1, 0), dir = new T.Vector3(), target = new T.Vector3(), plane = new T.Plane(), clip = new T.Vector4(), qv = new T.Vector4();

    function mirrorCamera() {
      camera.updateMatrixWorld();
      vcam.position.set(camera.position.x, -camera.position.y, camera.position.z);
      camera.getWorldDirection(dir); target.copy(camera.position).add(dir); target.y = -target.y;
      vcam.up.set(0, 1, 0).applyQuaternion(camera.quaternion); vcam.up.y = -vcam.up.y;
      vcam.lookAt(target); vcam.far = camera.far; vcam.updateMatrixWorld();
      vcam.projectionMatrix.copy(camera.projectionMatrix);
      tex.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(vcam.projectionMatrix).multiply(vcam.matrixWorldInverse);
      // oblique near plane: nothing below the road gets into the reflection
      plane.set(n, -0.02).applyMatrix4(vcam.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const P = vcam.projectionMatrix.elements;
      qv.set((Math.sign(clip.x) + P[8]) / P[0], (Math.sign(clip.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]);
      clip.multiplyScalar(2 / clip.dot(qv));
      P[2] = clip.x; P[6] = clip.y; P[10] = clip.z + 1; P[14] = clip.w;
    }
    function reflect(hide) {
      R.getDrawingBufferSize(size);
      const k = Q === 'med' ? 0.3 : 0.45, w = Math.max(64, Math.round(size.x * k)), h = Math.max(64, Math.round(size.y * k));
      if (!rt) rt = new T.WebGLRenderTarget(w, h, { type: R.capabilities.isWebGL2 ? T.HalfFloatType : T.UnsignedByteType, minFilter: T.LinearFilter, magFilter: T.LinearFilter });
      else if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
      mirrorCamera();
      const was = hide.map(o => o.visible), prev = R.getRenderTarget();
      hide.forEach(o => { o.visible = false; });
      try { R.setRenderTarget(rt); R.clear(); R.render(scene, vcam); }
      finally { R.setRenderTarget(prev); hide.forEach((o, i) => { o.visible = was[i]; }); }
      mat.uniforms.uMap.value = rt.texture;
    }
    function watch() {   // give the frames back if the reflection costs too much
      frames++; const now = performance.now();
      if (now - from < 1000) return;
      const fps = frames * 1000 / (now - from); frames = 0; from = now; age++;
      slow = (age > 5 && fps < 45 && !document.hidden) ? slow + 1 : 0;
      if (slow >= 4 && on && FLAG !== '1') { on = false; console.info('road reflection off: under 45 fps'); }
    }
    function update(ctx, extra) {
      const road = res._ribbon; if (!road) return;
      if (!mesh) { mesh = new T.Mesh(road.geometry, mat); mesh.frustumCulled = false; mesh.renderOrder = 0; res.roadGroup.add(mesh); }
      const u = mat.uniforms, s = SONG[(ctx.cm && ctx.cm.world) || ''] || SONG['cry-me-a-reverb'];
      u.uStr.value = s[0]; u.uRip.value = s[1]; u.uKind.value = s[2]; u.uCol.value.setRGB(s[3][0], s[3][1], s[3][2]); u.uCau.value = s[4];
      u.uT.value = ctx.t % 600; u.uScroll.value = (ctx.t * zPerS) % 1256.64;
      const uv = road.geometry.attributes.uv.array; u.uLatMax.value = uv[2] || 1;
      watch();
      if (on) reflect([res.roadGroup, res.shipGroup, camera].concat(extra || []).filter(Boolean));
      u.uOn.value = on ? 1 : 0;
    }
    return { update, setLinear(v) { mat.uniforms.uLin.value = v; }, get reflecting() { return on; } };
  }
  root.ROADFX = { create };
})(typeof window !== 'undefined' ? window : this);
