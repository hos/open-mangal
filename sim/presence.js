// Who else has the simulator open, and following one of them: your camera moves with theirs.
// Talks to POST /presence on the same server (sim-server.mjs). One request both reports this viewer's view and
// fetches everyone else's: a few times a second while the view moves or while following, every 2.5 s when idle.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ADJ = ['Brave', 'Sunny', 'Quiet', 'Lucky', 'Swift', 'Clever', 'Jolly', 'Calm', 'Bold', 'Merry', 'Gentle', 'Witty', 'Happy', 'Mighty', 'Cozy', 'Rapid', 'Bright', 'Noble', 'Spicy', 'Smoky', 'Crispy', 'Golden'];
const ANIMAL = ['Otter', 'Lynx', 'Fox', 'Panda', 'Falcon', 'Beaver', 'Heron', 'Badger', 'Koala', 'Bison', 'Owl', 'Dolphin', 'Tiger', 'Moose', 'Gecko', 'Yak', 'Puffin', 'Lemur', 'Walrus', 'Ibex', 'Marten', 'Crane'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const secret = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
export const color = (hue) => `hsl(${hue} 62% 44%)`;
export const initials = (nick) => nick.split(/\s+/).map((w) => w[0] || '').join('').slice(0, 2).toUpperCase();

function identity() {
  let me = null;
  try { me = JSON.parse(localStorage.getItem('nick') || 'null'); } catch {}
  if (!me?.nick) { me = { nick: `${pick(ADJ)} ${pick(ANIMAL)}`, hue: Math.floor(Math.random() * 360) }; localStorage.setItem('nick', JSON.stringify(me)); }
  // one id per tab (two tabs on one phone are two viewers), kept across reloads of that tab
  let id = sessionStorage.getItem('pid'); if (!id) { id = rid(); sessionStorage.setItem('pid', id); }
  // this tab's secret: only the server sees it, so nobody else can post as this viewer or remove them
  let key = sessionStorage.getItem('pkey'); if (!key) { key = secret(); sessionStorage.setItem('pkey', key); }
  return { ...me, id, key };
}

// getState(): what this viewer sees right now (camera, line, versions, part, tab, who they follow).
// describe(st): one line on what a viewer is looking at. onFollow(peer|null): start / stop following.
// onUpdate(peer): the followed viewer's latest state.
export function makePresence({ getState, describe, onFollow, onUpdate, onPeers }) {
  const me = identity();
  const P = { me, peers: [], watchers: [], followId: null, online: false };
  let lastSent = '', lastT = 0, busy = false, fails = 0, open = false, none = false;

  // ---------- network ----------
  async function post(st) {
    busy = true;
    try {
      const r = await fetch('presence', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: me.id, key: me.key, nick: me.nick, hue: me.hue, st }) });
      // a plain file host (GitHub Pages) has no /presence at all: drop the viewers list instead of retrying forever
      if ([404, 405, 501].includes(r.status) && !P.online) { none = true; btn.hidden = true; return; }
      if (r.status === 403) { me.id = rid(); me.key = secret(); sessionStorage.setItem('pid', me.id); sessionStorage.setItem('pkey', me.key); lastSent = ''; } // the id is taken: come in under a new one
      if (!r.ok) throw new Error(r.status);
      const j = await r.json(); fails = 0; P.online = true;
      P.peers = j.peers.sort((a, b) => a.since - b.since); P.watchers = j.watchers || [];
      if (P.followId) {
        const f = P.peers.find((p) => p.id === P.followId);
        if (f) onUpdate(f); else { const nick = P.followNick; stop(); onFollow(null, `${nick} left, so your camera is yours again.`); }
      }
      render(); onPeers?.(P.peers);
    } catch { fails++; if (fails > 2) { P.online = false; render(); } }
    finally { busy = false; }
  }
  function tick() {
    if (none) return;
    const now = performance.now();
    if (!busy) {
      const st = getState(); st.fol = P.followId || ''; const s = JSON.stringify(st);
      const gap = now - lastT, back = fails > 2 ? 10000 : 0;
      const due = back ? gap > back
        : P.followId ? gap > 220 // following: fetch their view often
          : s !== lastSent ? gap > 200 // my view moved: tell the others (and my followers) soon
            : gap > (document.hidden ? 6000 : open || P.watchers.length ? 1000 : 2500);
      if (due) { lastSent = s; lastT = now; post(st); }
    }
    setTimeout(tick, 100);
  }
  addEventListener('pagehide', () => { if (!none) try { navigator.sendBeacon('presence/leave', JSON.stringify({ id: me.id, key: me.key })); } catch {} });

  // ---------- following ----------
  function follow(id) {
    const p = P.peers.find((x) => x.id === id); if (!p) return;
    P.followId = id; P.followNick = p.nick; lastT = 0;
    document.body.classList.add('following');
    render(); onFollow(p); closePop(); // bar first, so the caption under it is placed below its real height
  }
  function stop() {
    if (!P.followId) return;
    P.followId = null; P.followNick = '';
    document.body.classList.remove('following');
    render();
  }
  P.stop = (why) => { if (!P.followId) return; stop(); onFollow(null, why); };
  P.follow = follow;

  // ---------- UI: header button, list, follow bar ----------
  const btn = $('#onlineBtn'), pop = $('#onlinePop'), bar = $('#followBar');
  function closePop() { lastPop = ''; open = false; pop.classList.remove('open'); btn.classList.remove('on'); }
  btn.onclick = (e) => { e.stopPropagation(); open = !open; pop.classList.toggle('open', open); btn.classList.toggle('on', open); if (open) { lastT = 0; render(); } };
  addEventListener('pointerdown', (e) => { if (open && !e.target.closest('#onlinePop, #onlineBtn')) closePop(); });
  // a list redrawn under a finger eats the tap: hold redraws while a press is on the list or the bar,
  // and skip them when nothing changed
  let pressing = false, lastPop = '', lastBar = '';
  for (const el of [pop, bar]) el.addEventListener('pointerdown', () => { pressing = true; });
  addEventListener('pointerup', () => setTimeout(() => { pressing = false; }, 0));
  addEventListener('pointercancel', () => { pressing = false; });
  const ava = (p, cls = '') => `<i class="ava ${cls}" style="background:${color(p.hue)}">${esc(initials(p.nick))}</i>`;

  function render() {
    // header button: up to three faces and the number of people here (you included)
    const n = P.peers.length + 1;
    btn.innerHTML = `<span class="faces">${[me, ...P.peers].slice(0, 3).map((p) => ava(p)).join('')}</span><b>${P.online ? n : '–'}</b><span class="long">online</span>`;
    btn.title = P.online ? `${n} ${n === 1 ? 'person' : 'people'} online` : 'Online list unavailable';
    btn.classList.toggle('off', !P.online);
    // follow bar (replaces the Try row while following)
    const f = P.followId && P.peers.find((p) => p.id === P.followId);
    if (f) {
      const what = describe(f.st);
      const hb = `${ava(f)}<div class="ft"><b>Following ${esc(f.nick)}</b><span>${esc(what || 'you see what they see')}</span></div><button id="followStop">Stop</button>`;
      if (hb !== lastBar && !pressing) {
        lastBar = hb; bar.innerHTML = hb;
        $('#followStop').onclick = () => P.stop('You stopped following. The camera is yours again.');
      }
    } else lastBar = '';
    if (!open || pressing) return;
    const w = P.watchers.length;
    let h = `<div class="oh"><b>Online now</b><span>${n} ${n === 1 ? 'person' : 'people'}</span></div>
    <div class="orow me">${ava(me)}<div class="ot"><b>${esc(me.nick)} <small>you</small></b><span>${w ? `${w} ${w === 1 ? 'person is' : 'people are'} following your view` : 'Others see this name'}</span></div><button class="small" id="renameMe" title="Pick another random name">New name</button></div>`;
    if (!P.online) h += '<p class="oempty">Can\'t reach the online list right now. Retrying…</p>';
    else if (!P.peers.length) h += '<p class="oempty">Nobody else is here right now. Send someone the link and they show up in this list.</p>';
    for (const p of P.peers) {
      const on = p.id === P.followId, what = describe(p.st), fol = p.st?.fol === me.id;
      h += `<div class="orow${on ? ' on' : ''}">${ava(p)}<div class="ot"><b>${esc(p.nick)}${fol ? ' <small>follows you</small>' : ''}</b><span>${esc(what)}</span></div>
      <button class="small ${on ? 'on' : 'primary'}" data-fol="${esc(p.id)}">${on ? 'Stop' : 'Follow'}</button></div>`;
    }
    if (P.peers.length) h += '<p class="ohint">Follow = your camera moves with theirs, and you see their line, versions and the part they tapped. Drag the view or tap Stop to take it back.</p>';
    if (h === lastPop) return;
    lastPop = h; pop.innerHTML = h;
    pop.querySelectorAll('[data-fol]').forEach((b) => b.onclick = () => (b.dataset.fol === P.followId ? P.stop('You stopped following. The camera is yours again.') : follow(b.dataset.fol)));
    $('#renameMe').onclick = () => { me.nick = `${pick(ADJ)} ${pick(ANIMAL)}`; me.hue = Math.floor(Math.random() * 360); localStorage.setItem('nick', JSON.stringify({ nick: me.nick, hue: me.hue })); lastT = 0; lastPop = ''; render(); };
  }
  render(); tick();
  return P;
}
