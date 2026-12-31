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

export { buildTank, buildExpress, buildTender, buildCoach, buildWagon } from './stock.js';
// a rake of parked wagons drawn with instancing: one draw call per material
export function parkWagons(scene, vehicles, spots) {   // spots: [{ path, s, off, k }]
  vehicles.forEach((v, k) => {
    compact(v); v.wheels.forEach(w => { w.g.updateMatrixWorld(true); }); v.root.updateMatrixWorld(true); const groups = new Map(); spots.forEach(q => { if (q.k !== k) return; const c = q.path.at(q.s, 0, {}), g = `${Math.floor(c.x / 400)},${Math.floor(c.z / 400)}`; (groups.get(g) || groups.set(g, []).get(g)).push(q); });
    for (const S of groups.values()) {
    const M4 = S.map(({ path, s, off }) => { const a = path.at(s + v.pivot, off, {}), b = path.at(s - v.pivot, off, {}); return new THREE.Matrix4().compose(new THREE.Vector3((a.x + b.x) / 2, (a.y + b.y) / 2 + 0.24, (a.z + b.z) / 2), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(a.x - b.x, a.z - b.z)), new THREE.Vector3(1, 1, 1)); });
    v.root.traverse(o => { if (!o.isMesh) return; const im = new THREE.InstancedMesh(o.geometry, o.material, S.length), t = new THREE.Matrix4(); M4.forEach((m, i) => im.setMatrixAt(i, t.multiplyMatrices(m, o.matrixWorld))); im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im); });
    }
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
      if (!o.isMesh || Array.isArray(o.material) || o.material.polygonOffset) return;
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
    g.setAttribute('position', this.aPos); g.setAttribute('aSize', this.aSize); g.setAttribute('aAlpha', this.aAlpha); g.setAttribute('aShade', this.aShade); this.aFloor = new THREE.BufferAttribute(new Float32Array(max), 1); this.aFloor.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aFloor', this.aFloor); g.setAttribute('aRnd', new THREE.BufferAttribute(new Float32Array(max).map((_, i) => (i * 2.399) % 6.283), 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: smokeSprite() }, uScale: { value: 800 }, uLight: { value: 1 }, uSun: { value: new THREE.Color(1, 0.95, 0.85) }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0.0002 } },
      vertexShader: `#include <common>
        #include <logdepthbuf_pars_vertex>
        attribute float aSize; attribute float aAlpha; attribute float aShade; attribute float aFloor; varying float vA; varying float vY, vSz, vFl; varying float vS; varying float vD; varying float vRot; uniform float uScale; attribute float aRnd;
        void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv; gl_PointSize = min(2048.0, aSize*uScale/max(0.5,-mv.z)); vA=aAlpha; vS=aShade; vY=position.y; vSz=aSize; vFl=aFloor; vD=-mv.z; vRot = aRnd;
        #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `#include <logdepthbuf_pars_fragment>
        uniform sampler2D map; uniform float uLight; uniform vec3 uSun; uniform vec3 fogColor; uniform float fogDensity; varying float vY, vSz, vFl; varying float vA; varying float vS; varying float vD; varying float vRot;
        void main(){
          #include <logdepthbuf_fragment>
          vec2 c = gl_PointCoord-0.5; float cs=cos(vRot), sn=sin(vRot); c = mat2(cs,-sn,sn,cs)*c; float a = texture2D(map, c+0.5).a*vA*smoothstep(2.0, 9.0, vD)*smoothstep(0.0, 1.0 + 0.35*vSz, vY + (0.5 - gl_PointCoord.y)*vSz - vFl); if(a<0.004) discard;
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
    this.age[i] = 0; this.aFloor.array[i] = y - 1.6; this.aFloor.needsUpdate = true; this.life[i] = life; this.s0[i] = size0; this.s1[i] = size1; this.a0[i] = alpha; this.shade[i] = shade; this.ceil[i] = ceil;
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
