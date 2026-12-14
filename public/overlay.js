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
  if (options.hide_names) return { li, img };
  const user = document.createElement('div');
  user.className = classes(
    'Voice_user__8fGwX', options.small_avatars && 'Voice_smallAvatarUser__pIEbt', 'voice_username',
  );
  const name = document.createElement('span');
  name.className = 'Voice_name__TALd9';
  Object.assign(name.style, nameStyle);
  user.append(name);
  li.append(user);
  return { li, img, name };
}

// 変わったところだけ書き換える。発話のたびに画像を読み直したり、CSS のアニメーションを止めたりしないため
function setAttribute(element, name, value) {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

function updateRow({ li, img, name }, member) {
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
  ));
  setAttribute(li, 'data-userid', member.id);
  setAttribute(img, 'class', classes(
    'Voice_avatar__htiqH',
    member.speaking && 'Voice_avatarSpeaking__lE+4m',
    options.small_avatars && 'Voice_smallAvatarAvatar__gX9I5',
    'voice_avatar',
  ));
  setAttribute(img, 'src', avatarUrl(member));
  setAttribute(img, 'alt', '');
  if (name && name.textContent !== member.name) name.textContent = member.name;
}

function render(members) {
  const shown = members
    .filter((member) => !options.limit_speaking || member.speaking)
    .sort((a, b) => {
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
    updateRow(row, member);
    if (list.children[i] !== row.li) list.insertBefore(row.li, list.children[i] ?? null);
  });
}

const events = new EventSource('/events');
events.onmessage = (e) => render(JSON.parse(e.data));
events.onerror = () => render([]); // 切れている間は古い参加者を残さない。再接続は自動
