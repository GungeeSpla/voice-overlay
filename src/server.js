// OBS に見せるページと設定画面。このPCの中からだけ開ける
import http from 'node:http';
import { readAsset } from './assets.js';

const PAGES = { '/': 'index.html', '/settings': 'settings.html' };

/**
 * streams: パス -> 送る内容を返す関数 (SSE)
 * actions: パス -> 受け取った JSON を処理する関数 (POST)。false を返すと 400
 */
export function createServer({ streams, actions }) {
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
      if (!Object.hasOwn(actions, req.url)) return res.writeHead(404).end();
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 1e6) return res.writeHead(413).end();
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

    if (req.url === '/ping') {
      res.writeHead(200, { 'Content-Type': 'text/plain' }).end('voice-overlay');
    } else if (clients.has(req.url)) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
      const text = message(req.url);
      res.write(`retry: 2000\n${text}`);
      const group = clients.get(req.url);
      group.set(res, text);
      res.on('close', () => group.delete(res));
    } else if (Object.hasOwn(PAGES, req.url)) {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Frame-Options': 'SAMEORIGIN',
      });
      res.end(readAsset(PAGES[req.url]));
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
