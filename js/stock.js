// Detailed Caledonian rolling stock, modelled from photographs of preserved 0-4-4T No. 419 (a slightly later sister
// class) at the Balerno tanks' smaller wheel size. +z forward, +x left, y up from rail level, metres.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---- paint: enamel under varnish, with the day's dirt on it. Dirt depends on height above rail and on noise.
function weather(m, { grime = 0.5, soot = 0, dust = 0.6 } = {}) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLp; varying vec3 vLn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLp = position; vLn = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vLp, vLn; float dirt;
      float hh(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7)))*43758.5453); }
      float vn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(mix(hh(i), hh(i+vec3(1,0,0)), f.x), mix(hh(i+vec3(0,1,0)), hh(i+vec3(1,1,0)), f.x), f.y), mix(mix(hh(i+vec3(0,0,1)), hh(i+vec3(1,0,1)), f.x), mix(hh(i+vec3(0,1,1)), hh(i+vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float n1 = vn(vLp*vec3(3.1,2.3,2.7)) , n2 = vn(vLp*vec3(17.0,2.2,19.0)), n3 = vn(vLp*41.0);
        float low = smoothstep(2.0, 0.45, vLp.y), up = smoothstep(0.35, 0.95, vLn.y);
        dirt = clamp(${grime.toFixed(2)}*(0.30*smoothstep(0.35,0.85,n1) + 0.40*smoothstep(0.55,0.95,n2)*(1.0-up)) + ${dust.toFixed(2)}*low*(0.45+0.5*n1) + ${(0.55 * grime).toFixed(2)}*up*(0.5+0.5*n1), 0.0, 0.92);
        vec3 dc = mix(vec3(0.030,0.027,0.024), vec3(0.120,0.092,0.066), clamp(low*1.1*n1 + 0.2*up, 0.0, 1.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, dc, dirt); diffuseColor.rgb *= 0.92 + 0.12*n3; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.014), ${soot.toFixed(2)}*(0.4+0.6*n1));`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(mix(roughnessFactor, 0.93, dirt) + 0.10*(n1-0.5), 0.05, 1.0);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= 1.0 - dirt;\n#endif');
  };
  return m;
}
const srgb = (h) => new THREE.Color(h);
const paint = (h, o = {}, w = {}) => weather(new THREE.MeshPhysicalMaterial({ color: srgb(h), roughness: 0.5, metalness: 0, clearcoat: 0.55, clearcoatRoughness: 0.16, ...o }), w);
const metal = (h, rough, w = {}, met = 0.9) => weather(new THREE.MeshStandardMaterial({ color: srgb(h), roughness: rough, metalness: met }), w);
export const P = {
  blue: paint(0x23507f, { clearcoat: 0.7, clearcoatRoughness: 0.12 }, { grime: 0.6, dust: 0.75 }), black: paint(0x17181a, { roughness: 0.55, clearcoat: 0.25 }), box: paint(0x2a2a2b, { roughness: 0.58, clearcoat: 0.12 }, { soot: 0.12, grime: 0.6 }), frame: paint(0x141414, { roughness: 0.8, clearcoat: 0 }, { grime: 0.8, dust: 0.9 }),
  lake: paint(0x4d1c20), red: paint(0xa62a1d, { roughness: 0.45 }), plum: paint(0x4a1a24), cream: paint(0xe2dcca, { roughness: 0.55 }, { grime: 0.42 }), steel: metal(0x9a9792, 0.32, { grime: 0.5, dust: 0.5 }), iron: metal(0x3b3937, 0.55, { grime: 0.7, dust: 0.9 }, 0.6),
  tyre: metal(0x6a6764, 0.42, { grime: 0.8, dust: 0.55 }), brass: metal(0xc79a3f, 0.24, { grime: 0.3, dust: 0.2 }, 1), roofC: paint(0x9b978d, { roughness: 0.9, clearcoat: 0, side: THREE.DoubleSide }, { grime: 0.9 }), cabroof: paint(0x232424, { roughness: 0.8, clearcoat: 0, side: THREE.DoubleSide }, { grime: 0.8 }),
  timber: paint(0x4a3a2c, { roughness: 0.9, clearcoat: 0 }, { grime: 0.6, dust: 0.9 }), hose: new THREE.MeshStandardMaterial({ color: 0x191817, roughness: 0.85 }), coal: new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.62, flatShading: true }),
  white: paint(0xe9e6dc, {}, { grime: 0.3 }), glass: new THREE.MeshPhysicalMaterial({ color: 0x0e1214, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.42, envMapIntensity: 1.7, specularIntensity: 1 }), lens: new THREE.MeshStandardMaterial({ color: 0xf4efdc, roughness: 0.2, emissive: 0xffe9b0, emissiveIntensity: 0.35 }),
  inside: new THREE.MeshStandardMaterial({ color: 0x3a2c20, roughness: 0.95, side: THREE.DoubleSide }), cloth: new THREE.MeshStandardMaterial({ color: 0x1c1f27, roughness: 0.97 }), cloth2: new THREE.MeshStandardMaterial({ color: 0x4c4034, roughness: 0.97 }), skin: new THREE.MeshStandardMaterial({ color: 0xb98a6a, roughness: 0.75 }), fire: new THREE.MeshStandardMaterial({ color: 0, emissive: 0xff7a1a, emissiveIntensity: 2.2 }),
  bright: metal(0xc4c1ba, 0.2, { grime: 0.25, dust: 0.1 }),
};

// ---- small parts
const M = (g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; return o; };
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d), cz = (r, l, s = 20, r2 = r) => new THREE.CylinderGeometry(r2, r, l, s).rotateX(Math.PI / 2), cx = (r, l, s = 16) => new THREE.CylinderGeometry(r, r, l, s).rotateZ(Math.PI / 2), cy = (a, b, l, s = 16) => new THREE.CylinderGeometry(a, b, l, s);
const lathe = (p, s = 32) => new THREE.LatheGeometry(p.map(([x, y]) => new THREE.Vector2(x, y)), s);
const tube = (p, r, n = 24, s = 8) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p.map(q => new THREE.Vector3(...q))), n, r, s);
const shp = (f) => { const s = new THREE.Shape(); f(s); return s; };
const exX = (s, d, seg = 10) => new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: seg }).rotateY(-Math.PI / 2);   // shape in (z, y), thickness towards -x
const exZ = (s, d, seg = 24, bevel = 0) => new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: seg });
const decalM = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return weather(new THREE.MeshPhysicalMaterial({ map: t, transparent: true, roughness: 0.5, clearcoat: 0.5, clearcoatRoughness: 0.18, envMapIntensity: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, depthWrite: false })); };
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

// a flat decal over the box (z0..z1, y0..y1) on the side x; draw(g, X, Y, k) works in metres measured the way a viewer reads it
function sideDecal(sx, x, z0, z1, y0, y1, draw, ppm = 300) {
  const w = z1 - z0, h = y1 - y0, c = cv(Math.round(w * ppm), Math.round(h * ppm)), g = c.getContext('2d');
  const X = sx > 0 ? (z) => (z1 - z) * ppm : (z) => (z - z0) * ppm, Y = (y) => (y1 - y) * ppm; draw(g, X, Y, ppm);
  const o = M(new THREE.PlaneGeometry(w, h).rotateY(sx * Math.PI / 2), decalM(c), sx * x, (y0 + y1) / 2, (z0 + z1) / 2); o.castShadow = false; return o;
}
// Caledonian lining: a black band edged white, corners rounded
function lined(g, path, k) { g.lineJoin = 'round'; path(); g.strokeStyle = '#ece8dc'; g.lineWidth = 0.050 * k; g.stroke(); path(); g.strokeStyle = '#121212'; g.lineWidth = 0.034 * k; g.stroke(); }
function rr(g, X, Y, z0, z1, y0, y1, r, k) { const a = Math.min(X(z0), X(z1)), b = Math.max(X(z0), X(z1)); g.beginPath(); g.roundRect(a, Y(y1), b - a, Y(y0) - Y(y1), r * k); }
function gilt(g, t, x, y, px, font = 'Georgia, serif') { g.font = `bold ${px}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#5a1512'; g.fillText(t, x + px * 0.05, y + px * 0.05); g.fillStyle = '#d9b254'; g.fillText(t, x, y); }
function crest(g, x, y, s) { g.fillStyle = '#c99f43'; g.beginPath(); g.moveTo(x - s * .42, y - s * .5); g.lineTo(x + s * .42, y - s * .5); g.quadraticCurveTo(x + s * .44, y + s * .3, x, y + s * .55); g.quadraticCurveTo(x - s * .44, y + s * .3, x - s * .42, y - s * .5); g.fill(); g.fillStyle = '#8c1d1b'; g.beginPath(); g.moveTo(x - s * .3, y - s * .36); g.lineTo(x + s * .3, y - s * .36); g.quadraticCurveTo(x + s * .3, y + s * .2, x, y + s * .38); g.quadraticCurveTo(x - s * .3, y + s * .2, x - s * .3, y - s * .36); g.fill(); g.strokeStyle = '#d9b254'; g.lineWidth = s * .07; g.beginPath(); g.moveTo(x - s * .22, y); g.lineTo(x + s * .22, y); g.moveTo(x, y - s * .3); g.lineTo(x, y + s * .3); g.stroke(); g.beginPath(); g.ellipse(x, y - s * .62, s * .3, s * .13, 0, 0, 7); g.fillStyle = '#d9b254'; g.fill(); }

export function wheel(r, spokes, centre = P.blue, crank = false) {   // axle along x; the flange is on the -x side
  const w = 0.135, ri = r - 0.075, g = new THREE.Group();
  g.add(M(lathe([[ri, -w / 2], [r + 0.028, -w / 2], [r + 0.03, -w / 2 + 0.022], [r + 0.004, -w / 2 + 0.036], [r - 0.004, w / 2 - 0.006], [r - 0.012, w / 2], [ri, w / 2], [ri, -w / 2]], 48).rotateZ(-Math.PI / 2), P.tyre));
  const L = [lathe([[ri - 0.055, -0.045], [ri + 0.002, -0.05], [ri + 0.002, 0.05], [ri - 0.055, 0.045], [ri - 0.055, -0.045]], 48).rotateZ(-Math.PI / 2), cx(r > 0.6 ? 0.155 : 0.11, 0.19, 24)];
  for (let k = 0; k < spokes; k++) { const l = ri - 0.12, s = cy(0.019, 0.031, l, 7); s.scale(1.25, 1, 1); s.translate(0, l / 2 + 0.09, 0); s.rotateX(k / spokes * Math.PI * 2); L.push(s); }
  if (r > 0.6) { const a = 0.62, W = shp(s => { s.absarc(0, 0, ri - 0.03, -Math.PI / 2 - a, -Math.PI / 2 + a, false); s.lineTo(0, -ri * 0.55); }); L.push(exX(W, 0.1).translate(0.05, 0, 0)); }
  if (crank) { L.push(cx(0.11, 0.24, 18).translate(0.02, 0.28, 0)); L.push(B(0.12, 0.3, 0.16).translate(0, 0.14, 0)); }
  g.add(M(mergeGeometries(L.map(q => { const n = q.index ? q.toNonIndexed() : q; return n; })), centre));
  const ln = M(new THREE.TorusGeometry(ri + 0.003, 0.005, 5, 56).rotateY(Math.PI / 2), P.white, w / 2 - 0.004); ln.castShadow = false; if (centre === P.blue) g.add(ln);
  g.add(M(cx(0.055, 0.02, 14), P.steel, 0.1)); return g;
}
export function wheelset(r, spokes, centre = P.blue, crank = false) { const g = new THREE.Group(); for (const s of [-1, 1]) { const w = wheel(r, spokes, centre, crank); w.position.x = s * 0.72; if (s < 0) w.rotation.y = Math.PI; if (crank && s < 0) w.rotation.x = -Math.PI / 2; g.add(w); } g.add(M(cx(0.075, 1.4, 14), P.iron)); return g; }

function buffers(b, z, s, housing = P.lake) {   // s = +1 at the front
  const hd = lathe([[0.17, 0], [0.15, 0.03], [0.118, 0.10], [0.105, 0.24], [0.125, 0.25], [0.125, 0.29], [0, 0.29]], 24), head = lathe([[0, 0.07], [0.09, 0.066], [0.2, 0.045], [0.232, 0.02], [0.225, 0], [0, 0]], 32);
  for (const x of [-0.865, 0.865]) { const g = new THREE.Group(); g.add(M(hd, housing), M(cy(0.075, 0.075, 0.2, 16), P.bright, 0, 0.36), M(head, P.steel, 0, 0.42)); for (let k = 0; k < 4; k++) g.add(M(cy(0.02, 0.02, 0.03, 6), P.iron, Math.cos(k * 1.571 + .785) * 0.2, 0.012, Math.sin(k * 1.571 + .785) * 0.2)); g.position.set(x, 1.055, z); g.rotation.x = s * Math.PI / 2; b.add(g); }
}
function drawgear(b, z, s, hoses = true) {
  b.add(M(B(0.045, 0.13, 0.2), P.iron, 0, 1.04, z + s * 0.1), M(new THREE.TorusGeometry(0.06, 0.022, 7, 14, 4.4).rotateY(Math.PI / 2), P.iron, 0, 1.03, z + s * 0.22), M(cy(0.12, 0.13, 0.03, 18).rotateX(Math.PI / 2), P.iron, 0, 1.04, z + s * 0.015));
  for (let k = 0; k < 3; k++) { const t = M(new THREE.TorusGeometry(0.065, 0.017, 7, 16).scale(0.7, 1.35, 1), P.iron, 0, 0.90 - k * 0.145, z + s * (0.22 + 0.01 * k)); t.rotation.y = k % 2 ? 0 : Math.PI / 2; b.add(t); }
  if (hoses) for (const [x, r, l] of [[-0.3, 0.034, 0.75], [0.33, 0.026, 0.62]]) { b.add(M(cy(r * 1.15, r * 1.15, 0.42, 10), P.iron, x, 1.12, z + s * 0.08)); b.add(M(tube([[x, 1.33, z + s * 0.08], [x, 1.40, z + s * 0.15], [x + 0.02, 1.25, z + s * 0.235], [x + 0.03, 0.95, z + s * 0.24], [x + 0.10 * Math.sign(x), 1.33 - l, z + s * 0.17]], r, 26, 10), P.hose)); b.add(M(cy(r * 1.4, r * 1.4, 0.07, 10), P.brass, x + 0.10 * Math.sign(x), 1.33 - l, z + s * 0.17)); }
}
function lamp(b, x, y, z, s = 1) { b.add(M(B(0.17, 0.2, 0.15), P.white, x, y + 0.1, z), M(cy(0.05, 0.075, 0.07, 12), P.white, x, y + 0.235, z), M(cz(0.058, 0.05, 16), P.brass, x, y + 0.1, z + s * 0.09), M(new THREE.CircleGeometry(0.05, 16).rotateY(s > 0 ? 0 : Math.PI), P.lens, x, y + 0.1, z + s * 0.118), M(new THREE.TorusGeometry(0.055, 0.008, 5, 12, Math.PI), P.iron, x, y + 0.27, z)); }
function beamLetters(b, num, z, s) { const c = cv(1000, 160), g = c.getContext('2d'); g.strokeStyle = '#ece8dc'; g.lineWidth = 7; g.strokeRect(12, 12, 976, 136); gilt(g, 'C R', 285, 84, 96); gilt(g, num, 722, 84, 96); const o = M(new THREE.PlaneGeometry(2.36, 0.378), decalM(c), 0, 1.06, z + s * 0.004); if (s < 0) o.rotation.y = Math.PI; o.castShadow = false; b.add(o); }

// smokebox, door, chimney, handrail: the Caledonian face
function face(b, { zf, zb, y, r, yb, wing, chim, star = true }) {
  const fr = (k) => shp(s => { const a = 0.42; s.moveTo(-wing - k, yb); s.lineTo(wing + k, yb); s.bezierCurveTo(wing + k, yb + 0.28, Math.cos(-a) * (r + k) + 0.015, y - 0.62, Math.cos(-a) * (r + k), y + Math.sin(-a) * (r + k)); s.absarc(0, y, r + k, -a, Math.PI + a, false); s.bezierCurveTo(-(Math.cos(-a) * (r + k) + 0.015), y - 0.62, -wing - k, yb + 0.28, -wing - k, yb); });
  b.add(M(exZ(fr(0), zf - zb, 40), P.box, 0, 0, zb), M(exZ(fr(0.028), 0.03, 40, 0.006), P.box, 0, 0, zf));
  const zf2 = zf + 0.04, dr = r * 0.80, dy = y - 0.02, rv = []; for (let k = 0; k <= 34; k++) { const t = -0.42 + k / 34 * (Math.PI + 0.84); rv.push(new THREE.SphereGeometry(0.011, 6, 4).translate(Math.cos(t) * (r - 0.012), y + Math.sin(t) * (r - 0.012), zf2)); }
  b.add(M(mergeGeometries(rv), P.box), M(new THREE.TorusGeometry(dr + 0.012, 0.017, 8, 56), P.box, 0, dy, zf2 + 0.004), M(lathe([[0, 0.105], [dr * 0.45, 0.092], [dr * 0.8, 0.058], [dr * 0.97, 0.02], [dr, 0]], 56).rotateX(Math.PI / 2), P.box, 0, dy, zf2));
  for (const h of [-0.2, 0.2]) { const st = M(B(dr * 0.62, 0.052, 0.022), P.bright, dr * 0.66, dy + h, zf2 + 0.066); st.rotation.y = 0.13; b.add(st, M(cy(0.03, 0.03, 0.09, 10), P.bright, dr + 0.03, dy + h, zf2 + 0.03)); }
  if (star) b.add(M(exZ(shp(s => { for (let k = 0; k <= 22; k++) { const a = k / 22 * Math.PI * 2, q = k % 2 ? 0.065 : (k % 4 ? 0.125 : 0.155); k ? s.lineTo(Math.sin(a) * q, Math.cos(a) * q) : s.moveTo(0, q); } }), 0.008), P.brass, 0, dy, zf2 + 0.103));
  b.add(M(new THREE.TorusGeometry(0.085, 0.012, 8, 24), P.bright, 0, dy, zf2 + 0.2), M(cz(0.022, 0.13, 10), P.bright, 0, dy, zf2 + 0.16)); for (let k = 0; k < 3; k++) { const q = M(B(0.165, 0.014, 0.012), P.bright, 0, dy, zf2 + 0.2); q.rotation.z = k * 1.047; b.add(q); } const dh = M(B(0.022, 0.21, 0.018), P.bright, 0.02, dy - 0.09, zf2 + 0.225); dh.rotation.z = 0.12; b.add(dh);
  const hr = r + 0.075, pt = []; for (let k = 0; k <= 16; k++) { const t = 0.16 + k / 16 * (Math.PI - 0.32); pt.push([Math.cos(t) * hr, y + Math.sin(t) * hr, zf + 0.085]); } b.add(M(tube(pt, 0.015, 60), P.steel)); out(b, r, y, zf, hr);
  b.add(M(exX(shp(s => { s.moveTo(zf, yb); s.lineTo(zf + 0.42, yb); s.lineTo(zf + 0.40, yb + 0.07); s.quadraticCurveTo(zf + 0.12, yb + 0.12, zf + 0.10, yb + 0.33); s.lineTo(zf, yb + 0.33); }), 1.24).translate(0.62, 0, 0), P.box));   // sloping sandbox and step below the door
  for (const x of [-0.6, 0.6]) b.add(M(lathe([[0, 0], [0.034, 0.0], [0.04, 0.05], [0.028, 0.1], [0.012, 0.13], [0.014, 0.16], [0, 0.17]], 14), P.brass, x * 1.02, yb + 0.44, zf + 0.09));
  const [zc, y0, y1] = chim, H = y1 - y0; b.add(M(lathe([[0.42, -0.09], [0.36, -0.045], [0.285, 0.02], [0.238, 0.12], [0.22, 0.24], [0.225, 0.4], [0.247, H - 0.17], [0.262, H - 0.11], [0.32, H - 0.095], [0.345, H - 0.06], [0.34, H - 0.025], [0.29, H], [0.225, H], [0.2, H - 0.3]], 40), P.box, 0, y0, zc));
}
function out(b, r, y, zf, hr) { for (const s of [-1, 1]) { b.add(M(cx(0.02, 0.1, 8), P.steel, s * (r + 0.03), y + 0.16, zf + 0.06)); } }
const dome = (b, y, z, r, h) => b.add(M(lathe([[r + 0.16, -0.06], [r + 0.07, -0.012], [r + 0.015, 0.06], [r, 0.16], [r, h - r * 0.95], [r * 0.93, h - r * 0.55], [r * 0.72, h - r * 0.24], [r * 0.4, h - r * 0.06], [0, h]], 40), P.blue, 0, y, z), M(new THREE.SphereGeometry(0.02, 8, 6), P.brass, 0, y + h + 0.01, z));
function valves(b, y, z) { b.add(M(lathe([[0.27, -0.05], [0.24, 0.03], [0.21, 0.1], [0.17, 0.11], [0, 0.11]], 28), P.blue, 0, y, z)); for (const x of [-0.075, 0.075]) b.add(M(lathe([[0.055, 0], [0.05, 0.03], [0.045, 0.2], [0.058, 0.215], [0.058, 0.25], [0.03, 0.255], [0.028, 0.2]], 16), P.brass, x, y + 0.1, z)); b.add(M(B(0.02, 0.02, 0.36), P.steel, 0, y + 0.33, z - 0.08)); b.add(M(cy(0.03, 0.022, 0.16, 12), P.brass, 0.32, y + 0.2, z - 0.36), M(cy(0.045, 0.045, 0.05, 12), P.brass, 0.32, y + 0.31, z - 0.36)); }
function man(b, x, z, y0, lean, cap = true) { const g = new THREE.Group(); g.add(M(lathe([[0.15, 0], [0.16, 0.5], [0.15, 0.82], [0.21, 1.1], [0.205, 1.32], [0.12, 1.43], [0.055, 1.47]], 14).scale(1.12, 1, 0.8), P.cloth)); g.add(M(new THREE.SphereGeometry(0.105, 14, 10).scale(0.9, 1.12, 1), P.skin, 0, 1.58, 0.01)); if (cap) g.add(M(lathe([[0, 0.075], [0.09, 0.07], [0.118, 0.04], [0.108, 0]], 14), P.cloth, 0, 1.63, 0), M(B(0.13, 0.012, 0.07), P.cloth, 0, 1.64, 0.12)); for (const s of [-1, 1]) { const a = M(new THREE.CapsuleGeometry(0.055, 0.42, 3, 8), P.cloth, s * 0.25, 1.08, 0.08); a.rotation.x = -0.5; a.rotation.z = s * 0.12; g.add(a); } g.position.set(x, y0, z); g.rotation.z = lean; b.add(g); return g; }
function lumps(b, x0, x1, z0, z1, y, h, n) { const L = []; for (let k = 0; k < n; k++) { const f = (Math.sin(k * 91.7) * 4375.5) % 1, e = (Math.sin(k * 37.3 + 1) * 917.3) % 1, u = Math.abs(f), v = Math.abs(e), s = 0.06 + 0.075 * Math.abs((k * 0.618) % 1), X = x0 + (x1 - x0) * u, Z = z0 + (z1 - z0) * v; L.push(new THREE.IcosahedronGeometry(s, 0).rotateX(k).rotateY(k * 1.7).translate(X, y + h * (4 * u * (1 - u)) * (2.6 * v * (1 - v) + 0.35), Z)); } b.add(M(mergeGeometries(L), P.coal)); }

// ------------------------------------------------------------ 104 class 0-4-4T, the 'Balerno tank'
export function buildTank(num = '104') {
  const root = new THREE.Group(), b = new THREE.Group(); root.add(b); const FP = 1.27, BY = 2.13, R = 0.665, RW = 0.686;
  // frames, running plate, valance
  for (const x of [-0.6, 0.6]) { b.add(M(exX(shp(s => { s.moveTo(-4.68, 1.24); s.lineTo(4.7, 1.24); s.lineTo(4.7, 0.62); s.quadraticCurveTo(4.3, 0.42, 3.9, 0.46); s.lineTo(-0.6, 0.42); s.lineTo(-1.6, 0.78); s.lineTo(-4.68, 0.78); }), 0.03).translate(x + 0.015, 0, 0), P.frame)); }
  b.add(M(B(1.06, 0.62, 3.2), P.frame, 0, 0.86, 1.6), M(B(1.0, 0.5, 1.2), P.frame, 0, 0.95, 4.0), M(B(1.0, 0.36, 1.9), P.frame, 0, 0.72, -0.45));
  b.add(M(B(2.56, 0.028, 9.5), P.black, 0, FP, 0));
  for (const s of [-1, 1]) {
    b.add(M(B(0.03, 0.2, 9.46), P.lake, s * 1.262, FP - 0.112, 0));
    b.add(sideDecal(s, 1.281, -4.72, 4.72, FP - 0.21, FP - 0.014, (g, X, Y, k) => { rr(g, X, Y, -4.66, 4.66, FP - 0.175, FP - 0.045, 0.03, k); g.strokeStyle = '#ece8dc'; g.lineWidth = 0.013 * k; g.stroke(); }, 220));
    // steps: crimson hangers, two treads each
    for (const [z, w] of [[-1.72, 0.5], [2.02, 0.34]]) { b.add(M(B(0.022, 0.72, w), P.lake, s * 1.2, FP - 0.46, z)); for (const y of [0.5, 0.86]) b.add(M(B(0.24, 0.026, w + 0.04), P.iron, s * 1.31, y, z)); }
    // tank: rounded top edges, filler, handrail
    const T = shp(q => { q.moveTo(s * 0.70, FP); q.lineTo(s * 1.285, FP); q.lineTo(s * 1.285, 2.62); q.quadraticCurveTo(s * 1.285, 2.7, s * 1.2, 2.7); q.lineTo(s * 0.70, 2.7); });
    b.add(M(exZ(T, 2.92, 8), P.blue, 0, 0, -0.97)); b.add(M(cy(0.2, 0.21, 0.07, 24), P.blue, s * 0.98, 2.735, -0.35), M(B(0.05, 0.05, 0.44), P.blue, s * 0.98, 2.785, -0.35));
    b.add(M(tube([[s * 1.12, 2.80, 1.86], [s * 1.12, 2.80, 0.4], [s * 1.12, 2.80, -0.86]], 0.014, 8), P.steel)); for (const z of [1.8, 0.45, -0.8]) b.add(M(cy(0.012, 0.016, 0.1, 8), P.steel, s * 1.12, 2.745, z));
    // front splasher with its lined arc
    b.add(M(exX(shp(q => { q.moveTo(1.95, FP); q.lineTo(3.62, FP); q.lineTo(3.62, 1.93); q.lineTo(3.0, 1.93); q.bezierCurveTo(2.55, 1.92, 2.3, 1.74, 1.95, 1.72); }), 0.4).translate(s > 0 ? 1.13 : -0.73, 0, 0), P.blue));
    b.add(sideDecal(s, 1.133, 1.96, 3.62, FP, 1.94, (g, X, Y, k) => { const Zc = 2.86, m = s > 0 ? 1 : -1; lined(g, () => { g.beginPath(); g.moveTo(X(Zc - 0.56), Y(FP + 0.06)); g.arc(X(Zc), Y(FP + 0.02), 0.56 * k, Math.PI * (1), 0, false); g.lineTo(X(Zc - 0.56), Y(FP + 0.06)); }, k); lined(g, () => { g.beginPath(); g.moveTo(X(3.56), Y(FP + 0.06)); g.lineTo(X(3.56), Y(1.87)); g.lineTo(X(3.12), Y(1.87)); g.quadraticCurveTo(X(3.5), Y(1.7), X(3.49), Y(FP + 0.06)); g.closePath(); }, k); }));
    b.add(M(cy(0.075, 0.075, 0.06, 16), P.blue, s * 0.98, 1.96, 3.32));
    // cab side and bunker in one sheet, door opening with rounded corners
    const hole = (() => { const h = new THREE.Path(); h.moveTo(-1.42, 1.62); h.lineTo(-1.42, 2.82); h.quadraticCurveTo(-1.42, 3.02, -1.62, 3.02); h.lineTo(-1.86, 3.02); h.quadraticCurveTo(-2.06, 3.02, -2.06, 2.82); h.lineTo(-2.06, 1.62); h.lineTo(-1.42, 1.62); return h; })();
    const S = shp(q => { q.moveTo(-0.97, FP); q.lineTo(-4.62, FP); q.lineTo(-4.62, 2.68); q.lineTo(-2.95, 2.68); q.quadraticCurveTo(-2.62, 2.70, -2.62, 3.0); q.lineTo(-2.62, 3.24); q.lineTo(-0.97, 3.24); q.lineTo(-0.97, FP); }); S.holes.push(hole);
    b.add(M(exX(S, 0.03, 14).translate(s > 0 ? 1.285 : -1.255, 0, 0), P.blue)); b.add(M(exX(shp(q => { q.moveTo(-1.42, 1.29); q.lineTo(-2.06, 1.29); q.lineTo(-2.06, 1.95); q.lineTo(-1.42, 1.95); }), 0.02).translate(s > 0 ? 1.262 : -1.242, 0, 0), P.blue));
    b.add(sideDecal(s, 1.2885, -4.62, 1.95, FP, 3.24, (g, X, Y, k) => {
      lined(g, () => rr(g, X, Y, -0.88, 1.87, FP + 0.08, 2.56, 0.07, k), k); gilt(g, 'C', X(s > 0 ? 1.02 : -0.03), Y(1.98), 0.2 * k); gilt(g, 'R', X(s > 0 ? -0.03 : 1.02), Y(1.98), 0.2 * k); crest(g, X(0.495), Y(1.98), 0.2 * k);
      lined(g, () => rr(g, X, Y, -4.54, -2.16, FP + 0.08, 2.6, 0.07, k), k);
      const x = X(-3.35), y = Y(2.02); g.beginPath(); g.ellipse(x, y, 0.2 * k, 0.155 * k, 0, 0, 7); g.fillStyle = '#c9a04a'; g.fill(); g.beginPath(); g.ellipse(x, y, 0.17 * k, 0.125 * k, 0, 0, 7); g.fillStyle = '#7e1a18'; g.fill(); g.fillStyle = '#e0bd62'; g.font = `bold ${0.12 * k}px Georgia`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(num, x, y + 0.008 * k); g.font = `bold ${0.032 * k}px Georgia`; g.fillText('CALEDONIAN', x, y - 0.077 * k); g.fillText('St ROLLOX 1899', x, y + 0.083 * k); }, 290));
    b.add(M(tube([[s * 1.33, 1.72, -1.36], [s * 1.33, 2.3, -1.36], [s * 1.33, 2.9, -1.36]], 0.013, 6), P.steel), M(tube([[s * 1.33, 1.72, -2.12], [s * 1.33, 2.3, -2.12], [s * 1.33, 2.9, -2.12]], 0.013, 6), P.steel));
    for (const y of [2.80, 2.92]) b.add(M(tube([[s * 1.24, y, -2.7], [s * 1.24, y, -3.6], [s * 1.24, y, -4.5], [s * 1.14, y, -4.59]], 0.018, 16), P.blue)); for (const z of [-2.75, -3.4, -4.0, -4.5]) b.add(M(B(0.016, 0.28, 0.035), P.blue, s * 1.24, 2.81, z));
    b.add(M(tube([[s * 0.76, BY + 0.36, 3.5], [s * 0.77, BY + 0.36, 2.7], [s * 0.77, BY + 0.36, 1.98]], 0.014, 8), P.steel));
  }
  // tank fronts
  for (const s of [-1, 1]) { const c = cv(180, 420), g = c.getContext('2d'); g.lineJoin = 'round'; g.strokeStyle = '#ece8dc'; g.lineWidth = 15; g.beginPath(); g.roundRect(24, 24, 132, 372, 20); g.stroke(); g.strokeStyle = '#121212'; g.lineWidth = 10; g.stroke(); const o = M(new THREE.PlaneGeometry(0.56, 1.33), decalM(c), s * 1.0, 1.98, 1.954); o.castShadow = false; b.add(o); }
  // boiler, bands, smokebox and mountings
  b.add(M(cz(R, 4.5, 48), P.blue, 0, BY, 1.3)); for (const z of [3.44, 2.75, 2.02]) b.add(M(cz(R + 0.011, 0.045, 48), P.black, 0, BY, z), M(cz(R + 0.005, 0.066, 48), P.white, 0, BY, z));
  b.add(M(B(1.5, 0.95, 1.5), P.blue, 0, 2.2, -0.2));
  face(b, { zf: 4.32, zb: 3.46, y: BY, r: 0.735, yb: FP, wing: 1.0, chim: [3.92, BY + 0.72, 3.80] });
  dome(b, BY + R - 0.02, 1.55, 0.31, 0.80); valves(b, BY + R - 0.02, -0.12);
  { const a = M(B(0.42, 0.075, 0.012), P.white, -0.1, 3.05, 4.27); a.rotation.z = 0.0; b.add(a); const c = M(B(0.075, 0.36, 0.012), P.white, 0.02, 3.14, 4.285); b.add(c); b.add(M(cy(0.012, 0.012, 0.4, 8), P.iron, 0.02, 2.98, 4.25)); }     // route indicator at the chimney foot
  // cab front with round spectacles, roof, backhead
  const roofY = 3.24, arc = (x) => roofY + 0.36 * (1 - (x / 1.33) ** 2);
  const plate = (win) => { const s = shp(q => { q.moveTo(-1.265, FP); q.lineTo(1.265, FP); q.lineTo(1.265, roofY); for (let k = 0; k <= 16; k++) { const x = 1.265 - 2.53 * k / 16; q.lineTo(x, arc(x) - 0.02); } }); for (const x of [-0.72, 0.72]) { const h = new THREE.Path(); if (win) h.absarc(x, 2.98, 0.215, 0, Math.PI * 2, true); else { h.moveTo(x - 0.3, 2.74); h.lineTo(x + 0.3, 2.74); h.lineTo(x + 0.3, 3.12); h.lineTo(x - 0.3, 3.12); } s.holes.push(h); } return exZ(s, 0.022, 24); };
  b.add(M(plate(true), P.blue, 0, 0, -0.98), M(plate(false), P.blue, 0, 0, -2.6)); for (const x of [-0.72, 0.72]) b.add(M(new THREE.TorusGeometry(0.222, 0.022, 8, 36), P.brass, x, 2.98, -0.945), M(new THREE.CircleGeometry(0.215, 28), P.glass, x, 2.98, -0.965));
  const rf = (h, w, z0, z1) => { const s = shp(q => { for (let k = 0; k <= 24; k++) { const x = -w + 2 * w * k / 24; k ? q.lineTo(x, arc(x) + h) : q.moveTo(x, arc(x) + h); } for (let k = 24; k >= 0; k--) { const x = -w + 2 * w * k / 24; q.lineTo(x, arc(x) + h - 0.035); } }); return exZ(s, z1 - z0, 4).translate(0, 0, z0); };
  b.add(M(rf(0.02, 1.36, -2.82, -0.76), P.cabroof)); for (const z of [-2.8, -1.8, -0.8]) b.add(M(rf(0.036, 1.365, z, z + 0.03), P.cabroof)); b.add(M(B(0.6, 0.06, 0.5), P.cabroof, 0, 3.66, -1.85));
  b.add(M(B(1.25, 1.35, 0.14), P.box, 0, 2.15, -1.06)); const fire = M(B(0.36, 0.24, 0.02), P.fire, 0, 1.72, -1.14); b.add(fire); for (const [x, y] of [[-0.3, 2.62], [0, 2.7], [0.3, 2.62]]) b.add(M(cz(0.075, 0.04, 18), P.brass, x, y, -1.15)); b.add(M(B(0.6, 0.03, 0.03), P.bright, 0.05, 2.42, -1.2), M(tube([[-0.45, 2.7, -1.14], [-0.5, 2.3, -1.2], [-0.42, 1.8, -1.14]], 0.014, 12), P.brass), M(B(2.45, 0.03, 1.6), P.timber, 0, 1.36, -1.8));
  // bunker, coal, rear
  b.add(M(B(2.5, 1.4, 0.03), P.blue, 0, 1.98, -4.61), M(B(2.48, 1.1, 1.95), P.blue, 0, 1.85, -3.6)); lumps(b, -1.15, 1.15, -4.45, -2.7, 2.42, 0.62, 230); { const c = cv(760, 420), g = c.getContext('2d'); g.strokeStyle = '#ece8dc'; g.lineWidth = 15; g.beginPath(); g.roundRect(26, 26, 708, 368, 22); g.stroke(); g.strokeStyle = '#121212'; g.lineWidth = 10; g.stroke(); const o = M(new THREE.PlaneGeometry(2.45, 1.36), decalM(c), 0, 1.98, -4.63); o.rotation.y = Math.PI; o.castShadow = false; b.add(o); }
  for (const [z, s] of [[4.72, 1], [-4.72, -1]]) { b.add(M(B(2.5, 0.42, 0.07), P.red, 0, 1.06, z - s * 0.02)); beamLetters(b, num, z + s * 0.016, s); buffers(b, z + s * 0.01, s); drawgear(b, z + s * 0.015, s); for (const x of [-0.76, 0.76]) b.add(M(tube([[x, 0.9, z - s * 0.12], [x, 0.5, z - s * 0.14], [x * 1.02, 0.16, z - s * 0.02]], 0.028, 10, 6), P.iron)); }
  lamp(b, 0, FP + 0.02, 4.62, 1);
  // driver and fireman
  man(b, s0(0.86), -1.62, 1.375, -0.10); const fireman = man(b, -0.35, -1.95, 1.375, 0.04);
  // wheels, brakes, springs, rods
  const wheels = [], rods = []; for (const [z, r, n, c] of [[2.9, RW, 15, 1], [0.55, RW, 15, 1], [-2.75, 0.457, 10, 0], [-4.25, 0.457, 10, 0]]) { const w = wheelset(r, n, P.blue, !!c); w.position.set(0, r, z); root.add(w); wheels.push({ g: w, r }); for (const s of [-1, 1]) { b.add(M(B(0.09, 0.34, 0.09), P.iron, s * 0.72, r + 0.02, z - r - 0.10), M(B(0.03, 0.75, 0.05), P.iron, s * 0.80, r + 0.28, z - r - 0.13)); if (!c) { for (let k = 0; k < 5; k++) b.add(M(B(0.09, 0.02, 0.95 - k * 0.16), P.iron, s * 0.52, r + 0.36 + k * 0.022, z)); } } }
  b.add(M(B(0.9, 0.3, 2.2), P.frame, 0, 0.62, -3.5));
  for (const s of [-1, 1]) { const g = mergeGeometries([B(0.036, 0.10, 2.1).translate(0, 0, 0), B(0.05, 0.03, 2.05).translate(0, 0.035, 0), B(0.05, 0.03, 2.05).translate(0, -0.035, 0), cx(0.095, 0.075, 20).translate(0, 0, 1.175), cx(0.095, 0.075, 20).translate(0, 0, -1.175), cx(0.05, 0.13, 14).translate(0, 0, 1.175), cx(0.05, 0.13, 14).translate(0, 0, -1.175)].map(q => q.toNonIndexed())), rod = M(g, P.bright, s * 0.90, RW, 1.725); root.add(rod); rods.push({ m: rod, ph: s > 0 ? 0 : -Math.PI / 2 }); }
  const glow = new THREE.PointLight(0xffa865, 0, 14, 1.5); glow.position.set(0, 2.1, -1.55); b.add(glow); const head = new THREE.SpotLight(0xffe0a0, 0, 60, 0.5, 0.7, 1.4); head.position.set(0, 1.5, 5.4); head.target.position.set(0, 1.0, 30); b.add(head, head.target);
  return { root, len: 10.42, pivot: 3.0, wheels, rods, rodR: 0.28, rodY: RW, chimney: new THREE.Vector3(0, 3.85, 3.92), glow, fire, head, fireman, driverR: RW, kind: 'loco' };
}
const s0 = (x) => x;

// ------------------------------------------------------------ 4-4-0 express engine and tender
export function buildExpress(num = '766') {
  const root = new THREE.Group(), b = new THREE.Group(); root.add(b); const FP = 1.36, BY = 2.42, R = 0.73;
  for (const x of [-0.6, 0.6]) b.add(M(B(0.03, 0.72, 9.2), P.frame, x, 0.98, 0.3)); b.add(M(B(1.06, 0.7, 3.4), P.frame, 0, 0.95, 0.2), M(B(2.56, 0.028, 9.4), P.black, 0, FP, 0.3));
  for (const s of [-1, 1]) {
    b.add(M(B(0.03, 0.22, 9.36), P.lake, s * 1.262, FP - 0.12, 0.3)); b.add(sideDecal(s, 1.281, -4.35, 4.95, FP - 0.23, FP - 0.014, (g, X, Y, k) => { rr(g, X, Y, -4.3, 4.9, FP - 0.19, FP - 0.05, 0.03, k); g.strokeStyle = '#ece8dc'; g.lineWidth = 0.013 * k; g.stroke(); }, 200));
    for (const z of [1.55, -1.1]) { b.add(M(exX(shp(q => { q.moveTo(z - 1.06, FP); q.absarc(z, 1.0, 1.12, 0.33, Math.PI - 0.33, false); }), 0.36, 24).translate(s > 0 ? 1.06 : -0.70, 0, 0), P.blue)); b.add(sideDecal(s, 1.064, z - 1.1, z + 1.1, FP, 2.14, (g, X, Y, k) => lined(g, () => { g.beginPath(); g.moveTo(X(z - 0.9), Y(FP + 0.06)); g.arc(X(z), Y(1.0), 0.98 * k, Math.PI + 0.42, -0.42, false); g.closePath(); }, k), 200)); }
    const S = shp(q => { q.moveTo(-1.5, FP); q.lineTo(-3.3, FP); q.lineTo(-3.3, 2.35); q.quadraticCurveTo(-2.35, 2.35, -2.35, 2.95); q.lineTo(-2.2, 3.3); q.lineTo(-1.5, 3.3); }); b.add(M(exX(S, 0.03, 16).translate(s > 0 ? 1.285 : -1.255, 0, 0), P.blue)); b.add(sideDecal(s, 1.2885, -3.3, -1.5, FP, 3.3, (g, X, Y, k) => { lined(g, () => { g.beginPath(); g.roundRect(Math.min(X(-3.22), X(-1.58)), Y(2.25), 1.64 * k, (2.25 - FP - 0.08) * k, 0.07 * k); }, k); const x = X(-2.4), y = Y(1.85); g.beginPath(); g.ellipse(x, y, 0.19 * k, 0.15 * k, 0, 0, 7); g.fillStyle = '#c9a04a'; g.fill(); g.beginPath(); g.ellipse(x, y, 0.16 * k, 0.12 * k, 0, 0, 7); g.fillStyle = '#7e1a18'; g.fill(); g.fillStyle = '#e0bd62'; g.font = `bold ${0.12 * k}px Georgia`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(num, x, y); }, 240));
    b.add(M(tube([[s * 0.86, BY + 0.38, 4.2], [s * 0.86, BY + 0.38, 1.5], [s * 0.86, BY + 0.38, -1.4]], 0.015, 8), P.steel));
  }
  b.add(M(cz(R, 5.3, 48), P.blue, 0, BY, 1.05)); for (const z of [3.68, 2.7, 1.7, 0.7, -0.3]) b.add(M(cz(R + 0.011, 0.045, 48), P.black, 0, BY, z), M(cz(R + 0.005, 0.066, 48), P.white, 0, BY, z)); b.add(M(B(1.4, 1.2, 1.3), P.blue, 0, 2.05, -0.9));
  face(b, { zf: 4.6, zb: 3.7, y: BY, r: 0.80, yb: FP, wing: 1.02, chim: [4.15, BY + 0.78, 3.85] }); dome(b, BY + R - 0.02, 1.9, 0.31, 0.68); valves(b, BY + R - 0.02, -0.6);
  const arc = (x) => 3.3 + 0.34 * (1 - (x / 1.33) ** 2), pl = shp(q => { q.moveTo(-1.265, FP); q.lineTo(1.265, FP); for (let k = 0; k <= 16; k++) { const x = 1.265 - 2.53 * k / 16; q.lineTo(x, arc(x) - 0.02); } }); for (const x of [-0.76, 0.76]) { const h = new THREE.Path(); h.absarc(x, 3.05, 0.2, 0, 6.2832, true); pl.holes.push(h); b.add(M(new THREE.TorusGeometry(0.207, 0.02, 8, 32), P.brass, x, 3.05, -1.475), M(new THREE.CircleGeometry(0.2, 24), P.glass, x, 3.05, -1.49)); } b.add(M(exZ(pl, 0.022), P.blue, 0, 0, -1.51));
  const rs = shp(q => { for (let k = 0; k <= 20; k++) { const x = -1.36 + 2.72 * k / 20; k ? q.lineTo(x, arc(x) + 0.02) : q.moveTo(x, arc(x) + 0.02); } for (let k = 20; k >= 0; k--) { const x = -1.36 + 2.72 * k / 20; q.lineTo(x, arc(x) - 0.015); } }); b.add(M(exZ(rs, 1.95, 4), P.cabroof, 0, 0, -3.25)); b.add(M(B(1.2, 1.3, 0.12), P.box, 0, 2.3, -1.6)); man(b, 0.8, -2.1, 1.4, -0.05); man(b, -0.4, -2.4, 1.4, 0.03);
  b.add(M(B(2.5, 0.42, 0.07), P.red, 0, 1.1, 4.98)); beamLetters(b, num, 5.017, 1); buffers(b, 5.0, 1); drawgear(b, 5.01, 1); lamp(b, 0, FP + 0.02, 4.86);
  const wheels = [], rods = []; for (const [z, r, n, c] of [[1.55, 0.99, 20, 1], [-1.1, 0.99, 20, 1], [3.45, 0.533, 11, 0], [4.55, 0.533, 11, 0]]) { const w = wheelset(r, n, P.blue, !!c); w.position.set(0, r, z); root.add(w); wheels.push({ g: w, r }); }
  for (const s of [-1, 1]) { const rod = M(mergeGeometries([B(0.036, 0.11, 2.6), cx(0.1, 0.08, 18).translate(0, 0, 1.325), cx(0.1, 0.08, 18).translate(0, 0, -1.325)].map(q => q.toNonIndexed())), P.bright, s * 0.9, 0.99, 0.225); root.add(rod); rods.push({ m: rod, ph: s > 0 ? 0 : -Math.PI / 2 }); }
  return { root, len: 11.2, pivot: 2.6, wheels, rods, rodR: 0.3, rodY: 0.99, chimney: new THREE.Vector3(0, 3.9, 4.15), kind: 'loco', driverR: 0.99 };
}
export function buildTender() {
  const root = new THREE.Group(); root.add(M(B(2.5, 1.55, 6.5), P.blue, 0, 2.12, 0), M(B(1.3, 0.6, 6.6), P.frame, 0, 0.95, 0), M(B(2.56, 0.03, 6.8), P.black, 0, 1.33, 0)); lumps(root, -1.1, 1.1, -1.9, 2.9, 2.8, 0.75, 300);
  for (const s of [-1, 1]) { root.add(M(B(0.03, 0.22, 6.7), P.lake, s * 1.262, 1.21, 0), M(B(0.03, 0.5, 6.3), P.lake, s * 1.1, 0.95, 0)); root.add(sideDecal(s, 1.254, -3.2, 3.2, 1.36, 2.88, (g, X, Y, k) => { lined(g, () => rr(g, X, Y, -3.1, 3.1, 1.44, 2.78, 0.08, k), k); gilt(g, 'C', X(s * 1.25), Y(2.12), 0.3 * k); gilt(g, 'R', X(-s * 1.25), Y(2.12), 0.3 * k); crest(g, X(0), Y(2.12), 0.3 * k); }, 180)); for (const y of [3.0, 3.13]) root.add(M(tube([[s * 1.2, y, -3.1], [s * 1.2, y, 0], [s * 1.2, y, 3.1]], 0.018, 8), P.blue)); }
  const wheels = []; for (const z of [-2.1, 0, 2.1]) { const w = wheelset(0.61, 12); w.position.set(0, 0.61, z); root.add(w); wheels.push({ g: w, r: 0.61 }); } return { root, len: 7.4, pivot: 2.1, wheels };
}

// ------------------------------------------------------------ carriages: panelled teak-framed bodies, purple lake below, white above
export function buildCoach(kind = 'third', bogie = false) {
  const root = new THREE.Group(), L = bogie ? 14.2 : 8.8, brake = kind === 'brake', n = bogie ? 7 : 5, nb = brake ? (bogie ? 2 : 2) : 0, cw = L / n, W = 1.27, Y0 = 1.14, WA = 2.10, WB = 2.24, WT = 2.94, YT = 3.22;
  const cls = (i) => kind === 'first' ? 1 : kind === 'compo' ? (i < 2 ? 1 : 3) : 3, zc = (i) => L / 2 - (i + 0.5) * cw, isB = (i) => brake && i >= n - nb;
  const win = []; for (let i = 0; i < n; i++) { const z = zc(i); if (isB(i)) { if (i === n - 1) win.push([z + 0.05, 0.42, 1]); continue; } win.push([z, 0.50, 1]); win.push([z + cw * 0.34, Math.min(0.36, cw * 0.22), 0], [z - cw * 0.34, Math.min(0.36, cw * 0.22), 0]); }
  const wall = (y0, y1, holes) => { const s = shp(q => { q.moveTo(-L / 2, y0); q.lineTo(L / 2, y0); q.lineTo(L / 2, y1); q.lineTo(-L / 2, y1); }); if (holes) for (const [z, w] of win) { const h = new THREE.Path(), r = 0.045, a = z - w / 2, c = z + w / 2; h.moveTo(a + r, WB); h.lineTo(c - r, WB); h.quadraticCurveTo(c, WB, c, WB + r); h.lineTo(c, WT - r); h.quadraticCurveTo(c, WT, c - r, WT); h.lineTo(a + r, WT); h.quadraticCurveTo(a, WT, a, WT - r); h.lineTo(a, WB + r); h.quadraticCurveTo(a, WB, a + r, WB); s.holes.push(h); } return exX(s, 0.045, 4); };
  for (const s of [-1, 1]) {
    const at = s > 0 ? W : -W + 0.045, bead = [], gold = [], hinge = [];
    root.add(M(wall(Y0 + 0.16, WA, false).translate(at, 0, 0), P.plum), M(wall(WA, YT, true).translate(at, 0, 0), P.cream), M(exX(shp(q => { q.moveTo(-L / 2, Y0); q.lineTo(L / 2, Y0); q.lineTo(L / 2, Y0 + 0.17); q.lineTo(-L / 2, Y0 + 0.17); }), 0.045).translate(s > 0 ? W - 0.02 : -W + 0.065, 0, 0), P.plum));
    root.add(M(B(0.05, 0.075, L + 0.02), P.plum, s * (W - 0.005), YT - 0.02, 0), M(B(0.03, 0.03, L), P.cream, s * (W + 0.006), WA + 0.015, 0));
    root.add(M(B(0.008, WT - WB + 0.02, L - 0.1), P.glass, s * (W - 0.052), (WB + WT) / 2, 0));
    for (const [z, w, d] of win) { for (const [y, h, zz, ww] of [[WB - 0.012, 0.03, z, w + 0.05], [WT + 0.012, 0.03, z, w + 0.05], [(WB + WT) / 2, WT - WB, z - w / 2 - 0.01, 0.024], [(WB + WT) / 2, WT - WB, z + w / 2 + 0.01, 0.024]]) bead.push(B(0.016, h, ww).translate(s * (W + 0.006), y, zz)); if (d) { bead.push(B(0.012, 0.03, w).translate(s * (W - 0.03), WB + 0.02, z)); root.add(M(B(0.02, WT - WB, 0.03), P.timber, s * (W - 0.04), (WB + WT) / 2, z - w / 2 + 0.015), M(B(0.02, WT - WB, 0.03), P.timber, s * (W - 0.04), (WB + WT) / 2, z + w / 2 - 0.015), M(B(0.02, 0.04, w), P.timber, s * (W - 0.04), WT - 0.02, z)); } }
    for (let i = 0; i < n; i++) {
      const z = zc(i), dw = isB(i) ? 0.62 : 0.34; const doors = isB(i) ? (i === n - 1 ? [z + 0.05] : []) : [z];
      for (const dz of doors) { for (const e of [-1, 1]) { hinge.push(B(0.006, YT - Y0 - 0.12, 0.012).translate(s * (W + 0.0015), (YT + Y0) / 2, dz + e * dw)); } for (const y of [1.45, 1.95, 2.62]) hinge.push(B(0.03, 0.05, 0.02).translate(s * (W + 0.01), y, dz + dw)); gold.push(tube([[s * (W + 0.01), 1.98, dz - dw - 0.06], [s * (W + 0.05), 2.02, dz - dw - 0.06], [s * (W + 0.05), 2.40, dz - dw - 0.06], [s * (W + 0.01), 2.44, dz - dw - 0.06]], 0.009, 14, 6).toNonIndexed(), B(0.035, 0.022, 0.09).translate(s * (W + 0.025), 1.99, dz - dw + 0.09).toNonIndexed()); bead.push(B(0.03, 0.075, dw * 1.5).translate(s * (W + 0.012), WT + 0.115, dz)); }
    }
    root.add(M(mergeGeometries(bead), P.cream), M(mergeGeometries(hinge), P.iron), M(mergeGeometries(gold), P.brass));
    root.add(sideDecal(s, W + 0.0025, -L / 2, L / 2, Y0 + 0.16, WA, (g, X, Y, k) => {
      const pan = (z0, z1, y0, y1) => { rr(g, X, Y, z0, z1, y0, y1, 0.05, k); g.strokeStyle = 'rgba(20,6,8,.65)'; g.lineWidth = 0.022 * k; g.stroke(); rr(g, X, Y, z0 + .012, z1 - .012, y0 + .012, y1 - .012, 0.045, k); g.strokeStyle = '#b98d3a'; g.lineWidth = 0.008 * k; g.stroke(); };
      for (let i = 0; i < n; i++) { const z = zc(i), h = cw / 2; if (isB(i)) { pan(z - h + .05, z - .02, 1.36, 1.86); pan(z + .02, z + h - .05, 1.36, 1.86); if (i === n - 1) gilt(g, 'GUARD', X(z + 0.05), Y(1.98), 0.095 * k); continue; } pan(z - 0.31, z + 0.31, 1.36, 1.86); pan(z - h + .04, z - 0.38, 1.36, 1.86); pan(z + 0.38, z + h - .04, 1.36, 1.86); gilt(g, cls(i) === 1 ? 'FIRST' : 'THIRD', X(z), Y(1.975), 0.10 * k); }
      crest(g, X(zc(Math.floor(n / 2)) + cw / 2 - (brake ? cw : 0)), Y(1.62), 0.16 * k); }, bogie ? 150 : 210));
    // underframe: solebar, footboards on hangers, springs and axleguards
    root.add(M(B(0.09, 0.25, L - 0.05), P.frame, s * 1.0, 1.02, 0), M(B(0.26, 0.032, L - 0.3), P.timber, s * 1.36, 0.92, 0), M(B(0.24, 0.03, L - (bogie ? 0.6 : 0.5)), P.timber, s * 1.40, 0.50, 0)); const hg = []; for (let z = -L / 2 + 0.5; z < L / 2; z += 1.3) hg.push(B(0.03, 0.5, 0.05).translate(s * 1.3, 0.72, z), B(0.3, 0.02, 0.05).translate(s * 1.2, 0.9, z)); root.add(M(mergeGeometries(hg), P.iron));
    if (brake) { const dk = exX(shp(q => { const z = zc(n - 2) + 0.25; q.moveTo(z - 0.38, 1.95); q.lineTo(z + 0.38, 1.95); q.lineTo(z + 0.38, 3.02); q.lineTo(z - 0.38, 3.02); }), 0.17); root.add(M(dk.translate(s > 0 ? W + 0.17 : -W, 0, 0), P.plum), M(B(0.012, 0.4, 0.2), P.glass, s * (W + 0.172), 2.62, zc(n - 2) + 0.25)); for (const e of [-1, 1]) root.add(M(B(0.11, 0.42, 0.012), P.glass, s * (W + 0.09), 2.62, zc(n - 2) + 0.25 + e * 0.383)); }
  }
  // roof: low arc, rainstrips, gas lamps and vents
  const ra = (x) => YT + 0.015 + 0.34 * (1 - (x / 1.34) ** 2), arcS = (w, t) => shp(q => { for (let k = 0; k <= 26; k++) { const x = -w + 2 * w * k / 26; k ? q.lineTo(x, ra(x)) : q.moveTo(x, ra(x)); } for (let k = 26; k >= 0; k--) { const x = -w + 2 * w * k / 26; q.lineTo(x, ra(x) - t); } });
  root.add(M(exZ(arcS(1.34, 0.03), L + 0.12, 4), P.roofC, 0, 0, -L / 2 - 0.06)); for (const s of [-1, 1]) { const rs = M(B(0.02, 0.028, L * 0.96), P.roofC, s * 0.86, ra(0.86) + 0.012, 0); root.add(rs); }
  for (let i = 0; i < n; i++) { const z = zc(i); root.add(M(lathe([[0.15, 0], [0.14, 0.05], [0.105, 0.08], [0.105, 0.17], [0.135, 0.185], [0.12, 0.225], [0, 0.24]], 18), P.iron, 0, ra(0) - 0.01, z + 0.12)); if (!isB(i)) for (const s of [-1, 1]) root.add(M(cz(0.055, 0.26, 12), P.roofC, s * 0.5, ra(0.5) + 0.05, z - 0.3)); } root.add(M(tube([[0.2, ra(0.2) + 0.02, L / 2 - 0.1], [0.2, ra(0.2) + 0.02, 0], [0.2, ra(0.2) + 0.02, -L / 2 + 0.1]], 0.014, 6, 6), P.iron));
  // ends, with steps and lamp irons
  const end = shp(q => { q.moveTo(-W, Y0); q.lineTo(W, Y0); q.lineTo(W, YT); for (let k = 0; k <= 16; k++) { const x = W - 2 * W * k / 16; q.lineTo(x, ra(x) - 0.03); } q.lineTo(-W, Y0); });
  for (const s of [-1, 1]) { root.add(M(exZ(end, 0.04), P.plum, 0, 0, s > 0 ? L / 2 - 0.02 : -L / 2 - 0.02)); for (const x of [-0.62, 0, 0.62]) root.add(M(B(0.045, 1.95, 0.02), P.plum, x, 2.2, s * (L / 2 + 0.03))); for (let k = 0; k < 4; k++) root.add(M(B(0.26, 0.02, 0.14), P.iron, 0.95, 1.4 + k * 0.42, s * (L / 2 + 0.08))); root.add(M(B(2.3, 0.27, 0.09), P.frame, 0, 1.03, s * (L / 2 + 0.01))); buffers(root, s * (L / 2 + 0.05), s, P.frame); drawgear(root, s * (L / 2 + 0.06), s); }
  // inside: partitions, seats, some passengers
  root.add(M(B(2.4, 0.03, L - 0.1), P.inside, 0, 1.2, 0)); for (let i = 0; i <= n; i++) root.add(M(B(2.42, 1.95, 0.03), P.inside, 0, 2.18, L / 2 - i * cw - (i ? 0 : 0.06) + (i === n ? 0.06 : 0)));
  const pas = []; for (let i = 0; i < n; i++) if (!isB(i)) { for (const e of [-1, 1]) root.add(M(B(2.3, 0.45, 0.5), P.inside, 0, 1.45, zc(i) + e * (cw / 2 - 0.3))); for (let k = 0; k < 2; k++) { const v = Math.abs(Math.sin(i * 7.3 + k * 3.1 + L + kind.length)); if (v > 0.35) pas.push([(v - 0.6) * 2.2, zc(i) + (k ? 1 : -1) * (cw / 2 - 0.42), v]); } }
  for (const [x, z, v] of pas) root.add(M(new THREE.CapsuleGeometry(0.19, 0.42, 3, 10), v > 0.7 ? P.cloth : P.cloth2, x, 1.95, z), M(new THREE.SphereGeometry(0.105, 10, 8), P.skin, x, 2.44, z), M(cy(0.11, v > 0.8 ? 0.2 : 0.125, 0.09, 12), P.cloth, x, 2.54, z)); if (brake) man(root, 0.7, zc(n - 1), 1.22, 0);
  root.add(M(cz(0.2, bogie ? 2.6 : 1.6, 20), P.iron, 0.45, 0.72, 0), M(cz(0.13, 1.2, 16), P.iron, -0.45, 0.72, 0.2), M(tube([[0, 0.66, L / 2 - 0.4], [0, 0.6, 0], [0, 0.66, -L / 2 + 0.4]], 0.02, 6, 6), P.iron), M(B(1.9, 0.12, L - 0.2), P.frame, 0, 1.03, 0));
  const wheels = [], ax = bogie ? [L / 2 - 1.75, L / 2 - 4.15, -L / 2 + 1.75, -L / 2 + 4.15] : [2.6, -2.6];
  for (const z of ax) { const w = wheelset(0.51, 10, P.timber); w.position.set(0, 0.51, z); root.add(w); wheels.push({ g: w, r: 0.51 }); for (const s of [-1, 1]) { const L5 = []; for (let k = 0; k < 6; k++) L5.push(B(0.085, 0.017, 1.35 - k * 0.2).translate(s * 0.98, 0.77 + k * 0.018, z)); L5.push(B(0.16, 0.24, 0.24).translate(s * 0.98, 0.52, z), B(0.02, 0.6, 0.07).translate(s * 0.93, 0.68, z - 0.2), B(0.02, 0.6, 0.07).translate(s * 0.93, 0.68, z + 0.2), B(0.02, 0.04, 0.5).translate(s * 0.93, 0.36, z)); for (const e of [-1, 1]) L5.push(B(0.05, 0.16, 0.05).translate(s * 0.98, 0.84, z + e * 0.66), B(0.08, 0.3, 0.07).translate(s * 0.72, 0.52, z + e * 0.6)); root.add(M(mergeGeometries(L5), P.iron)); } }
  if (bogie) for (const z of [L / 2 - 2.95, -L / 2 + 2.95]) for (const s of [-1, 1]) root.add(M(B(0.05, 0.22, 3.4), P.frame, s * 0.93, 0.74, z), M(B(1.7, 0.2, 0.4), P.frame, 0, 0.74, z));
  return { root, len: L + 1.02, pivot: bogie ? L / 2 - 2.95 : 2.6, wheels };
}

// ------------------------------------------------------------ goods wagons: planked bodies, strapping, axleguards, brake levers
const wagonPaint = {};
export function buildWagon(label, col, van = false) {
  const root = new THREE.Group(), L = 5.0, W = 1.18, y0 = 1.17, h = van ? 2.0 : 0.96, n = van ? 9 : 5, m = wagonPaint[col] || (wagonPaint[col] = paint(col, { roughness: 0.88, clearcoat: 0 }, { grime: 1.0, dust: 0.9 }));
  const pl = [], ir = []; for (const s of [-1, 1]) {
    for (let k = 0; k < n; k++) { const ph = h / n; pl.push(B(0.06, ph - 0.012, L).translate(s * (W - 0.03 - 0.004 * (k % 2)), y0 + (k + 0.5) * ph, 0), B(2 * W - 0.12, ph - 0.012, 0.06).translate(0, y0 + (k + 0.5) * ph, s * (L / 2 - 0.03 - 0.003 * (k % 2)))); }
    for (const z of [-2.44, -0.78, 0.78, 2.44]) ir.push(B(0.022, h, 0.075).translate(s * (W + 0.008), y0 + h / 2, z)); for (const z of [-0.45, 0.45]) ir.push(B(0.02, van ? 0.09 : h, van ? 0.9 : 0.05).translate(s * (W + 0.01), van ? y0 + 1.0 : y0 + h / 2, van ? 0 : z)); for (const x of [-0.6, 0.6]) ir.push(B(0.08, h, 0.03).translate(x, y0 + h / 2, s * (L / 2 + 0.012)));
    ir.push(B(0.10, 0.27, L + 0.06).translate(s * 0.98, 1.03, 0), B(0.03, 0.05, 2.3).rotateX(0.05).translate(s * 1.16, 0.62, 0.7)); buffers(root, s * (L / 2 + 0.03), s, P.iron); drawgear(root, s * (L / 2 + 0.03), s, false);
    for (const z of [1.35, -1.35]) { for (let k = 0; k < 5; k++) ir.push(B(0.08, 0.017, 0.98 - k * 0.17).translate(s * 0.98, 0.72 + k * 0.018, z)); ir.push(B(0.15, 0.22, 0.22).translate(s * 0.98, 0.48, z), B(0.02, 0.55, 0.07).translate(s * 0.94, 0.66, z - 0.17), B(0.02, 0.55, 0.07).translate(s * 0.94, 0.66, z + 0.17), B(0.08, 0.28, 0.07).translate(s * 0.72, 0.48, z - Math.sign(z) * 0.56)); }
    root.add(sideDecal(s, W + 0.0045, -2.4, 2.4, y0 + 0.05, y0 + h - 0.05, (g, X, Y, k) => { g.fillStyle = 'rgba(232,226,208,.9)'; g.textAlign = 'center'; g.textBaseline = 'middle'; const y = van ? y0 + 1.45 : y0 + 0.5; g.font = `bold ${(label.length > 6 ? 0.36 : 0.5) * k}px Georgia`; if (label === 'C R') { g.fillText('C', X(s * 1.55), Y(y)); g.fillText('R', X(-s * 1.55), Y(y)); } else g.fillText(label, X(0), Y(y)); g.font = `${0.11 * k}px Georgia`; g.fillText('8 TONS', X(s * 1.8), Y(y0 + 0.14)); g.fillText('Tare 5.2.0', X(-s * 1.8), Y(y0 + 0.14)); }, 120));
  }
  ir.push(B(1.9, 0.2, L).translate(0, 1.05, 0)); root.add(M(mergeGeometries(pl), m), M(mergeGeometries(ir), P.iron));
  if (van) { const ra = (x) => y0 + h + 0.30 * (1 - (x / 1.26) ** 2), s = shp(q => { for (let k = 0; k <= 18; k++) { const x = -1.26 + 2.52 * k / 18; k ? q.lineTo(x, ra(x)) : q.moveTo(x, ra(x)); } for (let k = 18; k >= 0; k--) { const x = -1.26 + 2.52 * k / 18; q.lineTo(x, ra(x) - 0.03); } }), e = shp(q => { q.moveTo(-W, y0 + h - 0.02); q.lineTo(W, y0 + h - 0.02); for (let k = 0; k <= 12; k++) { const x = W - 2 * W * k / 12; q.lineTo(x, ra(x) - 0.03); } }); root.add(M(exZ(s, L + 0.12, 4), P.roofC, 0, 0, -L / 2 - 0.06), M(exZ(e, 0.04), m, 0, 0, L / 2 - 0.05), M(exZ(e, 0.04), m, 0, 0, -L / 2 + 0.01)); }
  else { root.add(M(B(2 * W - 0.14, 0.4, L - 0.14), P.coal, 0, y0 + h - 0.42, 0)); lumps(root, -1.02, 1.02, -2.3, 2.3, y0 + h - 0.26, 0.40, 90); }
  const wheels = []; for (const z of [1.35, -1.35]) { const w = wheelset(0.47, 8, P.iron); w.position.set(0, 0.47, z); root.add(w); wheels.push({ g: w, r: 0.47 }); }
  return { root, len: 6.0, pivot: 1.35, wheels };
}
