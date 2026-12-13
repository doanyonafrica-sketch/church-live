/* Test des caméras : fausse caméra ONVIF (mot de passe haché vérifié) + API du PC + flux vidéo (ffmpeg) */
const assert=require('assert'),http=require('http'),crypto=require('crypto'),os=require('os'),fs=require('fs'),path=require('path'),{spawn}=require('child_process');
const {createServer}=require('../server');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const USER='admin',PASS='s3cret!',RTSP_PORT=18554;
const log=[];const st={noPresets:false,noStatus:false,bright:50,focus:'AUTO',down:false};
const JPEG=Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0]),Buffer.alloc(400,7),Buffer.from([0xff,0xd9])]);   /* fausse vignette */
/* Fausse caméra : refuse tout appel sans bon mot de passe haché (sauf l'heure), horloge décalée de 2 h */
const cam=http.createServer((q,r)=>{let b='';q.on('data',d=>b+=d);q.on('end',()=>{
  if(st.down)return q.socket.destroy();     /* caméra injoignable (câble débranché) */
  const x=n=>(new RegExp('<(?:\\w+:)?'+n+'\\b[^>]*>([^<]*)<').exec(b)||[])[1];
  const env=body=>r.end('<?xml version="1.0"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:tt="http://www.onvif.org/ver10/schema"><s:Body>'+body+'</s:Body></s:Envelope>');
  const fault=t=>{r.statusCode=400;env('<s:Fault><s:Code><s:Value>s:Sender</s:Value><s:Subcode><s:Value>ter:NotAuthorized</s:Value></s:Subcode></s:Code><s:Reason><s:Text>'+t+'</s:Text></s:Reason></s:Fault>')};
  const op=(/<s:Body>\s*<(?:\w+:)?(\w+)/.exec(b)||[])[1];
  const skew=2*3600e3;
  if(op==='GetSystemDateAndTime'){const d=new Date(Date.now()+skew);return env('<tds:GetSystemDateAndTimeResponse xmlns:tds="d"><tds:SystemDateAndTime><tt:UTCDateTime><tt:Time><tt:Hour>'+d.getUTCHours()+'</tt:Hour><tt:Minute>'+d.getUTCMinutes()+'</tt:Minute><tt:Second>'+d.getUTCSeconds()+'</tt:Second></tt:Time><tt:Date><tt:Year>'+d.getUTCFullYear()+'</tt:Year><tt:Month>'+(d.getUTCMonth()+1)+'</tt:Month><tt:Day>'+d.getUTCDate()+'</tt:Day></tt:Date></tt:UTCDateTime></tds:SystemDateAndTime></tds:GetSystemDateAndTimeResponse>')}
  const nonce=x('Nonce'),created=x('Created'),dig=x('Password');
  const want=nonce&&crypto.createHash('sha1').update(Buffer.concat([Buffer.from(nonce,'base64'),Buffer.from(created+PASS)])).digest('base64');
  const drift=created?Math.abs(Date.parse(created)-(Date.now()+skew)):1e9;
  if(x('Username')!==USER||dig!==want||drift>60e3)return fault('Sender not Authorized');
  log.push(op+(op==='ContinuousMove'?':'+/PanTilt x="([^"]+)" y="([^"]+)"/.exec(b).slice(1).join(','):'')+(op==='GotoPreset'?':'+x('PresetToken')+(/<(?:\w+:)?Speed\b/.test(b)?':v':''):'')+(op==='AbsoluteMove'?':'+/PanTilt x="([^"]+)" y="([^"]+)"/.exec(b).slice(1).join(','):'')+(op==='SetImagingSettings'?':'+(/<(?:\w+:)?Brightness>([^<]+)</.exec(b)||[])[1]+(/AutoFocusMode>(\w+)</.exec(b)?'/'+/AutoFocusMode>(\w+)</.exec(b)[1]:''):'')+(op==='Move'&&/Continuous/.test(b)?':'+x('Speed'):'')+(op==='Move'&&/Absolute/.test(b)?':abs'+x('Position'):''));
  const base='http://127.0.0.1:'+cam.address().port;
  switch(op){
    case'GetCapabilities':return env('<tds:GetCapabilitiesResponse xmlns:tds="d"><tds:Capabilities><tt:Media><tt:XAddr>http://10.9.9.9:'+cam.address().port+'/onvif/media_service</tt:XAddr></tt:Media><tt:PTZ><tt:XAddr>'+base+'/onvif/ptz_service</tt:XAddr></tt:PTZ><tt:Imaging><tt:XAddr>'+base+'/onvif/imaging_service</tt:XAddr></tt:Imaging></tds:Capabilities></tds:GetCapabilitiesResponse>');
    case'GetNetworkInterfaces':return env('<tds:GetNetworkInterfacesResponse xmlns:tds="d"><tds:NetworkInterfaces token="eth0"><tt:Enabled>true</tt:Enabled><tt:Info><tt:Name>eth0</tt:Name><tt:HwAddress>AA:BB:CC:DD:EE:77</tt:HwAddress></tt:Info><tt:IPv4><tt:Enabled>true</tt:Enabled><tt:Config><tt:FromDHCP><tt:Address>127.0.0.1</tt:Address><tt:PrefixLength>24</tt:PrefixLength></tt:FromDHCP><tt:DHCP>true</tt:DHCP></tt:Config></tt:IPv4></tt:NetworkInterfaces></tds:GetNetworkInterfacesResponse>');
    case'GetDeviceInformation':return env('<tds:GetDeviceInformationResponse xmlns:tds="d"><tds:Manufacturer>FakeCam</tds:Manufacturer><tds:Model>Dome-X</tds:Model><tds:FirmwareVersion>1.2</tds:FirmwareVersion></tds:GetDeviceInformationResponse>');
    case'GetProfiles':return env('<trt:GetProfilesResponse xmlns:trt="m"><trt:Profiles token="main" fixed="true"><tt:Name>mainStream</tt:Name><tt:VideoEncoderConfiguration><tt:Encoding>H264</tt:Encoding><tt:Resolution><tt:Width>1920</tt:Width><tt:Height>1080</tt:Height></tt:Resolution></tt:VideoEncoderConfiguration><tt:VideoSourceConfiguration token="vsc"><tt:Name>vs</tt:Name><tt:SourceToken>vs1</tt:SourceToken></tt:VideoSourceConfiguration><tt:PTZConfiguration token="p"><tt:Name>ptz</tt:Name></tt:PTZConfiguration></trt:Profiles><trt:Profiles token="sub" fixed="true"><tt:Name>subStream</tt:Name><tt:VideoEncoderConfiguration><tt:Resolution><tt:Width>640</tt:Width><tt:Height>360</tt:Height></tt:Resolution></tt:VideoEncoderConfiguration></trt:Profiles></trt:GetProfilesResponse>');
    case'GetStreamUri':return env('<trt:GetStreamUriResponse xmlns:trt="m"><trt:MediaUri><tt:Uri>rtsp://10.9.9.9:'+RTSP_PORT+'/'+x('ProfileToken')+'</tt:Uri></trt:MediaUri></trt:GetStreamUriResponse>');
    case'GetStatus':if(/VideoSourceToken/.test(b))return env('<timg:GetStatusResponse xmlns:timg="i"><timg:Status><tt:FocusStatus20><tt:Position>0.7</tt:Position></tt:FocusStatus20></timg:Status></timg:GetStatusResponse>');
      if(st.noStatus){r.statusCode=400;return env('<s:Fault><s:Reason><s:Text>Action not supported</s:Text></s:Reason></s:Fault>')}
      return env('<tptz:GetStatusResponse xmlns:tptz="p"><tptz:PTZStatus><tt:Position><tt:PanTilt x="0.25" y="-0.5"/><tt:Zoom x="0.4"/></tt:Position></tptz:PTZStatus></tptz:GetStatusResponse>');
    case'GetImagingSettings':return env('<timg:GetImagingSettingsResponse xmlns:timg="i"><timg:ImagingSettings><tt:Brightness>'+st.bright+'</tt:Brightness><tt:Focus><tt:AutoFocusMode>'+st.focus+'</tt:AutoFocusMode></tt:Focus></timg:ImagingSettings></timg:GetImagingSettingsResponse>');
    case'GetOptions':return env('<timg:GetOptionsResponse xmlns:timg="i"><timg:ImagingOptions><tt:Brightness><tt:Min>0</tt:Min><tt:Max>100</tt:Max></tt:Brightness></timg:ImagingOptions></timg:GetOptionsResponse>');
    case'GetPresets':if(st.noPresets){r.statusCode=400;return env('<s:Fault><s:Reason><s:Text>Action not supported</s:Text></s:Reason></s:Fault>')}
      return env('<tptz:GetPresetsResponse xmlns:tptz="p"><tptz:Preset token="1"><tt:Name>Autel</tt:Name></tptz:Preset><tptz:Preset token="2"><tt:Name>Chorale</tt:Name></tptz:Preset></tptz:GetPresetsResponse>');
    case'SetPreset':if(st.noPresets){r.statusCode=400;return env('<s:Fault><s:Reason><s:Text>Action not supported</s:Text></s:Reason></s:Fault>')}
      return env('<tptz:SetPresetResponse xmlns:tptz="p"><tptz:PresetToken>3</tptz:PresetToken></tptz:SetPresetResponse>');
    default:return env('<x:'+op+'Response xmlns:x="x"/>');
  }})});
const api=(port,method,url,body)=>new Promise((res,rej)=>{const d=body?JSON.stringify(body):null;
  const q=http.request({host:'127.0.0.1',port,path:url,method,headers:d?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(d)}:{}},r=>{let t='';r.on('data',c=>t+=c);r.on('end',()=>{let j;try{j=JSON.parse(t)}catch{}res({status:r.statusCode,json:j})})});
  q.on('error',rej);q.end(d)});
(async()=>{
  await new Promise(r=>cam.listen(0,'127.0.0.1',r));const cp=cam.address().port;
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tpr-cam-'));
  const srv=createServer({dataDir:dir,snapshotCamera:async()=>JPEG});await new Promise(r=>srv.listen(0,r));const port=srv.address().port;
  let r;
  r=await api(port,'POST','/api/cameras',{name:'Dôme',host:'8.8.8.8'});assert.strictEqual(r.status,400,'adresse Internet refusée');
  r=await api(port,'POST','/api/cameras',{name:'Dôme',host:'nimportequoi'});assert.strictEqual(r.status,400,'nom de domaine refusé');
  /* détection : mauvais mot de passe, puis bon, avec recherche du port */
  r=await api(port,'POST','/api/cameras/probe',{host:'127.0.0.1',port:cp,user:USER,pass:'faux'});
  assert.strictEqual(r.status,401,'mauvais mot de passe : 401, reçu '+r.status);assert(/mot de passe/.test(r.json.error));
  r=await api(port,'POST','/api/cameras/probe',{host:'127.0.0.1',port:cp,user:USER,pass:PASS});
  assert(r.json.ok,JSON.stringify(r.json));assert(r.json.ptz===true,'PTZ détecté');assert.strictEqual(r.json.resolution,'1920×1080');
  assert.strictEqual(r.json.info.model,'Dome-X');
  assert(/^rtsp:\/\/admin:s3cret!@127\.0\.0\.1:\d+\/main$/.test(r.json.rtsp),'adresse RTSP corrigée (127.0.0.1) avec identifiants : '+r.json.rtsp);
  console.log('OK détection ONVIF (horloge décalée, mot de passe haché, adresses corrigées)');
  /* enregistrement */
  r=await api(port,'POST','/api/cameras',{name:'Dôme 1',host:'127.0.0.1',port:cp,user:USER,pass:PASS});assert(r.json.ok);const id=r.json.camera.id;
  assert(r.json.camera.hasPass===true&&!('pass' in r.json.camera),'mot de passe jamais renvoyé');
  r=await api(port,'GET','/api/cameras');assert.strictEqual(r.json.length,1);assert(!JSON.stringify(r.json).includes(PASS),'liste sans mot de passe');
  assert(fs.readFileSync(path.join(dir,'cameras.json'),'utf8').includes(PASS),'mot de passe conservé sur le disque');
  /* PTZ */
  log.length=0;
  r=await api(port,'POST','/api/cameras/'+id+'/ptz',{action:'move',x:-0.5,y:0.3,z:0});assert(r.json.ok,JSON.stringify(r.json));
  assert(log.includes('ContinuousMove:-0.5,0.3'),'ContinuousMove reçu : '+log);
  r=await api(port,'POST','/api/cameras/'+id+'/ptz',{action:'move',x:9,y:-9,z:0});
  assert(log.includes('ContinuousMove:1,-1'),'vitesse limitée à [-1;1] : '+log);
  await wait(1900);assert(log.includes('Stop'),'arrêt automatique si « stop » ne vient jamais');
  log.length=0;await api(port,'POST','/api/cameras/'+id+'/ptz',{action:'move',x:1,y:0,z:0});
  await api(port,'POST','/api/cameras/'+id+'/ptz',{action:'stop'});log.length=0;await wait(1900);
  assert(!log.includes('Stop'),'pas de second arrêt après un « stop » explicite');
  r=await api(port,'POST','/api/cameras/'+id+'/ptz',{action:'presets'});assert.deepStrictEqual(r.json.presets.map(p=>p.name),['Autel','Chorale']);
  log.length=0;await api(port,'POST','/api/cameras/'+id+'/ptz',{action:'goto',token:'2'});assert(log.includes('GotoPreset:2'));
  r=await api(port,'POST','/api/cameras/'+id+'/ptz',{action:'save',name:'Prédication'});assert.strictEqual(r.json.token,'3');
  console.log('OK commandes PTZ (déplacement, arrêt auto, positions mémorisées)');
  /* ── Panneau PTZ étendu ── */
  const P=(b)=>api(port,'POST','/api/cameras/'+id+'/ptz',b),IM=(b)=>api(port,'POST','/api/cameras/'+id+'/image',b);
  r=await P({action:'status'});assert.deepStrictEqual(r.json.pos,{pan:.25,tilt:-.5,zoom:.4},'position lue : '+JSON.stringify(r.json));
  log.length=0;await P({action:'goto',token:'2',speed:.2});assert(log.includes('GotoPreset:2:v'),'vitesse transmise à la caméra : '+log);
  /* impulsion : part, puis s'arrête seule */
  log.length=0;r=await P({action:'pulse',x:.4,y:0,z:0,ms:120});assert(r.json.ok);assert(log.includes('ContinuousMove:0.4,0'));await wait(450);assert(log.includes('Stop'),'impulsion : arrêt automatique : '+log);
  /* noms et ordre des positions de la caméra (sans réécrire la position dans la caméra) */
  log.length=0;r=await P({action:'rename',token:'2',name:'Chœur'});assert.deepStrictEqual(r.json.presets.map(p=>p.name),['Autel','Chœur']);assert(!log.includes('SetPreset'),'renommer ne déplace pas la position');
  r=await P({action:'order',tokens:['2','1']});assert.deepStrictEqual(r.json.presets.map(p=>p.token),['2','1'],'ordre enregistré');
  r=await P({action:'rename',token:'2',name:''});assert.strictEqual(r.status,400);
  /* ronde : une position après l'autre, un ordre manuel la reprend */
  r=await P({action:'tour-set',steps:['1','2'],dwell:1});assert.strictEqual(r.json.tour.dwell,3,'attente minimale : 3 s');assert.deepStrictEqual(r.json.tour.steps,['1','2']);
  r=await P({action:'tour-set',steps:['1'],dwell:5});r=await P({action:'tour-start'});assert.strictEqual(r.status,502,'une ronde exige deux positions');assert(/deux positions/.test(r.json.error));
  await P({action:'tour-set',steps:['1','2'],dwell:3});log.length=0;r=await P({action:'tour-start'});assert(r.json.tour.running);
  await wait(300);assert(log.some(l=>/^GotoPreset:1/.test(l)),'ronde : 1re position : '+log);
  await wait(3300);assert(log.some(l=>/^GotoPreset:2/.test(l)),'ronde : 2e position : '+log);
  r=await P({action:'tour-get'});assert(r.json.tour.running&&r.json.tour.i===1);
  await P({action:'move',x:0,y:.2,z:0});r=await P({action:'tour-get'});assert.strictEqual(r.json.tour.running,false,'un ordre manuel arrête la ronde');await P({action:'stop'});
  await P({action:'tour-start'});r=await P({action:'stop'});r=await P({action:'tour-get'});assert.strictEqual(r.json.tour.running,false,'STOP arrête la ronde');
  /* caméra sans mémoire de positions : TPR Live retient la position lui-même (lecture de la position, puis déplacement absolu) */
  st.noPresets=true;
  r=await P({action:'presets'});assert(r.json.ok&&!r.json.presets.some(p=>!p.local),'sans mémoire : pas de position de la caméra, pas d\'erreur : '+JSON.stringify(r.json));
  r=await P({action:'save',name:'Chaire'});assert(/^L:/.test(r.json.token),'position locale : '+JSON.stringify(r.json));const lt=r.json.token;
  assert.deepStrictEqual(r.json.presets.map(p=>[p.name,p.local]),[['Chaire',true]]);
  log.length=0;await P({action:'goto',token:lt,speed:.5});assert(log.includes('AbsoluteMove:0.25,-0.5'),'déplacement absolu vers la position mémorisée : '+log);
  r=await P({action:'rename',token:lt,name:'Pupitre'});assert.strictEqual(r.json.presets[0].name,'Pupitre');
  assert(fs.readFileSync(path.join(dir,'cameras.json'),'utf8').includes('Pupitre'),'position conservée sur le disque');
  st.noStatus=true;r=await P({action:'save',name:'Impossible'});assert.strictEqual(r.status,502,'ni mémoire ni position : erreur claire');st.noStatus=false;
  r=await P({action:'remove',token:lt});assert.deepStrictEqual(r.json.presets,[]);st.noPresets=false;
  /* réglage de l'image */
  r=await api(port,'GET','/api/cameras/'+id+'/info');assert.strictEqual(r.json.imaging,true,'réglage de l\'image détecté');
  r=await IM({action:'get'});assert.deepStrictEqual(r.json.image,{brightness:{v:50,min:0,max:100},focusMode:'AUTO'},JSON.stringify(r.json));
  log.length=0;r=await IM({action:'brightness',v:70});assert(r.json.ok);assert(log.includes('SetImagingSettings:70'),'luminosité : '+log);
  r=await IM({action:'brightness',v:'abc'});assert.strictEqual(r.status,400);
  log.length=0;await IM({action:'autofocus'});assert(log.includes('SetImagingSettings:undefined/AUTO'),'mise au point automatique : '+log);
  log.length=0;await IM({action:'focus',dir:1});assert(log.includes('SetImagingSettings:undefined/MANUAL')&&log.includes('Move:0.5'),'mise au point manuelle : '+log);
  await IM({action:'focus',dir:0});assert(log.includes('Stop'),'arrêt de la mise au point');
  log.length=0;await IM({action:'focus',dir:-1});await wait(1800);assert(log.filter(l=>l==='Stop').length>=1,'la mise au point s\'arrête seule');
  console.log('OK panneau PTZ étendu (position, vitesse, impulsion, noms, ordre, ronde, positions locales, image)');
  /* ── Vignettes et réglages d'image mémorisés avec les positions ── */
  {
    const raw=url=>new Promise((res,rej)=>http.get({host:'127.0.0.1',port,path:url},x=>{const b=[];x.on('data',d=>b.push(d));x.on('end',()=>res({status:x.statusCode,type:x.headers['content-type'],body:Buffer.concat(b)}))}).on('error',rej));
    const T=t=>'/api/cameras/'+id+'/thumb/'+encodeURIComponent(t),pre=(j,t)=>j.presets.find(p=>p.token===t);
    r=await P({action:'presets'});assert(r.json.presets.every(p=>p.thumb===0&&p.set===null),'au départ : ni vignette ni réglage');
    r=await raw(T('2'));assert.strictEqual(r.status,404,'pas de vignette tant qu\'il n\'y en a pas');
    st.bright=50;log.length=0;r=await P({action:'resave',token:'2'});assert(r.json.ok,JSON.stringify(r.json));
    assert(log.includes('SetPreset'),'« Mettre à jour » remplace la position dans la caméra : '+log);
    let p2=pre(r.json,'2');assert(p2.thumb>0,'vignette enregistrée');assert.deepStrictEqual(p2.set,{brightness:50,focus:'AUTO'},'réglages lus dans la caméra : '+JSON.stringify(p2));
    r=await raw(T('2'));assert.strictEqual(r.status,200);assert.strictEqual(r.type,'image/jpeg');assert(r.body[0]===0xff&&r.body[1]===0xd8,'image JPEG');
    r=await raw(T('1'));assert.strictEqual(r.status,404,'chaque position a sa propre vignette');
    /* aller sur la position : la bonne image revient aussi */
    st.bright=20;log.length=0;await P({action:'goto',token:'2'});await wait(400);
    assert(log.includes('SetImagingSettings:50')&&log.includes('SetImagingSettings:undefined/AUTO'),'luminosité et mise au point rétablies : '+log);
    log.length=0;await P({action:'goto',token:'1'});await wait(300);assert(!log.some(l=>/^SetImagingSettings/.test(l)),'position sans réglage mémorisé : image laissée telle quelle : '+log);
    /* photo seule, sans les réglages */
    r=await P({action:'resave',token:'2',withSet:false});p2=pre(r.json,'2');assert(p2.thumb>0&&p2.set===null,'photo gardée, réglages non mémorisés');
    log.length=0;await P({action:'goto',token:'2'});await wait(300);assert(!log.some(l=>/^SetImagingSettings/.test(l)),'aucun réglage appliqué : '+log);
    /* mise au point manuelle : sa position est mémorisée, puis rétablie une fois la caméra arrivée */
    st.focus='MANUAL';st.bright=50;r=await P({action:'resave',token:'2'});p2=pre(r.json,'2');
    assert.deepStrictEqual(p2.set,{brightness:50,focus:'MANUAL',focusPos:.7},'mise au point manuelle mémorisée : '+JSON.stringify(p2));
    st.focus='AUTO';log.length=0;await P({action:'goto',token:'2'});await wait(3000);
    assert(log.includes('SetImagingSettings:undefined/MANUAL')&&log.includes('Move:abs0.7'),'mise au point manuelle rétablie : '+log);
    /* caméra sans mémoire de positions : position locale, avec sa vignette et ses réglages */
    st.noPresets=true;st.bright=60;r=await P({action:'save',name:'Chaire'});const lt2=r.json.token,lp=pre(r.json,lt2);
    assert(lp.local&&lp.thumb>0&&lp.set.brightness===60,'position locale : vignette et réglages : '+JSON.stringify(lp));
    r=await raw(T(lt2));assert.strictEqual(r.status,200,'vignette d\'une position locale');
    r=await P({action:'remove',token:lt2});r=await raw(T(lt2));assert.strictEqual(r.status,404,'la vignette disparaît avec la position');
    st.noPresets=false;st.bright=50;
    r=await raw('/api/cameras/inconnue/thumb/1');assert.strictEqual(r.status,404,'caméra inconnue');
    console.log('OK vignettes et réglages mémorisés (photo, luminosité, mise au point automatique et manuelle, positions locales)');
  }
  /* flux vidéo : nécessite un serveur RTSP de test (MEDIAMTX=chemin de l'exécutable) ; sinon cette partie est ignorée */
  if(process.env.MEDIAMTX){
    const cfg=path.join(dir,'mtx.yml');fs.writeFileSync(cfg,'rtspAddress: :'+RTSP_PORT+'\nrtmp: no\nhls: no\nwebrtc: no\nsrt: no\napi: no\nmetrics: no\npprof: no\nplayback: no\npaths:\n  all_others:\n');
    const mtx=spawn(process.env.MEDIAMTX,[cfg],{stdio:'ignore',cwd:dir});   /* cwd : MediaMTX y crée son certificat auto-signé, pas dans le dépôt */
    await wait(1000);
    const pushr=spawn('ffmpeg',['-loglevel','error','-re','-f','lavfi','-i','testsrc=size=640x360:rate=15','-c:v','libx264','-preset','ultrafast','-tune','zerolatency','-g','15','-f','rtsp','-rtsp_transport','tcp','rtsp://127.0.0.1:'+RTSP_PORT+'/sub'],{stdio:'ignore'});
    await wait(1500);
    const got=await new Promise(res=>{let n=0,b=Buffer.alloc(0);const q=http.get({host:'127.0.0.1',port,path:'/api/cameras/'+id+'/stream.mjpg'},x=>{
      x.on('data',d=>{b=Buffer.concat([b,d]);n=(b.toString('latin1').match(/\xff\xd8/g)||[]).length;if(n>=3){q.destroy();res({n,type:x.headers['content-type']})}});
      setTimeout(()=>{q.destroy();res({n,err:true})},14000)});q.on('error',()=>{})});
    pushr.kill();mtx.kill();
    assert(!got.err&&got.n>=3,'images JPEG reçues : '+JSON.stringify(got));
    console.log('OK flux vidéo RTSP → MJPEG,',got.n,'images');
  }else console.log('(flux vidéo non testé : définir MEDIAMTX)');
  /* dômes pour le WebRTC (serveur vidéo) : encodage lu par ONVIF, adresse du flux principal avec identifiants, caméra injoignable signalée */
  r=await api(port,'GET','/api/cameras/'+id+'/info');assert.strictEqual(r.json.enc,'H264','encodage du flux principal lu par ONVIF');
  {
    const express=require('express'),dd=fs.mkdtempSync(path.join(os.tmpdir(),'tpr-dome-'));
    fs.writeFileSync(path.join(dd,'cameras.json'),JSON.stringify([
      {id:'aa11bb22cc',name:'Chaire',host:'127.0.0.1',port:cp,user:USER,pass:PASS},
      {id:'bb22cc33dd',name:'Fond',host:'127.0.0.1',port:1,user:USER,pass:PASS},
      {id:'cc33dd44ee',name:'Manuel',host:'127.0.0.1',port:1,user:USER,pass:PASS,rtsp:'rtsp://127.0.0.1:8554/manuel'}]));
    let changes=0;const m=require('../camera').mount(express(),express,{dataDir:dd,onChange:()=>changes++});
    const S=await m.sources(),by=Object.fromEntries(S.map(x=>[x.id,x]));
    assert.strictEqual(by.aa11bb22cc.path,'dome-aa11bb22cc');assert.strictEqual(by.aa11bb22cc.enc,'H264');assert.strictEqual(by.aa11bb22cc.error,'');
    assert(/^rtsp:\/\/admin:s3cret!@127\.0\.0\.1:\d+\/main$/.test(by.aa11bb22cc.url),'flux principal avec identifiants : '+by.aa11bb22cc.url);
    assert(by.bb22cc33dd.url===null&&by.bb22cc33dd.error,'caméra injoignable : pas d\'adresse, une raison : '+by.bb22cc33dd.error);
    assert.strictEqual(by.cc33dd44ee.url,'rtsp://admin:s3cret!@127.0.0.1:8554/manuel','adresse RTSP saisie à la main : sans ONVIF');
    {const sv=JSON.parse(fs.readFileSync(path.join(dd,'cameras.json'),'utf8')).find(x=>x.id==='aa11bb22cc');
      assert.strictEqual(sv.hw,'aa:bb:cc:dd:ee:77','vraie MAC lue chez la caméra (ONVIF), en minuscules');assert.strictEqual(sv.dhcp,true,'adresse donnée par la box (DHCP)')}
    /* panne passagère : le dôme reste dans la liste de MediaMTX (qui réessaie seul) ; panne longue : retiré */
    {
      const real=Date.now;let off=0;Date.now=()=>real()+off;
      try{
        off=9*60e3+55e3;await m.sources();                       /* dernière lecture réussie, session ONVIF encore valide */
        off=10*60e3+5e3;st.down=true;                            /* la session expire : elle est rouverte pendant la panne */
        const g=(await m.sources()).find(x=>x.id==='aa11bb22cc');
        assert(g.url===by.aa11bb22cc.url&&g.kept&&g.error,'panne passagère : adresse gardée, erreur toujours affichée : '+JSON.stringify(g));
        off=22*60e3;const h=(await m.sources()).find(x=>x.id==='aa11bb22cc');
        assert(h.url===null&&!h.kept&&h.error,'panne de plus de 10 min : retiré de la liste : '+JSON.stringify(h));
        st.down=false;off=22*60e3+30e3;const b=(await m.sources()).find(x=>x.id==='aa11bb22cc');
        assert(b.url===by.aa11bb22cc.url&&!b.kept&&b.error==='','caméra de retour : lue de nouveau : '+JSON.stringify(b));
      }finally{Date.now=real;st.down=false}
    }
    m.close();
  }
  r=await api(port,'POST','/api/cameras',{name:'Temp',host:'127.0.0.1',port:cp,user:USER,pass:PASS});await api(port,'DELETE','/api/cameras/'+r.json.camera.id);
  console.log('OK dômes pour le WebRTC (encodage, adresse du flux, injoignable, adresse manuelle)');
  /* modification, suppression */
  r=await api(port,'PUT','/api/cameras/'+id,{name:'Chœur'});assert.strictEqual(r.json.camera.name,'Chœur');
  r=await api(port,'POST','/api/cameras/'+id+'/ptz',{action:'presets'});assert(r.json.ok,'mot de passe conservé après modification sans mot de passe');
  assert(fs.readdirSync(path.join(dir,'thumbs')).some(f=>f.startsWith(id+'-')),'des vignettes existent avant la suppression');
  r=await api(port,'DELETE','/api/cameras/'+id);assert(r.json.ok);
  assert(!fs.readdirSync(path.join(dir,'thumbs')).some(f=>f.startsWith(id+'-')),'les vignettes de la caméra sont supprimées avec elle');
  r=await api(port,'GET','/api/cameras');assert.strictEqual(r.json.length,0);
  /* sans caméra, le serveur de direct reste intact */
  r=await api(port,'GET','/info');assert.strictEqual(r.json.app,'tpr-live');
  console.log('OK gestion des caméras');
  srv.close();cam.close();process.exit(0);
})().catch(e=>{console.error('ÉCHEC',e);process.exit(1)});
