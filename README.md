# voice-overlay

今入っている Discord の通話の参加者を、固定の URL で OBS に表示します。サーバーやチャンネルを移っても自動で追従します。

通常版と PTB 版を同時に見ます。両方で通話中のときは、後から入ったほうを表示します。

## 準備 (初回のみ)

1. https://discord.com/developers/applications で「New Application」を作る (Bot の追加は不要)
2. OAuth2 ページで Client ID と Client Secret を控え、Redirects に `http://localhost` を追加して保存する
3. `.env.example` を `.env` にコピーし、Client ID と Client Secret を書き込む

## 使い方

```
npm start
```

- 初回は Discord ごとに確認画面が出るので「認証」を押す。断ったときは本ツールを起動し直すとまた出る
- OBS のブラウザソースの URL を `http://localhost:4780/` にする
- クラス名と `data-userid` は StreamKit と同じなので、StreamKit 用のカスタム CSS が使える

## 注意

- 参加しているすべてのサーバーの通話が対象。配信中に別の通話へ入ると、その参加者も映る
- `.env` と `tokens.json` は秘密の情報なので、人に渡さない

## テスト

```
npm test
```
