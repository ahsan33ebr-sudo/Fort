// سرور چندنفره «شیاف‌گیران خانه» — اتاق‌ها، رله پیام‌ها، مهاجرت میزبان
import { WebSocketServer } from 'ws';
import { randomInt } from 'node:crypto';

const port = Number(process.env.PORT || 8787);
const wss = new WebSocketServer({ port, host: '0.0.0.0' });
const rooms = new Map();

const code = () => Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randomInt(32)]).join('');
const send = (ws, obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
const broadcast = (room, obj, except) => {
  for (const c of room.clients) if (c !== except) send(c, obj);
};

function joinRoom(ws, room, name, charId, isHost) {
  room.clients.add(ws);
  ws.room = room;
  ws.player = {
    id: Math.random().toString(36).slice(2, 9),
    name: String(name || 'بازیکن').slice(0, 16),
    charId: String(charId || 'tando').slice(0, 12),
    isBot: false,
  };
  send(ws, {
    t: 'room', code: room.id, you: ws.player, host: isHost,
    players: room.players,
  });
  broadcast(room, { t: 'join', player: ws.player }, ws);
}

wss.on('connection', ws => {
  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return send(ws, { t: 'error', message: 'پیام نامعتبر' }); }
    if (!m || typeof m.t !== 'string') return;

    // ── ساخت اتاق ──
    if (m.t === 'host') {
      if (ws.room) return;
      let id; do { id = code(); } while (rooms.has(id));
      const room = { id, host: ws, clients: new Set(), players: [] };
      rooms.set(id, room);
      joinRoom(ws, room, m.name, m.char, true);
      room.players.push(ws.player);
      send(ws, { t: 'room', code: room.id, you: ws.player, host: true, players: room.players });
      return;
    }

    // ── پیوستن ──
    if (m.t === 'join') {
      const room = rooms.get(String(m.code || '').toUpperCase());
      if (!room) return send(ws, { t: 'error', message: 'اتاق پیدا نشد ❌' });
      if (room.clients.size >= 8) return send(ws, { t: 'error', message: 'اتاق پر است ❌' });
      joinRoom(ws, room, m.name, m.char, false);
      room.players.push(ws.player);
      broadcast(room, { t: 'lobby', players: room.players });
      for (const c of room.clients) if (c !== ws) send(c, { t: 'lobby', players: room.players });
      return;
    }

    const room = ws.room;
    if (!room) return send(ws, { t: 'error', message: 'اول وارد اتاق شو' });

    switch (m.t) {
      // انتخاب/تغییر کاراکتر
      case 'sel': {
        if (ws.player) ws.player.charId = String(m.char || 'tando').slice(0, 12);
        room.players = room.players.map(p => p.id === ws.player?.id ? { ...p, charId: ws.player.charId } : p);
        broadcast(room, { t: 'lobby', players: room.players }, ws);
        send(ws, { t: 'lobby', players: room.players });
        break;
      }
      // لابی کامل (میزبان — شامل ربات‌ها)
      case 'lobby': {
        if (ws !== room.host) break;
        if (Array.isArray(m.players)) {
          room.players = m.players.slice(0, 8).map(p => ({
            id: String(p.id).slice(0, 12),
            name: String(p.name || 'بازیکن').slice(0, 16),
            charId: String(p.charId || 'tando').slice(0, 12),
            isBot: !!p.isBot,
          }));
          broadcast(room, { t: 'lobby', players: room.players }, ws);
        }
        break;
      }
      // شروع بازی (میزبان)
      case 'start': {
        if (ws !== room.host) break;
        room.started = true;
        broadcast(room, {
          t: 'start',
          roster: Array.isArray(m.roster) ? m.roster.slice(0, 8) : [],
          seed: m.seed,
          items: m.items,
          pups: m.pups,
        }, ws);
        break;
      }
      // چت
      case 'chat': {
        const text = String(m.text || '').slice(0, 120);
        if (!text.trim()) break;
        broadcast(room, { t: 'chat', from: { id: ws.player?.id, name: ws.player?.name || '؟' }, text });
        break;
      }
      // موقعیت بازیکن → رله
      case 'pos': {
        const payload = {
          t: 'pos', from: ws.player?.id, id: m.id || undefined,
          x: m.x, z: m.z, y: m.y, yaw: m.yaw, moving: m.moving,
        };
        broadcast(room, payload, ws);
        break;
      }
      // رویداد بازی (ضربه، برداشتن و…) → رله به همه جز فرستنده
      case 'ev': {
        broadcast(room, { ...m, from: ws.player?.id }, ws);
        break;
      }
      // اسنپ‌شات میزبان
      case 'snap': {
        if (ws !== room.host) break;
        broadcast(room, { ...m, t: 'snap' }, ws);
        break;
      }
      default: break;
    }
  });

  ws.on('close', () => {
    const room = ws.room;
    if (!room) return;
    room.clients.delete(ws);
    room.players = room.players.filter(p => p.id !== ws.player?.id);
    broadcast(room, { t: 'leave', id: ws.player?.id, players: room.players });

    if (room.clients.size === 0) { rooms.delete(room.id); return; }

    if (ws === room.host) {
      // مهاجرت میزبان
      const next = room.clients.values().next().value;
      room.host = next;
      const np = room.players.find(p => p.id === next.player?.id);
      broadcast(room, { t: 'newhost', id: next.player?.id, name: next.player?.name });
      send(next, { t: 'promoted', players: room.players });
    } else {
      broadcast(room, { t: 'lobby', players: room.players });
    }
  });
});

console.log(`شیاف‌گیران خانه — سرور چندنفره روی پورت ${port}`);
