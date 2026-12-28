/* Futuristic towers: geometry + vertex colours + a vertex mask; windows and neon are computed in the shader (no textures, sharp at any zoom).
   mask: x = window wall, y = neon trim, z = per-tier random. uv is in kit units. */
(function (root) {
  'use strict';
  const VS = `attribute vec3 color; attribute vec3 mask; varying vec3 vC, vM, vP; varying vec2 vU;
  #include <fog_pars_vertex>
  void main(){ vC=color; vM=mask; vU=uv; vec4 mvPosition=modelViewMatrix*vec4(position,1.0); vP=mvPosition.xyz; gl_Position=projectionMatrix*mvPosition;
  #include <fog_vertex>
  }`;
  const FS = `uniform float uT, uLook, uStyle, uRooms; uniform vec3 uBody, uWinA, uWinB, uNeonA, uNeonB; varying vec3 vC, vM, vP; varying vec2 vU;
  #include <fog_pars_fragment>
  float h(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453); }
  float band(float x,float a,float b){ float w=max(fwidth(x),1e-4); return smoothstep(a-w,a+w,x)-smoothstep(b-w,b+w,x); }
  float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
    return mix(mix(h(mod(i,289.0)),h(mod(i+vec2(1,0),289.0)),f.x), mix(h(mod(i+vec2(0,1),289.0)),h(mod(i+vec2(1,1),289.0)),f.x), f.y); }
/* interior mapping: cada ventana es un cuarto falso (caja + una capa plana a media profundidad). El rayo de la camara
     se pasa a coordenadas de la pared (u, v, hondo) con las derivadas, asi no hacen falta tangentes. */
  vec3 room(vec2 f, vec2 id, float z, vec2 cell, vec3 d, vec3 lamp, float on){
    const float D=1.1;
    vec3 o=vec3(f*cell,0.0);
    d.x=abs(d.x)<1e-4?1e-4:d.x; d.y=abs(d.y)<1e-4?1e-4:d.y; d.z=max(d.z,1e-3);
    float tx=((d.x>0.0?cell.x:0.0)-o.x)/d.x, ty=((d.y>0.0?cell.y:0.0)-o.y)/d.y, tz=D/d.z;
    float t=min(tz,min(tx,ty));
    vec3 p=o+d*t; vec2 rid=mod(id,61.0)+z*7.0; float r=h(rid+5.0);
    float shade; vec3 q=vec3(p.xy/cell,p.z/D);
    if(t==tz){ shade=0.50+0.25*r; shade*=1.0-0.35*band(fract(q.x*(2.0+floor(r*3.0))),0.0,0.12); }        // fondo con paneles
    else if(t==ty){ shade=d.y>0.0?0.75:0.30; if(d.y>0.0) shade+=1.3*band(q.x,0.3,0.7)*band(q.z,0.3,0.6); } // techo con luz / piso
    else shade=0.38;
    shade*=1.0-0.45*q.z;
    float tm=D*(0.35+0.3*h(rid+9.0))/d.z;                                                                // capa plana: muebles, racks, gente
    if(tm<t){
      vec2 m=(o+d*tm).xy/cell; float k=floor(m.x*4.0), hh=h(rid+k*13.0), s=0.0;
      if(uStyle>0.5&&uStyle<1.5) s=step(0.55,hh)*step(m.y,0.75)*(1.0-0.6*band(fract(m.y*7.0),0.0,0.25));  // estanterias industriales
      else s=step(0.5,hh)*step(m.y,0.22+0.22*h(rid+k));                                                   // muebles bajos
      if(h(rid+17.0)>0.82){ vec2 b=m-vec2(0.25+0.5*h(rid+21.0),0.0);
        s=max(s,max(step(abs(b.x),0.07)*step(b.y,0.52),step(length(b*vec2(1.0,1.4)-vec2(0.0,0.84)),0.075))); } // silueta de alguien
      shade=mix(shade,0.07,clamp(s,0.0,1.0));
    }
    return lamp*shade*mix(0.10,1.0,on);
  }
  void main(){
    float bodyK=step(vC.r+vC.g+vC.b,0.25);
    vec3 base=mix(vC, uBody*(vC.b/0.075), bodyK*uLook);
    vec3 neonC=mix(vC, mix(uNeonA,uNeonB,step(0.5,fract(vM.z*3.7)))*max(vC.r,max(vC.g,vC.b)), uLook);
    vec3 c=base;
    float z=floor(vM.z*31.0+0.5);
    if(vM.x>0.5){
      vec2 g=vU/vec2(1.1,1.5), id=floor(g), f=fract(g);
      float far=clamp(max(fwidth(g.x),fwidth(g.y))*1.5-0.3,0.0,1.0);
      float floorOn=step(0.45,h(vec2(mod(id.y,61.0),z)));
      float lit=step(0.62,h(mod(id,61.0)+z*17.0))*(0.35+0.65*floorOn);
      float win=band(f.x,0.08,0.92)*band(f.y,0.16,0.80);
      vec3 wc=mix(mix(vec3(0.25,0.75,1.0),uWinA,uLook),mix(vec3(0.95,0.35,1.0),uWinB,uLook),step(0.8,h(mod(id.yx,61.0)+3.0)));
      vec3 flatW=c+wc*lit*win*1.15, nearW=flatW;
      if(uRooms>0.5&&far<0.999){
        vec3 p1=dFdx(vP), p2=dFdy(vP); vec2 a1=dFdx(vU), a2=dFdy(vU);
        float det=a1.x*a2.y-a2.x*a1.y;
        if(abs(det)>1e-9){
          vec3 Tu=(p1*a2.y-p2*a1.y)/det, Tv=(p2*a1.x-p1*a2.x)/det, nw=normalize(cross(p1,p2)), vd=normalize(vP);
          if(dot(nw,vd)>0.0) nw=-nw;
          vec3 d=vec3(dot(vd,Tu)/max(dot(Tu,Tu),1e-8), dot(vd,Tv)/max(dot(Tv,Tv),1e-8), -dot(vd,nw)/max(length(Tu),1e-6));
          vec3 inside=room(f,id,z,vec2(1.1,1.5),d,wc,lit);
          float fres=pow(1.0-clamp(-dot(vd,nw),0.0,1.0),3.0);
          inside+=mix(vec3(0.10,0.22,0.40),uNeonA,uLook*0.6)*(0.04+0.35*fres);   // reflejo del vidrio
          inside*=1.0-0.85*band(f.x,0.485,0.515);                                  // parante de la ventana
          nearW=mix(c,inside*1.35,win);
        }
      }
      c=mix(nearW, c+vec3(0.05,0.11,0.18), far);
      c+=vec3(0.10,0.16,0.30)*band(f.y,0.90,0.96)*(1.0-far);
      float run=fract(vU.y/22.0-uT*0.35+vM.z);
      c+=mix(vec3(0.2,0.9,1.0),uNeonA,uLook)*band(fract(vU.x/7.0),0.48,0.52)*(0.25+1.6*smoothstep(0.82,1.0,run));
    }
    if(vM.y<0.5){
      /* surface detail computed here instead of maps: occlusion at the base, grazing sheen, and one finish per song */
      vec3 n=normalize(cross(dFdx(vP),dFdy(vP))), v=normalize(-vP);
      c*=mix(0.35,1.0,smoothstep(0.0,18.0,vU.y));
      c+=mix(vec3(0.1,0.3,0.6),uNeonA,uLook)*pow(1.0-clamp(abs(dot(n,v)),0.0,1.0),3.0)*0.10;
      float a=vn(vU*vec2(0.35,0.12)+vM.z*40.0), b=vn(vU*vec2(1.7,0.9));
      if(uStyle<0.5) c+=uNeonA*0.09*smoothstep(0.62,0.9,vn(vec2(vU.x*1.4,vU.y*0.06+uT*0.7)));           // wet streaks running down
      else if(uStyle<1.5) c+=vec3(0.10,0.038,0.006)*smoothstep(0.5,0.8,a*0.7+b*0.3);                       // rust patches
      else c+=vec3(0.07,0.11,0.17)*smoothstep(0.48,0.85,a*0.6+b*0.4)*(1.0-0.6*smoothstep(10.0,55.0,vU.y));  // frost
    }
    if(vM.y>0.5) c=neonC*(1.6+0.4*sin(uT*2.0+vM.z*6.28));
    gl_FragColor=vec4(c,1.0);
    #include <fog_fragment>
  }`;

  function create(T, originals) {
    const mat = new T.ShaderMaterial({ uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, { uT: { value: 0 }, uLook: { value: 0 }, uStyle: { value: 0 }, uRooms: { value: /[?&]ventanas=0/.test(typeof location !== 'undefined' ? location.search : '') ? 0 : 1 }, uBody: { value: new T.Color() }, uWinA: { value: new T.Color() }, uWinB: { value: new T.Color() }, uNeonA: { value: new T.Color() }, uNeonB: { value: new T.Color() } }]), vertexShader: VS, fragmentShader: FS, fog: true });
    mat.extensions.derivatives = true;
    /* per-song palette, set by worldlook.js; uLook = 0 keeps the original cyan / magenta city */
    root.TOWERKIT.look = p => {
      const u = mat.uniforms; u.uLook.value = p ? 1 : 0; if (!p) return;
      u.uStyle.value = p.style || 0;
      ['body', 'winA', 'winB', 'neonA', 'neonB'].forEach(k => u['u' + k[0].toUpperCase() + k.slice(1)].value.setRGB(p[k][0], p[k][1], p[k][2]));
    };
    const tick = () => { mat.uniforms.uT.value = (performance.now() / 1000) % 1000; };
    const NEON = [[0.1, 0.85, 1.0], [1.0, 0.2, 0.75], [0.55, 0.3, 1.0], [0.1, 1.0, 0.7]];
    return originals.map((orig, v) => {
      const box = new T.Box3().setFromObject(orig), H = box.max.y - box.min.y || 75;
      const RX = (box.max.x - box.min.x) / 2 || 8, RZ = (box.max.z - box.min.z) / 2 || 8;
      const P = [], C = [], M = [], U = [];
      const quad = (p, uv, col, m) => [0, 1, 2, 0, 2, 3].forEach(i => { P.push(...p[i]); U.push(...uv[i]); C.push(...col); M.push(...m); });
      /* one tier: n-sided prism from y0 to y1, radius factor s0 -> s1 (never wider than the original footprint) */
      const tier = (n, y0, y1, s0, s1, rot, col, m, ox) => {
        const at = (i, y, s) => { const a = rot + i / n * Math.PI * 2; return [(ox || 0) * RX + Math.cos(a) * RX * s, y, Math.sin(a) * RZ * s]; };
        let u = 0;
        for (let i = 0; i < n; i++) {
          const a = at(i + 1, y0, s0), b = at(i, y0, s0), w = Math.hypot(a[0] - b[0], a[2] - b[2]);
          quad([a, b, at(i, y1, s1), at(i + 1, y1, s1)], [[u, y0], [u + w, y0], [u + w, y1], [u, y1]], col, m);
          u += w;
          const t0 = at(i, y1, s1), t1 = at(i + 1, y1, s1), c = [(ox || 0) * RX, y1, 0];
          quad([t1, t0, c, c], [[0, 0], [0, 0], [0, 0], [0, 0]], [0.03, 0.05, 0.11], [0, 0, 0]);
        }
      };
      const n = [6, 8, 4, 6][v % 4], rot = v % 4 === 2 ? Math.PI / 4 : v * 0.3, neon = NEON[v % 4], body = [0.018, 0.028, 0.075];
      const cuts = [[0, 0.3, 0.56, 0.78, 0.9], [0, 0.42, 0.62, 0.84, 0.92], [0, 0.5, 0.7, 0.8, 0.88], [0, 0.22, 0.48, 0.72, 0.9]][v % 4];
      for (let k = 0; k < cuts.length - 1; k++) {
        const s = 1 - k * 0.17, y0 = cuts[k] * H, y1 = cuts[k + 1] * H - H * 0.012, r = rot + (v % 4 === 1 ? k * 0.25 : 0);
        tier(n, y0, y1, s, s * 0.86, r, body, [1, 0, (v * 7 + k) / 31]);
        tier(n, y1, y1 + H * 0.004, s * 0.99, s * 0.99, r, neon, [0, 1, k / 5]);             // glowing collar between tiers
        tier(n, y1 + H * 0.004, y1 + H * 0.012, s * 0.6, s * 0.6, r, [0.04, 0.06, 0.13], [0, 0, 0]);
      }
      const top = cuts[cuts.length - 1] * H;
      tier(4, top, H * 0.985, 0.16, 0.03, rot, [0.04, 0.06, 0.13], [0, 0, 0]);                 // spire
      tier(4, H * 0.985, H, 0.05, 0.05, rot, neon, [0, 1, 0.5]);
      [-1, 1].forEach(side => tier(4, H * 0.08, H * (v % 2 ? 0.66 : 0.5), 0.07, 0.04, 0, neon.map(x => x * 0.55), [0, 1, side * 0.2 + 0.4], side * 0.9)); // side fins
      const g = new T.BufferGeometry();
      [['position', P, 3], ['color', C, 3], ['mask', M, 3], ['uv', U, 2]].forEach(a => g.setAttribute(a[0], new T.Float32BufferAttribute(a[1], a[2])));
      g.computeBoundingSphere(); g.computeBoundingBox();
      const mesh = new T.Mesh(g, mat); mesh.onBeforeRender = tick; mesh.position.y = box.min.y;
      const out = new T.Group(); out.add(mesh); return out;
    });
  }
  root.TOWERKIT = { create };
})(typeof window !== 'undefined' ? window : this);
