/* Recherche des caméras du réseau (switch PoE) : adresses, ONVIF WS-Discovery (fausse carte réseau), balayage TCP (vrais petits serveurs sur 127.0.0.x), route du PC */
const assert=require('assert'),http=require('http'),net=require('net'),fs=require('fs'),os=require('os'),path=require('path');
const D=require('../discover'),{createServer}=require('../server');
const wait=ms=>new Promise(r=>setTimeout(r,ms));

/* ── cartes réseau : seules les cartes privées réelles comptent ── */
assert.strictEqual(D.maskBits('255.255.255.0'),24);assert.strictEqual(D.maskBits('255.255.252.0'),22);assert.strictEqual(D.maskBits('255.255.0.0'),16);assert.strictEqual(D.maskBits('255.0.255.0'),null,'masque incohérent refusé');
const NI={
  'Ethernet':[{family:'IPv4',address:'192.168.0.20',netmask:'255.255.255.0',internal:false},{family:'IPv6',address:'fe80::1',netmask:'ffff:ffff:ffff:ffff::',internal:false}],
  'Wi-Fi':[{family:4,address:'10.0.5.7',netmask:'255.255.252.0',internal:false}],
  'Ethernet 2':[{family:'IPv4',address:'169.254.10.20',netmask:'255.255.0.0',internal:false}],
  'vEthernet (WSL)':[{family:'IPv4',address:'172.20.0.1',netmask:'255.255.240.0',internal:false}],
  'VMware Network Adapter VMnet1':[{family:'IPv4',address:'192.168.100.1',netmask:'255.255.255.0',internal:false}],
  'lo':[{family:'IPv4',address:'127.0.0.1',netmask:'255.0.0.0',internal:true}],
  'Internet':[{family:'IPv4',address:'82.12.34.56',netmask:'255.255.255.0',internal:false}],
  'Trop large':[{family:'IPv4',address:'10.1.2.3',netmask:'255.0.0.0',internal:false}]};
const L=D.lanInterfaces(NI);
assert.deepStrictEqual(L.map(i=>i.name),['Ethernet','Wi-Fi','Ethernet 2','Trop large'],'cartes virtuelles, internes et publiques ignorées');
assert.strictEqual(L[0].scan,true);assert.strictEqual(L[2].scan,false,'169.254 (switch sans serveur d\'adresses) : appel multicast seulement');assert.strictEqual(L[3].scan,false,'sous-réseau /8 : pas de balayage');
/* adresses à essayer */
{const h=D.hostsOf({address:'192.168.0.20',netmask:'255.255.255.0'});assert.strictEqual(h.length,253);assert.strictEqual(h[0],'192.168.0.1');assert.strictEqual(h[h.length-1],'192.168.0.254');assert(!h.includes('192.168.0.20'),'pas ce PC');
  const w=D.hostsOf({address:'10.0.5.7',netmask:'255.255.252.0'});assert.strictEqual(w.length,253,'/22 : seul le /24 du PC');assert(w[0]==='10.0.5.1'&&w[w.length-1]==='10.0.5.254');
  const m=D.hostsOf({address:'10.0.4.9',netmask:'255.255.254.0'});assert.strictEqual(m.length,509,'/23 : 510 adresses moins ce PC');assert(m.includes('10.0.5.254')&&m.includes('10.0.4.1'));
  assert.deepStrictEqual(D.hostsOf({address:'192.168.7.1',netmask:'255.255.255.252'}),['192.168.7.2']);}
/* adresse fixe à donner au PC */
assert.deepStrictEqual(JSON.parse(JSON.stringify(D.suggestIp('192.168.1.64'))),{ip:'192.168.1.10',mask:'255.255.255.0'});
assert.strictEqual(D.suggestIp('192.168.1.10').ip,'192.168.1.11');assert.strictEqual(D.suggestIp('pas une adresse'),null);
assert(D.sameNet('192.168.0.77',L[0])&&!D.sameNet('192.168.1.64',L[0]));

/* ── réponse d'une caméra à l'appel ONVIF ── */
const PM=(xaddrs,scopes)=>'<?xml version="1.0"?><SOAP-ENV:Envelope xmlns:SOAP-ENV="http://www.w3.org/2003/05/soap-envelope" xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery" xmlns:wsa="http://schemas.xmlsoap.org/ws/2004/08/addressing"><SOAP-ENV:Body><d:ProbeMatches><d:ProbeMatch><wsa:EndpointReference><wsa:Address>urn:uuid:1234</wsa:Address></wsa:EndpointReference><d:Types>dn:NetworkVideoTransmitter</d:Types><d:Scopes>'+scopes+'</d:Scopes><d:XAddrs>'+xaddrs+'</d:XAddrs><d:MetadataVersion>10</d:MetadataVersion></d:ProbeMatch></d:ProbeMatches></SOAP-ENV:Body></SOAP-ENV:Envelope>';
const SC='onvif://www.onvif.org/type/video_encoder onvif://www.onvif.org/name/D%C3%B4me%20Nef onvif://www.onvif.org/hardware/DS-2DE2A404IW onvif://www.onvif.org/location/country/china';
{let p=D.parseProbeMatch(PM('http://[fe80::1]/onvif/device_service http://192.168.1.64/onvif/device_service',SC));
  assert.deepStrictEqual({...p},{ip:'192.168.1.64',port:80,name:'Dôme Nef',hardware:'DS-2DE2A404IW'},'adresse IPv4, nom et modèle');
  assert.strictEqual(D.parseProbeMatch(PM('http://192.168.1.70:2020/onvif/device_service',SC)).port,2020,'port ONVIF de la caméra');
  p=D.parseProbeMatch(PM('https://192.168.1.80/onvif/device_service http://192.168.1.80:8080/onvif/device_service',''));assert.strictEqual(p.port,8080,'http préféré à https');
  p=D.parseProbeMatch(PM('https://192.168.1.80/onvif/device_service',''));assert.strictEqual(p.ip,'192.168.1.80');assert.strictEqual(p.port,443);
  p=D.parseProbeMatch(PM('http://[fe80::2]/x',''),'192.168.1.90');assert.strictEqual(p.ip,'192.168.1.90','sans adresse IPv4 : celle de l\'expéditeur');assert.strictEqual(p.port,80);
  assert.strictEqual(D.parseProbeMatch(PM('http://[fe80::2]/x','')),null,'aucune adresse exploitable');
  assert.strictEqual(D.parseProbeMatch('<html>pas du ONVIF</html>','192.168.1.5'),null);assert.strictEqual(D.parseProbeMatch(''),null);assert.strictEqual(D.parseProbeMatch(null),null);
  p=D.parseProbeMatch(PM('http://192.168.1.5/x','onvif://www.onvif.org/name/%3Cscript%3Ealert(1)%3C%2Fscript%3E onvif://www.onvif.org/hardware/'+'A'.repeat(200)));
  assert(!/[<>&"']/.test(p.name)&&p.hardware.length===60,'nom nettoyé et limité : il s\'affichera dans la fenêtre');
  p=D.parseProbeMatch(PM('http://192.168.1.5:99999/x',''));assert.strictEqual(p.port,80,'port absurde remplacé');
  assert(/NetworkVideoTransmitter/.test(D.probeXml('abc'))&&/discovery\/Probe/.test(D.probeXml('abc'))&&/uuid:abc/.test(D.probeXml('abc')),'appel ONVIF bien formé');}

/* ── ONVIF WS-Discovery avec une fausse carte réseau ── */
const fakeDgram=(answers)=>{const log={socks:[],sent:[]};
  return{log,createSocket(type){assert.strictEqual(type,'udp4');const s={on(ev,f){(s.h[ev]=s.h[ev]||[]).push(f)},h:{},closed:false,
    bind(port,addr,cb){s.addr=addr;setImmediate(cb)},setMulticastTTL(n){s.ttl=n},setMulticastInterface(a){s.mif=a},
    send(buf,off,len,port,addr){log.sent.push({from:s.addr,mif:s.mif,port,addr,xml:buf.toString()});
      for(const [ip,xa,sc] of answers(s.addr))setTimeout(()=>{if(!s.closed)for(const f of s.h.message||[])f(Buffer.from(PM(xa,sc)),{address:ip,port:3702})},15)},
    close(){s.closed=true}};log.socks.push(s);return s}}};
(async()=>{
  {const fd=fakeDgram(a=>a==='192.168.0.20'?[['192.168.0.50','http://192.168.0.50/onvif/device_service',SC]]:[['192.168.0.50','http://192.168.0.50/onvif/device_service',SC],['192.168.1.64','http://192.168.1.64/onvif/device_service','']]);
   const r=await D.wsDiscover({ifaces:[{address:'192.168.0.20'},{address:'169.254.10.20'}],timeout:900,dgram:fd});
   assert.deepStrictEqual(r.map(x=>x.ip).sort(),['192.168.0.50','192.168.1.64'],'deux caméras, la même vue par deux cartes n\'est comptée qu\'une fois');
   assert(fd.log.sent.every(s=>s.port===3702&&s.addr==='239.255.255.250'&&/NetworkVideoTransmitter/.test(s.xml)),'appel multicast ONVIF');
   assert(fd.log.sent.some(s=>s.from==='169.254.10.20'&&s.mif==='169.254.10.20'),'envoyé depuis chaque carte, y compris sans serveur d\'adresses');assert.strictEqual(fd.log.sent.length,4,'deux appels par carte (UDP peut perdre un paquet)');
   assert(fd.log.socks.every(s=>s.closed&&s.ttl===2),'sockets fermés');
   assert.deepStrictEqual(await D.wsDiscover({ifaces:[],dgram:fd}),[],'aucune carte : rien');
   assert.deepStrictEqual(await D.wsDiscover({ifaces:[{address:'1.1.1.1'}],timeout:100,dgram:{createSocket(){throw new Error('pas de réseau')}}}),[],'carte inutilisable : on continue sans elle');}

  /* ── balayage TCP : vrais serveurs sur 127.0.0.x ── */
  const OK='<?xml version="1.0"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body><tds:GetSystemDateAndTimeResponse xmlns:tds="http://www.onvif.org/ver10/device/wsdl"/></s:Body></s:Envelope>';
  const FAULT='<?xml version="1.0"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:ter="http://www.onvif.org/ver10/error"><s:Body><s:Fault><s:Code><s:Value>s:Sender</s:Value><s:Subcode><s:Value>ter:NotAuthorized</s:Value></s:Subcode></s:Code></s:Fault></s:Body></s:Envelope>';
  const web=(onPost)=>http.createServer((q,r)=>{let b='';q.on('data',d=>b+=d);q.on('end',()=>onPost(q,b,r))});
  const servers=[];const up=(s,host,port)=>new Promise(r=>{s.listen(port||0,host,()=>{servers.push(s);r(s.address().port)})});
  const PA=await up(web((q,b,r)=>q.method==='POST'&&q.url==='/onvif/device_service'&&/GetSystemDateAndTime/.test(b)?(r.setHeader('Content-Type','application/soap+xml'),r.end(OK)):(r.statusCode=404,r.end('introuvable'))),'127.0.0.2');     /* caméra ONVIF */
  await up(web((q,b,r)=>{r.statusCode=400;r.end(FAULT)}),'127.0.0.3',PA);                                                                                              /* caméra ONVIF qui exige un mot de passe même pour l'heure */
  const PR=await up(net.createServer(s=>s.end()),'127.0.0.4');                                                                                                           /* flux RTSP seul */
  await up(web((q,b,r)=>r.end('<html>Routeur Internet : page de connexion</html>')),'127.0.0.5',PA);                                                                     /* box / imprimante : page web quelconque */
  await up(net.createServer(s=>s.end()),'127.0.0.7',PR);                                                                                                                   /* Tapo : RTSP + ONVIF sur un port à part */
  const PM2=await up(web((q,b,r)=>r.end(OK)),'127.0.0.7');
  const NET={name:'test',address:'127.0.0.1',netmask:'255.255.255.0',bits:24,scan:true};
  const t0=Date.now();
  const sc=await D.scanHosts(D.hostsOf(NET),{ports:[PR,PA],more:[PM2],ms:400,conc:64,rtsp:PR});
  const by=Object.fromEntries(sc.map(x=>[x.ip,x]));
  assert.deepStrictEqual(Object.keys(by).sort(),['127.0.0.2','127.0.0.3','127.0.0.4','127.0.0.5','127.0.0.7'],'seules les adresses qui répondent sont gardées');
  assert.strictEqual(by['127.0.0.2'].onvifPort,PA);assert.strictEqual(by['127.0.0.3'].onvifPort,PA,'une erreur d\'autorisation ONVIF prouve que c\'est une caméra ONVIF');
  assert.strictEqual(by['127.0.0.5'].onvifPort,0,'une page web quelconque n\'est pas une caméra');assert.strictEqual(by['127.0.0.4'].rtsp,true);assert.strictEqual(by['127.0.0.4'].onvifPort,0);
  assert.strictEqual(by['127.0.0.7'].onvifPort,PM2,'port ONVIF à part trouvé sur une adresse qui répond déjà');assert.strictEqual(by['127.0.0.7'].rtsp,true);
  /* adresses ignorées : aucune réponse → rien ; délai maximal respecté */
  assert.strictEqual((await D.scanHosts(D.hostsOf(NET),{ports:[PR,PA],more:[],ms:400,conc:64,rtsp:PR,deadline:Date.now()-1})).length,0,'passé le délai maximal on s\'arrête');

  /* ── la recherche complète : ONVIF + balayage fusionnés ── */
  const fd=fakeDgram(()=>[['127.0.0.2','http://127.0.0.2/onvif/device_service',SC],['192.168.1.64','http://192.168.1.64/onvif/device_service','onvif://www.onvif.org/name/Dome']]);
  const R=await D.discover({ifaces:[NET],known:['127.0.0.3'],dgram:fd,ports:{ports:[PR,PA],more:[PM2],ms:400,conc:64,rtsp:PR},timeout:300});
  const f=Object.fromEntries(R.found.map(x=>[x.ip,x]));
  assert.deepStrictEqual(R.found.map(x=>x.ip),['127.0.0.2','127.0.0.3','127.0.0.4','127.0.0.7','192.168.1.64'],'triées par adresse, ni la page web ni les adresses muettes');
  assert.strictEqual(f['127.0.0.2'].name,'Dôme Nef');assert.strictEqual(f['127.0.0.2'].hardware,'DS-2DE2A404IW');assert.strictEqual(f['127.0.0.2'].port,PA,'port réellement ouvert (la caméra annonçait 80)');assert.strictEqual(f['127.0.0.2'].rtsp,false);assert.strictEqual(f['127.0.0.2'].kind,'onvif');
  assert.strictEqual(f['127.0.0.3'].known,true);assert.strictEqual(f['127.0.0.2'].known,false,'adresse déjà enregistrée repérée');
  assert.strictEqual(f['127.0.0.4'].kind,'rtsp');assert.strictEqual(f['127.0.0.4'].rtsp,true);assert.strictEqual(f['127.0.0.7'].port,PM2);assert.strictEqual(f['127.0.0.7'].kind,'onvif');
  assert.strictEqual(f['192.168.1.64'].reachable,false,'caméra trouvée mais hors du réseau de ce PC');assert.deepStrictEqual({...f['192.168.1.64'].fix},{ip:'192.168.1.10',mask:'255.255.255.0'});assert.strictEqual(f['127.0.0.2'].reachable,true);
  assert.strictEqual(R.ifaces[0].address,'127.0.0.1');assert(R.ms>=0&&R.ms<8000,'recherche rapide : '+R.ms+' ms');
  const R2=await D.discover({ifaces:[],dgram:fd});assert.deepStrictEqual(R2.found,[],'aucune carte réseau : liste vide, pas d\'erreur');
  for(const s of servers)s.close();

  /* ── la route du PC ── */
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tpr-disc-')),calls=[];
  const fake=async o=>{calls.push(o);await wait(250);if(globalThis.__boom)throw new Error('Recherche impossible : carte réseau absente.');
    return{found:[{ip:'192.168.1.64',port:80,kind:'onvif',name:'Dôme',hardware:'DS-X',rtsp:true,known:false,reachable:true,fix:null},{ip:'192.168.1.65',port:80,kind:'rtsp',name:'',hardware:'',rtsp:true,known:false,reachable:true,fix:null}],ifaces:[{name:'Ethernet',address:'192.168.1.20',netmask:'255.255.255.0',bits:24,scan:true}],ms:250}};
  const srv=createServer({dataDir:dir,discoverCameras:fake,grace:300});await new Promise(r=>srv.listen(0,'127.0.0.1',r));const port=srv.address().port;
  const api=(method,url,body,headers={})=>new Promise(res=>{const d=body?JSON.stringify(body):null;
    const q=http.request({host:'127.0.0.1',port,path:url,method,headers:{...(d?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(d)}:{}),...headers}},r=>{let t='';r.on('data',c=>t+=c);r.on('end',()=>{let j;try{j=JSON.parse(t)}catch{}res({status:r.statusCode,json:j})})});q.on('error',()=>res({status:0}));q.end(d)});
  let r=await Promise.all([api('POST','/api/cameras/discover'),api('POST','/api/cameras/discover'),api('POST','/api/cameras/discover')]);
  assert(r.every(x=>x.status===200&&x.json.ok&&x.json.found.length===2&&x.json.ifaces.length===1),'recherche renvoyée à chacun');assert.strictEqual(calls.length,1,'trois clics pendant la recherche : une seule recherche');assert.deepStrictEqual(calls[0].known,[]);
  assert.strictEqual(r[0].json.found[0].known,false);
  assert.strictEqual((await api('POST','/api/cameras',{name:'Dôme',host:'192.168.1.64',port:80})).status,200);
  r=await api('POST','/api/cameras/discover');assert.strictEqual(calls.length,2,'nouvelle recherche après la fin de la précédente');assert.deepStrictEqual(calls[1].known,['192.168.1.64'],'adresses déjà enregistrées transmises');
  assert.strictEqual(r.json.found[0].known,true,'caméra déjà enregistrée repérée');assert.strictEqual(r.json.found[1].known,false);
  r=await api('POST','/api/cameras/discover',null,{Origin:'http://evil.example'});assert.strictEqual(r.status,403,'réservé à la fenêtre du PC');assert.strictEqual(calls.length,2);
  globalThis.__boom=true;r=await api('POST','/api/cameras/discover');assert.strictEqual(r.status,502);assert(/carte réseau absente/.test(r.json.error),'raison donnée');delete globalThis.__boom;
  r=await api('POST','/api/cameras/discover');assert.strictEqual(r.status,200,'après une erreur, une nouvelle recherche est possible');
  srv.shutdown&&srv.shutdown();srv.close();

  /* ── fenêtre : bouton, liste, boutons « Ajouter » ── */
  const ctl=fs.readFileSync(path.join(__dirname,'../public/control.html'),'utf8'),ptz=fs.readFileSync(path.join(__dirname,'../public/ptz.js'),'utf8');
  assert(ctl.includes('id="cm-scan"')&&ctl.includes('id="cm-found"')&&ctl.includes('id="cm-found-l"'),'onglet Caméras PTZ : bouton et liste');
  assert(ptz.includes("A+'/discover'")&&ptz.includes('openForm'),'ptz.js : lance la recherche et préremplit le formulaire');
  console.log('OK recherche des caméras du réseau (cartes, ONVIF, balayage, fusion, route, fenêtre)');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
