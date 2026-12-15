import fs from 'node:fs';
import path from 'node:path';
import sea from 'node:sea';

export const isPackaged = sea.isSea();

/** public/ の中のファイルを読む。配布版では exe に埋め込んだものを使う */
/** encoding が null なら Buffer のまま返す */
export function readAsset(name, encoding = 'utf8') {
  const data = isPackaged
    ? Buffer.from(sea.getRawAsset(name))
    : fs.readFileSync(path.join(import.meta.dirname, '../public', name));
  return encoding ? data.toString(encoding) : data;
}
