// «شیاف‌گیران خانه» — اتصال لابی، بازی، شبکه و HUD
import './style.css';
import { GameEngine } from './game/engine.js';
import { Net } from './game/net.js';
import { CHARACTERS, BOT_NAMES, toFa, fmtTime, randCode, clamp } from './game/state.js';

const $ = (id) => document.getElementById(id);
const LS = 'shiafigaran-v1';

// ── تنظیمات ذخیره‌شده ──
const settings = Object.assign({
  name: '', char: 'tando', diff: 'normal', bots: 3,
  sound: true, sens: 100, firstPerson: false, server: '',
}, load());

function load() {
  try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; }
}
function save() { try { localStorage.setItem(LS, JSON.stringify(settings)); } catch {} }

function defaultServer() {
  if (location.protocol.startsWith('http')) {
    return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  }
  return 'ws://192.168.1.10:8787';
}

// ── وضعیت برنامه ──
const App = {
  screen: 'title',
  engine: null,
  net: new Net(),
  online: false,
  isHost: false,
  roomCode: '',
  lobbyPlayers: [],       // {id,name,charId,isBot}
  myNetId: '',
  inRoom: false,
  matchStarted: false,
  botsAdded: 0,
};

// ═══════════════ ابزار UI ═══════════════
function show(id) {
  for (const s of ['screen-title', 'screen-lobby', 'screen-game']) $(s).classList.add('hidden');
  $(id).classList.remove('hidden');
}
let toastTimer = 0;
function toast(text) {
  const el = $('toast');
  if (!el) return;
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1700);
}
function netStatus(text, cls = '') {
  const el = $('net-status');
  el.textContent = text;
  el.className = 'net-status ' + cls;
}

// ═══════════════ کارت‌های کاراکتر ═══════════════
function renderChars() {
  const wrap = $('char-cards');
  wrap.innerHTML = '';
  for (const c of CHARACTERS) {
    const el = document.createElement('div');
    el.className = 'char-card' + (settings.char === c.id ? ' sel' : '');
    el.innerHTML = `
      <div class="avatar" style="background:radial-gradient(circle at 35% 30%, ${c.color2}, ${c.color})">${c.emoji}</div>
      <h4>${c.name}</h4>
      <div class="role">${c.role}</div>
      <div class="stat"><b>سرعت</b><i style="--v:${c.stats.speed * 20}%"></i></div>
      <div class="stat"><b>قدرت</b><i style="--v:${c.stats.power * 20}%"></i></div>
      <div class="stat"><b>بُرد</b><i style="--v:${c.stats.range * 20}%"></i></div>
      <div class="passive">${c.passive}</div>
      <div class="power-name">${c.power.icon} ${c.power.name} — ${c.power.desc}</div>`;
    el.onclick = () => {
      settings.char = c.id;
      save();
      renderChars();
      if (App.inRoom && App.online) App.net.send({ t: 'sel', char: c.id });
      syncLobbyList();
    };
    wrap.appendChild(el);
  }
}

// ═══════════════ لابی ═══════════════
function openLobby(online) {
  App.online = online;
  show('screen-lobby');
  $('mode-chip').textContent = online ? 'آنلاین' : 'تک‌نفره آفلاین';
  $('panel-solo').classList.toggle('hidden', online);
  $('panel-online').classList.toggle('hidden', !online);
  $('inp-name').value = settings.name || '';
  $('chk-sound').checked = settings.sound;
  $('chk-fp').checked = settings.firstPerson;
  $('rng-sens').value = settings.sens;
  $('inp-server').value = settings.server || defaultServer();
  for (const b of $('seg-diff').children) b.classList.toggle('active', b.dataset.diff === settings.diff);
  for (const b of $('seg-bots').children) b.classList.toggle('active', +b.dataset.bots === settings.bots);
  renderChars();
  if (!online) {
    App.inRoom = false;
    App.lobbyPlayers = [];
    netStatus('');
  }
}

function collectName() {
  const n = ($('inp-name').value || '').trim().slice(0, 16);
  settings.name = n || 'شیاف‌گیر';
  save();
  return settings.name;
}

// ── لیست بازیکنان اتاق ──
function syncLobbyList() {
  const ul = $('player-list');
  ul.innerHTML = '';
  if (!App.lobbyPlayers.length) return;
  for (const p of App.lobbyPlayers) {
    const li = document.createElement('li');
    const ch = CHARACTERS.find(c => c.id === p.charId) || CHARACTERS[0];
    li.innerHTML = `<span class="dot"></span> ${escapeHtml(p.name)} <span style="opacity:.7;font-size:11px">${ch.emoji} ${ch.name}</span>`;
    if (p.id === App.myNetId) li.insertAdjacentHTML('beforeend', '<span class="tag">تو</span>');
    if (App.isHost && p.isBot) {
      const x = document.createElement('button');
      x.className = 'btn tiny'; x.textContent = '✕'; x.style.marginInlineStart = 'auto';
      x.onclick = () => {
        App.lobbyPlayers = App.lobbyPlayers.filter(q => q.id !== p.id);
        App.net.send({ t: 'lobby', players: App.lobbyPlayers });
        syncLobbyList();
      };
      li.appendChild(x);
    }
    if (App.isHost && !p.isBot && p.id !== App.myNetId) {
      // حذف بازیکن مهمان توسط میزبان — کلیک روی ردیف
      li.title = 'برای حذف کلیک کن (میزبان)';
      li.style.cursor = 'pointer';
      li.onclick = () => {
        App.lobbyPlayers = App.lobbyPlayers.filter(q => q.id !== p.id);
        App.net.send({ t: 'lobby', players: App.lobbyPlayers });
        syncLobbyList();
      };
    }
    ul.appendChild(li);
  }
  $('btn-start-online').classList.toggle('hidden', !(App.isHost && App.lobbyPlayers.length));
  $('btn-add-bot').classList.toggle('hidden', !App.isHost);
  $('wait-note').classList.toggle('hidden', App.isHost || !App.inRoom);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ═══════════════ اتصال آنلاین ═══════════════
async function connectServer() {
  const url = ($('inp-server').value || '').trim() || defaultServer();
  settings.server = url; save();
  netStatus('در حال اتصال…');
  await App.net.connect(url);
  netStatus('✅ متصل به سرور', 'ok');
}

App.net.on('_close', () => {
  netStatus('⚠️ اتصال قطع شد', 'err');
  if (App.screen === 'game' && App.online) toast('⚠️ اتصال شبکه قطع شد');
});
App.net.on('error', m => netStatus(m.message || 'خطا', 'err'));

App.net.on('room', (m) => {
  App.myNetId = m.you.id;
  App.isHost = m.host;
  App.roomCode = m.code;
  App.inRoom = true;
  App.lobbyPlayers = (m.players || []).slice();
  if (!App.lobbyPlayers.find(p => p.id === m.you.id)) App.lobbyPlayers.push(m.you);
  $('box-room').classList.remove('hidden');
  $('room-code').textContent = m.code;
  $('hud-room-code').textContent = m.code;
  $('btn-start-online').classList.toggle('hidden', !App.isHost);
  syncLobbyList();
  toast('🏠 وارد اتاق ' + m.code + ' شدی');
});

App.net.on('lobby', (m) => {
  if (!App.inRoom) return;
  // اگر میزبانم، لیست خودم مرجع است (به‌جز وقتی مهمانم)
  if (!App.isHost) {
    App.lobbyPlayers = m.players || [];
    syncLobbyList();
  } else if (m.players) {
    // ادغام: نام/کاراکتر مهمان‌ها از سرور
    for (const sp of m.players) {
      if (sp.isBot) continue;
      const mine = App.lobbyPlayers.find(p => p.id === sp.id);
      if (mine) { mine.name = sp.name; mine.charId = sp.charId; }
      else App.lobbyPlayers.push(sp);
    }
    syncLobbyList();
  }
});

App.net.on('join', (m) => {
  if (!App.lobbyPlayers.find(p => p.id === m.player.id)) App.lobbyPlayers.push(m.player);
  if (App.isHost) App.net.send({ t: 'lobby', players: App.lobbyPlayers });
  syncLobbyList();
  toast('🤝 ' + m.player.name + ' وارد شد');
});

App.net.on('leave', (m) => {
  App.lobbyPlayers = (App.lobbyPlayers || []).filter(p => p.id !== m.id);
  if (m.players && !App.isHost) App.lobbyPlayers = m.players;
  syncLobbyList();
});

App.net.on('promoted', (m) => {
  App.isHost = true;
  if (m.players) App.lobbyPlayers = m.players;
  toast('⭐ تو میزبان شدی!');
  syncLobbyList();
});
App.net.on('newhost', (m) => {
  if (m.id === App.myNetId) { App.isHost = true; toast('⭐ تو میزبان شدی!'); }
  syncLobbyList();
});

App.net.on('chat', (m) => {
  const log = $('chat-log');
  const line = document.createElement('div');
  line.innerHTML = `<b>${escapeHtml(m.from?.name || '؟')}:</b> ${escapeHtml(m.text)}`;
  log.appendChild(line);
  log.scrollTop = log.scrollHeight;
});

App.net.on('start', (m) => {
  // شروع مسابقه از طرف میزبان
  App.matchStarted = true;
  enterGame(true, m);
});

// پیام‌های زنده بازی → موتور
for (const t of ['pos', 'snap', 'ev']) {
  App.net.on(t, (m) => App.engine?.onNet(m));
}

// ═══════════════ ورود به بازی ═══════════════
function makeCanvas() {
  // بوم تازه برای جلوگیری از مشکل context
  const old = $('game-canvas');
  const fresh = document.createElement('canvas');
  fresh.id = 'game-canvas';
  old.replaceWith(fresh);
  return fresh;
}

function enterGame(online, startMsg = null) {
  show('screen-game');
  $('pause-overlay').classList.add('hidden');
  $('end-overlay').classList.add('hidden');
  $('hud-room').classList.toggle('hidden', !online);

  const canvas = makeCanvas();
  const touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  $('touch-ui').classList.toggle('hidden', !touch);
  $('hint-bar').classList.toggle('hidden', touch);

  App.engine?.quit();
  const engine = new GameEngine({
    canvas,
    mode: online ? 'online' : 'solo',
    isHost: App.isHost || !online,
    net: online ? App.net : null,
    myId: online ? (App.myNetId || 'me') : 'me',
    myName: collectName(),
    myChar: settings.char,
    botCount: settings.bots,
    diff: settings.diff,
    settings: { sens: settings.sens / 100, sound: settings.sound, firstPerson: settings.firstPerson },
    hooks: {
      hud: updateHud,
      toast,
      countdown: updateCountdown,
      hitmarker,
      end: showEnd,
      esc: () => togglePause(),
    },
  });
  App.engine = engine;

  if (online && startMsg) {
    engine.onNet(startMsg);
  } else if (online) {
    toast('⌛ منتظر شروع بازی توسط میزبان…');
  } else {
    // تک‌نفره: ساخت ربات‌ها
    const roster = [{ id: 'me', name: collectName(), charId: settings.char }];
    const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
    for (let i = 0; i < settings.bots; i++) {
      const c = CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)];
      roster.push({ id: 'bot' + i, name: names[i] || ('ربات ' + (i + 1)), charId: c.id, isBot: true });
    }
    engine.startMatch({ roster });
    App.matchStarted = true;
  }

  // نمایش کد اتاق در HUD
  if (online && App.roomCode) {
    $('hud-room').classList.remove('hidden');
    $('hud-room-code').textContent = App.roomCode;
  }

  if (!touch) setTimeout(() => { if (engine.running) engine.requestPointerLock(); }, 350);
}

// ═══════════════ HUD ═══════════════
const hudEls = {};
function hudEl(id) { return hudEls[id] || (hudEls[id] = $(id)); }
let lastCountdown = null;

function updateHud(s) {
  hudEl('hud-timer').textContent = fmtTime(s.time);
  hudEl('hud-timer').parentElement.classList.toggle('low', s.time <= 15 && s.time > 0);
  hudEl('hud-hp').style.width = s.hp + '%';
  hudEl('hud-hp-num').textContent = toFa(s.hp);
  hudEl('hud-charges').textContent = '💊 ×' + toFa(s.charges);
  hudEl('hud-fart').textContent = '💨 ×' + toFa(s.fart);
  hudEl('hud-score').textContent = toFa(s.score);
  hudEl('hud-lead').textContent = s.rank > 1 ? `رتبه ${toFa(s.rank)} • ${s.leaderName} ${toFa(s.leader)}` : '🥇 پیش افتادی!';
  hudEl('hud-charges').classList.toggle('ready', s.charges > 0);
  hudEl('hud-fart').classList.toggle('ready', s.fart > 0);
  hudEl('hud-power').firstChild.textContent = s.powerIcon + ' ';
  const cd = s.powerCd;
  hudEl('hud-power-cd').textContent = cd > 0 ? toFa(Math.ceil(cd)) + 's' : 'آماده';
  hudEl('hud-power').classList.toggle('ready', cd <= 0);
  const pw = hudEl('tb-power');
  if (pw) pw.classList.toggle('cooling', cd > 0);
  hudEl('crosshair').classList.toggle('hidden', !s.firstPerson);
  // تابلوی امتیازات
  const sb = hudEl('scoreboard');
  sb.classList.toggle('hidden', !s.showBoard);
  if (s.showBoard) {
    sb.innerHTML = s.board.map(b => `<span class="${b.me ? 'me' : ''}">${escapeHtml(b.name)}: ${toFa(b.score)}</span>`).join('');
  }
}

function updateCountdown(n) {
  const el = $('countdown');
  if (n > 0) {
    el.classList.remove('hidden');
    el.textContent = toFa(n);
    lastCountdown = n;
  } else {
    el.textContent = 'بزن!';
    setTimeout(() => { el.classList.add('hidden'); }, 700);
    lastCountdown = 0;
  }
}

function hitmarker() {
  const el = $('hitmarker');
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
  if (navigator.vibrate) navigator.vibrate(25);
}

// ═══════════════ پایان بازی ═══════════════
function showEnd({ rows, winner, tie }) {
  const ov = $('end-overlay');
  ov.classList.remove('hidden');
  $('end-trophy').textContent = tie ? '🤝' : (winner?.me ? '🏆' : '😵');
  $('end-title').textContent = tie ? 'مساوی شد!' : (winner ? `🎉 ${winner.name} برنده شد!` : 'پایان بازی!');
  $('end-sub').textContent = tie
    ? 'هیچ‌کس برنده نشد — دوباره بزنید!'
    : (winner?.me ? 'تو بیشترین ضربه را زدی — شیاف‌گیر طلایی! 🥇' : 'ای بابا… یکی دیگه بیشتر زد. دوباره!');
  $('end-table').innerHTML = rows.map((r, i) => `
    <div class="end-row ${r.me ? 'me' : ''}">
      <span class="rank">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : toFa(i + 1)}</span>
      <span class="nm">${escapeHtml(r.name)}</span>
      <span class="sc">👊 ${toFa(r.score)}</span>
    </div>`).join('');
  $('btn-rematch').classList.toggle('hidden', App.online && !App.isHost);
  $('wait-note');
  document.exitPointerLock?.();
}

function backToLobby() {
  App.engine?.quit();
  App.engine = null;
  App.matchStarted = false;
  $('end-overlay').classList.add('hidden');
  $('pause-overlay').classList.add('hidden');
  if (App.online && App.inRoom) {
    openLobby(true);
    $('box-room').classList.remove('hidden');
    $('room-code').textContent = App.roomCode;
    syncLobbyList();
  } else {
    if (App.online) { App.net.close(); App.inRoom = false; }
    openLobby(false);
  }
}

// ═══════════════ پاز ═══════════════
function togglePause() {
  const eng = App.engine;
  if (!eng || !eng.running) return;
  if ($('end-overlay').classList.contains('hidden') === false) return;
  const ov = $('pause-overlay');
  const opening = ov.classList.contains('hidden');
  ov.classList.toggle('hidden', !opening);
  eng.pause(opening);
  $('btn-sound-toggle').textContent = settings.sound ? '🔊 صدا: روشن' : '🔇 صدا: خاموش';
  $('pause-hint').textContent = matchMedia('(pointer: coarse)').matches ? '' : 'راهنما: WASD، F، E، G، Q، C، Space';
}

// ═══════════════ رویدادهای UI ═══════════════
function bindUi() {
  // عنوان
  $('btn-solo').onclick = () => { collectName(); openLobby(false); };
  $('btn-online').onclick = () => { collectName(); openLobby(true); };
  $('btn-help').onclick = () => $('help-modal').classList.remove('hidden');
  $('btn-close-help').onclick = () => $('help-modal').classList.add('hidden');
  $('btn-back-title').onclick = () => show('screen-title');

  // لابی
  $('inp-name').onchange = collectName;
  $('chk-sound').onchange = (e) => { settings.sound = e.target.checked; save(); };
  $('chk-fp').onchange = (e) => { settings.firstPerson = e.target.checked; save(); };
  $('rng-sens').oninput = (e) => { settings.sens = +e.target.value; save(); };
  $('seg-diff').onclick = (e) => {
    const b = e.target.closest('[data-diff]'); if (!b) return;
    settings.diff = b.dataset.diff; save();
    for (const x of $('seg-diff').children) x.classList.toggle('active', x === b);
  };
  $('seg-bots').onclick = (e) => {
    const b = e.target.closest('[data-bots]'); if (!b) return;
    settings.bots = +b.dataset.bots; save();
    for (const x of $('seg-bots').children) x.classList.toggle('active', x === b);
  };
  $('seg-onmode').onclick = (e) => {
    const b = e.target.closest('[data-on]'); if (!b) return;
    for (const x of $('seg-onmode').children) x.classList.toggle('active', x === b);
    const host = b.dataset.on === 'host';
    $('box-host').classList.toggle('hidden', !host);
    $('box-join').classList.toggle('hidden', host);
  };

  // شروع تک‌نفره
  $('btn-start-solo').onclick = () => {
    App.online = false; App.isHost = true;
    enterGame(false);
  };

  // آنلاین
  $('btn-host').onclick = async () => {
    try {
      await connectServer();
      App.isHost = true;
      App.net.send({ t: 'host', name: collectName(), char: settings.char });
      $('btn-host').disabled = true;
      setTimeout(() => { $('btn-host').disabled = false; }, 1500);
    } catch (e) { netStatus('❌ ' + (e.message || 'اتصال ناموفق'), 'err'); }
  };
  $('btn-join').onclick = async () => {
    const cd = ($('inp-code').value || '').toUpperCase().trim();
    if (cd.length < 4) { netStatus('کد اتاق را کامل وارد کن', 'err'); return; }
    try {
      await connectServer();
      App.isHost = false;
      App.net.send({ t: 'join', code: cd, name: collectName(), char: settings.char });
    } catch (e) { netStatus('❌ ' + (e.message || 'اتصال ناموفق'), 'err'); }
  };
  $('btn-copy-code').onclick = async () => {
    try { await navigator.clipboard.writeText(App.roomCode); toast('📋 کد کپی شد'); }
    catch { toast(App.roomCode); }
  };
  $('inp-code').oninput = (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); };
  $('inp-server').onchange = (e) => { settings.server = e.target.value.trim(); save(); };

  $('btn-chat').onclick = sendChat;
  $('inp-chat').onkeydown = (e) => { if (e.key === 'Enter') sendChat(); };

  $('btn-add-bot').onclick = () => {
    if (!App.isHost || App.lobbyPlayers.length >= 8) return;
    const used = new Set(App.lobbyPlayers.map(p => p.name));
    const name = BOT_NAMES.find(n => !used.has(n)) || ('ربات' + randCode(2));
    const c = CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)];
    App.lobbyPlayers.push({ id: 'b' + randCode(4), name, charId: c.id, isBot: true });
    App.net.send({ t: 'lobby', players: App.lobbyPlayers });
    syncLobbyList();
  };

  $('btn-start-online').onclick = () => {
    if (!App.isHost) return;
    startOnlineMatch();
  };

  // بازی
  $('btn-pause').onclick = () => togglePause();
  $('btn-resume').onclick = () => togglePause();
  $('btn-sound-toggle').onclick = () => {
    settings.sound = !settings.sound; save();
    $('btn-sound-toggle').textContent = settings.sound ? '🔊 صدا: روشن' : '🔇 صدا: خاموش';
    App.engine?.sfx.setEnabled(settings.sound);
  };
  $('btn-quit').onclick = () => backToLobby();
  $('btn-to-lobby').onclick = () => backToLobby();
  $('btn-rematch').onclick = () => {
    if (App.online && !App.isHost) return;
    $('end-overlay').classList.add('hidden');
    if (App.online) startOnlineMatch();
    else {
      const roster = App.engine.serializeRoster();
      App.engine.startMatch({ roster });
      if (!matchMedia('(pointer: coarse)').matches) App.engine.requestPointerLock();
    }
  };

  // توقف هنگام مخفی شدن اپ
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && App.engine?.running && App.engine.phase !== 'ended'
      && $('end-overlay').classList.contains('hidden')
      && $('pause-overlay').classList.contains('hidden')) {
      togglePause();
    }
  });
}

function sendChat() {
  const inp = $('inp-chat');
  const text = (inp.value || '').trim();
  if (!text) return;
  inp.value = '';
  if (App.online && App.net.connected) {
    App.net.send({ t: 'chat', text });
    const log = $('chat-log');
    const line = document.createElement('div');
    line.innerHTML = `<b>${escapeHtml(settings.name)}:</b> ${escapeHtml(text)}`;
    log.appendChild(line);
    log.scrollTop = log.scrollHeight;
  }
}

// شروع مسابقه آنلاین توسط میزبان
function startOnlineMatch() {
  const seed = (Math.random() * 1e9) | 0;
  const roster = App.lobbyPlayers.map(p => ({ id: p.id, name: p.name, charId: p.charId, isBot: !!p.isBot }));
  if (!roster.find(p => p.id === App.myNetId)) {
    roster.unshift({ id: App.myNetId, name: collectName(), charId: settings.char });
  }
  App.matchStarted = true;
  enterGame(true);                    // میزبان اول می‌سازد
  App.engine.startMatch({ roster, seed });
  const items = App.engine.serializeItems();
  App.net.send({ t: 'start', roster, seed, ...items });
}

// ═══════════════ راه‌اندازی ═══════════════
function init() {
  bindUi();
  renderChars();
  // نمایش وضعیت لمسی
  const touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  if (touch) $('hint-bar').textContent = 'چوب بازی سمت چپ: حرکت • کشیدن سمت راست: نگاه';
}

init();

// قلاب دیباگ برای تست‌های خودکار
window.__game = App;
