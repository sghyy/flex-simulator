#!/usr/bin/env bash
# Rebuild the WiX bitmaps and multi-resolution Windows icon with ImageMagick 6.
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -f "$tmp"/{symbol,stage}.png; rmdir "$tmp"' EXIT
convert -size 512x512 xc:none -fill '#102a3e' -draw 'roundrectangle 0,0 511,511 106,106' \
  -fill '#7fe3db' -draw 'polygon 76,184 256,93 436,184 256,275' \
  -fill none -stroke '#ffffff' -strokewidth 30 \
  -draw 'polyline 78,261 256,351 434,261' -stroke '#70c2cd' \
  -draw 'polyline 78,336 256,426 434,336' "$tmp/symbol.png"
convert "$tmp/symbol.png" -define icon:auto-resize=256,128,64,48,32,24,16 flex.ico
convert -size 493x58 xc:white \( "$tmp/symbol.png" -resize 36x36 \) -geometry +444+10 -composite \
  -fill '#50c9c3' -draw 'rectangle 0,56 492,57' -type truecolor BMP3:banner.bmp
convert ../../public/models/local/gallery-cover.webp -resize '164x173^' -gravity center -extent 164x173 "$tmp/stage.png"
convert -size 493x312 xc:white -fill '#102a3e' -draw 'rectangle 0,0 163,311' \
  "$tmp/stage.png" -geometry +0+85 -composite -fill '#78ded7' -draw 'rectangle 16,17 43,19' \
  -font DejaVu-Sans-Bold -pointsize 16 -fill white -annotate +15+52 'Flex Simulator' \
  -font DejaVu-Sans -pointsize 10 -fill '#b8d4de' -annotate +16+71 'WINDOWS   /   x64' \
  -fill '#78ded7' -draw 'rectangle 0,258 163,260' \
  -font DejaVu-Sans-Bold -pointsize 10 -annotate +16+291 '3D   SIMULATION' -type truecolor BMP3:dialog.bmp
