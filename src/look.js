// 「見た目」の設定項目と、受け付ける値。CSS にするのは public/overlay.js と index.html

export const DEFAULT_LOOK = {
  enabled: false, // false なら StreamKit と同じ見た目
  direction: 'column', // column (縦) | row (横)
  align: 'top', // 画面の中での縦の位置: top | center | bottom
  shape: 'circle', // circle | rounded | square | tall | standing (登録した画像を切り抜かない)
  size: 56,
  gap: 8,
  outline: true, // 話している人の縁取り
  outlineColor: '#3ba53b',
  motion: 'none', // 話している人の動き: none | blink | bounce
  speed: 0.6, // 動きの1往復にかかる秒数
  lipSync: false, // 話している間、通常の画像と話しているときの画像を交互に出す
  silent: 'show', // 話していない人: show | dim | hide
  names: true,
  nameStyle: 'rounded', // rounded | capsule | outline | text
  nameColor: '#ffffff',
  nameBackColor: '#1e2124', // 背景か縁取りの色
  nameBackOpacity: 95,
  nameSize: 14,
  nameX: 0,
  nameY: 0,
};

const oneOf = (...values) => (v) => values.includes(v);
const range = (min, max) => (v) => Number.isFinite(v) && v >= min && v <= max;
const isBoolean = (v) => typeof v === 'boolean';
const isColor = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

export const LOOK_VALIDATORS = {
  enabled: isBoolean,
  direction: oneOf('column', 'row'),
  align: oneOf('top', 'center', 'bottom'),
  shape: oneOf('circle', 'rounded', 'square', 'tall', 'standing'),
  size: range(20, 1000),
  gap: range(0, 200),
  outline: isBoolean,
  outlineColor: isColor,
  motion: oneOf('none', 'blink', 'bounce'),
  speed: range(0.2, 3),
  lipSync: isBoolean,
  silent: oneOf('show', 'dim', 'hide'),
  names: isBoolean,
  nameStyle: oneOf('rounded', 'capsule', 'outline', 'text'),
  nameColor: isColor,
  nameBackColor: isColor,
  nameBackOpacity: range(0, 100),
  nameSize: range(8, 100),
  nameX: range(-500, 500),
  nameY: range(-500, 500),
};
