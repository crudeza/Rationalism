/* Modo carriles: dibuja los 4 carriles, la linea de golpe y las notas con el color de cada carril. */
(function(root){
const A=root.RES3D,T=root.THREE;if(!A||!T)return;
const draw=A.render,X=[-.75,-.25,.25,.75],COL=[0x00f0ff,0x66ff00,0xff8800,0xff2e97];let S=null,dead=false;
function mat(c,o){const m=new T.MeshBasicMaterial({color:c,transparent:true,opacity:o,depthWrite:false,side:T.DoubleSide,fog:false});m.userData.legacy=true;return m}
function make(){const ad=A.fxAdapter(),g=new T.Group(),w=ad.laneOffset(.5),N=48;
 const add=m=>{m.frustumCulled=false;m.renderOrder=6;g.add(m);return m};
 const lines=[[-1,0x9fefff,.9,.06],[-.5,0xffffff,.35,.03],[0,0xffffff,.35,.03],[.5,0xffffff,.35,.03],[1,0x9fefff,.9,.06]].concat(X.map((x,i)=>[x,COL[i],.12,.9])).map(([x,c,o,wd])=>{
  const geo=new T.BufferGeometry(),idx=[];geo.setAttribute('position',new T.BufferAttribute(new Float32Array(N*6),3));
  for(let i=0;i<N-1;i++){const a=i*2;idx.push(a,a+1,a+2,a+1,a+3,a+2)}geo.setIndex(idx);add(new T.Mesh(geo,mat(c,o)));return{geo,x,h:wd*w/2}});
 const flat=(geo,c,o)=>{geo.rotateX(-Math.PI/2);return add(new T.Mesh(geo,mat(c,o)))};
 const pads=X.map((x,i)=>flat(new T.RingGeometry(w*.3,w*.42,32),COL[i],.95));
 const gems=Array.from({length:48},()=>{const m=flat(new T.CircleGeometry(w*.34,6),0xffffff,.95);m.add(new T.Mesh(new T.CircleGeometry(w*.14,6).rotateX(-Math.PI/2).translate(0,.02,0),mat(0xffffff,.9)));m.children[0].renderOrder=7;return m});
 ad.scene.add(g);return{ad,g,N,lines,pads,gems,o:{p:new T.Vector3(),f:new T.Vector3(),r:new T.Vector3(),u:new T.Vector3()}}}
function at(v,dt,x,lift){const{ad,o}=S;ad.frameAt(dt,o);return v.copy(o.p).addScaledVector(o.r,x).addScaledVector(o.u,lift)}
function update(run,t){const{N,ad}=S,v=new T.Vector3();
 S.lines.forEach(l=>{const a=l.geo.attributes.position,c=ad.laneOffset(l.x);for(let i=0;i<N;i++){const dt=-.3+i/(N-1)*3.5;
  for(let j=0;j<2;j++){at(v,dt,c+(j?l.h:-l.h),.05);a.setXYZ(i*2+j,v.x,v.y,v.z)}}a.needsUpdate=true});
 S.pads.forEach((p,i)=>at(p.position,0,ad.laneOffset(X[i]),.08));
 let n=0;for(let i=Math.max(0,run.next-4);i<run.cues.length&&n<S.gems.length;i++){const c=run.cues[i],d=c.t-t;if(d>2.6)break;if(d<-.15||c.state!=='pending')continue;
  const m=S.gems[n++];at(m.position,d,ad.laneOffset(X[c.lane]),.12);m.material.color.setHex(COL[c.lane]);m.visible=true}
 for(;n<S.gems.length;n++)S.gems[n].visible=false}
A.render=function(ctx){const on=ctx.run&&ctx.run.lanes;
 if(!dead){try{if(on&&!S)S=make();if(S){S.g.visible=!!on;if(on)update(ctx.run,ctx.t)}}catch(e){dead=true;if(S)S.g.visible=false;console.warn('carriles 3d off',e)}}return draw.apply(this,arguments)};
})(window);
