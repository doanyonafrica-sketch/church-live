/* Outils réseau du PC pour la boîte noire des caméras (sans dépendance) : adresse MAC vue pour une adresse IP (table ARP du PC),
   « cette adresse est-elle dans le réseau du PC ? » et empreinte de la carte réseau qui dessert une caméra (change si le câble ou le Wi-Fi du PC saute). */
'use strict';
const os=require('os'),cp=require('child_process');
const ip2n=s=>{const m=/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(s||''));return m?(((+m[1]<<24)>>>0)+(+m[2]<<16)+(+m[3]<<8)+(+m[4])):null};
/* Cartes IPv4 du PC (hors boucle locale) */
function nets(ni=os.networkInterfaces()){const o=[];for(const k of Object.keys(ni))for(const a of ni[k]||[])if((a.family==='IPv4'||a.family===4)&&!a.internal)o.push({name:k,ip:a.address,mask:a.netmask});return o}
/* La carte du PC qui est dans le même réseau que cette adresse (null : autre réseau, ou adresse illisible) */
function sameNet(host,list=nets()){const h=ip2n(host);if(h==null)return null;
  for(const a of list){const i=ip2n(a.ip),m=ip2n(a.mask);if(i!=null&&m!=null&&((h&m)>>>0)===((i&m)>>>0))return a}return null}
/* Empreinte de la carte qui dessert cette adresse : « nom=adresse du PC », ou « - » si aucune carte du PC n'est dans ce réseau */
const linkSig=(host,list=nets())=>{const a=sameNet(host,list);return a?a.name+'='+a.ip:'-'};
const MAC=/\b([0-9a-f]{2}(?:[-:][0-9a-f]{2}){5})\b/ig;
/* Adresse MAC vue pour cette adresse IP dans la table ARP du PC (minuscules, « : »). null si elle n'y est pas, si la commande manque, ou si l'adresse est hors du réseau du PC
   (derrière un routeur, la MAC serait celle du routeur : inutile). À appeler juste après une connexion réussie, qui remplit la table. */
function arpMac(host,{run=cp.execFile,list=nets(),win=process.platform==='win32'}={}){
  return new Promise(res=>{
    if(!/^[\d.]+$/.test(String(host))||!sameNet(host,list))return res(null);
    try{run('arp',win?['-a',host]:['-n',host],{timeout:3000,windowsHide:true},(e,so)=>{
      const out=String(so||'');let m,mac=null;MAC.lastIndex=0;
      while((m=MAC.exec(out))){const x=m[1].toLowerCase().replace(/-/g,':');if(x!=='ff:ff:ff:ff:ff:ff'&&x!=='00:00:00:00:00:00'){mac=x;break}}
      res(mac)})}catch{res(null)}})}
/* Table ARP complète du PC : Map « MAC → [adresses IP] » (minuscules, « : »), limitée aux adresses du réseau du PC.
   Sert à retrouver une caméra par sa MAC quand elle a changé d'adresse, même si elle ne parle pas ONVIF. */
function arpTable({run=cp.execFile,list=nets(),win=process.platform==='win32'}={}){
  return new Promise(res=>{
    try{run('arp',win?['-a']:['-n'],{timeout:4000,windowsHide:true},(e,so)=>{
      const out=new Map(),re=/\b(\d{1,3}(?:\.\d{1,3}){3})\b[^\n]*?\b([0-9a-f]{2}(?:[-:][0-9a-f]{2}){5})\b/ig;let m;
      const text=String(so||'');
      while((m=re.exec(text))){
        const ip=m[1],mac=m[2].toLowerCase().replace(/-/g,':');
        if(mac==='ff:ff:ff:ff:ff:ff'||mac==='00:00:00:00:00:00'||ip2n(ip)==null||!sameNet(ip,list))continue;
        if(/^(22[4-9]|23\d)\./.test(ip)||/\.255$/.test(ip))continue;   /* multicast et diffusion : pas des appareils */
        if(!out.has(mac))out.set(mac,[]);if(!out.get(mac).includes(ip))out.get(mac).push(ip)}
      res(out)})}catch{res(new Map())}})}
/* Fait « parler » tout le réseau du PC (une tentative de connexion vers chaque adresse remplit la table ARP, même si le port est fermé), puis lit la table.
   Seuls les réseaux du PC sont parcourus, au plus 512 adresses par carte. */
async function sweepArp({list=nets(),probe=null,run,win,ms=400,conc=96,cap=512}={}){
  const hosts=[];
  for(const a of list){const i=ip2n(a.ip),m=ip2n(a.mask);if(i==null||m==null)continue;
    const base=(i&m)>>>0;let size=((~m)>>>0)+1;let b=base;if(size-2>cap){b=(i&0xFFFFFF00)>>>0;size=256}
    for(let k=1;k<size-1;k++){const h=b+k;if(h!==i)hosts.push([(h>>>24)&255,(h>>>16)&255,(h>>>8)&255,h&255].join('.'))}}
  const touch=probe||(h=>new Promise(r=>{const s=new (require('net').Socket)();let d=false;const f=()=>{if(!d){d=true;try{s.destroy()}catch{}r()}};
    s.setTimeout(ms);s.once('connect',f);s.once('timeout',f);s.once('error',f);try{s.connect(554,h)}catch{f()}}));
  let k=0;await Promise.all(Array.from({length:Math.min(conc,hosts.length)},async()=>{while(k<hosts.length){const h=hosts[k++];await touch(h)}}));
  return arpTable({run,list,win})}
/* Conflit d'adresse IP vu par Windows : journal Système, événement 4199 (« le système a détecté un conflit pour l'adresse IP … avec l'appareil d'adresse matérielle … »).
   Le texte dépend de la langue de Windows : on n'en lit que l'adresse IPv4 et la MAC. Une ligne par événement : « date ISO|message ». */
function parseConflicts(text){
  const seen=new Map();
  for(const l of String(text||'').split(/\r?\n/)){
    const m=/^(\d{4}-\d\d-\d\dT[^|\s]+)\|(.*)$/.exec(l.trim());if(!m)continue;
    const ip=(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/.exec(m[2])||[])[1],mac=(/\b([0-9A-Fa-f]{2}(?:[-:][0-9A-Fa-f]{2}){5})\b/.exec(m[2])||[])[1],at=Date.parse(m[1]);
    if(!ip||!mac||!at)continue;
    const x={ip,mac:mac.toLowerCase().replace(/-/g,':'),at},k=x.ip+'|'+x.mac,o=seen.get(k);
    if(!o||x.at>o.at)seen.set(k,x)}
  return [...seen.values()].sort((a,b)=>b.at-a.at)}
function addressConflicts({run=cp.execFile,win=process.platform==='win32',days=1}={}){
  if(!win)return Promise.resolve([]);
  const ps="Get-WinEvent -FilterHashtable @{LogName='System';Id=4199;StartTime=(Get-Date).AddDays(-"+(+days||1)+")} -MaxEvents 10 -ErrorAction SilentlyContinue | ForEach-Object { $_.TimeCreated.ToString('o') + '|' + ($_.Message -replace '\\s+',' ') }";
  return new Promise(res=>{try{run('powershell.exe',['-NoProfile','-NonInteractive','-Command',ps],{timeout:8000,windowsHide:true},(e,out)=>res(e?null:parseConflicts(out)))}catch{res(null)}})}
module.exports={nets,sameNet,linkSig,arpMac,arpTable,sweepArp,ip2n,parseConflicts,addressConflicts};
