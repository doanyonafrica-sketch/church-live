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
module.exports={nets,sameNet,linkSig,arpMac,ip2n};
