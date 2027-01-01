/* PTZ fiable avec une caméra capricieuse : réponses lentes, fonctions absentes, connexion fermée sans prévenir. Le STOP ne doit jamais attendre. */
const assert=require('assert'),http=require('http'),os=require('os'),fs=require('fs'),path=require('path');
const {createServer}=require('../server');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const st={lag:0,moveLag:0,noZoom:false,noTimeout:false,cut:false,down:false};let log=[],sockUse=new Map();
const cam=http.createServer((q,r)=>{let b='';q.on('data',d=>b+=d);q.on('end',async()=>{
  const op=(/<s:Body>\s*<(?:\w+:)?(\w+)/.exec(b)||[])[1],n=(sockUse.get(q.socket)||0)+1;sockUse.set(q.socket,n);
  if(st.down)return q.socket.destroy();
  if(st.cut&&n>1)return q.socket.destroy();   /* ferme une connexion déjà utilisée, sans prévenir */
  log.push({op,b,t:Date.now()});
  const env=(x,c=200)=>{r.statusCode=c;r.end('<s:Envelope xmlns:s="e" xmlns:tt="t"><s:Body>'+x+'</s:Body></s:Envelope>')},no=()=>env('<s:Fault><s:Reason><s:Text>Not supported</s:Text></s:Reason></s:Fault>',500);
  const base='http://127.0.0.1:'+cam.address().port+'/onvif/';
  await wait(op==='ContinuousMove'?st.moveLag:op==='Stop'?0:st.lag);
  if(op==='GetCapabilities')return env('<Capabilities><tt:Media><tt:XAddr>'+base+'media</tt:XAddr></tt:Media><tt:PTZ><tt:XAddr>'+base+'ptz</tt:XAddr></tt:PTZ></Capabilities>');
  if(op==='GetProfiles')return env('<trt:Profiles token="p1"><tt:Name>m</tt:Name><tt:VideoEncoderConfiguration><tt:Encoding>H264</tt:Encoding><tt:Resolution><tt:Width>1920</tt:Width><tt:Height>1080</tt:Height></tt:Resolution></tt:VideoEncoderConfiguration><tt:PTZConfiguration token="z"/></trt:Profiles>');
  if(op==='GetStreamUri')return env('<MediaUri><tt:Uri>rtsp://127.0.0.1:9/x</tt:Uri></MediaUri>');
  if(op==='GetStatus'||op==='GetPresets')return no();
  if(op==='ContinuousMove'&&((st.noZoom&&/<tt:Zoom/.test(b))||(st.noTimeout&&/Timeout/.test(b))))return no();
  env('<'+op+'Response/>')})});
cam.keepAliveTimeout=60000;
(async()=>{
  await new Promise(r=>cam.listen(0,'127.0.0.1',r));const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tpr-ptz-'));
  const srv=createServer({dataDir:dir});await new Promise(r=>srv.listen(0,'127.0.0.1',r));const port=srv.address().port;
  const api=async(m,u,b)=>{const r=await fetch('http://127.0.0.1:'+port+'/api/cameras'+u,{method:m,headers:b?{'Content-Type':'application/json'}:{},body:b&&JSON.stringify(b)});return{status:r.status,json:await r.json()}};
  const id=(await api('POST','',{name:'Dôme',host:'127.0.0.1',port:cam.address().port})).json.camera.id,ptz=b=>api('POST','/'+id+'/ptz',b),ops=()=>log.map(x=>x.op);
  const fails=[],ck=(n,c,x)=>{console.log((c?'OK ':'ECHEC ')+n+(c?'':' : '+x));if(!c)fails.push(n)};
  await ptz({action:'move',x:1,y:0,z:0});await ptz({action:'stop'});

  /* 1. une fonction absente (lecture de position) ne fait plus refaire toute la connexion avant le STOP */
  st.lag=200;await ptz({action:'move',x:1,y:0,z:0});await ptz({action:'status'});log=[];
  let t=Date.now();await ptz({action:'stop'});let ms=Date.now()-t;
  ck('STOP immédiat après une lecture de position refusée',ms<150&&ops()[0]==='Stop',ms+' ms, avant le STOP : '+ops().join(' '));
  await wait(2200);

  /* 2. STOP pendant qu'un mouvement traîne : la caméra est arrêtée APRÈS le mouvement en retard */
  st.lag=0;await ptz({action:'stop'});log=[];st.moveLag=500;const mv=ptz({action:'move',x:1,y:0,z:0});await wait(100);await ptz({action:'stop'});await mv;await wait(100);st.moveLag=0;
  const lm=log.findIndex(x=>x.op==='ContinuousMove'),done=log[lm].t+500;
  ck('mouvement arrivé en retard : STOP renvoyé aussitôt',log.some(x=>x.op==='Stop'&&x.t>=done-20),ops().join(' '));

  /* 3. caméra qui ferme la connexion sans prévenir */
  st.cut=true;const rs=[];for(let i=0;i<4;i++)rs.push((await ptz({action:'move',x:.5,y:0,z:0})).status);rs.push((await ptz({action:'stop'})).status);st.cut=false;
  ck('connexion fermée par la caméra : ordre renvoyé, rien n\'est refusé',rs.every(x=>x===200),rs.join(' '));

  /* 4. caméra sans zoom, sans délai : trouvée une fois, retenue */
  st.noZoom=st.noTimeout=true;let r=await ptz({action:'move',x:.5,y:0,z:0});ck('caméra sans zoom : la rotation marche',r.status===200,JSON.stringify(r.json));
  log=[];await ptz({action:'move',x:.4,y:0,z:0});ck('la bonne forme est retenue (un seul ordre)',ops().filter(x=>x==='ContinuousMove').length===1,ops().join(' '));
  st.noZoom=st.noTimeout=false;await ptz({action:'stop'});

  /* 5. la caméra coupe pendant un mouvement : le STOP est renvoyé tout seul */
  st.down=true;await ptz({action:'move',x:1,y:0,z:0});st.down=false;log=[];await wait(1200);ck('ordre perdu en route : STOP de sécurité',ops().includes('Stop'),ops().join(' ')||'rien');
  if(fails.length){console.log('ECHECS : '+fails.length);process.exit(1)}
  console.log('PTZ FIABLE : TESTS PASSENT');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
