// Light, atmosphere and the "camera": shader patches shared by every material, and the accumulation renderer.
import * as THREE from 'three';

// compass azimuth 255 (west-south-west), 38 degrees up: a clear afternoon in July
const AZ = 255 * Math.PI / 180, EL = 37.9 * Math.PI / 180;
export const SUN = new THREE.Vector3(Math.sin(AZ) * Math.cos(EL), Math.sin(EL), -Math.cos(AZ) * Math.cos(EL)).normalize();   // +x east, +z south
export const SUN0 = SUN.clone();
export const ATMO = { uHaze: { value: new THREE.Color(0.74, 0.86, 1.02) }, uGlow: { value: new THREE.Color(0.95, 0.86, 0.72) }, uSunD: { value: SUN }, uInside: { value: 0 } };

export function patchShaders(tun) {
  const C = THREE.ShaderChunk, G = (v) => v.toFixed(3), NT = tun.length;
  // no skylight reaches the inside of Colinton tunnel
  C.lights_fragment_end += `
  { const vec4 TP[${NT}] = vec4[${NT}](${tun.map(p => `vec4(${p.map(G).join(',')})`).join(',')}); vec3 wp = cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz; float dk = 0.0;
    if (distance(wp.xz, TP[${NT >> 1}].xz) < 90.0) for (int i = 0; i < ${NT - 1}; i++) { vec2 a = TP[i].xz, b = TP[i+1].xz - a; float t = clamp(dot(wp.xz - a, b)/dot(b, b), 0.0, 1.0); vec2 q = wp.xz - a - b*t; float y = wp.y - mix(TP[i].y, TP[i+1].y, t); if (dot(q, q) < 8.4 && y > -1.6 && y < 6.5) dk = max(dk, mix(TP[i].w, TP[i+1].w, t)); }
    reflectedLight.indirectDiffuse *= 1.0 - 0.955*dk; reflectedLight.indirectSpecular *= 1.0 - 0.99*dk; }`;
  // aerial perspective: exponential haze, thinner with height, warm towards the sun
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth; varying vec3 vFogW;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\n vFogDepth = length(mvPosition.xyz); vFogW = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;\n#endif';
  C.fog_pars_fragment = `#ifdef USE_FOG
    uniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogW; uniform float fogDensity;
    vec3 hazeAt(vec3 d) { float s = max(dot(d, vec3(${SUN.toArray().map(v => v.toFixed(5)).join(',')})), 0.0); return mix(fogColor, fogColor*vec3(1.55,1.34,1.08), pow(s, 5.0)); }
  #endif`;
  C.fog_fragment = `#ifdef USE_FOG
    { vec3 d = normalize(vFogW); float f = 1.0 - exp(-max(vFogDepth - 60.0, 0.0) * fogDensity); gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeAt(d), clamp(f, 0.0, 0.96)); }
  #endif`;
  // one sun, three nested shadow maps: fine close to the subject, broad over the landscape
  const src = C.lights_fragment_begin, a = src.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'), b = src.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
  C.lights_fragment_begin = src.slice(0, a) + `
  vec3 leafSun = vec3(0.0);
  #if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
    getDirectionalLightInfo( directionalLights[ 0 ], directLight );
    #if defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS == 3 )
    { float sh = 1.0;
      if (receiveShadow) {
        vec3 q0 = vDirectionalShadowCoord[0].xyz / vDirectionalShadowCoord[0].w, q1 = vDirectionalShadowCoord[1].xyz / vDirectionalShadowCoord[1].w, q2 = vDirectionalShadowCoord[2].xyz / vDirectionalShadowCoord[2].w;
        float e0 = max(abs(q0.x-0.5), abs(q0.y-0.5)), e1 = max(abs(q1.x-0.5), abs(q1.y-0.5)), e2 = max(abs(q2.x-0.5), abs(q2.y-0.5));
        float w0 = smoothstep(0.49, 0.42, e0), w1 = smoothstep(0.49, 0.42, e1), w2 = smoothstep(0.49, 0.44, e2);
        float s2 = w2 > 0.0 && w1 < 1.0 && w0 < 1.0 ? mix(1.0, getShadow(directionalShadowMap[2], directionalLightShadows[2].shadowMapSize, directionalLightShadows[2].shadowBias, directionalLightShadows[2].shadowRadius, vDirectionalShadowCoord[2]), w2) : 1.0;
        float s1 = w1 > 0.0 && w0 < 1.0 ? getShadow(directionalShadowMap[1], directionalLightShadows[1].shadowMapSize, directionalLightShadows[1].shadowBias, directionalLightShadows[1].shadowRadius, vDirectionalShadowCoord[1]) : 1.0;
        float s0 = w0 > 0.0 ? getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, directionalLightShadows[0].shadowBias, directionalLightShadows[0].shadowRadius, vDirectionalShadowCoord[0]) : 1.0;
        sh = mix(mix(s2, s1, w1), s0, w0);
      }
      directLight.color *= sh; }
    #endif
    leafSun = directLight.color * RECIPROCAL_PI;
    RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  #endif
  ` + src.slice(b);
}

// the photographed sky, turned so that its sun sits where our sun is
export function makeSky(hdr) {
  hdr.minFilter = THREE.LinearFilter; hdr.magFilter = THREE.LinearFilter; hdr.wrapS = THREE.RepeatWrapping;
  const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms: { t: { value: hdr }, uRot: { value: (0.599609 - 0.5) * 2 * Math.PI - Math.atan2(SUN.z, SUN.x) }, uHaze: ATMO.uHaze, uSunD: ATMO.uSunD, uK: { value: 1.75 } },
    vertexShader: 'varying vec3 d; void main() { d = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position * 100.0, 1.0); gl_Position = p; }',
    fragmentShader: `uniform sampler2D t; uniform float uRot, uK; uniform vec3 uHaze, uSunD; varying vec3 d;
      void main() { vec3 v = normalize(d); vec2 u = vec2((atan(v.z, v.x) + uRot) * 0.15915494 + 0.5, asin(clamp(max(v.y, 0.004), -1.0, 1.0)) * 0.31830989 + 0.5);
        ${hdr.userData?.packed ? 'vec3 e = texture2D(t, vec2(u.x, 1.0 - (1.0 - u.y)*2048.0/1032.0)).rgb; vec3 c = e*e*7.0*uK;' : 'vec3 c = min(texture2D(t, u).rgb, vec3(7.0)) * uK;'} float s = max(dot(v, uSunD), 0.0); vec3 h = mix(uHaze, uHaze*vec3(1.55,1.34,1.08), pow(s, 5.0));
        c = mix(c, h, smoothstep(0.16, 0.0, v.y) * 0.8); gl_FragColor = vec4(c, 1.0); }` });
  const s = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), m); s.frustumCulled = false; s.renderOrder = -10; return s;
}

export const skyTurn = () => (0.599609 - 0.5) * 2 * Math.PI - Math.atan2(SUN.z, SUN.x);
export class Sunlight {
  constructor(scene, size = 4096) {
    this.l = [55, 330, 2400].map((r, i) => {
      const L = new THREE.DirectionalLight(0xffecd0, i ? 0 : 8.2); L.castShadow = true; L.shadow.mapSize.set(size, size); L.shadow.autoUpdate = false; L.shadow.bias = [-0.00012, -0.0002, -0.0005][i]; L.shadow.normalBias = [0.05, 0.22, 1.5][i]; L.shadow.radius = [1.6, 1.3, 1.0][i];
      const c = L.shadow.camera; c.left = c.bottom = -r; c.right = c.top = r; c.near = 10; c.far = 6000; c.updateProjectionMatrix(); L.userData.r = r; scene.add(L, L.target); return L;
    });
    this.right = new THREE.Vector3(0, 1, 0).cross(SUN).normalize(); this.up = SUN.clone().cross(this.right); this.key = ['', '', ''];
  }
  turn() { this.right = new THREE.Vector3(0, 1, 0).cross(SUN).normalize(); this.up = SUN.clone().cross(this.right); this.key = ['', '', '']; }   // after the sun has moved
  // near map follows the train, middle map the view centre, wide map the ground ahead of the camera
  update(sub, near, mid, far, nearR = 55, midR = 330) {
    [near, mid, far].forEach((p, i) => {
      const L = this.l[i], r = i === 0 ? nearR : i === 1 ? midR : L.userData.r, q = 2 * r / L.shadow.mapSize.x * (i === 2 ? 128 : 1), a = Math.round(p.dot(this.right) / q) * q, b = Math.round(p.dot(this.up) / q) * q, c = Math.round(p.dot(SUN) / 50) * 50, k = `${a},${b},${r}`;
      if (i === 2 ? this.key[2] === k : sub > 0) return;
      this.key[i] = k; const cam = L.shadow.camera; if (cam.right !== r) { cam.left = cam.bottom = -r; cam.right = cam.top = r; cam.updateProjectionMatrix(); }
      L.target.position.set(0, 0, 0).addScaledVector(this.right, a).addScaledVector(this.up, b).addScaledVector(SUN, c); L.position.copy(L.target.position).addScaledVector(SUN, 3000); L.target.updateMatrixWorld(); L.updateMatrixWorld(); L.shadow.needsUpdate = true;
    });
  }
}

const VS = 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
export class Film {
  constructor(renderer, scene, camera, { samples = 4 } = {}) {
    Object.assign(this, { renderer, scene, camera }); this.samples = samples;
    this.q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.qs = new THREE.Scene(); this.qs.add(this.q); this.qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.q.frustumCulled = false;
    this.ao = new THREE.ShaderMaterial({ vertexShader: VS, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation,
      uniforms: { tC: { value: null }, tD: { value: null }, uP: { value: new THREE.Matrix4() }, uI: { value: new THREE.Matrix4() }, uR: { value: new THREE.Vector2() }, uW: { value: 1 }, uK: { value: 0 }, uAO: { value: 1 } },
      fragmentShader: `uniform sampler2D tC, tD; uniform mat4 uP, uI; uniform vec2 uR; uniform float uW, uK, uAO; varying vec2 u;
        vec3 vp(vec2 q) { vec4 p = uI * vec4(q*2.0-1.0, texture2D(tD, q).x*2.0-1.0, 1.0); return p.xyz/p.w; }
        float h(vec2 p) { return fract(52.9829189*fract(dot(p, vec2(0.06711056, 0.00583715)))); }
        void main() { vec3 c = texture2D(tC, u).rgb; float d = texture2D(tD, u).x, ao = 1.0;
          if (d < 1.0 && uAO > 0.0) { vec3 p = vp(u); float z = -p.z; vec2 e = 1.0/uR;
            vec3 l = p - vp(u - vec2(e.x,0.0)), r = vp(u + vec2(e.x,0.0)) - p, b = p - vp(u - vec2(0.0,e.y)), t = vp(u + vec2(0.0,e.y)) - p;
            vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t)); float o = 0.0, w = 0.0, a0 = 6.2831853*h(gl_FragCoord.xy + uK*17.3), j = h(gl_FragCoord.yx + uK*5.7 + 31.0);
            for (int i = 0; i < 14; i++) { float f = (float(i) + j)/14.0, R = i < 6 ? 0.9 : 6.0, a = a0 + float(i)*2.3999632; vec2 s = u + vec2(cos(a), sin(a)) * sqrt(f) * R * vec2(uP[0][0], uP[1][1]) * 0.5 / z;
              vec3 v = vp(s) - p; float L = length(v) + 1e-4; o += clamp(dot(n, v)/L - 0.06 - 0.0006*z/L, 0.0, 1.0) * smoothstep(R*1.6, R*0.3, L); w += 1.0; }
            ao = pow(clamp(1.0 - 1.75*o/w, 0.0, 1.0), 1.25); ao = mix(ao, 1.0, smoothstep(300.0, 1500.0, z)); }
          gl_FragColor = vec4(c * mix(1.0, ao, uAO) * uW, uW); }` });
    this.fin = new THREE.ShaderMaterial({ vertexShader: VS, depthTest: false, depthWrite: false, uniforms: { t: { value: null }, tO: { value: null }, uE: { value: 1 }, uO: { value: 0 }, uT: { value: 0 }, uFade: { value: 1 } },
      fragmentShader: `uniform sampler2D t, tO; uniform float uE, uO, uT, uFade; varying vec2 u;
        vec3 fit(vec3 v) { return (v*(v + 0.0245786) - 0.000090537)/(v*(0.983729*v + 0.4329510) + 0.238081); }
        float g(vec2 p) { return fract(sin(dot(p + fract(uT)*61.7, vec2(12.9898, 78.233)))*43758.5453); }
        void main() { vec3 c = texture2D(t, u).rgb; vec3 b = textureLod(t, u, 4.0).rgb*0.45 + textureLod(t, u, 5.5).rgb*0.33 + textureLod(t, u, 7.0).rgb*0.22; c = mix(c, b, 0.055); c *= uE;
          vec2 q = u - 0.5; c *= 1.0 - 0.42*dot(q, q);
          c = mat3(0.59719,0.07600,0.02840,0.35458,0.90834,0.13383,0.04823,0.01566,0.83777)*c; c = fit(c); c = clamp(mat3(1.60475,-0.10208,-0.00327,-0.53108,1.10813,-0.07276,-0.07367,-0.00605,1.07602)*c, 0.0, 1.0);
          float l = dot(c, vec3(0.2126,0.7152,0.0722)); c = mix(vec3(l), c, 1.02); c = mix(c, c*c*(3.0 - 2.0*c), 0.22); c *= mix(vec3(0.985,1.0,1.02), vec3(1.02,1.0,0.965), smoothstep(0.05, 0.6, l));   // a touch of warmth in the light, cool in the shade
          c = mix(c*12.92, 1.055*pow(max(c, 1e-5), vec3(1.0/2.4)) - 0.055, step(0.0031308, c)); c += (g(gl_FragCoord.xy) - 0.5)*0.016; c *= uFade;
          vec4 o = texture2D(tO, u); c = mix(c, o.a > 0.0 ? o.rgb : c, o.a*uO); gl_FragColor = vec4(c, 1.0); }` });
    this.overlay = document.createElement('canvas'); this.overlay.width = this.overlay.height = 4; this.tO = new THREE.CanvasTexture(this.overlay); this.tO.premultiplyAlpha = false; this.fin.uniforms.tO.value = this.tO; this.resize();
  }
  resize() {
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2()), w = s.x, h = s.y; [this.rt, this.acc].forEach(r => r && r.dispose());
    const D = new THREE.DepthTexture(w, h, THREE.FloatType); this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.samples, depthTexture: D });
    this.acc = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.w = w; this.h = h;
  }
  pass(m, target, clear) { const r = this.renderer; this.q.material = m; r.setRenderTarget(target); const ac = r.autoClear; r.autoClear = false; if (clear) { r.setClearColor(0, 0); r.clear(); } r.render(this.qs, this.qc); r.autoClear = ac; }
  // BT.709 limited-range planar 4:2:0, packed four bytes to a texel, top row first: 2.7 times less to move than RGBA
  yuv(buf) {
    const { w, h } = this, r = this.renderer, gl = r.getContext();
    if (!this.frt) { this.frt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false }); this.yrt = new THREE.WebGLRenderTarget(w / 4, h * 1.5, { depthBuffer: false });
      this.ym = new THREE.ShaderMaterial({ vertexShader: VS, depthTest: false, depthWrite: false, uniforms: { t: { value: null } }, fragmentShader: `uniform sampler2D t; const int W = ${w}, H = ${h};
        float Y(int x, int y) { return (16.0 + 219.0*dot(texelFetch(t, ivec2(x, H-1-y), 0).rgb, vec3(0.2126,0.7152,0.0722)))/255.0; }
        float C(int x, int y, bool v) { vec3 c = texture2D(t, vec2(float(2*x+1)/float(W), 1.0 - float(2*y+1)/float(H))).rgb; float l = dot(c, vec3(0.2126,0.7152,0.0722)); return (128.0 + 224.0*(v ? (c.r-l)/1.5748 : (c.b-l)/1.8556))/255.0; }
        void main() { ivec2 p = ivec2(gl_FragCoord.xy); if (p.y < H) { int x = p.x*4; gl_FragColor = vec4(Y(x,p.y), Y(x+1,p.y), Y(x+2,p.y), Y(x+3,p.y)); return; }
          int q = p.y - H; bool v = q >= H/4; if (v) q -= H/4; int b = p.x*4, y = q*2; if (b >= W/2) { b -= W/2; y++; } gl_FragColor = vec4(C(b,y,v), C(b+1,y,v), C(b+2,y,v), C(b+3,y,v)); }` }); }
    this.pass(this.fin, this.frt, false); this.ym.uniforms.t.value = this.frt.texture; this.pass(this.ym, this.yrt, false); gl.readPixels(0, 0, w / 4, h * 1.5, gl.RGBA, gl.UNSIGNED_BYTE, buf); r.setRenderTarget(null);
  }
  // draw() is called once per sub-frame to move the world; sub-frames give both anti-aliasing and a 180-degree shutter
  frame(N, draw, exposure, time) {
    const r = this.renderer, c = this.camera, U = this.ao.uniforms, H = (i, b) => { let f = 1, x = 0; while (i > 0) { f /= b; x += f * (i % b); i = Math.floor(i / b); } return x; };
    let mips = this.acc.texture; mips.generateMipmaps = false;
    for (let k = 0; k < N; k++) {
      draw(k, N); if (N > 1) c.setViewOffset(this.w, this.h, H(k + 1, 2) - 0.5, H(k + 1, 3) - 0.5, this.w, this.h); c.updateProjectionMatrix();
      r.setRenderTarget(this.rt); r.setClearColor(0, 1); r.clear(); r.render(this.scene, c);
      U.tC.value = this.rt.texture; U.tD.value = this.rt.depthTexture; U.uP.value.copy(c.projectionMatrix); U.uI.value.copy(c.projectionMatrixInverse); U.uR.value.set(this.w, this.h); U.uW.value = 1 / N; U.uK.value = k;
      if (k === N - 1) mips.generateMipmaps = true; this.pass(this.ao, this.acc, k === 0);
    }
    if (N > 1) c.clearViewOffset();
    const F = this.fin.uniforms; F.t.value = this.acc.texture; F.uE.value = exposure; F.uT.value = time; this.pass(this.fin, null, false); r.setRenderTarget(null);
  }
}
