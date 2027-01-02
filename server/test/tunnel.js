/* Tunnel gratuit (server/tunnel.js) avec un FAUX client SSH (un petit programme Node) : adresse lue, adresse étrangère refusée,
   arrêt, relance après une coupure (nouvelle adresse signalée), échec de démarrage, OpenSSH absent, port invalide. Aucun accès Internet. */
const assert=require('assert'),tunnel=require('../tunnel');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(f,ms=4000,why='')=>{const t=Date.now();while(Date.now()-t<ms){if(await f())return;await wait(20)}throw new Error('délai dépassé : '+why)};
const node=js=>({cmd:process.execPath,args:['-e',js]});
(async()=>{
  assert.strictEqual(tunnel.URL_RE.exec('x https://abc-12.lhr.life tunneled')[1],'abc-12.lhr.life');
  assert(!tunnel.URL_RE.exec('https://evil.example/lhr.life')&&!tunnel.URL_RE.exec('https://x.lhr.life.evil.com/'),'adresses étrangères refusées');
  assert.strictEqual(tunnel.URL_RE.exec('custom domains go to https://admin.localhost.run/ then https://abc-12.lhr.life')[1],'abc-12.lhr.life','l\'adresse d\'administration du message d\'accueil n\'est pas celle du tunnel');
  /* 1. cas normal puis arrêt */
  const ev=[];let t=tunnel.create({command:()=>node("console.error('** tunnel **');console.log('https://abc-12.lhr.life tunneled with tls termination');setInterval(()=>{},1000)"),log:(e,d)=>ev.push(d.state)});
  assert.strictEqual(t.status().state,'off');t.start(8080);assert.strictEqual(t.status().state,'starting');
  await until(()=>t.status().state==='up',4000,'tunnel ouvert');
  let s=t.status();assert.strictEqual(s.url,'https://abc-12.lhr.life');assert.strictEqual(s.host,'abc-12.lhr.life');assert.strictEqual(s.changes,0);
  t.stop();assert.strictEqual(t.status().state,'off');assert.strictEqual(t.status().url,'');assert.deepStrictEqual(ev,['starting','up'],'états notés dans le journal');
  /* 2. adresse d'un autre service : jamais acceptée */
  t=tunnel.create({command:()=>node("console.log('https://evil.example/ pwned');setInterval(()=>{},1000)")});t.start(8080);await wait(500);assert.strictEqual(t.status().state,'starting');t.stop();
  /* 3. coupure : relance toute seule avec une autre adresse, signalée */
  let n=0;t=tunnel.create({retryMs:50,command:()=>node(n++===0?"console.log('https://aaa.lhr.life');setTimeout(()=>process.exit(1),150)":"console.log('https://bbb.lhr.life');setInterval(()=>{},1000)")});
  t.start(8080);await until(()=>t.status().host==='aaa.lhr.life',3000,'première adresse');
  await until(()=>t.status().host==='bbb.lhr.life',4000,'nouvelle adresse après la coupure');assert.strictEqual(t.status().changes,1,'changement d\'adresse signalé');t.stop();
  /* 4. le client s'arrête tout de suite (refus du service) : message clair et nouveaux essais */
  n=0;t=tunnel.create({retryMs:40,command:()=>{n++;return node("console.error('Permission denied (publickey).');process.exit(255)")}});t.start(8080);
  await until(()=>n>=3&&t.status().state==='error',4000,'nouveaux essais');s=t.status();assert.strictEqual(s.state,'error',JSON.stringify(s));assert(/Permission denied/.test(s.error),s.error);t.stop();
  /* 5. OpenSSH absent */
  t=tunnel.create({retryMs:1e6,command:()=>({cmd:'tpr-ssh-introuvable-xyz',args:[]})});t.start(8080);await until(()=>t.status().state==='error',3000,'erreur');assert(/OpenSSH/.test(t.status().error),t.status().error);t.stop();
  /* 6. port invalide, arrêt idempotent */
  assert.throws(()=>t.start(0),/port invalide/);assert.throws(()=>t.start('80'),/port invalide/);t.stop();t.stop();
  console.log('tunnel : OK');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
