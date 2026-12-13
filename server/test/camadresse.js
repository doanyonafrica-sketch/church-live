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

  /* conflit d'adresse IP vu par Windows (événement 4199) : on ne lit que l'adresse et la MAC, quelle que soit la langue */
  {const ev='2026-12-13T10:15:22.1234567+00:00|The system detected an address conflict for IP address 192.168.1.60 with the system having network hardware address AA-BB-CC-DD-EE-02. Network operations on this system may be disrupted as a result.\r\n'
    +'2026-12-13T09:00:00.0000000+00:00|Le système a détecté un conflit d\'adresse pour l\'adresse IP 192.168.1.60 avec le système ayant l\'adresse matérielle réseau AA-BB-CC-DD-EE-02.\r\n'
    +'2026-12-12T20:00:00.0000000+00:00|conflit 192.168.1.7 matériel 11-22-33-44-55-66\r\nligne sans date 192.168.1.9 aa-bb-cc-dd-ee-ff\r\n';
    const c=NI.parseConflicts(ev);
    assert.deepStrictEqual(c.map(x=>[x.ip,x.mac]),[['192.168.1.60','aa:bb:cc:dd:ee:02'],['192.168.1.7','11:22:33:44:55:66']],'dédoublonné, le plus récent d\'abord, MAC en minuscules avec « : » : '+JSON.stringify(c));
    assert.deepStrictEqual(await NI.addressConflicts({win:false}),[],'hors Windows : rien à lire');
    let args=null;const w=await NI.addressConflicts({win:true,run:(f,a,o,cb)=>{args=[f,a];cb(null,ev)}});
    assert.strictEqual(w.length,2);assert(args[0]==='powershell.exe'&&/Id=4199/.test(args[1].join(' ')),'événement 4199 du journal Système');
    assert.strictEqual(await NI.addressConflicts({win:true,run:(f,a,o,cb)=>cb(new Error('absent'))}),null,'PowerShell indisponible : inconnu (null), pas d\'erreur');
    console.log('OK conflit d\'adresse IP vu par Windows : lecture de l\'événement 4199')}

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

  /* 5. tableau des adresses fiable : MAC annoncée par la caméra (pas celle de la table ARP), DHCP ou fixe, conflit quand un autre appareil répond à son adresse */
  {const d=fs.mkdtempSync(path.join(os.tmpdir(),'ca5-'));
    fs.writeFileSync(path.join(d,'cameras.json'),JSON.stringify([
      {id:'c1',name:'Chaire',host:'127.0.0.61',port:80,user:'',pass:'',mac:'aa:bb:cc:dd:ee:09',hw:'aa:bb:cc:dd:ee:02',dhcp:true,rtsp:'rtsp://127.0.0.61/s'},
      {id:'c2',name:'Fond',host:'127.0.0.62',port:80,user:'',pass:'',mac:'aa:bb:cc:dd:ee:03',hw:'aa:bb:cc:dd:ee:03',dhcp:false,rtsp:'rtsp://127.0.0.62/s'},
      {id:'c3',name:'Vieille',host:'127.0.0.63',port:80,user:'',pass:'',rtsp:'rtsp://127.0.0.63/s'}]));
    const routes={},app={use(){},get(p,...h){routes['GET '+p]=h},post(p,...h){routes['POST '+p]=h},put(){},delete(){}},logs=[];
    const arpMac=async h=>({'127.0.0.61':'11:22:33:44:55:99','127.0.0.62':'aa:bb:cc:dd:ee:03'}[h]||'');
    const cams=require('../camera').mount(app,{json:()=>(q,r,n)=>n&&n()},{dataDir:d,watchMs:600000,log:(k,o)=>logs.push([k,o]),wsd:async()=>[],sweep:async()=>new Map(),interfaces:()=>({}),arpMac});
    const get=()=>new Promise(res=>{const h=routes['GET /api/cameras/adresses'],q={socket:{remoteAddress:'127.0.0.1'},headers:{host:'localhost:3000'}},r={status(c){r.c=c;return r},json:res};h[0](q,r,()=>h[h.length-1](q,r))});
    const g=await get(),by=Object.fromEntries(g.cameras.map(c=>[c.id,c]));
    assert.strictEqual(by.c1.mac,'aa:bb:cc:dd:ee:02','MAC annoncée par la caméra, pas celle de la table ARP');assert.strictEqual(by.c1.dhcp,true);assert.strictEqual(by.c1.conflict,true);assert.strictEqual(by.c1.seen,'11:22:33:44:55:99');
    assert.strictEqual(by.c2.conflict,false,'même MAC des deux côtés : pas de conflit');assert.strictEqual(by.c2.dhcp,false);
    assert.strictEqual(by.c3.mac,'');assert.strictEqual(by.c3.dhcp,null);assert.strictEqual(by.c3.conflict,false,'caméra qui ne dit rien d\'elle : pas d\'alarme');
    assert(/Chaire : 127\.0\.0\.61\s+—\s+MAC aa:bb:cc:dd:ee:02\s+—\s+adresse donnée par la box \(DHCP\)[^\n]*ATTENTION : un autre appareil \(MAC 11:22:33:44:55:99\)/.test(g.text),'tableau : '+g.text);
    assert(/Fond : [^\n]*adresse fixe réglée dans la caméra/.test(g.text)&&!/Fond : [^\n]*ATTENTION/.test(g.text));assert(/Vieille : 127\.0\.0\.63\s+—\s+MAC pas encore connue/.test(g.text));
    await get();assert.strictEqual(logs.filter(l=>l[0]==='cam-conflit').length,1,'conflit noté une seule fois au journal');assert.strictEqual(logs.find(l=>l[0]==='cam-conflit')[1].vue,'11:22:33:44:55:99');
    cams.close();
    console.log('OK adresses fixes : MAC annoncée par la caméra, DHCP ou fixe, conflit signalé')}
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
