// Rolling stock and smoke. Vehicles are built with +z forward, +x to the left, y up, origin at rail level.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { tankSide, cabSide, coachSide, wagonSide, smokeSprite } from './textures.js';

const M = (color, rough = 0.5, metal = 0.1, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
const MAT = {
  blue: M(0x2f5fa8, 0.32, 0.25), black: M(0x151515, 0.45, 0.3), maroon: M(0x4a1c22, 0.45, 0.2), red: M(0xb0201c, 0.5, 0.1),
  steel: M(0x6c6a66, 0.35, 0.85), brass: M(0xc8a24a, 0.25, 0.9), coal: M(0x111111, 0.95, 0), glass: M(0x1c2228, 0.1, 0.4),
  roof: M(0x8d8a84, 0.85, 0, { side: THREE.DoubleSide }), under: M(0x1a1a1a, 0.8, 0.2), wood: M(0x3a2a20, 0.9, 0), cream: M(0xe8e0cc, 0.6, 0),
  lamp: M(0xffffff, 0.3, 0, { emissive: 0xfff2c8, emissiveIntensity: 0.6 }), fire: M(0x000000, 1, 0, { emissive: 0xff7a1a, emissiveIntensity: 2.5 }),
  crew: M(0x232a3a, 0.9, 0), blackD: M(0x151515, 0.6, 0.2, { side: THREE.DoubleSide }), skin: M(0xc99a7c, 0.8, 0),
};
const cylZ = (r, len, seg = 24) => new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2);
const cylX = (r, len, seg = 24) => new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2);
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
function mesh(g, m, x = 0, y = 0, z = 0) { const me = new THREE.Mesh(g, m); me.position.set(x, y, z); me.castShadow = true; me.receiveShadow = true; return me; }

function wheelGeo(r, spokes, w = 0.13) {
  const parts = [];
  const tyre = new THREE.TorusGeometry(r - 0.045, 0.06, 8, 40); tyre.scale(1, 1, w / 0.12); tyre.rotateY(Math.PI / 2);
  const flange = cylX(r + 0.035, 0.03, 40); flange.translate(-w / 2, 0, 0);
  const tread = new THREE.CylinderGeometry(r, r, w, 40, 1, true).rotateZ(Math.PI / 2);
  parts.push({ g: mergeGeometries([tyre.toNonIndexed(), flange.toNonIndexed(), tread.toNonIndexed()]), m: 'steel' });
  const centre = [cylX(0.16, w + 0.06, 16).toNonIndexed(), new THREE.TorusGeometry(r - 0.12, 0.04, 6, 36).rotateY(Math.PI / 2).toNonIndexed()];
  for (let k = 0; k < spokes; k++) {
    const sp = box(0.04, r - 0.2, 0.06); sp.translate(0, (r - 0.2) / 2 + 0.1, 0); sp.rotateX(k / spokes * Math.PI * 2); centre.push(sp.toNonIndexed());
  }
  if (r > 0.6) { const bw = box(0.06, 0.18, r * 0.8); bw.translate(0, -r * 0.62, 0); centre.push(bw.toNonIndexed()); }
  parts.push({ g: mergeGeometries(centre), m: 'centre' });
  return parts;
}
function wheelset(r, spokes, gauge = 1.435, centreMat = MAT.blue) {
  const g = new THREE.Group();
  const parts = wheelGeo(r, spokes);
  for (const sx of [-1, 1]) for (const p of parts) { const me = mesh(p.g, p.m === 'steel' ? MAT.steel : centreMat, sx * gauge / 2, 0, 0); if (sx < 0) me.rotation.y = Math.PI; g.add(me); }
  g.add(mesh(cylX(0.07, gauge), MAT.black));
  return g;
}

// ------------------------------------------------------------ Caledonian 0-4-4T (McIntosh-type branch tank)
export function buildTank(num = '1') {
  const root = new THREE.Group(); const body = new THREE.Group(); root.add(body);
  const BY = 2.35;  // boiler centre line
  body.add(mesh(box(1.25, 0.75, 9.8), MAT.black, 0, 0.82, 0.35));                   // frames
  body.add(mesh(box(2.5, 0.06, 9.7), MAT.black, 0, 1.25, 0.35));                     // running plate
  for (const sx of [-1, 1]) body.add(mesh(box(0.05, 0.26, 9.7), MAT.maroon, sx * 1.24, 1.1, 0.35));
  body.add(mesh(box(2.6, 0.46, 0.16), MAT.red, 0, 1.02, 5.25)); body.add(mesh(box(2.6, 0.46, 0.16), MAT.red, 0, 1.02, -4.55));
  for (const z of [5.45, -4.75]) for (const sx of [-1, 1]) {
    body.add(mesh(cylZ(0.09, 0.42, 12), MAT.black, sx * 0.87, 1.02, z));
    body.add(mesh(cylZ(0.2, 0.05, 18), MAT.steel, sx * 0.87, 1.02, z + Math.sign(z) * 0.22));
  }
  // smokebox, door, boiler, bands
  body.add(mesh(cylZ(0.8, 0.95, 32), MAT.black, 0, BY, 4.55));
  const door = new THREE.SphereGeometry(0.78, 28, 10, 0, Math.PI * 2, 0, 0.42).rotateX(Math.PI / 2); body.add(mesh(door, MAT.black, 0, BY, 4.7));
  body.add(mesh(cylZ(0.07, 0.12, 10), MAT.steel, 0, BY, 5.08));
  body.add(mesh(box(0.06, 0.06, 0.9), MAT.steel, 0, BY, 5.07).rotateZ(0.5));
  body.add(mesh(cylZ(0.69, 3.6, 32), MAT.blue, 0, BY, 2.3));
  for (const z of [3.9, 2.9, 1.8, 0.7]) body.add(mesh(cylZ(0.705, 0.07, 32), MAT.black, 0, BY, z));
  for (const sx of [-1, 1]) body.add(mesh(cylZ(0.018, 3.6, 6), MAT.brass, sx * 0.74, BY + 0.35, 2.3));   // handrails
  // chimney with capuchon lip
  const ch = new THREE.LatheGeometry([[0.36, 0], [0.26, 0.12], [0.23, 0.3], [0.23, 0.85], [0.29, 0.92], [0.3, 1.02], [0.22, 1.02]].map(([x, y]) => new THREE.Vector2(x, y)), 24);
  body.add(mesh(ch, MAT.black, 0, BY + 0.62, 4.55));
  // dome with Ramsbottom safety valves
  const dome = new THREE.LatheGeometry([[0.52, 0], [0.42, 0.1], [0.38, 0.32], [0.33, 0.5], [0.2, 0.6], [0, 0.63]].map(([x, y]) => new THREE.Vector2(x, y)), 24);
  body.add(mesh(dome, MAT.blue, 0, BY + 0.6, 2.25));
  for (const sx of [-0.09, 0.09]) body.add(mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.32, 10), MAT.brass, sx, BY + 1.35, 2.25));
  body.add(mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.22, 10), MAT.brass, 0, 3.95, -0.0));      // whistle
  // side tanks with lined panels
  const tl = tankSide(), tr = tankSide();
  const tankMats = (outer) => [outer === 'L' ? new THREE.MeshStandardMaterial({ map: tl, roughness: 0.32, metalness: 0.2 }) : MAT.blue, outer === 'R' ? new THREE.MeshStandardMaterial({ map: tr, roughness: 0.32, metalness: 0.2 }) : MAT.blue, MAT.blue, MAT.blue, MAT.blue, MAT.blue];
  body.add(mesh(box(0.56, 1.45, 3.1), tankMats('L'), 0.97, 2.0, 1.85));
  body.add(mesh(box(0.56, 1.45, 3.1), tankMats('R'), -0.97, 2.0, 1.85));
  // cab
  const cs = cabSide(num);
  const cabSideM = new THREE.MeshStandardMaterial({ map: cs, roughness: 0.32, metalness: 0.2 });
  body.add(mesh(box(2.56, 2.6, 0.08), MAT.blue, 0, 2.55, 0.3));                                     // spectacle plate
  for (const sx of [-0.62, 0.62]) body.add(mesh(new THREE.CircleGeometry(0.22, 20), MAT.glass, sx, 3.1, 0.35));
  for (const sx of [-1, 1]) {
    body.add(mesh(box(0.06, 1.4, 2.25), [sx > 0 ? cabSideM : MAT.blue, sx < 0 ? cabSideM : MAT.blue, MAT.blue, MAT.blue, MAT.blue, MAT.blue], sx * 1.25, 1.98, -0.85));
    body.add(mesh(box(0.06, 1.2, 0.3), MAT.blue, sx * 1.25, 3.25, 0.15));
    body.add(mesh(box(0.06, 1.2, 0.3), MAT.blue, sx * 1.25, 3.25, -1.85));
  }
  const roofG = new THREE.CylinderGeometry(3.2, 3.2, 2.45, 32, 1, true, -0.42, 0.84).rotateX(-Math.PI / 2);
  roofG.translate(0, 3.85 - 3.2 + 0.0, 0);
  const roof = mesh(roofG, MAT.blackD, 0, 0, -0.85); body.add(roof);
  body.add(mesh(box(2.7, 0.05, 2.5), MAT.black, 0, 3.93, -0.85));
  // backhead & firehole
  body.add(mesh(box(1.4, 1.3, 0.1), MAT.black, 0, 2.2, 0.2));
  const fire = mesh(box(0.42, 0.3, 0.02), MAT.fire, 0, 1.75, 0.14); body.add(fire);
  // bunker with coal
  body.add(mesh(box(2.5, 1.55, 2.35), MAT.blue, 0, 2.05, -3.15));
  const coal = new THREE.IcosahedronGeometry(1, 3); const cp = coal.attributes.position;
  for (let i = 0; i < cp.count; i++) cp.setY(i, cp.getY(i) * 0.25 + Math.sin(cp.getX(i) * 9) * 0.03 + Math.cos(cp.getZ(i) * 11) * 0.03);
  coal.computeVertexNormals(); coal.scale(1.15, 1, 1.05);
  body.add(mesh(coal, MAT.coal, 0, 2.85, -3.1));
  // lamp on buffer beam and on bunker
  body.add(mesh(box(0.24, 0.3, 0.2), MAT.black, 0, 1.45, 5.2)); body.add(mesh(new THREE.CircleGeometry(0.08, 14), MAT.lamp, 0, 1.45, 5.31));
  // steps, sandboxes
  for (const sx of [-1, 1]) for (const z of [0.0, -2.1]) body.add(mesh(box(0.35, 0.04, 0.3), MAT.black, sx * 1.2, 0.72, z));
  // crew
  const man = (x, z, lean) => {
    const g = new THREE.Group();
    g.add(mesh(new THREE.CapsuleGeometry(0.2, 0.75, 4, 8), MAT.crew, 0, 2.05, 0));
    g.add(mesh(new THREE.SphereGeometry(0.13, 12, 8), MAT.skin, 0, 2.72, 0.02));
    g.add(mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.08, 12), MAT.crew, 0, 2.85, 0.04));
    g.position.set(x, 0, z); g.rotation.z = lean; body.add(g); return g;
  };
  man(0.85, -0.6, -0.12); const fireman = man(-0.55, -1.2, 0.05);
  // wheels
  const wheels = [];
  for (const [z, r, n] of [[3.05, 0.686, 14], [0.45, 0.686, 14], [-2.75, 0.45, 9], [-3.95, 0.45, 9]]) {
    const ws = wheelset(r, n); ws.position.set(0, r, z); root.add(ws); wheels.push({ g: ws, r });
  }
  // coupling rods (outside cranks)
  const rods = [];
  for (const sx of [-1, 1]) {
    const rod = mesh(box(0.05, 0.11, 2.75), MAT.steel, sx * 0.86, 0.686, 1.75); root.add(rod);
    rods.push({ m: rod, ph: sx > 0 ? 0 : Math.PI / 2 });
    for (const z of [3.05, 0.45]) { const pin = mesh(cylX(0.06, 0.12, 10), MAT.steel, sx * 0.83, 0, z); rod.userData.pins = rod.userData.pins || []; }
  }
  // firebox glow light in the cab
  const glow = new THREE.PointLight(0xffa865, 0, 14, 1.5); glow.position.set(0, 2.1, -0.6); body.add(glow);
  const head = new THREE.SpotLight(0xffe0a0, 0, 60, 0.5, 0.7, 1.4); head.position.set(0, 1.5, 5.4); head.target.position.set(0, 1.0, 30); body.add(head); body.add(head.target);
  return { root, len: 10.4, pivot: 3.3, wheels, rods, rodR: 0.28, rodY: 0.686, chimney: new THREE.Vector3(0, 4.0, 4.55), glow, fire, head, fireman, driverR: 0.686, kind: 'loco' };
}

// ------------------------------------------------------------ Caledonian 4-4-0 express engine with six-wheeled tender
export function buildExpress(num = '766') {
  const root = new THREE.Group(); const body = new THREE.Group(); root.add(body);
  const BY = 2.55;
  body.add(mesh(box(1.25, 0.8, 9.0), MAT.black, 0, 0.95, 0.6));
  body.add(mesh(box(2.55, 0.06, 9.0), MAT.black, 0, 1.4, 0.6));
  for (const sx of [-1, 1]) body.add(mesh(box(0.05, 0.3, 9.0), MAT.maroon, sx * 1.27, 1.25, 0.6));
  body.add(mesh(box(2.6, 0.46, 0.16), MAT.red, 0, 1.08, 5.1));
  for (const sx of [-1, 1]) { body.add(mesh(cylZ(0.09, 0.42, 12), MAT.black, sx * 0.87, 1.08, 5.3)); body.add(mesh(cylZ(0.2, 0.05, 18), MAT.steel, sx * 0.87, 1.08, 5.52)); }
  body.add(mesh(cylZ(0.84, 1.0, 32), MAT.black, 0, BY, 4.45));
  body.add(mesh(new THREE.SphereGeometry(0.82, 28, 10, 0, Math.PI * 2, 0, 0.42).rotateX(Math.PI / 2), MAT.black, 0, BY, 4.6));
  body.add(mesh(cylZ(0.76, 4.4, 32), MAT.blue, 0, BY, 1.75));
  for (const z of [3.6, 2.4, 1.2, 0.0]) body.add(mesh(cylZ(0.775, 0.07, 32), MAT.black, 0, BY, z));
  const ch = new THREE.LatheGeometry([[0.36, 0], [0.26, 0.12], [0.24, 0.3], [0.24, 0.6], [0.3, 0.68], [0.31, 0.76], [0.22, 0.76]].map(([x, y]) => new THREE.Vector2(x, y)), 24);
  body.add(mesh(ch, MAT.black, 0, BY + 0.68, 4.45));
  const dome = new THREE.LatheGeometry([[0.5, 0], [0.4, 0.1], [0.36, 0.3], [0.3, 0.45], [0.18, 0.53], [0, 0.55]].map(([x, y]) => new THREE.Vector2(x, y)), 24);
  body.add(mesh(dome, MAT.blue, 0, BY + 0.66, 2.0));
  // splashers over the big drivers
  for (const sx of [-1, 1]) for (const z of [1.55, -1.1]) {
    const sp = new THREE.CylinderGeometry(1.08, 1.08, 0.18, 32, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(Math.PI / 2);
    body.add(mesh(sp, MAT.blue, sx * 0.85, 1.0, z));
  }
  body.add(mesh(box(2.6, 1.5, 0.08), MAT.blue, 0, 2.85, -1.4));
  for (const sx of [-1, 1]) body.add(mesh(box(0.06, 1.3, 1.6), MAT.blue, sx * 1.27, 2.1, -2.2));
  const roofG = new THREE.CylinderGeometry(3.2, 3.2, 1.8, 32, 1, true, -0.42, 0.84).rotateX(-Math.PI / 2); roofG.translate(0, 3.95 - 3.2, 0);
  body.add(mesh(roofG, MAT.blackD, 0, 0, -2.2));
  const wheels = [];
  for (const [z, r, n] of [[1.55, 0.99, 20], [-1.1, 0.99, 20], [3.6, 0.5, 10], [4.75, 0.5, 10]]) { const ws = wheelset(r, n); ws.position.set(0, r, z); root.add(ws); wheels.push({ g: ws, r }); }
  const rods = [];
  for (const sx of [-1, 1]) { const rod = mesh(box(0.05, 0.11, 2.65), MAT.steel, sx * 0.9, 0.99, 0.225); root.add(rod); rods.push({ m: rod, ph: sx > 0 ? 0 : Math.PI / 2 }); }
  body.add(mesh(box(0.24, 0.3, 0.2), MAT.black, 0, 1.55, 5.1)); body.add(mesh(new THREE.CircleGeometry(0.08, 14), MAT.lamp, 0, 1.55, 5.21));
  return { root, len: 11.2, pivot: 2.6, wheels, rods, rodR: 0.36, rodY: 0.99, chimney: new THREE.Vector3(0, 4.0, 4.45), kind: 'loco', driverR: 0.99 };
}
export function buildTender() {
  const root = new THREE.Group();
  root.add(mesh(box(2.5, 1.8, 6.6), MAT.blue, 0, 2.15, 0));
  root.add(mesh(box(2.4, 0.5, 6.2), MAT.coal, 0, 3.0, 0.3));
  root.add(mesh(box(1.3, 0.7, 6.8), MAT.black, 0, 0.95, 0));
  for (const sx of [-1, 1]) root.add(mesh(box(0.05, 0.3, 6.6), MAT.maroon, sx * 1.27, 1.2, 0));
  const wheels = [];
  for (const z of [-2.3, 0, 2.3]) { const ws = wheelset(0.6, 12); ws.position.set(0, 0.6, z); root.add(ws); wheels.push({ g: ws, r: 0.6 }); }
  return { root, len: 7.4, pivot: 2.3, wheels };
}

// ------------------------------------------------------------ carriages
export function buildCoach(kind = 'third', bogie = false) {
  const root = new THREE.Group();
  const L = bogie ? 14.2 : 8.8, Wd = 2.5;
  const comps = bogie ? 7 : (kind === 'brake' ? 4 : 5);
  const cls = kind === 'first' ? ['1'] : kind === 'compo' ? ['1', '1', '3', '3', '3'] : ['3'];
  const side = coachSide({ comps, cls, brake: kind === 'brake' });
  const sideM = new THREE.MeshStandardMaterial({ map: side, roughness: 0.35, metalness: 0.05 });
  const sideR = sideM.clone(); sideR.map = side.clone(); 
  root.add(mesh(box(Wd, 2.1, L), [sideM, sideR, MAT.maroon, MAT.maroon, MAT.maroon, MAT.maroon], 0, 2.2, 0));
  const rg = new THREE.CylinderGeometry(2.4, 2.4, L + 0.15, 32, 1, true, -0.55, 1.1).rotateX(-Math.PI / 2);
  rg.translate(0, 3.25 - 2.4 * Math.cos(0.55) + 0.02, 0);
  root.add(mesh(rg, MAT.roof));
  const lampN = bogie ? 7 : (kind === 'brake' ? 4 : 5);
  for (let k = 0; k < lampN; k++) root.add(mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.18, 10), MAT.black, 0, 3.5, -L / 2 + (k + 0.5) * L / lampN));
  if (kind === 'brake') { for (const sx of [-1, 1]) { root.add(mesh(box(0.25, 0.9, 1.0), MAT.maroon, sx * 1.35, 2.5, -L / 2 + 1.3)); root.add(mesh(box(0.27, 0.42, 0.7), MAT.glass, sx * 1.352, 2.62, -L / 2 + 1.3)); } }
  root.add(mesh(box(2.3, 0.3, L), MAT.under, 0, 1.0, 0));
  for (const sx of [-1, 1]) { root.add(mesh(box(0.28, 0.05, L * 0.94), MAT.wood, sx * 1.38, 0.92, 0)); root.add(mesh(box(0.22, 0.05, L * 0.9), MAT.wood, sx * 1.42, 0.55, 0)); }
  for (const z of [L / 2 + 0.25, -L / 2 - 0.25]) for (const sx of [-1, 1]) { root.add(mesh(cylZ(0.08, 0.4, 10), MAT.black, sx * 0.87, 1.02, z)); root.add(mesh(cylZ(0.18, 0.05, 16), MAT.steel, sx * 0.87, 1.02, z + Math.sign(z) * 0.2)); }
  const wheels = [];
  const axles = bogie ? [L / 2 - 1.9, L / 2 - 4.0, -L / 2 + 1.9, -L / 2 + 4.0] : [2.6, -2.6];
  axles.forEach(z => {
    const ws = wheelset(0.5, 10, 1.435, MAT.wood); ws.position.set(0, 0.5, z); root.add(ws); wheels.push({ g: ws, r: 0.5 });
    for (const sx of [-1, 1]) { root.add(mesh(box(0.2, 0.28, 0.32), MAT.black, sx * 0.9, 0.55, z)); root.add(mesh(box(0.1, 0.12, 1.5), MAT.black, sx * 0.92, 0.82, z)); }
  });
  if (bogie) for (const z of [L / 2 - 2.95, -L / 2 + 2.95]) root.add(mesh(box(2.0, 0.35, 3.2), MAT.black, 0, 0.75, z));
  return { root, len: L + 1.0, pivot: bogie ? L / 2 - 2.95 : 2.6, wheels };
}
export function buildWagon(label, col, van = false) {
  const root = new THREE.Group();
  const sm = new THREE.MeshStandardMaterial({ map: wagonSide(label, col), roughness: 0.85 });
  const plain = M(col, 0.85, 0);
  if (van) {
    root.add(mesh(box(2.3, 2.0, 5.2), [sm, sm, plain, plain, plain, plain], 0, 2.0, 0));
    root.add(mesh(new THREE.CylinderGeometry(2.0, 2.0, 5.3, 20, 1, true, -0.6, 1.2).rotateX(-Math.PI / 2).translate(0, 3.0 - 2.0 * Math.cos(0.6) + 0.02, 0), MAT.roof));
  } else {
    root.add(mesh(box(2.3, 1.0, 5.2), [sm, sm, plain, plain, plain, plain], 0, 1.55, 0));
    root.add(mesh(box(2.1, 0.4, 5.0), MAT.coal, 0, 1.95, 0));
  }
  root.add(mesh(box(2.1, 0.25, 5.4), MAT.under, 0, 0.95, 0));
  const wheels = [];
  for (const z of [1.5, -1.5]) { const ws = wheelset(0.47, 8, 1.435, MAT.black); ws.position.set(0, 0.47, z); root.add(ws); wheels.push({ g: ws, r: 0.47 }); }
  for (const z of [2.95, -2.95]) for (const sx of [-1, 1]) root.add(mesh(cylZ(0.08, 0.4, 10), MAT.black, sx * 0.87, 1.0, z));
  return { root, len: 6.2, pivot: 1.5, wheels };
}

// a rake of parked wagons drawn with instancing: one draw call per material
export function parkWagons(scene, vehicles, spots) {   // spots: [{ path, s, off, k }]
  vehicles.forEach((v, k) => {
    compact(v); v.wheels.forEach(w => { w.g.updateMatrixWorld(true); }); v.root.updateMatrixWorld(true); const S = spots.filter(q => q.k === k); if (!S.length) return;
    const M4 = S.map(({ path, s, off }) => { const a = path.at(s + v.pivot, off, {}), b = path.at(s - v.pivot, off, {}); return new THREE.Matrix4().compose(new THREE.Vector3((a.x + b.x) / 2, (a.y + b.y) / 2 + 0.24, (a.z + b.z) / 2), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(a.x - b.x, a.z - b.z)), new THREE.Vector3(1, 1, 1)); });
    v.root.traverse(o => { if (!o.isMesh) return; const im = new THREE.InstancedMesh(o.geometry, o.material, S.length), t = new THREE.Matrix4(); M4.forEach((m, i) => im.setMatrixAt(i, t.multiplyMatrices(m, o.matrixWorld))); im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im); });
  });
}

// merge a vehicle's static parts by material (wheelsets and rods stay separate so they can move)
function compact(v) {
  const keep = new Set();
  v.wheels.forEach(w => keep.add(w.g)); (v.rods || []).forEach(r => keep.add(r.m));
  const mergeUnder = (group, skip) => {
    group.updateMatrixWorld(true);
    const inv = group.matrixWorld.clone().invert();
    const buckets = new Map(), drop = [];
    group.traverse(o => {
      if (!o.isMesh || Array.isArray(o.material)) return;
      let p = o.parent; while (p && p !== group) { if (skip.has(p)) return; p = p.parent; }
      if (skip.has(o)) return;
      let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      if (!buckets.has(o.material)) buckets.set(o.material, []);
      buckets.get(o.material).push(g); drop.push(o);
    });
    drop.forEach(o => o.parent.remove(o));
    for (const [m, gs] of buckets) { const me = new THREE.Mesh(mergeGeometries(gs), m); me.castShadow = me.receiveShadow = true; group.add(me); }
  };
  mergeUnder(v.root, keep);
  v.wheels.forEach(w => mergeUnder(w.g, new Set()));
  return v;
}

// ------------------------------------------------------------ a coupled train on a path
export class Train {
  constructor(scene, path, vehicles, { dir = 1, off = 0 } = {}) {
    this.path = path; this.v = vehicles; this.dir = dir; this.off = off; this.dist = 0;
    vehicles.forEach(v => { if (!v.compacted) { compact(v); v.compacted = true; } v.root.rotation.order = 'YXZ'; scene.add(v.root); });
    this.length = vehicles.reduce((a, v) => a + v.len, 0);
    this._a = {}; this._b = {};
  }
  // head = s of the leading buffer; dir +1 runs toward increasing s
  place(head, travelled) {
    let acc = 0;
    const dd = travelled - this.dist; this.dist = travelled;
    for (const v of this.v) {
      const c = head - this.dir * (acc + v.len / 2);
      acc += v.len;
      const offA = typeof this.off === 'function' ? this.off(c + v.pivot) : this.off, offB = typeof this.off === 'function' ? this.off(c - v.pivot) : this.off;
      const a = this.path.at(c + this.dir * v.pivot, offA, this._a), b = this.path.at(c - this.dir * v.pivot, offB, this._b);
      v.root.position.set((a.x + b.x) / 2, (a.y + b.y) / 2 + 0.29, (a.z + b.z) / 2);
      v.root.rotation.y = Math.atan2(a.x - b.x, a.z - b.z);
      v.root.rotation.x = -Math.atan2(a.y - b.y, Math.hypot(a.x - b.x, a.z - b.z));
      for (const w of v.wheels) w.g.rotation.x = travelled / w.r;
      if (v.rods) {
        const ang = travelled / v.driverR;
        for (const r of v.rods) { const ph = ang + r.ph; r.m.position.y = v.rodY + v.rodR * Math.cos(ph); r.m.position.z = r.m.userData.z0 ?? (r.m.userData.z0 = r.m.position.z); r.m.position.z = r.m.userData.z0 + v.rodR * Math.sin(ph); }
      }
    }
  }
  chimneyWorld(out) { const l = this.v[0]; return out.copy(l.chimney).applyMatrix4(l.root.matrixWorld); }
}

// ------------------------------------------------------------ smoke & steam
export class Smoke {
  constructor(scene, max = 4000) {
    this.max = max; this.n = 0; this.i = 0;
    this.p = new Float32Array(max * 3); this.vel = new Float32Array(max * 3);
    this.age = new Float32Array(max).fill(1e9); this.life = new Float32Array(max).fill(1);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.a0 = new Float32Array(max); this.shade = new Float32Array(max); this.ceil = new Float32Array(max).fill(1e9);
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.p, 3); this.aSize = new THREE.BufferAttribute(new Float32Array(max), 1); this.aAlpha = new THREE.BufferAttribute(new Float32Array(max), 1); this.aShade = new THREE.BufferAttribute(this.shade, 1);
    [this.aPos, this.aSize, this.aAlpha, this.aShade].forEach(a => a.setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('position', this.aPos); g.setAttribute('aSize', this.aSize); g.setAttribute('aAlpha', this.aAlpha); g.setAttribute('aShade', this.aShade); g.setAttribute('aRnd', new THREE.BufferAttribute(new Float32Array(max).map((_, i) => (i * 2.399) % 6.283), 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: smokeSprite() }, uScale: { value: 800 }, uLight: { value: 1 }, uSun: { value: new THREE.Color(1, 0.95, 0.85) }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0.0002 } },
      vertexShader: `#include <common>
        #include <logdepthbuf_pars_vertex>
        attribute float aSize; attribute float aAlpha; attribute float aShade; varying float vA; varying float vS; varying float vD; varying float vRot; uniform float uScale; attribute float aRnd;
        void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv; gl_PointSize = min(2048.0, aSize*uScale/max(0.5,-mv.z)); vA=aAlpha; vS=aShade; vD=-mv.z; vRot = aRnd;
        #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `#include <logdepthbuf_pars_fragment>
        uniform sampler2D map; uniform float uLight; uniform vec3 uSun; uniform vec3 fogColor; uniform float fogDensity; varying float vA; varying float vS; varying float vD; varying float vRot;
        void main(){
          #include <logdepthbuf_fragment>
          vec2 c = gl_PointCoord-0.5; float cs=cos(vRot), sn=sin(vRot); c = mat2(cs,-sn,sn,cs)*c; float a = texture2D(map, c+0.5).a*vA*smoothstep(2.0, 9.0, vD); if(a<0.004) discard;
          float lit = 0.62 + 0.38*clamp(0.5 - c.y*1.2, 0.0, 1.0);
          vec3 col = mix(vec3(0.16,0.15,0.15), vec3(1.55,1.55,1.55), vS) * lit * uSun * uLight;
          float f = 1.0 - exp(-fogDensity*fogDensity*vD*vD); col = mix(col, fogColor, f);
          gl_FragColor = vec4(col, a); }`,
      transparent: true, depthWrite: false,
    });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; scene.add(this.pts);
    this.wind = new THREE.Vector3(1.6, 0, -0.9);
  }
  emit(x, y, z, vx, vy, vz, { size0 = 1.2, size1 = 9, life = 6, alpha = 0.5, shade = 0.9, ceil = 1e9 } = {}) {
    const i = this.i; this.i = (this.i + 1) % this.max;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.age[i] = 0; this.life[i] = life; this.s0[i] = size0; this.s1[i] = size1; this.a0[i] = alpha; this.shade[i] = shade; this.ceil[i] = ceil;
  }
  update(dt) {
    const sz = this.aSize.array, al = this.aAlpha.array, w = this.wind;
    const damp = Math.exp(-dt * 0.9);
    for (let i = 0; i < this.max; i++) {
      if (this.age[i] > this.life[i]) { al[i] = 0; sz[i] = 0; continue; }
      this.age[i] += dt;
      const t = this.age[i] / this.life[i];
      let vx = this.vel[i * 3], vy = this.vel[i * 3 + 1], vz = this.vel[i * 3 + 2];
      vx = w.x + (vx - w.x) * damp; vz = w.z + (vz - w.z) * damp; vy = 0.9 + (vy - 0.9) * damp;
      this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
      this.p[i * 3] += vx * dt; this.p[i * 3 + 1] += vy * dt; this.p[i * 3 + 2] += vz * dt;
      if (this.p[i * 3 + 1] > this.ceil[i]) { this.p[i * 3 + 1] = this.ceil[i]; this.vel[i * 3 + 1] = 0; }
      sz[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * Math.sqrt(t);
      al[i] = this.a0[i] * Math.min(1, t * 8) * (1 - t) * (1 - t);
    }
    this.aPos.needsUpdate = this.aSize.needsUpdate = this.aAlpha.needsUpdate = this.aShade.needsUpdate = true;
  }
  clear() { this.age.fill(1e9); }
}
