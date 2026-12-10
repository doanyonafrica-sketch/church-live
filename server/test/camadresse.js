/* Caméra qui change d'adresse : trois cas et le tableau des adresses fixes.
   1. caméra JAMAIS vue depuis le lancement (adresse changée pendant que TPR Live était fermé) : cherchée aussi, sans être comptée comme une coupure ;
   2. caméra sans ONVIF : retrouvée par sa MAC (balayage du réseau + table ARP), l'adresse n'est reprise que si la caméra y répond vraiment ;
   3. « Adresses fixes » : tableau appareil → adresse → MAC à recopier dans la box ;
   4. le téléphone suit le PC (adresses annoncées, bascule locale ↔ Internet) et le PC annonce son tunnel (test/suivi.js). */
const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path'),net=require('net'),vm=require('vm');
const {createWatch}=require('../camwatch'),NI=require('../netinfo');
const M1='aa:bb:cc:dd:ee:01',sleep=ms=>new Promise(r=>setTimeout(r,ms));
const waitFor=async(f,ms=10000)=>{const t=Date.now();while(Date.now()-t<ms){if(await f())return true;await sleep(40)}return false};
(async()=>{
  /* 1. veille : caméra jamais vue */
  {const st={t:1e12,up:[],down:[],moved:[],finds:0,mov:false},c={id:'a',name:'Dôme',host:'192.168.1.5',port:80,mac:M1};
    const w=createWatch({list:()=>[c],alive:async x=>x.host==='192.168.1.9',find:async()=>{st.finds++;return{host:'192.168.1.9'}},
      onUp:(id,i)=>st.up.push(i),onDown:()=>st.down.push(1),onMoved:(id,m)=>{st.moved.push(m);c.host=m.to},now:()=>st.t,calm:0});
    const tk=async(d=5000)=>{st.t+=d;await w.tick()};
    await w.tick();await tk();
    let s=w.status()[0];assert.strictEqual(s.state,'unknown','jamais vue : « inconnue », pas « coupée »');assert.strictEqual(s.absent,true);assert.strictEqual(st.down.length,0,'aucune alerte de coupure');
    assert.strictEqual(st.finds,0,'pas de recherche avant 12 s');
    await tk();await tk();   /* 15 s après le premier raté */
    assert.strictEqual(st.finds,1,'cherchée après 12 s même si jamais vue');assert.strictEqual(st.moved.length,1);assert.strictEqual(c.host,'192.168.1.9');
    await tk();s=w.status()[0];assert.strictEqual(s.state,'up','retrouvée : connectée');assert.strictEqual(st.up.length,1);assert(st.up[0].moved&&st.up[0].moved.to==='192.168.1.9','la reprise dit d\'où elle vient');
    assert.strictEqual(st.down.length,0)}
  {const st={t:1e12,finds:0},c={id:'a',name:'Dôme',host:'192.168.1.5',port:80,mac:M1};   /* introuvable : recherche espacée de 60 s */
    const w=createWatch({list:()=>[c],alive:async()=>false,find:async()=>{st.finds++;return null},now:()=>st.t});
    for(let i=0;i<5;i++){st.t+=5000;await w.tick()}assert.strictEqual(st.finds,1);
    for(let i=0;i<8;i++){st.t+=5000;await w.tick()}assert.strictEqual(st.finds,1,'moins de 60 s depuis la dernière recherche');
    for(let i=0;i<5;i++){st.t+=5000;await w.tick()}assert.strictEqual(st.finds,2,'puis une recherche par minute, pas plus');assert.strictEqual(w.status()[0].state,'unknown')}
  console.log('OK veille : caméra jamais vue cherchée (pas une coupure), retrouvée, recherche espacée d\'une minute');

  /* 2. table ARP et balayage */
  {const lst=[{name:'Ethernet',ip:'192.168.1.10',mask:'255.255.255.0'}],fake=out=>(c,a,o,cb)=>cb(null,out);
    const win='Interface: 192.168.1.10 --- 0x5\r\n  Internet Address      Physical Address      Type\r\n  192.168.1.9           AA-BB-CC-DD-EE-01     dynamic\r\n  192.168.1.255         ff-ff-ff-ff-ff-ff     static\r\n  224.0.0.22            01-00-5e-00-00-16     static\r\n  10.0.0.7              AA-BB-CC-DD-EE-77     dynamic\r\n';
    const t=await NI.arpTable({run:fake(win),list:lst,win:true});assert.deepStrictEqual([...t],[[M1,['192.168.1.9']]],'diffusion, multicast et autre réseau ignorés');
    const lin='Address HWtype HWaddress Flags Mask Iface\n192.168.1.9 ether aa:bb:cc:dd:ee:01 C eth0\n192.168.1.5 ether aa:bb:cc:dd:ee:01 C eth0\n';
    assert.deepStrictEqual((await NI.arpTable({run:fake(lin),list:lst,win:false})).get(M1),['192.168.1.9','192.168.1.5'],'Linux aussi, plusieurs adresses pour une MAC');
    const touched=[];await NI.sweepArp({list:lst,probe:async h=>{touched.push(h)},run:fake(''),win:false});
    assert.strictEqual(touched.length,253,'tout le /24 du PC sauf le PC');assert(!touched.includes('192.168.1.10')&&touched.includes('192.168.1.9'));
    let ran=0;assert.strictEqual((await NI.arpTable({run:()=>{ran++;throw new Error('absent')},list:lst})).size,0,'commande arp absente : table vide, pas d\'erreur')}
  console.log('OK réseau : table ARP lue (Windows, Linux), balayage du réseau du PC seulement');

  /* 3. branchement réel : caméra jamais vue, sans ONVIF, retrouvée par sa MAC puis confirmée par une vraie connexion TCP */
  {const d=fs.mkdtempSync(path.join(os.tmpdir(),'ca-'));
    const srv=net.createServer(s=>s.destroy());await new Promise(r=>srv.listen(0,'127.0.0.2',r));const port=srv.address().port;
    fs.writeFileSync(path.join(d,'cameras.json'),JSON.stringify([{id:'cam1',name:'Dôme',host:'127.0.0.1',port,user:'',pass:'',mac:M1,rtsp:'rtsp://127.0.0.1:'+port+'/s1'}]));
    const routes={},app={use(){},get(p,...h){routes['GET '+p]=h},post(p,...h){routes['POST '+p]=h},put(){},delete(){}},logs=[];
    const fakeIf=()=>({Ethernet:[{address:'192.168.1.10',netmask:'255.255.255.0',family:'IPv4',internal:false,mac:'11:22:33:44:55:66'}],'vEthernet (WSL)':[{address:'172.20.0.1',netmask:'255.255.240.0',family:'IPv4',internal:false,mac:'00:15:5d:00:00:01'}],lo:[{address:'127.0.0.1',netmask:'255.0.0.0',family:'IPv4',internal:true,mac:'00:00:00:00:00:00'}]});
    let sweeps=0;const sweep=async()=>{sweeps++;return new Map([[M1,['127.0.0.1','127.0.0.9','127.0.0.2']]])};   /* .9 ne répond pas : écartée ; .1 est l'ancienne adresse */
    const cams=require('../camera').mount(app,{json:()=>(q,r,n)=>n&&n()},{dataDir:d,watchMs:40,calm:0,findAfter:150,findEvery:200,absentEvery:200,log:(k,o)=>logs.push([k,o]),wsd:async()=>[],sweep,interfaces:fakeIf});
    const get=p=>new Promise(res=>routes['GET '+p][routes['GET '+p].length-1]({},{json:res}));
    assert(await waitFor(async()=>(await get('/api/cameras/status'))[0].addr),'adresse retrouvée toute seule');
    const x=(await get('/api/cameras/status'))[0];assert.strictEqual(x.addr.from,'127.0.0.1');assert.strictEqual(x.addr.to,'127.0.0.2','la seule adresse qui répond vraiment');assert(sweeps>=1);
    const db=JSON.parse(fs.readFileSync(path.join(d,'cameras.json'),'utf8'));assert.strictEqual(db[0].host,'127.0.0.2','adresse enregistrée');assert(/127\.0\.0\.2/.test(db[0].rtsp),'adresse vidéo mise à jour aussi');
    assert(await waitFor(async()=>(await get('/api/cameras/status'))[0].state==='up'),'connectée à sa nouvelle adresse');
    assert(logs.some(l=>l[0]==='cam-adresse'&&l[1].vers==='127.0.0.2'),'journal : cam-adresse');assert(!logs.some(l=>l[0]==='cam-down'),'jamais comptée comme coupure');
    /* 4. Adresses fixes : tableau à recopier dans la box, réservé au PC */
    {const h=routes['GET /api/cameras/adresses'];assert(h&&h.length>=2,'route présente et protégée');
      const call=(remote)=>new Promise(res=>{const q={socket:{remoteAddress:remote},headers:{host:'localhost:3000'}},r={status(c){r.c=c;return r},json(o){res({c:r.c||200,o})}};h[0](q,r,()=>h[h.length-1](q,r))});
      const bad=await call('192.168.1.50');assert.strictEqual(bad.c,403,'une machine du réseau ne peut pas la lire');
      const g=await call('127.0.0.1');assert.strictEqual(g.c,200);const o=g.o;
      assert.deepStrictEqual(o.pc.nets.map(n=>[n.ip,n.mac]),[['192.168.1.10','11:22:33:44:55:66']],'cartes réseau réelles seulement (ni boucle locale, ni carte virtuelle)');
      assert.strictEqual(o.cameras[0].host,'127.0.0.2');assert.strictEqual(o.cameras[0].mac,M1);assert.strictEqual(o.cameras[0].moved,true);
      assert(/192\.168\.1\.10\s+—\s+MAC 11:22:33:44:55:66/.test(o.text)&&/Dôme : 127\.0\.0\.2\s+—\s+MAC aa:bb:cc:dd:ee:01/.test(o.text),'tableau : '+o.text);
      assert(!/WSL|172\.20/.test(o.text));assert(!/mot de passe|pass/i.test(o.text),'aucun mot de passe dans le tableau')}
    cams.close();srv.close()}
  console.log('OK branchement : caméra sans ONVIF jamais vue retrouvée par sa MAC, seule une adresse qui répond est reprise');
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
