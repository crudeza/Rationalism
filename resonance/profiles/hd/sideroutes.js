/* Alrededor de la pista, sin caminos: naves del jugador pasando y criaturas lejos de los carriles. Solo HD. ?rutas=0 lo apaga. */
(function(root){
const A=root.RES3D,T=root.THREE;if(!A||!T||/[?&]rutas=0\b/.test(location.search))return;
const draw=A.render,frac=v=>v-Math.floor(v);let S=null,dead=false;
function holder(g){const s=new T.Group(),rig=new T.Group();s.add(rig);g.add(s);s.visible=false;return{s,rig}}
function fit(h,size){const b=new T.Box3().setFromObject(h.rig),d=b.getSize(new T.Vector3()),m=Math.max(d.x,d.y,d.z);if(!(m>0))return;
 const k=size/m,c=b.getCenter(new T.Vector3());h.rig.scale.setScalar(k);h.rig.position.copy(c).multiplyScalar(-k);h.ok=true}
function ship(g,id,W){const h=holder(g),inner=new T.Group(),slots=A.ships.ships[id].slots;inner.rotation.y=Math.PI;
 Promise.all(Object.keys(slots).map(k=>{const d=slots[k],p=d.lite||d.hd;return A._load(p&&p.glb).then(sc=>{if(!sc)return;const piece=A._clone(sc),v=d.pivot_local||[0,0,0];piece.position.set(v[0],v[2],-v[1]);inner.add(piece)})})).then(()=>{h.rig.add(inner);fit(h,W*.3)});return h}
function creature(g,file,size){const h=holder(g);A._load('profiles/hd/env/'+file).then(sc=>{if(!sc)return;const c=A._clone(sc);c.rotation.y=Math.PI;h.rig.add(c);fit(h,size)});return h}
function make(world){const ad=A.fxAdapter(),W=ad.roadWidth(),g=new T.Group(),ids=Object.keys(A.ships.ships);
 const ships=Array.from({length:8},(_,i)=>Object.assign(ship(g,ids[i%ids.length],W),{k:frac(i*.618),v:.05+.03*(i%4),x:(i%2?1:-1)*W*(1.6+.3*(i%3)),y:W*[.5,-.5,1,-.2][i%4]}));
 const kind={'cry-me-a-reverb':['medusa.glb',.9,3],'nueva-anormalidad':['ave.glb',.6,6]}[world];
 const life=kind?Array.from({length:kind[2]},(_,i)=>Object.assign(creature(g,kind[0],W*kind[1]),{k:frac(i*.382+.1),v:kind[0]==='ave.glb'?.04:.012,x:(i%2?1:-1)*W*(1.9+.5*(i%3)),y:W*(1+.4*(i%3))})):[];
 ad.scene.add(g);return{ad,W,g,world,ships,life,o:{p:new T.Vector3(),f:new T.Vector3(),r:new T.Vector3(),u:new T.Vector3()}}}
function place(h,t,far){const{ad,o,W}=S,dt=-.6+frac(h.k+t*h.v)*far;ad.frameAt(dt,o);
 h.s.position.set(o.p.x+o.r.x*h.x,o.p.y+h.y+Math.sin(t*.9+h.k*9)*W*.12,o.p.z+o.r.z*h.x);h.s.rotation.y=Math.atan2(-o.f.x,-o.f.z);h.s.visible=!!h.ok}
A.render=function(ctx){
 if(!dead&&A.profile==='hd'&&A.ships){try{const w=(ctx.cm&&ctx.cm.world)||'';if(!S||S.world!==w){if(S)S.ad.scene.remove(S.g);S=make(w)}
  S.ships.forEach(h=>place(h,ctx.t,7));S.life.forEach(h=>place(h,ctx.t,6))}catch(e){dead=true;console.warn('alrededores off',e)}}return draw.apply(this,arguments)};
})(window);
