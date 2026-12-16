// 説明書の画像を撮り直す。node tools/dev/screenshots.js
// 見本 (demo.js --samples) を起動し、ヘッドレスの Chrome で操作して docs/user_guide/images/ に保存する。
// tools/dev/samples/ に素材が必要 (docs/maintainer_guide/development.md の「説明書の画像」を参照)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.join(import.meta.dirname, '../..');
const out = path.join(root, 'docs/user_guide/images');
const SAMPLES = ['streamer.png', 'ringo.png', 'streamer_standing.png', 'ringo_standing.png', 'mikan_idle.png', 'mikan_speaking.png'];
const missing = SAMPLES.filter((file) => !fs.existsSync(path.join(import.meta.dirname, 'samples', file)));
if (missing.length) {
  console.error(`tools/dev/samples/ に素材がありません: ${missing.join(', ')}`);
  process.exit(1);
}

const CHROME_PATHS = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
].filter(Boolean);
const chromePath = CHROME_PATHS.find((p) => fs.existsSync(p));
if (!chromePath) {
  console.error('Chrome が見つかりません。場所は CHROME_PATH で指定できます');
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(check, message, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check().catch(() => false);
    if (value) return value;
    if (Date.now() > end) throw new Error(`時間切れ: ${message}`);
    await sleep(100);
  }
}

/** Chrome DevTools Protocol の最小限の接続 */
class Page {
  #ws;
  #id = 0;
  #waiting = new Map();

  static async open(port) {
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const page = new Page();
    page.#ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve) => { page.#ws.onopen = resolve; });
    page.#ws.onmessage = (e) => {
      const message = JSON.parse(e.data);
      page.#waiting.get(message.id)?.(message.result);
    };
    await page.send('Page.enable');
    return page;
  }

  send(method, params = {}) {
    return new Promise((resolve) => {
      this.#waiting.set(++this.#id, resolve);
      this.#ws.send(JSON.stringify({ id: this.#id, method, params }));
    });
  }

  /** 画面に出ている内容を読むだけに使う */
  async read(expression) {
    const result = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description);
    return result.result.value;
  }

  async go(url) {
    await this.send('Page.navigate', { url });
    await sleep(1500);
  }

  /** { text } は文字が一致するボタンなど、{ css } はセレクターで見つけた要素の中心をクリックする */
  async click(target) {
    const point = await until(() => this.read(`(() => {
      const target = ${JSON.stringify(target)};
      const visible = (el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
      const el = target.css
        ? [...document.querySelectorAll(target.css)].find(visible)
        : [...document.querySelectorAll('button, [role=tab], [role=radio], summary, label, .card, a')]
          .find((e) => visible(e) && e.textContent.trim() === target.text);
      if (!el) return null;
      el.scrollIntoView({ block: 'nearest' });
      const rect = el.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    })()`), JSON.stringify(target));
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await this.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
    }
    await sleep(400);
  }

  async resize(width, height) {
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  }

  async shot(file) {
    const result = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(out, file), Buffer.from(result.data, 'base64'));
    console.log(`撮影しました: ${file}`);
  }
}

/** 見本と Chrome を起動して body を実行し、終わったら両方とも終了する */
async function session(args, port, body) {
  const demo = spawn(process.execPath, ['tools/dev/demo.js', ...args], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
  const debugPort = port + 1000;
  const chrome = spawn(chromePath, [
    '--headless=new', `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'voice-overlay-screenshots-'))}`,
    // 説明書と同じ 4780 番に見せる。本物のアプリが 4780 番で動いていても、見本につながる
    `--host-rules=MAP localhost:4780 127.0.0.1:${port}`,
    '--force-device-scale-factor=1', '--lang=ja', 'about:blank',
  ], { stdio: 'ignore' });
  try {
    await until(() => fetch(`http://localhost:${port}/settings`).then((r) => r.ok), '見本の起動');
    await until(() => fetch(`http://127.0.0.1:${debugPort}/json`).then((r) => r.ok), 'Chrome の起動');
    const page = await Page.open(debugPort);
    await page.resize(1180, 760);
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await body(page, 'http://localhost:4780');
  } finally {
    chrome.kill();
    demo.kill();
  }
}

// プレビューで、ずんだもんだけが話している瞬間を待つ (デモではランダムに話す)
const onlyZundamonTalks = (page) => until(() => page.read(`(() => {
  const items = [...(document.querySelector('iframe')?.contentDocument?.querySelectorAll('li') ?? [])];
  const speaking = items.filter((li) => li.querySelector('[class*=avatarSpeaking]'));
  return speaking.length === 1 && speaking[0].textContent.includes('ずんだもん');
})()`), 'ずんだもんだけが話す', 30000);

const showsEveryone = (page) => until(() => page.read(`document.querySelectorAll('#people .card').length >= 4`), '参加者の表示');

await session(['--samples'], 4791, async (page, base) => {
  await page.go(`${base}/settings`);
  await showsEveryone(page);
  await onlyZundamonTalks(page);
  await page.shot('settings_first.png');

  await page.click({ css: 'button.eye[aria-label="配信者のサブPCを非表示にする"]' });
  await page.click({ text: 'ずんだもん' });
  await page.click({ css: '#people input[type=text]' });
  await onlyZundamonTalks(page);
  await page.shot('settings_person.png');
});

await session(['--samples=standing'], 4792, async (page, base) => {
  await page.go(`${base}/settings`);
  await showsEveryone(page);
  await page.click({ text: 'デザイン' });
  await page.click({ text: 'カスタマイズ' });
  await page.click({ text: '立ち絵' });
  await sleep(1000);

  // 配信画面。見本の Discord では、みかん (ずんだもん) が話している
  await page.resize(800, 460);
  await page.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 93, g: 109, b: 126, a: 1 } });
  await page.go(`${base}/`);
  await sleep(2000);
  await page.shot('standing.png');

  await page.send('Emulation.setDefaultBackgroundColorOverride', {});
  await page.resize(1180, 760);
  await page.go(`${base}/settings`);
  await page.click({ css: 'button.eye[aria-label="配信者のサブPCを非表示にする"]' });
  await page.click({ text: 'デザイン' });
  await sleep(1000);
  await onlyZundamonTalks(page);
  await page.shot('settings_look.png');
});

await session(['--no-client-id'], 4793, async (page, base) => {
  await page.go(`${base}/settings`);
  await page.click({ text: 'その他' });
  await page.click({ css: 'details#app summary' });
  await page.click({ css: '#clientId' });
  await page.read('scrollTo(0, 0)');
  await sleep(500);
  await page.shot('settings_client_id.png');
});
