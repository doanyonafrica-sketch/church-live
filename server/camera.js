/* Caméras IP (dômes / PTZ) : commande par ONVIF et image en direct dans la fenêtre du PC.
   - ONVIF : protocole standard compris par la grande majorité des caméras IP (Hikvision, Dahua, TP-Link Tapo, Reolink, Axis, V380 Pro, etc.).
   - Image : le flux RTSP de la caméra est converti en MJPEG par ffmpeg (navigateurs et Electron ne lisent pas le RTSP).
   Tout est réservé au PC lui-même (127.0.0.1) : un téléphone du réseau ne peut ni lire ni modifier les caméras. */
const {localRequestOk}=require('./security');
const {discover}=require('./discover');
const {find:findRtsp}=require('./rtspfind');
const {diagnose,tcpTime,ping:sysPing}=require('./panne');
const {createWatch}=require('./camwatch');
const ALIM=require('./alim'),ATEST=require('./alimtest'),{createBlackbox}=require('./blackbox'),NI=require('./netinfo'),DSC=require('./discover');
/* Une adresse proposée ne doit JAMAIS contenir le mot de passe, quelle que soit la façon dont il est encodé : tel quel, encodeURIComponent, ou « % » partout (« ! » devient %21, que encodeURIComponent laisse passer) */
const hasPass=(url,pw)=>{if(!pw)return false;const u=String(url);let d=u;try{d=decodeURIComponent(u)}catch{}
  return u.includes(pw)||d.includes(pw)||u.toLowerCase().includes(encodeURIComponent(pw).toLowerCase())};
const http=require('http'),net=require('net'),crypto=require('crypto'),fs=require('fs'),os=require('os'),path=require('path'),{spawn}=require('child_process');

/* ───────────── Sécurité ───────────── */
/* On n'accepte que des adresses du réseau local : le serveur ne doit pas pouvoir être utilisé pour joindre Internet. */
const isLan=h=>{const m=/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(h||''));if(!m)return false;
  const [a,b,c,d]=m.slice(1).map(Number);if([a,b,c,d].some(n=>n>255))return false;
  return a===10||a===127||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===169&&b===254)};
/* Adresses vidéo acceptées à la main : RTSP, RTMP, SRT, HTTP (MJPEG ou HLS). Hors RTSP, seulement une caméra du réseau local. null = refusée. */
const videoUrl=v=>{const s=String(v||'').trim().slice(0,300);if(/^rtsps?:\/\//i.test(s))return s;
  if(!/^(rtmps?|srt|https?):\/\//i.test(s))return null;try{return isLan(new URL(s).hostname)?s:null}catch{return null}};
const inputArgs=u=>/^rtsps?:/i.test(u)?['-rtsp_transport','tcp']:[];
const urlPort=u=>{try{const x=new URL(u);return +x.port||({'rtmp:':1935,'http:':80,'https:':443}[x.protocol])||0}catch{return 0}};
const isLocalReq=q=>{const a=q.socket.remoteAddress||'';return a==='127.0.0.1'||a==='::1'||a==='::ffff:127.0.0.1'};

/* ───────────── XML minimal (pas de dépendance) ───────────── */
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const tag=(x,n)=>{const m=new RegExp('<(?:[\\w-]+:)?'+n+'\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?'+n+'>').exec(x);return m?m[1].trim():null};
const attr=(a,n)=>{const m=new RegExp('\\b'+n+'="([^"]*)"').exec(a);return m?m[1]:null};
const all=(x,n)=>{const re=new RegExp('<(?:[\\w-]+:)?'+n+'\\b([^>]*?)(?:/>|>([\\s\\S]*?)</(?:[\\w-]+:)?'+n+'>)','g'),o=[];let m;while((m=re.exec(x)))o.push({attrs:m[1]||'',body:m[2]||''});return o};
const unesc=s=>String(s).replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'");

/* Vérifie vite (1,5 s) qu'un port répond, pour ne pas attendre 6 s par port sur une adresse injoignable */
const tcpOpen=(host,port,ms=1500)=>new Promise(res=>{const s=net.connect({host,port,timeout:ms});
  const done=v=>{s.destroy();res(v)};s.on('connect',()=>done(true)).on('timeout',()=>done(false)).on('error',()=>done(false))});

/* ───────────── Client ONVIF ───────────── */
const NS='xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:tds="http://www.onvif.org/ver10/device/wsdl" xmlns:trt="http://www.onvif.org/ver10/media/wsdl" xmlns:tptz="http://www.onvif.org/ver20/ptz/wsdl" xmlns:timg="http://www.onvif.org/ver20/imaging/wsdl" xmlns:tt="http://www.onvif.org/ver10/schema"';
const WSSE='http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd',WSU='http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd',PW='http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#';
function header(user,pass,offset,mode){
  if(!user)return '';
  const nonce=crypto.randomBytes(16),created=new Date(Date.now()+(offset||0)).toISOString().replace(/\.\d+Z$/,'Z');
  const pw=mode==='text'?esc(pass):crypto.createHash('sha1').update(Buffer.concat([nonce,Buffer.from(created+pass)])).digest('base64');
  return '<s:Header><Security xmlns="'+WSSE+'" s:mustUnderstand="1"><UsernameToken><Username>'+esc(user)+'</Username><Password Type="'+PW+(mode==='text'?'PasswordText':'PasswordDigest')+'">'+pw+'</Password><Nonce EncodingType="'+WSSE.replace('secext-1.0.xsd','soap-message-security-1.0#Base64Binary')+'">'+nonce.toString('base64')+'</Nonce><Created xmlns="'+WSU+'">'+created+'</Created></UsernameToken></Security></s:Header>'}
/* Node garde les connexions ouvertes ; beaucoup de caméras les ferment sans prévenir. Une connexion déjà utilisée qui tombe : on renvoie une fois, sur une neuve. */
function post(url,xml,timeout=6000,again=true){
  return new Promise((res,rej)=>{
    const u=new URL(url),q=http.request({hostname:u.hostname,port:u.port||80,path:u.pathname+u.search,method:'POST',timeout,
      headers:{'Content-Type':'application/soap+xml; charset=utf-8','Content-Length':Buffer.byteLength(xml)},...(again?{}:{agent:false})},r=>{
      let b='';r.setEncoding('utf8');r.on('data',d=>{b+=d;if(b.length>2e6)q.destroy()});r.on('end',()=>res({status:r.statusCode,body:b}))});
    q.on('timeout',()=>q.destroy(new Error('La caméra ne répond pas (délai dépassé).')));
    q.on('error',e=>again&&q.reusedSocket&&(e.code==='ECONNRESET'||e.code==='EPIPE')?post(url,xml,timeout,false).then(res,rej):rej(e.code==='ECONNREFUSED'?new Error('Connexion refusée : mauvais port ?'):e.code==='EHOSTUNREACH'||e.code==='ENETUNREACH'?new Error('Caméra introuvable sur le réseau (adresse IP ?).'):e));
    q.end(xml)});
}
class OnvifError extends Error{constructor(m,auth){super(m);this.auth=!!auth}}
/* Appel SOAP : essaie le mot de passe haché (standard), puis en clair (certaines caméras anciennes). */
async function call(c,url,body,ms){
  const modes=c.user?(c.mode?[c.mode]:['digest','text']):[null];let last;
  for(const mode of modes){
    const xml='<?xml version="1.0" encoding="utf-8"?><s:Envelope '+NS+'>'+header(c.user,c.pass,c.offset,mode)+'<s:Body>'+body+'</s:Body></s:Envelope>';
    const r=await post(url,xml,ms);
    if(r.status>=200&&r.status<300&&!/<(?:\w+:)?Fault\b/.test(r.body)){if(mode)c.mode=mode;return r.body}
    const reason=unesc(tag(r.body,'Text')||tag(r.body,'Reason')||'');
    const auth=r.status===401||/NotAuthorized|Sender not Authorized|authoriz|authent/i.test(r.body);
    last=new OnvifError(auth?'Utilisateur ou mot de passe refusé par la caméra.':(reason||'Réponse inattendue de la caméra (HTTP '+r.status+').'),auth);
    if(!auth)break;
  }
  throw last;
}
/* Remplace l'adresse annoncée par la caméra (parfois fausse derrière un routeur) par celle qu'on connaît. */
const fixHost=(u,host)=>{try{const x=new URL(u);x.hostname=host;return x.toString()}catch{return u}};

/* Ouvre une session : décalage d'horloge, services Media/PTZ, profils, flux RTSP. */
async function open(cam){
  const c={host:cam.host,port:+cam.port||80,user:cam.user||'',pass:cam.pass||'',offset:0,mode:null};
  const dev='http://'+c.host+':'+c.port+'/onvif/device_service';
  try{const t=await post(dev,'<?xml version="1.0"?><s:Envelope '+NS+'><s:Body><tds:GetSystemDateAndTime/></s:Body></s:Envelope>');
    const u=tag(t.body,'UTCDateTime');if(u){const n=k=>+tag(tag(u,'Time')||'',k)||0,d=k=>+tag(tag(u,'Date')||'',k)||0;
      const ms=Date.UTC(d('Year'),d('Month')-1,d('Day'),n('Hour'),n('Minute'),n('Second'));if(ms>0)c.offset=ms-Date.now()}}
  catch(e){if(/Connexion|introuvable|délai/.test(e.message))throw e}
  let media=null,ptz=null,imaging=null,info={};
  try{const x=await call(c,dev,'<tds:GetCapabilities><tds:Category>All</tds:Category></tds:GetCapabilities>');
    const m=tag(x,'Media'),p=tag(x,'PTZ'),im=tag(x,'Imaging');media=m&&tag(m,'XAddr');ptz=p&&tag(p,'XAddr');imaging=im&&tag(im,'XAddr')}
  catch(e){if(e.auth)throw e}
  media=media?fixHost(unesc(media),c.host):'http://'+c.host+':'+c.port+'/onvif/media_service';
  ptz=ptz?fixHost(unesc(ptz),c.host):null;
  imaging=imaging?fixHost(unesc(imaging),c.host):null;
  try{const x=await call(c,dev,'<tds:GetDeviceInformation/>');info={manufacturer:tag(x,'Manufacturer'),model:tag(x,'Model'),firmware:tag(x,'FirmwareVersion')}}catch{}
  /* Réseau de la caméra, lu chez elle : sa vraie MAC et si elle prend son adresse à la box (DHCP) ou l'a fixe. Lecture seule ; facultatif (beaucoup de caméras bon marché ne répondent pas). */
  let net=null;
  try{const x=await call(c,dev,'<tds:GetNetworkInterfaces/>');
    for(const n of all(x,'NetworkInterfaces')){
      const mac=String(tag(n.body,'HwAddress')||'').toLowerCase().replace(/-/g,':'),v4=tag(n.body,'IPv4')||'',ip=tag(v4,'Address')||'';
      if(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(mac)&&(!net||ip===c.host))net={mac,dhcp:/^true$/i.test(tag(v4,'DHCP')||'')}}}
  catch(e){if(e.auth)throw e}
  const px=await call(c,media,'<trt:GetProfiles/>');
  const profiles=all(px,'Profiles').map(p=>{const w=+tag(tag(p.body,'Resolution')||'','Width')||0,h=+tag(tag(p.body,'Resolution')||'','Height')||0;
    return{token:attr(p.attrs,'token'),name:tag(p.body,'Name')||attr(p.attrs,'token'),w,h,ptz:/PTZConfiguration/.test(p.body),vs:tag(tag(p.body,'VideoSourceConfiguration')||'','SourceToken')||'',enc:String(tag(tag(p.body,'VideoEncoderConfiguration')||'','Encoding')||'').toUpperCase()}}).filter(p=>p.token);
  if(!profiles.length)throw new OnvifError('La caméra n\'a renvoyé aucun profil vidéo.');
  const byRes=[...profiles].sort((a,b)=>b.w*b.h-a.w*a.h);
  const main=byRes[0],sub=byRes.find(p=>p.w*p.h>0&&p.w*p.h<main.w*main.h&&p.w>=320)||main;
  const uri=async p=>{try{const x=await call(c,media,'<trt:GetStreamUri><trt:StreamSetup><tt:Stream>RTP-Unicast</tt:Stream><tt:Transport><tt:Protocol>RTSP</tt:Protocol></tt:Transport></trt:StreamSetup><trt:ProfileToken>'+esc(p.token)+'</trt:ProfileToken></trt:GetStreamUri>');
    const u=fixHost(unesc(tag(tag(x,'MediaUri')||x,'Uri')||''),c.host);return /^rtsps?:\/\//i.test(u)?u:null}   /* jamais file:, concat:… donnés à ffmpeg par un faux appareil */catch{return null}};
  const [rtspMain,rtspSub]=await Promise.all([uri(main),sub===main?null:uri(sub)]);
  const ptzProfile=profiles.find(p=>p.ptz)||main;
  return{c,media,ptz,info,net,profiles,main,sub,enc:main.enc,rtspMain,rtspSub:rtspSub||rtspMain,ptzToken:ptzProfile.token,canPtz:!!ptz&&profiles.some(p=>p.ptz),imaging,vs:(profiles.find(p=>p.vs)||{}).vs||'',canImaging:!!imaging&&!!(profiles.find(p=>p.vs)||{}).vs};
}
const withAuth=(u,user,pass)=>{if(!u)return null;try{const x=new URL(u);if(user){x.username=user;x.password=pass||''}return x.toString()}catch{return u}};

/* Commandes PTZ */
const clamp=v=>Math.max(-1,Math.min(1,+v||0));
const ptzCall=(s,body,ms)=>{if(!s.ptz)throw new OnvifError('Cette caméra ne propose pas de commande de rotation (PTZ) par ONVIF.');return call(s.c,s.ptz,body,ms)};
const QUICK=2500;   /* mouvement et STOP : au-delà, l'ordre est périmé (l'interface le renouvelle) */
const T=s=>'<tptz:ProfileToken>'+esc(s.ptzToken)+'</tptz:ProfileToken>';
const num=v=>Math.round(clamp(v)*1000)/1000;
const spd=(sp)=>{sp=Math.max(.05,Math.min(1,+sp||0));return '<tptz:Speed><tt:PanTilt x="'+sp+'" y="'+sp+'"/><tt:Zoom x="'+sp+'"/></tptz:Speed>'};
/* Certaines caméras refusent l'élément « Speed » : on réessaie sans (le déplacement se fait alors à la vitesse de la caméra). */
const withSpeed=async(f,sp,s)=>{if(!sp)return f('');try{return await f(spd(sp))}catch(e){if(e.auth)throw e;const r=await f('');if(s&&e instanceof OnvifError)s.c.noSpeed=true;return r}};   /* noSpeed : la caméra va aux positions à SA vitesse (signalé quand les mouvements sont limités) */
const posOf=x=>{const p=tag(x,'Position')||'',pt=all(p,'PanTilt')[0],z=all(p,'Zoom')[0];
  const n=(a,k)=>{const v=a&&attr(a.attrs,k);return v==null||v===''||isNaN(+v)?null:+v};
  const pan=n(pt,'x'),tilt=n(pt,'y'),zoom=n(z,'x');return pan==null&&tilt==null&&zoom==null?null:{pan:pan||0,tilt:tilt||0,zoom:zoom||0}};
const PTZ={
  /* Délai de sécurité : la caméra s'arrête SEULE `sec` secondes après le dernier ordre (élément « Timeout » de ContinuousMove) si le lien tombe, au lieu de tourner jusqu'en butée.
     L'interface renouvelle l'ordre toutes les 0,7 s tant que le manche est tenu. Une caméra qui refuse l'élément : on rejoue l'ordre sans, et on s'en souvient (c.noTimeout). */
  async move(s,x,y,z,sec=2){
    const c=s.c,zooming=clamp(z)!==0;
    const send=(noT,noZ)=>ptzCall(s,'<tptz:ContinuousMove>'+T(s)+'<tptz:Velocity><tt:PanTilt x="'+clamp(x)+'" y="'+clamp(y)+'"/>'+(noZ?'':'<tt:Zoom x="'+clamp(z)+'"/>')+'</tptz:Velocity>'+(noT?'':'<tptz:Timeout>PT'+sec+'S</tptz:Timeout>')+'</tptz:ContinuousMove>',QUICK);
    /* formes de l'ordre, de la plus complète à la plus simple ; sans l'élément Zoom (caméra sans zoom) seulement si on ne zoome pas */
    const forms=[[false,false],[true,false],[false,true],[true,true]].filter(([t,n])=>(t||!c.noTimeout)&&(zooming?!n:n||!c.noZoom));
    let err;
    for(const [t,n] of forms){try{const r=await send(t,n);if(t)c.noTimeout=true;if(n)c.noZoom=true;return r}
      catch(e){if(!(e instanceof OnvifError)||e.auth)throw e;err=err||e}}
    throw err},
  stop:s=>ptzCall(s,'<tptz:Stop>'+T(s)+'<tptz:PanTilt>true</tptz:PanTilt><tptz:Zoom>true</tptz:Zoom></tptz:Stop>',QUICK),
  home:(s,sp)=>withSpeed(speed=>ptzCall(s,'<tptz:GotoHomePosition>'+T(s)+speed+'</tptz:GotoHomePosition>'),sp,s),
  goto:(s,tok,sp)=>withSpeed(speed=>ptzCall(s,'<tptz:GotoPreset>'+T(s)+'<tptz:PresetToken>'+esc(tok)+'</tptz:PresetToken>'+speed+'</tptz:GotoPreset>'),sp,s),
  /* position actuelle (−1…1 ; zoom 0…1) : sert à lire la position et à mémoriser une position quand la caméra n'a pas de mémoire interne */
  async status(s){const x=await ptzCall(s,'<tptz:GetStatus>'+T(s)+'</tptz:GetStatus>');const p=posOf(x);
    if(!p)throw new OnvifError('Cette caméra ne donne pas sa position.');return p},
  absolute:(s,p,sp)=>withSpeed(speed=>ptzCall(s,'<tptz:AbsoluteMove>'+T(s)+'<tptz:Position><tt:PanTilt x="'+num(p.pan)+'" y="'+num(p.tilt)+'"/><tt:Zoom x="'+Math.max(0,Math.min(1,+p.zoom||0))+'"/></tptz:Position>'+speed+'</tptz:AbsoluteMove>'),sp,s),
  async presets(s){const x=await ptzCall(s,'<tptz:GetPresets>'+T(s)+'</tptz:GetPresets>');
    return all(x,'Preset').map(p=>({token:attr(p.attrs,'token'),name:unesc(tag(p.body,'Name')||'')||('Position '+attr(p.attrs,'token'))})).filter(p=>p.token)},
  async save(s,name,tok){const x=await ptzCall(s,'<tptz:SetPreset>'+T(s)+(name?'<tptz:PresetName>'+esc(name)+'</tptz:PresetName>':'')+(tok?'<tptz:PresetToken>'+esc(tok)+'</tptz:PresetToken>':'')+'</tptz:SetPreset>');
    return tag(x,'PresetToken')},
  remove:(s,tok)=>ptzCall(s,'<tptz:RemovePreset>'+T(s)+'<tptz:PresetToken>'+esc(tok)+'</tptz:PresetToken></tptz:RemovePreset>'),
};

/* Réglage de l'image (service ONVIF « Imaging ») : mise au point, luminosité */
const imgCall=(s,body)=>{if(!s.canImaging)throw new OnvifError('Cette caméra ne propose pas le réglage de l\'image par ONVIF.');return call(s.c,s.imaging,body)};
const V=s=>'<timg:VideoSourceToken>'+esc(s.vs)+'</timg:VideoSourceToken>';
const IMG={
  async get(s){
    const [a,b]=await Promise.allSettled([imgCall(s,'<timg:GetImagingSettings>'+V(s)+'</timg:GetImagingSettings>'),imgCall(s,'<timg:GetOptions>'+V(s)+'</timg:GetOptions>')]);
    const out={brightness:null,focusMode:''};
    if(a.status==='fulfilled'){const v=tag(a.value,'Brightness');if(v!=null&&!isNaN(+v))out.brightness={v:+v};out.focusMode=String(tag(tag(a.value,'Focus')||'','AutoFocusMode')||'').toUpperCase()}
    if(out.brightness&&b.status==='fulfilled'){const o=tag(b.value,'Brightness'),mn=+tag(o||'','Min'),mx=+tag(o||'','Max');if(o&&isFinite(mn)&&isFinite(mx)&&mx>mn)Object.assign(out.brightness,{min:mn,max:mx});else out.brightness=null}
    else out.brightness=null;
    if(a.status==='rejected'&&a.reason&&a.reason.auth)throw a.reason;
    return out},
  set:(s,inner)=>imgCall(s,'<timg:SetImagingSettings>'+V(s)+'<timg:ImagingSettings>'+inner+'</timg:ImagingSettings></timg:SetImagingSettings>'),
  brightness:(s,v)=>IMG.set(s,'<tt:Brightness>'+(+v)+'</tt:Brightness>'),
  autofocus:s=>IMG.set(s,'<tt:Focus><tt:AutoFocusMode>AUTO</tt:AutoFocusMode></tt:Focus>'),
  async focus(s,dir){
    if(!dir)return imgCall(s,'<timg:Stop>'+V(s)+'</timg:Stop>');
    try{await IMG.set(s,'<tt:Focus><tt:AutoFocusMode>MANUAL</tt:AutoFocusMode></tt:Focus>')}catch(e){if(e.auth)throw e}   /* le réglage manuel doit être autorisé avant de bouger */
    return imgCall(s,'<timg:Move>'+V(s)+'<timg:Focus><tt:Continuous><tt:Speed>'+(dir>0?.5:-.5)+'</tt:Speed></tt:Continuous></timg:Focus></timg:Move>')},
  /* position de mise au point (si la caméra la donne) : sert à retrouver une mise au point manuelle */
  async focusPos(s){const x=await imgCall(s,'<timg:GetStatus>'+V(s)+'</timg:GetStatus>');const v=tag(tag(x,'FocusStatus20')||x,'Position');return v!=null&&isFinite(+v)?+v:null},
  focusAbs:(s,v)=>imgCall(s,'<timg:Move>'+V(s)+'<timg:Focus><tt:Absolute><tt:Position>'+(+v)+'</tt:Position></tt:Absolute></timg:Focus></timg:Move>')
};
/* Réglages d'image mémorisés avec une position : luminosité et mise au point (automatique, ou manuelle avec sa position quand la caméra la donne).
   Tout est « au mieux » : une caméra qui ne sait pas faire l'une de ces choses ne bloque jamais la position. */
async function readSettings(s){
  if(!s.canImaging)return null;
  try{const g=await IMG.get(s),o={};
    if(g.brightness&&isFinite(g.brightness.v))o.brightness=g.brightness.v;
    if(g.focusMode==='AUTO'||g.focusMode==='MANUAL')o.focus=g.focusMode;
    if(o.focus==='MANUAL'){try{const fp=await IMG.focusPos(s);if(fp!=null)o.focusPos=fp}catch(e){if(e.auth)throw e}}
    return Object.keys(o).length?o:null}
  catch(e){if(e.auth)throw e;return null}}
async function applySettings(s,o,delay=2500){
  if(!o||!s.canImaging)return;
  if(o.brightness!=null){try{await IMG.brightness(s,o.brightness)}catch{}}
  if(o.focus==='AUTO'){try{await IMG.autofocus(s)}catch{}}
  else if(o.focus==='MANUAL'&&o.focusPos!=null){   /* on attend que la caméra soit arrivée avant de régler la mise au point */
    await new Promise(r=>{const t=setTimeout(r,delay);if(t.unref)t.unref()});
    try{await IMG.set(s,'<tt:Focus><tt:AutoFocusMode>MANUAL</tt:AutoFocusMode></tt:Focus>');await IMG.focusAbs(s,o.focusPos)}catch{}}}
/* Vignette : une image du flux (ffmpeg, une seule image, 320 px de large). Renvoie null si la caméra ne donne pas d'image. */
function snapshot(url,ms=8000){
  return new Promise(res=>{
    let p,done=false,t;const out=[];const fin=b=>{if(done)return;done=true;clearTimeout(t);try{p&&quit(p)}catch{}res(b)};
    try{p=spawn(ffmpegPath(),['-hide_banner','-loglevel','error',...inputArgs(url),'-i',url,'-frames:v','1','-an','-vf','scale=320:-2','-q:v','5','-f','image2pipe','-c:v','mjpeg','pipe:1'],{stdio:['pipe','pipe','ignore'],windowsHide:true})}catch{return res(null)}
    p.stdout.on('data',d=>{out.push(d)});if(p.stdin)p.stdin.on('error',()=>{});p.on('error',()=>fin(null));
    p.on('close',()=>{const b=Buffer.concat(out);fin(b.length>200&&b[0]===0xff&&b[1]===0xd8?b:null)});
    t=setTimeout(()=>fin(null),ms)})}

/* ───────────── ffmpeg : RTSP → MJPEG ───────────── */
function ffmpegPath(){try{return require('ffmpeg-static').replace('app.asar'+path.sep,'app.asar.unpacked'+path.sep)}catch{return 'ffmpeg'}}
/* Arrêt propre d'ffmpeg : la touche « q » lui fait fermer la session RTSP (TEARDOWN), donc la caméra libère sa place tout de suite au lieu de garder une session fantôme (souvent ~60 s) ; arrêt forcé seulement si rien ne se passe en 1,5 s */
function quit(p){if(!p||p.exitCode!==null||p.signalCode)return;
  try{p.stdin.write('q')}catch{}
  const t=setTimeout(()=>{try{p.kill('SIGKILL')}catch{}},1500);if(t.unref)t.unref();p.once('close',()=>clearTimeout(t))}
const HOLD=30000;   /* l'aperçu quitté reste ouvert 30 s : passer d'un onglet à l'autre ne rouvre pas la connexion vidéo de la caméra */
class Streams{
  constructor(){this.m=new Map()}
  add(id,url,res){
    let s=this.m.get(id);
    if(s&&s.url!==url){this.kill(id);s=null}
    if(!s){
      const p=spawn(ffmpegPath(),['-hide_banner','-loglevel','error',...inputArgs(url),'-fflags','nobuffer','-flags','low_delay','-i',url,
        '-an','-vf','scale=960:-2','-r','10','-c:v','mjpeg','-q:v','6','-f','mpjpeg','-boundary_tag','frame','pipe:1'],{stdio:['pipe','pipe','pipe'],windowsHide:true});
      s={url,p,clients:new Set(),err:'',got:false,timer:null};this.m.set(id,s);if(p.stdin)p.stdin.on('error',()=>{});
      p.stdout.on('data',d=>{s.got=true;for(const r of s.clients){if(r.writableLength>1<<21){r.destroy();s.clients.delete(r)}else r.write(d)}});
      p.stderr.on('data',d=>{s.err=(s.err+d).slice(-600)});
      p.on('error',e=>{s.err=e.code==='ENOENT'?'ffmpeg introuvable':e.message});
      p.on('close',()=>{for(const r of s.clients)r.end();s.clients.clear();if(this.m.get(id)===s)this.m.delete(id)});
    }
    clearTimeout(s.timer);s.clients.add(res);
    res.on('close',()=>{s.clients.delete(res);if(!s.clients.size)s.timer=setTimeout(()=>this.kill(id,s),HOLD)});
  }
  kill(id,s=this.m.get(id),hard=false){if(!s)return;clearTimeout(s.timer);if(hard){try{s.p.kill('SIGKILL')}catch{}}else quit(s.p);if(this.m.get(id)===s)this.m.delete(id)}
  killAll(){for(const id of [...this.m.keys()])this.kill(id,undefined,true)}
}

/* ───────────── Stockage ───────────── */
/* cipher (facultatif) : {enc(texte)→base64, dec(base64)→texte}. Fourni par l'application Windows (chiffrement lié à la session de l'utilisateur) :
   les mots de passe des caméras ne sont plus écrits en clair dans cameras.json. Un ancien fichier en clair est converti au premier enregistrement. */
function store(dir,cipher){
  const f=path.join(dir,'cameras.json');let list=[];
  try{list=JSON.parse(fs.readFileSync(f,'utf8'))}catch{}
  if(!Array.isArray(list))list=[];
  const isEnc=p=>typeof p==='string'&&p.startsWith('enc:');
  for(const c of list)if(isEnc(c.pass)){try{c.pass=cipher?cipher.dec(c.pass.slice(4)):''}catch{c.pass=''}}   /* illisible (autre session) : on redemandera le mot de passe */
  let frozen=false;   /* sauvegarde restaurée : la liste en mémoire ne doit plus écraser le fichier avant le redémarrage */
  const save=()=>{if(frozen)return;try{fs.mkdirSync(dir,{recursive:true});
    const out=list.map(c=>({...c,pass:c.pass&&cipher?'enc:'+cipher.enc(c.pass):c.pass}));
    fs.writeFileSync(f+'.tmp',JSON.stringify(out,null,1),{mode:0o600});fs.renameSync(f+'.tmp',f)}catch(e){console.error('cameras.json :',e.message)}};
  if(cipher&&list.some(c=>c.pass))save();
  return{freeze(){frozen=true},list:()=>list,get:id=>list.find(x=>x.id===id),save,
    add(c){list.push(c);save()},del(id){list=list.filter(x=>x.id!==id);save()}};
}
const pub=c=>({id:c.id,name:c.name,host:c.host,port:c.port,user:c.user||'',hasPass:!!c.pass,rtsp:c.rtsp||'',ptz:c.ptz!==false,limit:!!c.limit,psu:ALIM.cleanPsu(c.psu)});

/* ───────────── Routes HTTP ───────────── */
function mount(app,express,opts={}){
  const dataDir=opts.dataDir||process.env.TPR_DATA||path.join(os.homedir(),'.tpr-live');
  const db=store(dataDir,opts.cipher);
  const streams=new Streams(),sessions=new Map(),stops=new Map(),tours=new Map(),focusStops=new Map();
  process.once('exit',()=>streams.killAll());   /* filet de sécurité : ffmpeg ne survit jamais à l'application */
  const changed=()=>{try{opts.onChange&&opts.onChange()}catch{}};   /* le serveur relit la liste des dômes pour le WebRTC */
  const bad=(r,code,msg)=>r.status(code).json({error:msg});
  const ok=(r,o={})=>r.json({ok:true,...o});
  const guard=(q,r,n)=>isLocalReq(q)&&localRequestOk(q)?n():bad(r,403,'Réservé au PC qui exécute TPR Live.');
  const J=express.json({limit:'20kb'});
  const A='/api/cameras';
  /* Ce que la caméra dit d'elle-même : sa vraie MAC et DHCP ou fixe. La MAC lue dans la table ARP peut être celle d'un AUTRE appareil en cas de conflit d'adresse : réserver celle-là dans la box ferait pire. */
  const noteNet=(c,v)=>{const n=v&&v.net;if(n&&(c.hw!==n.mac||c.dhcp!==n.dhcp)){c.hw=n.mac;c.dhcp=n.dhcp;db.save()}};
  /* La session est relue toutes les 10 min (et après un refus, au plus toutes les 60 s) SANS faire attendre : l'ancienne sert pendant ce temps, la manette et le STOP ne marquent jamais de pause.
     fresh : l'image et la liste des dômes attendent la vraie réponse (elles doivent voir une caméra en panne). */
  const sess=async(c,fresh)=>{const s=sessions.get(c.id),k=c.host+c.port+c.user+c.pass;
    if(s&&s.key===k&&!(fresh&&Date.now()-s.t>10*60e3)){if(Date.now()-s.t>(s.doubt?60e3:10*60e3)&&!opening.has(c.id))openSess(c,k).catch(()=>{if(sessions.get(c.id)===s)sessions.delete(c.id)});return s.v}
    return openSess(c,k)};
  const openSess=(c,k)=>{let o=opening.get(c.id);   /* une seule ouverture ONVIF à la fois par caméra : les appels simultanés (retour de la caméra) partagent la première */
    if(!o||o.k!==k){const e={k,p:open(c).then(v=>{const old=sessions.get(c.id);if(old&&old.key===k){v.c.noTimeout=old.v.c.noTimeout;v.c.noZoom=old.v.c.noZoom;v.c.noSpeed=old.v.c.noSpeed}sessions.set(c.id,{key:k,t:Date.now(),v});noteNet(c,v);return v}).finally(()=>{if(opening.get(c.id)===e)opening.delete(c.id)})};opening.set(c.id,e);o=e}
    return o.p};
  const wrap=h=>async(q,r)=>{try{await h(q,r)}catch(e){const c=q.params&&q.params.id;if(c){dropSess(c,e);failed(c,q,e)}bad(r,e.auth?401:502,e.message||'Erreur')}};
  /* « Fonction absente » n'est pas une panne : on garde la session. Avant, une simple lecture de position refusée faisait refaire toute la connexion avant l'ordre suivant, STOP compris. */
  const dropSess=(id,e)=>{const s=sessions.get(id);if(s&&e instanceof OnvifError&&!e.auth)s.doubt=true;else sessions.delete(id)};
  const failAt=new Map(),videoErr=new Map(),clean=v=>String(v||'').replace(/\w+:\/\/\S+/g,'(adresse)').slice(0,160);
  /* Commande refusée ou sans réponse : notée avec sa cause (la même au plus toutes les 30 s) */
  const failed=(id,q,e)=>{const x=db.get(id);if(!x)return;const action=String(q.body&&q.body.action||String(q.path||'').split('/').pop()).slice(0,20),erreur=clean(e.message||'Erreur'),k=id+action+erreur;
    if(Date.now()-(failAt.get(k)||0)<30000)return;failAt.set(k,Date.now());log('cam-erreur',{cam:x.name,id,action,erreur})};
  /* Où est la vidéo ? 1) l'adresse saisie à la main  2) ONVIF  3) recherche automatique parmi les adresses RTSP des marques courantes (rtspfind.js),
     pour les caméras sans ONVIF : l'image marche sans connaître la marque. La recherche est gardée 10 min (un échec : 30 s) : le WebRTC relit la liste toutes les 10 s.
     Renvoie aussi la session ONVIF (null si la caméra n'en a pas) : elle donne l'encodage, la rotation PTZ et le réglage de l'image. */
  const autos=new Map();
  const rtspPorts=c=>[...new Set([554,8554,c.port])].filter(p=>p>0&&p!==80&&p!==443);   /* 554 / 8554 : usuels ; le port « ONVIF » enregistré sert aussi (une application de téléphone y met son flux) */
  const auto=c=>{const key=c.host+'|'+c.port+'|'+c.user+'|'+c.pass,o=autos.get(c.id);
    if(o&&o.key===key&&Date.now()-o.t<(o.err?30e3:10*60e3))return o.p;
    const e={key,t:Date.now(),err:false,p:findRtsp({host:c.host,user:c.user,pass:c.pass,ports:rtspPorts(c)})};
    e.p.catch(()=>{e.err=true;e.t=Date.now()});autos.set(c.id,e);return e.p};
  async function feed(c,withOnvif){
    let s=null,oe=null;
    if(withOnvif||!c.rtsp){try{s=await sess(c,true)}catch(e){if(e.auth)throw e;oe=e}}
    let main=c.rtsp||(s&&s.rtspMain)||'',sub=c.rtsp||(s&&s.rtspSub)||main,enc=(s&&s.enc)||'';
    if(!main){
      try{const a=await auto(c);main=a.main;sub=a.sub;enc=a.enc||enc}
      catch(e){
        if(e.code!=='noport')throw e;
        /* ni ONVIF ni RTSP : on garde l'erreur la plus parlante */
        if(oe&&!(oe instanceof OnvifError))throw oe;   /* « caméra introuvable », « connexion refusée »… */
        throw new Error(oe?'Cette caméra ne répond ni en ONVIF ni en RTSP (flux vidéo). Vérifiez son adresse IP, ou saisissez l\'adresse RTSP dans les Réglages de la caméra.'
          :'Adresse du flux vidéo introuvable : saisissez l\'adresse RTSP dans les réglages de la caméra.')}}
    return{main,sub,enc,onvif:s}}
  const cam=(q,r)=>{const c=db.get(q.params.id);if(!c)bad(r,404,'Caméra inconnue.');return c};
  const fields=b=>{const host=String(b.host||'').trim(),port=Math.round(+b.port)||80;
    if(!isLan(host))return{error:'Saisissez l\'adresse IP de la caméra sur le réseau local (ex. 192.168.1.182).'};
    if(port<1||port>65535)return{error:'Port invalide.'};
    return{v:{name:String(b.name||'').trim().slice(0,60)||host,host,port,user:String(b.user||'').slice(0,80),pass:String(b.pass||'').slice(0,80),
      rtsp:videoUrl(b.rtsp)||'',psu:ALIM.cleanPsu(b.psu)},...(String(b.rtsp||'').trim()&&!videoUrl(b.rtsp)?{error:'Adresse vidéo non reconnue : rtsp://, ou rtmp://, srt://, http:// avec l\'adresse IP de la caméra.'}:{})}};

  app.use(A,guard);
  app.get(A,(q,r)=>r.json(db.list().map(pub)));
  app.post(A,J,wrap(async(q,r)=>{const f=fields(q.body||{});if(f.error)return bad(r,400,f.error);
    if(db.list().length>=16)return bad(r,400,'16 caméras au maximum.');
    const c={id:crypto.randomBytes(5).toString('hex'),...f.v};db.add(c);changed();ok(r,{camera:pub(c)})}));
  app.put(A+'/:id',J,wrap(async(q,r)=>{const c=cam(q,r);if(!c)return;const b=q.body||{};
    const f=fields({...c,...b,pass:b.pass===undefined||b.pass===''?c.pass:b.pass});if(f.error)return bad(r,400,f.error);
    const oh=c.host,op=JSON.stringify(ALIM.cleanPsu(c.psu));Object.assign(c,f.v);if(JSON.stringify(c.psu)!==op)c.psuAt=Date.now();   /* autre bloc : les anciennes coupures ne comptent plus */
    if(c.host!==oh){c.mac='';c.uuid='';c.hw='';delete c.dhcp;c.noTimeout=false}db.save();sessions.delete(c.id);autos.delete(c.id);streams.kill(c.id);changed();ok(r,{camera:pub(c)})}));
  app.delete(A+'/:id',wrap(async(q,r)=>{const c=cam(q,r);if(!c)return;stopTour(c.id);stopTest(c.id,'caméra supprimée');streams.kill(c.id);sessions.delete(c.id);autos.delete(c.id);good.delete(c.id);thumbDelAll(c.id);db.del(c.id);changed();ok(r)}));

  /* Détection : essaie les ports ONVIF usuels puis renvoie ce que la caméra sait faire. */
  app.post(A+'/probe',J,wrap(async(q,r)=>{const b=q.body||{},f=fields(b);if(f.error)return bad(r,400,f.error);
    let pass=b.pass;if(b.id&&(pass===undefined||pass==='')){const o=db.get(b.id);if(o)pass=o.pass}
    const cand=b.autoport?[...new Set([f.v.port,80,8080,2020,8899,8000,5000])]:[f.v.port];
    const up=await Promise.all(cand.map(p=>tcpOpen(f.v.host,p)));const ports=cand.filter((p,i)=>up[i]);let err;
    for(const port of ports){
      try{const s=await open({...f.v,pass:pass||'',port});
        return ok(r,{port,info:s.info,ptz:s.canPtz,profiles:s.profiles.length,resolution:s.main.w+'×'+s.main.h,rtsp:withAuth(s.rtspMain,f.v.user,pass)})}
      catch(e){err=e;if(e.auth)break}}
    if(err&&err.auth)throw err;
    /* Pas d'ONVIF : on cherche l'adresse vidéo (RTSP) elle-même. L'image sera disponible, pas la rotation. */
    try{const a=await findRtsp({host:f.v.host,user:f.v.user,pass:pass||'',ports:rtspPorts(f.v)});
      return ok(r,{port:f.v.port,info:{},ptz:false,profiles:0,resolution:'',enc:a.enc||'',rtsp:withAuth(a.main,f.v.user,pass),auto:true})}
    catch(e){if(e.code!=='noport')throw e}
    if(!ports.length)return bad(r,502,'Aucune réponse de '+f.v.host+(b.autoport?'':' sur le port '+f.v.port)+'. Vérifiez que la caméra est allumée, sur le même réseau que ce PC, et que l\'adresse IP est correcte.');
    throw err}));
  /* Recherche des caméras du réseau (switch PoE) : ONVIF WS-Discovery + balayage des sous-réseaux de ce PC (voir discover.js).
     Une seule recherche à la fois : un second clic pendant la recherche reprend la même. Les adresses déjà enregistrées sont marquées « known ». */
  let scanning=null;
  app.post(A+'/discover',wrap(async(q,r)=>{
    if(!scanning)scanning=Promise.resolve().then(()=>(opts.discover||discover)({known:db.list().map(c=>c.host)})).finally(()=>{scanning=null});
    const d=await scanning;
    ok(r,{found:(d.found||[]).map(c=>({...c,known:db.list().some(x=>x.host===c.ip)})),ifaces:d.ifaces||[],ms:d.ms||0})}));
  /* Veille de connexion (voir camwatch.js) : une caméra vue connectée puis muette est relancée toute seule à son retour (sessions, flux et dômes WebRTC repartent de zéro),
     et la fenêtre du PC envoie une notification (GET /api/cameras/status). Test d'ouverture de port toutes les 5 s, sans flux vidéo. */
  const bb=createBlackbox({dir:dataDir}),lastAct=new Map(),lastOk=new Map(),noLocal=new Map(),opening=new Map(),lastMoved=new Map();   /* lastMoved : dernière adresse reprise toute seule, pour la notification et le conseil « adresse fixe » */
  const log=(k,o)=>{try{opts.log&&opts.log(k,o)}catch{}};
  const wsd=opts.wsd||(()=>DSC.wsDiscover({ifaces:DSC.lanInterfaces(),timeout:1800}));
  /* Flux local de MediaMTX (un seul lecteur sur la caméra) : l'aperçu et les vignettes le préfèrent à la caméra ; pause de 60 s si MediaMTX n'a pas donné d'image */
  const localOk=id=>{if(!opts.localFeed||(noLocal.get(id)||0)>Date.now())return null;try{return opts.localFeed(id)||null}catch{return null}};
  /* Test léger : UNE connexion, sur le dernier port qui a répondu (les autres ports seulement si celui-là ne répond plus) */
  const aliveOne=async c=>{const ps=[...new Set([c.port,urlPort(c.rtsp),...rtspPorts(c)].filter(Boolean))],f=lastOk.get(c.id),order=f&&ps.includes(f)?[f,...ps.filter(p=>p!==f)]:ps;
    for(const p of order)if(await tcpTime(c.host,p,1500)!=null){lastOk.set(c.id,p);return true}return false};
  /* Mesures détaillées, seulement pendant une coupure : ping, ports, adresse MAC vue */
  const probe=async c=>{const ps=[...new Set([c.port,...rtspPorts(c)])];
    const [pg,tc,mac]=await Promise.all([sysPing(c.host,1),Promise.all(ps.map(p=>tcpTime(c.host,p,1200))),NI.arpMac(c.host)]);
    return{ping:pg?pg.loss<100:null,tcp:tc.some(t=>t!=null),mac}};
  /* Identité : MAC (table ARP) et, si on le demande, identifiant ONVIF (WS-Discovery) */
  const ident=async(c,full)=>{const mac=await NI.arpMac(c.host);let uuid=null;
    if(full&&!c.uuid){try{const d=((await wsd())||[]).find(x=>x.ip===c.host);uuid=d&&d.uuid||null}catch{}}
    return{mac,uuid}};
  /* Adresse changée : la caméra est cherchée par son identifiant ONVIF, sinon par sa MAC parmi les appareils qui répondent à la découverte */
  /* Balayage du réseau du PC + lecture de la table ARP : un seul à la fois, partagé entre les caméras perdues en même temps (résultat gardé 15 s) */
  let sweepP=null,sweepAt=0;
  const sweep=()=>{if(sweepP&&Date.now()-sweepAt<15000)return sweepP;sweepAt=Date.now();
    sweepP=Promise.resolve().then(()=>(opts.sweep||NI.sweepArp)()).catch(()=>new Map());return sweepP};
  const find=async c=>{if(!c.uuid&&!c.mac)return null;const l=(await wsd())||[];
    for(const d of l)if(c.uuid&&d.uuid===c.uuid&&d.ip!==c.host&&isLan(d.ip))return{host:d.ip};
    if(c.mac)for(const d of l){if(d.ip===c.host||!isLan(d.ip))continue;const m=await NI.arpMac(d.ip);if(m&&m===c.mac)return{host:d.ip}}
    /* Secours (caméra sans ONVIF, ou qui ne répond pas à la découverte) : toute adresse du réseau qui porte la MAC de la caméra ET dont un port de la caméra répond */
    if(c.mac){const t=await sweep();
      for(const ip of (t&&t.get&&t.get(c.mac))||[]){if(ip===c.host||!isLan(ip))continue;if(await aliveOne({...c,host:ip}))return{host:ip}}}
    return null};
  const learn=(c,o)=>{let ch=false;if(o.mac&&!c.mac){c.mac=o.mac;ch=true}if(o.uuid&&!c.uuid){c.uuid=o.uuid;ch=true}if(ch)db.save()};
  /* Dernier vrai mouvement (manette, clic, position, ronde). Un ordre compte s'il a abouti, ou si la caméra répondait encore dans les 5 s d'avant : un ordre donné à une caméra DÉJÀ éteinte n'est pas la cause de sa coupure. */
  const lastMove=new Map(),lastAns=new Map();
  const answered=id=>lastAns.set(id,Date.now()),noteMove=(id,done)=>{const t=Date.now();if(done)answered(id);if(done||t-(lastAns.get(id)||0)<=5000)lastMove.set(id,t)};
  const context=c=>{const a=lastAct.get(c.id),m=lastMove.get(c.id);return{moveAgo:m?Math.round((Date.now()-m)/1000):null,limite:c.limit||undefined,ptz:a?a.a:null,ptzAgo:a?Math.round((Date.now()-a.t)/1000):null,apercu:streams.m.has(c.id),mtx:!!localOk(c.id)}};
  const watch=createWatch({list:()=>db.list(),alive:aliveOne,probe,ident,find,learn,context,sig:c=>NI.linkSig(c.host),findAfter:opts.findAfter,findEvery:opts.findEvery,absentEvery:opts.absentEvery,calm:opts.calm===undefined?15000:opts.calm,
    onUp:(id,i)=>{const c=db.get(id);log('cam-up',{cam:c&&c.name,id,host:c&&c.host,retrouvee:!!(i&&i.moved)})},
    onAbsent:(id,i)=>{const c=db.get(id);log('cam-absente',{cam:c&&c.name,id,host:c&&c.host,why:i.why})},
    onDown:(id,i)=>{const c=db.get(id);log('cam-down',{cam:c&&c.name,id,host:c&&c.host,since:i.at,why:i.why,ctx:i.ctx})},
    onBlip:(id,i)=>{const c=db.get(id);log('cam-blip',{cam:c&&c.name,id,n:i.n,ctx:i.ctx})},
    onMoved:(id,mv)=>{const c=db.get(id);if(!c||!isLan(mv.to))return;
      lastMoved.set(id,{at:Date.now(),from:mv.from,to:mv.to});
      if(c.rtsp)c.rtsp=c.rtsp.split(mv.from).join(mv.to);c.host=mv.to;db.save();sessions.delete(id);autos.delete(id);lastOk.delete(id);streams.kill(id);changed();log('cam-adresse',{cam:c.name,id,de:mv.from,vers:mv.to})},
    onBack:(id,ms,rec)=>{sessions.delete(id);autos.delete(id);streams.kill(id);bb.add(rec);if(pendStop.has(id)){const c=db.get(id);if(c)sess(c).then(s=>sendStop(c,s)).catch(()=>{})}log('cam-coupure',{cam:rec.name,id,since:rec.t,ms,cause:rec.v&&rec.v.code,why:rec.v&&rec.v.short,pc:rec.pc,n:rec.n,ctx:rec.ctx});changed()}});
  const watchMs=opts.watchMs===undefined?5000:opts.watchMs,watchT=watchMs>0?setInterval(()=>watch.tick().catch(()=>{}),watchMs):null;
  if(watchT&&watchT.unref)watchT.unref();
  /* « Tester l'alimentation » (alimtest.js). c.atests : 5 derniers résultats ; ceux d'avant psuAt ont été faits avec l'ancien bloc. */
  const tests=new Map(),lastTest=c=>(c.atests||[]).filter(x=>x.t>=(c.psuAt||0)&&x.code!=='incomplet').pop()||null;
  /* « en cours » tant que le résultat n'est pas enregistré et la caméra revenue à son cadrage */
  const testInfo=c=>{const t=tests.get(c.id);return t?{...t.status(),running:true}:{running:false,last:(c.atests||[]).slice(-1)[0]||null}};
  const stopTest=(id,why)=>{const t=tests.get(id);if(t)t.cancel(why)};
  async function startTest(c){
    const s=await sess(c,true);if(!s.canPtz)throw new OnvifError('Cette caméra ne propose pas la rotation : il n\'y a rien à tester.');
    stopTour(c.id);const home=await PTZ.status(s).catch(()=>null),port=c.port;
    const t=ATEST.createTest({alive:async()=>await tcpTime(c.host,port,1500)!=null,ready:async()=>!!await sess(c),sig:()=>NI.linkSig(c.host),
      move:async m=>{noteMove(c.id);await PTZ.move(await sess(c),m.x,m.y,m.z,2);noteMove(c.id,true)},halt:async()=>PTZ.stop(await sess(c))},opts.alimTest);
    tests.set(c.id,t);log('cam-test-debut',{cam:c.name,id:c.id});
    t.done.then(async o=>{
      const before=(c.atests||[]).filter(x=>x.t<(c.psuAt||0)&&x.code!=='incomplet').pop(),v=ATEST.judge(o.r,before),x={t:Date.now(),code:v.code,title:v.title,text:(o.stop?'Arrêté : '+o.stop+'. ':'')+v.text,psu:ALIM.cleanPsu(c.psu)};
      c.atests=[...(c.atests||[]),x].slice(-5);db.save();log('cam-test',{cam:c.name,id:c.id,code:v.code,resultat:v.title,text:x.text});
      if(home&&!/^(commande|caméra supprimée)/.test(o.stop))try{await PTZ.absolute(await sess(c),home,ALIM.GO)}catch{}   /* retour au cadrage de départ, doucement */
    }).catch(e=>log('cam-erreur',{cam:c.name,id:c.id,action:'test',erreur:clean(e&&e.message)})).finally(()=>{if(tests.get(c.id)===t)tests.delete(c.id)});
    return t}
  app.post(A+'/:id/alimentation/test',J,wrap(async(q,r)=>{const c=cam(q,r);if(!c)return;const b=q.body||{};
    if(b.on===false){stopTest(c.id,'arrêté par l\'opérateur');return ok(r,{power:power(c)})}
    if(tests.size)return tests.has(c.id)?ok(r,{power:power(c)}):bad(r,409,'Un autre test est en cours.');
    let air=false;try{air=!!(opts.onAir&&opts.onAir(c.id))}catch{}
    if(air&&b.force!==true)return r.status(409).json({error:'Cette caméra semble à l\'antenne.',air:true});
    await startTest(c);ok(r,{power:power(c)})}));
  /* Alimentation (voir alim.js) : ce que les coupures laissent deviner, et le mode « mouvements limités » */
  const power=(c,x)=>{const a=ALIM.assess(bb.list(200).filter(r=>r.id===c.id),{psu:c.psu,since:c.psuAt||0,limit:!!c.limit,test:lastTest(c)}),s=sessions.get(c.id);
    return{...a,test:testInfo(c),limit:!!c.limit,sus:!!(x&&x.sus),last:x&&x.sus?x.downAt:a.last,noSpeed:!!(s&&s.v.c.noSpeed)}};
  app.get(A+'/status',(q,r)=>r.json(watch.status().map(x=>{const c=db.get(x.id);return{...x,addr:lastMoved.get(x.id)||null,power:c?power(c,x):null}})));
  app.post(A+'/:id/alimentation',J,wrap(async(q,r)=>{const c=cam(q,r);if(!c)return;const b=q.body||{};
    if(typeof b.limit!=='boolean'&&b.changed!==true)return bad(r,400,'Demande invalide.');
    if(typeof b.limit==='boolean'&&b.limit!==!!c.limit){c.limit=b.limit;log('cam-limite',{cam:c.name,id:c.id,on:c.limit})}
    if(b.changed===true){c.psuAt=Date.now();log('cam-bloc',{cam:c.name,id:c.id})}   /* bloc remplacé : on repart de zéro */
    db.save();ok(r,{power:power(c,watch.status().find(x=>x.id===c.id))})}));
  /* Adresses fixes : TPR Live ne peut pas changer la box, mais il donne le tableau à y recopier (réservation d'adresse, « bail DHCP statique ») :
     pour chaque caméra son adresse actuelle et sa MAC, pour le PC ses cartes réseau. Une adresse réservée ne change plus jamais. */
  const conflitVu=new Map();
  app.get(A+'/adresses',guard,wrap(async(q,r)=>{
    const st=new Map(watch.status().map(x=>[x.id,x])),ni=(opts.interfaces||os.networkInterfaces)(),arp=opts.arpMac||NI.arpMac;
    const pcs=DSC.lanInterfaces(ni).filter(i=>!/^169\.254\./.test(i.address)).map(i=>{const m=(ni[i.name]||[]).find(a=>a.address===i.address);
      return{name:i.name,ip:i.address,mask:i.netmask,mac:m&&m.mac&&m.mac!=='00:00:00:00:00:00'?m.mac.toLowerCase():''}});
    /* MAC de la caméra (celle qu'elle annonce, sinon celle lue dans la table ARP) ; conflit = un autre appareil répond à son adresse */
    const cams=await Promise.all(db.list().map(async c=>{let seen='';try{seen=(await arp(c.host))||''}catch{}
      const conflict=!!(c.hw&&seen&&seen!==c.hw);
      if(conflict&&conflitVu.get(c.id)!==seen){conflitVu.set(c.id,seen);log('cam-conflit',{cam:c.name,id:c.id,mac:c.hw,vue:seen})}
      if(!conflict)conflitVu.delete(c.id);
      return{id:c.id,name:c.name,host:c.host,mac:c.hw||c.mac||'',dhcp:typeof c.dhcp==='boolean'?c.dhcp:null,conflict,seen:conflict?seen:'',moved:lastMoved.has(c.id),state:(st.get(c.id)||{}).state||'unknown'}}));
    const pcName=String(os.hostname()||'PC').replace(/[^\w .-]/g,'').slice(0,40)||'PC';
    const L=['Adresses à réserver dans la box (réservation d\'adresse DHCP / « bail statique ») :',''];
    for(const p of pcs)L.push('PC « '+pcName+' » ('+p.name+') : '+p.ip+(p.mac?'  —  MAC '+p.mac:''));
    for(const c of cams)L.push(c.name+' : '+c.host+(c.mac?'  —  MAC '+c.mac:'  —  MAC pas encore connue (elle s\'apprend dès que la caméra répond)')
      +(c.dhcp===true?'  —  adresse donnée par la box (DHCP) : à réserver, sinon elle peut changer':c.dhcp===false?'  —  adresse fixe réglée dans la caméra : la réserver aussi dans la box (ou la choisir hors de sa plage DHCP)':'')
      +(c.conflict?'  —  ATTENTION : un autre appareil (MAC '+c.seen+') répond aussi à cette adresse. Donnez une adresse différente à chacun.':''));
    if(!pcs.length&&!cams.length)L.push('Aucune carte réseau ni caméra à lister.');
    ok(r,{pc:{name:pcName,nets:pcs},cameras:cams,text:L.join('\n')})}));
  app.get(A+'/coupures',(q,r)=>r.json({items:bb.list(50),text:bb.text(20)}));
  /* Recherche de panne (câble, réseau, alimentation, adresse vidéo) : voir panne.js. Une seule à la fois par caméra (environ 30 s). Seule l'adresse vidéo trouvée est enregistrée,
     et seulement quand le réseau est sain ; elle n'est jamais gardée si elle contient le mot de passe (la recherche automatique la retrouve à chaque fois). */
  const pannes=new Map();
  app.post(A+'/:id/panne',wrap(async(q,r)=>{const c=cam(q,r);if(!c)return;
    let p=pannes.get(c.id);
    if(!p){p=Promise.resolve((opts.panne||diagnose)({host:c.host,port:c.port,user:c.user,pass:c.pass,rtsp:c.rtsp,ports:rtspPorts(c)})).finally(()=>pannes.delete(c.id));pannes.set(c.id,p)}
    const d={...await p};
    if(d.fix&&!c.rtsp&&!hasPass(d.fix.rtsp,c.pass)){
      c.rtsp=d.fix.rtsp;db.save();sessions.delete(c.id);autos.delete(c.id);streams.kill(c.id);changed();d.fix={rtsp:c.rtsp}}
    else d.fix=null;
    ok(r,d)}));
  app.get(A+'/:id/info',wrap(async(q,r)=>{const c=cam(q,r);if(!c)return;const f=await feed(c,true),s=f.onvif;
    /* Quand le serveur vidéo lit déjà la caméra (WebRTC des dômes), OBS doit passer par lui : beaucoup de caméras refusent une seconde connexion.
       Adresses locales : pour l'OBS de ce PC, sans mot de passe. */
    let own=null;try{own=(opts.localFeed&&opts.localFeed(c.id))||null}catch{}
    const relay=!!own,main=relay?own.replace(/-sub$/,''):withAuth(f.main,c.user,c.pass),low=relay?(/-sub$/.test(own)?own:null):withAuth((s&&s.rtspSub)||f.sub,c.user,c.pass);
    ok(r,{info:s?s.info:{},ptz:!!s&&s.canPtz,imaging:!!s&&s.canImaging,enc:f.enc,resolution:s?s.main.w+'×'+s.main.h:'0×0',rtspMain:main,rtspSub:low,relay,auto:!s})}));
  app.get(A+'/:id/stream.mjpg',async(q,r)=>{
    const c=db.get(q.params.id);if(!c)return bad(r,404,'Caméra inconnue.');
    let url;
    try{const f=await feed(c);url=f.sub||f.main}catch(e){return bad(r,e.auth?401:502,e.message)}
    if(!url)return bad(r,502,'Adresse du flux vidéo introuvable : saisissez l\'adresse RTSP dans les réglages de la caméra.');
    if(r.destroyed)return;   /* aperçu quitté pendant que la caméra répondait : sans cela, ffmpeg démarrait pour personne et gardait la caméra occupée sans fin */
    url=withAuth(url,c.user,c.pass);
    r.writeHead(200,{'Content-Type':'multipart/x-mixed-replace;boundary=frame','Cache-Control':'no-store','Connection':'close'});
    const lo=localOk(c.id);streams.add(c.id,lo||url,r);
    /* Sans image au bout de 12 s : on coupe pour que l'interface affiche une erreur */
    const t=setTimeout(()=>{const s=streams.m.get(c.id);if(s&&!s.got){const e=s.err;if(lo)noLocal.set(c.id,Date.now()+60e3);streams.kill(c.id);if(!r.writableEnded)r.end()}},12000);r.on('close',()=>clearTimeout(t));
  });
  app.get(A+'/:id/thumb/:tok',(q,r)=>{
    const c=db.get(q.params.id);if(!c)return bad(r,404,'Caméra inconnue.');
    const f=thumbFile(c.id,q.params.tok);
    fs.readFile(f,(e,b)=>{if(e)return bad(r,404,'Pas de vignette.');
      r.set({'Content-Type':'image/jpeg','Cache-Control':'private, max-age=86400','Content-Length':b.length});r.end(b)})});
  app.get(A+'/:id/stream-error',(q,r)=>{const s=streams.m.get(q.params.id);r.json({error:s?s.err:''})});

  /* PTZ. Arrêt automatique si l'ordre « stop » se perd (fenêtre fermée, bouton relâché hors de l'écran…) */
  /* STOP qui n'a pas pu partir (lien coupé) : renvoyé 2 fois (0,7 s), puis dès que la caméra est de retour ; jamais s'il y a eu un nouvel ordre depuis (le manche a été repris) */
  const pendStop=new Set();
  const sendStop=(c,s,n=0)=>Promise.resolve().then(()=>PTZ.stop(s)).then(()=>{pendStop.delete(c.id)},()=>{pendStop.add(c.id);if(n<2){const t=setTimeout(()=>{if(pendStop.has(c.id))sendStop(c,s,n+1)},700);if(t.unref)t.unref()}});
  const stopLater=(c,s,ms=1500)=>{clearTimeout(stops.get(c.id));stops.set(c.id,setTimeout(()=>{stops.delete(c.id);sendStop(c,s)},ms))};
  /* Dernier ordre donné à chaque caméra : un mouvement qui aboutit APRÈS un STOP (caméra lente) est arrêté aussitôt */
  const orders=new Map();let orderN=0;
  async function drive(c,s,b,sec,ms){
    const n=orders.get(c.id).n;
    noteMove(c.id);
    try{await PTZ.move(s,b.x,b.y,b.z,sec);noteMove(c.id,true)}
    catch(e){if(!(e instanceof OnvifError)&&orders.get(c.id).n===n)stopLater(c,s,300);throw e}   /* réponse perdue : la caméra bouge peut-être */
    const o=orders.get(c.id);
    if(o.n===n){pendStop.delete(c.id);stopLater(c,s,ms)}else if(o.a==='stop')await sendStop(c,s)}
  const short=(v,n)=>String(v==null?'':v).replace(/[\u0000-\u001f]/g,'').trim().slice(0,n);
  const rnd=()=>crypto.randomBytes(4).toString('hex');

  /* Positions : celles de la caméra (ONVIF) + celles mémorisées par TPR Live (c.spots, jeton « L:… ») quand la caméra n'a pas de mémoire.
     c.names = noms donnés par l'utilisateur aux positions de la caméra (on ne réécrit pas la position dans la caméra) ; c.order = ordre d'affichage. */
  async function listPresets(c,s){
    let nat=[];try{nat=await PTZ.presets(s)}catch(e){if(e.auth)throw e}
    const names=c.names||{};
    const mt=t=>(c.meta&&c.meta[t])||{};
    const extra=t=>({thumb:mt(t).thumb||0,set:mt(t).set||null});   /* thumb : date de la vignette (0 = aucune) ; set : réglages d'image mémorisés */
    const list=[...nat.map(p=>({token:p.token,name:short(names[p.token],40)||p.name,local:false,...extra(p.token)})),
                ...(c.spots||[]).map(p=>({token:'L:'+p.id,name:p.name,local:true,...extra('L:'+p.id)}))];
    const o=c.order||[],at=t=>{const i=o.indexOf(t);return i<0?1e6:i};
    return list.map((p,i)=>({p,i})).sort((x,y)=>at(x.p.token)-at(y.p.token)||x.i-y.i).map(x=>x.p)}
  const spotOf=(c,tok)=>String(tok).startsWith('L:')?(c.spots||[]).find(x=>'L:'+x.id===String(tok)):null;
  const goSpeed=(c,sp)=>c.limit?Math.min(sp||ALIM.GO,ALIM.GO):sp;
  const gotoTok=async(c,s,tok,sp,why='manuel')=>{const sp0=spotOf(c,tok);sp=goSpeed(c,sp);noteMove(c.id);
    if(String(tok).startsWith('L:')){if(!sp0)throw new OnvifError('Position inconnue.');await PTZ.absolute(s,sp0,sp)}
    else await PTZ.goto(s,String(tok),sp);
    noteMove(c.id,true);
    try{opts.log&&opts.log('ptz-goto',{cam:c.name,pos:short(sp0?sp0.name:(c.names&&c.names[tok])||tok,40),why})}catch{}
    const set=(metaOf(c,tok)||{}).set;if(set)applySettings(s,set).catch(()=>{})};   /* en arrière-plan : la réponse ne l'attend pas */

  /* Vignettes (une image JPEG par position) et réglages d'image : c.meta[jeton]={thumb:date,set:{brightness,focus,focusPos},pos:{pan,tilt,zoom}} ; images dans <données>/thumbs */
  const thumbDir=path.join(dataDir,'thumbs');
  const thumbFile=(id,tok)=>path.join(thumbDir,id+'-'+crypto.createHash('sha1').update(String(tok)).digest('hex').slice(0,12)+'.jpg');
  const metaOf=(c,tok)=>c.meta&&c.meta[tok];
  const thumbDel=(id,tok)=>{try{fs.rmSync(thumbFile(id,tok),{force:true})}catch{}};
  const thumbDelAll=id=>{try{for(const f of fs.readdirSync(thumbDir))if(f.startsWith(id+'-'))fs.rmSync(path.join(thumbDir,f),{force:true})}catch{}};
  const streamUrl=async c=>{const f=await feed(c),url=f.sub||f.main;return url?withAuth(url,c.user,c.pass):null};
  /* Prend la photo et lit les réglages de la caméra telle qu'elle est maintenant (elle est sur la position). Aucune erreur ici ne fait échouer la mémorisation. */
  async function captureMeta(c,s,tok,withSet){
    const [img,set,pos]=await Promise.all([
      Promise.resolve().then(async()=>{const u=await streamUrl(c);return u?(opts.snapshot||snapshot)(localOk(c.id)||u):null}).catch(()=>null),
      withSet===false?null:readSettings(s).catch(e=>{if(e.auth)throw e;return null}),
      PTZ.status(s).catch(()=>null)]);
    c.meta=c.meta||{};const m=c.meta[tok]=c.meta[tok]||{};
    if(img){try{fs.mkdirSync(thumbDir,{recursive:true});fs.writeFileSync(thumbFile(c.id,tok),img);m.thumb=Date.now()}catch{}}
    if(withSet===false)delete m.set;else if(set)m.set=set;
    if(pos)m.pos=pos;
    db.save()}

  /* Ronde automatique : la caméra visite les positions choisies, une par une, tant qu'on ne l'arrête pas. Tout ordre manuel l'arrête aussitôt. */
  const tourCfg=c=>{const t=c.tour||{};return{steps:Array.isArray(t.steps)?t.steps:[],dwell:Math.max(c.limit?ALIM.DWELL:3,Math.min(600,Math.round(+t.dwell)||20))}};
  const tourState=c=>{const st=tours.get(c.id),t=tourCfg(c);return{steps:t.steps,dwell:t.dwell,running:!!(st&&st.running),i:st&&st.running?st.i:-1,error:st&&st.error||''}};
  function stopTour(id){const st=tours.get(id);if(!st)return false;st.running=false;clearTimeout(st.timer);tours.delete(id);return true}
  function startTour(c){
    stopTour(c.id);const t=tourCfg(c);if(t.steps.length<2)throw new OnvifError('Choisissez au moins deux positions pour la ronde.');
    const st={running:true,i:-1,timer:null,error:'',fails:0};tours.set(c.id,st);
    const step=async()=>{if(!st.running)return;const cfg=tourCfg(c);if(cfg.steps.length<2){stopTour(c.id);return}
      st.i=(st.i+1)%cfg.steps.length;
      try{const s=await sess(c);await gotoTok(c,s,cfg.steps[st.i],.35,'ronde');st.fails=0}
      catch(e){st.fails++;st.error=e.message||'Erreur';if(st.fails>=3){st.running=false;return}}
      if(st.running){st.timer=setTimeout(step,cfg.dwell*1000);if(st.timer.unref)st.timer.unref()}};
    step()}
  const payload=async(c,s)=>({presets:await listPresets(c,s),tour:tourState(c)});

  app.post(A+'/:id/ptz',J,wrap(async(q,r)=>{const c=cam(q,r);if(!c)return;const b=q.body||{},s=await sess(c);
    if(b.action!=='status')lastAct.set(c.id,{t:Date.now(),a:String(b.action).slice(0,20)});
    const manual=!/^(presets|status|tour-get|tour-set|tour-start|tour-stop|rename|order)$/.test(String(b.action));
    if(manual)orders.set(c.id,{n:++orderN,a:b.action});
    if(manual||b.action==='tour-start')stopTest(c.id,'commande de l\'opérateur');   /* STOP ou manette : l'opérateur garde toujours la main */
    if(manual&&b.action!=='stop')stopTour(c.id);   /* un ordre manuel reprend la main sur la ronde */
    const sp=b.speed==null?0:Math.max(.05,Math.min(1,+b.speed||0));
    switch(b.action){
      case'move':await drive(c,s,c.limit?ALIM.softMove(b):b,2);return ok(r);
      /* impulsion courte (clic sur l'image, molette, pincement) : part puis s'arrête seule */
      case'pulse':{const ms=Math.max(60,Math.min(900,Math.round(+b.ms)||300)),m=c.limit?ALIM.softMove(b):null;
        if(m)await drive(c,s,m,2,Math.min(1800,Math.round(ms/m.k)));else await drive(c,s,b,1,ms);return ok(r)}   /* limité : plus lent mais plus longtemps, pour arriver au même endroit */
      case'stop':clearTimeout(stops.get(c.id));stops.delete(c.id);stopTour(c.id);try{await PTZ.stop(s);pendStop.delete(c.id)}catch(e){pendStop.add(c.id);throw e}return ok(r);
      case'status':{const pos=await PTZ.status(s);answered(c.id);return ok(r,{pos})}
      case'home':noteMove(c.id);await PTZ.home(s,goSpeed(c,0));noteMove(c.id,true);return ok(r);
      case'goto':await gotoTok(c,s,String(b.token),sp);return ok(r);
      case'presets':return ok(r,await payload(c,s));
      case'save':{const name=short(b.name,40);let tok='';
        try{tok=await PTZ.save(s,name,b.token&&String(b.token))||''}catch(e){if(e.auth)throw e}
        if(!tok){   /* pas de mémoire dans la caméra : TPR Live retient la position lui-même */
          if((c.spots||[]).length>=32)throw new OnvifError('32 positions au maximum.');
          const pos=await PTZ.status(s);c.spots=c.spots||[];const id=rnd();c.spots.push({id,name:name||('Position '+(c.spots.length+1)),...pos});db.save();tok='L:'+id}
        await captureMeta(c,s,tok,b.withSet);
        return ok(r,{token:tok,...await payload(c,s)})}
      /* « Mettre à jour » : la caméra est revenue sur le bon cadrage, on remplace la position, la photo et les réglages */
      case'resave':{const tok=String(b.token),sp0=spotOf(c,tok);
        if(sp0)Object.assign(sp0,await PTZ.status(s));else await PTZ.save(s,'',tok);
        db.save();await captureMeta(c,s,tok,b.withSet);return ok(r,await payload(c,s))}
      case'rename':{const tok=String(b.token),name=short(b.name,40);if(!name)return bad(r,400,'Donnez un nom à la position.');
        const sp0=spotOf(c,tok);if(sp0)sp0.name=name;else{c.names=c.names||{};c.names[tok]=name}db.save();return ok(r,await payload(c,s))}
      case'order':{const list=Array.isArray(b.tokens)?b.tokens.slice(0,64).map(x=>short(x,80)).filter(Boolean):[];c.order=list;db.save();return ok(r,await payload(c,s))}
      case'remove':{const tok=String(b.token),sp0=spotOf(c,tok);
        if(sp0)c.spots=c.spots.filter(x=>x!==sp0);else await PTZ.remove(s,tok);
        if(c.names)delete c.names[tok];if(c.meta)delete c.meta[tok];thumbDel(c.id,tok);if(c.order)c.order=c.order.filter(x=>x!==tok);
        if(c.tour&&Array.isArray(c.tour.steps))c.tour.steps=c.tour.steps.filter(x=>x!==tok);
        stopTour(c.id);db.save();return ok(r,await payload(c,s))}
      case'tour-get':return ok(r,{tour:tourState(c)});
      case'tour-set':{const steps=(Array.isArray(b.steps)?b.steps:[]).slice(0,32).map(x=>short(x,80)).filter(Boolean);
        c.tour={steps,dwell:Math.max(3,Math.min(600,Math.round(+b.dwell)||20))};db.save();if(tours.has(c.id)&&steps.length<2)stopTour(c.id);return ok(r,{tour:tourState(c)})}
      case'tour-start':startTour(c);return ok(r,{tour:tourState(c)});
      case'tour-stop':stopTour(c.id);return ok(r,{tour:tourState(c)});
    }bad(r,400,'Action inconnue.')}));

  /* Réglage de l'image : mise au point (maintenue, s'arrête seule), mise au point automatique, luminosité */
  app.post(A+'/:id/image',J,wrap(async(q,r)=>{const c=cam(q,r);if(!c)return;const b=q.body||{},s=await sess(c);
    switch(b.action){
      case'get':return ok(r,{image:await IMG.get(s)});
      case'focus':{const d=Math.sign(+b.dir)||0;clearTimeout(focusStops.get(c.id));focusStops.delete(c.id);await IMG.focus(s,d);
        if(d){focusStops.set(c.id,setTimeout(()=>{focusStops.delete(c.id);IMG.focus(s,0).catch(()=>{})},1500))}return ok(r)}
      case'autofocus':await IMG.autofocus(s);return ok(r);
      case'brightness':{const v=+b.v;if(!isFinite(v))return bad(r,400,'Valeur invalide.');await IMG.brightness(s,v);return ok(r)}
    }bad(r,400,'Action inconnue.')}));
  /* Dômes pour le WebRTC (MediaMTX lit le flux de qualité maximale, OBS reçoit du WebRTC). Une caméra injoignable est listée avec son erreur. */
  /* Dernière adresse vidéo valide de chaque dôme. Une caméra qui ne répond plus un instant (session ONVIF rouverte toutes les 10 min, flux réduit introuvable, câble touché…)
     ne doit PAS sortir de la liste donnée à MediaMTX : lui réessaie tout seul, alors qu'une liste qui change = chemin supprimé puis recréé (journal du 09/12 : 7 coupures en pleine soirée).
     Gardée 10 min après le dernier succès, et seulement tant que l'adresse, le port et les identifiants de la caméra n'ont pas changé (jamais l'ancienne adresse d'une caméra qui a bougé). */
  const good=new Map(),GRACE=opts.grace===undefined?10*60e3:opts.grace;
  async function sources(){
    return Promise.all(db.list().map(async c=>{
      const o={id:c.id,name:c.name,path:'dome-'+c.id,url:null,enc:'',error:''};
      try{
        const f=await feed(c);if(/^https?:/i.test(f.main)&&!/\.m3u8(\?|$)/i.test(f.main)){o.error='Caméra MJPEG : ajoutez-la dans OBS en « Source média » avec son adresse http.';return o}
        o.url=f.main?withAuth(f.main,c.user,c.pass):null;o.enc=f.enc||'';if(f.sub&&f.sub!==f.main)o.sub=withAuth(f.sub,c.user,c.pass);
        if(!o.url)o.error='Adresse du flux vidéo introuvable : saisissez l\'adresse RTSP dans les réglages de la caméra.';
      }catch(e){sessions.delete(c.id);o.error=e.message||'Caméra injoignable.'}
      const k=[c.host,c.port,c.user,c.pass,c.rtsp||''].join('|'),g=good.get(c.id),same=!!g&&g.key===k,now=Date.now(),freshSub=!!o.sub;
      if(o.url){
        if(!freshSub&&same&&g.sub&&now-g.subT<GRACE)o.sub=g.sub;   /* flux réduit introuvable cette fois : on garde le précédent */
        good.set(c.id,{key:k,url:o.url,sub:o.sub||'',enc:o.enc,t:now,subT:freshSub?now:(same?g.subT:0)});
      }else if(same&&now-g.t<GRACE){o.url=g.url;o.sub=g.sub||undefined;o.enc=g.enc;o.kept=true}   /* injoignable un instant : le dôme reste dans la liste, l'erreur reste affichée */
      if((videoErr.get(c.id)||'')!==o.error){videoErr.set(c.id,o.error);log('cam-video',{cam:c.name,id:c.id,erreur:clean(o.error),gardee:!!o.kept})}
      return o}))}
  /* act : une commande PTZ dans les 10 dernières minutes (la caméra sert) */
  const status=()=>watch.status().map(x=>({...x,act:Date.now()-((lastAct.get(x.id)||{}).t||0)<600000}));
  return{testing:()=>tests.size>0,power:()=>db.list().map(c=>({name:c.name,...power(c)})),all:()=>db.list(),freeze:()=>db.freeze(),previewing:id=>streams.m.has(id),macs:()=>db.list().map(c=>({name:c.name,mac:c.mac||'',hw:c.hw||''})),close(){for(const id of tests.keys())stopTest(id,'fermeture de TPR Live');if(watchT)clearInterval(watchT);streams.killAll();for(const t of stops.values())clearTimeout(t);for(const t of focusStops.values())clearTimeout(t);for(const id of [...tours.keys()])stopTour(id)},sources,status};
}
module.exports={videoUrl,mount,open,PTZ,isLan,store,snapshot,readSettings,applySettings,hasPass};
