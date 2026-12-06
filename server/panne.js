/* Recherche de panne d'une caméra IP : la caméra « apparaît » sur le réseau (adresse IP, ports ouverts) mais l'image coupe, rame ou n'arrive pas.
   Trois mesures, du plus bas niveau (câble, réseau) au plus haut (flux vidéo), pour dire d'où vient le problème :
   1. Ping (ICMP, programme « ping » du système) et série de connexions TCP vers le port vidéo : pertes, coupures du lien, réponses très lentes.
      Un câble RJ45 mal serti, abîmé, trop long ou une alimentation PoE faible donnent ces signes : la caméra répond aux petites questions mais décroche quand le débit monte.
   2. Adresse vidéo (RTSP) : celle enregistrée, sinon recherche automatique (rtspfind.js).
   3. Série de demandes RTSP (DESCRIBE) : si le réseau est sain mais que le flux échoue, la cause est la caméra (PoE, trop de lecteurs en même temps), pas le câble.
   Verdicts : ok · cable · absente · ports · auth · adresse · camera. « Corriger » : seule l'adresse vidéo trouvée peut être enregistrée par le logiciel (et seulement quand le réseau est sain,
   pour ne jamais masquer un câble défectueux) ; un câble se change à la main : les étapes de vérification sont données.
   Rien ne sort du réseau local : seule l'adresse de la caméra enregistrée est contactée. Sans dépendance. */
'use strict';
const net=require('net'),cp=require('child_process');
const {find,probe}=require('./rtspfind');

const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const now=()=>Number(process.hrtime.bigint())/1e6;
const IP=/^\d{1,3}(\.\d{1,3}){3}$/;

/* Durée d'une connexion TCP en ms ; null si elle échoue (refusée ou sans réponse) */
const tcpTime=(host,port,ms=1500)=>new Promise(res=>{
  const t0=now(),s=net.connect({host,port});let done=false;
  const f=v=>{if(done)return;done=true;clearTimeout(tm);s.destroy();res(v)},tm=setTimeout(()=>f(null),ms);
  s.on('connect',()=>f(now()-t0)).on('error',()=>f(null))});

/* Ping du système (Windows : 1 s entre deux envois ; Linux : 0,2 s). {loss: % perdus, avg: ms|null, n} ; null si « ping » est absent ou illisible */
function ping(host,n=20){
  return new Promise(res=>{
    if(!IP.test(host))return res(null);
    const win=process.platform==='win32',args=win?['-n',String(n),'-w','1000',host]:['-c',String(n),'-i','0.2','-W','1',host];
    cp.execFile('ping',args,{timeout:(win?n+6:Math.ceil(n*.2)+8)*1000,windowsHide:true},(e,so)=>{
      const out=String(so||''),m=/(\d+(?:[.,]\d+)?)\s*%/.exec(out);   /* « 0% packet loss » (Linux), « (0% loss) » ou « (perte 0%) » (Windows) */
      if(!m)return res(null);
      const a=/(?:Average|Moyenne)\s*=\s*(\d+)\s*ms/i.exec(out)||/=\s*[\d.]+\/([\d.]+)\//.exec(out);
      res({loss:parseFloat(m[1].replace(',','.')),avg:a?+a[1]:null,n})})})}

/* n connexions TCP espacées de `gap` ms : pertes, coupures (passages réussi↔échec), lenteurs */
async function tcpSeries(host,port,n,gap,tcp){
  const ms=[],seq=[];
  for(let i=0;i<n;i++){const t=await tcp(host,port,1500);seq.push(t!=null);if(t!=null)ms.push(t);if(i<n-1)await sleep(gap)}
  const ok=ms.length,sorted=[...ms].sort((a,b)=>a-b),med=ok?sorted[ok>>1]:0;
  let flaps=0;for(let i=1;i<seq.length;i++)if(seq[i]!==seq[i-1])flaps++;
  return{port,n,ok,lost:n-ok,med,max:ok?sorted[ok-1]:0,slow:ms.filter(x=>x>100).length,flaps}}

const r1=x=>Math.round(x*10)/10;
const STEPS={
  cable:[
    {title:'Tester avec un câble court et connu comme fonctionnel',min:3,verify:'Branchez-le directement sur le switch ou le routeur, puis relancez la recherche de panne : 0 % de perte au ping et la caméra garde la même adresse IP.'},
    {title:'Inspecter les connecteurs RJ45 et les ports',min:2,verify:'Débranchez les deux extrémités : aucune broche tordue ou oxydée, câble ni écrasé ni plié ; chaque fiche s\'enclenche avec un clic net et les voyants du port restent allumés ou clignotent régulièrement.'},
    {title:'Vérifier la stabilité du flux vidéo',min:2,verify:'Lancez l\'aperçu pendant au moins une minute : l\'image reste stable, sans coupure ni redémarrage de la caméra.'}],
  absente:[
    {title:'Vérifier l\'alimentation et le voyant de la caméra',min:2,verify:'La caméra est allumée (si elle est alimentée par le câble PoE : le port du switch est PoE et son voyant est allumé).'},
    {title:'Tester avec un câble court et connu comme fonctionnel',min:3,verify:'Branchez-le directement sur le switch ou le routeur : la caméra répond de nouveau au ping.'},
    {title:'Vérifier l\'adresse IP de la caméra',min:2,verify:'Utilisez « Rechercher les caméras du réseau » : l\'adresse trouvée est la même que celle enregistrée (le routeur a peut-être donné une autre adresse).'}],
  camera:[
    {title:'Fermer les autres lecteurs de la caméra',min:2,verify:'Une caméra n\'accepte que quelques flux à la fois : fermez toute autre application ou PC qui l\'utilise, puis relancez la recherche de panne.'},
    {title:'Vérifier l\'alimentation (PoE)',min:3,verify:'Le switch PoE a assez de puissance pour toutes ses caméras ; essayez l\'alimentation secteur de la caméra si elle en a une.'},
    {title:'Redémarrer la caméra',min:2,verify:'Débranchez-la 10 secondes puis rebranchez : la recherche de panne donne 10 demandes vidéo réussies sur 10.'}]};

/* Recherche de panne complète. Renvoie {verdict, title, text, evidence:[{k,v,s}], steps, fix:{rtsp}|null, port, ms} */
async function diagnose(o){
  const {host,port=80,user='',pass='',rtsp='',ports=[554,8554],n=30,gap=200,pings=20,tries=10,
    ping:pingFn=ping,tcp=tcpTime,finder=find,probeFn=probe}=o||{};
  const t0=Date.now(),ev=[],add=(k,v,s)=>ev.push({k,v,s});
  const out=(verdict,title,text,extra={})=>({ok:true,verdict,title,text,evidence:ev,steps:STEPS[verdict]||[],fix:null,ms:Date.now()-t0,...extra});

  /* 1. Ports ouverts, ping et série de connexions */
  const cand=[...new Set([...ports,port])].filter(p=>p>0&&p<65536);
  const open=(await Promise.all(cand.map(async p=>(await tcp(host,p,1500))!=null?p:0))).filter(Boolean);
  const rtspOpen=open.filter(p=>ports.includes(p)),target=rtspOpen[0]||open[0]||0;
  const [pg,ts]=await Promise.all([pingFn(host,pings).catch(()=>null),target?tcpSeries(host,target,n,gap,tcp):null]);
  if(pg)add('Ping',pg.n+' envoyés, '+r1(pg.loss)+' % perdus'+(pg.avg!=null?' (moyenne '+pg.avg+' ms)':''),pg.loss===0?'ok':pg.loss<3?'warn':'bad');
  else add('Ping','non disponible sur ce PC','warn');
  if(!target){
    add('Ports','aucun port vidéo ou web ne répond ('+cand.join(', ')+')','bad');
    return pg&&pg.loss<100
      ?out('ports','La caméra répond au ping, mais aucun de ses ports ne répond','Elle est branchée et alimentée, mais son service vidéo ne répond pas : mauvais numéro de port, caméra qui démarre encore, ou service arrêté. Patientez une minute après l\'allumage, puis relancez.')
      :out('absente','La caméra ne répond pas du tout','Ni le ping ni les ports ne répondent : caméra éteinte ou sans alimentation (PoE), câble débranché ou coupé, ou adresse IP qui a changé.')}
  add('Connexions (port '+target+')',ts.n+' essais, '+ts.lost+' échec'+(ts.lost>1?'s':'')+', réponse typique '+r1(ts.med)+' ms, la plus lente '+r1(ts.max)+' ms'+(ts.flaps>2?', lien instable ('+ts.flaps+' coupures/reprises)':''),
    ts.lost===0&&ts.slow<3?'ok':ts.lost>=1||ts.slow>=3?'bad':'warn');
  if(pg&&pg.loss>=3||ts.lost>=1||ts.slow>=3){
    const why=[];if(pg&&pg.loss>=3)why.push(r1(pg.loss)+' % des paquets perdus');if(ts.lost)why.push(ts.lost+' connexion'+(ts.lost>1?'s':'')+' sur '+ts.n+' sans réponse');if(ts.slow>=3)why.push('réponses très lentes par moments');
    return out('cable','Liaison réseau instable : le câble est le premier suspect','La caméra est visible mais le lien perd des échanges ('+why.join(', ')+'). C\'est le signe typique d\'un câble RJ45 abîmé ou mal serti, trop long, trop près du courant fort, ou d\'une alimentation PoE faible. Le logiciel ne peut pas le réparer : faites les vérifications ci-dessous.')}

  /* 2. Adresse vidéo (le réseau est sain) */
  let addr=null,saved=!!rtsp;
  if(rtsp){try{const u=new URL(rtsp);addr={port:+u.port||554,path:u.pathname+u.search,url:rtsp}}catch{addr=null;saved=false}}
  if(!addr){
    if(!rtspOpen.length){add('Flux vidéo (RTSP)','aucun port vidéo ouvert','bad');
      return out('ports','Le réseau est sain, mais la caméra n\'ouvre aucun port vidéo (RTSP)','Ports ouverts : '+open.join(', ')+'. Vérifiez que le flux RTSP est activé dans la caméra, ou saisissez le bon port et l\'adresse RTSP dans ses Réglages.')}
    try{const a=await finder({host,user,pass,ports:rtspOpen});const u=new URL(a.main);addr={port:a.port,path:u.pathname+u.search,url:a.main,found:true}}
    catch(e){
      if(e.code==='auth'){add('Flux vidéo (RTSP)','identifiant refusé ou manquant','bad');return out('auth','La caméra refuse l\'identifiant','Le réseau est sain. Saisissez (ou corrigez) le nom d\'utilisateur et le mot de passe dans les Réglages de la caméra. Ne relancez pas plusieurs fois : une caméra bloque son compte après quelques échecs.')}
      add('Flux vidéo (RTSP)','adresse introuvable','bad');
      return out('adresse','Le réseau est sain, mais l\'adresse vidéo (RTSP) est introuvable','La caméra répond mais TPR Live n\'a trouvé aucune adresse connue. Saisissez l\'adresse RTSP dans les Réglages (notice de la caméra ou page web de la caméra).')}}

  /* 3. Série de demandes vidéo : un échec ici avec un réseau sain vient de la caméra */
  let good=0,auth=false;const states=[];
  for(let i=0;i<tries;i++){
    const r=await probeFn(host,addr.port,addr.path,{user,pass,ms:2500}).catch(()=>({state:'no'}));
    states.push(r.state);if(r.state==='ok')good++;if(r.state==='bad-auth'||r.state==='need-auth'){auth=true;break}
    if(i<tries-1)await sleep(Math.min(gap*2,500))}
  if(auth){add('Flux vidéo (RTSP)','identifiant refusé','bad');return out('auth','La caméra refuse l\'identifiant','Saisissez (ou corrigez) le nom d\'utilisateur et le mot de passe dans les Réglages de la caméra.')}
  add('Flux vidéo (RTSP)',tries+' demandes, '+good+' réussies',good===tries?'ok':'bad');
  if(good<tries)return out('camera','Le réseau est sain, mais la caméra décroche','Le câble n\'est pas en cause (aucune perte, réponses rapides) : la caméra ne répond pas à toutes les demandes vidéo. Causes habituelles : trop de lecteurs en même temps (autre application, autre PC sur la même caméra), alimentation PoE juste, caméra à redémarrer.');
  return out('ok','Aucune panne trouvée : le câble et le flux vidéo sont stables','Ping, connexions et demandes vidéo sont tous bons'+(addr.found?'. L\'adresse vidéo de la caméra a été trouvée automatiquement.':'.')+' Si l\'image rame encore, le problème vient d\'ailleurs : débit du Wi-Fi côté PC, charge du PC, ou réglages de qualité de la caméra.',
    {fix:addr.found&&!saved?{rtsp:addr.url}:null})}

module.exports={diagnose,ping,tcpTime,tcpSeries,STEPS};
