// 部品をつないで1つのアプリにする。Windows 固有の処理は main.js から渡す
import path from 'node:path';
import { Auth } from './auth.js';
import { BUILTIN_CLIENT_ID } from './config.js';
import { Fonts } from './fonts.js';
import { createServer } from './server.js';
import { Settings } from './settings.js';
import { overlayMembers, settingsState } from './view.js';
import { VoiceWatcher } from './voice.js';

export function createApp({
  dataDir,
  pipePaths,
  pollMs,
  fetch,
  builtinClientId = BUILTIN_CLIENT_ID,
  autostart = null, // { enabled, set(enabled) }。使えない環境では null
  onQuit = () => {},
}) {
  const settings = new Settings(dataDir);
  const clientId = () => settings.values.clientId || builtinClientId;

  const watcher = new VoiceWatcher({
    auth: new Auth({ tokenPath: path.join(dataDir, 'tokens.json'), fetch }),
    pipePaths,
    pollMs,
    onChange: () => web.broadcast(),
  });

  const fonts = new Fonts({ dir: path.join(dataDir, 'fonts'), fetch });

  const web = createServer({
    readFont: (name) => fonts.read(name),
    streams: {
      '/events': () => overlayMembers(watcher.sessions, settings.values),
      '/settings/events': () => ({
        ...settingsState(watcher.sessions, settings.values),
        hasBuiltinClientId: builtinClientId !== '',
        autostart: autostart && autostart.enabled,
      }),
    },
    actions: {
      '/api/settings': (patch) => {
        const before = clientId();
        if (!settings.update(patch)) return false;
        if (clientId() !== before) watcher.restart(clientId());
        web.broadcast();
      },
      '/api/reconnect': () => watcher.restart(clientId()),
      '/api/autostart': async ({ enabled }) => {
        if (!autostart || typeof enabled !== 'boolean') return false;
        await autostart.set(enabled);
        web.broadcast();
      },
      '/api/quit': () => {
        setTimeout(onQuit, 100); // 応答を返してから終わる
      },
    },
  });

  return {
    settings,
    server: web.server,
    start: () => watcher.restart(clientId()),
    stop() {
      watcher.stop();
      web.server.close();
      web.server.closeAllConnections();
    },
  };
}
