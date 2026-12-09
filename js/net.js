/**
 * WebSocket Client for Hotspot / LAN Multiplayer Sync.
 */
(function (global) {
  class HotspotNet {
    constructor() {
      this.ws = null;
      this.clientId = null;
      this.role = 'local'; // local | host | join
      this.connected = false;
      this.onMessage = null;
      this.onStatusChange = null;
    }

    isHostedOverHttp() {
      return location.protocol === 'http:' || location.protocol === 'https:';
    }

    async fetchServerInfo() {
      if (!this.isHostedOverHttp()) return null;
      try {
        const res = await fetch('/api/info', { cache: 'no-store' });
        if (!res.ok) return null;
        return await res.json();
      } catch {
        return null;
      }
    }

    connect(role) {
      this.disconnect();
      this.role = role;
      if (!this.isHostedOverHttp()) {
        this._emitStatus(false, 'Open via START_HOTSPOT_GAME.bat to host or join over Wi-Fi/Hotspot');
        return;
      }

      const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${wsProto}//${location.host}/ws`;
      this._emitStatus(false, 'Connecting to Hotspot server...');

      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.connected = true;
        if (role === 'host') {
          this.send({ type: 'register_host' });
        }
        this._emitStatus(true, role === 'host' ? 'Hotspot Room Live' : 'Connected to Host');
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'welcome') {
            this.clientId = msg.clientId;
          }
          if (this.onMessage) this.onMessage(msg);
        } catch {
          // ignore malformed packet
        }
      };

      ws.onclose = () => {
        this.connected = false;
        this._emitStatus(false, 'Disconnected from server');
      };

      ws.onerror = () => {
        this.connected = false;
        this._emitStatus(false, 'Connection error');
      };
    }

    disconnect() {
      if (this.ws) {
        try { this.ws.close(); } catch { }
        this.ws = null;
      }
      this.connected = false;
      this.clientId = null;
    }

    send(obj) {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify(obj));
      }
    }

    _emitStatus(ok, text) {
      if (this.onStatusChange) this.onStatusChange(ok, text);
    }
  }

  global.HotspotNet = new HotspotNet();
})(window);
