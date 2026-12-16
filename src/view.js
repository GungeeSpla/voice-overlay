// 通話の状態と設定から、画面に出す内容を組み立てる
import { DEFAULT_LOOK } from './look.js';
const DM = { id: 'dm', name: 'DM・グループDM' };

// 設定画面で出す名前。配信に映す名前は StreamKit に合わせるので、別に決めている
const nameOf = (state) => state.nick || state.user.global_name || state.user.username;
const byName = (a, b) => a.name.localeCompare(b.name, 'ja');

const isAllowed = (settings, channel) =>
  settings.showAllServers || settings.allowedServers.includes(channel.serverId);

const orderOf = (settings, id) => (settings.order.includes(id) ? settings.order.indexOf(id) : null);

// 登録がなければ null。一部だけの登録なら、そのまま渡して表示側で補う
function imagesOf({ idle = '', speaking = '', muted = '' } = {}) {
  return idle || speaking || muted ? { idle, speaking, muted } : null;
}

/** 配信に映すページに渡す内容 */
export const overlayState = (sessions, settings) => ({
  look: settings.look.enabled ? settings.look : null,
  // URL に ?preset=名前 を付けたページは、保存したプリセットのデザインで表示する
  presets: Object.fromEntries(settings.presets.map(({ name, look }) => [name, { ...DEFAULT_LOOK, ...look, enabled: true }])),
  members: overlayMembers(sessions, settings),
});

/**
 * 配信に映す参加者。複数の Discord が別々の通話にいるなら、後から入ったほう。
 * 同じ通話にいるなら、StreamKit がつながるのと同じ、接続口の番号が小さいほうから見たもの
 */
function overlayMembers(sessions, settings) {
  const candidates = sessions.filter((session) => session.channel && isAllowed(settings, session.channel));
  if (!candidates.length) return [];
  const latest = candidates.reduce((a, b) => (b.joinedAt > a.joinedAt ? b : a));
  const active = candidates.find((session) => session.channel.id === latest.channel.id);
  // 連動先の人は、ミュートしていても話していることにする
  const voiced = new Set([...active.speaking].map((id) => settings.people[id]?.speakFor).filter(Boolean));
  return [...active.members.values()]
    .filter((state) => !settings.people[state.user.id]?.hidden)
    .map(({ nick, user, voice_state: voice }) => ({
      id: user.id,
      name: settings.people[user.id]?.name || nick || user.username,
      images: imagesOf(settings.people[user.id]),
      outlineColor: settings.people[user.id]?.outlineColor || '',
      order: orderOf(settings, user.id),
      avatar: user.avatar,
      discriminator: user.discriminator,
      owner: user.id === active.user.id,
      speaking: active.speaking.has(user.id) || voiced.has(user.id),
      mute: voice.mute && !voiced.has(user.id),
      deaf: voice.deaf,
      self_mute: voice.self_mute && !voiced.has(user.id),
      self_deaf: voice.self_deaf,
    }));
}

/** 設定画面に出す内容 */
export function settingsState(sessions, settings) {
  const servers = new Map(sessions.flatMap((session) => [...session.servers]));
  const people = new Map(Object.entries(settings.people).map(([id, { label }]) => [id, { label, inCall: false }]));
  for (const session of sessions) {
    for (const state of session.members.values()) {
      const { id, avatar, discriminator } = state.user;
      // 同じ人の名前が Discord によって違うことがある。配信と同じく、番号が小さい接続口のものを使う
      if (people.get(id)?.inCall) continue;
      people.set(id, { label: nameOf(state), inCall: true, avatar, discriminator });
    }
  }
  return {
    clientId: settings.clientId,
    showAllServers: settings.showAllServers,
    allowedServers: settings.allowedServers,
    look: settings.look,
    connections: sessions
      .filter((session) => session.user || session.status === 'error')
      .map((session) => ({
        user: session.user,
        status: session.status,
        error: session.error,
        channel: session.channel && {
          name: session.channel.name,
          serverId: session.channel.serverId,
          serverName: session.channel.serverId === 'dm' ? DM.name : servers.get(session.channel.serverId),
          allowed: isAllowed(settings, session.channel),
        },
      })),
    servers: [...[...servers].map(([id, name]) => ({ id, name })).sort(byName), DM]
      .map((server) => ({ ...server, allowed: settings.allowedServers.includes(server.id) })),
    people: [...people]
      .map(([id, person]) => {
        const { hidden = false, name = '', idle = '', speaking = '', muted = '', speakFor = '', outlineColor = '' } = settings.people[id] ?? {};
        return { id, ...person, hidden, name, idle, speaking, muted, speakFor, outlineColor, order: orderOf(settings, id) };
      })
      // 順番を決めた人、通話にいる人、そのほかの順。どちらも決めていなければ差が NaN になり、次の条件へ進む
      .sort((a, b) =>
        (a.order ?? Infinity) - (b.order ?? Infinity) || b.inCall - a.inCall || a.label.localeCompare(b.label, 'ja')),
  };
}
