/* Test de la veille de connexion des caméras (camwatch.js) : coupure seulement après 2 échecs de suite et seulement si la caméra avait été vue,
   relance + trace du retour (durée de la coupure), pas de fausse alerte, caméra supprimée oubliée. */
const assert=require('assert');
const {createWatch}=require('../camwatch');
(async()=>{
  let t=1000,cams=[{id:'a',name:'Dôme'},{id:'b',name:'Chaire'}];const up={a:true,b:false},back=[];
  const w=createWatch({list:()=>cams,alive:async c=>up[c.id],onBack:(id,ms)=>back.push([id,ms]),now:()=>t});
  const st=id=>w.status().find(x=>x.id===id);
  await w.tick();assert.strictEqual(st('a').state,'up');assert.strictEqual(st('b').state,'unknown','jamais vue : ce n\'est pas une coupure');
  /* un raté isolé ne compte pas */
  up.a=false;t+=5000;await w.tick();assert.strictEqual(st('a').state,'up');up.a=true;t+=5000;await w.tick();assert.strictEqual(st('a').state,'up');assert.strictEqual(back.length,0);
  /* coupure : 2 échecs de suite ; la coupure date du premier échec */
  up.a=false;t+=5000;await w.tick();t+=5000;await w.tick();
  assert.strictEqual(st('a').state,'down');assert.strictEqual(st('a').downAt,t-5000,'coupure datée du premier échec');assert.strictEqual(st('a').rec,null);
  /* une caméra jamais vue reste « inconnue » même après des échecs */
  t+=5000;await w.tick();assert.strictEqual(st('b').state,'unknown');
  /* retour : relance appelée une fois, durée gardée */
  up.a=true;t+=20000;await w.tick();
  assert.strictEqual(st('a').state,'up');assert.deepStrictEqual(back,[['a',30000]]);assert.strictEqual(st('a').rec.ms,30000);assert.strictEqual(st('a').rec.at,t);
  t+=5000;await w.tick();assert.strictEqual(back.length,1,'pas de seconde relance tant qu\'elle reste connectée');
  /* deuxième coupure puis retour : nouvelle trace */
  up.a=false;t+=5000;await w.tick();t+=5000;await w.tick();up.a=true;t+=5000;await w.tick();assert.strictEqual(back.length,2);assert(st('a').rec.at===t);
  /* une caméra vue connectée à son tour */
  up.b=true;t+=5000;await w.tick();assert.strictEqual(st('b').state,'up');
  /* erreur dans le test de connexion = échec ; erreur dans onBack = sans effet sur la veille */
  up.b=false;t+=5000;await w.tick();t+=5000;await w.tick();assert.strictEqual(st('b').state,'down');
  const w2=createWatch({list:()=>cams,alive:async c=>{if(c.id==='b')throw new Error('x');return true},onBack:()=>{throw new Error('boum')},now:()=>t});
  await w2.tick();await w2.tick();assert.strictEqual(w2.status().find(x=>x.id==='b').state,'unknown');
  /* caméra supprimée : oubliée */
  cams=[cams[0]];await w.tick();assert.strictEqual(w.status().length,1);
  /* deux passages en même temps : un seul test */
  let n=0;const w3=createWatch({list:()=>cams,alive:async()=>{n++;await new Promise(r=>setTimeout(r,30));return true}});
  await Promise.all([w3.tick(),w3.tick()]);assert.strictEqual(n,1);
  console.log('OK veille : coupure après 2 échecs, retour relancé et daté, jamais vue ignorée, un passage à la fois');
  console.log('TESTS DE LA VEILLE DE CONNEXION PASSENT');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
