import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { patchShaders, makeSky, Sunlight, Film, SUN, ATMO } from './film.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { initHeights, getH, Terrain, makeWater, Trees, makeBuildings, readBin, SURF } from './world.js';
import { Path, buildRailway } from './rail.js';
import { buildTank, buildCoach, buildWagon, buildExpress, buildTender, parkWagons, Train, Smoke } from './trains.js';
import { Sound } from './audio.js';

{
const $ = (id) => document.getElementById(id);
const status = $('status'), barI = document.querySelector('#bar i');
let received = 0;
const TOTAL_GUESS = 31e6;
const tick = () => { barI.style.width = Math.min(98, received / TOTAL_GUESS * 100) + '%'; status.textContent = `Loading the valley… ${(received / 1e6).toFixed(1)} MB`; };
async function fetchBytes(url) {
  const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status);
  const rd = r.body.getReader(), chunks = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; chunks.push(value); n += value.length; received += value.length; tick(); }
  const out = new Uint8Array(n); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
const asJSON = (b) => JSON.parse(new TextDecoder().decode(b));
async function asImage(b, type) { return await createImageBitmap(new Blob([b], { type }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); }

const Q = new URLSearchParams(location.search), RENDER = Q.has('render');
async function boot() {
  const [hB, aB, pB, sB, tB, bB, fB] = await Promise.all(['data/height.png', 'data/albedo.jpg', 'data/splat.png', 'data/scene.json', 'data/trees.bin', 'data/buildings.bin', 'data/far.json'].map(fetchBytes));
  status.textContent = 'Building the world…'; barI.style.width = '99%';
  await new Promise(r => setTimeout(r, 30));
  const TL = new THREE.TextureLoader(), means = await (await fetch('assets/tex/means.json')).json(), kinds = await (await fetch('assets/trees/trees.json')).json();
  const T = async (u, srgb) => { const t = await TL.loadAsync(u); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
  await Promise.all(Object.keys(means).map(async k => { const [c, n] = await Promise.all([T(`assets/tex/${k}_c.jpg`), T(`assets/tex/${k}_n.jpg`)]); SURF[k] = { c, n, mean: { value: 0 } }; SURF[k].mean = new THREE.Vector3(...means[k]); }));
  await Promise.all(Object.keys(kinds).map(async k => { const [c, n] = await Promise.all([T(`assets/trees/${k}_c.webp`), T(`assets/trees/${k}_n.webp`)]); c.wrapS = c.wrapT = n.wrapS = n.wrapT = THREE.ClampToEdgeWrapping; Object.assign(kinds[k], { c, n }); }));
  const hdr = await new RGBELoader().setDataType(THREE.HalfFloatType).loadAsync('assets/sky.hdr'); await document.fonts.ready;
  const D = asJSON(sB), himg = await asImage(hB, 'image/png'), aimg = await asImage(aB, 'image/jpeg'), pimg = await asImage(pB, 'image/png');
  initHeights(himg, D);
  start(D, aimg, pimg, new Float32Array(tB.slice().buffer), readBin(bB), asJSON(fB), kinds, hdr);
}

function start(D, aimg, pimg, treesL, bld, far, kinds, hdr) {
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
  scene.environment = env;
  scene.fog = new THREE.FogExp2(ATMO.uHaze.value.clone(), 0.000105);
  const sun = new Sunlight(scene, RENDER ? 6144 : 4096);
  const hemi = new THREE.HemisphereLight(0xbfd4f0, 0x8a7f58, 0.8); scene.add(hemi);
  const film = new Film(renderer, scene, camera, { samples: RENDER ? 0 : 4 });

  // ---- world
  const albedo = new THREE.Texture(aimg), splat = new THREE.Texture(pimg); albedo.needsUpdate = splat.needsUpdate = true;
  const terrain = new Terrain(scene, albedo, splat, SURF, renderer);
  const water = makeWater(scene, D, env);
  const path = new Path(D.track, D.track_step);
  const rail = buildRailway(scene, D, path, renderer);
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
  rail.sidings.forEach((p, k) => rake(p, 4, p.len - 8, 0, 20 + k * 7, k % 3 ? 0.16 : 0.55));
  parkWagons(scene, wk, spots);
  // stabled stock at Princes Street
  const ENDS = rail.ENDS;
  new Train(scene, path, [buildCoach('third', true), buildCoach('first', true), buildCoach('third', true), buildCoach('brake', true)], { off: -12.6 }).place(ENDS - 1.5, 0);
  new Train(scene, path, [buildCoach('brake', true), buildCoach('compo', true), buildCoach('third', true), buildCoach('third', true), buildCoach('brake', true)], { off: 19.2 }).place(ENDS - 1.5, 0);
  new Train(scene, path, [buildCoach('brake'), buildCoach('third'), buildCoach('third'), buildCoach('compo'), buildCoach('brake')], { off: -24.2 }).place(ENDS - 1.5, 0);
  new Train(scene, path, [buildTank('419')], { off: 15.4 }).place(ENDS - 60, 0);
  // westbound express on the other main-line track
  const ex = buildExpress('766');
  const express = new Train(scene, path, [ex, buildTender(), ...['brake', 'third', 'first', 'compo', 'third', 'brake'].map(k => buildCoach(k, true))], { dir: -1, off: 3.65 });

  // ---- timetable: speed limit along the line, braking curves, then integrate
  const J = D.junction, TUN = D.tunnel, L = path.len;
  const sStart = ST['Balerno'].s + ST['Balerno'].len / 2 - 6;
  const sStop = ENDS - 4;
  const N = Math.ceil(L) + 2, vlim = new Float32Array(N);
  const zone = (s, c, half, v, cur) => Math.abs(s - c) < half ? Math.min(cur, v) : cur;
  for (let s = 0; s < N; s++) {
    let v = s < J ? 18 : 23;
    for (const n of ['Currie', 'Juniper Green', 'Colinton']) v = zone(s, ST[n].s, 170, 11, v);
    for (const n of ['Slateford', 'Merchiston', 'Dalry Road']) v = zone(s, ST[n].s, 160, 15, v);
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
  const END = tArrive + 34;
  while (t < END) { tab.push([t, s, 0]); t += DT; }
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
  const L3 = THREE.MathUtils.lerp, CU = ST['Currie'].s, JG = ST['Juniper Green'].s, CO = ST['Colinton'].s, RB = D.road_bridges[1].s, ME = ST['Merchiston'].s, HB = D.road_bridges[4].s, look = (d, dy = 2) => V(P(head() + d), dy);
  const shots = [
    { from: 0, name: 'Balerno', fn: (u) => { const f = P(head() - 14, 0); const ang = L3(-2.5, -1.2, u), d = L3(190, 34, u ** 0.8), h = L3(105, 8, u ** 0.85); return [rotAround(f, ang, d).setY(f.y + h), V(f, 2.5)]; } },
    { s: sStart + 60, fn: (u) => { const f = P(head() - 20); return [rotAround(f, -2.6 + u * 0.5, 75).setY(f.y + 24 + u * 26), V(P(head() + 50), 2)]; } },
    { s: sStart + 690, cut: true, fn: () => [at(sStart + 905, 9.5, 2.4, 1.5), look(-12, 2.2)] },
    { s: sStart + 960, fn: (u) => { const f = P(head() + 40); return [V(P(head() + 150 - u * 120, -190 + u * 40), 150 - u * 30), V(f, 0)]; } },
    { s: CU - 165, name: 'Currie', cut: true, fn: () => [at(CU + 58, 5.6, 4.6), look(-6, 2)] },
    { s: CU + 95, cut: true, fn: (u) => { const f = P(head() + 60, -30); return [V(P(head() - 90 + u * 30, 95 - u * 20), 78 - u * 14), V(f, 2)]; } },
    { s: CU + 800, cut: true, fn: (u) => { const p = V(P(head() + 32 - u * 8, 10.5), 4.2 + u * 2.5), g = getH(p.x, p.z) + 2.4; if (p.y < g) p.y = g; return [p, look(-15, 2.2)]; } },
    { s: JG - 330, name: 'Juniper Green', fn: (u) => { const f = P(head() - 15); return [rotAround(f, 0.7 + u * 1.3, 80).setY(f.y + 34), V(f, 2)]; } },
    { s: JG + 130, cut: true, fn: (u) => { const f = P(head() + 30 + u * 40); return [V(P(head() - 190 + u * 70, -150 + u * 30), 165 - u * 45), V(f, 0)]; } },
    { s: JG + 770, cut: true, fn: () => [at(JG + 905, -12, 3.6, 1.8), look(-10, 2.2)] },
    { s: JG + 935, cut: true, fn: (u) => { const f = P(head() + 25); return [V(P(head() + 130 - u * 70, -85 + u * 20), 58 - u * 14), V(f, 0)]; } },
    { s: CO - 200, name: 'Colinton', cut: true, fn: () => [at(CO + 66, 7.5, 5.2, 2), look(-6, 2)] },
    { s: TUN[0] - 70, name: 'Colinton tunnel', fn: (u) => { const b = P(head() - 15.5); return [V(b, 4.85), V(P(head() + 30), 3.0)]; }, tunnel: true, blend: 1.4 },
    { s: TUN[1] - 20, fn: () => [portalCam.clone(), V(P(Math.max(TUN[1] - 6, head() - 8)), 2.2)], cut: true },
    { s: TUN[1] + 150, name: 'Colinton Dell', cut: true, fn: (u) => { const f = P(head() - 10); return [V(P(head() + 110, -36 + u * 30), 40), V(f, 1)]; } },
    { s: TUN[1] + 720, fn: (u) => { const f = P(head() + 20); return [V(P(head() - 80 + u * 40, 70), 62 - u * 16), V(f, 1)]; } },
    { s: RB - 260, cut: true, fn: () => [at(RB - 62, -13, 8, 2), look(-8, 2)] },
    { s: RB - 40, cut: true, fn: () => [at(D.canal_cross + 48, 4.2, 4.6, 0.5), look(-8, 2.2)] },
    { s: D.canal_cross + 100, cut: true, fn: (u) => { const f = P(head() + 30); return [V(P(head() - 70 + u * 60, -75), 52 - u * 8), V(f, 0)]; } },
    { s: via.s0 - 215, name: 'Slateford', fn: (u) => [slatefordCam.clone(), new THREE.Vector3().lerpVectors(V(viaMid, 0), V(P(head() - 20), 0), 0.12 + 0.4 * u)], cut: true },
    { s: via.s1 + 60, cut: true, fn: (u) => { const f = P(head() + 40, 20); return [V(P(head() - 90 + u * 120, -95), 62 + u * 40), V(f, 0)]; } },
    { s: ST['Slateford'].s + 760, name: 'Edinburgh', fn: (u) => { const f = P(head()); const c = castle; return [V(P(head() - 170 + u * 50, -100), 120), new THREE.Vector3().lerpVectors(V(f, 0), c, 0.2 + u * 0.15)]; } },
    { s: ME - 170, cut: true, fn: () => [at(ME + 66, -5.2, 4.9, 1), look(-8, 2.4)] },
    { s: HB + 14, cut: true, fn: () => { const f = P(head() - 20); return [V(P(head() + 25, -9.5), 6.2), V(f, 2.5)]; } },
    { s: ST['Dalry Road'].s - 60, name: 'Princes Street', fn: (u) => { const f = P(head() - 10); return [V(P(head() + 260 - u * 90, -80), 120 - u * 50), new THREE.Vector3().lerpVectors(V(f, 0), hotel, 0.12)]; } },
    { s: ENDS - 372, cut: true, fn: (u) => { const f = P(head() - 13); return [V(P(head() + 11, 4.0), 2.9), V(f, 2.5)]; } },
    { t: tArrive + 5, cut: true, fn: (u) => { const a = 2.62 + u * 0.55, d = 175 + u * 190; return [new THREE.Vector3(hotel.x + Math.cos(a) * d, hotel.y + 34 + u * 62, hotel.z + Math.sin(a) * d), new THREE.Vector3().lerpVectors(hotel, castle, 0.10 + 0.30 * u).setY(hotel.y + 4 + u * 18)]; } },
  ];
  shots.forEach(sh => { sh.t0 = sh.t ?? (sh.s !== undefined ? timeAt(sh.s) : 0); });
  shots.forEach((sh, i) => { sh.t1 = i < shots.length - 1 ? shots[i + 1].t0 : END; });
  // keep the camera's own path clear: fell anything within a few metres of the lens or right in front of it
  const clearings = [], cl = {}; for (let f = 0; f <= 1; f += 0.1) for (const w of [-90, -45, 0, 45]) { const m = P(viaMidS + w); clearings.push([slatefordCam.x + (m.x - slatefordCam.x) * f, slatefordCam.z + (m.z - slatefordCam.z) * f, 13 + 5 * f]); } for (let tt = 0; tt < END; tt += 0.8) { const k = Math.max(0, shots.findLastIndex(q => q.t0 <= tt)), q = shots[k]; [cur.s] = stateAt(tt); const [a, b] = q.fn((tt - q.t0) / Math.max(0.01, q.t1 - q.t0)), d = b.clone().sub(a), l = d.length(); if (a.y - getH(a.x, a.z) > 45) continue;
    for (let f = 0; f <= Math.min(l * 0.85, 70); f += 9) { const p = a.clone().addScaledVector(d, f / l); if (p.y - getH(p.x, p.z) > 26) continue; const key = `${Math.round(p.x / 5)},${Math.round(p.z / 5)}`; if (!cl[key]) { cl[key] = 1; clearings.push([p.x, p.z, f < 12 ? 9 : 6]); } } }
  const cgrid = new Map(); clearings.forEach(c => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const k = `${Math.floor(c[0] / 12) + i},${Math.floor(c[1] / 12) + j}`; (cgrid.get(k) || cgrid.set(k, []).get(k)).push(c); } });
  const termP = P(ENDS - 120), kept = []; for (let i = 0; i < treesL.length; i += 4) { const x = treesL[i], z = treesL[i + 1], c = treesL[i + 3] > 6 ? null : cgrid.get(`${Math.floor(x / 12)},${Math.floor(z / 12)}`); if (Math.hypot(x - termP.x, z - termP.z) < 150) continue; if (treesL[i + 3] < 7 && D.stations.some(S => { const p = P(S.s); return S.kind === 'branch' && (p.x - x) ** 2 + (p.z - z) ** 2 < 62 * 62; })) continue; if (!c || !c.some(q => (q[0] - x) ** 2 + (q[1] - z) ** 2 < q[2] ** 2)) kept.push(x, z, treesL[i + 2], treesL[i + 3]); }
  // rough grass and nettles along the lineside
  for (let ss = 10; ss < J; ss += 0.055) { const v = Math.sin(ss * 127.1) * 43758.5, h = v - Math.floor(v), v2 = Math.sin(ss * 311.7) * 24634.6, g = v2 - Math.floor(v2), off = (g > 0.5 ? 1 : -1) * (3.9 + 13 * h * h); if (ss > TUN[0] - 4 && ss < TUN[1] + 4 || D.stations.some(S => Math.abs(S.s - ss) < S.len / 2 + 8 && Math.abs(off) < 14)) continue; const o = path.at(ss, off, {}); if (Math.abs(getH(o.x, o.z) - o.y) > 12) continue; const w = riverPt(o.x, o.z); if (Math.hypot(w[0] - o.x, w[2] - o.z) < w[3] / 2 + 1) continue; kept.push(o.x, o.z, (h * 7 % 1) > 0.965 ? 0.6 + 0.4 * g : 0.22 + 0.42 * ((g * 13) % 1), (h * 7 % 1) > 0.965 ? 9 : 8); }
  const trees = new Trees(scene, new Float32Array(kept), kinds, [], SUN);

  const mi = (ss) => { const q = Math.round((ss - sStart) / 1609.34 * 4) / 4, w = Math.floor(q), f = ['', '¼', '½', '¾'][Math.round((q - w) * 4)]; return `Mile ${w || ''}${f}` || 'Mile 0'; };
  const captions = [
    { t: 0.5, when: 'Summer 1905', title: 'Balerno', text: 'The station sits in a cutting on a curve, with Lanark Road bridging the line at the end of the platform and the goods yard running off towards the river. Westward the line swung north and fell away to rejoin the main line at Ravelrig Junction.' },
    { s: sStart + 1100, when: 'The Water of Leith', title: 'A line built for the mills', text: 'Paper, snuff, flour and leather mills lined the river. Twenty-two of them stood between Slateford and Balerno. The branch opened in 1874 to carry their traffic, and passengers came with it.' },
    { s: ST['Currie'].s - 160, when: mi(ST['Currie'].s), title: 'Currie', text: 'The largest station on the branch, with its only passing loop. Beyond the village the line runs past the great Kinleith paper mill.' },
    { s: ST['Juniper Green'].s - 280, when: mi(ST['Juniper Green'].s), title: 'Juniper Green', text: 'Mill workers’ cottages by the water, with newer villas for Edinburgh commuters up on the Lanark Road.' },
    { s: ST['Colinton'].s - 195, when: mi(ST['Colinton'].s), title: 'Colinton', text: 'The station sits below the old village and Spylaw Mill. The Caledonian built a special class of small-wheeled tank engine for these gradients and curves: the ‘Balerno tanks’, or ‘Threepenny Bits’.' },
    { s: TUN[0] - 60, when: 'Into the dark', title: 'Colinton tunnel', text: 'A curving bore, 150 yards long, under the village. Today it carries the Water of Leith Walkway and a mural of Robert Louis Stevenson’s “From a Railway Carriage”.' },
    { s: TUN[1] + 170, when: 'Colinton Dell', title: 'Through the gorge', text: 'The wooded dell past Katesmill and Redhall. The old trackbed is now the riverside walkway.' },
    { s: via.s0 - 470, when: 'Slateford', title: 'Aqueduct and viaduct', text: 'The branch passes under Lanark Road at Redhall and then under the Union Canal, joins the main line, and crosses the Caledonian viaduct beside the canal’s 1822 aqueduct.' },
    { s: ST['Slateford'].s + 520, when: 'West Edinburgh', title: 'Merchiston and Dalry', text: 'Into tenement Edinburgh: works chimneys at Fountainbridge, the Castle on its rock ahead, and expresses for Glasgow and the south on the other track.' },
    { s: ST['Dalry Road'].s - 50, when: 'Journey’s end', title: 'Princes Street', text: 'The Caledonian Railway’s Edinburgh terminus, fronted by its red sandstone hotel of 1903. The station closed in 1965; the hotel still stands.' },
    { t: tArrive + 9, when: 'Today', title: 'The Caledonian', text: 'The platforms and train shed are long gone and the branch is a riverside walk, but the red sandstone hotel still looks across West Princes Street Gardens to the Castle.' },
  ];
  captions.forEach(c => { c.t0 = c.t ?? timeAt(c.s); });
  const chapters = shots.filter(s => s.name).map(s => ({ name: s.name, t: Math.max(0, s.t0 - (s.name === 'Balerno' ? 0 : 3)) }));

  // ---- UI
  const hud = $('hud'), cap = $('caption'), scrub = $('scrub'), chapEl = $('chap'), readout = $('readout');
  chapEl.innerHTML = chapters.map((c, i) => `<button type="button" data-i="${i}">${c.name}</button>`).join('');
  const st = { t: 0, playing: false, speed: 1, cam: 'cine', sound: true };
  const restore = (d) => { if (d && typeof d.t === 'number') Object.assign(st, d); };
  if (window.claude?.hot?.ready) window.claude.hot.ready(restore); else restore(window.claude?.hot?.data);
  window.claude?.hot?.snapshot?.(() => ({ t: st.t, speed: st.speed, cam: st.cam, sound: st.sound, playing: st.playing }));
  const setCam = (m) => { st.cam = m; document.querySelectorAll('[data-cam]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cam === m))); controls.enabled = m === 'free'; if (m === 'free') { controls.target.copy(focusNow); } };
  const syncButtons = () => { $('play').textContent = st.playing ? 'Pause' : 'Play'; $('play').setAttribute('aria-label', st.playing ? 'Pause' : 'Play'); $('spd').textContent = st.speed + '×'; $('snd').textContent = st.sound ? 'Sound on' : 'Sound off'; $('snd').setAttribute('aria-pressed', String(st.sound)); };
  $('play').onclick = () => { st.playing = !st.playing; syncButtons(); };
  $('spd').onclick = () => { st.speed = st.speed === 1 ? 2 : st.speed === 2 ? 4 : st.speed === 4 ? 0.5 : 1; syncButtons(); };
  $('snd').onclick = () => { st.sound = !st.sound; sound.start(); sound.setOn(st.sound); syncButtons(); };
  document.querySelectorAll('[data-cam]').forEach(b => b.onclick = () => setCam(b.dataset.cam));
  const jump = (tt) => { st.t = Math.max(0, Math.min(END, tt)); smoke.clear(); lastChuff = null; trees.update(camera, true); };
  chapEl.onclick = (e) => { const b = e.target.closest('button'); if (b) jump(chapters[+b.dataset.i].t); };
  scrub.oninput = () => jump(scrub.value / 1000 * END);
  $('info').onclick = () => { const a = $('about'); const on = !a.classList.contains('on'); a.classList.toggle('on', on); $('info').setAttribute('aria-expanded', String(on)); };
  $('aboutx').onclick = () => { $('about').classList.remove('on'); $('info').setAttribute('aria-expanded', 'false'); };
  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (e.code === 'Space') { e.preventDefault(); $('play').click(); }
    const ci = chapters.findLastIndex(c => c.t <= st.t + 0.5);
    if (e.key === 'ArrowRight') jump(chapters[Math.min(chapters.length - 1, ci + 1)].t);
    if (e.key === 'ArrowLeft') jump(chapters[Math.max(0, st.t - chapters[Math.max(0, ci)].t > 4 ? ci : ci - 1)].t);
  });
  const controls = new OrbitControls(camera, canvas); controls.enabled = false; controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.495; controls.minDistance = 6; controls.maxDistance = 3000;

  // ---- frame loop
  const focusNow = new THREE.Vector3();
  const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3();
  let first = true, lastChuff = null, capIdx = -1, lastClick = 0, millAcc = 0, prevT = -1, whistled = new Set();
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
  let inside = 0, subK = 0, shot0 = 0; const EXPO = 0.92;

  const SUB = +(Q.get('sub') || 4);
  function frame() { const d = Math.min(0.05, clock.getDelta()); film.frame(1, () => step(d), EXPO * (1 + inside * 1.6), st.t); requestAnimationFrame(frame); }
  function step(rdt, tSet) {
    const dt = tSet !== undefined ? tSet - st.t : (st.playing ? rdt * st.speed : 0);
    st.t = Math.min(END, st.t + dt);
    if (RENDER) sound.tAt = st.t;
    if (st.t >= END) st.playing = false, syncButtons();
    const [s, v] = stateAt(st.t);
    cur.s = s; cur.v = v;
    train.place(s, s);
    scene.updateMatrixWorld();

    // express on the up line, timed to pass near Merchiston
    const se = sMeet + vEx * (tMeet - st.t);
    const exOn = se > J - 400 && se - express.length < ENDS && se < ENDS + 400;
    express.v.forEach(x => x.root.visible = exOn);
    if (exOn) express.place(Math.min(se, ENDS + 900), -se);

    // camera
    let sh = 0; while (sh < shots.length - 1 && st.t >= shots[sh + 1].t0) sh++; if (subK > 0) sh = Math.min(sh, shot0); else shot0 = sh;      // never let a cut fall inside one exposure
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
    } else {
      const lp = V(P(s - 6), 2);
      if (!first) { const d = lp.clone().sub(controls.target); camera.position.add(d); controls.target.copy(lp); }
      controls.update(); camera.fov = 50; camera.updateProjectionMatrix();
      const g = getH(camera.position.x, camera.position.z) + 1.5; if (camera.position.y < g) camera.position.y = g;
    }
    prevT = st.t; first = false;

    // lighting follows the view; tunnel darkness
    const ins = bore(camera.position);
    inside += (ins - inside) * Math.min(1, rdt * 4);
    const f = st.cam === 'cine' ? camTgt : focusNow, dist = camera.position.distanceTo(f), fwd = tmp.copy(f).sub(camera.position).normalize();
    const nearC = dist < 130 ? f.clone().lerp(camera.position, 0.25) : f.clone(), midC = camera.position.clone().addScaledVector(fwd, Math.min(dist, 330) * 0.9), farC = camera.position.clone().addScaledVector(fwd, 1900); midC.y = f.y; farC.y = f.y; nearC.y = Math.min(nearC.y, f.y + 20);
    sun.update(subK, nearC, midC, farC, Math.min(110, Math.max(34, dist * 0.62)), dist > 160 ? 520 : 330);
    camera.near = Math.min(3, Math.max(0.35, Math.min(dist * 0.02, (camera.position.y - getH(camera.position.x, camera.position.z)) * 0.08)));
    const cityK = THREE.MathUtils.smoothstep(camera.position.x, 1500, 4200);
    scene.fog.density = 0.000088 + cityK * 0.00010;                       // Auld Reekie's own haze
    scene.fog.color.copy(ATMO.uHaze.value).lerp(new THREE.Color(0.86, 0.87, 0.88), cityK * 0.5);
    const trainInTunnel = s > TUN[0] && s - train.length < TUN[1] + 10;
    loco.glow.intensity = (trainInTunnel ? 9 : 3) * (0.85 + 0.15 * Math.sin(st.t * 23) * Math.sin(st.t * 7));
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
      const joint = Math.floor(s / 13.7);
      if (joint !== lastClick && v > 2) { sound.click(Math.min(1, v / 20) * 0.6 * Math.max(0, 1 - camera.position.distanceTo(P0) / 300)); }
      lastClick = joint;
      [['dep', WAIT - 3.5], ['tun', timeAt(TUN[0] - 160)], ['arr', tArrive - 25]].forEach(([k, tt]) => { if (st.t > tt && st.t - dt <= tt && !whistled.has(k)) { whistled.add(k); sound.whistle(k === 'tun' ? 2.2 : 1.4, 0.22 * Math.max(0.15, 1 - camera.position.distanceTo(P0) / 600)); } });
      if (st.t < 1) whistled.clear();
    }
    sound.ambient(0.06 + Math.min(0.2, camera.position.y - getH(camera.position.x, camera.position.z)) * 0 + 0.04, Math.min(0.5, v / 40) * Math.max(0, 1 - camera.position.distanceTo(P0) / 250));

    // captions & HUD
    let ci = -1; captions.forEach((c, i) => { if (st.t >= c.t0) ci = i; });
    const showCap = ci >= 0 && st.t - captions[ci].t0 < 13 && st.cam !== 'free';
    if (ci !== capIdx) { capIdx = ci; if (ci >= 0) { const c = captions[ci]; cap.querySelector('.when').textContent = c.when; cap.querySelector('h2').textContent = c.title; cap.querySelector('p').textContent = c.text; } }
    cap.classList.toggle('on', showCap);
    if (document.activeElement !== scrub) scrub.value = Math.round(st.t / END * 1000);
    const chi = chapters.findLastIndex(c => c.t <= st.t + 0.5);
    chapEl.querySelectorAll('button').forEach((b, i) => b.classList.toggle('cur', i === chi));
    const miles = Math.max(0, (s - sStart) / 1609.34);
    readout.textContent = `${Math.round(v * 2.237)} mph · ${miles.toFixed(1)} miles from Balerno`;

    terrain.update(camera, RENDER ? 9999 : 6);
    water.update(dt);
    if (RENDER && ci >= 0 && false) { const a = st.t - captions[ci].t0; cap.style.opacity = showCap ? Math.min(1, a / 0.9, (13 - a) / 0.9) : 0; }
  }

  addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); film.resize(); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
  // warm up: build nearby terrain before the reveal
  const s0 = stateAt(st.t); cur.s = s0[0];
  const [p0, q0] = shots[0].fn(0); camera.position.copy(p0); camera.lookAt(q0);
  terrain.update(camera, 9999);
  syncButtons(); setCam(st.cam);
  window.__balerno = { path, V3: THREE.Vector3, film, sun, terrain, D, ENDS, timeAt, st, END, chapters, shots, jump, camera, renderer, cur, scene };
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
    const list = [{ t0: 1.0, len: T0 - 1.2, k: 'title' }, ...captions.map((q, i) => ({ ...q, t0: Math.max(q.t0, i ? 0 : T0 + 0.6), len: i === captions.length - 1 ? Math.max(6, endT - q.t0 - 0.6) : 11, k: 'cap' + i })), { t0: endT, len: 10.6, k: 'end' }];
    return (t) => {
      const q = list.findLast(v => t >= v.t0 && t < v.t0 + v.len); F.uFade.value = Math.min(1, t / 1.4, (END - t) / 1.6); if (!q) { F.uO.value = 0; return; }
      const a = t - q.t0; F.uO.value = Math.max(0, Math.min(1, a / 0.9, (q.len - a) / 0.9)); if (key === q.k) return; key = q.k;
      const W = c.width = film.w, H = c.height = film.h, s = H / 1080; g.clearRect(0, 0, W, H); g.textBaseline = 'alphabetic'; g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 14 * s; g.shadowOffsetY = 1.5 * s;
      if (q.k === 'title') { g.textAlign = 'center'; g.fillStyle = '#f6ecd6'; g.font = `${104 * s}px ${FELL}`; g.fillText('The Balerno Branch', W / 2, H * 0.47); g.font = `italic ${40 * s}px ${FELL}`; g.fillStyle = '#e8c98a'; g.fillText('Balerno to Princes Street by the Water of Leith, summer 1905', W / 2, H * 0.47 + 66 * s); }
      else if (q.k === 'end') { const v = g.createLinearGradient(0, 0, 0, H); v.addColorStop(0, 'rgba(8,9,11,.74)'); v.addColorStop(1, 'rgba(8,9,11,.74)'); g.shadowBlur = 0; g.fillStyle = v; g.fillRect(0, 0, W, H); g.textAlign = 'center'; g.fillStyle = '#e8c98a'; g.font = `italic ${36 * s}px ${FELL}`; g.fillText('Traced from the Ordnance Survey 25-inch maps of the 1890s and 1900s', W / 2, H * 0.36);
        g.fillStyle = '#f1e8d4'; g.font = `400 ${25 * s}px ${SANS}`; ['Map images reproduced with the permission of the National Library of Scotland  ·  maps.nls.uk', 'Terrain: Mapzen / AWS Terrain Tiles, corrected to the heights printed on the maps', 'Stone, slate, ground and sky photographs: Poly Haven (CC0)  ·  Trees: EZ-Tree  ·  three.js', 'Building heights, colours and the train’s timetable are interpretation'].forEach((l, i) => g.fillText(l, W / 2, H * 0.36 + (74 + i * 46) * s)); }
      else { const x = 92 * s, w = 760 * s, y1 = H - 96 * s; g.textAlign = 'left'; g.font = `400 ${26 * s}px ${SANS}`; const L = wrap(q.text, w), y0 = y1 - (L.length - 1) * 37 * s; const v = g.createRadialGradient(x + w * 0.35, y0, 0, x + w * 0.35, y0, w * 0.95); v.addColorStop(0, 'rgba(6,7,9,.52)'); v.addColorStop(1, 'rgba(6,7,9,0)'); g.shadowBlur = 0; g.fillStyle = v; g.fillRect(0, 0, W, H); g.shadowBlur = 12 * s;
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
      frame: (i, fps, N = SUB) => { const t0 = Math.min(END, i / fps); film.frame(N, (k) => { subK = k; const t = Math.min(END, t0 + 0.5 * k / N / fps); step(Math.max(1e-4, t - st.t), t); }, EXPO * (1 + inside * 1.6), t0); titles(t0); return st.t; },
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
