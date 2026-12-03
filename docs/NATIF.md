# Mode natif (essai) : étape 1, côté PC

Second système, **à côté** du WebRTC (qui ne change pas). Idée : l'image de la caméra part du téléphone presque telle quelle (H.264 de la puce vidéo, liaison SRT), sans navigateur ni WebRTC, vers un serveur vidéo (MediaMTX) lancé par TPR Live sur le PC ; OBS la lit avec une « Source média ».

```
téléphone ──SRT (UDP 8890)──► MediaMTX (sur le PC) ──RTSP local──► OBS « Source média »
```

## Ce qui existe (étape 1)
- `server/native.js` : lance et surveille MediaMTX (démarrage, relance après plantage, configuration de secours, erreurs expliquées en français).
- Route `/api/native` (réservée au PC) et carte « Mode natif (essai) » dans l'onglet Connexion de la fenêtre du PC.
- Code d'appairage = mot de passe d'envoi (utilisateur `tpr`). Lecture (OBS) et API : seulement depuis le PC (127.0.0.1).
- Windows : règle de pare-feu `TPRLiveNative` (UDP 8890, une seule demande) ; `mediamtx.exe` inclus dans l'installateur (`desktop/get-mediamtx.sh`).
- Désactivé par défaut. Le choix est gardé dans `native.json` du dossier de données.

## Dômes IP en WebRTC (essai)
```
dôme ──RTSP (flux principal, TCP)──► MediaMTX ──WebRTC local──► page /dome.html dans OBS (Source Navigateur)
```
- Onglet Caméras PTZ → « Pour OBS sans retard (WebRTC) » → « Activer le WebRTC des dômes » ; l'adresse `http://localhost:3000/dome.html?cam=…` se copie dans une Source Navigateur d'OBS (1920×1080).
- Pourquoi : la « Source média » d'OBS met l'image en attente (environ 2 s par défaut d'après le forum d'OBS), alors que le WebRTC est fait pour le direct. Le gain réel n'a pas été mesuré : à mesurer sur place (taper dans les mains devant la caméra).
- Le flux principal du dôme doit être en **H.264** (le WebRTC ne lit pas le H.265). L'image seule est transmise (pas le son du dôme).
- Les dômes (lecture RTSP + WebRTC) et les téléphones (SRT) sont indépendants : dômes seuls = port SRT fermé.
- L'adresse RTSP de la « Source média » reste affichée en secours.
- Le fichier `native/mediamtx.yml` du dossier de données contient l'adresse RTSP du dôme **avec son mot de passe** (comme `cameras.json`, mais non chiffré).

## Ce qui n'existe PAS encore
- L'écran d'envoi dans l'application du téléphone (étape 2) : pour l'instant, seul un outil externe peut envoyer en SRT vers l'adresse « téléphone » affichée dans la carte.
- Appairage simplifié, état à l'antenne en natif (étape 3).

## Ce qui n'a pas pu être vérifié avant livraison
- Le vrai MediaMTX n'a pas été lancé sur le poste de développement (pas de réseau) : le test `server/test/native.js` (partie B) le lance dans la CI GitHub (ffmpeg publie en SRT avec bon code, mauvais code, sans code, puis lit en RTSP). **Le premier vrai résultat est celui de la CI sur la branche `natif`.**
- La somme de contrôle (SHA-256) de la version Windows de MediaMTX n'a pas pu être lue : le script l'affiche et vous pouvez l'enregistrer dans `desktop/mediamtx.sha256`.
- Les réglages exacts de la « Source média » d'OBS sont à ajuster pendant l'essai.
- Le WebRTC des dômes n'a été testé qu'avec un faux serveur vidéo et la page dans Chromium ; la CI vérifie avec le vrai MediaMTX que la configuration est acceptée, que le dôme est lu et que MediaMTX répond à une offre WebRTC H.264. **L'image réelle dans OBS n'a pas été vérifiée.** Si le WebRTC ne marche pas, la Source média (RTSP) reste disponible.

## Mettre en ligne sans risque
Travailler sur une branche `natif` (pas `main`) : `release.yml` ne publie que depuis `main` ou une étiquette `v*`. La branche lance `ci.yml` (tests avec le vrai MediaMTX Linux). Fusionner dans `main` seulement après validation.
