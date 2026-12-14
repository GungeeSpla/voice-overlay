// 新しい版の確認と、exe の入れ替え
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import { log } from './log.js';

const LATEST = 'https://api.github.com/repos/GungeeSpla/voice-overlay/releases/latest';
const DOWNLOADS = 'https://github.com/GungeeSpla/voice-overlay/releases/download/';
const DAY = 24 * 60 * 60 * 1000;

const isNewer = (a, b) => {
  const [x, y] = [a, b].map((version) => version.split('.').map(Number));
  const i = x.findIndex((n, j) => n !== y[j]);
  return i >= 0 && x[i] > y[i];
};

export class Updater {
  state = { status: 'latest', version: null, progress: 0, error: null }; // status: latest | available | downloading | error
  onChange = () => {};
  #asset = null;

  /** onNotify は新しい版を見つけたとき、onInstalled は新しい版を起動したあとに呼ばれる */
  constructor({ version, exePath, onNotify, onInstalled, fetch = globalThis.fetch, launch = spawn }) {
    Object.assign(this, { version, exePath, onNotify, onInstalled, fetch, launch });
  }

  start() {
    // 前の版は、終わりきるまで消せない
    setTimeout(() => this.#clean(), 5000).unref();
    this.check();
    setInterval(() => this.check(), DAY).unref();
  }

  async check() {
    if (this.state.status === 'downloading') return;
    try {
      const response = await this.fetch(LATEST, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'voice-overlay' },
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error(`GitHub: ${response.status}`);
      const release = await response.json();
      const version = release.tag_name.match(/^v(\d+\.\d+\.\d+)$/)?.[1];
      const asset = release.assets.find(({ name }) => name === 'voice-overlay.exe');
      if (!version || !asset || !isNewer(version, this.version) || version === this.state.version) return;
      this.#asset = asset;
      this.#set({ status: 'available', version, progress: 0, error: null });
      this.onNotify(version);
    } catch (error) {
      log(`新しいバージョンを確認できませんでした: ${error.message}`);
    }
  }

  /** ダウンロードして入れ替え、新しい版を起動する。失敗したら今の版のまま続ける */
  async install() {
    if (!this.#asset || this.state.status === 'downloading') return;
    this.#set({ status: 'downloading', progress: 0, error: null });
    const { exePath } = this;
    try {
      await this.#download(`${exePath}.new`);
      // 起動中の exe は上書きできないが、名前は変えられる
      fs.rmSync(`${exePath}.old`, { force: true });
      fs.renameSync(exePath, `${exePath}.old`);
      try {
        fs.renameSync(`${exePath}.new`, exePath);
        const child = this.launch(exePath, ['--background', '--updated'], { detached: true, stdio: 'ignore' });
        await once(child, 'spawn');
        child.unref();
      } catch (error) {
        fs.rmSync(exePath, { force: true });
        fs.renameSync(`${exePath}.old`, exePath);
        throw error;
      }
    } catch (error) {
      log(`更新できませんでした: ${error.stack}`);
      fs.rmSync(`${exePath}.new`, { force: true });
      this.#set({ status: 'error', error: error.message });
      return;
    }
    this.onInstalled();
  }

  async #download(file) {
    const { browser_download_url: url, digest, size } = this.#asset;
    if (!url.startsWith(DOWNLOADS) || !digest?.startsWith('sha256:')) throw new Error('配布ファイルの情報が正しくありません');
    const output = fs.openSync(file, 'w');
    const hash = crypto.createHash('sha256');
    let received = 0;
    try {
      const response = await this.fetch(url, { signal: AbortSignal.timeout(30 * 60_000) });
      if (!response.ok) throw new Error(`GitHub: ${response.status}`);
      for await (const chunk of response.body) {
        fs.writeSync(output, chunk);
        hash.update(chunk);
        received += chunk.length;
        const progress = Math.floor((received / size) * 100);
        if (progress !== this.state.progress) this.#set({ progress });
      }
    } finally {
      fs.closeSync(output);
    }
    if (`sha256:${hash.digest('hex')}` !== digest) throw new Error('ダウンロードしたファイルが壊れています');
  }

  #set(patch) {
    this.state = { ...this.state, ...patch };
    this.onChange();
  }

  #clean() {
    for (const suffix of ['.old', '.new']) {
      if (suffix === '.new' && this.state.status === 'downloading') continue;
      try {
        fs.rmSync(this.exePath + suffix, { force: true });
      } catch (error) {
        log(`前のバージョンを削除できませんでした: ${error.message}`); // 次の起動でもう一度試す
      }
    }
  }
}
