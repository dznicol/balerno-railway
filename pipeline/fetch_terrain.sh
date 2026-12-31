#!/bin/sh
# AWS Terrain Tiles (Mapzen terrarium), zoom 14, covering the Water of Leith valley and west Edinburgh
mkdir -p tiles
for x in $(seq 8038 8046); do for y in $(seq 5105 5111); do
  f=tiles/${x}_${y}.png
  [ -s "$f" ] || curl -s -f --retry 3 -o "$f" "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/14/$x/$y.png"
done; done
