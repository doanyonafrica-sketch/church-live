/* Ouverture automatique d'un port sur la box Internet (UPnP IGD), sans aucune dépendance.
   1) cherche la box (SSDP, multicast 239.255.255.250:1900) depuis chaque carte réseau du PC
   2) lit sa description (HTTP, réseau local seulement) et trouve le service WANIPConnection / WANPPPConnection
   3) demande la redirection (AddPortMapping), la vérifie, lit l'adresse publique de la box (GetExternalIPAddress)
   4) la renouvelle avant l'échéance (et la refait si la box a redémarré), la retire à l'arrêt.
   Sécurité : une réponse de la box n'est suivie que si elle vient d'une adresse du réseau local, et les ordres ne partent que vers cette même adresse. */
'use strict';
const dgram=require('dgram'),http=require('http'),net=require('net'),os=require('os');

const ST=['urn:schemas-upnp-org:service:WANIPConnection:2','urn:schemas-upnp-org:service:WANIPConnection:1','urn:schemas-upnp-org:service:WANPPPConnection:1',
  'urn:schemas-upnp-org:device:InternetGatewayDevice:2','urn:schemas-upnp-org:device:InternetGatewayDevice:1'];
const E=(msg,code)=>Object.assign(new Error(msg),{code});

/* --- adresses --- */
const ip4=s=>{const m=/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s||'');return m&&m.slice(1).every(n=>+n<256)?m.slice(1).map(Number):null};
const isPrivate=s=>{const a=ip4(s);return !!a&&(a[0]===10||(a[0]===172&&a[1]>=16&&a[1]<=31)||(a[0]===192&&a[1]===168)||(a[0]===169&&a[1]===254))};
/* adresse joignable depuis Internet : ni privée, ni « partagée par l'opérateur » (100.64.0.0/10, CGNAT), ni locale, ni réservée */
const isPublic=s=>{const a=ip4(s);return !!a&&!isPrivate(s)&&a[0]!==0&&a[0]!==127&&a[0]<224&&!(a[0]===100&&a[1]>=64&&a[1]<=127)};
const lanIfaces=()=>{const out=[];for(const l of Object.values(os.networkInterfaces()))for(const i of l||[])if((i.family==='IPv4'||i.family===4)&&!i.internal&&!/^169\.254\./.test(i.address))out.push(i.address);return out};

/* --- XML minimal (les réponses des boxes sont petites et simples) --- */
const tag=(x,t)=>{const m=new RegExp('<(?:\\w+:)?'+t+'(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?'+t+'>','i').exec(x||'');return m?m[1].trim():''};
const unesc=s=>String(s).replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&');
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const services=xml=>{
  const out=[],re=/<service>([\s\S]*?)<\/service>/gi;let m;
  while((m=re.exec(xml))){const t=tag(m[1],'serviceType'),c=tag(m[1],'controlURL');if(/:service:WAN(IP|PPP)Connection:\d+$/i.test(t)&&c)out.push({type:t,control:unesc(c)})}
  const rank=s=>(/WANIP/i.test(s.type)?10:0)+(+/:(\d+)$/.exec(s.type)[1]);
  return out.sort((a,b)=>rank(b)-rank(a))};

/* --- HTTP / SOAP --- */
const req=(url,{method='GET',headers={},body,timeout=4000,max=262144}={})=>new Promise((res,rej)=>{
  let u;try{u=new URL(url)}catch{return rej(E('adresse illisible','bad'))}
  const r=http.request({host:u.hostname,port:u.port||80,path:u.pathname+u.search,method,headers,timeout},x=>{
    const ch=[];let n=0;
    x.on('data',d=>{n+=d.length;if(n>max)return r.destroy(E('réponse trop grande','bad'));ch.push(d)});
    x.on('end',()=>res({status:x.statusCode,body:Buffer.concat(ch).toString('utf8')}));x.on('error',rej)});
  r.on('timeout',()=>r.destroy(E('délai dépassé','timeout')));r.on('error',rej);
  if(body)r.write(body);r.end()});
const soap=async(ctl,type,action,args)=>{
  const body='<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:'+action+' xmlns:u="'+type+'">'
    +Object.entries(args||{}).map(([k,v])=>'<'+k+'>'+esc(v)+'</'+k+'>').join('')+'</u:'+action+'></s:Body></s:Envelope>';
  const r=await req(ctl,{method:'POST',headers:{'Content-Type':'text/xml; charset="utf-8"','SOAPAction':'"'+type+'#'+action+'"','Content-Length':Buffer.byteLength(body)},body});
  if(r.status>=200&&r.status<300)return r.body;
  const e=E(unesc(tag(r.body,'errorDescription'))||('HTTP '+r.status),+tag(r.body,'errorCode')||0);e.http=r.status;throw e};

/* --- recherche de la box : on s'arrête 0,5 s après la première réponse --- */
const discover=({ifaces,ssdp,wait})=>new Promise(res=>{
  const found=new Map(),socks=[];let over=false,t1=null;
  const done=()=>{if(over)return;over=true;clearTimeout(t0);clearTimeout(t1);for(const s of socks)try{s.close()}catch{}res([...found.values()])};
  const t0=setTimeout(done,wait);
  if(!ifaces.length)return done();
  for(const a of ifaces){
    let s;try{s=dgram.createSocket({type:'udp4',reuseAddr:true})}catch{continue}
    socks.push(s);s.on('error',()=>{});
    s.on('message',m=>{const l=/^location:\s*(\S+)/im.exec(m.toString('utf8'));if(l&&!found.has(l[1])){found.set(l[1],{location:l[1]});if(!t1)t1=setTimeout(done,500)}});
    s.bind(0,a,()=>{
      try{s.setMulticastTTL(2);if(!ssdp)s.setMulticastInterface(a)}catch{}
      for(const st of ST){
        const msg=Buffer.from('M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: '+st+'\r\n\r\n');
        try{s.send(msg,ssdp?ssdp.port:1900,ssdp?ssdp.host:'239.255.255.250',()=>{})}catch{}}})}});

/* adresse du PC sur le réseau de la box (la bonne carte réseau, même avec VPN ou plusieurs cartes) */
const localIpFor=(host,port)=>new Promise((res,rej)=>{
  const s=net.connect({host,port,timeout:3000},()=>{const a=s.localAddress;s.destroy();res(a)});
  s.on('timeout',()=>s.destroy(E('délai dépassé','timeout')));s.on('error',rej)});

const WHY={
  606:'La box refuse la demande : activez UPnP dans les réglages de la box.',
  718:port=>'Le port '+port+' est déjà redirigé vers un autre appareil de la box : choisissez un autre port.',
  724:'La box exige le même port à l\'extérieur et à l\'intérieur.',
  727:'La box n\'accepte pas cette redirection de port.',
  501:'La box n\'a pas pu appliquer la redirection.',
  500:'La box n\'a pas pu appliquer la redirection.'};

function create(o={}){
  const log=o.log||(()=>{}),lease=o.leaseS||3600,renewMs=o.renewMs||lease*500,retryMs=o.retryMs||Math.min(renewMs,300000);
  let st={state:'off',port:0,externalIp:'',cgnat:false,box:'',error:'',code:''},g=null,timer=null,gen=0;
  const set=p=>{const was=st.state;st={...st,...p};if(was!==st.state)log('upnp',{state:st.state,code:st.code||undefined})};
  const status=()=>({...st});
  const lanOk=h=>isPrivate(h)||(!!o.allowLoopback&&h==='127.0.0.1');

  /* lit la description de la box : renvoie les services de redirection utilisables */
  const probe=async c=>{
    let u;try{u=new URL(c.location)}catch{throw E('Réponse de la box illisible.','bad')}
    if(u.protocol!=='http:'||!lanOk(u.hostname))throw E('Réponse ignorée : la box doit se trouver sur le réseau local.','bad');
    const d=await req(c.location);
    if(d.status!==200)throw E('Description de la box illisible (HTTP '+d.status+').','desc');
    const svc=services(d.body);
    if(!svc.length)throw E('Cette box ne propose pas la redirection de ports (UPnP limité).','nosvc');
    const local=await localIpFor(u.hostname,+u.port||80);
    if(!lanOk(local))throw E('Adresse du PC inattendue ('+local+').','bad');
    const base=unesc(tag(d.body,'URLBase'))||c.location,box=unesc(tag(d.body,'friendlyName')).replace(/[^\w .\-]/g,'').replace(/\s+/g,' ').trim().slice(0,60);
    return svc.map(s=>{try{const cu=new URL(s.control,base);return cu.hostname===u.hostname&&cu.protocol==='http:'?{control:cu.href,type:s.type,local,box}:null}catch{return null}}).filter(Boolean)};

  const add=async(x,port,l)=>{
    const a=ls=>({NewRemoteHost:'',NewExternalPort:port,NewProtocol:'TCP',NewInternalPort:port,NewInternalClient:x.local,NewEnabled:1,NewPortMappingDescription:o.description||'TPR Live relais',NewLeaseDuration:ls});
    try{await soap(x.control,x.type,'AddPortMapping',a(l));x.lease=l}
    catch(e){if(e.code!==725)throw e;await soap(x.control,x.type,'AddPortMapping',a(0));x.lease=0}};   /* 725 : la box ne gère que les redirections permanentes */
  const check=async(x,port)=>{   /* relit la redirection ; une box sans cette fonction n'est pas une erreur */
    let r;try{r=await soap(x.control,x.type,'GetSpecificPortMappingEntry',{NewRemoteHost:'',NewExternalPort:port,NewProtocol:'TCP'})}catch{return}
    if(unesc(tag(r,'NewInternalClient'))!==x.local||+tag(r,'NewInternalPort')!==port)throw E('La box n\'a pas gardé la redirection.','verify')};
  const publicIp=async x=>{try{const ip=unesc(tag(await soap(x.control,x.type,'GetExternalIPAddress'),'NewExternalIPAddress'));return ip4(ip)&&ip!=='0.0.0.0'?ip:''}catch{return ''}};

  const publish=async(x,port)=>{
    const ip=await publicIp(x),cg=!!ip&&!isPublic(ip);
    set(cg?{state:'cgnat',port,externalIp:ip,cgnat:true,box:x.box,error:'La box n\'a pas d\'adresse publique (adresse reçue : '+ip+') : l\'opérateur la partage entre abonnés, ou une autre box se trouve devant. La redirection est faite mais ne servira à rien.',code:'cgnat'}
      :{state:'open',port,externalIp:ip,cgnat:false,box:x.box,error:'',code:''})};

  const establish=async(port,my)=>{
    const ifaces=o.ifaces||lanIfaces();
    const cands=await discover({ifaces,ssdp:o.ssdp,wait:o.waitMs||3000});
    if(my!==gen)return;
    if(!cands.length)throw E(ifaces.length?'Aucune box UPnP trouvée : UPnP est peut-être désactivé dans la box, ou ce PC est derrière une seconde box.':'Aucun réseau local détecté.','none');
    let first=null;
    for(const c of cands){
      let list;try{list=await probe(c)}catch(e){first=first||e;continue}
      for(const x of list){
        try{await add(x,port,lease);await check(x,port);if(my!==gen)return;g=x;await publish(x,port);return}
        catch(e){first=first||e}}}
    throw first||E('Aucune box utilisable.','none')};

  const why=(e,port)=>{const w=WHY[e.code];return typeof w==='function'?w(port):w||(e.code==='none'||e.code==='nosvc'||e.code==='bad'||e.code==='desc'||e.code==='verify'?e.message:'La box a répondu : '+String(e.message).slice(0,100))};
  const fail=(e,port,my)=>{if(my!==gen)return;g=null;set({state:'error',port,externalIp:'',cgnat:false,error:why(e,port),code:String(e.code||'error')})};

  /* renouvellement : on refait la même demande (sans effet si elle existe déjà), et tout depuis le début si la box a changé ou redémarré */
  const arm=(my,ms)=>{clearTimeout(timer);if(my!==gen)return;timer=setTimeout(()=>tick(my),ms);if(timer.unref)timer.unref()};
  const tick=async my=>{
    if(my!==gen)return;const port=st.port;let ok=false;
    try{
      if(!g)throw E('relance','none');
      g.local=await localIpFor(new URL(g.control).hostname,+new URL(g.control).port||80);
      await add(g,port,lease);await publish(g,port);ok=true}
    catch{try{await establish(port,my);ok=true}catch(e){fail(e,port,my)}}
    arm(my,ok?renewMs:retryMs)};

  const unmap=async()=>{
    const x=g,port=st.port;g=null;
    if(x&&port)try{await Promise.race([soap(x.control,x.type,'DeletePortMapping',{NewRemoteHost:'',NewExternalPort:port,NewProtocol:'TCP'}),new Promise(r=>setTimeout(r,2500))])}catch{}};

  const open=async port=>{
    if(!Number.isInteger(port)||port<1||port>65535)throw new Error('port invalide');
    clearTimeout(timer);const my=++gen;
    if(g&&st.port!==port)await unmap();
    set({state:'searching',port,externalIp:'',cgnat:false,error:'',code:''});
    try{await establish(port,my)}catch(e){fail(e,port,my)}
    arm(my,st.state==='open'||st.state==='cgnat'?renewMs:retryMs);
    return status()};
  const close=async()=>{gen++;clearTimeout(timer);await unmap();st={state:'off',port:0,externalIp:'',cgnat:false,box:'',error:'',code:''}};
  return {open,close,status};
}
module.exports={create,isPublic,isPrivate,services,tag};
