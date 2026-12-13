/* « Tout vérifier avant le culte » (server/precheck.js) : la liste produite pour chaque situation, et le test réseau du PC vers lui-même. */
const assert=require('assert'),http=require('http'),{build,probe}=require('../precheck');
const ids=(r,s)=>r.items.filter(x=>x.status===s).map(x=>x.id);
const GB=1024**3;
(async()=>{
  /* PC prêt, sans Internet */
  let r=build({cpu:20,disk:{free:50*GB},obsUrl:'http://localhost:3000/obs.html',hub:{configured:false},rooms:[{publisher:true,viewer:true,wifi:{band:'5',trouble:false}}]});
  assert.deepStrictEqual(ids(r,'bad').concat(ids(r,'warn')),[]);assert.strictEqual(r.ready,true);assert(ids(r,'ok').includes('obs')&&ids(r,'ok').includes('wifi')&&ids(r,'ok').includes('disk'));assert(ids(r,'info').includes('internet'));
  /* avant le culte : rien de relié, disque presque plein, Wi-Fi 2,4 GHz, processeur chargé */
  r=build({cpu:92,disk:{free:1.2*GB},obsUrl:'http://localhost:3000/obs.html',hub:{configured:false},rooms:[{publisher:true,viewer:false,wifi:{band:'2,4',trouble:true}}]});
  assert.deepStrictEqual(ids(r,'bad'),['disk']);assert.deepStrictEqual(ids(r,'warn').sort(),['cpu','obs','wifi']);assert.strictEqual(r.ready,false);
  assert(/Go libres/.test(r.items.find(x=>x.id==='disk').title)&&/1,2/.test(r.items.find(x=>x.id==='disk').title),'espace en français');
  r=build({cpu:10,hub:{configured:false},rooms:[]});assert(ids(r,'info').includes('cameras')&&ids(r,'warn').includes('obs'));assert.strictEqual(r.ready,'warn','que des avertissements : « à voir »');
  /* Téléphones : batterie, version de l'application, aptitude, encodeur, téléphone muet (les pannes du journal du 29/11) */
  {const ph=o=>({publisher:true,viewer:true,name:'Caméra 1',wifi:{band:'5',trouble:false},...o}),mk=(rooms,extra)=>build({cpu:10,disk:{free:50*GB},hub:{configured:false},rooms,...extra});
   const it=(r,id)=>r.items.find(x=>x.id===id),st=(r,id)=>(it(r,id)||{}).status,NEW=['power','version','fit','encoder','silent'];
   /* faits inconnus (ancien serveur, mesure trop vieille, aucun téléphone) : on n'invente aucun contrôle et le feu reste vert */
   r=mk([ph({})],{});assert(!r.items.some(x=>NEW.includes(x.id)),'rien d\'inventé quand les faits manquent');assert.strictEqual(r.ready,true);
   r=mk([ph({battery:null,charging:null,ver:'',fit:null,soft:false,silent:false})],{apk:'1.4.0'});assert(!r.items.some(x=>['power','fit','encoder','silent'].includes(x.id)),'valeurs « null » du serveur = inconnu');
   r=mk([],{apk:'1.4.0',});assert(!r.items.some(x=>NEW.includes(x.id)),'sans téléphone relié : ni batterie ni version');
   /* batterie */
   r=mk([ph({battery:80,charging:true})]);assert.strictEqual(st(r,'power'),'ok');assert.strictEqual(r.ready,true);
   r=mk([ph({battery:80,charging:false})]);assert.strictEqual(st(r,'power'),'warn');assert(/Caméra 1 \(80 %\)/.test(it(r,'power').title)&&/chargeur/.test(it(r,'power').detail)&&/20 à 45 %/.test(it(r,'power').detail));assert.strictEqual(r.ready,'warn');
   r=mk([ph({battery:12,charging:false}),ph({name:'Caméra 2',battery:90,charging:true})]);assert.strictEqual(st(r,'power'),'bad','un seul téléphone presque vide suffit');assert(/Caméra 1 \(12 %\)/.test(it(r,'power').title)&&!/Caméra 2/.test(it(r,'power').title));assert.strictEqual(r.ready,false);
   r=mk([ph({battery:5,charging:true})]);assert.strictEqual(st(r,'power'),'ok','presque vide mais branché : pas une alerte');
   r=mk([ph({battery:0,charging:false})]);assert.strictEqual(st(r,'power'),'bad','0 % est un chiffre, pas « inconnu »');
   r=mk([ph({battery:60,charging:true}),ph({name:'Caméra 2',battery:null,charging:null})]);assert.strictEqual(st(r,'power'),'ok');assert(/Téléphone branché|Téléphones branchés/.test(it(r,'power').title));
   /* version de l'application */
   r=mk([ph({ver:'1.4.0'})],{apk:'1.4.0'});assert.strictEqual(st(r,'version'),'ok');assert(/1\.4\.0/.test(it(r,'version').title));
   r=mk([ph({ver:'1.3.9'})],{apk:'1.4.0'});assert.strictEqual(st(r,'version'),'warn');assert(/Caméra 1 \(1\.3\.9\)/.test(it(r,'version').title)&&/1\.4\.0/.test(it(r,'version').detail)&&/VP8/.test(it(r,'version').detail));
   r=mk([ph({ver:'1.4.0'}),ph({name:'Caméra 2',ver:'1.2.0'})],{apk:'1.4.0'});assert.strictEqual(st(r,'version'),'warn');assert(/Caméra 2 \(1\.2\.0\)/.test(it(r,'version').title)&&!/Caméra 1/.test(it(r,'version').title),'seul le téléphone en retard est nommé');
   r=mk([ph({ver:'1.9.0'})],{apk:'1.10.0'});assert.strictEqual(st(r,'version'),'warn','1.9.0 est plus ancienne que 1.10.0 (comparaison par nombres, pas par lettres)');
   r=mk([ph({ver:'1.10.0'})],{apk:'1.9.0'});assert.strictEqual(st(r,'version'),'warn');assert(/moins récent/.test(it(r,'version').title),'le PC est en retard sur le téléphone');
   r=mk([ph({ver:''})],{apk:'1.4.0'});assert.strictEqual(st(r,'version'),'warn');assert(/version inconnue/.test(it(r,'version').title),'une très ancienne application ne donne aucune version');
   r=mk([ph({ver:'dev'})],{apk:'1.4.0'});assert.strictEqual(it(r,'version'),undefined,'application de développement : jamais « en retard »');
   r=mk([ph({ver:'1.3.0'})],{});assert.strictEqual(it(r,'version'),undefined,'PC sans version de référence (développement) : pas de comparaison');
   r=mk([ph({ver:'1.3.0'})],{apk:''});assert.strictEqual(it(r,'version'),undefined);
   r=mk([ph({ver:'1.3.0'})],{apk:'pas-une-version'});assert.strictEqual(it(r,'version'),undefined,'référence illisible : on se tait');
   /* aptitude au direct (contrôle automatique du téléphone) */
   r=mk([ph({fit:{verdict:'apte',title:'Apte',advice:''}})]);assert.strictEqual(st(r,'fit'),'ok');assert.strictEqual(r.ready,true);
   r=mk([ph({fit:{verdict:'non',title:'Non apte',advice:'Passez en 5 GHz.'}})]);assert.strictEqual(st(r,'fit'),'warn');assert(/non apte/.test(it(r,'fit').title)&&/Caméra 1/.test(it(r,'fit').title)&&/Passez en 5 GHz\./.test(it(r,'fit').detail)&&/Ne les mettez pas à l'antenne/.test(it(r,'fit').detail));
   r=mk([ph({fit:{verdict:'non',title:'Non apte',advice:'a'}}),ph({name:'Caméra 2',fit:{verdict:'non',title:'Non apte',advice:'b'}})]);assert(/Téléphones jugés non aptes/.test(it(r,'fit').title)&&/Caméra 1, Caméra 2/.test(it(r,'fit').title),'pluriel');
   r=mk([ph({fit:{verdict:'conditions',title:'Apte sous conditions',advice:'Restez en 720p.'}})]);assert.strictEqual(st(r,'fit'),'info');assert(/Restez en 720p/.test(it(r,'fit').detail));assert.strictEqual(r.ready,true,'« sous conditions » ne bloque pas');
   r=mk([ph({fit:{verdict:'non',title:'x',advice:'y'}}),ph({name:'Caméra 2',fit:{verdict:'apte',title:'Apte',advice:''}})]);assert.strictEqual(st(r,'fit'),'warn','un téléphone non apte l\'emporte sur un apte');assert(!/Caméra 2/.test(it(r,'fit').title));
   r=mk([ph({fit:{verdict:'non',title:'Titre seul',advice:''}})]);assert(/Titre seul/.test(it(r,'fit').detail),'sans conseil : le titre sert d\'explication');
   /* encodage par le processeur du téléphone */
   r=mk([ph({soft:true})]);assert.strictEqual(st(r,'encoder'),'warn');assert(/Caméra 1/.test(it(r,'encoder').title)&&/H\.264/.test(it(r,'encoder').detail)&&/44 %/.test(it(r,'encoder').detail));
   r=mk([ph({soft:false})]);assert.strictEqual(it(r,'encoder'),undefined,'encodeur matériel ou inconnu : rien à dire');
   /* téléphone relié mais qui n'envoie plus rien */
   r=mk([ph({silent:true})]);assert.strictEqual(st(r,'silent'),'bad');assert(/Caméra 1 ne répond plus/.test(it(r,'silent').title)&&/arrière-plan/.test(it(r,'silent').detail));assert.strictEqual(r.ready,false);
   r=mk([ph({silent:true}),ph({name:'Caméra 2',silent:true})]);assert(/Caméra 1, Caméra 2 ne répondent plus/.test(it(r,'silent').title),'pluriel');
   r=mk([ph({silent:false})]);assert.strictEqual(it(r,'silent'),undefined);
   /* un téléphone absent n'est pas jugé (les faits d'un téléphone déconnecté sont périmés) */
   r=mk([{publisher:false,viewer:true,name:'Caméra 1',battery:3,charging:false,ver:'0.1.0',soft:true,silent:true,fit:{verdict:'non',title:'x',advice:'y'}}],{apk:'1.4.0'});assert(!r.items.some(x=>NEW.includes(x.id)),'téléphone déconnecté : aucun reproche');
   /* tout ensemble : l'ordre et le décompte restent cohérents */
   r=mk([ph({battery:15,charging:false,ver:'1.0.0',soft:true,silent:true,fit:{verdict:'non',title:'N',advice:'A'}})],{apk:'1.4.0'});
   assert.deepStrictEqual(ids(r,'bad').sort(),['power','silent']);assert.deepStrictEqual(ids(r,'warn').sort(),['encoder','fit','version']);assert.strictEqual(r.summary.bad,2);assert.strictEqual(r.ready,false);
   const order=r.items.map(x=>x.id);assert(order.indexOf('wifi')<order.indexOf('power')&&order.indexOf('power')<order.indexOf('cpu'),'téléphones avant le PC');
   for(const x of r.items)assert(x.id&&x.title&&/^(ok|warn|bad|info)$/.test(x.status),'élément bien formé : '+x.id)}
  /* Internet : cas par cas */
  const base={cpu:10,disk:{free:50*GB},hub:{configured:true,own:8080,state:'connected',phones:1},rooms:[{publisher:true,viewer:true,wifi:{band:'5'}}],firewall:'ok'};
  r=build({...base,upnp:{enabled:true,state:'open',externalIp:'203.0.113.7',port:8080},addr:'203.0.113.7:8080',probe:{kind:'direct',ok:true,detail:''}});
  assert(ids(r,'ok').includes('access')&&ids(r,'ok').includes('relay')&&ids(r,'ok').includes('firewall'));assert(/203\.0\.113\.7:8080/.test(r.items.find(x=>x.id==='access').detail));assert(ids(r,'info').includes('video'));assert.strictEqual(r.ready,true);
  r=build({...base,upnp:{enabled:true,state:'open',externalIp:'203.0.113.7',port:8080},probe:{kind:'direct',ok:false,detail:'pas de réponse'}});
  assert.strictEqual(r.items.find(x=>x.id==='access').status,'ok','échec du « retour » : pas une panne');assert(/4G/.test(r.items.find(x=>x.id==='access').detail),'preuve définitive indiquée');
  r=build({...base,upnp:{enabled:true,state:'cgnat'}});assert.deepStrictEqual(ids(r,'bad'),['access']);assert(/tunnel/.test(r.items.find(x=>x.id==='access').detail));assert.strictEqual(r.ready,false);
  r=build({...base,upnp:{enabled:true,state:'cgnat'},tunnel:{enabled:true,state:'up',host:'a.lhr.life'},addr:'a.lhr.life',probe:{kind:'tunnel',ok:true,detail:''}});
  assert.strictEqual(r.items.find(x=>x.id==='access').status,'ok');assert(/a\.lhr\.life/.test(r.items.find(x=>x.id==='access').detail)&&/change/.test(r.items.find(x=>x.id==='access').detail));
  r=build({...base,tunnel:{enabled:true,state:'error',error:'Le client OpenSSH est introuvable'},upnp:{enabled:false}});assert.deepStrictEqual(ids(r,'bad'),['access']);
  r=build({...base,upnp:{enabled:true,state:'error',error:'UPnP coupé dans la box'}});assert.deepStrictEqual(ids(r,'warn'),['access']);
  r=build({...base,upnp:{enabled:false},tunnel:{enabled:false}});assert(/8080/.test(r.items.find(x=>x.id==='access').detail),'redirection manuelle indiquée');
  r=build({...base,hub:{configured:true,own:8080,state:'error',error:'secret refusé',ownError:'Le port 8080 est déjà utilisé'},firewall:'declined',upnp:{enabled:true,state:'open',port:8080}});
  assert(ids(r,'bad').includes('relay')&&ids(r,'warn').includes('firewall'));
  /* test réseau du PC vers lui-même */
  const srv=http.createServer((q,s)=>{if(q.url==='/ok')s.end('TPR Live : relais Internet.');else if(q.url==='/autre')s.end('page quelconque');else if(q.url==='/lent'){/* pas de réponse */}else{s.statusCode=404;s.end('non')}});
  await new Promise(x=>srv.listen(0,'127.0.0.1',x));const P='http://127.0.0.1:'+srv.address().port;
  assert.strictEqual((await probe(P+'/ok')).ok,true);assert.strictEqual((await probe(P+'/autre')).ok,false);assert(/404/.test((await probe(P+'/x')).detail));
  const t0=Date.now(),lent=await probe(P+'/lent',{timeout:300});assert.strictEqual(lent.ok,false);assert(Date.now()-t0<2000,'ne bloque pas');
  assert.strictEqual((await probe('http://127.0.0.1:1/',{timeout:500})).ok,false);assert.strictEqual((await probe('pas une adresse')).ok,false);
  srv.closeAllConnections();srv.close();
  {const ip=conf=>build({rooms:[],conflicts:conf}).items.find(x=>x.id==='ip');
    assert.strictEqual(ip(undefined),undefined,'inconnu : rien d\'affiché');assert.strictEqual(ip(null),undefined);assert.strictEqual(ip([]).status,'ok');
    const w=ip([{ip:'192.168.1.60',mac:'aa:bb:cc:dd:ee:02',who:'Chaire'},{ip:'192.168.1.7',mac:'11:22:33:44:55:66',who:''}]);
    assert.strictEqual(w.status,'warn');assert(/192\.168\.1\.60[^.]*, utilisée par ce PC, l'est aussi par la caméra « Chaire »/.test(w.detail)&&/un appareil de MAC 11:22:33:44:55:66/.test(w.detail),w.detail)}
  console.log('precheck : OK');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
