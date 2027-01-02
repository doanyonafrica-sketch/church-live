/* Programme Windows (desktop/main.js) testé avec un faux « electron » : confirmation de fermeture, anti-veille, journal d'erreurs,
   chiffrement des mots de passe de caméras, mises à jour jamais pendant un direct. */
const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path'),http=require('http'),net=require('net'),WebSocket=require('ws');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const freePort=()=>new Promise(r=>{const s=net.createServer().listen(0,()=>{const p=s.address().port;s.close(()=>r(p))})});
const get=(port,p)=>new Promise((res,rej)=>http.get({host:'127.0.0.1',port,path:p},r=>{let b='';r.on('data',d=>b+=d);r.on('end',()=>res(JSON.parse(b)))}).on('error',rej));
const post=(port,p,body)=>new Promise((res,rej)=>{const d=JSON.stringify(body),q=http.request({host:'127.0.0.1',port,path:p,method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(d)}},r=>{let b='';r.on('data',x=>b+=x);r.on('end',()=>res(JSON.parse(b)))});q.on('error',rej);q.end(d)});
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tpr-desk-')),data=path.join(tmp,'data'),app_=path.join(tmp,'app');
fs.mkdirSync(data);for(const m of ['electron','electron-updater'])fs.mkdirSync(path.join(app_,'node_modules',m),{recursive:true});
fs.copyFileSync(path.join(__dirname,'../../desktop/main.js'),path.join(app_,'main.js'));
fs.symlinkSync(path.join(__dirname,'..'),path.join(app_,'server'),process.platform==='win32'?'junction':'dir');   /* « junction » : Windows n'exige pas de droits administrateur pour ce type de lien */
fs.writeFileSync(path.join(app_,'node_modules/electron/index.js'),`
const EE=require('events');
const g=global.__T=global.__T||{switches:[],reloads:0,dialogs:[],answer:1,psb:0,lock:true,quit:0,focus:0,updater:{checks:0,downloads:0,available:false}};
const app=Object.assign(new EE(),{commandLine:{appendSwitch(k){g.switches.push(k)}},isPackaged:true,getPath:()=>process.env.TPR_TEST_DATA,requestSingleInstanceLock:()=>g.lock,whenReady:()=>Promise.resolve(),quit(){g.quit++},getLoginItemSettings:()=>({openAtLogin:!!g.login}),setLoginItemSettings(o){g.login=!!o.openAtLogin}});
class BW extends EE{constructor(o){super();if(g.win){g.fwin=this;g.fwinOpts=o}else{g.win=this;g.winOpts=o};this.webContents=Object.assign(new EE(),{reload(){g.reloads++}})}loadURL(u){if(this===g.win)g.url=u;else g.furl=u}close(){this.emit('closed')}show(){g.fshow=(g.fshow||0)+1}setAlwaysOnTop(a,l){this.top=[a,l]}setMenuBarVisibility(){}isDestroyed(){return false}focus(){g.focus++}isMinimized(){return false}}
module.exports={desktopCapturer:{getSources:async()=>g.sources||[]},app,BrowserWindow:BW,Menu:{setApplicationMenu(){}},powerSaveBlocker:{start(t){g.psb++;g.psbType=t}},
 dialog:{showMessageBoxSync(w,o){g.dialogs.push(o);return g.answer},showMessageBox:async()=>({response:1}),showErrorBox(){}},
 session:{defaultSession:{setPermissionCheckHandler(f){g.permCheck=f},setPermissionRequestHandler(f){g.permReq=f}}},
 safeStorage:{isEncryptionAvailable:()=>true,encryptString:t=>Buffer.from('CHIFFRE:'+t),decryptString:b=>b.toString().replace('CHIFFRE:','')}};`);
fs.writeFileSync(path.join(app_,'node_modules/electron-updater/index.js'),`
const EE=require('events');const g=global.__T;
const u=Object.assign(new EE(),{autoDownload:true,checkForUpdates:async()=>{g.updater.checks++;if(g.updater.available)u.emit('update-available',{version:'9.9.9'})},downloadUpdate:async()=>{g.updater.downloads++;setImmediate(()=>u.emit('error',new Error('fin simulée')))},quitAndInstall(){}});
module.exports={autoUpdater:u};`);
(async()=>{
  const port=await freePort();process.env.TPR_PORT=String(port);process.env.TPR_TEST_DATA=data;
  global.__T={switches:[],reloads:0,dialogs:[],answer:1,psb:0,lock:true,quit:0,focus:0,updater:{checks:0,downloads:0,available:true}};
  /* on capture les minuteries du programme pour les déclencher à la main */
  const timers=[],realSet=global.setInterval;global.setInterval=(f,ms,...a)=>{timers.push({f,ms});return realSet(f,ms,...a)};
  require(path.join(app_,'main.js'));await wait(700);global.setInterval=realSet;
  const T=global.__T;
  assert(T.win,'fenêtre créée');assert.strictEqual(T.url,'http://localhost:'+port+'/control.html');
  assert.strictEqual(T.psb,1,'anti-veille activé');assert.strictEqual(T.psbType,'prevent-app-suspension');
  /* démarrage avec Windows : la case de la fenêtre règle Windows */
  let au=await get(port,'/api/autostart');assert.deepStrictEqual([au.available,au.on],[true,false],'proposé dans l\'application installée');
  au=await post(port,'/api/autostart',{on:true});assert.strictEqual(au.on,true);assert.strictEqual(T.login,true,'Windows reçoit « ouvrir au démarrage »');
  au=await post(port,'/api/autostart',{on:false});assert.strictEqual(au.on,false);assert.strictEqual(T.login,false);
  /* Aperçu fluide : seule la fenêtre « Projecteur (Aperçu) » d'OBS est donnée à la page */
  T.sources=[{id:'window:1:0',name:'Banque - Navigateur'},{id:'window:2:0',name:'Projecteur fenêtré (Programme)'}];
  assert.strictEqual((await get(port,'/api/projector')).id,'','aucune autre fenêtre n\'est donnée');
  for(const [name,full] of [['Windowed Projector (Preview)',false],['Projecteur plein écran (Aperçu)',true]]){
    T.sources=[{id:'window:9:0',name}];const p=await get(port,'/api/projector');assert.deepStrictEqual([p.id,p.full],['window:9:0',full],name);}
  const upd=require(path.join(app_,'node_modules/electron-updater')).autoUpdater;
  assert.strictEqual(upd.autoDownload,false,'téléchargement automatique désactivé');
  assert.strictEqual(T.updater.downloads,1,'aucun direct : la mise à jour se télécharge');
  const app=require(path.join(app_,'node_modules/electron')).app;
  /* fermeture : sans direct, aucune question */
  let ev={prevented:false,preventDefault(){this.prevented=true}};T.win.emit('close',ev);
  assert.strictEqual(T.dialogs.length,0,'pas de question sans direct');assert(!ev.prevented);
  /* un téléphone en direct */
  const ws=new WebSocket('ws://127.0.0.1:'+port+'/ws');await new Promise(r=>ws.on('open',r));
  ws.send(JSON.stringify({type:'join',role:'publisher',room:'main',id:'t1'}));await wait(200);
  assert.strictEqual((await get(port,'/info')).publishers,1);
  T.answer=0;ev={prevented:false,preventDefault(){this.prevented=true}};T.win.emit('close',ev);
  assert.strictEqual(T.dialogs.length,1,'confirmation demandée pendant un direct');assert(/en direct/.test(T.dialogs[0].message));assert(ev.prevented,'« Continuer le direct » empêche la fermeture');
  T.answer=1;ev={prevented:false,preventDefault(){this.prevented=true}};T.win.emit('close',ev);assert(!ev.prevented,'« Quitter quand même » laisse fermer');
  /* mise à jour : rien ne se télécharge pendant un direct */
  T.updater.downloads=0;const before=T.updater.checks;
  upd.emit('update-available',{version:'9.9.9'});assert.strictEqual(T.updater.downloads,0,'pas de téléchargement pendant un direct');
  const chk=timers.find(t=>t.ms===30*60*1000);assert(chk,'vérification périodique présente');chk.f();await wait(50);
  assert.strictEqual(T.updater.downloads,0,'toujours rien tant que le direct dure');assert.strictEqual(T.updater.checks,before,'pas de vérification pendant un direct');
  ws.close();await wait(200);chk.f();await wait(50);
  assert.strictEqual(T.updater.downloads,1,'le téléchargement reprend dès la fin du direct');
  /* instance unique */
  app.emit('second-instance');assert.strictEqual(T.focus,1,'relancer ramène la fenêtre');
  /* journal d'erreurs : une erreur inattendue est notée, sans couper le programme */
  process.emit('uncaughtException',new Error('boum-test'));await wait(50);
  assert(/boum-test/.test(fs.readFileSync(path.join(data,'tpr-live.log'),'utf8')),'erreur écrite dans le journal');
  /* mots de passe des caméras chiffrés */
  const r=await post(port,'/api/cameras',{name:'Dôme',host:'127.0.0.1',port:9,user:'admin',pass:'motdepasse-secret'});assert(r.ok,JSON.stringify(r));
  const raw=fs.readFileSync(path.join(data,'cameras.json'),'utf8');
  assert(!raw.includes('motdepasse-secret'),'mot de passe absent du fichier');assert(raw.includes('"pass": "enc:'),'mot de passe chiffré');
  const {store}=require('../camera');const cipher={enc:t=>Buffer.from('CHIFFRE:'+t).toString('base64'),dec:b=>Buffer.from(b,'base64').toString().replace('CHIFFRE:','')};
  assert.strictEqual(store(data,cipher).list()[0].pass,'motdepasse-secret','relecture : mot de passe retrouvé');
  assert.strictEqual(store(data,null).list()[0].pass,'','sans la clé : mot de passe vide (jamais le texte chiffré)');
  /* alertes de la fenêtre : jamais ralenties quand elle est réduite ou cachée derrière OBS */
  assert.strictEqual(T.winOpts.webPreferences.backgroundThrottling,false,'la page de contrôle n\'est pas ralentie en arrière-plan');
  for(const s of ['disable-renderer-backgrounding','disable-background-timer-throttling','disable-backgrounding-occluded-windows'])assert(T.switches.includes(s),'option Chromium '+s);
  assert(!('nodeIntegration' in T.winOpts.webPreferences)&&!('contextIsolation' in T.winOpts.webPreferences),'les réglages de sécurité d\'Electron restent ceux par défaut');
  /* plantage de la page de contrôle : elle est rechargée (au plus 5 fois par minute), jamais en cas de sortie normale */
  T.reloads=0;T.win.webContents.emit('render-process-gone',{},{reason:'clean-exit'});await wait(700);assert.strictEqual(T.reloads,0,'sortie normale : pas de rechargement');
  T.win.webContents.emit('render-process-gone',{},{reason:'crashed'});await wait(700);assert.strictEqual(T.reloads,1,'plantage : la page est rechargée');
  for(let i=0;i<8;i++)T.win.webContents.emit('render-process-gone',{},{reason:'oom'});await wait(700);assert.strictEqual(T.reloads,5,'pas de boucle de rechargement (5 par minute au plus)');
  T.win.emit('unresponsive');T.win.emit('responsive');await wait(50);
  const lg=fs.readFileSync(path.join(data,'tpr-live.log'),'utf8');assert(/Fenêtre de contrôle arrêtée \(crashed\)/.test(lg)&&/rechargée/.test(lg)&&/trop de plantages/.test(lg)&&/ne répond plus/.test(lg),'plantages et blocages notés dans le journal');
  /* Studio : la caméra virtuelle d'OBS n'est lisible que par les pages de cette machine ; le reste garde le comportement par défaut */
  assert.strictEqual(T.permCheck(null,'media','http://localhost:'+port),true,'caméra : autorisée pour localhost');
  assert.strictEqual(T.permCheck(null,'media','https://exemple.org'),false,'caméra : refusée pour un site extérieur');
  assert.strictEqual(T.permCheck(null,'notifications','https://exemple.org'),true,'autres permissions : comportement par défaut');
  let pr1,pr2;T.permReq({getURL:()=>'http://localhost:'+port+'/control.html'},'media',v=>pr1=v);T.permReq({getURL:()=>'https://exemple.org/'},'media',v=>pr2=v);
  assert.deepStrictEqual([pr1,pr2],[true,false],'demande de caméra : localhost seulement');
  /* fenêtre flottante du panneau PTZ : toujours au-dessus, déplaçable, fermable par la croix ou par le bouton */
  let fl=await get(port,'/api/float');assert.deepStrictEqual([fl.available,fl.on],[true,false],'proposée dans l\'application installée');
  fl=await post(port,'/api/float',{on:true});assert.strictEqual(fl.on,true);
  assert(T.fwin&&T.fwin!==T.win,'seconde fenêtre créée');assert.strictEqual(T.furl,'http://localhost:'+port+'/control.html?dock=1','elle charge le panneau compact');
  assert.strictEqual(T.fwinOpts.alwaysOnTop,true);assert.deepStrictEqual(T.fwin.top,[true,'screen-saver'],'au-dessus de tout, même d\'une fenêtre en plein écran');
  assert.strictEqual(T.fwinOpts.webPreferences.backgroundThrottling,false);assert(!('frame' in T.fwinOpts),'barre de titre gardée : on la déplace partout et la croix la ferme');
  fl=await post(port,'/api/float',{on:true});assert.strictEqual(T.fshow,1,'seconde demande : la même fenêtre revient devant, pas de doublon');
  T.fwin.emit('closed');fl=await get(port,'/api/float');assert.strictEqual(fl.on,false,'croix : la fenêtre est fermée, le bouton le sait');
  fl=await post(port,'/api/float',{on:true});assert.strictEqual(fl.on,true,'réouverture possible');
  fl=await post(port,'/api/float',{on:false});assert.strictEqual(fl.on,false,'le bouton la ferme');
  /* « Ouvrir le rapport » : seule nouvelle fenêtre permise (avant, toutes étaient refusées et le bouton ne faisait rien) */
  {let h=null;const wc={setWindowOpenHandler(f){h=f},on(){}};app.emit('web-contents-created',{},wc);const o=u=>h({url:u}).action;
    assert.strictEqual(o('http://localhost:'+port+'/rapport.html'),'allow','le rapport s\'ouvre');
    for(const u of['https://exemple.org/rapport.html','http://localhost:'+port+'/control.html','http://localhost:1/rapport.html','file:///rapport.html','','javascript:1'])assert.strictEqual(o(u),'deny','refusé : '+u)}
  /* fermer la fenêtre principale quitte le programme, même si la fenêtre PTZ flottante est ouverte (sinon : plus aucun moyen de retrouver la fenêtre principale) */
  await post(port,'/api/float',{on:true});const qn=T.quit;T.win.emit('closed');assert.strictEqual(T.quit,qn+1,'le programme se ferme avec sa fenêtre principale');
  console.log('OK programme Windows (fermeture, anti-veille, mises à jour, journal, chiffrement, alertes jamais ralenties, rechargement après plantage, fenêtre PTZ flottante)');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
