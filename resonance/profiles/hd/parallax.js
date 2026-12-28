/* RESONANCE parallax.js (px-v1): tres capas planas de ciudad en el horizonte, detras de todo lo 3D. Cada capa se
   desplaza distinto con la posicion de la nave y el avance, y las lejanas se pierden en la niebla. Opcional: ?capas=0.
   Si falla, el juego sigue igual. Los numeros son [TUNE]. */
(function (root) {
  'use strict';
  const OFF = /[?&]capas=0/.test(location.search);
  const LOOK = {
    'cry-me-a-reverb': { a: [0.25, 0.45, 1.0], b: [0.65, 0.3, 1.0], style: 0 },
    'nueva-anormalidad': { a: [1.0, 0.5, 0.08], b: [0.5, 0.85, 0.15], style: 1 },
    'ganimedes': { a: [0.65, 0.85, 1.0], b: [1.0, 0.68, 0.3], style: 2 }
  };
  const VS = `varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;
  const FS = `uniform vec3 uFog, uA, uB; uniform float uShift, uRun, uStyle, uT; varying vec3 vD;
  float h(float n){ return fract(sin(n*91.345)*47453.21); }
  void main(){
    float az=atan(vD.x,-vD.z), el=vD.y/length(vD.xz);
    vec4 acc=vec4(0.0);
    for(int i=0;i<3;i++){                       // de la mas lejana a la mas cercana
      float k=float(i);
      float x=(az+uShift*(0.012+0.022*k)+uRun*(0.0004*(k+1.0)))*(34.0-8.0*k);
      float id=floor(x), f=fract(x);
      float r=h(id+k*57.0), top=0.035+k*0.012+r*r*(0.17-0.03*k);
      if(uStyle>0.5&&uStyle<1.5) top*=0.75+0.5*step(0.8,h(id*3.0+k))*step(abs(f-0.5),0.12);      // chimeneas
      else if(uStyle>1.5) top*=0.6+0.4*sqrt(max(0.0,1.0-pow(f*2.0-1.0,2.0)));                     // domos
      float body=step(0.07+0.1*h(id+3.0),f)*step(f,0.93)*step(el,top);
      if(uStyle<0.5) body=max(body,step(abs(f-0.5),0.015)*step(el,top+0.03*step(0.7,h(id+8.0))));   // antenas
      if(body<0.5) continue;
      vec2 w=vec2(f*7.0,el*(230.0-50.0*k));
      float lit=step(0.86,h(floor(w.x)+floor(w.y)*17.0+id*131.0+k))*step(0.3,fract(w.x))*step(0.35,fract(w.y));
      vec3 col=uFog*(0.85-0.22*k)+mix(uA,uB,step(0.7,h(id+11.0)))*lit*(0.18+0.14*k);
      col+=uA*0.05*smoothstep(top-0.01,top,el);                                                   // borde a contraluz
      acc=vec4(col,0.72+0.12*k);
    }
    float a=acc.a*smoothstep(-0.30,-0.04,el);
    if(a<0.01) discard;
    float mist=smoothstep(0.09,-0.02,el)*0.6;   // bruma baja que separa las capas de la ciudad cercana
    gl_FragColor=vec4(mix(acc.rgb,uFog*1.25+uA*0.03,mist),a);
  }`;
  let mesh = null, shift = 0, dead = false;
  function make(res) {
    const T = root.THREE, R = res.camera.far * 0.85;
    const geo = new T.CylinderGeometry(R, R, R * 0.8, 96, 1, true);
    const mat = new T.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, side: T.BackSide,
      uniforms: { uFog: { value: new T.Color() }, uA: { value: new T.Color() }, uB: { value: new T.Color() }, uShift: { value: 0 }, uRun: { value: 0 }, uStyle: { value: 0 }, uT: { value: 0 } } });
    mesh = new T.Mesh(geo, mat); mesh.renderOrder = -10; mesh.frustumCulled = false; res.scene.add(mesh);
  }
  root.PARALLAX = {
    apply(res, t, world, shipX) {
      if (OFF || dead) return;
      const L = LOOK[world];
      if (!L) { if (mesh) mesh.visible = false; return; }
      if (!mesh || mesh.parent !== res.scene) make(res);
      const u = mesh.material.uniforms;
      mesh.visible = true; mesh.position.copy(res.camera.position);
      shift += ((shipX || 0) - shift) * 0.06;
      u.uShift.value = shift; u.uRun.value = t; u.uStyle.value = L.style;
      if (res.scene.fog) u.uFog.value.copy(res.scene.fog.color);
      u.uA.value.setRGB(L.a[0], L.a[1], L.a[2]); u.uB.value.setRGB(L.b[0], L.b[1], L.b[2]);
    },
    fail(e) { dead = true; if (mesh) mesh.visible = false; console.warn('parallax failed (game continues)', e); }
  };
})(window);
