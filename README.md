# The Balerno Branch, c.1905

A 3D fly-over film of the Caledonian Railway's Balerno branch as it might have looked around 1905. It follows a
tank engine and short carriages from Balerno station and goods yard down the Water of Leith through Currie,
Juniper Green and Colinton, through Colinton tunnel and the Dell, over Lanark Road and the Union Canal at
Redhall, over the Slateford viaduct and into Princes Street station, where the Caledonian Hotel stands today.

It runs in the browser (three.js), with chapters, four views (the film, the footplate, following the train, and flying anywhere) and synthesised sound.

## What is real and what is invented

- **From the maps.** The Ordnance Survey 25-inch sheets of c.1892-1905, read at 0.33 m a pixel: the railway's exact line
  (snapped to the printed rails), stations, the 150-yard tunnel, bridges, sidings and yards, the Water of Leith and its
  weirs, the Union Canal, 2,112 building outlines near the line, field boundaries, roads, woods and trees. The rail
  level comes from the spot heights and benchmarks printed beside the line, and modern elevation data is corrected to them.
  From Kates Mill to Slateford, where the old bank and the main line survive, it comes from the LiDAR survey. The branch crosses
  Lanark Road and the Union Canal on iron bridges, as the map and local histories show; their exact design is a guess.
- **From written history and photographs.** The engine is a McIntosh 104 class 'Balerno tank' (1899, 4 ft 6 in wheels), its
  details taken from photographs of the preserved sister type No. 419; six four-wheeled carriages; the timber station at Currie;
  Juniper Green station from an Edwardian postcard, and Colinton's in the same style, with its platform running on almost to the
  tunnel as in a later photograph (the tunnel's stone front is a typical design, not a copy);
  Currie's passing loop and footbridge. Princes Street Station's tracks, seven platforms and cab road follow the 1901 plan in the
  *Railway Magazine* laid over the map, its roof a 1908 photograph, and the Caledonian Hotel front photographs of 1901 and today
  (sculpture simplified). The three arches are the station's own front of 1890-93, with the hotel built on top; the plan runs the
  cab road in by the left-hand one. Trams there were hauled by cable, so there are no overhead wires.
- **From village history.** The bowling greens and manse, St Margaret's (1896, placed from its later site and an Edwardian
  postcard; its plan is a guess), Kinleith's 280 ft chimney and the sixteen houses of
  old Woodhall Terrace (their plots are from modern mapping; the date of each house, and the design of the fronts and roofs,
  are guesswork).
- **Village houses.** 430 houses, mills and outbuildings in Balerno, Currie, Juniper Green, Colinton and Slateford drawn by eye
  from the map. For about 195 that still stand, the eaves and ridge come from the 2020-21 LiDAR survey. The rest, which include
  most of old Balerno station and Slateford, are one or two storeys from records and photographs, and the mills are estimates.
  The East Currie cottages follow a postcard of about 1900, the smithy row a photograph of 1902, Slateford's terraces a postcard
  of Longstone, and Boag's Mill a photograph of about 1900.
- **Balerno village.** Main Street, Ladycroft, Balerno Bank Mill and the Bavelaw Burn come from the same map. Malleny House, its
  doocot and yews, Balerno Lodge, the church of 1884 and the school of 1877 are modelled one by one in `js/balerno.js` from their
  listing descriptions, the council's conservation area appraisal and the LiDAR survey. The front of Malleny
  follows archive photographs, including its staff in about 1900. The rows round Main Street and the mill's roofs and chimney
  follow aerial photographs of 1933 (Britain from Above), and the station an Edwardian postcard. The school's details and the
  plain shop fronts are guesses.
- **Invented.** Other building heights, materials and colours, roof shapes, tree species, crops, people, the timetable and the
  camera work. Farther than about 450 m from the line buildings are plain blocks, and east of the map sheet the Old and New
  Towns are filled in by rule. The automatic reading of the maps makes some mistakes.

## How it was made

The film is code: a three.js scene generated from the maps, with no hand-built 3D model files.

1. **Read the maps.** About 2,800 zoom-18 map tiles cover the line. Scripts pick out buildings, water, roads, woods and field
   edges; the railway is snapped to its printed rails. Roads, weirs and yards were traced by hand from the map, and wrongly
   read shapes (lettering, hedgerow trees) were taken out after checking.
2. **Build the ground.** Modern elevation data is corrected to the heights printed on the map.
3. **Build the scene.** Outlines become walls, pitched roofs and chimneys. The engine and buildings with a known look are
   modelled in code from photographs, a postcard and written local history.
4. **Render.** 13,215 frames at 3840x2160, each averaged from eight exposures (105,720 renders). The film is split at camera
   cuts into seven parts, rendered one after another on the GPU of an M4 Pro MacBook Pro in about 55 minutes, then joined
   without re-encoding. The sound is synthesised in code too.

| In the scene | |
|---|---|
| Railway in the film | 12.6 km |
| Detailed buildings near the line | 2,112 |
| Simpler buildings farther off | 7,513 (about 5,400 of them filled in by rule, east of the map sheet) |
| Trees | about 52,000 |
| Bushes and hedge plants | about 250,000 |
| Weirs on the Water of Leith | 15 |
| Camera shots | 26 |

Spotted a mistake? Please open an issue; corrections will go into later versions.

## View it

```sh
npm install
npm run serve          # then open http://localhost:8765
python3 tools/web.py   # makes web/, a packed copy (about 24 MB to load, 18 MB on a phone) for any static web host
node tools/perf.js     # how fast the live page draws, place by place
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
(cd nls && python3 lidar.py ../lidar && python3 heights.py ../lidar)   # eaves and ridges; or keep the houses.json in the repository
python3 mesh_b.py && python3 export.py && python3 hills.py   # writes data/
```

The hand-read line, levels, weirs, yards and roads are in `pipeline/nls/trace.py`; `nls/ov.py` draws the result over the map.

## Credits

- Map images reproduced with the permission of the [National Library of Scotland](https://maps.nls.uk/) (CC-BY). No map
  images are included here.
- Heights of surviving houses: LiDAR for Scotland Phase 5, Crown copyright Scottish Government, SEPA and Fugro (2021),
  [Open Government Licence v3](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
- Terrain: [Mapzen / AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/).
- Stone, slate, ground and sky photographs: [Poly Haven](https://polyhaven.com/) (CC0). Trees grown with
  [EZ-Tree](https://github.com/dgreenheck/ez-tree) (MIT). Built with [three.js](https://threejs.org/).
- Outlines of Woodhall Terrace and the line of the City Bypass (`pipeline/nls/modern.json`): ©
  [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL.
- Village history: [Juniper Green 300](https://www.junipergreencc.org.uk/jg300-1/) and the
  [Currie and District Local History Society](https://www.curriehistory.org/history-guide-map/).
- History: Wikipedia's articles on the [Balerno line](https://en.wikipedia.org/wiki/Balerno_line), its stations, and the
  [Caledonian 0-4-4 tanks](https://en.wikipedia.org/wiki/Caledonian_Railway_0-4-4T).
