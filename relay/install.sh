#!/usr/bin/env bash
# Installation du relais Internet de TPR Live sur un serveur Ubuntu ou Debian.
# À lancer UNE fois, depuis le dossier « relay » :   sudo bash install.sh
# Vous pouvez la relancer sans risque : les secrets déjà créés sont conservés.
set -euo pipefail
cd "$(dirname "$0")"
say(){ printf '\n\033[1m%s\033[0m\n' "$*"; }
die(){ printf '\n\033[31mErreur : %s\033[0m\n' "$*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || die "lancez ce script avec sudo :   sudo bash install.sh"

# 1) nom de domaine
DOMAIN="${1:-}"
[ -n "$DOMAIN" ] || read -r -p "Nom de domaine de ce serveur (exemple : direct-eglise.duckdns.org) : " DOMAIN
DOMAIN="$(printf '%s' "$DOMAIN" | tr 'A-Z' 'a-z' | tr -d ' ')"
printf '%s' "$DOMAIN" | grep -Eq '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$' \
  || die "« $DOMAIN » n'est pas un nom de domaine valide (exemple : direct-eglise.duckdns.org)."

# 2) adresse IP publique de ce serveur
PUBLIC_IP="$(curl -fsS4 --max-time 8 https://api.ipify.org 2>/dev/null || true)"
printf '%s' "$PUBLIC_IP" | grep -Eq '^[0-9]{1,3}(\.[0-9]{1,3}){3}$' || { read -r -p "Adresse IP publique de ce serveur : " PUBLIC_IP; }
printf '%s' "$PUBLIC_IP" | grep -Eq '^[0-9]{1,3}(\.[0-9]{1,3}){3}$' || die "adresse IP invalide."
DNS_IP="$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk '{print $1; exit}' || true)"
if [ "$DNS_IP" != "$PUBLIC_IP" ]; then
  printf '\n\033[33mAttention : %s pointe vers « %s » et non vers %s.\033[0m\n' "$DOMAIN" "${DNS_IP:-rien}" "$PUBLIC_IP"
  echo "Tant que ce n'est pas corrigé chez votre fournisseur de nom de domaine, le certificat https ne pourra pas être obtenu."
  read -r -p "Continuer quand même ? (o/N) " A; [ "$A" = "o" ] || [ "$A" = "O" ] || exit 1
fi

# 3) Docker
if ! command -v docker >/dev/null 2>&1; then say "Installation de Docker…"; curl -fsSL https://get.docker.com | sh; fi
docker compose version >/dev/null 2>&1 || die "« docker compose » est absent : installez le paquet docker-compose-plugin."

# 4) secrets (conservés si le fichier .env existe déjà : le PC n'a alors rien à changer)
if [ -f .env ]; then set -a; . ./.env; set +a; fi
HUB_SECRET="${HUB_SECRET:-$(openssl rand -hex 24)}"
TURN_SECRET="${TURN_SECRET:-$(openssl rand -hex 24)}"
umask 077
printf 'DOMAIN=%s\nPUBLIC_IP=%s\nHUB_SECRET=%s\nTURN_SECRET=%s\n' "$DOMAIN" "$PUBLIC_IP" "$HUB_SECRET" "$TURN_SECRET" > .env
umask 022

# 5) pare-feu du serveur (celui du fournisseur, lui, se règle sur son site : voir le guide)
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; ufw allow 3478/tcp >/dev/null; ufw allow 3478/udp >/dev/null; ufw allow 49160:49200/udp >/dev/null
  echo "Pare-feu : ports ouverts (80, 443, 3478, 49160-49200)."
fi

# 6) démarrage
say "Démarrage du relais (la première fois, 2 à 3 minutes)…"
docker compose up -d --build
OK=0; for i in $(seq 1 24); do curl -fsS --max-time 5 "https://$DOMAIN/healthz" >/dev/null 2>&1 && { OK=1; break; }; sleep 5; done

say "=============================================================="
if [ "$OK" = 1 ]; then echo " Le relais répond : https://$DOMAIN/healthz = ok"; else
  echo " Le relais ne répond pas encore sur https://$DOMAIN"
  echo " (certificat en cours d'obtention, ou nom de domaine/ports pas encore bien réglés : voir « Problèmes fréquents » du guide)"
  echo " Pour voir ce qui se passe :   docker compose logs --tail 50"; fi
cat <<EOT

 1) Dans la fenêtre TPR Live du PC : onglet « Connexion », cadre « Internet (relais) »
      Adresse du relais : wss://$DOMAIN
      Secret du relais  : $HUB_SECRET
    puis « Enregistrer ». La fenêtre affiche alors l'adresse et le CODE pour les téléphones.

 2) Sur le téléphone : Réglages, « Type de connexion » = Internet
      Adresse du serveur Internet : $DOMAIN
      Code du serveur Internet     : celui affiché par la fenêtre du PC

 Gardez le « Secret du relais » privé : il ne se saisit que sur le PC de l'église.
 Fichier de configuration : $(pwd)/.env  (ne le partagez pas)
==============================================================
EOT
