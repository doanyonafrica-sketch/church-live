/* Le PC annonce ses adresses aux téléphones (réseau local, tunnel Internet) pour qu'ils le retrouvent s'il change d'adresse :
   à la connexion, puis dès que le tunnel gratuit prend une nouvelle adresse. Bout en bout : vrai serveur, vrai tunnel (faux client SSH), fausse box. */
const assert=require('assert'),http=require('http'),net=require('net'),fs=require('fs'),os=require('os'),path=require('path'),WebSocket=require('ws');
const {createServer}=require('../server'),{fakeBox}=require('./fakebox');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(f,ms=6000,why='')=>{const t=Date.now();while(Date.now()-t<ms){if(await f())return;await wait(25)}throw new Error('délai dépassé : '+why)};
const get=(port,p,method='GET',body,headers={})=>new Promise(r=>{const q=http.request({host:'127.0.0.1',port,path:p,method,headers:{...(body?{'Content-Type':'application/json'}:{}),...headers}},x=>{let b='';x.on('data',d=>b+=d);x.on('end',()=>{let j=null;try{j=JSON.parse(b)}catch{}r({status:x.statusCode,json:j,headers:x.headers})})});if(body)q.write(JSON.stringify(body));q.end()});
const freePort=()=>new Promise(r=>{const s=net.createServer().listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>r(p))})});
const phone=port=>new Promise(r=>{const w=new WebSocket('ws://127.0.0.1:'+port+'/ws');w.msgs=[];w.on('message',d=>w.msgs.push(JSON.parse(d)));w.on('open',()=>{w.send(JSON.stringify({type:'join',role:'publisher',room:'main',id:'p1'}));r(w)})});
(async()=>{
  const box=await fakeBox(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'suivi-')),own=await freePort();let n=0;
  const srv=createServer({pin:'123456',dataDir:dir,journal:false,cameras:false,hubPing:400,ipLookup:async()=>'198.51.100.1',tunWatchMs:80,
    upnpOpts:{ssdp:box.ssdp,ifaces:['127.0.0.1'],allowLoopback:true,waitMs:1500,renewMs:300},firewall:async()=>'ok',probe:async()=>({ok:true,detail:''}),
    /* 1er tunnel : adresse aaa, coupé après 1,5 s ; 2e : adresse bbb (le service gratuit change d'adresse à chaque redémarrage) */
    tunnelOpts:{retryMs:60,command:()=>({cmd:process.execPath,args:['-e',n++===0?"console.log('https://aaa.lhr.life');setTimeout(()=>process.exit(1),1500)":"console.log('https://bbb.lhr.life');setInterval(()=>{},1000)"]})}});
  await new Promise(r=>srv.listen(0,'127.0.0.1',r));const port=srv.address().port;

  /* « Qui es-tu ? » : réponse minimale lisible depuis une autre adresse */
  let h=await get(port,'/hello',undefined,undefined,{Origin:'http://localhost'});assert.strictEqual(h.status,200);assert.strictEqual(h.json.app,'tpr-live');assert(h.json.name);assert.strictEqual(h.headers['access-control-allow-origin'],'*');
  assert.deepStrictEqual(Object.keys(h.json).sort(),['app','name'],'rien d\'autre que le nom');
  console.log('OK /hello : « qui es-tu ? » lisible depuis une autre adresse, sans détail');

  /* à la connexion : adresses du réseau, pas de tunnel */
  const p=await phone(port);await until(()=>p.msgs.some(m=>m.type==='addrs'),3000,'adresses annoncées');
  const a0=p.msgs.find(m=>m.type==='addrs');assert(Array.isArray(a0.lan)&&a0.lan.every(x=>new RegExp('^\\d+\\.\\d+\\.\\d+\\.\\d+:'+port+'$').test(x)&&!/^127\.|^169\.254\./.test(x)),JSON.stringify(a0));
  assert.strictEqual(a0.tun,'');assert(a0.pc);
  assert(p.msgs.findIndex(m=>m.type==='onair')<p.msgs.findIndex(m=>m.type==='addrs'),'après l\'état « à l\'antenne » : l\'ordre des messages d\'avant ne change pas');
  console.log('OK connexion : le PC annonce ses adresses du réseau');

  /* tunnel : adresse annoncée dès qu'elle existe, puis la nouvelle après chaque redémarrage du tunnel */
  assert.strictEqual((await get(port,'/api/hub/own','POST',{on:true,port:own})).status,200);
  assert.strictEqual((await get(port,'/api/hub/tunnel','POST',{on:true})).status,200);
  await until(()=>p.msgs.some(m=>m.type==='addrs'&&m.tun==='aaa.lhr.life'),4000,'adresse du tunnel annoncée au téléphone déjà relié');
  await until(()=>p.msgs.some(m=>m.type==='addrs'&&m.tun==='bbb.lhr.life'),6000,'nouvelle adresse annoncée après le redémarrage du tunnel');
  const q=await phone(port);await until(()=>q.msgs.some(m=>m.type==='addrs'),3000);
  assert.strictEqual(q.msgs.find(m=>m.type==='addrs').tun,'bbb.lhr.life','un téléphone qui arrive reçoit tout de suite l\'adresse actuelle');
  console.log('OK tunnel : adresse annoncée, puis la nouvelle quand le tunnel redémarre, et à tout nouveau téléphone');
  p.close();q.close();await new Promise(r=>srv.close(r));box.close&&box.close();
  console.log('TESTS DU SUIVI D\'ADRESSE (PC) PASSENT');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
