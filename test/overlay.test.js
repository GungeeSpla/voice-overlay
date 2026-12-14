// 偽の Discord を2つ立てて、通話への追従を通しで確かめる
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { Auth } from '../src/auth.js';
import { createServer } from '../src/server.js';
import { VoiceWatcher } from '../src/voice.js';

const person = (id, nick) => ({
  nick,
  user: { id, username: nick, avatar: null },
  voice_state: { mute: false, deaf: false, self_mute: false, self_deaf: false },
});

class FakeDiscord {
  selected = null;
  subscriptions = new Set();
  authorizeCount = 0;

  constructor(pipePath, userId, channels) {
    Object.assign(this, { pipePath, userId, channels });
    this.server = net.createServer((socket) => {
      this.socket = socket;
      let buffer = Buffer.alloc(0);
      socket.on('error', () => {});
      socket.on('data', (chunk) => {
        buffer = Buffer.concat([buffer, chunk]);
        while (buffer.length >= 8 && buffer.length >= 8 + buffer.readInt32LE(4)) {
          const end = 8 + buffer.readInt32LE(4);
          this.receive(buffer.readInt32LE(0), JSON.parse(buffer.subarray(8, end)));
          buffer = buffer.subarray(end);
        }
      });
    });
  }
  listen() { return new Promise((r) => this.server.listen(this.pipePath, r)); }
  close() { this.socket?.destroy(); return new Promise((r) => this.server.close(r)); }
  send(payload) {
    const body = Buffer.from(JSON.stringify(payload));
    const header = Buffer.alloc(8);
    header.writeInt32LE(1, 0);
    header.writeInt32LE(body.length, 4);
    // 受信側の組み立てを確かめるため、2回に分けて送る
    this.socket.write(Buffer.concat([header, body.subarray(0, 5)]));
    this.socket.write(body.subarray(5));
  }
  emit(evt, data) { this.send({ cmd: 'DISPATCH', evt, data }); }
  select(id) { this.selected = id; this.emit('VOICE_CHANNEL_SELECT', { channel_id: id }); }
  receive(op, { cmd, args, evt, nonce }) {
    if (op === 0) return this.emit('READY', { user: { id: this.userId, username: this.userId } });
    const key = `${evt}:${args.channel_id}`;
    let data = {};
    if (cmd === 'AUTHORIZE') { this.authorizeCount++; data = { code: this.userId }; }
    if (cmd === 'SUBSCRIBE') this.subscriptions.add(key);
    if (cmd === 'UNSUBSCRIBE') this.subscriptions.delete(key);
    if (cmd === 'GET_SELECTED_VOICE_CHANNEL') data = this.selected ? { id: this.selected } : null;
    if (cmd === 'GET_CHANNEL') data = { id: args.channel_id, name: args.channel_id, voice_states: this.channels[args.channel_id] };
    this.send({ cmd, data, nonce });
  }
}

async function until(check) {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail(`時間切れ: ${check}`);
}

test('2つの Discord の通話に追従する', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-overlay-'));
  const pipes = [0, 1].map((i) => `\\\\?\\pipe\\voice-overlay-test-${process.pid}-${i}`);
  const stable = new FakeDiscord(pipes[0], 'u1', { a: [person('1', 'いぬ'), person('2', 'あり')], b: [person('3', 'うし')] });
  const ptb = new FakeDiscord(pipes[1], 'u2', { c: [person('4', 'えび')] });
  stable.selected = 'a';
  await stable.listen();

  const tokenPath = path.join(dir, 'tokens.json');
  // u2 の1回目だけ、ネットにつながらない状態にする
  let offline = true;
  const fakeFetch = async (_url, { body }) => {
    if (body.get('code') === 'u2' && offline) {
      offline = false;
      throw new TypeError('fetch failed');
    }
    return {
      ok: true,
      json: async () => ({ access_token: `t-${body.get('code')}`, refresh_token: 'r', expires_in: 3600 }),
    };
  };
  let overlay;
  const watcher = new VoiceWatcher({
    auth: new Auth({ clientId: 'x', clientSecret: 'y', redirectUri: 'http://localhost', tokenPath, fetch: fakeFetch }),
    pipePaths: pipes,
    pollMs: 50,
    onChange: () => overlay.broadcast(),
  });
  overlay = createServer(() => watcher.members());
  await new Promise((r) => overlay.server.listen(0, '127.0.0.1', r));
  const { port } = overlay.server.address();
  t.after(async () => {
    watcher.stop();
    overlay.server.closeAllConnections();
    overlay.server.close();
    await Promise.all([stable.close(), ptb.close()]);
    fs.rmSync(dir, { recursive: true });
  });

  let shown = null;
  const req = http.get({ port, host: '127.0.0.1', path: '/events' }, (res) => {
    res.setEncoding('utf8');
    res.on('data', (text) => {
      for (const m of text.matchAll(/^data: (.*)$/gm)) shown = JSON.parse(m[1]);
    });
    res.on('error', () => {});
  });
  req.on('error', () => {});
  const names = () => shown?.map((m) => m.name).join();
  watcher.start();

  await until(() => names() === 'あり,いぬ'); // 起動時にすでに通話中

  stable.emit('SPEAKING_START', { user_id: '1' });
  await until(() => shown.find((m) => m.id === '1').speaking);
  stable.emit('SPEAKING_STOP', { user_id: '1' });
  await until(() => !shown.find((m) => m.id === '1').speaking);

  stable.emit('VOICE_STATE_CREATE', person('5', 'おに'));
  await until(() => names() === 'あり,いぬ,おに');
  stable.emit('VOICE_STATE_DELETE', person('5', 'おに'));
  await until(() => names() === 'あり,いぬ');

  stable.select('b'); // 別のサーバーの通話へ移動
  await until(() => names() === 'うし');
  assert.ok(![...stable.subscriptions].some((key) => key.endsWith(':a')), '前の通話の購読が残っている');

  await ptb.listen(); // PTB を後から起動
  await until(() => ptb.subscriptions.has('VOICE_CHANNEL_SELECT:undefined'));
  ptb.select('c');
  await until(() => names() === 'えび'); // 後から入ったほうを出す
  ptb.select(null);
  await until(() => names() === 'うし'); // 抜けたら、まだ通話中のほうへ戻る

  stable.socket.destroy(); // Discord の再起動
  await until(() => names() === '');
  await until(() => names() === 'うし');
  assert.equal(stable.authorizeCount, 1, '再接続で確認画面をまた出している');
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(tokenPath, 'utf8'))), ['u1', 'u2']);

  const status = await new Promise((r) => http.get({ port, host: '127.0.0.1', path: '/', headers: { host: 'evil.example' } }, (res) => { res.resume(); r(res.statusCode); }));
  assert.equal(status, 403);
});
