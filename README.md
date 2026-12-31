# The Balerno Branch, c.1905

A 3D fly-over film of the Caledonian Railway's Balerno branch as it might have looked around 1905. It follows a
tank engine and short carriages from Balerno station and goods yard down the Water of Leith through Currie,
Juniper Green and Colinton, through Colinton tunnel and the Dell, under Lanark Road and the Union Canal at
Redhall, over the Slateford viaduct and into Princes Street station, where the Caledonian Hotel stands today.

It runs in the browser (three.js), with chapters, three cameras (cinematic, footplate, free) and synthesised sound.

## What is real and what is invented

- **Real:** the ground (modern elevation data), and everything traced from the Ordnance Survey 25-inch maps of
  c.1892–1905: the railway alignment, stations, tunnel, bridges, river, Union Canal and main line, mill sites,
  field boundaries, woodland and about 14,000 building footprints.
- **Invented:** building heights, roofs and colours, the rolling stock details, the timetable and camera work.
  Some map features are misread by the automatic tracing (a few labels and slope hachures come through as
  buildings), and a few levels (for example the river beside Balerno station) are estimates.

## View it

```sh
npm run serve          # then open http://localhost:8765
```

Any static web server works; the page loads three.js from the jsDelivr CDN.

## Render the film to video

Needs Node 18+, ffmpeg on the PATH and a decent GPU (an Apple-silicon Mac is ideal).

```sh
npm install
npx playwright install chromium
npm run render -- --fps 30 --width 1920 --height 1080 --out balerno.mp4
```

`tools/render.js` serves this folder, opens `index.html?render` (no controls, captions kept), steps the film one
frame at a time, pipes the frames to ffmpeg (H.264), renders the synthesised soundtrack offline and muxes it in.
Use `--from` / `--to` (seconds) to render a section, and `--headed` to watch it. The film is about 13 minutes.

## Rebuild the data

The scripts in `pipeline/` produce everything in `data/`. They need Python 3 with numpy, scipy, scikit-image and
Pillow. Run from `pipeline/`:

```sh
./fetch_terrain.sh && python3 stitch.py                         # terrain tiles -> dem_full.npy
(cd nls && ./fetch_tiles.sh && python3 mos.py)                  # OS 25-inch tiles -> mosaic.png
(cd nls && python3 river_map.py && python3 canal_map.py \
        && python3 bldmap.py && python3 fields.py)              # river, canal, buildings, fields, woods
python3 prep.py                                                 # alignment, profile, bridges, terrain carving
python3 export.py                                               # data/height.png, albedo.jpg, scene.json, ...
```

The railway alignment itself is the hand-traced polyline in `pipeline/nls/trace.py` (OS map pixel coordinates).
`nls/crop.py` and `nls/chk.py` draw it over the map for checking.

## Credits

- Historic maps: Ordnance Survey 25-inch, Scotland, c.1892–1905. Reproduced with the permission of the
  [National Library of Scotland](https://maps.nls.uk/). The maps were used as a reference to trace geometry;
  no map images are included in this repository.
- Terrain: [Mapzen / AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (terrarium encoding),
  which combine several sources including SRTM.
- Built with [three.js](https://threejs.org/).
