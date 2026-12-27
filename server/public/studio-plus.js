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
/* Versets : « Jean 3:16 », « 1 co 13 4-7 », « Ps 23 ». Texte Louis Segond 1910 (domaine public), dans vendor/lsg.json : marche sans Internet. */
const BOOKS='Genèse|Exode|Lévitique|Nombres|Deutéronome|Josué|Juges|Ruth|1 Samuel|2 Samuel|1 Rois|2 Rois|1 Chroniques|2 Chroniques|Esdras|Néhémie|Esther|Job|Psaumes|Proverbes|Ecclésiaste|Cantique des cantiques|Ésaïe|Jérémie|Lamentations|Ézéchiel|Daniel|Osée|Joël|Amos|Abdias|Jonas|Michée|Nahum|Habacuc|Sophonie|Aggée|Zacharie|Malachie|Matthieu|Marc|Luc|Jean|Actes|Romains|1 Corinthiens|2 Corinthiens|Galates|Éphésiens|Philippiens|Colossiens|1 Thessaloniciens|2 Thessaloniciens|1 Timothée|2 Timothée|Tite|Philémon|Hébreux|Jacques|1 Pierre|2 Pierre|1 Jean|2 Jean|3 Jean|Jude|Apocalypse'.split('|');
const plain=t=>t.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const KEYS=BOOKS.map(plain),ALIAS={gn:0,ex:1,lv:2,nb:3,dt:4,ps:18,psaume:18,pr:19,ec:20,ca:21,es:22,isaie:22,jr:23,mt:39,mc:40,lc:41,jn:42,ac:43,rm:44,ro:44,ga:47,ep:48,ph:49,col:50,he:57,jc:58,ap:65,'1co':45,'2co':46,'1th':51,'2th':52,'1tm':53,'2tm':54,'1p':59,'2p':60,'1jn':61,'2jn':62,'3jn':63};
let bible=null;
async function findVerses(txt){
  const m=/^\s*([1-3]?\s*[^\d:.,]+?)\.?\s*(\d{1,3})(?:\s*[:.,\s]\s*(\d{1,3})(?:\s*[-–à]\s*(\d{1,3}))?)?\s*$/i.exec(txt);if(!m)return null;
  const k=plain(m[1]);if(k.length<2)return null;
  let n=KEYS.indexOf(k);if(n<0)n=ALIAS[k]??KEYS.findIndex(x=>x.startsWith(k));if(n<0)return null;
  if(!bible){const r=await fetch('vendor/lsg.json');if(!r.ok)throw new Error('Texte biblique introuvable.');bible=await r.json()}
  let ch=+m[2],v=+m[3]||0;if(bible[n].length===1&&!v){v=ch;ch=1}   /* Jude 3 = verset 3 */
  const list=bible[n][ch-1];if(!list)return null;
  const a=v||1,z=Math.min(list.length,v?Math.max(v,+m[4]||v):list.length);if(a>list.length)return null;
  return{n,ch,a,z}}
const verseRef=(n,ch,v)=>BOOKS[n]+' '+ch+':'+v;
/* Lignes courtes : un verset long ne sort pas de l'écran */
const wrapText=(t,w=52)=>t.replace(new RegExp('(.{1,'+w+'})(\\s+|$)','g'),'$1\n').trim();
let shownVerse=null;
async function showVerse(n,ch,v){const t=bible[n][ch-1][v-1];await showTitle(wrapText(t)+'\n— '+verseRef(n,ch,v));shownVerse={n,ch,v}}
async function stepVerse(d){const s=shownVerse;if(!s)return;const v=s.v+d;if(v>=1&&v<=bible[s.n][s.ch-1].length)await showVerse(s.n,s.ch,v)}
card('titles','✍ Titres',function draw(body){
  const i=el('input');i.placeholder='Nom, thème ou verset (Jean 3:16…)';i.value=draft;const found=el('div');let seq=0;
  const show=async t=>{const r=await findVerses(t);return r?showVerse(r.n,r.ch,r.a):(shownVerse=null,showTitle(t))};
  const look=async()=>{const my=++seq,r=await findVerses(draft);if(my!==seq)return;
    found.replaceChildren(...(r?[el('b','',verseRef(r.n,r.ch,r.a)+(r.z>r.a?'-'+r.z:'')),el('div','',bible[r.n][r.ch-1][r.a-1])]:[]))};
  i.oninput=()=>{draft=i.value;look().catch(e=>found.textContent=e.message)};
  i.onkeydown=e=>{if(e.key==='Enter'&&draft.trim())show(draft.trim()).catch(x=>alertBox(x.message))};look().catch(()=>{});
  const nav=el('div','sx-row');nav.append(btn('◀ Verset précédent',()=>stepVerse(-1)),btn('Verset suivant ▶',()=>stepVerse(1)));
  const act=el('div','sx-row');act.append(btn('Afficher',()=>draft.trim()&&show(draft.trim()),'on'),btn('Masquer',hideTitle),btn('Préparer',()=>{if(draft.trim()){titles.push(draft.trim());put('sx-titles',titles);draft='';draw(body)}}));
  body.replaceChildren(i,found,act,nav,...titles.map((t,n)=>{const r=el('div','sx-row');r.append(btn('▶ '+t,()=>show(t)),btn('🗑',()=>{titles.splice(n,1);put('sx-titles',titles);draw(body)}));return r}))});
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
  if(t==='InputVolumeMeters'){meters(d);for(const i of d.inputs||[]){const f=vu[i.inputName];if(!f)continue;const p=Math.max(0,...(i.inputLevelsMul||[]).map(c=>c[1]));f.style.width=Math.max(0,Math.min(100,(20*Math.log10(p||1e-6)+60)/60*100))+'%'}return}
  const redraw=c=>{if(!c.box.hidden)Promise.resolve(c.draw(c.body)).catch(()=>{})};
  if(/^Input(Created|Removed|NameChanged|MuteStateChanged)$/.test(t))redraw(cards.audio);
  if(/^(SceneItem(EnableStateChanged|Created|Removed)|Current(Preview|Program)SceneChanged)$/.test(t))redraw(cards.items)});
/* Veille intelligente : micro coupé, silence, image figée, avec la correction en un clic. Seulement quand on diffuse ou enregistre. */
const warn=el('div');warn.id='sx-warns';document.body.append(warn);
css.textContent+=`#sx-warns{position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:80;display:flex;flex-direction:column;gap:6px;max-width:96vw}
#sx-warns>div{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:9px 14px;border-radius:14px;background:#5c1712;color:#fff;box-shadow:0 8px 30px rgba(0,0,0,.4)}`;
let lastSound=Date.now(),shot='',moved=false,same=0,shotScene='',watching=false,painted='';
const meters=d=>{for(const i of d.inputs||[])if((i.inputLevelsMul||[]).some(c=>c[1]>.003))lastSound=Date.now()};
async function watchLive(){
  const s=O.state(),list=[];
  if(!s.on){paintWarns(list);return}
  const on=async t=>{try{return (await req(t)).outputActive}catch{return false}};
  if(!(await on('GetStreamStatus')||await on('GetRecordStatus'))){lastSound=Date.now();same=0;paintWarns(list);return}
  let inputs=[];try{inputs=(await req('GetInputList')).inputs||[]}catch{}
  for(const{inputName,inputKind}of inputs){if(!/input_capture|pulse_input/.test(inputKind||''))continue;
    try{if((await req('GetInputMute',{inputName})).inputMuted)list.push(['Micro « '+inputName+' » coupé','Réactiver',()=>req('SetInputMute',{inputName,inputMuted:false})])}catch{}}
  const quiet=Math.round((Date.now()-lastSound)/1000);
  if(quiet>=15)list.push(['Aucun son depuis '+(quiet<60?quiet+' s':Math.floor(quiet/60)+' min'),'Ouvrir Son',()=>cards.audio.open(true)]);
  if(s.program!==shotScene){shotScene=s.program;shot='';moved=false;same=0}
  try{const x=(await req('GetSourceScreenshot',{sourceName:s.program,imageFormat:'jpeg',imageWidth:160,imageCompressionQuality:90})).imageData;
    if(shot){if(x===shot)same++;else{moved=true;same=0}}shot=x}catch{}
  /* « moved » : une image fixe voulue (titre, annonce) n'a jamais bougé, elle ne déclenche rien */
  if(moved&&same>=4){list.push(['Image figée sur « '+s.program+' »','Relancer la source',()=>restartScene(s.program)]);
    if(s.preview&&s.preview!==s.program)list.push(['Secours : « '+s.preview+' »','Mettre à l\'antenne',()=>req('TriggerStudioModeTransition')])}
  paintWarns(list)}
async function restartScene(sceneName,depth=0){
  for(const it of(await req('GetSceneItemList',{sceneName})).sceneItems||[]){const inputName=it.sourceName;if(!it.sceneItemEnabled)continue;
    if(it.inputKind==='ffmpeg_source'||it.inputKind==='vlc_source')await req('TriggerMediaInputAction',{inputName,mediaAction:'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART'});
    else if(it.inputKind==='browser_source')await req('PressInputPropertiesButton',{inputName,propertyName:'refreshnocache'});
    else if(it.sourceType==='OBS_SOURCE_TYPE_SCENE'&&depth<2)await restartScene(inputName,depth+1)}
  same=0}
function paintWarns(list){
  const sig=list.map(x=>x[0]).join('|');if(sig===painted)return;painted=sig;
  warn.replaceChildren(...list.map(([t,label,fix])=>{const r=el('div');r.append(el('span','','⚠ '+t),btn(label,fix,'on'));return r}))}
setInterval(()=>{if(watching)return;watching=true;watchLive().catch(()=>{}).finally(()=>watching=false)},3000);
/* La barre n'existe que dans l'onglet Studio connecté ; les cartes ouvertes reviennent */
let vis=false;
setInterval(()=>{const s=O.state(),v=s.on&&s.shown;if(v===vis)return;vis=v;bar.hidden=!v;
  for(const[id,c]of Object.entries(cards)){if(v){if(get('sx-open-'+id,false))c.open(true)}else{c.box.hidden=true;c.tab.classList.remove('on')}}},500);
})();
