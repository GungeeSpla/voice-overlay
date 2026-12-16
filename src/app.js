// 部品をつないで1つのアプリにする。Windows 固有の処理は main.js から渡す
import path from 'node:path';
import packageJson from '../package.json' with { type: 'json' };
import { Auth } from './auth.js';
import { BUILTIN_CLIENT_ID } from './config.js';
import { Fonts } from './fonts.js';
import { Images } from './images.js';
import { DEFAULT_LOOK } from './look.js';
import { createServer } from './server.js';
import { EXPORT_FORMAT, Settings } from './settings.js';
import { overlayState, settingsState } from './view.js';
import { VoiceWatcher } from './voice.js';

const { version } = packageJson;

export function createApp({
  dataDir,
  pipePaths,
  pollMs,
  fetch,
  builtinClientId = BUILTIN_CLIENT_ID,
  autostart = null, // { enabled, set(enabled) }。使えない環境では null
  updater = null, // Updater。exe として動いていないときは null
  openFolder = null, // (dir) => void。フォルダを開けない環境では null
  listFonts = null, // () => Promise<string[]>。PCのフォントの名前。取れない環境では null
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

  const images = new Images(path.join(dataDir, 'images'));
  images.clean(new Set(Object.values(settings.values.people).flatMap((p) => [p.idle, p.speaking, p.muted])));

  /** 設定を1つのファイルにする。使っている画像も中に入れ、別のPCでもそのまま読み込めるようにする */
  function exportSettings() {
    const values = settings.exportValues();
    const names = new Set(Object.values(values.people).flatMap((p) => [p.idle, p.speaking, p.muted]).filter(Boolean));
    const imageData = {};
    for (const name of names) {
      const image = images.read(name);
      if (image) imageData[name] = image.data.toString('base64');
    }
    return { format: EXPORT_FORMAT, version, ...values, images: imageData };
  }

  /** parts: { look, people, servers } のうち、読み込むものを true にする */
  function importSettings({ data, parts }) {
    if (data?.format !== EXPORT_FORMAT || parts === null || typeof parts !== 'object') return false;
    const saved = new Set();
    if (parts.people && data.images !== null && typeof data.images === 'object') {
      for (const [name, base64] of Object.entries(data.images)) {
        // 画像の名前は中身から決まるので、保存し直して同じ名前になったものだけを使う
        if (typeof base64 === 'string' && images.save(Buffer.from(base64, 'base64')) === name) saved.add(name);
      }
    }
    return settings.importValues(data, parts, (name) => saved.has(name) || images.has(name));
  }

  const web = createServer({
    readFont: (name) => fonts.read(name),
    readImage: (name) => images.read(name),
    saveImage: (data) => images.save(data),
    reads: { '/api/export': exportSettings, ...(listFonts ? { '/api/fonts': listFonts } : {}) },
    streams: {
      // version は、更新したあとに OBS のページを読み込み直させるため
      '/events': () => ({ ...overlayState(watcher.sessions, settings.values), version }),
      '/settings/events': () => ({
        ...settingsState(watcher.sessions, settings.values),
        hasBuiltinClientId: builtinClientId !== '',
        autostart: autostart && autostart.enabled,
        version,
        canOpenFolder: openFolder !== null,
        canListFonts: listFonts !== null,
        defaultLook: DEFAULT_LOOK,
        presets: settings.values.presets,
        update: updater && updater.state,
      }),
    },
    actions: {
      '/api/settings': (patch) => {
        const before = clientId();
        if (!settings.update(patch)) return false;
        if (clientId() !== before) watcher.restart(clientId());
        web.broadcast();
      },
      '/api/look': (patch) => {
        if (!settings.updateLook(patch)) return false;
        web.broadcast();
      },
      '/api/preset': ({ action, name }) => {
        const done = action === 'save' ? settings.savePreset(name) : action === 'delete' && settings.deletePreset(name);
        if (!done) return false;
        web.broadcast();
      },
      '/api/import': (input) => {
        if (!importSettings(input ?? {})) return false;
        web.broadcast();
      },
      '/api/person': ({ id, label, patch }) => {
        if (!settings.updatePerson(id, label, patch)) return false;
        web.broadcast();
      },
      '/api/person/remove': ({ id }) => {
        if (!settings.removePerson(id)) return false;
        web.broadcast();
      },
      '/api/order': ({ id, label, position, people }) => {
        const done = people ? settings.reorderPeople(people) : settings.movePerson(id, label, position);
        if (!done) return false;
        web.broadcast();
      },
      '/api/reconnect': () => watcher.restart(clientId()),
      '/api/autostart': async ({ enabled }) => {
        if (!autostart || typeof enabled !== 'boolean') return false;
        await autostart.set(enabled);
        web.broadcast();
      },
      '/api/update': () => {
        if (!updater) return false;
        updater.install(); // 進み具合は updater.state で伝える
      },
      '/api/folder': () => {
        if (!openFolder) return false;
        openFolder(dataDir);
      },
      '/api/quit': () => {
        setTimeout(onQuit, 100); // 応答を返してから終わる
      },
    },
  });

  if (updater) updater.onChange = () => web.broadcast();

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
