/* Messages du PC vers les téléphones : nettoyage du texte et identifiants d'accusé. */
const assert=require('assert'),M=require('../msg');
assert.strictEqual(M.cleanText('  Rapprochez-vous  '),'Rapprochez-vous','espaces retirés');
assert.strictEqual(M.cleanText('Ligne 1\n\nLigne\t2'),'Ligne 1 Ligne 2','retours à la ligne et tabulations aplatis');
assert.strictEqual(M.cleanText('a\u0000b\u0007c'),'a b c','caractères de contrôle retirés');
assert.strictEqual(M.cleanText('   '),null,'message vide refusé');
assert.strictEqual(M.cleanText(''),null);
assert.strictEqual(M.cleanText(42),null,'pas du texte');
assert.strictEqual(M.cleanText(null),null);
assert.strictEqual(M.cleanText('x'.repeat(500)).length,M.MAX,'coupé à '+M.MAX+' signes');
assert.strictEqual(M.cleanText('é'.repeat(139)+' zzz'),'é'.repeat(139),'pas d\'espace en fin après la coupe');
assert.strictEqual(M.cleanText('<b>Bonjour</b>'),'<b>Bonjour</b>','le HTML n\'est pas interprété (le téléphone affiche du texte brut)');
assert.ok(M.validId('0a1b2c3d'),'identifiant valide');
for(const bad of['','0a1b2c3','0a1b2c3d4','ZZZZZZZZ',null,12345678,'0A1B2C3D'])assert.ok(!M.validId(bad),'identifiant refusé : '+bad);
console.log('OK messages du PC aux téléphones (nettoyage, longueur, identifiants)');
