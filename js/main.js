import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { initHeights, getH, Terrain, makeWater, Trees, makeBuildings } from './world.js';
import { Path, buildRailway } from './rail.js';
import { buildTank, buildCoach, buildWagon, buildExpress, buildTender, Train, Smoke } from './trains.js';
import { Sound } from './audio.js';

{
const $ = (id) => document.getElementById(id);
const status = $('status'), barI = document.querySelector('#bar i');
let received = 0;
const TOTAL_GUESS = 6.85e6;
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

async function boot() {
  const [hB, aB, sB, tB, bB] = await Promise.all(['data/height.png', 'data/albedo.jpg', 'data/scene.json', 'data/trees.json', 'data/buildings.json'].map(fetchBytes));
  status.textContent = 'Building the world…'; barI.style.width = '99%';
  await new Promise(r => setTimeout(r, 30));
  const D = asJSON(sB), treesL = asJSON(tB), bldL = asJSON(bB);
  const himg = await asImage(hB, 'image/png'), aimg = await asImage(aB, 'image/jpeg');
  initHeights(himg, D);
  start(D, aimg, treesL, bldL);
}

function start(D, aimg, treesL, bldL) {
  const canvas = $('view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.62;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.4, 32000);

  // ---- sky, sun, haze: a bright summer afternoon, the sun in the south-west
  const sky = new Sky(); sky.scale.setScalar(30000);
  const su = sky.material.uniforms;
  su.turbidity.value = 5.5; su.rayleigh.value = 1.9; su.mieCoefficient.value = 0.006; su.mieDirectionalG.value = 0.82;
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 36), THREE.MathUtils.degToRad(215));
  su.sunPosition.value.copy(sunDir);
  scene.add(sky);
  const pm = new THREE.PMREMGenerator(renderer);
  const skyScene = new THREE.Scene(); const sky2 = sky.clone(); skyScene.add(sky2);
  const env = pm.fromScene(skyScene, 0.02).texture;
  const hazeCol = new THREE.Color(0.66, 0.71, 0.76);
  scene.fog = new THREE.FogExp2(hazeCol.clone(), 0.00017);
  const sun = new THREE.DirectionalLight(0xfff1dc, 3.2);
  sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.5;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xbcd2ec, 0x4f4a38, 1.05); scene.add(hemi);

  // ---- world
  const albedo = new THREE.Texture(aimg); albedo.needsUpdate = true;
  const terrain = new Terrain(scene, albedo, renderer);
  const water = makeWater(scene, D, env);
  const path = new Path(D.track, D.track_step);
  const rail = buildRailway(scene, D, path, renderer);
  makeBuildings(scene, bldL);
  const smoke = new Smoke(scene, 5000);
  const sound = new Sound();

  // ---- trains
  const loco = buildTank('92');
  const consist = [loco, buildCoach('brake'), buildCoach('third'), buildCoach('compo'), buildCoach('third'), buildCoach('brake')];
  const train = new Train(scene, path, consist);
  const ST = Object.fromEntries(D.stations.map(s => [s.name, s]));
  // goods wagons at Balerno
  const wag = [['C R', '#6b6f73'], ['C R', '#6b6f73'], ['COAL', '#7a2b20'], ['C R', '#6b6f73'], ['LIME', '#9a9a8a'], ['COAL', '#3c3c3a']].map(([l, c]) => buildWagon(l, c));
  const yp = rail.yard;
  new Train(scene, yp, wag, { off: 9 }).place(yp.len - 36, 0);
  new Train(scene, yp, [buildWagon('C R', '#5d4a3a', true), buildWagon('C R', '#5d4a3a', true)], { off: -4.5 }).place(yp.len * 0.62 + 10, 0);
  new Train(scene, yp, [buildWagon('COAL', '#3c3c3a'), buildWagon('C R', '#6b6f73'), buildWagon('C R', '#6b6f73')], { off: 4.5 }).place(yp.len - 20, 0);
  // stabled stock at Princes Street
  const ENDS = rail.ENDS;
  new Train(scene, path, [buildCoach('third', true), buildCoach('first', true), buildCoach('third', true), buildCoach('brake', true)], { off: -17 }).place(ENDS - 1.5, 0);
  new Train(scene, path, [buildTank('419')], { off: -24 }).place(ENDS - 1.5, 0);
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
  const head = () => cur.s;
  const rotAround = (o, ang, dist) => { const c = Math.cos(ang), sn = Math.sin(ang); return new THREE.Vector3(o.x + (o.tx * c - o.rx * sn) * dist, o.y, o.z + (o.tz * c - o.rz * sn) * dist); };
  const riverPt = (() => { const R = D.river; return (x, z) => { let b = R[0], bd = 1e18; for (const r of R) { const d = (r[0] - x) ** 2 + (r[2] - z) ** 2; if (d < bd) { bd = d; b = r; } } return b; }; })();
  const via = D.bridges.find(b => b.s1 - b.s0 > 200) || D.bridges[D.bridges.length - 1];
  const viaMid = P((via.s0 + via.s1) / 2);
  const viaRiver = riverPt(viaMid.x, viaMid.z);
  const slatefordCam = (() => { const o = P((via.s0 + via.s1) / 2 - 60, 190); return new THREE.Vector3(o.x, Math.max(getH(o.x, o.z), viaMid.y) + 55, o.z); })();
  const exitPortal = P(TUN[1] - 6);
  const portalCam = (() => { const o = P(TUN[1] + 42, -7); return new THREE.Vector3(o.x, getH(o.x, o.z) + 2.6, o.z); })();
  const hotel = rail.hotel, castle = rail.castle;
  const clearings = [[portalCam.x, portalCam.z, 22]];
  for (let f = 0; f <= 1; f += 0.08) clearings.push([slatefordCam.x + (viaMid.x - slatefordCam.x) * f, slatefordCam.z + (viaMid.z - slatefordCam.z) * f, 32]);
  const trees = new Trees(scene, treesL, clearings);

  const shots = [
    { from: 0, name: 'Balerno', fn: (u) => { const f = P(head() - 6, 0); const ang = THREE.MathUtils.lerp(-2.4, -1.15, u), d = THREE.MathUtils.lerp(160, 26, u ** 0.8), h = THREE.MathUtils.lerp(85, 5, u ** 0.9); return [rotAround(f, ang, d).setY(f.y + h), V(f, 2.5)]; } },
    { s: sStart + 60, fn: (u) => { const f = P(head() - 20); return [rotAround(f, -2.6 + u * 0.4, 70).setY(f.y + 26 + u * 20), V(P(head() + 60), 2)]; } },
    { s: sStart + 900, fn: (u) => { const f = P(head() + 40); return [V(P(head() + 140 - u * 120, -180 + u * 40), 150 - u * 30), V(f, 0)]; } },
    { s: ST['Currie'].s - 260, name: 'Currie', fn: (u) => { const f = P(head() - 8); return [V(P(head() + 6 - u * 30, -24), 5 + u * 5), V(f, 2)]; } },
    { s: ST['Currie'].s + 200, fn: (u) => { const f = P(head()); return [V(P(head() + 150 - u * 30, 30 + u * 20), 55 - u * 10), V(f, 1)]; } },
    { s: ST['Juniper Green'].s - 300, name: 'Juniper Green', fn: (u) => { const f = P(head() - 15); return [rotAround(f, 0.9 + u * 1.4, 70).setY(f.y + 30), V(f, 2)]; } },
    { s: ST['Juniper Green'].s + 260, fn: (u) => { const f = P(head() + 200); return [V(P(head() - 120 + u * 60, 80), 230), V(f, -10)]; } },
    { s: ST['Colinton'].s - 280, name: 'Colinton', fn: (u) => { const f = P(head() + 10); return [V(P(head() - 60 + u * 25, -14 + u * 12), 10 - u * 3), V(f, 2)]; } },
    { s: TUN[0] - 70, name: 'Colinton tunnel', fn: (u) => { const b = P(head() - 15.5); return [V(b, 4.85), V(P(head() + 30), 3.0)]; }, tunnel: true, blend: 1.4 },
    { s: TUN[1] - 20, fn: (u) => [portalCam.clone(), V(P(Math.max(TUN[1] - 6, head() - 8)), 2.2)], cut: true },
    { s: TUN[1] + 160, name: 'Colinton Dell', fn: (u) => { const f = P(head() - 10); return [V(P(head() + 90, 30 - u * 40), 32), V(f, 1)]; } },
    { s: via.s0 - 480, name: 'Slateford', fn: (u) => [slatefordCam.clone(), new THREE.Vector3().lerpVectors(V(viaMid, -6), V(P(head() - 20), 0), 0.35 + 0.3 * u)], cut: true },
    { s: via.s1 + 30, fn: (u) => { const f = P(head() - 10); return [V(P(head() - 60 + u * 140, 90), 60 + u * 80), V(f, 0)]; } },
    { s: ST['Slateford'].s + 500, name: 'Edinburgh', fn: (u) => { const f = P(head()); const c = castle; return [V(P(head() - 150 + u * 50, -110), 160), new THREE.Vector3().lerpVectors(V(f, 0), c, 0.25 + u * 0.15)]; } },
    { s: ST['Merchiston'].s + 120, fn: (u) => { const f = P(head() - 20); return [V(P(head() + 25, 18), 9), V(f, 2.5)]; } },
    { s: ST['Dalry Road'].s - 60, name: 'Princes Street', fn: (u) => { const f = P(head() - 10); return [V(P(head() + 260 - u * 60, -70), 120 - u * 40), new THREE.Vector3().lerpVectors(V(f, 0), hotel, 0.15)]; } },
    { s: ENDS - 300, fn: (u) => { const f = P(head() - 12); return [V(P(head() + 8, -3.5), 3.2), V(f, 2.6)]; } },
    { t: tArrive + 3, fn: (u) => { const c = new THREE.Vector3().lerpVectors(hotel, castle, 0.3); const a = 2.2 + u * 1.2; return [new THREE.Vector3(c.x + Math.cos(a) * (230 + u * 160), c.y + 70 + u * 110, c.z + Math.sin(a) * (230 + u * 160)), c.clone().setY(c.y - 10)]; }, blend: 4 },
  ];
  shots.forEach(sh => { sh.t0 = sh.t ?? (sh.s !== undefined ? timeAt(sh.s) : 0); });
  shots.forEach((sh, i) => { sh.t1 = i < shots.length - 1 ? shots[i + 1].t0 : END; });

  const mi = (ss) => { const q = Math.round((ss - sStart) / 1609.34 * 4) / 4, w = Math.floor(q), f = ['', '¼', '½', '¾'][Math.round((q - w) * 4)]; return `Mile ${w || ''}${f}` || 'Mile 0'; };
  const captions = [
    { t: 0.5, when: 'Summer 1905', title: 'Balerno', text: 'The station sits in a cutting on a curve, with Lanark Road bridging the line at the end of the platform and the goods yard running off towards the river. Westward the line swung north and fell away to rejoin the main line at Ravelrig Junction.' },
    { s: sStart + 1100, when: 'The Water of Leith', title: 'A line built for the mills', text: 'Paper, snuff, flour and leather mills lined the river. The branch opened in 1874 to carry their traffic, and passengers came with it.' },
    { s: ST['Currie'].s - 250, when: mi(ST['Currie'].s), title: 'Currie', text: 'The line keeps to the valley floor, crossing the river on short girder bridges. Beyond the village it runs past the great Kinleith paper mill.' },
    { s: ST['Juniper Green'].s - 280, when: mi(ST['Juniper Green'].s), title: 'Juniper Green', text: 'Mill workers’ cottages by the water, with newer villas for Edinburgh commuters up on the Lanark Road.' },
    { s: ST['Colinton'].s - 270, when: mi(ST['Colinton'].s), title: 'Colinton', text: 'The station sits below the old village and Spylaw Mill. Short engines and short carriages suit the branch’s tight curves.' },
    { s: TUN[0] - 60, when: 'Into the dark', title: 'Colinton tunnel', text: 'A short, curving bore under the village. Today it carries the Water of Leith Walkway and a mural of Robert Louis Stevenson’s “From a Railway Carriage”.' },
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
  const cur = { s: sStart, v: 0 };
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
  let inside = 0;

  const RENDER = new URLSearchParams(location.search).has('render');
  function frame() { step(Math.min(0.05, clock.getDelta())); requestAnimationFrame(frame); }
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
    let sh = 0; while (sh < shots.length - 1 && st.t >= shots[sh + 1].t0) sh++;
    const A = shots[sh], u = THREE.MathUtils.clamp((st.t - A.t0) / Math.max(0.01, A.t1 - A.t0), 0, 1);
    let [p, q] = A.fn(u);
    const B = shots[sh + 1], bl = B ? (B.blend ?? 3.2) : 0;
    if (B && !B.cut && st.t > B.t0 - bl) {
      const k = THREE.MathUtils.smoothstep(st.t, B.t0 - bl, B.t0);
      const [p2, q2] = B.fn(0); p.lerp(p2, k); q.lerp(q2, k);
    }
    if (!A.tunnel) { const g = getH(p.x, p.z) + 2.2; if (p.y < g) p.y = g; }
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
    const f = st.cam === 'cine' ? camTgt : focusNow;
    const span = THREE.MathUtils.clamp(camera.position.distanceTo(f) * 1.1, 140, 900);
    const sc = sun.shadow.camera; sc.left = sc.bottom = -span; sc.right = sc.top = span; sc.near = 1; sc.far = 4000; sc.updateProjectionMatrix();
    sun.target.position.copy(f); sun.position.copy(f).addScaledVector(sunDir, 1600); sun.target.updateMatrixWorld();
    hemi.intensity = 1.05 * (1 - inside * 0.96);
    renderer.toneMappingExposure = 0.62 + inside * 1.2;
    const cityK = THREE.MathUtils.smoothstep(camera.position.x, 2000, 4200);
    scene.fog.density = (0.00017 + cityK * 0.00012) * (1 - inside * 0.9);
    scene.fog.color.copy(hazeCol).lerp(new THREE.Color(0.62, 0.62, 0.62), cityK * 0.35);
    const trainInTunnel = s > TUN[0] && s - train.length < TUN[1] + 10;
    loco.glow.intensity = (trainInTunnel ? 14 : 2) * (0.85 + 0.15 * Math.sin(st.t * 23) * Math.sin(st.t * 7));
    loco.head.intensity = trainInTunnel ? 30 : 0;
    smoke.mat.uniforms.uLight.value = 1 - inside * 0.75 + (trainInTunnel && inside > 0.5 ? 0.12 : 0);
    smoke.mat.uniforms.fogColor.value.copy(scene.fog.color); smoke.mat.uniforms.fogDensity.value = scene.fog.density;
    smoke.mat.uniforms.uScale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));

    // exhaust: four beats per turn of the driving wheels
    const beat = Math.floor(s / (0.76 * Math.PI / 2));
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
    if (dt > 0 && v < 0.2 && Math.random() < dt * 3) { tmp.set(0.08, 3.85, 2.25).applyMatrix4(loco.root.matrixWorld); smoke.emit(tmp.x, tmp.y, tmp.z, 0, 4, 0, { size0: 0.3, size1: 3, life: 2.2, alpha: 0.35, shade: 1 }); }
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

    terrain.update(camera);
    trees.update(camera);
    water.update(dt);
    if (RENDER && ci >= 0) { const a = st.t - captions[ci].t0; cap.style.opacity = showCap ? Math.min(1, a / 0.9, (13 - a) / 0.9) : 0; }
    renderer.render(scene, camera);
  }

  addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
  // warm up: build nearby terrain before the reveal
  const s0 = stateAt(st.t); cur.s = s0[0];
  const [p0, q0] = shots[0].fn(0); camera.position.copy(p0); camera.lookAt(q0);
  terrain.update(camera, 400); trees.update(camera, true);
  syncButtons(); setCam(st.cam);
  window.__balerno = { st, END, chapters, shots, jump, camera, renderer, cur, scene };
  status.textContent = 'Ready.'; barI.style.width = '100%';
  const go = $('go'); go.style.display = 'block'; go.focus();
  const begin = () => { $('intro').classList.add('gone'); hud.classList.add('on'); sound.start(); sound.setOn(st.sound); st.playing = true; syncButtons(); };
  go.onclick = begin;
  if (RENDER) {
    // frame-by-frame film render (driven by render.js): no controls, captions kept, sound scheduled offline
    $('intro').classList.add('gone'); cap.style.transition = 'none';
    sound.startOffline(END + 1); sound.setOn(true); st.playing = true; st.cam = 'cine';
    window.__render = {
      END,
      frame: (i, fps) => { step(1 / fps, Math.min(END, i / fps)); return st.t; },
      audio: async () => {   // 16-bit stereo WAV, returned as base64 chunks
        const buf = await sound.ctx.startRendering();
        const n = buf.length, L = buf.getChannelData(0), R = buf.getChannelData(1);
        const out = new DataView(new ArrayBuffer(44 + n * 4));
        const W = (o, str) => { for (let i = 0; i < str.length; i++) out.setUint8(o + i, str.charCodeAt(i)); };
        W(0, 'RIFF'); out.setUint32(4, 36 + n * 4, true); W(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 2, true);
        out.setUint32(24, buf.sampleRate, true); out.setUint32(28, buf.sampleRate * 4, true); out.setUint16(32, 4, true); out.setUint16(34, 16, true); W(36, 'data'); out.setUint32(40, n * 4, true);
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
