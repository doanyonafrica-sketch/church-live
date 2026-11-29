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
  console.log('precheck : OK');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
