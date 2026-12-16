// OBS に見せるページと設定画面。このPCの中からだけ開ける
import http from 'node:http';
import { readAsset } from './assets.js';
import { log } from './log.js';

const MAX_BODY = 20 * 1024 * 1024; // 画像の大きさの上限
const MAX_IMPORT = 200 * 1024 * 1024; // 読み込む設定のファイルの上限。画像を中に含むので大きい
const HTML = 'text/html; charset=utf-8';
const PAGES = {
  '/': ['index.html', HTML],
  '/overlay.js': ['overlay.js', 'text/javascript; charset=utf-8'],
  '/settings': ['settings.html', HTML],
  '/settings.js': ['settings.js', 'text/javascript; charset=utf-8'],
  '/icons.js': ['icons.js', 'text/javascript; charset=utf-8'],
  '/icon.png': ['tray.png', 'image/png'], // 設定画面のタブと見出しのアイコン
};

/**
 * streams: パス -> 送る内容を返す関数 (SSE)
 * actions: パス -> 受け取った JSON を処理する関数 (POST)。false を返すと 400
 * reads: パス -> 返す JSON を作る関数 (GET)
 * readFont: フォントの名前を受け取って中身を返す関数
 * readImage, saveImage: 人ごとの画像の読み書き (images.js)
 */
export function createServer({ streams, actions, reads = {}, readFont, readImage, saveImage }) {
  // パス -> (開いている画面 -> 最後に送った内容)
  const clients = new Map(Object.keys(streams).map((url) => [url, new Map()]));
  const message = (url) => `data: ${JSON.stringify(streams[url]())}\n\n`;

  const server = http.createServer(async (req, res) => {
    // 外部サイトが自分のドメインをこのPCに向けて読みに来るのを防ぐ
    const { host = '', origin } = req.headers;
    if (!/^(localhost|127\.0\.0\.1):\d+$/.test(host)) return res.writeHead(403).end();

    if (req.method === 'POST') {
      // 外部サイトのページから設定を変えられるのを防ぐ
      if (origin !== `http://${host}`) return res.writeHead(403).end();
      if (req.url !== '/api/image' && !Object.hasOwn(actions, req.url)) return res.writeHead(404).end();
      const chunks = [];
      const limit = req.url === '/api/import' ? MAX_IMPORT : MAX_BODY;
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > limit) return res.writeHead(413, { Connection: 'close' }).end();
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks);
      if (req.url === '/api/image') {
        const name = saveImage(body);
        if (!name) return res.writeHead(400).end();
        return res.writeHead(200, { 'Content-Type': 'text/plain' }).end(name);
      }
      let input;
      try {
        input = JSON.parse(body);
      } catch {
        return res.writeHead(400).end();
      }
      const accepted = await actions[req.url](input);
      return res.writeHead(accepted === false ? 400 : 204).end();
    }

    const pathname = req.url.split('?')[0]; // ? 以降は overlay.js が読む
    const font = pathname.match(/^\/fonts\/([4-8]00-(?:normal|italic))\.woff2$/)?.[1];
    if (req.url === '/ping') {
      res.writeHead(200, { 'Content-Type': 'text/plain' }).end('voice-overlay');
    } else if (Object.hasOwn(reads, req.url)) {
      try {
        const data = await reads[req.url]();
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(data));
      } catch (error) {
        log(`${req.url} を返せません: ${error.message}`);
        res.writeHead(500).end();
      }
    } else if (clients.has(req.url)) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
      const text = message(req.url);
      res.write(`retry: 2000\n${text}`);
      const group = clients.get(req.url);
      group.set(res, text);
      res.on('close', () => group.delete(res));
    } else if (Object.hasOwn(PAGES, pathname)) {
      const [file, type] = PAGES[pathname];
      res.writeHead(200, {
        'Content-Type': type,
        'Cache-Control': 'no-store',
        'X-Frame-Options': 'SAMEORIGIN',
      });
      res.end(readAsset(file, type.startsWith('image/') ? null : 'utf8'));
    } else if (pathname.startsWith('/images/')) {
      const image = readImage(pathname.slice('/images/'.length));
      if (!image) return res.writeHead(404).end();
      res.writeHead(200, {
        'Content-Type': image.mime,
        'Cache-Control': 'public, max-age=31536000, immutable', // 中身が変われば名前も変わる
        'X-Content-Type-Options': 'nosniff',
      }).end(image.data);
    } else if (font) {
      try {
        const data = await readFont(font);
        res.writeHead(200, { 'Content-Type': 'font/woff2', 'Cache-Control': 'no-cache' }).end(data);
      } catch (error) {
        // 取得できなくても、ブラウザにあるフォントで表示は続く
        log(`フォントを取得できません: ${error.message}`);
        res.writeHead(502).end();
      }
    } else {
      res.writeHead(404).end();
    }
  });

  return {
    server,
    broadcast() {
      for (const [url, group] of clients) {
        if (!group.size) continue;
        const text = message(url);
        for (const [res, lastText] of group) {
          if (text === lastText) continue;
          group.set(res, text);
          res.write(text);
        }
      }
    },
  };
}
