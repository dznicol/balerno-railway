// The railway: alignment, permanent way, structures, stations, landmarks
import { buildRoads } from './roads.js';
import { buildLandmarks } from './landmarks.js';
import { buildCaley, mapper } from './caley.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getH, wallMaterial, gableGeo, stoneMat, surfaceMat, STONE } from './world.js';
import { tex, ballastCanvas, nameboard, tunnelCanvas, stoneCanvas } from './textures.js';

// ---------------------------------------------------------------- path
export class Path {
  constructor(pts, step) {   // pts: [x,y,z] every `step` m
    const n = Math.floor((pts.length - 1) * step) + 1;
    this.n = n; this.len = n - 1;
    this.x = new Float32Array(n); this.y = new Float32Array(n); this.z = new Float32Array(n);
    for (let s = 0; s < n; s++) {   // Catmull-Rom resample to 1 m
      const f = s / step, i = Math.min(pts.length - 2, Math.floor(f)), t = f - i;
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      for (let c = 0; c < 3; c++) {
        const v = 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t * t + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t * t * t);
        (c === 0 ? this.x : c === 1 ? this.y : this.z)[s] = v;
      }
    }
    this.tx = new Float32Array(n); this.tz = new Float32Array(n);
    for (let s = 0; s < n; s++) {
      const a = Math.max(0, s - 2), b = Math.min(n - 1, s + 2);
      const dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a], l = Math.hypot(dx, dz) || 1;
      this.tx[s] = dx / l; this.tz[s] = dz / l;
    }
  }
  // sample with lateral offset (positive = right of travel)
  at(s, off = 0, out = {}) {
    s = Math.max(0, Math.min(this.len - 0.0001, s));
    const i = Math.floor(s), t = s - i;
    const L = (a) => a[i] * (1 - t) + a[i + 1] * t;
    let tx = L(this.tx), tz = L(this.tz); const l = Math.hypot(tx, tz); tx /= l; tz /= l;
    const rx = -tz, rz = tx;
    out.x = L(this.x) + rx * off; out.y = L(this.y); out.z = L(this.z) + rz * off;
    out.tx = tx; out.tz = tz; out.rx = rx; out.rz = rz;
    return out;
  }
  slope(s) { const a = this.at(s - 3), b = this.at(s + 3); return (b.y - a.y) / 6; }
}

// sweep a 2D profile [[lateral, dy], ...] along the path
export function sweep(path, s0, s1, step, profile, offFn = () => 0, opts = {}) {
  const pos = [], uv = [], idx = [], o = {};
  const np = profile.length;
  let row = 0;
  const vScale = opts.vScale || 4;
  for (let s = s0; ; s += step) {
    const ss = Math.min(s, s1);
    const off = offFn(ss), wscale = opts.widthFn ? opts.widthFn(ss) : 1;
    path.at(ss, off, o);
    let acc = 0;
    for (let k = 0; k < np; k++) {
      const [lx, dy] = profile[k];
      const lat = lx * wscale;
      pos.push(o.x + o.rx * lat, o.y + dy + (opts.yFn ? opts.yFn(ss, lat) : 0), o.z + o.rz * lat);
      if (k) acc += Math.hypot(profile[k][0] - profile[k - 1][0], profile[k][1] - profile[k - 1][1]);
      uv.push(acc / (opts.uScale || 4), ss / vScale);
    }
    if (row) for (let k = 0; k < np - 1; k++) {
      const a = (row - 1) * np + k, b = row * np + k;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    row++;
    if (ss >= s1) break;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- build everything
// merge static meshes added since `from` into one mesh per material per 1 km cell
function mergeStatic(scene, from, cell = 1000) {
  const added = scene.children.slice(from);
  const buckets = new Map(), drop = [];
  scene.updateMatrixWorld(true);
  for (const root of added) {
    if (root.isInstancedMesh || root.isPoints || root.isLine || root.isLineSegments || root.isLight) continue;
    let ok = true; root.traverse(o => { if (o.isLight || o.isInstancedMesh) ok = false; });
    if (!ok) continue;
    root.traverse(o => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? null : o.material; if (!mats) return;
      let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      g.computeBoundingBox(); const c = g.boundingBox.getCenter(new THREE.Vector3());
      const key = mats.uuid + ':' + Math.floor(c.x / cell) + ':' + Math.floor(c.z / cell) + ':' + o.castShadow;
      if (!buckets.has(key)) buckets.set(key, { m: mats, gs: [], cast: o.castShadow, recv: o.receiveShadow });
      buckets.get(key).gs.push(g);
    });
    drop.push(root);
  }
  drop.forEach(o => scene.remove(o));
  for (const b of buckets.values()) {
    const me = new THREE.Mesh(mergeGeometries(b.gs), b.m); me.castShadow = b.cast; me.receiveShadow = b.recv; scene.add(me);
  }
}

export function buildRailway(scene, D, path, renderer, bld) {
  const startChildren = scene.children.length;
  const L = path.len, J = D.junction, TUN = D.tunnel;
  const st = Object.fromEntries(D.stations.map(s => [s.name, s]));
  const ENDS = L - 58;   // buffer stops at Princes Street
  const out = { ENDS, tracks: [], lights: [] };

  // ---- track layout: each track = { s0, s1, off(s) }
  const ramp = (s, a, b) => { const t = Math.min(1, Math.max(0, (s - a) / (b - a))); return t * t * (3 - 2 * t); };
  const tracks = [];
  tracks.push({ s0: 0, s1: ENDS, off: () => 0, main: true });                                  // the running line
  tracks.push({ s0: J - 60, s1: ENDS, off: s => 3.65 * ramp(s, J - 60, J - 10) });           // second main line track
  const bal = st['Balerno'];
  tracks.push({ s0: bal.s - 75, s1: bal.s + 70, off: s => -4.2 * ramp(s, bal.s - 75, bal.s - 45) * (1 - ramp(s, bal.s + 40, bal.s + 70)) });  // Balerno run-round loop
  const cur = st['Currie'], loopC = s => -4.0 * ramp(s, cur.s - 105, cur.s - 65) * (1 - ramp(s, cur.s + 65, cur.s + 105));
  tracks.push({ s0: cur.s - 105, s1: cur.s + 105, off: loopC });     // Currie: the branch's only crossing loop
  // goods yard: a trailing spur running south-west from the station (as on the OS 25-inch map)
  const yp = new Path(D.yard, 4), YL = yp.len;
  out.yard = yp;
  tracks.push({ p: yp, s0: 14, s1: YL - 6, off: () => 0 });
  tracks.push({ p: yp, s0: 60, s1: YL - 14, off: s => 4.5 * ramp(s, 60, 90) });     // coal road
  tracks.push({ p: yp, s0: 80, s1: YL - 30, off: s => 9 * ramp(s, 80, 115) });      // coal drops
  tracks.push({ p: yp, s0: 70, s1: YL - 40, off: s => -4.5 * ramp(s, 70, 100) });   // goods shed road
  // four more running lines from Dalry Junction, then the seven platform roads and the carriage sidings of the 1901 station plan
  const TM = D.terminus, tab = (t) => { const a = t[0][0], n = t.length - 1; return (q) => { const f = Math.min(n, Math.max(0, (q - a) / 4)), i = Math.min(n - 1, Math.floor(f)); return t[i][1] + (t[i + 1][1] - t[i][1]) * (f - i); }; };
  const road = {}; for (const k in TM.roads) { const t = TM.roads[k]; road[k] = { s0: t[0][0], s1: t[t.length - 1][0], off: tab(t) }; } road.main = { s0: 0, s1: ENDS, off: () => 0 }; out.road = road;
  const DJ = L - 1100, RUN = [[-3.65, 0, 272], [-7.3, 80, 256], [-10.95, 160, 216], [7.3, 120, 272]];
  for (const [o, a, e] of RUN) tracks.push({ s0: DJ + a, s1: 12000 + e, off: s => o + (o < 0 ? 3.65 : -3.65) * (1 - ramp(s, DJ + a, DJ + a + 50)) });
  tracks[1].s1 = road.b2r.s0 + 4; for (const k in road) if (k !== 'main') tracks.push(road[k]); const carr = TM.carriage.map(t => ({ s0: t[0][0], s1: t[t.length - 1][0], off: tab(t) })); tracks.push(...carr);
  out.tracks = tracks; out.carriage = carr;
  const fanOffsets = { a: -24, b: -17, c: -10, d: 11, e: 18 };

  // ---- materials
  const ballastT = tex(ballastCanvas()); ballastT.repeat.set(1, 1);
  const ballastM = new THREE.MeshStandardMaterial({ map: ballastT, roughness: 1, color: 0xb0a898 });
  const railM = new THREE.MeshStandardMaterial({ color: 0x8a8580, metalness: 0.85, roughness: 0.32 });
  const railSideM = new THREE.MeshStandardMaterial({ color: 0x4a3326, roughness: 0.9 });
  const sleeperM = new THREE.MeshStandardMaterial({ color: 0x3b3027, roughness: 0.95 });
  const ironM = new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.6, metalness: 0.5 });
  const oxideM = new THREE.MeshStandardMaterial({ color: 0x4a2f28, roughness: 0.7, metalness: 0.2 });
  const stoneM = stoneMat([146, 132, 108], { ashlar: true });
  const darkStoneM = stoneMat([118, 108, 94], { soot: 0.6, seed: 9 });
  const redStoneM = stoneMat([148, 104, 86], { grain: 0.45, ashlar: true });
  const woodM = new THREE.MeshStandardMaterial({ color: 0x6e5a44, roughness: 0.9 });
  const creamM = new THREE.MeshStandardMaterial({ color: 0xd9cfb6, roughness: 0.8 });
  const slateM = surfaceMat('slate', [86, 88, 94], 2.5, { rough: 0.6, side: THREE.DoubleSide, soot: 0.3 });
  const brickM = surfaceMat('ashlar', [128, 74, 56], 0.9, { soot: 0.6 });
  const frameM = new THREE.MeshStandardMaterial({ color: 0x2c2e31, roughness: 0.6, metalness: 0.4 });
  out.mats = { stoneM, darkStoneM, ironM, woodM };
  [ballastM, railM, railSideM, oxideM, stoneM, darkStoneM, redStoneM, ironM, frameM].forEach(m => m.side = THREE.DoubleSide);

  const add = (g, m, cast = true, recv = true) => { const me = new THREE.Mesh(g, m); me.castShadow = cast; me.receiveShadow = recv; scene.add(me); return me; };
  const inTunnel = s => s > TUN[0] - 2 && s < TUN[1] + 2;

  // ---- ballast
  const single = [[-2.9, -1.3], [-1.75, 0], [1.75, 0], [2.9, -1.3]];
  const dbl = [[-2.9, -1.3], [-1.75, 0], [5.4, 0], [6.55, -1.3]];
  add(sweep(path, 0, J - 60, 2, single, () => 0, { uScale: 2.5, vScale: 2.5 }), ballastM, false);
  add(sweep(path, J - 62, L - 1100, 2, dbl, () => 0, { uScale: 2.5, vScale: 2.5 }), ballastM, false);
  // yards: wide slabs
  add(sweep(path, bal.s - 85, bal.s + 80, 2, [[-7.4, -0.8], [-6.4, 0], [2.9, 0], [3.9, -0.8]], () => 0, { uScale: 2.5, vScale: 2.5 }), ballastM, false);
  add(sweep(yp, 10, YL, 2, [[-8.5, -0.8], [-7.5, 0], [12.5, 0], [13.5, -0.8]], s => 0, { uScale: 2.5, vScale: 2.5 }), ballastM, false);
{ const at_ = tracks.filter(t => !t.p && t.s1 > L - 1100), ext = (q, k) => { let m = k < 0 ? 0 : 3.65; for (let u = -16; u <= 16; u += 4) for (const t of at_) if (q + u >= t.s0 && q + u <= t.s1) m = k < 0 ? Math.min(m, t.off(q + u)) : Math.max(m, t.off(q + u)); return m + k * 1.95; };
    add(sweep(path, L - 1101, ENDS + 4, 4, [-1, -0.8, -0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6, 0.8, 1].map(v => [v, 0]), q => (ext(q, -1) + ext(q, 1)) / 2, { uScale: 0.0833, vScale: 2.5, widthFn: q => (ext(q, 1) - ext(q, -1)) / 2 }), ballastM, false); }

  // ---- rails + sleepers
  const railProf = (c) => [[c - 0.036, 0.13], [c - 0.036, 0.29], [c + 0.036, 0.29], [c + 0.036, 0.13]];
  const sleeperPos = [];
  const railGeos = [], railSideGeos = [];
  tracks.forEach(tr => {
    const pp = tr.p || path;
    for (const c of [-0.7525, 0.7525]) {
      railGeos.push(sweep(pp, tr.s0, tr.s1, 2, [[c - 0.036, 0.29], [c + 0.036, 0.29]], s => tr.off(s)));
      railSideGeos.push(sweep(pp, tr.s0, tr.s1, 2, [[c - 0.04, 0.12], [c - 0.036, 0.29], [c + 0.036, 0.29], [c + 0.04, 0.12]], s => tr.off(s)));
    }
    for (let s = tr.s0 + 0.4; s < tr.s1; s += 0.82) sleeperPos.push([s, tr.off(s), pp]);
  });
  add(mergeGeometries(railSideGeos), railSideM, false);
  add(mergeGeometries(railGeos), railM, false);
  const sl = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.13, 0.26), sleeperM, sleeperPos.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), o = {};
  sleeperPos.forEach(([s, off, pp], i) => {
    pp.at(s, off, o);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(o.tx, o.tz));
    m4.compose(v3.set(o.x, o.y + 0.07, o.z), q, one); sl.setMatrixAt(i, m4);
  });
  sl.receiveShadow = true; scene.add(sl);

  // buffer stops
  const bufG = mergeGeometries([new THREE.BoxGeometry(2.4, 0.45, 0.4).translate(0, 1.05, 0), new THREE.BoxGeometry(0.25, 1.1, 1.6).translate(-0.75, 0.55, -0.6), new THREE.BoxGeometry(0.25, 1.1, 1.6).translate(0.75, 0.55, -0.6)]);
  const bufM = new THREE.MeshStandardMaterial({ color: 0x7a1d1d, roughness: 0.7 });
  const placeAt = (obj, s, off, yaw = 0, dy = 0) => { path.at(s, off, o); obj.position.set(o.x, o.y + dy, o.z); obj.rotation.y = Math.atan2(o.tx, o.tz) + yaw; scene.add(obj); return obj; };
  tracks.filter(t => t.s1 >= ENDS - 1).forEach(t => placeAt(new THREE.Mesh(bufG, bufM), ENDS + 1, t.off(ENDS), 0, 0.1));
  const placeOn = (pp, obj, s, off, yaw = 0, dy = 0) => { pp.at(s, off, o); obj.position.set(o.x, o.y + dy, o.z); obj.rotation.y = Math.atan2(o.tx, o.tz) + yaw; scene.add(obj); return obj; };
  [[YL - 6, 0], [YL - 14, 4.5], [YL - 30, 9], [YL - 40, -4.5]].forEach(([s, off]) => placeOn(yp, new THREE.Mesh(bufG, bufM), s + 1, off, 0, 0.1));

  // ---- platforms & stations
  const platM = surfaceMat('gravel', [128, 120, 104], 1.3, { side: THREE.DoubleSide, soot: 0.6 });
  const copeM = surfaceMat('ashlar', [168, 160, 142], 1.8, { side: THREE.DoubleSide, soot: 0.35, grain: 0.5 });
  const platform = (s0, s1, offFn, side, width = 5) => {
    const e = 1.55, sg = side;
    const prof = [[e, -1.2], [e, 0.82], [e + 0.45, 0.95], [e + width, 0.95], [e + width, -1.6]].map(([a, b]) => [a * sg, b]);
    if (sg < 0) prof.reverse();
    add(sweep(path, s0, s1, 2, prof, offFn), platM);
    for (const s of [s0, s1]) { path.at(s, offFn(s) + sg * (e + width / 2), o); const c = new THREE.Mesh(new THREE.BoxGeometry(width, 2.4, 0.35), stoneM); c.position.set(o.x, o.y - 0.27, o.z); c.rotation.y = Math.atan2(o.tx, o.tz); c.castShadow = c.receiveShadow = true; scene.add(c); }
    add(sweep(path, s0, s1, 2, [[e * sg, 0.82], [(e + 0.5) * sg, 0.97]].sort((a, b) => a[0] - b[0]), offFn), copeM, false);
  };
  const building = (s, lateral, len, dep, h, opts = {}) => {
    path.at(s, lateral, o);
    const grp = new THREE.Group();
    const wallM = opts.wall || stoneM;
    const body = new THREE.Mesh(new THREE.BoxGeometry(dep, h + 1.5, len), wallM); body.position.y = (h + 1.5) / 2 - 1.5; grp.add(body);
    const roof = new THREE.Mesh(gableGeo(), slateM); const ri = opts.rise || 0.45; roof.scale.set(len + 0.8, dep * ri, dep + 0.8); roof.rotation.y = Math.PI / 2; roof.position.y = h; grp.add(roof);
    // windows & doors as dark insets on the platform side
    const winM = new THREE.MeshStandardMaterial({ color: 0x1f2328, roughness: 0.3, metalness: 0.2 });
    const n = Math.max(2, Math.floor(len / 3.2));
    const sideX = (opts.face || 1) * (dep / 2 + 0.03);
    for (let k = 0; k < n; k++) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(1.1, k % 3 === 1 ? 2.4 : 1.6), k % 3 === 1 ? woodM : winM);
      w.position.set(sideX, k % 3 === 1 ? 1.2 : 1.8, -len / 2 + (k + 0.5) * len / n); w.rotation.y = sideX > 0 ? Math.PI / 2 : -Math.PI / 2; grp.add(w);
    }
    if (opts.canopy) {   // timber canopy with valance on iron columns
      const cw = opts.canopy;
      const cg = new THREE.Mesh(new THREE.BoxGeometry(cw, 0.25, len * 0.9), new THREE.MeshStandardMaterial({ color: 0x6d6457, roughness: 0.8 }));
      cg.position.set((opts.face || 1) * (dep / 2 + cw / 2), 3.6, 0); grp.add(cg);
      const val = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.5, len * 0.9), creamM); val.position.set((opts.face || 1) * (dep / 2 + cw), 3.3, 0); grp.add(val);
      for (let k = 0; k < 5; k++) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 3.6, 8), ironM); c.position.set((opts.face || 1) * (dep / 2 + cw - 0.6), 1.8, -len * 0.4 + k * len * 0.2); grp.add(c); }
    }
    if (opts.wood) {   // dark framing, plinth, brick chimney
      const T = new THREE.MeshStandardMaterial({ color: 0x4a2a1c, roughness: 0.8 });
      for (const y of [0.35, 1.05, h - 0.15]) { const b = new THREE.Mesh(new THREE.BoxGeometry(dep + 0.08, 0.14, len + 0.08), T); b.position.y = y; grp.add(b); }
      for (const x of [-1, 1]) for (let k = 0; k <= 6; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.1, h, 0.14), T); b.position.set(x * (dep / 2 + 0.02), h / 2, -len / 2 + k * len / 6); grp.add(b); }
    }
    for (const z of (len > 14 ? [-0.3, 0.28] : [0.2])) { const c = new THREE.Mesh(new THREE.BoxGeometry(0.7, dep * ri + 1.4, 1.1), brickM); c.position.set(0, h + (dep * ri + 1.4) / 2 - 0.2, z * len); grp.add(c); }
    grp.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    grp.position.set(o.x, o.y + 0.95, o.z); grp.rotation.y = Math.atan2(o.tx, o.tz);
    scene.add(grp); return grp;
  };
  // the branch's station buildings, after the Juniper Green postcard: long and low, rendered walls, tall sashes, and the slates carried
  // out over the platform to a toothed valance
  const sashT = (() => { const c = document.createElement('canvas'); c.width = 128; c.height = 192; const g = c.getContext('2d'); g.fillStyle = '#efe9d8'; g.fillRect(0, 0, 128, 192); for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) { const v = g.createLinearGradient(0, j * 46, 40, j * 46 + 46); v.addColorStop(0, '#4b5356'); v.addColorStop(1, '#1b2022'); g.fillStyle = v; g.fillRect(9 + i * 38, 9 + j * 45 + (j > 1 ? 3 : 0), 33, 38); } return tex(c, { repeat: false }); })();
  const stationHouse = (s, lateral, len, face) => {
    path.at(s, lateral, o); const g = new THREE.Group(), dep = 5, h = 3.5, ov = 2.1, rise = 2.3, F = dep / 2, put = (geo, m, x, y, z) => { const q = new THREE.Mesh(geo, m); q.position.set(x, y, z); q.castShadow = q.receiveShadow = true; g.add(q); return q; };   // local +x faces the platform
    const wallR = new THREE.MeshStandardMaterial({ color: 0xb5a786, roughness: 0.95 }), dado = new THREE.MeshStandardMaterial({ color: 0x6b4a35, roughness: 0.8 }), sash = new THREE.MeshStandardMaterial({ map: sashT, roughness: 0.35 }), dark = new THREE.MeshStandardMaterial({ color: 0x15130f, roughness: 1 }), enam = ['#e8e2cf', '#23406b', '#8c2a22', '#d9c27a'].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.4 }));
    put(new THREE.BoxGeometry(dep, h + 1.5, len), wallR, 0, (h - 1.5) / 2, 0); put(new THREE.BoxGeometry(0.3, 0.85, len), wallR, F - 0.15, h + 0.35, 0); put(new THREE.BoxGeometry(dep + 0.08, 0.95, len + 0.08), dado, 0, 0.47, 0);
    const P = [], q4 = (a, b, c, d) => P.push(...a, ...b, ...c, ...a, ...c, ...d), L2 = len / 2 + 0.5, sl = rise / (F + 0.3), fe = h + rise - sl * (F + ov) * 0.72, be = h - 0.1; q4([F + ov, fe, -L2], [F + ov, fe, L2], [0, h + rise, L2], [0, h + rise, -L2]); q4([0, h + rise, -L2], [0, h + rise, L2], [-F - 0.4, be, L2], [-F - 0.4, be, -L2]);
    const R = new THREE.BufferGeometry(); R.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); R.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); R.computeVertexNormals(); put(R, slateM, 0, 0, 0);
    for (const z of [-len / 2, len / 2]) { const t = new THREE.Shape(); t.moveTo(-F, h - 0.1); t.lineTo(F, h - 0.1); t.lineTo(F, h + rise * 0.345); t.lineTo(0, h + rise - 0.06); t.lineTo(-F, h - 0.02); const m = put(new THREE.ShapeGeometry(t), new THREE.MeshStandardMaterial({ color: 0xb5a786, roughness: 0.95, side: THREE.DoubleSide }), 0, 0, z); }
    put(new THREE.BoxGeometry(0.3, 0.16, 2 * L2), ironM, 0, h + rise + 0.03, 0);
    { const t = new THREE.Shape(), n = Math.round(2 * L2 / 0.44), w = 2 * L2 / n; t.moveTo(-L2, 0); for (let k = 0; k < n; k++) { const x = -L2 + k * w; t.lineTo(x, -0.26); t.lineTo(x + w * 0.3, -0.3); t.lineTo(x + w * 0.5, -0.56); t.lineTo(x + w * 0.7, -0.3); t.lineTo(x + w, -0.26); } t.lineTo(L2, 0); for (let k = 0; k < n; k++) { const c = new THREE.Path(); c.absarc(-L2 + (k + 0.5) * w, -0.2, 0.065, 0, 6.3); t.holes.push(c); } const v = put(new THREE.ExtrudeGeometry(t, { depth: 0.05, bevelEnabled: false, curveSegments: 5 }), creamM, F + ov, fe + 0.03, 0); v.rotation.y = -Math.PI / 2; }
    for (let z = -L2 + 0.6; z < L2; z += 3) { const b = put(new THREE.BoxGeometry(ov, 0.1, 0.12), creamM, F + ov / 2, fe + 0.1, z), c = put(new THREE.BoxGeometry(1.5, 0.09, 0.1), creamM, F + 0.55, fe - 0.45, z); c.rotation.z = 0.75; }
    const nB = Math.floor(len / 2.35); for (let k = 0; k < nB; k++) { const z = -len / 2 + (k + 0.5) * len / nB, r = k % 6;
      if (r === 3) { const t = new THREE.Shape(); t.moveTo(-0.85, 0); t.lineTo(-0.85, 1.75); t.absarc(0, 1.75, 0.85, Math.PI, 0, true); t.lineTo(0.85, 0); const d = put(new THREE.ShapeGeometry(t, 14), dark, F + 0.06, 0, z); d.rotation.y = Math.PI / 2; }      // the arched way through to the booking hall
      else if (r === 1) { put(new THREE.BoxGeometry(0.08, 2.3, 1.05), woodM, F + 0.03, 1.15, z); put(new THREE.BoxGeometry(0.14, 0.12, 1.3), creamM, F + 0.04, 2.36, z); }
      else { const n = r === 4 ? 2 : 1; for (let j = 0; j < n; j++) { const w = put(new THREE.PlaneGeometry(1.0, 1.65), sash, F + 0.06, 1.85, z + (j - (n - 1) / 2) * 1.04); w.rotation.y = Math.PI / 2; } put(new THREE.BoxGeometry(0.16, 0.1, n * 1.1), creamM, F + 0.06, 0.99, z); if (r !== 4) put(new THREE.BoxGeometry(0.05, 0.8, 0.55), enam[k % 4], F + 0.03, 1.75, z + 0.95); } }
    { const c = put(new THREE.CylinderGeometry(0.36, 0.36, 0.12, 24), enam[0], F + 0.1, 2.65, -len * 0.17); c.rotation.z = Math.PI / 2; } put(new THREE.BoxGeometry(0.5, 1.6, 0.5), dado, F + 0.35, 0.8, len * 0.2); for (const z of [-0.33, 0.12]) { const b = put(new THREE.BoxGeometry(0.5, 0.1, 1.9), woodM, F + 0.45, 0.45, z * len); put(new THREE.BoxGeometry(0.06, 0.5, 1.9), woodM, F + 0.22, 0.75, z * len); }
    for (const z of [-0.3, 0.05, 0.34]) { put(new THREE.BoxGeometry(0.75, 1.7, 1.1), faceStone, -0.2, h + rise + 0.45, z * len); put(new THREE.BoxGeometry(0.9, 0.14, 1.25), faceStone, -0.2, h + rise + 1.3, z * len); }
    g.position.set(o.x, o.y + 0.95, o.z); g.rotation.y = Math.atan2(o.tx, o.tz) + (face > 0 ? Math.PI : 0); scene.add(g);
  };
  const faceStone = surfaceMat('ashlar', [150, 134, 108], 1.5, { soot: 0.7 });
  // posts and two rails following the ground between points given along and across the line
  const railFence = (pts, hgt = 1.15) => { const rail = [], v = new THREE.Vector3(); let last = null; for (let k = 0; k < pts.length - 1; k++) { const [a, b] = [pts[k], pts[k + 1]], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2.1)); for (let j = k ? 1 : 0; j <= n; j++) { path.at(a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n, o); const p = new THREE.Vector3(o.x, getH(o.x, o.z), o.z); rail.push(new THREE.BoxGeometry(0.12, hgt + 0.4, 0.12).translate(p.x, p.y + hgt / 2 - 0.2, p.z)); if (last) for (const y of [0.5, 0.95]) { const l = p.distanceTo(last), B = new THREE.BoxGeometry(0.05, 0.11, l); v.copy(p).sub(last); B.rotateX(-Math.asin(v.y / l)); B.rotateY(Math.atan2(v.x, v.z)); rail.push(B.translate((p.x + last.x) / 2, (p.y + last.y) / 2 + hgt * y, (p.z + last.z) / 2)); } last = p; } } add(mergeGeometries(rail), woodM, true); };
  // Balerno: the station master's house up on the bank, a fence hung with enamel signs, a flower bank, and the railed path down to the platform
  const balernoBank = (S) => {
    const rub = surfaceMat('rubble', [134, 122, 100], 2.2, { soot: 0.6 }), G = new THREE.Group(), put = (g, m, x, y, z, ry = 0) => { const q = new THREE.Mesh(g, m); q.position.set(x, y, z); q.rotation.y = ry; q.castShadow = q.receiveShadow = true; G.add(q); return q; }, winM = new THREE.MeshStandardMaterial({ map: sashT, roughness: 0.35 });
    path.at(S.s + 22, 17.8, o); const gy = getH(o.x, o.z) + 0.2; G.position.set(o.x, gy, o.z); G.rotation.y = Math.atan2(o.tx, o.tz); scene.add(G);      // local z along the line, x away from the platform on the left
    const body = (x, z, L, W, H, rh, ax) => { const s = ax ? [W, H + 3, L] : [L, H + 3, W]; put(new THREE.BoxGeometry(...s), rub, x, (H - 3) / 2, z); const r = put(gableGeo(), slateM, x, H, z, ax ? Math.PI / 2 : 0); r.scale.set(L + 0.5, rh, W + 0.7); for (const e of [-1, 1]) { const t = new THREE.Shape(); t.moveTo(-W / 2, 0); t.lineTo(W / 2, 0); t.lineTo(0, rh * 0.97); const g = new THREE.ExtrudeGeometry(t, { depth: 0.35, bevelEnabled: false }); ax ? put(g, rub, x, H, z + (e > 0 ? L / 2 - 0.35 : -L / 2)) : put(g, rub, x + (e > 0 ? L / 2 - 0.35 : -L / 2), H, z, Math.PI / 2); } };
    const stack = (x, y, z, h) => { put(new THREE.BoxGeometry(1.0, h, 1.0), faceStone, x, y + h / 2, z); put(new THREE.BoxGeometry(1.2, 0.18, 1.2), faceStone, x, y + h, z); for (const e of [-0.25, 0.25]) put(new THREE.CylinderGeometry(0.12, 0.14, 0.6, 8), brickM, x, y + h + 0.35, z + e); };
    body(0, 1, 13.5, 7.2, 4.0, 4.4, true); body(3.6, -3.2, 5.5, 4.6, 2.9, 2.6, false); body(-5.2, -2, 5, 4.5, 3, 2.2, false); stack(0, 7.4, 7.2, 2.0); stack(0, 7.4, -5.2, 2.0); stack(3.2, 4.6, -3.2, 2.6);
    for (const [x, y, z, ry, wd, h] of [[3.64, 1.9, 4.8, Math.PI / 2, 1, 1.6], [3.64, 1.9, 1.4, Math.PI / 2, 1, 1.6], [-1.6, 1.9, 7.78, 0, 1, 1.6], [1.6, 1.9, 7.78, 0, 1, 1.6], [0, 5.3, 7.78, 0, 0.9, 1.4], [-1.6, 1.9, -5.78, Math.PI, 1, 1.6], [0, 5.3, -5.78, Math.PI, 0.9, 1.4], [6.38, 1.7, -3.2, Math.PI / 2, 1, 1.4], [-3.64, 1.9, 4, -Math.PI / 2, 1, 1.6]]) { put(new THREE.BoxGeometry(wd + 0.3, h + 0.3, 0.06), creamM, x, y, z, ry); put(new THREE.PlaneGeometry(wd, h), winM, x + Math.sin(ry) * 0.05, y, z + Math.cos(ry) * 0.05, ry); }
    // the close-boarded fence along the top of the bank, and its signs
    const sign = (t, bg, fg) => { const c = document.createElement('canvas'); c.width = 256; c.height = 160; const g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, 256, 160); g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(8, 8, 240, 144); g.fillStyle = fg; g.textAlign = 'center'; t.forEach((l, i) => { g.font = `bold ${t.length > 1 ? 46 : 66}px Georgia, serif`; g.fillText(l, 128, t.length > 1 ? 70 + i * 56 : 104, 220); }); return new THREE.MeshStandardMaterial({ map: tex(c, { repeat: false }), roughness: 0.35 }); };
    const signs = [sign(['PEARS’', 'SOAP'], '#1d3f74', '#f2ead2'), sign(['TOURIST', 'TICKETS'], '#f0e6cc', '#7a1f1a'), sign(['COALS'], '#14171a', '#f0e6cc'), sign(['EXCURSIONS', 'DAILY'], '#8c2a22', '#f2ead2'), sign(['FINE TEAS'], '#2f5a38', '#f2ead2')], pales = [];
    let k = 0; const top = [[S.s + 34, 12.5], [S.s + 30, 12.6], [S.s + 12, 13.2], [S.s - 2, 13.4], [S.s - 30, 13.6]]; for (let i = 0; i + 1 < top.length; i++) { const [a, b] = [top[i], top[i + 1]], n = Math.round(Math.abs(b[0] - a[0]) / 2.2); for (let j = 0; j < n; j++) { const at2 = (t) => { path.at(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, o); return new THREE.Vector3(o.x, getH(o.x, o.z), o.z); }, p = at2(j / n), q = at2((j + 1) / n), l = Math.hypot(q.x - p.x, q.z - p.z), ry = Math.atan2(-(q.z - p.z), q.x - p.x), y = (p.y + q.y) / 2; pales.push(new THREE.BoxGeometry(l + 0.03, 1.9, 0.06).rotateY(ry).translate((p.x + q.x) / 2, y + 0.65, (p.z + q.z) / 2)); if (S.s + 42 > a[0] + (b[0] - a[0]) * j / n && k < 22 && j % 5 !== 4) { path.at(a[0] + (b[0] - a[0]) * (j + 0.5) / n, 0, o); const nx = o.x - (p.x + q.x) / 2, nz = o.z - (p.z + q.z) / 2, d = Math.hypot(nx, nz), m = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.05, 0.03), signs[(k * 3 + i) % 5]); m.position.set((p.x + q.x) / 2 + nx / d * 0.07, y + 0.95, (p.z + q.z) / 2 + nz / d * 0.07); m.rotation.y = Math.atan2(nx, nz); m.castShadow = true; scene.add(m); k++; } } }
    add(mergeGeometries(pales), creamD); railFence([[S.s + 34, 9.7], [S.s + 30, 9.3], [S.s + 12, 7.4], [S.s + 6, 7.0]]); railFence([[S.s + 33, 7.5], [S.s + 30, 7.2], [S.s + 16, 6.9]]);
    // flowers and shrubs on the bank
    const F = [], h1 = (v) => { const t = Math.sin(v * 127.1) * 43758.5; return t - Math.floor(t); }; for (let i = 0; i < 4200; i++) { const u = S.s + 1 + h1(i) * 40, lt = 8.9 + h1(i * 2.1) * 3.6; if (u > S.s + 9 && lt < 9.9) continue; path.at(u, lt, o); F.push([o.x, getH(o.x, o.z), o.z, h1(i * 5.3) > 0.3 ? 0.13 + 0.2 * h1(i * 3.7) ** 2 : 0.045 + 0.045 * h1(i * 3.7), h1(i * 5.3)]); } const im = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }), F.length), m4 = new THREE.Matrix4(), C = new THREE.Color(), pal = [0xd8d2c0, 0xb86a80, 0x4f7034, 0x3f5a2c, 0x456230, 0x5a7a3a, 0x4a6a30, 0x587236]; F.forEach((p, i) => { im.setMatrixAt(i, m4.compose(new THREE.Vector3(p[0], p[1] + (p[4] > 0.3 ? p[3] * 0.4 : 0.22 + 0.12 * h1(i * 9.1)), p[2]), new THREE.Quaternion(), new THREE.Vector3(p[3], p[3] * 0.8, p[3]))); im.setColorAt(i, C.setHex(p[4] > 0.3 ? pal[2 + Math.floor(h1(i * 7.7) * 6)] : pal[h1(i * 7.7) > 0.35 ? 0 : 1])); }); im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im);
  };
  const plankT = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 256; const g = c.getContext('2d'); for (let k = 0; k < 16; k++) { const v = 205 + Math.sin(k * 12.9) * 22; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(k * 16, 0, 16, 256); g.fillStyle = 'rgba(40,30,20,.75)'; g.fillRect(k * 16, 0, 1.6, 256); for (let j = 0; j < 14; j++) { g.fillStyle = `rgba(70,55,35,${0.05 + 0.06 * Math.abs(Math.sin(k * 7 + j * 3))})`; g.fillRect(k * 16 + (j * 5) % 14, 0, 1, 256); } } const t = tex(c); return t; })();
  plankT.repeat.set(3, 1);
  const timberM = new THREE.MeshStandardMaterial({ map: plankT, color: 0xbfa777, roughness: 0.85 });
  const board = (s, lateral, name) => {
    path.at(s, lateral, o);
    const g = new THREE.Group();
    const b = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.66), new THREE.MeshStandardMaterial({ map: nameboard(name), roughness: 0.6, side: THREE.DoubleSide }));
    b.material.side = THREE.FrontSide; b.position.set(0.02, 2.4, 0); b.rotation.y = Math.PI / 2; g.add(b); const b2 = b.clone(); b2.position.x = -0.02; b2.rotation.y = -Math.PI / 2; g.add(b2);
    for (const z of [-1.8, 1.8]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.4, 0.12), woodM); p.position.set(0, 1.2, z); g.add(p); }
    g.position.set(o.x, o.y + 0.95, o.z); g.rotation.y = Math.atan2(o.tx, o.tz); scene.add(g);
  };
  const sigBox = (s, lateral) => {
    path.at(s, lateral, o);
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 6), brickM); base.position.y = 1.5; g.add(base);
    const top = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.6, 6.2), new THREE.MeshStandardMaterial({ color: 0x6d5a45, roughness: 0.8 })); top.position.y = 4.3; g.add(top);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(4.25, 1.3, 6.25), new THREE.MeshStandardMaterial({ color: 0x20262c, roughness: 0.15, metalness: 0.3 })); glass.position.y = 4.6; g.add(glass);
    const roof = new THREE.Mesh(gableGeo(true), slateM); roof.scale.set(6.8, 1.5, 4.8); roof.rotation.y = Math.PI / 2; roof.position.y = 5.6; g.add(roof);
    g.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    g.position.set(o.x, getH(o.x, o.z) - 0.3, o.z); g.rotation.y = Math.atan2(o.tx, o.tz); scene.add(g);
  };
  const armM = new THREE.MeshStandardMaterial({ color: 0xb2201f, roughness: 0.6 });
  const signal = (s, lateral, facing = 1) => {
    path.at(s, lateral, o);
    const g = new THREE.Group();
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 8, 0.22), creamM); post.position.y = 4; g.add(post);
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.6, 4), creamM); fin.position.y = 8.3; g.add(fin);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.28, 1.4), armM); arm.position.set(0.15, 7.1, -0.6); arm.rotation.x = -0.6; g.add(arm); // lower quadrant, off
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.3, 0.25), ironM); lamp.position.set(0.15, 6.6, 0); g.add(lamp);
    const ladder = new THREE.Mesh(new THREE.BoxGeometry(0.4, 6.5, 0.04), ironM); ladder.position.set(0, 3.25, 0.2); g.add(ladder);
    g.traverse(m => { if (m.isMesh) m.castShadow = true; });
    g.position.set(o.x, o.y, o.z); g.rotation.y = Math.atan2(o.tx, o.tz) + (facing < 0 ? Math.PI : 0); scene.add(g);
  };

  // passengers and staff: small figures in Edwardian dark coats, long skirts and hats
  const folk = [];
  const people = (s0, s1, lat, n, seed) => { for (let k = 0; k < n; k++) { const v = Math.sin(k * 91.7 + seed) * 4375.5, f = v - Math.floor(v), g = Math.sin(k * 37.1 + seed * 3) * 917.3, h = g - Math.floor(g); path.at(s0 + (s1 - s0) * f, lat + (h - 0.5) * 2.2, o); folk.push([o.x, o.y + 0.95, o.z, h * 6.28, k % 3 === 0 ? 1 : 0, f]); } };
  const lampM = new THREE.MeshStandardMaterial({ color: 0xe9e2c8, roughness: 0.3 });
  const lamp = (s, lat) => { path.at(s, lat, o); const g = new THREE.Group(), p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 3.1, 8), ironM); p.position.y = 1.55; g.add(p); const l = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.13, 0.42, 6), lampM); l.position.y = 3.3; g.add(l); const c = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.2, 6), ironM); c.position.y = 3.6; g.add(c); g.traverse(q => { if (q.isMesh) q.castShadow = true; }); g.position.set(o.x, o.y + 0.95, o.z); scene.add(g); };
  const paling = (s0, s1, lat) => { const L = s1 - s0; add(sweep(path, s0, s1, 2, [[lat - 0.03, 0.95], [lat - 0.03, 2.1], [lat + 0.03, 2.1], [lat + 0.03, 0.95]]), creamD, true); };
  const creamD = new THREE.MeshStandardMaterial({ map: plankT, color: 0xcfc3a2, roughness: 0.8, side: THREE.DoubleSide });
  D.stations.forEach((S, q9) => {
    const s0 = S.s - S.len / 2, s1 = S.s + S.len / 2 + (S.name === 'Colinton' ? 18 : 0);      // Colinton's platform ran on almost to the tunnel
    if (S.kind === 'terminus') return;
    if (S.kind === 'branch') {
      const side = S.side;                              // +1 = right of travel, as drawn on the map
      const two = S.name === 'Currie', near = two && side < 0 ? (t => loopC(t)) : () => 0, nz = two && side < 0 ? -4.0 : 0;
      platform(s0, s1, near, side);
      if (S.name === 'Juniper Green') { stationHouse(S.s + 4, nz + side * 9.3, 27, -side); railFence([[S.s - 13, side * 12.5], [S.s - 34, side * 17], [S.s - 62, side * 24]]); railFence([[S.s - 40, -side * 5.2], [S.s + 40, -side * 5.2]]); }
      else if (S.name === 'Colinton') stationHouse(S.s + 4, nz + side * 9.3, 20, -side);
      else building(S.s + (S.name === 'Balerno' ? -15 : 4), nz + side * 9.0, S.name === 'Currie' ? 24 : S.name === 'Balerno' ? 20 : 17, 5.2, S.name === 'Balerno' ? 3.5 : 3.7, { rise: S.name === 'Balerno' ? 0.13 : 0.45, canopy: 2.4, face: -side, wall: timberM, wood: true });
      if (S.name === 'Balerno') { balernoBank(S); }   // the station master's house
      if (two) {                                         // second platform with a shelter, and the footbridge
        platform(s0, s1, () => 0, 1); building(S.s - 8, 7.2, 9, 3, 2.9, { face: -1, wall: timberM, wood: true }); people(s0 + 10, s1 - 10, 4, 5, 77);
        const fbM = new THREE.MeshStandardMaterial({ color: 0x5d6a55, roughness: 0.7, metalness: 0.2 }), fb = new THREE.Group(); path.at(S.s + 32, -2, o); const sp = new THREE.Mesh(new THREE.BoxGeometry(13, 0.25, 2.0), oxideM); sp.position.y = 5.4; fb.add(sp);
        for (const z of [-1, 1]) { for (const y of [5.5, 6.6]) { const g = new THREE.Mesh(new THREE.BoxGeometry(13, 0.1, 0.08), fbM); g.position.set(0, y, z); fb.add(g); } for (let k = 0; k < 22; k++) { const g = new THREE.Mesh(new THREE.BoxGeometry(0.045, 1.25, 0.04), fbM); g.position.set(-6.2 + k * 0.59, 6.05, z); g.rotation.z = k % 2 ? 0.5 : -0.5; fb.add(g); } }
        for (const x of [-6, 6]) { for (const z of [-0.9, 0.9]) { const c = new THREE.Mesh(new THREE.BoxGeometry(0.25, 5.4, 0.25), oxideM); c.position.set(x, 2.7, z); fb.add(c); } const l = Math.hypot(4.5, 7.5), t = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.2, l), oxideM); t.position.set(x, 3.2, -1 - 3.75); t.rotation.x = -Math.atan2(4.5, 7.5); fb.add(t); }
        fb.traverse(m => { if (m.isMesh) m.castShadow = m.receiveShadow = true; }); fb.position.set(o.x, o.y, o.z); fb.rotation.y = Math.atan2(o.tx, o.tz); scene.add(fb);
        board(s0 + 14, 5.0, S.name);
      }
      paling(s0 + 2, S.s - 16, nz + side * 6.4); paling(S.s + 18, s1 - 2, nz + side * 6.4);
      board(s0 + 14, nz + side * 5.4, S.name); board(s1 - 14, nz + side * 5.4, S.name); for (const t of [0.12, 0.35, 0.85]) lamp(s0 + S.len * t, nz + side * 5.6);
      people(s0 + 12, s1 - 12, nz + side * 4, 11, q9 * 13 + 1);
      if (S.name === 'Balerno') sigBox(s1 + 26, 8.5); else if (S.name !== 'Juniper Green') sigBox(s0 - 22, nz + side * 7);
      signal(s0 - 150, -3.0); if (!inTunnel(s1 + 90)) signal(s1 + 90, 3.2, -1);
    } else {
      platform(s0, s1, () => 0, -1); platform(s0, s1, () => 3.65, 1);
      building(S.s, -9.2, 24, 5.6, 4, { canopy: 2.8, face: 1, wall: timberM, wood: true }); building(S.s + 20, 12.85, 15, 4.6, 3.4, { canopy: 2.4, face: -1, wall: timberM, wood: true });
      board(s0 + 14, -5.2, S.name); board(s1 - 14, 8.9, S.name); people(s0 + 12, s1 - 12, -4, 12, q9 * 17 + 3); people(s0 + 12, s1 - 12, 7.6, 9, q9 * 19 + 5); for (const t of [0.15, 0.4, 0.8]) { lamp(s0 + S.len * t, -5.6); lamp(s0 + S.len * t, 9.2); }
      sigBox(s1 + 30, -8); signal(s0 - 160, -2.6); signal(s1 + 90, 6.3, -1);
    }
  });
  // junction signals and box
  signal(J - 206, -2.6); signal(J - 120, 6.3, -1); sigBox(J - 40, -9);

  // Balerno goods shed & coal drops
  { // goods shed straddling the shed road, yard crane, coal bays
    const sm = YL * 0.62; yp.at(sm, -6.5, o);
    const g = new THREE.Group();
    const w = new THREE.Mesh(new THREE.BoxGeometry(10, 6.2, 30), darkStoneM); w.position.y = 3.1; g.add(w);
    const r = new THREE.Mesh(gableGeo(), slateM); r.scale.set(10.6, 3.2, 31); r.position.y = 6.2; g.add(r);
    g.traverse(q => { if (q.isMesh) { q.castShadow = q.receiveShadow = true; } });
    g.position.set(o.x, o.y, o.z); g.rotation.y = Math.atan2(o.tx, o.tz); scene.add(g);
    yp.at(YL * 0.45, -10, o);
    const crane = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 6, 8), woodM); post.position.y = 3; crane.add(post);
    const jib = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 8), woodM); jib.position.set(0, 5.2, 3); jib.rotation.x = -0.45; crane.add(jib);
    crane.position.set(o.x, getH(o.x, o.z), o.z); crane.rotation.y = Math.atan2(o.tx, o.tz) + 1.2; crane.traverse(q => { if (q.isMesh) q.castShadow = true; }); scene.add(crane);
  }
  const coalM = new THREE.MeshStandardMaterial({ color: 0x1e1d1d, roughness: 1 });
  for (let k = 0; k < 5; k++) { yp.at(100 + k * 20, 13.5, o); { let d = 1e9; const q = {}; for (let s = 800; s < 1100; s += 2) { path.at(s, 0, q); d = Math.min(d, Math.hypot(q.x - o.x, q.z - o.z)); } if (d < 11) continue; } const c = new THREE.Mesh(new THREE.ConeGeometry(4, 2.2, 7), coalM); c.position.set(o.x, getH(o.x, o.z) + 0.9, o.z); c.scale.z = 0.6; c.receiveShadow = true; scene.add(c); }

  // ---- Princes Street terminus: platforms, cab road and train shed from the 1901 plan
  const tf = ENDS, walkers = [], mp = mapper(D); {
    const LE = mp(7484, 568), LN = mp(7462, 466), lu = [LN[0] - LE[0], LN[1] - LE[1]], ll = Math.hypot(...lu), inside = (x, z) => { const a = ((x - LE[0]) * lu[0] + (z - LE[1]) * lu[1]) / ll, d = ((x - LE[0]) * lu[1] - (z - LE[1]) * lu[0]) / ll; return [a, d]; };   // along the Lothian Road front; metres in from it
    const east = (q) => { let m = 29; for (let u = 0; u < 60; u += 0.5) { path.at(q, u - 30, o); const [a, d] = inside(o.x, o.z); if (a > -4 && Math.abs(d) < 15) { m = u - 30; break; } } const b = road.bay; return Math.min(m, Math.max(b.off(q) + 3.4, 12)); }, west = (q) => road.p1.off(q) - 2.2, yd = { widthFn: null };
    const S0 = 12404, SE = L - 2, Y = 0.95, settsM = surfaceMat('setts', [118, 112, 104], 1.8, { side: THREE.DoubleSide, soot: 0.3 }), edgeM = surfaceMat('ashlar', [176, 168, 150], 1.6, { grain: 0.4, side: THREE.DoubleSide, soot: 0.25 }), slabM = surfaceMat('ashlar', [138, 132, 120], 2.4, { side: THREE.DoubleSide, soot: 0.35 });
    const strip = (s0, s1, fa, fb, m, y = Y, faces = true) => { const mid = q => (fa(q) + fb(q)) / 2, hw = q => Math.max(0.05, (fb(q) - fa(q)) / 2), n = 6, top = []; for (let k = 0; k <= n; k++) top.push([-1 + 2 * k / n, y]); add(sweep(path, s0, s1, 2, top, mid, { widthFn: hw }), m, false); if (faces) for (const [f, e] of [[fa, 1], [fb, -1]]) { add(sweep(path, s0, s1, 2, [[0, -0.4], [0, y - 0.06], [-0.06 * e, y - 0.05], [-0.06 * e, y + 0.012], [0.45 * e, y + 0.012]], f), edgeM, false); } };
    const r_ = road, isl = [['p1', q => r_.p1.off(q) + 1.62, q => r_.p1.off(q) + 5.6, S0, r_.p1.s1 + 4], ['p2', q => r_.b1l.off(q) - 6.6, q => r_.b1l.off(q) - 1.62, S0, r_.b1l.s1 + 4], ['p34', q => r_.b1r.off(q) + 1.62, () => -1.62, 12412, ENDS + 3], ['p56', q => r_.b2r.off(q) + 1.62, q => r_.b3l.off(q) - 1.62, 12406, r_.b3l.s1 + 4], ['p7', q => r_.b3r.off(q) + 1.62, q => r_.bay.off(q) - 1.62, 12420, r_.bay.s1 + 4]];
    isl.forEach(([n, a, b, s0, s1], k) => { const wd = q => b(q) - a(q); while (wd(s0) < 2 && s0 < s1 - 30) s0 += 2; strip(s0, s1, a, b, slabM); for (let i = 0; i < [18, 26, 30, 26, 14][k]; i++) { const h1 = Math.abs(Math.sin(i * 91.7 + k * 13) * 4375.5) % 1, h2 = Math.abs(Math.sin(i * 37.1 + k * 7) * 917.3) % 1, q = s0 + 8 + (s1 - s0 - 10) * h1, w_ = wd(q) - 1.9; if (w_ < 0.4) continue; path.at(q, a(q) + 0.95 + w_ * h2, o); folk.push([o.x, o.y + Y + 0.01, o.z, h1 * 40, h2 > 0.5 ? 1 : 0, h1]); } });
    strip(S0 - 30, SE, isl[0][2], isl[1][1], settsM, Y - 0.1, false);                                                  // the cab road
    strip(ENDS + 2.5, SE, q => Math.min(-1.7, r_.b1r.off(q)), q => Math.max(2, east(q)), slabM, Y, true); strip(r_.b3l.s1 + 3.5, ENDS + 3, () => 5.0, q => east(q), slabM, Y, true); strip(r_.b1l.s1 + 3.5, SE, q => r_.b1l.off(q) - 3, () => -1.5, slabM, Y, true);
    // hydraulic buffer stops
    for (const k of ['p1', 'b1l', 'b1r', 'main', 'b2r', 'b3l', 'b3r', 'bay']) { const e = k === 'main' ? ENDS : r_[k].s1, c = r_[k].off(e); path.at(e + 1.2, c, o); const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.45, 0.35).translate(0, 1.1, 0), new THREE.MeshStandardMaterial({ color: 0x7a1a14, roughness: 0.6 }))); for (const x of [-0.87, 0.87]) g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 1.4, 12).rotateX(Math.PI / 2).translate(x, 1.1, -0.7), ironM), new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.5, 0.3).translate(x, 0.5, 0.25), ironM)); g.position.set(o.x, o.y, o.z); g.rotation.y = Math.atan2(o.tx, o.tz); g.traverse(q => { if (q.isMesh) q.castShadow = true; }); scene.add(g); }
    // the shed: glazed ridges across the tracks carried on deep lattice girders, as in the 1908 photograph
    const shedS0 = 12424, shedS1 = L - 24, bay = 11.2, eave = 9.6, glassM = new THREE.MeshStandardMaterial({ color: 0xa9b4b4, roughness: 0.3, metalness: 0.05, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }), boardM = new THREE.MeshStandardMaterial({ color: 0x6b5f50, roughness: 0.95, side: THREE.DoubleSide }), bars = [], roofV = [], glzV = [];
    const PT = (q, c, y) => { path.at(q, c, o); return new THREE.Vector3(o.x, o.y + y, o.z); }, bar = (a, b, t) => bars.push([a, b, t]), quad = (L_, a, b, c, d) => L_.push(a, b, c, a, c, d);
    for (let q = shedS0; q <= shedS1 + 0.1; q += bay) {
      const W0 = west(q) - 2.4, E0 = east(q), n = Math.round((E0 - W0) / 3), last = q + bay > shedS1 + 0.1;
      for (let k = 0; k <= n; k++) { const c = W0 + (E0 - W0) * k / n, d = W0 + (E0 - W0) * (k + 1) / n, e = W0 + (E0 - W0) * (k + 0.5) / n; if (k < n) { bar(PT(q, c, eave), PT(q, e, eave - 2.6), 0.13); bar(PT(q, e, eave - 2.6), PT(q, d, eave), 0.1); bar(PT(q, c, eave), PT(q, d, eave), 0.3); bar(PT(q, c, eave - 2.6), PT(q, d, eave - 2.6), 0.24); } }
      for (const c of [W0, r_.b1l.off(q) - 5.2, Math.min(E0, 7.2 + (r_.b3l.off(q) - 10) * 0.5), E0]) bar(PT(q, c, 0.9), PT(q, c, eave), 0.34);
      if (last) continue; const q2 = q + bay, qm = q + bay * 0.5; const W1 = west(q2) - 2.4, E1 = east(q2), Wm = west(qm) - 2.4, Em = east(qm);
      for (let k = 0; k < n; k++) { const f = k / n, g = (k + 1) / n, l = (a, b, t) => a + (b - a) * t; quad(glzV, PT(q, l(W0, E0, f), eave + 0.1), PT(q, l(W0, E0, g), eave + 0.1), PT(qm, l(Wm, Em, g), eave + 4.3), PT(qm, l(Wm, Em, f), eave + 4.3)); quad(roofV, PT(qm, l(Wm, Em, f), eave + 4.3), PT(qm, l(Wm, Em, g), eave + 4.3), PT(q2, l(W1, E1, g), eave + 0.1), PT(q2, l(W1, E1, f), eave + 0.1)); for (const h of [f, (f + g) / 2]) bar(PT(q, l(W0, E0, h), eave + 0.15), PT(qm, l(Wm, Em, h), eave + 4.3), 0.07); }
      bar(PT(qm, Wm, eave + 4.35), PT(qm, Em, eave + 4.35), 0.25);
    }
    const tri = (L_) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(L_.flatMap(p => [p.x, p.y, p.z]), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(L_.length * 2), 2)); g.computeVertexNormals(); return g; };
    add(tri(roofV), boardM); add(tri(glzV), glassM, false, false);
    const bm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), frameM, bars.length), dv = new THREE.Vector3(), ZZ = new THREE.Vector3(0, 0, 1); bars.forEach(([a, b, t], i) => { dv.subVectors(b, a); const l = dv.length(); q.setFromUnitVectors(ZZ, dv.multiplyScalar(1 / l)); bm.setMatrixAt(i, m4.compose(v3.addVectors(a, b).multiplyScalar(0.5), q, new THREE.Vector3(t, t, l))); }); bm.castShadow = bm.receiveShadow = true; bm.computeBoundingSphere(); scene.add(bm);
    add(sweep(path, shedS0, shedS1, 3, [[-0.35, -1.5], [-0.35, eave + 0.6], [0.35, eave + 0.6], [0.35, -1.5]], q => west(q) - 2.7), redStoneM); add(sweep(path, shedS0, r_.bay.s1 - 4, 3, [[-0.35, -1.5], [-0.35, eave + 0.6], [0.35, eave + 0.6], [0.35, -1.5]], q => east(q) + 0.3), redStoneM);
    // the oval booking office on the concourse
    { const [x, z] = mp(7450, 504); path.at(L - 1, 0, o); const g = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 3.2, 28), new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.5 })); g.scale.set(3.9, 1, 6.2); g.position.set(x, o.y + Y + 1.6, z); g.castShadow = true; scene.add(g); const r = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.08, 0.5, 28), creamM); r.scale.set(3.9, 1, 6.2); r.position.set(x, o.y + Y + 3.45, z); scene.add(r); }
    // the signal cabin carried across the throat on a gantry, and the footbridge near Dalry Junction
    { const gs = 12370, a = -17, b = 17, mk = (g, m) => { path.at(gs, 0, o); const me = new THREE.Mesh(g, m); me.position.set(o.x, o.y, o.z); me.rotation.y = Math.atan2(o.tx, o.tz); me.castShadow = me.receiveShadow = true; scene.add(me); }, bx = (w_, h, d, x, y, z) => new THREE.BoxGeometry(w_, h, d).translate(x, y, z), wd = b - a, mid = -(a + b) / 2;
      mk(bx(wd, 0.5, 3.8, mid, 5.5, 0), frameM); mk(bx(wd - 1, 1.15, 3.3, mid, 6.3, 0), redStoneM); mk(bx(wd - 1.1, 1.35, 3.2, mid, 7.5, 0), new THREE.MeshStandardMaterial({ color: 0x263036, roughness: 0.12, metalness: 0.2, envMapIntensity: 1.5 })); const fr = []; for (let x = 0; x <= wd - 1; x += 1.1) fr.push(bx(0.12, 1.4, 3.34, mid - wd / 2 + 0.5 + x, 7.5, 0)); fr.push(bx(wd - 0.6, 0.2, 3.7, mid, 8.25, 0)); mk(mergeGeometries(fr), creamM); const rf = gableGeo(true); rf.scale(wd, 1.5, 4.3); rf.translate(mid, 8.35, 0); mk(rf, slateM);
      const lg = []; for (const x of [-16.7, 16.7]) for (const z of [-1.6, 1.6]) lg.push(bx(0.4, 5.4, 0.4, x, 2.7, z)); mk(mergeGeometries(lg), frameM); }
    { const gs = L - 830, bx = (w_, h, d, x, y, z) => new THREE.BoxGeometry(w_, h, d).translate(x, y, z), g = mergeGeometries([bx(36, 0.2, 1.8, 0, 5.6, 0), ...[0.85, -0.85].flatMap(z => [bx(36, 0.1, 0.1, 0, 6.8, z), ...Array.from({ length: 25 }, (_, k) => bx(0.07, 1.6, 0.07, -18 + k * 1.5, 6.1, z).rotateZ(0))]), ...[-17.5, 17.5].flatMap(x => [bx(0.5, 6, 2, x, 2.6, 0)])]); path.at(gs, 0, o); const me = new THREE.Mesh(g, frameM); me.position.set(o.x, o.y, o.z); me.rotation.y = Math.atan2(o.tx, o.tz); me.castShadow = true; scene.add(me); }
    out.caley = buildCaley(scene, D, { folk, walkers }); out.hotel = out.caley.front(0, -6, 14);
  }

  // ---- Edinburgh Castle on its rock
  const [cx, cz] = D.castle;
  const top = getH(cx, cz);
  const castleM = stoneMat([112, 100, 84], { seed: 31, soot: 0.35 });
  const castle = new THREE.Group();
  const TOPC = 130;
  // curtain walls along the crag edge
  const edge = [];
  for (let k = 0; k < 44; k++) {
    const ang = k / 44 * Math.PI * 2, wob = 1 + 0.06 * Math.sin(ang * 5 + 1) + 0.04 * Math.sin(ang * 11);
    let ex = Math.cos(ang) * 118 * wob * 0.93, ez = Math.sin(ang) * 62 * wob * 0.93;
    if (ex > 0) ex = Math.min(ex / 0.55, 120);
    edge.push([ex, ez]);
  }
  edge.forEach((p, k) => {
    const p2 = edge[(k + 1) % edge.length];
    const len = Math.hypot(p2[0] - p[0], p2[1] - p[1]);
    const mx = (p[0] + p2[0]) / 2, mz = (p[1] + p2[1]) / 2;
    const gy = getH(cx + mx, cz + mz);
    const h = 7 + (k % 7 === 0 ? 4 : 0);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(len + 0.8, h + 10, 2.2), castleM);
    wall.position.set(cx + mx, gy - 10 + (h + 10) / 2, cz + mz); wall.rotation.y = -Math.atan2(p2[1] - p[1], p2[0] - p[0]);
    castle.add(wall);
    for (let q2 = 0; q2 < len / 2.4; q2++) {   // crenellations
      const merl = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.9, 2.3), castleM);
      const f = (q2 + 0.5) / (len / 2.4);
      merl.position.set(cx + p[0] + (p2[0] - p[0]) * f, gy + h + 0.45, cz + p[1] + (p2[1] - p[1]) * f); merl.rotation.y = wall.rotation.y; castle.add(merl);
    }
  });
  const cb = (x, z, w, d, h, rot = 0, roofK = 0.45) => {
    const gy = getH(cx + x, cz + z);
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h + 8, d), castleM); b.position.set(cx + x, gy - 8 + (h + 8) / 2, cz + z); b.rotation.y = rot; castle.add(b);
    const r = new THREE.Mesh(gableGeo(), slateM); r.scale.set(w + 0.6, Math.min(w, d) * roofK, d + 0.6); r.position.set(cx + x, gy + h, cz + z); r.rotation.y = rot; castle.add(r);
    return gy;
  };
  cb(-72, 22, 76, 15, 19, 0.08);       // New Barracks
  cb(18, 30, 42, 12, 15, 0.05);        // Great Hall
  cb(44, 6, 18, 30, 21, 0.05);         // Royal Palace
  cb(-18, -22, 46, 13, 15, -0.08);     // Governor's House & barracks
  cb(-4, 0, 30, 10, 11, 0.0);          // ordnance stores
  cb(-48, -8, 7, 4.5, 6);              // St Margaret's Chapel
  const tw = new THREE.Mesh(new THREE.BoxGeometry(7, 30, 7), castleM); tw.position.set(cx + 52, getH(cx + 52, cz - 8) + 8, cz - 8); castle.add(tw);
  const tr = new THREE.Mesh(new THREE.ConeGeometry(4.6, 6, 4), slateM); tr.position.set(cx + 52, getH(cx + 52, cz - 8) + 26, cz - 8); tr.rotation.y = Math.PI / 4; castle.add(tr);
  const hmY = getH(cx + 96, cz + 2);
  const hmb = new THREE.Mesh(new THREE.CylinderGeometry(21, 23, 26, 32, 1, false, 0, Math.PI), castleM);
  hmb.position.set(cx + 92, hmY - 6, cz + 2); hmb.rotation.y = -Math.PI / 2; castle.add(hmb);   // Half Moon Battery
  const gate = new THREE.Mesh(new THREE.BoxGeometry(12, 22, 26), castleM); gate.position.set(cx + 118, getH(cx + 118, cz) + 3, cz); castle.add(gate);
  const flag = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 12, 6), castleM); flag.position.set(cx + 44, getH(cx + 44, cz + 6) + 33, cz + 6); castle.add(flag);
  castle.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  scene.add(castle);
  out.castle = new THREE.Vector3(cx, top + 10, cz);

  // ---- churches
  const spire = (p, nave, tower, spireH, rot = 0, mat = darkStoneM) => {
    const [x, z] = p, y = getH(x, z), g = new THREE.Group();
    if (nave) { const n = new THREE.Mesh(new THREE.BoxGeometry(nave[0], nave[2] + 3, nave[1]), mat); n.position.y = (nave[2] + 3) / 2 - 3; g.add(n); const r = new THREE.Mesh(gableGeo(), slateM); r.scale.set(nave[0] + 0.6, nave[1] * 0.6, nave[1] + 0.6); r.position.y = nave[2]; g.add(r); }
    const t = new THREE.Mesh(new THREE.BoxGeometry(tower[0], tower[1] + 3, tower[0]), mat); t.position.set(nave ? -nave[0] / 2 - tower[0] / 2 + 1 : 0, (tower[1] + 3) / 2 - 3, 0); g.add(t);
    if (spireH) { const sp = new THREE.Mesh(new THREE.ConeGeometry(tower[0] * 0.62, spireH, 8), mat); sp.position.set(t.position.x, tower[1] + spireH / 2, 0); sp.rotation.y = Math.PI / 8; g.add(sp); }
    g.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    g.position.set(x, y, z); g.rotation.y = rot; scene.add(g); return g;
  };
  const Lm = D.landmarks;
  // St Mary's Episcopal Cathedral: three spires
  { const [x, z] = Lm.stmary; const y = getH(x, z); const g = new THREE.Group(); const m = darkStoneM;
    const n = new THREE.Mesh(new THREE.BoxGeometry(80, 26, 24), m); n.position.y = 10; g.add(n);
    const r = new THREE.Mesh(gableGeo(), slateM); r.scale.set(80, 10, 25); r.position.y = 23; g.add(r);
    [[0, 12, 52, 38], [-34, 8, 34, 26], [-34, -8, 34, 26]].forEach(([px, pz, th, sh], k) => {
      const t = new THREE.Mesh(new THREE.BoxGeometry(k ? 8 : 12, th, k ? 8 : 12), m); t.position.set(px, th / 2 - 2, k ? pz : 0); g.add(t);
      const s = new THREE.Mesh(new THREE.ConeGeometry(k ? 5 : 7.4, sh, 8), m); s.position.set(px, th - 2 + sh / 2, k ? pz : 0); s.rotation.y = Math.PI / 8; g.add(s);
    });
    g.traverse(q => { if (q.isMesh) { q.castShadow = true; q.receiveShadow = true; } }); g.position.set(x, y, z); g.rotation.y = 0.35; scene.add(g); }
  spire(Lm.stcuthbert, null, [8, 34], 18, 0.3);
  // Craiglockhart Hydropathic on its hill
  { const [x, z] = Lm.craiglockhart_hydro; const y = getH(x, z); const g = new THREE.Group();
    const b = new THREE.Mesh(new THREE.BoxGeometry(90, 24, 20), stoneM); b.position.y = 9; g.add(b);
    const r = new THREE.Mesh(gableGeo(), slateM); r.scale.set(90, 8, 21); r.position.y = 21; g.add(r);
    [-40, 40].forEach(px => { const t = new THREE.Mesh(new THREE.BoxGeometry(12, 30, 12), stoneM); t.position.set(px, 12, 0); g.add(t); const rr = new THREE.Mesh(gableGeo(true), slateM); rr.scale.set(13, 7, 13); rr.position.set(px, 27, 0); g.add(rr); });
    g.traverse(q => { if (q.isMesh) { q.castShadow = true; q.receiveShadow = true; } }); g.position.set(x, y, z); g.rotation.y = 0.5; scene.add(g); }

  // mill & works chimneys
  out.chimneys = D.chimneys.map(([x, z, h, r]) => {
    const y = getH(x, z);
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.62, r, h, 12), brickM); c.position.set(x, y + h / 2 - 1, z); c.castShadow = true; scene.add(c);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.8, r * 0.7, 1.2, 12), new THREE.MeshStandardMaterial({ color: 0x2a2522 })); cap.position.set(x, y + h - 0.6, z); scene.add(cap);
    return new THREE.Vector3(x, y + h, z);
  });

  // ---- iron bridges on the skew over Lanark Road and the Union Canal: riveted plate girders on stone abutments that stand
  // square to what runs below, with walls stepping down to hold the bank back on both sides
  const opens = D.bridges.filter(b => b.type === 'skew'), inOpening = (x, z, pad = 0) => opens.some(b => Math.hypot(x - b.c[0], z - b.c[1]) < 40 && Math.abs((x - b.c[0]) * b.n[0] + (z - b.c[1]) * b.n[1]) < b.half + pad);
  const skewBridge = (b) => {
    const [nx, nz] = b.n, [cx, cz] = b.c, ax = -nz, az = nx, sm = (b.s0 + b.s1) / 2, q = {}, lim = (lat, side) => { let best = sm, bd = 1e9; for (let s = sm - 26; s <= sm + 26; s += 0.25) { path.at(s, lat, q); const d = Math.abs((q.x - cx) * nx + (q.z - cz) * nz - side * b.half); if (d < bd) { bd = d; best = s; } } return best; };
    path.at(sm, 0, o); const fwd = o.tx * nx + o.tz * nz > 0 ? 1 : -1;
    for (const c of [-2.55, 2.55]) {                  // main girders with their flanges and stiffeners
      const a = lim(c, -fwd) - 1.1, e = lim(c, fwd) + 1.1;
      add(sweep(path, a, e, 1, [[c - 0.04, -0.95], [c - 0.04, 0.75], [c + 0.04, 0.75], [c + 0.04, -0.95]]), oxideM);
      for (const y of [-0.98, 0.72]) add(sweep(path, a, e, 1, [[c - 0.24, y], [c - 0.24, y + 0.07], [c + 0.24, y + 0.07], [c + 0.24, y], [c - 0.24, y]]), oxideM);
      const G = []; for (let s = a + 0.2; s < e; s += 1.25) { path.at(s, c, q); G.push(new THREE.BoxGeometry(0.4, 1.66, 0.09).rotateY(Math.atan2(q.tx, q.tz)).translate(q.x, q.y - 0.1, q.z)); } add(mergeGeometries(G), oxideM);
    }
    { const a = Math.min(lim(-2.5, -fwd), lim(2.5, -fwd)), e = Math.max(lim(-2.5, fwd), lim(2.5, fwd)); add(sweep(path, a, e, 1, [[-2.5, -0.62], [-2.5, -0.42], [2.5, -0.42], [2.5, -0.62], [-2.5, -0.62]]), oxideM); const G = []; for (let s = a + 0.6; s < e; s += 1.6) { path.at(s, 0, q); G.push(new THREE.BoxGeometry(5, 0.34, 0.16).rotateY(Math.atan2(q.tx, q.tz)).translate(q.x, q.y - 0.78, q.z)); } add(mergeGeometries(G), oxideM); }
    for (const side of [-1, 1]) {                     // u runs along the face, measured from where the rails cross it
      path.at(lim(0, side), 0, q); const top = q.y, x0 = q.x, z0 = q.z, hw = 3.6 / Math.abs(q.tx * nx + q.tz * nz), at = (u, d) => [x0 + ax * u + nx * side * d, z0 + az * u + nz * side * d];
      const wall = (d0, d1, lift, mat, cap) => { const P = [], ix = []; let n = 0; const ground = (u) => { const [x, z] = at(u, -0.6); return Math.min(getH(x, z), top - 1); }, line = (u) => { const k = Math.abs(u) - hw; return k <= 0 ? top - 1.02 : Math.min(top + 0.25, top + 0.25 - (k - 0.4) * 0.62); }, end = (d) => { let u = d * hw; while (Math.abs(u) < hw + 13 && line(u) > ground(u) + 0.5) u += d * 0.5; return u; }, u0 = end(-1), u1 = end(1); for (let u = u0; u <= u1 + 0.01; u += 0.5) { const g = ground(u), y = line(u) + lift, lo = cap ? y - 0.22 : g - 2.5; for (const [d, h] of [[d0, lo], [d0, y], [d1, y], [d1, lo]]) { const [x, z] = at(u, d); P.push(x, h, z); } if (n) for (let m = 0; m < 4; m++) { const a = (n - 1) * 4 + m, b2 = (n - 1) * 4 + (m + 1) % 4; ix.push(a, b2, a + 4, b2, b2 + 4, a + 4); } n++; } ix.push(0, 1, 2, 0, 2, 3, n * 4 - 4, n * 4 - 2, n * 4 - 3, n * 4 - 4, n * 4 - 1, n * 4 - 2);
        let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); g.setIndex(ix); g = g.toNonIndexed(); g.computeVertexNormals(); add(g, mat); };
      wall(0, 1.5, 0, skewM, false); wall(-0.14, 1.6, 0.22, capM, true);
    }
  };
  const skewM = surfaceMat('rubble', [146, 132, 108], 2.2, { side: THREE.DoubleSide, soot: 0.6 }), capM = surfaceMat('ashlar', [168, 154, 128], 2.6, { side: THREE.DoubleSide, soot: 0.5 });
  out.inOpening = inOpening;

  // ---- bridges
  const deckW = (s) => s > J - 60 ? [-2.9, 6.55] : [-2.9, 2.9];
  D.bridges.forEach(b => {
    const s0 = b.s0, s1 = b.s1, len = s1 - s0;
    const [wl, wr] = deckW((s0 + s1) / 2);
    // lowest ground under the bridge
    let low = 1e9; for (let s = s0; s <= s1; s += 2) { path.at(s, 0, o); low = Math.min(low, getH(o.x, o.z)); }
    path.at((s0 + s1) / 2, 0, o); const railY = o.y;
    if (b.type === 'skew') { skewBridge(b); return; }
    if (b.type === 'girder') {
      // deck + plate girders + stone abutments + piers
      add(sweep(path, s0, s1, 2, [[wl, -1.4], [wl, -0.2], [wr, -0.2], [wr, -1.4]]), oxideM);
      for (const c of [wl - 0.15, wr + 0.15]) add(sweep(path, s0, s1, 2, [[c - 0.18, -1.6], [c - 0.18, 1.1], [c + 0.18, 1.1], [c + 0.18, -1.6]]), oxideM);
      for (const s of [s0 + 1.5, s1 - 1.5]) {
        path.at(s, (wl + wr) / 2, o);
        const h = o.y - low + 2;
        const ab = new THREE.Mesh(new THREE.BoxGeometry(wr - wl + 3, h, 4), stoneM);
        ab.position.set(o.x, o.y - 1.4 - h / 2, o.z); ab.rotation.y = Math.atan2(o.tx, o.tz); ab.castShadow = ab.receiveShadow = true; scene.add(ab);
      }
      const np = Math.max(0, Math.floor(len / 18) - 1);
      for (let k = 1; k <= np; k++) {
        const s = s0 + k * len / (np + 1); path.at(s, (wl + wr) / 2, o);
        const h = o.y - low + 2;
        const pier = new THREE.Mesh(new THREE.BoxGeometry(wr - wl + 1, h, 2.2), stoneM);
        pier.position.set(o.x, o.y - 1.4 - h / 2, o.z); pier.rotation.y = Math.atan2(o.tx, o.tz); pier.castShadow = pier.receiveShadow = true; scene.add(pier);
      }
    } else {
      arches(path, s0, s1, wl, wr, low - 3, (b.type === 'viaduct' && len > 150) ? 16 : 11, stoneM, scene);
      for (const c of [wl, wr]) add(sweep(path, s0, s1, 2, [[c - 0.3, -0.6], [c - 0.3, 1.0], [c + 0.3, 1.0], [c + 0.3, -0.6]]), stoneM);
    }
  });
  // Slateford aqueduct carries the Union Canal over the river
  {
    const C = D.canal, R = D.river;
    let best = 0, bd = 1e9;
    C.forEach((c, i) => R.forEach(r => { const d = Math.hypot(c[0] - r[0], c[1] - r[2]); if (d < bd) { bd = d; best = i; } }));
    const cp = C.map(c => [c[0], D.canal_level, c[1]]);
    const cpath = new Path(cp, 8);
    const sc = best * 8, half = 78;
    let low = 1e9; for (let s = sc - half; s <= sc + half; s += 3) { cpath.at(s, 0, o); low = Math.min(low, getH(o.x, o.z)); }
    arches(cpath, sc - half, sc + half, -6.4, 6.4, low - 3, 19.5, stoneM, scene, -0.3);
    for (const c of [-6.6, 6.6]) add(sweep(cpath, sc - half, sc + half, 3, [[c - 0.3, -0.3], [c - 0.3, 1.3], [c + 0.3, 1.3], [c + 0.3, -0.3]]), stoneM);
    out.aqueduct = cpath.at(sc, 0, {});
  }

  // road overbridges
  (D.road_bridges || []).forEach(rb => {
    if (rb.road) return;                              // carried on the modelled roads, below
    path.at(rb.s, 0, o); const tY = o.y, cx = o.x, cz = o.z;
    if (rb.s > L - 700) {                              // Grove Street and Morrison Street: girders over six roads and more
      const [dx, dz] = rb.dir, cr = Math.abs(dx * o.rx + dz * o.rz), w_ = rb.w, gy_ = [-1, 1].map(k => getH(cx + dx * k * 30, cz + dz * k * 30)), dY = Math.max(5.6, Math.min(7.5, Math.max(...gy_) - tY)), sg = dx * o.rx + dz * o.rz > 0 ? 1 : -1, a = -15.5 / cr, b = 12 / cr, g = [], st_ = [], bx = (l, h, d, x, y, z) => new THREE.BoxGeometry(l, h, d).translate(x, y, z), mk = (G, m) => { const me = new THREE.Mesh(mergeGeometries(G), m); me.position.set(cx, tY, cz); me.rotation.y = -Math.atan2(dz * sg, dx * sg); me.castShadow = me.receiveShadow = true; scene.add(me); };
      rb.deckY = tY + dY - 0.1; rb.half = 15; rb.gap = [0, 0, 14]; const ln = b - a, c = (a + b) / 2; g.push(bx(ln, 0.5, w_, c, dY - 0.4, 0)); for (const z of [-1, 1]) { g.push(bx(ln, 1.9, 0.35, c, dY + 0.3, z * w_ / 2), bx(ln, 0.14, 0.7, c, dY + 1.28, z * w_ / 2)); for (let x = a; x < b; x += 1.9) g.push(bx(0.12, 1.8, 0.62, x, dY + 0.3, z * w_ / 2)); for (const q_ of [-5.5, 5.47]) g.push(bx(0.3, dY, 0.3, q_ / cr, dY / 2 - 0.2, z * (w_ / 2 - 0.6))); }
      mk(g, frameM); for (const [x, e] of [[a, -1], [b, 1]]) { st_.push(bx(9, dY + 1.2, w_ + 0.6, x + e * 4.5, (dY + 1.2) / 2 - 1.4, 0)); for (const z of [-1, 1]) st_.push(bx(9, 1.3, 0.5, x + e * 4.5, dY + 0.45, z * w_ / 2)); } mk(st_, stoneM); add(sweep(new Path([[cx - dx * 40, 0, cz - dz * 40], [cx + dx * 40, 0, cz + dz * 40]], 80), 80 / 2 - 24, 80 / 2 + 24, 3, [[-w_ / 2 + 0.3, 0], [w_ / 2 - 0.3, 0]], () => 0, { yFn: () => tY + dY - 0.1 }), surfaceMat('setts', [112, 106, 98], 1.9, { side: THREE.DoubleSide, soot: 0.35 }), false); return;
    }
    const [dx, dz] = rb.dir, bw = (rb.w || 8) / 2, across = dx * o.rx + dz * o.rz, skewed = rb.s > J && Math.abs(across) < 0.85;
    const sk = skewed ? (o.tx * dx + o.tz * dz) / (o.tz * dx - o.tx * dz) : undefined, mid = 1.82 / across, rx = 5.4 / Math.abs(across), half = skewed ? rx + Math.abs(mid) + bw * Math.abs(sk) + 4 : rb.s > J ? 13 : 11;   // Dundee Street crosses at a sharp angle
    let gy = 0; for (const k of [-1, 1]) gy = Math.max(gy, getH(cx + dx * half * k, cz + dz * half * k));
    const deckY = Math.max(Math.min(gy, tY + 8.5), tY + 6.6);
    rb.deckY = deckY + 0.05; rb.half = half; rb.gap = skewed ? [mid, sk, rx + 1] : [1.5, 0, 9.4];   // the opening on each face: middle, slant, half-width
    const rp = new Path([[cx - dx * half, deckY, cz - dz * half], [cx + dx * half, deckY, cz + dz * half]], 2 * half);
    arches(rp, 1, 2 * half - 1, -bw, bw, tY - 1.2, 2 * half - 2, stoneM, scene, -0.2, skewed ? [rx, mid, sk] : rb.s > J ? [8.6, 1.5] : [4.6, 0.6]);
    for (const c of [-bw - 0.2, bw + 0.2]) add(sweep(rp, 0, 2 * half, 2, [[c - 0.3, -0.3], [c - 0.3, 1.1], [c + 0.3, 1.1], [c + 0.3, -0.3]]), stoneM);
    add(sweep(rp, 0, 2 * half, 2, [[-bw, -0.25], [-bw, 0.05], [bw, 0.05], [bw, -0.25]]), new THREE.MeshStandardMaterial({ color: 0x8f8470, roughness: 1 }), false);
  });

  // the streets over the main line in Edinburgh: level with each bridge, then falling to the ground between stone walls
  (D.streets || []).forEach(q => {
    const rb = D.road_bridges.find(b => b.name === q.name), sp = new Path(q.p.map(([x, z]) => [x, 0, z]), 4), w = rb.w / 2 - 0.15, deck = rb.deckY; let bd = 1e9, c0 = 0; path.at(rb.s, 0, o); const C = { x: o.x, z: o.z }, v = {};
    for (let s = 0; s < sp.len; s++) { sp.at(s, 0, v); const d = Math.hypot(v.x - C.x, v.z - C.z); if (d < bd) { bd = d; c0 = s; } }
    const n = Math.floor(sp.len / 2), G = [], Y = []; for (let i = 0; i <= n; i++) { G.push(Math.max(...[-w, 0, w].map(c => { sp.at(i * 2, c, v); return getH(v.x, v.z); })) + 0.1); }
    for (let i = 0; i <= n; i++) { const d = Math.max(0, Math.abs(i * 2 - c0) - rb.half), on = d === 0; Y.push(on ? deck + 0.07 : Math.max(G[i], deck + 0.07 - d / 13)); }
    for (let k = 0; k < 6; k++) for (let i = 1; i < n; i++) if (Math.abs(i * 2 - c0) > rb.half + 2) Y[i] = Math.max(G[i], (Y[i - 1] + 2 * Y[i] + Y[i + 1]) / 4);
    const yF = (s) => { const f = Math.min(n - 0.001, s / 2), i = Math.floor(f); return Y[i] + (Y[i + 1] - Y[i]) * (f - i); }, sides = surfaceMat('rubble', [134, 122, 100], 2.2, { side: THREE.DoubleSide, soot: 0.7 }), pav = surfaceMat('ashlar', [150, 142, 126], 2.4, { side: THREE.DoubleSide, soot: 0.5 }), pw = Math.min(2.2, w * 0.3);
    add(sweep(sp, 0, n * 2, 2, [[-w + pw, 0], [w - pw, 0]], () => 0, { yFn: yF }), surfaceMat('setts', [112, 106, 98], 1.9, { side: THREE.DoubleSide, soot: 0.35 }), false);
    for (const k of [-1, 1]) { const e = [k * w, k * (w - pw)].sort((a, b) => a - b); add(sweep(sp, 0, n * 2, 2, k < 0 ? [[e[0], 0.13], [e[1], 0.13], [e[1], -0.05]] : [[e[0], -0.05], [e[0], 0.13], [e[1], 0.13]], () => 0, { yFn: yF }), pav, false); }
    // walls, with a parapet wherever the street stands clear of the ground
    for (const k of [-1, 1]) { let a = null; const flush = (b) => { if (a !== null && b - a >= 2) for (const u of [0, 0.4]) add(sweep(sp, a * 2, b * 2, 2, [[k * (w + u), -1], [k * (w + u), 1.05]], () => 0, { yFn: (s, l) => { const top = yF(s); return l === undefined ? top : top; } }), sides); if (a !== null && b - a >= 2) { add(sweep(sp, a * 2, b * 2, 2, [[k * (w - 0.06), 1.05], [k * (w + 0.46), 1.05]], () => 0, { yFn: yF }), pav);
          const P = [], I = []; for (let i = a; i <= b; i++) { sp.at(i * 2, k * (w + 0.4), v); P.push(v.x, Y[i], v.z, v.x, Math.min(Y[i], getH(v.x, v.z)) - 1, v.z); if (i > a) { const q0 = (i - a - 1) * 2; I.push(q0, q0 + 1, q0 + 2, q0 + 2, q0 + 1, q0 + 3); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); g.setIndex(I); g.computeVertexNormals(); add(g, sides); } a = null; };
      for (let i = 0; i <= n; i++) { sp.at(i * 2, k * (w + 0.4), v); const high = Y[i] - getH(v.x, v.z) > 0.7 && Math.abs(i * 2 - c0 - rb.gap[0] - rb.gap[1] * k * rb.w / 2) > rb.gap[2]; if (high && a === null) a = i; else if (!high) flush(i); } flush(n); }
  });

  // ---- Colinton tunnel: a coursed stone lining, and a dressed arch between wing walls at each mouth
  const bore = [];
  for (let k = 0; k <= 24; k++) { const a = Math.PI * k / 24; bore.push([Math.cos(a) * 2.7, 3.6 + Math.sin(a) * 2.7]); }
  const boreProf = [[2.7, -1.2], [2.7, 1.2], ...bore, [-2.7, 1.2], [-2.7, -1.2]];
  const tunM = surfaceMat('ashlar', [118, 106, 92], 2.0, { side: THREE.DoubleSide, soot: 0.9, uv: true });
  add(sweep(path, TUN[0] + 5.4, TUN[1] - 5.4, 1, boreProf, () => 0, { uScale: 1, vScale: 1 }), tunM, true, true);
  out.tunnelMat = tunM;
  { const sh = add(sweep(path, TUN[0] + 7, TUN[1] - 7, 3, [[4.2, -2], [4.2, 5], [2.4, 7.6], [0, 8.4], [-2.4, 7.6], [-4.2, 5], [-4.2, -2]]), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false, depthWrite: false }), true, false); }   // the hill keeps the sun out of the bore
  { const faceM = surfaceMat('ashlar', [150, 136, 112], 1.9, { side: THREE.DoubleSide, soot: 0.75, grain: 0.75 }), dressM = surfaceMat('ashlar', [176, 160, 132], 3.1, { side: THREE.DoubleSide, soot: 0.6 }), turfM = surfaceMat('grass', [84, 104, 48], 1.6, { side: THREE.DoubleSide, soot: 0.5 });
    for (const [s, dir] of [[TUN[0] + 6, 1], [TUN[1] - 6, -1]]) {      // local +z runs into the hill
      path.at(s, 0, o); const g = new THREE.Group(), put = (geo, m, x = 0, y = 0, z = 0) => { const q = new THREE.Mesh(geo, m); q.position.set(x, y, z); q.castShadow = q.receiveShadow = true; g.add(q); return q; };
      const shape = new THREE.Shape(), HW = 6.3, TOP = 8.4; shape.moveTo(-HW, -3); shape.lineTo(HW, -3); shape.lineTo(HW, TOP); shape.lineTo(-HW, TOP); shape.lineTo(-HW, -3);
      const hole = new THREE.Path(); hole.moveTo(2.7, -2.9); bore.forEach(([x, y]) => hole.lineTo(x, y)); hole.lineTo(-2.7, -2.9); hole.lineTo(2.7, -2.9); shape.holes.push(hole);
      put(new THREE.ExtrudeGeometry(shape, { depth: 1.5, bevelEnabled: false }), faceM);
      put(new THREE.BoxGeometry(2 * HW, 0.3, 7), turfM, 0, TOP - 0.1, 4.4);                                   // turf between the parapet and the hill
      const N = 21, wedge = (a0, a1, r0, r1) => { const w = new THREE.Shape(); w.moveTo(Math.cos(a0) * r0, Math.sin(a0) * r0); w.lineTo(Math.cos(a0) * r1, Math.sin(a0) * r1); w.lineTo(Math.cos(a1) * r1, Math.sin(a1) * r1); w.lineTo(Math.cos(a1) * r0, Math.sin(a1) * r0); return new THREE.ExtrudeGeometry(w, { depth: 0.5, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.03, bevelSegments: 1 }); };
      for (let k = 0; k < N; k++) { const key = k === N >> 1; put(wedge(Math.PI * k / N + 0.012, Math.PI * (k + 1) / N - 0.012, 2.69, key ? 3.75 : 3.4), dressM, 0, 3.6, key ? -0.24 : -0.14); }
      for (const sd of [-1, 1]) for (let k = 0; k < 8; k++) { const w = k % 2 ? 0.95 : 0.66; put(new THREE.BoxGeometry(w, 0.56, 0.5), dressM, sd * (2.7 + w / 2), -0.62 + k * 0.58, 0.11); }
      put(new THREE.BoxGeometry(2 * HW + 0.3, 0.34, 0.9), dressM, 0, 7.5, 0.2); put(new THREE.BoxGeometry(2 * HW, 1.1, 0.62), faceM, 0, 8.2, 0.3); put(new THREE.BoxGeometry(2 * HW + 0.3, 0.26, 0.95), dressM, 0, 8.86, 0.3);
      for (const sd of [-1, 1]) {
        put(new THREE.BoxGeometry(1.0, 12, 0.9), faceM, sd * (HW - 0.5), 2.8, 0.1);
        // wing walls splay out and step down into the cutting
        const A = [sd * HW, 0.3], B = [sd * (HW + 3.5), -10], n = [A[1] - B[1], B[0] - A[0]], l = Math.hypot(...n) * sd, t = 0.7, nx = n[0] / l * t, nz = n[1] / l * t, wall = (y0A, y1A, y0B, y1B, e, m) => { const P = [], q = (a, b, c, d) => P.push(...a, ...b, ...c, ...a, ...c, ...d), v = (p, y, k) => [p[0] + nx * k, y, p[1] + nz * k]; const a0 = v(A, y0A, -e), a1 = v(A, y1A, -e), b0 = v(B, y0B, -e), b1 = v(B, y1B, -e), c0 = v(A, y0A, 1 + e), c1 = v(A, y1A, 1 + e), d0 = v(B, y0B, 1 + e), d1 = v(B, y1B, 1 + e); q(a0, b0, b1, a1); q(c0, d0, d1, c1); q(a1, b1, d1, c1); q(b0, d0, d1, b1); const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); G.computeVertexNormals(); put(G, m); };
        wall(-3, 8, -3, 2.8, 0, faceM); wall(8, 8.25, 2.8, 3.05, 0.15, dressM); put(new THREE.BoxGeometry(1.2, 6.4, 1.2), faceM, B[0] + nx / 2, 0.1, B[1]); put(new THREE.BoxGeometry(1.45, 0.25, 1.45), dressM, B[0] + nx / 2, 3.4, B[1]);
      }
      g.position.set(o.x, o.y, o.z); g.rotation.y = Math.atan2(o.tx, o.tz) + (dir < 0 ? Math.PI : 0); scene.add(g);
    }
  }

  // ---- telegraph poles & wires
  const poles = [], wires = [];
  let lastTop = null;
  for (let s0 = 20; s0 < L - 1120; s0 += 52) {
    let s = s0; while (path.at(s, -4.6, o) && inOpening(o.x, o.z, 2)) s += 2;      // none standing in the road or the canal
    if (inTunnel(s) || inTunnel(s + 30) || inTunnel(s - 30)) { lastTop = null; continue; }
    const lat = s > J - 60 ? -6.4 : -4.6;
    path.at(s, lat, o);
    const y = Math.max(o.y - 1.2, getH(o.x, o.z));
    if (y < o.y - 6) { lastTop = null; continue; }   // skip on viaducts/bridges
    poles.push([o.x, y, o.z, Math.atan2(o.tx, o.tz)]);
    const tops = [-0.55, 0.55, -0.35, 0.35].map((dx, k) => new THREE.Vector3(o.x + o.rx * dx, y + 7.3 - (k > 1 ? 0.6 : 0), o.z + o.rz * dx));
    if (lastTop) tops.forEach((t, k) => {
      const a = lastTop[k];
      for (let q2 = 0; q2 < 6; q2++) {
        const f0 = q2 / 6, f1 = (q2 + 1) / 6;
        const P = (f) => new THREE.Vector3().lerpVectors(a, t, f).add(new THREE.Vector3(0, -0.5 * 4 * f * (1 - f), 0));
        wires.push(P(f0), P(f1));
      }
    });
    lastTop = tops;
  }
  const poleM = new THREE.MeshStandardMaterial({ color: 0x4d4036, roughness: 0.9 });
  const pg = mergeGeometries([new THREE.CylinderGeometry(0.09, 0.13, 7.8, 6).translate(0, 3.9, 0), new THREE.BoxGeometry(1.5, 0.12, 0.12).translate(0, 7.25, 0), new THREE.BoxGeometry(1.0, 0.12, 0.12).translate(0, 6.65, 0)]);
  const pm = new THREE.InstancedMesh(pg, poleM, poles.length);
  poles.forEach(([x, y, z, r], i) => { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r); m4.compose(v3.set(x, y, z), q, one); pm.setMatrixAt(i, m4); });
  pm.castShadow = true; scene.add(pm);
  const wg = new THREE.BufferGeometry().setFromPoints(wires);
  scene.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x2a2826, transparent: true, opacity: 0.55 })));

  // ---- the other lines drawn on the map: Kingsknowe main line, the North British suburban line, Haymarket and Granton branches
  const slp = [], dbl2 = (pts, step) => {
    const mw = new Path(pts, step);
    add(sweep(mw, 0, mw.len, 3, [[-6.55, -1.1], [-5.4, 0], [1.75, 0], [2.9, -1.1]], () => 0, { uScale: 2.5, vScale: 2.5 }), ballastM, false);
    const g = []; for (const c of [-3.65 - 0.7525, -3.65 + 0.7525, -0.7525, 0.7525]) g.push(sweep(mw, 0, mw.len, 3, [[c - 0.04, 0.12], [c - 0.036, 0.29], [c + 0.036, 0.29], [c + 0.04, 0.12]]));
    add(mergeGeometries(g), railSideM, false); for (let s = 1; s < mw.len; s += 0.82) for (const c of [-3.65, 0]) slp.push([mw, s, c]); return mw;
  };
  out.mainwest = dbl2(D.mainwest, 4); out.others = D.others.map(p => dbl2(p, 4));
  // sidings: Slateford marshalling yard, Dalry sheds, Morrison Street depot
  const inst = {}, sidG = [], sidR = [];
  out.sidings = D.sidings.map((p, k) => {
    const lv = path.at(nearestS(path, p[p.length >> 1][0], p[p.length >> 1][1]), 0, {}).y, sp = new Path(p.map(q => [q[0], lv, q[1]]), 6);
    for (const c of [-0.7525, 0.7525]) { sidG.push(sweep(sp, 0, sp.len, 4, [[c - 0.036, 0.22], [c + 0.036, 0.22]])); sidR.push(sweep(sp, 0, sp.len, 4, [[c - 0.05, 0.02], [c - 0.036, 0.22], [c + 0.036, 0.22], [c + 0.05, 0.02]])); }
    for (let s = 1; s < sp.len; s += 0.86) slp.push([sp, s, 0, -0.07]); return sp;
  });
  out.depot = D.depot.map((d) => {     // Slateford yard, Dalry sheds, Morrison Street depot, the goods station: each leaves a running line
    const sp = new Path(d.p, 2); sp.kind = d.kind; sp.park = d.park; for (const c of [-0.7525, 0.7525]) { sidG.push(sweep(sp, 0, sp.len, 3, [[c - 0.036, 0.22], [c + 0.036, 0.22]])); sidR.push(sweep(sp, 0, sp.len, 3, [[c - 0.05, 0.02], [c - 0.036, 0.22], [c + 0.036, 0.22], [c + 0.05, 0.02]])); }
    for (let s = 1; s < sp.len; s += 0.86) slp.push([sp, s, 0, -0.07]); return sp; });
  { // the private siding across the river into West Mills, Colinton
    const P0 = D.westmill_siding, n = P0.length, y0 = path.at(nearestS(path, ...P0[0]), 0, {}).y, y1 = getH(...P0[n - 1]) + 0.3, pts = []; for (let k = 0; k < n - 1; k++) for (let j = 0; j < 6; j++) { const f = (k + j / 6) / (n - 1), a = P0[k], b = P0[k + 1]; pts.push([a[0] + (b[0] - a[0]) * j / 6, y0 + (y1 - y0) * f, a[1] + (b[1] - a[1]) * j / 6]); } pts.push([P0[n - 1][0], y1, P0[n - 1][1]]); const sp = new Path(pts, Math.hypot(pts[1][0] - pts[0][0], pts[1][2] - pts[0][2]));
    for (const c of [-0.7525, 0.7525]) { sidG.push(sweep(sp, 0, sp.len, 3, [[c - 0.036, 0.22], [c + 0.036, 0.22]])); sidR.push(sweep(sp, 0, sp.len, 3, [[c - 0.05, 0.02], [c - 0.036, 0.22], [c + 0.036, 0.22], [c + 0.05, 0.02]])); } for (let s = 1; s < sp.len; s += 0.86) slp.push([sp, s, 0, -0.07]);
    add(sweep(sp, 0, sp.len, 3, [[-4.6, -3.2], [-1.9, -0.02], [1.9, -0.02], [4.6, -3.2]]), surfaceMat('gravel', [92, 84, 70], 1.4, { side: THREE.DoubleSide }), false); }
  add(mergeGeometries(sidR), railSideM, false); add(mergeGeometries(sidG), railM, false);
  const slm = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.13, 0.26), sleeperM, slp.length);
  slp.forEach(([p, s, c, dy], i) => { p.at(s, c, o); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(o.tx, o.tz)); m4.compose(v3.set(o.x, o.y + 0.07 + (dy || 0), o.z), q, one); slm.setMatrixAt(i, m4); });
  slm.receiveShadow = true; scene.add(slm);

  // ---- post-and-wire fences either side of the branch
  const fp = [], fw = [];
  for (const sd of [-1, 1]) { let last = null; for (let s = 30; s < J - 90; s += 4) {
    if (inTunnel(s) || inTunnel(s + 14) || inTunnel(s - 14) || D.stations.some(S => Math.abs(S.s - s) < S.len / 2 + 30) || D.bridges.some(b => s > b.s0 - 12 && s < b.s1 + 12) || D.road_bridges.some(b => Math.abs(b.s - s) < 14)) { last = null; continue; }
    path.at(s, sd * 8.6, o); const y = getH(o.x, o.z); if (Math.abs(y - o.y) > 9) { last = null; continue; }
    fp.push([o.x, y, o.z, s * 1.7]); const p = [o.x, y, o.z]; if (last) for (const h of [0.45, 0.8, 1.12]) fw.push(new THREE.Vector3(last[0], last[1] + h, last[2]), new THREE.Vector3(p[0], p[1] + h, p[2])); last = p;
  } }
  const fpm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 1.35, 0.12).translate(0, 0.6, 0), new THREE.MeshStandardMaterial({ color: 0x6b6152, roughness: 0.95 }), fp.length);
  fp.forEach(([x, y, z, a], i) => { q.setFromEuler(new THREE.Euler(Math.sin(a) * 0.05, a, Math.cos(a * 2) * 0.05)); fpm.setMatrixAt(i, m4.compose(v3.set(x, y, z), q, one)); }); fpm.castShadow = true; scene.add(fpm);
  scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(fw), new THREE.LineBasicMaterial({ color: 0x4a453c, transparent: true, opacity: 0.4 })));

  // ---- roads and village landmarks
  { const wx = (x) => (x / 4 + 192 - D.w / 2) * D.mpp; D.villages = [[2640, 3060], [3530, 4340], [5430, 5600], [4880, 5300]].map(v => v.map(wx)); }
  out.roads = buildRoads(scene, D, path, bld, { add, stoneM, folk, tracks }); out.landmarks = buildLandmarks(scene, D, out.roads.lanes, { slateM, folk });

  // ---- people
  const cap = (r, l, x, y, z, rx, rz) => new THREE.CapsuleGeometry(r, l, 3, 8).rotateX(rx).rotateZ(rz).translate(x, y, z), lat = (p, sz = 0.72) => new THREE.LatheGeometry(p.map(q => new THREE.Vector2(...q)), 14).scale(1, 1, sz), NI = (L) => mergeGeometries(L.map(g => g.index ? g.toNonIndexed() : g));
  const bodyG = [NI([lat([[0.13, 0.62], [0.2, 0.64], [0.185, 0.95], [0.225, 1.22], [0.215, 1.36], [0.12, 1.45], [0.06, 1.5]]), new THREE.CylinderGeometry(0.085, 0.06, 0.8, 9).translate(0.095, 0.42, 0), new THREE.CylinderGeometry(0.085, 0.06, 0.8, 9).translate(-0.095, 0.42, 0.03), cap(0.052, 0.5, 0.255, 1.08, 0.02, -0.12, 0.12), cap(0.052, 0.5, -0.255, 1.08, 0.05, -0.3, -0.12), new THREE.BoxGeometry(0.09, 0.06, 0.22).translate(0.095, 0.03, 0.04), new THREE.BoxGeometry(0.09, 0.06, 0.22).translate(-0.095, 0.03, 0.07)]),
    NI([lat([[0.36, 0], [0.33, 0.12], [0.24, 0.5], [0.17, 0.82], [0.125, 0.98], [0.155, 1.12], [0.19, 1.27], [0.17, 1.36], [0.075, 1.43], [0.055, 1.48]], 0.85), cap(0.045, 0.42, 0.215, 1.1, 0.03, -0.25, 0.14), cap(0.045, 0.3, -0.2, 1.14, 0.08, -0.9, -0.1)])];
  const headG = new THREE.SphereGeometry(0.098, 14, 10).scale(0.9, 1.15, 1).translate(0, 1.59, 0.005), hatG = [mergeGeometries([new THREE.SphereGeometry(0.112, 14, 8, 0, 6.2832, 0, 1.6).scale(0.95, 1.15, 1.05).translate(0, 1.655, 0), new THREE.CylinderGeometry(0.155, 0.15, 0.014, 18).scale(0.92, 1, 1.08).translate(0, 1.655, 0)]), mergeGeometries([new THREE.CylinderGeometry(0.25, 0.26, 0.018, 20).scale(1, 1, 0.92).rotateX(0.1).translate(0, 1.67, 0), new THREE.CylinderGeometry(0.11, 0.13, 0.11, 14).translate(0, 1.72, -0.01), new THREE.SphereGeometry(0.06, 8, 6).translate(0.08, 1.74, 0.05), new THREE.SphereGeometry(0.115, 12, 8).translate(0, 1.6, -0.03)])];
  const cloth = [[0.035, 0.035, 0.045], [0.06, 0.05, 0.04], [0.045, 0.055, 0.075], [0.10, 0.085, 0.065], [0.16, 0.05, 0.05], [0.30, 0.28, 0.24], [0.07, 0.10, 0.08]], cM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), sk = new THREE.MeshStandardMaterial({ color: 0xc09070, roughness: 0.8 }), hc = new THREE.Color();
  for (const w of [0, 1]) { const F = folk.filter(f => f[4] === w); if (!F.length) continue; const A = [new THREE.InstancedMesh(bodyG[w], cM, F.length), new THREE.InstancedMesh(headG, sk, F.length), new THREE.InstancedMesh(hatG[w], cM, F.length)];
    F.forEach((f, i) => { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), f[3]); const k = 0.93 + 0.12 * f[5]; m4.compose(v3.set(f[0], f[1], f[2]), q, new THREE.Vector3(k, k, k)); A.forEach(m => m.setMatrixAt(i, m4)); const c = cloth[Math.floor(f[5] * 997) % (w ? 7 : 4)]; A[0].setColorAt(i, hc.setRGB(...c)); const c2 = cloth[Math.floor(f[5] * 331) % (w ? 6 : 3)]; A[2].setColorAt(i, hc.setRGB(...c2)); });
    A.forEach(m => { m.castShadow = m.receiveShadow = true; m.computeBoundingSphere(); scene.add(m); }); }
  { const A = [0, 1].map(w => { const F = walkers.filter(f => f.f === w), I = [[bodyG[w], cM], [headG, sk], [hatG[w], cM]].map(([g, m]) => { const im = new THREE.InstancedMesh(g, m, Math.max(1, F.length)); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; return im; }); F.forEach((f, i) => { I[0].setColorAt(i, hc.setRGB(...cloth[Math.floor(f.h * 997) % (w ? 7 : 4)])); I[2].setColorAt(i, hc.setRGB(...cloth[Math.floor(f.h * 331) % (w ? 6 : 3)])); }); return [F, I]; }), O = {}, UP_ = new THREE.Vector3(0, 1, 0), M_ = new THREE.Matrix4(), Q_ = new THREE.Quaternion(), V_ = new THREE.Vector3(), K_ = new THREE.Vector3();
    out.walk = (t) => { for (const [F, I] of A) { F.forEach((f, i) => { const l = f.p.len, x = f.s + f.dir * f.v * t, s = ((x % l) + l) % l, k = 0.93 + 0.12 * f.h; f.p.at(s, f.lat, O); Q_.setFromAxisAngle(UP_, Math.atan2(O.tx * f.dir, O.tz * f.dir)); M_.compose(V_.set(O.x, O.y + f.dy + 0.022 * Math.abs(Math.sin(x * 4.2)), O.z), Q_, K_.set(k, k, k)); I.forEach(m => m.setMatrixAt(i, M_)); }); I.forEach(m => { m.instanceMatrix.needsUpdate = true; }); } };
    mergeStatic(scene, startChildren); A.forEach(([, I]) => I.forEach(m => scene.add(m))); scene.add(...out.caley.cars); }
  return out;
}

function nearestS(path, x, z) { let b = 0, bd = 1e18; for (let i = 0; i < path.n; i += 4) { const d = (path.x[i] - x) ** 2 + (path.z[i] - z) ** 2; if (d < bd) { bd = d; b = i; } } return b; }

// stone arcade along a path (viaduct / aqueduct)
export function arches(path, s0, s1, wl, wr, bottom, span, mat, scene, topOff = -0.25, flat = null) {
  const n = Math.max(1, Math.round((s1 - s0) / span)), sp = (s1 - s0) / n, pier = Math.min(3.2, sp * 0.2);
  const o = {}, o2 = {};
  for (let k = 0; k < n; k++) {
    const a = s0 + k * sp, b = a + sp, m = (a + b) / 2;
    path.at(a, (wl + wr) / 2, o); path.at(b, (wl + wr) / 2, o2);
    const chord = Math.hypot(o2.x - o.x, o2.z - o.z);
    const topY = Math.min(o.y, o2.y) + topOff;
    const H = topY - bottom;
    const r = Math.max(1, Math.min((chord - pier) / 2, H - 3));
    const shape = new THREE.Shape();
    shape.moveTo(-chord / 2, 0); shape.lineTo(chord / 2, 0); shape.lineTo(chord / 2, H); shape.lineTo(-chord / 2, H); shape.lineTo(-chord / 2, 0);
    const spring = Math.max(0.5, H - r - 2.2);
    const hole = new THREE.Path();
    if (flat) { const [rx, off, sk] = flat, ry = sk === undefined ? H - 0.75 - Math.max(1.5, H - 5.0) : 1.5, sy = H - 0.7 - ry; hole.moveTo(off + rx, 0); hole.lineTo(off + rx, sy); hole.absellipse(off, sy, rx, ry, 0, Math.PI, false, 0); hole.lineTo(off - rx, 0); hole.lineTo(off + rx, 0); }     // wide segmental arch over two tracks
    else { hole.moveTo(r, 0); hole.lineTo(r, spring); hole.absarc(0, spring, r, 0, Math.PI, false); hole.lineTo(-r, 0); hole.lineTo(r, 0); }
    shape.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(shape, { depth: wr - wl, bevelEnabled: false, curveSegments: 14 });
    g.translate(0, 0, -(wr - wl) / 2); if (flat && flat[2]) { const q = g.attributes.position; for (let i = 0; i < q.count; i++) q.setX(i, q.getX(i) + flat[2] * q.getZ(i)); g.computeVertexNormals(); }      // on the skew
    const me = new THREE.Mesh(g, mat);
    me.position.set((o.x + o2.x) / 2, bottom, (o.z + o2.z) / 2);
    me.rotation.y = Math.atan2(o2.x - o.x, o2.z - o.z) - Math.PI / 2;
    me.castShadow = me.receiveShadow = true; scene.add(me);
  }
}
