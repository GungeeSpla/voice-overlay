// 起動中の Discord (通常版・PTB など) をすべて見て、それぞれが今いる通話をまとめる
import { log } from './log.js';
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
  status = 'connecting'; // connecting | authorizing | connected | error
  error = null;
  user = null;
  servers = new Map(); // サーバー ID -> 名前
  channel = null; // { id, name, serverId }。DM やグループ通話の serverId は 'dm'
  joinedAt = 0;
  members = new Map();
  speaking = new Set();
  #queue = Promise.resolve();

  constructor(onChange) {
    this.onChange = onChange;
    this.rpc = new RpcClient();
    this.rpc.onDispatch = (evt, data) => this.#onDispatch(evt, data);
  }

  setStatus(status, error = null) {
    this.status = status;
    this.error = error;
    this.onChange();
  }

  async start() {
    await this.#loadServers();
    await this.rpc.request('SUBSCRIBE', {}, 'VOICE_CHANNEL_SELECT');
    const selected = await this.rpc.request('GET_SELECTED_VOICE_CHANNEL');
    await this.#switchTo(selected?.id ?? null);
  }

  async #loadServers() {
    const { guilds } = await this.rpc.request('GET_GUILDS');
    this.servers = new Map(guilds.map((guild) => [guild.id, guild.name]));
  }

  // 続けて移動しても混ざらないように、切り替えは順番に処理する
  #switchTo(channelId) {
    const run = this.#queue.then(() => this.#switch(channelId));
    this.#queue = run.catch((error) => log(`通話を切り替えられません: ${error.message}`));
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
    const serverId = channel.guild_id ?? 'dm';
    if (serverId !== 'dm' && !this.servers.has(serverId)) await this.#loadServers(); // 起動後に入ったサーバー
    this.members = new Map(channel.voice_states.map((state) => [state.user.id, state]));
    this.channel = { id: channel.id, name: channel.name, serverId };
    this.joinedAt = Date.now();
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
  #sessions = new Map(); // 接続口 -> Session
  #timer = null;
  #clientId = '';

  constructor({ auth, pipePaths, onChange, pollMs = 3000 }) {
    Object.assign(this, { auth, pipePaths, onChange, pollMs });
  }

  /** 接続口の番号順 */
  get sessions() {
    return this.pipePaths.map((pipePath) => this.#sessions.get(pipePath)).filter(Boolean);
  }

  /** 今のつながりを捨てて、指定のアプリとしてつなぎ直す。空なら何もつながない */
  restart(clientId) {
    this.stop();
    this.#clientId = clientId;
    this.onChange();
    if (!clientId) return;
    this.#poll();
    this.#timer = setInterval(() => this.#poll(), this.pollMs);
  }

  stop() {
    clearInterval(this.#timer);
    const sessions = this.sessions;
    this.#sessions.clear();
    for (const session of sessions) session.rpc.close();
  }

  #poll() {
    for (const pipePath of this.pipePaths) {
      if (!this.#sessions.has(pipePath)) this.#open(pipePath);
    }
  }

  async #open(pipePath) {
    const clientId = this.#clientId;
    const session = new Session(this.onChange);
    this.#sessions.set(pipePath, session);
    const forget = () => {
      if (this.#sessions.get(pipePath) === session) this.#sessions.delete(pipePath);
      this.onChange();
    };
    session.rpc.onClose = () => {
      // 断られて閉じたものは、理由を設定画面に出すために残す
      if (session.status !== 'error') forget();
    };
    try {
      const ready = await session.rpc.connect(pipePath, clientId);
      if (!ready) {
        // Discord が起動していない。何も変わっていないので知らせない
        if (this.#sessions.get(pipePath) === session) this.#sessions.delete(pipePath);
        return;
      }
      session.user = {
        id: ready.user.id,
        name: ready.user.global_name || ready.user.username,
        avatar: ready.user.avatar,
        discriminator: ready.user.discriminator,
      };
      session.onChange();
      await this.auth.authenticate(session.rpc, clientId, session.user.id, () => session.setStatus('authorizing'));
      session.setStatus('connected');
      log('Discord に接続しました');
      await session.start();
    } catch (error) {
      if (this.#sessions.get(pipePath) !== session) return; // 切断やつなぎ直しで、すでに不要
      log(`Discord に接続できません: ${error.message}`);
      if (error.offline) {
        session.rpc.close(); // 次の確認でつなぎ直す
      } else {
        // 確認画面を何度も出さないよう、自動では再試行しない
        session.setStatus('error', error.message);
        session.rpc.onClose = error.rejected ? () => {} : forget; // Discord を再起動したら、つなぎ直す
      }
    }
  }
}
