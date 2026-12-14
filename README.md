# voice-overlay

Discord で今入っている通話の参加者を、OBS の配信画面に映す Windows 用のアプリです。

![話している人のアイコンに緑の枠が付く](docs/user_guide/images/overlay.png)

- OBS に入れる URL は1つだけ。サーバーやチャンネルを移っても、自動で切り替わります
- 通常版の Discord と PTB 版を同時に使っていても動きます。両方で通話中なら、後から入ったほうを映します
- 映すサーバーと、映さない人 (サブ PC など) を選べます
- 音声は扱いません。通話の情報は、この PC の中だけで使います

## 使いたい人へ

1. [導入](docs/user_guide/01_setup.md)
2. [OBS に映す](docs/user_guide/02_obs.md)
3. [困ったとき](docs/user_guide/03_troubleshooting.md)

## 配る人・開発する人へ

- [配布の手引き](docs/maintainer_guide/distribution.md)
- [開発の手引き](docs/maintainer_guide/development.md)
