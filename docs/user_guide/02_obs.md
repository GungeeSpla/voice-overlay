# OBS に映す

## 追加のしかた

1. voice-overlay の設定画面で、「OBS のブラウザソースに入れる URL」の横の **コピー** を押します。

   設定画面を閉じてしまったときは、`voice-overlay.exe` をもう一度ダブルクリックすると開きます。

2. OBS の「ソース」の **+** → **ブラウザ** を選び、名前を付けて OK を押します。
3. プロパティを次のようにします。

   | 項目 | 入れる値 |
   |---|---|
   | URL | コピーした URL (ふつうは `http://localhost:4780/`) |
   | 幅 | 400 |
   | 高さ | 1人につき 60 くらい (10人なら 600) |

4. OK を押します。許可したサーバーの通話に入ると、参加者が出ます。

**URL はこの先ずっと同じです。** サーバーやチャンネルを移っても、OBS で変えるものはありません。

## StreamKit から乗り換えるとき

1. 今のブラウザソースの URL から、`?` より後ろをコピーしておきます。
2. URL を voice-overlay のものに置き換え、コピーした部分を後ろに付けます。

   ```
   変更前  https://streamkit.discord.com/overlay/voice/1234/5678?icon=true&text_size=20&small_avatars=true
   変更後  http://localhost:4780/?icon=true&text_size=20&small_avatars=true
   ```

**カスタム CSS は変えなくて大丈夫です。** HTML の作り・クラス名・初めの見た目を、StreamKit と同じにしてあります。StreamKit の画面で選んだ文字の大きさや色なども、`?` より後ろを付ければそのまま引き継がれます。

違いは1つだけです。設定画面の「映さない人」で選んだ人は、隠れるのではなく、並びから外れます。`:nth-child(2)` のように**順番で**人を指定している CSS は、数え方がずれることがあります。

## 見た目を変える

ブラウザソースの「カスタム CSS」の末尾に足します。

**名前を消して、アイコンだけにする**

```css
.voice_username { display: none; }
```

**横に並べる**

```css
.voice_states { display: flex; flex-wrap: wrap; gap: 12px; }
.voice_state { display: flex; }
.voice_username { white-space: nowrap; }
```

**話していない人を薄くする**

```css
.voice_state { opacity: 0.5; }
.voice_state.wrapper_speaking { opacity: 1; }
```

**文字を大きくする**

```css
.voice_username span { font-size: 20px !important; }
```

文字の大きさ・色・背景を CSS で変えるときは、StreamKit と同じく `!important` が要ります。

特定の人を隠すのに CSS は要りません。設定画面の「映さない人」で選べます。

うまく映らないときは [困ったとき](03_troubleshooting.md) を見てください。
