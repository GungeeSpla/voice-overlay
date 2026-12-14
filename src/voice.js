// 起動中の Discord (通常版・PTB など) をすべて見て、今いる通話の参加者をまとめる
import { RpcClient } from './rpc.js';

const CHANNEL_EVENTS = [
  'VOICE_STATE_CREATE',
  'VOICE_STATE_UPDATE',
  'VOICE_STATE_DELETE',
  'SPEAKING_START',
  'SPEAKING_STOP',
];

/** Discord クライアント1つ分 */
class Session {
  channel = null;
  joinedAt = 0;
  members = new Map();
  speaking = new Set();
  #queue = Promise.resolve();

  constructor(rpc, onChange) {
    this.rpc = rpc;
    this.onChange = onChange;
    rpc.onDispatch = (evt, data) => this.#onDispatch(evt, data);
  }

  async start() {
    await this.rpc.request('SUBSCRIBE', {}, 'VOICE_CHANNEL_SELECT');
    const selected = await this.rpc.request('GET_SELECTED_VOICE_CHANNEL');
    await this.#switchTo(selected?.id ?? null);
  }

  // 続けて移動しても混ざらないように、切り替えは順番に処理する
  #switchTo(channelId) {
    const run = this.#queue.then(() => this.#switch(channelId));
    this.#queue = run.catch((error) => console.error(error.message));
    return run;
  }

  async #switch(channelId) {
    if ((this.channel?.id ?? null) === channelId) return;
    const previous = this.channel;
    this.channel = null;
    this.members.clear();
    this.speaking.clear();
    this.onChange();
    if (previous) await this.#each('UNSUBSCRIBE', previous.id);
    if (!channelId) return;

    // 取得中の入退室を落とさないように、先に購読する
    await this.#each('SUBSCRIBE', channelId);
    const channel = await this.rpc.request('GET_CHANNEL', { channel_id: channelId });
    this.members = new Map(channel.voice_states.map((state) => [state.user.id, state]));
    this.channel = { id: channel.id, name: channel.name };
    this.joinedAt = Date.now();
    console.log(`通話: ${channel.name}`);
    this.onChange();
  }

  #each(cmd, channelId) {
    return Promise.all(
      CHANNEL_EVENTS.map((evt) => this.rpc.request(cmd, { channel_id: channelId }, evt)),
    );
  }

  #onDispatch(evt, data) {
    switch (evt) {
      case 'VOICE_CHANNEL_SELECT':
        this.#switchTo(data.channel_id ?? null).catch(() => {}); // 記録は queue 側で済んでいる
        return;
      case 'VOICE_STATE_CREATE':
      case 'VOICE_STATE_UPDATE':
        this.members.set(data.user.id, data);
        break;
      case 'VOICE_STATE_DELETE':
        this.members.delete(data.user.id);
        this.speaking.delete(data.user.id);
        break;
      case 'SPEAKING_START':
        this.speaking.add(data.user_id);
        break;
      case 'SPEAKING_STOP':
        this.speaking.delete(data.user_id);
        break;
      default:
        return;
    }
    this.onChange();
  }
}

export class VoiceWatcher {
  #sessions = new Map(); // 接続口 -> Session (接続処理中と、認証を断られたものは null)
  #timer = null;

  constructor({ auth, pipePaths, onChange, pollMs = 3000 }) {
    Object.assign(this, { auth, pipePaths, onChange, pollMs });
  }

  start() {
    this.#poll();
    this.#timer = setInterval(() => this.#poll(), this.pollMs);
  }

  stop() {
    clearInterval(this.#timer);
    for (const session of this.#sessions.values()) session?.rpc.close();
  }

  /** 表示する参加者。2つの Discord が同時に通話中なら、後から入ったほう */
  members() {
    const active = [...this.#sessions.values()]
      .filter((session) => session?.channel)
      .sort((a, b) => b.joinedAt - a.joinedAt)[0];
    if (!active) return [];
    return [...active.members.values()]
      .map((state) => ({
        id: state.user.id,
        name: state.nick || state.user.global_name || state.user.username,
        avatar: state.user.avatar,
        speaking: active.speaking.has(state.user.id),
        mute: state.voice_state.mute || state.voice_state.self_mute,
        deaf: state.voice_state.deaf || state.voice_state.self_deaf,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  #poll() {
    for (const pipePath of this.pipePaths) {
      if (!this.#sessions.has(pipePath)) this.#open(pipePath);
    }
  }

  async #open(pipePath) {
    this.#sessions.set(pipePath, null);
    const rpc = new RpcClient();
    rpc.onClose = () => {
      this.#sessions.delete(pipePath);
      this.onChange();
    };
    try {
      const ready = await rpc.connect(pipePath, this.auth.clientId);
      if (!ready) {
        this.#sessions.delete(pipePath);
        return;
      }
      await this.auth.authenticate(rpc, ready.user.id);
      console.log(`接続: ${ready.user.global_name || ready.user.username}`);
      const session = new Session(rpc, this.onChange);
      this.#sessions.set(pipePath, session);
      await session.start();
    } catch (error) {
      console.error(`${pipePath}: ${error.message}`);
      // 閉じると次の確認でつなぎ直す。それ以外の失敗は、確認画面を何度も出さないよう
      // この Discord か本ツールを再起動するまで再試行しない
      if (error.offline) rpc.close();
    }
  }
}
