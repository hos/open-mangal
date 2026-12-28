// Static batching. The line has ~1,400 separate pieces; drawing each one is a separate GPU call, and that —
// not pixels — is what makes the scene heavy. Pieces that never move on their own are merged into one mesh per
// (rigid group, look): same geometry, same material, same transform, so the picture is identical, but the GPU
// gets a few hundred calls instead of ~1,400.
//
// The original pieces stay in the scene on layer 1: the camera and the shadow pass skip them, the click ray
// still hits them, so every part stays clickable and keeps its name. The highlighted part and parts a cut
// hides are left out of the merge — refresh() rebuilds only the merged meshes whose members changed.
//
// Second step (perf1): merged pieces that share a look are drawn together across the whole line. Each (look) gets
// one THREE.BatchedMesh holding one geometry per rigid group; the group's world matrix is copied into the batch
// whenever it moves (sync(), once per frame). Same vertices, same material, same shadows — the GPU just gets them
// in one multi-draw call per look instead of one call per group (about 840 calls become about 90).
//
// Never merged: anything the simulation reaches by reference (moved, recoloured or hidden on its own), the
// children of groups it walks piece by piece (coal lumps, grate bars, ash, mist), skewers, transparent pieces,
// casings (X-ray turns them clear one by one) and mirrored pieces.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const PROXY_LAYER = 1;
// userData keys whose group's children main.js animates one by one
const WALKED = new Set(['lumps', 'pre', 'grate', 'ashFall', 'mistFx', 'drenchFx', 'trays']);
// parts whose material or visibility main.js changes per piece
const DENY = new Set(['coal_bed', 'coal_pre', 'g_grate', 's_pass_leds', 'g_igniter', 's_skewers']);
const SKIP_UD = ['explode', 'skRef', 'meat', 'sk', 'skin'];

function refsOf(root) {
  const refs = new Set(), walked = new Set(), seen = new Set();
  const scan = (v, key, depth) => {
    if (!v || typeof v !== 'object' || depth > 6) return;
    if (v.isObject3D) { refs.add(v); if (WALKED.has(key)) walked.add(v); return; }
    if (seen.has(v) || ArrayBuffer.isView(v) || v.isMaterial || v.isBufferGeometry || v.isTexture) return;
    seen.add(v);
    if (Array.isArray(v)) v.forEach((x) => scan(x, key, depth + 1));
    else if (Object.getPrototypeOf(v) === Object.prototype) for (const k in v) scan(v[k], k, depth + 1);
  };
  root.traverse((o) => { for (const k in o.userData) scan(o.userData[k], k, 0); });
  return { refs, walked };
}

const baseCompile = THREE.Material.prototype.onBeforeCompile;
function matKey(m) {
  if (m.onBeforeCompile !== baseCompile) return m.uuid;
  const out = [m.type];
  for (const k of Object.keys(m).sort()) {
    if (k === 'uuid' || k === 'id' || k === 'version' || k === 'name') continue;
    const v = m[k];
    if (v === null || v === undefined) continue;
    const t = typeof v;
    if (t === 'number' || t === 'string' || t === 'boolean') out.push(k + '=' + v);
    else if (v.isColor) out.push(k + '=' + v.getHexString());
    else if (v.isTexture) out.push(k + '=' + v.uuid);
    else if (v.isVector2 || v.isVector3 || v.isEuler) out.push(k + '=' + v.toArray().join(','));
    else if (t === 'object' && Object.keys(v).length) out.push(k + '=' + JSON.stringify(v));
  }
  return out.join('|');
}
function geoKey(g) {
  return (g.index ? 'i' : 'n') + Object.keys(g.attributes).sort().map((k) => { const a = g.attributes[k]; return k + a.itemSize + (a.normalized ? 'n' : '') + a.array.constructor.name; }).join(',');
}

const noRay = () => {};
const _inv = new THREE.Matrix4(), _rel = new THREE.Matrix4();

export function makeBatcher(root) {
  const { refs, walked } = refsOf(root);
  const isAnchor = (p) => p === root || refs.has(p) || walked.has(p) || !!p.userData.explode;
  const cands = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.isBatchedMesh || !o.parent || o.children.length) return;
    if (refs.has(o) || walked.has(o.parent) || Array.isArray(o.material) || o.material.transparent) return;
    if (DENY.has(o.userData.part) || SKIP_UD.some((k) => o.userData[k])) return;
    const g = o.geometry; if (!g || !g.attributes.position || Object.keys(g.morphAttributes).length) return;
    let a = o.parent; const chain = [];
    while (!isAnchor(a)) { chain.push(a); a = a.parent; }
    cands.push({ o, anchor: a, chain, geo: geoKey(g) });
  });
  const live = new Map(); // look key → { sig, mesh, items: [{ anchor, id }] | null }
  let anchors = [];       // every rigid group that has geometry in a BatchedMesh: { a, vis, last, items: [{ mesh, id }] }

  function drop(key) {
    const cur = live.get(key); if (!cur) return;
    cur.mesh.removeFromParent();
    if (cur.mesh.isBatchedMesh) cur.mesh.dispose(); else cur.mesh.geometry.dispose();
    if (cur.ownMat) cur.mesh.material.dispose();
    live.delete(key);
  }
  // the pieces of one rigid group with one look, as one geometry in the group's own coordinates
  function mergedGeo(gr) {
    const inv = new THREE.Matrix4().copy(gr.anchor.matrixWorld).invert();
    const geos = gr.list.map((o) => { const g = o.geometry.clone(); g.clearGroups(); return g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)); });
    const geo = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
    if (geos.length > 1) geos.forEach((g) => g.dispose());
    return geo;
  }
  function refresh(exclude = null) {
    root.updateMatrixWorld(true);
    const looks = new Map(); // look key → Map(anchor id → { anchor, list })
    for (const c of cands) {
      const o = c.o;
      o.layers.set(0);
      if (!o.visible || o.userData.part === exclude || c.chain.some((p) => !p.visible)) continue;
      _inv.copy(c.anchor.matrixWorld).invert(); _rel.multiplyMatrices(_inv, o.matrixWorld);
      if (_rel.determinant() <= 0) continue;
      const key = [matKey(o.material), c.geo, o.castShadow, o.receiveShadow, o.renderOrder].join('#');
      let lk = looks.get(key); if (!lk) looks.set(key, (lk = new Map()));
      let gr = lk.get(c.anchor.id); if (!gr) lk.set(c.anchor.id, (gr = { anchor: c.anchor, list: [] }));
      gr.list.push(o);
    }
    const alone = (lk) => lk.size === 1 && lk.values().next().value.list.length < 2; // a single piece: drawn as itself
    for (const key of [...live.keys()]) if (!looks.has(key) || alone(looks.get(key))) drop(key);
    let merged = 0;
    for (const [key, lk] of looks) {
      if (alone(lk)) continue;
      const grs = [...lk.values()];
      const sig = grs.map((gr) => gr.anchor.id + ':' + gr.list.map((o) => o.id).join(',')).join(';');
      const cur = live.get(key);
      if (!cur || cur.sig !== sig) {
        drop(key);
        const geos = grs.map(mergedGeo);
        if (geos.some((g) => !g)) { geos.forEach((g) => g && g.dispose()); continue; }
        const a = grs[0].list[0], ownMat = a.material.onBeforeCompile === baseCompile, mat = ownMat ? a.material.clone() : a.material;
        let m, items = null;
        if (grs.length === 1) { m = new THREE.Mesh(geos[0], mat); grs[0].anchor.add(m); } // one rigid group: a plain merged mesh that rides on it
        else {
          let nv = 0, ni = 0; for (const g of geos) { nv += g.attributes.position.count; ni += g.index ? g.index.count : 0; }
          m = new THREE.BatchedMesh(grs.length, nv, Math.max(ni, 1), mat);
          m.sortObjects = false;     // opaque: the depth buffer orders them, the picture does not depend on draw order
          m.frustumCulled = false;   // each group is culled on its own (perObjectFrustumCulled), by its own bounding sphere
          items = grs.map((gr, i) => { const g = geos[i]; g.computeBoundingBox(); g.computeBoundingSphere(); const id = m.addInstance(m.addGeometry(g)); g.dispose(); return { anchor: gr.anchor, id }; });
          root.add(m);
        }
        m.castShadow = a.castShadow; m.receiveShadow = a.receiveShadow; m.renderOrder = a.renderOrder;
        m.raycast = noRay; m.userData = { batch: true, basePos: new THREE.Vector3() };
        live.set(key, { sig, mesh: m, items, ownMat });
      }
      for (const gr of grs) { for (const o of gr.list) o.layers.set(PROXY_LAYER); merged += gr.list.length; }
    }
    // which rigid groups feed which batches
    const byA = new Map();
    for (const cur of live.values()) if (cur.items) for (const it of cur.items) {
      let r = byA.get(it.anchor); if (!r) byA.set(it.anchor, (r = { a: it.anchor, vis: null, last: new Float64Array(16).fill(NaN), items: [] }));
      r.items.push({ mesh: cur.mesh, id: it.id });
    }
    anchors = [...byA.values()];
    sync();
    return { pieces: cands.length, merged, meshes: live.size };
  }
  // once per frame, after the scene's world matrices are up to date: move each batched group to where its rigid
  // group is now, and hide it when that group (or anything above it) is hidden or has left the scene
  function sync() {
    const rw = root.matrixWorld.elements, rootId = rw[0] === 1 && rw[5] === 1 && rw[10] === 1 && rw[12] === 0 && rw[13] === 0 && rw[14] === 0 && rw[1] === 0 && rw[2] === 0 && rw[4] === 0 && rw[6] === 0 && rw[8] === 0 && rw[9] === 0;
    if (!rootId) _inv.copy(root.matrixWorld).invert();
    for (const r of anchors) {
      let p = r.a, vis = true;
      while (p && p !== root) { if (!p.visible) { vis = false; break; } p = p.parent; }
      if (!p) vis = false;
      if (vis !== r.vis) { r.vis = vis; for (const it of r.items) it.mesh.setVisibleAt(it.id, vis); }
      if (!vis) continue;
      const e = r.a.matrixWorld.elements, l = r.last;
      let same = true; for (let i = 0; i < 16; i++) if (e[i] !== l[i]) { same = false; break; }
      if (same) continue;
      for (let i = 0; i < 16; i++) l[i] = e[i];
      const mw = rootId ? r.a.matrixWorld : _rel.multiplyMatrices(_inv, r.a.matrixWorld);
      for (const it of r.items) it.mesh.setMatrixAt(it.id, mw);
    }
  }
  function dispose() { for (const key of [...live.keys()]) drop(key); anchors = []; }
  return { refresh, sync, dispose };
}

// Many separate geometries that share one look, drawn in one call: used for the raw skewers hanging in a fridge
// rack (each skewer's food is its own geometry). Slots are reused by geometry size; the buffers grow on demand.
export function makeGeoPool(parent, material, maxItems) {
  let mesh = null, capV = 0, capI = 0, usedV = 0, usedI = 0;
  const free = new Map(), slots = []; // size key → free slot ids; slot id → { key, inst }
  // → slot id, or -1 when the pool is full (the caller then draws that item on its own)
  function add(geo) {
    const nv = geo.attributes.position.count, ni = geo.index ? geo.index.count : 0, key = nv + '|' + ni;
    const fl = free.get(key);
    if (!mesh) {
      capV = nv * 26; capI = Math.max(ni * 26, 1);
      mesh = new THREE.BatchedMesh(maxItems, capV, capI, material);
      mesh.sortObjects = false; mesh.frustumCulled = false; mesh.raycast = noRay; mesh.userData = { batch: true, basePos: new THREE.Vector3() };
      parent.add(mesh);
    }
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    if (!geo.boundingBox) geo.computeBoundingBox();
    if (fl && fl.length) { const s = fl.pop(), sl = slots[s]; mesh.setGeometryAt(sl.gid, geo); mesh.setVisibleAt(sl.inst, true); return s; }
    if (slots.length >= maxItems) return -1;
    if (usedV + nv > capV || usedI + ni > capI) { // grow by a few items' worth at a time
      capV = Math.max(capV, usedV + nv * 26); capI = Math.max(capI, usedI + ni * 26, 1);
      mesh.setGeometrySize(capV, capI);
    }
    const gid = mesh.addGeometry(geo), inst = mesh.addInstance(gid);
    usedV += nv; usedI += ni;
    slots.push({ key, gid, inst });
    return slots.length - 1;
  }
  function remove(s) { const sl = slots[s]; mesh.setVisibleAt(sl.inst, false); let fl = free.get(sl.key); if (!fl) free.set(sl.key, (fl = [])); fl.push(s); }
  return {
    add, remove,
    setMatrix(s, m) { mesh.setMatrixAt(slots[s].inst, m); },
    setColor(s, c) { if (mesh._colorsTexture || c.r !== 1 || c.g !== 1 || c.b !== 1) mesh.setColorAt(slots[s].inst, c); },
    get mesh() { return mesh; },
  };
}
