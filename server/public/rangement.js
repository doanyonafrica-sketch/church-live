/* Rangement : rend certaines sections repliables. Rien n'est déplacé ni renommé dans la page :
   on ajoute seulement une classe et le clic sur le titre. L'état ouvert/replié est mémorisé. */
(()=>{
  if(document.documentElement.classList.contains('dock'))return;
  const KEY='tpr.rangement';let mem={};
  try{mem=JSON.parse(localStorage.getItem(KEY))||{}}catch(e){}
  const keep=()=>{try{localStorage.setItem(KEY,JSON.stringify(mem))}catch(e){}};
  const all=s=>[...document.querySelectorAll(s)];
  const show=(box,h,open)=>{box.classList.toggle('rg-closed',!open);h.setAttribute('aria-expanded',String(open))};
  const make=(box,open)=>{
    const h=box.querySelector('h2,h3');if(!h||box.classList.contains('rg'))return;
    const key=box.id||h.textContent.trim();
    if(h.parentElement!==box)h.parentElement.classList.add('rg-hw');
    box.classList.add('rg');h.classList.add('rg-h');h.tabIndex=0;h.setAttribute('role','button');
    show(box,h,key in mem?mem[key]:open);
    const flip=()=>{const o=box.classList.contains('rg-closed');mem[key]=o;show(box,h,o);keep()};
    h.addEventListener('click',flip);
    h.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();flip()}});
  };
  /* Connexion : « Avant le culte » et les QR codes restent ouverts, le reste est replié */
  all('#link>.card').forEach((c,i)=>make(c,i===0||c.id==='qrcard'||c.id==='appcard'));
  /* Aide : tout replié, on ouvre ce dont on a besoin */
  all('#help>.card').forEach(c=>make(c,false));
  /* Direct : le message aux téléphones ne sert qu'au besoin */
  all('#msgsec').forEach(c=>make(c,false));
  /* Caméras PTZ : manette, image et positions restent visibles ; adresses et ronde se replient */
  all('#cm-tour,#cm-quick,#cm-main>.sec').forEach(c=>make(c,false));
})();
