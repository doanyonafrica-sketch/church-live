/* Vue simple de la fenêtre du PC : un état et une phrase claire par caméra */
const assert=require('assert'),fs=require('fs'),vm=require('vm'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'../public/control.html'),'utf8');
const slice=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);assert(i>=0&&j>i,'repère introuvable : '+a);return html.slice(i,j)};
const ctx=vm.runInContext(slice('const hq=','function statHtml(')+';({hq,conn,verdict,lowBat,testHtml,wifiAlert,verInfo})',vm.createContext({}));

/* définition en mots */
assert.strictEqual(ctx.hq('1920×1080'),'Full HD 1080p');assert.strictEqual(ctx.hq('1280×720'),'HD 720p');assert.strictEqual(ctx.hq('854×480'),'480p');assert.strictEqual(ctx.hq(''),'—');

/* connexion : le pire des trois critères (Wi-Fi, pertes, latence) décide */
assert.strictEqual(ctx.conn({rssi:-50,loss:0,rtt:10})[0],'Excellente');
assert.strictEqual(ctx.conn({rssi:-65,loss:0,rtt:10})[0],'Bonne');
assert.strictEqual(ctx.conn({rssi:-75,loss:0,rtt:10})[0],'Moyenne');
assert.strictEqual(ctx.conn({rssi:-85,loss:0,rtt:10})[0],'Mauvaise');
assert.strictEqual(ctx.conn({rssi:null,loss:0,rtt:10})[0],'Excellente','en USB (sans Wi-Fi) : on juge sur le réseau');
assert.strictEqual(ctx.conn({rssi:-50,loss:5,rtt:10})[0],'Mauvaise','beaucoup de pertes : mauvaise même avec un bon signal');
assert.strictEqual(ctx.conn({rssi:-50,loss:0,rtt:200})[0],'Mauvaise');
assert.strictEqual(ctx.conn({rssi:-50,loss:2,rtt:10})[0],'Moyenne');

/* état et phrase */
const v=(x,st,vs)=>ctx.verdict(x,st,vs);
let r=v({viewer:false},null,null);assert(r.lv===''&&/OBS/.test(r.t)&&/Ajoutez/.test(r.d),'téléphone prêt, OBS absent');
r=v({viewer:true},null,null);assert(r.lv===''&&/Connexion/.test(r.t),'connexion en cours');
r=v({viewer:true},{level:'ok'},{dropped:0,lost:0});assert(r.lv==='ok'&&r.t==='Tout va bien','tout va bien');
r=v({viewer:true},{level:'ok'},{dropped:2,lost:0});assert(r.lv==='warn'&&/OBS perd/.test(r.d),'OBS perd des images');
r=v({viewer:true},{level:'warn',diag:'Batterie faible (15 %).'},null);assert(r.lv==='warn'&&/Batterie/.test(r.d),'le conseil du téléphone est repris');
r=v({viewer:true},{level:'bad',diag:'Le réseau est instable.'},null);assert(r.lv==='bad'&&r.t==='Problème'&&/réseau/.test(r.d));
r=v({viewer:false},{level:'ok'},null);assert(/OBS n'est pas connecté/.test(r.d),'on signale qu\'OBS n\'est pas branché sur cette caméra');
/* alerte batterie en haut de la fenêtre */
const rm=(room,b,ch,age)=>({room,stats:{battery:b,charging:ch,age:age==null?1000:age}});
assert.strictEqual(ctx.lowBat([rm('main',80,false),rm('cam2',50,false)]),null,'batteries correctes : pas d\'alerte');
assert.strictEqual(ctx.lowBat([rm('main',12,true)]),null,'faible mais en charge : pas d\'alerte');
assert.strictEqual(ctx.lowBat([rm('main',12,false,9000)]),null,'mesure trop ancienne : pas d\'alerte');
let lb=ctx.lowBat([rm('main',24,false),rm('cam2',80,false)]);assert(lb&&lb.cls===''&&/Caméra 1 \(24 %\)/.test(lb.html)&&!/Caméra 2/.test(lb.html),'alerte orange pour la caméra 1 seulement');
lb=ctx.lowBat([rm('main',24,false),rm('cam3',9,undefined)]);assert(lb.cls==='bad'&&/Caméra 3 \(9 %\)/.test(lb.html),'rouge sous 15 %, et un téléphone qui ne dit pas s\'il est branché est traité comme non branché');
lb=ctx.lowBat([rm('<b>x</b>',10,false)]);assert(!/<b>/.test(lb.html),'le nom de la caméra ne peut pas injecter de HTML');
/* test d'aptitude : boutons, progression, verdict */
assert.strictEqual(ctx.testHtml(null,{room:'main',publisher:false}),'','pas de téléphone, pas de test proposé');
let th=ctx.testHtml(null,{room:'main',publisher:true});assert(/data-test="start"/.test(th)&&/data-room="main"/.test(th)&&/Test rapide \(5 min\)/.test(th)&&/data-min="10"/.test(th)&&/Test complet \(10 min\)/.test(th),'boutons de démarrage (5 et 10 minutes)');
th=ctx.testHtml({running:true,elapsed:125000,dur:300000,drops:1},{room:'cam2',publisher:true});assert(/2:05 \/ 5:00/.test(th)&&/width:42%/.test(th)&&/data-test="stop"/.test(th)&&/1 coupure/.test(th),'progression et arrêt');
th=ctx.testHtml({running:false,result:{verdict:'non',title:'Non apte au direct',scope:'Testé en 720p. ',device:'moto g pure',checks:[{status:'fail',name:'Fluidité',detail:'12 images/s'},{status:'ok',name:'Pertes',detail:'0 %'}],advice:['Baissez la qualité.']}},{room:'cam2',publisher:true});
assert(/tv non/.test(th)&&/Non apte au direct/.test(th)&&/✗ <b>Fluidité/.test(th)&&/✓ <b>Pertes/.test(th)&&/Baissez la qualité/.test(th)&&/Refaire \(5 min\)/.test(th)&&/Refaire \(10 min\)/.test(th),'carte du verdict');
th=ctx.testHtml({running:false,result:{verdict:'non',title:'Non apte au direct',checks:[],advice:[],cause:{kind:'wifi24',title:'Cause probable : le Wi-Fi 2,4 GHz',why:['bande 2,4 GHz (100 % du temps)','latence typique 480 ms'],proof:'Preuve à faire : refaites le test sur le 5 GHz.'}}},{room:'cam2',publisher:true});
assert(/class="cause wifi24"/.test(th)&&/Cause probable : le Wi-Fi 2,4 GHz/.test(th)&&/bande 2,4 GHz/.test(th)&&/Preuve à faire/.test(th),'cause probable affichée avec ses preuves');
th=ctx.testHtml({running:false,result:{verdict:'insuffisant',title:'Test trop court',checks:[],advice:['Relancez.'],cause:{kind:'insuffisant',title:'Test trop court : pas de conclusion possible',why:[],proof:''}}},{room:'cam2',publisher:true});
assert(!/class="cause/.test(th),'test trop court : pas de cadre « cause »');
th=ctx.testHtml({running:false,result:{verdict:'apte',title:'<img src=x onerror=alert(1)>',checks:[],advice:[],cause:{kind:'ok',title:'<script>x</script>',why:['<b>y</b>'],proof:''}}},{room:'<b>x</b>',publisher:true});assert(!/<img|<b>x|<script>|<b>y/.test(th),'aucune injection de HTML');
/* alerte Wi-Fi 2,4 GHz : bouton « Prévenir le téléphone » */
const wr=(room,w)=>({room,wifi:w});
assert.strictEqual(ctx.wifiAlert([wr('main',{band:'5',trouble:false}),wr('cam2',null)]),null,'pas de problème, pas d\'alerte');
let wa=ctx.wifiAlert([wr('main',{band:'5',trouble:false}),wr('cam2',{band:'2,4',ssid:'Eglise-2G',trouble:true})]);
assert(wa&&wa.rooms.length===1&&wa.rooms[0]==='cam2'&&/Caméra 2/.test(wa.html)&&/Eglise-2G/.test(wa.html)&&/data-notice="cam2"/.test(wa.html)&&/Prévenir le téléphone/.test(wa.html)&&/Android ne permet pas/.test(wa.html),'alerte pour la caméra 2 avec son bouton');
wa=ctx.wifiAlert([wr('main',{band:'2,4',trouble:true,noticed:Date.now()})]);assert(/Caméra 1/.test(wa.html)&&/Prévenir à nouveau/.test(wa.html)&&/demande envoyée à \d\d:\d\d/.test(wa.html),'demande déjà envoyée : heure et nouveau bouton');
wa=ctx.wifiAlert([wr('cam3',{band:null,trouble:true,guess:true})]);assert(/probablement le 2,4 GHz/.test(wa.html),'bande déduite signalée');
wa=ctx.wifiAlert([wr('<b>x</b>',{trouble:true,ssid:'<img src=x onerror=alert(1)>'})]);assert(!/<img|<b>x/.test(wa.html),'aucune injection de HTML');

/* alerte « téléphone muet » : relié, OBS relié, mais plus aucune mesure depuis 20 s (application masquée) ; elle ne se déclenche qu'une fois par épisode */
{const calls=[],sb=vm.createContext({W:{},WAS:{},HADV:{},AUTO:{},BAT:{},SESS:{on:false,gone:new Set(),was:new Set(),bat:{},gap:0,drops:0,t0:0},camName:r=>'Caméra '+r,dur:x=>String(x),Date,
    notify:(t,b,tag,crit)=>{calls.push({t,b,tag,crit});return true}});
  vm.runInContext(slice('function watch(',"function alerts(rs){")+slice('function alerts(rs){',"{const c=$('notifon')")+';this.alerts=alerts;',sb);
  const cam=(age,viewer=true)=>[{room:'main',publisher:true,viewer,onair:true,stats:{age,battery:80,level:'ok'}}],mute=()=>calls.filter(c=>c.tag==='mutemain');
  sb.alerts(cam(3000));assert.strictEqual(mute().length,0,'mesures fraîches : aucune alerte');
  sb.alerts(cam(25000,false));assert.strictEqual(mute().length,0,'sans OBS le téléphone n\'envoie rien : ce n\'est pas une panne');
  sb.alerts(cam(25000));assert.strictEqual(mute().length,1,'muet depuis 25 s : une alerte');assert(/ne répond plus/.test(mute()[0].t)&&mute()[0].crit===true,'alerte critique');
  assert(/arrière-plan/.test(mute()[0].b)&&/25 s/.test(mute()[0].b),'le message dit la durée et la cause probable');
  sb.alerts(cam(60000));assert.strictEqual(mute().length,1,'une seule alerte par épisode');
  sb.alerts(cam(2000));assert.strictEqual(mute().length,2,'les mesures reviennent : message de retour');assert(/répond de nouveau/.test(mute()[1].t));
}

/* version de l'application d'un téléphone, comparée à celle du PC (détails techniques) */
{const vi=ctx.verInfo;
  assert(vi('1.3.9','1.4.0').c==='warn2'&&/la 1\.4\.0 est disponible/.test(vi('1.3.9','1.4.0').t),'application en retard : en orange, avec la version disponible');
  assert.strictEqual(JSON.stringify(vi('1.4.0','1.4.0')),'{"t":"1.4.0","c":""}');
  assert(vi('1.9.0','1.10.0').c==='warn2','1.9.0 est plus ancienne que 1.10.0 (nombres, pas lettres)');
  assert(vi('1.10.0','1.9.0').c===''&&/plus récente/.test(vi('1.10.0','1.9.0').t),'téléphone plus récent que le PC : pas d\'alarme');
  assert(vi('dev','1.4.0').c===''&&/développement/.test(vi('dev','1.4.0').t));
  assert(vi('','1.4.0').c==='warn2'&&/Ancienne version/.test(vi('','1.4.0').t),'très ancienne application : aucun numéro');
  assert.strictEqual(JSON.stringify(vi('1.4.0','')),'{"t":"1.4.0","c":""}','PC sans version de référence : pas de comparaison');}

/* alertes à l'antenne, chargeur et serveur muet : horloge simulée, une seule alerte par épisode */
{const calls=[],clk={t:1e12},els={},cls={};
  const sb=vm.createContext({W:{},WAS:{},HADV:{},AUTO:{},BAT:{},SESS:{on:false,gone:new Set(),was:new Set(),bat:{},gap:0,drops:0,t0:0},camName:r=>'Caméra '+r,dur:x=>Math.round(x/60000)+' min',Date:{now:()=>clk.t},
    $:id=>els[id]||(els[id]={hidden:true,innerHTML:'',className:'',textContent:''}),document:{body:{classList:{toggle:(c,on)=>{cls[c]=!!on}}}},
    notify:(t,b,tag,crit)=>{calls.push({t,b,tag,crit});return true}});
  vm.runInContext(slice('function watch(',"function alerts(rs){")+slice('function alerts(rs){',"{const c=$('notifon')")+slice('const SRV=','async function r(){')+';this.alerts=alerts;this.srvCheck=srvCheck;',sb);
  const by=tag=>calls.filter(c=>c.tag===tag),adv=ms=>{clk.t+=ms},
    st=(o={})=>({age:1000,battery:80,charging:true,level:'ok',fps:30,...o}),
    cam=(room,o={})=>({room,publisher:true,viewer:true,onair:false,stats:st(),vstats:{age:1000,fps:30},...o});
  /* problème d'une caméra à l'antenne : on dit « à l'antenne » et on propose la caméra de remplacement */
  let rs=[cam('main',{onair:true,stats:st({level:'bad',diag:'Le réseau est instable.'})}),cam('cam2',{stats:st({fps:29})})];
  sb.alerts(rs);adv(11000);sb.alerts(rs);
  assert.strictEqual(by('badmain').length,1);assert(/à l'antenne/.test(by('badmain')[0].t)&&/Le réseau est instable/.test(by('badmain')[0].b)&&/Caméra cam2 est prête \(29 images\/s\)/.test(by('badmain')[0].b),'caméra de remplacement proposée');
  rs=[cam('cam3',{onair:true,stats:st({level:'bad',diag:'Panne.'})}),cam('cam4',{viewer:false}),cam('cam5',{stats:st({level:'warn'})}),cam('cam6',{stats:st({fps:20})}),cam('cam7',{stats:st({battery:9,charging:false})})];
  sb.alerts(rs);adv(11000);sb.alerts(rs);
  assert(!/prête/.test(by('badcam3')[0].b),'pas de remplaçante : sans OBS, en difficulté, trop lente ou batterie vide, une caméra n\'est pas proposée');
  /* caméra à l'antenne jugée « non apte » : une alerte par passage à l'antenne */
  const R={verdict:'non',title:'Non apte au direct',advice:['Passez en 5 GHz.']};
  rs=[cam('main',{onair:false,auto:{result:R}})];sb.alerts(rs);adv(5000);sb.alerts(rs);assert.strictEqual(by('unfitmain').length,0,'pas à l\'antenne : rien à dire');
  rs=[cam('main',{onair:true,auto:{result:R}})];sb.alerts(rs);adv(2000);sb.alerts(rs);assert.strictEqual(by('unfitmain').length,0,'moins de 3 s : on attend');
  adv(2000);sb.alerts(rs);adv(60000);sb.alerts(rs);assert.strictEqual(by('unfitmain').length,1,'une seule alerte');assert(/à l'antenne, mais jugée non apte/.test(by('unfitmain')[0].t)&&/Non apte au direct/.test(by('unfitmain')[0].b)&&/Passez en 5 GHz/.test(by('unfitmain')[0].b)&&by('unfitmain')[0].crit===false);
  rs=[cam('main',{onair:true,auto:{result:{verdict:'apte',title:'Apte',advice:[]}}})];sb.alerts(rs);adv(9000);sb.alerts(rs);assert.strictEqual(by('unfitmain').length,1,'un téléphone apte ne déclenche rien');
  rs=[cam('main',{onair:true,test:{result:{verdict:'apte',title:'Apte',advice:[]}},auto:{result:R}})];sb.alerts(rs);adv(9000);sb.alerts(rs);assert.strictEqual(by('unfitmain').length,1,'le test complet l\'emporte sur le contrôle automatique');
  /* image saccadée à l'antenne vue d'OBS (le téléphone, lui, croit que tout va bien) */
  rs=[cam('main',{onair:true,vstats:{age:1000,fps:12}}),cam('cam2')];sb.alerts(rs);adv(7000);sb.alerts(rs);assert.strictEqual(by('chopmain').length,0,'moins de 8 s : on attend');
  adv(2000);sb.alerts(rs);adv(30000);sb.alerts(rs);assert.strictEqual(by('chopmain').length,1,'une seule alerte');
  assert(/image saccadée sur Caméra main \(à l'antenne\)/.test(by('chopmain')[0].t)&&/12 images par seconde/.test(by('chopmain')[0].b)&&/téléphone en envoie 30/.test(by('chopmain')[0].b)&&/Caméra cam2 est prête/.test(by('chopmain')[0].b)&&by('chopmain')[0].crit===true);
  rs=[cam('main',{onair:true,vstats:{age:1000,fps:30}})];sb.alerts(rs);assert(/fluide de nouveau/.test(by('chopmain')[1].t),'retour à la normale annoncé');
  rs=[cam('cam9',{onair:true,vstats:{age:1000,fps:12},stats:st({level:'bad',diag:'x'})})];sb.alerts(rs);adv(9000);sb.alerts(rs);assert.strictEqual(by('chopcam9').length,0,'téléphone déjà en difficulté : l\'alerte « problème » s\'en charge');
  rs=[cam('cam8',{onair:false,vstats:{age:1000,fps:12}})];sb.alerts(rs);adv(9000);sb.alerts(rs);assert.strictEqual(by('chopcam8').length,0,'pas à l\'antenne : rien à dire');
  rs=[cam('cam8',{onair:true,vstats:{age:1000,fps:0}})];sb.alerts(rs);adv(9000);sb.alerts(rs);assert.strictEqual(by('chopcam8').length,0,'0 image/s = image figée : autre alerte, pas « saccadée »');
  /* téléphone branché dont la batterie baisse quand même : chargeur trop faible (la fenêtre appelle alerts() chaque seconde : ici toutes les 5 s) */
  const ch=(b,o={})=>[cam('main',{stats:st({battery:b,charging:true,...o})})],run=(rs,ms)=>{for(let k=0;k<ms/5000;k++){adv(5000);sb.alerts(rs)}},
    unplug=()=>run([cam('main',{stats:st({battery:40,charging:false})})],5000),min=m=>m*60000;
  run(ch(60),5000);run(ch(59),min(9));assert.strictEqual(by('chgmain').length,0,'1 point perdu en 9 minutes : pas d\'alerte');
  run(ch(57),min(1));assert.strictEqual(by('chgmain').length,1,'3 points perdus en plus de 8 minutes, branché : alerte');
  assert(/branchée, mais sa batterie baisse/.test(by('chgmain')[0].t)&&/60 % puis 57 %/.test(by('chgmain')[0].b)&&/ 9 min/.test(by('chgmain')[0].b)&&/2 A/.test(by('chgmain')[0].b)&&by('chgmain')[0].crit===false);
  run(ch(55),min(1));assert.strictEqual(by('chgmain').length,1,'une seule alerte par branchement');
  unplug();run(ch(50),5000);run(ch(46),min(9));assert.strictEqual(by('chgmain').length,2,'débranché puis rebranché : nouvelle mesure, nouvelle alerte');assert.strictEqual(by('chgmain')[1].crit,false);
  unplug();run(ch(15),5000);run(ch(11),min(9));assert.strictEqual(by('chgmain').length,3);assert.strictEqual(by('chgmain')[2].crit,true,'sous 20 % : alerte critique');
  unplug();run(ch(60),5000);run(ch(65),min(9));run(ch(75),min(9));assert.strictEqual(by('chgmain').length,3,'batterie qui monte : le chargeur fonctionne');
  unplug();run(ch(99),5000);run(ch(95),min(9));assert.strictEqual(by('chgmain').length,3,'téléphone plein : les petites baisses de fin de charge ne comptent pas');
  unplug();run(ch(70),5000);run([cam('main',{stats:st({battery:60,charging:undefined})})],min(9));assert.strictEqual(by('chgmain').length,3,'branchement inconnu : on ne conclut pas');
  unplug();run(ch(70),min(9));adv(80000);sb.alerts(ch(60));assert.strictEqual(by('chgmain').length,3,'téléphone parti puis revenu : la mesure repart de zéro');
  unplug();run(ch(70),5000);run([cam('main',{publisher:false,stats:st({battery:60,charging:true})})],min(9));assert.strictEqual(by('chgmain').length,3,'téléphone déconnecté : aucune mesure');
  /* le serveur du PC ne répond plus : alerte au bout de 5 s, retour annoncé, et aucune accusation si c'est la fenêtre qui était suspendue (PC en veille) */
  const before=calls.length,srv=()=>calls.slice(before).filter(c=>c.tag==='srv');
  sb.srvCheck(clk.t,true);adv(3000);sb.srvCheck(clk.t,false);assert.strictEqual(srv().length,0,'3 s sans réponse : trop tôt');assert.strictEqual(cls.srvdown,false);assert.strictEqual(els.srvalert.hidden,true);
  adv(2500);sb.srvCheck(clk.t,false);assert.strictEqual(srv().length,1,'5 s sans réponse : alerte');assert(/ne répond plus/.test(srv()[0].t)&&srv()[0].crit===true&&/relancez TPR Live/.test(srv()[0].b));
  assert.strictEqual(cls.srvdown,true);assert.strictEqual(els.srvalert.hidden,false);assert(/ne répond plus/.test(els.srvalert.innerHTML));assert.strictEqual(els.banner.className,'down');assert(/ne répond plus/.test(els.bt.textContent));
  for(let k=0;k<21;k++){adv(1000);sb.srvCheck(clk.t,false)}assert.strictEqual(srv().length,1,'une seule alerte par panne');assert(/2[5-9] s/.test(els.srvalert.innerHTML),'la durée est mise à jour dans le bandeau');
  adv(500);sb.srvCheck(clk.t,true);assert.strictEqual(srv().length,2,'réponse revenue : message de retour');assert(/répond de nouveau/.test(srv()[1].t));assert.strictEqual(cls.srvdown,false);assert.strictEqual(els.srvalert.hidden,true);
  adv(10*60000);sb.srvCheck(clk.t,false);assert.strictEqual(srv().length,2,'fenêtre réveillée après une longue suspension : on essaie avant d\'accuser le serveur');assert.strictEqual(cls.srvdown,false);
}


/* Internet (relais) en mots simples : un message, au plus une action */
{const hs=vm.runInContext(slice('function hubSummary(','let HS=null;')+';hubSummary',vm.createContext({})),S=j=>JSON.parse(JSON.stringify(hs(j)));
  const own={configured:true,own:8080,state:'connected',phones:0};
  let r=S({configured:false});assert(r.lvl==='off'&&r.act==='on'&&r.label==='Activer Internet'&&!r.ready&&/Wi-Fi/.test(r.d),'désactivé : un seul bouton « Activer Internet »');
  r=S({});assert.strictEqual(r.act,'on','réponse vide : jamais d\'erreur');r=S(null);assert.strictEqual(r.lvl,'off');
  r=S({...own,ownError:'Le port 8080 est déjà utilisé.'});assert(r.lvl==='bad'&&r.act==='on'&&r.label==='Réessayer'&&/8080/.test(r.d)&&!r.ready);
  r=S({...own,state:'error',error:'refusé'});assert(r.lvl==='bad'&&r.act==='on'&&/refusé/.test(r.d));
  r=S({...own,state:'connecting'});assert(r.lvl==='work'&&r.act===null,'mise en route : pas de bouton');
  r=S({...own,upnp:{available:true,enabled:true,state:'searching'}});assert(r.lvl==='work'&&/Recherche de la box/.test(r.d)&&r.act===null&&!r.ready);
  r=S({...own,phones:2,upnp:{available:true,enabled:true,state:'open',externalIp:'82.1.2.3'}});assert(r.lvl==='ok'&&r.ready&&r.act===null&&/Internet est prêt/.test(r.t)&&/8080/.test(r.d)&&/82\.1\.2\.3/.test(r.d)&&/2 téléphones par Internet/.test(r.d));
  r=S({...own,phones:1,upnp:{available:true,enabled:true,state:'open'}});assert(/1 téléphone par Internet/.test(r.d)&&!/téléphones/.test(r.d),'singulier');
  r=S({...own,upnp:{available:true,enabled:true,state:'cgnat',error:'x'},tunnel:{available:true,enabled:false}});assert(r.lvl==='warn'&&r.act==='tunnel'&&r.label==='Utiliser le tunnel gratuit'&&/partage/.test(r.d)&&!r.ready,'adresse partagée par l\'opérateur : proposer le tunnel');
  r=S({...own,upnp:{available:true,enabled:true,state:'error',error:'La box a refusé.'},tunnel:{available:true,enabled:false}});assert(r.lvl==='warn'&&r.act==='tunnel'&&/La box a refusé/.test(r.d)&&/port 8080/.test(r.d)&&/tunnel gratuit/.test(r.d));
  r=S({...own,upnp:{available:true,enabled:true,state:'error',error:'Refusé.'},tunnel:{available:false,enabled:false}});assert(r.act==='upnp'&&r.label==='Réessayer'&&!/tunnel gratuit/.test(r.d),'sans tunnel dans cette installation : réessayer');
  r=S({...own,upnp:{available:true,enabled:true,state:'error'},tunnel:{available:true,enabled:true,state:'starting'}});assert(r.lvl==='work'&&/tunnel/.test(r.t),'tunnel demandé : on le suit, même si la box a refusé');
  r=S({...own,tunnel:{available:true,enabled:true,state:'up',host:'abc.example'}});assert(r.lvl==='ok'&&r.ready&&/tunnel gratuit/.test(r.d)&&!/ATTENTION/.test(r.d));
  r=S({...own,tunnel:{available:true,enabled:true,state:'up',host:'abc.example',changes:1}});assert(/ATTENTION : l'adresse a changé/.test(r.d)&&r.ready,'adresse du tunnel changée : prévenir');
  r=S({...own,tunnel:{available:true,enabled:true,state:'error',error:'ssh introuvable'}});assert(r.lvl==='bad'&&r.act==='tunnel'&&r.label==='Réessayer'&&/ssh introuvable/.test(r.d));
  r=S({...own,upnp:{available:true,enabled:false,state:'closed'},tunnel:{available:true,enabled:false}});assert(r.lvl==='warn'&&r.act==='upnp'&&/Redirection automatique coupée/.test(r.t)&&/port 8080/.test(r.d));
  r=S({...own,upnp:{available:false,enabled:false},tunnel:{available:false,enabled:false}});assert(r.lvl==='warn'&&r.act===null&&/Redirigez le port 8080/.test(r.d),'rien d\'automatique possible : dire quoi faire à la main');
  r=S({...own,firewall:'declined',upnp:{available:true,enabled:true,state:'open'}});assert(r.lvl==='warn'&&r.ready&&/Pare-feu Windows/.test(r.d),'tout marche mais le pare-feu peut bloquer : orange, adresse donnée quand même');
  r=S({...own,firewall:'ok',upnp:{available:true,enabled:true,state:'open'}});assert.strictEqual(r.lvl,'ok');
  r=S({configured:true,own:0,state:'connected',phones:1});assert(r.lvl==='ok'&&/votre serveur Internet/.test(r.d)&&r.ready);
  r=S({configured:true,own:0,state:'error',error:'secret refusé'});assert(r.lvl==='bad'&&/secret refusé/.test(r.d)&&!r.ready);
  r=S({configured:true,own:0,state:'connecting'});assert.strictEqual(r.lvl,'work');
  r=S({configured:true,own:8080,state:'connected'});assert(r.lvl==='work'&&/Recherche de la box/.test(r.d),'données incomplètes : jamais d\'erreur, on attend');
  /* chaque résultat est complet : titre, niveau, et bouton seulement avec un libellé */
  for(const j of[{configured:false},own,{...own,upnp:{enabled:true,state:'open'}},{...own,upnp:{enabled:true,state:'cgnat'},tunnel:{available:true}}]){const x=S(j);assert(x.t&&/^(off|work|ok|warn|bad)$/.test(x.lvl)&&(!x.act||x.label)&&typeof x.ready==='boolean')}
  /* la fenêtre : message, bouton principal, adresse et code, options avancées */
  for(const id of['hsum','hsumt','hsumd','hmain','hcodebox','hcode','hadr','hubmore','hubset','ownon','tunon','upnpon','hurl'])assert(html.includes('id="'+id+'"'),'élément '+id);
  assert(html.includes("$('hmain').onclick")&&html.includes('hubPaint(j)'),'bouton principal branché');
  const card=html.slice(html.indexOf('id="hubcard"'),html.indexOf('id="autocard"'));assert(card.indexOf('id="hmain"')<card.indexOf('<details id="hubmore">')&&card.indexOf('id="ownon"')>card.indexOf('<details id="hubmore">')&&card.indexOf('id="upnpon"')>card.indexOf('<details id="hubmore">')&&card.indexOf('id="hcodebox"')<card.indexOf('<details id="hubmore">'),'réglages techniques rangés dans « Options avancées », bouton et code au-dessus');}

/* Mode « dock OBS » (control.html?dock=1) : panneau PTZ seul, compact, dans une fenêtre d'OBS */
{
  assert(html.includes("[?&]dock=1(&|$)")&&html.includes("classList.add('dock')"),'le mode dock se déclenche avec ?dock=1');
  const re=new RegExp("[?&]dock=1(&|$)");
  assert(re.test('?dock=1')&&re.test('?x=2&dock=1')&&re.test('?dock=1&x=2')&&!re.test('')&&!re.test('?dock=10')&&!re.test('?undock=1'),'détection exacte du paramètre');
  assert(html.includes('html.dock .tabs')&&html.includes('html.dock header img'),'en mode dock : onglets et logo masqués');
  assert(html.includes("g('t-cam').click()"),'en mode dock : ouverture directe sur les caméras PTZ');
  assert(html.includes("g('cm-main').hidden)g('t-cam').click()"),'en mode dock : la liste des caméras est relue toute seule');
  assert(html.includes('id="floatbtn"')&&html.includes("fetch('/api/float'"),'bouton de la fenêtre PTZ flottante, branché sur /api/float');
  assert(html.includes('html.dock #floatbtn{display:none!important}'),'pas de bouton dans la fenêtre flottante elle-même');
  assert(!html.includes('id="dockl"'),'pas de carte « dock OBS »');
  assert(html.includes('html.dock .cm-left')&&html.includes('html.dock #cm-pre')&&html.includes('html.dock header'),'fenêtre flottante : image, positions et en-tête masqués, panneau Orientation gardé');
  assert(html.includes('html.dock #cm-main>.sec{display:none!important}'),'fenêtre flottante : adresses du flux masquées');
  assert(!/html\.dock[^{]*#cm-ptz[^{]*\{[^}]*display:none/.test(html),'le panneau Orientation n\'est jamais masqué');
  assert(fs.readFileSync(path.join(__dirname,'../public/ptz.js'),'utf8').includes("tab!=='cam'||DOCK"),'fenêtre flottante : aucun second flux vidéo vers la caméra');
}

/* Manette : une flèche appuyée s'allume seule, le rond ne bouge que lorsqu'on le saisit */
{
  const ptzjs=fs.readFileSync(path.join(__dirname,'../public/ptz.js'),'utf8');
  const a=ptzjs.indexOf('function arrowAt'),b=ptzjs.indexOf('function arrowSet');assert(a>=0&&b>a,'repère arrowAt');
  const knob={getBoundingClientRect:()=>({left:78,top:78,width:64})};   /* rond de 64 px au centre d'une manette de 220 px : centre (110,110) */
  const arrowAt=vm.runInNewContext('(function(knob){'+ptzjs.slice(a,b)+';return arrowAt})',{Math})(knob);
  const at=(x,y)=>arrowAt({clientX:x,clientY:y});
  assert.strictEqual(at(110,110),null,'au centre : on saisit le rond');assert.strictEqual(at(130,120),null,'sur le rond : on le saisit');
  assert.strictEqual(at(110,20),'u','en haut : flèche haut');assert.strictEqual(at(110,200),'d','en bas : flèche bas');
  assert.strictEqual(at(20,110),'l','à gauche : flèche gauche');assert.strictEqual(at(200,110),'r','à droite : flèche droite');
  assert.strictEqual(at(150,40),'u','diagonale : l\'axe dominant décide');
  assert(ptzjs.includes('const x=joyV.x||kx||ax,y=joyV.y||ky||ay'),'les flèches de la manette pilotent la caméra comme les touches');
  assert(ptzjs.includes("joy.classList.remove('on');arrId=null;ax=ay=0;"),'STOP / changement d\'onglet relâche aussi les flèches');
  assert(html.includes('.joy .ja.on{color:var(--warn)'),'la flèche appuyée est allumée');
}

/* Onglet Studio (obs-websocket v5) : points qui ont déjà causé des erreurs */
{
  const st=fs.readFileSync(path.join(__dirname,'../public/studio.js'),'utf8');
  assert(st.includes('const SUB=1|4|8|16|64|128|65536'),'abonnements OBS : General + Scenes (4) + Transitions (16) + Outputs, sinon les changements de scène ou de transition faits dans OBS ne sont pas vus');
  assert(st.includes("while(state==='on'&&shown()&&!document.hidden)"),'captures demandées à OBS seulement quand l\'onglet Studio est affiché');
  assert(st.includes('(performance.now()-t0)*2')&&st.includes('MIN[kind]'),'aperçu en retrait si OBS répond lentement : il ne ralentit jamais le direct');
  const gum=st.match(/getUserMedia\(/g)||[];
  assert(st.includes("video:{mandatory:{chromeMediaSource:'desktop',chromeMediaSourceId:w.id,"),'Studio : la seconde ouverture lit une fenêtre (le projecteur d\'OBS), pas une caméra');
  assert(gum.length===2&&st.includes("getUserMedia({audio:false,video:{deviceId:{exact:dev.deviceId}"),"Studio : une seule ouverture de caméra, et seulement par identifiant précis (jamais une autre caméra que « OBS Virtual Camera »)");
  assert(st.includes('const VCAM_RE=')&&st.includes("d.kind==='videoinput'&&VCAM_RE.test(d.label||'')"),'Studio : la caméra virtuelle est reconnue par son nom');
  assert(st.includes('vcamOurs')&&st.includes("requestType:'StopVirtualCam'"),"Studio : on ne coupe que la caméra virtuelle qu'on a lancée");
  assert(html.includes('id="st-prog-vid"')&&html.includes('id="st-vcam"'),'Studio : vidéo fluide du Programme et son bouton');
  assert(html.includes('body:has(#studio:not([hidden]))')&&html.includes('id="st-scenes"')&&html.includes('class="st-tg"')===false,'Studio pleine largeur, scènes en tuiles');
  assert(st.includes('ev.code===4009')&&st.includes('mot de passe manquant ou incorrect'),'mot de passe refusé : message clair et pas de boucle');
  assert(st.includes('retry=setTimeout(connect,RETRY_MS)')&&st.includes("store.get('tpr-obs-auto')==='1'"),'reconnexion automatique (au démarrage et après un redémarrage d\'OBS)');
  assert(st.includes('if(!DOCK&&'),'la fenêtre PTZ flottante ne se connecte jamais à OBS');
  assert(st.includes('if(ws!==sock)return'),'une ancienne connexion qui se ferme ne coupe pas la nouvelle');
  /* Panneau de transitions (comme OBS) au milieu des aperçus */
  assert(['st-trig','st-tmenu','st-qadd','st-quick','st-tbar'].every(i=>html.includes('id="'+i+'"'))&&!html.includes('id="st-cut"')&&!html.includes('id="st-fade"'),'Studio : panneau Transition / ⋮ / Transitions rapides / + / barre de transition à la place de Coupure et Fondu');
  assert(html.includes('Effet de passage')&&html.includes('Passer en direct'),'Studio : un gros bouton « Passer en direct » et la liste « Effet de passage » (plus les libellés techniques d\'OBS)');
  assert(!/#262a33|#3d424f|#4b5161|#343845/.test(html),'Studio : le panneau de transitions n\'a plus la palette grise d\'OBS (couleurs de l\'application seulement)');
  assert(st.includes('const selQ=')&&st.includes("store.set('tpr-obs-fx'")&&st.includes("setAttribute('role','radio')"),'Studio : l\'effet est choisi dans la liste (retenu), le bouton ne fait que passer en direct');
  assert(st.includes('function paintTake()')&&st.includes('lastTake'),'Studio : le gros bouton dit ce qu\'il va faire et ignore un double clic');
  assert(st.includes('async function thumbLoop()')&&st.includes('imageWidth:240')&&st.includes('running.th'),'Studio : miniatures des scènes, une à la fois, très petites, jamais en concurrence avec le direct');
  assert(html.includes('--stH:clamp(')&&html.includes('.st-ptzbody #cm-ptz{display:grid'),'Studio : aperçus calés sur la hauteur de la fenêtre et caméra PTZ en bande horizontale (tout tient sans défiler)');
  for(const rq of['GetSceneTransitionList','GetCurrentSceneTransition','SetCurrentSceneTransition','SetCurrentSceneTransitionDuration','TriggerStudioModeTransition','SetTBarPosition'])assert(st.includes("'"+rq+"'"),'Studio : requête OBS '+rq);
  assert(st.includes("'CurrentSceneTransitionChanged'")&&st.includes("'SceneTransitionEnded'"),'Studio : le panneau suit les changements faits dans OBS');
  assert(st.includes('QDEF=[{n:\'Coupure\'')&&st.includes('Fondu au noir')&&st.includes('findTr=q=>trs.find(t=>t.name===q.n)||trs.find(t=>t.kind===q.k)'),'Studio : Coupure, Fondu (300ms), Fondu au noir (300ms) par défaut, retrouvés par leur nom ou leur type');
  assert(st.includes('giveBack')&&st.includes('restore.durs'),'Studio : une transition rapide ne change pas la transition choisie dans OBS');
  assert(st.includes('tbSend(1,true)')&&st.includes('release'),'Studio : barre de transition relâchée au bout = passage en direct');
  /* Caméra PTZ : sa scène ouvre le panneau de contrôle sous l'Aperçu */
  const pz=fs.readFileSync(path.join(__dirname,'../public/ptz.js'),'utf8');
  assert(html.includes('id="st-ptz"')&&html.includes('id="st-ptz-body"')&&html.includes('id="st-ptz-side"'),'Studio : emplacement du panneau PTZ sous l\'Aperçu');
  assert(st.includes('async function syncPtz()')&&st.includes('GetSceneItemList')&&st.includes('GetInputSettings')&&st.includes('(?:[?&]cam=|\\/dome-)([a-f0-9]+)'),'Studio : la scène PTZ est reconnue par ce qu\'elle contient (dome.html?cam=…, adresse de la caméra)');
  assert(st.includes("for(const id of['cm-ptz','cm-pre'])")&&st.includes('ptzHome'),'Studio : le panneau de l\'onglet Caméras PTZ est déplacé (et remis en place), pas recopié : mêmes identifiants, mêmes réglages');
  assert(pz.includes("const live=()=>tab==='cam'||(tab==='studio'&&ST)")&&pz.includes('window.tprPtz={')&&!/tab!=='cam'\|\|\$\('cm-form'\)/.test(pz),'PTZ : manette, clavier et position actifs aussi dans le Studio quand le panneau y est');
  assert(pz.includes('search|range'),'PTZ : les flèches ne pilotent pas la caméra quand la barre de transition a le focus');
  assert(html.includes('id="t-studio"')&&html.includes('<script src="/studio.js"></script>')&&fs.readFileSync(path.join(__dirname,'../public/ptz.js'),'utf8').includes("'help','studio'"),'onglet Studio branché');
}


/* QR code de connexion : seul un contenu valide part dans le QR code (même format que celui que lit le téléphone) */
{const sl=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);assert(i>=0&&j>i,'repère introuvable : '+a);return html.slice(i,j)};
  const q=vm.runInContext(sl('const okQrAddr=','let QRLAST')+';({qrPayload})',vm.createContext({encodeURIComponent}));
  assert.strictEqual(q.qrPayload({m:'local',a:'192.168.1.10:3000',c:'123456',n:'PC EGLISE',k:2}),'TPRLIVE1;m=local;a=192.168.1.10%3A3000;c=123456;n=PC%20EGLISE;k=2');
  assert.strictEqual(q.qrPayload({m:'internet',a:'live.eglise.org',c:'ab12',n:'',k:1}),'TPRLIVE1;m=internet;a=live.eglise.org;c=ab12;n=;k=1');
  assert.strictEqual(q.qrPayload({m:'local',a:'192.168.1.10:3000',c:'',n:'PC',k:9}),'TPRLIVE1;m=local;a=192.168.1.10%3A3000;c=;n=PC','sans code (PC sans appairage) ; caméra hors 1 à 4 : omise');
  for(const bad of [null,{},{a:''},{a:'evil.example/x',c:'1'},{a:'1.2.3.4:3000',c:'a b'},{a:'(adresse publique en recherche…):8080',c:'1'},{a:'1.2.3.4',c:'x'.repeat(41)}])assert.strictEqual(q.qrPayload(bad),'','refusé : '+JSON.stringify(bad));
  /* « appliqué » : le téléphone a-t-il pris la valeur demandée ? */
  const w=vm.runInContext(sl('const sameSet=','function updSettings(')+';({sameSet})',vm.createContext({}));
  assert(w.sameSet('exp',{exp:null},null)&&!w.sameSet('exp',{exp:1},null)&&w.sameSet('exp',{exp:1.02},1)&&!w.sameSet('exp',{exp:null},1));
  assert(w.sameSet('focus',{focus:'lock'},'center')&&w.sameSet('focus',{focus:'auto'},'auto')&&!w.sameSet('focus',{focus:'auto'},'lock'));
  assert(w.sameSet('guard',{guard:'off'},'off')&&w.sameSet('zoom',{zoom:2.1},2)&&!w.sameSet('zoom',{zoom:3},2));
}
console.log('OK vue simple du PC (états, connexion en mots)');
