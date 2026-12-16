# OBSへの追加

## 追加方法

1. 「通話オーバーレイを同じURLで済ませるやつ」の設定画面の上部にある「OBSに設定するURL」の**コピー**を押します。
2. OBSの「ソース」の「+」から**ブラウザ**を選択し、名前を付けてOKを押します。
3. プロパティを次のように設定し、OKを押します。

   | 項目 | 値 |
   |---|---|
   | URL | コピーしたURL（通常は`http://localhost:4780/`） |
   | 幅 | 400 |
   | 高さ | 1人につき60程度（10人の場合は600） |

サーバーやチャンネルを移動しても、URLを変更する必要はありません。

## StreamKit Overlayからの移行

現在使用しているURLの`?`以降を、「通話オーバーレイを同じURLで済ませるやつ」のURLの末尾に付けます。文字の大きさや色などの設定がそのまま引き継がれます。

```
変更前  https://streamkit.discord.com/overlay/voice/1234/5678?icon=true&text_size=20&small_avatars=true
変更後  http://localhost:4780/?icon=true&text_size=20&small_avatars=true
```

HTMLの構造、クラス名、初期のCSSはStreamKit Overlayと同じです。カスタムCSSもそのまま使用できます。

ただし、設定画面で非表示にしたユーザーは、HTMLの要素ごと取り除かれます。`:nth-child(2)`のように順番でユーザーを指定しているCSSでは、対象がずれる場合があります。

## デザインの変更

アイコンの形や大きさ、横並び、立ち絵などは、設定画面から変更できます。詳しくは[カスタマイズ](04_customize.md)をご覧ください。

ご自身でCSSを書く場合は、OBSのブラウザソースの「カスタムCSS」に追記します。文字の大きさ・色・背景を変更する場合は、StreamKit Overlayと同様に`!important`が必要です。

正しく表示されない場合は、[トラブルシューティング](03_troubleshooting.md)をご覧ください。
