// 偽の Discord を立てて、通しで確かめる
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createApp } from '../src/app.js';
import { Updater } from '../src/updater.js';
import { FakeDiscord, person } from './fake-discord.js';

const ID = (n) => String(100000000000000000n + BigInt(n));
const APP_ID = ID(900);
let pipeCount = 0;

async function until(check) {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`時間切れ: ${check}`);
}

const okFetch = async (_url, { body }) => ({
  ok: true,
  json: async () => ({ access_token: `t-${body.get('code')}`, refresh_token: 'r', expires_in: 3600 }),
});

async function setup(t, { discords, settings, fetch = okFetch, builtinClientId = APP_ID }) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-overlay-'));
  if (settings) fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify(settings));
  const fakes = discords.map((options) => new FakeDiscord({
    pipePath: `\\\\?\\pipe\\voice-overlay-test-${process.pid}-${pipeCount++}`,
    guilds: [],
    channels: {},
    ...options,
  }));
  const app = createApp({ dataDir, pipePaths: fakes.map((f) => f.pipePath), pollMs: 50, fetch, builtinClientId });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();

  const request = (method, url, { headers, body } = {}) => new Promise((resolve, reject) => {
    const req = http.request({ method, port, host: '127.0.0.1', path: url, headers }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', reject);
    req.end(body);
  });
  const watch = (url) => {
    const view = { data: null };
    const req = http.get({ port, host: '127.0.0.1', path: url }, (res) => {
      res.setEncoding('utf8');
      res.on('data', (text) => {
        for (const match of text.matchAll(/^data: (.*)$/gm)) view.data = JSON.parse(match[1]);
      });
      res.on('error', () => {});
    });
    req.on('error', () => {});
    return view;
  };

  t.after(async () => {
    app.stop();
    await Promise.all(fakes.map((f) => f.close()));
    fs.rmSync(dataDir, { recursive: true });
  });
  const overlay = watch('/events');
  return {
    app,
    dataDir,
    fakes,
    request,
    settings: watch('/settings/events'),
    overlay,
    names: () => overlay.data?.members.map((m) => m.name).sort((a, b) => a.localeCompare(b, 'ja')).join(),
    post: (url, body = {}) => request('POST', url, {
      headers: { origin: `http://127.0.0.1:${port}` },
      body: typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body),
    }),
  };
}

test('2つの Discord の通話に追従する', async (t) => {
  let offline = true; // 2つ目の1回目だけ、ネットにつながらない状態にする
  const { app, fakes: [stable, ptb], overlay, names, dataDir } = await setup(t, {
    settings: { showAllServers: true },
    fetch: async (url, options) => {
      if (options.body.get('code') === ID(52) && offline) {
        offline = false;
        throw new TypeError('fetch failed');
      }
      return okFetch(url, options);
    },
    discords: [{
      user: { id: ID(51), username: 'stable' },
      guilds: [{ id: ID(71), name: 'A鯖' }, { id: ID(72), name: 'B鯖' }],
      channels: {
        a: { name: 'a', guild_id: ID(71), voice_states: [person(ID(1), 'いぬ'), person(ID(2), 'あり')] },
        b: { name: 'b', guild_id: ID(72), voice_states: [person(ID(3), 'うし')] },
      },
    }, {
      user: { id: ID(52), username: 'ptb' },
      channels: { c: { name: 'c', guild_id: null, voice_states: [person(ID(4), 'えび')] } },
    }],
  });
  stable.selected = 'a';
  await stable.listen();
  app.start();
  await until(() => names() === 'あり,いぬ'); // 起動時にすでに通話中

  const speaking = () => overlay.data.members.find((m) => m.id === ID(1)).speaking;
  stable.emit('SPEAKING_START', { user_id: ID(1) });
  await until(() => speaking());
  stable.emit('SPEAKING_STOP', { user_id: ID(1) });
  await until(() => !speaking());

  stable.emit('VOICE_STATE_CREATE', person(ID(5), 'おに'));
  await until(() => names() === 'あり,いぬ,おに');
  stable.emit('VOICE_STATE_DELETE', person(ID(5), 'おに'));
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
  assert.equal(stable.authorizeRequests.length, 1, '再接続で認証をやり直している');
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(path.join(dataDir, 'tokens.json'), 'utf8'))).length, 2);
});

test('初期設定ではすべてのサーバーを出し、選んでいないサーバーと非表示の人は出さない', async (t) => {
  const { app, fakes: [discord], settings, names, post } = await setup(t, {
    discords: [{
      user: { id: ID(51), username: 'me' },
      guilds: [{ id: ID(71), name: 'A鯖' }],
      channels: { a: { name: '雑談', guild_id: ID(71), voice_states: [person(ID(1), 'いぬ'), person(ID(2), 'あり')] } },
    }],
  });
  discord.selected = 'a';
  await discord.listen();
  app.start();

  await until(() => names() === 'あり,いぬ');
  assert.equal(await post('/api/settings', { showAllServers: false }), 204);
  await until(() => names() === '');
  await until(() => settings.data.connections[0].channel.allowed === false);
  assert.deepEqual(settings.data.connections[0].channel, {
    name: '雑談', serverId: ID(71), serverName: 'A鯖', allowed: false,
  });

  assert.equal(await post('/api/settings', { allowedServers: [ID(71)] }), 204);
  await until(() => names() === 'あり,いぬ');
  await post('/api/person', { id: ID(2), label: 'あり', patch: { hidden: true } });
  await until(() => names() === 'いぬ');
  discord.select(null); // 通話を抜けても、映さない人は設定画面に残る
  await until(() => settings.data.connections[0].channel === null);
  assert.deepEqual(settings.data.people.map((p) => [p.label, p.hidden, p.inCall]), [['あり', true, false]]);
});

test('Secret なし (PKCE) で認証し、期限が切れたら更新する', async (t) => {
  const bodies = [];
  const { app, fakes: [discord], settings, dataDir, post } = await setup(t, {
    discords: [{ user: { id: ID(51), username: 'me' } }],
    fetch: async (url, options) => {
      bodies.push(Object.fromEntries(options.body));
      return okFetch(url, options);
    },
  });
  await discord.listen();
  app.start();
  await until(() => settings.data?.connections[0]?.status === 'connected');
  const [authorize] = discord.authorizeRequests;
  assert.equal(
    crypto.createHash('sha256').update(bodies[0].code_verifier).digest('base64url'),
    authorize.code_challenge,
  );
  assert.ok(!('client_secret' in bodies[0]));

  // 期限切れの状態を作って起動し直す
  const file = path.join(dataDir, 'tokens.json');
  const tokens = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const token of Object.values(tokens)) token.expires_at = 0;
  fs.writeFileSync(file, JSON.stringify(tokens));
  const again = createApp({ dataDir, pipePaths: [discord.pipePath], pollMs: 50, builtinClientId: APP_ID,
    fetch: async (url, options) => { bodies.push(Object.fromEntries(options.body)); return okFetch(url, options); } });
  t.after(() => again.stop());
  again.start();
  await until(() => bodies.length === 2);
  assert.equal(bodies[1].grant_type, 'refresh_token');
  assert.equal(discord.authorizeRequests.length, 1);
  assert.equal(await post('/api/reconnect'), 204);
});

test('接続を断られたら理由を出し、勝手に再試行しない', async (t) => {
  const { app, fakes: [discord], settings, post } = await setup(t, {
    builtinClientId: '',
    discords: [{ user: { id: ID(51), username: 'me' } }],
  });
  await discord.listen();
  app.start();
  await until(() => settings.data);
  assert.deepEqual([settings.data.hasBuiltinClientId, settings.data.connections], [false, []]);

  discord.handshakeError = { code: 4000, message: 'Invalid Client ID' };
  assert.equal(await post('/api/settings', { clientId: 'abc' }), 400);
  assert.equal(await post('/api/settings', { clientId: APP_ID }), 204);
  await until(() => settings.data.connections[0]?.status === 'error');
  assert.match(settings.data.connections[0].error, /Invalid Client ID/);

  discord.handshakeError = null;
  discord.authorizeError = { code: 5000, message: 'invalid_scope' };
  await post('/api/reconnect');
  await until(() => /invalid_scope/.test(settings.data.connections[0]?.error));
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(discord.authorizeRequests.length, 1);

  discord.authorizeError = null;
  await post('/api/reconnect');
  await until(() => settings.data.connections[0]?.status === 'connected');
});

test('外部のサイトからは読めず、設定も変えられない', async (t) => {
  const { request, post } = await setup(t, { discords: [] });
  assert.equal(await request('GET', '/', { headers: { host: 'evil.example:80' } }), 403);
  assert.equal(await request('POST', '/api/settings', { headers: { origin: 'https://evil.example' }, body: '{"showAllServers":true}' }), 403);
  assert.equal(await request('POST', '/api/settings', { body: '{"showAllServers":true}' }), 403);
  assert.equal(await post('/api/settings', { port: 1 }), 400); // 画面から変えられない項目
  assert.equal(await request('GET', '/settings'), 200);
});

test('StreamKit と同じ材料をページに渡す', async (t) => {
  const { app, fakes: [discord], overlay, request } = await setup(t, {
    settings: { showAllServers: true },
    discords: [{
      user: { id: ID(51), username: 'me' },
      channels: { a: { name: 'a', guild_id: null, voice_states: [
        { ...person(ID(51), ''), user: { id: ID(51), username: 'me', global_name: '別の名前', avatar: 'abc', discriminator: '7' } },
        { ...person(ID(1), 'いぬ'), voice_state: { mute: true, deaf: false, self_mute: false, self_deaf: true } },
      ] } },
    }],
  });
  discord.selected = 'a';
  await discord.listen();
  app.start();
  await until(() => overlay.data?.members.length === 2);
  assert.deepEqual(overlay.data.members, [
    { id: ID(51), name: 'me', images: null, outlineColor: '', order: null, avatar: 'abc', discriminator: '7', owner: true, speaking: false, mute: false, deaf: false, self_mute: false, self_deaf: false },
    { id: ID(1), name: 'いぬ', images: null, outlineColor: '', order: null, avatar: null, discriminator: '0', owner: false, speaking: false, mute: true, deaf: false, self_mute: false, self_deaf: true },
  ]);
  assert.equal(await request('GET', '/?text_size=20&hide_names=true'), 200);
  assert.equal(await request('GET', '/icon.png'), 200);
});

test('フォントは StreamKit から一度だけ取得し、取れなくても止まらない', async (t) => {
  const requested = [];
  const pages = {
    '/overlay': '<link href="/static/css/main.1.css" rel="stylesheet">',
    '/static/css/main.1.css': '@font-face{font-family:gg sans;font-style:normal;font-weight:600;src:url(/static/media/a.1.woff2) format("woff2")}',
    '/static/media/a.1.woff2': 'wOF2 data',
  };
  let online = false;
  const { request } = await setup(t, {
    discords: [],
    fetch: async (url) => {
      if (!online) throw new TypeError('fetch failed');
      const { pathname } = new URL(url);
      requested.push(pathname);
      return new Response(pages[pathname]);
    },
  });
  assert.equal(await request('GET', '/fonts/600-normal.woff2'), 502);
  online = true;
  assert.equal(await request('GET', '/fonts/600-normal.woff2'), 200);
  assert.equal(await request('GET', '/fonts/600-normal.woff2'), 200);
  assert.deepEqual(requested, Object.keys(pages));
  assert.equal(await request('GET', '/fonts/..%2Ftokens.woff2'), 404);
});

test('人ごとの名前・画像・順番を変えられる', async (t) => {
  const { app, fakes: [discord], overlay, settings, post, request, dataDir } = await setup(t, {
    settings: { showAllServers: true, hiddenUsers: { [ID(9)]: '古い設定' } },
    discords: [{
      user: { id: ID(51), username: 'me' },
      channels: { a: { name: 'a', guild_id: null, voice_states: [person(ID(1), 'いぬ'), person(ID(2), 'あり')] } },
    }],
  });
  discord.selected = 'a';
  await discord.listen();
  app.start();
  await until(() => overlay.data?.members.length === 2);
  const member = (n) => overlay.data.members.find((m) => m.id === ID(n));
  const label = (n) => ({ 1: 'いぬ', 2: 'あり' })[n];
  const edit = (n, patch) => post('/api/person', { id: ID(n), label: label(n), patch });
  const move = (n, position) => post('/api/order', { id: ID(n), label: label(n), position });
  assert.deepEqual(settings.data.people.filter((p) => p.hidden).map((p) => p.label), ['古い設定']); // v0.2.0 からの引き継ぎ

  await edit(1, { name: '配信用の名前' });
  await until(() => member(1).name === '配信用の名前');

  assert.equal(await post('/api/image', 'x'), 400); // 画像ではない
  const png = Buffer.from('\x89PNG\r\n\x1a\n', 'latin1');
  const name = `${crypto.createHash('sha256').update(png).digest('hex')}.png`;
  assert.equal(await request('POST', '/api/image', { headers: { origin: 'https://evil.example' }, body: png }), 403);
  assert.equal(await post('/api/image', png), 200);
  assert.equal(await request('GET', `/images/${name}`), 200);
  assert.equal(await request('GET', '/images/..%2Ftokens.json'), 404);
  assert.equal(await edit(1, { idle: '../tokens.json' }), 400);
  assert.equal(await edit(1, { idle: name }), 204);
  await until(() => member(1).images);
  assert.deepEqual(member(1).images, { idle: name, speaking: '', muted: '' });

  await move(1, 0);
  await move(2, 0);
  await until(() => member(2).order === 0);
  assert.equal(member(1).order, 1);
  await move(2, null);
  await until(() => member(2).order === null);

  const reorder = (people) => post('/api/order', { people });
  assert.equal(await reorder([{ id: ID(1), label: 'いぬ' }, { id: ID(1), label: 'いぬ' }]), 400); // 同じ人が2回
  assert.equal(await reorder([{ id: 'x', label: 'いぬ' }]), 400);
  assert.equal(await reorder([{ id: ID(2), label: 'あり' }, { id: ID(1), label: 'いぬ' }]), 204);
  await until(() => member(2).order === 0 && member(1).order === 1);
  assert.equal(await reorder([]), 204); // 名前順に戻す
  await until(() => member(1).order === null && member(2).order === null);

  assert.equal(overlay.data.look, null); // 初期状態は StreamKit と同じ見た目
  assert.equal(await post('/api/look', { size: 99999 }), 400);
  assert.equal(await post('/api/look', { align: 'middle' }), 400);
  assert.equal(await post('/api/look', { scale: 5 }), 400);
  assert.equal(await post('/api/preset', { action: 'save', name: '' }), 400);
  assert.equal(await post('/api/preset', { action: 'delete', name: 'ない' }), 400);
  assert.equal(await post('/api/look', { enabled: true, direction: 'row' }), 204);
  assert.equal(await post('/api/preset', { action: 'save', name: '横 用' }), 204);
  await post('/api/look', { enabled: false, direction: 'column' });
  await until(() => overlay.data.look === null && overlay.data.presets['横 用']);
  assert.deepEqual([overlay.data.presets['横 用'].enabled, overlay.data.presets['横 用'].direction], [true, 'row']);
  assert.equal(await post('/api/preset', { action: 'delete', name: '横 用' }), 204);
  await until(() => !overlay.data.presets['横 用']);
  for (const key of ['glow', 'imageFade', 'enterFade', 'muteIcon']) assert.equal(await post('/api/look', { [key]: 'on' }), 400);
  assert.equal(await post('/api/look', { outlineColor: 'red;}' }), 400);
  assert.equal(await post('/api/look', { outlineWidth: 20 }), 400);
  assert.equal(await post('/api/look', { glowSize: 5 }), 400);
  assert.equal(await post('/api/look', { outlineWidth: 4, glowSize: 1.5 }), 204);
  assert.equal(await post('/api/look', { motion: 'spin' }), 400);
  assert.equal(await post('/api/look', { motion: 'zoom' }), 204);
  assert.equal(await post('/api/look', { motion: 'zoomIn' }), 204);
  assert.equal(await post('/api/look', { namePlace: 'top' }), 400);
  assert.equal(await post('/api/look', { namePlace: 'around' }), 204);
  assert.equal(await post('/api/look', { nameInnerScale: 300 }), 400);
  assert.equal(await post('/api/look', { nameInnerScale: 150 }), 204);
  assert.equal(await post('/api/look', { silent: 'latest' }), 400); // 表示する人は visible で選ぶ
  assert.equal(await post('/api/look', { silent: 'translucent' }), 204);
  assert.equal(await post('/api/look', { visible: 'first' }), 400);
  assert.equal(await post('/api/look', { visible: 'latest' }), 204);
  for (const font of ['a"b', 'a;b', 'a}b', 'a\\b', 'a<b', 'a\nb', 'x'.repeat(101), 1]) assert.equal(await post('/api/look', { nameFont: font }), 400, String(font));
  assert.equal(await post('/api/look', { nameFont: 'ＤＦまるもじ体 W3' }), 204);
  assert.equal(await post('/api/look', { nameFont: '' }), 204);
  await post('/api/look', { enabled: true, shape: 'standing', size: 400 });
  await until(() => overlay.data.look?.size === 400);
  assert.equal(overlay.data.look.direction, 'column');

  // 人ごとの縁取り・光の色。空ならデザインの色を使う
  assert.equal(await edit(2, { outlineColor: 'red;}' }), 400);
  assert.equal(await edit(2, { outlineColor: '#ff8800' }), 204);
  await until(() => member(2).outlineColor === '#ff8800');
  assert.equal(settings.data.people.find((p) => p.id === ID(2)).outlineColor, '#ff8800');
  assert.equal(await edit(2, { outlineColor: '' }), 204);
  await until(() => member(2).outlineColor === '');

  // 初期状態に戻した人は記録に残さない。使わなくなった画像は次の起動で消える
  await move(1, null);
  await edit(1, { name: '', idle: '' });
  await until(() => !member(1).images);
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8'));
  assert.deepEqual(Object.keys(saved.people), [ID(9)]);
  assert.ok(!('hiddenUsers' in saved));
  createApp({ dataDir, pipePaths: [] });
  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'images')), []);
});

test('2つの Discord が同じ通話にいるときは、番号が小さい接続口の名前を使う', async (t) => {
  const call = (nick) => ({ a: { name: 'a', guild_id: null, voice_states: [person(ID(1), nick)] } });
  const { app, fakes, names, settings } = await setup(t, {
    settings: { showAllServers: true },
    discords: [
      { user: { id: ID(51), username: 'stable' }, channels: call('いぬ') },
      { user: { id: ID(52), username: 'ptb' }, channels: call('inu') },
    ],
  });
  for (const discord of fakes) {
    discord.selected = 'a';
    await discord.listen();
  }
  app.start();
  await until(() => settings.data?.connections.filter((c) => c.channel).length === 2);
  assert.equal(names(), 'いぬ');
  assert.deepEqual(settings.data.people.map((p) => p.label), ['いぬ']);
});

test('新しい版に入れ替え、失敗したら今の版に戻す', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-overlay-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const exePath = path.join(dir, 'voice-overlay.exe');
  const content = Buffer.from('新しい版');
  const sha256 = crypto.createHash('sha256').update(content).digest('hex');

  async function update({ tag = 'v1.10.0', digest = `sha256:${sha256}`, event = 'spawn' } = {}) {
    fs.writeFileSync(exePath, '今の版');
    const calls = [];
    const updater = new Updater({
      version: '1.9.0',
      exePath,
      fetch: async (url) => (url.startsWith('https://api.github.com/')
        ? Response.json({ tag_name: tag, assets: [{
          name: 'voice-overlay.exe',
          browser_download_url: 'https://github.com/GungeeSpla/voice-overlay/releases/download/x/voice-overlay.exe',
          digest,
          size: content.length,
        }] })
        : new Response(content)),
      launch: (...args) => {
        calls.push(`起動 ${args[1].join(' ')}`);
        const child = Object.assign(new EventEmitter(), { unref() {} });
        setImmediate(() => child.emit(event, new Error('起動を止められた')));
        return child;
      },
      onNotify: (version) => calls.push(`通知 ${version}`),
      onInstalled: () => calls.push('終了'),
    });
    await updater.check();
    await updater.check(); // 同じ版は2度知らせない
    await updater.install();
    return { calls, exe: fs.readFileSync(exePath, 'utf8'), status: updater.state.status, left: fs.readdirSync(dir).filter((f) => f.endsWith('.new')) };
  }

  assert.deepEqual(await update(), {
    calls: ['通知 1.10.0', '起動 --background --updated', '終了'], exe: '新しい版', status: 'downloading', left: [],
  });
  for (const tag of ['v1.9.0', 'v1.8.9', 'v0.10.0', 'beta']) {
    assert.deepEqual(await update({ tag }), { calls: [], exe: '今の版', status: 'latest', left: [] });
  }
  assert.deepEqual(await update({ digest: 'sha256:00' }), { calls: ['通知 1.10.0'], exe: '今の版', status: 'error', left: [] });
  assert.deepEqual(await update({ digest: null }), { calls: ['通知 1.10.0'], exe: '今の版', status: 'error', left: [] });
  assert.deepEqual(await update({ event: 'error' }), {
    calls: ['通知 1.10.0', '起動 --background --updated'], exe: '今の版', status: 'error', left: [],
  });
});

test('読み上げ bot が話している間、連動先の人を話していることにする', async (t) => {
  const listener = person(ID(2), '聞き専');
  listener.voice_state.self_mute = true;
  const { app, fakes: [discord], overlay, settings, post } = await setup(t, {
    settings: { showAllServers: true },
    discords: [{
      user: { id: ID(51), username: 'me' },
      channels: { a: { name: 'a', guild_id: null, voice_states: [person(ID(1), 'いぬ'), listener, person(ID(3), '読み上げ')] } },
    }],
  });
  discord.selected = 'a';
  await discord.listen();
  app.start();
  await until(() => overlay.data?.members.length === 3);
  const state = (n) => {
    const { speaking, self_mute: muted } = overlay.data.members.find((m) => m.id === ID(n));
    return { speaking, muted };
  };
  await until(() => discord.subscriptions.has('SPEAKING_START:a'));

  discord.emit('SPEAKING_START', { user_id: ID(3) });
  await until(() => state(3).speaking);
  assert.deepEqual(state(2), { speaking: false, muted: true }); // 選ぶまでは連動しない

  assert.equal(await post('/api/person', { id: ID(3), label: '読み上げ', patch: { speakFor: 'x' } }), 400);
  assert.equal(await post('/api/person', { id: ID(3), label: '読み上げ', patch: { speakFor: ID(2) } }), 204);
  await until(() => state(2).speaking);
  assert.deepEqual([state(2), state(3).speaking], [{ speaking: true, muted: false }, true]); // bot を隠すかは目のアイコンで決める
  assert.equal(settings.data.people.find((p) => p.id === ID(3)).speakFor, ID(2));

  discord.emit('SPEAKING_STOP', { user_id: ID(3) });
  await until(() => !state(2).speaking);
  assert.deepEqual(state(2), { speaking: false, muted: true });
});

test('ユーザーIDで追加した人は、何も設定しなくても残り、一覧から外せる', async () => {
  const { Settings } = await import('../src/settings.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-overlay-test-'));
  const id = '123456789012345678';
  const settings = new Settings(dir);
  assert.equal(settings.updatePerson(id, 'ぶどう', { added: 'yes' }), false);
  assert.ok(settings.updatePerson(id, 'ぶどう', { added: true }));
  assert.ok(settings.movePerson(id, 'ぶどう', 0));
  assert.deepEqual(new Settings(dir).values.people[id], { label: 'ぶどう', added: true });
  assert.ok(settings.removePerson(id));
  assert.equal(settings.removePerson('ぶどう'), false);
  const reloaded = new Settings(dir);
  assert.equal(reloaded.values.people[id], undefined);
  assert.deepEqual(reloaded.values.order, []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('古い設定を読み替える: 名前の配置の side は並びに合わせて右か下に、silent の hide と latest は表示する人に', async () => {
  const { Settings } = await import('../src/settings.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-overlay-test-'));
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({
    look: { enabled: true, direction: 'row', namePlace: 'side', silent: 'latest' },
    presets: [{ name: '縦', look: { direction: 'column', silent: 'hide' } }, { name: '重ねる', look: { direction: 'row', namePlace: 'inside', silent: 'dim' } }],
  }));
  const settings = new Settings(dir);
  assert.equal(settings.values.look.namePlace, 'below');
  assert.deepEqual(settings.values.presets.map((preset) => preset.look.namePlace), ['right', 'inside']);
  assert.deepEqual([settings.values.look.visible, settings.values.look.silent], ['latest', 'show']);
  assert.deepEqual(settings.values.presets.map(({ look }) => [look.visible, look.silent]), [['speaking', 'show'], [undefined, 'dim']]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('設定を画像ごと書き出し、別のPCで選んだ項目だけ読み込める', async (t) => {
  const a = await setup(t, { discords: [], settings: { clientId: ID(901) } });
  const b = await setup(t, { discords: [], settings: { presets: [{ name: '雑談', look: { size: 40 } }] } });
  const id = ID(1);
  const png = fs.readFileSync('public/tray.png');
  const base = (app) => `http://127.0.0.1:${app.server.address().port}`;
  const image = await (await fetch(`${base(a.app)}/api/image`, { method: 'POST', headers: { origin: base(a.app) }, body: png })).text();
  assert.equal(await a.post('/api/person', { id, label: 'りんご', patch: { name: 'リンゴ', idle: image, hidden: true } }), 204);
  assert.equal(await a.post('/api/look', { enabled: true, size: 80, direction: 'row' }), 204);
  assert.equal(await a.post('/api/preset', { action: 'save', name: '雑談' }), 204);
  assert.equal(await a.post('/api/settings', { showAllServers: false, allowedServers: [ID(500)] }), 204);

  const file = await (await fetch(`${base(a.app)}/api/export`)).json();
  assert.equal(file.format, 'voice-overlay-settings');
  assert.equal(file.clientId, undefined, 'Client ID は人ごとに違うので書き出さない');
  assert.equal(file.images[image], png.toString('base64'));

  // 何も選ばない、ほかの JSON、正しくない値は受け付けず、何も変えない
  assert.equal(await b.post('/api/import', { data: file, parts: {} }), 400);
  assert.equal(await b.post('/api/import', { data: { ...file, format: 'other' }, parts: { look: true } }), 400);
  assert.equal(await b.post('/api/import', { data: { ...file, look: { ...file.look, size: 'big' } }, parts: { look: true, people: true } }), 400);
  assert.equal(await b.post('/api/import', null), 400);
  assert.deepEqual(b.app.settings.values.people, {});

  // ユーザーごとの設定だけを読み込む。画像も一緒に入る
  assert.equal(await b.post('/api/import', { data: file, parts: { people: true } }), 204);
  assert.deepEqual(b.app.settings.values.people[id], { label: 'りんご', name: 'リンゴ', idle: image, hidden: true });
  assert.equal(await b.request('GET', `/images/${image}`), 200);
  assert.equal(b.app.settings.values.look.enabled, false, '選んでいないデザインは変えない');
  assert.equal(b.app.settings.values.showAllServers, true);

  // デザインは置き換え、同じ名前のプリセットは上書きする。新しい版で増えた項目は無視する
  const newer = { ...file, look: { ...file.look, futureOption: 1 } };
  assert.equal(await b.post('/api/import', { data: newer, parts: { look: true, servers: true } }), 204);
  const { look, presets, showAllServers, allowedServers, clientId } = b.app.settings.values;
  assert.deepEqual([look.enabled, look.size, look.direction, look.futureOption], [true, 80, 'row', undefined]);
  assert.deepEqual(presets.map((preset) => [preset.name, preset.look.size]), [['雑談', 80]]);
  assert.deepEqual([showAllServers, allowedServers, clientId], [false, [ID(500)], '']);

  // ファイルに入っていない画像は、登録していないことにする
  const missing = { ...file, images: {}, people: { [ID(2)]: { label: 'みかん', idle: `${'0'.repeat(64)}.png`, name: 'ミカン' } } };
  assert.equal(await b.post('/api/import', { data: missing, parts: { people: true } }), 204);
  assert.deepEqual(b.app.settings.values.people[ID(2)], { label: 'みかん', idle: '', name: 'ミカン' });
});
