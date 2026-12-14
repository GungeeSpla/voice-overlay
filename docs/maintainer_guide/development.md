# 開発の手引き

Node.js 24 以上が必要です。

| コマンド | 内容 |
|---|---|
| `npm start` | 開発中のコードで起動する |
| `npm test` | 偽の Discord を使った通しのテスト |
| `node tools/dev/demo.js` | 偽の Discord につないだ見本を起動する。Discord なしで画面を確かめられる |
| `node tools/dev/compare.js <StreamKit の URL>` | 同じ通話を StreamKit と並べ、HTML・CSS・画像が一致するか比べる (Chrome が必要) |
| `npm run build` | `dist/voice-overlay.exe` を作る |

## 構成

| ファイル | 役割 |
|---|---|
| `src/main.js` | 起動、二重起動の確認 |
| `src/app.js` | 部品をつなぐ |
| `src/rpc.js` | Discord とのローカル通信 (名前付きパイプ) |
| `src/auth.js` | 認証 (PKCE)、トークンの保存と更新 |
| `src/voice.js` | 起動中の Discord をすべて見て、通話の変化を追う |
| `src/view.js` | 配信と設定画面に出す内容を決める |
| `src/server.js` | ページの配信。この PC の外と、ほかのサイトからの操作は断る |
| `src/fonts.js` | StreamKit と同じフォントを、使う人の PC で取得する |
| `src/settings.js` | 設定の保存 |
| `src/look.js` | 「見た目」の項目と、受け付ける値 |
| `src/images.js` | 人ごとの画像の保存 |
| `src/windows.js` | 自動起動、エラー表示 |
| `public/` | 配信に映すページと設定画面 |

設定・トークン・記録は `%APPDATA%\voice-overlay` に置きます。環境変数 `VOICE_OVERLAY_DATA` で変えられます。

## 変えるときの注意

`public/index.html` と `public/overlay.js` は、要素・クラス名・`style`・初期の CSS・URL の指定を、StreamKit と同じにしています。StreamKit 用のカスタム CSS を使い回せるようにするためです。変えたら `tools/dev/compare.js` で比べてください。

StreamKit にない機能は、使わないときに要素・クラス・`style` を何も足さないようにし、CSS は `:where()` でカスタム CSS より弱くします。「見た目」を「StreamKit と同じ」にし、参加者の設定も「映さない」以外は外してから比べてください。

StreamKit が更新されてクラス名が変わることもあります。そのときも、このツールで気づけます。

gg sans は Discord のフォントなので、リポジトリにも exe にも入れないでください。
