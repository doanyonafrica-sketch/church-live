/* Journal des caméras PTZ : connexion, absence, coupure avec cause, retour, et leur présence dans le rapport. Sans dépendance. */
const assert=require('assert');
const {createWatch}=require('../camwatch'),{summarize}=require('../journal');
(async()=>{
  let t=Date.now()-600000;const up={a:true,b:false},got=[];
  const w=createWatch({list:()=>[{id:'a',name:'Dôme'},{id:'b',name:'Chaire'}],alive:async c=>up[c.id],probe:async()=>({ping:false,tcp:false}),now:()=>t,
    onUp:id=>got.push(['up',id]),onAbsent:id=>got.push(['absent',id]),onDown:(id,i)=>got.push(['down',id,i.why])});
  const go=async()=>{t+=5000;await w.tick()};
  await go();await go();await go();assert.deepStrictEqual(got,[['up','a'],['absent','b']]);
  up.a=false;await go();await go();await go();assert.strictEqual(got.length,3);assert(/même au ping/.test(got[2][2]),got[2][2]);
  console.log('OK veille : connexion, caméra jamais vue et coupure (avec cause) signalées une fois chacune');
  const e=(ev,s,d)=>({ev,t:t+s*1000,...d}),a={cam:'Dôme',id:'a1'};
  const r=summarize([e('cam-up',0,a),e('cam-down',20,{...a,since:t+10000,why:'ne répond plus'}),e('dome-flux',21,{path:'dome-a1',ready:false,why:'i/o timeout'}),
    e('cam-coupure',65,{...a,since:t+10000,ms:40000,why:'la caméra a sans doute redémarré'}),e('cam-snap',70,{...a,etat:'up'})]).text;
  for(const x of ['Caméras PTZ','Dôme','connectée','DÉCONNECTÉE : ne répond plus','image PERDUE pour OBS : i/o timeout','RECONNECTÉE après 40 s','coupures notées : 1'])assert(r.includes(x),x+'\n'+r);
  const old=summarize([e('tally',0,{cam:'ff',live:true}),e('tally',14,{cam:'ff',live:false})]).text;
  assert(old.includes('à l\'antenne jusqu\'à')&&old.includes('NON notée'),old);
  console.log(r.slice(r.indexOf('--- Caméras PTZ')));
  console.log('JOURNAL DES CAMÉRAS PTZ : TESTS PASSENT');
})().catch(e=>{console.error(e);process.exit(1)});
