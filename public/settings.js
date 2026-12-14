// 設定画面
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
  const label = button.textContent;
  await navigator.clipboard.writeText(text);
  button.textContent = 'コピーしました';
  button.disabled = true;
  setTimeout(() => {
    button.textContent = label;
    button.disabled = false;
  }, 1500);
}

// 一覧を作り直しても、キーボード操作の位置を保つ
function replaceList(list, items) {
  const focused = list.contains(document.activeElement) ? document.activeElement.dataset.id : null;
  const top = list.scrollTop;
  list.replaceChildren(...items);
  list.scrollTop = top;
  if (focused) list.querySelector(`[data-id="${focused}"]`)?.focus();
}

function checkRow(id, name, checked, onChange) {
  const input = element('input', { type: 'checkbox', checked });
  input.dataset.id = id;
  input.onchange = () => onChange(input.checked);
  return element('li', {}, element('label', {}, input, element('span', { text: name })));
}

const STATUS = {
  connecting: '接続しています',
  authorizing: 'Discord に出ている確認画面で「認証」を押してください',
  connected: '接続済み',
  error: '接続できません',
};

function connectionRow({ user, status, error, channel }) {
  const li = element('li', {}, element('strong', { text: user ?? 'Discord' }), ` ${STATUS[status]}`);
  if (error) li.append(element('div', { className: 'bad', text: error }));
  if (status === 'connected') {
    const row = element('div', { className: 'row' });
    if (channel) {
      row.append(element('span', { text: `通話中: ${channel.serverName ?? ''} / ${channel.name || '(名前なし)'}` }));
      if (!channel.allowed) {
        row.append(
          element('span', { className: 'bad', text: '映していません' }),
          element('button', { text: 'このサーバーを映す', onclick: () => allowServer(channel.serverId, true) }),
        );
      }
    } else {
      row.append(element('span', { className: 'sub', text: '通話に入っていません' }));
    }
    li.append(row);
  }
  return li;
}

function allowServer(id, allowed) {
  // 今つながっていない Discord のサーバーは一覧に出ないが、その許可も残す
  const others = state.allowedServers.filter((other) => other !== id);
  post('/api/settings', { allowedServers: allowed ? [...others, id] : others });
}

// ---- 参加者 ----

const avatarUrl = ({ id, avatar, discriminator }) => (avatar
  ? `https://cdn.discordapp.com/avatars/${id}/${avatar}.jpg`
  : `https://cdn.discordapp.com/embed/avatars/${Number(discriminator ?? 0) % 5}.png`);

const IMAGE_SLOTS = { idle: '通常', speaking: '話しているとき', muted: 'ミュート中' };
const personRows = new Map();

function createPersonRow(id) {
  let person;
  const edit = (patch) => post('/api/person', { id, label: person.label, patch });
  const move = (position) => post('/api/order', { id, label: person.label, position });

  const thumb = element('img', { className: 'thumb', alt: '' });
  const title = element('strong');
  const status = element('span', { className: 'sub' });
  const hidden = element('input', { type: 'checkbox', onchange: () => edit({ hidden: hidden.checked }) });
  const name = element('input', { type: 'text', maxLength: 100, ariaLabel: '配信での名前', onchange: () => edit({ name: name.value.trim() }) });

  const slots = Object.entries(IMAGE_SLOTS).map(([key, label]) => {
    const view = element('div');
    const file = element('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', ariaLabel: `${label}の画像` });
    file.onchange = async () => {
      const [image] = file.files;
      file.value = '';
      if (!image) return;
      const response = await fetch('/api/image', { method: 'POST', body: image }).catch(() => null);
      $('imageError').textContent = response?.ok ? '' : '画像を登録できません。20 MB までの PNG・JPEG・GIF・WebP を選んでください。';
      if (response?.ok) edit({ [key]: await response.text() });
    };
    const remove = element('button', { text: '外す', onclick: () => edit({ [key]: '' }) });
    const slot = element('div', { className: 'slot' },
      element('span', { text: label }), view, element('label', { className: 'button' }, '選ぶ', file), remove);
    return { slot, update() {
      const image = person[key];
      if (view.dataset.image !== image) {
        view.dataset.image = image;
        view.replaceChildren(image
          ? element('img', { src: `/images/${image}`, alt: '' })
          : element('div', { className: 'empty', text: key === 'idle' ? 'Discord のアイコン' : '通常と同じ' }));
      }
      remove.hidden = !image;
    } };
  });

  const pin = element('button', { text: '先頭に並べる', onclick: () => move(state.people.filter((p) => p.order !== null).length) });
  const up = element('button', { text: '上へ', onclick: () => move(person.order - 1) });
  const down = element('button', { text: '下へ', onclick: () => move(person.order + 1) });
  const unpin = element('button', { text: '順番を決めない', onclick: () => move(null) });
  const copy = element('button', { text: 'この人だけを映す URL をコピー', onclick: () => copyText(copy, `${location.origin}/?only=${id}`) });

  const root = element('details', { className: 'person' },
    element('summary', {}, thumb, title, ' ', status),
    element('div', { className: 'fields' },
      element('span', { text: '配信に' }), element('div', {}, element('label', {}, hidden, '映さない')),
      element('span', { text: '配信での名前' }), element('div', {}, name),
      element('span', { text: '画像' }), element('div', { className: 'row slots' }, ...slots.map((s) => s.slot)),
      element('span', { text: '並び順' }), element('div', { className: 'row' }, pin, up, down, unpin),
      element('span', { text: 'ひとりだけ' }), element('div', {}, copy)));
  root.dataset.id = id;

  return { root, update(next) {
    person = next;
    const src = person.idle ? `/images/${person.idle}` : avatarUrl(person);
    if (thumb.getAttribute('src') !== src) thumb.src = src;
    title.textContent = person.label;
    status.textContent = [
      person.order !== null && `${person.order + 1}番目`,
      person.hidden && '映さない',
      person.name && `→ ${person.name}`,
      !person.inCall && '通話にいません',
    ].filter(Boolean).join('・');
    hidden.checked = person.hidden;
    name.placeholder = person.label;
    if (document.activeElement !== name) name.value = person.name;
    for (const slot of slots) slot.update();
    const pinned = person.order !== null;
    pin.hidden = pinned;
    for (const button of [up, down, unpin]) button.hidden = !pinned;
    up.disabled = person.order === 0;
    down.disabled = person.order === state.people.filter((p) => p.order !== null).length - 1;
  } };
}

// 入力の途中で消えないよう、行は作り直さずに中身だけを変える
function renderPeople() {
  const ids = new Set(state.people.map((p) => p.id));
  for (const [id, row] of personRows) {
    if (ids.has(id)) continue;
    row.root.remove();
    personRows.delete(id);
  }
  state.people.forEach((person, i) => {
    if (!personRows.has(person.id)) personRows.set(person.id, createPersonRow(person.id));
    const { root, update } = personRows.get(person.id);
    update(person);
    const list = $('people');
    if (list.children[i] !== root) {
      const focused = root.contains(document.activeElement) ? document.activeElement : null;
      list.insertBefore(root, list.children[i] ?? null);
      focused?.focus();
    }
  });
  $('noPeople').hidden = state.people.length > 0;
}

// ---- 見た目 ----

const LOOK_FIELDS = [
  ['並び', { key: 'direction', choices: { column: '縦', row: '横' } }],
  ['画像の形', { key: 'shape', choices: { circle: '丸', rounded: '角丸', square: '四角', tall: '縦長', standing: '立ち絵 (切り抜かない)' } }],
  ['画像の大きさ', { key: 'size', min: 20, max: 800, unit: 'px' }],
  ['間隔', { key: 'gap', min: 0, max: 100, unit: 'px' }],
  ['話している人', { key: 'outline', label: '縁取る' }, { key: 'outlineColor', color: '縁取りの色' }],
  ['話している人の動き', { key: 'motion', choices: { none: 'なし', blink: '点滅', bounce: 'ぴょこぴょこ' } }],
  ['動きの速さ', { key: 'speed', min: 0.2, max: 2, step: 0.1, unit: '秒' }],
  ['口パク', { key: 'lipSync', label: '「通常」と「話しているとき」の画像を交互に出す' }],
  ['話していない人', { key: 'silent', choices: { show: 'そのまま', dim: '暗くする', hide: '隠す' } }],
  ['名前', { key: 'names', label: '出す' }],
  ['名前の見た目', { key: 'nameStyle', choices: { rounded: '角丸の背景', capsule: 'カプセル型の背景', outline: '縁取り', text: '文字だけ' } }],
  ['文字', { key: 'nameColor', color: '文字の色' }, { key: 'nameSize', min: 8, max: 60, unit: 'px' }],
  ['背景・縁取り', { key: 'nameBackColor', color: '背景・縁取りの色' }, { key: 'nameBackOpacity', min: 0, max: 100, unit: '%' }],
  ['名前の位置 (左右)', { key: 'nameX', min: -200, max: 200, unit: 'px' }],
  ['名前の位置 (上下)', { key: 'nameY', min: -200, max: 200, unit: 'px' }],
];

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

function createLookControl(title, { key, choices, label, color, min, max, step = 1, unit }) {
  if (choices) {
    const inputs = Object.entries(choices).map(([value, text]) => {
      const input = element('input', { type: 'radio', name: key, value, onchange: () => editLook({ [key]: value }) });
      return { input, root: element('label', {}, input, text) };
    });
    return { nodes: inputs.map((i) => i.root), update: (value) => { for (const { input } of inputs) input.checked = input.value === value; } };
  }
  if (label) {
    const input = element('input', { type: 'checkbox', onchange: () => editLook({ [key]: input.checked }) });
    return { nodes: [element('label', {}, input, label)], update: (value) => { input.checked = value; } };
  }
  if (color) {
    const input = element('input', { type: 'color', ariaLabel: color, oninput: () => editLook({ [key]: input.value }) });
    return { nodes: [input], update: (value) => { if (document.activeElement !== input) input.value = value; } };
  }
  const text = element('span', { className: 'sub' });
  const show = () => { text.textContent = `${input.value} ${unit}`; };
  const input = element('input', { type: 'range', min, max, step, ariaLabel: title, oninput: () => { show(); editLook({ [key]: input.valueAsNumber }); } });
  return { nodes: [input, text], update: (value) => {
    if (document.activeElement !== input) input.value = value;
    show();
  } };
}

const lookControls = LOOK_FIELDS.flatMap(([title, ...fields]) => {
  const controls = fields.map((field) => ({ key: field.key, ...createLookControl(title, field) }));
  $('lookFields').append(element('span', { text: title }), element('div', { className: 'row' }, ...controls.flatMap((c) => c.nodes)));
  return controls;
});

function renderLook() {
  document.querySelector(`[name=look][value=${state.look.enabled ? 'on' : 'off'}]`).checked = true;
  $('lookFields').hidden = !state.look.enabled;
  for (const { key, update } of lookControls) update(state.look[key]);
}

// ---- 全体 ----

function render() {
  const needsClientId = !state.clientId && !state.hasBuiltinClientId;
  $('connections').replaceChildren(...(
    needsClientId ? [element('li', { className: 'bad', text: '先に、自分の Discord アプリの Client ID を入れてください。' })]
      : state.connections.length ? state.connections.map(connectionRow)
        : [element('li', { className: 'sub', text: 'Discord のデスクトップアプリを起動してください。' })]
  ));
  $('reconnect').hidden = needsClientId;
  if (needsClientId || state.clientId) $('app').open = true;
  if (document.activeElement !== $('clientId')) $('clientId').value = state.clientId;

  document.querySelector(`[name=scope][value=${state.showAllServers ? 'all' : 'some'}]`).checked = true;
  $('servers').hidden = state.showAllServers;
  replaceList($('servers'), state.servers.map((s) => checkRow(s.id, s.name, s.allowed, (on) => allowServer(s.id, on))));
  renderPeople();
  renderLook();

  $('autostartRow').hidden = state.autostart === null;
  $('autostart').checked = Boolean(state.autostart);
}

$('url').value = `${location.origin}/`;
$('copy').onclick = () => copyText($('copy'), $('url').value);
for (const radio of document.querySelectorAll('[name=look]')) {
  radio.onchange = () => editLook({ enabled: radio.value === 'on' });
}
$('reconnect').onclick = () => post('/api/reconnect');
$('clientForm').onsubmit = async (e) => {
  e.preventDefault();
  const ok = await post('/api/settings', { clientId: $('clientId').value.trim() });
  $('clientError').textContent = ok ? '' : '数字だけの Client ID を入れてください。';
};
for (const radio of document.querySelectorAll('[name=scope]')) {
  radio.onchange = () => post('/api/settings', { showAllServers: radio.value === 'all' });
}
$('autostart').onchange = () => post('/api/autostart', { enabled: $('autostart').checked });
$('quit').onclick = () => post('/api/quit');

const events = new EventSource('/settings/events');
events.onmessage = (e) => {
  state = JSON.parse(e.data);
  document.querySelector('main').hidden = false;
  $('offline').hidden = true;
  render();
};
events.onerror = () => {
  document.querySelector('main').hidden = true;
  $('offline').hidden = false;
};
