import fs from 'node:fs';
import path from 'node:path';
import packageJson from '../package.json' with { type: 'json' };
import { createApp } from './app.js';
import { isPackaged } from './assets.js';
import { log, openLog } from './log.js';
import { createAutostart, listFonts, openFolder, openInBrowser, showError } from './windows.js';
import { showTray } from './tray.js';
import { Updater } from './updater.js';

const background = process.argv.includes('--background'); // 自動起動のときは設定画面を開かない
const updated = process.argv.includes('--updated'); // 更新で入れ替わった直後

async function fail(message) {
  log(message);
  if (isPackaged) await showError(message);
  process.exit(1);
}
process.on('uncaughtException', (error) => fail(`エラーが発生したため終了します。\n\n${error.stack}`));

async function isAlreadyRunning(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/ping`, { signal: AbortSignal.timeout(2000) });
    return (await response.text()) === 'voice-overlay';
  } catch {
    return false;
  }
}

async function main() {
  const dataDir = process.env.VOICE_OVERLAY_DATA || path.join(process.env.APPDATA, 'voice-overlay');
  fs.mkdirSync(dataDir, { recursive: true });

  const autostart = isPackaged ? await createAutostart(process.execPath) : null;
  const quit = () => process.exit(0);
  let tray = null;
  const updater = isPackaged ? new Updater({
    version: packageJson.version,
    exePath: process.execPath,
    onNotify: (version) => tray.notify(`新しいバージョン（v${version}）があります。設定画面から更新できます。`),
    onInstalled: quit,
  }) : null;
  const app = createApp({
    dataDir,
    pipePaths: Array.from({ length: 10 }, (_, i) => `\\\\?\\pipe\\discord-ipc-${i}`),
    autostart,
    updater,
    openFolder,
    listFonts,
    onQuit: quit,
  });
  const { port } = app.settings.values;
  const settingsUrl = `http://localhost:${port}/settings`;
  const listen = () => app.server.listen(port, '127.0.0.1');

  let retries = updated ? 40 : 0; // 更新した直後は、前の版が終わるのを待つ
  app.server.on('error', async (error) => {
    if (error.code !== 'EADDRINUSE') throw error;
    if (retries-- > 0) {
      setTimeout(listen, 250);
      return;
    }
    if (await isAlreadyRunning(port)) {
      if (!background) openInBrowser(settingsUrl);
      process.exit(0);
    }
    await fail(
      `ポート${port}はほかのアプリで使用中のため、起動できませんでした。\n\n`
      + `${app.settings.file}の"port"を別の番号（例: 4781）に変更してから、起動し直してください。`,
    );
  });
  app.server.on('listening', async () => {
    openLog(path.join(dataDir, 'log.txt'));
    log(`v${packageJson.version}を起動しました: ${settingsUrl}`);
    app.start();
    tray = showTray({ onOpen: () => openInBrowser(settingsUrl), onQuit: quit });
    updater?.start();
    if (!background) openInBrowser(settingsUrl);
    await autostart?.refresh();
  });
  listen();
}

main().catch((error) => fail(`起動できませんでした。\n\n${error.stack}`));
