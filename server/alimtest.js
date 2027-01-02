/* « Tester l'alimentation » d'une caméra PTZ : une expérience, pas une supposition.
   Trois séries de : repos, mouvement lent, mouvement fort (rotation + inclinaison + zoom, avec des allers-retours). La connexion de la caméra est vérifiée chaque seconde.
   Si elle ne coupe que lorsqu'elle bouge, à chaque série, la cause est du côté du courant (bloc, fiche ou câble) ; si elle coupe aussi au repos, les moteurs n'y sont pour rien.
   Refait après avoir changé le bloc, le test prouve si c'était bien lui. Sans dépendance ; judge() est pur (testé). */
'use strict';
const {softMove}=require('./alim');
const PH=['repos','lent','fort'],NAME={repos:'au repos',lent:'en mouvement lent',fort:'en mouvement rapide'};
const DEF={rounds:3,phase:30000,settle:6000,poll:1000,fails:3,back:240000,stable:15000,step:600,turn:2500};
const count=r=>{const o={};for(const p of PH){const a=(r||[]).filter(x=>x.p===p);o[p]={n:a.length,cut:a.filter(x=>x.cut).length}}return o};
const part=o=>PH.filter(p=>o[p].n).map(p=>NAME[p]+' : '+o[p].cut+' coupure'+(o[p].cut>1?'s':'')+' sur '+o[p].n).join(' ; ');
/* r : [{p:'repos'|'lent'|'fort', cut, ms}]. before : dernier test fait avec l'ancien bloc. → {code, title, text} ; code 'mouvement' = prouvé par la mesure */
function judge(r,before){
  const o=count(r),{repos:R,lent:L,fort:F}=o,V=(code,title,text)=>({code,title,text:text+' Mesuré : '+part(o)+'.'});
  if(R.n<2||F.n<2)return V('incomplet','Test incomplet','Trop peu de mesures pour conclure : relancez le test en entier.');
  const cuts=R.cut+L.cut+F.cut;
  if(!cuts)return before&&before.code==='mouvement'
    ?V('repare','Prouvé : c\'était bien l\'alimentation','Avec l\'ancien bloc la caméra coupait en bougeant, avec le nouveau elle ne coupe plus.')
    :V('tient','La caméra tient','Elle n\'a pas coupé, même en bougeant vite : pendant ce test, l\'alimentation a suffi. Si elle coupe seulement le soir ou après des heures, refaites le test à ce moment-là (éclairage infrarouge, chaleur).');
  if(!R.cut&&F.cut>=2&&F.cut*3>=F.n*2)return V('mouvement','Les mouvements font couper la caméra','Elle tient au repos et coupe quand ses moteurs forcent : le courant ne suit pas. Cause : bloc trop faible, ou fiche ou câble d\'alimentation abîmé.'
    +(L.n&&!L.cut?' Lentement, elle tient : « Limiter les mouvements » suffit en attendant un bloc plus fort.':' Même lentement, elle coupe : ne la bougez pas pendant un culte avant d\'avoir changé le bloc.'));
  if(R.cut>=2||(R.cut&&R.cut/R.n>=F.cut/F.n))return V('repos','La caméra coupe aussi au repos','Les mouvements ne sont pas la cause principale : vérifiez le câble réseau et sa fiche, le port du switch, puis le bloc lui-même (il peut être en fin de vie).');
  return V('douteux','Résultat pas assez net','Il y a eu des coupures, mais pas assez régulières pour conclure. Relancez le test.')}
/* io : {alive():bool, ready():bool (la caméra obéit de nouveau), move({x,y,z}), halt(), sig():empreinte du réseau du PC}. log(état) à chaque étape */
function createTest(io,opt={}){
  const T={...DEF,...opt},st={running:true,round:1,rounds:T.rounds,phase:'',left:0,waiting:false,r:[],stop:''},t0=Date.now();
  const sleep=ms=>new Promise(r=>setTimeout(r,ms)),ok=async f=>{try{return !!await f()}catch{return false}};
  const sig0=io.sig?io.sig():'';
  const total=()=>T.rounds*PH.length*(T.phase+T.settle);
  let oks=0,sent=0;
  async function phase(p){
    st.phase=p;const t=Date.now(),end=t+T.phase;let bad=0,badAt=0,busy=false,drv=null;
    if(p!=='repos'){const go=()=>{if(busy||st.stop)return;busy=true;sent++;
        const d=Math.floor((Date.now()-t)/T.turn)%2?-1:1,m=p==='lent'?softMove({x:d,y:0,z:0}):{x:d,y:d*.6,z:d};
        Promise.resolve().then(()=>io.move(m)).then(()=>{oks++},()=>{}).finally(()=>{busy=false})};go();drv=setInterval(go,T.step)}
    let cut=false;
    while(!st.stop&&Date.now()<end+T.settle){
      if(drv&&Date.now()>=end){clearInterval(drv);drv=null;Promise.resolve().then(io.halt).catch(()=>{})}
      const a=await ok(io.alive);
      if(a)bad=0;else{if(!bad)badAt=Date.now();if(++bad>=T.fails){cut=true;break}}
      st.left=Math.max(0,total()-(st.done*(T.phase+T.settle))-Math.min(T.phase+T.settle,Date.now()-t));
      await sleep(T.poll)}
    if(drv){clearInterval(drv);Promise.resolve().then(io.halt).catch(()=>{})}
    if(st.stop)return;
    if(io.sig&&io.sig()!==sig0){st.stop='le réseau du PC a changé pendant le test';return}
    if(!cut){st.r.push({p,cut:false});return}
    const x={p,cut:true,ms:0};st.r.push(x);st.waiting=true;
    let since=0;
    while(!st.stop){
      const now=Date.now();
      if(await ok(io.alive)){if(!since){since=now;x.ms=now-badAt}if(now-since>=T.stable&&await ok(io.ready))break}
      else since=0;
      if(now-badAt>T.back){x.ms=now-badAt;st.stop='la caméra n\'est pas revenue : débranchez puis rebranchez son alimentation';break}
      await sleep(T.poll)}
    st.waiting=false}
  st.done=0;
  const done=(async()=>{
    for(let k=1;k<=T.rounds&&!st.stop;k++){st.round=k;for(const p of PH){await phase(p);st.done++;if(st.stop)break}
      if(!st.stop&&sent&&!oks)st.stop='la caméra refuse les ordres de mouvement'}
    st.running=false;try{await io.halt()}catch{}
    return{r:st.r,stop:st.stop,ms:Date.now()-t0}})();
  return{done,cancel:why=>{if(st.running&&!st.stop)st.stop=why||'arrêté'},
    status:()=>({running:st.running,round:st.round,rounds:st.rounds,phase:NAME[st.phase]||'',left:Math.round(st.left/1000),waiting:st.waiting,r:st.r.map(x=>({p:x.p,cut:x.cut,ms:x.ms||0})),text:part(count(st.r))})}}
module.exports={createTest,judge,count,DEF};
