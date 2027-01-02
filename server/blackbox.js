/* Boîte noire des caméras IP : garde chaque coupure (quand, combien de temps, ce qui a été mesuré, ce que faisait TPR Live) et en tire la cause probable en mots simples.
   verdict() est pur (testé). Le journal est un fichier du dossier de données (camera-coupures.jsonl, 200 coupures au plus). Aucun mot de passe n'y est écrit. Sans dépendance. */
'use strict';
const fs=require('fs'),path=require('path'),{afterMove}=require('./alim');
const dur=ms=>{const s=Math.max(1,Math.round((ms||0)/1000));return s<60?s+' s':s<3600?Math.floor(s/60)+' min '+String(s%60).padStart(2,'0')+' s':Math.floor(s/3600)+' h '+String(Math.floor(s%3600/60)).padStart(2,'0')+' min'};
/* o : {ms, samples:[{ping:true|false|null, tcp:bool, mac}], mac0 (MAC connue), mac1 (MAC au retour), moved:{from,to}|null, pc:bool (le PC a perdu son réseau)}
   → {code, short, text}. Ordre : adresse changée > autre appareil sur l'adresse > réseau du PC > caméra figée (ping oui, services non) > coupée juste après un mouvement (ctx) > durée. */
function verdict(o){
  const S=o.samples||[],ms=o.ms||0,V=(code,short,text)=>({code,short,text});
  const pg=S.filter(s=>s.ping!=null),pgOk=pg.filter(s=>s.ping).length,tcpOk=S.filter(s=>s.tcp).length;
  const macs=new Set(S.map(s=>s.mac).filter(Boolean));if(o.mac1)macs.add(o.mac1);
  if(o.moved)return V('adresse-changee','adresse changée ('+o.moved.from+' → '+o.moved.to+')',
    "La caméra est revenue sous une autre adresse ("+o.moved.from+" → "+o.moved.to+") : TPR Live l'a retrouvée tout seul et s'est mis à jour. Cause habituelle : adresse donnée par la box (DHCP) qui change ou qui entre en conflit. Réservez l'adresse de la caméra dans la box (par sa MAC) ou fixez-la dans la caméra, hors de la plage DHCP.");
  if(macs.size>1||(o.mac0&&[...macs].some(m=>m!==o.mac0)))return V('conflit',"un autre appareil a pris son adresse",
    "Un autre appareil a pris l'adresse de la caméra (adresse MAC différente vue pendant la coupure) : conflit d'adresse IP. Fixez l'adresse de la caméra hors de la plage DHCP de la box, et cherchez l'autre appareil (téléphone, appareil d'essai).");
  if(o.pc)return V('pc','le PC a perdu son réseau',
    "Le PC lui-même a perdu un lien réseau en même temps (câble, Wi-Fi ou carte réseau du PC) : la caméra n'est probablement pas en cause. Vérifiez la mise en veille de la carte réseau et les deux cartes (Wi-Fi + câble) dans le même réseau.");
  if(pg.length>=2&&pgOk>=Math.ceil(pg.length*.6)&&tcpOk===0)return V('figee','caméra figée ou saturée',
    "La caméra répondait au ping mais ni ses services (ONVIF) ni sa vidéo : caméra figée ou saturée (trop de lecteurs en même temps, autre application). Fermez les autres lecteurs et relancez-la.");
  if(ms>=10000&&afterMove(o.ctx))return V('alimentation','alimentation suspecte : coupée juste après un mouvement',
    'Coupée juste après un mouvement de la caméra, pendant '+dur(ms)+", puis revenue à la même adresse : ses moteurs ont sans doute demandé plus de courant que le bloc d'alimentation ne peut en donner. Prenez un bloc de même tension avec plus d'ampères ; en attendant, activez « Limiter les mouvements ».");
  if(ms<25000)return V('lien-court','lien instable',
    'Coupure courte ('+dur(ms)+") puis retour à la même adresse : lien instable (câble ou fiche RJ45, port du switch, Wi-Fi).");
  if(ms<=180000)return V('redemarrage','la caméra a sans doute redémarré',
    'Coupure de '+dur(ms)+" puis retour à la même adresse"+(o.mac0&&o.mac1&&o.mac0===o.mac1?' et la même MAC':'')+" : la caméra a sans doute redémarré (alimentation PoE, câble, chaleur, plantage). Au retour, regardez si elle refait son tour d'initialisation.");
  return V('longue','coupure longue','Coupure longue ('+dur(ms)+') : alimentation, câble ou switch coupé.')}
function createBlackbox({dir,keep=200}={}){
  const f=dir?path.join(dir,'camera-coupures.jsonl'):null;let mem=[];
  if(f)try{mem=fs.readFileSync(f,'utf8').split('\n').filter(Boolean).map(l=>{try{return JSON.parse(l)}catch{return null}}).filter(Boolean).slice(-keep)}catch{}
  const add=r=>{mem.push(r);let cut=false;if(mem.length>keep){mem=mem.slice(-keep);cut=true}
    if(!f)return;try{fs.mkdirSync(dir,{recursive:true});
      if(cut)fs.writeFileSync(f,mem.map(x=>JSON.stringify(x)).join('\n')+'\n',{mode:0o600});else fs.appendFileSync(f,JSON.stringify(r)+'\n',{mode:0o600})}catch{}};
  const list=(n=50)=>mem.slice(-n).reverse();
  const p2=v=>String(v).padStart(2,'0');
  const text=(n=20)=>mem.length?list(n).map(x=>{const d=new Date(x.t);
    return p2(d.getDate())+'/'+p2(d.getMonth()+1)+' '+p2(d.getHours())+':'+p2(d.getMinutes())+':'+p2(d.getSeconds())+' · '+x.name+' ('+x.host+') · coupée '+dur(x.ms)+' · '+(x.v?x.v.text:'')+
      (x.ctx?' · contexte '+JSON.stringify(x.ctx):'')+(x.s&&x.s.length?' · mesures [s, ping, port, MAC] '+JSON.stringify(x.s):'')}).join('\n'):'Aucune coupure enregistrée.';
  return{add,list,text}}
module.exports={verdict,createBlackbox,dur};
