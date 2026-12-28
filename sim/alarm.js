// Operator alarm: what the line does when a person must act. The signal tower on the hood (main.js lights it from
// lamp()), its buzzer (played here with Web Audio) and a banner that says in plain words what to do.
//
// An alert is { id, lvl: 'red' | 'amber', title, todo, fix?: { label, fn }, show?: fn, dark?: true (no power: no buzzer) }.
//  - red   = act now: the tower flashes red and the buzzer beeps every 1.6 s until someone taps Silence.
//            Silenced, the lamp stays steady red until the cause is gone. A new red alert buzzes again.
//  - amber = soon: steady amber lamp and one soft chime when it appears.
//  - none  = steady green.
const BUZZ_EVERY = 1.6;

export function makeAlarm({ el, edge, onChange }) {
  let mute = localStorage.getItem('alarmMute') === '1';
  let ctx = null, list = [], topId = '', nextBuzz = 0, open = false, fxOpen = false;
  // on a phone an amber notice starts as one line (it would cover half the 3D); red always shows in full
  const big = new Set(), narrow = matchMedia('(max-width: 820px)');
  narrow.addEventListener?.('change', () => render(true));
  const acked = new Set(), seen = new Set();
  const baseTitle = document.title;

  // browsers start sound only after a tap or key press
  // A press on the banner holds its redraws until the finger lifts: rebuilding it under the finger would replace the
  // button between pointerdown and pointerup, and the browser would then never fire its click.
  let held = false, owed = false;
  function unlock(e) {
    const key = e?.type === 'keydown';
    if (el.contains(e?.target) && (key ? e.key === ' ' : e?.type === 'pointerdown')) held = true; // Space clicks on release, like a finger
    if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { ctx = null; } }
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    render(!key); // a key press must not rebuild the banner: the button it is meant for would be gone
  }
  function release() { if (!held) return; held = false; setTimeout(() => { if (owed && !held) { owed = false; render(true); } }, 60); }
  addEventListener('pointerdown', unlock, { capture: true });
  addEventListener('pointerup', release, { capture: true });
  addEventListener('pointercancel', release, { capture: true });
  addEventListener('keydown', unlock, { capture: true });
  addEventListener('keyup', release, { capture: true });
  addEventListener('blur', release);
  const live = () => !mute && ctx && ctx.state === 'running';

  function tone(f, t0, d, vol, type = 'square') {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + 0.006);
    g.gain.setValueAtTime(vol, t0 + d - 0.012); g.gain.linearRampToValueAtTime(0, t0 + d);
    o.connect(g).connect(ctx.destination); o.start(t0); o.stop(t0 + d + 0.02);
  }
  // a piezo panel buzzer: three short 2.7 kHz beeps
  function buzz() { if (!live()) return; const t = ctx.currentTime + 0.02; for (let i = 0; i < 3; i++) tone(2700, t + i * 0.19, 0.11, 0.05); }
  // amber: a soft two-note chime
  function chime() { if (!live()) return; const t = ctx.currentTime + 0.02; tone(1320, t, 0.16, 0.08, 'sine'); tone(990, t + 0.2, 0.26, 0.08, 'sine'); }

  const unacked = () => list.filter((a) => a.lvl === 'red' && !acked.has(a.id));
  function silence() { for (const a of list) if (a.lvl === 'red') acked.add(a.id); render(true); onChange?.(); }
  function setMute(v) { mute = v; localStorage.setItem('alarmMute', v ? '1' : '0'); if (!v) unlock(); render(true); onChange?.(); }

  // called a few times a second with the current alerts, most important first
  function update(next, now = performance.now() / 1000) {
    const ids = new Set(next.map((a) => a.id));
    for (const id of [...acked]) if (!ids.has(id)) acked.delete(id);
    let newRed = false, newAmber = false;
    for (const a of next) if (!seen.has(a.id)) { if (a.lvl === 'red') newRed = true; else if (!a.quiet) newAmber = true; }
    seen.clear(); ids.forEach((id) => seen.add(id));
    list = next;
    // a power cut takes the tower and its buzzer down too: the banner still says it, the sound does not
    if (unacked().some((a) => !a.dark)) {
      if (newRed) { nextBuzz = 0; try { navigator.vibrate?.([220, 120, 220]); } catch { /* no vibration */ } }
      if (now >= nextBuzz) { buzz(); nextBuzz = now + BUZZ_EVERY; }
    } else if (newAmber) chime();
    render();
  }

  function lamp() {
    if (!list.length) return { mode: 'green', flash: false };
    const red = list.some((a) => a.lvl === 'red');
    return { mode: red ? 'red' : 'amber', flash: unacked().length > 0 };
  }

  // ---- banner ----
  let lastSig = '';
  // the banner is rebuilt when an alarm changes: keyboard focus goes back to the same button, or to the banner itself
  // when that button is gone or now belongs to another alarm (so a second press cannot act on the wrong one)
  el.tabIndex = -1;
  const BTN = ['snd', 'more', 'less', 'am', 'fix', 'show', 'ack'];
  function focused() { const f = document.activeElement; return f && f !== el && el.contains(f) ? { c: BTN.find((c) => f.classList.contains(c)), id: f.dataset.id || topId } : null; }
  function refocus(had, id) {
    if (!had) return;
    const b = !had.c ? [...el.querySelectorAll('.rest button')].find((x) => x.dataset.id === had.id) : had.id === id || BTN.indexOf(had.c) < 3 ? el.querySelector('.' + had.c) : null;
    (b || el).focus({ preventScroll: true });
  }
  function render(force) {
    if (held) { owed = true; return; }
    const top = list[0];
    // body.fx-on: an action is being shown in the 3D view (main.js). On a phone the banner folds to one line for those
    // seconds, red or not, so it does not cover what the person just pressed; a tap on the line still opens it.
    const fx = document.body.classList.contains('fx-on'); if (!fx) fxOpen = false;
    const sig = list.map((a) => `${a.id}|${a.lvl}|${a.title}|${a.todo}|${acked.has(a.id)}`).join('§') + mute + open + (ctx?.state || '') + narrow.matches + document.body.classList.contains('following') + fx + fxOpen;
    if (!force && sig === lastSig) return; lastSig = sig;
    const red = unacked().length > 0, had = focused();
    document.body.classList.toggle('alarm-red', red);
    edge.classList.toggle('on', red);
    document.title = top ? (top.lvl === 'red' ? '🔴 ' : '🟠 ') + top.title + ' · ' + baseTitle : baseTitle;
    if (!top) { el.className = ''; el.innerHTML = ''; topId = ''; open = false; onChange?.(); return; }
    const lvl = top.lvl === 'red' ? (acked.has(top.id) ? 'Act now · silenced' : 'Act now') : 'Soon';
    const more = list.length - 1;
    const sound = mute ? 'Sound off' : ctx?.state === 'running' ? 'Sound on' : 'Tap for sound';
    // on a phone a notice folds to one line; a red one too while you follow someone, so their view is not covered
    const foldable = narrow.matches && (fx || top.lvl !== 'red' || document.body.classList.contains('following'));
    if (foldable && (fx ? !fxOpen : !big.has(top.id))) {
      el.className = 'on mini ' + top.lvl + (red ? ' flash' : '');
      el.innerHTML = `<button class="am" title="Show what this is"><span class="dot"></span><b>${top.title}</b>${more ? `<span class="n">+${more}</span>` : ''}<span class="go">${top.fix ? 'What to do' : 'More'} ▾</span></button>`;
      el.firstChild.onclick = () => { if (fx) fxOpen = true; else big.add(top.id); render(true); };
      topId = top.id; refocus(had, topId); onChange?.(); return;
    }
    const fold = foldable;
    el.className = 'on ' + top.lvl + (red ? ' flash' : '') + (open ? ' open' : '');
    el.innerHTML = `<div class="ah"><span class="dot"></span><b class="lv">${lvl}</b>${more ? `<button class="more" title="Everything that needs doing">+${more} more ${open ? '▴' : '▾'}</button>` : ''}<span class="sp"></span>${fold ? '<button class="less" title="Fold this notice">Hide ▴</button>' : ''}<button class="snd${mute ? ' off' : ''}" title="Alarm sound on this device (the real buzzer is on the signal tower)">${mute ? '🔇' : '🔊'} <span>${sound}</span></button></div>
      <div class="at">${top.title}</div><div class="ad">${top.todo}</div>
      <div class="ab">${top.fix ? '<button class="fix">' + top.fix.label + '</button>' : ''}${top.show ? '<button class="show">Show me</button>' : ''}${red ? '<button class="ack">Silence</button>' : ''}</div>
      ${open && more ? '<div class="rest">' + list.slice(1).map((a, i) => `<div class="ri ${a.lvl}"><span class="dot"></span><span class="rt">${a.title}</span>${a.fix ? `<button data-i="${i + 1}" data-id="${a.id}">${a.fix.label}</button>` : ''}</div>`).join('') + '</div>' : ''}`;
    const q = (s) => el.querySelector(s);
    if (q('.fix')) q('.fix').onclick = () => { top.fix.fn(); };
    if (q('.show')) q('.show').onclick = () => top.show();
    if (q('.ack')) q('.ack').onclick = silence;
    if (q('.less')) q('.less').onclick = () => { big.delete(top.id); fxOpen = false; render(true); };
    if (q('.more')) q('.more').onclick = () => { open = !open; render(true); };
    q('.snd').onclick = () => setMute(!mute);
    el.querySelectorAll('.rest button[data-i]').forEach((b) => b.onclick = () => list[+b.dataset.i]?.fix?.fn());
    topId = top.id; refocus(had, topId);
    onChange?.();
  }

  return { update, lamp, silence, setMute, get muted() { return mute; }, get list() { return list; } };
}
