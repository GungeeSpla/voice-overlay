# 通話オーバーレイを同じURLで済ませるやつ

OBS StudioでDiscordの通話アイコンを表示する際に便利なアプリです。公式の[StreamKit](https://streamkit.discord.com/overlay)はサーバーごとにURLを変える必要がありますが、このアプリを使えば同じURLを使い回せます。

ただし配信中はこのアプリを起動しておく必要があるので、よく配信される方は自動起動の設定を推奨します。

アイコンを立ち絵に差し替える、横並びにするといったカスタマイズも、このアプリの設定画面から行うことができます。

## 主な機能

- 参加中のボイスチャンネルの自動判別（通常版とPTB版の同時起動にも対応）
- 特定のユーザーの非表示、表示するサーバーの絞り込み
- ユーザーごとの画像・名前・並び順の変更（立ち絵、口パクにも対応）
- ミュート中のマーク、入退室時のフェードの表示
- アイコンの並び・位置・形・大きさ、発話時のエフェクト、名前のデザインの変更
- StreamKit Overlay用のカスタムCSSにそのまま対応

## ダウンロード

[voice-overlay.exe](https://github.com/GungeeSpla/voice-overlay/releases/latest/download/voice-overlay.exe)（Windows 10 / 11、約90MB）

Discordの仕様上、ダウンロードしただけでは使用できません。作者からテスターとして招待を受けるか、ご自身でDiscordのアプリケーションを作成する必要があります（どちらも無料です）。詳しくは[導入方法](docs/user_guide/01_setup.md)をご覧ください。

## 使い方

1. [導入方法](docs/user_guide/01_setup.md)
2. [OBSへの追加](docs/user_guide/02_obs.md)
3. [カスタマイズ](docs/user_guide/04_customize.md)
4. [トラブルシューティング](docs/user_guide/03_troubleshooting.md)

## 開発者向け

- [開発](docs/maintainer_guide/development.md)
- [ビルドと配布](docs/maintainer_guide/distribution.md)

## ライセンス

[MIT](LICENSE)

exeファイルにはNode.jsが同梱されています。Node.jsのライセンスについては、[リリースページ](https://github.com/GungeeSpla/voice-overlay/releases/latest)のNODE_LICENSE.txtをご覧ください。

## 備考

カスタマイズ機能は、alfe_belowさんの[OBSのDiscordアイコン外観変更ジェネレーター](https://obs-discord-icon.alfebelow.com/)および[OBSのDiscord通話相手立ち絵表示ジェネレーター](https://obs-discord-picture.alfebelow.com/)を参考に作られました。

このアプリがボイスチャットの音声を取得したり、参加者の情報を外部に送信したりすることはありません。

説明書の画像には、坂本アヒルさんの[ずんだもん立ち絵素材](https://seiga.nicovideo.jp/seiga/im10788496)と、[いらすとや](https://www.irasutoya.com/)の素材を使用しています。

個人が趣味で制作したものであり、Discord社とは一切関係ありません。

## 作者

- GitHub: [GungeeSpla](https://github.com/GungeeSpla)
- X: [@GungeeX](https://x.com/GungeeX)
