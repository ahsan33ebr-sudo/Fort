// کلاینت شبکه چندنفره (WebSocket) — پروتکل اتاق/رله/میزبان
export class Net {
  constructor() {
    this.ws = null;
    this.connected = false;
    this.handlers = {};
    this.url = '';
  }
  on(type, fn) { (this.handlers[type] ||= []).push(fn); }
  emit(type, payload) {
    for (const fn of this.handlers[type] || []) {
      try { fn(payload); } catch (e) { console.error(e); }
    }
  }
  connect(url) {
    this.url = url;
    return new Promise((resolve, reject) => {
      let ws;
      try { ws = new WebSocket(url); }
      catch (e) { reject(e); return; }
      const to = setTimeout(() => { try { ws.close(); } catch {} reject(new Error('timeout')); }, 7000);
      ws.onopen = () => {
        clearTimeout(to);
        this.ws = ws; this.connected = true;
        this.emit('_open');
        resolve();
      };
      ws.onmessage = (ev) => {
        let m;
        try { m = JSON.parse(ev.data); } catch { return; }
        const type = m && (m.t || m.type);
        if (type) this.emit(type, m);
      };
      ws.onerror = () => { clearTimeout(to); if (!this.connected) reject(new Error('خطا در اتصال')); };
      ws.onclose = () => {
        clearTimeout(to);
        const was = this.connected;
        this.connected = false; this.ws = null;
        if (was) this.emit('_close');
        else reject(new Error('اتصال بسته شد'));
      };
    });
  }
  send(obj) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj));
  }
  close() {
    this.connected = false;
    try { this.ws?.close(); } catch {}
    this.ws = null;
  }
}
