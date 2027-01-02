/* Onglet « Caméras PTZ » de la fenêtre TPR Live : liste, image en direct, orientation, positions mémorisées */
(()=>{
const $=id=>document.getElementById(id),A='/api/cameras';
const store={get:k=>{try{return localStorage.getItem(k)}catch{return null}},set:(k,v)=>{try{localStorage.setItem(k,v)}catch{}}};
async function api(method,url,body){
  const r=await fetch(url,{method,headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
  let d={};try{d=await r.json()}catch{}
  if(!r.ok)throw new Error(d.error||('Erreur '+r.status));return d}
const ic=n=>{const sp=document.createElement('span');sp.innerHTML='<svg class="ic" aria-hidden="true"><use href="#i-'+n+'"/></svg>';return sp.firstChild};
const lab=(b,n,x)=>{b.textContent='';b.append(ic(n),x)};
const el=(t,p,txt)=>{const e=document.createElement(t);if(p)Object.assign(e,p);if(txt!=null)e.textContent=txt;return e};
/* Petite question écrite. prompt() n'existe pas dans l'application Windows (Electron) : « Renommer » n'y faisait rien. Réponse vide ou « Annuler » = '' */
function ask(title,value){return new Promise(done=>{const d=$('askdlg'),i=$('askv');let out='';
  $('askt').textContent=title;i.value=value||'';
  $('askf').onsubmit=e=>{e.preventDefault();out=i.value.trim();d.close()};$('askno').onclick=()=>d.close();d.onclose=()=>done(out);
  d.showModal();i.focus();i.select()})}
const badge=(t,c)=>{const b=$('cm-st');b.textContent=t;b.className='badge '+(c||'')};

const DOCK=document.documentElement.classList.contains('dock');   /* fenêtre flottante : le panneau Orientation seul, sans image (pas de second flux vers la caméra) */
let cams=[],cur=null,speed=+(store.get('ptz-speed')||.5),ptzOk=true,tab='live',active=false,retryN=0,retryT=0;
/* Mode direct (verrou, retenu même après un redémarrage), vitesse adaptée au zoom, dernière position envoyée */
let ST=false;   /* Studio : le panneau d'orientation est déplacé sous l'Aperçu quand la scène est celle d'une caméra PTZ (voir studio.js) */
const live=()=>tab==='cam'||(tab==='studio'&&ST);
let AIR=new Set(),autoLocked=false,airOver=new Set(),autoLock=store.get('ptz-autolock')!=='0';   /* AIR : caméras à l'antenne ; autoLocked : verrou posé par le voyant (levé tout seul) ; airOver : caméras que l'opérateur a déverrouillées malgré l'antenne */
let locked=store.get('ptz-lock')==='1',lockPos=store.get('ptz-lockpos')!=='0',adapt=store.get('ptz-adapt')!=='0',lastGoto=null;

/* ── Onglets ── */
function show(t){
  tab=t;
  for(const b of document.querySelectorAll('.tabs button'))b.setAttribute('aria-selected',b.dataset.tab===t);
  for(const id of['live','link','cam','help','studio'])$(id).hidden=id!==t;
  if(t==='cam'){load()}else{halt();stopImg()}
}
document.querySelector('.tabs').addEventListener('click',e=>{const b=e.target.closest('button');if(b)show(b.dataset.tab)});

/* ── Liste des caméras ── */
async function load(){
  try{cams=await api('GET',A)}catch(e){cams=[]}
  const l=$('cm-list');l.textContent='';
  for(const c of cams){const b=el('button',{type:'button'},c.name);b.dataset.id=c.id;b.classList.toggle('air',AIR.has(c.id));b.setAttribute('aria-pressed',c.id===(cur&&cur.id));b.onclick=()=>select(c.id);l.append(b)}
  $('cm-empty').hidden=cams.length>0;$('cm-main').hidden=!cams.length;
  if(!cams.length){cur=null;stopImg();return}
  const want=cams.find(c=>c.id===(cur&&cur.id))||cams.find(c=>c.id===store.get('ptz-cam'))||cams[0];
  select(want.id)
}
function select(id){
  const c=cams.find(x=>x.id===id);if(!c)return;
  const same=cur&&cur.id===id;cur=c;store.set('ptz-cam',id);paintPow();if(typeof airApply==='function')airApply();
  for(const b of $('cm-list').children)b.setAttribute('aria-pressed',b.dataset.id===id);
  halt();if(!same||!active){start()}
  loadInfo();loadPresets();
}

/* ── Image en direct ── */
function start(){
  if(!cur||tab!=='cam'||DOCK)return;
  const img=$('cm-img'),msg=$('cm-msg');
  msg.hidden=false;msg.className='msg';msg.textContent='Connexion à la caméra…';badge('Connexion…','warn');
  active=true;const id=cur.id;
  img.onload=()=>{retryN=0;if(cur&&cur.id===id){msg.hidden=true;badge('En direct','ok')}};
  img.onerror=async()=>{
    if(!active||!cur||cur.id!==id)return;
    active=false;badge('Pas d\'image','bad');msg.hidden=false;msg.className='msg err';
    let why='L\'image n\'arrive pas.';
    try{await api('GET',A+'/'+id+'/info');
      const e=await api('GET',A+'/'+id+'/stream-error');
      why='La caméra répond, mais l\'image vidéo n\'arrive pas.'+(e.error?' ('+e.error.split('\n').pop()+')':'')+' Essayez d\'indiquer l\'adresse RTSP dans les Réglages.'}
    catch(e){why=e.message}
    const wait=Math.min(30,5*++retryN);   /* nouvelle tentative toute seule, de plus en plus espacée (5, 10, 15… 30 s) jusqu'au retour de l'image */
    msg.textContent=why+' Touchez « Recherche de panne » pour trouver la cause. Nouvelle tentative automatique dans '+wait+' s.';
    clearTimeout(retryT);retryT=setTimeout(()=>{if(tab==='cam'&&cur&&cur.id===id&&!active)start()},wait*1000)};
  img.src=A+'/'+id+'/stream.mjpg?'+Date.now();
}
function stopImg(){active=false;clearTimeout(retryT);const i=$('cm-img');i.onload=i.onerror=null;i.removeAttribute('src')}
$('cm-reload').onclick=()=>{stopImg();start()};
document.addEventListener('visibilitychange',()=>{if(document.hidden){halt();stopImg()}else if(tab==='cam'){start()}});


/* ── Recherche de panne (câble, réseau, alimentation, adresse vidéo) : environ 30 s, voir panne.js ── */
async function panne(){
  if(!cur)return;const id=cur.id,b=$('cm-pn-b'),re=$('cm-pn-re');
  $('cm-pn').hidden=false;b.disabled=re.disabled=true;re.hidden=true;
  $('cm-pn-t').textContent='Recherche de panne en cours…';$('cm-pn-h').textContent='Environ 30 secondes. Ne débranchez rien pendant le test.';$('cm-pn-ev').textContent='';$('cm-pn-st').textContent='';
  try{const d=await api('POST',A+'/'+id+'/panne');if(!cur||cur.id!==id)return;
    $('cm-pn-t').textContent=d.title;$('cm-pn-h').textContent=d.text+(d.fix?' Correction faite : l\'adresse vidéo trouvée est enregistrée dans les Réglages de la caméra.':'');
    const ev=$('cm-pn-ev');for(const x of d.evidence)ev.append(el('div',{className:'res '+(x.s==='ok'?'ok':'bad')},x.k+' : '+x.v));
    const st=$('cm-pn-st');for(const x of d.steps){const li=el('li',{style:'margin:0 0 8px'});li.append(el('b',0,x.title+' ('+x.min+' min)'),el('div',{className:'hint'},'Vérification : '+x.verify));st.append(li)}
    re.hidden=false;
    if(d.fix&&tab==='cam'){stopImg();start()}}
  catch(e){if(cur&&cur.id===id){$('cm-pn-t').textContent='Recherche impossible';$('cm-pn-h').textContent=e.message}}
  b.disabled=re.disabled=false}
$('cm-pn-b').onclick=panne;$('cm-pn-re').onclick=panne;$('cm-pn-x').onclick=()=>{$('cm-pn').hidden=true};
/* ── Boîte noire : historique des coupures de la caméra et cause probable (blackbox.js) ── */
let cpText='';
async function coupures(){
  const box=$('cm-cp'),l=$('cm-cp-l');box.hidden=false;l.textContent='Lecture…';
  try{const d=await api('GET',A+'/coupures');cpText=d.text||'';l.textContent='';
    if(!d.items.length){l.textContent='Aucune coupure enregistrée pour l\'instant.';return}
    for(const x of d.items){const r=document.createElement('div');r.style.cssText='padding:8px 0;border-top:1px solid rgba(255,255,255,.14)';
      const h=document.createElement('b');h.textContent=new Date(x.t).toLocaleString('fr-FR')+' · '+x.name+' · coupée '+fmtD(x.ms)+' ';{const s=x.v&&/^(adresse-changee|conflit)$/.test(x.v.code);h.append(el('span',{className:'bs'+(s?'':' p')},s?'Mesuré':'Cause probable'))}
      const p=document.createElement('div');p.style.cssText='font-size:13px;opacity:.85;margin-top:2px';p.textContent=x.v?x.v.text:'';r.append(h,p);l.append(r)}}
  catch(e){l.textContent=e.message}}
if($('cm-cp-b')){$('cm-cp-b').onclick=coupures;$('cm-cp-x').onclick=()=>{$('cm-cp').hidden=true};
  $('cm-cp-c').onclick=()=>{const b=$('cm-cp-c');navigator.clipboard.writeText(cpText).then(()=>{b.textContent='Copié ✔'}).catch(()=>{b.textContent='Copie impossible'});setTimeout(()=>{b.textContent='Copier le rapport'},2500)}}


/* ── Adresses fixes : tableau « appareil → adresse → MAC » à recopier dans la box (réservation d'adresse) ── */
let fxText='';
async function fixes(){
  const box=$('cm-fx'),l=$('cm-fx-l');box.hidden=false;l.textContent='Lecture…';
  try{const d=await api('GET',A+'/adresses');fxText=d.text||'';l.textContent=fxText}catch(e){l.textContent=e.message}}
if($('cm-fx-b')){$('cm-fx-b').onclick=fixes;$('cm-fx-x').onclick=()=>{$('cm-fx').hidden=true};
  $('cm-fx-c').onclick=()=>{const b=$('cm-fx-c');navigator.clipboard.writeText(fxText).then(()=>{b.textContent='Copié ✔'}).catch(()=>{b.textContent='Copie impossible'});setTimeout(()=>{b.textContent='Copier le tableau'},2500)}}

/* ── Alimentation (serveur : alim.js) : alerte sur tous les onglets avec le bouton « Limiter les mouvements », et l'état sous la manette ── */
const POW={};let powAsk=null,powSeen={};try{powSeen=JSON.parse(store.get('ptz-pow-vu')||'{}')||{}}catch{}
const curPow=()=>(cur&&POW[cur.id])||{limit:!!(cur&&cur.limit)};
function paintPow(){
  const p=curPow(),t=$('cm-powt');$('cm-limit').checked=!!p.limit;$('cm-limit').disabled=!cur;
  t.textContent=(p.limit?'Vitesse plafonnée, départs plus doux, rotation et zoom jamais en même temps, ronde : 30 s au moins par position.'+(p.noSpeed?' Attention : cette caméra rejoint ses positions à sa propre vitesse ; préférez la manette.':'')+' ':'')+(p.level&&(p.level!=='ok'||p.n||p.have)?p.text:'');
  t.classList.toggle('warn2',!!p.level&&p.level!=='ok');$('cm-powok').hidden=!p.nMove&&p.level!=='probable'}
/* une question par nouvelle coupure suspecte (12 h au plus), jamais deux fois la même */
function powSet(l){
  for(const x of l)if(x.power)POW[x.id]=x.power;
  if(!powBusy)paintPow();testPaint();
  const ask=DOCK?null:l.find(x=>{const p=x.power;if(!p||(p.test&&p.test.running)||String(powSeen[x.id])===String(p.last))return false;
    return p.sus||(p.level==='insuffisant'&&!p.limit)||(p.last&&p.level!=='ok'&&x.now-p.last<12*3600e3)});
  powAsk=ask?{id:ask.id,last:ask.power.last}:null;$('powalert').hidden=!ask;if(!ask)return;
  const p=ask.power;
  $('pow-t').textContent=ask.name+(p.sus?' vient de se couper : alimentation suspecte':p.base==='mesure'?' : elle se coupe quand on la bouge':p.level==='possible'?' : alimentation à surveiller':p.level==='insuffisant'?' : bloc d\'alimentation trop faible':' : alimentation probablement trop faible');
  {const m=p.base==='mesure',k=p.base==='calcul'&&!p.sus,b=$('pow-b');b.textContent=m?'Mesuré par le test':k?'Calculé':'Cause probable';b.className='bs'+(m||k?'':' p')}
  $('pow-d').textContent=(p.sus&&(p.level==='ok'||p.level==='possible')?'Elle s\'est coupée juste après un mouvement : ses moteurs demandent sans doute plus de courant que le bloc n\'en donne. Elle revient souvent d\'elle-même en une minute environ.':p.text)
    +(p.limit?' Les mouvements sont déjà limités : bougez-la le moins possible à l\'antenne et changez le bloc.':' Voulez-vous limiter ses mouvements pour la garder en ligne ? Elle bougera plus lentement.');
  $('pow-yes').hidden=p.limit;$('pow-no').textContent=p.limit?'J\'ai compris':'Ignorer'}
const powDone=()=>{if(!powAsk)return;powSeen[powAsk.id]=powAsk.last;store.set('ptz-pow-vu',JSON.stringify(powSeen));powAsk=null;$('powalert').hidden=true};
let powBusy=false;
async function powPost(id,b){powBusy=true;
  try{const d=await api('POST',A+'/'+id+'/alimentation',b);POW[id]=d.power}catch(e){$('cm-info').textContent=e.message}
  powBusy=false;paintPow();if(cur&&cur.id===id&&TOUR.running)refreshTour()}
$('pow-yes').onclick=()=>{if(!powAsk)return;const id=powAsk.id;powDone();powPost(id,{limit:true})};
$('pow-no').onclick=powDone;
$('cm-limit').onchange=()=>{if(cur)powPost(cur.id,{limit:$('cm-limit').checked})};
$('cm-powok').onclick=()=>{if(cur&&confirm('Le bloc d\'alimentation de « '+cur.name+' » a été remplacé ? Les anciennes coupures ne compteront plus.'))powPost(cur.id,{changed:true})};
/* ── Tester l'alimentation (serveur : alimtest.js) ── */
let testT=0,testBusy=false;
const PHN={repos:'Repos',lent:'Mouvement lent',fort:'Mouvement rapide'},pOf=()=>(cur&&POW[cur.id]&&POW[cur.id].test)||{};
function testPaint(){
  const t=pOf(),go=$('cm-pt-go');$('cm-pt-run').hidden=!t.running;
  if(!testBusy){go.textContent=t.running?'Arrêter le test':t.last?'Refaire le test':'Démarrer le test';go.className='btn'+(t.running?' dng':'')}
  const l=$('cm-pt-l');l.textContent='';
  if(t.running){
    $('cm-pt-ph').textContent=t.waiting?'La caméra s\'est coupée : attente de son retour…':'Série '+t.round+' sur '+t.rounds+' · '+t.phase+' · encore '+Math.ceil(t.left/60)+' min environ';
    $('cm-pt-bar').style.width=Math.round(t.r.length/(t.rounds*3)*100)+'%';
    for(const x of t.r)l.append(el('li',0,PHN[x.p]+' : '+(x.cut?'coupée'+(x.ms?' '+fmtD(x.ms):''):'tient')))}
  const r=$('cm-pt-r'),x=!t.running&&t.last;r.hidden=!x;
  if(x){r.textContent='';r.className='res '+(/^(tient|repare)$/.test(x.code)?'ok':'bad');r.append(el('b',0,x.title),el('div',0,new Date(x.t).toLocaleString('fr-FR')+(x.psu&&x.psu.v&&x.psu.a?' · bloc '+(x.psu.v+' V, '+x.psu.a+' A').replace(/\./g,','):'')),el('div',0,x.text))}
  if(t.running&&!DOCK)$('cm-pt').hidden=false;
  clearTimeout(testT);if(t.running&&!DOCK)testT=setTimeout(linkPoll,1500)}
$('cm-pt-b').onclick=()=>{$('cm-pt').hidden=false;testPaint();$('cm-pt').scrollIntoView({block:'nearest'})};
$('cm-pt-x').onclick=()=>{if(!pOf().running)$('cm-pt').hidden=true};
$('cm-pt-go').onclick=async()=>{
  if(!cur)return;const id=cur.id,on=!pOf().running,b=$('cm-pt-go');
  if(on&&locked){alert('Le mode direct est actif : déverrouillez les commandes avant le test.');return}
  if(on&&!confirm('Le test bouge la caméra pendant 6 minutes et peut la faire s\'éteindre.\nNe le faites pas pendant un culte. Commencer ?'))return;
  testBusy=true;b.disabled=true;if(on)halt();
  const post=async force=>{const r=await fetch(A+'/'+id+'/alimentation/test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({on,force})});return{ok:r.ok,d:await r.json().catch(()=>({}))}};
  try{let x=await post(false);
    if(!x.ok&&x.d.air){if(!confirm('Cette caméra semble À L\'ANTENNE dans OBS : le test serait vu. Continuer quand même ?')){testBusy=b.disabled=false;return}x=await post(true)}
    if(!x.ok)throw new Error(x.d.error||'Erreur');POW[id]=x.d.power}
  catch(e){alert('Test impossible : '+e.message)}
  testBusy=b.disabled=false;testPaint();linkPoll()};
if(DOCK)setInterval(async()=>{if(!document.hidden)try{powSet(await api('GET',A+'/status'))}catch{}},5000);

/* ── Veille de connexion : caméra coupée → reconnexion automatique (serveur : camwatch.js) → image relancée et notification au retour ── */
const LINK={};
const fmtD=ms=>{const s=Math.max(1,Math.round(ms/1000));return s<60?s+' s':Math.floor(s/60)+' min'+(s%60?' '+s%60+' s':'')};
async function linkPoll(){
  let l;try{l=await api('GET',A+'/status')}catch{return}
  powSet(l);
  for(const x of l){
    const o=LINK[x.id]||(LINK[x.id]={rec:x.rec?x.rec.at:0,addr:x.addr?x.addr.at:0,down:0});   /* un retour déjà passé au lancement de la fenêtre n'est pas renotifié */
    /* adresse changée et reprise toute seule : une notification, avec le conseil de la réserver dans la box */
    if(x.addr&&x.addr.at>(o.addr||0)){o.addr=x.addr.at;
      if(typeof notify==='function')notify('TPR Live : '+x.name+' a changé d\'adresse','Nouvelle adresse reprise automatiquement ('+x.addr.from+' → '+x.addr.to+'). Pour que cela n\'arrive plus : « Adresses fixes » sous l\'image.','camaddr'+x.id)}
    const testing=!!(x.power&&x.power.test&&x.power.test.running);   /* pendant le test, une coupure est attendue : pas d'alarme */
    if(testing){if(x.rec)o.rec=x.rec.at;if(x.state==='down')o.down=x.downAt}
    if(x.state==='down'&&x.downAt!==o.down){o.down=x.downAt;   /* une notification par coupure, avec la cause visible tout de suite */
      if(typeof notify==='function')notify('TPR Live : '+x.name+' s\'est coupée',x.why.charAt(0).toUpperCase()+x.why.slice(1)+'. Elle sera reprise automatiquement à son retour.','camrec'+x.id,!!x.sus)}
    if(x.rec&&x.rec.at>o.rec){o.rec=x.rec.at;
      if(typeof notify==='function')notify('TPR Live : '+x.name+' est de nouveau connectée','Elle était coupée depuis '+fmtD(x.rec.ms)+(x.rec.v?' ('+x.rec.v.short+')':'')+'. L\'image est relancée automatiquement.','camrec'+x.id);
      if(tab==='cam'&&cur&&cur.id===x.id){retryN=0;stopImg();start();loadInfo()}}
    else if(x.state==='unknown'&&x.absent&&tab==='cam'&&cur&&cur.id===x.id){   /* jamais vue depuis le lancement : adresse changée pendant que TPR Live était fermé ? */
      badge('Introuvable','bad');const m=$('cm-msg');m.hidden=false;m.className='msg err';m.textContent='La caméra ne répond pas à son adresse'+(x.searching?' : recherche de sa nouvelle adresse sur le réseau…':' : TPR Live la cherche sur le réseau (elle a peut-être changé d\'adresse). Vérifiez aussi qu\'elle est allumée et branchée.')}
    else if(x.state==='down'&&tab==='cam'&&cur&&cur.id===x.id){
      badge('Déconnectée','bad');const m=$('cm-msg');m.hidden=false;m.className='msg err';m.textContent='Caméra déconnectée depuis '+fmtD(x.now-x.downAt)+' : reconnexion automatique…'+(x.searching?' Recherche d\'une nouvelle adresse…':'')+(x.conflict?' Un autre appareil (MAC '+x.conflict+') répond à l\'adresse de la caméra.':x.back?' Elle répond de nouveau : vérification de sa stabilité…':'')}}}
if(!DOCK){setInterval(linkPoll,5000);linkPoll()}   /* fenêtre principale seulement : une seule notification */

/* ── Informations, adresse OBS ── */
async function loadInfo(){
  const id=cur.id,obs=$('cm-obs');obs.textContent='';$('cm-info').textContent='';$('cm-quick').hidden=true;$('cm-quick-a').textContent='';
  $('cm-pn').hidden=true;ptzOk=true;posFail=0;pos=null;lastGoto=null;$('cm-pos').hidden=true;$('cm-imgp').hidden=true;setPtz(true);
  try{const d=await api('GET',A+'/'+id+'/info');if(!cur||cur.id!==id)return;
    const i=d.info||{};$('cm-info').textContent=[i.manufacturer,i.model,d.resolution&&d.resolution!=='0×0'?d.resolution:''].filter(Boolean).join(' · ');
    ptzOk=!!d.ptz;setPtz(ptzOk);if(d.auto)ptzRetry(id);if(d.imaging)loadImage();
    if(!ptzOk&&d.auto)$('cm-info').textContent='La rotation ne répond pas pour l\'instant : seule l\'image est disponible. Nouvel essai automatique…';
    else if(!ptzOk)$('cm-info').textContent+=(($('cm-info').textContent?' — ':'')+'Cette caméra ne propose pas la rotation par ONVIF : seule l\'image est disponible.');
    /* adresse créée dès que la caméra est connectée : un seul bouton pour la copier, à coller dans OBS */
    $('cm-quick').hidden=false;
    if(d.rtspMain){const row=el('div',{className:'addr'});row.append(el('span',{className:'nm'},'Adresse'),el('code',{},d.rtspMain),el('button',{type:'button'},'Copier'));row.lastChild.dataset.t=d.rtspMain;$('cm-quick-a').append(row);
      $('cm-quick-h').textContent='Dans OBS : + → Source média → décochez « Fichier local » → collez dans « Entrée ». '+(d.relay?'Cette adresse passe par TPR Live : laissez-le ouvert.':'Si OBS n\'affiche rien, activez le « WebRTC des dômes » plus bas : TPR Live partagera la caméra et cette adresse changera.')}
    else $('cm-quick-h').textContent='La caméra n\'a pas donné son adresse vidéo. Ouvrez « Réglages » et saisissez-la (exemple : rtsp://admin:admin@192.168.1.182:554/stream1).';
    for(const [nm,u] of [['Qualité maximale',d.rtspMain],['Qualité réduite (moins de réseau)',d.rtspSub]]){
      if(!u||(nm.startsWith('Qualité réduite')&&u===d.rtspMain))continue;
      const row=el('div',{className:'addr'});row.append(el('span',{className:'nm'},nm),el('code',{},u),el('button',{type:'button'},'Copier'));row.lastChild.dataset.t=u;obs.append(row)}
  }catch(e){if(cur&&cur.id===id){$('cm-info').textContent=e.message+' Nouvel essai automatique…';ptzOk=false;setPtz(false);ptzRetry(id)}}
  domeLoad()
}
/* Un raté au moment d'ouvrir la caméra ne laisse plus la manette éteinte : on réessaie seul (3, 6, 12… 60 s), dans l'onglet Caméras PTZ comme dans le Studio */
let retryPtz=0;
function ptzRetry(id,wait=3000){
  clearTimeout(retryPtz);
  retryPtz=setTimeout(async()=>{if(!cur||cur.id!==id||ptzOk)return;
    if(live()&&!document.hidden){try{const d=await api('GET',A+'/'+id+'/info');if(!cur||cur.id!==id)return;if(d.ptz){loadInfo();loadPresets();return}if(!d.auto)return}catch{}}
    ptzRetry(id,Math.min(60000,wait*2))},wait)}
function setPtz(on){
  for(const b of document.querySelectorAll('#cm-ptz button:not(#cm-powok),#cm-psave,#cm-pname,#cm-pedit,#cm-tour button,#cm-tour input,#cm-pres button'))b.disabled=!on;
  $('joy').classList.toggle('off',!on);
  $('cm-ptz').style.opacity=$('cm-pre').style.opacity=$('cm-tour').style.opacity=on?'':.55;
  if(!on){$('cm-pos').hidden=true;pos=null}
  $('cm-lock').disabled=false;if(locked)lockDisable()}

/* ── WebRTC pour OBS (serveur vidéo de TPR Live) : état de ce dôme, bouton, adresse à copier ── */
let DOME=null;
function domeSay(j,d){
  if(!j.dome)return{t:'Désactivé : OBS lit la caméra avec la « Source média » (adresse RTSP ci-dessous).',on:true,addr:false};
  if(j.state==='missing'||j.state==='error')return{t:j.error||'Le serveur vidéo ne démarre pas.',on:false,addr:false};
  if(j.state!=='running')return{t:'Mise en route du serveur vidéo…',on:false,addr:false};
  if(j.degraded||!j.web)return{t:'Le serveur vidéo a démarré en configuration de secours : le WebRTC n\'est pas disponible. Utilisez l\'adresse RTSP ci-dessous.',on:false,addr:false};
  if(!d)return{t:'Cette caméra n\'est pas encore prise en compte (quelques secondes)…',on:false,addr:false};
  if(d.error)return{t:'Caméra injoignable : '+d.error,on:false,addr:true};
  if(/^(H265|HEVC)/i.test(d.enc))return{t:'Cette caméra envoie du H.265, que le WebRTC ne sait pas lire. Dans les réglages de la caméra, choisissez H.264 pour le flux principal.',on:false,addr:true};
  return{t:d.live?'● Prêt : le serveur vidéo reçoit l\'image de la caméra.':'Connexion à la caméra…',on:false,addr:true}}
async function domeLoad(){
  if(!cur)return;const id=cur.id,box=$('cm-dome');
  let j;try{j=await api('GET','/api/native')}catch{return}
  airSet(j);
  if(!cur||cur.id!==id)return;
  box.hidden=!j.available;if(!j.available)return;
  const d=(j.domes||[]).find(x=>x.id===id),s=DOME=domeSay(j,d);
  $('cm-dome-st').textContent=s.t;
  const b=$('cm-dome-on');b.textContent=j.dome?'Désactiver le WebRTC des dômes':'Activer le WebRTC des dômes';b.className='btn'+(j.dome?' sec2':'');b.dataset.want=j.dome?'0':'1';
  const a=$('cm-dome-addr'),url=d&&s.addr?d.url:'';
  if(a.dataset.u!==url){a.dataset.u=url;a.textContent='';
    if(url){const row=el('div',{className:'addr'});row.append(el('span',{className:'nm'},'Source Navigateur'),el('code',{},url),el('button',{type:'button'},'Copier'));row.lastChild.dataset.t=url;a.append(row)}}}
$('cm-dome-on').onclick=async()=>{const b=$('cm-dome-on');b.disabled=true;
  try{await api('POST','/api/native',{dome:b.dataset.want==='1'});setTimeout(loadInfo,5000)}catch(e){$('cm-dome-st').textContent=e.message}   /* l'adresse « Source média » change avec le partage */
  b.disabled=false;domeLoad()};
setInterval(()=>{if(cur&&live()&&!document.hidden)domeLoad()},2000);

/* ── Voyant « À l'antenne » : OBS affiche cette caméra → pastille rouge, badge, et verrouillage automatique (levé tout seul quand elle quitte l'antenne) ── */
function airApply(){
  for(const id of[...airOver])if(!AIR.has(id))airOver.delete(id);
  for(const b of $('cm-list').children)b.classList.toggle('air',AIR.has(b.dataset.id));
  const on=!!(cur&&AIR.has(cur.id));
  $('cm-airbadge').hidden=!on;document.querySelector('#cm-main .frame').classList.toggle('air',on);
  if(on&&autoLock&&!locked&&!airOver.has(cur.id)){setLock(true,true);autoLocked=true}
  else if(!on&&autoLocked&&locked){autoLocked=false;setLock(false,true)}
  paintLock()}
function airSet(j){const n=new Set((j&&j.available?j.domes||[]:[]).filter(d=>d.onair).map(d=>d.id));
  if(n.size!==AIR.size||[...n].some(x=>!AIR.has(x))){AIR=n;airApply()}}

/* ── Orientation : manette proportionnelle, départs et arrêts progressifs, impulsions (clic, molette, pincement) ── */
let chain=Promise.resolve(),epoch=0,cmdErr='',pend=0,pos=null,posFail=0;
const SAFE=new Set(['stop','status','presets','tour-get','tour-stop']);
const allowed=b=>!locked||SAFE.has(b.action)||(b.action==='goto'&&lockPos);   /* en mode direct : seuls STOP, la lecture et (au choix) les positions passent */
function unmark(){if(lastGoto!=null){lastGoto=null;paintActive()}}
const cmdFail=e=>{cmdErr=e.message;if(live())$('cm-info').textContent='Commande refusée : '+e.message};
const ptz=(b)=>{const id=cur&&cur.id;if(!id||!allowed(b))return Promise.resolve();
  if(b.action==='move'||b.action==='pulse'||b.action==='home')unmark();
  /* STOP part tout de suite, sans attendre un ordre en cours ; les mouvements encore en attente sont annulés */
  if(b.action==='stop'){epoch++;const p=api('POST',A+'/'+id+'/ptz',b).catch(cmdFail);chain=Promise.all([chain,p]).then(()=>{});return p}
  const ep=epoch,moves=b.action==='move'||b.action==='pulse';
  pend++;
  chain=chain.then(()=>moves&&ep!==epoch?null:api('POST',A+'/'+id+'/ptz',b)).catch(cmdFail).finally(()=>{pend--});
  return chain};
/* Le « conducteur » rapproche la vitesse envoyée de la vitesse voulue (≈ 0,3 s) : pas de à-coup à l'image. Un seul ordre en vol à la fois : jamais de file d'attente. */
/* Plus on est zoomé, plus la manette ralentit (zoom 0 → 100 %, zoom 50 % → 33 %, plein zoom → 20 %, jamais moins de 15 %). Ne touche pas au zoom lui-même. */
const zoomK=()=>adapt&&pos?Math.max(.15,1/(1+4*Math.max(0,Math.min(1,pos.zoom||0)))):1;
/* mouvements limités : le départ est aussi deux fois plus progressif (c'est au démarrage que les moteurs demandent le plus de courant) */
const drive={t:[0,0,0],c:[0,0,0],timer:null,last:0,sent:[0,0,0],moving:false};
let joyV={x:0,y:0},kx=0,ky=0,kz=0,zv=0,ax=0,ay=0,arrId=null;   /* ax, ay : flèche de la manette tenue appuyée */
function driveSet(x,y,z){drive.t=[x,y,z];if(!drive.timer)drive.timer=setInterval(driveTick,90)}
function driveTick(){
  const t=drive.t,c=drive.c;
  for(let i=0;i<3;i++){const d=t[i]-c[i];c[i]=Math.abs(d)<.04?t[i]:c[i]+d*(t[i]===0?.6:curPow().limit?.18:.4)}
  const k=zoomK(),v=[c[0]*speed*k,c[1]*speed*k,c[2]];
  if(v.every(n=>Math.abs(n)<.02)&&t.every(n=>n===0)){c.fill(0);clearInterval(drive.timer);drive.timer=null;if(drive.moving){drive.moving=false;ptz({action:'stop'})}return}
  if(pend>0)return;
  if(v.some((n,i)=>Math.abs(n-drive.sent[i])>.03)||Date.now()-drive.last>700){drive.sent=v;drive.last=Date.now();drive.moving=true;ptz({action:'move',x:+v[0].toFixed(3),y:+v[1].toFixed(3),z:+v[2].toFixed(3)})}
}
function apply(){if(!ptzOk||!cur||locked)return;const x=joyV.x||kx||ax,y=joyV.y||ky||ay,z=zv||kz;if(!x&&!y&&!z&&!drive.timer)return;driveSet(x,y,z)}
/* Arrêt immédiat (changement d'onglet, de caméra, perte du focus, ordre de position…) */
function halt(){
  clearInterval(drive.timer);drive.timer=null;drive.t=[0,0,0];drive.c=[0,0,0];drive.sent=[0,0,0];
  joyReset();zv=0;kx=ky=kz=0;pressed.clear();for(const b of document.querySelectorAll('.zoom button.on'))b.classList.remove('on');
  if(drive.moving){drive.moving=false;ptz({action:'stop'})}}
/* Manette */
const joy=$('joy'),knob=$('joy-knob');let joyId=null;
function joyReset(){joyId=null;joyV={x:0,y:0};knob.style.transform='';joy.classList.remove('on');arrId=null;ax=ay=0;for(const a of joy.querySelectorAll('.ja.on'))a.classList.remove('on')}
function joyPos(e){
  const r=joy.getBoundingClientRect(),R=r.width/2;let dx=(e.clientX-r.left-R)/R,dy=(e.clientY-r.top-R)/R;const m=Math.hypot(dx,dy);if(m>1){dx/=m;dy/=m}
  knob.style.transform='translate('+(dx*R*.62)+'px,'+(dy*R*.62)+'px)';
  const mm=Math.min(1,m),dead=.12;
  if(mm<dead)joyV={x:0,y:0};
  else{const g=Math.pow((mm-dead)/(1-dead),1.6),n=Math.hypot(dx,dy)||1;joyV={x:dx/n*g,y:-dy/n*g}}   /* courbe : précis au centre, rapide au bord */
  apply()}
/* Deux gestes distincts : on SAISIT LE ROND au centre (il suit alors le doigt, vitesse proportionnelle à la distance) ;
   on APPUIE SUR UNE FLÈCHE (en dehors du rond) : seule la flèche s'allume, le rond reste à sa place et la caméra part à la vitesse choisie (Lent/Normal/Rapide). */
const ARR={u:'.up',d:'.dn',l:'.lf',r:'.rt'};
function arrowAt(e){const k=knob.getBoundingClientRect(),r=k.width/2,dx=e.clientX-k.left-r,dy=e.clientY-k.top-r;if(Math.hypot(dx,dy)<=r*1.15)return null;return Math.abs(dx)>Math.abs(dy)?(dx>0?'r':'l'):(dy>0?'d':'u')}
function arrowSet(d){ax=d==='r'?1:d==='l'?-1:0;ay=d==='u'?1:d==='d'?-1:0;for(const k in ARR)joy.querySelector(ARR[k]).classList.toggle('on',k===d);apply()}
joy.addEventListener('pointerdown',e=>{if(!ptzOk||!cur||locked)return;e.preventDefault();joy.setPointerCapture(e.pointerId);
  const d=arrowAt(e);if(d){arrId=e.pointerId;arrowSet(d);return}
  joyId=e.pointerId;joy.classList.add('on');joyPos(e)});
joy.addEventListener('pointermove',e=>{if(e.pointerId===joyId)joyPos(e);else if(e.pointerId===arrId)arrowSet(arrowAt(e))});
for(const ev of ['pointerup','pointercancel','lostpointercapture'])joy.addEventListener(ev,e=>{
  if(e.pointerId===arrId){arrId=null;arrowSet(null);return}
  if(e.pointerId!==joyId)return;joyReset();apply()});
/* Zoom (maintenu) */
for(const b of document.querySelectorAll('.zoom button[data-d]')){
  b.addEventListener('pointerdown',e=>{e.preventDefault();if(locked)return;b.setPointerCapture(e.pointerId);zv=+b.dataset.d.split(',')[2];b.classList.add('on');apply()});
  for(const ev of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(ev,()=>{if(!b.classList.contains('on'))return;zv=0;b.classList.remove('on');apply();setTimeout(pollPos,300)});   /* lit vite le nouveau zoom pour ajuster la vitesse */
}
$('cm-home').onclick=()=>{halt();ptz({action:'home'})};
$('cm-stop').onclick=async()=>{halt();await ptz({action:'stop'});refreshTour()};
window.addEventListener('blur',halt);
/* Clavier : plusieurs touches ensemble (diagonales) */
const pressed=new Set(),KEYS={ArrowUp:'u',ArrowDown:'d',ArrowLeft:'l',ArrowRight:'r','+':'z','=':'z','-':'w','_':'w'};
const keyVec=()=>{kx=(pressed.has('r')?1:0)-(pressed.has('l')?1:0);ky=(pressed.has('u')?1:0)-(pressed.has('d')?1:0);kz=(pressed.has('z')?1:0)-(pressed.has('w')?1:0);apply()};
document.addEventListener('keydown',e=>{
  if(!live()||$('cm-form').open||$('askdlg').open||e.ctrlKey||e.metaKey||e.altKey)return;
  const a=document.activeElement;if(a&&(/^(TEXTAREA|SELECT)$/.test(a.tagName)||(a.tagName==='INPUT'&&/^(text|password|number|search|range)$/.test(a.type))))return;
  if(e.key==='Escape'){e.preventDefault();$('cm-stop').click();return}   /* STOP, même en mode direct */
  if(/^[1-9]$/.test(e.key)){e.preventDefault();if(!e.repeat)gotoPreset(PRES[+e.key-1]);return}
  if(e.key==='PageDown'||e.key==='PageUp'){e.preventDefault();if(!e.repeat)stepPreset(e.key==='PageDown'?1:-1);return}
  const k=KEYS[e.key];if(!k)return;e.preventDefault();if(e.repeat||!ptzOk||!cur||locked)return;pressed.add(k);keyVec()});
document.addEventListener('keyup',e=>{const k=KEYS[e.key];if(k&&pressed.delete(k))keyVec()});
/* Image : un clic recentre la caméra (impulsion proportionnelle à la distance, plus courte quand on est zoomé) ; molette et pincement = zoom.
   Les constantes .8 et 300/400 se règlent ici si une caméra réagit trop ou pas assez. */
const frame=document.querySelector('#cm-main .frame'),fp=new Map();let pd=0,pinchT=0,wheelT=0;
const dist=()=>{const [a,b]=[...fp.values()];return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)};
frame.addEventListener('click',e=>{
  if(!ptzOk||!cur||locked||Date.now()-pinchT<600||!$('cm-msg').hidden)return;
  const r=frame.getBoundingClientRect(),dx=((e.clientX-r.left)/r.width-.5)*2,dy=-((e.clientY-r.top)/r.height-.5)*2;
  if(Math.hypot(dx,dy)<.08)return;
  halt();const d=el('i',{className:'ping'});d.style.left=(e.clientX-r.left)+'px';d.style.top=(e.clientY-r.top)+'px';frame.append(d);setTimeout(()=>d.remove(),700);
  const k=1/(1+3*(pos?pos.zoom:0));
  ptz({action:'pulse',x:+(dx*.8*k).toFixed(3),y:+(dy*.8*k).toFixed(3),z:0,ms:Math.round(300+Math.max(Math.abs(dx),Math.abs(dy))*400)})});
frame.addEventListener('wheel',e=>{if(!ptzOk||!cur||tab!=='cam'||locked)return;e.preventDefault();const n=Date.now();if(n-wheelT<140)return;wheelT=n;halt();ptz({action:'pulse',x:0,y:0,z:e.deltaY<0?.6:-.6,ms:200})},{passive:false});
frame.addEventListener('pointerdown',e=>{fp.set(e.pointerId,e);if(fp.size===2)pd=dist()});
frame.addEventListener('pointermove',e=>{if(!fp.has(e.pointerId))return;fp.set(e.pointerId,e);
  if(fp.size===2&&ptzOk&&cur&&!locked){const d=dist();if(Math.abs(d-pd)>24){pinchT=Date.now();ptz({action:'pulse',x:0,y:0,z:d>pd?.6:-.6,ms:200});pd=d}}});
for(const ev of ['pointerup','pointercancel','pointerleave'])frame.addEventListener(ev,e=>{fp.delete(e.pointerId)});
/* Position actuelle (lue dans la caméra ; masquée si elle ne la donne pas) */
async function pollPos(){
  if(!cur||!live()||document.hidden||!ptzOk||posFail>=3)return;const id=cur.id;
  try{const d=await api('POST',A+'/'+id+'/ptz',{action:'status'});if(!cur||cur.id!==id)return;pos=d.pos;posFail=0;
    const pc=n=>Math.round(n*100)+' %';$('cm-pos').hidden=false;$('cm-pos').textContent='Horizontal '+pc(pos.pan)+' · Vertical '+pc(pos.tilt)+' · Zoom '+pc(pos.zoom)+(zoomK()<.97?' · Manette à '+pc(zoomK()):'')}
  catch{if(++posFail>=3){$('cm-pos').hidden=true;pos=null}}}
setInterval(pollPos,1500);
/* Vitesse (vaut pour la manette et pour les déplacements vers une position) */
function paintSpeed(){for(const b of $('cm-speed').children)b.setAttribute('aria-pressed',+b.dataset.s===speed)}
$('cm-speed').onclick=e=>{const b=e.target.closest('button');if(!b)return;speed=+b.dataset.s;store.set('ptz-speed',speed);paintSpeed()};
if(![.2,.5,1].includes(speed))speed=.5;paintSpeed();

/* ── Positions mémorisées : aller, renommer, ranger, supprimer ── */
let PRES=[],TOUR={steps:[],dwell:20,running:false,i:-1,error:''},editMode=false;
async function loadPresets(){
  const id=cur.id;$('cm-pres').textContent='';
  try{const d=await api('POST',A+'/'+id+'/ptz',{action:'presets'});if(!cur||cur.id!==id)return;draw(d)}
  catch(e){PRES=[];TOUR={steps:[],dwell:20,running:false,i:-1,error:''};$('cm-pres').append(el('span',{className:'hint'},'Positions indisponibles : '+e.message));drawTour()}
}
function draw(d){if(d.presets)PRES=d.presets;if(d.tour)TOUR=d.tour;drawPresets();drawTour()}
const act=async(b)=>{if(locked)return;try{draw(await api('POST',A+'/'+cur.id+'/ptz',b))}catch(e){alert(e.message)}};
function gotoPreset(p){
  if(!p||!ptzOk||!cur||(locked&&!lockPos))return;
  halt();lastGoto=p.token;paintActive();ptz({action:'goto',token:p.token,speed})}
function stepPreset(d){
  if(!PRES.length)return;const i=PRES.findIndex(p=>p.token===lastGoto);
  gotoPreset(PRES[i<0?(d>0?0:PRES.length-1):Math.max(0,Math.min(PRES.length-1,i+d))])}
/* Repère « ACTIVE » sur la dernière position envoyée (effacé dès qu'on bouge la caméra à la main) */
function paintActive(){
  for(const w of $('cm-pres').children){const on=!!w.dataset.t&&w.dataset.t===lastGoto;w.classList.toggle('cur',on);
    const th=w.querySelector&&w.querySelector('.th');if(!th)continue;let b=th.querySelector('.live');
    if(on&&!b)th.append(el('span',{className:'live'},'ACTIVE'));else if(!on&&b)b.remove()}}
async function resave(p){
  if(locked)return;halt();
  try{await chain;draw(await api('POST',A+'/'+cur.id+'/ptz',{action:'resave',token:p.token,withSet:$('cm-pset').checked}))}
  catch(e){alert('Impossible de mettre à jour la position : '+e.message)}}
function drawPresets(){
  const box=$('cm-pres');box.textContent='';box.classList.toggle('edit',editMode);
  if(!PRES.length)box.append(el('span',{className:'hint',style:'margin:0'},'Aucune position mémorisée.'));
  PRES.forEach((p,i)=>{
    const w=el('div',{className:'pc'}),sset=p.set?[p.set.brightness!=null?'luminosité '+Math.round(p.set.brightness):'',p.set.focus==='AUTO'?'mise au point automatique':p.set.focus==='MANUAL'?'mise au point manuelle':''].filter(Boolean).join(', '):'';
    const g=el('button',{type:'button',className:'g',title:p.name+(i<9?' — touche '+(i+1):'')+(sset?' — réglages mémorisés : '+sset:'')});
    w.dataset.t=p.token;g.disabled=!ptzOk||(locked&&!lockPos);
    const th=el('span',{className:'th'});
    if(p.thumb){const im=el('img',{alt:'',loading:'lazy',src:A+'/'+cur.id+'/thumb/'+encodeURIComponent(p.token)+'?v='+p.thumb});im.onerror=()=>{im.remove();th.prepend(ic('cam'))};th.append(im)}
    else th.append(ic('cam'));
    if(i<9)th.append(el('span',{className:'k'},String(i+1)));
    if(p.set)th.append(el('span',{className:'s',title:'Réglages mémorisés : '+sset},ic('sun')));
    g.append(th,el('span',{className:'n'},p.name));
    g.onclick=()=>gotoPreset(p);
    w.append(g);
    if(editMode){
      const em=el('div',{className:'em'});
      const mk=(t,title,fn,dis)=>{const b=el('button',{type:'button',title,'aria-label':title});b.append(t);b.disabled=!!dis||locked;b.onclick=fn;return b};
      const swap=d=>{const a=PRES.map(x=>x.token);[a[i],a[i+d]]=[a[i+d],a[i]];act({action:'order',tokens:a})};
      em.append(mk(ic('edit'),'Renommer',async()=>{const id=cur.id,n=await ask('Nouveau nom de la position',p.name);if(n&&n!==p.name&&cur&&cur.id===id)act({action:'rename',token:p.token,name:n})}),
        mk(ic('up'),'Monter',()=>swap(-1),i===0),mk(ic('down'),'Descendre',()=>swap(1),i===PRES.length-1),
        mk(ic('cam'),'Mettre à jour avec le cadrage actuel (position, photo, réglages)',()=>{if(confirm('Remplacer la position « '+p.name+' » par le cadrage actuel de la caméra ?'))resave(p)}),
        Object.assign(mk(ic('trash'),'Supprimer cette position',()=>{if(confirm('Supprimer la position « '+p.name+' » ?'))act({action:'remove',token:p.token})}),{className:'rm'}));
      w.append(em)}
    box.append(w)});
  paintActive()
}
$('cm-pedit').onclick=()=>{editMode=!editMode;$('cm-pedit').setAttribute('aria-pressed',editMode);lab($('cm-pedit'),editMode?'check':'edit',editMode?'Terminé':'Modifier');drawPresets()};
$('cm-psave').onclick=async()=>{
  const name=$('cm-pname').value.trim();if(!name){$('cm-pname').focus();return}
  if(locked)return;halt();const b=$('cm-psave');b.disabled=true;b.textContent='Mémorisation…';
  try{await chain;draw(await api('POST',A+'/'+cur.id+'/ptz',{action:'save',name,withSet:$('cm-pset').checked}));$('cm-pname').value=''}
  catch(e){alert('Impossible de mémoriser la position : '+e.message)}
  lab(b,'cam','Mémoriser ici');b.disabled=!ptzOk||locked};
$('cm-pname').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('cm-psave').click()}});

/* ── Ronde automatique : visite les positions cochées, dans l'ordre de la liste ── */
function drawTour(){
  if(TOUR.running&&TOUR.i>=0&&TOUR.steps[TOUR.i]&&TOUR.steps[TOUR.i]!==lastGoto){lastGoto=TOUR.steps[TOUR.i];paintActive()}
  const box=$('cm-tsteps');box.textContent='';
  if(!PRES.length)box.append(el('span',{className:'hint',style:'margin:0'},'Mémorisez d\'abord au moins deux positions.'));
  for(const p of PRES){
    const on=TOUR.steps.includes(p.token),l=el('label',{className:on?'in':''}),c=el('input',{type:'checkbox'});c.checked=on;c.disabled=!ptzOk||locked;
    c.onchange=()=>saveTour();l.append(c,document.createTextNode(p.name));l.dataset.t=p.token;box.append(l)}
  if(document.activeElement!==$('cm-tdwell'))$('cm-tdwell').value=TOUR.dwell;
  const n=TOUR.steps.length,b=$('cm-tgo');lab(b,TOUR.running?'stop':'play',TOUR.running?'Arrêter la ronde':'Démarrer la ronde');b.className='btn'+(TOUR.running?' dng':'');
  const nm=t=>(PRES.find(p=>p.token===t)||{}).name||'?';
  $('cm-tst').textContent=TOUR.error&&!TOUR.running?'La ronde s\'est arrêtée : '+TOUR.error:
    TOUR.running?'Ronde en cours — position « '+nm(TOUR.steps[TOUR.i])+' » ('+(TOUR.i+1)+'/'+n+'). « Arrêter » ou STOP pour reprendre la main ; un déplacement manuel l\'arrête aussi.':
    n<2?'Cochez au moins deux positions.':'La caméra ira d\'une position à l\'autre, en douceur, en restant '+TOUR.dwell+' s sur chacune.';
}
async function saveTour(){
  const steps=[...$('cm-tsteps').querySelectorAll('label')].filter(l=>l.firstChild.checked).map(l=>l.dataset.t);
  try{const d=await api('POST',A+'/'+cur.id+'/ptz',{action:'tour-set',steps,dwell:+$('cm-tdwell').value||20});TOUR=d.tour;drawTour()}catch(e){$('cm-tst').textContent=e.message}}
$('cm-tdwell').onchange=saveTour;
$('cm-tgo').onclick=async()=>{
  if(locked&&!TOUR.running)return;
  const b=$('cm-tgo');b.disabled=true;
  try{if(TOUR.running)TOUR=(await api('POST',A+'/'+cur.id+'/ptz',{action:'tour-stop'})).tour;
    else{halt();await saveTour();TOUR=(await api('POST',A+'/'+cur.id+'/ptz',{action:'tour-start'})).tour}}
  catch(e){$('cm-tst').textContent=e.message}
  b.disabled=!ptzOk;drawTour()};
async function refreshTour(){if(!cur)return;try{TOUR=(await api('POST',A+'/'+cur.id+'/ptz',{action:'tour-get'})).tour;drawTour()}catch{}}
setInterval(()=>{if(cur&&live()&&!document.hidden&&TOUR.running)refreshTour()},2000);

/* ── Image : mise au point (maintenue), mise au point automatique, luminosité ── */
const imgApi=b=>locked&&b.action!=='get'?Promise.reject(new Error('Mode direct : réglages de l\'image verrouillés.')):api('POST',A+'/'+cur.id+'/image',b);
const imsg=t=>{$('cm-imsg').textContent=t||''};
async function loadImage(){
  const id=cur.id;imsg('');$('cm-imgp').hidden=false;$('cm-brw').hidden=true;
  try{const d=(await imgApi({action:'get'})).image;if(!cur||cur.id!==id)return;
    const br=d.brightness;if(br&&br.min!=null){const r=$('cm-br');r.min=br.min;r.max=br.max;r.step=(br.max-br.min)>20?1:(br.max-br.min)/100;r.value=br.v;$('cm-brv').textContent=Math.round(br.v);$('cm-brw').hidden=false}
    imsg(d.focusMode==='AUTO'?'Mise au point : automatique.':d.focusMode==='MANUAL'?'Mise au point : manuelle.':'')}
  catch(e){if(cur&&cur.id===id)imsg(e.message)}}
let focusT=null;
const focusStop=()=>{if(focusT==null)return;clearInterval(focusT);focusT=null;imgApi({action:'focus',dir:0}).catch(()=>{})};
for(const b of document.querySelectorAll('#cm-focus button')){
  b.addEventListener('pointerdown',e=>{e.preventDefault();b.setPointerCapture(e.pointerId);b.classList.add('on');const d=+b.dataset.f,go=()=>imgApi({action:'focus',dir:d}).catch(er=>{imsg(er.message);focusStop()});go();focusT=setInterval(go,700);imsg('Mise au point manuelle.')});
  for(const ev of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(ev,()=>{b.classList.remove('on');focusStop()});
}
$('cm-af').onclick=async()=>{try{await imgApi({action:'autofocus'});imsg('Mise au point : automatique.')}catch(e){imsg(e.message)}};
let brT=null;
$('cm-br').oninput=()=>{const v=+$('cm-br').value;$('cm-brv').textContent=Math.round(v);clearTimeout(brT);brT=setTimeout(()=>imgApi({action:'brightness',v}).catch(e=>imsg(e.message)),250)};

/* ── Mode direct : verrouille tout ce qui pourrait bouger la caméra par erreur ── */
const LOCK_SEL='#cm-ptz button:not(#cm-stop):not(#cm-lock):not(#cm-powok),#cm-psave,#cm-pname,#cm-pset,#cm-pedit,#cm-tour input,#cm-imgp button,#cm-imgp input';
function lockDisable(){
  for(const b of document.querySelectorAll(LOCK_SEL))b.disabled=true;
  joy.classList.add('off');
  for(const b of document.querySelectorAll('#cm-pres .g'))b.disabled=!ptzOk||!lockPos}
function paintLock(){
  const L=locked,b=$('cm-lock');b.setAttribute('aria-pressed',L);b.textContent='';b.append(ic(L?'unlock':'lock'),L?'Déverrouiller':'Mode direct');
  $('cm-lockbar').hidden=!L;$('cm-lockbadge').hidden=!L;$('cm-ptz').classList.toggle('locked',L);
  $('cm-lockbar').textContent=(cur&&AIR.has(cur.id)?'À L\'ANTENNE — ':'MODE DIRECT — ')+'manette, zoom, clic sur l\'image et réglages verrouillés. '+(lockPos?'Les positions (touches 1 à 9) restent actives. ':'Les positions sont verrouillées aussi. ')+'STOP (ou Échap) reste actif.'}
function setLock(on,auto){
  if(on===locked)return;
  const air=cur&&AIR.has(cur.id);
  if(!on&&!auto&&!confirm(air?'Cette caméra est À L\'ANTENNE.\nDéverrouiller les commandes ? Un geste involontaire serait vu en direct.':'Déverrouiller les commandes de la caméra ?\nUn geste involontaire pourrait alors bouger l\'image à l\'antenne.'))return;
  if(!auto){autoLocked=false;if(!on&&air)airOver.add(cur.id)}
  halt();locked=on;if(!auto)store.set('ptz-lock',on?'1':'0');
  if(on){editMode=false;$('cm-pedit').setAttribute('aria-pressed',false);lab($('cm-pedit'),'edit','Modifier')}
  else{setPtz(ptzOk);for(const b of document.querySelectorAll('#cm-pset,#cm-imgp button,#cm-imgp input'))b.disabled=false}
  paintLock();drawPresets();drawTour();if(on)lockDisable()}
$('cm-lock').onclick=()=>setLock(!locked);
$('cm-adapt').checked=adapt;$('cm-adapt').onchange=()=>{adapt=$('cm-adapt').checked;store.set('ptz-adapt',adapt?'1':'0')};
$('cm-autolock').checked=autoLock;$('cm-autolock').onchange=()=>{autoLock=$('cm-autolock').checked;store.set('ptz-autolock',autoLock?'1':'0');if(!autoLock&&autoLocked){autoLocked=false;setLock(false,true)}else airApply()};
$('cm-lockpos').checked=lockPos;$('cm-lockpos').onchange=()=>{lockPos=$('cm-lockpos').checked;store.set('ptz-lockpos',lockPos?'1':'0');paintLock();if(locked)lockDisable()};
paintLock();if(locked){$('cm-pedit').disabled=true}

/* ── Formulaire d'ajout / de modification ── */
const dlg=$('cm-form');let editing=null;
const res=(t,c)=>{const r=$('f-res');r.hidden=!t;r.textContent=t||'';r.className='res '+(c||'')};
function openForm(c){
  editing=c||null;res('');$('cm-ft').textContent=c?'Réglages de la caméra':'Ajouter une caméra';
  $('f-name').value=c?c.name:'';$('f-host').value=c?c.host:'';$('f-port').value=c?c.port:80;$('f-user').value=c?c.user:'';
  $('f-pass').value='';$('f-pass').placeholder=c&&c.hasPass?'(inchangé)':'';$('f-rtsp').value=c?c.rtsp:'';for(const k of['v','a','w'])$('f-p'+k).value=c&&c.psu&&c.psu[k]||'';
  $('f-del').hidden=!c;dlg.showModal();$('f-host').focus();
}
const body=()=>({name:$('f-name').value,host:$('f-host').value.trim(),port:+$('f-port').value||80,user:$('f-user').value,pass:$('f-pass').value,rtsp:$('f-rtsp').value.trim(),psu:{v:$('f-pv').value,a:$('f-pa').value,w:$('f-pw').value}});
$('cm-add').onclick=()=>openForm();
$('cm-edit').onclick=()=>cur&&openForm(cur);
$('f-cancel').onclick=()=>dlg.close();
$('f-test').onclick=async()=>{
  const b=$('f-test');b.disabled=true;res('Recherche de la caméra…');
  try{const d=await api('POST',A+'/probe',{...body(),id:editing&&editing.id,autoport:true});
    if(d.port!==(+$('f-port').value||80)){$('f-port').value=d.port}
    const i=d.info||{};
    if(d.auto)res('Caméra trouvée : l\'adresse vidéo a été trouvée automatiquement'+(d.enc?' (flux '+d.enc+')':'')+'. Image seulement : cette caméra n\'a pas de rotation PTZ par ONVIF.'+(d.rtsp?' Adresse pour OBS : '+d.rtsp:''),'ok');
    else res('Connexion réussie'+(i.model?' : '+[i.manufacturer,i.model].filter(Boolean).join(' '):'')+' ('+d.resolution+(d.ptz?', rotation PTZ disponible':', sans rotation PTZ')+').'+(d.rtsp?' Adresse pour OBS : '+d.rtsp:''),'ok')}
  catch(e){res(e.message+(/refusé|introuvable|délai|Connexion|Réglages|demande un nom|ne répond/.test(e.message)?'':' Vérifiez l\'adresse, le port et l\'identifiant.'),'bad')}
  b.disabled=false};
$('cm-f').onsubmit=async e=>{
  e.preventDefault();const b=$('f-ok');b.disabled=true;
  try{const d=editing?await api('PUT',A+'/'+editing.id,body()):await api('POST',A,body());
    store.set('ptz-cam',d.camera.id);dlg.close();cur=null;await load()}
  catch(err){res(err.message,'bad')}
  b.disabled=false};
$('f-del').onclick=async()=>{
  if(!editing||!confirm('Supprimer la caméra « '+editing.name+' » de TPR Live ?'))return;
  try{await api('DELETE',A+'/'+editing.id);dlg.close();cur=null;stopImg();await load()}catch(err){res(err.message,'bad')}};

/* ── Recherche des caméras du réseau (switch PoE) : le PC les trouve, on touche « Ajouter » ── */
const sb=$('cm-scan'),fd=$('cm-found'),fl=$('cm-found-l'),fh=$('cm-found-h'),ft=$('cm-found-t');
$('cm-found-x').onclick=()=>{fd.hidden=true};
function foundRow(c){
  const row=el('div',{className:'cm-row'}),txt=el('div'),name=c.hardware||c.name||'';
  txt.append(el('b',null,c.ip+(name?' · '+name:'')));
  txt.append(el('small',null,(c.kind==='onvif'?'Caméra ONVIF : image et rotation PTZ possibles':'Image seulement (flux RTSP) : rotation PTZ non détectée')+(c.port&&c.port!==80?' · port '+c.port:'')));
  if(c.reachable===false)txt.append(el('small',{className:'warn'},'Pas dans le même réseau que ce PC : '+(c.fix?'réglez la carte réseau Ethernet du PC sur l\'adresse fixe '+c.fix.ip+' (masque '+c.fix.mask+'), puis relancez la recherche.':'relancez la recherche après avoir réglé la carte réseau du PC.')));
  row.append(txt);
  const b=el('button',{type:'button',className:'btn'+(c.known?' sec2':'')},c.known?'Déjà ajoutée':'Ajouter');
  b.disabled=!!c.known||c.reachable===false;
  b.onclick=()=>{openForm();$('f-name').value=name?name.slice(0,60):'Caméra '+c.ip;$('f-host').value=c.ip;$('f-port').value=c.port||80;$('f-user').focus()};
  row.append(b);return row}
function foundShow(d){
  const f=d.found||[],nets=(d.ifaces||[]).map(i=>i.name+' ('+i.address+')');fl.textContent='';
  const ll=(d.ifaces||[]).some(i=>/^169\.254\./.test(i.address));
  if(f.length){
    const n=f.filter(c=>!c.known).length;
    ft.textContent=f.length+(f.length>1?' caméras trouvées':' caméra trouvée');
    fh.textContent=n?'Touchez « Ajouter », puis saisissez le nom d\'utilisateur et le mot de passe de la caméra.':'Toutes ces caméras sont déjà dans la liste.';
    for(const c of f)fl.append(foundRow(c))}
  else{
    ft.textContent='Aucune caméra trouvée';
    fh.textContent=(nets.length?'Réseaux explorés : '+nets.join(', ')+'. ':'Ce PC n\'est relié à aucun réseau local (câble ou Wi-Fi). ')
      +'Vérifiez que les caméras sont alimentées (voyant allumé sur le switch PoE) et que le switch est bien relié à ce PC par un câble réseau.'
      +(ll?' La carte réseau du PC est en 169.254.x.x : le switch n\'a pas de serveur d\'adresses. Réglez-la sur une adresse fixe du réseau des caméras (par exemple 192.168.1.10, masque 255.255.255.0), puis relancez la recherche.':'')}}
sb.onclick=async()=>{
  sb.disabled=true;sb.textContent='Recherche en cours… (jusqu\'à 12 s)';fd.hidden=false;fl.textContent='';ft.textContent='Recherche…';fh.textContent='TPR Live interroge le réseau des caméras. Ne débranchez rien.';
  try{foundShow(await api('POST',A+'/discover'))}
  catch(e){ft.textContent='Recherche impossible';fh.textContent=e.message}
  sb.disabled=false;lab(sb,'search','Rechercher les caméras du réseau')};

/* ── Pont avec l'onglet Studio (studio.js) : liste des caméras, et ouverture / fermeture du panneau d'orientation sous l'Aperçu ── */
window.tprPtz={
  cams:async()=>{if(!cams.length){try{cams=await api('GET',A)}catch{cams=[]}}return cams.slice()},
  attach:id=>{const c=cams.find(x=>x.id===id);if(!c)return false;ST=true;if(!cur||cur.id!==c.id)select(c.id);return true},
  detach:()=>{if(!ST)return;ST=false;halt()}
};
})();

/* Vidéo de l'aigle : jouée seulement tant que le message d'attente est affiché (économise le processeur du PC une fois l'image là) */
(()=>{const g=i=>document.getElementById(i),m=g('cm-msg'),w=g('cm-wait');if(!m||!w)return;
  const sync=()=>{if(m.hidden)w.pause();else w.play().catch(()=>{})};
  new MutationObserver(sync).observe(m,{attributes:true,attributeFilter:['hidden']});sync()})();
