# バブルチャートの設定キーの一覧

<!-- 生成したファイル。手で直さない。作り直しは docs の usage-skill の手順（UPDATE_USAGE=1 で作品の usage の試験を走らせる） -->

## 書き方

visual.json の `visual.objects.<オブジェクト>` に、`[{ "properties": { "<キー>": { "expr": { "Literal": { "Value": "…" } } } } }]` の形で書く。値の書き方：

- 文字・選択：`'値'`（単引用符で囲む。中の単引用符は 2 つ重ねる）
- 真偽：`true` / `false`
- 数：`12D`（D を付ける）
- 色：`{ "solid": { "color": { "expr": { "Literal": { "Value": "'#RRGGBB'" } } } } }`（Literal の代わりにテーマの色 `ThemeDataColor` も書ける）
- 「項目ごとに書く」の欄は、`properties` と並べて `selector` を付けた要素に書く。`selector` の書き方は SKILL.md の「1 つの項目の色を変える」
- 書いていないキーは既定値。選べる値の表示名は書式ペインでの名前で、visual.json には左の値を書く

## フィールドの欄

visual.json の `visual.query.queryState.<キー>.projections` に、フィールドを並べる。

| 視覚化ペインの名前 | キー | 種類 | 説明 |
|---|---|---|---|
| 項目 | `item` | 列 | 線でつなぐ単位の列（事業・店舗・製品など） |
| 時期 | `period` | 列 | 線でつなぐ順番の列（年・年月・日付など）。日付の階層のままでもよい |
| X 軸 | `x` | 値 | 横の位置にする値 |
| Y 軸 | `y` | 値 | 縦の位置にする値 |
| サイズ | `size` | 値 | 円の面積にする値（任意） |
| ツールヒント | `tooltips` | 値 | ツールヒントに追加する値（任意） |

## バブル

| 書式ペイン | キー | 型 | 既定 | 選べる値 | 説明 |
|---|---|---|---|---|---|
| 最大の直径 (px) | `bubbles.maxSize` | 数 |  |  | サイズが一番大きい円の直径。ほかの円は、面積がサイズの値に比例する大きさになる。空欄ではビジュアルの大きさに合わせる |
| 画像としてコピー | `bubbles.copyButton` | 真偽 | `true` |  | マウスを乗せたときに、右下にコピーのボタンを表示する |

## 色

| 書式ペイン | キー | 型 | 既定 | 選べる値 | 説明 |
|---|---|---|---|---|---|
| （項目の名前） | `dataPoint.fill` | 色 |  |  | 項目ごとに書く（selector）。 |

## 線

| 書式ペイン | キー | 型 | 既定 | 選べる値 | 説明 |
|---|---|---|---|---|---|
| 線 | `trail.show` | 真偽 | `true` |  |  |
| 幅 (px) | `trail.width` | 数 | `2` |  |  |
| 矢印 | `trail.arrows` | 真偽 | `true` |  | 時期の進む向きを矢印で表示する |

## ラベル

| 書式ペイン | キー | 型 | 既定 | 選べる値 | 説明 |
|---|---|---|---|---|---|
| ラベル | `labels.show` | 真偽 | `true` |  |  |
| 時期 | `labels.period` | 真偽 | `true` |  | 項目ごとに、最初と最新の時期を表示する |
| フォント | `labels.fontFamily` | 書式（fontFamily） | `Segoe UI` |  |  |
| フォント | `labels.fontSize` | 書式（fontSize） | `9` |  |  |
| フォント | `labels.bold` | 真偽 | `false` |  |  |
| フォント | `labels.italic` | 真偽 | `false` |  |  |
| フォント | `labels.underline` | 真偽 | `false` |  |  |
| フォントの色 | `labels.fontColor` | 色 | `#605E5C` |  | 円の外に表示する時期の色。項目の名前は、円と同じ色にする |

## 4 区画

| 書式ペイン | キー | 型 | 既定 | 選べる値 | 説明 |
|---|---|---|---|---|---|
| 4 区画 | `quadrants.show` | 真偽 | `false` |  |  |
| 区切り | `quadrants.split` | 選択 | `average` | `average`（平均）、`median`（中央値）、`value`（指定値） | 平均と中央値は、項目ごとの最新の値から計算する |
| X 軸の値 | `quadrants.xValue` | 数 |  |  | 空欄では平均の位置で区切る |
| Y 軸の値 | `quadrants.yValue` | 数 |  |  | 空欄では平均の位置で区切る |
| 左上の名前 | `quadrants.topLeft` | 文字 |  |  |  |
| 右上の名前 | `quadrants.topRight` | 文字 |  |  |  |
| 左下の名前 | `quadrants.bottomLeft` | 文字 |  |  |  |
| 右下の名前 | `quadrants.bottomRight` | 文字 |  |  |  |
| フォント | `quadrants.fontFamily` | 書式（fontFamily） | `Segoe UI` |  |  |
| フォント | `quadrants.fontSize` | 書式（fontSize） | `9` |  |  |
| フォント | `quadrants.bold` | 真偽 | `false` |  |  |
| フォント | `quadrants.italic` | 真偽 | `false` |  |  |
| フォント | `quadrants.underline` | 真偽 | `false` |  |  |
| フォントの色 | `quadrants.fontColor` | 色 | `#605E5C` |  |  |

## X 軸

| 書式ペイン | キー | 型 | 既定 | 選べる値 | 説明 |
|---|---|---|---|---|---|
| タイトル | `xAxis.titleShow` | 真偽 | `true` |  |  |
| 最小値 | `xAxis.min` | 数 |  |  | 空欄では、すべての円が収まる範囲にする |
| 最大値 | `xAxis.max` | 数 |  |  | 空欄では、すべての円が収まる範囲にする |
| 表示単位 | `xAxis.unit` | 選択 | `auto` | `auto`（自動）、`0`（なし）、`1`（十）、`2`（百）、`3`（千）、`4`（万）、`5`（十万）、`6`（百万）、`7`（千万）、`8`（億）、`9`（十億）、`10`（百億）、`11`（千億）、`12`（兆） |  |
| 値の小数点以下の桁数 | `xAxis.precision` | 選択 | `auto` | `auto`（自動）、`0`（0）、`1`（1）、`2`（2）、`3`（3） |  |
| フォント | `xAxis.fontFamily` | 書式（fontFamily） | `Segoe UI` |  |  |
| フォント | `xAxis.fontSize` | 書式（fontSize） | `9` |  |  |
| フォント | `xAxis.bold` | 真偽 | `false` |  |  |
| フォント | `xAxis.italic` | 真偽 | `false` |  |  |
| フォント | `xAxis.underline` | 真偽 | `false` |  |  |
| フォントの色 | `xAxis.fontColor` | 色 | `#605E5C` |  |  |

## Y 軸

| 書式ペイン | キー | 型 | 既定 | 選べる値 | 説明 |
|---|---|---|---|---|---|
| タイトル | `yAxis.titleShow` | 真偽 | `true` |  |  |
| 最小値 | `yAxis.min` | 数 |  |  | 空欄では、すべての円が収まる範囲にする |
| 最大値 | `yAxis.max` | 数 |  |  | 空欄では、すべての円が収まる範囲にする |
| 表示単位 | `yAxis.unit` | 選択 | `auto` | `auto`（自動）、`0`（なし）、`1`（十）、`2`（百）、`3`（千）、`4`（万）、`5`（十万）、`6`（百万）、`7`（千万）、`8`（億）、`9`（十億）、`10`（百億）、`11`（千億）、`12`（兆） |  |
| 値の小数点以下の桁数 | `yAxis.precision` | 選択 | `auto` | `auto`（自動）、`0`（0）、`1`（1）、`2`（2）、`3`（3） |  |
| フォント | `yAxis.fontFamily` | 書式（fontFamily） | `Segoe UI` |  |  |
| フォント | `yAxis.fontSize` | 書式（fontSize） | `9` |  |  |
| フォント | `yAxis.bold` | 真偽 | `false` |  |  |
| フォント | `yAxis.italic` | 真偽 | `false` |  |  |
| フォント | `yAxis.underline` | 真偽 | `false` |  |  |
| フォントの色 | `yAxis.fontColor` | 色 | `#605E5C` |  |  |

## 凡例

| 書式ペイン | キー | 型 | 既定 | 選べる値 | 説明 |
|---|---|---|---|---|---|
| 凡例 | `legend.show` | 真偽 | `true` |  | 円の大きさと、時期の進む向きの説明を上に表示する |
| フォント | `legend.fontFamily` | 書式（fontFamily） | `Segoe UI` |  |  |
| フォント | `legend.fontSize` | 書式（fontSize） | `9` |  |  |
| フォント | `legend.bold` | 真偽 | `false` |  |  |
| フォント | `legend.italic` | 真偽 | `false` |  |  |
| フォント | `legend.underline` | 真偽 | `false` |  |  |
| フォントの色 | `legend.fontColor` | 色 | `#605E5C` |  |  |

