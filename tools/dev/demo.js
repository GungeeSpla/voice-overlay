// 偽の Discord につないだ見本を起動する。画面の確認と、説明書の画像の撮影に使う
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../src/app.js';
import { Images } from '../../src/images.js';
import { Settings } from '../../src/settings.js';
import { FakeDiscord, person } from '../../test/fake-discord.js';

const pipePath = `\\\\?\\pipe\\voice-overlay-demo-${process.pid}`;
const discord = new FakeDiscord({
  pipePath,
  user: { id: '200000000000000001', username: 'haishin', global_name: '配信者' },
  guilds: [{ id: '300000000000000001', name: 'ゲーム部' }, { id: '300000000000000002', name: '友だちの集まり' }],
  channels: {
    1: {
      name: '雑談',
      guild_id: '300000000000000001',
      voice_states: [
        person('200000000000000001', '配信者'),
        person('200000004200000002', '配信者のサブPC'),
        person('200000008400000003', 'みかん'),
        person('200000012600000004', 'りんご'),
      ],
    },
  },
});
discord.selected = '1';
await discord.listen();

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-overlay-demo-'));
const samples = process.argv.find((arg) => arg.startsWith('--samples'));
if (samples) addSamples(dataDir, samples === '--samples=standing');

/**
 * --samples: 説明書の撮影用に、tools/dev/samples/ の画像を登録しておく。--samples=standing では全員を立ち絵にする。
 * 素材は再配布できないものがあるのでリポジトリに入れていない。出典は README の備考を参照
 */
function addSamples(dir, standing) {
  const folder = path.join(import.meta.dirname, 'samples');
  const images = new Images(path.join(dir, 'images'));
  const settings = new Settings(dir);
  const image = (file) => images.save(fs.readFileSync(path.join(folder, file)));
  settings.updatePerson('200000000000000001', '配信者', { idle: image(standing ? 'streamer_standing.png' : 'streamer.png') });
  settings.updatePerson('200000012600000004', 'りんご', { idle: image(standing ? 'ringo_standing.png' : 'ringo.png') });
  settings.updatePerson('200000008400000003', 'みかん', {
    name: 'ずんだもん',
    idle: image('mikan_idle.png'),
    speaking: image('mikan_speaking.png'),
  });
}

const app = createApp({
  dataDir,
  pipePaths: [pipePath],
  builtinClientId: process.argv.includes('--no-client-id') ? '' : '100000000000000000',
  autostart: { enabled: false, async set(value) { this.enabled = value; } },
  openFolder: (dir) => console.log(`フォルダを開く: ${dir}`), // 見本では開かない
  // どの PC でも同じになるように、Windows に入っているフォントと、入っていないフォントを返す
  listFonts: async () => ['Arial', 'Courier New', 'Times New Roman', 'メイリオ', 'このPCにないフォント'],
  // 認証だけをまねる。フォントは本物を取得する
  fetch: async (url, options) => (String(url).includes('/oauth2/')
    ? Response.json({ access_token: 'a', refresh_token: 'r', expires_in: 3600 })
    : fetch(url, options)),
  onQuit: () => process.exit(0),
});
const port = Number(process.env.PORT || 4790);
app.server.listen(port, '127.0.0.1', () => {
  app.start();
  const speak = setInterval(() => {
    if (!discord.subscriptions.has('SPEAKING_START:1')) return;
    clearInterval(speak);
    discord.emit('SPEAKING_START', { user_id: '200000008400000003' });
  }, 500);
  console.log(`http://localhost:${port}/settings`);
});
