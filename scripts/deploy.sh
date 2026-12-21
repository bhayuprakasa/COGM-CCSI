#!/bin/bash
# scripts/deploy.sh — Auto-deploy untuk server live (jalankan via cron tiap menit).
# Alur: fetch main -> jika ada commit baru, pull (ff-only) -> npm install bila
# package.json berubah -> restart Passenger lewat tmp/restart.txt.
APP_DIR="${APP_DIR:-/home/ccsi/cogs.ccsi.co.id}"
LOG="${LOG:-/home/ccsi/deploy.log}"
cd "$APP_DIR" || exit 1
git fetch -q origin main || exit 1
# Tidak ada commit baru -> selesai
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] && exit 0
OLD=$(git rev-parse HEAD)
# ff-only: aman, tidak membuat merge commit; gagal bila ada perubahan lokal yang bentrok
git pull -q --ff-only origin main || { echo "$(date) PULL GAGAL" >> "$LOG"; exit 1; }
# Install dependency hanya jika package.json berubah
git diff --name-only "$OLD" HEAD | grep -q '^package.json$' && npm install --omit=dev
mkdir -p tmp && touch tmp/restart.txt
echo "$(date) deployed $(git rev-parse --short HEAD)" >> "$LOG"
