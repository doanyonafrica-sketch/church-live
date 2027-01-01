/* Outils du Studio : son, titres, santé du direct, enregistrement, éléments de scène, raccourcis. Cartes flottantes, fermées par défaut. */
(()=>{
const O=window.tprObs;if(!O||document.documentElement.classList.contains('dock'))return;
const $=id=>document.getElementById(id),req=O.req,setLabel=O.label;   /* setLabel(élément, icône, texte) : voir studio.js */
const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
const btn=(x,f,c)=>{const b=el('button','sx-b '+(c||''),x);b.type='button';b.onclick=()=>Promise.resolve(f(b)).catch(e=>alertBox(e.message));return b};
const ibtn=(icon,x,f,c,after)=>{const b=btn('',f,c);setLabel(b,icon,x,after);return b};
const get=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}},put=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
const css=el('style');css.textContent=`
#sx-bar{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:60;display:flex;gap:4px;padding:6px;border-radius:99px;max-width:96vw;overflow-x:auto}
#sx-bar,.sx-card{background:rgba(10,26,31,.92);color:#eef7f6;border:1px solid rgba(255,255,255,.12);box-shadow:0 18px 50px rgba(0,0,0,.45);backdrop-filter:blur(14px)}
#sx-bar[hidden],.sx-card[hidden]{display:none}
.sx-card.sized{max-height:85vh}
.sx-card{position:fixed;z-index:61;width:320px;min-width:240px;min-height:90px;max-width:96vw;max-height:min(85vh,460px);border-radius:18px;display:flex;flex-direction:column;resize:both;overflow:hidden}
.sx-head{display:flex;justify-content:space-between;align-items:center;padding:10px 14px;cursor:move;font-weight:600;touch-action:none}
.sx-body{padding:0 14px 14px;overflow:auto;display:flex;flex-direction:column;gap:10px}
.sx-b{border:0;border-radius:99px;padding:8px 14px;background:rgba(255,255,255,.09);color:inherit;font:inherit;cursor:pointer;white-space:nowrap}
.sx-b:hover{background:rgba(255,255,255,.18)}.sx-b.on{background:#2fbfa4;color:#04201b}.sx-b.red{background:#ff5a4e;color:#2a0503}
.sx-b:focus-visible{outline:2px solid #e8c47a;outline-offset:2px}.sx-small{font-size:12px;opacity:.75}.sx-air{color:#ff8a80;font-weight:600}
.sx-card .ic,#sx-bar .ic,#sx-warns .ic{margin-right:.45em}.sx-card .ic.after{margin:0 0 0 .45em}.sx-card .ic.solo{margin:0}
.sx-chk{display:flex;gap:8px;align-items:center}.sx-body .sx-chk input{width:auto}.sx-body .sx-row select{width:auto}
.sx-row{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.sx-body input,.sx-body select{width:100%;box-sizing:border-box;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(0,0,0,.3);color:inherit;padding:8px;font:inherit}
.sx-body input[type=range]{padding:0;border:0;accent-color:#2fbfa4}
.sx-vu{height:6px;border-radius:9px;background:rgba(255,255,255,.1);overflow:hidden}.sx-vu i{display:block;height:100%;width:0;background:linear-gradient(90deg,#2fbfa4 70%,#e8c47a 88%,#ff5a4e)}
.sx-b.recon:not(.on) .ic{color:#ff5a4e}
.sx-big{font-size:30px;font-weight:700;font-variant-numeric:tabular-nums}.sx-warn{color:#ff8a80;font-weight:600}`;
document.head.append(css);
const bar=el('div');bar.id='sx-bar';bar.hidden=true;document.body.append(bar);
const cards={};let zTop=61;
function alertBox(t){const c=cards.health;c.open(true);c.msg.textContent=t}
function card(id,icon,title,draw){
  const box=el('div','sx-card');box.hidden=true;const head=el('div','sx-head'),body=el('div','sx-body'),n=Object.keys(cards).length;
  /* un seul dessin à la fois : une rafale d'événements d'OBS ne laisse jamais une ancienne liste à l'écran */
  let busy=false,again=false;
  const redraw=async()=>{if(box.hidden||!O.state().on)return;if(busy){again=true;return}busy=true;
    try{do{again=false;await c.draw(body)}while(again)}catch{}finally{busy=false}};
  const c={box,body,draw,redraw,tab:ibtn(icon,title,()=>c.open(box.hidden)),open(v){box.hidden=!v;mark(v);put('sx-open-'+id,v);if(v){box.style.zIndex=++zTop;fit();redraw()}},hide(){box.hidden=true;mark(false)}};
  const mark=v=>{c.tab.classList.toggle('on',v);c.tab.setAttribute('aria-pressed',String(v))};mark(false);
  const close=ibtn('close','',()=>c.open(false));close.setAttribute('aria-label','Fermer « '+title+' »');
  box.setAttribute('role','region');box.setAttribute('aria-label',title);
  const name=el('span');setLabel(name,icon,title);head.append(name,close);box.append(head,body);document.body.append(box);bar.append(c.tab);
  /* place d'origine : côte à côte, sans se recouvrir. La place voulue est gardée : une fenêtre rétrécie puis agrandie la retrouve */
  const home=()=>{const cols=Math.max(1,Math.floor((innerWidth-20)/336));return{x:20+n%cols*336,y:90+Math.floor(n/cols)*200}};
  let pos=get('sx-pos-'+id,null)||home();
  const fit=()=>{box.style.left=Math.max(0,Math.min(pos.x,innerWidth-(box.offsetWidth||320)))+'px';box.style.top=Math.max(0,Math.min(pos.y,innerHeight-Math.min(box.offsetHeight||90,innerHeight-70)-70))+'px'};
  const size=()=>{box.style.width=pos.w?pos.w+'px':'';box.style.height=pos.h?pos.h+'px':'';box.classList.toggle('sized',!!pos.h)};
  size();fit();c.fit=fit;
  c.reset=()=>{pos=home();try{localStorage.removeItem('sx-pos-'+id)}catch{}size();fit()};
  const save=()=>{if(box.hidden)return;pos.w=parseInt(box.style.width)||0;pos.h=parseInt(box.style.height)||0;box.classList.toggle('sized',!!pos.h);put('sx-pos-'+id,pos)};
  head.onpointerdown=e=>{if(e.target.closest('button'))return;const dx=e.clientX-box.offsetLeft,dy=e.clientY-box.offsetTop;box.style.zIndex=++zTop;head.setPointerCapture(e.pointerId);
    head.onpointermove=m=>{pos.x=Math.max(0,Math.min(m.clientX-dx,innerWidth-box.offsetWidth));pos.y=Math.max(0,Math.min(m.clientY-dy,innerHeight-60));box.style.left=pos.x+'px';box.style.top=pos.y+'px'};
    head.onpointerup=head.onpointercancel=()=>{head.onpointermove=null;save()}};
  box.addEventListener('pointerup',save);cards[id]=c;return c}
addEventListener('resize',()=>{for(const c of Object.values(cards))if(!c.box.hidden)c.fit()});
/* Son */
const vu={},mix={};
/* un seul ordre de volume en route à la fois : le dernier réglage gagne, OBS n'est jamais inondé */
function volSender(inputName){let next=null,busy=false;return async v=>{next=v;if(busy)return;busy=true;
  try{while(next!=null){const x=next;next=null;await req('SetInputVolume',{inputName,inputVolumeDb:x})}}catch{}finally{busy=false}}}
card('audio','sliders','Son',async body=>{
  const list=(await req('GetInputList')).inputs||[],rows=[];
  for(const k of Object.keys(vu)){delete vu[k];delete mix[k]}
  for(const{inputName}of list){let v,m;try{v=await req('GetInputVolume',{inputName});m=await req('GetInputMute',{inputName})}catch{continue}
    const w=el('div'),top=el('div','sx-row'),s=el('input'),meter=el('div','sx-vu'),fill=el('i'),db=el('span','sx-small');meter.append(fill);vu[inputName]=fill;
    let muted=m.inputMuted,held=false;const mb=btn('',()=>req('SetInputMute',{inputName,inputMuted:!muted}).then(()=>mute(!muted)));
    const mute=x=>{muted=x;setLabel(mb,x?'mute':'sound',x?'Muet':'Actif');mb.className='sx-b '+(x?'red':'')};mute(muted);
    const showDb=()=>db.textContent=+s.value<=-60?'silence':(+s.value).toFixed(1).replace('.',',')+' dB',send=volSender(inputName);
    s.type='range';s.min=-60;s.max=0;s.step=.5;s.value=v.inputVolumeDb;s.setAttribute('aria-label','Volume de '+inputName);showDb();
    s.onpointerdown=()=>{held=true};s.onpointerup=s.onpointercancel=()=>{held=false};
    s.oninput=()=>{showDb();send(+s.value<=-60?-100:+s.value)};
    mix[inputName]={mute,vol:x=>{if(!held){s.value=x;showDb()}}};   /* réglé dans OBS : le curseur suit, sauf pendant qu'on le tient */
    const nm=el('span','',inputName);nm.append(' ',db);top.append(nm,mb);w.append(top,meter,s);rows.push(w)}
  body.replaceChildren(...(rows.length?rows:[el('span','','Aucune source audio dans OBS.')]))});
/* Titres et versets (source texte OBS « TPR Titre », créée au premier affichage) */
const TITLE='TPR Titre';let titles=get('sx-titles',[]),draft='',onAir=null,hideT=null;   /* onAir : titre affiché {text,label,sceneName,id} */
/* les ordres d'affichage passent un par un : deux appuis rapides sur « suivant » avancent bien de deux versets */
let chain=Promise.resolve();const serial=f=>{const p=chain.then(f);chain=p.catch(()=>{});return p};
const airLine=el('div','sx-small');
function paintAir(){if(onAir)setLabel(airLine,'dot','À l\'écran : '+onAir.label);else{airLine.tprLabel='';airLine.textContent='Rien à l\'écran'}airLine.className=onAir?'sx-air':'sx-small'}
paintAir();
/* Première création : texte lisible, centré en bas, qui rétrécit seul s'il est trop long. Ensuite, la place et le style choisis dans OBS sont respectés. */
const STYLE={font:{face:'Segoe UI',style:'Bold',size:64,flags:1},color:0xffffff,align:'center',valign:'bottom',outline:true,outline_size:4,outline_color:0,outline_opacity:100,bk_color:0,bk_opacity:55};
const KEEP=['positionX','positionY','rotation','scaleX','scaleY','cropLeft','cropRight','cropTop','cropBottom','alignment','boundsType','boundsAlignment'];
async function placeTitle(sceneName,sceneItemId){
  try{
    let tr=null;
    for(const other of O.state().scenes){if(other===sceneName)continue;   /* déjà placé dans une autre scène : même place ici */
      try{const{sceneItemId:o}=await req('GetSceneItemId',{sceneName:other,sourceName:TITLE}),t=(await req('GetSceneItemTransform',{sceneName:other,sceneItemId:o})).sceneItemTransform;
        tr=Object.fromEntries(KEEP.filter(k=>t[k]!=null).map(k=>[k,t[k]]));for(const k of['boundsWidth','boundsHeight'])if(t[k]>=1)tr[k]=t[k];break}catch{}}
    if(!tr){const{baseWidth:W,baseHeight:H}=await req('GetVideoSettings');
      tr={positionX:W/2,positionY:H*.94,alignment:8,boundsType:'OBS_BOUNDS_MAX_ONLY',boundsAlignment:8,boundsWidth:W*.9,boundsHeight:H*.4}}
    await req('SetSceneItemTransform',{sceneName,sceneItemId,sceneItemTransform:tr})}catch{}}
async function showTitle(text,label){
  const sceneName=O.state().program,inputs=(await req('GetInputList')).inputs||[];let id,fresh=true;
  if(!sceneName)throw new Error('Aucune scène en direct dans OBS.');
  if(!inputs.some(i=>i.inputName===TITLE)){const k=(await req('GetInputKindList')).inputKinds||[],inputKind=k.find(x=>/^text_gdiplus/.test(x))||k.find(x=>/^text/.test(x));
    if(!inputKind)throw new Error('OBS n\'a pas de source « Texte ».');
    id=(await req('CreateInput',{sceneName,inputName:TITLE,inputKind,inputSettings:/gdiplus/.test(inputKind)?{...STYLE,text}:{text,font:STYLE.font,outline:true},sceneItemEnabled:false})).sceneItemId}
  else{try{id=(await req('GetSceneItemId',{sceneName,sourceName:TITLE})).sceneItemId;fresh=false}catch{id=(await req('CreateSceneItem',{sceneName,sourceName:TITLE,sceneItemEnabled:false})).sceneItemId}}
  if(fresh)await placeTitle(sceneName,id);
  await req('SetInputSettings',{inputName:TITLE,inputSettings:{text}});await req('SetSceneItemEnabled',{sceneName,sceneItemId:id,sceneItemEnabled:true});
  onAir={text,label:label||text,sceneName,id};paintAir();
  clearTimeout(hideT);const secs=+get('sx-title-secs',0);if(secs)hideT=setTimeout(()=>serial(hideTitle).catch(()=>{}),secs*1000)}
async function hideTitle(){clearTimeout(hideT);onAir=null;paintAir();
  for(const sceneName of O.state().scenes){try{const{sceneItemId}=await req('GetSceneItemId',{sceneName,sourceName:TITLE});await req('SetSceneItemEnabled',{sceneName,sceneItemId,sceneItemEnabled:false})}catch{}}}
/* La scène en direct change : le titre la suit (case cochée), sinon il est retiré. Il ne réapparaît plus tout seul quand on revient à l'ancienne scène. */
const sceneMoved=()=>{if(!onAir)return;serial(async()=>{const a=onAir;if(!a||a.sceneName===O.state().program)return;
  if(get('sx-title-follow',false)){await showTitle(a.text,a.label)}else{onAir=null;clearTimeout(hideT);paintAir()}
  setTimeout(()=>{if(O.state().program!==a.sceneName)req('SetSceneItemEnabled',{sceneName:a.sceneName,sceneItemId:a.id,sceneItemEnabled:false}).catch(()=>{})},1200)   /* après l'effet de passage */
}).catch(()=>{})};
/* Versets : « Jean 3:16 », « 1 co 13 4-7 », « Ps 23 ». Texte Louis Segond 1910 (domaine public), dans vendor/lsg.json : marche sans Internet. */
const BOOKS='Genèse|Exode|Lévitique|Nombres|Deutéronome|Josué|Juges|Ruth|1 Samuel|2 Samuel|1 Rois|2 Rois|1 Chroniques|2 Chroniques|Esdras|Néhémie|Esther|Job|Psaumes|Proverbes|Ecclésiaste|Cantique des cantiques|Ésaïe|Jérémie|Lamentations|Ézéchiel|Daniel|Osée|Joël|Amos|Abdias|Jonas|Michée|Nahum|Habacuc|Sophonie|Aggée|Zacharie|Malachie|Matthieu|Marc|Luc|Jean|Actes|Romains|1 Corinthiens|2 Corinthiens|Galates|Éphésiens|Philippiens|Colossiens|1 Thessaloniciens|2 Thessaloniciens|1 Timothée|2 Timothée|Tite|Philémon|Hébreux|Jacques|1 Pierre|2 Pierre|1 Jean|2 Jean|3 Jean|Jude|Apocalypse'.split('|');
const plain=t=>t.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const KEYS=BOOKS.map(plain),ALIAS={gn:0,ex:1,lv:2,nb:3,dt:4,ps:18,psaume:18,pr:19,ec:20,ca:21,es:22,isaie:22,jr:23,mt:39,mc:40,lc:41,jn:42,ac:43,rm:44,ro:44,ga:47,ep:48,ph:49,col:50,he:57,jc:58,ap:65,jg:6,jb:17,is:22,ml:38,phm:56,jd:64,'1co':45,'2co':46,'1th':51,'2th':52,'1tm':53,'2tm':54,'1p':59,'2p':60,'1jn':61,'2jn':62,'3jn':63};
let bible=null;
async function findVerses(txt){
  txt=txt.replace(/(\d)\s*(?:versets?|vs?)\.?\s*(?=\d)/i,'$1:');   /* « Jean 3 verset 16 », « Jean 3v16 » */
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
let shownVerse=null;   /* {n,ch,v} et, pour un passage, a et z (premier et dernier versets demandés) */
async function showVerse(s){const ref=verseRef(s.n,s.ch,s.v),k=s.z>s.a&&s.v>=s.a&&s.v<=s.z?' ('+(s.v-s.a+1)+' sur '+(s.z-s.a+1)+')':'';
  await showTitle(wrapText(bible[s.n][s.ch-1][s.v-1])+'\n— '+ref,ref+k);shownVerse=s}
/* précédent / suivant : passe au chapitre voisin en bout de chapitre */
const stepVerse=d=>serial(async()=>{const s=shownVerse;if(!s)throw new Error('Affichez d\'abord un verset.');
  const b=bible[s.n];let{ch}=s,v=s.v+d;
  if(v<1){if(ch===1)return;ch--;v=b[ch-1].length}else if(v>b[ch-1].length){if(ch===b.length)return;ch++;v=1}
  await showVerse(ch===s.ch?{...s,v}:{n:s.n,ch,v})});
const say=t=>serial(async()=>{await showTitle(t);shownVerse=null});
const show=async t=>{const r=await findVerses(t);return r?serial(()=>showVerse({...r,v:r.a})):say(t)};
card('titles','edit','Titres',function draw(body){
  const i=el('input');i.placeholder='Nom, thème ou verset (Jean 3:16…)';i.setAttribute('aria-label','Titre ou verset');i.value=draft;const found=el('div');let seq=0;
  const asIs=btn('Texte tel quel',()=>draft.trim()&&say(draft.trim()));asIs.title='Afficher ce qui est écrit, sans chercher de verset (« Cantique 5 »)';asIs.hidden=true;
  const look=async()=>{const my=++seq,r=await findVerses(draft);if(my!==seq)return;asIs.hidden=!r;
    found.replaceChildren(...(r?[el('b','',verseRef(r.n,r.ch,r.a)+(r.z>r.a?'-'+r.z:'')),el('div','',bible[r.n][r.ch-1][r.a-1])]:[]))};
  i.oninput=()=>{draft=i.value;look().catch(e=>found.textContent=e.message)};
  i.onkeydown=e=>{if(e.key==='Enter'&&draft.trim())show(draft.trim()).catch(x=>alertBox(x.message))};look().catch(()=>{});
  const nav=el('div','sx-row');nav.append(el('span','','Verset'),ibtn('left','Précédent',()=>stepVerse(-1)),ibtn('right','Suivant',()=>stepVerse(1),'',true));
  const act=el('div','sx-row');act.append(btn('Afficher',()=>draft.trim()&&show(draft.trim()),'on'),btn('Masquer',()=>serial(hideTitle)),btn('Préparer',()=>{if(draft.trim()){titles.push(draft.trim());put('sx-titles',titles);draft='';draw(body)}}),asIs);
  const opt=el('div','sx-row'),dur=el('select'),fl=el('label','sx-chk'),fc=el('input');
  for(const[v,t]of[[0,'Reste affiché'],[10,'Se masque après 10 s'],[20,'Se masque après 20 s'],[30,'Se masque après 30 s'],[60,'Se masque après 1 min']]){const o=el('option','',t);o.value=v;dur.append(o)}
  dur.value=String(get('sx-title-secs',0));dur.setAttribute('aria-label','Durée d\'affichage');dur.onchange=()=>put('sx-title-secs',+dur.value);
  fc.type='checkbox';fc.checked=get('sx-title-follow',false);fc.onchange=()=>put('sx-title-follow',fc.checked);fl.append(fc,'Garder le titre quand la scène change');opt.append(dur,fl);
  body.replaceChildren(airLine,i,found,act,nav,...titles.map((t,n)=>{const r=el('div','sx-row'),x=ibtn('trash','',()=>{titles.splice(n,1);put('sx-titles',titles);draw(body)});x.setAttribute('aria-label','Supprimer « '+t+' »');r.append(ibtn('play',t,()=>show(t)),x);return r}),opt)});
/* Santé du direct */
const h=card('health','signal','Santé',()=>{});
const hTime=el('div','sx-big','Hors antenne'),hInfo=el('div'),hState=el('div');h.msg=el('div','sx-warn');h.body.append(hTime,hInfo,hState,h.msg);
/* Enregistrement */
const r=card('rec','rec','Enregistrer',()=>{}),rTime=el('div','sx-big','00:00:00'),rAct=el('div','sx-row');let stopArmed=0;
const rGo=btn('Démarrer',async b=>{const s=await req('GetRecordStatus');if(!s.outputActive)return req('StartRecord');
  if(Date.now()-stopArmed>3000){stopArmed=Date.now();b.textContent='Confirmer l\'arrêt';return}stopArmed=0;return req('StopRecord')},'red'),rPause=btn('Pause',()=>req('ToggleRecordPause'));
rAct.append(rGo,rPause);r.body.append(rTime,rAct);
const rDisk=el('div','sx-small');r.body.append(rDisk);
let last=null,lastAt=0,polling=false,diskLow='';
const go=mb=>mb>=1024?(mb/1024).toFixed(mb<10240?1:0).replace('.',',')+' Go':Math.round(mb)+' Mo';
async function poll(){const s=O.state();if(!s.on){last=null;diskLow='';return}
  let st=null;try{st=await req('GetStats')}catch{}
  try{const x=await req('GetStreamStatus'),now=performance.now();if(last&&x.outputBytes<last.outputBytes)last=null;   /* nouvelle diffusion : les compteurs repartent de zéro */
    /* débit calculé sur le temps réellement écoulé (une fenêtre en arrière-plan est ralentie par le navigateur) */
    const kbps=last&&x.outputActive?Math.max(0,(x.outputBytes-last.outputBytes)*8/(now-lastAt)):0;
    const lost=last?x.outputSkippedFrames-last.outputSkippedFrames:0,bad=x.outputActive&&(x.outputReconnecting||lost>0||x.outputCongestion>.6);
    hTime.textContent=x.outputActive?x.outputTimecode.slice(0,8):'Hors antenne';
    hInfo.textContent=(x.outputActive?Math.round(kbps)+' kbit/s · '+x.outputSkippedFrames+' images perdues sur '+x.outputTotalFrames:'')+(st?(x.outputActive?' · ':'')+'OBS : processeur '+Math.round(st.cpuUsage)+' %, '+Math.round(st.activeFps)+' images/s':'');
    if(x.outputActive)setLabel(hState,bad?'warn':'dot',x.outputReconnecting?'Reconnexion en cours':bad?'La diffusion faiblit':'Diffusion stable');else{hState.tprLabel='';hState.textContent=''}
    hState.className=bad?'sx-warn':'';h.tab.classList.toggle('red',!!bad);last=x;lastAt=now}catch{}
  try{const x=await req('GetRecordStatus');rTime.textContent=(x.outputTimecode||'00:00:00').slice(0,8);
    if(Date.now()-stopArmed>3000)rGo.textContent=x.outputActive?'Arrêter':'Démarrer';rPause.hidden=!x.outputActive;rPause.textContent=x.outputPaused?'Reprendre':'Pause';
    setLabel(r.tab,x.outputActive&&x.outputPaused?'pause':'rec',x.outputActive?rTime.textContent:'Enregistrer');r.tab.classList.toggle('recon',!!x.outputActive&&!x.outputPaused);
    /* place restante sur le disque des enregistrements, et le temps que cela représente au débit actuel */
    diskLow='';const free=st&&st.availableDiskSpace;
    if(free>0){const mbMin=x.outputActive&&x.outputDuration>10000?x.outputBytes/1048576/(x.outputDuration/60000):0,min=mbMin?free/mbMin:Infinity;
      rDisk.textContent='Place libre : '+go(free)+(mbMin?min>=120?' (environ '+Math.floor(min/60)+' h)':' (environ '+Math.floor(min)+' min)':'');
      if(x.outputActive&&(min<20||free<2048))diskLow='Disque presque plein : '+go(free)+(mbMin?', environ '+Math.floor(min)+' min d\'enregistrement':'')}
    else rDisk.textContent=''}catch{}}
setInterval(()=>{if(polling)return;polling=true;poll().catch(()=>{}).finally(()=>polling=false)},2000);
/* Éléments d'une scène */
let side='program';
card('items','eye','Éléments',async function draw(body){
  const sceneName=O.state()[side],tabs=el('div','sx-row');
  for(const[k,n]of[['preview','Aperçu'],['program','En direct']])tabs.append(btn(n,()=>{side=k;return draw(body)},side===k?'on':''));
  const items=sceneName?(await req('GetSceneItemList',{sceneName})).sceneItems||[]:[];
  body.replaceChildren(tabs,el('b','',sceneName||'—'),...items.slice().reverse().map(it=>{const row=el('div','sx-row');
    row.append(el('span','',it.sourceName),btn(it.sceneItemEnabled?'Visible':'Masqué',async()=>{await req('SetSceneItemEnabled',{sceneName,sceneItemId:it.sceneItemId,sceneItemEnabled:!it.sceneItemEnabled});await draw(body)},it.sceneItemEnabled?'on':''));return row}))});
/* Raccourcis clavier */
card('keys','keys','Raccourcis',b=>b.replaceChildren(...['1 à 9 : mettre la scène 1 à 9 en Aperçu (caméra PTZ ouverte : aller à la position 1 à 9)','Espace ou Entrée : passer en direct, avec l\'effet choisi','M : montrer ou cacher la carte Son','T : écrire un titre ou un verset','Échap : fermer les cartes (caméra PTZ ouverte : STOP)'].map(t=>el('div','',t))));
/* Au clavier (Tab), Espace et Entrée appuient sur le bouton sélectionné : ils ne lancent pas la transition à sa place */
let tabbed=false;addEventListener('pointerdown',()=>{tabbed=false},true);
addEventListener('keydown',e=>{const s=O.state();if(e.key==='Tab')tabbed=true;
  if(e.defaultPrevented||!s.on||!s.shown||e.repeat||e.ctrlKey||e.altKey||e.metaKey||e.target.closest?.('input,select,textarea,dialog'))return;   /* defaultPrevented : la caméra PTZ a déjà pris la touche */
  const n=/^(Digit|Numpad)([1-9])$/.exec(e.code),k=e.key.toLowerCase();
  if(n){if(!s.scenes[n[2]-1])return;O.setPreview(s.scenes[n[2]-1])}
  else if(e.code==='Space'||e.key==='Enter'){if(tabbed&&e.target.closest?.('button,a,summary,[role=button]'))return;$('st-trig').click()}   /* même bouton, même effet, même protection contre le double appui */
  else if(k==='m')cards.audio.open(cards.audio.box.hidden);
  else if(k==='t'){cards.titles.open(true);cards.titles.body.querySelector('input')?.focus()}
  else if(e.key==='Escape')Object.values(cards).forEach(c=>c.open(false));
  else return;
  e.preventDefault()});
addEventListener('obs',e=>{const t=e.detail.eventType,d=e.detail.eventData||{};
  if(t==='InputVolumeMeters'){meters(d);for(const i of d.inputs||[]){const f=vu[i.inputName];if(!f)continue;const p=Math.max(0,...(i.inputLevelsMul||[]).map(c=>c[1]));f.style.width=Math.max(0,Math.min(100,(20*Math.log10(p||1e-6)+60)/60*100))+'%'}return}
  if(t==='InputVolumeChanged')mix[d.inputName]?.vol(d.inputVolumeDb);
  if(t==='InputMuteStateChanged')mix[d.inputName]?.mute(d.inputMuted);
  if(/^Input(Created|Removed|NameChanged)$/.test(t))cards.audio.redraw();
  if(t==='SceneItemEnableStateChanged'&&onAir&&!d.sceneItemEnabled&&d.sceneItemId===onAir.id&&d.sceneName===onAir.sceneName){onAir=null;clearTimeout(hideT);paintAir()}   /* masqué dans OBS */
  if(t==='CurrentProgramSceneChanged')setTimeout(sceneMoved,0);
  if(/^(SceneItem(EnableStateChanged|Created|Removed)|Current(Preview|Program)SceneChanged)$/.test(t))cards.items.redraw()});
/* Veille intelligente : micro coupé, silence, image figée, avec la correction en un clic. Seulement quand on diffuse ou enregistre. */
const warn=el('div');warn.id='sx-warns';warn.setAttribute('role','status');document.body.append(warn);
css.textContent+=`#sx-warns{position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:80;display:flex;flex-direction:column;gap:6px;max-width:96vw}
#sx-warns>div{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:9px 14px;border-radius:14px;background:#5c1712;color:#fff;box-shadow:0 8px 30px rgba(0,0,0,.4)}`;
let lastSound=Date.now(),shot='',moved=false,same=0,shotScene='',watching=false;const ignored=new Set(),rows=new Map();
const meters=d=>{for(const i of d.inputs||[])if((i.inputLevelsMul||[]).some(c=>c[1]>.003))lastSound=Date.now()};
async function watchLive(){
  const s=O.state(),list=[];
  if(!s.on){lastSound=Date.now();same=0;paintWarns(list);return}
  const on=async t=>{try{return (await req(t)).outputActive}catch{return false}};
  if(!(await on('GetStreamStatus')||await on('GetRecordStatus'))){lastSound=Date.now();same=0;paintWarns(list);return}
  if(diskLow)list.push(['disk',diskLow,'Ouvrir Enregistrer',()=>cards.rec.open(true)]);
  let inputs=[];try{inputs=(await req('GetInputList')).inputs||[]}catch{}
  for(const{inputName,inputKind}of inputs){if(!/input_capture|pulse_input/.test(inputKind||''))continue;
    try{if((await req('GetInputMute',{inputName})).inputMuted)list.push(['mic:'+inputName,'Micro « '+inputName+' » coupé','Réactiver',()=>req('SetInputMute',{inputName,inputMuted:false})])}catch{}}
  const quiet=Math.round((Date.now()-lastSound)/1000);
  if(quiet>=15)list.push(['quiet','Aucun son depuis '+(quiet<60?'plus de 15 s':Math.floor(quiet/60)+' min'),'Ouvrir Son',()=>cards.audio.open(true)]);
  if(s.program!==shotScene){shotScene=s.program;shot='';moved=false;same=0}
  try{const x=(await req('GetSourceScreenshot',{sourceName:s.program,imageFormat:'jpeg',imageWidth:160,imageCompressionQuality:90})).imageData;
    if(shot){if(x===shot)same++;else{moved=true;same=0}}shot=x}catch{}
  /* « moved » : une image fixe voulue (titre, annonce) n'a jamais bougé, elle ne déclenche rien */
  if(moved&&same>=4){list.push(['still:'+s.program,'Image figée sur « '+s.program+' »','Relancer la source',()=>restartScene(s.program)]);
    if(s.preview&&s.preview!==s.program)list.push(['spare:'+s.program,'Secours : « '+s.preview+' »','Mettre à l\'antenne',()=>req('TriggerStudioModeTransition')])}
  paintWarns(list)}
async function restartScene(sceneName,depth=0){
  for(const it of(await req('GetSceneItemList',{sceneName})).sceneItems||[]){const inputName=it.sourceName;if(!it.sceneItemEnabled)continue;
    if(it.inputKind==='ffmpeg_source'||it.inputKind==='vlc_source')await req('TriggerMediaInputAction',{inputName,mediaAction:'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART'});
    else if(it.inputKind==='browser_source')await req('PressInputPropertiesButton',{inputName,propertyName:'refreshnocache'});
    else if(it.sourceType==='OBS_SOURCE_TYPE_SCENE'&&depth<2)await restartScene(inputName,depth+1)}
  same=0}
/* Une alerte garde sa ligne tant qu'elle dure (le bouton ne disparaît pas sous le doigt). « Ignorer » la fait taire jusqu'à ce que le problème cesse puis revienne. */
function paintWarns(list){
  const now=new Set(list.map(x=>x[0]));for(const k of ignored)if(!now.has(k))ignored.delete(k);
  for(const[k,r]of rows)if(!now.has(k)||ignored.has(k)){r.box.remove();rows.delete(k)}
  for(const[k,t,label,fix]of list){if(ignored.has(k))continue;let r=rows.get(k);
    if(!r){const box=el('div'),txt=el('span');r={box,txt};r.go=btn(label,()=>r.fix(),'on');box.append(txt,r.go,btn('Ignorer',()=>{ignored.add(k);box.remove();rows.delete(k)}));rows.set(k,r);warn.append(box)}
    r.fix=fix;r.go.textContent=label;setLabel(r.txt,'warn',t)}}
setInterval(()=>{if(watching)return;watching=true;watchLive().catch(()=>{}).finally(()=>watching=false)},3000);
/* La barre n'existe que dans l'onglet Studio connecté ; les cartes ouvertes reviennent */
const tidy=ibtn('tidy','Ranger',()=>Object.values(cards).forEach(c=>c.reset()));tidy.title='Remettre les cartes à leur place d\'origine';bar.append(tidy);
let vis=false;
setInterval(()=>{const s=O.state(),v=s.on&&s.shown;if(v===vis)return;vis=v;bar.hidden=!v;
  for(const[id,c]of Object.entries(cards)){if(v){if(get('sx-open-'+id,false))c.open(true)}else c.hide()}},500);
})();
