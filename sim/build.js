// Procedural 3D model of the line. Units: metres. X along the line, Y up, Z depth (+Z = operator front).
// Every visible piece is tagged with userData.part (an id from parts.js) so it can be clicked.
// Small pieces of one part that share a material are merged into one mesh to keep draw calls low on phones.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { VAR, RACK_N, hasPress, pressTanks } from './variants.js?v=tank2';

export const DIM = {
  depthF: 0.45, depthR: -0.55,      // body front / rear z
  bedY: 0.86,                       // top of coal bed
  rimY: 0.97,                       // firebox rim on all four sides: 110 mm over the coal top (deep1)
  hMin: 0.125, hMax: 0.25,          // skewer axis over the coal top: lowest = just over the rim, highest = lift top
  baseTop: 0.78,                    // top of lower cabinet
  wM: 0.8, wG: 0.36, wP: 0.36, wC: 0.3,
  slotDX: [-0.12, -0.04, 0.04, 0.12],
  skFront: 0.33, skRear: -0.29,     // skewer z span (handle .. tip)
  wheelZ: 0.31, notchZ: -0.17,
  railY: 1.62, forkRestY: 1.46,
  hoodY: 1.9, collarZ: -0.25,      // hood face height; the 14" exhaust collar's z on the hood top
  magTopY: 1.33,                    // fridge top: just under the robot's carry height, so no air sits idle above it
  passY: [0.96, 1.12],
  // magazine racks: chain loop centre x (module-local), loop centre y, half straight, sprocket radius,
  // cradles per rack, how far the skewer hangs below its chain pivot
  // n is set from the rack version at build time (variants.js)
  rack: { lx: [-0.19, 0.19], yc: 0.825, hh: 0.36, r: 0.14, n: 42, drop: 0.03 },
  // snake version: top run (pick point) at yR, top turns at yT, bottom turns at yB, wheel radius r, x of the 4 vertical runs
  snake: { yR: 1.325, yT: 1.21, yB: 0.34, r: 0.045, run: [-0.135, -0.045, 0.045, 0.135] },
};

// The rack's chain path for the current version, relative to the chamber's centre x: the big loop round two wheels, or
// the snake that goes down and up the chamber twice round small wheels and comes back along the top. Arcs marked top
// sit on stub axles (a hanging skewer passes over them). s = distance along the chain from the pick point, clockwise.
const RPATH = {};
export function rackPath(kind = VAR.rack) {
  if (RPATH[kind]) return RPATH[kind];
  const segs = [];
  const L = (x0, y0, x1, y1) => segs.push({ x0, y0, x1, y1, len: Math.hypot(x1 - x0, y1 - y0) });
  const A = (cx, cy, r, a0, a1, top = false) => segs.push({ cx, cy, r, a0, d: Math.sign(a1 - a0), len: Math.abs(a1 - a0) * r, top });
  if (kind === 'snake') {
    const { yR, yT, yB, r, run } = DIM.snake, xc = run[3] - r;
    L(0, yR, xc, yR); A(xc, yR - r, r, PI / 2, 0, true);
    L(run[3], yR - r, run[3], yB); A(run[3] - r, yB, r, 0, -PI);
    L(run[2], yB, run[2], yT); A(run[2] - r, yT, r, 0, PI, true);
    L(run[1], yT, run[1], yB); A(run[1] - r, yB, r, 0, -PI);
    L(run[0], yB, run[0], yR - r); A(run[0] + r, yR - r, r, PI, PI / 2, true);
    L(-xc, yR, 0, yR);
  } else {
    const { yc, hh, r } = DIM.rack;
    A(0, yc + hh, r, PI / 2, 0); L(r, yc + hh, r, yc - hh); A(0, yc - hh, r, 0, -PI); L(-r, yc - hh, -r, yc + hh); A(0, yc + hh, r, PI, PI / 2);
  }
  return (RPATH[kind] = { segs, P: segs.reduce((a, g) => a + g.len, 0) });
}
// point on a rack's chain, s = distance along it clockwise from the pick point at the top
export function rackPt(lx, s) {
  const { segs, P } = rackPath();
  s = ((s % P) + P) % P;
  for (let i = 0; i < segs.length; i++) {
    const g = segs[i];
    if (s <= g.len || i === segs.length - 1) {
      if (g.r !== undefined) { const a = g.a0 + g.d * s / g.r; return { x: lx + g.cx + g.r * Math.cos(a), y: g.cy + g.r * Math.sin(a) }; }
      const k = g.len ? Math.min(1, s / g.len) : 0; return { x: lx + g.x0 + (g.x1 - g.x0) * k, y: g.y0 + (g.y1 - g.y0) * k };
    }
    s -= g.len;
  }
}

const PI = Math.PI;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// seeded random: the machine looks the same on every load
let seed = 12345;
function rnd() { seed = (seed + 0x6d2b79f5) | 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
const rr = (a, b) => a + (b - a) * rnd();
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
// position hash (same value for duplicated vertices, so displaced meshes stay closed)
function hash3(x, y, z) { const s = Math.sin(Math.round(x * 1e5) * 12.9898 + Math.round(y * 1e5) * 78.233 + Math.round(z * 1e5) * 37.719) * 43758.5453; return s - Math.floor(s); }
function makeNoise(freq) {
  const w = [];
  for (let i = 0; i < 4; i++) w.push({ d: V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), f: freq * (1 + i * 0.9), ph: rnd() * 6.283, a: 1 / (1 + i) });
  return (x, y, z) => { let s = 0; for (const k of w) s += k.a * Math.sin((k.d.x * x + k.d.y * y + k.d.z * z) * k.f + k.ph); return s / 2.08; };
}

// ---------- textures (procedural, drawn once) ----------
const TX = {};
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function makeTextures() {
  if (TX.brushed) return;
  const R = Math.random;
  // brushed stainless: fine grain along one direction. The colour map barely varies; the roughness map varies a lot,
  // so a reflection breaks up into streaks along the grain the way it does on real brushed sheet.
  const brushed = (lo, hi, base, a) => (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 7000; i++) { const v = lo + Math.floor(R() * (hi - lo)); g.fillStyle = `rgba(${v},${v},${v},${a})`; const x = R() * w, y = R() * h, l = 50 + R() * 260; g.fillRect(x, y, l, 1); g.fillRect(x - w, y, l, 1); }
  };
  TX.brushed = canvasTex(512, 512, brushed(222, 255, '#f0f0f0', 0.3));
  TX.brushedR = canvasTex(512, 512, brushed(95, 255, '#c8c8c8', 0.4), false);
  TX.brushed.anisotropy = TX.brushedR.anisotropy = 8;
  // burning charcoal: lumps packed together (cells), glowing brightest in the gaps between them and on the faces
  // of the hottest lumps, with ash settling on the cooler tops. One cell pattern gives both the glow (TX.ember,
  // emissive) and the surface (TX.coal), so the ash sits exactly where the glow is weakest. Both tile.
  {
    const N = 256, G = 9, pts = [], c01 = (v) => clamp(v, 0, 1);
    for (let i = 0; i < G * G; i++) pts.push([(i % G + 0.05 + R() * 0.9) / G, (Math.floor(i / G) + 0.05 + R() * 0.9) / G, Math.pow(R(), 0.8), R()]);
    const ph = Array.from({ length: 8 }, () => R() * 6.283);
    const lowf = (u, v) => 0.5 + 0.2 * Math.sin(6.283 * (u + 2 * v) + ph[0]) + 0.2 * Math.sin(6.283 * (2 * u - v) + ph[1]) + 0.1 * Math.sin(6.283 * (3 * u + 3 * v) + ph[2]);
    const em = new Uint8ClampedArray(N * N * 4), al = new Uint8ClampedArray(N * N * 4);
    const ramp = (h) => (h < 0.5 ? [16 + 440 * h, 2 + 116 * h, 1 + 14 * h] : [236 + 38 * (h - 0.5), 60 + 330 * (h - 0.5), 8 + 200 * (h - 0.5)]);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N; let f1 = 9, f2 = 9, c = null;
      const cx = Math.floor(u * G), cy = Math.floor(v * G);
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
        const ix = (cx + i + 2 * G) % G, iy = (cy + j + 2 * G) % G, p = pts[iy * G + ix];
        let dx = Math.abs(p[0] - u), dy = Math.abs(p[1] - v); if (dx > 0.5) dx = 1 - dx; if (dy > 0.5) dy = 1 - dy;
        const d = Math.hypot(dx, dy) * G; if (d < f1) { f2 = f1; f1 = d; c = p; } else if (d < f2) f2 = d;
      }
      const gap = Math.exp(-(f2 - f1) * 9), sp = R(), lf = lowf(u, v), hot = c01((lf - 0.28) * 2.2);
      // the fire is patchy: whole regions run hot (gaps and lump faces glow) while others have gone grey and dull
      const heat = c01(gap * (0.12 + 0.95 * hot) + c[2] * c[2] * c[2] * hot * (0.55 + 0.3 * sp) + 0.05 * hot - 0.03);
      const k = (y * N + x) * 4, e = ramp(heat);
      em[k] = e[0]; em[k + 1] = e[1]; em[k + 2] = e[2]; em[k + 3] = 255;
      // surface: charcoal black, ash grey on the tops of the cooler lumps, dark in the gaps
      const ash = c01((1 - c[2]) * 1.5 - 0.25 + 0.5 * (1 - hot)) * c01((f2 - f1) * 3), g0 = 30 + 135 * ash * (0.7 + 0.3 * sp) + 22 * sp;
      const gv = g0 * (0.45 + 0.55 * c01((f2 - f1) * 4));
      al[k] = gv; al[k + 1] = gv - 2; al[k + 2] = gv - 5; al[k + 3] = 255;
    }
    TX.ember = canvasTex(N, N, (g) => g.putImageData(new ImageData(em, N, N), 0, 0));
    TX.coal = canvasTex(N, N, (g) => g.putImageData(new ImageData(al, N, N), 0, 0));
    // slow smooth noise the glow breathes with (two independent channels, tiling)
    const F = 64, fl = new Uint8ClampedArray(F * F * 4), fp = Array.from({ length: 12 }, () => R() * 6.283);
    for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
      const u = x / F * 6.283, v = y / F * 6.283, k = (y * F + x) * 4;
      fl[k] = 127 + 50 * Math.sin(u + 2 * v + fp[0]) + 45 * Math.sin(3 * u - v + fp[1]) + 32 * Math.sin(2 * u + 3 * v + fp[2]);
      fl[k + 1] = 127 + 50 * Math.sin(2 * u - v + fp[3]) + 45 * Math.sin(u + 3 * v + fp[4]) + 32 * Math.sin(3 * u + 2 * v + fp[5]);
      fl[k + 2] = 127; fl[k + 3] = 255;
    }
    TX.flick = canvasTex(F, F, (g) => g.putImageData(new ImageData(fl, F, F), 0, 0), false);
  }
  // charcoal cubes stacked in the cartridge
  TX.cubes = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#0d0c0b'; g.fillRect(0, 0, w, h);
    const s = 16;
    for (let y = 0; y < h; y += s) for (let x = (y / s) % 2 ? -s / 2 : 0; x < w; x += s) { const v = 26 + Math.floor(R() * 26); g.fillStyle = `rgb(${v},${v},${v + 2})`; g.fillRect(x + 1, y + 1, s - 2, s - 2); g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(x + 1, y + 1, s - 2, 2); }
  });
  // single-start thread: stripe slanted once around the circumference per tile
  const thread = (g, w, h) => {
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const t = (y / h + x / w) % 1; const v = Math.floor(110 + 145 * Math.pow(0.5 + 0.5 * Math.cos(t * 6.283), 0.6)); const i = (y * w + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
    g.putImageData(img, 0, 0);
  };
  TX.thread = canvasTex(32, 32, thread);
  TX.threadB = canvasTex(32, 32, thread, false);
  // louvre vent slots
  TX.vent = canvasTex(64, 64, (g, w, h) => { g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, w, h); for (let y = 4; y < h; y += 8) { g.fillStyle = '#2a2c30'; g.fillRect(6, y, w - 12, 3); g.fillStyle = '#ffffff'; g.fillRect(6, y + 3, w - 12, 1); } });
  // baffle grease filter
  TX.filter = canvasTex(64, 64, (g, w, h) => { for (let x = 0; x < w; x += 8) { const gr = g.createLinearGradient(x, 0, x + 8, 0); gr.addColorStop(0, '#5d6268'); gr.addColorStop(0.5, '#e6e9ec'); gr.addColorStop(1, '#5d6268'); g.fillStyle = gr; g.fillRect(x, 0, 8, h); } });
  // cable chain links
  TX.chain = canvasTex(64, 32, (g, w, h) => { g.fillStyle = '#111'; g.fillRect(0, 0, w, h); for (let x = 0; x < w; x += 16) { g.fillStyle = '#2b2b2b'; g.fillRect(x + 1, 3, 14, h - 6); g.fillStyle = '#444'; g.beginPath(); g.arc(x + 4, h / 2, 2.5, 0, 6.3); g.arc(x + 12, h / 2, 2.5, 0, 6.3); g.fill(); } });
  // gear rack teeth
  TX.rack = canvasTex(16, 16, (g, w, h) => { g.fillStyle = '#4a4e53'; g.fillRect(0, 0, w, h); g.fillStyle = '#b9bec4'; g.fillRect(3, 0, 8, h); g.fillStyle = '#e8ecef'; g.fillRect(5, 0, 2, h); });
  // touch screen: the operator dashboard
  TX.screen = canvasTex(512, 320, (g, w, h) => {
    g.fillStyle = '#0e1726'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1b2a44'; g.fillRect(0, 0, w, 44);
    g.fillStyle = '#ff8a3d'; g.font = 'bold 26px sans-serif'; g.fillText('OPEN MANGAL', 16, 31);
    g.fillStyle = '#9fb3c8'; g.font = '20px sans-serif'; g.fillText('12:40   ● running', 330, 30);
    for (let i = 0; i < 4; i++) {
      const x = 16 + i * 122; g.fillStyle = '#16243a'; g.fillRect(x, 60, 110, 150);
      g.fillStyle = '#cfe0f2'; g.font = 'bold 20px sans-serif'; g.fillText('G' + (i + 1), x + 10, 88);
      g.fillStyle = '#ff7a2a'; g.font = 'bold 30px sans-serif'; g.fillText(650 - i * 4 + '°', x + 10, 130);
      for (let k = 0; k < 4; k++) { g.fillStyle = ['#3ecf6e', '#ffc23a', '#3ecf6e', '#5a6b80'][(k + i) % 4]; g.fillRect(x + 10 + k * 24, 160, 18, 34); }
    }
    g.fillStyle = '#cfe0f2'; g.font = '20px sans-serif'; g.fillText('Orders:  #001 ready   #002 cooking 6:30', 16, 250);
    g.fillStyle = '#c0501d'; g.fillRect(16, 270, 150, 36); g.fillStyle = '#fff'; g.font = 'bold 18px sans-serif'; g.fillText('NEW ORDER', 36, 295);
  });
}

// ---------- materials ----------
// Glass: the pane itself stays almost invisible, but what it reflects (the studio lights, the sky) is drawn at full
// strength, and it turns more mirror-like at a glancing angle. Without this a 13 % opaque pane also shows only
// 13 % of its reflections and reads as nothing at all.
function glassCompile(sh) {
  sh.fragmentShader = sh.fragmentShader.replace('#include <premultiplied_alpha_fragment>', `
  {
    vec3 gSpec = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
    float gFr = pow(1.0 - saturate(dot(normalize(vViewPosition), normal)), 4.0);
    float gA = saturate(gl_FragColor.a + 0.3 * gFr);
    gl_FragColor.rgb = (gl_FragColor.rgb - gSpec) * gA + gSpec * (1.0 + 2.0 * gFr);
    gl_FragColor.a = saturate(gA + dot(gSpec, vec3(0.3333)) * 0.6);
  }`);
}
const glassKey = () => 'glassy';
function glassy(mat) { mat.premultipliedAlpha = true; mat.userData.glassy = true; mat.onBeforeCompile = glassCompile; mat.customProgramCacheKey = glassKey; return mat; }
// Burning coal: the glow breathes. Two layers of slow noise drift across each other, so patches of the bed
// brighten and fade on their own instead of the whole bed pulsing together. HOT.uT is real seconds (main.js).
// the exhaust collar for a line of nG grills: the smallest standard size whose air speed at our required airflow
// (375 CFM per grill) stays at or under 7.5 m/s, so the velocity pressure the airflow switch reads is ~0.09–0.13" WC
// Exhaust collars: round, welded into the flat top of ONE 360 mm hood segment, so 12" (305 mm) is the biggest that fits
// between the bolted joints. Sized so the air we require (375 CFM per grill) moves at ≤ 10 m/s (~2,000 fpm, a usual
// grease-duct speed): 10" for 2 grills, 12" for 4; a longer line gets more 12" collars (8 grills: 2 × 12", over grills
// 2 and 6). Each collar has its own airflow switch, set to trip at ~2/3 of the required airflow (never below 0.05" WC).
export function collarSize(nG) {
  const q = 375 * nG / 2118.88, A = (i) => Math.PI * (i * 0.0127) ** 2, V = 10;
  const n = Math.max(1, Math.ceil(q / (V * A(12)) - 1e-9)), qc = q / n;
  let inch = 12;
  for (const i of [8, 10, 12]) if (qc / A(i) <= V) { inch = i; break; }
  const r = inch * 0.0127, gi = [];
  for (let c = 0; c < n; c++) { const a = Math.floor(c * nG / n), b = Math.floor((c + 1) * nG / n); gi.push(a + Math.floor((b - a - 1) / 2)); }
  const pvReq = 0.5 * 1.2 * (qc / A(inch)) ** 2 / 249.1, open = Math.max(0.05, Math.round(42 * pvReq) / 100);
  return { inch, r, n, gi, z: Math.min(DIM.collarZ, -(r + 0.035)), pvReq, open, close: Math.round(open * 100 + 2) / 100 };
}
export const HOT = { uT: { value: 0 }, uFlick: { value: null } };
function emberCompile(sh) {
  sh.uniforms.uT = HOT.uT; sh.uniforms.uFlick = HOT.uFlick;
  sh.fragmentShader = 'uniform float uT;\nuniform sampler2D uFlick;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  #ifdef USE_EMISSIVEMAP
  {
    float fa = texture2D(uFlick, vEmissiveMapUv * 0.23 + uT * vec2(0.021, 0.013)).r;
    float fb = texture2D(uFlick, vEmissiveMapUv * 0.37 - uT * vec2(0.017, 0.026)).g;
    float fc = texture2D(uFlick, vEmissiveMapUv * 1.3 + uT * vec2(-0.09, 0.07)).r;
    totalEmissiveRadiance *= 0.6 + 1.2 * fa * fb + 0.25 * fc;
  }
  #endif`);
}
const emberKey = () => 'ember';
function embery(mat) { mat.onBeforeCompile = emberCompile; mat.customProgramCacheKey = emberKey; return mat; }
const M = {}; // shared base materials (cloned per mesh for highlight)
function baseMats() {
  makeTextures();
  HOT.uFlick.value = TX.flick;
  const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.1, ...o });
  const brushed = { map: TX.brushed, roughnessMap: TX.brushedR };
  Object.assign(M, {
    steel: std(0xc9ced3, { metalness: 0.9, roughness: 0.46, ...brushed }),        // brushed stainless
    steelDark: std(0x858c93, { metalness: 0.88, roughness: 0.5, ...brushed }),
    heat: std(0x6e6157, { metalness: 0.6, roughness: 0.55 }),                    // 310S, darkened by heat
    iron: std(0x33302d, { metalness: 0.45, roughness: 0.75 }),                   // cast iron
    motor: std(0x1c1e22, { metalness: 0.4, roughness: 0.42 }),                   // black stepper body
    motorCap: std(0xc4c9cf, { metalness: 0.85, roughness: 0.28 }),               // machined aluminium caps
    brass: std(0xc99b3c, { metalness: 0.85, roughness: 0.3 }),
    alu: std(0xc6ccd2, { metalness: 0.7, roughness: 0.45 }),                     // anodised extrusion
    pcb: std(0x1d6e37, { roughness: 0.5 }),
    pcbBlue: std(0x1f4f9a, { roughness: 0.5 }),
    pcbPurple: std(0x5a2d82, { roughness: 0.5 }),
    chip: std(0x141518, { roughness: 0.35 }),
    gold: std(0xd9b04a, { metalness: 0.9, roughness: 0.3 }),
    termGreen: std(0x2f9a4a, { roughness: 0.6 }),
    blue: std(0x2f6fb8, { roughness: 0.45 }),
    red: std(0xc8281e, { roughness: 0.4 }),
    copper: std(0xb8693a, { metalness: 0.85, roughness: 0.32 }),
    black: std(0x161616, { roughness: 0.6 }),
    rubber: std(0x1e1e1e, { roughness: 0.9, metalness: 0 }),
    wool: std(0xf1ead7, { roughness: 1, metalness: 0 }),
    glass: glassy(new THREE.MeshStandardMaterial({ color: 0xd2ecf4, transparent: true, opacity: 0.13, roughness: 0.03, metalness: 0, depthWrite: false })),
    coal: std(0x3a3632, { map: TX.cubes, roughness: 1, metalness: 0 }),
    bed: std(0x8a857f, { map: TX.coal, emissive: 0xff8a40, emissiveMap: TX.ember, emissiveIntensity: 3, roughness: 1, metalness: 0 }),
    ash: std(0xb9b4ac, { roughness: 1, metalness: 0 }),
    led: std(0x333333, { emissive: 0x000000 }),
    screen: std(0x000000, { emissive: 0xffffff, emissiveMap: TX.screen, emissiveIntensity: 0.85, roughness: 0.2 }),
    heater: std(0xb7472a, { roughness: 0.8 }),
    heatLamp: std(0x7a2a18, { emissive: 0xff4a1a, emissiveIntensity: 2.6 }),
    green: std(0x2e9d4a, { roughness: 0.45 }),
    yellow: std(0xf2c230, { roughness: 0.45 }),
    orange: std(0xe8731c, { roughness: 0.45 }),
    plastic: std(0x33373e, { roughness: 0.6, metalness: 0 }),
    white: std(0xf0f0ee, { roughness: 0.42, metalness: 0 }),
    ceramic: std(0xd8cbb3, { roughness: 0.8, metalness: 0 }),
    vent: std(0xbfc4c9, { map: TX.vent, metalness: 0.6, roughness: 0.45 }),
    filter: std(0xc0c5ca, { map: TX.filter, metalness: 0.8, roughness: 0.35 }),
    chain: std(0xffffff, { map: TX.chain.clone(), roughness: 0.7 }),
    rack: std(0xffffff, { map: TX.rack, metalness: 0.8, roughness: 0.35 }),
    thread: std(0xd0d4d8, { metalness: 0.8, roughness: 0.35, map: TX.thread, bumpMap: TX.threadB, bumpScale: 1.5 }),
    lens: std(0x0b1522, { metalness: 0.3, roughness: 0.05 }),
    lightCool: std(0xffffff, { emissive: 0xe4f2ff, emissiveIntensity: 1.7 }),
    lightGreen: std(0x1a7a3a, { emissive: 0x22ff66, emissiveIntensity: 1.5 }),
    lightAmber: std(0x8a5a10, { emissive: 0xffa020, emissiveIntensity: 0.25 }),
    lightRed: std(0x7a1a10, { emissive: 0xff2a1a, emissiveIntensity: 0.2 }),
    kraft: std(0xb58a5a, { roughness: 0.9, metalness: 0 }),                       // paper trays, sauce boxes
    belt: std(0x2b6cb0, { roughness: 0.7, metalness: 0 }),                         // food-grade blue belt
    clear: glassy(new THREE.MeshStandardMaterial({ color: 0xeef6ff, transparent: true, opacity: 0.2, roughness: 0.08, metalness: 0, depthWrite: false })),
  });
}

// ---------- geometry helpers ----------
function tag(mesh, part, extra = {}) {
  mesh.userData.part = part;
  Object.assign(mesh.userData, extra);
  const src = mesh.material; mesh.material = src.clone();
  if (src.userData.glassy) glassy(mesh.material);
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
function place(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
  _e.set(rx, ry, rz); _q.setFromEuler(_e); _p.set(x, y, z);
  if (typeof s === 'number') _s.set(s, s, s); else _s.copy(s);
  return geo.applyMatrix4(_m4.compose(_p, _q, _s));
}
const ROT = { y: [0, 0, 0], '-y': [PI, 0, 0], x: [0, 0, -PI / 2], '-x': [0, 0, PI / 2], z: [PI / 2, 0, 0], '-z': [-PI / 2, 0, 0] };
function prep(g, keepColor) {
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', ...(keepColor ? ['color'] : [])].includes(k)) g.deleteAttribute(k);
  if (!keepColor && !g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (keepColor && g.attributes.uv) g.deleteAttribute('uv');
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.index) { const n = g.attributes.position.count; const idx = new (n > 65000 ? Uint32Array : Uint16Array)(n); for (let i = 0; i < n; i++) idx[i] = i; g.setIndex(new THREE.BufferAttribute(idx, 1)); }
  g.clearGroups(); g.morphAttributes = {};
  return g;
}
function mergeAll(geos, keepColor = false) {
  if (geos.length === 1) return prep(geos[0], keepColor);
  const m = mergeGeometries(geos.map((g) => prep(g, keepColor)), false);
  geos.forEach((g) => g.dispose());
  return m;
}
function scaleUV(g, su, sv, ou = 0, ov = 0) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su + ou, uv.getY(i) * sv + ov); return g; }

// Collects pieces and merges them into one mesh per material, all tagged with one part id.
class Kit {
  constructor() { this.by = new Map(); }
  add(geo, mat, x, y, z, rx, ry, rz, s) { place(geo, x, y, z, rx, ry, rz, s); if (!this.by.has(mat)) this.by.set(mat, []); this.by.get(mat).push(geo); return this; }
  box(w, h, d, mat, x, y, z, rx, ry, rz) { return this.add(new THREE.BoxGeometry(w, h, d), mat, x, y, z, rx, ry, rz); }
  cyl(r, len, mat, axis = 'y', x, y, z, seg = 16, r2 = r, open = false) { return this.add(new THREE.CylinderGeometry(r, r2, len, seg, 1, open), mat, x, y, z, ...ROT[axis]); }
  set(set, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { for (const [g, mat] of set) this.add(g.clone(), mat, x, y, z, rx, ry, rz); return this; }
  into(parent, part, extra) {
    const out = [];
    for (const [mat, geos] of this.by) { const m = new THREE.Mesh(mergeAll(geos), mat); tag(m, part, extra); parent.add(m); out.push(m); }
    this.by.clear(); return out;
  }
}
const kit = () => new Kit();

function box(w, h, d, mat, part, x = 0, y = 0, z = 0, extra) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return tag(m, part, extra);
}
function cyl(r, len, mat, part, axis = 'y', x = 0, y = 0, z = 0, seg = 16, extra) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
  m.rotation.set(...ROT[axis]);
  m.position.set(x, y, z);
  return tag(m, part, extra);
}
function extrude(shape, depth, curveSegments = 12) { const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments }); g.translate(0, 0, -depth / 2); return g; }
function chamferSquare(s, c) {
  const a = s / 2, sh = new THREE.Shape();
  sh.moveTo(-a + c, -a); sh.lineTo(a - c, -a); sh.lineTo(a, -a + c); sh.lineTo(a, a - c); sh.lineTo(a - c, a); sh.lineTo(-a + c, a); sh.lineTo(-a, a - c); sh.lineTo(-a, -a + c); sh.closePath();
  return sh;
}
function poly(pts) { const s = new THREE.Shape(); s.moveTo(...pts[0]); for (const p of pts.slice(1)) s.lineTo(...p); s.closePath(); return s; }
function circlePath(r, seg = 20, cx = 0, cy = 0) { const p = new THREE.Path(); p.absarc(cx, cy, r, 0, PI * 2, true); return p; }
// aluminium extrusion profile with T-slots (w x h, slots every u)
function tslotShape(w, h, u = 0.04) {
  const o = u * 0.16, d = u * 0.2, pts = [];
  const side = (ax, ay, bx, by, n, nx, ny) => {
    const L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, cx = ax + (bx - ax) * t, cy = ay + (by - ay) * t;
      pts.push([cx - ux * o, cy - uy * o], [cx - ux * o + nx * d, cy - uy * o + ny * d], [cx + ux * o + nx * d, cy + uy * o + ny * d], [cx + ux * o, cy + uy * o]);
    }
    pts.push([bx, by]);
  };
  const a = w / 2, b = h / 2, c = u * 0.06;
  pts.push([-a, -b]);
  side(-a, -b, a, -b, Math.max(1, Math.round(w / u)), 0, 1);
  side(a, -b, a, b, Math.max(1, Math.round(h / u)), -1, 0);
  side(a, b, -a, b, Math.max(1, Math.round(w / u)), 0, -1);
  side(-a, b, -a, -b, Math.max(1, Math.round(h / u)), 1, 0);
  pts.pop();
  const s = poly(pts); s.holes.push(circlePath(Math.min(w, h) * 0.12, 10)); void c;
  return s;
}
// linear guide rail profile (width w, height h; base on y=0) — extruded along z
function railShape(w, h) {
  const a = w / 2, g = w * 0.14, gy = h * 0.6, gh = h * 0.16;
  return poly([[-a, 0], [a, 0], [a, gy - gh], [a - g, gy - gh * 0.3], [a - g, gy + gh * 0.3], [a, gy + gh], [a, h], [-a, h], [-a, gy + gh], [-a + g, gy + gh * 0.3], [-a + g, gy - gh * 0.3], [-a, gy - gh]]);
}
function gearShape(r, teeth, depth = 0.18) {
  const pts = [];
  for (let i = 0; i < teeth * 4; i++) { const a = (i / (teeth * 4)) * PI * 2; const rr2 = (i % 4 < 2) ? r : r * (1 - depth); pts.push([Math.cos(a) * rr2, Math.sin(a) * rr2]); }
  return poly(pts);
}

// ---------- reusable assemblies (geometry cached per build) ----------
let GEO = {};
// NEMA stepper: black body with chamfered corners, machined end caps, shaft along +y; optional planetary gearbox
function stepperSet(size, len, gear = 0) {
  const key = `st${size}_${len}_${gear}`; if (GEO[key]) return GEO[key];
  const set = [], c = size * 0.14, cap = len * 0.17, body = len - 2 * cap;
  set.push([place(extrude(chamferSquare(size, c), body, 1), 0, 0, 0, -PI / 2), M.motor]);
  set.push([place(extrude(chamferSquare(size * 1.01, c * 1.1), cap, 1), 0, body / 2 + cap / 2, 0, -PI / 2), M.motorCap]);
  set.push([place(extrude(chamferSquare(size * 1.01, c * 1.1), cap, 1), 0, -body / 2 - cap / 2, 0, -PI / 2), M.motorCap]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) set.push([place(new THREE.CylinderGeometry(size * 0.05, size * 0.05, 0.002, 6), sx * size * 0.37, len / 2 + 0.001, sz * size * 0.37), M.motor]);
  // connector on the side
  set.push([place(new THREE.BoxGeometry(size * 0.4, size * 0.22, size * 0.16), 0, -body / 2 + size * 0.08, size / 2 + size * 0.07), M.motor]);
  let top = len / 2;
  if (gear) {
    set.push([place(new THREE.CylinderGeometry(size * 0.44, size * 0.44, gear * 0.7, 20), 0, top + gear * 0.35, 0), M.motorCap]);
    set.push([place(new THREE.CylinderGeometry(size * 0.46, size * 0.46, gear * 0.12, 20), 0, top + gear * 0.06, 0), M.motor]);
    set.push([place(new THREE.CylinderGeometry(size * 0.34, size * 0.4, gear * 0.3, 20), 0, top + gear * 0.85, 0), M.motorCap]);
    top += gear;
  } else set.push([place(new THREE.CylinderGeometry(size * 0.26, size * 0.26, 0.003, 16), 0, top + 0.0015, 0), M.motorCap]);
  set.push([place(new THREE.CylinderGeometry(size * 0.065, size * 0.065, 0.022, 8), 0, top + 0.011, 0), M.motorCap]);
  return (GEO[key] = set);
}
function stepper(part, size = 0.042, len = 0.045, axis = 'y', gear = 0) {
  const g = new THREE.Group();
  kit().set(stepperSet(size, len, gear)).into(g, part);
  g.rotation.set(...ROT[axis]);
  return g;
}
// green board with chips, headers, terminal blocks and caps, lying in xz, components on +y
function pcbKit(k, w, h, opts = {}) {
  const mat = opts.mat || M.pcb;
  k.box(w, 0.0016, h, mat, 0, 0, 0);
  const n = opts.chips ?? 3;
  for (let i = 0; i < n; i++) { const s = 0.008 + (i === 0 ? 0.006 : 0); k.box(s, 0.0018, s, M.chip, -w / 2 + 0.014 + i * (w - 0.03) / Math.max(1, n - 1), 0.0017, -h * 0.1); }
  k.box(w * 0.7, 0.006, 0.0025, M.chip, 0, 0.003, h / 2 - 0.006);                 // pin header
  k.box(w * 0.66, 0.0015, 0.001, M.gold, 0, 0.0065, h / 2 - 0.006);
  if (opts.term !== false) k.box(Math.min(w * 0.6, 0.05), 0.008, 0.007, M.termGreen, w * 0.1, 0.0045, -h / 2 + 0.006);
  for (let i = 0; i < (opts.caps ?? 2); i++) k.cyl(0.003, 0.008, M.blue, 'y', w / 2 - 0.008 - i * 0.008, 0.0045, h * 0.15, 10);
  if (opts.usb) for (let i = 0; i < 2; i++) k.box(0.013, 0.014, 0.017, M.motorCap, w / 2 - 0.008, 0.008, -h / 2 + 0.012 + i * 0.018);
  return k;
}
function pcb(part, w, h, x, y, z, rotY = 0, opts) {
  const g = new THREE.Group();
  pcbKit(kit(), w, h, opts).into(g, part);
  g.position.set(x, y, z); g.rotation.x = PI / 2; g.rotation.y = rotY;
  return g;
}
// lumpy charcoal piece (cube-ish, faceted); uv window random so each face shows a different crack
function lumpGeo(s) {
  const g = new THREE.BoxGeometry(s * rr(0.9, 1.1), s * rr(0.65, 0.9), s * rr(0.85, 1.1), 2, 2, 2);
  const p = g.attributes.position, nz = makeNoise(160);
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const k = 1 + 0.16 * nz(x, y, z) + 0.14 * (hash3(x, y, z) - 0.5); p.setXYZ(i, x * k, y * k, z * k); }
  g.computeVertexNormals();
  return scaleUV(g, 0.35, 0.35, rnd(), rnd());
}
// thin plate (sx × sy × t) bent around the y axis with radius R (convex side +z)
function bentPlate(sx, sy, t, R, segX, segY, paintFn) {
  const g0 = new THREE.BoxGeometry(sx, sy, t, segX, segY, 1); g0.deleteAttribute('normal'); g0.deleteAttribute('uv');
  const g = mergeVertices(g0); g0.dispose();
  if (paintFn) paint(g, paintFn);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const a = x / R, r = R + z; p.setXYZ(i, r * Math.sin(a), y, r * Math.cos(a) - R); }
  g.computeVertexNormals();
  return g;
}

// ---------- food ----------
const _col = new THREE.Color();
// writes per-vertex colours (fn returns a hex) with a small position-based jitter so surfaces look organic
function paint(g, fn, jitter = 0.08) {
  const p = g.attributes.position, cols = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    _col.setHex(fn(x, y, z)).multiplyScalar(1 + (hash3(x, y, z) - 0.5) * jitter);
    cols[i * 3] = _col.r; cols[i * 3 + 1] = _col.g; cols[i * 3 + 2] = _col.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}
// rounded, lumpy chunk: cube-sphere pushed towards a box (e<1) and displaced with smooth noise
function blobGeo(w, h, d, e, amp, seg = 4) {
  const g0 = new THREE.BoxGeometry(1, 1, 1, seg, seg, seg); g0.deleteAttribute('normal'); g0.deleteAttribute('uv');
  const g = mergeVertices(g0); g0.dispose();
  const p = g.attributes.position, nz = makeNoise(120), v = V();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const x = Math.sign(v.x) * Math.pow(Math.abs(v.x), e) * w / 2, y = Math.sign(v.y) * Math.pow(Math.abs(v.y), e) * h / 2, z = Math.sign(v.z) * Math.pow(Math.abs(v.z), e) * d / 2;
    const k = 1 + amp * nz(x, y, z);
    p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}
const mergeC = (geos) => mergeAll(geos, true);
const dot3 = (n, x, y, z) => n.x * x + n.y * y + n.z * z;

// colour of each chunk = vertex colours × material.color. The sim lerps material.color from cook.raw → done → char
// (multipliers, sRGB hex), so fat and lean brown differently on the same piece.
const COOK = {
  pork: { raw: 0xffffff, done: 0xffffff, char: 0x5a4030 },
  lamb: { raw: 0xffffff, done: 0xffffff, char: 0x5a4030 },
  chicken: { raw: 0xffffff, done: 0xffffff, char: 0x5a4030 },
  veg: { raw: 0xffffff, done: 0xcdb592, char: 0x4a3c2c },
};
// Meat browns in the shader: each vertex blends from its raw colour to a cooked colour picked by its brightness
// (dark lean -> brown crust, pale fat -> golden). uCook (0..1) is driven by colorSkewer from the sim's browning.
const SEAR = {
  pork: { lean: 0x8a5030, fat: 0xd8a868, lo: 0.25, hi: 0.6 },
  lamb: { lean: 0x704230, fat: 0xcfa070, lo: 0.15, hi: 0.6 },
  chicken: { lean: 0xc08446, fat: 0xd6a052, lo: 0.4, hi: 0.65 },
};
// One material per skewer, shared by all its pieces. Roughness comes per vertex (aRough: a pepper is glossy, a
// mushroom matt), so pieces of different kinds can be merged into one mesh and drawn in one call.
function foodMaterial(product) {
  const P = SEAR[product];
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, metalness: 0 });
  const u = P ? { uCook: { value: 0 }, uLean: { value: new THREE.Color(P.lean) }, uFat: { value: new THREE.Color(P.fat) }, uLo: { value: P.lo }, uHi: { value: P.hi } } : null;
  if (u) mat.userData.sear = u;
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute float aRough;\nvarying float vRough;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vRough = aRough;');
    let f = 'varying float vRough;\n' + sh.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor *= vRough;' + (u ? '\n  roughnessFactor *= 1.0 - 0.3 * uCook;' : ''));
    if (u) {
      Object.assign(sh.uniforms, u);
      f = 'uniform float uCook, uLo, uHi;\nuniform vec3 uLean, uFat;\n' + f.replace('#include <color_fragment>',
        '#if defined( USE_COLOR )\n  float lum = dot( vColor, vec3( 0.2126, 0.7152, 0.0722 ) );\n  vec3 cooked = mix( uLean, uFat, smoothstep( uLo, uHi, lum ) );\n  diffuseColor.rgb *= mix( vColor, cooked, uCook );\n#endif');
    }
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => (u ? 'food-sear' : 'food');
  return mat;
}
// The look of raw food for a whole fridge rack drawn in one call (see makeGeoPool in batch.js): the same shader as a
// skewer's own material before any cooking (uCook = 0 leaves the painted colours untouched).
export function foodBatchMaterial() { return foodMaterial(null); }
const FOOD = {
  pork() {
    const w = rr(0.04, 0.046), h = rr(0.036, 0.042), d = rr(0.037, 0.042);
    const lean = blobGeo(w, h, d, 0.55, 0.1);
    const n = V(rr(-0.4, 0.4), 1, rr(-0.4, 0.4)).normalize(), off = rr(-0.008, 0.006), n2 = V(1, rr(-0.5, 0.5), rr(-0.3, 0.3)).normalize();
    paint(lean, (x, y, z) => (Math.abs(dot3(n, x, y, z) - off) < 0.0028 || Math.abs(dot3(n2, x, y, z) - 0.008) < 0.001 ? 0xeadccb : hash3(x, z, y) > 0.55 ? 0xb85e56 : 0xc46c62), 0.1);
    const capT = rr(0.005, 0.008);
    const cap = blobGeo(w * 1.02, capT * 2.2, d * 1.0, 0.5, 0.06, 3); cap.translate(0, h / 2 - capT * 0.5, 0);
    paint(cap, () => 0xece0cf, 0.06);
    return { geo: mergeC([lean, cap]), len: d, rough: 0.62 };
  },
  lamb() {
    const w = rr(0.039, 0.045), h = rr(0.036, 0.041), d = rr(0.034, 0.04);
    const meat = blobGeo(w, h, d, 0.6, 0.12);
    const n = V(rr(-1, 1), rr(-1, 1), rr(-0.3, 0.3)).normalize(), off = rr(-0.006, 0.006);
    paint(meat, (x, y, z) => (Math.abs(dot3(n, x, y, z) - off) < 0.0022 ? 0xeadccb : hash3(y, x, z) > 0.5 ? 0xa63a40 : 0x983038), 0.12);
    const fw = rr(0.026, 0.034), fd = rr(0.011, 0.015);
    const fat = blobGeo(fw, fw * rr(0.8, 1), fd, 0.7, 0.08, 3); fat.translate(rr(-0.004, 0.004), rr(-0.004, 0.004), -d / 2 - fd / 2 + 0.002);
    paint(fat, (x, y, z) => (hash3(x, y, z) > 0.8 ? 0xe8d2be : 0xf3ebdc), 0.05);
    const g = mergeC([meat, fat]); g.translate(0, 0, fd / 2 - 0.001);
    return { geo: g, len: d + fd - 0.002, rough: 0.6 };
  },
  chicken() {
    const w = rr(0.04, 0.046), h = rr(0.032, 0.038), d = rr(0.036, 0.042);
    const g = blobGeo(w, h, d, 0.8, 0.05);
    const skin = rnd() > 0.45, sy = h * rr(0.15, 0.3);
    paint(g, (x, y, z) => (skin && y > sy ? 0xe6c493 : hash3(z, y, x) > 0.5 ? 0xe2ad8e : 0xd9a283), 0.06);
    return { geo: g, len: d, rough: 0.55 };
  },
  pepper(red) {
    const [outer, inner] = red ? [0xc81c12, 0xe2553f] : [0x2f7d1f, 0x76a84a];
    const geos = [];
    for (let k = 0; k < 2; k++) {
      const s = rr(0.032, 0.036);
      const g = bentPlate(s, s * rr(0.85, 1), 0.0045, rr(0.03, 0.045), 5, 4, (x, y, z) => (z > 0 ? outer : inner));
      place(g, rr(-0.002, 0.002), rr(-0.002, 0.002), -k * 0.0055, 0, 0, rr(-0.35, 0.35));
      geos.push(g);
    }
    return { geo: mergeC(geos), len: 0.013, rough: 0.35, vegColor: outer };
  },
  zucchini() {
    const r = rr(0.019, 0.022), t = rr(0.011, 0.014);
    const side = new THREE.CylinderGeometry(r, r, t, 16, 1, true);
    paint(side, (x, y, z) => (Math.sin(Math.atan2(z, x) * 7) > 0.6 ? 0x4c7a2c : 0x2a531a), 0.1);
    const faces = [];
    for (const sgn of [1, -1]) {
      const f = new THREE.RingGeometry(0.0004, r, 16, 3); place(f, 0, sgn * t / 2, 0, -sgn * PI / 2);
      paint(f, (x, y, z) => { const q = Math.hypot(x, z) / r; return q > 0.93 ? 0x6f9a3c : q > 0.4 ? 0xefecc6 : 0xddd59a; }, 0.05);
      faces.push(f);
    }
    const g = mergeC([side, ...faces]); g.rotateX(PI / 2);
    return { geo: g, len: t, rough: 0.6, vegColor: 0x2a531a };
  },
  tomato() {
    const r = rr(0.017, 0.019);
    const s = new THREE.SphereGeometry(r, 14, 9); s.scale(1, 0.88, 1);
    paint(s, (x, y) => (y > r * 0.75 ? 0xb8361e : 0xd82a1a), 0.12);
    const parts = [s];
    for (let i = 0; i < 5; i++) { const leaf = new THREE.ConeGeometry(0.0035, 0.011, 3); place(leaf, Math.cos(i * 1.256) * 0.004, r * 0.86, Math.sin(i * 1.256) * 0.004, 0, -i * 1.256, -PI / 2 + 0.25, V(1, 1, 0.4)); paint(leaf, () => 0x3f7a2a); parts.push(leaf); }
    const stem = new THREE.CylinderGeometry(0.0012, 0.0015, 0.006, 5); stem.translate(0, r * 0.9 + 0.003, 0); paint(stem, () => 0x4b7d2c); parts.push(stem);
    const g = mergeC(parts); g.rotateZ(PI / 2 * (rnd() > 0.5 ? 1 : -1) + rr(-0.4, 0.4));
    return { geo: g, len: r * 2, rough: 0.3, vegColor: 0xd82a1a };
  },
  mushroom() {
    const R = rr(0.02, 0.023);
    const prof = [[0.0001, 0.016], [0.007, 0.0155], [0.013, 0.0135], [0.018, 0.009], [R, 0.003], [R - 0.001, -0.002], [R - 0.005, -0.004], [0.012, -0.0035], [0.0086, -0.004]].map(([a, b]) => new THREE.Vector2(a, b));
    const cap = new THREE.LatheGeometry(prof, 16);
    paint(cap, (x, y) => (y < -0.0015 ? 0x6e5040 : 0xc9a582), 0.12);
    const stem = new THREE.CylinderGeometry(0.0082, 0.0095, 0.016, 12); stem.translate(0, -0.011, 0); paint(stem, () => 0xeee3cf, 0.05);
    const g = mergeC([cap, stem]); g.rotateY(rnd() * 6.28);
    return { geo: g, len: R * 2, rough: 0.75, vegColor: 0xd2b694, upright: true };
  },
  onion() {
    const geos = [];
    for (const [R, i] of [[0.011, 0], [0.0155, 1], [0.02, 2]]) {
      const g = bentPlate(R * 2.1, rr(0.026, 0.03), 0.0024, R, 6, 2, (x, y, z) => (z > 0 ? 0xa2457f : 0xf2e4ec));
      g.translate(0, 0, -0.0215 + R + 0.0055); void i;
      geos.push(g);
    }
    const g = mergeC(geos); g.translate(0, 0, 0.004);
    return { geo: g, len: 0.016, rough: 0.45, vegColor: 0xf2e4ec };
  },
};
const VEG_SEQ = ['pepperR', 'zucchini', 'mushroom', 'tomato', 'onion', 'pepperG', 'zucchini', 'mushroom', 'tomato', 'onion', 'pepperR'];
const POOL = 8; // geometry variants per piece type, shared between skewers
function foodPiece(kind) {
  const key = 'food_' + kind; const pool = GEO[key] || (GEO[key] = []);
  if (pool.length < POOL) {
    const f = kind === 'pepperR' ? FOOD.pepper(true) : kind === 'pepperG' ? FOOD.pepper(false) : FOOD[kind]();
    f.geo = prep(f.geo, true); // same attributes on every piece so a skewer's pieces merge
    f.geo.setAttribute('aRough', new THREE.BufferAttribute(new Float32Array(f.geo.attributes.position.count).fill(f.rough), 1));
    pool.push(f); return f;
  }
  return pick(pool);
}
function skewerBladeGeo() {
  if (GEO.blade) return GEO.blade;
  const len = DIM.skFront - DIM.skRear, k = [];
  const blade = new THREE.BoxGeometry(0.011, 0.0025, len - 0.03); blade.translate(0, 0, (DIM.skFront + DIM.skRear + 0.03) / 2); k.push(blade);
  const tip = new THREE.CylinderGeometry(0.0001, 0.0078, 0.03, 4); place(tip, 0, 0, DIM.skRear + 0.015, -PI / 2, PI / 4, 0, V(1, 1, 0.23)); tip.rotateZ(0); k.push(tip);
  const drive = new THREE.BoxGeometry(0.009, 0.009, 0.06); drive.translate(0, 0, DIM.skFront - 0.03); k.push(drive);
  const collar = new THREE.CylinderGeometry(0.0065, 0.0065, 0.006, 10); place(collar, 0, 0, DIM.skFront + 0.002, PI / 2); k.push(collar);
  const ring = new THREE.TorusGeometry(0.017, 0.0028, 6, 18); place(ring, 0, 0, DIM.skFront + 0.021, 0, PI / 2, 0); k.push(ring);
  return (GEO.blade = mergeAll(k));
}
export function makeSkewer(product) {
  const g = new THREE.Group(); // origin on the skewer axis at z=0 of the slot frame
  g.userData.skewerRoot = true;
  const spin = new THREE.Group(); g.add(spin);
  const blade = new THREE.Mesh(skewerBladeGeo(), M.steel); spin.add(tag(blade, 's_skewers'));
  const kinds = product === 'veg' ? VEG_SEQ : Array(product === 'lamb' ? 6 : 8).fill(product);
  const pieces = kinds.map(foodPiece);
  const total = pieces.reduce((a, p) => a + p.len, 0);
  const z0 = 0.248, z1 = -0.135;
  const gap = clamp((z0 - z1 - total) / (pieces.length - 1), 0.001, product === 'veg' ? 0.012 : 0.004);
  let z = z0;
  const chunks = [], mat = foodMaterial(product), placed = [];
  pieces.forEach((pc) => {
    const c = new THREE.Mesh(pc.geo, mat);
    c.position.set(rr(-0.0015, 0.0015), rr(-0.0015, 0.0015), z - pc.len / 2);
    c.rotation.set(rr(-0.08, 0.08), rr(-0.08, 0.08), pc.upright ? rr(-0.3, 0.3) : rnd() * 6.283);
    c.userData.meat = true; // no shadow: a food chunk's shadow lands on the glowing bed and costs a draw call
    c.userData.cook = COOK[product];
    c.userData.vegColor = pc.vegColor ?? 0xffffff;
    c.visible = false; // drawn through the merged mesh below until the toppings module pushes the pieces off one by one
    spin.add(c); chunks.push(c);
    c.updateMatrix(); placed.push(pc.geo.clone().applyMatrix4(c.matrix));
    z -= pc.len + gap;
  });
  // all pieces as one mesh: one draw call per skewer instead of 6–11 (168 skewers sit in two fridges)
  const merged = new THREE.Mesh(mergeGeometries(placed, false), mat); placed.forEach((x) => x.dispose());
  merged.userData.meat = true; spin.add(merged);
  g.userData.merged = merged; g.userData.blade = blade; g.userData.mat = mat;
  g.userData.spin = spin; g.userData.chunks = chunks; g.userData.product = product;
  return g;
}

// ---------- grill module ----------
function grillModule(idx, x0, callouts, flame = false, firstFlame = false) {
  const W = DIM.wG, cx = x0 + W / 2;
  const mod = new THREE.Group(); mod.position.x = cx; mod.userData.module = `G${idx + 1}`; mod.userData.flame = flame;
  const asm = (name, explode) => { const g = new THREE.Group(); g.userData.explode = explode; g.userData.asm = name; mod.add(g); return g; };
  const zF = DIM.depthF, zR = DIM.depthR, D = zF - zR, zc = (zF + zR) / 2;
  const first = idx === 0;
  const co = (obj, pos, text, part, pri, inside = false) => { if (first) callouts.push({ obj, pos, text, part, pri, inside }); };

  // body skin (lower cabinet + side walls) — goes see-through in x-ray
  const skin = asm('skin', V(0, 0, 0));
  const sk = { skin: true };
  kit()
    .box(W, 0.012, 0.305 - zR, M.steel, 0, DIM.baseTop, (0.305 + zR) / 2)                    // cabinet top, stops at the drive box
    .box(W - 0.004, 0.85 - 0.535, 0.012, M.steel, 0, (0.85 + 0.535) / 2, zF)                // drive-box front panel (service access)
    .box(W - 0.004, DIM.baseTop + 0.25 - 0.1, 0.012, M.steel, 0, (DIM.baseTop + 0.35) / 2, zR)
    .box(0.012, 1.1, D, M.steel, -W / 2 + 0.006, 0.65, zc)
    .box(0.012, 1.1, D, M.steel, W / 2 - 0.006, 0.65, zc)
    .box(0.1, 0.01, 0.016, M.steelDark, -0.06, 0.8, zF + 0.012)                     // panel handle
    .into(skin, 'g_frame', sk);
  kit().box(0.09, 0.09, 0.002, M.vent, 0.07, 0.66, zF + 0.007).into(skin, 'g_frame', sk); // louvre vent in front of the fan
  const legs = kit();
  for (const sx of [-1, 1]) for (const z of [zF - 0.02, zR + 0.02]) legs.box(0.03, 0.1, 0.03, M.steelDark, sx * (W / 2 - 0.02), 0.05, z);
  legs.into(skin, 'g_frame');
  const glass = box(W - 0.01, 0.32, 0.008, M.glass, 's_doors', 0, 1.36, zF + 0.01); skin.add(glass);
  kit().box(W - 0.006, 0.014, 0.014, M.steel, 0, 1.2 + 0.007, zF + 0.01).box(W - 0.006, 0.014, 0.014, M.steel, 0, 1.52, zF + 0.01).box(0.05, 0.012, 0.016, M.black, 0, 1.235, zF + 0.02).into(skin, 's_doors');

  // firebox + insulation
  const fb = asm('firebox', V(0, 0.05, 0));
  const fbz0 = -0.16, fbz1 = 0.29, fbW = W - 0.05;
  // walls (deep1): a deep pit like a real mangal. The coal top (DIM.bedY) sits 110 mm under the rim on all four sides; the
  // front wall is solid to the rim, so no coal can roll or slide out towards the operator. Nothing passes through any
  // wall: the skewers ride over the rim (lowest height DIM.hMin) and the carriage bar steps up over the front rim.
  const fw = kit()
    .box(fbW, DIM.rimY - 0.01 - 0.75, 0.006, M.heat, 0, (0.75 + DIM.rimY - 0.01) / 2, fbz1)
    .box(fbW + 0.012, 0.01, 0.012, M.heat, 0, DIM.rimY - 0.005, fbz1 - 0.003)          // rolled top edge, turned inwards
    .box(0.006, 0.22, fbz1 - fbz0 + 0.17, M.heat, -fbW / 2, 0.86, (fbz0 + fbz1) / 2 - 0.08)
    .box(0.006, 0.22, fbz1 - fbz0 + 0.17, M.heat, fbW / 2, 0.86, (fbz0 + fbz1) / 2 - 0.08);
  fw.into(fb, 'g_firebox');
  kit()
    .box(0.012, 0.2, fbz1 - fbz0 + 0.17, M.wool, -fbW / 2 - 0.01, 0.86, (fbz0 + fbz1) / 2 - 0.08)
    .box(0.012, 0.2, fbz1 - fbz0 + 0.17, M.wool, fbW / 2 + 0.01, 0.86, (fbz0 + fbz1) / 2 - 0.08)
    .into(fb, 'g_insulation');
  // coal bed (glows with temperature)
  const bedGeo = new THREE.BoxGeometry(fbW - 0.01, 0.05, fbz1 - fbz0 - 0.01); scaleUV(bedGeo, 3, 3);
  const bed = new THREE.Mesh(bedGeo, M.bed); bed.position.set(0, DIM.bedY - 0.025, (fbz0 + fbz1) / 2); tag(bed, 'coal_bed'); embery(bed.material);
  fb.add(bed);
  co(fb, [-0.1, DIM.bedY + 0.01, -0.06], 'Coal bed', 'coal_bed', 1);
  // burning lumps: 15 scattered handfuls in one mesh, ordered handful by handful, so the sim thins them out as the
  // coals burn down by shortening the draw range (one draw call instead of 15)
  const NL = 15, per = 6, lumpBuckets = Array.from({ length: NL }, () => []);
  for (let i = 0; i < NL * per; i++) {
    const g = lumpGeo(rr(0.02, 0.03));
    place(g, (rnd() - 0.5) * (fbW - 0.04), DIM.bedY + 0.004 + rnd() * 0.008, fbz0 + 0.02 + rnd() * (fbz1 - fbz0 - 0.04), rnd() * 0.6, rnd() * 6.28, rnd() * 0.6);
    lumpBuckets[i % NL].push(g);
  }
  const lumpGeos = lumpBuckets.map((b) => mergeAll(b)), lumpEnds = [];
  lumpGeos.reduce((n, g) => { lumpEnds.push(n + g.index.count); return n + g.index.count; }, 0);
  const lumps = new THREE.Mesh(mergeGeometries(lumpGeos, false), M.bed); lumpGeos.forEach((g) => g.dispose());
  tag(lumps, 'coal_bed'); lumps.material = bed.material.clone(); embery(lumps.material); lumps.castShadow = false; lumps.userData.ends = lumpEnds;
  fb.add(lumps);
  // thermocouples: thin probe, hex fitting, braided lead
  const tc = (k, x, y, z, axis, len) => {
    const r = ROT[axis];
    k.add(new THREE.CylinderGeometry(0.0022, 0.0022, len, 8), M.steelDark, x, y, z, ...r);
    const d = V(0, len / 2, 0).applyEuler(new THREE.Euler(...r));
    k.add(new THREE.CylinderGeometry(0.006, 0.006, 0.01, 6), M.brass, x + d.x, y + d.y, z + d.z, ...r);
    k.add(new THREE.CylinderGeometry(0.0035, 0.0035, 0.04, 6), M.copper, x + d.x * 1.3, y + d.y * 1.3, z + d.z * 1.3, ...r);
  };
  const tk = kit(); tc(tk, -0.05, DIM.bedY - 0.01, -0.12, '-x', 0.2); tc(tk, 0.15, 0.9, -0.24, '-z', 0.15); tk.into(fb, 'g_thermocouple');
  kit().cyl(0.015, 0.003, M.copper, 'z', -fbW / 2 + 0.02, DIM.bedY + 0.14, -0.14, 20).cyl(0.017, 0.004, M.black, 'z', -fbW / 2 + 0.02, DIM.bedY + 0.14, -0.1435, 20)
    .cyl(0.002, 0.18, M.steelDark, 'y', -fbW / 2 + 0.02, DIM.bedY + 0.05, -0.146, 6).into(fb, 'g_flux');
  // water mist: manifold pipe, brass nozzles over each slot, solenoid valve
  const mist = new THREE.Group(); fb.add(mist);
  const mk = kit().cyl(0.004, fbW - 0.02, M.steelDark, 'x', 0, DIM.bedY + 0.035, -0.15, 8);
  for (const dx of DIM.slotDX) { mk.cyl(0.0055, 0.008, M.brass, 'z', dx, DIM.bedY + 0.035, -0.143, 6); mk.cyl(0.0035, 0.007, M.brass, 'z', dx, DIM.bedY + 0.035, -0.136, 10, 0.002); }
  mk.box(0.03, 0.03, 0.024, M.brass, 0.14, 0.62, -0.4).cyl(0.014, 0.03, M.black, 'y', 0.14, 0.65, -0.4, 14).box(0.016, 0.01, 0.01, M.black, 0.14, 0.672, -0.388)
    .cyl(0.003, 0.25, M.steelDark, 'y', 0.14, 0.75, -0.4, 6);
  mk.into(mist, 'g_mist');
  const mistFx = new THREE.Group(); mistFx.visible = false; fb.add(mistFx);
  const mistGeo = new THREE.ConeGeometry(0.04, 0.3, 12, 1, true), mistMat = new THREE.MeshBasicMaterial({ color: 0xcfe8ff, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
  DIM.slotDX.forEach((dx, si) => { const c = new THREE.Mesh(mistGeo, mistMat); c.rotation.x = PI / 2; c.position.set(dx, DIM.bedY + 0.05, 0.0); c.userData.slotIdx = si; mistFx.add(c); });
  if (first) co(mist, [0.12, DIM.bedY + 0.05, -0.15], 'Water mist (stops flare-ups)', 'g_mist', 3, true);

  // drive box (front, open1): every skewer drive sits below the bed line, in a closed box under the front lip, so from the
  // front the operator sees the whole bed and every skewer. Per slot a 20 mm square mast rises through a wiped slot in the
  // box top and carries the skewer head (drive wheel, pinion, bevel pair); the lift (rail, screw, motor) and the turning
  // motor stay inside the box. The fan keeps the box above room pressure, so air leaks out of the mast slots instead of
  // ash and smoke getting in. A 12 mm ceramic-fibre strip on the firebox front wall faces the box's back wall.
  const bay = asm('coolbay', V(0, 0, 0.35));
  const bz0 = 0.3065, bz1 = zF - 0.006, bTop = 0.85, mZ = 0.351, mH = 0.011, bx = (W - 0.024) / 2;
  const bk = kit()
    .box(W - 0.024, bTop - 0.535, 0.003, M.steel, 0, (0.535 + bTop) / 2, bz0)                       // back wall
    .box(W - 0.024, 0.003, mZ - mH - bz0, M.steel, 0, bTop, (bz0 + mZ - mH) / 2)                     // top, behind the mast slots
    .box(W - 0.024, 0.003, bz1 - (mZ + mH), M.steel, 0, bTop, (mZ + mH + bz1) / 2);                  // top, in front of them
  let xs = -bx;
  for (const dx of DIM.slotDX) { bk.box(dx - mH - xs, 0.003, 2 * mH, M.steel, (xs + dx - mH) / 2, bTop, mZ); xs = dx + mH; }
  bk.box(bx - xs, 0.003, 2 * mH, M.steel, (xs + bx) / 2, bTop, mZ);
  bk.into(bay, 'g_frame', sk);
  kit().box(W - 0.024, 0.002, 0.055, M.steel, 0, 0.586, 0.4025).box(W - 0.024, 0.002, bz1 - bz0, M.steel, 0, 0.536, (bz0 + bz1) / 2).into(bay, 'g_frame'); // deck the lift motors hang from; box floor
  kit().box(W - 0.05, 0.235, 0.0015, M.steel, 0, 0.7175, 0.412).into(bay, 'g_frame', sk);           // electronics plate
  kit().box(fbW, 0.118, 0.012, M.wool, 0, 0.809, fbz1 + 0.009).into(fb, 'g_insulation');           // strip between firebox and box
  // PTFE wiper round each mast slot
  const wp = kit();
  for (const dx of DIM.slotDX) for (const [w, d, ox, oz] of [[0.031, 0.005, 0, -0.013], [0.031, 0.005, 0, 0.013], [0.005, 0.021, -0.013, 0], [0.005, 0.021, 0.013, 0]]) wp.box(w, 0.0015, d, M.white, dx + ox, bTop + 0.0023, mZ + oz);
  wp.into(bay, 'g_mast');
  // 80 mm fan (the listed 24 V 80 × 25 mm one) behind the louvre in the front panel, blowing into the box
  const fk = kit(); const fs = 0.08, fk1 = fs / 0.06, fx = 0.07, fy = 0.66, fz = bz1 - 0.012;
  const fsh = chamferSquare(fs, 0.006); fsh.holes.push(circlePath(fs * 0.46, 24));
  fk.add(extrude(fsh, 0.014, 16), M.plastic, fx, fy, fz);
  fk.cyl(0.011 * fk1, 0.012, M.plastic, 'z', fx, fy, fz, 16);
  for (let i = 0; i < 7; i++) { const b = new THREE.BoxGeometry(0.004 * fk1, 0.017 * fk1, 0.001); b.translate(0, 0.019 * fk1, 0); fk.add(b, M.plastic, fx, fy, fz, 0.5, 0, i * PI * 2 / 7); }
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) fk.cyl(0.0025, 0.016, M.motorCap, 'z', fx + sx * 0.032, fy + sy * 0.032, fz, 6);
  fk.into(bay, 'g_coolfan');
  // static per-slot hardware, merged across the 4 slots: rail on a backing bar (bolted top and bottom, 6 mm off the back
  // wall so the fan's air runs behind it) behind the mast, lead screw and its motor
  // in front of it, the motor hanging under the deck
  const railK = kit(), screwK = kit(), liftK = kit(), brgK = kit(), barK = kit();
  const rX = 0.032, rFace = 0.326, sX = -0.02, sZ = 0.396;
  DIM.slotDX.forEach((dx) => {
    barK.box(0.018, bTop - 0.0015 - 0.54, rFace - bz0 - 0.0075, M.steel, dx + rX, (0.54 + bTop - 0.0015) / 2, (bz0 + 0.0075 + rFace) / 2); // 6 mm air gap off the hot back wall
    railK.add(extrude(railShape(0.012, 0.008), 0.24, 1), M.steel, dx + rX, 0.725, rFace, PI / 2, 0, 0);
    const sg = new THREE.CylinderGeometry(0.004, 0.004, 0.233, 12); scaleUV(sg, 1, 0.233 / 0.004);
    screwK.add(sg, M.thread, dx + sX, 0.7265, sZ);
    liftK.set(stepperSet(0.042, 0.048), dx + sX, 0.561, sZ);
    brgK.box(0.03, 0.01, 0.018, M.alu, dx + sX, 0.843, sZ).cyl(0.0065, 0.012, M.chip, 'y', dx + sX, 0.843, sZ, 12);
    brgK.cyl(0.0095, 0.025, M.alu, 'y', dx + sX, 0.6075, sZ, 12); // coupler
  });
  barK.into(bay, 'g_frame'); railK.into(bay, 'g_rail'); screwK.into(bay, 'g_leadscrew'); liftK.into(bay, 'g_lift_motor'); brgK.into(bay, 'g_bearings');
  co(bay, [DIM.slotDX[0] + sX, 0.56, sZ + 0.022], 'Skewer lift motor', 'g_lift_motor', 3, true);
  const slots = [];
  DIM.slotDX.forEach((dx, si) => {
    // moving carriage (whole slot assembly; y set by sim — car y is the skewer axis)
    const car = new THREE.Group(); car.position.set(dx, 0, 0); mod.add(car);
    const front = new THREE.Group(); car.add(front); front.userData.explode = V(0, 0, 0.35); // rides with the box when exploded
    // mast: 20 × 20 × 1.5 mm 304 tube, 250 mm, with the 2 mm head plate welded on top
    kit().box(0.02, 0.25, 0.02, M.steel, 0, -0.185, mZ).box(0.05, 0.055, 0.003, M.steel, 0.005, -0.0355, mZ - 0.0115).into(front, 'g_mast');
    if (si === 2) co(front, [0, -0.06, mZ + 0.02], 'Skewer head (drives sit below)', 'g_mast', 2);
    // rail block on the bar's rail, tied to the mast by a bracket; lead-screw nut on an arm off the mast's front face
    kit().box(0.027, 0.036, 0.01, M.steel, rX, -0.287, rFace + 0.008).into(front, 'g_rail');
    kit().box(0.025, 0.003, 0.009, M.red, rX, -0.2675, rFace + 0.008).box(0.025, 0.003, 0.009, M.red, rX, -0.3065, rFace + 0.008).into(front, 'g_rail');
    kit().box(0.04, 0.036, 0.003, M.steel, 0.026, -0.287, rFace + 0.0145).box(0.036, 0.006, 0.044, M.steel, -0.012, -0.285, mZ + 0.032).into(front, 'g_carriage');
    kit().cyl(0.008, 0.016, M.brass, 'y', sX, -0.285, sZ, 12).cyl(0.012, 0.003, M.brass, 'y', sX, -0.2795, sZ, 12).into(front, 'g_leadscrew');
    // turning motor (17HS13 + 27:1) hangs under the mast foot; its shaft runs up inside the mast to a 1:1 bevel pair in
    // the head, then forward to the pinion on the notched wheel
    const rm = new THREE.Group(); kit().set(stepperSet(0.042, 0.034, 0.03)).into(rm, 'g_rot_motor');
    rm.rotation.y = -PI / 2; rm.position.set(0, -0.357, mZ); front.add(rm);
    if (si === 1) co(front, [0, -0.357, mZ + 0.022], 'Skewer turning motor', 'g_rot_motor', 3, true);
    kit().box(0.026, 0.026, 0.026, M.steelDark, 0, -0.045, mZ + 0.003)                               // bevel housing
      .cyl(0.003, 0.045, M.steel, 'z', 0, -0.042, (DIM.wheelZ + mZ + 0.003) / 2)                       // pinion shaft
      .cyl(0.003, 0.25, M.steel, 'y', 0, -0.183, mZ)                                                    // shaft up the mast
      .into(front, 'g_bevel');
    kit().cyl(0.005, 0.006, M.brass, 'z', 0, -0.042, mZ - 0.0115, 10).into(front, 'g_bevel');          // bushing in the head plate
    kit().add(extrude(gearShape(0.016, 14, 0.28), 0.006, 1), M.brass, 0, -0.042, DIM.wheelZ + 0.002).into(front, 'g_bevel'); // module-2 14 T pinion, 2:1 to the 28 T wheel
    // notched drive wheel: gear teeth on the rim, slot on top that the skewer's square drops into
    const wheel = new THREE.Group(); wheel.position.set(0, 0, DIM.wheelZ); front.add(wheel);
    const wsh = new THREE.Shape(); const wr = 0.030, sw = 0.0052, teeth = 28; // module 2, 28 T (OD 60 mm)
    const a0 = PI / 2 - Math.asin(sw / wr), a1 = PI / 2 + Math.asin(sw / wr);
    wsh.moveTo(sw, 0.0045); wsh.lineTo(sw, Math.sqrt(wr * wr - sw * sw));
    for (let i = 1; i < teeth * 3; i++) { const a = a0 - (i / (teeth * 3)) * (PI * 2 - (a1 - a0)); const r = (i % 3 === 0) ? wr * 0.855 : wr; /* module-2 teeth, 4.5 mm deep */ wsh.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    wsh.lineTo(-sw, Math.sqrt(wr * wr - sw * sw)); wsh.lineTo(-sw, 0.0045); wsh.absarc(0, 0.0045, sw, PI, 2 * PI, false);
    wsh.holes.push(circlePath(0.004, 8, 0.016, -0.012)); wsh.holes.push(circlePath(0.004, 8, -0.016, -0.012));
    kit().add(extrude(wsh, 0.005, 6), M.steel).into(wheel, 'g_drivewheel');
    kit().box(0.006, 0.006, 0.007, M.black, 0, 0.022, 0.0).into(wheel, 'g_drivewheel');
    kit().cyl(0.009, 0.01, M.chip, 'z', 0, 0, DIM.wheelZ + 0.011, 14).cyl(0.012, 0.01, M.alu, 'z', 0, 0, mZ - 0.018, 14).into(front, 'g_bearings');
    // U-carriage: a 6 mm bar from the head plate back to the rear V-notch. It runs under the wheel, steps up in front of
    // the firebox wall (4 mm off it), crosses the rim level with the skewer and drops again inside the pit, in front of
    // the food, then runs back under the food. So at the lowest height only the skewer and this bar pass over the rim.
    const bx0 = 0.022, zU = 0.300, zD = 0.266, hb = 0.003;
    const ck = kit()
      .box(0.006, 0.006, mZ - 0.013 - zU + hb, M.steel, bx0, -0.038, (mZ - 0.013 + zU - hb) / 2)         // under the wheel
      .box(0.006, 0.041 + hb, 0.006, M.steel, bx0, (-0.041 + hb) / 2, zU)                                  // up, outside the wall
      .box(0.006, 0.006, zU - zD + 2 * hb, M.steel, bx0, 0, (zU + zD) / 2)                                  // over the rim
      .box(0.006, 0.041 + hb, 0.006, M.steel, bx0, (-0.041 + hb) / 2, zD)                                  // down, inside the pit
      .box(0.006, 0.006, zD - DIM.notchZ, M.steel, bx0, -0.038, (zD + DIM.notchZ) / 2)                     // under the food
      .box(0.006, 0.033, 0.006, M.steel, bx0, -0.0245, DIM.notchZ)
      .add(extrude(poly([[-0.016, -0.026], [0.016, -0.026], [0.016, 0.012], [0.008, 0.012], [0, -0.004], [-0.008, 0.012], [-0.016, 0.012]]), 0.004, 1), M.steel, 0.004, -0.008, DIM.notchZ);
    ck.into(car, 'g_carriage');
    const anchor = new THREE.Object3D(); car.add(anchor); // skewer axis origin
    slots.push({ car, wheel, anchor, front, dx });
  });
  mod.userData.slots = slots;
  co(slots[2].car, [0, 0.03, 0.05], 'Skewers cooking', 's_skewers', 2);

  // coal unit (rear)
  const coal = asm('coal', V(0, 0.15, -0.45));
  // pre-burn chamber + baffle
  kit()
    .box(fbW, 0.1, 0.006, M.heat, 0, DIM.rimY - 0.05, fbz0 - 0.005)  // baffle: top at the rim, lower edge clears the plough blade
    .box(fbW, 0.006, 0.17, M.heat, 0, 0.80, -0.255)               // floor
    .box(fbW, 0.14, 0.006, M.heat, 0, 0.87, -0.345)               // back
    .box(fbW, 0.006, 0.1, M.heat, 0, DIM.rimY - 0.006, -0.3)      // roof part, under the skewer tips at their lowest
    .into(coal, 'g_preburn');
  co(coal, [-0.08, 0.99, -0.3], 'Pre-burn (lights new coal)', 'g_preburn', 3);
  // fuel lumps in pre-burn: 18 lumps of 5 shapes, drawn as 5 instanced meshes (lump i is shape i % 5, copy i / 5).
  // main.js shows the first n lumps and slides them with the plough through pre.userData.place().
  const pre = new THREE.Group(); coal.add(pre);
  const preMat = embery(new THREE.MeshStandardMaterial({ color: 0x1c1c1c, emissive: 0xff7a30, emissiveMap: TX.ember, emissiveIntensity: 0, roughness: 1, map: TX.coal }));
  const preInst = Array.from({ length: 5 }, () => {
    const m = new THREE.InstancedMesh(lumpGeo(0.022), preMat, 4); tag(m, 'coal_pre'); m.material = preMat; m.count = 0; pre.add(m); return m;
  });
  const preHome = [], preRot = [];
  for (let i = 0; i < 18; i++) {
    preHome.push(V((rnd() - 0.5) * (fbW - 0.04), 0.815 + rnd() * 0.02, -0.33 + rnd() * 0.13));
    preRot.push(new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(), rnd() * 6, rnd())));
  }
  const preM = new THREE.Matrix4(), preP = V(), one = V(1, 1, 1);
  // n lumps shown; zFront: the plough face pushes every lump behind it (null when the plough is parked)
  pre.userData.place = (n, zFront) => {
    preInst.forEach((m) => { m.count = 0; });
    for (let i = 0; i < Math.min(n, 18); i++) {
      const m = preInst[i % 5], h = preHome[i];
      preP.copy(h); if (zFront != null) preP.z = Math.max(h.z, zFront);
      m.setMatrixAt(Math.floor(i / 5), preM.compose(preP, preRot[i], one)); m.count = Math.floor(i / 5) + 1;
    }
    preInst.forEach((m) => { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); });
  };
  pre.userData.mat = preMat;
  const tk2 = kit(); tc(tk2, 0.13, 0.95, -0.3, '-y', 0.2); tk2.into(coal, 'g_thermocouple');
  // igniter: glowing ceramic rod in a steel sleeve with a terminal box
  const ign = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 12), M.ceramic); ign.rotation.z = PI / 2; ign.position.set(0.05, 0.79, -0.3); tag(ign, 'g_igniter'); coal.add(ign);
  kit().cyl(0.011, 0.06, M.steelDark, 'x', 0.135, 0.79, -0.3, 14).box(0.03, 0.03, 0.03, M.steelDark, 0.15, 0.825, -0.3).into(coal, 'g_igniter');
  // plough (blade + push rod) and its motor at the rear
  const plough = new THREE.Group(); coal.add(plough);
  kit().box(fbW - 0.02, 0.05, 0.006, M.heat, 0, 0.83, -0.335).box(fbW - 0.02, 0.006, 0.02, M.heat, 0, 0.855, -0.345)
    .cyl(0.004, 0.25, M.steel, 'z', 0, 0.86, -0.46, 8).into(plough, 'g_plough');
  const pm = stepper('g_plough', 0.042, 0.04, 'z'); pm.position.set(0, 0.86, -0.6); coal.add(pm);
  // fuel lift: a small bucket elevator in a sealed casing at the back-left. It takes cubes from the front drawer
  // (its boot sits behind the drawer's rear gate) and drops them into the ram channel from above.
  const lx = -0.12, lz = -0.49;
  kit()
    .box(0.07, 0.98, 0.08, M.steel, lx, 0.6, lz)                                    // casing
    .box(0.1, 0.09, 0.11, M.steel, lx, 1.12, lz)                                    // head
    .box(0.1, 0.07, 0.12, M.steel, lx, 0.135, lz + 0.01)                            // boot
    .box(0.1, 0.012, 0.05, M.steelDark, lx + 0.06, 1.06, lz + 0.02, 0, 0, -0.45)      // chute into the ram channel
    .box(0.2, 0.04, 0.16, M.steelDark, 0.045, 1.02, -0.44)                          // inlet hopper on the channel
    .into(coal, 'g_fuel_lift');
  const lm = stepper('g_fuel_lift', 0.042, 0.04, '-x', 0.03); lm.position.set(lx - 0.075, 1.12, lz); coal.add(lm);
  // the lift's head shaft end with its pulley, outside the casing: it turns whenever the lift runs (every feed)
  const liftWheel = new THREE.Group(); liftWheel.position.set(lx - 0.02, 1.12, lz + 0.059); coal.add(liftWheel);
  kit().cyl(0.026, 0.006, M.steelDark, 'z', 0, 0, 0, 20).cyl(0.007, 0.012, M.steel, 'z', 0, 0, 0.004, 10)
    .box(0.046, 0.007, 0.004, M.steel, 0, 0, 0.004).box(0.007, 0.046, 0.004, M.steel, 0, 0, 0.004).into(liftWheel, 'g_fuel_lift');
  co(coal, [lx, 1.18, lz], 'Fuel lift (carries charcoal up)', 'g_fuel_lift', 3);
  kit().box(0.21, 0.06, 0.2, M.steelDark, 0.045, 0.97, -0.44).into(coal, 'g_ram_screw');     // channel
  const ram = new THREE.Group(); coal.add(ram);
  kit().box(0.19, 0.05, 0.006, M.steel, 0.045, 0.97, -0.54).into(ram, 'g_ram_screw');
  const rsg = new THREE.CylinderGeometry(0.006, 0.006, 0.2, 12); scaleUV(rsg, 1, 0.2 / 0.005);
  kit().add(rsg, M.thread, 0.045, 0.97, -0.6, PI / 2).into(coal, 'g_ram_screw');
  const rmot = stepper('g_ram_motor', 0.057, 0.06, 'z'); rmot.position.set(0.045, 0.97, -0.72); coal.add(rmot);
  kit().box(0.08, 0.06, 0.006, M.heat, 0, 0.94, -0.345).into(coal, 'g_ram_screw');

  // shaker grate: cast-iron triangular bars that rock about their own axis
  const grate = asm('grate', V(0, -0.22, 0));
  const barGeo = new THREE.CylinderGeometry(0.012, 0.012, fbz1 - fbz0, 3);
  for (let i = 0; i < 9; i++) {
    const bar = new THREE.Mesh(barGeo, M.iron);
    bar.rotation.x = PI / 2; bar.position.set(-fbW / 2 + 0.03 + i * (fbW - 0.06) / 8, 0.8, (fbz0 + fbz1) / 2);
    tag(bar, 'g_grate'); grate.add(bar);
  }
  co(grate, [0.06, 0.8, 0.05], 'Shaker grate (drops ash)', 'g_grate', 3, true);
  const gm = stepper('g_grate_motor', 0.042, 0.04, 'x'); gm.position.set(-W / 2 + 0.05, 0.72, -0.1); grate.add(gm);
  kit().box(0.12, 0.008, 0.01, M.steelDark, -0.08, 0.75, -0.1).box(0.008, 0.06, 0.008, M.steelDark, -0.02, 0.78, -0.1).into(grate, 'g_grate_motor');
  // ash funnel
  const fun = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.22, 0.25, 4, 1, true), M.steel);
  fun.rotation.y = PI / 4; fun.scale.set(0.95, 1, 1.25); fun.position.set(0, 0.655, 0.06);
  tag(fun, 'g_ashfunnel'); fun.material.side = THREE.DoubleSide; grate.add(fun);
  const ashFall = new THREE.Group(); ashFall.visible = false; grate.add(ashFall);
  const ashGeo = new THREE.BoxGeometry(0.006, 0.006, 0.006);
  for (let i = 0; i < 30; i++) { const p = new THREE.Mesh(ashGeo, M.ash); p.position.set((rnd() - 0.5) * 0.2, 0.42 + rnd() * 0.33, (rnd() - 0.5) * 0.2 + 0.08); ashFall.add(p); }

  // front drawers: everything staff touch is at the front. Ash drawer under the funnel, fuel drawer at the bottom.
  const ashDr = asm('ashdrawer', V(0, 0, 0.42));
  kit()
    .box(W - 0.01, 0.17, 0.014, M.steel, 0, 0.445, zF)                               // front
    .box(0.26, 0.004, 0.46, M.steelDark, 0, 0.362, 0.21)                            // tray
    .box(0.004, 0.13, 0.46, M.steelDark, -0.13, 0.425, 0.21).box(0.004, 0.13, 0.46, M.steelDark, 0.13, 0.425, 0.21)
    .box(0.26, 0.13, 0.004, M.steelDark, 0, 0.425, -0.02)
    .into(ashDr, 'g_ash_drawer', sk);
  kit().box(0.12, 0.012, 0.018, M.black, 0, 0.49, zF + 0.014).into(ashDr, 'g_ash_drawer');
  const ashFill = box(0.25, 1, 0.44, M.ash, 'ash', 0, 0.364, 0.21); ashFill.geometry.translate(0, 0.5, 0); ashFill.scale.y = 0.001; ashDr.add(ashFill);
  co(ashDr, [0, 0.53, zF], 'Ash drawer (empty from the front)', 'g_ash_drawer', 2);
  const asen = new THREE.Group(); mod.add(asen);
  pcbKit(kit(), 0.022, 0.018, { chips: 1, caps: 0, term: false, mat: M.pcbPurple }).into(asen, 'g_ash_level'); asen.position.set(-0.1, 0.515, 0.3); asen.rotation.x = PI;
  // intake slot (ash1): a louvred cross-member closes the 45 mm gap between the two drawer fronts. It is the blower's air
  // inlet: the air runs back along the gap between the drawers to the blower at the rear, so the ash drawer's floor heat
  // goes back into the fire instead of down into the fuel drawer. Cut in the frame sheet: no extra part.
  kit().box(W - 0.004, 0.045, 0.012, M.steel, 0, 0.3375, zF).into(skin, 'g_frame', sk);
  kit().box(W - 0.06, 0.024, 0.002, M.vent, 0, 0.3375, zF + 0.007).into(skin, 'g_frame', sk);
  // hot-ash alarm: reed switch on a bracket on the right frame wall, its magnet on the drawer's right side (6 mm apart when
  // closed); a glass-bead probe in a stainless sleeve, held by a P-clip on a leaf spring fixed to the frame behind the
  // drawer, so the sleeve presses on the drawer's back wall when it is shut (it reads the wall, not the passing air)
  const ag = new THREE.Group(); mod.add(ag);
  kit().box(0.006, 0.014, 0.023, M.black, 0.153, 0.43, 0.4).box(0.012, 0.03, 0.03, M.steelDark, 0.162, 0.43, 0.4)
    .cyl(0.0025, 0.032, M.steel, 'x', -0.06, 0.425, -0.0245, 10).box(0.012, 0.012, 0.004, M.steelDark, -0.075, 0.425, -0.029)
    .box(0.012, 0.012, 0.03, M.steel, -0.075, 0.425, -0.046).cyl(0.0015, 0.2, M.black, 'z', -0.081, 0.425, -0.13, 6)
    .into(ag, 'g_ash_guard');
  kit().box(0.012, 0.014, 0.023, M.red, 0.138, 0.43, 0.4).into(ashDr, 'g_ash_guard');
  const fuelDr = asm('fueldrawer', V(0, 0, 0.6));
  kit()
    .box(W - 0.01, 0.2, 0.014, M.steel, 0, 0.215, zF)                                // front
    .box(0.3, 0.004, 0.82, M.steelDark, 0, 0.115, 0.03)                             // tray
    .box(0.004, 0.18, 0.82, M.steelDark, -0.15, 0.205, 0.03).box(0.004, 0.18, 0.82, M.steelDark, 0.15, 0.205, 0.03)
    .box(0.3, 0.18, 0.004, M.steelDark, 0, 0.205, -0.38)
    .into(fuelDr, 'g_fuel_drawer', sk);
  kit().box(0.16, 0.014, 0.02, M.black, 0, 0.29, zF + 0.016).box(0.05, 0.12, 0.003, M.glass, -0.11, 0.2, zF + 0.008).into(fuelDr, 'g_fuel_drawer');
  kit().box(0.01, 0.03, 0.8, M.alu, -0.163, 0.2, 0.03).box(0.01, 0.03, 0.8, M.alu, 0.163, 0.2, 0.03).into(fuelDr, 'g_fuel_drawer');   // slides
  const fuel = box(flame ? 0.215 : 0.29, 1, 0.8, M.coal, 'fuel', flame ? 0.0375 : 0, 0.118, 0.03); fuel.geometry.translate(0, 0.5, 0); scaleUV(fuel.geometry, 4, 2); fuelDr.add(fuel);
  co(fuelDr, [0, 0.34, zF], 'Fuel drawer (refill from the front)', 'g_fuel_drawer', 1);
  // flame grill: the left of the fuel drawer is a ~4 kg wood-pellet compartment behind a divider, with its own gate
  // into the fuel lift's boot. For a flame burst a servo opens that gate for a few seconds and the same lift, ram and
  // plough that carry charcoal carry ~150 g of pellets onto the hot coals. Refilled from the front with the charcoal.
  if (flame) {
    const fco = (obj, pos, text, part, pri, inside = false) => { if (firstFlame) callouts.push({ obj, pos, text, part, pri, inside }); };
    M.pellet ||= new THREE.MeshStandardMaterial({ color: 0xb48a52, roughness: 0.85 });
    kit()
      .box(0.004, 0.18, 0.82, M.steelDark, -0.073, 0.205, 0.03)                       // divider
      .box(0.07, 0.004, 0.06, M.steelDark, -0.11, 0.125, -0.35, 0.35, 0, 0)            // floor ramp to the rear gate
      .into(fuelDr, 'g_flame_box');
    kit().box(0.05, 0.12, 0.003, M.glass, 0.04, 0.2, zF + 0.008).into(fuelDr, 'g_fuel_drawer');   // charcoal window
    const pFill = box(0.066, 1, 0.8, M.pellet, 'g_flame_box', -0.11, 0.118, 0.03);
    pFill.geometry.translate(0, 0.5, 0); pFill.scale.y = 0.15; fuelDr.add(pFill);
    fco(fuelDr, [-0.11, 0.31, zF], 'Wood pellets (flame grill)', 'g_flame_box', 1);
    // the gate: a flap at the back of the compartment, swung by a servo, opening into the lift boot
    const gate = new THREE.Group(); gate.position.set(-0.11, 0.19, -0.4); mod.add(gate);
    kit().box(0.064, 0.07, 0.003, M.steel, 0, -0.035, 0).into(gate, 'g_flame_gate');
    kit().box(0.04, 0.02, 0.04, M.black, -0.11, 0.24, -0.41).cyl(0.004, 0.03, M.steelDark, 'x', -0.08, 0.19, -0.4, 8).into(mod, 'g_flame_gate');
    fco(mod, [-0.11, 0.25, -0.42], 'Pellet gate into the fuel lift', 'g_flame_gate', 3, true);
    const ptof = new THREE.Group(); mod.add(ptof);
    pcbKit(kit(), 0.022, 0.018, { chips: 1, caps: 0, term: false, mat: M.pcbPurple }).into(ptof, 'g_flame_tof'); ptof.position.set(-0.11, 0.325, 0.0); ptof.rotation.x = PI;
    // wood pellets as single particles (0.5 g each): main.js moves every one of them along its real path (lift,
    // ram + plough or the thrower) and shows it resting, catching, flaming and charring where it actually lies.
    // Two draws: unlit pellets (lit by the scene) and burning ones (self-lit, brighter than white so they bloom).
    const PCAP = 700, pg = new THREE.CylinderGeometry(0.003, 0.003, 0.013, 6);
    const pel = [new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }), new THREE.MeshBasicMaterial({ color: 0xffffff })].map((mt) => {
      const im = new THREE.InstancedMesh(pg, mt, PCAP); im.setColorAt(0, new THREE.Color(1, 1, 1));
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.instanceColor.setUsage(THREE.DynamicDrawUsage);
      im.count = 0; im.castShadow = false; im.frustumCulled = false; im.raycast = () => {}; mod.add(im); return im;
    });
    let thrower = null;
    if (VAR.spread === 'thrower') {
      // pellet thrower: a flap in the lift head sends the pellet dose down its own chute (23° — steeper than the
      // ~17° pellets need to slide on steel) onto a 60 mm paddle disc just above the baffle, between the two middle
      // skewers. A small motor above the disc spins it up from slow to fast while the pellets come down, so the
      // first ones land near the back and the last ones at the front.
      const tz = -0.22, ty = 1.0;
      const flap = new THREE.Group(); flap.position.set(lx + 0.025, 1.145, lz + 0.058); coal.add(flap);
      kit().box(0.024, 0.006, 0.004, M.steel, 0.012, 0, 0).cyl(0.004, 0.006, M.steelDark, 'z', 0, 0, 0, 10).into(flap, 'g_thrower_flap');
      kit().box(0.03, 0.02, 0.03, M.black, lx + 0.025, 1.175, lz + 0.03).into(coal, 'g_thrower_flap');
      const s1 = Math.hypot(0.054, 0.025), s2 = Math.hypot(0.219, 0.095);
      kit()
        .box(s1, 0.003, 0.024, M.steel, -0.043, 1.1425, -0.455, 0, 0, -Math.atan2(0.025, 0.054))
        .box(0.003, 0.016, s2, M.steel, -0.028, 1.09, -0.3455, Math.atan2(0.095, 0.219), 0, 0)
        .box(0.003, 0.016, s2, M.steel, -0.004, 1.09, -0.3455, Math.atan2(0.095, 0.219), 0, 0)
        .box(0.024, 0.003, s2, M.steel, -0.016, 1.0825, -0.3455, Math.atan2(0.095, 0.219), 0, 0)
        .into(coal, 'g_thrower_chute');
      const disc = new THREE.Group(); disc.position.set(0, ty, tz); coal.add(disc);
      const dk = kit().cyl(0.03, 0.003, M.steel, 'y', 0, 0, 0, 24);
      for (let v = 0; v < 4; v++) { const a = v * PI / 2; dk.box(0.026, 0.008, 0.0025, M.steel, Math.cos(a) * 0.016, 0.0055, Math.sin(a) * 0.016, 0, -a, 0); }
      dk.into(disc, 'g_thrower_disc');
      kit().cyl(0.003, 0.03, M.steelDark, 'y', 0, ty + 0.016, tz, 8)
        .cyl(0.011, 0.03, M.black, 'y', 0, ty + 0.037, tz, 16)
        .cyl(0.014, 0.042, M.steel, 'y', 0, ty + 0.038, tz, 18, 0.014, true).cyl(0.014, 0.002, M.steel, 'y', 0, ty + 0.059, tz, 18)
        .box(0.006, 0.006, 0.12, M.black, 0, ty + 0.055, tz - 0.07)
        .into(coal, 'g_thrower_motor');
      fco(coal, [0, ty + 0.06, tz], 'Pellet thrower (spinning paddle)', 'g_thrower_disc', 2);
      fco(coal, [-0.016, 1.1, -0.36], 'Chute to the thrower', 'g_thrower_chute', 3, true);
      fco(coal, [lx + 0.025, 1.19, lz + 0.03], 'Flap: pellets to thrower or ram', 'g_thrower_flap', 3, true);
      thrower = { flap, disc, x: 0, y: ty + 0.006, z: tz, r: 0.03, drop: [-0.016, 1.035, -0.236] };
    }
    mod.userData.flameKit = { fill: pFill, gate, pel, thrower, liftWheel };
  }
  const tof = new THREE.Group(); mod.add(tof);
  pcbKit(kit(), 0.022, 0.018, { chips: 1, caps: 0, term: false, mat: M.pcbPurple }).into(tof, 'g_tof'); tof.position.set(0.1, 0.325, 0.0); tof.rotation.x = PI;

  // emergency water: a wide nozzle over the whole bed with its own electric valve, fed by the pump
  const dr = kit()
    .cyl(0.013, 0.03, M.brass, 'z', -0.1, DIM.bedY + 0.16, -0.13, 12, 0.006)            // wide nozzle at the back wall
    .cyl(0.005, 0.26, M.steelDark, 'z', -0.1, DIM.bedY + 0.16, -0.27, 8)                // feed through the baffle
    .box(0.03, 0.03, 0.03, M.brass, -0.1, DIM.bedY + 0.16, -0.41).cyl(0.014, 0.03, M.red, 'y', -0.1, DIM.bedY + 0.19, -0.41, 14)  // valve
    .cyl(0.005, 0.72, M.steelDark, 'y', -0.1, 0.66, -0.41, 8);                          // riser from the water line
  dr.into(fb, 'g_drench');
  if (hasPress()) {
    // pressure version: a red pipe from the hand valve joins the nozzle feed after the electric valve, through a
    // check valve, so stored pressure reaches the coals with no power at all
    const jy = DIM.bedY + 0.16;
    kit().cyl(0.006, jy - 0.2, M.red, 'y', -0.07, (jy + 0.2) / 2, -0.38, 8).cyl(0.006, 0.03, M.red, 'x', -0.085, jy, -0.36, 8)
      .cyl(0.006, 0.02, M.red, 'z', -0.07, jy, -0.37, 8).box(0.018, 0.018, 0.024, M.brass, -0.07, jy, -0.36)
      .into(fb, 'g_drench_bypass');
    co(fb, [-0.07, 0.9, -0.36], 'Emergency water (works with no power)', 'g_drench_bypass', 3, true);
  } else co(fb, [-0.1, DIM.bedY + 0.2, -0.41], 'Emergency water (needs power)', 'g_drench', 3, true);
  const drenchFx = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.2, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xa9d4ff, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide }));
  drenchFx.position.set(0, DIM.bedY + 0.07, 0.06); drenchFx.visible = false; fb.add(drenchFx);

  // blower (snail housing, impeller visible through the inlet) + damper + duct
  const air = asm('air', V(0.0, -0.1, -0.3));
  const blower = new THREE.Group(); air.add(blower); blower.position.set(0.09, 0.44, -0.36); blower.rotation.y = PI;
  {
    const r0 = 0.036, gr = 0.65, s = new THREE.Shape(), N = 30;
    for (let i = 0; i <= N; i++) { const t = i / N, a = PI / 2 - t * PI * 2, r = r0 * (1 + gr * t); const x = Math.cos(a) * r, y = Math.sin(a) * r; i ? s.lineTo(x, y) : s.moveTo(x, y); }
    s.lineTo(0.055, r0 * (1 + gr)); s.lineTo(0.055, r0); s.closePath();
    s.holes.push(circlePath(r0 * 0.62, 20));
    const bk = kit();
    bk.add(extrude(s, 0.036, 2), M.blue, 0, 0, 0, 0, PI / 2, 0);
    bk.into(blower, 'g_blower');
    kit().cyl(0.03, 0.04, M.black, 'x', 0.038, 0, 0, 20).cyl(0.032, 0.005, M.motorCap, 'x', 0.02, 0, 0, 20).cyl(0.026, 0.006, M.black, 'x', -0.021, 0, 0, 20, 0.026, true)
      .into(blower, 'g_blower');
    const fan = new THREE.Group(); blower.add(fan);
    const fk2 = kit().cyl(0.01, 0.03, M.white, 'x', 0, 0, 0, 12).cyl(0.03, 0.002, M.white, 'x', 0.013, 0, 0, 20);
    for (let i = 0; i < 10; i++) { const b = new THREE.BoxGeometry(0.026, 0.017, 0.0025); b.translate(0, 0.02, 0); fk2.add(b, M.white, 0, 0, 0, i * PI / 5 + 0.3, 0, 0); }
    fk2.into(fan, 'g_blower');
    mod.userData.fan = fan;
  }
  co(blower, [0, 0.06, 0], 'Blower (controls heat)', 'g_blower', 2, true);
  // round duct: blower outlet → damper → riser up into the firebox
  const dy = 0.487;
  kit().cyl(0.024, 0.2, M.steelDark, 'z', 0.09, dy, -0.225, 20).add(new THREE.SphereGeometry(0.024, 16, 8), M.steelDark, 0.09, dy, -0.11)
    .cyl(0.024, 0.23, M.steelDark, 'y', 0.09, dy + 0.115, -0.11, 20).cyl(0.03, 0.006, M.steelDark, 'z', 0.09, dy, -0.19, 20).cyl(0.03, 0.006, M.steelDark, 'z', 0.09, dy, -0.23, 20)
    .into(air, 'g_damper');
  // damper flap (inside the duct) with its lever outside, rotated together about x by the sim
  const dg = [new THREE.CylinderGeometry(0.02, 0.02, 0.003, 16), place(new THREE.BoxGeometry(0.004, 0.003, 0.028), 0.03, 0, 0.012), place(new THREE.CylinderGeometry(0.0025, 0.0025, 0.06, 6), 0.0, 0, 0, 0, 0, PI / 2)];
  const damp = new THREE.Mesh(mergeAll(dg), M.steel); damp.position.set(0.09, dy, -0.21); tag(damp, 'g_damper'); air.add(damp);
  kit().box(0.025, 0.022, 0.04, M.blue, 0.135, dy, -0.21).box(0.008, 0.004, 0.02, M.white, 0.13, dy + 0.013, -0.21).into(air, 'g_damper');

  // electronics (open1): on a plate across the front of the drive box, between the lead-screw nuts and the front panel,
  // in the fan's air; the harness runs down the left wall and through a grommet in the box's back wall
  const elec = asm('elec', V(0, -0.05, 0.4));
  elec.add(pcb('g_board', 0.16, 0.11, -0.072, 0.66, 0.425, 0, { chips: 4, usb: true, caps: 3 }));
  const dk = kit();
  for (let i = 0; i < 12; i++) { // one driver per stepper: 4 turn, 4 lift, ram, plough, grate, fuel lift
    const x = -0.13 + (i % 6) * 0.025, y = 0.745 + Math.floor(i / 6) * 0.03;
    dk.box(0.015, 0.02, 0.0016, M.pcbPurple, x, y, 0.429);
    for (let f = 0; f < 4; f++) dk.box(0.0015, 0.011, 0.005, M.alu, x - 0.0045 + f * 0.003, y, 0.4325);
  }
  dk.into(elec, 'g_drivers');
  const mx = kit();
  for (let i = 0; i < 3; i++) { mx.box(0.02, 0.026, 0.0016, M.pcbBlue, 0.03 + i * 0.025, 0.79, 0.429); mx.box(0.012, 0.007, 0.007, M.termGreen, 0.03 + i * 0.025, 0.805, 0.432); mx.box(0.005, 0.005, 0.0015, M.chip, 0.03 + i * 0.025, 0.788, 0.4305); }
  mx.into(elec, 'g_max31856');
  kit().box(0.045, 0.058, 0.022, M.white, 0.13, 0.765, 0.43).box(0.04, 0.004, 0.006, M.motorCap, 0.13, 0.785, 0.4405).box(0.045, 0.06, 0.006, M.alu, 0.13, 0.765, 0.416).into(elec, 'g_ssr');
  const harness = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(-0.15, 0.7, 0.428), V(-0.161, 0.72, 0.4), V(-0.162, 0.74, 0.33), V(-0.162, 0.74, 0.28), V(-0.156, 0.7, 0.18)]), 16, 0.006, 6), M.black);
  elec.add(tag(harness, 'g_wiring'));

  mod.userData.bed = bed; mod.userData.lumps = lumps; mod.userData.pre = pre; mod.userData.plough = plough; mod.userData.ram = ram;
  mod.userData.fuel = fuel; mod.userData.liftWheel = liftWheel; mod.userData.damper = damp; mod.userData.igniter = ign;
  mod.userData.grate = grate; mod.userData.ashFall = ashFall; mod.userData.mistFx = mistFx; mod.userData.drenchFx = drenchFx; mod.userData.ashFill = ashFill;
  return mod;
}

// ---------- fridge module: two sealed chambers (meat | veg), each with its own rack, lid and cooling ----------
// Bolt on more fridge modules for more stock; the robot and the software treat every chamber the same way.
function fridgeModule(fi, x0, callouts) {
  const W = DIM.wM, cx = x0 + W / 2, zF = DIM.depthF, zR = DIM.depthR, D = zF - zR, zc = (zF + zR) / 2, T = DIM.magTopY;
  const mod = new THREE.Group(); mod.position.x = cx; mod.userData.module = 'F' + (fi + 1);
  const first = fi === 0;
  const co = (obj, pos, text, part, pri, inside = false) => { if (first) callouts.push({ obj, pos, text, part, pri, inside }); };
  const skin = new THREE.Group(); skin.userData.explode = V(0, 0, 0); mod.add(skin);
  const sk = { skin: true }, plY = 0.22;
  kit()
    .box(W, T - 0.02, 0.02, M.steel, 0, T / 2, zR)
    .box(0.02, T - 0.02, D, M.steel, -W / 2, T / 2, zc)
    .box(0.02, T - 0.02, D, M.steel, W / 2, T / 2, zc)
    .box(W, plY, 0.02, M.steel, 0, plY / 2, zF)                       // plinth
    .box(W, 0.03, 0.03, M.steel, 0, plY + 0.015, zF + 0.005)           // door frame
    .box(W, 0.04, 0.03, M.steel, 0, T - 0.04, zF + 0.005)
    .box(0.03, T - plY - 0.06, 0.03, M.steel, -W / 2 + 0.015, (T + plY) / 2 - 0.01, zF + 0.005)
    .box(0.03, T - plY - 0.06, 0.03, M.steel, W / 2 - 0.015, (T + plY) / 2 - 0.01, zF + 0.005)
    .box(0.04, T - plY - 0.06, 0.03, M.steel, 0, (T + plY) / 2 - 0.01, zF + 0.005)   // centre mullion
    .box(0.014, 0.4, 0.02, M.steelDark, -0.05, (T + plY) / 2, zF + 0.03)          // door handles (one door per chamber)
    .box(0.014, 0.4, 0.02, M.steelDark, 0.05, (T + plY) / 2, zF + 0.03)
    .into(skin, 's_mag_body', sk);
  kit().box(W - 0.08, 0.12, 0.002, M.vent, 0, 0.1, zF + 0.011).into(skin, 's_mag_body', sk);
  kit().box(W, 0.02, D, M.steel, 0, 0.01, zc).box(W - 0.04, 0.006, D - 0.04, M.steelDark, 0, plY, zc).into(skin, 's_mag_body');
  for (const sx of [-1, 1]) skin.add(box(W / 2 - 0.05, T - plY - 0.1, 0.006, M.glass, 's_mag_body', sx * W / 4, (T + plY) / 2 - 0.02, zF + 0.002));
  kit().box(W - 0.08, 0.006, 0.012, M.lightCool, 0, T - 0.07, zF - 0.03).into(skin, 's_mag_body');   // interior light
  // chamber colour strips over each door: red = meat, green = veg (the sim recolours them when staff switch a chamber)
  const tags = [-1, 1].map((sx) => { const t = box(0.3, 0.014, 0.004, new THREE.MeshStandardMaterial({ color: 0x333333, emissive: 0x000000, roughness: 0.4 }), 's_mag_divider', sx * W / 4, T - 0.04, zF + 0.022); skin.add(t); return t; });
  // insulated divider: the two chambers share no air, so veg never takes on the smell of lamb
  kit().box(0.036, T - plY - 0.03, D - 0.04, M.wool, 0, (T + plY) / 2, zc).into(mod, 's_mag_divider');
  kit().box(0.004, T - plY - 0.03, D - 0.04, M.steel, -0.02, (T + plY) / 2, zc).box(0.004, T - plY - 0.03, D - 0.04, M.steel, 0.02, (T + plY) / 2, zc)
    .box(0.3, 0.01, 0.64, M.steelDark, -W / 4 - 0.01, plY + 0.012, 0.02).box(0.3, 0.01, 0.64, M.steelDark, W / 4 + 0.01, plY + 0.012, 0.02)   // drip trays
    .into(mod, 's_mag_divider');
  co(mod, [0, T + 0.04, 0.2], 'Fridge: meat and veg apart', 's_mag_divider', 1);
  // insulated top with a narrow hatch over each rack's pick point. A hatch slides sideways just far enough for the
  // fork and one skewer, so little cold escapes, and nothing swings up into the robot's path under the rail.
  const hw = 0.13, hz0 = DIM.skRear - 0.07, hz1 = DIM.skFront + 0.07, hl = hz1 - hz0, hzc = (hz0 + hz1) / 2;
  const [lxL, lxR] = DIM.rack.lx, tk = kit(), tY = T - 0.01;
  tk.box(W / 2 + lxL - hw / 2, 0.04, D, M.steel, (-W / 2 + lxL - hw / 2) / 2, tY, zc)        // outer strips
    .box(W / 2 - lxR - hw / 2, 0.04, D, M.steel, (W / 2 + lxR + hw / 2) / 2, tY, zc)
    .box(lxR - lxL - hw, 0.04, D, M.steel, 0, tY, zc);                                         // centre strip
  for (const lx of [lxL, lxR]) tk.box(hw, 0.04, hz0 - zR, M.steel, lx, tY, (zR + hz0) / 2).box(hw, 0.04, zF - hz1, M.steel, lx, tY, (hz1 + zF) / 2);
  tk.into(skin, 's_mag_body', sk);
  const lids = [-1, 1].map((sx, ri) => {
    const lx = DIM.rack.lx[ri];
    const lid = new THREE.Group(); lid.position.set(lx, T + 0.016, hzc); lid.userData.x0 = lx; lid.userData.dx = sx * 0.135; mod.add(lid);
    kit().box(hw + 0.02, 0.008, hl + 0.02, M.steel, 0, 0, 0).box(0.012, 0.012, hl - 0.06, M.steelDark, -sx * (hw / 2 - 0.01), 0.008, 0)
      .box(0.03, 0.02, 0.02, M.steelDark, sx * 0.02, 0.012, -hl / 2 - 0.0).into(lid, 's_mag_lid');
    // guide rails along the hatch's travel, and a small linear actuator behind it
    const gx = lx + sx * 0.06;
    kit().box(0.3, 0.008, 0.012, M.alu, gx, T + 0.014, hz0 - 0.016).box(0.3, 0.008, 0.012, M.alu, gx, T + 0.014, hz1 + 0.016)
      .cyl(0.014, 0.2, M.alu, 'x', lx + sx * 0.1, T + 0.03, hz0 - 0.06, 14).cyl(0.005, 0.1, M.steel, 'x', lx - sx * 0.04, T + 0.03, hz0 - 0.06, 8)
      .box(0.03, 0.04, 0.04, M.black, lx + sx * 0.21, T + 0.03, hz0 - 0.06).into(mod, 's_mag_lid');
    return lid;
  });
  co(mod, [lxL, T + 0.03, hzc], 'Pick hatch (opens one slot only)', 's_mag_lid', 3);
  // refrigeration: one compressor in the plinth, an evaporator + fan + valve in each chamber
  const cool = new THREE.Group(); cool.userData.explode = V(0, -0.1, 0.4); mod.add(cool);
  const ck = kit().cyl(0.06, 0.09, M.black, 'y', 0.12, 0.08, 0.2, 20).add(new THREE.SphereGeometry(0.06, 20, 8, 0, PI * 2, 0, PI / 2), M.black, 0.12, 0.125, 0.2)
    .box(0.22, 0.15, 0.05, M.black, -0.12, 0.1, 0.3).box(0.06, 0.04, 0.1, M.black, 0.12, 0.03, 0.2);
  for (let i = 0; i < 10; i++) ck.box(0.002, 0.14, 0.055, M.alu, -0.22 + i * 0.022, 0.1, 0.33);
  ck.into(cool, 's_mag_cooling');
  const ek = kit();
  for (const sx of [-1, 1]) {
    ek.box(0.28, 0.08, 0.04, M.steelDark, sx * W / 4, T - 0.14, zR + 0.04);
    ek.cyl(0.03, 0.006, M.black, 'z', sx * W / 4, T - 0.14, zR + 0.062, 18); ek.cyl(0.008, 0.008, M.motorCap, 'z', sx * W / 4, T - 0.14, zR + 0.066, 10);
  }
  ek.into(cool, 's_mag_evap');
  co(cool, [W / 4, T - 0.07, zR + 0.06], 'Own cooling in each chamber', 's_mag_evap', 3, true);
  // a rotating rack (vertical carousel) per chamber: a chain loop at each end of the skewers, cradles hanging
  // between them. Any cradle holds any product of that chamber; the rack turns until the wanted skewer is at the top.
  const racks = [];
  const RK = DIM.rack, zcF = DIM.skFront + 0.03, zcR = DIM.skRear - 0.03, snake = VAR.rack === 'snake', SN = DIM.snake;
  const rPart = snake ? 's_mag_snake' : 's_mag_rack', { segs, P } = rackPath();
  RK.lx.forEach((lx, ri) => {
    const rg = new THREE.Group(); rg.userData.explode = V(0, 0.3 + ri * 0.08, 0); mod.add(rg);
    const pts = [], NS = snake ? 320 : 96;
    let y0 = 9, y1 = -9;
    for (let k = 0; k < NS; k++) { const q = rackPt(lx, k / NS * P); pts.push(V(q.x, q.y, 0)); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
    const loopCurve = new THREE.CatmullRomCurve3(pts, true);
    const fk = kit(), sk2 = kit();
    for (const z of [zcF, zcR]) {
      const tube = new THREE.TubeGeometry(loopCurve, snake ? 480 : 120, 0.004, 5, true); tube.translate(0, 0, z); fk.add(tube, M.black);
      const seen = new Set();
      for (const g of segs) {
        if (g.r === undefined || seen.has(g.cx + ',' + g.cy)) continue;
        seen.add(g.cx + ',' + g.cy);
        const wx = lx + g.cx, wy = g.cy;
        fk.add(new THREE.TorusGeometry(g.r - 0.008, 0.005, 6, snake ? 24 : 40), M.steelDark, wx, wy, z).cyl(snake ? 0.012 : 0.018, 0.02, M.motorCap, 'z', wx, wy, z, 12);
        for (let s2 = 0; s2 < 3; s2++) fk.box(0.006, 2 * g.r - 0.02, 0.004, M.steelDark, wx, wy, z, 0, 0, s2 * PI / 3);
        // a top turn of the snake sits on a short stub axle from the side frame, so a hanging skewer passes over it
        if (g.top) sk2.cyl(0.006, 0.04, M.alu, 'z', wx, wy, z + Math.sign(z) * 0.02, 10);
      }
    }
    fk.into(rg, rPart);
    // the wheels that carry no skewer over them share a through-axle (one of the bottom ones is driven)
    const axles = snake ? segs.filter((g) => g.r !== undefined && !g.top) : segs.filter((g) => g.r !== undefined).slice(0, 2);
    for (const g of axles) sk2.cyl(0.006, zcF - zcR + 0.05, M.alu, 'z', lx + g.cx, g.cy, (zcF + zcR) / 2, 10);
    for (const z of [zcF + 0.018, zcR - 0.018]) {
      if (snake) sk2.box(0.02, SN.yR - SN.yB + 0.06, 0.006, M.steel, lx, (SN.yR + SN.yB) / 2 - 0.03, z).box(0.3, 0.014, 0.006, M.steel, lx, SN.yB, z).box(0.3, 0.014, 0.006, M.steel, lx, SN.yR - SN.r, z).box(0.12, 0.014, 0.006, M.steel, lx, SN.yT, z);
      else sk2.box(0.02, 2 * RK.hh + 0.04, 0.006, M.steel, lx, RK.yc, z);
    }
    sk2.into(rg, rPart);
    // the 42 cradles of a rack are one instanced mesh (one draw call); main.js moves each instance along the chain.
    // cradles[i] is a plain transform holder for cradle i (not in the scene)
    const ck2 = kit();
    for (const z of [DIM.skFront - 0.012, DIM.skRear + 0.012]) {
      ck2.box(0.004, 0.034, 0.004, M.steel, 0, -0.017, z);
      ck2.box(0.004, 0.016, 0.004, M.steel, -0.007, -0.034, z, 0, 0, 0.6).box(0.004, 0.016, 0.004, M.steel, 0.007, -0.034, z, 0, 0, -0.6);
    }
    const [one] = ck2.into(new THREE.Group(), rPart);
    const cradleMesh = new THREE.InstancedMesh(one.geometry, one.material, RK.n);
    Object.assign(cradleMesh.userData, one.userData); cradleMesh.castShadow = cradleMesh.receiveShadow = true;
    // fixed bounds around the whole loop, so culling and taps stay right while the cradles move
    cradleMesh.boundingSphere = new THREE.Sphere(V(lx, (y0 + y1) / 2, (zcF + zcR) / 2), Math.hypot((y1 - y0) / 2, 0.16, (zcF - zcR) / 2) + 0.05);
    rg.add(cradleMesh);
    // the blades of the skewers sitting in this rack, all in one draw call; main.js fills the instances and hides
    // each skewer's own blade while it hangs here
    const bladeMesh = new THREE.InstancedMesh(skewerBladeGeo(), M.steel.clone(), RK.n);
    bladeMesh.userData.part = 's_skewers'; bladeMesh.castShadow = false; bladeMesh.receiveShadow = true;
    bladeMesh.boundingSphere = cradleMesh.boundingSphere.clone(); bladeMesh.raycast = () => {};
    rg.add(bladeMesh);
    const cradles = Array.from({ length: RK.n }, () => new THREE.Object3D());
    const mx = snake ? lx + SN.run[3] - SN.r : lx, my = snake ? SN.yB : RK.yc - RK.hh;
    const mot = stepper('s_mag_drive', 0.057, 0.056, '-z', 0.05); mot.position.set(mx, my, zcR - 0.06); rg.add(mot);
    const sx = snake ? lx + 0.07 : lx + RK.r + 0.02, sy = snake ? SN.yR + 0.02 : RK.yc + RK.hh;
    kit().box(0.016, 0.022, 0.012, M.black, sx, sy, zcR - 0.02).cyl(0.003, 0.003, M.red, 'z', sx, sy, zcR - 0.013, 8).into(rg, 's_mag_sensors');
    const anchor = new THREE.Object3D(); anchor.position.set(lx, rackPt(lx, 0).y - RK.drop, 0); rg.add(anchor);
    racks.push({ lx, cradles, cradleMesh, bladeMesh, anchor, group: rg, P, lid: lids[ri], tag: tags[ri] });
  });
  co(mod, [RK.lx[0], RK.yc, zcF + 0.04], snake ? `Snake rack: ${RK.n} skewers a chamber` : 'Rotating rack (any skewer, any slot)', rPart, 2, true);
  if (first && VAR.ctl === 'none') {
    // no cabinet at the left end: a second E-stop on the fridge's end wall, so nobody runs the length of the line
    kit().box(0.04, 0.08, 0.08, M.yellow, -W / 2 - 0.02, 1.0, zF - 0.08).into(mod, 's_estop2');
    kit().add(MUSH(), M.red, -W / 2 - 0.04, 1.0, zF - 0.08, 0, 0, PI / 2).into(mod, 's_estop2');
    co(mod, [-W / 2 - 0.05, 1.05, zF - 0.08], 'Second E-stop', 's_estop2', 2);
  }
  mod.userData.racks = racks; mod.userData.lids = lids;
  return mod;
}

// ---------- pass (heated shelves where finished orders wait) ----------
function pass(x0, nG, callouts) {
  const W = DIM.wP, cx = x0 + W / 2, zF = DIM.depthF, zR = DIM.depthR, D = zF - zR, zc = (zF + zR) / 2;
  const mod = new THREE.Group(); mod.position.x = cx; mod.userData.module = 'P';
  const sk = { skin: true };
  kit()
    .box(W, DIM.baseTop, 0.012, M.steel, 0, DIM.baseTop / 2, zF)
    .box(W, 1.25, 0.012, M.steel, 0, 0.625, zR)
    .box(0.012, 1.25, D, M.steel, -W / 2 + 0.006, 0.625, zc)
    .box(0.012, 0.86, D, M.steel, W / 2 - 0.006, 0.43, zc)                         // right wall below the port
    .box(0.012, 0.05, D, M.steel, W / 2 - 0.006, 1.225, zc)                        // above the port
    .box(0.012, 0.34, -0.36 - zR, M.steel, W / 2 - 0.006, 1.03, (zR - 0.36) / 2)
    .box(0.012, 0.34, zF - 0.36, M.steel, W / 2 - 0.006, 1.03, (zF + 0.36) / 2)
    .box(W, 0.012, D, M.steel, 0, 1.25, zc)
    .into(mod, 's_pass_body', sk);
  // output port: the right end of the line is open for add-on modules (wrap, sauce, packing) that take the ready
  // skewers from here. Until one is fitted, a clear cover closes it. Mounting rails + a power/data/water plate.
  const port = outPort(mod, W, 's_out_port', true);
  callouts.push({ obj: mod, pos: [W / 2 + 0.02, 1.38, 0], text: 'Output port: add-on modules attach here', part: 's_out_port', pri: 1 });
  // no heat lamps: the pass is kept warm only by the listed silicone pads under the tiers (doc1 removed two drawn
  // lamps that had no part behind them; real overhead warmers would not fit the 130 mm over the top tier)
  const anchors = []; const leds = [];
  DIM.passY.forEach((y, tier) => {
    const shelf = new THREE.Group(); shelf.userData.explode = V(0, tier * 0.15, 0.1); mod.add(shelf);
    const sk2 = kit().box(W - 0.02, 0.006, 0.7, M.steel, 0, y - 0.04, 0.0).box(W - 0.02, 0.03, 0.006, M.steel, 0, y - 0.03, 0.352);
    for (let i = 0; i < 6; i++) {
      const x = -W / 2 + 0.04 + i * 0.056;
      // V cradles front and back that hold a skewer
      for (const z of [DIM.skRear + 0.04, DIM.skFront - 0.04]) { sk2.box(0.004, 0.03, 0.004, M.steel, x - 0.006, y - 0.022, z, 0, 0, 0.35); sk2.box(0.004, 0.03, 0.004, M.steel, x + 0.006, y - 0.022, z, 0, 0, -0.35); }
    }
    sk2.into(shelf, 's_pass_body');
    kit().box(W - 0.04, 0.003, 0.6, M.heater, 0, y - 0.045, 0.0).into(shelf, 's_pass_heater');
    kit().box(W - 0.02, 0.012, 0.006, M.black, 0, y - 0.03, 0.357).into(shelf, 's_pass_leds');
    for (let i = 0; i < 6; i++) {
      const x = -W / 2 + 0.04 + i * 0.056;
      const a = new THREE.Object3D(); a.position.set(x, y, 0); shelf.add(a); anchors.push(a);
      const led = box(0.04, 0.008, 0.004, M.led, 's_pass_leds', x, y - 0.03, 0.361); shelf.add(led); leds.push(led);
    }
  });
  callouts.push({ obj: mod, pos: [-0.05, 1.3, 0.3], text: 'Finished orders shelf', part: 's_pass_body', pri: 2 });
  mod.userData.anchors = anchors; mod.userData.leds = leds; mod.userData.port = port;
  if (VAR.ctl === 'none') {
    // no cabinet: the empty base under the shelves becomes the control bay. Water at the bottom, a sealed shelf over
    // it, the electronics above that, and an insulated ceiling under the warm shelves. A filtered fan pulls cool air
    // in at the front; the E-stop sits on the front, the screen on a post over the pass.
    Object.assign(mod.userData, waterBay(mod, W, zF, nG, callouts));
    kit().box(W - 0.024, 0.01, D - 0.024, M.steel, 0, 0.465, zc).box(W, 0.012, 0.018, M.steelDark, 0, 0.465, zF + 0.01)
      .box(W - 0.024, 0.02, D - 0.024, M.white, 0, 0.765, zc).into(mod, 's_pass_bay');
    kit().box(0.11, 0.11, 0.006, M.vent, 0.09, 0.6, zF + 0.008).box(0.12, 0.12, 0.004, M.black, 0.09, 0.6, zF + 0.004)
      .cyl(0.045, 0.025, M.black, 'z', 0.09, 0.6, zF - 0.02, 20).into(mod, 's_pass_bay');
    callouts.push({ obj: mod, pos: [0.09, 0.66, zF + 0.02], text: 'Control bay (fan + filter)', part: 's_pass_bay', pri: 1 });
    const inner = new THREE.Group(); inner.userData.explode = V(0, 0, 0.5); mod.add(inner);
    electronics(inner, { pi: 0.71, psu: [0.5, 0.56], sw: 0.63 });
    kit().box(0.08, 0.08, 0.04, M.yellow, -0.09, 0.62, zF + 0.02).into(mod, 's_estop');
    kit().add(MUSH(), M.red, -0.09, 0.62, zF + 0.04, PI / 2).into(mod, 's_estop');
    callouts.push({ obj: mod, pos: [-0.09, 0.62, zF + 0.075], text: 'Emergency stop', part: 's_estop', pri: 3 });
    // touch screen on a short post at the front of the pass roof, tilted to the staff
    kit().cyl(0.012, 0.1, M.steelDark, 'y', 0, 1.3, zF - 0.05, 10).box(0.08, 0.008, 0.06, M.steelDark, 0, 1.26, zF - 0.05).into(mod, 's_screen_post');
    const sg = new THREE.Group(); sg.position.set(0, 1.42, zF - 0.035); sg.rotation.x = -0.3; mod.add(sg);
    kit().box(0.25, 0.165, 0.016, M.black, 0, 0, 0).into(sg, 's_touch');
    sg.add(box(0.232, 0.145, 0.002, M.screen, 's_touch', 0, 0, 0.009));
    callouts.push({ obj: mod, pos: [0, 1.52, zF], text: 'Touchscreen on the pass', part: 's_touch', pri: 1 });
  }
  return mod;
}

// red mushroom head of an E-stop, pointing up its local y
const MUSH = () => new THREE.LatheGeometry([[0.0001, 0.03], [0.018, 0.029], [0.026, 0.024], [0.03, 0.016], [0.03, 0.01], [0.012, 0.008], [0.012, 0], [0.0001, 0]].map(([a, b]) => new THREE.Vector2(a, b)), 20);

// Water bay at the bottom of the cabinet (or of the pass with no cabinet), 465 mm high. One layout for every version, so
// the second pressure tank can be added later without moving anything. Back to front: the 22.7 L water tank standing on
// its end (ICON WT2474, 203 x 305 x 406 mm), the place of pressure tank 1, the place of pressure tank 2, the 24 V pump.
// A pressure tank is a Water Worker HT-4B: 279 mm across, 391 mm tall, its 3/4" connection at the bottom and its air valve
// on top, as the maker shows it. Each one stands in a steel ring on legs, over a 3/4" steel pipe that runs along the floor
// to the front: there it meets the pump line (through a check valve), the relief valve, the gauge and the red hand valve.
export const TANK = { y0: 0.014, h: 0.398, s0: 0.04, s1: 0.392, cap: [0.118, 0.42] }; // water tank inside, sight strip, filler cap (x, y)
const PT = { r: 0.1397, z: [-0.087, 0.2], pipe: 0.025, y0: 0.069, y1: 0.435, dome: 0.065 };
function waterBay(mod, W, zF, nG, callouts) {
  const nP = pressTanks(nG), press = nP > 0;
  const wat = new THREE.Group(); wat.userData.explode = V(0, 0, 0.45); mod.add(wat);
  const tankMat = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.7, transparent: true, opacity: 0.55, depthWrite: false });
  const wz = -0.385, [cx, cy] = TANK.cap;
  wat.add(box(0.203, 0.406, 0.305, tankMat, 's_water_tank', 0, 0.213, wz));
  // filler: cap at the front, 3/4" hose over the pressure tanks, down into the tank's front face; sight strip; its hose
  kit().cyl(0.024, 0.03, M.blue, 'z', cx, cy, zF + 0.012, 18).cyl(0.0125, zF + 0.205, M.white, 'z', cx, cy, (zF - 0.205) / 2, 10)
    .cyl(0.0125, 0.045, M.white, 'y', cx, cy - 0.022, -0.205, 10).cyl(0.0125, 0.04, M.white, 'x', cx - 0.02, 0.385, -0.205, 10).cyl(0.0125, 0.03, M.white, 'z', 0.085, 0.385, -0.219, 10)
    .box(0.02, 0.36, 0.008, M.steelDark, -0.1, 0.215, zF + 0.008).into(wat, 's_water_tank');
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x4a9be0, roughness: 0.2, transparent: true, opacity: 0.75 });
  const waterLevel = box(0.193, 1, 0.295, waterMat, 's_water_tank', 0, TANK.y0, wz); waterLevel.geometry.translate(0, 0.5, 0); wat.add(waterLevel);
  const waterSight = box(0.01, 1, 0.004, waterMat, 's_water_tank', -0.1, TANK.s0, zF + 0.013); waterSight.geometry.translate(0, 0.5, 0); wat.add(waterSight);
  callouts.push({ obj: mod, pos: [-0.1, 0.4, zF + 0.02], text: 'Water tank (mist + emergency)', part: 's_water_tank', pri: 1 });
  // pump at the front: on the floor, or on a small bracket over the pressure pipe. Suction hose along the floor on the left
  // (it also feeds the sight strip); its outlet hose above it, back to the riser of the water line.
  const px = -0.045, py = press ? 0.108 : 0.057, pz = 0.398, bx = -0.125;
  const pk = kit().cyl(0.033, 0.11, M.black, 'x', px + 0.04, py, pz, 18).box(0.07, 0.09, 0.08, M.black, px - 0.05, py, pz)
    .cyl(0.006, 0.6, M.blue, 'z', bx, 0.035, 0.07, 8).cyl(0.006, 0.03, M.blue, 'x', bx + 0.012, 0.035, -0.23, 8).cyl(0.006, py - 0.035, M.blue, 'y', bx, (py + 0.035) / 2, 0.37, 8)
    .cyl(0.006, 0.075, M.blue, 'z', bx, 0.035, 0.405, 8).cyl(0.006, 0.025, M.blue, 'x', -0.112, 0.035, 0.44, 8)
    .cyl(0.006, 0.85, M.blue, 'z', bx, 0.078, -0.015, 8).cyl(0.006, 0.19, M.blue, 'y', bx, 0.17, -0.44, 8).cyl(0.006, 0.06, M.blue, 'z', bx, 0.26, -0.47, 8);
  if (press) pk.box(0.18, 0.004, 0.085, M.steelDark, px, 0.057, pz).box(0.004, 0.055, 0.085, M.steelDark, px - 0.088, 0.029, pz).box(0.004, 0.055, 0.03, M.steelDark, px + 0.088, 0.029, pz - 0.03);
  pk.into(wat, 's_water_pump');
  let valve = null, needle = null;
  if (press) {
    const tk = kit(), zs = PT.z.slice(0, nP), zc = 0.4;
    for (const z of zs) {
      const dome = (k) => { const g = new THREE.SphereGeometry(PT.r, 32, 10, 0, PI * 2, 0, PI / 2); g.scale(1, k * PT.dome / PT.r, 1); if (k < 0) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } g.computeVertexNormals(); } return g; };
      tk.cyl(PT.r, PT.y1 - PT.y0 - 2 * PT.dome, M.red, 'y', 0, (PT.y0 + PT.y1) / 2, z, 32).add(dome(1), M.red, 0, PT.y1 - PT.dome, z).add(dome(-1), M.red, 0, PT.y0 + PT.dome, z)
        .cyl(0.012, 0.01, M.black, 'y', 0, PT.y1 + 0.004, z, 12)                                                                      // air valve cap
        .cyl(PT.r + 0.0015, 0.02, M.steelDark, 'y', 0, 0.26, z, 32)                                                                   // strap to the frame
        .cyl(0.0133, 0.03, M.steel, 'y', 0, 0.055, z, 12).cyl(0.0175, 0.066, M.steel, 'z', 0, PT.pipe, z, 14).cyl(0.0175, 0.02, M.steel, 'y', 0, 0.04, z, 14)  // connection + tee
        .cyl(0.021, 0.045, M.steel, 'z', 0, PT.pipe, z + 0.143, 8);                                                                   // union: the tank pulls out for its yearly air check
      const ring = new THREE.TorusGeometry(0.1, 0.004, 8, 36); tk.add(ring, M.steelDark, 0, 0.086, z, PI / 2);
      for (const a of [PI / 4, 3 * PI / 4, 5 * PI / 4, 7 * PI / 4]) tk.cyl(0.004, 0.084, M.steelDark, 'y', 0.1 * Math.cos(a), 0.043, z + 0.1 * Math.sin(a), 8);
    }
    tk.cyl(0.0133, zc - PT.z[0], M.steel, 'z', 0, PT.pipe, (zc + PT.z[0]) / 2, 12).into(wat, 's_press_tank');
    if (nP > 1) callouts.push({ obj: mod, pos: [0, 0.3, PT.z[1] + 0.1], text: 'Pressure tank 2', part: 's_press_tank', pri: 1, inside: true });
    callouts.push({ obj: mod, pos: [0, 0.3, PT.z[0] + 0.1], text: nP > 1 ? 'Pressure tank 1' : 'Pressure tank', part: 's_press_tank', pri: 1, inside: true });
    // relief valve on the same pipe, with no shut-off between it and the tanks; its drain points at the floor
    kit().cyl(0.0133, 0.05, M.steel, 'x', -0.03, PT.pipe, zc, 12).box(0.03, 0.028, 0.028, M.brass, -0.066, PT.pipe, zc).cyl(0.01, 0.03, M.brass, 'x', -0.094, PT.pipe, zc, 12).cyl(0.007, 0.014, M.brass, 'y', -0.066, 0.008, zc, 10)
      .into(wat, 's_press_relief');
    callouts.push({ obj: mod, pos: [-0.07, 0.05, zc + 0.02], text: 'Relief valve', part: 's_press_relief', pri: 3, inside: true });
    // gauge on the front, on a thin tube from the riser: its needle follows the stored pressure
    kit().cyl(0.026, 0.012, M.steelDark, 'z', -0.04, 0.3, zF + 0.012, 24).cyl(0.022, 0.002, M.white, 'z', -0.04, 0.3, zF + 0.019, 24)
      .cyl(0.003, 0.115, M.steelDark, 'x', 0.018, 0.172, 0.418, 8).cyl(0.003, 0.128, M.steelDark, 'y', -0.04, 0.236, 0.418, 8).cyl(0.003, 0.04, M.steelDark, 'z', -0.04, 0.3, 0.436, 8)
      .into(wat, 's_hand_valve');
    needle = new THREE.Group(); needle.position.set(-0.04, 0.3, zF + 0.021); wat.add(needle);
    kit().box(0.002, 0.018, 0.001, M.red, 0, 0.007, 0).cyl(0.003, 0.002, M.black, 'z', 0, 0, 0, 10).into(needle, 's_hand_valve');
    callouts.push({ obj: mod, pos: [-0.04, 0.33, zF + 0.03], text: 'Pressure gauge: stored water ready', part: 's_hand_valve', pri: 2 });
    // red quarter-turn hand valve: a lever that points up when closed and swings flat when pulled. Fed from the pipe on the
    // floor; its outlet drops beside the tanks, runs to the back under their round bottoms, and joins the pipe to the grills.
    kit().cyl(0.0133, 0.075, M.steel, 'x', 0.0375, PT.pipe, zc, 12).cyl(0.0107, 0.16, M.red, 'y', 0.075, 0.1, zc, 10).cyl(0.0107, 0.045, M.red, 'z', 0.075, 0.186, zc + 0.022, 10)
      .box(0.05, 0.05, 0.03, M.brass, 0.06, 0.2, zF + 0.006).cyl(0.007, 0.05, M.red, 'x', 0.106, 0.2, zF - 0.015, 8).cyl(0.007, 0.13, M.red, 'y', 0.13, 0.135, zF - 0.015, 8)
      .cyl(0.007, zF + 0.365, M.red, 'z', 0.13, 0.07, (zF - 0.395) / 2, 8).cyl(0.007, 0.13, M.red, 'y', 0.13, 0.135, -0.38, 8)
      .into(wat, 's_hand_valve');
    valve = new THREE.Group(); valve.position.set(0.06, 0.2, zF + 0.03); wat.add(valve);
    kit().cyl(0.012, 0.02, M.red, 'z', 0, 0, 0, 14).box(0.016, 0.11, 0.012, M.red, 0, 0.05, 0.008).box(0.026, 0.026, 0.016, M.red, 0, 0.105, 0.008).into(valve, 's_hand_valve');
    callouts.push({ obj: mod, pos: [0.06, 0.32, zF + 0.04], text: 'Red hand valve: water to every grill, no power', part: 's_hand_valve', pri: 1 });
    // pump line into the pressure pipe, through the check valve: the pump charges the tanks, the mist cannot drain them
    kit().box(0.02, 0.02, 0.03, M.brass, 0.045, 0.06, 0.352).cyl(0.006, 0.05, M.blue, 'y', 0.045, 0.085, 0.352, 8).cyl(0.006, 0.045, M.blue, 'x', 0.022, 0.108, 0.352, 8).cyl(0.006, 0.03, M.steel, 'y', 0.045, 0.04, 0.352, 8).cyl(0.006, 0.045, M.steel, 'x', 0.022, 0.028, 0.352, 8)
      .into(wat, 's_hand_valve');
  }
  return { waterLevel, waterSight, valve, needle };
}

// the computer, the two 24 V supplies and the breakers; y = heights of the computer, the two supplies and the DIN rail
function electronics(inner, { pi: py, psu, sw: wy }) {
  const pi = new THREE.Group(); inner.add(pi); pi.position.set(-0.06, py, 0.0);
  pcbKit(kit(), 0.085, 0.056, { chips: 3, usb: true, caps: 1 }).into(pi, 's_host');
  const hat = new THREE.Group(); inner.add(hat); hat.position.set(-0.06, py + 0.02, 0.0); pcbKit(kit(), 0.085, 0.056, { chips: 2, caps: 0, term: false, mat: M.pcbBlue }).into(hat, 's_ai_hat');
  kit().box(0.02, 0.006, 0.02, M.alu, -0.06, py + 0.027, 0.0).into(inner, 's_ai_hat');
  const nv = new THREE.Group(); inner.add(nv); nv.position.set(-0.06, py - 0.018, 0.0); pcbKit(kit(), 0.085, 0.056, { chips: 4, caps: 0, term: false, mat: M.chip }).into(nv, 's_nvme');
  kit().box(0.05, 0.015, 0.025, M.black, 0.07, py, 0.0).box(0.012, 0.008, 0.01, M.motorCap, 0.04, py, 0.0).into(inner, 's_can_adapter');
  const ps = kit();
  for (const y of psu) { ps.box(0.2, 0.04, 0.12, M.alu, 0, y, -0.1); ps.box(0.19, 0.03, 0.002, M.vent, 0, y, -0.039); ps.box(0.08, 0.012, 0.012, M.chip, -0.05, y + 0.012, -0.035); }
  ps.into(inner, 's_psu');
  const swk = kit().box(0.2, 0.035, 0.008, M.motorCap, 0, wy, 0.06);
  for (let i = 0; i < 5; i++) { swk.box(0.018, 0.08, 0.06, i < 2 ? M.white : M.plastic, -0.08 + i * 0.03, wy, 0.1); swk.box(0.006, 0.014, 0.01, i < 2 ? M.blue : M.white, -0.08 + i * 0.03, wy + 0.01, 0.133); }
  swk.into(inner, 's_switchgear');
  kit().box(0.03, 0.08, 0.06, M.yellow, 0.08, wy, 0.1).into(inner, 's_estop');
}

// signal tower: a 24 V LED stack light (green / amber / red) with a pulsing buzzer on top, on a short pole standing
// on the hood, so staff see it from anywhere in the kitchen. main.js drives the lamps (each has its own material)
// and the halo; being referenced from userData keeps them out of the static batch.
let GLOW_TX = null;
function glowTex() {
  return GLOW_TX || (GLOW_TX = canvasTex(64, 64, (g, w, h) => {
    const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, w, h);
  }));
}
function stackLight(parent, x, y, z, callouts) {
  const part = 's_beacon', pole = 0.15, seg = 0.052;
  kit().cyl(0.035, 0.01, M.steelDark, 'y', x, y + 0.005, z, 20).cyl(0.01, pole, M.steel, 'y', x, y + pole / 2, z, 12)
    .cyl(0.031, 0.03, M.black, 'y', x, y + pole + 0.015, z, 24).into(parent, part);
  const y0 = y + pole + 0.03, lamps = {};
  [['green', 0x0d3d1c, 0x22ff66], ['amber', 0x4d3307, 0xffa020], ['red', 0x420d08, 0xff2a1a]].forEach(([k, col, em], i) => {
    const m = cyl(0.03, seg - 0.004, new THREE.MeshStandardMaterial({ color: col, emissive: em, emissiveIntensity: 0.05, roughness: 0.35, metalness: 0, toneMapped: false }), part, 'y', x, y0 + seg / 2 + i * seg, z, 24);
    parent.add(m); lamps[k] = m;
    kit().cyl(0.031, 0.004, M.steelDark, 'y', x, y0 + i * seg, z, 24).into(parent, part);
  });
  const yb = y0 + 3 * seg;
  kit().cyl(0.031, 0.004, M.steelDark, 'y', x, yb, z, 24).cyl(0.031, 0.04, M.black, 'y', x, yb + 0.022, z, 24)       // buzzer
    .cyl(0.014, 0.006, M.steelDark, 'y', x, yb + 0.045, z, 16).into(parent, part);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0xff2a1a, transparent: true, opacity: 0, depthWrite: false, depthTest: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  glow.scale.setScalar(0.5); glow.position.set(x, y0 + 1.5 * seg, z); glow.raycast = () => {}; glow.renderOrder = 5; parent.add(glow);
  callouts.push({ obj: parent, pos: [x, yb + 0.07, z], text: 'Signal tower + buzzer', part, pri: 1 });
  return { lamps, glow, y0, seg };
}

// ---------- control cabinet ----------
function control(x0, nG, callouts) {
  const W = DIM.wC, cx = x0 + W / 2, zF = DIM.depthF, zR = DIM.depthR, D = zF - zR, zc = (zF + zR) / 2;
  const mod = new THREE.Group(); mod.position.x = cx; mod.userData.module = 'C';
  const sk = { skin: true };
  kit()
    .box(W, 1.4, 0.012, M.steel, 0, 0.7, zF)
    .box(W, 1.4, 0.012, M.steel, 0, 0.7, zR)
    .box(0.012, 1.4, D, M.steel, -W / 2, 0.7, zc)
    .box(0.012, 1.4, D, M.steel, W / 2, 0.7, zc)
    .box(0.014, 0.12, 0.02, M.steelDark, W / 2 - 0.03, 0.7, zF + 0.014)       // door handle
    .box(0.02, 0.06, 0.016, M.steelDark, -W / 2 + 0.008, 1.2, zF + 0.008)     // hinges
    .box(0.02, 0.06, 0.016, M.steelDark, -W / 2 + 0.008, 0.25, zF + 0.008)
    .into(mod, 's_cabinet', sk);
  kit().box(W - 0.08, 0.1, 0.002, M.vent, 0, 0.6, zF + 0.007).into(mod, 's_cabinet', sk);
  kit().box(W, 0.012, D, M.steel, 0, 1.4, zc).box(W - 0.024, 0.01, D - 0.024, M.steel, 0, 0.47, zc)          // roof + sealed shelf over the water bay
    .box(W, 0.012, 0.018, M.steelDark, 0, 0.47, zF + 0.01).into(mod, 's_cabinet');
  const bay = waterBay(mod, W, zF, nG, callouts);
  // touch screen with bezel
  kit().box(0.25, 0.165, 0.016, M.black, 0, 1.15, zF + 0.01).into(mod, 's_touch');
  const scr = box(0.232, 0.145, 0.002, M.screen, 's_touch', 0, 1.15, zF + 0.019); mod.add(scr);
  callouts.push({ obj: mod, pos: [0, 1.25, zF + 0.02], text: 'Control cabinet + touchscreen', part: 's_touch', pri: 1 });
  // e-stop: yellow housing, red mushroom head
  kit().box(0.08, 0.08, 0.04, M.yellow, 0, 0.95, zF + 0.02).into(mod, 's_estop');
  kit().add(MUSH(), M.red, 0, 0.95, zF + 0.04, PI / 2).into(mod, 's_estop');
  callouts.push({ obj: mod, pos: [0, 0.95, zF + 0.075], text: 'Emergency stop', part: 's_estop', pri: 3 });
  const inner = new THREE.Group(); inner.userData.explode = V(0, 0, 0.5); mod.add(inner);
  // Raspberry Pi 5 with AI hat, NVMe, CAN dongle; two 24 V supplies; DIN rail with breakers / RCD / contactor
  electronics(inner, { pi: 1.0, psu: [0.72, 0.64], sw: 0.84 });
  kit().box(0.04, 0.03, 0.02, M.white, 0.0, 1.33, zF - 0.03).cyl(0.008, 0.004, M.vent, 'z', 0.0, 1.33, zF - 0.018, 12).into(mod, 's_gas_sensors');
  Object.assign(mod.userData, bay);
  return mod;
}

// ---------- toppings module: the first add-on, bolted to the pass's output port ----------
// The robot lays a finished skewer in the strip cradle; a pusher slides the pieces off the tip and a chute lays them
// in a paper tray. The tray rides a twin-belt conveyor under six chilled hoppers (each dose weighed), two spice
// shakers and a six-sauce nozzle, then waits at the right end. That end is the same output port as the pass, so the
// next add-on (lavash wrap, lidding, packing) bolts on there and takes the tray instead of a person.
// Every station has the same shape: the tray stops, a scale under it lifts it off the belts, the station doses until
// the scale reads the target, the tray goes on. A new step later is a new station of that shape.
export const POST = {
  w: 1.2,
  beltY: 0.86,                      // top of the belts = bottom of the tray
  stripX: -0.38, stripY: 1.1,       // strip cradle (module-local x) and the skewer axis height in it
  tz: -0.06,                        // tray centre z on the belts
  tray: [0.19, 0.045, 0.28],        // tray x, height, z
  hopX: [-0.22, -0.14, -0.06, 0.02, 0.1, 0.18],
  finX: 0.3,                        // spices + sauces
  outX: 0.5,                        // pickup, and the hand-over to the next add-on
  binX: -0.54,
  gan: 0.32,                        // gantry segment this module carries, so the robot reaches the strip cradle
  perTray: 3,                       // skewers per tray
  tops: [
    { id: 'onion', name: 'Onion rings', g: 40, cap: 1500, pal: ['#efe1ea', '#a2457f', '#fff7fb', '#c9a0bd'] },
    { id: 'herbs', name: 'Parsley + cilantro', g: 12, cap: 450, pal: ['#3f8a2e', '#2f6d22', '#6fb04a', '#24521a'] },
    { id: 'pickles', name: 'Pickled cucumbers', g: 40, cap: 1500, pal: ['#6b8a2e', '#c8d48a', '#3e5a1a', '#8aa040'] },
    { id: 'pepper', name: 'Pickled peppers', g: 30, cap: 1100, pal: ['#b9c23a', '#8ea02a', '#e0e070', '#6f8a1a'] },
    { id: 'tomcuc', name: 'Tomato + cucumber', g: 60, cap: 2000, pal: ['#d2432a', '#9cc25a', '#f0e0b0', '#a82818'] },
    { id: 'pomegranate', name: 'Pomegranate seeds', g: 20, cap: 800, pal: ['#9e1430', '#c8284a', '#6a0a1c', '#f06080'] },
  ],
  spices: [
    { id: 'sumac', name: 'Sumac', g: 1.5, cap: 300, pal: ['#7a1e24', '#5a141a', '#9a3030'] },
    { id: 'chilli', name: 'Chilli flakes', g: 1, cap: 300, pal: ['#c8321a', '#f0d060', '#8a1a10'] },
  ],
  sauces: [
    { id: 'ketchup', name: 'Ketchup', col: 0xb3201a },
    { id: 'mayo', name: 'Mayonnaise', col: 0xf1e6c2 },
    { id: 'garlic', name: 'Garlic yoghurt (matsun)', col: 0xfbfaf4 },
    { id: 'adjika', name: 'Spicy tomato (adjika / ezme)', col: 0xc4471f },
    { id: 'narsharab', name: 'Pomegranate sauce (narsharab)', col: 0x4a0f1c },
    { id: 'tkemali', name: 'Tkemali (sour plum)', col: 0x8f8a2c },
  ],
  sauceMl: 30, sauceCap: 5000, trayCap: 60, binCap: 40,
};
function speckleTex(pal) {
  return canvasTex(64, 64, (g, w, h) => {
    g.fillStyle = pal[0]; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) { g.fillStyle = pal[1 + (i % (pal.length - 1))]; const s = 1 + Math.random() * 3.5; g.fillRect(Math.random() * w, Math.random() * h, s, s * (0.5 + Math.random())); }
  });
}
// the same output port at the right end of the pass and of every add-on: rails, a power/data/water plate, and a
// clear cover while nothing is attached
function outPort(mod, W, part, covered) {
  const port = new THREE.Group(); port.userData.explode = V(0.25, 0, 0); mod.add(port);
  const pk = kit()
    .box(0.02, 0.02, 0.76, M.steelDark, W / 2 + 0.004, 1.21, 0).box(0.02, 0.02, 0.76, M.steelDark, W / 2 + 0.004, 0.85, 0)
    .box(0.02, 0.38, 0.02, M.steelDark, W / 2 + 0.004, 1.03, -0.37).box(0.02, 0.38, 0.02, M.steelDark, W / 2 + 0.004, 1.03, 0.37);
  for (const y of [0.78, 1.3]) pk.add(extrude(tslotShape(0.03, 0.03, 0.03), 0.8, 1), M.alu, W / 2 + 0.017, y, -0.05);
  pk.box(0.012, 0.1, 0.14, M.steelDark, W / 2 + 0.008, 0.62, -0.3);
  pk.into(port, part);
  kit().cyl(0.012, 0.016, M.black, 'x', W / 2 + 0.02, 0.645, -0.34, 12).cyl(0.012, 0.016, M.termGreen, 'x', W / 2 + 0.02, 0.645, -0.3, 12).cyl(0.012, 0.016, M.blue, 'x', W / 2 + 0.02, 0.645, -0.26, 12).into(port, part);
  if (covered) { const c = box(0.004, 0.34, 0.72, M.glass, part, W / 2 + 0.012, 1.03, 0); port.add(c); port.userData.cover = c; }
  return port;
}
// a paper tray (kraft, flared walls) with the order's colour on a label at the front
export function makeTray(color) {
  const [w, h, d] = POST.tray, t = 0.002, g = new THREE.Group();
  if (!GEO.tray) {
    const k = [];
    const b = new THREE.BoxGeometry(w - 0.02, t, d - 0.02); b.translate(0, t / 2, 0); k.push(b);
    for (const s of [1, -1]) {
      const fz = new THREE.BoxGeometry(w, h, t); place(fz, 0, h / 2, s * (d / 2 - 0.006), s * 0.18, 0, 0); k.push(fz);
      const fx = new THREE.BoxGeometry(t, h, d); place(fx, s * (w / 2 - 0.006), h / 2, 0, 0, 0, -s * 0.18); k.push(fx);
    }
    GEO.tray = mergeAll(k);
  }
  g.add(tag(new THREE.Mesh(GEO.tray, M.kraft), 't_tray_mag'));
  const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.022), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }));
  lab.position.set(-0.04, h * 0.55, d / 2 + 0.002); lab.rotation.x = -0.18; tag(lab, 't_label'); g.add(lab);
  const st = new THREE.Mesh(new THREE.PlaneGeometry(0.018, 0.022), new THREE.MeshStandardMaterial({ color, roughness: 0.6 }));
  st.position.set(-0.066, h * 0.55, d / 2 + 0.0025); st.rotation.x = -0.18; tag(st, 't_label'); g.add(st);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; } });
  return g;
}
// what a hopper or shaker drops into a tray, in tray coordinates on top of the meat; a few shared variants per kind
const TOP_GEN = {
  onion() { const k = []; for (let i = 0; i < 8; i++) { const r = rr(0.009, 0.014); const g = new THREE.TorusGeometry(r, 0.0017, 5, 18); place(g, rr(-0.07, 0.07), rr(0, 0.006), rr(-0.11, 0.11), PI / 2 + rr(-0.4, 0.4), 0, rr(-0.4, 0.4)); paint(g, (x, y, z) => (hash3(x, y, z) > 0.45 ? 0xb4508e : 0xf4e8f0), 0.05); k.push(g); } return k; },
  herbs() { const k = []; for (let i = 0; i < 18; i++) { const g = new THREE.SphereGeometry(0.0065, 6, 4); g.scale(1, 0.22, 0.6); place(g, rr(-0.075, 0.075), rr(0.002, 0.008), rr(-0.115, 0.115), rr(-0.5, 0.5), rnd() * 6.28, rr(-0.5, 0.5)); const c = pick([0x3f8a2e, 0x2f6d22, 0x5c9e3a, 0x24521a]); paint(g, () => c, 0.08); k.push(g); } return k; },
  pickles() { const k = []; for (let i = 0; i < 6; i++) { const g = new THREE.CylinderGeometry(0.012, 0.012, 0.004, 14); place(g, rr(-0.065, 0.065), rr(0.002, 0.008), rr(-0.1, 0.1), rr(-0.35, 0.35), 0, rr(-0.35, 0.35)); paint(g, (x, y, z) => (Math.abs(y) < 0.0018 ? 0x3e5a1a : Math.hypot(x, z) > 0.009 ? 0x5f7a26 : 0xc6d28a), 0.05); k.push(g); } return k; },
  pepper() { const k = []; for (let i = 0; i < 3; i++) { const g = new THREE.ConeGeometry(0.0075, 0.06, 9); paint(g, (x, y) => (y > 0.026 ? 0x5a7a1a : 0xc3c43c), 0.08); place(g, rr(-0.05, 0.05), 0.007, rr(-0.08, 0.08), PI / 2, rnd() * 6.28, 0); k.push(g); } return k; },
  tomcuc() { const k = []; for (let i = 0; i < 16; i++) { const g = new THREE.BoxGeometry(0.011, 0.009, 0.011); const tom = i % 2 === 0; place(g, rr(-0.075, 0.075), rr(0.003, 0.008), rr(-0.115, 0.115), rr(-0.4, 0.4), rnd() * 6.28, rr(-0.4, 0.4)); paint(g, (x, y) => (tom ? (y > 0.003 ? 0xb82c1c : 0xe04a30) : (y > 0.003 ? 0x2f5a1a : 0xd6e6a8)), 0.06); k.push(g); } return k; },
  pomegranate() { const k = []; for (let i = 0; i < 26; i++) { const g = new THREE.SphereGeometry(0.0036, 6, 4); place(g, rr(-0.075, 0.075), rr(0.003, 0.009), rr(-0.115, 0.115)); paint(g, () => pick([0x9e1430, 0xb81a3a, 0x7a0c22]), 0.05); k.push(g); } return k; },
  sumac() { const k = []; for (let i = 0; i < 60; i++) { const g = new THREE.BoxGeometry(0.0024, 0.0008, 0.0024); place(g, rr(-0.075, 0.075), rr(0.008, 0.012), rr(-0.115, 0.115), 0, rnd() * 6.28, 0); paint(g, () => pick([0x7a1e24, 0x5a141a]), 0.05); k.push(g); } return k; },
  chilli() { const k = []; for (let i = 0; i < 50; i++) { const g = new THREE.BoxGeometry(0.003, 0.0008, 0.002); place(g, rr(-0.075, 0.075), rr(0.008, 0.012), rr(-0.115, 0.115), 0, rnd() * 6.28, 0); paint(g, () => pick([0xc8321a, 0xe8b040, 0x8a1a10]), 0.05); k.push(g); } return k; },
};
const TOP_MAT = {};
export function toppingMesh(id) {
  const key = 'top_' + id, pool = GEO[key] || (GEO[key] = []);
  if (pool.length < 3) pool.push(mergeC(TOP_GEN[id]()));
  const mat = TOP_MAT.v || (TOP_MAT.v = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.5, metalness: 0 }));
  const m = new THREE.Mesh(pick(pool), mat); m.userData.part = 't_hopper'; m.userData.shared = true;
  return m;
}
// a sauce drizzle: a zig-zag line across the tray, drawn progressively while the pump runs (drawRange)
export function sauceMesh(col, k) {
  const pts = [], n = 7, ph = k * 0.37;
  for (let i = 0; i <= n; i++) { const z = -0.1 + (0.2 * i) / n; pts.push(V((i % 2 ? 0.06 : -0.06) + Math.sin(ph + i) * 0.012, 0.048 + k * 0.002, z + Math.cos(ph) * 0.01)); }
  const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, 0.0032, 6, false);
  const mat = new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.25, metalness: 0, clearcoat: 0.6 });
  const m = new THREE.Mesh(geo, mat); m.userData.part = 't_nozzle';
  m.userData.total = geo.index.count; geo.setDrawRange(0, 0);
  return m;
}

function toppingsModule(x0, callouts) {
  const P = POST, W = P.w, cx = x0 + W / 2, zF = DIM.depthF, zR = DIM.depthR, D = zF - zR, zc = (zF + zR) / 2;
  const mod = new THREE.Group(); mod.position.x = cx; mod.userData.module = 'T';
  const co = (obj, pos, text, part, pri, inside = false) => callouts.push({ obj, pos, text, part, pri, inside });
  const sk = { skin: true }, by = P.beltY, tz = P.tz, xs = P.stripX, deck = by - 0.07;
  const xh0 = P.hopX[0] - 0.05, xh1 = P.hopX[P.hopX.length - 1] + 0.05, wellTop = 1.34, glassZ = 0.36;
  // ---- body: lower cabinet with doors, back wall, ends, a chilled well round the hoppers, a low roof over the finish end
  const body = kit()
    .box(W, deck, 0.012, M.steel, 0, deck / 2, zF)
    .box(W, 1.36, 0.012, M.steel, 0, 0.68, zR)
    .box(0.012, 1.25, D, M.steel, -W / 2 + 0.006, 0.625, zc)
    .box(0.012, 0.86, D, M.steel, W / 2 - 0.006, 0.43, zc)
    .box(0.012, 0.05, D, M.steel, W / 2 - 0.006, 1.225, zc)
    .box(0.012, 0.34, -0.36 - zR, M.steel, W / 2 - 0.006, 1.03, (zR - 0.36) / 2)
    .box(0.012, 0.34, zF - 0.36, M.steel, W / 2 - 0.006, 1.03, (zF + 0.36) / 2)
    .box(0.012, wellTop - by - 0.06, 0.66, M.steel, xh0, (wellTop + by + 0.06) / 2, -0.17)      // well ends
    .box(0.012, wellTop - by - 0.06, 0.66, M.steel, xh1, (wellTop + by + 0.06) / 2, -0.17)
    .box(xh1 - xh0, 0.012, 0.66 + 0.04, M.steel, (xh0 + xh1) / 2, wellTop, -0.15)              // well lid
    .box(W / 2 - xh1, 0.012, D, M.steel, (xh1 + W / 2) / 2, 1.25, zc);                         // roof over sauces + pickup
  // door seams and handles on the lower front: skewer bin | trays | sauce cabinet (two doors)
  for (const x of [-0.48, -0.28, 0.16]) body.box(0.006, deck - 0.1, 0.004, M.steelDark, x, deck / 2 + 0.03, zF + 0.007);
  for (const x of [-0.51, -0.31, 0.13, 0.19]) body.box(0.014, 0.12, 0.02, M.steelDark, x, deck - 0.14, zF + 0.016);
  body.into(mod, 't_body', sk);
  kit().box(0.36, 0.08, 0.002, M.vent, 0.38, 0.1, zF + 0.008).into(mod, 't_body', sk);
  kit().box(W - 0.02, 0.012, D - 0.03, M.steel, 0, deck, zc - 0.005).into(mod, 't_body');                     // deck under the belts
  // sneeze guard: glass in front of the strip station and the hoppers; the finish end and pickup are open
  const gl = new THREE.Mesh(new THREE.BoxGeometry(xh1 + 0.48, wellTop - by - 0.04, 0.004), M.glass); gl.position.set((xh1 - 0.48) / 2, (wellTop + by + 0.04) / 2, glassZ); gl.rotation.x = -0.12; mod.add(tag(gl, 't_body'));
  kit().box(xh1 + 0.48, 0.016, 0.03, M.steelDark, (xh1 - 0.48) / 2, by + 0.03, glassZ + 0.01).into(mod, 't_body');
  co(mod, [0, wellTop + 0.1, 0.1], 'Toppings module (first add-on)', 't_body', 1);

  // ---- conveyor: two thin food-grade belts under the tray edges, rollers at the ends, motor under the right end
  const cv = kit(), x0b = -0.48, x1b = W / 2;
  for (const s of [1, -1]) {
    const z = tz + s * 0.125;
    cv.box(x1b - x0b, 0.03, 0.012, M.alu, (x0b + x1b) / 2, by - 0.03, z + s * 0.012);
    cv.cyl(0.008, 0.02, M.steelDark, 'z', x0b, by - 0.008, z, 10).cyl(0.008, 0.02, M.steelDark, 'z', x1b - 0.01, by - 0.008, z, 10);
  }
  cv.into(mod, 't_conveyor');
  const beltK = kit();
  for (const s of [1, -1]) beltK.box(x1b - x0b, 0.006, 0.018, M.belt, (x0b + x1b) / 2, by - 0.003, tz + s * 0.125);
  beltK.into(mod, 't_conveyor');
  const motC = stepper('t_conveyor', 0.042, 0.05, '-z', 0); motC.position.set(x1b - 0.05, by - 0.06, tz - 0.17); mod.add(motC);
  // stops: at every station a small platform with a load cell rises between the belts and weighs the tray
  const stopX = [xs, ...P.hopX, P.finX], plates = [];
  stopX.forEach((x) => {
    const g = new THREE.Group(); g.position.set(x, 0, 0); mod.add(g);
    kit().box(0.12, 0.004, 0.17, M.steel, 0, by - 0.006, tz).into(g, 't_stop');
    kit().box(0.02, 0.012, 0.08, M.alu, 0, by - 0.018, tz).box(0.014, 0.012, 0.01, M.termGreen, 0, by - 0.03, tz + 0.05).into(g, 't_stop');
    plates.push(g);
  });
  co(mod, [P.hopX[1], by + 0.005, glassZ + 0.03], 'Belt stops weigh each dose', 't_stop', 3);

  // ---- strip station: cradle (tilts to drop the empty skewer), pusher on a rail above, chute into the tray
  const cradle = new THREE.Group(); cradle.position.set(xs, P.stripY, 0); mod.add(cradle);
  const ck = kit();
  for (const z of [DIM.skFront - 0.04]) {
    ck.box(0.004, 0.03, 0.012, M.steel, -0.008, -0.012, z, 0, 0, 0.5).box(0.004, 0.03, 0.012, M.steel, 0.008, -0.012, z, 0, 0, -0.5);
    ck.box(0.03, 0.006, 0.014, M.steelDark, 0, -0.03, z);
  }
  ck.box(0.006, 0.006, DIM.skFront - DIM.skRear - 0.05, M.steelDark, 0.016, -0.03, (DIM.skFront + DIM.skRear) / 2 + 0.005);
  ck.into(cradle, 't_stripper');
  kit().box(0.04, 0.03, 0.02, M.black, 0.03, -0.03, DIM.skFront + 0.01).into(cradle, 't_stripper');   // tilt servo
  const stripAnchor = new THREE.Object3D(); cradle.add(stripAnchor);
  // tip rest: holds the tip end while the robot lays the skewer down, swings down out of the way before the push
  const tipRest = new THREE.Group(); tipRest.position.set(0, -0.03, DIM.skRear + 0.03); cradle.add(tipRest);
  kit().box(0.004, 0.03, 0.012, M.steel, -0.008, 0.018, 0, 0, 0, 0.5).box(0.004, 0.03, 0.012, M.steel, 0.008, 0.018, 0, 0, 0, -0.5).box(0.03, 0.006, 0.014, M.steelDark, 0, 0, 0).into(tipRest, 't_stripper');
  const railY = P.stripY + 0.075;
  kit().add(extrude(tslotShape(0.03, 0.03, 0.03), 0.7, 1), M.alu, xs + 0.035, railY, -0.01, 0, 0, 0)
    .box(0.004, 0.18, 0.004, M.alu, xs + 0.035, railY - 0.09 + 0.1, 0.33).box(0.004, 0.18, 0.004, M.alu, xs + 0.035, railY - 0.09 + 0.1, -0.35)
    .into(mod, 't_stripper');
  const pm = stepper('t_stripper', 0.042, 0.04, 'z', 0); pm.position.set(xs + 0.035, railY, -0.38); mod.add(pm);
  const pusher = new THREE.Group(); pusher.position.set(xs, 0, 0.27); mod.add(pusher);
  kit().box(0.05, 0.02, 0.04, M.alu, 0.035, railY - 0.025, 0).box(0.012, 0.05, 0.01, M.steel, 0.012, P.stripY + 0.03, 0)
    .box(0.026, 0.012, 0.004, M.steel, -0.006, P.stripY + 0.012, 0).box(0.009, 0.03, 0.004, M.steel, -0.0145, P.stripY - 0.007, 0).box(0.009, 0.03, 0.004, M.steel, 0.0145, P.stripY - 0.007, 0)
    .into(pusher, 't_stripper');
  const chuteGeo = new THREE.BoxGeometry(0.11, 0.003, 0.2);
  const chY = (P.stripY - 0.06 + by + 0.07) / 2;
  kit().add(chuteGeo, M.steel, xs, chY, -0.24, 0.62, 0, 0)
    .box(0.003, 0.04, 0.2, M.steel, xs - 0.055, chY + 0.015, -0.24, 0.62).box(0.003, 0.04, 0.2, M.steel, xs + 0.055, chY + 0.015, -0.24, 0.62)
    .into(mod, 't_stripper');
  co(mod, [xs, P.stripY + 0.13, 0.2], 'Strip station: pieces pushed off into a tray', 't_stripper', 2);
  // empty skewers roll down a ramp into a bin at the left end; the bin pulls out at the front
  kit().box(0.11, 0.003, 0.6, M.steel, -0.48, P.stripY - 0.05, 0, 0, 0, 0.45).into(mod, 't_skewer_bin');
  const bin = kit().box(0.11, 0.003, 0.7, M.steelDark, P.binX, 0.12, -0.02);
  for (const s of [1, -1]) bin.box(0.003, P.stripY - 0.2, 0.7, M.steelDark, P.binX + s * 0.055, (P.stripY - 0.2) / 2 + 0.12, -0.02);
  bin.box(0.11, P.stripY - 0.2, 0.003, M.steelDark, P.binX, (P.stripY - 0.2) / 2 + 0.12, -0.37);
  bin.into(mod, 't_skewer_bin');
  const binFill = box(0.1, 1, 0.66, M.steel, 't_skewer_bin', P.binX, 0.122, -0.02); binFill.geometry.translate(0, 0.5, 0); mod.add(binFill);
  co(mod, [P.binX, 0.55, zF + 0.02], 'Used skewers bin', 't_skewer_bin', 3);
  // tray magazine under the strip station: nested paper trays on a lift that pushes the top one up to the belts
  const stack = box(P.tray[0], 1, P.tray[2], M.kraft, 't_tray_mag', xs, 0.3, tz); stack.geometry.translate(0, 0.5, 0); mod.add(stack);
  kit().box(P.tray[0] + 0.02, 0.008, P.tray[2] + 0.02, M.steel, xs, 0.296, tz).cyl(0.006, 0.3, M.thread, 'y', xs + 0.11, 0.42, tz, 10)
    .box(0.004, deck - 0.3, P.tray[2] + 0.02, M.steelDark, xs - 0.105, (deck + 0.3) / 2, tz).into(mod, 't_tray_mag');
  const lm = stepper('t_tray_mag', 0.042, 0.04); lm.position.set(xs + 0.11, 0.24, tz); mod.add(lm);
  co(mod, [xs, 0.62, zF + 0.02], 'Paper trays (lift to the belt)', 't_tray_mag', 3);
  kit().box(0.07, 0.04, 0.06, M.plastic, xs + 0.02, by + 0.025, 0.24).box(0.05, 0.002, 0.004, M.black, xs + 0.02, by + 0.04, 0.21).into(mod, 't_label');

  // ---- six chilled dosers. Drum: a clear bin with a paddle drum at the bottom, a stepper behind, and a lid.
  // Push version: sticky toppings are pushed out instead of left to fall: onion and both pickles lie in a shallow
  // chilled trough where a slow screw drags them to a spinning comb; herbs ride a cleated belt to a comb.
  const hoppers = [], PUSH = { onion: 'screw', pickles: 'screw', pepper: 'screw', herbs: 'belt' };
  const sMat = new Map();
  P.tops.forEach((tp, i) => {
    const x = P.hopX[i], g = new THREE.Group(); g.position.set(x, 0, 0); mod.add(g);
    const kind = VAR.doser === 'push' ? PUSH[tp.id] : null;
    if (kind) { hoppers.push(pushDoser(g, tp, kind)); return; }
    const yb = by + 0.15, hb = 0.17;
    kit().box(0.07, hb, 0.2, M.clear, 0, yb + hb / 2, tz).into(g, 't_hopper');
    kit().add(new THREE.CylinderGeometry(0.035, 0.012, 0.05, 4, 1, true), M.clear, 0, yb - 0.025, tz, 0, PI / 4, 0).into(g, 't_hopper');
    const fill = new THREE.Mesh(new THREE.BoxGeometry(0.064, 1, 0.19), new THREE.MeshStandardMaterial({ map: speckleTex(tp.pal), roughness: 0.75 }));
    fill.geometry.translate(0, 0.5, 0); fill.position.set(0, yb + 0.002, tz); tag(fill, 't_hopper'); fill.castShadow = false; g.add(fill);
    kit().box(0.074, 0.008, 0.21, M.steelDark, 0, yb + hb + 0.004, tz).box(0.03, 0.006, 0.01, M.steelDark, 0, yb + hb + 0.01, tz + 0.09).into(g, 't_hopper');
    const drum = new THREE.Group(); drum.position.set(0, yb - 0.06, tz); g.add(drum);
    kit().cyl(0.014, 0.05, M.white, 'z', 0, 0, 0, 10).box(0.03, 0.003, 0.05, M.white, 0, 0, 0).box(0.003, 0.03, 0.05, M.white, 0, 0, 0).into(drum, 't_hopper');
    const sm = stepper('t_hopper', 0.035, 0.03, '-z', 0); sm.position.set(0, yb - 0.06, tz - 0.06); g.add(sm);
    const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 1, 8, 1, true), new THREE.MeshStandardMaterial({ map: fill.material.map, roughness: 0.8, transparent: true, opacity: 0.85 }));
    stream.geometry.translate(0, -0.5, 0); stream.position.set(0, yb - 0.07, tz); stream.visible = false; stream.userData.part = 't_hopper'; g.add(stream);
    hoppers.push({ g, fill, drum, stream, top: yb + hb - 0.004 - (yb + 0.002), id: tp.id, spin: [[drum, 'z', 1]] });
    co(g, [0, yb + hb + 0.02, glassZ - 0.02], tp.name, 't_hopper', 3);
  });
  function pushDoser(g, tp, kind) {
    const z0 = -0.43, z1 = -0.07, L = z1 - z0, zm = (z0 + z1) / 2, yb = 0.995, part = kind === 'screw' ? 't_screw' : 't_herb_belt';
    const spin = [];
    const fill = new THREE.Mesh(new THREE.BoxGeometry(0.058, 1, L - 0.03), new THREE.MeshStandardMaterial({ map: speckleTex(tp.pal), roughness: 0.75 }));
    fill.geometry.translate(0, 0.5, 0); fill.position.set(0, yb + 0.004, zm - 0.01); tag(fill, part); fill.castShadow = false; g.add(fill);
    // comb at the outlet: a hub with tines that flicks the pieces off the edge into the tray
    const comb = new THREE.Group(); comb.position.set(0, yb + 0.012, z1 + 0.012); g.add(comb);
    const ck = kit().cyl(0.006, 0.06, M.white, 'x', 0, 0, 0, 10);
    for (let k = 0; k < 4; k++) for (const tx of [-0.02, 0, 0.02]) ck.box(0.003, 0.024, 0.003, M.white, tx, 0, 0, k * PI / 4, 0, 0);
    ck.into(comb, part);
    let top = 0.05;
    if (kind === 'screw') {
      kit().box(0.066, 0.004, L, M.steel, 0, yb - 0.002, zm).box(0.004, 0.07, L, M.steel, -0.033, yb + 0.033, zm).box(0.004, 0.07, L, M.steel, 0.033, yb + 0.033, zm)
        .box(0.066, 0.07, 0.004, M.steel, 0, yb + 0.033, z0).box(0.07, 0.012, L, M.steelDark, 0, yb - 0.01, zm).into(g, part);   // trough + chilled jacket
      kit().box(0.064, 0.003, L, M.clear, 0, yb + 0.07, zm).into(g, part);                                                    // clear lid
      // the screw: a shaft with a helical flight along the trough floor
      const screw = new THREE.Group(); screw.position.set(0, yb + 0.022, zm); g.add(screw);
      const hel = []; for (let k = 0; k <= 120; k++) { const t = k / 120, a = t * PI * 2 * 11; hel.push(V(0.02 * Math.cos(a), 0.02 * Math.sin(a), -L / 2 + t * L)); }
      kit().cyl(0.005, L, M.steel, 'z', 0, 0, 0, 8).add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hel), 240, 0.0025, 4), M.steel, 0, 0, 0).into(screw, part);
      spin.push([screw, 'z', 1]);
      const sm = stepper(part, 0.035, 0.03, '-z', 0); sm.position.set(0, yb + 0.022, z0 - 0.03); g.add(sm);
    } else {
      top = 0.03;
      // cleated belt on two rollers, a clear load hopper over its back end, a clear cover, the comb at the front
      const rollers = [z0 + 0.012, z1 - 0.012].map((z) => { const r = new THREE.Group(); r.position.set(0, yb - 0.008, z); g.add(r); kit().cyl(0.011, 0.06, M.white, 'x', 0, 0, 0, 12).box(0.06, 0.022, 0.002, M.motorCap, 0, 0, 0).into(r, part); return r; });
      const bk = kit().box(0.058, 0.003, L - 0.02, M.belt, 0, yb - 0.003 + 0.0045, zm).box(0.058, 0.003, L - 0.02, M.belt, 0, yb - 0.02, zm)
        .box(0.004, 0.03, L, M.steel, -0.033, yb - 0.004, zm).box(0.004, 0.03, L, M.steel, 0.033, yb - 0.004, zm);
      for (let z = z0 + 0.03; z < z1 - 0.02; z += 0.04) bk.box(0.056, 0.008, 0.003, M.white, 0, yb + 0.006, z);
      bk.into(g, part);
      kit().box(0.064, 0.15, 0.1, M.clear, 0, yb + 0.1, z0 + 0.06).box(0.064, 0.003, L - 0.12, M.clear, 0, yb + 0.05, zm + 0.06).into(g, part);
      rollers.forEach((r) => spin.push([r, 'x', -1]));
      const sm = stepper(part, 0.035, 0.03, '-z', 0); sm.position.set(0, yb - 0.008, z0 - 0.03); g.add(sm);
    }
    spin.push([comb, 'x', -2.5]);
    let mat = sMat.get(tp.id);
    if (!mat) { mat = new THREE.MeshStandardMaterial({ map: fill.material.map, roughness: 0.8, transparent: true, opacity: 0.85 }); sMat.set(tp.id, mat); }
    const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.016, 1, 8, 1, true), mat);
    stream.geometry.translate(0, -0.5, 0); stream.position.set(0, yb - 0.005, z1 + 0.02); stream.visible = false; stream.userData.part = part; g.add(stream);
    co(g, [0, yb + 0.09, z1 + 0.03], `${tp.name} (${kind === 'screw' ? 'screw' : 'belt'})`, part, 3);
    return { g, fill, drum: null, stream, top, id: tp.id, spin, sLen: 0.07 };
  }
  co(mod, [(xh0 + xh1) / 2, wellTop + 0.02, -0.1], 'Chilled toppings, each dose weighed', 't_hopper', 2);
  kit().box(xh1 - xh0 - 0.04, 0.12, 0.05, M.vent, (xh0 + xh1) / 2, by + 0.3, -0.48).into(mod, 't_cooling');

  // ---- finish stop: a six-outlet sauce nozzle in the middle, a spice shaker either side, hanging from the roof
  const nz = new THREE.Group(); nz.position.set(P.finX, 0, tz); mod.add(nz);
  const nk = kit().cyl(0.026, 0.04, M.steel, 'y', 0, by + 0.14, 0, 6).cyl(0.006, 1.25 - by - 0.16, M.steel, 'y', 0.0, (1.25 + by + 0.16) / 2, -0.04, 8);
  for (let k = 0; k < 6; k++) { const a = (k / 6) * PI * 2; nk.cyl(0.004, 0.02, M.white, 'y', Math.cos(a) * 0.016, by + 0.112, Math.sin(a) * 0.016, 8); }
  nk.into(nz, 't_nozzle');
  const sauceK = kit();
  P.sauces.forEach((s, k) => { const z = -0.06 + k * 0.006; sauceK.cyl(0.0025, 1.25 - by - 0.13, M.white, 'y', 0.03 + (k % 3) * 0.006, (1.25 + by + 0.13) / 2, z - 0.02, 6); });
  sauceK.into(nz, 't_pump');
  const shakers = [];
  P.spices.forEach((sp, k) => {
    const g = new THREE.Group(); g.position.set(P.finX, 0, tz + (k ? 0.085 : -0.085)); mod.add(g);
    kit().cyl(0.024, 0.07, M.clear, 'y', 0, by + 0.2, 0, 14).cyl(0.026, 0.01, M.steelDark, 'y', 0, by + 0.16, 0, 14).cyl(0.004, 1.25 - by - 0.25, M.steel, 'y', 0, (1.25 + by + 0.25) / 2, 0, 6).into(g, 't_shaker');
    const fill = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 1, 12), new THREE.MeshStandardMaterial({ map: speckleTex(sp.pal), roughness: 0.9 }));
    fill.geometry.translate(0, 0.5, 0); fill.position.set(0, by + 0.167, 0); tag(fill, 't_shaker'); fill.castShadow = false; g.add(fill);
    const disc = new THREE.Group(); disc.position.set(0, by + 0.158, 0); g.add(disc);
    kit().box(0.04, 0.003, 0.006, M.motorCap, 0, 0, 0).into(disc, 't_shaker');
    shakers.push({ g, fill, disc, id: sp.id });
  });
  co(mod, [P.finX, 1.28, 0.1], 'Six sauces + sumac and chilli', 't_nozzle', 2);

  // ---- sauce cabinet (chilled) under the belts: six 5 L bag-in-box sauces, six peristaltic pumps on the door side
  const bibK = kit(), labK = new Map();
  P.sauces.forEach((s, k) => {
    const x = [-0.2, -0.02, 0.16][k % 3], y = k < 3 ? 0.12 : 0.42;
    bibK.box(0.16, 0.26, 0.3, M.kraft, x, y + 0.13, -0.2).cyl(0.012, 0.03, M.white, 'z', x, y + 0.04, -0.04, 10);
    const mat = labK.get(s.col) || new THREE.MeshStandardMaterial({ color: s.col, roughness: 0.6 }); labK.set(s.col, mat);
    kit().box(0.1, 0.06, 0.002, mat, x, y + 0.18, -0.049).into(mod, 't_bib');
  });
  bibK.into(mod, 't_bib');
  const pk = kit();
  for (let k = 0; k < 6; k++) {
    const x = 0.33 + (k % 2) * 0.1, y = 0.5 + Math.floor(k / 2) * 0.08;
    pk.cyl(0.028, 0.03, M.clear, 'z', x, y, 0.3, 16).cyl(0.03, 0.006, M.blue, 'z', x, y, 0.28, 16).cyl(0.02, 0.06, M.motor, 'z', x, y, 0.24, 14);
  }
  pk.box(0.24, 0.3, 0.006, M.steelDark, 0.38, 0.58, 0.205).into(mod, 't_pump');
  kit().cyl(0.012, 0.9, M.white, 'y', 0.42, 0.78, -0.45, 8).into(mod, 't_pump');
  co(mod, [0.0, 0.5, zF + 0.02], 'Sauce bags + pumps (chilled)', 't_bib', 3, true);
  kit().box(0.22, 0.18, 0.24, M.motor, 0.45, 0.14, -0.3).cyl(0.06, 0.12, M.steelDark, 'y', 0.33, 0.12, -0.3, 16).into(mod, 't_cooling');
  mod.add(pcb('t_board', 0.1, 0.07, -0.1, 0.72, zR + 0.03, 0, { chips: 3 }));

  // ---- pickup end: a camera checks the finished tray, a display shows its order number
  kit().box(0.04, 0.028, 0.04, M.white, P.outX, 1.22, tz + 0.05).cyl(0.007, 0.004, M.lens, 'y', P.outX, 1.204, tz + 0.05, 16).into(mod, 't_cam');
  kit().box(0.14, 0.07, 0.02, M.black, P.outX + 0.02, 1.19, zF - 0.06).into(mod, 't_display');
  const dcv = document.createElement('canvas'); dcv.width = 128; dcv.height = 56;
  const dtex = new THREE.CanvasTexture(dcv); dtex.colorSpace = THREE.SRGBColorSpace;
  const scr = box(0.13, 0.058, 0.002, new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: dtex, roughness: 0.3 }), 't_display', P.outX + 0.02, 1.19, zF - 0.049); mod.add(scr);
  scr.userData.canvas = dcv; scr.userData.tex = scr.material.emissiveMap;
  const pickAnchor = new THREE.Object3D(); pickAnchor.position.set(P.outX, 1.32, zF - 0.06); mod.add(pickAnchor);
  outPort(mod, W, 't_port', true);
  co(mod, [W / 2 + 0.02, 1.38, 0], 'Output port: the next add-on attaches here', 't_port', 1);
  co(mod, [P.outX, by + 0.06, glassZ], 'Pickup', 't_cam', 2);

  // ---- input shelf (pass version 'shelf'): three heated places over the skewer bin. The robot puts a skewer for a
  // plated order at the entry (left); a walking beam (two notched bars that lift, step right and drop) moves the skewers
  // along to the head, and lays the head skewer in the strip cradle.
  let inbuf = null;
  if (VAR.pass === 'shelf') {
    const ys = 1.24, IX = [-0.555, -0.5, -0.445], ib = new THREE.Group(); mod.add(ib);
    const ik = kit().box(0.19, 0.006, 0.66, M.steel, -0.5, ys - 0.045, 0.02);
    for (const z of [-0.25, 0.29]) ik.box(0.008, 0.122, 0.012, M.steel, -W / 2 + 0.052, ys - 0.094, z, 0, 0, -0.716);   // struts to the end wall
    for (const x of IX) for (const z of [DIM.skRear + 0.04, DIM.skFront - 0.04]) ik.box(0.004, 0.03, 0.004, M.steel, x - 0.006, ys - 0.022, z, 0, 0, 0.35).box(0.004, 0.03, 0.004, M.steel, x + 0.006, ys - 0.022, z, 0, 0, -0.35);
    ik.into(ib, 't_inbuf');
    kit().box(0.17, 0.003, 0.58, M.heater, -0.5, ys - 0.04, 0.02).into(ib, 't_inbuf');
    const beam = new THREE.Group(); ib.add(beam);
    const bk = kit();
    for (const z of [DIM.skRear + 0.06, DIM.skFront - 0.06]) {
      bk.box(0.17, 0.012, 0.008, M.alu, -0.5, ys - 0.03, z);
      for (const x of IX) bk.box(0.012, 0.01, 0.009, M.steelDark, x, ys - 0.022, z);
    }
    bk.into(beam, 't_inbuf');
    for (const z of [DIM.skRear + 0.06, DIM.skFront - 0.06]) { const m = stepper('t_inbuf', 0.028, 0.025, '-y', 0); m.position.set(-0.42, ys - 0.07, z); ib.add(m); }
    const anchors = IX.map((x) => { const a = new THREE.Object3D(); a.position.set(x, ys, 0); ib.add(a); return a; });
    co(mod, [-0.5, ys + 0.06, 0.3], 'Input shelf: plated orders skip the pass', 't_inbuf', 1);
    inbuf = { anchors, beam };
  }

  mod.userData.post = { stripAnchor, cradle, tipRest, pusher, stack, binFill, hoppers, shakers, nz, plates, stopX, pickAnchor, scr, inbuf };
  return mod;
}

// ---------- whole line ----------
// Order, left to right: control + water | fridge modules | grill modules | pass with the output port.
// Every module carries its own share of everything that runs along the line (hood segment, gantry beam/rail/rack
// segment, water line, power and data), joined by a link plate, so adding a module never replaces another part.
export function buildLine(scene, nG, nF = 2, nT = 0, nL = 0) {
  seed = 12345; GEO = {};
  baseMats();
  const callouts = [];
  const root = new THREE.Group(); scene.add(root);
  const mods = [], widths = [];
  let x = 0;
  DIM.rack.n = RACK_N[VAR.rack];
  let ctl = null;
  if (VAR.ctl === 'cabinet') { ctl = control(x, nG, callouts); root.add(ctl); mods.push(ctl); widths.push(DIM.wC); x += DIM.wC; }
  const xF0 = x, fridges = [];
  for (let i = 0; i < nF; i++) { const f = fridgeModule(i, x, callouts); root.add(f); mods.push(f); widths.push(DIM.wM); fridges.push(f); x += DIM.wM; }
  const xG0 = x, grills = [];
  // the last nL grills (nearest the pass) carry the flame kit
  for (let i = 0; i < nG; i++) { const g = grillModule(i, x, callouts, i >= nG - nL, i === nG - nL); root.add(g); mods.push(g); widths.push(DIM.wG); grills.push(g); x += DIM.wG; }
  const xP = x;
  const ps = pass(x, nG, callouts); root.add(ps); mods.push(ps); widths.push(DIM.wP); x += DIM.wP;
  // add-ons bolt to the output port one after another; the first one closes the pass's port cover
  const xT0 = x, addons = [];
  for (let i = 0; i < nT; i++) { const t = toppingsModule(x, callouts); root.add(t); mods.push(t); widths.push(POST.w); addons.push(t); x += POST.w; }
  if (nT) ps.userData.port.userData.cover.visible = false;
  if (!ctl) ctl = ps;                        // the water tank and its gauges live under the pass
  if (hasPress()) {
    // red bypass pipe along the back, from the hand valve to every grill's nozzle, kept apart from the pumped line
    const bx = ctl.position.x + 0.13, gx0 = xG0 - 0.07 + DIM.wG / 2, gx1 = xG0 + (nG - 0.5) * DIM.wG - 0.07;
    const a = Math.min(bx, gx0), b = Math.max(bx, gx1);
    kit().cyl(0.006, b - a, M.red, 'x', (a + b) / 2, 0.2, -0.38, 8).into(root, 'g_drench_bypass');
  }
  const L = x, gEnd = nT ? xT0 + POST.gan : L;
  mods.forEach((m, mi) => {
    // levelling feet: pad, threaded stem, nut
    const fk = kit();
    for (const z of [DIM.depthF - 0.03, DIM.depthR + 0.03]) { fk.cyl(0.022, 0.008, M.rubber, 'y', 0, 0.004, z, 16); fk.cyl(0.006, 0.03, M.steelDark, 'y', 0, 0.02, z, 8); fk.cyl(0.011, 0.008, M.steelDark, 'y', 0, 0.03, z, 6); }
    fk.into(m, 's_feet');
    // link plate on the left side of every module after the cabinet: power, data and water quick-connects,
    // plus this module's piece of the water line along the back
    if (mi === 0) return;
    const w = widths[mi], lk = kit();
    lk.box(0.008, 0.12, 0.13, M.steelDark, -w / 2 + 0.012, 0.3, -0.42);
    [M.black, M.termGreen, M.blue].forEach((mat, k) => lk.cyl(0.011, 0.018, mat, 'x', -w / 2 + 0.022, 0.3, -0.46 + k * 0.04, 12));
    if (m === ctl) { // over the top of the water tank that stands here
      const e = w / 2 - 0.015, u = 0.118;
      for (const k of [-1, 1]) lk.cyl(0.006, e - u, M.blue, 'x', k * (e + u) / 2, 0.26, -0.5, 8).cyl(0.006, 0.182, M.blue, 'y', k * u, 0.348, -0.5, 8);
      lk.cyl(0.006, 2 * u, M.blue, 'x', 0, 0.436, -0.5, 8);
    } else lk.cyl(0.006, w - 0.03, M.blue, 'x', 0, 0.26, -0.5, 8);
    lk.into(m, 's_link');
  });
  callouts.push({ obj: grills[0], pos: [-DIM.wG / 2 + 0.02, 0.36, -0.42], text: 'Module link: power, data, water', part: 's_link', pri: 3, inside: true });

  // hood: one bolt-on segment per grill (canopy + baffle filter), end caps at both ends, and one exhaust collar sized to the line.
  // The machine ends at that collar: the fan and duct are the restaurant's (drawn as a see-through ghost, not ours,
  // not counted in size, weight or cost). A new grill adds a segment and moves an end cap; nothing else changes.
  const hood = new THREE.Group(); hood.userData.explode = V(0, 0.8, 0); root.add(hood);
  const hx0 = xG0 - 0.02, hx1 = xP + 0.02, hy = DIM.hoodY, zFr = 0.3, zBk = DIM.depthR - 0.06, hTop = hy + 0.26;
  const prof = [[zBk, hy], [zBk, hTop], [0.0, hTop], [zFr, hy + 0.08], [zFr, hy]];
  const hk = kit(), fl = kit(), jk = kit();
  for (let gi = 0; gi < nG; gi++) {
    const s0 = gi === 0 ? hx0 : xG0 + gi * DIM.wG, s1 = gi === nG - 1 ? hx1 : xG0 + (gi + 1) * DIM.wG, sw = s1 - s0 - 0.002, smx = (s0 + s1) / 2;
    for (let k = 0; k < prof.length - 1; k++) {
      const [z0, y0] = prof[k], [z1, y1] = prof[k + 1], len = Math.hypot(z1 - z0, y1 - y0), ang = Math.atan2(y1 - y0, z1 - z0);
      hk.box(sw, 0.008, len, M.steel, smx, (y0 + y1) / 2, (z0 + z1) / 2, -ang, 0, 0);
      if (gi > 0) jk.box(0.012, 0.014, len, M.steelDark, s0, (y0 + y1) / 2, (z0 + z1) / 2, -ang, 0, 0);   // bolted joint flange
    }
    fl.box(DIM.wG - 0.03, 0.008, 0.36, M.filter, xG0 + DIM.wG * (gi + 0.5), hy + 0.15, zBk + 0.2, 0.6, 0, 0);
  }
  for (const ex of [hx0, hx1]) { const cap = new THREE.ShapeGeometry(poly(prof.map(([z, y]) => [-z, y]))); hk.add(cap, M.steel, ex, 0, 0, 0, PI / 2, 0); }
  hk.into(hood, 's_hood', { skin: true });
  hood.children[hood.children.length - 1].material.side = THREE.DoubleSide;
  jk.into(hood, 's_hood');
  const HL = hx1 - hx0, hmx = (hx0 + hx1) / 2;
  fl.box(HL, 0.02, 0.02, M.steelDark, hmx, hy + 0.05, zBk + 0.36).box(HL - 0.05, 0.01, 0.015, M.lightCool, hmx, hy + 0.085, zFr - 0.03);
  fl.into(hood, 's_hood');
  // the collars (see collarSize): each sits inside one segment's flat top, so the bolted joints stay clear of it
  const CS = collarSize(nG), { r: CR, z: cz } = CS; // 100 mm tall, 25 mm duct flange on top, seam-welded into the hood top
  CS.gi.forEach((g, ci) => {
  const ex = xG0 + DIM.wG * (g + 0.5);
  kit().cyl(CR + 0.01, 0.006, M.steelDark, 'y', ex, hTop + 0.003, cz, 32).cyl(CR, 0.1, M.steel, 'y', ex, hTop + 0.05, cz, 32)
    .cyl(CR + 0.025, 0.008, M.steelDark, 'y', ex, hTop + 0.1, cz, 32).into(hood, 's_hood');
  { // the restaurant's duct, up to a 2.6 m ceiling: a ghost, so it is clearly not part of the machine
    const gm = new THREE.MeshStandardMaterial({ color: 0x9aa4ad, transparent: true, opacity: 0.22, roughness: 0.6, metalness: 0.2, depthWrite: false });
    const dg = new THREE.Mesh(new THREE.CylinderGeometry(CR + 0.004, CR + 0.004, 2.6 - hTop - 0.104, 32, 1, true), gm);
    dg.position.set(ex, (hTop + 0.104 + 2.6) / 2, cz); dg.userData.notOurs = true; dg.raycast = () => {}; dg.renderOrder = 3;
    const rg = new THREE.Mesh(new THREE.TorusGeometry(CR + 0.006, 0.004, 6, 40), new THREE.MeshBasicMaterial({ color: 0x7d8790, transparent: true, opacity: 0.6 }));
    rg.rotation.x = PI / 2; rg.position.set(ex, 2.6 - 0.002, cz); rg.userData.notOurs = true; rg.raycast = () => {};
    hood.add(dg, rg);
  }
  if (ci === 0) callouts.push({ obj: hood, pos: [ex, hTop + 0.16, cz], text: CS.n > 1 ? `Restaurant's exhaust connects here (${CS.n} collars)` : "Restaurant's exhaust connects here", part: 's_hood', pri: 2 });
  { // airflow switch (Cleveland AFS-222, 82 × 155 × 82 mm) on a 2 mm stand-off bracket beside the collar, 100 mm above the
    // hood skin; two ¼" 316 tubes into the collar wall: H = a probe bent to face down into the rising air, L = a flush wall tap
    const sx = ex + CR + 0.03 + 0.1, ub = cz - 0.06, by = hTop + 0.1, k = kit(), tk = kit();
    k.box(0.12, 0.002, 0.08, M.steel, sx, hTop + 0.009, ub + 0.04)                 // bracket foot, 2× M6 into rivet nuts
      .box(0.12, 0.26, 0.002, M.steel, sx, hTop + 0.008 + 0.13, ub)                // upright
      .box(0.082, 0.155, 0.06, M.steelDark, sx, by + 0.0775, ub + 0.031)            // switch base
      .box(0.078, 0.15, 0.022, M.plastic, sx, by + 0.0775, ub + 0.071)              // cover
      .cyl(0.011, 0.02, M.steelDark, 'z', sx, by + 0.13, ub + 0.083, 12)            // ½" conduit hub
      .cyl(0.005, 0.02, M.alu, 'y', sx - 0.02, by - 0.01, ub + 0.04, 10)            // tube connectors, pointing down
      .cyl(0.005, 0.02, M.alu, 'y', sx + 0.02, by - 0.01, ub + 0.04, 10)
      .cyl(0.008, 0.016, M.steelDark, 'x', ex + CR + 0.008, hTop + 0.03, cz - 0.03, 10)   // ¼" NPT half-couplings in the collar wall
      .cyl(0.008, 0.016, M.steelDark, 'x', ex + CR + 0.008, hTop + 0.07, cz - 0.03, 10);
    k.into(hood, 's_air_switch');
    const tube = (pts) => tk.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q)), false, 'catmullrom', 0.1), 24, 0.0032, 6), M.alu, 0, 0, 0);
    // H: down from the switch, across into the collar, then a 90° bend so the open tip faces down into the flow
    tube([[sx - 0.02, by - 0.02, ub + 0.04], [sx - 0.02, hTop + 0.03, ub + 0.04], [sx - 0.06, hTop + 0.03, cz - 0.03], [ex + CR, hTop + 0.03, cz - 0.03], [ex + CR * 0.55, hTop + 0.03, cz - 0.03], [ex + CR * 0.45, hTop - 0.005, cz - 0.03]]);
    // L: down and across, ending flush with the inside of the collar wall
    tube([[sx + 0.02, by - 0.02, ub + 0.04], [sx + 0.02, hTop + 0.07, ub + 0.04], [sx - 0.04, hTop + 0.07, cz - 0.03], [ex + CR, hTop + 0.07, cz - 0.03]]);
    tk.into(hood, 's_air_switch');
    if (ci === 0) callouts.push({ obj: hood, pos: [sx, by + 0.17, ub + 0.04], text: CS.n > 1 ? 'Airflow switch (one per collar): no exhaust, no fire' : 'Airflow switch: no exhaust, no fire', part: 's_air_switch', pri: 2 });
  }
  });
  callouts.push({ obj: hood, pos: [xG0 + DIM.wG * 0.5, hTop + 0.02, 0.15], text: 'Hood: one segment per grill', part: 's_hood', pri: 2 });
  const beacon = stackLight(hood, hx1 - 0.1, hTop, -0.28, callouts);
  const camX = [];
  for (let i = 0; i < Math.ceil(nG / 2); i++) camX.push(xG0 + DIM.wG * Math.min(2 * i + 1, nG - 0.5));
  const thK = kit(), coK = kit(), mountK = kit();
  const camT = (cx, cz) => { thK.box(0.05, 0.035, 0.05, M.plastic, cx, hy - 0.02, cz).cyl(0.016, 0.012, M.orange, 'y', cx, hy - 0.043, cz, 16).cyl(0.011, 0.004, M.lens, 'y', cx, hy - 0.05, cz, 16); mountK.cyl(0.004, hTop - hy, M.alu, 'y', cx, (hy + hTop) / 2, cz, 6); };
  const camC = (cx, cz, y = hy) => { coK.box(0.04, 0.028, 0.04, M.white, cx, y - 0.02, cz).cyl(0.011, 0.012, M.black, 'y', cx, y - 0.039, cz, 16).cyl(0.007, 0.004, M.lens, 'y', cx, y - 0.046, cz, 16); mountK.cyl(0.004, hTop - y, M.alu, 'y', cx, (y + hTop) / 2, cz, 6); };
  camX.forEach((cx) => { camT(cx - 0.05, 0.05); camC(cx + 0.05, 0.05); });
  thK.into(hood, 's_thermal_cam'); coK.into(hood, 's_color_cam'); mountK.into(hood, 's_hood');
  callouts.push({ obj: hood, pos: [camX[0] - 0.05, hy - 0.06, 0.05], text: 'Cameras (watch the meat)', part: 's_thermal_cam', pri: 2 });
  kit().box(0.04, 0.03, 0.04, M.white, hx1 - 0.12, hy - 0.02, 0.2).cyl(0.012, 0.004, M.vent, 'y', hx1 - 0.12, hy - 0.036, 0.2, 12).into(hood, 's_gas_sensors');

  // gantry robot: from the first fridge to the pass. Beams, rails and rack come as one segment per module, bolted
  // end to end with joint plates; the cable chain is snap-together links with a cable cut for an 8-grill line.
  const gan = new THREE.Group(); gan.userData.explode = V(0, 0.45, 0); root.add(gan);
  const gx0 = xF0, GL = gEnd - gx0, gmx = (gx0 + gEnd) / 2;
  const fr = kit(), rails = kit();
  const beamGeo = () => extrude(tslotShape(0.04, 0.08), GL, 1);
  const postGeo = () => extrude(tslotShape(0.04, 0.04), DIM.railY - 0.04, 1);
  const joints = []; { let jx = xF0; for (let i = 1; i < mods.length - 1; i++) { jx += widths[i]; if (jx < gEnd - 0.05) joints.push(jx); } }
  for (const z of [DIM.depthF + 0.03, DIM.depthR - 0.03]) {
    fr.add(beamGeo(), M.alu, gmx, DIM.railY, z, 0, PI / 2, 0);
    rails.add(extrude(railShape(0.02, 0.017), GL, 1), M.steel, gmx, DIM.railY + 0.04, z, 0, PI / 2, 0);
    for (const px of [gx0 + 0.02, gEnd - 0.02, ...(z < 0 ? [xG0] : [])]) fr.add(postGeo(), M.alu, px, (DIM.railY - 0.04) / 2, z, -PI / 2, 0, 0);
    for (const jx of joints) fr.box(0.08, 0.07, 0.006, M.steelDark, jx, DIM.railY, z + Math.sign(z) * 0.024);
  }
  fr.into(gan, 's_gantry_frame'); rails.into(gan, 's_rail_x');
  const rk = new THREE.BoxGeometry(GL, 0.012, 0.012); scaleUV(rk, GL / 0.006, 1);
  kit().add(rk, M.rack, gmx, DIM.railY - 0.02, DIM.depthF + 0.056).into(gan, 's_rack');
  // fridge cameras: on the front beam over each fridge, looking at the top cradles
  const fcK = kit();
  for (const f of fridges) fcK.box(0.04, 0.028, 0.04, M.white, f.position.x, DIM.railY - 0.055, DIM.depthF + 0.02).cyl(0.007, 0.004, M.lens, 'y', f.position.x, DIM.railY - 0.071, DIM.depthF + 0.02, 16);
  fcK.into(gan, 's_color_cam');
  kit().box(GL, 0.004, 0.06, M.steelDark, gmx, DIM.railY + 0.0, DIM.depthR - 0.085).box(GL, 0.03, 0.004, M.steelDark, gmx, DIM.railY + 0.015, DIM.depthR - 0.115).into(gan, 's_cable_chain');
  const chain = box(GL * 0.5, 0.025, 0.04, M.chain, 's_cable_chain', gx0 + GL * 0.25, DIM.railY + 0.016, DIM.depthR - 0.085); gan.add(chain);
  chain.material.map = M.chain.map.clone(); chain.material.map.repeat.set(GL * 0.5 / 0.024, 1);
  const bridge = new THREE.Group(); gan.add(bridge);
  const by = DIM.railY + 0.11, bD = DIM.depthF - DIM.depthR + 0.1;
  kit().add(extrude(tslotShape(0.08, 0.08), bD, 1), M.alu, 0, by, -0.05).into(bridge, 's_gantry_frame');
  const bk2 = kit();
  for (const z of [DIM.depthF + 0.03, DIM.depthR - 0.03]) { bk2.box(0.06, 0.025, 0.044, M.steel, 0, DIM.railY + 0.068, z); bk2.box(0.004, 0.022, 0.044, M.red, -0.032, DIM.railY + 0.068, z); bk2.box(0.004, 0.022, 0.044, M.red, 0.032, DIM.railY + 0.068, z); }
  bk2.into(bridge, 's_rail_x');
  // X drive: NEMA23 hanging in front of the beam, pinion meshing with the rack
  const xm = stepper('s_x_motor', 0.057, 0.08, '-y'); xm.position.set(0.06, DIM.railY + 0.085, DIM.depthF + 0.07); bridge.add(xm);
  kit().add(extrude(gearShape(0.014, 16, 0.2), 0.012, 1), M.brass, 0.06, DIM.railY - 0.02, DIM.depthF + 0.07, PI / 2, 0, 0).box(0.1, 0.006, 0.08, M.steel, 0.04, DIM.railY + 0.13, DIM.depthF + 0.05).into(bridge, 's_x_motor');
  bridge.add(pcb('s_gantry_board', 0.1, 0.07, -0.08, by + 0.03, 0.1, 0, { chips: 3 }));
  // Z axis: ball screw + NEMA23 on top + guide block the mast slides through
  const bs = new THREE.CylinderGeometry(0.008, 0.008, 0.5, 14); scaleUV(bs, 1, 0.5 / 0.005);
  kit().add(bs, M.thread, 0.05, DIM.railY - 0.11, 0.02).box(0.07, 0.05, 0.06, M.alu, 0.02, by - 0.06, 0.02).into(bridge, 's_z_axis');
  const zm = stepper('s_z_axis', 0.057, 0.07); zm.position.set(0.05, by + 0.09, 0.02); bridge.add(zm);
  callouts.push({ obj: bridge, pos: [0, by + 0.05, DIM.depthF + 0.04], text: 'Robot (moves skewers)', part: 's_gripper', pri: 1 });
  const fork = new THREE.Group(); bridge.add(fork);
  kit().add(extrude(tslotShape(0.03, 0.03, 0.03), 0.5, 1), M.alu, 0, 0.3, 0.02, -PI / 2, 0, 0).into(fork, 's_z_axis');
  const gk = kit().box(0.02, 0.016, DIM.skFront - DIM.skRear - 0.06, M.steel, 0, 0.05, 0.03).box(0.05, 0.05, 0.006, M.steel, 0, 0.07, 0.02);
  for (const z of [0.27, -0.21]) {
    gk.box(0.006, 0.05, 0.012, M.steel, 0, 0.025, z);
    gk.box(0.004, 0.022, 0.012, M.steel, -0.009, 0.0, z, 0, 0, -0.6); gk.box(0.004, 0.022, 0.012, M.steel, 0.009, 0.0, z, 0, 0, 0.6);
  }
  gk.into(fork, 's_gripper');
  kit().box(0.03, 0.022, 0.04, M.blue, 0.026, 0.05, 0.12).box(0.012, 0.004, 0.022, M.white, 0.026, 0.063, 0.12).into(fork, 's_gripper');
  kit().box(0.028, 0.02, 0.022, M.white, -0.026, 0.06, 0.2).cyl(0.007, 0.008, M.black, 'z', -0.026, 0.06, 0.214, 12).into(fork, 's_color_cam');
  const forkAnchor = new THREE.Object3D(); forkAnchor.position.set(0, -0.006, 0); fork.add(forkAnchor);

  root.userData = { mods, grills, fridges, pass: ps, addons, post: addons[0] || null, xT0, nT, gEnd, ctl, L, xF0, xG0, xP, gx0, GL, nF, bridge, fork, forkAnchor, chain, gan, beacon, callouts };
  // record base positions for explode
  // small parts' shadows are invisible at line scale but each costs a draw call in the shadow pass
  root.traverse((o) => {
    if (!o.isMesh || !o.castShadow) return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    if (o.geometry.boundingSphere.radius * Math.max(o.scale.x, o.scale.y, o.scale.z) < 0.05) o.castShadow = false;
  });
  root.traverse((o) => { o.userData.basePos = o.position.clone(); });
  return root;
}
