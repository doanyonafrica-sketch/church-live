/* Onglet « Studio » de TPR Live — Mode Studio OBS via obs-websocket v5 (OBS ≥ 28)
   Le navigateur ouvre un WebSocket directement vers OBS sur localhost (pas de proxy serveur) :
   cela fonctionne dans l'application Windows et dans un navigateur sur le même PC que OBS. */
(()=>{
const $=id=>document.getElementById(id);
const DOCK=document.documentElement.classList.contains('dock');   /* fenêtre PTZ flottante : jamais de connexion à OBS */
const SUB=1|4|64;   /* abonnements obs-websocket : General (1) + Scenes (4) + Outputs (64) */
const RETRY_MS=4000;

/* ── Config (port + mot de passe, mémorisés ; « auto » = rester connecté à OBS) ── */
let cfg={port:4455,pass:''};
const store={get:k=>{try{return localStorage.getItem(k)}catch{return null}},set:(k,v)=>{try{localStorage.setItem(k,v)}catch{}}};
try{const s=store.get('tpr-obs-cfg');if(s)Object.assign(cfg,JSON.parse(s))}catch{}
function saveCfg(){cfg.port=+$('st-port').value||4455;cfg.pass=$('st-pass').value;store.set('tpr-obs-cfg',JSON.stringify(cfg))}
$('st-port').value=cfg.port;$('st-pass').value=cfg.pass;

/* ── État ── */
let ws=null,state='off',want=false,retry=null,opened=false,scenes=[],preview='',program='',streaming=false,imgPoll=null;
const stMain=$('st-main'),stConn=$('st-conn'),stStatus=$('st-status');
const prevImg=$('st-prev-img'),progImg=$('st-prog-img');
const prevName=$('st-prev-name'),progName=$('st-prog-name');
const prevList=$('st-prev-scenes'),progList=$('st-prog-scenes');
const stErr=$('st-err'),stStream=$('st-stream'),stOnair=$('st-onair');
const shown=()=>!$('studio').hidden;

function setStatus(txt,cls){stStatus.textContent=txt;stStatus.className='hint '+(cls||'')}
function setErr(txt){stErr.hidden=!txt;stErr.textContent=txt||''}
function paintConn(){stConn.disabled=false;stConn.textContent=state==='on'?'Déconnecter':(want?'Annuler':'Se connecter')}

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
  const id=String(++reqId);pending.set(id,{ok,fail,type});
  wsSend(6,{requestType:type,requestId:id,requestData:data});
  setTimeout(()=>{if(pending.has(id)){pending.delete(id);fail(new Error('Pas de réponse d\'OBS ('+type+')'))}},6000);
})}

/* ── Connexion ── */
function connect(){
  clearTimeout(retry);retry=null;
  if(state==='connecting'||state==='on')return;
  saveCfg();state='connecting';opened=false;setErr('');paintConn();
  setStatus(want&&store.get('tpr-obs-auto')==='1'?'Connexion à OBS…':'Connexion…');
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
      state='on';want=true;store.set('tpr-obs-auto','1');paintConn();
      setStatus('Connecté à OBS','ok');stMain.hidden=false;setErr('');
      await enableStudio();await refresh();startPoll();
    }
    else if(op===7){/* RequestResponse */
      const cb=pending.get(d.requestId);if(!cb)return;pending.delete(d.requestId);
      if(d.requestStatus.result)cb.ok(d.responseData||{});
      else cb.fail(new Error(d.requestStatus.comment||('Erreur OBS : '+cb.type)));
    }
    else if(op===5){/* Event */
      const t=d.eventType,ed=d.eventData||{};
      if(t==='CurrentPreviewSceneChanged'){preview=ed.sceneName||'';paintScenes()}
      if(t==='CurrentProgramSceneChanged'){program=ed.sceneName||'';paintScenes()}
      if(t==='SceneListChanged'){scenes=(ed.scenes||[]).map(s=>s.sceneName).reverse();paintScenes()}
      if(t==='StreamStateChanged'){streaming=!!ed.outputActive;paintStream()}
    }
  };
  sock.onclose=ev=>{
    if(ws!==sock)return;
    const wasOpen=opened;ws=null;state='off';opened=false;stopPoll();stMain.hidden=true;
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
  paintScenes();paintStream();
}

/* ── Rendu ── */
function paintScenes(){
  prevName.textContent=preview||'—';progName.textContent=program||'—';
  [prevList,progList].forEach((el,side)=>{
    el.textContent='';
    for(const name of scenes){
      const b=document.createElement('button');b.type='button';b.textContent=name;
      b.className=(side===0?name===preview:name===program)?'on':'';
      b.onclick=()=>side===0?setPreview(name):setProgram(name);
      el.append(b);
    }
  });
}
function paintStream(){
  stOnair.hidden=!streaming;
  stStream.textContent=streaming?'⏹ Arrêter le streaming':'▶ Commencer le streaming';
  stStream.className='btn st-mw'+(streaming?' streaming':'');
}

/* ── Actions ── */
async function setPreview(name){try{await req('SetCurrentPreviewScene',{sceneName:name});preview=name;paintScenes()}catch(e){setErr(e.message)}}
async function setProgram(name){try{await req('SetCurrentProgramScene',{sceneName:name});program=name;paintScenes()}catch(e){setErr(e.message)}}

/* Coupure : la scène de l'Aperçu passe directement en Programme */
$('st-cut').onclick=async()=>{
  if(!preview)return;setErr('');
  try{await req('SetCurrentProgramScene',{sceneName:preview});program=preview;paintScenes()}catch(e){setErr(e.message)}
};
/* Fondu : transition douce — on essaie « Fondu » (OBS en français) puis « Fade » (anglais) */
$('st-fade').onclick=async()=>{
  setErr('');
  try{
    for(const name of['Fondu','Fade','Cross Dissolve']){try{await req('SetCurrentSceneTransition',{transitionName:name});break}catch{}}
    await req('TriggerStudioModeTransition');
    setTimeout(()=>refresh(),350);
  }catch(e){setErr(e.message)}
};
stStream.onclick=async()=>{
  setErr('');stStream.disabled=true;
  try{await req(streaming?'StopStream':'StartStream')}catch(e){setErr(e.message)}
  stStream.disabled=false;
};

/* ── Aperçu en direct : captures demandées à OBS seulement quand l'onglet Studio est affiché ── */
async function getShot(name,img){
  if(!name||state!=='on')return;
  try{
    const j=await req('GetSourceScreenshot',{sourceName:name,imageFormat:'jpeg',imageWidth:480,imageCompressionQuality:50});
    if(j.imageData&&j.imageData!==img.dataset.last){img.dataset.last=j.imageData;img.src=j.imageData}
  }catch{/* scène introuvable : on ignore */}
}
function shots(){
  if(document.hidden||state!=='on'||!shown())return;
  if(preview)getShot(preview,prevImg);
  if(program&&program!==preview)getShot(program,progImg);
  else if(program===preview&&prevImg.src)progImg.src=prevImg.src;
}
function startPoll(){stopPoll();imgPoll=setInterval(shots,1200)}
function stopPoll(){clearInterval(imgPoll);imgPoll=null}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state==='on'){refresh();shots()}});
/* en entrant dans l'onglet Studio : on relit l'état d'OBS tout de suite */
document.querySelector('.tabs').addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(b&&b.dataset.tab==='studio')setTimeout(()=>{if(state==='on'){refresh();shots()}},0);
});

/* ── Reconnexion automatique : si l'opérateur était connecté, on se reconnecte au démarrage de TPR Live ── */
paintConn();
if(!DOCK&&store.get('tpr-obs-auto')==='1'){want=true;setTimeout(connect,800)}
})();
