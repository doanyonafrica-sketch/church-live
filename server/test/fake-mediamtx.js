/* Faux MediaMTX pour tester server/native.js sans le vrai programme : lit le fichier de configuration que TPR Live lui donne,
   ouvre le port RTSP local (signe « prêt »), sert l'API locale si elle est demandée, et imite les pannes selon FAKE_MODE :
     ok (défaut)   : tout va bien
     reject-api    : refuse la configuration complète (« unknown field ») comme le ferait une version de MediaMTX qui ne connaît pas un réglage
     always-fail   : s'arrête tout de suite avec une erreur
     busy          : « address already in use » (un ancien MediaMTX occupe le port)
     api-fail      : l'API de configuration des chemins répond 500 (retour au redémarrage)
     replace-404   : « remplacer » refuse un chemin inconnu (il faut alors « ajouter ») */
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
/* dômes connus : ceux du fichier de configuration, puis ceux que l'API ajoute / change / retire à chaud (comme le vrai MediaMTX) */
const domes=new Map([...cfg.matchAll(/^  (dome-[\w-]+):/gm)].map(m=>[m[1],{}]));
const rec=o=>{if(process.env.FAKE_LOG)fs.appendFileSync(process.env.FAKE_LOG,JSON.stringify({pid:process.pid,api:o})+'\n')};
if(/^api: yes/m.test(cfg)){
  const paths=()=>process.env.FAKE_PATHS?JSON.parse(process.env.FAKE_PATHS):[{name:'cam1',confName:'all_others',ready:true,readers:[{type:'rtspSession',id:'x'}]},...[...domes.keys()].map(n=>({name:n,confName:n,ready:true,readers:[]}))];
  http.createServer((q,r)=>{
    r.setHeader('Content-Type','application/json');
    const m=/^\/v3\/config\/paths\/(add|replace|delete)\/([\w-]+)$/.exec(q.url||'');
    if(m){let b='';q.on('data',d=>b+=d);q.on('end',()=>{
      rec({op:m[1],name:m[2],body:b?JSON.parse(b):null});
      const no=(c,e)=>{r.statusCode=c;r.end(JSON.stringify({status:'error',error:e}))};
      if(mode==='api-fail')return no(500,'boom');                                  /* l'API de configuration refuse tout */
      const has=domes.has(m[2]);
      if(m[1]==='delete'){if(!has)return no(404,'path not found');domes.delete(m[2])}
      else if(m[1]==='add'&&has)return no(400,'path already exists');
      else if(m[1]==='replace'&&mode==='replace-404'&&!has)return no(404,'path not found');   /* versions où « remplacer » n'invente pas le chemin */
      else domes.set(m[2],b?JSON.parse(b):{});
      r.end('{"status":"ok"}')});return}
    const p=paths();r.end(JSON.stringify({itemCount:p.length,pageCount:1,items:p}))}).listen(port('apiAddress'),'127.0.0.1');
}
/* WebRTC factice : répond « 201 + SDP » à une offre WHEP pour un dôme connu */
if(/^webrtc: yes/m.test(cfg)){
  http.createServer((q,r)=>{
    const m=/^\/(dome-[\w-]+)\/whep$/.exec(q.url||'');
    if(q.method==='POST'&&m&&domes.has(m[1])){let b='';q.on('data',d=>b+=d);q.on('end',()=>{r.statusCode=201;r.setHeader('Content-Type','application/sdp');r.end('v=0\r\nfake-answer-for-'+b.length)})}
    else{r.statusCode=404;r.end('no stream is available on path')}}).listen(port('webrtcAddress'),'127.0.0.1');
}
process.on('SIGTERM',()=>process.exit(0));
