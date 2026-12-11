// Ported from hongyanmo/agy-beautify sidecars/beautify_hub/im_bridge.mjs (DirectWebSocket)
// MIT License, Copyright (c) 2026 Kaora (hongyanmo)
import { createHash, randomBytes } from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';

export class DirectWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  constructor(url) {
    this.url = String(url);
    this.readyState = DirectWebSocket.CONNECTING;
    this.binaryType = 'arraybuffer';
    this.onopen = null;
    this.onmessage = null;
    this.onerror = null;
    this.onclose = null;

    this._socket = null;
    this._upgraded = false;
    this._recvBuf = Buffer.alloc(0);
    this._fragOpcode = 0;
    this._fragChunks = [];
    this._closedNotified = false;
    this._connect();
  }

  _connect() {
    let parsed;
    try {
      parsed = new URL(this.url);
    } catch (err) {
      queueMicrotask(() => this._fail(err));
      return;
    }
    const isSecure = parsed.protocol === 'wss:';
    const host = parsed.hostname;
    const port = Number(parsed.port) || (isSecure ? 443 : 80);
    const pathAndQuery = (parsed.pathname || '/') + (parsed.search || '');
    const wsKey = randomBytes(16).toString('base64');
    const expectedAccept = createHash('sha1')
      .update(`${wsKey}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');

    const sock = isSecure
      ? tls.connect({ host, port, servername: host })
      : net.connect({ host, port });
    this._socket = sock;
    sock.setNoDelay?.(true);

    const handshakeTimer = setTimeout(() => {
      if (!this._upgraded) this._fail(new Error('WebSocket handshake timeout'));
    }, 15_000);
    handshakeTimer.unref?.();

    const onConnected = () => {
      const hostHeader = parsed.port ? `${host}:${parsed.port}` : host;
      sock.write(
        `GET ${pathAndQuery} HTTP/1.1\r\n` +
        `Host: ${hostHeader}\r\n` +
        `Upgrade: websocket\r\n` +
        `Connection: Upgrade\r\n` +
        `Sec-WebSocket-Key: ${wsKey}\r\n` +
        `Sec-WebSocket-Version: 13\r\n` +
        `User-Agent: agy-powertools-mods-plus/im-remote\r\n\r\n`,
      );
    };
    if (isSecure) sock.once('secureConnect', onConnected);
    else sock.once('connect', onConnected);

    sock.on('data', chunk => {
      this._recvBuf = this._recvBuf.length ? Buffer.concat([this._recvBuf, chunk]) : Buffer.from(chunk);
      if (!this._upgraded) {
        const sep = this._recvBuf.indexOf('\r\n\r\n');
        if (sep === -1) {
          if (this._recvBuf.length > 16_384) this._fail(new Error('WebSocket handshake header too large'));
          return;
        }
        clearTimeout(handshakeTimer);
        const hdrText = this._recvBuf.subarray(0, sep).toString('utf8');
        this._recvBuf = this._recvBuf.subarray(sep + 4);
        const lines = hdrText.split('\r\n');
        const statusLine = lines[0] || '';
        if (!/^HTTP\/1\.[01]\s+101\b/i.test(statusLine)) {
          this._fail(new Error(`WebSocket upgrade failed: ${statusLine}`));
          return;
        }
        const acceptLine = lines.find(l => /^sec-websocket-accept\s*:/i.test(l));
        const acceptVal = acceptLine ? acceptLine.split(':').slice(1).join(':').trim() : '';
        if (acceptVal && acceptVal !== expectedAccept) {
          this._fail(new Error('WebSocket accept key mismatch'));
          return;
        }
        this._upgraded = true;
        this.readyState = DirectWebSocket.OPEN;
        try { this.onopen?.({}); } catch {}
      }
      this._drainFrames();
    });

    sock.on('error', err => {
      clearTimeout(handshakeTimer);
      this._fail(err);
    });

    sock.on('close', () => {
      clearTimeout(handshakeTimer);
      this._notifyClose(1006, '');
    });
  }

  _fail(err) {
    try { this.onerror?.({ error: err, message: err?.message || 'WebSocket error' }); } catch {}
    try { this._socket?.destroy(); } catch {}
    this._notifyClose(1006, err?.message || '');
  }

  _notifyClose(code = 1000, reason = '') {
    if (this._closedNotified) return;
    this._closedNotified = true;
    this.readyState = DirectWebSocket.CLOSED;
    try { this.onclose?.({ code, reason }); } catch {}
  }

  _writeFrame(opcode, payloadBuf) {
    if (!this._socket || this.readyState !== DirectWebSocket.OPEN) return;
    const payload = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(payloadBuf || '');
    const len = payload.length;
    const mask = randomBytes(4);
    let hdr;
    if (len < 126) {
      hdr = Buffer.alloc(6);
      hdr[0] = 0x80 | (opcode & 0x0f);
      hdr[1] = 0x80 | len;
      mask.copy(hdr, 2);
    } else if (len < 65536) {
      hdr = Buffer.alloc(8);
      hdr[0] = 0x80 | (opcode & 0x0f);
      hdr[1] = 0x80 | 126;
      hdr.writeUInt16BE(len, 2);
      mask.copy(hdr, 4);
    } else {
      hdr = Buffer.alloc(14);
      hdr[0] = 0x80 | (opcode & 0x0f);
      hdr[1] = 0x80 | 127;
      hdr.writeBigUInt64BE(BigInt(len), 2);
      mask.copy(hdr, 10);
    }
    const masked = Buffer.allocUnsafe(len);
    for (let i = 0; i < len; i++) masked[i] = payload[i] ^ mask[i & 3];
    try {
      this._socket.write(Buffer.concat([hdr, masked]));
    } catch {}
  }

  _drainFrames() {
    while (this._recvBuf.length >= 2) {
      const b0 = this._recvBuf[0];
      const b1 = this._recvBuf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const isMasked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this._recvBuf.length < offset + 2) return;
        payloadLen = this._recvBuf.readUInt16BE(offset);
        offset += 2;
      } else if (payloadLen === 127) {
        if (this._recvBuf.length < offset + 8) return;
        const bigLen = this._recvBuf.readBigUInt64BE(offset);
        if (bigLen > 32_000_000n) { this._fail(new Error('WebSocket frame too large')); return; }
        payloadLen = Number(bigLen);
        offset += 8;
      }

      let maskKey = null;
      if (isMasked) {
        if (this._recvBuf.length < offset + 4) return;
        maskKey = this._recvBuf.subarray(offset, offset + 4);
        offset += 4;
      }

      if (this._recvBuf.length < offset + payloadLen) return;
      let payload = Buffer.from(this._recvBuf.subarray(offset, offset + payloadLen));
      this._recvBuf = this._recvBuf.subarray(offset + payloadLen);

      if (maskKey) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i & 3];
      }

      if (opcode === 0x8) {
        // Close frame
        const closeCode = payload.length >= 2 ? payload.readUInt16BE(0) : 1000;
        const closeReason = payload.length > 2 ? payload.subarray(2).toString('utf8') : '';
        try { this._writeFrame(0x8, Buffer.alloc(0)); } catch {}
        try { this._socket?.end(); } catch {}
        this._notifyClose(closeCode, closeReason);
        return;
      }
      if (opcode === 0x9) {
        // Ping -> immediate Pong
        this._writeFrame(0x0a, payload);
        continue;
      }
      if (opcode === 0x0a) continue; // Pong

      if (opcode === 0x1 || opcode === 0x2) {
        if (fin) {
          this._emitData(opcode, payload);
        } else {
          this._fragOpcode = opcode;
          this._fragChunks = [payload];
        }
      } else if (opcode === 0x0 && this._fragOpcode) {
        this._fragChunks.push(payload);
        if (fin) {
          const full = Buffer.concat(this._fragChunks);
          const op = this._fragOpcode;
          this._fragOpcode = 0;
          this._fragChunks = [];
          this._emitData(op, full);
        }
      }
    }
  }

  _emitData(opcode, payload) {
    try {
      if (opcode === 0x1) {
        this.onmessage?.({ data: payload.toString('utf8') });
      } else {
        const ab = payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength);
        this.onmessage?.({ data: ab });
      }
    } catch {}
  }

  send(data) {
    if (this.readyState !== DirectWebSocket.OPEN) return;
    if (typeof data === 'string') {
      this._writeFrame(0x1, Buffer.from(data, 'utf8'));
    } else if (Buffer.isBuffer(data)) {
      this._writeFrame(0x2, data);
    } else if (data instanceof Uint8Array) {
      this._writeFrame(0x2, Buffer.from(data.buffer, data.byteOffset, data.byteLength));
    } else if (data instanceof ArrayBuffer) {
      this._writeFrame(0x2, Buffer.from(data));
    }
  }

  close(code = 1000, reason = '') {
    if (this.readyState === DirectWebSocket.CLOSED || this.readyState === DirectWebSocket.CLOSING) return;
    if (this.readyState === DirectWebSocket.OPEN) {
      const rBuf = Buffer.from(String(reason || ''), 'utf8');
      const body = Buffer.alloc(2 + rBuf.length);
      body.writeUInt16BE(code, 0);
      rBuf.copy(body, 2);
      this._writeFrame(0x8, body);
    }
    this.readyState = DirectWebSocket.CLOSING;
    try { this._socket?.end(); } catch {}
    setTimeout(() => { try { this._socket?.destroy(); } catch {} }, 500).unref?.();
    this._notifyClose(code, reason);
  }
}
