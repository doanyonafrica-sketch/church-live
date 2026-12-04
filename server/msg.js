/* Messages du PC vers les téléphones : texte court, nettoyé. */
const MAX=140;
/* Retire les caractères de contrôle et les espaces en trop ; null si le message est vide. */
function cleanText(t){
  if(typeof t!=='string')return null;
  const s=t.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g,' ').replace(/\s+/g,' ').trim().slice(0,MAX).trim();
  return s||null}
/* Identifiant d'un message (pour l'accusé « Compris ») : 8 signes hexadécimaux. */
const validId=s=>typeof s==='string'&&/^[a-f0-9]{8}$/.test(s);
module.exports={cleanText,validId,MAX};
