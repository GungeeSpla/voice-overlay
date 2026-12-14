import fs from 'node:fs';
import path from 'node:path';
import sea from 'node:sea';

export const isPackaged = sea.isSea();

/** public/ の中のファイルを読む。配布版では exe に埋め込んだものを使う */
export function readAsset(name) {
  if (isPackaged) return sea.getAsset(name, 'utf8');
  return fs.readFileSync(path.join(import.meta.dirname, '../public', name), 'utf8');
}
