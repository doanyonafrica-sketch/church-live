#!/usr/bin/env bash
# Télécharge MediaMTX pour Windows (serveur vidéo du mode natif) et le range dans desktop/mediamtx/ pour l'installateur.
# Utilisé par .github/workflows/release.yml ; peut aussi être lancé à la main (Git Bash) avant « npm run dist ».
# Si le SHA-256 est connu (fichier desktop/mediamtx.sha256, une ligne), le téléchargement est refusé quand il ne correspond pas ;
# sinon le SHA-256 est affiché pour que vous puissiez l'enregistrer dans ce fichier.
set -euo pipefail
VER="v1.21.3"
URL="https://github.com/bluenviron/mediamtx/releases/download/${VER}/mediamtx_${VER}_windows_amd64.zip"
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/mediamtx"; TMP="$(mktemp -d)"
mkdir -p "$OUT"
curl -fsSL --retry 3 -o "$TMP/mtx.zip" "$URL"
GOT="$(sha256sum "$TMP/mtx.zip" | cut -d' ' -f1)"
WANT=""; [ -f "$HERE/mediamtx.sha256" ] && WANT="$(tr -d ' \r\n' < "$HERE/mediamtx.sha256" | cut -c1-64)"
if [ -n "$WANT" ]; then
  [ "$GOT" = "$WANT" ] || { echo "::error::SHA-256 de MediaMTX inattendu : $GOT (attendu $WANT)"; exit 1; }
  echo "SHA-256 de MediaMTX vérifié."
else
  echo "::warning::SHA-256 de MediaMTX non épinglé. Valeur reçue : $GOT — à enregistrer dans desktop/mediamtx.sha256 après l'avoir comparée à la page officielle de la version ${VER}."
fi
if command -v unzip >/dev/null 2>&1; then unzip -o -q "$TMP/mtx.zip" mediamtx.exe LICENSE -d "$OUT"
elif command -v 7z >/dev/null 2>&1; then 7z x -y -o"$OUT" "$TMP/mtx.zip" mediamtx.exe LICENSE >/dev/null
else powershell -NoProfile -Command "Expand-Archive -Force -Path '$(cygpath -w "$TMP/mtx.zip" 2>/dev/null || echo "$TMP/mtx.zip")' -DestinationPath '$(cygpath -w "$OUT" 2>/dev/null || echo "$OUT")'"; fi
[ -s "$OUT/mediamtx.exe" ] || { echo "::error::mediamtx.exe introuvable après extraction"; exit 1; }
echo "MediaMTX ${VER} prêt dans desktop/mediamtx/"
