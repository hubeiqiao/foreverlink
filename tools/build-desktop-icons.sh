#!/bin/bash
# Requires ImageMagick with WebP support. Masters stay outside version control.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
masters=${1:-"$root/icon-drafts/art"}
out="$root/companion/icons"
mkdir -p "$out"
for source in "$masters"/*.png; do
    name=$(basename "$source" .png)
    # At 200% the portrait needs 228 pixels and the largest navigation tile needs 124.
    case "$name" in
        class-guide) size=112 ;;
        class-*) size=256 ;;
        character|gear|quests|professions|gold|combat) size=144 ;;
        *) size=112 ;;
    esac
    magick "$source" -strip -filter Lanczos -resize "${size}x${size}" \
        -define webp:method=6 -quality 92 "$out/$name.webp"
done
