/* Onglet « Studio » de TPR Live — Mode Studio OBS via obs-websocket v5 (OBS ≥ 28)
   Le navigateur ouvre un WebSocket directement vers OBS sur localhost (pas de proxy serveur) :
   cela fonctionne dans l'application Windows et dans un navigateur sur le même PC que OBS. */
(()=>{
const $=id=>document.getElementById(id);
const DOCK=document.documentElement.classList.contains('dock');   /* fenêtre PTZ flottante : jamais de connexion à OBS */
/* Icône (dessin blanc ou de la couleur du texte, <symbol id="i-…"> de control.html) + texte. Rien n'est refait si rien ne change. */
function label(e,icon,text,after){
  const key=icon+'|'+text+'|'+!!after;if(e.tprLabel===key)return;e.tprLabel=key;
  const ns='http://www.w3.org/2000/svg',s=document.createElementNS(ns,'svg'),u=document.createElementNS(ns,'use');
  s.setAttribute('class','ic'+(after?' after':'')+(text?'':' solo'));s.setAttribute('aria-hidden','true');u.setAttribute('href','#i-'+icon);s.append(u);
  e.replaceChildren(...(after?[text,s]:[s,text]))}
const SUB=1|4|8|16|64|128|65536;   /* abonnements obs-websocket : General (1) + Scenes (4) + Transitions (16) + Outputs (64) */
const RETRY_MS=4000;

/* ── Config (port + mot de passe, mémorisés ; « auto » = rester connecté à OBS) ── */
let cfg={port:4455,pass:''};
const store={get:k=>{try{return localStorage.getItem(k)}catch{return null}},set:(k,v)=>{try{localStorage.setItem(k,v)}catch{}}};
try{const s=store.get('tpr-obs-cfg');if(s)Object.assign(cfg,JSON.parse(s))}catch{}
/* Application Windows : le mot de passe est chiffré par le PC (/api/obs-pass), plus dans la mémoire du navigateur. Ailleurs (pas de chiffrement) : comme avant. */
let safePass=false;
const keepPass=p=>fetch('/api/obs-pass',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pass:p})}).then(r=>r.json()).then(j=>!!j.ok).catch(()=>false);
const storeCfg=()=>store.set('tpr-obs-cfg',JSON.stringify(safePass?{port:cfg.port}:cfg));
function saveCfg(){const p=$('st-pass').value,ch=p!==cfg.pass;cfg.port=+$('st-port').value||4455;cfg.pass=p;storeCfg();if(safePass&&ch)keepPass(p).then(ok=>{if(!ok)setErr('Le mot de passe d\'OBS n\'a pas pu être enregistré : il sera redemandé.')})}
const passReady=DOCK?Promise.resolve():fetch('/api/obs-pass').then(r=>r.json()).then(async j=>{
  if(!j.available)return;
  if(cfg.pass){if(!await keepPass(cfg.pass))return}   /* ancien mot de passe en clair : chiffré une fois, puis effacé du navigateur */
  else{cfg.pass=j.pass||'';if(!$('st-pass').value)$('st-pass').value=cfg.pass}
  safePass=true;storeCfg()}).catch(()=>{});
$('st-port').value=cfg.port;$('st-pass').value=cfg.pass;

/* ── État ── */
const thumbs=new Map();   /* scène → dernière miniature (image JPEG en data:) */
let ws=null,state='off',want=false,retry=null,opened=false,scenes=[],preview='',program='',streaming=false,imgPoll=null;
const stMain=$('st-main'),stConn=$('st-conn'),stStatus=$('st-status');
const prevImg=$('st-prev-img'),progImg=$('st-prog-img');
const prevName=$('st-prev-name'),progName=$('st-prog-name');
const tiles=$('st-scenes'),prevBox=$('st-prev-box'),progBox=$('st-prog-box'),cfgCard=$('st-cfg'),cfgBtn=$('st-cfgbtn'),dot=$('st-dot');
let cfgOpen=false;
const vidEl=$('st-prog-vid'),pmode=$('st-pmode'),vcamBtn=$('st-vcam');
let vcamWant=store.get('tpr-obs-vcam')!=='0',vcamOn=false,vcamOurs=false,vstream=null,vidOn=false,vbusy=false;   /* vcamOurs : c'est TPR Live qui a démarré la caméra virtuelle (on ne coupe jamais celle qu'un opérateur a lancée) */
const stErr=$('st-err'),stStream=$('st-stream'),stOnair=$('st-onair');
const shown=()=>!$('studio').hidden;

function setStatus(txt,cls){stStatus.textContent=txt;stStatus.className='st-status '+(cls||'');dot.className='st-dot '+(cls||'')}
function setErr(txt){stErr.hidden=!txt;stErr.textContent=txt||''}
function paintConn(){
  stConn.disabled=false;stConn.textContent=state==='on'?'Déconnecter':(want?'Annuler':'Se connecter');
  stStream.hidden=state!=='on';cfgBtn.hidden=state!=='on';cfgCard.hidden=state==='on'&&!cfgOpen;
  vcamBtn.hidden=state!=='on';label(vcamBtn,'video','Vidéo fluide : '+(vcamWant?'activée':'désactivée'));   /* connecté : les réglages se replient pour laisser la place aux aperçus */
}
cfgBtn.onclick=()=>{cfgOpen=!cfgOpen;paintConn()};

/* ── Authentification obs-websocket v5 (SHA-256) ── */
async function obsAuth(challenge,salt,pass){
  const enc=new TextEncoder(),b64=buf=>btoa(String.fromCharCode(...new Uint8Array(buf)));
  const sec=await crypto.subtle.digest('SHA-256',enc.encode(pass+salt));
  const res=await crypto.subtle.digest('SHA-256',enc.encode(b64(sec)+challenge));
  return b64(res);
}

/* ── WebSocket + requêtes ── */
let reqId=0;const pending=new Map();
function wsSend(op,d){if(ws&&ws.readyState===1)ws.send(JSON.stringify({op,d}))}
function req(type,data={}){return new Promise((ok,fail)=>{
  if(!ws||ws.readyState!==1){fail(new Error('OBS n\'est pas connecté.'));return}   /* réponse tout de suite, pas après 6 s */
  const id=String(++reqId);pending.set(id,{ok,fail,type});
  wsSend(6,{requestType:type,requestId:id,requestData:data});
  setTimeout(()=>{if(pending.has(id)){pending.delete(id);fail(new Error('Pas de réponse d\'OBS ('+type+')'))}},6000);
})}

/* ── Connexion ── */
function connect(){
  clearTimeout(retry);retry=null;
  if(state==='connecting'||state==='on')return;
  saveCfg();state='connecting';opened=false;setErr('');paintConn();
  setStatus('Connexion à OBS…','wait');
  const sock=ws=new WebSocket('ws://localhost:'+cfg.port);
  sock.onopen=()=>{opened=true};
  sock.onmessage=async e=>{
    if(ws!==sock)return;
    let m;try{m=JSON.parse(e.data)}catch{return}
    const{op,d}=m;
    if(op===0){/* Hello : s'identifier */
      const id={rpcVersion:1,eventSubscriptions:SUB};
      if(d.authentication&&cfg.pass)id.authentication=await obsAuth(d.authentication.challenge,d.authentication.salt,cfg.pass).catch(()=>'');
      wsSend(1,id);
    }
    else if(op===2){/* Identified : connecté */
      state='on';want=true;cfgOpen=false;store.set('tpr-obs-auto','1');paintConn();
      setStatus('Connecté à OBS','ok');stMain.hidden=false;setErr('');
      setMode('images en continu');await enableStudio();await refresh();startPoll();vcamSync();
    }
    else if(op===7){/* RequestResponse */
      const cb=pending.get(d.requestId);if(!cb)return;pending.delete(d.requestId);
      if(d.requestStatus.result)cb.ok(d.responseData||{});
      else cb.fail(new Error(d.requestStatus.comment||('Erreur OBS : '+cb.type)));
    }
    else if(op===5){/* Event */
      const t=d.eventType,ed=d.eventData||{};
      dispatchEvent(new CustomEvent('obs',{detail:d}));
      if(t==='CurrentPreviewSceneChanged'){preview=ed.sceneName||'';paintScenes()}
      if(t==='CurrentProgramSceneChanged'){program=ed.sceneName||'';paintScenes()}
      if(t==='SceneListChanged'){scenes=(ed.scenes||[]).map(s=>s.sceneName).reverse();paintScenes()}
      if(t==='StreamStateChanged'){streaming=!!ed.outputActive;paintStream()}
      if(t==='CurrentSceneTransitionChanged'){trCur=ed.transitionName||'';readTrans()}   /* changée dans OBS : le panneau suit */
      if(t==='CurrentSceneTransitionDurationChanged'){if(ed.transitionDuration!=null)trDur=ed.transitionDuration;paintTrig()}
      if(t==='SceneTransitionEnded')resetTbar();
      if(t==='VirtualcamStateChanged'){vcamOn=!!ed.outputActive;if(!vcamOn){vcamOurs=false;releaseVideo();setMode('images en continu')}else if(vcamWant&&shown())attachVideo()}
    }
  };
  sock.onclose=ev=>{
    if(ws!==sock)return;
    const wasOpen=opened;ws=null;state='off';opened=false;stopPoll();stMain.hidden=true;ptzMap.clear();undockPtz();releaseVideo();vcamOn=false;vcamOurs=false;setMode('');
    pending.forEach(c=>c.fail(new Error('Connexion fermée')));pending.clear();
    if(!want){setStatus('Déconnecté de OBS');paintConn();return}   /* l'opérateur a demandé la déconnexion */
    if(ev.code===4009){/* OBS refuse : mot de passe */
      want=false;store.set('tpr-obs-auto','0');paintConn();
      setStatus('OBS a refusé la connexion : mot de passe manquant ou incorrect (OBS → Outils → Paramètres du serveur WebSocket).','bad2');return}
    setStatus(wasOpen?'Connexion à OBS perdue — nouvelle tentative…':'Impossible de joindre OBS (port '+cfg.port+') — OBS est-il ouvert, et le serveur WebSocket activé ? Nouvelle tentative…','bad2');
    paintConn();retry=setTimeout(connect,RETRY_MS);
  };
}
function stop(){/* l'opérateur se déconnecte (ou annule les tentatives) : on ne se reconnecte plus tout seul */
  want=false;store.set('tpr-obs-auto','0');clearTimeout(retry);retry=null;
  if(vcamOurs&&ws&&state==='on'){wsSend(6,{requestType:'StopVirtualCam',requestId:'bye',requestData:{}});vcamOurs=false}
  releaseVideo();ptzMap.clear();undockPtz();
  if(ws){ws.close()}else{state='off';setStatus('Déconnecté de OBS')}
  paintConn();
}
stConn.onclick=()=>{if(state==='on'||want)stop();else{want=true;connect()}};

/* ── Mode Studio OBS ── */
async function enableStudio(){
  try{const j=await req('GetStudioModeEnabled');if(!j.studioModeEnabled)await req('SetStudioModeEnabled',{studioModeEnabled:true})}
  catch{/* OBS sans Mode Studio : on continue */}
}

/* ── Chargement des données ── */
async function refresh(){
  try{
    const j=await req('GetSceneList');
    scenes=(j.scenes||[]).map(s=>s.sceneName).reverse();
    preview=j.currentPreviewSceneName||'';program=j.currentProgramSceneName||'';
  }catch(e){setErr(e.message)}
  try{const j=await req('GetStreamStatus');streaming=!!j.outputActive}catch{}
  await loadTrans();
  paintScenes();paintStream();
}

/* ── Rendu ── */
function paintScenes(){
  prevName.textContent=preview||'—';progName.textContent=program||'—';
  tiles.textContent='';
  for(const name of scenes){
    const t=document.createElement('div');t.className='st-tile'+(name===preview?' prev':'')+(name===program?' prog':'');
    const b=document.createElement('button');b.type='button';b.className='st-tn';b.onclick=()=>setPreview(name);
    const th=document.createElement('span');th.className='st-thw';
    const im=document.createElement('img');im.className='st-th';im.alt='';im.dataset.n=name;if(thumbs.has(name))im.src=thumbs.get(name);th.append(im);
    const n=document.createElement('span');n.className='n';n.textContent=name;
    const tg=document.createElement('span');tg.className='st-tags';
    if(name===preview){const g=document.createElement('span');g.className='st-tag prev';g.textContent='APERÇU';tg.append(g)}
    if(name===program){const g=document.createElement('span');g.className='st-tag prog';g.textContent='EN DIRECT';tg.append(g)}
    const tx=document.createElement('span');tx.className='st-tx';tx.append(n,tg);
    b.append(th,tx);
    const g=document.createElement('button');g.type='button';g.className='st-tg';label(g,'play','Direct');g.title='Envoyer cette scène en direct tout de suite, sans effet';g.onclick=()=>setProgram(name);
    const gr=document.createElement('span');gr.className='st-grip';gr.title='Glisser : taille des scènes (double-clic : taille d\'origine)';
    t.append(b,g,gr);tiles.append(t);
  }
  paintTake();
  mirror();
  syncPtz();
}
/* Arrêter la diffusion demande deux appuis (le second entre 0,4 et 4 s après) : un clic malheureux, ou un double clic, coupait le direct de tous les spectateurs */
let stopArm=0;const stopArmed=()=>Date.now()-stopArm<4000;
function paintStream(){
  stOnair.hidden=!streaming;
  if(!streaming)stopArm=0;
  label(stStream,streaming?'stop':'play',!streaming?'Commencer le streaming':stopArmed()?'Confirmer l\'arrêt':'Arrêter le streaming');
  stStream.className='btn'+(streaming?' streaming':'');
}

/* ── Actions ── */
async function setPreview(name){camOff=false;camStick=null;try{await req('SetCurrentPreviewScene',{sceneName:name});preview=name;paintScenes()}catch(e){setErr(e.message)}}
async function setProgram(name){try{await req('SetCurrentProgramScene',{sceneName:name});program=name;paintScenes()}catch(e){setErr(e.message)}}

/* ── Panneau de transitions (comme dans le Mode Studio d'OBS) ──
   « Transition » : fait passer l'Aperçu en Programme avec la transition choisie (⋮ = changer de transition et sa durée).
   Transitions rapides : un appui = cette transition, tout de suite (la transition choisie dans OBS est ensuite remise).
   Barre de transition : on la glisse à la main (SetTBarPosition) ; relâchée tout au bout, la scène passe en direct. */
const mk=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e};
let trs=[],trCur='',trDur=300,restore=null,tbDown=false,tbBusy=false,tbWant=null;
const QDEF=[{n:'Coupure',k:'cut_transition',d:0},{n:'Fondu',k:'fade_transition',d:300},{n:'Fondu au noir',k:'fade_to_color_transition',d:300}];
function loadQuick(){
  try{const a=JSON.parse(store.get('tpr-obs-quick')||'null');
    if(Array.isArray(a))return a.filter(q=>q&&typeof q.n==='string'&&typeof q.k==='string').slice(0,12).map(q=>({n:q.n.slice(0,60),k:q.k.slice(0,60),d:Math.max(0,Math.min(20000,+q.d||0))}))}catch{}
  return QDEF.map(q=>({...q}));
}
let quick=loadQuick();
const saveQuick=()=>store.set('tpr-obs-quick',JSON.stringify(quick));
const findTr=q=>trs.find(t=>t.name===q.n)||trs.find(t=>t.kind===q.k)||null;   /* par son nom dans OBS, sinon par son type (OBS en français ou en anglais) */
const isFixed=(q,tr)=>tr?tr.fixed:q.k==='cut_transition';
const tbar=$('st-tbar'),pop=$('st-pop');
const noPreview=()=>!preview||preview===program;

async function loadTrans(){
  try{
    const j=await req('GetSceneTransitionList');
    trs=(j.transitions||[]).map(t=>({name:t.transitionName,kind:t.transitionKind||'',fixed:!!t.transitionFixed}));
    trCur=j.currentSceneTransitionName||'';
  }catch{trs=[]}
  await readTrans();
  paintQuick();
}
async function readTrans(){
  try{const c=await req('GetCurrentSceneTransition');trCur=c.transitionName||trCur;if(c.transitionDuration!=null)trDur=c.transitionDuration}catch{}
  paintTrig();
}
function paintTrig(){paintTake()}
function resetTbar(){if(!tbDown)tbar.value=0}

/* Menus (⋮, +, ▾) : un seul ouvert à la fois ; se ferment au clic ailleurs et avec Échap */
let popFor=null;
function closePop(){pop.hidden=true;pop.textContent='';if(popFor)popFor.setAttribute('aria-expanded','false');popFor=null}
function openPop(anchor,build){
  if(popFor===anchor){closePop();return}
  closePop();popFor=anchor;anchor.setAttribute('aria-expanded','true');build(pop);pop.hidden=false;
  const h=$('st-trans').getBoundingClientRect(),a=anchor.getBoundingClientRect();pop.style.top=(a.bottom-h.top+6)+'px';
}
document.addEventListener('click',e=>{if(popFor&&!pop.contains(e.target)&&!popFor.contains(e.target))closePop()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&popFor)closePop()});
function durField(label,val,onSet){
  const l=mk('label','st-plab',label),n=mk('input');n.type='number';n.min=50;n.max=20000;n.step=50;n.value=val;
  n.onchange=()=>onSet(Math.max(50,Math.min(20000,Math.round(+n.value||300))));l.append(n);return l;
}

/* Effet choisi : celui que le gros bouton « Passer en direct » utilise (retenu entre deux lancements ; « Fondu » au départ, jamais une coupure sèche) */
let fx=store.get('tpr-obs-fx')||'Fondu',lastTake=0;
const selQ=()=>quick.find(q=>q.n===fx)||quick.find(q=>q.k==='fade_transition')||quick[0]||null;
function paintTake(){
  const b=$('st-trig'),sub=$('st-tk2'),q=selQ();
  if(noPreview()){b.disabled=true;sub.textContent=preview&&preview===program?'Choisissez une autre scène':'Choisissez une scène';b.title='Touchez d\'abord une scène dans la liste : elle passe en Aperçu';return}
  b.disabled=false;
  const fixed=q?isFixed(q,findTr(q)):false;
  sub.textContent=preview+' · '+(q?q.n+(fixed||!q.d?'':' '+q.d+' ms'):'effet d\'OBS');
  b.title='Faire passer « '+preview+' » en direct';
}
$('st-tmenu').onclick=e=>{e.stopPropagation();openPop($('st-tmenu'),p=>{
  const q=selQ();
  if(!q){p.append(mk('div','st-ph','Aucun effet choisi : touchez + pour en ajouter un.'));return}
  p.append(mk('div','st-ph','Effet choisi : '+q.n));
  if(!isFixed(q,findTr(q)))p.append(durField('Durée (ms)',q.d||300,d=>{q.d=d;saveQuick();closePop();paintQuick()}));
  const rm=mk('button','st-pitem','Retirer cet effet de la liste');rm.type='button';
  rm.onclick=()=>{quick.splice(quick.indexOf(q),1);saveQuick();closePop();paintQuick()};p.append(rm);
})};

function paintQuick(){
  const box=$('st-quick');box.textContent='';const sel=selQ();
  quick.forEach(q=>{
    const fixed=isFixed(q,findTr(q)),b=mk('button','st-fx');b.type='button';
    b.setAttribute('role','radio');b.setAttribute('aria-checked',String(q===sel));b.title='Utiliser « '+q.n+' » pour passer en direct';
    b.append(mk('span','n',q.n),mk('small',null,fixed||!q.d?'instantané':q.d+' ms'));
    b.onclick=()=>{fx=q.n;store.set('tpr-obs-fx',fx);paintQuick()};
    box.append(b);
  });
  if(!quick.length)box.append(mk('div','st-ph','Aucun effet dans la liste : touchez + pour en ajouter.'));
  paintTake();
}
$('st-qadd').onclick=e=>{e.stopPropagation();openPop($('st-qadd'),p=>{
  p.append(mk('div','st-ph','Ajouter un effet d\'OBS à la liste'));
  if(!trs.length){p.append(mk('div','st-ph','Aucune transition lue dans OBS.'))}
  for(const t of trs){const b=mk('button','st-pitem',t.name);b.type='button';
    b.onclick=()=>{if(quick.length<12){quick.push({n:t.name,k:t.kind,d:t.fixed?0:300});fx=t.name;store.set('tpr-obs-fx',fx);saveQuick()}closePop();paintQuick()};p.append(b)}
  const rs=mk('button','st-pitem','Rétablir Coupure, Fondu et Fondu au noir');rs.type='button';
  rs.onclick=()=>{quick=QDEF.map(q=>({...q}));saveQuick();fx='Fondu';store.set('tpr-obs-fx',fx);closePop();paintQuick()};p.append(rs);
})};

/* « Passer en direct » : l'Aperçu passe en Programme avec l'effet choisi dans la liste (sinon, celui d'OBS) */
$('st-trig').onclick=async()=>{
  setErr('');if(noPreview()){setErr('Mettez d\'abord une autre scène en Aperçu (touchez une scène plus bas).');return}
  if(Date.now()-lastTake<700)return;lastTake=Date.now();   /* un double clic ne relance pas le passage */
  const q=selQ();if(q){runQuick(q);return}
  try{await req('TriggerStudioModeTransition');setTimeout(()=>refresh(),Math.max(350,trDur+300))}catch(e){setErr(e.message)}
};
/* Transition rapide : on choisit la transition (et sa durée), on la lance, puis on remet celles qu'OBS avait */
async function runQuick(q){
  setErr('');if(noPreview()){setErr('Mettez d\'abord une autre scène en Aperçu (touchez une scène plus bas).');return}
  const tr=findTr(q);
  if(!tr){setErr('« '+q.n+' » n\'existe pas dans OBS. Dans OBS : « Transitions de scène » → + → choisissez son type (par exemple « Fondu via couleur », en noir), puis donnez-lui ce nom.');return}
  try{
    if(!restore)restore={name:trCur,durs:{}};
    if(tr.name!==trCur){await req('SetCurrentSceneTransition',{transitionName:tr.name});trCur=tr.name}
    const c=await req('GetCurrentSceneTransition'),d0=c.transitionDuration;
    if(!tr.fixed&&q.d&&d0!==q.d){if(!(tr.name in restore.durs)&&d0!=null)restore.durs[tr.name]=d0;await req('SetCurrentSceneTransitionDuration',{transitionDuration:q.d});trDur=q.d}
    else if(d0!=null)trDur=d0;
    await req('TriggerStudioModeTransition');
    clearTimeout(restore.t);restore.t=setTimeout(giveBack,(tr.fixed?0:q.d)+600);
    setTimeout(()=>refresh(),(tr.fixed?0:q.d)+350);
  }catch(e){setErr(e.message)}
}
async function giveBack(){
  const r=restore;restore=null;if(!r||state!=='on')return;
  try{
    for(const nm of Object.keys(r.durs)){await req('SetCurrentSceneTransition',{transitionName:nm});trCur=nm;await req('SetCurrentSceneTransitionDuration',{transitionDuration:r.durs[nm]})}
    if(r.name&&r.name!==trCur)await req('SetCurrentSceneTransition',{transitionName:r.name});
  }catch{}
  await readTrans();
}

/* Barre de transition : positions envoyées une à une (jamais d'embouteillage), relâchée au bout = la scène passe en direct */
async function tbSend(position,release){
  tbWant={position,release};if(tbBusy)return;tbBusy=true;
  try{while(tbWant){const w=tbWant;tbWant=null;try{await req('SetTBarPosition',w)}catch(e){setErr(e.message);break}}}finally{tbBusy=false}
}
tbar.addEventListener('pointerdown',()=>{tbDown=true;setErr('');if(noPreview())setErr('Mettez d\'abord une autre scène en Aperçu (touchez une scène plus bas).')});
window.addEventListener('pointerup',()=>{tbDown=false});
tbar.addEventListener('input',()=>{if(state==='on'&&!noPreview())tbSend(+tbar.value/1000,false)});
tbar.addEventListener('change',()=>{
  if(state!=='on')return;tbDown=false;
  if(noPreview()){tbar.value=0;return}
  const v=+tbar.value/1000;
  if(v>=.985){tbar.value=1000;tbSend(1,true);setTimeout(()=>{resetTbar();refresh()},600)}   /* au bout : la scène passe en direct, la barre revient au début */
  else if(v<=.015){tbar.value=0;tbSend(0,true)}                                /* revenu au début : rien ne change */
  else tbSend(v,true);                                                           /* au milieu : la barre reste où on l'a laissée, comme dans OBS */
});

stStream.onclick=async()=>{
  setErr('');
  if(streaming){const since=Date.now()-stopArm;if(since<400)return;
    if(since>=4000){stopArm=Date.now();paintStream();setTimeout(paintStream,4050);return}}
  stopArm=0;stStream.disabled=true;
  try{await req(streaming?'StopStream':'StartStream')}catch(e){setErr(e.message)}
  stStream.disabled=false;
};

/* ── Aperçu en direct : images demandées à OBS en continu, seulement quand l'onglet Studio est affiché ──
   Programme ≈ 9 images/s, Aperçu ≈ 4 images/s. La pause entre deux images grandit si OBS répond lentement
   (2 × le temps de réponse) : l'aperçu ne ralentit jamais le direct. Taille adaptée à l'écran (jusqu'à 960 px). */
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const running={prog:false,prev:false,th:false},MIN={prog:40,prev:50};
function shotW(box,max){return Math.min(max,Math.max(480,Math.ceil((box.clientWidth||480)*(window.devicePixelRatio||1)/160)*160))}
async function frame(name,img,w){
  const j=await req('GetSourceScreenshot',{sourceName:name,imageFormat:'jpeg',imageWidth:w,imageCompressionQuality:60});
  if(!j.imageData||j.imageData===img.dataset.last)return;
  const im=new Image();im.src=j.imageData;await im.decode().catch(()=>{});   /* on décode avant d'afficher : pas de clignotement */
  img.dataset.last=j.imageData;img.src=j.imageData;
}
async function loop(kind){
  if(running[kind])return;running[kind]=true;
  const img=kind==='prog'?progImg:prevImg,box=kind==='prog'?progBox:prevBox,max=960;
  try{
    while(state==='on'&&shown()&&!document.hidden){
      const name=kind==='prog'?program:preview;
      if(kind==='prog'&&(vidOn||(progBox.querySelector('iframe')&&preview!==program))){await sleep(400);continue}   /* la vidéo fluide remplace les images du Programme */
      if(!name||(kind==='prev'&&(name===program||prevBox.querySelector('iframe')||projShown()))){await sleep(250);continue}   /* même scène des deux côtés : une seule image demandée */
      const t0=performance.now();let ok=true;
      try{await frame(name,img,shotW(box,max))}catch{ok=false}
      if(kind==='prog'&&preview===program&&img.src)prevImg.src=img.src;
      await sleep(ok?Math.max(MIN[kind],(performance.now()-t0)*2):600);   /* au plus vite, sans jamais saturer OBS */
    }
  }finally{running[kind]=false}
}
/* Miniatures des scènes : une scène à la fois, toutes les 1,5 s au plus, très petites (240 px) ; la pause grandit si OBS répond lentement */
function paintThumb(name){for(const im of tiles.querySelectorAll('.st-th'))if(im.dataset.n===name)im.src=thumbs.get(name)}
async function thumbLoop(){
  if(running.th)return;running.th=true;let i=0;
  try{
    while(state==='on'&&shown()&&!document.hidden){
      if(!scenes.length){await sleep(1000);continue}
      const name=scenes[i++%scenes.length],t0=performance.now();let ok=true;
      if(vidOn&&name===program){await sleep(30);if(scenes.length>1)continue;await sleep(500);continue}   /* cette tuile montre déjà la vraie vidéo */
      try{const j=await req('GetSourceScreenshot',{sourceName:name,imageFormat:'jpeg',imageWidth:240,imageCompressionQuality:45});
        if(j.imageData){thumbs.set(name,j.imageData);paintThumb(name)}}catch{ok=false}
      await sleep(ok?Math.max(150,(performance.now()-t0)*3):4000);
    }
  }finally{running.th=false}
}
function shots(){loop('prog');loop('prev');thumbLoop()}
function startPoll(){stopPoll();imgPoll=setInterval(shots,700);shots()}   /* le minuteur relance les boucles quand on revient sur l'onglet */
function stopPoll(){clearInterval(imgPoll);imgPoll=null}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state==='on'){refresh();shots()}});
/* en entrant dans l'onglet Studio : on relit l'état d'OBS tout de suite */
document.querySelector('.tabs').addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(b)setTimeout(()=>{if(shown()){ptzMap.clear();entering=true}syncPtz().finally(()=>{entering=false;directSync()});if(state!=='on')return;if(shown()){refresh();shots()}vcamSync()},0);
});

/* ── Vidéo fluide : le Programme en vraie vidéo grâce à la « caméra virtuelle » d'OBS ──
   TPR Live démarre la caméra virtuelle (obs-websocket), puis lit UNIQUEMENT le périphérique nommé « OBS Virtual Camera ».
   Il n'ouvre jamais une autre caméra (une carte de capture comme celle du Sony pourrait alors être retirée à OBS).
   Si le périphérique est introuvable (navigateur, caméra virtuelle indisponible), les images en continu restent actives. */
const VCAM_RE=/obs.*(virtual|virtuelle)|virtual.*obs/i;
function setMode(txt,cls){pmode.textContent=txt;pmode.className='st-pmode '+(cls||'')}
async function findVcam(){
  try{const ds=await navigator.mediaDevices.enumerateDevices();return ds.find(d=>d.kind==='videoinput'&&VCAM_RE.test(d.label||''))||null}catch{return null}
}
/* La vraie vidéo du Programme est réutilisée partout où la même scène est montrée (sa tuile, et l'Aperçu si c'est la même) : aucune charge de plus pour OBS */
function mirror(){
  const want=new Set();
  if(vidOn){if(preview===program)want.add(prevBox);for(const im of tiles.querySelectorAll('.st-th'))if(im.dataset.n===program)want.add(im.parentNode)}
  for(const v of $('studio').querySelectorAll('.st-live'))if(!want.has(v.parentNode)){v.parentNode.classList.remove('vid');v.srcObject=null;v.remove()}
  for(const box of want){
    let v=box.querySelector('.st-live');
    if(!v){v=document.createElement('video');v.className='st-live';v.muted=true;v.autoplay=true;v.playsInline=true;box.insertBefore(v,box.querySelector('.st-sname'));if(box===prevBox)box.classList.add('vid')}
    if(v.srcObject!==vstream){v.srcObject=vstream;v.play().catch(()=>{})}
  }
}
/* Image directe de la caméra PTZ (WebRTC des dômes) dans l'Aperçu du mode caméra, ou dans le Programme quand la caméra est à l'antenne : fluide pour cadrer, mais sans les habillages ajoutés dans OBS */
let directWant=store.get('tpr-studio-direct')!=='0',directBusy=false,directAgain=false;
/* Quitter l'onglet Studio puis y revenir ne rouvre pas la caméra : son image reste ouverte (cachée) 2 min, puis est libérée */
const DIRECT_KEEP=120000;let leftAt=0,entering=false;
const directHeld=()=>{if(state!=='on')return false;if(shown()){leftAt=0;return entering}leftAt=leftAt||Date.now();return Date.now()-leftAt<DIRECT_KEEP};
const directBtn=$('st-direct');
const directNeeded=()=>state==='on'&&shown()&&!!camSeen&&stMain.classList.contains('camview')&&!(vidOn&&(stMain.classList.contains('live')||preview===program));   /* la vidéo fluide d'OBS montre déjà la caméra */
async function directSync(){
  if(directHeld())return;
  if(directBusy){directAgain=true;return}directBusy=true;
  try{
    let id='';
    if(directNeeded()){
      const cam=camSeen.id,open=$('studio').querySelector('iframe[data-cam="'+cam+'"]');
      /* image déjà affichée : un raté passager (réponse lente, flux qui reprend) ne la retire pas, la page dôme se reconnecte elle-même */
      try{const n=await(await fetch('/api/native')).json(),d=(n.domes||[]).find(x=>x.id===cam);
        if(n.dome&&(open||(n.web&&d&&d.live&&!d.error&&!/^(H265|HEVC)/i.test(d.enc||''))))id=cam}catch{if(open)id=cam}
      if(directHeld())return;   /* onglet quitté pendant la question : on ne touche à rien */
      if(!directNeeded()||camSeen.id!==cam)id='';
    }
    directBtn.hidden=!id;directBtn.textContent=directWant?'Voir l\'image d\'OBS':'Voir la caméra en direct';
    const onAir=stMain.classList.contains('live'),box=onAir?progBox:prevBox;
    let f=$('studio').querySelector('.st-screen iframe');
    if(f&&(!directWant||f.dataset.cam!==id)){f.remove();f=null}
    if(f&&f.parentNode!==box){   /* la caméra passe de l'Aperçu au Programme (ou l'inverse) : l'image la suit, sans recharger si le navigateur le permet */
      const ref=box.querySelector('.st-sname');
      if(box.moveBefore)box.moveBefore(f,ref);else{f.remove();f=null}
    }
    if(!f&&id&&directWant){f=document.createElement('iframe');f.dataset.cam=id;f.title='Image directe de la caméra';f.src='/dome.html?cam='+encodeURIComponent(id)+'&mon=1';box.insertBefore(f,box.querySelector('.st-sname'))}
  }finally{directBusy=false;if(directAgain){directAgain=false;directSync()}}
}
directBtn.onclick=()=>{directWant=!directWant;store.set('tpr-studio-direct',directWant?'1':'0');directSync()};
setInterval(directSync,2000);
function releaseVideo(){
  if(vstream){for(const t of vstream.getTracks())t.stop();vstream=null}
  try{vidEl.srcObject=null}catch{}
  vidOn=false;progBox.classList.remove('vid');mirror();
}
async function attachVideo(){
  if(vidOn||vbusy)return;vbusy=true;
  const ok=()=>state==='on'&&vcamWant&&vcamOn&&shown();
  try{
    for(let i=0;i<6&&ok();i++){
      const dev=await findVcam();
      if(!dev){setMode('images en continu · caméra virtuelle d\'OBS introuvable');break}
      try{
        const stm=await navigator.mediaDevices.getUserMedia({audio:false,video:{deviceId:{exact:dev.deviceId},frameRate:{ideal:30}}});
        if(!ok()){for(const t of stm.getTracks())t.stop();break}
        vstream=stm;vidEl.srcObject=stm;await vidEl.play().catch(()=>{});
        vidOn=true;progBox.classList.add('vid');mirror();setMode('vidéo fluide','ok');
        const tr=stm.getVideoTracks()[0];if(tr)tr.onended=()=>{if(vstream===stm){releaseVideo();setMode('images en continu')}};
        break;
      }catch{await sleep(700)}   /* la caméra virtuelle met un instant à fournir des images */
    }
  }finally{vbusy=false}
}
async function vcamSync(){
  if(state!=='on')return;
  if(!vcamWant||!shown()){releaseVideo();setMode(vcamWant?'':'images en continu');if(!vcamWant&&vcamOn&&vcamOurs){try{await req('StopVirtualCam')}catch{}vcamOn=false;vcamOurs=false}return}
  try{
    const j=await req('GetVirtualCamStatus');vcamOn=!!j.outputActive;
    if(!vcamOn){await req('StartVirtualCam');vcamOn=true;vcamOurs=true}
  }catch{vcamOn=false;setMode('images en continu · caméra virtuelle d\'OBS indisponible');return}
  attachVideo();
}
vcamBtn.onclick=()=>{vcamWant=!vcamWant;store.set('tpr-obs-vcam',vcamWant?'1':'0');paintConn();vcamSync()};

/* ── Aperçu fluide : l'Aperçu en vraie vidéo, habillages compris ──
   OBS ne fournit l'Aperçu qu'en images. On lui demande d'ouvrir sa fenêtre « Projecteur (Aperçu) » et l'application Windows la lit en vidéo.
   La fenêtre n'est ouverte qu'une fois par connexion (jamais en boucle) ; fermée ou introuvable, les images en continu reprennent. */
const projBtn=$('st-proj');
let projWant=store.get('tpr-studio-proj')==='1',projAvail=false,projStream=null,projVid=null,projBusy=false,projOpened=false,projNext=0,projRatio=16/9;
const projShown=()=>!!(projVid&&!projVid.hidden&&projVid.videoWidth);
const projNeeded=()=>projAvail&&projWant&&state==='on'&&shown()&&!document.hidden;
function projRelease(){
  if(projStream){for(const t of projStream.getTracks())t.stop();projStream=null}
  if(projVid){projVid.srcObject=null;projVid.remove();projVid=null}
}
function projPaint(){
  projBtn.hidden=!(projAvail&&state==='on');
  label(projBtn,'video','Aperçu fluide : '+(!projWant?'désactivé':projStream?'activé':'en attente du projecteur d\'OBS'));
  /* PTZ en direct ou même scène que le Programme en vidéo : ces images-là passent devant */
  if(projVid){projVid.hidden=!!prevBox.querySelector('iframe')||(vidOn&&preview===program);if(!projVid.hidden&&projVid.paused)projVid.play().catch(()=>{})}
}
/* La capture contient la barre de titre et les bandes noires de la fenêtre : on ne garde que l'image d'OBS */
function projCrop(full){
  const W=projVid.videoWidth,H=projVid.videoHeight;if(!W||!H)return;
  const top=full?0:Math.round(31*(window.devicePixelRatio||1))+1,h=Math.max(1,H-top);
  const side=Math.max(0,Math.floor((W-h*projRatio)/2)),vert=Math.max(0,Math.floor((h-W/projRatio)/2));
  projVid.style.objectViewBox='inset('+(top+vert)+'px '+side+'px '+vert+'px '+side+'px)';
}
async function projFind(){const r=await(await fetch('/api/projector')).json();projAvail=!!r.available;return r}
async function projAttach(){
  let w=await projFind();
  if(!w.id&&!projOpened&&projNeeded()){
    projOpened=true;
    await req('OpenVideoMixProjector',{videoMixType:'OBS_WEBSOCKET_VIDEO_MIX_TYPE_PREVIEW',monitorIndex:-1});
    for(let i=0;i<5&&!w.id;i++){await sleep(600);w=await projFind()}
  }
  if(!w.id||!projNeeded())return;
  try{const v=await req('GetVideoSettings');if(v.baseWidth>0&&v.baseHeight>0)projRatio=v.baseWidth/v.baseHeight}catch{}
  const stm=await navigator.mediaDevices.getUserMedia({audio:false,video:{mandatory:{chromeMediaSource:'desktop',chromeMediaSourceId:w.id,maxWidth:1920,maxHeight:1200,maxFrameRate:30}}});
  if(!projNeeded()){for(const t of stm.getTracks())t.stop();return}
  projStream=stm;projVid=document.createElement('video');projVid.className='st-proj';projVid.muted=true;projVid.autoplay=true;projVid.playsInline=true;
  projVid.onloadedmetadata=projVid.onresize=()=>projCrop(w.full);
  projVid.srcObject=stm;prevBox.insertBefore(projVid,prevName);projVid.play().catch(()=>{});
  const tr=stm.getVideoTracks()[0];if(tr)tr.onended=()=>{if(projStream===stm){projRelease();projPaint()}};
}
async function projSync(){
  if(state!=='on')projOpened=false;
  if(!projNeeded()){projRelease();projPaint();return}
  if(!projStream&&!projBusy&&Date.now()>=projNext){
    projBusy=true;
    try{await projAttach()}catch{}
    projNext=Date.now()+5000;projBusy=false;
  }
  projPaint();
}
projBtn.onclick=()=>{projWant=!projWant;store.set('tpr-studio-proj',projWant?'1':'0');projOpened=false;projNext=0;projSync()};
projFind().catch(()=>{});
setInterval(projSync,500);

/* ── Caméra PTZ : la scène d'une caméra PTZ ouvre son panneau de contrôle (manette, zoom, STOP, positions) sous l'Aperçu ──
   La scène est reconnue par ce qu'elle contient : une Source Navigateur « dome.html?cam=… », ou une Source média sur l'adresse (IP) de la caméra ;
   à défaut, par le nom de la scène ou de sa source (nom de la caméra, « PTZ », « dôme »). Le panneau est celui de l'onglet Caméras PTZ (ptz.js),
   déplacé ici : mêmes réglages, même verrou « Mode direct » (automatique quand la caméra est à l'antenne). Il suit l'Aperçu ; si l'Aperçu n'est pas
   une scène PTZ mais que le Programme l'est, il reste là aussi, du côté studio. */
const norm=t=>String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const hasHost=(txt,h)=>!!h&&new RegExp('(?<![0-9.])'+String(h).replace(/[^0-9a-z-]/gi,'\\$&')+'(?![0-9])').test(txt);
const nameHit=(ns,c)=>{const n=norm(c.name);return n.length>=3&&ns.includes(n)};
const ptzMap=new Map(),ptzHome=new Map();   /* scène → {cam, t} (relu au bout de 30 s) ; emplacements d'origine des panneaux déplacés */
let ptzSeq=0;
/* Réglages d'OBS qui ferment puis rouvrent la caméra à chaque changement de scène (et, pour « Arrêter la source quand elle n'est pas visible », à chaque miniature demandée à OBS).
   OBS ne renvoie que les réglages modifiés : « Redémarrer la lecture… » d'une Source média est coché d'origine. Corrigé seulement si l'opérateur appuie : OBS relance la source une dernière fois. */
const keepMap=new Map();   /* caméra → source à régler, ou null */
const reopens=({kind,st})=>kind==='browser_source'?!!(st.shutdown||st.restart_when_active):kind==='ffmpeg_source'&&!st.is_local_file&&(st.restart_on_activate!==false||!!st.close_when_inactive);
function paintKeep(){
  const k=camSeen&&state==='on'&&keepMap.get(camSeen.id),p=$('st-keep');p.hidden=!k;p.style.display=k?'flex':'none';
  if(k)$('st-keep-t').textContent='OBS ferme puis rouvre la source « '+k.name+' » quand on change de scène.'}
$('st-keep-b').onclick=async()=>{
  const cam=camSeen,k=cam&&keepMap.get(cam.id);if(!k)return;
  if(program&&ptzMap.get(program)&&(ptzMap.get(program).cam||{}).id===cam.id&&!confirm('Cette caméra est en direct : son image se coupera un instant. Continuer ?'))return;
  try{await req('SetInputSettings',{inputName:k.name,overlay:true,inputSettings:k.kind==='browser_source'?{shutdown:false,restart_when_active:false}:{restart_on_activate:false,close_when_inactive:false}});
    keepMap.set(cam.id,null);paintKeep()}catch(e){setErr(e.message)}};
/* Mode caméra : toucher une scène PTZ (Aperçu) réorganise le Studio autour de la caméra. camStick : caméra qu'on pilotait (on reste dessus quand elle passe en direct) ; camOff : « Retour au studio » */
let camStick=null,camOff=false,camSeen=null;
async function sceneCam(name,depth=0){
  const hit=ptzMap.get(name);if(hit&&Date.now()-hit.t<30000)return hit.cam;
  const cams=await window.tprPtz.cams();let cam=null,failed=false;
  if(cams.length){
    let items=[];try{items=(await req('GetSceneItemList',{sceneName:name})).sceneItems||[]}catch{failed=true}
    for(const it of items){
      if(cam)break;
      const sn=it.sourceName||'';
      if(it.sourceType==='OBS_SOURCE_TYPE_SCENE'){if(depth<2)cam=await sceneCam(sn,depth+1);continue}   /* scène placée dans la scène */
      let txt='',set=null;
      if(/^(browser_source|ffmpeg_source)$/.test(it.inputKind||'')){
        try{const st=(await req('GetInputSettings',{inputName:sn})).inputSettings||{};set={name:sn,kind:it.inputKind,st};txt=[st.url,st.input,st.local_file].filter(v=>typeof v==='string').join(' ')}catch{failed=true}}
      const m=/(?:[?&]cam=|\/dome-)([a-f0-9]+)/i.exec(txt);   /* page dome.html, ou adresse partagée par TPR Live */
      cam=(m&&cams.find(c=>c.id===m[1]))||cams.find(c=>hasHost(txt,c.host))||cams.find(c=>nameHit(norm(sn),c))||null;
      if(cam&&set)keepMap.set(cam.id,reopens(set)?set:null);
    }
    if(!cam){const ns=norm(name);cam=cams.find(c=>nameHit(ns,c))||(/\b(ptz|dome)\b/.test(ns)&&cams.length===1?cams[0]:null)}
  }
  if(!cam&&failed)return hit?hit.cam:null;   /* OBS n'a pas répondu : on garde la caméra connue et on relira la scène */
  ptzMap.set(name,{cam,t:Date.now()});return cam;
}
function undockPtz(){
  if(window.tprPtz)window.tprPtz.detach();
  for(const[id,ph]of ptzHome){const n=$(id);if(n&&ph.parentNode)ph.parentNode.insertBefore(n,ph);ph.remove()}
  ptzHome.clear();$('st-ptz').hidden=true;$('st-main').classList.remove('camview','live');$('st-camgo').hidden=true;directSync();
}
function dockPtz(cam,side){
  if(!window.tprPtz.attach(cam.id)){undockPtz();return}
  const body=$('st-ptz-body');
  for(const id of['cm-ptz','cm-pre']){const n=$(id);if(!n||n.parentNode===body)continue;const ph=document.createComment(id);n.parentNode.insertBefore(ph,n);ptzHome.set(id,ph);body.append(n)}
  $('st-ptz-name').textContent=cam.name;
  const sd=$('st-ptz-side');sd.textContent=side==='prog'?'EN DIRECT':'APERÇU';sd.className='st-ptzside '+side;
  $('st-ptz-msg').textContent=$('cm-info').textContent;
  $('st-ptz').hidden=false;$('st-main').classList.add('camview');$('st-main').classList.toggle('live',side==='prog');directSync();
}
async function syncPtz(){
  const seq=++ptzSeq;
  if(DOCK||!window.tprPtz)return;
  if(state!=='on'||!shown()){undockPtz();return}
  let cam=null,side='';
  try{for(const[nm,sd]of[[preview,'prev'],[program,'prog']]){if(!nm)continue;const c=await sceneCam(nm);if(seq!==ptzSeq)return;if(c){cam=c;side=sd;break}}}catch{}
  if(seq!==ptzSeq)return;
  camSeen=cam;paintKeep();
  if(cam&&!camOff&&(side==='prev'||camStick===cam.id)){camStick=cam.id;$('st-camgo').hidden=true;dockPtz(cam,side);return}
  undockPtz();
  if(cam){const g=$('st-camgo');label(g,'pad','Piloter « '+cam.name+' »'+(side==='prog'?' (en direct)':''));g.hidden=false}
}
$('st-camgo').onclick=()=>{if(camSeen){camOff=false;camStick=camSeen.id;syncPtz()}};
$('st-camx').onclick=()=>{camOff=true;camStick=null;syncPtz()};
/* les messages de la caméra (modèle, « commande refusée »…) s'affichent aussi sous le panneau */
new MutationObserver(()=>{if(!$('st-ptz').hidden)$('st-ptz-msg').textContent=$('cm-info').textContent}).observe($('cm-info'),{childList:true,characterData:true,subtree:true});

/* ── Reconnexion automatique : si l'opérateur était connecté, on se reconnecte au démarrage de TPR Live ── */
window.tprObs={req,setPreview,label,state:()=>({on:state==='on',shown:shown(),preview,program,scenes})};   /* pour studio-plus.js */
paintConn();
if(!DOCK&&store.get('tpr-obs-auto')==='1'){want=true;passReady.then(()=>setTimeout(()=>{if(want&&state==='off')connect()},800))}
})();
