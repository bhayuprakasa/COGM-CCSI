#!/bin/bash
# deploy.sh - Deploy COGM-CCSI di server production.
# Cara pakai: bash scripts/deploy.sh   (jalankan dari server, bukan dari lokal)
# Alur: cek perubahan lokal -> fetch -> fast-forward merge -> restart Passenger.
# Dibuat agar `git pull` tidak gagal/menimpa file yang diedit langsung di server.

set -euo pipefail

# Lokasi app di server (bisa di-override: APP_DIR=/path bash scripts/deploy.sh)
APP_DIR="${APP_DIR:-/home/ccsi/cogs.ccsi.co.id}"
BRANCH="${BRANCH:-main}"

cd "$APP_DIR"

# 1. Hentikan deploy jika ada perubahan lokal pada file yang dilacak git.
#    Perubahan ini biasanya hasil edit manual di server dan akan bentrok dengan pull.
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "ERROR: ada perubahan lokal di server, deploy dibatalkan:" >&2
  git status --short --untracked-files=no >&2
  echo "Cek dengan 'git diff', lalu backup/buang/stash sebelum deploy ulang." >&2
  exit 1
fi

# 2. Ambil kode terbaru dari GitHub.
git fetch origin "$BRANCH"

# 3. Fast-forward saja: gagal jika histori server menyimpang dari remote
#    (mencegah merge commit tak sengaja di production).
OLD=$(git rev-parse --short HEAD)
git merge --ff-only "origin/$BRANCH"
NEW=$(git rev-parse --short HEAD)

# 4. Restart aplikasi Passenger (membaca tmp/restart.txt).
mkdir -p tmp
touch tmp/restart.txt

echo "Deploy OK: $OLD -> $NEW"
