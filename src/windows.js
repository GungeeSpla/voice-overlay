// Windows 固有の処理
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const VALUE_NAME = 'voice-overlay';

export function openInBrowser(url) {
  spawn('rundll32', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore' }).unref();
}

export function openFolder(dir) {
  spawn('explorer', [dir], { detached: true, stdio: 'ignore' }).unref();
}

export async function showError(message) {
  const script = 'Add-Type -AssemblyName PresentationFramework;'
    + "[void][System.Windows.MessageBox]::Show($env:VOICE_OVERLAY_MESSAGE, 'voice-overlay')";
  await run('powershell', ['-NoProfile', '-Command', script], {
    windowsHide: true,
    env: { ...process.env, VOICE_OVERLAY_MESSAGE: message },
  });
}

/** このPCに入っているフォントの名前。日本語の名前があるものは日本語で返る */
export async function listFonts() {
  const script = '[Console]::OutputEncoding = [Text.Encoding]::UTF8; Add-Type -AssemblyName System.Drawing;'
    + '(New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }';
  const { stdout } = await run('powershell', ['-NoProfile', '-Command', script], { windowsHide: true, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  return [...new Set(stdout.split(/\r?\n/).map((name) => name.trim()).filter(Boolean))];
}

/** サインイン時の自動起動 */
export async function createAutostart(exePath) {
  const command = `"${exePath}" --background`;
  const register = () =>
    run('reg', ['add', RUN_KEY, '/v', VALUE_NAME, '/t', 'REG_SZ', '/d', command, '/f'], { windowsHide: true });

  const enabled = await run('reg', ['query', RUN_KEY, '/v', VALUE_NAME], { windowsHide: true })
    .then(() => true, (error) => {
      if (error.code === 1) return false; // 登録なし
      throw error;
    });
  return {
    enabled,
    /** exe の場所を変えて起動したときに、登録も新しい場所に直す */
    async refresh() {
      if (this.enabled) await register();
    },
    async set(value) {
      if (value === this.enabled) return;
      if (value) await register();
      else await run('reg', ['delete', RUN_KEY, '/v', VALUE_NAME, '/f'], { windowsHide: true });
      this.enabled = value;
    },
  };
}
