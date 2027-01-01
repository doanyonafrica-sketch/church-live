/* Sauvegarde et restauration des réglages, mot de passe d'OBS chiffré */
const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path'),WebSocket=require('ws');
const {createServer,loadPin}=require('../server'),BK=require('../backup');
const mk=()=>fs.mkdtempSync(path.join(os.tmpdir(),'tpr-bk-')),cph=k=>({enc:t=>Buffer.from(k+t).toString('base64'),dec:b=>{const s=Buffer.from(b,'base64').toString();if(!s.startsWith(k))throw Error('autre PC');return s.slice(k.length)}});
const open=async o=>{const s=createServer({journal:false,native:undefined,...o});await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;
  return{s,port,api:async(m,u,b,h={})=>{const r=await fetch('http://127.0.0.1:'+port+u,{method:m,headers:{...(b?{'Content-Type':'application/json'}:{}),...h},body:b&&JSON.stringify(b)});return{st:r.status,j:await r.json()}}}};
(async()=>{
  const d1=mk(),d2=mk(),pin1=loadPin(d1),pin2=loadPin(d2);let relaunched=0;
  const A=await open({dataDir:d1,cipher:cph('PC1:'),pin:pin1});
  /* mot de passe d'OBS */
  assert.deepStrictEqual((await A.api('GET','/api/obs-pass')).j,{ok:true,available:true,pass:''});
  await A.api('POST','/api/obs-pass',{pass:'obs-secret'});assert.strictEqual((await A.api('GET','/api/obs-pass')).j.pass,'obs-secret');
  assert(!fs.readFileSync(path.join(d1,'obs.json'),'utf8').includes('obs-secret'),'chiffré sur le disque');
  assert.strictEqual((await A.api('GET','/api/obs-pass',null,{Origin:'https://exemple.org'})).st,403,'un site web ne peut pas le lire');
  const cam=(await A.api('POST','/api/cameras',{name:'Dôme',host:'192.168.1.182',port:8080,user:'admin',pass:'cam-secret'})).j.camera;
  const cf=path.join(d1,'cameras.json'),L=JSON.parse(fs.readFileSync(cf));assert(L[0].pass.startsWith('enc:'));
  /* sauvegarde */
  assert.strictEqual((await A.api('POST','/api/backup',{pass:'court'})).st,400);
  const file=(await A.api('POST','/api/backup',{pass:'bon mot de passe',ui:{'sx-titles':'["Chorale"]','tpr-obs-cfg':'{"port":4455}','tpr.rangement':'{}','<x>':'non',n:3}})).j.file,txt=JSON.stringify(file);
  for(const x of['cam-secret','obs-secret',pin1,'192.168.1.182','Chorale'])assert(!txt.includes(x),'rien en clair : '+x);
  assert.strictEqual((await A.api('POST','/api/backup',{pass:'bon mot de passe'},{Origin:'https://exemple.org'})).st,403);
  /* restauration sur un AUTRE PC (autre chiffrement Windows) */
  const B=await open({dataDir:d2,cipher:cph('PC2:'),pin:pin2,relaunch:()=>relaunched++});await B.api('POST','/api/cameras',{name:'Ancienne',host:'192.168.1.9'});
  const rs=(b)=>B.api('POST','/api/backup/restore',b);
  assert(/incorrect/.test((await rs({pass:'mauvais mot de passe',file})).j.error));
  const bad={...file,data:Buffer.from(file.data,'base64').map((v,i)=>i===5?v^1:v)};bad.data=Buffer.from(bad.data).toString('base64');
  assert.strictEqual((await rs({pass:'bon mot de passe',file:bad})).st,400,'fichier modifié refusé');
  assert.strictEqual((await rs({pass:'bon mot de passe',file:{a:1}})).st,400);assert.strictEqual((await B.api('POST','/api/backup/relaunch',{})).st,409,'pas de relance sans restauration');
  const ws=new WebSocket('ws://127.0.0.1:'+B.port+'/ws');await new Promise(r=>ws.on('open',r));ws.send(JSON.stringify({type:'join',role:'publisher',room:'main',id:'t1'}));await new Promise(r=>setTimeout(r,200));
  assert.strictEqual((await rs({pass:'bon mot de passe',file})).st,409,'jamais pendant un direct');ws.close();await new Promise(r=>setTimeout(r,200));
  const ok=await rs({pass:'bon mot de passe',file});assert.strictEqual(ok.st,200,JSON.stringify(ok.j));assert.deepStrictEqual(ok.j.ui,{'sx-titles':'["Chorale"]','tpr-obs-cfg':'{"port":4455}','tpr.rangement':'{}'});assert.strictEqual(ok.j.obsPass,'');
  await B.api('POST','/api/cameras',{name:'Tardive',host:'192.168.1.10'});   /* avant le redémarrage : ne doit pas écraser la restauration */
  assert(fs.existsSync(path.join(d2,'cameras.json.avant')),'anciens réglages gardés à côté');
  await B.api('POST','/api/backup/relaunch',{});await new Promise(r=>setTimeout(r,500));assert.strictEqual(relaunched,1);
  const C=await open({dataDir:d2,cipher:cph('PC2:'),pin:loadPin(d2)});
  const cs=(await C.api('GET','/api/cameras')).j;assert.deepStrictEqual(cs.map(c=>[c.id,c.name,c.host,c.port,c.hasPass]),[[cam.id,'Dôme','192.168.1.182',8080,true]],'même identifiant : les adresses déjà dans OBS restent bonnes');
  assert.strictEqual(require('../camera').store(d2,cph('PC2:')).list()[0].pass,'cam-secret');assert.strictEqual(loadPin(d2),pin1,'même code : les téléphones restent appairés');
  assert.strictEqual((await C.api('GET','/api/obs-pass')).j.pass,'obs-secret');
  /* contenu relu */
  const X=BK.clean({cameras:[{id:'../x',host:'192.168.1.2'},{id:'ab',host:'exemple.org'},{id:'ab',host:'192.168.1.2',port:99999}],pin:'12',hub:{url:'file:///x',secret:'s'}},require('../camera'));
  assert.strictEqual(X.cameras.length,1);assert.strictEqual(X.cameras[0].port,65535);assert(!X.pin&&!X.hub);
  console.log('SAUVEGARDE DES RÉGLAGES : TESTS PASSENT');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
