// 人ごとの画像の保存。名前は中身から決めるので、同じ画像は1つにまとまる
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const TYPES = {
  png: { mime: 'image/png', matches: (data) => data.toString('latin1', 0, 8) === '\x89PNG\r\n\x1a\n' },
  jpg: { mime: 'image/jpeg', matches: (data) => data.toString('latin1', 0, 3) === '\xff\xd8\xff' },
  gif: { mime: 'image/gif', matches: (data) => data.toString('latin1', 0, 4) === 'GIF8' },
  webp: {
    mime: 'image/webp',
    matches: (data) => data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP',
  },
};

export const isImageName = (value) => typeof value === 'string' && /^[0-9a-f]{64}\.(png|jpg|gif|webp)$/.test(value);

export class Images {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
  }

  /** 保存した名前を返す。対応していない形式なら null */
  save(data) {
    const type = Object.keys(TYPES).find((key) => TYPES[key].matches(data));
    if (!type) return null;
    const name = `${crypto.createHash('sha256').update(data).digest('hex')}.${type}`;
    fs.writeFileSync(path.join(this.dir, name), data);
    return name;
  }

  /** { data, mime } を返す。なければ null */
  read(name) {
    const file = path.join(this.dir, name);
    if (!isImageName(name) || !fs.existsSync(file)) return null;
    return { data: fs.readFileSync(file), mime: TYPES[name.split('.')[1]].mime };
  }

  has(name) {
    return isImageName(name) && fs.existsSync(path.join(this.dir, name));
  }

  /** 使わなくなった画像を消す */
  clean(usedNames) {
    for (const name of fs.readdirSync(this.dir)) {
      if (isImageName(name) && !usedNames.has(name)) fs.unlinkSync(path.join(this.dir, name));
    }
  }
}
