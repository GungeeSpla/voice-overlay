import path from 'node:path';
import { Auth } from './auth.js';
import { createServer } from './server.js';
import { VoiceWatcher } from './voice.js';

const env = process.env;
if (!env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET) {
  console.error('.env に DISCORD_CLIENT_ID と DISCORD_CLIENT_SECRET を設定してください');
  process.exit(1);
}

const watcher = new VoiceWatcher({
  auth: new Auth({
    clientId: env.DISCORD_CLIENT_ID,
    clientSecret: env.DISCORD_CLIENT_SECRET,
    redirectUri: env.DISCORD_REDIRECT_URI || 'http://localhost',
    tokenPath: path.join(import.meta.dirname, '../tokens.json'),
  }),
  pipePaths: Array.from({ length: 10 }, (_, i) => `\\\\?\\pipe\\discord-ipc-${i}`),
  onChange: () => overlay.broadcast(),
});
const overlay = createServer(() => watcher.members());

const port = Number(env.PORT || 4780);
overlay.server.listen(port, '127.0.0.1', () => {
  console.log(`OBS のブラウザソースの URL: http://localhost:${port}/`);
  watcher.start();
});
