/* Page téléphone (phone.html) EN ENTIER : le script de la page est extrait puis exécuté dans un faux navigateur
   (faux WebSocket, faux WebRTC, faux micro et caméra, fausse horloge). On vérifie ce dont dépend le direct sur un téléphone faible :
   démarrage, adresse Wi-Fi ou Internet, serveurs STUN/TURN, départ doux du débit, paliers de qualité (descente, remontée, jamais de yo-yo),
   mode netteté, activation automatique de l'image fluide, mode économique, écran sombre, reprise après coupure de la caméra. */
const assert=require('assert'),fs=require('fs'),vm=require('vm'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'../public/phone.html'),'utf8');
const script=html.slice(html.lastIndexOf('<script>')+8,html.lastIndexOf('</script>'));
assert(script.includes('async function offer()'),'script de la page introuvable');
const tick=async(n=8)=>{for(let i=0;i<n;i++)await new Promise(r=>setImmediate(r))};

function load(opt={}){
  const b={sockets:[],pcs:[],timers:[],intervals:[],els:{},listeners:{},clock:1e12,streams:[],gum:0,cons:[],dims:[]};
  const src=(n)=>({dataset:{},attrs:{src:n},getAttribute(k){return this.attrs[k]},setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]}});
  const mkEl=id=>({id,value:'',textContent:'',style:{setProperty(k,v){this[k]=v}},dataset:{},children:[],disabled:false,open:false,srcObject:null,paused:false,attrs:{},
    classList:{set:new Set(),add(...c){c.forEach(x=>this.set.add(x))},remove(...c){c.forEach(x=>this.set.delete(x))},toggle(c,f){const on=f===undefined?!this.set.has(c):!!f;on?this.set.add(c):this.set.delete(c);return on},contains(c){return this.set.has(c)}},
    setAttribute(k,v){this.attrs[k]=String(v)},getAttribute(k){return k in this.attrs?this.attrs[k]:null},removeAttribute(k){delete this.attrs[k]},
    addEventListener(){},appendChild(c){this.children.push(c);return c},append(){},remove(){},querySelector(){return null},
    querySelectorAll(){return id==='wait'?(this.srcs=this.srcs||[src('attente.webm'),src('attente.mp4')]):[]},
    play(){this.paused=false;return Promise.resolve()},pause(){this.paused=true},load(){},showModal(){this.open=true},close(){this.open=false},click(){return this.onclick&&this.onclick()},focus(){}});
  const gid=id=>b.els[id]||(b.els[id]=mkEl(id)),bodyEl=mkEl('body');
  const vt=()=>({kind:'video',readyState:'live',contentHint:'',stop(){this.readyState='ended'},
    getCapabilities:()=>({torch:true,zoom:{min:1,max:4,step:.1},exposureMode:['continuous','manual'],exposureCompensation:{min:-2,max:2}}),applyConstraints:async c=>{b.cons.push(c)},getSettings:()=>opt.size?{width:opt.size[0],height:opt.size[1]}:{}});
  const at=()=>({kind:'audio',readyState:'live',stop(){this.readyState='ended'}});
  class MS{constructor(t){this.t=t||[]}addTrack(t){this.t.push(t)}getTracks(){return this.t}getVideoTracks(){return this.t.filter(x=>x.kind==='video')}getAudioTracks(){return this.t.filter(x=>x.kind==='audio')}}
  class WS{constructor(url){this.url=url;this.readyState=0;this.sent=[];b.sockets.push(this)}
    send(s){this.sent.push(JSON.parse(s))}close(){this.readyState=3}
    open(){this.readyState=1;this.onopen&&this.onopen()}drop(code){this.readyState=3;this.onclose&&this.onclose({code})}
    say(m){return this.onmessage({data:JSON.stringify(m)})}}
  class PC{constructor(cfg){this.cfg=cfg;this.connectionState='new';this.closed=false;this.senders=[];this.stats=new Map();b.pcs.push(this)}
    addTrack(t){const sd={track:t,p:null,getParameters(){return this.p||(this.p={encodings:[{}]})},async setParameters(p){this.p=JSON.parse(JSON.stringify(p))},async replaceTrack(x){this.track=x}};this.senders.push(sd);return sd}
    getSenders(){return this.senders}getTransceivers(){return this.senders.map(s=>({sender:s,setCodecPreferences(c){s.codecs=c}}))}
    async createOffer(){return{type:'offer',sdp:'v=0'}}async setLocalDescription(d){this.local=d}async setRemoteDescription(d){this.remote=d}async addIceCandidate(){}
    close(){this.closed=true;this.connectionState='closed'}async getStats(){return this.stats}
    connect(){this.connectionState='connected';this.onconnectionstatechange()}}
  class AC{constructor(o){this.opts=o;b.ac=this}createMediaStreamSource(){return{connect(){}}}createBiquadFilter(){return{frequency:{},connect(){}}}createGain(){return{gain:{},connect(){}}}
    createDynamicsCompressor(){return{threshold:{},knee:{},ratio:{},attack:{},release:{},connect(){}}}createMediaStreamDestination(){return{stream:new MS([at()])}}
    createAnalyser(){return{frequencyBinCount:4,getByteTimeDomainData(){},connect(){}}}resume(){}close(){this.closed=true}}
  class FDate extends Date{static now(){return b.clock}constructor(...a){a.length?super(...a):super(b.clock)}}
  const ctx={console,JSON,Math,String,Number,Array,Object,Promise,Map,Set,Uint8Array,Error,RegExp,isFinite,parseInt,parseFloat,Date:FDate,AbortController,
    document:{getElementById:gid,body:bodyEl,documentElement:{requestFullscreen:async()=>{}},addEventListener(){},hidden:false,visibilityState:'visible',createElement:()=>mkEl('x')},
    navigator:{userAgent:opt.ua||'Mozilla/5.0 (Linux; Android 13; SM-A135F) Chrome/120',deviceMemory:opt.mem===undefined?4:opt.mem,hardwareConcurrency:opt.cores||8,
      mediaDevices:{getUserMedia:async()=>{b.gum++;const s=new MS([vt(),at()]);b.streams.push(s);return s}},wakeLock:{request:async()=>({release(){}})},vibrate(){}},
    screen:{orientation:{lock:async()=>{}}},location:Object.assign({protocol:'http:',hostname:'localhost',host:'localhost',search:''},opt.location||{}),
    localStorage:Object.assign({},opt.ls||{}),WebSocket:WS,RTCPeerConnection:PC,RTCRtpSender:{getCapabilities:()=>({codecs:[{mimeType:'video/VP8'},{mimeType:'video/H264'}]})},AudioContext:AC,MediaStream:MS,
    fetch:async()=>{throw new Error('hors ligne')},
    setTimeout:(f,ms)=>{b.timers.push({f,ms});return b.timers.length},clearTimeout(){},
    setInterval:(f,ms)=>{b.intervals.push({f,ms});return b.intervals.length},clearInterval(){},addEventListener(){},...(opt.extra||{})};
  if(opt.native)ctx.TPRNative=opt.native(b);
  ctx.window=ctx;vm.createContext(ctx);vm.runInContext(opt.script||script,ctx);
  b.ctx=ctx;b.ev=code=>vm.runInContext(code,ctx);b.sock=()=>b.sockets[b.sockets.length-1];b.pc=()=>b.pcs[b.pcs.length-1];b.$=gid;b.body=bodyEl;
  b.statsFn=b.intervals.find(i=>i.ms===1000&&String(i.f).includes('statsBusy')).f;
  b.vsender=()=>b.pc().senders.find(x=>x.track&&x.track.kind==='video');
  b.stats=(over={},extra={})=>{   /* ce que getStats() rend pour une liaison en bonne santé, modifiable */
    const f=b.fake=Object.assign({bytesSent:0,framesEncoded:0,totalEncodeTime:0},b.fake||{});
    const o=Object.assign({type:'outbound-rtp',kind:'video',id:'o',bytesSent:f.bytesSent,framesPerSecond:30,frameWidth:1280,frameHeight:720,qualityLimitationReason:'none',codecId:'cd',
      framesEncoded:f.framesEncoded,totalEncodeTime:f.totalEncodeTime,encoderImplementation:'ExternalEncoder',powerEfficientEncoder:true,nackCount:3,pliCount:1,targetBitrate:4e6},over.o||{});
    b.pc().stats=new Map([['o',o],['cd',{type:'codec',id:'cd',mimeType:'video/H264'}],
      ['p',{type:'candidate-pair',id:'p',nominated:true,currentRoundTripTime:over.rtt===undefined?.01:over.rtt,localCandidateId:'l',remoteCandidateId:'r'}],
      ['l',{type:'local-candidate',id:'l',candidateType:over.local||'host'}],['r',{type:'remote-candidate',id:'r',candidateType:over.remote||'host'}],
      ['ri',{type:'remote-inbound-rtp',kind:'video',fractionLost:over.loss||0}],['ms',{type:'media-source',kind:'video',framesPerSecond:over.cfps===undefined?30:over.cfps}]]);
  };
  /* une seconde de direct : l'horloge avance, le téléphone mesure, envoie ses mesures et régule */
  b.second=async(over={})=>{b.clock+=1000;const f=b.fake=b.fake||{bytesSent:0,framesEncoded:0,totalEncodeTime:0};
    f.bytesSent+=Math.round((over.kbps||3500)*125);f.framesEncoded+=30;f.totalEncodeTime+=30*((over.encms||6)/1000);
    b.stats(over);await b.statsFn();await tick(2)};
  b.run=async(n,over)=>{for(let i=0;i<n;i++)await b.second(over)};
  b.lastStats=()=>{const m=b.sock().sent.filter(x=>x.type==='stats');return m[m.length-1]};
  b.start=async(addr='192.168.1.10:3000')=>{if(addr)b.$('addr').value=addr;await b.$('go').onclick();await tick();b.sock().open();return b.sock()};
  b.connect=async()=>{const s=b.sock();s.say({type:'viewer-joined'});await tick();b.pc().connect();return b.pc()};
  return b;
}
const lvl=b=>b.ev('lvl');
const rep=(n,v)=>Array(n).fill(v);

(async()=>{
  /* 1) démarrage en Wi-Fi local : adresse, code, liaison sans serveur externe, départ doux du débit */
  let b=load();
  assert(!b.body.classList.contains('lite'),'téléphone correct : pas de mode économique d\'emblée');
  assert.strictEqual(b.$('prio').value,'auto','priorité par défaut : automatique');assert.strictEqual(b.$('net').value,'local');
  b.$('code').value='123456';let s=await b.start();
  assert.strictEqual(s.url,'ws://192.168.1.10:3000/ws');assert.strictEqual(s.sent[0].type,'join');assert.strictEqual(s.sent[0].role,'publisher');assert.strictEqual(s.sent[0].code,'123456');
  s.say({type:'viewer-joined'});await tick();
  let pc=b.pc(),e0=b.vsender().p.encodings[0];
  assert.strictEqual(JSON.stringify(pc.cfg),'{"iceServers":[]}','Wi-Fi local : aucun serveur externe');
  assert.strictEqual(e0.maxBitrate,5e6);assert.strictEqual(e0.maxFramerate,30);assert.strictEqual(e0.scaleResolutionDownBy,1);
  assert.strictEqual(b.vsender().p.degradationPreference,undefined,'automatique : le navigateur choisit comment dégrader');
  assert.strictEqual(b.streams[0].getVideoTracks()[0].contentHint,'','automatique : aucune indication imposée à la caméra');
  s.say({type:'answer',sdp:'v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 102\r\na=rtpmap:102 H264/90000\r\na=fmtp:102 packetization-mode=1\r\n'});await tick();
  assert(pc.remote.sdp.includes('x-google-min-bitrate=500;x-google-start-bitrate=2500;x-google-max-bitrate=5000'),'plancher bas (10 %) et départ à la moitié du maximum : '+pc.remote.sdp);
  b.ev('goodKbps=1000');assert(b.ev("tune('v=0\\r\\nm=video 9 X 102\\r\\na=rtpmap:102 H264/90000\\r\\n')").includes('x-google-start-bitrate=800;'),'départ = 80 % du dernier débit qui passait bien');
  b.ev('goodKbps=100');assert(b.ev("tune('v=0\\r\\nm=video 9 X 102\\r\\na=rtpmap:102 H264/90000\\r\\n')").includes('x-google-start-bitrate=500;'),'jamais sous le plancher');
  b.ev('goodKbps=0');

  /* 2) adresse du serveur : Wi-Fi (ws), Internet (wss pour un nom de domaine), schéma écrit respecté */
  const U=(a,i,page)=>load(page?{location:{protocol:page}}:{}).ev('wsUrl('+JSON.stringify(a)+','+!!i+')');
  assert.strictEqual(U('192.168.1.10:3000',false),'ws://192.168.1.10:3000/ws');
  assert.strictEqual(U('live.eglise.org',true),'wss://live.eglise.org/ws','Internet + nom de domaine : chiffré');
  assert.strictEqual(U('live.eglise.org/ws',true),'wss://live.eglise.org/ws');
  assert.strictEqual(U('203.0.113.7:3000',true),'ws://203.0.113.7:3000/ws','adresse IP + port : pas de chiffrement imposé');
  assert.strictEqual(U('https://live.eglise.org/',true),'wss://live.eglise.org/ws');assert.strictEqual(U('http://203.0.113.7:3000',true),'ws://203.0.113.7:3000/ws');
  assert.strictEqual(U('192.168.1.10:3000',false,'https:'),'wss://192.168.1.10:3000/ws','page ouverte en HTTPS : liaison chiffrée');
  assert.strictEqual(load().ev("httpBase('live.eglise.org',true)"),'https://live.eglise.org');

  /* 3) mode Internet : serveur relais, code du relais, serveurs STUN/TURN reçus avant la négociation, filtrés */
  b=load({ls:{net:'internet',haddr:'live.eglise.org',hcode:'654321',addr:'10.0.0.5:3000',code:'111111'}});
  assert.strictEqual(b.$('fl-addr').style.display,'none');assert.strictEqual(b.$('fl-haddr').style.display,'');
  s=await b.start(null);assert.strictEqual(s.url,'wss://live.eglise.org/ws','Internet : adresse du relais, pas celle du PC');assert.strictEqual(s.sent[0].code,'654321','code du relais');
  assert(!s.sent.some(m=>m.type==='x'));
  s.say({type:'ice',iceServers:[{urls:['stun:stun.eglise.org:3478']},{urls:'turn:turn.eglise.org:3478?transport=udp',username:'1700000000:ab',credential:'c2VjcmV0'},
    {urls:'javascript:alert(1)'},{urls:['http://evil.example/x']},{urls:'turns:turn.eglise.org:5349',username:{a:1},credential:'x'.repeat(500)}]});
  s.say({type:'viewer-joined'});await tick();
  const ice=JSON.parse(JSON.stringify(b.pc().cfg.iceServers));   /* copie : les objets du faux navigateur ont leurs propres prototypes */
  assert.strictEqual(ice.length,3,'adresses stun:/turn:/turns: seulement : '+JSON.stringify(ice));
  assert.deepStrictEqual(ice[1],{urls:['turn:turn.eglise.org:3478?transport=udp'],username:'1700000000:ab',credential:'c2VjcmV0'});
  assert(!('username' in ice[2])&&!('credential' in ice[2]),'identifiants invalides ignorés');
  assert.strictEqual(b.ev('cleanIce(new Array(20).fill({urls:"stun:a.b:1"})).length'),6,'six serveurs au plus');
  assert.strictEqual(b.ev("cleanIce('x').length+cleanIce(null).length"),0);
  b.pc().connect();b.stats({local:'relay',remote:'host'});await b.statsFn();await tick();
  assert.strictEqual(b.lastStats().route,'relay','le chemin réel (relais TURN) est annoncé au PC');assert.strictEqual(b.lastStats().net,'internet');

  /* 4) liaison saine : aucun changement de palier, mesures complètes envoyées au PC */
  b=load();s=await b.start();await b.connect();
  await b.run(40);
  assert.strictEqual(lvl(b),0,'liaison saine : palier 0');
  let st=b.lastStats();
  assert.strictEqual(st.lv,0);assert.strictEqual(st.enc,'ExternalEncoder');assert.strictEqual(st.pe,true);assert.strictEqual(st.route,'host');assert.strictEqual(st.net,'local');
  assert.strictEqual(st.lite,false);assert.strictEqual(st.nack,3);assert.strictEqual(st.pli,1);assert.strictEqual(st.cfps,30);assert.strictEqual(st.fps,30);assert.strictEqual(st.encms,6);
  assert(b.ev('goodKbps')>3500&&b.ev('goodKbps')<4100,'le débit qui passe bien est retenu pour la prochaine liaison : '+b.ev('goodKbps'));

  /* 5) processeur surchargé : descente par paliers jusqu'au dernier recours, mode économique automatique, jamais plus d'un palier à la fois */
  const levels=[];let prev=0;
  for(let i=0;i<60;i++){await b.second({o:{qualityLimitationReason:'cpu'}});const l=lvl(b);if(l!==prev){levels.push([i+1,l]);prev=l}}
  assert.deepStrictEqual(levels.map(x=>x[1]),[1,2,3,4],'un palier à la fois : '+JSON.stringify(levels));
  assert(levels[0][0]<=6,'première réaction en moins de 6 s : '+levels[0][0]);assert(levels[1][0]-levels[0][0]>=10,'au moins 10 s entre deux paliers');
  let p=b.vsender().p.encodings[0];
  assert.strictEqual(p.scaleResolutionDownBy,2);assert.strictEqual(p.maxFramerate,20,'dernier recours : 20 images/s en mode automatique');assert.strictEqual(p.maxBitrate,1e6);
  assert(b.body.classList.contains('lite'),'processeur surchargé 8 s : mode économique automatique');
  assert.strictEqual(b.lastStats().lv,4);assert.strictEqual(b.lastStats().lite,true);

  /* 6) retour au calme : remontée palier par palier, lente, jusqu'à la pleine qualité */
  const up=[];prev=4;
  for(let i=0;i<150;i++){await b.second();const l=lvl(b);if(l!==prev){up.push([i+1,l]);prev=l}}
  assert.deepStrictEqual(up.map(x=>x[1]),[3,2,1,0],'remontée par paliers : '+JSON.stringify(up));
  assert(up[0][0]>=15,'on attend au moins 15 s de calme avant de remonter');
  p=b.vsender().p.encodings[0];assert.strictEqual(p.scaleResolutionDownBy,1);assert.strictEqual(p.maxBitrate,5e6);assert.strictEqual(p.maxFramerate,30);

  /* 7) réseau saturé : pertes très fortes, réaction plus rapide ; retard seul (file d'attente du routeur) compte aussi */
  b=load();await b.start();await b.connect();await b.run(30);
  let n=0;while(lvl(b)<1&&n<20){await b.second({loss:.15});n++}
  assert(n<=4,'pertes graves : premier palier en moins de 4 s ('+n+')');
  b=load();await b.start();await b.connect();await b.run(30);
  await b.run(8,{rtt:.05});assert.strictEqual(lvl(b),0,'50 ms de latence en Wi-Fi local : pas un problème');
  await b.run(10,{rtt:.4});assert(lvl(b)>=1,'latence 8 fois supérieure à la normale pendant 10 s : on baisse');
  b=load();await b.start();await b.connect();await b.run(30);
  await b.run(30,{rtt:.3});assert.strictEqual(lvl(b),0,'300 ms isolés mais sans limitation ni perte : on ne descend pas');
  b=load();await b.start();await b.connect();await b.run(30);
  await b.run(30,{o:{qualityLimitationReason:'bandwidth'},rtt:.2});assert(lvl(b)>=1,'limite de débit + retard : on baisse');
  b=load();await b.start();await b.connect();await b.run(30);
  await b.run(30,{o:{qualityLimitationReason:'bandwidth'},rtt:.02});assert.strictEqual(lvl(b),0,'limite de débit sans retard ni perte : le navigateur s\'en charge');

  /* 8) pendant les 15 premières secondes d'une liaison, la montée du débit n'est pas une panne */
  b=load();await b.start();await b.connect();await b.run(14,{o:{qualityLimitationReason:'cpu'},loss:.2});assert.strictEqual(lvl(b),0,'15 s de grâce après chaque liaison');

  /* 9) encodeur : sur un encodeur logiciel, un temps d'encodage trop long = processeur saturé ; sur l'encodeur matériel, ce temps est un délai (pas une charge) */
  b=load();await b.start();await b.connect();await b.run(30);
  await b.run(20,{encms:40});assert.strictEqual(lvl(b),0,'encodeur matériel : 40 ms de délai ne veulent pas dire surcharge');
  b=load();await b.start();await b.connect();await b.run(30);
  await b.run(20,{encms:40,o:{powerEfficientEncoder:false,encoderImplementation:'libvpx'}});assert(lvl(b)>=1,'encodeur logiciel à 40 ms/image : on réduit la définition');

  /* 10) une liaison neuve repart au palier atteint (pas à pleine puissance) et au dernier débit qui passait bien */
  b=load();s=await b.start();await b.connect();await b.run(30);await b.run(20,{o:{qualityLimitationReason:'cpu'}});
  const lv=lvl(b);assert(lv>=2,'descente préalable');
  const gk=b.ev('goodKbps');assert(gk>0&&gk<4100);
  s.say({type:'viewer-joined'});await tick();
  const p2=b.vsender().p.encodings[0];assert.strictEqual(b.pcs.length,2,'nouvelle liaison');
  assert.strictEqual(p2.scaleResolutionDownBy,b.ev('LV['+lv+'].f'));assert.strictEqual(p2.maxBitrate,Math.round(5e6*b.ev('LV['+lv+'].b')));
  /* OBS déjà connecté et liaison saine : une annonce « keep » ne relance rien */
  b.pc().connect();const np=b.pcs.length;s.say({type:'viewer-joined',keep:true});await tick();assert.strictEqual(b.pcs.length,np,'liaison saine : pas de nouvelle négociation');

  /* 11) mode netteté : la définition et le débit ne sont jamais réduits (choix explicite) ; mode fluidité : jamais moins de 30 images/s */
  b=load({ls:{prio:'sharp',cfg:'3'}});await b.start();await b.connect();await b.run(30);
  assert.strictEqual(b.vsender().p.degradationPreference,'maintain-resolution');assert.strictEqual(b.streams[0].getVideoTracks()[0].contentHint,'detail');
  await b.run(60,{o:{qualityLimitationReason:'cpu'},loss:.1});assert.strictEqual(lvl(b),0,'netteté : aucune baisse');
  b=load({ls:{prio:'fluid'}});await b.start();await b.connect();await b.run(30);
  assert.strictEqual(b.vsender().p.degradationPreference,'maintain-framerate');assert.strictEqual(b.streams[0].getVideoTracks()[0].contentHint,'motion');
  await b.run(60,{o:{qualityLimitationReason:'cpu'}});assert(lvl(b)>=3);assert.strictEqual(b.vsender().p.encodings[0].maxFramerate,30,'fluidité : 30 images/s même au dernier palier');
  /* changement de priorité en direct depuis le PC : de « auto » à « netteté », retour immédiat à la pleine qualité */
  b=load();await b.start();await b.connect();await b.run(30);await b.run(20,{o:{qualityLimitationReason:'cpu'}});assert(lvl(b)>=1);
  await b.ev("applySet({prio:'sharp'})");await tick();assert.strictEqual(lvl(b),0);assert.strictEqual(b.vsender().p.encodings[0].scaleResolutionDownBy,1);
  assert.strictEqual(b.vsender().p.degradationPreference,'maintain-resolution');
  await b.ev("applySet({prio:'auto'})");await tick();assert.strictEqual(b.vsender().p.degradationPreference,undefined);assert.strictEqual(b.streams[0].getVideoTracks()[0].contentHint,'');

  /* 12) caméra à moins de 20 images/s (pénombre) : « Image fluide de nuit » s'active toute seule, une seule fois, sauf choix contraire */
  b=load();await b.start();await b.connect();await b.run(20);
  assert.strictEqual(b.cons.length,0);
  await b.run(12,{cfps:8,o:{framesPerSecond:8}});
  assert(b.cons.some(c=>JSON.stringify(c).includes('"frameRate":30')),'30 images/s demandées à la caméra : '+JSON.stringify(b.cons));
  assert(/automatiquement/.test(b.$('fluidinfo').textContent),'la personne est prévenue : '+b.$('fluidinfo').textContent);
  const nc=b.cons.length;await b.run(30,{cfps:8,o:{framesPerSecond:8}});assert.strictEqual(b.cons.length,nc,'une seule fois');
  assert.strictEqual(b.$('fluid').value,'off','le réglage de la personne n\'est pas modifié');
  b=load({ls:{fluid:'on'}});await b.start();await b.connect();const c0=b.cons.length;await b.run(40,{cfps:8,o:{framesPerSecond:8}});assert.strictEqual(b.cons.length,c0,'déjà activé par la personne : rien de plus');
  b=load();await b.start();await b.connect();await b.run(20);await b.ev("applySet({fluid:'off'})");   /* choix explicite : pas d'activation automatique ensuite */
  await b.ev("applyChanges(['fluid'])");await tick();const c1=b.cons.length;await b.run(40,{cfps:8,o:{framesPerSecond:8}});assert.strictEqual(b.cons.length,c1,'choix explicite de la personne respecté');

  /* 13) caméra coupée pendant que OBS demande une liaison : on attend la reprise puis on négocie une seule fois (pas de tempête de renégociations) */
  b=load();s=await b.start();await b.connect();b.pc().connectionState='failed';
  b.streams[0].getVideoTracks()[0].readyState='ended';const np2=b.pcs.length;
  s.say({type:'viewer-joined'});await tick();
  assert.strictEqual(b.pcs.length,np2,'caméra coupée : pas de liaison sans image');assert.strictEqual(b.ev('pendingOffer'),true);
  await b.ev('recoverCam()');await tick();
  assert.strictEqual(b.pcs.length,np2+1,'caméra reprise : la négociation en attente est faite');assert.strictEqual(b.ev('pendingOffer'),false);

  /* 13b) OBS : sa liaison de contrôle saute puis revient alors que la vidéo n'a jamais cessé : le téléphone ne ferme rien et ne renégocie rien */
  b=load();s=await b.start();await b.connect();pc=b.pc();const np3=b.pcs.length;
  assert.strictEqual(b.ev('obsHere'),true);
  s.say({type:'viewer-left'});await tick();
  assert(!pc.closed,'OBS parti (liaison de contrôle) : la liaison vidéo reste ouverte');assert(!b.body.classList.contains('live'));assert.strictEqual(b.ev('obsHere'),false);
  s.say({type:'viewer-joined',keep:true});await tick();
  assert.strictEqual(b.pcs.length,np3,'OBS revient avec sa liaison intacte : aucune renégociation');assert(b.body.classList.contains('live'),'l\'état « en direct » est rétabli');
  /* OBS revient mais sa liaison est perdue (page rechargée) : nouvelle négociation */
  s.say({type:'viewer-left'});await tick();s.say({type:'viewer-joined',keep:false});await tick();assert.strictEqual(b.pcs.length,np3+1,'page OBS rechargée : nouvelle liaison');
  /* personne en face : pas de nouvelles offres dans le vide quand la liaison tombe */
  b.pc().connect();s.say({type:'viewer-left'});await tick();const nt=b.timers.length,np4=b.pcs.length;b.pc().connectionState='failed';b.pc().onconnectionstatechange();
  assert.strictEqual(b.timers.length,nt,'OBS absent : aucune nouvelle tentative programmée');assert.strictEqual(b.pcs.length,np4);
  /* OBS présent : tentatives, avec attente croissante */
  s.say({type:'viewer-joined',keep:false});await tick();b.pc().connect();const nt2=b.timers.length;b.pc().connectionState='failed';b.pc().onconnectionstatechange();assert.strictEqual(b.timers.length,nt2+1,'OBS présent : nouvelle tentative programmée');

  /* 14) échecs de liaison de suite : attente de plus en plus longue (1, 2, 4, 8 s) */
  b=load();await b.start();await b.connect();const waits=[];
  for(let i=0;i<5;i++){const t=b.timers.length;b.pc().connectionState='failed';b.pc().onconnectionstatechange();waits.push(b.timers[t].ms)}
  assert.deepStrictEqual(waits,[1000,2000,4000,8000,8000],'attente croissante : '+waits);

  /* 15) téléphone modeste : interface légère d'emblée, vidéo d'attente déchargée pendant le direct, aperçu en pause quand les commandes sont cachées */
  b=load({mem:2,cores:4,ua:'Mozilla/5.0 (Linux; Android 8.1.0; Redmi) Chrome/90'});
  assert(b.body.classList.contains('lite'),'téléphone modeste : mode économique d\'emblée');
  const w=b.$('wait');b.ev('updateWait()');assert(w.querySelectorAll()[0].attrs.src,'avant le direct : vidéo d\'attente chargée');
  await b.start();await b.connect();b.ev('updateWait()');
  assert(!w.querySelectorAll()[0].attrs.src&&!w.querySelectorAll()[1].attrs.src,'direct en cours : la vidéo d\'attente libère sa mémoire');
  b.ev('hideUI()');assert.strictEqual(b.$('v').paused,true,'commandes cachées : aperçu en pause');assert.strictEqual(b.$('v').style.visibility,'hidden');assert.strictEqual(b.$('veil').hidden,false,'aperçu coupé : un message dit que le direct continue');
  b.ev('showUI()');assert.strictEqual(b.$('v').paused,false,'commandes visibles : aperçu rallumé');assert.strictEqual(b.$('v').style.visibility,'');assert.strictEqual(b.$('veil').hidden,true,'aperçu visible : pas de message');
  b.ev('stopLive()');b.ev('updateWait()');assert(w.querySelectorAll()[0].attrs.src,'direct terminé : écran d\'attente rechargé');
  assert.strictEqual(b.ac.opts.latencyHint,'playback','audio : tampons longs en mode économique');
  b=load();assert.strictEqual(b.ev('liteWanted()'),false);await b.ev("applySet({lite:'on'})");assert(b.body.classList.contains('lite'),'PC : mode économique forcé');
  await b.ev("applySet({lite:'off'})");assert(!b.body.classList.contains('lite'));assert.strictEqual(b.$('lite').value,'off');
  await b.ev("applySet({lite:'zzz'})");assert.strictEqual(b.$('lite').value,'off','valeur fausse ignorée');

  /* 16) écran sombre : seulement après 30 s de direct, commandes cachées et téléphone non branché ; il se rallume au toucher et à l'arrêt */
  b=load({native:bb=>({status:()=>JSON.stringify({charging:false,battery:70}),dim:on=>bb.dims.push(on),keepAlive(){}})});
  await b.start();await b.connect();await b.run(3);b.ev('hideUI()');assert.deepStrictEqual(b.dims,[],'moins de 30 s de direct : écran inchangé');
  await b.run(30);assert.deepStrictEqual(b.dims,[true],'plus de 30 s, commandes cachées, pas sur secteur : écran sombre');
  b.ev('showUI()');assert.deepStrictEqual(b.dims,[true,false],'toucher : l\'écran revient');
  b.ev('hideUI()');assert.deepStrictEqual(b.dims,[true,false,true]);b.ev('stopLive()');assert.deepStrictEqual(b.dims,[true,false,true,false],'fin du direct : écran normal');
  b=load({native:bb=>({status:()=>JSON.stringify({charging:true,battery:100}),dim:on=>bb.dims.push(on),keepAlive(){}})});
  await b.start();await b.connect();await b.run(40);b.ev('hideUI()');await b.run(2);assert.deepStrictEqual(b.dims,[],'sur secteur (mode automatique) : écran inchangé');
  b.$('eco').value='on';b.ev('applyDim()');assert.deepStrictEqual(b.dims,[true],'mode « toujours » : écran sombre même sur secteur');
  b=load();await b.start();await b.connect();await b.run(40);b.ev('hideUI()');await b.run(2);   /* ancien APK : pas de méthode dim, aucune erreur */
  assert(true);

  /* 17) arrêt du direct : tout repart de zéro (palier, débit retenu, modes automatiques) */
  b=load();await b.start();await b.connect();await b.run(30);await b.run(30,{o:{qualityLimitationReason:'cpu'}});assert(lvl(b)>0&&b.body.classList.contains('lite'));
  b.ev('stopLive()');
  assert.strictEqual(lvl(b),0);assert.strictEqual(b.ev('goodKbps'),0);assert.strictEqual(b.ev('liteAuto'),false);assert(!b.body.classList.contains('lite'),'fin du direct : l\'interface normale revient');
  assert.strictEqual(b.ev('running'),false);

  /* 18) code refusé par le serveur Internet : message adapté */
  b=load({ls:{net:'internet',haddr:'live.eglise.org',hcode:'000000'}});s=await b.start(null);s.drop(4003);
  assert(/serveur Internet/.test(b.$('m').textContent),'code refusé : on parle du serveur Internet : '+b.$('m').textContent);

  /* 19) PC pas relié au relais (4010) : message clair, le téléphone reste en attente et réessaie, sans tout arrêter */
  b=load({ls:{net:'internet',haddr:'live.eglise.org',hcode:'000000'}});s=await b.start(null);s.drop(4010);
  assert(/pas relié au relais/.test(b.$('m').textContent),'PC hors ligne : '+b.$('m').textContent);assert.strictEqual(b.ev('running'),true,'le téléphone n\'abandonne pas');


  /* 20) réglages hérités du culte du 29/11 : « Netteté » (ancien réglage par défaut) et codec « Automatique » (= VP8 logiciel) passent une fois à « Automatique » et H.264 ;
         un choix fait ensuite est respecté ; « Automatique » demande H.264 en premier */
  b=load({ls:{prio:'sharp',codec:'auto'}});
  assert.strictEqual(b.$('prio').value,'auto','ancien « Netteté » par défaut : passe à « Automatique »');assert.strictEqual(b.$('codec').value,'h264','ancien codec « Automatique » : passe à H.264');
  assert.strictEqual(b.ctx.localStorage.cfg,'3','la migration ne se refait pas');
  b=load({ls:{prio:'sharp',codec:'vp8',cfg:'3'}});assert.strictEqual(b.$('prio').value,'sharp','choix explicite après migration : respecté');assert.strictEqual(b.$('codec').value,'vp8');
  b=load({ls:{prio:'fluid',codec:'vp8'}});assert.strictEqual(b.$('prio').value,'fluid','autres choix : jamais touchés');assert.strictEqual(b.$('codec').value,'vp8','VP8 choisi : respecté');
  b=load({ls:{codec:'h264',cfg:'3'}});b.$('codec').value='auto';await b.start();await b.connect();
  assert(/h264/i.test(b.vsender().codecs[0].mimeType),'« Automatique » : H.264 passe en premier (pas de VP8 logiciel par défaut)');

  /* 21) plus aucune image alors que le téléphone reste relié (application masquée) : alerte « bad » après quelques secondes, au lieu de « ok » pendant 17 min */
  b=load();await b.start();await b.connect();await b.run(20);
  assert.strictEqual(b.lastStats().level,'ok','image normale : niveau ok');
  await b.run(8,{o:{framesPerSecond:0}});
  const zz1=b.lastStats();assert.strictEqual(zz1.level,'bad','0 image/s depuis 8 s : alerte rouge');assert(/Plus aucune image/.test(zz1.diag),'le message dit quoi faire');
  await b.run(3);assert.strictEqual(b.lastStats().level,'ok','les images reviennent : alerte levée');

  /* 22) Wi-Fi 2,4 GHz + mauvaise liaison : le téléphone demande lui-même le 5 GHz (une seule fois par épisode), sans attendre « Prévenir le téléphone » */
  b=load({native:bb=>({status:()=>JSON.stringify({freq:2437,link:58,ssid:'EGLISE',charging:true,battery:90}),keepAlive(){}})});
  await b.start();await b.connect();await b.run(20);
  await b.run(8,{rtt:.9,o:{qualityLimitationReason:'bandwidth'}});
  const ww1=b.lastStats();assert.strictEqual(ww1.level,'bad');assert(/2,4 GHz/.test(ww1.diag)&&/5 GHz/.test(ww1.diag),'message : passer au 5 GHz');
  await b.run(5,{rtt:.9,o:{qualityLimitationReason:'bandwidth'}});
  assert.strictEqual(b.ev("LB.filter(x=>x.ev==='wifi24-ask').length"),1,'demande notée une seule fois dans le journal');
  b=load({native:bb=>({status:()=>JSON.stringify({freq:5560,link:150,charging:true,battery:90}),keepAlive(){}})});
  await b.start();await b.connect();await b.run(20);await b.run(8,{rtt:.9,o:{qualityLimitationReason:'bandwidth'}});
  assert(!/2,4 GHz/.test(b.lastStats().diag||''),'en 5 GHz : pas de conseil 2,4 GHz');

  /* 23) caméra introuvable : getUserMedia ne répond jamais (application masquée) → abandon après 10 s, nouvel essai, raison dans le journal ; le blocage ne dure plus */
  b=load();await b.start();await b.connect();
  b.streams[0].getVideoTracks()[0].readyState='ended';
  const gum0=b.ctx.navigator.mediaDevices.getUserMedia;b.ctx.navigator.mediaDevices.getUserMedia=()=>new Promise(()=>{});
  const rp1=b.ev('recoverCam()');await tick();
  assert.strictEqual(b.ev('recBusy'),true,'reprise en cours');
  b.timers.filter(t=>t.ms===10000).forEach(t=>t.f());
  assert.strictEqual(await Promise.race([rp1.then(()=>'fini'),new Promise(r=>setTimeout(()=>r('bloqué'),300))]),'fini','getUserMedia muet : la reprise rend la main après 10 s');await tick();
  assert.strictEqual(b.ev('recBusy'),false,'getUserMedia muet : la reprise est libérée après 10 s (avant, elle restait bloquée pour toujours)');
  assert.strictEqual(b.ev("LB.filter(x=>x.ev==='cam-recover-fail').length"),1,'échec noté avec sa raison');
  assert.strictEqual(b.ev('recTries'),1);
  b.ctx.navigator.mediaDevices.getUserMedia=gum0;

  /* 24) écran sombre : se rallume tant qu'une alerte demande une action près du téléphone, puis redevient sombre */
  b=load({native:bb=>({status:()=>JSON.stringify({charging:false,battery:70}),dim:on=>bb.dims.push(on),keepAlive(){}})});
  await b.start();await b.connect();await b.run(3);b.ev('hideUI()');await b.run(30);assert.deepStrictEqual(b.dims,[true],'écran sombre en direct normal');
  await b.run(8,{o:{framesPerSecond:0}});assert.deepStrictEqual(b.dims,[true,false],'plus d\'image : l\'écran se rallume pour montrer le message');
  await b.run(3);assert.deepStrictEqual(b.dims,[true,false,true],'problème terminé : l\'écran redevient sombre');

  /* 25) modèle, mémoire et version de l'application : annoncés au PC à CHAQUE connexion, juste après « join ». Avant, une seule fois par ouverture de l'application :
     si le PC redémarrait ensuite, il ne l'apprenait plus jamais (contrôle automatique sans modèle, aucune version dans « Tout vérifier avant le culte »). */
  b=load({ua:'Mozilla/5.0 (Linux; Android 10; moto g pure Build/QPH30) Chrome/120',mem:3,cores:6});s=await b.start();
  {const dv=x=>x.sent.filter(m=>m.type==='device'),d=dv(s);
   assert.strictEqual(d.length,1,'une annonce à la connexion');assert.strictEqual(s.sent[0].type,'join');assert.strictEqual(s.sent.indexOf(d[0]),1,'juste après « join »');
   assert.deepStrictEqual({v:d[0].v,cores:d[0].cores,ram:d[0].ram},{v:'dev',cores:6,ram:3});assert(/moto g pure/.test(d[0].ua)&&d[0].ua.length<=120);
   const n=b.timers.length;s.drop(1006);b.timers.slice(n).filter(t=>t.ms===1000).forEach(t=>t.f());await tick();
   const s2=b.sock();assert.notStrictEqual(s2,s,'nouvelle liaison après la coupure');s2.open();await tick();
   assert.strictEqual(s2.sent[0].type,'join');assert.strictEqual(dv(s2).length,1,'annoncé de nouveau à la reconnexion');assert.deepStrictEqual(dv(s2)[0],d[0],'même annonce');
   assert.strictEqual(b.ev("LB.filter(x=>x.ev==='device').length"),1,'au journal : une seule fois par ouverture de l\'application');
   /* application installée : la compilation Windows/Android remplace « const VERSION='dev' » par le numéro de version, et c'est lui qui est annoncé */
   assert(script.includes("const VERSION='dev'"),'la compilation retrouve la constante à remplacer');
   const rel=load({script:script.replace("const VERSION='dev'","const VERSION='1.4.0'")}),rs=await rel.start();
   assert.strictEqual(rs.sent.find(m=>m.type==='device').v,'1.4.0','version de la compilation annoncée');
   assert.strictEqual(rel.ev("devInfo().v.length<=20"),true)}

  /* 26) téléphones « difficiles » (marchaient avec Iriun, pas avec l'application) : micro pris, format refusé, caméra arrière refusée → le direct démarre quand même */
  {const err=n=>Object.assign(new Error(n),{name:n});
   const gumWith=rule=>{const g=async c=>{g.calls.push(JSON.stringify(c));const r=rule(c);if(r)throw err(r);const t=[];if(c.video)t.push({kind:'video',readyState:'live',contentHint:'',stop(){this.readyState='ended'},getSettings:()=>({}),getCapabilities:()=>({}),applyConstraints:async()=>{}});if(c.audio)t.push({kind:'audio',readyState:'live',stop(){this.readyState='ended'}});return new b.ctx.MediaStream(t)};g.calls=[];return g};
   /* a) micro refusé : image seule, puis tentative de son à part, direct en image seule */
   b=load();b.ctx.navigator.mediaDevices.getUserMedia=gumWith(c=>c.audio?'NotReadableError':'');
   await b.start();
   assert.strictEqual(b.ev('running'),true,'micro indisponible : le direct démarre quand même en image seule');
   assert.strictEqual(b.ev("stream.getAudioTracks().length"),0,'image seule');
   assert.strictEqual(b.ev("LB.some(x=>x.ev==='cam-mode'&&x.d.m==='image'&&x.d.au===0)"),true,'essai retenu et absence de micro notés dans le journal');
   /* b) format 16:9 / 30 i/s refusé : contraintes assouplies */
   b=load();b.ctx.navigator.mediaDevices.getUserMedia=gumWith(c=>c.video&&c.video.aspectRatio?'OverconstrainedError':'');
   await b.start();
   assert.strictEqual(b.ev('running'),true,'format refusé : le direct démarre avec des contraintes assouplies');
   assert.strictEqual(b.ev("camMode"),'souple');
   assert.strictEqual(b.ev("stream.getAudioTracks().length"),1,'le son est conservé');
   /* c) tout est refusé sauf un objectif précis */
   b=load();const g3=gumWith(c=>c.video&&!(c.video.deviceId)?'NotReadableError':'');b.ctx.navigator.mediaDevices.getUserMedia=g3;
   b.ctx.navigator.mediaDevices.enumerateDevices=async()=>[{kind:'audioinput',deviceId:'a'},{kind:'videoinput',deviceId:'cam0'},{kind:'videoinput',deviceId:'cam1'}];
   await b.start();
   assert.strictEqual(b.ev('camMode'),'objectif','un objectif précis fonctionne : le direct démarre');
   /* d) caméra vraiment refusée par l'utilisateur : on s'arrête vite, message clair, pas de boucle d'essais */
   b=load();const g4=gumWith(c=>c.video?'NotAllowedError':'');b.ctx.navigator.mediaDevices.getUserMedia=g4;
   b.$('addr').value='192.168.1.10:3000';await b.$('go').onclick();await tick();
   assert.strictEqual(b.ev('running'),false);
   assert(g4.calls.length<=2,'refus de l\'utilisateur : pas plus de 2 essais, pas de balayage inutile');
   /* e) caméra prise par une autre application (Iriun…) : message qui nomme la cause */
   b=load();b.ctx.navigator.mediaDevices.getUserMedia=gumWith(c=>c.video?'NotReadableError':'');
   b.$('addr').value='192.168.1.10:3000';await b.$('go').onclick();await tick();
   assert.strictEqual(b.ev('running'),false,'caméra occupée : le direct ne démarre pas');
   assert(/autre application/.test(b.ev("$('m').textContent")),'caméra occupée : la cause est dite')}

  /* 27) Définitions PAIRES (journal du 09/12) : 853×480 et 962×541 (dimension impaire) font quitter la puce vidéo pour l'encodeur logiciel (48 mesures sur 48) */
  {assert.strictEqual(Math.floor(1280/1.5)%2,1,'l\'ancien facteur 1,5 donnait 853 : impair');assert.strictEqual(Math.floor(720/1.33)%2,1,'l\'ancien facteur 1,33 donnait 541 : impair');
   for(const [w,h] of [[1280,720],[1920,1080],[960,540],[640,360]]){
     b=load({size:[w,h]});await b.start();await b.connect();await b.run(30);
     for(let n=0;n<5;n++){await b.ev('setLevel('+n+')');await tick();
       const g=b.vsender().p.encodings[0].scaleResolutionDownBy,W=Math.floor(w/g),H=Math.floor(h/g),want=b.ev('LV['+n+'].f');
       assert(W%2===0&&H%2===0,w+'×'+h+' palier '+n+' : '+W+'×'+H+' (facteur '+g+') doit être pair');
       assert(Math.abs(w/g-w/want)<=26,'le facteur reste proche de celui voulu : '+g+' pour '+want);
       if(n===0)assert.strictEqual(g,1,'palier 0 : aucune réduction')}}
   b=load({size:[1280,720]});await b.start();b.ev('lvl=2');await b.connect();   /* liaison neuve au palier 2 : même règle */
   const g2=b.vsender().p.encodings[0].scaleResolutionDownBy;assert(Math.floor(1280/g2)%2===0&&Math.floor(720/g2)%2===0,'liaison neuve au palier 2 : définition paire ('+g2+')');
   b=load();await b.start();b.ev('lvl=2');await b.connect();assert.strictEqual(b.vsender().p.encodings[0].scaleResolutionDownBy,1.5,'taille de caméra inconnue : facteur inchangé')}

  /* 28) « bandwidth » sans latence ni perte : le navigateur choisit une définition plus basse, ce n'est pas une panne (journal du 09/12 : 38 % du direct en alerte rouge à tort) */
  b=load();await b.start();await b.connect();await b.run(20);
  await b.run(25,{o:{qualityLimitationReason:'bandwidth'},rtt:.02});
  assert.strictEqual(b.lastStats().level,'ok','limite de débit seule, 20 ms, 0 % de perte : pas d\'alerte rouge');assert(!b.lastStats().diag,'aucun message');assert.strictEqual(lvl(b),0);
  await b.run(8,{o:{qualityLimitationReason:'bandwidth'},rtt:.4});assert.strictEqual(b.lastStats().level,'bad','limite de débit + 400 ms de latence : l\'alerte reste');
  b=load();await b.start();await b.connect();await b.run(20);await b.run(8,{o:{qualityLimitationReason:'bandwidth'},loss:.05});assert.strictEqual(b.lastStats().level,'bad','limite de débit + 5 % de perte : l\'alerte reste');

  /* 29) palier 4 (20 images/s voulues) : ni « lumière insuffisante » ni image de nuit automatique ; une caméra vraiment lente déclenche toujours (journal du 09/12) */
  b=load();await b.start();await b.connect();await b.run(20);b.ev('lvl=4;okSince=0;lastAdapt=Date.now()');
  const nc4=b.cons.length;await b.run(14,{cfps:19,o:{framesPerSecond:19}});
  assert.strictEqual(b.lastStats().level,'ok','19 images/s avec un plafond de 20 : pas d\'alerte ('+b.lastStats().diag+')');assert.strictEqual(b.cons.length,nc4,'l\'image fluide de nuit ne se déclenche pas à tort');
  await b.run(14,{cfps:10,o:{framesPerSecond:10}});assert(b.cons.length>nc4,'10 images/s : la caméra est vraiment lente, l\'image de nuit se déclenche');
  b=load();await b.start();await b.connect();await b.run(20);await b.run(5,{cfps:20,o:{framesPerSecond:20}});assert(/lumière/.test(b.lastStats().diag||''),'palier 0 (30 images/s voulues) et 20 mesurées : alerte « lumière » conservée');

  /* 30) image fluide de nuit AUTOMATIQUE : jamais de luminosité augmentée (elle allonge le temps de pose, donc baisse les images/s) ; choix explicite : inchangé */
  b=load();await b.start();await b.connect();await b.run(20);await b.run(12,{cfps:8,o:{framesPerSecond:8}});
  assert(b.cons.length>0&&b.cons.every(c=>!JSON.stringify(c).includes('exposureCompensation')),'automatique : pas de compensation d\'exposition : '+JSON.stringify(b.cons));
  b=load({ls:{fluid:'on'}});await b.start();assert(b.cons.some(c=>JSON.stringify(c).includes('exposureCompensation')),'choix explicite « Activé » : luminosité augmentée comme avant');

  /* 31) l'image de nuit automatique a fait BAISSER la cadence de la caméra : retirée, caméra rouverte sans elle (journal du 09/12 : 19-20 → 14-15 images/s pendant 2 minutes) */
  b=load();await b.start();await b.connect();await b.run(20);await b.run(10,{cfps:12,o:{framesPerSecond:12}});
  assert.strictEqual(b.ev('fluidAuto'),true,'image de nuit activée toute seule');
  await b.run(22,{cfps:6,o:{framesPerSecond:6}});
  assert.strictEqual(b.ev('fluidAuto'),false,'cadence passée de 12 à 6 : réglage automatique retiré');
  assert.strictEqual(b.ev("LB.filter(x=>x.ev==='fluid-auto-undo').length"),1,'noté une seule fois dans le journal');
  {const g0=b.gum,t=b.timers.filter(x=>x.ms===0).pop();assert(t,'reprise de la caméra programmée');await t.f();await tick();
   assert(b.gum>g0,'caméra rouverte');assert.strictEqual(b.ev('EXTRA.length'),0,'sans les réglages de nuit automatiques')}
  b=load();await b.start();await b.connect();await b.run(20);await b.run(10,{cfps:12,o:{framesPerSecond:12}});await b.run(22,{cfps:12,o:{framesPerSecond:12}});
  assert.strictEqual(b.ev('fluidAuto'),true,'cadence inchangée : le réglage reste');assert.strictEqual(b.ev("LB.filter(x=>x.ev==='fluid-auto-undo').length"),0);

  /* 32) mesures pour juger la prochaine fois si « bandwidth » vient du réseau ou de l'encodeur : débit estimé, débit visé, QP */
  b=load();await b.start();await b.connect();await b.run(3);
  b.pc().stats.get('p').availableOutgoingBitrate=6.5e6;
  {const o=b.pc().stats.get('o');o.qpSum=1000;o.framesEncoded=100;await b.statsFn();await tick(2);
   o.qpSum=1000+30*30;o.framesEncoded=130;b.clock+=1000;await b.statsFn();await tick(2)}
  {const st=b.lastStats();assert.strictEqual(st.avail,6500,'débit estimé disponible (kb/s)');assert.strictEqual(st.tgt,4000,'débit visé (kb/s)');assert.strictEqual(st.qp,30,'QP moyen sur l\'intervalle')}

  /* 33) suivre le PC quand son adresse change : adresses annoncées par le PC, essai des adresses connues après 3 échecs, bascule locale ↔ Internet */
  {const drops=async(bb,n)=>{bb.sock().drop(1006);for(let i=0;i<n;i++){const t=bb.timers.filter(x=>x.ms===1000).pop();await t.f();bb.sock().drop(1006)}await tick(12)};   /* une connexion ouverte puis n tentatives sans réponse */
   const known=(o)=>JSON.stringify({pc:'PC-EGLISE',t:1,lan:[],tun:'',...o});
   const hello=ok=>async u=>{if(ok.some(x=>u===x))return{ok:true,json:async()=>({app:'tpr-live',name:/autre/.test(u)?'PC-AUTRE':'PC-EGLISE'})};throw new Error('injoignable')};
   /* a) le PC annonce ses adresses : gardées, valeurs douteuses écartées */
   b=load();s=await b.start();s.say({type:'addrs',pc:'PC-EGLISE',lan:['192.168.1.10:3000','192.168.1.11:3000','x/../y','a b'],tun:'abc.lhr.life'});await tick();
   let kn=JSON.parse(b.ctx.localStorage.known);assert.deepStrictEqual(kn.lan,['192.168.1.10:3000','192.168.1.11:3000'],'adresses du réseau gardées, texte douteux écarté');assert.strictEqual(kn.tun,'abc.lhr.life');assert.strictEqual(b.ctx.localStorage.pcname,'PC-EGLISE');
   s.say({type:'addrs',pc:'PC-EGLISE',lan:[],tun:''});await tick();kn=JSON.parse(b.ctx.localStorage.known);assert.deepStrictEqual(kn.lan,['192.168.1.10:3000','192.168.1.11:3000'],'un message sans adresses locales (téléphone venu d\'Internet) n\'efface pas les anciennes');assert.strictEqual(kn.tun,'','tunnel arrêté : oublié');
   /* b) le PC a pris une autre adresse sur le Wi-Fi : après 3 échecs, l'adresse connue qui répond est reprise */
   b=load({ls:{addr:'192.168.1.10:3000',pcname:'PC-EGLISE',known:known({lan:['192.168.1.10:3000','192.168.1.11:3000']})},extra:{fetch:hello(['http://192.168.1.11:3000/hello'])}});
   await b.start(null);await drops(b,3);
   assert.strictEqual(b.$('addr').value,'192.168.1.11:3000','nouvelle adresse reprise toute seule');assert.strictEqual(b.ctx.localStorage.addr,'192.168.1.11:3000');
   assert.strictEqual(b.ev("LB.filter(x=>x.ev==='follow').length"),1,'noté dans le journal');
   {const t=b.timers.filter(x=>x.ms===1000).pop();await t.f();assert.strictEqual(b.sock().url,'ws://192.168.1.11:3000/ws','la tentative suivante vise la nouvelle adresse')}
   /* c) pas avant 3 échecs, et jamais vers un autre PC TPR Live (autre église) */
   b=load({ls:{addr:'192.168.1.10:3000',pcname:'PC-EGLISE',known:known({lan:['192.168.1.10:3000','192.168.1.77:3000']})},extra:{fetch:hello(['http://192.168.1.77:3000/hello'])}});
   await b.start(null);await drops(b,1);assert.strictEqual(b.$('addr').value,'192.168.1.10:3000','2 échecs : on attend encore');
   b=load({ls:{addr:'192.168.1.10:3000',pcname:'PC-EGLISE',known:known({lan:['192.168.1.10:3000','192.168.1.88:3000']})},extra:{fetch:async u=>({ok:true,json:async()=>({app:'tpr-live',name:'PC-AUTRE'})})}});
   await b.start(null);await drops(b,3);assert.strictEqual(b.$('addr').value,'192.168.1.10:3000','un PC TPR Live d\'un autre nom n\'est pas le bon');assert.strictEqual(b.ev("LB.filter(x=>x.ev==='follow').length"),0);
   /* d) réglé sur Internet, tunnel disparu, mais le téléphone est revenu au Wi-Fi de l'église : il repasse en local */
   b=load({ls:{net:'internet',haddr:'old.lhr.life',hcode:'999999',code:'123456',pcname:'PC-EGLISE',known:known({lan:['192.168.1.10:3000'],tun:'old.lhr.life'})},extra:{fetch:hello(['http://192.168.1.10:3000/hello'])}});
   await b.start(null);await drops(b,3);assert.strictEqual(b.$('net').value,'local');assert.strictEqual(b.ctx.localStorage.net,'local');assert.strictEqual(b.$('addr').value,'192.168.1.10:3000');
   assert.strictEqual(b.$('haddr').value,'old.lhr.life','l\'adresse Internet réglée reste notée');
   /* e) en Wi-Fi local, PC introuvable, mais son tunnel répond (téléphone parti en 4G) : il passe en Internet */
   b=load({ls:{addr:'192.168.1.10:3000',pcname:'PC-EGLISE',code:'123456',hcode:'999999',known:known({lan:['192.168.1.10:3000'],tun:'new.lhr.life'})},extra:{fetch:hello([])}});
   await b.start(null);{const bb=b;bb.sock().drop(1006);for(let i=0;i<3;i++){const t=bb.timers.filter(x=>x.ms===1000).pop();await t.f();bb.sock().drop(1006)}}
   {const p=b.sockets.find(x=>x.url==='wss://new.lhr.life/ws');assert(p,'la porte du tunnel est essayée : '+b.sockets.map(x=>x.url));p.open();await tick(12)}
   assert.strictEqual(b.$('net').value,'internet');assert.strictEqual(b.$('haddr').value,'new.lhr.life');assert.strictEqual(b.ctx.localStorage.haddr,'new.lhr.life');
   /* f) rien de connu, ou déjà sur la bonne adresse : rien ne bouge */
   b=load({ls:{addr:'192.168.1.10:3000',extra:undefined},extra:{fetch:hello(['http://192.168.1.10:3000/hello'])}});await b.start(null);await drops(b,3);assert.strictEqual(b.$('addr').value,'192.168.1.10:3000');assert.strictEqual(b.ev("LB.filter(x=>x.ev==='follow').length"),0)}

  /* 34) nouveautés : arrêt protégé (maintenir 2 s), luminosité, grille, niveau, vibration, QR code, enregistrement */
  {
    b=load();await b.start();await b.connect();
    assert.strictEqual(b.ev('guardOn()'),true,'arrêt protégé par défaut');assert.strictEqual(b.$('gol').textContent,'Maintenir');
    await b.$('go').onclick();assert.strictEqual(b.ev('running'),true,'un simple appui ne coupe plus le direct');
    b.ev('holdStart()');assert.strictEqual(b.timers[b.timers.length-1].ms,2000,'il faut maintenir 2 secondes');assert.strictEqual(b.ev('holdT')!==0,true);
    b.ev('holdCancel()');assert.strictEqual(b.ev('holdT'),0,'doigt levé trop tôt : rien ne se passe');assert.strictEqual(b.ev('running'),true);
    b.ev('holdStart()');await b.timers[b.timers.length-1].f();await tick();assert.strictEqual(b.ev('running'),false,'maintenu 2 s : le direct se termine');
    /* réglage « un seul appui » : l'ancien comportement */
    b=load({ls:{guard:'off'}});await b.start();await b.connect();assert.strictEqual(b.$('gol').textContent,'Terminer');
    await b.$('go').onclick();assert.strictEqual(b.ev('running'),false,'garde désactivée : un appui termine');

    /* luminosité à la main : envoyée à la caméra, retenue, remise en automatique */
    b=load();await b.start();await b.connect();
    assert.strictEqual(await b.ev('setExp(1.5)'),true);assert.strictEqual(b.ev('expUser'),1.5);
    assert(b.cons.some(c=>JSON.stringify(c).includes('"exposureCompensation":1.5')),'luminosité demandée à la caméra : '+JSON.stringify(b.cons.slice(-2)));
    assert.strictEqual(await b.ev('setExp(9)'),true);assert.strictEqual(b.ev('expUser'),2,'bornée à la plage du téléphone');
    await b.ev('setExp(null)');assert.strictEqual(b.ev('expUser'),null);
    /* les autres réglages (flash, zoom) emportent la luminosité choisie : sinon ils l'écraseraient */
    await b.ev('setExp(-1)');const nc=b.cons.length;await b.ev("setTorch(true)");
    assert(b.cons.slice(nc).some(c=>JSON.stringify(c).includes('"exposureCompensation":-1')&&JSON.stringify(c).includes('"torch":true')),'flash + luminosité choisie dans la même demande : '+JSON.stringify(b.cons.slice(nc)));

    /* ordres du PC : valeurs vérifiées puis enregistrées comme réglages locaux ; fausses valeurs ignorées */
    b=load();await b.start();
    await b.ev("applySet({guard:'off',vib:'off',grid:'thirds',level:'on',rec:'auto'})");
    assert.strictEqual(b.$('guard').value,'off');assert.strictEqual(b.$('vib').value,'off');assert.strictEqual(b.$('grid').value,'thirds');assert.strictEqual(b.$('level').value,'on');assert.strictEqual(b.$('rec').value,'auto');
    assert.strictEqual(b.ctx.localStorage.guard,'off');assert.strictEqual(b.ctx.localStorage.grid,'thirds');
    assert(b.body.classList.contains('grid-thirds')&&b.body.classList.contains('lvl-on'),'grille et niveau affichés');
    await b.ev("applySet({guard:'zzz',vib:1,grid:'diag',level:'oui',rec:'toujours'})");
    assert.strictEqual(b.$('guard').value,'off');assert.strictEqual(b.$('grid').value,'thirds');assert.strictEqual(b.$('rec').value,'auto','valeurs fausses ignorées');
    await b.ev("applySet({exp:1})");assert.strictEqual(b.ev('expUser'),1);await b.ev("applySet({exp:null})");assert.strictEqual(b.ev('expUser'),null);
    /* le téléphone annonce au PC qu'il connaît ces réglages */
    b.ev('reportSet()');const rp=b.sock().sent.filter(x=>x.type==='settings').pop();
    assert.strictEqual(rp.feat,2);assert.strictEqual(rp.guard,'off');assert.strictEqual(rp.grid,'thirds');assert.strictEqual(rp.rec,'auto');assert.strictEqual(rp.recok,false,'pas d\'enregistrement sans la version native');assert.strictEqual(rp.emin,-2);

    /* QR code du PC : seul le bon format est accepté ; l'adresse et le code sont revérifiés */
    const q=t=>JSON.parse(JSON.stringify(b.ev('parseQR('+JSON.stringify(t)+')')));
    assert.deepStrictEqual(q('TPRLIVE1;m=local;a=192.168.1.10%3A3000;c=123456;n=PC-EGLISE;k=2'),{m:'local',a:'192.168.1.10:3000',c:'123456',n:'PC-EGLISE',k:2});
    assert.strictEqual(q('TPRLIVE1;m=internet;a=live.eglise.org;c=ab12;n=;k=1').m,'internet');
    for(const bad of['','https://exemple.org','TPRLIVE1;a=evil.example/x;c=1','TPRLIVE1;a=192.168.1.10:3000;c=<script>','TPRLIVE1;a=%E0%A4%A;c=1','TPRLIVE1;a=1.2.3.4;c='+'9'.repeat(60)])assert.strictEqual(q(bad),null,'refusé : '+bad);
    assert.strictEqual(q('TPRLIVE1;a=192.168.1.10:3000;c=1;k=9').k,0,'numéro de caméra hors 1 à 4 ignoré');
    b.ev("applyQR(parseQR('TPRLIVE1;m=local;a=10.0.0.7%3A3000;c=654321;n=PC;k=3'))");
    assert.strictEqual(b.$('addr').value,'10.0.0.7:3000');assert.strictEqual(b.$('code').value,'654321');assert.strictEqual(b.$('cam').value,'3');assert.strictEqual(b.ctx.localStorage.addr,'10.0.0.7:3000');

    /* niveau : angle de l'horizon */
    const rf=(x,y,a)=>+b.ev('rollFrom('+x+','+y+','+a+')');
    assert(Math.abs(rf(0,9.8,0))<.01&&Math.abs(rf(9.8,0,90))<.01,'téléphone droit : 0°');assert(Math.abs(rf(1.7,9.65,0)+10)<.2,'penché de 10° : '+rf(1.7,9.65,0));
  }

  /* 35) code refusé ou caméra prise : le direct s'arrête VRAIMENT, même avec l'arrêt protégé (réglage par défaut). Avant, le téléphone restait bloqué « en direct », sans se reconnecter. */
  for(const code of[4003,4000]){b=load();await b.start();await b.connect();assert.strictEqual(b.ev('guardOn()'),true);b.sock().drop(code);await tick();
    assert.strictEqual(b.ev('running'),false,'fermeture '+code+' : direct arrêté');assert(b.streams.every(s=>s.getVideoTracks()[0].readyState==='ended'),'caméra éteinte')}
  b=load();await b.start();for(let i=0;i<9;i++){b.sock().drop(4001);const t=b.timers.filter(x=>x.ms===3000).pop();if(b.ev('running'))t.f()}
  assert.strictEqual(b.ev('running'),false,'caméra occupée trop longtemps : on abandonne');

  /* 36) deux appuis rapides sur « Démarrer » (la caméra met une ou deux secondes à s'ouvrir) : une seule caméra, une seule liaison */
  b=load();b.$('addr').value='192.168.1.10:3000';await Promise.all([b.$('go').onclick(),b.$('go').onclick()]);await tick();
  assert.strictEqual(b.gum,1,'caméra ouverte une seule fois');assert.strictEqual(b.sockets.length,1,'une seule connexion au PC');

  /* 37) direct terminé pendant que la caméra se rouvre : elle s'éteint dès qu'elle répond */
  {b=load();await b.start();await b.connect();const md=b.ctx.navigator.mediaDevices,real=md.getUserMedia;let go;md.getUserMedia=()=>new Promise(r=>{go=async()=>r(await real())});
    const p=b.ev('recoverCam()');await tick();b.ev('stopLive()');await go();await p;await tick();
    assert(b.streams.every(s=>s.getTracks().every(t=>t.kind!=='video'||t.readyState==='ended')),'aucune caméra ne reste allumée après l\'arrêt');assert.strictEqual(b.ev('stream'),null)}

  /* 38) reprise de la caméra : le zoom et le flash sont remis (le cadrage ne saute pas à l'antenne) */
  b=load();await b.start();await b.connect();b.ev('setZoom(2.5)');await b.ev('setTorch(true)');{const n=b.cons.length;await b.ev('recoverCam()');await tick();
    assert(b.cons.slice(n).some(c=>{const t=JSON.stringify(c);return t.includes('"zoom":2.5')&&t.includes('"torch":true')}),'zoom et flash redemandés');assert.strictEqual(+b.$('zoom').value,2.5)}

  /* 39) enregistrement de secours : il continue, dans un nouveau fichier, quand la caméra est rouverte (avant : « REC » affiché, mais plus rien d'enregistré) */
  {const recs=[];class MR{constructor(s){this.s=s;this.state='inactive';recs.push(this)}start(){this.state='recording'}stop(){this.state='inactive';this.onstop&&this.onstop()}static isTypeSupported(){return true}}
    const native=()=>({recAppend:()=>true,recFree:()=>5e9,recList:()=>'[]',status:()=>'{}'});
    b=load({ls:{rec:'on'},extra:{MediaRecorder:MR},native});await b.start();await b.connect();assert.strictEqual(recs.length,1,'enregistrement démarré avec le direct');
    await b.ev('recoverCam()');await tick();assert.strictEqual(recs.length,2,'nouvel enregistreur sur la nouvelle image');assert.deepStrictEqual(recs.map(r=>r.state),['inactive','recording']);
    recs[1].stop();assert.strictEqual(b.ev('REC.mr'),null,'arrêté tout seul (caméra coupée) : plus affiché comme actif');
    await b.ev('recoverCam()');await tick();assert.strictEqual(recs.length,3,'il repart avec la caméra');
    b.ev('recStop()');await b.ev('recoverCam()');await tick();assert.strictEqual(recs.length,3,'arrêté exprès : il ne repart pas')}

  /* 40) adresse du PC écrite avec http:// (acceptée pour le direct) : la recherche de mise à jour la comprend aussi */
  {const asked=[];b=load({ls:{addr:'http://192.168.1.10:3000/'},extra:{fetch:async u=>{asked.push(u);throw new Error('x')}},script:script.replace("const VERSION='dev'","const VERSION='1.0.0'")});await tick();
    assert(asked.includes('http://192.168.1.10:3000/apk-version.json'),'adresse demandée : '+asked)}

  console.log('OK page téléphone complète (suivi du PC si son adresse change, départ doux, paliers, Internet/TURN, économie, reprise, réglages hérités, plus d image, 2,4 GHz, caméra muette, écran sombre, annonce du modèle et de la version)');
})().catch(e=>{console.error(e);process.exit(1)});
