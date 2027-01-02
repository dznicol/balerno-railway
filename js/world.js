// Terrain, water, vegetation and buildings
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { noiseCanvas, normalFromHeight, tex, stoneCanvas } from './textures.js';

export const W = {};   // shared world state: heights, dims, helpers

export function initHeights(img, scene) {
  const n = img.width * img.height, h = new Float32Array(n);
  if (img.v) for (let i = 0; i < n; i++) h[i] = img.v[i] / 50;
  else {
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    for (let i = 0; i < n; i++) h[i] = (d[i * 4] * 256 + d[i * 4 + 1]) / 50;
  }
  Object.assign(W, { h, gw: img.width, gh: img.height, mpp: scene.mpp_h });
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
// open the ground in front of Colinton tunnel's two mouths and bank it up behind them; the bore itself is cut out in the terrain shader
export function carveMouths(path, mouths) {
  const o = {}, done = new Map();
  for (const { s: f, dir, platform } of mouths) {
    for (let d = -44; d <= 34; d += 1) { path.at(f + dir * d, 0, o); for (let l = -24; l <= 24; l += 1) {
      const i = Math.round((o.x + o.rx * l) / W.mpp + W.gw / 2), j = Math.round((o.z + o.rz * l) / W.mpp + W.gh / 2), k = j * W.gw + i;
      const x = (i - W.gw / 2) * W.mpp, z = (j - W.gh / 2) * W.mpp, dx = x - o.x, dz = z - o.z, along = dx * o.tx + dz * o.tz; if (Math.abs(along) > 0.51) continue;
      const lat = dx * o.rx + dz * o.rz, a = Math.abs(lat), D = d + along * dir; if (done.has(k)) continue; done.set(k, 1);
      if (D > 3.6) { W.h[k] = Math.min(W.h[k], o.y + 9.2 + Math.max(0, D - 6) * 0.55 + Math.max(0, a - 9) * 0.5); if (a < 9) W.h[k] = Math.max(W.h[k], o.y + 9.2 - Math.max(0, a - 7) * 0.5); continue; }
      const u = Math.max(0, Math.min(1, -D / 10)), ww = 6 + 3.5 * u, top = 8 - 5.2 * u, hw = platform && lat < 0 && D < -14 ? 7.4 : 3.2;
      let m = D > -10 ? (a < ww + 1.6 ? -0.7 + Math.max(0, a - 3.2) * 0.3 : top - 0.5 + (a - ww - 1.6) * 0.8) : -0.7 + Math.max(0, a - hw) * 0.72;
      m += Math.max(0, -D - 26) * 0.6; W.h[k] = Math.min(W.h[k], o.y + m);
    } }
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
const CH = 128, LODS = [1, 2, 4, 8, 16, 32], DIST = [420, 900, 1900, 3800, 7000];
export class Terrain {
  constructor(scene, albedo, splat, TX, renderer, bore = []) {
    this.scene = scene; const an = renderer.capabilities.getMaxAnisotropy();
    albedo.colorSpace = THREE.SRGBColorSpace;
    for (const t of [albedo, splat]) { t.flipY = false; t.anisotropy = an; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; }
    const det = tex(noiseCanvas(512, 7, [16, 32, 64, 128], [0.4, 0.3, 0.2, 0.1]), { srgb: false });
    const mat = new THREE.MeshStandardMaterial({ map: albedo, roughness: 0.96, metalness: 0, envMapIntensity: 0.8 });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { tDet: { value: det }, tSplat: { value: splat } });
      for (const k of ['grass', 'forest', 'gravel', 'setts', 'rock']) { sh.uniforms['c_' + k] = { value: TX[k].c }; sh.uniforms['n_' + k] = { value: TX[k].n }; sh.uniforms['m_' + k] = { value: TX[k].mean }; }
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vWN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix*vec4(position,1.0)).xyz; vWN = normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        uniform sampler2D tDet, tSplat; varying vec3 vW; varying vec3 vWN; vec3 gN;
        ${['grass', 'forest', 'gravel', 'setts', 'rock'].map(k => `uniform sampler2D c_${k}, n_${k}; uniform vec3 m_${k};`).join('\n')}
        vec3 rat(sampler2D t, vec2 u, vec3 m, float k) { return mix(vec3(1.0), pow(texture2D(t, u).rgb, vec3(2.2)) / m, k); }
        vec2 nrm(sampler2D t, vec2 u) { return texture2D(t, u).xy * 2.0 - 1.0; }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
          ${bore.length ? `{ const vec3 BP[${bore.length}] = vec3[${bore.length}](${bore.map(p => `vec3(${p.map(v => v.toFixed(3)).join(',')})`).join(',')}); if (distance(vW.xz, BP[${bore.length >> 1}].xz) < 90.0) for (int i = 0; i < ${bore.length - 1}; i++) { vec2 a = BP[i].xz, b = BP[i+1].xz - a; float t = dot(vW.xz - a, b)/dot(b, b); if (t < -0.02 || t > 1.02) continue; float l = length(vW.xz - a - b*t), y = vW.y - mix(BP[i].y, BP[i+1].y, t); if (l < 2.95 && y < 6.6) discard; } }` : ''}
          vec3 SP = texture2D(tSplat, vMapUv).rgb; vec2 p = vW.xz; float dist = length(vW - cameraPosition);
          float d1 = texture2D(tDet, p/47.0).r, d2 = texture2D(tDet, p/11.0).r, d3 = texture2D(tDet, p.yx/140.0).r;
          float steep = smoothstep(0.86, 0.62, normalize(vWN).y), fd = clamp(1.0 - dist/2600.0, 0.0, 1.0);
          vec2 q = vec2(p.x*0.8 - p.y*0.6, p.x*0.6 + p.y*0.8);
          // grass at two unrelated scales hides the tiling
          vec3 gA = rat(c_grass, p/2.7, m_grass, 1.0), gB = rat(c_grass, q/9.5, m_grass, 0.8), g = mix(gA, gB, smoothstep(0.35, 0.65, d2)); g = mix(vec3(dot(g, vec3(0.333))), g, 0.35);
          vec3 f = rat(c_forest, p/2.4, m_forest, 0.85), v = rat(c_gravel, p/1.7, m_gravel, 0.9), t = rat(c_setts, p/2.6, m_setts, 0.95);
          vec3 r = rat(c_rock, vec2(p.x + p.y, vW.y)/7.0, m_rock, 0.9);
          vec3 det = mix(g, f, SP.b); det = mix(det, v, SP.r); det = mix(det, t, SP.g); 
          vec2 nn = mix(nrm(n_grass, p/2.7)*0.8, nrm(n_forest, p/2.4), SP.b); nn = mix(nn, nrm(n_gravel, p/1.7), SP.r); nn = mix(nn, nrm(n_setts, p/2.6)*1.2, SP.g);
          diffuseColor.rgb *= det * mix(1.0, (0.74+0.52*d1)*(0.86+0.28*d2), 0.3+0.7*fd) * (0.86+0.28*d3);
          float rk = steep * (1.0 - SP.g); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.115,0.103,0.086)*r*(0.75+0.5*d2), rk*mix(0.35, 0.92, smoothstep(0.80, 0.62, normalize(vWN).y)));
          gN = normalize(vWN + vec3(nn.x, 0.0, nn.y) * (0.75 * exp(-dist/260.0)));`)
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);');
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
  const mk = (color, rough) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.0, normalMap: nrm, normalScale: new THREE.Vector2(0.22, 0.22), envMap, envMapIntensity: 1.25, transparent: true, opacity: 0.93 });
  const river = mk(new THREE.Color(0.06, 0.055, 0.035), 0.12); river.envMapIntensity = 0.72;
  const canal = mk(new THREE.Color(0.04, 0.05, 0.035), 0.08); canal.envMapIntensity = 0.85;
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
  const rm = new THREE.Mesh(ribbon(rpts, i => R[i][3] + 7, i => R[i][1]), river);
  rm.receiveShadow = true; scene.add(rm);
  if (data.burn) { const B = data.burn, bm = new THREE.Mesh(ribbon(B.map(r => [r[0], r[2]]), () => 6.4, i => B[i][1]), river); bm.receiveShadow = true; scene.add(bm); }      // the Bavelaw Burn
  const C = data.canal;
  const cm = new THREE.Mesh(ribbon(C, () => 12.8, () => data.canal_level - 0.25), canal);
  cm.receiveShadow = true; scene.add(cm);
  // weirs drawn on the map: a sloping stone apron with white water running over it
  const fm = new THREE.MeshStandardMaterial({ color: 0xe4e8e4, roughness: 0.55, transparent: true, depthWrite: false, alphaMap: (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 256; const g = c.getContext('2d'), n = noiseCanvas(256, 77, [32, 64], [0.6, 0.4]); g.drawImage(n, 0, 0, 256, 40, 0, 0, 256, 256); g.globalCompositeOperation = 'multiply'; const e = g.createLinearGradient(0, 0, 256, 0); e.addColorStop(0, '#000'); e.addColorStop(0.1, '#fff'); e.addColorStop(0.9, '#fff'); e.addColorStop(1, '#000'); g.fillStyle = e; g.fillRect(0, 0, 256, 256); return tex(c, { srgb: false }); })(), opacity: 0.85 });
  const sill = stoneMat([116, 106, 88], { seed: 8 });
  (data.weirs || []).forEach(m => {
    const ang = Math.atan2(m.dir[0], m.dir[1]), wd = m.w + 3, dy = Math.max(0.5, m.top - m.low), run = 5.5;
    const g = new THREE.Group(); const sl = Math.atan2(dy, run), len = Math.hypot(dy, run);
    const a = new THREE.Mesh(new THREE.BoxGeometry(wd, 0.5, len), sill); a.rotation.x = sl; a.position.set(0, -0.32 - dy / 2, run / 2); g.add(a);
    const c = new THREE.Mesh(new THREE.BoxGeometry(wd, 0.35, 0.8), sill); c.position.set(0, -0.12, -0.3); g.add(c);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(wd - 2, len, 1, 1).rotateX(-Math.PI / 2), fm); f.rotation.x = sl; f.position.set(0, -0.02 - dy / 2, run / 2); g.add(f);
    const f2 = new THREE.Mesh(new THREE.PlaneGeometry(wd - 3, 3.2).rotateX(-Math.PI / 2), fm); f2.position.set(0, -dy + 0.05, run + 1); g.add(f2);
    g.traverse(q => { if (q.isMesh) { q.receiveShadow = true; q.castShadow = q.material === sill; } });
    g.position.set(m.x, m.top, m.z); g.rotation.y = ang; scene.add(g);
  });
  return { update(dt) { fm.alphaMap.offset.y += dt * 0.5; nrm.offset.x -= dt * 0.12; nrm.offset.y += dt * 0.01; canal.normalMap.offset.x -= dt * 0.01; } };
}

// ---------------------------------------------------------------- trees
// Every tree is an impostor baked from a full model at 8 compass points x 4 elevations, holding colour and surface
// direction, so it is relit by the real sun and casts a real shadow. aP = x,y,z,height; aQ = spin, tint, green shift, lean.
const VERT = (dir) => `
  float hS = aP.w / uH, S = uD * hS; vec3 C = vec3(aP.x, aP.y + uCy*hS, aP.z);
  vec3 V = ${dir}; float el = asin(clamp(V.y, -0.2, 1.0)); vec3 Rt = normalize(vec3(V.z, 0.0, -V.x) + vec3(1e-5,0.0,0.0)), Up = cross(V, Rt);
  float az = (atan(V.x, V.z) - aQ.x) / 6.2831853 * 8.0; az = mod(az, 8.0); float a0 = floor(az); vAz = vec3(a0, mod(a0 + 1.0, 8.0), smoothstep(0.25, 0.75, az - a0));
  float d = max(el, 0.0) * 57.29578, e = d < 20.0 ? d/20.0 : d < 45.0 ? 1.0 + (d-20.0)/25.0 : 2.0 + min((d-45.0)/33.0, 1.0);
  float e0 = min(floor(e), 2.0); vEl = vec2(e0, smoothstep(0.2, 0.8, e - e0)); vU = position.xy + 0.5;
  vec3 wP = C + (Rt*position.x + Up*position.y) * S;`;
const FRAG = `varying vec2 vU; varying vec3 vAz; varying vec2 vEl;
  vec2 cell(float a, float e) { vec2 u = clamp(vU, 0.004, 0.996); return vec2((a + u.x)/8.0, 1.0 - (e + 1.0 - u.y)/4.0); }`;
export class Trees {
  constructor(scene, data, kinds, clear, sunDir, info, cell = 0) {   // cell: cut each kind into areas this wide, so that those out of sight are skipped
    const SPEC = ['oak1', 'oak2', 'ash1', 'ash2', 'beech', 'spruce', 'spruce', 'ash2', 'grass', 'nettle'];
    const by = SPEC.map(() => []); this.info = info;
    for (let i = 0; i < data.length; i += 4) { const x = data[i], z = data[i + 1]; if (clear.some(([cx, cz, r]) => (x - cx) ** 2 + (z - cz) ** 2 < r * r)) continue; by[data[i + 3]].push(i); }
    const quad = new THREE.PlaneGeometry(1, 1), rnd = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
    this.sun = { value: sunDir }; this.meshes = [];
    const parts = []; by.forEach((L, k) => { if (!cell) return parts.push([L, k]); const m = new Map(); for (const i of L) { const q = Math.floor(data[i] / cell) + ',' + Math.floor(data[i + 1] / cell); (m.get(q) || m.set(q, []).get(q)).push(i); } for (const l of m.values()) parts.push([l, k]); });
    const mats = [];
    parts.forEach(([L, k]) => {
      if (!L.length) return; const K = kinds[SPEC[k]], n = L.length, P = new Float32Array(n * 4), Q = new Float32Array(n * 4);
      L.sort((a, b) => Math.floor(data[a] / 600) - Math.floor(data[b] / 600) || data[a + 1] - data[b + 1]);
      L.forEach((i, j) => { const x = data[i], z = data[i + 1]; P.set([x, getH(x, z) - (k === 7 ? data[i + 2] * 0.30 : k > 7 ? 0.04 : 0.25), z, data[i + 2]], j * 4); Q.set([rnd(i, 1) * 6.283, 0.78 + 0.44 * rnd(i, 2), rnd(i, 3), 0], j * 4); });
      const g = new THREE.InstancedBufferGeometry(); g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.setAttribute('normal', quad.attributes.normal); g.setAttribute('uv', quad.attributes.uv);
      g.setAttribute('aP', new THREE.InstancedBufferAttribute(P, 4)); g.setAttribute('aQ', new THREE.InstancedBufferAttribute(Q, 4)); g.instanceCount = n; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
      if (cell) { const b = new THREE.Box3(), v = new THREE.Vector3(); for (let j = 0; j < n; j++) b.expandByPoint(v.fromArray(P, j * 4)); b.getBoundingSphere(g.boundingSphere); g.boundingSphere.radius += 40; }
      const U = { tC: { value: K.c }, tN: { value: K.n }, uD: { value: K.D }, uH: { value: K.h }, uCy: { value: K.cy }, uSun: this.sun, uSmall: { value: k > 7 ? 1 : 0 } };
      const base = k === 5 ? [0.62, 0.86, 0.72] : k === 6 ? [0.9, 1.0, 0.86] : k === 7 ? [1.15, 1.12, 0.8] : k === 8 ? [2.6, 2.5, 1.5] : k === 9 ? [2.2, 2.3, 1.3] : [1.0, 1.0, 1.0];
      const head = 'attribute vec4 aP, aQ; uniform float uD, uH, uCy; varying vec3 vAz; varying vec2 vEl, vU;';
      const m = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, U);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${head} varying vec3 vR, vUp, vV, vTint; varying float vNear; uniform vec3 uSun; uniform float uSmall;`)
          .replace('#include <begin_vertex>', `${VERT('normalize(cameraPosition - vec3(aP.x, aP.y + uCy*aP.w/uH, aP.z))')}
            vR = Rt; vUp = Up; vV = V; float t = aQ.y; vTint = vec3(${base.map(v => v.toFixed(3))}) * t * mix(vec3(1.16,1.05,0.72), vec3(0.86,1.02,0.98), aQ.z);
            float far = length(cameraPosition - C); vNear = far; if (uSmall > 0.5 && far > 170.0) wP = vec3(0.0, -1e5, 0.0);
            vec3 transformed = wP;`)
          .replace('#include <worldpos_vertex>', 'vec4 worldPosition = vec4(wP + uSun * S * 0.30, 1.0);');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D tC, tN; uniform float uSmall; uniform vec3 uSun; varying vec3 vR, vUp, vV, vTint; varying float vNear; vec3 wN; ${FRAG}`)
          .replace('#include <map_fragment>', `
            vec4 c0 = mix(texture2D(tC, cell(vAz.x, vEl.x)), texture2D(tC, cell(vAz.y, vEl.x)), vAz.z), c1 = mix(texture2D(tC, cell(vAz.x, vEl.x + 1.0)), texture2D(tC, cell(vAz.y, vEl.x + 1.0)), vAz.z), c = mix(c0, c1, vEl.y);
            float lod = max(0.0, log2(max(length(dFdx(vU)), length(dFdy(vU))) * 512.0)); if (c.a * (1.0 + 0.22*lod) < 0.42) discard;
            vec3 n0 = mix(texture2D(tN, cell(vAz.x, vEl.x)).xyz, texture2D(tN, cell(vAz.y, vEl.x)).xyz, vAz.z), n1 = mix(texture2D(tN, cell(vAz.x, vEl.x+1.0)).xyz, texture2D(tN, cell(vAz.y, vEl.x+1.0)).xyz, vAz.z);
            vec3 nn = mix(n0, n1, vEl.y)*2.0 - 1.0; wN = normalize(vR*nn.x + vUp*nn.y + vV*nn.z + vec3(0.0, uSmall > 0.5 ? 1.6 : 0.12, 0.0));
            vec3 cc = pow(c.rgb, vec3(2.2)); float gl = dot(cc, vec3(0.3, 0.6, 0.1)); cc = mix(vec3(gl), cc, 0.72) * vec3(1.16, 0.95, 0.86) * 2.5; if (uSmall > 0.5) cc = cc*0.32 + vec3(0.058,0.066,0.022); diffuseColor.rgb = cc * vTint;`)
          .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(wN, 0.0)).xyz);')
          // leaves let light through: sun behind the crown makes it glow
          .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
            float back = pow(clamp(dot(-vV, uSun)*0.5 + 0.5, 0.0, 1.0), 3.0); reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 1.05, 0.45) * back * 0.55 * leafSun;
            reflectedLight.indirectDiffuse += diffuseColor.rgb * mix(vec3(0.16,0.17,0.10), vec3(0.34,0.42,0.55), wN.y*0.5 + 0.5) * 0.62;   // skylight`);
      };
      const mesh = new THREE.Mesh(g, mats[k]?.[0] || m); mesh.castShadow = k < 8; mesh.receiveShadow = true; mesh.frustumCulled = !!cell; if (k > 7) mesh.userData.low = true;
      const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
      dm.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, U);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${head} uniform vec3 uSun;`).replace('#include <begin_vertex>', `${VERT('uSun')}\nvec3 transformed = wP;`);
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D tC; ${FRAG}`).replace('#include <map_fragment>', 'if (texture2D(tC, cell(vAz.x, vEl.x)).a < 0.35) discard;');
      };
      mats[k] = mats[k] || [m, dm]; mesh.customDepthMaterial = mats[k][1]; scene.add(mesh); this.meshes.push(mesh);
    });
  }
  update() {}
}

// ---------------------------------------------------------------- buildings
export const STONE = [[0.42, 0.38, 0.31], [0.36, 0.33, 0.29], [0.30, 0.28, 0.25], [0.25, 0.23, 0.21], [0.47, 0.41, 0.32], [0.34, 0.30, 0.26], [0.56, 0.27, 0.19]];
export function wallMaterial(opts = {}) {
  // procedural Scots stone facades: coursed ashlar or rubble, quoins, plinth, eaves band, sash windows with
  // glazing bars in dressed margins, panelled doors with fanlights, tenement shopfronts, multi-pane mill windows,
  // and white harling for rural cottages. Building type comes from the per-instance aKind attribute.
  const det = tex(noiseCanvas(256, 17, [8, 32, 64], [0.5, 0.3, 0.2]), { srgb: false });
  const poly = !!opts.poly, TX = SURF;
  const m = new THREE.MeshStandardMaterial({ roughness: 0.92, color: 0xffffff, envMapIntensity: 0.9 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { tDet: { value: det }, uFloor: { value: opts.floor || 0 }, uKind: { value: opts.kind ?? -1 }, tAsh: { value: TX.ashlar.c }, nAsh: { value: TX.ashlar.n }, mAsh: { value: TX.ashlar.mean }, tRub: { value: TX.rubble.c }, nRub: { value: TX.rubble.n }, mRub: { value: TX.rubble.mean } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nuniform float uKind; varying float vK, vSeed, vLow; varying vec4 vF; varying vec3 vWp, vWN2; ${poly ? 'attribute vec4 aA; attribute vec4 aC; varying vec3 vCol;' : 'attribute float aKind; varying vec3 vL, vSc, vON;'}`)
      .replace('#include <begin_vertex>', poly ? `#include <begin_vertex>
        vLow = aC.w; vF = aA; vK = aC.x; vSeed = aC.y; vWp = position; vWN2 = normal;
        float ci = aC.z; vCol = ci < 0.5 ? vec3(.62,.56,.45) : ci < 1.5 ? vec3(.55,.51,.44) : ci < 2.5 ? vec3(.47,.43,.37) : ci < 3.5 ? vec3(.41,.38,.34) : ci < 4.5 ? vec3(.66,.58,.46) : vec3(.52,.46,.40);`
      : `#include <begin_vertex>
        vec3 sc = vec3(1.0); mat4 mm = modelMatrix;
        #ifdef USE_INSTANCING
        sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); mm = modelMatrix * instanceMatrix;
        #endif
        vSc = sc; vL = position*sc; vON = normal; vK = uKind >= 0.0 ? uKind : aKind; vWp = (mm * vec4(position,1.0)).xyz; vWN2 = normalize(mat3(mm) * (normal/sc)); vF = vec4(0.0); vLow = 0.0; vSeed = floor(mod(mm[3].x*3.1 + mm[3].z*1.7, 256.0));`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D tDet, tAsh, nAsh, tRub, nRub; uniform vec3 mAsh, mRub; uniform float uFloor; varying float vK, vSeed, vLow; varying vec4 vF; varying vec3 vWp, vWN2; ${poly ? 'varying vec3 vCol;' : 'varying vec3 vL, vSc, vON;'} vec3 sN;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float gl = 0.0, K = floor(vK + 0.5);
        bool harl = K > 4.5, mill = K > 3.5 && K < 4.5, ten = K > 0.5 && K < 1.5, works = K > 2.5 && K < 3.5, rubble = K < 0.5 || mill || works;
        ${poly ? `float facadeLen = abs(vF.y), u = vF.x - facadeLen*0.5, hgt = vF.z, topH = vF.w; bool side = true, gable = vF.y < 0.0; diffuseColor.rgb = pow(vCol, vec3(2.2));`
      : `float hgt = vL.y + vSc.y*0.5 - 3.0, u = abs(vON.x) > 0.5 ? vL.z : vL.x, facadeLen = abs(vON.x) > 0.5 ? vSc.z : vSc.x, topH = vSc.y - 3.0; bool side = abs(vON.y) < 0.5, gable = false;`}
        float px = fwidth(u) + fwidth(hgt); sN = normalize(vWN2); vec3 tU = normalize(vec3(sN.z, 0.0, -sN.x) + 1e-6);
        vec3 base = diffuseColor.rgb * (0.86 + 0.28*h21(vec2(vSeed, 2.0)));
        if (harl) base = vec3(0.60,0.56,0.46);
        float n1 = texture2D(tDet, vWp.xz/7.0 + vWp.y/9.0).r; vec2 tu = vec2(u + vSeed*0.37, hgt);
        vec3 st = rubble ? pow(texture2D(tRub, tu/2.6).rgb, vec3(2.2))/mRub : pow(texture2D(tAsh, tu/2.3).rgb, vec3(2.2))/mAsh; st = mix(vec3(dot(st, vec3(0.333))), st, 0.4); if (ten || K > 1.5 && K < 2.5) st = mix(vec3(1.0), st, 0.55);
        vec2 nt = (rubble ? texture2D(nRub, tu/2.6).xy : texture2D(nAsh, tu/2.3).xy)*2.0 - 1.0; if (harl) { st = vec3(0.93 + 0.14*n1); nt = vec2(0.0); }
        diffuseColor.rgb = base * mix(vec3(1.0), st, 0.85) * (0.88 + 0.24*n1); float relief = 0.8;
        if (side) {
          float top = topH, flH = uFloor > 0.0 ? uFloor : (mill ? 3.1 : (ten ? 3.35 : 2.9)); float nf = max(1.0, floor(top/flH + 0.25)); flH = top/nf; if (vLow > 0.5) { nf = max(1.0, floor(top/2.9 + 0.42)); flH = nf < 1.5 ? min(top, 3.0) : top/nf; }   // measured houses: cottage windows keep their size under a high wall head
          float eu = facadeLen*0.5 - abs(u);
          if (!harl && px < 0.25) { float row = floor(hgt/0.31); if (eu < (mod(row, 2.0) < 1.0 ? 0.5 : 0.3) && hgt > 0.4 && rubble) diffuseColor.rgb = base*1.12*(0.93 + 0.14*h21(vec2(row, vSeed))); }
          if (hgt < 0.45) diffuseColor.rgb *= harl ? 0.35 : 0.74;
          if (!gable && hgt > top - 0.34 && !harl) { diffuseColor.rgb = base*1.12*(0.9+0.2*n1); if (hgt < top - 0.27) diffuseColor.rgb *= 0.55; }     // eaves course and its shadow
          if (ten && hgt > flH && hgt < flH + 0.22) diffuseColor.rgb = base*1.1;                                                              // string course over the shops
          diffuseColor.rgb *= 0.70 + 0.30*smoothstep(-0.3, 1.6, hgt);
          // Auld Reekie: soot runs down from ledges and chimneys
          float so = texture2D(tDet, vec2(u/3.1 + vSeed*0.11, hgt/38.0)).r, s2 = texture2D(tDet, vec2(u/19.0, vSeed*0.37 + hgt/27.0)).r;
          diffuseColor.rgb *= 1.0 - (ten ? 0.30 : 0.2)*smoothstep(0.42, 0.78, so*0.6 + s2*0.5)*smoothstep(0.0, 6.0, hgt);
          // openings
          float fl = hgt / flH, flr = floor(fl), fv = fract(fl);
          float bayW = mill ? 2.5 : (works ? 4.0 : 2.9);
          float bays = max(1.0, floor(facadeLen / bayW));
          float bpos = (u / facadeLen + 0.5) * bays, cu = fract(bpos), bi = floor(bpos);
          float hr = h21(vec2(bi + vSeed*0.7, flr));
          float wx = abs(cu - 0.5);
          bool shop = ten && flr < 0.5 && facadeLen > 11.0 && h21(vec2(vSeed, 5.0)) > 0.35;
          bool door = !mill && !works && flr < 0.5 && !shop && facadeLen > 5.5 && mod(bi + floor(vSeed*0.1), 4.0) < 1.0;
          bool blank = gable || flr > nf - 0.5 || facadeLen < 3.2 || (works && h21(vec2(bi, 7.0)) < 0.3);
          if (hgt > 0.3 && hgt < top - 0.42 && !blank) {
            vec3 marg = harl ? vec3(0.36,0.33,0.27) : base*1.2*(0.92+0.16*n1); float fine = smoothstep(0.10, 0.03, px);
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
                  bool bar = gx < 0.07 || gx > 0.93 || gy < 0.06 || gy > 0.94 || abs(ly - 0.5) < 0.03; relief = 0.0;
                  vec3 glass = mix(vec3(0.02,0.024,0.028), vec3(0.085,0.09,0.09), hr*hr);
                  if (hr > 0.62 && ly > 0.5) glass = mix(glass, vec3(0.42,0.38,0.29), 0.5);   // blinds
                  if (hr < 0.08) glass = vec3(0.2,0.12,0.06);                                   // open sash / curtain
                  vec3 bc = mill ? vec3(0.10,0.11,0.10) : (hr > 0.5 ? vec3(0.52,0.50,0.43) : vec3(0.20,0.13,0.08)); diffuseColor.rgb = mix(mix(glass, bc, 0.30), bar ? bc : glass, fine);
                  float rev = smoothstep(0.0, 0.10, 1.0 - ly) * smoothstep(0.0, 0.06, lx); diffuseColor.rgb *= 0.35 + 0.65*rev;   // shadow of the reveal
                  gl = mix(0.85, bar ? 0.0 : 1.0, fine);
                } else diffuseColor.rgb = (fv < y0 && fv > y0 - 0.05) ? marg*1.08 : marg;          // margins & sill
              }
            }
          }
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.06, gl);')
      .replace('#include <normal_fragment_maps>', `{ float hb = h21(vec2(floor(vF.x), vSeed)) - 0.5; vec3 wv = normalize(sN + (tU*nt.x + vec3(0.0,1.0,0.0)*nt.y)*relief*(1.0-gl)*exp(-px*14.0)*0.8 + (gl > 0.5 ? vec3(hb, 0.6*hb, -hb)*0.03 : vec3(0.0))); normal = normalize((viewMatrix * vec4(wv, 0.0)).xyz); }`);
  };
  return m;
}
export const SURF = {};    // photographed surfaces: { name: { c, n, mean } }, filled by main.js
export function roofMaterial() {   // aR = along the eave, up the slope, colour class, seed
  const det = tex(noiseCanvas(256, 23, [8, 32, 64], [0.5, 0.3, 0.2]), { srgb: false }), T = SURF.slate;
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, side: THREE.DoubleSide, envMapIntensity: 0.9 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { tDet: { value: det }, tS: { value: T.c }, nS: { value: T.n }, mS: { value: T.mean } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aR; varying vec4 vR; varying vec3 vWN2;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvR = aR; vWN2 = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D tDet, tS, nS; uniform vec3 mS; varying vec4 vR; varying vec3 vWN2; float wet;
      float r21(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 u = vR.xy; float s = floor(vR.w + 0.5), px = length(fwidth(u)); bool red = vR.z > 1.5 && vR.z < 2.5, lead = vWN2.y > 0.985;
        vec3 sl = pow(texture2D(tS, vec2(u.x + s*1.7, u.y)/2.5).rgb, vec3(2.2))/mS; sl = mix(vec3(dot(sl, vec3(0.333))), sl, 0.5);
        float n = texture2D(tDet, u/11.0 + s*0.13).r, n2 = texture2D(tDet, vec2(u.x/2.0, u.y/9.0)).r;
        vec3 c = mix(vec3(0.082,0.086,0.098), vec3(0.125,0.120,0.118), r21(vec2(s, 1.0)));
        if (red) { c = vec3(0.30,0.115,0.062); float w = sin(u.x*21.0); sl = vec3(1.0 + 0.22*w*smoothstep(0.2, 0.05, px))*(0.86 + 0.28*r21(floor(vec2(u.x/0.30, u.y/0.32)))); }
        if (lead) { c = vec3(0.17,0.175,0.18); sl = vec3(0.94 + 0.1*n); }
        c *= sl*(0.74 + 0.52*n)*(0.86 + 0.28*n2);
        c = mix(c, vec3(0.12,0.125,0.05), 0.5*smoothstep(0.62, 0.82, texture2D(tDet, u/5.0 + s*0.7).r)*(lead ? 0.2 : 1.0));    // moss and lichen
        diffuseColor.rgb = c;`)
      .replace('#include <normal_fragment_maps>', `{ vec3 N = normalize(vWN2); if (N.y < 0.0) N = -N; vec2 t = (texture2D(nS, vec2(u.x + s*1.7, u.y)/2.5).xy*2.0 - 1.0)*exp(-px*10.0)*(red || lead ? 0.0 : 0.8); vec3 E = normalize(cross(vec3(0.0,1.0,0.0), N) + 1e-5), G = cross(N, E); normal = normalize((viewMatrix*vec4(normalize(N + E*t.x + G*t.y), 0.0)).xyz); }`);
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

export function readBin(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset), hl = dv.getUint32(0, true), hd = JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + hl))), o = {}, T = { float32: Float32Array, uint32: Uint32Array, uint8: Uint8Array };
  for (const k in hd) { const [off, n, t] = hd[k], A = T[t]; o[k] = new A(buf.slice(4 + hl + off, 4 + hl + off + n * A.BYTES_PER_ELEMENT).buffer); }
  return o;
}
function expandRoof(V, A, I) {   // flat-shaded triangles with slate coordinates measured along the eave and up the slope
  const n = I.length, P = new Float32Array(n * 3), N = new Float32Array(n * 3), R = new Float32Array(n * 4);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e = new THREE.Vector3(), f = new THREE.Vector3();
  for (let t = 0; t < n; t += 3) {
    const i = [I[t], I[t + 1], I[t + 2]]; a.fromArray(V, i[0] * 3); b.fromArray(V, i[1] * 3); c.fromArray(V, i[2] * 3);
    e.subVectors(b, a); f.subVectors(c, a); e.cross(f).normalize(); if (e.y < 0) e.negate();
    const l = Math.hypot(e.x, e.z), ex = l > 1e-4 ? -e.z / l : 1, ez = l > 1e-4 ? e.x / l : 0, ux = l > 1e-4 ? -e.x / l : 0, uz = l > 1e-4 ? -e.z / l : 1, k = 1 / Math.max(e.y, 0.2);
    for (let q = 0; q < 3; q++) { const j = t + q, x = V[i[q] * 3], y = V[i[q] * 3 + 1], z = V[i[q] * 3 + 2]; P.set([x, y, z], j * 3); N.set([e.x, e.y, e.z], j * 3); R.set([x * ex + z * ez, (x * ux + z * uz) * k, A[i[q] * 2], A[i[q] * 2 + 1]], j * 4); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('aR', new THREE.BufferAttribute(R, 4)); return g;
}
export function makeBuildings(scene, B, far) {
  // --- traced from the map
  const nV = B.V.length / 3, N = new Float32Array(nV * 3), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < B.I.length; t += 3) { const i = [B.I[t], B.I[t + 1], B.I[t + 2]]; a.fromArray(B.V, i[0] * 3); b.fromArray(B.V, i[1] * 3).sub(a); c.fromArray(B.V, i[2] * 3).sub(a); b.cross(c).normalize(); for (const j of i) N.set([b.x, b.y, b.z], j * 3); }
  // split into 700 m cells so the camera and shadow passes can skip what they cannot see
  const cellOf = (x, z) => `${Math.floor(x / 700)},${Math.floor(z / 700)}`, group = (V, I) => { const m = new Map(); for (let t = 0; t < I.length; t += 3) { const k = cellOf(V[I[t] * 3], V[I[t] * 3 + 2]); let l = m.get(k); if (!l) m.set(k, l = []); l.push(I[t], I[t + 1], I[t + 2]); } return m; };
  const wm = wallMaterial({ poly: true }); wm.side = THREE.DoubleSide; const add = (g, m) => { const me = new THREE.Mesh(g, m); me.castShadow = me.receiveShadow = true; g.computeBoundingSphere(); scene.add(me); };
  for (const l of group(B.V, B.I).values()) {
    const n = l.length, P = new Float32Array(n * 3), Q = new Float32Array(n * 3), A = new Float32Array(n * 4), C = new Uint8Array(n * 4);
    l.forEach((i, j) => { P.set(B.V.subarray(i * 3, i * 3 + 3), j * 3); Q.set(N.subarray(i * 3, i * 3 + 3), j * 3); A.set(B.A.subarray(i * 4, i * 4 + 4), j * 4); C.set(B.C.subarray(i * 4, i * 4 + 4), j * 4); });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Q, 3)); g.setAttribute('aA', new THREE.BufferAttribute(A, 4)); g.setAttribute('aC', new THREE.BufferAttribute(C, 4)); add(g, wm);
  }
  const rm = roofMaterial(); for (const l of group(B.RV, B.RI).values()) add(expandRoof(B.RV, B.RA, l), rm);
  // --- chimney stacks and cans, instanced per cell
  const nC = B.CH.length / 9, cells = new Map(); for (let i = 0; i < nC; i++) { const k = cellOf(B.CH[i * 9], B.CH[i * 9 + 2]); (cells.get(k) || cells.set(k, []).get(k)).push(i); }
  const boxG = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), capG = new THREE.BoxGeometry(1, 1, 1), stackM = stoneMat([112, 100, 84], { soot: 0.5, seed: 5 }), capM = new THREE.MeshStandardMaterial({ color: 0x6f675a, roughness: 0.95 }), potM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  const potG = new THREE.CylinderGeometry(0.12, 0.155, 0.8, 8).translate(0, 0.4, 0), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), col = new THREE.Color();
  for (const L of cells.values()) {
    const np = L.reduce((t, i) => t + B.CH[i * 9 + 7], 0), st = new THREE.InstancedMesh(boxG, stackM, L.length), cp = new THREE.InstancedMesh(capG, capM, L.length), pt = new THREE.InstancedMesh(potG, potM, np); let k = 0;
    L.forEach((i, j) => {
      const [x, y, z, an, w, d, h, n] = B.CH.subarray(i * 9, i * 9 + 9); q.setFromAxisAngle(up, -an);
      st.setMatrixAt(j, m4.compose(p.set(x, y, z), q, s.set(w, h, d))); cp.setMatrixAt(j, m4.compose(p.set(x, y + h, z), q, s.set(w + 0.16, 0.16, d + 0.16)));
      for (let v = 0; v < n; v++) { const t = ((v + 0.5) / n - 0.5) * w * 0.92, sc = 0.85 + 0.35 * ((i * 7 + v * 13) % 10) / 10; pt.setMatrixAt(k, m4.compose(p.set(x + Math.cos(an) * t, y + h + 0.07, z + Math.sin(an) * t), q, s.set(1, sc, 1))); pt.setColorAt(k++, (i + v) % 4 ? col.setRGB(0.36, 0.17, 0.09) : col.setRGB(0.42, 0.33, 0.2)); }
    });
    for (const o of [st, cp, pt]) { o.castShadow = o !== cp; o.receiveShadow = true; o.computeBoundingSphere(); scene.add(o); }
  }
  // --- the distance: plain blocks with pitched roofs
  const bg = new THREE.BoxGeometry(1, 1, 1); bg.setAttribute('aKind', new THREE.InstancedBufferAttribute(new Float32Array(far.map(f => f[9])), 1));
  const W0 = new THREE.InstancedMesh(bg, wallMaterial(), far.length), rV = [], rA = [], rI = [], c0 = new THREE.Color();
  far.forEach((f, i) => {
    let [x, z, w, d, h, rot] = f; const y = getH(x, z); if (d > w) { [w, d] = [d, w]; rot += Math.PI / 2; } q.setFromAxisAngle(up, -rot);
    W0.setMatrixAt(i, m4.compose(p.set(x, y - 3 + (h + 3) / 2, z), q, s.set(w, h + 3, d))); const k = STONE[f[7]]; W0.setColorAt(i, c0.setRGB(k[0] * 1.3, k[1] * 1.3, k[2] * 1.3, THREE.SRGBColorSpace));
    const cs = Math.cos(rot), sn = Math.sin(rot), n = rV.length / 3, pt = (u, v, t) => rV.push(x + u * cs - v * sn, y + h + t, z + u * sn + v * cs), rh = Math.min(d, 13) * 0.42;
    pt(-w / 2, -d / 2, 0); pt(w / 2, -d / 2, 0); pt(w / 2, d / 2, 0); pt(-w / 2, d / 2, 0); pt(-w / 2, 0, rh); pt(w / 2, 0, rh); for (let t = 0; t < 6; t++) rA.push(0, i % 256);
    rI.push(n, n + 1, n + 5, n, n + 5, n + 4, n + 2, n + 3, n + 4, n + 2, n + 4, n + 5, n + 3, n, n + 4, n + 1, n + 2, n + 5);
  });
  W0.castShadow = W0.receiveShadow = true; W0.computeBoundingSphere(); scene.add(W0); add(expandRoof(rV, rA, rI), rm);
}

// stone texture material helper
// a photographed surface laid on in world units whatever the mesh: stone coursing stays level, slates follow the pitch
export function surfaceMat(kind, rgb, size = 2.6, opts = {}) {
  const T = SURF[kind], m = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...rgb.map(v => v / 255), THREE.SRGBColorSpace), roughness: opts.rough ?? 0.92, side: opts.side ?? THREE.FrontSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { sC: { value: T.c }, sN_: { value: T.n }, sM: { value: T.mean } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 sP, sNr; varying vec2 sU;').replace('#include <begin_vertex>', `#include <begin_vertex>\nmat4 smm = modelMatrix;\n#ifdef USE_INSTANCING\n smm = modelMatrix * instanceMatrix;\n#endif\n sU = uv; sP = (smm * vec4(position, 1.0)).xyz; sNr = normalize(mat3(smm) * normal);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D sC, sN_; uniform vec3 sM; varying vec3 sP, sNr; varying vec2 sU; vec3 sW;\n#define SNAP 64.0')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 sq = normalize(sNr); if (!gl_FrontFacing) sq = -sq; vec3 sn = normalize(cross(dFdx(sP), dFdy(sP))); if (dot(sn, cameraPosition - sP) < 0.0) sn = -sn; bool fl = abs(sn.y) > 0.92; float sa = floor(atan(sn.z, sn.x)*SNAP/6.2831853 + 0.5)*6.2831853/SNAP, se = floor(asin(clamp(sn.y, -1.0, 1.0))*SNAP/6.2831853 + 0.5)*6.2831853/SNAP; sn = vec3(cos(sa)*cos(se), sin(se), sin(sa)*cos(se)); vec3 sT = fl ? vec3(1.0,0.0,0.0) : normalize(vec3(sn.z, 0.0, -sn.x)), sB = fl ? vec3(0.0,0.0,1.0) : normalize(cross(sn, sT)); if (sB.y < 0.0) sB = -sB;
        vec2 su = ${opts.uv ? 'sU.yx' : 'vec2(dot(sP, sT), dot(sP, sB))'} / ${size.toFixed(2)}; vec3 sr = pow(texture2D(sC, su).rgb, vec3(2.2)) / sM; sr = mix(vec3(dot(sr, vec3(0.333))), sr, 0.5); sr = mix(vec3(1.0), sr, ${(opts.grain ?? 1).toFixed(2)}); vec3 s2 = pow(texture2D(sC, su*0.13 + 0.37).rgb, vec3(2.2)) / sM;
        diffuseColor.rgb *= sr * mix(1.0, dot(s2, vec3(0.333)), ${(opts.soot ?? 0.45).toFixed(2)}); vec2 st = (texture2D(sN_, su).xy*2.0 - 1.0) * exp(-length(fwidth(su))*22.0); sW = normalize(sq + sT*st.x*0.8 + sB*st.y*0.8);`)
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(sW, 0.0)).xyz);');
  };
  return m;
}
export function stoneMat(base, opts = {}) { return surfaceMat(opts.ashlar ? 'ashlar' : 'rubble', base.map(v => Math.min(255, v * 1.08)), opts.ashlar ? 2.4 : 2.8, opts); }

// the Pentlands and the country beyond the modelled ground: bare ground heights only, coloured as pasture, bracken and heather
export function makeHills(scene, buf) {
  const H = new Float32Array(buf, 0, 5), [nx, nz, x0, z0, st] = H, h = new Uint16Array(buf, 20), at = (i, j) => h[Math.min(nz - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))] / 50;
  const X1 = W.sizeX / 2, Z1 = W.sizeZ / 2, pos = new Float32Array(nx * nz * 3), col = new Float32Array(nx * nz * 3), idx = [], n = (x, z) => { const v = Math.sin(x * 127.1 + z * 311.7) * 43758.5; return v - Math.floor(v); }, sm = (x, z) => { const i = Math.floor(x), j = Math.floor(z), f = x - i, g = z - j, a = f * f * (3 - 2 * f), b = g * g * (3 - 2 * g); return (n(i, j) * (1 - a) + n(i + 1, j) * a) * (1 - b) + (n(i, j + 1) * (1 - a) + n(i + 1, j + 1) * a) * b; };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = (j * nx + i) * 3, x = x0 + i * st, z = z0 + j * st, out = Math.max(Math.abs(x) - X1, Math.abs(z) - Z1), y = at(i, j), sl = Math.hypot(at(i + 1, j) - at(i - 1, j), at(i, j + 1) - at(i, j - 1)) / (2 * st);
    pos[k] = x; pos[k + 1] = y - (out < 0 ? 8 + Math.min(40, -out * 0.25) : 0); pos[k + 2] = z; const f = sm(Math.floor(x / 210 + z / 900) * 1.7, Math.floor(z / 170 - x / 800) * 2.3), m = sm(x / 420, z / 420) * 0.65 + sm(x / 120, z / 120) * 0.35, up = THREE.MathUtils.smoothstep(y + 90 * (m - 0.5), 235, 330), he = THREE.MathUtils.smoothstep(m + (y - 380) / 700, 0.45, 0.75), past = f > 0.8 ? [0.30, 0.27, 0.12] : f > 0.55 ? [0.15, 0.20, 0.07] : [0.11, 0.165, 0.055], hill = [0.17 * (1 - he) + 0.115 * he, 0.185 * (1 - he) + 0.095 * he, 0.085 * (1 - he) + 0.075 * he]; for (let c = 0; c < 3; c++) col[k + c] = (past[c] * (1 - up) + hill[c] * up) * (0.85 + 0.3 * m) * (1 - Math.min(0.25, sl * 0.4)); }
  const inside = (i, j) => Math.abs(x0 + i * st) < X1 - 3 * st && Math.abs(z0 + j * st) < Z1 - 3 * st; for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { if (inside(i, j) && inside(i + 1, j + 1)) continue; const a = j * nx + i; idx.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); const me = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, envMapIntensity: 0.8 })); me.receiveShadow = false; scene.add(me); return me;
}
