// OAuth2 の認証。配布物に Client Secret を入れられないので PKCE を使う。
// 通常版と PTB でアカウントが違うことがあるため、トークンはアプリとユーザーの組ごとに持つ
import crypto from 'node:crypto';
import fs from 'node:fs';
import { REDIRECT_URI } from './config.js';
import { log } from './log.js';

const SCOPES = ['rpc', 'rpc.voice.read'];

export class Auth {
  #tokens;

  constructor({ tokenPath, fetch = globalThis.fetch }) {
    this.tokenPath = tokenPath;
    this.fetch = fetch;
    this.#tokens = fs.existsSync(tokenPath) ? JSON.parse(fs.readFileSync(tokenPath, 'utf8')) : {};
  }

  async authenticate(rpc, clientId, userId, onAuthorize) {
    const key = `${clientId}:${userId}`;
    const saved = this.#tokens[key];
    if (saved) {
      if (Date.now() < saved.expires_at) {
        try {
          return await rpc.request('AUTHENTICATE', { access_token: saved.access_token });
        } catch (error) {
          log(`保存済みのトークンが使えないので更新します (${error.message})`);
        }
      }
      try {
        const token = await this.#requestToken(key, {
          client_id: clientId,
          grant_type: 'refresh_token',
          refresh_token: saved.refresh_token,
        });
        return await rpc.request('AUTHENTICATE', { access_token: token.access_token });
      } catch (error) {
        if (error.offline) throw error;
        // 失効や、アプリが Public Client になっていない場合。認証からやり直す
        log(`トークンを更新できないので、認証からやり直します (${error.message})`);
      }
    }

    onAuthorize();
    const verifier = crypto.randomBytes(32).toString('base64url');
    const { code } = await rpc.request('AUTHORIZE', {
      client_id: clientId,
      scopes: SCOPES,
      prompt: 'none', // 認証済みの人には確認画面を出し直さない
      code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    });
    const token = await this.#requestToken(key, {
      client_id: clientId,
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri: REDIRECT_URI,
    });
    return rpc.request('AUTHENTICATE', { access_token: token.access_token });
  }

  async #requestToken(key, params) {
    const response = await this.fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params),
    }).catch((cause) => {
      // PC の起動直後など、ネットにつながる前の失敗。呼び出し側で再試行する
      throw Object.assign(new Error('discord.comに接続できません', { cause }), { offline: true });
    });
    const body = await response.json();
    if (!response.ok) {
      throw new Error(`トークンを取得できませんでした: ${response.status} ${JSON.stringify(body)}`);
    }
    this.#tokens[key] = {
      access_token: body.access_token,
      refresh_token: body.refresh_token,
      expires_at: Date.now() + body.expires_in * 1000,
    };
    fs.writeFileSync(this.tokenPath, JSON.stringify(this.#tokens, null, 2));
    return this.#tokens[key];
  }
}
