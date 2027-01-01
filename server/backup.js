/* Sauvegarde des réglages : un seul fichier, entièrement chiffré avec le mot de passe choisi par l'opérateur (scrypt + AES-256-GCM).
   Il contient des secrets (mots de passe des caméras et d'OBS, code d'appairage) : il n'existe donc jamais en clair, et un fichier modifié ou un mauvais mot de passe est refusé.
   Le chiffrement de Windows (safeStorage) ne convient pas ici : il est lié à CE PC, alors que la sauvegarde sert surtout à en changer. */
'use strict';
const crypto=require('crypto'),fs=require('fs'),path=require('path'),{promisify}=require('util');
const scrypt=promisify(crypto.scrypt),N=32768,COST={N,r:8,p:1,maxmem:64*1024*1024},MIN=8;
const AAD=Buffer.from('tpr-live-reglages-1');
const passOk=p=>typeof p==='string'&&p.length>=MIN&&p.length<=200;
async function seal(data,pass){
  const salt=crypto.randomBytes(16),iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',await scrypt(pass,salt,32,COST),iv);c.setAAD(AAD);
  const d=Buffer.concat([c.update(JSON.stringify(data),'utf8'),c.final()]);
  return{app:'tpr-live',type:'reglages',v:1,date:new Date().toISOString(),salt:salt.toString('base64'),iv:iv.toString('base64'),tag:c.getAuthTag().toString('base64'),data:d.toString('base64')}}
async function unseal(f,pass){
  if(!f||f.app!=='tpr-live'||f.type!=='reglages')throw new Error('Ce fichier n\'est pas une sauvegarde de TPR Live.');
  if(f.v!==1)throw new Error('Cette sauvegarde vient d\'une version plus récente : mettez TPR Live à jour.');
  const b=k=>Buffer.from(String(f[k]||''),'base64'),salt=b('salt'),iv=b('iv'),tag=b('tag');
  if(salt.length!==16||iv.length!==12||tag.length!==16)throw new Error('Fichier de sauvegarde abîmé.');
  const d=crypto.createDecipheriv('aes-256-gcm',await scrypt(pass,salt,32,COST),iv);d.setAAD(AAD);d.setAuthTag(tag);
  try{return JSON.parse(Buffer.concat([d.update(b('data')),d.final()]).toString('utf8'))}
  catch{throw new Error('Mot de passe incorrect, ou fichier abîmé.')}}
/* Contenu relu avant d'être écrit : seulement ce que TPR Live connaît */
function clean(x,{isLan,videoUrl}){
  const o={},s=(v,n)=>String(v==null?'':v).slice(0,n);x=x||{};
  o.cameras=(Array.isArray(x.cameras)?x.cameras:[]).filter(c=>c&&/^[a-f0-9]{1,16}$/.test(c.id)&&isLan(s(c.host,60))).slice(0,16)
    .map(c=>({...c,name:s(c.name,60)||c.host,port:Math.min(65535,Math.max(1,Math.round(+c.port)||80)),user:s(c.user,80),pass:s(c.pass,80),rtsp:c.rtsp?videoUrl(c.rtsp)||'':''}));
  if(/^\d{6}$/.test(x.pin))o.pin=x.pin;
  const h=x.hub;if(h&&typeof h.url==='string'&&/^wss?:\/\//.test(h.url)&&typeof h.secret==='string')o.hub=h;
  if(x.native)o.native={on:x.native.on===true,dome:x.native.dome===true};
  o.obsPass=s(x.obsPass,200);
  o.ui=cleanUi(x.ui);return o}
/* Réglages de la fenêtre (mémoire du navigateur) : textes seulement, taille limitée */
function cleanUi(u){const o={};for(const[k,v]of Object.entries(u&&typeof u==='object'?u:{}).slice(0,200))if(/^[\w.-]{1,60}$/.test(k)&&typeof v==='string'&&v.length<=20000)o[k]=v;return o}
/* Écrit les fichiers ; les anciens sont gardés à côté (« .avant ») */
function write(dir,o,enc){
  fs.mkdirSync(dir,{recursive:true});
  const put=(n,t)=>{const f=path.join(dir,n);if(fs.existsSync(f))fs.copyFileSync(f,f+'.avant');fs.writeFileSync(f+'.tmp',t,{mode:0o600});fs.renameSync(f+'.tmp',f)};
  put('cameras.json',JSON.stringify(o.cameras.map(c=>({...c,pass:c.pass?enc(c.pass):''})),null,1));
  if(o.pin)put('pin.txt',o.pin);if(o.hub)put('hub.json',JSON.stringify(o.hub));if(o.native)put('native.json',JSON.stringify(o.native));
  if(o.obsPass)put('obs.json',JSON.stringify({pass:enc(o.obsPass)}))}
module.exports={seal,unseal,clean,cleanUi,write,passOk,MIN};
