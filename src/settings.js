import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_PORT } from './config.js';

const DEFAULTS = {
  port: DEFAULT_PORT,
  clientId: '', // 空なら配布元のアプリを使う
  showAllServers: false, // 初期状態では、許可したサーバーだけを映す
  allowedServers: [], // サーバー ID
  hiddenUsers: {}, // ユーザー ID -> 名前 (通話にいないときも設定画面に出すため)
};

const isId = (value) => typeof value === 'string' && /^\d{15,22}$/.test(value);

// 設定画面から変えられる項目と、受け付ける値
const VALIDATORS = {
  clientId: (v) => v === '' || isId(v),
  showAllServers: (v) => typeof v === 'boolean',
  allowedServers: (v) => Array.isArray(v) && v.every((id) => id === 'dm' || isId(id)),
  hiddenUsers: (v) =>
    v !== null && typeof v === 'object' && !Array.isArray(v)
    && Object.entries(v).every(([id, name]) => isId(id) && typeof name === 'string'),
};

export class Settings {
  constructor(dataDir) {
    this.file = path.join(dataDir, 'settings.json');
    const saved = fs.existsSync(this.file) ? JSON.parse(fs.readFileSync(this.file, 'utf8')) : {};
    this.values = { ...DEFAULTS, ...saved };
  }

  /** 受け付けられない項目があれば、何も変えずに false を返す */
  update(patch) {
    if (patch === null || typeof patch !== 'object') return false;
    if (!Object.entries(patch).every(([key, value]) => Object.hasOwn(VALIDATORS, key) && VALIDATORS[key](value))) return false;
    this.values = { ...this.values, ...patch };
    fs.writeFileSync(this.file, JSON.stringify(this.values, null, 2));
    return true;
  }
}
