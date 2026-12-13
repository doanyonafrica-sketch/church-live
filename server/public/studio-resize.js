/* Onglet « Studio » : redimensionnement à la souris (au doigt et au clavier aussi). Les tailles sont gardées sur ce PC.
   Poignées : partage Aperçu / Programme, largeur des commandes, hauteur des écrans, taille des scènes (coin d'une tuile),
   hauteur de la liste des scènes, largeur et hauteur du panneau caméra. Double-clic sur une poignée = taille d'origine. */
(()=>{
const $=id=>document.getElementById(id);
const KEY='tpr-studio-layout';
const studio=$('studio'),main=$('st-main'),mons=main.querySelector('.st-monitors'),tiles=$('st-scenes'),ptz=$('st-ptz'),ptzBody=$('st-ptz-body');
const prev=$('st-prev-box'),prog=$('st-prog-box'),mid=mons.querySelector('.st-mid'),resetBtn=$('st-layout');
const clamp=(v,a,b)=>Math.round(Math.max(a,Math.min(Math.max(a,b),v)));

/* share = part de l'Aperçu (0 à 1) ; le reste en pixels. Une clé absente = taille d'origine (celle de la feuille de style). */
let L={};
try{const s=JSON.parse(localStorage.getItem(KEY)||'{}');for(const k of['camCtl','camSide','share','mid','h','tile','sch','ptzw','ptzh'])if(Number.isFinite(s[k])&&s[k]>0)L[k]=s[k]}catch{}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(L))}catch{}};
function apply(){
  const set=(n,v)=>v==null?studio.style.removeProperty(n):studio.style.setProperty(n,v);
  const share=L.share&&Math.min(.85,Math.max(.15,L.share));
  set('--stL',share?share+'fr':null);set('--stR',share?(1-share)+'fr':null);
  set('--camCtl',L.camCtl?L.camCtl+'px':null);set('--camSide',L.camSide?L.camSide+'px':null);
  set('--stMid',L.mid?L.mid+'px':null);
  L.h?main.style.setProperty('--stH',L.h+'px'):main.style.removeProperty('--stH');
  set('--stTile',L.tile?L.tile+'px':null);set('--stScH',L.sch?L.sch+'px':null);
  set('--stPtzW',L.ptzw?L.ptzw+'px':null);set('--stPtzH',L.ptzh?L.ptzh+'px':null);
  resetBtn.hidden=!Object.keys(L).length;
}
function reset(...keys){for(const k of keys)delete L[k];apply();save()}

/* Mesures prises au début du geste : la poignée suit ensuite la souris à partir de là */
function columns(){
  const p=prev.parentNode.offsetWidth,m=mid.offsetWidth,q=prog.parentNode.offsetWidth;
  return{p,m,q,total:p+m+q};
}
/* les écrans (16/9) remplissent leur colonne : la hauteur suit la plus large */
const fill=(p,q)=>{L.h=clamp(Math.max(p,q)*9/16,150,900)};
const kinds={
  'st-sp-l':{keys:['share','h'],start:columns,move(c,dx){
    const free=c.p+c.q,p=clamp(c.p+dx,200,free-200);L.share=p/free;L.mid=c.m;fill(p,free-p)}},
  'st-sp-r':{keys:['mid','share','h'],start:columns,move(c,dx){
    const m=clamp(c.m+dx,230,Math.min(520,c.total-c.p-200)),q=c.total-c.p-m;L.mid=m;L.share=c.p/(c.p+q);fill(c.p,q)}},
  'st-sp-h':{keys:['h'],start:()=>({h:Math.max(prev.offsetHeight,prog.offsetHeight),max:Math.max(prev.parentNode.offsetWidth,prog.parentNode.offsetWidth)*9/16}),
    move(c,dx,dy){L.h=clamp(c.h+dy,150,c.max)}},
  'st-sp-sc':{keys:['sch'],start:()=>({h:tiles.offsetHeight}),move(c,dx,dy){L.sch=clamp(c.h+dy,90,1200)}},
  'st-sp-pw':{keys:['ptzw'],start:()=>({w:ptz.offsetWidth,max:main.clientWidth}),move(c,dx){L.ptzw=clamp(c.w+dx,420,c.max)}},
  'st-sp-ph':{keys:['ptzh'],start:()=>({h:ptzBody.offsetHeight}),move(c,dx,dy){L.ptzh=clamp(c.h+dy,180,1000)}},
  tile:{keys:['tile'],start:el=>({w:el.closest('.st-tile').offsetWidth,max:tiles.clientWidth}),move(c,dx){L.tile=clamp(c.w+dx,240,Math.min(640,c.max))}},
};

/* en mode caméra, les deux mêmes barres règlent la largeur des commandes et celle de la colonne de droite */
const camKind=(key,sel,min,max)=>({keys:[key],start:()=>({w:main.querySelector(sel).offsetWidth}),move(c,dx){L[key]=clamp(c.w-dx,min,max)}});
const camKinds={'st-sp-l':camKind('camCtl','#cm-ptz',230,420),'st-sp-r':camKind('camSide','.st-mid',240,520)};
const pick=(id,k)=>main.classList.contains('camview')&&camKinds[id]||k;

function drag(e,el,k){
  if(e.button!==0)return;e.preventDefault();
  const x=e.clientX,y=e.clientY,c=k.start(el),cursor=getComputedStyle(el).cursor;let moved=false;
  el.classList.add('drag');document.body.style.cursor=cursor;document.body.style.userSelect='none';
  const move=ev=>{
    const dx=ev.clientX-x,dy=ev.clientY-y;
    if(!moved&&Math.abs(dx)<3&&Math.abs(dy)<3)return;   /* un simple clic ne change rien */
    moved=true;k.move(c,dx,dy);apply();
  };
  const end=()=>{
    removeEventListener('pointermove',move);removeEventListener('pointerup',end);removeEventListener('pointercancel',end);removeEventListener('blur',end);
    el.classList.remove('drag');document.body.style.cursor='';document.body.style.userSelect='';
    if(moved)save();
  };
  addEventListener('pointermove',move);addEventListener('pointerup',end);addEventListener('pointercancel',end);addEventListener('blur',end);
}

for(const[id,k]of Object.entries(kinds)){
  const el=$(id);if(!el)continue;
  el.addEventListener('pointerdown',e=>drag(e,el,pick(id,k)));
  el.addEventListener('dblclick',()=>reset(...pick(id,k).keys));
  el.addEventListener('keydown',e=>{
    const x=el.classList.contains('st-v'),step={[x?'ArrowLeft':'ArrowUp']:-20,[x?'ArrowRight':'ArrowDown']:20}[e.key];
    if(!step)return;
    e.preventDefault();e.stopPropagation();   /* les flèches ne doivent pas aussi bouger la caméra PTZ */
    const a=pick(id,k);a.move(a.start(el),x?step:0,x?0:step);apply();save();
  },true);
}
/* les tuiles sont redessinées à chaque changement de scène : on écoute la liste entière */
tiles.addEventListener('pointerdown',e=>{if(e.target.classList.contains('st-grip'))drag(e,e.target,kinds.tile)});
tiles.addEventListener('dblclick',e=>{if(e.target.classList.contains('st-grip'))reset('tile')});
resetBtn.onclick=()=>reset(...Object.keys(L));
apply();
})();
