// The railway: alignment, permanent way, structures, stations, landmarks
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getH, wallMaterial, gableGeo, stoneMat, STONE } from './world.js';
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

export function buildRailway(scene, D, path, renderer) {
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
  tracks.push({ s0: bal.s - 75, s1: bal.s + 70, off: s => -4.5 * ramp(s, bal.s - 75, bal.s - 45) * (1 - ramp(s, bal.s + 40, bal.s + 70)) });  // Balerno run-round loop
  // goods yard: a trailing spur running south-west from the station (as on the OS 25-inch map)
  const yp = new Path(D.yard, 4), YL = yp.len;
  out.yard = yp;
  tracks.push({ p: yp, s0: 14, s1: YL - 6, off: () => 0 });
  tracks.push({ p: yp, s0: 60, s1: YL - 14, off: s => 4.5 * ramp(s, 60, 90) });     // coal road
  tracks.push({ p: yp, s0: 80, s1: YL - 30, off: s => 9 * ramp(s, 80, 115) });      // coal drops
  tracks.push({ p: yp, s0: 70, s1: YL - 40, off: s => -4.5 * ramp(s, 70, 100) });   // goods shed road
  const F0 = ENDS - 330, F1 = ENDS - 270;
  [-24, -17, -10].forEach(o => tracks.push({ s0: F0, s1: ENDS, off: s => o * ramp(s, F0, F1) }));
  [11, 18].forEach(o => tracks.push({ s0: F0, s1: ENDS, off: s => 3.65 + (o - 3.65) * ramp(s, F0, F1) }));
  out.tracks = tracks;
  const fanOffsets = { a: -24, b: -17, c: -10, d: 11, e: 18 };

  // ---- materials
  const ballastT = tex(ballastCanvas()); ballastT.repeat.set(1, 1);
  const ballastM = new THREE.MeshStandardMaterial({ map: ballastT, roughness: 1, color: 0xb0a898 });
  const railM = new THREE.MeshStandardMaterial({ color: 0x8a8580, metalness: 0.85, roughness: 0.32 });
  const railSideM = new THREE.MeshStandardMaterial({ color: 0x4a3326, roughness: 0.9 });
  const sleeperM = new THREE.MeshStandardMaterial({ color: 0x3b3027, roughness: 0.95 });
  const ironM = new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.6, metalness: 0.5 });
  const oxideM = new THREE.MeshStandardMaterial({ color: 0x4a2f28, roughness: 0.7, metalness: 0.2 });
  const stoneM = stoneMat([150, 138, 116]);
  const darkStoneM = stoneMat([118, 108, 94], { soot: 0.6, seed: 9 });
  const redStoneM = stoneMat([150, 72, 54], { seed: 13 });
  const woodM = new THREE.MeshStandardMaterial({ color: 0x6e5a44, roughness: 0.9 });
  const creamM = new THREE.MeshStandardMaterial({ color: 0xd9cfb6, roughness: 0.8 });
  const slateM = new THREE.MeshStandardMaterial({ color: 0x3c3f45, roughness: 0.7, side: THREE.DoubleSide });
  const brickM = new THREE.MeshStandardMaterial({ color: 0x7a4535, roughness: 0.95 });
  const frameM = new THREE.MeshStandardMaterial({ color: 0x2c2e31, roughness: 0.6, metalness: 0.4 });
  out.mats = { stoneM, darkStoneM, ironM, woodM };
  [ballastM, railM, railSideM, oxideM, stoneM, darkStoneM, ironM, frameM].forEach(m => m.side = THREE.DoubleSide);

  const add = (g, m, cast = true, recv = true) => { const me = new THREE.Mesh(g, m); me.castShadow = cast; me.receiveShadow = recv; scene.add(me); return me; };
  const inTunnel = s => s > TUN[0] - 2 && s < TUN[1] + 2;

  // ---- ballast
  const single = [[-2.9, -1.3], [-1.75, 0], [1.75, 0], [2.9, -1.3]];
  const dbl = [[-2.9, -1.3], [-1.75, 0], [5.4, 0], [6.55, -1.3]];
  add(sweep(path, 0, J - 60, 2, single, () => 0, { uScale: 2.5, vScale: 2.5 }), ballastM, false);
  add(sweep(path, J - 62, ENDS - 300, 2, dbl, () => 0, { uScale: 2.5, vScale: 2.5 }), ballastM, false);
  // yards: wide slabs
  add(sweep(path, bal.s - 85, bal.s + 80, 2, [[-8.5, -0.8], [-7.5, 0], [2.9, 0], [3.9, -0.8]], () => 0, { uScale: 2.5, vScale: 2.5 }), ballastM, false);
  add(sweep(yp, 10, YL, 2, [[-8.5, -0.8], [-7.5, 0], [12.5, 0], [13.5, -0.8]], s => 0, { uScale: 2.5, vScale: 2.5 }), ballastM, false);
  add(sweep(path, ENDS - 340, ENDS + 4, 2, [[-28, -0.6], [-27, 0], [22, 0], [23, -0.6]], () => 0, { uScale: 2.5, vScale: 2.5 }), ballastM, false);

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
  const platM = new THREE.MeshStandardMaterial({ color: 0x8c8474, roughness: 0.95, side: THREE.DoubleSide });
  const copeM = new THREE.MeshStandardMaterial({ color: 0xb9b2a2, roughness: 0.85, side: THREE.DoubleSide });
  const platform = (s0, s1, offFn, side, width = 5) => {
    const e = 1.55, sg = side;
    const prof = [[e, -1.2], [e, 0.82], [e + 0.45, 0.95], [e + width, 0.95], [e + width, -1.6]].map(([a, b]) => [a * sg, b]);
    if (sg < 0) prof.reverse();
    add(sweep(path, s0, s1, 2, prof, offFn), platM);
    add(sweep(path, s0, s1, 2, [[e * sg, 0.82], [(e + 0.5) * sg, 0.97]].sort((a, b) => a[0] - b[0]), offFn), copeM, false);
  };
  const building = (s, lateral, len, dep, h, opts = {}) => {
    path.at(s, lateral, o);
    const grp = new THREE.Group();
    const wallM = opts.wall || stoneM;
    const body = new THREE.Mesh(new THREE.BoxGeometry(dep, h + 1.5, len), wallM); body.position.y = (h + 1.5) / 2 - 1.5; grp.add(body);
    const roof = new THREE.Mesh(gableGeo(), slateM); roof.scale.set(len + 0.8, dep * 0.45, dep + 0.8); roof.rotation.y = Math.PI / 2; roof.position.y = h; grp.add(roof);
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
    grp.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    grp.position.set(o.x, o.y + 0.95, o.z); grp.rotation.y = Math.atan2(o.tx, o.tz);
    scene.add(grp); return grp;
  };
  const board = (s, lateral, name) => {
    path.at(s, lateral, o);
    const g = new THREE.Group();
    const b = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.66), new THREE.MeshStandardMaterial({ map: nameboard(name), roughness: 0.6, side: THREE.DoubleSide }));
    b.position.y = 2.4; b.rotation.y = Math.PI / 2; g.add(b);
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

  D.stations.forEach((S) => {
    const s0 = S.s - S.len / 2, s1 = S.s + S.len / 2;
    if (S.kind === 'terminus') return;
    if (S.kind === 'branch') {
      const side = S.side >= 0 ? -1 : 1;  // side 1 = left of travel
      platform(s0, s1, () => 0, side);
      building(S.s + 8, side * 9.2, 22, 6.5, 4.6, { canopy: 3.2, face: -side });
      board(s0 + 12, side * 5.2, S.name); board(s1 - 12, side * 5.2, S.name);
      sigBox(s1 + 25, -side * 7);
      signal(s0 - 120, -side * 3.0); signal(s1 + 70, side * 3.0, -1);
    } else {
      platform(s0, s1, () => 0, -1);
      platform(s0, s1, () => 3.65, 1);
      building(S.s, -9.2, 26, 7, 5, { canopy: 3.4, face: 1 });
      building(S.s + 20, 12.85, 18, 6, 4.4, { canopy: 3.2, face: -1 });
      board(s0 + 14, -5.2, S.name); board(s1 - 14, 8.9, S.name);
      sigBox(s1 + 30, -8);
      signal(s0 - 160, -2.6); signal(s1 + 90, 6.3, -1);
    }
  });
  // junction signals and box
  signal(J - 180, -2.6); signal(J - 120, 6.3, -1); sigBox(J - 40, -9);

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
  for (let k = 0; k < 5; k++) { yp.at(100 + k * 20, 13.5, o); const c = new THREE.Mesh(new THREE.ConeGeometry(4, 2.2, 7), coalM); c.position.set(o.x, getH(o.x, o.z) + 0.9, o.z); c.scale.z = 0.6; c.receiveShadow = true; scene.add(c); }

  // ---- Princes Street terminus
  const tf = ENDS;
  const lanes = [[-20.5, 3.9], [-5.0, 6.9], [7.3, 4.2], [21.3, 3.5]];
  lanes.forEach(([c, w]) => {
    const prof = [[c - w / 2, -1], [c - w / 2, 0.95], [c + w / 2, 0.95], [c + w / 2, -1]];
    add(sweep(path, tf - 270, tf + 3, 2, prof), platM);
  });
  // concourse slab beyond buffers
  add(sweep(path, tf + 2, tf + 30, 2, [[-30, -1], [-30, 0.95], [26, 0.95], [26, -1]]), new THREE.MeshStandardMaterial({ color: 0x9a9384, roughness: 0.9 }));
  // trainshed: ridge-and-furrow glazed roof on iron columns
  const shedS0 = tf - 250, shedS1 = tf + 22;
  const glassM = new THREE.MeshStandardMaterial({ color: 0x9fb0b6, roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false });
  const bays = [[-28, -14], [-14, 0], [0, 12], [12, 24]];
  const eave = 9.5;
  bays.forEach(([a, b]) => {
    const m = (a + b) / 2;
    add(sweep(path, shedS0, shedS1, 3, [[a, eave], [m, eave + 4.2], [b, eave]], () => 0, { yFn: () => 0 }), glassM, false, false);
    // rafters
    for (let s = shedS0; s <= shedS1; s += 6) {
      path.at(s, 0, o);
      const r = new THREE.Mesh(new THREE.BoxGeometry(b - a, 0.35, 0.2), frameM);
      const mid = {}; path.at(s, m, mid);
      r.position.set(mid.x, o.y + eave + 0.1, mid.z); r.rotation.y = Math.atan2(o.tx, o.tz) + Math.PI / 2; r.castShadow = true; scene.add(r);
    }
    add(sweep(path, shedS0, shedS1, 3, [[m - 0.15, eave + 4.2], [m + 0.15, eave + 4.2]]), frameM, true, false);
  });
  // gutters/girders along each line of columns
  [-28, -14, 0, 12, 24].forEach(c => {
    add(sweep(path, shedS0, shedS1, 3, [[c - 0.4, eave - 1.0], [c - 0.4, eave], [c + 0.4, eave], [c + 0.4, eave - 1.0]]), frameM, true, false);
    for (let s = shedS0 + 4; s < shedS1; s += 12) {
      if (c === 0 || c === 12) { path.at(s, c === 0 ? -5 : 7.3, o); } else path.at(s, c, o);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, eave, 8), frameM); col.position.set(o.x, o.y + eave / 2, o.z); col.castShadow = true; scene.add(col);
    }
  });
  // outer side walls
  [-30, 26].forEach(c => add(sweep(path, shedS0, shedS1, 3, [[c, -1], [c, eave + 0.5]].map(p => p), () => 0), darkStoneM));

  // ---- The Caledonian Hotel (1903): red sandstone L around the station's end
  const corner = new THREE.Vector3(...[0, 0, 0]);
  const pr = D.roads.princes, lr = D.roads.lothian;
  corner.set(pr[0][0], 0, pr[0][1]);
  const dirP = new THREE.Vector2(pr[1][0] - pr[0][0], pr[1][1] - pr[0][1]).normalize();      // east along Princes St
  const dirL = new THREE.Vector2(lr[1][0] - lr[0][0], lr[1][1] - lr[0][1]).normalize();      // south along Lothian Rd
  const gY = getH(corner.x, corner.z);
  const hotelWall = wallMaterial({ floor: 3.9, kind: 2 });
  const hotel = [];
  const hb = (cx, cz, w, d, h, rot) => hotel.push([cx, cz, w, d, h, rot]);
  // north range along Princes Street / Rutland St: runs west from the corner
  const nW = 92, eW = 96, dep = 19;
  const nCen = [corner.x - dirP.x * nW / 2 + dirL.x * dep / 2 + 4, corner.z - dirP.y * nW / 2 + dirL.y * dep / 2 + 4];
  const eCen = [corner.x + dirL.x * eW / 2 - dirP.x * dep / 2 + 4, corner.z + dirL.y * eW / 2 - dirP.y * dep / 2 + 4];
  const rotN = Math.atan2(dirP.y, dirP.x), rotE = Math.atan2(dirL.y, dirL.x);
  hb(nCen[0], nCen[1], nW, dep, 27, rotN); hb(eCen[0], eCen[1], eW, dep, 27, rotE);
  const cc = [corner.x - dirP.x * 12 + dirL.x * 12, corner.z - dirP.y * 12 + dirL.y * 12];
  hb(cc[0], cc[1], 26, 26, 31, rotN);   // corner pavilion
  const hm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), hotelWall, hotel.length);
  const red = new THREE.Color().setRGB(0.62, 0.33, 0.25, THREE.SRGBColorSpace);
  const qq = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  hotel.forEach(([x, z, w, d, h, r], i) => {
    qq.setFromAxisAngle(up, -r); m4.compose(v3.set(x, gY - 3 + (h + 3) / 2, z), qq, new THREE.Vector3(w, h + 3, d));
    hm.setMatrixAt(i, m4); hm.setColorAt(i, red);
    // mansard roof with dormers
    const roof = new THREE.Mesh(gableGeo(true), slateM);
    roof.scale.set(w + 0.6, i === 2 ? 14 : 8, d + 0.6); roof.position.set(x, gY + h, z); roof.rotation.y = -r; roof.castShadow = true; scene.add(roof);
    if (i < 2) for (let k = 0; k < Math.floor(w / 6); k++) for (const sd of [-1, 1]) {
      const dm = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.6, 1.6), new THREE.MeshStandardMaterial({ color: 0x8c4636, roughness: 0.9 }));
      const t = -w / 2 + 3 + k * 6, c = Math.cos(r), sn = Math.sin(r);
      dm.position.set(x + t * c - sd * (d / 2 - 2.2) * sn, gY + h + 2.2, z + t * sn + sd * (d / 2 - 2.2) * c); dm.rotation.y = -r; dm.castShadow = true; scene.add(dm);
    }
  });
  hm.castShadow = true; hm.receiveShadow = true; scene.add(hm);
  // corner cupola
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.8, 6, 12), new THREE.MeshStandardMaterial({ color: 0x8c4636, roughness: 0.9 }));
  cup.position.set(cc[0], gY + 31 + 10, cc[1]); scene.add(cup);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(3.4, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x4f7564, roughness: 0.5, metalness: 0.4 }));
  dome.position.set(cc[0], gY + 31 + 13, cc[1]); scene.add(dome);
  // station entrance arches facing the corner (dark recesses)
  for (let k = -1; k <= 1; k++) {
    const a = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 7), new THREE.MeshStandardMaterial({ color: 0x18140f }));
    const c = Math.cos(rotN), sn = Math.sin(rotN);
    a.position.set(cc[0] + (k * 6) * c - (-13.05) * sn * 0, gY + 3.5, cc[1] + (k * 6) * sn - 13.05);
    a.position.set(cc[0] + k * 6 * c + 13.05 * sn, gY + 3.5, cc[1] + k * 6 * sn - 13.05 * c);
    a.rotation.y = -rotN + Math.PI; scene.add(a);
  }
  out.hotel = new THREE.Vector3(cc[0], gY + 20, cc[1]);

  // ---- Edinburgh Castle on its rock
  const [cx, cz] = D.castle;
  const top = getH(cx, cz);
  const castleM = stoneMat([118, 112, 100], { seed: 31, soot: 0.35 });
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
  spire(Lm.stcuthbert, [44, 20, 14], [8, 34], 18, 0.3);
  spire(Lm.stjohn, [40, 16, 14], [9, 28], 0, 0.3);
  spire(Lm.currie_kirk, [20, 9, 7], [5, 14], 7, 0.6, stoneM);
  spire(Lm.colinton_kirk, [22, 10, 8], [5.5, 16], 9, 0.2, stoneM);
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

  // ---- bridges
  const deckW = (s) => s > J - 60 ? [-2.9, 6.55] : [-2.9, 2.9];
  D.bridges.forEach(b => {
    const s0 = b.s0, s1 = b.s1, len = s1 - s0;
    const [wl, wr] = deckW((s0 + s1) / 2);
    // lowest ground under the bridge
    let low = 1e9; for (let s = s0; s <= s1; s += 2) { path.at(s, 0, o); low = Math.min(low, getH(o.x, o.z)); }
    path.at((s0 + s1) / 2, 0, o); const railY = o.y;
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
    const sc = best * 8, half = 95;
    let low = 1e9; for (let s = sc - half; s <= sc + half; s += 3) { cpath.at(s, 0, o); low = Math.min(low, getH(o.x, o.z)); }
    arches(cpath, sc - half, sc + half, -5.5, 5.5, low - 3, 14, stoneM, scene, -0.3);
    for (const c of [-5.6, 5.6]) add(sweep(cpath, sc - half, sc + half, 3, [[c - 0.3, -0.3], [c - 0.3, 1.3], [c + 0.3, 1.3], [c + 0.3, -0.3]]), ironM);
    out.aqueduct = cpath.at(sc, 0, {});
  }

  // the Union Canal crosses over the branch on a small single-arch aqueduct
  if (D.canal_cross) {
    const C = D.canal; path.at(D.canal_cross, 0, o); const tY = o.y, tx = o.x, tz = o.z;
    let best = 0, bd = 1e18; C.forEach((c, i) => { const d = (c[0] - tx) ** 2 + (c[1] - tz) ** 2; if (d < bd) { bd = d; best = i; } });
    const cpath = new Path(C.map(c => [c[0], D.canal_level, c[1]]), 8);
    const sc = best * 8;
    arches(cpath, sc - 9, sc + 9, -6, 6, tY - 1.2, 18, stoneM, scene, -0.3);
    for (const c of [-6.1, 6.1]) add(sweep(cpath, sc - 9, sc + 9, 3, [[c - 0.35, -0.3], [c - 0.35, 1.2], [c + 0.35, 1.2], [c + 0.35, -0.3]]), stoneM);
  }

  // road overbridges (Lanark Road crosses the branch at Redhall)
  (D.road_bridges || []).forEach(rb => {
    path.at(rb.s, 0, o); const tY = o.y, cx = o.x, cz = o.z;
    const [dx, dz] = rb.dir, half = 11;
    let gy = 0; for (const k of [-1, 1]) gy = Math.max(gy, getH(cx + dx * half * k, cz + dz * half * k));
    const deckY = Math.max(gy, tY + 7.2);
    const rp = new Path([[cx - dx * half, deckY, cz - dz * half], [cx + dx * half, deckY, cz + dz * half]], 2 * half);
    arches(rp, 1, 2 * half - 1, -4.2, 4.2, tY - 1.2, 2 * half - 2, stoneM, scene, -0.2);
    for (const c of [-4.4, 4.4]) add(sweep(rp, 0, 2 * half, 2, [[c - 0.3, -0.3], [c - 0.3, 1.1], [c + 0.3, 1.1], [c + 0.3, -0.3]]), stoneM);
    add(sweep(rp, 0, 2 * half, 2, [[-4.1, -0.25], [-4.1, 0.05], [4.1, 0.05], [4.1, -0.25]]), new THREE.MeshStandardMaterial({ color: 0x8f8470, roughness: 1 }), false);
  });

  // ---- Colinton tunnel
  const bore = [];
  for (let k = 0; k <= 16; k++) { const a = Math.PI * k / 16; bore.push([Math.cos(a) * 2.7, 3.6 + Math.sin(a) * 2.7]); }
  const boreProf = [[2.7, -1.2], ...bore, [-2.7, -1.2]];
  const tunT = tex(tunnelCanvas()); tunT.repeat.set(1, 1);
  const tunM = new THREE.MeshStandardMaterial({ map: tunT, roughness: 0.95, side: THREE.DoubleSide, color: 0x8a8278 });
  const tm = add(sweep(path, TUN[0] - 2, TUN[1] + 2, 1.5, boreProf, () => 0, { uScale: 3, vScale: 3 }), tunM, true, true);
  out.tunnelMat = tunM;
  for (const [s, dir] of [[TUN[0] + 6, 1], [TUN[1] - 6, -1]]) {
    path.at(s, 0, o);
    const shape = new THREE.Shape();
    shape.moveTo(-9, -3); shape.lineTo(9, -3); shape.lineTo(9, 11); shape.lineTo(-9, 11); shape.lineTo(-9, -3);
    const hole = new THREE.Path(); hole.moveTo(2.7, -1.2); bore.forEach(([x, y]) => hole.lineTo(x, y)); hole.lineTo(-2.7, -1.2); hole.lineTo(2.7, -1.2);
    shape.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(shape, { depth: 1.6, bevelEnabled: false });
    g.translate(0, 0, -0.8);
    const portal = new THREE.Mesh(g, darkStoneM); portal.castShadow = portal.receiveShadow = true;
    portal.position.set(o.x, o.y, o.z); portal.rotation.y = Math.atan2(o.tx, o.tz); scene.add(portal);
    const cope = new THREE.Mesh(new THREE.BoxGeometry(19, 0.6, 2.2), stoneM); cope.position.set(o.x, o.y + 11.2, o.z); cope.rotation.y = Math.atan2(o.tx, o.tz); scene.add(cope);
    // wing walls splay out into the cutting
    for (const sd of [-1, 1]) {
      const ww = new THREE.Mesh(new THREE.BoxGeometry(1.2, 9, 10), darkStoneM);
      const back = {}; path.at(s - dir * 5, sd * 9.5, back);
      ww.position.set(back.x, o.y + 2.5, back.z); ww.rotation.y = Math.atan2(o.tx, o.tz) + sd * dir * 0.35; ww.castShadow = true; scene.add(ww);
    }
  }

  // ---- telegraph poles & wires
  const poles = [], wires = [];
  let lastTop = null;
  for (let s = 20; s < ENDS - 280; s += 52) {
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

  // ---- main line west towards Kingsknowe (static)
  const mw = new Path(D.mainwest, 4);
  out.mainwest = mw;
  add(sweep(mw, 0, mw.len, 3, [[-6.55, -1.3], [-5.4, 0], [1.75, 0], [2.9, -1.3]]), ballastM, false);
  const mwr = [];
  for (const c of [-3.65 - 0.7525, -3.65 + 0.7525, -0.7525, 0.7525]) mwr.push(sweep(mw, 0, mw.len, 3, [[c - 0.04, 0.12], [c - 0.036, 0.29], [c + 0.036, 0.29], [c + 0.04, 0.12]]));
  add(mergeGeometries(mwr), railSideM, false);
  const sl2 = []; for (let s = 1; s < mw.len; s += 0.82) for (const c of [-3.65, 0]) sl2.push([s, c]);
  const slm = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.13, 0.26), sleeperM, sl2.length);
  sl2.forEach(([s, c], i) => { mw.at(s, c, o); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(o.tx, o.tz)); m4.compose(v3.set(o.x, o.y + 0.07, o.z), q, one); slm.setMatrixAt(i, m4); });
  slm.receiveShadow = true; scene.add(slm);
  mergeStatic(scene, startChildren);
  return out;
}

// stone arcade along a path (viaduct / aqueduct)
function arches(path, s0, s1, wl, wr, bottom, span, mat, scene, topOff = -0.25) {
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
    hole.moveTo(r, 0); hole.lineTo(r, spring); hole.absarc(0, spring, r, 0, Math.PI, false); hole.lineTo(-r, 0); hole.lineTo(r, 0);
    shape.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(shape, { depth: wr - wl, bevelEnabled: false, curveSegments: 14 });
    g.translate(0, 0, -(wr - wl) / 2);
    const me = new THREE.Mesh(g, mat);
    me.position.set((o.x + o2.x) / 2, bottom, (o.z + o2.z) / 2);
    me.rotation.y = Math.atan2(o2.x - o.x, o2.z - o.z) - Math.PI / 2;
    me.castShadow = me.receiveShadow = true; scene.add(me);
  }
}
