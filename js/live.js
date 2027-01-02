// The live page only (the film draws everything): skip what cannot be seen, so that a browser keeps up.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Repeated things (lamps, sleepers, chimney cans, people...) are drawn as one batch for the whole valley. Cut each batch
// into small areas, each with its own bounds. Batches that move every frame are marked frustumCulled = false and left whole.
function splitBatches(scene, cell = 180) {
  const todo = [], m = new THREE.Matrix4(); scene.traverse(o => { if (o.isInstancedMesh && o.frustumCulled && o.count > 1) todo.push(o); });
  for (const o of todo) {
    const by = new Map(), E = o.instanceMatrix.array;
    for (let i = 0; i < o.count; i++) { const k = Math.floor(E[i * 16 + 12] / cell) + ',' + Math.floor(E[i * 16 + 14] / cell); (by.get(k) || by.set(k, []).get(k)).push(i); }
    if (by.size < 2) continue;
    // per-instance attributes on the geometry would need cutting too: leave those batches alone
    if (Object.values(o.geometry.attributes).some(a => a.isInstancedBufferAttribute)) continue;
    for (const L of by.values()) {
      const n = new THREE.InstancedMesh(o.geometry, o.material, L.length); L.forEach((i, j) => { o.getMatrixAt(i, m); n.setMatrixAt(j, m); });
      if (o.instanceColor) { const c = new Float32Array(L.length * 3); L.forEach((i, j) => c.set(o.instanceColor.array.subarray(i * 3, i * 3 + 3), j * 3)); n.instanceColor = new THREE.InstancedBufferAttribute(c, 3); }
      n.position.copy(o.position); n.quaternion.copy(o.quaternion); n.scale.copy(o.scale); n.matrixAutoUpdate = o.matrixAutoUpdate; n.matrix.copy(o.matrix);
      n.castShadow = o.castShadow; n.receiveShadow = o.receiveShadow; n.renderOrder = o.renderOrder; n.visible = o.visible; n.customDepthMaterial = o.customDepthMaterial; n.name = o.name; o.parent.add(n);
    }
    o.parent.remove(o); o.dispose();
  }
}

// Small things that never move, and are made of the same stuff, become one: `moving` lists the groups to leave alone.
function joinFixed(scene, moving, cell = 120) {
  const skip = new Set(moving), by = new Map(), box = new THREE.Sphere();
  const walk = (o) => { if (skip.has(o) || !o.visible) return; for (const c of o.children) walk(c);
    if (!o.isMesh || o.isInstancedMesh || !o.frustumCulled || o.children.length || Array.isArray(o.material) || o.material.transparent || o.renderOrder || o.customDepthMaterial || o.geometry.isInstancedBufferGeometry || !o.geometry.attributes.position || !o.geometry.attributes.normal || o.matrixWorld.determinant() < 0) return;
    const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); box.copy(g.boundingSphere).applyMatrix4(o.matrixWorld); if (box.radius > 30 || g.attributes.position.count > 30000 || g.groups.length) return;
    const k = [o.material.uuid, o.castShadow, o.receiveShadow, Math.floor(box.center.x / cell), Math.floor(box.center.z / cell), Math.round(Math.log2(box.radius) / 1.5), Object.keys(g.attributes).sort().map(n => n + g.attributes[n].itemSize + g.attributes[n].array.constructor.name + g.attributes[n].normalized)].join(); (by.get(k) || by.set(k, []).get(k)).push([o, box.radius]); };
  walk(scene);
  for (const L of by.values()) {
    if (L.length < 2) continue; const g = mergeGeometries(L.map(([o]) => { const q = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); q.morphAttributes = {}; return q.applyMatrix4(o.matrixWorld); })); if (!g) continue;
    const a = L[0][0], n = new THREE.Mesh(g, a.material); n.castShadow = a.castShadow; n.receiveShadow = a.receiveShadow; n.userData.one = Math.max(...L.map(v => v[1])); scene.add(n); L.forEach(([o]) => o.parent.remove(o));
  }
}

// A plainer copy of a shape: corners closer together than `g` become one, and triangles that vanish or repeat are dropped.
function plainer(geo, g) {
  const P = geo.attributes.position, I = geo.index, n = I ? I.count : P.count, names = Object.keys(geo.attributes), cells = new Map(), id = new Int32Array(P.count), sum = [];
  for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), k = Math.round(x / g) + ',' + Math.round(y / g) + ',' + Math.round(z / g); let c = cells.get(k); if (c === undefined) { cells.set(k, c = sum.length); sum.push([0, 0, 0, 0]); } id[i] = c; const s = sum[c]; s[0] += x; s[1] += y; s[2] += z; s[3]++; }
  const keep = [], seen = new Set();
  for (let t = 0; t < n; t += 3) {
    const v = [0, 1, 2].map(j => I ? I.getX(t + j) : t + j), [a, b, c] = v.map(i => id[i]); if (a === b || b === c || a === c) continue;
    const k = a < b && a < c ? a + ',' + b + ',' + c : b < c ? b + ',' + c + ',' + a : c + ',' + a + ',' + b; if (seen.has(k)) continue; seen.add(k); keep.push(...v);
  }
  const out = new THREE.BufferGeometry();
  for (const nm of names) { const A = geo.attributes[nm], w = A.itemSize, B = new A.array.constructor(keep.length * w); keep.forEach((i, j) => { for (let q = 0; q < w; q++) B[j * w + q] = nm === 'position' ? sum[id[i]][q] / sum[id[i]][3] : A.array[(A.isInterleavedBufferAttribute ? A.data.stride * i + A.offset : i * w) + q]; }); out.setAttribute(nm, new THREE.BufferAttribute(B, w, A.normalized)); }
  out.boundingSphere = geo.boundingSphere.clone(); return out;
}
const STEPS = [25, 12, 5], copies = new Map();
// [{ g: size of the detail given up, geo }], finest first; only worth it for shapes with some detail in them
function levels(geo) {
  if (copies.has(geo)) return copies.get(geo); const tri = (q) => (q.index ? q.index.count : q.attributes.position.count) / 3, L = []; let last = tri(geo);
  if (last >= 60 && last < 60000 && !geo.morphAttributes.position && !geo.groups.length) for (const s of STEPS) { const g = geo.boundingSphere.radius / s, q = plainer(geo, g); if (!q.attributes.position?.count) break; if (tri(q) < last * 0.75) { L.push({ g, geo: q }); last = tri(q); } }
  copies.set(geo, L); return L;
}

export class Live {
  constructor(scene, sun, terrain, moving) {
    scene.updateMatrixWorld(true); joinFixed(scene, moving); splitBatches(scene); scene.updateMatrixWorld(true);
    for (const c of terrain.chunks) c.mesh.renderOrder = 1;   // the ground is the dearest thing to shade: draw it last, where nothing stands in front
    this.list = []; this.px = 1.6; const m = new THREE.Matrix4(), s = new THREE.Vector3();
    this.low = []; scene.traverse(o => { if (o.userData.low) this.low.push(o); });   // undergrowth: the shader drops it beyond 170 m
    scene.traverse(o => {
      if (!o.isMesh || !o.frustumCulled || o.geometry.isInstancedBufferGeometry || !o.geometry.attributes.position) return;   // trees, traffic and sky look after themselves
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); let r = o.geometry.boundingSphere.radius, B = o.geometry.boundingSphere;
      if (o.isInstancedMesh) { o.computeBoundingSphere(); B = o.boundingSphere; let k = 0; for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); k = Math.max(k, m.getMaxScaleOnAxis()); } r *= k; }
      o.userData.size = o.userData.one || r * o.matrixWorld.getMaxScaleOnAxis(); const k = o.userData.size / (o.geometry.boundingSphere.radius || 1); this.list.push({ o, B, pad: o.isInstancedMesh || o.userData.one ? B.radius : 0, full: o.geometry, k, L: !o.userData.one && (o.isInstancedMesh || o.userData.size < 12) ? levels(o.geometry) : [] });
    });
    // small things need no place in the wide shadow maps, where they would be less than a pixel
    sun.l.forEach((L, i) => { const f = L.shadow.getFrustum(), least = 2 * L.userData.r / L.shadow.mapSize.x * [0, 3, 1.5][i], was = f.intersectsObject; f.intersectsObject = (o) => !(o.userData.size < least) && was.call(f, o); });
    this.c = new THREE.Vector3();
  }
  // hide whatever would be smaller than `px` pixels across from here
  update(camera, height) {
    const k = height / Math.tan(camera.fov * Math.PI / 360) / this.px, p = camera.position, c = this.c;
    for (const o of this.low) o.layers.mask = o.geometry.boundingSphere.distanceToPoint(p) > 175 ? 0 : 1;
    for (const { o, B, pad, full, k: sc, L } of this.list) {
      const d = c.copy(B.center).applyMatrix4(o.matrixWorld).distanceTo(p) - pad; if (o.userData.size * k < d) { o.layers.mask = 0; continue; }
      o.layers.mask = 1; if (L.length) { let g = full; for (const l of L) if (l.g * sc * k < d * 1.3) g = l.geo; if (o.geometry !== g) o.geometry = g; }
    }
  }
}

// Fly anywhere: drag to look, keys or the thumb pad to move, wheel or pinch to go forward and back. The higher, the faster.
export class Fly {
  constructor(camera, canvas, pad, ground, half) {
    Object.assign(this, { camera, ground, half, on: false, yaw: 0, pitch: 0, keys: new Set(), px: 0, py: 0, push: 0, vel: new THREE.Vector3() });
    const P = new Map(); let gap = 0;
    const KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'];
    addEventListener('keydown', e => { if (this.on && KEYS.includes(e.code) && !e.metaKey && !e.ctrlKey && e.target.tagName !== 'INPUT') { this.keys.add(e.code); e.preventDefault(); } });
    addEventListener('keyup', e => this.keys.delete(e.code)); addEventListener('blur', () => this.keys.clear());
    canvas.addEventListener('pointerdown', e => { if (!this.on) return; try { canvas.setPointerCapture(e.pointerId); } catch {} P.set(e.pointerId, [e.clientX, e.clientY]); gap = 0; });
    const up = e => { P.delete(e.pointerId); gap = 0; }; canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointermove', e => {
      const q = P.get(e.pointerId); if (!this.on || !q) return; const dx = e.clientX - q[0], dy = e.clientY - q[1]; P.set(e.pointerId, [e.clientX, e.clientY]);
      if (P.size === 1) { const k = camera.fov * Math.PI / 180 / innerHeight * 1.5; this.yaw += dx * k; this.pitch = Math.max(-1.45, Math.min(1.2, this.pitch + dy * k)); }
      else { const [a, b] = [...P.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) this.push += (d - gap) / innerHeight * 3; gap = d; }
    });
    canvas.addEventListener('wheel', e => { if (!this.on) return; e.preventDefault(); this.push -= Math.max(-120, Math.min(120, e.deltaY)) / 500; }, { passive: false });
    const knob = pad.firstElementChild, put = (x, y) => { this.px = x; this.py = y; knob.style.transform = `translate(${x * 34}px,${y * 34}px)`; }; let id = null;
    const at = e => { const r = pad.getBoundingClientRect(); let x = (e.clientX - r.left - r.width / 2) / 44, y = (e.clientY - r.top - r.height / 2) / 44; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } put(x, y); };
    pad.addEventListener('pointerdown', e => { id = e.pointerId; try { pad.setPointerCapture(id); } catch {} at(e); e.preventDefault(); }); pad.addEventListener('pointermove', e => { if (e.pointerId === id) at(e); });
    for (const n of ['pointerup', 'pointercancel']) pad.addEventListener(n, () => { id = null; put(0, 0); });
  }
  start() { const d = this.camera.getWorldDirection(new THREE.Vector3()); this.yaw = Math.atan2(-d.x, -d.z); this.pitch = Math.asin(Math.max(-0.98, Math.min(0.98, d.y))); this.vel.set(0, 0, 0); this.keys.clear(); this.push = 0; }
  update(dt) {
    const c = this.camera, K = (...k) => k.some(v => this.keys.has(v)) ? 1 : 0, p = c.position; c.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    const high = Math.max(0, p.y - this.ground(p.x, p.z)), speed = Math.min(260, 9 + high * 0.9) * (K('ShiftLeft', 'ShiftRight') ? 3 : 1);
    const f = K('KeyW', 'ArrowUp') - K('KeyS', 'ArrowDown') - this.py, r = K('KeyD', 'ArrowRight') - K('KeyA', 'ArrowLeft') + this.px, u = K('KeyE') - K('KeyQ');
    const fw = new THREE.Vector3(0, 0, -1).applyQuaternion(c.quaternion), ri = new THREE.Vector3(1, 0, 0).applyQuaternion(c.quaternion), want = fw.clone().multiplyScalar(f).addScaledVector(ri, r); want.y += u; if (want.lengthSq() > 1) want.normalize();
    this.vel.lerp(want.multiplyScalar(speed), 1 - Math.exp(-dt * 6)); p.addScaledVector(this.vel, dt);
    const s = this.push * (1 - Math.exp(-dt * 9)); this.push -= s; p.addScaledVector(fw, s * Math.min(400, 25 + high * 1.5));
    p.x = Math.max(-this.half[0], Math.min(this.half[0], p.x)); p.z = Math.max(-this.half[1], Math.min(this.half[1], p.z)); p.y = Math.min(900, Math.max(p.y, this.ground(p.x, p.z) + 1.7));
  }
}

// Picture quality. Auto starts from a guess at the device and steps down while frames come too slowly.
export const LEVELS = [
  { name: 'High', ratio: 1.5, samples: 4, shadow: 4096, px: 1.6, ao: 1 }, { name: 'High', ratio: 1.2, samples: 4, shadow: 4096, px: 1.6, ao: 1 },
  { name: 'Medium', ratio: 1, samples: 4, shadow: 2048, px: 2.2, ao: 1 }, { name: 'Medium', ratio: 0.85, samples: 2, shadow: 2048, px: 2.6, ao: 0 },
  { name: 'Low', ratio: 0.7, samples: 2, shadow: 1024, px: 3.5, ao: 0 }, { name: 'Low', ratio: 0.5, samples: 2, shadow: 1024, px: 5, ao: 0 }];
export class Quality {
  constructor({ renderer, film, sun, live, small }, pick = 'Auto') { Object.assign(this, { renderer, film, sun, live }); this.first = small ? 2 : 0; this.fine = small ? 1.4 : 1; this.pick = null; this.choose(pick); }
  // fine: a phone's screen is small, so it can have more dots
  choose(pick) { this.pick = pick; this.auto = pick === 'Auto'; this.set(this.auto ? this.first : LEVELS.findIndex(l => l.name === pick)); }
  set(i) {
    this.i = i; const L = LEVELS[i], { renderer: r, film, sun, live } = this; this.t = []; this.rest = 20;
    r.setPixelRatio(Math.min(devicePixelRatio, 2) * this.fine * L.ratio / (devicePixelRatio > 1.4 ? 2 : 1.5)); r.setSize(innerWidth, innerHeight); film.samples = L.samples; film.resize(); film.ao.uniforms.uAO.value = L.ao; live.px = L.px; live.calm = i >= 3;
    for (const l of sun.l) if (l.shadow.mapSize.x !== L.shadow) { l.shadow.mapSize.set(L.shadow, L.shadow); l.shadow.map?.dispose(); l.shadow.map = null; } sun.key = ['', '', ''];
  }
  // one frame took `ms`: ignore the first few after a change, and gaps when the page was hidden
  saw(ms) {
    if (!this.auto || ms > 400 || this.i === LEVELS.length - 1 || this.rest-- > 0) return; this.t.push(ms); if (this.t.length < 50) return;
    const m = this.t.sort((a, b) => a - b)[25]; this.t = []; if (m > 29) this.set(this.i + (m > 75 && this.i < 4 ? 2 : 1));
  }
}
