// Lanark Road and the village roads: graded ribbons of rolled macadam with footways, boundary walls, bridges, lamps and horse traffic
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getH, surfaceMat } from './world.js';
import { Path, sweep, arches } from './rail.js';

// pale rolled whinstone: two wheel tracks worn smooth, a darker horse path between, loose chippings at the edges
function macadam() {
  const W = 512, H = 4096, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), im = g.createImageData(W, H), d = im.data;
  let s = 7; const R = () => (s = (s * 16807) % 2147483647) / 2147483647, grid = (n, m) => { const a = Float32Array.from({ length: n * m }, R); return (u, v) => { const x = u * (n - 1), y = (v % 1) * m, i = x | 0, j = y | 0, f = x - i, e = y - j, q = (a, b) => a * a * (3 - 2 * a) * b, F = f * f * (3 - 2 * f), E = e * e * (3 - 2 * e), j1 = (j + 1) % m, i1 = Math.min(n - 1, i + 1); return (a[j * n + i] * (1 - F) + a[j * n + i1] * F) * (1 - E) + (a[j1 * n + i] * (1 - F) + a[j1 * n + i1] * F) * E; }; };
  const n1 = grid(5, 24), n2 = grid(14, 110), n3 = grid(50, 400), n4 = grid(3, 40);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v = y / H, w = (n4(0.5, v) - 0.5) * 0.05; let k = 0.93 + 0.14 * (n1(u, v) - 0.5) + 0.16 * (n2(u, v) - 0.5) + 0.12 * (n3(u, v) - 0.5) + 0.10 * (R() - 0.5);
    for (const t of [0.20, 0.38, 0.62, 0.80]) k += 0.10 * Math.exp(-(((u + w - t) / 0.032) ** 2)) * (0.6 + 0.8 * n2(t, v));          // wheel tracks
    for (const t of [0.29, 0.71]) k -= 0.10 * Math.exp(-(((u + w - t) / 0.04) ** 2)) * (0.3 + n2(0.9 - t, v));                         // where the horses walk
    k -= 0.16 * Math.max(0, Math.abs(u - 0.5) * 2 - 0.86) / 0.14; const i = (y * W + x) * 4; d[i] = 186 * k; d[i + 1] = 176 * k; d[i + 2] = 157 * k; d[i + 3] = 255;
  }
  for (let k = 0; k < 46; k++) { const x = (0.27 + 0.05 * R() + (R() > 0.5 ? 0.42 : 0)) * W, y = R() * H; for (let q = 0; q < 9; q++) { const i = ((Math.floor(y + R() * 16) % H) * W + Math.floor(x + R() * 14)) * 4; for (const o of [0, 4, W * 4, W * 4 + 4]) if (i + o + 2 < d.length) { d[i + o] = 92; d[i + o + 1] = 74; d[i + o + 2] = 50; } } }   // and what they leave
  g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function buildRoads(scene, D, path, B, ctx) {
  const { add, stoneM, folk } = ctx, out = { lanes: {}, traffic: null }, o = {}, o2 = {};
  const roadM = new THREE.MeshStandardMaterial({ map: macadam(), roughness: 0.97, envMapIntensity: 0.7, side: THREE.DoubleSide }), footM = surfaceMat('gravel', [150, 141, 122], 1.1, { side: THREE.DoubleSide, soot: 0.3 }), kerbM = surfaceMat('ashlar', [150, 146, 136], 1.6, { side: THREE.DoubleSide, soot: 0.3 }), wallM = surfaceMat('rubble', [140, 130, 110], 2.0, { side: THREE.DoubleSide, soot: 0.5 }), vergeM = surfaceMat('grass', [92, 108, 54], 2.2, { side: THREE.DoubleSide, soot: 0 });
  const L = D.lanes.map(l => ({ ...l, path: new Path(l.p, 4) })); L.forEach(l => out.lanes[l.n] = l);
  // where houses stand, so walls stop at front doors
  const near = new Set(), V = B.V; for (let i = 0; i + 11 < V.length; i += 12) { const ax = V[i], az = V[i + 2], bx = V[i + 3], bz = V[i + 5], n = Math.ceil(Math.hypot(bx - ax, bz - az)); if (n > 200) continue; for (let k = 0; k <= n; k++) near.add(`${Math.floor((ax + (bx - ax) * k / n) / 2.5)},${Math.floor((az + (bz - az) * k / n) / 2.5)}`); }
  const built = (x, z) => { const i = Math.floor(x / 2.5), j = Math.floor(z / 2.5); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (near.has(`${i + a},${j + b}`)) return true; return false; };
  const toLane = (l, x, z) => { let b = 1e9, bi = 0; for (let i = 0; i < l.p.length; i++) { const d = Math.hypot(l.p[i][0] - x, l.p[i][2] - z); if (d < b) { b = d; bi = i; } } return [b, bi * 4]; };
  const village = (l, s) => { l.path.at(s, 0, o2); const Z = D.villages; return l.n !== 'lanark' && l.n !== 'bavelaw' && l.n !== 'curriehill' ? l.n !== 'gillespie' || o2.x > D.villages[3][0] : Z.some(([a, b]) => o2.x > a && o2.x < b); };
  const gates = [], hash = (k) => { const v = Math.sin(k * 127.1) * 43758.5; return v - Math.floor(v); };
  // front gardens: for each house set back from the road, a gate, a path to the door, a clipped hedge, lawn, borders and shrubs
  const plants = [], blooms = []; const hedgeM = surfaceMat('grass', [56, 78, 36], 0.7, { side: THREE.DoubleSide, soot: 0.5 }), lawnM = surfaceMat('grass', [98, 122, 56], 1.6, { side: THREE.DoubleSide, soot: 0.1 }), soilM = surfaceMat('forest', [84, 62, 42], 1.2, { side: THREE.DoubleSide, soot: 0.2 });
  const gardens = (l) => {
    const C = []; for (let i = 0; i + 11 < V.length; i += 12) { const ax = V[i], az = V[i + 2], bx = V[i + 3], bz = V[i + 5], n = Math.hypot(bx - ax, bz - az); if (n < 5.5 || n > 60) continue; const mx = (ax + bx) / 2, mz = (az + bz) / 2, P = l.p[0], Q = l.p[l.p.length - 1]; if (mx < Math.min(P[0], Q[0]) - 60 || mx > Math.max(P[0], Q[0]) + 60) continue; const [d, s] = toLane(l, mx, mz); if (d < l.w / 2 + 2.6 || d > l.w / 2 + 27 || s < 6 || s > l.path.len - 6) continue; if (!village(l, s)) continue; l.path.at(s, 0, o); if (Math.abs(((bx - ax) * o.tx + (bz - az) * o.tz) / n) < 0.8) continue; C.push({ d, s, n, sd: (mx - o.x) * o.rx + (mz - o.z) * o.rz > 0 ? 1 : -1 }); }
    C.sort((a, b) => a.d - b.d); const got = []; for (const c of C) { if (got.some(g => g.sd === c.sd && Math.abs(g.s - c.s) < (g.n + c.n) / 2 - 0.5)) continue; got.push(c); }
    for (const c of got) { const P = l.path, e = l.w / 2 + 0.75, y = (ss, lat) => { P.at(ss, lat, o2); return getH(o2.x, o2.z) - o2.y; }, a = Math.max(3, c.s - c.n / 2 - 2.2), b = Math.min(P.len - 3, c.s + c.n / 2 + 2.2), gs = c.s + (hash(c.s) - 0.5) * c.n * 0.4, far = c.d - 0.15, sd = c.sd; P.at(gs, sd * (c.d / 2 + e / 2), o); if (toTrack(path, o.x, o.z) < 12) continue; if (L.some(m => m !== l && toLane(m, o.x, o.z)[0] < m.w / 2 + 4)) continue;
      gates.push([l.n, sd, gs]); const str = (s0, s1, u0, u1, lift, m) => { if (s1 - s0 < 0.3 || u1 - u0 < 0.25) return; const k = Math.max(2, Math.ceil((u1 - u0) / 1.5)), prof = []; for (let i = 0; i <= k; i++) prof.push([sd * (u0 + (u1 - u0) * i / k), 0]); if (sd < 0) prof.reverse(); add(sweep(P, s0, s1, 1.6, prof, () => 0, { yFn: (ss, lat) => y(ss, lat) + lift }), m, false); };
      str(a, b, e, far, 0.05, lawnM); str(gs - 0.75, gs + 0.75, e - 0.7, far, 0.09, footM); str(a, gs - 1.2, far - 1.2, far, 0.1, soilM); str(gs + 1.2, b, far - 1.2, far, 0.1, soilM); if (far - e > 4) { str(a, a + 0.9, e, far - 1.2, 0.1, soilM); str(b - 0.9, b, e, far - 1.2, 0.1, soilM); }
      const box = (s0, s1) => { if (s1 - s0 < 1) return; const u = sd * (e + 0.35), h = 1.25 + 0.3 * hash(c.s * 3); add(sweep(P, s0, s1, 1.5, [[u - 0.32, -0.2], [u - 0.34, h * 0.8], [u - 0.2, h], [u + 0.2, h], [u + 0.34, h * 0.8], [u + 0.32, -0.2]], () => 0, { yFn: (ss) => y(ss, u) }), hedgeM); }; if (hash(c.s * 7.1) > 0.25) { box(a, gs - 1); box(gs + 1, b); }
      const put = (ss, u, r, L_) => { P.at(ss, sd * u, o2); L_.push([o2.x, getH(o2.x, o2.z), o2.z, r, hash(ss * 9.7 + u)]); }; for (let ss = a + 0.3; ss < b; ss += 0.34) if (Math.abs(ss - gs) > 1.3) for (const q of [0.35, 0.8]) put(ss + 0.2 * hash(ss), far - q, 0.16 + 0.12 * hash(ss * 2 + q), blooms); for (let k = 0; k < 2 + (far - e) / 3; k++) { const ss = a + (b - a) * hash(c.s + k * 3.3); if (Math.abs(ss - gs) > 1.8) put(ss, e + 1.4 + Math.max(0, far - e - 3) * hash(c.s * 2 + k), 0.45 + 0.6 * hash(k + c.s), plants); } }
  };
  // bridges over the railway and the river
  const over = []; (D.road_bridges || []).filter(b => b.road).forEach(b => { const l = out.lanes[b.road]; path.at(b.s, 0, o); const [, s] = toLane(l, o.x, o.z); over.push({ l, s, half: 9.5, bottom: o.y - 1.2, flat: [4.7, 0] }); });
  D.spans.forEach(b => { const l = out.lanes[b.road]; over.push({ l, s: (b.s0 + b.s1) / 2, half: (b.s1 - b.s0) / 2 + 3.5, bottom: b.water - 1.6, flat: null }); });
  for (const b of over) { const w = b.l.w / 2 + 0.2, P = b.l.path, a = Math.max(0, b.s - b.half), e = Math.min(P.len, b.s + b.half); arches(P, a, e, -w, w, b.bottom, 2 * b.half, stoneM, scene, -0.22, b.flat);
    for (const c of [-w + 0.1, w - 0.1]) { add(sweep(P, Math.max(0, a - 7), Math.min(P.len, e + 7), 2, [[c - 0.22, -2.2], [c - 0.22, 1.15], [c + 0.22, 1.15], [c + 0.22, -2.2]]), stoneM); add(sweep(P, Math.max(0, a - 7), Math.min(P.len, e + 7), 2, [[c - 0.3, 1.13], [c - 0.3, 1.3], [c + 0.3, 1.3], [c + 0.3, 1.13]]), kerbM); } }
  for (const l of L) {
    const P = l.path, w = l.w / 2, main = l.n === 'lanark', cw = main ? 3.75 : Math.min(3.1, w - 1.1), y0 = main ? 0.06 : 0.045, seg = 120;
    for (let s = 0; s < P.len - 0.5; s += seg) {
      const e = Math.min(P.len, s + seg), vil = village(l, (s + e) / 2);
      const g = sweep(P, s, e, 2, [[-cw, y0 - 0.02], [-cw * 0.5, y0 + 0.05], [0, y0 + 0.08], [cw * 0.5, y0 + 0.05], [cw, y0 - 0.02]]); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, (i % 5) / 4, uv.getY(i) * 4 / 60); add(g, roadM, false);
      for (const sd of [-1, 1]) { const foot = vil || sd < 0, a = sd * cw, b = sd * (w + 0.1), up = foot ? 0.13 : 0.04, prof = sd > 0 ? [[a, y0 - 0.05], [a, y0 + up], [b, y0 + up + 0.03]] : [[b, y0 + up + 0.03], [a, y0 + up], [a, y0 - 0.05]];
        add(sweep(P, s, e, 2, prof), foot ? footM : vergeM, false); if (foot && vil) add(sweep(P, s, e, 2, sd > 0 ? [[a, y0 - 0.04], [a, y0 + 0.135], [a + 0.16, y0 + 0.14]] : [[a - 0.16, y0 + 0.14], [a, y0 + 0.135], [a, y0 - 0.04]]), kerbM, false); }
    }
    // boundary walls, broken at side roads, gates, buildings and bridges
    if (main || l.n === 'gillespie' || l.n === 'baberton') gardens(l);
    for (const sd of [-1, 1]) { const c = sd * (w + 0.32); let run = null; const flush = (e) => { if (run !== null && e - run > 3) { const h = 1.05 + 0.35 * hash(run + sd), prof = [[c - 0.2, -0.7], [c - 0.17, h], [c, h + 0.12], [c + 0.17, h], [c + 0.2, -0.7]]; add(sweep(P, run, e, 3, prof), wallM); } run = null; };
      let gate = 30; for (let s = 1; s < P.len - 1; s += 1.5) { P.at(s, c, o); const vil = village(l, s); let ok = !built(o.x, o.z) && !over.some(b => b.l === l && Math.abs(s - b.s) < b.half + 6) && toTrack(path, o.x, o.z) > 5; if (ok) for (const m of L) if (m !== l && toLane(m, o.x, o.z)[0] < m.w / 2 + 1.5) { ok = false; break; } if (ok && D.terrace && l.n === 'woodhallterrace') ok = false; if (ok && gates.some(g => g[0] === l.n && g[1] === sd && Math.abs(g[2] - s) < 1.1)) ok = false;
        if (s > gate) { ok = false; if (s > gate + 2.6) gate = s + (vil ? 70 + 60 * hash(s) : 90 + 130 * hash(s)); } if (ok && run === null) run = s; else if (!ok) flush(s - 1.5); if (run !== null && s - run > 60) { const r = s; flush(s); run = r; } } flush(P.len - 1); }
  }
  { const tuft = mergeGeometries([0, 1, 2, 3, 4].map(k => new THREE.IcosahedronGeometry(0.62, 1).translate(Math.sin(k * 2.4) * 0.42, 0.45 + 0.28 * (k % 3), Math.cos(k * 2.4) * 0.42))), M4 = new THREE.Matrix4(), Qn = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color(), lay = (g, m, A, pal) => { if (!A.length) return; const im = new THREE.InstancedMesh(g, m, A.length); A.forEach((p, i) => { im.setMatrixAt(i, M4.compose(new THREE.Vector3(p[0], p[1] + 0.03, p[2]), Qn.setFromAxisAngle(Y, p[4] * 6.3), new THREE.Vector3(p[3], p[3] * (0.9 + 0.5 * p[4]), p[3]))); im.setColorAt(i, col.setHex(pal[Math.floor(p[4] * 997) % pal.length])); }); im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im); };
    lay(tuft, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }), plants, [0x3f5a2a, 0x4c6a30, 0x35502c, 0x5b7038]); lay(tuft, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }), blooms, [0x4f7034, 0x456230, 0x5a7a3a, 0xb8485a, 0xd9c9d6, 0x8a6ab0, 0xe0b040, 0xc86a8a, 0x4f7034]); }
  // gas lamps in the villages
  const lamps = []; for (const n of ['lanark', 'baberton', 'gillespie', 'woodhallterrace']) { const l = out.lanes[n]; for (let s = 12, k = 0; s < l.path.len - 5; s += 42, k++) if (village(l, s)) { l.path.at(s, (k % 2 ? 1 : -1) * (Math.min(3.75, l.w / 2 - 1.1) + 0.4), o); if (toTrack(path, o.x, o.z) > 8) lamps.push([o.x, o.y + 0.15, o.z]); } }
  const iron = new THREE.MeshStandardMaterial({ color: 0x1d2421, roughness: 0.6, metalness: 0.3 }), glass = new THREE.MeshStandardMaterial({ color: 0xe8ead8, roughness: 0.15, envMapIntensity: 1.4 }), q = new THREE.Quaternion(), m4 = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), v3 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  const inst = (g, m, list) => { const im = new THREE.InstancedMesh(g, m, list.length); list.forEach((p, i) => im.setMatrixAt(i, m4.compose(v3.set(p[0], p[1], p[2]), q.setFromAxisAngle(UP, p[3] || 0), one))); im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im); return im; };
  inst(mergeGeometries([new THREE.CylinderGeometry(0.05, 0.07, 3.1, 8).translate(0, 1.55, 0), new THREE.CylinderGeometry(0.11, 0.13, 0.5, 8).translate(0, 0.25, 0), new THREE.CylinderGeometry(0.02, 0.02, 0.6, 5).rotateZ(Math.PI / 2).translate(0, 2.9, 0), new THREE.ConeGeometry(0.22, 0.2, 4).rotateY(0.785).translate(0, 3.72, 0)]), iron, lamps);
  inst(new THREE.CylinderGeometry(0.19, 0.12, 0.45, 4).rotateY(0.785).translate(0, 3.38, 0), glass, lamps);
  // villagers on the footways
  for (const n of ['lanark', 'kirkgate', 'baberton', 'stationbrae', 'gillespie', 'woodhallterrace']) { const l = out.lanes[n], cw = Math.min(3.75, l.w / 2 - 1.1); for (let s = 6, k = 1; s < l.path.len - 4; k++) { const vil = village(l, s); s += vil ? 5 + 24 * hash(k * 3.3 + l.w) : 60 + 160 * hash(k * 5.1); if (s > l.path.len - 4) break; const sd = vil && hash(k * 7.7) > 0.5 ? 1 : -1; l.path.at(s, sd * (cw + 0.5 + 0.9 * hash(k * 2.9)), o); if (toTrack(path, o.x, o.z) < 6) continue; const a = Math.atan2(o.tx, o.tz) + (hash(k * 9.1) > 0.5 ? Math.PI : 0) + (hash(k) - 0.5) * 0.7, w = hash(k * 4.3) > 0.5 ? 1 : 0; folk.push([o.x, o.y + y0foot, o.z, a, w, hash(k * 11.3)]); if (hash(k * 6.1) > 0.62) folk.push([o.x + o.rx * 0.62, o.y + y0foot, o.z + o.rz * 0.62, a + 0.1, 1 - w, hash(k * 13.7)]); } }
  out.traffic = new Traffic(scene, out.lanes, hash);
  return out;
}
const y0foot = 0.2;
function toTrack(path, x, z) { let b = 1e18; for (let i = 0; i < path.n; i += 3) { const d = (path.x[i] - x) ** 2 + (path.z[i] - z) ** 2; if (d < b) b = d; } return Math.sqrt(b); }

// horses and carts, walking pace, legs and wheels turning
export class Traffic {   // cab: hansoms instead of carts; with no lanes, `runs` are cabs standing at [x, y, z, heading]
  constructor(scene, lanes, hash, runs = [['lanark', 105, 1], ['gillespie', 150, 5], ['baberton', 90, 9], ['woodhallterrace', 120, 3]], cab = false) {
    const cap = (r, l, x, y, z, rx = 0) => new THREE.CapsuleGeometry(r, l, 4, 10).rotateX(rx).translate(x, y, z), NI = (a) => mergeGeometries(a.map(g => g.index ? g.toNonIndexed() : g));
    const horse = NI([cap(0.33, 0.95, 0, 1.28, 0, Math.PI / 2).scale(0.92, 1, 1), cap(0.2, 0.62, 0, 1.68, 0.92, 0.72), cap(0.115, 0.4, 0, 2.0, 1.34, 2.05), cap(0.05, 0.55, 0, 1.15, -0.86, -0.25), new THREE.ConeGeometry(0.04, 0.14, 5).translate(0.06, 2.2, 1.15), new THREE.ConeGeometry(0.04, 0.14, 5).translate(-0.06, 2.2, 1.15), new THREE.SphereGeometry(0.36, 10, 8).translate(0, 1.27, -0.5)]);
    const tack = NI([new THREE.TorusGeometry(0.27, 0.07, 6, 14).rotateX(-0.35).translate(0, 1.5, 0.66), new THREE.BoxGeometry(0.64, 0.1, 0.4).translate(0, 1.62, 0.05), new THREE.BoxGeometry(0.05, 0.06, 2.7).translate(0.46, 1.15, -0.6), new THREE.BoxGeometry(0.05, 0.06, 2.7).translate(-0.46, 1.15, -0.6)]);
    const leg = NI([new THREE.CylinderGeometry(0.095, 0.055, 0.6, 7).translate(0, -0.3, 0), new THREE.CylinderGeometry(0.05, 0.045, 0.5, 7).translate(0, -0.82, 0), new THREE.CylinderGeometry(0.06, 0.085, 0.13, 8).translate(0, -1.06, 0.01)]);
    const plank = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
    const cart = cab ? NI([plank(1.22, 0.75, 1.15, 0, 1.2, -2.55), plank(1.22, 0.95, 0.06, 0, 2.02, -3.1), plank(0.05, 0.95, 0.35, 0.59, 2.02, -2.95), plank(0.05, 0.95, 0.35, -0.59, 2.02, -2.95), plank(1.28, 0.07, 1.35, 0, 2.53, -2.5), plank(0.05, 1.0, 0.05, 0.58, 2.02, -1.99), plank(0.05, 1.0, 0.05, -0.58, 2.02, -1.99), plank(1.2, 0.07, 0.75, 0, 0.72, -1.75), plank(1.16, 0.6, 0.05, 0, 1.05, -1.45).rotateX(0), plank(0.9, 0.08, 0.45, 0, 2.15, -3.45), plank(0.8, 0.06, 0.3, 0, 1.45, -3.4)]) : NI([plank(1.35, 0.08, 2.3, 0, 1.0, -2.6), plank(0.06, 0.5, 2.3, 0.68, 1.28, -2.6), plank(0.06, 0.5, 2.3, -0.68, 1.28, -2.6), plank(1.35, 0.5, 0.06, 0, 1.28, -1.45), plank(1.35, 0.5, 0.06, 0, 1.28, -3.75), plank(1.2, 0.3, 0.3, 0, 1.55, -1.7)]);
    const load = NI([0, 1, 2, 3, 4, 5, 6].map(k => new THREE.SphereGeometry(0.34, 8, 6).scale(1, 0.72, 1.25).translate((k % 3 - 1) * 0.4, 1.38 + (k > 5 ? 0.3 : 0), -2.1 - Math.floor(k / 3) * 0.66)));
    const wheel = (() => { const a = [new THREE.TorusGeometry(0.62, 0.045, 6, 26).rotateY(Math.PI / 2), new THREE.CylinderGeometry(0.1, 0.1, 0.24, 8).rotateZ(Math.PI / 2)]; for (let k = 0; k < 6; k++) a.push(new THREE.BoxGeometry(0.045, 1.22, 0.05).rotateX(k * Math.PI / 6)); return NI(a); })();
    const man = NI([cap(0.19, 0.4, 0, 2.15, -1.75), cap(0.08, 0.35, 0.1, 1.75, -1.5, 1.3), cap(0.08, 0.35, -0.1, 1.75, -1.5, 1.3), cap(0.05, 0.4, 0.2, 2.15, -1.55, -0.9), cap(0.05, 0.4, -0.2, 2.15, -1.55, -0.9), new THREE.SphereGeometry(0.13, 10, 8).scale(1, 0.7, 1.1).translate(0, 2.72, -1.72)]), face = new THREE.SphereGeometry(0.1, 10, 8).scale(0.9, 1.15, 1).translate(0, 2.6, -1.72);
    this.rigs = []; const pushLane = (n, gap, seed) => { const l = lanes[n]; for (let s = 20, k = 0; s < l.path.len - 20; k++) { this.rigs.push({ P: l.path, s, dir: k % 2 ? 1 : -1, v: 1.35 + 0.9 * hash(k * 2.3 + seed), h: hash(k * 5.7 + seed), lat: Math.min(1.75, l.w * 0.16) }); s += gap * (0.35 + 1.3 * hash(k * 3.1 + seed)); } };
    if (lanes) runs.forEach(r => pushLane(...r)); else runs.forEach((at, k) => this.rigs.push({ at, h: hash(k * 3.7 + 1) })); if (cab) { man.translate(0, 0.42, -1.72); face.translate(0, 0.42, -1.72); load.scale(0, 0, 0); } const N = this.rigs.length, M = (c, r = 0.9) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
    const mk = (g, m, n, col) => { const i = new THREE.InstancedMesh(g, m, n); i.castShadow = i.receiveShadow = true; i.frustumCulled = false; if (col) for (let k = 0; k < n; k++) i.setColorAt(k, col(k)); scene.add(i); return i; };
    const coats = [0x4a2c18, 0x2b1c13, 0x6e4a2b, 0x8c8479, 0x1d1815], paint = [0x3a5a7a, 0x7a3428, 0x3f5a3a, 0x6a5a42, 0x294a5c], C = (h) => new THREE.Color(h);
    this.coat = (k) => C(coats[Math.floor(this.rigs[k].h * 991) % 5]); this.M = { horse: mk(horse, M(0xffffff, 0.75), N, this.coat), leg: mk(leg, M(0xffffff, 0.8), N * 4, k => this.coat(k >> 2)), tack: mk(tack, M(0x2a1b10, 0.7), N), cart: mk(cart, M(0xffffff), N, k => C(cab ? [0x15171b, 0x1a2233, 0x2a1216][Math.floor(this.rigs[k].h * 613) % 3] : paint[Math.floor(this.rigs[k].h * 613) % 5])), load: mk(load, M(0xffffff, 1), N, k => C([0x9a8a68, 0x23211f, 0xa89868][Math.floor(this.rigs[k].h * 337) % 3])), wheel: mk(wheel, M(cab ? 0x6a3a1c : 0x8a4a2c), N * 2), man: mk(man, M(0xffffff), N, k => C([0x2a2622, 0x3a3430, 0x26303a][Math.floor(this.rigs[k].h * 77) % 3])), face: mk(face, M(0xc09070), N) };
    this.o = {}; this.a = new THREE.Matrix4(); this.b = new THREE.Matrix4(); this.e = new THREE.Euler(); this.q = new THREE.Quaternion(); this.p = new THREE.Vector3(); this.one = new THREE.Vector3(1, 1, 1);
  }
  update(t) {
    const { o, a, b, e, q, p, one, M } = this;
    this.rigs.forEach((r, k) => {
      if (r.at) { e.set(0, r.at[3], 0, 'YXZ'); a.compose(p.set(r.at[0], r.at[1], r.at[2]), q.setFromEuler(e), one); for (const n of ['horse', 'tack', 'cart', 'load', 'man', 'face']) M[n].setMatrixAt(k, a); [[0.17, 0.52], [-0.17, 0.52], [0.17, -0.55], [-0.17, -0.55]].forEach(([lx, lz], j) => { b.makeRotationX(0.04 * (j - 1.5)); b.setPosition(lx, 1.13, lz); M.leg.setMatrixAt(k * 4 + j, b.premultiply(a)); }); for (const j of [0, 1]) { b.makeRotationX(k); b.setPosition(j ? 0.84 : -0.84, 0.66, -2.6); M.wheel.setMatrixAt(k * 2 + j, b.premultiply(a)); } return; }
      const L = r.P.len - 8, x = r.s + r.dir * r.v * t, s = 4 + (((x - 4) % L) + L) % L; r.P.at(s, r.dir * -r.lat, o); const sl = r.P.slope(Math.min(L, Math.max(4, s))) * r.dir, ph = (x / 1.55) * Math.PI * 2 * r.dir + r.h * 6;
      e.set(-Math.atan(sl), Math.atan2(o.tx * r.dir, o.tz * r.dir), 0, 'YXZ'); a.compose(p.set(o.x, o.y + 0.12, o.z), q.setFromEuler(e), one);
      for (const n of ['horse', 'tack', 'cart', 'load', 'man', 'face']) M[n].setMatrixAt(k, a);
      [[0.17, 0.52, 0], [-0.17, 0.52, Math.PI], [0.17, -0.55, Math.PI * 1.5], [-0.17, -0.55, Math.PI * 0.5]].forEach(([lx, lz, f], j) => { b.makeRotationX(0.34 * Math.sin(ph + f)); b.setPosition(lx, 1.13, lz); M.leg.setMatrixAt(k * 4 + j, b.premultiply(a)); });
      for (const j of [0, 1]) { b.makeRotationX(x * r.dir / 0.66); b.setPosition(j ? 0.84 : -0.84, 0.66, -2.6); M.wheel.setMatrixAt(k * 2 + j, b.premultiply(a)); }
    });
    for (const n in M) M[n].instanceMatrix.needsUpdate = true;
  }
}
