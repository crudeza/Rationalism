/* Modo carriles: pista limpia y legible. Piso oscuro, 4 carriles, aros parados del color del carril y una guia que une las notas.
   Oculta decoracion sobre la pista y los gates viejos. ?deco=1 devuelve la decoracion. */
(function(root){
const A=root.RES3D,T=root.THREE;if(!A||!T)return;
const draw=A.render,X=[-.75,-.25,.25,.75],COL=[0x00f0ff,0x66ff00,0xff8800,0xff2e97],DECO=/[?&]deco=1/.test(location.search),FAR=9,SEE=3.2;let S=null,dead=false;
function mat(c,o,top){const m=new T.MeshBasicMaterial({color:c,transparent:true,opacity:o,depthWrite:false,depthTest:!top,side:T.DoubleSide,fog:false});m.userData.legacy=true;return m}
function make(){const ad=A.fxAdapter(),g=new T.Group(),w=ad.laneOffset(.5),N=128;
 const add=(m,order)=>{m.frustumCulled=false;m.renderOrder=order;g.add(m);return m};
 const strip=(x,c,o,half,lift,order)=>{const geo=new T.BufferGeometry(),idx=[];geo.setAttribute('position',new T.BufferAttribute(new Float32Array(N*6),3));
  for(let i=0;i<N-1;i++){const a=i*2;idx.push(a,a+1,a+2,a+1,a+3,a+2)}geo.setIndex(idx);add(new T.Mesh(geo,mat(c,o)),order);return{geo,x,half,lift}};
 const strips=[strip(0,0x04060c,.9,w*2.1,.03,4)]
  .concat(X.map((x,i)=>strip(x,COL[i],.09,w*.46,.04,5)))
  .concat([-1,-.5,0,.5,1].map(x=>strip(x,0xbfefff,.75,w*(Math.abs(x)===1?.04:.018),.06,6)));
 const pads=X.map((x,i)=>add(new T.Mesh(new T.RingGeometry(w*.32,w*.44,32).rotateX(-Math.PI/2),mat(COL[i],.95)),7));
 const notes=Array.from({length:40},()=>{const n=new T.Group(),ring=new T.Mesh(new T.RingGeometry(w*.27,w*.42,6),mat(0xffffff,1,true));
  const edge=new T.Mesh(new T.RingGeometry(w*.42,w*.49,6),mat(0x000000,.85,true)),dot=new T.Mesh(new T.CircleGeometry(w*.09,6),mat(0xffffff,1,true));
  [edge,ring,dot].forEach((m,i)=>{m.renderOrder=20+i;m.frustumCulled=false;n.add(m)});n.visible=false;g.add(n);return{n,ring}});
 const pg=new T.BufferGeometry();pg.setAttribute('position',new T.BufferAttribute(new Float32Array(40*3),3));
 const path=add(new T.Line(pg,new T.LineBasicMaterial({color:0xffffff,transparent:true,opacity:.45,depthTest:false,fog:false})),19);
 ad.scene.add(g);return{ad,g,w,N,strips,pads,notes,path,o:{p:new T.Vector3(),f:new T.Vector3(),r:new T.Vector3(),u:new T.Vector3()}}}
function at(v,dt,x,lift){const{ad,o}=S;ad.frameAt(dt,o);return v.copy(o.p).addScaledVector(o.r,x).addScaledVector(o.u,lift)}
function update(run,t){const{N,ad,w}=S,v=new T.Vector3();
 S.strips.forEach(l=>{const a=l.geo.attributes.position,c=ad.laneOffset(l.x);for(let i=0;i<N;i++){const dt=-.3+i/(N-1)*FAR;
  for(let j=0;j<2;j++){at(v,dt,c+(j?l.half:-l.half),l.lift);a.setXYZ(i*2+j,v.x,v.y,v.z)}}a.needsUpdate=true});
 const pa=S.path.geometry.attributes.position;let n=0,next=null;
 for(let i=Math.max(0,run.next-4);i<run.cues.length&&n<S.notes.length;i++){const c=run.cues[i],d=c.t-t;if(d>SEE)break;if(d<0||c.state!=='pending')continue;
  if(next===null)next=c.lane;const q=S.notes[n];at(q.n.position,d,ad.laneOffset(X[c.lane]),w*.45);q.ring.material.color.setHex(COL[c.lane]);q.n.visible=true;
  pa.setXYZ(n,q.n.position.x,q.n.position.y,q.n.position.z);n++}
 pa.needsUpdate=true;S.path.geometry.setDrawRange(0,n);
 for(;n<S.notes.length;n++)S.notes[n].n.visible=false;
 S.pads.forEach((p,i)=>{at(p.position,0,ad.laneOffset(X[i]),.09);p.scale.setScalar(i===next?1.2:1);p.material.opacity=i===next?1:.55})}
function hide(o,v){if(o)o.visible=v}
A.render=function(ctx){const on=!!(ctx.run&&ctx.run.lanes);
 if(!dead){try{if(on&&!S)S=make();if(S){S.g.visible=on;if(on){update(ctx.run,ctx.t);hide(A.roadGroup,false);hide(A.cueGroup,false);hide(A._streaks,false);if(!DECO)hide(A.dirGroup,false)}else{hide(A.roadGroup,true);hide(A.cueGroup,true);hide(A.dirGroup,true)}}}
  catch(e){dead=true;if(S)S.g.visible=false;console.warn('carriles 3d off',e)}}return draw.apply(this,arguments)};
})(window);
