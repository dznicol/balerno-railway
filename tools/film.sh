#!/bin/bash
# Render the film in parts split at camera cuts, join them without re-encoding and add the soundtrack.
#   tools/film.sh            4K master        -> film/v2/balerno-branch-1905-4k.mp4
#   tools/film.sh preview    quick 1080p look -> film/v2-preview/balerno-branch-1905-preview.mp4 (two parts at a time)
# Finished parts are kept, so an interrupted render picks up where it stopped. Delete the folder to start afresh.
cd "$(dirname "$0")/.."; set -o pipefail; F=(0 105.5 154.5 248.5 299.5 357.5 404.5 440.5)
if [ "$1" = preview ]; then D=film/v2-preview N=balerno-branch-1905-preview Q="--scale 1 --sub 4 --crf 21 --preset veryfast" P=2; else D=film/v2 N=balerno-branch-1905-4k Q="--scale 2 --sub 8" P=1; fi
mkdir -p $D; export D Q
# one render at a time in a folder, and stopping this script stops everything it started
mkdir $D/.lock 2>/dev/null || { echo "FAILED: another render is using $D (if not, remove $D/.lock)"; exit 1; }
stop() { for p in $(pgrep -P $1); do stop $p; done; [ $1 = $$ ] || kill $1 2>/dev/null; }
trap 'rmdir $D/.lock 2>/dev/null' EXIT; trap 'stop $$; exit 143' TERM INT HUP
part() { [ -f $D/part$1.ok ] && exit 0; echo "PART $1"; for n in 1 2 3; do node tools/render.js --from $2 --to $3 $Q --no-audio --out $D/part$1.mp4 && touch $D/part$1.ok && exit 0; echo "part $1 stopped, try $n"; sleep 30; done; echo "FAILED part $1"; exit 255; }; export -f part
for i in 0 1 2 3 4 5 6; do echo $i ${F[$i]} ${F[$((i+1))]}; done | xargs -P $P -L 1 bash -c 'part "$@"' _ & wait $! || { echo "FAILED"; exit 1; }
node tools/render.js --audio-only --out $D/sound.mp4 || { echo "FAILED sound"; exit 1; }
for i in 0 1 2 3 4 5 6; do echo "file 'part$i.video.mp4'"; done > $D/list.txt
ffmpeg -y -loglevel error -f concat -safe 0 -i $D/list.txt -i $D/sound.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -shortest -movflags +faststart $D/$N.mp4 && echo "FILM DONE" || echo "FAILED join"
