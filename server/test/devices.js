/* Version de l'application et modèle de chaque téléphone : annoncés à CHAQUE connexion (message « device »), repris par /info (fenêtre de contrôle)
   et par /api/check (« Tout vérifier avant le culte »). Bout en bout, avec un vrai serveur et de faux téléphones. */
const assert=require('assert'),WebSocket=require('ws'),http=require('http'),fs=require('fs'),os=require('os'),path=require('path');
const {createServer}=require('../server');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const open=(port,role,room,id)=>new Promise(r=>{const w=new WebSocket('ws://127.0.0.1:'+port+'/ws');w.on('open',()=>{w.send(JSON.stringify({type:'join',role,room,id}));r(w)})});
const send=(w,m)=>w.send(JSON.stringify(m));
const req=(port,p,headers={})=>new Promise(res=>{const q=http.request({host:'127.0.0.1',port,path:p,method:'GET',headers},r=>{let b='';r.on('data',d=>b+=d);r.on('end',()=>{let j=null;try{j=JSON.parse(b)}catch{}res({status:r.statusCode,json:j})})});q.on('error',()=>res({status:0}));q.end()});
const GOOD={type:'stats',fps:30,mbps:4.2,rtt:9,loss:0,res:'1280×720',limit:'none',level:'ok',thermal:0,battery:80,charging:true,rssi:-60,link:150,freq:5200,codec:'h264',pe:true};
const UA='Mozilla/5.0 (Linux; Android 13; SM-A137F Build/TP1A) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';
(async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dev-'));
  const srv=createServer({grace:300,cameras:false,dataDir:dir,apkVersion:'1.4.0',testMs:1500,snapMs:50});await new Promise(r=>srv.listen(0,'127.0.0.1',r));const port=srv.address().port;
  const info=async()=>(await req(port,'/info')).json,chk=async()=>(await req(port,'/api/check')).json;
  const room=(i,k)=>i.rooms.find(x=>x.room===k),item=(c,id)=>c.items.find(x=>x.id===id);

  /* version proposée par ce PC, reprise telle quelle par la fenêtre de contrôle */
  let i=await info();assert.strictEqual(i.apk,'1.4.0');assert.deepStrictEqual(i.rooms,[]);
  /* …mais jamais montrée à un appareil du réseau (seul le PC voit les détails) */
  const ext=await req(port,'/info',{Origin:'http://evil.example'});assert.strictEqual(ext.json.apk,undefined,'la version n\'est pas pour les autres appareils');assert.strictEqual(ext.json.rooms,undefined);
  assert.strictEqual((await req(port,'/api/check',{Origin:'http://evil.example'})).status,403,'« Tout vérifier » reste réservé au PC');

  /* téléphone récent mais pas encore à jour : le message « device » est pris en compte dès la connexion */
  const p=await open(port,'publisher','main','p1');await wait(60);
  assert.strictEqual(room(await info(),'main').ver,'','version inconnue tant que le téléphone ne l\'a pas annoncée');
  send(p,{type:'device',ua:UA,cores:8,ram:4,v:'1.3.9'});await wait(60);
  assert.strictEqual(room(await info(),'main').ver,'1.3.9');
  let c=await chk();assert.strictEqual(c.ok,true);
  assert.strictEqual(item(c,'version').status,'warn');assert(/Caméra 1 \(1\.3\.9\)/.test(item(c,'version').title)&&/1\.4\.0/.test(item(c,'version').detail),'téléphone en retard nommé, version attendue indiquée');
  assert.strictEqual(item(c,'power'),undefined,'aucune mesure reçue : pas de verdict sur la batterie');

  /* anciennes applications : la version arrive par le journal du téléphone (même résultat) ; l'annonce suivante complète sans rien effacer */
  send(p,{type:'log',items:[{ev:'device',d:{ua:UA,cores:8,ram:4,v:'1.4.0'},ago:0}]});await wait(60);
  assert.strictEqual(room(await info(),'main').ver,'1.4.0');c=await chk();assert.strictEqual(item(c,'version').status,'ok');
  send(p,{type:'device',v:'1.4.0'});await wait(60);assert.strictEqual(room(await info(),'main').ver,'1.4.0');

  /* valeurs illisibles : ignorées, les bonnes restent */
  for(const bad of[{v:'<img src=x onerror=1>'},{v:'x'.repeat(40)},{v:''},{v:12},{v:null},{v:'1.5.0 \n 9'}]){send(p,{type:'device',...bad});}
  send(p,{type:'device',cores:'huit',ram:-3,ua:12});send(p,{type:'device',cores:1e9,ram:1e9});await wait(100);
  assert.strictEqual(room(await info(),'main').ver,'1.4.0','version illisible : l\'ancienne est conservée');

  /* seul le téléphone (publisher) peut annoncer sa version, pas OBS */
  const v=await open(port,'viewer','main','v1');await wait(60);
  send(v,{type:'device',v:'9.9.9'});send(v,{type:'log',items:[{ev:'device',d:{v:'9.9.9'},ago:0}]});await wait(80);
  assert.strictEqual(room(await info(),'main').ver,'1.4.0','OBS ne peut pas se faire passer pour le téléphone');

  /* batterie, branchement, encodeur : seulement avec des mesures récentes */
  send(p,{...GOOD,charging:true});await wait(60);c=await chk();assert.strictEqual(item(c,'power').status,'ok');assert.strictEqual(item(c,'encoder'),undefined);assert.strictEqual(item(c,'silent'),undefined);
  send(p,{...GOOD,charging:false});await wait(60);c=await chk();assert.strictEqual(item(c,'power').status,'warn');
  send(p,{...GOOD,battery:12,charging:false});await wait(60);c=await chk();assert.strictEqual(item(c,'power').status,'bad');assert(/Caméra 1 \(12 %\)/.test(item(c,'power').title));assert.strictEqual(c.ready,false);
  send(p,{...GOOD,pe:false});await wait(60);c=await chk();assert.strictEqual(item(c,'encoder').status,'warn','encodage par le processeur signalé');
  send(p,{...GOOD,pe:true});await wait(60);c=await chk();assert.strictEqual(item(c,'encoder'),undefined);assert.strictEqual(item(c,'power').status,'ok');
  /* téléphone relié, OBS relié, mais plus aucune mesure depuis plus de 20 s : on avance l'horloge (quelques millisecondes) au lieu d'attendre */
  const real=Date.now;let late;Date.now=()=>real()+25000;try{late=await chk()}finally{Date.now=real}
  assert.strictEqual(item(late,'silent').status,'bad');assert(/Caméra 1 ne répond plus/.test(item(late,'silent').title));assert.strictEqual(late.ready,false);
  assert.strictEqual(item(late,'power'),undefined,'une batterie mesurée il y a 25 s ne dit rien de l\'état actuel');
  c=await chk();assert.strictEqual(item(c,'silent'),undefined,'de retour à l\'heure : le téléphone parle de nouveau');

  /* ce que dit la fenêtre de contrôle : même version dans /info, par téléphone */
  i=await info();assert.strictEqual(room(i,'main').ver,'1.4.0');

  /* le PC redémarre (la salle est oubliée) : le téléphone se reconnecte et ré-annonce tout de suite sa version et son modèle */
  p.close();v.close();await wait(700);
  assert.deepStrictEqual((await info()).rooms,[],'salle oubliée après le délai de grâce');
  const p2=await open(port,'publisher','main','p1');await wait(60);
  assert.strictEqual(room(await info(),'main').ver,'','salle neuve : version à nouveau inconnue…');
  send(p2,{type:'device',ua:UA,cores:8,ram:4,v:'1.4.0'});await wait(60);
  assert.strictEqual(room(await info(),'main').ver,'1.4.0','…jusqu\'à l\'annonce faite à la connexion');

  /* le modèle annoncé par « device » sert au verdict d'aptitude (avant : jamais appris après un redémarrage du PC) */
  const q=await open(port,'publisher','cam2','p2');send(q,{type:'device',ua:UA,cores:8,ram:4,v:'1.4.0'});
  const feed=setInterval(()=>{if(q.readyState===1)send(q,{...GOOD,fps:12,rtt:700,level:'bad'})},20);await wait(150);
  const post=(p)=>new Promise(res=>{const r=http.request({host:'127.0.0.1',port,path:p,method:'POST',headers:{'Content-Type':'application/json','Content-Length':2}},x=>{x.resume();x.on('end',()=>res(x.statusCode))});r.on('error',()=>res(0));r.end('{}')});
  assert.strictEqual(await post('/api/test/cam2/start'),200,'test d\'aptitude démarré');await wait(1900);
  i=await info();const T=room(i,'cam2').test;assert(T&&T.result,'test terminé');assert(/SM-A137F/.test(T.result.device),'modèle repris du message « device » : '+T.result.device);
  /* …et le verdict « non apte » remonte dans « Tout vérifier avant le culte » */
  c=await chk();const F=item(c,'fit');assert(F&&F.status==='warn'&&/Caméra 2/.test(F.title)&&/non apte/.test(F.title),'téléphone non apte signalé : '+JSON.stringify(F));
  assert(F.detail.length>40&&/Ne les mettez pas à l'antenne/.test(F.detail),'conseil donné');
  clearInterval(feed);q.close();p2.close();await wait(50);

  /* sans version de référence (PC lancé depuis les sources) : aucune comparaison, donc aucun faux reproche */
  const dev=createServer({grace:300,cameras:false,dataDir:dir});await new Promise(r=>dev.listen(0,'127.0.0.1',r));const dp=dev.address().port;
  const d1=await open(dp,'publisher','main','p9');send(d1,{type:'device',ua:UA,cores:4,ram:2,v:'0.0.1'});await wait(80);
  const dc=(await req(dp,'/api/check')).json,di=(await req(dp,'/info')).json;
  assert.strictEqual(dc.items.find(x=>x.id==='version'),undefined);assert.strictEqual(di.apk,'');assert.strictEqual(di.rooms[0].ver,'0.0.1');
  d1.close();dev.shutdown&&dev.shutdown();dev.close();srv.shutdown&&srv.shutdown();srv.close();
  console.log('devices : OK');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
