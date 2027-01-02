/* « Tester l'alimentation » : le jugement, le déroulement (repos / lent / fort), l'arrêt par l'opérateur, et une vraie épreuve sur une fausse caméra au bloc trop faible puis remplacé. */
const assert=require('assert'),http=require('http'),fs=require('fs'),os=require('os'),path=require('path'),vm=require('vm'),express=require('express');
const {createTest,judge}=require('../alimtest'),A=require('../alim'),camera=require('../camera');
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),until=async(f,why,ms=15000)=>{const t=Date.now();while(Date.now()-t<ms){const v=await f();if(v)return v;await sleep(25)}throw new Error('délai dépassé : '+why)};
const mk=(a,b,c)=>[].concat(...[['repos',a],['lent',b],['fort',c]].map(([p,s])=>[...s].map(x=>({p,cut:x==='x'}))));
const T={phase:120,settle:30,poll:10,fails:2,back:1500,stable:40,step:15,turn:40};
(async()=>{
  const j=(a,b,c,before)=>judge(mk(a,b,c),before).code;
  assert.strictEqual(j('...','...','xxx'),'mouvement');assert.strictEqual(j('...','x..','xx.'),'mouvement');
  assert(/suffit en attendant/.test(judge(mk('...','...','xxx')).text)&&/Même lentement/.test(judge(mk('...','x..','xxx')).text),'dit si bouger lentement suffit');
  assert(/au repos : 0 coupure sur 3.*en mouvement rapide : 3 coupures sur 3/.test(judge(mk('...','...','xxx')).text),'les chiffres sont donnés');
  assert.strictEqual(j('...','...','x..'),'douteux','une seule coupure ne prouve rien');assert.strictEqual(j('x..','...','xxx'),'douteux');
  assert.strictEqual(j('xxx','xxx','xxx'),'repos');assert.strictEqual(j('xx.','...','x..'),'repos');assert.strictEqual(j('...','...','...'),'tient');
  assert.strictEqual(j('...','...','...',{code:'mouvement'}),'repare','ancien bloc : coupait ; nouveau : tient = prouvé');assert.strictEqual(j('.','.','x'),'incomplet');
  /* le test passe avant la déduction */
  const a=A.assess([],{test:{code:'mouvement',t:5}});assert(a.level==='probable'&&a.base==='mesure'&&a.last===5);assert.strictEqual(A.assess([]).base,'deduit');assert.strictEqual(A.assess([],{psu:{v:12,a:1,w:20}}).base,'calcul');
  /* déroulement : repos sans aucun ordre, lent plafonné, fort à fond avec allers-retours */
  {const m=[];let t;t=createTest({alive:()=>true,ready:()=>true,halt(){},move:x=>{m.push([t.status().phase,x])}},T);const o=await t.done;
    assert.strictEqual(o.r.length,9);assert(o.r.every(x=>!x.cut));assert(!m.some(x=>x[0]==='au repos'));
    const L=m.filter(x=>/lent/.test(x[0])).map(x=>x[1]),F=m.filter(x=>/rapide/.test(x[0])).map(x=>x[1]);
    assert(L.length&&L.every(v=>Math.abs(v.x)<=.35&&v.y===0&&v.z===0));assert(F.some(v=>v.x===1&&v.z===1)&&F.some(v=>v.x===-1&&v.z===-1),'allers-retours')}
  {const t=createTest({alive:()=>true,ready:()=>true,halt(){},move(){}},T);await sleep(60);t.cancel('commande de l\'opérateur');const o=await t.done;assert(/opérateur/.test(o.stop)&&o.r.length<2&&!t.status().running,'arrêt immédiat')}
  {const o=await createTest({alive:()=>true,ready:()=>true,halt(){},move(){throw new Error('non')}},T).done;assert(/refuse/.test(o.stop),'caméra qui refuse de bouger : pas de faux « tout va bien »')}
  {let n=0;const o=await createTest({alive:()=>true,ready:()=>true,halt(){},move(){},sig:()=>n++?'B':'A'},T).done;assert(/réseau du PC/.test(o.stop))}
  {const o=await createTest({alive:()=>false,ready:()=>false,halt(){},move(){}},{...T,back:100}).done;assert(/pas revenue/.test(o.stop))}
  console.log('OK test d\'alimentation : jugement, déroulement, arrêt');

  /* vraie épreuve par l'API : la caméra s'éteint 150 ms quand on la bouge à fond */
  let port=0,cam,weak=true,off=false,abs=0;
  const make=()=>http.createServer((q,r)=>{let b='';q.on('data',d=>b+=d);q.on('end',()=>{const op=(/<s:Body>\s*<(?:\w+:)?(\w+)/.exec(b)||[])[1],base='http://127.0.0.1:'+port+'/';
    if(op==='AbsoluteMove')abs++;
    if(weak&&op==='ContinuousMove'&&/PanTilt x="-?1"/.test(b)&&!off){off=true;cam.close();cam.closeAllConnections();setTimeout(()=>{cam=make();cam.listen(port,'127.0.0.1',()=>{off=false})},150);return}
    r.end(op==='GetCapabilities'?'<Media><XAddr>'+base+'m</XAddr></Media><PTZ><XAddr>'+base+'p</XAddr></PTZ>':op==='GetProfiles'?'<Profiles token="p"><Name>n</Name><PTZConfiguration/><Resolution><Width>640</Width><Height>480</Height></Resolution></Profiles>':op==='GetStatus'?'<Position><PanTilt x="0.1" y="0"/><Zoom x="0"/></Position>':'<'+op+'Response/>')})});
  cam=make();await new Promise(r=>cam.listen(0,'127.0.0.1',r));port=cam.address().port;
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tpr-at-')),app=express(),J=[];let air=true;
  const M=camera.mount(app,express,{dataDir:dir,watchMs:0,alimTest:T,onAir:()=>air,log:(k,o)=>J.push([k,o])}),srv=app.listen(0,'127.0.0.1');await new Promise(r=>srv.on('listening',r));
  const api=async(me,u,b)=>{const r=await fetch('http://127.0.0.1:'+srv.address().port+'/api/cameras'+u,{method:me,headers:b?{'Content-Type':'application/json'}:{},body:b&&JSON.stringify(b)});return{s:r.status,j:await r.json()}};
  const id=(await api('POST','',{name:'Dôme',host:'127.0.0.1',port})).j.camera.id,pw=async()=>(await api('GET','/status')).j[0].power,go=b=>api('POST','/'+id+'/alimentation/test',b);
  let r=await go({on:true});assert(r.s===409&&r.j.air,'à l\'antenne : refusé sans confirmation');r=await go({on:true,force:true});assert(r.s===200&&r.j.power.test.running);air=false;
  let p=await until(async()=>{const x=await pw();return !x.test.running&&x.test.last&&x},'fin du test');
  assert.strictEqual(p.test.last.code,'mouvement',JSON.stringify(p.test.last));assert(p.level==='probable'&&p.base==='mesure');await until(()=>abs>0,'retour au cadrage de départ');
  assert(J.some(x=>x[0]==='cam-test'&&/Mesuré/.test(x[1].text)),'noté au journal');
  /* bloc remplacé : même test, plus de coupure = prouvé */
  weak=false;await sleep(20);await api('POST','/'+id+'/alimentation',{changed:true});assert.strictEqual((await pw()).base,'deduit','l\'ancien résultat ne compte plus');
  await sleep(5);await go({on:true});p=await until(async()=>{const x=await pw();return !x.test.running&&x},'fin du second test');assert.strictEqual(p.test.last.code,'repare',p.test.last.text);assert.strictEqual(p.level,'ok');
  /* la manette reprend la main tout de suite */
  await go({on:true});await api('POST','/'+id+'/ptz',{action:'stop'});p=await until(async()=>{const x=await pw();return !x.test.running&&x},'arrêt par STOP',2000);assert.strictEqual(p.test.last.code,'incomplet');
  M.close();srv.close();

  /* étiquettes des notifications */
  const html=fs.readFileSync(path.join(__dirname,'../public/control.html'),'utf8'),base=vm.runInNewContext(/const baseOf=[^\n]*/.exec(html)[0]+';baseOf');
  for(const [t,v] of[['batmain','Mesuré'],['disk1','Mesuré'],['cpu','Mesuré'],['obscam2','Mesuré'],['srv','Mesuré'],['camaddrab','Mesuré'],['badmain','Mesuré · cause probable'],['camrecab','Mesuré · cause probable'],['mutemain','Mesuré · cause probable'],['test',''],['rappel',''],['bilan','']])assert.strictEqual(base(t),v,t);
  console.log('OK test d\'alimentation : épreuve réelle, preuve après changement du bloc, STOP prioritaire, étiquettes');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
