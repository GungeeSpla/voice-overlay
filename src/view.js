// 通話の状態と設定から、画面に出す内容を組み立てる
const DM = { id: 'dm', name: 'DM・グループ通話' };

const nameOf = (state) => state.nick || state.user.username;
const byName = (a, b) => a.name.localeCompare(b.name, 'ja');

const isAllowed = (settings, channel) =>
  settings.showAllServers || settings.allowedServers.includes(channel.serverId);

/**
 * 配信に映す参加者。複数の Discord が別々の通話にいるなら、後から入ったほう。
 * 同じ通話にいるなら、StreamKit がつながるのと同じ、接続口の番号が小さいほうから見たもの
 */
export function overlayMembers(sessions, settings) {
  const candidates = sessions.filter((session) => session.channel && isAllowed(settings, session.channel));
  if (!candidates.length) return [];
  const latest = candidates.reduce((a, b) => (b.joinedAt > a.joinedAt ? b : a));
  const active = candidates.find((session) => session.channel.id === latest.channel.id);
  return [...active.members.values()]
    .filter((state) => !Object.hasOwn(settings.hiddenUsers, state.user.id))
    .map(({ nick, user, voice_state: voice }) => ({
      id: user.id,
      name: nick || user.username,
      avatar: user.avatar,
      discriminator: user.discriminator,
      owner: user.id === active.user.id,
      speaking: active.speaking.has(user.id),
      mute: voice.mute,
      deaf: voice.deaf,
      self_mute: voice.self_mute,
      self_deaf: voice.self_deaf,
    }));
}

/** 設定画面に出す内容 */
export function settingsState(sessions, settings) {
  const servers = new Map(sessions.flatMap((session) => [...session.servers]));
  const people = new Map(Object.entries(settings.hiddenUsers));
  for (const session of sessions) {
    for (const state of session.members.values()) people.set(state.user.id, nameOf(state));
  }
  return {
    clientId: settings.clientId,
    showAllServers: settings.showAllServers,
    allowedServers: settings.allowedServers,
    connections: sessions
      .filter((session) => session.user || session.status === 'error')
      .map((session) => ({
        user: session.user?.name ?? null,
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
      .map(([id, name]) => ({ id, name, hidden: Object.hasOwn(settings.hiddenUsers, id) }))
      .sort(byName),
  };
}
