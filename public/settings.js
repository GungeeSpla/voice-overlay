// 設定画面
import { icon } from './icons.js';

const $ = (id) => document.getElementById(id);
let state;

async function post(path, body = {}) {
  const response = await fetch(path, { method: 'POST', body: JSON.stringify(body) });
  return response.ok;
}

function element(tag, { text, className, ...props } = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  if (text !== undefined) el.textContent = text;
  if (className) el.className = className;
  el.append(...children);
  return el;
}

async function copyText(button, text) {
  const before = [...button.childNodes];
  await navigator.clipboard.writeText(text);
  button.replaceChildren(icon('check'), 'コピーしました');
  button.disabled = true;
  setTimeout(() => {
    button.replaceChildren(...before);
    button.disabled = false;
  }, 1500);
}

const avatarUrl = ({ id, avatar, discriminator }) => (avatar
  ? `https://cdn.discordapp.com/avatars/${id}/${avatar}.jpg`
  : `https://cdn.discordapp.com/embed/avatars/${Number(discriminator ?? 0) % 5}.png`);

/** choices の中から1つを選ぶ部品。content は選択肢の中身を返す */
function radioGroup(root, { name, choices, className = '', content = (value, text) => [text], onSelect }) {
  const inputs = Object.entries(choices).map(([value, text]) => {
    const input = element('input', { type: 'radio', className: 'hidden-input', name, value, onchange: () => onSelect(value) });
    root.append(element('label', { className }, input, ...content(value, text)));
    return input;
  });
  return (value) => { for (const input of inputs) input.checked = input.value === value; };
}

// ---- タブ ----

const TABS = {
  people: ['users', '参加者'],
  design: ['palette', 'デザイン'],
  other: ['settings', 'その他'],
};

function selectTab(id) {
  for (const key of Object.keys(TABS)) {
    $(key).hidden = key !== id;
    const tab = $(`tab-${key}`);
    tab.ariaSelected = String(key === id);
    tab.tabIndex = key === id ? 0 : -1;
  }
}

for (const [id, [iconName, text]] of Object.entries(TABS)) {
  const tab = element('button', { id: `tab-${id}`, role: 'tab', onclick: () => selectTab(id) }, icon(iconName), text);
  tab.setAttribute('aria-controls', id);
  $(id).setAttribute('aria-labelledby', tab.id);
  $('tabs').append(tab);
}
$('tabs').onkeydown = (e) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!step) return;
  const tabs = [...$('tabs').children];
  const next = tabs[(tabs.indexOf(document.activeElement) + step + tabs.length) % tabs.length];
  next.click();
  next.focus();
};
selectTab('people');

// ---- 接続状態と案内 ----

const STATUS = { connecting: '接続中', authorizing: '認証待ち', connected: '接続済み', error: '接続エラー' };

const needsClientId = () => !state.clientId && !state.hasBuiltinClientId;
const userAvatar = (user) => (user ? [element('img', { className: 'avatar', src: avatarUrl(user), alt: '' })] : []);

function renderConnections() {
  $('chips').replaceChildren(...state.connections.map(({ user, status, channel }) => element('span', { className: 'chip' },
    ...userAvatar(user),
    element('span', { className: `dot ${status}`, role: 'img', ariaLabel: STATUS[status] }),
    element('strong', { text: user?.name ?? 'Discord' }),
    element('span', { className: 'sub', text: status === 'connected' ? (channel?.name ?? '未参加') : STATUS[status] }))));

  $('connections').replaceChildren(...state.connections.map(({ user, status, channel }) => element('li', {},
    ...userAvatar(user),
    element('div', {},
      element('div', { text: `${user?.name ?? 'Discord'}（${STATUS[status]}）` }),
      element('div', {
        className: 'sub',
        text: channel ? `${channel.serverName ?? ''} / ${channel.name}` : 'ボイスチャットに参加していません',
      })))));
  $('connectionSection').hidden = needsClientId();

  $('notices').replaceChildren(...notices().map(([text, label, action]) => element('div', { className: 'notice', role: 'status' },
    icon('info'),
    element('span', { text }),
    ...(label ? [element('button', { className: 'button', text: label, onclick: action })] : []))));
}

/** ユーザーの操作が必要なときだけ出す案内。[文, ボタンの文字, ボタンの動作] */
function notices() {
  return [...updateNotices(), ...connectionNotices()];
}

function updateNotices() {
  const { status, version, progress, error } = state.update ?? {};
  if (status === 'available') return [[`新しいバージョン（v${version}）があります。更新中は配信画面の表示が数秒間消えます。`, '更新', () => post('/api/update')]];
  if (status === 'downloading') return [[`v${version}をダウンロードしています。（${progress}%）`]];
  if (status === 'error') {
    return [[`更新できませんでした。手動でダウンロードしてください。（${error}）`, 'ダウンロードページを開く',
      () => window.open('https://github.com/GungeeSpla/voice-overlay/releases/latest', '_blank', 'noopener')]];
  }
  return [];
}

function connectionNotices() {
  if (needsClientId()) {
    return [['DiscordアプリケーションのClient IDを設定してください。', '設定する', () => {
      selectTab('other');
      $('app').open = true;
      $('clientId').focus();
    }]];
  }
  if (!state.connections.length) return [['Discordのデスクトップアプリを起動してください。']];
  const list = [];
  for (const { user, status, error } of state.connections) {
    const name = user?.name ?? 'Discord';
    if (status === 'authorizing') list.push([`${name}: Discordに表示されている確認画面で「認証」を押してください。`]);
    if (status === 'error') {
      list.push([`${name}: Discordに接続できませんでした。（${error}）`, '再接続', () => post('/api/reconnect')]);
    }
  }
  const blocked = new Map(state.connections
    .filter(({ channel }) => channel && !channel.allowed)
    .map(({ channel }) => [channel.serverId, channel.serverName]));
  for (const [id, name] of blocked) {
    list.push([`「${name}」は「表示するサーバー」で選択されていません。`, '表示する', () => allowServer(id, true)]);
  }
  return list;
}

// ---- 参加者 ----

const IMAGE_SLOTS = { idle: '通常', speaking: '発話中', muted: 'ミュート中' };
const pinnedCount = () => state.people.filter((p) => p.order !== null).length;
const editPerson = ({ id, label }, patch) => post('/api/person', { id, label, patch });

// 入力の途中で消えないよう、カードも編集欄も作り直さずに中身だけを変える
const cards = new Map();
let editor = null;

function createCard(id) {
  let person;
  const image = element('img', { className: 'avatar', alt: '' });
  const name = element('span', { className: 'name' });
  const order = element('span', { className: 'order' });
  const open = element('button', {
    className: 'open',
    onclick: () => {
      const isOpen = editor?.id === id;
      editor = isOpen ? null : createEditor(id);
      renderPeople();
    },
  }, image, name);
  const eye = element('button', { className: 'eye', onclick: () => editPerson(person, { hidden: !person.hidden }) });
  const root = element('div', { className: 'card' }, open, order, eye);
  return { root, update(next) {
    person = next;
    const src = person.idle ? `/images/${person.idle}` : avatarUrl(person);
    if (image.getAttribute('src') !== src) image.src = src;
    name.textContent = person.name || person.label;
    name.title = person.name ? `${person.name}（${person.label}）` : person.label;
    open.ariaExpanded = String(editor?.id === id);
    order.hidden = person.order === null;
    order.textContent = person.order + 1;
    root.classList.toggle('off', person.hidden);
    if (eye.ariaPressed !== String(person.hidden)) {
      eye.replaceChildren(icon(person.hidden ? 'eye-off' : 'eye'));
      eye.ariaPressed = String(person.hidden);
    }
    eye.ariaLabel = `${person.label}を非表示にする`;
    eye.title = person.hidden ? '非表示' : '表示中';
  } };
}

function createImageSlot(key, label, getPerson) {
  const view = element('span');
  const file = element('input', {
    type: 'file',
    className: 'hidden-input',
    accept: 'image/png,image/jpeg,image/gif,image/webp',
    ariaLabel: `${label}の画像`,
  });
  file.onchange = async () => {
    const [image] = file.files;
    file.value = '';
    if (!image) return;
    const response = await fetch('/api/image', { method: 'POST', body: image }).catch(() => null);
    $('imageError').textContent = response?.ok
      ? ''
      : '画像を登録できませんでした。20MB以下のPNG・JPEG・GIF・WebPを選択してください。';
    if (response?.ok) editPerson(getPerson(), { [key]: await response.text() });
  };
  const remove = element('button', {
    className: 'remove',
    ariaLabel: `${label}の画像を削除`,
    onclick: () => editPerson(getPerson(), { [key]: '' }),
  }, icon('x'));
  const root = element('div', { className: 'slot' }, element('label', {}, view, file), remove, label);
  return { root, update() {
    const image = getPerson()[key];
    if (view.dataset.image !== image) {
      view.dataset.image = image;
      view.replaceChildren(image ? element('img', { src: `/images/${image}`, alt: '' }) : icon('plus'));
    }
    remove.hidden = !image;
  } };
}

function createEditor(id) {
  let person;
  const move = (position) => post('/api/order', { id, label: person.label, position });
  const title = element('span');
  const close = element('button', {
    ariaLabel: '閉じる',
    onclick: () => {
      editor = null;
      renderPeople();
      cards.get(id)?.root.querySelector('.open').focus();
    },
  }, icon('x'));
  const name = element('input', {
    type: 'text',
    maxLength: 100,
    ariaLabel: '表示名',
    onchange: () => editPerson(person, { name: name.value.trim() }),
  });
  const slots = Object.entries(IMAGE_SLOTS).map(([key, label]) => createImageSlot(key, label, () => person));

  const pin = element('button', { className: 'button', text: '先頭に固定', onclick: () => move(pinnedCount()) });
  const left = element('button', { className: 'button', ariaLabel: '前へ', onclick: () => move(person.order - 1) }, icon('chevron-left'));
  const right = element('button', { className: 'button', ariaLabel: '後ろへ', onclick: () => move(person.order + 1) }, icon('chevron-right'));
  const unpin = element('button', { className: 'button', text: '固定を解除', onclick: () => move(null) });
  const speakFor = element('select', { ariaLabel: '発話の連動', onchange: () => editPerson(person, { speakFor: speakFor.value }) });
  const shown = element('input', { type: 'checkbox', onchange: () => editPerson(person, { hidden: !shown.checked }) });
  const speakHint = element('p', { className: 'sub hint' });
  const copy = element('button', {
    className: 'button',
    onclick: () => copyText(copy, `${location.origin}/?only=${id}`),
  }, icon('link'), 'この人だけを表示するURL');

  const root = element('div', { className: 'editor' },
    element('div', { className: 'editor-head' }, title, close),
    element('div', { className: 'fields' },
      element('span', { text: '表示' }), element('label', { className: 'check' }, shown, 'オーバーレイに表示する'),
      element('span', { text: '表示名' }), name,
      element('span', { text: '画像' }), element('div', { className: 'slots' }, ...slots.map((s) => s.root)),
      element('span', { text: '並び順' }), element('div', { className: 'row' }, pin, left, right, unpin),
      element('span', { text: '発話の連動' }), element('div', {},
        speakFor, speakHint),
      element('span', { text: '個別表示' }), element('div', {}, copy)));

  return { id, root, update(next) {
    person = next;
    title.textContent = person.label;
    speakHint.textContent = `${person.label}が話している間、選んだユーザーが話しているように表示します。読み上げbotの声を、聞き専の人の声として見せたいときに使います。`;
    shown.checked = !person.hidden;
    name.placeholder = person.label;
    if (document.activeElement !== name) name.value = person.name;
    for (const slot of slots) slot.update();
    const pinned = person.order !== null;
    pin.hidden = pinned;
    for (const button of [left, right, unpin]) button.hidden = !pinned;
    // 選べるのは自分以外の人。選んだ人が一覧から消えても、選択は残して見せる
    const choices = [['', 'なし'], ...state.people.filter((p) => p.id !== id).map((p) => [p.id, p.name || p.label])];
    if (person.speakFor && !choices.some(([value]) => value === person.speakFor)) choices.push([person.speakFor, '（不明なユーザー）']);
    const key = JSON.stringify(choices);
    if (speakFor.dataset.choices !== key) {
      speakFor.dataset.choices = key;
      speakFor.replaceChildren(...choices.map(([value, text]) => element('option', { value, text })));
    }
    if (document.activeElement !== speakFor) speakFor.value = person.speakFor;
    left.disabled = person.order === 0;
    right.disabled = person.order === pinnedCount() - 1;
  } };
}

/** 子要素の並びをそろえる。動かす必要のないものには触らず、キーボード操作の位置も保つ */
function arrange(list, children) {
  const focused = document.activeElement;
  for (const child of [...list.children]) if (!children.includes(child)) child.remove();
  children.forEach((child, i) => {
    if (list.children[i] !== child) list.insertBefore(child, list.children[i] ?? null);
  });
  if (focused !== document.activeElement && focused?.isConnected) focused.focus();
}

function renderPeople() {
  const ids = new Set(state.people.map((p) => p.id));
  for (const id of cards.keys()) if (!ids.has(id)) cards.delete(id);
  if (editor && !ids.has(editor.id)) editor = null;

  const groups = { inCall: [], notInCall: [] };
  for (const person of state.people) {
    if (!cards.has(person.id)) cards.set(person.id, createCard(person.id));
    const card = cards.get(person.id);
    card.update(person);
    const group = groups[person.inCall ? 'inCall' : 'notInCall'];
    group.push(card.root);
    if (editor?.id === person.id) {
      editor.update(person);
      group.editor = editor.root;
    }
  }
  for (const [id, group] of Object.entries(groups)) {
    arrange($(id), group.editor ? [...group, group.editor] : group);
    $(`${id}Title`).hidden = !group.length;
  }
  $('noPeople').hidden = groups.inCall.length > 0;
}

// ---- デザイン ----

// 選択肢の図。40 x 40
const person = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
const bar = (x, y, w) => `<rect x="${x}" y="${y}" width="${w}" height="5" rx="2" opacity=".5"/>`;
const FIGURES = {
  direction: {
    column: [8, 20, 32].map((y) => person(10, y, 5) + bar(18, y - 2.5, 16)).join(''),
    row: [7, 20, 33].map((x) => person(x, 15, 5) + bar(x - 5, 24, 10)).join(''),
  },
  align: Object.fromEntries(Object.entries({ top: 9, center: 15, bottom: 21 }).map(([value, y]) => [value,
    `<rect x="8" y="2" width="24" height="36" rx="3" fill="none" stroke="currentColor" stroke-width="2" opacity=".5"/>${[0, 5, 10].map((dy) => person(20, y + dy, 2)).join('')}`])),
  shape: {
    circle: person(20, 20, 14),
    rounded: '<rect x="6" y="6" width="28" height="28" rx="7"/>',
    square: '<rect x="6" y="6" width="28" height="28"/>',
    tall: '<rect x="11" y="3" width="18" height="34"/>',
    standing: `${person(20, 10, 8)}<path d="M8 38V30a10 10 0 0 1 24 0v8z"/>`,
  },
  motion: {
    none: person(20, 20, 11),
    blink: '<circle cx="20" cy="20" r="10" opacity=".35"/><path d="M20 2v4M20 34v4M2 20h4M34 20h4M7.3 7.3l2.8 2.8M29.9 29.9l2.8 2.8M7.3 32.7l2.8-2.8M29.9 10.1l2.8-2.8" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>',
    bounce: `${person(20, 14, 11)}<ellipse cx="20" cy="35" rx="9" ry="2.5" opacity=".4"/>`,
  },
};

function figure(key, value) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 40 40');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = FIGURES[key][value];
  return svg;
}

// [見出し, 部品, 出す条件]。今の設定で意味のある項目だけを出す
const LOOK_GROUPS = {
  レイアウト: [
    ['並び', [{ key: 'direction', choices: { column: '縦並び', row: '横並び' } }]],
    ['縦の位置', [{ key: 'align', choices: { top: '上', center: '中央', bottom: '下' } }]],
    ['画像の形', [{ key: 'shape', choices: { circle: '丸', rounded: '角丸四角', square: '四角', tall: '縦長', standing: '立ち絵' } }]],
    ['大きさ', [{ key: 'size', min: 20, max: 800, unit: 'px' }]],
    ['間隔', [{ key: 'gap', min: 0, max: 100, unit: 'px' }]],
    ['全体の倍率', [{ key: 'scale', min: 0.5, max: 3, step: 0.1, unit: '倍' }]],
  ],
  発話中の表示: [
    ['動き', [{ key: 'motion', choices: { none: 'なし', blink: '点滅', bounce: 'ぴょこぴょこ' } }]],
    ['動きの速さ', [{ key: 'speed', min: 0.2, max: 2, step: 0.1, unit: '秒' }], (look) => look.motion !== 'none'],
    ['縁取り', [{ key: 'outline', toggle: true }]],
    ['光らせる', [{ key: 'glow', toggle: true }]],
    ['縁取り・光の色', [{ key: 'outlineColor', color: true }], (look) => look.outline || look.glow],
    ['口パク', [{ key: 'lipSync', toggle: true }]],
    ['画像のフェード', [{ key: 'imageFade', toggle: true }], (look) => !look.lipSync],
    ['ほかの人', [{ key: 'silent', choices: { show: 'そのまま', dim: '暗くする', hide: '非表示' } }]],
  ],
  'ミュート・入退室': [
    ['ミュートの表示', [{ key: 'muteIcon', toggle: true }]],
    ['入退室のフェード', [{ key: 'enterFade', toggle: true }]],
  ],
  名前: [
    ['名前の表示', [{ key: 'names', toggle: true }]],
    ['スタイル', [{ key: 'nameStyle', choices: { rounded: '角丸背景', capsule: 'カプセル型背景', outline: '縁取り', text: '文字のみ' } }], (look) => look.names],
    ['文字', [{ key: 'nameColor', color: true }, { key: 'nameSize', min: 8, max: 60, unit: 'px' }], (look) => look.names],
    ['背景・縁取り', [{ key: 'nameBackColor', color: true }, { key: 'nameBackOpacity', min: 0, max: 100, unit: '%' }], (look) => look.names && look.nameStyle !== 'text'],
    ['位置（左右）', [{ key: 'nameX', min: -200, max: 200, unit: 'px' }], (look) => look.names],
    ['位置（上下）', [{ key: 'nameY', min: -200, max: 200, unit: 'px' }], (look) => look.names],
  ],
};

// つまみを動かしている間は、続けて届く変更をまとめて送る
let pendingLook = {};
let lookTimer = null;
function editLook(patch) {
  Object.assign(pendingLook, patch);
  lookTimer ??= setTimeout(() => {
    post('/api/look', pendingLook);
    pendingLook = {};
    lookTimer = null;
  }, 80);
}

function createLookControl(title, { key, choices, toggle, color, min, max, step = 1, unit }) {
  const onSelect = (value) => editLook({ [key]: value });
  if (choices) {
    const hasFigure = Object.hasOwn(FIGURES, key);
    const root = element('div', { className: hasFigure ? 'tiles' : 'segment', role: 'radiogroup', ariaLabel: title });
    const update = radioGroup(root, {
      name: key,
      choices,
      onSelect,
      className: hasFigure ? 'tile' : '',
      content: (value, text) => (hasFigure ? [figure(key, value), text] : [text]),
    });
    return { root, update };
  }
  if (toggle) {
    const input = element('input', { type: 'checkbox', ariaLabel: title, onchange: () => onSelect(input.checked) });
    return { root: element('span', { className: 'switch' }, input), update: (value) => { input.checked = value; } };
  }
  if (color) {
    const input = element('input', { type: 'color', ariaLabel: `${title}の色`, oninput: () => onSelect(input.value) });
    return { root: input, update: (value) => { if (document.activeElement !== input) input.value = value; } };
  }
  const output = element('output');
  const show = () => { output.textContent = `${input.value}${unit}`; };
  const input = element('input', {
    type: 'range',
    min,
    max,
    step,
    ariaLabel: title,
    oninput: () => {
      show();
      onSelect(input.valueAsNumber);
    },
  });
  return { root: element('div', { className: 'slider' }, input, output), update: (value) => {
    if (document.activeElement !== input) input.value = value;
    show();
  } };
}

const lookUpdates = [];
for (const [groupTitle, rows] of Object.entries(LOOK_GROUPS)) {
  const fields = element('div', { className: 'fields' });
  for (const [title, controls, when = () => true] of rows) {
    const label = element('span', { text: title });
    const content = element('div', { className: 'row' });
    for (const control of controls) {
      const { root, update } = createLookControl(title, control);
      content.append(root);
      lookUpdates.push((look) => {
        update(look[control.key]);
        if (control.when) root.hidden = !control.when(look);
      });
    }
    lookUpdates.push((look) => {
      label.hidden = !when(look);
      content.hidden = label.hidden;
    });
    fields.append(label, content);
  }
  $('lookFields').append(element('h3', { className: 'group-title', text: groupTitle }), fields);
}

const updateLookMode = radioGroup($('lookMode'), {
  name: 'lookMode',
  choices: { off: 'StreamKit Overlayと同じ', on: 'カスタマイズ' },
  onSelect: (value) => editLook({ enabled: value === 'on' }),
});

// 組み込みのプリセット。書いていない項目は初期値にする
const PRESETS = {
  デフォルト: {},
  横並び: { direction: 'row', shape: 'rounded', gap: 12, nameStyle: 'capsule' },
  立ち絵: { direction: 'row', align: 'bottom', shape: 'standing', size: 300, outline: false, glow: true, motion: 'bounce', imageFade: true, enterFade: true },
  発話者のみ: { size: 80, motion: 'bounce', silent: 'hide', enterFade: true },
  コンパクト: { size: 32, gap: 4, nameStyle: 'outline', nameSize: 12 },
};

const sameLook = (a, b) => Object.keys(state.defaultLook).every((key) => key === 'enabled' || a[key] === b[key]);

// 押し間違えても戻せるように、適用してからしばらくは「取り消す」を出す
let lookBeforePreset = null;
let undoTimer = null;
function applyPreset(look) {
  lookBeforePreset = state.look;
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => {
    lookBeforePreset = null;
    renderLook();
  }, 10000);
  editLook({ ...look, enabled: true });
}

function presetButton(name, look, onDelete) {
  const root = element('span', { className: 'preset' }, element('button', { type: 'button', text: name, onclick: () => applyPreset(look) }));
  root.ariaCurrent = String(sameLook(state.look, look));
  if (onDelete) {
    const copy = element('button', {
      type: 'button',
      className: 'delete',
      ariaLabel: `${name}で表示するURLをコピー`,
      title: `${name}で表示するURLをコピー`,
      onclick: () => copyText(copy, `${location.origin}/?preset=${encodeURIComponent(name)}`),
    }, icon('link'));
    root.append(copy, element('button', { type: 'button', className: 'delete', ariaLabel: `${name}を削除`, title: '削除', onclick: onDelete }, icon('x')));
  }
  return root;
}

function renderPresets() {
  if ($('presets').contains(document.activeElement)) return; // 押した直後に作り直すと、キーボードの位置が失われる
  const builtIn = Object.entries(PRESETS).map(([name, preset]) =>
    presetButton(name, { ...state.defaultLook, ...preset, scale: state.look.scale }));
  const saved = state.presets.map(({ name, look }) => presetButton(name, { ...state.defaultLook, ...look }, () => {
    post('/api/preset', { action: 'delete', name });
  }));
  const save = element('button', { type: 'button', className: 'button', onclick: () => {
    $('presetForm').hidden = false;
    $('presetName').focus();
  } }, icon('plus'), '今のデザインを保存');
  save.hidden = !$('presetForm').hidden;
  const undo = element('button', { type: 'button', className: 'button', id: 'undoLook', onclick: () => {
    editLook({ ...lookBeforePreset });
    lookBeforePreset = null;
    clearTimeout(undoTimer);
  } }, icon('undo-2'), '取り消す');
  undo.hidden = !lookBeforePreset;
  $('presets').replaceChildren(...builtIn, ...saved, save, undo);
}
$('presets').onfocusout = () => setTimeout(renderPresets);
$('presetForm').onsubmit = async (e) => {
  e.preventDefault();
  if (await post('/api/preset', { action: 'save', name: $('presetName').value })) {
    $('presetName').value = '';
    $('presetForm').hidden = true;
  }
};
$('presetCancel').onclick = () => {
  $('presetForm').hidden = true;
  renderPresets();
};

function renderLook() {
  renderPresets();
  updateLookMode(state.look.enabled ? 'on' : 'off');
  $('lookFields').hidden = !state.look.enabled;
  for (const update of lookUpdates) update(state.look);
}

// ---- サーバー ----

const updateServerMode = radioGroup($('serverMode'), {
  name: 'serverMode',
  choices: { all: 'すべて', some: '選択したサーバーのみ' },
  onSelect: (value) => post('/api/settings', { showAllServers: value === 'all' }),
});

function allowServer(id, allowed) {
  // 今つながっていない Discord のサーバーは一覧に出ないが、その許可も残す
  const others = state.allowedServers.filter((other) => other !== id);
  post('/api/settings', { allowedServers: allowed ? [...others, id] : others });
}

const serverRows = new Map();

function createServerRow(id) {
  const input = element('input', { type: 'checkbox', onchange: () => allowServer(id, input.checked) });
  const text = element('span');
  return { root: element('label', {}, input, text), input, text };
}

function renderServers() {
  updateServerMode(state.showAllServers ? 'all' : 'some');
  $('serverList').hidden = state.showAllServers;
  const word = $('filter').value.trim().toLowerCase();
  const shown = state.servers.filter((server) => server.name.toLowerCase().includes(word));
  arrange($('servers'), shown.map(({ id, name, allowed }) => {
    if (!serverRows.has(id)) serverRows.set(id, createServerRow(id));
    const { root, input, text } = serverRows.get(id);
    input.checked = allowed;
    text.textContent = name;
    return root;
  }));
}
$('filter').oninput = renderServers;

// ---- 全体 ----

$('url').value = `${location.origin}/`;
$('url').onfocus = () => $('url').select();
$('github').append(icon('external-link'));
$('copy').append(icon('copy'), 'コピー');
$('copy').onclick = () => copyText($('copy'), $('url').value);
$('reconnect').append(icon('refresh-cw'), '再接続');
$('reconnect').onclick = () => post('/api/reconnect');
$('quit').append(icon('power'), 'voice-overlayを終了');
$('quit').onclick = () => post('/api/quit');
$('autostart').onchange = () => post('/api/autostart', { enabled: $('autostart').checked });
$('clientForm').onsubmit = async (e) => {
  e.preventDefault();
  const ok = await post('/api/settings', { clientId: $('clientId').value.trim() });
  $('clientError').textContent = ok ? '' : 'Client IDは数字のみで入力してください。';
};

// プレビューでクリックした人の編集欄を開く
addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.data?.type !== 'edit' || !state?.people.some((p) => p.id === e.data.id)) return;
  selectTab('people');
  if (editor?.id !== e.data.id) editor = createEditor(e.data.id);
  renderPeople();
  editor.root.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  editor.root.querySelector('input[type=text]').focus({ preventScroll: true });
});

const events = new EventSource('/settings/events');
events.onmessage = (e) => {
  const next = JSON.parse(e.data);
  if (state && state.version !== next.version) return location.reload(); // 更新で画面も変わる
  state = next;
  $('version').textContent = `v${state.version}`;
  document.querySelector('main').hidden = false;
  $('chips').hidden = false;
  $('offline').hidden = true;
  renderConnections();
  renderPeople();
  renderLook();
  renderServers();
  if (document.activeElement !== $('clientId')) $('clientId').value = state.clientId;
  $('autostartRow').hidden = state.autostart === null;
  $('autostart').checked = Boolean(state.autostart);
};
events.onerror = () => {
  document.querySelector('main').hidden = true;
  $('chips').hidden = true;
  $('offline').hidden = false;
};
