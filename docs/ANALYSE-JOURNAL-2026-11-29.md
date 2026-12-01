# Analyse du journal du dimanche 29/11 (09:27 → 12:18) et décisions

Journal lu : 3 782 événements, 2 h 51 min, trois téléphones. Les heures sont celles du PC. Les chiffres viennent du journal (aucune estimation), sauf mention « à confirmer ».

## 1. Ce que dit le journal

| | Caméra 1 « motorola one zoom » | Caméra 3 « moto g power (2022) » | Caméra 4 « Infinix X6532C » |
|---|---|---|---|
| Mémoire / Android | 4 Go / 10 | 4 Go / 12 | **2 Go** / 14 |
| Wi-Fi (même box CANALBOX-A38C) | 5 GHz | **2,4 GHz** (100 % du temps) | 2,4 GHz puis 5 GHz |
| Temps relié | 2 h 42 (jusqu'à 12:10) | 18 min | 36 connexions, 30 coupures |
| Images par seconde | 30 (0 pendant 17 min) | 27,6 | 17,8 (caméra : 20) |
| Latence | 11 ms (médiane) | **803 ms** (max 3 129) | 28 ms (max 5 601 en 2,4 GHz) |
| Compression | **VP8** (réglage « Automatique ») | H.264 | H.264 |
| Batterie | 100 → 0 % : **44 % par heure** | 21 % par heure | 17 % par heure ; **1 % pendant 28 min branché** |
| À l'antenne | 37 min | 4 min 40 s | 31 min 30 s |
| Priorité | Netteté | Netteté puis Fluidité | Netteté |

## 2. Les vraies causes

1. **Caméra 1 : 17 min d'image noire (11:30:06 → 11:47:28).** L'application est passée en arrière-plan au moment où le chargeur a été branché (le journal passe à « branché » à 11:30). Le téléphone s'est figé : plus aucune mesure. Le PC a recopié 95 fois les mêmes chiffres (niveau « ok »), la liaison réseau restait « vivante » : **aucune alerte**. OBS réclamait une nouvelle liaison chaque minute ; au retour de l'application, 16 erreurs d'un coup.
2. **Batterie.** Le téléphone de la caméra 1 encodait en **VP8** (le réglage « Automatique » ne demande pas H.264, donc le navigateur prend VP8, encodé par le processeur) : 44 % par heure, éteint à 12:10. Les deux téléphones en H.264 perdent 17 à 21 % par heure (téléphones différents : à confirmer sur le même appareil). Le téléphone de la caméra 4 est resté à 1 % pendant 28 min **branché** : le chargeur ou le câble donne moins que ce que le téléphone consomme en direct.
3. **Wi-Fi 2,4 GHz, encore.** La caméra 3 avait un signal excellent (−36 dBm, tout près de la box) et pourtant 803 ms de latence : ce n'est pas la distance, c'est la bande 2,4 GHz de cette box. L'alerte du PC s'est déclenchée 16 fois au total (10 fois pour la caméra 3) ; **personne n'a touché « Prévenir le téléphone »**.
4. **Les trois téléphones étaient en priorité « Netteté »** : dans ce mode il n'y a aucune baisse de qualité automatique. Les corrections du 27/11 (paliers, départ doux) n'agissaient donc pas sur eux. Le journal ne contient pas les champs « encodeur » et « palier » du ZIP actuel et le serveur tournait sous Node 20 : il vient d'une version plus ancienne que ce ZIP.
5. **Caméra 4 à l'antenne alors qu'elle n'était pas apte** : 31 min à l'antenne, dont **11 min où OBS recevait moins de 5 images/s** et 20 min sous 20 images/s (contre 0 min pour la caméra 1 pendant ses 37 min à l'antenne). Causes : batterie à 1 %, caméra à 10-20 images/s, processeur limité 35 % du temps, 2 Go de mémoire.

## 3. Ce qui a été changé

- **Compression « Automatique » = H.264 d'abord** (puce vidéo du téléphone).
- **Réglages hérités migrés une fois** : « Netteté » devient « Automatique », codec « Automatique » devient H.264. Les choix faits ensuite sont respectés.
- **Alerte PC « téléphone muet »** : relié, OBS relié, aucune mesure depuis 20 s → notification critique. C'est le cas de la caméra 1.
- **« Plus aucune image »** sur le téléphone : 0 image/s pendant 6 s → niveau « mauvais » et message (avant : « ok »).
- **Le téléphone demande lui-même le 5 GHz** (message, vibration, journal) ; l'écran sombre se rallume quand une alerte demande une action.
- **Reprise de la caméra** : plus de blocage si `getUserMedia` ne répond jamais (abandon après 10 s, nouvel essai) ; la raison de l'échec est dans le journal.
- **Journal et rapport** : lignes périmées marquées `stale` ; le rapport détecte seul la caméra sans image, le VP8 qui vide la batterie, le chargeur trop faible, la priorité « Netteté » et affiche la version de l'application.

## 4. Ce qu'on ne peut pas régler par le code

- Quand l'application passe en arrière-plan, Android fige la page : la caméra ne peut pas se reprendre seule. On peut seulement **le dire tout de suite** au PC (c'est fait) ; il faut ensuite rouvrir TPR Live sur le téléphone.
- Un chargeur trop faible, un téléphone à 2 Go de mémoire dont la caméra ne fournit que 10-20 images/s : l'application l'annonce, elle ne le répare pas.

## 5. Au prochain culte

1. **Installer la nouvelle version (PC et APK) sur les trois téléphones** : sinon les réglages hérités (Netteté, VP8) restent.
2. **Brancher chaque téléphone avec un chargeur d'au moins 2 A** et vérifier que le pourcentage monte.
3. **Wi-Fi 5 GHz pour tous les téléphones.**
4. Si la notification « ne répond plus » apparaît : aller voir le téléphone et rouvrir TPR Live.
5. Ne pas mettre à l'antenne une caméra marquée « non apte ».
6. Renvoyer le journal : il contiendra l'encodeur, le palier de qualité et la version de chaque téléphone.
