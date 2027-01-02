/* Alimentation des caméras PTZ. Aucune caméra ne dit au PC combien de courant elle reçoit : on le DÉDUIT.
   Une caméra mal alimentée s'éteint quand ses moteurs démarrent (ils demandent le plus de courant), redémarre, puis revient toute seule une minute après.
   Coupures qui tombent juste après un mouvement, plusieurs fois = alimentation suspecte. Si l'opérateur donne les chiffres du bloc et de la caméra, le calcul est direct.
   Fonctions pures (testées), sans dépendance. */
'use strict';
const NEAR=15,DAY=86400e3,WEEK=7*DAY;   /* NEAR : secondes entre le dernier mouvement et la coupure (la veille passe toutes les 5 s, et attend les ports qui ne répondent plus) */
const MOVES=/^(move|pulse|goto|home)$/;
/* La coupure a-t-elle commencé juste après un mouvement ? (ctx : ce que faisait TPR Live ; les anciens enregistrements n'ont que la dernière commande) */
const afterMove=x=>!!x&&('moveAgo' in x?x.moveAgo!=null&&x.moveAgo<=NEAR:MOVES.test(x.ptz||'')&&x.ptzAgo!=null&&x.ptzAgo<=NEAR);
/* Bloc d'alimentation : volts et ampères écrits dessus, et consommation maximale de la caméra en watts (étiquette ou notice). 0 = inconnu */
const CAP={v:60,a:20,w:300};
function cleanPsu(p){const o={v:0,a:0,w:0},q=p||{};for(const k in CAP){const n=+String(q[k]||'').replace(',','.');if(n>0&&n<=CAP[k])o[k]=Math.round(n*100)/100}return o}
const fr=n=>String(Math.round(n*10)/10).replace('.',',');
const EXCLU=new Set(['adresse-changee','conflit','pc']);   /* causes connues, sans rapport avec le courant */
/* recs : coupures de CETTE caméra (boîte noire). since : on ne regarde pas avant (bloc changé). limit : mouvements déjà limités
   test : dernier « Tester l'alimentation » fait avec ce bloc (voir alimtest.js) : une mesure, elle passe avant la déduction
   → {level:'ok'|'possible'|'probable'|'insuffisant', base:'mesure'|'calcul'|'deduit', n, nMove, last, have, text} */
function assess(recs,o={}){const a=judgeAll(recs,o);return{base:'deduit',...a}}
function judgeAll(recs,{psu,since=0,limit=false,now=Date.now(),test=null}={}){
  const p=cleanPsu(psu),have=p.v*p.a,R=(recs||[]).filter(r=>r&&r.t>=Math.max(since,now-WEEK)&&!(r.v&&EXCLU.has(r.v.code))),M=R.filter(r=>afterMove(r.ctx));
  const day=R.filter(r=>r.t>=now-DAY&&r.ms>=25000&&r.ms<=180000).length;   /* durée typique d'un redémarrage */
  const o={n:R.length,nMove:M.length,have:Math.round(have*10)/10,last:0},last=a=>a.reduce((m,r)=>Math.max(m,r.t),0);
  const s=M.length>1?'s':'',vu=M.length+' coupure'+s+' sur '+R.length+' juste après un mouvement (7 derniers jours)';
  const change=' Solution : un bloc de même tension ('+(p.v?fr(p.v)+' V':'celle écrite sur la caméra')+') avec plus d\'ampères'+(p.w&&p.v?', au moins '+fr(p.w*1.25/p.v)+' A':'')+'.';
  if(have&&p.w&&have<p.w)return{...o,level:'insuffisant',base:'calcul',last:last(M),text:'Bloc trop faible : il donne '+fr(have)+' W ('+fr(p.v)+' V × '+fr(p.a)+' A), la caméra peut en demander '+fr(p.w)+' W.'+(M.length?' '+vu+'.':'')+change};
  if(test&&test.code==='mouvement')return{...o,level:'probable',base:'mesure',last:Math.max(last(M),test.t||0),text:'Testé : la caméra tient au repos et coupe quand elle bouge.'+change+' Vérifiez aussi la fiche et le câble d\'alimentation.'};
  if(M.length>=2&&M.length*2>=R.length)return{...o,level:'probable',last:last(M),text:'Alimentation probablement trop faible : '+vu+'.'+(limit?' Et cela malgré les mouvements limités.':'')+change+' Vérifiez aussi la fiche et la longueur du câble.'};
  if(M.length)return{...o,level:'possible',last:last(M),text:'Alimentation à surveiller : '+vu+'. Si cela se reproduit, le bloc est sans doute trop faible.'};
  if(day>=3)return{...o,level:'possible',last:last(R),text:'La caméra a redémarré '+day+' fois en 24 h, sans mouvement juste avant : bloc fatigué, fiche mal enfoncée, éclairage infrarouge de nuit, ou chaleur.'};
  if(have&&p.w&&have<p.w*1.2)return{...o,level:'possible',base:'calcul',text:'Bloc juste : '+fr(have)+' W pour une caméra qui peut en demander '+fr(p.w)+'. Gardez 20 à 25 % de marge.'};
  return{...o,level:'ok',text:have&&p.w?'Bloc suffisant : '+fr(have)+' W pour '+fr(p.w)+' W demandés au plus.':R.length?'Aucune coupure liée à un mouvement.':'Aucune coupure ces 7 derniers jours.'}}
/* ── Mouvements limités ── Moins de courant demandé d'un coup : vitesse plafonnée, et jamais la rotation et le zoom en même temps (un moteur de moins). */
const MAX=.35,GO=.25,DWELL=30;
function softMove(b){
  const c=v=>Math.max(-1,Math.min(1,+v||0)),x=c(b.x),y=c(b.y),z=c(b.z),n=Math.hypot(x,y);
  if(n>0){const k=Math.min(1,MAX/n);return{x:x*k,y:y*k,z:0,k}}
  const k=z?Math.min(1,MAX/Math.abs(z)):1;return{x:0,y:0,z:z*k,k}}
module.exports={afterMove,assess,cleanPsu,softMove,MAX,GO,DWELL,NEAR};
