// StreamKit の通話オーバーレイと、起動中の voice-overlay を同じ通話で並べ、表示が一致するか比べる。
//   node tools/dev/compare.js "https://streamkit.discord.com/overlay/voice/<サーバー>/<チャンネル>"
// その通話に入っていて、voice-overlay がその通話を映していること。差は [StreamKit, voice-overlay] の順に出す。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const LOCAL = process.env.VOICE_OVERLAY_URL || 'http://localhost:4780/';
const target = new URL(process.argv[2]);

// StreamKit の URL は ? がないと保存済みの設定を読みに行くので、初期値のときも何か付ける
// 「映さない人」の行は、StreamKit では隠れて残り、voice-overlay では行ごとない。nth-child などの順番に頼る CSS は、そこで差が出る
const CASES = [
  ['初期の見た目', 'limit_speaking=false', ''],
  ['文字と背景の指定', 'text_color=%23ffcc00&text_size=20&text_outline_color=%23ff0000&text_outline_size=1&text_shadow_color=%230000ff&text_shadow_size=4&bg_color=%23336699&bg_opacity=0.5&bg_shadow_color=%2300ff00&bg_shadow_size=6', ''],
  ['小さいアイコン', 'small_avatars=true&streamer_avatar_first=true', ''],
  ['名前なし', 'hide_names=true', ''],
  ['カスタム CSS', 'limit_speaking=false', `
    body { background-color: rgba(0, 0, 0, 0); margin: 0 auto; overflow: hidden; }
    #root > div > ul > li > div > span { opacity: .8; }
    [class*="Voice_voiceStates"] { display: flex; flex-wrap: wrap; }
    .voice-state, .voice_state { height: auto; width: 120px; text-align: center; }
    img[class*="Voice_avatar_"] { float: none; border-radius: 12px; filter: brightness(70%); }
    img[class*="Voice_avatarSpeaking"] { filter: none; border-color: rgb(255, 0, 128) !important; }
    li.self_mute .voice_username span { text-decoration: line-through; }
    li.is_widget_owner span { color: rgb(255, 200, 0) !important; }
    span[class*="Voice_name"] { font-weight: 800; font-style: italic; background: none !important; }`],
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class Page {
  static async open(port, url) {
    const info = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    const page = new Page();
    page.ws = new WebSocket(info.webSocketDebuggerUrl);
    await new Promise((resolve) => { page.ws.onopen = resolve; });
    page.waiting = new Map();
    page.ws.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      page.waiting.get(message.id)?.(message.result);
      page.waiting.delete(message.id);
    };
    await page.send('Emulation.setDeviceMetricsOverride', { width: 500, height: 900, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.navigate', { url });
    return page;
  }

  send(method, params = {}) {
    const id = (this.lastId = (this.lastId ?? 0) + 1);
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(fn, ...args) {
    const expression = `(${fn})(...${JSON.stringify(args)})`;
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description);
    return result.value;
  }
}

// 以下の2つはページの中で動く
function addCss(css) {
  document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
}

async function capture(hidden) {
  await document.fonts.ready;
  const isHidden = (element) => hidden.includes(element.closest('li')?.dataset.userid);
  const root = document.getElementById('root').cloneNode(true);
  for (const li of root.querySelectorAll('li')) if (isHidden(li)) li.remove();
  const elements = [document.documentElement, document.body, document.getElementById('root'), ...document.querySelectorAll('#root *')]
    .filter((element) => !isHidden(element));
  return {
    html: root.outerHTML,
    outside: [...document.body.children].map((e) => e.tagName).filter((tag) => !['SCRIPT', 'IFRAME'].includes(tag)).join(),
    loaded: [...document.images].every((image) => image.complete) && elements.length > 5,
    fonts: [...document.fonts].filter((font) => font.status === 'loaded').map((f) => `${f.family.replaceAll('"', '')} ${f.weight} ${f.style}`).sort().join(),
    elements: elements.map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        tag: `${element.tagName}.${element.className}`,
        rect: [x, y, width, height].join(),
        style: Object.fromEntries([...style].filter((key) => !key.startsWith('--')).map((key) => [key, style.getPropertyValue(key)])),
      };
    }),
  };
}

function compare(a, b) {
  const differences = [];
  const check = (label, x, y) => { if (x !== y) differences.push(`${label}: ${JSON.stringify([x, y])}`); };
  check('HTML', a.html, b.html);
  check('#root の外の要素', a.outside, b.outside);
  check('読み込んだフォント', a.fonts, b.fonts);
  check('要素の数', a.elements.length, b.elements.length);
  a.elements.forEach((element, i) => {
    const other = b.elements[i];
    if (!other) return;
    check(`${element.tag} の位置と大きさ`, element.rect, other.rect);
    for (const key of Object.keys(element.style)) check(`${element.tag} の ${key}`, element.style[key], other.style[key]);
  });
  return differences;
}

async function hiddenUsers() {
  const response = await fetch(new URL('/settings/events', LOCAL));
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = '';
  while (!/^data: .*\n/m.test(text)) text += (await reader.read()).value;
  await reader.cancel();
  return JSON.parse(text.match(/^data: (.*)$/m)[1]).people.filter((p) => p.hidden).map((p) => p.id);
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-overlay-compare-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
  '--disable-features=LocalNetworkAccessChecks', 'about:blank',
], { stdio: 'ignore' });
let failed = false;
try {
  const portFile = path.join(profile, 'DevToolsActivePort');
  while (!fs.existsSync(portFile)) await sleep(200);
  const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
  const hidden = await hiddenUsers();
  const hideCss = hidden.map((id) => `li[data-userid="${id}"]`).join() || 'x';

  for (const [label, query, css] of CASES) {
    const pages = await Promise.all([
      Page.open(port, `${target.origin}${target.pathname}?${query}`),
      Page.open(port, `${LOCAL}?${query}`),
    ]);
    await sleep(3000);
    for (const page of pages) await page.evaluate(addCss, `${hideCss} { display: none !important; }\n${css}`);
    await sleep(500);
    // 発話や入退室の瞬間がずれると一致しないので、そろうまで撮り直す
    let best = null;
    for (let i = 0; i < 40 && best?.length !== 0; i++) {
      const [a, b] = await Promise.all(pages.map((page) => page.evaluate(capture, hidden)));
      if (!a.loaded || !b.loaded) { await sleep(500); continue; }
      const differences = compare(a, b);
      const [x, y] = await Promise.all(pages.map((page) => page.send('Page.captureScreenshot')));
      if (x.data !== y.data) differences.push('画像が違う');
      if (!best || differences.length < best.length) best = differences;
      await sleep(250);
    }
    if (process.env.SHOTS) {
      for (const [i, page] of pages.entries()) {
        const { data } = await page.send('Page.captureScreenshot');
        fs.writeFileSync(path.join(process.env.SHOTS, `${label}-${i ? 'voice-overlay' : 'StreamKit'}.png`), Buffer.from(data, 'base64'));
      }
    }
    for (const page of pages) await page.send('Page.close');
    failed ||= best?.length !== 0;
    console.log(`${best?.length === 0 ? '一致' : '不一致'}: ${label}`);
    for (const difference of best?.slice(0, 15) ?? ['読み込めない']) console.log(`  ${difference.slice(0, 600)}`);
  }
} finally {
  chrome.kill();
}
process.exit(failed ? 1 : 0);
