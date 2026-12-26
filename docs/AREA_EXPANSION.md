# 既存地区の更新と地区追加

## 通常の更新

リポジトリ直下で Node 24 と Python 3.11以降を使用する。初回は NumPy・Shapely 2.1以上・ijson を導入する。PBFから道路グラフを再作成する場合は requests と mapbox-vector-tile も必要。

```sh
python3 scripts/pipeline.py --area '札幌市北区拓北7条2丁目'
python3 scripts/pipeline.py --boundary data/areas/takuhoku-7-2/boundary.geojson --dry-run
python3 scripts/pipeline.py --area takuhoku-7-2 --stage validate
python3 scripts/pipeline.py --inspect-error warning-001
```

既定は保存済みFGD・GeoJSON、地区道路とJARTIC／OSM由来の交通規制を利用する。FGD抽出、歩道生成、設備配置、投影面の検証には既存の fgd.py／verify_fgd.py／fgd.mjs を呼ぶ。地区・接続の検査に通った版だけを releases/ に保存し、current.json を一度に切り替える。index.html、設備編集、比較画面は同じ版を読み、ブラウザに保存済みの補正は従来と同じ地区IDで適用される。

|工程|既存の処理・入力|出力|
|---|---|---|
|fetch|保存済みGeoJSON。明示更新時は fetch_geojson.py が指定地区＋余裕のあるBBoxを対象に Z16 タイルを選択|結合GeoJSON・取得元と時刻。保存済みスナップショットの取得日は不明として記録|
|roads|既存 roads.json。境界変更や --rebuild-roads では district.py がPBFを使用|道路ID・経路・境界・車線属性のJSON|
|traffic|取得済み traffic.json。再生成時は import_traffic.py が roads.json と規制キャッシュまたは --jartic／--osm を使用|交通規制・標識候補・未解決情報|
|generate|既存 fgd.py が道路・規制、保存済みFGD、GeoJSON、walk-edits.geojson を使用|fgd.json、比較GeoJSON、形状・配置の診断、出典|
|validate|既存地区・接続検査と生成時のFGD診断|集計と詳細JSON。重大な新規異常は反映を停止|
|publish|検査済みの成果物だけを使用|版ごとの一式と current.json|

--stage で1工程を実行する。前の工程のキャッシュがなければ、その工程を先に実行する。--no-publish で全検査まで実行できる。中断後は同じ引数で再開し、出力ハッシュが一致する完了工程を再利用する。--resume は既定の再利用を明示する。--force は対象の工程を再実行する。キャッシュは --cache で永続的な場所に変更できる。

通信は --online の指定時のみ許可する。--online --refresh-sources は取得の明示更新。キャッシュがあるタイルは失敗時に再利用し、道路中心線タイルをそろえられなければ保存済み結合GeoJSONを使う。道路外形はFGDを優先する。通常実行では元のGeoJSON・roads.json・traffic.json・補正ファイルを上書きしない。

境界は登録済み地区内の単一外周に限る。既存境界と等しければ道路グラフを再利用。異なる場合はPBFキャッシュまたは --online、更新する交通規制の原資料が必要。道路IDが消える変更や既設接続を壊す変更は自動反映しない。

## 手動での再生成

地図の再取得をせず、個別に実行する場合の手順。

```sh
python3 -m pip install "shapely>=2.1,<3" numpy ijson
python3 scripts/generate/fgd.py --area data/areas/takuhoku-7-2
python3 scripts/validate/check_connections.py
node scripts/validate/district.mjs
python3 -m http.server 8080 --bind 127.0.0.1
```

1. 地区フォルダに [道路グラフ・境界](DISTRICT_GEOMETRY.md) の roads.json と [取得済み規制](TRAFFIC.md) の traffic.json を用意する。建物は roads.json の fgdBuildings が true の地区のみ。今回の対象は拓北7条2丁目のみ。
2. --area を地区フォルダに変える。--source の既定値は scraping。既存の座標変換と道路グラフを使って fgd.json を生成し、scripts/validate/fgd.mjs と scripts/generate/verify_fgd.py で実メッシュと照合する。comparison.geojson は検証用。生成前に既存ファイルの差分を確認する。大きな境界変更や道路編集後は再検証する。
3. [比較画面](../scraping/viewer_boundary.html)で赤い未閉合線、桃色の道路縁、緑の歩道構成線を確認する。必要な線だけ手描きし同種の端点に8画素以内で合わせ、補正線を保存する。同じブラウザでは3Dの再読み込みで新しい境界を断面に反映する。地区全体の面を再確定する場合は walk-edits.geojson を地区フォルダに保存して上記生成コマンドを実行する。別ファイルを使うときは --patch でパスを渡す。補正は追加線専用。別経路の近接端点は自動接続しない。閉合が不十分なときは新しい比較データで確認してから再実行する。
4. [統合手順](INTEGRATION.md) に従って connections.js と src/network.js の地区登録を更新し、fgd を有効化する。比較画面の読込先も対象地区に合わせる。index.html の既存シーンで確認する。設備は [既存カタログ](FACILITIES_LIBRARY.md) と buildArea を使い、補正IDを維持する。信号を自動追加しない。
5. 既存の editor.html で道路を手動変更した場合は該当道路の編集値を優先する。境界を変更した場合は旧範囲のFGDを使わない。建物と道路の重複検査は生成時の既定形状が対象。手動補正後は再確認が必要。

任意の未登録地区の名前解決、接続先や現況設備の自動確定、複数地区の同時読込には未対応。キャッシュの最小再生成単位は工程・地区で、道路ID単位の永続的な差分キャッシュは未実装。既設の接続検査は拓北用。別地区では接続数・開口・道路網の期待値をその地区に合わせて検査する。[データと数値](DATA_SOURCES.md) ・ [生成方式](ROAD_GENERATION.md)
