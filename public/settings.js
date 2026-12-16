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
  if (button.classList.contains('copied')) return; // 表示を戻す前に押されても、元の文字を失わない
  const before = [...button.childNodes];
  await navigator.clipboard.writeText(text);
  // 押せない見た目 (disabled) にすると失敗したように見えるので、成功の色にする
  button.replaceChildren(icon('check'), 'コピーしました');
  button.classList.add('copied');
  setTimeout(() => {
    button.replaceChildren(...before);
    button.classList.remove('copied');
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

// マウスで操作している間は、フォーカスの枠を出さない (CSS の .pointer)
document.addEventListener('pointerdown', () => document.documentElement.classList.add('pointer'), true);
// 画面の撮影 (Win+Shift+S) などで枠が出ないよう、フォーカスを動かすキーだけを数える
const MOVE_KEYS = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', ' ', 'Enter']);
document.addEventListener('keydown', (e) => {
  if (MOVE_KEYS.has(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) document.documentElement.classList.remove('pointer');
}, true);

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
  // 押すと、その他タブの接続の欄を開く
  $('chips').replaceChildren(...state.connections.map(({ user, status, channel }) => element('button', { className: 'chip', title: 'Discordとの接続', onclick: () => selectTab('other') },
    ...userAvatar(user),
    element('span', { className: `dot ${status}`, role: 'img', ariaLabel: STATUS[status] }),
    element('strong', { text: user?.name ?? 'Discord' }),
    element('span', { className: 'sub', text: status === 'connected' ? (channel?.name ?? '未参加') : STATUS[status] }))));

  $('connections').replaceChildren(...state.connections.map(({ user, status, channel }) => element('li', {},
    ...userAvatar(user),
    element('div', {},
      element('div', {},
        element('strong', { text: user?.name ?? 'Discord' }),
        element('span', { className: 'status' }, element('span', { className: `dot ${status}` }), STATUS[status])),
      element('div', {
        className: 'sub',
        text: channel ? `${channel.serverName ?? ''} / ${channel.name}` : 'ボイスチャットに参加していません',
      })))));
  $('connectionSection').hidden = needsClientId();
  $('other').classList.toggle('setup', needsClientId());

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
const editPerson = ({ id, label }, patch) => post('/api/person', { id, label, patch });

// 並び順は「参加中」と「設定済みのユーザー」のそれぞれの中で変える。変えると、見えている全員の順番を保存する
const groupOf = (person) => state.people.filter((p) => p.inCall === person.inCall);

function saveOrder(ids) {
  const labels = new Map(state.people.map((p) => [p.id, p.label]));
  return post('/api/order', { people: ids.map((id) => ({ id, label: labels.get(id) })) });
}

function moveWithin(id, index) {
  const person = state.people.find((p) => p.id === id);
  const group = groupOf(person).map((p) => p.id).filter((other) => other !== id);
  group.splice(Math.max(0, Math.min(index, group.length)), 0, id);
  const others = state.people.filter((p) => p.inCall !== person.inCall).map((p) => p.id);
  return saveOrder(person.inCall ? [...group, ...others] : [...others, ...group]);
}

function openEditor(id) {
  selectTab('people');
  if (editor?.id !== id) editor = createEditor(id);
  renderPeople();
  editor.root.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  editor.root.querySelector('input[type=text]').focus({ preventScroll: true });
}

// カードのドラッグで並べ替える。離すまでは画面の上だけで動かす
let dragging = null;

function dragCard(root, id) {
  root.addEventListener('dragstart', (e) => e.preventDefault()); // 画像そのもののドラッグを止める
  root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.eye')) return;
    const start = { x: e.clientX, y: e.clientY };
    const move = (e) => {
      if (!dragging) {
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) return;
        dragging = { id, list: root.parentElement };
        root.classList.add('dragging');
        document.body.classList.add('sorting');
      }
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.card');
      if (!target || target === root || target.parentElement !== dragging.list) return;
      const rect = target.getBoundingClientRect();
      const after = e.clientY > rect.bottom ? true : e.clientY < rect.top ? false : e.clientX > rect.left + rect.width / 2;
      dragging.list.insertBefore(root, after ? target.nextSibling : target);
    };
    const end = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      if (!dragging) return;
      const { list } = dragging;
      dragging = null;
      root.classList.remove('dragging');
      document.body.classList.remove('sorting');
      // 離したときのクリックで編集欄が開かないようにする
      const stop = (e) => e.stopPropagation();
      root.addEventListener('click', stop, true);
      setTimeout(() => root.removeEventListener('click', stop, true));
      const index = [...list.querySelectorAll(':scope > .card')].indexOf(root);
      const before = groupOf(state.people.find((p) => p.id === id)).findIndex((p) => p.id === id);
      if (index === before) renderPeople();
      else moveWithin(id, index).then((ok) => ok || renderPeople()); // 保存した結果が届くと、その順に並ぶ
    };
    // カードを動かすと要素のポインターキャプチャが外れるので、画面全体で追う
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  });
}

// 右クリックのメニュー。カードとプレビューのアイコンで開く
const menu = element('div', { className: 'menu', role: 'menu', hidden: true });
document.body.append(menu);

let menuOpener = null;

// プレビューでの発話の見せ方。全体はデモ (ランダムに話す) か実際の通話かを選び、ブラウザに覚えておく。
// 人ごとの固定は保存せず、この画面を開いている間だけ使う
const previewSpeaking = new Map(); // id → 'on' | 'off'。ないときは全体の設定に従う
let previewSource = localStorage.getItem('previewSource') === 'real' ? 'real' : 'random';
// 固定しない人は、全体の設定 (デモか実際の通話) に従う
const SPEAKING_MODES = { on: '話している', off: '話していない', auto: '固定しない' };
// 別ウィンドウのプレビューとは、同じ名前のチャンネルでやり取りする。設定画面を開き直してもつながる
const previewChannel = new BroadcastChannel('voice-overlay-preview');
// プレビューの大きさ。OBS のブラウザソースと同じ幅と高さを入れると、同じ範囲が映る。null なら枠いっぱい
const PREVIEW_SIZE = { min: 100, max: 3840 };
const validSize = (n) => Number.isInteger(n) && n >= PREVIEW_SIZE.min && n <= PREVIEW_SIZE.max;
let previewSize = (() => {
  try {
    const { width, height } = JSON.parse(localStorage.getItem('previewSize'));
    return validSize(width) && validSize(height) ? { width, height } : null;
  } catch {
    return null;
  }
})();
function sendPreviewSpeaking() {
  const message = { type: 'preview', source: previewSource, modes: Object.fromEntries(previewSpeaking) };
  // 大きさを指定したときは OBS と同じに見せるため、はみ出しても縮めない
  $('preview').contentWindow.postMessage({ ...message, fit: !previewSize }, location.origin);
  previewChannel.postMessage({ ...message, background: getComputedStyle($('preview')).background });
}
$('preview').addEventListener('load', sendPreviewSpeaking); // 読み込み直したプレビューにも伝える
radioGroup($('previewSource'), {
  name: 'previewSource',
  choices: { random: 'デモ', real: '実際の通話' },
  onSelect: (value) => {
    previewSource = value;
    localStorage.setItem('previewSource', value);
    sendPreviewSpeaking();
  },
})(previewSource);

// プレビューの背景。ブラウザに覚えておく
const PREVIEW_BACKS = { dark: '暗い背景', light: '明るい背景', checker: '透明（市松模様）' };
const showBack = (value) => {
  $('preview').className = value === 'dark' ? '' : value;
  localStorage.setItem('previewBack', value);
  sendPreviewSpeaking(); // 別ウィンドウの背景もそろえる
};
const savedBack = Object.hasOwn(PREVIEW_BACKS, localStorage.getItem('previewBack')) ? localStorage.getItem('previewBack') : 'dark';
radioGroup($('previewBack'), {
  name: 'previewBack',
  choices: PREVIEW_BACKS,
  onSelect: showBack,
  content: (value, text) => {
    const label = element('span', { className: 'hidden-input', text });
    return [label];
  },
})(savedBack);
for (const label of $('previewBack').children) {
  label.classList.add(label.querySelector('input').value);
  label.title = PREVIEW_BACKS[label.querySelector('input').value];
}
showBack(savedBack);

function openMenu(id, x, y) {
  const person = state?.people.find((p) => p.id === id);
  if (!person) return;
  menuOpener = menu.contains(document.activeElement) ? menuOpener : document.activeElement;
  const group = groupOf(person);
  const index = group.indexOf(person);
  const last = group.length - 1;
  const item = (text, action, disabled = false) =>
    element('button', { role: 'menuitem', text, disabled, onclick: () => { closeMenu(true); action(); } });
  menu.replaceChildren(
    element('div', { className: 'menu-title', text: person.name || person.label }),
    item('設定を開く', () => openEditor(id)),
    item(person.hidden ? '表示する' : '表示しない', () => editPerson(person, { hidden: !person.hidden })),
    element('hr'),
    item('先頭へ移動', () => moveWithin(id, 0), index === 0),
    item('前へ移動', () => moveWithin(id, index - 1), index === 0),
    item('後ろへ移動', () => moveWithin(id, index + 1), index === last),
    item('最後へ移動', () => moveWithin(id, last), index === last),
  );
  // 通話にいない人は、設定を消して一覧から外せる
  if (!person.inCall) {
    menu.append(element('hr'), item('一覧から外す', () => {
      if (confirm(`${person.name || person.label}の設定を消して、一覧から外しますか？`)) post('/api/person/remove', { id });
    }));
  }
  // プレビューに出ている人だけ、発話の見せ方を選べる
  if (person.inCall && !person.hidden) {
    const current = previewSpeaking.get(id) ?? 'auto';
    menu.append(element('hr'), element('div', { className: 'menu-title', text: 'プレビューでの発話' }),
      ...Object.entries(SPEAKING_MODES).map(([mode, text]) => {
        const button = element('button', { role: 'menuitemradio', onclick: () => {
          closeMenu(true);
          if (mode === 'auto') previewSpeaking.delete(id);
          else previewSpeaking.set(id, mode);
          sendPreviewSpeaking();
        } }, icon('check'), text);
        button.ariaChecked = String(mode === current);
        return button;
      }));
  }
  menu.hidden = false;
  const { width, height } = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(4, Math.min(x, innerWidth - width - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, innerHeight - height - 4))}px`;
  menu.querySelector('button:not(:disabled)').focus();
}

/** refocus: フォーカスを、メニューを開く前の場所へ戻す。外側のクリックで閉じたときは戻さない */
function closeMenu(refocus = false) {
  if (menu.hidden) return;
  menu.hidden = true;
  if (refocus && menuOpener?.isConnected) menuOpener.focus({ preventScroll: true });
}

menu.addEventListener('keydown', (e) => {
  const items = [...menu.querySelectorAll('button:not(:disabled)')];
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (step) {
    e.preventDefault();
    items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus();
  } else if (e.key === 'Escape' || e.key === 'Tab') {
    e.preventDefault();
    closeMenu(true);
  }
});
document.addEventListener('pointerdown', (e) => { if (!menu.contains(e.target)) closeMenu(); }, true);
addEventListener('blur', closeMenu); // プレビューの中をクリックしたとき
addEventListener('resize', closeMenu);
document.addEventListener('scroll', closeMenu, true);

// 入力の途中で消えないよう、カードも編集欄も作り直さずに中身だけを変える
const cards = new Map();
let editor = null;

function createCard(id) {
  let person;
  const image = element('img', { className: 'avatar', alt: '' });
  const name = element('span', { className: 'name' });
  const open = element('button', {
    className: 'open',
    onclick: () => {
      const isOpen = editor?.id === id;
      editor = isOpen ? null : createEditor(id);
      renderPeople();
    },
  }, image, name);
  const eye = element('button', { className: 'eye', onclick: () => editPerson(person, { hidden: !person.hidden }) });
  const root = element('div', { className: 'card' }, open, eye);
  root.dataset.id = id;
  dragCard(root, id);
  root.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    // メニューキーや Shift+F10 で開いたとき (button が -1) は、マウスの位置ではなくカードの下に出す
    const rect = root.getBoundingClientRect();
    const fromKey = e.button !== 2;
    openMenu(id, fromKey ? rect.left : e.clientX, fromKey ? rect.bottom : e.clientY);
  });
  return { root, update(next) {
    person = next;
    const src = person.idle ? `/images/${person.idle}` : avatarUrl(person);
    if (image.getAttribute('src') !== src) image.src = src;
    name.textContent = person.name || person.label;
    name.title = person.name ? `${person.name}（${person.label}）` : person.label;
    open.ariaExpanded = String(editor?.id === id);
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
  const upload = async (image) => {
    const response = await fetch('/api/image', { method: 'POST', body: image }).catch(() => null);
    $('imageError').textContent = response?.ok
      ? ''
      : '画像を登録できませんでした。20MB以下のPNG・JPEG・GIF・WebPを選択してください。';
    if (response?.ok) editPerson(getPerson(), { [key]: await response.text() });
  };
  file.onchange = () => {
    const [image] = file.files;
    file.value = '';
    if (image) upload(image);
  };
  const remove = element('button', {
    className: 'remove',
    ariaLabel: `${label}の画像を削除`,
    onclick: () => editPerson(getPerson(), { [key]: '' }),
  }, icon('x'));
  // 画像のファイルを枠にドロップしても登録できる
  const hint = element('span', { className: 'drop-hint' }, icon('upload'), element('span', { text: 'ここにドロップ' }));
  const box = element('label', {}, view, file, hint);
  const hasFiles = (e) => e.dataTransfer?.types.includes('Files');
  box.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    box.classList.add('dropping');
  });
  // 枠の中の画像などへ移っただけのときは、枠から出たことにしない
  box.addEventListener('dragleave', (e) => {
    if (!box.contains(e.relatedTarget)) box.classList.remove('dropping');
  });
  box.addEventListener('drop', (e) => {
    box.classList.remove('dropping');
    if (!hasFiles(e)) return;
    e.preventDefault();
    const [image] = e.dataTransfer.files;
    if (image) upload(image);
  });
  const root = element('div', { className: 'slot' }, box, remove, label);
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
  const avatar = element('img', { className: 'avatar', alt: '' });
  const titleText = element('span');
  const title = element('span', { className: 'editor-title' }, avatar, titleText);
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

  const index = () => groupOf(person).indexOf(person);
  const left = element('button', { className: 'button', onclick: () => moveWithin(id, index() - 1) }, icon('chevron-left'), '前へ');
  const right = element('button', { className: 'button', onclick: () => moveWithin(id, index() + 1) }, '後ろへ', icon('chevron-right'));
  const speakFor = element('select', { ariaLabel: '発話の連動', onchange: () => editPerson(person, { speakFor: speakFor.value }) });
  const shown = element('input', { type: 'checkbox', onchange: () => editPerson(person, { hidden: !shown.checked }) });
  const speakHint = element('p', { className: 'sub hint' });
  // 縁取り・光・波紋の色。決めていない人は、デザインの色を使う
  const swatch = element('span', { className: 'swatch' });
  const code = element('span', { className: 'code' });
  // 決めていない人は、色コードの代わりに「デザインの色」と出し、決めた色と見分けられるようにする
  const showColor = (value, own) => {
    swatch.style.background = value;
    code.textContent = own ? value.toUpperCase() : 'デザインの色';
  };
  const color = element('input', {
    type: 'color',
    ariaLabel: '縁取り・光の色',
    oninput: () => {
      showColor(color.value, true);
      editPerson(person, { outlineColor: color.value });
    },
  });
  const colorReset = element('button', { className: 'button', onclick: () => editPerson(person, { outlineColor: '' }) }, icon('undo-2'), 'デザインの色に戻す');
  const colorLabel = element('span', { text: '縁取り・光の色' });
  const colorField = element('div', { className: 'row' }, element('label', { className: 'color' }, color, swatch, code), colorReset);
  const copy = element('button', {
    className: 'button',
    onclick: () => copyText(copy, `${location.origin}/?only=${id}`),
  }, icon('link'), 'この人だけを表示するURL');

  const root = element('div', { className: 'editor' },
    element('div', { className: 'editor-head' }, title, close),
    element('div', { className: 'fields' },
      element('span', { text: '表示' }), element('label', { className: 'switch' }, shown, 'オーバーレイに表示する'),
      element('span', { text: '表示名' }), name,
      element('span', { text: '画像' }), element('div', { className: 'slots' }, ...slots.map((s) => s.root)),
      element('span', { text: '並び順' }), element('div', { className: 'row' }, left, right),
      colorLabel, colorField,
      element('span', { text: '発話の連動' }), element('div', {},
        speakFor, speakHint),
      element('span', { text: '個別表示' }), element('div', {}, copy)));

  return { id, root, update(next) {
    person = next;
    titleText.textContent = person.label;
    const src = person.idle ? `/images/${person.idle}` : avatarUrl(person);
    if (avatar.getAttribute('src') !== src) avatar.src = src;
    speakHint.textContent = `${person.label}が話している間、選んだユーザーが話しているように表示します。読み上げbotの声を、聞き専の人の声として見せたいときに使います。`;
    shown.checked = !person.hidden;
    name.placeholder = person.label;
    if (document.activeElement !== name) name.value = person.name;
    for (const slot of slots) slot.update();
    // 選べるのは自分以外の人。選んだ人が一覧から消えても、選択は残して見せる
    const choices = [['', 'なし'], ...state.people.filter((p) => p.id !== id).map((p) => [p.id, p.name || p.label])];
    if (person.speakFor && !choices.some(([value]) => value === person.speakFor)) choices.push([person.speakFor, '（不明なユーザー）']);
    const key = JSON.stringify(choices);
    if (speakFor.dataset.choices !== key) {
      speakFor.dataset.choices = key;
      speakFor.replaceChildren(...choices.map(([value, text]) => element('option', { value, text })));
    }
    if (document.activeElement !== speakFor) speakFor.value = person.speakFor;
    // 色を使うのは、カスタマイズで縁取り・光・波紋のどれかを使うときだけ
    const look = state.look;
    colorLabel.hidden = colorField.hidden = !(look.enabled && (look.outline || look.glow || look.motion === 'ripple'));
    if (document.activeElement !== color) color.value = person.outlineColor || look.outlineColor;
    showColor(color.value, document.activeElement === color || !!person.outlineColor);
    colorReset.hidden = !person.outlineColor;
    left.disabled = index() === 0;
    right.disabled = index() === groupOf(person).length - 1;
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
  if (dragging) return; // 離したあとにそろえる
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
  $('resetOrder').hidden = !state.people.some((p) => p.order !== null);
}

// ---- デザイン ----

// 選択肢の図。40 x 40。主役は塗り、脇役は薄い塗りで描き、線は使わない
const person = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
// 中心が (20, 20) の輪。fill-rule="evenodd" で内側を抜く
const ring = (r1, r2) => `M20 ${20 - r2}a${r2} ${r2} 0 1 0 0 ${r2 * 2}a${r2} ${r2} 0 1 0 0 ${-r2 * 2}zM20 ${20 - r1}a${r1} ${r1} 0 1 0 0 ${r1 * 2}a${r1} ${r1} 0 1 0 0 ${-r1 * 2}z`;
const bar = (x, y, w, h = 5) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" opacity=".4"/>`;
const FIGURES = {
  direction: {
    column: [8, 20, 32].map((y) => person(10, y, 5) + bar(18, y - 2.5, 18)).join(''),
    row: [7, 20, 33].map((x) => person(x, 16, 5) + bar(x - 5, 25, 10)).join(''),
  },
  // 小さく出すので、枠と中身の帯だけで描く
  align: Object.fromEntries(Object.entries({ top: 7, center: 15, bottom: 23 }).map(([value, y]) => [value,
    `<rect x="3" y="3" width="34" height="34" rx="7" opacity=".3"/><rect x="10" y="${y}" width="20" height="10" rx="3"/>`])),
  justify: Object.fromEntries(Object.entries({ left: 7, center: 15, right: 23 }).map(([value, x]) => [value,
    `<rect x="3" y="3" width="34" height="34" rx="7" opacity=".3"/><rect x="${x}" y="10" width="10" height="20" rx="3"/>`])),
  shape: {
    circle: person(20, 20, 14),
    rounded: '<rect x="6" y="6" width="28" height="28" rx="7"/>',
    square: '<rect x="6" y="6" width="28" height="28"/>',
    tall: '<rect x="11" y="3" width="18" height="34"/>',
    standing: `${person(20, 10, 8)}<path d="M8 38V30a10 10 0 0 1 24 0v8z"/>`,
  },
  motion: {
    none: person(20, 20, 11),
    blink: `<circle cx="20" cy="20" r="17" opacity=".25"/>${person(20, 20, 11)}`,
    bounce: `${person(20, 13, 11)}<ellipse cx="20" cy="35" rx="9" ry="2.5" opacity=".4"/>`,
    // ゆらゆらは、傾けた形と反対に傾けた薄い形を重ねる
    sway: '<rect x="12" y="8" width="16" height="24" rx="8" opacity=".3" transform="rotate(14 20 36)"/><rect x="12" y="8" width="16" height="24" rx="8" transform="rotate(-14 20 36)"/>',
    // もこもこは、横に膨らんだ形と縦に伸びた薄い形を重ねる
    puff: '<ellipse cx="20" cy="20" rx="10" ry="14" opacity=".3"/><ellipse cx="20" cy="22" rx="14" ry="11"/>',
    // 波紋は、すき間をあけた太い輪を外ほど薄く重ねる。点滅 (光の円) と見分けられるようにする
    ripple: `${person(20, 20, 8)}<path fill-rule="evenodd" d="${ring(11, 14)}" opacity=".5"/><path fill-rule="evenodd" d="${ring(16.5, 19.5)}" opacity=".22"/>`,
    zoomIn: `${person(20, 20, 11)}<path d="M3 3h8L3 11zM37 3v8L29 3zM3 37v-8l8 8zM37 37h-8l8-8z" opacity=".4"/>`,
    // 乱ズームは、外向きと内向きの矢印を交互に置いて、拡大と縮小をくり返すことを表す
    zoom: `${person(20, 20, 11)}<path d="M3 3h8L3 11zM37 37h-8l8-8zM28 4l8 8h-8zM4 28h8v8z" opacity=".4"/>`,
  },
  // 名前の帯を主役にして、アイコンは薄く描く
  namePlace: {
    right: `<circle cx="11" cy="20" r="8" opacity=".4"/><rect x="21" y="16.5" width="16" height="7" rx="2"/>`,
    below: `<circle cx="20" cy="14" r="8" opacity=".4"/><rect x="11" y="26" width="18" height="7" rx="2"/>`,
    inside: `<circle cx="20" cy="20" r="16" opacity=".4"/><path d="M5.61 27A16 16 0 0 0 34.39 27Z"/>`,
    around: `<circle cx="20" cy="20" r="16" opacity=".4"/><path d="M6.89 29.18A16 16 0 0 0 33.11 29.18L28.19 25.74A10 10 0 0 1 11.81 25.74Z"/>`,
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
// 名前をアイコンに重ねているか
const onIcon = (look) => look.namePlace === 'inside' || look.namePlace === 'around';

const LOOK_GROUPS = {
  レイアウト: [
    ['並び', [{ key: 'direction', choices: { column: '縦並び', row: '横並び' }, small: true }]],
    ['縦の位置', [{ key: 'align', choices: { top: '上', center: '中央', bottom: '下' }, small: true }]],
    ['横の位置', [{ key: 'justify', choices: { left: '左', center: '中央', right: '右' }, small: true }]],
    ['画像の形', [{ key: 'shape', choices: { circle: '丸', rounded: '角丸四角', square: '四角', tall: '縦長', standing: '立ち絵' } }]],
    ['大きさ', [{ key: 'size', min: 20, max: 800, unit: 'px' }]],
    ['間隔', [{ key: 'gap', min: 0, max: 100, unit: 'px' }]],
    ['全体の倍率', [{ key: 'scale', min: 0.5, max: 3, step: 0.1, unit: '倍' }]],
  ],
  発話中の表示: [
    ['動き', [{ key: 'motion', choices: { none: 'なし', blink: '点滅', bounce: 'ぴょこぴょこ', sway: 'ゆらゆら', puff: 'もこもこ', ripple: '波紋', zoomIn: 'ズーム', zoom: '乱ズーム' } }]],
    ['動きの速さ', [{ key: 'speed', min: 0.2, max: 2, step: 0.1, unit: '秒' }], (look) => look.motion !== 'none'],
    ['縁取り・光', [
      { key: 'outline', toggle: '縁取り' },
      { key: 'glow', toggle: '光らせる' },
      // 波紋もこの色で描く
      { key: 'outlineColor', color: true, when: (look) => look.outline || look.glow || look.motion === 'ripple' },
    ]],
    ['縁取りの太さ', [{ key: 'outlineWidth', min: 1, max: 10, unit: 'px' }], (look) => look.outline],
    ['光の大きさ', [{ key: 'glowSize', min: 0.5, max: 3, step: 0.1, unit: '倍' }], (look) => look.glow],
    ['話し終わりの余韻', [{ key: 'speakHold', min: 0, max: 1, step: 0.1, unit: '秒' }], undefined, '話し終えてから、指定した時間は話している表示を続けます。言葉の切れ目で、縁取りや動きが途切れるのを防ぎます。'],
    // 口パクとフェードは同時に使えないので、1つの選択肢にする
    ['発話中の画像', [{
      key: 'imageSwitch',
      choices: { cut: 'すぐ切り替え', fade: 'フェード', lipSync: '口パク' },
      read: (look) => (look.lipSync ? 'lipSync' : look.imageFade ? 'fade' : 'cut'),
      write: (value) => ({ lipSync: value === 'lipSync', imageFade: value === 'fade' }),
    }], undefined, '発話中の画像を登録したユーザーに使われます。'],
    ['表示する人', [{ key: 'visible', choices: { all: '全員', speaking: '話している人のみ', latest: '最新の発話者のみ' } }], undefined, '「最新の発話者のみ」は、話している人のうち、最後に話し始めた1人だけを表示します。'],
    ['話していない人', [{ key: 'silent', choices: { show: 'そのまま', dim: '暗くする', translucent: '半透明' } }], (look) => look.visible === 'all'],
  ],
  'ミュート・入退室': [
    ['ミュートの表示', [{ key: 'muteIcon', toggle: true }]],
    ['入退室のフェード', [{ key: 'enterFade', toggle: true }]],
  ],
  名前: [
    ['名前の表示', [{ key: 'names', toggle: true }]],
    ['配置', [{ key: 'namePlace', choices: { right: '横', below: '縦', inside: '帯', around: '円弧' } }], (look) => look.names, '「円弧」は、画像の形が丸のときだけ使えます。'],
    ['スタイル', [{ key: 'nameStyle', choices: { rounded: '角丸背景', capsule: 'カプセル型背景', outline: '文字の縁取り', text: '文字のみ' } }], (look) => look.names],
    ['フォント', [{ key: 'nameFont', font: true }], (look) => look.names && state.canListFonts],
    // アイコンに重ねるときは、帯ごと大きさを変えるので % で指定する
    ['文字', [
      { key: 'nameColor', color: true },
      { key: 'nameSize', min: 8, max: 60, unit: 'px', when: (look) => !onIcon(look) },
      { key: 'nameInnerScale', min: 50, max: 200, step: 5, unit: '%', when: onIcon },
    ], (look) => look.names],
    ['背景・縁取り', [{ key: 'nameBackColor', color: true }], (look) => look.names && look.nameStyle !== 'text'],
    ['不透明度', [{ key: 'nameBackOpacity', min: 0, max: 100, unit: '%' }], (look) => look.names && look.nameStyle !== 'text'],
    ['位置（左右）', [{ key: 'nameX', min: -200, max: 200, unit: 'px' }], (look) => look.names && !(look.namePlace === 'around' && look.shape === 'circle')],
    ['位置（上下）', [{ key: 'nameY', min: -200, max: 200, unit: 'px' }], (look) => look.names && !(look.namePlace === 'around' && look.shape === 'circle')],
  ],
};

// つまみを動かしている間は、続けて届く変更をまとめて送る
let pendingLook = {};
let lookTimer = null;
function editLook(patch) {
  Object.assign(pendingLook, patch);
  lookTimer ??= setTimeout(flushLook, 80);
}
/** まだ送っていない変更を、すぐに送る */
function flushLook() {
  clearTimeout(lookTimer);
  lookTimer = null;
  if (!Object.keys(pendingLook).length) return Promise.resolve(true);
  const patch = pendingLook;
  pendingLook = {};
  return post('/api/look', patch);
}

// ---- フォント ----

const FONT_SAMPLE = 'あいう 漢字 Abc 123';
const DEFAULT_FONT = '標準（gg sans）';
const fontStack = (name) => (name ? `"${name}", "gg sans"` : '"gg sans"');

/** ブラウザがそのフォントで描けるか。代わりのフォントを変えても幅が変わらなければ、そのフォントで描いている */
const measure = document.createElement('canvas').getContext('2d');
function canUseFont(name) {
  const width = (fallback) => {
    measure.font = `600 40px "${name}", ${fallback}`;
    return measure.measureText(FONT_SAMPLE).width;
  };
  const mono = width('monospace');
  return mono === width('serif') && mono === width('fantasy');
}

/** PC に入っているフォントから、見本を見ながら選ぶ。一覧は初めて開いたときに読み込む */
function createFontPicker(onSelect) {
  let current = '';
  let options = null;
  const currentName = element('span', { className: 'font-current' });
  const toggle = element('button', {
    type: 'button',
    className: 'button font-button',
    ariaExpanded: 'false',
    onclick: () => (panel.hidden ? open() : close()),
  }, currentName, icon('chevron-right'));
  const search = element('input', { type: 'search', placeholder: 'フォント名で絞り込み', ariaLabel: 'フォント名で絞り込み', autocomplete: 'off', oninput: () => filter() });
  const list = element('div', { className: 'font-list', role: 'listbox', ariaLabel: 'フォント' });
  const status = element('p', { className: 'sub font-status' });
  const panel = element('div', { className: 'font-panel', hidden: true }, search, list, status);
  const root = element('div', { className: 'font-picker' }, toggle, panel);

  const option = (name) => {
    const button = element('button', {
      type: 'button',
      role: 'option',
      className: 'font-option',
      onclick: () => {
        onSelect(name);
        show(name);
        close();
        toggle.focus();
      },
    }, element('span', { className: 'font-name', text: name || DEFAULT_FONT }), element('span', { className: 'font-sample', text: FONT_SAMPLE }));
    button.style.fontFamily = fontStack(name);
    button.dataset.name = name;
    return button;
  };
  const mark = () => {
    for (const button of options ?? []) button.ariaSelected = String(button.dataset.name === current);
  };
  const filter = () => {
    const word = search.value.trim().toLowerCase();
    let count = 0;
    for (const button of options ?? []) {
      button.hidden = button.dataset.unusable === 'true' || (Boolean(word) && !button.dataset.name.toLowerCase().includes(word));
      if (!button.hidden) count++;
    }
    if (options) status.textContent = count ? '' : '見つかりません。';
  };
  async function load() {
    status.textContent = '読み込み中…';
    const response = await fetch('/api/fonts').catch(() => null);
    if (!response?.ok) {
      status.textContent = 'フォントの一覧を読み込めませんでした。';
      return;
    }
    const names = (await response.json()).sort((a, b) => a.localeCompare(b, 'ja'));
    options = [option(''), ...names.map(option)];
    list.replaceChildren(...options);
    mark();
    filter();
    // ブラウザで使えないフォントは、出してから少しずつ確かめて隠す。全部を先に確かめると数秒待たせる
    const rest = options.slice(1);
    for (let i = 0; i < rest.length; i += 40) {
      await new Promise((resolve) => setTimeout(resolve));
      for (const button of rest.slice(i, i + 40)) button.dataset.unusable = String(!canUseFont(button.dataset.name));
      filter();
    }
  }
  // 開くたびに絞り込みを解き、選んでいるフォントを見せる
  function open() {
    panel.hidden = false;
    toggle.ariaExpanded = 'true';
    search.value = '';
    search.focus();
    if (!options) return load();
    filter();
    options.find((button) => button.dataset.name === current)?.scrollIntoView({ block: 'nearest' });
  }
  function close() {
    panel.hidden = true;
    toggle.ariaExpanded = 'false';
  }
  function show(name) {
    current = name;
    currentName.textContent = name || DEFAULT_FONT;
    currentName.style.fontFamily = fontStack(name);
    mark();
  }
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panel.hidden) {
      e.stopPropagation();
      close();
      toggle.focus();
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (!panel.hidden && !root.contains(e.target)) close();
  });
  show('');
  return { root, update: (value) => { if (value !== current) show(value); } };
}

/** 大きな図の選択肢 (tile) は、見た目の違いを図で伝えたい項目だけに使う。small は図を小さくして横に並べる */
function createLookControl(title, { key, choices, small, write, toggle, color, font, min, max, step = 1, unit }) {
  const onSelect = (value) => editLook(write ? write(value) : { [key]: value });
  if (font) return createFontPicker(onSelect);
  if (choices) {
    const hasFigure = Object.hasOwn(FIGURES, key);
    const tile = hasFigure && !small;
    const root = element('div', { className: tile ? 'tiles' : 'segment', role: 'radiogroup', ariaLabel: title });
    const update = radioGroup(root, {
      name: key,
      choices,
      onSelect,
      className: tile ? 'tile' : '',
      content: (value, text) => (hasFigure ? [figure(key, value), text] : [text]),
    });
    return { root, update };
  }
  if (toggle) {
    const input = element('input', { type: 'checkbox', ariaLabel: toggle === true ? title : toggle, onchange: () => onSelect(input.checked) });
    const root = element('label', { className: 'switch' }, input, toggle === true ? '' : toggle);
    return { root, update: (value) => { input.checked = value; } };
  }
  if (color) {
    // ブラウザの色の部品は見た目をそろえられないので、透明にして色見本と色コードの上に重ねる
    const swatch = element('span', { className: 'swatch' });
    const code = element('span', { className: 'code' });
    const input = element('input', { type: 'color', ariaLabel: `${title}の色`, oninput: () => { show(input.value); onSelect(input.value); } });
    const show = (value) => {
      swatch.style.background = value;
      code.textContent = value.toUpperCase();
    };
    return { root: element('label', { className: 'color' }, input, swatch, code), update: (value) => {
      if (document.activeElement !== input) input.value = value;
      show(input.value);
    } };
  }
  // つまみと数値の欄は、どちらを動かしてももう一方が追いつく
  const number = element('input', {
    type: 'number',
    min,
    max,
    step,
    ariaLabel: `${title}の値`,
    onchange: () => {
      const value = Math.min(max, Math.max(min, Math.round(number.valueAsNumber / step) * step));
      if (Number.isNaN(value)) return show();
      range.value = value;
      show();
      onSelect(range.valueAsNumber);
    },
  });
  const range = element('input', {
    type: 'range',
    min,
    max,
    step,
    ariaLabel: title,
    oninput: () => {
      show();
      onSelect(range.valueAsNumber);
    },
  });
  const show = () => {
    number.value = range.value;
    range.style.setProperty('--fill', `${((range.valueAsNumber - min) / (max - min)) * 100}%`);
  };
  const root = element('div', { className: 'slider' }, range, element('span', { className: 'number' }, number, element('span', { text: unit })));
  return { root, update: (value) => {
    if (document.activeElement !== range && document.activeElement !== number) range.value = value;
    show();
  } };
}

const lookUpdates = [];
for (const [groupTitle, rows] of Object.entries(LOOK_GROUPS)) {
  const fields = element('div', { className: 'fields' });
  for (const [title, controls, when = () => true, hint] of rows) {
    const label = element('span', { text: title });
    const content = element('div', { className: 'row' });
    for (const control of controls) {
      const { root, update } = createLookControl(title, control);
      content.append(root);
      lookUpdates.push((look) => {
        update(control.read ? control.read(look) : look[control.key]);
        if (control.when) root.hidden = !control.when(look);
      });
    }
    lookUpdates.push((look) => {
      label.hidden = !when(look);
      content.hidden = label.hidden;
    });
    if (hint) content.append(element('p', { className: 'sub hint', text: hint }));
    fields.append(label, content);
  }
  $('lookFields').append(element('h3', { className: 'group-title', text: groupTitle }), fields);
}

const updateLookMode = radioGroup($('lookMode'), {
  name: 'lookMode',
  choices: { off: '標準', on: 'カスタマイズ' }, // 標準は StreamKit Overlay と同じ見た目
  onSelect: (value) => editLook({ enabled: value === 'on' }),
});

// 組み込みのプリセット。書いていない項目は初期値にする
const PRESETS = {
  // 標準 (StreamKit Overlay と同じ見た目) と紛らわしくないように、「デフォルト」とは呼ばない
  基本: {},
  横並び: { direction: 'row', shape: 'rounded', gap: 12, nameStyle: 'capsule', namePlace: 'below' },
  立ち絵: { direction: 'row', align: 'bottom', shape: 'standing', size: 300, outline: false, glow: true, motion: 'bounce', imageFade: true, enterFade: true, namePlace: 'below' },
  発話者のみ: { size: 80, motion: 'bounce', visible: 'speaking', enterFade: true },
  コンパクト: { size: 32, gap: 4, nameStyle: 'outline', nameSize: 12 },
};

// プリセットの図。40 x 40。ほかの選択肢の図と同じく、主役は塗り、脇役は薄い塗りで描く
const PRESET_FIGURES = {
  基本: [8, 20, 32].map((y) => person(10, y, 5) + bar(18, y - 2.5, 18)).join(''),
  横並び: [4, 15.5, 27].map((x) => `<rect x="${x}" y="11" width="9" height="9" rx="2.5"/>${bar(x, 24, 9, 4)}`).join(''),
  立ち絵: [8, 20, 32].map((x) => `${person(x, 17, 3.5)}<rect x="${x - 4}" y="22" width="8" height="14" rx="3"/>`).join(''),
  発話者のみ: `<circle cx="20" cy="17" r="13" opacity=".25"/>${person(20, 17, 9)}${bar(12, 32, 16)}`,
  コンパクト: [6, 13, 20, 27, 34].map((y) => person(12, y, 2.8) + bar(17, y - 1.5, 13, 3)).join(''),
};

const sameLook = (a, b) => Object.keys(state.defaultLook).every((key) => key === 'enabled' || a[key] === b[key]);

// 押し間違えても戻せるように、適用してからしばらくは「取り消す」を出す
let lookBeforePreset = null;
let undoTimer = null;
/** 今のデザインが、組み込みのプリセットとも保存したプリセットとも違うか。違うなら、プリセットを押すと失われる */
// まだ送っていない変更も含めた、今のデザイン
const currentLook = () => ({ ...state.look, ...pendingLook });

function isUnsavedLook() {
  const look = currentLook();
  const builtIn = Object.values(PRESETS).map((preset) => ({ ...state.defaultLook, ...preset, scale: look.scale }));
  const saved = state.presets.map(({ look: savedLook }) => ({ ...state.defaultLook, ...savedLook }));
  return ![...builtIn, ...saved].some((other) => sameLook(look, other));
}

// 同じ内容のプリセットが複数あるときは、最後に選んだか保存したものだけを選択中にする
let chosenPreset = null;
function applyPreset(key, look) {
  if (!sameLook(currentLook(), look) && isUnsavedLook()) confirmPreset(key, look);
  else applyPresetNow(key, look);
}

// 保存していないデザインがあるときは、プリセットを適用する前に保存するか聞く
let pendingPreset = null;
function confirmPreset(key, look) {
  pendingPreset = { key, look };
  $('presetDialogTitle').textContent = `「${key.slice(key.indexOf(':') + 1)}」に切り替えますか？`;
  $('dialogPresetName').value = '';
  $('dialogError').textContent = '';
  $('presetDialog').showModal();
  $('dialogPresetName').focus();
}
function applyPendingPreset() {
  const { key, look } = pendingPreset;
  pendingPreset = null;
  $('presetDialog').close();
  applyPresetNow(key, look);
}
$('presetDialogForm').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('dialogPresetName').value.trim();
  if (!name) {
    $('dialogError').textContent = '名前を入力してください。';
    return $('dialogPresetName').focus();
  }
  if (await flushLook() && await post('/api/preset', { action: 'save', name })) applyPendingPreset();
  else $('dialogError').textContent = '保存できませんでした。プリセットは20個まで保存できます。';
};
$('dialogDiscard').onclick = applyPendingPreset;
$('dialogCancel').onclick = () => $('presetDialog').close();
$('presetDialog').onclose = () => { pendingPreset = null; };

function applyPresetNow(key, look) {
  chosenPreset = key;
  lookBeforePreset = currentLook();
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => {
    lookBeforePreset = null;
    renderLook();
  }, 10000);
  editLook({ ...look, enabled: true });
  renderPresets();
}

function presetButton(name, look, onDelete) {
  const root = element('span', { className: 'preset' }, element('button', { type: 'button', text: name, onclick: () => applyPreset(`saved:${name}`, look) }));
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

/** 組み込みのプリセットは、図で見た目を伝える */
function presetTile(name, look) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 40 40');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = PRESET_FIGURES[name];
  return element('button', { type: 'button', className: 'tile', onclick: () => applyPreset(`builtIn:${name}`, look) }, svg, name);
}

const buttonKey = (button) => button.ariaLabel || button.textContent;

function renderPresets() {
  // 押した直後に作り直すとキーボードの位置が失われるので、同じボタンにフォーカスを戻す
  const focused = $('presetArea').contains(document.activeElement) ? buttonKey(document.activeElement) : null;
  const builtIn = Object.entries(PRESETS).map(([name, preset]) =>
    presetTile(name, { ...state.defaultLook, ...preset, scale: state.look.scale }));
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
  const entries = [
    ...Object.keys(PRESETS).map((name, i) => [`builtIn:${name}`, builtIn[i], { ...state.defaultLook, ...PRESETS[name], scale: state.look.scale }]),
    ...state.presets.map(({ name, look }, i) => [`saved:${name}`, saved[i], { ...state.defaultLook, ...look }]),
  ];
  const matches = entries.filter(([, , look]) => sameLook(state.look, look));
  const current = matches.find(([key]) => key === chosenPreset) ?? matches[0];
  for (const [, el] of entries) el.ariaCurrent = String(el === current?.[1]);
  // 保存したプリセットは名前で選ぶので、図の下に別の行で並べる
  $('presets').replaceChildren(...builtIn);
  $('savedPresets').replaceChildren(...saved, save, undo);
  if (focused) [...$('presetArea').querySelectorAll('button')].find((b) => buttonKey(b) === focused && !b.hidden)?.focus();
}
$('presetForm').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('presetName').value.trim();
  if (await flushLook() && await post('/api/preset', { action: 'save', name })) {
    chosenPreset = `saved:${name}`;
    $('presetName').value = '';
    $('presetForm').hidden = true;
    renderPresets();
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
  $('cssNote').textContent = state.look.enabled
    ? 'このアプリによるカスタマイズを利用する場合、StreamKit Overlay用のカスタムCSSは消去してください。'
    : 'StreamKit Overlayと同じデザインで表示します。StreamKit Overlay用のカスタムCSSがそのまま使えます。';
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
$('obsGuide').append(icon('external-link'));
$('copy').append(icon('copy'), 'コピー');
// コピーした範囲が分かるように、URLを選択した状態にする
$('copy').onclick = async () => {
  await copyText($('copy'), $('url').value);
  $('url').focus();
  $('url').select();
};
$('reconnect').append(icon('refresh-cw'), '再接続');
$('reconnect').onclick = () => post('/api/reconnect');
$('openFolder').append(icon('folder-open'), '設定フォルダを開く');
$('openFolder').onclick = () => post('/api/folder');

// 設定の書き出しと読み込み
let transferTimer = 0;
function showTransferResult(text, good) {
  clearTimeout(transferTimer);
  $('transferResult').textContent = text;
  $('transferResult').className = good ? 'good' : 'bad';
  if (good) transferTimer = setTimeout(() => { $('transferResult').textContent = ''; }, 4000);
}
$('exportSettings').append(icon('download'), '書き出す');
$('exportSettings').onclick = async () => {
  const response = await fetch('/api/export').catch(() => null);
  if (!response?.ok) return showTransferResult('書き出せませんでした。', false);
  const url = URL.createObjectURL(await response.blob());
  const date = new Date().toLocaleDateString('sv-SE').replaceAll('-', ''); // 20261216 の形
  element('a', { href: url, download: `voice-overlay-settings-${date}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};
$('importSettings').append(icon('upload'), '読み込む');
$('importSettings').onclick = () => $('importFile').click();
let importing = null; // 読み込もうとしているファイルの中身
$('importFile').onchange = async () => {
  const [file] = $('importFile').files;
  $('importFile').value = '';
  if (!file) return;
  let data = null;
  try {
    data = JSON.parse(await file.text());
  } catch {}
  if (data?.format !== 'voice-overlay-settings') {
    return showTransferResult('このアプリで書き出したファイルではありません。', false);
  }
  $('transferResult').textContent = '';
  importing = data;
  const presets = Array.isArray(data.presets) ? data.presets.length : 0;
  const people = data.people && typeof data.people === 'object' ? Object.keys(data.people).length : 0;
  const parts = [
    ['look', data.look && (presets ? `デザインと保存したプリセット（${presets}個）` : 'デザイン')],
    ['people', people && `ユーザーごとの設定（${people}人）`],
    ['servers', typeof data.showAllServers === 'boolean' && '表示するサーバー'],
  ].filter(([, text]) => text);
  $('importParts').replaceChildren(...parts.map(([value, text]) => element('label', {},
    element('input', { type: 'checkbox', value, checked: true, onchange: updateImportButton }), text)));
  $('importError').textContent = '';
  updateImportButton();
  $('importDialog').showModal();
};
function updateImportButton() {
  $('importConfirm').disabled = !$('importParts').querySelector(':checked');
}
$('importDialogForm').onsubmit = async (e) => {
  e.preventDefault();
  const parts = Object.fromEntries([...$('importParts').querySelectorAll(':checked')].map((input) => [input.value, true]));
  if (!await post('/api/import', { data: importing, parts })) {
    $('importError').textContent = '読み込めませんでした。ファイルが壊れているか、保存できるプリセットの数（20個）を超えています。';
    return;
  }
  $('importDialog').close();
  showTransferResult('読み込みました。', true);
};
$('importCancel').onclick = () => $('importDialog').close();
$('importDialog').onclose = () => { importing = null; };
$('quit').append(icon('power'), '終了');
$('quit').onclick = () => post('/api/quit');
$('autostart').onchange = () => post('/api/autostart', { enabled: $('autostart').checked });
$('clientForm').onsubmit = async (e) => {
  e.preventDefault();
  const ok = await post('/api/settings', { clientId: $('clientId').value.trim() });
  $('clientError').textContent = ok ? '' : 'Client IDは数字のみで入力してください。';
};

$('resetOrder').onclick = () => post('/api/order', { people: [] });

// プレビューの大きさと表示倍率を、見出しの横にいつも出す。
// 倍率は、見本が立ち絵などを縮めた倍率と、指定した大きさを枠に収めるために縮めた倍率を掛けたもの
let previewZoom = 1;
let previewScale = 1;
function showPreviewSize() {
  const frame = $('preview');
  const size = previewSize ?? { width: frame.clientWidth, height: frame.clientHeight };
  // 入力している途中の欄は書き換えない
  if (document.activeElement !== $('previewWidth')) $('previewWidth').value = size.width;
  if (document.activeElement !== $('previewHeight')) $('previewHeight').value = size.height;
  $('previewZoom').textContent = `${Math.round(previewScale * previewZoom * 100)}%`;
  $('previewAuto').hidden = !previewSize;
}
function layoutPreview() {
  const stage = $('previewStage');
  const frame = $('preview');
  stage.classList.toggle('fixed', !!previewSize);
  if (previewSize) {
    const { width, height } = previewSize;
    previewScale = Math.min(1, stage.clientWidth / width, stage.clientHeight / height);
    Object.assign(frame.style, {
      width: `${width}px`,
      height: `${height}px`,
      left: `${(stage.clientWidth - width * previewScale) / 2}px`,
      top: `${(stage.clientHeight - height * previewScale) / 2}px`,
      transform: `scale(${previewScale})`,
    });
  } else {
    previewScale = 1;
    frame.removeAttribute('style');
  }
  showPreviewSize();
}
function setPreviewSize(size) {
  previewSize = size;
  if (size) localStorage.setItem('previewSize', JSON.stringify(size));
  else localStorage.removeItem('previewSize');
  layoutPreview();
  sendPreviewSpeaking();
}
for (const input of [$('previewWidth'), $('previewHeight')]) {
  Object.assign(input, PREVIEW_SIZE);
  input.onchange = () => {
    const [width, height] = [$('previewWidth'), $('previewHeight')]
      .map((field) => Math.min(PREVIEW_SIZE.max, Math.max(PREVIEW_SIZE.min, Math.round(Number(field.value)) || PREVIEW_SIZE.min)));
    setPreviewSize({ width, height });
  };
}
$('previewAuto').onclick = () => setPreviewSize(null);
new ResizeObserver(layoutPreview).observe($('previewStage'));
layoutPreview();

// 別ウィンドウで開く。窓の中の大きさは、指定した大きさか、今のプレビューの大きさにする
$('previewPopup').append(icon('external-link'));
$('previewPopup').onclick = () => {
  const { width, height } = previewSize ?? { width: $('preview').clientWidth, height: $('preview').clientHeight };
  open('/?preview=1', 'voice-overlay-preview', `popup,width=${width},height=${height}`);
};

// プレビューでクリックした人の編集欄を開き、右クリックでメニューを出す。ドラッグで並べ替える
function fromPreview(data, inFrame) {
  // 別ウィンドウが開いたら、今の見せ方を伝える
  if (data?.type === 'ready') return sendPreviewSpeaking();
  // 大きな立ち絵などで見本を縮めているときの倍率を受け取る
  if (data?.type === 'zoom' && typeof data.value === 'number') {
    if (!inFrame) return;
    previewZoom = data.value;
    showPreviewSize();
    return;
  }
  if (!state?.people.some((p) => p.id === data?.id)) return;
  if (data.type === 'edit') {
    openEditor(data.id);
    if (!inFrame) focus();
  }
  if (data.type === 'move') {
    // 見本の上で、誰の前か後ろに落としたかを受け取る
    const person = state.people.find((p) => p.id === data.id);
    const ids = groupOf(person).map((p) => p.id).filter((id) => id !== person.id);
    const target = ids.indexOf(data.before ?? data.after);
    if (target >= 0) moveWithin(person.id, data.before ? target : target + 1);
  }
  // メニューはこの画面に出すので、枠の中のプレビューからだけ受け取る。枠を縮めているときは位置も縮める
  if (data.type === 'menu' && inFrame) {
    const frame = $('preview').getBoundingClientRect();
    openMenu(data.id, frame.left + data.x * previewScale, frame.top + data.y * previewScale);
  }
}
addEventListener('message', (e) => {
  if (e.origin === location.origin && e.source === $('preview').contentWindow) fromPreview(e.data, true);
});
previewChannel.onmessage = (e) => fromPreview(e.data, false);

const events = new EventSource('/settings/events');
// 通話にいない人も、ユーザー ID を入れて追加し、前もって設定できるようにする
let addedId = null; // 追加して、一覧に出たら編集欄を開く人
function closeAddPerson() {
  $('addPersonForm').hidden = true;
  $('addPersonOpen').hidden = false;
  $('addPersonError').textContent = '';
}
$('addPersonOpen').onclick = () => {
  $('addPersonForm').hidden = false;
  $('addPersonOpen').hidden = true;
  $('addPersonId').value = '';
  $('addPersonName').value = '';
  $('addPersonId').focus();
};
$('addPersonCancel').onclick = closeAddPerson;
$('addPersonForm').onsubmit = async (e) => {
  e.preventDefault();
  const id = $('addPersonId').value.trim();
  if (!/^\d{15,22}$/.test(id)) {
    $('addPersonError').textContent = 'ユーザーIDは数字のみで入力してください。';
    return;
  }
  closeAddPerson();
  if (state.people.some((p) => p.id === id)) return openEditor(id); // もう一覧にいる人は、その人の編集欄を開く
  addedId = id;
  if (!await post('/api/person', { id, label: $('addPersonName').value.trim() || id, patch: { added: true } })) {
    addedId = null;
    $('addPersonError').textContent = '追加できませんでした。';
  }
};
function openAdded() {
  if (!addedId || !state.people.some((p) => p.id === addedId)) return;
  const id = addedId;
  addedId = null;
  openEditor(id);
}

// 画像の枠の外にファイルを落としたときに、ブラウザがそのファイルを開いて設定画面から離れないようにする
for (const type of ['dragover', 'drop']) {
  addEventListener(type, (e) => {
    if (e.dataTransfer?.types.includes('Files') && !e.defaultPrevented) e.preventDefault();
  });
}

// ファイルをページの上にドラッグしている間だけ、画像の枠を目立たせる。
// dragover はカーソルが止まっていても続けて届くので、途切れたらページの外へ出たか、ドラッグをやめたとみなす
let draggingTimer = 0;
const endDragging = () => {
  clearTimeout(draggingTimer);
  document.documentElement.classList.remove('dragging-files');
};
addEventListener('dragover', (e) => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  document.documentElement.classList.add('dragging-files');
  clearTimeout(draggingTimer);
  draggingTimer = setTimeout(endDragging, 300);
});
addEventListener('drop', endDragging);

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
  openAdded();
  renderLook();
  renderServers();
  if (document.activeElement !== $('clientId')) $('clientId').value = state.clientId;
  $('autostartRow').hidden = state.autostart === null;
  $('openFolder').hidden = !state.canOpenFolder;
  $('autostart').checked = Boolean(state.autostart);
};
events.onerror = () => {
  document.querySelector('main').hidden = true;
  $('chips').hidden = true;
  $('offline').hidden = false;
};
