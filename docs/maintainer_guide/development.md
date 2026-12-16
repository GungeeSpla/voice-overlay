# 開発

Node.js 24以上が必要です。

| コマンド | 内容 |
|---|---|
| `npm start` | ソースコードから起動する |
| `npm test` | 擬似的なDiscordを使用してテストする |
| `npm run test:e2e` | 設定画面の操作（並べ替え、右クリックのメニュー、プリセット）をChromeでテストする（Chromeが必要。場所は`CHROME_PATH`でも指定できる） |
| `node tools/dev/demo.js` | 擬似的なDiscordに接続した状態で起動する（画面の確認用） |
| `node tools/dev/demo.js --samples` | 上に加えて、参加者にサンプルの画像を登録する。`--samples=standing`では全員を立ち絵にする（説明書の撮影用） |
| `node tools/dev/screenshots.js` | 説明書の画像（`docs/user_guide/images/`）を撮り直す（Chromeと、「説明書の画像」に書いた素材が必要） |
| `node tools/dev/compare.js <StreamKit OverlayのURL>` | 同じボイスチャットのHTML・CSS・画像をStreamKit Overlayと比較する（Chromeが必要） |
| `npm run build` | `dist/voice-overlay.exe`を作成する |

## ファイル構成

| ファイル | 役割 |
|---|---|
| `src/main.js` | 起動、二重起動の防止 |
| `src/app.js` | 各モジュールの接続 |
| `src/rpc.js` | Discordとのローカル通信（名前付きパイプ） |
| `src/auth.js` | 認証（PKCE）、トークンの保存と更新 |
| `src/voice.js` | ボイスチャットの状態の監視 |
| `src/view.js` | 配信ページと設定画面に渡すデータの作成 |
| `src/server.js` | HTTPサーバー。ほかのPCや外部サイトからのアクセスは拒否する |
| `src/fonts.js` | StreamKit Overlayと同じフォントの取得 |
| `src/settings.js` | 設定の保存 |
| `src/look.js` | デザインの設定項目と値の検証 |
| `src/images.js` | ユーザーごとの画像の保存 |
| `src/tray.js` | タスクトレイのアイコン |
| `src/updater.js` | 新しいバージョンの確認、exeファイルの入れ替え |
| `src/windows.js` | 自動起動、エラー表示 |
| `public/` | 配信ページと設定画面 |

設定、トークン、ログは`%APPDATA%\voice-overlay`に保存されます。保存先は環境変数`VOICE_OVERLAY_DATA`で変更できます。

## StreamKit Overlayとの互換性

`public/index.html`と`public/overlay.js`は、StreamKit Overlay用のカスタムCSSをそのまま使用できるように、HTMLの構造、クラス名、`style`属性、初期のCSS、URLパラメーターをStreamKit Overlayと一致させています。変更した場合は、`tools/dev/compare.js`で比較してください。

独自の機能を追加する場合は、次の2点を守ってください。

- 機能を使用していないときは、要素・クラス・`style`属性を追加しない
- CSSは`:where()`で囲み、カスタムCSSが優先されるようにする

比較の際は、デザインを「標準」にし、ユーザーごとの設定を非表示以外すべて解除してください。

## 説明書の画像

`tools/dev/screenshots.js`で撮り直せます。撮影に使う画像は、再配布できない素材を含むため、リポジトリに入れていません。撮影する場合は、`tools/dev/samples/`に次のファイルを用意してください。

| ファイル | 内容 |
|---|---|
| `streamer.png`、`ringo.png` | 配信者・りんごのアイコン（[いらすとや](https://www.irasutoya.com/)の顔のアイコン） |
| `streamer_standing.png`、`ringo_standing.png` | 配信者・りんごの立ち絵（いらすとやの立っている人） |
| `mikan_idle.png`、`mikan_speaking.png` | みかんの立ち絵の口を閉じた絵・開けた絵（坂本アヒルさんの[ずんだもん立ち絵素材](https://seiga.nicovideo.jp/seiga/im10788496)） |

## フォント

gg sansはDiscordのフォントです。リポジトリやexeファイルに含めないでください。
