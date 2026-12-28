// Real-time effects: what staff or the machine just did, shown in seconds of wall-clock time whatever the sim speed
// (and while the sim is paused). Nothing here changes sim state. Two pooled particle draws (solid cubes, soft puffs),
// a few reusable props (bag, bucket, jug) and a pulsing frame around the part that is acting.
import * as THREE from 'three';

const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const R = (a = 1) => (Math.random() - 0.5) * a;
const noRay = () => {};
const EMBER = [1.5, 0.42, 0.06], ASH = [0.22, 0.21, 0.2], COAL = [0.05, 0.047, 0.045];
const cnt = (x) => Math.floor(x + Math.random()); // how many to emit this frame for a rate × dt
const N_SOLID = 420, N_PUFF = 720;

export function makeFx({ scene, bufH, explodeF, DIM }) {
  const tl = new Map();
  // ---- timelines: play(key, seconds, tick(t, dt, k), done, delay). The same key replaces the running one.
  function play(key, dur, tick, done, delay = 0) { tl.set(key, { t: -delay, dur, tick, done }); }
  const busy = (key) => tl.has(key);

  // ---- solid bits (charcoal cubes, pellets, ash): one instanced mesh
  const sMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 }), N_SOLID);
  sMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); sMesh.frustumCulled = false; sMesh.raycast = noRay; sMesh.count = 0; sMesh.visible = false;
  sMesh.setColorAt(0, new THREE.Color(1, 1, 1)); sMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  scene.add(sMesh);
  const solids = [], sFree = [];
  function solid(x, y, z, vx, vy, vz, size, hex, life, floor = 0.01, g = 4.5) {
    if (solids.length >= N_SOLID) return;
    const p = sFree.pop() || {};
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.s = size; p.c = hex; p.life = life; p.age = 0; p.floor = floor; p.g = g; p.rx = R(6); p.rz = R(6); p.a = R(6);
    solids.push(p);
  }
  // ---- soft puffs (steam, smoke, water spray, flame, sparks, dust): one Points draw; a second one, drawn through
  // everything, for what happens deep inside a module (ash under the grate, sparks at the igniter)
  const dyn = (a, n) => { const b = new THREE.BufferAttribute(a, n); b.setUsage(THREE.DynamicDrawUsage); return b; };
  function puffLayer(N, through) {
    const geo = new THREE.BufferGeometry(), pos = new Float32Array(N * 3), col = new Float32Array(N * 4), size = new Float32Array(N);
    geo.setAttribute('position', dyn(pos, 3)); geo.setAttribute('color', dyn(col, 4)); geo.setAttribute('size', dyn(size, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { scale: { value: 500 } }, transparent: true, depthWrite: false, depthTest: !through,
      vertexShader: 'attribute float size; attribute vec4 color; uniform float scale; varying vec4 vC; void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = size * scale / max(0.05, -mv.z); }',
      fragmentShader: through
        ? 'varying vec4 vC; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vC.rgb, min(1.0, vC.a) * smoothstep(1.0, 0.45, d)); }'
        : 'varying vec4 vC; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.0, d); gl_FragColor = vec4(vC.rgb, vC.a * a * a); }',
    });
    const mesh = new THREE.Points(geo, mat); mesh.frustumCulled = false; mesh.raycast = noRay; mesh.visible = false; mesh.renderOrder = through ? 7 : 5;
    scene.add(mesh);
    const list = [];
    return { N, list, mesh, step(dt, camera) {
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i]; p.age += dt;
        if (p.age >= p.life) { pFree.push(p); list[i] = list[list.length - 1]; list.pop(); continue; }
        const d = Math.max(0, 1 - p.drag * dt);
        p.vx *= d; p.vz *= d; p.vy = p.vy * d + p.up * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      }
      let n = 0;
      for (const p of list) {
        const k = p.age / p.life, env = Math.min(1, k * 6) * (1 - k);
        pos[n * 3] = p.x; pos[n * 3 + 1] = p.y; pos[n * 3 + 2] = p.z;
        col[n * 4] = p.c[0]; col[n * 4 + 1] = p.c[1]; col[n * 4 + 2] = p.c[2]; col[n * 4 + 3] = p.a * env * 1.6;
        size[n] = p.s0 + (p.s1 - p.s0) * k; n++;
      }
      mesh.visible = n > 0;
      if (n) {
        geo.setDrawRange(0, n);
        geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true; geo.attributes.size.needsUpdate = true;
        mat.uniforms.scale.value = camera.projectionMatrix.elements[5] * bufH() / 2;
      }
    } };
  }
  const pFree = [], LA = puffLayer(N_PUFF, false), LX = puffLayer(260, true);
  // col: [r, g, b] (may go above 1 for fire), a: peak opacity, s0 → s1: size in metres over its life, up: lift (+) or fall (−)
  function emit(L, x, y, z, vx, vy, vz, col, a, s0, s1, life, up, drag) {
    if (L.list.length >= L.N) return;
    const p = pFree.pop() || {};
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.c = col; p.a = a; p.s0 = s0; p.s1 = s1; p.life = life; p.age = 0; p.up = up; p.drag = drag;
    L.list.push(p);
  }
  const puff = (x, y, z, vx, vy, vz, col, a, s0, s1, life, up = 0, drag = 1.5) => emit(LA, x, y, z, vx, vy, vz, col, a, s0, s1, life, up, drag);
  const puffX = (x, y, z, vx, vy, vz, col, a, s0, s1, life, up = 0, drag = 1.5) => emit(LX, x, y, z, vx, vy, vz, col, a, s0, s1, life, up, drag);
  // ---- props
  const PROP = {
    bag: () => new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.3, 0.09), new THREE.MeshStandardMaterial({ color: 0xb8925a, roughness: 0.9 })),
    bucket: () => new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.1, 0.24, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0x4a4f55, roughness: 0.6, metalness: 0.5, side: THREE.DoubleSide })),
    jug: () => new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, 0.17, 16), new THREE.MeshStandardMaterial({ color: 0x4f9fe0, roughness: 0.3, transparent: true, opacity: 0.82 })),
  };
  const props = { bag: [], bucket: [], jug: [] };
  function prop(kind) {
    let m = props[kind].find((x) => !x.visible);
    if (!m) { m = PROP[kind](); if (props[kind][0]) { m.geometry.dispose(); m.material.dispose(); m.geometry = props[kind][0].geometry; m.material = props[kind][0].material; } m.raycast = noRay; props[kind].push(m); scene.add(m); }
    m.visible = true; m.rotation.set(0, 0, 0); m.scale.setScalar(1);
    return m;
  }
  // ---- focus frame: a pulsing outline around the part that is acting
  // three nested copies of the box edges: reads as one bold line without a wide-line shader
  const fGeo = (() => {
    const e = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)).attributes.position.array, out = new Float32Array(e.length * 3);
    [1, 1.025, 0.975].forEach((k, i) => { for (let j = 0; j < e.length; j++) out[i * e.length + j] = e[j] * k; });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(out, 3)); return geo;
  })();
  const frames = [];
  function focus(box, sec = 2.5, hex = 0xff8a1f, delay = 0) {
    let f = frames.find((x) => x.until <= now && !x.visible);
    if (!f) {
      if (frames.length >= 8) return;
      f = new THREE.LineSegments(fGeo, new THREE.LineBasicMaterial({ transparent: true, depthTest: false, depthWrite: false }));
      f.raycast = noRay; f.renderOrder = 9; f.frustumCulled = false; f.until = 0; scene.add(f); frames.push(f);
    }
    box.getCenter(f.position); box.getSize(f.scale).addScalar(0.02);
    f.material.color.setHex(hex); f.from = now + delay; f.until = now + delay + sec; f.visible = false;
  }
  // a box given in a group's own coordinates → world box
  const _b = new THREE.Box3(), _v = new THREE.Vector3();
  function boxOf(g, x0, y0, z0, x1, y1, z1) { g.updateWorldMatrix(true, false); return _b.set(_v.set(x0, y0, z0).clone(), new THREE.Vector3(x1, y1, z1)).applyMatrix4(g.matrixWorld).clone(); }
  const wp = (g, x, y, z) => g.localToWorld(new THREE.Vector3(x, y, z));

  let now = 0;
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();
  let rate = 1; // 0 freezes every effect mid-way (for screenshots)
  function update(dt, camera) {
    dt *= rate; now += dt;
    for (const [key, a] of tl) {
      a.t += dt; if (a.t < 0) continue;
      if (a.tick) a.tick(Math.min(a.t, a.dur), dt, Math.min(1, a.t / a.dur));
      if (a.t >= a.dur) { if (tl.get(key) === a) tl.delete(key); if (a.done) a.done(); }
    }
    // solids
    let n = 0;
    for (let i = solids.length - 1; i >= 0; i--) {
      const p = solids[i]; p.age += dt;
      if (p.age >= p.life) { sFree.push(p); solids[i] = solids[solids.length - 1]; solids.pop(); continue; }
      if (p.y > p.floor) { p.vy -= p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.a += dt * 5; if (p.y < p.floor) p.y = p.floor; }
    }
    for (const p of solids) {
      const k = p.s * Math.min(1, (p.life - p.age) * 6);
      _m.compose(_p.set(p.x, p.y, p.z), _q.setFromEuler(_e.set(p.a * p.rx * 0.2, p.a, p.a * p.rz * 0.2)), _s.setScalar(k));
      sMesh.setMatrixAt(n, _m); sMesh.setColorAt(n, _c.setHex(p.c)); n++;
    }
    sMesh.count = n; sMesh.visible = n > 0;
    if (n) { sMesh.instanceMatrix.needsUpdate = true; sMesh.instanceColor.needsUpdate = true; }
    LA.step(dt, camera); LX.step(dt, camera);
    for (const f of frames) {
      f.visible = now >= f.from && now < f.until;
      if (f.visible) { const k = (now - f.from) / (f.until - f.from); f.material.opacity = Math.min(1, (1 - k) * 4) * (0.72 + 0.28 * Math.sin(now * 9)); }
    }
  }
  function reset() {
    for (const a of tl.values()) if (a.done) a.done(true);
    tl.clear(); solids.length = 0; LA.list.length = 0; LX.list.length = 0; sMesh.count = 0; sMesh.visible = false; LA.mesh.visible = LX.mesh.visible = false;
    for (const k in props) for (const m of props[k]) m.visible = false;
    for (const f of frames) { f.until = 0; f.visible = false; }
  }

  // ---------------- what happens at a grill (x, y, z are in the grill module's own coordinates) ----------------
  const zF = DIM.depthF;
  function drawers(g) { return g.userData.fxDr || (g.userData.fxDr = { fuel: g.children.find((c) => c.userData.asm === 'fueldrawer'), ash: g.children.find((c) => c.userData.asm === 'ashdrawer') }); }
  function slide(dr, off) { dr.userData.fxOff = off; dr.position.copy(dr.userData.basePos).addScaledVector(dr.userData.explode, explodeF()); dr.position.z += off; }

  // fuel drawer: slides out at the front, a bag tips charcoal (and/or wood pellets) in, the level rises, it slides back
  function fuelDrawer(m, what, delay = 0) {
    const g = m.g, dr = drawers(g).fuel, key = 'fd' + m.i, MAX = 0.5;
    const job = busy(key) && dr.userData.fxJob ? dr.userData.fxJob : (dr.userData.fxJob = { coal: false, pellets: false, bags: [] });
    job.coal = job.coal || !!what.coal; job.pellets = job.pellets || !!what.pellets;
    const off0 = dr.userData.fxOff || 0, tOut = 0.75 * (1 - off0 / MAX) + 0.05, pour = job.coal || job.pellets ? 2.1 : 0.7, tBack = 0.8;
    const cx = m.flameKit ? 0.0375 : 0, cw = m.flameKit ? 0.16 : 0.22;
    const free = () => { for (const b of job.bags) b.visible = false; job.bags.length = 0; };
    free();
    focus(boxOf(g, -0.18, 0.1, zF - 0.02, 0.18, 0.33, zF + MAX), tOut + pour + tBack, 0xff8a1f, delay);
    play(key, tOut + pour + tBack, (t, dt) => {
      if (t < tOut) return slide(dr, off0 + (MAX - off0) * ease(t / tOut));
      if (t < tOut + pour) {
        slide(dr, MAX);
        if (m._pin) { if (job.coal) m._pin.fuel = false; if (job.pellets) m._pin.pellets = false; }
        const k = (t - tOut) / pour, on = k < 0.85;
        const bag = (i, x, hex) => {
          let b = job.bags[i]; if (!b) { b = job.bags[i] = prop('bag'); b.material.color.setHex(0xb8925a); }
          b.position.copy(wp(g, x, 0.6 + 0.05 * Math.sin(k * 3.1), zF + 0.3)); b.rotation.set(0, 0, 0); b.rotateY(g.rotation.y); b.rotateX(-1.9 - 0.3 * ease(k * 3)); b.scale.set(i ? 0.5 : 1, 1, 1);
          if (!on) return;
          for (let j = 0, n = cnt(dt * (i ? 240 : 150)); j < n; j++) {
            const p = wp(g, x + R(i ? 0.04 : cw), 0.56, zF + 0.3 + R(0.26));
            solid(p.x, p.y, p.z, R(0.1), -0.4, R(0.1), i ? 0.009 : 0.02 + Math.random() * 0.008, hex, 0.6, p.y - 0.4 + 0.12 * k, 3);
          }
        };
        if (job.coal) bag(0, cx, 0x1b1a19);
        if (job.pellets) bag(1, -0.11, 0xc79f62);
        return;
      }
      free(); slide(dr, MAX * (1 - ease((t - tOut - pour) / tBack)));
    }, () => { free(); slide(dr, 0); dr.userData.fxJob = null; if (m._pin) m._pin.fuel = m._pin.pellets = false; }, delay);
  }
  // ash drawer: slides out, the ash is tipped over its front edge into a bucket, it slides back empty
  function ashDrawer(m, has, delay = 0) {
    const g = m.g, dr = drawers(g).ash, key = 'ad' + m.i, MAX = 0.4, tOut = 0.7, tip = has ? 1.7 : 0.6, tBack = 0.7;
    let bk = null; const free = () => { if (bk) bk.visible = false; bk = null; };
    focus(boxOf(g, -0.18, 0.34, zF - 0.02, 0.18, 0.54, zF + MAX), tOut + tip + tBack, 0xff8a1f, delay);
    play(key, tOut + tip + tBack, (t, dt) => {
      if (t < tOut) return slide(dr, MAX * ease(t / tOut));
      if (t < tOut + tip) {
        slide(dr, MAX); if (m._pin) m._pin.ash = false;
        if (!has) return;
        if (!bk) { bk = prop('bucket'); bk.position.copy(wp(g, 0, 0.12, zF + MAX + 0.16)); }
        const k = (t - tOut) / tip;
        if (k < 0.8) for (let j = 0, n = cnt(dt * 230); j < n; j++) {
          const p = wp(g, R(0.2), 0.42, zF + MAX + 0.02);
          solid(p.x, p.y, p.z, R(0.08), 0.1, 0.3 + R(0.15), 0.012 + Math.random() * 0.012, 0xa9a49b, 0.6, 0.05);
          if (Math.random() < 0.2) puff(p.x, p.y - 0.1, p.z + 0.1, R(0.2), 0.05, 0.1, [0.66, 0.64, 0.6], 0.34, 0.06, 0.26, 1.2, 0.12);
        }
        return;
      }
      slide(dr, MAX * (1 - ease((t - tOut - tip) / tBack))); if (t > tOut + tip + 0.4) free();
    }, () => { free(); slide(dr, 0); if (m._pin) m._pin.ash = false; }, delay);
  }
  // shaker grate: the bars rock for a couple of seconds and ash rains through the funnel into the drawer
  function shake(m) {
    const g = m.g, dur = 2.8;
    focus(boxOf(g, -0.16, 0.36, -0.17, 0.16, 0.83, 0.3), dur, 0xff8a1f);
    play('sh' + m.i, dur, (t, dt, k) => {
      const env = Math.min(1, t * 4, (dur - t) * 3);
      m._shake = Math.sin(t * 26) * 0.42 * env;
      // ash grains: off the grate, down the funnel (drawn through its wall), into the drawer
      if (k < 0.85) for (let j = 0, n = cnt(dt * 170); j < n; j++) {
        const x = R(0.26), z = 0.06 + R(0.38), p = wp(g, x, 0.785, z);
        puffX(p.x, p.y, p.z, -x * 1.2, -0.2, -(z - 0.1) * 1.0, Math.random() < 0.3 ? EMBER : ASH, 1, 0.034, 0.026, 0.85, -1.5, 0.4);
      }
      if (t > 0.5 && Math.random() < dt * 22) { const p = wp(g, R(0.14), 0.42, 0.1 + R(0.2)); puffX(p.x, p.y, p.z, R(0.12), 0.05, R(0.12), [0.4, 0.39, 0.37], 0.16, 0.08, 0.2, 0.9, 0.05); }
    }, () => { m._shake = null; });
  }
  // charcoal feed: cubes tumble from the head of the fuel lift into the ram channel, then the ram pushes them in
  function feed(m) {
    const g = m.g, dur = 3.4;
    focus(boxOf(g, -0.18, 0.78, -0.56, 0.2, 1.18, -0.16), dur, 0xff8a1f);
    play('fe' + m.i, dur, (t, dt) => {
      if (t < 1.6) for (let j = 0, n = cnt(dt * 60); j < n; j++) {
        const p = wp(g, -0.07 + R(0.03), 1.07, -0.47 + R(0.03));
        solid(p.x, p.y, p.z, 0.32 + R(0.1), 0.05, 0.05 + R(0.08), 0.017 + Math.random() * 0.006, 0x1b1a19, 0.55, p.y - 0.11, 4);
        // the same lumps drawn through the housing, so the drop is seen from any side
        if (j % 2 === 0) puffX(p.x, p.y, p.z, 0.3 + R(0.1), 0.05, 0.05 + R(0.08), COAL, 1, 0.036, 0.03, 0.5, -3.2, 0.3);
      }
      // the ram stroke carries the batch on, a few lumps already catching
      if (t > 1.5 && t < 2.5) for (let j = 0, n = cnt(dt * 26); j < n; j++) {
        const p = wp(g, 0.02 + R(0.03), 0.95, -0.44 + R(0.03));
        puffX(p.x, p.y, p.z, 0.05 + R(0.04), R(0.03), 0.42 + R(0.08), Math.random() < 0.35 ? EMBER : COAL, 1, 0.036, 0.03, 0.5, 0, 0.3);
      }
      m._ram = t < 1.3 ? 0 : Math.sin(Math.min(1, (t - 1.3) / 2.0) * Math.PI);
    }, () => { m._ram = 0; });
  }
  // cold start: the bed is dark, the igniter sparks and the first smoke rises from the pre-burn chamber
  function ignite(m) {
    const g = m.g, dur = 5;
    focus(boxOf(g, -0.16, 0.76, -0.36, 0.18, 1.0, -0.16), dur, 0xff5a1f);
    play('ig' + m.i, dur, (t, dt) => {
      for (let j = 0, n = cnt(dt * 40); j < n; j++) { const p = wp(g, 0.05 + R(0.1), 0.8, -0.3 + R(0.02)); puffX(p.x, p.y, p.z, R(0.3), 0.25 + Math.random() * 0.4, R(0.3), [3.4, 1.1 + Math.random(), 0.2], 0.95, 0.04, 0.01, 0.45, -0.6, 0.5); }
      if (t > 0.8) for (let j = 0, n = cnt(dt * 18); j < n; j++) { const p = wp(g, R(0.2), 0.96, -0.26 + R(0.1)); puffX(p.x, p.y, p.z, R(0.08), 0.25, R(0.08), [0.36, 0.35, 0.34], 0.34, 0.06, 0.3, 1.9, 0.12, 0.6); }
    });
  }
  // flare-up under one skewer: flames for a second, then the mist comes down and steam goes up (pos: world, at the skewer)
  function flare(key, pos, wet) {
    const dur = wet ? 3.0 : 3.4, fEnd = wet ? 1.5 : 3.1;
    focus(new THREE.Box3().setFromCenterAndSize(pos, new THREE.Vector3(0.09, 0.3, 0.42)), dur, 0xff3a1f);
    play('fl' + key, dur, (t, dt) => {
      if (t < fEnd) for (let j = 0, n = cnt(dt * 130); j < n; j++)
        puff(pos.x + R(0.04), pos.y - 0.1 + R(0.04), pos.z + R(0.3), R(0.1), 0.5 + Math.random() * 0.5, R(0.1), [3.4, 1.0 + Math.random() * 0.9, 0.15], 0.85, 0.07, 0.015, 0.34, 0.6, 1);
      if (!wet) return;
      if (t > 1.1 && t < 2.2) for (let j = 0, n = cnt(dt * 110); j < n; j++)
        puff(pos.x + R(0.02), pos.y + 0.16, pos.z + R(0.2), R(0.25), -0.7, R(0.3), [0.7, 0.86, 1.1], 0.5, 0.02, 0.07, 0.4, -0.5, 1);
      if (t > 1.4 && Math.random() < dt * 30) puff(pos.x + R(0.06), pos.y - 0.02, pos.z + R(0.3), R(0.1), 0.35, R(0.1), [0.95, 0.95, 0.95], 0.3, 0.06, 0.26, 1.3, 0.2, 0.8);
    });
  }
  // emergency water: the wide nozzle sprays the whole bed and a cloud of steam goes up
  // (sec: how long the water runs on this screen; at least 2.4 s, so it can be seen in a sped-up run)
  function drench(m, delay = 0, sec = 0) {
    const g = m.g, run = Math.max(2.4, sec), dur = run + 1.2, y = DIM.bedY;
    focus(boxOf(g, -0.17, y - 0.06, -0.17, 0.17, y + 0.2, 0.3), dur, 0x2f8fff, delay);
    play('dr' + m.i, dur, (t, dt) => {
      if (t < run) for (let j = 0, n = cnt(dt * 150); j < n; j++) {
        const p = wp(g, -0.1 + R(0.03), y + 0.16, -0.13);
        puff(p.x, p.y, p.z, 0.25 + R(0.9), -0.15 + R(0.2), 0.9 + Math.random() * 0.9, [0.62, 0.82, 1.15], 0.6, 0.025, 0.09, 0.42, -1.6, 1.2);
      }
      if (t > 0.35) for (let j = 0, n = cnt(dt * 70); j < n; j++) {
        const p = wp(g, R(0.28), y + 0.04, 0.06 + R(0.4));
        puff(p.x, p.y, p.z, R(0.15), 0.45 + Math.random() * 0.4, R(0.15), [0.96, 0.96, 0.96], 0.34, 0.09, 0.42, 1.7, 0.25, 0.7);
      }
    }, null, delay);
  }
  // water refill: a jug tips into the filler at the front of the water bay (ctl: the module that holds the tank)
  function water(ctl, cap, delay = 0) {
    const dur = 3.4; let jug = null;
    const c = ctl.localToWorld(cap.clone());
    focus(new THREE.Box3().setFromCenterAndSize(ctl.localToWorld(new THREE.Vector3(cap.x - 0.09, 0.24, cap.z)), new THREE.Vector3(0.3, 0.38, 0.08)), dur, 0x2f8fff, delay);
    play('wa', dur, (t, dt, k) => {
      if (!jug) jug = prop('jug');
      jug.position.set(c.x + 0.1, c.y + 0.22 + 0.03 * Math.sin(k * 3.1), c.z + 0.14); jug.rotation.set(0, 0, 0); jug.rotateZ(0.9 + 0.5 * ease(k * 2));
      if (k < 0.88) for (let j = 0, n = cnt(dt * 110); j < n; j++) puff(c.x + 0.03 + R(0.01), c.y + 0.16, c.z + 0.13 + R(0.01), -0.12, -0.3, -0.35, [0.55, 0.8, 1.2], 0.75, 0.03, 0.035, 0.3, -2.2, 0.2);
    }, () => { if (jug) jug.visible = false; jug = null; }, delay);
  }
  // a container being refilled from above: a short stream of its own stuff falls in (pos: world, top of the container)
  let pourN = 0;
  function pour(pos, col, sec = 1.4, delay = 0) {
    const x = pos.x, y = pos.y, z = pos.z;
    play('po' + (pourN++ % 24), sec, (t, dt, k) => {
      if (k < 0.85) for (let j = 0, n = cnt(dt * 34); j < n; j++) puff(x + R(0.012), y + 0.2, z + R(0.012), R(0.03), -0.25, R(0.03), col, 0.9, 0.026, 0.03, 0.34, -2.4, 0.2);
    }, null, delay);
  }
  return { play, busy, update, reset, solid, puff, focus, focusList: () => frames.filter((f) => now >= f.from - 0.3 && now < f.until), boxOf, wp, fuelDrawer, ashDrawer, shake, feed, ignite, flare, drench, water, pour, get now() { return now; }, set rate(v) { rate = v; }, get active() { return tl.size; } };
}
