// 設定画面の操作を、本物の Chrome で確かめる。npm run test:e2e で実行する
// 偽の Discord につないだ見本 (tools/dev/demo.js) を起動し、マウスとキーボードの操作だけで動かす。
// Chrome が見つからないときは飛ばす。場所は CHROME_PATH でも指定できる
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const CHROME_PATHS = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);
const chromePath = CHROME_PATHS.find((p) => fs.existsSync(p));
const skip = chromePath ? false : 'Chrome が見つからない';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(check, message, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`時間切れ: ${message}`);
    await sleep(50);
  }
}

const freePort = () => new Promise((resolve) => {
  const server = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

/** Chrome DevTools Protocol の最小限の接続 */
class Page {
  #ws;
  #id = 0;
  #waiting = new Map();
  errors = [];
  dialogs = [];
  events = new Map(); // 通知の名前 -> 受け取る関数

  /** url を含むページにつなぐ。省くと最初のページ */
  static async open(port, url = '') {
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const page = new Page();
    page.#ws = new WebSocket(targets.find((t) => t.type === 'page' && t.url.includes(url)).webSocketDebuggerUrl);
    await new Promise((resolve) => { page.#ws.onopen = resolve; });
    page.#ws.onmessage = (e) => {
      const message = JSON.parse(e.data);
      if (message.method === 'Runtime.exceptionThrown') page.errors.push(message.params.exceptionDetails.exception?.description);
      // 確認の窓は、出た文を残して「OK」を押す
      if (message.method === 'Page.javascriptDialogOpening') {
        page.dialogs.push(message.params.message);
        page.send('Page.handleJavaScriptDialog', { accept: true });
      }
      if (message.method) page.events.get(message.method)?.(message.params);
      page.#waiting.get(message.id)?.(message.result);
    };
    await page.send('Runtime.enable');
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

  close() {
    this.#ws.close();
  }
}

let demo;
let chrome;
let profile;
let page;
let base;
let debugPort;

before(async () => {
  if (skip) return;
  const port = await freePort();
  base = `http://localhost:${port}`;
  demo = spawn(process.execPath, ['tools/dev/demo.js'], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
  await until(() => fetch(`${base}/settings`).then((r) => r.ok, () => false), '見本の起動', 10000);
  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-overlay-e2e-'));
  chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
  const portFile = path.join(profile, 'DevToolsActivePort');
  await until(() => fs.existsSync(portFile) && fs.readFileSync(portFile, 'utf8').includes('\n'), 'Chrome の起動', 10000);
  debugPort = fs.readFileSync(portFile, 'utf8').split('\n')[0];
  page = await Page.open(debugPort);
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1180, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.send('Page.navigate', { url: `${base}/settings` });
  await until(() => page.read(`document.querySelectorAll('#inCall > .card').length === 4`), '参加者の表示');
});

after(() => {
  page?.close();
  chrome?.kill();
  demo?.kill();
  // Chrome が終わるまでプロフィールは消せないことがある
  if (profile) setTimeout(() => fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }), 500).unref();
});

// ---- 操作 ----

const CARD = (name) => `[...document.querySelectorAll('#inCall > .card')].find((c) => c.querySelector('.name').textContent === ${JSON.stringify(name)})`;
const PREVIEW = `document.querySelector('#preview')`;
const PREVIEW_ROW = (name) => `[...${PREVIEW}.contentDocument.querySelectorAll('li[data-userid]')].find((l) => l.textContent === ${JSON.stringify(name)})`;
const MENU_ITEM = (text) => `[...document.querySelectorAll('.menu button')].find((b) => b.textContent === ${JSON.stringify(text)})`;

/** 要素の中心の、ページ上の座標。プレビューの中の要素は iframe の位置を足し、縮めている倍率を掛ける。
    画面の外にある要素は、人が操作するときと同じように見えるところまでスクロールする */
async function center(expression, inPreview = false) {
  return page.read(`(() => {
    const el = ${expression};
    if (!${inPreview}) el.scrollIntoView({ block: 'nearest' });
    const r = el.getBoundingClientRect();
    const f = ${inPreview} ? ${PREVIEW}.getBoundingClientRect() : { left: 0, top: 0 };
    const scale = ${inPreview} ? f.width / ${PREVIEW}.offsetWidth : 1;
    return [f.left + (r.left + r.width / 2) * scale, f.top + (r.top + r.height / 2) * scale];
  })()`);
}

const mouse = (type, [x, y], button = 'left', buttons = 1) =>
  page.send('Input.dispatchMouseEvent', { type, x, y, button, buttons, clickCount: 1 });

async function click(point, button = 'left') {
  await mouse('mousePressed', point, button, button === 'left' ? 1 : 2);
  await mouse('mouseReleased', point, button, 0);
}

async function drag(from, to) {
  await mouse('mousePressed', from);
  for (let i = 1; i <= 10; i++) {
    await mouse('mouseMoved', [from[0] + ((to[0] - from[0]) * i) / 10, from[1] + ((to[1] - from[1]) * i) / 10]);
    await sleep(20);
  }
  await mouse('mouseReleased', to, 'left', 0);
}

async function key(name, code, keyCode, modifiers = 0) {
  await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: name, code, windowsVirtualKeyCode: keyCode, modifiers });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code, windowsVirtualKeyCode: keyCode, modifiers });
}

const cards = () => page.read(`[...document.querySelectorAll('#inCall > .card .name')].map((n) => n.textContent)`);
const preview = () => page.read(`[...${PREVIEW}.contentDocument.querySelectorAll('li[data-userid]:not(.vo_leaving)')].map((l) => l.textContent)`);
const menuItems = () => page.read(`document.querySelector('.menu').hidden ? null
  : [...document.querySelectorAll('.menu button')].map((b) => b.textContent + (b.disabled ? '（無効）' : ''))`);
const sameOrder = async (expected) => JSON.stringify(await cards()) === JSON.stringify(expected)
  && JSON.stringify(await preview()) === JSON.stringify(expected);

async function resetOrder() {
  if (await page.read(`document.querySelector('#resetOrder').hidden`)) return;
  await click(await center(`document.querySelector('#resetOrder')`));
  await until(() => page.read(`document.querySelector('#resetOrder').hidden`), '名前順に戻す');
}

// ---- テスト ----

test('カードをドラッグして並べ替えられ、離したときに編集欄は開かない', { skip }, async () => {
  await resetOrder();
  const start = await cards();
  assert.deepEqual(start, ['みかん', 'りんご', '配信者', '配信者のサブPC']);
  const to = await center(CARD('配信者'));
  await drag(await center(CARD('みかん')), [to[0] + 40, to[1]]); // 配信者の右側で離す
  await until(() => sameOrder(['りんご', '配信者', 'みかん', '配信者のサブPC']), 'ドラッグ後の順番');
  assert.equal(await page.read(`!!document.querySelector('.editor')`), false);
  assert.equal(await page.read(`document.querySelector('#resetOrder').hidden`), false);

  await resetOrder();
  assert.deepEqual(await cards(), start);
});

test('カードの右クリックでメニューが開き、移動できる', { skip }, async () => {
  await resetOrder();
  await click(await center(CARD('みかん')), 'right');
  assert.deepEqual(await menuItems(), ['設定を開く', '表示しない', '先頭へ移動（無効）', '前へ移動（無効）', '後ろへ移動', '最後へ移動', '話している', '話していない', '固定しない']);
  await click(await center(MENU_ITEM('最後へ移動')));
  await until(() => sameOrder(['りんご', '配信者', '配信者のサブPC', 'みかん']), '最後へ移動');
  assert.equal(await menuItems(), null);

  await click(await center(CARD('みかん')), 'right');
  await click([5, 5]); // 外側をクリックすると閉じる
  assert.equal(await menuItems(), null);
  await resetOrder();
});

test('メニューから表示・非表示を切り替えられ、設定欄のスイッチにも反映される', { skip }, async () => {
  await click(await center(CARD('りんご')), 'right');
  await click(await center(MENU_ITEM('表示しない')));
  await until(async () => !(await preview()).includes('りんご'), 'プレビューから消える');
  assert.equal(await page.read(`${CARD('りんご')}.classList.contains('off')`), true);

  await click(await center(CARD('りんご')), 'right');
  await click(await center(MENU_ITEM('設定を開く')));
  await until(() => page.read(`document.activeElement?.ariaLabel === '表示名'`), '表示名にフォーカス');
  assert.equal(await page.read(`document.querySelector('.editor .switch input').checked`), false);
  await click(await center(`document.querySelector('.editor .switch input')`));
  await until(async () => (await preview()).includes('りんご'), 'プレビューに戻る');
  assert.equal(await page.read(`${CARD('りんご')}.querySelector('.eye').ariaPressed`), 'false');
  await click(await center(`document.querySelector('.editor [aria-label="閉じる"]')`));
});

test('キーボードで開いたメニューはカードの下に出て、Esc でフォーカスが戻る', { skip }, async () => {
  await page.read(`${CARD('りんご')}.querySelector('.open').focus()`);
  await key('F10', 'F10', 121, 8); // Shift+F10
  await until(menuItems, 'メニューが開く');
  const [menuTop, cardBottom] = await page.read(`[document.querySelector('.menu').getBoundingClientRect().top, ${CARD('りんご')}.getBoundingClientRect().bottom]`);
  assert.ok(Math.abs(menuTop - cardBottom) < 2, `メニュー ${menuTop} / カードの下端 ${cardBottom}`);
  assert.equal(await page.read(`document.activeElement.textContent`), '設定を開く');
  await key('ArrowDown', 'ArrowDown', 40);
  assert.equal(await page.read(`document.activeElement.textContent`), '表示しない');
  await key('Escape', 'Escape', 27);
  assert.equal(await menuItems(), null);
  assert.equal(await page.read(`document.activeElement === ${CARD('りんご')}.querySelector('.open')`), true);
});

test('プレビューのアイコンをドラッグして並べ替えられる', { skip }, async () => {
  await resetOrder();
  const to = await center(`${PREVIEW_ROW('配信者のサブPC')}.querySelector('img')`, true);
  await drag(await center(`${PREVIEW_ROW('みかん')}.querySelector('img')`, true), [to[0], to[1] + 20]); // サブPCの下側で離す
  await until(() => sameOrder(['りんご', '配信者', '配信者のサブPC', 'みかん']), 'プレビューのドラッグ後の順番');
  assert.equal(await page.read(`!!document.querySelector('.editor')`), false);
  await resetOrder();
});

test('プレビューの右クリックでメニューが開き、クリックで編集欄が開く', { skip }, async () => {
  const icon = await center(`${PREVIEW_ROW('配信者')}.querySelector('img')`, true);
  await click(icon, 'right');
  await until(menuItems, 'メニューが開く');
  assert.equal(await page.read(`document.querySelector('.menu-title').textContent`), '配信者');
  await click(icon);
  await until(() => page.read(`document.querySelector('.editor-head')?.textContent === '配信者'`), '編集欄が開く');
  assert.equal(await menuItems(), null);
  await click(await center(`document.querySelector('.editor [aria-label="閉じる"]')`));
});

test('プレビューの右クリックで、発話の見せ方を固定できる', { skip }, async () => {
  const speaking = (name) => page.read(`${PREVIEW_ROW(name)}.classList.contains('wrapper_speaking')`);
  /** ms の間、ずっと期待どおりか */
  const always = async (name, expected, ms = 1500) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await speaking(name) !== expected) return false;
    return true;
  };
  const choose = async (name, text) => {
    await click(await center(`${PREVIEW_ROW(name)}.querySelector('img')`, true), 'right');
    await until(menuItems, 'メニューが開く');
    await click(await center(MENU_ITEM(text)));
  };
  const checked = () => page.read(`document.querySelector('.menu [aria-checked=true]')?.textContent`);

  await click(await center(`${PREVIEW_ROW('りんご')}.querySelector('img')`, true), 'right');
  await until(menuItems, 'メニューが開く');
  assert.equal(await checked(), '固定しない'); // 初めは固定しない
  await key('Escape', 'Escape', 27);

  await choose('りんご', '話している');
  await until(() => speaking('りんご'), 'りんごが話し始める');
  assert.ok(await always('りんご', true), 'りんごが話し続ける');
  await choose('みかん', '話していない'); // 見本では、みかんは本当に話している
  await until(async () => !(await speaking('みかん')), 'みかんが話し終える');
  assert.ok(await always('みかん', false), 'みかんが話していないことになる');

  await click(await center(`${PREVIEW_ROW('りんご')}.querySelector('img')`, true), 'right');
  await until(menuItems, 'メニューが開く');
  assert.equal(await checked(), '話している');
  await key('Escape', 'Escape', 27);
  await choose('りんご', '固定しない');
  await choose('みかん', '固定しない');
  await until(() => speaking('みかん'), 'みかんが本当の発話に戻る');
  await until(async () => !(await speaking('りんご')), 'りんごがデモの発話に戻る', 15000);
});

test('プレビューの発話を、実際の通話に合わせられる', { skip }, async () => {
  const speaking = (name) => page.read(`${PREVIEW_ROW(name)}.classList.contains('wrapper_speaking')`);
  const SOURCE = (text) => `[...document.querySelectorAll('#previewSource label')].find((l) => l.textContent === ${JSON.stringify(text)})`;
  const source = () => page.read(`document.querySelector('#previewSource :checked').value`);
  await click(await center(SOURCE('実際の通話')));
  assert.equal(await source(), 'real');
  // 見本では、みかんだけが本当に話している。切り替えがプレビューに届くまで待つ
  await until(async () => !(await speaking('りんご')) && !(await speaking('配信者')), 'デモの発話が止まる');
  for (const end = Date.now() + 2500; Date.now() < end; await sleep(100)) {
    assert.deepEqual([await speaking('みかん'), await speaking('りんご'), await speaking('配信者')], [true, false, false]);
  }
  await click(await center(`${PREVIEW_ROW('りんご')}.querySelector('img')`, true), 'right');
  await until(menuItems, 'メニューが開く');
  assert.equal(await page.read(`document.querySelector('.menu [aria-checked=true]')?.textContent`), '固定しない');
  await key('Escape', 'Escape', 27);

  // 設定画面を開き直しても覚えている
  await page.send('Page.reload');
  await until(() => page.read(`document.querySelectorAll('#inCall > .card').length === 4`), '参加者の表示');
  assert.equal(await source(), 'real');
  await click(await center(SOURCE('デモ')));
  assert.equal(await source(), 'random');
  await until(() => speaking('りんご'), 'りんごがデモで話す', 15000);
});

test('プレビューの背景を選べ、開き直しても覚えている', { skip }, async () => {
  const back = (value) => `document.querySelector('#previewBack input[value=${value}]').parentElement`;
  const background = () => page.read(`getComputedStyle(${PREVIEW}).backgroundImage + ' ' + getComputedStyle(${PREVIEW}).backgroundColor`);
  assert.match(await background(), /none rgb\(77, 90, 104\)/); // 初めは暗い背景
  await click(await center(back('checker')));
  assert.match(await background(), /conic-gradient/);
  await page.send('Page.reload');
  await until(() => page.read(`document.querySelectorAll('#inCall > .card').length === 4`), '参加者の表示');
  assert.match(await background(), /conic-gradient/);
  await click(await center(back('dark')));
  assert.match(await background(), /none rgb\(77, 90, 104\)/);
});

test('プレビューの大きさと倍率をいつも出し、収まらないときは縮小した倍率を出す', { skip }, async () => {
  const zoom = () => page.read(`/^(\\d+)%$/.exec(document.querySelector('#previewZoom').textContent)?.[1] ?? null`);
  assert.equal(await page.read(`document.querySelector('#previewWidth').value === String(${PREVIEW}.clientWidth)`), true);
  assert.equal(await page.read(`document.querySelector('#previewHeight').value === String(${PREVIEW}.clientHeight)`), true);
  assert.equal(await zoom(), '100');
  const mode = (text) => `[...document.querySelectorAll('#lookMode label')].find((l) => l.textContent === ${JSON.stringify(text)})`;
  await click(await center(`document.querySelector('#tab-design')`));
  await click(await center(mode('カスタマイズ')));
  await until(() => page.read(`!document.querySelector('#lookFields').hidden`), 'カスタマイズの項目が出る');
  // 大きさの欄に 800 を入れて、プレビューの高さに収まらなくする
  await click(await center(`document.querySelector('[aria-label="大きさの値"]')`));
  await key('a', 'KeyA', 65, 2); // Ctrl+A
  await page.send('Input.insertText', { text: '800' });
  await key('Tab', 'Tab', 9); // 欄から離れると確定する
  await until(async () => Number(await zoom()) < 100, '縮小した倍率が出る');
  await click(await center(`document.querySelector('[aria-label="大きさの値"]')`));
  await key('a', 'KeyA', 65, 2);
  await page.send('Input.insertText', { text: '56' });
  await key('Tab', 'Tab', 9); // 欄から離れると確定する
  await click(await center(mode('標準')));
  await until(async () => (await zoom()) === '100', '倍率が100%に戻る');
  await click(await center(`document.querySelector('#tab-people')`));
});

test('プリセットを選ぶと、プレビューに反映される', { skip }, async () => {
  const mode = (text) => `[...document.querySelectorAll('#lookMode label')].find((l) => l.textContent === ${JSON.stringify(text)})`;
  await click(await center(`document.querySelector('#tab-design')`));
  await click(await center(mode('カスタマイズ')));
  await until(() => page.read(`!document.querySelector('#lookFields').hidden`), 'カスタマイズの項目が出る');
  await click(await center(`[...document.querySelectorAll('#presets button')].find((b) => b.textContent === '横並び')`));
  await until(() => page.read(`${PREVIEW}.contentDocument.body.classList.contains('vo_direction_row')`), '横並びになる');
  // 押したボタンにフォーカスが残ったままでも、取り消すボタンが出る
  assert.equal(await page.read(`document.activeElement.textContent`), '横並び');
  assert.equal(await page.read(`document.querySelector('#undoLook').hidden`), false);
  await click(await center(`[...document.querySelectorAll('button')].find((b) => b.textContent.includes('取り消す'))`));
  await until(() => page.read(`!${PREVIEW}.contentDocument.body.classList.contains('vo_direction_row')`), '取り消す');
  await click(await center(mode('標準')));
  await until(() => page.read(`document.querySelector('#lookFields').hidden`), '標準に戻す');
  await click(await center(`document.querySelector('#tab-people')`));
});

test('マウスで選んだ後は、撮影のキーを押してもフォーカスの枠を出さない', { skip }, async () => {
  const label = `[...document.querySelectorAll('#previewSource label')].find((l) => l.textContent === 'デモ')`;
  const outline = () => page.read(`getComputedStyle(${label}).outlineStyle`);
  await click(await center(label));
  assert.equal(await outline(), 'none');
  await key('s', 'KeyS', 83, 4 | 8); // Win+Shift+S
  assert.equal(await outline(), 'none');
  await key('ArrowRight', 'ArrowRight', 39); // キーボードで動かしたら、移った先に出す
  assert.notEqual(await page.read(`getComputedStyle(document.querySelector('#previewSource label:has(:focus)')).outlineStyle`), 'none');
  await click(await center(label)); // デモに戻す
});

test('プレビューの幅と高さを指定でき、枠に収まるように縮めて出す。自動に戻せる', { skip }, async () => {
  const type = async (selector, text) => {
    await click(await center(`document.querySelector('${selector}')`));
    await key('a', 'KeyA', 65, 2); // Ctrl+A
    await page.send('Input.insertText', { text });
    await key('Tab', 'Tab', 9); // 欄から離れると確定する
  };
  await type('#previewWidth', '1920');
  await type('#previewHeight', '1080');
  await until(() => page.read(`${PREVIEW}.contentWindow.innerWidth === 1920 && ${PREVIEW}.contentWindow.innerHeight === 1080`), '指定した大きさになる');
  // 枠より大きいので縮めて出し、枠からはみ出さない
  const scaled = await page.read(`(() => {
    const f = ${PREVIEW}.getBoundingClientRect();
    const stage = document.querySelector('#previewStage').getBoundingClientRect();
    return { zoom: document.querySelector('#previewZoom').textContent, ratio: f.width / 1920, inside: f.left >= stage.left - 0.5 && f.right <= stage.right + 0.5 && f.bottom <= stage.bottom + 0.5 };
  })()`);
  assert.equal(scaled.inside, true);
  assert.equal(scaled.zoom, `${Math.round(scaled.ratio * 100)}%`);
  assert.ok(scaled.ratio < 1);
  assert.equal(await page.read(`document.querySelector('#previewAuto').hidden`), false);

  // 縮めていても、右クリックのメニューはそのアイコンの位置に出る
  const [x, y] = await center(PREVIEW_ROW('りんご'), true);
  await click([x, y], 'right');
  await until(() => page.read(`!document.querySelector('.menu').hidden`), 'メニューが開く'); // プレビューからの知らせは後から届く
  const at = await page.read(`(() => { const r = document.querySelector('.menu').getBoundingClientRect(); return [r.left, r.top]; })()`);
  assert.ok(Math.abs(at[0] - x) < 2 && Math.abs(at[1] - y) < 2, `メニューの位置 ${at} と ${[x, y]}`);
  await key('Escape', 'Escape', 27);

  // 開き直しても覚えている
  await page.send('Page.reload');
  await until(() => page.read(`document.querySelectorAll('#inCall > .card').length === 4`), '参加者の表示');
  await until(() => page.read(`${PREVIEW}.contentWindow.innerWidth === 1920`), '開き直しても同じ大きさ');

  await click(await center(`document.querySelector('#previewAuto')`));
  await until(() => page.read(`${PREVIEW}.offsetWidth === document.querySelector('#previewStage').clientWidth`), '枠いっぱいに戻る');
  assert.equal(await page.read(`document.querySelector('#previewZoom').textContent`), '100%');
  assert.equal(await page.read(`document.querySelector('#previewAuto').hidden`), true);
});

test('プレビューを別ウィンドウで開け、背景と編集がつながる', { skip }, async () => {
  await click(await center(`document.querySelector('#previewPopup')`));
  await until(() => fetch(`http://127.0.0.1:${debugPort}/json`).then((r) => r.json()).then((list) => list.some((t) => t.type === 'page' && t.url.includes('/?preview=1'))), '別ウィンドウが開く');
  const popup = await Page.open(debugPort, '/?preview=1');
  try {
    await until(() => popup.read(`document.querySelectorAll('li[data-userid]').length === 4`), '別ウィンドウに参加者が出る');
    assert.equal(await popup.read('document.title'), 'プレビュー - voice-overlay');
    // 背景を変えると、別ウィンドウにも反映される
    const back = (value) => `document.querySelector('#previewBack input[value=${value}]').parentElement`;
    await click(await center(back('checker')));
    await until(() => popup.read(`getComputedStyle(document.documentElement).backgroundImage.includes('conic-gradient')`), '別ウィンドウの背景が変わる');
    await click(await center(back('dark')));
    // 別ウィンドウのアイコンをクリックすると、設定画面で編集欄が開く
    const [x, y] = await popup.read(`(() => { const r = [...document.querySelectorAll('li[data-userid]')].find((l) => l.textContent === 'りんご').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await popup.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
    await until(() => page.read(`document.querySelector('.editor-head')?.textContent === 'りんご'`), '編集欄が開く');
    await click(await center(`document.querySelector('.editor [aria-label="閉じる"]')`));
    assert.deepEqual(popup.errors, []);
  } finally {
    await popup.send('Page.close');
    popup.close();
  }
});

test('横の位置を中央や右にすると、プレビューの参加者が寄る', { skip }, async () => {
  const mode = (text) => `[...document.querySelectorAll('#lookMode label')].find((l) => l.textContent === ${JSON.stringify(text)})`;
  const justify = (text) => `[...document.querySelectorAll('input[name=justify]')].find((input) => input.parentElement.textContent === ${JSON.stringify(text)}).parentElement`;
  // 参加者の右端と、見本の右端の差
  const gap = () => page.read(`(() => {
    const doc = ${PREVIEW}.contentDocument;
    const right = Math.max(...[...doc.querySelectorAll('li[data-userid]')].map((li) => li.getBoundingClientRect().right));
    return Math.round(doc.documentElement.clientWidth - right);
  })()`);
  await click(await center(`document.querySelector('#tab-design')`));
  await click(await center(mode('カスタマイズ')));
  await until(() => page.read(`!document.querySelector('#lookFields').hidden`), 'カスタマイズの項目が出る');
  const left = await gap();
  await click(await center(justify('右')));
  await until(async () => (await gap()) < 40, '右に寄る');
  await click(await center(justify('中央')));
  await until(async () => { const g = await gap(); return g > 40 && g < left; }, '中央に寄る');
  await click(await center(justify('左')));
  await until(async () => (await gap()) === left, '左に戻る');
  await click(await center(mode('標準')));
  await click(await center(`document.querySelector('#tab-people')`));
});

test('保存していないデザインがあるときは、プリセットを適用する前に保存するか聞く', { skip }, async () => {
  const mode = (text) => `[...document.querySelectorAll('#lookMode label')].find((l) => l.textContent === ${JSON.stringify(text)})`;
  const tile = (name) => `[...document.querySelectorAll('#presets button')].find((b) => b.textContent === ${JSON.stringify(name)})`;
  const align = (text) => `[...document.querySelectorAll('.segment label')].find((l) => l.textContent === ${JSON.stringify(text)})`;
  const dialogOpen = () => page.read(`document.querySelector('#presetDialog').open`);
  const direction = () => page.read(`${PREVIEW}.contentDocument.body.classList.contains('vo_direction_row')`);
  await click(await center(`document.querySelector('#tab-design')`));
  await click(await center(mode('カスタマイズ')));
  await until(() => page.read(`!document.querySelector('#lookFields').hidden`), 'カスタマイズの項目が出る');

  // 基本のままなら聞かない
  await click(await center(tile('横並び')));
  await until(direction, '横並びになる');
  assert.equal(await dialogOpen(), false);
  await click(await center(tile('基本')));
  await until(async () => !(await direction()), '基本に戻る');

  // 編集すると聞く。切り替えないなら何も変えない
  await click(await center(align('中央')));
  await click(await center(tile('横並び')));
  await until(dialogOpen, '確認が出る（編集後）');
  assert.equal(await page.read(`document.activeElement.id`), 'dialogPresetName');
  await click(await center(`document.querySelector('#dialogCancel')`));
  assert.equal(await dialogOpen(), false);
  await sleep(300);
  assert.equal(await direction(), false);

  // 名前なしでは保存しない。名前を付けると保存してから適用する
  await click(await center(tile('横並び')));
  await until(dialogOpen, '確認が出る（名前を付ける）');
  await key('Enter', 'Enter', 13);
  await page.send('Input.dispatchKeyEvent', { type: 'char', key: 'Enter', text: '\r' });
  await until(() => page.read(`document.querySelector('#dialogError').textContent !== ''`), '名前がないと言う');
  await page.send('Input.insertText', { text: '中央寄せ' });
  await click(await center(`document.querySelector('#presetDialogForm .primary')`));
  await until(async () => !(await dialogOpen()) && (await direction()), '保存してから適用する');
  await until(() => page.read(`[...document.querySelectorAll('#savedPresets .preset')].some((p) => p.textContent === '中央寄せ')`), '保存したプリセットが出る');

  // 保存したプリセットに戻すときは、今のデザインがプリセットのままなので聞かない
  await click(await center(`[...document.querySelectorAll('#savedPresets .preset button')].find((b) => b.textContent === '中央寄せ')`));
  await until(async () => !(await direction()), '保存したプリセットに戻る');
  assert.equal(await dialogOpen(), false);

  // 後片付け: 保存せずに切り替えも確かめてから、基本と標準に戻す
  await click(await center(align('下'))); // どのプリセットとも違う形にする
  await click(await center(tile('基本')));
  await until(dialogOpen, '確認が出る（後片付け）');
  await click(await center(`document.querySelector('#dialogDiscard')`));
  await until(async () => !(await dialogOpen()), '保存せずに切り替える');
  await click(await center(`document.querySelector('[aria-label="中央寄せを削除"]')`));
  await until(() => page.read(`!document.querySelector('[aria-label="中央寄せを削除"]')`), '保存したプリセットを消す');
  await click(await center(mode('標準')));
  await click(await center(`document.querySelector('#tab-people')`));
});

test('名前を付けて保存した後も保存ボタンが残り、選択中になるのは1つだけ', { skip }, async () => {
  const mode = (text) => `[...document.querySelectorAll('#lookMode label')].find((l) => l.textContent === ${JSON.stringify(text)})`;
  const tile = (name) => `[...document.querySelectorAll('#presets button')].find((b) => b.textContent === ${JSON.stringify(name)})`;
  const saveButton = `[...document.querySelectorAll('#savedPresets button')].find((b) => b.textContent.includes('今のデザインを保存'))`;
  const current = () => page.read(`[...document.querySelectorAll('#presetArea [aria-current=true]')].map((e) => e.textContent).join()`);
  await click(await center(`document.querySelector('#tab-design')`));
  await click(await center(mode('カスタマイズ')));
  await until(() => page.read(`!document.querySelector('#lookFields').hidden`), 'カスタマイズの項目が出る');

  // 基本と同じデザインのまま、名前を付けて保存する
  await click(await center(saveButton));
  await page.send('Input.insertText', { text: '同じ' });
  await click(await center(`document.querySelector('#presetForm .primary')`));
  await until(() => page.read(`document.querySelector('#presetForm').hidden`), '保存欄が閉じる');
  await until(() => page.read(`!!${saveButton} && !${saveButton}.hidden`), '保存ボタンが戻る');
  await sleep(500);
  await until(async () => (await current()) === '同じ', '保存したものだけが選択中になる');

  await click(await center(tile('基本')));
  await until(async () => (await current()) === '基本', '基本だけが選択中になる');

  await click(await center(`document.querySelector('[aria-label="同じを削除"]')`));
  await until(() => page.read(`!document.querySelector('[aria-label="同じを削除"]')`), '保存したプリセットを消す');
  await click(await center(mode('標準')));
  await click(await center(`document.querySelector('#tab-people')`));
});

test('URLをコピーすると、URLが選択された状態になる', { skip }, async () => {
  await page.send('Browser.grantPermissions', { origin: base, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
  await click(await center(`document.querySelector('#copy')`));
  await until(() => page.read(`document.querySelector('#copy').classList.contains('copied')`), 'コピーしましたと出る');
  assert.equal(await page.read(`navigator.clipboard.readText()`), `${base}/`);
  assert.equal(await page.read(`document.activeElement.id`), 'url');
  assert.equal(await page.read(`(() => { const u = document.querySelector('#url'); return u.selectionStart === 0 && u.selectionEnd === u.value.length; })()`), true);
  await click(await center(`document.querySelector('h1')`)); // 選択を外す
});

test('乱ズームは、話している間だけ枠の中で拡大率を切り替え、ズームは少し拡大したままにする', { skip }, async () => {
  const mode = (text) => `[...document.querySelectorAll('#lookMode label')].find((l) => l.textContent === ${JSON.stringify(text)})`;
  const motion = (text) => `[...document.querySelectorAll('#lookFields label')].find((l) => l.textContent.trim() === ${JSON.stringify(text)})`;
  const img = `${PREVIEW_ROW('りんご')}.querySelector('img')`;
  // 拡大で切り取る幅 (%) と、枠の大きさ
  const sample = () => page.read(`(() => {
    const i = ${img}; const r = i.getBoundingClientRect();
    const m = getComputedStyle(i).objectViewBox.match(/inset\\(([0-9.]+)%\\)/);
    return { inset: m ? Number(m[1]) : 0, size: r.width + 'x' + r.height };
  })()`);
  const choose = async (text) => {
    await click(await center(img, true), 'right');
    await until(menuItems, 'メニューが開く');
    await click(await center(MENU_ITEM(text)));
  };
  await click(await center(`document.querySelector('#tab-design')`));
  await click(await center(mode('カスタマイズ')));
  await until(() => page.read(`!document.querySelector('#lookFields').hidden`), 'カスタマイズの項目が出る');
  await page.read(`${motion('乱ズーム')}.scrollIntoView({ block: 'center' })`);
  await click(await center(motion('乱ズーム')));
  await until(() => page.read(`${PREVIEW}.contentDocument.body.classList.contains('vo_motion_zoom')`), '乱ズームになる');

  await choose('話している');
  await until(async () => (await sample()).inset > 0, '拡大し始める');
  const samples = [];
  for (let i = 0; i < 20; i++, await sleep(30)) samples.push(await sample());
  assert.equal(new Set(samples.map((x) => x.size)).size, 1, '枠の大きさは変わらない');
  assert.ok(new Set(samples.map((x) => x.inset)).size >= 5, '拡大率が切り替わる');
  // 140%までなので、切り取る幅は片側15%まで
  assert.ok(samples.every((x) => x.inset >= 0 && x.inset <= 15), JSON.stringify(samples));

  await choose('話していない');
  await until(async () => (await sample()).inset === 0, '話し終えたら100%に戻る');

  // ズーム: 話している間は115%のまま (切り取る幅は片側 50 * .15 / 1.15 = 約6.5%)、話し終えたら100%に戻る
  await page.read(`${motion('ズーム')}.scrollIntoView({ block: 'center' })`);
  await click(await center(motion('ズーム')));
  await until(() => page.read(`${PREVIEW}.contentDocument.body.classList.contains('vo_motion_zoomIn')`), 'ズームになる');
  await choose('話している');
  await until(async () => Math.abs((await sample()).inset - 6.52) < 0.05, '115%に拡大する');
  await sleep(500);
  assert.ok(Math.abs((await sample()).inset - 6.52) < 0.05, '話している間は115%のまま');
  await choose('話していない');
  await until(async () => (await sample()).inset === 0, 'ズームも話し終えたら100%に戻る');

  await choose('固定しない');
  await page.read(`${motion('なし')}.scrollIntoView({ block: 'center' })`);
  await click(await center(motion('なし')));
  await until(() => page.read(`${PREVIEW}.contentDocument.body.classList.contains('vo_motion_none')`), '動きをなしに戻す');
  await page.read(`scrollTo(0, 0)`);
  await click(await center(mode('標準')));
  await click(await center(`document.querySelector('#tab-people')`));
});

test('ゆらゆら・もこもこ・波紋は話している間だけ動き、話し終えても余韻の間は話していることにする', { skip }, async () => {
  const mode = (text) => `[...document.querySelectorAll('#lookMode label')].find((l) => l.textContent === ${JSON.stringify(text)})`;
  const motion = (text) => `[...document.querySelectorAll('#lookFields label')].find((l) => l.textContent.trim() === ${JSON.stringify(text)})`;
  const li = PREVIEW_ROW('りんご');
  const img = `${li}.querySelector('img')`;
  const animations = () => page.read(`${img}.getAnimations().map((a) => a.animationName).join()`);
  const puff = () => page.read(`${li}.style.getPropertyValue('--vo-puff-x')`);
  const choose = async (text) => {
    await click(await center(img, true), 'right');
    await until(menuItems, 'メニューが開く');
    await click(await center(MENU_ITEM(text)));
  };
  const pick = async (text, value) => {
    await page.read(`${motion(text)}.scrollIntoView({ block: 'center' })`);
    await click(await center(motion(text)));
    await until(() => page.read(`${PREVIEW}.contentDocument.body.classList.contains('vo_motion_${value}')`), `${text}になる`);
  };
  await click(await center(`document.querySelector('#tab-design')`));
  await click(await center(mode('カスタマイズ')));
  await until(() => page.read(`!document.querySelector('#lookFields').hidden`), 'カスタマイズの項目が出る');

  await pick('ゆらゆら', 'sway');
  await choose('話している');
  await until(async () => (await animations()) === 'vo-sway', '左右に傾き始める');

  await pick('波紋', 'ripple');
  await until(async () => (await animations()) === 'vo-ripple', '波紋が広がり始める');

  await pick('もこもこ', 'puff');
  await until(async () => (await puff()) !== '', '膨らみ始める');
  const samples = [];
  for (let i = 0; i < 20; i++, await sleep(40)) samples.push(Number(await puff()));
  assert.ok(new Set(samples).size >= 5, '大きさが変わり続ける');
  assert.ok(samples.every((x) => x >= 0.95 && x <= 1.17), JSON.stringify(samples));

  // 話し終わりの余韻 (初期値0.3秒): 話していないに切り替えても、しばらくは話していることにする
  const speaking = () => page.read(`${li}.classList.contains('wrapper_speaking')`);
  const start = Date.now();
  await choose('話していない');
  assert.equal(await speaking(), true, '話し終えた直後は、まだ話していることにする');
  await until(async () => !(await speaking()), '余韻が終わる', 2000);
  const held = Date.now() - start;
  assert.ok(held >= 250 && held < 1000, `余韻の長さ ${held}ms`);
  await until(async () => (await puff()) === '', 'もこもこは話し終えたら元の大きさに戻る');

  await choose('固定しない');
  await pick('なし', 'none');
  await page.read(`scrollTo(0, 0)`);
  await click(await center(mode('標準')));
  await click(await center(`document.querySelector('#tab-people')`));
});

test('縁取りの太さと光の大きさを変えられ、ユーザーごとに縁取り・光の色を決められる', { skip }, async () => {
  const mode = (text) => `[...document.querySelectorAll('#lookMode label')].find((l) => l.textContent === ${JSON.stringify(text)})`;
  const li = PREVIEW_ROW('りんご');
  const img = `${li}.querySelector('img')`;
  const style = (property) => page.read(`getComputedStyle(${img}).${property}`);
  const type = async (label, text) => {
    // 切り替えた直後に出る欄もあるので、出るのを待つ
    await until(() => page.read(`!!document.querySelector('[aria-label="${label}"]')?.offsetParent`), `${label}が出る`);
    await click(await center(`document.querySelector('[aria-label="${label}"]')`));
    await key('a', 'KeyA', 65, 2); // Ctrl+A
    await page.send('Input.insertText', { text });
    await key('Tab', 'Tab', 9); // 欄から離れると確定する
  };
  const choose = async (text) => {
    await click(await center(img, true), 'right');
    await until(menuItems, 'メニューが開く');
    await click(await center(MENU_ITEM(text)));
  };
  await click(await center(`document.querySelector('#tab-design')`));
  await click(await center(mode('カスタマイズ')));
  await until(() => page.read(`!document.querySelector('#lookFields').hidden`), 'カスタマイズの項目が出る');
  await choose('話している');

  // 縁取りの太さ
  await type('縁取りの太さの値', '6');
  await until(async () => (await style('boxShadow')).endsWith('0px 0px 0px 6px'), '縁取りが太くなる');
  // 光の大きさ: 大きさ56pxのアイコンの光は5px。2倍で10px
  await click(await center(`[...document.querySelectorAll('#lookFields .switch')].find((l) => l.textContent === '光らせる')`));
  await type('光の大きさの値', '2');
  await until(async () => (await style('filter')).includes(' 10px)'), '光が広がる');

  // ユーザーごとの色。色の選択画面はブラウザのものなので、選んだときと同じように値を入れて知らせる
  await click(await center(img, true));
  await until(() => page.read(`document.querySelector('.editor-head')?.textContent === 'りんご'`), '編集欄が開く');
  const color = `document.querySelector('.editor [aria-label="縁取り・光の色"]')`;
  const code = () => page.read(`${color}.parentElement.querySelector('.code').textContent`);
  assert.equal(await page.read(`${color}.value`), '#3ba53b'); // 決めていなければデザインの色
  assert.equal(await code(), 'デザインの色');
  assert.equal(await page.read(`[...document.querySelectorAll('.editor button')].find((b) => b.textContent === 'デザインの色に戻す').hidden`), true);
  await page.read(`(() => { const input = ${color}; input.value = '#ff8800'; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await until(async () => (await style('boxShadow')).startsWith('rgb(255, 136, 0)'), 'その人だけ色が変わる');
  assert.equal(await code(), '#FF8800');
  assert.match(await page.read(`getComputedStyle(${PREVIEW_ROW('みかん')}.querySelector('img')).filter`), /rgb\(59, 165, 59\)/);
  await click(await center(`[...document.querySelectorAll('.editor button')].find((b) => b.textContent === 'デザインの色に戻す')`));
  await until(async () => (await style('boxShadow')).startsWith('rgb(59, 165, 59)'), 'デザインの色に戻る');
  await until(async () => (await code()) === 'デザインの色', '「デザインの色」と出る');
  assert.equal(await page.read(`${li}.hasAttribute('style')`), false);
  await click(await center(`document.querySelector('.editor [aria-label="閉じる"]')`));

  // 後片付け
  await click(await center(`document.querySelector('#tab-design')`));
  await type('光の大きさの値', '1');
  await click(await center(`[...document.querySelectorAll('#lookFields .switch')].find((l) => l.textContent === '光らせる')`));
  await type('縁取りの太さの値', '2');
  await choose('固定しない');
  await click(await center(mode('標準')));
  await click(await center(`document.querySelector('#tab-people')`));
});

test('名前をアイコンの中や縁に重ねられる', { skip }, async () => {
  const mode = (text) => `[...document.querySelectorAll('#lookMode label')].find((l) => l.textContent === ${JSON.stringify(text)})`;
  const place = (text) => `[...document.querySelectorAll('#lookFields label')].find((l) => l.textContent.trim() === ${JSON.stringify(text)})`;
  // 縁に沿わせると li の文字に名前が2回入るので、名前の要素で探す
  const row = `[...${PREVIEW}.contentDocument.querySelectorAll('li[data-userid]')].find((l) => l.querySelector('.Voice_name__TALd9').textContent === 'りんご')`;
  const choose = async (text) => {
    await page.read(`${place(text)}.scrollIntoView({ block: 'center' })`);
    await click(await center(place(text)));
  };
  await click(await center(`document.querySelector('#tab-design')`));
  await click(await center(mode('カスタマイズ')));
  await until(() => page.read(`!document.querySelector('#lookFields').hidden`), 'カスタマイズの項目が出る');

  // 帯: 名前が画像の枠の中に収まる
  await choose('帯');
  await until(() => page.read(`${PREVIEW}.contentDocument.body.classList.contains('vo_place_inside')`), '帯になる');
  assert.ok(await page.read(`(() => {
    const img = ${row}.querySelector('img').getBoundingClientRect();
    const name = ${row}.querySelector('.Voice_name__TALd9').getBoundingClientRect();
    return name.left >= img.left && name.right <= img.right && name.top >= img.top && name.bottom <= img.bottom;
  })()`), '名前が画像の中にある');
  // 長い名前は字を小さくして、「…」で切らずに収める
  const long = `[...${PREVIEW}.contentDocument.querySelectorAll('.Voice_name__TALd9')].find((n) => n.textContent === '配信者のサブPC')`;
  await until(() => page.read(`${long}.scrollWidth <= ${long}.clientWidth`), '長い名前が収まる');
  assert.ok(await page.read(`parseFloat(getComputedStyle(${long}).fontSize) < parseFloat(getComputedStyle(${row}.querySelector('.Voice_name__TALd9')).fontSize)`), '長い名前だけ字が小さい');

  // 円弧: 名前を SVG の弧に沿わせ、元の名前は隠す
  await choose('円弧');
  await until(() => page.read(`${row}.querySelector('.vo_name_ring g')?.textContent === 'りんご'`), '縁に沿った名前が出る');
  assert.equal(await page.read(`getComputedStyle(${row}.querySelector('.Voice_user__8fGwX')).display`), 'none');
  assert.equal(await page.read(`[...document.querySelectorAll('.fields > *')].some((e) => e.textContent === '位置（上下）' && e.offsetParent)`), false, '位置の項目は使えないので隠す');

  await choose('横');
  await until(() => page.read(`!${row}.querySelector('.vo_name_ring')`), '横に戻す');
  assert.equal(await page.read(`[...${PREVIEW}.contentDocument.querySelectorAll('.Voice_user__8fGwX')].some((u) => u.hasAttribute('style'))`), false, '横では style 属性を残さない');
  await page.read(`scrollTo(0, 0)`);
  await click(await center(mode('標準')));
  await click(await center(`document.querySelector('#tab-people')`));
});

test('話していない人を半透明にでき、表示する人を「最新の発話者のみ」にすると最後に話し始めた1人だけを出す', { skip }, async () => {
  const mode = (text) => `[...document.querySelectorAll('#lookMode label')].find((l) => l.textContent === ${JSON.stringify(text)})`;
  const silent = (text) => `[...document.querySelectorAll('#lookFields label')].find((l) => l.textContent.trim() === ${JSON.stringify(text)})`;
  const names = () => page.read(`[...${PREVIEW}.contentDocument.querySelectorAll('li[data-userid]:not(.vo_leaving) .Voice_name__TALd9')].map((n) => n.textContent)`);
  const shows = (expected, message) => until(async () => JSON.stringify(await names()) === JSON.stringify(expected), message);
  const choose = async (name, text) => {
    await click(await center(CARD(name)), 'right');
    await until(menuItems, 'メニューが開く');
    await click(await center(MENU_ITEM(text)));
  };
  const everyone = await cards();
  for (const name of everyone) await choose(name, '話していない');

  await click(await center(`document.querySelector('#tab-design')`));
  await click(await center(mode('カスタマイズ')));
  await until(() => page.read(`!document.querySelector('#lookFields').hidden`), 'カスタマイズの項目が出る');
  // 半透明: 話していない人は、名前も含めて半透明になる
  await page.read(`${silent('半透明')}.scrollIntoView({ block: 'center' })`);
  await click(await center(silent('半透明')));
  await until(async () => (await page.read(`getComputedStyle(${PREVIEW_ROW('りんご')}).opacity`)) === '0.4', '半透明になる');
  await page.read(`${silent('最新の発話者のみ')}.scrollIntoView({ block: 'center' })`);
  await click(await center(silent('最新の発話者のみ')));
  await until(() => page.read(`${PREVIEW}.contentDocument.querySelectorAll('li[data-userid]:not(.vo_leaving)').length === 0`), '最新の発話者のみになる');
  await until(async () => !(await page.read(`${silent('半透明')}.checkVisibility()`)), '話していない人の行は隠れる');
  await page.read(`scrollTo(0, 0)`);
  await click(await center(`document.querySelector('#tab-people')`));

  await shows([], '誰も話していなければ何も出ない');
  await choose('りんご', '話している');
  await shows(['りんご'], 'りんごが話す');
  await choose('みかん', '話している');
  await shows(['みかん'], 'みかんが割り込むと、みかんだけになる');
  await choose('みかん', '話していない');
  await shows(['りんご'], 'みかんが話し終えると、まだ話しているりんごに戻る');
  await choose('りんご', '話していない');
  await shows([], 'りんごも話し終えると何も出ない');

  for (const name of everyone) await choose(name, '固定しない');
  await click(await center(`document.querySelector('#tab-design')`));
  await page.read(`${silent('全員')}.scrollIntoView({ block: 'center' })`);
  await click(await center(silent('全員')));
  await until(() => page.read(`${silent('そのまま')}.checkVisibility()`), '話していない人の行が出る');
  await click(await center(silent('そのまま')));
  await until(() => page.read(`${PREVIEW}.contentDocument.body.classList.contains('vo_silent_show')`), 'そのままに戻す');
  await page.read(`scrollTo(0, 0)`);
  await click(await center(mode('標準')));
  await click(await center(`document.querySelector('#tab-people')`));
});

test('通話にいない人をユーザーIDで追加して設定でき、一覧から外せる', { skip }, async () => {
  const NOT_IN_CALL = (name) => `[...document.querySelectorAll('#notInCall > .card')].find((c) => c.querySelector('.name').textContent === ${JSON.stringify(name)})`;
  const error = () => page.read(`document.querySelector('#addPersonError').textContent`);
  await page.read(`document.querySelector('#addPersonOpen').scrollIntoView({ block: 'center' })`);
  await click(await center(`document.querySelector('#addPersonOpen')`));
  await until(() => page.read(`document.activeElement === document.querySelector('#addPersonId')`), '追加の欄が開く');
  await page.send('Input.insertText', { text: '12ab' });
  await click(await center(`document.querySelector('#addPersonForm .primary')`));
  assert.equal(await error(), 'ユーザーIDは数字のみで入力してください。');

  await click(await center(`document.querySelector('#addPersonId')`));
  await key('a', 'KeyA', 65, 2); // Ctrl+A
  await page.send('Input.insertText', { text: '123456789012345678' });
  await click(await center(`document.querySelector('#addPersonName')`));
  await page.send('Input.insertText', { text: 'ぶどう' });
  await click(await center(`document.querySelector('#addPersonForm .primary')`));
  await until(() => page.read(`Boolean(${NOT_IN_CALL('ぶどう')})`), '設定済みのユーザーに出る');
  await until(() => page.read(`document.querySelector('#notInCall .editor .editor-title')?.textContent.includes('ぶどう')`), '編集欄が開く');
  assert.equal(await error(), '');
  assert.equal(await page.read(`document.querySelector('#addPersonForm').hidden`), true);
  // 編集欄を開くと滑らかにスクロールするので、止まってからカードを押す
  let last = null;
  await until(async () => {
    const y = await page.read('scrollY');
    const settled = y === last;
    last = y;
    await sleep(100);
    return settled;
  }, 'スクロールが止まる');

  await click(await center(NOT_IN_CALL('ぶどう')), 'right');
  await until(menuItems, 'メニューが開く');
  await click(await center(MENU_ITEM('一覧から外す')));
  await until(() => page.read(`!${NOT_IN_CALL('ぶどう')}`), '一覧から外れる');
  assert.match(page.dialogs.at(-1), /ぶどうの設定を消して、一覧から外しますか？/);
  await page.read(`scrollTo(0, 0)`);
});

test('名前のフォントを、PCのフォントから見本を見ながら選べる', { skip }, async () => {
  const mode = (text) => `[...document.querySelectorAll('#lookMode label')].find((l) => l.textContent === ${JSON.stringify(text)})`;
  const OPTION = (name) => `[...document.querySelectorAll('.font-option')].find((o) => o.querySelector('.font-name').textContent === ${JSON.stringify(name)})`;
  const shown = () => page.read(`[...document.querySelectorAll('.font-option:not([hidden]) .font-name')].map((n) => n.textContent)`);
  const nameFont = () => page.read(`${PREVIEW}.contentWindow.getComputedStyle(${PREVIEW}.contentDocument.querySelector('.Voice_name__TALd9')).fontFamily`);
  await click(await center(`document.querySelector('#tab-design')`));
  await click(await center(mode('カスタマイズ')));
  await until(() => page.read(`!document.querySelector('#lookFields').hidden`), 'カスタマイズの項目が出る');
  await until(async () => (await nameFont()) === '"gg sans"', '標準は gg sans');
  await page.read(`document.querySelector('.font-button').scrollIntoView({ block: 'start' })`);
  assert.equal(await page.read(`document.querySelector('.font-current').textContent`), '標準（gg sans）');
  await click(await center(`document.querySelector('.font-button')`));
  await until(async () => (await shown()).length > 1, 'フォントの一覧が出る');
  // このPCで使えないフォントは出さない。見本はそのフォントで描く
  const usable = JSON.stringify(['標準（gg sans）', 'Arial', 'Courier New', 'Times New Roman', 'メイリオ']);
  await until(async () => JSON.stringify(await shown()) === usable, '使えないフォントが隠れる');
  assert.match(await page.read(`getComputedStyle(${OPTION('Courier New')}).fontFamily`), /^"Courier New"/);
  assert.equal(await page.read(`document.activeElement.type`), 'search');
  await page.send('Input.insertText', { text: 'cour' });
  await until(async () => JSON.stringify(await shown()) === '["Courier New"]', '絞り込める');
  await click(await center(OPTION('Courier New')));
  await until(async () => (await nameFont()) === '"Courier New", "gg sans"', 'プレビューの名前がそのフォントになる');
  assert.equal(await page.read(`document.querySelector('.font-panel').hidden`), true);
  assert.equal(await page.read(`document.querySelector('.font-current').textContent`), 'Courier New');

  await click(await center(`document.querySelector('.font-button')`));
  assert.equal(await page.read(`${OPTION('Courier New')}.ariaSelected`), 'true');
  await key('Escape', 'Escape', 27);
  assert.equal(await page.read(`document.querySelector('.font-panel').hidden`), true);
  await click(await center(`document.querySelector('.font-button')`));
  // 開き直すと、絞り込みが解けて全部出る
  assert.equal(await page.read(`document.querySelector('.font-panel input').value`), '');
  assert.equal((await shown()).length, 5);
  await click(await center(OPTION('標準（gg sans）')));
  await until(async () => (await nameFont()) === '"gg sans"', '標準に戻る');
  await page.read(`scrollTo(0, 0)`);
  await click(await center(mode('標準')));
  await click(await center(`document.querySelector('#tab-people')`));
});

test('画像のファイルを枠にドロップして登録できる', { skip }, async () => {
  const SLOT = `document.querySelector('.editor .slot label')`;
  await page.read(`scrollTo(0, 0)`);
  await click(await center(`${CARD('りんご')}.querySelector('.open')`));
  await until(() => page.read(`Boolean(${SLOT})`), '編集欄が開く');
  await page.read(`${SLOT}.scrollIntoView({ block: 'center' })`);
  const [x, y] = await center(SLOT);
  const data = { items: [], files: [path.resolve('public/tray.png')], dragOperationsMask: 1 };
  const hints = `[...document.querySelectorAll('.editor .slot .drop-hint')].map((hint) => getComputedStyle(hint).display)`;
  assert.deepEqual(await page.read(hints), ['none', 'none', 'none'], 'ドラッグしていないときは目立たせない');
  // 枠の外にファイルを持ってきた時点で、落とせる枠がすべて目立つ
  for (const type of ['dragEnter', 'dragOver']) await page.send('Input.dispatchDragEvent', { type, x, y: y - 120, data });
  assert.deepEqual(await page.read(hints), ['grid', 'grid', 'grid'], 'ドラッグ中は落とせる枠をすべて目立たせる');
  assert.equal(await page.read(`${SLOT}.classList.contains('dropping')`), false);
  // 本物のドラッグでは dragover がカーソルの位置で続けて届く。1回だけでは枠に印が付かなかったので、2回送る
  for (let i = 0; i < 2; i++) await page.send('Input.dispatchDragEvent', { type: 'dragOver', x, y, data });
  assert.equal(await page.read(`${SLOT}.classList.contains('dropping')`), true, '重ねている枠を塗りつぶす');
  await page.send('Input.dispatchDragEvent', { type: 'drop', x, y, data });
  await until(() => page.read(`Boolean(${SLOT}.querySelector('img[src^="/images/"]'))`), '画像が登録される');
  assert.equal(await page.read(`${SLOT}.classList.contains('dropping')`), false);
  assert.deepEqual(await page.read(hints), ['none', 'none', 'none'], 'ドロップしたら元に戻す');
  assert.equal(await page.read(`location.pathname`), '/settings');

  await click(await center(`document.querySelector('.editor .slot .remove')`));
  await until(() => page.read(`!${SLOT}.querySelector('img')`), '画像を消す');
  await click(await center(`document.querySelector('.editor [aria-label="閉じる"]')`));
  await page.read(`scrollTo(0, 0)`);
});

test('設定を書き出し、選んだ項目だけ読み込める', { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-overlay-e2e-transfer-'));
  await page.read(`scrollTo(0, 0)`);
  await click(await center(`document.querySelector('#tab-other')`));
  await page.read(`document.querySelector('#exportSettings').scrollIntoView({ block: 'center' })`);

  await page.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir });
  await click(await center(`document.querySelector('#exportSettings')`));
  const name = await until(() => fs.readdirSync(dir).find((file) => /^voice-overlay-settings-\d{8}\.json$/.test(file)), '書き出したファイル');
  const file = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
  assert.equal(file.format, 'voice-overlay-settings');
  assert.ok(file.people && file.look);

  // デザインと表示するサーバーを変えたファイルを読み込む。ユーザーごとの設定は選ばない
  const changed = path.join(dir, 'changed.json');
  fs.writeFileSync(changed, JSON.stringify({ ...file, look: { ...file.look, enabled: true, size: 123 }, showAllServers: !file.showAllServers, people: {} }));
  await page.send('Page.setInterceptFileChooserDialog', { enabled: true });
  const chosen = new Promise((resolve) => page.events.set('Page.fileChooserOpened', resolve));
  await click(await center(`document.querySelector('#importSettings')`));
  const { backendNodeId } = await chosen;
  await page.send('DOM.setFileInputFiles', { files: [changed], backendNodeId });
  await until(() => page.read(`document.querySelector('#importDialog').open`), '読み込む項目の確認');
  const labels = `[...document.querySelectorAll('#importParts label')]`;
  assert.deepEqual(await page.read(`${labels}.map((l) => l.textContent)`), [file.presets.length ? `デザインと保存したプリセット（${file.presets.length}個）` : 'デザイン', '表示するサーバー'], '中身のない項目は出さない');
  await click(await center(`${labels}[1].querySelector('input')`));
  await click(await center(`document.querySelector('#importConfirm')`));
  await until(() => page.read(`!document.querySelector('#importDialog').open`), '確認を閉じる');
  assert.equal(await page.read(`document.querySelector('#transferResult').textContent`), '読み込みました。');
  const after = await page.read(`fetch('/api/export').then((r) => r.json())`);
  assert.deepEqual([after.look.size, after.showAllServers], [123, file.showAllServers], '選んだ項目だけが変わる');

  // ほかのファイルは読み込まない
  const other = path.join(dir, 'other.json');
  fs.writeFileSync(other, '{"hello":1}');
  const chosenAgain = new Promise((resolve) => page.events.set('Page.fileChooserOpened', resolve));
  await click(await center(`document.querySelector('#importSettings')`));
  await page.send('DOM.setFileInputFiles', { files: [other], backendNodeId: (await chosenAgain).backendNodeId });
  await until(() => page.read(`document.querySelector('#transferResult').textContent === 'このアプリで書き出したファイルではありません。'`), '読み込めない理由');
  assert.equal(await page.read(`document.querySelector('#importDialog').open`), false);

  await page.send('Page.setInterceptFileChooserDialog', { enabled: false });
  await page.read(`scrollTo(0, 0)`);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('ページで例外が起きていない', { skip }, () => {
  assert.deepEqual(page.errors, []);
});
