/* Ouverture automatique du port (server/upnp.js) contre une FAUSSE box : réponse SSDP (UDP) + description et commandes SOAP (HTTP).
   Aucune dépendance, aucun accès au vrai réseau : tout reste sur 127.0.0.1.
   Vérifie : recherche, redirection, vérification, adresse publique, adresse partagée (CGNAT), renouvellement, box redémarrée,
   box qui n'accepte que les redirections permanentes (erreur 725), conflit (718), pas de box, réponse venant d'ailleurs que du réseau local,
   changement de port, retrait à l'arrêt. */
const assert=require('assert');
const upnp=require('../upnp');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(f,ms=4000,why='')=>{const t=Date.now();while(Date.now()-t<ms){if(await f())return;await wait(20)}throw new Error('délai dépassé : '+why)};

const {fakeBox}=require('./fakebox');
const mk=(box,x={})=>upnp.create({ssdp:box.ssdp,ifaces:['127.0.0.1'],allowLoopback:true,waitMs:1500,renewMs:150,retryMs:150,...x});

(async()=>{
  /* 0. outils d'adresses : « publique » exclut le partage par l'opérateur (CGNAT) */
  assert.strictEqual(upnp.isPublic('203.0.113.7'),true);
  for(const a of['10.0.0.2','192.168.1.1','172.20.0.1','100.64.3.4','100.127.255.1','127.0.0.1','0.0.0.0','169.254.1.1','224.0.0.1','abc'])assert.strictEqual(upnp.isPublic(a),false,a);
  assert.strictEqual(upnp.isPublic('100.128.0.1'),true,'100.128/9 est public');
  assert.strictEqual(upnp.services('<service><serviceType>urn:x:service:WANPPPConnection:1</serviceType><controlURL>/p</controlURL></service><service><serviceType>urn:x:service:WANIPConnection:2</serviceType><controlURL>/i</controlURL></service>')[0].control,'/i','WANIPConnection préféré');

  /* 1. cas normal */
  let box=await fakeBox(),u=mk(box,{log:(e,d)=>{(box.log=box.log||[]).push([e,d.state])}});
  assert.strictEqual(u.status().state,'off');
  let s=await u.open(8080);
  assert.strictEqual(s.state,'open',JSON.stringify(s));assert.strictEqual(s.externalIp,'203.0.113.7');assert.strictEqual(s.cgnat,false);assert.strictEqual(s.box,'Box Test','nom de la box nettoyé');
  const m=box.map.get('8080/TCP');assert(m,'redirection créée');assert.strictEqual(m.client,'127.0.0.1');assert.strictEqual(m.internal,'8080');assert.strictEqual(m.lease,3600,'échéance 1 h');assert(/TPR Live/.test(m.desc));
  assert(box.calls.includes('GetSpecificPortMappingEntry'),'redirection relue');
  assert.deepStrictEqual(box.log.map(x=>x[1]),['searching','open'],'état noté dans le journal');
  /* 2. renouvellement ; box redémarrée (redirections perdues) : remise en place toute seule */
  await until(()=>box.adds>=3,3000,'renouvellements');
  box.map.clear();const n=box.adds;await until(()=>box.adds>n&&box.map.has('8080/TCP'),3000,'redirection refaite après redémarrage de la box');
  /* 3. changement de port : l'ancien est retiré, le nouveau créé */
  s=await u.open(9090);assert.strictEqual(s.state,'open');assert(!box.map.has('8080/TCP')&&box.map.has('9090/TCP'),[...box.map.keys()].join());
  /* 4. arrêt : redirection retirée, plus aucun renouvellement */
  await u.close();assert.strictEqual(u.status().state,'off');assert.strictEqual(box.map.size,0,'redirection retirée');
  const a=box.adds;await wait(450);assert.strictEqual(box.adds,a,'plus de renouvellement après l\'arrêt');
  box.close();

  /* 5. box qui n'accepte que les redirections permanentes (725) : repli automatique ; box sans « relecture » : acceptée */
  box=await fakeBox({permanentOnly:true,noVerify:true});u=mk(box);s=await u.open(8080);
  assert.strictEqual(s.state,'open',JSON.stringify(s));assert.strictEqual(box.map.get('8080/TCP').lease,0,'repli en redirection permanente');
  await u.close();assert.strictEqual(box.map.size,0,'même une redirection permanente est retirée à l\'arrêt');box.close();

  /* 6. port déjà redirigé vers un autre appareil (718) */
  box=await fakeBox({conflict:true});u=mk(box);s=await u.open(8080);
  assert.strictEqual(s.state,'error');assert(/déjà redirigé/.test(s.error)&&/8080/.test(s.error),s.error);assert.strictEqual(s.code,'718');await u.close();box.close();

  /* 7. adresse publique de la box partagée (CGNAT) ou box derrière une autre box : redirection faite mais signalée inutile */
  for(const ip of['100.64.12.3','192.168.0.1']){
    box=await fakeBox({ext:ip});u=mk(box);s=await u.open(8080);
    assert.strictEqual(s.state,'cgnat',ip);assert.strictEqual(s.cgnat,true);assert.strictEqual(s.externalIp,ip);assert(/partage|devant/.test(s.error),s.error);await u.close();box.close()}

  /* 8. aucune box (personne ne répond) : message clair, puis nouvel essai tout seul quand la box apparaît */
  box=await fakeBox({silent:true});u=mk(box,{waitMs:400});s=await u.open(8080);
  assert.strictEqual(s.state,'error');assert.strictEqual(s.code,'none');assert(/UPnP/.test(s.error),s.error);
  box.o.silent=false;await until(()=>u.status().state==='open',4000,'la box est trouvée au nouvel essai');await u.close();box.close();

  /* 9. sécurité : une réponse qui annonce une adresse hors réseau local est ignorée sans la contacter ; idem pour des ordres vers une autre adresse */
  box=await fakeBox({location:'http://203.0.113.9:80/desc.xml'});u=mk(box);s=await u.open(8080);
  assert.strictEqual(s.state,'error');assert(/réseau local/.test(s.error),s.error);assert.strictEqual(box.calls.length,0);await u.close();box.close();
  box=await fakeBox({otherHost:true});u=mk(box);s=await u.open(8080);
  assert.strictEqual(s.state,'error');assert.strictEqual(box.calls.length,0,'aucun ordre envoyé ailleurs');await u.close();box.close();
  /* sans « allowLoopback », même 127.0.0.1 est refusé (seul le vrai réseau privé est admis) */
  box=await fakeBox();u=upnp.create({ssdp:box.ssdp,ifaces:['127.0.0.1'],waitMs:800});s=await u.open(8080);assert.strictEqual(s.state,'error');assert.strictEqual(box.calls.length,0);await u.close();box.close();
  assert.rejects(()=>mk(box).open(80000),/port invalide/);
  console.log('upnp : OK');
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
