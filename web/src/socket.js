export class Socket {
  constructor(path = '/ws') {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    this.url = `${proto}://${location.host}${path}`;
    this.handlers = {};
    this.connect();
  }

  connect() {
    this.ws = new WebSocket(this.url);
    this.ws.onopen = () => this.emit('open');
    this.ws.onclose = ({ code }) => {
      const busy = code === 1013;
      this.emit('close', { busy });
      setTimeout(() => this.connect(), busy ? 15000 + Math.random() * 5000 : 1000);
    };
    this.ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.type === 'error') console.warn('[server]', msg.detail);
      this.emit(msg.type, msg);
    };
  }

  on(type, fn) {
    (this.handlers[type] ??= []).push(fn);
    return this;
  }

  emit(type, payload) {
    (this.handlers[type] ?? []).forEach((fn) => fn(payload));
  }

  send(type, payload = {}) {
    if (this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type, ...payload }));
    }
  }
}
