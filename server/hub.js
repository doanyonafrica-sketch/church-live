/* Client du relais Internet (voir ../relay/hub.js et GUIDE-INTERNET.md).
   Le PC se relie au relais ; celui-ci lui amène les téléphones qui ne sont pas sur le Wi-Fi de l'église (4G, autre Wi-Fi).
   Chaque téléphone arrive comme une connexion WebSocket ordinaire : le serveur, la fenêtre de contrôle, le journal et les tests ne changent pas.
   Rien n'est ouvert sur le PC : c'est lui qui appelle le relais (aucune configuration du routeur de l'église). */
const {WebSocket}=require('ws'),crypto=require('crypto');
const sha256=s=>crypto.createHash('sha256').update(String(s)).digest('hex');
/* « live.eglise.org » → wss://live.eglise.org ; schéma écrit respecté ; une adresse et rien d'autre (ni chemin, ni identifiants, ni paramètres) */
function wsBase(u){
  u=String(u||'').trim();if(!u||u.length>200)return null;
  if(!/^[a-z]+:\/\//i.test(u))u='wss://'+u;
  let x;try{x=new URL(u)}catch{return null}
  const sch={'https:':'wss:','wss:':'wss:','http:':'ws:','ws:':'ws:'}[x.protocol];
  if(!sch||x.username||x.password||!x.hostname)return null;
  return sch+'//'+x.host}
/* Liste STUN/TURN reçue du relais : on ne garde que des adresses stun:/turn:/turns: et des identifiants simples */
function cleanIce(l){
  const out=[];if(!Array.isArray(l))return out;
  for(const s of l.slice(0,6)){
    if(!s||typeof s!=='object')continue;
    const u=(Array.isArray(s.urls)?s.urls:[s.urls]).filter(x=>typeof x==='string'&&x.length<200&&/^(stun|turn|turns):[\w.\-:\[\]%]+(\?transport=(udp|tcp))?$/i.test(x)).slice(0,6);
    if(!u.length)continue;
    const o={urls:u};
    if(typeof s.username==='string'&&s.username.length<200)o.username=s.username;
    if(typeof s.credential==='string'&&s.credential.length<200)o.credential=s.credential;
    out.push(o)}
  return out}
function create({wss,log=()=>{},WS=WebSocket,pingMs=20000}){
  let cfg=null,base=null,ctl=null,timer=null,pingT=null,backoff=1000,stopped=true;
  const h={state:'off',error:'',ice:[],chans:new Set()};
  const setState=(s,e='')=>{if(h.state!==s||h.error!==e){h.state=s;h.error=e;log('hub',{state:s,why:String(e).slice(0,60)})}};
  function stop(){stopped=true;clearTimeout(timer);clearInterval(pingT);if(ctl){try{ctl.terminate()}catch{}ctl=null}for(const c of [...h.chans]){try{c.terminate()}catch{}}h.chans.clear();h.ice=[];setState('off')}
  function start(c){
    stop();cfg=c&&c.url&&c.secret&&c.code?c:null;base=cfg&&wsBase(cfg.url);
    if(!cfg||!base)return false;
    stopped=false;backoff=1000;connect();return true}
  function retry(){if(stopped)return;clearTimeout(timer);timer=setTimeout(connect,backoff);if(timer.unref)timer.unref();backoff=Math.min(backoff*2,30000)}
  function connect(){
    if(stopped)return;
    setState('connecting',h.state==='error'?h.error:'');
    let ws;try{ws=new WS(base+'/pc',{headers:{Authorization:'Bearer '+cfg.secret},handshakeTimeout:10000})}catch{setState('error','adresse invalide');return retry()}
    ctl=ws;let alive=true;
    ws.on('open',()=>ws.send(JSON.stringify({type:'hello',v:1,codeHash:sha256(cfg.code)})));
    ws.on('pong',()=>{alive=true});
    ws.on('message',d=>{let m;try{m=JSON.parse(d)}catch{return}if(!m||typeof m!=='object')return;
      if(m.type==='hello-ok'){backoff=1000;setState('connected')}
      else if(m.type==='ice')h.ice=cleanIce(m.iceServers);
      else if(m.type==='phone'&&/^[\w-]{6,40}$/.test(String(m.id||''))&&h.chans.size<16)channel(String(m.id),String(m.ip||''))});
    ws.on('error',e=>{const t=String(e&&e.message||'');setState('error',/401/.test(t)?'secret refusé par le relais':String(e&&e.code||t||'erreur').slice(0,60))});
    ws.on('close',()=>{if(ctl===ws){ctl=null;h.ice=[]}clearInterval(pingT);if(!stopped){if(h.state==='connected')setState('connecting');retry()}});
    clearInterval(pingT);pingT=setInterval(()=>{if(ws.readyState!==1)return;if(!alive){ws.terminate();return}alive=false;try{ws.ping()}catch{}},pingMs);if(pingT.unref)pingT.unref()}
  /* Canal de retour pour UN téléphone : le serveur le reçoit comme une connexion normale. Son adresse commence par « hub: » : jamais prise pour le PC lui-même, le code Internet est obligatoire. */
  function channel(id,ip){
    const c=new WS(base+'/pc-chan?id='+encodeURIComponent(id),{headers:{Authorization:'Bearer '+cfg.secret},handshakeTimeout:10000});
    c._hub=true;c._hubIp=ip.replace(/[^0-9a-fA-F:.]/g,'').slice(0,45)||'?';
    h.chans.add(c);wss.clients.add(c);   /* le battement de cœur du serveur surveille aussi ces canaux */
    c.on('close',()=>{h.chans.delete(c);wss.clients.delete(c)});c.on('error',()=>{});
    wss.emit('connection',c,{socket:{remoteAddress:'hub:'+c._hubIp},headers:{}})}
  return{start,stop,wsBase,status:()=>({state:h.state,error:h.error,ice:h.ice.length,phones:h.chans.size}),get ice(){return h.ice}}}
module.exports={create,wsBase,cleanIce,sha256};
