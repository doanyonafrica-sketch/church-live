/* Pannes trouvées à l'audit du 01/01/2027, rejouées sur le vrai serveur : « Compris » jamais reçu, port déjà pris sans message, ffmpeg lancé pour personne.
   Et quelques règles simples sur les pages (ce qui ne marche pas dans l'application Windows). */
const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path'),http=require('http'),vm=require('vm'),cp=require('child_process'),WebSocket=require('ws');
const {createServer}=require('../server');
const wait=ms=>new Promise(r=>setTimeout(r,ms)),until=async(f,why)=>{for(let i=0;i<150;i++){if(await f())return;await wait(20)}throw new Error('délai dépassé : '+why)};
const O={cameras:false,native:false,upnp:false,journal:false};
const errors=[];process.on('uncaughtException',e=>{errors.push(e);console.error(e)});
const page=f=>fs.readFileSync(path.join(__dirname,'../public',f),'utf8');
const slice=(t,a,b)=>{const i=t.indexOf(a),j=t.indexOf(b,i);assert(i>=0&&j>i,'repère introuvable : '+a);return t.slice(i,j)};
(async()=>{
  /* 1) message du PC → téléphone → « Compris » → le PC le sait */
  const s=createServer(O);await new Promise(r=>s.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+s.address().port;
  const msgOf=async()=>{const i=await(await fetch(base+'/info')).json();return i.rooms[0]&&i.rooms[0].msg};
  const w=new WebSocket(base.replace('http','ws')+'/ws'),got=[];w.on('message',d=>got.push(JSON.parse(d)));await new Promise(r=>w.on('open',r));
  w.send(JSON.stringify({type:'ack',id:'0a1b2c3d'}));   /* avant d'avoir rejoint une caméra : ignoré sans erreur */
  w.send(JSON.stringify({type:'join',role:'publisher',room:'main',id:'t1'}));await until(()=>got.some(m=>m.type==='addrs'),'téléphone accepté');
  assert.strictEqual((await(await fetch(base+'/api/msg',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"text":"Rapprochez-vous"}'})).json()).sent,1);
  await until(()=>got.some(m=>m.kind==='msg'),'message reçu par le téléphone');const id=got.find(m=>m.kind==='msg').id;
  w.send(JSON.stringify({type:'ack',id:'ffffffff'}));await wait(60);assert.strictEqual((await msgOf()).ack,null,'un autre identifiant ne vaut pas « Compris »');
  w.send(JSON.stringify({type:'ack',id}));await until(async()=>(await msgOf()).ack>0,'« Compris » affiché sur le PC');
  w.terminate();s.shutdown();

  /* 2) port déjà utilisé : l'application est prévenue (elle affiche alors le message), au lieu d'une exception qui laissait le PC sans fenêtre */
  const b=http.createServer();await new Promise(r=>b.listen(0,'127.0.0.1',r));
  const s2=createServer(O),e2=await new Promise(r=>{s2.on('error',r);s2.listen(b.address().port,'127.0.0.1')});
  assert.strictEqual(e2.code,'EADDRINUSE');b.close();

  /* 3) aperçu quitté pendant que la caméra répond lentement : ffmpeg ne démarre pas pour personne */
  const real=cp.spawn;let n=0;cp.spawn=()=>{n++;return real(process.execPath,['-e','setInterval(()=>process.stdout.write("x"),50)'],{stdio:['pipe','pipe','pipe']})};
  delete require.cache[require.resolve('../camera')];const camera=require('../camera');cp.spawn=real;
  const slow=http.createServer((q,r)=>{let t='';q.on('data',d=>t+=d);q.on('end',()=>setTimeout(()=>r.end(/GetProfiles/.test(t)?'<Profiles token="p"><Name>n</Name><Resolution><Width>640</Width><Height>480</Height></Resolution></Profiles>':/GetStreamUri/.test(t)?'<MediaUri><Uri>rtsp://127.0.0.1/s</Uri></MediaUri>':'<a/>'),60))});
  await new Promise(r=>slow.listen(0,'127.0.0.1',r));
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tpr-reg-')),express=require('express'),app=express();
  fs.writeFileSync(path.join(dir,'cameras.json'),JSON.stringify([{id:'ab',name:'Dôme',host:'127.0.0.1',port:slow.address().port,user:'',pass:'',hw:'aa:aa:aa:aa:aa:aa',dhcp:true}]));
  const m=camera.mount(app,express,{dataDir:dir,watchMs:0}),a=app.listen(0,'127.0.0.1');await new Promise(r=>a.on('listening',r));
  const view=()=>{const q=http.get({host:'127.0.0.1',port:a.address().port,path:'/api/cameras/ab/stream.mjpg',agent:false});q.on('error',()=>{});return q};
  const q1=view();await wait(80);q1.destroy();await wait(900);assert.strictEqual(n,0,'personne ne regarde : aucun ffmpeg');
  const q2=view();await until(()=>n===1,'un lecteur présent : l\'image démarre');q2.destroy();
  /* caméra remplacée par une autre à une nouvelle adresse : l'identité réseau de l'ancienne est oubliée (sinon fausse alerte « un autre appareil répond ») */
  const c=()=>JSON.parse(fs.readFileSync(path.join(dir,'cameras.json'),'utf8'))[0];
  await fetch('http://127.0.0.1:'+a.address().port+'/api/cameras/ab',{method:'PUT',headers:{'Content-Type':'application/json'},body:'{"host":"127.0.0.2","port":9}'});
  assert.strictEqual(c().host,'127.0.0.2');assert(!c().hw&&!('dhcp' in c()),'ancienne MAC et DHCP oubliés');
  m.close();a.close();slow.close();

  /* 4) pages : prompt() n'existe pas dans Electron (« Renommer » une position ne faisait rien) */
  for(const f of['control.html','ptz.js','studio.js','studio-plus.js','rangement.js','studio-resize.js'])assert(!/(^|[^.\w])prompt\(['"]/m.test(page(f)),f+' : prompt() ne marche pas dans l\'application Windows');
  const ctl=page('control.html');assert(ctl.indexOf('id="askdlg"')>ctl.indexOf('</section>',ctl.indexOf('<section id="cam"')),'la question est hors des onglets (elle sert aussi dans le Studio)');

  /* la classe « x » (croix des alertes) est placée dans le coin de la page : la corbeille des positions la portait et s'y retrouvait, toutes superposées */
  assert(!/className:'x'/.test(page('ptz.js')),'la corbeille d\'une position reste sous sa position');

  /* 5) Internet : avec le tunnel, c'est l'adresse du tunnel qui est donnée (texte et QR code), jamais celle de la box */
  const addr=vm.runInNewContext(slice(ctl,'function hubAddr(','let HS=null')+';hubAddr');
  assert.strictEqual(addr({own:8080,tunnel:{enabled:true,state:'up',host:'abc.lhr.life'}},'41.2.3.4'),'abc.lhr.life');
  assert.strictEqual(addr({own:8080,tunnel:{enabled:false,state:'off'}},'41.2.3.4'),'41.2.3.4:8080');
  assert(/recherche/.test(addr({own:8080},'')));assert.strictEqual(addr({own:0,url:'wss://live.eglise.org/'},'41.2.3.4'),'live.eglise.org');
  const show=slice(ctl,'function hubShow(','async function hubLoad');
  assert.strictEqual(show.split("$('hadr').textContent=").length,2,'une seule écriture de l\'adresse');assert(show.indexOf("$('hadr')")<show.indexOf('qrCard()'),'l\'adresse est écrite avant le QR code qui la reprend');

  /* 6) fenêtre PTZ flottante : ni bip ni notification (la fenêtre principale les donne déjà) */
  for(const dock of[false,true]){let beeps=0;const notify=vm.runInNewContext('let NOTIF=true,flashAt=0;const beep=()=>count();'+slice(ctl,'const DOCKWIN=','const W={}')+';notify',{count:()=>beeps++,document:{documentElement:{classList:{contains:c=>dock&&c==='dock'}}},window:{},fetch:async()=>{},Date});
    notify('t','b','x',false);assert.strictEqual(beeps,dock?0:1,dock?'fenêtre flottante : silence':'fenêtre principale : alerte')}

  /* 7) « Arrêter le streaming » : deux appuis, un double clic ne suffit pas */
  {const st=page('studio.js'),sent=[],clk={t:1e12},btn={};
    const ctx=vm.createContext({stStream:btn,stOnair:{},label:(e,i,t)=>{e.t=t},setErr(){},req:async t=>{sent.push(t)},setTimeout(){},Date:{now:()=>clk.t}});
    vm.runInContext('let streaming=true;'+slice(st,'let stopArm=0','/* ── Actions')+slice(st,'stStream.onclick=','/* ── Aperçu en direct')+';paintStream();this.live=v=>{streaming=v;paintStream()}',ctx);
    const click=async ms=>{clk.t+=ms;await btn.onclick()};
    assert.strictEqual(btn.t,'Arrêter le streaming');
    await click(5000);assert.deepStrictEqual(sent,[],'un appui n\'arrête rien');assert.strictEqual(btn.t,'Confirmer l\'arrêt');
    await click(150);assert.deepStrictEqual(sent,[],'double clic : rien non plus');
    await click(1000);assert.deepStrictEqual(sent,['StopStream'],'second appui : arrêt');
    sent.length=0;await click(5000);await click(4500);assert.deepStrictEqual(sent,[],'trop tard : il faut recommencer');
    ctx.live(false);await click(5000);assert.deepStrictEqual(sent,['StartStream'],'démarrer reste immédiat')}

  await wait(50);assert.deepStrictEqual(errors,[],'aucune erreur inattendue');
  console.log('OK pannes de l\'audit (« Compris », port déjà pris, ffmpeg sans lecteur, renommer, adresse du tunnel, alertes en double, arrêt du streaming)');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
