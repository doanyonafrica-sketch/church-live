# Analyse du journal du vendredi 27/11 (17:07 → 19:19) et décisions

Journal lu : 1 374 événements, 2 h 11 min, deux téléphones. Les chiffres viennent du rapport automatique de l'application (aucune estimation).

## 1. Ce que dit le journal

| | Caméra 1 « motorola one zoom » | Caméra 2 « i14ProMax » (téléphone jugé non apte) |
|---|---|---|
| Mémoire / cœurs | 4 Go / 8 | **4 Go / 10** |
| Wi-Fi (même box CANALBOX-A38C) | **5 GHz** | **2,4 GHz** (vitesse ≤ 72 Mb/s) |
| Images par seconde | 29,2 en moyenne | 22,8 en moyenne, **4 au minimum** |
| Latence | 9 ms (max 51) | **414 ms en moyenne, max 2 738 ms** |
| Paquets perdus | 0 % | 6,3 % en moyenne, **max 94,5 %** |
| Coupures | 0 en 2 h 04 | 5 coupures brutales (1 006), 9 connexions, 12 renégociations demandées par OBS |
| Côté OBS | 5 images perdues | 29 gels d'image, 103 images perdues, gigue jusqu'à 625 ms |

**Le téléphone « non apte » a autant de mémoire que celui qui a tenu 2 heures, et plus de cœurs.** Ce n'est donc pas la mémoire. Sur la même box, le 5 GHz était parfait et le 2,4 GHz catastrophique.

## 2. Les vraies causes

1. **L'application imposait un débit trop fort à un lien faible.** Elle exigeait un plancher de débit élevé et démarrait à 80 % du maximum : sur un 2,4 GHz fragile, cela remplit les files d'attente (latence de plusieurs secondes), puis les paquets se perdent. Et en priorité « netteté » (le réglage par défaut), elle gardait la définition en sacrifiant les images : on obtenait un diaporama (4 à 8 images/s) au lieu d'une image un peu moins nette mais fluide.
2. **Chaque coupure du Wi-Fi déclenchait une cascade.** Une micro-coupure (jusqu'à 14 s) faisait que OBS redemandait une liaison (12 fois), le téléphone la reconstruisait, repartait **à plein débit** et saturait de nouveau le lien (27 passages « image figée » côté OBS).
3. **La caméra elle-même était lente par moments.** Pendant environ 5 minutes (18:50–18:55), la caméra du téléphone ne fournissait que **7 à 10 images/s** (mesure « cfps ») : l'image était lente avant même l'envoi, ce qui arrive typiquement en faible lumière.
4. **Batterie.** La caméra 1 a perdu **48 % par heure** sans chargeur (95 % → 8 %, branchée seulement 10 min sur 2 h). À 19:13 elle s'est arrêtée, batterie à 8 %.
5. **Le verdict « non apte » dépendait en partie de règles fixes** (Android ancien, peu de mémoire), pas seulement de la mesure réelle.

## 3. Ce qui a été changé

- **Départ doux et qualité automatique** : le débit de départ est prudent, le plancher bas ; 5 paliers (définition, débit, images/s) descendus vite quand le réseau souffre (perte, latence, processeur) et remontés lentement quand c'est calme. Priorité « Automatique » par défaut.
- **Plus de cascade de reconnexions** : OBS et le téléphone gardent la liaison vidéo quand seul le canal de commande coupe ; reprises espacées (1 s à 8 s).
- **Faible lumière** : si la caméra tombe sous 20 images/s pendant 8 s, l'application passe seule en « image fluide de nuit » (sauf choix contraire).
- **Mode économique** (automatique sur téléphone faible ou surchargé) : pas de flou ni d'animation, aperçu en pause quand l'écran est masqué, vidéo d'attente déchargée, écran assombri après 30 s de direct (téléphone qui n'est pas en charge ou mode éco).
- **OBS** : tampon d'images adaptatif (il s'élargit seul quand l'image gèle, puis revient).
- **Verdict d'aptitude** : peu de mémoire ou Android ancien deviennent de simples **réserves** ; seule la mesure réelle (images/s, latence, pertes) peut dire « non apte ».
- **Journal enrichi** (palier de qualité, mode économique, réseau et route de la vidéo, encodeur, gels d'image) pour juger objectivement le prochain culte.
- **Mode Internet (relais)**, optionnel : voir `relay/GUIDE-INTERNET.md`.

## 4. L'idée « passer par Internet » : verdict honnête

- **WhatsApp** n'a pas deux modes « Wi-Fi » et « Internet » : tout passe par Internet, mais il essaie d'abord le chemin **direct** et ne passe par ses serveurs que si c'est impossible. TPR Live fait pareil : Wi-Fi local par défaut, ou Internet avec chemin direct puis relais TURN.
- **« Dream »** : je n'ai pas pu identifier ce service. Si c'est un service qui reçoit la vidéo dans le « cloud » puis la redistribue (RTMP/HLS), il ajoute en général **plusieurs secondes** de retard : c'est l'inverse de ce qu'il vous faut pour OBS. Le relais de TPR Live ne garde rien et ne retarde la vidéo que de quelques dizaines de millisecondes.
- **Ce qu'Internet règle** : un Wi-Fi d'église saturé ou faible (exactement le cas de la caméra 2 en 2,4 GHz).
- **Ce qu'il ne règle pas** : la mémoire, la chauffe et la batterie du téléphone (c'est lui qui filme et compresse), et il ajoute un peu de latence, un serveur à payer et des données mobiles.

## 5. Au prochain culte

1. Installer la nouvelle application sur les téléphones.
2. **Mettre la caméra 2 sur le Wi-Fi 5 GHz** de la box : c'est le plus gros gain, gratuit.
3. **Brancher chaque téléphone** au chargeur pendant le direct.
4. Après le culte, envoyer le nouveau journal : les lignes « Qualité automatique », « mode économique » et « réseau » diront exactement ce qui s'est passé.
