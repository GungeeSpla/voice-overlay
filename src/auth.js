// OAuth2 の認証。通常版と PTB でアカウントが違うので、トークンはユーザー ID ごとに持つ
import fs from 'node:fs';

const SCOPES = ['rpc', 'rpc.voice.read'];

export class Auth {
  #tokens;

  constructor({ clientId, clientSecret, redirectUri, tokenPath, fetch = globalThis.fetch }) {
    Object.assign(this, { clientId, clientSecret, redirectUri, tokenPath, fetch });
    this.#tokens = fs.existsSync(tokenPath) ? JSON.parse(fs.readFileSync(tokenPath, 'utf8')) : {};
  }

  async authenticate(rpc, userId) {
    const saved = this.#tokens[userId];
    if (saved) {
      if (Date.now() < saved.expires_at) {
        try {
          return await rpc.request('AUTHENTICATE', { access_token: saved.access_token });
        } catch (error) {
          console.log(`保存済みのトークンが使えないので更新します (${error.message})`);
        }
      }
      const token = await this.#requestToken(userId, {
        grant_type: 'refresh_token',
        refresh_token: saved.refresh_token,
      });
      if (token) return rpc.request('AUTHENTICATE', { access_token: token.access_token });
    }

    console.log('Discord に表示される確認画面で「認証」を押してください');
    const { code } = await rpc.request('AUTHORIZE', { client_id: this.clientId, scopes: SCOPES });
    const token = await this.#requestToken(userId, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.redirectUri,
    });
    return rpc.request('AUTHENTICATE', { access_token: token.access_token });
  }

  /** 更新トークンが失効していたときだけ null を返す。ほかの失敗は例外にする */
  async #requestToken(userId, params) {
    const response = await this.fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        ...params,
      }),
    }).catch((cause) => {
      // PC の起動直後など、ネットにつながる前の失敗。呼び出し側で再試行する
      throw Object.assign(new Error('discord.com につながりません', { cause }), { offline: true });
    });
    const body = await response.json();
    if (!response.ok) {
      if (params.grant_type === 'refresh_token' && body.error === 'invalid_grant') return null;
      throw new Error(`トークンを取得できません: ${response.status} ${JSON.stringify(body)}`);
    }
    this.#tokens[userId] = { ...body, expires_at: Date.now() + body.expires_in * 1000 };
    fs.writeFileSync(this.tokenPath, JSON.stringify(this.#tokens, null, 2));
    return this.#tokens[userId];
  }
}
