# 配布の手引き

## Discord の制限

通話の情報を読む権限 (`rpc`、`rpc.voice.read`) は、Discord の承認を受けていないアプリでは、作った本人と App Testers に登録した人だけが使えます。登録できるのは **50 人まで**です ([公式の説明](https://docs.discord.com/developers/topics/rpc))。

人数はアカウントで数えます。通常版と PTB 版でアカウントを分けている人は 2 人分です。

| 相手 | 方法 |
|---|---|
| 知り合い (50 アカウントまで) | 自分のアプリの App Testers に登録する |
| それ以外 | 使う人に自分用のアプリを作ってもらう |

## 配布元のアプリを作る (最初の1回)

1. [導入の方法 B](../user_guide/01_setup.md#方法-b-自分用の登録を作る) と同じ手順で、アプリを作る。
   - **Team ではなく個人のアプリにする。** Team のアプリではこの権限がエラーになる、という[ほかの開発者の報告](https://github.com/dichternebel/voice-channel-grabber)がある
   - アプリの名前は、使う人の確認画面に出る
2. `src/config.js` の `BUILTIN_CLIENT_ID` に Client ID を書く。

Client ID は公開してよい値です。**Client Secret は、コードにも exe にも入れません。**

## 知り合いを登録する

1. 相手の Discord のユーザー名を聞く。アカウントを使い分けている人には両方を聞く。
2. 開発者ページでアプリを開き、**アプリケーションテスター** (英語表示では App Testers) でユーザー名を入れ、**招待** を押す。相手のアカウントには、メールアドレスの登録が必要。
3. 相手に、届いたメールの「招待を承諾する」を押してもらう。メールの件名は「Discordゲーム試験への招待」で、2週間で期限が切れる。承認が済むまでは、一覧に「保留中の招待」と出る。その間、相手の設定画面に `invalid_scope` と出る。
4. [導入](../user_guide/01_setup.md) のページを案内する。

## exe を作る

```
npm install
npm test
npm run build
```

`dist/` に `voice-overlay.exe` (Node.js を含むため約 90 MB) と `NODE_LICENSE.txt` ができます。voice-overlay を `dist/` から起動しているときは、先に終了してください。

- ビルド中の `warning: The signature seems corrupted!` は、元の `node.exe` の署名が、書き換えで無効になることを示すもので、動作に影響はない
- 署名がないため、使う人の PC で Windows の警告が出ることがある。なくすには、有料のコード署名などが必要

## GitHub で配る

```
gh release create v0.1.0 dist/voice-overlay.exe dist/NODE_LICENSE.txt
```

タグの番号は `package.json` の `version` に合わせます。説明書のリンクは、いつも最新の版を指します。

## 配る前の確認

- [ ] `package.json` の `version` を上げた
- [ ] 実際の Discord で、つなぐ・通話を移る・抜ける、を試した
- [ ] 通常版と PTB 版の両方で試した
- [ ] `node tools/dev/compare.js` で、StreamKit と表示が一致した
- [ ] App Testers に登録した別のアカウントで試した
