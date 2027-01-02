const MSG=require('./msg'),express=require('express'),http=require('http'),https=require('https'),os=require('os'),path=require('path'),fs=require('fs'),crypto=require('crypto');
const {WebSocketServer}=require('ws');
const {isLocalAddr,hostOk,originOk,localRequestOk}=require('./security');
const {createJournal,cleanClientLog,summarize,evaluateDevice,evaluateQuick}=require('./journal');
const {scanPC,fromPhone,mergeNetworks}=require('./wifi');
const hubMod=require('./hub'),upnpMod=require('./upnp'),tunnelMod=require('./tunnel'),precheck=require('./precheck');
const RELAY=new Set(['offer','answer','candidate']);
const NUM=['cam','fps','cfps','mbps','rtt','loss','sec','q','rssi','link','freq','battery','thermal','jitter','buf','dropped','lost','lv','encms','nack','pli','jt','fz','avail','tgt','qp'],
  STR=['res','codec','limit','level','diag','ssid','enc','route','net'],BOOL=['muted','charging','pe','lite'];
/* Ne garde que les champs connus, avec des types simples (les statistiques viennent du réseau) */
const clean=m=>{const o={};
  for(const k of NUM)if(typeof m[k]==='number'&&isFinite(m[k]))o[k]=m[k];
  for(const k of STR)if(typeof m[k]==='string')o[k]=m[k].replace(/[<>&"'`]/g,'').slice(0,200);
  for(const k of BOOL)if(typeof m[k]==='boolean')o[k]=m[k];
  if(o.ssid)o.ssid=o.ssid.slice(0,32);
  o.t=Date.now();return o};
/* Réglages du téléphone modifiables depuis le PC. Valeurs strictement vérifiées : le PC les envoie, le téléphone les revérifie. */
const SETK={q:[480,720,1080],prio:['auto','sharp','fluid'],fluid:['off','on','max'],codec:['auto','h264','vp8'],lite:['auto','on','off'],
  /* ajoutés : mise au point (« center » = au centre puis verrouillée, ordre seulement), grille, niveau, vibration, arrêt protégé, enregistrement de secours */
  focus:['auto','lock','center'],grid:['off','thirds'],level:['off','on'],vib:['on','off'],guard:['on','off'],rec:['off','auto','on']};
const num=(v,a,b)=>typeof v==='number'&&isFinite(v)&&v>=a&&v<=b;
function cleanSet(m){const o={};if(!m||typeof m!=='object')return o;
  if(SETK.q.includes(m.q))o.q=m.q;
  for(const k of['prio','fluid','codec','lite','focus','grid','level','vib','guard','rec'])if(SETK[k].includes(m[k]))o[k]=m[k];
  if(m.exp===null||num(m.exp,-20,20))o.exp=m.exp;   /* luminosité (EV) ; null = automatique */
  if(Number.isInteger(m.mvol)&&m.mvol>=0&&m.mvol<=100)o.mvol=m.mvol;
  for(const k of['muted','torch'])if(typeof m[k]==='boolean')o[k]=m[k];
  if(num(m.zoom,0,100))o.zoom=m.zoom;
  return o}
/* Rapport du téléphone : ses réglages actuels et ce que sa caméra sait faire (flash, plage de zoom) */
function cleanRep(m){const o=cleanSet(m);
  for(const k of['zmin','zmax','zstep'])if(num(m[k],0,1000))o[k]=m[k];
  if(typeof m.ctorch==='boolean')o.ctorch=m.ctorch;
  for(const k of['emin','emax','estep'])if(num(m[k],-100,100))o[k]=m[k];
  for(const k of['cfocus','recok','recon'])if(typeof m[k]==='boolean')o[k]=m[k];
  for(const k of['recsec','recmb'])if(num(m[k],0,1e7))o[k]=m[k];
  if(Number.isInteger(m.feat)&&m.feat>=0&&m.feat<=99)o.feat=m.feat;   /* 2 = le téléphone connaît ces nouveaux réglages ; absent = ancienne application */
  o.t=Date.now();return o}
/* Modèle, mémoire et version de l'application du téléphone. Annoncés à CHAQUE connexion (message « device »), et aussi par le journal (anciennes versions de l'application).
   Avant, le téléphone ne les disait qu'une fois par ouverture de l'application : si le PC redémarrait ensuite, il ne les apprenait jamais (contrôle automatique sans modèle ni mémoire). */
const VER_RE=/^[\w.+-]{1,20}$/;
function mergeDevice(old,m){
  const o={...(old||{})};if(!m||typeof m!=='object')return o;
  if(typeof m.ua==='string')o.ua=m.ua.replace(/[<>&"'`\r\n]/g,'').slice(0,160);
  if(num(m.cores,0,256))o.cores=m.cores;
  if(num(m.ram,0,1024))o.ram=m.ram;
  if(typeof m.v==='string'&&VER_RE.test(m.v))o.v=m.v;
  return o}
const camLabel=k=>k==='main'?'Caméra 1':'Caméra '+String(k).replace(/^cam/,'').replace(/[^0-9a-z]/gi,'');
/* Version de l'application que CE PC propose aux téléphones (apk-version.json, écrit par la compilation Windows) ; vide en développement. Relue au plus une fois par minute. */
function readApkVersion(file){
  try{const j=JSON.parse(fs.readFileSync(file,'utf8'));return /^\d+\.\d+\.\d+$/.test(String(j.version||''))?String(j.version):''}catch{return ''}}
/* Code d'appairage (6 chiffres) : sans lui, n'importe quel appareil du Wi-Fi pourrait se faire passer pour une caméra ou pour OBS.
   Il est créé une fois, enregistré dans le dossier de données du PC et affiché dans la fenêtre TPR Live.
   Désactivable avec la variable d'environnement TPR_NO_PIN=1. Le PC lui-même (127.0.0.1, donc OBS) n'en a pas besoin. */
function loadPin(dir){
  if(process.env.TPR_NO_PIN==='1')return null;
  const f=path.join(dir||process.env.TPR_DATA||path.join(os.homedir(),'.tpr-live'),'pin.txt');
  try{const p=fs.readFileSync(f,'utf8').trim();if(/^\d{6}$/.test(p))return p}catch{}
  const p=String(crypto.randomInt(0,1000000)).padStart(6,'0');
  try{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,p)}catch{}
  return p;
}
let lastCpu=null;
const cpuPct=()=>{const c=os.cpus().reduce((a,x)=>{for(const k in x.times)a.t+=x.times[k];a.i+=x.times.idle;return a},{t:0,i:0});
  let p=0;if(lastCpu){const dt=c.t-lastCpu.t,di=c.i-lastCpu.i;p=dt>0?Math.round(100*(1-di/dt)):0}lastCpu=c;return p};
function createServer(opts={}){
  /* grace : délai avant d'annoncer un départ. Une coupure WebSocket brève (Wi-Fi) ne doit pas casser le flux vidéo. */
  const GRACE=opts.grace??4000;
  /* Journal du direct : actif seulement si un dossier de données est fourni (application PC, ou lancement direct du serveur) */
  const J=opts.dataDir&&opts.journal!==false&&process.env.TPR_NO_JOURNAL!=='1'?createJournal(opts.dataDir):null;
  const jlog=(ev,d,t)=>{if(J)J.log(ev,d,t)};
  jlog('server-start',{node:process.version});
  const PIN=opts.pin||null,fails=new Map();   /* échecs de code par adresse : au-delà de 10, blocage d'une minute */
  let apkAt=0,apkV='';
  const apkVer=()=>{if(opts.apkVersion!==undefined)return opts.apkVersion;if(Date.now()-apkAt>60000){apkAt=Date.now();apkV=readApkVersion(path.join(__dirname,'public','apk-version.json'))}return apkV};
  const app=express();
  app.disable('x-powered-by');
  app.use((q,r,n)=>{r.set({'X-Content-Type-Options':'nosniff','X-Frame-Options':'SAMEORIGIN','Referrer-Policy':'no-referrer'});n()});
  /* Toute l'API est réservée au PC : refus AVANT de lire la demande (vaut aussi pour les routes ajoutées plus tard) */
  app.use('/api',(q,r,n)=>localRequestOk(q)?n():r.status(403).json({ok:false,error:'Réservé au PC qui exécute TPR Live.'}));
  /* Le téléphone (origine http://localhost dans l'APK) doit pouvoir lire la version de l'APK proposée par le PC */
  app.get('/apk-version.json',(q,r,n)=>{r.set({'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'});n()});
  /* Caméras IP (dômes PTZ) : commande ONVIF + image dans la fenêtre du PC (réservé à 127.0.0.1) */
  let domeKick=()=>{},localFeed=()=>null;   /* branché plus bas : relit la liste des dômes quand une caméra est ajoutée, modifiée ou supprimée */
  const cams=opts.cameras===false?null:require('./camera').mount(app,express,{dataDir:opts.dataDir,cipher:opts.cipher,discover:opts.discoverCameras,snapshot:opts.snapshotCamera,panne:opts.panneCamera,log:jlog,localFeed:id=>localFeed(id),alimTest:opts.alimTest,onAir:id=>!!(natInfo().domes.find(d=>d.id===id)||{}).onair,onChange:()=>domeKick()});
  /* Nouveau téléphone : adresse courte du QR code « Installer l'application » */
  app.get('/app',(q,r)=>r.sendFile(path.join(__dirname,'public','app.html')));
  app.use(express.static(path.join(__dirname,'public')));
  const srv=http.createServer(app),wss=new WebSocketServer({server:srv,path:'/ws',maxPayload:1<<17,
    /* Refuse les pages d'autres sites (détournement depuis un navigateur du PC) et le DNS rebinding */
    verifyClient:({req})=>{const local=isLocalAddr(req.socket.remoteAddress);
      return originOk(req.headers.origin,req.headers.host,local)&&(!local||hostOk(req.headers.host))}});
  /* ws renvoie ici les erreurs du serveur HTTP (port déjà utilisé…). Sans écouteur, Node lève une exception AVANT que l'application Windows ne soit prévenue : ni fenêtre, ni message. */
  wss.on('error',()=>{});
  const rooms=new Map();
  const live=w=>!!w&&w.readyState===1;
  /* Relais Internet (facultatif) : adresse, secret et « code Internet » enregistrés dans le dossier de données (lecture réservée au PC) */
  const hubFile=opts.dataDir?path.join(opts.dataDir,'hub.json'):null;
  const newCode=()=>{const A='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let c='';for(let i=0;i<12;i++)c+=A[crypto.randomInt(0,A.length)];return c};   /* 12 signes sans I, O, 0, 1 : facile à recopier */
  let hubCfg=null;
  if(opts.hub!==undefined)hubCfg=opts.hub;
  else if(hubFile)try{const c=JSON.parse(fs.readFileSync(hubFile,'utf8'));if(c&&typeof c.url==='string'&&typeof c.secret==='string')hubCfg={url:c.url,secret:c.secret,code:typeof c.code==='string'?c.code:'',own:Number.isInteger(c.own)&&c.own>=1024&&c.own<=65535?c.own:0,upnp:c.upnp===false?false:undefined,tunnel:c.tunnel===true?true:undefined}}catch{}
  let frozen=false;   /* réglages restaurés depuis une sauvegarde : plus rien n'est écrit avant le redémarrage */
  const saveHub=()=>{if(!hubFile||frozen)return;try{if(hubCfg){fs.mkdirSync(path.dirname(hubFile),{recursive:true});fs.writeFileSync(hubFile,JSON.stringify(hubCfg),{mode:0o600})}else fs.rmSync(hubFile,{force:true})}catch{}};
  if(hubCfg&&!hubCfg.code){hubCfg.code=newCode();saveHub()}
  /* Relais intégré : ce PC fait lui-même le relais Internet (rien à installer, secret créé tout seul). Le code vient de relay/hub.js,
     copié à côté du serveur dans l'application Windows (relay-hub.js). */
  const relayMod=(()=>{for(const p of['./relay-hub','../relay/hub'])try{return require(p)}catch{}return null})();
  /* Accès depuis Internet pour le relais intégré : redirection automatique du port sur la box (UPnP, activée par défaut, désactivable) et règle du pare-feu Windows (opts.firewall, fournie par l'application Windows).
     opts.upnp===false ou TPR_NO_UPNP=1 : jamais de recherche de box (tests, installations sans UPnP). */
  const UP=upnpMod.create({log:jlog,...(opts.upnpOpts||{})});
  const upnpAllowed=()=>opts.upnp!==false&&process.env.TPR_NO_UPNP!=='1';
  const upnpOn=()=>upnpAllowed()&&!(hubCfg&&hubCfg.upnp===false);
  /* Tunnel gratuit (box sans adresse publique) : opts.tunnel===false ou TPR_NO_TUNNEL=1 l'interdit ; le choix est retenu dans hub.json */
  const TUN=tunnelMod.create({log:jlog,...(opts.tunnelOpts||{})});
  const tunnelAllowed=()=>opts.tunnel!==false&&process.env.TPR_NO_TUNNEL!=='1';
  let fwState='';
  const openAccess=port=>{
    if(hubCfg&&hubCfg.tunnel&&tunnelAllowed())TUN.start(port);
    if(upnpOn())UP.open(port).catch(()=>{});else UP.close().catch(()=>{});
    if(opts.firewall)Promise.resolve().then(()=>opts.firewall(port)).then(x=>{fwState=typeof x==='string'?x:'ok'},()=>{fwState='error'})};
  let ownRelay=null,ownErr='';
  const stopOwn=()=>{const s=ownRelay;ownRelay=null;if(s)try{s.close()}catch{}UP.close().catch(()=>{});TUN.stop()};
  const startOwn=port=>new Promise(res=>{
    stopOwn();
    if(!relayMod)return res('Le relais intégré n\'est pas disponible dans cette version.');
    let s,done=false;const fin=m=>{if(!done){done=true;res(m)}};
    try{s=relayMod.create({secret:hubCfg.secret})}catch(e){return res('Relais intégré impossible : '+e.message)}
    s.on('error',e=>{if(ownRelay===s)ownRelay=null;ownErr=e.code==='EADDRINUSE'?'Le port '+port+' est déjà utilisé sur ce PC (un autre relais tourne peut-être déjà). Choisissez un autre port ou arrêtez l\'autre relais.':'Relais intégré : '+e.message;fin(ownErr)});
    s.listen(port,'0.0.0.0',()=>{ownRelay=s;fin('');openAccess(port)})});
  const HUB=hubMod.create({wss,log:jlog,WS:opts.hubWS,pingMs:opts.hubPing});
  srv.hub=HUB;
  if(hubCfg&&hubCfg.own)startOwn(hubCfg.own).then(m=>{ownErr=m;HUB.start(hubCfg)});else if(hubCfg)HUB.start(hubCfg);
  const hubInfo=()=>{const {ice,...st}=HUB.status();return {configured:!!hubCfg,url:hubCfg?hubCfg.url:'',code:hubCfg?hubCfg.code:'',own:hubCfg&&hubCfg.own||0,ownError:ownErr,upnp:{available:upnpAllowed(),enabled:upnpOn(),...UP.status()},firewall:opts.firewall?fwState:'unavailable',tunnel:{available:tunnelAllowed(),enabled:!!(hubCfg&&hubCfg.tunnel),...TUN.status()},...st}};   /* sans la liste STUN/TURN : l'écran n'en a pas besoin */
  const localOnly=(q,r)=>localRequestOk(q)||(r.status(403).json({ok:false,error:'Réservé au PC qui exécute TPR Live.'}),false);
  app.get('/api/hub',(q,r)=>{if(localOnly(q,r))r.json({ok:true,...hubInfo()})});
  app.post('/api/hub',express.json({limit:'1kb'}),(q,r)=>{
    if(!localOnly(q,r))return;
    const b=q.body||{},url=typeof b.url==='string'?b.url.trim():'',secret=typeof b.secret==='string'&&b.secret.trim()?b.secret.trim():(hubCfg?hubCfg.secret:'');   /* secret laissé vide : on garde l'ancien */
    if(!hubMod.wsBase(url))return r.status(400).json({ok:false,error:'Adresse du relais invalide (exemple : live.monegliseexemple.org).'});
    if(!/^[\w.+\/=-]{16,200}$/.test(secret))return r.status(400).json({ok:false,error:'Secret du relais invalide (16 caractères au moins : lettres, chiffres, - _ . + / =).'});
    stopOwn();ownErr='';hubCfg={url,secret,code:hubCfg&&hubCfg.code||newCode()};saveHub();HUB.start(hubCfg);jlog('hub-config',{url:url.slice(0,80)});r.json({ok:true,...hubInfo()})});
  app.post('/api/hub/code',(q,r)=>{   /* nouveau code Internet (si l'ancien a été diffusé) : les téléphones devront le ressaisir */
    if(!localOnly(q,r))return;if(!hubCfg)return r.status(400).json({ok:false,error:'Relais non configuré.'});
    hubCfg={...hubCfg,code:newCode()};saveHub();HUB.start(hubCfg);r.json({ok:true,...hubInfo()})});
  app.delete('/api/hub',(q,r)=>{if(!localOnly(q,r))return;stopOwn();ownErr='';hubCfg=null;saveHub();HUB.stop();jlog('hub-config',{url:''});r.json({ok:true,...hubInfo()})});
  /* Relais intégré : un bouton. Le secret est créé ici et ne quitte jamais ce PC. */
  app.post('/api/hub/own',express.json({limit:'1kb'}),async(q,r)=>{
    if(!localOnly(q,r))return;
    const b=q.body||{};
    if(b.on===false){stopOwn();ownErr='';if(hubCfg&&hubCfg.own){hubCfg=null;saveHub();HUB.stop();jlog('hub-config',{url:''})}return r.json({ok:true,...hubInfo()})}
    const port=b.port===undefined?8080:+b.port,sa=srv.address();
    if(!Number.isInteger(port)||port<1024||port>65535||(sa&&port===sa.port))return r.status(400).json({ok:false,error:'Port invalide : choisissez un nombre entre 1024 et 65535, différent de celui de TPR Live.'});
    if(!relayMod)return r.status(501).json({ok:false,error:'Le relais intégré n\'est pas disponible dans cette version.'});
    hubCfg={url:'ws://127.0.0.1:'+port,secret:hubCfg&&hubCfg.own?hubCfg.secret:crypto.randomBytes(24).toString('hex'),code:hubCfg&&hubCfg.code||newCode(),own:port,upnp:hubCfg&&hubCfg.upnp===false?false:undefined,tunnel:hubCfg&&hubCfg.tunnel===true?true:undefined};saveHub();
    HUB.stop();ownErr=await startOwn(port);HUB.start(hubCfg);jlog('hub-config',{url:'relais intégré :'+port});r.json({ok:true,...hubInfo()})});
  /* Redirection automatique du port (UPnP) : on / off / nouvel essai. Réservé au PC, relais intégré seulement. */
  app.post('/api/hub/upnp',express.json({limit:'1kb'}),(q,r)=>{
    if(!localOnly(q,r))return;
    if(!hubCfg||!hubCfg.own)return r.status(400).json({ok:false,error:'Disponible avec le relais intégré (« Activer le relais sur ce PC »).'});
    if(!upnpAllowed())return r.status(501).json({ok:false,error:'UPnP est désactivé dans cette installation.'});
    const on=!(q.body&&q.body.on===false);
    hubCfg={...hubCfg,upnp:on?undefined:false};saveHub();
    if(ownRelay){if(on)UP.open(hubCfg.own).catch(()=>{});else UP.close().catch(()=>{})}
    jlog('hub-config',{upnp:on});r.json({ok:true,...hubInfo()})});
  /* Tunnel gratuit : on / off. Réservé au PC, relais intégré seulement. */
  app.post('/api/hub/tunnel',express.json({limit:'1kb'}),(q,r)=>{
    if(!localOnly(q,r))return;
    if(!hubCfg||!hubCfg.own)return r.status(400).json({ok:false,error:'Disponible avec le relais intégré (« Activer le relais sur ce PC »).'});
    if(!tunnelAllowed())return r.status(501).json({ok:false,error:'Le tunnel est désactivé dans cette installation.'});
    const on=!!(q.body&&q.body.on===true);
    hubCfg={...hubCfg,tunnel:on?true:undefined};saveHub();
    if(ownRelay){if(on)TUN.start(hubCfg.own);else TUN.stop()}
    jlog('hub-config',{tunnel:on});r.json({ok:true,...hubInfo()})});
  /* Ce que « Tout vérifier avant le culte » sait de chaque téléphone. Seules les mesures récentes comptent : une vieille mesure ne dit rien de l'état actuel. */
  const roomFacts=(k,x)=>{
    const now=Date.now(),pub=live(x.publisher),st=x.stats&&now-x.stats.t<=15000?x.stats:null,R=x.test&&x.test.result?x.test.result:(x.auto&&x.auto.result);
    return{name:camLabel(k),publisher:pub,viewer:live(x.viewer),
      wifi:x.stats?{band:typeof x.stats.freq==='number'&&x.stats.freq>0?(x.stats.freq<3000?'2,4':'5'):null,trouble:!!x.w24}:null,
      battery:pub&&st&&typeof st.battery==='number'?st.battery:null,charging:pub&&st&&typeof st.charging==='boolean'?st.charging:null,
      ver:x.device&&x.device.v||'',
      fit:R&&R.verdict&&R.verdict!=='insuffisant'?{verdict:R.verdict,title:String(R.title||'').slice(0,120),advice:Array.isArray(R.advice)&&R.advice[0]?String(R.advice[0]).slice(0,240):''}:null,
      soft:!!(pub&&st&&st.pe===false),
      silent:!!(pub&&live(x.viewer)&&x.stats&&now-x.stats.t>20000)}};
  /* « Tout vérifier avant le culte » : réservé au PC ; le seul vrai test réseau est le PC qui se joint lui-même par son adresse Internet */
  app.get('/api/check',async(q,r)=>{
    if(!localOnly(q,r))return;
    const hi=hubInfo(),u=hi.upnp,t=hi.tunnel,own=hubCfg&&hubCfg.own||0;let probe=null,addr='';
    if(t.state==='up'){addr=t.host;probe={kind:'tunnel',...await(opts.probe||precheck.probe)(t.url+'/')}}
    else if(own&&u.state==='open'&&u.externalIp){addr=u.externalIp+':'+own;probe={kind:'direct',...await(opts.probe||precheck.probe)('http://'+addr+'/')}}
    readDisk();
    let conflicts=null;try{conflicts=await(opts.conflicts||require('./netinfo').addressConflicts)();if(Array.isArray(conflicts)){const known=cams?cams.macs():[];conflicts=conflicts.map(x=>({...x,who:(known.find(c=>c.mac===x.mac||c.hw===x.mac)||{}).name||''}))}}catch{conflicts=null}
    r.json({ok:true,...precheck.build({power:cams?cams.power():[],conflicts,cpu:cpuPct(),disk,obsUrl:'http://localhost:'+srv.address().port+'/obs.html',addr,probe,firewall:hi.firewall,
      hub:{configured:hi.configured,own,state:hi.state,error:hi.error,ownError:hi.ownError,phones:hi.phones},upnp:u,tunnel:t,
      apk:apkVer(),rooms:[...rooms.entries()].map(([k,x])=>roomFacts(k,x))})})});
  /* Adresse publique de la box (à saisir sur les téléphones) */
  const ipLookup=()=>new Promise((res,rej)=>{const q=https.get('https://api.ipify.org',{timeout:5000},x=>{let t='';x.on('data',d=>{if(t.length<64)t+=d});x.on('end',()=>/^\d{1,3}(\.\d{1,3}){3}$/.test(t.trim())?res(t.trim()):rej(new Error('adresse illisible')))});q.on('timeout',()=>q.destroy(new Error('délai dépassé')));q.on('error',rej)});
  app.get('/api/hub/ip',(q,r)=>{if(!localOnly(q,r))return;const u=UP.status();if(u.state==='open'&&u.externalIp)return r.json({ok:true,ip:u.externalIp});(opts.ipLookup||ipLookup)().then(ip=>r.json({ok:true,ip}),()=>r.json({ok:false,ip:''}))});
  /* Démarrage avec Windows (application Windows seulement : c'est elle qui fournit opts.autostart) */
  app.get('/api/autostart',(q,r)=>{if(!localOnly(q,r))return;const a=opts.autostart;r.json({ok:true,available:!!a,on:a?!!a.get():false})});
  app.post('/api/autostart',express.json({limit:'1kb'}),(q,r)=>{if(!localOnly(q,r))return;const a=opts.autostart;if(!a)return r.status(501).json({ok:false,error:'Disponible seulement dans l\'application TPR Live pour Windows.'});a.set(!!(q.body&&q.body.on));r.json({ok:true,available:true,on:!!a.get()})});
  /* Aperçu fluide du Studio (application Windows seulement) : identifiant de la fenêtre « Projecteur (Aperçu) » d'OBS, pour la lire en vraie vidéo */
  app.get('/api/projector',async(q,r)=>{if(!localOnly(q,r))return;const p=opts.projector;
    if(!p)return r.json({ok:true,available:false});
    try{const w=await p.find();r.json({ok:true,available:true,id:w?w.id:'',full:!!(w&&w.full)})}catch{r.json({ok:false,available:true,id:''})}});
  /* Mot de passe d'OBS : chiffré sur le disque par Windows (comme ceux des caméras), au lieu d'être en clair dans la mémoire du navigateur. Sans chiffrement disponible, la fenêtre garde l'ancien système. */
  const obsFile=opts.dataDir?path.join(opts.dataDir,'obs.json'):null,obsCan=!!(obsFile&&opts.cipher);
  const readObs=()=>{try{const p=JSON.parse(fs.readFileSync(obsFile,'utf8')).pass;return typeof p==='string'&&p.startsWith('enc:')?opts.cipher.dec(p.slice(4)):''}catch{return''}};
  app.get('/api/obs-pass',(q,r)=>{if(!localOnly(q,r))return;r.set('Cache-Control','no-store');r.json({ok:true,available:obsCan,pass:obsCan?readObs():''})});
  app.post('/api/obs-pass',express.json({limit:'2kb'}),(q,r)=>{if(!localOnly(q,r))return;const p=q.body&&q.body.pass;
    if(typeof p!=='string'||p.length>200)return r.status(400).json({ok:false,error:'Demande invalide.'});
    if(!obsCan||frozen)return r.json({ok:false,available:obsCan});
    try{fs.mkdirSync(opts.dataDir,{recursive:true});fs.writeFileSync(obsFile,JSON.stringify({pass:p?'enc:'+opts.cipher.enc(p):''}),{mode:0o600});r.json({ok:true,available:true})}catch{r.status(500).json({ok:false,error:'Écriture impossible.'})}});
  /* Sauvegarde et restauration des réglages (voir backup.js). Réservé au PC ; jamais pendant un direct. */
  const BK=require('./backup'),bkJson=express.json({limit:'2mb'});
  app.post('/api/backup',bkJson,async(q,r)=>{if(!localOnly(q,r))return;const b=q.body||{};
    if(!opts.dataDir)return r.status(501).json({ok:false,error:'Sauvegarde indisponible.'});
    if(!BK.passOk(b.pass))return r.status(400).json({ok:false,error:'Choisissez un mot de passe d\'au moins '+BK.MIN+' caractères.'});
    try{const file=await BK.seal({cameras:cams?cams.all():[],pin:PIN,hub:hubCfg,native:{on:natOn,dome:domeOn},obsPass:obsCan?readObs():'',ui:BK.cleanUi(b.ui)},b.pass);
      jlog('backup',{});r.set('Cache-Control','no-store');r.json({ok:true,file})}catch{r.status(500).json({ok:false,error:'Sauvegarde impossible.'})}});
  app.post('/api/backup/restore',bkJson,async(q,r)=>{if(!localOnly(q,r))return;const b=q.body||{};
    if(!opts.dataDir)return r.status(501).json({ok:false,error:'Restauration indisponible.'});
    if(srv.liveCount()>0)return r.status(409).json({ok:false,error:'Un téléphone est en direct : restaurez après le direct.'});
    if(!BK.passOk(b.pass))return r.status(400).json({ok:false,error:'Saisissez le mot de passe de la sauvegarde.'});
    let o;try{const c=require('./camera');o=BK.clean(await BK.unseal(b.file,b.pass),{isLan:c.isLan,videoUrl:c.videoUrl})}catch(e){return r.status(400).json({ok:false,error:e.message})}
    frozen=true;if(cams)cams.freeze();
    try{BK.write(opts.dataDir,o,t=>opts.cipher?'enc:'+opts.cipher.enc(t):t)}catch{return r.status(500).json({ok:false,error:'Écriture impossible sur le disque. Redémarrez TPR Live avant de continuer.'})}
    jlog('backup-restore',{cams:o.cameras.length});
    r.json({ok:true,cameras:o.cameras.length,ui:o.ui,obsPass:obsCan?'':o.obsPass,relaunch:!!opts.relaunch})});
  app.post('/api/backup/relaunch',(q,r)=>{if(!localOnly(q,r))return;if(!opts.relaunch||!frozen)return r.status(409).json({ok:false});r.json({ok:true});setTimeout(opts.relaunch,300)});
  /* Fenêtre flottante du panneau PTZ (application Windows seulement : c'est elle qui fournit opts.floatWin) : toujours au-dessus, déplaçable partout sur l'écran */
  app.get('/api/float',(q,r)=>{if(!localOnly(q,r))return;const f=opts.floatWin;r.json({ok:true,available:!!f,on:f?!!f.get():false})});
  app.post('/api/float',express.json({limit:'1kb'}),(q,r)=>{if(!localOnly(q,r))return;const f=opts.floatWin;if(!f)return r.status(501).json({ok:false,error:'Disponible seulement dans l\'application TPR Live pour Windows.'});f.set(!!(q.body&&q.body.on));r.json({ok:true,available:true,on:!!f.get()})});
  /* Mode natif (essai, désactivé par défaut) : un petit serveur vidéo (MediaMTX) lancé ici. Deux usages, indépendants :
     - « téléphones » : le téléphone envoie l'image de sa caméra en SRT, OBS la lit en RTSP local (Source média) ;
     - « dômes » : MediaMTX lit les caméras IP (RTSP) et les donne à OBS en WebRTC (page /dome.html dans une Source Navigateur), sans la mise en attente de la Source média.
     Rien ici ne touche au WebRTC des téléphones. Réservé au PC (comme le relais Internet). opts.native===false : jamais. */
  const natMod=opts.native===false?null:require('./native');
  const NAT=natMod?natMod.create({log:jlog,dataDir:opts.dataDir,...(opts.nativeOpts||{})}):null;
  const natFile=opts.dataDir?path.join(opts.dataDir,'native.json'):null;
  let natOn=false,domeOn=false,natFw='',domeList=[],domeBusy=false;
  if(NAT&&natFile)try{const c=JSON.parse(fs.readFileSync(natFile,'utf8'));natOn=c.on===true;domeOn=c.dome===true}catch{}
  const saveNat=()=>{if(!natFile||frozen)return;try{fs.mkdirSync(path.dirname(natFile),{recursive:true});fs.writeFileSync(natFile,JSON.stringify({on:natOn,dome:domeOn}),{mode:0o600})}catch{}};
  const domeSources=()=>opts.domeSources?Promise.resolve(opts.domeSources()):cams&&cams.sources?cams.sources():Promise.resolve([]);
  /* (Re)lance le serveur vidéo selon ce qui est demandé ; même demande = aucun redémarrage (appelé aussi toutes les 10 s pour reprendre un dôme qui revient) */
  let natAgain=false;
  async function natGo(){
    if(!NAT)return;
    if(domeBusy){natAgain=true;return}   /* une mise à jour est en cours : elle recommencera avec les derniers choix */
    domeBusy=true;
    try{do{
      natAgain=false;
      if(!natOn&&!domeOn){domeList=[];await NAT.stop()}
      else{
        if(domeOn){try{domeList=await domeSources()}catch{domeList=[]}}else domeList=[];
        await NAT.start(PIN,{srt:natOn,web:domeOn,sources:domeOn?domeList.filter(x=>x.url).map(x=>x.sub?{name:x.path,url:x.url,sub:x.sub}:{name:x.path,url:x.url}):[]});
      }
    }while(natAgain)}finally{domeBusy=false}
    if(natOn&&opts.firewallNative&&!natFw)Promise.resolve().then(()=>opts.firewallNative(NAT.ports().srt)).then(x=>{natFw=typeof x==='string'?x:'ok'},()=>{natFw='error'})}
  domeKick=()=>{if(NAT&&domeOn)natGo().catch(()=>{})};
  /* Flux local de MediaMTX pour l'aperçu et les vignettes : la caméra n'a alors qu'un seul lecteur (MediaMTX). null = lire la caméra directement */
  localFeed=id=>{try{if(!NAT||!domeOn)return null;const s=NAT.status();if(s.state!=='running'||s.degraded)return null;const d=domeList.find(x=>x.id===id&&x.url);return d?'rtsp://127.0.0.1:'+s.ports.rtsp+'/'+d.path+(d.sub?'-sub':''):null}catch{return null}};
  if(NAT&&(natOn||domeOn))natGo().catch(()=>{});
  const domeT=setInterval(()=>{if(NAT&&domeOn)natGo().catch(()=>{})},10000);domeT.unref();
  const tally=new Map();   /* identifiant de caméra → {live, ts} : dernier signal « à l'antenne » envoyé par /dome.html */
  const mons=new Map();   /* « caméra:moniteur » → dernier signal de l'image directe du Studio (/dome.html?mon=…) : ce lecteur-là n'est pas OBS */
  const monCount=cam=>{let n=0;for(const[k,ts]of mons){if(Date.now()-ts>8000)mons.delete(k);else if(k.startsWith(cam+':'))n++}return n};
  const natInfo=()=>{
    if(!NAT)return{available:false,on:false,dome:false,state:'off',cameras:[],domes:[]};
    const s=NAT.status(),hs=NAT.hosts(),host=hs[0]||'IP-DU-PC',by=new Map(s.paths.map(p=>[p.name,p])),port=srv.address()?srv.address().port:0;
    return{available:true,installed:NAT.available(),on:natOn,dome:domeOn,state:s.state,error:s.error,degraded:s.degraded,crashes:s.crashes,ports:s.ports,hosts:hs,pin:!!PIN,
      firewall:opts.firewallNative?natFw:'unavailable',web:s.web,
      cameras:[1,2,3,4].map(n=>{const p=by.get('cam'+n);return{n,streamid:NAT.streamId(n,PIN),phone:NAT.phoneUrl(n,host,PIN),obs:NAT.obsUrl(n),live:!!(p&&p.ready),readers:p?p.readers:0}}),
      domes:domeList.map(x=>{const p=by.get(x.path);return{id:x.id,name:x.name,path:x.path,enc:x.enc||'',error:x.error||'',live:!!(p&&p.ready),onair:natMod.tallyOnAir(tally.get(x.id),p?Math.max(0,p.readers-monCount(x.id)-(!x.sub&&cams&&cams.previewing&&cams.previewing(x.id)?1:0)):0,   /* l'aperçu de TPR Live n'est pas OBS */!!(p&&p.ready),Date.now()),url:'http://localhost:'+port+'/dome.html?cam='+x.id}})}};
  app.get('/api/native',(q,r)=>{if(localOnly(q,r))r.json({ok:true,...natInfo()})});
  app.post('/api/native',express.json({limit:'1kb'}),(q,r)=>{
    if(!localOnly(q,r))return;
    if(!NAT)return r.status(501).json({ok:false,error:'Le mode natif n\'est pas disponible dans cette installation.'});
    const b=q.body||{};
    if((b.on!==undefined&&typeof b.on!=='boolean')||(b.dome!==undefined&&typeof b.dome!=='boolean')||(b.on===undefined&&b.dome===undefined))return r.status(400).json({ok:false,error:'Demande invalide.'});
    if(b.on!==undefined)natOn=b.on;if(b.dome!==undefined)domeOn=b.dome;
    if(!natOn)natFw='';
    saveNat();jlog('native-config',{on:natOn,dome:domeOn});
    natGo().catch(()=>{});
    r.json({ok:true,...natInfo()})});
  /* Voyant « À l'antenne » : la page /dome.html (dans OBS) dit toutes les 2 s si sa source est visible à l'antenne. Réservé au PC. */
  app.post('/api/native/tally',express.json({limit:'1kb'}),(q,r)=>{
    if(!localOnly(q,r))return;
    const b=q.body||{},cam=String(b.cam||'');
    if(/^[a-f0-9]{1,16}$/.test(cam)&&/^[a-z0-9]{1,16}$/.test(String(b.mon||''))){if(mons.size<64)mons.set(cam+':'+b.mon,Date.now());return r.json({ok:true})}
    if(!/^[a-f0-9]{1,16}$/.test(cam)||!(b.live===null||typeof b.live==='boolean'))return r.status(400).json({ok:false,error:'Demande invalide.'});
    const was=tally.get(cam);tally.set(cam,{live:b.live,ts:Date.now()});
    if(tally.size>64)for(const k of tally.keys()){tally.delete(k);break}
    if(!was||was.live!==b.live)jlog('tally',{cam,live:b.live});
    r.json({ok:true})});
  /* Mesures de l'image reçue par OBS (page /dome.html, toutes les 10 s) : cadence, tampon d'arrivée, décodage, images perdues, gels.
     Au journal à chaque fois quand le dôme est à l'antenne, sinon une fois par minute, et tout de suite dès qu'un gel, une perte ou une cadence trop basse apparaît. Réservé au PC. */
  const domeSt=new Map();
  app.post('/api/native/dome-stats',express.json({limit:'1kb'}),(q,r)=>{
    if(!localOnly(q,r))return;
    const s=natMod?natMod.cleanStats(q.body):null;if(!s)return r.status(400).json({ok:false,error:'Demande invalide.'});
    const p=domeSt.get(s.cam)||{n:0,frz:0,drop:0};p.n++;
    if(s.live===true||(s.frz||0)>p.frz||(s.drop||0)>p.drop||s.fps<12||p.n%6===1)jlog('dome-stats',s);
    p.frz=s.frz||0;p.drop=s.drop||0;domeSt.set(s.cam,p);if(domeSt.size>64)for(const k of domeSt.keys()){domeSt.delete(k);break}
    r.json({ok:true})});
  /* WebRTC des dômes : la page /dome.html (dans OBS) envoie son offre ici, le PC la transmet à MediaMTX (local) et rend la réponse. Pas de CORS, un seul port. */
  app.post('/api/native/whep/:name',express.text({type:'*/*',limit:'64kb'}),(q,r)=>{
    if(!localOnly(q,r))return;
    const name=String(q.params.name||'');
    if(!NAT||!domeOn||!NAT.status().web||!/^dome-[a-f0-9]{1,16}$/.test(name)||!domeList.some(x=>x.path===name&&x.url))return r.status(503).json({ok:false,error:'Le WebRTC des dômes n\'est pas prêt.'});
    const body=typeof q.body==='string'?q.body:'';if(!body||body.length>60000)return r.status(400).json({ok:false,error:'Offre invalide.'});
    const up=http.request({host:'127.0.0.1',port:NAT.ports().web,path:'/'+name+'/whep',method:'POST',timeout:8000,headers:{'Content-Type':'application/sdp','Content-Length':Buffer.byteLength(body)}},x=>{
      let t='';x.setEncoding('utf8');x.on('data',d=>{if(t.length<200000)t+=d});
      x.on('end',()=>{r.status(x.statusCode||502).set('Content-Type',x.statusCode<300?'application/sdp':'text/plain; charset=utf-8').send(t)})});
    up.on('timeout',()=>up.destroy(new Error('délai')));
    up.on('error',()=>{if(!r.headersSent)r.status(502).json({ok:false,error:'Serveur vidéo injoignable.'})});
    up.end(body)});
  /* Espace libre du disque où TPR Live range ses données (relu au plus toutes les 30 s) */
  let disk=null,diskAt=0;
  const readDisk=()=>{if(Date.now()-diskAt<30000)return;diskAt=Date.now();try{fs.statfs(opts.dataDir||os.homedir(),(e,st)=>{if(!e&&st)disk={free:st.bavail*st.bsize,total:st.blocks*st.bsize}})}catch{}};
  /* Fait clignoter la fenêtre dans la barre des tâches (alertes critiques). Réservé au PC lui-même. */
  app.post('/api/flash',(q,r)=>{
    if(!localRequestOk(q))return r.status(403).json({ok:false,error:'Réservé au PC qui exécute TPR Live.'});
    try{opts.onFlash&&opts.onFlash()}catch{}
    r.json({ok:true})});
  const autoStep=opts.autoStepMs||2000,autoN=opts.autoN||30;   /* contrôle automatique à la connexion : une mesure toutes les 2 s pendant 1 minute */
  /* « Qui es-tu ? » : réponse minimale, lisible depuis une autre adresse (CORS) : le téléphone s'en sert pour vérifier qu'une adresse connue est bien celle de ce PC */
  app.get('/hello',(q,r)=>{r.set({'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'});r.json({app:'tpr-live',name:os.hostname().replace(/[^\w .-]/g,'').slice(0,40)||'PC'})});
  app.get('/info',(q,r)=>{
    /* Un appareil du réseau ne voit que ce qu'il faut pour retrouver le PC (la recherche automatique du téléphone) */
    if(!isLocalAddr(q.socket.remoteAddress)||!hostOk(q.headers.host)||!originOk(q.headers.origin,q.headers.host,true))return r.json({app:'tpr-live',name:os.hostname().replace(/[^\w .-]/g,'').slice(0,40)||'PC',pin:!!PIN});
    const port=srv.address().port,ips=[];
    for(const l of Object.values(os.networkInterfaces()))for(const i of l)if(i.family==='IPv4'&&!i.internal)ips.push(i.address+':'+port);
    const all=[...rooms.values()];
    r.json({app:'tpr-live',pin:PIN,name:os.hostname().replace(/[^\w .-]/g,'').slice(0,40)||'PC',obs:'http://localhost:'+port+'/obs.html',addresses:ips,viewers:all.filter(x=>live(x.viewer)).length,publishers:all.filter(x=>live(x.publisher)).length,
      cpu:cpuPct(),disk:(readDisk(),disk),apk:apkVer(),
      rooms:[...rooms.entries()].map(([k,x])=>({room:k,publisher:live(x.publisher),viewer:live(x.viewer),onair:live(x.viewer)&&!!x.onair,ver:x.device&&x.device.v||'',msg:x.msg?{text:x.msg.text,at:x.msg.at,ack:x.msg.ack}:null,
        settings:x.settings?{...x.settings,age:Date.now()-x.settings.t}:null,stats:x.stats?{...x.stats,age:Date.now()-x.stats.t}:null,vstats:x.vstats?{...x.vstats,age:Date.now()-x.vstats.t}:null,
        wifi:x.stats?{band:typeof x.stats.freq==='number'&&x.stats.freq>0?(x.stats.freq<3000?'2,4':'5'):null,ssid:x.stats.ssid||null,link:x.stats.link==null?null:x.stats.link,trouble:!!x.w24,guess:!!x.w24guess,since:x.w24at||null,noticed:x.noticeAt||null}:null,
        test:x.test?{running:!x.test.result,elapsed:Math.min(Date.now()-x.test.t0,x.test.dur),dur:x.test.dur,drops:x.test.drops,result:x.test.result}:null,auto:x.auto?{running:!x.auto.result,elapsed:Math.min(x.auto.samples.length*autoStep,autoStep*autoN),dur:autoStep*autoN,drops:x.auto.drops,done:x.auto.done||null,result:x.auto.result}:null}))});});
  const send=(w,m)=>live(w)&&w.send(JSON.stringify(m));
  /* Adresses du PC annoncées aux téléphones (réseau local : pas aux téléphones venus d'Internet ; tunnel : adresse actuelle) */
  const addrsFor=w=>{const lan=[];let port=0;try{port=srv.address().port}catch{}
    if(!(w&&w._hub)&&port)for(const l of Object.values(os.networkInterfaces()))for(const i of l||[])if(i.family==='IPv4'&&!i.internal&&!/^169\.254\./.test(i.address))lan.push(i.address+':'+port);
    const t=TUN.status();
    return{type:'addrs',pc:os.hostname().replace(/[^\w .-]/g,'').slice(0,40)||'PC',lan:lan.slice(0,6),tun:t.state==='up'?t.host:''}};
  /* Le tunnel gratuit change d'adresse à chaque redémarrage : les téléphones encore reliés (Wi-Fi) reçoivent la nouvelle tout de suite */
  let lastTun='';const tunT=setInterval(()=>{const t=TUN.status(),h=t.state==='up'?t.host:'';if(h===lastTun)return;lastTun=h;if(!h)return;
    for(const x of rooms.values())if(live(x.publisher))send(x.publisher,addrsFor(x.publisher))},opts.tunWatchMs||3000);tunT.unref();
  /* Réglages envoyés par la fenêtre du PC à un téléphone. Réservé au PC lui-même (même protection que les caméras IP). */
  app.post('/api/phone/:room/set',express.json({limit:'2kb'}),(q,r)=>{
    if(!localRequestOk(q))return r.status(403).json({ok:false,error:'Réservé au PC qui exécute TPR Live.'});
    const x=rooms.get(String(q.params.room).slice(0,64)),set=cleanSet(q.body&&q.body.set);
    if(!Object.keys(set).length)return r.status(400).json({ok:false,error:'Réglage invalide.'});
    if(!x||!live(x.publisher))return r.status(404).json({ok:false,error:'Téléphone non connecté.'});
    if(!x.settings)return r.status(409).json({ok:false,error:'Ce téléphone doit être mis à jour pour être réglé depuis le PC.'});
    send(x.publisher,{type:'set',set});jlog('remote-set',{room:String(q.params.room).slice(0,64),...set});r.json({ok:true,sent:set})});
  app.use('/api/phone',(e,q,r,n)=>r.status(400).json({ok:false,error:'Requête illisible.'}));
  /* « Prévenir le téléphone » : affiche sur son écran la demande de passer au Wi-Fi 5 GHz. Android ne permet pas de changer le Wi-Fi à distance. */
  app.post('/api/notice/:room',express.json({limit:'1kb'}),(q,r)=>{
    if(!localRequestOk(q))return r.status(403).json({ok:false,error:'Réservé au PC qui exécute TPR Live.'});
    const room=String(q.params.room).slice(0,64),x=rooms.get(room);
    if(!x||!live(x.publisher))return r.status(404).json({ok:false,error:'Téléphone non connecté.'});
    const net5=q.body&&typeof q.body.net5==='string'?q.body.net5.replace(/[<>&"'`]/g,'').trim().slice(0,32):'';   /* nom du réseau 5 GHz saisi sur le PC */
    send(x.publisher,{type:'notice',kind:'wifi5',net5});x.noticeAt=Date.now();jlog('notice-sent',{room,kind:'wifi5',ip:x.publisher._ip,net5});r.json({ok:true})});
  /* Message du PC à un téléphone (ou à tous) : s'affiche en grand sur le téléphone, avec une vibration ; le téléphone répond « Compris ». Réservé au PC. */
  let lastMsgAt=0;
  app.post('/api/msg',express.json({limit:'2kb'}),(q,r)=>{
    if(!localRequestOk(q))return r.status(403).json({ok:false,error:'Réservé au PC qui exécute TPR Live.'});
    const b=q.body||{},text=MSG.cleanText(b.text),to=String(b.to||'all').slice(0,64);
    if(!text)return r.status(400).json({ok:false,error:'Message vide.'});
    const now=Date.now();if(now-lastMsgAt<600)return r.status(429).json({ok:false,error:'Un instant : un message vient de partir.'});
    const dest=to==='all'?[...rooms.entries()].filter(([,x])=>live(x.publisher)):(rooms.has(to)&&live(rooms.get(to).publisher)?[[to,rooms.get(to)]]:[]);
    if(!dest.length)return r.status(404).json({ok:false,error:'Aucun téléphone connecté.'});
    lastMsgAt=now;
    for(const[k,x]of dest){const id=crypto.randomBytes(4).toString('hex');x.msg={id,text,at:now,ack:null};send(x.publisher,{type:'notice',kind:'msg',id,text});jlog('msg-sent',{room:k,len:text.length})}
    r.json({ok:true,sent:dest.length})});
  app.use('/api/msg',(e,q,r,n)=>r.status(400).json({ok:false,error:'Requête illisible.'}));
  app.use('/api/notice',(e,q,r,n)=>r.status(400).json({ok:false,error:'Requête illisible.'}));
  /* Recherche des réseaux Wi-Fi à choisir dans une liste (au lieu de les taper). D'abord le PC ; s'il ne voit aucun réseau (câble, pas de carte Wi-Fi),
     on demande aux téléphones en direct de chercher. Réservé au PC lui-même. */
  const scans=new Set();
  const askPhones=ms=>new Promise(res=>{
    const targets=[...rooms.values()].map(x=>x.publisher).filter(live);
    if(!targets.length)return res({asked:0,list:[],unsupported:0});
    const job={need:new Set(targets),list:[],unsupported:0};
    const done=()=>{clearTimeout(t);scans.delete(job);res({asked:targets.length,list:job.list,unsupported:job.unsupported})};
    const t=setTimeout(done,ms);job.done=done;scans.add(job);
    for(const w of targets)send(w,{type:'wifiscan'});
  });
  app.get('/api/wifi/scan',async(q,r)=>{
    if(!localRequestOk(q))return r.status(403).json({ok:false,error:'Réservé au PC qui exécute TPR Live.'});
    r.set('Cache-Control','no-store');
    let nets=[],source=null,note='';
    try{nets=await(opts.wifiScan||scanPC)()}catch{nets=[]}
    if(nets.length)source='pc';
    else{
      const p=await askPhones(opts.wifiPhoneMs||7000);
      nets=mergeNetworks(p.list);
      if(nets.length)source='phone';
      else if(!p.asked)note='Ce PC ne voit aucun réseau Wi-Fi (câble réseau ou pas de carte Wi-Fi). Démarrez le direct sur un téléphone puis relancez la recherche : c\'est le téléphone qui cherchera les réseaux. Vous pouvez aussi saisir le nom à la main.';
      else if(p.unsupported>=p.asked)note='Le téléphone doit être mis à jour pour chercher les réseaux Wi-Fi.';
      else note='Le téléphone n\'a trouvé aucun réseau. Vérifiez que la localisation du téléphone est activée et que l\'autorisation « Position précise » est accordée à TPR Live (la position n\'est jamais lue : Android l\'exige pour lister les réseaux).';
    }
    jlog('wifi-scan',{source,n:nets.length});
    r.json({ok:true,source,networks:nets,note})});
  /* Test d'aptitude d'un téléphone : 5 minutes de mesures puis un verdict. Réservé au PC lui-même. */
  app.post('/api/test/:room/:action',express.json({limit:'1kb'}),(q,r)=>{
    if(!localRequestOk(q))return r.status(403).json({ok:false,error:'Réservé au PC qui exécute TPR Live.'});
    const room=String(q.params.room).slice(0,64),x=rooms.get(room);
    if(q.params.action==='start'){
      if(!x||!live(x.publisher))return r.status(404).json({ok:false,error:'Téléphone non connecté.'});
      const mins=q.body&&[5,10].includes(+q.body.minutes)?+q.body.minutes:5;   /* test rapide (5 min) ou complet (10 min) */
      if(x.auto&&!x.auto.result)x.auto=null;   /* le test complet remplace le contrôle automatique en cours */
      x.test={t0:Date.now(),dur:opts.testMs||mins*60000,snaps:[],drops:0,result:null,ip:x.publisher._ip,ipChanges:0,speed:null,id:String(x.publisher.cid||'').slice(0,6)};
      jlog('test-start',{room,ip:x.publisher._ip,id:x.test.id});
      /* quelques secondes après le début (période non comptée), le téléphone envoie ~1 Mo en rafale : débit réel du Wi-Fi vers le PC, sans vidéo */
      setTimeout(()=>{if(x.test&&!x.test.result&&live(x.publisher))send(x.publisher,{type:'speedtest'})},Math.min(5000,Math.floor(x.test.dur/10)));
      return r.json({ok:true})}
    if(q.params.action==='stop'){
      if(!x||!x.test)return r.status(404).json({ok:false,error:'Aucun test en cours.'});
      finishTest(room,x);return r.json({ok:true})}
    r.status(400).json({ok:false,error:'Action inconnue.'})});
  app.use('/api/test',(e,q,r,n)=>r.status(400).json({ok:false,error:'Requête illisible.'}));
  /* Journal : résumé et téléchargement, réservés au PC lui-même */
  app.get('/api/journal/summary',(q,r)=>{
    if(!localRequestOk(q))return r.status(403).json({ok:false,error:'Réservé au PC qui exécute TPR Live.'});
    if(!J)return r.json({ok:true,text:'Le journal est désactivé.',files:0});
    const days=Math.min(30,Math.max(1,parseInt(q.query.days,10)||1)),date=String(q.query.date||'');
    r.set('Cache-Control','no-store');r.json({ok:true,files:J.files(days,date).length,text:summarize(J.read(days,date)).text})});
  app.get('/api/journal/download',(q,r)=>{
    if(!localRequestOk(q))return r.status(403).send('Réservé au PC qui exécute TPR Live.');
    if(!J)return r.status(404).send('Le journal est désactivé.');
    const days=Math.min(30,Math.max(1,parseInt(q.query.days,10)||1)),date=String(q.query.date||'');
    r.set({'Content-Type':'text/plain; charset=utf-8','Content-Disposition':'attachment; filename="tpr-live-journal.jsonl"','Cache-Control':'no-store'});
    const fl=J.files(days,date);let i=0;const next=()=>{if(i>=fl.length)return r.end();const st=fs.createReadStream(fl[i++]);st.on('error',next);st.on('end',next);st.pipe(r,{end:false})};next()});

  /* Détecte les connexions mortes (Wi-Fi coupé sans fermeture propre) et garde la liaison éveillée */
  const hb=setInterval(()=>{for(const w of wss.clients){if(w.dead){jlog('dead',{room:w._room,role:w._role,ip:w._ip});w.terminate();continue}w.dead=true;try{w.ping()}catch{}}},10000);
  hb.unref();
  /* Fin d'un test d'aptitude : verdict calculé sur les mesures du test, gardé en mémoire (affiché dans la fenêtre du PC) et noté dans le journal */
  const finishTest=(k,x)=>{
    if(!x.test||x.test.result)return;
    const T=x.test,d=x.device||{},m=/Android [\d.]+; ([^)]*)\)/.exec(d.ua||''),device=(m?m[1].replace(/ Build\/.*/,''):'')+(d.cores?(m?', ':'')+d.cores+' cœurs':'');
    T.result=evaluateDevice(T.snaps,{drops:T.drops,device,speed:T.speed,ipChanges:T.ipChanges});T.done=Date.now();
    const f=T.result.fig;jlog('test-result',{room:k,ip:T.ip,id:T.id,verdict:T.result.verdict,title:T.result.title,quality:f.quality,band:f.band,speed:f.speed,ckind:(T.result.cause||{}).kind,cause:(T.result.cause||{}).title,fps:f.fps,rtt:f.rtt50,loss:f.loss,bad:f.bad,drops:f.drops,model:device,why:T.result.why})};
  /* Contrôle automatique : toutes les 2 s on note les mesures du téléphone qui vient de se connecter ; après 1 minute, verdict comparé à la caméra 1 */
  const finishAuto=(k,x)=>{
    const A=x.auto;if(!A||A.result)return;
    const d=x.device||{},m=/Android [\d.]+; ([^)]*)\)/.exec(d.ua||''),device=(m?m[1].replace(/ Build\/.*/,''):'')+(d.cores?(m?', ':'')+d.cores+' cœurs':''),last=A.samples[A.samples.length-1]||{};
    A.result=evaluateQuick(A.samples,{drops:A.drops,device,step:autoStep/1000,ua:d.ua,ram:d.ram,cores:d.cores,battery:last.battery,charging:last.charging});A.done=Date.now();
    jlog('auto-result',{room:k,ip:A.ip,id:A.id,verdict:A.result.verdict,title:A.result.title,model:device,why:A.result.why})};
  const autoT=setInterval(()=>{for(const [k,x] of rooms){const A=x.auto;if(!A||A.result||!live(x.publisher))continue;
    const st=x.stats;if(!st||Date.now()-st.t>5000)continue;
    A.samples.push({t:Date.now(),fps:st.fps,rtt:st.rtt,loss:st.loss,res:st.res,cfps:st.cfps,limit:st.limit,level:st.level,thermal:st.thermal,battery:st.battery,charging:st.charging,freq:st.freq,link:st.link,rssi:st.rssi});
    if(A.samples.length>=autoN)finishAuto(k,x)}},autoStep);autoT.unref();
  /* Caméras PTZ : comme les téléphones, une ligne toutes les 10 s par caméra tant qu'elle sert (page dôme ouverte dans OBS, commande récente ou téléphone relié) */
  const camSnap=()=>{if(!J||!cams)return;
    const phones=[...rooms.values()].some(x=>live(x.publisher)||live(x.viewer)),web=!!NAT&&domeOn,by=new Map((web?NAT.status().paths:[]).map(p=>[p.name,p]));
    for(const c of cams.status()){const t=tally.get(c.id),page=!!t&&Date.now()-t.ts<=6000,p=by.get('dome-'+c.id);
      if(phones||page||c.act)jlog('cam-snap',{cam:c.name,id:c.id,etat:c.state,image:web?!!(p&&p.ready):undefined,page,antenne:page&&t.live===true})}};
  const snapT=setInterval(()=>{camSnap();for(const [k,x] of rooms){const pub=live(x.publisher),view=live(x.viewer);
    /* Mesures plus vieilles que 15 s (téléphone figé ou en arrière-plan) : on ne les répète plus comme si elles étaient récentes (journal du 29/11 : 17 min de chiffres identiques),
       la ligne est marquée « stale ». */
    const fresh=o=>!!(o&&Date.now()-o.t<=15000),st=fresh(x.stats)?x.stats:{},vs=fresh(x.vstats)?x.vstats:{},row={room:k,pub,view,onair:view&&!!x.onair,stale:(pub&&x.stats&&!fresh(x.stats))||undefined,fps:st.fps,mbps:st.mbps,rtt:st.rtt,loss:st.loss,res:st.res,cfps:st.cfps,ssid:st.ssid,limit:st.limit,level:st.level,thermal:st.thermal,battery:st.battery,charging:st.charging,codec:st.codec,rssi:st.rssi,link:st.link,freq:st.freq,vfps:vs.fps,vdropped:vs.dropped,vlost:vs.lost,vjitter:vs.jitter,vbuf:vs.buf,lv:st.lv,enc:st.enc,pe:st.pe,encms:st.encms,lite:st.lite,route:st.route,net:st.net,nack:st.nack,pli:st.pli,vjt:vs.jt,vfz:vs.fz,avail:st.avail,tgt:st.tgt,qp:st.qp};
    if(J&&(pub||view))J.log('snap',row);
    /* Alerte Wi-Fi : téléphone en 2,4 GHz (ou vitesse typique du 2,4 GHz si la bande est inconnue) avec une mauvaise connexion depuis 30 s */
    const is24=typeof st.freq==='number'&&st.freq>0&&st.freq<3000,g24=typeof st.freq!=='number'&&typeof st.link==='number'&&st.link>0&&st.link<=72;
    const trouble=pub&&(is24||g24)&&(st.level==='bad'||(typeof st.rtt==='number'&&st.rtt>300)||(typeof st.fps==='number'&&st.fps<20));
    x.w24n=trouble?(x.w24n||0)+1:0;const was=!!x.w24;x.w24=x.w24n>=3;x.w24guess=x.w24&&g24;
    if(x.w24&&!was){x.w24at=Date.now();jlog('wifi24-alert',{room:k,ip:x.publisher&&x.publisher._ip,ssid:st.ssid,link:st.link,rtt:st.rtt,fps:st.fps,guess:g24})}
    if(x.test&&!x.test.result){if(pub)x.test.snaps.push({...row,t:Date.now()});if(Date.now()>=x.test.t0+x.test.dur)finishTest(k,x)}}},opts.snapMs||10000);snapT.unref();
  const hb2=setInterval(()=>{if(fails.size>500)fails.clear()},60000);hb2.unref();let stopped=false;   /* l'application Windows appelle l'arrêt 4 fois (avant de quitter, à la fermeture, à la sortie…) et Node émet « close » à chaque appel : journal du 09/12, 4 lignes « server-stop » à la même milliseconde */
  srv.on('close',()=>{if(stopped)return;stopped=true;HUB.stop();stopOwn();if(NAT)NAT.stop();jlog('server-stop',{});clearInterval(snapT);clearInterval(tunT);clearInterval(autoT);clearInterval(hb);clearInterval(hb2);wss.close();if(cams)cams.close()});
  /* Arrêt immédiat : tue ffmpeg (sinon il reste actif et bloque la mise à jour) et coupe les connexions */
  /* Nombre de téléphones en direct : le PC s'en sert pour demander confirmation avant de quitter et pour ne pas se mettre à jour pendant un direct */
  srv.liveCount=()=>[...rooms.values()].filter(x=>live(x.publisher)).length;
  srv.shutdown=()=>{try{if(NAT)NAT.killNow()}catch{}try{UP.close().catch(()=>{})}catch{}try{TUN.stop()}catch{}try{if(cams)cams.close()}catch{}for(const w of wss.clients){try{w.terminate()}catch{}}try{srv.close()}catch{}if(srv.closeAllConnections)try{srv.closeAllConnections()}catch{}};
  /* Dernier filet : jamais de détail interne (chemins des fichiers) dans la réponse à une erreur */
  app.use((e,q,r,n)=>{if(r.headersSent)return n(e);r.status(e&&e.status>=400&&e.status<500?e.status:500).json({ok:false,error:'Requête illisible.'})});
  wss.on('connection',(ws,req)=>{
    let room=null,role=null;ws.dead=false;ws._ip=req.socket.remoteAddress||'';const tConn=Date.now();
    ws.on('pong',()=>{ws.dead=false});
    ws.on('error',()=>{});
    let wStart=Date.now(),wCount=0;
    ws.on('message',d=>{
      /* Anti-inondation : un appareil qui envoie plus de 150 messages par seconde est coupé (le trafic normal en envoie une dizaine) */
      const tn=Date.now();if(tn-wStart>1000){wStart=tn;wCount=0}
      if(++wCount>150){ws.terminate();return}
      let m;try{m=JSON.parse(d)}catch{return}
      if(!m||typeof m!=='object')return;
      if(m.type==='join'){
        const nr=String(m.room||'main').replace(/[^\w-]/g,'').slice(0,64)||'main',nrole=m.role==='publisher'?'publisher':'viewer',cid=typeof m.id==='string'?m.id.slice(0,40):'';
        /* Une connexion = une seule place : sinon un appareil pourrait occuper les 16 caméras */
        if(room!==null&&(nr!==room||nrole!==role)){ws.close(1008,'join');return}
        /* Code d'appairage (sauf pour le PC lui-même) */
        const ip=ws._ip||'';
        /* Un téléphone venu par le relais Internet présente le « code Internet » (jamais le code Wi-Fi) et ne peut être que caméra */
        const want=ws._hub?(hubCfg&&hubCfg.code)||'':PIN;
        if(ws._hub&&(!want||nrole!=='publisher')){jlog('denied',{room:nr,role:nrole,ip,why:'hub'});ws.close(4003,'code');return}
        if(want&&!isLocalAddr(ip)){
          const f=fails.get(ip)||{n:0,until:0};
          if(Date.now()<f.until){jlog('denied',{room:nr,role:nrole,ip,why:'blocked'});ws.close(4003,'blocked');return}
          if(String(m.code||'')!==want){if(++f.n>=10){f.until=Date.now()+60000;f.n=0}fails.set(ip,f);jlog('denied',{room:nr,role:nrole,ip,why:'code'});send(ws,{type:'denied'});ws.close(4003,'code');return}
          fails.delete(ip);
        }
        /* Place déjà prise par un autre appareil : on REFUSE le nouveau venu (4001) au lieu de couper celui qui est en ligne.
           Même appareil qui revient (même identifiant, ex. après une coupure Wi-Fi) : il reprend sa place (4000 pour l'ancienne connexion). */
        if(!rooms.has(nr)&&rooms.size>=16){ws.close(1013,'rooms');return}   /* au plus 16 caméras simultanées */
        const cur=rooms.get(nr);
        if(cur&&live(cur[nrole])&&cur[nrole]!==ws&&!(cid&&cur[nrole].cid===cid)){jlog('busy',{room:nr,role:nrole,ip});send(ws,{type:'busy'});ws.close(4001,'busy');return}
        room=nr;role=nrole;ws.cid=cid;ws._room=room;ws._role=role;
        const r=rooms.get(room)||{t:{}};rooms.set(room,r);
        if(r.t[role]){clearTimeout(r.t[role]);delete r.t[role]}   /* retour rapide : on annule l'annonce de départ */
        const old=r[role];r[role]=ws;if(old&&old!==ws)old.close(4000,'replaced');
        const how=old&&old!==ws?'takeover':(r.t[role]===undefined&&r.seen&&r.seen[role]?'resume':'new');jlog('join',{room,role,ip,how,id:cid.slice(0,6)});(r.seen||(r.seen={}))[role]=true;
        if(role==='publisher'&&r.test&&!r.test.result){if(r.test.ip&&r.test.ip!==ip)r.test.ipChanges=(r.test.ipChanges||0)+1;r.test.ip=ip}   /* changement d'adresse = reconnexion au Wi-Fi */  /* 4000 : remplacé par le même appareil, ne pas se reconnecter */
        /* Contrôle automatique : un nouvel appareil est mesuré pendant 1 minute dès sa connexion (sauf test d'aptitude en cours) */
        if(role==='publisher'&&!(r.test&&!r.test.result)&&(how==='new'||!r.auto||r.auto.id!==cid.slice(0,6)))r.auto={t0:Date.now(),samples:[],drops:0,result:null,done:null,id:cid.slice(0,6),ip};
        if(role==='viewer'){r.iceSig=null;r.active=m.active===true;r.onair=m.onair===true;send(r.publisher,{type:'viewer-joined',keep:r.active});send(r.publisher,{type:'onair',value:r.onair})}
        else{if(ws._hub&&HUB.ice.length)send(ws,{type:'ice',iceServers:HUB.ice});   /* serveurs STUN/TURN pour la vidéo, avant toute négociation */
          if(r.viewer)send(ws,{type:'viewer-joined',keep:!!r.active});send(ws,{type:'onair',value:live(r.viewer)&&!!r.onair});   /* le téléphone connaît tout de suite son statut */
          send(ws,addrsFor(ws))}   /* et les adresses du PC, pour le retrouver s'il en change */
        return;
      }
      /* Battement de coeur applicatif : le client sait ainsi que la liaison vit (un Wi-Fi coupé sans fermeture propre ne se voit pas autrement) */
      if(m.type==='ack'){const x=role==='publisher'&&rooms.get(room),g=x&&x.msg;if(g&&MSG.validId(m.id)&&g.id===m.id&&!g.ack){g.ack=Date.now();jlog('msg-ack',{room,ms:g.ack-g.at})}return}
      if(m.type==='ping'){send(ws,{type:'pong'});return}
      /* Réseaux Wi-Fi vus par le téléphone, en réponse à la recherche lancée depuis la fenêtre du PC */
      if(m.type==='wifilist'){if(role==='publisher')for(const job of scans)if(job.need.delete(ws)){
        if(m.unsupported===true)job.unsupported++;else job.list.push(...fromPhone(m.list));
        if(!job.need.size)job.done()}return}
      const r=rooms.get(room);if(!r)return;
      /* OBS demande une nouvelle négociation (image absente alors que le téléphone se croit connecté) */
      if(m.type==='need-offer'){if(role==='viewer'){if(live(r.publisher)){jlog('need-offer',{room});send(r.publisher,{type:'viewer-joined',keep:false})}else send(ws,{type:'no-phone'})}return}
      if(m.type==='speed'){if(role==='publisher'){const S=r.speedRun||(r.speedRun={t0:Date.now(),first:d.length,bytes:0,n:0});S.bytes+=d.length;S.n++;S.t1=Date.now()}return}
      if(m.type==='speed-end'){if(role==='publisher'&&r.speedRun){const S=r.speedRun;r.speedRun=null;
        const ms=Math.max(1,S.t1-S.t0),mbps=S.n>1?Math.min(500,Math.round((S.bytes-S.first)*8/ms/1000*10)/10):null;   /* le premier message sert de départ : on mesure le reste */
        if(mbps!=null&&r.test&&!r.test.result)r.test.speed=mbps;
        jlog('speedtest',{room,ip:ws._ip,mbps,ms,kb:Math.round(S.bytes/1024)});send(ws,{type:'speed-result',mbps,ms})}return}
      if(m.type==='log'){for(const it of cleanClientLog(m,Date.now())){const{t,ev,...d}=it;if(J)J.log('c:'+ev,{...d,room,role},t);if(role==='publisher'&&ev==='device')r.device=mergeDevice(r.device,d)}return}
      if(m.type==='device'){if(role==='publisher')r.device=mergeDevice(r.device,m);return}
      if(m.type==='active'){if(role==='viewer')r.active=!!m.value;return}
      /* « à l'antenne » : OBS dit si cette caméra est dans le programme ET reçue. Seul OBS (viewer) peut l'affirmer. */
      if(m.type==='onair'){if(role==='viewer'){r.onair=m.value===true;send(r.publisher,{type:'onair',value:r.onair})}return}
      if(m.type==='settings'){if(role==='publisher'){const n=cleanRep(m),sig=['q','prio','fluid','codec','lite','mvol','muted','focus','exp','grid','level','vib','guard','rec'].map(k=>k+'='+n[k]).join(' ');
        if(sig!==r.sig){r.sig=sig;jlog('settings',{room,q:n.q,prio:n.prio,fluid:n.fluid,codec:n.codec,lite:n.lite,mvol:n.mvol,muted:n.muted,focus:n.focus,exp:n.exp,grid:n.grid,level:n.level,vib:n.vib,guard:n.guard,rec:n.rec})}   /* changement de réglage du téléphone */
        r.settings=n}return}
      if(m.type==='stats'){if(role==='publisher')r.stats=clean(m);return}
      if(m.type==='vstats'){if(role==='viewer')r.vstats=clean(m);return}
      if(!RELAY.has(m.type))return;
      /* OBS reçoit la liste STUN/TURN seulement quand le téléphone vient d'Internet (liste vide pour un téléphone en Wi-Fi local), avant l'offre */
      if(role==='publisher'&&m.type==='offer'){const want=ws._hub?HUB.ice:[],sig=JSON.stringify(want);if(r.iceSig!==sig){r.iceSig=sig;send(r.viewer,{type:'ice',iceServers:want})}}
      send(role==='publisher'?r.viewer:r.publisher,m);
    });
    ws.on('close',code=>{
      if(room)jlog('close',{room,role,code,secs:Math.round((Date.now()-tConn)/1000)});
      const r=rooms.get(room);if(!r||r[role]!==ws)return;
      if(role==='publisher'&&r.auto&&!r.auto.result&&code!==4000)r.auto.drops++;   /* coupure pendant le contrôle automatique */
      if(role==='publisher'&&r.test&&!r.test.result&&code!==4000)r.test.drops++;   /* coupure pendant un test d'aptitude */
      r[role]=null;if(role==='viewer'){r.active=false;r.onair=false;r.vstats=null}else{r.stats=null;r.settings=null}
      const other=role==='viewer'?'publisher':'viewer';
      r.t[role]=setTimeout(()=>{
        delete r.t[role];jlog('left',{room,role});
        send(r[other],{type:role==='viewer'?'viewer-left':'publisher-left'});
        if(!r.publisher&&!r.viewer&&!r.t.publisher&&!r.t.viewer)rooms.delete(room);
      },GRACE);
      r.t[role].unref();
    });
  });
  return srv;
}
module.exports={createServer,loadPin};
if(require.main===module){
  process.on('uncaughtException',e=>console.error('Erreur inattendue (le serveur continue) :',e&&e.stack||e));
  process.on('unhandledRejection',e=>console.error('Promesse rejetée (le serveur continue) :',e&&e.stack||e));
  const port=process.env.PORT||3000;
  const pin=loadPin();
  createServer({pin,dataDir:process.env.TPR_DATA||path.join(os.homedir(),'.tpr-live')}).listen(port,'0.0.0.0',()=>{
    console.log('\n=== Church Live : serveur prêt ===');
    console.log('Source OBS (Source Navigateur) : http://localhost:'+port+'/obs.html');
    console.log('Test avec la caméra du PC      : http://localhost:'+port+'/camera.html');
    if(pin)console.log("Code d'appairage à saisir sur le téléphone : "+pin);
    console.log("Adresse à saisir dans l'app Android :");
    for(const l of Object.values(os.networkInterfaces()))for(const i of l)
      if(i.family==='IPv4'&&!i.internal)console.log('   ws://'+i.address+':'+port+'/ws');
  });
}
