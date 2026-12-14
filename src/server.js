// OBS に見せるページと、参加者の変化を送る SSE。このPCの中からだけ開ける
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PAGE = path.join(import.meta.dirname, '../public/index.html');

export function createServer(getMembers) {
  const clients = new Set();
  const message = () => `data: ${JSON.stringify(getMembers())}\n\n`;

  const server = http.createServer((req, res) => {
    // 外部サイトが自分のドメインをこのPCに向けて読みに来るのを防ぐ
    const host = (req.headers.host ?? '').replace(/:\d+$/, '');
    if (host !== 'localhost' && host !== '127.0.0.1') {
      res.writeHead(403).end();
    } else if (req.url === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
      res.write(`retry: 2000\n${message()}`);
      clients.add(res);
      res.on('close', () => clients.delete(res));
    } else if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(fs.readFileSync(PAGE));
    } else {
      res.writeHead(404).end();
    }
  });

  return {
    server,
    broadcast() {
      const text = message();
      for (const res of clients) res.write(text);
    },
  };
}
