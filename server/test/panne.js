/* Test de la recherche de panne d'une caméra IP (panne.js) : réseau sain, câble défectueux (pertes de ping, connexions qui échouent, lenteurs),
   caméra éteinte, port fermé, identifiant refusé, caméra qui décroche alors que le réseau est sain, et le branchement dans l'API
   (adresse vidéo trouvée enregistrée seulement quand le réseau est sain). */
const assert=require('assert'),http=require('http'),net=require('net'),fs=require('fs'),os=require('os'),path=require('path');
const {diagnose,STEPS}=require('../panne');
let createServer=null;try{({createServer}=require('../server'))}catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e}   /* sans « express » (dépendances non installées) la partie API est sautée */
const SDP='v=0\r\no=- 0 0 IN IP4 127.0.0.1\r\ns=Cam\r\nt=0 0\r\nm=video 0 RTP/AVP 96\r\na=rtpmap:96 H264/90000\r\n';
const api=(port,method,url,body)=>new Promise((res,rej)=>{const d=body?JSON.stringify(body):null;
  const q=http.request({host:'127.0.0.1',port,path:url,method,headers:d?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(d)}:{}},r=>{let t='';r.on('data',c=>t+=c);r.on('end',()=>{let j;try{j=JSON.parse(t)}catch{}res({status:r.statusCode,json:j})})});
  q.on('error',rej);q.end(d)});

/* Fausse caméra RTSP : o.paths = adresses qui existent ; o.auth = répond 401 ; o.dropEvery = une demande sur N est coupée sans réponse */
function fakeCam(o={}){
  let k=0;
  return new Promise(ok=>{const srv=net.createServer(s=>{
    s.on('error',()=>{});let buf='';
    s.on('data',d=>{buf+=d.toString('latin1');if(buf.indexOf('\r\n\r\n')<0)return;
      const first=buf.split('\r\n')[0];buf='';k++;
      if(!/^DESCRIBE /.test(first))return s.end('HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n');
      if(o.dropEvery&&k%o.dropEvery===0)return s.destroy();
      if(o.auth)return s.end('RTSP/1.0 401 Unauthorized\r\nCSeq: 1\r\nWWW-Authenticate: Digest realm="Fake", nonce="n1"\r\n\r\n');
      const p=first.split(' ')[1].replace(/^rtsp:\/\/[^/]+/,'')||'/';
      if(!(o.paths||['/stream1']).includes(p))return s.end('RTSP/1.0 404 Not Found\r\nCSeq: 1\r\n\r\n');
      s.end('RTSP/1.0 200 OK\r\nCSeq: 1\r\nContent-Type: application/sdp\r\nContent-Length: '+SDP.length+'\r\n\r\n'+SDP)});
  });srv.listen(0,'127.0.0.1',()=>ok({srv,port:srv.address().port}))})}

const FAST={n:8,gap:5,pings:3,tries:4};
const good=async()=>({loss:0,avg:1,n:3});
const base=(c,o={})=>({host:'127.0.0.1',port:c.port,ports:[c.port],ping:good,...FAST,...o});

(async()=>{
  /* ── Réseau sain, flux vidéo stable : « ok » + adresse trouvée à enregistrer ── */
  let c=await fakeCam();
  let d=await diagnose(base(c));
  assert.strictEqual(d.verdict,'ok',JSON.stringify(d));
  assert.strictEqual(d.fix&&d.fix.rtsp,'rtsp://127.0.0.1:'+c.port+'/stream1');
  assert(d.evidence.every(e=>e.s==='ok')&&d.evidence.length===3,JSON.stringify(d.evidence));
  assert.strictEqual(d.steps.length,0);
  /* adresse déjà enregistrée : pas de « correction » à refaire */
  d=await diagnose(base(c,{rtsp:'rtsp://127.0.0.1:'+c.port+'/stream1'}));assert.strictEqual(d.verdict,'ok');assert.strictEqual(d.fix,null);
  console.log('OK réseau sain : « ok », adresse vidéo trouvée proposée à l\'enregistrement');

  /* ── Câble : pertes au ping ── */
  d=await diagnose(base(c,{ping:async()=>({loss:20,avg:3,n:20})}));
  assert.strictEqual(d.verdict,'cable');assert.strictEqual(d.fix,null,'jamais de correction logicielle quand le câble est en cause');
  assert.deepStrictEqual(d.steps.map(s=>s.min),[3,2,2]);assert(/court et connu/.test(d.steps[0].title)&&/RJ45/.test(d.steps[1].title)&&/stabilité/.test(d.steps[2].title));
  /* ── Câble : connexions qui échouent par moments (lien qui se coupe et reprend) ── */
  let k=0;const real=require('../panne').tcpTime;
  d=await diagnose(base(c,{tcp:(h,p,ms)=>(++k>3&&k%4===0)?Promise.resolve(null):real(h,p,ms)}));
  assert.strictEqual(d.verdict,'cable',JSON.stringify(d));assert(/sans réponse/.test(d.text));assert(d.evidence.some(e=>/instable/.test(e.v)),'coupures/reprises signalées');
  /* ── Câble : réponses très lentes par moments ── */
  k=0;d=await diagnose(base(c,{tcp:async(h,p,ms)=>{const t=await real(h,p,ms);return (++k>3&&k%2===0)?250:t}}));
  assert.strictEqual(d.verdict,'cable');assert(/lentes/.test(d.text));
  console.log('OK câble : pertes au ping, connexions qui échouent, lenteurs → « cable » + 3 vérifications, aucune correction logicielle');

  /* ── Caméra éteinte / port fermé ── */
  const dead=await fakeCam();const dp=dead.port;await new Promise(x=>dead.srv.close(x));
  d=await diagnose({host:'127.0.0.1',port:dp,ports:[dp],ping:async()=>({loss:100,n:3}),...FAST});assert.strictEqual(d.verdict,'absente');assert.strictEqual(d.steps.length,3);
  d=await diagnose({host:'127.0.0.1',port:dp,ports:[dp],ping:async()=>({loss:0,n:3}),...FAST});assert.strictEqual(d.verdict,'ports');
  d=await diagnose({host:'127.0.0.1',port:dp,ports:[dp],ping:async()=>null,...FAST});assert.strictEqual(d.verdict,'absente');assert(d.evidence[0].k==='Ping'&&/non disponible/.test(d.evidence[0].v));
  console.log('OK caméra éteinte (ping perdu), ports fermés (ping bon), ping indisponible');

  /* ── Réseau sain, mais aucun port RTSP (seul un serveur web répond) ── */
  const web=await new Promise(x=>{const s=http.createServer((q,w)=>{w.statusCode=404;w.end('x')});s.listen(0,'127.0.0.1',()=>x(s))});
  d=await diagnose({host:'127.0.0.1',port:web.address().port,ports:[dp],ping:good,...FAST});assert.strictEqual(d.verdict,'ports');assert(/Le réseau est sain/.test(d.title));web.close();

  /* ── Identifiant refusé : on le dit, sans rien conclure sur le câble ── */
  const au=await fakeCam({auth:true});
  d=await diagnose(base(au));assert.strictEqual(d.verdict,'auth');
  d=await diagnose(base(au,{user:'admin',pass:'faux',rtsp:'rtsp://127.0.0.1:'+au.port+'/stream1'}));assert.strictEqual(d.verdict,'auth');
  au.srv.close();
  /* ── Adresse inconnue ── */
  const nf=await fakeCam({paths:['/zzz-inconnue']});
  d=await diagnose(base(nf));assert.strictEqual(d.verdict,'adresse');nf.srv.close();
  console.log('OK ports sans RTSP, identifiant refusé, adresse vidéo introuvable');

  /* ── Réseau sain mais la caméra décroche (une demande vidéo sur trois coupée) : ce n'est PAS le câble ── */
  const fl=await fakeCam({dropEvery:3});
  d=await diagnose(base(fl,{rtsp:'rtsp://127.0.0.1:'+fl.port+'/stream1',tcp:real,tries:6}));
  assert.strictEqual(d.verdict,'camera',JSON.stringify(d));assert(/pas en cause/.test(d.text));assert(/lecteurs/.test(d.steps[0].title));
  fl.srv.close();
  console.log('OK réseau sain + caméra qui décroche → « camera » (lecteurs en trop, PoE), pas « cable »');

  /* Mot de passe dans une adresse proposée : détecté sous toutes ses écritures (« ! » devient %21 : encodeURIComponent le laisse tel quel) */
  {const {hasPass}=require('../camera');
   assert(hasPass('rtsp://127.0.0.1:554/user=admin_password=s3cret%21_channel=1','s3cret!'),'%21');
   assert(hasPass('rtsp://admin:s3cret!@127.0.0.1:554/s','s3cret!'),'tel quel');
   assert(hasPass('rtsp://127.0.0.1:554/p=a%2Fb%40c','a/b@c'),'autres caractères encodés');
   assert(!hasPass('rtsp://127.0.0.1:554/stream1','s3cret!')&&!hasPass('rtsp://127.0.0.1:554/stream1',''),'adresse propre : gardée');
   console.log('OK mot de passe dans l\'adresse proposée : détecté même encodé (%21)')}
  /* ── Branchement dans l'API ── */
  if(!createServer){console.log('SAUTÉ : partie API (express non installé : lancez npm ci dans server/)');c.srv.close();console.log('TESTS DE LA RECHERCHE DE PANNE (diagnostic) PASSENT');process.exit(0)}
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tpr-panne-'));let calls=0,resp;
  const srv=createServer({dataDir:dir,snapshotCamera:async()=>null,panneCamera:async a=>{calls++;assert.strictEqual(a.host,'127.0.0.1');return resp}});
  await new Promise(x=>srv.listen(0,x));const port=srv.address().port;
  let r=await api(port,'POST','/api/cameras',{name:'Dôme',host:'127.0.0.1',port:c.port,user:'admin',pass:'s3cret!'});const id=r.json.camera.id;
  r=await api(port,'POST','/api/cameras/zzzz/panne');assert.strictEqual(r.status,404);
  /* câble : rien n'est enregistré */
  resp={ok:true,verdict:'cable',title:'t',text:'x',evidence:[],steps:STEPS.cable,fix:null,ms:1};
  r=await api(port,'POST','/api/cameras/'+id+'/panne');assert(r.json.ok&&r.json.verdict==='cable'&&r.json.steps.length===3&&r.json.fix===null);
  r=await api(port,'GET','/api/cameras');assert.strictEqual(r.json[0].rtsp,'');
  /* réseau sain : l'adresse trouvée est enregistrée */
  resp={ok:true,verdict:'ok',title:'t',text:'x',evidence:[],steps:[],fix:{rtsp:'rtsp://127.0.0.1:'+c.port+'/stream1'},ms:1};
  r=await api(port,'POST','/api/cameras/'+id+'/panne');assert.strictEqual(r.json.fix.rtsp,'rtsp://127.0.0.1:'+c.port+'/stream1');
  r=await api(port,'GET','/api/cameras');assert.strictEqual(r.json[0].rtsp,'rtsp://127.0.0.1:'+c.port+'/stream1');
  /* adresse contenant le mot de passe : jamais gardée */
  await api(port,'PUT','/api/cameras/'+id,{rtsp:''});
  resp={...resp,fix:{rtsp:'rtsp://127.0.0.1:'+c.port+'/user=admin_password=s3cret%21_channel=1'}};
  r=await api(port,'POST','/api/cameras/'+id+'/panne');assert.strictEqual(r.json.fix,null);
  r=await api(port,'GET','/api/cameras');assert.strictEqual(r.json[0].rtsp,'');
  /* deux clics en même temps : une seule recherche */
  calls=0;let rel;resp=new Promise(x=>rel=x);
  const p1=api(port,'POST','/api/cameras/'+id+'/panne'),p2=api(port,'POST','/api/cameras/'+id+'/panne');
  await new Promise(x=>setTimeout(x,100));rel({ok:true,verdict:'ok',title:'t',text:'x',evidence:[],steps:[],fix:null,ms:1});await Promise.all([p1,p2]);
  assert.strictEqual(calls,1,'une seule recherche pour deux clics');
  console.log('OK API : rien d\'enregistré si câble, adresse enregistrée si réseau sain, jamais avec le mot de passe, une recherche à la fois');

  srv.close();c.srv.close();console.log('TOUS LES TESTS DE LA RECHERCHE DE PANNE PASSENT');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
