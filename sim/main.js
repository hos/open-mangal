import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildLine, makeSkewer, DIM, TANK, rackPt, POST, makeTray, toppingMesh, sauceMesh, foodBatchMaterial, HOT, collarSize } from './build.js?v=tank2';
import { makePost } from './post.js?v=pretty1';
import { makeBatcher, makeGeoPool, PROXY_LAYER } from './batch.js?v=perf1';
import { PARTS, GROUPS, PRODUCTS, DEFAULT_PROFILES, CUTS, lineLength, defaultFridges } from './parts.js?v=tank2';
import { VAR, VAR_DEFAULT, VAR_FIRST, VERSIONS, RACK_N, PRESS, NEED, FLOW, hasPress, pressTanks } from './variants.js?v=tank2';
import { makePresence, color as peerColor } from './presence.js?v=rev1';
import { makeAlarm } from './alarm.js?v=rev1';
import { makeFx } from './fx.js?v=tank2';
import { makeHeat } from './heat.js?v=tank3';
// the module versions picked in the Versions tab, remembered on this device (before the first build reads them).
// 'versions2': the new designs became the default, so picks saved under the old key (made when the first designs
// were the default) are dropped once.
try { localStorage.removeItem('versions'); const v = JSON.parse(localStorage.getItem('versions2') || '{}'); for (const x of VERSIONS) if (x.opts.some((o) => o.id === v[x.id])) VAR[x.id] = v[x.id]; } catch {}

const $ = (s) => document.querySelector(s);
const fmt = (n) => '$' + Math.round(n).toLocaleString('en-US');
const fmt2 = (n) => '$' + (n < 100 ? n.toFixed(2).replace(/\.00$/, '') : Math.round(n).toLocaleString('en-US'));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mmss = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
const PRODS = ['pork', 'lamb', 'chicken', 'veg'];
const RACK_SPEED = 2.5; // cradles per second (chain ~0.14 m/s)
// every fridge chamber is set to meat or veg; a product only goes into a chamber of its kind, so smells never mix
const KIND = (p) => (p === 'veg' ? 'veg' : 'meat');
const KIND_NAME = { meat: 'meat', veg: 'vegetables' };
const KIND_COLOR = { meat: 0xd2473a, veg: 0x3aa84a };
const KIND_PATTERN = ['meat', 'veg', 'meat', 'meat', 'meat', 'veg', 'meat', 'meat']; // chamber kinds as fridges are added
// starting fill: share of each kind's cradles; a few left empty to show any cradle of a kind takes any product of it
const START_FILL = { pork: 0.36, lamb: 0.26, chicken: 0.2, veg: 0.78 };
const FUEL_CAP = 15, ASH_CAP = 3, WATER_CAP = 22.7;
// a flame grill's fuel drawer gives ~a quarter of its width to wood pellets
const PELLET_CAP = 4, fuelCap = (m) => (m.flameKit ? 11 : FUEL_CAP);
const ORDER_COLORS = [0xe74c3c, 0x2e86de, 0x27ae60, 0xf39c12, 0x8e44ad, 0x16a085];
const PART = Object.fromEntries(PARTS.map((p) => [p.id, p]));
const PSEUDO = {
  coal_bed: { name: 'Coal bed (burning)', role: 'Even layer of white coals ~5 cm deep. Its temperature is held by the blower; each skewer\'s heat is then set by its own height.' },
  coal_pre: { name: 'Fresh fuel in pre-burn', role: 'Cubes pushed in by the ram, lighting up behind the baffle. When they are white coals the plough pushes them onto the bed.' },
  fuel: { name: 'Charcoal cubes in the fuel drawer', role: 'Fuel level, measured by the laser sensor above it. Staff top it up from a bag at the front.', link: 's_fuel' },
  ash: { name: 'Ash in the drawer', role: 'Ash level, measured by the laser sensor above it. Staff pull the drawer out at the front and empty it.', link: 'g_ash_drawer' },
};

let SOURCES = {};
let profiles = JSON.parse(JSON.stringify(DEFAULT_PROFILES));
// open flame on the flame grills, line-wide settings (per-product ones are in each profile's flame block):
// noFree — a flame skewer and no flame place free: 'wait' for one, or 'coals' = cook it on the coals instead;
// other — food that does not want flame on a flame grill: 'avoid' (only when the other grills are full, lifted
// out of the flame while it burns) or 'never'; dose — grams of pellets per flame burst
for (const [p, f] of Object.entries(JSON.parse(localStorage.getItem('flameProf') || '{}'))) if (profiles[p]) profiles[p].flame = { ...profiles[p].flame, ...f };
// recipes the user changed (heat, time limit, steps) come back after a reload; "Back to the original" drops them
try { for (const [p, c] of Object.entries(JSON.parse(localStorage.getItem('cookProf') || '{}'))) if (profiles[p] && Array.isArray(c.phases) && c.phases.length && c.phases.every((x) => x && x.min > 0 && x.height > 0 && x.mode)) Object.assign(profiles[p], { bed: +c.bed || profiles[p].bed, maxMin: +c.maxMin || profiles[p].maxMin, phases: c.phases }); } catch {}
// recipes saved before the deep pit (deep1) may ask for less than the lowest height: lift them to it
for (const p of Object.keys(profiles)) { const lo = Math.round(DIM.hMin * 1000); for (const ph of profiles[p].phases) ph.height = Math.max(lo, ph.height); if (profiles[p].flame) profiles[p].flame.height = Math.max(lo, profiles[p].flame.height); }
const saveFlameProf = () => localStorage.setItem('flameProf', JSON.stringify(Object.fromEntries(PRODS.map((p) => [p, profiles[p].flame]))));
const FL_DEF = { noFree: 'wait', other: 'avoid', dose: 150 };
let FL = { ...FL_DEF, ...JSON.parse(localStorage.getItem('flameCfg') || '{}') };
const saveFL = () => localStorage.setItem('flameCfg', JSON.stringify(FL));
// how many grills are flame grills (the last ones, next to the pass): header setting, remembered on this device
function flameSel() { const v = localStorage.getItem('flameG') ?? '1'; return v === 'all' ? 99 : clamp(+v || 0, 0, 8); }
const flameN = (nG) => Math.min(flameSel(), nG);

// ---------------- renderer / scene ----------------
// antialiasing happens in the post render target (4× MSAA), so the canvas itself needs none
const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// the shadow pass is redrawn every 2nd frame (every 4th on touch phones): it costs as many draw calls as the scene itself
renderer.shadowMap.autoUpdate = false;
let shadowTick = 0;
const shadowEvery = matchMedia('(pointer: coarse)').matches ? 4 : 2;
// Khronos PBR Neutral: colours below the highlights come out as painted (white panels stay white, steel stays
// neutral), and only what is brighter than white, the fire, rolls off softly
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
$('#view').appendChild(renderer.domElement);
const post = makePost(renderer, { aoSamples: matchMedia('(pointer: coarse)').matches ? 5 : 8 }); // sample pairs
const labelR = new CSS2DRenderer({ element: $('#labels') });
labelR.setSize(innerWidth, innerHeight);

const scene = new THREE.Scene();
scene.matrixWorldAutoUpdate = false; // frame() updates the world matrices itself, once, just before drawing
const BG = 0xe4e7e9;
scene.background = new THREE.Color(BG);
scene.fog = new THREE.Fog(BG, 9, 22);
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.02, 60);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.52; controls.minDistance = 0.25; controls.maxDistance = 12;
controls.zoomToCursor = true; // zoom towards what is under the finger / cursor, not the screen centre
// Trackpad: two-finger swipe moves (pans) the view, pinch zooms. Mouse wheel zooms. OrbitControls alone turns
// every swipe into a zoom, which is what made moving around feel broken on a Mac.
function isTrackpadWheel(e) {
  if (e.ctrlKey) return false; // pinch (Chrome/Firefox report it as ctrl+wheel)
  if (e.deltaX) return true;
  if (e.wheelDeltaY !== undefined) return e.wheelDeltaY === -3 * e.deltaY; // Chrome/Safari: a mouse notch is ±120
  return e.deltaMode === 0; // Firefox: mouse wheels scroll by lines, trackpads by pixels
}
renderer.domElement.addEventListener('wheel', (e) => {
  if (!isTrackpadWheel(e)) return; // let OrbitControls zoom
  e.preventDefault(); e.stopImmediatePropagation();
  camAnim.t = 1; controls._pan(-e.deltaX, -e.deltaY); controls.update();
}, { capture: true, passive: false });
// Safari on a Mac reports trackpad pinch as gesture events, not ctrl+wheel; without this it zooms the whole page.
let gScale = 1;
addEventListener('gesturestart', (e) => { e.preventDefault(); gScale = e.scale; }, { passive: false });
addEventListener('gesturechange', (e) => {
  e.preventDefault(); if (e.target.closest?.('#panel, #bar')) return;
  const r = e.scale / gScale; gScale = e.scale; if (!r || r === 1) return;
  camAnim.t = 1; trailEnd(); dirPause(true); if (r > 1) controls._dollyIn(1 / r); else controls._dollyOut(r); controls.update();
}, { passive: false });
addEventListener('gestureend', (e) => e.preventDefault(), { passive: false });
controls.addEventListener('start', () => { camAnim.t = 1; }); // a gesture always wins over a camera fly-to

// A photo studio to reflect: brushed stainless is mostly a mirror, so it looks like whatever surrounds it. A plain
// grey room makes it plain grey; a big soft light overhead, strip lights at the sides and darker walls between
// them give every steel panel a bright band, a dark band and a soft gradient, which is what reads as metal.
function studioEnv() {
  const s = new THREE.Scene();
  const wall = (w, h, c, x, y, z, rx, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c, c, c), side: THREE.DoubleSide })); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); s.add(m); return m; };
  const P = Math.PI / 2;
  wall(12, 12, 0.74, 0, -1.2, 0, -P, 0);          // floor: light, bounces up into the undersides
  wall(12, 12, 0.34, 0, 5, 0, P, 0);              // ceiling
  wall(12, 7, 0.2, 0, 2, -6, 0, 0);               // back wall, dark: the horizon line in the steel
  wall(12, 7, 1.1, 0, 2, 6, 0, Math.PI);         // wall behind the viewer
  wall(12, 7, 0.42, -6, 2, 0, 0, P); wall(12, 7, 0.42, 6, 2, 0, 0, -P);
  wall(5.5, 3.2, 5.2, 0.4, 4.9, 1.2, P, 0);       // main softbox overhead, a little to the front
  wall(1.1, 4.2, 4.2, -5.9, 2.4, 1.6, 0, P).material.color.multiply(new THREE.Color(0.94, 0.98, 1.08));   // cool strip, left
  wall(1.1, 4.2, 3.4, 5.9, 2.4, -0.6, 0, -P).material.color.multiply(new THREE.Color(1.08, 0.98, 0.9));   // warm strip, right
  wall(7, 1.1, 2.6, 0, 3.6, 5.9, 0, Math.PI);     // long strip behind the viewer: the highlight along front edges
  return s;
}
const pmrem = new THREE.PMREMGenerator(renderer);
{ const env = studioEnv(); scene.environment = pmrem.fromScene(env, 0.03).texture; env.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); pmrem.dispose(); }
// light levels (the power cut dims all three)
const LIGHT = { hemi: 0.55, sun: 1.75, env: 1.0 };
scene.environmentIntensity = LIGHT.env;
const hemi = new THREE.HemisphereLight(0xf3f7ff, 0xc2b8a8, LIGHT.hemi); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2e1, LIGHT.sun);
sun.position.set(2.5, 5, 4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 15 });
scene.add(sun); scene.add(sun.target);
// The floor is a studio sweep: light where the machine stands, falling away to the backdrop colour so there is
// no horizon. The half-metre grid is drawn in the shader (crisp at any distance, fading out away from the
// machine), and so is the soft shade the machine's bulk casts under and around itself. uBox = the footprint.
const floorU = { uBox: { value: new THREE.Vector4(2.4, 0, 2.5, 0.62) }, uNear: { value: new THREE.Color(0xc6c4c0) }, uFar: { value: new THREE.Color(0xc0c1c2) }, uLine: { value: new THREE.Color(0x9c9994) } };
const floorMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
floorMat.onBeforeCompile = (sh) => {
  Object.assign(sh.uniforms, floorU);
  sh.vertexShader = 'varying vec3 vWp;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vWp = (modelMatrix * vec4(position, 1.0)).xyz;');
  sh.fragmentShader = 'varying vec3 vWp;\nuniform vec4 uBox;\nuniform vec3 uNear, uFar, uLine;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec2 fq = abs(vWp.xz - uBox.xy) - uBox.zw;
    float sd = length(max(fq, 0.0)) + min(max(fq.x, fq.y), 0.0);
    vec3 base = mix(uNear, uFar, smoothstep(0.3, 6.5, sd));
    vec2 gp = vWp.xz * 2.0, fw = fwidth(gp);
    vec2 ga = abs(fract(gp - 0.5) - 0.5) / max(fw, vec2(1e-5));
    float line = (1.0 - min(min(ga.x, ga.y), 1.0)) * (1.0 - smoothstep(0.12, 0.45, max(fw.x, fw.y))) * (1.0 - smoothstep(3.5, 11.0, sd));
    base = mix(base, uLine, line * 0.6);
    base *= 1.0 - 0.3 * (1.0 - smoothstep(-0.35, 0.5, sd));
    diffuseColor.rgb = base;
  }`);
};
const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), floorMat);
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; floor.matrixAutoUpdate = false; floor.updateMatrix(); scene.add(floor);

// ---------------- world state ----------------
let W = null; // { root, nG, mods, slots, lanes, ... }
let S = null; // simulation state
let selected = null; // part id
let selSkewer = null;
let pres = null; // who's online + following someone's view (set up at boot)
let xray = localStorage.getItem('xray') !== '0', explodeTarget = 0, explodeF = 0, showLabels = true, showNames = true, running = true, speed = 10;
// real-time effects layer (fx.js): what a button just did, shown in seconds whatever the sim speed
const FX = makeFx({ scene, bufH: () => post.rt.height, explodeF: () => explodeF, DIM });
// Heat & air view (heat.js): a thermal model fed by the live fire, drawn as moving air coloured by temperature
let heatOn = false, HEAT = null, mine = null;
let fxDt = 0, powerHold = 0, powerDim = 0;
// ---- every action effect is (1) told to whoever follows this viewer and (2) given a clear view on a phone ----
// FXK: kind → [fx.js method, its arguments as plain numbers, seconds it stays on screen]. The wrapped method plays
// here as before and queues { n, k, a } for viewState(); a follower plays it once through FXPLAY, which touches
// only the picture (drawers, particles, frames), never that viewer's own levels.
const q3 = (v) => Math.round(v * 1000) / 1000;
const FXK = {
  fd: ['fuelDrawer', (m, what, d = 0) => [m.i, what.coal ? 1 : 0, what.pellets ? 1 : 0, q3(d)], (a) => 3.8 + a[3]],
  ad: ['ashDrawer', (m, has, d = 0) => [m.i, has ? 1 : 0, q3(d)], (a) => 3.2 + a[2]],
  sh: ['shake', (m) => [m.i], () => 2.8],
  fe: ['feed', (m) => [m.i], () => 3.4],
  ig: ['ignite', (m) => [m.i], () => 5],
  dr: ['drench', (m, d = 0, sec = 0) => [m.i, q3(d), q3(sec)], (a) => Math.max(2.4, a[2]) + 1.2 + a[1]],
  wa: ['water', (ctl, cap, d = 0) => [q3(d)], (a) => 3.4 + a[0]],
  fo: ['focus', (b, sec = 2.5, hex = 0xff8a1f, d = 0) => [...b.min.toArray().map(q3), ...b.max.toArray().map(q3), q3(sec), hex, q3(d)], (a) => a[6] + a[8]],
  po: ['pour', (p, col, sec = 1.4, d = 0) => [q3(p.x), q3(p.y), q3(p.z), col.map(q3), q3(sec), q3(d)], (a) => a[4] + a[5]],
};
const fxRaw = {}, fxOut = [];
let fxSeq = 0, fxMute = false, fxTick = null, fxOn = false, fxHoldEnd = 0;
const fxIn = { top: 0, bot: 0, tt: 0, tb: 0 }; // px of the free 3D area taken by the folded alarm (top) and the caption (bottom) while an effect plays on a phone
function fxSend(k, a, sec) {
  if (!fxMute) {
    fxSeq = Math.max(fxSeq + 1, Date.now()); // also grows across a reload, so a follower never takes a new event for an old one
    fxOut.push({ n: fxSeq, k, a, t: performance.now() }); if (fxOut.length > 40) fxOut.shift();
    if (k !== 'nt') { const tk = fxTickNow(); tk.sent = true; if (tk.note) { const h = tk.note; tk.note = null; fxSend('nt', [h], 0); } }
  }
  if (sec > 0) fxHold(sec);
}
// the caption shown in the same tap as an effect travels with it
function fxTickNow() { if (!fxTick) { fxTick = { sent: false, note: null }; setTimeout(() => { fxTick = null; }, 0); } return fxTick; }
function fxNote(html) { if (fxMute) return; const tk = fxTickNow(); if (tk.sent) fxSend('nt', [String(html).slice(0, 900)], 0); else tk.note = String(html).slice(0, 900); }
for (const k in FXK) { const [name, enc, sec] = FXK[k]; fxRaw[name] = FX[name]; FX[name] = (...args) => { const a = enc(...args); fxSend(k, a, sec(a)); return fxRaw[name](...args); }; }
const fxState = () => { const now = performance.now(); while (fxOut.length && now - fxOut[0].t > 5000) fxOut.shift(); return fxOut.map(({ n, k, a }) => ({ n, k, a })); };
// a follower: the leader's new events, played once. Only <b> survives from a caption that came over the network.
const num = (v, lo = -50, hi = 50) => (Number.isFinite(+v) ? clamp(+v, lo, hi) : 0);
const FXPLAY = {
  fd: (i, c, p, d) => { const m = S.mods[i]; if (!m) return; d = num(d, 0, 20); fxRaw.fuelDrawer(m, { coal: !!c, pellets: !!p && !!m.flameKit }, d); peek(m.g, 4 + d); return p && !c ? `<b>Grill ${m.i + 1}: wood pellets refilled.</b>` : `<b>Grill ${m.i + 1}: fuel topped up.</b>`; },
  ad: (i, has, d) => { const m = S.mods[i]; if (!m) return; d = num(d, 0, 20); fxRaw.ashDrawer(m, !!has, d); peek(m.g, 3.5 + d); return `<b>Grill ${m.i + 1}: ash drawer emptied.</b>`; },
  sh: (i) => { const m = S.mods[i]; if (!m) return; fxRaw.shake(m); peek(m.g, 3.2); return `<b>Grill ${m.i + 1}: the grate shakes</b> and the ash falls into its drawer.`; },
  fe: (i) => { const m = S.mods[i]; if (!m) return; fxRaw.focus(fxRaw.boxOf(m.g, -0.18, 0.78, -0.56, 0.2, 1.18, -0.16), 6, 0xff8a1f); peek(m.g, 4); return `<b>Grill ${m.i + 1}: charcoal fed in.</b>`; },
  ig: (i) => { const m = S.mods[i]; if (!m) return; fxRaw.ignite(m); peek(m.g, 5); return `<b>Grill ${m.i + 1} starts from cold.</b>`; },
  dr: (i, d, sec) => { const m = S.mods[i]; if (!m) return; fxRaw.drench(m, num(d, 0, 20), num(sec, 0, 120)); peek(m.g, 4); return `<b>Grill ${m.i + 1}: emergency water.</b>`; },
  wa: (d) => { fxRaw.water(W.ctl, WATER_CAP_POS, num(d, 0, 20)); peek(W.ctl, 4); return '<b>Water tank refilled.</b>'; },
  fo: (x0, y0, z0, x1, y1, z1, sec, hex, d) => { fxRaw.focus(new THREE.Box3(new THREE.Vector3(num(x0), num(y0), num(z0)), new THREE.Vector3(num(x1), num(y1), num(z1))), num(sec, 0.2, 10), num(hex, 0, 0xffffff) | 0, num(d, 0, 20)); return '<b>Refilled or loaded:</b> the framed part.'; },
  po: (x, y, z, col, sec, d) => { fxRaw.pour(new THREE.Vector3(num(x), num(y), num(z)), [0, 1, 2].map((j) => num(col?.[j], 0, 4)), num(sec, 0.2, 10), num(d, 0, 20)); },
  pw: () => { powerHold = FX.now + 3.5; return '<b>Power cut:</b> everything electric stops.'; },
  ho: (id) => `<b>Order ${esc(String(id ?? '').replace(/^ord_0*/, '#').slice(0, 12))} handed out.</b>`,
};
const FXSEC = { pw: 3.5, ho: 1.4 };
const safeNote = (h) => esc(String(h).slice(0, 900)).replace(/&lt;(\/?)b&gt;/g, '<$1b>');
function fxReplay(evs) {
  let cap = '', said = '';
  fxMute = true;
  try {
    for (const e of evs.slice(-40)) {
      const a = Array.isArray(e.a) ? e.a : [];
      if (e.k === 'nt') { said = safeNote(a[0] ?? ''); continue; }
      if (!FXPLAY[e.k]) continue;
      const c = FXPLAY[e.k](...a); if (c && !cap) cap = c;
      fxHold(clamp(FXK[e.k] ? +FXK[e.k][2](a) || 3 : FXSEC[e.k], 0.5, 30));
    }
    if (said || cap) note(said || cap);
  } finally { fxMute = false; }
}
// while an effect plays: body.fx-on (alarm.js folds the banner to one line on a phone, style.css moves it beside the
// View button), and on a phone the 3D frame shrinks to what the banner and the caption leave free
function fxHold(sec) {
  fxHoldEnd = Math.max(fxHoldEnd, FX.now + sec);
  if (fxOn) return;
  fxOn = true; document.body.classList.add('fx-on'); setTimeout(fxFit, 0, true); // after the caption of this tap is up
}
function fxTargets() {
  fxIn.tt = fxIn.tb = 0;
  if (!fxOn || innerWidth > 820) return;
  const a = $('#alarm').getBoundingClientRect(), n = $('#stepNote').getBoundingClientRect(), y0 = $('#bar').offsetHeight, y1 = $('#dock').getBoundingClientRect().top - 6;
  if (a.height) fxIn.tt = clamp(a.bottom + 4 - y0, 0, 140);
  if (n.height) fxIn.tb = clamp(y1 - n.top + 4, 0, 140);
}
function fxFit(reaim) {
  alarm.update(alerts()); noteFit(); fxTargets(); noteFit();
  // the camera was aimed in the same tap, for the whole free area: stand back for the smaller one
  if (reaim === true && camAnim.t < 1 && camAnim.wh && (fxIn.tt || fxIn.tb)) { const d = camAnim.p1.clone().sub(camAnim.t1).normalize(); camAnim.p1.copy(camAnim.t1).addScaledVector(d, camFit(camAnim.wh[0], camAnim.wh[1] * 0.82, true)); } // the presets leave headroom a short band cannot afford
}
function fxStep(rdt) {
  if (fxOn && FX.now >= fxHoldEnd) { fxOn = false; document.body.classList.remove('fx-on'); fxFit(); }
  if (fxIn.top !== fxIn.tt || fxIn.bot !== fxIn.tb) {
    const k = rdt * 420; fxIn.top += clamp(fxIn.tt - fxIn.top, -k, k); fxIn.bot += clamp(fxIn.tb - fxIn.bot, -k, k); fitView();
  }
}
// a level shown in the scene follows the real one over a second or two instead of jumping (pinned while a drawer is still sliding out)
function eased(o, k, target, rate) { const d = o._d || (o._d = {}); if (d[k] === undefined) d[k] = target; else if (!(o._pin && o._pin[k])) d[k] += clamp(target - d[k], -rate * fxDt, rate * fxDt); return d[k]; }
const pin = (m, k) => { (m._pin || (m._pin = {}))[k] = true; eased(m, k, m[k], 0); };
// with X-ray off, the casing of the module that is acting goes see-through for the length of the effect
function peek(g, sec) {
  if (xray || !g) return;
  g.traverse((o) => { if (o.isMesh && o.userData.skin) { o.material.transparent = true; o.material.opacity = 0.14; o.material.depthWrite = false; o.material.needsUpdate = true; } });
  FX.play('peek' + g.id, sec, null, () => { if (W) applyXray(); });
}

function partMeshes(id) { const out = []; W.root.traverse((o) => { if (o.isMesh && o.userData.part === id) out.push(o); }); return out; }

// Where each stretch of the line starts and ends along x. A rebuild keeps the camera on the same thing: if you were
// looking at the pass and add two grills, the pass moves right by 1.2 m and the camera moves with it.
function spans(w) {
  return [w.ctl === w.pass ? ['ctl', w.xP, w.xP + DIM.wP] : ['ctl', 0, w.xF0], ['fridge', w.xF0, w.xG0], ['grill', w.xG0, w.xP], ['pass', w.xP, w.xP + DIM.wP], ['post', w.xT0, w.nT ? w.L : w.xT0]];
}
function keepView(old) {
  const x = old.tgt.x, A = spans(old.w), B = Object.fromEntries(spans(W).map((r) => [r[0], r]));
  const [k, x0] = A.find(([, x0, x1]) => x >= x0 && x < x1) || (x < 0 ? A[0] : A[A.length - 1]);
  const [, n0, n1] = B[k], off = x - x0;
  let nx = n0 + off;
  if (k === 'fridge' || k === 'grill') { // fewer modules now: same spot on the last one
    const w = k === 'fridge' ? DIM.wM : DIM.wG, i = Math.min(Math.floor(off / w), Math.round((n1 - n0) / w) - 1);
    nx = n0 + Math.max(0, i) * w + (off - Math.floor(off / w) * w);
  }
  if (k === 'post' && old.w.nT && !W.nT) nx = W.xP + DIM.wP / 2; // the add-on was taken off: look at the pass
  const dx = nx - x;
  camera.position.copy(old.pos).x += dx; controls.target.copy(old.tgt).x += dx;
  if (camAnim.t < 1) { camAnim.p0.x += dx; camAnim.p1.x += dx; camAnim.t0.x += dx; camAnim.t1.x += dx; }
}
function build(nG, nF = defaultFridges(nG), nT = addonN(), nL = flameN(nG)) {
  const old = W ? { w: W, pos: camera.position.clone(), tgt: controls.target.clone() } : null;
  FX.reset();
  if (W) { scene.remove(W.root); W.batch.dispose(); W.root.traverse((o) => { if (o.isBatchedMesh) o.dispose(); else if (o.geometry) o.geometry.dispose(); }); W.labels.forEach((l) => l.removeFromParent()); }
  const root = buildLine(scene, nG, nF, nT, nL);
  const u = root.userData;
  // module spread for explode
  u.mods.forEach((m, i) => { m.userData.explode = new THREE.Vector3((i - (u.mods.length - 1) / 2) * 0.32, 0, 0); });
  const explodables = []; root.traverse((o) => { if (o.userData.explode) explodables.push(o); });
  W = { root, nG, nF, ...u, nT, nL, explodables, labels: [], size: machineSize(root) };
  // merge the pieces that never move on their own (before the sim adds skewers and lights)
  W.batch = makeBatcher(root); hiPart = null;
  // module labels
  W.grills.forEach((g, i) => {
    const el = document.createElement('div'); el.className = 'lbl mod'; el.textContent = 'G' + (i + 1);
    const l = new CSS2DObject(el); l.position.set(0, 1.5, 0.45); g.add(l); W.labels.push(l); g.userData.label = el;
  });
  W.fridges.forEach((f, i) => {
    const el = document.createElement('div'); el.className = 'lbl mod'; el.textContent = 'Fridge ' + (i + 1);
    const l = new CSS2DObject(el); l.position.set(0, 1.12, 0.45); f.add(l); W.labels.push(l);
  });
  W.addons.forEach((a) => {
    const el = document.createElement('div'); el.className = 'lbl mod'; el.textContent = 'Toppings';
    const l = new CSS2DObject(el); l.position.set(0, 1.5, 0.45); a.add(l); W.labels.push(l);
  });
  // plain-English name callouts (one set; per-module parts only on G1). Tap = select that part.
  W.callouts = [];
  (u.callouts || []).forEach((c) => {
    const el = document.createElement('div'); el.className = 'lbl callout'; el.innerHTML = `<span>${c.text}</span>`;
    // no pointer events on the pill itself: a finger that lands on a name must still rotate, pan and pinch the
    // view. A tap on a name is caught by the canvas tap handler through calloutAt().
    const l = new CSS2DObject(el); l.center.set(0.5, 1); l.position.set(...c.pos); c.obj.add(l);
    l.userData.callout = true; el.style.zIndex = 100000 - c.pri; // names above temperature tags
    W.labels.push(l); W.callouts.push({ l, el, pri: c.pri, part: c.part, inside: !!c.inside, w: 0, h: 0 });
  });
  initSim();
  HEAT.build(W);
  applyXray();
  applyCuts3D();
  if (old) keepView(old); else setCam($('#cam').value, true);
  renderBOM(); costChip();
  if (selected) showPart(selected); else showWelcome();
  renderTry();
}

// the whole machine's outer box, measured on the model before the sim adds skewers and flames: length × depth × height
function machineSize(root) {
  root.updateMatrixWorld(true);
  const b = new THREE.Box3(), mb = new THREE.Box3();
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.notOurs) return; // the restaurant's duct is not part of the machine
    for (let q = o; q && q !== root; q = q.parent) if (!q.visible) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    b.union(mb.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
  });
  const v = b.getSize(new THREE.Vector3());
  // the floor shades itself under this footprint (a little inside the outer box: rails and the hood overhang)
  floorU.uBox.value.set((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2, Math.max(0.2, v.x / 2 - 0.08), Math.max(0.2, v.z / 2 - 0.12));
  return { L: v.x, D: v.z, H: b.max.y };
}

// ---------------- simulation ----------------
function initSim() {
  S = { t: 0, mods: [], slots: [], skewers: [], orders: [], racks: [], robot: null, water: 22, nextSk: 1, nextOrd: 1, passSlots: [], log: [], press: pressTanks(W.nG) * PRESS.use };
  $('#logList').textContent = ''; $('#logN').textContent = ''; $('#logLast').textContent = 'Nothing has happened yet';
  W.grills.forEach((g, i) => {
    const m = { i, g, sp: 650, T: 650, E: 0.8, air: 0.5, I: 0, fuel: 12, ash: 0.4 + Math.random() * 0.6, drenchT: 0, out: false, flood: null, wet: 0, E0: 0, T0: 0, pre: { state: 'idle', kg: 0, p: 0 }, ramT: -1, ploughT: -1, shakeClock: Math.random() * 200, shakeT: -1, ashGrate: 0, igniter: false, cold: false, light: null };
    const light = new THREE.PointLight(0xff8436, 0, 1.2, 1.8); light.position.set(0, DIM.bedY + 0.08, 0.06); g.add(light); m.light = light;
    // flame grill: pellets in the drawer, the current flame burst (kick) and how strong the flame is (0..1)
    Object.assign(m, { flameKit: !!g.userData.flameKit, pellets: g.userData.flameKit ? PELLET_CAP : 0, kick: null, flameI: 0, ramWhat: 'coal', ramLift: 4.5, pel: [], pf: new Float32Array(NCELL), thrV: 0, flap: 0, throwHold: false });
    m.fuel = Math.min(m.fuel, fuelCap(m));
    if (m.flameKit) m.flames = makeFlames(g);
    S.mods.push(m);
    g.userData.slots.forEach((sl, si) => {
      const s = { m, si, sl, sk: null, reserved: null, h: 250, hT: 250, angle: 0, flareT: 0, mistT: 0, flame: null };
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.12, 10), new THREE.MeshBasicMaterial({ color: 0xffa020, transparent: true, opacity: 0.85 }));
      flame.position.set(sl.dx, DIM.bedY + 0.06, 0.0); flame.visible = false; g.add(flame); s.flame = flame;
      S.slots.push(s);
    });
  });
  W.fridges.forEach((f, fi) => f.userData.racks.forEach((rk, ri) => {
    const k = fi * 2 + ri;
    const r = { rk, fi, ri, k, name: `fridge ${fi + 1} ${ri ? 'right' : 'left'}`, kind: KIND_PATTERN[k % KIND_PATTERN.length], pos: 0, target: 0, lidOpen: 0, lidTarget: 0, slots: new Array(DIM.rack.n).fill(null) };
    S.racks.push(r); paintChamber(r);
  }));
  // interleave the starting mix so the racks really hold a mix
  const capK = (k) => DIM.rack.n * S.racks.filter((r) => r.kind === k).length;
  const mix = []; const left = Object.fromEntries(PRODS.map((p) => [p, Math.round(capK(KIND(p)) * START_FILL[p])]));
  while (Object.values(left).some((v) => v > 0)) for (const p of PRODS) if (left[p] > 0) { mix.push(p); left[p]--; }
  mix.forEach((p) => loadSkewers(p, 1, true));
  W.pass.userData.anchors.forEach((a, i) => S.passSlots.push({ a, sk: null, led: W.pass.userData.leds[i] }));
  S.robot = { x: W.xF0 + DIM.wM / 2, y: DIM.forkRestY, steps: [], job: null, carry: null };
  initPost();
  log(`Line ready: ${W.nG} grill modules, ${W.nF} fridge module${W.nF > 1 ? 's' : ''}${W.post ? ', toppings module' : ''}, beds at 650 °C. Send an order from Run → Orders.`);
  setTimeout(() => { if (S && S.orders.length === 0) submitOrder({ pork: 3, veg: 2 }, 'demo', W.post ? serveCopy('armenian') : null); }, 1500);
  pileBtn();
}

// staff put raw skewers into any empty cradles; the camera reads each handle code and the rack remembers what sits where
let loadQ = 0;
function emptyCradles(kind) { const out = []; const n = DIM.rack.n; for (let i = 0; i < n; i++) for (const r of S.racks) if (!r.slots[i] && (!kind || r.kind === kind)) out.push({ r, i }); return out; }
function loadSkewers(product, n, silent) {
  const free = emptyCradles(KIND(product)); let k = 0;
  const fresh = [];
  for (; k < n && k < free.length; k++) { const { r, i } = free[k]; const sk = newSkewer(product); sk.state = 'mag'; sk.cr = { r, i }; r.slots[i] = sk; fresh.push(sk); }
  // shown going in one after another, chamber by chamber (not at the very start, when the line is built already stocked)
  if (!silent && k) {
    fresh.sort((a, b) => a.cr.r.fi - b.cr.r.fi || a.cr.r.ri - b.cr.r.ri || a.cr.i - b.cr.i);
    loadQ = Math.max(loadQ, FX.now + 0.5); const step = Math.min(0.11, 2.4 / k);
    for (const sk of fresh) { sk.appear = loadQ; sk.obj.visible = false; loadQ += step; }
    const seen = new Set(); for (const sk of fresh) { const r = sk.cr.r; if (seen.has(r)) continue; seen.add(r); const f = W.fridges[r.fi]; if (f) { FX.focus(FX.boxOf(f, r.rk.lx - 0.17, 0.3, -0.3, r.rk.lx + 0.17, 1.3, DIM.depthF + 0.02), 2.8, KIND_COLOR[r.kind], Math.max(0, sk.appear - FX.now - 0.3)); peek(f, 4); } }
  }
  if (!silent) log(k ? `Staff loaded ${k} ${product} into empty ${KIND_NAME[KIND(product)]} cradles; the racks recorded where each one is.` : `The ${KIND_NAME[KIND(product)]} chambers are full.`);
  return k;
}
// the colour strip over each chamber door shows what it holds: red = meat, green = vegetables
function paintChamber(r) { const m = r.rk.tag.material; m.color.setHex(KIND_COLOR[r.kind]); m.emissive.setHex(KIND_COLOR[r.kind]); m.emissiveIntensity = 0.35; }
// a chamber can change kind only when it is empty (it gets washed in between)
function setChamberKind(r, kind) {
  if (r.slots.some(Boolean)) { log(`Chamber ${r.name} still holds skewers — empty it before switching it to ${KIND_NAME[kind]}.`); return false; }
  r.kind = kind; paintChamber(r); log(`Chamber ${r.name} now holds ${KIND_NAME[kind]}.`);
  const f = W.fridges[r.fi]; if (f) FX.focus(FX.boxOf(f, r.rk.lx - 0.18, 0.25, -0.35, r.rk.lx + 0.18, 1.36, DIM.depthF + 0.03), 3, KIND_COLOR[kind]);
  return true;
}
function inFridge(p) { const out = []; for (const r of S.racks) for (const sk of r.slots) if (sk && (!p || sk.product === p)) out.push(sk); return out; }
function freeCount(p) { return inFridge(p).filter((s) => s.state === 'mag').length; }
// how many cradles the rack must turn to bring cradle i to the top (signed, shortest way)
function rackDelta(r, i) { const n = DIM.rack.n; let d = (((i - r.target) % n) + n) % n; if (d > n / 2) d -= n; return d; }
// suggested mix to load now: share of recent demand minus what is still free in the fridge
function suggestedMix() {
  const dem = { pork: 4, lamb: 2, chicken: 1.5, veg: 2.5 }; // prior before any orders
  for (const o of S.orders) for (const it of o.items) dem[it.product] += it.qty;
  const tot = Object.values(dem).reduce((a, b) => a + b, 0);
  const want = {}, out = {};
  // each kind fills its own chambers: meat products share the meat cradles by demand, vegetables get the veg cradles
  for (const kind of ['meat', 'veg']) {
    const ps = PRODS.filter((p) => KIND(p) === kind), cap = DIM.rack.n * S.racks.filter((r) => r.kind === kind).length;
    const dk = ps.reduce((a, p) => a + dem[p], 0); let room = emptyCradles(kind).length;
    for (const p of ps) want[p] = Math.max(0, Math.round(cap * dem[p] / dk) - inFridge(p).length);
    // trim to the empty cradles available, largest shortfall first
    for (const p of ps.slice().sort((a, b) => want[b] - want[a])) { out[p] = Math.min(want[p], room); room -= out[p]; }
  }
  return { out, share: Object.fromEntries(PRODS.map((p) => [p, dem[p] / tot])) };
}

function newSkewer(product) {
  const obj = makeSkewer(product);
  W.root.add(obj);
  const sk = { id: 'sk_' + String(S.nextSk++).padStart(3, '0'), product, obj, state: 'mag', slot: null, order: null, prof: null, phase: 0, phaseT: 0, t: 0, core: 3, brown: 0, stepClock: 0, angleT: 0, pass: null, startAt: 0, done: false, label: null };
  obj.userData.sk = sk; SKP.set(sk.id, product);
  obj.traverse((o) => { if (o.isMesh) o.userData.skRef = sk; });
  const el = document.createElement('div'); el.className = 'lbl sk';
  const l = new CSS2DObject(el); l.position.set(0, 0.06, 0.05); l.visible = false; obj.add(l); sk.label = el; sk.labelObj = l; W.labels.push(l);
  colorSkewer(sk);
  return sk;
}

const _cRaw = new THREE.Color(), _cDone = new THREE.Color(), _cChar = new THREE.Color();
function colorSkewer(sk) {
  const P = PRODUCTS[sk.product]; const b = sk.brown;
  // every piece of a skewer shares one material (see makeSkewer), so the first piece sets it for all
  sk.obj.userData.chunks.slice(0, 1).forEach((ch) => {
    const k = ch.userData.cook; // tint that multiplies the painted vertex colours (fat browns less than lean)
    if (k) { _cRaw.setHex(k.raw); _cDone.setHex(k.done); _cChar.setHex(k.char); }
    else {
      _cRaw.setHex(P.raw ?? ch.userData.vegColor);
      if (P.done != null) _cDone.setHex(P.done); else _cDone.copy(_cRaw).multiplyScalar(0.55);
      _cChar.setHex(P.char);
    }
    const c = ch.material.color;
    if (b < 1) c.copy(_cRaw).lerp(_cDone, b); else c.copy(_cDone).lerp(_cChar, clamp((b - 1) / 0.8, 0, 1));
    const sear = ch.material.userData.sear; if (sear) sear.uCook.value = clamp(b, 0, 1);
  });
}

// event log: every decision the line makes, oldest at the top, scrollable. It follows new entries only while
// you are at the bottom, so scrolling up to read something isn't interrupted.
// Captions, the log and the alarm talk about "order #3" and "a pork skewer", never about ord_003 or sk_017.
const SKP = new Map();
function plain(s) {
  return String(s)
    .replace(/\b([Oo])rder ord_0*(\d+)/g, '$1rder #$2')
    .replace(/(^|[⚠✔] |<b>)?ord_0*(\d+)/g, (m, pre, n) => (pre != null ? pre + 'Order #' : 'order #') + n)
    .replace(/(^|[⚠✔] |<b>)?(sk_\d+)(?: \((\w+)\))?/g, (m, pre, id, prod) => { const p = prod || SKP.get(id) || ''; return (pre != null ? pre + 'A' : 'a') + (p ? ' ' + p : '') + ' skewer'; });
}
function log(msg) {
  msg = plain(msg);
  S.log.unshift({ t: S.t, msg });
  S.log.length = Math.min(S.log.length, 2000);
  const el = $('#logList'), atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  const d = document.createElement('div'); d.innerHTML = `<b>${mmss(S.t)}</b>${esc(msg)}`;
  el.append(d); while (el.children.length > 2000) el.firstChild.remove();
  $('#logN').textContent = S.log.length;
  $('#logLast').innerHTML = `<b>${mmss(S.t)}</b>${esc(msg)}`;
  if (atEnd) el.scrollTop = el.scrollHeight;
}

// ---------------- open flame (flame grills) ----------------
// A flame grill is the normal grill plus a pellet compartment in its front fuel drawer and a gate into the fuel lift.
// A flame burst: the gate lets a dose of wood pellets into the lift boot (~75 g/s) and the lift carries them up. Then
// either the ram and plough push them onto the bed like a charcoal batch (first design), or a flap in the lift head
// sends them to the thrower, a spinning paddle at the back wall that throws them over the whole bed (Versions tab).
// Every pellet (0.5 g) is followed on its own path to where it really lands. It catches only if the coals under it
// are hot enough, then flames for ~3 min and chars out, leaving 20 % of its weight as embers on the coal bed.
// The flame above each patch of bed comes from the pellets burning in that patch, and each skewer only gets the
// flame that burns under it.
const BURN_S = 180 / 0.15;   // seconds of flame per kg of pellets, for sizing a dose
const PEL_KG = 0.0005, GATE_KGS = 0.075, LIFT_S = 2.5, CHUTE_S = 0.35, GRAV = 9.81;
HEAT = makeHeat({ scene, bufH: () => post.rt.height, DIM, PEL_KG, collar: collarSize, card: document.getElementById('heatCard'), onVenue: (k, name, cfm, user) => {
  if (user && mine) mine.va = k; // set by hand while following: it is yours, and it stays when you stop
  if (user || !mine) localStorage.setItem('venueAir', String(k));
  if (!user) return;
  const m3h = Math.round(cfm * 1.699 / 10) * 10;
  const sw = ` Our airflow switch trips below ~${Math.round(HEAT.tripV * 2118.88).toLocaleString('en-US')} CFM: if it stays that low for 10 s, every fire is held and the alarm goes off.`;
  note(k === 0 ? "<b>Restaurant's exhaust off.</b> Only a weak draft goes up the duct, so the smoke and the carbon monoxide roll out under the hood into the room. This is what happens if their fan is off or broken." + sw
    : k < 1 ? `<b>Restaurant's exhaust at half of what we require (~${cfm.toLocaleString('en-US')} CFM, ${m3h.toLocaleString('en-US')} m³/h).</b> Watch the hood: whatever their fan can't take rolls out under the front lip.${sw}`
    : k === 1 ? `<b>Restaurant's exhaust at what we require: ~${cfm.toLocaleString('en-US')} CFM (${m3h.toLocaleString('en-US')} m³/h) at the collar.</b> The fan and duct are theirs; our machine ends at the collar on top of the hood.`
    : `<b>Restaurant's exhaust at double what we require (~${cfm.toLocaleString('en-US')} CFM).</b> All the smoke is caught, the air in their duct is cooler, and they must bring in the same amount of fresh air.`);
} });
const BED = { x0: -0.155, z0: -0.16, nx: 6, nz: 9, dx: 0.31 / 6, dz: 0.05 }, NCELL = 54;
const BED_Y = DIM.bedY + 0.004, PRE_Y = 0.81, WALL_X = 0.1485, FRONT_Z = 0.2835, FRONT_TOP = DIM.rimY, BAF_Z = -0.172, BAF_TOP = DIM.rimY + 0.004;
const FOOD_Z0 = -0.135, FOOD_Z1 = 0.248;
const THR_V0 = 0.42, THR_V1 = 2.25;  // paddle tip speed (m/s) at the start and the end of a throw: near → far
const cellOf = (x, z) => { const i = Math.floor((x - BED.x0) / BED.dx), j = Math.floor((z - BED.z0) / BED.dz); return i < 0 || i >= BED.nx || j < 0 || j >= BED.nz ? -1 : j * BED.nx + i; };
// how much of each bed row (along z) lies under the food on a skewer
const FOOD_W = Array.from({ length: BED.nz }, (_, j) => { const a = BED.z0 + j * BED.dz; return clamp((Math.min(a + BED.dz, FOOD_Z1) - Math.max(a, FOOD_Z0)) / BED.dz, 0, 1); });
const laneOf = (x) => clamp(Math.floor((x - BED.x0) / BED.dx), 0, BED.nx - 1);
const flameCfg = (p) => profiles[p].flame || { mode: 'off', min: 2, height: 130 };
function flameFor(product, ord) {
  const f = flameCfg(product);
  return !!W.nL && (f.mode === 'always' || (f.mode === 'order' && !!ord?.flameP?.[product]));
}
const wantsFlame = (sk) => flameFor(sk.product, sk.order);
const inFlamePhase = (sk) => cooking(sk) && sk.state === 'slot' && !!sk.prof?.phases[sk.phase]?.flame;
// seconds of flame this grill still needs: a flame skewer on its way, or one in its flame phase
function flameNeed(m) {
  let need = 0;
  for (const s of S.slots) if (s.m === m) {
    if (s.reserved?.flameGo) need = Math.max(need, flameCfg(s.reserved.product).min * 60 + 10);
    if (inFlamePhase(s.sk)) { const ph = s.sk.prof.phases[s.sk.phase]; need = Math.max(need, ph.min * 60 - s.sk.phaseT); }
  }
  return need;
}
// a flame grill is busy with flame (burning, dosing, or someone on the way for it)
const flamey = (m) => !!(m.flameKit && (m.kick || m.flameI > 0.05 || S.slots.some((x) => x.m === m && (x.reserved?.flameGo || inFlamePhase(x.sk)))));
// keep the charcoal feed off a flame grill while pellets ride the lift, and while a burst runs or is about to
const holdRam = (m) => m.flameKit && (!!m.kick?.dose || ((m.kick || S.flameSoon) && m.E > 0.5));
function flameSoonAny() {
  if (!W.nL) return false;
  for (const o of S.orders) for (const sk of o.sk) {
    if (sk.state === 'queued' && sk.startAt - S.t < 240 && wantsFlame(sk)) return true;
    if (sk.state === 'picking' && sk.flameGo) return true;
  }
  return false;
}
const thrOn = (m) => !!m.g.userData.flameKit?.thrower;
function startDose(m, kg) {
  kg = Math.min(kg, m.pellets);
  if (kg < 0.01) return false;
  const n = Math.round(kg / PEL_KG);
  m.kick.dose = { stage: 'wait', kg: n * PEL_KG, n, fed: 0, t: 0, said: false, thr: thrOn(m) };
  return true;
}
// a new pellet through the gate: its own size, burn time and luck catching
function newPellet() {
  const L = 190 + Math.random() * 60;
  return { st: 'lift', u: 0, x: 0, y: 0, z: 0, rx: Math.random() * 6.28, ry: Math.random() * 6.28, c: 0, lit: false, a: 0, L, fd: L * 0.8, k: 0.7 + Math.random() * 0.7, cell: -1, wet: false };
}
// seconds a pellet needs on this bed to catch (Infinity: the coals under it are too cold to light it)
function catchSecs(m, p, fN) {
  const T = m.T, E = m.E;
  if (T < 330 || E < 0.08) return fN > 0.3 ? 25 * p.k / fN : Infinity;   // only a flame right next to it can still light it
  return 20 * Math.pow(320 / (T - 330), 1.5) * Math.sqrt(0.5 / clamp(E, 0.1, 1)) * p.k * (m.air > 0.9 ? 1 : 1.35) / (1 + 1.5 * fN);
}
// a thrown pellet's flight, worked out once at launch: free fall, off the side and front walls, onto the bed (or
// against the baffle, back into the pre-burn chamber). Stored as straight-gravity pieces so any moment can be drawn.
function flyPath(p, x, y, z, vx, vy, vz, t0) {
  const segs = []; p.segs = segs;
  for (let n = 0; ; n++) {
    segs.push({ t0, x, y, z, vx, vy, vz });
    const tb = (vy + Math.sqrt(vy * vy + 2 * GRAV * Math.max(0, y - BED_Y))) / GRAV;
    let t = tb, kind = 'bed';
    if (z < BAF_Z && vz > 0) { const tz = (BAF_Z - z) / vz; if (tz < t && y + vy * tz - GRAV / 2 * tz * tz < BAF_TOP) { t = tz; kind = 'baffle'; } }
    if (vx) { const tw = (Math.sign(vx) * WALL_X - x) / vx; if (tw > 1e-4 && tw < t) { t = tw; kind = 'side'; } }
    if (vz > 0) { const tf = (FRONT_Z - z) / vz; if (tf > 1e-4 && tf < t) { t = tf; kind = 'front'; } }
    const nx = x + vx * t, ny = y + vy * t - GRAV / 2 * t * t, nz = z + vz * t, nvy = vy - GRAV * t;
    if (kind === 'bed' || n >= 5) { p.land = { t: t0 + t, x: nx, z: nz, vx, vz }; return; }
    if (kind === 'baffle') { p.land = { t: t0 + t + 0.2, x: nx, z: -0.2 + (Math.random() - 0.5) * 0.04, pre: true }; return; }
    if (kind === 'front' && ny > FRONT_TOP) { p.land = { t: t0 + t, out: true }; return; }
    if (kind === 'side') { vx = -vx * 0.35; vz *= 0.75; } else { vz = -vz * 0.25; vx *= 0.7; }
    x = nx; y = ny; z = nz; vy = Math.min(nvy, 0) * 0.5; t0 += t;
  }
}
function flyPos(p, t) {
  let s = p.segs[0]; for (const q of p.segs) if (q.t0 <= t) s = q;
  const d = Math.max(0, t - s.t0); return [s.x + s.vx * d, s.y + s.vy * d - GRAV / 2 * d * d, s.z + s.vz * d];
}
function toBed(m, p) {
  p.st = 'bed'; p.y = BED_Y; p.x = clamp(p.x, -WALL_X, WALL_X); p.z = clamp(p.z, BED.z0 + 0.004, FRONT_Z); p.cell = cellOf(p.x, p.z);
}
// where the food is lifted out of the thrower's way: every place on this grill at the top (250 mm)
const allRaised = (m) => S.slots.every((s) => s.m !== m || s.h >= 247);
function flameStep(m, dt) {
  if (!m.flameKit) return;
  m.pel ||= []; m.pf ||= new Float32Array(NCELL);
  const k = m.kick, off = S.powerOff > 0 || !!S.airTrip; // held: no pellets go in
  if (m.out || m.drenchT > 0) for (const p of m.pel) { p.lit = false; p.wet = true; }   // water: the pellets go out and stay soaked
  if (k && (m.out || m.drenchT > 0 || m.cold)) { endThrow(m); m.kick = null; m.gateOpen = false; if (m.ramWhat === 'pellets') m.ramWhat = 'coal'; }
  pelStep(m, dt);
  const need = flameNeed(m);
  if (!m.kick) {
    if (need <= 0 || m.out || m.cold || m.drenchT > 0 || off) return;
    if (m.pellets < 0.02) { if (!m.pelWarned) { m.pelWarned = true; log(`⚠ G${m.i + 1}: flame wanted but the pellet compartment is empty — pull out the fuel drawer and fill the pellet side.`); } return; }
    m.kick = { dose: null, burnt: 0, flameT: 0, lit: false, coldSaid: false, t0: S.t };
    startDose(m, clamp((need + 10) / BURN_S, 0.03, FL.dose / 1000));
    log(`G${m.i + 1}: flame wanted — ${Math.round(m.kick.dose.kg * 1000)} g of wood pellets through the gate into the fuel lift${m.kick.dose.thr ? ', on to the thrower' : ''}.`);
    return;
  }
  const kk = m.kick, d = kk.dose;
  if (d && !off) doseStep(m, d, dt);
  // the flame: lit when a third of the bed's worth of flame burns, out when no pellet flames any more
  if (!kk.lit && m.flameI >= 0.3) {
    kk.lit = true; kk.litT = S.t; log(`G${m.i + 1}: open flame up — the hot coals lit the first pellets.`);
    if (m.flameNote) { m.flameNote = false; m.flameNote2 = true; if (trail?.st === 'grill' && trail.mi === m.i) view('flame', m.i, true); note(`<b>G${m.i + 1}: the open flame is up.</b> The hot coals light the pellets where they lie, the flame spreading as more of them catch.`); }
  }
  // once every pellet that can catch has caught: how much of each skewer really has flame under it
  if (kk.lit && !kk.full && !d && (S.t - kk.litT > 45 || !m.pel.some((p) => p.cell >= 0 && !p.lit && !p.wet))) {
    kk.full = true; log(`G${m.i + 1}: full flame. ${coverTxt(m)}`);
    if (m.flameNote2) { m.flameNote2 = false; note(`<b>G${m.i + 1}: the flame is at its fullest.</b> ${coverTxt(m, true)}`); }
  }
  if (kk.lit) kk.flameT += dt;
  const burning = m.pel.some((p) => p.lit), waiting = m.pel.filter((p) => !p.lit && !p.wet && p.st === 'bed');
  // pellets that lie dark: the coals under them are too cold to light them
  if (!kk.coldSaid && waiting.length > 20 && !burning && (m.T < 330 || m.E < 0.08) && S.t - (kk.landT ?? S.t) > 15) {
    kk.coldSaid = true; log(`⚠ G${m.i + 1}: ${waiting.length} pellets lie dark on the bed — the coals under them are too cold (${Math.round(m.T)} °C) to light them.`);
    if (m.flameNote) note(`<b>G${m.i + 1}: the pellets don't light.</b> The coals under them are only ${Math.round(m.T)} °C; wood pellets need glowing coals (above ~330 °C) to catch. They lie there dark until the bed is hot again.`);
  }
  // dark pellets on a cold bed keep this kick open: no fresh dose goes onto them, they catch if the bed heats up again
  if (!d && !burning && !waiting.length && !m.pel.some((p) => p.st !== 'bed' && p.st !== 'pre')) {
    if (kk.lit) log(`G${m.i + 1}: flame out after ${mmss(kk.flameT)} — ${Math.round(kk.burnt * 1000)} g of pellets left ${Math.round(kk.burnt * 200)} g of embers on the coal bed.`);
    m.kick = null; return;
  }
  // top up before the flame runs out, if a skewer still needs flame
  const left = flameLeft(m);
  if (!d && !off && need > left + 10 && left < 25 && m.pellets >= 0.01 && kk.lit) startDose(m, clamp((need - left + 20) / BURN_S, 0.03, FL.dose / 1000));
}
// seconds of flame still to come from the pellets on this bed
function flameLeft(m) { let t = 0; for (const p of m.pel) if (!p.wet && p.cell >= 0) t = Math.max(t, p.lit ? p.fd - p.a : p.fd); return t; }
// the dose on its way: gate → lift → (ram → pre-burn → plough) or (flap → chute → thrower)
function doseStep(m, d, dt) {
  const kk = m.kick;
  if (d.stage === 'wait') {
    const liftBusy = m.ramT >= 0 && m.ramT < m.ramLift;   // the lift is carrying charcoal up
    if (d.thr ? liftBusy : (m.ramT >= 0 || m.ploughT >= 0 || m.pre.state === 'lighting')) { if (!d.thr && m.pre.state === 'lighting' && !d.said) { d.said = true; log(`G${m.i + 1}: pellets wait for the charcoal batch in the pre-burn chamber to finish lighting.`); } return; }
    d.stage = 'gate'; d.t = 0; m.gateOpen = true; m.flap = d.thr ? 1 : 0;
    if (d.thr) { m.throwHold = true; d.gateT = d.kg / GATE_KGS; }
    else { m.ramT = 0; m.ramWhat = 'pellets'; m.ramLift = d.kg / GATE_KGS + LIFT_S; }
  }
  d.t += dt;
  // the gate lets pellets into the lift boot at a steady rate and the drawer is counted off as they go; with the
  // thrower it holds back until the food is nearly up, so the pellets reach the paddle as the last skewer arrives
  if (d.stage === 'gate') {
    const go = !d.thr || S.slots.every((s) => s.m !== m || s.h >= 250 - 25 * LIFT_S);
    if (go) {
      const want = Math.min(d.n, Math.floor((d.fed * PEL_KG + GATE_KGS * dt) / PEL_KG + 1e-6));
      for (; d.fed < want && m.pellets >= PEL_KG; d.fed++) { m.pellets -= PEL_KG; m.pel.push(newPellet()); }
      if (d.fed >= d.n || m.pellets < PEL_KG) { m.gateOpen = false; d.stage = d.thr ? 'throw' : 'ram'; d.n = d.fed; }
    }
  }
  if (d.thr && (d.stage === 'gate' || d.stage === 'throw')) {
    if (!d.thrSaid && d.stage === 'throw' || (d.stage === 'gate' && d.fed > 0 && !d.thrSaid)) { d.thrSaid = true; startThrowView(m); }
    if (d.stage === 'throw' && !m.pel.some((p) => p.st === 'lift' || p.st === 'chute' || p.st === 'fly')) { d.stage = 'done'; }
  }
  if (!d.thr) {
    if (d.stage === 'ram' && m.ramT < 0) { d.stage = 'plough'; m.ploughT = 0; }
    else if (d.stage === 'plough' && m.ploughT >= 8) { d.stage = 'done'; }
  }
  if (d.stage === 'done') {
    kk.dose = null; kk.landT = S.t; m.flap = 0; endThrow(m);
    if (m.flameI < 0.3) kk.lit = false;
    log(`G${m.i + 1}: ${d.fed} pellets (${Math.round(d.fed * PEL_KG * 1000)} g) are down, ${coverTxt(m, false, true)}`);
  }
}
function endThrow(m) {
  if (!m.throwHold) return; m.throwHold = false;
  if (m.thrSp0 != null) { const sp = m.thrSp0; m.thrSp0 = null; if (speed === 1) setSpeed(sp); }
  if (trail?.hold === m.i) trail.hold = null;
}
// the demo watches the throw at 1×, close up, then goes on following the order
function startThrowView(m) {
  if (!m.flameNote) return;
  if (speed > 1) { m.thrSp0 = speed; setSpeed(1); }
  if (trail) trail.hold = m.i;
  view('flame', m.i, true);
  note(`<b>G${m.i + 1}: the thrower.</b> Every skewer place on this grill rises to the top first, so nothing is in the way. The flap in the lift head sends the pellets down the chute to the spinning paddle at the back, which speeds up from slow to fast: the first pellets land near the back, the last ones at the front.${m.thrSp0 != null ? ' Slowed to 1× so you can watch.' : ''}`);
}
// every pellet's own step: up the lift, along its path, resting, catching, flaming, charring out
function pelStep(m, dt) {
  const P = m.pel, f = m.pf, fk = m.g.userData.flameKit, th = fk.thrower, d = m.kick?.dose, off = S.powerOff > 0 || !!S.airTrip;
  // the lift runs while pellets ride it (with the thrower it waits at the top until the food is up)
  const liftGo = !off && (!d?.thr || allRaised(m) || !P.some((p) => p.st === 'lift' && p.u >= 0.97));
  m.liftPel = liftGo && P.some((p) => p.st === 'lift');
  // the thrower's paddle: speeds up through the throw (near → far), then runs down
  if (th) {
    const tgt = d?.thr && d.stage !== 'wait' && (d.stage !== 'done') ? (d.arr0 == null ? THR_V0 : THR_V0 + (THR_V1 - THR_V0) * clamp((S.t - d.arr0) / Math.max(0.5, d.gateT), 0, 1)) : 0;
    m.thrV = (m.thrV || 0) + clamp(tgt - (m.thrV || 0), -3 * dt, 4 * dt);
    if (off) m.thrV = Math.max(0, m.thrV - 3 * dt);
  }
  // flame per patch of bed: grams of pellets flaming in it (2 g or more = full flame there)
  f.fill(0);
  for (const p of P) if (p.lit && p.a < p.fd && p.cell >= 0) f[p.cell] += PEL_KG * 1000;
  for (let c = 0; c < NCELL; c++) f[c] = Math.min(1, f[c] / 2);
  const nb = (c) => { const i = c % BED.nx, j = (c / BED.nx) | 0; let v = f[c]; if (i > 0) v = Math.max(v, f[c - 1] * 0.6); if (i < BED.nx - 1) v = Math.max(v, f[c + 1] * 0.6); if (j > 0) v = Math.max(v, f[c - BED.nx] * 0.6); if (j < BED.nz - 1) v = Math.max(v, f[c + BED.nx] * 0.6); return v; };
  let gone = 0;
  for (let i = 0; i < P.length; i++) {
    const p = P[i];
    if (p.st === 'lift') {
      if (liftGo) p.u += dt / LIFT_S;
      if (p.u >= 1) { if (d?.thr) { p.st = 'chute'; p.u = 0; p.co = (Math.random() - 0.5) * 0.04; } else { p.st = 'chan'; p.cx = 0.045 + (Math.random() - 0.5) * 0.17; p.cz = -0.52 + Math.random() * 0.14; p.co = Math.random() * 0.03; } }
      continue;
    }
    if (p.st === 'chute') { p.u += dt / CHUTE_S; if (p.u >= 1) { p.st = 'disc'; p.u = 0; } continue; }
    if (p.st === 'disc') {
      p.u += dt; if (p.u < 0.06) continue;
      if (d && d.arr0 == null) d.arr0 = S.t;   // the ramp from slow to fast starts with the first pellet off the paddle
      // off the paddle tip: direction across a ±45° fan that drifts a little with speed, speed = tip speed ± 10 %
      const v = Math.max(0.15, (m.thrV || THR_V0) * (0.9 + Math.random() * 0.2));
      const th0 = (m.thrV - (THR_V0 + THR_V1) / 2) * 0.08 + (Math.random() * 2 - 1) * 0.785, el = 0.14 + Math.random() * 0.07;
      const sx = Math.sin(th0), sz = Math.cos(th0);
      flyPath(p, th.x + sx * th.r, th.y, th.z + sz * th.r, v * Math.cos(el) * sx, v * Math.sin(el), v * Math.cos(el) * sz, S.t);
      p.st = 'fly'; continue;
    }
    if (p.st === 'fly') {
      if (S.t >= p.land.t) {
        const L = p.land;
        if (L.out) { p.st = 'gone'; gone++; continue; }
        p.x = L.x + (Math.random() - 0.5) * 0.02 + (L.vx || 0) * 0.004; p.z = L.z + (Math.random() - 0.5) * 0.02 + (L.vz || 0) * 0.006;
        if (L.pre) { p.st = 'pre'; p.y = PRE_Y; p.cell = -1; p.z0 = p.z; p.off = 0.003 + Math.random() * 0.035; p.stay = null; p.behind = m.ploughT >= 0; } else toBed(m, p);
        p.segs = null;
      }
      continue;
    }
    if (p.st === 'chan') {
      // the ram's stroke tips the channel over the pre-burn chamber's back wall: they drop onto its floor
      if (m.ramT < 0 || m.ramT >= (m.ramLift ?? 4.5) + 6) {
        p.st = 'pre'; p.y = PRE_Y; p.cell = -1;
        p.x = clamp(0.045 + (Math.random() - 0.5) * 0.25, -WALL_X, WALL_X); p.z = -0.33 + Math.random() * 0.12;
        p.z0 = p.z; p.off = 0.003 + Math.random() * 0.035; p.stay = Math.random() < 0.15 ? -0.16 + Math.random() * 0.2 : null; p.behind = m.ploughT >= 0;
      }
      continue;
    }
    if (p.st === 'pre' && p.z0 != null) {
      // the plough blade pushes whatever lies in front of it (not what came in behind it, nor what lies in the gaps
      // beside the blade); a few pellets drop into gaps between the coals on the way
      if (m.ploughT < 0) p.behind = false;
      else if (m.ploughT < 8 && !p.behind && Math.abs(p.x) < 0.145) {
        const zf = -0.332 + m.ploughT / 8 * 0.38 + p.off;
        if (zf > p.z0) p.pl = true;
        if (p.pl) { p.z = p.stay != null ? Math.max(p.z0, Math.min(zf, p.stay)) : zf; p.y = p.z < -0.2 ? PRE_Y : p.z < -0.155 ? PRE_Y + (BED_Y - PRE_Y) * (p.z + 0.2) / 0.045 : BED_Y; }
      } else if (m.ploughT >= 8) {
        if (p.pl && p.z > -0.16) { toBed(m, p); p.z0 = null; }
        p.pl = false; p.behind = true;
      }
    }
    if (p.st !== 'bed' && p.st !== 'pre') continue;
    if (p.wet) continue;
    if (!p.lit) {
      const tc = p.cell >= 0 ? catchSecs(m, p, nb(p.cell)) : catchSecs(m, p, 0) * 3;   // the pre-burn chamber is beside the coals, not on them
      if (tc < Infinity) { p.c += dt / tc; if (p.c >= 1) p.lit = true; }
    } else {
      p.a += dt;
      if (p.a >= p.L) { p.st = 'gone'; m.E += PEL_KG * 0.2; if (m.kick) m.kick.burnt += PEL_KG; }
    }
  }
  if (gone || P.some((p) => p.st === 'gone')) m.pel = P.filter((p) => p.st !== 'gone');
  // each skewer gets the flame under its own food: the patches in its lane (and a little from the lanes beside it)
  let tot = 0; for (let c = 0; c < NCELL; c++) tot += f[c];
  m.flameI = clamp(tot / 16, 0, 1);
  for (const s of S.slots) if (s.m === m) s.flameCov = slotCover(m, s.sl.dx);
}
function slotCover(m, x) {
  const f = m.pf, i = laneOf(x); let a = 0, w = 0;
  for (let j = 0; j < BED.nz; j++) {
    const c = j * BED.nx + i; let v = f[c];
    if (i > 0) v = Math.max(v, f[c - 1] * 0.5); if (i < BED.nx - 1) v = Math.max(v, f[c + 1] * 0.5);
    a += v * FOOD_W[j]; w += FOOD_W[j];
  }
  return a / w;
}
// how much of a skewer's length has flame under it: the share of its food over patches with real flame
function slotLenCov(m, x) {
  const f = m.pf, i = laneOf(x); let a = 0, w = 0;
  for (let j = 0; j < BED.nz; j++) { const c = j * BED.nx + i; const v = Math.max(f[c], i > 0 ? f[c - 1] * 0.5 : 0, i < BED.nx - 1 ? f[c + 1] * 0.5 : 0); if (v >= 0.25) a += FOOD_W[j]; w += FOOD_W[j]; }
  return a / w;
}
// in words: where the pellets landed, measured from the pellets themselves
function landTxt(m) {
  const rows = Array(BED.nz).fill(0), lanes = Array(BED.nx).fill(0); let n = 0, pre = 0;
  for (const p of m.pel) { if (p.st === 'pre') pre++; if (p.cell < 0) continue; n++; rows[(p.cell / BED.nx) | 0]++; lanes[p.cell % BED.nx]++; }
  if (!n) return pre ? `all ${pre} pellets are still in the pre-burn chamber.` : '';
  const out = [], pc = (v) => Math.round(v / n * 100);
  const front = rows.slice(5).reduce((a, v) => a + v, 0), back = rows[0] + rows[1];
  out.push(`${pc(front)}% lie in the front half of the bed`);
  if (back < n * 0.08) out.push(`almost none in the 10 cm next to the back wall`);
  const side = (lanes[0] + lanes[BED.nx - 1]) / 2, mid = (lanes[2] + lanes[3]) / 2;
  if (side > mid * 1.4) out.push(`the outer lanes got ${(side / Math.max(1, mid)).toFixed(1)}× as many as the middle ones`);
  else if (mid > side * 1.4) out.push(`the middle lanes got ${(mid / Math.max(1, side)).toFixed(1)}× as many as the outer ones`);
  const empty = lanes.map((v, i) => (v < n * 0.03 ? i : -1)).filter((i) => i >= 0);
  if (empty.length) out.push(`next to none in ${empty.length > 1 ? 'the ' + empty.length + ' lanes' : 'the lane'} on the ${empty.every((i) => i < BED.nx / 2) ? 'left' : empty.every((i) => i >= BED.nx / 2) ? 'right' : 'sides'}`);
  if (pre) out.push(`${pre} fell short into the pre-burn chamber`);
  return out.join(', ') + '.';
}
// how much of each skewer place has flame under it, and where the pellets lie
function coverTxt(m, html = false, landed = false) {
  const b = (t) => (html ? `<b>${t}</b>` : t), thr = thrOn(m);
  if (landed) return `${thr ? 'thrown' : 'pushed in by the plough'}; ${landTxt(m)}`;
  const pc = S.slots.filter((s) => s.m === m).map((s) => Math.round(slotLenCov(m, s.sl.dx) * 100));
  const per = `flame under ${pc.map((v) => `${v}%`).join(' / ')} of the skewer length on places 1–${pc.length}`;
  return `${thr ? 'Pellet thrower' : 'Plough only'}: ${b(per)}. Where they landed: ${landTxt(m)}${!thr && html ? ' The front of every skewer gets no flame, only the coals.' : ''}`;
}

function cookTime(product, flame = false) {
  const ph = profiles[product].phases; const t = ph.reduce((a, p) => a + p.min * 60, 0);
  return flame ? t + (flameCfg(product).min - ph[0].min) * 60 : t;
}

// API-shaped order entry
function submitOrder(items, source = 'panel', serve = null, flame = null) {
  const sv = W.post && plated(serve) ? serve : null;
  // flame: { veg: true } — the order asks for open flame on that product (used by products set to 'When the order asks')
  const flameP = Object.fromEntries(Object.entries(flame || {}).filter(([p, v]) => v && items[p] > 0));
  const fl = (p) => flameFor(p, { flameP });
  const req = { items: Object.entries(items).filter(([, q]) => q > 0).map(([product, qty]) => ({ product, qty, ...(flameP[product] ? { flame: true } : {}) })) };
  if (W.post) req.serve = serveApi(sv || serveCopy('skewers'));
  const count = req.items.reduce((a, i) => a + i.qty, 0);
  if (!count) return { status: 400, body: { error: 'empty_order' } };
  if (count > passN()) { // every skewer of an order waits on the pass until the last one is off the fire
    const res = { status: 422, body: { error: 'order_too_big', max: passN() } };
    log(`Order rejected (422): ${count} skewers, but the pass holds ${passN()}. Send it as smaller orders.`);
    showApi(req, res); return res;
  }
  const short = {};
  for (const { product, qty } of req.items) { const have = freeCount(product); if (have < qty) short[product] = have; }
  if (Object.keys(short).length) {
    const res = { status: 409, body: { error: 'insufficient_stock', available: Object.fromEntries(PRODS.map((p) => [p, freeCount(p)])) } };
    log(`Order rejected (409): not enough ${Object.keys(short).join(', ')} in the magazine.`);
    showApi(req, res); return res;
  }
  const id = 'ord_' + String(S.nextOrd++).padStart(3, '0');
  const color = ORDER_COLORS[(S.nextOrd - 2) % ORDER_COLORS.length];
  const maxCook = Math.max(...req.items.map((i) => cookTime(i.product, fl(i.product))));
  // plating: ~16 s of robot and strip time per skewer, plus the belt run and the doses per tray
  const plateT = sv ? 16 * count + Math.ceil(count / POST.perTray) * (12 + sv.t.length * 3.5 + sv.s.length * 1.5 + sv.c.length * 2.5) : 0;
  const readyAt = S.t + 30 * count + maxCook + 60 + plateT;
  const ord = { id, items: req.items, color, readyAt, created: S.t, sk: [], status: 'cooking', readyT: null, serve: sv, flameP };
  // reserve skewers now; which physical skewer serves the order is decided at pick time (the nearest one)
  for (const { product, qty } of req.items) {
    const free = inFridge(product).filter((s) => s.state === 'mag');
    for (let k = 0; k < qty; k++) { const sk = free[k]; sk.order = ord; sk.state = 'queued'; sk.startAt = readyAt - cookTime(product, fl(product)) - 40; ord.sk.push(sk); }
  }
  S.orders.push(ord);
  const res = { status: 201, body: { id, status: 'accepted', ready_at: '+' + mmss(readyAt - S.t), ...(sv ? { serve: sv.style, trays: Math.ceil(count / POST.perTray) } : {}), skewers: ord.sk.map((s) => ({ id: s.id, product: s.product })) } };
  log(`${source === 'demo' ? 'Demo order' : 'Order'} ${id}: ${req.items.map((i) => i.qty + ' ' + i.product + (fl(i.product) ? ' (open flame)' : '')).join(' + ')}${sv ? ', as ' + serveName(sv) : ''} → ready in ~${mmss(readyAt - S.t)}.`);
  showApi(req, res);
  renderOrders();
  return res;
}
let lastApi = null;
function showApi(req, res) { lastApi = { req, res }; if (curTab === 'order') renderOrderTab(); }

// ---- robot ----
const TRAVEL_Y = DIM.forkRestY;
function wp(obj) { const v = new THREE.Vector3(); obj.getWorldPosition(v); return v; }
function robotNextJob() {
  const r = S.robot;
  // 1) unload finished skewers
  for (const slot of waitingOnGrill()) {
    const sh = shelfFor(slot.sk);
    if (sh) { slot.sk.unloading = true; sh.res = slot.sk; return planUnload(slot, sh, true); }
    if (!passOk(slot.sk.order)) continue;
    const free = S.passSlots.find((p) => !p.sk && !p.res);
    slot.sk.unloading = slot.sk.order.passOpen = true; free.res = slot.sk; return planUnload(slot, free);
  }
  // 2) move skewers of a finished order from the pass into the toppings module's strip cradle
  const pj = planPlate(); if (pj) return pj;
  // 3) load due skewers
  const lead = 25;
  // an order that already holds pass places gets the grill places its last skewers need, before any other order
  const open = S.slots.filter(slotOpen).length, owed = S.orders.reduce((a, o) => a + (o.passOpen ? o.sk.filter((x) => x.state === 'queued').length : 0), 0);
  for (const ord of S.orders) for (const sk of ord.sk) {
    if (sk.state !== 'queued' || S.t < sk.startAt - lead) continue;
    if (!ord.passOpen && open <= owed) continue;
    const slot = pickSlot(sk); if (!slot) continue; // a flame skewer may wait for a flame place while others go on
    const pk = nearestSame(sk);
    slot.reserved = pk; pk.state = 'picking';
    pk.flameGo = !!slot.m.flameKit && wantsFlame(pk);
    if (sk.flameWaitSince != null || pk.flameWaitSince != null) { sk.flameWaitSince = pk.flameWaitSince = null; }
    return planLoad(pk, slot);
  }
  return null;
}
// any skewer of the same product still waiting in the fridge can serve this order: take the one the racks reach fastest,
// and hand the other its place in the schedule (free or another order's later start)
function nearestSame(sk) {
  const cand = inFridge(sk.product).filter((s) => s.state === 'mag' || s.state === 'queued');
  cand.sort((a, b) => Math.abs(rackDelta(a.cr.r, a.cr.i)) - Math.abs(rackDelta(b.cr.r, b.cr.i)));
  const best = cand[0];
  if (!best || best === sk) return sk;
  const A = { order: sk.order, state: sk.state, startAt: sk.startAt }, B = { order: best.order, state: best.state, startAt: best.startAt };
  if (A.order) A.order.sk[A.order.sk.indexOf(sk)] = best;
  if (B.order) B.order.sk[B.order.sk.indexOf(best)] = sk;
  Object.assign(best, A); Object.assign(sk, B);
  return best;
}
const slotOpen = (s) => !S.airTrip && !s.sk && !s.reserved && !s.m.cold && !s.m.out && s.m.T > 450;
function pickSlot(sk) {
  const product = sk.product, pref = profiles[product].bed;
  const free = S.slots.filter(slotOpen);
  const near = (a, b) => Math.abs(a.m.sp - pref) - Math.abs(b.m.sp - pref) || a.m.i - b.m.i;
  if (wantsFlame(sk)) {
    // flame food: a free place on a flame grill with pellets (or a flame already burning) — one already flaming first,
    // then one with no other food on it
    const fs = free.filter((s) => s.m.flameKit && (s.m.pellets >= 0.02 || s.m.flameI > 0.3));
    if (fs.length) {
      const other = (m) => S.slots.some((x) => x.m === m && ((cooking(x.sk) && !x.sk.onFlame) || (x.reserved && !x.reserved.flameGo)));
      fs.sort((a, b) => flamey(b.m) - flamey(a.m) || other(a.m) - other(b.m) || near(a, b));
      return fs[0];
    }
    if (FL.noFree === 'wait' && S.mods.some((m) => m.flameKit && !m.out)) {
      if (sk.flameWaitSince == null) { sk.flameWaitSince = S.t; log(`${sk.id} (${product}) waits for a place on a flame grill (setting: wait for flame).`); }
      return null;
    }
    if (!sk.coalsSaid) { sk.coalsSaid = true; log(`${sk.id} (${product}): no flame place free — cooks on the coals (setting).`); }
  }
  // other food: never onto a flame grill that is flaming or about to; flame grills only when the rest are full
  let pool = free.filter((s) => !flamey(s.m));
  if (FL.other === 'never' && W.nL < W.nG) pool = pool.filter((s) => !s.m.flameKit);
  pool.sort((a, b) => a.m.flameKit - b.m.flameKit || near(a, b));
  return pool[0];
}
function planLoad(sk, slot) {
  const r = sk.cr.r, ci = sk.cr.i;
  const steps = [];
  // the rack starts turning while the robot travels to it
  steps.push({ fn: () => { r.target += rackDelta(r, ci); } });
  steps.push({ y: TRAVEL_Y }, { fn: () => { r.lidTarget = 1; } });
  steps.push({ x: () => wp(r.rk.anchor).x });
  steps.push({ wait: () => r.lidOpen > 0.95 && Math.abs(r.pos - r.target) < 1e-3 });
  steps.push({ y: () => wp(r.rk.anchor).y + 0.006 });
  steps.push({ dur: 1.2, fn: () => {
    r.slots[ci] = null; sk.cr = null;
    sk.state = 'robot'; S.robot.carry = sk; } });
  steps.push({ y: TRAVEL_Y }, { fn: () => { r.lidTarget = 0; } });
  steps.push({ fn: () => { slot.hT = 250; } });
  steps.push({ x: () => wp(slot.sl.anchor).x });
  steps.push({ wait: () => Math.abs(slot.h - 250) < 2 });
  steps.push({ y: () => wp(slot.sl.anchor).y + 0.006 });
  steps.push({ dur: 1.2, fn: () => { S.robot.carry = null; startCook(sk, slot); } });
  steps.push({ y: TRAVEL_Y });
  return { kind: 'load', sk, steps, a: r.rk.anchor, b: slot.sl.anchor, slot };
}
// input shelf (pass version 'shelf'): a skewer of a plated order goes straight to the toppings module when the entry
// place is free and the shelf holds only that order's skewers (so one order never waits behind another's)
function shelfFor(sk) {
  const P = S.post; if (!P || !P.ib || !sk.order?.serve) return null;
  const e = P.ib[0]; if (e.sk || e.res) return null;
  const on = [...P.ib.flatMap((x) => [x.sk, x.res]), P.feed?.sk].filter(Boolean);
  return on.every((x) => x.order === sk.order) ? e : null;
}
function planUnload(slot, ps, shelf = false) {
  const sk = slot.sk; const steps = [];
  steps.push({ y: TRAVEL_Y }, { fn: () => { slot.hT = 250; } });
  steps.push({ x: () => wp(slot.sl.anchor).x });
  steps.push({ wait: () => Math.abs(slot.h - 250) < 2 });
  steps.push({ y: () => wp(slot.sl.anchor).y + 0.006 });
  steps.push({ dur: 1.2, fn: () => { slot.sk = null; sk.slot = null; sk.state = 'robot'; S.robot.carry = sk; } });
  steps.push({ y: TRAVEL_Y });
  steps.push({ x: () => wp(ps.a).x });
  steps.push({ y: () => wp(ps.a).y + 0.006 });
  if (shelf) steps.push({ dur: 1.2, fn: () => { S.robot.carry = null; ps.sk = sk; ps.res = null; sk.ib = ps; sk.state = 'inbuf'; log(`${sk.id} → toppings input shelf (skips the pass).`); checkOrder(sk.order); } });
  else steps.push({ dur: 1.2, fn: () => { S.robot.carry = null; ps.sk = sk; ps.res = null; sk.pass = ps; sk.state = 'pass'; checkOrder(sk.order); } });
  steps.push({ y: TRAVEL_Y });
  return { kind: 'unload', sk, steps, a: slot.sl.anchor, b: ps.a, slot, shelf, ps };
}
function stepRobot(dt) {
  const r = S.robot;
  if (!r.job) { r.job = robotNextJob(); if (!r.job) return; r.i = 0; r.tt = 0; }
  let budget = dt;
  while (budget > 0 && r.job) {
    const st = r.job.steps[r.i];
    if (!st) { r.job = null; break; }
    if (st.y !== undefined) {
      const ty = typeof st.y === 'function' ? st.y() : st.y; const d = ty - r.y; const v = 0.3;
      const mv = Math.sign(d) * Math.min(Math.abs(d), v * budget); r.y += mv; budget -= Math.abs(mv) / v;
      if (Math.abs(ty - r.y) < 1e-4) r.i++; else break;
    } else if (st.x !== undefined) {
      const tx = typeof st.x === 'function' ? st.x() : st.x; const d = tx - r.x; const v = 0.6;
      const mv = Math.sign(d) * Math.min(Math.abs(d), v * budget); r.x += mv; budget -= Math.abs(mv) / v;
      if (Math.abs(tx - r.x) < 1e-4) r.i++; else break;
    } else if (st.wait) { if (st.wait()) r.i++; else break; }
    else if (st.dur) { r.tt += budget; if (r.tt >= st.dur) { budget = r.tt - st.dur; r.tt = 0; st.fn && st.fn(); r.i++; } else budget = 0; }
    else { st.fn && st.fn(); r.i++; }
  }
}

function startCook(sk, slot) {
  sk.state = 'slot'; sk.slot = slot; slot.sk = sk; slot.reserved = null;
  sk.prof = JSON.parse(JSON.stringify(profiles[sk.product])); sk.phase = 0; sk.phaseT = 0; sk.t = 0; sk.flWait = 0;
  // on a flame grill the flame phase replaces the first phase; the mist stays off while it sits in the flame
  sk.onFlame = !!(sk.flameGo && slot.m.flameKit);
  if (sk.onFlame) { const F = flameCfg(sk.product); sk.prof.phases[0] = { name: 'flame', min: F.min, height: F.height, mode: 'continuous', rpm: 6, flame: true }; }
  log(`${sk.id} (${sk.product}) on G${slot.m.i + 1} slot ${slot.si + 1}${sk.onFlame ? ` — open flame first (${flameCfg(sk.product).min} min at ${flameCfg(sk.product).height} mm, no water mist)` : ''}.`);
}

function checkOrder(ord) {
  if (ord.status === 'cooking' && ord.sk.every((s) => s.state === 'pass' || s.state === 'inbuf')) {
    if (S.post && ord.serve) { startPlating(ord); renderOrders(); return; }
    ord.status = 'ready'; ord.readyT = S.t;
    log(`✔ ${ord.id} ready on the pass (planned ${mmss(ord.readyAt - ord.created)}, actual ${mmss(S.t - ord.created)}).`);
  }
  renderOrders();
}
function handOut(ord) {
  removeTrays(ord); fxSend('ho', [ord.id], 1.4);
  ord.sk.forEach((sk, j) => {
    if (sk.pass) { sk.pass.sk = null; sk.pass = null; } sk.state = 'served';
    // taken by hand: it lifts off the pass and goes out at the front, one after another
    const o = sk.obj, gone = () => { o.visible = false; o.userData.merged.geometry.dispose(); };
    if (!o.visible) return gone();
    const y0 = o.position.y, z0 = o.position.z;
    FX.play('ho' + sk.id, 0.75, (t, dt, k) => { const e = k * k * (3 - 2 * k); o.position.y = y0 + 0.16 * Math.sin(e * Math.PI * 0.7); o.position.z = z0 + 0.5 * e * e; }, gone, Math.min(j * 0.07, 0.6));
  });
  ord.status = 'served'; log(`${ord.id} handed out${ord.trays ? ` (${ord.trays.length} tray${ord.trays.length > 1 ? 's' : ''} taken from the pickup)` : ''}.`); renderOrders();
}

// ---------------- toppings module (first add-on) ----------------
// An order with a serving style is plated after its last skewer reaches the pass: the robot lays each skewer in the
// strip cradle, the pieces go into a paper tray (3 skewers a tray), and the tray rides the belts under the stations
// its recipe needs. Every station works the same way: stop, lift onto the scale, dose to the weight, lower, go on.
const SERVE = {
  skewers: { name: 'Skewers only', t: [], s: [], c: [] },
  armenian: { name: 'Armenian plate', t: ['onion', 'herbs', 'pickles'], s: ['sumac'], c: [] },
  turkish: { name: 'Turkish, with ezme', t: ['onion', 'herbs', 'tomcuc', 'pepper'], s: ['sumac', 'chilli'], c: ['adjika'] },
  azeri: { name: 'Azerbaijani', t: ['onion', 'herbs', 'tomcuc', 'pomegranate'], s: ['sumac'], c: ['narsharab'] },
  georgian: { name: 'Georgian', t: ['onion', 'herbs', 'pomegranate'], s: [], c: ['tkemali'] },
  street: { name: 'Street box', t: ['tomcuc', 'pickles', 'onion'], s: [], c: ['ketchup', 'mayo', 'garlic'] },
};
const ING = Object.fromEntries([...POST.tops.map((x) => [x.id, { ...x, kind: 't' }]), ...POST.spices.map((x) => [x.id, { ...x, kind: 's' }]), ...POST.sauces.map((x) => [x.id, { ...x, kind: 'c', g: POST.sauceMl, cap: POST.sauceCap }])]);
const serveCopy = (k) => ({ style: k, t: SERVE[k].t.slice(), s: SERVE[k].s.slice(), c: SERVE[k].c.slice() });
let serveDraft = serveCopy(localStorage.getItem('serve') && SERVE[localStorage.getItem('serve')] ? localStorage.getItem('serve') : 'armenian');
const serveName = (sv) => (!sv ? 'skewers' : sv.style === 'custom' ? 'custom plate' : SERVE[sv.style].name);
const plated = (sv) => !!sv && sv.t.length + sv.s.length + sv.c.length > 0;
const DOSE_T = { t: 3, s: 1.5, c: 2.5 }, BELT_V = 0.12, GAP = 0.2, PLATE_V = 0.15;
const unitOf = (id) => (ING[id].kind === 'c' ? 'ml' : 'g');

function initPost() {
  if (!W.post) { S.post = null; return; }
  const u = W.post.userData.post;
  S.post = { mod: W.post, u, trays: [], queue: [], strip: null, stock: {}, traysLeft: POST.trayCap, bin: 0, nextTray: 1, warned: {} };
  if (u.inbuf) { S.post.ib = u.inbuf.anchors.map((a) => ({ a, sk: null, res: null })); S.post.beam = null; S.post.feed = null; }
  for (const id in ING) S.post.stock[id] = ING[id].cap * (0.7 + Math.random() * 0.3);
}
// the order goes to plating once every skewer is on the pass: one tray per 3 skewers
function startPlating(ord) {
  ord.status = 'plating'; ord.trays = []; ord.traysNeeded = Math.ceil(ord.sk.length / POST.perTray); ord.toTray = ord.sk.length;
  S.post.queue.push(ord);
  log(`${ord.id} all off the fire → plating as ${serveName(ord.serve)}: ${ord.traysNeeded} tray${ord.traysNeeded > 1 ? 's' : ''}, ${[...ord.serve.t, ...ord.serve.s, ...ord.serve.c].map((id) => ING[id].name.toLowerCase()).join(', ')}.`);
}
// the stations this tray must stop at, left to right
function trayPlan(sv) {
  const stops = [];
  sv.t.forEach((id) => { const i = POST.tops.findIndex((x) => x.id === id); stops.push({ x: POST.hopX[i], items: [id] }); });
  if (sv.s.length || sv.c.length) stops.push({ x: POST.finX, items: [...sv.s, ...sv.c] });
  return stops.sort((a, b) => a.x - b.x);
}
function issueTray() {
  const P = S.post; if (!P.queue.length) return;
  if (P.trays.some((t) => t.x < POST.stripX + GAP)) return; // the strip stop is still occupied
  const ord = P.queue[0];
  if (!P.traysLeft) { if (!P.warned.trays) { P.warned.trays = true; log('⚠ Toppings module: out of paper trays — load a stack into the magazine (front door, left).'); } return; }
  const g = makeTray(ord.color); g.position.set(POST.stripX, POST.beltY - 0.05, POST.tz); P.mod.add(g);
  const n = Math.min(POST.perTray, ord.toTray); ord.toTray -= n;
  const t = { id: P.nextTray++, ord, k: ord.trays.length + 1, n, got: 0, coming: 0, g, x: POST.stripX, y: -0.05, state: 'rise', t: 0, plan: trayPlan(ord.serve), si: 0, item: 0, lift: 0, spots: 0, doses: [], meshes: [], dose: null };
  ord.trays.push(t); P.trays.push(t); P.traysLeft--;
  if (ord.trays.length >= ord.traysNeeded) P.queue.shift();
  log(`${ord.id} tray ${t.k}/${ord.traysNeeded}: lifted from the magazine, label printed.`);
}
// robot job: pass → strip cradle, only when the cradle is free and the order's tray waits under it
function planPlate() {
  const P = S.post; if (!P || P.strip || P.stripRes) return null;
  if (P.bin >= POST.binCap) { if (!P.warned.bin) { P.warned.bin = true; log('⚠ Used-skewer bin full — pull it out at the front and empty it.'); } return null; }
  const tray = P.trays.find((t) => t.state === 'load' && t.got + t.coming < t.n); if (!tray) return null;
  const ps = S.passSlots.find((p) => p.sk && p.sk.order === tray.ord && !p.sk.plating); if (!ps) return null;
  const sk = ps.sk; sk.plating = true; tray.coming++; P.stripRes = true;
  const a = P.u.stripAnchor, steps = [];
  steps.push({ y: TRAVEL_Y }, { x: () => wp(ps.a).x }, { y: () => wp(ps.a).y + 0.006 });
  steps.push({ dur: 1.2, fn: () => { ps.sk = null; sk.pass = null; sk.state = 'robot'; S.robot.carry = sk; } });
  steps.push({ y: TRAVEL_Y }, { x: () => wp(a).x }, { y: () => wp(a).y + 0.006 });
  steps.push({ dur: 1.0, fn: () => { S.robot.carry = null; P.stripRes = false; tray.coming--; startStrip(sk, tray); } });
  steps.push({ y: TRAVEL_Y });
  return { kind: 'plate', sk, steps, a: ps.a, b: a };
}
const _ws = new THREE.Vector3(), _wq = new THREE.Quaternion();
function startStrip(sk, tray) {
  sk.state = 'strip'; sk.obj.userData.spin.rotation.z = 0;
  const u = sk.obj.userData; u.merged.visible = false; u.chunks.forEach((c) => { c.visible = true; });
  const ch = u.chunks.map((c) => ({ c, z0: c.position.z, off: false }));
  S.post.strip = { sk, tray, ch, phase: 'tip', t: 0, d: 0, dEnd: Math.max(...ch.map((c) => c.z0)) + 0.32 };
}
function stepStrip(dt) {
  const P = S.post, st = P.strip; if (!st) return;
  st.t += dt;
  if (st.phase === 'tip') { if (st.t > 0.6) { st.phase = 'push'; st.t = 0; } return; }
  if (st.phase === 'push') {
    st.d = Math.min(st.dEnd, st.d + PLATE_V * dt);
    for (const c of st.ch) {
      if (c.off) continue;
      c.c.position.z = c.z0 - Math.max(0, st.d - 0.02);
      if (c.c.position.z < -0.3) dropPiece(st.tray, c);
    }
    if (st.d >= st.dEnd) { for (const c of st.ch) if (!c.off) dropPiece(st.tray, c); st.phase = 'bin'; st.t = 0; }
    return;
  }
  if (st.phase === 'bin' && st.t > 1.6) {
    st.sk.state = 'plated'; st.sk.obj.visible = false; st.sk.obj.userData.merged.geometry.dispose(); P.bin++;
    st.tray.got++; P.strip = null;
    if (st.tray.got >= st.tray.n) { st.tray.state = 'move'; log(`${st.tray.ord.id} tray ${st.tray.k}: ${st.tray.n} skewer${st.tray.n > 1 ? 's' : ''} stripped, empty skewers in the bin → toppings.`); }
  }
}
// a piece leaves the tip: it moves into the tray and falls along the chute to its place in the tray
function dropPiece(tray, c) {
  c.off = true; const m = c.c;
  tray.g.attach(m);
  const k = tray.spots++, col = k % 4, row = Math.floor(k / 4) % 6, lay = Math.floor(k / 24);
  const to = new THREE.Vector3(-0.06 + col * 0.04 + (Math.random() - 0.5) * 0.008, 0.018 + lay * 0.022, -0.1 + row * 0.04 + (Math.random() - 0.5) * 0.008);
  const r1 = new THREE.Euler(Math.random() * 0.3 - 0.15, (col % 2 ? 1 : -1) * 0.3 + Math.random() * 0.4, m.rotation.z);
  m.userData.fly = { from: m.position.clone(), to, q0: m.quaternion.clone(), q1: new THREE.Quaternion().setFromEuler(r1), t: 0 };
  tray.meshes.push(m);
}
function stepTrays(dt) {
  const P = S.post;
  const order = P.trays.slice().sort((a, b) => b.x - a.x); // front-most first, so each tray sees the one ahead already moved
  order.forEach((t, i) => {
    t.t += dt;
    if (t.state === 'rise') { t.y = Math.min(0, t.y + dt * 0.05); if (t.y >= 0) { t.state = 'load'; t.t = 0; } return; }
    if (t.state === 'move') {
      const stop = t.plan[t.si], tx = stop ? stop.x : POST.outX;
      const ahead = order[i - 1], lim = ahead ? ahead.x - GAP : Infinity;
      t.x = Math.min(tx, lim, t.x + BELT_V * dt);
      t.blockT = lim < tx && t.x >= lim - 1e-4 && (ahead.state === 'ready' || ahead.blockT > 0) ? (t.blockT || 0) + dt : 0;
      if (Math.abs(t.x - tx) < 1e-4) {
        if (stop) { t.state = 'dose'; t.item = 0; t.dose = null; t.t = 0; }
        else { t.state = 'ready'; trayDone(t); }
      }
      return;
    }
    if (t.state === 'dose') stepDose(t, dt);
  });
}
function stepDose(t, dt) {
  const P = S.post, stop = t.plan[t.si];
  if (t.lift < 1) { t.lift = Math.min(1, t.lift + dt / 0.4); return; }
  if (!t.dose) {
    if (t.item >= stop.items.length) { t.lift = 0; t.si++; t.state = 'move'; if (t.si >= t.plan.length) t.finished = true; return; }
    const id = stop.items[t.item], ing = ING[id];
    const want = ing.g * (ing.kind === 'c' ? 1 + (Math.random() - 0.5) * 0.06 : 1 + (Math.random() - 0.5) * 0.16);
    if (P.stock[id] < ing.g) {
      t.doses.push({ id, miss: true }); t.item++;
      if (!P.warned[id]) { P.warned[id] = true; log(`⚠ ${ing.name} is empty — ${t.ord.id} tray ${t.k} goes on without it. Refill it in Run → Machine.`); }
      return;
    }
    let mesh;
    if (ing.kind === 'c') { mesh = sauceMesh(ing.col, t.meshes.filter((m) => m.userData.total).length); }
    else { mesh = toppingMesh(id); mesh.scale.setScalar(0.001); mesh.position.y = 0.026 + (t.spots > 24 ? 0.02 : 0) + t.doses.length * 0.002; mesh.rotation.y = Math.random() * 6.28; }
    t.g.add(mesh); t.meshes.push(mesh);
    t.dose = { id, ing, want, t: 0, dur: DOSE_T[ing.kind], mesh };
  }
  const d = t.dose; d.t += dt;
  const p = Math.min(1, d.t / d.dur);
  if (d.ing.kind === 'c') d.mesh.geometry.setDrawRange(0, Math.floor(d.mesh.userData.total * p / 3) * 3);
  else d.mesh.scale.setScalar(Math.max(0.001, p));
  if (p >= 1) { P.stock[d.id] = Math.max(0, P.stock[d.id] - d.want); t.doses.push({ id: d.id, got: d.want }); t.dose = null; t.item++; }
}
function trayDone(t) {
  const list = t.doses.map((d) => d.miss ? `no ${ING[d.id].name.toLowerCase()}` : `${ING[d.id].name.toLowerCase()} ${d.got < 3 ? d.got.toFixed(1) : Math.round(d.got)} ${unitOf(d.id)}`).join(', ');
  log(`${t.ord.id} tray ${t.k}/${t.ord.traysNeeded} at the pickup, camera check OK: ${list || 'no toppings'}.`);
  const o = t.ord;
  if (o.trays.length === o.traysNeeded && o.trays.every((x) => x.state === 'ready' || x.finished)) {
    o.status = 'ready'; o.readyT = S.t;
    log(`✔ ${o.id} ready at the toppings pickup as ${serveName(o.serve)} (planned ${mmss(o.readyAt - o.created)}, actual ${mmss(S.t - o.created)}).`);
    renderOrders();
  }
}
// a tray that finished its last station but waits behind another at the pickup is done too
function checkFinished() {
  for (const o of S.orders) if (o.status === 'plating' && o.trays.length === o.traysNeeded && o.trays.every((x) => x.state === 'ready' || x.finished) && o.trays.some((x) => x.state === 'ready')) {
    o.status = 'ready'; o.readyT = S.t; log(`✔ ${o.id} ready at the toppings pickup as ${serveName(o.serve)}.`); renderOrders();
  }
}
function removeTrays(ord) {
  const P = S.post; if (!P || !ord.trays) return;
  ord.trays.forEach((t, j) => {
    const g = t.g, gone = () => { g.removeFromParent(); g.traverse((o) => { if (!o.isMesh) return; if (o.userData.total) o.geometry.dispose(); if (!o.userData.shared) o.material.dispose(); }); };
    // taken by hand: the tray lifts off the pickup and goes out at the front
    const y0 = g.position.y, z0 = g.position.z;
    FX.play('tr' + g.id, 0.9, (tt, dt, k) => { const e = k * k * (3 - 2 * k); g.position.y = y0 + 0.12 * Math.sin(e * Math.PI * 0.7); g.position.z = z0 + 0.55 * e * e; }, gone, j * 0.15);
  });
  P.trays = P.trays.filter((t) => t.ord !== ord);
}
function stepPost(dt) {
  if (!S.post) return;
  issueTray(); stepShelf(dt); stepStrip(dt); stepTrays(dt); checkFinished();
}
// input shelf: the walking beam lifts the skewers that have a free place ahead, steps them right and lays them down;
// the head skewer goes into the strip cradle when its order's tray waits under it
const BEAM_T = 0.8, FEED_T = 1.0;
function stepShelf(dt) {
  const P = S.post; if (!P.ib) return;
  const ib = P.ib;
  if (P.beam) {
    P.beam.t += dt;
    if (P.beam.t >= BEAM_T) { for (const i of P.beam.mv.slice().reverse()) { ib[i + 1].sk = ib[i].sk; ib[i + 1].sk.ib = ib[i + 1]; ib[i].sk = null; } P.beam = null; }
  } else if (!ib.some((x) => x.res)) {
    // every skewer with a free place right ahead of it steps in the same stroke
    const mv = []; for (let i = 0; i < ib.length - 1; i++) if (ib[i].sk && !ib[i + 1].sk) mv.push(i);
    if (mv.length) P.beam = { t: 0, mv };
  }
  if (P.feed) {
    P.feed.t += dt;
    if (P.feed.t >= FEED_T) { const f = P.feed; P.feed = null; P.stripRes = false; f.tray.coming--; f.sk.ib = null; startStrip(f.sk, f.tray); }
    return;
  }
  const h = ib[ib.length - 1];
  if (!h.sk || P.beam || P.strip || P.stripRes || P.bin >= POST.binCap) return;
  const tray = P.trays.find((t) => t.state === 'load' && t.ord === h.sk.order && t.got + t.coming < t.n); if (!tray) return;
  P.feed = { sk: h.sk, tray, t: 0 }; h.sk = null; P.stripRes = true; tray.coming++;
}
function postFocus(what) {
  const u = S.post.u, a = W.addons[0]; if (!a) return;
  const at = (o, w, h, d, hex, dy = 0) => { if (!o) return; o.updateWorldMatrix(true, false); const c = o.getWorldPosition(new THREE.Vector3()); c.y += dy; FX.focus(new THREE.Box3().setFromCenterAndSize(c, new THREE.Vector3(w, h, d)), 2.6, hex); };
  if (what === 'bin' || what === 'all') at(u.binFill, 0.14, 0.56, 0.7, 0xff8a1f, 0.26);
  if (what === 'trays' || what === 'all') at(u.stack, POST.tray[0] + 0.04, 0.3, POST.tray[2] + 0.04, 0xff8a1f, 0.13);
  // one frame per thing refilled; "everything" gets one frame round each row instead of fourteen small ones
  const row = (list, w, h, d, dy) => {
    const bx = new THREE.Box3(), c = new THREE.Vector3();
    for (const o of list) { o.fill.updateWorldMatrix(true, false); o.fill.getWorldPosition(c); c.y += dy; bx.union(new THREE.Box3().setFromCenterAndSize(c, new THREE.Vector3(w, h, d))); }
    if (list.length) FX.focus(bx, 2.6, 0x33b45a);
  };
  // and a short stream of the ingredient itself falls into each container that was topped up
  const pourIn = (o, dy, i) => { const t = [...POST.tops, ...POST.spices].find((x) => x.id === o.id); if (!o.fill || !t) return; const c = new THREE.Color(t.pal[1] || t.pal[0]), p = o.fill.getWorldPosition(new THREE.Vector3()); p.y += dy; FX.pour(p, [c.r, c.g, c.b], 1.4, i * 0.12); };
  u.hoppers.forEach((h, i) => { if (what === 'all' || what === h.id) pourIn(h, 0.1, i); });
  u.shakers.forEach((s, i) => { if (what === 'all' || what === s.id) pourIn(s, 0.05, u.hoppers.length + i); });
  if (what === 'all') { row(u.hoppers, 0.12, 0.2, 0.12, 0.06); row(u.shakers, 0.07, 0.12, 0.07, 0.03); }
  else {
    for (const h of u.hoppers) if (what === h.id) at(h.fill, 0.12, 0.2, 0.12, 0x33b45a, 0.06);
    for (const s of u.shakers) if (what === s.id) at(s.fill, 0.07, 0.12, 0.07, 0x33b45a, 0.03);
  }
  if (what === 'all' || (ING[what] && !u.hoppers.some((h) => h.id === what) && !u.shakers.some((s) => s.id === what))) at(u.nz, 0.3, 0.26, 0.2, 0x33b45a, 1.25);
  peek(a, 3);
}
function refillPost(what) {
  const P = S.post; if (!P) return;
  postFocus(what);
  if (what === 'bin') { const n = P.bin; log(`Used-skewer bin emptied (${n} skewers to the wash).`); P.bin = 0; P.warned.bin = false; return n ? `<b>Used-skewer bin emptied.</b> ${plural(n, 'skewer goes', 'skewers go')} to the wash.` : '<b>The used-skewer bin is already empty.</b>'; }
  if (what === 'trays') { const n = POST.trayCap - P.traysLeft; P.traysLeft = POST.trayCap; P.warned.trays = false; log(`Tray magazine loaded (${POST.trayCap} trays).`); return n ? `<b>Paper trays loaded.</b> ${n} added, the magazine holds ${POST.trayCap} again.` : `<b>The tray magazine is already full</b> (${POST.trayCap} trays).`; }
  const ids = what === 'all' ? Object.keys(ING) : [what];
  for (const id of ids) { P.stock[id] = ING[id].cap; P.warned[id] = false; }
  if (what === 'all') { P.traysLeft = POST.trayCap; P.bin = 0; P.warned = {}; log('Toppings module restocked: hoppers, spices, sauce bags and trays full, skewer bin emptied.'); return '<b>Toppings module restocked.</b> Hoppers, spice shakers, sauce bags and paper trays are full, and the used-skewer bin is empty.'; }
  log(`${ING[what].name} refilled.`);
  return `<b>${esc(ING[what].name)} refilled</b> to ${ING[what].cap} ${unitOf(what)}.`;
}
const _tv = new THREE.Vector3();
function syncPost(rdt) {
  const P = S.post; if (!P) return;
  const u = P.u, st = P.strip;
  // strip station: tip rest swings down, the pusher slides, the cradle tips the empty skewer into the bin
  const tipDown = st && st.phase !== 'bin' ? Math.min(1, (st.phase === 'tip' ? st.t / 0.6 : 1)) : 0;
  u.tipRest.rotation.x = tipDown * 1.3;
  u.pusher.position.z = st && st.phase === 'push' ? 0.27 - st.d : st && st.phase === 'bin' ? 0.27 - st.dEnd * Math.max(0, 1 - st.t / 0.8) : 0.27;
  const tilt = st && st.phase === 'bin' ? Math.sin(Math.min(1, st.t / 1.6) * Math.PI) * 0.7 : 0;
  u.cradle.rotation.z = tilt;
  if (st) {
    u.stripAnchor.getWorldPosition(_tv); st.sk.obj.position.copy(_tv); st.sk.obj.rotation.set(0, 0, 0); st.sk.obj.userData.spin.rotation.z = 0;
    if (st.phase === 'bin' && st.t > 0.5) {
      const k = Math.min(1, (st.t - 0.5) / 1.0);
      st.sk.obj.position.x += (POST.binX - POST.stripX) * k; st.sk.obj.position.y -= k * k * (POST.stripY - 0.2 - P.bin * 0.02);
      st.sk.obj.rotation.z = k * 0.5;
    }
  }
  // trays + falling pieces
  for (const t of P.trays) {
    t.g.position.set(t.x, POST.beltY + t.y + (t.state === 'dose' ? t.lift * 0.006 : 0), POST.tz);
    for (const m of t.meshes) {
      const f = m.userData.fly; if (!f) continue;
      f.t = Math.min(1, f.t + rdt * Math.max(1, speed) / 0.5);
      m.position.lerpVectors(f.from, f.to, f.t); m.position.y = f.from.y + (f.to.y - f.from.y) * f.t * f.t;
      m.quaternion.slerpQuaternions(f.q0, f.q1, f.t);
      if (f.t >= 1) delete m.userData.fly;
    }
  }
  // hoppers: drum turns and a stream falls while dosing; fill level follows the stock
  const dosing = new Set(P.trays.filter((t) => t.dose).map((t) => t.dose.id));
  for (const h of u.hoppers) {
    h.fill.scale.y = Math.max(0.001, eased(P, h.id, P.stock[h.id], ING[h.id].cap / 1.6) / ING[h.id].cap * h.top);
    const on = dosing.has(h.id); if (on) for (const [o, ax, k] of h.spin) o.rotation[ax] += rdt * Math.max(1, speed) * 3 * k;
    h.stream.visible = on; if (on) h.stream.scale.y = h.sLen ?? 0.035;
  }
  for (const s of u.shakers) { s.fill.scale.y = Math.max(0.001, eased(P, s.id, P.stock[s.id], ING[s.id].cap / 1.6) / ING[s.id].cap * 0.06); if (dosing.has(s.id)) s.disc.rotation.y += rdt * Math.max(1, speed) * 4; }
  if (P.ib) {
    // walking beam: lift 15 mm, step one place right, lay down; then it drops back under the cradles
    const b = P.beam, k = b ? b.t / BEAM_T : 0, lift = b ? (k < 0.25 ? k / 0.25 : k > 0.75 ? (1 - k) / 0.25 : 1) * 0.015 : 0, dx = b ? clamp((k - 0.25) / 0.5, 0, 1) * 0.055 : 0;
    u.inbuf.beam.position.set(dx, lift, 0);
    P.ib.forEach((x, i) => {
      if (!x.sk) return;
      x.a.getWorldPosition(_tv); const mv = b && b.mv.includes(i);
      x.sk.obj.position.set(_tv.x + (mv ? dx : 0), _tv.y + (mv ? lift : 0), _tv.z); x.sk.obj.rotation.set(0, 0, 0); x.sk.obj.userData.spin.rotation.z = 0;
    });
    if (P.feed) {
      // the head place tips the skewer down a short guide into the strip cradle
      const f = P.feed, k2 = clamp(f.t / FEED_T, 0, 1), e = k2 * k2 * (3 - 2 * k2);
      P.ib[P.ib.length - 1].a.getWorldPosition(_tv); const ax = _tv.x, ay = _tv.y, az = _tv.z;
      u.stripAnchor.getWorldPosition(_tv);
      f.sk.obj.position.set(ax + (_tv.x - ax) * e, ay + (_tv.y - ay) * e + Math.sin(e * Math.PI) * 0.03, az + (_tv.z - az) * e);
      f.sk.obj.rotation.set(0, 0, 0); f.sk.obj.userData.spin.rotation.z = 0;
    }
  }
  u.stack.scale.y = Math.max(0.001, eased(P, 'traysLeft', P.traysLeft, POST.trayCap / 1.6) * 0.008);
  u.binFill.scale.y = Math.max(0.001, eased(P, 'bin', P.bin, POST.binCap / 1.4) / POST.binCap * 0.5);
  // pickup display: the number of the order waiting there
  const at = P.trays.find((t) => t.state === 'ready'), txt = at ? at.ord.id.replace(/^ord_0*/, '#') : '—';
  if (u.scr.userData.txt !== txt) {
    u.scr.userData.txt = txt; const c = u.scr.userData.canvas, g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = at ? '#3dff7a' : '#335'; g.font = 'bold 40px ui-monospace, monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, c.width / 2, c.height / 2 + 2);
    u.scr.userData.tex.needsUpdate = true;
  }
}
function postStatusHtml(A = []) {
  const P = S.post; if (!P) return '';
  const as = A.filter((a) => ['trays', 'bin', 'pickup-full'].includes(a.id) || a.id.startsWith('ing-')), st = S.powerOff > 0 ? 'red' : worst(as), open = stOpen.has('post');
  const ing = (id) => { const g = ING[id], v = P.stock[id], bad = v < g.g * 3 ? 'amber' : ''; return [g, v, bad, v < g.g ? 'empty' : 'low']; };
  const ids = Object.keys(ING), low = ids.filter((id) => ing(id)[2]).length;
  const trayBad = !P.traysLeft ? (as.some((a) => a.id === 'trays') ? 'red' : 'amber') : P.traysLeft < POST.trayCap * 0.15 ? 'amber' : '', binBad = P.bin >= POST.binCap ? 'red' : P.bin >= POST.binCap * 0.85 ? 'amber' : '';
  const txt = S.powerOff > 0 ? 'No power — stopped' : P.trays.length ? `Plating · ${P.trays.length} tray${P.trays.length > 1 ? 's' : ''} on the belt` : 'Waiting for the next order';
  let h = `<h3 id="st-post">Toppings</h3><div class="mc ${st || (P.trays.length ? '' : 'idle')}"><div class="mh"><i class="md"></i><b>Toppings module</b>${dtBtn('post', 'Controls')}</div><div class="ms">${txt}</div>${probHtml(as, /^Toppings: /)}
    <div class="lvs">${lvHtml('Paper trays', P.traysLeft / POST.trayCap, trayBad, P.traysLeft ? 'low' : 'empty')}${lvHtml('Skewer bin', P.bin / POST.binCap, binBad, binBad === 'red' ? 'full' : 'almost full')}<div class="lv ${low ? 'amber' : ''}"><span class="ll">Toppings${low ? ` <b>${low} low</b>` : ''}</span><div class="lb"><i style="width:${Math.min(...ids.map((id) => P.stock[id] / ING[id].cap)) * 100}%"></i></div></div></div>
    ${actRow([[low ? 'amber' : '', 'id="prAll"', 'Restock everything'], [trayBad, 'data-pr="trays"', 'Load trays'], [binBad, 'data-pr="bin"', 'Empty skewer bin']], open)}`;
  if (open) h += `<div class="mdd"><p class="muted">Chilled hoppers, spice shakers and 5 L sauce bags. Every dose is weighed under the tray. Paper trays ${P.traysLeft} of ${POST.trayCap}, used skewers in the bin ${P.bin} of ${POST.binCap}.</p>`
    + ids.map((id) => { const [g, v, bad, w] = ing(id); return `<div class="lr ${bad}"><span class="ln"><b>${esc(g.name)}</b>${bad ? ` · ${w}` : ''}<br><span class="muted">${v < 10 ? v.toFixed(1) : Math.round(v)} of ${g.cap} ${unitOf(id)} · ${g.g} ${unitOf(id)} a tray</span></span><div class="lb"><i style="width:${clamp(v / g.cap * 100, 0, 100)}%"></i></div><button class="small" data-pr="${id}">Refill</button></div>`; }).join('') + '</div>';
  return h + '</div>';
}
function bindPostStatus(t) {
  t.querySelectorAll('button[data-pr]').forEach((b) => b.onclick = () => { view('post'); note(refillPost(b.dataset.pr)); renderStatus(); });
  const a = t.querySelector('#prAll'); if (a) a.onclick = () => { view('post'); note(refillPost('all')); renderStatus(); };
}
// order tab: how to serve this order
function serveHtml() {
  if (!W.post) return '';
  const sv = serveDraft;
  let h = `<h3>Serve as</h3><div class="chips">` + Object.entries(SERVE).map(([k, v]) => `<button class="chip${sv.style === k ? ' on' : ''}" data-style="${k}">${esc(v.name)}</button>`).join('') + (sv.style === 'custom' ? '<button class="chip on" disabled>Custom</button>' : '') + '</div>';
  const grp = (title, list, key) => `<div class="muted" style="margin-top:6px">${title}</div><div class="chips">` + list.map((x) => `<button class="chip sm${sv[key].includes(x.id) ? ' on' : ''}" data-ing="${key}:${x.id}">${esc(x.name)}</button>`).join('') + '</div>';
  h += grp('Toppings', POST.tops, 't') + grp('Spices', POST.spices, 's') + grp('Sauces', POST.sauces, 'c');
  h += `<p class="muted">${plated(sv) ? 'The skewers come off into a tray, 3 skewers a tray, and ride under each station you picked.' : 'The skewers wait on the pass as they are; the toppings module is skipped.'}</p>`;
  return h;
}
function bindServe(t) {
  t.querySelectorAll('button[data-style]').forEach((b) => b.onclick = () => { serveDraft = serveCopy(b.dataset.style); localStorage.setItem('serve', b.dataset.style); renderOrderTab(); });
  t.querySelectorAll('button[data-ing]').forEach((b) => b.onclick = () => {
    const [k, id] = b.dataset.ing.split(':'), arr = serveDraft[k], i = arr.indexOf(id);
    if (i >= 0) arr.splice(i, 1); else arr.push(id);
    const same = Object.entries(SERVE).find(([, v]) => ['t', 's', 'c'].every((x) => v[x].length === serveDraft[x].length && v[x].every((y) => serveDraft[x].includes(y))));
    serveDraft.style = same ? same[0] : 'custom'; renderOrderTab();
  });
}
const serveApi = (sv) => (sv ? { style: sv.style, toppings: sv.t, spices: sv.s, sauces: sv.c } : undefined);


// ---- per-step physics ----
function stepSim(dt) {
  S.t += dt;
  S.flameSoon = flameSoonAny();
  airSwitchStep(dt);
  const off = S.powerOff > 0; // no power: every motor stops where it is, and goes on from there when it is back
  const held = off || !!S.airTrip; // no power, or our airflow switch has tripped: blowers, feeding and igniters stop
  floodStep(dt);
  // fire
  for (const m of S.mods) {
    const err = m.sp - m.T;
    m.I = clamp(m.I + err * dt * 0.00002, -0.4, 0.5);
    m.air = clamp(0.45 + err * 0.003 + m.I, 0.05, 1);
    if (m.cold && m.E < 0.05) m.air = 0.6;
    // flame burst: blower full while the pellets catch (a quick, clean light), then the bed controller takes over again
    if (m.kick && !m.kick.lit && m.pel.some((p) => (p.st === 'bed' || p.st === 'pre') && !p.lit && !p.wet)) m.air = 1;
    if (held || m.out) m.air = 0.05;   // no power, no exhaust airflow, or a flooded bed: the blower stops and only a weak draft is left
    const Teq = 20 + 1000 * Math.min(1, m.E / 0.7) * (0.3 + 0.7 * m.air) + 30 * m.flameI;
    m.T += (Teq - m.T) * dt / 90;
    const burn = m.E * (0.3 + 0.7 * m.air) / 2400 * dt; m.E = Math.max(0, m.E - burn); m.ashGrate += burn * 0.05;
    // feeding: ram pushes a batch into the pre-burn chamber
    if (!m.out && !held && m.pre.state === 'idle' && m.ramT < 0 && m.ploughT < 0 && m.E < 0.85 && m.fuel > 0.2 && !holdRam(m)) { m.ramT = 0; m.ramWhat = 'coal'; m.ramLift = 4.5; }
    if (m.ramT >= 0 && !off) {
      m.ramT += dt;
      if (m.ramT >= m.ramLift + 6 && m.pre.state === 'idle' && m.ramWhat !== 'pellets' && !m.ramBack) { const kg = Math.min(m.cold ? 0.35 : 0.18, m.fuel); m.fuel -= kg; m.pre = { state: 'lighting', kg, p: 0 }; }
      if (m.ramT >= m.ramLift + 12) { m.ramT = -1; m.ramWhat = 'coal'; m.ramLift = 4.5; m.ramBack = false; }
    }
    if (m.pre.state === 'lighting') {
      // the ceramic igniter lights the batch from cold; a hot chamber lights it by itself. Held: the igniter stays off.
      const hot = m.T >= 350; m.igniter = !hot && !held;
      if (hot || m.igniter) m.pre.p += dt / (m.igniter ? 300 : 210);
      if (m.pre.p >= 1) { m.pre.state = 'ready'; m.igniter = false; }
    } else m.igniter = false;
    if (m.pre.state === 'ready' && m.ploughT < 0 && !held && (m.E < 0.75 || m.cold)) m.ploughT = 0;
    if (m.ploughT >= 0 && !off) {
      m.ploughT += dt;
      if (m.ploughT >= 8 && m.pre.state === 'ready') { m.E += m.pre.kg * 0.85; m.pre = { state: 'idle', kg: 0, p: 0 }; }
      if (m.ploughT >= 16) m.ploughT = -1;
    }
    flameStep(m, dt);
    if (m.relight > 0 && !held && !(m.drenchT > 0)) { m.relight -= dt; if (m.relight <= 0) coldFix(m, true); }
    if (m.cold && m.T > m.sp - 60) { m.cold = false; log(`G${m.i + 1} bed is up to temperature — ready to cook.`); }
    // grate shake → this grill's own ash drawer
    if (!off) m.shakeClock += dt;
    if (m.shakeClock > 240 && !off) { m.shakeClock = 0; m.shakeT = 0; }
    if (m.shakeT >= 0 && !off) { m.shakeT += dt; if (m.shakeT > 4) { m.shakeT = -1; m.ash = Math.min(ASH_CAP, m.ash + m.ashGrate); m.ashGrate = 0; } }
    if (m.flameKit && m.pellets < 0.5 && !m.pelLow) { m.pelLow = true; log(`⚠ G${m.i + 1} pellet compartment low (${kgTxt(m.pellets)}) — top up the pellet side of the fuel drawer.`); }
    if (m.fuel < 2 && !m.fuelWarned) { m.fuelWarned = true; log(`⚠ G${m.i + 1} fuel drawer low (${m.fuel.toFixed(1)} kg) — pull it out at the front and top it up.`); }
    if (m.ash > ASH_CAP * 0.85 && !m.ashWarned) { m.ashWarned = true; log(`⚠ G${m.i + 1} ash drawer almost full — pull it out at the front and empty it.`); }
  }
  // slots + cooking. No power: no lift and no turning, but the coals stay hot, so the food goes on cooking on one side.
  for (const s of S.slots) {
    const sk = s.sk;
    if (off) { if (cooking(sk) && !s.m.out) heatFood(sk, s, dt, 'hold', !!sk.prof.phases[sk.phase].flame); s.flareT = Math.max(0, s.flareT - dt); s.mistT = Math.max(0, s.mistT - dt); continue; }
    if (cooking(sk) && s.m.out) s.hT = 250;   // flooded: soaked food stays up and is never cooked on, staff throw it away
    else if (cooking(sk) && s.m.cold) { s.hT = 250; heatFood(sk, s, dt, 'hold', false); }   // the bed is still lighting: its steps wait
    else if (cooking(sk)) cookStep(sk, s, dt);
    else if (!sk && !s.reserved) s.hT = 250;
    if (s.m.throwHold) s.hT = 250;   // the thrower is about to throw: every skewer on this grill goes up out of the way
    s.flareT = Math.max(0, s.flareT - dt); s.mistT = Math.max(0, s.mistT - dt);
    const target = s.hT + (s.flareT > 0 ? (sk?.prof?.flareLift ?? 60) : 0);
    const dh = clamp(target, 60, 250) - s.h; s.h += Math.sign(dh) * Math.min(Math.abs(dh), 25 * dt);
  }
  // one shared turning motor per grill: every skewer place on it turns with the first cooking one
  if (cutsOn.has('shared_rotation')) for (const m of S.mods) { const k = leadOn(m); if (k) for (const x of S.slots) if (x.m === m) x.angle = k.slot.angle; }
  // lids: only the chamber being picked from opens
  if (S.powerOff > 0) {
    S.powerOff -= dt;
    if (S.valveT > 0) { S.valveT -= dt; if (S.valveT <= 0) pullHandValve(); }
    if (S.powerOff <= 0) { S.valveOpen = 0; log(`⚡ Power back: robot, racks and blowers restart.${pressCap() - S.press > 0.5 ? ` The pump refills the pressure ${tanksTxt()} (about ${Math.max(1, Math.round((pressCap() - S.press) / FLOW.pump / 60))} min).` : ''}`); }
  } else {
    for (const r of S.racks) { r.lidOpen += clamp(r.lidTarget - r.lidOpen, -dt / 1.2, dt / 1.2); r.pos += clamp(r.target - r.pos, -RACK_SPEED * dt, RACK_SPEED * dt); }
    stepRobot(dt);
    stepPost(dt);
  }
  // auto hand-out after 4 min on the pass — unless nobody is there to pick up ("Nobody picks up" step);
  // right after staff come back they clear the backlog at once
  if (!S.noPickup) {
    const lim = S.clearUntil > S.t ? 0 : 240;
    for (const o of S.orders) if (o.status === 'ready' && S.t - o.readyT > lim) handOut(o);
    // normal staff also take the oldest ready order as soon as it holds something up (a tray queued behind it at the
    // pickup, or a full pass with a finished skewer waiting on the grill), so only "Nobody picks up" jams the line
    const jam = S.post?.trays.some((t) => (t.blockT || 0) > 3) || (passStuck() && waitingOnGrill().some((x) => (x.sk.waitT || 0) > 5));
    if (jam) { const o = readyOrders().sort((a, b) => a.readyT - b.readyT)[0]; if (o) handOut(o); }
  }
  flowWatch(dt);
}

// ---- what happens when finished food is not taken out: the pass fills, finished skewers wait on the grill,
// the grill fills with them, new orders cannot start. Logged once per stage (with hysteresis so it doesn't chatter).
const passN = () => S.passSlots.length;
const passUsed = () => S.passSlots.filter((p) => p.sk || p.res).length;
const waitingOnGrill = () => S.slots.filter((s) => s.sk && s.sk.done && !s.sk.unloading && !s.m.out);
const cooking = (sk) => !!sk && !sk.done && !sk.failed;
const spoilt = (sk) => (sk.state !== 'slot' ? '' : sk.slot?.m.out ? 'Soaked' : sk.failed ? 'Undercooked' : '');
// The pass takes an order's first skewer only when there is room for the whole order on top of what the orders already
// on it still have to bring. Without this, two half-finished orders fill the pass and wait for each other for good.
const passNeed = (o) => (o.status === 'cooking' ? o.sk.filter((x) => !x.unloading).length : 0);
function passOk(ord) {
  const free = passN() - passUsed(); if (free < 1) return false;
  if (ord.passOpen) return true;
  // small orders may go ahead of a big one, but not for ever: after 2 minutes of waiting the pass is kept for it
  const first = waitingOnGrill().filter((s) => !s.sk.order.passOpen && (s.sk.waitT || 0) > 120).sort((a, b) => b.sk.waitT - a.sk.waitT)[0];
  if (first && first.sk.order !== ord) return false;
  return passNeed(ord) <= free - S.orders.reduce((a, o) => a + (o.passOpen ? passNeed(o) : 0), 0);
}
const passStuck = () => { const w = waitingOnGrill(); return w.length > 0 && !w.some((s) => shelfFor(s.sk) || passOk(s.sk.order)); };
const readyOrders = () => S.orders.filter((o) => o.status === 'ready');
// trays that cannot move on because the pickup end of the belt is full
// only counts when it holds up work: a tray of an order that is not ready yet, or orders queued for plating
// (the second tray of a ready order waiting behind the first is normal)
const stuckTrays = () => {
  if (!S.post) return [];
  const st = S.post.trays.filter((t) => (t.blockT || 0) > 8);
  return st.length && (S.post.queue.length || st.some((t) => t.ord.status !== 'ready')) ? st : [];
};
function flowWatch(dt) {
  const F = S.flow || (S.flow = {});
  const used = passUsed(), N = passN(), wait = waitingOnGrill(), ready = readyOrders(), stuck = passStuck();
  for (const s of wait) {
    const sk = s.sk; sk.waitT = (sk.waitT || 0) + dt;
    if (!sk.waitLog && sk.waitT > 20 && stuck) { sk.waitLog = 1; log(`⚠ ${sk.id} is done on G${s.m.i + 1} but ${used >= N ? 'the pass is full' : 'the pass has no room for its whole order'}, so the robot has nowhere to put it. It stays on the grill, parked high (250 mm) so it does not burn, but it keeps drying out and its grill place stays taken.`); }
    if (sk.waitLog === 1 && sk.waitT > 180) { sk.waitLog = 2; log(`⚠ ${sk.id} has waited ${mmss(sk.waitT)} on G${s.m.i + 1}: dry by now. Hand out the ready orders so it can leave the grill.`); }
  }
  const oldest = ready.length ? Math.max(...ready.map((o) => S.t - o.readyT)) : 0;
  if (!F.filling && used >= N - 3 && ready.length) { F.filling = true; log(`Pass ${used} of ${N} places taken: ${ready.length} ready order${ready.length > 1 ? 's' : ''} nobody has taken out (oldest ${mmss(oldest)}). The pass lights show which.`); }
  if (F.filling && used <= N - 6) F.filling = false;
  if (!F.full && used >= N) { F.full = true; log(`⚠ Pass full (${N} of ${N}). Finished skewers can no longer leave the grill.`); }
  if (F.full && used <= N - 3) F.full = false;
  const blocked = S.slots.every((s) => s.sk || s.reserved) && wait.length >= S.slots.length / 2;
  if (!F.blocked && blocked) { F.blocked = true; log(`⚠ Grill blocked: ${wait.length} of ${S.slots.length} grill places hold finished skewers that cannot leave. New skewers stay in the fridge, so the next orders start late.`); }
  if (F.blocked && !wait.length) { F.blocked = false; log('Grill clear again: the robot unloaded the waiting skewers.'); }
  for (const o of S.orders) if (o.status === 'cooking' && !o.lateLog && S.t > o.readyAt + 60) {
    o.lateLog = true;
    log(`⚠ ${o.id} is running late (promised in ${mmss(o.readyAt - o.created)}, now ${mmss(S.t - o.created)}): ${wait.length ? 'its grill places are taken by finished skewers waiting for room on the pass' : 'every grill place is busy'}.`);
  }
  const st = stuckTrays();
  if (!F.pickup && st.length) { const nw = S.post.trays.filter((t) => t.state === 'ready' || t.blockT > 0).length; F.pickup = true; log(`⚠ Toppings pickup full: ${nw} tray${nw > 1 ? 's' : ''} waiting, the belt has backed up and plating has stopped. Skewers for the next orders pile up on the pass.`); }
  if (F.pickup && !S.post?.trays.some((t) => (t.blockT || 0) > 0)) F.pickup = false;
}
function handOutAll(why) {
  const r = readyOrders(); r.forEach(handOut);
  const was = S.noPickup; S.noPickup = false; S.clearUntil = S.t + 180;
  log(`${was ? 'Staff are back: ' : ''}${r.length ? `${r.length} ready order${r.length > 1 ? 's' : ''} handed out` : 'nothing was ready yet'}; the robot unloads the waiting skewers onto the pass and new orders can start.`);
  if (was) { if (ffPrev !== null) { setSpeed(ffPrev); ffPrev = null; } pileBtn(); if (why !== 'quiet') note(`<b>Staff are back.</b> ${r.length} order${r.length !== 1 ? 's' : ''} handed out. The pass has room, the robot takes the waiting skewers off the grill, the tower goes back to green and new orders start again.`); }
  renderOrders();
}

// a flare-up: the lift raises the skewer and, if there is water, a 1-second mist (~50 ml) knocks the flame down
function flareUp(s) {
  if (s.m.flameI > 0.1 && inFlamePhase(s.sk)) { log(`Fat flare under ${s.sk.id} (G${s.m.i + 1}/${s.si + 1}) — it is in its open-flame phase, so the flame is wanted: no lift, no mist.`); return; }
  if (S.powerOff > 0) { // the lift, the pump and the mist valve are all dead
    s.flareT = 20; s.mistT = 0; s.flareWet = false; FX.flare(s.m.i + '_' + s.si, s.sl.anchor.getWorldPosition(new THREE.Vector3()), false);
    log(`⚠ Flare-up under ${s.sk.id} (G${s.m.i + 1}/${s.si + 1}) with no power: nothing lifts the skewer and no mist comes. The fat burns off under it.`); return;
  }
  s.flareT = 20; const wet = useWater(0.05); s.mistT = wet ? 1.2 : 0; s.flareWet = wet;
  FX.flare(s.m.i + '_' + s.si, s.sl.anchor.getWorldPosition(new THREE.Vector3()), wet);
  log(`Flare-up under ${s.sk.id} (G${s.m.i + 1}/${s.si + 1}): lifted +60 mm${wet ? ', 1 s water mist' : ' — no water for the mist, refill the tank'}.`);
}
function useWater(l) {
  if (S.water < l) return false;
  S.water -= l; waterLow();
  return true;
}
function waterLow() {
  if (S.water < 5 && !S.waterWarned) { S.waterWarned = true; log(`⚠ Water tank low (${S.water.toFixed(1)} L) — top it up at the ${VAR.ctl === 'cabinet' ? 'control cabinet' : 'front of the pass'}.`); }
}
// emergency: the bed runs away (or someone pulls the red lever) — skewers go up, the nozzle floods the coals
const DRENCH_OFF = () => (hasPress() ? `<b>The emergency valve does not open: there is no power.</b> The pump and this valve are electric. Only the red hand valve works now; it shares the water stored in the pressure ${tanksTxt()} over every grill.`
  : '<b>No water comes: there is no power.</b> The pump and the emergency valves are electric, so the nozzles stay dry. Without air the beds drop below cooking heat in a few minutes, but the coals smoulder for hours.');
// water on the bed: the fuel lift stops, and a ram or plough caught mid-stroke goes back the way it came. The robot lets go
// of a finished skewer it had not picked up yet, and does not fetch a raw one for this grill.
function floodStop(m) {
  const rl = m.ramLift ?? 4.5;
  if (m.ramT >= 0) { m.ramBack = true; m.ramT = m.ramT < rl ? -1 : m.ramT < rl + 6 ? 2 * rl + 12 - m.ramT : m.ramT; if (m.ramT < 0) m.ramBack = false; }
  if (m.ploughT >= 0 && m.ploughT < 8) m.ploughT = 16 - m.ploughT;
  const r = S.robot, j = r.job; if (!j || j.slot?.m !== m) return;
  if (j.kind === 'unload' && j.sk.state === 'slot') { j.sk.unloading = false; j.ps.res = null; r.job.steps = [{ y: TRAVEL_Y }]; r.i = 0; r.tt = 0; }
  else if (j.kind === 'load' && j.sk.state === 'picking') { j.sk.state = 'queued'; j.slot.reserved = null; const rk = j.sk.cr.r; r.job.steps = [{ y: TRAVEL_Y }, { fn: () => { rk.lidTarget = 0; } }]; r.i = 0; r.tt = 0; }
}
// Water on the beds, litre by litre. NEED litres put one full bed out (our estimate, no real bed has been flooded yet); less
// leaves part of the coals alight under the wet ones. A flood comes from the electric pump, which shares its flow over the
// grills it floods, or through the hand valve from the pressure tanks, which split what they hold over every grill.
const smoul = (m) => m.out && !(m.drenchT > 0) && m.E > 0.03;
const pressCap = () => pressTanks(S.mods.length) * PRESS.use, tanksTxt = () => (pressTanks(S.mods.length) > 1 ? 'tanks' : 'tank');
const L1 = (l) => (l - 0.001).toFixed(1).replace(/\.0$/, '') + ' L', wetAvg = () => S.mods.reduce((a, m) => a + (m.out ? m.wet : 0), 0) / S.mods.length;
const floodRate = (src) => (src === 'tank' ? Math.min(FLOW.nozzle, FLOW.pipe / S.mods.length) : FLOW.pump / Math.max(1, S.mods.filter((x) => x.flood?.src === 'pump').length));
function flood(m, src, l, delay = 0) {
  if (!m.out) Object.assign(m, { wet: 0, E0: m.E, T0: m.T });
  floodStop(m); m.out = true; m.cold = false; m.pre = { state: 'idle', kg: 0, p: 0 }; m.flood = { src, l };
  m.drenchT = l / floodRate(src); FX.drench(m, delay, m.drenchT / speed); peek(m.g, 4);
}
function floodStep(dt) {
  const off = S.powerOff > 0, rate = { tank: floodRate('tank'), pump: floodRate('pump') }; let ended = 0, pumping = false;
  for (const m of S.mods) {
    const f = m.flood; if (!f) continue;
    const tank = f.src === 'tank', on = tank ? S.valveOpen > 0 : !off;
    const dl = on ? Math.max(0, Math.min(f.l, rate[f.src] * dt, tank ? S.press : S.water)) : 0, k = dl / NEED;
    if (tank) S.press -= dl; else { S.water -= dl; pumping = true; waterLow(); }
    f.l -= dl; m.wet += dl;
    m.E = m.wet > NEED - 0.01 ? 0 : Math.max(0, m.E - m.E0 * k); m.T = Math.max(Math.min(m.T, 95), m.T - Math.max(0, m.T0 - 95) * k);
    m.drenchT = f.l / rate[f.src];
    if (dl > 0 && f.l > 1e-3) continue;
    m.flood = null; m.drenchT = 0;
    if (tank) ended++;
    else log(smoul(m) ? `⚠ G${m.i + 1}: the water stopped after about ${L1(m.wet)} of the ${NEED} L a full bed needs. Part of the coals still smoulder.` : `G${m.i + 1}: fire out. Empty its ash drawer, then cold start.`);
  }
  if (ended && !S.mods.some((m) => m.flood)) log(S.mods.some(smoul) ? `⚠ Each grill got about ${L1(wetAvg())} of the ${NEED} L a full bed needs. The coals are only partly wet and still smoulder: smoke and carbon monoxide keep coming.` : '💧 Every fire is out. Empty the ash drawers, then cold start.');
  // the pump tops the pressure tanks up again whenever it runs and floods nothing itself
  if (!off && !pumping && S.press < pressCap()) {
    const dl = Math.max(0, Math.min(pressCap() - S.press, FLOW.pump * dt, S.water)); S.press += dl; S.water -= dl; if (dl > 0) waterLow();
    if (dl > 0 && S.press >= pressCap() - 1e-6) log(`Pressure ${tanksTxt()} full again: ${L1(S.press)} ready for a power cut.`);
  }
}
function drench(m) {
  if (S.powerOff > 0) { log(`⚠ G${m.i + 1}: emergency water asked for, but there is no power: the pump and the electric valve are dead, so its nozzle stays dry.`); return false; }
  if (S.water < 0.1) { log(`⚠ G${m.i + 1}: emergency water needed but the tank is empty.`); return false; }
  const l = Math.max(0, NEED - (m.out ? m.wet : 0)); flood(m, 'pump', l);
  for (const s of S.slots) if (s.m === m) s.hT = 250;
  log(`G${m.i + 1}: emergency water — skewers lifted, the valve opens. The pump needs about ${Math.round(m.drenchT)} s for ${L1(l)}.`);
  return true;
}
// ---- our exhaust airflow switch (s_air_switch, Cleveland AFS-222). It reads the velocity pressure in our collar: a probe
// facing the rising air against a wall tap, one switch per collar. It opens below its set point (0.05" WC on a 10"
// collar, 0.10" on a 12": ~2/3 of the required airflow) and closes 0.02" higher. Open for 10 s, the
// controller holds every fire (blowers stop, no charcoal or pellets go in, igniters off, no new food goes on) and the
// alarm goes off. It stays held until the airflow is back and staff reset it. A broken wire reads as open too.
// It does not put the fire out: the beds fall to ~350 °C and smoulder until they burn out or are flooded.
const AFS_DELAY = 10;
function airSwitchStep(dt) {
  if (S.powerOff > 0) { S.afsLow = 0; return; } // no power: the controller is off; the latch is kept
  const pv = HEAT.pv(false), A = HEAT.AFS;
  S.afsPv = pv; S.afsOpen = S.afsOpen ? pv < A.close : pv < A.open;
  if (!S.afsOpen) { S.afsLow = 0; return; }
  S.afsLow = (S.afsLow || 0) + dt;
  if (S.airTrip || S.afsLow < AFS_DELAY) return;
  S.airTrip = { t: S.t };
  for (const m of S.mods) if (m.kick) { endThrow(m); }
  log(`⚠ Exhaust airflow lost: our airflow switch reads ${pv.toFixed(3)}" WC, under the ${A.open.toFixed(2)}" it needs, for ${AFS_DELAY} s. Every fire is held: blowers off, no charcoal or pellets go in, igniters off, no new food goes on.`);
  if (S.afsDemo) { S.afsDemo = false; view('hood'); note(`<b>The airflow switch tripped after ${AFS_DELAY} s.</b> The controller has stopped every blower and all feeding, the robot puts no new food on, and the signal tower and buzzer call the operator back. It cannot put the fire out: the beds fall to about 350 °C in a few minutes and keep smouldering, still making some smoke and carbon monoxide, until they burn out or someone floods them.`); }
}
function airReset() {
  const lo = HEAT.venue < 1; if (lo) HEAT.setVenue(1);
  const pv = HEAT.pv(S.powerOff > 0);
  if (S.powerOff > 0 || pv < HEAT.AFS.close) return `<b>The airflow switch can't be reset yet.</b> It still reads ${pv.toFixed(3)}" WC; it closes at ${HEAT.AFS.close}".`;
  S.airTrip = null; S.afsLow = 0; S.afsOpen = false;
  log(`Airflow switch reset: the exhaust pulls again (${pv.toFixed(2)}" WC). Blowers and feeding restart.`);
  const cold = S.mods.filter((m) => !m.out && m.T < m.sp - 60).length;
  return `<b>${lo ? "The restaurant's exhaust is running again and staff" : 'Staff'} reset the airflow switch.</b> It reads ${pv.toFixed(2)}" WC. The blowers restart and the fuel lifts feed again${cold ? `; the beds that cooled take a few minutes to get back to cooking heat` : ''}.`;
}
// power-cut demo (Versions tab, emergency water). Everything electric stops. With the basic tank nothing can reach the
// fire; with a pressure tank someone pulls the red hand valve and what it stores is shared over every grill.
function powerCut() {
  if (!S || S.powerOff > 0) return;
  S.powerOff = 90; S.valveOpen = 0; powerHold = FX.now + 3.5; fxSend('pw', [], 3.5); // the lights stay down long enough to see, even at 60×
  log('⚡ Power cut (or the computer died): blowers, robot, racks, lifts and pumps all stop.');
  if (hasPress()) { S.valveT = 4; log('Staff pull the red hand valve at the water bay…'); }
  else log('⚠ With no power the pump cannot move water, so the emergency nozzles stay dry. Without air the beds drop below cooking heat in a few minutes, but the coals smoulder for hours.');
}
function pullHandValve() {
  S.valveOpen = 1; const l = S.press / S.mods.length;
  if (l < 0.05) { log(`⚠ Hand valve open, but the pressure ${tanksTxt()} had not refilled yet: no water comes.`); return; }
  for (const m of S.mods) flood(m, 'tank', l, m.i * 0.15);
  log(`💧 Hand valve open, no power needed: the pressure ${tanksTxt()} push ${L1(S.press)} through the red pipes, about ${L1(l)} to each of the ${S.mods.length} grills.`.replace('tank push', 'tank pushes'));
}
// how a skewer turns: its own profile, or with one shared motor per grill, the first cooking skewer's on that grill
function leadOn(m) { return S.slots.find((x) => x.m === m && cooking(x.sk))?.sk; }
function turning(sk, s) {
  const k = (cutsOn.has('shared_rotation') && s && leadOn(s.m)) || sk, ph = k.prof.phases[k.phase];
  return { mode: k.override?.mode ?? ph.mode, rpm: k.override?.rpm ?? ph.rpm, shared: k !== sk || cutsOn.has('shared_rotation') };
}
function heatQ(sk, s) { const hm = clamp(s.h, 40, 300) / 1000; return Math.pow(s.m.T / 650, 4) * Math.pow(0.12 / hm, 1.6); }
// the coals' heat into the food, whatever the controller is doing (also with no power), and the fat that may catch fire
function heatFood(sk, s, dt, mode, inFlame) {
  const P = PRODUCTS[sk.product], fc = s.flameCov || 0;
  const q = heatQ(sk, s) * (s.flareT > 0 ? 1.3 : 1) * (inFlame ? 1 + 0.6 * fc : 1);
  if (P.target) sk.core += 0.001 * q * (100 - sk.core) * dt;
  else sk.core += 0.0012 * q * (95 - sk.core) * dt;
  sk.brown += q * dt / 1300 * (mode === 'hold' ? 1.4 : 1) * (inFlame ? 1 + 0.3 * fc : 1);
  // (in a wanted open flame, dripping fat just feeds it: no flare-up handling, no mist)
  if (P.fat > 0 && s.flareT <= 0 && !(inFlame && s.m.flameI > 0.1) && Math.random() < P.fat * 0.0007 * q * dt) flareUp(s);
}
function cookStep(sk, s, dt) {
  const P = PRODUCTS[sk.product]; const prof = sk.prof; const ph = prof.phases[sk.phase];
  const fl = s.m.flameI;   // the grill's flame
  // a flame phase waits (high above the bed) until the flame is really up, at most 2.5 min
  const waitFl = !!ph.flame && fl < 0.3 && !!s.m.kick && (sk.flWait += dt) < 150;
  sk.t += dt; if (!waitFl) sk.phaseT += dt;
  s.hT = waitFl ? 200 : clamp(sk.override?.height ?? ph.height, DIM.hMin * 1000, 250);
  // only skewers in their flame phase sit in an open flame; the rest of the grill lifts out of it while it burns
  if (fl > 0.1 && !ph.flame) s.hT = 250;
  const { mode, rpm } = turning(sk, s);
  const w = rpm * Math.PI * 2 / 60;
  if (mode === 'continuous') s.angle += w * dt;
  else if (mode === 'step') { sk.stepClock += dt; if (sk.stepClock > (ph.dwell ?? 25)) { sk.stepClock = 0; sk.angleT += (ph.stepDeg ?? 90) * Math.PI / 180; } s.angle += clamp(sk.angleT - s.angle, -2 * dt, 2 * dt); }
  else if (mode === 'oscillate') { s.angle = ((ph.stepDeg ?? 120) * Math.PI / 360) * Math.sin(w * sk.t); sk.angleT = s.angle; }
  if (mode !== 'step') sk.angleT = s.angle;
  heatFood(sk, s, dt, mode, !!ph.flame && !waitFl);
  // phase progression / doneness
  const last = sk.phase === prof.phases.length - 1;
  if (!last && sk.phaseT >= ph.min * 60) { sk.phase++; sk.phaseT = 0; }
  else if (last && sk.phaseT >= ph.min * 60) {
    const reached = !P.target || sk.core >= P.target;
    if (reached) {
      sk.done = true; s.hT = 250;
      log(`${sk.id} done: core ~${Math.round(sk.core)} °C, browning ${Math.round(sk.brown * 100)}%, ${mmss(sk.t)}.`);
    } else if (sk.t >= prof.maxMin * 60) { // out of time and still under its safe core temperature: never served
      sk.failed = true; s.hT = 250;
      log(`⚠ ${sk.id} (${sk.product}) is still undercooked at its time limit: core ~${Math.round(sk.core)} °C, needs ${P.target} °C, after ${mmss(sk.t)}. It is not served: parked high until staff throw it away.`);
    }
  }
  if (sk.done) colorSkewer(sk);
}

// ---------------- visual sync ----------------
const tmpV = new THREE.Vector3(), tmpM = new THREE.Matrix4(), ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);
let inRack = new Set(), wasInRack = new Set();
// a skewer that leaves its rack draws its own food again
function foodUnbatch(sk) { const u = sk.obj.userData; if (u.fb != null) { u.fbPool.remove(u.fb); u.fb = null; u.fbPool = null; u.merged.layers.set(0); } u.fbNo = false; }
// what a flame grill's flame is doing, in words ('' when no burst runs)
function flameState(m) {
  const k = m.kick; if (!k) return '';
  const d = k.dose;
  if (d) return d.thr ? (d.fed ? 'throwing pellets' : 'food going up for the throw') : m.flameI > 0.1 ? 'more pellets in' : 'pellets going in';
  if (k.lit) return `flame ${mmss(flameLeft(m))}`;
  if (k.coldSaid) return 'pellets too cold to light';
  return 'flame catching';
}
// Open flame: camera-facing tongues standing on the bed, one instanced draw per flame grill. The shape and its flicker
// are drawn in the shader (rising noise eats the edges and the tip), dark red at the edges to a yellow-white core
// that is brighter than white, so the bloom catches it. Normal blending: the tongues read as shapes against the
// glowing coals instead of washing them out.
const FLAME_T = { value: 0 };
const FLAME_VS = `attribute vec4 aD; attribute float aK; uniform float uI; uniform float uT; varying vec2 vUv; varying vec2 vS; varying float vI;
void main(){
  float I = uI * aK; vI = I;
  if (I < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vUv = uv; vS = aD.zw;
  vec4 mv = viewMatrix * (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0));
  float fl = 0.82 + 0.18 * sin(uT * aD.w * 4.0 + aD.z * 6.28);
  float sc = length(modelMatrix[0].xyz);
  mv.xy += vec2(position.x * aD.x * (0.75 + 0.25 * I), position.y * aD.y * (0.35 + 0.65 * I) * fl) * sc;
  gl_Position = projectionMatrix * mv;
}`;
const FLAME_FS = `uniform float uT; varying vec2 vUv; varying vec2 vS; varying float vI;
float hs(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hs(i), hs(i + vec2(1.0, 0.0)), f.x), mix(hs(i + vec2(0.0, 1.0)), hs(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 p){ return 0.5 * vn(p) + 0.3 * vn(p * 2.03 + 1.7) + 0.2 * vn(p * 4.01 + 3.1); }
void main(){
  vec2 uv = vUv; float t = uT * vS.y;
  float n = fbm(vec2(uv.x * 3.0 + vS.x * 17.0, uv.y * 2.6 - t * 2.4));
  float n2 = fbm(vec2(uv.x * 6.0 - vS.x * 9.0, uv.y * 5.5 - t * 4.0));
  float x = (uv.x - 0.5) * 2.0 + (n - 0.5) * 1.5 * uv.y + sin(uv.y * 5.0 - t * 3.0 + vS.x * 6.28) * 0.12 * uv.y;
  float w = 0.9 * pow(1.0 - uv.y, 0.6) * smoothstep(-0.1, 0.25, uv.y) + 0.04;
  float f = 1.0 - abs(x) / w;
  f = f * (1.0 - uv.y * 0.55) + (n2 - 0.55) * 0.9 * uv.y;
  if (f <= 0.0) discard;
  float a = smoothstep(0.0, 0.35, f) * clamp(vI * 1.4, 0.0, 1.0) * (1.0 - smoothstep(0.75, 1.0, uv.y));
  float h = clamp(f * (1.25 - uv.y), 0.0, 1.0);
  vec3 c = mix(vec3(0.55, 0.06, 0.01), vec3(1.0, 0.32, 0.03), smoothstep(0.0, 0.3, h));
  c = mix(c, vec3(1.0, 0.62, 0.16), smoothstep(0.3, 0.6, h));
  c = mix(c, vec3(1.0, 0.86, 0.55), smoothstep(0.65, 0.95, h));
  c *= 1.1 + 2.2 * smoothstep(0.55, 1.0, h);
  gl_FragColor = vec4(c, a);
}`;
let _flameGeo = null;
// two tongues over every patch of the bed (6 across × 9 along); each one stands as tall as the pellets burning in its
// own patch let it (aK), so the flame is only where the wood is
function makeFlames(g) {
  const N = NCELL * 2;
  if (!_flameGeo) { _flameGeo = new THREE.PlaneGeometry(1, 1); _flameGeo.translate(0, 0.5, 0); }
  const geo = new THREE.BufferGeometry(); geo.index = _flameGeo.index;
  geo.setAttribute('position', _flameGeo.attributes.position); geo.setAttribute('uv', _flameGeo.attributes.uv);
  const d = new Float32Array(N * 4), k = new Float32Array(N), cell = new Uint8Array(N);
  const mat = new THREE.ShaderMaterial({ uniforms: { uI: { value: 1 }, uT: FLAME_T }, vertexShader: FLAME_VS, fragmentShader: FLAME_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(geo, mat, N);
  const M4 = new THREE.Matrix4();
  for (let i = 0; i < N; i++) {
    const c = i >> 1, ci = c % BED.nx, cj = (c / BED.nx) | 0; cell[i] = c;
    const x = BED.x0 + (ci + 0.2 + Math.random() * 0.6) * BED.dx, z = BED.z0 + (cj + 0.2 + Math.random() * 0.6) * BED.dz;
    M4.makeTranslation(x, DIM.bedY + 0.01, z); mesh.setMatrixAt(i, M4);
    d.set([0.04 + Math.random() * 0.03, 0.11 + Math.random() * 0.1, Math.random(), 0.8 + Math.random() * 0.5], i * 4);
  }
  geo.setAttribute('aD', new THREE.InstancedBufferAttribute(d, 4));
  const kA = new THREE.InstancedBufferAttribute(k, 1); kA.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aK', kA);
  mesh.frustumCulled = false; mesh.raycast = noRay; mesh.renderOrder = 2; mesh.visible = false; mesh.count = 0;
  g.add(mesh);
  return { mat, mesh, n: N, k, kA, cell };
}
// every pellet drawn where it really is: riding the ram channel, sliding down the thrower's chute, in flight, lying in
// the pre-burn chamber or on the bed. Raw ones are wood-coloured and darken as they heat; flaming ones glow (above
// white, so they bloom); burnt ones shrink to a fading ember. Pellets inside the closed lift are not drawn.
const _pq = new THREE.Quaternion(), _pe = new THREE.Euler(), _pp = new THREE.Vector3(), _ps = new THREE.Vector3(), _pm = new THREE.Matrix4(), _pc = new THREE.Color();
const CHUTE = [[-0.07, 1.159, -0.455], [-0.016, 1.134, -0.455], [-0.016, 1.039, -0.236]], CHUTE_L1 = Math.hypot(0.054, 0.025), CHUTE_L = CHUTE_L1 + Math.hypot(0.095, 0.219);
function drawPellets(m, fk) {
  const [cold, hot] = fk.pel, P = m.pel, th = fk.thrower, cap = cold.instanceMatrix.count;
  if (!P.length && !cold.count && !hot.count) return;
  const tNow = performance.now() / 1000, rl = m.ramLift ?? 4.5;
  const ramZ = -0.534 + (m.ramT < rl ? 0 : m.ramT < rl + 6 ? (m.ramT - rl) / 6 : Math.max(0, 1 - (m.ramT - rl - 6) / 6)) * 0.18;
  let nc = 0, nh = 0;
  for (let i = 0; i < P.length; i++) {
    const p = P[i]; let x = p.x, y = p.y, z = p.z, rx = Math.PI / 2, ry = p.ry, sc = 1;
    if (p.st === 'lift' || p.st === 'gone') continue;
    if (p.st === 'chan') { x = p.cx; y = 0.945; z = Math.max(p.cz, ramZ + 0.006 + p.co); }
    else if (p.st === 'chute') {
      const L = p.u * CHUTE_L, a = L < CHUTE_L1 ? 0 : 1, f = a ? (L - CHUTE_L1) / (CHUTE_L - CHUTE_L1) : L / CHUTE_L1, A = CHUTE[a], B = CHUTE[a + 1];
      x = A[0] + (B[0] - A[0]) * f + p.co * 0.3; y = A[1] + (B[1] - A[1]) * f; z = A[2] + (B[2] - A[2]) * f; ry = 0;
    } else if (p.st === 'disc') { const f = Math.min(1, p.u / 0.06); x = th.drop[0] * (1 - f) + th.x * f; y = th.drop[1] * (1 - f) + (th.y + 0.004) * f; z = th.drop[2] * (1 - f) + th.z * f; }
    else if (p.st === 'fly') { [x, y, z] = flyPos(p, S.t); rx = p.rx + S.t * 25; ry = p.ry + S.t * 17; }
    else { y = (p.y || BED_Y) + 0.001; }
    const burning = p.lit && !p.wet;
    if (burning) {
      if (nh >= cap) continue;
      if (p.a < p.fd) { const fl = 0.8 + 0.2 * Math.sin(tNow * 9 + p.rx * 7); _pc.setRGB(3.2 * fl, 1.0 * fl, 0.2 * fl); }
      else { const e = clamp(1 - (p.a - p.fd) / (p.L - p.fd), 0, 1); _pc.setRGB(0.05 + 1.6 * e, 0.04 + 0.35 * e, 0.03 + 0.05 * e); }
      sc = 1 - 0.6 * clamp(p.a / p.L, 0, 1);
    } else {
      if (nc >= cap) continue;
      if (p.wet) _pc.setRGB(0.22, 0.17, 0.12); else { const d = 1 - 0.65 * clamp(p.c, 0, 1); _pc.setRGB(0.71 * d, 0.54 * d, 0.32 * d); }
    }
    _pe.set(rx, ry, 0); _pq.setFromEuler(_pe); _pp.set(x, y, z); _ps.set(sc, sc, sc); _pm.compose(_pp, _pq, _ps);
    const im = burning ? hot : cold, j = burning ? nh++ : nc++;
    im.setMatrixAt(j, _pm); im.setColorAt(j, _pc);
  }
  for (const [im, n] of [[cold, nc], [hot, nh]]) { im.count = n; if (n) { im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; } }
}
// What a working grill gives off all the time: a thin haze of smoke when food is over the coals, and now and then
// a spark lifting off a hot bed. A few dozen particles in the effects layer's one draw, in real time.
const _amb = new THREE.Vector3();
function ambientFx(m, glow) {
  if (glow < 0.35 || explodeF > 0.01) return;
  const dt = fxDt, e = m.g.matrixWorld.elements, x = e[12], y = e[13] + DIM.bedY, z = e[14] + 0.06;
  let cooking = 0; for (const s of S.slots) if (s.m === m && s.sk) cooking++;
  if (cooking && Math.random() < dt * (1.2 + cooking * 0.9)) {
    const g = 0.74 + Math.random() * 0.1;
    FX.puff(x + (Math.random() - 0.5) * 0.3, y + 0.2, z + (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.04, 0.16 + Math.random() * 0.08, (Math.random() - 0.5) * 0.04, [g, g, g + 0.02], 0.045, 0.06, 0.24, 2.6, 0.03, 0.5);
  }
  if (Math.random() < dt * 1.1 * glow) {
    FX.puff(x + (Math.random() - 0.5) * 0.3, y + 0.02, z + (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.1, 0.2 + Math.random() * 0.3, (Math.random() - 0.5) * 0.1, [5.0, 1.9 + Math.random(), 0.3], 0.95, 0.007, 0.003, 0.7 + Math.random() * 0.6, 0.15, 0.6);
  }
}
function syncVisuals(realDt) {
  const R = W.root.userData;
  // modules
  for (const m of S.mods) {
    const u = m.g.userData;
    const glow = clamp((m.T - 250) / 450, 0, 1.6) * (m.E > 0.03 ? 1 : 0.05);
    // well above white at cooking heat, so the bed blooms; the texture carries the red-to-yellow of the glow
    u.bed.material.emissiveIntensity = glow * 2.0;
    u.bed.material.emissive.setHSL(0.06 + clamp((m.T - 500) / 3000, 0, 0.05), 1, 0.7);
    if (realDt > 0) ambientFx(m, glow);
    // the burning handfuls thin out as the bed burns down: one mesh, its draw range ends after the last shown handful
    // in a bed that was only partly flooded these are the coals still alight: a dull red between the wet black ones
    const sm = smoul(m); u.lumps.material.emissiveIntensity = sm ? 0.55 : glow * 2.0; if (sm) u.lumps.material.emissive.setHSL(0.02, 1, 0.5); else u.lumps.material.emissive.copy(u.bed.material.emissive);
    if (sm && realDt > 0 && explodeF < 0.01 && Math.random() < fxDt * 3.5) { const e = m.g.matrixWorld.elements, g = 0.62 + Math.random() * 0.1; FX.puff(e[12] + (Math.random() - 0.5) * 0.3, e[13] + DIM.bedY + 0.05, e[14] + 0.06 + (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.04, 0.14 + Math.random() * 0.06, (Math.random() - 0.5) * 0.04, [g, g, g + 0.02], 0.12, 0.05, 0.26, 2.8, 0.03, 0.5); }
    const ends = u.lumps.userData.ends, nL = Math.min(ends.length, Math.ceil(ends.length * clamp(m.E / 0.9, 0, 1)));
    u.lumps.visible = m.E > 0.05 && nL > 0; if (nL > 0) u.lumps.geometry.setDrawRange(0, ends[nL - 1]);
    m.light.intensity = glow * 0.8;
    u.fan.rotation.x += realDt * (running ? m.air * 40 : 0);
    u.damper.rotation.x = (1 - m.air) * Math.PI / 2 * 0.9;
    u.igniter.material.emissive.setHex(m.igniter ? 0xff3000 : 0x000000); u.igniter.material.emissiveIntensity = m.igniter ? 2 : 0;
    u.fuel.scale.y = Math.max(0.001, eased(m, 'fuel', m.fuel, fuelCap(m) / 2) / fuelCap(m) * 0.17);
    if (m.flameKit) {
      const fk = u.flameKit, fi = m.flameI;
      fk.fill.scale.y = Math.max(0.001, eased(m, 'pellets', m.pellets, PELLET_CAP / 2) / PELLET_CAP * 0.15);
      fk.gate.rotation.x += clamp((m.gateOpen ? -1.1 : 0) - fk.gate.rotation.x, -realDt * 4, realDt * 4);
      if (fk.thrower) {
        const th = fk.thrower;
        th.flap.rotation.z += clamp((m.flap ? -0.85 : 0) - th.flap.rotation.z, -realDt * 5, realDt * 5);
        th.disc.rotation.y += Math.min(1.3, (m.thrV || 0) / th.r * realDt * (running ? Math.min(speed, 4) : 0));
      }
      drawPellets(m, fk);
      // the flame stands only over the patches of bed where pellets burn, as tall as the pellets there give
      const F = m.flames, f = m.pf, e = Math.min(1, realDt * 4); let any = false;
      for (let i = 0; i < F.n; i++) { const t = f[F.cell[i]]; F.k[i] += (t - F.k[i]) * e; if (F.k[i] < 0.01) F.k[i] = 0; else any = true; }
      F.kA.needsUpdate = true; FLAME_T.value = performance.now() / 1000;
      F.mesh.visible = any; F.mesh.count = any ? F.n : 0;
      if (fi > 0.02) { m.light.intensity += fi * 1.2; m.light.color.setHex(0xff9a30); } else m.light.color.setHex(0xff6a20);
    }
    u.ashFill.scale.y = Math.max(0.001, eased(m, 'ash', m.ash, ASH_CAP / 1.4) / ASH_CAP * 0.12);
    u.drenchFx.visible = m.drenchT > 0; if (u.drenchFx.visible) u.drenchFx.scale.setScalar(0.9 + Math.random() * 0.2);
    // ram & plough
    // the fuel lift turns while it carries a batch up (charcoal, or pellets on the way to the ram or the thrower);
    // then the ram strokes in and back
    const rl = m.ramLift ?? 4.5, lifting = (m.ramT >= 0 && m.ramT < rl) || m.liftPel;
    if (lifting && running && !(S.powerOff > 0)) u.liftWheel.rotation.z -= Math.min(1, realDt * 5 * Math.min(speed, 3));
    const ramP = m.ramT < rl ? 0 : (m.ramT < rl + 6 ? (m.ramT - rl) / 6 : 1 - (m.ramT - rl - 6) / 6);
    u.ram.position.z = clamp(ramP, 0, 1) * 0.18;
    // charcoal cubes tip off the lift head into the ram channel for the last stretch of the lift
    if (m.ramWhat === 'coal' && m.ramT >= rl - 1.5 && m.ramT < rl && realDt > 0 && !(S.powerOff > 0) && explodeF < 0.01) {
      for (let j = 0, n = Math.min(3, Math.round(realDt * 40 + Math.random() * 0.6)); j < n; j++) {
        const p = FX.wp(m.g, -0.07 + (Math.random() - 0.5) * 0.06, 1.07, -0.47 + (Math.random() - 0.5) * 0.06);
        FX.solid(p.x, p.y, p.z, 0.32 + (Math.random() - 0.5) * 0.2, 0.05, 0.05 + (Math.random() - 0.5) * 0.16, 0.017 + Math.random() * 0.006, 0x1b1a19, 0.55, p.y - 0.11, 4);
      }
    }
    const plP = m.ploughT < 0 ? 0 : (m.ploughT < 8 ? m.ploughT / 8 : 1 - (m.ploughT - 8) / 8);
    u.plough.position.z = plP * 0.38;
    // pre-burn lumps
    const nPre = Math.round(18 * clamp(m.pre.kg / 0.2, 0, 1.6));
    {
      const pu = u.pre.userData, n = m.pre.state !== 'idle' ? nPre : 0;
      const zF = m.ploughT >= 0 && m.ploughT < 8 ? -0.335 + plP * 0.38 + 0.015 : null, key = n + '|' + zF;
      if (pu.key !== key) { pu.key = key; pu.place(n, zF); }
      const p = m.pre.state === 'ready' ? 1 : m.pre.p;
      pu.mat.emissiveIntensity = clamp(p * 2.2, 0, 2.0);
      pu.mat.color.setHex(m.pre.state === 'ready' ? 0x8c8680 : 0x1c1c1c);
    }
    // grate shake + ash falling
    u.grate.children.forEach((b) => { if (b.userData.part === 'g_grate') b.rotation.y = m._shake != null ? m._shake : m.shakeT >= 0 ? Math.sin(m.shakeT * 18) * 0.35 : 0; });
    u.ashFall.visible = m.shakeT >= 0 && m._shake == null && !(S.powerOff > 0);
    if (u.ashFall.visible) u.ashFall.children.forEach((p) => { p.position.y -= realDt * 0.4; if (p.position.y < 0.42) p.position.y = 0.75; });
    // mist
    u.mistFx.children.forEach((c) => { const s = S.slots.find((x) => x.m === m && x.si === c.userData.slotIdx); c.visible = s.mistT > 0; });
    if (m.g.userData.label) {
      const st = m.cold ? 'heating' : flameState(m) || (m.pre.state === 'lighting' ? 'lighting batch' : '');
      const html = `<b>G${m.i + 1}</b>${m.flameKit ? `<span class="fk${m.flameI > 0.1 ? ' on' : ''}">flame</span>` : ''} ${Math.round(m.T)}°C${st && innerWidth >= 820 ? `<small>${st}</small>` : ''}`;
      if (m.g.userData.labelHtml !== html) { m.g.userData.label.innerHTML = html; m.g.userData.labelHtml = html; }
    }
  }
  // slots
  for (const s of S.slots) {
    s.sl.car.position.y = DIM.bedY + s.h / 1000;
    s.sl.wheel.rotation.z = s.angle;
    s.flame.visible = s.flareT > 17; if (s.flame.visible) s.flame.scale.y = 0.7 + Math.random() * 0.6;
  }
  // robot
  W.bridge.position.x = S.robot.x;
  W.fork.position.y = S.robot.y;
  const run = S.robot.x - W.gx0;
  W.chain.scale.x = Math.max(0.05, run / (W.GL * 0.5)); W.chain.position.x = W.gx0 + run / 2; if (W.chain.material.map) W.chain.material.map.repeat.x = W.chain.scale.x * W.GL * 0.5 / 0.024;
  for (const r of S.racks) { const l = r.rk.lid; l.position.x = l.userData.x0 + l.userData.dx * r.lidOpen; }
  const cu = W.ctl.userData, wl = eased(S, 'water', S.water, 7) / WATER_CAP;
  cu.waterLevel.scale.y = Math.max(0.001, wl * TANK.h); cu.waterSight.scale.y = clamp(TANK.y0 + wl * TANK.h - TANK.s0, 0.001, TANK.s1 - TANK.s0);
  // the gauge (0-6 bar over 270°): the air behind the tank membranes, squeezed from its 1.5 bar charge by the stored water
  if (cu.needle) { const pv = PRESS.vol * pressTanks(S.mods.length), w = eased(S, 'press', S.press, 3); cu.needle.rotation.z = (0.5 - (w > 0.02 ? 2.513 * pv / (pv - w) - 1.013 : 0) / 6) * Math.PI * 1.5; }
  if (cu.valve) cu.valve.rotation.z += clamp(-(S.valveOpen || 0) * Math.PI / 2 - cu.valve.rotation.z, -realDt * 3, realDt * 3);
  // skewers
  // racks: every cradle follows the chain and hangs level; its skewer sits in it
  const RN = DIM.rack.n;
  for (const r of S.racks) {
    const P = r.rk.P, lx = r.rk.lx, g = r.rk.group, cm = r.rk.cradleMesh, bm = r.rk.bladeMesh, moved = r.drawnPos !== r.pos;
    let occ = '';
    for (let i = 0; i < RN; i++) {
      const q = rackPt(lx, (i - r.pos) / RN * P), c = r.rk.cradles[i];
      c.position.set(q.x, q.y, 0);
      if (moved) { c.updateMatrix(); cm.setMatrixAt(i, c.matrix); }
      const sk = r.slots[i];
      // a skewer staff are just loading is hidden until its turn, then slides in from the front
      const ap = sk && sk.appear != null ? (FX.now - sk.appear) / 0.4 : 1;
      if (sk && ap >= 1) sk.appear = null;
      if (sk) { sk.obj.position.copy(g.localToWorld(tmpV.set(q.x, q.y - DIM.rack.drop, 0))); sk.obj.rotation.set(0, 0, 0); sk.obj.userData.spin.rotation.z = 0; }
      if (sk && ap < 1) { sk.obj.visible = ap > 0; sk.obj.position.z += (1 - ap) * (1 - ap) * 0.55; if (ap > 0) sk.obj.visible = true; }
      else if (sk) { sk.obj.visible = true; sk.obj.userData.blade.visible = false; inRack.add(sk); }
      occ += sk ? (ap < 1 ? 2 : 1) : 0;
      // a hanging skewer's blade is drawn by the rack's instanced blades (one draw call for the whole rack)
      const hang = sk && ap >= 1;
      if (hang) tmpM.makeTranslation(q.x, q.y - DIM.rack.drop, 0);
      bm.setMatrixAt(i, hang ? tmpM : ZERO_M);
      // ...and its raw food by the rack's food batch: every skewer's own geometry, one draw call per rack
      if (hang) {
        const u = sk.obj.userData;
        if (u.fb != null && u.fbPool !== r.rk.food) foodUnbatch(sk);
        if (u.fb == null && !u.fbNo) {
          const sear = u.mat.userData.sear;
          u.fbNo = true;
          if (u.merged.visible && (!sear || sear.uCook.value === 0)) {
            const pool = r.rk.food || (r.rk.food = makeGeoPool(g, foodBatchMaterial(), RN * 2));
            const id = pool.add(u.merged.geometry);
            if (id >= 0) { u.fb = id; u.fbPool = pool; u.fbNo = false; u.fbDirty = true; pool.setColor(id, u.mat.color); u.merged.layers.set(PROXY_LAYER); } // still hit by the click ray
          }
        }
        if (u.fb != null && (moved || u.fbDirty)) { u.fbPool.setMatrix(u.fb, tmpM); u.fbDirty = false; }
      }
    }
    if (moved || occ !== r.bladeOcc) { bm.instanceMatrix.needsUpdate = true; r.bladeOcc = occ; }
    if (moved) { cm.instanceMatrix.needsUpdate = true; r.drawnPos = r.pos; }
  }
  // a skewer taken out of a rack gets its own blade back
  for (const sk of wasInRack) if (!inRack.has(sk)) { sk.obj.userData.blade.visible = true; foodUnbatch(sk); }
  [wasInRack, inRack] = [inRack, wasInRack]; inRack.clear();
  // a skewer waiting in the closed fridge casts no shadow (one shadow draw call each, 168 of them)
  for (const sk of S.skewers) { const b = sk.obj.userData.blade; if (b) b.castShadow = sk.state !== 'mag'; }
  for (const m of S.mods) {} // eslint
  for (const s of S.slots) if (s.sk) { s.sl.anchor.getWorldPosition(tmpV); s.sk.obj.position.copy(tmpV); s.sk.obj.userData.spin.rotation.z = s.angle; }
  if (S.robot.carry) { W.forkAnchor.getWorldPosition(tmpV); S.robot.carry.obj.position.copy(tmpV); }
  for (const p of S.passSlots) {
    if (p.sk) { p.a.getWorldPosition(tmpV); p.sk.obj.position.copy(tmpV); }
    const col = p.sk?.order?.color; p.led.material.emissive.setHex(col ?? 0x000000); p.led.material.emissiveIntensity = col ? 2.5 : 0;
  }
  // skewer labels + colour
  for (const o of S.orders) for (const sk of o.sk) {
    if (sk.state === 'slot' && !sk.done) colorSkewer(sk);
    const show = showLabels && (sk.state === 'slot');
    sk.labelObj.visible = show;
    if (show) {
      const P = PRODUCTS[sk.product];
      const bad = spoilt(sk).toLowerCase(), late = !bad && sk.done && (sk.waitT || 0) > 20;
      // written only when it changes: a DOM write every frame forces the browser to lay the labels out again every frame
      const txt = bad ? `${bad}${sk.failed && bad !== 'soaked' ? ` ${Math.round(sk.core)}/${P.target}°` : ''} ✗` : late ? `waiting ${mmss(sk.waitT)}` : sk.done ? 'done ✓' : (P.target ? `${Math.round(sk.core)}/${P.target}°` : `${Math.round(sk.brown * 100)}%`);
      const cls = 'lbl sk' + (bad || late ? ' warn' : sk.done ? ' ok' : '');
      if (sk._lt !== txt) { sk.label.textContent = txt; sk._lt = txt; }
      if (sk._lc !== cls) { sk.label.className = cls; sk._lc = cls; }
    }
  }
  syncPost(realDt);
  W.labels.forEach((l) => { if (l.element.classList.contains('mod')) l.visible = showLabels && (innerWidth >= 820 || !showNames); });
  layoutCallouts();
}

// show callouts by priority, drop ones that would overlap a more important one; fewer on phones
const _cv = new THREE.Vector3();
function layoutCallouts() {
  if (!W.callouts) return;
  const narrow = innerWidth <= 820, maxPri = narrow ? 1.5 : 3, rects = [];
  const hit = (r) => rects.some((q) => r.x0 < q.x1 && r.x1 > q.x0 && r.y0 < q.y1 && r.y1 > q.y0);
  // the header, the try-row and the side panel / bottom sheet cover the canvas: treat them as occupied
  for (const e of [$('#bar'), $('#rail'), $('#railBtn'), $('#dock'), $('#panel'), $('#log'), $('#stepNote'), $('#alarm')]) { const b = e?.getBoundingClientRect(); if (b && b.width) rects.push({ x0: b.left, x1: b.right, y0: b.top, y1: b.bottom }); }
  // a centred tag (grill and skewer temperatures): hide it when it would sit on something already placed
  const tag = (l) => {
    if (!l.visible) return;
    l.getWorldPosition(_cv).project(camera);
    if (_cv.z > 1 || Math.abs(_cv.x) > 1.05 || Math.abs(_cv.y) > 1.05) return;
    const el = l.element; if (el.offsetWidth) { el._w = el.offsetWidth; el._h = el.offsetHeight; }
    const w = el._w || 50, h = el._h || 18, x = (_cv.x + 1) / 2 * innerWidth, y = (1 - _cv.y) / 2 * innerHeight;
    const r = { x0: x - w / 2 - 2, x1: x + w / 2 + 2, y0: y - h / 2 - 1, y1: y + h / 2 + 1 };
    if (hit(r)) l.visible = false; else rects.push(r);
  };
  W.labels.forEach((l) => { if (l.element.classList.contains('mod')) tag(l); });
  // main assembly names first, then skewer temperatures, then the finer part names
  const order = W.callouts.slice().sort((a, b) => a.pri - b.pri);
  let skDone = false;
  const skTags = () => { skDone = true; for (const o of S.orders) for (const sk of o.sk) if (sk.labelObj) tag(sk.labelObj); };
  for (const c of order) {
    if (!skDone && c.pri > 1) skTags();
    let ok = showNames && !heatOn && c.pri <= maxPri && (!c.inside || xray || explodeF > 0.5) && !cutHidden.has(c.part) && !(narrow && fxOn); // on a phone a name pill would sit right on the bag or the bucket of the effect
    if (ok) {
      c.l.getWorldPosition(_cv).project(camera);
      if (_cv.z > 1 || Math.abs(_cv.x) > 1.05 || Math.abs(_cv.y) > 1.05) ok = false;
      else {
        if (!c.w && c.el.offsetWidth) { c.w = c.el.offsetWidth; c.h = c.el.offsetHeight; }
        const w = c.w || 120, h = c.h || 30;
        const x = (_cv.x + 1) / 2 * innerWidth, y = (1 - _cv.y) / 2 * innerHeight;
        // slide the pill back inside the screen edge; the stem and dot stay on the part
        const pw = c.el.firstChild.offsetWidth || w;
        const shift = Math.round(Math.max(6 - (x - pw / 2), 0) + Math.min(innerWidth - 6 - (x + pw / 2), 0));
        if (c.shift !== shift) { c.shift = shift; c.el.firstChild.style.transform = shift ? `translateX(${shift}px)` : ''; }
        const r = { x0: x + shift - w / 2 - 4, x1: x + shift + w / 2 + 4, y0: y - h - 2, y1: y + 2 };
        if (hit(r)) ok = false; else rects.push(r);
      }
    }
    c.l.visible = ok;
    c.el.classList.toggle('sel', ok && c.part === selected);
  }
  if (!skDone) skTags();
}

// ---------------- explode / xray / highlight ----------------
function applyExplode() {
  for (const o of W.explodables) o.position.copy(o.userData.basePos).addScaledVector(o.userData.explode, explodeF);
}
// x-ray: casings go almost clear but keep their outline, so you still see where each module starts and ends
const XRAY_EDGE = new THREE.LineBasicMaterial({ color: 0x2f3b48, transparent: true, opacity: 0.45, depthWrite: false });
const noRay = () => {};
function applyXray() {
  W.root.traverse((o) => {
    if (!o.isMesh || !o.userData.skin) return;
    o.material.transparent = xray; o.material.opacity = xray ? 0.1 : 1; o.material.depthWrite = !xray; o.material.needsUpdate = true;
    if (xray && !o.userData.edges) {
      const l = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 25), XRAY_EDGE);
      l.raycast = noRay; o.add(l); o.userData.edges = l;
    }
    if (o.userData.edges) o.userData.edges.visible = xray;
  });
}
let hiPart = null; // the highlighted part is drawn on its own, outside the merged meshes
function highlight(id) {
  hiPart = id;
  W.root.traverse((o) => {
    if (!o.isMesh || !o.userData.part) return;
    if (o.userData.origEm === undefined) { o.userData.origEm = o.material.emissive ? o.material.emissive.getHex() : 0; o.userData.origEI = o.material.emissiveIntensity ?? 0; }
    if (['coal_bed', 'coal_pre'].includes(o.userData.part) || o.userData.part === 's_pass_leds' || o.userData.part === 'g_igniter') return;
    if (!o.material.emissive) return;
    if (o.userData.part === id) { o.material.emissive.setHex(0x1f7aff); o.material.emissiveIntensity = 0.7; }
    else { o.material.emissive.setHex(o.userData.origEm); o.material.emissiveIntensity = o.userData.origEI; }
  });
  W.batch.refresh(id); // after the colours are restored, so a part let go merges back with its own look
}

// ---------------- camera ----------------
const camAnim = { t: 1 };
function freeArea(goal) {
  const W0 = innerWidth, H0 = innerHeight, wide = W0 > 820, min = $('#panel').classList.contains('min');
  const rail = $('#rail').getBoundingClientRect(), dock = $('#dock').getBoundingClientRect();
  let x0 = 0, x1 = W0, y0 = $('#bar').offsetHeight, y1 = dock.top - 6;
  if (wide) { if (!min) x1 -= $('#panel').offsetWidth; x1 -= rail.width + 16; } // on phones the rail is a menu under the View button: it takes no room
  else if (y1 - y0 > 200) { // a phone while an action effect plays: the folded alarm and the caption are not free room (goal: where that is heading)
    const t = goal ? fxIn.tt : fxIn.top, b = goal ? fxIn.tb : fxIn.bot, k = Math.min(1, (y1 - y0 - 150) / Math.max(1, t + b));
    y0 += t * k; y1 -= b * k;
  }
  if (y1 - y0 < 120) y1 = y0 + 120;
  // the projection centre sits in the middle of the free area: widen the virtual image and look at a part of it
  const ex = W0 - (x0 + x1), ey = (y0 + y1) - H0;
  return { W0, H0, Wf: x1 - x0, Hf: y1 - y0, fullW: W0 + Math.abs(ex), fullH: H0 + Math.abs(ey), ox: Math.max(0, ex), oy: Math.max(0, -ey) };
}
function camFit(w, h, goal) {
  const f = freeArea(goal); const t = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  return 1.08 * Math.max(w * f.fullH / (2 * t * f.Wf), h * f.fullH / (2 * t * f.Hf));
}
function camPreset(kind) {
  const L = W.L, g1 = W.xG0 + DIM.wG / 2, f1 = W.xF0 + DIM.wM / 2;
  return {
    all: { t: [L / 2, 1.0, 0], d: [0, 0.55, 1], w: L + 0.4, h: 2.0 },
    grill: { t: [g1 + 0.1, 0.98, -0.02], d: [0, 1.7, 1], w: 1.15, h: 0.8 },
    // one grill's bed close up, from the front and above: the open flame on a flame grill
    flame: { t: [g1, 0.98, 0.04], d: [0, 1.25, 1], w: 0.6, h: 0.55 },
    // heat & air: the grills, the hood and its duct, a fridge and the pass, from the front and a little above
    // the exhaust collar and our airflow switch on the hood top, from the front and a little above
    hood: (() => { const c = collarSize(W.nG), x = W.xG0 + DIM.wG * (c.gi[0] + 0.5) + c.r * 0.6; return { t: [x, DIM.hoodY + 0.2, c.z + 0.1], d: [0, 0.75, 1], w: 1.1, h: 0.95 }; })(),
    heat: { t: [(W.xF0 + DIM.wM * Math.max(0, W.nF - 1) + W.xP + DIM.wP) / 2, 1.55, -0.05], d: [0, 0.3, 1], w: W.xP + DIM.wP - W.xF0 - DIM.wM * Math.max(0, W.nF - 1) + 0.3, h: 3.1 },
    coal: { t: [g1, 0.5, 0.15], d: [0, 0.3, 1], w: 0.9, h: 1.05 },
    fridge: { t: [f1, 0.78, 0.2], d: [0, 0.15, 1], w: 1.25, h: 1.55 },
    robot: { t: [f1 + 0.4, 1.1, 0], d: [0, 0.45, 1], w: 1.9, h: 1.5 },
    pass: { t: [W.xP + DIM.wP / 2 + 0.05, 1.0, 0], d: [0, 0.35, 1], w: 1.0, h: 1.2 },
    control: W.ctl === W.pass ? { t: [W.xP + DIM.wP / 2, 0.82, 0.15], d: [0, 0.22, 1], w: 0.95, h: 1.7 } : { t: [DIM.wC / 2 + 0.1, 0.62, 0.15], d: [0, 0.25, 1], w: 0.95, h: 1.3 },
    // the water bay low down at the front of the cabinet (or of the pass base when there is no cabinet)
    water: W.ctl === W.pass ? { t: [W.xP + DIM.wP / 2, 0.42, 0.2], d: [0, 0.3, 1], w: 0.85, h: 0.95 } : { t: [DIM.wC / 2 + 0.05, 0.42, 0.2], d: [0, 0.3, 1], w: 0.85, h: 0.95 },
    // with the input shelf, widen to take in the shelf over the pass edge too
    // the fronts of every grill and the water bay in one view (daily care), and the fuel lift and ram seen from behind
    care: (() => { const wx = W.ctl === W.pass ? W.xP + DIM.wP / 2 : DIM.wC / 2, x0 = Math.min(wx - 0.2, W.xG0), x1 = Math.max(wx + 0.2, W.xG0 + W.nG * DIM.wG); return { t: [(x0 + x1) / 2, 0.4, 0.62], d: [0, 0.8, 1], w: x1 - x0 + 0.3, h: 1.3 }; })(),
    feed: { t: [g1, 0.95, -0.3], d: [0, 0.8, -1], w: 0.8, h: 0.8 },
    ash: { t: [g1, 0.6, 0.1], d: [0, 0.22, 1], w: 0.75, h: 0.95 },
    // a drawer pulled out at the front, seen from above so you look into it
    drawer: { t: [g1, 0.4, 0.62], d: [0, 0.8, 1], w: 1.0, h: 1.25 },
    post: W.post ? (VAR.pass === 'shelf' ? { t: [W.xT0 + POST.w / 2 - 0.25, 1.02, 0], d: [0, 0.45, 1], w: 1.9, h: 1.0 } : { t: [W.xT0 + POST.w / 2, 1.02, 0], d: [0, 0.45, 1], w: 1.45, h: 0.9 }) : null,
  }[kind] || (kind?.t && kind) || { t: [W.xP + DIM.wP / 2 + 0.05, 1.0, 0], d: [0, 0.35, 1], w: 1.0, h: 1.2 };
}
function setCam(kind, instant, dx = 0) {
  const P = camPreset(kind);
  const tgt = new THREE.Vector3(...P.t); tgt.x += dx; // dx: look at another grill module than G1
  const pos = new THREE.Vector3(...P.d).normalize().multiplyScalar(camFit(P.w, P.h)).add(tgt);
  if (instant) { camera.position.copy(pos); controls.target.copy(tgt); camAnim.t = 1; return; }
  stopFollow(); if (!trailCam) { trailEnd(); if (!tour) dirPause(); } // a view picked by hand holds the camera there
  Object.assign(camAnim, { t: 0, p0: camera.position.clone(), t0: controls.target.clone(), p1: pos, t1: tgt, wh: [P.w, P.h], soft: trailCam });
}
function flyTo(meshes) {
  if (!meshes.length) return;
  const b = new THREE.Box3(); meshes.forEach((m) => b.expandByObject(m));
  const c = b.getCenter(new THREE.Vector3()); const sz = b.getSize(new THREE.Vector3()); const r = camFit(Math.max(0.3, Math.hypot(sz.x, sz.z)), Math.max(0.3, sz.y)) - 0.5;
  const dir = camera.position.clone().sub(controls.target).normalize(); stopFollow(); trailEnd(); dirPause();
  Object.assign(camAnim, { t: 0, p0: camera.position.clone(), t0: controls.target.clone(), p1: c.clone().addScaledVector(dir, r + 0.5), t1: c, wh: null, soft: false });
}

// ---------------- prices & BOM ----------------
// cost cuts: switched on/off in the Cost tab, remembered on this device
const CUT = Object.fromEntries(CUTS.map((c) => [c.id, c]));
let cutsOn = new Set(JSON.parse(localStorage.getItem('cuts') || '[]').filter((id) => CUT[id]));
for (const c of CUTS) for (const a of c.add || []) PART[a.id] = { ...a, cut: c.id };
function cutOver(p, set) { let o = null; for (const id of set) { const v = CUT[id].set?.[p.id]; if (v) o = { ...o, ...v }; } return o; }
// quantities depend on the grill count n and the fridge count F
function rawQty(p, n, F = W.nF, T = W.nT) {
  let q = p.qty; for (const k in p.qv || {}) if (VAR[k] in p.qv[k]) q = p.qv[k][VAR[k]];
  return typeof q === 'function' ? q(n, F, T) : p.per === 'G' ? q * n : p.per === 'F' ? q * F : p.per === 'T' ? q * T : p.per === 'L' ? q * Math.min(W.nL, n) : q;
}
// a part tagged v: 'key:value' exists only in that version of its module ('key:a|b' = in either of these)
const partOn = (p) => { if (!p.v) return true; const [k, v] = p.v.split(':'); return v.split('|').includes(VAR[k]); };
// run fn as if one version were picked, without rebuilding anything (for the price of each option)
function withVar(k, v, fn) { const o = VAR[k]; VAR[k] = v; try { return fn(); } finally { VAR[k] = o; } }
function qtyOf(p, n, set = cutsOn, F = W.nF, T = W.nT) { const o = cutOver(p, set); if (o && 'qty' in o) return typeof o.qty === 'function' ? o.qty(n, F, T) : o.qty; return rawQty(p, n, F, T); }
function rawPrice(p) { const s = SOURCES[p.id]; return (p.unit === 'm' ? s?.per_m ?? s?.unit_usd : s?.unit_usd) ?? p.usd; }
function unitPrice(p, set = cutsOn) { return cutOver(p, set)?.usd ?? rawPrice(p); }
function bomParts(set = cutsOn) { const out = PARTS.filter(partOn); for (const id of set) for (const a of CUT[id].add || []) out.push(PART[a.id]); return out; }
function bomTotals(n, set = cutsOn, F = W.nF, T = W.nT) {
  let total = 0; const groups = {};
  for (const p of bomParts(set)) {
    if (p.consumable) continue; const v = unitPrice(p, set) * qtyOf(p, n, set, F, T);
    total += v; groups[p.group] = (groups[p.group] || 0) + v;
  }
  return { total, groups };
}
// machine weight from each part's kg (parts.js; '~' marks an estimate, per-metre parts store kg per metre)
function bomWeight(n, set = cutsOn, F = W.nF, T = W.nT) {
  let kg = 0; const groups = {};
  for (const p of bomParts(set)) {
    if (p.consumable || p.kg == null) continue; const v = p.kg * qtyOf(p, n, set, F, T);
    kg += v; groups[p.group] = (groups[p.group] || 0) + v;
  }
  return { kg, groups };
}
// what it carries while running: water, charcoal in the drawers and pre-burn, ash, and loaded skewers (~0.32 kg each)
function liveLoad() {
  if (!S) return { water: 0, fuel: 0, ash: 0, food: 0, n: 0, kg: 0 };
  const fuel = S.mods.reduce((a, m) => a + m.fuel + m.pre.kg, 0), ash = S.mods.reduce((a, m) => a + m.ash, 0);
  const n = inFridge().length + S.slots.filter((s) => s.sk).length + S.passSlots.filter((p) => p.sk).length + (S.post?.ib || []).filter((x) => x.sk).length;
  const food = n * 0.32, water = S.water;
  return { water, fuel, ash, food, n, kg: water + fuel + ash + food };
}
const fmtKg = (v) => '~' + Math.round(v).toLocaleString('en-US') + ' kg';
const fmtM = (v) => v.toFixed(2);
// what one more module adds to the whole line (cameras and power supplies come one per two grills, so average over two)
const extraGrill = (n) => (bomTotals(n + 2).total - bomTotals(n).total) / 2;
const extraFridge = (n) => bomTotals(n, cutsOn, W.nF + 1).total - bomTotals(n).total;
// the toppings add-on: its own parts plus its share of the gantry, cameras, link plates and feet
const addonCost = (n) => bomTotals(n, cutsOn, W.nF, 1).total - bomTotals(n, cutsOn, W.nF, 0).total;
// what one cut saves on its own, with the other switches as they are now
function cutSaving(c, n) {
  const base = new Set(cutsOn); base.delete(c.id); (c.ex || []).forEach((x) => base.delete(x));
  const withC = new Set(base); withC.add(c.id);
  return bomTotals(n, base).total - bomTotals(n, withC).total;
}
function setCut(id, on) {
  ownLine();
  if (on) { cutsOn.add(id); (CUT[id].ex || []).forEach((x) => cutsOn.delete(x)); } else cutsOn.delete(id);
  cutsChanged();
}
function cutsChanged(save = true) {
  if (save) localStorage.setItem('cuts', JSON.stringify([...cutsOn]));
  applyCuts3D(); renderBOM(); costChip();
  if (selected) showPart(selected); else if (selSkewer) renderSkewer();
}
// parts a cut takes out of the build disappear from the 3D model too
const CUT_PARTS = new Set(CUTS.flatMap((c) => c.hide || []));
let cutHidden = new Set();
function applyCuts3D() {
  cutHidden = new Set(); for (const id of cutsOn) (CUT[id].hide || []).forEach((p) => cutHidden.add(p));
  W.root.traverse((o) => { if (o.isMesh && CUT_PARTS.has(o.userData.part)) o.visible = !cutHidden.has(o.userData.part); });
  // one shared turning motor: only the first skewer place on each grill keeps its motor
  const shared = cutsOn.has('shared_rotation');
  W.grills.forEach((g) => g.userData.slots.forEach((sl, si) => sl.car.traverse((o) => { if (o.isMesh && o.userData.part === 'g_rot_motor') o.visible = !shared || si === 0; })));
  W.batch.refresh(hiPart);
}
function specChip() {
  const z = W.size, kg = bomWeight(W.nG).kg, b = $('#specChip');
  b.innerHTML = `<span class="v"><span class="l">Weight</span><b>${fmtKg(kg)}</b></span><span class="v"><span class="l">Size L × D × H</span><b>${fmtM(z.L)} × ${fmtM(z.D)} × ${fmtM(z.H)} m</b></span>`;
  b.title = `This line weighs about ${Math.round(kg)} kg empty (sum of every part, some estimated). It takes ${fmtM(z.L)} m × ${fmtM(z.D)} m of floor and stands ${fmtM(z.H)} m tall to the top of the exhaust collar. Tap for the breakdown.`;
}
function costChip() {
  specChip();
  const n = W.nG, t = bomTotals(n).total, full = bomTotals(n, new Set()).total, k = cutsOn.size;
  const b = $('#costChip');
  b.innerHTML = `<span class="v"><span class="l">Build cost</span><b>${fmt(t)}</b></span>${k ? `<span class="cuts">−${fmt(full - t)}</span>` : ''}`; b.classList.toggle('cut', !!k);
  b.title = k ? `Parts for this line with ${k} cost cut${k > 1 ? 's' : ''} on (${fmt(full)} without). Tap to see the cuts.` : 'Parts for this line, before any cost cuts. Tap to see where to save.';
}
function renderBOM() {
  const n = W.nG, t = bomTotals(n), full = bomTotals(n, new Set()).total, saved = full - t.total;
  const F = W.nF;
  let h = `<h2>Build cost</h2><div class="muted">What the parts for this line cost, not a selling price. ${n} grill modules (${4 * n} skewers on the fire), ${F} fridge module${F > 1 ? 's' : ''} (${2 * DIM.rack.n * F} raw skewers)${W.nT ? ', toppings module' : ''}, ${lineLength(n, F, W.nT).toFixed(2)} m long. Prototype quantities, no labour.</div>`;
  h += `<div class="sum"><div class="big">${fmt(t.total)}</div>${saved > 0.5 ? `<div class="was"><s>${fmt(full)}</s> <b>−${fmt(saved)}</b> with ${cutsOn.size} cut${cutsOn.size > 1 ? 's' : ''}</div>` : '<div class="was">No cost cuts on</div>'}</div>`;
  h += `<div class="kv sumkv"><div>With 30% reserve</div><div class="n">${fmt(t.total * 1.3)}</div><div>Each extra grill module</div><div class="n">${fmt(extraGrill(n))}</div><div>Each extra fridge module</div><div class="n">${fmt(extraFridge(n))}</div><div>Toppings module${W.nT ? '' : ' (not fitted)'}</div><div class="n">${W.nT ? '' : '+'}${fmt(addonCost(n))}</div></div>`;
  h += `<p class="muted">The reserve covers shipping, scrap and surprises. Not included: engineering, assembly, certification, fuel.</p>`;
  { const z = W.size, wt = bomWeight(n), ll = liveLoad(), area = z.L * z.D;
    h += `<h3 id="sizeW">Size &amp; weight</h3><div class="kv sumkv"><div>Length × depth × height</div><div class="n">${fmtM(z.L)} × ${fmtM(z.D)} × ${fmtM(z.H)} m</div>
      <div>Floor space</div><div class="n">${area.toFixed(1)} m²</div><div>Machine, empty</div><div class="n">${fmtKg(wt.kg)}</div>
      <div>Running now (+${Math.round(ll.water)} L water, ${Math.round(ll.fuel)} kg charcoal, ${ll.n} skewers)</div><div class="n">${fmtKg(wt.kg + ll.kg)}</div>
      <div>Floor load, running</div><div class="n">~${Math.round((wt.kg + ll.kg) / area)} kg/m²</div></div>`;
    h += `<p class="muted">Measured on the 3D model: the height is to the top of the exhaust collar on the hood (the hood itself ends at ${fmtM(DIM.hoodY + 0.26)} m). The restaurant's own duct and fan connect there and are not part of the machine, its size, weight or cost. The weight adds up every part in this build, many of them estimated (~ in the part's details), and changes with the line size, fridges, add-on, versions and cost cuts.</p>`;
    h += '<table class="bom wt"><tr><th>Weight by group</th><th class="n">kg</th></tr>' + Object.entries(GROUPS).filter(([g]) => wt.groups[g] > 0.5).map(([g, title]) => `<tr><td>${title}</td><td class="n">${Math.round(wt.groups[g])}</td></tr>`).join('') + '</table>'; }
  h += `<h3>Ways to cut the cost</h3><p class="muted" style="margin-top:0">Switch one on to take it out of the build and see what it costs you.</p><div class="cuts">`;
  for (const c of CUTS) {
    const on = cutsOn.has(c.id), sv = cutSaving(c, n);
    h += `<label class="cut${on ? ' on' : ''}"><input type="checkbox" data-cut="${c.id}" ${on ? 'checked' : ''}><span class="sw"></span>
      <span class="ct"><span class="top"><b>${esc(c.title)}</b><span class="save">−${fmt(sv)}</span></span>
      <span class="chg">${esc(c.change)}</span><span class="lose"><b>You lose:</b> ${esc(c.lose)}</span></span></label>`;
  }
  h += `</div><div class="row"><button id="cutAll" class="small">Turn all on</button><button id="cutNone" class="small">Turn all off</button></div>`;
  const unsure = bomParts().filter((p) => !p.cut && SOURCES[p.id]?.chk?.v !== 'ok' && SOURCES[p.id]?.chk?.v !== 'fab' && qtyOf(p, n) > 0);
  h += `<h3>Parts</h3><p class="muted" style="margin-top:0"><span class="badge custom">custom</span> made to our drawings · <span class="badge shelf">shop</span> bought ready · <span class="unsure">⚠</span> not confirmed we can get it${unsure.length ? ` (<b>${unsure.length}</b> in this line)` : ''} · tap a row to see the part.</p>`;
  h += '<table class="bom"><tr><th></th><th>Part</th><th class="n">Qty</th><th class="n">Total</th></tr>';
  const parts = bomParts();
  for (const [g, title] of Object.entries(GROUPS)) {
    const ps = parts.filter((p) => p.group === g && !(p.per === 'T' && !W.nT) && !(p.per === 'L' && !W.nL)); if (!ps.length) continue;
    h += `<tr class="grp"><td colspan="3">${title}</td><td class="n">${t.groups[g] ? fmt(t.groups[g]) : ''}</td></tr>`;
    for (const p of ps) {
      const q = qtyOf(p, n), u = unitPrice(p), q0 = rawQty(p, n), u0 = rawPrice(p);
      const changed = !p.cut && (q !== q0 || u !== u0), gone = q === 0;
      const qf = (x) => p.consumable ? '—' : p.unit === 'm' ? x.toFixed(1) + ' m' : x;
      const badge = p.cut ? '<span class="badge cutb">cut</span>' : p.custom ? '<span class="badge custom">custom</span>' : p.consumable ? '<span class="badge cons">fuel</span>' : '<span class="badge shelf">shop</span>';
      const tot = p.consumable ? fmt2(u) + '/kg' : gone ? '<span class="muted">removed</span>' : fmt(u * q);
      h += `<tr class="part${changed ? ' chg' : ''}${gone ? ' gone' : ''}" data-id="${p.id}"><td class="b">${badge}</td><td>${esc(p.name)}${!p.cut && !['ok', 'fab'].includes(SOURCES[p.id]?.chk?.v) ? '<span class="unsure" title="Not confirmed we can get it">⚠</span>' : ''}${changed && !gone ? `<span class="was">was ${fmt(u0 * q0)}</span>` : ''}</td><td class="n">${gone ? '0' : qf(q)}</td><td class="n">${tot}</td></tr>`;
    }
  }
  h += '</table>';
  const el = $('#tab-bom'), top = el.scrollTop; el.innerHTML = h; el.scrollTop = top;
  el.querySelectorAll('tr.part').forEach((tr) => tr.onclick = () => { selectPart(tr.dataset.id, true); });
  el.querySelectorAll('input[data-cut]').forEach((i) => i.onchange = () => setCut(i.dataset.cut, i.checked));
  $('#cutAll').onclick = () => { ownLine(); cutsOn = new Set(); for (const c of CUTS) if (!c.ex?.some((x) => cutsOn.has(x))) cutsOn.add(c.id); cutsChanged(); };
  $('#cutNone').onclick = () => { ownLine(); cutsOn = new Set(); cutsChanged(); };
}

// ---------------- panels ----------------
let curTab = 'try';
const MODE_OF = { try: 'run', order: 'run', status: 'run', info: 'parts', versions: 'build', bom: 'build', profiles: 'recipes' };
const lastTab = { run: 'try', parts: 'info', build: 'versions', recipes: 'profiles' };
function tab(name) {
  curTab = name; const mode = MODE_OF[name] || 'run'; lastTab[mode] = name;
  $('#panel').dataset.mode = mode;
  document.querySelectorAll('#modes button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  document.querySelectorAll('#tabs button[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.id === 'tab-' + name));
  if ($('#panel').classList.contains('min')) { $('#panel').classList.remove('min'); collapseBtn(); fitView(); }
  if (name === 'try') renderTry();
  if (name === 'order') renderOrderTab();
  if (name === 'status') renderStatus();
  if (name === 'profiles') renderProfiles();
  if (name === 'versions') renderVersions();
  if (name === 'info' && selSkewer) renderSkewer();
  $('#tab-' + name).scrollTop = 0;
  selUI();
}
document.querySelectorAll('#tabs button[data-tab]').forEach((b) => b.onclick = () => { backTab = null; tab(b.dataset.tab); });
// tapping the open mode again folds the sheet on phones
document.querySelectorAll('#modes button').forEach((b) => b.onclick = () => {
  const p = $('#panel');
  if (innerWidth <= 820 && b.dataset.mode === p.dataset.mode && !p.classList.contains('min')) return setPanelMin(true);
  backTab = null; tab(lastTab[b.dataset.mode]);
});
var panelDown = false;
$('#panel').addEventListener('pointerdown', () => { panelDown = true; });
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, () => { setTimeout(() => { panelDown = false; }, 80); });
function setPanelMin(m) { $('#panel').classList.toggle('min', m); if (m) { $('#panel').classList.remove('tall'); document.body.classList.remove('sheet-tall'); tallBtn(); } collapseBtn(); fitView(); }
// phone sheet: swipe its header up or down to step between folded, half and tall (tall = room to read)
function setSheetTall(t) { $('#panel').classList.toggle('tall', t); document.body.classList.toggle('sheet-tall', t); tallBtn(); fitView(); }
function tallBtn() { const t = $('#panel').classList.contains('tall'), x = t ? 'Make the panel smaller' : 'Make the panel taller'; $('#tallBtn').title = x; $('#tallBtn').setAttribute('aria-label', x); }
$('#tallBtn').onclick = () => setSheetTall(!$('#panel').classList.contains('tall'));
{
  let y0 = null, swiped = 0;
  for (const el of [$('#panel .grab'), $('#panel .phd'), $('#sel')]) {
    el.addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; }, { passive: true });
    el.addEventListener('touchend', (e) => {
      if (y0 == null || innerWidth > 820) return; const dy = e.changedTouches[0].clientY - y0; y0 = null;
      if (Math.abs(dy) < 28) return; swiped = performance.now();
      const p = $('#panel'), min = p.classList.contains('min'), tall = p.classList.contains('tall');
      if (dy < 0) { if (min) setPanelMin(false); else if (!tall) setSheetTall(true); } else if (tall) setSheetTall(false); else if (!min) setPanelMin(true);
    }, { passive: true });
    el.addEventListener('click', (e) => { if (performance.now() - swiped < 400) { e.stopPropagation(); e.preventDefault(); } }, true);
  }
}
function collapseBtn() { const min = $('#panel').classList.contains('min'), t = min ? 'Show the panel' : 'Hide the panel'; $('#collapse').title = t; $('#collapse').setAttribute('aria-label', t); }
$('#collapse').onclick = () => setPanelMin(!$('#panel').classList.contains('min'));
$('#panel .grab').onclick = () => setPanelMin(!$('#panel').classList.contains('min'));

// ---- selection strip ----
// Tapping a part or a skewer in the 3D does not change what the panel shows. The selection is pinned in a strip
// under the mode row (with live values for a skewer); "Details" opens the full card in Parts, and the same spot
// then offers "Back to ..." to return to the controls that were open.
var backTab = null, selKey = '';
var SEL_TAB = { try: 'Try it', order: 'Orders', status: 'Machine', versions: 'Line', bom: 'Cost', profiles: 'Recipes' };
var CHEV = '<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>';
function skLive(sk) {
  const P = PRODUCTS[sk.product], ph = sk.prof?.phases[sk.phase];
  const where = { mag: 'Waiting in the fridge', queued: `In the fridge · starts in ${mmss(Math.max(0, sk.startAt - S.t))}`, picking: 'The robot is picking it up', robot: 'In the robot fork',
    slot: spoilt(sk) ? `${spoilt(sk)} · grill ${sk.slot.m.i + 1} · to be thrown away` : sk.done ? `Done, waiting for the robot · grill ${sk.slot?.m.i + 1}` : ph ? `${ph.name[0].toUpperCase() + ph.name.slice(1)} · step ${sk.phase + 1} of ${sk.prof.phases.length} · ${mmss(Math.max(0, ph.min * 60 - sk.phaseT))} left` : `Cooking on grill ${sk.slot?.m.i + 1}`,
    pass: 'Ready on the pass', inbuf: 'Waiting at the toppings module', strip: 'Being pushed off into a tray', plated: 'In a tray, getting toppings', served: 'Handed out', discarded: 'Thrown away' }[sk.state] || sk.state;
  const hot = sk.prof && ['slot', 'pass', 'inbuf', 'robot'].includes(sk.state);
  return { sub: where, val: hot ? (P.target ? `${Math.round(sk.core)}°C` : `${Math.round(sk.brown * 100)}%`) : '', pct: hot ? clamp((P.target ? sk.core / P.target : sk.brown) * 100, 0, 100) : -1 };
}
function selClear() { selected = null; selSkewer = null; highlight(null); showWelcome(); }
function selDetails() { const m = $('#panel').dataset.mode; if (m !== 'parts') backTab = curTab; tab('info'); }
function selUI() {
  const el = $('#sel'), panel = $('#panel'); if (!el || !W) return;
  const inParts = panel.dataset.mode === 'parts', was = el.classList.contains('on');
  let key = '', title = '', sub = '', val = '', pct = -1;
  if (inParts) { if (backTab) key = 'back:' + backTab; }
  else if (selSkewer) { const sk = selSkewer, L = skLive(sk); key = 'sk:' + sk.id; title = `${PRODUCTS[sk.product].name} skewer`; ({ sub, val, pct } = L); }
  else if (selected) {
    const p = PART[selected], ps = PSEUDO[selected]; key = 'p:' + selected;
    if (p) {
      const on = partOn(p), q = on ? qtyOf(p, W.nG) : 0, u = unitPrice(p), qs = p.unit === 'm' ? `${q.toFixed(1)} m` : q === 1 ? '1 pc' : `${q} pcs`;
      title = p.name; sub = `${sitsIn(p)[0]} · ` + (p.consumable ? `${fmt2(u)} per kg` : `${qs} · ${fmt(u * q)}`);
    } else if (ps) { title = ps.name; sub = ps.role; } else key = '';
  }
  if (key !== selKey) {
    selKey = key;
    el.className = key ? 'on' + (key.startsWith('back:') ? ' back' : '') : '';
    if (!key) el.innerHTML = '';
    else if (key.startsWith('back:')) {
      el.innerHTML = `<button id="selBack">${CHEV}Back to ${SEL_TAB[backTab] || 'controls'}</button>`;
      $('#selBack').onclick = () => { const t = backTab; backTab = null; tab(t); };
    } else {
      el.innerHTML = `<button id="selMain" title="Open the full details"><i class="sd"></i><span class="stx"><b></b><span></span></span><span class="sv"></span><span class="sgo">Details${CHEV}</span></button><button id="selX" title="Clear the selection" aria-label="Clear the selection"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button><div class="sbar" hidden><i></i></div>`;
      $('#selMain').onclick = selDetails; $('#selX').onclick = selClear;
      void el.offsetWidth; el.classList.add('pop');
    }
  }
  if (key && !key.startsWith('back:')) {
    const set = (q, t) => { const n = el.querySelector(q); if (n.textContent !== t) n.textContent = t; };
    set('.stx b', title); set('.stx span', sub); set('.sv', val);
    const bar = el.querySelector('.sbar'); bar.hidden = pct < 0; if (pct >= 0) bar.firstChild.style.width = pct.toFixed(1) + '%';
  }
  // the strip changes the height of a folded sheet: keep the dock and the model clear of it
  if (was !== !!key && panel.classList.contains('min')) fitView();
}

function showWelcome() {
  selSkewer = null;
  const ctl = VAR.ctl === 'cabinet' ? '<li><b>Control</b><span>Cabinet at the far left: the computer, power and a 22.7 L water tank.</span></li>' : '';
  $('#tab-info').innerHTML = `<h2>Tap any part</h2>
  <p class="lead">Every part of the machine is clickable. You see what it does, what it is made of, how many this line has, what it costs and where to buy it, or where to have it made if it is a custom shape.</p>
  <p>Tap a <b>skewer</b> to see how far it has cooked and change its height or turning on the fly.</p>
  <p class="muted">You can tap parts from any tab: what you tapped shows in a dark strip at the top of this panel and the controls stay where they are. <b>Details</b> on the strip opens the full card here.</p>
  <h3>What you are looking at</h3>
  <ul class="legend">${ctl}
  <li><b>Fridges</b><span>Two sealed chambers each, meat and vegetables, with a rotating rack in each. More fridges, more stock.</span></li>
  <li><b>Grills</b><span>4 skewers each, every skewer on its own lift and motor, fuel and ash drawers at the front. Grills marked <b>flame</b> also burn wood pellets for open flame; set how many under Build → Line.</span></li>
  <li><b>Pass</b><span>Heated shelf where finished skewers wait, with a port for add-on modules.${VAR.ctl === 'none' ? ' The computer, power and 22.7 L water tank sit in its base, the screen on a post above.' : ''}</span></li>
  <li><b>Toppings</b><span>The robot lays each skewer in a cradle, the pieces slide into a paper tray, and the tray rides a belt under toppings, spices and sauces, every dose weighed.</span></li>
  <li><b>Overhead</b><span>The robot that moves the skewers, and the hood with cameras. Every module brings its own piece of both.</span></li></ul>`;
  selUI();
}

// ---------------- versions: two designs of some modules, switchable on the same line ----------------
function fridgeLabels() {
  const n = RACK_N[VAR.rack] * 2;
  [...$('#fridges').options].forEach((o) => { const f = +o.value; o.textContent = `${f} fridge${f > 1 ? 's' : ''} · ${n * f} raw`; });
  $('#fridges').title = `Fridge modules (${n} raw skewers each)`;
}
function setVersion(k, v) {
  ownLine();
  if (VAR[k] === v) return;
  VAR[k] = v; localStorage.setItem('versions2', JSON.stringify(VAR));
  if (selected && !partOn(PART[selected])) selected = null;
  build(W.nG, W.nF, W.nT); fridgeLabels(); renderVersions();
  const x = VERSIONS.find((y) => y.id === k);
  if (!x.needs || (x.needs === 'post' ? W.post : W.nL)) verCam(x.cam);
  log(`Version: ${x.title} → ${x.opts.find((o) => o.id === v).name}.`);
}
// one tap: every module to its new design, or every module back to its first design
const isAllVar = (to) => VERSIONS.every((x) => VAR[x.id] === to[x.id]);
function setAllVersions(to) {
  ownLine();
  if (isAllVar(to)) return;
  Object.assign(VAR, to); localStorage.setItem('versions2', JSON.stringify(VAR));
  if (selected && !partOn(PART[selected])) selected = null;
  build(W.nG, W.nF, W.nT); fridgeLabels(); renderVersions(); // build() keeps the camera where it is
  log(to === VAR_FIRST ? 'Versions: every module back to its first design.' : 'Versions: every module on its new design.');
}
// the camera for a design question; the flame close-up goes to the first flame grill, wherever it stands
function verCam(cam) {
  const fm = cam === 'flame' && S?.mods.find((m) => m.flameKit);
  setCam(cam, false, fm ? fm.i * DIM.wG : 0); if ($('#cam').querySelector(`option[value="${cam}"]`)) $('#cam').value = cam;
}
function renderVersions() {
  const n = W.nG, F = W.nF, noPost = !W.nT;
  const absent = (x) => (x.needs === 'post' && noPost) || (x.needs === 'flame' && !W.nL);
  const now = bomTotals(n).total;
  const total = (to) => { const o = { ...VAR }; Object.assign(VAR, to); try { return bomTotals(n).total; } finally { Object.assign(VAR, o); } };
  const tNew = total(VAR_DEFAULT), tFirst = total(VAR_FIRST), allNew = isAllVar(VAR_DEFAULT), allFirst = isAllVar(VAR_FIRST);
  const dd = tNew - tFirst, sgn = (d) => (d < 0 ? '−' : '+') + fmt(Math.abs(d));
  let h = `<h3>Module designs</h3><p class="muted">${VERSIONS.length === 6 ? 'Six' : VERSIONS.length} parts of the machine have a new design and a first design. The new ones are on by default. Switch everything at once here, or one module at a time below, and see what it does to the build cost of this line (${n} grills, ${F} fridge${F > 1 ? 's' : ''}).</p>
  <div class="vall">
    <button class="${allNew ? 'on' : ''}" data-all="new"><b>All new designs</b><span>${fmt(tNew)}</span><small>the default</small></button>
    <button class="${allFirst ? 'on' : ''}" data-all="first"><b>All first designs</b><span>${fmt(tFirst)}</span><small>${dd >= 0 ? `${fmt(dd)} cheaper` : `${fmt(-dd)} more`}, how it was before</small></button>
  </div>${allNew || allFirst ? '' : `<div class="vtot"><span>Your own mix</span><b>${fmt(now)}</b><small>${sgn(now - tNew)} vs all new · ${sgn(now - tFirst)} vs all first designs</small></div>`}`;
  for (const x of VERSIONS) {
    const T = x.needs === 'post' && noPost ? 1 : W.nT, L = x.needs === 'flame' && !W.nL ? 1 : undefined;
    const cost = (id) => withVar(x.id, id, () => { const o = W.nL; if (L) W.nL = L; try { return bomTotals(n, cutsOn, F, T).total; } finally { W.nL = o; } });
    const def = x.opts.find((o) => o.id === VAR_DEFAULT[x.id]), base = cost(def.id), cur = x.opts.find((o) => o.id === VAR[x.id]); let btn = '';
    h += `<div class="ver" data-v="${x.id}"><h3>${esc(x.title)}</h3><p class="q">${esc(x.q)}</p><div class="vseg">`;
    for (const o of x.opts) {
      const d = cost(o.id) - base, on = o.id === VAR[x.id];
      h += `<button class="${on ? 'on' : ''}" data-k="${x.id}" data-o="${o.id}"><b>${esc(o.name)}</b><small>${o === def ? 'new · default' : `${o.tag === 'optional' ? 'optional' : 'first design'} · ${Math.round(d) ? sgn(d) : 'same cost'}`}</small></button>`;
    }
    h += `</div><div class="vbody"><p>${esc(cur.how)}</p><p class="good"><b>Better:</b> ${esc(cur.good)}</p><p class="bad"><b>Worse:</b> ${esc(cur.bad)}</p>`;
    if (x.id === 'rack') {
      const fr = (k) => `${k} fridge${k > 1 ? 's' : ''}`;
      h += `<p class="vnote">This line: <b>${2 * RACK_N[VAR.rack] * F}</b> raw skewers in ${fr(F)}.`;
      if (VAR.rack === 'snake' && F > 1) {
        // one fridge fewer: what it still holds, against the big loop with the fridges you have now
        const Fs = F - 1, save = bomTotals(n, cutsOn, F).total - bomTotals(n, cutsOn, Fs).total;
        h += ` With <b>${fr(Fs)}</b> it would still hold ${2 * RACK_N.snake * Fs} (the big loop holds ${2 * RACK_N.loop * F} in ${fr(F)}), for <b>${fmt(save)}</b> less and a line ${(lineLength(n, F, W.nT) - lineLength(n, Fs, W.nT)).toFixed(2)} m shorter.</p>`;
        btn += `<button class="small" id="vFewer" data-f="${Fs}">Use ${fr(Fs)}</button>`;
      } else h += '</p>';
    }
    if (x.id === 'ctl') h += `<p class="vnote">Line length: <b>${lineLength(n, F, W.nT).toFixed(2)} m</b> (${withVar('ctl', VAR.ctl === 'none' ? 'cabinet' : 'none', () => lineLength(n, F, W.nT)).toFixed(2)} m ${VAR.ctl === 'none' ? 'with' : 'without'} the cabinet).</p>`;
    if (x.needs === 'post' && noPost) h += `<p class="vnote">Only matters with the toppings add-on (prices above include it). <button class="small" id="vAddon">Fit the toppings add-on</button></p>`;
    if (x.needs === 'flame' && !W.nL) h += `<p class="vnote">Only matters on a flame grill, and this line has none (Build → Line → Flame grills). Prices above are for one.</p>`;
    if (x.id === 'spread' && W.nL) h += `<p class="vnote">To compare, tap <b>Veg on flame</b> (Run → Try it) once with each, and look where the flame stands under the skewers.</p>`;
    h += `<div class="vbtns">${!absent(x) ? `<button class="small" data-cam="${x.cam}">Show me</button>` : ''}${x.id === 'water' ? `<button class="small" id="vCut">Try: power cut</button>` : ''}${btn}</div></div></div>`;
  }
  $('#verBody').innerHTML = h;
  $('#verBody').querySelectorAll('.vseg button').forEach((b) => b.onclick = () => setVersion(b.dataset.k, b.dataset.o));
  $('#verBody').querySelectorAll('[data-all]').forEach((b) => b.onclick = () => setAllVersions(b.dataset.all === 'new' ? VAR_DEFAULT : VAR_FIRST));
  $('#verBody').querySelectorAll('[data-cam]').forEach((b) => b.onclick = () => verCam(b.dataset.cam));
  const vc = $('#vCut'); if (vc) vc.onclick = () => { setCam('water'); powerCut(); if (!running) $('#play').click(); };
  const vf = $('#vFewer'); if (vf) vf.onclick = () => { ownLine(); selected = null; $('#fridges').value = vf.dataset.f; build(W.nG, +vf.dataset.f, W.nT); renderVersions(); setCam('fridge'); };
  const va = $('#vAddon'); if (va) va.onclick = () => { ownLine(); selected = null; localStorage.setItem('addon', '1'); $('#addon').value = '1'; build(W.nG, W.nF, 1); renderVersions(); setCam('post'); };
}

// ---------------- part details panel ----------------
// Same places for every part, so the eye learns where to look: what it is, what it costs, size, material, where it
// sits, which version, then where to buy it.
const SITS = {
  grill: ['Grill module', 'the body', 'grill'], slot: ['Grill module', 'skewer slots, at the top', 'grill'],
  coal: ['Grill module', 'coal unit, lower half', 'coal'], ash: ['Grill module', 'ash drawer, at the bottom', 'coal'],
  elec: ['Grill module', 'its electronics', 'grill'], robot: ['Robot', 'runs along the top of the whole line', 'robot'],
  magazine: ['Fridge module', 'raw skewers, chilled', 'fridge'], pass: ['Pass', 'after the last grill', 'pass'],
  hood: ['Hood', 'above the grills', 'grill'], post: ['Toppings add-on', 'after the pass', 'post'],
  skewer: ['Whole line', 'goes through every module', 'all'],
  flame: ['Flame grills', 'in the fuel drawer, the pellet side', 'coal'],
};
const SITS_ID = {
  s_doors: ['Grill modules', 'front glass, one panel each', 'grill'], s_link: ['Every module', 'at each joint', 'all'],
  s_feet: ['Every module', 'underneath', 'all'], s_estop2: ['Fridge module', 'at the end of the line', 'fridge'],
  s_thermal_cam: ['Hood', 'looking down at the grills', 'grill'], s_color_cam: ['Hood', 'looking down at the grills', 'grill'],
  g_mist: ['Grill module', 'over the coal bed', 'coal'], g_drench: ['Grill module', 'over the coal bed', 'coal'],
  g_drench_bypass: ['Grill module', 'pipe to the coal bed', 'coal'], s_fuel: ['Grill modules', 'in the fuel drawers', 'coal'],
  s_pellets: ['Flame grills', 'pellet side of the fuel drawer', 'coal'], g_flame_gate: ['Flame grills', 'back of the fuel drawer, into the fuel lift', 'coal'], g_thrower_flap: ['Flame grills', 'in the head of the fuel lift', 'flame'], g_thrower_chute: ['Flame grills', 'from the lift head over the back wall', 'flame'], g_thrower_disc: ['Flame grills', 'just above the back baffle, between the middle skewers', 'flame'], g_thrower_motor: ['Flame grills', 'above the paddle, in its heat hood', 'flame'],
};
function sitsIn(p) {
  if (SITS_ID[p.id]) return SITS_ID[p.id];
  const cab = VAR.ctl === 'cabinet';
  if (p.group === 'control') return cab ? ['Control cabinet', 'at the start of the line', 'control'] : ['Pass', 'electronics bay under the shelf', 'control'];
  if (p.group === 'water') return cab ? ['Control cabinet', 'water bay, bottom front', 'water'] : ['Pass', 'water bay underneath', 'water'];
  return SITS[p.group] || [GROUPS[p.group] || '—', '', ''];
}
// the version a part belongs to (v: only in that version) or whose count changes with a version (qv)
function versionOf(p) {
  const [k, v] = p.v ? p.v.split(':') : [Object.keys(p.qv || {})[0] || (p.id === 's_skewers' ? 'rack' : '')];
  const V = VERSIONS.find((x) => x.id === k); if (!V) return null;
  const cur = V.opts.find((o) => o.id === VAR[k]);
  if (v) { const ids = v.split('|'), on = ids.includes(VAR[k]), o = on ? cur : V.opts.find((x) => x.id === ids[0]); return { k, name: `${V.title}: ${o.name}`, note: on ? (ids.length > 1 ? 'in every version with a pressure tank' : 'only in this version') : `only in this version — the line now uses ${cur.name}`, off: !on }; }
  return { k, name: V.title, note: `how many depends on this version (now: ${cur.name})` };
}
const PER = { G: ['grill module', 'grill modules', () => W.nG], F: ['fridge module', 'fridge modules', () => W.nF], T: ['toppings add-on', 'toppings add-ons', () => W.nT], L: ['flame grill', 'flame grills', () => W.nL] };
const plural = (c, one, many) => `${c} ${c === 1 ? one : many}`;
// why the line has this many: "4 per grill module × 4 grill modules"
function qtyWhy(p, q) {
  if (cutOver(p, cutsOn)?.qty !== undefined) return 'count set by a cost cut';
  let b = p.qty; for (const k in p.qv || {}) if (VAR[k] in p.qv[k]) b = p.qv[k][VAR[k]];
  if (p.unit === 'm') return `measured along this line (${plural(W.nG, 'grill', 'grills')}, ${plural(W.nF, 'fridge', 'fridges')})`;
  const per = PER[p.per];
  if (per && typeof b === 'number') return `${b} per ${per[0]} × ${plural(per[2](), per[0], per[1])}`;
  if (typeof b === 'function') return `grows with the line: ${plural(W.nG, 'grill', 'grills')}, ${plural(W.nF, 'fridge', 'fridges')}`;
  return q === 1 ? 'one for the whole line' : `${q} for the whole line`;
}
const kgTxt = (kg) => (kg < 1 ? `${Math.round(kg * 1000)} g` : `${+kg.toFixed(1)} kg`);
// "StepperOnline – Nema 17 …" → store, product
function storeOf(label) { const i = label.indexOf(' – '); return i > 0 ? [label.slice(0, i), label.slice(i + 3)] : [label, '']; }
const extA = (url, cls, body) => `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener">${body}</a>`;

function buyBlock(p) {
  const s = SOURCES[p.id] || {};
  let buy = (s.buy || []).map((b) => { const [st, l] = storeOf(b.label), lb = l.replace(/^search: /, 'Search: '); return extA(b.url, 'buyb', `<span class="st">${esc(st)}</span><span class="pr${/^\$/.test(b.price || '') ? '' : ' na'}">${esc(b.price || 'see page')}</span><span class="lb">${esc(lb)}</span>`); });
  if (!buy.length && !p.custom && p.search) buy = [
    extA(`https://www.aliexpress.com/w/wholesale-${encodeURIComponent(p.search.replace(/ /g, '-'))}.html`, 'buyb', `<span class="st">AliExpress</span><span class="pr na">search</span><span class="lb">${esc(p.search)}</span>`),
    extA(`https://www.amazon.com/s?k=${encodeURIComponent(p.search)}`, 'buyb', `<span class="st">Amazon</span><span class="pr na">search</span><span class="lb">${esc(p.search)}</span>`)];
  let fab = [];
  if (p.custom) {
    fab = (s.fab || []).map((f) => extA(f.url, 'buyb fab', `<span class="st">${esc(f.service)}</span><span class="pr">${esc(f.est_usd || 'quote')}</span><span class="lb">${esc(f.process || '')}${f.lead ? ` · <b>${esc(f.lead)}</b>` : ''}</span>`));
    if (!fab.length) fab = [['SendCutSend', 'https://sendcutsend.com'], ['Xometry', 'https://www.xometry.com'], ['JLCCNC', 'https://jlccnc.com']].map(([n, u]) => extA(u, 'buyb fab', `<span class="st">${n}</span><span class="pr na">quote</span><span class="lb">laser cut + bend from a DXF drawing</span>`));
  }
  const sec = (title, list) => `<h3>${title} <span class="cnt">${list.length}</span></h3><div class="buys">${list.join('')}</div>`;
  let h = '';
  if (fab.length) h += sec('Made to order — where', fab);
  if (buy.length) h += sec(p.custom ? 'Ready-made or parts — where to buy' : 'Where to buy', buy);
  if (p.custom && !(s.fab || []).length) h += '<p class="muted">Or any local laser-cut and sheet-metal shop.</p>';
  if (s.alt || s.basis) h += '<h3>Notes</h3>' + (s.alt ? `<p class="note"><b>Alternative:</b> ${esc(s.alt)}</p>` : '') + (s.basis ? `<p class="muted">Price basis: ${esc(s.basis)}</p>` : '');
  return h;
}

function showPart(id) {
  selSkewer = null;
  const p = PART[id];
  if (!p) {
    const ps = PSEUDO[id]; if (!ps) return;
    $('#tab-info').innerHTML = `<h2>${esc(ps.name)}</h2><p>${esc(ps.role)}</p>` + (ps.link ? `<button id="go">Show the part: ${esc(PART[ps.link].name)}</button>` : '') + statusSnippet(id);
    if (ps.link) $('#go').onclick = () => selectPart(ps.link, true);
    selUI();
    return;
  }
  const n = W.nG, on = partOn(p), q = on ? qtyOf(p, n) : 0, u = unitPrice(p);
  const [mod, spot, cam] = sitsIn(p), ver = versionOf(p);
  const kind = p.custom ? ['custom', 'Made to order'] : p.consumable ? ['cons', 'Consumable'] : ['shelf', 'Off the shelf'];
  let h = `<div class="pchips"><span class="badge ${kind[0]}">${kind[1]}</span><span class="pchip">${esc(mod)}</span>${ver && p.v ? `<span class="pchip pver">${esc(ver.name)}</span>` : ''}</div>`;
  h += `<h2 class="pname">${esc(p.name)}</h2><p class="prole">${esc(p.role)}</p>`;

  // price: line total, unit price, and why the line has this many
  const each = p.unit === 'm' ? 'per metre' : p.consumable ? 'per kg' : 'each';
  const qs = p.unit === 'm' ? `${q.toFixed(1)} m` : q === 1 ? '1 pc' : `${q} pcs`;
  h += '<div class="pcard">';
  if (p.consumable) h += `<div><div class="pl">Price</div><div class="pt">${fmt2(u)}<small> per kg</small></div></div><div class="pq">Running cost, bought as you go — not part of the build price.</div>`;
  else h += `<div><div class="pl">In this line</div><div class="pt">${fmt(u * q)}</div></div><div class="pu"><div class="pl">Unit price</div><div class="pv">${fmt2(u)}<small> ${each}</small></div></div><div class="pq"><b>${qs}</b> · ${esc(q ? qtyWhy(p, q) : on ? 'not needed in this line' : 'not in the version shown')}</div>`;
  h += '</div>';
  const cutBy = p.cut ? CUT[p.cut] : CUTS.find((c) => cutsOn.has(c.id) && c.set?.[p.id]);
  if (cutBy) h += `<p class="cutnote">${p.cut ? 'Added' : q === 0 ? 'Taken out of the build' : 'Changed'} by the cost cut <b>${esc(cutBy.title)}</b>.${!p.cut ? ` Without it: ${fmt(rawPrice(p) * rawQty(p, n))}.` : ''} <a href="#" id="toCuts">See cost cuts</a></p>`;

  // fixed facts: size + weight side by side, then material, where it sits, version
  const tot = p.kg != null && q > 0 && (q !== 1 || p.unit === 'm') ? `${kgTxt(p.kg * q)} for ${p.unit === 'm' ? q.toFixed(1) + ' m' : q === 2 ? 'both' : 'all ' + q}` : '';
  h += '<div class="facts">';
  h += `<div class="fact"><span>Size</span><b>${esc(p.dims || '—')}</b></div>`;
  h += `<div class="fact"><span>Weight</span><b>${p.kg != null ? kgTxt(p.kg) + (p.unit === 'm' ? ' per metre' : q > 1 ? ' each' : '') : '—'}</b>${tot ? `<i>${tot}</i>` : ''}</div>`;
  { const mn = SOURCES[p.id]?.chk?.mat; h += `<div class="fact w${mn ? ' matw' : ''}"><span>Material</span><b>${esc(p.material || '—')}</b>${mn ? `<i>⚠ ${esc(mn)}</i>` : ''}</div>`; }
  { const s = SOURCES[p.id] || {}, c = s.chk;
    // can we really get it: checked against a live listing or a named fab service, or flagged as unconfirmed
    const AV = { ok: ['ok', '✓ Bought ready — listing checked'], fab: ['fab', '✓ Made to order — a service that makes it checked'], check: ['bad', '⚠ Not confirmed yet'] };
    const a = c ? AV[c.v] || AV.check : ['bad', '⚠ Not checked yet'];
    h += `<div class="fact w avail ${a[0]}"><span>Can we get it?</span><b>${a[1]}</b><i>${esc(c?.why || 'Nobody has confirmed yet that this can be bought or made as specified.')}${c?.date ? ` <span class="dt">Checked ${esc(c.date)}.</span>` : ''}</i></div>`;
    h += `<div class="fact w txt"><span>How it goes in</span><b>${esc(s.fit || 'Not worked out yet.')}</b></div>`; }
  h += `<div class="fact w"><span>Sits in</span><b>${esc(mod)}</b>${spot ? `<i>${esc(spot)}</i>` : ''}${cam && cam !== 'all' ? `<a href="#" id="toMod">Show</a>` : ''}</div>`;
  if (ver) h += `<div class="fact w${ver.off ? ' off' : ''}"><span>Version</span><b>${esc(ver.name)}</b><i>${esc(ver.note)}</i><a href="#" id="toVer">Versions</a></div>`;
  h += '</div>';
  h += `<div class="row pact"><button id="fly">Zoom to it</button><button id="clr">Clear</button></div>`;
  h += buyBlock(p);
  $('#tab-info').innerHTML = h;
  $('#tab-info').scrollTop = 0;
  $('#fly').onclick = () => flyTo(partMeshes(id));
  if ($('#toCuts')) $('#toCuts').onclick = (e) => { e.preventDefault(); tab('bom'); $('#tab-bom h3')?.scrollIntoView({ block: 'start' }); };
  if ($('#toMod')) $('#toMod').onclick = (e) => { e.preventDefault(); setCam(cam); };
  if ($('#toVer')) $('#toVer').onclick = (e) => { e.preventDefault(); tab('versions'); };
  $('#clr').onclick = () => { selected = null; highlight(null); showWelcome(); };
  selUI();
}
function statusSnippet(id) {
  if (id === 'coal_bed' || id === 'coal_pre') return '<p class="muted">Live values are in Run → Machine.</p>';
  return '';
}

function selectPart(id, fly) {
  selected = id; highlight(id); showPart(id);
  if (fly) { const ms = partMeshes(id); if (!xray && ms.length && !ms.some((m) => m.userData.skin)) { xray = true; $('#xray').classList.add('on'); applyXray(); } flyTo(ms); }
}

function showSkewer(sk) {
  selSkewer = sk; selected = null; highlight(null); renderSkewer(); $('#tab-info').scrollTop = 0; selUI();
}
// plain words for how a skewer turns, and for how hard the fire hits it at its height
const TURN_NAME = { continuous: 'Turning steadily', step: 'Turn and pause', oscillate: 'Rocking back and forth', hold: 'Not turning' };
const heatWord = (q) => (q < 0.45 ? 'Gentle' : q < 0.9 ? 'Medium' : q < 1.6 ? 'Strong' : 'Very strong');
const ordNo = (o) => '#' + String(o.id).replace(/^ord_0*/, '');
function renderSkewer() {
  const sk = selSkewer; if (!sk) return;
  const P = PRODUCTS[sk.product], G = sk.slot ? `grill ${sk.slot.m.i + 1}` : 'the grill';
  const rk = sk.cr ? ` (${sk.cr.r.name}, place ${sk.cr.i + 1})` : '';
  const where = { mag: 'Waiting in the fridge' + rk, queued: 'Still in the fridge, waiting for its turn' + rk, picking: 'The robot is picking it up', robot: 'In the robot fork', slot: spoilt(sk) ? `${spoilt(sk)}, on ${G}: staff throw it away` : sk.done ? `Done, waiting on ${G} for the robot` : `Cooking on ${G}, place ${sk.slot?.si + 1}`, pass: 'Ready on the pass', inbuf: 'Waiting at the toppings module', strip: 'Being pushed off into a tray', plated: 'In a tray, getting its toppings', served: 'Handed out', discarded: 'Thrown away' }[sk.state] || cap1(sk.state);
  let h = `<h2 class="pname">${esc(P.name)} skewer</h2><p class="prole">${where}.${sk.order ? ` Part of order ${ordNo(sk.order)}.` : ''}</p>`;
  if (sk.state === 'queued') h += `<p>Goes on the fire in <b>${mmss(sk.startAt - S.t)}</b>, timed so the whole order is ready together.</p>`;
  if (sk.prof && (sk.state === 'slot' || sk.state === 'pass' || sk.state === 'inbuf' || sk.state === 'robot')) {
    const ph = sk.prof.phases[sk.phase];
    const s = sk.slot;
    if (P.target) h += `<div class="skp"><span>Inside</span><b>about ${Math.round(sk.core)} °C</b><small>done at ${P.target} °C</small></div><div class="bar"><i style="width:${clamp(sk.core / P.target * 100, 0, 100)}%"></i></div>`;
    else h += `<div class="skp"><span>Browned</span><b>${Math.round(sk.brown * 100)}%</b><small>done by time and colour</small></div><div class="bar"><i style="width:${clamp(sk.brown * 100, 0, 100)}%"></i></div>`;
    h += `<div class="kv"><div>Step</div><div><b>${esc(cap1(ph.name))}</b> · ${sk.phase + 1} of ${sk.prof.phases.length}${cooking(sk) ? ` · ${mmss(ph.min * 60 - sk.phaseT)} left` : ''}</div>`;
    if (s) h += `<div>Height</div><div>${Math.round(s.h)} mm above the coals${s.flareT > 0 ? ' (lifted away from a flare-up)' : ''}</div><div>Turning</div><div>${(() => { const r = turning(sk, s); return `${TURN_NAME[r.mode] || esc(cap1(r.mode))}${r.mode === 'hold' || !r.rpm ? '' : ` · ${r.rpm} turns a minute`}${r.shared ? ' (same for the whole grill)' : ''}`; })()}</div><div>Heat on the food</div><div>${heatWord(heatQ(sk, s))} · coals at ${Math.round(s.m.T)} °C</div>`;
    h += `${P.target ? `<div>Browned</div><div>${Math.round(sk.brown * 100)}%</div>` : ''}<div>Time on the fire</div><div>${mmss(sk.t)} <span class="muted">(never longer than ${sk.prof.maxMin} min)</span></div></div>`;
    if (s && cooking(sk) && !s.m.out) {
      const curMode = sk.override?.mode ?? ph.mode;
      h += `<h3>Change this skewer now</h3>
      <label>Height above the coals: <b id="hv">${sk.override?.height ?? ph.height}</b> mm <span class="muted">· lower is hotter</span></label><input id="hs" aria-label="Height above the coals" type="range" min="${PH_LIM.height[0]}" max="250" step="5" value="${sk.override?.height ?? ph.height}">
      ${cutsOn.has('shared_rotation') && leadOn(s.m) !== sk ? `<p class="cutnote">Turning is shared by all 4 skewers on this grill, because the cost cut <b>One turning motor per grill</b> is on. The first skewer on the grill sets it.</p><div class="row">` : `<label>Turning speed: <b id="rv">${sk.override?.rpm ?? ph.rpm}</b> turns a minute${cutsOn.has('shared_rotation') ? ' <span class="muted">(sets the whole grill)</span>' : ''}</label><input id="rs" aria-label="Turning speed" type="range" min="0" max="10" step="0.5" value="${sk.override?.rpm ?? ph.rpm}">
      <div class="row"><select id="ms" aria-label="How it turns">${['continuous', 'step', 'oscillate', 'hold'].map((m) => `<option value="${m}" ${m === curMode ? 'selected' : ''}>${TURN_NAME[m]}</option>`).join('')}</select>`}
      <button id="rst">Back to the recipe</button><button id="fin">Take it off now</button></div>
      <p class="muted">Normally the recipe sets all of this (Recipes tab). Change it here only to try something on this one skewer.</p>`;
    }
  }
  h += `<div class="row"><button id="skp">About the skewer itself</button></div><p class="ids">${esc(sk.id)}${sk.order ? ' · ' + esc(sk.order.id) : ''}</p>`;
  $('#tab-info').innerHTML = h;
  $('#skp').onclick = () => selectPart('s_skewers');
  const hs = $('#hs');
  if (hs) {
    const ov = () => (sk.override ??= {});
    hs.oninput = () => { ov().height = +hs.value; $('#hv').textContent = hs.value; };
    if ($('#rs')) { $('#rs').oninput = () => { ov().rpm = +$('#rs').value; $('#rv').textContent = $('#rs').value; }; $('#ms').onchange = () => { ov().mode = $('#ms').value; }; }
    $('#rst').onclick = () => { sk.override = null; renderSkewer(); };
    $('#fin').onclick = () => {
      if (P.target && sk.core < P.target) return note(`<b>Not finished: ${sk.id} is still raw inside.</b> Its core is about ${Math.round(sk.core)} °C and ${pName(sk.product)} needs ${P.target} °C. It can come off once it gets there.`);
      sk.done = true; log(`${sk.id} finished early by operator.`);
    };
  }
}

// ---- order tab ----
const draft = { pork: 3, lamb: 0, chicken: 0, veg: 2 }, draftFlame = {};
const pName = (p) => PRODUCTS[p].name.toLowerCase();
function flameOrderHtml() {
  const always = PRODS.filter((p) => flameCfg(p).mode === 'always'), ask = PRODS.filter((p) => flameCfg(p).mode === 'order');
  if (!always.length && !ask.length) return '';
  let h = '<h3>Open flame</h3>';
  if (!W.nL) return h + '<p class="muted">This line has no flame grill, so everything cooks on the coals. Add one under <b>Build → Line</b>.</p>';
  h += `<p class="muted">${always.length ? `Always on the flame: <b>${always.map(pName).join(', ')}</b>. ` : ''}${ask.length ? 'Tap to ask for flame on this order:' : 'To choose per order, set a product to <b>When the order asks</b> in Recipes.'}</p>`;
  if (ask.length) h += '<div class="row">' + ask.map((p) => `<button class="small${draftFlame[p] ? ' on' : ''}" data-fl="${p}">${PRODUCTS[p].name} on open flame</button>`).join('') + '</div>';
  return h;
}
var orderMore = false;
const draftCount = () => PRODS.reduce((a, p) => a + draft[p], 0);
const draftText = () => PRODS.filter((p) => draft[p] > 0).map((p) => `${draft[p]} ${pName(p)}`).join(' + ');
function renderOrderTab() {
  const tabEl = $('#tab-order'), keep = tabEl.scrollTop, n = draftCount();
  let h = `<h2>Send an order</h2><p class="muted">Pick how many of each. The machine starts every skewer at its own time, so the whole order comes off the fire together.</p>`;
  h += '<div class="oitems">' + PRODS.map((p) => { const free = freeCount(p); return `<div class="oi${draft[p] ? ' on' : ''}${draft[p] > free ? ' short' : ''}"><span class="nm"><b>${PRODUCTS[p].name}</b><small>${free ? free + ' raw' : 'none left'}</small></span><span class="stp"><button data-d="${p}" data-v="-1" aria-label="One ${pName(p)} fewer" ${draft[p] ? '' : 'disabled'}>−</button><b>${draft[p]}</b><button data-d="${p}" data-v="1" aria-label="One more ${pName(p)}"${draft[p] >= Math.min(12, free) ? ' class="max"' : ''}>+</button></span></div>`; }).join('') + '</div>';
  h += flameOrderHtml();
  h += serveHtml();
  h += `<details class="api" ${orderMore ? 'open' : ''}><summary>Type an order, or send it from a till</summary><p class="muted">Type it the way you would say it, then tap Send order.</p><input id="otext" type="text" placeholder="3 pork + 2 veg on flame" aria-label="Order as text">`;
  if (lastApi) h += `<p class="muted">For developers: what a till or delivery app sends, and what the line answers.</p><pre>POST /v1/orders
Idempotency-Key: ${Math.random().toString(36).slice(2, 10)}
${JSON.stringify(lastApi.req, null, 1)}</pre><pre>${lastApi.res.status} ${lastApi.res.status === 201 ? 'Created' : lastApi.res.status === 409 ? 'Conflict' : 'Bad Request'}
${JSON.stringify(lastApi.res.body, null, 1)}</pre>`;
  h += '</details>';
  h += '<h3 id="olistH">Orders on the line</h3><div id="olist"></div>';
  // the send bar stays at the bottom of the panel, so the button is never a scroll away
  h += `<div class="sendbar"><span class="ss"><b>${n ? plural(n, 'skewer', 'skewers') : 'Nothing picked yet'}</b><small>${n ? esc(draftText()) + (W.post ? ' · ' + (plated(serveDraft) ? esc(serveName(serveDraft)) : 'skewers only') : '') : 'Add skewers with +'}</small></span><button id="osend" class="primary${n ? '' : ' off'}">Send order</button></div>`;
  tabEl.innerHTML = h; tabEl.scrollTop = keep;
  tabEl.querySelector('details.api').ontoggle = (e) => { orderMore = e.target.open; };
  // + stops at what the fridge holds (and 12 of a kind), and says why instead of letting Send refuse it later
  tabEl.querySelectorAll('button[data-d]').forEach((b) => b.onclick = () => {
    const p = b.dataset.d, v = +b.dataset.v, free = freeCount(p);
    if (v > 0 && draft[p] >= free) return note(free ? `<b>That is all the ${pName(p)} in the fridge</b> (${free} left). Tap <b>Restock fridge</b> in Try it for more.` : `<b>No ${pName(p)} left in the fridge.</b> Tap <b>Restock fridge</b> in Try it to load more.`);
    if (v > 0 && draft[p] >= 12) return note('<b>12 of one kind is the most for one order.</b> Send this one, then start another.');
    draft[p] = clamp(draft[p] + v, 0, 12); renderOrderTab();
  });
  tabEl.querySelectorAll('button[data-fl]').forEach((b) => b.onclick = () => { draftFlame[b.dataset.fl] = !draftFlame[b.dataset.fl]; renderOrderTab(); });
  $('#osend').onclick = () => {
    const txt = $('#otext').value.trim(); let items = { ...draft }, flame = { ...draftFlame };
    if (txt) { items = {}; for (const m of txt.toLowerCase().matchAll(/(\d+)\s*(?:x\s*)?([a-zа-я]+)/g)) { const k = PRODS.find((p) => p.startsWith(m[2].slice(0, 3)) || PRODUCTS[p].name.toLowerCase().startsWith(m[2].slice(0, 3))) || ({ сви: 'pork', бар: 'lamb', кур: 'chicken', ово: 'veg' })[m[2].slice(0, 3)]; if (k) items[k] = (items[k] || 0) + +m[1]; }
      flame = /flame|fire|огн|огон|пламя/.test(txt.toLowerCase()) ? Object.fromEntries(Object.keys(items).map((p) => [p, true])) : {}; }
    const r = submitOrder(items, 'panel', W.post ? { ...serveDraft, t: serveDraft.t.slice(), s: serveDraft.s.slice(), c: serveDraft.c.slice() } : null, flame);
    // say what happened over the 3D: sent (and when it is ready), or why not
    if (r.status === 201) {
      const o = S.orders[S.orders.length - 1]; trailStart(o.id);
      note(`<b>Order ${ordNo(o)} is in</b>: ${o.items.map((i) => i.qty + ' ' + i.product).join(' + ')}${o.serve ? ', served as ' + esc(serveName(o.serve)) : ''}. Ready in about ${Math.max(1, Math.round((o.readyAt - S.t) / 60))} min. It is in the list under the order form.`);
      renderOrderTab(); const hd = $('#olistH'); if (hd) tabEl.scrollTo({ top: hd.offsetTop - 8, behavior: 'smooth' });
    } else if (r.body.error === 'order_too_big') {
      note(`<b>Not sent: an order can have at most ${r.body.max} skewers.</b> Finished skewers wait on the pass until the whole order is ready, and the pass has ${r.body.max} places. Send it as two orders.`);
      renderOrderTab();
    } else if (r.body.error === 'insufficient_stock') {
      const av = r.body.available, sh = Object.keys(items).filter((p) => items[p] > av[p]);
      note(`<b>Not sent: the fridge is short of ${sh.map(pName).join(' and ')}</b> (${sh.map((p) => `${av[p]} ${pName(p)} left`).join(', ')}). Ask for fewer, or tap <b>Restock fridge</b> in Try it.`);
      renderOrderTab();
    } else note(txt ? '<b>Not sent: no skewers found in what you typed.</b> Write it like "3 pork + 2 veg".' : '<b>Nothing to send yet.</b> Add at least one skewer with <b>+</b>.');
  };
  bindServe(tabEl);
  renderOrders();
}
// one card per order: where it is, a bar from sent to ready, and Hand out when it is waiting for staff
var ordSig = '';
function orderBadge() {
  const b = $('#tabs [data-tab="order"]'); if (!b || !S) return;
  const open = S.orders.filter((o) => o.status !== 'served').length, ready = S.orders.some((o) => o.status === 'ready');
  const t = open ? String(open) : ''; if (b.dataset.n !== t) b.dataset.n = t; b.classList.toggle('rdy', ready);
  b.title = open ? `${plural(open, 'order', 'orders')} on the line${ready ? ', some ready to hand out' : ''}` : '';
}
function renderOrders() {
  orderBadge();
  const el = $('#olist'); if (!el) return;
  const list = S.orders.slice().reverse().slice(0, 8);
  const html = list.map((o) => {
    const col = '#' + o.color.toString(16).padStart(6, '0');
    const counts = { queued: 0, cooking: 0, pass: 0, plated: 0 };
    o.sk.forEach((s) => { if (s.state === 'strip' || s.state === 'plated' || (s.state === 'served' && o.serve)) counts.plated++; else if (s.state === 'pass' || s.state === 'inbuf' || s.state === 'served') counts.pass++; else if (s.state === 'slot' || s.state === 'robot' || s.state === 'picking') counts.cooking++; else counts.queued++; });
    const trays = o.trays ? o.trays.filter((t) => t.state === 'ready' || t.finished).length : 0;
    const late = o.status === 'cooking' && S.t > o.readyAt + 30;
    const st = o.status === 'ready' ? `Ready ${o.serve ? 'at the toppings pickup' : 'on the pass'}` : o.status === 'served' ? 'Handed out' : o.status === 'plating' ? `Toppings, tray ${Math.min(trays + 1, o.traysNeeded)} of ${o.traysNeeded}` : late ? `Running late by ${mmss(S.t - o.readyAt)}` : `Ready in ${mmss(o.readyAt - S.t)}`;
    const pct = o.status === 'ready' || o.status === 'served' ? 100 : clamp((S.t - o.created) / Math.max(1, o.readyAt - o.created) * 100, 3, 96);
    const parts = o.status === 'served' || o.status === 'ready' ? [] : [[counts.queued, 'in the fridge'], [counts.cooking, 'on the fire'], [counts.pass, 'on the pass'], [counts.plated, 'in trays']].filter((x) => x[0]).map((x) => x.join(' '));
    return `<div class="ord ${o.status}${late ? ' late' : ''}"><div class="oh"><span class="dot" style="background:${col}"></span><b>Order ${ordNo(o)}</b><span class="ost">${st}</span></div>
    <div class="oit">${o.items.map((i) => i.qty + ' ' + i.product + (flameFor(i.product, o) ? ' <span class="ofl">open flame</span>' : '')).join(' + ')}${o.serve ? ` · ${esc(serveName(o.serve))}` : ''}</div>
    <div class="obar"><i style="width:${pct.toFixed(0)}%"></i></div>${parts.length ? `<div class="osub">${parts.join(' · ')}</div>` : ''}
    ${o.status === 'ready' ? `<button class="primary" data-h="${o.id}">Hand out</button>` : ''}</div>`;
  }).join('') || '<p class="muted">No orders yet. Pick skewers above and tap Send order.</p>';
  if (html === ordSig && el.firstChild) return; ordSig = html;
  el.innerHTML = html;
  el.querySelectorAll('button[data-h]').forEach((b) => b.onclick = () => { const o = S.orders.find((x) => x.id === b.dataset.h); if (!o) return; handOut(o); note(`<b>Order ${ordNo(o)} handed out.</b> ${o.serve ? 'Its trays leave the pickup and the next tray moves up.' : 'Its places on the pass are free again.'}`); });
}

// ---- status tab ----
// One card per module: a plain status line and its supplies as levels that take colour only when a person is needed.
// A healthy card stays short: its hand jobs and the engineering numbers open with "More"; a card that needs someone
// shows that one job as a button straight away. Problems use the alarm banner's own words.
var stOpen = new Set(), stHtml = '', coldArm = null;
const cap1 = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const gName = (s) => String(s).replace(/\bG(\d+)\b/g, 'Grill $1');
const lvHtml = (label, v, bad, word) => `<div class="lv ${bad || ''}"><span class="ll">${label}${bad && word ? ` <b>${word}</b>` : ''}</span><div class="lb"><i style="width:${clamp(v * 100, 0, 100).toFixed(0)}%"></i></div></div>`;
const worst = (as) => (as.some((a) => a.lvl === 'red') ? 'red' : as.some((a) => a.lvl === 'amber' && !a.quiet) ? 'amber' : '');
const probHtml = (as, strip) => as.map((a) => `<div class="mp ${a.lvl}">${esc(cap1(strip ? a.title.replace(strip, '') : a.title))}</div>`).join('');
const dtBtn = (k) => `<button class="mdt" data-open="${k}" aria-expanded="${stOpen.has(k)}">${stOpen.has(k) ? 'Less ▴' : 'More ▾'}</button>`;
// the hand jobs of a module as [state, attribute, label]: all of them once it is opened, otherwise only the ones it asks for
const actRow = (acts, open) => { const a = acts.filter((x) => x && (open || x[0])); return a.length ? `<div class="row">${a.map(([bad, attr, label]) => `<button class="small${bad ? ' need ' + bad : ''}" ${attr}>${label}</button>`).join('')}</div>` : ''; };
function grillAlerts(A, m) {
  return A.filter((a) => {
    if (a.id.startsWith('out-')) return a.id.slice(4).split(',').includes(String(m.i));
    const x = /^(out|flare-dry|flare|fuel-out|fuel|ash-full|ash-hot|ash|pel-out|pel-low)(\d+)$/.exec(a.id); return !!x && +x[2] === m.i;
  });
}
function grillCard(m, A) {
  const busy = S.slots.filter((s) => s.m === m && s.sk).length, T = `${Math.round(m.T)} °C`, k = 'g' + m.i, open = stOpen.has(k);
  const as = grillAlerts(A, m), has = (id) => as.some((a) => a.id === id + m.i), off = S.powerOff > 0;
  const txt = off ? `No power — ${m.drenchT > 0 ? 'water is running onto the coals' : smoul(m) ? 'partly wet, still smouldering' : m.out ? 'fire put out' : 'stopped'}` : m.drenchT > 0 ? 'Water is running onto the coals' : smoul(m) ? 'Partly wet — still smouldering' : m.out ? 'Fire out — cold start needed' : S.airTrip ? `Held — no exhaust airflow · ${T}` : m.cold ? `Heating up from cold · ${T}`
    : busy ? `Cooking ${busy} skewer${busy > 1 ? 's' : ''} · ${T}${flameState(m) ? ' · open flame' : ''}` : has('fuel-out') ? `No charcoal — the fire is dying down · ${T}` : m.T < m.sp - 60 ? `Warming up · ${T}` : `Hot and ready · ${T}`;
  const st = off || m.out || S.airTrip ? 'red' : worst(as) || (m.cold || (!busy && m.T < m.sp - 60) ? 'idle' : '');
  const fuelBad = has('fuel-out') ? 'red' : has('fuel') ? 'amber' : '', ashBad = has('ash-full') ? 'red' : has('ash') ? 'amber' : '', pelBad = has('pel-out') ? 'red' : has('pel-low') ? 'amber' : '';
  const armed = coldArm && coldArm.i === m.i && coldArm.until > performance.now();
  let h = `<div class="mc ${st}"><div class="mh"><i class="md"></i><b>Grill ${m.i + 1}</b>${m.flameKit ? '<span class="badge flame">open flame</span>' : ''}${dtBtn(k)}</div>
    <div class="ms">${txt}</div>${probHtml(as.filter((a) => !a.id.startsWith('out') && a.id !== 'fuel-out' + m.i || busy && a.id === 'fuel-out' + m.i).map((a) => ({ ...a, title: gName(a.title.replace(/^G\d+:? /, '').replace(/ on G\d+\b/, '')) })))}
    <div class="lvs">${lvHtml('Charcoal', m.fuel / fuelCap(m), fuelBad, fuelBad === 'red' ? 'empty' : 'low')}${m.flameKit ? lvHtml('Wood pellets', m.pellets / PELLET_CAP, pelBad, pelBad === 'red' ? 'empty' : 'low') : ''}${lvHtml('Ash drawer', m.ash / ASH_CAP, ashBad, ashBad === 'red' ? 'full' : 'almost full')}</div>
    ${actRow([[fuelBad, `data-swap="${m.i}"`, 'Top up charcoal'], m.flameKit ? [pelBad, `data-pel="${m.i}"`, 'Refill pellets'] : null, [ashBad, `data-ash="${m.i}"`, 'Empty ash'],
    m.out && !off ? ['red', `data-cold="${m.i}"`, smoul(m) ? 'Put out fully and restart' : 'Cold start'] : m.out || m.cold ? null : [armed ? 'amber' : '', `data-cold="${m.i}"`, armed ? 'Tap again to put the fire out' : 'Restart from cold']], open)}`;
  if (open) h += `<div class="mdd"><div class="kv"><div>Fire bed</div><div>${T}, aiming for ${m.sp} °C</div><div>Air blower</div><div>${Math.round(m.air * 100)}% of full speed</div><div>Glowing coals</div><div>${kgTxt(m.E)}</div>
    <div>Next charcoal</div><div>${{ idle: 'Not needed yet', lighting: 'A batch is lighting', ready: 'A lit batch is ready to spread' }[m.pre.state] || esc(m.pre.state)}${m.igniter ? ' · igniter on' : ''}</div>
    <div>Skewers</div><div>${busy} of 4 places</div><div>Fuel drawer</div><div>${m.fuel.toFixed(1)} of ${fuelCap(m)} kg${m.flameKit ? ' charcoal' : ''}</div>
    ${m.flameKit ? `<div>Wood pellets</div><div>${kgTxt(m.pellets)} of ${PELLET_CAP} kg · ${flameState(m) || 'no flame now'}</div>` : ''}<div>Ash drawer</div><div>${m.ash.toFixed(2)} of ${ASH_CAP} kg · ${Math.round(ashProbe(m))} °C (alarm at 80)</div></div>
    <label for="sp${m.i}">Fire bed heat to aim for: <b id="spv${m.i}">${m.sp}</b> °C</label><input type="range" id="sp${m.i}" name="sp${m.i}" min="400" max="800" step="10" value="${m.sp}" data-sp="${m.i}"><div class="rng"><span>400 gentle</span><span>800 fierce</span></div></div>`;
  return h + '</div>';
}
function fridgeCards(A) {
  const n = DIM.rack.n, byF = new Map(); S.racks.forEach((r, k) => { if (!byF.has(r.fi)) byF.set(r.fi, []); byF.get(r.fi).push([r, k]); });
  let h = '';
  for (const [fi, rs] of byF) {
    const used = rs.reduce((a, [r]) => a + r.slots.filter(Boolean).length, 0), cap = rs.length * n, k = 'f' + fi, off = S.powerOff > 0, open = stOpen.has(k);
    const st = off ? 'red' : used ? '' : 'amber';
    h += `<div class="mc ${st}"><div class="mh"><i class="md"></i><b>Fridge ${fi + 1}</b>${dtBtn(k)}</div>
      <div class="ms">${off ? 'No power — keep the doors shut' : used ? `Keeping ${used} raw skewer${used > 1 ? 's' : ''} cold${cap - used ? ` · room for ${cap - used} more` : ' · full'}` : 'Empty — load raw skewers below'}</div>`
      + rs.map(([r, kk]) => { const u = r.slots.filter(Boolean).length, to = r.kind === 'meat' ? 'veg' : 'meat'; return `<div class="lr"><span class="kdot" style="background:#${KIND_COLOR[r.kind].toString(16)}"></span><span class="ln">${r.ri ? 'Right' : 'Left'} side · <b>${KIND_NAME[r.kind]}</b></span><div class="lb"><i style="width:${u / n * 100}%"></i></div><span class="lc">${u} of ${n}</span>${open ? `<button class="small${u ? ' off' : ''}" data-kind="${kk}" title="${u ? 'Only an empty side can be switched' : `Use this side for ${KIND_NAME[to]}`}">Make it ${to}</button>` : ''}</div>`; }).join('');
    if (open) h += `<div class="mdd"><p class="muted">Kept at 0–4 °C. Each side is a sealed chamber with ${n} places on a turning rack, its own cooling, pick hatch and drip tray. A side holds meat or vegetables, never both, so vegetables do not take on the smell of meat. Switch a side while it is empty to change the split. Any meat goes in any meat place.</p></div>`;
    h += '</div>';
  }
  // what is in stock, by product
  const sug = suggestedMix(), empty = emptyCradles().length, out = A.filter((a) => a.id.startsWith('stock-'));
  const sugTxt = PRODS.filter((p) => sug.out[p] > 0).map((p) => sug.out[p] + ' ' + PRODUCTS[p].name.toLowerCase()).join(', ');
  const tot = inFridge().filter((s) => s.state === 'mag').length;
  h += `<div class="mc ${worst(out)}"><div class="mh"><i class="md"></i><b>Raw skewers in stock</b>${dtBtn('stock')}</div><div class="ms">${tot} ready to cook · ${empty} empty place${empty === 1 ? '' : 's'}</div>${probHtml(out)}`
    + PRODS.map((p) => { const f = freeCount(p), q = inFridge(p).length - f, can = S.racks.some((r) => r.kind === KIND(p)), bad = can && !f; return `<div class="lr${bad ? ' amber' : ''}"><span class="ln"><b>${PRODUCTS[p].name}</b> · ${can ? (f ? `${f} ready` : 'none left') : 'no side set for it'}${q ? ` <span class="muted">+ ${q} in orders</span>` : ''}${stOpen.has('stock') ? `<br><span class="muted">${Math.round(sug.share[p] * 100)}% of what sells</span>` : ''}</span><button class="small" data-ld="${p}" data-n="1" title="Load 1 raw ${PRODUCTS[p].name.toLowerCase()} skewer" aria-label="Load 1 raw ${PRODUCTS[p].name.toLowerCase()} skewer">+1</button><button class="small" data-ld="${p}" data-n="4" title="Load 4 raw ${PRODUCTS[p].name.toLowerCase()} skewers" aria-label="Load 4 raw ${PRODUCTS[p].name.toLowerCase()} skewers">+4</button></div>`; }).join('')
    + `<div class="row">${sugTxt ? `<button class="small${out.length ? ' need amber' : ''}" id="ldsug">Fill the empty places: ${sugTxt}</button>` : `<span class="muted">${empty ? 'Nothing more to load right now.' : 'Every place is full.'}</span>`}</div>
    ${stOpen.has('stock') ? '<div class="mdd"><p class="muted">+1 and +4 stand for staff loading raw skewers by hand. “Fill the empty places” loads the mix that sells, so the fridge runs out of everything at about the same time.</p></div>' : ''}</div>`;
  return h;
}
function waterCard(A) {
  const as = A.filter((a) => a.id === 'water-empty' || a.id === 'water-low'), st = worst(as), L = S.water, open = stOpen.has('water');
  return `<div class="mc ${st}"><div class="mh"><i class="md"></i><b>Water tank</b>${dtBtn('water')}</div><div class="ms">${st === 'red' ? 'Empty — refill now' : st === 'amber' ? `Running low · ${L.toFixed(1)} of ${WATER_CAP} L` : `Enough water · ${Math.round(L)} of ${WATER_CAP} L`}</div>
    <div class="lvs${hasPress() ? '' : ' one'}">${lvHtml('Water', L / WATER_CAP, st, st === 'red' ? 'empty' : 'low')}${hasPress() ? lvHtml(`Stored for a power cut`, S.press / pressCap(), '') : ''}</div>${actRow([[st, 'id="wfill"', 'Refill water']], open)}
    ${open ? `<div class="mdd"><p class="muted">Water knocks down flare-ups (a mist of about 50 ml each) and puts a fire out in an emergency (about 3 L). Fill it at the ${VAR.ctl === 'cabinet' ? 'control cabinet' : 'front of the pass base'}, or plumb it in.</p>${hasPress() ? `<p class="muted">The pressure ${tanksTxt()} hold ${L1(S.press)} of ${L1(pressCap())} for a power cut: about ${L1(S.press / S.mods.length)} for each of the ${S.mods.length} grills. One full bed needs about ${NEED} L (an estimate, not tested yet).</p>`.replace('tank hold', 'tank holds') : ''}</div>` : ''}</div>`;
}
function robotCard() {
  const j = S.robot.job, off = S.powerOff > 0, nm = j ? PRODUCTS[j.sk.product].name.toLowerCase() : '';
  const txt = off ? 'No power — stopped' : j ? ({ load: `Carrying a raw ${nm} skewer to the grill`, unload: `Taking a finished ${nm} skewer off the grill`, plate: `Taking a ${nm} skewer to the toppings` })[j.kind] || 'Working' : 'Waiting for the next job';
  return `<div class="mc ${off ? 'red' : j ? '' : 'idle'}"><div class="mh"><i class="md"></i><b>Robot</b></div><div class="ms">${txt}</div></div>`;
}
function renderStatus() {
  const A = alerts(), nR = A.filter((a) => a.lvl === 'red').length, nA = A.length - nR, off = S.powerOff > 0;
  let h = '<h2>The machine right now</h2>';
  if (!A.length) h += '<div class="todo ok"><i></i>Everything is running. Nothing needs you.</div>';
  else h += `<div class="todo"><div class="th ${nR ? 'red' : 'amber'}">${nR ? `Act now: ${nR} thing${nR > 1 ? 's' : ''}` : ''}${nR && nA ? ' · ' : ''}${nA ? `${nR ? 's' : 'S'}oon: ${nA}` : ''}</div>`
    + A.map((a, i) => `<div class="tr ${a.lvl}"><i></i><span>${esc(gName(a.title))}</span>${a.fix ? `<button class="small${a.lvl === 'red' ? ' need red' : ''}" data-fix="${i}">${esc(gName(a.fix.label))}</button>` : ''}${a.lvl === 'red' || !nR ? `<small>${esc(gName(a.todo))}${a.show ? ` <button class="lnk" data-showi="${i}">Show me</button>` : ''}</small>` : ''}</div>`).join('') + '</div>';
  // where to look: one chip per kind of module, coloured by the worst thing in it; a tap scrolls there
  const gSt = off || S.mods.some((m) => m.out) ? 'red' : worst(S.mods.flatMap((m) => grillAlerts(A, m)));
  const nav = [['st-grills', `Grills <b>${S.mods.length}</b>`, gSt], ['st-fridges', `Fridges <b>${W.nF}</b>`, off ? 'red' : worst(A.filter((a) => a.id.startsWith('stock-')))],
    ['st-water', 'Water', worst(A.filter((a) => a.id.startsWith('water-')))], S.post ? ['st-post', 'Toppings', off ? 'red' : worst(A.filter((a) => ['trays', 'bin', 'pickup-full'].includes(a.id) || a.id.startsWith('ing-')))] : null].filter(Boolean);
  h += `<nav class="stnav" aria-label="Jump to">${nav.map(([id, l, st]) => `<button data-go="${id}" class="${st}"><i></i>${l}</button>`).join('')}</nav>`;
  h += `<h3 id="st-grills">Grills</h3>${S.mods.map((m) => grillCard(m, A)).join('')}<h3 id="st-fridges">Fridges</h3>${fridgeCards(A)}<h3 id="st-water">Water and robot</h3>${waterCard(A)}${robotCard()}${postStatusHtml(A)}`;
  if (h === stHtml && $('#tab-status').firstChild) return;
  stHtml = h; $('#tab-status').innerHTML = h;
  const t = $('#tab-status'), redo = (fn) => () => { fn(); renderStatus(); }, say = (fn) => redo(() => { const r = fn(); if (typeof r === 'string') note(r); });
  bindPostStatus(t);
  t.querySelectorAll('button[data-open]').forEach((b) => b.onclick = redo(() => { const k = b.dataset.open; if (!stOpen.delete(k)) stOpen.add(k); }));
  t.querySelectorAll('button[data-fix]').forEach((b) => b.onclick = redo(() => A[+b.dataset.fix].fix.fn()));
  t.querySelectorAll('button[data-showi]').forEach((b) => b.onclick = () => A[+b.dataset.showi].show());
  t.querySelectorAll('button[data-go]').forEach((b) => b.onclick = () => { const el = $('#' + b.dataset.go); if (el) t.scrollTo({ top: t.scrollTop + el.getBoundingClientRect().top - t.getBoundingClientRect().top - t.querySelector('.stnav').offsetHeight - 6, behavior: 'smooth' }); });
  t.querySelectorAll('input[data-sp]').forEach((i) => { i.oninput = () => { $('#spv' + i.dataset.sp).textContent = i.value; }; i.onchange = () => { const m = S.mods[+i.dataset.sp]; m.sp = +i.value; log(`G${m.i + 1} bed set-point → ${i.value} °C.`); i.blur(); view('grill', m.i); FX.focus(FX.boxOf(m.g, -0.17, 0.78, -0.17, 0.17, 0.96, 0.3), 3, 0xff5a1f); peek(m.g, 3); note(`<b>Grill ${m.i + 1} now aims for ${i.value} °C.</b> Its blower ${m.T < m.sp ? 'speeds up' : 'slows down'} and the fire bed gets there within a few minutes. Products go to the grill closest to the heat their recipe asks for.`); renderStatus(); }; });
  t.querySelectorAll('button[data-swap]').forEach((b) => b.onclick = say(() => { const m = S.mods[+b.dataset.swap]; view('drawer', m.i); return topUpFuel(m); }));
  t.querySelectorAll('button[data-ash]').forEach((b) => b.onclick = say(() => { const m = S.mods[+b.dataset.ash]; view('drawer', m.i); return emptyAsh(m); }));
  t.querySelectorAll('button[data-pel]').forEach((b) => b.onclick = say(() => { const m = S.mods[+b.dataset.pel]; view('drawer', m.i); return refillPellets(m); }));
  t.querySelectorAll('button[data-cold]').forEach((b) => b.onclick = redo(() => {
    const m = S.mods[+b.dataset.cold];
    if (m.out) { coldFix(m); return; }
    if (S.powerOff > 0) return note('<b>There is no power yet.</b> The igniter and the fuel lift need it. Tap <b>Power back</b> first.');
    if (S.airTrip) return note(AIR_HELD);
    if (S.slots.some((s) => s.m === m && (s.sk || s.reserved))) return note(`<b>Grill ${m.i + 1} is cooking, so it can't restart from cold.</b> Starting from cold would put raw, smoking charcoal under the food. Wait until its skewers are done.`);
    // a healthy fire is not thrown away on one tap
    if (!(coldArm && coldArm.i === m.i && coldArm.until > performance.now())) { coldArm = { i: m.i, until: performance.now() + 6000 }; return note(`<b>Grill ${m.i + 1} is hot and working.</b> Restarting from cold floods its fire with 3 L of water, and it cannot cook for about 15 minutes of machine time. It is only needed after a fire was put out. <b>Tap the button again</b> to do it anyway.`); }
    coldArm = null; const t = restartHot(m); setCam('coal', false, m.i * DIM.wG); note(t);
  }));
  t.querySelectorAll('button[data-kind]').forEach((b) => b.onclick = redo(() => {
    const r = S.racks[+b.dataset.kind], to = r.kind === 'meat' ? 'veg' : 'meat', u = r.slots.filter(Boolean).length, side = `The ${r.ri ? 'right' : 'left'} side of fridge ${r.fi + 1}`;
    if (u) { view('fridge', r.fi); const f = W.fridges[r.fi]; if (f) FX.focus(FX.boxOf(f, r.rk.lx - 0.18, 0.25, -0.35, r.rk.lx + 0.18, 1.36, DIM.depthF + 0.03), 3, KIND_COLOR[r.kind]); }
    if (u) return note(`<b>${side} still holds ${plural(u, 'skewer', 'skewers')}.</b> Only an empty side can change between meat and vegetables, so nothing picks up the other's smell. It empties as orders use it up.`);
    view('fridge', r.fi); setChamberKind(r, to); note(`<b>${side} now holds ${KIND_NAME[to]}.</b> Load raw skewers into it under “Raw skewers in stock”.`);
  }));
  const wf = $('#wfill'); if (wf) wf.onclick = say(() => { view('water'); return refillWater(); });
  const loaded = (p, k, n) => { const nm = PRODUCTS[p].name.toLowerCase(), kind = KIND_NAME[KIND(p)]; return k ? `<b>${plural(k, `raw ${nm} skewer`, `raw ${nm} skewers`)} loaded</b> into empty ${kind} places${k < n ? ` (there was room for only ${k})` : ''}. ${freeCount(p)} ${nm} ready to cook now.` : S.racks.some((r) => r.kind === KIND(p)) ? `<b>No room for more ${nm}.</b> Every ${kind} place in the fridges is full.` : `<b>No fridge side is set for ${kind}.</b> Open a fridge with “More” and switch an empty side to ${kind} first.`; };
  t.querySelectorAll('button[data-ld]').forEach((b) => b.onclick = say(() => { const p = b.dataset.ld, n = +b.dataset.n, e = emptyCradles(KIND(p))[0]; view('fridge', e ? e.r.fi : 0); return loaded(p, loadSkewers(p, n), n); }));
  const ls = $('#ldsug'); if (ls) ls.onclick = say(() => { view('fridge'); const m = suggestedMix().out, got = []; for (const p of PRODS) if (m[p]) { const k = loadSkewers(p, m[p]); if (k) got.push(`${k} ${PRODUCTS[p].name.toLowerCase()}`); } return got.length ? `<b>Fridge filled: ${got.join(', ')}.</b> Staff loaded them into the empty places, in the mix that sells.` : '<b>Nothing fitted.</b> Every place for these products is full.'; });
}

// The hand jobs return a caption (what staff just did, in plain words); whoever called them from a button shows it.
function refillPellets(m) {
  const kg = PELLET_CAP - m.pellets; pin(m, 'pellets'); m.pellets = PELLET_CAP; m.pelWarned = m.pelLow = false; FX.fuelDrawer(m, { pellets: kg >= 0.05 }, m._wait || 0); peek(m.g, 4 + (m._wait || 0)); log(`G${m.i + 1}: pellet side of the fuel drawer topped up with ${kgTxt(kg)} of wood pellets.`);
  return kg < 0.05 ? `<b>Grill ${m.i + 1} already has all its wood pellets</b> (${PELLET_CAP} kg). Nothing to add.` : `<b>Grill ${m.i + 1}: wood pellets refilled.</b> Staff tipped ${kgTxt(kg)} into the pellet side of the fuel drawer. It is full again (${PELLET_CAP} kg), enough for about ${Math.floor(PELLET_CAP * 1000 / FL.dose)} flame bursts.`;
}
function topUpFuel(m) {
  const cap = fuelCap(m), kg = cap - m.fuel; pin(m, 'fuel'); m.fuel = cap; m.fuelWarned = false; FX.fuelDrawer(m, { coal: kg >= 0.05 }, m._wait || 0); peek(m.g, 4 + (m._wait || 0)); log(`G${m.i + 1}: fuel drawer pulled out at the front, topped up with ${kg.toFixed(1)} kg.`);
  return kg < 0.05 ? `<b>Grill ${m.i + 1}'s fuel drawer is already full</b> (${cap} kg of charcoal). Nothing to add.` : `<b>Grill ${m.i + 1}: fuel topped up.</b> Staff pulled the drawer out at the front and tipped in ${kgTxt(kg)} of charcoal. It is full again (${cap} kg).`;
}
// the drawer's own probe (sim/heat.js runs its heat model whether or not the Heat & air view is on)
const ashProbe = (m) => HEAT.model?.G?.[m.i]?.probeT ?? 25;
function emptyAsh(m) {
  const kg = m.ash, pT = ashProbe(m), hot = pT > 80; pin(m, 'ash'); m.ash = 0; m.ashWarned = false; FX.ashDrawer(m, kg >= 0.02, m._waitA || 0); peek(m.g, 3.5 + (m._waitA || 0)); log(`G${m.i + 1}: ash drawer pulled out and emptied (${kg.toFixed(2)} kg, probe ${Math.round(pT)} °C${hot ? ' — hot-ash buzzer sounded' : ''}).`);
  const t = hot ? ` <b>Its probe read ${Math.round(pT)} °C</b>, so the buzzer sounded as the switch saw it come out: gloves, and tip it into the metal ash bin.` : ` Its probe read ${Math.round(pT)} °C (alarm at 80), so no warning.`;
  return kg < 0.02 ? `<b>Grill ${m.i + 1}'s ash drawer is already empty.</b>` : `<b>Grill ${m.i + 1}: ash drawer emptied.</b> Staff pulled it out at the front and tipped out ${kgTxt(kg)} of ash.${t}`;
}
const NO_POWER = (why) => `<b>There is no power.</b> ${why} Tap <b>Power back</b> first.`;
// restarting a grill that is burning: nothing makes a hot bed cold at once. It is put out with its emergency water first;
// staff then wait for it to cool, clear it and empty the ash drawer, and only then does the cold start begin.
const RELIGHT_S = 180;
function restartHot(m) {
  if (!drench(m)) return '<b>The water tank is empty</b>, so the hot bed cannot be put out for a cold start. Refill the water first.';
  m.relight = RELIGHT_S; log(`G${m.i + 1}: put out to restart from cold. Staff clear the wet bed in about ${RELIGHT_S / 60} minutes.`);
  return `<b>Grill ${m.i + 1} is hot, so it is put out first:</b> about 3 L of water flood the bed. Staff wait for it to cool, clear it and empty the ash drawer (about ${RELIGHT_S / 60} minutes of machine time). Then the ram feeds fresh charcoal, the igniter lights it, and cooking heat is back about 10 minutes later.`;
}
// the bed keeps the temperature it really has
function coldStart(m) { FX.ignite(m); peek(m.g, 5); m.relight = 0; m.ramBack = false; Object.assign(m, { E: 0, I: 0, cold: true, out: false, drenchT: 0, flood: null, wet: 0, pre: { state: 'idle', kg: 0, p: 0 }, ramT: -1, ploughT: -1, kick: null, flameI: 0, gateOpen: false, ramWhat: 'coal' }); log(`G${m.i + 1}: cold start — ram feeds fuel, ceramic igniter lights it.`); }

// ---- recipes tab ----
// One product at a time: its steps on the fire as cards with every field labelled, a time strip on top, then its
// open-flame choice. Every change answers with a caption and can be tried at once with a one-skewer test order.
let profSel = 'pork', profDev = false;
const TURN_OPT = { continuous: 'Turns steadily', step: 'Turns, then pauses', oscillate: 'Rocks back and forth', hold: 'Does not turn' };
const minTxt = (m) => `${+(+m).toFixed(1)} min`;
const profChanged = (p) => JSON.stringify(profiles[p]) !== JSON.stringify(DEFAULT_PROFILES[p]);
const H_MIN = Math.round(DIM.hMin * 1000);
const PH_LIM = { min: [0.5, 30, 'Time is kept between half a minute and 30 minutes'], height: [H_MIN, 250, `The lift reaches from ${H_MIN} mm (the skewer just over the firebox rim) to 250 mm above the coals`], rpm: [0, 12, 'The motor turns at up to 12 turns a minute'] };
function renderProfiles() {
  const pr = profiles[profSel], P = PRODUCTS[profSel], nm = P.name, lo = nm.toLowerCase(), F = pr.flame, t = $('#tab-profiles'), keep = t.scrollTop;
  const total = pr.phases.reduce((a, p) => a + p.min, 0), fg = S ? S.mods.filter((m) => m.flameKit) : [], ch = profChanged(profSel);
  let h = `<h2>Recipes</h2><p class="muted">How each product is cooked: a few steps on the fire, each with its time, its height above the coals and how the skewer turns. A change applies to skewers that go on the fire from now on.</p>`;
  h += '<div class="row pprod" role="tablist">' + PRODS.map((p) => `<button class="${p === profSel ? 'on' : ''}" data-p="${p}" role="tab" aria-selected="${p === profSel}">${PRODUCTS[p].name}${profChanged(p) ? '<i title="Changed from the original recipe"></i>' : ''}</button>`).join('') + '</div>';
  // the recipe at a glance
  h += `<div class="tl" aria-hidden="true">${pr.phases.map((ph, i) => `<i style="flex:${Math.max(ph.min, total * 0.12)}" class="k${i % 3}"><b>${esc(ph.name)}</b><span>${minTxt(ph.min)}</span></i>`).join('')}</div>`;
  h += `<p class="tls"><b>${minTxt(total)} on the fire.</b> ${P.target ? `${nm} comes off when its centre reaches ${P.target}&nbsp;°C` : `${nm} has no centre temperature to reach: it comes off when the steps are over`}${ch ? ' <span class="badge custom">changed</span>' : ''}</p>`;
  h += pr.phases.map((ph, i) => `<div class="pst"><div class="psh"><span class="pn">${i + 1}</span><input type="text" id="pn${i}" name="step${i}name" data-fk="n${i}" data-i="${i}" data-k="name" value="${esc(ph.name)}" maxlength="14" aria-label="Name of step ${i + 1}"><select id="pm${i}" name="step${i}turn" data-fk="m${i}" data-i="${i}" data-k="mode" aria-label="How the skewer turns in step ${i + 1}">${Object.entries(TURN_OPT).map(([m, l]) => `<option value="${m}" ${m === ph.mode ? 'selected' : ''}>${l}</option>`).join('')}</select>${pr.phases.length > 1 ? `<button class="px" data-del="${i}" title="Remove this step" aria-label="Remove step ${i + 1}, ${esc(ph.name)}"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button>` : ''}</div>
    <div class="psf"><label class="fld"><span>Minutes</span><input type="number" id="pt${i}" name="step${i}min" data-fk="t${i}" data-i="${i}" data-k="min" value="${ph.min}" min="0.5" max="30" step="0.5" inputmode="decimal"></label>
    <label class="fld"><span>Height, mm</span><input type="number" id="ph${i}" name="step${i}height" data-fk="h${i}" data-i="${i}" data-k="height" value="${ph.height}" min="${PH_LIM.height[0]}" max="250" step="5" inputmode="numeric"></label>
    <label class="fld${ph.mode === 'hold' ? ' dim' : ''}"><span>Turns / min</span><input type="number" id="pr${i}" name="step${i}rpm" data-fk="r${i}" data-i="${i}" data-k="rpm" value="${ph.rpm}" min="0" max="12" step="0.5" inputmode="decimal"></label></div></div>`).join('');
  h += `<div class="row"><button id="padd">+ Add a step</button>${ch ? `<button id="preset">Back to the original ${lo} recipe</button>` : ''}</div>`;
  h += `<p class="muted">Height is how far the skewer hangs above the coals. Lower is hotter: at ${PH_LIM.height[0]} mm (the skewer just over the firebox rim, as low as it goes) the food sears, at 150 mm and above it cooks through gently. The coals sit 110 mm below the rim, so they can't roll out at the front.</p>`;
  h += `<div class="psf two"><label class="fld"><span>Best fire heat, °C</span><input type="number" id="pbed" name="bed" data-fk="bed" value="${pr.bed}" min="400" max="800" step="10" inputmode="numeric"></label>
    <label class="fld"><span>Time limit, min</span><input type="number" id="pcap" name="cap" data-fk="cap" value="${pr.maxMin}" min="5" max="60" inputmode="numeric"></label></div>
    <p class="muted">${nm} goes to the grill whose fire is closest to that heat. ${P.target ? `If the centre is still below ${P.target}&nbsp;°C when the steps are over it stays on, but never past the time limit.` : 'It is never on the fire longer than the time limit.'}</p>`;
  h += `<div class="ptry"><button class="primary" id="ptry">Cook one ${lo} skewer now</button><span class="muted">A one-skewer test order, so you can watch this recipe on the fire.</span></div>`;

  h += `<h3>Open flame for ${lo}</h3><div class="row seg3" role="radiogroup" aria-label="Open flame for ${lo}">${[['off', 'Never'], ['always', 'Always'], ['order', 'When the order asks']].map(([v, l]) => `<button class="small${F.mode === v ? ' on' : ''}" data-fm="${v}" role="radio" aria-checked="${F.mode === v}">${l}</button>`).join('')}</div>`;
  h += `<p class="muted" style="margin-top:0">${{ off: `${nm} always cooks over the coals.`, always: `Every ${lo} skewer starts in a flame of burning wood pellets, for a charred, smoky outside.`, order: `${nm} gets the flame only when the order asks for it (a button in Run → Orders).` }[F.mode]}</p>`;
  if (F.mode !== 'off') {
    h += `<div class="psf two"><label class="fld"><span>Minutes in the flame</span><input type="number" id="pfmin" name="flamemin" data-fk="fmin" value="${F.min}" min="0.5" max="10" step="0.5" inputmode="decimal"></label><label class="fld"><span>Height above the coals, mm</span><input type="number" id="pfh" name="flameheight" data-fk="fh" value="${F.height}" min="${PH_LIM.height[0]}" max="250" step="5" inputmode="numeric"></label></div>
      <p class="muted">On a flame grill this takes the place of step 1 (“${esc(pr.phases[0].name)}”), so the whole cook takes ${mmss(cookTime(profSel, true))}. The skewer turns steadily and gets no water mist while it is in the flame.</p>`;
    if (!fg.length) h += `<div class="pwarn"><span><b>This line has no flame grill</b>, so ${lo} still cooks on the coals.</span><button class="small" id="pfadd">Add a flame grill</button></div>`;
  }
  h += `<h3>Open flame on this line</h3><p class="muted" style="margin-top:0">${fg.length ? `${fg.length === 1 ? `Grill ${fg[0].i + 1} is the flame grill` : `Grills ${fg.map((m) => m.i + 1).join(', ')} are flame grills`}.` : 'This line has no flame grill.'} Change that under <button class="lnk" id="pline">Build → Line</button>. These three settings are for every product.</p>
  <label class="fld"><span>When every flame place is busy, flame food</span><select id="flNo" name="flameBusy"><option value="wait"${FL.noFree === 'wait' ? ' selected' : ''}>Waits in the fridge for a flame place</option><option value="coals"${FL.noFree === 'coals' ? ' selected' : ''}>Cooks on the coals instead</option></select></label>
  <label class="fld"><span>Food that does not need the flame</span><select id="flOther" name="flameOther"><option value="avoid"${FL.other === 'avoid' ? ' selected' : ''}>Uses a flame grill only when the others are full</option><option value="never"${FL.other === 'never' ? ' selected' : ''}>Never goes on a flame grill</option></select></label>
  <label class="fld"><span>Wood pellets for one burst of flame, g</span><span class="finl"><input type="number" id="flDose" name="flameDose" data-fk="dose" value="${FL.dose}" min="50" max="300" step="10" inputmode="numeric"><span class="muted">burns for about ${minTxt(FL.dose / 1000 * BURN_S / 60)} and costs $${(FL.dose / 1000).toFixed(2)}</span></span></label>`;
  h += `<h3>Toppings and serving</h3><p class="muted" style="margin-top:0">${W && W.post ? 'How a tray is dressed (Armenian, Turkish, Azerbaijani or your own mix of toppings, spices and sauces) is picked with each order.' : 'This line has no toppings module, so orders are served as plain skewers. Add one under Build → Line.'}</p><div class="row"><button class="small" id="pserve">${W && W.post ? 'Pick a serving style in Run → Orders' : 'Open Run → Orders'}</button></div>`;
  h += `<details class="api"${profDev ? ' open' : ''}><summary>For developers</summary><p class="muted">The same recipe as the controller takes it: <code>PUT /v1/profiles/${profSel}</code>.</p><pre>${esc(JSON.stringify({ id: profSel, ...pr }, null, 1))}</pre></details>`;
  t.innerHTML = h; t.scrollTop = keep;

  const save = () => { saveFlameProf(); localStorage.setItem('cookProf', JSON.stringify(Object.fromEntries(PRODS.filter(profChanged).map((p) => [p, { bed: profiles[p].bed, maxMin: profiles[p].maxMin, phases: profiles[p].phases }])))); };
  // re-draw after a change without dropping the field the user has just moved to
  const redraw = () => setTimeout(() => { const fk = document.activeElement?.dataset?.fk; renderProfiles(); if (fk) $(`#tab-profiles [data-fk="${fk}"]`)?.focus(); }, 0);
  // what a change means for the cook; the time limit moves up when the steps outgrow it
  const tail = (time = true) => {
    const p = profiles[profSel], sum = p.phases.reduce((a, x) => a + x.min, 0); let cap = '';
    if (sum > p.maxMin) { p.maxMin = Math.ceil(sum); save(); cap = ` The time limit moved up to ${p.maxMin} min to fit.`; }
    return `${time ? ` ${nm} now takes <b>${minTxt(sum)}</b>.` : ''}${cap} Skewers already on the fire finish with the old recipe.`;
  };
  const num = (i, [a, b, why]) => { const v = parseFloat(i.value), ok = Number.isFinite(v) && v >= a && v <= b; return { v: clamp(Number.isFinite(v) ? v : a, a, b), fix: ok ? '' : ` ${why}, so it was set to ${clamp(Number.isFinite(v) ? v : a, a, b)}.` }; };
  t.querySelector('details.api').ontoggle = (e) => { profDev = e.target.open; };
  t.querySelectorAll('button[data-p]').forEach((b) => b.onclick = () => { profSel = b.dataset.p; renderProfiles(); t.scrollTop = 0; });
  t.querySelectorAll('[data-k]').forEach((i) => i.onchange = () => {
    const n = +i.dataset.i, ph = pr.phases[n], k = i.dataset.k, was = ph[k]; let fix = '';
    if (k === 'name') ph.name = i.value.trim().slice(0, 14) || was;
    else if (k === 'mode') ph.mode = i.value;
    else { const r = num(i, PH_LIM[k]); ph[k] = r.v; fix = r.fix; }
    if (ph[k] !== was || fix) {
      const what = { name: `step ${n + 1} is now called “${esc(ph.name)}”`, mode: `“${esc(ph.name)}” — ${TURN_OPT[ph.mode].toLowerCase()}`, min: `“${esc(ph.name)}” lasts ${minTxt(ph.min)} (was ${minTxt(was)})`, height: `“${esc(ph.name)}” is ${ph.height} mm above the coals (was ${was}), so ${ph.height < was ? 'hotter' : ph.height > was ? 'gentler' : 'the same'}`, rpm: `“${esc(ph.name)}” turns ${ph.rpm} times a minute (was ${was})` }[k];
      save(); note(`<b>${nm} recipe changed:</b> ${what}.${fix}${tail(k === 'min')}`);
    }
    redraw();
  });
  t.querySelectorAll('button[data-del]').forEach((b) => b.onclick = () => { const [ph] = pr.phases.splice(+b.dataset.del, 1); save(); note(`<b>${nm} recipe changed:</b> step “${esc(ph.name)}” removed.${tail()}`); renderProfiles(); });
  $('#padd').onclick = () => {
    if (pr.phases.length >= 6) return note('<b>A recipe has at most 6 steps.</b> Remove one first, or make a step longer.');
    pr.phases.push({ name: 'rest', min: 1, height: 200, mode: 'continuous', rpm: 2 }); save(); note(`<b>${nm} recipe changed:</b> a 1-minute “rest” step added at the end, high above the coals. Rename it and set its time and height.${tail()}`); renderProfiles();
  };
  const rs = $('#preset'); if (rs) rs.onclick = () => { profiles[profSel] = JSON.parse(JSON.stringify(DEFAULT_PROFILES[profSel])); save(); note(`<b>${nm} is back to its original recipe</b>, open-flame choice included.${tail()}`); renderProfiles(); };
  $('#pbed').onchange = () => { const r = num($('#pbed'), [400, 800, 'A fire bed runs between 400 and 800 °C']); pr.bed = r.v; save(); note(`<b>${nm} recipe changed:</b> it now likes a fire bed of ${pr.bed} °C and goes to the grill closest to that.${r.fix} Set each grill's heat under Run → Machine → More.`); redraw(); };
  $('#pcap').onchange = () => { const r = num($('#pcap'), [Math.max(5, Math.ceil(total)), 60, `The limit cannot be shorter than the steps (${minTxt(total)}) or longer than an hour`]); pr.maxMin = r.v; save(); note(`<b>${nm} recipe changed:</b> a skewer is taken off after ${pr.maxMin} minutes at the latest.${r.fix}`); redraw(); };
  $('#ptry').onclick = () => {
    const r = submitOrder({ [profSel]: 1 }, 'panel', null);
    if (r.status !== 201) return note(`<b>No raw ${lo} skewer in the fridge to try it with.</b> Load some under Run → Machine → Raw skewers in stock.`);
    const o = S.orders[S.orders.length - 1], fl = flameFor(profSel, o) && fg.length;
    view('fridge'); trailStart(o.id);
    note(`<b>Order ${ordNo(o)}: one ${lo} skewer with this recipe.</b> The robot takes it from the fridge; it is ${mmss(cookTime(profSel, !!fl))} on the fire${fl ? ', starting in the open flame' : ''}. Tap the skewer in the 3D picture to watch its steps.`);
  };
  t.querySelectorAll('button[data-fm]').forEach((b) => b.onclick = () => {
    if (pr.flame.mode === b.dataset.fm) return;
    pr.flame.mode = b.dataset.fm; save();
    note(`<b>Open flame for ${lo}: ${{ off: 'never', always: 'always', order: 'when the order asks' }[pr.flame.mode]}.</b> ${{ off: `New ${lo} skewers cook over the coals only.`, always: `Every new ${lo} skewer starts with ${minTxt(pr.flame.min)} in the flame${fg.length ? '' : ' — once the line has a flame grill'}.`, order: `Run → Orders now shows a “${nm} on open flame” button.` }[pr.flame.mode]}`);
    renderProfiles();
  });
  const pf = (id, k, lim, what) => { const i = $(id); if (i) i.onchange = () => { const r = num(i, lim); pr.flame[k] = r.v; save(); note(`<b>Open flame for ${lo}:</b> ${what(r.v)}.${r.fix}`); redraw(); }; };
  pf('#pfmin', 'min', [0.5, 10, 'The flame step is kept between half a minute and 10 minutes'], (v) => `${minTxt(v)} in the flame, so the whole cook takes ${mmss(cookTime(profSel, true))} on a flame grill`);
  pf('#pfh', 'height', PH_LIM.height, (v) => `held ${v} mm above the coals while the flame burns`);
  const pa = $('#pfadd'); if (pa) pa.onclick = () => { $('#flameG').value = '1'; $('#flameG').onchange(); };
  $('#pline').onclick = () => tab('versions');
  $('#pserve').onclick = () => tab('order');
  $('#flNo').onchange = () => { FL.noFree = $('#flNo').value; saveFL(); note(FL.noFree === 'wait' ? '<b>Flame food now waits</b> in the fridge until a place on a flame grill is free. Its order takes longer in a rush, but it always gets the flame.' : '<b>Flame food no longer waits:</b> when every flame place is busy it cooks on the coals, without the flame.'); };
  $('#flOther').onchange = () => { FL.other = $('#flOther').value; saveFL(); note(FL.other === 'never' ? '<b>Flame grills are now kept for flame food only.</b> Other skewers wait for a place on the ordinary grills, even in a rush.' : '<b>Other food may use a flame grill</b> when the ordinary grills are full. It is lifted out of the flame while one burns.'); };
  $('#flDose').onchange = () => { const r = num($('#flDose'), [50, 300, 'A burst takes between 50 and 300 g']); FL.dose = r.v; saveFL(); note(`<b>One burst of flame now burns ${FL.dose} g of wood pellets</b>, about ${minTxt(FL.dose / 1000 * BURN_S / 60)} of flame for $${(FL.dose / 1000).toFixed(2)}.${r.fix}`); redraw(); };
}

// ---------------- picking ----------------
const ray = new THREE.Raycaster(); const ptr = new THREE.Vector2();
ray.layers.enable(PROXY_LAYER); // merged pieces are hit through their originals, which keep the part names
function pick(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  ptr.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const hits = ray.intersectObject(W.root, true);
  for (const h of hits) {
    const o = h.object; if (!o.visible) continue;
    let vis = true; o.traverseAncestors((a) => { if (!a.visible) vis = false; }); if (!vis) continue;
    if (o.userData.skin && xray) continue;
    if (o.material?.opacity < 0.3 && o.userData.part !== 's_doors') continue;
    if (o.userData.part === 's_doors' && hits.length > 1) continue; // look through glass
    if (o.userData.skRef || o.userData.meat) { let p = o; while (p && !p.userData.sk) p = p.parent; if (p) return { sk: p.userData.sk }; }
    if (o.userData.part) return { part: o.userData.part };
  }
  return null;
}
// name callouts ignore pointer events (so gestures pass through); a tap on one is matched here by its box
function calloutAt(x, y) {
  if (!W.callouts) return null;
  for (const c of W.callouts) {
    if (!c.l.visible || !c.el.isConnected) continue;
    const r = c.el.firstChild.getBoundingClientRect();
    if (x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 4 && y <= r.bottom + 4) return c;
  }
  return null;
}
let down = null;
renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!down) return; const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y); down = null;
  if (moved > 6) return;
  const co = calloutAt(e.clientX, e.clientY);
  if (co) { selectPart(co.part, true); return; }
  const hit = pick(e);
  if (!hit) return;
  if (hit.sk) showSkewer(hit.sk); else selectPart(hit.part);
});
// Esc clears the selected part or skewer (not while typing in a field — there Esc belongs to the field)
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.target.closest?.('input, select, textarea, [contenteditable]')) return;
  if (!selected && !selSkewer && !hiPart) return;
  selected = null; highlight(null); showWelcome();
});
let hoverT = 0;
renderer.domElement.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || performance.now() - hoverT < 60) return; hoverT = performance.now();
  const co = calloutAt(e.clientX, e.clientY);
  if (W.callouts) for (const c of W.callouts) c.el.classList.toggle('hover', c === co);
  if (co) { $('#tip').style.display = 'none'; renderer.domElement.style.cursor = 'pointer'; return; }
  const hit = pick(e); const tip = $('#tip');
  if (!hit) { tip.style.display = 'none'; renderer.domElement.style.cursor = ''; return; }
  const name = hit.sk ? `${PRODUCTS[hit.sk.product].name} skewer${hit.sk.order ? ' · order ' + ordNo(hit.sk.order) : ''}` : (PART[hit.part]?.name || PSEUDO[hit.part]?.name || hit.part);
  const price = hit.part && PART[hit.part] && !PART[hit.part].consumable ? ' · ' + fmt(unitPrice(PART[hit.part]) * qtyOf(PART[hit.part], W.nG)) : '';
  tip.textContent = name + price; tip.style.display = 'block'; tip.style.left = e.clientX + 14 + 'px'; tip.style.top = e.clientY + 12 + 'px';
  renderer.domElement.style.cursor = 'pointer';
});

// ---------------- toolbar ----------------
// a new line size comes with the usual number of fridges; the fridge menu changes it on its own
// every change of the line says over the 3D what it did to the cost, the length and the weight
const lineNow = () => ({ usd: bomTotals(W.nG).total, L: W.size.L, kg: bomWeight(W.nG).kg });
function lineNote(was, what) {
  if (tour) tourEnd();
  const now = lineNow(), d = now.usd - was.usd, dL = now.L - was.L, sg = (v, f) => (v > 0 ? '+' : '−') + f(Math.abs(v));
  note(`<b>${what}</b> Build cost ${fmt(now.usd)}${Math.abs(d) >= 1 ? ` (${sg(d, fmt)})` : ' (no change)'}, ${fmtM(now.L)} m long${Math.abs(dL) >= 0.005 ? ` (${sg(dL, fmtM)} m)` : ''}, ${fmtKg(now.kg)}. Orders and the clock start again on the new line.`);
}
$('#size').onchange = () => { ownLine('#size'); selected = null; const was = lineNow(), n = +$('#size').value; $('#fridges').value = String(defaultFridges(n)); build(n, defaultFridges(n), W.nT); lineNote(was, `Now ${n} grills and ${plural(W.nF, 'fridge', 'fridges')}.`); };
$('#fridges').onchange = () => { ownLine('#fridges'); selected = null; const was = lineNow(); build(W.nG, +$('#fridges').value, W.nT); lineNote(was, `Now ${plural(W.nF, 'fridge', 'fridges')}: room for ${W.nF * RACK_N[VAR.rack] * 2} raw skewers.`); };
// add-ons bolted to the pass's output port (remembered on this device)
function addonN() { const v = localStorage.getItem('addon'); return v === '0' ? 0 : 1; }
$('#addon').value = String(addonN());
fridgeLabels();
$('#addon').onchange = () => { ownLine('#addon'); selected = null; const was = lineNow(); localStorage.setItem('addon', $('#addon').value); const c = $('#cam').value; build(W.nG, W.nF, +$('#addon').value); if (c === 'post' && !W.post) $('#cam').value = 'pass'; lineNote(was, W.post ? 'Toppings module bolted to the pass.' : 'Toppings module taken off: orders end on the pass.'); };
// flame grills: how many of the grills (the ones next to the pass) carry the pellet flame kit
$('#flameG').value = localStorage.getItem('flameG') ?? '1';
$('#flameG').onchange = () => { ownLine('#flameG'); selected = null; const was = lineNow(); localStorage.setItem('flameG', $('#flameG').value); build(W.nG, W.nF, W.nT); if (curTab === 'profiles') renderProfiles(); lineNote(was, W.nL ? `${W.nL === W.nG ? 'Every grill' : plural(W.nL, 'grill', 'grills')} can now make open flame from wood pellets (marked "flame").` : 'No grill makes open flame now: everything cooks on the coals.'); };
// the log drawer: from the ticker on wide screens, from the dock's Log button on small ones (where it starts closed)
function logOpen(o) {
  $('#log').classList.toggle('min', !o); localStorage.setItem('logMin2', o ? '0' : '1');
  $('#logHead').classList.toggle('on', o); $('#logBtn').classList.toggle('on', o); document.body.classList.toggle('log-open', o);
  if (o) { const l = $('#logList'); l.scrollTop = l.scrollHeight; }
}
$('#logHead').onclick = $('#logBtn').onclick = () => logOpen($('#log').classList.contains('min'));
$('#logX').onclick = () => logOpen(false);
if (localStorage.getItem('logMin2') === '0' && innerWidth > 980) logOpen(true);
const PLAY_SVG = '<svg viewBox="0 0 24 24"><path d="M7.5 4.8v14.4a.8.8 0 0 0 1.2.7l11.4-7.2a.8.8 0 0 0 0-1.4L8.7 4.1a.8.8 0 0 0-1.2.7z"/></svg>';
const PAUSE_SVG = '<svg viewBox="0 0 24 24"><rect x="6" y="4.5" width="4.2" height="15" rx="1.2"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.2"/></svg>';
const STOP_SVG = '<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
// the exploded view holds the machine still, so the play button shows it as paused, and play puts the parts back
function playBtn() { const b = $('#play'), on = running && !explodeTarget, t = explodeTarget ? 'Put the parts back and run' : on ? 'Pause the simulation' : 'Run the simulation'; b.innerHTML = on ? PAUSE_SVG : PLAY_SVG; b.classList.toggle('on', on); b.title = t; b.setAttribute('aria-label', t); }
$('#play').onclick = () => { if (explodeTarget) { running = true; $('#explode').click(); return; } running = !running; playBtn(); };
playBtn();
$('#speed').onchange = () => setSpeed(+$('#speed').value);
// speed: five buttons on the dock
$('#speeds').innerHTML = [...$('#speed').options].map((o) => `<button role="radio" data-v="${o.value}" title="${o.value === '1' ? 'Real time' : o.value + ' times faster than real time'}">${o.textContent}</button>`).join('');
$('#speeds').querySelectorAll('button').forEach((b) => b.onclick = () => { if (trail) trail.sp0 = null; setSpeed(+b.dataset.v); }); // a speed picked by hand is not undone when the food lands
function speedBtns() { $('#speeds').querySelectorAll('button').forEach((b) => { const on = +b.dataset.v === speed; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }); }
speedBtns();
// camera: presets in a menu off the tool rail
function camList() {
  const cur = $('#cam').value;
  $('#camList').innerHTML = [...$('#cam').options].filter((o) => o.value !== 'post' || W?.post).map((o) => `<button role="menuitem" data-v="${o.value}" class="${o.value === cur ? 'on' : ''}">${o.textContent}</button>`).join('');
  $('#camList').querySelectorAll('button').forEach((b) => b.onclick = () => { $('#cam').value = b.dataset.v; setCam(b.dataset.v); camPop(false); railOpen(false); });
}
function camPop(open) { $('#camPop').classList.toggle('open', open); $('#camBtn').classList.toggle('open', open); if (open) camList(); }
$('#camBtn').onclick = (e) => { e.stopPropagation(); camPop(!$('#camPop').classList.contains('open')); };
addEventListener('pointerdown', (e) => { if (!e.target.closest('#camPop, #camBtn')) camPop(false); });
// phones: the rail is a menu under one "View" button
function railOpen(o) { $('#rail').classList.toggle('open', o); $('#railBtn').classList.toggle('on', o); $('#railBtn').setAttribute('aria-expanded', o); if (!o) camPop(false); }
$('#railBtn').onclick = () => railOpen(!$('#rail').classList.contains('open'));
addEventListener('pointerdown', (e) => { if ($('#rail').classList.contains('open') && !e.target.closest('#rail, #railBtn')) railOpen(false); });
// the signal tower, repeated on the dock: tap it for the machine's state
function lampUI() {
  const off = S?.powerOff > 0, st = off ? { mode: 'red', flash: false } : alarm.lamp(), n = alarm.list.length, b = $('#lamp');
  b.className = st.mode + (st.flash ? ' flash' : '');
  b.querySelector('span').textContent = off ? 'Power cut' : st.mode === 'red' ? 'Act now' : st.mode === 'amber' ? (n > 1 ? `${n} things to do soon` : 'Something to do soon') : 'Running normally';
  b.dataset.s = off ? 'No power' : st.mode === 'red' ? 'Act now' : st.mode === 'amber' ? (n > 1 ? `${n} to do` : 'To do') : 'All OK';
  b.title = st.mode === 'green' && !off ? 'Signal tower: green, nothing needs a person. Tap for the machine.' : 'Signal tower: tap to see the machine and what needs doing.';
}
$('#lamp').onclick = () => tab('status');
$('#xray').onclick = () => { xray = !xray; localStorage.setItem('xray', xray ? '1' : '0'); $('#xray').classList.toggle('on', xray); applyXray(); };
$('#xray').classList.toggle('on', xray); // X-ray is on unless the viewer switched it off
$('#explode').onclick = () => {
  explodeTarget = explodeTarget ? 0 : 1; $('#explode').classList.toggle('on', !!explodeTarget); playBtn();
  if (explodeTarget) { log('Exploded view — simulation paused until you close it.'); note('<b>The machine is paused while its parts are pulled apart.</b> Tap play, or turn Explode off, to put them back and carry on.'); }
};
$('#labelsBtn').onclick = () => { showLabels = !showLabels; $('#labelsBtn').classList.toggle('on', showLabels); };
function heatSet(v, quiet) {
  heatOn = v; if (!mine) localStorage.setItem('heat', v ? '1' : '0'); $('#heatBtn').classList.toggle('on', v); document.body.classList.toggle('heat', v); HEAT.setOn(v);
  if (v && !xray) { xray = true; if (!mine) localStorage.setItem('xray', '1'); $('#xray').classList.add('on'); applyXray(); } // the air runs inside the casings
  if (quiet) return;
  if (v) { if (explodeTarget) $('#explode').click(); setCam('heat'); note('<b>Heat &amp; air on.</b> Moving dots are air, coloured by its temperature: blue cold, grey room air, amber warm, red hot. It is drawn at ¼ of its real speed. Tinted boxes are warm or cold zones, and tags compare parts with their ratings. All numbers are estimates worked out from the live fire, not measurements.'); }
  else note('<b>Heat &amp; air off.</b>');
}
$('#heatBtn').onclick = () => { heatSet(!heatOn); railOpen(false); };
$('#namesBtn').onclick = () => { showNames = !showNames; $('#namesBtn').classList.toggle('on', showNames); };
$('#cam').onchange = () => setCam($('#cam').value);
$('#costChip').onclick = () => tab('bom');
$('#specChip').onclick = () => { tab('bom'); const el = $('#tab-bom'), h = $('#sizeW'); if (h) h.scrollIntoView({ block: 'start' }); };
// the stage (everything floating over the 3D) ends where the panel / bottom sheet begins
function placeSteps() {
  const r = document.documentElement.style, wide = innerWidth > 820, min = $('#panel').classList.contains('min');
  r.setProperty('--pw', wide && !min ? $('#panel').offsetWidth + 'px' : '0px');
  r.setProperty('--sheet', wide ? '0px' : $('#panel').offsetHeight + 'px');
}
// ---------------- "Try a step": one tap shows each phase of the machine ----------------
const pickN = (arr) => arr[Math.floor(Math.random() * arr.length)];
let noteT = 0, noteHtml = '', ffPrev = null;
// captions over the 3D. On a phone they show two lines; a tap opens the rest, the cross (or 9 s) puts them away,
// and they never grow into the alarm banner above them.
function note(html) {
  const n = $('#stepNote'); noteHtml = html = plain(html); fxNote(html);
  n.innerHTML = `<div class="nt">${html}</div><span class="nm">more ▾</span><button class="nx" title="Close this note" aria-label="Close this note"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button>`;
  n.classList.remove('open'); n.classList.add('on'); noteFit();
  const t = n.firstChild; n.classList.toggle('clip', t.scrollHeight > t.clientHeight + 2);
  // a caption of the full run stays until its next step; any other one goes after 9 s
  clearTimeout(noteT); if (!tour) noteT = setTimeout(noteHide, 9000);
}
function noteHide() { clearTimeout(noteT); $('#stepNote').classList.remove('on', 'open'); }
function noteFit() {
  const n = $('#stepNote'); if (!n.classList.contains('on')) return;
  if (innerWidth > 820) { n.style.maxHeight = ''; n.classList.remove('gone'); return; }
  const a = $('#alarm').getBoundingClientRect(), f = $('#followBar').getBoundingClientRect(), top = Math.max($('#bar').offsetHeight + 50, a.height ? a.bottom + 6 : 0, f.height ? f.bottom + 6 : 0);
  const room = $('#dock').getBoundingClientRect().top - 6 - top;
  n.classList.toggle('gone', room < 40); n.style.maxHeight = Math.max(40, room) + 'px';
}
$('#stepNote').addEventListener('click', (e) => {
  const n = $('#stepNote'); if (e.target.closest('.nx')) return noteHide();
  if (!n.classList.contains('clip')) return;
  const open = n.classList.toggle('open'); noteFit(); n.scrollTop = 0;
  clearTimeout(noteT); if (!tour) noteT = setTimeout(noteHide, open ? 30000 : 9000);
});
let autoCam = localStorage.getItem('autoCam') !== 'off'; // actions move the camera, and it follows the food, unless switched off
// someone following another viewer keeps that view: their own actions do not move the camera. keep: a move that belongs to the food being followed
function view(kind, mi = 0, keep = false) {
  if (!autoCam || pres?.followId) return; if ($(`#cam option[value="${kind}"]`)) $('#cam').value = kind;
  const dx = mi * (kind === 'fridge' ? DIM.wM : DIM.wG);
  if (!tour && !explodeTarget) { if (!keep) dirResume(); if (!DIRC.paused) dirPin(kind, dx); return; } // the director frames it (and whatever else is going on)
  trailCam = keep && !!trail; setCam(kind, false, dx); trailCam = false;
}
// ---- the camera follows the food: after an order the view goes with its first skewer, stage by stage ----
// fridge (the rack turns it to the top) → on the robot's fork → its grill place → cooked, on the fork again → the pass.
// A still stage is one eased glide to a framing that is then left alone; on the fork the view trails the skewer with a
// soft lag instead of being locked to it. The pick and the carry play at 1× (they take a second at 10×) and the speed
// comes back when the skewer is down. A drag, a zoom, another camera move or another action ends it.
var trail = null, trailCam = false; // var: setCam and the gesture handlers above read them
function trailSlow(on) {
  const t = trail; if (!t) return;
  if (on) { if (t.sp0 == null && speed > 1 && !S.ffOrder && !S.flarePending && !S.noPickup) { t.sp0 = speed; setSpeed(1); } }
  else if (t.sp0 != null) { if (speed === 1) setSpeed(t.sp0); t.sp0 = null; }
}
function trailEnd() { if (!trail) return; trailSlow(false); trail = null; camBtn(); }
function trailStart(id, end) {
  const o = S.orders.find((x) => x.id === id); trailEnd();
  if (!o || !autoCam || DIRC.paused || pres?.followId || tour || explodeTarget) return;
  trail = { o, end, st: '', sk: null, at: 0, sp0: null, due: Math.min(...o.sk.map((s) => s.startAt)), x: null }; camBtn();
  trailTo('fridge'); trailFridge(trailNext(o));
}
// the skewer the racks will bring up for this order: the robot's pick once it has set off, else the nearest matching one
function trailNext(o) {
  const j = S.robot.job; if (j?.kind === 'load' && o.sk.includes(j.sk) && j.sk.cr) return j.sk;
  const q = o.sk.filter((s) => s.state === 'queued').sort((a, b) => a.startAt - b.startAt)[0]; if (!q) return null;
  return inFridge(q.product).filter((s) => s.state === 'mag' || s.state === 'queued').sort((a, b) => Math.abs(rackDelta(a.cr.r, a.cr.i)) - Math.abs(rackDelta(b.cr.r, b.cr.i)))[0] || q;
}
// the camera moves themselves are the director's (below): it weighs this order's skewer above other work
function trailCamTo() {}
// the top of the fridge where that skewer's rack hands over, from above: the lid, the skewer coming up and the fork coming down
function trailFridge(sk) {
  const x = sk?.cr ? wp(sk.cr.r.rk.anchor).x : W.xF0 + DIM.wM / 2; if (trail.x != null && Math.abs(trail.x - x) < 0.05) return;
  trail.x = x; trailCamTo({ t: [x + 0.1, 1.12, 0], d: [0, 1.35, 1], w: 1.35, h: 1.0 });
}
function trailTo(st) { const t = trail; t.st = st; t.at = performance.now(); }
function trailStep(rdt, now) {
  const t = trail, o = t.o;
  if (!autoCam || tour || explodeTarget || !S.orders.includes(o)) return trailEnd();
  if (t.hold != null) return;   // watching a pellet throw on the flame grill; the follow goes on after it
  const j = S.robot.job, mine = j && o.sk.includes(j.sk) ? j : null, name = name0;
  if (t.st === 'fridge') {
    if (mine?.kind === 'load' && t.sk !== mine.sk) {
      t.sk = mine.sk; trailSlow(true); if (mine.sk.cr) trailFridge(mine.sk);
      note(`<b>Out of the fridge.</b> The rack turns the ${name(t.sk)} skewer to the top, the lid opens and the robot's fork lifts it out.${t.sp0 != null ? ' Slowed to 1× so you can watch.' : ''}`);
    }
    t.sk ??= o.sk.find((s) => s.state === 'slot') || null; // at 60× the first one can be on the fire already
    if (t.sk?.state === 'robot') trailTo('carry');
    else if (t.sk?.state === 'slot') trailGrill();
    else if (o.status !== 'cooking' || (!t.sk && S.t > t.due + 60)) { trailCamTo('all'); trailEnd(); } // nowhere to put it (every place busy): stop waiting
  } else if (t.st === 'carry') { if (t.sk.state === 'slot') trailGrill(); else if (t.sk.state !== 'robot') trailEnd(); }
  else if (t.st === 'grill') {
    if (t.end && now - t.at > 4000) { trailCamTo(t.end); return trailEnd(); }
    if (mine?.kind === 'unload') {
      if (t.sk !== mine.sk || !t.off) { t.sk = mine.sk; t.off = true; trailSlow(true); if (mine.sk.slot && mine.sk.slot.m.i !== t.mi) trailCamTo('grill', t.mi = mine.sk.slot.m.i); note(`<b>Cooked.</b> The robot lifts the ${name(t.sk)} skewer off the fire and carries it to the ${shelfGoing(t.sk) ? 'toppings module' : 'heated pass'}.${t.sp0 != null ? ' Slowed to 1× so you can watch.' : ''}`); }
      if (t.sk.state === 'robot') trailTo('out');
    } else if (o.status !== 'cooking') { trailCamTo(o.status === 'plating' && W.post ? 'post' : 'pass'); trailEnd(); }
  } else if (t.st === 'out') {
    const s = t.sk.state; if (s === 'robot') { /* on its way */ }
    else {
      const sp = t.sp0; trailSlow(false); // then its own place on the pass in the middle of the picture (the pass view is a wider one)
      if (s === 'pass' || s === 'inbuf') { trailCamTo(s === 'inbuf' ? 'post' : { t: [wp(t.sk.pass.a).x, 1.0, 0], d: [0, 1.0, 1], w: 1.15, h: 0.9 }); note(`<b>Off the fire.</b> The ${name(t.sk)} skewer ${s === 'inbuf' ? 'is on the toppings module\'s input shelf' : 'rests on the heated pass until the whole order is there'}.${sp != null && speed === sp ? ` Back to ${speed}×.` : ''}`); }
      return trailEnd();
    }
  }
}
const shelfGoing = (sk) => !!S.post?.ib?.some((x) => x.res === sk || x.sk === sk);
function trailGrill() {
  const t = trail, sk = t.sk, sp = t.sp0; trailSlow(false); t.mi = sk.slot.m.i; trailTo('grill'); trailCamTo(sk.onFlame && sk.slot.m.kick?.lit ? 'flame' : 'grill', t.mi); // the flame close-up comes from the flame step when it lights (view 'flame'), or here if it already burns
  note(`<b>On grill ${t.mi + 1}.</b> The ${name0(sk)} skewer cooks for about ${mmss(cookTime(sk.product, !!sk.onFlame))}${sk.onFlame ? ', first in the open flame' : ''}; the camera comes back to it whenever nothing else is going on.${sp != null && speed === sp ? ` Back to ${speed}×.` : ''}`);
}
const name0 = (sk) => PRODUCTS[sk.product].name.toLowerCase();

// ---------------- the director: the camera frames everything worth watching at once ----------------
// Five times a second it lists what the machine is doing, each with a weight: the robot's move (pick-up to drop, heavier
// for the order being followed), a flare-up and its mist, a drench, a pellet throw, the open flame, a cold start,
// plating, an order coming ready, an action's highlight frame. Things close together along the line are framed together;
// the heaviest group is the main view and up to two others (one on a phone) play live in small windows at the top left.
// A tap on a window brings that spot into the main view. The camera eases toward its goal (critically damped, no
// lurch) and re-frames only on a real change, from front and above so fridge fronts, grill beds and skewers all read.
// With nothing going on it holds still. A drag, a zoom or a view picked by hand pauses it until the next action.
// ~60° above the front: the grill beds and the skewers on them read clearly, and the robot's front rail (1.62 m, at the
// front edge) passes below the subject instead of across it as it did at 45°
const DIR_D = new THREE.Vector3(0, 1.73, 1).normalize(), DIR_HOLD = 2500, DIR_STALE = 15000;
const DIRC = { paused: false, shots: new Map(), seen: new Set(), pin: null, prefer: null, goal: null, gAt: 0, scanAt: 0, mainKey: '', busy: false, ok: false,
  ct: new THREE.Vector3(), cd: 3, cdir: DIR_D.clone(), vt: new THREE.Vector3(), vd: [0], vdir: new THREE.Vector3(), own: false, ins: [] };
const PIN_NAME = { grill: 'Grill', flame: 'Open flame', coal: 'Coal bed', fridge: 'Fridge', robot: 'Robot', pass: 'Pass', control: 'Control cabinet', water: 'Water tank', care: 'Daily care', feed: 'Charcoal feed', ash: 'Ash grate', drawer: 'Drawers', post: 'Toppings' };
const dirOk = () => autoCam && !DIRC.paused && !pres?.followId && !tour && !explodeTarget && !!S && !!W;
function dirPause(byHand) {
  if (DIRC.paused || !autoCam) return; DIRC.paused = true; DIRC.pin = null; DIRC.own = false; camBtn();
  if (byHand) note('<b>You moved the view</b>, so the camera holds still. It follows the action again with your next action, or tap <b>Follow action</b>.');
}
function dirResume() { if (!DIRC.paused) return; DIRC.paused = false; DIRC.goal = null; DIRC.mainKey = ''; camBtn(); }
// an action asks for a view: it is the main view for ~6 s (longer while its effect still plays, 20 s at most)
function dirPin(kind, dx = 0, sec = 6, label) {
  const P = camPreset(kind);
  if (kind === 'all') {
    DIRC.pin = null;
    if (![...DIRC.shots.values()].some((s) => s.w >= 1)) dirGoal({ t: new THREE.Vector3(...P.t), w: P.w, h: P.h, d: new THREE.Vector3(...P.d).normalize() }, 'all', true);
    return;
  }
  const t = new THREE.Vector3(...P.t); t.x += dx;
  DIRC.pin = { key: 'pin:' + (typeof kind === 'string' ? kind : 'spot') + ':' + t.x.toFixed(2), t, w: P.w, h: P.h, d: new THREE.Vector3(...P.d).normalize(), at: performance.now(), sec: sec * 1000, label: label || PIN_NAME[kind] || '' };
  DIRC.scanAt = 0; // frame it now
}
const _db = new THREE.Box3(), _dv = new THREE.Vector3(), _dv2 = new THREE.Vector3();
function dirShot(now, key, box, w, label, long = false, focus = null) {
  const o = DIRC.shots.get(key);
  if (o) { o.box.copy(box); o.w = w; o.label = label; o.seen = now; o.focus = focus && (o.focus || new THREE.Vector3()).copy(focus); } else DIRC.shots.set(key, { key, box: box.clone(), w, label, long, seen: now, born: now, focus: focus && focus.clone() });
}
// widest stretch of line one view may take in: ~2.2 m on a desktop, 1.4 m on a phone. Things further apart get their own window
// instead of the main view zooming out until everything in it is small
const dirSpan = () => clamp(freeArea().Wf / 450, 1.4, 2.2);
function dirScan(now) {
  const T = trail, robot = S.robot, j = robot?.job;
  // the robot's move: fork, where it picks up and where it puts down (only the leg it is on, when both legs are too far apart to frame)
  if (j?.a && j.sk) {
    const a = wp(j.a), b = wp(j.b), span = dirSpan();
    const pts = Math.max(a.x, b.x, robot.x) - Math.min(a.x, b.x, robot.x) + 0.3 > span ? [robot.carry ? b : a] : [a, b];
    _db.makeEmpty(); for (const p of pts) _db.expandByPoint(p); _db.expandByPoint(_dv.set(robot.x, robot.y, 0));
    _db.min.x -= 0.15; _db.max.x += 0.15; _db.min.y -= 0.1; _db.max.y += 0.12; _db.min.z = -0.22; _db.max.z = 0.22;
    const nm = name0(j.sk), lbl = j.kind === 'load' ? `Robot: ${nm} skewer → grill ${j.slot.m.i + 1}` : j.kind === 'unload' ? `Robot: ${nm} off grill ${j.slot.m.i + 1} → ${j.shelf ? 'toppings' : 'pass'}` : `Robot: ${nm} → toppings`;
    const rk = 'rob:' + j.sk.id + ':' + j.kind; for (const k of DIRC.shots.keys()) if (k.startsWith('rob:') && k !== rk) DIRC.shots.delete(k);
    dirShot(now, rk, _db, T && T.o.sk.includes(j.sk) ? 5 : 3, lbl, false, _dv.set(robot.x, robot.y, 0));
  }
  for (const m of S.mods) {
    const G = `grill ${m.i + 1}`;
    if (m.drenchT > 0) dirShot(now, 'dr:' + m.i, FX.boxOf(m.g, -0.2, 0.3, -0.25, 0.2, 1.15, 0.3), 5, `Water on the coals · ${G}`);
    else if (m.out) dirShot(now, 'out:' + m.i, FX.boxOf(m.g, -0.2, 0.5, -0.2, 0.2, 1.05, 0.3), 2, smoul(m) ? `${G} still smoulders` : `${G} is out`, true);
    if (m.throwHold || m.kick?.dose) dirShot(now, 'thr:' + m.i, FX.boxOf(m.g, -0.2, 0.85, -0.4, 0.2, 1.2, 0.25), 3, `Pellets onto ${G}`);
    else if (m.flameI > 0.3) dirShot(now, 'fla:' + m.i, FX.boxOf(m.g, -0.2, 0.85, -0.25, 0.2, 1.2, 0.25), 1.2, `Open flame · ${G}`, true);
    if (m.cold && !m.out) dirShot(now, 'cold:' + m.i, FX.boxOf(m.g, -0.2, 0.45, -0.2, 0.2, 1.0, 0.3), 1.5, `${G} heating up`, true);
  }
  for (const s of S.slots) if (s.flareT > 0 && s.sk) {
    const p = wp(s.sl.anchor); _db.min.set(p.x - 0.09, p.y - 0.14, -0.25); _db.max.set(p.x + 0.09, p.y + 0.22, 0.25);
    dirShot(now, `fl:${s.m.i}:${s.si}`, _db, 4, `Flare-up · grill ${s.m.i + 1}`);
  }
  if (T?.sk?.state === 'slot' && T.sk.slot) {
    const p = wp(T.sk.slot.sl.anchor); _db.min.set(p.x - 0.1, p.y - 0.1, -0.25); _db.max.set(p.x + 0.1, p.y + 0.15, 0.25);
    dirShot(now, 'tr:' + T.sk.id, _db, 1.2, `Your order ${ordNo(T.o)}: ${name0(T.sk)} on grill ${T.sk.slot.m.i + 1}`, true);
  }
  for (const o of S.orders) {
    const at = o.status === 'plating' && W.post ? 'post' : o.status === 'ready' && S.t - (o.readyT ?? -1e9) < 60 ? (o.serve && W.post ? 'post' : 'pass') : null;
    if (!at) continue;
    const P = camPreset(at); _db.setFromCenterAndSize(_dv.set(...P.t), _dv2.set(P.w - 0.3, P.h * 0.6, 0.4));
    dirShot(now, (o.status === 'plating' ? 'pl:' : 'rdy:') + o.id, _db, o.status === 'plating' ? 2 : 1.5, o.status === 'plating' ? `Toppings · order ${ordNo(o)}` : `Order ${ordNo(o)} ready`, true);
  }
  for (const f of FX.focusList()) { _db.setFromCenterAndSize(f.position, f.scale); const k = 'fx:' + f.id; dirShot(now, k, _db, 4, DIRC.shots.get(k)?.label || DIRC.pin?.label || 'Action'); }
  for (const [k, s] of DIRC.shots) if (now - s.seen > DIR_HOLD) { DIRC.shots.delete(k); DIRC.seen.delete(k); }
}
// a group of shots → what to frame: its box seen from the front and above at DIR_D's angle (vertical size ≈ cos·height + sin·depth), never
// tighter than 1.6 × 1.0 m so the neighbouring modules stay in the picture and you can tell where on the line it is
// tighter on a phone (0.9 × what its screen width can hold). A group wider than that with a moving part (the robot's fork on a
// long leg) is not zoomed out to fit: the camera rides along with the moving part instead (track)
function dirFrame(c, w0 = 1.6, h0 = 1.0, maxW = 99) {
  const b = c.box, t = b.getCenter(new THREE.Vector3()), h = Math.max(h0, Math.sqrt(1 - DIR_D.y * DIR_D.y) * (b.max.y - b.min.y) + DIR_D.y * (b.max.z - b.min.z) + 0.3);
  let w = Math.max(Math.min(w0, 0.9 * maxW), b.max.x - b.min.x + 0.5), track = false;
  if (w > maxW && c.focus) { w = maxW; t.x = clamp(c.focus.x, b.min.x + w / 2 - 0.25, b.max.x - w / 2 + 0.25); track = true; }
  return { t, w, h, d: DIR_D, key: c.key, label: c.label, fresh: c.fresh, track };
}
// already seen in the pinned view: its moving part is in the picture, or most of its stretch of line is
function inPin(s, pin) {
  const p0 = pin.t.x - pin.w / 2, p1 = pin.t.x + pin.w / 2;
  if (s.focus) return s.focus.x > p0 && s.focus.x < p1;
  return Math.min(s.box.max.x, p1) - Math.max(s.box.min.x, p0) >= 0.6 * Math.max(0.01, s.box.max.x - s.box.min.x);
}
function dirPlan(now) {
  const span = dirSpan(), pref = DIRC.prefer && now < DIRC.prefer.until ? DIRC.prefer : (DIRC.prefer = null);
  const pin = DIRC.pin && (now - DIRC.pin.at < DIRC.pin.sec || (FX.active > 0 && now - DIRC.pin.at < 20000)) ? DIRC.pin : (DIRC.pin = null);
  // what a pinned view already shows needs no window of its own
  const live = [...DIRC.shots.values()].map((s) => ({ s, w: s.long && now - s.born > DIR_STALE && s.key !== pref?.key ? s.w * 0.3 : s.w }))
    .filter((x) => x.w >= 1 && !(pin && inPin(x.s, pin))).sort((a, b) => a.s.box.min.x - b.s.box.min.x);
  const cl = [];
  for (const x of live) {
    const c = cl[cl.length - 1];
    if (c && Math.max(c.box.max.x, x.s.box.max.x) - c.box.min.x <= span) { c.box.union(x.s.box); c.w += x.w; c.items.push(x); }
    else cl.push({ box: x.s.box.clone(), w: x.w, items: [x] });
  }
  for (const c of cl) {
    c.items.sort((a, b) => b.w - a.w); c.key = c.items[0].s.key; c.label = c.items[0].s.label; c.focus = c.items[0].s.focus;
    c.fresh = c.items.some((x) => x.w >= 3 && !DIRC.seen.has(x.s.key));
    if (c.items.some((x) => x.s.key === DIRC.mainKey)) c.w += 0.5; // stay with what is on screen when it is a close call
    if (pref && c.items.some((x) => x.s.key === pref.key || (pref.key.startsWith('rob:') && x.s.key.startsWith('rob:')))) c.w += 100;
  }
  for (const x of live) DIRC.seen.add(x.s.key);
  let main = null, rest = [];
  // a window shows the heaviest thing of its group, closer than the main view does
  const win = (c) => dirFrame({ box: c.items[0].s.box, key: c.key, label: c.label, focus: c.focus }, 1.0, 0.65, 1.6);
  if (pin) { main = { ...pin, fresh: false }; rest = cl.sort((a, b) => b.w - a.w).map(win); } else if (cl.length) {
    const m = cl.reduce((a, b) => (b.w > a.w ? b : a)); main = dirFrame(m, 1.6, 1.0, span); rest = cl.filter((c) => c !== m).sort((a, b) => b.w - a.w).map(win);
  }
  if (main) dirGoal(main, main.key, main.fresh || (pin && DIRC.mainKey !== pin.key));
  if (DIRC.busy !== !!main) { DIRC.busy = !!main; camBtn(); }
  dirInsets(rest.slice(0, innerWidth > 820 ? 2 : 1));
}
function dirGoal(fr, key, urgent) {
  const g = DIRC.goal, now = performance.now();
  if (g && fr.track && key === DIRC.mainKey) { g.t.copy(fr.t); g.w = fr.w; g.h = fr.h; g.dist = camFit(fr.w, fr.h); return; }
  if (g && !urgent) {
    const moved = g.t.distanceTo(fr.t) > 0.12 * g.w, resized = Math.abs(fr.w / g.w - 1) > 0.15 || Math.abs(fr.h / g.h - 1) > 0.15, turned = g.d.angleTo(fr.d) > 0.05;
    if (!(moved || resized || turned) || now - DIRC.gAt < 1200) { DIRC.goal.dist = camFit(g.w, g.h); return; }
  }
  DIRC.goal = { t: fr.t.clone(), w: fr.w, h: fr.h, d: fr.d.clone(), dist: camFit(fr.w, fr.h) }; DIRC.gAt = now; DIRC.mainKey = key;
}
// critically damped spring toward a goal (smooth start and stop, no overshoot); v is the velocity it keeps between frames
function sdamp(c, g, v, T, dt) { const o = 2 / T, x = o * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x), ch = c - g, tmp = (v + o * ch) * dt; return [g + (ch + tmp) * e, (v - o * tmp) * e]; }
function sdamp3(c, g, v, T, dt) { for (const k of ['x', 'y', 'z']) [c[k], v[k]] = sdamp(c[k], g[k], v[k], T, dt); }
function dirStep(rdt, now) {
  if (!DIRC.own) { // take over from wherever the camera is now
    DIRC.ct.copy(controls.target); _dv.subVectors(camera.position, controls.target); DIRC.cd = _dv.length(); DIRC.cdir.copy(_dv).normalize();
    DIRC.vt.set(0, 0, 0); DIRC.vd[0] = 0; DIRC.vdir.set(0, 0, 0); DIRC.own = true;
  }
  if (now - DIRC.scanAt > 200) { DIRC.scanAt = now; dirScan(now); dirPlan(now); }
  const g = DIRC.goal; if (!g || !rdt) return;
  sdamp3(DIRC.ct, g.t, DIRC.vt, 0.7, rdt); [DIRC.cd, DIRC.vd[0]] = sdamp(DIRC.cd, g.dist, DIRC.vd[0], 0.9, rdt); sdamp3(DIRC.cdir, g.d, DIRC.vdir, 1.0, rdt); DIRC.cdir.normalize();
  controls.target.copy(DIRC.ct); camera.position.copy(DIRC.cdir).multiplyScalar(DIRC.cd).add(DIRC.ct);
}
// ---- the small live windows: each is its own camera rendered into a texture, drawn over the main picture ----
const insQ = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ depthTest: false, depthWrite: false }));
const insS = new THREE.Scene(); insS.add(insQ); const insO = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
let insTick = 0;
function dirInsets(list) {
  const host = $('#dirIns'); if (!host) return;
  while (DIRC.ins.length < list.length) {
    const el = document.createElement('button'); el.className = 'dins'; el.innerHTML = '<i></i><span></span>'; host.appendChild(el);
    const o = { el, cam: new THREE.PerspectiveCamera(40, 1.6, 0.02, 60), rt: null, key: '', fr: null, on: false, r: null, t: new THREE.Vector3(), p: new THREE.Vector3(), fresh: true };
    el.onclick = (e) => { e.stopPropagation(); const f = o.fr; if (!f) return; dirResume(); DIRC.pin = null; DIRC.prefer = { key: f.key, until: performance.now() + 10000 }; DIRC.mainKey = ''; DIRC.goal = null; DIRC.scanAt = 0; };
    DIRC.ins.push(o);
  }
  const want = new Set(list.map((f) => f.key)), free = DIRC.ins.filter((o) => !want.has(o.key));
  for (const f of list) { let o = DIRC.ins.find((x) => x.key === f.key); if (!o) { o = free.shift(); o.key = f.key; o.fresh = true; } o.fr = f; o.on = true; }
  for (const o of free) { o.on = false; o.key = ''; o.fr = null; }
  // under the alarm when it shows (it shares the top left corner)
  const al = $('#alarm'), top = (al.classList.contains('on') ? al.offsetTop + al.offsetHeight : innerWidth > 820 ? 0 : 40) + 10;
  host.style.top = top + 'px';
  for (const o of DIRC.ins) {
    o.el.classList.toggle('on', o.on);
    if (!o.on) { o.r = null; continue; }
    const s = o.el.querySelector('span'); if (s.textContent !== o.fr.label) s.textContent = o.fr.label;
    o.el.title = `${o.fr.label}: tap to watch it in the main view`;
    o.r = o.el.getBoundingClientRect();
    if (!o.r.width) { o.r = null; continue; }
    const pr = renderer.getPixelRatio(), w = Math.round(o.r.width * pr), h = Math.round(o.r.height * pr);
    if (!o.rt) o.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 }); else if (o.rt.width !== w || o.rt.height !== h) o.rt.setSize(w, h);
    o.cam.aspect = o.r.width / o.r.height; o.cam.updateProjectionMatrix();
  }
  const rs = DIRC.ins.filter((o) => o.on && o.r).map((o) => o.r), lb = $('#labels');
  const clip = rs.length ? `path(evenodd, "M0 0H${innerWidth}V${innerHeight}H0Z ${rs.map((r) => `M${r.left} ${r.top}h${r.width}v${r.height}h${-r.width}Z`).join(' ')}")` : '';
  if (lb.style.clipPath !== clip) lb.style.clipPath = clip;
}
function dirDraw() {
  const ok = dirOk();
  if (ok !== DIRC.ok) { DIRC.ok = ok; if (!ok) dirInsets([]); }
  if (!ok) return;
  const live = DIRC.ins.filter((o) => o.on && o.r && o.rt); if (!live.length) return;
  insTick++; const tn = Math.tan(THREE.MathUtils.degToRad(20));
  for (const o of live) {
    const f = o.fr, dist = 1.12 * Math.max(f.w / (2 * tn * o.cam.aspect), f.h / (2 * tn)), k = o.fresh ? 1 : 1 - Math.exp(-fxDt * 3);
    o.t.lerp(f.t, k); o.p.lerp(_dv.copy(f.d).multiplyScalar(dist).add(f.t), k); o.fresh = false;
    o.cam.position.copy(o.p); o.cam.lookAt(o.t);
    if (insTick % 2 === 0 || !o.drawn) { renderer.setRenderTarget(o.rt); renderer.render(scene, o.cam); o.drawn = true; }
  }
  renderer.setRenderTarget(null); renderer.setScissorTest(true);
  for (const o of live) {
    const r = o.r, y = innerHeight - r.bottom;
    renderer.setViewport(r.left, y, r.width, r.height); renderer.setScissor(r.left, y, r.width, r.height);
    insQ.material.map = o.rt.texture; renderer.render(insS, insO);
  }
  renderer.setScissorTest(false); renderer.setViewport(0, 0, innerWidth, innerHeight);
}
function randomOrder() {
  const avail = PRODS.filter((p) => freeCount(p) > 0); if (!avail.length) return null;
  const items = {}; const kinds = Math.min(avail.length, 1 + Math.floor(Math.random() * 2));
  for (let k = 0; k < kinds; k++) { const p = avail.splice(Math.floor(Math.random() * avail.length), 1)[0]; items[p] = Math.min(freeCount(p), 1 + Math.floor(Math.random() * 3)); }
  return items;
}
function sendRandom(source) { const it = randomOrder(); if (!it) return null; const r = submitOrder(it, source, W.post ? serveCopy(pickN(Object.keys(SERVE).filter((k) => k !== 'skewers'))) : null); return r.status === 201 ? r : null; }
function setSpeed(v) { speed = v; $('#speed').value = String(v); speedBtns(); }
function idleModule() { const busy = new Set(S.slots.filter((s) => s.sk || s.reserved).map((s) => s.m)); return S.mods.slice().reverse().find((m) => !busy.has(m) && !m.cold && !m.out); }
const STEPS = [
  { id: 'order', label: 'Send order', run() {
    const r = sendRandom('panel'); if (!r) return note('<b>No raw skewers left.</b> Tap <b>Restock fridge</b> first.');
    view('robot'); trailStart(r.body.id);
    note(`<b>Order ${r.body.id} in</b>: ${plural(r.body.skewers.length, 'skewer', 'skewers')}. Each one starts at its own time so the whole order finishes together. Then the fridge rack turns the nearest matching skewer to the top and the robot carries it to a free grill place.`);
  } },
  { id: 'rush', label: 'Lunch rush', run() {
    let n = 0, first = null; for (let k = 0; k < 4; k++) { const r = sendRandom('panel'); if (r) { n++; first ??= r.body.id; } }
    if (!n) return note('<b>No raw skewers left.</b> Tap <b>Restock fridge</b> first.');
    view('all'); trailStart(first, 'all'); // the first skewer's way to the fire, then the whole line again
    note(`<b>${n} orders at once.</b> The planner books grill places and start times, so when every place is busy, later skewers wait in the fridge instead of burning. Watch the robot work through the queue.`);
  } },
  { id: 'restock', label: 'Restock fridge', run() {
    const m = suggestedMix().out; let k = 0; for (const p of PRODS) if (m[p]) k += loadSkewers(p, m[p]);
    view('fridge'); if (curTab === 'status') renderStatus();
    note(k ? `<b>Staff loaded ${k} skewers</b> (${PRODS.filter((p) => m[p]).map((p) => m[p] + ' ' + p).join(', ')}), into any empty cradles. Each handle's code is read on the way in, so the racks know what sits where.` : '<b>The fridge is already full</b> for what has been selling. Send some orders first.');
  } },
  { id: 'flare', label: 'Flare-up', run() {
    const s = S.slots.find((x) => cooking(x.sk) && !x.m.out && x.flareT <= 0 && PRODUCTS[x.sk.product].fat > 0) || S.slots.find((x) => cooking(x.sk) && !x.m.out && x.flareT <= 0);
    if (!s) {
      if (!S.orders.some((o) => o.status === 'cooking') && !sendRandom('panel')) return note('<b>No raw skewers left.</b> Tap <b>Restock fridge</b> first.');
      if (ffPrev === null) ffPrev = speed; setSpeed(60); S.flarePending = true; view('grill');
      return note('<b>Nothing is on the fire yet.</b> Fast-forwarding until the first skewer is on a grill, then the flare-up starts by itself.');
    }
    S.flarePending = false; flareUp(s); view('grill', s.m.i);
    if (S.powerOff > 0) return note(`<b>Fat caught fire under ${s.sk.id}</b> on grill ${s.m.i + 1}, <b>and there is no power.</b> The lift cannot raise the skewer and no mist comes, so the flame burns under the food until the fat is gone.`);
    note(`<b>Fat caught fire under ${s.sk.id}</b> on grill ${s.m.i + 1}. The camera sees the flame, so that skewer's lift raises it 60 mm and a 1-second water mist (about 50 ml from the water tank) knocks the flame down. It drops back when the flame is gone.`);
  } },
  { id: 'ready', label: 'Skip to ready', run() {
    let o = S.orders.find((x) => x.status === 'cooking');
    if (!o) { const r = sendRandom('panel'); if (!r) return note('<b>No raw skewers left.</b> Tap <b>Restock fridge</b> first.'); o = S.orders.find((x) => x.id === r.body.id); }
    if (ffPrev === null) ffPrev = speed; setSpeed(60); running = true; playBtn();
    S.ffOrder = o; view('pass');
    note(`<b>Fast-forwarding at 60×</b> until ${o.id} is done. Finished skewers go to the heated pass, and its lights show which order is complete.`);
  } },
  { id: 'plate', label: 'Toppings', run() {
    if (!W.post) return note('<b>No toppings module on this line.</b> Fit it under <b>Build → Line</b>.');
    let o = S.orders.find((x) => x.status === 'plating') || S.orders.find((x) => x.status === 'cooking' && x.serve);
    if (!o) { const r = sendRandom('panel'); if (!r) return note('<b>No raw skewers left.</b> Tap <b>Restock fridge</b> first.'); o = S.orders.find((x) => x.id === r.body.id); }
    running = true; playBtn();
    if (o.status === 'cooking') {
      if (ffPrev === null) ffPrev = speed; setSpeed(60); S.ffOrder = o; view('pass');
      return note(`<b>Fast-forwarding at 60×</b> until ${o.id} comes off the fire. Then the camera moves to the toppings module and the speed drops so you can watch it plated as ${esc(serveName(o.serve))}.`);
    }
    setSpeed(5); view('post'); note(plateNote(o));
  } },
  { id: 'serve', label: 'Hand out', run() {
    const o = S.orders.find((x) => x.status === 'ready');
    if (!o) return note('<b>No order is ready yet.</b> Tap <b>Skip to ready</b>.');
    handOut(o); view(o.serve ? 'post' : 'pass');
    note(o.serve ? `<b>${o.id} handed out.</b> Its trays are taken from the pickup and the next tray moves up. With a lavash or packing module on the port, it would take the tray instead of a person.` : `<b>${o.id} handed out.</b> Its places on the pass are free again.`);
  } },
  { id: 'pileup', label: 'Nobody picks up', run() {
    if (S.noPickup) return handOutAll();
    S.noPickup = true; S.pileNext = S.t + 45; S.pileRed = false; S.pilePick = false; S.clearUntil = 0;
    let n = 0; for (let k = 0; k < 3; k++) if (sendRandom('panel')) n++;
    if (ffPrev === null) ffPrev = speed; setSpeed(60); running = true; playBtn();
    view(W.post ? 'post' : 'pass'); pileBtn();
    log(`Scenario: nobody takes finished orders out of the pass${W.post ? ' or the toppings pickup' : ''}. ${n} orders in, more keep coming.`);
    note(`<b>Nobody is taking orders out</b>${n ? '' : ' (and the fridge is empty — restock it)'}. At 60×, orders keep coming. Watch: ${W.post ? 'trays stay at the pickup, the belt backs up, plating stops, ' : ''}the pass fills, finished skewers wait on the grill, the grill fills with them and new orders run late. The <b>signal tower on the hood</b> turns amber, then <b>flashes red with the buzzer</b>, and a banner says what to do.`);
  } },
  { id: 'cold', label: 'Cold start', run() {
    if (S.powerOff > 0) return note(NO_POWER('The igniter and the fuel lift need it.'));
    if (S.airTrip) return note(AIR_HELD);
    const m = S.mods.find((x) => x.out) || idleModule(); if (!m) return note('<b>Every grill is cooking or already heating up.</b> Wait for an order to finish.');
    if (m.out) { coldFix(m); view('coal', m.i); return; }
    const t = restartHot(m); view('coal', m.i); note(t);
  } },
  { id: 'feed', label: 'Add charcoal', run() {
    if (S.powerOff > 0) return note(NO_POWER('The fuel lift and the ram need it.'));
    if (S.airTrip) return note(AIR_HELD);
    const m = S.mods.find((x) => !x.out && x.pre.state === 'idle' && x.ramT < 0 && x.ploughT < 0 && x.fuel > 0.2 && !x.kick);
    if (!m) { // every chamber already holds a batch: show the one furthest along instead of pretending to add another
      const on = S.mods.filter((x) => !x.out), b = on.find((x) => x.ploughT >= 0) || on.find((x) => x.ramT >= 0) || on.find((x) => x.pre.state === 'ready') || on.find((x) => x.pre.state === 'lighting');
      if (!b) return note('<b>No grill can take charcoal right now.</b> Each one is out or has an empty fuel drawer.');
      const g = `grill ${b.i + 1}`; peek(b.g, 4); view('feed', b.i);
      return note(`<b>A batch is already in on ${g}.</b> ${b.ploughT >= 0 ? 'The plough is sliding its glowing coals onto the bed right now.' : b.ramT >= 0 ? 'The ram is pushing it into the pre-burn chamber right now.' : b.pre.state === 'ready' ? 'It glows in the pre-burn chamber and waits: the plough slides it onto the bed when enough coal there has burnt away.' : 'It is lighting in the pre-burn chamber. Once it glows, and enough coal on the bed has burnt away, the plough slides it over.'} The chamber holds one batch at a time, so no more can go in now.`);
    }
    const full = m.E >= 0.75; m.ramT = 0; m.ramWhat = 'coal'; m.ramLift = 4.5;
    FX.focus(FX.boxOf(m.g, -0.18, 0.78, -0.56, 0.2, 1.18, -0.16), 6, 0xff8a1f); peek(m.g, 4); view('feed', m.i); log(`G${m.i + 1}: charcoal top-up started.`);
    note(`<b>Charcoal top-up on grill ${m.i + 1}.</b> The fuel lift carries cubes up from the drawer at the front, and the ram pushes a batch into the pre-burn chamber. Once it glows, the plough slides it onto the bed, so raw black coal never goes under the meat.${full ? ' This bed is still full, so the batch waits in the chamber until some coal has burnt away.' : ''} Staff refill the drawer from a bag at the front.`);
  } },
  { id: 'ash', label: 'Shake ash', run() {
    if (S.powerOff > 0) return note(NO_POWER("The grate's motor needs it."));
    const m = S.mods[0]; m.shakeClock = 240; FX.shake(m); peek(m.g, 3.2); view('ash', 0);
    note('<b>The grate shakes</b> and ash falls into this grill\'s own drawer at the front. It holds about 3 kg, days of cooking; a sensor says when to pull it out and empty it. Every grill has its own, so adding grills changes nothing.');
  } },
  { id: 'vegflame', label: 'Veg on flame', run() {
    let added = '';
    ownLine();
    if (!W.nL) { $('#flameG').value = '1'; localStorage.setItem('flameG', '1'); build(W.nG, W.nF, W.nT); added = `<b>This line had no flame grill, so G${W.nG} now is one</b> (Build → Line). `; }
    if (freeCount('veg') < 2) loadSkewers('veg', 4);
    const mode = flameCfg('veg').mode;
    const r = submitOrder({ veg: 2 }, 'panel', null, { veg: true });
    if (r.status !== 201) return note('<b>No raw veg skewers left.</b> Tap <b>Restock fridge</b> first.');
    const fm = S.mods.find((m) => m.flameKit); view('grill', fm.i); trailStart(r.body.id);
    fm.flameNote = mode !== 'off';
    if (mode === 'off') return note(`${added}<b>Veg is set to never go on the flame</b> (Recipes → Veg → Open flame), so these two cook on the coals.`);
    note(`${added}<b>2 veg skewers for the open flame.</b> They go to G${fm.i + 1}, the grill marked <b>flame</b>. As the robot sets off, a gate lets ~${FL.dose} g of wood pellets from the drawer into the fuel lift; ${thrOn(fm) ? 'the skewer places rise out of the way and the <b>pellet thrower</b> flings them over the bed' : 'the <b>ram and plough</b> push them onto the coals (first design: they only reach the back half)'}. Each pellet catches only on hot coals, in ~20 s, and flames ~3 min where it lies. No water mist on food in its flame phase; other food on that grill lifts out. The burnt pellets leave embers that join the coal bed.`);
  } },
  { id: 'care', label: 'Refill & empty', run() {
    // shown one job after another: ash drawers first, then the fuel drawers under them, grill by grill; the water jug meanwhile
    S.mods.forEach((m) => { m._waitA = m.i * 0.3; m._wait = 3.1 + m.i * 0.3; });
    S.mods.forEach((m) => { emptyAsh(m); topUpFuel(m); if (m.flameKit) refillPellets(m); m._wait = m._waitA = 0; }); refillWater();
    view('care'); if (curTab === 'status') renderStatus();
    note(`<b>Daily care, all from the front:</b> pull out each grill's fuel drawer and tip in a bag of charcoal${W.nL ? ' (and wood pellets on the pellet side of a flame grill)' : ''}, pull out its ash drawer and empty it, and top up the water tank${VAR.ctl === 'cabinet' ? ' in the control cabinet' : ' under the pass'} (or plumb it in). Nobody has to reach behind the line.`);
  } },
  { id: 'exhaust', label: 'Exhaust fails', run() {
    if (S.airTrip) return note(`<b>The airflow switch has already tripped.</b> Tap <b>Exhaust back on — reset</b> in the alarm to bring the restaurant's exhaust back and restart.`);
    HEAT.setVenue(0); S.afsDemo = true; if (!heatOn) heatSet(true, true);
    if (speed > 5) setSpeed(5); running = true; playBtn(); view('hood');
    log("Scenario: the restaurant's exhaust fan stops.");
    note(`<b>The restaurant's exhaust fan has stopped.</b> Only a weak draft goes up their duct, so the smoke rolls out under the hood. Our airflow switch on the collar now reads ${HEAT.pv(false).toFixed(3)}" WC, under the ${HEAT.AFS.open.toFixed(2)}" it needs. If that lasts ${AFS_DELAY} s, it trips.`);
  } },
  { id: 'drench', label: 'Emergency water', run() {
    if (S.powerOff > 0) { log('⚠ Emergency water asked for with no power: the pump and the electric valves are dead.'); return note(DRENCH_OFF()); }
    const m = idleModule(); if (!m) return note('<b>Every grill is busy.</b> The demo floods only an idle grill so no order is lost. Try again when one is free.');
    if (!drench(m)) return note('<b>The water tank is empty.</b> Tap <b>Refill & empty</b> first.');
    view('grill', m.i); if (curTab === 'status') renderStatus();
    note(`<b>Grill ${m.i + 1}: fire out of control.</b> The controller lifts the skewers and opens the emergency valve: about ${NEED} L flood the coals, which takes the pump about ${Math.round(m.drenchT)} s. ${hasPress() ? 'With no power, staff pull the red lever at the front instead.' : 'This needs power: the pump and the valve are electric.'} Then empty the ash drawer and tap <b>Cold start</b>.`);
  } },
];
function pileBtn() {
  const b = $('[data-step="pileup"]'); if (!b) return; const on = !!S?.noPickup;
  b.classList.toggle('live', on); b.querySelector('b').textContent = on ? 'Staff back' : 'Nobody picks up';
  b.querySelector('span').textContent = on ? 'Running now. Tap to bring staff back and hand out everything waiting.' : STEP_DESC.pileup;
  b.querySelector('i').innerHTML = on ? STOP_SVG : PLAY_SVG;
}
const STEP_DESC = {
  order: 'One random order goes in; the robot fetches its skewers from the fridge.',
  rush: 'Four orders at once; the planner queues whatever does not fit on the fire.',
  ready: 'Fast-forward until the latest order comes off the fire.',
  plate: 'A finished order is laid in a tray and dosed with toppings and sauce.',
  serve: 'Staff take a ready order and its places free up.',
  pileup: 'Orders keep coming and nobody takes them, until the line jams and the alarm goes off.',
  flare: 'Fat catches fire; the skewer lifts and a water mist knocks the flame down.',
  vegflame: 'Two veg skewers go over open flame from wood pellets.',
  cold: 'A grill lights its charcoal from cold; a hot one is put out with water first.',
  feed: 'The fuel lift pushes fresh charcoal onto the bed.',
  ash: 'The grate shakes ash down into the drawer.',
  drench: 'A fire out of control is flooded with 3 L of water.',
  exhaust: "The restaurant's fan stops; our airflow switch holds every fire and sounds the alarm.",
  restock: 'Staff load raw skewers into the empty cradles.',
  care: 'The daily jobs: charcoal, ash, water, pellets.',
};
const TRY_GROUPS = [['Orders', ['order', 'rush', 'ready', 'plate', 'serve', 'pileup']], ['Fire', ['flare', 'vegflame', 'cold', 'feed', 'ash', 'drench', 'exhaust']], ['Supplies', ['restock', 'care']]];
function renderTry() {
  if (!W) return;
  let h = `<div class="hero"></div><p class="taphint"><svg viewBox="0 0 24 24"><path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V11m0-1.5a1.5 1.5 0 0 1 3 0V12m0-1a1.5 1.5 0 0 1 3 0v4a6 6 0 0 1-6 6h-.6a5 5 0 0 1-4-2L5 15.5a1.5 1.5 0 0 1 2.4-1.8L9 15.5V11"/></svg>Tap any part or skewer in the 3D picture to see what it is.</p>`;
  for (const [g, ids] of TRY_GROUPS) {
    const list = ids.filter((id) => id !== 'plate' || W.post).map((id) => STEPS.find((x) => x.id === id));
    h += `<h3>${g}</h3><div class="steps">` + list.map((x) => `<button data-step="${x.id}"><b>${x.label}</b><span>${STEP_DESC[x.id]}</span><i>${PLAY_SVG}</i></button>`).join('') + '</div>';
  }
  $('#tab-try').innerHTML = h;
  $('#tab-try').querySelectorAll('button[data-step]').forEach((b) => b.onclick = () => { if (tour) tourEnd(); trailEnd(); dirResume(); STEPS.find((x) => x.id === b.dataset.step).run(); });
  tourBtn(); pileBtn();
}
function plateNote(o) {
  const sv = o.serve, list = [...sv.t, ...sv.s, ...sv.c].map((id) => ING[id].name.toLowerCase());
  return `<b>${o.id} is being plated</b> as ${esc(serveName(sv))}. The robot lays each skewer in the strip cradle, a pusher slides the pieces off the tip into a paper tray (3 skewers a tray), and the empty skewer drops into the bin. The tray then stops under each station it needs (${esc(list.join(', '))}); a scale under the stop weighs every dose. It waits at the pickup with its number on the display.`;
}
// ---- "Run the full process": one tap plays every phase in order, camera following ----
var tour = null;
const TOUR_STEPS = ['Stock the fridge', 'An order comes in', 'On the grill', 'A flare-up', 'Fresh charcoal', 'Ash', 'To the pass', 'Toppings'];
function tourNote(html) { note(`<span class="tourN">Step ${tour.k} of ${tour.n}</span> ${html}`); }
function tourStage(k, dwell = 8) { tour.k = k; tour.wait = null; tour.next = performance.now() + dwell * 1000; }
// the "Watch it work" card: an invitation at rest; during the run it shows which step is playing, with Next and Stop
var heroSig = '';
function tourHero() {
  const el = $('#tab-try .hero'); if (!W) return;
  const held = !!tour && tourHeld(), waiting = !!tour?.wait && !held, fast = waiting && speed >= 60, sig = tour ? `${tour.k}|${tour.n}|${waiting}|${fast}|${held}` : 'idle|' + !!W.post;
  if (sig === heroSig && el.firstChild) return; heroSig = sig;
  { const d = $('#tourNextD'); d.disabled = fast; d.textContent = held ? 'Carry on' : fast ? 'Fast…' : waiting ? 'Faster' : 'Next'; d.title = held ? 'The run is paused with the machine. Tap to carry on' : fast ? 'Fast-forwarding until the machine is done' : waiting ? 'Fast-forward until the machine is done with this step' : 'Go on to the next step of the run'; }
  if (!el) return;
  el.classList.toggle('run', !!tour);
  if (!tour) {
    el.innerHTML = `<h2>Watch it work</h2><p>One order from the fridge to the fire to the pass${W.post ? ' and the toppings' : ''}, in ${W.post ? 8 : 7} steps. The camera follows and a caption explains each one.</p><button id="tourBtn2">${PLAY_SVG}Run full process</button>`;
    $('#tourBtn2').onclick = tourStart; return;
  }
  const k = Math.max(1, tour.k);
  el.innerHTML = `<div class="tk">Step ${k} of ${tour.n}${held ? ' · paused' : ''}</div><h2>${TOUR_STEPS[k - 1]}</h2><div class="tsegs" aria-hidden="true">${Array.from({ length: tour.n }, (_, i) => `<i class="${i < k - 1 ? 'done' : i === k - 1 ? 'now' : ''}"></i>`).join('')}</div>
    <div class="hb"><button id="tourNext" ${fast ? 'disabled' : ''}>${held ? 'Carry on' : fast ? 'Fast-forwarding…' : waiting ? 'Speed this up' : k >= tour.n ? 'Finish' : 'Next step'}${fast ? '' : CHEV}</button><button id="tourBtn2" class="on">${STOP_SVG}Stop</button></div>`;
  $('#tourBtn2').onclick = tourStart; $('#tourNext').onclick = tourNext;
}
// Next: go on at once; while the run waits for the machine (cooking, plating) it fast-forwards instead
// paused (play button, or the exploded view): the run holds its step with the machine, and Next carries on
function tourHeld() { return !running || !!explodeTarget; }
function tourNext() { if (!tour) return; if (tourHeld()) { if (explodeTarget) $('#explode').click(); running = true; playBtn(); heroSig = ''; tourTick(); return; } if (tour.wait) { setSpeed(60); running = true; playBtn(); tourHero(); return; } tour.next = 0; tourTick(); }
function tourBtn() {
  const b = $('#tourBtn'); b.innerHTML = tour ? STOP_SVG + 'Stop<span> the run</span>' : 'Run full process'; b.classList.toggle('on', !!tour);
  document.body.classList.toggle('touring', !!tour);
  heroSig = ''; tourHero();
}
// the run ends on the whole line, wherever its last step had the camera
function tourEnd(html) { const t = tour; tour = null; tourBtn(); if (t) { setSpeed(t.speed0); view('all'); } if (html) note(html); else if (t) noteHide(); }
function tourStart() {
  if (tour) return tourEnd('<b>Full process stopped.</b>');
  S.ffOrder = null; S.flarePending = false; if (ffPrev !== null) { setSpeed(ffPrev); ffPrev = null; }
  if (explodeTarget) $('#explode').click();
  running = true; playBtn();
  tour = { k: 0, n: W.post ? 8 : 7, speed0: speed, o: null, next: 0, wait: null }; setSpeed(10);
  // on a phone the sheet folds away so the machine has the screen; the caption and the dock's Stop stay
  if (innerWidth <= 820 && !$('#panel').classList.contains('min')) setPanelMin(true);
  const m = suggestedMix().out; let n = 0; for (const p of PRODS) if (m[p]) n += loadSkewers(p, m[p]);
  view('fridge'); if (curTab === 'status') renderStatus();
  tourStage(1); tourBtn();
  tourNote(n ? `<b>Staff load ${n} raw skewers</b> into any empty cradles in the fridge (0–4 °C). Each handle's code is read on the way in, so the racks know what sits where.` : '<b>The fridge is stocked.</b> Staff load raw skewers into any empty cradle and the racks remember where each one sits.');
}
function tourTick() {
  if (!tour) return;
  const now = performance.now();
  if (tourHeld()) { if (!tour.heldAt) tour.heldAt = now; tourHero(); return; }
  if (tour.heldAt) { tour.next += now - tour.heldAt; tour.heldAt = 0; }
  tourHero();
  const o = tour.o;
  if (o && !S.orders.includes(o)) return tourEnd('<b>Full process stopped</b> because the line was rebuilt.');
  if (tour.wait) { if (!tour.wait()) return; tour.wait = null; setSpeed(10); tour.next = Math.max(tour.next, performance.now() + (tour.slow ? 6000 : 3000)); tour.slow = false; }
  if (performance.now() < tour.next) return;
  switch (tour.k) {
    case 1: {
      const r = sendRandom('panel'); if (!r) return tourEnd('<b>No raw skewers left</b>, so the full process stopped.');
      tour.o = S.orders.find((x) => x.id === r.body.id); view('robot'); tourStage(2);
      tourNote(`<b>Order ${r.body.id} comes in</b>: ${plural(r.body.skewers.length, 'skewer', 'skewers')}. ${r.body.skewers.length > 1 ? 'Each starts at its own time so the whole order finishes together. ' : ''} The fridge rack turns the nearest matching skewer to the top and the robot carries it to a free grill place.`);
      tour.wait = () => S.slots.some((x) => x.sk && tour.o.sk.includes(x.sk)); setSpeed(30);
      return;
    }
    case 2: {
      const sl = S.slots.find((x) => x.sk && o.sk.includes(x.sk)); view('grill', sl ? sl.m.i : 0); tourStage(3);
      return tourNote(`<b>The first skewer is on the grill.</b> It turns over the charcoal bed while the controller keeps the bed at its target heat. The tag over each skewer shows how far it has cooked.`);
    }
    case 3: tourStage(4); STEPS.find((x) => x.id === 'flare').run(); return tourNote(noteHtml);
    case 4: tourStage(5); STEPS.find((x) => x.id === 'feed').run(); return tourNote(noteHtml);
    case 5: tourStage(6, 6); STEPS.find((x) => x.id === 'ash').run(); return tourNote(noteHtml);
    case 6: {
      view('pass'); tourStage(7);
      if (o.status === 'cooking') { setSpeed(60); tour.wait = () => o.status !== 'cooking'; }
      return tourNote(`<b>Fast-forwarding at 60×</b> until ${o.id} is done. Finished skewers move to the heated pass, and its lights show when the whole order is complete.`);
    }
    case 7: if (o.serve && o.status === 'plating') {
      view('post'); tourStage(8, 4); setSpeed(5); tour.wait = () => o.status !== 'plating';
      tour.slow = true;
      return tourNote(plateNote(o));
    } // falls through: nothing to plate
    case 8: {
      if (o.status === 'ready') handOut(o);
      return tourEnd(`<span class="tourN">Done</span> <b>${o.id} handed out</b>${o.serve ? ' from the toppings pickup' : ' and its places on the pass are free again'}. That is the whole cycle: fridge → robot → grill → charcoal and ash → pass${o.serve ? ' → toppings' : ''}.`);
    }
  }
}
$('#tourBtn').onclick = tourStart; $('#tourNextD').onclick = tourNext;

// ---------------- operator alarm (alarm.js): when must a person act, and what should they do ----------------
const alarm = makeAlarm({ el: $('#alarm'), edge: $('#alarmEdge'), onChange: alarmChanged });
function alarmChanged() { lampUI(); const b = $('#soundBtn'); b.classList.toggle('on', !alarm.muted); b.title = alarm.muted ? 'The alarm is silent on this device. Tap to hear the buzzer and chime.' : 'The buzzer and chime play on this device. Tap to mute them.'; }
$('#soundBtn').onclick = (e) => { e.stopPropagation(); alarm.setMute(!alarm.muted); };
alarmChanged();
function showCam(kind, mi = 0) {
  if ($(`#cam option[value="${kind}"]`)) $('#cam').value = kind; const dx = mi * (kind === 'fridge' ? DIM.wM : DIM.wG);
  if (dirOk()) { dirResume(); dirPin(kind, dx, 10); } else setCam(kind, false, dx);
}
// after emergency water the food over that grill is soaked and covered in ash: staff take it off and bin it, and each
// order it belonged to gets a fresh raw skewer from the fridge (with none left, the order goes out one skewer short)
const soaked = (m) => S.slots.filter((x) => x.m === m && x.sk && !x.sk.unloading);
const underdone = () => S.slots.filter((x) => x.sk?.failed && !x.m.out);
const clearGrill = (m) => binSkewers(soaked(m), 'spoilt by the emergency water');
function binSkewers(slots, why) {
  const gone = [], short = [], dropped = [];
  for (const s of slots) {
    const sk = s.sk; s.sk = null; sk.slot = null; s.flareT = 0;
    sk.state = 'discarded'; sk.obj.visible = false; sk.obj.userData.merged.geometry.dispose(); gone.push(sk);
    const ord = sk.order; if (!ord || ord.status !== 'cooking') continue;
    const i = ord.sk.indexOf(sk), fresh = inFridge(sk.product).find((x) => x.state === 'mag');
    if (fresh) {
      Object.assign(fresh, { order: ord, state: 'queued', startAt: S.t }); ord.sk[i] = fresh;
      ord.readyAt = Math.max(ord.readyAt, S.t + 600 + cookTime(sk.product, flameFor(sk.product, ord)));
    } else { ord.sk.splice(i, 1); short.push(ord); if (!ord.sk.length) dropped.push(ord); }
  }
  for (const o of dropped) { S.orders.splice(S.orders.indexOf(o), 1); log(`${o.id} cancelled: its skewers were ${why} and the fridge has no more ${o.items.map((x) => x.product).join(' or ')}.`); }
  for (const o of new Set(short)) if (!dropped.includes(o)) checkOrder(o);
  if (selSkewer && gone.includes(selSkewer)) selClear();
  if (gone.length) { log(`${gone.length} skewer${gone.length > 1 ? 's' : ''} ${why}: taken off by staff and thrown away.`); renderOrders(); }
  return { n: gone.length, short: short.length, dropped: dropped.length };
}
const AIR_HELD = '<b>The airflow switch is holding every fire.</b> No grill can light while the restaurant\'s exhaust is not pulling. Get it running, then tap <b>Exhaust back on — reset</b>.';
function coldFix(m, quiet) {
  if (S.powerOff > 0) { note('<b>There is no power yet.</b> The igniter and the fuel lift need it. Tap <b>Power back</b> first, then cold start.'); return false; }
  if (S.airTrip) { note(AIR_HELD); return false; }
  if (m.drenchT > 0) { if (!quiet) note(`<b>Water is still running onto grill ${m.i + 1}.</b> Wait until it stops.`); return false; }
  if (smoul(m)) { // only partly wet: never light over coals that still smoulder
    const l = NEED - m.wet;
    if (!drench(m)) { if (!quiet) note(`<b>Grill ${m.i + 1} still smoulders and the water tank is empty.</b> Refill the water first.`); return false; }
    m.relight = RELIGHT_S; if (!quiet) { showCam('coal', m.i); note(`<b>Grill ${m.i + 1} is only partly wet, so it is put out fully first.</b> The pump adds about ${L1(l)} (about ${Math.round(m.drenchT)} s). Staff then wait for it to cool, clear it and empty the ash drawer (about ${RELIGHT_S / 60} minutes of machine time), and the cold start begins.`); }
    return { n: 0, wait: true };
  }
  const c = clearGrill(m);
  emptyAsh(m); coldStart(m); if (!quiet) showCam('coal', m.i);
  if (!quiet) note(`<b>Grill ${m.i + 1} is starting from cold.</b> ${c.n ? (c.n > 1 ? `Staff took the ${c.n} soaked skewers off and threw them away; ` : 'Staff took the soaked skewer off and threw it away; ') + (c.short ? 'the fridge was short, so some orders go out with fewer skewers. ' : c.n > 1 ? 'their orders get fresh ones from the fridge. ' : 'its order gets a fresh one from the fridge. ') : ''}Ash drawer emptied. The ram feeds charcoal, the igniter lights it and the bed is back at cooking heat in about 10 minutes of machine time.`);
  return c;
}
function coldFixAll(ms) {
  if (S.powerOff > 0 || S.airTrip) return coldFix(ms[0]);
  const wet = ms.filter(smoul), l = wet.length ? NEED - wet[0].wet : 0, rs = ms.map((m) => coldFix(m, true)); showCam('coal', ms[0].i);
  if (wet.length) return note(rs.includes(false) ? '<b>Some grills still smoulder and the water tank is empty.</b> Refill the water first.'
    : `<b>${wet.length === 1 ? 'One grill is' : wet.length + ' grills are'} only partly wet, so ${wet.length === 1 ? 'it is' : 'they are'} put out fully first.</b> The pump adds about ${L1(l)} to each (about ${Math.round(l * wet.length / FLOW.pump)} s in all). Staff then wait for the beds to cool, clear them and empty the ash drawers (about ${RELIGHT_S / 60} minutes of machine time), and the cold starts begin.`);
  const n = rs.reduce((a, c) => a + (c.n || 0), 0);
  note(`<b>${ms.length} grills are starting from cold.</b> ${n ? `Staff took ${n} soaked skewers off and threw them away; their orders get fresh ones from the fridge. ` : ''}Ash drawers emptied. Each grill's ram feeds charcoal and its igniter lights it; cooking heat is back in about 10 minutes of machine time.`);
}
const WATER_CAP_POS = new THREE.Vector3(TANK.cap[0], TANK.cap[1], DIM.depthF + 0.012); // the blue filler cap at the front of the water bay
const refillWater = () => {
  const L = WATER_CAP - S.water; S.water = WATER_CAP; S.waterWarned = false; log(`Water tank refilled (${WATER_CAP} L).`);
  if (L >= 0.5) { FX.water(W.ctl, WATER_CAP_POS); peek(W.ctl, 4); }
  return L < 0.5 ? `<b>The water tank is already full</b> (${WATER_CAP} L).` : `<b>Water tank refilled.</b> ${Math.round(L)} L added, ${WATER_CAP} L in the tank: enough to mist about ${Math.round(WATER_CAP / 0.05)} flare-ups or put out ${Math.floor(WATER_CAP / NEED)} fires.`;
};
function alerts() {
  if (!S || !W) return [];
  const A = [], G = (m) => 'G' + (m.i + 1), pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const red = (o) => A.push({ lvl: 'red', ...o }), amber = (o) => A.push({ lvl: 'amber', ...o });
  if (S.powerOff > 0) red({ id: 'power', dark: true, cam: 'control', title: 'Power cut — the whole line has stopped',
    todo: (!hasPress() ? 'Keep people back: no water can reach the fires. The beds cool below cooking heat in a few minutes, but the coals smoulder for hours. ' : !S.valveOpen ? 'Pull the red hand valve at the water bay to flood the fires. ' : S.mods.some((m) => m.drenchT > 0) ? `The hand valve is open: stored water is running onto every grill. ` : S.mods.some(smoul) ? `The stored water is used up: each grill got about ${L1(wetAvg())} of the ${NEED} L it needs. The coals are only partly wet and still smoulder, so smoke and carbon monoxide keep coming. Keep people back and air the room. ` : S.mods.some((m) => m.out) ? 'The hand valve put the fires out. ' : 'The hand valve is open, but the stored water had not been refilled yet, so nothing reached the fires. Keep people back. ') + 'On the real line the signal tower and its buzzer go dark too — they run on the line\'s 24 V.',
    fix: { label: 'Power back', fn: () => { S.powerOff = 0.001; powerHold = 0; const o = S.mods.filter((m) => m.out).length, part = S.mods.some((m) => m.out && m.wet < NEED - 0.01); return `<b>Power is back.</b> The robot, blowers, lifts and fridges run again.${o ? ` ${o === 1 ? 'One grill' : o + ' grills'} ${part ? (o === 1 ? 'is only partly wet and has' : 'are only partly wet and have') + ' to be put out fully first, then' : (o === 1 ? 'was' : 'were') + ' put out with water and'} ${o === 1 ? 'needs' : 'need'} a cold start before ${o === 1 ? 'it cooks' : 'they cook'} again.` : ''}`; } } });
  if (S.airTrip && !(S.powerOff > 0)) red({ id: 'airflow', cam: 'hood', title: 'No exhaust airflow — every fire is held',
    todo: `Our switch reads ${(S.afsPv ?? 0).toFixed(2)}" WC (needs ${HEAT.AFS.open.toFixed(2)}"): the restaurant's exhaust has stopped, so smoke and carbon monoxide come into the room. Blowers and feeding are stopped, but the beds still smoulder. Check their fan and breaker; if smoke builds up, flood the fires (Emergency water). Reset once it runs again.`,
    fix: { label: 'Exhaust back on — reset', fn: airReset } });
  const und = underdone();
  if (und.length) { const u = und[0].sk; red({ id: 'under-' + und.map((x) => x.sk.id).join(), cam: 'grill', mi: und[0].m.i, title: und.length > 1 ? `${und.length} skewers undercooked — do not serve` : `${G(und[0].m)}: ${PRODUCTS[u.product].name.toLowerCase()} undercooked — do not serve`,
    todo: `${und.length > 1 ? 'They' : 'It'} ran out of time below the safe core temperature (${u.id}: about ${Math.round(u.core)} °C, needs ${PRODUCTS[u.product].target} °C). The robot leaves ${und.length > 1 ? 'them' : 'it'} parked high and the order waits. Take ${und.length > 1 ? 'them' : 'it'} off by hand and throw ${und.length > 1 ? 'them' : 'it'} away; the order gets fresh skewers from the fridge.`,
    fix: { label: 'Throw away and cook fresh', fn: () => { const c = binSkewers(underdone(), 'undercooked'); return `<b>Staff threw ${pl(c.n, 'undercooked skewer')} away.</b> ${c.short ? 'The fridge was short, so an order goes out with fewer skewers.' : 'The robot fetches fresh ones from the fridge, so the order is late but safe.'}`; } } }); }
  for (const m of S.mods) if (m.flood?.src === 'pump' && !(m.relight > 0)) red({ id: 'wetting' + m.i, cam: 'grill', mi: m.i, title: `${G(m)}: emergency water running`, todo: `The skewers are up and the pump floods the coals: about ${Math.max(1, Math.round(m.drenchT))} s to go. Keep people back from the steam.` });
  // only partly flooded: these coals are still alight. With no power the power alarm says it, there is nothing to tap yet
  const smo = S.powerOff > 0 ? [] : S.mods.filter((m) => smoul(m) && !(m.relight > 0));
  if (smo.length) red({ id: 'smoulder-' + smo.map((m) => m.i).join(), cam: 'grill', mi: smo[0].i, title: `${smo.length === 1 ? G(smo[0]) : smo.length === S.mods.length ? 'All ' + smo.length + ' grills' : smo.map(G).join(', ')}: partly wet, still smouldering`, todo: `Only about ${L1(smo[0].wet)} of the ${NEED} L a full bed needs reached the coals. They still give off smoke and carbon monoxide. Put ${smo.length === 1 ? 'it' : 'them'} out fully before any restart.`, fix: { label: 'Put out fully and restart', fn: () => (smo.length === 1 ? coldFix(smo[0]) : coldFixAll(smo)) } });
  const outs = S.mods.filter((m) => m.out && !smoul(m) && !(m.drenchT > 0) && !(m.relight > 0)), wet = outs.reduce((a, m) => a + soaked(m).length, 0);
  const wetTxt = wet ? (wet > 1 ? `Take the ${wet} soaked skewers off and throw them away (steam and ash spoil the food; their orders get fresh ones from the fridge), empty ` : 'Take the soaked skewer off and throw it away (steam and ash spoil the food; its order gets a fresh one from the fridge), empty ') : 'Empty ';
  if (outs.length === 1) { const m = outs[0]; red({ id: 'out' + m.i, cam: 'grill', mi: m.i, title: `${G(m)}: fire out`, todo: `Emergency water put ${G(m)} out. ${wetTxt}its ash drawer, then cold start it. Its skewer places stay unused until then.`, fix: { label: (wet ? 'Clear and cold start ' : 'Cold start ') + G(m), fn: () => coldFix(m) } }); }
  else if (outs.length) red({ id: 'out-' + outs.map((m) => m.i).join(), cam: 'grill', mi: outs[0].i, title: `${outs.length === S.mods.length ? 'All ' + outs.length + ' grills' : outs.map(G).join(', ')}: fires out`, todo: `Emergency water put the fires out. ${wetTxt}the ash drawers, then cold start the grills. No food can cook on them until then.`, fix: { label: `${wet ? 'Clear and cold start' : 'Cold start'} all ${outs.length}`, fn: () => coldFixAll(outs) } });
  for (const m of S.mods) if (m.relight > 0) amber({ id: 'relight' + m.i, quiet: true, cam: 'coal', mi: m.i, title: `${G(m)}: put out, restarting`, todo: `${m.drenchT > 0 ? 'Water is running onto the coals. Then staff' : 'Staff'} wait for the wet bed to cool, clear it and empty the ash drawer. The cold start begins in ${mmss(m.relight)}.` });
  for (const m of S.mods) {
    const f = S.slots.filter((x) => x.m === m && x.flareT > 0 && x.sk); if (!f.length) continue;
    if (S.powerOff > 0) { red({ id: 'flare-dead' + m.i, dark: true, cam: 'grill', mi: m.i, title: `Flare-up on ${G(m)} with no power`, todo: 'The lift and the mist are dead, so the fat burns off under the food. Keep people back.' }); continue; }
    if (f.some((x) => !x.flareWet)) red({ id: 'flare-dry' + m.i, cam: 'grill', mi: m.i, title: `Flare-up on ${G(m)} and no water for the mist`, todo: 'The lift raised the skewer, but without water the flame is not knocked down. Refill the water tank now.', fix: { label: 'Refill water', fn: refillWater } });
    else amber({ id: 'flare' + m.i, quiet: true, cam: 'grill', mi: m.i, title: `Flare-up on ${G(m)} — handled`, todo: `The camera saw the flame under ${f[0].sk.id}: the skewer was lifted 60 mm and misted with about 50 ml of water. Nothing to do; the tower goes back to green when the flame is out.` });
  }
  const used = passUsed(), N = passN(), wait = waitingOnGrill(), ready = readyOrders();
  const maxWait = wait.reduce((a, x) => Math.max(a, x.sk.waitT || 0), 0), oldest = ready.reduce((a, o) => Math.max(a, S.t - o.readyT), 0);
  const late = S.orders.filter((o) => o.status === 'cooking' && S.t > o.readyAt + 60);
  const hand = { label: ready.length ? `Hand out ${pl(ready.length, 'ready order')}` : 'Hand out ready orders', fn: () => handOutAll() };
  const lateTxt = late.length ? `, and ${pl(late.length, 'order')} ${late.length > 1 ? 'are' : 'is'} running late` : '';
  if (passStuck() && maxWait > 15 && (ready.length || used >= N)) red({ id: 'pass-full', cam: 'pass', title: `${used >= N ? 'Pass full' : 'No room on the pass'} — ${pl(wait.length, 'finished skewer')} stuck on the grill`, todo: `Take the ready orders out${W.post ? ' of the toppings pickup' : ' of the pass'}${ready.length ? ` (${ready.length} waiting, oldest ${mmss(oldest)})` : ''}. Until there is room the robot cannot unload: finished skewers stay on the grill, parked high so they don't burn, but they dry out${lateTxt}.`, fix: hand });
  if (stuckTrays().length) red({ id: 'pickup-full', cam: 'post', title: 'Toppings pickup full — plating has stopped', todo: `Take the ready trays from the pickup${ready.length ? ` (${pl(ready.length, 'order')}, oldest ${mmss(oldest)})` : ''}. The belt has backed up, so no new tray is filled and finished skewers pile up on the pass${lateTxt}.`, fix: hand });
  for (const m of S.mods) if (m.fuel < 0.2) red({ id: 'fuel-out' + m.i, cam: 'coal', mi: m.i, title: `${G(m)} out of charcoal`, todo: `The bed is dying down. Pull out ${G(m)}'s fuel drawer at the front and tip in a bag of charcoal.`, fix: { label: 'Top up ' + G(m), fn: () => topUpFuel(m) } });
  for (const m of S.mods) if (m.ash >= ASH_CAP * 0.98) red({ id: 'ash-full' + m.i, cam: 'coal', mi: m.i, title: `${G(m)} ash drawer full`, todo: `The grate cannot shake ash out any more. Pull out ${G(m)}'s ash drawer at the front and empty it.`, fix: { label: 'Empty ' + G(m), fn: () => emptyAsh(m) } });
  const flWait = S.orders.flatMap((o) => o.sk).filter((sk) => sk.flameWaitSince != null && sk.state === 'queued');
  for (const m of S.mods) if (m.flameKit) {
    const pel = { label: 'Refill pellets ' + G(m), fn: () => refillPellets(m) };
    if (m.pellets < 0.02 && (flameNeed(m) > 0 || flWait.length)) red({ id: 'pel-out' + m.i, cam: 'coal', mi: m.i, title: `${G(m)} out of wood pellets`, todo: `Food set for the open flame is ${flWait.length ? 'waiting' : 'cooking without it'}. Pull out ${G(m)}'s fuel drawer at the front and fill the pellet side (left, about 4 kg).`, fix: pel });
    else if (m.pellets < 0.5) amber({ id: 'pel-low' + m.i, cam: 'coal', mi: m.i, title: `${G(m)} wood pellets low (${kgTxt(m.pellets)})`, todo: `Fill the pellet side of ${G(m)}'s fuel drawer before the next flame order.`, fix: pel });
  }
  const flW = flWait.filter((sk) => S.t - sk.flameWaitSince > 60);
  if (flW.length) amber({ id: 'flame-wait', cam: 'grill', mi: S.mods.find((m) => m.flameKit)?.i ?? 0, title: `${pl(flW.length, 'skewer')} waiting for a flame place`, todo: 'Every place on the flame grill is busy, so they wait in the fridge and go on as soon as one frees up. To cook them on the coals instead, change “No free flame place” in Recipes.', fix: { label: 'Cook them on the coals', fn: () => { FL.noFree = 'coals'; saveFL(); log('Setting: no free flame place → cook on the coals.'); return '<b>Setting changed:</b> when every flame place is busy, flame food now cooks on the coals instead of waiting. Change it back under Recipes → Open flame on this line.'; } } });
  if (S.water < 0.5) red({ id: 'water-empty', cam: 'water', title: 'Water tank empty', todo: 'Flare-ups cannot be misted and emergency water cannot put a fire out. Refill the tank.', fix: { label: 'Refill water', fn: refillWater } });
  const P = S.post;
  if (P && !P.traysLeft && P.queue.length) red({ id: 'trays', cam: 'post', title: 'Toppings: out of paper trays', todo: 'Load a stack of trays into the magazine (front door, left). Plating waits until then.', fix: { label: 'Load trays', fn: () => refillPost('trays') } });
  if (P && P.bin >= POST.binCap) red({ id: 'bin', cam: 'post', title: 'Used-skewer bin full', todo: 'Pull the bin out at the front and empty it — no more skewers can be stripped until then.', fix: { label: 'Empty the bin', fn: () => refillPost('bin') } });
  if (!A.some((a) => a.id === 'pass-full') && used >= N - 3 && ready.length) amber({ id: 'pass-filling', cam: 'pass', title: `Pass ${used} of ${N} full — hand out ready orders`, todo: `${pl(ready.length, 'ready order')} waiting, oldest ${mmss(oldest)}. Once the pass is full, finished skewers have to wait on the grill.`, fix: hand });
  else if (!A.some((a) => a.lvl === 'red') && oldest > 120) amber({ id: 'ready-wait', cam: W.post ? 'post' : 'pass', title: `${pl(ready.length, 'order')} ready for ${mmss(oldest)} — hand out`, todo: `${W.post ? 'At the toppings pickup' : 'On the pass'}, its number is on the display. It is kept warm but dries out the longer it waits.`, fix: hand });
  if (late.length && !A.some((a) => a.id === 'pass-full' || a.id === 'pickup-full')) amber({ id: 'late', cam: 'grill', title: `${pl(late.length, 'order')} running late`, todo: 'Every grill place is busy, so their skewers start later than planned. Nothing to do now; if it happens every rush, the line needs another grill module.' });
  if (S.water >= 0.5 && S.water < 5) amber({ id: 'water-low', cam: 'water', title: `Water tank low (${S.water.toFixed(1)} L)`, todo: `Top it up at the ${VAR.ctl === 'cabinet' ? 'control cabinet' : 'front of the pass'} before a flare-up needs it.`, fix: { label: 'Refill water', fn: refillWater } });
  for (const m of S.mods) if (m.fuel >= 0.2 && m.fuel < 2) amber({ id: 'fuel' + m.i, cam: 'coal', mi: m.i, title: `${G(m)} fuel drawer low (${m.fuel.toFixed(1)} kg)`, todo: 'Pull it out at the front and top it up with charcoal.', fix: { label: 'Top up ' + G(m), fn: () => topUpFuel(m) } });
  for (const m of S.mods) { const pT = ashProbe(m); if (pT > 80) amber({ id: 'ash-hot' + m.i, cam: 'coal', mi: m.i, title: `${G(m)} ash drawer hot (${Math.round(pT)} °C)`, todo: `Its probe reads over 80 °C: the ash may still hold live embers. Leave the drawer in until the tower goes back to green; if it must come out, use the heat gloves and tip it into the metal ash bin.` }); }
  for (const m of S.mods) if (m.ash > ASH_CAP * 0.85 && m.ash < ASH_CAP * 0.98) amber({ id: 'ash' + m.i, cam: 'coal', mi: m.i, title: `${G(m)} ash drawer almost full`, todo: 'Pull it out at the front and empty it.', fix: { label: 'Empty ' + G(m), fn: () => emptyAsh(m) } });
  const out = PRODS.filter((p) => S.racks.some((r) => r.kind === KIND(p)) && freeCount(p) === 0);
  if (out.length) amber({ id: 'stock-' + out.join(), cam: 'fridge', title: `Fridge: no raw ${out.join(', ')} left`, todo: `Orders with ${out.join(' or ')} are refused until staff load more raw skewers into any empty cradle.`, fix: { label: 'Restock fridge', fn: () => STEPS.find((x) => x.id === 'restock').run() } });
  if (P) { const e = Object.keys(ING).filter((id) => P.stock[id] < ING[id].g); if (e.length) amber({ id: 'ing-' + e.join(), cam: 'post', title: `Toppings: ${e.map((id) => ING[id].name.toLowerCase()).join(', ')} empty`, todo: 'Trays go on without it. Refill the hoppers and sauce bags.', fix: { label: 'Refill toppings', fn: () => refillPost('all') } }); }
  A.sort((a, b) => (a.lvl === 'red' ? 0 : 1) - (b.lvl === 'red' ? 0 : 1));
  for (const a of A) {
    a.title = plain(a.title); a.todo = plain(a.todo); if (a.cam) a.show = () => showCam(a.cam, a.mi || 0);
    // a fix that returns a caption gets it shown, wherever the button was (alarm banner or Run → Machine)
    if (a.fix) { const fn = a.fix.fn; a.fix.fn = () => { if (a.cam) view(/^(fuel|ash|pel)/.test(a.id) ? 'drawer' : a.cam, a.mi || 0); const r = fn(); if (typeof r === 'string') note(r); return r; }; }
  }
  return A;
}
// the signal tower on the hood follows the alarm: green = fine, amber = soon, flashing red = act now (steady once
// silenced), dark during a power cut
const LAMP_COL = { green: 0x22ff66, amber: 0xffa020, red: 0xff2a1a };
function beaconStep(now) {
  const b = W.beacon; if (!b) return;
  const st = S.powerOff > 0 ? { mode: 'off' } : alarm.lamp();
  const lit = !st.flash || now % 900 < 520, k = ['green', 'amber', 'red'].indexOf(st.mode);
  for (const [name, m] of Object.entries(b.lamps)) m.material.emissiveIntensity = name === st.mode && lit ? (name === 'green' ? 0.8 : 1) : 0.03;
  const g = b.glow; g.visible = k > 0 && lit;
  if (g.visible) { g.material.color.setHex(LAMP_COL[st.mode]); g.material.opacity = st.mode === 'red' ? 0.9 : 0.6; g.position.y = b.y0 + b.seg * (k + 0.5); const sx = st.mode === 'red' ? 0.24 + 0.03 * Math.sin(now / 80) : 0.18; g.scale.set(sx, 0.075, 1); }
}
// the switch for it sits on the 3D view itself (#foodCam); the line in the camera menu is the same switch
function camBtn() {
  const st = !autoCam ? 'Off' : DIRC.paused ? 'Paused' : 'On';
  const tip = st === 'On' ? 'The camera frames whatever the machine is doing, and shows a second spot in a small window. Tap to keep the camera where you put it.' : st === 'Paused' ? 'You moved the view, so the camera holds still. Tap to let it follow the action again.' : 'The camera stays where you put it. Tap to let it follow the action.';
  for (const b of [$('#autoCamBtn'), $('#foodCam')]) { b.classList.toggle('on', st === 'On'); b.title = tip; b.setAttribute('aria-pressed', st === 'On'); }
  $('#foodCam').classList.toggle('paused', st === 'Paused'); $('#foodCam').classList.toggle('live', st === 'On' && DIRC.busy); $('#foodCam em').textContent = st;
}
$('#autoCamBtn').onclick = $('#foodCam').onclick = (e) => {
  e.stopPropagation();
  if (autoCam && DIRC.paused) { dirResume(); return note('<b>Follow action: on again.</b> The camera goes to whatever the machine does next.'); }
  autoCam = !autoCam; localStorage.setItem('autoCam', autoCam ? 'on' : 'off'); DIRC.paused = false; DIRC.pin = null; DIRC.goal = null; if (!autoCam) trailEnd(); camBtn();
  note(autoCam ? `<b>Follow action: on.</b> The camera frames whatever the machine is doing: the robot's moves, flare-ups, the flame, toppings. When two things happen far apart, the second plays in a small window at the top left; tap it to swap.${pres?.followId ? ' Not while you follow someone else\'s view.' : ' Drag the view any time to take it back.'}` : '<b>Follow action: off.</b> Actions leave the view where you put it. Pick a view yourself from the camera menu.');
};
function stepWatch() {
  tourTick(); if (tour) return;
  if (S.flarePending && S.slots.some((x) => cooking(x.sk) && !x.m.out)) { if (!S.ffOrder) { setSpeed(ffPrev ?? 10); ffPrev = null; } STEPS.find((x) => x.id === 'flare').run(); return; }
  if (S.noPickup) {
    // orders keep coming while nobody picks up (as long as there is stock and the queue isn't absurd)
    const cooking = S.orders.filter((o) => o.status === 'cooking').length, open = S.orders.filter((o) => o.status !== 'served').length;
    if (S.t >= S.pileNext && cooking < 3 && open < 18) { sendRandom('panel'); S.pileNext = S.t + 60; }
    // once the line is really stuck, slow down so the alarm can be seen
    // with the toppings add-on the pickup jams first: say so, keep going fast until the pass is full too
    if (!S.pilePick && alarm.list.some((a) => a.id === 'pickup-full')) {
      S.pilePick = true; view('post');
      note('<b>Toppings pickup full.</b> The belt has backed up, so no tray is plated and finished skewers start collecting on the pass. The tower flashes red and the buzzer sounds already. Still at 60× — the pass fills next.');
    }
    if (!S.pileRed && alarm.list.some((a) => a.id === 'pass-full')) {
      S.pileRed = true; if (ffPrev === null) ffPrev = 10; setSpeed(5); view('pass');
      note('<b>The line is stuck.</b> Down to 5×. The tower on the hood flashes red, the buzzer sounds and the banner says what to do. Tap <b>Hand out ready orders</b> (or <b>Staff back</b>) to clear it, or <b>Silence</b> to stop the buzzer while you go.');
    }
    pileBtn(); return;
  }
  if (!S.ffOrder && !S.flarePending && ffPrev !== null) { setSpeed(ffPrev); ffPrev = null; } // the line was rebuilt mid fast-forward
  if (S.ffOrder && S.ffOrder.status !== 'cooking') {
    const o = S.ffOrder; S.ffOrder = null; setSpeed(ffPrev ?? 10); ffPrev = null;
    if (o.status === 'plating') { setSpeed(5); view('post'); return note(plateNote(o)); }
    note(`<b>${o.id} is ready</b> ${o.serve ? 'at the toppings pickup' : 'on the pass'}, back to ${speed}× speed. Tap <b>Hand out</b> to clear it.`);
  }
}

// the lens is chosen so the free part of the screen always sees ~36° top to bottom: with the phone sheet up the free area is a
// small window of a tall virtual image, and a fixed 40° over the whole image made it a far-away telephoto (flat, top-down look)
function fitView() { placeSteps(); const f = freeArea(); camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(18)) * Math.min(4, f.fullH / f.Hf))); camera.aspect = f.fullW / f.fullH; camera.setViewOffset(f.fullW, f.fullH, f.ox, f.oy, f.W0, f.H0); camera.updateProjectionMatrix(); }
fitView();
addEventListener('resize', () => { fitView(); renderer.setSize(innerWidth, innerHeight); post.setSize(innerWidth, innerHeight); labelR.setSize(innerWidth, innerHeight); });

// ---------------- who's online, and following someone's view (presence.js + sim-server.mjs) ----------------
// Every viewer reports its camera, line, versions, cuts, X-ray / explode, tapped part and open tab. Following
// someone mirrors the 3D side of that (the camera glides after theirs, the line is rebuilt only when theirs changes);
// their open tab is shown as a label only.
const r3 = (v) => Math.round(v * 1000) / 1000;
const verSig = () => VERSIONS.map((x) => VAR[x.id]).join(',');
function viewState() {
  if (!W) return {};
  const c = camera.position, t = controls.target;
  return { c: [c.x, c.y, c.z, t.x, t.y, t.z].map(r3), g: W.nG, f: W.nF, a: W.nT, l: W.nL, v: verSig(), cu: [...cutsOn].sort().join(','), x: xray ? 1 : 0, h: heatOn ? 1 : 0, e: explodeTarget, p: selected || '', tab: curTab, w: frameShape(), va: HEAT.venue, at: S?.airTrip ? 1 : 0, ...(fxOut.length ? { fx: fxState() } : null) };
}
// how wide and tall the free 3D area is per unit of camera distance, so a follower on another screen can stand
// back (or step in) until it sees at least the same frame as the person it follows
function frameShape() { const f = freeArea(); return [f.Wf / f.fullH, f.Hf / f.fullH].map(r3); }
const sameLine = (st) => W && st.g === W.nG && st.f === W.nF && st.a === W.nT && (st.l ?? W.nL) === W.nL && st.v === verSig();
const TAB_NAME = { try: 'Run → Try it', order: 'Run → Orders', status: 'Run → Machine', info: 'Parts', versions: 'Build → Line', bom: 'Build → Cost', profiles: 'Recipes' };
function describePeer(st) {
  if (!st?.c) return 'just arrived';
  const bits = [];
  if (st.p && PART[st.p]) bits.push(PART[st.p].name);
  else if (Math.hypot(st.c[0] - st.c[3], st.c[1] - st.c[4], st.c[2] - st.c[5]) > 4.5) bits.push('Whole line');
  else if (sameLine(st)) { // which module their camera is aimed at
    const x = st.c[3], sp = spans(W).filter(([k]) => !(k === 'ctl' && W.ctl === W.pass)).find(([, a, b]) => x >= a && x < b);
    if (sp) { const [k, a] = sp; bits.push(k === 'fridge' ? `Fridge ${Math.floor((x - a) / DIM.wM) + 1}` : k === 'grill' ? `Grill ${Math.floor((x - a) / DIM.wG) + 1}` : { ctl: 'Control cabinet', pass: 'Pass', post: 'Toppings add-on' }[k]); }
  }
  if (TAB_NAME[st.tab]) bits.push(`panel on ${TAB_NAME[st.tab]}`);
  if (!sameLine(st)) {
    const v = (st.v || '').split(','), nNew = VERSIONS.filter((x, i) => v[i] === VAR_DEFAULT[x.id]).length;
    bits.push(`${st.g} grills${st.l ? `, ${st.l} with flame` : st.l === 0 ? ', no flame' : ''}, ${st.f} fridge${st.f > 1 ? 's' : ''}${st.a ? '' : ', no add-on'}${nNew === VERSIONS.length ? '' : nNew ? ', mixed versions' : ', first designs'}`);
  }
  return bits.join(' · ');
}
// Your own line, set aside in "mine" while you follow someone: what you mirror is never saved, and it is put back when you stop.
function keepMine() { mine ||= { g: W.nG, f: W.nF, a: W.nT, l: W.nL, v: verSig(), cu: [...cutsOn].join(','), fs: $('#flameG').value, va: HEAT.venue }; }
function backToMine() { if (!mine) return; const m = mine; mine = null; mirrorLine(m); $('#flameG').value = m.fs; if (HEAT.venue !== m.va) HEAT.setVenue(m.va); }
// changing the line while following: you are back on your own line first, and the change is made there
function ownLine(sel) {
  if (!pres?.followId) return;
  const v = sel && $(sel).value; stopFollow('You changed the line, so you stopped following. The change is on your own line.'); if (sel) $(sel).value = v;
}
// their line, versions and cost cuts, rebuilt here only when something differs
function mirrorLine(st) {
  const g = [2, 4, 8].includes(st.g) ? st.g : W.nG, f = st.f >= 1 && st.f <= 4 ? st.f : W.nF, a = st.a ? 1 : 0;
  const l = Number.isInteger(st.l) ? clamp(st.l, 0, g) : W.nL;
  const v = (st.v || '').split(','); let verCh = false;
  VERSIONS.forEach((x, i) => { if (x.opts.some((o) => o.id === v[i]) && VAR[x.id] !== v[i]) { VAR[x.id] = v[i]; verCh = true; } });
  const cu = new Set((st.cu || '').split(',').filter((id) => CUT[id])), cutCh = cu.size !== cutsOn.size || [...cu].some((c) => !cutsOn.has(c));
  if (cutCh) cutsOn = cu;
  if (verCh || g !== W.nG || f !== W.nF || a !== W.nT || l !== W.nL) {
    if (selected && !partOn(PART[selected])) selected = null;
    $('#size').value = String(g); $('#fridges').value = String(f); $('#addon').value = String(a);
    const fs = l >= g && g > 2 ? 'all' : String(l); $('#flameG').value = fs;
    build(g, f, a, l); fridgeLabels();
    if (cutCh) cutsChanged(false);
  } else if (cutCh) cutsChanged(false);
  if ((verCh || cutCh) && curTab === 'versions') renderVersions();
}
const fol = { on: false, p: new THREE.Vector3(), t: new THREE.Vector3(), st: null, fxN: null };
function followApply(st, first) {
  if (!st?.c || !W) return;
  const prev = first ? {} : fol.st || {}; fol.st = st;
  if (['g', 'f', 'a', 'l', 'v', 'cu'].some((k) => st[k] !== prev[k])) mirrorLine(st);
  // their action effects, each once. Whatever is already in the list at the first fresh report after Follow is old news.
  if (first) fol.fxN = null;
  else {
    const evs = Array.isArray(st.fx) ? st.fx.filter((e) => e && Number.isFinite(e.n)) : [], top = evs.reduce((a, e) => Math.max(a, e.n), 0);
    if (fol.fxN === null) fol.fxN = top;
    else if (top > fol.fxN) { const fresh = evs.filter((e) => e.n > fol.fxN).sort((a, b) => a.n - b.n); fol.fxN = top; if (sameLine(st)) fxReplay(fresh); }
  }
  fol.t.set(st.c[3], st.c[4], st.c[5]); fol.on = true;
  // same direction and target; distance scaled so this screen shows at least what theirs shows
  let k = 1; const me = frameShape();
  if (st.w?.[0] > 0 && st.w?.[1] > 0 && me[0] > 0 && me[1] > 0) k = Math.min(4, Math.max(0.5, st.w[0] / me[0], st.w[1] / me[1]));
  fol.p.set(st.c[0] - st.c[3], st.c[1] - st.c[4], st.c[2] - st.c[5]).multiplyScalar(k).add(fol.t);
  if (st.x !== prev.x && !!st.x !== xray) { xray = !!st.x; $('#xray').classList.toggle('on', xray); applyXray(); }
  if (st.h !== prev.h && !!st.h !== heatOn) heatSet(!!st.h, true);
  if (st.va != null && st.va !== HEAT.venue) HEAT.setVenue(st.va);
  if (prev.at && !st.at && S?.airTrip) airReset(); // they reset the airflow switch
  if (st.e !== prev.e) { explodeTarget = st.e ? 1 : 0; $('#explode').classList.toggle('on', !!explodeTarget); playBtn(); }
  if (st.p !== prev.p) {
    const id = st.p && PART[st.p] && partOn(PART[st.p]) ? st.p : null;
    if (id !== selected || selSkewer) { selected = id; selSkewer = null; highlight(id); if (id) showPart(id); else showWelcome(); }
  }
  // their open tab is only named on the follow bar (describePeer): this viewer's panel stays where they put it
}
function stopFollow(why = 'You moved the view, so you stopped following. Tap them in the online list to follow again.') { if (pres?.followId) pres.stop(why); }
// a drag, a wheel turn or a pinch on the 3D view takes the camera back
let downXY = null;
renderer.domElement.addEventListener('pointerdown', (e) => { downXY = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointermove', (e) => { if (downXY && (pres?.followId || trail || dirOk()) && Math.hypot(e.clientX - downXY[0], e.clientY - downXY[1]) > 8) { stopFollow(); trailEnd(); dirPause(true); } }); // a tap on a part is not a move: following the food goes on
addEventListener('pointerup', () => { downXY = null; }); addEventListener('pointercancel', () => { downXY = null; });
addEventListener('wheel', (e) => { if (e.target === renderer.domElement) { stopFollow(); trailEnd(); dirPause(true); } }, { capture: true, passive: true });
addEventListener('gesturechange', (e) => { if (!e.target.closest?.('#panel, #bar')) stopFollow(); });
// small name tags at the spot each other viewer is looking at (only when they look at the same line as you)
const peerTags = new Map();
function peerMarkers(peers) {
  const seen = new Set();
  for (const p of peers) {
    if (!p.st?.c || p.id === pres?.followId || !sameLine(p.st)) continue;
    seen.add(p.id);
    const to = new THREE.Vector3(p.st.c[3], p.st.c[4], p.st.c[5]);
    let o = peerTags.get(p.id);
    if (!o) { const el = document.createElement('div'); el.className = 'lbl peer'; o = new CSS2DObject(el); o.center.set(0.5, 1); o.position.copy(to); scene.add(o); peerTags.set(p.id, o); }
    const h = `<span style="background:${peerColor(p.hue)}">${esc(p.nick)}</span>`;
    if (o.userData.h !== h) { o.element.innerHTML = h; o.userData.h = h; }
    o.userData.to = to;
  }
  for (const [id, o] of peerTags) if (!seen.has(id)) { o.removeFromParent(); o.element.remove(); peerTags.delete(id); }
}
function startPresence() {
  pres = makePresence({
    getState: viewState, describe: describePeer,
    onPeers: peerMarkers,
    onUpdate: (p) => followApply(p.st, false),
    onFollow: (p, why) => {
      if (p) {
        keepMine(); trailEnd(); camAnim.t = 1; fol.st = null; followApply(p.st, true); placeSteps();
        note(`<b>Following ${esc(p.nick)}</b>: your camera moves with theirs, and you see their line and the part they tapped. Your panel stays where you put it. Drag the view or tap <b>Stop</b> to take it back.`);
      } else { fol.on = false; fol.st = null; backToMine(); placeSteps(); if (why) note(why); }
    },
  });
}

// ---------------- labels ----------------
// Same placement as three's CSS2DRenderer (which this replaces), but it visits only the labels instead of walking the
// whole scene twice per frame, and it writes a style only when its value changed — so a still camera costs no DOM work.
const _lp = new THREE.Vector3(), _lvp = new THREE.Matrix4(), _lcam = new THREE.Vector3(), _lsort = [];
const labelHost = $('#labels');
function drawLabel(o, wh, hh) {
  let vis = o.visible; for (let p = o.parent; vis && p; p = p.parent) if (!p.visible) vis = false;
  if (vis) { _lp.setFromMatrixPosition(o.matrixWorld).applyMatrix4(_lvp); vis = _lp.z >= -1 && _lp.z <= 1; }
  const el = o.element, c = o.userData;
  if (c._shown !== vis) { el.style.display = vis ? '' : 'none'; c._shown = vis; }
  if (!vis) return;
  const x = _lp.x * wh + wh, y = -_lp.y * hh + hh;
  if (c._x !== x || c._y !== y) { c._x = x; c._y = y; el.style.transform = 'translate(' + (-100 * o.center.x) + '%,' + (-100 * o.center.y) + '%)' + 'translate(' + x + 'px,' + y + 'px)'; }
  if (el.parentNode !== labelHost) labelHost.appendChild(el);
  if (!c.callout) { c._d = _lcam.distanceToSquared(_lp.setFromMatrixPosition(o.matrixWorld)); _lsort.push(o); }
}
// heat tags never sit on each other or on a temperature tag: one that would is pushed down under it, and none
// leaves the free part of the stage (left of the View rail, above the dock). Sizes are re-measured twice a second.
const _hr = [], _hu = [], _hb = { l: 0, t: 0, r: 0, b: 0 }; let _hrT = 0;
function heatDeclutter() {
  const now = performance.now(), re = now - _hrT > 500;
  if (re) {
    _hrT = now; const st = $('#stage').getBoundingClientRect(), rl = $('#rail'), dk = $('#dock');
    _hb.l = st.left + 6; _hb.t = st.top + 6; _hb.r = st.right - 6; _hb.b = st.bottom - 6;
    if (rl && rl.offsetParent && rl.getBoundingClientRect().height > innerHeight * 0.25) _hb.r = Math.min(_hb.r, rl.getBoundingClientRect().left - 6);
    if (dk && dk.offsetParent) _hb.b = Math.min(_hb.b, dk.getBoundingClientRect().top - 6);
    // the heat card sits under the alarm when one shows (they share the top left corner), as the director's insets do
    const al = $('#alarm'), di = $('#dirIns'), tp = (al.classList.contains('on') ? al.offsetTop + al.offsetHeight : innerWidth > 820 ? 0 : 40) + 10 + 'px';
    if (di.style.top !== tp) di.style.top = tp;
    { const hc = $('#heatCard'); if (hc && !hc.hidden && dk && dk.offsetParent) { const mh = Math.max(140, Math.round(dk.getBoundingClientRect().top - 8 - di.getBoundingClientRect().top)) + 'px'; if (hc.style.maxHeight !== mh) { hc.style.maxHeight = mh; hc.style.overflowY = 'auto'; } } } // never over the play and speed buttons
    // buttons and cards over the 3D: a tag never hides under one
    _hu.length = 0;
    for (const e of [$('#heatCard'), $('#foodCam'), $('#railBtn'), $('#followBar'), $('#alarm'), $('#stepNote'), rl]) { if (!e || !e.offsetParent) continue; const b = e.getBoundingClientRect(); if (b.width && b.height) _hu.push(b.left - 3, b.top - 3, b.width + 6, b.height + 6); }
  }
  const size = (o) => { const c = o.userData; if (re || !c._w) { c._w = o.element.offsetWidth; c._h = o.element.offsetHeight; } return c; };
  _hr.length = 0; for (const v of _hu) _hr.push(v);
  const box = (o) => { const c = o.userData; if (c.callout || !c._shown) return; size(o); _hr.push(c._x - c._w * o.center.x, c._y - c._h * o.center.y, c._w, c._h); };
  for (const o of W.labels) box(o);
  for (const o of peerTags.values()) box(o);
  const hitAt = (x, y, w, h) => { for (let i = 0; i < _hr.length; i += 4) if (x < _hr[i] + _hr[i + 2] && x + w > _hr[i] && y < _hr[i + 1] + _hr[i + 3] && y + h > _hr[i + 1]) return i; return -1; };
  for (const o of HEAT.tags) {
    const c = o.userData; if (!c._shown) continue; size(o);
    const w = c._w, h = c._h, x = clamp(c._x - w * o.center.x, _hb.l, Math.max(_hb.l, _hb.r - w)), y0 = clamp(c._y - h * o.center.y, _hb.t, Math.max(_hb.t, _hb.b - h));
    // first free spot going down from where the part is, else going up; none in the free area: the tag waits out of sight
    let y = y0, i, ok = false;
    for (let k = 0; k < 10; k++) { i = hitAt(x, y, w, h); if (i < 0) { ok = y + h <= _hb.b; break; } y = _hr[i + 1] + _hr[i + 3] + 2; }
    if (!ok) { y = y0; for (let k = 0; k < 10; k++) { i = hitAt(x, y, w, h); if (i < 0) { ok = y >= _hb.t; break; } y = _hr[i + 1] - h - 2; } }
    if (ok !== c._ok) { c._ok = ok; o.element.style.visibility = ok ? '' : 'hidden'; }
    if (!ok) continue;
    _hr.push(x, y, w, h);
    const s = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
    if (c._t !== s || c._px !== c._x || c._py !== c._y) { c._t = s; c._px = c._x; c._py = c._y; o.element.style.transform = s; }
  }
}
function drawLabels() {
  const wh = innerWidth / 2, hh = innerHeight / 2;
  _lvp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _lcam.setFromMatrixPosition(camera.matrixWorld);
  _lsort.length = 0;
  for (const o of W.labels) drawLabel(o, wh, hh);
  for (const o of peerTags.values()) drawLabel(o, wh, hh);
  for (const o of HEAT.tags) drawLabel(o, wh, hh); // also when off, so switching it off hides the tags it showed
  if (heatOn) heatDeclutter();
  // temperature tags: nearer ones on top (name callouts keep their fixed z-index above them)
  _lsort.sort((a, b) => b.userData._d - a.userData._d);
  for (let i = 0, n = _lsort.length; i < n; i++) { const c = _lsort[i].userData, z = n - i; if (c._z !== z) { c._z = z; _lsort[i].element.style.zIndex = z; } }
}

// ---------------- loop ----------------
let last = performance.now(), uiT = 0, alT = 0;
function frame(now) {
  const rdt = Math.min(0.1, (now - last) / 1000); last = now; fxDt = rdt;
  // explode animation
  if (Math.abs(explodeF - explodeTarget) > 1e-3) { explodeF += clamp(explodeTarget - explodeF, -rdt * 1.5, rdt * 1.5); applyExplode(); }
  const simOn = running && explodeF < 0.01;
  if (simOn) { let t = rdt * speed; while (t > 0) { const d = Math.min(t, 0.5); stepSim(d); t -= d; } }
  if (simOn || !HEAT.R) HEAT.step(simOn ? rdt * speed : 0, S);
  HEAT.draw(rdt, camera, simOn, explodeF > 0.01);
  HOT.uT.value = now / 1000 % 3600;
  syncVisuals(simOn ? rdt : 0);
  FX.update(rdt, camera); fxStep(rdt);
  // power cut: the room lights go down (and come back) over a second, in real time
  { const tgt = S.powerOff > 0 || FX.now < powerHold ? 1 : 0; if (powerDim !== tgt) { powerDim += clamp(tgt - powerDim, -rdt * 1.6, rdt * 2.5); hemi.intensity = LIGHT.hemi * (1 - 0.7 * powerDim); sun.intensity = LIGHT.sun * (1 - 0.75 * powerDim); scene.environmentIntensity = LIGHT.env * (1 - 0.73 * powerDim); } }
  alT += rdt; if (alT > 0.25) { alT = 0; alarm.update(alerts()); }
  beaconStep(now);
  // soft (the camera following the food): a slower glide that also starts gently, so a stage change never lurches
  if (camAnim.t < 1) { const t = camAnim.t = Math.min(1, camAnim.t + rdt * (camAnim.soft ? 0.75 : 1.4)), e = camAnim.soft ? t * t * t * (t * (t * 6 - 15) + 10) : 1 - Math.pow(1 - t, 3); camera.position.lerpVectors(camAnim.p0, camAnim.p1, e); controls.target.lerpVectors(camAnim.t0, camAnim.t1, e); }
  // a small screen following a big one may need to stand further back than 12 m; after Stop the limit shrinks back as you zoom in, without a jump
  controls.maxDistance = Math.max(12, fol.on ? fol.p.distanceTo(fol.t) + 0.5 : Math.min(controls.maxDistance, camera.position.distanceTo(controls.target) + 0.01));
  if (fol.on) { const k = 1 - Math.exp(-rdt * 6); camera.position.lerp(fol.p, k); controls.target.lerp(fol.t, k); camAnim.t = 1; }
  else if (trail) trailStep(rdt, now);
  if (!fol.on && camAnim.t >= 1 && dirOk()) dirStep(rdt, now); else DIRC.own = false;
  if (peerTags.size) { const k = 1 - Math.exp(-rdt * 6); for (const o of peerTags.values()) o.position.lerp(o.userData.to, k); }
  controls.update();
  // the haze starts behind what the camera looks at: a phone frames the whole line from ~24 m, past the old fixed 22 m wall
  { const cd = camera.position.distanceTo(controls.target); scene.fog.near = Math.max(9, cd + 3); scene.fog.far = Math.max(22, cd + 16); }
  if (shadowTick++ % shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
  // world matrices once per frame (the renderer and the label pass would each walk the whole scene for it)
  scene.updateMatrixWorld(); W.batch.sync();
  post.render(scene, camera); dirDraw(); drawLabels();
  uiT += rdt;
  if (uiT > 0.5) {
    uiT = 0; $('#clock').textContent = mmss(S.t); stepWatch(); speedBtns(); lampUI(); noteFit(); if (fxOn) { fxTargets(); noteFit(); }
    // not while a finger or the mouse is down on the panel: rebuilding a button mid-tap swallows the tap
    if (!panelDown) {
      if (curTab === 'status' && !document.activeElement?.matches('#tab-status input')) renderStatus();
      if (curTab === 'order') renderOrders();
      if (curTab === 'info' && selSkewer && !document.activeElement?.matches('#tab-info input, #tab-info select')) renderSkewer();
    }
    if (selSkewer) selUI();
    orderBadge();
  }
  requestAnimationFrame(frame);
}

// ---------------- boot ----------------
fetch('sources.json?v=tank2').then((r) => r.ok ? r.json() : {}).catch(() => ({})).then((j) => {
  SOURCES = j || {};
  build(4, defaultFridges(4), addonN());
  $('#loading').remove();
  { const va = parseFloat(localStorage.getItem('venueAir')); if (Number.isFinite(va)) HEAT.setVenue(va); }
  if (localStorage.getItem('heat') === '1') heatSet(true, true);
  startPresence();
  window.SIM = { renderer, post, scene, camera, controls, fx: FX, heat: HEAT, get W() { return W; }, get S() { return S; }, get pres() { return pres; }, get trail() { return trail; }, get dir() { return DIRC; }, dirD: DIR_D, selectPart, setCam, submitOrder, serveCopy, handOut, handOutAll, powerCut, alarm, alerts, bomWeight, liveLoad, set speed(v) { speed = v; }, get speed() { return speed; }, stepSim, get FL() { return FL; }, get profiles() { return profiles; }, set running(v) { running = v; } };
  requestAnimationFrame(frame);
});
