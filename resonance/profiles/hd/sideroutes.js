/* Rutas laterales no navegables con naves de paso y drones con reflector. Solo HD. ?rutas=0 las apaga. Si falla, el juego sigue. */
(function(root){
const A=root.RES3D,T=root.THREE;if(!A||!T||/[?&]rutas=0\b/.test(location.search))return;
const draw=A.render;let S=null,dead=false;
function make(){const ad=A.fxAdapter(),W=ad.roadWidth(),g=new T.Group(),N=60,
 glow=(c,o)=>new T.MeshBasicMaterial({color:c,transparent:true,opacity:o,blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide});
 const routes=[[-1.3,.3,0x2fb8d0],[1.45,-.2,0x8a5bd0]].map(([x,y,c])=>{
  const strips=[[-.25,.05,c,.9],[.25,.05,c,.9],[0,.5,0x141c30,0]].map(([off,w,col,op])=>{
   const geo=new T.BufferGeometry(),idx=[];geo.setAttribute('position',new T.BufferAttribute(new Float32Array(N*6),3));
   for(let i=0;i<N-1;i++){const a=i*2;idx.push(a,a+1,a+2,a+1,a+3,a+2)}geo.setIndex(idx);
   const m=new T.Mesh(geo,op?glow(col,op):new T.MeshBasicMaterial({color:col,side:T.DoubleSide}));m.frustumCulled=false;g.add(m);return{geo,off,w}});
  return{x:x*W,y:y*W,c,strips}});
 const body=new T.MeshStandardMaterial({color:0x2a3142,metalness:.7,roughness:.4});
 const ships=Array.from({length:10},(_,i)=>{const s=new T.Group(),r=routes[i%2];
  s.add(new T.Mesh(new T.BoxGeometry(W*.16,W*.06,W*.4),body));
  const e=new T.Mesh(new T.BoxGeometry(W*.12,W*.02,W*.05),glow(r.c,.9));e.position.z=W*.22;s.add(e);g.add(s);
  return{s,r,k:(i*.618)%1,v:(i%3?.12:-.09)*(1+i%4*.2)}});
 const drones=Array.from({length:4},(_,i)=>{const d=new T.Group(),h=W*2.2;
  const cone=new T.Mesh(new T.ConeGeometry(W*.45,h,20,1,true),glow(0x9fd8ff,.07));cone.position.y=-h/2;d.add(cone);
  d.add(new T.Mesh(new T.CylinderGeometry(W*.14,W*.14,W*.04,12),body));g.add(d);return{d,k:i/4,side:i%2?1:-1}});
 ad.scene.add(g);return{ad,W,g,N,routes,ships,drones,o:{p:new T.Vector3(),f:new T.Vector3(),r:new T.Vector3(),u:new T.Vector3()}}}
function update(t){const{ad,W,N,o}=S,span=7;
 S.routes.forEach(r=>r.strips.forEach(st=>{const a=st.geo.attributes.position;
  for(let i=0;i<N;i++){ad.frameAt(-.6+i/(N-1)*span,o);for(let j=0;j<2;j++){const l=r.x+(st.off+(j?.5:-.5)*st.w)*W;
    a.setXYZ(i*2+j,o.p.x+o.r.x*l,o.p.y+r.y,o.p.z+o.r.z*l)}}a.needsUpdate=true}));
 const frac=v=>v-Math.floor(v);
 S.ships.forEach(h=>{ad.frameAt(-.6+frac(h.k+t*h.v)*span,o);h.s.position.copy(o.p).addScaledVector(o.r,h.r.x);h.s.position.y+=h.r.y+W*.12;h.s.rotation.y=Math.atan2(-o.f.x,-o.f.z)+(h.v<0?Math.PI:0)});
 S.drones.forEach(n=>{ad.frameAt(-.6+frac(n.k-t*.11)*span,o);n.d.position.copy(o.p).addScaledVector(o.r,n.side*W*(1.5+Math.sin(t*.4+n.k*9)*.4));n.d.position.y+=W*2.4;n.d.rotation.z=n.side*.25+Math.sin(t*.9+n.k*7)*.2})}
A.render=function(ctx){const out=draw.apply(this,arguments);
 if(!dead&&A.profile==='hd'){try{if(!S)S=make();update(ctx.t)}catch(e){dead=true;if(S)S.g.visible=false;console.warn('rutas laterales off',e)}}return out};
})(window);
