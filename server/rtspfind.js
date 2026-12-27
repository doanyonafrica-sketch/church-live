/* Recherche automatique de l'adresse vidéo (RTSP) d'une caméra IP dont on ne connaît ni la marque ni l'adresse du flux.
   Sert quand la caméra ne parle pas ONVIF (ou ne donne pas son flux) : TPR Live essaie, une par une, les adresses des marques courantes
   (Hikvision, Dahua, Reolink, TP-Link Tapo, Foscam, Axis, caméras génériques…) en envoyant un « DESCRIBE » RTSP, la question que pose tout lecteur vidéo.
   Une adresse est retenue quand la caméra répond « 200 » avec une description qui contient une piste vidéo.
   - Mot de passe : méthodes Digest (la plus courante) et Basic. Jamais d'identifiants « essayés au hasard » : seuls ceux saisis dans TPR Live
     sont envoyés, et la recherche s'arrête à la première réponse « refusé » (une caméra bloque son compte après quelques échecs).
   - Réseau : on ne contacte que l'adresse de la caméra enregistrée (déjà limitée au réseau local par camera.js).
   Sans dépendance. */
'use strict';
const net=require('net'),crypto=require('crypto');

/* Adresses les plus répandues : [flux principal, flux réduit (ou null)]. {u} et {p} : identifiant et mot de passe (certaines caméras les veulent dans l'adresse). */
const PATHS=[
  ['/stream1','/stream2'],                                                                         /* TP-Link Tapo, Imou, Foscam récentes, nombreuses caméras génériques */
  ['/Streaming/Channels/101','/Streaming/Channels/102'],                                           /* Hikvision et marques dérivées (Annke, Swann, Lorex…) */
  ['/cam/realmonitor?channel=1&subtype=0','/cam/realmonitor?channel=1&subtype=1'],                 /* Dahua, Amcrest, Imou, Lorex */
  ['/h264Preview_01_main','/h264Preview_01_sub'],                                                  /* Reolink */
  ['/live/ch00_0','/live/ch00_1'],
  ['/11','/12'],
  ['/onvif1','/onvif2'],
  ['/av0_0','/av0_1'],
  ['/profile1','/profile2'],
  ['/user={u}_password={p}_channel=1_stream=0.sdp?real_stream','/user={u}_password={p}_channel=1_stream=1.sdp?real_stream'],   /* caméras génériques (puce XM) */
  ['/videoMain','/videoSub'],                                                                      /* Foscam */
  ['/unicast/c1/s0/live','/unicast/c1/s1/live'],                                                   /* Uniview */
  ['/live/main','/live/sub'],
  ['/ISAPI/Streaming/channels/101','/ISAPI/Streaming/channels/102'],
  ['/h264/ch1/main/av_stream','/h264/ch1/sub/av_stream'],
  ['/ch1/main/av_stream','/ch1/sub/av_stream'],
  ['/live.sdp','/live2.sdp'],                                                                      /* Vivotek */
  ['/axis-media/media.amp',null],                                                                  /* Axis */
  ['/h264_ulaw.sdp',null],                                                                         /* téléphone Android avec l'application « IP Webcam » */
  ['/h264_pcm.sdp',null],
  ['/live/0/MAIN','/live/0/SUB'],
  ['/media/video1','/media/video2'],
  ['/MediaInput/h264',null],                                                                       /* Panasonic */
  ['/tcp/av0_0','/tcp/av0_1'],
  ['/ch0_0.h264','/ch0_1.h264'],
  ['/video1','/video2'],
  ['/ch0','/ch1'],
  ['/0','/1'],
  ['/live/ch0',null],
  ['/live',null],
  ['/mpeg4/ch1/main/av_stream',null],
  ['/live1.sdp',null],
  ['/profile2/media.smp','/profile3/media.smp'],                                                   /* Hanwha / Samsung */
  ['/play1.sdp','/play2.sdp'],                                                                     /* D-Link */
  ['/video.pro1','/video.pro2'],                                                                   /* Zavio */
  ['/Src/MediaInput/stream_1','/Src/MediaInput/stream_2'],                                         /* Panasonic récentes */
  ['/1/1','/1/2'],                                                                                 /* Tiandy */
  ['/rtsp_tunnel',null],                                                                           /* Bosch */
  ['/mobotix.h264',null],
  ['/CH001.sdp',null],                                                                             /* GeoVision */
  ['/video',null],
  ['/stream',null],
  ['/main',null],
  ['/h264',null],
  ['/',null]
];

class RtspError extends Error{constructor(m,code,auth){super(m);this.code=code;this.auth=!!auth}}

const md5=s=>crypto.createHash('md5').update(s).digest('hex');
const HASH={'MD5':md5,'SHA-256':s=>crypto.createHash('sha256').update(s).digest('hex')};
const tcpOpen=(host,port,ms=1500)=>new Promise(res=>{const s=net.connect({host,port,timeout:ms});
  const done=v=>{s.destroy();res(v)};s.on('connect',()=>done(true)).on('timeout',()=>done(false)).on('error',()=>done(false))});

/* Lit une réponse (RTSP ou HTTP) : {proto:'RTSP'|'HTTP'|'?', status, www:[…défis de mot de passe], body} ; null tant qu'elle n'est pas complète. */
function parse(buf,final){
  const txt=buf.toString('latin1'),i=txt.indexOf('\r\n\r\n');
  if(i<0)return null;
  const head=txt.slice(0,i),m=/^(RTSP|HTTP)\/\d\.\d\s+(\d{3})/.exec(head);
  if(!m)return{proto:'?',status:0,www:[],body:''};
  const www=[];let len=0;
  for(const l of head.split('\r\n').slice(1)){const k=l.indexOf(':');if(k<0)continue;const n=l.slice(0,k).trim().toLowerCase(),v=l.slice(k+1).trim();
    if(n==='www-authenticate')www.push(v);else if(n==='content-length')len=+v||0}
  const body=txt.slice(i+4);
  if(!final&&body.length<len)return null;   /* la description n'est pas encore arrivée en entier */
  return{proto:m[1],status:+m[2],www,body:len?body.slice(0,len):body}}
/* Une connexion vers la caméra, réutilisée pour la question suivante : le défi du mot de passe (nonce) est lié à la connexion chez beaucoup de serveurs
   (MediaMTX, caméras récentes) ; la réponse doit donc partir sur la même connexion. Si la caméra la ferme, on en rouvre une. */
function conn(host,port,ms){
  let s=null,buf=Buffer.alloc(0),pending=null,closed=true,cseq=0;
  const open=()=>{closed=false;buf=Buffer.alloc(0);s=net.connect({host,port});
    s.on('data',d=>{buf=Buffer.concat([buf,d]);if(pending){const r=parse(buf,buf.length>65536);if(r)pending(r)}});
    const gone=()=>{closed=true;if(pending)pending(parse(buf,true))};
    s.on('end',()=>{closed=true});   /* la caméra a fermé son côté : on ne réutilise pas cette connexion */
    s.on('error',gone);s.on('close',gone)};
  return{
    send(url,auth){
      return new Promise(res=>{
        if(!s||closed||s.destroyed)open();
        buf=Buffer.alloc(0);
        let t;const fin=v=>{if(!pending)return;pending=null;clearTimeout(t);res(v)};
        pending=fin;t=setTimeout(()=>fin(parse(buf,true)),ms);
        const w=()=>{try{s.write('DESCRIBE '+url+' RTSP/1.0\r\nCSeq: '+(++cseq)+'\r\nUser-Agent: TPR-Live\r\nAccept: application/sdp\r\n'+(auth?'Authorization: '+auth+'\r\n':'')+'\r\n')}catch{fin(null)}};
        if(s.connecting)s.once('connect',w);else w()})},
    close(){closed=true;try{s&&s.destroy()}catch{}}}}

/* En-tête « Authorization » pour répondre au défi de la caméra (Digest de préférence, sinon Basic) */
function authFor(www,user,pass,url){
  /* Digest : MD5 (le plus répandu) ou SHA-256 ; les caméras récentes annoncent « algorithm » et veulent le retrouver dans la réponse */
  const dg=www.filter(x=>/^digest\b/i.test(x)).map(x=>{const p={};x.replace(/(\w+)=(?:"([^"]*)"|([^,\s]*))/g,(_,k,a,b)=>{p[k.toLowerCase()]=a!=null?a:b;return ''});return p})
    .filter(p=>!p.algorithm||HASH[String(p.algorithm).toUpperCase()]);
  const p=dg.find(x=>!x.algorithm||/^md5$/i.test(x.algorithm))||dg[0],bas=www.find(x=>/^basic\b/i.test(x));
  if(p){
    const H=HASH[p.algorithm?String(p.algorithm).toUpperCase():'MD5'],realm=p.realm||'',nonce=p.nonce||'',ha1=H(user+':'+realm+':'+pass),ha2=H('DESCRIBE:'+url);
    let resp,extra='';
    if(/\bauth\b/.test(p.qop||'')){const nc='00000001',cn=crypto.randomBytes(8).toString('hex');
      resp=H(ha1+':'+nonce+':'+nc+':'+cn+':auth:'+ha2);extra=', qop=auth, nc='+nc+', cnonce="'+cn+'"'}
    else resp=H(ha1+':'+nonce+':'+ha2);
    return'Digest username="'+user+'", realm="'+realm+'", nonce="'+nonce+'", uri="'+url+'", response="'+resp+'"'+(p.algorithm?', algorithm="'+p.algorithm+'"':'')+(p.opaque?', opaque="'+p.opaque+'"':'')+extra}
  if(bas)return'Basic '+Buffer.from(user+':'+pass).toString('base64');
  return null}

/* Encodage de la première piste vidéo de la description (« H264 », « H265 »…) ; '' s'il n'y a pas de vidéo */
function videoOf(sdp){
  for(const m of String(sdp).split(/\r?\nm=/).slice(1)){
    if(!/^video\b/i.test(m))continue;
    const r=/a=rtpmap:\d+\s+([A-Za-z0-9-]+)\//.exec(m),n=r?r[1].toUpperCase():'';
    return n==='HEVC'?'H265':(n||'VIDEO')}
  return''}

/* Essaie une adresse. état : 'ok' (flux vidéo trouvé), 'no' (pas cette adresse), 'novideo', 'none' (ce port ne parle pas RTSP),
   'need-auth' (la caméra veut un identifiant que nous n'avons pas), 'bad-auth' (identifiant refusé) */
async function probe(host,port,p,{user,pass,ms}){
  const url='rtsp://'+host+':'+port+p,c=conn(host,port,ms);
  try{
    let r=await c.send(url,null);
    if(!r||r.proto!=='RTSP')return{state:'none'};
    if(r.status===401){
      if(!user)return{state:'need-auth'};
      const a=authFor(r.www,user,pass,url);if(!a)return{state:'need-auth'};
      await new Promise(x=>setTimeout(x,25));   /* laisse arriver la fermeture éventuelle de la connexion par la caméra */
      r=await c.send(url,a);   /* même connexion que le défi (nouvelle si la caméra a fermé la sienne) */
      if(!r){c.close();r=await c.send(url,a)}   /* connexion coupée par la caméra après le défi : une seconde chance sur une connexion neuve */
      if(!r)return{state:'bad-auth'};   /* plus aucune réponse après l'identifiant : la caméra le refuse en coupant la connexion */
      if(r.proto!=='RTSP')return{state:'none'};
      if(r.status===401)return{state:'bad-auth'}}
    if(r.status===200){const enc=videoOf(r.body);return enc?{state:'ok',url,enc}:{state:'novideo'}}
    return{state:'no'}}
  finally{c.close()}}

/* Cherche l'adresse vidéo. Renvoie {port, main, sub, enc} (adresses sans identifiants : camera.js les ajoute).
   Échecs (RtspError) : code 'noport' (aucun port vidéo ne répond), 'auth' (identifiant manquant ou refusé), 'notfound' (la caméra répond, adresse inconnue). */
async function find({host,user='',pass='',ports=[554,8554],paths=PATHS,ms=2500,conc=6,maxMs=25000,tcp=tcpOpen}={}){
  const deadline=Date.now()+maxMs,uniq=[...new Set(ports.map(Number).filter(p=>p>0&&p<65536))];
  const up=await Promise.all(uniq.map(p=>tcp(host,p)));const open=uniq.filter((p,i)=>up[i]);
  if(!open.length)throw new RtspError('Aucun port vidéo (RTSP) ne répond sur '+host+'.','noport');
  const sub=p=>p.replace(/\{u\}/g,encodeURIComponent(user)).replace(/\{p\}/g,encodeURIComponent(pass)),o={user,pass,ms};
  let speaks=false;
  for(const port of open){
    /* 1) un seul essai pour savoir si le port parle RTSP et si l'identifiant est accepté (jamais plusieurs essais avec un mauvais mot de passe) */
    const first=await probe(host,port,sub(paths[0][0]),o);
    if(first.state==='none')continue;
    speaks=true;
    if(first.state==='need-auth')throw new RtspError('La caméra demande un nom d\'utilisateur et un mot de passe : saisissez-les dans les Réglages de la caméra.','auth',true);
    if(first.state==='bad-auth')throw new RtspError('Utilisateur ou mot de passe refusé par la caméra.','auth',true);
    /* 2) les autres adresses, par lots : on garde la première de la liste qui répond */
    let hit=first.state==='ok'?{i:0,r:first}:null;
    for(let k=1;!hit&&k<paths.length&&Date.now()<deadline;k+=conc){
      const idx=[];for(let i=k;i<Math.min(paths.length,k+conc);i++)idx.push(i);
      const rs=await Promise.all(idx.map(i=>probe(host,port,sub(paths[i][0]),o)));
      const bad=rs.find(x=>x.state==='bad-auth'||x.state==='need-auth');
      if(bad)throw new RtspError('Utilisateur ou mot de passe refusé par la caméra.','auth',true);
      const j=rs.findIndex(x=>x.state==='ok');if(j>=0)hit={i:idx[j],r:rs[j]}}
    if(hit){
      const out={port,main:hit.r.url,sub:hit.r.url,enc:hit.r.enc};
      const sp=paths[hit.i][1];
      if(sp){const s2=await probe(host,port,sub(sp),o);if(s2.state==='ok')out.sub=s2.url}   /* flux réduit : moins de réseau pour l'aperçu */
      return out}}
  if(speaks)throw new RtspError('La caméra répond, mais TPR Live n\'a pas trouvé son adresse vidéo (RTSP). Saisissez-la dans les Réglages de la caméra.','notfound');
  throw new RtspError('Aucun flux vidéo (RTSP) sur '+host+' (ports '+open.join(', ')+').','noport')}

module.exports={find,probe,videoOf,authFor,PATHS,RtspError};
