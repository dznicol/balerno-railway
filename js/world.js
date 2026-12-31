// Terrain, water, vegetation and buildings
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { noiseCanvas, normalFromHeight, tex, stoneCanvas } from './textures.js';

export const W = {};   // shared world state: heights, dims, helpers

export function initHeights(img, scene) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, img.width, img.height).data;
  const n = img.width * img.height, h = new Float32Array(n);
  for (let i = 0; i < n; i++) h[i] = (d[i * 4] * 256 + d[i * 4 + 1]) / 10;
  Object.assign(W, { h, gw: img.width, gh: img.height, mpp: scene.mpp });
  W.x0 = -W.gw / 2 * W.mpp; W.z0 = -W.gh / 2 * W.mpp;
  W.sizeX = W.gw * W.mpp; W.sizeZ = W.gh * W.mpp;
  // Castle Rock: a steep volcanic crag with a plateau, its tail running east down the Royal Mile
  const [cx, cz] = scene.castle, TOP = 130;
  for (let j = 0; j < W.gh; j++) for (let i = 0; i < W.gw; i++) {
    const x = (i - W.gw / 2) * W.mpp - cx, z = (j - W.gh / 2) * W.mpp - cz;
    if (Math.abs(x) > 700 || Math.abs(z) > 300) continue;
    const ang = Math.atan2(z, x), wob = 1 + 0.06 * Math.sin(ang * 5 + 1) + 0.04 * Math.sin(ang * 11);
    const ex = x > 0 ? x * 0.55 : x;                     // longer to the east
    const d = Math.hypot(ex / 118, z / 62) / wob;        // 1 = plateau edge
    let top = TOP - Math.max(0, x - 60) * 0.06;           // gentle fall of the tail
    const k = 1 - Math.min(1, Math.max(0, (d - 1) / (x > 40 ? 1.4 : 0.32)));
    const cliff = k * k * (3 - 2 * k);
    const idx = j * W.gw + i;
    const v = W.h[idx] + (top - W.h[idx]) * cliff;
    if (v > W.h[idx]) W.h[idx] = v;
  }
}
export function getH(x, z) {
  let fx = x / W.mpp + W.gw / 2, fz = z / W.mpp + W.gh / 2;
  fx = Math.max(0, Math.min(W.gw - 1.001, fx)); fz = Math.max(0, Math.min(W.gh - 1.001, fz));
  const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, h = W.h, gw = W.gw;
  const a = h[j * gw + i], b = h[j * gw + i + 1], c = h[(j + 1) * gw + i], d = h[(j + 1) * gw + i + 1];
  return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
}
const hAt = (i, j) => W.h[Math.min(W.gh - 1, Math.max(0, j)) * W.gw + Math.min(W.gw - 1, Math.max(0, i))];

// ---------------------------------------------------------------- terrain
const CH = 128, LODS = [1, 2, 4, 8, 16], DIST = [650, 1400, 2800, 5200];
export class Terrain {
  constructor(scene, albedo, renderer) {
    this.scene = scene;
    albedo.colorSpace = THREE.SRGBColorSpace; albedo.flipY = false;
    albedo.anisotropy = renderer.capabilities.getMaxAnisotropy();
    albedo.wrapS = albedo.wrapT = THREE.ClampToEdgeWrapping;
    const det = tex(noiseCanvas(512, 7, [16, 32, 64, 128], [0.4, 0.3, 0.2, 0.1]), { srgb: false });
    const mat = new THREE.MeshStandardMaterial({ map: albedo, roughness: 0.97, metalness: 0 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.tDet = { value: det };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vWN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix*vec4(position,1.0)).xyz; vWN = normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tDet; varying vec3 vW; varying vec3 vWN;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          float d1 = texture2D(tDet, vW.xz/41.0).r, d2 = texture2D(tDet, vW.xz/9.0).r, d3 = texture2D(tDet, vW.xz/2.3).r;
          float fd = clamp(1.0 - length(vW - cameraPosition)/1800.0, 0.0, 1.0);
          diffuseColor.rgb *= mix(1.0, (0.78+0.44*d1)*(0.86+0.28*d2)*(0.9+0.2*d3), 0.35+0.65*fd);
          float steep = smoothstep(0.9, 0.62, normalize(vWN).y);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085,0.08,0.07)*(0.75+0.5*d2), steep*0.6);`);
    };
    this.mat = mat;
    this.nx = Math.ceil((W.gw - 1) / CH); this.nz = Math.ceil((W.gh - 1) / CH);
    this.chunks = [];
    for (let cz = 0; cz < this.nz; cz++) for (let cx = 0; cx < this.nx; cx++) {
      const i0 = cx * CH, j0 = cz * CH, i1 = Math.min(i0 + CH, W.gw - 1), j1 = Math.min(j0 + CH, W.gh - 1);
      let mn = 1e9, mx = -1e9;
      for (let j = j0; j <= j1; j += 4) for (let i = i0; i <= i1; i += 4) { const v = hAt(i, j); mn = Math.min(mn, v); mx = Math.max(mx, v); }
      const box = new THREE.Box3(new THREE.Vector3((i0 - W.gw / 2) * W.mpp, mn - 30, (j0 - W.gh / 2) * W.mpp), new THREE.Vector3((i1 - W.gw / 2) * W.mpp, mx + 5, (j1 - W.gh / 2) * W.mpp));
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
      mesh.receiveShadow = true; mesh.castShadow = true; mesh.frustumCulled = true;
      scene.add(mesh);
      this.chunks.push({ i0, j0, i1, j1, box, mesh, lod: -1, cache: new Map() });
    }
  }
  build(ch, step) {
    const { i0, j0, i1, j1 } = ch;
    const nx = Math.floor((i1 - i0) / step) + 1, nz = Math.floor((j1 - j0) / step) + 1;
    const vcount = nx * nz + 2 * (nx + nz);
    const pos = new Float32Array(vcount * 3), nor = new Float32Array(vcount * 3), uv = new Float32Array(vcount * 2);
    const idx = [];
    const put = (k, i, j, drop) => {
      const x = (i - W.gw / 2) * W.mpp, z = (j - W.gh / 2) * W.mpp;
      pos[k * 3] = x; pos[k * 3 + 1] = hAt(i, j) - drop; pos[k * 3 + 2] = z;
      const s = step;
      const dx = (hAt(i + s, j) - hAt(i - s, j)) / (2 * s * W.mpp), dz = (hAt(i, j + s) - hAt(i, j - s)) / (2 * s * W.mpp);
      const l = Math.hypot(dx, 1, dz); nor[k * 3] = -dx / l; nor[k * 3 + 1] = 1 / l; nor[k * 3 + 2] = -dz / l;
      uv[k * 2] = (i + 0.5) / W.gw; uv[k * 2 + 1] = (j + 0.5) / W.gh;
    };
    let k = 0;
    for (let b = 0; b < nz; b++) for (let a = 0; a < nx; a++) put(k++, i0 + a * step, j0 + b * step, 0);
    for (let b = 0; b < nz - 1; b++) for (let a = 0; a < nx - 1; a++) {
      const p = b * nx + a; idx.push(p, p + nx, p + 1, p + 1, p + nx, p + nx + 1);
    }
    // skirts hide cracks between levels of detail
    const skirt = (list) => {
      const base = k;
      list.forEach(([a, b]) => put(k++, i0 + a * step, j0 + b * step, 25 + step * 2));
      for (let q = 0; q < list.length - 1; q++) {
        const p0 = list[q][1] * nx + list[q][0], p1 = list[q + 1][1] * nx + list[q + 1][0];
        idx.push(p0, base + q, p1, p1, base + q, base + q + 1);
        idx.push(p0, p1, base + q, p1, base + q + 1, base + q);
      }
    };
    skirt(Array.from({ length: nx }, (_, a) => [a, 0]));
    skirt(Array.from({ length: nx }, (_, a) => [a, nz - 1]));
    skirt(Array.from({ length: nz }, (_, b) => [0, b]));
    skirt(Array.from({ length: nz }, (_, b) => [nx - 1, b]));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, k * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor.subarray(0, k * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv.subarray(0, k * 2), 2));
    g.setIndex(idx);
    g.computeBoundingSphere(); g.boundingBox = ch.box.clone();
    return g;
  }
  update(cam, budget = 6) {
    const p = cam.position;
    const want = this.chunks.map(ch => {
      const d = ch.box.distanceToPoint(p);
      let l = 0; while (l < DIST.length && d > DIST[l]) l++;
      return l;
    });
    const order = this.chunks.map((c, i) => i).sort((a, b) => want[a] - want[b]);
    for (const i of order) {
      const ch = this.chunks[i];
      if (ch.lod === want[i]) continue;
      if (budget-- <= 0 && ch.lod >= 0) continue;
      let g = ch.cache.get(want[i]);
      if (!g) { g = this.build(ch, LODS[want[i]]); ch.cache.set(want[i], g); }
      ch.mesh.geometry = g; ch.lod = want[i];
      for (const [l, gg] of ch.cache) if (Math.abs(l - want[i]) > 1) { gg.dispose(); ch.cache.delete(l); }
    }
  }
}

// ---------------------------------------------------------------- water
export function makeWater(scene, data, envMap) {
  const nc = normalFromHeight(noiseCanvas(256, 31, [8, 16, 32], [0.5, 0.3, 0.2]), 3.5);
  const nrm = tex(nc, { srgb: false });
  const mk = (color, rough) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.0, normalMap: nrm, normalScale: new THREE.Vector2(0.55, 0.55), envMap, envMapIntensity: 1.25, transparent: true, opacity: 0.93 });
  const river = mk(new THREE.Color(0.06, 0.055, 0.035), 0.12); river.envMapIntensity = 0.55;
  const canal = mk(new THREE.Color(0.04, 0.05, 0.035), 0.08); canal.envMapIntensity = 0.6;
  canal.normalMap = nrm.clone(); canal.normalScale.set(0.2, 0.2);
  const ribbon = (pts, getW, getY) => {
    const pos = [], uv = [], idx = [];
    let acc = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      const w = getW(i) / 2, y = getY(i), p = pts[i];
      if (i) acc += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
      pos.push(p[0] - tz * w, y, p[1] + tx * w, p[0] + tz * w, y, p[1] - tx * w);
      uv.push(acc / 14, 0, acc / 14, w * 2 / 14);
      if (i) { const q = i * 2; idx.push(q - 2, q, q - 1, q - 1, q, q + 1); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => i % 3 === 1 ? 1 : 0), 3));
    return g;
  };
  const R = data.river;
  const rpts = R.map(r => [r[0], r[2]]);
  const rm = new THREE.Mesh(ribbon(rpts, i => R[i][3] + 2.6, i => R[i][1]), river);
  rm.receiveShadow = true; scene.add(rm);
  const C = data.canal;
  const cm = new THREE.Mesh(ribbon(C, () => 13.6, () => data.canal_level - 0.25), canal);
  cm.receiveShadow = true; scene.add(cm);
  // weirs: low stone sill with white water below
  const foam = new THREE.MeshStandardMaterial({ color: 0xdfe2dc, roughness: 0.7, transparent: true, opacity: 0.55, depthWrite: false });
  const sill = new THREE.MeshStandardMaterial({ color: 0x6c665a, roughness: 0.9 });
  data.mills.forEach(m => {
    let best = 0, bd = 1e9; R.forEach((r, i) => { const d = Math.hypot(r[0] - m.weir[0], r[2] - m.weir[1]); if (d < bd) { bd = d; best = i; } });
    const r = R[best], r2 = R[Math.min(R.length - 1, best + 2)], ang = Math.atan2(r2[2] - r[2], r2[0] - r[0]);
    const w = r[3] + 3;
    const g1 = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.9, w), sill); g1.position.set(r[0], r[1] - 0.2, r[2]); g1.rotation.y = -ang; scene.add(g1);
    const g2 = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.04, w - 3), foam); g2.position.set(r[0] + Math.cos(ang) * 2.4, r[1] + 0.03, r[2] + Math.sin(ang) * 2.4); g2.rotation.y = -ang; scene.add(g2);
  });
  return { update(dt) { nrm.offset.x -= dt * 0.12; nrm.offset.y += dt * 0.01; canal.normalMap.offset.x -= dt * 0.01; } };
}

// ---------------------------------------------------------------- trees
function lumpy(geo, amp, seed) {
  const p = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = Math.sin(v.x * 3.1 + seed) * Math.cos(v.y * 2.7 + seed * 2) * Math.sin(v.z * 3.3 + seed * 3);
    v.multiplyScalar(1 + n * amp); p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals(); return geo;
}
function shade(geo, base, top) {  // vertex colour: darker underside = cheap ambient occlusion
  const p = geo.attributes.position, c = new Float32Array(p.count * 3);
  geo.computeBoundingBox(); const b = geo.boundingBox;
  for (let i = 0; i < p.count; i++) { const t = (p.getY(i) - b.min.y) / (b.max.y - b.min.y + 1e-6); const k = base + (top - base) * t; c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = k; }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3)); return geo;
}
export class Trees {
  constructor(scene, list, clear = []) {
    list = list.filter(t => !clear.some(([x, z, r]) => (t[0] - x) ** 2 + (t[1] - z) ** 2 < r * r));
    this.list = list;
    const crown = () => {
      const parts = [];
      [[0, 0.6, 0, 0.36], [0.24, 0.5, 0.1, 0.25], [-0.22, 0.52, -0.08, 0.26], [0.06, 0.8, -0.1, 0.24], [-0.1, 0.42, 0.24, 0.22], [0.14, 0.4, -0.24, 0.21],
       [-0.26, 0.7, 0.14, 0.2]].forEach(([x, y, z, r], k) => {
        const g = lumpy(new THREE.IcosahedronGeometry(r, 1), 0.18, k * 1.7); g.translate(x, y, z); parts.push(g);
      });
      return shade(mergeGeometries(parts), 0.45, 1.1);
    };
    const conif = () => {
      const parts = [];
      for (let k = 0; k < 4; k++) { const g = new THREE.ConeGeometry(0.28 - k * 0.05, 0.38, 8, 1); g.translate(0, 0.3 + k * 0.17, 0); parts.push(g); }
      return shade(mergeGeometries(parts), 0.5, 1.05);
    };
    const leaf = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
    const bark = new THREE.MeshStandardMaterial({ color: 0x3e352b, roughness: 1 });
    const farLeaf = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
    const trunkG = new THREE.CylinderGeometry(0.018, 0.03, 0.5, 5); trunkG.translate(0, 0.25, 0);
    const farD = shade(new THREE.IcosahedronGeometry(0.4, 0), 0.5, 1.0); farD.scale(1, 0.95, 1); farD.translate(0, 0.6, 0);
    const farC = shade(new THREE.ConeGeometry(0.24, 0.8, 6), 0.55, 1); farC.translate(0, 0.55, 0);
    this.NEAR = 4500;
    this.nearD = new THREE.InstancedMesh(crown(), leaf, this.NEAR);
    this.nearC = new THREE.InstancedMesh(conif(), leaf, 2500);
    this.trunks = new THREE.InstancedMesh(trunkG, bark, this.NEAR + 2500);
    [this.nearD, this.nearC, this.trunks].forEach(m => { m.castShadow = true; m.receiveShadow = true; m.count = 0; m.frustumCulled = false; scene.add(m); });
    // far: every tree, coarse
    const nd = list.filter(t => t[3] !== 1).length, nc = list.length - nd;
    this.farD = new THREE.InstancedMesh(farD, farLeaf, nd); this.farC = new THREE.InstancedMesh(farC, farLeaf, nc);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
    this.data = list.map((t, i) => {
      const type = t[3], sc = t[2] * (type === 1 ? 20 : type === 2 ? 10 : 15.5);
      const y = getH(t[0], t[1]) - 0.3, rot = (i * 2.399) % 6.283;
      const h = (i * 0.618) % 1;
      col.setRGB(0.15 + 0.08 * h, 0.23 + 0.09 * ((i * 0.37) % 1), 0.09 + 0.04 * h);
      if (type === 1) col.setRGB(0.10, 0.18, 0.11);
      if (type === 2) col.setRGB(0.24 + 0.12 * h, 0.33, 0.14);
      return { x: t[0], y, z: t[1], sc, rot, type, c: col.clone() };
    });
    let a = 0, b = 0;
    this.data.forEach(d => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), d.rot);
      m4.compose(p.set(d.x, d.y, d.z), q, s.set(d.sc * 0.92, d.sc * 0.92, d.sc * 0.92));
      if (d.type === 1) { this.farC.setMatrixAt(b, m4); this.farC.setColorAt(b++, d.c); }
      else { this.farD.setMatrixAt(a, m4); this.farD.setColorAt(a++, d.c); }
    });
    [this.farD, this.farC].forEach(m => { m.receiveShadow = true; scene.add(m); m.computeBoundingSphere(); });
    // spatial grid for near selection
    this.cell = 200; this.grid = new Map();
    this.data.forEach((d, i) => { const k = `${Math.floor(d.x / this.cell)},${Math.floor(d.z / this.cell)}`; (this.grid.get(k) || this.grid.set(k, []).get(k)).push(i); });
    this.last = new THREE.Vector3(1e9, 0, 0);
  }
  update(cam, force) {
    const p = cam.position;
    if (!force && p.distanceTo(this.last) < 25) return;
    this.last.copy(p);
    const R = 480, c = this.cell, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3();
    let a = 0, b = 0, t = 0;
    const gx0 = Math.floor((p.x - R) / c), gx1 = Math.floor((p.x + R) / c), gz0 = Math.floor((p.z - R) / c), gz1 = Math.floor((p.z + R) / c);
    const cand = [];
    for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
      const L = this.grid.get(`${gx},${gz}`); if (!L) continue;
      for (const i of L) { const d = this.data[i]; const dd = (d.x - p.x) ** 2 + (d.z - p.z) ** 2 + (d.y - p.y) ** 2; if (dd < R * R) cand.push([dd, i]); }
    }
    cand.sort((x, y) => x[0] - y[0]);
    for (const [, i] of cand) {
      const d = this.data[i];
      q.setFromAxisAngle(v.set(0, 1, 0), d.rot);
      m4.compose(v.set(d.x, d.y, d.z), q, s.set(d.sc, d.sc, d.sc));
      if (d.type === 1) { if (b >= 2500) continue; this.nearC.setMatrixAt(b, m4); this.nearC.setColorAt(b++, d.c); }
      else { if (a >= this.NEAR) continue; this.nearD.setMatrixAt(a, m4); this.nearD.setColorAt(a++, d.c); }
      if (t < this.NEAR + 2500) this.trunks.setMatrixAt(t++, m4);
    }
    this.nearD.count = a; this.nearC.count = b; this.trunks.count = t;
    [this.nearD, this.nearC, this.trunks].forEach(m => { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; });
  }
}

// ---------------------------------------------------------------- buildings
export const STONE = [[0.42, 0.38, 0.31], [0.36, 0.33, 0.29], [0.30, 0.28, 0.25], [0.25, 0.23, 0.21], [0.47, 0.41, 0.32], [0.34, 0.30, 0.26], [0.56, 0.27, 0.19]];
export function wallMaterial(opts = {}) {
  // procedural Scots stone facades: coursed ashlar or rubble, quoins, plinth, eaves band, sash windows with
  // glazing bars in dressed margins, panelled doors with fanlights, tenement shopfronts, multi-pane mill windows,
  // and white harling for rural cottages. Building type comes from the per-instance aKind attribute.
  const det = tex(noiseCanvas(256, 17, [8, 32, 64], [0.5, 0.3, 0.2]), { srgb: false });
  const m = new THREE.MeshStandardMaterial({ roughness: 0.92, color: 0xffffff });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tDet = { value: det };
    sh.uniforms.uFloor = { value: opts.floor || 0 };
    sh.uniforms.uKind = { value: opts.kind ?? -1 };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aKind; uniform float uKind; varying float vK; varying vec3 vL; varying vec3 vSc; varying vec3 vON; varying vec3 vWp;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 sc = vec3(1.0);
        #ifdef USE_INSTANCING
        sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        #endif
        vSc = sc; vL = position*sc; vON = normal; vK = uKind >= 0.0 ? uKind : aKind;
        vec4 wp4 = modelMatrix * vec4(position,1.0);
        #ifdef USE_INSTANCING
        wp4 = modelMatrix * instanceMatrix * vec4(position,1.0);
        #endif
        vWp = wp4.xyz;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D tDet; uniform float uFloor; varying float vK; varying vec3 vL; varying vec3 vSc; varying vec3 vON; varying vec3 vWp;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float gl = 0.0;
        float K = floor(vK + 0.5);
        bool harl = K > 4.5, mill = K > 3.5 && K < 4.5, ten = K > 0.5 && K < 1.5, works = K > 2.5 && K < 3.5;
        bool rubble = K < 0.5 || mill || works;
        float hgt = vL.y + vSc.y*0.5 - 3.0;
        bool side = abs(vON.y) < 0.5;
        float u = abs(vON.x) > 0.5 ? vL.z : vL.x;
        float facadeLen = abs(vON.x) > 0.5 ? vSc.z : vSc.x;
        float n1 = texture2D(tDet, vWp.xz/7.0 + vWp.y/9.0).r;
        vec3 base = diffuseColor.rgb;
        if (harl) base = vec3(0.78,0.75,0.67);
        diffuseColor.rgb = base * (0.86 + 0.24*n1);
        if (side) {
          float top = vSc.y - 3.0;
          float flH = uFloor > 0.0 ? uFloor : (mill ? 3.1 : (ten ? 3.3 : 3.0));
          // coursing and joints
          float ch = rubble ? 0.40 : 0.31;
          float cy = hgt / ch, row = floor(cy);
          float bl = rubble ? 0.55 + 0.5*h21(vec2(row, 3.1)) : 0.78;
          float bx = (u + facadeLen*0.5)/bl + row*0.53;
          float bid = floor(bx);
          float rnd = h21(vec2(row*1.7 + floor(vWp.x*0.07), bid + floor(vWp.z*0.07)));
          if (!harl) {
            diffuseColor.rgb *= 0.88 + 0.24*rnd;
            if (fract(cy) < (rubble ? 0.1 : 0.06) || fract(bx) < (rubble ? 0.06 : 0.035)) diffuseColor.rgb *= 0.74;
            float eu = facadeLen*0.5 - abs(u);
            if (eu < (mod(row, 2.0) < 1.0 ? 0.62 : 0.36) && hgt > 0.4) diffuseColor.rgb = base*1.16*(0.95 + 0.1*rnd);
          } else {
            diffuseColor.rgb *= 0.97 + 0.06*texture2D(tDet, vec2(u, hgt)/3.0).r;
            float eu = facadeLen*0.5 - abs(u);
            if (eu < 0.18) diffuseColor.rgb = vec3(0.55,0.52,0.46);
          }
          if (hgt < 0.45) diffuseColor.rgb = (harl ? vec3(0.12) : base*0.72) * (0.9 + 0.2*n1);          // plinth
          if (hgt > top - 0.38 && hgt < top - 0.02 && !harl) diffuseColor.rgb = base*1.14;              // eaves course
          diffuseColor.rgb *= 0.74 + 0.26*smoothstep(-0.3, 1.8, hgt);                                     // ground contact
          diffuseColor.rgb *= 1.0 - 0.14*texture2D(tDet, vec2(u/30.0, hgt/60.0)).r * smoothstep(2.0, 12.0, hgt); // weathering
          // openings
          float fl = hgt / flH, flr = floor(fl), fv = fract(fl);
          float bayW = mill ? 2.5 : (works ? 4.0 : 2.9);
          float bays = max(1.0, floor(facadeLen / bayW));
          float bpos = (u / facadeLen + 0.5) * bays, cu = fract(bpos), bi = floor(bpos);
          float hr = h21(vec2(bi, flr) + floor(vWp.xz*0.05));
          float wx = abs(cu - 0.5);
          bool shop = ten && flr < 0.5 && facadeLen > 11.0 && h21(floor(vWp.xz*0.02)) > 0.3;
          bool door = !mill && !works && flr < 0.5 && !shop && facadeLen > 5.5 && mod(bi + floor(h21(floor(vWp.xz*0.03))*3.0), 4.0) < 1.0;
          bool blank = facadeLen < 3.5 || (works && h21(vec2(bi, 7.0)) < 0.3);
          if (hgt > 0.3 && hgt < top - 0.45 && !blank) {
            vec3 marg = harl ? vec3(0.62,0.6,0.55) : base*1.22;
            if (shop) {
              if (fv > 0.06 && fv < 0.74 && wx < 0.47) {
                float lx = fract((cu - 0.03) * 3.0);
                diffuseColor.rgb = (lx < 0.06 || fv < 0.12) ? vec3(0.16,0.2,0.16) : mix(vec3(0.05,0.055,0.06), vec3(0.22,0.2,0.16), hr);
                gl = (lx < 0.06 || fv < 0.12) ? 0.0 : 1.0;
              } else if (fv >= 0.74 && fv < 0.9) diffuseColor.rgb = mix(vec3(0.12,0.2,0.14), vec3(0.32,0.09,0.08), step(0.5, hr));   // fascia
            } else if (door) {
              if (wx < 0.2 && fv < 0.86) {
                if (fv > 0.7 && wx < 0.16) { diffuseColor.rgb = vec3(0.06,0.07,0.08); gl = 1.0; }                                     // fanlight
                else if (wx < 0.16 && fv < 0.7) { vec3 dc = mix(vec3(0.1,0.17,0.12), vec3(0.28,0.1,0.07), step(0.55, hr)); dc = mix(dc, vec3(0.08), step(0.85, hr));
                  float px = fract((cu - 0.34) / 0.16), py = fract(fv / 0.35); diffuseColor.rgb = dc * ((px < 0.1 || px > 0.9 || py < 0.1) ? 0.7 : 1.0); }
                else diffuseColor.rgb = marg;
              }
            } else {
              float x0 = mill ? 0.3 : (works ? 0.32 : 0.21), y0 = 0.24, y1 = mill ? 0.74 : (harl ? 0.68 : 0.8);
              if (harl && flr > 0.5) { y0 = 0.15; y1 = 0.52; }
              if (wx < x0 + 0.055 && fv > y0 - 0.05 && fv < y1 + 0.045) {
                if (wx < x0 && fv > y0 && fv < y1) {
                  float lx = (cu - 0.5 + x0) / (2.0*x0), ly = (fv - y0) / (y1 - y0);
                  float nx = mill || works ? 4.0 : 2.0, ny = mill || works ? 5.0 : 4.0;
                  float gx = fract(lx*nx), gy = fract(ly*ny);
                  bool bar = gx < 0.07 || gx > 0.93 || gy < 0.06 || gy > 0.94 || abs(ly - 0.5) < 0.03;
                  vec3 glass = mix(vec3(0.035,0.045,0.055), vec3(0.15,0.17,0.19), hr*hr);
                  if (hr > 0.62 && ly > 0.5) glass = mix(glass, vec3(0.74,0.71,0.62), 0.4);   // blinds
                  if (hr < 0.08) glass = vec3(0.2,0.12,0.06);                                   // open sash / curtain
                  diffuseColor.rgb = bar ? (mill ? vec3(0.2,0.2,0.2) : vec3(0.8,0.78,0.72)) : glass;
                  gl = bar ? 0.0 : 1.0;
                } else diffuseColor.rgb = (fv < y0 && fv > y0 - 0.05) ? marg*1.08 : marg;          // margins & sill
              }
            }
          }
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.08, gl);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.35, gl);');
  };
  return m;
}
export function roofMaterial() {
  // slate courses with staggered joints and per-slate tone, lead ridge, red pantiles; gable ends take the wall stone (aWall)
  const det = tex(noiseCanvas(256, 23, [8, 32, 64], [0.5, 0.3, 0.2]), { srgb: false });
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tDet = { value: det };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aWall; varying vec3 vWall; varying vec3 vP; varying vec3 vRS; varying vec3 vRN;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 rs = vec3(1.0);
        #ifdef USE_INSTANCING
        rs = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        #endif
        vP = position; vRS = rs; vRN = normal; vWall = aWall;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D tDet; varying vec3 vWall; varying vec3 vP; varying vec3 vRS; varying vec3 vRN;
      float r21(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        bool gableEnd = abs(vRN.x) > 0.85 && abs(vRN.y) < 0.2;
        if (gableEnd && dot(vWall, vWall) > 0.0) {
          float hy = vP.y * vRS.y;
          diffuseColor.rgb = vWall * (0.86 + 0.2*texture2D(tDet, vec2(vP.z*vRS.z, hy)/5.0).r);
          if (fract(hy / 0.33) < 0.07) diffuseColor.rgb *= 0.76;
        } else {
          bool red = diffuseColor.r > diffuseColor.g * 1.35;
          float slope = (0.5 - abs(vP.z)) * vRS.z;                  // metres up from the eave (plan)
          float along = vP.x * vRS.x;
          float cs = red ? 0.32 : 0.21;
          float row = floor(slope / cs);
          float tl = red ? 0.3 : 0.32;
          float col = floor(along / tl + row * 0.5);
          float rnd = r21(vec2(row, col));
          diffuseColor.rgb *= 0.86 + 0.24*rnd + 0.12*(texture2D(tDet, vec2(along, slope)/9.0).r - 0.5);
          if (red) diffuseColor.rgb *= 0.82 + 0.18*sin(along / tl * 6.2832);
          if (fract(slope / cs) < 0.12) diffuseColor.rgb *= 0.62;
          if (!red && fract(along / tl + row * 0.5) < 0.05) diffuseColor.rgb *= 0.8;
          if (abs(vP.z) < 0.025 && vP.y > 0.9) diffuseColor.rgb = red ? vec3(0.42,0.2,0.14) : vec3(0.2,0.21,0.22);   // ridge
          if (r21(vec2(floor(along / 3.0), floor(slope / 2.0)) + 9.0) > 0.93) diffuseColor.rgb *= 0.75;               // patches of moss / repair
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = gableEnd ? 0.92 : 0.62;');
  };
  return m;
}
export function gableGeo(hip = false) {
  // unit roof: footprint [-0.5,0.5]^2 at y=0, ridge at y=1 along x
  const r = hip ? 0.3 : 0.5;
  const v = [
    -0.5, 0, -0.5, 0.5, 0, -0.5, r, 1, 0, -r, 1, 0,     // south slope
    0.5, 0, 0.5, -0.5, 0, 0.5, -r, 1, 0, r, 1, 0,       // north slope
  ];
  const ends = hip ? [-0.5, 0, 0.5, -0.5, 0, -0.5, -r, 1, 0, 0.5, 0, -0.5, 0.5, 0, 0.5, r, 1, 0]
    : [-0.5, 0, 0.5, -0.5, 0, -0.5, -0.5, 1, 0, 0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 1, 0];
  const g = new THREE.BufferGeometry();
  const pos = [];
  const quad = (a, b, c, d) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  const P = (i, arr) => arr.slice(i * 3, i * 3 + 3);
  quad(P(0, v), P(3, v), P(2, v), P(1, v));
  quad(P(4, v), P(7, v), P(6, v), P(5, v));
  pos.push(...P(0, ends), ...P(1, ends), ...P(2, ends), ...P(3, ends), ...P(4, ends), ...P(5, ends));
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  // fix winding so normals face outward
  const n = g.attributes.normal, p = g.attributes.position, idxFlip = [];
  for (let t = 0; t < p.count; t += 3) {
    const cx = (p.getX(t) + p.getX(t + 1) + p.getX(t + 2)) / 3, cy = (p.getY(t) + p.getY(t + 1) + p.getY(t + 2)) / 3 - 0.3, cz = (p.getZ(t) + p.getZ(t + 1) + p.getZ(t + 2)) / 3;
    if (n.getX(t) * cx + n.getY(t) * cy + n.getZ(t) * cz < 0) idxFlip.push(t);
  }
  idxFlip.forEach(t => { for (let c = 0; c < 3; c++) { const x = p.getComponent(t + 1, c); p.setComponent(t + 1, c, p.getComponent(t + 2, c)); p.setComponent(t + 2, c, x); } });
  g.computeVertexNormals();
  return g;
}

export function makeBuildings(scene, list, extra = []) {
  const all = list.concat(extra);
  const wallG = new THREE.BoxGeometry(1, 1, 1);
  wallG.setAttribute('aKind', new THREE.InstancedBufferAttribute(new Float32Array(all.map(b => b[9] || 0)), 1));
  const walls = new THREE.InstancedMesh(wallG, wallMaterial(), all.length);
  const roofMat = roofMaterial();
  const gab = all.filter(b => b[6] !== 2), hip = all.filter(b => b[6] === 2);
  const gG = gableGeo(false), hG = gableGeo(true);
  const gW = new Float32Array(gab.length * 3), hW = new Float32Array(hip.length * 3);
  gG.setAttribute('aWall', new THREE.InstancedBufferAttribute(gW, 3)); hG.setAttribute('aWall', new THREE.InstancedBufferAttribute(hW, 3));
  const roofs = new THREE.InstancedMesh(gG, roofMat, gab.length);
  const hips = new THREE.InstancedMesh(hG, roofMat, hip.length);
  const stackM = stoneMat([112, 102, 90], { soot: 0.5, seed: 5 });
  const stacks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), stackM, all.length * 2);
  const pots = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.15, 0.19, 0.75, 7).translate(0, 0.37, 0), new THREE.MeshStandardMaterial({ color: 0x8a4a32, roughness: 0.9 }), all.length * 10);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  let gi = 0, hi = 0, si = 0, pi = 0;
  const slate = [new THREE.Color().setRGB(0.26, 0.27, 0.30, THREE.SRGBColorSpace), new THREE.Color().setRGB(0.34, 0.33, 0.33, THREE.SRGBColorSpace), new THREE.Color().setRGB(0.56, 0.28, 0.2, THREE.SRGBColorSpace), new THREE.Color().setRGB(0.3, 0.31, 0.33, THREE.SRGBColorSpace)];
  all.forEach((b, i) => {
    const [x, z, w, d, h, rot, roof, ci, rc] = b, kind = b[9] || 0;
    const c = Math.cos(rot), sn = Math.sin(rot);
    let mn = 1e9;
    for (const [u, v] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2], [0, 0]]) mn = Math.min(mn, getH(x + u * c - v * sn, z + u * sn + v * c));
    const base = mn;
    q.setFromAxisAngle(up, -rot);
    m4.compose(p.set(x, base - 3 + (h + 3) / 2, z), q, s.set(w, h + 3, d));
    walls.setMatrixAt(i, m4);
    const sc = STONE[ci % STONE.length];
    if (kind === 5) col.setRGB(0.95, 0.93, 0.86, THREE.SRGBColorSpace); else col.setRGB(sc[0] * 1.25, sc[1] * 1.25, sc[2] * 1.25, THREE.SRGBColorSpace);
    walls.setColorAt(i, col);
    // ridge runs along the long side
    const long = w >= d, rw = long ? w : d, rd = long ? d : w, rr = long ? rot : rot + Math.PI / 2;
    q.setFromAxisAngle(up, -rr);
    const rh = roof === 1 ? 1.2 : Math.min(rd, 14) * (roof === 2 ? 0.42 : 0.45);
    m4.compose(p.set(x, base + h, z), q, s.set(rw + 0.35, rh, rd + 0.5));
    const rcol = roof === 1 ? slate[1] : (kind === 5 && i % 4 === 0) || (rc === 1 && i % 3 === 0) ? slate[2] : slate[i % 5 === 0 ? 3 : 0];
    const wc = kind === 5 ? [0.85, 0.82, 0.74] : [sc[0] * 1.15, sc[1] * 1.15, sc[2] * 1.15];
    if (roof === 2) { hips.setMatrixAt(hi, m4); hips.setColorAt(hi, rcol); hW.set(wc, hi * 3); hi++; }
    else { roofs.setMatrixAt(gi, m4); roofs.setColorAt(gi, rcol); gW.set(wc, gi * 3); gi++; }
    if (roof !== 1 && h > 4) {
      const big = h > 12 || kind === 1;
      const rc_ = Math.cos(rr), rs_ = Math.sin(rr);
      for (const e of [-0.5, 0.5]) {
        if (!big && e > 0 && i % 2) continue;
        const ex = x + e * rw * rc_ * 0.94, ez = z + e * rw * rs_ * 0.94;
        const sw = big ? Math.min(4.2, rd * 0.42) : 1.0, sh = rh + 1.3;
        m4.compose(p.set(ex, base + h + sh / 2 + rh * 0.35, ez), q, s.set(big ? 1.0 : 0.8, sh, sw));
        stacks.setMatrixAt(si++, m4);
        const np = big ? Math.max(2, Math.round(sw / 0.55)) : 2;
        for (let k = 0; k < np && pi < pots.count; k++) {
          const t = (k + 0.5) / np - 0.5, ox = -t * sw * rs_, oz = t * sw * rc_;
          m4.compose(p.set(ex + ox, base + h + sh + rh * 0.35, ez + oz), q, one);
          pots.setMatrixAt(pi++, m4);
        }
      }
    }
  });
  stacks.count = si; pots.count = pi; roofs.count = gi; hips.count = hi;
  [walls, roofs, hips, stacks, pots].forEach(m => { m.castShadow = true; m.receiveShadow = true; m.computeBoundingSphere(); scene.add(m); });
  return { walls, roofs };
}

// stone texture material helper
export function stoneMat(base, opts = {}) {
  const t = tex(stoneCanvas({ base, ...opts }));
  t.repeat.set(1 / 6, 1 / 6);
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.95, color: 0xffffff });
}
