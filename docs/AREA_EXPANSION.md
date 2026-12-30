# 既存地区の更新と地区追加

## 地区接続の公開条件

新旧道路の追加・補正後は [問題報告の再生と接合検査](QUALITY_CHECK.md) も行う。重大な異常がある間は公開先を変更しない。旧版の検査数値は当時の参考値として扱う。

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

## 確定面の候補生成と公開条件

拓北7条2丁目、7・8条の拡張域、5条1〜5丁目を取得済みキャッシュから比較する手順。ルートで実行する。Python の Shapely 2、ijson、NumPy、Node、Playwright と Chrome が必要。Playwright が外部にある場合は `PLAYWRIGHT_PATH` を指定する。

```sh
# 5条の地区資料が未抽出の場合のみ python scripts/generate/takuhoku.py --district takuhoku-5
python scripts/generate/stage_faces.py takuhoku-7-2 takuhoku-7-8 takuhoku-5
python scripts/validate/surface_gate.py survey/derived/face-candidates/takuhoku-7-2 survey/derived/face-candidates/takuhoku-7-8 survey/derived/face-candidates/takuhoku-5
```

候補のみを `survey/derived/face-candidates/` に出力する。重なる地区は台帳順に同時に処理し、前の地区の車道・歩道・分離帯を後続地区から除外する。候補を別々に作った場合も地区間の重複を検査し、異常があれば公開しない。地区ごとの `review.geojson` は未確定線と方向不明の規制点を経緯度で出力する。walk は閉合できない線、missing は確定面に含まれない原線、selectionGaps は面選択用の補助線。各分類は重複し得る。比較には `audit.json` と `junction-番号-視点.jpg`（0 俯瞰・1 地上）を使う。ブラウザ検査ではローカルの候補だけを一時的に差し替え、実際の道路メッシュを読み込む。検査中も本番の登録と current.json は変更しない。`fresh-faces.py` は登録済み道路から離れたキャッシュ内の区間を探し、メモリ内で車道・歩道・縁石の回帰検査を行う。

通常の `pipeline.py` では publish の直前にも同じ検査を必須とする。候補だけを作るコマンドは自動公開しない。検査失敗、未閉合・未確定、設備の未登録、ブラウザ未確認の状態でリリースを切り替えない。新規地区では台帳に登録する前に候補を一時登録したブラウザで検査する。検査と目視による承認後に限り公開工程へ進む。地物未確定と規制方向未確認は別項目として記録する。

### 複数地区を同時に切り替える手順

1. 新規地区は取得・抽出済みの features.json と roads / traffic / fgd を用意し、共通の stage_faces、walk_faces を通す。既存の確定面を再処理する場合は同地区の raw 原線を使用できる。他地区の原線による代用は禁止する。境界の疑義は review.geojson と audit.json を照合し、必要な場合だけ python scripts/validate/boundary-review.py で保存済み XML の対象区間を照合する。分類の根拠を保存して再検査する。
2. surface_gate.py は重複・開放端・高低差・原線位置・設備・登録IDを確認し、editor-surfaces.mjs で保存と復元、full-scene.mjs で住宅・信号・全設備を含む index.html を検証する。境界編集では正常な入力と切断入力の両方を試す。候補の中身が検証中に変わった場合も失敗とする。
3. after-scene.json と after-*.jpg を確認する。合格した候補だけ python scripts/generate/publish_faces.py で準備する。確認後に同コマンドへ --activate を付ける。verified.json のハッシュを再照合し、旧リリースを保持したまま各 current.json と共通台帳 data/areas/index.json を置換する。途中失敗時は置換済みのファイルを戻す。手動で戻す場合は rollback-*.json の旧ポインタと台帳を組で復元する。初登録の地区は旧台帳に含まれない。
4. 地区の所有順は台帳に合わせる。公開後は index.html、editor.html、scraping/viewer_boundary.html が同一の台帳とリリースを参照する。エディタのための別道路データを作らない。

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
4. [統合手順](INTEGRATION.md) に従って connections.js と src/network.js の地区登録を更新し、fgd を有効化する。比較画面の地区メニューは共通台帳を参照する。index.html の既存シーンで確認する。設備は [既存カタログ](FACILITIES_LIBRARY.md) と buildArea を使い、補正IDを維持する。信号を自動追加しない。
5. 既存の editor.html で道路を手動変更した場合は該当道路の編集値を優先する。境界を変更した場合は旧範囲のFGDを使わない。建物と道路の重複検査は生成時の既定形状が対象。手動補正後は再確認が必要。

任意の未登録地区の名前解決、接続先や現況設備の自動確定には未対応。キャッシュの最小再生成単位は工程・地区で、道路ID単位の永続的な差分キャッシュは未実装。既設の接続検査は拓北用。別地区では接続数・開口・道路網の期待値をその地区に合わせて検査する。[データと数値](DATA_SOURCES.md) ・ [生成方式](ROAD_GENERATION.md)

## 拓北7・8条の追加と接続

`python scripts/generate/takuhoku.py` は拡張地区専用のオフライン取り込み。通常の単一町丁目の更新とは別に実行する。登録済み地区の閲覧には再実行不要。入力を更新する場合は次の順序で確認する。

1. `scraping/fgd_xml` の AdmArea 01102 が全町丁目を含むことを検査する。CommBdry では町丁目を復元できなかったため、取得済み Geoshape 国勢調査町丁・字等別境界（令和2年）の 01102160701〜705、01102160801〜805 を使用した。7条2丁目は既存地区として差し引く。9区画を一つの連続したリリースにまとめ、町境で同じ道路を分割登録しない。
2. `LOCAL_SOURCE`（既定は TEMP）配下の `aokan-district/r2ka01102.topojson`、`aokan-traffic-cache/jartic/202612010000/typeD_hokkaido.zip`、OSM の取得済み XML を使う。`scraping/fetch_geojson.py` の tile_targets で欠落を調べる。今回未取得の z16 は 58506/24041・24042。矩形は検索窓だけに使う。
3. `scraping/fgd_boundaries.geojson`、`kita_ward_merged.geojson`、`osm_boundaries.geojson` をストリーム選別する。抽出物と根拠一覧は `survey/derived/takuhoku-extension/`。元資料や対象町丁目が変わった場合は towns.json と features.json を退避して再抽出する。道路面の形状に応じて軸キャッシュを切り替える。
4. RdEdg の真幅道路から道路面を求め、対向境界の Voronoi 分枝を抽出する。短い欠落を相互最近傍で閉じるのは道路面の判定時だけ。短い交差点内部のリンクをまとめ、直線近似・丁字接続・方向統一を経て district.py の roads_for_area で沿道区間を選ぶ。元の道路縁と RdCompt 歩道を複数断面で測った中央値を幅員とする。座標からの算出値で、現地での実測値ではない。rdcl や幅員から中央線を推測しない。
5. 既存台帳の道路帯に含まれる区間を除く。接続では[共通断面](ROAD_GENERATION.md)で枝道の開口を判定し、確定面と敷地の所有範囲を旧断面から控除する。旧断面を優先する切り取りは確定面がない旧形式に限る。位置・法線・UV・頂点色を補間する。既設交差点の住宅・手動補正は再出力しない。追加地区は共通の縁石断面と切り下げを使い、微細な欠け・目地・草の描画を簡略化する。
6. BldA の外周・穴と fid を fgd.json の buildings・buildingInfo に同順で保存。[地区横断のPLATEAU照合](PLATEAU_INTEGRATION.md)を候補の道路・鉄道確定後に実行する。既存の CITYGML 指定を利用できる。未対応の白色建物だけを暫定高とし、同一タイルでも棟別の高さを保つ。敷地は siteTerrain から4cm下げ、道路、歩道、排水設備、建物を除く。詳細住宅と鉄道の置換対象は除外する。
7. 交通規制を照合して共通処理で roads.json・traffic.json・fgd.json を候補に保存する。単独スクリプトから current.json や台帳を変更しない。[地区の検査](QUALITY_CHECK.md) を実行し、異常のある版は配布しない。

## 拓北6条と鉄道を含む地区

6条1～5丁目は R2 の 01102160601～01102160605 と既存地区を比較し、道路面の所有範囲は登録順に控除する。地区の抽出窓に合わせて原線を切り、一般部の登録路線の端で取り残される地区内の小路・袋小路は、登録軸に接して原線と既存面だけで閉じる場合に限り retainedCaps に保存する。接合時は同一断面の対だけを打ち消し、異なる高さの露出部を側面でつなぐ。

単独の再検証では先行地区の公開済みの確定面を読む。前の地区を更新するときは、面を共有する後続地区を同じ候補セットに含める。鉄道のある地区は [鉄道生成手順](RAILWAY_GENERATION.md) で調査台帳を反映し、再検査する。鉄道のない地区のために架空の設備を生成しない。公開後の拓北駅への移動は index.html#station。

公開前に町丁目キャッシュがある地区では `python scripts/validate/district-coverage.py survey/derived/face-candidates/takuhoku-6` のように追加照合する。地区内の真幅道路から新旧の確定面と旧交差点メッシュを控除する。排水桝の開口は drain.js の底面投影で識別する。5 cm の照合余裕を超えた差分は coverage.json に保存する。行政界の未収録、道路途中の穴、登録軸に届く欠損はエラー。外周に接する差も面積と位置を記録し、個別に確認する。

拓北6条初回検査では原線で閉じる接続路と行き止まり合計2面を復元した。旧交差点の敷地側外周に残る差は6区間、計15.309㎡。うち約14.09㎡は既存モデルの東側の敷地境界（ローカル X 6.18〜6.94、Z 69.09〜119.02）で、確認済み旧モデルの道路幅を維持した。歩車道境界と敷地側の原線を分けて評価する。

## 道路のみ追加する場合

取得済みの町丁目境界とFGDから `python scripts/generate/takuhoku.py --district takuhoku-1-4` で候補を作る。従来と同じ stage_faces を呼ぶ。roadsOnly では建築、電柱、架線、標識、鉄道を追加しない。確定歩道の車道向き辺で排水候補を絞る。同じ両端を結ぶ別経路は正規化した経路による接尾辞で区別する。同形の道路はエラーにする。

未確定箇所は `python scripts/validate/boundary-review.py` でXMLと照合し、`python scripts/generate/stage_faces.py takuhoku-1-4` で再評価する。候補フォルダを指定した surface_gate.py の全検査と実描画確認まで公開先を維持する。登録後は[配信パック](LOADING_PIPELINE.md)も更新する。

### 別のPCでの再開

- 取得元は [データ仕様](DATA_SOURCES.md) を参照。既存の `scraping/` から fgd_boundaries.geojson、kita_ward_merged.geojson、osm_boundaries.geojson、fgd_xml/ を相対配置し、`LOCAL_SOURCE` を aokan-district/r2ka01102.topojson のある親ルートに設定する。保存済みの抽出結果を優先する。
- Git管理外の `survey/derived/takuhoku-1-4/` と `survey/derived/face-candidates/`（issue-xml.json と候補を含む）も引き継ぐ。Python 3.11、ijson、Shapely 2.1以降、numpy、mapbox-vector-tile、Node.js、Chrome、Playwrightを用意し、PYTHONPATHに scripts を含める。
- `node scripts/validate/candidate-preview.mjs survey/derived/face-candidates/takuhoku-1-4` はテスト専用のリリース解決を使い、通常画面の俯瞰、地上視点、未確定地点を撮影する。候補の `python scripts/validate/surface_gate.py survey/derived/face-candidates/takuhoku-1-4` と実描画・編集確認を通すまで公開しない。

## 町丁目ごとの段階反映（2026年12月28日）

親の16町丁目一括候補 takuhoku-1-4 は調査用に保持する。各3丁目を公開したため、以降は親を直接公開しない。既存リリースは変更せず、新規コードで未登録の連続した町丁目を切り出す。

1. scripts/generate/stage_towns.py に親コード、候補コード、表示名、町丁目コード列を指定する。例は下記。元の道路ID、計測範囲、軸、FGD地物IDを保持する。選択町丁目に属する道路と接道を選び、登録済み道路IDと既存確定面を除く。道路区間は接続ノードまでを保持するため行政界をまたぐことがある。survey/derived/候補コード の towns.json と survey-boundary.json は再開に必要。測量範囲そのものを町丁目境界で切ると隣接する歩道の閉合に必要な原線が失われる。
2. 原線上の狭い歩行通路は walk_faces.paired_access を使う。歩道原線が連続し、両側で敷地の折返しが通路の奥に平行に延び、他の道路軸と重ならず所有範囲内に面が収まる場合のみ復元する。原線が途切れるケースへ延長しない。scripts/validate/park-boundaries.py で確認する。
3. district-coverage.py の欠損位置を確認する。エラーがなくても大きな外周差は公開保留。surface_gate.py と publish_faces.py は登録済みの町丁目との重複を拒否する。全域の比較用候補は公開検査とは別に scripts/validate/frontage-review.py へ変更前後の候補フォルダを渡し、道路IDと原線が一致する場合だけ比較する。試験全域の集計と各公開候補の集計は合算しない。
4. 前述のブラウザ・編集・全景確認に加え、issue-replay.mjs に検査名と候補パスを渡して切替前に回帰検証。公開後は起動パックを更新し、候補パスなしで再生する。town-live.mjs に地区コード、住宅撮影計画の路線番号を渡すと通常版を撮影する。住宅の撮影候補は実写検証の合格数に含めない。

```sh
python scripts/generate/stage_towns.py takuhoku-1-4 takuhoku-1-4-c2 "拓北1〜4条2丁目" 01102160102 01102160202 01102160302 01102160402
python scripts/validate/district-coverage.py survey/derived/face-candidates/takuhoku-1-4-c2
```
この2丁目候補は被覆差が残っており未公開。検査エラーを無視して次の工程へ進めない。