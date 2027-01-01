#!/bin/bash
# Requires ImageMagick with WebP support. Masters stay outside version control.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
masters=${1:-"$root/icon-drafts/art"}
out="$root/companion/icons"
mkdir -p "$out"
for source in "$masters"/*.png; do
    name=$(basename "$source" .png)
    # The home page is shown up to 1.6 times larger on a big screen, and screens at 200% double that.
    case "$name" in
        class-guide) size=176 ;;
        class-*) size=360 ;;
        character|gear|quests|professions|gold|combat) size=208 ;;
        *) size=176 ;;
    esac
    magick "$source" -strip -filter Lanczos -resize "${size}x${size}" \
        -define webp:method=6 -quality 92 "$out/$name.webp"
done
