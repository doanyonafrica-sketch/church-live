/* Test du délai de sécurité des mouvements PTZ (camera.js) : l'ordre de mouvement porte un « Timeout » pour que la caméra s'arrête SEULE si le lien tombe ;
   une caméra qui refuse l'élément reçoit l'ordre sans (et on s'en souvient) ; une panne réseau ne fait rien conclure. */
const assert=require('assert'),http=require('http');
const {PTZ}=require('../camera');
const FAULT='<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body><s:Fault><s:Code><s:Value>s:Sender</s:Value></s:Code><s:Reason><s:Text xml:lang="en">Invalid argument</s:Text></s:Reason></s:Fault></s:Body></s:Envelope>';
const OKX='<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body><tptz:ContinuousMoveResponse xmlns:tptz="http://www.onvif.org/ver20/ptz/wsdl"/></s:Body></s:Envelope>';
(async()=>{
  const got=[];let mode='ok';   /* ok | timeout (refuse l'élément Timeout) | all (refuse tout) | drop (coupe la connexion) */
  const srv=http.createServer((q,r)=>{let b='';q.on('data',d=>b+=d);q.on('end',()=>{got.push(b);
    if(mode==='drop')return q.socket.destroy();
    const bad=mode==='all'||(mode==='timeout'&&/Timeout/.test(b));
    r.writeHead(bad?500:200,{'Content-Type':'application/soap+xml'});r.end(bad?FAULT:OKX)})});
  await new Promise(r=>srv.listen(0,'127.0.0.1',r));
  const mkS=()=>({c:{user:'',pass:'',host:'127.0.0.1'},ptz:'http://127.0.0.1:'+srv.address().port+'/onvif/ptz',ptzToken:'Profile_1'});
  /* 1. caméra normale : l'ordre porte le délai (2 s au manche, 1 s pour une impulsion) */
  let s=mkS();await PTZ.move(s,0.5,-0.25,0);
  assert.strictEqual(got.length,1);assert(/<tptz:Timeout>PT2S<\/tptz:Timeout><\/tptz:ContinuousMove>/.test(got[0]),'délai de 2 s à la fin de ContinuousMove');
  assert(/<tptz:Velocity><tt:PanTilt x="0.5" y="-0.25"\/>/.test(got[0]),'vitesse inchangée');assert(!s.c.noTimeout);
  await PTZ.move(s,0,0,1,1);assert(/PT1S/.test(got[1]),'impulsion : 1 s');
  /* 2. caméra qui refuse le délai : ordre rejoué sans, puis on s'en souvient */
  got.length=0;mode='timeout';s=mkS();await PTZ.move(s,1,0,0);
  assert.strictEqual(got.length,2);assert(/Timeout/.test(got[0])&&!/Timeout/.test(got[1]),'refusé avec, accepté sans');assert.strictEqual(s.c.noTimeout,true);
  got.length=0;await PTZ.move(s,1,0,0);assert.strictEqual(got.length,1);assert(!/Timeout/.test(got[0]),'ensuite : directement sans délai');
  /* 3. la caméra refuse tout : erreur, rien n'est retenu */
  mode='all';got.length=0;s=mkS();await assert.rejects(PTZ.move(s,1,0,0));assert.strictEqual(got.length,4,'avec ou sans délai, avec ou sans zoom');assert(!s.c.noTimeout&&!s.c.noZoom,'on ne conclut rien si l\'ordre sans délai échoue aussi');
  /* 4. panne réseau : erreur, pas de second essai sans délai, rien n'est retenu */
  mode='drop';got.length=0;s=mkS();await assert.rejects(PTZ.move(s,1,0,0));assert(got.length>=1&&got.length<=2&&got.every(b=>/Timeout/.test(b)),'une panne réseau n\'est pas un refus du délai (au plus un renvoi, identique)');assert(!s.c.noTimeout);
  console.log('OK délai de sécurité : Timeout dans l\'ordre, refus géré et mémorisé, panne réseau sans effet');
  console.log('TESTS DU DÉLAI DE SÉCURITÉ PTZ PASSENT');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
