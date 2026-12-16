# ビルドと配布

## Discordの制限

ボイスチャットの情報を取得する権限（`rpc`、`rpc.voice.read`）は、Discordの承認を受けていないアプリケーションの場合、作者とApp Testersに登録したユーザーしか使用できません。登録できるのは50アカウントまでです（[公式ドキュメント](https://docs.discord.com/developers/topics/rpc)）。

そのため、知人にはApp Testersへの登録、それ以外の方にはアプリケーションの作成を案内しています。

## アプリケーションの作成

初回のみ必要です。

1. [導入方法の方法B](../user_guide/01_setup.md#方法b-自分でアプリケーションを作成する)と同じ手順で作成する。Teamのアプリケーションではエラーになるという[報告](https://github.com/dichternebel/voice-channel-grabber)があるため、個人のアプリケーションにする。
2. `src/config.js`の`BUILTIN_CLIENT_ID`にClient IDを記入する。

Client IDは公開しても問題ありません。Client Secretは、ソースコードにもexeファイルにも含めないでください。

## テスターの登録

1. 相手のDiscordのユーザー名を聞く。「通話オーバーレイを同じURLで済ませるやつ」を複数のアカウントで使用する場合は、すべて聞く。
2. Developer Portalの**アプリテスター**（App Testers）でユーザー名を入力し、**招待**を押す。
3. 相手に、届いたメールから招待を承諾してもらう。有効期限は2週間。
4. [導入方法](../user_guide/01_setup.md)を案内する。

承諾されるまでは一覧に「保留中の招待」と表示され、相手の設定画面には`invalid_scope`というエラーが表示されます。

## ビルド

```
npm install
npm test
npm run test:e2e
npm run build
```

`dist/`に`voice-overlay.exe`と`NODE_LICENSE.txt`が作成されます。`dist/`のvoice-overlayを起動している場合は、先に終了してください。

ビルド中に表示される`warning: The signature seems corrupted!`は、`node.exe`の署名が無効になることを示すもので、動作に影響はありません。

## リリース

`package.json`の`version`を更新し、同じ番号のタグで公開します。

```
gh release create v0.1.0 dist/voice-overlay.exe dist/NODE_LICENSE.txt
```

リリース前に次の点を確認してください。

- [ ] 実際のDiscordで、接続・チャンネルの移動・退出ができる
- [ ] 通常版とPTB版の両方で動作する
- [ ] `tools/dev/compare.js`の結果がStreamKit Overlayと一致する
- [ ] App Testersに登録した別のアカウントで動作する
