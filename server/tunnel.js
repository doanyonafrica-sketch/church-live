/* Tunnel gratuit pour les box sans adresse publique (CGNAT) : le relais intégré du PC est publié sur une adresse https://….lhr.life
   par un tunnel SSH inverse (service gratuit localhost.run), avec le client OpenSSH déjà présent dans Windows 10/11 : rien à télécharger.
   L'adresse change à chaque (re)démarrage du tunnel : « changes » compte les changements pour que la fenêtre prévienne de ressaisir l'adresse.
   Seules les adresses du service attendu sont acceptées. Relancé tout seul (attente croissante) s'il s'arrête. */
'use strict';
const {spawn}=require('child_process');
/* « admin.localhost.run » est dans le message d'accueil du service : ce n'est pas l'adresse du tunnel */
const URL_RE=/https:\/\/(?!(?:admin|www|docs)\.)([a-z0-9][a-z0-9-]*\.(?:lhr\.life|localhost\.run))(?![\w.-])/i;
const cmdFor=port=>({cmd:'ssh',args:['-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=accept-new','-o','ServerAliveInterval=30','-o','ServerAliveCountMax=3','-o','ExitOnForwardFailure=yes','-R','80:127.0.0.1:'+port,'nokey@localhost.run']});
function create(o={}){
  const log=o.log||(()=>{}),retryBase=o.retryMs||15000;
  let st={state:'off',url:'',host:'',error:'',changes:0,port:0},child=null,timer=null,gen=0,prevHost='',tries=0;
  const set=p=>{const was=st.state;st={...st,...p};if(was!==st.state)log('tunnel',{state:st.state})};
  const kill=()=>{const c=child;child=null;if(c)try{c.kill()}catch{}};
  const retry=my=>{if(my!==gen)return;tries++;clearTimeout(timer);timer=setTimeout(()=>run(st.port,my),Math.min(retryBase*tries,300000));if(timer.unref)timer.unref()};
  const run=(port,my)=>{
    if(my!==gen)return;
    set({state:'starting',url:'',host:'',error:''});
    let c,out='';
    try{const x=(o.command||cmdFor)(port);c=spawn(x.cmd,x.args,{windowsHide:true,stdio:['ignore','pipe','pipe']})}catch(e){set({state:'error',error:'Tunnel impossible : '+e.message});return retry(my)}
    child=c;
    const feed=d=>{if(my!==gen)return;out=(out+d).slice(-3000);const m=URL_RE.exec(out);
      if(m&&st.state!=='up'){const h=m[1].toLowerCase();tries=0;set({state:'up',url:'https://'+h,host:h,error:'',changes:st.changes+(prevHost&&prevHost!==h?1:0)});prevHost=h}};
    c.stdout.on('data',feed);c.stderr.on('data',feed);
    c.on('error',e=>{if(my!==gen)return;child=null;
      set({state:'error',url:'',host:'',error:e.code==='ENOENT'?'Le client OpenSSH est introuvable : Windows, Paramètres > Applications > Fonctionnalités facultatives > « Client OpenSSH ».':'Tunnel impossible : '+e.message});retry(my)});
    c.on('close',()=>{if(my!==gen||child!==c)return;child=null;
      const why=out.replace(/\s+/g,' ').replace(/[^\x20-\x7E]/g,'').trim().slice(-120);
      set({state:'error',url:'',host:'',error:'Le tunnel s\'est arrêté'+(why?' : '+why:'')+'. Nouvel essai en cours.'});retry(my)})};
  const start=port=>{if(!Number.isInteger(port)||port<1||port>65535)throw new Error('port invalide');stop();const my=++gen;tries=0;st={...st,port,error:''};run(port,my)};
  const stop=()=>{gen++;clearTimeout(timer);kill();st={...st,state:'off',url:'',host:'',error:''}};
  return{start,stop,status:()=>({...st})};
}
module.exports={create,URL_RE};
