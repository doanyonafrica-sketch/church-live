const {app,BrowserWindow,dialog,Menu,powerSaveBlocker,safeStorage,session,desktopCapturer}=require('electron');
const fs=require('fs'),path=require('path'),{execFile}=require('child_process');
const {createServer,loadPin}=require('./server/server');
/* Windows n'affiche les notifications d'un programme que si son identifiant est celui de son raccourci (appId de package.json, posé par l'installeur) */
try{if(process.platform==='win32')app.setAppUserModelId('africa.doanyon.churchlive.desktop')}catch{}
let srv,win=null,fwin=null,forceQuit=false;
const PORT=+process.env.TPR_PORT||3000;   /* la règle du pare-feu et les adresses affichées supposent 3000 : ne changer que pour les tests */
const stopServer=()=>{try{srv&&srv.shutdown&&srv.shutdown()}catch{}};
const liveCount=()=>{try{return srv&&srv.liveCount?srv.liveCount():0}catch{return 0}};

/* Journal : un fichier texte (dossier de données de TPR Live, « tpr-live.log ») pour comprendre après coup ce qui s'est passé.
   Une erreur inattendue est notée mais ne coupe plus le direct. */
const logFile=()=>path.join(app.getPath('userData'),'tpr-live.log');
const log=m=>{try{const f=logFile();try{if(fs.statSync(f).size>1e6)fs.renameSync(f,f+'.old')}catch{}fs.appendFileSync(f,new Date().toISOString()+' '+m+'\n')}catch{}};
process.on('uncaughtException',e=>log('Erreur inattendue : '+(e&&e.stack||e)));
process.on('unhandledRejection',e=>log('Promesse rejetée : '+(e&&e.stack||e)));
process.on('exit',stopServer);

/* La fenêtre de contrôle porte TOUTES les alertes (batterie, téléphone muet, OBS sans image, caméra à l'antenne en difficulté…) : elles tournent dans sa page.
   Quand la fenêtre est réduite, ou cachée derrière OBS en plein écran, Chromium ralentit les minuteries de la page (une fois par seconde, puis une fois par minute
   au bout de 5 minutes) : une alerte arriverait avec de longues minutes de retard, alors que c'est justement là qu'on ne regarde pas la fenêtre. On l'en empêche.
   (À poser avant que l'application soit prête.) */
try{for(const s of ['disable-renderer-backgrounding','disable-background-timer-throttling','disable-backgrounding-occluded-windows'])app.commandLine.appendSwitch(s)}catch{}

/* Chiffrement des mots de passe des caméras IP (lié à la session Windows de l'utilisateur) */
const makeCipher=()=>{try{if(safeStorage&&safeStorage.isEncryptionAvailable())return{enc:t=>safeStorage.encryptString(t).toString('base64'),dec:b=>safeStorage.decryptString(Buffer.from(b,'base64'))}}catch(e){log('Chiffrement indisponible : '+e.message)}return null};

/* Autorise les téléphones à joindre le PC (pare-feu Windows). Demandé une seule fois ; Windows réclame l'accord de l'administrateur. */
function firewall(){
  if(process.platform!=='win32'||!app.isPackaged)return;
  const flag=path.join(app.getPath('userData'),'firewall-asked');
  if(fs.existsSync(flag))return;
  execFile('netsh',['advfirewall','firewall','show','rule','name=TPRLive'],{windowsHide:true},err=>{
    if(!err)return;   /* la règle existe déjà */
    try{fs.writeFileSync(flag,'1')}catch{}
    dialog.showMessageBox(win,{type:'question',buttons:['Autoriser','Plus tard'],defaultId:0,cancelId:1,title:'Connexion des téléphones',
      message:'Autoriser les téléphones à se connecter à ce PC ?',
      detail:'Windows va vous demander votre accord une seule fois. Sans cela, les téléphones peuvent ne pas trouver le PC sur certains réseaux Wi-Fi (réseau classé « public »).'})
    .then(r=>{
      if(r.response!==0)return;
      const add="Start-Process netsh -ArgumentList 'advfirewall firewall add rule name=TPRLive dir=in action=allow protocol=TCP localport=3000 profile=any' -Verb RunAs -WindowStyle Hidden -Wait";
      execFile('powershell',['-NoProfile','-Command',add],{windowsHide:true},er=>log('Pare-feu : '+(er?'refusé ou échec ('+er.message+')':'règle ajoutée')));
    }).catch(()=>{});
  });
}

/* Relais intégré : autorise le port du relais (TCP) dans le pare-feu Windows pour les téléphones qui arrivent par Internet.
   Une seule demande par port (Windows réclame l'accord de l'administrateur). Renvoie 'ok', 'declined' ou 'error'. */
function firewallPort(port){
  return new Promise(res=>{
    if(!Number.isInteger(port)||port<1024||port>65535)return res('error');
    const flag=path.join(app.getPath('userData'),'firewall-relay-'+port+'-asked');
    execFile('netsh',['advfirewall','firewall','show','rule','name=TPRLiveRelay'],{windowsHide:true},(err,out)=>{
      if(!err&&new RegExp(':\\s*'+port+'\\s*$','m').test(out||''))return res('ok');   /* la règle existe déjà pour ce port */
      if(fs.existsSync(flag))return res('declined');
      try{fs.writeFileSync(flag,'1')}catch{}
      dialog.showMessageBox(win,{type:'question',buttons:['Autoriser','Plus tard'],defaultId:0,cancelId:1,title:'Téléphones en Internet',
        message:'Autoriser les téléphones en Internet à joindre le relais de ce PC ?',
        detail:'Windows va vous demander votre accord une seule fois (port '+port+'). Sans cela, le pare-feu peut bloquer les téléphones qui arrivent par Internet.'})
      .then(r=>{
        if(r.response!==0)return res('declined');
        const cmd="Start-Process cmd -ArgumentList '/c netsh advfirewall firewall delete rule name=TPRLiveRelay & netsh advfirewall firewall add rule name=TPRLiveRelay dir=in action=allow protocol=TCP localport="+port+" profile=any' -Verb RunAs -WindowStyle Hidden -Wait";
        execFile('powershell',['-NoProfile','-Command',cmd],{windowsHide:true},er=>{log('Pare-feu du relais : '+(er?'refusé ou échec ('+er.message+')':'règle ajoutée (port '+port+')'));res(er?'error':'ok')});
      }).catch(()=>res('error'))})})}

/* Mode natif (essai) : autorise le port SRT (UDP) du serveur vidéo pour les téléphones du Wi-Fi. Même principe que le relais : une seule demande par port.
   Renvoie 'ok', 'declined' ou 'error'. */
function firewallNative(port){
  return new Promise(res=>{
    if(!Number.isInteger(port)||port<1024||port>65535)return res('error');
    const flag=path.join(app.getPath('userData'),'firewall-native-'+port+'-asked');
    execFile('netsh',['advfirewall','firewall','show','rule','name=TPRLiveNative'],{windowsHide:true},(err,out)=>{
      if(!err&&new RegExp(':\\s*'+port+'\\s*$','m').test(out||''))return res('ok');   /* la règle existe déjà pour ce port */
      if(fs.existsSync(flag))return res('declined');
      try{fs.writeFileSync(flag,'1')}catch{}
      dialog.showMessageBox(win,{type:'question',buttons:['Autoriser','Plus tard'],defaultId:0,cancelId:1,title:'Mode natif',
        message:'Autoriser les téléphones à envoyer l\'image en mode natif ?',
        detail:'Windows va vous demander votre accord une seule fois (port '+port+', UDP). Sans cela, le pare-feu peut bloquer l\'image des téléphones.'})
      .then(r=>{
        if(r.response!==0)return res('declined');
        const cmd="Start-Process cmd -ArgumentList '/c netsh advfirewall firewall delete rule name=TPRLiveNative & netsh advfirewall firewall add rule name=TPRLiveNative dir=in action=allow protocol=UDP localport="+port+" profile=any' -Verb RunAs -WindowStyle Hidden -Wait";
        execFile('powershell',['-NoProfile','-Command',cmd],{windowsHide:true},er=>{log('Pare-feu du mode natif : '+(er?'refusé ou échec ('+er.message+')':'règle ajoutée (port '+port+', UDP)'));res(er?'error':'ok')});
      }).catch(()=>res('error'))})})}

/* Mises à jour : jamais pendant un direct (le téléchargement prendrait de la bande passante à l'image) */
function updates(){
  const {autoUpdater}=require('electron-updater');
  autoUpdater.autoDownload=false;
  let pending=false,downloading=false,ready=null,asked=false;
  const download=()=>{
    if(!pending||downloading||ready||liveCount()>0)return;
    pending=false;downloading=true;
    autoUpdater.downloadUpdate().catch(e=>{downloading=false;log('Téléchargement de la mise à jour : '+(e&&e.message))});
  };
  autoUpdater.on('update-available',()=>{pending=true;download()});
  autoUpdater.on('update-downloaded',i=>{downloading=false;ready=i});
  autoUpdater.on('error',e=>{downloading=false;log('Mise à jour : '+(e&&e.message))});
  /* La fenêtre « redémarrer » n'apparaît que lorsqu'aucun téléphone n'est en direct */
  const offer=()=>{
    if(!ready||asked||liveCount()>0||!win||win.isDestroyed())return;
    asked=true;
    dialog.showMessageBox(win,{type:'info',buttons:['Redémarrer maintenant','Plus tard'],defaultId:1,cancelId:1,
      title:'Mise à jour',message:'La version '+ready.version+' est prête.',detail:'Redémarrez TPR Live pour l\'installer. Ne le faites pas pendant un direct.'})
    .then(r=>{if(r.response===0){forceQuit=true;stopServer();autoUpdater.quitAndInstall()}else setTimeout(()=>{asked=false},60*60*1000)}).catch(()=>{asked=false});
  };
  const chk=()=>{
    if(ready||downloading)return;
    if(pending)return download();
    if(liveCount()===0)autoUpdater.checkForUpdates().catch(()=>{});
  };
  chk();setInterval(chk,30*60*1000);setInterval(offer,60*1000);
}

/* Fenêtre flottante du panneau PTZ : une petite fenêtre toujours au-dessus de tout (OBS compris), qu'on déplace où on veut sur l'écran.
   Elle ne disparaît que si on la ferme (croix) ou avec le bouton de la fenêtre de contrôle. */
const floatOn=()=>!!(fwin&&!fwin.isDestroyed());
function floatSet(on){
  if(!on){if(floatOn())fwin.close();return}
  if(floatOn()){try{fwin.show();fwin.focus()}catch{}return}
  const w=fwin=new BrowserWindow({width:360,height:540,minWidth:300,minHeight:330,alwaysOnTop:true,backgroundColor:'#041a1f',autoHideMenuBar:true,title:'TPR PTZ',icon:path.join(__dirname,'build','icon.png'),
    webPreferences:{backgroundThrottling:false}});
  try{w.setAlwaysOnTop(true,'screen-saver')}catch{}   /* au-dessus même d'une fenêtre en plein écran */
  try{w.setMenuBarVisibility(false)}catch{}
  w.loadURL('http://localhost:'+PORT+'/control.html?dock=1');
  try{w.webContents.on('render-process-gone',(e,d)=>{if(d&&d.reason==='clean-exit')return;log('Fenêtre PTZ arrêtée ('+(d&&d.reason||'inconnu')+')');setTimeout(()=>{try{if(!w.isDestroyed())w.webContents.reload()}catch{}},500)})}catch{}
  w.on('closed',()=>{if(fwin===w)fwin=null});
}

/* Aperçu fluide du Studio : on cherche la fenêtre « Projecteur (Aperçu) » ouverte par OBS (titre en anglais, français, espagnol ou allemand).
   Seule cette fenêtre peut être donnée à la page : jamais un écran entier ni une autre application. */
const PROJ_RE=/(projector|projecteur|proyector|projektor)/i,PREV_RE=/(preview|aper[çc]u|pr[ée]visualisation|vista previa|vorschau)/i;
async function findProjector(){
  const list=await desktopCapturer.getSources({types:['window'],thumbnailSize:{width:0,height:0}});
  const w=list.find(x=>PROJ_RE.test(x.name)&&PREV_RE.test(x.name));
  return w?{id:w.id,full:/(full ?screen|plein [ée]cran|pantalla completa|vollbild)/i.test(w.name)}:null;
}

/* Onglet Studio : la page lit la « caméra virtuelle » d'OBS pour afficher le Programme en vraie vidéo.
   La permission caméra n'est accordée qu'aux pages de cette machine (localhost) ; tout le reste garde le comportement par défaut. */
function allowLocalMedia(){
  try{
    const s=session&&session.defaultSession;if(!s)return;
    const local=u=>{try{const h=new URL(u).hostname;return h==='localhost'||h==='127.0.0.1'}catch{return false}};
    s.setPermissionCheckHandler((wc,perm,origin)=>perm==='media'?local(origin):true);
    s.setPermissionRequestHandler((wc,perm,cb)=>cb(perm==='media'?local(wc&&wc.getURL?wc.getURL():''):true));
  }catch(e){log('Permission caméra : '+e.message)}
}

function start(){
  allowLocalMedia();
  /* Empêche Windows de se mettre en veille pendant que TPR Live tourne */
  try{powerSaveBlocker.start('prevent-app-suspension')}catch(e){log('Anti-veille indisponible : '+e.message)}
  /* Après une restauration : on écrit la mémoire de la fenêtre sur le disque, puis on relance */
  const relaunch=()=>{try{session.defaultSession.flushStorageData()}catch{}setTimeout(()=>{forceQuit=true;stopServer();app.relaunch();app.quit()},700)};
  srv=createServer({relaunch,onFlash:()=>{try{if(win&&!win.isDestroyed()&&typeof win.flashFrame==='function'&&!(win.isFocused&&win.isFocused()))win.flashFrame(true)}catch{}},dataDir:app.getPath('userData'),floatWin:{get:floatOn,set:floatSet},projector:desktopCapturer?{find:findProjector}:undefined,pin:loadPin(app.getPath('userData')),cipher:makeCipher(),firewall:process.platform==='win32'&&app.isPackaged?firewallPort:undefined,firewallNative:process.platform==='win32'&&app.isPackaged?firewallNative:undefined,nativeOpts:app.isPackaged&&process.resourcesPath?{binary:path.join(process.resourcesPath,'mediamtx','mediamtx.exe')}:undefined,autostart:app.isPackaged?{get:()=>{try{return !!app.getLoginItemSettings().openAtLogin}catch{return false}},set:on=>{try{app.setLoginItemSettings({openAtLogin:!!on})}catch(e){log('Démarrage avec Windows : '+e.message)}}}:undefined});
  srv.on('error',e=>{log('Serveur : '+e.message);dialog.showErrorBox('TPR Live','Impossible de démarrer le serveur (port 3000 déjà utilisé ?) : '+e.message);app.quit()});
  srv.listen(PORT,'0.0.0.0',()=>{
    Menu.setApplicationMenu(null);
    win=new BrowserWindow({width:1000,height:820,minWidth:720,minHeight:560,backgroundColor:'#140d12',autoHideMenuBar:true,title:'TPR Live',icon:path.join(__dirname,'build','icon.png'),
      webPreferences:{backgroundThrottling:false}});   /* les alertes de la page ne doivent jamais être ralenties (voir plus haut) */
    win.loadURL('http://localhost:'+PORT+'/control.html');
    /* Si la page de contrôle plante (mémoire, pilote graphique), toutes les alertes s'arrêtent sans rien dire et la fenêtre reste figée sur d'anciens chiffres : on la recharge.
       Au plus 5 rechargements par minute, pour ne pas tourner en boucle si le plantage revient aussitôt. */
    {const wc=win.webContents;let reloads=[];
      if(wc&&typeof wc.on==='function')wc.on('render-process-gone',(e,d)=>{
        const why=d&&d.reason||'inconnu';log('Fenêtre de contrôle arrêtée ('+why+')');
        if(why==='clean-exit')return;
        const now=Date.now();reloads=reloads.filter(t=>now-t<60000);
        if(reloads.length>=5){log('Rechargement abandonné : trop de plantages en une minute');return}
        reloads.push(now);
        setTimeout(()=>{try{if(win&&!win.isDestroyed()){wc.reload();log('Fenêtre de contrôle rechargée')}}catch(er){log('Rechargement impossible : '+(er&&er.message))}},500)});}
    win.on('unresponsive',()=>log('La fenêtre de contrôle ne répond plus'));
    win.on('responsive',()=>log('La fenêtre de contrôle répond de nouveau'));
    /* Fermer la fenêtre coupe l'image dans OBS : on demande confirmation tant qu'un téléphone est en direct */
    win.on('close',e=>{
      if(forceQuit)return;
      const n=liveCount();
      if(n>0){
        const r=dialog.showMessageBoxSync(win,{type:'warning',buttons:['Continuer le direct','Quitter quand même'],defaultId:0,cancelId:0,title:'Direct en cours',
          message:n+(n>1?' téléphones sont':' téléphone est')+' en direct.',detail:'Fermer TPR Live coupe immédiatement l\'image dans OBS.'});
        if(r===0)e.preventDefault();
      }
    });
    win.on('focus',()=>{try{win.flashFrame&&win.flashFrame(false)}catch{}});   /* l'alerte a été vue : la barre des tâches arrête de clignoter */
    /* Fermer la fenêtre principale quitte TPR Live (c'est ce qu'annonce la question ci-dessus). Sans cela, la fenêtre PTZ flottante gardait le programme ouvert, sans aucun moyen de retrouver la fenêtre principale. */
    win.on('closed',()=>{win=null;app.quit()});
    if(app.isPackaged){try{updates()}catch(e){log('Mises à jour indisponibles : '+e.message)}firewall()}
  });
}

/* Une seule copie de TPR Live à la fois : relancer le programme ramène simplement la fenêtre au premier plan */
if(!app.requestSingleInstanceLock()){app.quit()}
else{
  /* Les fenêtres de TPR Live n'affichent que les pages de ce PC : aucune navigation ailleurs, et une seule nouvelle fenêtre possible, le rapport du direct (bouton « Ouvrir le rapport ») */
  const reportUrl=u=>{try{const x=new URL(u);return x.origin==='http://localhost:'+PORT&&x.pathname==='/rapport.html'}catch{return false}};
  app.on('web-contents-created',(e,wc)=>{
    try{wc.setWindowOpenHandler(({url})=>reportUrl(url)?{action:'allow',overrideBrowserWindowOptions:{width:900,height:760,backgroundColor:'#0e2a2d',autoHideMenuBar:true,title:'TPR Live - Rapport du direct',icon:path.join(__dirname,'build','icon.png')}}:{action:'deny'});
      wc.on('will-navigate',(ev,url)=>{let h='';try{h=new URL(url).host}catch{}if(h!=='localhost:'+PORT)ev.preventDefault()})}catch(er){log('Protection des fenêtres : '+er.message)}});
  app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus()}});
  app.whenReady().then(start);
}
app.on('before-quit',stopServer);
app.on('will-quit',stopServer);
app.on('quit',stopServer);
app.on('window-all-closed',()=>app.quit());
