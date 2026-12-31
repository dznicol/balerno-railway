#!/bin/sh
# National Library of Scotland: OS 25-inch Scotland, 1st/2nd edition georeferenced layer, zoom 16 (~1.3 m/px)
mkdir -p z16
for x in $(seq 32155 32186); do for y in $(seq 20422 20447); do
  f=z16/${x}_${y}.png
  [ -s "$f" ] || curl -s -f --retry 3 -o "$f" "https://mapseries-tilesets.s3.amazonaws.com/25_inch/scotland_1/16/$x/$y.png"
done; done
