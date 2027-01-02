import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { patchShaders, makeSky, Sunlight, Film, SUN, SUN0, skyTurn, ATMO } from './film.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Tourer } from './roads.js';
import { W, initHeights, getH, carveMouths, Terrain, makeWater, Trees, makeBuildings, readBin, SURF, makeHills } from './world.js';
import { Path, buildRailway } from './rail.js';
import { buildTank, buildCoach, buildWagon, buildExpress, buildTender, parkWagons, Train, Smoke } from './trains.js';
import { Sound } from './audio.js';
import { makeTags } from './landmarks.js';
import { Live, Fly, Quality } from './live.js';

{
const $ = (id) => document.getElementById(id);
const status = $('status'), barI = document.querySelector('#bar i');
let received = 0;
const LIGHT = !!window.LIGHT, SMALL = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900;   // LIGHT: the packed copy made by tools/web.py
const TOTAL_GUESS = LIGHT ? (SMALL ? 17e6 : 23.6e6) : 33e6;
const tick = () => { barI.style.width = Math.min(98, received / TOTAL_GUESS * 100) + '%'; status.textContent = `Loading the valley… ${(received / 1e6).toFixed(1)} MB`; };
async function fetchBytes(url) {
  const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status);
  const rd = r.body.getReader(), chunks = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; chunks.push(value); n += value.length; received += value.length; tick(); }
  const out = new Uint8Array(n); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  if (out[0] === 31 && out[1] === 139) return new Uint8Array(await new Response(new Blob([out]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  return out;
}
const asJSON = (b) => JSON.parse(new TextDecoder().decode(b));
async function asImage(b, type) { const o = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }; return await createImageBitmap(new Blob([b], { type }), LIGHT && SMALL ? { ...o, resizeWidth: 2304, resizeHeight: 1792, resizeQuality: 'high' } : o); }
// the packed files: see tools/web.py
function unpackHeights(b) {
  const [w, h] = new Uint32Array(b.slice(0, 8).buffer), n = w * h, v = new Uint16Array(n);
  for (let j = 0, i = 0; j < h; j++) for (let x = 0; x < w; x++, i++) { const z = b[8 + i] * 256 + b[8 + n + i], d = (z >> 1) ^ -(z & 1); v[i] = d + (x ? v[i - 1] : 0) + (x && j ? v[i - w] - v[i - w - 1] : 0); }
  return { width: w, height: h, v };
}
function unpackTrees(b) {
  const n = new Uint32Array(b.slice(4, 8).buffer)[0], lo = new Float32Array(b.slice(8, 16).buffer), out = new Float32Array(n * 4), q = (k, i) => b[16 + k * n + i];
  for (let i = 0; i < n; i++) { for (const a of [0, 1]) out[i * 4 + a] = lo[a] + (q(a * 3, i) * 256 + q(a * 3 + 1, i) * 65536 + q(a * 3 + 2, i)) / 8; out[i * 4 + 2] = q(6, i) / 10; out[i * 4 + 3] = q(7, i); } return out;
}

const Q = new URLSearchParams(location.search), RENDER = Q.has('render');
async function boot() {
  const [hB, aB, pB, sB, tB, bB, fB, lB] = await Promise.all([LIGHT ? 'data/height.bin' : 'data/height.png', LIGHT ? 'data/albedo.webp' : 'data/albedo.jpg', LIGHT ? 'data/splat.webp' : 'data/splat.png', 'data/scene.json', 'data/trees.bin', 'data/buildings.bin', 'data/far.json', 'data/hills.bin'].map(fetchBytes));
  const TL = new THREE.TextureLoader(), means = await (await fetch('assets/tex/means.json')).json(), kinds = await (await fetch('assets/trees/trees.json')).json();
  const T = async (u, srgb) => { const blob = URL.createObjectURL(new Blob([await fetchBytes(u)], { type: u.endsWith('.webp') ? 'image/webp' : 'image/jpeg' })), t = await TL.loadAsync(blob); URL.revokeObjectURL(blob); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
  await Promise.all(Object.keys(means).map(async k => { const [c, n] = await Promise.all([T(`assets/tex/${k}_c.${LIGHT ? 'webp' : 'jpg'}`), T(`assets/tex/${k}_n.${LIGHT ? 'webp' : 'jpg'}`)]); SURF[k] = { c, n, mean: { value: 0 } }; SURF[k].mean = new THREE.Vector3(...means[k]); }));
  await Promise.all(Object.keys(kinds).map(async k => { const [c, n] = await Promise.all([T(`assets/${LIGHT && SMALL ? 'small' : 'trees'}/${k}_c.webp`), T(`assets/${LIGHT && SMALL ? 'small' : 'trees'}/${k}_n.webp`)]); c.wrapS = c.wrapT = n.wrapS = n.wrapT = THREE.ClampToEdgeWrapping; Object.assign(kinds[k], { c, n }); }));
  let hdr; if (LIGHT) { hdr = await T('assets/sky.webp'); hdr.generateMipmaps = false; hdr.userData = { packed: true }; } else hdr = await new RGBELoader().setDataType(THREE.HalfFloatType).loadAsync('assets/sky.hdr'); await document.fonts.ready;
  status.textContent = 'Building the world…'; barI.style.width = '99%'; await new Promise(r => setTimeout(r, 30));
  const D = asJSON(sB), himg = LIGHT ? unpackHeights(hB) : await asImage(hB, 'image/png'), aimg = await asImage(aB, LIGHT ? 'image/webp' : 'image/jpeg'), pimg = await asImage(pB, LIGHT ? 'image/webp' : 'image/png');
  initHeights(himg, D);
  start(D, aimg, pimg, LIGHT ? unpackTrees(tB) : new Float32Array(tB.slice().buffer), readBin(bB), asJSON(fB), kinds, hdr, lB.slice().buffer);
}

function start(D, aimg, pimg, treesL, bld, far, kinds, hdr, hills) {
  { const tp = [], T = D.tunnel, n = 12; for (let k = 0; k <= n; k++) { const ss = T[0] + (T[1] - T[0]) * k / n, i = Math.min(D.track.length - 2, Math.floor(ss / 4)), f = ss / 4 - i, a = D.track[i], b = D.track[i + 1]; tp.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, Math.min(1, Math.min(k, n - k) / 2)]); } patchShaders(tp); }
  const canvas = $('view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: RENDER });
  renderer.setPixelRatio(RENDER ? +(Q.get('scale') || 1) : Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.5, 30000);

  // ---- a real sky, its sun in the west-south-west; the same sky lights the shadows and shows in windows and water
  const sky = makeSky(hdr); const pm = new THREE.PMREMGenerator(renderer), skyScene = new THREE.Scene(); skyScene.add(sky); const env = pm.fromScene(skyScene, 0.01, 0.1, 1000).texture; scene.add(sky);
  // the last scene is an early summer morning, when the sun reaches the north-facing station front
  const DAWN = new THREE.Vector3(Math.sin(1.33) * Math.cos(0.5), Math.sin(0.5), -Math.cos(1.33) * Math.cos(0.5)), lightAt = (v) => { SUN.copy(v); sky.material.uniforms.uRot.value = skyTurn(); };
  lightAt(DAWN); const envDawn = pm.fromScene(skyScene, 0.01, 0.1, 1000).texture; lightAt(SUN0); scene.add(sky); let dawn = false;
  scene.environment = env;
  scene.fog = new THREE.FogExp2(ATMO.uHaze.value.clone(), 0.000105);
  const sun = new Sunlight(scene, RENDER ? 6144 : 4096);
  const hemi = new THREE.HemisphereLight(0xbfd4f0, 0x8a7f58, 0.8); scene.add(hemi);
  const film = new Film(renderer, scene, camera, { samples: RENDER ? 0 : 4 });

  // ---- world
  const albedo = new THREE.Texture(aimg), splat = new THREE.Texture(pimg); albedo.needsUpdate = splat.needsUpdate = true;
  makeHills(scene, hills);
  const water = makeWater(scene, D, env);
  const path = new Path(D.track, D.track_step);
  const mouth0 = D.tunnel[0] + 6, mouth1 = D.tunnel[1] - 6; carveMouths(path, [{ s: mouth0, dir: 1, platform: true }, { s: mouth1, dir: -1 }]);
  const terrain = new Terrain(scene, albedo, splat, SURF, renderer, Array.from({ length: 33 }, (_, k) => { const p = path.at(mouth0 + (mouth1 - mouth0) * k / 32, 0, {}); return [p.x, p.y, p.z]; }));
  const rail = buildRailway(scene, D, path, renderer, bld);
  makeBuildings(scene, bld, far);
  const smoke = new Smoke(scene, 7000);
  const sound = new Sound();

  // ---- trains
  const loco = buildTank('104');                 // McIntosh's 104 class 'Balerno tank' of 1899, 4 ft 6 in wheels
  const consist = [loco, buildCoach('brake'), buildCoach('third'), buildCoach('compo'), buildCoach('third'), buildCoach('third'), buildCoach('brake')];   // six four-wheelers made the usual set
  const train = new Train(scene, path, consist);
  const ST = Object.fromEntries(D.stations.map(s => [s.name, s]));
  // goods stock: Balerno yard and the sidings
  const wk = [['C R', '#5c5f61'], ['COAL', '#5a2a22'], ['C R', '#5c5f61', true], ['N B R', '#6d6a60'], ['KINLEITH', '#4a4f3c'], ['C R', '#4f3a2c', true]].map(a => buildWagon(...a)), yp = rail.yard, spots = [];
  const rake = (path, s0, s1, off, seed, gap = 0.12) => { let k = seed, s = s0; while (s < s1 - 3) { const v = Math.abs(Math.sin(k++ * 57.3 + seed)); if (v < gap) { s += 14 + 30 * v; continue; } spots.push({ path, s: s + 3, off, k: Math.floor(v * 599) % wk.length }); s += 6.2; } };
  rake(yp, 100, yp.len - 16, 4.5, 3); rake(yp, 130, yp.len - 32, 9, 8); rake(yp, 95, yp.len * 0.55, -4.5, 12, 0.3);
  for (const kind of ['coal', 'goods']) rail.depot.forEach((p, k) => { if (p.kind === kind) rake(p, p.park, p.len - 6, 0, 20 + k * 7, k % 3 ? 0.14 : 0.4); });
  parkWagons(scene, wk, spots);
  // carriages in the sidings beside the depot and the station
  { const cs = ['third', 'compo', 'brake', 'first'].map(k => buildCoach(k, true)), sp = []; let n = 0; rail.depot.filter(p => p.kind === 'coach').forEach((p, k) => { const m = [7, 5, 8, 4, 7, 6, 3][k]; for (let i = 0; i < m; i++) { const s = p.len - 9 - i * 14.9; if (s > p.park + 8) sp.push({ path: p, s, off: 0, k: n++ % 4 }); } }); parkWagons(scene, cs, sp); }
  // stabled stock at Princes Street
  const ENDS = rail.ENDS, R_ = rail.road, set = (k, l) => new Train(scene, path, l, { off: R_[k].off }).place(R_[k].s1 - 1.5, 0), coach = (a) => a.map(k => buildCoach(k, true));
  set('b1l', coach(['third', 'first', 'third', 'brake'])); set('b3l', coach(['brake', 'compo', 'third', 'third', 'brake'])); set('p1', [buildCoach('brake'), buildCoach('third'), buildCoach('third'), buildCoach('compo'), buildCoach('brake')]); set('bay', coach(['third', 'brake']));
  new Train(scene, path, [buildTank('419')], { off: R_.b3r.off }).place(R_.b3r.s1 - 50, 0);
  rail.carriage.forEach((c, k) => { if (k % 5 !== 3) new Train(scene, path, coach(['brake', 'third', 'compo', 'third', 'first', 'brake'].slice(k % 3)), { off: c.off }).place(c.s1 - 3, 0); });
  // westbound express on the other main-line track
  const ex = buildExpress('766');
  const express = new Train(scene, path, [ex, buildTender(), ...['brake', 'third', 'first', 'compo', 'third', 'brake'].map(k => buildCoach(k, true))], { dir: -1, off: 3.65 });

  // ---- timetable: speed limit along the line, braking curves, then integrate
  const J = D.junction, TUN = D.tunnel, L = path.len;
  const sStart = ST['Balerno'].s + ST['Balerno'].len / 2 - 6;
  const sStop = ENDS - 13;
  const N = Math.ceil(L) + 2, vlim = new Float32Array(N);
  const zone = (s, c, half, v, cur) => Math.abs(s - c) < half ? Math.min(cur, v) : cur;
  for (let s = 0; s < N; s++) {
    let v = s < J ? 18 : 23;
    for (const n of ['Currie', 'Juniper Green', 'Colinton']) v = zone(s, ST[n].s, 170, 11, v);
    for (const c of [ST['Slateford'].s, ST['Merchiston'].s, 11232]) v = zone(s, c, 160, 15, v);   // and for the junctions at Dalry
    v = zone(s, (TUN[0] + TUN[1]) / 2, 170, 13, v);
    v = zone(s, J, 120, 12, v);
    if (s > sStop) v = 0;
    vlim[s] = v;
  }
  const DEC = 0.42, ACC = 0.5;
  for (let s = N - 2; s >= 0; s--) vlim[s] = Math.min(vlim[s], Math.sqrt(vlim[s + 1] ** 2 + 2 * DEC));
  const DT = 0.1, tab = [];   // [t, s, v]
  const WAIT = 9;
  let t = 0, s = sStart, v = 0;
  while (t < WAIT) { tab.push([t, s, 0]); t += DT; }
  while (s < sStop - 0.05 && t < 2000) {
    const lim = vlim[Math.min(N - 1, Math.floor(s))];
    v = Math.min(lim, v + ACC * DT); if (lim < 0.3 && s > sStop - 6) v = Math.max(0.25, v);
    s += v * DT; t += DT; tab.push([t, s, v]);
  }
  const tArrive = t;
  const SIMEND = tArrive + 60;
  while (t < SIMEND) { tab.push([t, s, 0]); t += DT; }
  const stateAt = (tt) => { const k = Math.max(0, Math.min(tab.length - 2, Math.floor(tt / DT))), f = (tt - tab[k][0]) / DT; return [tab[k][1] + (tab[k + 1][1] - tab[k][1]) * f, tab[k][2] + (tab[k + 1][2] - tab[k][2]) * f]; };
  const timeAt = (ss) => { for (const r of tab) if (r[1] >= ss) return r[0]; return tArrive; };
  const tMeet = timeAt(ST['Merchiston'].s + 250), sMeet = ST['Merchiston'].s + 250, vEx = 24;

  // ---- camera shots
  const P = (ss, off = 0) => path.at(ss, off, {});
  const V = (o, dy = 0) => new THREE.Vector3(o.x, o.y + dy, o.z);
  const cur = { s: sStart, v: 0 }, head = () => cur.s;
  const rotAround = (o, ang, dist) => { const c = Math.cos(ang), sn = Math.sin(ang); return new THREE.Vector3(o.x + (o.tx * c - o.rx * sn) * dist, o.y, o.z + (o.tz * c - o.rz * sn) * dist); };
  const riverPt = (() => { const R = D.river; return (x, z) => { let b = R[0], bd = 1e18; for (const r of R) { const d = (r[0] - x) ** 2 + (r[2] - z) ** 2; if (d < bd) { bd = d; b = r; } } return b; }; })();
  const via = D.bridges.find(b => b.s1 - b.s0 > 200) || D.bridges[D.bridges.length - 1];
  const viaMidS = (via.s0 + via.s1) / 2, viaMid = P(viaMidS);
  const viaRiver = riverPt(viaMid.x, viaMid.z);
  const at = (ss, off, dy, low = 2) => { const o = P(ss, off); return new THREE.Vector3(o.x, Math.max(getH(o.x, o.z) + low, o.y + dy), o.z); };
  const slatefordCam = at((via.s0 + via.s1) / 2 + 58, -64, 5, 6);          // north-west side, over the river: the sun is on this face
  const exitPortal = P(TUN[1] - 6);
  const portalCam = (() => { const o = P(TUN[1] + 42, -7); return new THREE.Vector3(o.x, getH(o.x, o.z) + 2.6, o.z); })();
  const hotel = rail.hotel, castle = rail.castle;
  const L3 = THREE.MathUtils.lerp, CU = ST['Currie'].s, JG = ST['Juniper Green'].s, CO = ST['Colinton'].s, ME = ST['Merchiston'].s, HB = D.road_bridges.find(b => b.name === 'Harrison Road').s, look = (d, dy = 2) => V(P(head() + d), dy);
  const mi = (ss) => { const q = Math.round((ss - sStart) / 1609.34 * 4) / 4, w = Math.floor(q), f = ['', '¼', '½', '¾'][Math.round((q - w) * 4)]; return `Mile ${w || ''}${f}` || 'Mile 0'; };
  // The film is cut around places rather than the journey. Each shot starts with the engine at a chosen point (s, or a map
  // position `m`) and runs for d seconds; the time between shots is left out. Map positions are in the units of pipeline/nls.
  const mw = (x, y) => [(x / 4 + 192 - D.w / 2) * D.mpp, (y / 4 + 128 - D.h / 2) * D.mpp], X = (x, y, h) => { const [a, b] = mw(x, y); return new THREE.Vector3(a, h > 900 ? h - 1000 : getH(a, b) + h, b); };       // h above the ground, or 1000 + metres above the sea
  const sAt = (x, y) => { const [a, b] = mw(x, y); let bd = 1e18, bs = 0; for (let q = 0; q < L; q += 4) { const p = P(q), d = (p.x - a) ** 2 + (p.z - b) ** 2; if (d < bd) { bd = d; bs = q; } } return bs; };
  const go_ = (a, b, c, e) => { const A = X(...a), B = X(...b), C = X(...c), E_ = X(...(e || c)); return (u) => { const k = u * u * (3 - 2 * u) * 0.6 + u * 0.4; return [A.clone().lerp(B, k), C.clone().lerp(E_, k)]; }; };   // a slow move between two camera positions
  const LR = [1440, 5516, 2, 'Lanark Road', ''];
  // a flight through several points, given along the line: [distance, metres to the platform side, height above the rails]
  const fly = (pos, tgt) => { const c = (l) => new THREE.CatmullRomCurve3(l.map(([ss, off, h]) => V(P(ss, off), h)), false, 'centripetal'), A = c(pos), B = c(tgt); return (v) => { const u = Math.min(1, Math.max(0, v)), k = u * u * (3 - 2 * u) * 0.5 + u * 0.5; return [A.getPoint(k), B.getPoint(k)]; }; };
  // the same over map positions, at an even speed
  const along = (pos, tgt) => { const c = (l) => new THREE.CatmullRomCurve3(l.map(p => X(...p)), false, 'centripetal'), A = c(pos), B = c(tgt); return (v) => { const u = Math.min(1, Math.max(0, v)), k = u * u * (3 - 2 * u) * 0.45 + u * 0.55; return [A.getPointAt(k), B.getPointAt(k)]; }; };
  const shots = [
    { sim: -90, d: 14, name: 'Balerno', fn: go_([1218, 5812, 62], [1258, 5862, 24], [1300, 5925, 2], [1322, 5940, 2]), tags: [[1374, 6117, 40, 'Balerno Bank Mill', 'paper'], [1287, 5880, 16, 'School', 'built 1877'], [1240, 5902, 12, 'Balerno Church', 'built 1884']], tagAt: 7.8,
      cap: ['Summer 1905', 'Balerno', 'Paper mills made the village. Its shops, inns and houses followed the curve of Main Street up the hill.'] },
    { sim: -72, d: 4.5, fn: go_([1313, 5916.5, 4.8], [1321, 5927, 3.8], [1329, 5941, 3.6], [1332.5, 5949, 4.2]), tags: [[1331, 5946, 8.5, 'Main Street', '']], tagAt: 0.4 },
    { sim: -60, d: 10, fn: go_([1464, 5893, 15], [1448, 5880, 4.6], [1430, 5864, 3], [1427, 5864, 4.5]), tags: [[1439, 5882, 7, 'Doocot', '915 nest boxes']],
      cap: ['Balerno', 'Malleny House', 'An early 18th-century house with a bow-ended wing of about 1820. Of the twelve great yews beside it, four are left.'] },
    { sim: -45, d: 8, fn: go_([1028, 5988, 13], [1016, 5998.5, 4.2], [1001, 6011, 3], [1000.5, 6011.5, 3.8]), tags: [],
      cap: ['Balerno', 'Balerno Lodge', 'A sandstone villa on Johnsburn Road, its wooded grounds running down to the Water of Leith.'] },
    { sim: -30, d: 15.5, fn: along([[1276, 5903, 24], [1260, 5877, 21], [1267, 5815, 19], [1283, 5748, 18], [1307, 5672, 19], [1337, 5602, 20], [1364, 5545, 17], [1388, 5515, 13]], [[1262, 5860, 4], [1268, 5808, 3], [1283, 5748, 2], [1307, 5675, 2], [1342, 5590, 3], [1392, 5524, 3], [1425, 5496, 2], [1434, 5493, 1]]), tags: [[1279, 5761, 4, 'Balerno Bridge', 'over the Water of Leith'], [1424, 5488, 8, 'Balerno Station', '']],
      cap: ['Balerno', 'Down to the station', 'Passengers walked or drove down Bridge Road, over the river and past the goods yard to Lanark Road.'] },
    { sim: -9, d: 13, fn: fly([[715, -34, 36], [775, -10, 24], [832, 2.5, 12.5], [866, 3.5, 7.5], [889, 4.6, 4.3]], [[850, 4, 2], [872, 4, 2], [896, 1.5, 2], [914, 0.5, 2.6]]), tags: [],
      cap: ['Balerno', 'The station', 'The Edinburgh train waits at the platform. The branch opened in 1874 to serve the mills along the Water of Leith, and passengers soon followed.'] },
    { sim: 4, d: 21, fn: go_([1318, 5610, 62], [1392, 5566, 17], [1408, 5462, 4], [1480, 5508, 2]), tags: [[1424, 5488, 9, 'Balerno Station', ''], [1390, 5433, 12, 'To Ravelrig', 'goods trains ran on to the main line'], [1560, 5513, 3, 'Lanark Road', '']], tagAt: 1.2,
      cap: ['Balerno', 'Under way', 'Lanark Road climbs over the line at the end of the platform, with the goods yard on the far side.'] },
    { m: [1560, 5536], d: 11, fn: go_([1520, 5578, 30], [1560, 5566, 19], [1630, 5500, 3]), tags: [[1603, 5503, 13, 'Newmills', 'corn mill']] },
    { m: [2101, 5320], d: 10, fn: go_([2066, 5306, 40], [2112, 5296, 30], [2200, 5206, 4]), tags: [[2203, 5216, 16, 'Balerno Mill', '']] },
    { m: [2340, 5226], d: 11, name: 'Currie', fn: go_([2352, 5238, 24], [2378, 5214, 13], [2446, 5166, 2]), tags: [[2434, 5165, 3, 'Currie Bowling Green', 'the club still plays here']],
      cap: ['Mile 1', 'Coming into Currie', 'The green by the river is marked on the old Ordnance Survey map, and the bowling club is there to this day.'] },
    { m: [2600, 5064], d: 14, fn: go_([2622, 5088, 44], [2648, 5066, 30], [2664, 4962, 4]), tags: [[2621, 4929, 14, 'Currie School', 'opened 1903 · now the library'], [2694, 4900, 14, 'Riccarton Arms', 'an inn then, and an inn now'], [2672, 5010, 5, 'Currie Station', '']],
      cap: ['Currie', 'Station, school and inn', 'The railway kept to the south bank of the river, with the village above it on the other side.'] },
    { m: [2694, 4988], d: 16, fn: go_([2708, 4912, 24], [2734, 4942, 62], [2748, 4998, 3], [2822, 5230, 20]), tags: [[2763, 5021, 15, 'Currie Kirk', ''], [2739, 4949, 3, 'Currie Bridge', ''], [2852, 5210, 5, 'Kirk Brae', ''], [3235, 8271, 1500, 'The Pentland Hills', '']],
      cap: ['Currie', 'The road to the kirk', 'From Lanark Road down to the old bridge, under the railway, round the kirk and up Kirk Brae to the hills.'] },
    { m: [2900, 4905], d: 8, clear: [[2796, 4900, 14], [2822, 4880, 18], [2850, 4872, 22], [2885, 4860, 24], [2925, 4848, 24], [2975, 4838, 24]], fn: go_([2768, 4898.6, 4.4], [2778, 4896.6, 3.2], [2816, 4886, 2.4]), tags: [],
      cap: ['Currie', 'East Currie cottages', 'Rebuilt from a postcard of about 1900: low cottages with wooden porches, a whitewashed row opposite, and Kinleith’s chimney beyond.'] },
    { m: [3060, 4856], d: 13, name: 'Kinleith', fn: go_([3020, 4900, 58], [3076, 4868, 36], [3215, 4792, 26]), tags: [[3222, 4800, 86, 'Kinleith Paper Mill', 'its 280 ft chimney was built in 1878']],
      cap: ['The biggest mill on the river', 'Kinleith', 'Paper was made here from 1792, and the branch ran right past the doors.'] },
    { m: [3495, 4597], d: 12, fn: go_([3478, 4612, 34], [3522, 4588, 21], [3640, 4484, 6]), tags: [[3660, 4500, 14, 'Woodhall Mill', 'paper'], [3672, 4410, 26, 'Kinleith Arms', 'known today as the Kinleith Mill']] },
    { m: [3930, 4322], d: 11, name: 'Juniper Green', fn: go_([3914, 4257.5, 8], [3946, 4234.5, 5], [3992, 4202, 2.5]), tags: [[3995, 4175, 19, 'Free Church', 'now the parish church']],
      cap: ['Juniper Green', 'Villas and front gardens', 'An 1880s gazetteer called the village “a favourite summer retreat of families from Edinburgh”. The station was a short walk away.'] },
    { m: [3872, 4358], d: 11, fn: go_([3866, 4282, 8.5], [3878, 4274.5, 5], [3899, 4284, 5.5]), tags: [],
      cap: ['Juniper Green', 'St Margaret’s Church', 'Red sandstone, completed in 1896 between Lanark Road and the station. It was taken down in the 1970s to make way for sheltered housing, St Margaret’s Court, but its hall survives.'] },
    { m: [3850, 4372], d: 11, fn: go_([3836, 4398, 18], [3868, 4384, 11], [3925, 4318, 3]), tags: [[3886, 4351, 7, 'Juniper Green Station', ''], [3898, 4282, 21, 'St Margaret’s', '']] },
    { m: [3870, 4362], d: 10, clear: [[3852, 4150, 26], [3836, 4152, 22], [3866, 4142, 24]], fn: go_([3866, 4160, 9], [3842, 4160, 6], [3838, 4127, 6], [3830, 4132, 6]), tags: [[3833, 4129, 13, 'Woodhall Terrace', '']],
      cap: ['Juniper Green', 'Woodhall Terrace', 'New villas for a growing village, with flat roofs railed in wrought iron. The rest of the street was still open field.'] },
    { m: [3920, 4330], d: 10, fn: go_([3788, 4098, 20], [3818, 4098, 15.5], [3900, 4215, -4]), tags: [[3898, 4282, 18, 'St Margaret’s', '']] },
    { m: [4150, 4220], d: 16, fn: go_([4120, 4158, 46], [4172, 4096, 21], [4232, 4026, 2], [4240, 4030, 0]), tags: [[4226, 4019, 22, 'Juniper Green Bowling Club', 'opened 1888 · now the City Bypass'], [4188, 4028, 5, 'The Manse', ''], [4254, 4081, 5, 'The branch', '60 ft below the road']],
      cap: ['Juniper Green', 'The bowling green', 'Level with Lanark Road, beside the manse, until a compulsory purchase order in 1977. The City Bypass now cuts through this spot.'] },
    { m: [4262, 4076], d: 11, fn: go_([4262, 4112, 34], [4288, 4096, 22], [4326, 4014, 6]), tags: [[4322, 3998, 10, 'Curriemuirend Inn', 'known today as Tanners']] },
    { m: [4790, 4092], d: 13, fn: go_([4782, 4074, 40], [4812, 4078, 27], [4880, 4140, 3]), tags: [[4880, 4146, 16, 'West Mills', 'later the Scott’s Porage Oats mill']],
      cap: ['Colinton', 'West Mills', 'Corn and paper mills in 1905, with a siding of their own across the river. Scott’s took them over in 1909 and stayed until the 1970s.'] },
    { m: [4870, 4093], d: 14, name: 'Colinton', fn: go_([4884, 4112, 40], [4920, 4076, 19], [4984, 3992, 3]), tags: [[4985, 4041, 13, 'Spylaw House', ''], [5022, 3934, 9, 'Colinton Station', ''], [4930, 3990, 4, 'Gillespie Road', '']],
      cap: [mi(ST['Colinton'].s), 'Colinton', 'The station lay below the village beside Spylaw Park. The engines were a special small-wheeled class, the ‘Balerno tanks’ or ‘Threepenny Bits’.'] },
    { s: TUN[0] - 50, d: 8, tunnel: true, fn: (u) => [V(P(TUN[0] - 30 + 4 * u, -3.4), 2.9), V(P(TUN[0] + 6, -0.4), 3.1)], cap: ['Into the dark', 'Colinton tunnel', 'A curving bore 150 yards long, now on the Water of Leith Walkway and painted with Stevenson’s “From a Railway Carriage”.'] },
    { s: TUN[0] - 12, d: 13, tunnel: true, fn: () => { const b = P(head() - 15.5); return [V(b, 4.85), V(P(head() + 30), 3.0)]; } },
    { s: TUN[1] + 30, d: 11, name: 'The Dell', fn: go_([5090, 3800, 40], [5104, 3796, 27], [5190, 3868, 4]), tags: [[5180, 3860, 20, 'Colinton Parish Church', ''], [5212, 3893, 30, 'Spylaw Mill', '']] },
    { m: [4976, 3530], d: 11, fn: go_([4930, 3490, 36], [4950, 3452, 27], [5080, 3400, 4]), tags: [[5112, 3400, 14, 'Kates Mill', 'paper']], cap: ['Colinton Dell', 'Through the gorge', 'The old trackbed is now the riverside walk.'] },
    { m: [5190, 3077], d: 14, name: 'Slateford', fn: go_([5088, 3070, 30], [5106, 3030, 17], [5146, 2946, 3]), tags: [[5150, 2925, 9, 'Union Canal', 'under the railway']],
      cap: ['Redhall', 'Over the road, over the canal', 'Iron bridges on a high bank carry the branch over Lanark Road and then the Union Canal, to join the main line.'] },
    { s: via.s0 - 30, d: 14, fn: (u) => [slatefordCam.clone(), new THREE.Vector3().lerpVectors(V(viaMid, 0), V(P(head() - 20), 0), 0.12 + 0.4 * u)], tags: [[5470, 2643, 9, 'Railway viaduct', ''], [5492, 2663, 20, 'Slateford Aqueduct', 'opened 1822']],
      cap: ['Slateford', 'Viaduct and aqueduct', 'Railway and canal cross the Water of Leith side by side. Both are still in use.'] },
    { m: [6500, 1668], d: 12, name: 'Edinburgh', fn: go_([6440, 1716, 50], [6462, 1690, 38], [6545, 1560, 12]), tags: [[6515, 1564, 42, 'St Michael’s Church', ''], [6600, 1462, 10, 'Caledonian Brewery', '']],
      cap: ['West Edinburgh', 'Slateford Road', 'Tenements, breweries and the tower of St Michael’s, with the Castle ahead.'] },
    { m: [7030, 1064], d: 11, fn: go_([6990, 1066, 58], [7020, 1036, 46], [7128, 830, 14]), tags: [[7040, 590, 86, 'St Mary’s Cathedral', '']] },
    { s: ENDS - 120, d: 24, name: 'Princes Street', fn: () => { const f = P(head() - 13); return [V(P(head() + 11, 4.0), 2.9), V(f, 2.5)]; }, cap: ['Journey’s end', 'Princes Street Station', 'The Caledonian Railway’s Edinburgh terminus, with seven platforms and a cab road between them.'] },
    { sim: tArrive + 4, d: 36, dawn: true, name: 'The West End', clear: [[7400, 440, 30], [7464, 422, 32], [7436, 431, 20], [7448, 424, 20], [7368, 458, 30], [7500, 420, 20], [7480, 428, 16]], fn: (u) => { const v = Math.min(1, u / 0.62), e = v * v * (3 - 2 * v), a = X(L3(7484, 7474, e), L3(430.5, 437, e), L3(3.4, 2.5, e)), q = Math.min(1, Math.max(0, (u - 0.1) / 0.34)), g = q * q * (3 - 2 * q), b = X(7436, 437.5, 7).lerp(rail.caley.front(3.5, 0, L3(14, 17.5, e)), g); return [a, b]; }, tags: [], cap: ['The West End, 1905', 'Princes Street Station', 'The three arches were the station’s own entrance of the 1890s: cabs on the left, people on foot through the others. The Caledonian Hotel was built on top and opened in 1903.', 'right'] },
  ];
  let END = 0; shots.forEach(q => { q.sim0 = q.sim ?? timeAt(q.s ?? sAt(...q.m)); q.t0 = END; END += q.d; q.t1 = END; q.cut = true; });
  const shotAt = (tt) => Math.max(0, shots.findLastIndex(q => q.t0 <= tt + 1e-6)), simOf = (tt, k = shotAt(tt)) => shots[k].sim0 + tt - shots[k].t0;
  const tagList = [], tagShot = []; shots.forEach((q, k) => (q.tags || []).forEach(([x, y, h, n, sub]) => { const p = X(x, y, h); tagList.push([p.x, p.y, p.z, n, sub]); tagShot.push(k); })); const tags = makeTags(scene, tagList);
  // keep the camera's own path clear: fell anything within a few metres of the lens or right in front of it
  const clearings = [], cl = {}; for (let f = 0; f <= 1; f += 0.1) for (const w of [-90, -45, 0, 45]) { const m = P(viaMidS + w); clearings.push([slatefordCam.x + (m.x - slatefordCam.x) * f, slatefordCam.z + (m.z - slatefordCam.z) * f, 13 + 5 * f]); } for (let tt = 0; tt < END; tt += 0.8) { const k = shotAt(tt), q = shots[k]; [cur.s] = stateAt(simOf(tt, k)); const [a, b] = q.fn((tt - q.t0) / Math.max(0.01, q.t1 - q.t0)), d = b.clone().sub(a), l = d.length(); if (a.y - getH(a.x, a.z) > 45) continue;
    for (let f = 0; f <= Math.min(l * 0.9, 190); f += 9) { const p = a.clone().addScaledVector(d, f / l); if (p.y - getH(p.x, p.z) > 26) continue; const key = `${Math.round(p.x / 5)},${Math.round(p.z / 5)}`; if (!cl[key]) { cl[key] = 1; clearings.push([p.x, p.z, f < 12 ? 9 : 6]); } } }
  const sight = []; shots.forEach((q, k) => { (q.clear || []).forEach(([x, y, r]) => { const [a, b] = mw(x, y); for (let i = -r; i <= r; i += 8) for (let j = -r; j <= r; j += 8) clearings.push([a + i, b + j, 9]); }); [cur.s] = stateAt(q.sim0 + q.d * 0.6); for (const uu of [0.15, 0.5, 0.9]) { const [a] = q.fn(uu); for (const t of [...(q.tags || []).map(t => X(t[0], t[1], 2)), V(P(cur.s), 1), V(P(cur.s - 30), 1)]) { const d = t.clone().sub(a), l = d.length(); if (l > 420) continue; for (let f = 0; f < l - 4; f += 6) { const p = a.clone().addScaledVector(d, f / l); if (p.y - getH(p.x, p.z) < 19) clearings.push([p.x, p.z, 7.5]); } } } });
  const paved = new Set(); (D.streets || []).forEach(q => { const r = q.w / 2 + 1.5; for (const [x, z] of q.p) for (let i = -r; i <= r; i += 1.5) for (let j = -r; j <= r; j += 1.5) if (i * i + j * j < r * r) paved.add(`${Math.round((x + i) / 2)},${Math.round((z + j) / 2)}`); });      // nothing grows in the city streets
  const cgrid = new Map(); clearings.forEach(c => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const k = `${Math.floor(c[0] / 12) + i},${Math.floor(c[1] / 12) + j}`; (cgrid.get(k) || cgrid.set(k, []).get(k)).push(c); } });
  const termP = P(ENDS - 120), WE = X(7455, 435, 0), kept = []; for (let i = 0; i < treesL.length; i += 4) { const x = treesL[i], z = treesL[i + 1]; if (Math.hypot(x - WE.x, z - WE.z) < 55) continue; if (paved.has(`${Math.round(x / 2)},${Math.round(z / 2)}`)) continue; const c = treesL[i + 3] > 6 ? null : cgrid.get(`${Math.floor(x / 12)},${Math.floor(z / 12)}`); if (Math.hypot(x - termP.x, z - termP.z) < 150) continue; if (treesL[i + 3] < 7 && D.stations.some(S => { const p = P(S.s); return S.kind === 'branch' && (p.x - x) ** 2 + (p.z - z) ** 2 < 62 * 62; })) continue; if (!c || !c.some(q => (q[0] - x) ** 2 + (q[1] - z) ** 2 < q[2] ** 2)) kept.push(x, z, treesL[i + 2], treesL[i + 3]); }
  // rough grass and nettles along the lineside
  for (let ss = 10; ss < J; ss += 0.055) { const v = Math.sin(ss * 127.1) * 43758.5, h = v - Math.floor(v), v2 = Math.sin(ss * 311.7) * 24634.6, g = v2 - Math.floor(v2), off = (g > 0.5 ? 1 : -1) * (3.9 + 13 * h * h); if (ss > TUN[0] - 4 && ss < TUN[1] + 4 || D.stations.some(S => Math.abs(S.s - ss) < S.len / 2 + 8 && Math.abs(off) < 14)) continue; const o = path.at(ss, off, {}); if (Math.abs(getH(o.x, o.z) - o.y) > 12) continue; if (rail.inOpening(o.x, o.z, 1.5)) continue; const w = riverPt(o.x, o.z); if (Math.hypot(w[0] - o.x, w[2] - o.z) < w[3] / 2 + 1) continue; kept.push(o.x, o.z, (h * 7 % 1) > 0.965 ? 0.6 + 0.4 * g : 0.22 + 0.42 * ((g * 13) % 1), (h * 7 % 1) > 0.965 ? 9 : 8); }
  rail.caley.t0 = tArrive + 4;
  // the one motor car: it meets the camera among the villas of Juniper Green
  const tourer = new Tourer(scene, rail.roads.lanes.lanark); { const q = shots.find(v => v.cap && v.cap[1] === 'Villas and front gardens'), l = rail.roads.lanes.lanark, [cx, cz] = mw(3914, 4257.5); let b = 1e9, sc = 0; l.p.forEach((v, i) => { const d = Math.hypot(v[0] - cx, v[2] - cz); if (d < b) { b = d; sc = i * 4; } }); tourer.plan(q.sim0, sc + 92, 4.6, -1); }
  const trees = new Trees(scene, new Float32Array(kept), kinds, [], SUN, null, RENDER || Q.has('all') ? 0 : 800);

  const captions = shots.filter(q => q.cap).map(q => ({ t0: q.t0 + (q.t0 ? 0.7 : 7.9), len: Math.min(11, q.d - (q.t0 ? 1.6 : 8.8)), when: q.cap[0], title: q.cap[1], text: q.cap[2], right: !!q.cap[3] }));
  const chapters = shots.filter(s => s.name).map(s => ({ name: s.name, t: s.t0 }));

  // ---- UI
  const hud = $('hud'), cap = $('caption'), scrub = $('scrub'), chapEl = $('chap'), readout = $('readout');
  chapEl.innerHTML = chapters.map((c, i) => `<button type="button" data-i="${i}">${c.name}</button>`).join('');
  const st = { t: 0, sim: -5, playing: false, speed: 1, cam: 'cine', sound: true };
  const restore = (d) => { if (d && typeof d.t === 'number') Object.assign(st, d); };
  if (window.claude?.hot?.ready) window.claude.hot.ready(restore); else restore(window.claude?.hot?.data);
  window.claude?.hot?.snapshot?.(() => ({ t: st.t, speed: st.speed, cam: st.cam, sound: st.sound, playing: st.playing }));
  // the film cuts about in time; the other three views ride along with one continuous journey (st.sim)
  const SIM0 = -5, SIM1 = tArrive + 45, flier = new Fly(camera, canvas, $('pad'), getH, [W.sizeX / 2 - 300, W.sizeZ / 2 - 300]); let flyTo = false;
  const setCam = (m) => {
    if (m !== st.cam) { if (st.cam === 'cine') st.sim = Math.max(SIM0, Math.min(SIM1, simOf(st.t))); else if (m === 'cine') { const k = Math.max(0, shots.findLastIndex(q => q.sim0 <= st.sim)); st.t = Math.min(shots[k].t1 - 0.1, shots[k].t0 + st.sim - shots[k].sim0); lastShot = -1; } }
    st.cam = m; document.querySelectorAll('[data-cam]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cam === m))); document.body.dataset.view = m; controls.enabled = m === 'free'; flier.on = m === 'fly';
    if (m === 'free') { first = true; const d = V(P(stateAt(st.sim)[0] - 6), 2); controls.target.copy(d); if (camera.position.distanceTo(d) > 260) camera.position.copy(d).add(new THREE.Vector3(45, 28, 45)); } if (m === 'fly') { if (camera.position.y - getH(camera.position.x, camera.position.z) < 12) camera.position.y += 12; flier.start(); }
  };
  const syncButtons = () => { $('play').textContent = st.playing ? 'Pause' : 'Play'; $('play').setAttribute('aria-label', st.playing ? 'Pause' : 'Play'); $('spd').textContent = st.speed + '×'; $('snd').textContent = st.sound ? 'Sound on' : 'Sound off'; $('snd').setAttribute('aria-pressed', String(st.sound)); };
  $('play').onclick = () => { st.playing = !st.playing; syncButtons(); };
  $('spd').onclick = () => { st.speed = st.speed === 1 ? 2 : st.speed === 2 ? 4 : st.speed === 4 ? 0.5 : 1; syncButtons(); };
  $('snd').onclick = () => { st.sound = !st.sound; sound.start(); sound.setOn(st.sound); syncButtons(); };
  document.querySelectorAll('[data-cam]').forEach(b => b.onclick = () => setCam(b.dataset.cam));
  const jump = (tt) => { st.t = Math.max(0, Math.min(END, tt)); st.sim = Math.max(SIM0, Math.min(SIM1, simOf(st.t))); flyTo = st.cam === 'fly'; smoke.clear(); lastChuff = null; trees.update(camera, true); };
  chapEl.onclick = (e) => { const b = e.target.closest('button'); if (b) jump(chapters[+b.dataset.i].t); };
  scrub.oninput = () => { if (st.cam === 'cine') return jump(scrub.value / 1000 * END); st.sim = SIM0 + scrub.value / 1000 * (SIM1 - SIM0); smoke.clear(); lastChuff = null; };
  $('info').onclick = () => { const a = $('about'); const on = !a.classList.contains('on'); a.classList.toggle('on', on); $('info').setAttribute('aria-expanded', String(on)); };
  $('aboutx').onclick = () => { $('about').classList.remove('on'); $('info').setAttribute('aria-expanded', 'false'); };
  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (e.code === 'Space') { e.preventDefault(); $('play').click(); }
    if (st.cam === 'fly' && e.key.startsWith('Arrow')) return;
    const ci = chapters.findLastIndex(c => c.t <= st.t + 0.5);
    if (e.key === 'ArrowRight') jump(chapters[Math.min(chapters.length - 1, ci + 1)].t);
    if (e.key === 'ArrowLeft') jump(chapters[Math.max(0, st.t - chapters[Math.max(0, ci)].t > 4 ? ci : ci - 1)].t);
  });
  const controls = new OrbitControls(camera, canvas); controls.enabled = false; controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.495; controls.minDistance = 6; controls.maxDistance = 3000;

  // ---- frame loop
  const focusNow = new THREE.Vector3();
  const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3();
  let first = true, lastChuff = null, capIdx = -1, millAcc = 0, prevT = -1, whistled = new Set();
  const clock = new THREE.Clock();
  const chimneyW = new THREE.Vector3(), exChim = new THREE.Vector3(), tmp = new THREE.Vector3();
  const bore = (pos) => {   // is a point inside the tunnel bore?
    if (pos.y > 400) return false;
    const o = {}; let best = 1e9, bs = 0;
    for (let ss = TUN[0] - 4; ss <= TUN[1] + 4; ss += 2) { path.at(ss, 0, o); const d = (o.x - pos.x) ** 2 + (o.z - pos.z) ** 2; if (d < best) { best = d; bs = ss; } }
    path.at(bs, 0, o);
    const depth = Math.min(bs - TUN[0] - 6, TUN[1] - 6 - bs);
    return best < 16 && pos.y < o.y + 6.4 && pos.y > o.y - 2 ? Math.max(0, Math.min(1, (depth + 4) / 14)) : 0;
  };
  // after a cut, run the smoke for a while unseen so that it is already hanging in the air
  let lastShot = 0; const preroll = (simT) => {
    smoke.clear(); lastChuff = null; const keep = []; let lb = null;
    for (let q = simT - 11; q < simT; q += 0.1) { const [s, v] = stateAt(q), p = P(s - 2), b = Math.floor(s / (0.686 * Math.PI / 2)), eff = THREE.MathUtils.clamp(1.1 - v / 26, 0.35, 1) * (path.slope(s) < -0.005 ? 0.6 : 1), tun = s > TUN[0] && s < TUN[1] + 2; if (lb !== null && !tun) for (let k = 0; k < Math.min(3, b - lb); k++) for (let j = 0; j < 3; j++) smoke.emit(p.x, p.y + 4, p.z, p.tx * v * 0.25 + (Math.random() - 0.5) * 1.5, 4 + eff * 7 + Math.random() * 2, p.tz * v * 0.25 + (Math.random() - 0.5) * 1.5, { size0: 0.9, size1: 7 + eff * 7, life: 4 + eff * 4, alpha: 0.45 + eff * 0.2, shade: 0.55 + Math.random() * 0.3, ceil: 1e9 }); lb = b;
      if (Math.round(q * 10) % 4 === 0) { const [cs, cv] = [P(s), 3200]; rail.chimneys.forEach(c => { if (Math.hypot(c.x - cs.x, c.z - cs.z) < cv) smoke.emit(c.x, c.y + 0.5, c.z, 0.5, 1.6, 0, { size0: 2, size1: 26, life: 16, alpha: 0.28, shade: 0.35 }); }); } smoke.update(0.1); }
  };
  let inside = 0, subK = 0, shot0 = 0; const EXPO = 0.92;

  const SUB = +(Q.get('sub') || 4);
  let held = false; const draw = (d) => film.frame(1, () => step(d), EXPO * (dawn ? 1.16 : 1) * (1 + inside * 1.6), st.t);
  function frame() { if (held) return; const d = clock.getDelta(); quality?.saw(d * 1000); draw(Math.min(0.1, d)); requestAnimationFrame(frame); }
  // tools/perf.js: stop the loop, then time frames with the GPU made to finish each one
  const perf = {
    hold: () => { held = true; $('intro').classList.add('gone'); hud.classList.add('on'); st.playing = true; return chapters; },
    cpu: (t) => { const gl = renderer.getContext(), px = new Uint8Array(4), end = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); let a = 0, b = 0, c = 0; jump(t + 2); st.playing = true; draw(0.03); end(); for (let i = 0; i < 20; i++) { const q = performance.now(); step(1 / 30); const r = performance.now(); draw(0); const u = performance.now(); end(); a += r - q; b += u - r; c += performance.now() - u; } return { step: a / 20, submit: b / 20, gpuWait: c / 20 }; },
    at: (t, n) => { const gl = renderer.getContext(), px = new Uint8Array(4), one = () => { const a = performance.now(); draw(1 / 30); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - a; };
      st.playing = true; jump(t + 2); for (let i = 0; i < 12; i++) one(); renderer.info.autoReset = false; renderer.info.reset(); const L = []; for (let i = 0; i < n; i++) L.push(one()); const r = renderer.info.render; renderer.info.autoReset = true;
      return { ms: L.reduce((a, b) => a + b) / n, worst: Math.max(...L), calls: Math.round(r.calls / n), tris: r.triangles / n, w: film.w, h: film.h }; },
  };
  function step(rdt, tSet) {
    const dt = tSet !== undefined ? tSet - st.t : (st.playing ? rdt * st.speed : 0), cine = st.cam === 'cine';
    if (cine) st.t = Math.min(END, st.t + dt); else if ((st.sim += dt) > SIM1) { st.sim = SIM0; smoke.clear(); lastChuff = null; }
    if (RENDER) sound.tAt = st.t;
    if (cine && st.t >= END) st.playing = false, syncButtons();
    let sh = shotAt(st.t); if (subK > 0) sh = Math.min(sh, shot0); else shot0 = sh;      // never let a cut fall inside one exposure
    const simT = cine ? simOf(st.t, sh) : st.sim, [s, v] = stateAt(simT); if (sh !== lastShot) { lastShot = sh; preroll(simT); }
    cur.s = s; cur.v = v;
    train.place(s, s);
    scene.updateMatrixWorld();

    // express on the up line, timed to pass near Merchiston
    const se = sMeet + vEx * (tMeet - simT);
    const exOn = se > J - 400 && se - express.length < ENDS && se < ENDS + 400;
    express.v.forEach(x => x.root.visible = exOn);
    if (exOn) express.place(Math.min(se, ENDS + 900), -se);

    // camera
    const A = shots[sh], u = THREE.MathUtils.clamp((st.t - A.t0) / Math.max(0.01, A.t1 - A.t0), 0, 1);
    let [p, q] = A.fn(u);
    const B = shots[sh + 1], bl = B ? (B.blend ?? 3.2) : 0;
    if (B && !B.cut && st.t > B.t0 - bl) {
      const k = THREE.MathUtils.smoothstep(st.t, B.t0 - bl, B.t0);
      const [p2, q2] = B.fn(0); p.lerp(p2, k); q.lerp(q2, k);
    }
    if (!A.tunnel) { const g = getH(p.x, p.z) + 1.4; if (p.y < g) p.y = g; }
    focusNow.copy(q);
    if (st.cam === 'cine') {
      const jumpCut = first || Math.abs(st.t - prevT) > 1 || (A.cut && st.t - A.t0 < 0.05);
      if (jumpCut) { camPos.copy(p); camTgt.copy(q); }
      else { const k = 1 - Math.exp(-rdt * (A.tunnel ? 14 : 5)); camPos.lerp(p, k); camTgt.lerp(q, k); }
      camera.position.copy(camPos); camera.lookAt(camTgt);
      camera.fov = 48; camera.updateProjectionMatrix();
    } else if (st.cam === 'cab') {
      loco.root.updateMatrixWorld();
      camera.position.set(1.0, 3.45, 0.55).applyMatrix4(loco.root.matrixWorld);
      tmp.set(0.75 + Math.sin(st.t * 1.7) * 0.03, 2.4, 40).applyMatrix4(loco.root.matrixWorld);
      camera.lookAt(tmp); camera.fov = 62; camera.updateProjectionMatrix();
    } else if (st.cam === 'fly') {
      if (flyTo) { flyTo = false; camera.position.copy(p); camera.lookAt(q); flier.start(); }
      flier.update(rdt); camera.fov = 52; camera.updateProjectionMatrix(); const d = camera.getWorldDirection(tmp), h = camera.position.y - getH(camera.position.x, camera.position.z);
      focusNow.copy(camera.position).addScaledVector(d, Math.max(22, Math.min(300, h / Math.max(0.12, -d.y)))); focusNow.y = Math.max(getH(focusNow.x, focusNow.z), Math.min(focusNow.y, camera.position.y));
    } else {
      const lp = V(P(s - 6), 2);
      if (!first) { const d = lp.clone().sub(controls.target); camera.position.add(d); controls.target.copy(lp); }
      controls.update(); camera.fov = 50; camera.updateProjectionMatrix();
      const g = getH(camera.position.x, camera.position.z) + 1.5; if (camera.position.y < g) camera.position.y = g;
    }
    if (st.cam === 'cab') focusNow.copy(V(P(s + 40), 2)); else if (st.cam === 'free') focusNow.copy(controls.target);
    prevT = st.t; first = false;

    // lighting follows the view; tunnel darkness
    const ins = bore(camera.position);
    inside += (ins - inside) * Math.min(1, rdt * 4);
    const f = st.cam === 'cine' ? camTgt : focusNow, dist = camera.position.distanceTo(f), fwd = tmp.copy(f).sub(camera.position).normalize();
    const nearC = dist < 130 ? f.clone().lerp(camera.position, 0.25) : f.clone(), midC = camera.position.clone().addScaledVector(fwd, Math.min(dist, 330) * 0.9), farC = camera.position.clone().addScaledVector(fwd, 1900); midC.y = f.y; farC.y = f.y; nearC.y = Math.min(nearC.y, f.y + 20);
    { const dw = st.cam === 'cine' && !!shots[sh].dawn; if (dw !== dawn) { dawn = dw; lightAt(dawn ? DAWN : SUN0); scene.environment = dawn ? envDawn : env; sun.turn(); } }
    sun.update(subK, nearC, midC, farC, Math.min(110, Math.max(34, dist * 0.62)), dist > 160 ? 520 : 330);
    camera.near = Math.min(3, Math.max(0.35, Math.min(dist * 0.02, (camera.position.y - getH(camera.position.x, camera.position.z)) * 0.08)));
    const cityK = THREE.MathUtils.smoothstep(camera.position.x, 1500, 4200);
    scene.fog.density = 0.000088 + cityK * 0.00010;                       // Auld Reekie's own haze
    scene.fog.color.copy(ATMO.uHaze.value).lerp(new THREE.Color(0.86, 0.87, 0.88), cityK * 0.5);
    const trainInTunnel = s > TUN[0] && s - train.length < TUN[1] + 10;
    loco.glow.intensity = (trainInTunnel ? 6 : 3) * (0.85 + 0.15 * Math.sin(st.t * 23) * Math.sin(st.t * 7));
    loco.head.intensity = trainInTunnel ? 260 : 0;
    smoke.mat.uniforms.uLight.value = 1.15 * (1 - inside * 0.93);
    smoke.mat.uniforms.fogColor.value.copy(scene.fog.color); smoke.mat.uniforms.fogDensity.value = scene.fog.density;
    smoke.mat.uniforms.uScale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));

    // exhaust: four beats per turn of the driving wheels
    const beat = Math.floor(s / (0.686 * Math.PI / 2));
    train.chimneyWorld(chimneyW);
    const P0 = P(s);
    const ceil = trainInTunnel && s < TUN[1] + 2 ? P0.y + 6.0 : 1e9;
    if (lastChuff === null) lastChuff = beat;
    if (dt > 0 && beat !== lastChuff && beat - lastChuff < 12) {
      const n = Math.min(4, beat - lastChuff);
      const effort = THREE.MathUtils.clamp(1.1 - v / 26, 0.35, 1) * (path.slope(s) < -0.005 ? 0.6 : 1);
      for (let k = 0; k < n; k++) {
        for (let j = 0; j < 3; j++) smoke.emit(chimneyW.x, chimneyW.y, chimneyW.z, P0.tx * v * 0.25 + (Math.random() - 0.5) * 1.5, 4 + effort * 7 + Math.random() * 2, P0.tz * v * 0.25 + (Math.random() - 0.5) * 1.5,
          { size0: 0.9, size1: 7 + effort * 7, life: 4 + effort * 4 + (ceil < 1e8 ? 6 : 0), alpha: 0.45 + effort * 0.2, shade: 0.55 + Math.random() * 0.3, ceil });
        sound.chuff((st.cam === 'cab' ? 0.5 : 0.9) * effort * Math.max(0.05, 1 - camera.position.distanceTo(chimneyW) / 400), 1 - effort, inside > 0.5);
      }
    }
    lastChuff = beat;
    if (dt > 0 && v < 0.2 && Math.random() < dt * 6) smoke.emit(chimneyW.x, chimneyW.y + 0.1, chimneyW.z, 0, 1.2, 0, { size0: 0.6, size1: 4, life: 5, alpha: 0.18, shade: 0.75 });
    if (dt > 0 && v < 0.2 && Math.random() < dt * 3) { tmp.set(0.08, 3.12, -0.12).applyMatrix4(loco.root.matrixWorld); smoke.emit(tmp.x, tmp.y, tmp.z, 0, 4, 0, { size0: 0.3, size1: 3, life: 2.2, alpha: 0.35, shade: 1 }); }
    if (exOn && dt > 0 && Math.random() < dt * 30) { express.chimneyWorld(exChim); smoke.emit(exChim.x, exChim.y, exChim.z, -P(se).tx * 6, 6, -P(se).tz * 6, { size0: 1, size1: 10, life: 5, alpha: 0.4, shade: 0.7 }); }
    // mill and works chimneys
    millAcc += dt;
    if (millAcc > 0.35) {
      millAcc = 0;
      rail.chimneys.forEach(c => { if (c.distanceTo(camera.position) < 3500) smoke.emit(c.x, c.y + 0.5, c.z, 0.5, 1.6, 0, { size0: 2, size1: 26, life: 16, alpha: 0.28, shade: 0.35 }); });
    }
    smoke.update(dt);

    // sounds
    if (dt > 0) {
      [['dep', WAIT - 3.5], ['tun', timeAt(TUN[0] - 160)], ['arr', tArrive - 25]].forEach(([k, tt]) => { if (simT > tt && simT - dt <= tt && !whistled.has(k)) { whistled.add(k); sound.whistle(k === 'tun' ? 2.2 : 1.4, 0.22 * Math.max(0.15, 1 - camera.position.distanceTo(P0) / 600)); } });
      if (st.t < 1) whistled.clear();
    }
    sound.ambient(0.06 + Math.min(0.2, camera.position.y - getH(camera.position.x, camera.position.z)) * 0 + 0.04, Math.min(0.5, v / 40) * Math.max(0, 1 - camera.position.distanceTo(P0) / 250));

    // captions & HUD
    let ci = -1; captions.forEach((c, i) => { if (st.t >= c.t0) ci = i; });
    const showCap = ci >= 0 && st.t - captions[ci].t0 < captions[ci].len && cine;
    if (ci !== capIdx) { capIdx = ci; if (ci >= 0) { const c = captions[ci]; cap.querySelector('.when').textContent = c.when; cap.querySelector('h2').textContent = c.title; cap.querySelector('p').textContent = c.text; } }
    cap.classList.toggle('on', showCap);
    if (document.activeElement !== scrub) scrub.value = Math.round((cine ? st.t / END : (st.sim - SIM0) / (SIM1 - SIM0)) * 1000);
    const chi = cine ? chapters.findLastIndex(c => c.t <= st.t + 0.5) : -1;
    chapEl.querySelectorAll('button').forEach((b, i) => b.classList.toggle('cur', i === chi));
    const miles = Math.max(0, (s - sStart) / 1609.34);
    readout.textContent = `${Math.round(v * 2.237)} mph · ${miles.toFixed(1)} miles from Balerno`;

    rail.roads.traffic.update(simT); tourer.update(simT); rail.caley.update(simT); rail.walk(simT);
    if (st.cam === 'fly') tags.forEach((g, i) => { const d = g.position.distanceTo(camera.position); g.material.opacity = tagOnce[i] ? Math.max(0, Math.min(1, (d - 25) / 25, (650 - d) / 150)) : 0; g.visible = g.material.opacity > 0; });
    else tags.forEach((g, i) => { const on = tagShot[i] === sh && st.cam === 'cine', a = st.t - A.t0 - (A.tagAt || 1.4), e = A.t1 - st.t - 0.5; g.material.opacity = on ? Math.max(0, Math.min(1, a / 0.8, e / 0.6)) : 0; g.visible = g.material.opacity > 0; });

    terrain.update(camera, RENDER ? 9999 : 6);
    if (live) live.update(camera, film.h);
    water.update(dt);
    if (RENDER && ci >= 0 && false) { const a = st.t - captions[ci].t0; cap.style.opacity = showCap ? Math.min(1, a / 0.9, (13 - a) / 0.9) : 0; }
  }

  addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); film.resize(); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
  const named = new Set(), tagOnce = tagList.map(t => !named.has(t[3]) && !!named.add(t[3]));   // each place named once
  const moving = [...train.v.map(x => x.root), ...express.v.map(x => x.root), ...rail.caley.cars, ...tags, tourer.G].filter(Boolean);
  const live = RENDER || Q.has('all') ? null : new Live(scene, sun, terrain, moving);
  const small = SMALL, quality = live && new Quality({ renderer, film, sun, live, small }, Q.get('q') || 'Auto');
  const qb = $('qual'), qt = () => { qb.textContent = 'Picture: ' + (quality?.pick || 'Full'); }; qt(); qb.onclick = () => { const L = ['Auto', 'High', 'Medium', 'Low']; quality?.choose(L[(L.indexOf(quality.pick) + 1) % 4]); qt(); };
  // the buttons fade while the film is playing and nobody is touching anything
  let quiet = 0; const wake = () => { hud.classList.remove('quiet'); clearTimeout(quiet); quiet = setTimeout(() => { if (st.playing && st.cam === 'cine' && !hud.contains(document.activeElement?.matches(':focus-visible') ? document.activeElement : null)) hud.classList.add('quiet'); }, 3500); }; if (!RENDER) for (const n of ['pointermove', 'pointerdown', 'keydown']) addEventListener(n, wake, { passive: true });
  // warm up: build nearby terrain before the reveal
  const s0 = stateAt(simOf(st.t)); cur.s = s0[0];
  const [p0, q0] = shots[0].fn(0); camera.position.copy(p0); camera.lookAt(q0);
  terrain.update(camera, 9999);
  syncButtons(); setCam(st.cam);
  window.__balerno = { perf, quality, flier, setCam, look: (a, b) => { setCam('fly'); camera.position.copy(a); camera.lookAt(b); flier.start(); terrain.update(camera, 9999); draw(1e-3); draw(1e-3); }, live, moving, rail, tourer, path, V3: THREE.Vector3, film, sun, terrain, D, ENDS, timeAt, st, END, chapters, shots, jump, camera, renderer, cur, scene };
  status.textContent = 'Ready.'; barI.style.width = '100%';
  const go = $('go'); go.style.display = 'block'; go.focus();
  const begin = () => { $('intro').classList.add('gone'); hud.classList.add('on'); sound.start(); sound.setOn(st.sound); st.playing = true; syncButtons(); };
  go.onclick = begin;
  // titles drawn into the picture itself for the film: lower-left captions, an opening title and an end card
  const titles = (() => {
    const c = film.overlay, g = c.getContext('2d'), F = film.fin.uniforms; let key = null;
    const wrap = (t, w) => { const L = []; let l = ''; for (const x of t.split(' ')) { const n = l ? l + ' ' + x : x; if (g.measureText(n).width > w && l) { L.push(l); l = x; } else l = n; } L.push(l); return L; };
    const FELL = '"IM Fell English", Georgia, serif', SANS = '"Libre Franklin", "Helvetica Neue", sans-serif';
    const T0 = 7.5, endT = END - 11;
    const list = [{ t0: 1.0, len: T0 - 1.2, k: 'title' }, ...captions.map((q, i) => ({ ...q, len: i === captions.length - 1 ? Math.max(6, endT - q.t0 - 0.6) : q.len, k: 'cap' + i })), { t0: endT, len: 10.6, k: 'end' }];
    return (t) => {
      const q = list.findLast(v => t >= v.t0 && t < v.t0 + v.len); F.uFade.value = Math.min(1, t / 1.4, (END - t) / 1.6); if (!q) { F.uO.value = 0; return; }
      const a = t - q.t0; F.uO.value = Math.max(0, Math.min(1, a / 0.9, (q.len - a) / 0.9)); if (key === q.k) return; key = q.k;
      const W = c.width = film.w, H = c.height = film.h, s = H / 1080; g.clearRect(0, 0, W, H); g.textBaseline = 'alphabetic'; g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 14 * s; g.shadowOffsetY = 1.5 * s;
      if (q.k === 'title') { g.textAlign = 'center'; g.fillStyle = '#f6ecd6'; g.font = `${104 * s}px ${FELL}`; g.fillText('The Balerno Branch', W / 2, H * 0.47); g.font = `italic ${40 * s}px ${FELL}`; g.fillStyle = '#e8c98a'; g.fillText('Balerno to Princes Street by the Water of Leith, summer 1905', W / 2, H * 0.47 + 66 * s); g.font = `${38 * s}px ${FELL}`; g.fillStyle = '#f6ecd6'; g.fillText('The line opened on 1 August 1874', W / 2, H * 0.47 + 124 * s); }
      else if (q.k === 'end') { const v = g.createLinearGradient(0, 0, 0, H); v.addColorStop(0, 'rgba(8,9,11,.74)'); v.addColorStop(1, 'rgba(8,9,11,.74)'); g.shadowBlur = 0; g.fillStyle = v; g.fillRect(0, 0, W, H); g.textAlign = 'center'; g.fillStyle = '#e8c98a'; g.font = `italic ${36 * s}px ${FELL}`; g.fillText('Traced from the Ordnance Survey 25-inch maps of the 1890s and 1900s', W / 2, H * 0.36);
        g.fillStyle = '#f1e8d4'; g.font = `400 ${25 * s}px ${SANS}`; ['Map images reproduced with the permission of the National Library of Scotland  ·  maps.nls.uk', 'Terrain: Mapzen / AWS Terrain Tiles  ·  Woodhall Terrace outlines: © OpenStreetMap contributors', 'Stone, slate, ground and sky photographs: Poly Haven (CC0)  ·  Trees: EZ-Tree  ·  three.js', 'Village history: juniperGREEN300 and Currie & District Local History Society'.replace('juniperGREEN300', 'Juniper Green 300'), 'Heights of surviving houses: LiDAR for Scotland Phase 5  ·  Open Government Licence v3', 'Crown copyright Scottish Government, SEPA and Fugro (2021)', 'Other heights, colours, people and the timetable are interpretation'].forEach((l, i) => g.fillText(l, W / 2, H * 0.36 + (74 + i * 46) * s)); }
      else { const w = 760 * s, x = q.right ? W - w - 60 * s : 92 * s, y1 = H - 96 * s; g.textAlign = 'left'; g.font = `400 ${26 * s}px ${SANS}`; const L = wrap(q.text, w), y0 = y1 - (L.length - 1) * 37 * s; const v = g.createRadialGradient(x + w * 0.35, y0, 0, x + w * 0.35, y0, w * 0.95); v.addColorStop(0, 'rgba(6,7,9,.52)'); v.addColorStop(1, 'rgba(6,7,9,0)'); g.shadowBlur = 0; g.fillStyle = v; g.fillRect(0, 0, W, H); g.shadowBlur = 12 * s;
        g.fillStyle = '#f1e8d4'; L.forEach((l, i) => g.fillText(l, x, y0 + i * 37 * s)); g.font = `${68 * s}px ${FELL}`; g.fillStyle = '#f8efdc'; g.fillText(q.title, x - 2 * s, y0 - 50 * s); g.font = `italic ${31 * s}px ${FELL}`; g.fillStyle = '#e8c98a'; g.fillText(q.when, x, y0 - 128 * s); }
      film.tO.dispose(); film.tO.needsUpdate = true;
    };
  })();
  if (RENDER) {
    // frame-by-frame film render (driven by render.js): no controls, captions kept, sound scheduled offline
    document.querySelectorAll('body > *').forEach(e => { if (e !== canvas && !['SCRIPT', 'DIALOG'].includes(e.tagName)) e.style.display = 'none'; });
    sound.startOffline(END + 1); sound.setOn(true); st.playing = true; st.cam = 'cine';
    window.__render = {
      END,
      W: film.w, H: film.h, sim: (i, fps) => { subK = 0; const t = Math.min(END, i / fps); step(Math.max(1e-4, t - st.t), t); return st.t; },
      frame: (i, fps, N = SUB) => { const t0 = Math.min(END, i / fps); film.frame(N, (k) => { subK = k; const t = Math.min(END, t0 + 0.5 * k / N / fps); step(Math.max(1e-4, t - st.t), t); }, EXPO * (dawn ? 1.16 : 1) * (1 + inside * 1.6), t0); titles(t0); return st.t; },
      // frames go to the local render server over a socket, at most three in flight
      open: (url) => new Promise((ok, no) => { const w = window.__ws = new WebSocket(url); window.__fl = 0; w.onopen = () => ok(1); w.onerror = no; w.onmessage = () => { window.__fl--; if (window.__wk) { const f = window.__wk; window.__wk = null; f(); } }; }),
      send: async () => { const px = window.__px || (window.__px = new Uint8Array(film.w * film.h * 1.5)); film.yuv(px); while (window.__fl > 2) await new Promise(r => { window.__wk = r; }); window.__fl++; window.__ws.send(px); },
      audio: async () => {   // 16-bit stereo WAV, returned as base64 chunks
        const L = await sound.renderOffline(), R = L, n = L.length;
        const out = new DataView(new ArrayBuffer(44 + n * 4));
        const W = (o, str) => { for (let i = 0; i < str.length; i++) out.setUint8(o + i, str.charCodeAt(i)); };
        W(0, 'RIFF'); out.setUint32(4, 36 + n * 4, true); W(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 2, true);
        out.setUint32(24, 48000, true); out.setUint32(28, 48000 * 4, true); out.setUint16(32, 4, true); out.setUint16(34, 16, true); W(36, 'data'); out.setUint32(40, n * 4, true);
        let peak = 1e-6; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
        const g = Math.min(1, 0.89 / peak);
        for (let i = 0; i < n; i++) { out.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i] * g)) * 32767, true); out.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i] * g)) * 32767, true); }
        const u8 = new Uint8Array(out.buffer), chunks = [];
        for (let i = 0; i < u8.length; i += 3 << 20) { let bin = ''; const sub = u8.subarray(i, i + (3 << 20)); for (let j = 0; j < sub.length; j += 32768) bin += String.fromCharCode.apply(null, sub.subarray(j, j + 32768)); chunks.push(btoa(bin)); }
        window.__wav = chunks; return chunks.length;
      },
    };
  } else {
    if (new URLSearchParams(location.search).has('autoplay')) begin();
    requestAnimationFrame(frame);
  }
}

boot().catch(e => { status.textContent = 'Could not load the scene: ' + e.message; console.error(e); });
}
