# 拓北7条2丁目　2026年12月27日　屋根と未照合壁面

[40道路の比較と撮影候補](../../../../docs/district/housing-roofs/index.html) ／ [撮影用CSV](../../../../docs/district/housing-roofs/shots.csv) ／ [家屋別の再開台帳](../../../../data/areas/takuhoku-7-2/housing-resume.json)

## 参照範囲

- [既存調査](takuhoku-7-2-housing.json) の streetView は7地点9方向で、住宅試験用は4地点6方向。前回セッションでの新規閲覧、停止時刻、枠の消費量は確認不能。
- 今回は Playwright の独立した Chrome で既存1地点（43.1573469, 141.3792075）の画面起動を確認した。HTTP 200、パノラマURL、ビューアの canvas とストリートビューの画面表記を確認。写真の描画内容は解析せず、保存もしていない。[Google 利用指針](https://about.google/brand-resource-center/products-and-services/geo-guidelines/) の Street View に従い、画像のデータ化、トレース、アプリによる情報抽出は行わない。
- KartaView 公開収録線は z15 の 29252/12020 と 29252/12021 で各0件。Wikimedia Commons の 43.1578,141.3786 から350mの位置情報検索では駅の写真1件。検索範囲外、位置情報なしの写真の有無は未確定。survey/inbox 内の追加撮影資料は0件。
- [国土地理院 全国最新写真（シームレス）](https://maps.gsi.go.jp/development/ichiran.html) を加工。取得済みz18、撮影年月不明。元の住宅データと計測高、調査済みの5棟は維持した。個別外観のない128棟のうち、過去の地上資料記録なし123棟、記録あり5棟。航空写真の確認は地上調査の件数に含めない。

## 採否と再開手順

- scripts/survey/roof_review.py は建物外周から1.25m以上内側の画素と既存参考色を比較。4領域の中央値と全体中央値の距離、中心色に近い画素の割合、既存色との差を検査。閾値は当該画像のスクリーニング用。影や材料、塗色は確定できない。個別記録の屋根を優先する。色むら25、既存色との差2、標本不足1、元色なし1を保留。データは housing-roofs.json にID、採否、画像のハッシュ、原線の始点を保存。
- 路線10の11棟で初回試験、採用8棟。40道路への適用後、家屋086・088・093・117の明るい屋根で初回補正の色差が悪化した。共通の反射色換算を修正して再撮影。北を上にした同一正射投影で、屋根内側の中央値のsRGB座標間距離は99棟の中央値で124.04 → 10.82 → 3.16。照明の調整に使った画像に対する値であり、独立した実写検証ではない。
- 既存の比較済み2壁面を維持。未照合649面中155面は歩道を45cm内側に縮めた領域を1m刻みで調べ、壁の中央と左右への視線が建物外周で遮られない平面上の候補あり。ほか494面は正対方位のみ。植栽・塀・積雪や実際の安全性は現地で判断。屋根形状、外壁、開口、外構など追加写真で確認できない要素は更新しない。
- 次の地上撮影は路線25から。使用許諾、位置、撮影方向、撮影日、水平画角を添えて survey/inbox へ。既存の住宅パイプラインで対象IDと壁面を照合して承認し、対象棟だけビルドする。既存番号は維持。撮影済みでも比較承認までは未照合として扱う。

## 差分コマンド

リポジトリ直下で実行。Python は scripts を PYTHONPATH に、JS は Playwright と Chrome を使用。屋根入力が不変なら最初の2行は不要。再照合時は --cache で取得済みタイルのフォルダを指定できる。屋根検査は --street 道路ID、ビルドは --house 124 のように範囲を限定できる。

```sh
python scripts/survey/roof_review.py
node scripts/library/build.mjs --roofs
python scripts/survey/housing_resume.py
python scripts/survey/housing_shots.py
node scripts/validate/housing-roofs.mjs after
python scripts/survey/roof_compare.py after
node scripts/validate/roof-viewers.mjs
python scripts/survey/shot_report.py
node scripts/validate/roof-report.mjs
```

既存の before を保持する。外周や撮影範囲が変われば別の比較系列を作る。地上写真の追加時は屋根検査を再実行せず、該当棟の地上視点から外形・色・開口・外構を再検証する。

## 2026-12-28 地上資料の追加照合

[Googleの地図利用ガイド](https://about.google/brand-resource-center/products-and-services/geo-guidelines/) の Street View に関する禁止用途に従い、画像から窓や外観のデータを抽出しない。町丁目名とCC BYを組み合わせた検索、札幌市の公開資料でも、外観データ化できる利用条件と建物IDの対応をともに確認できる地上写真は見つからなかった。不動産掲載画像は採用していない。既存の資料判定を保持する。

`node scripts/validate/housing-queue.mjs` で通り別の重複、各棟の壁面ID、HTMLとGLBの対応を検査する。照合結果は housing-resume.json に記録する。ファイルの存在確認と実写検証は個別に判定する。

## 拓北1〜4条3丁目の公開後の地上調査（2026年12月28日）

- [Mapillary](https://www.mapillary.com/app/?lat=43.1578&lng=141.37865&z=16.9) を Playwright の独立した Chrome で閲覧。縮尺16.9と15.6で対象街区の内側に収録線は見えず、広域では北側と南側の別の通りに収録線を確認した。収録の不存在までは断定しない。
- 町丁目の外接矩形に余裕を持たせた範囲を [Panoramax](https://api.panoramax.xyz/api/search?bbox=141.376216,43.156558,141.38107,43.159058&limit=10) と [OSM France](https://panoramax.openstreetmap.fr/api/search?bbox=141.376216,43.156558,141.38107,43.159058&limit=10) の公開検索で確認。ともに HTTP 200、0件。Google Street View は[利用指針](https://about.google/brand-resource-center/products-and-services/geo-guidelines/)上、画像から形状データを起こせないため不採用。販売物件の写真も個別の利用許諾と建物IDの根拠がないため不採用。新規持込写真なし。
- [路線25の撮影候補](../../../../docs/tasks/startup/takuhoku-1-4-c3/live/shots.json) のみ事前に実景側の撮影方位・水平画角で通常画面をレンダリング。[11視点の一覧](../../../../docs/tasks/startup/takuhoku-1-4-c3/live/route25.jpg) はシミュレーションで、撮影済み・比較済みには数えない。近接して全体が収まらない壁面は現地で距離を取り直し、実際の画角と位置で再レンダリングする。家屋001・003・061・108・117・124。確認済み外観と屋根は保持。再開台帳の groundFollowup に保存した。
