// Heat & air: a whole-machine thermal model driven by the live sim, and a view of it (moving air coloured by
// temperature, tinted warm / cold zones, tags against each part's rating, and a heat budget card).
// Nothing here changes sim state. Every number is an engineering estimate (see design.md "Heat and air"): the fire is
// the sim's own (bed temperature, charge, blower), the rest are simple balances with the constants named below.
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { VAR } from './variants.js?v=tank2';

const T0 = 25, SIG = 5.67e-8, K = 273.15, CP = 1005, RHO = 1.15;
const LHV_C = 29e6, LHV_P = 17e6;            // charcoal briquettes, wood pellets (J/kg)
// The exhaust fan and duct are the restaurant's, not ours: the hood ends at a collar sized to the line. We require at least
// REQ_G CFM per grill there (~1.8× what the smoke plume needs at full fire, and above the 250 CFM/ft listed-hood rate).
// The restaurant's real airflow is unknown, so it is a setting (VENUE: off, half, the requirement, double).
const REQ_G = 375;                           // CFM per grill (≈ 640 m³/h)
const VENUE = [0, 0.5, 1, 2], VENUE_N = ['Off', 'Half', 'Required', 'Double'];
const STACK_M3S = 0.03;                      // exhaust stopped: a little stack draft up the duct only
const CFM = 2118.88;                         // m³/s → CFM
const DUCT_14 = Math.PI * 0.152 ** 2;        // one 12" (305 mm) collar, until build() sizes them for the line
// our airflow switch (Cleveland AFS-222) reads the velocity pressure in the collar: a probe facing the flow against a
// wall tap. It opens below its set point and closes again 0.02" higher (set per line by collarSize: ~2/3 of the required
// airflow, never below 0.05" WC, its lowest setting); 1" WC = 249.1 Pa
const INWC = 249.1, RHO_X = 1.2;
const FAN_RATED = 120;                       // what we require the restaurant's fan and duct to be rated for (°C)
const VIS = 0.25;                            // air is drawn at a quarter of its real speed
// hood airflow per foot of hood: a listed hood for 700 °F (solid fuel) surfaces is rated 250 CFM/ft (CaptiveAire ND-2 spec);
// an unlisted hood under the IMC exhaust table is usually quoted at 550 CFM/ft for extra-heavy-duty (not yet checked in the code text)
const CODE_LO = 250, CODE_HI = 550;
const FRIDGE_CAP = 170, FRIDGE_COP = 1.4, FRIDGE_SP = 3, FRIDGE_C = 65e3;
const PASS_UA = 7.6, PASS_PADS = 800, PASS_SP = 65, PASS_C = 20e3;
const CTL_W = 60, CTL_UA = 3.5;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lag = (x, eq, dt, tau) => x + (eq - x) * (1 - Math.exp(-dt / tau));
const noRay = () => {};

// temperature → colour (blue cold, slate room air, amber warm, red hot, pale yellow glowing)
const STOPS = [[-10, 0x1748c9], [0, 0x2a6fe0], [5, 0x3d95ef], [12, 0x66b6f0], [25, 0x7d93a6], [35, 0xe8b923], [60, 0xf08a1c], [120, 0xe2471f], [300, 0xc0172b], [650, 0xffd36b]]
  .map(([t, h]) => [t, new THREE.Color().setHex(h)]);
const _c = new THREE.Color();
export function tColor(T, out = _c) {
  if (T <= STOPS[0][0]) return out.copy(STOPS[0][1]);
  for (let i = 1; i < STOPS.length; i++) if (T <= STOPS[i][0]) { const [a, ca] = STOPS[i - 1], [b, cb] = STOPS[i]; return out.copy(ca).lerp(cb, (T - a) / (b - a)); }
  return out.copy(STOPS[STOPS.length - 1][1]);
}
export const LEGEND = STOPS.map(([t, c]) => [t, '#' + c.getHexString(THREE.SRGBColorSpace)]);

export function makeHeat({ scene, bufH, DIM, PEL_KG, card, onVenue, collar }) {
  const root = new THREE.Group(); root.visible = false; scene.add(root);
  let W = null, on = false, flows = [], zones = [], tags = [], model = null, G = [], F = [], cardT = 1, cardOpen = innerWidth > 820;

  // ---------------- particles: one Points draw for every flow ----------------
  const N = 6000;
  const geo = new THREE.BufferGeometry(), pos = new Float32Array(N * 3), col = new Float32Array(N * 4), size = new Float32Array(N);
  const dyn = (a, n) => { const b = new THREE.BufferAttribute(a, n); b.setUsage(THREE.DynamicDrawUsage); return b; };
  geo.setAttribute('position', dyn(pos, 3)); geo.setAttribute('color', dyn(col, 4)); geo.setAttribute('size', dyn(size, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { scale: { value: 500 } }, transparent: true, depthWrite: false,
    vertexShader: 'attribute float size; attribute vec4 color; uniform float scale; varying vec4 vC; void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = max(2.0, size * scale / max(0.05, -mv.z)); }',
    fragmentShader: 'varying vec4 vC; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; float a = smoothstep(1.0, 0.55, d); gl_FragColor = vec4(vC.rgb, vC.a * a); }',
  });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.raycast = noRay; pts.renderOrder = 6; root.add(pts);

  // a flow: a polyline of world points, each with a temperature and a real air speed; particles ride it and wrap round
  function flow(p, o = {}) {
    const n = p.length, cum = new Float32Array(n);
    for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1], p[i][2] - p[i - 1][2]);
    const len = cum[n - 1], f = { p, cum, len, T: new Float32Array(n).fill(T0), v: new Float32Array(n).fill(1), act: 0, w0: o.w0 ?? 0.03, w1: o.w1 ?? o.w0 ?? 0.03, sz: o.sz ?? 0.022, a: o.a ?? 0.9, parts: [], loop: !!o.loop };
    const maxN = Math.max(4, Math.round(len * (o.dens ?? 70)));
    for (let k = 0; k < maxN; k++) f.parts.push({ s: Math.random() * len, seg: 0, ox: Math.random() - 0.5, oy: Math.random() - 0.5, oz: Math.random() - 0.5, ph: Math.random() });
    flows.push(f); return f;
  }
  const setT = (f, ...T) => { for (let i = 0; i < f.T.length; i++) f.T[i] = T[Math.min(i, T.length - 1)]; };
  const setV = (f, ...v) => { for (let i = 0; i < f.v.length; i++) f.v[i] = v[Math.min(i, v.length - 1)]; };

  // ---------------- zones: tinted boxes for what is warm or cold ----------------
  const zoneGeo = new THREE.BoxGeometry(1, 1, 1);
  function zone(x0, y0, z0, x1, y1, z1) {
    const m = new THREE.Mesh(zoneGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); m.scale.set(x1 - x0, y1 - y0, z1 - z0); m.raycast = noRay; m.renderOrder = 4;
    root.add(m); const z = { m, T: T0 }; zones.push(z); return z;
  }
  function paintZone(z, T) { z.T = T; tColor(T, z.m.material.color); z.m.material.opacity = clamp(Math.abs(T - T0) / 60, 0, 1) * 0.3 + (Math.abs(T - T0) > 4 ? 0.05 : 0); z.m.visible = z.m.material.opacity > 0.02; }

  // ---------------- tags ----------------
  function tag(x, y, z) {
    const el = document.createElement('div'); el.className = 'lbl heat';
    const o = new CSS2DObject(el); o.center.set(0.5, 1); o.position.set(x, y, z); root.add(o); o.userData.h = ''; tags.push(o); return o;
  }
  function setTag(o, html, st) { if (!o) return; const h = `<b class="${st}"></b>${html}`; if (o.userData.h !== h) { o.element.innerHTML = h; o.userData.h = h; o.element.className = 'lbl heat ' + st; } }
  const rate = (T, lim) => (T > lim ? 'bad' : T > lim - 10 ? 'warn' : 'ok');

  // ---------------- build: flows, zones and tags for this line ----------------
  function build(w) {
    W = w;
    for (const t of tags) { t.removeFromParent(); t.element.remove(); }
    for (const z of zones) { z.m.removeFromParent(); z.m.material.dispose(); }
    flows = []; zones = []; tags = []; G = []; F = []; R.line = null;
    const nG = W.nG, xG0 = W.xG0, wG = DIM.wG, zF = DIM.depthF, zR = DIM.depthR, bed = DIM.bedY, hy = DIM.hoodY, hTop = hy + 0.26;
    const cs = collar ? collar(nG) : { inch: 12, r: 0.152, n: 1, gi: [Math.floor((nG - 1) / 2)], z: DIM.collarZ, open: 0.1, close: 0.12 }, ez = cs.z;
    const exs = cs.gi.map((g) => xG0 + wG * (g + 0.5)), exFor = (x) => exs.reduce((a, b) => Math.abs(b - x) < Math.abs(a - x) ? b : a);
    colIn = cs.inch; colLbl = cs.n > 1 ? `${cs.n} × ${cs.inch}"` : `${cs.inch}"`; afsOpen = cs.open; afsClose = cs.close;
    DUCT_A = DUCT_A0 = cs.n * Math.PI * cs.r ** 2; // the air splits evenly, so each collar sees the same speed
    // ---- every grill
    W.grills.forEach((g, i) => {
      const cx = g.position.x, thr = !!(g.userData.flameKit && VAR.spread === 'thrower');
      const gg = { cx, thr, prim: null, plume: [], spill: [], entr: null, bay: null, rear: null };
      // primary air: in at the louvred slot between the two drawer fronts, back along the 65 mm gap under the ash drawer
      // (picking up its floor heat), up to the blower at the rear, then duct → damper → riser → under the grate
      gg.prim = flow([[cx, 0.338, zF + 0.12], [cx, 0.338, zF - 0.01], [cx, 0.33, 0.2], [cx, 0.33, -0.05], [cx + 0.06, 0.4, -0.28], [cx + 0.09, 0.44, -0.36], [cx + 0.09, 0.487, -0.32], [cx + 0.09, 0.487, -0.12], [cx + 0.09, 0.72, -0.11], [cx + 0.02, 0.79, -0.04], [cx, 0.87, 0.02]], { w0: 0.02, dens: 60, sz: 0.018 });
      for (const [k, dx] of [[0, -0.1], [1, 0], [2, 0.1]]) {
        const sx = cx + dx;
        // captured: up through the skewers, into the hood, along it to the collar
        const ex = exFor(sx);
        gg.plume.push(flow([[sx, bed + 0.02, 0.05], [sx, bed + 0.3, 0.02], [sx, 1.5, -0.02], [sx, hy, -0.08], [sx + (ex - sx) * 0.5, hy + 0.15, -0.12], [ex + (sx - ex) * 0.12, hTop - 0.02, ez]], { w0: 0.06, w1: 0.16, dens: 46, sz: 0.026 }));
        // spill: the part the fan cannot take curls out under the front lip into the kitchen
        gg.spill.push(flow([[sx, bed + 0.02, 0.05], [sx, bed + 0.3, 0.04], [sx, 1.5, 0.08], [sx, hy - 0.04, 0.24], [sx, hy + 0.02, 0.42], [sx, 2.2, 0.62], [sx + dx * 0.6, 2.55, 0.75]], { w0: 0.06, w1: 0.22, dens: 46, sz: 0.028 }));
        if (k === 1) gg.entr = flow([[cx, 1.62, 1.05], [cx, 1.66, 0.5], [cx, 1.72, 0.25], [cx, 1.85, 0.05]], { w0: 0.18, w1: 0.12, dens: 40, sz: 0.022 });
      }
      // drive box: louvre → fan → past the board and the motors → out through the mast slots in the box top, up past the
      // skewer heads into the hood's draw
      gg.bay = flow([[cx + 0.07, 0.66, zF + 0.12], [cx + 0.07, 0.66, zF], [cx + 0.02, 0.72, 0.38], [cx - 0.04, 0.85, 0.351], [cx - 0.04, 1.05, 0.36], [cx - 0.03, 1.4, 0.3], [cx, 1.8, 0.12]], { w0: 0.05, w1: 0.1, dens: 55, sz: 0.02 });
      // rear: no fan; the hot back of the pre-burn chamber drives a slow draft past the lift, ram and plough motors
      gg.rear = flow([[cx, 0.25, -0.66], [cx, 0.7, -0.66], [cx, 1.05, -0.64], [cx, 1.4, -0.6], [cx, hy - 0.02, -0.5]], { w0: 0.12, w1: 0.14, dens: 36, sz: 0.022 });
      gg.z = {
        bay: zone(cx - 0.168, 0.535, 0.307, cx + 0.168, 0.85, 0.444),
        cab: zone(cx - 0.16, 0.53, -0.42, cx + 0.16, 0.78, 0.28),
        ash: zone(cx - 0.15, 0.36, -0.4, cx + 0.15, 0.53, 0.28),
        fuel: zone(cx - 0.15, 0.113, -0.4, cx + 0.15, 0.315, 0.28),
        rear: zone(cx - 0.17, 0.1, -0.74, cx + 0.17, 1.05, zR),
        glass: zone(cx - 0.17, 1.2, 0.455, cx + 0.17, 1.52, 0.47),
      };
      if (i === 0) gg.t = {
        bay: tag(cx + 0.02, 0.7, 0.5), head: tag(cx - 0.04, 1.06, 0.42), glass: tag(cx, 1.55, 0.5), ash: tag(cx, 0.5, 0.55), fuel: tag(cx, 0.25, 0.55),
        rear: tag(cx - 0.12, 1.2, -0.62), grate: tag(cx - 0.13, 0.76, -0.1),
      };
      if (thr && !G.some((x) => x.thr)) gg.t = { ...(gg.t || {}), thr: tag(cx, 1.1, -0.22), flap: tag(cx - 0.095, 1.22, -0.46) };
      G.push(gg);
    });
    // ---- hood: out through the collar into the restaurant's duct (drawn up to a 2.6 m ceiling); airflow and code on the collar
    const duct = exs.map((ex) => flow([[ex, hTop - 0.02, ez], [ex, hTop + 0.1, ez], [ex, hTop + 0.3, ez], [ex, 2.6, ez]], { w0: 0.11, dens: 80 / exs.length, sz: 0.026 }));
    const hoodT = { cap: tag(xG0 + wG * nG / 2, hy - 0.02, 0.36), fan: tag(exs[0] + 0.25, hTop + 0.3, ez) };
    // ---- fridges: each chamber's evaporator loop, the condenser through the front plinth vent, the pick hatch
    W.fridges.forEach((f, fi) => {
      const cx = f.position.x, ch = [];
      for (const [ri, lx] of DIM.rack.lx.entries()) {
        const x = cx + lx * 1.05;
        const loop = flow([[x, 1.19, -0.47], [x, 0.7, -0.47], [x, 0.31, -0.42], [x, 0.3, 0.1], [x, 0.33, 0.36], [x, 0.8, 0.38], [x, 1.2, 0.34], [x, 1.26, 0], [x, 1.22, -0.35], [x, 1.19, -0.47]], { w0: 0.16, w1: 0.16, dens: 34, sz: 0.024, loop: true });
        const hatch = flow([[x, 1.58, 0.02], [x, 1.42, 0.02], [x, 1.28, 0.02], [x, 1.1, 0.05]], { w0: 0.08, dens: 50, sz: 0.022 });
        ch.push({ ri, loop, hatch, T: FRIDGE_SP, z: zone(x - 0.17, 0.25, -0.5, x + 0.17, 1.3, 0.42) });
      }
      const cond = flow([[cx - 0.28, 0.1, zF + 0.3], [cx - 0.28, 0.1, zF], [cx - 0.12, 0.1, 0.33], [cx + 0.12, 0.11, 0.2], [cx + 0.27, 0.11, 0.38], [cx + 0.28, 0.12, zF + 0.1], [cx + 0.3, 0.45, zF + 0.45], [cx + 0.3, 0.85, zF + 0.55]], { w0: 0.1, w1: 0.16, dens: 40, sz: 0.022 });
      F.push({ cx, ch, cond, plinth: zone(cx - 0.38, 0.02, -0.5, cx + 0.38, 0.22, zF), t: fi === 0 ? { ch: tag(cx - 0.19, 1.0, 0.5), cond: tag(cx + 0.3, 0.3, zF + 0.3) } : null, duty: 0.7, Qrej: 0 });
    });
    // ---- the pass: heated shelves warm the air, which leaves through the open front (the hood stops at the grills)
    const pc = W.pass.position.x, pass = { T: PASS_SP, f: [], z: [] };
    DIM.passY.forEach((y) => {
      pass.f.push(flow([[pc - 0.08, y + 0.01, -0.2], [pc - 0.02, y + 0.1, 0.1], [pc, 1.24, 0.3], [pc + 0.02, 1.35, 0.55], [pc + 0.05, 1.75, 0.75]], { w0: 0.1, w1: 0.22, dens: 34, sz: 0.022 }));
      pass.z.push(zone(pc - 0.16, y - 0.04, -0.48, pc + 0.16, y + 0.12, 0.4));
    });
    pass.t = tag(pc, 1.3, 0.5);
    // ---- control electronics: under the pass (or in their own cabinet). One fan in, no outlet drawn
    const cc = W.ctl.position.x, inPass = W.ctl === W.pass, cy0 = inPass ? 0.45 : 0.3, cy1 = inPass ? 0.765 : 1.15, fy = inPass ? 0.6 : 0.6;
    const ctl = { T: T0 + CTL_W / CTL_UA, z: zone(cc - 0.15, cy0, -0.48, cc + 0.15, cy1, 0.42), t: tag(cc, cy1 - 0.02, 0.5) };
    ctl.f = flow([[cc + (inPass ? 0.09 : 0), fy, zF + 0.1], [cc + (inPass ? 0.09 : 0), fy, zF - 0.02], [cc, fy, -0.35], [cc, cy1 - 0.05, -0.3], [cc, cy1 - 0.05, 0.3], [cc - 0.06, fy - 0.05, 0.3], [cc - 0.05, fy - 0.06, -0.2]], { w0: 0.08, dens: 40, sz: 0.02 });
    // ---- toppings: chilled hopper well and its condensing unit
    let post = null;
    if (W.post) {
      const tc = W.post.position.x, xw = tc - 0.04;
      post = {
        loop: flow([[xw - 0.1, 1.16, -0.46], [xw - 0.1, 1.0, -0.2], [xw, 1.0, 0.05], [xw + 0.1, 1.25, 0.08], [xw + 0.05, 1.3, -0.3], [xw - 0.1, 1.16, -0.46]], { w0: 0.18, dens: 34, sz: 0.022, loop: true }),
        cond: flow([[tc + 0.45, 0.14, -0.4], [tc + 0.42, 0.12, -0.1], [tc + 0.38, 0.1, zF], [tc + 0.38, 0.2, zF + 0.3], [tc + 0.38, 0.6, zF + 0.5]], { w0: 0.08, w1: 0.14, dens: 40, sz: 0.022 }),
        z: zone(tc - 0.27, 0.9, -0.48, tc + 0.23, 1.34, 0.3), t: tag(tc - 0.04, 1.4, 0.3),
      };
    }
    model = { G, F, pass, ctl, post, duct, hoodT, ex: exs[0], init: false };
    for (const f of flows) for (const p of f.parts) { p.seg = 0; while (p.seg < f.cum.length - 2 && p.s > f.cum[p.seg + 1]) p.seg++; }
    for (const t of tags) t.visible = on;
  }

  // ---------------- the model, one step of sim time ----------------
  const R = { line: null };
  let venueK = 1, fanM3s = 0, DUCT_A = DUCT_14, DUCT_A0 = DUCT_14, colIn = 12, colLbl = '12"', afsOpen = 0.1, afsClose = 0.12; // the restaurant's exhaust as a share of what we require; setFan() forces an airflow to try a proposal
  const reqV = () => REQ_G * (W ? W.nG : 4) / CFM;
  // the air going up our collar right now (m³/s): what the restaurant's fan pulls, or only stack draft when it is stopped
  const flowNow = (off) => (off ? STACK_M3S : Math.max(STACK_M3S, fanM3s > 0 ? fanM3s : venueK * reqV()));
  // the velocity pressure our airflow switch reads at that flow (" WC); a flat profile, so it is the collar's mean speed
  const pvAt = (q) => 0.5 * RHO_X * (q / DUCT_A) ** 2 / INWC;
  const tripV = () => Math.sqrt(afsOpen * INWC / (0.5 * RHO_X)) * DUCT_A; // the airflow (m³/s) at which the switch opens
  function step(dt, S) {
    if (!W || !model || !S) return;
    const first = !model.init; model.init = true;
    if (first) dt = 1e5; // the line is built already hot: start every lag at its equilibrium
    const off = S.powerOff > 0, fanV = flowNow(off);
    const per = [];
    let needM = 0;
    S.mods.forEach((m, i) => {
      const gg = G[i]; if (!gg) return;
      const mdot = m.E * (0.3 + 0.7 * m.air) / 2400;
      const Qbed = mdot * LHV_C;
      let Qpel = 0; for (const p of m.pel || []) if (p.lit && p.st !== 'gone') Qpel += PEL_KG * LHV_P * 0.8 / Math.max(5, p.L || 30);
      const kgF = clamp(m.pre.kg / 0.18, 0, 2);
      const Qpre = m.pre.state === 'lighting' ? (m.igniter ? 300 : 0) + 1200 * kgF * clamp(m.pre.p * 1.5, 0, 1) : m.pre.state === 'ready' ? 1000 * kgF : 0;
      // a drenched bed (power cut or a fire put out): the heat stored in ~3 kg of hot coal and grate (~2.7 kJ/K) leaves as steam
      const wet = m.drenchT > 0 || m.out;
      const Qst = !first && dt > 0 && wet && gg.lastT != null ? Math.min(4e5, 2700 * Math.max(0, gg.lastT - m.T) / dt) : 0;
      gg.lastT = m.T; gg.steam = first ? 0 : lag(gg.steam || 0, Qst, dt, 1.5);
      const Q = Qbed + Qpel + Qpre + gg.steam;
      const Tk = m.T + K, T0k = T0 + K, radK = Math.max(0, Tk ** 4 - T0k ** 4);
      const radUp = Math.min(0.9 * SIG * radK * 0.14 * 0.6 * clamp(m.E / 0.7, 0, 1), 0.6 * Qbed) + 0.3 * Qpel;
      const qDown = 0.06 * Qbed, qWall = Math.min(0.64 * Math.max(0, m.T - T0), 0.1 * Q), qRear = 0.15 * Qpre + 0.03 * Qbed;
      const Qc = Math.max(0, Q - radUp - 0.75 * qDown - qWall - qRear);
      // where the bed's radiation lands
      let food = 0; for (const s of S.slots) if (s.m === m && s.sk && s.sk.state === 'slot') { const hm = clamp(s.h, 40, 300) / 1000; food += 270 * Math.pow(m.T / 650, 4) * Math.pow(0.12 / hm, 1.6); }
      food = Math.min(food, 0.7 * radUp);
      // open front, deep pit (deep1): no shield; the skewer heads catch a little; the solid front wall rises 110 mm over the
      // coals, so only what clears the rim reaches the operator (the same share as the old solid wall)
      let shield = 0.02 * radUp, glass = 0.045 * radUp, front = 0.15 * radUp;
      let steel = radUp - food - shield - glass - front; if (steel < 0) { const k = (radUp - food) / (shield + glass + front); shield *= k; glass *= k; front *= k; steel = 0; }
      // the plume at the hood face (Heskestad, virtual origin 0.26 m under the bed top); merging plumes and the closed back: ×0.6
      const Qk = Qc / 1000, zH = hyFace(), z0 = -0.26, mp = Qk > 0.01 ? 0.071 * Math.cbrt(Qk) * Math.pow(zH - z0, 5 / 3) + 0.0018 * Qk : 0;
      needM += 0.6 * mp * 1.2;
      per.push({ m, gg, steam: gg.steam, radK, rs: radK / (923.15 ** 4 - (T0 + K) ** 4) * clamp(m.E / 0.7, 0, 1), mdot, Q, Qbed, Qpre, Qpel, radUp, qDown, qWall, qRear, Qc, Qk, food, shield, glass, front, steel, mp });
    });
    const needV = needM / RHO, cap = needV > 1e-4 ? clamp(fanV / needV, 0, 1) : 1;
    let hoodQ = 0, kitchen = 0, foodQ = 0, fireQ = 0;
    for (const r of per) {
      const { m, gg } = r;
      // the hood steel's share of the radiation goes up the duct only while the fan draws; stopped, the steel sheds it into the room
      r.hood = cap * (r.Qc + r.qRear + r.shield) + (off ? 0 : 0.7) * r.steel; r.kitchen = Math.max(0, r.Q - r.food - r.hood);
      hoodQ += r.hood; kitchen += r.kitchen; foodQ += r.food; fireQ += r.Q;
      // cool bay (fan 50 m³/h; a power cut stops it and only a weak natural draft is left)
      // drive box: the firebox front wall (behind a 12 mm fibre strip) warms its back wall; the heads' share
      // comes down the masts; board and motors add ~20 W
      const bayM = off ? 0.0035 : 0.0164, qBay = 0.15 * r.qWall + 0.3 * r.shield + (off ? 0 : 20);
      gg.bayT = lag(gg.bayT ?? T0, T0 + qBay / (bayM * CP), dt, 60);
      // box back wall: firebox wall (~0.65 of the bed's rise) → strip + gap (0.067) vs the box air on the inside (0.17)
      const Tf = T0 + 0.65 * Math.max(0, m.T - T0);
      gg.bwT = lag(gg.bwT ?? T0, (Tf * 0.067 + gg.bayT * 0.17) / 0.237, dt, 400);
      // rails sit on bars held 6 mm off that wall, in the fan's air: about 0.3 of the way from the air to the wall
      gg.railT = gg.bayT + 0.3 * (gg.bwT - gg.bayT);
      // skewer heads (wheel, pinion, bevel pair) sit 125–250 mm over the bed, just in front of the rim, in the radiation
      // that clears it and the plume rolling over it (kept at the open1 estimate: hottest at the lowest height)
      const ss = S.slots.filter((s) => s.m === m), hm = ss.length ? ss.reduce((a, s) => a + s.h, 0) / ss.length : 180;
      gg.headT = lag(gg.headT ?? T0, T0 + (110 + 40 * clamp((250 - hm) / (250 - DIM.hMin * 1000), 0, 1)) * r.rs, dt, 300);
      gg.glassT = lag(gg.glassT ?? T0, T0 + 0.6 * r.glass / (0.112 * 21), dt, 240);
      // under the grate: ash drawer (UA 3.6 W/K), funnel steel and the lower cabinet air, the fuel drawer below
      // the blower's intake air runs along the gap under the drawer floor (0.12 m², h ~4.5 W/m²K → UA ~0.55 W/K):
      // an exchanger with NTU = UA / (ṁ·cp), so at ~3.6 g/s it takes ~0.5 W/K off the drawer and into the fire
      const qAsh = 0.35 * r.qDown, qCab = 0.4 * r.qDown, Cash = 1250 + 850 * m.ash;
      const mAir = r.mdot * 11 * 1.6, Cair = mAir * CP, uaGap = off || Cair < 1e-3 ? 0 : (1 - Math.exp(-0.55 / Cair)) * Cair, ua = 3.6 + uaGap;
      gg.ashT = gg.ashT ?? T0 + qAsh / ua; gg.ashT += first ? (T0 + qAsh / ua - gg.ashT) : (qAsh - ua * (gg.ashT - T0)) * Math.min(dt, Cash / ua) / Cash;
      gg.gapQ = uaGap * Math.max(0, gg.ashT - T0); gg.gapT = T0 + (Cair > 1e-3 ? gg.gapQ / Cair : 0);
      // probe on a P-clip 15 mm behind the drawer's back wall: reads the wall with a ~1.5 min lag; alarm above 80 °C
      gg.probeT = first ? gg.ashT : lag(gg.probeT ?? gg.ashT, gg.ashT, dt, 90);
      gg.funT = lag(gg.funT ?? T0, T0 + qCab / 1.2, dt, 300);
      gg.cabT = lag(gg.cabT ?? T0, T0 + qCab * 0.3 / 2.2, dt, 300);
      const qFuel = 0.176 * SIG * 0.12 * Math.max(0, (gg.ashT + K) ** 4 - (T0 + K) ** 4);
      gg.fuelT = lag(gg.fuelT ?? T0, T0 + qFuel / 2, dt, 3600);
      gg.slideT = T0 + 0.8 * (gg.ashT - T0);
      gg.primT = T0 + (0.25 * r.qDown + gg.gapQ) / ((mAir + 0.001) * CP);
      // behind the back wall: natural draft ~0.024 kg/s, the wall itself ~7.4 W/K
      gg.rearT = lag(gg.rearT ?? T0, T0 + r.qRear / (0.024 * CP), dt, 300);
      gg.wallT = lag(gg.wallT ?? T0, T0 + r.qRear / 7.4, dt, 300);
      const ra = gg.rearT, rw = gg.wallT - ra, run = off ? 0 : 1;
      gg.mot = { plough: lag(gg.mot?.plough ?? T0, ra + 0.6 * rw + 10 * run, dt, 600), ram: lag(gg.mot?.ram ?? T0, ra + 0.35 * rw + 13 * run, dt, 600), lift: lag(gg.mot?.lift ?? T0, ra + 0.5 * rw + 20 * run + 10 * r.rs, dt, 600), grate: lag(gg.mot?.grate ?? T0, gg.cabT + 0.2 * (gg.funT - gg.cabT) + 5 * run, dt, 600) };
      // thrower motor ~14 cm over the bed (the radiation it sees scales with the bed's T⁴), flap servo in the lift head
      if (gg.thr) { gg.thrT = lag(gg.thrT ?? T0, T0 + 275 * r.rs, dt, 600); gg.flapT = lag(gg.flapT ?? T0, ra + 0.7 * rw + 15 * r.rs, dt, 600); }
      // plume temperatures along the centreline (Heskestad ΔT0 = 25·Qc^⅔·(z−z0)^−5/3), capped by the bed itself
      // steam off a drenched bed leaves at ~100 °C, whatever the coals under the water still are
      const Tsrc = r.steam > 0.5 * r.Q ? Math.min(m.T, 110) : m.T;
      const dT = (z) => Math.min(Math.max(0, Tsrc - T0), r.Qk > 0.01 ? 25 * Math.pow(r.Qk, 2 / 3) * Math.pow(z + 0.26, -5 / 3) : 0);
      const u = (z) => (r.Qk > 0.01 ? Math.cbrt(r.Qk) * Math.pow(z + 0.26, -1 / 3) : 0.05);
      r.dT = dT; r.u = u;
    }
    // exhaust: what was caught, in the air the fan moves
    const exT = T0 + hoodQ / (RHO * fanV * CP);
    // ---- fridges (each module one compressor for its two chambers)
    let fridgeRej = 0;
    F.forEach((f, fi) => {
      let demand = 0; const loads = [];
      f.ch.forEach((c, ri) => {
        const rk = S.racks.find((r) => r.fi === fi && r.ri === ri), lid = rk ? rk.lidOpen : 0;
        const nextToGrill = fi === F.length - 1 && ri === 1;
        const L = (0.45 * 2.6 + 1.8 * 0.35) * (T0 - c.T) + (nextToGrill ? 0.45 * 1.33 * (T0 + 10 - c.T) : 0) + lid * 60 + 7;
        c.lid = lid; loads.push(L); demand += Math.max(0, L + FRIDGE_C * (c.T - FRIDGE_SP) / 600);
      });
      const Qc = off ? 0 : Math.min(FRIDGE_CAP, demand);
      f.duty = first ? Math.min(1, loads.reduce((a, b) => a + b, 0) / FRIDGE_CAP) : f.duty + (Qc / FRIDGE_CAP - f.duty) * Math.min(1, dt / 120);
      f.ch.forEach((c, ri) => {
        const share = demand > 0 ? Math.max(0, loads[ri] + FRIDGE_C * (c.T - FRIDGE_SP) / 600) / demand : 0.5;
        if (first) c.T = FRIDGE_SP; else { let t = dt; while (t > 0) { const h = Math.min(t, 60); c.T += (loads[ri] - Qc * share) * h / FRIDGE_C; t -= h; } }
        c.load = loads[ri];
      });
      f.Qrej = Qc * (1 + 1 / FRIDGE_COP); f.condT = T0 + f.Qrej / (0.0262 * CP); fridgeRej += f.Qrej;
    });
    // ---- pass shelves (four 200 W pads on a thermostat at 65 °C)
    const P = model.pass;
    const padW = off ? 0 : clamp(PASS_UA * (PASS_SP - T0) + PASS_C * (PASS_SP - P.T) / 120, 0, PASS_PADS);
    if (first) P.T = PASS_SP; else { let t = dt; while (t > 0) { const h = Math.min(t, 20); P.T += (padW - PASS_UA * (P.T - T0)) * h / PASS_C; t -= h; } }
    P.W = padW;
    // ---- control electronics
    const C = model.ctl; C.T = lag(C.T, off ? T0 : T0 + CTL_W / CTL_UA, dt, 300);
    const postW = model.post ? 250 : 0;
    // ---- totals into the kitchen: every grill's spill and wall heat, the fridge condensers, the pass, the electronics
    const room = kitchen + fridgeRej + padW + (off ? 0 : CTL_W) + postW;
    R.line = { per, cap, needV, fanV, reqV: reqV(), venueK, exT, pv: pvAt(fanV), trip: !!S.airTrip, hoodQ, kitchen, foodQ, fireQ, room, fridgeRej, padW, off, codeV: CODE_LO * (0.36 * W.nG + 0.2) * 3.2808 / CFM, codeHi: CODE_HI * (0.36 * W.nG + 0.2) * 3.2808 / CFM, hoodLen: 0.36 * W.nG + 0.2 };
    model.R = R.line;
  }
  const hyFace = () => DIM.hoodY - DIM.bedY;

  // ---------------- what the flows show, from the model ----------------
  function paint() {
    const L = R.line; if (!L) return;
    const cap = L.cap, duct = L.fanV / DUCT_A;
    for (const r of L.per) {
      const gg = r.gg, act = r.Qc > 50 ? 1 : r.Qc / 50, zH = hyFace();
      const Tz = (z) => T0 + r.dT(Math.max(0.02, z));
      const air = r.m.air;
      gg.prim.act = clamp(air, 0.05, 1) * (r.mdot > 0 ? 1 : 0.15);
      setT(gg.prim, T0, T0, (T0 + gg.gapT) / 2, gg.gapT, gg.gapT, gg.gapT, gg.gapT, gg.primT, gg.primT, gg.primT + 40, Math.max(gg.primT, Tz(0.01)));
      setV(gg.prim, 0.15 + 0.3 * air, 0.2 + 0.4 * air, 0.1 + 0.25 * air, 0.1 + 0.25 * air, 0.3 + 0.5 * air, 1 + 3 * air, 2 + 4 * air, 2 + 4 * air, 2 + 4 * air, 1.5, 1.2);
      for (const f of gg.plume) {
        f.act = act * cap;
        setT(f, Tz(0.02), Tz(0.3), Tz(0.64), Tz(zH), L.exT + 6, L.exT);
        setV(f, r.u(0.02), r.u(0.3), r.u(0.64), r.u(zH), 1.6, 2.2);
      }
      for (const f of gg.spill) {
        f.act = act * (1 - cap);
        setT(f, Tz(0.02), Tz(0.3), Tz(0.64), Tz(zH), T0 + 0.7 * (Tz(zH) - T0), T0 + 0.4 * (Tz(zH) - T0), T0 + 0.15 * (Tz(zH) - T0));
        setV(f, r.u(0.02), r.u(0.3), r.u(0.64), r.u(zH), 0.9, 0.6, 0.4);
      }
      gg.entr.act = L.off ? 0.15 : clamp(L.fanV / Math.max(L.needV, 0.05), 0.3, 1); setT(gg.entr, T0, T0, T0 + 2, T0 + 6); setV(gg.entr, 0.4, 0.6, 0.8, 1.0);
      gg.bay.act = L.off ? 0.2 : 1; setT(gg.bay, T0, T0, T0 + 1, (T0 + gg.bayT) / 2, gg.bayT, gg.bayT, T0 + 0.6 * (gg.bayT - T0)); setV(gg.bay, L.off ? 0.1 : 0.8, L.off ? 0.1 : 1.2, L.off ? 0.1 : 1.6, L.off ? 0.15 : 1.0, L.off ? 0.15 : 0.9, 0.8, 0.8);
      gg.rear.act = clamp((gg.rearT - T0) / 12, 0.1, 1); setT(gg.rear, T0, (T0 + gg.rearT) / 2, gg.rearT, gg.rearT, T0 + 0.7 * (gg.rearT - T0)); setV(gg.rear, 0.25, 0.35, 0.45, 0.5, 0.6);
      paintZone(gg.z.bay, gg.bayT); paintZone(gg.z.cab, gg.cabT); paintZone(gg.z.ash, gg.ashT); paintZone(gg.z.fuel, gg.fuelT); paintZone(gg.z.rear, gg.rearT); paintZone(gg.z.glass, gg.glassT);
    }
    for (const d of model.duct) { d.act = L.off ? 0.15 : 1; setT(d, L.exT); setV(d, duct); }
    for (const f of F) {
      for (const c of f.ch) {
        c.loop.act = L.off ? 0 : 1; setT(c.loop, -6, -3, c.T - 1, c.T, c.T + 0.5, c.T + 1.5, c.T + 2.5, c.T + 3, c.T + 2, -6); setV(c.loop, 0.6);
        c.hatch.act = clamp(c.lid, 0, 1); setT(c.hatch, T0, (T0 + c.T) / 2 + 4, c.T + 6, c.T + 3); setV(c.hatch, 0.35);
        paintZone(c.z, c.T);
      }
      f.cond.act = clamp(f.duty, 0, 1); setT(f.cond, T0, T0, T0 + 3, (f.condT + T0) / 2 + 3, f.condT, f.condT, T0 + 0.6 * (f.condT - T0), T0 + 0.3 * (f.condT - T0)); setV(f.cond, 1.2);
      paintZone(f.plinth, T0 + 0.5 * (f.condT - T0));
    }
    const P = model.pass;
    for (const f of P.f) { f.act = clamp((P.T - T0) / 40, 0, 1); setT(f, P.T, T0 + 0.7 * (P.T - T0), T0 + 0.45 * (P.T - T0), T0 + 0.3 * (P.T - T0), T0 + 0.1 * (P.T - T0)); setV(f, 0.3, 0.35, 0.4, 0.4, 0.35); }
    for (const z of P.z) paintZone(z, P.T);
    const C = model.ctl; C.f.act = L.off ? 0 : 1; setT(C.f, T0, T0 + 2, C.T, C.T, C.T, C.T, C.T); setV(C.f, 0.8); paintZone(C.z, C.T);
    if (model.post) { const p = model.post; p.loop.act = L.off ? 0 : 1; setT(p.loop, -4, 1, 3, 4, 5, -4); setV(p.loop, 0.5); p.cond.act = L.off ? 0 : 0.8; setT(p.cond, T0 + 8, T0 + 8, T0 + 6, T0 + 4, T0 + 2); setV(p.cond, 1.0); paintZone(p.z, 4); }
  }

  // ---------------- tags and the card ----------------
  const f0 = (v) => Math.round(v), cfm = (v) => (Math.round(v * CFM / 10) * 10).toLocaleString('en-US');
  const kw = (w) => (w / 1000).toFixed(w < 10000 ? 1 : 0);
  function writeTags() {
    const L = R.line; if (!L) return;
    const g = G[0], hot = [];
    if (g?.t) {
      setTag(g.t.bay, `Drive box ${f0(g.bayT)} °C · back wall ~${f0(g.bwT)} · rails ~${f0(g.railT)}/80`, g.bayT > 50 || g.railT > 80 ? 'bad' : g.bayT > 40 || g.railT > 70 ? 'warn' : 'ok');
      setTag(g.t.head, `Skewer heads ~${f0(g.headT)} °C · limit 200`, rate(g.headT, 200));
      setTag(g.t.glass, `Glass ${f0(g.glassT)} °C${g.glassT > 50 ? ' · hot to touch' : ''}`, g.glassT > 50 ? 'warn' : 'ok');
      setTag(g.t.ash, `Ash drawer ${f0(g.ashT)} °C · probe alarms at 80 · slides ${f0(g.slideT)}/80<br>Blower air under it: ${f0(g.gapQ)} W back into the fire`, g.probeT > 80 ? 'bad' : rate(g.slideT, 80));
      setTag(g.t.fuel, `Fuel drawer ${f0(g.fuelT)} °C`, rate(g.fuelT, 50));
      const rm = Math.max(g.mot.plough, g.mot.ram, g.mot.lift);
      setTag(g.t.rear, `Rear motors ${f0(Math.min(g.mot.plough, g.mot.ram, g.mot.lift))}–${f0(rm)} °C · limit 80`, rate(rm, 80));
      setTag(g.t.grate, `Grate motor ${f0(g.mot.grate)}/80 °C`, rate(g.mot.grate, 80));
    }
    for (const x of G) if (x.t?.thr) {
      setTag(x.t.thr, `Thrower motor ~${f0(x.thrT)} °C · rated 100`, rate(x.thrT, 100));
      setTag(x.t.flap, `Flap servo ${f0(x.flapT)} °C · rated 55`, rate(x.flapT, 55));
    }
    const sp = 1 - L.cap;
    const stm = L.per.some((r) => r.steam > 2000);
    setTag(model.hoodT.cap, L.off ? (L.needV > 0.005 ? `Power cut, the restaurant's exhaust stops too: ${f0(sp * 100)}% of the ${stm ? 'steam' : 'smoke'} into the room` : 'Exhaust stopped · fires out, nothing rising') : L.venueK === 0 && sp > 0.01 ? `Restaurant's exhaust is off: ${f0(sp * 100)}% of the smoke into the room` : stm && sp > 0.01 ? `Steam from the drenched bed · ${f0(sp * 100)}% spills` : sp > 0.01 ? `Hood catches ${f0(L.cap * 100)}% · ${f0(sp * 100)}% spills` : 'Hood catches all the smoke', sp > 0.15 ? 'bad' : sp > 0.01 ? 'warn' : 'ok');
    setTag(model.hoodT.fan, `Restaurant's exhaust ~${cfm(L.fanV)} CFM · smoke needs ${cfm(L.needV)} · we require ${cfm(L.reqV)}<br>Into their duct ${f0(L.exT)} °C · ${colLbl} collar ${(L.fanV / DUCT_A).toFixed(1)} m/s · code ${cfm(L.codeV)}–${cfm(L.codeHi)}<br>${L.off ? 'Our airflow switch: no power' : L.trip ? `Our airflow switch reads ${L.pv.toFixed(2)}" WC: <b>tripped, fires held</b>` : `Our airflow switch reads ${L.pv.toFixed(2)}" WC · trips below ${afsOpen.toFixed(2)}"`}`, L.fanV < L.needV || L.exT > FAN_RATED ? 'bad' : L.fanV < L.reqV - 1e-3 ? 'warn' : 'ok');
    const f = F[0];
    if (f?.t) {
      const c = f.ch.reduce((a, b) => (b.T > a.T ? b : a));
      setTag(f.t.ch, `Chamber ${c.T.toFixed(1)} °C · ${L.off ? 'compressor off, no power' : `compressor ${f0(f.duty * 100)}% on`}`, c.T > 5 ? 'bad' : f.duty > 0.85 || c.T > 4.2 ? 'warn' : 'cold');
      setTag(f.t.cond, `Condenser air out ${f0(f.condT)} °C`, 'ok');
    }
    const P = model.pass; setTag(P.t, `Pass shelves ${f0(P.T)} °C · pads ${f0(P.W)} W`, P.T < 55 ? 'warn' : 'ok');
    const C = model.ctl; setTag(C.t, `Electronics ${f0(C.T)} °C · no outlet vent drawn`, C.T > 45 ? 'bad' : 'warn');
    if (model.post) setTag(model.post.t, 'Toppings well ~4 °C · cooling unconfirmed', 'cold');
  }
  function hotList() {
    const out = [];
    for (const x of G) {
      if (x.thr) { if (x.thrT > 100) out.push(`thrower motor ~${f0(x.thrT)}/100 °C`); if (x.flapT > 55) out.push(`flap servo ${f0(x.flapT)}/55 °C`); }
      if (x.probeT > 80) out.push(`ash drawer ${f0(x.probeT)} °C`);
      if (x.headT > 180) out.push(`skewer heads ~${f0(x.headT)}/200 °C`);
      if (x.railT > 70) out.push(`drive-box rails ~${f0(x.railT)}/80 °C`);
    }
    const g = G[0];
    if (g) { const rm = Math.max(g.mot.plough, g.mot.ram, g.mot.lift, g.mot.grate); if (rm > 70) out.push(`motors at the back up to ${f0(rm)}/80 °C`); if (g.glassT > 50) out.push(`glass ${f0(g.glassT)} °C`); }
    return [...new Set(out)];
  }
  function writeCard() {
    if (!card) return;
    const L = R.line; if (!L) return;
    const n = L.per.length || 1, Q = L.fireQ / n, food = L.foodQ / n, hood = L.hoodQ / n, kit = Math.max(0, Q - food - hood), kg = L.per.reduce((a, r) => a + r.mdot, 0) / n * 3600;
    const pc = (v) => (Q > 0 ? (100 * v / Q) : 0);
    const sp = 1 - L.cap, hot = hotList(), f = F.length ? F.reduce((a, b) => (b.duty > a.duty ? b : a)) : null, ch = f ? f.ch.reduce((a, b) => (b.T > a.T ? b : a)) : null;
    const bad = sp > 0.15, warn = sp > 0.01, stm = L.per.some((r) => r.steam > 0.5 * r.Q && r.steam > 2000);
    if (!card.firstChild) {
      card.innerHTML = '<button class="hc-h"><b>Heat &amp; air</b><span>estimates</span><em></em><i></i></button><div class="hc-b"></div>';
      card.querySelector('.hc-h').onclick = (e) => { e.stopPropagation(); cardOpen = !cardOpen; card.classList.toggle('open', cardOpen); card.querySelector('.hc-h').setAttribute('aria-expanded', cardOpen); };
      card.addEventListener('click', (e) => { const b = e.target.closest('[data-va]'); if (!b) return; e.stopPropagation(); setVenue(+b.dataset.va, true); });
    }
    card.classList.toggle('open', cardOpen); card.querySelector('.hc-h').setAttribute('aria-expanded', cardOpen);
    const em = card.querySelector('.hc-h em'), et = `${L.off ? (sp > 0.01 && L.needV > 0.005 ? `power cut, exhaust stopped · ${f0(sp * 100)}% into the room` : 'exhaust stopped · fires out') : sp > 0.01 ? `${f0(sp * 100)}% of the smoke spills` : 'all smoke caught'}${hot.length ? ` · ${hot.length} too hot` : ''}`;
    if (em.textContent !== et) em.textContent = et; em.className = bad || hot.length ? 'bad' : warn ? 'warn' : 'ok';
    const body = `<div class="hc-r"><span>Each grill</span><b>${kw(Q)} kW</b><small>${stm ? 'steam off the drenched bed · about half a minute' : `${kg.toFixed(2)} kg/h charcoal`}</small></div>
<div class="hc-bar" title="Where each grill's heat goes"><i style="flex:${pc(food).toFixed(1)};background:#c0172b"></i><i style="flex:${pc(hood).toFixed(1)};background:#7d93a6"></i><i style="flex:${pc(kit).toFixed(1)};background:#f08a1c"></i></div>
<div class="hc-k"><span><i style="background:#c0172b"></i>food ${f0(pc(food))}%</span><span><i style="background:#7d93a6"></i>out the hood ${f0(pc(hood))}%</span><span><i style="background:#f08a1c"></i>kitchen ${f0(pc(kit))}%</span></div>
<div class="hc-r ${bad ? 'bad' : warn || L.fanV < L.reqV - 1e-3 ? 'warn' : ''}"><span>Restaurant's exhaust</span><b>~${cfm(L.fanV)} CFM</b><small>${Math.round(L.fanV * 3600).toLocaleString('en-US')} m³/h · ${stm ? 'steam' : 'smoke'} needs ${cfm(L.needV)} · we require ${cfm(L.reqV)} · code ${cfm(L.codeV)}–${cfm(L.codeHi)}</small></div>
<div class="hc-va" role="group" aria-label="Restaurant's exhaust">${VENUE.map((k, i) => `<button data-va="${k}" class="${!fanM3s && k === venueK ? 'on' : ''}" title="${k ? `${cfm(k * L.reqV)} CFM` : 'Exhaust off'}">${VENUE_N[i]}</button>`).join('')}</div>
<div class="hc-r ${L.trip ? 'bad' : !L.off && L.pv < afsClose ? 'warn' : ''}"><span>Our airflow switch</span><b>${L.off ? 'no power' : L.trip ? 'tripped' : L.pv < afsOpen ? 'open' : 'closed'}</b><small>${L.off ? 'the controller is off too' : `${L.pv.toFixed(2)}" WC in the ${colLbl} collar · ${L.trip ? 'fires held: blowers and feeding stopped' : `trips below ${afsOpen.toFixed(2)}" (~${cfm(tripV())} CFM) for 10 s`}`}</small></div>
<div class="hc-r"><span>Into the kitchen</span><b>${kw(L.room)} kW</b><small>+ ${cfm(L.fanV)} CFM of make-up air</small></div>
${f ? `<div class="hc-r ${ch.T > 5 ? 'bad' : f.duty > 0.85 ? 'warn' : ''}"><span>Fridges</span><b>${ch.T.toFixed(1)} °C</b><small>${L.off ? 'compressor off · no power' : `compressor ${f0(f.duty * 100)}% on`}</small></div>` : ''}
${hot.length ? `<div class="hc-r bad"><span>Too hot</span><small>${hot.join(' · ')}</small></div>` : ''}
<div class="hc-lg"><div style="background:linear-gradient(90deg,${LEGEND.map(([t, c], i) => `${c} ${(100 * i / (LEGEND.length - 1)).toFixed(0)}%`).join(',')})"></div><p>${LEGEND.map(([t], i) => (i % 2 === 1 || i === LEGEND.length - 1 ? `<span style="left:${(100 * i / (LEGEND.length - 1)).toFixed(0)}%">${t}°</span>` : '')).join('')}</p></div>
<p class="hc-n">Air drawn at ¼ of its real speed. Numbers are estimates from the live fire, not measurements.</p>`;
    const hb = card.querySelector('.hc-b'); if (hb._h !== body) { hb._h = body; hb.innerHTML = body; }
  }

  // ---------------- per frame ----------------
  function draw(rdt, camera, simOn, hide) {
    root.visible = on && !hide;
    if (!root.visible) return;
    cardT += rdt;
    if (cardT > 0.5) { cardT = 0; paint(); writeTags(); writeCard(); }
    const adv = simOn ? rdt * VIS : 0;
    let n = 0;
    for (const f of flows) {
      const want = Math.round(f.parts.length * clamp(f.act, 0, 1)); if (!want) continue;
      const cum = f.cum, P = f.p, last = cum.length - 1;
      for (let k = 0; k < want && n < N; k++) {
        const p = f.parts[k];
        // advance by the local air speed
        const sg = p.seg, u = (p.s - cum[sg]) / Math.max(1e-6, cum[sg + 1] - cum[sg]);
        const v = f.v[sg] + (f.v[sg + 1] - f.v[sg]) * u;
        p.s += v * adv;
        if (p.s >= f.len) { p.s -= f.len * Math.floor(p.s / f.len); p.seg = 0; p.ox = Math.random() - 0.5; p.oy = Math.random() - 0.5; p.oz = Math.random() - 0.5; }
        while (p.seg < last - 1 && p.s > cum[p.seg + 1]) p.seg++;
        const s = p.seg, t = clamp((p.s - cum[s]) / Math.max(1e-6, cum[s + 1] - cum[s]), 0, 1), a = P[s], b = P[s + 1];
        const fr = p.s / f.len, w = f.w0 + (f.w1 - f.w0) * fr;
        pos[n * 3] = a[0] + (b[0] - a[0]) * t + p.ox * w; pos[n * 3 + 1] = a[1] + (b[1] - a[1]) * t + p.oy * w * 0.6; pos[n * 3 + 2] = a[2] + (b[2] - a[2]) * t + p.oz * w;
        tColor(f.T[s] + (f.T[s + 1] - f.T[s]) * t);
        col[n * 4] = _c.r; col[n * 4 + 1] = _c.g; col[n * 4 + 2] = _c.b;
        col[n * 4 + 3] = f.a * (f.loop ? 1 : Math.min(1, fr / 0.08) * Math.min(1, (1 - fr) / 0.15));
        size[n] = f.sz * (0.8 + 0.4 * p.ph); n++;
      }
    }
    geo.setDrawRange(0, n); pts.visible = n > 0;
    if (n) { geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true; geo.attributes.size.needsUpdate = true; mat.uniforms.scale.value = camera.projectionMatrix.elements[5] * bufH() / 2; }
  }
  function setOn(v) {
    on = v; root.visible = v; for (const t of tags) t.visible = v;
    if (card) { card.hidden = !v; if (v) { cardT = 1; writeCard(); } }
  }
  // the restaurant's exhaust as a share of what we require (0 off, 0.5, 1, 2); user = a tap in the card, so main.js tells them
  function setVenue(k, user) {
    k = VENUE.includes(k) ? k : 1; const ch = k !== venueK || fanM3s > 0; venueK = k; fanM3s = 0;
    if (ch) { R.line = null; cardT = 1; } // main.js re-runs step() (even paused) when R is empty; the card and tags repaint next frame
    if (onVenue && (ch || user)) onVenue(k, VENUE_N[VENUE.indexOf(k)], Math.round(k * reqV() * CFM), user);
  }
  return { build, step, draw, setOn, setVenue, get venue() { return venueK; }, setFan(v, ductA) { fanM3s = v > 0 ? v : 0; DUCT_A = ductA > 0 ? ductA : DUCT_A0; }, get fanM3s() { return fanM3s; }, pv: (off) => pvAt(flowNow(off)), flowNow, get tripV() { return tripV(); }, get collarIn() { return colIn; }, get collarLbl() { return colLbl; }, get AFS() { return { open: afsOpen, close: afsClose }; }, get on() { return on; }, get model() { return model; }, get R() { return R.line; }, get tags() { return tags; }, root };
}
