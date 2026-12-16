// 「見た目」の設定項目と、受け付ける値。CSS にするのは public/overlay.js と index.html

export const DEFAULT_LOOK = {
  enabled: false, // false なら StreamKit と同じ見た目
  direction: 'column', // column (縦) | row (横)
  align: 'top', // 画面の中での縦の位置: top | center | bottom
  justify: 'left', // 画面の中での横の位置: left | center | right
  shape: 'circle', // circle | rounded | square | tall | standing (登録した画像を切り抜かない)
  size: 56,
  gap: 8,
  scale: 1, // 全体の倍率。大きさ・間隔・文字・縁取りなどをまとめて変える
  outline: true, // 話している人の縁取り
  outlineColor: '#3ba53b', // ユーザーごとに変えることもできる (people の outlineColor)
  outlineWidth: 2, // 縁取りの太さ (px)。全体の倍率も掛かる
  glow: false, // 話している人を outlineColor で光らせる
  glowSize: 1, // 光の広がり。アイコンの大きさから決めた広がりに掛ける倍率
  motion: 'none', // 話している人の動き: none | blink | bounce | sway (ゆらゆら) | puff (もこもこ) | ripple (波紋) | zoomIn (ズーム) | zoom (乱ズーム。値は v0.21 で入れたときのまま)
  speed: 0.6, // 動きの1往復にかかる秒数
  speakHold: 0.3, // 話し終えてから、話していることにしておく秒数。言葉の切れ目で表示が途切れないようにする
  lipSync: false, // 話している間、通常の画像と話しているときの画像を交互に出す
  imageFade: false, // 登録した画像を滑らかに切り替える。lipSync のときは使わない
  visible: 'all', // 表示する人: all | speaking (話している人のみ) | latest (話している人のうち、最後に話し始めた1人だけ)
  silent: 'show', // visible が all のときの、話していない人: show | dim | translucent
  enterFade: false, // 入退室のとき、現れ方・消え方とほかの人の移動を滑らかにする
  muteIcon: false,
  names: true,
  namePlace: 'right', // right (アイコンの右) | below (アイコンの下) | inside (アイコンの下部を帯にして名前を入れる。設定画面では「帯」) | around (丸いアイコンの縁に沿わせる)
  nameStyle: 'rounded', // rounded | capsule | outline | text
  nameColor: '#ffffff',
  nameBackColor: '#1e2124', // 背景か縁取りの色
  nameBackOpacity: 95,
  nameSize: 14,
  nameFont: '', // 名前のフォント。空なら gg sans (StreamKit と同じ)
  nameInnerScale: 100, // アイコンに重ねた名前の大きさ (%)。帯も同じ比率で広がる
  nameX: 0,
  nameY: 0,
};

const oneOf = (...values) => (v) => values.includes(v);
const range = (min, max) => (v) => Number.isFinite(v) && v >= min && v <= max;
const isBoolean = (v) => typeof v === 'boolean';
// CSS に引用符で囲んで入れるので、囲みを抜けられる文字は受け付けない
const isFontName = (v) => typeof v === 'string' && v.length <= 100 && !/["\\;{}<>\u0000-\u001f\u007f]/.test(v);
const isColor = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

export const LOOK_VALIDATORS = {
  enabled: isBoolean,
  direction: oneOf('column', 'row'),
  align: oneOf('top', 'center', 'bottom'),
  justify: oneOf('left', 'center', 'right'),
  shape: oneOf('circle', 'rounded', 'square', 'tall', 'standing'),
  size: range(20, 1000),
  gap: range(0, 200),
  scale: range(0.5, 3),
  outline: isBoolean,
  outlineColor: isColor,
  outlineWidth: range(1, 10),
  glow: isBoolean,
  glowSize: range(0.5, 3),
  motion: oneOf('none', 'blink', 'bounce', 'sway', 'puff', 'ripple', 'zoomIn', 'zoom'),
  speed: range(0.2, 3),
  speakHold: range(0, 2),
  lipSync: isBoolean,
  imageFade: isBoolean,
  visible: oneOf('all', 'speaking', 'latest'),
  silent: oneOf('show', 'dim', 'translucent'),
  enterFade: isBoolean,
  muteIcon: isBoolean,
  names: isBoolean,
  namePlace: oneOf('right', 'below', 'inside', 'around'),
  nameStyle: oneOf('rounded', 'capsule', 'outline', 'text'),
  nameColor: isColor,
  nameBackColor: isColor,
  nameBackOpacity: range(0, 100),
  nameSize: range(8, 100),
  nameFont: isFontName,
  nameInnerScale: range(50, 200),
  nameX: range(-500, 500),
  nameY: range(-500, 500),
};

/** 前のバージョンで保存した設定を、今の項目に読み替える */
export function migrateLook(look) {
  const migrated = { ...look };
  // v0.24.0 までの namePlace: 'side' は、縦並びなら右、横並びなら下に名前を出していた。
  // 並びによらず位置が決まる right と below に読み替える。namePlace がない (v0.21 まで) ときも同じ
  if (migrated.namePlace === undefined || migrated.namePlace === 'side') migrated.namePlace = migrated.direction === 'row' ? 'below' : 'right';
  // v0.27.0 までは、表示する人も silent で選んでいた (hide: 話している人のみ、latest: 最新の発話者のみ)
  if (migrated.silent === 'hide' || migrated.silent === 'latest') {
    migrated.visible = migrated.silent === 'hide' ? 'speaking' : 'latest';
    migrated.silent = 'show';
  }
  return migrated;
}
