/* Faux MediaMTX pour tester server/native.js sans le vrai programme : lit le fichier de configuration que TPR Live lui donne,
   ouvre le port RTSP local (signe « prêt »), sert l'API locale si elle est demandée, et imite les pannes selon FAKE_MODE :
     ok (défaut)   : tout va bien
     reject-api    : refuse la configuration complète (« unknown field ») comme le ferait une version de MediaMTX qui ne connaît pas un réglage
     always-fail   : s'arrête tout de suite avec une erreur
     busy          : « address already in use » (un ancien MediaMTX occupe le port) */
const fs=require('fs'),net=require('net'),http=require('http');
const cfg=fs.readFileSync(process.argv[2],'utf8');
const mode=process.env.FAKE_MODE||'ok';
const port=k=>{const m=new RegExp('^'+k+': *(?:[\\d.]+)?:(\\d+)','m').exec(cfg);return m?+m[1]:0};
const die=(msg,ms=40)=>setTimeout(()=>{process.stderr.write(msg+'\n');process.exit(1)},ms);
if(process.env.FAKE_LOG)fs.appendFileSync(process.env.FAKE_LOG,JSON.stringify({pid:process.pid,mode,cfg})+'\n');
if(mode==='always-fail')return die('2026/12/01 10:00:00 ERR: boom : configuration incompréhensible');
if(mode==='busy')return die('2026/12/01 10:00:00 ERR: listen udp :8890: bind: address already in use');
if(mode==='reject-api'&&/^(apiAddress|rtpAddress)/m.test(cfg))return die('2026/12/01 10:00:00 ERR: json: unknown field "apiAddress"');
console.log('INF MediaMTX fictif prêt');
net.createServer(s=>s.end()).listen(port('rtspAddress'),'127.0.0.1');
if(/^api: yes/m.test(cfg)){
  const domes=[...cfg.matchAll(/^  (dome-[\w-]+):/gm)].map(m=>({name:m[1],confName:m[1],ready:true,readers:[]}));
  const paths=process.env.FAKE_PATHS?JSON.parse(process.env.FAKE_PATHS):[{name:'cam1',confName:'all_others',ready:true,readers:[{type:'rtspSession',id:'x'}]},...domes];
  http.createServer((q,r)=>{r.setHeader('Content-Type','application/json');r.end(JSON.stringify({itemCount:paths.length,pageCount:1,items:paths}))}).listen(port('apiAddress'),'127.0.0.1');
}
/* WebRTC factice : répond « 201 + SDP » à une offre WHEP pour un dôme déclaré dans la configuration */
if(/^webrtc: yes/m.test(cfg)){
  http.createServer((q,r)=>{
    const m=/^\/(dome-[\w-]+)\/whep$/.exec(q.url||'');
    if(q.method==='POST'&&m&&cfg.includes('  '+m[1]+':')){let b='';q.on('data',d=>b+=d);q.on('end',()=>{r.statusCode=201;r.setHeader('Content-Type','application/sdp');r.end('v=0\r\nfake-answer-for-'+b.length)})}
    else{r.statusCode=404;r.end('no stream is available on path')}}).listen(port('webrtcAddress'),'127.0.0.1');
}
process.on('SIGTERM',()=>process.exit(0));
