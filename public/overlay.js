// 配信に映すページ。要素・クラス名・style は StreamKit と同じにする (index.html の説明を参照)

const DEFAULTS = {
  text_color: '#ffffff',
  text_size: 14,
  text_outline_color: '#000000',
  text_outline_size: 0,
  text_shadow_color: '#000000',
  text_shadow_size: 0,
  bg_color: '#1e2124',
  bg_opacity: 0.95,
  bg_shadow_color: '#000000',
  bg_shadow_size: 0,
  limit_speaking: false,
  small_avatars: false,
  hide_names: false,
  streamer_avatar_first: false,
};

// StreamKit の URL の ? 以降と同じ指定を受け付ける
function readOptions(search) {
  const options = { ...DEFAULTS };
  for (const [key, value] of new URLSearchParams(search)) {
    if (value === 'true' || value === 'false') options[key] = value === 'true';
    else if (!Number.isNaN(Number(value))) options[key] = Number(value);
    else if (/^(#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})|[a-z0-9_-]{2,32})$/i.test(value)) options[key] = value;
  }
  return options;
}

function rgba(color, opacity) {
  const hex = String(color).replace(/^#/, '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.substring(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
}

const options = readOptions(location.search);
// StreamKit にない指定。only: その人だけを映す / preview: 設定画面の中の見本
const params = new URLSearchParams(location.search);
const only = params.get('only');
const isPreview = params.has('preview');

const list = document.querySelector('ul');
const rows = new Map();

const nameStyle = {
  color: options.text_color,
  fontSize: `${options.text_size}px`,
  WebkitTextStroke: options.text_outline_size > 0 ? `${options.text_outline_size}px ${options.text_outline_color}` : '',
  textShadow: options.text_shadow_size > 0 ? `1px 1px ${options.text_shadow_size}px ${options.text_shadow_color}` : '',
  boxShadow: options.bg_shadow_size > 0 ? `1px 1px ${options.bg_shadow_size}px ${options.bg_shadow_color}` : '',
  backgroundColor: rgba(options.bg_color, options.bg_opacity),
};

const classes = (...names) => names.filter(Boolean).join(' ');

function avatarUrl({ id, avatar, discriminator }) {
  return avatar
    ? `https://cdn.discordapp.com/avatars/${id}/${avatar}.jpg`
    : `https://cdn.discordapp.com/embed/avatars/${Number(discriminator) % 5}.png`;
}

function createRow() {
  const li = document.createElement('li');
  const img = document.createElement('img');
  li.append(img);
  // 話し終わったら、今の1往復が終わって元の位置に戻ったところで止める。途中で止めると位置が飛ぶ
  img.addEventListener('animationiteration', () => {
    if (!li.classList.contains('wrapper_speaking')) li.classList.remove('vo_moving');
  });
  if (options.hide_names) return { li, img };
  const user = document.createElement('div');
  user.className = classes(
    'Voice_user__8fGwX', options.small_avatars && 'Voice_smallAvatarUser__pIEbt', 'voice_username',
  );
  const name = document.createElement('span');
  name.className = 'Voice_name__TALd9';
  user.append(name);
  li.append(user);
  return { li, img, name };
}

// 発話のたびに読み込みを待たないよう、登録された画像は先に読んでおく
const preloaded = new Map();

let mouthOpen = true; // 口パクの今の状態

/** 登録された画像があればそれを、なければ Discord のアイコンを返す */
function imageUrl(member, look) {
  if (!member.images) return avatarUrl(member);
  const { idle, speaking, muted } = member.images;
  for (const name of [idle, speaking, muted]) {
    if (name && !preloaded.has(name)) preloaded.set(name, Object.assign(new Image(), { src: `/images/${name}` }));
  }
  const isMuted = member.mute || member.self_mute || member.deaf || member.self_deaf;
  const showSpeaking = member.speaking && (mouthOpen || !look?.lipSync);
  const name = (isMuted && muted) || (showSpeaking && speaking) || idle;
  return name ? `/images/${name}` : avatarUrl(member);
}

// 変わったところだけ書き換える。発話のたびに画像を読み直したり、CSS のアニメーションを止めたりしないため
function setAttribute(element, name, value) {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

function updateRow({ li, img, name }, member, look) {
  const hasMotion = look && look.motion !== 'none';
  setAttribute(li, 'class', classes(
    'Voice_voiceState__OCoZh',
    options.small_avatars && 'Voice_smallAvatar__tPOas',
    member.mute && 'mute',
    member.deaf && 'deaf',
    member.self_mute && 'self_mute',
    member.self_deaf && 'self_deaf',
    member.speaking && 'wrapper_speaking',
    member.owner && 'is_widget_owner',
    'voice_state',
    // ここから下は StreamKit にないクラス。画像を登録した人と、「見た目」の動きを使うときにだけ付ける
    member.images && 'vo_has_image',
    member.images?.speaking && 'vo_has_speaking_image',
    hasMotion && (member.speaking || li.classList.contains('vo_moving')) && 'vo_moving',
  ));
  setAttribute(li, 'data-userid', member.id);
  setAttribute(img, 'class', classes(
    'Voice_avatar__htiqH',
    member.speaking && 'Voice_avatarSpeaking__lE+4m',
    options.small_avatars && 'Voice_smallAvatarAvatar__gX9I5',
    'voice_avatar',
  ));
  setAttribute(img, 'src', imageUrl(member, look));
  setAttribute(img, 'alt', '');
  if (!name) return;
  if (name.textContent !== member.name) name.textContent = member.name;
  // 「見た目」を使うときは、要素に直接書くと CSS が負けるので書かない
  if (look) name.removeAttribute('style');
  else if (!name.hasAttribute('style')) Object.assign(name.style, nameStyle);
}

/** 設定画面の「見た目」を、body のクラスと CSS の変数にする。使わないときは何も付けない */
function applyLook(look) {
  if (!look) {
    if (document.body.hasAttribute('class')) {
      document.body.removeAttribute('class');
      document.body.getAttribute('style'); // Chromium では、先に読まないと空の style が残る
      document.body.removeAttribute('style');
    }
    return;
  }
  setAttribute(document.body, 'class', classes(
    'vo_look',
    `vo_direction_${look.direction}`,
    `vo_align_${look.align}`,
    `vo_shape_${look.shape}`,
    `vo_motion_${look.motion}`,
    `vo_silent_${look.silent}`,
    look.outline && 'vo_outline',
    `vo_name_${look.names ? look.nameStyle : 'none'}`,
  ));
  const variables = {
    size: `${look.size}px`,
    gap: `${look.gap}px`,
    outline: look.outlineColor,
    speed: `${look.speed}s`,
    'name-color': look.nameColor,
    'name-back': rgba(look.nameBackColor, look.nameBackOpacity / 100),
    'name-size': `${look.nameSize}px`,
    'name-x': `${look.nameX}px`,
    'name-y': `${look.nameY}px`,
  };
  for (const [key, value] of Object.entries(variables)) document.body.style.setProperty(`--vo-${key}`, value);
}

function render({ members, look }) {
  applyLook(look);
  const speakingOnly = options.limit_speaking || look?.silent === 'hide';
  const shown = members
    .filter((member) => (!speakingOnly || member.speaking) && (!only || member.id === only))
    .sort((a, b) => {
      // 順番を決めた人が先。ほかの人は StreamKit と同じ並べ方
      if (a.order !== b.order) return (a.order ?? Infinity) - (b.order ?? Infinity);
      if (options.streamer_avatar_first && a.owner !== b.owner) return a.owner ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  const ids = new Set(shown.map((member) => member.id));
  for (const [id, row] of rows) {
    if (ids.has(id)) continue;
    row.li.remove();
    rows.delete(id);
  }
  shown.forEach((member, i) => {
    if (!rows.has(member.id)) rows.set(member.id, createRow());
    const row = rows.get(member.id);
    updateRow(row, member, look);
    if (list.children[i] !== row.li) list.insertBefore(row.li, list.children[i] ?? null);
  });
}

let state = { members: [], look: null };
function update() {
  render(isPreview ? previewState(state) : state);
  if (isPreview) fitPreview();
}

// 設定画面の見本。通話中ならその参加者、そうでなければ仮の参加者を出す。クリックで「話している」を切り替える
const previewSpeaking = new Map();
function previewState({ members, look }) {
  const sample = (id, name) => ({ id, name, avatar: null, discriminator: id, images: null, order: null });
  const people = members.length ? members : [sample('1', 'ユーザー 1'), sample('2', 'ユーザー 2'), sample('3', 'ユーザー 3')];
  return {
    look,
    members: people.map((member, i) => ({ ...member, speaking: previewSpeaking.get(member.id) ?? (member.speaking || i === 0) })),
  };
}
// 大きな立ち絵でも全体が見えるように縮める
function fitPreview() {
  const root = document.getElementById('root');
  root.style.zoom = 1;
  const { scrollHeight } = document.documentElement;
  root.style.zoom = Math.min(1, innerHeight / scrollHeight);
}
if (isPreview) {
  list.addEventListener('load', fitPreview, true); // 画像の大きさは読み込むまで分からない
  list.addEventListener('click', (e) => {
    const li = e.target.closest('li');
    if (!li) return;
    previewSpeaking.set(li.dataset.userid, !li.classList.contains('wrapper_speaking'));
    update();
  });
}

setInterval(() => {
  if (!state.look?.lipSync) return;
  mouthOpen = !mouthOpen;
  update();
}, 160);

const events = new EventSource('/events');
events.onmessage = (e) => {
  state = JSON.parse(e.data);
  update();
};
events.onerror = () => {
  state = { members: [], look: state.look }; // 切れている間は古い参加者を残さない。再接続は自動
  update();
};
