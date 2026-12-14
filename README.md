# voice-overlay

Discord で今入っている通話の参加者を、OBS の配信画面に映す Windows 用のアプリです。

![話している人のアイコンに緑の枠が付く](docs/user_guide/images/overlay.png)
![立ち絵を並べた例](docs/user_guide/images/standing.png)

- OBS に入れる URL は1つだけ。サーバーやチャンネルを移っても、自動で切り替わります
- 通常版の Discord と PTB 版を同時に使っていても動きます。両方で通話中なら、後から入ったほうを映します
- Discord 公式の StreamKit オーバーレイと同じ見た目・同じ HTML です。StreamKit 用のカスタム CSS がそのまま使えます
- 映すサーバーと、映さない人 (サブ PC など) を選べます
- 立ち絵、口パク、名前の差し替え、並び順、横並びなどを、CSS を書かずに設定画面で決められます
- 音声は扱いません。通話の情報は、この PC の中だけで使います

## 使いたい人へ

**[ダウンロード](https://github.com/GungeeSpla/voice-overlay/releases/latest/download/voice-overlay.exe)** (Windows 10 / 11、約 90 MB)

Discord の決まりで、使う前に[登録の作業](docs/user_guide/01_setup.md#1-どちらの方法で使うかを確かめる)が必要です。

1. [導入](docs/user_guide/01_setup.md)
2. [OBS に映す](docs/user_guide/02_obs.md)
3. [見た目を変える](docs/user_guide/04_customize.md)
4. [困ったとき](docs/user_guide/03_troubleshooting.md)

## 配る人・開発する人へ

- [配布の手引き](docs/maintainer_guide/distribution.md)
- [開発の手引き](docs/maintainer_guide/development.md)

## ライセンス

[MIT](LICENSE)。exe には Node.js が含まれます。そのライセンスは、[配布ページ](https://github.com/GungeeSpla/voice-overlay/releases/latest)の `NODE_LICENSE.txt` にあります。

Discord 社とは関係のない、個人が作ったアプリです。
