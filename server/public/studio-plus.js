/* Outils du Studio : son, titres, santé du direct, enregistrement, éléments de scène, raccourcis. Cartes flottantes, fermées par défaut. */
(()=>{
const O=window.tprObs;if(!O||document.documentElement.classList.contains('dock'))return;
const $=id=>document.getElementById(id),req=O.req;
const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
const btn=(x,f,c)=>{const b=el('button','sx-b '+(c||''),x);b.type='button';b.onclick=()=>Promise.resolve(f(b)).catch(e=>alertBox(e.message));return b};
const get=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}},put=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
const css=el('style');css.textContent=`
#sx-bar{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:60;display:flex;gap:4px;padding:6px;border-radius:99px;max-width:96vw;overflow-x:auto}
#sx-bar,.sx-card{background:rgba(10,26,31,.92);color:#eef7f6;border:1px solid rgba(255,255,255,.12);box-shadow:0 18px 50px rgba(0,0,0,.45);backdrop-filter:blur(14px)}
#sx-bar[hidden],.sx-card[hidden]{display:none}
.sx-card{position:fixed;z-index:61;width:320px;height:340px;min-width:240px;min-height:150px;max-width:96vw;max-height:85vh;border-radius:18px;display:flex;flex-direction:column;resize:both;overflow:hidden}
.sx-head{display:flex;justify-content:space-between;align-items:center;padding:10px 14px;cursor:move;font-weight:600;touch-action:none}
.sx-body{padding:0 14px 14px;overflow:auto;display:flex;flex-direction:column;gap:10px}
.sx-b{border:0;border-radius:99px;padding:8px 14px;background:rgba(255,255,255,.09);color:inherit;font:inherit;cursor:pointer;white-space:nowrap}
.sx-b:hover{background:rgba(255,255,255,.18)}.sx-b.on{background:#2fbfa4;color:#04201b}.sx-b.red{background:#ff5a4e;color:#2a0503}
.sx-row{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.sx-body input,.sx-body select{width:100%;box-sizing:border-box;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(0,0,0,.3);color:inherit;padding:8px;font:inherit}
.sx-body input[type=range]{padding:0;border:0;accent-color:#2fbfa4}
.sx-vu{height:6px;border-radius:9px;background:rgba(255,255,255,.1);overflow:hidden}.sx-vu i{display:block;height:100%;width:0;background:linear-gradient(90deg,#2fbfa4 70%,#e8c47a 88%,#ff5a4e)}
.sx-big{font-size:30px;font-weight:700;font-variant-numeric:tabular-nums}.sx-warn{color:#ff8a80;font-weight:600}`;
document.head.append(css);
const bar=el('div');bar.id='sx-bar';bar.hidden=true;document.body.append(bar);
const cards={};let zTop=61;
function alertBox(t){const c=cards.health;c.open(true);c.msg.textContent=t}
function card(id,title,draw){
  const box=el('div','sx-card');box.hidden=true;const head=el('div','sx-head'),body=el('div','sx-body'),n=Object.keys(cards).length;
  const c={box,body,draw,tab:btn(title,()=>c.open(box.hidden)),open(v){box.hidden=!v;c.tab.classList.toggle('on',v);put('sx-open-'+id,v);if(v){box.style.zIndex=++zTop;if(O.state().on)Promise.resolve(draw(body)).catch(()=>{})}}};
  head.append(el('span','',title),btn('✕',()=>c.open(false)));box.append(head,body);document.body.append(box);bar.append(c.tab);
  const g=get('sx-pos-'+id,{x:20+n*46,y:90+n*36});
  const place=(x,y)=>{box.style.left=Math.max(0,Math.min(x,innerWidth-120))+'px';box.style.top=Math.max(0,Math.min(y,innerHeight-60))+'px'};
  place(g.x,g.y);if(g.w){box.style.width=g.w+'px';box.style.height=g.h+'px'}
  const save=()=>{if(!box.hidden)put('sx-pos-'+id,{x:box.offsetLeft,y:box.offsetTop,w:box.offsetWidth,h:box.offsetHeight})};
  head.onpointerdown=e=>{if(e.target.closest('button'))return;const dx=e.clientX-box.offsetLeft,dy=e.clientY-box.offsetTop;box.style.zIndex=++zTop;head.setPointerCapture(e.pointerId);head.onpointermove=m=>place(m.clientX-dx,m.clientY-dy);head.onpointerup=()=>{head.onpointermove=null;save()}};
  box.addEventListener('pointerup',save);cards[id]=c;return c}
/* Son */
const vu={};
card('audio','🎚 Son',async body=>{
  const list=(await req('GetInputList')).inputs||[],rows=[];
  for(const{inputName}of list){let v,m;try{v=await req('GetInputVolume',{inputName});m=await req('GetInputMute',{inputName})}catch{continue}
    const w=el('div'),top=el('div','sx-row'),s=el('input'),meter=el('div','sx-vu'),fill=el('i');meter.append(fill);vu[inputName]=fill;
    let muted=m.inputMuted;const mb=btn('',async()=>{await req('SetInputMute',{inputName,inputMuted:!muted});muted=!muted;paint()});
    const paint=()=>{mb.textContent=muted?'🔇 Muet':'🔊 Actif';mb.className='sx-b '+(muted?'red':'')};paint();
    s.type='range';s.min=-60;s.max=0;s.step=.5;s.value=v.inputVolumeDb;s.oninput=()=>req('SetInputVolume',{inputName,inputVolumeDb:+s.value}).catch(()=>{});
    top.append(el('span','',inputName),mb);w.append(top,meter,s);rows.push(w)}
  body.replaceChildren(...(rows.length?rows:[el('span','','Aucune source audio dans OBS.')]))});
/* Titres et versets (source texte OBS « TPR Titre », créée au premier affichage) */
const TITLE='TPR Titre';let titles=get('sx-titles',[]),draft='';
async function showTitle(text){
  const sceneName=O.state().program,inputs=(await req('GetInputList')).inputs||[];let id;
  if(!inputs.some(i=>i.inputName===TITLE)){const k=(await req('GetInputKindList')).inputKinds||[],inputKind=k.find(x=>/^text_gdiplus/.test(x))||k.find(x=>/^text/.test(x));
    id=(await req('CreateInput',{sceneName,inputName:TITLE,inputKind,inputSettings:{text},sceneItemEnabled:false})).sceneItemId}
  else{try{id=(await req('GetSceneItemId',{sceneName,sourceName:TITLE})).sceneItemId}catch{id=(await req('CreateSceneItem',{sceneName,sourceName:TITLE,sceneItemEnabled:false})).sceneItemId}}
  await req('SetInputSettings',{inputName:TITLE,inputSettings:{text}});await req('SetSceneItemEnabled',{sceneName,sceneItemId:id,sceneItemEnabled:true})}
async function hideTitle(){for(const sceneName of O.state().scenes){try{const{sceneItemId}=await req('GetSceneItemId',{sceneName,sourceName:TITLE});await req('SetSceneItemEnabled',{sceneName,sceneItemId,sceneItemEnabled:false})}catch{}}}
card('titles','✍ Titres',function draw(body){
  const i=el('input');i.placeholder='Nom, thème ou verset (Jean 3:16…)';i.value=draft;i.oninput=()=>draft=i.value;
  const act=el('div','sx-row');act.append(btn('Afficher',()=>draft.trim()&&showTitle(draft.trim()),'on'),btn('Masquer',hideTitle),btn('Préparer',()=>{if(draft.trim()){titles.push(draft.trim());put('sx-titles',titles);draft='';draw(body)}}));
  body.replaceChildren(i,act,...titles.map((t,n)=>{const r=el('div','sx-row');r.append(btn('▶ '+t,()=>showTitle(t)),btn('🗑',()=>{titles.splice(n,1);put('sx-titles',titles);draw(body)}));return r}))});
/* Santé du direct */
const h=card('health','📶 Santé',()=>{});
const hTime=el('div','sx-big','Hors antenne'),hInfo=el('div'),hState=el('div');h.msg=el('div','sx-warn');h.body.append(hTime,hInfo,hState,h.msg);
/* Enregistrement */
const r=card('rec','⏺ Enregistrer',()=>{}),rTime=el('div','sx-big','00:00:00'),rAct=el('div','sx-row');let stopArmed=0;
const rGo=btn('Démarrer',async b=>{const s=await req('GetRecordStatus');if(!s.outputActive)return req('StartRecord');
  if(Date.now()-stopArmed>3000){stopArmed=Date.now();b.textContent='Confirmer l\'arrêt';return}stopArmed=0;return req('StopRecord')},'red'),rPause=btn('Pause',()=>req('ToggleRecordPause'));
rAct.append(rGo,rPause);r.body.append(rTime,rAct);
let last=null;
setInterval(async()=>{const s=O.state();if(!s.on)return;
  try{const x=await req('GetStreamStatus');let kbps=0;if(last&&x.outputActive)kbps=Math.max(0,(x.outputBytes-last.outputBytes)*8/2000);
    const lost=last?x.outputSkippedFrames-last.outputSkippedFrames:0,bad=x.outputActive&&(x.outputReconnecting||lost>0||x.outputCongestion>.6);
    hTime.textContent=x.outputActive?x.outputTimecode.slice(0,8):'Hors antenne';
    hInfo.textContent=x.outputActive?Math.round(kbps)+' kbit/s · '+x.outputSkippedFrames+' images perdues sur '+x.outputTotalFrames:'';
    hState.textContent=!x.outputActive?'':x.outputReconnecting?'⚠ Reconnexion en cours':bad?'⚠ La diffusion faiblit':'● Diffusion stable';
    hState.className=bad?'sx-warn':'';h.tab.classList.toggle('red',!!bad);last=x}catch{}
  try{const x=await req('GetRecordStatus');rTime.textContent=(x.outputTimecode||'00:00:00').slice(0,8);
    if(Date.now()-stopArmed>3000)rGo.textContent=x.outputActive?'Arrêter':'Démarrer';rPause.hidden=!x.outputActive;rPause.textContent=x.outputPaused?'Reprendre':'Pause';
    r.tab.textContent=x.outputActive?(x.outputPaused?'⏸ ':'🔴 ')+rTime.textContent:'⏺ Enregistrer'}catch{}},2000);
/* Éléments d'une scène */
let side='program';
card('items','👁 Éléments',async function draw(body){
  const sceneName=O.state()[side],tabs=el('div','sx-row');
  for(const[k,n]of[['preview','Aperçu'],['program','En direct']])tabs.append(btn(n,()=>{side=k;return draw(body)},side===k?'on':''));
  const items=sceneName?(await req('GetSceneItemList',{sceneName})).sceneItems||[]:[];
  body.replaceChildren(tabs,el('b','',sceneName||'—'),...items.slice().reverse().map(it=>{const row=el('div','sx-row');
    row.append(el('span','',it.sourceName),btn(it.sceneItemEnabled?'Visible':'Masqué',async()=>{await req('SetSceneItemEnabled',{sceneName,sceneItemId:it.sceneItemId,sceneItemEnabled:!it.sceneItemEnabled});await draw(body)},it.sceneItemEnabled?'on':''));return row}))});
/* Raccourcis clavier */
card('keys','⌨ Raccourcis',b=>b.replaceChildren(...['1 à 9 : mettre la scène 1 à 9 en Aperçu','Espace ou Entrée : lancer la transition','M : montrer ou cacher la carte Son','Échap : fermer les cartes'].map(t=>el('div','',t))));
addEventListener('keydown',e=>{const s=O.state();if(!s.on||!s.shown||e.repeat||e.ctrlKey||e.altKey||e.metaKey||e.target.closest?.('input,select,textarea,dialog'))return;
  const n=/^(Digit|Numpad)([1-9])$/.exec(e.code);
  if(n&&s.scenes[n[2]-1])O.setPreview(s.scenes[n[2]-1]);
  else if(e.code==='Space'||e.key==='Enter'){if(s.preview!==s.program)req('TriggerStudioModeTransition').catch(x=>alertBox(x.message))}
  else if(e.key.toLowerCase()==='m')cards.audio.open(cards.audio.box.hidden);
  else if(e.key==='Escape')Object.values(cards).forEach(c=>c.open(false));
  else return;
  e.preventDefault()});
addEventListener('obs',e=>{const t=e.detail.eventType,d=e.detail.eventData||{};
  if(t==='InputVolumeMeters'){for(const i of d.inputs||[]){const f=vu[i.inputName];if(!f)continue;const p=Math.max(0,...(i.inputLevelsMul||[]).map(c=>c[1]));f.style.width=Math.max(0,Math.min(100,(20*Math.log10(p||1e-6)+60)/60*100))+'%'}return}
  const redraw=c=>{if(!c.box.hidden)Promise.resolve(c.draw(c.body)).catch(()=>{})};
  if(/^Input(Created|Removed|NameChanged|MuteStateChanged)$/.test(t))redraw(cards.audio);
  if(/^(SceneItem(EnableStateChanged|Created|Removed)|Current(Preview|Program)SceneChanged)$/.test(t))redraw(cards.items)});
/* La barre n'existe que dans l'onglet Studio connecté ; les cartes ouvertes reviennent */
let vis=false;
setInterval(()=>{const s=O.state(),v=s.on&&s.shown;if(v===vis)return;vis=v;bar.hidden=!v;
  for(const[id,c]of Object.entries(cards)){if(v){if(get('sx-open-'+id,false))c.open(true)}else{c.box.hidden=true;c.tab.classList.remove('on')}}},500);
})();
