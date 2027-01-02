/* Veille de connexion des caméras IP + boîte noire (voir blackbox.js).
   - Au quotidien : UNE seule connexion légère par caméra à chaque passage (aucun flux vidéo, aucune charge pour la caméra).
   - Dès le premier raté : mesures détaillées (ping, ports, adresse MAC vue, réseau du PC) à chaque passage, jusqu'au retour.
   - « Coupée » après `need` échecs de suite, seulement si la caméra avait été vue connectée (jamais vue = pas une coupure). Un raté isolé est compté à part (`blips`), sans alerte.
   - Identité : une adresse qui répond n'est pas forcément la caméra. Sa MAC (table ARP) est apprise puis revérifiée ; une MAC différente = un autre appareil a pris l'adresse : la caméra reste « coupée ».
   - Adresse changée : coupée depuis `findAfter` ms, la caméra est cherchée (`find`) ; trouvée ailleurs, `onMoved` met son adresse à jour.
     Même chose pour une caméra qui n'a JAMAIS répondu depuis le lancement (adresse changée pendant que TPR Live était fermé, PC redémarré…) : elle reste « inconnue »
     (ce n'est pas une coupure) mais est cherchée aussi, moins souvent (`absentEvery`), tant que son identité (MAC ou identifiant ONVIF) est connue.
   - Reprise douce : le retour n'est confirmé qu'après `calm` ms de réponses continues ; alors `onBack(id, ms, enregistrement)` relance tout (sessions, flux, dômes)
     et le retour est gardé dans `status()` (champ `rec`) pour que la fenêtre du PC envoie une notification.
   Sans dépendance. */
'use strict';
const {verdict}=require('./blackbox'),{afterMove}=require('./alim');
const sa=async(f,d=null)=>{try{return await f()}catch{return d}};
function createWatch({list,alive,probe=null,ident=null,find=null,learn=()=>{},context=()=>null,sig=()=>'',
  onDown=()=>{},onBack=()=>{},onMoved=()=>{},onBlip=()=>{},onUp=()=>{},onAbsent=()=>{},need=2,calm=0,findAfter=12000,findEvery=20000,absentEvery=60000,keep=40,now=Date.now}){
  const m=new Map();   /* id → {up: true | false | null (jamais vue), fails, failAt, downAt, back (1er signe de retour), rec, moved, conflict, S (mesures), pc, …} */
  let busy=null;
  const fresh=()=>({up:null,fails:0,failAt:0,downAt:0,back:0,rec:null,moved:null,conflict:null,S:[],pc:false,sig:'',ctx:null,host:'',k:0,learn:0,lastFind:0,blips:0});
  const sample=(s,p)=>{s.S.push({t:now()-s.failAt,ping:p.ping==null?null:!!p.ping,tcp:!!p.tcp,mac:p.mac||null});if(s.S.length>keep)s.S.splice(10,1)};
  function confirm(c,s,idn,sg){
    const ms=s.back-s.downAt,mac0=c.mac||null,mac1=idn&&idn.mac||null;
    const v=verdict({ms,samples:s.S,mac0,mac1,moved:s.moved,pc:s.pc,ctx:s.ctx});
    const rec={t:s.downAt,ms,id:c.id,name:c.name,host:c.host,v,moved:s.moved,pc:s.pc,mac0,mac1,n:s.S.length,
      s:s.S.map(x=>[Math.round(x.t/1000),x.ping==null?'-':x.ping?1:0,x.tcp?1:0,x.mac||'']),ctx:s.ctx};
    s.rec={at:now(),ms,v,moved:s.moved};
    s.up=true;s.fails=0;s.back=0;s.S=[];s.moved=null;s.conflict=null;s.sig=sg;
    try{onBack(c.id,ms,rec)}catch{}}
  /* Cause visible dès la coupure (le verdict complet n'arrive qu'au retour, qui peut ne jamais venir) */
  const hint=s=>{if(s.conflict)return'un autre appareil répond à son adresse';if(s.pc)return'le PC a perdu son réseau';if(afterMove(s.ctx))return'coupée juste après un mouvement : alimentation suspecte (bloc trop faible ?)';const p=s.S.filter(x=>x.ping!=null);
    return!p.length?'ne répond plus':p.some(x=>x.ping)?'répond au ping mais plus ses services (caméra figée, saturée ou en redémarrage)':'ne répond plus du tout, même au ping (alimentation, câble, switch ou Wi-Fi)'};
  async function one(c){
    const s=m.get(c.id)||fresh();m.set(c.id,s);s.k++;
    if(s.host!==c.host){s.host=c.host;s.learn=0}
    const sg=String(await sa(()=>sig(c),''));
    let up=!!await sa(()=>alive(c),false),idn=null,imp=null;
    /* Identité : à la première vue, au retour, tant qu'elle est inconnue (4 essais), puis environ une fois par minute */
    if(up&&ident){
      const unknown=!c.mac||!c.uuid;
      if(s.up!==true||!!s.conflict||(unknown&&s.learn<4)||s.k%12===0){
        const full=unknown&&s.learn<4;if(full)s.learn++;
        idn=await sa(()=>ident(c,full));
        if(idn&&idn.mac&&c.mac&&idn.mac!==c.mac){up=false;imp=idn.mac;s.conflict=imp}
        else{s.conflict=null;if(idn&&(idn.mac||idn.uuid))await sa(()=>learn(c,idn))}}}
    if(up){
      if(s.up===false){   /* de retour : on attend `calm` ms de calme avant de tout relancer */
        if(!s.back)s.back=now();
        if(now()-s.back>=calm)confirm(c,s,idn,sg)}
      else{
        if(s.up===true&&s.fails>0){s.blips++;try{onBlip(c.id,{n:s.fails,ctx:s.ctx})}catch{}}   /* raté isolé : pas une coupure */
        if(s.up===null){const mv=s.moved;s.moved=null;try{onUp(c.id,{moved:mv})}catch{}}
        s.up=true;s.fails=0;s.S=[];s.sig=sg}
      return}
    s.back=0;
    if(++s.fails===1){s.failAt=now();s.S=[];s.pc=false;s.ctx=await sa(()=>context(c),null)}
    if(sg&&s.sig&&sg!==s.sig)s.pc=true;   /* la carte réseau du PC qui dessert la caméra a changé ou disparu */
    if(s.up!==null){
      if(imp)sample(s,{ping:null,tcp:true,mac:imp});
      else if(probe){const p=await sa(()=>probe(c),null);if(p)sample(s,p)}}
    if(s.fails>=need&&s.up===true){s.up=false;s.downAt=s.failAt;s.lastFind=0;try{onDown(c.id,{at:s.downAt,ctx:s.ctx,why:hint(s)})}catch{}}
    else if(s.fails===need&&s.up===null)try{onAbsent(c.id,{why:imp?'un autre appareil répond à son adresse':'aucune réponse'})}catch{}
    /* Recherche d'une nouvelle adresse : caméra coupée (toutes les `findEvery`) ou jamais vue depuis le lancement (toutes les `absentEvery`) */
    const lost=s.up===false?s.downAt:(s.up===null&&s.fails>=need?s.failAt:0);
    if(lost&&find&&now()-lost>=findAfter&&now()-s.lastFind>=(s.up===false?findEvery:absentEvery)){
      s.lastFind=now();s.searching=true;const r=await sa(()=>find(c));s.searching=false;
      if(r&&r.host&&r.host!==c.host){s.moved={at:now(),from:c.host,to:r.host};try{onMoved(c.id,s.moved)}catch{}}}}
  async function run(){
    const cs=list();for(const id of [...m.keys()])if(!cs.some(c=>c.id===id))m.delete(id);
    await Promise.all(cs.map(c=>one(c).catch(()=>{})))}
  /* Un seul passage à la fois : si le précédent dure encore (caméra très lente), on le réutilise */
  const tick=()=>busy||(busy=run().finally(()=>{busy=null}));
  const status=()=>list().map(c=>{const s=m.get(c.id)||{};
    return{id:c.id,name:c.name,state:s.up===true?'up':s.up===false?'down':'unknown',downAt:s.up===false?s.downAt:0,rec:s.rec||null,
      absent:s.up===null&&s.fails>=need,searching:!!s.searching,moved:s.up===true?null:s.moved||null,
      conflict:s.up===false?s.conflict||null:null,why:s.up===false?hint(s):'',sus:s.up===false&&!s.conflict&&!s.pc&&afterMove(s.ctx),back:s.up===false?s.back||0:0,blips:s.blips||0,now:now()}});
  return{tick,status};
}
module.exports={createWatch};
