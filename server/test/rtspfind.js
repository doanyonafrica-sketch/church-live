/* Test de la recherche automatique de l'adresse vidéo (RTSP) : fausses caméras sans ONVIF (HTTP 404 partout, comme une caméra réelle qui n'a que le RTSP),
   avec mot de passe Digest / Basic, adresses de marques différentes, et le branchement dans l'API (test, informations, liste des dômes WebRTC). */
const assert=require('assert'),http=require('http'),net=require('net'),crypto=require('crypto'),os=require('os'),fs=require('fs'),path=require('path');
const {find,videoOf,PATHS}=require('../rtspfind');
const {createServer}=require('../server');
const md5=s=>crypto.createHash('md5').update(s).digest('hex');
const USER='admin',PASS='s3cret!',REALM='FakeCam',NONCE0='abc123nonce';
const SDP=(codec='H264',audioOnly=false)=>'v=0\r\no=- 0 0 IN IP4 127.0.0.1\r\ns=Cam\r\nt=0 0\r\nm=audio 0 RTP/AVP 8\r\na=rtpmap:8 PCMA/8000\r\n'+(audioOnly?'':'m=video 0 RTP/AVP 96\r\na=rtpmap:96 '+codec+'/90000\r\n');

/* Fausse caméra : un seul port qui répond en HTTP (404 partout : pas d'ONVIF) et en RTSP (DESCRIBE).
   o.paths : adresses qui existent ; o.auth : 'digest' | 'basic' | 'qop' | null ; o.any : répond « 200 » à toute adresse */
function fakeCam(o){
  const st={unauth:0,failed:0,ok:0,asked:[]};
  const srv=net.createServer(s=>{
    let buf='';const NONCE=o.perConn?crypto.randomBytes(8).toString('hex'):NONCE0;   /* perConn : le défi n'est valable que sur sa connexion (MediaMTX, caméras récentes) */
    const end=v=>o.keepAlive?s.write(v):s.end(v);
    s.on('error',()=>{});
    s.on('data',d=>{buf+=d.toString('latin1');const i=buf.indexOf('\r\n\r\n');if(i<0)return;
      const head=buf.slice(0,i),first=head.split('\r\n')[0],h={};
      for(const l of head.split('\r\n').slice(1)){const k=l.indexOf(':');if(k>0)h[l.slice(0,k).toLowerCase()]=l.slice(k+1).trim()}
      if(!/^DESCRIBE /.test(first)){   /* HTTP : pas d'ONVIF ici */
        const need=+h['content-length']||0;if(buf.length-(i+4)<need)return;
        return s.end('HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')}
      buf='';
      const url=first.split(' ')[1],p=url.replace(/^rtsp:\/\/[^/]+/,'')||'/';
      st.asked.push(p);
      const deny=()=>{
        const www=o.auth==='basic'?'Basic realm="'+REALM+'"':'Digest realm="'+REALM+'"'+(o.auth==='qop'?', qop="auth"':'')+', nonce="'+NONCE+'"'+(o.algo?', algorithm="'+o.algo+'"':'');
        end('RTSP/1.0 401 Unauthorized\r\nCSeq: 1\r\nWWW-Authenticate: '+www+'\r\n\r\n')};
      if(o.auth){
        const a=h.authorization;
        if(!a){st.unauth++;return deny()}
        let good=false;
        if(/^Basic /i.test(a))good=o.auth==='basic'&&Buffer.from(a.slice(6),'base64').toString()===USER+':'+PASS;
        else{const k={};a.replace(/(\w+)=(?:"([^"]*)"|([^,\s]*))/g,(_,n,x,y)=>{k[n]=x!=null?x:y;return ''});
          const H=o.algo==='SHA-256'?(v=>crypto.createHash('sha256').update(v).digest('hex')):md5;
          const ha1=H(USER+':'+REALM+':'+PASS),ha2=H('DESCRIBE:'+k.uri);
          const want=o.auth==='qop'?H(ha1+':'+NONCE+':'+k.nc+':'+k.cnonce+':auth:'+ha2):H(ha1+':'+NONCE+':'+ha2);
          good=k.username===USER&&k.response===want&&k.uri===url&&(!o.algo||k.algorithm===o.algo)}
        if(!good){st.failed++;return deny()}
        st.ok++}
      const exists=o.any||(o.paths||[]).includes(p);
      if(!exists)return end('RTSP/1.0 404 Not Found\r\nCSeq: 1\r\n\r\n');
      const body=SDP(o.codec,o.audioOnly);
      end('RTSP/1.0 200 OK\r\nCSeq: 1\r\nContent-Type: application/sdp\r\nContent-Length: '+Buffer.byteLength(body)+'\r\n\r\n'+body)})});
  return new Promise(r=>srv.listen(0,'127.0.0.1',()=>r({srv,st,port:srv.address().port})))}
const rejects=async(fn,code,msg)=>{try{await fn()}catch(e){assert.strictEqual(e.code,code,'code '+code+' attendu, reçu '+e.code+' : '+e.message);if(msg)assert(msg.test(e.message),'message : '+e.message);return e}assert.fail('une erreur « '+code+' » était attendue')};
const api=(port,method,url,body)=>new Promise((res,rej)=>{const d=body?JSON.stringify(body):null;
  const q=http.request({host:'127.0.0.1',port,path:url,method,headers:d?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(d)}:{}},r=>{let t='';r.on('data',c=>t+=c);r.on('end',()=>{let j;try{j=JSON.parse(t)}catch{}res({status:r.statusCode,json:j})})});
  q.on('error',rej);q.end(d)});

(async()=>{
  /* ── videoOf : la piste vidéo, pas l'audio ── */
  assert.strictEqual(videoOf(SDP('H264')),'H264');assert.strictEqual(videoOf(SDP('H265')),'H265');assert.strictEqual(videoOf(SDP('HEVC')),'H265');
  assert.strictEqual(videoOf(SDP('H264',true)),'','audio seul : pas de vidéo');
  assert(PATHS.length>20&&PATHS.every(p=>p[0].startsWith('/')),'liste des adresses');

  /* ── Hikvision : Digest, flux principal et flux réduit ── */
  let c=await fakeCam({auth:'digest',paths:['/Streaming/Channels/101','/Streaming/Channels/102']});
  let r=await find({host:'127.0.0.1',user:USER,pass:PASS,ports:[c.port]});
  assert.strictEqual(r.main,'rtsp://127.0.0.1:'+c.port+'/Streaming/Channels/101');assert.strictEqual(r.sub,'rtsp://127.0.0.1:'+c.port+'/Streaming/Channels/102');assert.strictEqual(r.enc,'H264');
  assert.strictEqual(r.port,c.port);assert(!/admin|s3cret/.test(r.main),'l\'adresse trouvée ne contient pas les identifiants');
  c.srv.close();console.log('OK Hikvision : mot de passe Digest, flux principal + réduit');

  /* ── Tapo : /stream1 avec Digest « qop=auth » ── */
  c=await fakeCam({auth:'qop',paths:['/stream1']});
  r=await find({host:'127.0.0.1',user:USER,pass:PASS,ports:[c.port]});assert.strictEqual(r.main,'rtsp://127.0.0.1:'+c.port+'/stream1');assert.strictEqual(r.sub,r.main,'pas de flux réduit : le principal sert');
  c.srv.close();console.log('OK Digest avec qop=auth');

  /* ── Serveur strict (comme MediaMTX et les caméras récentes) : connexion gardée ouverte, défi valable seulement sur sa connexion, « algorithm » à répéter ── */
  for(const algo of ['MD5','SHA-256']){
    c=await fakeCam({auth:'digest',paths:['/stream1'],perConn:true,keepAlive:true,algo});
    r=await find({host:'127.0.0.1',user:USER,pass:PASS,ports:[c.port]});assert.strictEqual(r.main,'rtsp://127.0.0.1:'+c.port+'/stream1','serveur strict '+algo);
    c.srv.close()}
  c=await fakeCam({auth:'digest',paths:['/stream1'],perConn:true,keepAlive:true,algo:'MD5'});
  await rejects(()=>find({host:'127.0.0.1',user:USER,pass:'faux',ports:[c.port]}),'auth',/refusé/);assert.strictEqual(c.st.failed,1,'serveur strict : un seul essai refusé');c.srv.close();
  console.log('OK serveur strict : défi lié à la connexion, algorithm MD5 et SHA-256');

  /* ── Reolink : mot de passe Basic ; flux H.265 signalé ── */
  c=await fakeCam({auth:'basic',paths:['/h264Preview_01_main'],codec:'H265'});
  r=await find({host:'127.0.0.1',user:USER,pass:PASS,ports:[c.port]});assert.strictEqual(r.main,'rtsp://127.0.0.1:'+c.port+'/h264Preview_01_main');assert.strictEqual(r.enc,'H265');
  c.srv.close();console.log('OK mot de passe Basic, encodage H.265 reconnu');

  /* ── Sans mot de passe, adresse rare (application « IP Webcam » d'un téléphone) ── */
  c=await fakeCam({paths:['/h264_ulaw.sdp']});
  r=await find({host:'127.0.0.1',ports:[c.port]});assert.strictEqual(r.main,'rtsp://127.0.0.1:'+c.port+'/h264_ulaw.sdp');assert.strictEqual(c.st.unauth,0);
  c.srv.close();console.log('OK caméra sans mot de passe, adresse de téléphone');

  /* ── Identifiants dans l'adresse (caméras génériques) ── */
  c=await fakeCam({paths:['/user=admin_password=s3cret!_channel=1_stream=0.sdp?real_stream']});
  r=await find({host:'127.0.0.1',user:USER,pass:PASS,ports:[c.port]});assert(r.main.endsWith('/user=admin_password=s3cret!_channel=1_stream=0.sdp?real_stream'),r.main);
  c.srv.close();

  /* ── Mauvais mot de passe : un SEUL essai refusé (on ne bloque pas le compte de la caméra), erreur claire ── */
  c=await fakeCam({auth:'digest',paths:['/Streaming/Channels/101']});
  await rejects(()=>find({host:'127.0.0.1',user:USER,pass:'faux',ports:[c.port]}),'auth',/refusé/);
  assert.strictEqual(c.st.failed,1,'un seul essai avec le mauvais mot de passe : '+c.st.failed);assert.strictEqual(c.st.asked.length,2,'et rien d\'autre envoyé à la caméra : '+c.st.asked);
  /* ── Sans identifiant alors que la caméra en veut un ── */
  const e0=await rejects(()=>find({host:'127.0.0.1',ports:[c.port]}),'auth',/nom d'utilisateur/);assert.strictEqual(e0.auth,true);
  c.srv.close();console.log('OK mauvais mot de passe : un seul essai ; identifiant manquant signalé');

  /* ── Adresse inconnue / audio seul : la caméra répond, mais pas d'adresse trouvée ── */
  c=await fakeCam({paths:['/adresse-inconnue']});
  await rejects(()=>find({host:'127.0.0.1',ports:[c.port]}),'notfound',/Réglages/);c.srv.close();
  c=await fakeCam({any:true,audioOnly:true});await rejects(()=>find({host:'127.0.0.1',ports:[c.port]}),'notfound');c.srv.close();
  /* ── Une caméra qui répond « 200 » à tout : la première adresse de la liste est retenue, vite ── */
  c=await fakeCam({any:true});r=await find({host:'127.0.0.1',ports:[c.port]});assert(r.main.endsWith(PATHS[0][0]));c.srv.close();
  console.log('OK adresse inconnue, audio seul, caméra qui répond à tout');

  /* ── Ports : fermé → « noport » ; serveur web (pas RTSP) → « noport » ; port RTSP après un port web ── */
  const dead=await fakeCam({});const deadPort=dead.port;await new Promise(x=>dead.srv.close(x));
  await rejects(()=>find({host:'127.0.0.1',ports:[deadPort]}),'noport');
  const web=await new Promise(x=>{const s=http.createServer((q,w)=>{w.statusCode=404;w.end('x')});s.listen(0,'127.0.0.1',()=>x(s))});
  await rejects(()=>find({host:'127.0.0.1',ports:[web.address().port]}),'noport',/Aucun flux/);
  c=await fakeCam({paths:['/stream1']});r=await find({host:'127.0.0.1',ports:[web.address().port,deadPort,c.port]});assert.strictEqual(r.port,c.port,'le port web est ignoré, le port RTSP trouvé');
  web.close();c.srv.close();console.log('OK ports (fermé, serveur web, port RTSP trouvé parmi d\'autres)');

  /* ── Branchement dans l'application : caméra SANS ONVIF (comme la vôtre : 404 sur /onvif/…), un seul port pour le web et le RTSP ── */
  c=await fakeCam({auth:'digest',paths:['/Streaming/Channels/101','/Streaming/Channels/102']});
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tpr-rtsp-'));
  const srv=createServer({dataDir:dir,snapshotCamera:async()=>null});await new Promise(x=>srv.listen(0,x));const port=srv.address().port;
  /* « Tester » */
  r=await api(port,'POST','/api/cameras/probe',{host:'127.0.0.1',port:c.port,user:USER,pass:PASS});
  assert(r.json&&r.json.ok&&r.json.auto===true&&r.json.ptz===false,'test : adresse trouvée automatiquement : '+JSON.stringify(r.json));
  assert.strictEqual(r.json.rtsp,'rtsp://admin:s3cret!@127.0.0.1:'+c.port+'/Streaming/Channels/101');assert.strictEqual(r.json.enc,'H264');
  r=await api(port,'POST','/api/cameras/probe',{host:'127.0.0.1',port:c.port,user:USER,pass:'faux'});assert.strictEqual(r.status,401,'mauvais mot de passe : 401, reçu '+r.status);assert(/refusé/.test(r.json.error));
  /* ajout avec un mauvais mot de passe : l'erreur est claire, puis la correction (PUT) fonctionne tout de suite */
  r=await api(port,'POST','/api/cameras',{name:'Dôme',host:'127.0.0.1',port:c.port,user:USER,pass:'faux'});const id=r.json.camera.id;
  r=await api(port,'GET','/api/cameras/'+id+'/info');assert.strictEqual(r.status,401);assert(/refusé/.test(r.json.error),r.json.error);
  r=await api(port,'GET','/api/cameras/'+id+'/stream.mjpg');assert.strictEqual(r.status,401,'l\'aperçu : même erreur claire, pas « HTTP 404 »');assert(!/404/.test(r.json.error));
  r=await api(port,'PUT','/api/cameras/'+id,{pass:PASS});assert(r.json.ok);
  r=await api(port,'GET','/api/cameras/'+id+'/info');
  assert(r.json&&r.json.ok,JSON.stringify(r.json));assert.strictEqual(r.json.ptz,false);assert.strictEqual(r.json.imaging,false);assert.strictEqual(r.json.auto,true);assert.strictEqual(r.json.enc,'H264');assert.strictEqual(r.json.resolution,'0×0');
  assert.strictEqual(r.json.rtspMain,'rtsp://admin:s3cret!@127.0.0.1:'+c.port+'/Streaming/Channels/101');assert.strictEqual(r.json.rtspSub,'rtsp://admin:s3cret!@127.0.0.1:'+c.port+'/Streaming/Channels/102');
  const asked=c.st.asked.length;await api(port,'GET','/api/cameras/'+id+'/info');await api(port,'GET','/api/cameras/'+id+'/info');
  assert.strictEqual(c.st.asked.length,asked,'la recherche est gardée en mémoire : la caméra n\'est pas réinterrogée à chaque appel');
  /* sans mot de passe enregistré */
  r=await api(port,'POST','/api/cameras',{name:'Sans mdp',host:'127.0.0.1',port:c.port});const id2=r.json.camera.id;
  r=await api(port,'GET','/api/cameras/'+id2+'/info');assert.strictEqual(r.status,401);assert(/nom d'utilisateur/.test(r.json.error),r.json.error);
  await api(port,'DELETE','/api/cameras/'+id2);
  console.log('OK application : « Tester », informations, aperçu, cache, correction du mot de passe');

  /* liste des dômes pour le WebRTC (OBS) : adresse du flux principal trouvée toute seule + encodage */
  {
    const express=require('express'),dd=fs.mkdtempSync(path.join(os.tmpdir(),'tpr-dome-'));
    const nocam=await fakeCam({});const np=nocam.port;await new Promise(x=>nocam.srv.close(x));
    fs.writeFileSync(path.join(dd,'cameras.json'),JSON.stringify([
      {id:'aa11bb22cc',name:'Chaire',host:'127.0.0.1',port:c.port,user:USER,pass:PASS},
      {id:'bb22cc33dd',name:'Éteinte',host:'127.0.0.1',port:np,user:USER,pass:PASS}]));
    const m=require('../camera').mount(express(),express,{dataDir:dd});
    const S=await m.sources(),by=Object.fromEntries(S.map(x=>[x.id,x]));
    assert.strictEqual(by.aa11bb22cc.url,'rtsp://admin:s3cret!@127.0.0.1:'+c.port+'/Streaming/Channels/101','WebRTC : flux principal');assert.strictEqual(by.aa11bb22cc.enc,'H264');assert.strictEqual(by.aa11bb22cc.error,'');
    assert(by.bb22cc33dd.url===null&&by.bb22cc33dd.error,'caméra éteinte : pas d\'adresse, une raison : '+by.bb22cc33dd.error);
    m.close();
  }
  console.log('OK dômes WebRTC : adresse du flux trouvée sans ONVIF');
  srv.close();c.srv.close();process.exit(0);
})().catch(e=>{console.error('ÉCHEC',e);process.exit(1)});
