import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './app.js';
import { isPackaged } from './assets.js';
import { log, openLog } from './log.js';
import { createAutostart, openInBrowser, showError } from './windows.js';

const background = process.argv.includes('--background'); // 自動起動のときは設定画面を開かない

async function fail(message) {
  log(message);
  if (isPackaged) await showError(message);
  process.exit(1);
}
process.on('uncaughtException', (error) => fail(`問題が起きたため終了します。\n\n${error.stack}`));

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

  const app = createApp({
    dataDir,
    pipePaths: Array.from({ length: 10 }, (_, i) => `\\\\?\\pipe\\discord-ipc-${i}`),
    autostart: isPackaged ? await createAutostart(process.execPath) : null,
    onQuit: () => process.exit(0),
  });
  const { port } = app.settings.values;
  const settingsUrl = `http://localhost:${port}/settings`;

  app.server.on('error', async (error) => {
    if (error.code !== 'EADDRINUSE') throw error;
    if (await isAlreadyRunning(port)) {
      if (!background) openInBrowser(settingsUrl);
      process.exit(0);
    }
    await fail(
      `ポート ${port} を別のアプリが使っているため、起動できません。\n\n`
      + `${app.settings.file} の "port" を別の番号 (例: 4781) に変えて、もう一度起動してください。`,
    );
  });
  app.server.listen(port, '127.0.0.1', () => {
    openLog(path.join(dataDir, 'log.txt'));
    log(`起動しました: ${settingsUrl}`);
    app.start();
    if (!background) openInBrowser(settingsUrl);
  });
}

main().catch((error) => fail(`起動できません。\n\n${error.stack}`));
