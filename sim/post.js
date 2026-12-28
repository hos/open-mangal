// Screen-space finishing: dark edge lines on every crease and outline (like a CAD viewer), soft shading in corners
// and gaps (ambient occlusion), a glow around the things that really are hot or lit (bloom), and the final colour
// (tone mapping, a light grade, a soft vignette). The scene is drawn once; everything here is full-screen passes
// over its colour and depth, most of them on small buffers:
//   scene (MSAA, HDR)  →  AO at half size  →  bloom at 1/4, 1/8, 1/16 size  →  one composite pass to the screen.
import * as THREE from 'three';

const VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
// 1/z is affine across any flat surface in screen space, so differences of it vanish on a face and jump on
// creases and outlines.
const IZ = /* glsl */ `
uniform sampler2D tDepth;
uniform float near, far;
float iz(vec2 uv) { float d = texture2D(tDepth, uv).x; return (far - d * (far - near)) / (near * far); }`;

// ---- ambient occlusion, half size. r = light left (1 = open), g/b = this pixel's distance, so the composite can
// blend the four nearest AO pixels without smearing shade across an outline.
const AO_FRAG = /* glsl */ `
${IZ}
uniform vec2 px;            // one full-size pixel in uv
uniform float tanPx;        // view-ray slope covered by one full-size pixel
uniform float aoR;
varying vec2 vUv;
void main() {
  float d0 = texture2D(tDepth, vUv).x;
  if (d0 >= 1.0) { gl_FragColor = vec4(1.0); return; }
  float w = iz(vUv), z = 1.0 / w;
  float rp = clamp(aoR / (z * tanPx), 2.0, 40.0);
  // the sample ring is turned a quarter step per pixel of a 2×2 block; the composite averages exactly such a
  // block, so the picture gets 4× the samples and no grain
  vec2 ip = mod(floor(gl_FragCoord.xy), 2.0);
  float q = ip.x + 2.0 * ip.y;
  float rot = q * 0.7853982, jit = (q + 0.5) * 0.25;
  float occ = 0.0;
  // samples come in opposite pairs: on any flat face the two cancel exactly, so only real corners darken;
  // a sample far in front (another object) is ignored, so nothing gets a dark halo
  for (int i = 0; i < AO_N; i++) {
    float a = float(i) * 2.39996 + rot, r = sqrt((float(i) + jit) / float(AO_N)) * rp;
    vec2 o = vec2(cos(a), sin(a)) * r * px;
    float d1 = (iz(vUv + o) - w) * z * z, d2 = (iz(vUv - o) - w) * z * z;
    float s1 = d1 > 3.0 * aoR ? 0.0 : clamp(d1 / aoR, -1.0, 1.0);
    float s2 = d2 > 3.0 * aoR ? 0.0 : clamp(d2 / aoR, -1.0, 1.0);
    occ += max(s1 + s2, 0.0);
  }
  float v = clamp(z / far, 0.0, 1.0) * 65535.0;
  gl_FragColor = vec4(1.0 - clamp(occ / float(AO_N), 0.0, 1.0), floor(v / 256.0) / 255.0, mod(v, 256.0) / 255.0, 1.0);
}`;

// ---- bloom. Only what is brighter than a lit white surface gets through: glowing coals, flames, sparks, lamps.
const PRE_FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform vec2 px;            // one full-size pixel in uv
uniform float thr, knee;
varying vec2 vUv;
vec4 tap(vec2 o) {
  vec3 c = min(texture2D(tColor, vUv + o * px).rgb, vec3(24.0));
  float m = max(c.r, max(c.g, c.b));
  c *= smoothstep(thr, thr + knee, m);
  return vec4(c, 1.0) / (1.0 + m);   // weighted so that one very bright pixel does not flicker as it moves
}
void main() {
  vec4 s = tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0));
  gl_FragColor = vec4(s.rgb / max(s.a, 1e-4), 1.0);
}`;
const DOWN_FRAG = /* glsl */ `
uniform sampler2D tA;
uniform vec2 h;             // one texel of tA
varying vec2 vUv;
void main() {
  vec3 s = texture2D(tA, vUv).rgb * 4.0 + texture2D(tA, vUv + h).rgb + texture2D(tA, vUv - h).rgb
    + texture2D(tA, vUv + vec2(h.x, -h.y)).rgb + texture2D(tA, vUv - vec2(h.x, -h.y)).rgb;
  gl_FragColor = vec4(s / 8.0, 1.0);
}`;
const UP_FRAG = /* glsl */ `
uniform sampler2D tA, tB;   // tA: the smaller, already blurred level; tB: this level
uniform vec2 h;             // half a texel of tA
varying vec2 vUv;
void main() {
  vec3 s = texture2D(tA, vUv + vec2(-2.0 * h.x, 0.0)).rgb + texture2D(tA, vUv + vec2(2.0 * h.x, 0.0)).rgb
    + texture2D(tA, vUv + vec2(0.0, 2.0 * h.y)).rgb + texture2D(tA, vUv + vec2(0.0, -2.0 * h.y)).rgb
    + 2.0 * (texture2D(tA, vUv + h).rgb + texture2D(tA, vUv - h).rgb + texture2D(tA, vUv + vec2(h.x, -h.y)).rgb + texture2D(tA, vUv - vec2(h.x, -h.y)).rgb);
  gl_FragColor = vec4(mix(texture2D(tB, vUv).rgb, s / 12.0, 0.55), 1.0);
}`;

// ---- composite
const FRAG = /* glsl */ `
${IZ}
uniform sampler2D tColor, tAO, tBloom;
uniform vec2 px;            // one pixel in uv
uniform float tanPx;
uniform float edgeK, aoK, bloomK, vigK, sat;
uniform vec3 ink;           // colour the edge lines pull towards
uniform vec3 bgTop;         // backdrop high above the horizon (it is the clear colour at the horizon)
uniform vec2 elev;          // world-space slope of the view ray = elev.x + elev.y * ndc.y
varying vec2 vUv;
float aoTap(vec2 o, float z, inout float wsum) {
  vec4 t = texture2D(tAO, vUv + o * px);
  float zt = (t.g * 255.0 * 256.0 + t.b * 255.0) / 65535.0 * far;
  float k = 1.0 / (1.0 + pow(abs(zt - z) / (0.02 * z + 0.004), 2.0) * 8.0);
  wsum += k; return t.r * k;
}
void main() {
  vec3 col = texture2D(tColor, vUv).rgb;
  float d0 = texture2D(tDepth, vUv).x;
  if (d0 < 1.0) {
    float w = iz(vUv), z = 1.0 / w;
    // edges: second difference of 1/z, made relative so a crease reads the same near and far
    float wl = iz(vUv - vec2(px.x, 0.0)), wr = iz(vUv + vec2(px.x, 0.0));
    float wd = iz(vUv - vec2(0.0, px.y)), wu = iz(vUv + vec2(0.0, px.y));
    float rel = (abs(wl + wr - 2.0 * w) + abs(wd + wu - 2.0 * w)) / (w * tanPx);
    float e = smoothstep(0.35, 1.4, rel) * smoothstep(14.0, 4.0, z);
    // the four AO pixels around this one, each counted by how close its surface is to ours
    float ws = 0.0;
    float ao = aoTap(vec2(-1.0, -1.0), z, ws) + aoTap(vec2(1.0, -1.0), z, ws) + aoTap(vec2(-1.0, 1.0), z, ws) + aoTap(vec2(1.0, 1.0), z, ws);
    // far away the depth buffer is too coarse to tell a corner from rounding error: let the shade go
    ao = 1.0 - aoK * smoothstep(20.0, 11.0, z) * (1.0 - ao / ws);
    // corners shade slightly cool rather than plain grey, the way skylight fills them
    col *= mix(vec3(0.86, 0.9, 1.0), vec3(1.0), ao) * ao;
    col *= mix(vec3(1.0), ink, edgeK * e);
  } else {
    float el = elev.x + elev.y * (vUv.y * 2.0 - 1.0);
    col = mix(col, bgTop, smoothstep(0.0, 0.55, el));
  }
  vec3 bl = texture2D(tBloom, vUv).rgb; bl.g += bl.r * 0.16; // deep red glow reads pink over light steel: lean it to orange
  col += bl * bloomK;
  #ifdef TONE_MAPPING
  col = toneMapping(col);
  #endif
  // grade: a little more colour, and the frame falls off softly towards its corners
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, sat);
  vec2 v = vUv - 0.5;
  col *= 1.0 - vigK * smoothstep(0.25, 0.95, dot(v, v) * 2.0);
  gl_FragColor = linearToOutputTexel(vec4(max(col, 0.0), 1.0));
  // half a step of noise hides banding in the smooth backdrop
  gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
}`;

export function makePost(renderer, { msaa = 4, aoSamples = 8 } = {}) {
  const depth = new THREE.DepthTexture(1, 1, THREE.FloatType);
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: msaa, depthBuffer: true });
  rt.depthTexture = depth;
  const small = (o) => new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, stencilBuffer: false, generateMipmaps: false, ...o });
  const aoRT = small({ type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const hdr = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const d4 = small(hdr), d8 = small(hdr), d16 = small(hdr), u8 = small(hdr), u4 = small(hdr);
  const pass = (frag, uniforms, defines = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, defines, depthTest: false, depthWrite: false, toneMapped: false });
  const camU = { tDepth: { value: depth }, near: { value: 0.1 }, far: { value: 100 }, tanPx: { value: 0.001 }, px: { value: new THREE.Vector2() } };
  const aoMat = pass(AO_FRAG, { tDepth: camU.tDepth, near: camU.near, far: camU.far, tanPx: camU.tanPx, px: camU.px, aoR: { value: 0.055 } }, { AO_N: aoSamples });
  const preMat = pass(PRE_FRAG, { tColor: { value: rt.texture }, px: camU.px, thr: { value: 1.2 }, knee: { value: 0.9 } });
  const downMat = pass(DOWN_FRAG, { tA: { value: null }, h: { value: new THREE.Vector2() } });
  const upMat = pass(UP_FRAG, { tA: { value: null }, tB: { value: null }, h: { value: new THREE.Vector2() } });
  const mat = pass(FRAG, {
    ...camU, tColor: { value: rt.texture }, tAO: { value: aoRT.texture }, tBloom: { value: u4.texture },
    edgeK: { value: 0.5 }, aoK: { value: 0.62 }, bloomK: { value: 0.2 }, vigK: { value: 0.1 }, sat: { value: 1.06 },
    ink: { value: new THREE.Color(0.2, 0.24, 0.3) }, bgTop: { value: new THREE.Color(0xd3dae1) }, elev: { value: new THREE.Vector2() },
  });
  mat.toneMapped = true;
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false;
  const qScene = new THREE.Scene(); qScene.add(quad); qScene.matrixWorldAutoUpdate = false;
  const qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const sz = new THREE.Vector2();
  function setSize(w, h) {
    const r = renderer.getPixelRatio(), W = Math.max(1, Math.floor(w * r)), H = Math.max(1, Math.floor(h * r));
    rt.setSize(W, H); camU.px.value.set(1 / W, 1 / H);
    const s = (t, k) => t.setSize(Math.max(1, Math.ceil(W / k)), Math.max(1, Math.ceil(H / k)));
    s(aoRT, 2); s(d4, 4); s(u4, 4); s(d8, 8); s(u8, 8); s(d16, 16);
  }
  function draw(m, target) { quad.material = m; renderer.setRenderTarget(target); renderer.render(qScene, qCam); }
  renderer.getSize(sz); setSize(sz.x, sz.y);
  return {
    uniforms: mat.uniforms, setSize, mat, rt, bloom: preMat.uniforms,
    render(scene, camera) {
      const P = camera.projectionMatrix.elements, M = camera.matrixWorld.elements;
      camU.near.value = camera.near; camU.far.value = camera.far;
      // projectionMatrix[5] = 2·near / (top − bottom) of the visible window, view offset included
      camU.tanPx.value = 2 / (P[5] * rt.height);
      mat.uniforms.elev.value.set(M[5] * P[9] / P[5] - M[9], M[5] / P[5]);
      renderer.setRenderTarget(rt); renderer.render(scene, camera);
      draw(aoMat, aoRT);
      draw(preMat, d4);
      downMat.uniforms.tA.value = d4.texture; downMat.uniforms.h.value.set(1 / d4.width, 1 / d4.height); draw(downMat, d8);
      downMat.uniforms.tA.value = d8.texture; downMat.uniforms.h.value.set(1 / d8.width, 1 / d8.height); draw(downMat, d16);
      upMat.uniforms.tA.value = d16.texture; upMat.uniforms.tB.value = d8.texture; upMat.uniforms.h.value.set(0.5 / d16.width, 0.5 / d16.height); draw(upMat, u8);
      upMat.uniforms.tA.value = u8.texture; upMat.uniforms.tB.value = d4.texture; upMat.uniforms.h.value.set(0.5 / u8.width, 0.5 / u8.height); draw(upMat, u4);
      draw(mat, null);
    },
  };
}
