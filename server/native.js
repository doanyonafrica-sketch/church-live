/* Direct natif : le téléphone (APK) envoie sa caméra et son micro en H.264 + AAC dans un flux MPEG-TS, sans navigateur ni WebRTC.
   Le PC ne décode rien et ne ré-encode rien : il recopie les octets vers OBS (Source média, adresse http://localhost:3000/native/main.ts).
   - POST /native/ingest/<salle>?w=&h=&fps=&rot=  : le téléphone envoie le flux (corps de requête sans fin). En-têtes : X-TPR-Code (code d'appairage), X-TPR-Id (identifiant du téléphone).
   - GET  /native/<salle>.ts                      : OBS lit le flux (reste connecté même si le téléphone n'est pas encore là).
   - GET  /api/native                             : état (PC seul).
   Une salle = un téléphone ; un second téléphone est refusé (409), le même téléphone qui revient reprend sa place. */
const {isLocalAddr,localRequestOk}=require('./security');
const ROOM=/^[\w-]{1,32}$/,PKT=188,MAXV=8,MAXROOMS=16,STALE=6000,VIEW_BACKLOG=1<<20;
const int=(v,max)=>{v=parseInt(v,10);return v>=0&&v<=max?v:0};
function create({pin=null,log=()=>{}}={}){
  const rooms=new Map(),fails=new Map();
  const room=n=>{let r=rooms.get(n);if(!r&&rooms.size<MAXROOMS){r={n,pub:null,viewers:new Set(),rem:Buffer.alloc(0),bytes:0,t0:0,last:0,samples:[],id:'',ip:'',w:0,h:0,fps:0,rot:0};rooms.set(n,r)}return r};
  const alive=r=>r.pub&&Date.now()-r.last<STALE;
  function ok(q,url){   /* PC lui-même : libre ; ailleurs : code d'appairage (10 erreurs → blocage d'une minute) */
    const ip=q.socket.remoteAddress||'';if(!pin||isLocalAddr(ip))return true;
    const f=fails.get(ip)||{n:0,until:0};if(Date.now()<f.until)return false;
    const c=String(q.headers['x-tpr-code']||url.searchParams.get('code')||'');
    if(c===pin){fails.delete(ip);return true}
    if(++f.n>=10){f.until=Date.now()+60000;f.n=0}fails.set(ip,f);if(fails.size>500)fails.clear();log('denied',{room:'native',ip,why:'code'});return false}
  const kbps=r=>{const now=Date.now();while(r.samples.length&&now-r.samples[0][0]>4000)r.samples.shift();if(r.samples.length<2)return 0;
    const a=r.samples[0],b=r.samples[r.samples.length-1],dt=(b[0]-a[0])/1000;return dt>0?Math.round((b[1]-a[1])*8/dt/1000):0};
  function ingest(q,res,name,url){
    const ip=q.socket.remoteAddress||'',id=String(q.headers['x-tpr-id']||'').slice(0,40);
    if(!ok(q,url)){res.writeHead(403);res.end('code');return}
    const r=room(name);if(!r){res.writeHead(503);res.end('rooms');return}
    if(alive(r)&&r.id!==id){log('busy',{room:name,role:'native',ip});res.writeHead(409);res.end('busy');return}
    if(r.pub){try{r.pub.destroy()}catch{}}   /* même téléphone qui revient (ou ancienne connexion morte) : il reprend sa place */
    Object.assign(r,{pub:q,id,ip,rem:Buffer.alloc(0),bytes:0,t0:Date.now(),last:Date.now(),samples:[],w:int(url.searchParams.get('w'),8192),h:int(url.searchParams.get('h'),8192),fps:int(url.searchParams.get('fps'),240),rot:int(url.searchParams.get('rot'),359)});
    q.socket.setNoDelay(true);q.socket.setTimeout(0);log('native-start',{room:name,ip,w:r.w,h:r.h,fps:r.fps,rot:r.rot});
    q.on('data',c=>{
      r.last=Date.now();r.bytes+=c.length;r.samples.push([r.last,r.bytes]);if(r.samples.length>40)r.samples.shift();
      /* seulement des paquets entiers de 188 octets : un lecteur qui arrive en cours de route commence toujours sur une frontière de paquet */
      const b=r.rem.length?Buffer.concat([r.rem,c]):c,n=b.length-b.length%PKT;r.rem=n<b.length?b.subarray(n):Buffer.alloc(0);
      if(!n)return;const out=n===b.length?b:b.subarray(0,n);
      for(const v of r.viewers){if(v.writableLength>VIEW_BACKLOG){try{v.destroy()}catch{}r.viewers.delete(v);continue}try{v.write(out)}catch{}}});
    const end=why=>{if(r.pub!==q)return;r.pub=null;log('native-stop',{room:name,ip,sec:Math.round((Date.now()-r.t0)/1000),mb:Math.round(r.bytes/1e5)/10,why});try{res.end()}catch{}};
    q.on('end',()=>end('fin'));q.on('close',()=>end('coupure'));q.on('error',()=>end('erreur'));
    res.writeHead(200,{'Cache-Control':'no-store'});res.flushHeaders();}
  function view(q,res,name,url){
    if(!ok(q,url)){res.writeHead(403);res.end('code');return}
    const r=room(name);if(!r||r.viewers.size>=MAXV){res.writeHead(503);res.end('busy');return}
    res.writeHead(200,{'Content-Type':'video/mp2t','Cache-Control':'no-store','Connection':'keep-alive','Access-Control-Allow-Origin':'*'});res.flushHeaders();   /* les en-têtes partent tout de suite : OBS reste connecté sans attendre les premières images */
    q.socket.setNoDelay(true);q.socket.setTimeout(0);r.viewers.add(res);
    const gone=()=>r.viewers.delete(res);res.on('close',gone);res.on('error',gone);}
  const status=()=>[...rooms.values()].map(r=>({room:r.n,online:!!alive(r),kbps:alive(r)?kbps(r):0,sec:alive(r)?Math.round((Date.now()-r.t0)/1000):0,viewers:r.viewers.size,w:r.w,h:r.h,fps:r.fps,rot:r.rot,ip:alive(r)?r.ip:''}));
  /* Renvoie true si la requête est traitée ici */
  function handle(q,res){
    if(q.url.indexOf('/native/')!==0&&q.url.indexOf('/api/native')!==0)return false;
    let url;try{url=new URL(q.url,'http://x')}catch{res.writeHead(400);res.end();return true}
    let m;
    if(q.method==='POST'&&(m=/^\/native\/ingest\/([\w-]+)$/.exec(url.pathname))&&ROOM.test(m[1])){ingest(q,res,m[1],url);return true}
    if(q.method==='GET'&&(m=/^\/native\/([\w-]+)\.ts$/.exec(url.pathname))&&ROOM.test(m[1])){view(q,res,m[1],url);return true}
    if(q.method==='GET'&&url.pathname==='/api/native'){if(!localRequestOk(q)){res.writeHead(403);res.end();return true}res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({ok:true,pin:!!pin,rooms:status()}));return true}
    res.writeHead(404);res.end();return true}
  function close(){for(const r of rooms.values()){try{r.pub&&r.pub.destroy()}catch{}for(const v of r.viewers){try{v.destroy()}catch{}}r.viewers.clear()}rooms.clear()}
  return{handle,status,close}}
module.exports={create};
