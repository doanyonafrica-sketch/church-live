/* Mode natif (server/native.js) :
   A. le module avec un FAUX MediaMTX (démarrage, redémarrage après plantage, configuration de secours, port occupé, programme absent, arrêt) ;
   B. avec le VRAI MediaMTX (variable MEDIAMTX, installé par le workflow de tests) : la configuration générée est acceptée, le port SRT est ouvert,
      un faux téléphone (ffmpeg) publie en SRT avec le bon code, est refusé avec un mauvais code ou sans code, et OBS (RTSP local) lit l'image ;
   C. la route /api/native du serveur (réservée au PC), l'état conservé au redémarrage et l'arrêt du programme avec le serveur. */
const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path'),net=require('net'),http=require('http'),dgram=require('dgram'),{spawn,spawnSync}=require('child_process');
const native=require('../native');

{const C=native.cleanStats,g={cam:'aa11',fps:29.96,jb:48.04,dec:2.1,kbps:3900,w:1920,h:1080,drop:2,lost:0,frz:1,live:false};
  assert.deepStrictEqual(C(g),{cam:'aa11',fps:30,jb:48,dec:2.1,kbps:3900,w:1920,h:1080,drop:2,lost:0,frz:1,live:false},'nombres arrondis');
  assert.strictEqual(C({...g,fps:NaN}),null);assert.strictEqual(C({...g,cam:'A b'}),null);assert.strictEqual(C(null),null);assert.strictEqual(C({...g,fps:'30'}),null,'cadence en texte refusée');
  assert.strictEqual(C({...g,jb:-5}).jb,null,'valeur négative ignorée, le reste est gardé');assert.strictEqual(C({...g,live:'oui'}).live,null);
  console.log('OK mesures de l\'image dans OBS : nettoyage');}
/* raison d'un redémarrage de MediaMTX, écrite dans le journal (journal du 09/12 : 20 démarrages sans savoir lesquels avaient changé) : noms de caméras seulement, jamais d'adresse ni de code */
{const W=native.whyRestart,o=(x={})=>({pin:'123456',srt:true,web:true,sources:[],...x}),S=(n,u,sub)=>({name:n,url:u,...(sub?{sub}:{})});
 assert.strictEqual(W(null,o()),'premier démarrage');
 assert.strictEqual(W(o(),o({srt:false})),'srt coupé');
 assert.strictEqual(W(o(),o({web:false})),'webrtc coupé');
 assert.strictEqual(W(o(),o({pin:null})),'code');
 assert.strictEqual(W(o({sources:[S('dome-a','rtsp://u:SECRET@192.168.1.5/s')]}),o({sources:[]})),'- dome-a','caméra retirée (injoignable un instant)');
 assert.strictEqual(W(o({sources:[]}),o({sources:[S('dome-a','rtsp://u:SECRET@192.168.1.5/s')]})),'+ dome-a','caméra de retour');
 const c=W(o({sources:[S('dome-a','rtsp://u:SECRET@192.168.1.5/s')]}),o({sources:[S('dome-a','rtsp://u:SECRET@192.168.1.6/s')]}));
 assert.strictEqual(c,'adresse changée : dome-a');assert(!/SECRET|192\.168/.test(c),'ni mot de passe ni adresse dans le journal');
 console.log('OK raison des redémarrages de MediaMTX');}

/* voyant « à l'antenne » : on croit le signal récent d'OBS ; sans signal, « OBS reçoit l'image » */
{const T=native.tallyOnAir,now=100000;
 assert.strictEqual(T({live:true,ts:now-1000},1,true,now),true,'OBS dit : à l\'antenne');
 assert.strictEqual(T({live:false,ts:now-1000},1,true,now),false,'OBS connecté mais pas à l\'antenne : pas de voyant');
 assert.strictEqual(T({live:true,ts:now-9000},0,true,now),false,'signal trop vieux, plus personne ne lit : pas de voyant');
 assert.strictEqual(T({live:false,ts:now-9000},1,true,now),true,'signal trop vieux mais OBS lit encore : repli sur « OBS reçoit »');
 assert.strictEqual(T({live:null,ts:now-500},1,true,now),true,'OBS ne dit rien : repli sur « OBS reçoit »');
 assert.strictEqual(T(undefined,0,true,now),false,'personne ne lit : pas de voyant');
 assert.strictEqual(T({live:true,ts:now},1,false,now),false,'caméra sans image : jamais à l\'antenne');
 console.log('OK voyant « à l\'antenne » (signal d\'OBS, repli, caméra sans image)')}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(f,ms,why)=>{const t=Date.now();while(Date.now()-t<ms){const v=await f();if(v)return v;await wait(40)}throw new Error('délai dépassé : '+why)};
const tmp=p=>fs.mkdtempSync(path.join(os.tmpdir(),p));
const freePort=()=>new Promise(r=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>r(p))})});
const alive=pid=>{try{process.kill(pid,0);return true}catch{return false}};
const getJson=(port,p)=>new Promise((res,rej)=>{http.get({host:'127.0.0.1',port,path:p},r=>{let b='';r.on('data',d=>b+=d);r.on('end',()=>{try{res({status:r.statusCode,json:JSON.parse(b)})}catch(e){res({status:r.statusCode,json:null,raw:b})}})}).on('error',rej)});
const FAKE=path.join(__dirname,'fake-mediamtx.js');

(async()=>{
  /* ───── configuration générée ───── */
  const c1=native.buildConfig({pin:'482916'});
  assert(/^pass: ?/m.test(c1.replace(/^ +/gm,''))&&c1.includes("pass: '482916'"),'code d\'appairage = mot de passe de l\'utilisateur qui publie');
  assert(/- user: tpr[\s\S]*- action: publish/.test(c1),'seul « tpr » peut publier');
  assert(/rtmp: no\nhls: no\nwebrtc: no/.test(c1),'RTMP, HLS et WebRTC fermés (un seul chemin d\'entrée)');
  assert(c1.includes("ips: ['127.0.0.1', '::1']")&&/- action: read/.test(c1)&&!/- action: api/.test(c1),'lecture et API réservées à ce PC');
  assert(c1.includes('rtspAddress: 127.0.0.1:8554')&&c1.includes('srtAddress: :8890'),'RTSP local seulement, SRT ouvert au réseau');
  assert(/paths:\n  all_others:/.test(c1),'chemins libres (cam1, cam2…) : sans eux MediaMTX refuse toute publication');
  const c0=native.buildConfig({pin:null});
  assert(!c0.includes('user: tpr')&&/- user: any\n  pass:\n  ips: \[\]\n  permissions:\n  - action: publish/.test(c0),'sans code : publication libre (comme le reste de TPR Live)');
  const c2=native.buildConfig({pin:"12'34",level:1});
  assert(c2.includes("pass: '12''34'"),'apostrophe protégée dans le YAML');
  assert(!/apiAddress|rtpAddress|rtcpAddress|^api:/m.test(c2)&&!/action: api/.test(c2),'configuration de secours : réglages facultatifs retirés');
  const cd=native.buildConfig({pin:'1',web:true,srt:false,sources:[
    {name:'dome-aa11',url:"rtsp://u:p'w@192.168.1.5/s"},{name:'Dome:Evil',url:'rtsp://x/y'},{name:'dome-bb',url:'http://pas-rtsp/y'},{name:'dome-cc',url:'rtsp://x/y\n  - evil'}]});
  assert(cd.includes('webrtc: yes\nwebrtcAddress: 127.0.0.1:8889')&&cd.includes('webrtcLocalUDPAddress: :8189')&&cd.includes("webrtcAdditionalHosts: ['127.0.0.1']"),'WebRTC ouvert seulement pour ce PC (signalisation)');
  assert(cd.includes('srt: no')&&!cd.includes('srtAddress'),'port SRT des téléphones fermé quand seuls les dômes sont demandés');
  assert(cd.includes("  dome-aa11:\n    source: 'rtsp://u:p''w@192.168.1.5/s'\n    sourceOnDemand: no\n    rtspTransport: tcp\n  all_others:"),'dôme lu en permanence, en TCP, apostrophe protégée');
  assert(!/Evil|dome-bb|dome-cc|evil/.test(cd),'noms et adresses douteux écartés (aucune injection dans le YAML)');
  const cd1=native.buildConfig({pin:'1',web:true,level:1,sources:[{name:'dome-aa11',url:'rtsp://192.168.1.5/s'}]});
  assert(cd1.includes("    source: 'rtsp://192.168.1.5/s'")&&!/sourceOnDemand|rtspTransport|webrtc: yes/.test(cd1),'configuration de secours : le dôme reste lu, réglages facultatifs retirés');
  console.log('OK configuration MediaMTX générée');

  /* ───── A. faux MediaMTX ───── */
  const mk=async(extra={})=>{const ports={srt:await freePort(),rtsp:await freePort(),api:await freePort(),rtp:await freePort(),rtcp:await freePort(),web:await freePort(),ice:await freePort()};
    return native.create({binary:process.execPath,argsPrefix:[FAKE],ports,pollMs:80,quickMs:700,dataDir:tmp('tpr-nat-'),...extra})};
  delete process.env.FAKE_MODE;
  let n=await mk();
  assert.strictEqual(n.status().state,'off','arrêté par défaut');
  await n.start('482916');
  await until(()=>n.status().state==='running',8000,'état « prêt »');
  assert.strictEqual(n.status().degraded,false);
  await until(()=>n.status().paths.some(p=>p.name==='cam1'&&p.ready&&p.readers===1),4000,'caméra 1 vue par l\'API');
  const pid1=n.pid();assert(pid1&&alive(pid1),'processus lancé');
  await n.start('482916');assert.strictEqual(n.pid(),pid1,'même code : pas de redémarrage');
  console.log('OK démarrage, « prêt » détecté, caméra qui envoie vue par l\'API');

  /* plantage après un fonctionnement normal : redémarrage tout seul */
  await wait(900);process.kill(pid1,'SIGKILL');
  await until(()=>n.status().state==='starting'||n.pid()!==pid1,3000,'plantage détecté');
  await until(()=>n.status().state==='running'&&n.pid()&&n.pid()!==pid1,8000,'redémarrage automatique');
  assert.strictEqual(n.status().crashes,1,'un plantage compté');
  console.log('OK plantage : redémarrage automatique');

  /* nouveau code : le programme repart avec la nouvelle configuration */
  const pid2=n.pid();await n.start('111111');
  assert.notStrictEqual(n.pid(),pid2,'autre code : redémarrage');await until(()=>n.status().state==='running',8000,'prêt avec le nouveau code');
  assert(!alive(pid2),'ancien processus arrêté');
  const urls=[n.phoneUrl(2,'192.168.1.20','111111'),n.obsUrl(2),n.streamId(3,null)];
  assert.strictEqual(urls[0],'srt://192.168.1.20:'+n.ports().srt+'?streamid=publish:cam2:tpr:111111');
  assert.strictEqual(urls[1],'rtsp://127.0.0.1:'+n.ports().rtsp+'/cam2');assert.strictEqual(urls[2],'publish:cam3');
  console.log('OK changement de code, adresses du téléphone et d\'OBS');

  /* dômes : lus par MediaMTX, proposés en WebRTC ; le port SRT reste fermé */
  const DS=[{name:'dome-aa11bb22cc',url:'rtsp://admin:pw@192.168.1.50:554/s1'}];
  const pid4=n.pid();await n.start('111111',{srt:false,web:true,sources:DS});
  assert.notStrictEqual(n.pid(),pid4,'autre demande : redémarrage');
  await until(()=>n.status().state==='running'&&n.status().web===true,8000,'prêt avec WebRTC');
  await until(()=>n.status().paths.some(p=>p.name==='dome-aa11bb22cc'&&p.ready),4000,'dôme vu par l\'API');
  const pid5=n.pid();await n.start('111111',{srt:false,web:true,sources:DS});assert.strictEqual(n.pid(),pid5,'même demande : pas de redémarrage');
  await n.start('111111',{srt:false,web:true,sources:[]});await wait(300);assert.strictEqual(n.pid(),pid5,'dôme retiré : MediaMTX n\'est PAS redémarré (chemin supprimé à chaud)');
  await until(()=>!n.status().paths.some(p=>p.name==='dome-aa11bb22cc'),4000,'chemin du dôme supprimé');
  assert.deepStrictEqual(native.cleanSources([{name:'dome-x',url:'rtsp://10.0.0.9/b'},{name:'X y',url:'rtsp://10.0.0.9/b'},null,{name:'dome-y',url:'ftp://a'}]),[{name:'dome-x',url:'rtsp://10.0.0.9/b'}]);
  console.log('OK dômes : sources, WebRTC local, redémarrage seulement si les réglages généraux changent');

  /* ───── dômes à chaud (journal du 09/12 : 20 redémarrages de MediaMTX en 2 h 30, chacun coupait tous les dômes dans OBS) ───── */
  {
    const LOG=path.join(tmp('tpr-fl-'),'api.jsonl'),calls=()=>fs.existsSync(LOG)?fs.readFileSync(LOG,'utf8').split('\n').filter(Boolean).map(l=>JSON.parse(l)).filter(x=>x.api).map(x=>x.api):[];
    const ev=[],mkH=async()=>mk({log:(k,o)=>ev.push({k,o})}),yml=h=>fs.readFileSync(h.configFile(),'utf8');
    const A={name:'dome-aa11bb22cc',url:'rtsp://admin:SECRET@192.168.1.50:554/s1'},B={name:'dome-bb22cc33dd',url:'rtsp://admin:SECRET@192.168.1.51:554/s1',sub:'rtsp://admin:SECRET@192.168.1.51:554/s2'};
    const go=(h,src)=>h.start('111111',{srt:false,web:true,sources:src});
    process.env.FAKE_LOG=LOG;delete process.env.FAKE_MODE;
    let h=await mkH();await go(h,[A]);await until(()=>h.status().state==='running',8000,'prêt');
    const pid=h.pid();
    /* ajouter un dôme (avec son flux réduit) */
    await go(h,[A,B]);assert.strictEqual(h.pid(),pid,'dôme ajouté : pas de redémarrage');
    await until(()=>h.status().paths.some(p=>p.name==='dome-bb22cc33dd'),4000,'nouveau dôme vu par MediaMTX');
    let c=calls();assert.deepStrictEqual(c.map(x=>x.op+' '+x.name),['replace dome-bb22cc33dd','replace dome-bb22cc33dd-sub'],'seul le nouveau dôme est touché : '+JSON.stringify(c));
    assert.deepStrictEqual(c[0].body,{source:B.url,sourceOnDemand:false,rtspTransport:'tcp'},'flux principal lu en permanence, en TCP');
    assert.deepStrictEqual(c[1].body,{source:B.sub,sourceOnDemand:true,rtspTransport:'tcp'},'flux réduit à la demande');
    /* même liste : rien */
    await go(h,[A,B]);assert.strictEqual(calls().length,2,'même liste : aucun appel');
    /* adresse changée : seul ce chemin est remplacé */
    const A2={...A,url:'rtsp://admin:SECRET@192.168.1.77:554/s1'};await go(h,[A2,B]);
    c=calls();assert.deepStrictEqual(c.slice(2).map(x=>x.op+' '+x.name),['replace dome-aa11bb22cc'],'adresse changée : un seul chemin remplacé');assert.strictEqual(c[2].body.source,A2.url);assert.strictEqual(h.pid(),pid,'adresse changée : pas de redémarrage');
    /* dôme retiré : son chemin et son flux réduit sont supprimés, l'autre reste */
    await go(h,[A2]);c=calls();assert.deepStrictEqual(c.slice(3).map(x=>x.op+' '+x.name),['delete dome-bb22cc33dd','delete dome-bb22cc33dd-sub']);
    assert.strictEqual(h.pid(),pid,'dôme retiré : pas de redémarrage');
    await until(()=>!h.status().paths.some(p=>p.name==='dome-bb22cc33dd')&&h.status().paths.some(p=>p.name==='dome-aa11bb22cc'),4000,'l\'autre dôme est resté');
    /* le journal ne dit que les noms */
    const np=ev.filter(e=>e.k==='native-paths');assert(np.length>=3,'changements notés : '+JSON.stringify(ev));assert(!/SECRET|192\.168|rtsp:/.test(JSON.stringify(np)),'ni adresse ni mot de passe dans le journal');
    assert.strictEqual(ev.filter(e=>e.k==='native-restart').length,1,'un seul redémarrage noté : le premier démarrage');
    /* un redémarrage après plantage repart avec la liste À JOUR (pas celle du premier lancement) */
    await wait(900);process.kill(h.pid(),'SIGKILL');
    await until(()=>h.status().state==='running'&&h.pid()&&h.pid()!==pid,8000,'redémarrage après plantage');
    assert(yml(h).includes('192.168.1.77')&&!yml(h).includes('dome-bb22cc33dd'),'configuration relue avec la liste à jour');
    await h.stop();
    console.log('OK dômes à chaud : ajout, adresse changée et retrait sans redémarrage, journal sans adresse, relance avec la liste à jour');

    /* liste changée PENDANT le démarrage : rattrapée dès que MediaMTX est prêt */
    h=await mkH();await go(h,[A]);await go(h,[A,B]);
    await until(()=>h.status().state==='running'&&h.status().paths.some(p=>p.name==='dome-bb22cc33dd'),8000,'dôme ajouté pendant le démarrage');
    await h.stop();
    /* « remplacer » refuse un chemin inconnu (autres versions) : on l'ajoute */
    process.env.FAKE_MODE='replace-404';fs.rmSync(LOG,{force:true});h=await mkH();await go(h,[A]);await until(()=>h.status().state==='running',8000,'prêt');
    await go(h,[A,B]);assert.deepStrictEqual(calls().slice(0,2).map(x=>x.op+' '+x.name),['replace dome-bb22cc33dd','add dome-bb22cc33dd'],'remplacer refusé (404) → ajouter');
    await h.stop();
    /* l'API des chemins refuse tout : retour au redémarrage, avec la bonne liste */
    process.env.FAKE_MODE='api-fail';fs.rmSync(LOG,{force:true});ev.length=0;h=await mkH();await go(h,[A]);await until(()=>h.status().state==='running',8000,'prêt');
    const pidF=h.pid();await go(h,[A,B]);
    await until(()=>h.status().state==='running'&&h.pid()&&h.pid()!==pidF,8000,'API en panne : redémarrage de secours');
    assert(yml(h).includes('dome-bb22cc33dd'),'le dôme ajouté est dans la configuration relancée');
    assert(ev.some(e=>e.k==='native-restart'&&/API des chemins indisponible/.test(e.o.why)),'raison notée : '+JSON.stringify(ev.map(e=>e.o)));
    await h.stop();
    /* configuration de secours (pas d'API) : changer un dôme = redémarrer, comme avant */
    process.env.FAKE_MODE='reject-api';ev.length=0;h=await mkH();await go(h,[A]);await until(()=>h.status().state==='running'&&h.status().degraded,8000,'secours');
    const pidD=h.pid();await go(h,[A,B]);
    await until(()=>h.status().state==='running'&&h.pid()&&h.pid()!==pidD,10000,'secours : redémarrage');assert(yml(h).includes('dome-bb22cc33dd'));
    await h.stop();delete process.env.FAKE_MODE;delete process.env.FAKE_LOG;
    console.log('OK dômes à chaud : rattrapage au démarrage, « remplacer » refusé, API en panne et configuration de secours');
  }

  /* arrêt */
  const pid3=n.pid();await n.stop();
  assert.strictEqual(n.status().state,'off');assert(!alive(pid3),'processus arrêté');
  await wait(300);assert.strictEqual(n.status().state,'off','reste arrêté (pas de redémarrage après un arrêt voulu)');
  await new Promise(r=>{const s=net.connect(n.ports().rtsp,'127.0.0.1');s.once('error',()=>r());s.once('connect',()=>{s.destroy();assert.fail('port RTSP encore ouvert')})});
  console.log('OK arrêt complet');

  /* une version de MediaMTX qui refuse les réglages facultatifs : configuration de secours, le mode natif démarre quand même */
  process.env.FAKE_MODE='reject-api';n=await mk();await n.start('482916');
  await until(()=>n.status().state==='running',8000,'démarrage en configuration de secours');
  assert.strictEqual(n.status().degraded,true,'signalé comme « de secours »');assert.deepStrictEqual(n.status().paths,[],'sans API : pas de liste de caméras');
  await n.stop();
  console.log('OK configuration de secours');

  /* panne franche : erreur claire, pas de boucle infinie */
  process.env.FAKE_MODE='always-fail';n=await mk();await n.start('482916');
  await until(()=>n.status().state==='error',6000,'état « erreur »');
  assert(/boom/.test(n.status().error),'le message du programme est repris : '+n.status().error);
  await wait(1300);assert.strictEqual(n.status().state,'error','pas de relance en boucle');assert.strictEqual(n.status().crashes,0);
  process.env.FAKE_MODE='busy';n=await mk();await n.start('482916');
  await until(()=>n.status().state==='error',6000,'port occupé');
  assert(/port/i.test(n.status().error)&&/Gestionnaire des tâches/.test(n.status().error),'port occupé expliqué : '+n.status().error);
  assert.strictEqual(n.status().degraded,false,'port occupé : inutile d\'essayer la configuration de secours');
  console.log('OK pannes expliquées, sans boucle');
  delete process.env.FAKE_MODE;

  /* programme absent */
  n=native.create({binary:path.join(os.tmpdir(),'mediamtx-absent','mediamtx.exe'),dataDir:tmp('tpr-nat-')});assert.strictEqual(n.available(),false);
  await n.start('1');assert.strictEqual(n.status().state,'missing');assert(/pas inclus/.test(n.status().error));
  n=native.create({binary:'mediamtx-introuvable-'+Date.now(),dataDir:tmp('tpr-nat-')});assert.strictEqual(n.available(),true,'nom seul : cherché dans le PATH');
  await n.start('1');await until(()=>n.status().state==='missing',3000,'ENOENT');assert(/introuvable/.test(n.status().error));
  await n.start('1');await until(()=>n.status().state==='missing',3000,'réessai possible');
  console.log('OK programme absent');

  /* ───── B. vrai MediaMTX ───── */
  if(process.env.MEDIAMTX){
    const ports={srt:18890,rtsp:18555,api:19997,rtp:18000,rtcp:18001},PIN='654321';
    const real=native.create({binary:process.env.MEDIAMTX,ports,pollMs:200,dataDir:tmp('tpr-nat-')});
    await real.start(PIN);
    await until(()=>real.status().state==='running',15000,'vrai MediaMTX prêt : '+JSON.stringify(real.status()));
    assert.strictEqual(real.status().degraded,false,'la configuration complète est acceptée par ce MediaMTX (sinon un réglage est à corriger) : '+JSON.stringify(real.status()));
    const api=await getJson(ports.api,'/v3/paths/list');
    assert.strictEqual(api.status,401,'API locale fermée sans mot de passe');
    await until(()=>real.status().state==='running'&&!real.status().degraded,3000,'TPR Live lit l\'API avec son mot de passe');
    await new Promise((res,rej)=>{const u=dgram.createSocket('udp4');u.once('error',e=>{u.close();e.code==='EADDRINUSE'?res():rej(e)});u.bind(ports.srt,()=>{u.close();rej(new Error('le port SRT n\'est pas ouvert'))})});
    console.log('OK vrai MediaMTX : configuration acceptée, API locale, port SRT ouvert');
    const ff=spawnSync('ffmpeg',['-hide_banner','-protocols']),ffe=spawnSync('ffmpeg',['-hide_banner','-encoders']);
    const canSrt=!ff.error&&/\bsrt\b/.test(String(ff.stdout)+String(ff.stderr))&&/libx264/.test(String(ffe.stdout));
    if(!canSrt)console.log('(publication SRT non testée : ffmpeg sans SRT ou sans libx264)');
    else{
      const pub=(id,extra=[])=>spawn('ffmpeg',['-hide_banner','-loglevel','error','-re','-f','lavfi','-i','testsrc=size=640x360:rate=25','-c:v','libx264','-preset','ultrafast','-tune','zerolatency','-g','25','-pix_fmt','yuv420p','-f','mpegts','srt://127.0.0.1:'+ports.srt+'?pkt_size=1316&streamid='+id],{stdio:['ignore','ignore','pipe']});
      const killAll=[];
      try{
        const good=pub(real.streamId(1,PIN));killAll.push(good);let gerr='';good.stderr.on('data',d=>gerr+=d);
        await until(()=>real.status().paths.some(p=>p.name==='cam1'&&p.ready),15000,'caméra 1 publiée en SRT avec le bon code (ffmpeg : '+gerr+')');
        const read=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-rtsp_transport','tcp','-i',real.obsUrl(1),'-frames:v','10','-f','null','-'],{timeout:25000});
        assert.strictEqual(read.status,0,'OBS (RTSP local, sans mot de passe) lit l\'image : '+String(read.stderr));
        console.log('OK vrai MediaMTX : publication SRT avec le code, lecture RTSP locale');
        const bad=pub(real.streamId(2,'000000'));killAll.push(bad);const none=pub('publish:cam3');killAll.push(none);
        await wait(4000);
        assert(!real.status().paths.some(p=>(p.name==='cam2'||p.name==='cam3')&&p.ready),'mauvais code ou pas de code : publication refusée');
        console.log('OK vrai MediaMTX : mauvais code et absence de code refusés');
        /* dôme : une 2e instance lit cam1 (RTSP local de la 1re) comme un dôme et la propose en WebRTC (WHEP) ; offre H.264 écrite à la main */
        const p2={srt:28890,rtsp:28554,api:29997,rtp:28000,rtcp:28001,web:28889,ice:28189},fp=Array.from({length:32},(_,i)=>(i*7%256).toString(16).padStart(2,'0').toUpperCase()).join(':');
        const SDP=['v=0','o=- 1 1 IN IP4 127.0.0.1','s=-','t=0 0','a=group:BUNDLE 0','m=video 9 UDP/TLS/RTP/SAVPF 96','c=IN IP4 0.0.0.0','a=rtcp:9 IN IP4 0.0.0.0','a=ice-ufrag:abcd','a=ice-pwd:abcdefghijklmnopqrstuvwx',
          'a=fingerprint:sha-256 '+fp,'a=setup:actpass','a=mid:0','a=recvonly','a=rtcp-mux','a=rtpmap:96 H264/90000','a=fmtp:96 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f',''].join('\r\n');
        const whep=(port,name,body)=>new Promise((res,rej)=>{const q=http.request({host:'127.0.0.1',port,path:'/'+name+'/whep',method:'POST',headers:{'Content-Type':'application/sdp'}},x=>{let b='';x.on('data',c=>b+=c);x.on('end',()=>res({status:x.statusCode,body:b}))});q.on('error',rej);q.end(body)});
        const dome=native.create({binary:process.env.MEDIAMTX,ports:p2,pollMs:200,logLevel:'debug',dataDir:tmp('tpr-nat-')});
        try{
          await dome.start(PIN,{srt:false,web:true,sources:[{name:'dome-test1',url:'rtsp://127.0.0.1:'+ports.rtsp+'/cam1'}]});
          try{await until(()=>dome.status().state==='running',15000,'2e MediaMTX prêt : '+JSON.stringify(dome.status())+' | sortie MediaMTX : '+dome.logs().join(' // ')+' | pid '+dome.pid())}
          catch(e){ /* diagnostic : même configuration lancée seule 6 s, sortie lue directement */
            await dome.stop();
            const cfgText=native.buildConfig({pin:PIN,ports:p2,web:true,srt:false,logLevel:'debug',sources:[{name:'dome-test1',url:'rtsp://127.0.0.1:'+ports.rtsp+'/cam1'}]}),cf=path.join(tmp('tpr-diag-'),'m.yml');
            fs.writeFileSync(cf,cfgText);
            const d=spawnSync(process.env.MEDIAMTX,[cf],{timeout:6000,killSignal:'SIGKILL',encoding:'utf8'});
            e.message+=' || DIAG seul 6 s : status='+d.status+' signal='+d.signal+' err='+(d.error&&d.error.code)+' stdout='+String(d.stdout).slice(0,1500)+' stderr='+String(d.stderr).slice(0,800)+' || CONFIG : '+cfgText.replace(/\n/g,' ⏎ ');
            const sh=c=>{const r=spawnSync('sh',['-c',c],{encoding:'utf8',timeout:8000});return String(r.stdout||'')+String(r.stderr||'')};
            const tgz=path.join(path.dirname(process.env.MEDIAMTX),'mtx.tgz');
            e.message+=' || QUI TIENT 8892 : '+sh('ss -ltnup 2>&1 | grep -E "8892|8890|8889|8189" ; echo ---; pgrep -a mediamtx')+' || REGLAGE 8892 (config par défaut) : '+sh('tar -xzOf '+tgz+' mediamtx.yml 2>&1 | grep -n -B4 -A1 8892')+' || ENV : '+sh('echo $MTX_; env | grep -i "^MTX_"');
            throw e}
          assert.strictEqual(dome.status().degraded,false,'configuration dôme + WebRTC acceptée par ce MediaMTX (sinon un réglage est à corriger) : '+JSON.stringify(dome.status()));
          await until(()=>dome.status().paths.some(p=>p.name==='dome-test1'&&p.ready),15000,'dôme lu par MediaMTX : '+JSON.stringify(dome.status()));
          const rsp=await whep(p2.web,'dome-test1',SDP);
          assert.strictEqual(rsp.status,201,'WHEP : '+rsp.status+' '+rsp.body.slice(0,200));
          assert(/m=video/.test(rsp.body)&&/H264/i.test(rsp.body),'réponse WebRTC avec image H.264 : '+rsp.body.slice(0,300));
          console.log('OK vrai MediaMTX : dôme lu en RTSP puis proposé en WebRTC (réponse WHEP)');
          /* ajouter puis retirer un dôme À CHAUD (API du vrai MediaMTX) : même processus, le premier dôme n'est jamais interrompu */
          const pidR=dome.pid(),camSrc='rtsp://127.0.0.1:'+ports.rtsp+'/cam1',D1={name:'dome-test1',url:camSrc},D2={name:'dome-test2',url:camSrc};
          await dome.start(PIN,{srt:false,web:true,sources:[D1,D2]});
          assert.strictEqual(dome.pid(),pidR,'vrai MediaMTX : dôme ajouté sans redémarrage');
          await until(()=>dome.status().paths.some(p=>p.name==='dome-test2'&&p.ready),15000,'2e dôme lu à chaud : '+JSON.stringify(dome.status())+' | '+dome.logs().join(' // '));
          const rsp2=await whep(p2.web,'dome-test2',SDP);assert.strictEqual(rsp2.status,201,'WHEP du dôme ajouté à chaud : '+rsp2.status+' '+rsp2.body.slice(0,200));
          assert(dome.status().paths.some(p=>p.name==='dome-test1'&&p.ready),'le premier dôme est resté lu');
          await dome.start(PIN,{srt:false,web:true,sources:[{...D2,url:camSrc+'?x=1'}]});     /* D1 retiré, D2 changé d'adresse */
          assert.strictEqual(dome.pid(),pidR,'vrai MediaMTX : dôme retiré et changé sans redémarrage');
          await until(()=>!dome.status().paths.some(p=>p.name==='dome-test1')&&dome.status().paths.some(p=>p.name==='dome-test2'),8000,'dôme retiré, l\'autre gardé : '+JSON.stringify(dome.status()));
          assert.strictEqual(dome.status().degraded,false);
          console.log('OK vrai MediaMTX : dômes ajoutés, changés et retirés à chaud (API), sans redémarrage');
        }finally{await dome.stop()}
      }finally{for(const p of killAll)try{p.kill('SIGKILL')}catch{}}
    }
    await real.stop();
  }else console.log('(vrai MediaMTX non testé : variable MEDIAMTX absente)');

  /* ───── C. serveur : /api/native ───── */
  let createServer;
  try{({createServer}=require('../server'))}
  catch(e){if(process.env.CI||e.code!=='MODULE_NOT_FOUND')throw e;console.log('(route /api/native non testée : modules du serveur absents sur ce poste)')}
  if(createServer){
    const dir=tmp('tpr-natsrv-'),fw=[],ports={srt:await freePort(),rtsp:await freePort(),api:await freePort(),rtp:await freePort(),rtcp:await freePort(),web:await freePort(),ice:await freePort()};
    const DOMES=[{id:'aa11bb22cc',name:'Chaire',path:'dome-aa11bb22cc',url:'rtsp://admin:pw@192.168.1.50:554/s1',enc:'H264',error:''},{id:'bb22cc33dd',name:'Fond',path:'dome-bb22cc33dd',url:null,enc:'',error:'Caméra injoignable : délai dépassé'}];
    const mkSrv=()=>createServer({pin:'482916',dataDir:dir,journal:false,cameras:false,upnp:false,tunnel:false,domeSources:()=>DOMES,firewallNative:async p=>{fw.push(p);return 'ok'},
      nativeOpts:{binary:process.execPath,argsPrefix:[FAKE],ports,pollMs:80}});
    const call=(port,method,p,body,hdr={})=>new Promise(r=>{const d=body===undefined?null:JSON.stringify(body);
      const q=http.request({host:'127.0.0.1',port,path:p,method,headers:{...(d?{'Content-Type':'application/json'}:{}),...hdr}},x=>{let b='';x.on('data',c=>b+=c);x.on('end',()=>{let j=null;try{j=JSON.parse(b)}catch{}r({status:x.statusCode,json:j})})});q.end(d)});
    let srv=mkSrv();await new Promise(r=>srv.listen(0,'127.0.0.1',r));let sp=srv.address().port;
    let r=await call(sp,'GET','/api/native');
    assert.strictEqual(r.status,200);assert.strictEqual(r.json.on,false);assert.strictEqual(r.json.state,'off');assert.strictEqual(r.json.cameras.length,4);
    assert.strictEqual((await call(sp,'GET','/api/native',undefined,{'Sec-Fetch-Site':'cross-site'})).status,403,'réservé au PC');
    assert.strictEqual((await call(sp,'POST','/api/native',{on:true},{'Sec-Fetch-Site':'cross-site'})).status,403,'activation réservée au PC');
    assert.strictEqual((await call(sp,'POST','/api/native',{on:'oui'})).status,400,'valeur invalide refusée');
    assert(!fs.existsSync(path.join(dir,'native.json')),'rien n\'est écrit tant que le mode natif n\'est pas activé');
    r=await call(sp,'POST','/api/native',{on:true});assert.strictEqual(r.status,200);assert.strictEqual(r.json.on,true);
    await until(async()=>(await call(sp,'GET','/api/native')).json.state==='running',8000,'mode natif prêt');
    r=await call(sp,'GET','/api/native');
    assert.deepStrictEqual(fw,[ports.srt],'pare-feu demandé pour le port SRT');assert.strictEqual(r.json.firewall,'ok');
    const c1=r.json.cameras[0],c2=r.json.cameras[1];
    assert.strictEqual(c1.n,1);assert.strictEqual(c1.obs,'rtsp://127.0.0.1:'+ports.rtsp+'/cam1');
    assert(/^srt:\/\/[\w.-]+:\d+\?streamid=publish:cam1:tpr:482916$/.test(c1.phone),'adresse du téléphone avec le code : '+c1.phone);
    assert.strictEqual(c1.streamid,'publish:cam1:tpr:482916');assert.strictEqual(c2.streamid,'publish:cam2:tpr:482916');
    await until(async()=>(await call(sp,'GET','/api/native')).json.cameras[0].live===true,4000,'caméra 1 indiquée « reçoit »');
    assert.strictEqual((await call(sp,'GET','/api/native')).json.cameras[1].live,false);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir,'native.json'),'utf8')).on,true,'choix conservé');
    assert((fs.statSync(path.join(dir,'native.json')).mode&0o077)===0||process.platform==='win32','fichier réservé à l\'utilisateur');
    assert(fs.readFileSync(path.join(dir,'native','mediamtx.yml'),'utf8').includes("pass: '482916'"),'configuration écrite avec le code');
    /* le serveur redémarre : le mode natif repart tout seul */
    srv.shutdown();await wait(600);
    srv=mkSrv();await new Promise(rr=>srv.listen(0,'127.0.0.1',rr));sp=srv.address().port;
    await until(async()=>(await call(sp,'GET','/api/native')).json.state==='running',8000,'mode natif relancé avec le serveur');
    /* arrêt demandé */
    r=await call(sp,'POST','/api/native',{on:false});assert.strictEqual(r.json.on,false);
    await until(async()=>(await call(sp,'GET','/api/native')).json.state==='off',6000,'mode natif arrêté');
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir,'native.json'),'utf8')).on,false);
    /* dômes en WebRTC : indépendants des téléphones */
    r=await call(sp,'POST','/api/native',{dome:true});assert.strictEqual(r.json.dome,true);assert.strictEqual(r.json.on,false,'les téléphones restent arrêtés');
    await until(async()=>{const j=(await call(sp,'GET','/api/native')).json;return j.state==='running'&&j.web&&j.domes.some(d=>d.live)},8000,'dôme prêt');
    r=await call(sp,'GET','/api/native');
    assert.strictEqual(r.json.domes.length,2);const d1=r.json.domes.find(d=>d.id==='aa11bb22cc'),d2=r.json.domes.find(d=>d.id==='bb22cc33dd');
    assert(d1.live&&d1.url==='http://localhost:'+sp+'/dome.html?cam=aa11bb22cc','adresse du dôme pour OBS : '+d1.url);
    assert(!d2.live&&/injoignable/.test(d2.error),'dôme injoignable signalé');
    const yml=fs.readFileSync(path.join(dir,'native','mediamtx.yml'),'utf8');
    assert(yml.includes('srt: no')&&yml.includes("source: 'rtsp://admin:pw@192.168.1.50:554/s1'")&&yml.includes('webrtc: yes')&&!yml.includes('dome-bb22cc33dd'),'dômes seulement, port SRT fermé, dôme injoignable absent');
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir,'native.json'),'utf8')).dome,true,'choix conservé');
    const wh=(name,hdr)=>new Promise(res=>{const q=http.request({host:'127.0.0.1',port:sp,path:'/api/native/whep/'+name,method:'POST',headers:{'Content-Type':'application/sdp',...hdr}},x=>{let b='';x.on('data',c=>b+=c);x.on('end',()=>res({status:x.statusCode,body:b,type:x.headers['content-type']||''}))});q.end('v=0\r\no=offre')});
    const w=await wh('dome-aa11bb22cc');assert.strictEqual(w.status,201,'offre transmise à MediaMTX');assert(/^v=0/.test(w.body)&&/application\/sdp/.test(w.type),'réponse rendue à la page : '+w.type);
    assert.strictEqual((await wh('dome-bb22cc33dd')).status,503,'dôme injoignable : pas de WebRTC');
    assert.strictEqual((await wh('dome-inconnu')).status,503,'dôme inconnu');
    assert.strictEqual((await wh('..%2Fapi')).status,503,'nom invalide refusé');
    assert.strictEqual((await wh('dome-aa11bb22cc',{'Sec-Fetch-Site':'cross-site'})).status,403,'réservé au PC');
    const DS_={cam:'aa11bb22cc',fps:29.7,jb:48,dec:2.1,kbps:3900,w:1920,h:1080,drop:0,lost:0,frz:0,live:true};
    assert.strictEqual((await call(sp,'POST','/api/native/dome-stats',DS_)).status,200,'mesures de l\'image dans OBS acceptées');
    assert.strictEqual((await call(sp,'POST','/api/native/dome-stats',{...DS_,cam:'../x'})).status,400,'caméra douteuse refusée');assert.strictEqual((await call(sp,'POST','/api/native/dome-stats',{...DS_,fps:'vite'})).status,400,'cadence absente ou illisible refusée');
    assert.strictEqual((await call(sp,'POST','/api/native/dome-stats',DS_,{'Sec-Fetch-Site':'cross-site'})).status,403,'mesures : réservées au PC');
    assert.strictEqual((await call(sp,'POST','/api/native',{})).status,400,'demande vide refusée');assert.strictEqual((await call(sp,'POST','/api/native',{dome:'oui'})).status,400);
    srv.shutdown();await wait(600);
    srv=mkSrv();await new Promise(rr=>srv.listen(0,'127.0.0.1',rr));sp=srv.address().port;
    await until(async()=>{const j=(await call(sp,'GET','/api/native')).json;return j.state==='running'&&j.dome&&j.domes.some(d=>d.live)},8000,'dômes relancés avec le serveur');
    r=await call(sp,'POST','/api/native',{dome:false});assert.strictEqual(r.json.dome,false);
    await until(async()=>(await call(sp,'GET','/api/native')).json.state==='off',6000,'dômes arrêtés');
    assert.strictEqual((await wh('dome-aa11bb22cc')).status,503,'plus de WebRTC une fois arrêté');
    console.log('OK /api/native : dômes en WebRTC (état, adresse OBS, relais WHEP réservé au PC, choix conservé)');
    /* l'arrêt du serveur arrête aussi le programme */
    await call(sp,'POST','/api/native',{on:true});await until(async()=>(await call(sp,'GET','/api/native')).json.state==='running',8000,'relancé');
    srv.shutdown();await wait(1200);
    await new Promise(rr=>{const s=net.connect(ports.rtsp,'127.0.0.1');s.once('error',()=>rr());s.once('connect',()=>{s.destroy();assert.fail('le programme vidéo tourne encore après l\'arrêt du serveur')})});
    console.log('OK /api/native : réservé au PC, activation, adresses, pare-feu, état conservé, arrêt avec le serveur');
  }
  /* ───── D. la carte de la fenêtre du PC (control.html) ───── */
  {
    const vm=require('vm'),html=fs.readFileSync(path.join(__dirname,'../public/control.html'),'utf8');
    const a=html.indexOf('function natSummary('),b=html.indexOf('function natRows(');assert(a>0&&b>a,'repère natSummary');
    const {natSummary}=vm.runInNewContext(html.slice(a,b)+';({natSummary})');
    const cams=live=>[1,2,3,4].map(n=>({n,live:live.includes(n),readers:0,phone:'p',obs:'o'}));
    const base={available:true,on:true,state:'running',error:'',degraded:false,crashes:0,ports:{srt:8890,rtsp:8554},firewall:'ok',cameras:cams([])};
    let r=natSummary({...base,on:false,state:'off'});assert(r.lvl==='off'&&r.on===true&&r.box===false&&/Activer/.test(r.label)&&/WebRTC/.test(r.d),'arrêté : proposer d\'activer, sans toucher au WebRTC');
    r=natSummary({...base,state:'missing',error:'MediaMTX absent'});assert(r.lvl==='bad'&&/absent/.test(r.t)&&r.on===false&&!r.box);
    r=natSummary({...base,state:'error',error:'Un port est déjà utilisé'});assert(r.lvl==='bad'&&/port est déjà utilisé/.test(r.d)&&!r.box,'l\'erreur est expliquée');
    r=natSummary({...base,state:'starting'});assert(r.lvl==='work'&&!r.box);
    r=natSummary(base);assert(r.lvl==='ok'&&/prêt/.test(r.t)&&/attente/.test(r.d)&&r.box===true&&r.live===0);
    r=natSummary({...base,cameras:cams([1,3])});assert(r.lvl==='ok'&&/2 caméras/.test(r.t)&&r.live===2);
    r=natSummary({...base,cameras:cams([2])});assert(/1 caméra\b(?!s)/.test(r.t),'singulier');
    r=natSummary({...base,firewall:'declined'});assert(r.lvl==='warn'&&/pare-feu/i.test(r.d)&&/8890/.test(r.d),'pare-feu refusé signalé');
    r=natSummary({...base,degraded:true});assert(r.lvl==='warn'&&/secours/.test(r.d));
    r=natSummary({...base,crashes:2});assert(r.lvl==='warn'&&/2 fois/.test(r.d));
    for(const id of['natcard','nsum','nsumt','nsumd','nmain','nbox','nrows','nfw'])assert(html.includes('id="'+id+'"'),'élément '+id);
    assert(/id="natcard" hidden/.test(html),'carte cachée tant que le serveur ne dit pas que le mode natif existe');
    assert(html.indexOf('id="hubcard"')<html.indexOf('id="natcard"')&&html.indexOf('id="autocard"')<html.indexOf('id="natcard"'),'carte placée sous Internet');
    assert(html.includes("'/api/native'")&&html.includes('natLoad()'),'carte reliée au serveur');
    const ptz=fs.readFileSync(path.join(__dirname,'../public/ptz.js'),'utf8');
    assert(html.includes('id="cm-quick"')&&html.indexOf('id="cm-info"')<html.indexOf('id="cm-quick"')&&html.indexOf('id="cm-quick"')<html.indexOf('id="cm-ptz"'),'adresse pour OBS juste sous l\'image de la caméra');
    assert(/\$\('cm-quick'\)\.hidden=false/.test(ptz)&&ptz.includes("dataset.t=d.rtspMain")&&ptz.includes('stream1'),'adresse créée à la connexion, copiable, avec message si la caméra n\'en donne pas');
    assert(/Adresse pour OBS : '\+d\.rtsp/.test(ptz),'adresse aussi dans le message de connexion réussie');
    console.log('OK carte « Mode natif » de la fenêtre du PC');
  }
  console.log('TOUS LES TESTS DU MODE NATIF PASSENT');process.exit(0);
})().catch(e=>{console.error('ÉCHEC',e&&e.stack||e);process.exit(1)});

/* Sécurité : l'API du serveur vidéo exige un mot de passe et aucun site web n'est autorisé */
{const s=require('../native').buildConfig({pin:'482916',web:true,apiPass:'secret-test'});
  require('assert')(/- user: tprapi\n  pass: 'secret-test'[\s\S]*- action: api/.test(s)&&!/- user: any[^-]*permissions:\n  - action: read\n  - action: api/.test(s),'API protégée');
  require('assert')(s.includes('apiAllowOrigins: []')&&s.includes('webrtcAllowOrigins: []'),'aucun site web autorisé');
  console.log('OK serveur vidéo : API protégée, aucun site web autorisé');}
