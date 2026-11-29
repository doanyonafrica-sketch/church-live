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
