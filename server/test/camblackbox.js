/* Test de la boîte noire des caméras IP : verdicts en mots simples, journal sur disque, outils réseau (MAC, même réseau),
   veille (reprise douce, mesures pendant la coupure, autre appareil sur l'adresse, adresse changée, raté isolé),
   flux secondaire MediaMTX, identifiant ONVIF de la découverte, et branchement réel dans camera.js
   (une vraie connexion TCP locale qui s'arrête puis revient). */
const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path'),net=require('net');
const {verdict,createBlackbox}=require('../blackbox'),{createWatch}=require('../camwatch'),NI=require('../netinfo'),native=require('../native'),{parseProbeMatch}=require('../discover');
const M1='aa:bb:cc:dd:ee:01',M2='aa:bb:cc:dd:ee:99';
const smp=(ping,tcp,mac)=>({ping,tcp,mac:mac||null});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const waitFor=async(f,ms=10000)=>{const t=Date.now();while(Date.now()-t<ms){if(await f())return true;await sleep(60)}return false};
(async()=>{
  /* 1. verdicts */
  assert.strictEqual(verdict({ms:8000,samples:[smp(false,false)]}).code,'lien-court');
  const rb=verdict({ms:60000,samples:[smp(false,false),smp(false,false)],mac0:M1,mac1:M1});assert.strictEqual(rb.code,'redemarrage');assert(/même MAC/.test(rb.text));
  assert.strictEqual(verdict({ms:400000,samples:[]}).code,'longue');
  assert.strictEqual(verdict({ms:60000,samples:[smp(true,false),smp(true,false),smp(true,false)]}).code,'figee','ping oui, services non');
  assert.strictEqual(verdict({ms:60000,samples:[smp(false,false,M2)],mac0:M1}).code,'conflit','MAC différente sur l\'adresse');
  assert.strictEqual(verdict({ms:60000,samples:[smp(true,false,M1),smp(true,false,M2)]}).code,'conflit','deux MAC qui alternent');
  assert.strictEqual(verdict({ms:60000,samples:[],pc:true}).code,'pc');
  const mv=verdict({ms:60000,samples:[],moved:{from:'192.168.1.5',to:'192.168.1.9'},pc:true});
  assert.strictEqual(mv.code,'adresse-changee','adresse changée prime');assert(/192\.168\.1\.9/.test(mv.text)&&/192\.168\.1\.9/.test(mv.short));
  console.log('OK verdicts : adresse changée, autre appareil, réseau du PC, caméra figée, lien instable, redémarrage, coupure longue');

  /* 2. journal sur disque */
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bb-'));const b=createBlackbox({dir,keep:3});
  for(let i=1;i<=4;i++)b.add({t:i*1000,ms:i*1000,id:'a',name:'Dôme',host:'192.168.1.5',v:verdict({ms:i*1000,samples:[]}),s:[[1,0,0,'']]});
  assert.deepStrictEqual(b.list().map(x=>x.t),[4000,3000,2000],'3 coupures gardées, la plus récente d\'abord');
  assert.deepStrictEqual(createBlackbox({dir,keep:3}).list().map(x=>x.t),[4000,3000,2000],'relu depuis le disque');
  assert(/Dôme \(192\.168\.1\.5\)/.test(b.text()));assert.strictEqual(createBlackbox({}).text(),'Aucune coupure enregistrée.');
  console.log('OK journal : conservé sur disque, limité, rapport à copier');

  /* 3. réseau du PC */
  const lst=[{name:'Ethernet',ip:'192.168.1.10',mask:'255.255.255.0'}];
  assert.strictEqual(NI.sameNet('192.168.1.86',lst).name,'Ethernet');assert.strictEqual(NI.sameNet('10.0.0.5',lst),null);
  assert.strictEqual(NI.linkSig('192.168.1.86',lst),'Ethernet=192.168.1.10');assert.strictEqual(NI.linkSig('10.0.0.5',lst),'-');
  const fake=out=>(cmd,args,o,cb)=>cb(null,out);
  const win='\r\nInterface: 192.168.1.10 --- 0x5\r\n  Internet Address      Physical Address      Type\r\n  192.168.1.86          AA-BB-CC-DD-EE-01     dynamic\r\n';
  assert.strictEqual(await NI.arpMac('192.168.1.86',{run:fake(win),list:lst,win:true}),M1);
  assert.strictEqual(await NI.arpMac('192.168.1.86',{run:fake('Address HWtype HWaddress Flags Mask Iface\n192.168.1.86 ether aa:bb:cc:dd:ee:01 C eth0\n'),list:lst,win:false}),M1);
  assert.strictEqual(await NI.arpMac('192.168.1.86',{run:fake('192.168.1.86 (192.168.1.86) -- no entry'),list:lst,win:false}),null);
  let called=false;assert.strictEqual(await NI.arpMac('10.0.0.5',{run:()=>{called=true},list:lst}),null);assert(!called,'hors du réseau du PC : la MAC serait celle du routeur, on ne la lit pas');
  console.log('OK réseau du PC : MAC lue dans la table ARP, adresse hors réseau ignorée, carte qui dessert la caméra');

  /* 4. veille */
  const mk=(o={})=>{const st={t:1000,up:true,probes:0,back:[],blips:[]};
    const c={id:'a',name:'Dôme',host:'192.168.1.5',port:80,mac:M1,...(o.cam||{})};
    const w=createWatch({list:()=>[c],alive:async x=>o.alive?o.alive(x,st):st.up,probe:o.probe?async x=>{st.probes++;return o.probe(x,st)}:null,ident:o.ident||null,find:o.find||null,
      onMoved:(id,m)=>{c.host=m.to},calm:o.calm||0,now:()=>st.t,onBack:(id,ms,rec)=>st.back.push({id,ms,rec}),onBlip:(id,i)=>st.blips.push(i.n)});
    st.w=w;st.c=c;st.s=()=>w.status()[0];st.tk=async(d=5000)=>{st.t+=d;await w.tick()};return st};
  {const k=mk({calm:15000,probe:async()=>({ping:true,tcp:false,mac:M1}),ident:async()=>({mac:M1,uuid:'u'})});   /* reprise douce + caméra figée */
    await k.w.tick();await k.tk();assert.strictEqual(k.probes,0,'aucune mesure détaillée tant que tout va bien');
    k.up=false;await k.tk();await k.tk();await k.tk();assert.strictEqual(k.s().state,'down');assert.strictEqual(k.probes,3,'mesures détaillées pendant la coupure');
    k.up=true;await k.tk();assert.strictEqual(k.s().state,'down','premier signe de retour : pas encore confirmé');assert(k.s().back>0);assert.strictEqual(k.back.length,0);
    k.up=false;await k.tk();assert.strictEqual(k.s().back,0,'un nouvel échec annule la reprise');
    k.up=true;await k.tk();await k.tk();await k.tk();assert.strictEqual(k.back.length,0,'10 s de calme : pas assez');await k.tk();
    assert.strictEqual(k.back.length,1,'15 s de calme : retour confirmé, une seule fois');assert.strictEqual(k.back[0].ms,25000,'coupure comptée jusqu\'au premier signe de retour');
    assert.strictEqual(k.back[0].rec.v.code,'figee');assert.strictEqual(k.s().state,'up');assert(k.s().rec&&k.s().rec.v.short);
    assert(k.back[0].rec.s.length===4&&k.back[0].rec.s[0].length===4,'mesures gardées dans l\'enregistrement')}
  {const k=mk({ident:async()=>({mac:k.mac}),probe:async()=>({ping:true,tcp:true,mac:k.mac})});k.mac=M1;   /* un autre appareil prend l'adresse */
    await k.w.tick();assert.strictEqual(k.s().state,'up');
    k.mac=M2;for(let i=0;i<14;i++)await k.tk();
    assert.strictEqual(k.s().state,'down','un autre appareil répond à l\'adresse : la caméra reste coupée');assert.strictEqual(k.s().conflict,M2);
    k.mac=M1;await k.tk();
    assert.strictEqual(k.s().state,'up');assert.strictEqual(k.back.length,1);assert.strictEqual(k.back[0].rec.v.code,'conflit')}
  {const k=mk({cam:{uuid:'u-1'},alive:async(c,s)=>c.host==='192.168.1.9'||!s.mov,probe:async()=>({ping:false,tcp:false,mac:null}),ident:async()=>({mac:M1,uuid:'u-1'}),find:async()=>k.mov?{host:'192.168.1.9'}:null});   /* adresse changée */
    await k.w.tick();k.mov=true;await k.tk();await k.tk();assert.strictEqual(k.s().state,'down');
    await k.tk();assert.strictEqual(k.c.host,'192.168.1.5','pas de recherche avant 12 s de coupure');
    await k.tk();assert.strictEqual(k.c.host,'192.168.1.9','retrouvée à une autre adresse : adresse mise à jour');
    await k.tk();assert.strictEqual(k.s().state,'up');assert.strictEqual(k.back.length,1);
    assert.strictEqual(k.back[0].rec.v.code,'adresse-changee');assert.strictEqual(k.back[0].rec.moved.to,'192.168.1.9')}
  {const k=mk();await k.w.tick();k.up=false;await k.tk();k.up=true;await k.tk();   /* raté isolé */
    assert.deepStrictEqual(k.blips,[1]);assert.strictEqual(k.s().blips,1);assert.strictEqual(k.back.length,0);assert.strictEqual(k.s().state,'up')}
  console.log('OK veille : reprise douce, mesures pendant la coupure, autre appareil, adresse changée, raté isolé');

  /* 5. MediaMTX : flux secondaire à la demande ; découverte : identifiant ONVIF */
  const sources=[{name:'dome-a1',url:'rtsp://u:p@192.168.1.5:554/main',sub:'rtsp://u:p@192.168.1.5:554/sub'},{name:'dome-b2',url:'rtsp://192.168.1.6/x'}];
  const cs=native.cleanSources(sources);assert.strictEqual(cs[0].sub,'rtsp://u:p@192.168.1.5:554/sub');assert.strictEqual('sub' in cs[1],false);
  assert.strictEqual('sub' in native.cleanSources([{name:'dome-c3',url:'rtsp://192.168.1.7/x',sub:'http://autre'}])[0],false,'seule une adresse rtsp:// est acceptée');
  const cfg=native.buildConfig({sources,web:true,srt:false});
  assert(/\n  dome-a1:\n    source: 'rtsp:\/\/u:p@192\.168\.1\.5:554\/main'\n    sourceOnDemand: no/.test(cfg),'flux principal permanent');
  assert(/\n  dome-a1-sub:\n    source: 'rtsp:\/\/u:p@192\.168\.1\.5:554\/sub'\n    sourceOnDemand: yes/.test(cfg),'flux secondaire à la demande');
  assert(!/dome-b2-sub/.test(cfg),'pas de flux secondaire sans adresse secondaire');assert(!/-sub/.test(native.buildConfig({sources,level:1})),'mode secours : pas de flux secondaire');
  const xml='<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://schemas.xmlsoap.org/ws/2004/08/addressing" xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery"><s:Body><d:ProbeMatches><d:ProbeMatch><a:EndpointReference><a:Address>urn:uuid:11111111-2222-3333-4444-555555555555</a:Address></a:EndpointReference><d:Scopes>onvif://www.onvif.org/name/Dome</d:Scopes><d:XAddrs>http://192.168.1.9:80/onvif/device_service</d:XAddrs></d:ProbeMatch></d:ProbeMatches></s:Body></s:Envelope>';
  const pm=parseProbeMatch(xml,'192.168.1.9');assert.strictEqual(pm.ip,'192.168.1.9');assert.strictEqual(pm.uuid,'11111111-2222-3333-4444-555555555555');
  assert.strictEqual('uuid' in parseProbeMatch(xml.replace(/urn:uuid:[0-9a-f-]+/,'rien'),'192.168.1.9'),false);
  console.log('OK MediaMTX : flux secondaire à la demande (pas en secours) ; découverte : identifiant ONVIF lu');

  /* 6. Branchement réel dans camera.js : une vraie connexion TCP locale qui s'arrête puis revient */
  {const d2=fs.mkdtempSync(path.join(os.tmpdir(),'cw-'));
    let srv=net.createServer(s=>s.destroy());await new Promise(r=>srv.listen(0,'127.0.0.1',r));const port=srv.address().port;
    fs.writeFileSync(path.join(d2,'cameras.json'),JSON.stringify([{id:'cam1',name:'Dôme',host:'127.0.0.1',port,user:'',pass:''}]));
    const routes={},app={use(){},get(p,...h){routes['GET '+p]=h[h.length-1]},post(p,...h){routes['POST '+p]=h[h.length-1]},put(){},delete(){}},logs=[];
    const cams=require('../camera').mount(app,{json:()=>(q,r,n)=>n&&n()},{dataDir:d2,watchMs:50,calm:0,log:k=>logs.push(k),wsd:async()=>[]});
    assert(routes['GET /api/cameras/status']&&routes['GET /api/cameras/coupures'],'routes présentes : '+Object.keys(routes).slice(0,8));
    const get=p=>new Promise(res=>routes['GET '+p]({},{json:res}));
    assert(await waitFor(async()=>(await get('/api/cameras/status'))[0].state==='up'),'caméra vue connectée');
    await new Promise(r=>srv.close(r));
    assert(await waitFor(async()=>(await get('/api/cameras/status'))[0].state==='down'),'coupure détectée');
    srv=net.createServer(s=>s.destroy());await new Promise(r=>srv.listen(port,'127.0.0.1',r));
    assert(await waitFor(async()=>(await get('/api/cameras/coupures')).items.length===1),'retour enregistré dans la boîte noire');
    const d=await get('/api/cameras/coupures');assert(d.items[0].v&&d.items[0].v.code&&d.items[0].name==='Dôme'&&d.items[0].ms>0);assert(/Dôme/.test(d.text));
    assert(logs.includes('cam-down')&&logs.includes('cam-coupure'),'journal du direct : '+logs);
    assert(fs.existsSync(path.join(d2,'camera-coupures.jsonl')),'fichier de la boîte noire écrit');
    cams.close();srv.close()}
  console.log('OK branchement : une vraie coupure puis un retour passent par la veille, la boîte noire et le journal');
  console.log('TESTS DE LA BOÎTE NOIRE DES CAMÉRAS PASSENT');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
