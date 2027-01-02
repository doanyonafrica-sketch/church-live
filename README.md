# TPR Live : téléphone → OBS (sans lag)
- `server/` : serveur Node + pages web (`phone.html`, `obs.html`, `control.html`)
- `mobile/` : enveloppe Capacitor → APK (compilé par GitHub Actions)
- `desktop/` : enveloppe Electron → installeur Windows (compilé par GitHub Actions)
- `mobile/patch/` : code Android ajouté à l'APK : `MainActivity` (Wi-Fi en haute performance, recherche du PC, mise à jour) et `LiveService` (service « Direct en cours »)
- Clé de signature de l'APK : **secret GitHub** `ANDROID_KEYSTORE_B64` (jamais dans le dépôt, voir « Signature de l'APK »)

## Obtenir les applications
Onglet **Actions** du dépôt → dernier « Release » (APK et PC compilés ensemble). « Build Windows » ne se lance plus qu'à la main.

## Utilisation
1. PC : installer et lancer **TPR Live** ; la fenêtre affiche l'adresse OBS et l'adresse à saisir sur le téléphone.
2. OBS : Source Navigateur → adresse affichée (`http://localhost:3000/obs.html`), cocher « Contrôler l'audio via OBS ».
3. Téléphone (APK) : touchez **Rechercher le PC** dans les Réglages (ou laissez l'application le faire seule au premier lancement, et après trois échecs de connexion) → Démarrer le direct. L'adresse peut aussi être saisie à la main.
4. Mode USB : Paramètres du téléphone → Partage de connexion → Partage par USB, puis utiliser l'adresse affichée par le PC.
5. Autoriser TPR Live dans le pare-feu Windows (réseau privé).

## Installer l'application sur un nouveau téléphone
Fenêtre du PC, onglet **Connexion**, carte « Connexion par QR code », bouton **« Installer sur un nouveau téléphone »** : visez le QR code qui s'affiche avec l'appareil photo du téléphone Android. Une page s'ouvre et l'application se télécharge depuis le PC, par le Wi-Fi, sans Internet (ou depuis GitHub si l'on choisit « Internet »). Android demande ensuite une confirmation pour installer : c'est normal et obligatoire. Ouvrez l'application, puis scannez le second QR code, « Connexion ». Pas de version pour iPhone.

## Code d'appairage (nouveau)
La fenêtre du PC affiche un **code à 6 chiffres**. Saisissez-le **une seule fois** dans les Réglages du téléphone (champ « Code d'appairage »). Sans lui, un autre appareil du Wi-Fi ne peut pas se faire passer pour une caméra ou pour OBS. OBS sur le PC lui-même n'en a pas besoin ; pour une source OBS sur un autre ordinateur, ajoutez `?code=123456` à l'adresse. Après dix erreurs, l'appareil est bloqué une minute. Pour désactiver : variable d'environnement `TPR_NO_PIN=1` avant de lancer le serveur. **Les anciens APK ne connaissent pas le code : mettez le téléphone à jour (ou désactivez le code le temps de la mise à jour).**

## Une place = un appareil (nouveau)
Une caméra (et une Source OBS) ne peut être tenue que par un appareil à la fois. Si un second téléphone choisit le même numéro, **c'est lui qui est refusé** : le direct en cours n'est jamais coupé. Une seconde page OBS sur la même caméra affiche un message rouge et attend. Un appareil qui revient après une coupure Wi-Fi reprend sa place seul.

## Plusieurs téléphones
Chaque téléphone choisit un **numéro de caméra** (Réglages). Dans OBS, ajoutez une Source Navigateur par caméra : la caméra 1 utilise `obs.html`, les autres `obs.html?room=cam2`, `?room=cam3`, `?room=cam4` (adresses à copier dans la fenêtre du PC). Deux téléphones ne peuvent pas partager le même numéro. Chaque caméra consomme du réseau (≈ 3 Mb/s) et du processeur sur le PC.

## Fenêtre du PC : vue simple et réglages des téléphones
Pour chaque caméra, la fenêtre affiche d'abord **un état et une phrase** : « Tout va bien », « À surveiller » ou « Problème », avec le conseil à suivre (rapprocher le téléphone du routeur, brancher la batterie…), puis quatre repères : connexion (Excellente → Mauvaise), batterie, image et durée du direct. Le bouton **Détails techniques** (réglage mémorisé sur le PC) affiche en plus toutes les mesures décrites plus bas.

Sous chaque caméra, **« Régler ce téléphone depuis le PC »** permet de changer sans toucher au téléphone : qualité de l'image, priorité netteté/fluidité, image fluide de nuit, compression, volume du micro, couper/réactiver le micro, flash et zoom (si la caméra du téléphone les propose).
- **Le téléphone reste maître et garde tous ses réglages et son bouton Démarrer/Terminer.** Un réglage peut être changé sur le téléphone ou sur le PC : le dernier changement fait foi, et le PC affiche toujours la valeur réelle rapportée par le téléphone (toutes les 3 s et à chaque changement).
- Ces réglages s'appliquent **tout de suite**, y compris ceux de l'écran Réglages du téléphone (avant, certains attendaient le démarrage suivant). Micro, flash, zoom, priorité et image de nuit n'interrompent pas l'image. **Qualité et compression** (et le retour de l'image de nuit à « Normal ») rouvrent la caméra : l'image se fige une ou deux secondes. Si la caméra est **à l'antenne**, le PC demande confirmation avant.
- Le numéro de caméra, l'adresse du PC et le code d'appairage ne se règlent que sur le téléphone.
- Le téléphone n'est joignable qu'**une fois le direct démarré** (c'est là qu'il se connecte au PC) : démarrez-le, puis réglez depuis le PC.
- Seul le PC lui-même peut envoyer ces ordres (même protection que les caméras IP) ; le téléphone revérifie chaque valeur reçue. Il faut **mettre à jour le PC et le téléphone** : un ancien APK continue de fonctionner, mais le PC indique qu'il doit être mis à jour pour être réglé à distance.

## Mesures dans la fenêtre du PC
La fenêtre TPR Live affiche, pour chaque caméra : image et images/s, débit (Mb/s), compression, latence et pertes réseau, signal Wi-Fi (dBm) et vitesse de liaison, batterie du téléphone, durée du direct, micro, cause d'une éventuelle limitation, et le conseil de diagnostic. Elle affiche aussi ce que **OBS reçoit réellement** (images/s, paquets et images perdus, gigue, tampon) et la charge du processeur du PC. Le signal Wi-Fi n'est pas disponible en partage de connexion USB.

## Indicateur « à l'antenne » (téléphone)
Chaque téléphone affiche un bandeau en haut de l'écran : **rouge « À L'ANTENNE »** (avec un liseré rouge autour de l'image) quand sa caméra est visible dans le **Programme** d'OBS, **« PAS À L'ANTENNE »** quand OBS utilise une autre caméra ou une autre scène, **orange « STATUT INCONNU »** si la liaison avec le PC est coupée. C'est la Source Navigateur d'OBS qui le détecte (la caméra doit être dans la scène en direct ; en mode Studio, l'aperçu ne compte pas). La fenêtre du PC affiche aussi « À l'antenne » à côté de la caméra concernée. Il faut mettre à jour **le PC et le téléphone** (nouvelle Release).

## Caméras dômes IP (PTZ)
Onglet **Caméras PTZ** dans la fenêtre du PC : image en direct, rotation (haut/bas/gauche/droite, zoom, vitesse), positions mémorisées (« Chaire », « Chorale »…) et adresse du flux à copier dans OBS.
1. **Ajouter une caméra** : adresse IP (ex. `192.168.1.182`), nom d'utilisateur et mot de passe de la caméra, puis **Tester la connexion** (le port ONVIF est cherché automatiquement : 80, 8080, 2020, 8899…).
   **Caméra sans ONVIF, marque inconnue** : si l'ONVIF ne répond pas, TPR Live cherche tout seul l'adresse vidéo (RTSP) parmi celles des marques courantes ; il suffit de saisir le nom d'utilisateur et le mot de passe de la caméra. Il y a l'image et le WebRTC, mais pas la rotation PTZ. Si rien n'est trouvé, saisissez l'adresse RTSP dans les **Réglages** de la caméra.
2. La commande utilise **ONVIF**, que presque toutes les caméras IP comprennent. **Activez ONVIF dans la caméra** si elle le propose (souvent dans Réseau → Intégration/ONVIF), et créez-y un utilisateur ONVIF si besoin (sur certaines marques, TP-Link Tapo par exemple, c'est un « compte de caméra » différent du compte de l'application).
3. L'image passe par **ffmpeg** (intégré à l'application) : le flux RTSP de la caméra est converti pour la fenêtre. Pour l'affichage on prend le flux de qualité réduite (moins de réseau et de processeur).
4. OBS : **+ → Source média**, décochez « Fichier local », collez l'adresse RTSP affichée sous la caméra. OBS reçoit la qualité maximale, sans passer par TPR Live.
   **Adresse qui change** : si la box donne une autre adresse à une caméra, TPR Live la retrouve et la reprend seul (par son identifiant ONVIF, sinon par sa MAC), même si le changement a eu lieu pendant que TPR Live était fermé. Pour que cela n'arrive plus du tout : bouton **« Adresses fixes »** sous l'image, il affiche le tableau (adresse + MAC du PC et de chaque caméra) à recopier dans la box, rubrique « Réseau local → DHCP → Réservation d'adresse » ; puis débrancher/rebrancher les caméras. Côté téléphone, l'application garde les adresses annoncées par le PC et les essaie toute seule après 3 échecs de connexion.
   **Sans retard (recommandé, essai)** : dans la même page, « Pour OBS sans retard (WebRTC) » → **Activer le WebRTC des dômes**. TPR Live lit la caméra (flux principal, qualité maximale) et la donne à OBS en WebRTC, comme les téléphones : dans OBS, **+ → Navigateur**, collez l'adresse affichée (`http://localhost:3000/dome.html?cam=…`), largeur 1920, hauteur 1080. La « Source média » évite le tampon d'OBS mais reste en secours. Le WebRTC ne lit pas le H.265 : choisissez H.264 pour le flux principal dans les réglages de la caméra. Voir `docs/NATIF.md`.
5. Les caméras et leurs mots de passe sont enregistrés sur le PC (dossier de données de TPR Live), jamais envoyés ailleurs. Seul le PC lui-même peut les voir et les commander : les téléphones du réseau n'y ont pas accès.
   **La caméra part et revient quand on la bouge** : c'est le signe d'un bloc d'alimentation trop faible. TPR Live le signale (coupures juste après un mouvement) et propose **« Limiter les mouvements »** : moins vite, et jamais rotation et zoom ensemble. Le vrai remède reste un bloc de **même tension** avec plus d'ampères : indiquez les chiffres dans Réglages de la caméra → Alimentation, TPR Live calcule lequel. Le PC ne peut pas mesurer le courant : c'est une déduction. Pour en être sûr, **« Tester l'alimentation »** (sous l'image, 6 minutes, hors culte) compare la caméra au repos, en mouvement lent et en mouvement rapide ; refaites-le après avoir changé le bloc pour avoir la preuve.
6. Sécurité : un ordre de déplacement s'arrête tout seul au bout de 1,5 s si l'ordre « stop » se perd. Réservez les caméras à un réseau privé et changez le mot de passe d'usine.

## Outils du Studio
Onglet **Studio**, une fois connecté à OBS : la barre du bas ouvre des cartes à déplacer (Son, Titres, Santé, Enregistrer, Éléments, Raccourcis) ; **Ranger** les remet en place.
- **Titres** : tapez un nom ou un verset (« Jean 3:16 », « 1 co 13 4-7 ») puis Entrée. La source « TPR Titre » est créée dans OBS, centrée en bas ; changez-y sa police et sa place si besoin, elles sont gardées. Le titre est retiré quand la scène en direct change, sauf si la case « Garder le titre » est cochée.
- **Clavier** : 1 à 9 = scène en Aperçu, Espace ou Entrée = passer en direct, T = titre, M = son, Échap = fermer. Caméra PTZ ouverte : 1 à 9 = positions, Échap = STOP.
- **Arrêter le streaming** : deux appuis (« Confirmer l'arrêt »), pour qu'un clic malheureux ne coupe pas la diffusion.
- **Alertes** pendant la diffusion ou l'enregistrement : micro coupé, silence, image figée, disque presque plein. « Ignorer » fait taire une alerte jusqu'à ce que le problème cesse puis revienne.

## Sauvegarder les réglages
Onglet **Connexion → Sauvegarde des réglages** : choisissez un mot de passe (8 caractères au moins), **Sauvegarder**, puis gardez le fichier sur une clé USB. Sur un nouveau PC : installez TPR Live, même onglet, saisissez le mot de passe, **Restaurer…**. Le programme redémarre avec vos caméras, le même code d'appairage et les mêmes adresses OBS. Un mot de passe oublié ne peut pas être retrouvé. Refaites une sauvegarde après chaque changement important.

## Téléphones faibles et mode Internet (nouveau)

- **Qualité automatique** et **mode économique** : l'application s'adapte seule au réseau et au téléphone (réglage « Automatique » par défaut). Un téléphone n'est plus déclaré « non apte » à cause de sa seule mémoire ou de sa version d'Android : c'est la mesure réelle qui décide.
- **Mode Internet (relais)**, optionnel : pour un Wi-Fi d'église saturé, la vidéo passe par un petit serveur. Installation une fois : `relay/GUIDE-INTERNET.md`. Cadre « Internet (relais) » dans la fenêtre du PC (onglet Connexion).
- Le relais est **intégré à TPR Live pour Windows** : bouton « Activer le relais sur ce PC » (cadre Internet de la fenêtre du PC), gratuit, sans rien installer ; case « Ouvrir TPR Live quand Windows démarre ». Il faut seulement que la box redirige un port (section 7 du guide). Les scripts `relay/windows/` restent pour un relais sans TPR Live.
- Analyse des derniers journaux et décisions : `docs/ANALYSE-JOURNAL-2026-12-09.md` (la plus récente), `docs/ANALYSE-JOURNAL-2026-11-29.md`, `docs/ANALYSE-JOURNAL.md`.

## Développement
`cd server && npm install && npm test` ; `npm start` pour lancer le serveur seul.

## Publier une nouvelle version (mises à jour automatiques)
1. `git add . && git commit -m "description" && git push` : **c'est tout.** Chaque envoi sur `main` publie seul la version suivante (1.0.1, 1.0.2…) : GitHub compile l'APK, l'intègre à l'installeur Windows et publie une **Release** avec les deux fichiers. Les changements qui ne touchent que des fichiers `.md` ne publient rien.
2. Pour choisir soi-même le numéro (par exemple 1.1.0) : `git tag v1.1.0 && git push origin v1.1.0` publie exactement ce numéro.
- **PC Windows** : vérifie au démarrage puis toutes les 30 minutes, télécharge seul et propose de redémarrer (à ne pas faire pendant un direct).
- **Téléphone** : à l'ouverture et à chaque connexion au PC, il demande la version de l'APK au PC (aucun Internet nécessaire). Si elle est plus récente, un bouton « Nouvelle version disponible » apparaît : un appui télécharge l'APK et ouvre l'écran d'installation Android (un appui sur « Mettre à jour »). La première fois, Android demande d'autoriser l'installation depuis TPR Live.
- Le dépôt GitHub doit être **public** (sinon le PC ne peut pas vérifier les mises à jour).

### Si la mise à jour du téléphone ne s'installe pas ou n'apparaît pas
- **Réglages → Mise à jour → « Rechercher une mise à jour »** écrit en toutes lettres la version du téléphone, celle du PC et celle de GitHub, et la cause si rien n'est proposé. Le plus fréquent : **le PC n'est pas encore à jour** (le téléphone prend l'APK sur le PC). Redémarrez TPR Live sur le PC quand « la version X est prête », puis recherchez à nouveau. Sans Internet sur le Wi-Fi de l'église, seul le PC peut fournir la mise à jour. Le téléphone revérifie aussi tout seul toutes les 5 minutes tant que le direct n'a pas commencé.
- **« Application non installée »** : Android refuse presque toujours parce que la **clé de signature** de la nouvelle version n'est pas celle de l'application installée (ou que la version est plus ancienne). TPR Live le contrôle maintenant **avant** d'ouvrir l'installation et affiche la vraie raison. Si la clé est différente, un bouton **« Désinstaller TPR Live maintenant »** s'affiche avec l'adresse du fichier à rouvrir dans Chrome (`http://adresse-du-PC:3000/church-live.apk`) : c'est nécessaire **une seule fois**, après quoi les mises à jour se feront par-dessus. Notez avant l'adresse du PC, le code d'appairage et le numéro de caméra : les réglages sont effacés par la désinstallation.
- **Comment éviter ce cas** : toujours publier avec la **même** clé (`ANDROID_KEYSTORE_B64`). Chaque compilation affiche l'empreinte de la clé (onglet Actions, résumé de la compilation) et le téléphone affiche la sienne en bas des Réglages (« clé xxxxxxxxxxxx ») : les 12 premiers caractères doivent être identiques.
- L'installation passe maintenant par le programme d'installation d'Android (PackageInstaller), qui renvoie le motif exact d'un refus (clé différente, version plus ancienne, espace insuffisant, bloqué par Play Protect…). L'échec est aussi noté dans le journal du PC.

## Signature de l'APK (obligatoire)
L'APK est compilé en version **release** (non débogable) puis signé avec votre clé privée. Cette clé ne doit **jamais** être dans le dépôt (public) : sinon n'importe qui pourrait signer un faux APK qui s'installerait par-dessus. **La compilation est donc refusée tant que le secret n'existe pas.** À faire une fois :
1. Créer une clé privée : `keytool -genkey -v -keystore tpr.keystore -alias androiddebugkey -storepass android -keypass android -keyalg RSA -keysize 2048 -validity 36500 -dname "CN=TPR Live"` (l'alias et les mots de passe doivent rester exactement ceux-ci : le workflow les utilise).
2. `base64 -w0 tpr.keystore` (sur Windows : `certutil -encode`), puis copier le résultat dans un **secret GitHub** nommé `ANDROID_KEYSTORE_B64` (Settings → Secrets and variables → Actions).
3. Garder une **copie de sauvegarde** de `tpr.keystore` hors de GitHub : si la clé est perdue ou changée, il faut désinstaller l'ancien APK une seule fois avant d'installer le nouveau. Le dépôt ignore déjà les fichiers `*.keystore`.

Le passage de l'APK de débogage à l'APK release ne change pas la clé : les téléphones se mettent à jour par-dessus, sans désinstaller. La compilation vérifie l'APK (signature, « non débogable », service et permissions du direct) et s'arrête si un contrôle échoue.

## Signature de l'installeur Windows (facultatif)
Sans certificat de signature de code, Windows SmartScreen affiche un avertissement à l'installation (« Windows a protégé votre ordinateur »). Pour le supprimer : acheter un certificat de signature de code (fichier `.pfx`), puis créer deux secrets GitHub : `WIN_CSC_LINK` (le `.pfx` encodé en base64) et `WIN_CSC_KEY_PASSWORD` (son mot de passe). La compilation signe alors l'installeur seule ; sans ces secrets, elle continue d'afficher un avis et publie un installeur non signé. Un certificat ordinaire gagne la confiance de SmartScreen progressivement ; un certificat « EV » est reconnu tout de suite.

## Protections intégrées
- **Tests avant chaque publication** : `release.yml` lance `npm test` (appairage, sécurité, WebRTC, caméras). Un test rouge empêche la publication.
- **Pages malveillantes** : le WebSocket et l'API caméras refusent les requêtes venant d'un autre site, d'un nom de domaine (DNS rebinding) ou marquées « inter-sites » par le navigateur.
- **Mise à jour de l'APK vérifiée** : le téléphone compare l'empreinte SHA-256 du fichier téléchargé à celle publiée avec la version (`apk-version.json` sur le PC, et sur GitHub quand le téléphone a Internet : si les deux diffèrent, la mise à jour est refusée). Sans empreinte valide, rien ne s'installe.
- **Reprise automatique de la caméra** : si un appel téléphonique, une autre application ou une panne coupe la caméra ou le micro (ou si l'image se fige 8 secondes), le téléphone la rouvre tout seul et reprend le direct, sans toucher l'écran.
- **Service « Direct en cours » (Android)** : dès que le direct démarre, le téléphone affiche la notification « Direct en cours » et Android ne gèle ni ne tue l'application si l'écran se verrouille ou si l'on change d'application. À partir d'Android 13, l'application demande l'autorisation d'afficher les notifications (au premier lancement) ; en cas de refus, le service fonctionne quand même, sans notification. Si Android refuse le service, le direct continue comme avant. À vérifier une fois sur votre téléphone (voir « Vérifications sur le terrain »).
- **Alertes sur le téléphone** : « le téléphone chauffe » (Android 10+) et « batterie faible, branchez-le » apparaissent sur le téléphone et sur le PC avant que l'image ne se dégrade.
- **Fermeture protégée (PC)** : fermer TPR Live pendant qu'un téléphone est en direct demande confirmation. Une seule copie du programme à la fois, et Windows ne se met plus en veille pendant que TPR Live tourne.
- **Mises à jour hors direct (PC)** : la mise à jour ne se télécharge ni ne s'annonce tant qu'un téléphone est en direct.
- **Journal d'erreurs (PC)** : `tpr-live.log` dans le dossier de données (`%APPDATA%\TPR Live`). Une erreur inattendue y est notée au lieu d'interrompre le programme.
- **Pare-feu (PC)** : au premier lancement, TPR Live propose d'autoriser les téléphones (Windows demande l'accord de l'administrateur une seule fois). À la main : `netsh advfirewall firewall add rule name=TPRLive dir=in action=allow protocol=TCP localport=3000 profile=any` dans une invite de commandes administrateur.
- **Mots de passe des caméras IP chiffrés** sur le PC (liés à la session Windows).
- **Serveur durci** : au plus 16 caméras simultanées, et un appareil qui inonde le serveur de messages est déconnecté.
- **Tests** : `npm test` (appairage, sécurité, page téléphone, **page OBS**, **cohérence Android/workflow**, programme Windows, WebRTC, caméras IP). `MEDIAMTX=/chemin/mediamtx npm test` ajoute le test du **flux vidéo réel des caméras IP** (lancé automatiquement par GitHub). `npm run soak` simule une liaison vidéo avec coupures Wi-Fi ; pour un vrai culte : `SOAK_SECONDS=10800 npm run soak` (3 heures), ou l'onglet **Actions → Test de longue durée → Run workflow** sur GitHub.

## Vérifications sur le terrain (à faire une fois, ce qu'aucun test automatique ne peut remplacer)
1. **Service « Direct en cours »** : démarrer un direct sur le téléphone, puis verrouiller l'écran 1 minute, ou passer sur une autre application ; revenir et regarder dans OBS si l'image n'a pas coupé. Vérifier aussi que la notification apparaît (Android 13 et plus : accepter la demande d'autorisation). Si l'image se fige quand l'application passe en arrière-plan, le service ne suffit pas : le dire, c'est une limite de la WebView à corriger autrement.
2. **Mise à jour par-dessus** : installer le nouvel APK sur un téléphone qui a déjà l'ancien (sans désinstaller). Si Android refuse, la clé de signature a changé.
3. **Un direct complet** avec le matériel réel (téléphone, Wi-Fi de l'église, OBS) avant un culte important.
4. **Caméra PTZ** : tester le déplacement et l'image avec votre vraie caméra (les tests automatiques utilisent une caméra simulée).

## Tester un téléphone avant le culte

Dans la fenêtre du PC, sur la carte d'une caméra dont le téléphone est connecté, touchez **Test rapide (5 min)** ou **Test complet (10 min)** (le test complet estime mieux la consommation de batterie). Laissez le téléphone diffuser sans y toucher. À la fin, un verdict s'affiche : **apte**, **apte sous conditions** (par exemple : à brancher sur secteur) ou **non apte**, avec les raisons et ce qu'il faut faire. Le test utilise les réglages actuels du téléphone ; pour comparer plusieurs téléphones, utilisez les mêmes (720p, netteté, H.264), un à la fois, au même endroit. Le verdict est noté dans le journal. Il est accompagné de la **cause probable** (le téléphone, le Wi-Fi 2,4 GHz, le réseau…) et de ce qu'il faut faire pour la confirmer. Pendant le test, le téléphone envoie environ 1 Mo vers le PC pour mesurer le débit réel du Wi-Fi.

**Pour prouver si c'est la bande Wi-Fi :** testez le même téléphone, au même endroit, d'abord connecté au Wi-Fi 2,4 GHz, puis au 5 GHz. Le rapport (« Comparaison des tests du téléphone ») dit si la bande change le résultat. **Pour prouver si c'est le téléphone ou l'endroit :** testez le téléphone à l'endroit où un bon téléphone marchait bien.

## Alerte Wi-Fi 2,4 GHz

Si un téléphone est connecté au Wi-Fi 2,4 GHz et que la connexion est mauvaise pendant plus de 30 secondes, un encadré orange apparaît en haut de la fenêtre du PC. Touchez **Prévenir le téléphone** : la demande de passer au réseau 5 GHz s'affiche sur l'écran du téléphone, avec une vibration. Android ne permet pas de changer le Wi-Fi d'un téléphone à distance (depuis Android 10) : la personne qui tient le téléphone le change elle-même (Réglages, Wi-Fi). La carte de chaque caméra indique la bande utilisée et, si Android l'autorise, le nom du réseau. Choisissez une fois **votre réseau 5 GHz** dans la fenêtre du PC (voir « Choisir le réseau Wi-Fi dans une liste » plus bas) : son nom est affiché au téléphone dans la demande.

## Choisir le réseau Wi-Fi dans une liste (sans le taper)

Dans la fenêtre du PC, au-dessus des caméras, touchez **Rechercher les réseaux** : la liste des réseaux Wi-Fi trouvés s'affiche (ceux qui ont du **5 GHz** en premier, avec la bande et la force du signal). **Touchez le vôtre** : son nom est écrit dans le champ, sans faute de frappe, et retenu entre deux lancements. Rien n'est choisi automatiquement. Le champ reste modifiable à la main.
- **Le PC cherche d'abord lui-même** (Windows : `netsh wlan show networks`, ne demande aucune autorisation). Si le PC est en câble et n'a pas de carte Wi-Fi, la liste est vide.
- **Dans ce cas, un téléphone en direct cherche à sa place** : démarrez le direct sur un téléphone puis relancez la recherche (la liste vient alors du téléphone, donc de l'endroit où il filme). Il faut l'autorisation de localisation (« Position précise », demandée au premier lancement : Android l'exige pour lister les réseaux, la position n'est jamais lue) et la localisation du téléphone activée. Les anciens APK ne savent pas chercher : mettez le téléphone à jour.
- Un réseau sans 5 GHz est grisé : le choisir affiche un avertissement.

**Nom du réseau Wi-Fi (carte de chaque caméra) :** au premier lancement, l'application demande l'autorisation de localisation, uniquement parce qu'Android refuse sinon de donner le nom du réseau (la position n'est jamais lue). Choisissez « Position précise » et laissez la localisation du téléphone activée. Sans cela, tout fonctionne, seul le nom du réseau reste illisible.

## Journal du direct et rapport

Pendant chaque direct, le PC tient un journal (connexions, coupures, reprises, mesures réseau). Après le culte, ouvrez **http://localhost:3000/rapport.html** sur le PC : le résumé s'affiche, avec un bouton pour le copier et un autre pour télécharger le journal complet. Envoyez-les pour améliorer l'application. Les fichiers sont dans le dossier de données du PC (`%APPDATA%\TPR Live\journal` pour l'application Windows, `~/.tpr-live/journal` sinon). Rien ne quitte le PC tant que vous ne l'envoyez pas vous-même. `TPR_NO_JOURNAL=1` désactive le journal.

## Limites connues
- Windows uniquement pour le PC (pas de Mac) ; Android uniquement pour le téléphone (pas d'iPhone).
- Par défaut, réseau local ou partage USB. La 4G demande le mode Internet (facultatif, onglet Connexion) ; sans serveur TURN, certains réseaux mobiles restent bloqués.
- La vidéo et le code d'appairage circulent en clair sur le réseau local (pas de HTTPS) : Wi-Fi de confiance seulement.

## Dernières améliorations (fluidité, son, interface)

- **Image fluide et nette** : débits relevés (480p = 2 Mb/s, 720p = 5 Mb/s, 1080p = 8 Mb/s) avec un débit de départ élevé et un plancher, pour que l'image ne s'étrangle pas dès qu'on bouge la caméra. La baisse automatique de qualité ne se déclenche plus qu'après 5 secondes de vrai problème (processeur surchargé, pertes ou retard réseau), ne descend jamais sous ~480p, et la qualité remonte seule après un calme prolongé (sans yo-yo, même si la lumière est faible). Réglage **Priorité** : « Netteté » (par défaut) garde la définition et le débit en toutes circonstances, quitte à laisser sauter des images si le téléphone ou le réseau peine ; « Fluidité » garde 30 images/s et accepte de baisser la définition. Le tampon anti-saccades d'OBS reste à 250 ms (`obs.html?delay=150` plus réactif, `?delay=400` plus fluide).
- **Son** : le micro est filtré (basses parasites), baissé par défaut (réglage « Volume du micro », 50 %) et limité (plus de pics trop forts). Si ça « siffle » encore : dans OBS, mettre l'écoute audio de la source sur « Écoute coupée » (clic droit sur la source dans le mélangeur audio), ou ajouter `?vol=0.6` à l'adresse de la source.
- **Interface téléphone** : l'image de la caméra occupe tout l'écran. Les commandes flottent sur le côté, se cachent seules pendant le direct (toucher l'écran pour les faire revenir), et la barre « à l'antenne » est devenue une petite pastille.
- **Écran d'attente** (`attente.mp4` / `attente.webm` dans `server/public`) : la vidéo de l'aigle tourne en fond, avec la date, un texte d'état et une barre de chargement, sur le téléphone tant que la caméra n'est pas lancée ou ne fournit plus d'image, et dans OBS tant qu'aucune image n'arrive (caméra absente, connexion en cours, image figée). Pour la changer, remplacer ces deux fichiers (idéalement en 16:9, 1920×1080).
