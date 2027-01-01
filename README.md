# The Balerno Branch, c.1905

A 3D fly-over film of the Caledonian Railway's Balerno branch as it might have looked around 1905. It follows a
tank engine and short carriages from Balerno station and goods yard down the Water of Leith through Currie,
Juniper Green and Colinton, through Colinton tunnel and the Dell, under Lanark Road and the Union Canal at
Redhall, over the Slateford viaduct and into Princes Street station, where the Caledonian Hotel stands today.

It runs in the browser (three.js), with chapters, three cameras (cinematic, footplate, free) and synthesised sound.

## What is real and what is invented

- **From the maps.** The Ordnance Survey 25-inch sheets of c.1892-1905, read at 0.33 m a pixel: the railway's exact line
  (snapped to the printed rails), stations, the 150-yard tunnel, bridges, sidings and yards, the Water of Leith and its
  weirs, the Union Canal, about 2,100 building outlines near the line, field boundaries, roads, woods and trees. The rail
  level comes from the spot heights and benchmarks printed beside the line, and modern elevation data is corrected to them.
- **From written history and photographs.** The engine is a McIntosh 104 class 'Balerno tank' (1899, 4 ft 6 in wheels), its
  details taken from photographs of the preserved sister type No. 419; six four-wheeled carriages; the timber stations;
  Currie's passing loop and footbridge; Princes Street's seven platforms.
- **From village history.** The bowling greens and manse, St Margaret's (1896, placed from its later site and an Edwardian
  postcard; its plan is a guess), Kinleith's 280 ft chimney and the sixteen houses of
  old Woodhall Terrace (their plots are from modern mapping; the date of each house, and the design of the fronts and roofs,
  are guesswork).
- **Invented.** Building heights, materials and colours, roof shapes, tree species, crops, people, the timetable and the
  camera work. Farther than about 450 m from the line buildings are plain blocks, and east of the map sheet the Old and New
  Towns are filled in by rule. The automatic reading of the maps makes some mistakes.

## View it

```sh
npm install
npm run serve          # then open http://localhost:8765
```

It needs a good graphics card; the page downloads about 70 MB.

## Render the film

Needs Node 18+, ffmpeg and a strong GPU (it was made on an M4 Pro).

```sh
npm install && npx playwright install chromium
tools/film.sh preview                                    # a quick 1080p look at the whole film
tools/film.sh                                            # the 4K master
node tools/render.js --from 500 --to 520 --scale 1       # a 1080p excerpt
```

Each frame averages eight renders spread over half the frame time, which gives smooth edges and natural motion blur.

## Rebuild the data

Python 3 with numpy, scipy, scikit-image, scikit-learn, opencv-python-headless, shapely, triangle and Pillow. From `pipeline/`:

```sh
./fetch_terrain.sh && python3 stitch.py
cd nls && ./fetch_tiles.sh && python3 mos.py && mkdir -p z18 && python3 tiles18.py | xargs -P 16 -L1 curl -s -f
python3 river_map.py && python3 canal_map.py && python3 snap.py && python3 bldmap.py && cd ..
(cd nls && python3 road_map.py)                           # Lanark Road and the village roads
python3 prep.py                                          # alignment, levels, terrain
cd nls && python3 train_b.py && python3 buildings_map.py && python3 fields.py && cd ..
python3 mesh_b.py && python3 export.py && python3 hills.py   # writes data/
```

The hand-read line, levels, weirs, yards and roads are in `pipeline/nls/trace.py`; `nls/ov.py` draws the result over the map.

## Credits

- Map images reproduced with the permission of the [National Library of Scotland](https://maps.nls.uk/) (CC-BY). No map
  images are included here.
- Terrain: [Mapzen / AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/).
- Stone, slate, ground and sky photographs: [Poly Haven](https://polyhaven.com/) (CC0). Trees grown with
  [EZ-Tree](https://github.com/dgreenheck/ez-tree) (MIT). Built with [three.js](https://threejs.org/).
- Outlines of Woodhall Terrace and the line of the City Bypass (`pipeline/nls/modern.json`): ©
  [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL.
- Village history: [Juniper Green 300](https://www.junipergreencc.org.uk/jg300-1/) and the
  [Currie and District Local History Society](https://www.curriehistory.org/history-guide-map/).
- History: Wikipedia's articles on the [Balerno line](https://en.wikipedia.org/wiki/Balerno_line), its stations, and the
  [Caledonian 0-4-4 tanks](https://en.wikipedia.org/wiki/Caledonian_Railway_0-4-4T).
