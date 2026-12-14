// StreamKit と同じ gg sans で表示するための仕組み。
// Discord のフォントなので配布物には入れず、使う人の PC で StreamKit から取得して手元に保存する
import fs from 'node:fs';
import path from 'node:path';

const ORIGIN = 'https://streamkit.discord.com';

export class Fonts {
  #urls = null;

  constructor({ dir, fetch = globalThis.fetch }) {
    this.dir = dir;
    this.fetch = fetch;
  }

  /** name は "600-normal" の形 */
  async read(name) {
    const file = path.join(this.dir, `${name}.woff2`);
    if (fs.existsSync(file)) return fs.readFileSync(file);
    this.#urls ??= this.#findUrls().catch((error) => {
      this.#urls = null; // 次に求められたときに、また試す
      throw error;
    });
    const url = (await this.#urls).get(name);
    if (!url) throw new Error(`StreamKit に gg sans ${name} がありません`);
    const data = Buffer.from(await (await this.#get(url)).arrayBuffer());
    if (data.toString('latin1', 0, 4) !== 'wOF2') throw new Error(`${url} がフォントではありません`);
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(file, data);
    return data;
  }

  // ファイル名は StreamKit の更新で変わるので、ページからたどる
  async #findUrls() {
    const page = await (await this.#get('/overlay')).text();
    const css = page.match(/href="(\/static\/css\/[^"]+\.css)"/)?.[1];
    if (!css) throw new Error('StreamKit の CSS が見つかりません');
    const text = await (await this.#get(css)).text();
    const urls = new Map();
    for (const [rule] of text.matchAll(/@font-face\{[^}]*\}/g)) {
      const value = (key) => rule.match(new RegExp(`${key}:([^;}]+)`))?.[1];
      const url = rule.match(/url\((\/static\/media\/[^)]+\.woff2)\)/)?.[1];
      if (value('font-family') === 'gg sans' && url) urls.set(`${value('font-weight')}-${value('font-style')}`, url);
    }
    return urls;
  }

  async #get(url) {
    const response = await this.fetch(ORIGIN + url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    return response;
  }
}
