/* « Tout vérifier avant le culte » : transforme l'état du PC en une liste claire (✔ bon, ⚠ à voir, ✘ bloquant, ℹ information).
   Fonction pure (build) : le serveur lui donne les faits, elle ne touche à rien ; testée sans réseau.
   probe() fait le seul vrai test réseau : le PC se joint lui-même par son adresse Internet. */
'use strict';
const http=require('http'),https=require('https');
const GB=1024*1024*1024;

function probe(url,{timeout=4000}={}){
  return new Promise(res=>{
    let u;try{u=new URL(url)}catch{return res({ok:false,detail:'adresse illisible'})}
    const m=u.protocol==='https:'?https:http;let done=false;const fin=r=>{if(!done){done=true;res(r)}};
    const q=m.get(url,{timeout},x=>{let b='';x.on('data',d=>{if(b.length<2048)b+=d});x.on('end',()=>fin(x.statusCode===200&&/relais Internet/i.test(b)?{ok:true,detail:'le relais répond'}:{ok:false,detail:'réponse inattendue (HTTP '+x.statusCode+')'}));x.on('error',e=>fin({ok:false,detail:e.message}))});
    q.on('timeout',()=>q.destroy(new Error('pas de réponse')));q.on('error',e=>fin({ok:false,detail:e.message}))})}

function build(f){
  const it=[],add=(id,status,title,detail)=>it.push({id,status,title,detail:detail||''});
  const rooms=f.rooms||[];
  /* OBS et téléphones */
  const viewers=rooms.filter(r=>r.viewer).length,pubs=rooms.filter(r=>r.publisher);
  viewers?add('obs','ok','OBS est relié','La page OBS reçoit l\'image.'):add('obs','warn','OBS n\'est pas encore relié','Dans OBS, source « Navigateur » : '+(f.obsUrl||'/obs.html'));
  pubs.length?add('cameras','ok',pubs.length+(pubs.length>1?' téléphones reliés':' téléphone relié')):add('cameras','info','Aucun téléphone relié','Normal avant le culte : ouvrez l\'application sur le téléphone.');
  const w24=pubs.filter(r=>r.wifi&&(r.wifi.band==='2,4'||r.wifi.trouble));
  w24.length?add('wifi','warn','Téléphone en Wi-Fi 2,4 GHz'+(w24.some(r=>r.wifi.trouble)?' avec une mauvaise connexion':''),'Passez-le sur le réseau 5 GHz : c\'est le plus gros gain de fluidité.')
    :pubs.length&&add('wifi','ok','Wi-Fi des téléphones correct','Pas de 2,4 GHz problématique détecté.');
  /* PC */
  f.cpu>=85?add('cpu','warn','Processeur du PC très chargé ('+f.cpu+' %)','Fermez les programmes inutiles avant le direct.'):add('cpu','ok','Processeur du PC calme ('+(f.cpu||0)+' %)');
  if(f.disk&&f.disk.free!=null){const g=(f.disk.free/GB);const t=g.toFixed(1).replace('.',',')+' Go libres';
    g<2?add('disk','bad','Disque presque plein ('+t+')','Libérez de la place : le journal et les enregistrements pourraient échouer.'):g<10?add('disk','warn','Peu de place sur le disque ('+t+')'):add('disk','ok','Disque : '+t)}
  /* Internet */
  const h=f.hub||{},u=f.upnp||{},t=f.tunnel||{};
  if(!h.configured)add('internet','info','Mode Internet non activé','Facultatif : le Wi-Fi de l\'église reste le mode normal.');
  else{
    h.own&&h.ownError?add('relay','bad','Relais du PC en panne',h.ownError)
      :h.state==='connected'?add('relay','ok','Relais Internet actif'+(h.phones?' ('+h.phones+' téléphone'+(h.phones>1?'s':'')+' par Internet)':''))
      :add('relay','bad','Relais Internet non relié',h.error||'En cours de connexion…');
    const adr=f.addr?' Adresse à saisir sur les téléphones : '+f.addr+'.':'';
    if(t.state==='up')add('access','ok','Tunnel gratuit actif',(f.probe&&f.probe.kind==='tunnel'?(f.probe.ok?'Test depuis ce PC réussi.':'Le test depuis ce PC a échoué ('+f.probe.detail+').'):'')+adr+' L\'adresse change si le tunnel redémarre.');
    else if(t.state==='starting')add('access','warn','Tunnel en cours d\'ouverture');
    else if(t.enabled&&t.state==='error')add('access','bad','Tunnel en panne',t.error);
    else if(u.enabled&&u.state==='open')add('access','ok','Port ouvert sur la box (UPnP)',
      (f.probe&&f.probe.kind==='direct'?(f.probe.ok?'Test depuis ce PC réussi.':'Ce PC ne parvient pas à se joindre par l\'adresse publique : fréquent, beaucoup de box n\'acceptent pas ce « retour ». Preuve définitive : ouvrez http://'+(u.externalIp||'ADRESSE')+':'+u.port+'/ depuis un téléphone en 4G (Wi-Fi coupé) ; la page doit dire « relais Internet ».'):'')+adr);
    else if(u.state==='cgnat')add('access','bad','Pas d\'adresse publique (partagée par l\'opérateur)','Aucune redirection ne marchera : activez le tunnel gratuit, ou prenez un serveur (relay/).');
    else if(u.enabled&&u.state==='error')add('access','warn','Le port n\'a pas pu être ouvert sur la box',u.error);
    else if(u.enabled&&u.state==='searching')add('access','warn','Recherche de la box en cours');
    else if(h.own)add('access','warn','Port non ouvert automatiquement','Redirigez le port '+h.own+' (TCP) vers ce PC dans la box, ou activez UPnP ou le tunnel.');
    if(f.firewall==='ok')add('firewall','ok','Pare-feu Windows : port du relais autorisé');
    else if(f.firewall==='declined'||f.firewall==='error')add('firewall','warn','Pare-feu Windows : port du relais non autorisé','Les téléphones en Internet risquent d\'être bloqués (voir le guide Internet).');
    if(h.own)add('video','info','Vidéo en chemin direct seulement','Ce PC n\'a pas de relais TURN : si le téléphone reste « En attente d\'OBS » en 4G, il faut un serveur avec TURN (dossier relay/).')}
  const c={ok:0,warn:0,bad:0,info:0};for(const x of it)c[x.status]++;
  return{items:it,summary:c,ready:c.bad===0&&c.warn===0?true:c.bad===0?'warn':false};
}
module.exports={build,probe};
