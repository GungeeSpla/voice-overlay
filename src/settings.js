import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_PORT } from './config.js';
import { isImageName } from './images.js';
import { DEFAULT_LOOK, LOOK_VALIDATORS, migrateLook } from './look.js';

const DEFAULTS = {
  port: DEFAULT_PORT,
  clientId: '', // 空なら配布元のアプリを使う
  showAllServers: true, // false なら allowedServers だけを表示する
  allowedServers: [], // サーバー ID
  people: {}, // ユーザー ID -> { label, hidden, name, idle, speaking, muted }。初期状態のままの人は持たない
  order: [], // 順番を決めた人のユーザー ID。この順で先頭に並ぶ
  look: DEFAULT_LOOK,
  presets: [], // 保存したデザイン: [{ name, look }]
};

const isId = (value) => typeof value === 'string' && /^\d{15,22}$/.test(value);
const isImage = (value) => value === '' || isImageName(value);

// 設定画面から変えられる項目と、受け付ける値
const VALIDATORS = {
  clientId: (v) => v === '' || isId(v),
  showAllServers: (v) => typeof v === 'boolean',
  allowedServers: (v) => Array.isArray(v) && v.every((id) => id === 'dm' || isId(id)),
};

const PERSON_VALIDATORS = {
  hidden: (v) => typeof v === 'boolean',
  name: (v) => typeof v === 'string' && v.length <= 100, // 空なら Discord の名前
  idle: isImage, // 空なら Discord のアイコン
  speaking: isImage, // 空なら idle と同じ
  muted: isImage,
  speakFor: (v) => v === '' || isId(v), // 読み上げ bot などが話している間、このユーザー ID の人を話していることにする
  added: (v) => typeof v === 'boolean', // ユーザー ID で追加した人。何も設定していなくても、通話にいないときの一覧に残す
};

const accepts = (validators, patch) =>
  patch !== null && typeof patch === 'object'
  && Object.entries(patch).every(([key, value]) => Object.hasOwn(validators, key) && validators[key](value));

export class Settings {
  constructor(dataDir) {
    this.file = path.join(dataDir, 'settings.json');
    const { hiddenUsers, ...saved } = fs.existsSync(this.file) ? JSON.parse(fs.readFileSync(this.file, 'utf8')) : {};
    this.values = { ...DEFAULTS, ...saved };
    this.values.look = migrateLook({ ...DEFAULT_LOOK, ...saved.look });
    this.values.presets = this.values.presets.map((preset) => ({ ...preset, look: migrateLook(preset.look) }));
    // v0.2.0 までの「映さない人」を引き継ぐ
    for (const [id, label] of Object.entries(hiddenUsers ?? {})) {
      this.values.people = { [id]: { label, hidden: true }, ...this.values.people };
    }
  }

  /** 受け付けられない項目があれば、何も変えずに false を返す */
  update(patch) {
    if (!accepts(VALIDATORS, patch)) return false;
    this.#save(patch);
    return true;
  }

  updateLook(patch) {
    if (!accepts(LOOK_VALIDATORS, patch)) return false;
    this.#save({ look: { ...this.values.look, ...patch } });
    return true;
  }

  /** 今のデザインを名前を付けて保存する。同じ名前なら上書きする */
  savePreset(name) {
    if (typeof name !== 'string' || !name.trim() || name.length > 30) return false;
    const others = this.values.presets.filter((preset) => preset.name !== name.trim());
    if (others.length >= 20) return false;
    const { enabled, ...look } = this.values.look;
    this.#save({ presets: [...others, { name: name.trim(), look }] });
    return true;
  }

  deletePreset(name) {
    if (!this.values.presets.some((preset) => preset.name === name)) return false;
    this.#save({ presets: this.values.presets.filter((preset) => preset.name !== name) });
    return true;
  }

  /** label は、通話にいないときも設定画面に出すための Discord での名前 */
  updatePerson(id, label, patch) {
    if (!isId(id) || typeof label !== 'string' || !accepts(PERSON_VALIDATORS, patch)) return false;
    this.#savePeople({ ...this.values.people, [id]: { ...this.values.people[id], label, ...patch } }, this.values.order);
    return true;
  }

  /** 人の設定をすべて消し、通話にいないときの一覧からも外す */
  removePerson(id) {
    if (!isId(id)) return false;
    const { [id]: removed, ...people } = this.values.people;
    this.#savePeople(people, this.values.order.filter((other) => other !== id));
    return true;
  }

  /** position は順番を決めた人の中での位置。null なら順番を決めない */
  movePerson(id, label, position) {
    if (!isId(id) || typeof label !== 'string' || !(position === null || Number.isInteger(position))) return false;
    const order = this.values.order.filter((other) => other !== id);
    if (position !== null) order.splice(Math.max(0, position), 0, id);
    this.#savePeople({ ...this.values.people, [id]: { ...this.values.people[id], label } }, order);
    return true;
  }

  /**
   * 並べ替えた人を、その順で先頭に並べる。people は [{ id, label }]。
   * ここにない人で順番を決めていた人は、その後ろに元の順で続く。空なら名前順に戻す
   */
  reorderPeople(people) {
    if (!Array.isArray(people) || !people.every((p) => isId(p?.id) && typeof p.label === 'string')) return false;
    const ids = people.map((p) => p.id);
    if (new Set(ids).size !== ids.length) return false;
    const order = people.length ? [...ids, ...this.values.order.filter((id) => !ids.includes(id))] : [];
    const updated = { ...this.values.people };
    for (const { id, label } of people) updated[id] = { ...updated[id], label };
    this.#savePeople(updated, order);
    return true;
  }

  #savePeople(people, order) {
    const configured = ([id, { label, ...rest }]) => order.includes(id) || Object.values(rest).some(Boolean);
    this.#save({ people: Object.fromEntries(Object.entries(people).filter(configured)), order });
  }

  #save(patch) {
    this.values = { ...this.values, ...patch };
    fs.writeFileSync(this.file, JSON.stringify(this.values, null, 2));
  }
}
