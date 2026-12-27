/* Relais Internet de TPR Live (à installer sur un petit serveur Internet, voir GUIDE-INTERNET.md).
   Il ne sait RIEN faire d'autre que relier un téléphone au PC de l'église : le PC garde le journal, la fenêtre de contrôle, les tests et OBS.
   Rien n'est enregistré ici, aucune image ne passe par ce programme (la vidéo passe directement ou par le relais TURN coturn).

   Fonctionnement :
   1. Le PC de l'église ouvre un canal de contrôle (/pc) protégé par HUB_SECRET et dit l'empreinte du « code Internet ».
   2. Un téléphone ouvre /ws et envoie son « join » avec le code Internet. Mauvais code : refusé ici, le PC n'est même pas dérangé.
   3. Bon code : le hub prévient le PC (« un téléphone se présente »), le PC ouvre un canal de retour (/pc-chan) et le hub relie les deux.
      Pour le PC, ce téléphone est une connexion comme une autre (même protocole que sur le Wi-Fi).
   4. Le hub donne au PC la liste STUN/TURN (identifiants TURN temporaires, calculés avec TURN_SECRET) : ils servent à la vidéo si le chemin direct est impossible.

   Variables : HUB_SECRET (obligatoire, 16 caractères au moins), TURN_HOST, TURN_SECRET, TURN_PORT (3478), TURN_TTL (86400 s), STUN_URLS (sans TURN : STUN publics gratuits ; « none » pour aucun), PORT (8080), HOST (0.0.0.0),
   TRUST_PROXY=1 (derrière Caddy : l'adresse du téléphone est lue dans X-Forwarded-For). */
const http=require('http'),crypto=require('crypto');
let WSS;try{({WebSocketServer:WSS}=require('ws'))}catch{({WebSocketServer:WSS}=require('../server/node_modules/ws'))}   /* dans le dépôt, ws est celui du serveur ; dans l'image Docker, celui de relay/ */
const sha256=s=>crypto.createHash('sha256').update(String(s)).digest('hex');
const same=(a,b)=>{const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&crypto.timingSafeEqual(x,y)};
const okCode=c=>Number.isInteger(c)&&(c===1000||(c>=3000&&c<=4999))?c:1000;

function create(o={}){
  const SECRET=o.secret||process.env.HUB_SECRET||'';
  if(SECRET.length<16)throw new Error('HUB_SECRET manque ou fait moins de 16 caractères');
  const TURN_HOST=o.turnHost??process.env.TURN_HOST??'',TURN_PORT=+(o.turnPort??process.env.TURN_PORT??3478),TURN_SECRET=o.turnSecret??process.env.TURN_SECRET??'',
    TTL=+(o.turnTtl??process.env.TURN_TTL??86400),TRUST=o.trustProxy??process.env.TRUST_PROXY==='1',
    MAX_PHONES=o.maxPhones??16,PER_IP=o.perIp??8,PAIR_MS=o.pairMs??8000,JOIN_MS=o.joinMs??5000;
  let ctl=null,codeHash='';const pending=new Map(),perIp=new Map(),fails=new Map();let phones=0,anon=0;   /* anon : connexions pas encore authentifiées (limitées à part, pour qu'un inconnu ne puisse pas occuper les places des vrais téléphones) */
  /* Adresse du client : derrière notre reverse proxy, la DERNIÈRE adresse de X-Forwarded-For est celle qu'il a vue (les autres peuvent être inventées) */
  /* Venu de ce PC (tunnel gratuit) : sans cela tous les téléphones partageraient la même adresse, et un inconnu les bloquerait tous */
  const loop=req=>/^(::ffff:)?127\.|^::1$/.test(String(req.socket.remoteAddress||''));
  const ipOf=req=>{if(TRUST||loop(req)){const x=String(req.headers['x-forwarded-for']||'').split(',').map(s=>s.trim()).filter(Boolean);if(x.length)return x[x.length-1].slice(0,45)}return String(req.socket.remoteAddress||'').replace(/^::ffff:/,'').slice(0,45)};
  const authed=req=>{const h=String(req.headers.authorization||'');return h.startsWith('Bearer ')&&same(h.slice(7),SECRET)};
  /* Liste STUN/TURN. Identifiants temporaires : nom = « échéance:tpr », mot de passe = HMAC-SHA1(TURN_SECRET, nom) en base64 (méthode de coturn « use-auth-secret ») */
  /* Sans serveur TURN (relais installé sur un simple PC) : serveurs STUN publics gratuits, pour au moins permettre le chemin direct entre le téléphone et OBS.
     STUN_URLS="stun:hote:port,stun:autre:port" en choisit d'autres ; STUN_URLS=none n'en donne aucun. */
  const STUN=(()=>{const v=String(o.stunUrls??process.env.STUN_URLS??'').trim();if(v.toLowerCase()==='none')return [];const l=v.split(',').map(x=>x.trim()).filter(x=>/^stuns?:[A-Za-z0-9.-]{1,100}(:\d{1,5})?$/.test(x));return l.length?l:['stun:stun.cloudflare.com:3478','stun:stun.l.google.com:19302']})();
  const iceServers=()=>{
    if(!TURN_HOST)return STUN.length?[{urls:STUN.slice()}]:[];
    const out=[{urls:['stun:'+TURN_HOST+':'+TURN_PORT]}];
    if(TURN_SECRET){const user=(Math.floor(Date.now()/1000)+TTL)+':tpr';
      out.push({urls:['turn:'+TURN_HOST+':'+TURN_PORT+'?transport=udp','turn:'+TURN_HOST+':'+TURN_PORT+'?transport=tcp'],username:user,credential:crypto.createHmac('sha1',TURN_SECRET).update(user).digest('base64')})}
    return out};
  const sendCtl=m=>{if(ctl&&ctl.readyState===1)ctl.send(JSON.stringify(m))};
  const srv=http.createServer((q,r)=>{
    if(q.url==='/healthz'){r.writeHead(200,{'Content-Type':'text/plain'});return r.end('ok')}
    r.writeHead(200,{'Content-Type':'text/plain; charset=utf-8'});r.end('TPR Live : relais Internet.\n')});
  const wss=new WSS({noServer:true,maxPayload:1<<17});
  srv.on('upgrade',(req,sock,head)=>{
    const path=String(req.url||'').split('?')[0];
    if(path==='/pc'||path==='/pc-chan'){if(!authed(req)){sock.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');return sock.destroy()}}
    else if(path!=='/ws'){sock.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');return sock.destroy()}
    wss.handleUpgrade(req,sock,head,ws=>{
      ws.on('error',()=>{});
      if(path==='/pc')return onCtl(ws);
      if(path==='/pc-chan')return onChan(ws,new URL(req.url,'http://x').searchParams.get('id')||'');
      onPhone(ws,ipOf(req))})});
  /* Canal de contrôle du PC : un seul à la fois (le plus récent gagne) */
  function onCtl(ws){
    if(ctl){try{ctl.close(4000,'replaced')}catch{}}
    ctl=ws;ws.alive=true;ws.on('pong',()=>{ws.alive=true});
    ws.on('message',d=>{let m;try{m=JSON.parse(d)}catch{return}
      if(m&&m.type==='hello'&&/^[0-9a-f]{64}$/.test(String(m.codeHash||''))){codeHash=m.codeHash;sendCtl({type:'hello-ok'});sendCtl({type:'ice',iceServers:iceServers()})}});
    ws.on('close',()=>{if(ctl===ws){ctl=null;codeHash=''}for(const p of pending.values())p.fail(4010,'pc-offline')})}
  /* Canal de retour ouvert par le PC pour UN téléphone en attente : on relie les deux */
  function onChan(chan,id){
    const p=pending.get(id);if(!p){chan.close(4004,'unknown');return}
    pending.delete(id);clearTimeout(p.timer);
    const ph=p.ws;if(ph.readyState!==1){chan.close(4004,'gone');return}   /* le téléphone est parti entre-temps */
    for(const m of p.buf)chan.send(m.d,{binary:m.bin});
    ph.removeAllListeners('message');
    ph.on('message',(d,bin)=>{if(chan.readyState===1)chan.send(d,{binary:bin})});
    chan.on('message',(d,bin)=>{if(ph.readyState===1)ph.send(d,{binary:bin})});
    chan.alive=true;chan.on('pong',()=>{chan.alive=true});
    ph.on('close',c=>{try{chan.close(okCode(c))}catch{}});
    chan.on('close',c=>{try{ph.close(okCode(c))}catch{}})}
  function onPhone(ph,ip){
    const n=perIp.get(ip)||0;
    if(!ctl||ctl.readyState!==1){ph.close(4010,'pc-offline');return}
    if(anon>=64||n>=PER_IP){ph.close(1013,'busy');return}
    const f=fails.get(ip);if(f&&Date.now()<f.until){ph.close(4003,'blocked');return}
    anon++;perIp.set(ip,n+1);let counted=false;ph.alive=true;ph.on('pong',()=>{ph.alive=true});
    ph.on('close',()=>{if(counted)phones--;else anon--;const k=(perIp.get(ip)||1)-1;k?perIp.set(ip,k):perIp.delete(ip);
      for(const [k2,v] of pending)if(v.ws===ph){clearTimeout(v.timer);pending.delete(k2)}})   /* parti avant d'être relié */
    const buf=[];let first=true;
    const joinT=setTimeout(()=>{if(first)ph.close(4003,'join')},JOIN_MS);
    ph.on('message',(d,bin)=>{
      if(!first){buf.length<200&&buf.reduce((a,x)=>a+x.d.length,0)<65536&&buf.push({d,bin});return}
      first=false;clearTimeout(joinT);let m;try{m=JSON.parse(d)}catch{}
      /* Pré-contrôle : seul un téléphone (publisher) qui présente le bon code Internet dérange le PC */
      if(!m||m.type!=='join'||m.role!=='publisher'||!codeHash||!same(sha256(m.code||''),codeHash)){
        const g=fails.get(ip)||{n:0,until:0};if(++g.n>=10){g.until=Date.now()+60000;g.n=0}fails.set(ip,g);ph.close(4003,'code');return}
      if(phones>=MAX_PHONES){ph.close(1013,'busy');return}
      fails.delete(ip);anon--;phones++;counted=true;buf.push({d,bin});
      const id=crypto.randomBytes(12).toString('base64url');
      const p={ws:ph,buf,timer:setTimeout(()=>p.fail(4011,'pc-timeout'),PAIR_MS),fail(c,why){pending.delete(id);clearTimeout(p.timer);try{ph.close(c,why)}catch{}}};
      pending.set(id,p);sendCtl({type:'phone',id,ip});
    })}
  /* Battement de cœur : un téléphone ou un PC qui ne répond plus est coupé (Wi-Fi coupé sans fermeture propre) */
  const hb=setInterval(()=>{for(const w of wss.clients){if(w.alive===false){w.terminate();continue}w.alive=false;try{w.ping()}catch{}}if(fails.size>500)fails.clear()},o.pingMs??20000);hb.unref();
  const ice=setInterval(()=>sendCtl({type:'ice',iceServers:iceServers()}),3600000);ice.unref();
  srv.on('close',()=>{clearInterval(hb);clearInterval(ice);for(const w of wss.clients)try{w.terminate()}catch{}});
  srv.iceServers=iceServers;
  return srv}
module.exports={create,sha256};
if(require.main===module){
  const port=+(process.env.PORT||8080),host=process.env.HOST||'0.0.0.0';
  let s;try{s=create()}catch(e){console.error('Erreur :',e.message);process.exit(1)}
  s.listen(port,host,()=>console.log('TPR Live relais Internet : écoute sur '+host+':'+port+(process.env.TURN_HOST?' (TURN '+process.env.TURN_HOST+')':' (sans TURN)')));
  for(const sg of['SIGINT','SIGTERM'])process.on(sg,()=>{s.close();process.exit(0)});
}
