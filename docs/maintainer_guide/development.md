# 開発の手引き

Node.js 24 以上が必要です。

| コマンド | 内容 |
|---|---|
| `npm start` | 開発中のコードで起動する |
| `npm test` | 偽の Discord を使った通しのテスト |
| `node tools/dev/demo.js` | 偽の Discord につないだ見本を起動する。Discord なしで画面を確かめられる |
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
| `src/settings.js` | 設定の保存 |
| `src/windows.js` | 自動起動、エラー表示 |
| `public/` | 配信に映すページと設定画面 |

設定・トークン・記録は `%APPDATA%\voice-overlay` に置きます。環境変数 `VOICE_OVERLAY_DATA` で変えられます。

## 変えるときの注意

`public/index.html` のクラス名と `data-userid` は、StreamKit に合わせています。StreamKit 用のカスタム CSS を使い回せるようにするためなので、変えないでください。
