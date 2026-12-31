#!/bin/bash
# Render the whole film in five parts split at camera cuts, join them without re-encoding and add the soundtrack.
cd "$(dirname "$0")/.."; mkdir -p film; F=(0 4446 9736 14734 19027 23796); set -o pipefail
for i in 0 1 2 3 4; do
  a=$(node -p "${F[$i]}/30"); b=$(node -p "${F[$((i+1))]}/30"); [ -f film/part$i.ok ] && continue
  echo "PART $i"; node tools/render.js --from $a --to $b --scale 2 --sub 8 --no-audio --out film/part$i.mp4 || { echo "FAILED part $i"; exit 1; }
  touch film/part$i.ok
done
node tools/render.js --audio-only --out film/sound.mp4 || { echo "FAILED sound"; exit 1; }
for i in 0 1 2 3 4; do echo "file 'part$i.video.mp4'"; done > film/list.txt
ffmpeg -y -loglevel error -f concat -safe 0 -i film/list.txt -i film/sound.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -shortest -movflags +faststart film/balerno-branch-1905-4k.mp4 && echo "FILM DONE" || echo "FAILED join"
