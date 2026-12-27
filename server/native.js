/* Mode natif (système SECONDAIRE, essai) : le téléphone envoie l'image de sa caméra en SRT, sans navigateur ni WebRTC, à un petit serveur
   vidéo (MediaMTX) que TPR Live lance sur le PC. OBS lit ce flux avec une « Source média » (adresse RTSP locale, comme pour les caméras IP).

   Ce module ne fait RIEN tant que le mode natif n'est pas activé : le WebRTC actuel n'est jamais touché.
   Il ne dépend que de Node (pas d'express) ; MediaMTX est un exécutable séparé (desktop/mediamtx dans l'application Windows, variable MEDIAMTX en test).

   Sécurité : le téléphone publie avec un utilisateur « tpr » dont le mot de passe est le code d'appairage (sans code : n'importe qui du réseau,
   comme le reste de TPR Live) ; la lecture et l'API ne sont acceptées que depuis le PC lui-même (127.0.0.1). */
'use strict';
const {spawn}=require('child_process'),fs=require('fs'),path=require('path'),net=require('net'),http=require('http'),os=require('os');

const PORTS={srt:8890,rtsp:8554,api:9997,rtp:8000,rtcp:8001,web:8889,ice:8189};
const QUICK=4000;          /* un arrêt dans les 4 premières secondes = la configuration ou le port pose problème (pas un simple plantage) */
const READY_MAX=15000;     /* délai maximal pour que MediaMTX ouvre son port */

const q=s=>"'"+String(s).replace(/'/g,"''")+"'";   /* texte YAML entre apostrophes */

/* Caméras IP (dômes) lues par MediaMTX puis données à OBS en WebRTC : seuls des noms simples et des adresses rtsp:// sont acceptés. */
const NAME=/^[a-z0-9][a-z0-9-]{0,40}$/;
/* Ce que MediaMTX sait lire lui-même : RTSP, RTMP, SRT et HLS (.m3u8). Le MJPEG se lit directement dans OBS. */
const SRC=/^((rtsps?|rtmps?|srt):\/\/[^\s]{4,400}|https?:\/\/[^\s]{4,400}\.m3u8(\?[^\s]*)?)$/i;
const cleanSources=a=>(Array.isArray(a)?a:[]).filter(x=>x&&NAME.test(String(x.name))&&SRC.test(String(x.url))).map(x=>{const o={name:String(x.name),url:String(x.url)};if(SRC.test(String(x.sub||'')))o.sub=String(x.sub);return o});

/* Chemins MediaMTX d'une liste de dômes : nom → réglages (les mêmes que dans le fichier de configuration). Sert à comparer deux listes et à parler à l'API. */
const pathMap=a=>{const m=new Map();for(const x of cleanSources(a)){
  m.set(x.name,{source:x.url,sourceOnDemand:false,rtspTransport:'tcp'});
  if(x.sub)m.set(x.name+'-sub',{source:x.sub,sourceOnDemand:true,rtspTransport:'tcp'})}return m};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

/* Configuration MediaMTX. level 0 = complète (RTSP/RTP seulement sur 127.0.0.1, API locale pour savoir quelle caméra envoie, WebRTC local pour les dômes).
   level 1 = secours : on retire les réglages facultatifs (si une version de MediaMTX refuse l'un d'eux, le mode natif démarre quand même).
   srt:false = le port SRT des téléphones reste fermé (dômes seulement). web:true = WebRTC (lecture par OBS, depuis ce PC seulement). */
function buildConfig({pin,ports,level=0,sources,web=false,srt=true,logLevel='info',apiPass=''}={}){
  const P={...PORTS,...ports},full=level===0,src=cleanSources(sources),wr=full&&!!web;
  const L=[
    '# Généré par TPR Live (mode natif) : réécrit à chaque démarrage, ne pas modifier.',
    'logLevel: '+logLevel,
    'rtmp: no','hls: no',
    ...(wr?['webrtc: yes','webrtcAddress: 127.0.0.1:'+P.web,'webrtcLocalUDPAddress: :'+P.ice,'webrtcAllowOrigins: []',"webrtcAdditionalHosts: ['127.0.0.1']"]:['webrtc: no']),
    ...(srt?['srt: yes','srtAddress: :'+P.srt]:['srt: no']),
    ...(level===0?['moq: no']:[]),     /* MoQ (v1.21+) est actif par défaut et ouvre le port 8892 sur toutes les interfaces : inutile ici, et il bloquait un 2e MediaMTX */
    'rtspAddress: 127.0.0.1:'+P.rtsp
  ];
  if(full)L.push('rtpAddress: 127.0.0.1:'+P.rtp,'rtcpAddress: 127.0.0.1:'+P.rtcp,'api: yes','apiAddress: 127.0.0.1:'+P.api,'apiAllowOrigins: []');
  L.push('authMethod: internal','authInternalUsers:');
  if(pin)L.push('- user: tpr','  pass: '+q(pin),'  ips: []','  permissions:','  - action: publish');   /* envoi : seulement avec le code d'appairage */
  else L.push('- user: any','  pass:','  ips: []','  permissions:','  - action: publish');
  L.push('- user: any','  pass:',"  ips: ['127.0.0.1', '::1']",'  permissions:','  - action: read');       /* lecture (OBS) : seulement depuis ce PC */
  /* API (ajout de chemins, donc de commandes) : mot de passe obligatoire. Sans lui, n'importe quel site web ouvert sur ce PC pouvait la piloter. */
  if(full&&apiPass)L.push('- user: tprapi','  pass: '+q(apiPass),"  ips: ['127.0.0.1', '::1']",'  permissions:','  - action: api');
  L.push('paths:');
  for(const x of src){L.push('  '+x.name+':','    source: '+q(x.url));if(full)L.push('    sourceOnDemand: no','    rtspTransport: tcp');if(full&&x.sub)L.push('  '+x.name+'-sub:','    source: '+q(x.sub),'    sourceOnDemand: yes','    rtspTransport: tcp')}
  L.push('  all_others:');
  return L.join('\n')+'\n';
}

const isPrivate=a=>/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a);
/* Adresses du PC, celles du réseau local d'abord */
function hosts(){
  const out=[];
  for(const l of Object.values(os.networkInterfaces()))for(const i of l||[])if(i.family==='IPv4'&&!i.internal)out.push(i.address);
  return out.sort((a,b)=>isPrivate(b)-isPrivate(a));
}

/* Ce qui a changé entre deux démarrages de MediaMTX, en mots courts (noms de caméras seulement : jamais d'adresse ni de mot de passe) */
function whyRestart(a,b){
  if(!a)return 'premier démarrage';
  const r=[];
  if(a.srt!==b.srt)r.push('srt '+(b.srt?'activé':'coupé'));
  if(a.web!==b.web)r.push('webrtc '+(b.web?'activé':'coupé'));
  if(a.pin!==b.pin)r.push('code');
  const am=new Map(a.sources.map(x=>[x.name,x])),bm=new Map(b.sources.map(x=>[x.name,x]));
  const add=[...bm.keys()].filter(k=>!am.has(k)),del=[...am.keys()].filter(k=>!bm.has(k)),chg=[...bm.keys()].filter(k=>am.has(k)&&(am.get(k).url!==bm.get(k).url||am.get(k).sub!==bm.get(k).sub));
  if(add.length)r.push('+ '+add.join(' '));if(del.length)r.push('- '+del.join(' '));if(chg.length)r.push('adresse changée : '+chg.join(' '));
  return (r.join(', ')||'réglages').slice(0,160)}

const instances=new Set();let exitHook=false;

function create(opts={}){
  const ports={...PORTS,...opts.ports};
  const log=opts.log||(()=>{});
  const apiPass=require('crypto').randomBytes(24).toString('hex'),apiAuth='Basic '+Buffer.from('tprapi:'+apiPass).toString('base64');   /* nouveau à chaque lancement de TPR Live */
  const binary=opts.binary||process.env.MEDIAMTX||'mediamtx';
  const pre=opts.argsPrefix||[];            /* tests : faux MediaMTX lancé par node */
  const pollMs=opts.pollMs||2000,quickMs=opts.quickMs||QUICK;
  let dir=null;
  const cfgDir=()=>{if(!dir){dir=opts.dataDir?path.join(opts.dataDir,'native'):fs.mkdtempSync(path.join(os.tmpdir(),'tpr-native-'));fs.mkdirSync(dir,{recursive:true})}return dir};
  let st='off',err='',child=null,level=0,crashes=0,gen=0,stopping=false,startedAt=0,cur=null,curSig='',lines=[],paths=[],applied=new Map(),chain=Promise.resolve();
  let tProbe=null,tRestart=null,tPoll=null;
  const clearT=()=>{clearTimeout(tProbe);clearTimeout(tRestart);clearTimeout(tPoll);tProbe=tRestart=tPoll=null};
  const absolute=path.isAbsolute(binary);
  const available=()=>!absolute||fs.existsSync(binary);

  function why(){
    const last=lines.slice(-3).join(' | ');
    if(/address already in use|already in use|only one usage/i.test(last))
      return 'Un port est déjà utilisé sur ce PC (SRT '+ports.srt+' ou RTSP '+ports.rtsp+') : un ancien serveur vidéo tourne peut-être encore. Fermez « mediamtx » dans le Gestionnaire des tâches, puis réessayez.';
    return 'Le serveur vidéo s\'est arrêté au démarrage'+(last?' : '+last:'.');
  }

  /* Image des dômes vers OBS : chaque perte et chaque retour sont notés, avec la dernière erreur de MediaMTX (sans adresse ni mot de passe) */
  let flux=new Set();
  const lastErr=k=>(lines.filter(x=>x.includes('[path '+k+']')&&/ (ERR|WAR) /.test(x)).pop()||'').replace(/^.*?\[path [^\]]+\] */,'').replace(/\w+:\/\/\S+/g,'(adresse)').replace(/\b\d{1,3}(\.\d{1,3}){3}(:\d+)?/g,'(adresse)').slice(0,160);
  function noteFlux(list,cause){
    const up=new Set(list.filter(p=>p.ready&&/^dome-[a-f0-9]+$/.test(p.name)).map(p=>p.name));
    for(const k of flux)if(!up.has(k))log('dome-flux',{path:k,ready:false,why:cause||lastErr(k)||'la caméra n\'envoie plus d\'image'});
    for(const k of up)if(!flux.has(k))log('dome-flux',{path:k,ready:true});
    flux=up}
  function poll(my){
    if(level!==0)return;
    const tick=()=>{
      if(my!==gen||st!=='running')return;
      let done=false;
      const next=ok=>{if(done)return;done=true;if(!ok)paths=[];if(my===gen&&st==='running')tPoll=setTimeout(tick,pollMs),tPoll.unref&&tPoll.unref()};
      const rq=http.get({host:'127.0.0.1',port:ports.api,path:'/v3/paths/list',timeout:1500,headers:{Authorization:apiAuth}},res=>{
        let b='';res.on('data',d=>{b+=d;if(b.length>1e6)res.destroy()});
        res.on('end',()=>{try{const j=JSON.parse(b);paths=(Array.isArray(j.items)?j.items:[]).map(x=>({name:String(x&&x.name),ready:!!(x&&x.ready),readers:Array.isArray(x&&x.readers)?x.readers.length:0}));if(my===gen&&!stopping&&st==='running')noteFlux(paths);next(true)}catch{next(false)}});
        res.on('error',()=>next(false))});
      rq.on('error',()=>next(false));rq.on('timeout',()=>rq.destroy());
    };
    tick();
  }

  /* Attend que MediaMTX ouvre son port RTSP local : c'est le signe qu'il est prêt */
  function waitReady(my){
    const probe=()=>{
      if(my!==gen||st!=='starting')return;
      const s=net.connect({host:'127.0.0.1',port:ports.rtsp});
      s.once('connect',()=>{s.destroy();if(my===gen&&st==='starting'){st='running';log('native-running',{level});poll(my);queue(async()=>{if(my===gen&&st==='running'&&!await syncPaths(my))await restartNow('API des chemins indisponible')})}});
      s.once('error',()=>{s.destroy();
        if(my!==gen||st!=='starting')return;
        if(Date.now()-startedAt>READY_MAX){const c=child;child=null;gen++;st='error';err='Le serveur vidéo ne répond pas.';try{c&&c.kill('SIGKILL')}catch{}return}
        tProbe=setTimeout(probe,300);tProbe.unref&&tProbe.unref()});
    };
    tProbe=setTimeout(probe,300);tProbe.unref&&tProbe.unref();
  }

  function launch(o,lv){
    const my=++gen;stopping=false;cur=o;level=lv;err='';lines=[];paths=[];clearT();
    if(!available()){st='missing';err='Le serveur vidéo (MediaMTX) n\'est pas inclus dans cette version de TPR Live.';return}
    let cfg;
    try{cfg=path.join(cfgDir(),'mediamtx.yml');fs.writeFileSync(cfg,buildConfig({pin:o.pin,ports,level:lv,sources:o.sources,web:o.web,srt:o.srt,logLevel:opts.logLevel||'info',apiPass}),{mode:0o600})}
    catch(e){st='error';err='Configuration impossible : '+e.message;return}
    applied=pathMap(o.sources);
    st='starting';startedAt=Date.now();
    let c;
    try{c=spawn(binary,[...pre,cfg],{windowsHide:true,stdio:['ignore','pipe','pipe']})}
    catch(e){st='error';err='Serveur vidéo : '+e.message;return}
    child=c;
    const feed=b=>{for(const l of String(b).split(/\r?\n/))if(l.trim()){lines.push(l.trim().slice(0,300));if(lines.length>30)lines.shift()}};
    c.stdout.on('data',feed);c.stderr.on('data',feed);
    c.on('error',e=>{if(my!==gen)return;child=null;clearT();
      if(e.code==='ENOENT'){st='missing';err='Le serveur vidéo (MediaMTX) est introuvable : '+binary}else{st='error';err='Serveur vidéo : '+e.message}});
    c.on('exit',()=>{
      if(my!==gen)return;
      child=null;clearT();
      if(stopping){st='off';return}
      noteFlux([],'le serveur vidéo s\'est arrêté tout seul');
      const ran=Date.now()-startedAt;
      log('native-exit',{ran,level:lv,last:lines.slice(-2).join(' | ').slice(0,300)});
      if(ran<quickMs){
        const busy=/address already in use|already in use|only one usage/i.test(lines.slice(-3).join(' '));
        if(lv===0&&!busy){log('native-fallback',{});launch(o,1);return}      /* réglages facultatifs refusés ? on réessaie en configuration de secours */
        st='error';err=why();return}
      crashes=ran>60000?1:crashes+1;
      st='starting';
      tRestart=setTimeout(()=>{if(my===gen&&!stopping)launch(o,lv)},Math.min(10000,1000*crashes));tRestart.unref&&tRestart.unref();
    });
    if(!exitHook){exitHook=true;process.once('exit',()=>{for(const i of instances)i.killNow()})}
    instances.add(api);
    waitReady(my);
  }

  /* opt : {sources:[{name,url}] dômes à lire, web:true pour le WebRTC local, srt:false pour fermer le port SRT des téléphones} ; même demande = aucun redémarrage */
  /* ── Dômes à chaud ──
     Ajouter, changer ou retirer UN dôme ne redémarre plus MediaMTX (journal du 09/12 : 20 démarrages en 2 h 30, chacun coupait l'image de tous les dômes dans OBS et les téléphones en SRT).
     L'API locale le fait chemin par chemin ; `applied` = ce que le MediaMTX en marche possède vraiment. Si l'API ne répond pas : retour à l'ancien comportement (redémarrage). */
  const apiCall=(method,p,body)=>new Promise((res,rej)=>{
    const d=body?JSON.stringify(body):'';
    const rq=http.request({host:'127.0.0.1',port:ports.api,path:p,method,timeout:3000,headers:{Authorization:apiAuth,'Content-Type':'application/json','Content-Length':Buffer.byteLength(d)}},r=>{r.resume();r.on('end',()=>res(r.statusCode))});
    rq.on('timeout',()=>rq.destroy(new Error('délai')));rq.on('error',rej);rq.end(d)});
  const queue=f=>chain=chain.then(f,f);
  async function syncPaths(my){
    const want=pathMap(cur.sources),add=[],chg=[],del=[];
    for(const [n,v] of want)if(!applied.has(n))add.push(n);else if(!same(applied.get(n),v))chg.push(n);
    for(const n of applied.keys())if(!want.has(n))del.push(n);
    if(!add.length&&!chg.length&&!del.length)return true;
    if(level!==0)return false;                         /* configuration de secours : pas d'API */
    try{
      for(const n of del){const c=await apiCall('DELETE','/v3/config/paths/delete/'+n);if(my!==gen)return true;if(c!==200&&c!==404)return false;applied.delete(n)}
      for(const n of [...chg,...add]){
        let c=await apiCall('POST','/v3/config/paths/replace/'+n,want.get(n));
        if(c===404)c=await apiCall('POST','/v3/config/paths/add/'+n,want.get(n));
        if(my!==gen)return true;if(c!==200)return false;applied.set(n,want.get(n))}
    }catch{return false}
    log('native-paths',{add,chg,del});                 /* noms seulement : jamais d'adresse ni de mot de passe */
    return true}
  const restartNow=why=>{log('native-restart',{why});return stop().then(()=>{crashes=0;launch(cur,0)})};
  const setSources=list=>{
    cur.sources=list;                                  /* un redémarrage après plantage repart avec la liste à jour */
    if(st!=='running')return Promise.resolve();        /* en démarrage : rattrapé dès que MediaMTX est prêt */
    const my=gen;
    return queue(async()=>{if(my===gen&&st==='running'&&!await syncPaths(my))await restartNow('API des chemins indisponible')})};

  /* même code, mêmes réglages généraux : seuls les dômes ont pu changer → à chaud. Sinon redémarrage. */
  const start=(pin,opt={})=>{
    const o={pin:pin||null,sources:cleanSources(opt.sources),web:!!opt.web,srt:opt.srt!==false},sig=JSON.stringify({pin:o.pin,web:o.web,srt:o.srt});
    if(child&&(st==='starting'||st==='running')&&sig===curSig)return setSources(o.sources);
    log('native-restart',{why:whyRestart(cur,o)});   /* journal du 09/12 : 20 démarrages en 2 h 30, dont 7 en plein culte, sans qu'on sache lequel avait changé */
    return stop().then(()=>{crashes=0;curSig=sig;launch(o,0)});
  };
  const stop=()=>new Promise(res=>{
    clearT();noteFlux([],'serveur vidéo redémarré ou arrêté par TPR Live');
    const c=child;
    if(!c){if(st!=='off'){st='off';err=''}return res()}
    stopping=true;
    let done=false;const fin=()=>{if(!done){done=true;st='off';err='';paths=[];res()}};
    c.once('exit',fin);
    try{c.kill()}catch{}
    const k=setTimeout(()=>{try{c.kill('SIGKILL')}catch{}},3000);k.unref&&k.unref();
    const g=setTimeout(fin,5000);g.unref&&g.unref();
  });
  /* Arrêt immédiat et définitif (fermeture du serveur ou de l'application) : pas de relance, le port est libéré tout de suite */
  const killNow=()=>{const c=child;child=null;stopping=true;gen++;clearT();st='off';err='';paths=[];try{if(c)c.kill('SIGKILL')}catch{}};

  const streamId=(n,pin)=>'publish:cam'+n+(pin?':tpr:'+pin:'');
  const api={
    start,stop,killNow,available,
    configFile:()=>path.join(cfgDir(),'mediamtx.yml'),
    pid:()=>child?child.pid:0,
    ports:()=>({...ports}),
    binary:()=>absolute&&available()?binary:'',
    hosts,
    logs:()=>lines.slice(-25),
    streamId,
    phoneUrl:(n,host,pin)=>'srt://'+host+':'+ports.srt+'?streamid='+streamId(n,pin),
    obsUrl:n=>'rtsp://127.0.0.1:'+ports.rtsp+'/cam'+n,
    status:()=>({state:st,error:err,degraded:st!=='off'&&level>0,crashes,paths:paths.slice(),web:!!(cur&&cur.web&&level===0),ports:{srt:ports.srt,rtsp:ports.rtsp,web:ports.web}})
  };
  return api;
}

/* « À l'antenne » d'un dôme. La page /dome.html (dans OBS) envoie toutes les 2 s si sa source est visible à l'antenne (live : true/false) ou null si OBS ne le dit pas.
   Information récente (moins de 6 s) : on la croit. Sinon, ou si elle est inconnue : on se contente de « quelqu'un lit l'image » (OBS connecté). */
function tallyOnAir(t,readers,ready,now,ttl){
  if(!ready)return false;
  if(t&&typeof t.live==='boolean'&&now-t.ts<=(ttl||6000))return t.live;
  return readers>0}
/* Mesures envoyées par la page /dome.html (image réellement reçue dans OBS) : que des nombres plausibles, sinon refusées */
const num=(x,max)=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=max?Math.round(x*10)/10:null;
function cleanStats(b){
  if(!b||typeof b!=='object'||!/^[a-f0-9]{1,16}$/.test(String(b.cam||'')))return null;
  const o={cam:String(b.cam),fps:num(b.fps,240),jb:num(b.jb,60000),dec:num(b.dec,5000),kbps:num(b.kbps,1e6),w:num(b.w,16384),h:num(b.h,16384),drop:num(b.drop,1e9),lost:num(b.lost,1e9),frz:num(b.frz,1e9),live:b.live===true?true:b.live===false?false:null};
  return o.fps===null?null:o}
module.exports={create,buildConfig,cleanSources,hosts,PORTS,tallyOnAir,whyRestart,cleanStats};
