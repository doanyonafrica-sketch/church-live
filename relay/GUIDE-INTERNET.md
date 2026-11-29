# Relais Internet : guide pas à pas

À faire **une seule fois**, environ 30 minutes. Ce n'est **pas obligatoire** : le Wi-Fi de l'église reste le mode normal (le plus rapide et gratuit).

## 1. À quoi ça sert, et à quoi ça ne sert pas

| Le mode Internet **aide** quand… | Le mode Internet **ne change rien** à… |
|---|---|
| le Wi-Fi de l'église est le problème (2,4 GHz saturé, signal faible, pas de 5 GHz) | la chauffe, la batterie et la mémoire du téléphone : c'est lui qui filme et compresse, avec ou sans Internet |
| le téléphone est loin du PC ou sur un autre réseau (4G) | la latence : elle **augmente** un peu (en général +50 à +150 ms, contre environ 10 ms en Wi-Fi) |

Pour un téléphone lent ou chaud, ce sont le **mode économique** et la **qualité automatique** (déjà dans l'application) qui aident, pas Internet.

À savoir avant de commencer :
- Le **PC de l'église doit avoir Internet** (connexion stable, au moins 3 Mb/s par caméra en réception).
- Un téléphone en **4G** consomme des données : comptez **0,5 à 1,5 Go par heure** (la qualité automatique s'adapte).
- Le serveur coûte environ **4 à 6 € par mois** (vérifiez le tarif chez le fournisseur).

## 2. Comment ça marche (en bref)

1. Le PC de l'église se relie au petit serveur Internet et y reste connecté.
2. Le téléphone se présente au serveur avec le **code Internet**. Mauvais code : refusé tout de suite, le PC n'est même pas dérangé.
3. Pour la vidéo, le téléphone et OBS essaient d'abord le chemin **direct** ; si c'est impossible (cas fréquent en 4G), la vidéo passe par le relais **TURN** du serveur. Dans tous les cas elle est **chiffrée de bout en bout** : le serveur ne peut ni la voir ni l'enregistrer, et il ne garde rien.

## 3. Ce qu'il vous faut

*Pas de serveur payant ? Voir la section 7 : le relais peut tourner sur le PC de l'église, gratuitement.*

- **Un petit serveur Linux** (« VPS ») : Ubuntu 22.04 ou 24.04, 1 processeur, 1 Go de mémoire, adresse IP publique. Choisissez le centre de données le plus proche de vous.
- **Un nom de domaine**, gratuit possible : par exemple un sous-domaine sur [duckdns.org](https://www.duckdns.org) (`direct-eglise.duckdns.org`).
- Un ordinateur pour taper les commandes (Windows, Mac ou Linux).

## 4. Installation

**Étape 1. Louer le serveur.** Créez un compte chez un hébergeur de VPS, choisissez Ubuntu 24.04 et notez l'**adresse IP** et le mot de passe (ou la clé) de connexion.

**Étape 2. Ouvrir les ports chez l'hébergeur** (page « pare-feu » ou « règles réseau » de son site) :

| Port | Protocole | Pour quoi |
|---|---|---|
| 80 et 443 | TCP | connexion sécurisée (https) |
| 3478 | TCP **et** UDP | relais vidéo (TURN) |
| 49160 à 49200 | UDP | relais vidéo (TURN) |

**Étape 3. Le nom de domaine.** Sur DuckDNS : créez un sous-domaine et collez l'adresse IP du serveur. Important : **pas de « proxy »** (le nuage orange de Cloudflare, par exemple), il casserait la vidéo.

**Étape 4. Installer.** Depuis votre ordinateur (Windows : ouvrez « Terminal » ou PowerShell) :

```
scp -r relay root@ADRESSE_IP_DU_SERVEUR:~/
ssh root@ADRESSE_IP_DU_SERVEUR
cd relay
sudo bash install.sh
```

Le script pose **une** question (le nom de domaine), installe tout, puis affiche deux valeurs à garder : l'**adresse du relais** et le **secret du relais**.

**Étape 5. Sur le PC de l'église.** Fenêtre TPR Live, onglet **Connexion**, cadre **Internet (relais)** : collez l'adresse (`wss://…`) et le secret, touchez **Enregistrer**. Quand c'est vert (« Relié au relais »), la fenêtre affiche l'**adresse** et le **code** à saisir sur les téléphones.

**Étape 6. Sur le téléphone.** Installez la dernière version de l'application, puis Réglages : **Type de connexion = Internet**, saisissez l'**adresse du serveur Internet** et le **code du serveur Internet**, puis touchez le bouton rouge. Le code se saisit **une seule fois**.

**Étape 7. Vérifier.** Dans la fenêtre du PC, ouvrez « Détails techniques » de la caméra : la ligne **Réseau utilisé** doit indiquer « Internet » (via le relais, ou direct).

## 5. Sécurité

- Le **secret du relais** ne se saisit que sur le PC de l'église ; ne le donnez pas aux téléphones. Il est aussi dans `relay/.env` sur le serveur (fichier privé).
- Le **code Internet** se donne aux personnes qui filment. S'il a été partagé trop largement : **Changer le code** dans la fenêtre du PC (les téléphones devront ressaisir le nouveau).
- 10 essais de code ratés = blocage d'une minute pour cette adresse.
- Pour tout arrêter : `docker compose down` (sur le serveur, dans le dossier `relay`). **Désactiver Internet** dans la fenêtre du PC suffit à couper l'accès des téléphones.
- Mettre à jour le relais : remplacez le dossier `relay` par la nouvelle version, puis relancez `sudo bash install.sh` : les secrets sont conservés, rien à changer sur le PC.

## 6. Problèmes fréquents

| Ce que vous voyez | Cause probable | Quoi faire |
|---|---|---|
| Téléphone : « Le PC de l'église n'est pas relié au relais Internet » | TPR Live fermé sur le PC, PC sans Internet, ou cadre Internet pas enregistré | Ouvrez TPR Live ; l'onglet Connexion doit dire « Relié au relais » |
| Téléphone : « Code d'appairage manquant ou incorrect » | Mauvais code : il faut le code Internet de la fenêtre du PC (pas le code du Wi-Fi) | Recopiez-le avec le bouton « Copier » |
| `install.sh` : « le relais ne répond pas encore » | Nom de domaine pas encore pris en compte, ou ports 80/443 fermés chez l'hébergeur | Attendez 5 minutes, vérifiez l'étape 2 ; `docker compose logs caddy` |
| Fenêtre du PC : « Impossible de se relier au relais : secret refusé » | Secret mal recopié | Relisez-le dans `relay/.env` sur le serveur (ligne `HUB_SECRET`) |
| « Relié » mais le téléphone reste « En attente d'OBS » | Ports 3478 ou 49160–49200 (UDP) fermés : la vidéo ne peut pas passer par le relais | Revoyez l'étape 2 |
| Image qui saccade en 4G | Signal 4G faible | L'application baisse la qualité toute seule ; sinon revenez au Wi-Fi 5 GHz |
| Image qui ne démarre pas, nom de domaine derrière Cloudflare | Le « proxy » casse la vidéo | Désactivez le proxy (nuage gris) |

## 7. Sans serveur payant : le relais sur le PC de l'église (Windows)

Le relais peut tourner sur le **PC de l'église** lui-même : gratuit, et il démarre tout seul avec TPR Live. Quand le PC est éteint, il n'y a de toute façon pas de direct, donc rien ne manque.

**Le plus simple (TPR Live pour Windows, version récente) : rien à installer.**
1. Dans la fenêtre de TPR Live, onglet **Connexion**, cadre **Internet (relais)** : touchez **Activer le relais sur ce PC**. Le secret et le code sont créés tout seuls. La fenêtre affiche l'**adresse** (adresse publique de la box, suivie du port) et le **code** à saisir sur les téléphones.
2. Cochez **Ouvrir TPR Live automatiquement quand Windows démarre** (cadre « Au démarrage de Windows ») : après chaque extinction du PC, tout repart seul.
3. **Le port s'ouvre tout seul sur la box (UPnP)** : la fenêtre affiche « Port 8080 ouvert sur la box » et l'adresse publique. Acceptez aussi la demande du pare-feu Windows (une seule fois). Si la fenêtre indique que la box ne permet pas UPnP, redirigez vous-même le port **8080** (TCP) vers ce PC (étape 4 ci-dessous). Puis suivez les étapes 5 et 6 pour le téléphone.

Les fichiers du dossier `relay\windows` ne servent que si vous voulez faire tourner le relais **sans** TPR Live.

**Ouverture automatique (UPnP) : ce que dit la fenêtre.**
- *« Port 8080 ouvert sur la box »* : c'est bon. La redirection est renouvelée toute seule, refaite si la box redémarre, et retirée quand on arrête le relais.
- *« Aucune box UPnP trouvée »* : UPnP est coupé dans les réglages de la box, ou le PC est derrière une seconde box. Activez UPnP puis touchez **Réessayer**, ou redirigez le port à la main.
- *« Le port est déjà redirigé vers un autre appareil »* : choisissez un autre port.
- *« La box n'a pas d'adresse publique »* : l'opérateur partage l'adresse entre abonnés (CGNAT) ou une autre box est devant. Aucune redirection ne marchera : il faut un serveur (sections 1 à 6) ou Tailscale.
- **Tunnel gratuit** (box sans adresse publique) : cochez « Passer par un tunnel gratuit ». TPR Live publie le relais sur une adresse comme `abc123.lhr.life` (tapez-la telle quelle sur les téléphones : elle passe en `wss://`). Elle **change** si le tunnel redémarre : la fenêtre le signale, il faut alors la ressaisir. Il faut le « Client OpenSSH » de Windows (installé par défaut sur Windows 10/11). C'est un service gratuit sans garantie, fait pour dépanner ; et la vidéo reste en chemin direct (pas de relais TURN) : si le téléphone reste « En attente d'OBS » en 4G, il faut un vrai serveur (sections 1 à 6).
- **Avant chaque culte** : bouton **Tout vérifier** (onglet Connexion). Tout vert = prêt.
- Pour ne pas utiliser UPnP, décochez **Ouvrir le port automatiquement sur la box** et redirigez le port à la main.
- Si le pare-feu Windows a été refusé : en administrateur, `netsh advfirewall firewall add rule name=TPRLiveRelay dir=in action=allow protocol=TCP localport=8080 profile=any`.

**Trois conditions à connaître :**

1. **La box doit être joignable depuis Internet.** Il faut une adresse IP publique (pas partagée avec d'autres abonnés, le « CGNAT ») et une redirection du port **8080** (TCP) vers ce PC (automatique avec UPnP). Test simple : l'adresse « WAN » affichée par la box doit être la même que celle donnée par un site « quelle est mon adresse IP » (par exemple https://api.ipify.org). Si elles sont différentes, l'opérateur partage l'adresse : la redirection est impossible, il faut alors un serveur (sections 1 à 6) ou Tailscale.
2. **Pas de relais TURN** : la vidéo ne passe que par le chemin **direct** (serveurs STUN publics gratuits de Cloudflare et Google). En 4G c'est souvent possible, pas toujours. Si le téléphone reste « En attente d'OBS » alors que le PC est « Relié », il faut un vrai serveur avec TURN.
3. **Pas de https** : l'adresse et le code circulent en clair sur Internet (la vidéo, elle, reste chiffrée). Acceptable pour essayer ; pour un usage durable, préférez un serveur avec https (sections 1 à 6).

**Installation avec les fichiers du dossier `relay\windows` (variante, une seule fois) :**

1. Installez **Node.js**, version « LTS », depuis https://nodejs.org (suivant, suivant…).
2. Copiez le dossier `relay` sur le PC (par exemple dans `C:\TPR\relay`).
3. Dans `relay\windows`, **clic droit** sur `installer-demarrage-auto.bat` puis **Exécuter en tant qu'administrateur**. Le programme installe ce qu'il faut, ouvre le port dans le pare-feu, démarre le relais et affiche le **secret** et l'**adresse** à utiliser.
4. Sur la box : **rediriger le port 8080 (TCP)** vers ce PC (menu « NAT », « redirection de ports » ou « serveur virtuel » de la box). Donnez d'abord au PC une adresse fixe (« réservation DHCP » dans la box), sinon la redirection se perd.
5. Fenêtre TPR Live du PC, cadre **Internet (relais)** : adresse `ws://127.0.0.1:8080` et le secret affiché, puis **Enregistrer**.
6. Téléphone : Réglages, **Type de connexion = Internet**, adresse = l'adresse publique de la box suivie de `:8080`, et le code affiché par la fenêtre du PC.

**Vérifier :** sur un téléphone en 4G (Wi-Fi coupé), ouvrez `http://ADRESSE:8080/` dans le navigateur : la page doit dire « TPR Live : relais Internet. ».

**Après un redémarrage du PC :** rien à faire, le relais repart tout seul (même avant qu'on ouvre la session Windows) et se relance s'il s'arrête. Ce qu'il fait est noté dans `relay\relais.log`. Pour tout enlever : clic droit en administrateur sur `supprimer-demarrage-auto.bat`.

**Si l'adresse IP de la box change** (cela arrive chez beaucoup d'opérateurs) : utilisez un nom gratuit comme `monnom.duckdns.org` (sans « proxy ») et mettez-le à jour avec l'outil de DuckDNS ; les téléphones gardent le même nom.

**TPR Live lui-même ne démarre pas avec Windows.** Pour qu'il s'ouvre à l'ouverture de la session : touches Windows + R, tapez `shell:startup`, puis glissez-y le raccourci de TPR Live.
