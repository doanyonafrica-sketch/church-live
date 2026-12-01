/* Direct natif : relais du flux MPEG-TS du téléphone vers OBS (native.js), sans dépendance (http seul). */
const http=require('http'),assert=require('assert'),{create}=require('./../native');
const PIN='123456',logs=[];
const nat=create({pin:PIN,log:(e,d)=>logs.push([e,d])});
const srv=http.createServer((q,r)=>{if(!nat.handle(q,r)){r.writeHead(404);r.end()}});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const pkts=(n,tag)=>Buffer.concat(Array.from({length:n},(_,i)=>{const b=Buffer.alloc(188,tag);b[0]=0x47;b[1]=i&255;return b}));
const get=(path,h={})=>new Promise(res=>http.get({port,path,headers:h},r=>res(r)));
let port;
function post(path,h={}){const q=http.request({port,path,method:'POST',headers:{'Transfer-Encoding':'chunked',...h}});const p=new Promise(res=>{q.on('response',r=>res(r));q.on('error',()=>{})});return{q,p}}
(async()=>{
  await new Promise(r=>srv.listen(0,'127.0.0.1',r));port=srv.address().port;
  /* Le PC lui-même (127.0.0.1) n'a pas besoin de code */
  const v=await get('/native/main.ts');assert.equal(v.statusCode,200);assert.equal(v.headers['content-type'],'video/mp2t');
  const got=[];v.on('data',c=>got.push(c));
  const a=post('/native/ingest/main?w=1280&h=720&fps=30&rot=180',{'x-tpr-id':'tel1'});
  /* 5 paquets envoyés en morceaux de tailles irrégulières : OBS ne reçoit que des paquets entiers */
  const all=pkts(5,0xAA);for(const [s,e] of [[0,100],[100,500],[500,501],[501,940]])a.q.write(all.subarray(s,e));
  await sleep(150);
  const sofar=Buffer.concat(got);assert.equal(sofar.length%188,0);assert.equal(sofar.length,5*188);assert.equal(sofar[0],0x47);
  const st=nat.status().find(x=>x.room==='main');assert(st.online&&st.viewers===1&&st.w===1280&&st.h===720&&st.fps===30&&st.rot===180);
  /* Un second téléphone sur la même place est refusé, le direct en cours continue */
  const b=post('/native/ingest/main',{'x-tpr-id':'tel2'});b.q.end();const rb=await b.p;assert.equal(rb.statusCode,409);
  /* Lecteur qui arrive en cours de route : commence sur une frontière de paquet */
  const v2=await get('/native/main.ts');const got2=[];v2.on('data',c=>got2.push(c));await sleep(30);
  a.q.write(pkts(3,0xBB));await sleep(120);
  const g2=Buffer.concat(got2);assert(g2.length>0&&g2.length%188===0&&g2[0]===0x47);
  assert.equal(Buffer.concat(got).length%188,0);
  /* Le même téléphone qui revient (coupure Wi-Fi) reprend sa place */
  const c=post('/native/ingest/main',{'x-tpr-id':'tel1'});c.q.write(pkts(1,0xCC));await sleep(100);
  const rc=await Promise.race([c.p,sleep(200)]);assert(rc&&rc.statusCode===200);
  a.q.destroy();await sleep(50);assert(nat.status().find(x=>x.room==='main').online);   /* l'ancienne connexion qui tombe n'éteint pas la nouvelle */
  c.q.end();await sleep(100);assert(!nat.status().find(x=>x.room==='main').online);
  assert(logs.some(l=>l[0]==='native-start')&&logs.some(l=>l[0]==='native-stop'));
  /* État pour la fenêtre du PC */
  const s=await get('/api/native');let t='';s.on('data',d=>t+=d);await new Promise(r=>s.on('end',r));const j=JSON.parse(t);assert(j.ok&&j.pin&&Array.isArray(j.rooms));
  /* Salle invalide */
  const bad=await get('/native/..%2fx.ts');assert.equal(bad.statusCode,404);
  nat.close();srv.close();srv.closeAllConnections&&srv.closeAllConnections();
  console.log('native : OK');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
