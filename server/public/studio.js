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
  vcamBtn.hidden=state!=='on';vcamBtn.textContent='🎥 Vidéo fluide : '+(vcamWant?'activée':'désactivée');   /* connecté : les réglages se replient pour laisser la place aux aperçus */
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
      if(t==='CurrentPreviewSceneChanged'){preview=ed.sceneName||'';paintScenes()}
      if(t==='CurrentProgramSceneChanged'){program=ed.sceneName||'';paintScenes()}
      if(t==='SceneListChanged'){scenes=(ed.scenes||[]).map(s=>s.sceneName).reverse();paintScenes()}
      if(t==='StreamStateChanged'){streaming=!!ed.outputActive;paintStream()}
      if(t==='VirtualcamStateChanged'){vcamOn=!!ed.outputActive;if(!vcamOn){vcamOurs=false;releaseVideo();setMode('images en continu')}else if(vcamWant&&shown())attachVideo()}
    }
  };
  sock.onclose=ev=>{
    if(ws!==sock)return;
    const wasOpen=opened;ws=null;state='off';opened=false;stopPoll();stMain.hidden=true;releaseVideo();vcamOn=false;vcamOurs=false;setMode('');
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
  releaseVideo();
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
  tiles.textContent='';
  for(const name of scenes){
    const t=document.createElement('div');t.className='st-tile'+(name===preview?' prev':'')+(name===program?' prog':'');
    const b=document.createElement('button');b.type='button';b.className='st-tn';b.onclick=()=>setPreview(name);
    const n=document.createElement('span');n.className='n';n.textContent=name;
    const tg=document.createElement('span');tg.className='st-tags';
    if(name===preview){const g=document.createElement('span');g.className='st-tag prev';g.textContent='APERÇU';tg.append(g)}
    if(name===program){const g=document.createElement('span');g.className='st-tag prog';g.textContent='EN DIRECT';tg.append(g)}
    b.append(n,tg);
    const g=document.createElement('button');g.type='button';g.className='st-tg';g.textContent='▶ Direct';g.title='Envoyer cette scène en direct tout de suite';g.onclick=()=>setProgram(name);
    t.append(b,g);tiles.append(t);
  }
}
function paintStream(){
  stOnair.hidden=!streaming;
  stStream.textContent=streaming?'⏹ Arrêter le streaming':'▶ Commencer le streaming';
  stStream.className='btn'+(streaming?' streaming':'');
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

/* ── Aperçu en direct : images demandées à OBS en continu, seulement quand l'onglet Studio est affiché ──
   Programme ≈ 9 images/s, Aperçu ≈ 4 images/s. La pause entre deux images grandit si OBS répond lentement
   (2 × le temps de réponse) : l'aperçu ne ralentit jamais le direct. Taille adaptée à l'écran (jusqu'à 960 px). */
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const running={prog:false,prev:false},MIN={prog:110,prev:240};
function shotW(box,max){return Math.min(max,Math.max(480,Math.ceil((box.clientWidth||480)*(window.devicePixelRatio||1)/160)*160))}
async function frame(name,img,w){
  const j=await req('GetSourceScreenshot',{sourceName:name,imageFormat:'jpeg',imageWidth:w,imageCompressionQuality:60});
  if(!j.imageData||j.imageData===img.dataset.last)return;
  const im=new Image();im.src=j.imageData;await im.decode().catch(()=>{});   /* on décode avant d'afficher : pas de clignotement */
  img.dataset.last=j.imageData;img.src=j.imageData;
}
async function loop(kind){
  if(running[kind])return;running[kind]=true;
  const img=kind==='prog'?progImg:prevImg,box=kind==='prog'?progBox:prevBox,max=kind==='prog'?960:640;
  try{
    while(state==='on'&&shown()&&!document.hidden){
      const name=kind==='prog'?program:preview;
      if(kind==='prog'&&vidOn){await sleep(400);continue}   /* la vidéo fluide remplace les images du Programme */
      if(!name||(kind==='prev'&&name===program&&!vidOn)){await sleep(250);continue}   /* même scène des deux côtés : une seule image demandée */
      const t0=performance.now();let ok=true;
      try{await frame(name,img,shotW(box,max))}catch{ok=false}
      if(kind==='prog'&&preview===program&&img.src)prevImg.src=img.src;
      await sleep(ok?Math.max(kind==='prev'&&vidOn?130:MIN[kind],(performance.now()-t0)*2):600);
    }
  }finally{running[kind]=false}
}
function shots(){loop('prog');loop('prev')}
function startPoll(){stopPoll();imgPoll=setInterval(shots,700);shots()}   /* le minuteur relance les boucles quand on revient sur l'onglet */
function stopPoll(){clearInterval(imgPoll);imgPoll=null}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state==='on'){refresh();shots()}});
/* en entrant dans l'onglet Studio : on relit l'état d'OBS tout de suite */
document.querySelector('.tabs').addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(b)setTimeout(()=>{if(state!=='on')return;if(shown()){refresh();shots()}vcamSync()},0);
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
function releaseVideo(){
  if(vstream){for(const t of vstream.getTracks())t.stop();vstream=null}
  try{vidEl.srcObject=null}catch{}
  vidOn=false;progBox.classList.remove('vid');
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
        vidOn=true;progBox.classList.add('vid');setMode('vidéo fluide','ok');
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

/* ── Reconnexion automatique : si l'opérateur était connecté, on se reconnecte au démarrage de TPR Live ── */
paintConn();
if(!DOCK&&store.get('tpr-obs-auto')==='1'){want=true;setTimeout(connect,800)}
})();
