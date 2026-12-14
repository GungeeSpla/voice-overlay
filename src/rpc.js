// Discord クライアントのローカル RPC (IPC) の接続。discord-support の recorder.js を下敷きにしている
import net from 'node:net';
import crypto from 'node:crypto';

const OP = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 };

export class RpcClient {
  #socket = null;
  #buffer = Buffer.alloc(0);
  #pending = new Map();
  #ready = Promise.withResolvers();
  onDispatch = () => {};
  onClose = () => {};

  /** 接続して READY のデータを返す。接続口がなければ null */
  async connect(pipePath, clientId) {
    const socket = net.createConnection(pipePath);
    this.#socket = socket; // つながる前でも close() で止められるようにする
    const opened = await new Promise((resolve) => {
      socket.once('connect', () => resolve(true));
      socket.once('error', () => resolve(false));
      socket.once('close', () => resolve(false));
    });
    if (!opened || socket.destroyed) return null;
    socket.on('error', () => {}); // 直後に close が来るので、そちらで扱う
    socket.on('data', (chunk) => this.#onData(chunk));
    socket.on('close', () => {
      this.#fail(new Error('Discordとの接続が切れました'));
      this.onClose();
    });
    this.#write(OP.HANDSHAKE, { v: 1, client_id: clientId });
    return this.#ready.promise;
  }

  request(cmd, args = {}, evt) {
    const nonce = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      if (this.#socket.destroyed) return reject(new Error('Discordとの接続が切れています'));
      this.#pending.set(nonce, { resolve, reject });
      this.#write(OP.FRAME, { cmd, args, evt, nonce });
    });
  }

  close() {
    this.#socket?.destroy();
  }

  #fail(error) {
    this.#ready.reject(error);
    for (const { reject } of this.#pending.values()) reject(error);
    this.#pending.clear();
  }

  #write(op, payload) {
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    const header = Buffer.alloc(8);
    header.writeInt32LE(op, 0);
    header.writeInt32LE(body.length, 4);
    this.#socket.write(Buffer.concat([header, body]));
  }

  #onData(chunk) {
    this.#buffer = Buffer.concat([this.#buffer, chunk]);
    while (this.#buffer.length >= 8) {
      const op = this.#buffer.readInt32LE(0);
      const end = 8 + this.#buffer.readInt32LE(4);
      if (this.#buffer.length < end) break;
      const message = JSON.parse(this.#buffer.subarray(8, end).toString('utf8'));
      this.#buffer = this.#buffer.subarray(end);
      this.#onMessage(op, message);
    }
  }

  #onMessage(op, message) {
    if (op === OP.PING) return this.#write(OP.PONG, message);
    if (op === OP.CLOSE) {
      this.#fail(Object.assign(
        new Error(`Discordに接続を拒否されました: ${message.code} ${message.message}`),
        { rejected: true },
      ));
      this.close();
      return;
    }
    if (message.cmd === 'DISPATCH') {
      if (message.evt === 'READY') this.#ready.resolve(message.data);
      else this.onDispatch(message.evt, message.data);
      return;
    }
    const waiter = this.#pending.get(message.nonce);
    if (!waiter) return;
    this.#pending.delete(message.nonce);
    if (message.evt === 'ERROR') {
      waiter.reject(new Error(`${message.cmd}に失敗しました: ${message.data?.code} ${message.data?.message}`));
    } else {
      waiter.resolve(message.data);
    }
  }
}
