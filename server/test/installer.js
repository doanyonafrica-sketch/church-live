/* Nouveau téléphone : QR code du PC → page /app → téléchargement de l'APK. Le vrai serveur et le vrai script de la page tournent ici. */
const assert=require('assert'),fs=require('fs'),os=require('os'),vm=require('vm'),path=require('path');
const pub=f=>fs.readFileSync(path.join(__dirname,'../public',f),'utf8');
const {createServer}=require('../server');
const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert(i>=0&&j>i,'repère introuvable : '+a);return s.slice(i,j)};
const GH='https://github.com/doanyonafrica-sketch/church-live/releases/latest/download/church-live.apk';
async function page(ua,apk,mem={},touch=0){
  const els={},loc={href:''},timers=[];const $=id=>els[id]||(els[id]={textContent:'',hidden:false,href:id==='get'?GH:'',addEventListener(){}});
  vm.runInNewContext(/<script>([\s\S]*)<\/script>/.exec(pub('app.html'))[1],{document:{getElementById:$},navigator:{userAgent:ua,maxTouchPoints:touch},location:loc,sessionStorage:mem,setTimeout:f=>timers.push(f),
    fetch:async()=>({ok:!!apk,json:async()=>({version:apk})})});
  await new Promise(r=>setTimeout(r,10));timers.forEach(f=>f());return{$,loc}}
(async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tpr-app-'));
  const srv=createServer({pin:'654321',dataDir:dir,cameras:false,upnp:false,tunnel:false});await new Promise(r=>srv.listen(0,'127.0.0.1',r));
  const r=await fetch('http://127.0.0.1:'+srv.address().port+'/app'),t=await r.text();
  assert(r.status===200&&/text\/html/.test(r.headers.get('content-type'))&&t.includes('id="get"'),'/app sert la page');assert(!t.includes('654321'),'jamais le code d\'appairage');
  assert(t.includes('href="'+GH+'"'),'lien de secours vers GitHub');

  const A='Mozilla/5.0 (Linux; Android 14; SM-A145F) Chrome/130 Mobile',mem={};
  let p=await page(A,'1.2.3',mem);assert(p.loc.href==='/church-live.apk'&&/1\.2\.3/.test(p.$('ver').textContent),'Android : téléchargement automatique depuis le PC');
  p=await page(A,'1.2.3',mem);assert.strictEqual(p.loc.href,'','retour sur la page : pas de second téléchargement');
  p=await page(A,'');assert.strictEqual(p.loc.href,GH,'le PC n\'a pas le fichier : GitHub');
  p=await page('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)','1.2.3');assert(!p.loc.href&&p.$('get').hidden&&/Android/.test(p.$('st').textContent),'iPhone : expliqué');
  p=await page('Mozilla/5.0 (Windows NT 10.0)','1.2.3');assert(!p.loc.href&&!p.$('get').hidden,'ordinateur : rien ne part tout seul');

  const c=pub('control.html');assert(/<dialog[^>]*id="appdlg"/.test(c)&&!/<dialog[^>]*id="appdlg"[^>]* open/.test(c),'QR code d\'installation caché par défaut');
  const appUrl=vm.runInNewContext(cut(c,'const okQrAddr=','function qrPayload')+cut(c,'const APKGH=','let APPLAST')+';appUrl');
  assert.strictEqual(appUrl('192.168.1.10:3000'),'http://192.168.1.10:3000/app');assert.strictEqual(appUrl('internet'),GH);assert.strictEqual(appUrl('evil/x'),'');assert.strictEqual(appUrl(''),'');
  const sb=vm.createContext({});for(const f of['qrcode.js','jsQR.js'])vm.runInContext(pub('vendor/'+f),sb);
  for(const u of[appUrl('192.168.1.10:3000'),GH]){const q=sb.qrcode(0,'M');q.addData(u);q.make();const n=q.getModuleCount(),S=6,W=(n+8)*S,px=new Uint8ClampedArray(W*W*4).fill(255);
    for(let y=0;y<W;y++)for(let x=0;x<W;x++){const R=Math.floor(y/S)-4,C=Math.floor(x/S)-4;if(R>=0&&C>=0&&R<n&&C<n&&q.isDark(R,C)){const i=(y*W+x)*4;px[i]=px[i+1]=px[i+2]=0}}
    assert.strictEqual(sb.jsQR(px,W,W).data,u,'QR code relu')}

  /* application déjà installée : message clair ; le QR code de connexion marche toujours */
  const m={};const got=vm.runInNewContext('let qrPending=null;'+cut(pub('phone.html'),'function qrGot(txt){',"$('qrscan').onclick")+';qrGot',{parseQR:()=>null,$:id=>m[id]||(m[id]={style:{}}),navigator:{},qrStop(){}});
  got('http://192.168.1.10:3000/app');assert(/déjà installée/.test(m.qrmsg.textContent));got(GH);assert(/déjà installée/.test(m.qrmsg.textContent));got('https://exemple.org');assert(/pas celui de TPR Live/.test(m.qrmsg.textContent));
  console.log('OK installation par QR code (page du PC, téléchargement, iPhone, QR codes relus)');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
