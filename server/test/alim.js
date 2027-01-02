/* Alimentation des caméras PTZ : ce que les coupures laissent deviner, le calcul du bloc, et le mode « mouvements limités » appliqué par le serveur.
   Une fausse caméra s'éteint quand on la bouge (bloc trop faible), puis revient. */
const assert=require('assert'),http=require('http'),fs=require('fs'),os=require('os'),path=require('path'),express=require('express');
const A=require('../alim'),{verdict}=require('../blackbox'),camera=require('../camera'),precheck=require('../precheck');
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),until=async(f,why,ms=9000)=>{const t=Date.now();while(Date.now()-t<ms){const v=await f();if(v)return v;await sleep(40)}throw new Error('délai dépassé : '+why)};
(async()=>{
  /* 1. coupure juste après un mouvement ? */
  assert(A.afterMove({moveAgo:0})&&A.afterMove({moveAgo:15})&&!A.afterMove({moveAgo:16})&&!A.afterMove({moveAgo:null,ptz:'move',ptzAgo:1})&&!A.afterMove(null));
  assert(A.afterMove({ptz:'goto',ptzAgo:4})&&!A.afterMove({ptz:'presets',ptzAgo:1})&&!A.afterMove({ptz:'stop',ptzAgo:1})&&!A.afterMove({ptz:'move',ptzAgo:200}),'anciens enregistrements : seulement les vrais mouvements');
  const V=(ms,ctx,o={})=>verdict({ms,samples:[],ctx,...o}).code;
  assert.strictEqual(V(60000,{moveAgo:3}),'alimentation');assert.strictEqual(V(60000,{moveAgo:300}),'redemarrage');assert.strictEqual(V(60000),'redemarrage');
  assert.strictEqual(V(5000,{moveAgo:3}),'lien-court','trop bref pour un redémarrage');assert.strictEqual(V(60000,{moveAgo:3},{pc:true}),'pc','réseau du PC coupé : la caméra n\'y est pour rien');
  /* 2. conclusion sur plusieurs coupures */
  const now=1e12,rec=(min,ctx,ms=60000,code='redemarrage')=>({t:now-min*60e3,ms,ctx,v:{code}}),q=(r,o={})=>A.assess(r,{now,...o});
  assert.strictEqual(q([]).level,'ok');
  assert.strictEqual(q([rec(5,{moveAgo:2})]).level,'possible','une seule fois : on surveille');
  let r=q([rec(5,{moveAgo:2}),rec(50,{ptz:'goto',ptzAgo:3}),rec(90,{moveAgo:900})]);assert.strictEqual(r.level,'probable');assert(/2 coupures sur 3/.test(r.text)&&/plus d'ampères/.test(r.text));assert.strictEqual(r.last,now-5*60e3);
  assert.strictEqual(q([rec(5,{moveAgo:2}),rec(6,{moveAgo:2}),...[10,20,30,40].map(m=>rec(m,{moveAgo:900},8000))]).level,'possible','surtout des coupures sans mouvement : pas de conclusion');
  assert.strictEqual(q([rec(5,{moveAgo:2},6e4,'pc'),rec(9,{moveAgo:2},6e4,'conflit')]).level,'ok','causes connues écartées');
  assert.strictEqual(q([rec(8*1440,{moveAgo:2}),rec(9*1440,{moveAgo:2})]).level,'ok','plus de 7 jours : oublié');
  assert.strictEqual(q([rec(50,{moveAgo:2}),rec(60,{moveAgo:2})],{since:now-60e3}).level,'ok','bloc changé : on repart de zéro');
  assert.strictEqual(q([10,20,30].map(m=>rec(m,{moveAgo:null}))).level,'possible','redémarrages répétés sans mouvement');
  /* 3. le calcul : 12 V × 1,5 A = 18 W */
  r=q([],{psu:{v:12,a:'1,5',w:24}});assert.strictEqual(r.level,'insuffisant');assert(/18 W \(12 V × 1,5 A\)/.test(r.text)&&/24 W/.test(r.text)&&/au moins 2,5 A/.test(r.text),r.text);
  assert.strictEqual(q([],{psu:{v:12,a:1.5,w:16}}).level,'possible','trop juste');assert.strictEqual(q([],{psu:{v:12,a:3,w:24}}).level,'ok');
  assert.strictEqual(q([],{psu:{v:12,a:1.5}}).level,'ok','sans la consommation de la caméra, on ne conclut rien');
  assert.deepStrictEqual(A.cleanPsu({v:-1,a:'x',w:9999}),{v:0,a:0,w:0});
  /* 4. mouvements limités */
  let m=A.softMove({x:1,y:0,z:1});assert(Math.abs(m.x-.35)<1e-9&&m.z===0,'rotation plafonnée, zoom coupé pendant la rotation');
  m=A.softMove({x:1,y:-1,z:0});assert(Math.abs(Math.hypot(m.x,m.y)-.35)<1e-9&&m.x===-m.y,'diagonale : même direction');
  m=A.softMove({x:.1,y:0,z:0});assert.strictEqual(m.x,.1,'mouvement lent : inchangé');assert.strictEqual(A.softMove({x:0,y:0,z:-1}).z,-.35);assert.deepStrictEqual(A.softMove({}),{x:0,y:0,z:0,k:1});
  const pc=precheck.build({power:[{name:'Dôme',level:'probable',text:'T.',limit:false},{name:'Nef',level:'possible',text:'x'}]}).items.find(i=>i.id==='alim');assert(pc&&/Dôme/.test(pc.title)&&!/Nef/.test(pc.title)&&/Limiter les mouvements/.test(pc.detail));
  console.log('OK alimentation : coupures après un mouvement, calcul du bloc, mouvements limités');

  /* 5. vraie veille, fausse caméra au bloc trop faible */
  let port=0,log=[],noSpeed=false;const make=()=>http.createServer((q,r)=>{let b='';q.on('data',d=>b+=d);q.on('end',()=>{const op=(/<s:Body>\s*<(?:\w+:)?(\w+)/.exec(b)||[])[1],base='http://127.0.0.1:'+port+'/';log.push({op,b});
    if(noSpeed&&/Speed/.test(b)){r.statusCode=500;return r.end('<s:Fault><s:Reason><s:Text>no</s:Text></s:Reason></s:Fault>')}
    r.end(op==='GetCapabilities'?'<Media><XAddr>'+base+'m</XAddr></Media><PTZ><XAddr>'+base+'p</XAddr></PTZ>':op==='GetProfiles'?'<Profiles token="p"><Name>n</Name><PTZConfiguration/><Resolution><Width>640</Width><Height>480</Height></Resolution></Profiles>':'<'+op+'Response/>')})});
  let cam=make();await new Promise(r=>cam.listen(0,'127.0.0.1',r));port=cam.address().port;
  const off=()=>new Promise(r=>{cam.close(r);cam.closeAllConnections()}),on=()=>new Promise(r=>{cam=make();cam.listen(port,'127.0.0.1',r)});
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tpr-alim-')),app=express(),J=[];
  const M=camera.mount(app,express,{dataDir:dir,watchMs:100,calm:0,log:(k,o)=>J.push([k,o])}),srv=app.listen(0,'127.0.0.1');await new Promise(r=>srv.on('listening',r));
  const api=async(me,u,b)=>{const r=await fetch('http://127.0.0.1:'+srv.address().port+'/api/cameras'+u,{method:me,headers:b?{'Content-Type':'application/json'}:{},body:b&&JSON.stringify(b)});return{s:r.status,j:await r.json()}};
  const id=(await api('POST','',{name:'Dôme',host:'127.0.0.1',port,psu:{v:12,a:1.5,w:''}})).j.camera.id,ptz=b=>api('POST','/'+id+'/ptz',b),st=async()=>(await api('GET','/status')).j[0];
  await until(async()=>(await st()).state==='up','caméra vue');
  await ptz({action:'move',x:1,y:0,z:0});await off();
  let s=await until(async()=>{const x=await st();return x.state==='down'&&x},'coupure vue');
  assert(s.sus&&s.power.sus&&s.power.last===s.downAt&&/alimentation suspecte/.test(s.why),'dès la coupure, la cause est dite : '+s.why);
  await ptz({action:'move',x:1,y:0,z:0});   /* ordre donné à une caméra déjà éteinte : sans effet sur l'analyse */
  await on();await until(async()=>(await st()).state==='up','retour');

  let p=(await api('POST','/'+id+'/alimentation',{limit:true})).j.power;assert.strictEqual(p.limit,true);assert(J.some(x=>x[0]==='cam-limite'&&x[1].on));
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir,'cameras.json'),'utf8'))[0].limit,true,'choix gardé');assert.strictEqual((await api('GET','')).j[0].limit,true);
  log=[];await ptz({action:'move',x:1,y:0,z:1});await ptz({action:'pulse',x:.7,y:0,z:0,ms:300});await ptz({action:'goto',token:'1',speed:1});await ptz({action:'home'});
  const L=o=>log.filter(x=>x.op===o).map(x=>x.b);
  assert(L('ContinuousMove').every(b=>/PanTilt x="0\.35/.test(b)&&!/Zoom x="(1|0\.[1-9])/.test(b)),'vitesse plafonnée et zoom séparé : '+L('ContinuousMove')[0].slice(-260));
  assert(/<tt:PanTilt x="0\.25" y="0\.25"\/>/.test(L('GotoPreset')[0]),'position : vitesse réduite');assert(/x="0\.25"/.test(L('GotoHomePosition')[0]),'départ : vitesse réduite');
  noSpeed=true;await ptz({action:'goto',token:'1',speed:1});noSpeed=false;assert.strictEqual((await st()).power.noSpeed,true,'caméra qui refuse la vitesse : signalé');
  await ptz({action:'tour-set',steps:['1','2'],dwell:5});assert.strictEqual((await ptz({action:'tour-get'})).j.tour.dwell,30,'ronde : 30 s au moins');
  await api('POST','/'+id+'/alimentation',{limit:false});assert.strictEqual((await ptz({action:'tour-get'})).j.tour.dwell,5,'réglage d\'origine retrouvé');
  log=[];await ptz({action:'move',x:1,y:0,z:1});assert(/PanTilt x="1"/.test(L('ContinuousMove')[0])&&/Zoom x="1"/.test(L('ContinuousMove')[0]),'sans limite : comme avant');await ptz({action:'stop'});
  assert.strictEqual((await api('POST','/'+id+'/alimentation',{})).s,400);assert.strictEqual((await api('POST','/zz/alimentation',{limit:true})).s,404);
  /* bloc changé dans les réglages : les anciennes coupures ne comptent plus */
  await api('PUT','/'+id,{psu:{v:12,a:3,w:24}});s=await st();assert.strictEqual(s.power.level,'ok');assert.strictEqual(s.power.nMove,0);assert(/Bloc suffisant/.test(s.power.text));assert.strictEqual((await api('GET','')).j[0].psu.a,3);
  await api('PUT','/'+id,{name:'Nef'});assert.strictEqual((await api('GET','')).j[0].psu.a,3,'un autre réglage ne l\'efface pas');
  M.close();srv.close();await off();
  console.log('OK alimentation : caméra qui s\'éteint quand on la bouge, alerte, limite appliquée et gardée');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
