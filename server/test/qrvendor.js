/* Connexion par QR code : les deux bibliothèques doivent être là, servies, et fonctionner ensemble
   (le PC dessine le QR code avec vendor/qrcode.js, le téléphone le lit avec vendor/jsQR.js).
   Ce test échoue si un des fichiers manque : c'était la cause du « le QR code ne marche pas ». */
const assert=require('assert'),fs=require('fs'),vm=require('vm'),path=require('path');
const dir=path.join(__dirname,'../public/vendor');
for(const f of['qrcode.js','jsQR.js'])assert(fs.existsSync(path.join(dir,f))&&fs.statSync(path.join(dir,f)).size>10000,'fichier manquant ou vide : public/vendor/'+f);

/* les pages les appellent bien aux endroits prévus */
const ctl=fs.readFileSync(path.join(__dirname,'../public/control.html'),'utf8'),ph=fs.readFileSync(path.join(__dirname,'../public/phone.html'),'utf8');
assert(/<script src="\/vendor\/qrcode\.js"><\/script>/.test(ctl),'control.html doit charger /vendor/qrcode.js');
assert(/<script src="vendor\/jsQR\.js" defer><\/script>/.test(ph),'phone.html doit charger vendor/jsQR.js');

/* même chargement que dans un navigateur : qrcode.js crée la variable globale « qrcode », jsQR.js la variable « jsQR » */
const sb=vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(dir,'qrcode.js'),'utf8'),sb);
vm.runInContext(fs.readFileSync(path.join(dir,'jsQR.js'),'utf8'),sb);
assert.strictEqual(typeof sb.qrcode,'function','qrcode.js doit définir « qrcode »');
assert.strictEqual(typeof sb.jsQR,'function','jsQR.js doit définir « jsQR »');

/* aller-retour : un QR code de connexion typique est dessiné puis relu à l'identique */
for(const t of['TPRLIVE1;m=local;a=192.168.1.10%3A3000;c=ABCDEFGHJKLM;n=PC%20EGLISE;k=1','TPRLIVE1;m=internet;a=live-eglise.trycloudflare.com;c=K7M2P9X4QWRT;n=PC;k=4']){
  const q=sb.qrcode(0,'M');q.addData(t);q.make();
  const n=q.getModuleCount(),S=6,Z=4,W=(n+2*Z)*S,px=new Uint8ClampedArray(W*W*4).fill(255);
  for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(q.isDark(r,c))for(let y=0;y<S;y++)for(let x=0;x<S;x++){const i=(((r+Z)*S+y)*W+(c+Z)*S+x)*4;px[i]=px[i+1]=px[i+2]=0}
  const res=sb.jsQR(px,W,W);
  assert(res&&res.data===t,'le QR code relu doit être identique : '+t);
}
console.log('qrvendor : OK (fichiers présents, chargés par les pages, QR code dessiné puis relu)');
