/* Ouverture automatique du port, côté serveur du PC : le VRAI serveur + le relais intégré + une FAUSSE box (test/fakebox.js).
   Vérifie : redirection créée à l'activation du relais, adresse publique lue dans la box, règle du pare-feu demandée, choix « sans UPnP » retenu
   après redémarrage, nouvel essai, retrait à l'arrêt, refus sans relais intégré, aucune recherche de box quand UPnP est coupé. */
const assert=require('assert'),http=require('http'),net=require('net'),fs=require('fs'),os=require('os'),path=require('path');
const {createServer}=require('../server'),{fakeBox}=require('./fakebox');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(f,ms=4000,why='')=>{const t=Date.now();while(Date.now()-t<ms){if(await f())return;await wait(25)}throw new Error('délai dépassé : '+why)};
const get=(port,p,method='GET',body)=>new Promise(r=>{const q=http.request({host:'127.0.0.1',port,path:p,method,headers:body?{'Content-Type':'application/json'}:{}},x=>{let b='';x.on('data',d=>b+=d);x.on('end',()=>{try{r({status:x.statusCode,json:JSON.parse(b)})}catch{r({status:x.statusCode,json:null})}})});if(body)q.write(JSON.stringify(body));q.end()});
const freePort=()=>new Promise(r=>{const s=net.createServer().listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>r(p))})});
(async()=>{
  const box=await fakeBox(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'tprup-')),own=await freePort(),FW=[];
  const mk=x=>createServer({pin:'123456',dataDir:dir,journal:false,cameras:false,hubPing:400,ipLookup:async()=>'198.51.100.1',
    upnpOpts:{ssdp:box.ssdp,ifaces:['127.0.0.1'],allowLoopback:true,waitMs:1500,renewMs:300},firewall:async p=>{FW.push(p);return 'ok'},probe:async()=>({ok:true,detail:''}),
    tunnelOpts:{command:()=>({cmd:process.execPath,args:['-e',"console.log('https://abc-12.lhr.life tunneled');setInterval(()=>{},1000)"]})},...x});
  let srv=mk(),port;const up=async()=>{await new Promise(r=>srv.listen(0,'127.0.0.1',r));port=srv.address().port};await up();
  const st=async()=>(await get(port,'/api/hub')).json;
  /* sans relais intégré : rien à rediriger */
  assert.strictEqual((await get(port,'/api/hub/upnp','POST',{on:true})).status,400);
  assert.strictEqual(box.calls.length,0,'aucune recherche tant que le relais intégré est éteint');
  /* relais intégré : redirection, adresse publique, pare-feu */
  assert.strictEqual((await get(port,'/api/hub/own','POST',{on:true,port:own})).status,200);
  await until(async()=>(await st()).upnp.state==='open',4000,'redirection ouverte');
  let j=await st();assert.strictEqual(j.upnp.enabled,true);assert.strictEqual(j.upnp.externalIp,'203.0.113.7');assert(box.map.has(own+'/TCP'),'port redirigé vers le PC');
  assert.deepStrictEqual(FW,[own],'règle du pare-feu demandée pour ce port');await until(async()=>(await st()).firewall==='ok',2000,'état du pare-feu');
  assert.strictEqual((await get(port,'/api/hub/ip')).json.ip,'203.0.113.7','adresse lue dans la box plutôt que sur un site Internet');
  /* couper UPnP : redirection retirée, choix retenu après redémarrage */
  j=(await get(port,'/api/hub/upnp','POST',{on:false})).json;assert.strictEqual(j.upnp.enabled,false);
  await until(()=>box.map.size===0,3000,'redirection retirée');assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir,'hub.json'),'utf8')).upnp,false);
  srv.shutdown();await wait(300);srv=mk();await up();await until(async()=>(await st()).own===own,3000,'relais repris');
  await wait(700);assert.strictEqual(box.map.size,0,'UPnP coupé : aucune redirection recréée au redémarrage');assert.strictEqual((await st()).upnp.state,'off');
  /* nouvel essai */
  j=(await get(port,'/api/hub/upnp','POST',{on:true})).json;assert.strictEqual(j.upnp.enabled,true);
  await until(()=>box.map.has(own+'/TCP'),3000,'redirection refaite');
  /* tunnel gratuit (faux client SSH) et « Tout vérifier » */
  j=(await get(port,'/api/hub/tunnel','POST',{on:true})).json;assert.strictEqual(j.tunnel.enabled,true);
  await until(async()=>(await st()).tunnel.state==='up',4000,'tunnel ouvert');assert.strictEqual((await st()).tunnel.host,'abc-12.lhr.life');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir,'hub.json'),'utf8')).tunnel,true,'choix du tunnel retenu');
  const ck=await get(port,'/api/check');assert.strictEqual(ck.status,200);assert(ck.json.ok&&Array.isArray(ck.json.items));
  assert(ck.json.items.some(x=>x.id==='access'&&x.status==='ok'&&/abc-12\.lhr\.life/.test(x.detail)),'adresse du tunnel donnée');assert(ck.json.items.some(x=>x.id==='obs')&&ck.json.items.some(x=>x.id==='cpu'));
  /* arrêt du relais intégré : redirection retirée */
  assert.strictEqual((await get(port,'/api/hub/own','POST',{on:false})).status,200);await until(()=>box.map.size===0,3000,'redirection retirée à l\'arrêt');assert.strictEqual((await st()).tunnel.state,'off','tunnel fermé avec le relais');
  srv.shutdown();
  /* UPnP interdit pour l'installation (upnp:false) : jamais de recherche */
  const n=box.calls.length;srv=mk({upnp:false,dataDir:fs.mkdtempSync(path.join(os.tmpdir(),'tprup2-'))});await up();
  assert.strictEqual((await get(port,'/api/hub/own','POST',{on:true,port:await freePort()})).status,200);await wait(600);
  j=await st();assert.strictEqual(j.upnp.available,false);assert.strictEqual(j.upnp.state,'off');assert.strictEqual(box.calls.length,n);
  assert.strictEqual((await get(port,'/api/hub/upnp','POST',{on:true})).status,501);
  assert.strictEqual((await get(port,'/api/hub/tunnel','POST',{on:true})).status,200,'tunnel autorisé même sans UPnP');
  srv.shutdown();box.close();
  console.log('upnphub : OK');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
