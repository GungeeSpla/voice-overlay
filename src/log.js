// 配布版は画面を持たないので、記録はファイルにも残す
import fs from 'node:fs';

let filePath = null;

export function openLog(file) {
  fs.writeFileSync(file, '');
  filePath = file;
}

export function log(message) {
  console.log(message);
  if (filePath) fs.appendFileSync(filePath, `${new Date().toLocaleString('ja-JP')} ${message}\n`);
}
