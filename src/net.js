// Peer-to-peer networking over WebRTC (PeerJS). The host's browser is the hub:
// every guest connects to it directly and the host relays messages between guests.
// No game server exists; the public PeerJS broker is used only to introduce peers.
const PREFIX = 'verba-et-vis-v1-';

export class Net {
  constructor(handlers) {
    this.h = handlers;        // { onMessage(msg, fromId), onPeerJoin(id), onPeerLeave(id), onStatus(text) }
    this.conns = new Map();   // peerId -> DataConnection
    this.isHost = false;
    this.peer = null;
    this.hostConn = null;
  }
  get online() { return !!this.peer; }
  static code() { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 5; i++) s += a[Math.floor(Math.random() * a.length)]; return s; }

  host(code) {
    return new Promise((resolve, reject) => {
      if (!window.Peer) return reject(new Error('PeerJS failed to load (offline?)'));
      this.isHost = true;
      this.peer = new window.Peer(PREFIX + code);
      this.peer.on('open', () => { this.h.onStatus?.(`Hosting room ${code}`); resolve(code); });
      this.peer.on('error', (e) => { this.h.onStatus?.('Network: ' + e.type); reject(e); });
      this.peer.on('connection', (conn) => {
        conn.on('open', () => { this.conns.set(conn.peer, conn); this.h.onPeerJoin?.(conn.peer); });
        conn.on('data', (m) => this.h.onMessage(m, conn.peer));
        conn.on('close', () => { this.conns.delete(conn.peer); this.h.onPeerLeave?.(conn.peer); });
      });
    });
  }
  join(code) {
    return new Promise((resolve, reject) => {
      if (!window.Peer) return reject(new Error('PeerJS failed to load (offline?)'));
      this.peer = new window.Peer();
      this.peer.on('error', (e) => { this.h.onStatus?.('Network: ' + e.type); reject(e); });
      this.peer.on('open', (myId) => {
        const conn = this.peer.connect(PREFIX + code.toUpperCase(), { reliable: true });
        this.hostConn = conn;
        conn.on('open', () => { this.h.onStatus?.(`Joined room ${code.toUpperCase()}`); resolve(myId); });
        conn.on('data', (m) => this.h.onMessage(m, 'host'));
        conn.on('close', () => { this.h.onStatus?.('Disconnected from host'); this.h.onPeerLeave?.('host'); });
      });
    });
  }
  /** Send to everyone (host broadcasts; guest sends to host, who relays). */
  send(msg) {
    if (!this.peer) return;
    if (this.isHost) for (const c of this.conns.values()) c.open && c.send(msg);
    else if (this.hostConn?.open) this.hostConn.send(msg);
  }
  /** Host only: forward a guest's message to the other guests. */
  relay(msg, exceptPeer) {
    if (!this.isHost) return;
    for (const [id, c] of this.conns) if (id !== exceptPeer && c.open) c.send(msg);
  }
  sendTo(peerId, msg) { const c = this.conns.get(peerId); if (c?.open) c.send(msg); }
}
