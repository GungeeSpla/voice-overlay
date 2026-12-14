// Discord クライアントのローカル RPC のうち、このアプリが使う部分だけをまねる
import net from 'node:net';

export const person = (id, nick) => ({
  nick,
  user: { id, username: nick, avatar: null, discriminator: '0' },
  voice_state: { mute: false, deaf: false, self_mute: false, self_deaf: false },
});

export class FakeDiscord {
  #sockets = new Set();
  selected = null;
  subscriptions = new Set();
  authorizeRequests = [];
  authorizeError = null;
  handshakeError = null;

  /** channels: チャンネル ID -> { name, guild_id, voice_states } / guilds: [{ id, name }] */
  constructor({ pipePath, user, channels, guilds }) {
    Object.assign(this, { pipePath, user, channels, guilds });
    this.server = net.createServer((socket) => {
      this.socket = socket;
      this.#sockets.add(socket);
      let buffer = Buffer.alloc(0);
      socket.on('error', () => {});
      socket.on('data', (chunk) => {
        buffer = Buffer.concat([buffer, chunk]);
        while (buffer.length >= 8 && buffer.length >= 8 + buffer.readInt32LE(4)) {
          const end = 8 + buffer.readInt32LE(4);
          this.#receive(buffer.readInt32LE(0), JSON.parse(buffer.subarray(8, end)));
          buffer = buffer.subarray(end);
        }
      });
    });
  }

  listen() {
    return new Promise((resolve) => this.server.listen(this.pipePath, resolve));
  }

  close() {
    for (const socket of this.#sockets) socket.destroy();
    return new Promise((resolve) => this.server.close(resolve));
  }

  emit(evt, data) {
    this.#send({ cmd: 'DISPATCH', evt, data });
  }

  select(id) {
    this.selected = id;
    this.emit('VOICE_CHANNEL_SELECT', { channel_id: id });
  }

  #send(payload, op = 1) {
    const body = Buffer.from(JSON.stringify(payload));
    const header = Buffer.alloc(8);
    header.writeInt32LE(op, 0);
    header.writeInt32LE(body.length, 4);
    // 受信側の組み立てを確かめるため、2回に分けて送る
    this.socket.write(Buffer.concat([header, body.subarray(0, 5)]));
    this.socket.write(body.subarray(5));
  }

  #receive(op, { cmd, args, evt, nonce }) {
    if (op === 0) {
      if (this.handshakeError) this.#send(this.handshakeError, 2);
      else this.emit('READY', { user: this.user });
      return;
    }
    const key = `${evt}:${args.channel_id}`;
    let data = {};
    if (cmd === 'AUTHORIZE') {
      this.authorizeRequests.push(args);
      if (this.authorizeError) {
        this.#send({ cmd, evt: 'ERROR', data: this.authorizeError, nonce });
        return;
      }
      data = { code: this.user.id };
    }
    if (cmd === 'SUBSCRIBE') this.subscriptions.add(key);
    if (cmd === 'UNSUBSCRIBE') this.subscriptions.delete(key);
    if (cmd === 'GET_GUILDS') data = { guilds: this.guilds };
    if (cmd === 'GET_SELECTED_VOICE_CHANNEL') data = this.selected ? { id: this.selected } : null;
    if (cmd === 'GET_CHANNEL') data = { id: args.channel_id, ...this.channels[args.channel_id] };
    this.#send({ cmd, data, nonce });
  }
}
