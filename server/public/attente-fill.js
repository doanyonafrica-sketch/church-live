/* Écran d'attente (vidéo de l'aigle) : la vidéo est plus haute que large (504×624). On la dimensionne exactement à la fenêtre et on prolonge ses bords
   sur les côtés (ou en haut et en bas) : plus de bandes noires dans OBS, quelle que soit la forme de la source. */
(()=>{
  const wv=document.getElementById('wv'),wc=document.getElementById('wc');
  if(!wv||!wc||!wc.getContext)return;
  const cx=wc.getContext('2d'),W=192;let H=108;
  function fit(){
    const vw=wv.videoWidth||504,vh=wv.videoHeight||624,iw=innerWidth||1,ih=innerHeight||1,k=Math.min(iw/vw,ih/vh);
    wv.style.width=Math.round(vw*k)+'px';wv.style.height=Math.round(vh*k)+'px';
    H=Math.max(1,Math.round(W*ih/iw));if(wc.width!==W||wc.height!==H){wc.width=W;wc.height=H}}
  function paint(){
    const vw=wv.videoWidth,vh=wv.videoHeight;if(!vw||!vh||wv.paused)return;
    const k=Math.min(W/vw,H/vh),dw=vw*k,dh=vh*k,dx=(W-dw)/2,dy=(H-dh)/2;
    try{
      if(dx>.5){cx.drawImage(wv,0,0,2,vh,0,0,dx+1,H);cx.drawImage(wv,vw-2,0,2,vh,W-dx-1,0,dx+1,H)}
      if(dy>.5){cx.drawImage(wv,0,0,vw,2,0,0,W,dy+1);cx.drawImage(wv,0,vh-2,vw,2,0,H-dy-1,W,dy+1)}
    }catch{}}
  addEventListener('resize',fit);wv.addEventListener('loadedmetadata',fit);fit();
  if(wv.requestVideoFrameCallback){const loop=()=>{paint();wv.requestVideoFrameCallback(loop)};wv.requestVideoFrameCallback(loop);wv.addEventListener('play',()=>wv.requestVideoFrameCallback(()=>{}))}
  else setInterval(paint,80);
})();
