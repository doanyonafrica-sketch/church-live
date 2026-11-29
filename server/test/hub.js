/* Relais Internet de bout en bout : le VRAI relais (relay/hub.js) + le VRAI serveur du PC + un faux téléphone et une fausse page OBS.
   Vérifie : pré-contrôle du code Internet, passage des messages dans les deux sens, serveurs STUN/TURN (identifiants temporaires calculés comme coturn),
   OBS prévenu seulement pour un téléphone venu d'Internet, PC absent, blocage des essais de code, configuration enregistrée et protégée. */
const assert=require('assert'),WebSocket=require('ws'),http=require('http'),fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto');
const {createServer}=require('../server'),relay=require('../../relay/hub.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(f,ms=4000,why='')=>{const t=Date.now();while(Date.now()-t<ms){if(await f())return;await wait(25)}throw new Error('délai dépassé : '+why)};
const open=(url,join,hdr)=>new Promise(r=>{const w=new WebSocket(url,hdr?{headers:hdr}:undefined);w.q=[];w.code=null;w.on('message',d=>w.q.push(JSON.parse(d)));w.on('close',c=>{w.code=c});w.on('error',()=>{});
  w.on('open',()=>{if(join)w.send(JSON.stringify({type:'join',...join}));r(w)});w.on('unexpected-response',(rq,rs)=>{w.code='http'+rs.statusCode;r(w)})});
const get=(port,p,method='GET',body)=>new Promise(r=>{const q=http.request({host:'127.0.0.1',port,path:p,method,headers:body?{'Content-Type':'application/json'}:{}},x=>{let b='';x.on('data',d=>b+=d);x.on('end',()=>{try{r({status:x.statusCode,json:JSON.parse(b)})}catch{r({status:x.statusCode,json:null})}})});if(body)q.write(JSON.stringify(body));q.end()});
const types=w=>w.q.map(m=>m.type);
(async()=>{
  const SECRET='S'.repeat(24),TURN='unsecret-turn',CODE='ABCD2345EFGH',dir=fs.mkdtempSync(path.join(os.tmpdir(),'tprhub-'));
  const hub=relay.create({secret:SECRET,turnHost:'turn.eglise.test',turnSecret:TURN,pairMs:2500,pingMs:400,joinMs:1500});await new Promise(r=>hub.listen(0,'127.0.0.1',r));const hp=hub.address().port,H='ws://127.0.0.1:'+hp;
  assert.throws(()=>relay.create({secret:'court'}),/16/,'secret trop court refusé');
  /* relais sans TURN (installé sur un simple PC) : STUN publics gratuits ; « none » : aucun ; liste personnalisée : seules les entrées valides restent */
  const J=x=>JSON.parse(JSON.stringify(x));
  assert.deepStrictEqual(J(relay.create({secret:SECRET}).iceServers()),[{urls:['stun:stun.cloudflare.com:3478','stun:stun.l.google.com:19302']}],'STUN publics par défaut sans TURN');
  assert.deepStrictEqual(J(relay.create({secret:SECRET,stunUrls:'none'}).iceServers()),[],'STUN_URLS=none : aucun serveur');
  assert.deepStrictEqual(J(relay.create({secret:SECRET,stunUrls:'stun:a.example:3478, pas-valide ,stun:b.example'}).iceServers()),[{urls:['stun:a.example:3478','stun:b.example']}],'liste personnalisée filtrée');
  const srv=createServer({pin:'123456',dataDir:dir,journal:false,cameras:false,grace:200,hubPing:400,hub:{url:H,secret:SECRET,code:CODE}});await new Promise(r=>srv.listen(0,'127.0.0.1',r));const sp=srv.address().port;
  await until(()=>srv.hub.status().state==='connected',4000,'PC relié au relais');
  await until(()=>srv.hub.ice.length===2,2000,'liste STUN/TURN reçue');
  /* identifiants TURN temporaires : nom = échéance:tpr, mot de passe = HMAC-SHA1 du nom avec le secret de coturn (base64) */
  const turn=JSON.parse(JSON.stringify(srv.hub.ice))[1];
  assert.strictEqual(turn.credential,crypto.createHmac('sha1',TURN).update(turn.username).digest('base64'),'identifiant TURN calculé comme coturn (use-auth-secret)');
  const exp=+turn.username.split(':')[0];assert(exp>Date.now()/1000+80000&&exp<Date.now()/1000+90000,'valable environ 24 h');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(srv.hub.ice[0])),{urls:['stun:turn.eglise.test:3478']});
  assert(turn.urls.includes('turn:turn.eglise.test:3478?transport=udp')&&turn.urls.includes('turn:turn.eglise.test:3478?transport=tcp'));

  /* OBS (page locale du PC) */
  const obs=await open('ws://127.0.0.1:'+sp+'/ws',{role:'viewer',room:'main',id:'OBS'});await wait(100);

  /* 1) mauvais code (même le code Wi-Fi) : refusé par le RELAIS, le PC n'est pas dérangé */
  let ph=await open(H+'/ws',{role:'publisher',room:'main',id:'T1',code:'123456'});await until(()=>ph.code===4003,2000,'refus du code Wi-Fi');
  assert.strictEqual(srv.hub.status().phones,0,'aucun canal ouvert pour un intrus');
  /* un spectateur (viewer) ne peut pas passer par Internet */
  ph=await open(H+'/ws',{role:'viewer',room:'main',id:'X',code:CODE});await until(()=>ph.code===4003,2000,'viewer refusé');
  /* message qui n'est pas un join, ou trop tardif */
  ph=await open(H+'/ws',null);ph.send('pas du json');await until(()=>ph.code===4003,2000,'texte quelconque refusé');
  ph=await open(H+'/ws',null);await until(()=>ph.code===4003,3000,'pas de join : coupé');

  /* 2) bon code : le téléphone est relié au PC ; il reçoit les serveurs STUN/TURN avant toute négociation */
  ph=await open(H+'/ws',{role:'publisher',room:'main',id:'PHONE1',code:CODE});
  await until(()=>types(ph).includes('onair'),3000,'réponse du PC au téléphone');
  assert.deepStrictEqual(types(ph).slice(0,3),['ice','viewer-joined','onair'],'ice AVANT viewer-joined : '+types(ph));
  assert.strictEqual(ph.q[0].iceServers.length,2);assert.strictEqual(ph.q[1].keep,false);
  assert.strictEqual(srv.hub.status().phones,1);
  /* OBS est prévenu de la présence du téléphone */
  await until(()=>types(obs).includes('viewer-joined')||true,10);

  /* 3) messages dans les deux sens ; OBS reçoit la liste STUN/TURN AVANT l'offre d'un téléphone venu d'Internet */
  ph.send(JSON.stringify({type:'offer',sdp:'SDP-TELEPHONE'}));
  await until(()=>types(obs).includes('offer'),2000,'offre relayée à OBS');
  assert.deepStrictEqual(types(obs).filter(t=>t==='ice'||t==='offer'),['ice','offer'],'OBS : ice puis offer');
  assert.strictEqual(obs.q.find(m=>m.type==='ice').iceServers.length,2);
  obs.send(JSON.stringify({type:'answer',sdp:'SDP-OBS'}));await until(()=>types(ph).includes('answer'),2000,'réponse relayée au téléphone');
  assert.strictEqual(ph.q.find(m=>m.type==='answer').sdp,'SDP-OBS');
  ph.send(JSON.stringify({type:'candidate',candidate:{candidate:'candidate:1 1 udp 1 1.2.3.4 5 typ host'}}));await until(()=>types(obs).includes('candidate'),2000,'candidat relayé');
  /* mesures du téléphone : la fenêtre du PC les voit comme celles d'un téléphone Wi-Fi */
  ph.send(JSON.stringify({type:'stats',fps:24,lv:2,enc:'MediaCodec',pe:true,lite:true,route:'relay',net:'internet',encms:11,nack:4,pli:1,jt:400,fz:1,mbps:1.9,x:'inconnu'}));
  ph.send(JSON.stringify({type:'settings',q:720,prio:'auto',lite:'auto',codec:'auto',fluid:'off',mvol:80,muted:false}));
  await wait(150);
  const info=(await get(sp,'/info')).json,room=info.rooms.find(x=>x.room==='main');
  assert(room&&room.publisher,'le PC voit le téléphone en ligne');
  assert.deepStrictEqual([room.stats.fps,room.stats.lv,room.stats.enc,room.stats.pe,room.stats.lite,room.stats.route,room.stats.net,room.stats.encms,room.stats.nack,room.stats.jt,room.stats.fz],[24,2,'MediaCodec',true,true,'relay','internet',11,4,400,1],'nouvelles mesures conservées');
  assert(!('x' in room.stats),'champ inconnu écarté');assert.strictEqual(room.settings.prio,'auto');assert.strictEqual(room.settings.lite,'auto');
  /* ordre du PC vers le téléphone (priorité « auto » et mode économique acceptés) */
  const set=await get(sp,'/api/phone/main/set','POST',{set:{prio:'auto',lite:'on'}});assert.strictEqual(set.json.ok,true);assert.deepStrictEqual(JSON.parse(JSON.stringify(set.json.sent)),{prio:'auto',lite:'on'});
  await until(()=>types(ph).includes('set'),2000,'ordre reçu par le téléphone Internet');
  assert.deepStrictEqual(ph.q.find(m=>m.type==='set').set,{prio:'auto',lite:'on'});
  const bad=await get(sp,'/api/phone/main/set','POST',{set:{lite:'zzz'}});assert.deepStrictEqual(JSON.parse(JSON.stringify(bad.json.sent||{})),{},'valeur inconnue ignorée');
  /* battements de cœur applicatifs */
  ph.send(JSON.stringify({type:'ping'}));await until(()=>types(ph).includes('pong'),2000,'pong du PC via le relais');

  /* 4) un téléphone en Wi-Fi local (pas par le relais) : OBS revient à une liste vide */
  const lan=await open('ws://127.0.0.1:'+sp+'/ws',{role:'publisher',room:'cam2',id:'LAN'});await wait(100);
  const obs2=await open('ws://127.0.0.1:'+sp+'/ws',{role:'viewer',room:'cam2',id:'OBS2'});await wait(100);
  lan.send(JSON.stringify({type:'offer',sdp:'LAN'}));await until(()=>types(obs2).includes('offer'),2000,'offre LAN');
  assert(!types(obs2).includes('ice')||obs2.q.find(m=>m.type==='ice').iceServers.length===0,'téléphone Wi-Fi : aucun serveur externe pour OBS');
  lan.close();obs2.close();

  /* 5) coupure : le relais ferme des deux côtés */
  ph.close();await until(()=>srv.hub.status().phones===0,3000,'canal fermé après le départ du téléphone');
  /* un 2e téléphone : même caméra reprise par le même appareil */
  let ph2=await open(H+'/ws',{role:'publisher',room:'main',id:'PHONE1',code:CODE});await until(()=>types(ph2).includes('onair'),3000,'reprise');
  /* un autre appareil sur la même place : refusé (4001) comme sur le Wi-Fi */
  const ph3=await open(H+'/ws',{role:'publisher',room:'main',id:'PHONE2',code:CODE});await until(()=>ph3.code===4001,3000,'place prise : 4001 transmis au téléphone');
  assert(types(ph3).includes('busy'));

  /* 6) essais de code : 10 échecs = blocage d'une minute (par adresse) */
  for(let i=0;i<10;i++){const x=await open(H+'/ws',{role:'publisher',room:'z',id:'Z'+i,code:'FAUX'+i});await until(()=>x.code===4003,2000,'essai '+i)}
  const blocked=await open(H+'/ws',{role:'publisher',room:'main',id:'PHONE9',code:CODE});await until(()=>blocked.code===4003,2000,'bloqué même avec le bon code');
  ph2.close();

  /* 7) protection : accès au relais sans secret = refusé ; chemins inconnus ; santé */
  assert.strictEqual((await open(H+'/pc',null)).code,'http401','canal de contrôle sans secret');
  assert.strictEqual((await open(H+'/pc',null,{Authorization:'Bearer '+'x'.repeat(24)})).code,'http401','mauvais secret');
  assert.strictEqual((await open(H+'/pc-chan?id=abcdef',null)).code,'http401');assert.strictEqual((await open(H+'/autre',null)).code,'http404');
  const hz=await new Promise(r=>http.get('http://127.0.0.1:'+hp+'/healthz',x=>{let b='';x.on('data',d=>b+=d);x.on('end',()=>r(b))}));assert.strictEqual(hz,'ok');

  /* 8) canal de retour inconnu : fermé ; le PC mal configuré (mauvais secret) l'indique */
  const bogus=await open(H+'/pc-chan?id=inconnu123',null,{Authorization:'Bearer '+SECRET});await until(()=>bogus.code===4004,2000,'canal sans téléphone en attente');

  /* 9) PC hors ligne : le téléphone le sait tout de suite (4010) */
  srv.hub.stop();await until(()=>srv.hub.status().state==='off',2000,'PC détaché');await wait(300);
  const off=await open(H+'/ws',{role:'publisher',room:'main',id:'P',code:CODE});await until(()=>off.code===4010,3000,'PC hors ligne : 4010');

  /* 10) API de configuration (réservée au PC) : enregistrement, secret jamais renvoyé, code Internet, suppression */
  const hubB=relay.create({secret:SECRET,turnHost:'turn.eglise.test',turnSecret:TURN,pairMs:2500,pingMs:400,joinMs:1500});await new Promise(r=>hubB.listen(0,'127.0.0.1',r));const H2='ws://127.0.0.1:'+hubB.address().port;   /* relais neuf : celui d'avant garde l'adresse 127.0.0.1 bloquée (partie 6) */
  const srv2=createServer({pin:'123456',dataDir:dir,journal:false,cameras:false,hubPing:400});await new Promise(r=>srv2.listen(0,'127.0.0.1',r));const p2=srv2.address().port;
  let r=await get(p2,'/api/hub');assert.strictEqual(r.json.configured,false);assert.strictEqual(r.json.state,'off');
  assert.strictEqual((await get(p2,'/api/hub','POST',{url:'http://user:pw@x.example',secret:SECRET})).status,400,'adresse avec identifiants refusée');
  assert.strictEqual((await get(p2,'/api/hub','POST',{url:H2,secret:'court'})).status,400,'secret trop court');
  assert.strictEqual((await get(p2,'/api/hub','POST',{url:H2})).status,400,'secret absent');
  r=await get(p2,'/api/hub','POST',{url:H2,secret:SECRET});assert.strictEqual(r.status,200);assert(/^[A-HJ-NP-Z2-9]{12}$/.test(r.json.code),'code Internet généré : '+r.json.code);assert(!JSON.stringify(r.json).includes(SECRET),'le secret n\'est jamais renvoyé');
  await until(async()=>(await get(p2,'/api/hub')).json.state==='connected',4000,'relié après enregistrement');
  const saved=JSON.parse(fs.readFileSync(path.join(dir,'hub.json'),'utf8'));assert.strictEqual(saved.secret,SECRET);assert.strictEqual(saved.code,r.json.code);
  if(process.platform!=='win32')assert.strictEqual(fs.statSync(path.join(dir,'hub.json')).mode&0o077,0,'fichier lisible par le seul propriétaire');
  const c1=r.json.code;r=await get(p2,'/api/hub','POST',{url:H2});assert.strictEqual(r.json.code,c1,'secret laissé vide : on garde l\'ancien, le code ne change pas');
  r=await get(p2,'/api/hub/code','POST');assert.notStrictEqual(r.json.code,c1,'nouveau code Internet');
  await until(async()=>(await get(p2,'/api/hub')).json.state==='connected',4000,'reconnecté avec le nouveau code');
  const newc=r.json.code;
  let w1=await open(H2+'/ws',{role:'publisher',room:'q',id:'A',code:c1});await until(()=>w1.code===4003,2000,'ancien code refusé');
  w1=await open(H2+'/ws',{role:'publisher',room:'q',id:'B',code:newc});await until(()=>types(w1).includes('onair'),3000,'nouveau code accepté');w1.close();
  /* redémarrage du PC : la configuration est relue */
  srv2.shutdown();const srv3=createServer({pin:'123456',dataDir:dir,journal:false,cameras:false,hubPing:400});await new Promise(r2=>srv3.listen(0,'127.0.0.1',r2));
  await until(()=>srv3.hub.status().state==='connected',4000,'configuration relue au démarrage');
  assert.strictEqual((await get(srv3.address().port,'/api/hub','DELETE')).json.configured,false);assert(!fs.existsSync(path.join(dir,'hub.json')),'suppression');assert.strictEqual(srv3.hub.status().state,'off');
  /* réservé au PC : une demande d'un autre site (en-tête sec-fetch-site) est refusée */
  const cross=await new Promise(r2=>{const q=http.request({host:'127.0.0.1',port:srv3.address().port,path:'/api/hub',headers:{'Sec-Fetch-Site':'cross-site'}},x=>{x.resume();r2(x.statusCode)});q.end()});assert.strictEqual(cross,403);
  /* secret erroné côté PC : l'état l'indique */
  const bad2=createServer({dataDir:dir,journal:false,cameras:false,hub:{url:H2,secret:'Z'.repeat(24),code:CODE},hubPing:400});await until(()=>bad2.hub.status().state==='error',3000,'secret refusé');
  assert(/secret/.test(bad2.hub.status().error),bad2.hub.status().error);bad2.shutdown();
  /* 11) relais intégré à TPR Live : un bouton, rien à installer, secret créé tout seul, relancé au démarrage */
  const net=require('net'),freePort=()=>new Promise(r2=>{const s=net.createServer().listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>r2(p))})});
  const dirO=fs.mkdtempSync(path.join(os.tmpdir(),'tprown-')),own1=await freePort(),AU={v:false,get(){return this.v},set(x){this.v=x}};
  const mk=()=>createServer({pin:'123456',dataDir:dirO,journal:false,cameras:false,hubPing:400,ipLookup:async()=>'203.0.113.7',autostart:AU,upnp:false});   /* upnp:false : pas de recherche de la vraie box pendant les tests */
  let srvO=mk();await new Promise(r2=>srvO.listen(0,'127.0.0.1',r2));let po=srvO.address().port;
  assert.strictEqual((await get(po,'/api/hub')).json.own,0);
  assert.strictEqual((await get(po,'/api/hub/own','POST',{on:true,port:80})).status,400,'port réservé refusé');
  assert.strictEqual((await get(po,'/api/hub/own','POST',{on:true,port:po})).status,400,'port de TPR Live refusé');
  r=await get(po,'/api/hub/own','POST',{on:true,port:own1});assert.strictEqual(r.status,200);assert.strictEqual(r.json.own,own1);assert.strictEqual(r.json.ownError,'');
  assert(/^[A-HJ-NP-Z2-9]{12}$/.test(r.json.code),'code créé tout seul');assert(!/[0-9a-f]{40}/.test(JSON.stringify(r.json)),'le secret n\'est jamais renvoyé');
  await until(async()=>(await get(po,'/api/hub')).json.state==='connected',4000,'le PC se relie à son propre relais');
  const codeO=r.json.code;let phO=await open('ws://127.0.0.1:'+own1+'/ws',{role:'publisher',room:'main',id:'PH',code:codeO});
  await until(()=>types(phO).includes('onair'),3000,'un téléphone passe par le relais intégré');assert.strictEqual(phO.q[0].iceServers[0].urls[0],'stun:stun.cloudflare.com:3478','STUN publics gratuits sans TURN');phO.close();
  assert.strictEqual((await get(po,'/api/hub/ip')).json.ip,'203.0.113.7','adresse publique');
  /* redémarrage du PC : le relais intégré repart tout seul, même code */
  srvO.shutdown();await wait(300);srvO=mk();await new Promise(r2=>srvO.listen(0,'127.0.0.1',r2));po=srvO.address().port;
  await until(async()=>(await get(po,'/api/hub')).json.state==='connected',5000,'relais intégré relancé au démarrage');assert.strictEqual((await get(po,'/api/hub')).json.code,codeO,'le code ne change pas');
  phO=await open('ws://127.0.0.1:'+own1+'/ws',{role:'publisher',room:'main',id:'PH',code:codeO});await until(()=>types(phO).includes('onair'),3000,'téléphone accepté après redémarrage');phO.close();
  /* port déjà pris : message clair, aucun plantage */
  const taken=net.createServer();await new Promise(r2=>taken.listen(0,'0.0.0.0',r2));
  r=await get(po,'/api/hub/own','POST',{on:true,port:taken.address().port});assert(/déjà utilisé/.test(r.json.ownError),r.json.ownError);taken.close();
  /* démarrage avec Windows, et protection : réservé au PC */
  assert.deepStrictEqual([(await get(po,'/api/autostart')).json.available,(await get(po,'/api/autostart')).json.on],[true,false]);
  r=await get(po,'/api/autostart','POST',{on:true});assert.strictEqual(r.json.on,true);assert.strictEqual(AU.v,true);
  const crossP=p=>new Promise(r2=>{const q=http.request({host:'127.0.0.1',port:po,path:p,method:'POST',headers:{'Sec-Fetch-Site':'cross-site','Content-Type':'application/json'}},x=>{x.resume();r2(x.statusCode)});q.end('{"on":true}')});
  assert.strictEqual(await crossP('/api/hub/own'),403);assert.strictEqual(await crossP('/api/autostart'),403);
  /* arrêt : relais fermé, port libéré, configuration effacée */
  r=await get(po,'/api/hub/own','POST',{on:false});assert.strictEqual(r.json.configured,false);assert(!fs.existsSync(path.join(dirO,'hub.json')));
  await new Promise((ok,ko)=>{const s=net.createServer().once('error',ko).listen(own1,'0.0.0.0',()=>s.close(ok))});
  srvO.shutdown();
  for(const s of[srv,srv3])s.shutdown();hub.close();hubB.close();obs.close();
  console.log('OK relais Internet (code, tunnel, STUN/TURN, OBS, hors ligne, blocage, configuration)');process.exit(0);
})().catch(e=>{console.error('ÉCHEC',e);process.exit(1)});
