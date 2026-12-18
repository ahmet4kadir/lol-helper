/**
 * The phone page: one self-contained document, no build step. Everything that
 * comes from the client (chat above all) is inserted as text, never as HTML.
 */
export const REMOTE_PAGE = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>LoL Helper</title>
<style nonce="__NONCE__">
:root { color-scheme: dark; --bg:#0b0e14; --panel:#131821; --panel2:#1a2130; --border:#243043; --text:#e6ebf2; --muted:#8a97ab; --gold:#c8aa6e; --red:#ef4444; --ok:#22c55e }
* { box-sizing:border-box }
[hidden] { display:none !important }
body { margin:0; background:var(--bg); color:var(--text); font:16px/1.4 system-ui, sans-serif; padding-bottom:90px }
header { position:sticky; top:0; z-index:2; background:var(--panel); border-bottom:1px solid var(--border); padding:12px 16px; display:flex; justify-content:space-between; gap:12px }
main { padding:12px; display:grid; grid-template-columns:minmax(0,1fr); gap:12px; max-width:720px; margin:auto }
section { background:var(--panel); border:1px solid var(--border); border-radius:10px; padding:12px }
h2 { margin:0 0 8px; font-size:13px; color:var(--muted) }
button, input { font:inherit; color:var(--text); background:var(--panel2); border:1px solid var(--border); border-radius:8px; padding:10px 14px; min-height:44px }
button.go { background:var(--gold); border-color:var(--gold); color:#000; font-weight:600 }
button:disabled { opacity:.45 }
.muted { color:var(--muted) }
.row { display:flex; gap:8px; align-items:center; flex-wrap:wrap }
.ally { display:grid; grid-template-columns:40px 1fr; gap:4px 10px; align-items:center; padding:8px 0; border-top:1px solid var(--border) }
.ally:first-of-type { border-top:0 }
.ally .row { grid-column:1 / -1 }
.ally .row button { padding:6px 10px; font-size:14px }
#requests { border-color:var(--gold) }
#requests p { margin:0 0 8px }
img, .noimg { width:40px; height:40px; border-radius:8px; background:var(--panel2); display:block }
.strip { display:flex; flex-wrap:wrap; gap:6px }
#bans img { width:30px; height:30px; opacity:.6 }
#search { width:100%; margin-bottom:10px }
#grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(68px,1fr)); gap:6px; max-height:46vh; overflow:auto }
#grid button { padding:6px 2px; font-size:11px; display:grid; justify-items:center; gap:4px; overflow:hidden }
#grid button.on { border-color:var(--gold); color:var(--gold) }
#log { max-height:34vh; overflow:auto; overflow-wrap:anywhere; margin-bottom:8px }
#log b { color:var(--muted); font-weight:600 }
#log .self b { color:var(--gold) }
form { display:flex; gap:8px }
form input { flex:1; min-width:0 }
#lockbar { position:fixed; inset:auto 0 0 0; padding:12px; background:var(--panel); border-top:1px solid var(--border) }
#lockbar button { width:100%; max-width:696px; display:block; margin:auto }
#toast { position:fixed; left:50%; transform:translateX(-50%); bottom:96px; z-index:3; background:var(--text); color:#000; border-radius:8px; padding:8px 14px; max-width:90vw }
</style>
</head>
<body>
<header><strong id="title">Connecting…</strong><span id="timer" class="muted"></span></header>
<main>
  <section id="idle" hidden><span id="idletext" class="muted"></span></section>
  <section id="ready" hidden>
    <h2>Match found</h2>
    <div class="row"><button class="go" id="accept">Accept</button><button id="decline">Decline</button><span id="response" class="muted"></span></div>
  </section>
  <section id="requests" hidden></section>
  <section id="choose" hidden>
    <h2 id="choosetitle"></h2>
    <input id="search" type="search" placeholder="Search champion" aria-label="Search champion" autocomplete="off">
    <div id="grid"></div>
  </section>
  <section id="loadout" hidden>
    <h2>Spells and runes</h2>
    <button id="setloadout">Use the recommended ones</button>
  </section>
  <section id="team" hidden><h2>Your team</h2><div id="allies"></div></section>
  <section id="chat" hidden>
    <h2>Chat</h2>
    <div id="log"></div>
    <form id="send"><input id="text" maxlength="300" placeholder="Message" aria-label="Message" autocomplete="off"><button class="go">Send</button></form>
  </section>
  <section id="others" hidden><h2>Enemy team</h2><div id="enemies" class="strip"></div><h2 id="banstitle">Bans</h2><div id="bans" class="strip"></div></section>
</main>
<div id="lockbar" hidden><button class="go" id="lock"></button></div>
<div id="toast" role="status" hidden></div>
<script nonce="__NONCE__">
'use strict';
var key = location.hash.slice(1), champs = {}, list = [], view = null, shown = {}, cue = '', stopped = false, toastTimer = 0;
function $(id) { return document.getElementById(id); }
function el(tag, text, cls) { var e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; }
function icon(id) {
  var c = champs[id];
  if (!c) return el('span', null, 'noimg');
  var i = el('img'); i.alt = c.name; i.title = c.name; i.loading = 'lazy';
  i.src = 'https://ddragon.leagueoflegends.com/cdn/img/champion/tiles/' + encodeURIComponent(c.key) + '_0.jpg';
  return i;
}
function name(id) { return champs[id] ? champs[id].name : ''; }
function toast(t) { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(function () { $('toast').hidden = true; }, 3000); }
async function api(path, body) {
  var r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'x-key': key }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 403) { stopped = true; throw new Error('This link has expired. Scan the code in the app again.'); }
  return r.json();
}
async function act(body, quiet) {
  try { var r = await api('/api/do', body); if (!r.ok) toast(r.error); else if (!quiet) toast(r.message); refresh(); return r.ok; }
  catch (e) { toast(e.message); return false; }
}
/* Redraw a part only when its data changed, so scrolling and tapping are never interrupted. */
function part(id, data, draw) { var j = JSON.stringify(data); if (shown[id] !== j) { shown[id] = j; draw(); } }
function button(text, cls, fn) { var b = el('button', text, cls); b.onclick = fn; return b; }
var SWAP = { champion: 'champion', 'pick-order': 'pick order', position: 'role' };
function swapButton(w, text, cls, op) { return button(text, cls, function () { act({ type: 'swap', kind: w.kind, id: w.id, op: op }); }); }
function swapRow(a) {
  var row = el('div', null, 'row');
  a.swaps.forEach(function (w) {
    if (w.state === 'SENT') row.append(swapButton(w, 'Cancel ' + SWAP[w.kind] + ' swap', '', 'cancel'));
    else if (w.state === 'AVAILABLE') row.append(swapButton(w, 'Ask to swap ' + SWAP[w.kind], '', 'request'));
  });
  return row;
}
/* Requests run out quickly, so they sit above everything else. */
function drawRequests(allies) {
  var open = [];
  allies.forEach(function (a) { a.swaps.forEach(function (w) { if (w.state === 'RECEIVED') open.push({ a: a, w: w }); }); });
  $('requests').hidden = !open.length;
  part('requests', open, function () {
    $('requests').replaceChildren.apply($('requests'), open.map(function (o) {
      var row = el('div', null, 'row');
      row.append(swapButton(o.w, 'Accept', 'go', 'accept'), swapButton(o.w, 'Decline', '', 'decline'));
      var box = el('div'); box.append(el('p', o.a.label + (name(o.a.championId) ? ' (' + name(o.a.championId) + ')' : '') + ' wants to swap ' + SWAP[o.w.kind] + ' with you'), row);
      return box;
    }));
  });
  return open.map(function (o) { return o.w.kind + o.w.id; }).join();
}
function drawGrid() {
  var cs = view && view.champSelect, a = cs && cs.action;
  if (!a) return;
  var q = $('search').value.trim().toLowerCase(), ok = new Set(cs.available);
  part('grid', [a.id, a.championId, q, cs.available, list.length], function () {
    $('grid').replaceChildren.apply($('grid'), list.filter(function (c) { return ok.has(c.id) && c.name.toLowerCase().includes(q); }).map(function (c) {
      var b = button(null, c.id === a.championId ? 'on' : '', function () { act({ type: 'champion', championId: c.id, actionId: a.id, lock: false }, true); });
      b.append(icon(c.id), el('span', c.name)); return b;
    }));
  });
}
function render() {
  var v = view, cs = v.champSelect, a = cs && cs.action;
  var turn = a && cs.phase === 'BAN_PICK' && (a.type === 'ban' || a.type === 'pick');
  $('title').textContent = v.readyCheck ? 'Match found' : turn ? (a.type === 'ban' ? 'Your ban' : 'Your pick') : cs ? 'Champ select' + (cs.lane ? ' · ' + cs.lane : '') : 'LoL Helper';
  $('timer').textContent = cs ? cs.secondsLeft + 's' : '';
  $('idle').hidden = !!(cs || v.readyCheck);
  $('idletext').textContent = v.connected ? 'Nothing to do right now (' + v.phase + '). Keep this page open.' : 'The League client is not running.';
  $('ready').hidden = !v.readyCheck;
  if (v.readyCheck) {
    var answered = v.readyCheck.response !== 'None';
    $('accept').disabled = $('decline').disabled = answered; $('response').textContent = answered ? v.readyCheck.response : '';
  }
  var asked = drawRequests(cs ? cs.allies : []);
  var now = v.readyCheck ? 'ready' : (turn ? 'turn' + a.id : '') + asked;
  if (now && now !== cue && navigator.vibrate) navigator.vibrate([200, 100, 200]);
  cue = now;
  $('choose').hidden = !turn; $('lockbar').hidden = !(turn && a.championId > 0);
  if (turn) {
    $('choosetitle').textContent = a.type === 'ban' ? 'Tap a champion to ban' : 'Tap a champion to show it to your team';
    $('lock').textContent = (a.type === 'ban' ? 'Ban ' : 'Lock in ') + name(a.championId);
    drawGrid();
  }
  $('loadout').hidden = !(cs && cs.canSetLoadout);
  $('team').hidden = $('chat').hidden = $('others').hidden = !cs;
  if (!cs) return;
  part('allies', [cs.allies, list.length], function () {
    $('allies').replaceChildren.apply($('allies'), cs.allies.map(function (p) {
      var d = el('div', null, 'ally'), id = p.championId || p.intentId, t = el('div');
      t.append(el('div', name(id) || 'Not picked yet'), el('div', p.label + (p.self ? ' · you' : '') + (!p.championId && p.intentId ? ' · wants to play' : ''), 'muted'));
      d.append(icon(id), t); if (p.swaps.length) d.append(swapRow(p)); return d;
    }));
  });
  part('enemies', [cs.enemies, list.length], function () { $('enemies').replaceChildren.apply($('enemies'), cs.enemies.map(icon)); });
  part('bans', [cs.bans, list.length], function () { $('bans').replaceChildren.apply($('bans'), cs.bans.map(icon)); });
  part('log', cs.chat, function () {
    $('log').replaceChildren.apply($('log'), cs.chat.length ? cs.chat.map(function (m) {
      var d = el('div', null, m.self ? 'self' : ''); d.append(el('b', m.from + ': '), document.createTextNode(m.body)); return d;
    }) : [el('div', 'No messages yet.', 'muted')]);
    $('log').scrollTop = $('log').scrollHeight;
  });
}
async function refresh() {
  try {
    if (!list.length) { list = await api('/api/champions'); list.sort(function (a, b) { return a.name.localeCompare(b.name); }); list.forEach(function (c) { champs[c.id] = c; }); }
    view = await api('/api/state'); render();
  } catch (e) { $('title').textContent = stopped ? e.message : 'Connection lost, retrying…'; $('timer').textContent = ''; $('lockbar').hidden = true; }
}
async function loop() { if (!document.hidden) await refresh(); if (!stopped) setTimeout(loop, 1000); }
$('search').oninput = drawGrid;
$('accept').onclick = function () { act({ type: 'ready', accept: true }); };
$('decline').onclick = function () { act({ type: 'ready', accept: false }); };
$('lock').onclick = function () { var a = view.champSelect && view.champSelect.action; if (a) act({ type: 'champion', championId: a.championId, actionId: a.id, lock: true }); };
$('setloadout').onclick = function () { act({ type: 'loadout' }); };
$('send').onsubmit = async function (e) { e.preventDefault(); var t = $('text').value.trim(); if (t && await act({ type: 'chat', text: t }, true)) $('text').value = ''; };
window.onhashchange = function () { location.reload(); };
loop();
</script>
</body>
</html>`
