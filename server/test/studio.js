/* Outils du Studio (studio-plus.js) : le vrai fichier tourne ici avec une petite page et un faux OBS */
const assert=require('assert'),fs=require('fs'),vm=require('vm'),path=require('path');
const pub=f=>fs.readFileSync(path.join(__dirname,'../public',f),'utf8');
class El{
  constructor(tag){this.tag=tag;this.kids=[];this.attrs={};this.style={};this.className='';this.hidden=false;this.value='';this.on={};this.own='';this.offsetWidth=320;this.offsetHeight=200;this.offsetLeft=this.offsetTop=0;
    const me=this,has=c=>me.className.split(' ').includes(c);
    this.classList={contains:has,add:c=>{if(!has(c))me.className+=' '+c},remove:c=>{me.className=me.className.split(' ').filter(x=>x!==c).join(' ')},toggle(c,v){(v===undefined?!has(c):v)?this.add(c):this.remove(c)}}}
  get textContent(){return this.own+this.kids.map(k=>typeof k==='string'?k:k.textContent).join('')}
  set textContent(t){this.own=String(t);this.kids=[]}
  append(...k){for(const x of k){if(x instanceof El)x.parent=this;this.kids.push(x)}}
  replaceChildren(...k){this.own='';this.kids=[];this.append(...k)}
  remove(){if(this.parent)this.parent.kids=this.parent.kids.filter(x=>x!==this)}
  setAttribute(k,v){this.attrs[k]=v}
  addEventListener(t,f){(this.on[t]=this.on[t]||[]).push(f)}
  closest(sel){for(let e=this;e;e=e.parent)if(sel.split(',').includes(e.tag))return e;return null}
  all(f,out=[]){for(const k of this.kids)if(k instanceof El){if(f(k))out.push(k);k.all(f,out)}return out}
  querySelector(t){return this.all(e=>e.tag===t)[0]||null}
  focus(){this.focused=true}
  click(){this.clicks=(this.clicks||0)+1;if(this.onclick)return this.onclick()}
}
const tick=(ms=5)=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  /* faux OBS */
  const st={on:true,shown:true,program:'Chaire',preview:'Chorale',scenes:['Chaire','Chorale']},log=[],items={Chaire:[],Chorale:[]},inputs={Micro:{db:-12,mute:false}};
  let nid=1,rec=false,disk=500000;const find=(s,n)=>items[s].find(i=>i.n===n);
  const add=(d,n)=>{const i={n,id:nid++,on:d.sceneItemEnabled};items[d.sceneName].push(i);return{sceneItemId:i.id}};
  const H={
    GetInputList:()=>({inputs:Object.keys(inputs).map(n=>({inputName:n,inputKind:n==='Micro'?'wasapi_input_capture':'text_gdiplus_v3'}))}),
    GetInputVolume:d=>{if(inputs[d.inputName].db==null)throw Error('sans son');return{inputVolumeDb:inputs[d.inputName].db}},GetInputMute:d=>({inputMuted:inputs[d.inputName].mute}),
    SetInputMute:d=>{inputs[d.inputName].mute=d.inputMuted},SetInputVolume:d=>{inputs[d.inputName].db=d.inputVolumeDb},
    GetInputKindList:()=>({inputKinds:['image_source','text_gdiplus_v3']}),GetVideoSettings:()=>({baseWidth:1920,baseHeight:1080}),
    CreateInput:d=>{inputs[d.inputName]={text:d.inputSettings.text};return add(d,d.inputName)},CreateSceneItem:d=>add(d,d.sourceName),
    SetInputSettings:d=>{inputs[d.inputName].text=d.inputSettings.text},
    GetSceneItemId:d=>{const i=find(d.sceneName,d.sourceName);if(!i)throw Error('absent');return{sceneItemId:i.id}},
    SetSceneItemEnabled:d=>{items[d.sceneName].find(i=>i.id===d.sceneItemId).on=d.sceneItemEnabled},
    SetSceneItemTransform:d=>{items[d.sceneName].find(i=>i.id===d.sceneItemId).tr=d.sceneItemTransform},
    GetSceneItemTransform:d=>({sceneItemTransform:{sourceWidth:9,...items[d.sceneName].find(i=>i.id===d.sceneItemId).tr}}),
    GetStreamStatus:()=>({outputActive:false}),GetRecordStatus:()=>({outputActive:rec,outputTimecode:'00:10:00.000',outputDuration:600000,outputBytes:750*1048576}),
    GetStats:()=>({cpuUsage:10,activeFps:30,availableDiskSpace:disk}),GetSourceScreenshot:()=>({imageData:'x'}),GetSceneItemList:()=>({sceneItems:[]})};
  const req=async(t,d={})=>{if(!/^Get/.test(t))log.push([t,d]);await tick(1);return H[t]?H[t](d)||{}:{}};
  /* petite page */
  const win={},trig=new El('button'),body=new El('body'),mem={},timers=[];
  const document={createElement:t=>new El(t),head:new El('head'),body,documentElement:new El('html'),getElementById:id=>id==='st-trig'?trig:null};
  const setPreview=n=>log.push(['preview',n]);
  const icons=new Set(),label=(e,icon,text)=>{icons.add(icon);e.replaceChildren(text)};
  const ctx=vm.createContext({window:{tprObs:{req,setPreview,label,state:()=>({...st})}},document,innerWidth:1440,innerHeight:900,console,Promise,performance,setTimeout,clearTimeout,setInterval:(f,ms)=>timers.push([f,ms]),
    localStorage:{getItem:k=>mem[k]??null,setItem:(k,v)=>{mem[k]=v},removeItem:k=>{delete mem[k]}},addEventListener:(t,f)=>{(win[t]=win[t]||[]).push(f)},fetch:async()=>({ok:true,json:async()=>JSON.parse(pub('vendor/lsg.json'))})});
  vm.runInContext(pub('studio-plus.js'),ctx);
  const fire=(t,e)=>{for(const f of win[t]||[])f(e)},every=async ms=>{for(const[f,m]of timers)if(m===ms)f();await tick(60)};
  const obs=(eventType,eventData)=>fire('obs',{detail:{eventType,eventData}});
  const key=(k,code,target=body,o={})=>{const e={key:k,code:code||'',target,preventDefault(){e.defaultPrevented=true},...o};fire('keydown',e);return e};
  const button=(t,root=body)=>root.all(e=>e.tag==='button'&&e.textContent===t)[0];
  const card=t=>body.all(e=>e.attrs.role==='region'&&e.attrs['aria-label'].includes(t))[0];
  await every(500);

  /* clavier */
  key('Enter');assert.strictEqual(trig.clicks,1,'Entrée = le gros bouton (effet choisi, double appui protégé)');
  const other=new El('button');key('Tab','Tab');let e=key(' ','Space',other);
  assert(trig.clicks===1&&!e.defaultPrevented,'au clavier, Espace appuie sur le bouton sélectionné et ne lance pas la transition');
  fire('pointerdown',{});key(' ','Space',other);assert.strictEqual(trig.clicks,2,'après un clic à la souris, Espace passe en direct');
  key('2','Digit2');assert.deepStrictEqual(log.pop(),['preview','Chorale']);
  key('2','Digit2',body,{defaultPrevented:true});assert(!log.some(x=>x[0]==='preview'),'touche déjà prise par la caméra PTZ : la scène ne change pas');
  const pz=pub('ptz.js');assert(/\^\[1-9\]\$\/\.test\(e\.key\)\)\{e\.preventDefault\(\)/.test(pz)&&pz.includes("document.addEventListener('keydown'"),'ptz.js prend la touche avant (document, puis window)');
  console.log('OK Studio : raccourcis clavier');

  /* titres et versets */
  key('t','KeyT');await tick(20);const T=card('Titres'),inp=()=>T.querySelector('input');assert(!T.hidden&&inp().focused,'T ouvre la carte, prête à écrire');
  const type=async t=>{const i=inp();i.value=t;i.oninput();await tick(250);i.onkeydown({key:'Enter'});await tick(80)},text=()=>inputs['TPR Titre'].text;
  await type('1 co 13 4-7');assert(text().endsWith('— 1 Corinthiens 13:4')&&T.textContent.includes('(1 sur 4)'));
  let it=find('Chaire','TPR Titre');assert(it.on&&it.tr.positionX===960&&it.tr.boundsWidth===1728&&it.tr.boundsType==='OBS_BOUNDS_MAX_ONLY','créé en bas au centre, rétréci si besoin');
  button('Suivant',T).click();button('Suivant',T).click();await tick(100);assert(text().endsWith('13:6'),'deux appuis rapides avancent de deux versets');
  await type('Jean 3 verset 36');button('Suivant',T).click();await tick(60);assert(text().endsWith('Jean 4:1'),'fin de chapitre : chapitre suivant');
  button('Précédent',T).click();await tick(60);assert(text().endsWith('Jean 3:36'),'et retour');
  await type('Jude 3');assert(text().endsWith('Jude 1:3'));await type('Bienvenue 2027');assert.strictEqual(text(),'Bienvenue 2027');
  await type('Cantique 5');button('Texte tel quel',T).click();await tick(60);assert.strictEqual(text(),'Cantique 5','un cantique n\'est pas forcément un verset');
  it.tr.positionX=500;st.program='Chorale';obs('CurrentProgramSceneChanged',{sceneName:'Chorale'});await tick(1400);
  assert(!it.on&&T.textContent.includes('Rien à l\'écran'),'scène changée : le titre est retiré de l\'ancienne');
  await type('Orateur');assert(find('Chorale','TPR Titre').tr.positionX===500,'même place que dans l\'autre scène');
  mem['sx-title-follow']='true';st.program='Chaire';obs('CurrentProgramSceneChanged',{sceneName:'Chaire'});await tick(1400);
  assert(it.on&&!find('Chorale','TPR Titre').on,'case cochée : le titre suit la scène');
  button('Masquer',T).click();await tick(60);assert(!it.on,'masqué');
  console.log('OK Studio : titres et versets');

  /* son */
  key('m','KeyM');await tick(40);const A=card('Son'),s=A.querySelector('input');
  obs('InputVolumeChanged',{inputName:'Micro',inputVolumeDb:-3});assert(s.value===-3&&A.textContent.includes('-3,0 dB'),'le curseur suit OBS');
  s.onpointerdown();obs('InputVolumeChanged',{inputName:'Micro',inputVolumeDb:-30});assert.strictEqual(s.value,-3,'sauf pendant qu\'on le tient');s.onpointerup();
  log.length=0;for(const v of[-10,-20,-30,-60]){s.value=v;s.oninput()}await tick(40);
  assert(log.length<=2&&inputs.Micro.db===-100,'le dernier volume gagne ; tout en bas = silence');
  obs('InputMuteStateChanged',{inputName:'Micro',inputMuted:true});assert(A.textContent.includes('Muet')&&A.querySelector('input')===s,'coupé dans OBS : affiché, sans refaire la carte');
  console.log('OK Studio : son');

  /* veille */
  rec=true;disk=900;inputs.Micro.mute=true;await every(2000);await every(3000);
  const W=body.all(x=>x.attrs.role==='status')[0];assert(/Disque presque plein : 900 Mo, environ 12 min/.test(W.textContent)&&/Micro « Micro » coupé/.test(W.textContent),W.textContent);
  const row=W.kids.find(k=>/Micro/.test(k.textContent));await every(3000);assert(W.kids.includes(row),'la ligne reste la même tant que le problème dure');
  button('Ignorer',row).click();await every(3000);assert(!/Micro/.test(W.textContent),'ignorée');
  inputs.Micro.mute=false;await every(3000);inputs.Micro.mute=true;await every(3000);assert(/Micro/.test(W.textContent),'elle revient si le problème revient');
  const again=W.kids.find(k=>/Micro/.test(k.textContent));button('Réactiver',again).click();await tick(20);assert.strictEqual(inputs.Micro.mute,false);
  rec=false;await every(2000);await every(3000);assert.strictEqual(W.textContent,'','ni diffusion ni enregistrement : aucune alerte');
  console.log('OK Studio : alertes');
  /* icônes : plus aucun emoji dans le Studio, et chaque icône demandée existe dans control.html */
  const page=pub('control.html'),js=pub('studio.js')+pub('studio-plus.js'),code=js.replace(/\/\*[\s\S]*?\*\//g,''),studio=page.slice(page.indexOf('<div class="st-bar">'),page.indexOf('<section id="cam"'));
  const EMO=/[\u{1F000}-\u{1FAFF}\u2300-\u23FF\u25A0-\u27BF\u2B00-\u2BFF\u21BA]/u;
  assert(studio.length>1000&&!EMO.test(studio),'emoji dans la page du Studio');assert(!EMO.test(code),'emoji dans les scripts du Studio');
  for(const m of code.matchAll(/[lL]abel\(\w+(?:\.\w+)?,([^,]*),|ibtn\('(\w+)'|card\('\w+','(\w+)'/g))for(const q of m[2]||m[3]?[m[2]||m[3]]:[...m[1].matchAll(/'(\w+)'/g)].map(x=>x[1]))icons.add(q);
  assert(icons.size>=15);for(const i of icons)assert(page.includes('<symbol id="i-'+i+'"'),'icône absente : '+i);
  console.log('OK Studio : icônes');
  /* réouvertures de la caméra : réglages d'OBS reconnus, image gardée quand on quitte l'onglet */
  const sj=pub('studio.js'),re=vm.runInNewContext(/const reopens=(.*);\n/.exec(sj)[1]),b='browser_source',m='ffmpeg_source';
  assert(re({kind:b,st:{shutdown:true}})&&re({kind:b,st:{restart_when_active:true}})&&!re({kind:b,st:{}}),'Source Navigateur');
  assert(re({kind:m,st:{}})&&!re({kind:m,st:{restart_on_activate:false}})&&re({kind:m,st:{restart_on_activate:false,close_when_inactive:true}})&&!re({kind:m,st:{is_local_file:true}}),'Source média : cochée d\'origine dans OBS');
  assert(/if\(directHeld\(\)\)return;/.test(sj),'changer d\'onglet ne recharge pas l\'image directe');
  console.log('OK Studio : la caméra reste ouverte');
  console.log('OUTILS DU STUDIO : TESTS PASSENT');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
