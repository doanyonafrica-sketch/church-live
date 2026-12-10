# Analyse du journal du mercredi 09/12 (17:49 → 20:19) et décisions

Journal lu : 968 événements, 2 h 30 min, **une seule caméra** (« motorola one zoom », application 1.0.35, Wi-Fi 5 GHz, H.264, priorité « Automatique »). Les heures sont celles du journal (PC). Les chiffres viennent du journal ; ce qui est une déduction est marqué « à confirmer ».

## 1. En un coup d'œil

| | |
|---|---|
| Direct réel (téléphone + OBS reliés) | 2 h 05 min, 756 mesures de 10 s |
| À l'antenne | 115 mesures, environ **19 min** (en plusieurs passages) |
| Images/s | moyenne 29,4 ; coupures de liaison du téléphone : 4 brèves (1 à 17 s) entre 18:51 et 19:01, aucune ensuite |
| Latence | médiane 17 ms ; **3 pics de 7 à 14 s** entre 18:59 et 19:00 |
| Pertes | 0 % pendant tout le direct |
| Batterie | **100 % (18:12) → 6 % (20:18)**, branché 20 s sur 2 h 05 : **45 % par heure** |
| Wi-Fi | signal médian **−75 dBm** (le plus faible −83), 5 GHz canal 5560 MHz, 98 % du temps |
| Alerte rouge « Problème » sur le téléphone | **38 % du direct (285 mesures)** et **77 % des 19 min à l'antenne** |
| Encodeur | puce vidéo 92 %, **logiciel (OpenH264) 6 % = 48 mesures, toutes entre 18:59 et 19:10** |
| Définition à l'antenne | **540p** pendant 81 des 115 mesures (70 %), 720p seulement 26 |

Aucun gel d'image n'a touché la caméra pendant qu'elle était à l'antenne (la panne de 18:58-19:10 est tombée entre deux passages à l'antenne ; voir §3). C'est de la chance, pas de la robustesse : voir §2.

## 2. Les vraies causes

### 2.1 Les paliers de qualité faisaient passer le téléphone à l'encodeur logiciel (cause principale de 19:00-19:10)

Le téléphone encode normalement avec sa puce vidéo (`NdkVideoEncodeAccelerator`). Entre 18:59:23 et 19:10:24 il a encodé avec le processeur (`OpenH264`). Relevé sur les 756 mesures :

- définition **paire** (1280×720, 960×540, 722×406, 640×360, 320×180) : puce vidéo **708 fois sur 708** ;
- définition **impaire** (853×480, 962×541, 427×240) : encodeur logiciel **48 fois sur 48**.

Les paliers 1, 2 et 3 de l'application réduisent l'image de ×1,33 et ×1,5 : sur 1280×720 cela donne 962×541 et 853×480, donc de l'impair. Seuls le palier 0 (pleine qualité) et le palier 4 (×2 → 640×360) étaient en puce vidéo. La cause exacte côté Android (les puces refusent les dimensions impaires) est l'explication la plus plausible mais **à confirmer** ; la corrélation, elle, est parfaite.

Conséquence observée : dès qu'une liaison difficile faisait descendre l'application aux paliers 1 à 3, le téléphone passait au processeur (temps d'encodage jusqu'à 31 ms, drapeau « processeur » levé par moments), ce qui faisait **redescendre** encore, puis remonter dès que le palier 4 (puce vidéo) allait mieux. Résultat : **8 changements de palier en 9 minutes** (19:01:35 → 19:10:24) alors que le réseau était sain (latence 4 à 25 ms, aucune perte) depuis 19:01.

### 2.2 L'« image fluide de nuit » automatique s'est déclenchée à tort et a fait chuter la caméra à 14 images/s

À 19:08:14 : `fluid-auto` avec `cfps: 19`. La caméra n'était pas lente : au palier 4 l'application se limite elle-même à **20 images/s**, et la mesure de la caméra suit ce plafond (palier 3 : 24, palier 4 : 19-20). Le seuil « moins de 20 images/s » est donc franchi par construction. Même erreur pour l'alerte « lumière insuffisante » (seuil 24) : rouge en continu aux paliers 3 et 4.

Pire, le réglage a **empiré** les choses : au palier 4, en puce vidéo (temps d'encodage 13 ms, donc pas un problème de processeur), la caméra est passée de 19 à **15 puis 14 images/s** dans les 10 s qui ont suivi (19:08:24 → 19:10:24) et n'est plus remontée. Le réglage ajoutait « luminosité maximale » (compensation d'exposition), qui allonge le temps de pose et baisse les images/s, le contraire de « fluide ». Preuve par le redémarrage : à 19:10:36 le direct a été arrêté puis relancé (fermeture code 1005 = bouton, rejoint 3 s plus tard), l'image de nuit est revenue à « off », et la caméra a donné **30 images/s dès la première mesure** (19:10:44), sans autre changement.

### 2.3 Les fausses alertes rouges : 38 % du direct

Au palier 0, les mesures sont bonnes (30 images/s, 14 ms, 0 % de perte, OBS à 30) et pourtant l'état affichait « Problème / Le réseau est instable ». Cause : le diagnostic déclarait « réseau instable » dès que le navigateur indiquait `qualityLimitationReason = bandwidth`, **sans vérifier la latence ni les pertes** (la baisse de palier, elle, exigeait déjà l'un des deux : les deux règles se contredisaient). Sur 756 mesures : 235 sont « rouges » avec ≥ 27 images/s, < 100 ms et 0 perte (**83 des 115 mesures à l'antenne**). L'écran sombre se rallumait à chaque alerte (38 allers-retours dans le journal). À force de voir du rouge pour rien, la vraie panne de 18:58-19:01 était noyée dans le reste.

Le navigateur baisse seul la définition à 540p quand son encodeur de puce vidéo n'arrive pas à tenir 720p au débit demandé (« bandwidth » n'est pas toujours le réseau). Vu à l'antenne : **540p pendant 70 % du temps**, avec un débit pourtant de 2,5 à 4,5 Mb/s et un réseau sain. Qu'est-ce qui le déclenche exactement (estimation du débit disponible, ou QP trop haut de l'encodeur) : **à confirmer**, le journal actuel ne le dit pas ; les nouvelles mesures `avail`, `tgt` et `qp` (§4) répondront la prochaine fois.

### 2.4 La vraie panne réseau (18:51 → 19:01), mal expliquée

Entre 18:51:47 et 19:00:45, la liaison du téléphone est tombée **4 fois** (1 à 17 s : 18:51:47, 18:58:28, 18:59:27, 19:00:45), avec des latences de 7 348, 8 264 et 14 394 ms et des images figées côté OBS (8 « écran figé » au total). Cela ressemble à des **blocages du Wi-Fi** (file d'attente pleine puis perte de contact), pas à une saturation du débit : aucune perte de paquets, 5 GHz, liaison à 108 Mb/s. Le signal est faible : **−75 dBm en médiane** (excellent : −50 ou mieux). Avec le même signal (−75 dBm en médiane) et le même téléphone, de 19:20 à 20:12 la latence n'a jamais dépassé 129 ms et la cadence est restée à 25 images/s ou plus : il y a donc eu **autre chose** pendant ces 10 minutes (autres appareils, brouillage…). Cause à confirmer ; pistes à tester : rapprocher le téléphone de la box, essayer un canal 5 GHz hors zone radar (36 à 48 ou 149 à 165 ; le 5560 MHz utilisé est un canal « DFS », sujet à des coupures quand la box détecte un radar).

Cette panne seule aurait justifié une descente de palier ; ce sont les paliers eux-mêmes (§2.1) et l'image de nuit (§2.2) qui l'ont prolongée de 10 minutes inutiles.

### 2.5 Batterie : le téléphone a failli s'éteindre

100 % → 6 % en 2 h 05, sans être branché : 45 % par heure. Le test d'aptitude de 18:13 disait « Apte sous conditions » (alimentation : non branché, 100 %). Sous 20 % dès 20:05, 6 % à 20:18. **H.264 n'a pas amélioré ce téléphone** : 48 %/h le 27/11, 44 %/h en VP8 le 29/11, 45 %/h en H.264 puce vidéo aujourd'hui (le gain de 17 à 21 %/h du 29/11 concernait d'autres téléphones). Ce « motorola one zoom » ne tient environ **2 h 15 sur batterie** quoi qu'on fasse ; **un chargeur est indispensable**. Aucun code ne règle cela ; les alertes PC à 50, 30 et 15 % existent déjà.

### 2.6 Autres constats (sans gravité)

- **« server-stop » écrit 4 fois** à la même milliseconde (17:55:17) : l'application Windows demande l'arrêt à quatre endroits (avant de quitter, fermeture, sortie…) et Node signale « fermé » à chaque appel. Sans effet sur le direct, mais le rapport comptait de faux événements. **Corrigé.**
- **MediaMTX démarré 20 fois** en 2 h 30 : 12 fois entre 17:49 et 17:54 (avant tout téléphone, sans doute pendant des réglages de caméras), 1 au démarrage de 18:09, puis **7 pendant la soirée** (18:31 ×3, 18:45, 19:36, 19:37, 20:11). Un dôme en WebRTC est ouvert dans OBS (page `/dome.html`, passée à l'antenne de 18:59:30 à 18:59:44) : chaque redémarrage de MediaMTX coupe ses flux un instant. Le journal ne dit pas **pourquoi** (aucune sortie anormale, aucune coupure de caméra enregistrée) : on ne pouvait pas le savoir. **Le journal note maintenant la raison de chaque redémarrage** (noms de caméras ajoutées, retirées ou à l'adresse changée, SRT/WebRTC, code ; jamais d'adresse ni de mot de passe). Je n'ai rien changé au comportement : sans la cause, ce serait deviner.
- **Caméras PTZ : le journal ne contient rien à leur sujet, ce qui ne prouve pas qu'il n'y a pas eu de problème.** Aucun `ptz-goto`, `cam-down`, `cam-coupure` ni `cam-blip` : soit aucune coupure ni aucun déplacement vers une position mémorisée n'a eu lieu, soit aucune caméra n'était vue connectée par TPR Live (la surveillance ne concerne que les caméras vues connectées ; les mouvements à la manette ne sont pas notés). Les seuls signes liés au dôme sont les démarrages de MediaMTX ci-dessus et le voyant « à l'antenne » de la page `/dome.html`. Pour trancher il faut la **boîte noire des caméras** (`camera-coupures.jsonl`, dans le dossier de données de TPR Live), qui n'est pas dans ce journal, et savoir ce que l'opérateur a vu.
- **Redémarrages manuels** : le direct a été arrêté puis relancé à 18:10:44 (59 s après le premier départ, sans OBS) et à 19:10:33 (voir §2.2). Le deuxième est un contournement de la panne de 19:00 : l'opérateur a fait ce qu'il fallait.
- OBS : tampon monté jusqu'à 750 ms (15 hausses, 12 baisses) : comportement normal sur liaison perturbée.
- La fin du direct est propre : OBS fermé à 20:18:14, téléphone arrêté à 20:19:47 (code 1001).

## 3. Chance et risque

La panne de 18:58 à 19:10 est tombée **entre deux passages à l'antenne** (dernier passage 18:54:33 → 18:55:13, suivant 19:11:04). La caméra n'a donc pas été vue gelée. Si OBS avait été sur cette caméra, l'image aurait gelé 5 fois, puis serait restée à 14 images/s en 360p pendant 10 minutes.

## 4. Ce qui a été changé

Tout est couvert par des tests (`server/test/phonepage.js`, `journal.js`, `native.js`) ; les nouveaux tests **échouent sur l'ancien code** et passent sur le nouveau.

1. **Définitions paires à tous les paliers** (`phone.html`, `scaleFor`). Le facteur de réduction est calculé d'après la taille réelle de la caméra pour que les deux dimensions soient paires, au plus près du facteur voulu : 1280×720 donne 964×542 (palier 1), 854×480 (paliers 2 et 3) et 640×360 (palier 4). Si la taille de la caméra est inconnue, rien ne change.
2. **Plus de fausse alerte « réseau instable »** : « limite de débit » seule n'est plus une panne ; elle le redevient avec une latence haute (> 150 ms) ou des pertes (> 1 %), la même règle que pour la baisse de palier.
3. **« Lumière insuffisante » et image de nuit automatique jugées par rapport au plafond que l'application s'impose** (palier 4 : 20 images/s). Une caméra réellement lente (10 images/s) déclenche toujours.
4. **Image de nuit automatique sans « luminosité maximale »** (elle baissait les images/s). Le choix explicite « Activé » reste inchangé.
5. **Filet de sécurité** : si le réglage automatique de nuit fait baisser la cadence de la caméra de plus de 3 images/s au contrôle fait 20 s après, il est retiré et la caméra est rouverte sans lui (`fluid-auto-undo` dans le journal).
6. **Journal : trois nouvelles mesures** sur le téléphone : `avail` (débit que le navigateur estime disponible, kb/s), `tgt` (débit visé), `qp` (quantification moyenne de l'encodeur). Elles diront si la limite « bandwidth » vient du réseau ou de l'encodeur.
7. **Journal : raison de chaque redémarrage de MediaMTX** (`native-restart`), et **un seul `server-stop`** par arrêt.
8. **Rapport automatique** : deux nouveaux diagnostics, « Encodeur logiciel … dimension impaire » et « Fausses alertes … » (visibles dès maintenant en relisant ce journal).

## 5. Ce qu'on ne peut pas régler par le code

- **La batterie** de ce téléphone : brancher, avec un chargeur d'au moins 2 A, et vérifier que le pourcentage monte.
- **Le signal Wi-Fi faible (−75 dBm) et la panne de 18:51-19:01** : cause extérieure possible, à tester sur place (voir §2.4).
- **Les 20 redémarrages de MediaMTX** : on saura pourquoi au prochain journal.

## 6. Au prochain culte

1. **Installer la nouvelle version (PC et APK)** : sans elle, les paliers à dimension impaire restent actifs.
2. **Brancher le téléphone** avant le direct et regarder qu'il charge.
3. Rapprocher le téléphone de la box ; si possible, passer la box sur un canal 5 GHz non « DFS » (36 à 48 ou 149 à 165) pour comparer.
4. Après le culte, **renvoyer le journal** : il contiendra `avail`, `tgt`, `qp` et les raisons des redémarrages de MediaMTX. Chercher en priorité : le nombre de mesures en « encodeur logiciel » (doit être 0), les `fluid-auto-undo`, et le temps passé en 540p à l'antenne.
