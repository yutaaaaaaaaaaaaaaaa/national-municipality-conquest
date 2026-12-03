# 全国市区町村争奪戦

GitHub Pagesで動作する3人用・統計ベース自治体争奪ゲームの初期土台です。

## ファイル構成
- `index.html` : 画面
- `style.css` : デザイン
- `script.js` : JSON読込・データ検査・一覧表示
- `data/criteria.json` : 19評価項目の定義
- `data/cities.json` : 自治体データ（現時点では空）

## GitHub Pages
リポジトリ直下に全ファイルを配置し、Settings → Pages → Deploy from a branch → main / root を選択してください。

## 自治体データの形式
各自治体は次の形で追加します。

```json
{
  "id": "JP-HOK-001",
  "name": "自治体名",
  "prefecture": "都道府県名",
  "type": "municipality",
  "values": {
    "population": 12345
  },
  "sources": {
    "population": {
      "source": "統計名・機関名",
      "year": 2025,
      "unit": "人",
      "url": "https://example.jp/"
    }
  }
}
```

未取得値は `0` で埋めず、項目自体を省略します。値を確認できた項目だけ登録してください。
`type` は `municipality` / `tokyo_ward` / `designated_city_ward` のいずれかを使用します。

## 注意
この段階では総合力や対戦判定はまだ有効化していません。19項目の年度・定義・対象範囲を揃え、全国分のデータを検証してから実装します。
