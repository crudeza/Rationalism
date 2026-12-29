/* Modo carriles (?modo=carriles): 4 carriles D F J K, juicio por tiempo. Sin el parametro no hace nada. */
(function(root){
if(!/[?&]modo=carriles\b/.test((root.location||{}).search||'')&&!root.LANES_FORCE)return;
const RES=root.RES,X=[-.75,-.25,.25,.75],COL=['#00f0ff','#66ff00','#ff8800','#ff2e97'],KEYS=['KeyD','KeyF','KeyJ','KeyK'];
let run=null,ac=null;const mk=RES.createRun,press0=RES.press;
RES.createRun=function(cm,tier,opt){const r=mk(cm,tier,opt);let prev=1;
  r.cues.forEach(c=>{const l=c.type==='ring'?Math.max(0,Math.min(3,Math.floor((c.x+1)*2))):3-prev;c.lane=prev=l;c.type='ring';c.x=X[l];c.y=0});
  r.lanes=true;r.lane=1;r.score=0;r.od=0;r.odUntil=0;r.miss0=0;r.stray=0;r.cfg.span=.2/r.cfg.core;return run=r};
const mult=(r,t)=>(1+Math.min(3,Math.floor(r.stats.combo/10)))*(t<r.odUntil?2:1);
RES.press=function(r,t,l){
  if(!r.lanes)return press0(r,t);
  if(l==null){if(r.od>=40&&t>=r.odUntil){r.od-=40;r.odUntil=t+6;say('OVERDRIVE x2','#0ff')}return}
  r.lane=l;let best=null,bd=r.cfg.good;
  for(let i=r.next;i<r.cues.length;i++){const c=r.cues[i],d=Math.abs(c.t+r.cfg.calib-t);if(c.t-t>.5)break;if(c.lane===l&&c.state==='pending'&&d<=bd){best=c;bd=d}}
  if(best){const g=bd<=r.cfg.perfect?'perfect':'good';RES.grade(r,best,g);r.score+=(g==='perfect'?100:60)*mult(r,t);r.od=Math.min(100,r.od+(g==='perfect'?4.5:3));
    say(g==='perfect'?'PERFECT':'BIEN',COL[l]);tone(520+l*130,.07,'triangle',.12);flash(l,COL[l])}
  else if(t>=r.cm.startMark&&!r.flying){ // toque en falso: cuenta como fallo de la frase
    const p=r.cm.phrases.find(p=>t>=p.t0&&t<p.t1);r.stray++;if(p){RES.grade(r,{phrase:p.id,t},'miss');r.miss0=r.stats.miss}fail(l,'FALSO')}
};
if(!root.document)return;
function tone(f,d,type,v){try{ac=ac||new AudioContext();const o=ac.createOscillator(),g=ac.createGain(),n=ac.currentTime;o.type=type;o.frequency.value=f;g.gain.setValueAtTime(v,n);g.gain.exponentialRampToValueAtTime(.001,n+d);o.connect(g).connect(ac.destination);o.start(n);o.stop(n+d)}catch(e){}}
const el=(css,p)=>{const e=document.createElement('div');e.style.cssText=css;(p||document.body).appendChild(e);return e};
const ui=el('position:fixed;inset:0;pointer-events:none;z-index:2;display:none;font:900 20px system-ui'),
 hud=el('position:absolute;right:12px;top:30px;text-align:right;color:#fff',ui),
 msg=el('position:absolute;left:0;right:0;top:56%;text-align:center;font-size:28px',ui),
 red=el('position:absolute;inset:0;box-shadow:inset 0 0 120px #f03;opacity:0',ui),
 bar=el('position:absolute;left:15%;right:15%;bottom:8px;display:flex;gap:6px',ui);
const pads=COL.map((c,i)=>{const b=el('flex:1;height:64px;line-height:64px;text-align:center;border:2px solid '+c+';border-radius:12px;color:'+c+';background:#0009;pointer-events:auto;touch-action:none',bar);
  b.textContent='DFJK'[i];b.addEventListener('pointerdown',e=>{e.preventDefault();hit(i)});return b});
function say(t,c){if(!root.document)return;msg.textContent=t;msg.style.color=c;msg.animate([{opacity:1,transform:'scale(1.3)'},{opacity:0,transform:'scale(1)'}],{duration:450,fill:'forwards'})}
function flash(i,c){if(!root.document)return;pads[i].animate([{background:c},{background:'#0009'}],220)}
function fail(i,t){if(!root.document)return;say(t,'#ff3355');tone(90,.18,'sawtooth',.16);red.animate([{opacity:.9},{opacity:0}],300);if(i!=null)flash(i,'#ff3355')
  const c=document.getElementById('c3d');if(c)c.animate([{transform:'translateX(-9px)'},{transform:'translateX(7px)'},{transform:'none'}],160)}
function hit(i){const t=root.RES_DEBUG&&root.RES_DEBUG.t;if(run&&t!=null)RES.press(run,t,i)}
addEventListener('keydown',e=>{const i=KEYS.indexOf(e.code);if(i>=0&&!e.repeat){e.stopImmediatePropagation();hit(i)}},true);
(function loop(){requestAnimationFrame(loop);const on=run&&document.body.classList.contains('play');ui.style.display=on?'block':'none';if(!on)return;
  if(run.stats.miss>run.miss0){run.miss0=run.stats.miss;fail(null,'FALLO')}
  const t=root.RES_DEBUG.t;hud.innerHTML=run.score.toLocaleString()+'<br>x'+mult(run,t)+' · combo '+run.stats.combo+'<br>ROLL '+Math.round(run.od)+'%'+(run.od>=40?' · ESPACIO':'')})();
})(typeof window!=='undefined'?window:globalThis);
