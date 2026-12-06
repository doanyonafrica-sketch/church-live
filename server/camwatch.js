/* Veille de connexion des caméras IP : repère une caméra qui était connectée puis ne répond plus, et la relance toute seule dès son retour.
   - Toutes les quelques secondes, chaque caméra est testée par une simple ouverture de port (aucun flux vidéo, aucune charge pour la caméra).
   - « Coupée » après `need` échecs de suite (évite de s'alarmer pour un raté isolé) ; seulement si elle avait été vue connectée avant :
     une caméra qui n'a jamais répondu depuis le lancement n'est pas une « coupure ».
   - Au retour : `onBack(id, ms)` est appelé (le serveur oublie les anciennes sessions, arrête les anciens flux et relit la liste des dômes) et le retour est
     gardé dans `status()` (champ `rec`), pour que la fenêtre du PC envoie une notification. Sans dépendance. */
'use strict';
function createWatch({list,alive,onBack=()=>{},need=2,now=Date.now}){
  const m=new Map();   /* id → {up: true | false | null (jamais vue), fails, failAt, downAt, rec} */
  let busy=null;
  async function run(){
    const cs=list();for(const id of [...m.keys()])if(!cs.some(c=>c.id===id))m.delete(id);
    await Promise.all(cs.map(async c=>{
      const s=m.get(c.id)||{up:null,fails:0,failAt:0,downAt:0,rec:null};m.set(c.id,s);
      let up=false;try{up=!!await alive(c)}catch{}
      if(up){
        const was=s.up;s.fails=0;s.up=true;
        if(was===false){const ms=now()-s.downAt;s.rec={at:now(),ms};try{onBack(c.id,ms)}catch{}}}
      else{
        if(++s.fails===1)s.failAt=now();
        if(s.fails>=need&&s.up===true){s.up=false;s.downAt=s.failAt}}}))}
  /* Un seul passage à la fois : si le précédent dure encore (caméra très lente), on le réutilise */
  const tick=()=>busy||(busy=run().finally(()=>{busy=null}));
  const status=()=>list().map(c=>{const s=m.get(c.id)||{};
    return{id:c.id,name:c.name,state:s.up===true?'up':s.up===false?'down':'unknown',downAt:s.up===false?s.downAt:0,rec:s.rec||null,now:now()}});
  return{tick,status};
}
module.exports={createWatch};
