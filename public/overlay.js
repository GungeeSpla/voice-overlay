// 配信に映すページ。要素・クラス名・style は StreamKit と同じにする (index.html の説明を参照)
import { icon } from './icons.js';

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
// StreamKit にない指定。only: その人だけを映す / preset: 保存したデザインで映す / preview: 設定画面の中の見本
const params = new URLSearchParams(location.search);
const only = params.get('only');
const isPreview = params.has('preview');
// 設定画面の枠の中の見本か、別ウィンドウで開いた見本か。別ウィンドウとはチャンネルでやり取りする
const inFrame = parent !== window;
const previewChannel = isPreview && !inFrame ? new BroadcastChannel('voice-overlay-preview') : null;
const tellSettings = (message) => (previewChannel ? previewChannel.postMessage(message) : parent.postMessage(message, location.origin));
const preset = params.get('preset');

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

// 乱ズーム (motion: 'zoom'): 話している間、一定の間隔で拡大率を100%から140%の間でばらばらに選び直す。間はつながず、飛ぶように切り替える
// 間隔は「動きの速さ」の18分の1 (初期値の0.6秒なら約33ミリ秒、1秒に30回)。話し終えたらすぐ100%に戻す
let zoomLook = null;
let zoomFrame = null;
const zoomNext = new WeakMap();
function zoomStep(now) {
  zoomFrame = null;
  if (zoomLook?.motion !== 'zoom') return;
  for (const img of document.querySelectorAll('.Voice_avatar__htiqH')) {
    if (!img.parentNode.classList.contains('vo_moving')) {
      if (zoomNext.has(img)) {
        zoomNext.delete(img);
        img.style.setProperty('--vo-zoom', '0');
      }
      continue;
    }
    if (now < (zoomNext.get(img) ?? 0)) continue;
    zoomNext.set(img, now + (zoomLook.speed * 1000) / 18);
    img.style.setProperty('--vo-zoom', (Math.random() * 0.4).toFixed(3));
  }
  zoomFrame = requestAnimationFrame(zoomStep);
}

// もこもこ (motion: 'puff'): 話している間、大きさ (100〜112%) と縦横の比率を不規則に選び直し、なめらかにつなぐ。
// 声に合わせて膨らんでいるように見せる。選び直す間隔は「動きの速さ」の4分の1前後で、人ごとにばらばら。話し終えたら元の大きさへなめらかに戻す
let puffLook = null;
let puffFrame = null;
let puffLast = 0;
const puffs = new WeakMap(); // li → { x, y, targetX, targetY, next }
function puffStep(now) {
  puffFrame = null;
  if (puffLook?.motion !== 'puff') return;
  const elapsed = Math.min(100, now - (puffLast || now));
  puffLast = now;
  const interval = (puffLook.speed * 1000) / 4;
  const follow = 1 - Math.exp(-elapsed / (interval / 2.5)); // 目標の大きさへ近づく割合
  for (const li of list.children) {
    const moving = li.classList.contains('vo_moving');
    let puff = puffs.get(li);
    if (!puff) {
      if (!moving) continue;
      puff = { x: 1, y: 1, targetX: 1, targetY: 1, next: 0 };
      puffs.set(li, puff);
    }
    if (!moving) {
      [puff.targetX, puff.targetY] = [1, 1];
    } else if (now >= puff.next) {
      const grow = Math.random() * 0.12;
      const stretch = (Math.random() - 0.5) * 0.08; // 縦に伸びると横は縮む
      [puff.targetX, puff.targetY] = [1 + grow - stretch, 1 + grow + stretch];
      puff.next = now + interval * (0.5 + Math.random());
    }
    puff.x += (puff.targetX - puff.x) * follow;
    puff.y += (puff.targetY - puff.y) * follow;
    if (!moving && Math.abs(puff.x - 1) < 0.002 && Math.abs(puff.y - 1) < 0.002) {
      puffs.delete(li);
      li.style.removeProperty('--vo-puff-x');
      li.style.removeProperty('--vo-puff-y');
      continue;
    }
    li.style.setProperty('--vo-puff-x', puff.x.toFixed(4));
    li.style.setProperty('--vo-puff-y', puff.y.toFixed(4));
  }
  puffFrame = requestAnimationFrame(puffStep);
}

// 話し終わりの余韻 (look.speakHold 秒)。Discord の「話している」は言葉の切れ目や息継ぎのたびに途切れるので、
// 話し終えてもしばらくは話していることにして、縁取りや動きがそのたびに止まらないようにする。ミュートしたときはすぐ止める
const speakEnded = new Map(); // id → 話し終えた時刻
const wasSpeaking = new Set();
let holdTimer = null;
function holdSpeaking(members, look) {
  const hold = (look?.speakHold ?? 0) * 1000;
  const now = performance.now();
  let next = Infinity;
  const held = members.map((member) => {
    if (member.speaking) {
      wasSpeaking.add(member.id);
      speakEnded.delete(member.id);
      return member;
    }
    if (wasSpeaking.delete(member.id)) speakEnded.set(member.id, now);
    const end = (speakEnded.get(member.id) ?? -Infinity) + hold;
    if (now < end && !member.mute && !member.self_mute) {
      next = Math.min(next, end);
      return { ...member, speaking: true };
    }
    speakEnded.delete(member.id);
    return member;
  });
  clearTimeout(holdTimer);
  if (next < Infinity) holdTimer = setTimeout(update, next - now + 10); // 余韻が終わったら描き直す
  return held;
}

// 口パク。口を開ける・閉じるの1回の長さは MOUTH_MS。区切りは人ごとに話し始めた時刻から数える。
// 全員で同じ区切りを使うと、話し始めや話し終わりが区切りの直前のとき、開けた口や閉じた口が一瞬だけ見えてしまう。
// 話し終えても、口を開けていればその1回を、続けて口を閉じる1回も最後まで続ける。その間にまた話し始めたら、同じ区切りのまま続ける。
// ミュートしたときはすぐ閉じる
const MOUTH_MS = 160;
const mouths = new Map(); // id → { started: 口を動かし始めた時刻, stopped: 話し終えた時刻 (話している間は null) }
let mouthTimer = null;
function moveMouths(members, look) {
  clearTimeout(mouthTimer);
  if (!look?.lipSync) {
    mouths.clear();
    return members;
  }
  const now = performance.now();
  const ids = new Set(members.map((member) => member.id));
  for (const id of mouths.keys()) if (!ids.has(id)) mouths.delete(id);
  let next = Infinity;
  const moved = members.map((member) => {
    const muted = member.mute || member.self_mute || member.deaf || member.self_deaf;
    let mouth = mouths.get(member.id);
    if (muted || (!mouth && !member.speaking)) {
      mouths.delete(member.id);
      return member;
    }
    if (!mouth) mouths.set(member.id, mouth = { started: now, stopped: null });
    if (member.speaking) mouth.stopped = null;
    else mouth.stopped ??= now;
    const step = Math.floor((now - mouth.started) / MOUTH_MS);
    const mouthOpen = step % 2 === 0;
    // 話し終えたあとに口を開ける回が来たら、そこで止める。閉じる回は、また話し始めたときのために最後まで続ける
    if (mouthOpen && mouth.stopped !== null && mouth.started + step * MOUTH_MS > mouth.stopped) {
      mouths.delete(member.id);
      return member;
    }
    next = Math.min(next, mouth.started + (step + 1) * MOUTH_MS);
    return { ...member, mouthOpen };
  });
  if (next < Infinity) mouthTimer = setTimeout(update, next - now + 1); // 次の区切りで描き直す
  return moved;
}

// 1往復ごとに元の位置へ戻る動き。話し終えても、今の1往復が終わるまでは続ける
const LOOPING = new Set(['blink', 'bounce', 'sway', 'ripple']);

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

/** 登録された画像があればそれを、なければ Discord のアイコンを返す */
function imageUrl(member, look) {
  if (!member.images) return avatarUrl(member);
  const { idle, speaking, muted } = member.images;
  for (const name of [idle, speaking, muted]) {
    if (name && !preloaded.has(name)) preloaded.set(name, Object.assign(new Image(), { src: `/images/${name}` }));
  }
  const isMuted = member.mute || member.self_mute || member.deaf || member.self_deaf;
  const showSpeaking = look?.lipSync ? member.mouthOpen : member.speaking;
  const name = (isMuted && muted) || (showSpeaking && speaking) || idle;
  return name ? `/images/${name}` : avatarUrl(member);
}

// 変わったところだけ書き換える。発話のたびに画像を読み直したり、CSS のアニメーションを止めたりしないため
function setAttribute(element, name, value) {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

/** ミュート中の人のアイコンに印を重ねる。使わないときは要素を置かない */
function updateMuteIcon(row, member, look) {
  const isDeaf = member.deaf || member.self_deaf;
  const isMuted = isDeaf || member.mute || member.self_mute;
  const iconName = look?.muteIcon && isMuted ? (isDeaf ? 'headphone-off' : 'mic-off') : null;
  if (row.muteIcon?.dataset.icon === iconName) return;
  row.muteIcon?.remove();
  row.muteIcon = null;
  if (!iconName) return;
  row.muteIcon = Object.assign(document.createElement('span'), { className: 'vo_mute_icon' });
  row.muteIcon.dataset.icon = iconName;
  row.muteIcon.append(icon(iconName));
  row.img.after(row.muteIcon);
}

// 名前を丸いアイコンの縁に沿わせる。下半分の弧に、左から右へ読めるように並べる
const SVG = 'http://www.w3.org/2000/svg';
const placeOf = (look) => (look.namePlace === 'around' && look.shape !== 'circle' ? 'inside' : look.namePlace);

function updateNameRing(row, member, look) {
  const around = row.name && look?.names && placeOf(look) === 'around'; // URL で名前を隠しているときは出さない
  if (!around) {
    row.ring?.remove();
    row.ring = null;
    row.ringKey = null;
    return;
  }
  const key = [member.id, member.name, look.size, look.scale, look.nameInnerScale, look.nameStyle, look.nameFont].join('\n');
  if (row.ringKey === key) return;
  row.ringKey = key;
  row.ring?.remove();
  const size = look.size * look.scale;
  const center = size / 2;
  // 帯の太さはアイコンの大きさの20%を基準に、文字の大きさの設定と同じ比率で広げる。外側は枠にぴったり合わせる
  // radius は帯の中心 (文字の中心) が通る円
  const thickness = Math.min(size * 0.2 * (look.nameInnerScale / 100), size * 0.45);
  const fontSize = thickness * 0.6;
  const radius = center - thickness / 2;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'vo_name_ring');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('aria-hidden', 'true');
  const back = document.createElementNS(SVG, 'path');
  back.setAttribute('class', 'vo_ring_back');
  back.setAttribute('stroke-width', thickness);
  back.setAttribute('stroke-linecap', look.nameStyle === 'capsule' ? 'round' : 'butt');
  if (look.nameStyle === 'outline' || look.nameStyle === 'text') back.setAttribute('display', 'none');
  const text = document.createElementNS(SVG, 'g');
  text.setAttribute('stroke-width', 4 * look.scale);
  svg.append(back, text);
  row.ring = svg;
  row.ringSize = { center, radius, fontSize, thickness, name: member.name };
  row.img.after(svg);
  layoutRing(row);
}

/**
 * 名前を1文字ずつ弧の上に置き、中心の方へ向けて回す。帯は名前の長さに合わせて、下側の中央から両側へ伸ばし、端は中心に向かって切る。
 * 帯は150度までで、それより長い名前は字を小さくする。
 * textPath を使うと、きつい弧では濁点などが文字から離れてしまうので、文字 (書記素) ごとに置く
 */
const RING_ANGLE = (150 / 180) * Math.PI;
const graphemes = new Intl.Segmenter('ja', { granularity: 'grapheme' });
function layoutRing(row) {
  const { center, radius, fontSize, thickness, name } = row.ringSize;
  const group = row.ring.querySelector('g');
  const chars = [...graphemes.segment(name)].map(({ segment }) => {
    const text = document.createElementNS(SVG, 'text');
    text.setAttribute('font-size', fontSize);
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('dominant-baseline', 'central');
    text.textContent = segment;
    return text;
  });
  group.replaceChildren(...chars);
  let widths = chars.map((text) => text.getComputedTextLength());
  let length = widths.reduce((sum, width) => sum + width, 0);
  const max = RING_ANGLE * radius * 0.85;
  if (length > max) {
    // 字の形を崩さないように、詰めずに小さくする
    const ratio = max / length;
    for (const text of chars) text.setAttribute('font-size', fontSize * ratio);
    widths = widths.map((width) => width * ratio);
    length = max;
  }
  // 左端から順に置く。下側の弧を左から右へ進むと、角度は小さくなる
  let along = 0;
  chars.forEach((text, i) => {
    const angle = Math.PI / 2 + (length / 2 - (along + widths[i] / 2)) / radius;
    along += widths[i];
    const x = center + radius * Math.cos(angle);
    const y = center + radius * Math.sin(angle);
    text.setAttribute('x', x);
    text.setAttribute('y', y);
    text.setAttribute('transform', `rotate(${((angle - Math.PI / 2) * 180) / Math.PI} ${x} ${y})`);
  });
  const back = row.ring.querySelector('.vo_ring_back');
  // 丸い端は線の外に出るので、その分だけ短く描いて、見た目の長さを合わせる
  const capAngle = back.getAttribute('stroke-linecap') === 'round' ? thickness / radius : 0;
  const angle = Math.min(RING_ANGLE, (length + thickness * 1.2) / radius) - capAngle;
  const point = (a) => `${center + radius * Math.cos(a)} ${center + radius * Math.sin(a)}`;
  back.setAttribute('d', `M ${point(Math.PI / 2 + angle / 2)} A ${radius} ${radius} 0 0 0 ${point(Math.PI / 2 - angle / 2)}`);
}

/** アイコンの中に置いた名前が帯の幅に収まらないときは、収まるまで字を小さくする */
function fitName({ name }) {
  const user = name.parentNode;
  // StreamKit と同じ要素にしておくため、使わないときは style 属性ごと消す
  const clear = () => {
    if (!user.hasAttribute('style')) return;
    user.style.removeProperty('--vo-name-fit');
    if (!user.style.length) user.removeAttribute('style');
  };
  if (!document.body.classList.contains('vo_place_inside')) return clear();
  user.style.setProperty('--vo-name-fit', '1');
  const style = getComputedStyle(name);
  const room = name.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const range = document.createRange();
  range.selectNodeContents(name);
  const width = range.getBoundingClientRect().width / (name.getBoundingClientRect().width / name.offsetWidth || 1);
  if (width > room && room > 0) user.style.setProperty('--vo-name-fit', (room / width).toFixed(3));
  else clear();
}

// 字体が後から読み込まれると文字の長さが変わるので、測り直す
document.fonts.addEventListener('loadingdone', () => {
  for (const row of rows.values()) {
    if (row.ring) layoutRing(row);
    if (row.name) fitName(row);
  }
});

const FADE = 200;
const MOVE = 300;

/** 切り替わる前の画像を上に重ねて、薄くしていく */
function fadeImage({ li, img }) {
  const old = img.cloneNode();
  old.classList.add('vo_fading');
  Object.assign(old.style, {
    left: `${img.offsetLeft}px`, top: `${img.offsetTop}px`, width: `${img.offsetWidth}px`, height: `${img.offsetHeight}px`,
  });
  li.append(old);
  // ぴょこぴょこの途中でも位置がずれないように、動きの進み具合をそろえる
  const [motion] = img.getAnimations().filter((a) => a instanceof CSSAnimation);
  const [oldMotion] = old.getAnimations().filter((a) => a instanceof CSSAnimation);
  if (motion && oldMotion) oldMotion.currentTime = motion.currentTime;
  old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE, fill: 'forwards' });
  setTimeout(() => old.remove(), FADE);
}

function updateRow(row, member, look) {
  const { li, img, name } = row;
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
    // ズーム・乱ズーム・もこもこは往復しないので、話し終わったらすぐ止める (もこもこは overlay.js がなめらかに戻す)
    hasMotion && (member.speaking || (LOOPING.has(look.motion) && li.classList.contains('vo_moving'))) && 'vo_moving',
  ));
  setAttribute(li, 'data-userid', member.id);
  setAttribute(img, 'class', classes(
    'Voice_avatar__htiqH',
    member.speaking && 'Voice_avatarSpeaking__lE+4m',
    options.small_avatars && 'Voice_smallAvatarAvatar__gX9I5',
    'voice_avatar',
  ));
  const src = imageUrl(member, look);
  if (look?.imageFade && !look.lipSync && img.complete && img.hasAttribute('src') && img.getAttribute('src') !== src) fadeImage(row);
  setAttribute(img, 'src', src);
  setAttribute(img, 'alt', '');
  // ユーザーごとの縁取り・光の色。標準の見た目では StreamKit と同じにするため付けない
  if (look && member.outlineColor) li.style.setProperty('--vo-outline', member.outlineColor);
  else li.style.removeProperty('--vo-outline');
  if (!li.style.length && li.hasAttribute('style')) {
    li.getAttribute('style'); // Chromium では、先に読まないと空の style が残る
    li.removeAttribute('style');
  }
  updateMuteIcon(row, member, look);
  updateNameRing(row, member, look);
  if (!name) return;
  if (name.textContent !== member.name) name.textContent = member.name;
  // 「見た目」を使うときは、要素に直接書くと CSS が負けるので書かない
  if (look) name.removeAttribute('style');
  else if (!name.hasAttribute('style')) Object.assign(name.style, nameStyle);
  fitName(row);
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
    `vo_justify_${look.justify}`,
    `vo_shape_${look.shape}`,
    `vo_motion_${look.motion}`,
    `vo_silent_${look.silent}`,
    look.outline && 'vo_outline',
    look.glow && 'vo_glow',
    look.imageFade && 'vo_image_fade',
    look.enterFade && 'vo_enter_fade',
    `vo_name_${look.names ? look.nameStyle : 'none'}`,
    look.names && `vo_place_${placeOf(look)}`,
    (look.names ? placeOf(look) === 'below' || (placeOf(look) !== 'right' && look.direction === 'row') : look.direction === 'row') && 'vo_stack',
  ));
  const variables = {
    scale: look.scale,
    size: `${look.size * look.scale}px`,
    gap: `${look.gap * look.scale}px`,
    outline: look.outlineColor,
    'outline-width': `${look.outlineWidth * look.scale}px`,
    'glow-scale': look.glowSize,
    speed: `${look.speed}s`,
    'name-color': look.nameColor,
    'name-back': rgba(look.nameBackColor, look.nameBackOpacity / 100),
    'name-size': `${look.nameSize * look.scale}px`,
    'name-inner': look.nameInnerScale / 100,
    'name-font': look.nameFont ? `"${look.nameFont}", "gg sans"` : '"gg sans"',
    'name-x': `${look.nameX * look.scale}px`,
    'name-y': `${look.nameY * look.scale}px`,
  };
  for (const [key, value] of Object.entries(variables)) document.body.style.setProperty(`--vo-${key}`, value);
}

// 話し始めた順番。「最新の発話者のみ」で、話している人のうち最後に話し始めた1人を選ぶのに使う。
// その人が話し終えると、まだ話している人のうち次に新しい人に戻る
const speakOrder = new Map(); // id → 話し始めた順の番号
let speakCount = 0;
function latestSpeaker(members) {
  const ids = new Set(members.filter((member) => member.speaking).map((member) => member.id));
  for (const id of speakOrder.keys()) if (!ids.has(id)) speakOrder.delete(id);
  for (const id of ids) if (!speakOrder.has(id)) speakOrder.set(id, ++speakCount);
  let latest = null;
  for (const [id, order] of speakOrder) if (latest === null || order > speakOrder.get(latest)) latest = id;
  return latest;
}

function render({ members: received, look }) {
  applyLook(look);
  zoomLook = look;
  if (look?.motion === 'zoom' && !zoomFrame) zoomFrame = requestAnimationFrame(zoomStep);
  puffLook = look;
  if (look?.motion === 'puff' && !puffFrame) {
    puffLast = 0;
    puffFrame = requestAnimationFrame(puffStep);
  }
  const members = moveMouths(holdSpeaking(received, look), look);
  const speakingOnly = options.limit_speaking || look?.visible === 'speaking';
  const latest = latestSpeaker(members);
  const shown = members
    .filter((member) => (!speakingOnly || member.speaking) && (!only || member.id === only))
    .filter((member) => look?.visible !== 'latest' || member.id === latest)
    .sort((a, b) => {
      // 順番を決めた人が先。ほかの人は StreamKit と同じ並べ方
      if (a.order !== b.order) return (a.order ?? Infinity) - (b.order ?? Infinity);
      if (options.streamer_avatar_first && a.owner !== b.owner) return a.owner ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  const ids = new Set(shown.map((member) => member.id));
  const isChanged = [...rows.keys()].join() !== shown.map((member) => member.id).join();
  const before = look?.enterFade && isChanged
    ? new Map([...rows].map(([id, { li }]) => [id, {
      rect: li.getBoundingClientRect(),
      offset: { left: li.offsetLeft, top: li.offsetTop, width: li.offsetWidth, height: li.offsetHeight },
    }]))
    : null;
  for (const [id, row] of rows) {
    if (ids.has(id)) continue;
    if (before) leave(row.li, before.get(id).offset);
    else row.li.remove();
    rows.delete(id);
  }
  shown.forEach((member, i) => {
    if (!rows.has(member.id)) rows.set(member.id, createRow());
    const row = rows.get(member.id);
    updateRow(row, member, look);
    if (list.children[i] !== row.li) list.insertBefore(row.li, list.children[i] ?? null);
  });
  // Map の並びも表示の順にそろえ、次に変わったかどうかを比べられるようにする
  for (const { id } of shown) {
    const row = rows.get(id);
    rows.delete(id);
    rows.set(id, row);
  }
  if (before) moveRows(before);
}

/** 退室した人は、その場に残したまま薄くして消す。ほかの人の並びには影響させない */
function leave(li, offset) {
  list.append(li); // 表示中の人が先頭から並ぶように、後ろへ移す
  li.classList.add('vo_leaving');
  for (const [key, value] of Object.entries(offset)) li.style[key] = `${value}px`;
  li.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MOVE, fill: 'forwards' });
  setTimeout(() => li.remove(), MOVE);
}

/** 入室した人は薄い状態から現し、ほかの人は前の位置から動かす */
function moveRows(before) {
  const zoom = Number(document.getElementById('root').style.zoom) || 1;
  for (const [id, row] of rows) {
    const from = before.get(id)?.rect;
    if (!from) {
      row.li.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MOVE });
      continue;
    }
    row.moving?.cancel(); // 動いている途中なら、今見えている位置から動かし直す
    const to = row.li.getBoundingClientRect();
    const [x, y] = [(from.left - to.left) / zoom, (from.top - to.top) / zoom];
    if (x || y) row.moving = row.li.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: MOVE, easing: 'ease-out' });
  }
}

let state = { members: [], look: null };
function update() {
  // 消されたプリセットを指定しているときは、今のデザインで表示する
  const shown = { ...state, look: state.presets?.[preset] ?? state.look };
  render(isPreview ? previewState(shown) : shown);
  if (isPreview) fitPreview();
}

// 設定画面の見本。通話中ならその参加者、そうでなければ仮の参加者を出し、ときどき話しているように見せる。
// 設定画面で「実際の通話」を選ぶと、本当の発話とミュートだけを見せる。
// 右クリックのメニューで、人ごとに「話している」「話していない」に固定できる
let speakingSource = 'random'; // 'random' | 'real'
const speakingModes = new Map(); // id → 'on' | 'off'。ないときは speakingSource に従う
const talking = new Set(); // ランダムで話している人
function talk(ids) {
  for (const id of ids) {
    // 話し始めは少なめ、話し終わりは多めにして、話している人が何人もそろわないようにする
    if (talking.has(id) ? Math.random() < 0.35 : Math.random() < 0.15) talking.has(id) ? talking.delete(id) : talking.add(id);
  }
}
function previewSpeaking(member) {
  const mode = speakingModes.get(member.id);
  if (mode) return mode === 'on';
  return member.speaking || (!showsReal(member) && talking.has(member.id));
}
// 通話中の人は、実際の通話に合わせられる。仮の参加者は、いつもデモ (ランダム)
const showsReal = (member) => speakingSource === 'real' && state.members.some((m) => m.id === member.id);
function previewState({ members, look }) {
  const sample = (id, name) => ({ id, name, avatar: null, discriminator: id, images: null, order: null });
  const people = members.length ? members : [sample('1', 'ユーザー 1'), sample('2', 'ユーザー 2'), sample('3', 'ユーザー 3')];
  // ミュートの印は、誰もミュートしていなくても見え方が分かるように、最後の人に付ける
  const showMute = look?.muteIcon && people.length > 1 && !people.some((m) => m.mute || m.self_mute || m.deaf || m.self_deaf)
    && !(members.length && speakingSource === 'real');
  return {
    look,
    members: people.map((member, i) => ({ ...member, ...(showMute && i === people.length - 1 && { self_mute: true }), speaking: previewSpeaking(member) })),
  };
}
// 大きな立ち絵でも全体が見えるように縮める。縮めた倍率は設定画面に伝える。
// 設定画面で大きさを指定したときと別ウィンドウでは、OBS と同じに見せるため縮めない
let fit = inFrame;
let shownZoom = null;
function fitPreview() {
  const root = document.getElementById('root');
  root.style.zoom = 1;
  root.style.setProperty('--vo-fit', 1);
  const { scrollHeight } = document.documentElement;
  const zoom = fit ? Math.min(1, innerHeight / scrollHeight) : 1;
  root.style.zoom = zoom;
  root.style.setProperty('--vo-fit', zoom);
  if (zoom !== shownZoom && inFrame) tellSettings({ type: 'zoom', value: zoom });
  shownZoom = zoom;
}
if (isPreview) {
  list.addEventListener('load', fitPreview, true); // 画像の大きさは読み込むまで分からない
  setInterval(() => {
    talk((state.members.length ? state.members : [{ id: '1' }, { id: '2' }, { id: '3' }]).map((m) => m.id));
    update();
  }, 400);
  // 設定画面から、発話の見せ方と、縮めるかどうか (枠の中) や背景 (別ウィンドウ) を受け取る
  const receive = (data) => {
    if (data?.type !== 'preview') return;
    speakingSource = data.source === 'real' ? 'real' : 'random';
    speakingModes.clear();
    for (const [id, mode] of Object.entries(data.modes)) if (mode === 'on' || mode === 'off') speakingModes.set(id, mode);
    if (inFrame) fit = data.fit !== false;
    if (previewChannel && typeof data.background === 'string') document.documentElement.style.background = data.background;
    update();
  };
  addEventListener('message', (e) => {
    if (inFrame && e.origin === location.origin && e.source === parent) receive(e.data);
  });
  if (previewChannel) {
    document.title = 'プレビュー - voice-overlay';
    previewChannel.onmessage = (e) => receive(e.data);
    previewChannel.postMessage({ type: 'ready' });
  }
  // クリックした人を設定画面で編集できるようにし、右クリックでメニューを出す。仮の参加者は編集できない
  document.head.append(Object.assign(document.createElement('style'), { textContent: 'li[data-userid]:not([data-userid="1"],[data-userid="2"],[data-userid="3"]) { cursor: pointer; }' }));
  list.addEventListener('click', (e) => {
    const li = e.target.closest('li');
    if (li && state.members.length) tellSettings({ type: 'edit', id: li.dataset.userid });
  });
  dragInPreview();
  addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const li = e.target.closest('li');
    // メニューは設定画面の上に出すので、枠の中の見本でだけ開く
    if (li && state.members.length && inFrame) tellSettings({ type: 'menu', id: li.dataset.userid, x: e.clientX, y: e.clientY });
  });
}

/** 見本の上でアイコンをドラッグして、並び順を変える。離した位置を設定画面に伝え、保存は設定画面がする */
function dragInPreview() {
  document.head.append(Object.assign(document.createElement('style'), {
    textContent: '.vo_sorting, .vo_sorting * { cursor: grabbing !important; user-select: none; }'
      + ' .vo_drop { position: fixed; z-index: 1; background: #5865f2; border-radius: 2px; pointer-events: none; }',
  }));
  const marker = Object.assign(document.createElement('div'), { className: 'vo_drop', hidden: true });
  document.body.append(marker);
  list.addEventListener('dragstart', (e) => e.preventDefault()); // 画像そのもののドラッグを止める
  list.addEventListener('pointerdown', (e) => {
    const li = e.target.closest('li[data-userid]');
    if (e.button !== 0 || !li || !state.members.length) return;
    const start = { x: e.clientX, y: e.clientY };
    let drop = null;
    const move = (e) => {
      if (!drop && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) return;
      document.body.classList.add('vo_sorting');
      const others = [...list.querySelectorAll('li[data-userid]:not(.vo_leaving)')].filter((other) => other !== li);
      if (!others.length) return;
      const rects = others.map((other) => other.getBoundingClientRect());
      // 2人目が横にずれていれば横並び
      const all = [li, ...others].map((el) => el.getBoundingClientRect()).sort((a, b) => a.top - b.top || a.left - b.left);
      const across = all.length > 1 && Math.abs(all[1].left - all[0].left) > Math.abs(all[1].top - all[0].top);
      const distance = (r) => Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
      const i = rects.reduce((best, r, j) => (distance(r) < distance(rects[best]) ? j : best), 0);
      const r = rects[i];
      const after = across ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
      drop = { [after ? 'after' : 'before']: others[i].dataset.userid };
      const edge = after ? (across ? r.right : r.bottom) : (across ? r.left : r.top);
      Object.assign(marker.style, across
        ? { left: `${edge - 1.5}px`, top: `${r.top}px`, width: '3px', height: `${r.height}px` }
        : { left: `${r.left}px`, top: `${edge - 1.5}px`, width: `${r.width}px`, height: '3px' });
      marker.hidden = false;
    };
    const end = (e) => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      if (!drop) return;
      document.body.classList.remove('vo_sorting');
      marker.hidden = true;
      // 離したときのクリックで編集欄が開かないようにする
      const stop = (e) => e.stopPropagation();
      addEventListener('click', stop, true);
      setTimeout(() => removeEventListener('click', stop, true));
      if (e.type === 'pointerup') tellSettings({ type: 'move', id: li.dataset.userid, ...drop });
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  });
}

let loadedVersion = null;
const events = new EventSource('/events');
events.onmessage = (e) => {
  state = JSON.parse(e.data);
  // アプリを更新したら、OBS のページも新しい版で読み込み直す。更新中は接続が切れるので、版は別に覚えておく
  loadedVersion ??= state.version;
  if (state.version !== loadedVersion) return location.reload();
  update();
};
events.onerror = () => {
  state = { members: [], look: state.look }; // 切れている間は古い参加者を残さない。再接続は自動
  update();
};
