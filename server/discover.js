/* Recherche des caméras IP du réseau (celles branchées sur le switch PoE) : inutile de connaître leur adresse IP.
   Deux méthodes complémentaires, sur chaque carte réseau privée de ce PC :
   1. ONVIF WS-Discovery : un appel en multicast UDP (239.255.255.250:3702) auquel les caméras ONVIF répondent avec leur adresse, leur nom et leur modèle.
      Il trouve aussi une caméra qui n'est pas dans le même sous-réseau que le PC (adresse d'usine 192.168.1.64 alors que le PC est en 192.168.0.x).
   2. Balayage TCP du sous-réseau : ports 554 (flux vidéo RTSP), 80 et 8080, puis un appel ONVIF sans mot de passe (« quelle heure est-il ? », que la norme laisse public)
      pour distinguer une caméra d'une imprimante ou d'une box.
   Seuls les sous-réseaux des cartes réseau de ce PC sont explorés, jamais une adresse choisie par une requête : rien ne sort du réseau local. */
'use strict';
const dgram=require('dgram'),net=require('net'),http=require('http'),os=require('os'),crypto=require('crypto');

/* ───────────── Adresses ───────────── */
const ip2n=s=>{const m=/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(s||''));if(!m)return null;const p=m.slice(1).map(Number);if(p.some(x=>x>255))return null;return(((p[0]*256+p[1])*256+p[2])*256+p[3])};
const n2ip=n=>[Math.floor(n/16777216)&255,(n>>>16)&255,(n>>>8)&255,n&255].join('.');
const maskBits=mask=>{const n=ip2n(mask);if(n==null)return null;const inv=(~n)>>>0;return((inv+1)&inv)===0?32-Math.log2(inv+1):null};
const isPrivate=ip=>{const n=ip2n(ip);if(n==null)return false;const a=Math.floor(n/16777216),b=(n>>>16)&255;return a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168)};
const isLinkLocal=ip=>/^169\.254\.\d{1,3}\.\d{1,3}$/.test(String(ip||''));
const sameNet=(ip,i)=>{const a=ip2n(ip),b=ip2n(i.address),m=ip2n(i.netmask);return a!=null&&b!=null&&m!=null&&((a&m)>>>0)===((b&m)>>>0)};
const byIp=(a,b)=>ip2n(a.ip)-ip2n(b.ip);

/* Cartes réseau utiles : IPv4, privées (ou en 169.254 quand le switch n'a pas de serveur d'adresses), sans les cartes virtuelles (VMware, WSL, VPN…) */
const VIRTUAL=/vEthernet|VMware|VirtualBox|Hyper-V|WSL|docker|veth|virbr|br-|tailscale|zerotier|hamachi|loopback|bluetooth|teredo|isatap|vpn|\btun\d|\btap\d/i;
function lanInterfaces(ni=os.networkInterfaces()){
  const out=[];
  for(const [name,list] of Object.entries(ni||{})){
    if(VIRTUAL.test(name))continue;
    for(const a of list||[]){
      if(!a||!(a.family==='IPv4'||a.family===4)||a.internal)continue;
      const bits=maskBits(a.netmask);if(bits==null||bits>30)continue;
      const priv=isPrivate(a.address);if(!priv&&!isLinkLocal(a.address))continue;
      out.push({name,address:a.address,netmask:a.netmask,bits,scan:priv&&bits>=16})}}
  return out}

/* Adresses à essayer dans le sous-réseau d'une carte (au plus `cap` : au-delà, seul le /24 qui contient le PC) */
function hostsOf(i,cap=512){
  const n=ip2n(i.address),m=ip2n(i.netmask);if(n==null||m==null)return[];
  let base=(n&m)>>>0,size=((~m)>>>0)+1;
  if(size-2>cap){base=(n&0xFFFFFF00)>>>0;size=256}
  const out=[];for(let k=1;k<size-1;k++){const h=base+k;if(h!==n)out.push(n2ip(h))}
  return out}

/* Adresse fixe à donner au PC pour rejoindre une caméra qui n'est pas dans son réseau (même /24, terminaison .10) */
function suggestIp(camIp){const n=ip2n(camIp);if(n==null)return null;const last=n&255;return{ip:n2ip(((n&0xFFFFFF00)>>>0)+(last===10?11:10)),mask:'255.255.255.0'}}

/* ───────────── 1. ONVIF WS-Discovery ───────────── */
const WSD_ADDR='239.255.255.250',WSD_PORT=3702;
const probeXml=id=>'<?xml version="1.0" encoding="UTF-8"?><e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope" xmlns:w="http://schemas.xmlsoap.org/ws/2004/08/addressing" xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery" xmlns:dn="http://www.onvif.org/ver10/network/wsdl"><e:Header><w:MessageID>uuid:'+id+'</w:MessageID><w:To e:mustUnderstand="true">urn:schemas-xmlsoap-org:ws:2005:04:discovery</w:To><w:Action e:mustUnderstand="true">http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</w:Action></e:Header><e:Body><d:Probe><d:Types>dn:NetworkVideoTransmitter</d:Types></d:Probe></e:Body></e:Envelope>';
const tag=(x,n)=>{const m=new RegExp('<(?:[\\w-]+:)?'+n+'\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?'+n+'>').exec(x);return m?m[1].trim():null};

/* Réponse d'une caméra → {ip, port, name, hardware} ; null si ce n'est pas une réponse de découverte lisible */
function parseProbeMatch(xml,from){
  xml=String(xml||'');if(!/ProbeMatch/.test(xml))return null;
  const xa=(tag(xml,'XAddrs')||'').split(/\s+/).filter(Boolean),sc=(tag(xml,'Scopes')||'').split(/\s+/).filter(Boolean);
  let ip=null,port=80;
  const pick=https=>{for(const u of xa){const m=/^(https?):\/\/(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?(?:\/|$)/i.exec(u);
    if(!m||ip2n(m[2])==null||(m[1].toLowerCase()==='https')!==https)continue;
    ip=m[2];port=m[3]?+m[3]:(https?443:80);return true}return false};
  if(!pick(false)&&!pick(true)&&from&&ip2n(from)!=null)ip=from;   /* adresse en https seulement : l'adresse est bonne, le port à confirmer */
  if(!ip)return null;
  if(port<1||port>65535)port=80;
  const sv=k=>{const re=new RegExp('/'+k+'/','i'),r=sc.find(s=>re.test(s));if(!r)return'';try{return decodeURIComponent(r.split(re)[1]||'').replace(/[<>&"'`\r\n]/g,'').slice(0,60)}catch{return''}};
  const ua=/uuid:([0-9a-f-]{36})/i.exec(tag(xml,'EndpointReference')||'');
  const r={ip,port,name:sv('name'),hardware:sv('hardware')};if(ua)r.uuid=ua[1].toLowerCase();return r}

function wsDiscover({ifaces=[],timeout=2500,dgram:dg=dgram}={}){
  return new Promise(resolve=>{
    const found=new Map(),socks=[],timers=[];let done=false;
    const finish=()=>{if(done)return;done=true;timers.forEach(clearTimeout);for(const s of socks){try{s.close()}catch{}}resolve([...found.values()])};
    if(!ifaces.length)return resolve([]);
    for(const i of ifaces){
      let s;try{s=dg.createSocket('udp4')}catch{continue}
      socks.push(s);
      s.on('error',()=>{try{s.close()}catch{}});
      s.on('message',(msg,rinfo)=>{const m=parseProbeMatch(String(msg),rinfo&&rinfo.address);if(m&&!found.has(m.ip))found.set(m.ip,m)});
      try{s.bind(0,i.address,()=>{
        try{s.setMulticastTTL(2);s.setMulticastInterface(i.address)}catch{}
        const send=()=>{if(done)return;const b=Buffer.from(probeXml(crypto.randomUUID()));try{s.send(b,0,b.length,WSD_PORT,WSD_ADDR)}catch{}};
        send();timers.push(setTimeout(send,700))})}   /* UDP peut perdre un paquet : deux appels */
      catch{}}
    timers.push(setTimeout(finish,timeout))})}

/* ───────────── 2. Balayage TCP + vérification ONVIF ───────────── */
const QUICK=[554,80,8080],MORE=[2020,8899,8000,5000];
const tcpOpen=(host,port,ms)=>new Promise(res=>{let done=false;const s=new net.Socket();const fin=v=>{if(!done){done=true;s.destroy();res(v)}};
  s.setTimeout(ms);s.once('connect',()=>fin(true));s.once('timeout',()=>fin(false));s.once('error',()=>fin(false));
  try{s.connect(port,host)}catch{fin(false)}});
async function pool(items,n,fn,deadline=Infinity){
  const out=new Array(items.length);let k=0;
  await Promise.all(Array.from({length:Math.min(n,items.length)},async()=>{while(k<items.length&&Date.now()<deadline){const i=k++;out[i]=await fn(items[i],i)}}));
  return out}
const SOAP_TIME='<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body><GetSystemDateAndTime xmlns="http://www.onvif.org/ver10/device/wsdl"/></s:Body></s:Envelope>';
/* « GetSystemDateAndTime » : la norme ONVIF l'autorise sans mot de passe, toute caméra ONVIF y répond (même une erreur d'autorisation cite le site onvif.org) */
const onvifAnswers=(host,port,ms=1500)=>new Promise(res=>{let done=false;const fin=v=>{if(!done){done=true;res(v)}};
  const q=http.request({host,port,path:'/onvif/device_service',method:'POST',timeout:ms,agent:false,headers:{'Content-Type':'application/soap+xml; charset=utf-8','Content-Length':Buffer.byteLength(SOAP_TIME)}},r=>{
    let b='';r.setEncoding('utf8');r.on('data',d=>{if(b.length<4096)b+=d});r.on('end',()=>fin(/GetSystemDateAndTimeResponse|onvif\.org/i.test(b)));r.on('error',()=>fin(false))});
  q.on('timeout',()=>q.destroy());q.on('error',()=>fin(false));q.end(SOAP_TIME)});

async function scanHosts(hosts,{ports=QUICK,more=MORE,ms=600,conc=128,deadline=Infinity,rtsp=554}={}){
  const jobs=[];for(const h of hosts)for(const p of ports)jobs.push([h,p]);
  const r1=await pool(jobs,conc,([h,p])=>tcpOpen(h,p,ms),deadline),open=new Map();
  jobs.forEach(([h,p],i)=>{if(r1[i]){if(!open.has(h))open.set(h,[]);open.get(h).push(p)}});
  const hs=[...open.keys()],j2=[];
  for(const h of hs)for(const p of more)if(!open.get(h).includes(p))j2.push([h,p]);   /* autres ports ONVIF, seulement sur les adresses qui répondent */
  const r2=await pool(j2,conc,([h,p])=>tcpOpen(h,p,ms),deadline);
  j2.forEach(([h,p],i)=>{if(r2[i])open.get(h).push(p)});
  return(await pool(hs,16,async h=>{
    const ps=open.get(h).slice().sort((a,b)=>a-b);let onvifPort=0;
    for(const p of ps){if(p!==rtsp&&await onvifAnswers(h,p)){onvifPort=p;break}}   /* le port RTSP ne parle pas HTTP : inutile de l'interroger */
    return{ip:h,ports:ps,onvifPort,rtsp:ps.includes(rtsp),rtspPort:rtsp}},deadline)).filter(Boolean)}

/* ───────────── Fusion et résultat ───────────── */
function merge(wsd,scan,{known=[],ifaces=[]}={}){
  const by=new Map();
  for(const w of wsd)by.set(w.ip,{ip:w.ip,port:w.port,kind:'onvif',name:w.name||'',hardware:w.hardware||'',rtsp:false});
  for(const s of scan||[]){
    const o=by.get(s.ip);
    if(o){o.rtsp=s.rtsp;if(s.onvifPort)o.port=s.onvifPort;continue}   /* le balayage a vu le port réellement ouvert */
    if(s.onvifPort)by.set(s.ip,{ip:s.ip,port:s.onvifPort,kind:'onvif',name:'',hardware:'',rtsp:s.rtsp});
    else if(s.rtsp)by.set(s.ip,{ip:s.ip,port:s.ports.find(p=>p!==s.rtspPort)||80,kind:'rtsp',name:'',hardware:'',rtsp:true})}   /* ni ONVIF ni autre : simple flux vidéo */
  return[...by.values()].map(c=>{
    const reachable=!ifaces.length||ifaces.some(i=>sameNet(c.ip,i));
    return{...c,known:known.includes(c.ip),reachable,fix:reachable?null:suggestIp(c.ip)}}).sort(byIp)}

async function discover({ifaces=lanInterfaces(),known=[],dgram:dg,ports,timeout=2500,scan=true,maxMs=12000}={}){
  const t0=Date.now(),deadline=t0+maxMs;
  const [wsd,scans]=await Promise.all([
    wsDiscover({ifaces,timeout,dgram:dg}),
    scan?Promise.all(ifaces.filter(i=>i.scan).map(i=>scanHosts(hostsOf(i),{...ports,deadline}))):[]]);
  return{found:merge(wsd,[].concat(...scans),{known,ifaces}),
    ifaces:ifaces.map(({name,address,netmask,bits,scan})=>({name,address,netmask,bits,scan})),ms:Date.now()-t0}}

module.exports={discover,lanInterfaces,hostsOf,parseProbeMatch,wsDiscover,scanHosts,merge,suggestIp,probeXml,maskBits,sameNet,isPrivate,ip2n,n2ip};
