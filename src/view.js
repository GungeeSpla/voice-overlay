// 通話の状態と設定から、画面に出す内容を組み立てる
const DM = { id: 'dm', name: 'DM・グループ通話' };

const nameOf = (state) => state.nick || state.user.global_name || state.user.username;
const byName = (a, b) => a.name.localeCompare(b.name, 'ja');

const isAllowed = (settings, channel) =>
  settings.showAllServers || settings.allowedServers.includes(channel.serverId);

/** 配信に映す参加者。複数の Discord が同時に通話中なら、後から入ったほう */
export function overlayMembers(sessions, settings) {
  const active = sessions
    .filter((session) => session.channel && isAllowed(settings, session.channel))
    .sort((a, b) => b.joinedAt - a.joinedAt)[0];
  if (!active) return [];
  return [...active.members.values()]
    .filter((state) => !Object.hasOwn(settings.hiddenUsers, state.user.id))
    .map((state) => ({
      id: state.user.id,
      name: nameOf(state),
      avatar: state.user.avatar,
      speaking: active.speaking.has(state.user.id),
      mute: state.voice_state.mute || state.voice_state.self_mute,
      deaf: state.voice_state.deaf || state.voice_state.self_deaf,
    }))
    .sort(byName);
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
