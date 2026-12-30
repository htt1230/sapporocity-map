# 拓北整備の進捗

[作業原本](TAKUHOKU_MASTER_PLAN.md) ／ [住宅別台帳](../../data/areas/takuhoku-7-2/housing-resume.json)

日時順。各項目の最終記録を優先する。起動計測から開始し、後続の工程は着手まで未開始とする。

### 2026/12/28 15:18:47 JST

作業中　初期読み込み。既存版の計測と長時間処理の切り分け。

### 2026/12/28 15:20:56 JST

計測中　初回観測は起動68.54秒、Long Task最大33.86秒。従来の描画回数は後処理最終パスのみなので、全パスを集計する比較計測に切り替える。町丁目は北区の保存済みR2境界から拓北36件、うち未登録は1〜4条16件と確認。

### 2026/12/28 15:28:09 JST

初回の全パス計測を `scripts/validate/startup.mjs baseline` に保存。`src/initial-ground.js` と `src/ground-worker.js` で道路接合と地区地表を分離し、`facilities.js` は既存の面索引を優先。次に同一画角で検査。

### 2026/12/28 15:31:16 JST

Worker試験2回目は64.28秒、最大停止9.78秒。中央線の二重生成を `model.js` で除去。取得済み入力と補正の一致時だけ使う圧縮メッシュを `node scripts/generate/startup.mjs` で生成中。

### 2026/12/28 15:33:16 JST

起動パック4点生成済み。`index.html`, `style.css`, `src/loading.js`, `main.js`, `src/world.js` で実工程の表示と起動ログ保存に変更。実ブラウザで計測し、既存6視点も再生。

### 2026/12/28 15:34:36 JST

事前生成試験で操作可能22.17秒、最大停止9.09秒、JSヒープ398MiB。GPU初回処理が残る。標示作業と並行して `scripts/generate/takuhoku.py --district takuhoku-1-4` で既存データから道路限定の候補を抽出。未公開。

### 2026/12/28 15:38:34 JST

道路審査用候補は1〜4条359区間、歩道163面、未確定分類に計48件あり。`src/vendor/road-marking-engine` の v0.2.0 を `alignment.js`・`roads.js`・`road-catalog.js` から使用。`main.js` に非列挙属性のFGD参照を再接続。最初の道路試験でエンジン必須の分割配列の欠落を検出し追加。

### 2026/12/28 15:47:21 JST

6件再生で境界286221点・接続1935点にエラーなし、最大段差0.002003027650061995 m。新規地区のID衝突を解消し仮接続8件は庭園路の原線と照合済み。未確定 walk 10、missing 18、edge 12。追加3件の排水と1件の歩道端で公開保留。次は建築物面グループを保持した版と近接時の蓋LODを検証。

### 2026/12/28 15:52:56 JST

`src/mesh-transfer.js` のグループ保持、近接LOD、住宅敷地の署名を追加。起動パック5点を再作成。候補境界審査中。`docs/PERFORMANCE.md`、`LOADING_PIPELINE.md`、`ROAD_MARKING_INTEGRATION.md` と既存の道路・地区・標示・検査仕様を更新。公開版の同時負荷下の試験は32.72秒、単独再計測が必要。

### 2026/12/28 15:54:35 JST

未公開の拓北1〜4条を再検査。排水エラー3→0、歩道開放端1→0、548462境界標本で検出エラーなし。未確定40件が残り公開ゲートが停止。庭園路を機械的に足す試験では未閉合長が増えたため採用せず。現行版の最終試験を開始。

### 2026/12/28 15:58:48 JST

現行4地区、詳細住宅5、白色建物2598棟と鉄道・設備の全景検証、6件再生に合格。`first-frame.mjs` で描画の主な停止を getProgramInfoLog と特定し、SSAOの実描画先に合わせて再計測。`barato-corridor.mjs` で東西2.82km、44写真断面、標示API8項目を検査。

### 2026/12/28 16:01:59 JST

茨戸福移通は `scripts/validate/barato-fgd.py` で東西2.82kmに限り原線を取得済みファイルから抽出し `data/barato-fgd.json` に保存。`arterial.js` で既存地区の外も対向境界を照合し、7断面の中央値で局所拡幅への追従を抑制。西側の5cm超の照合候補は308→11。`ssao.js` の実描画先での事前準備後に操作可能13.68秒・最大停止1.13秒を観測。

### 2026/12/28 16:04:10 JST

西側標示・道路縁の補正後に `issue-replay.mjs arterial` で6視点、1946接続、286221境界、最大2.003mm、異常なし。新規地区のエディタ補正・設備削除・再読込も候補ルートで合格。`scripts/validate/housing-queue.mjs --record` で40道路133棟を重複なく照合し、台帳に利用判断を記録。実写の追加反映なし。使用後の面索引を解放して再計測。

### 2026/12/28 16:06:27 JST

最新の配信版は `14c8b39ef41d7d54` の5パック。`startup.mjs repeat` で操作可能11.27秒、最長停止0.94秒、初回JSヒープ691MiB、GC後159MiB。`full-scene`、`surface-browser`、6件再生を再確認。未公開地区の実描画・要確認地点を `docs/tasks/startup/takuhoku-1-4` に保存中。旧試験パックは survey/derived/startup-experiments に分離。

### 2026/12/28 16:16:24 JST

追加検査。`surface_gate.py` に真幅道路が車道内部へ5cm超入り込む誤分類検査を追加。既存4地区は0、拓北1〜4条の旧候補で33区間2066.4m。公園の24端点すべてが庭園路等に接続。XMLの接線を用いて切り分けを再検証中。時計・表示を保存後もパックを使用する試験に合格。

### 2026/12/28 16:22:44 JST

拓北1〜4条の候補で公園開口を共通処理により12組分離。`walk_faces.py`、`surface_gate.py`、`park-boundaries.py` で再発検出。車道に埋もれた原線33→0、edge 12→0、walk 10→6、missing 18→15。Zドライブに検証用の一時フォルダを置いて候補の同一視点を再撮影。`startup/comparison.html` に収録。

### 2026/12/28 16:25:27 JST

## 再開時に優先する記録

[撮影比較](startup/comparison.html) ／ [着手時](startup/baseline.json) ／ [変更後](startup/repeat.json) ／ [候補の未確定座標](startup/takuhoku-1-4/review.json) ／ [住宅別再開台帳](../../data/areas/takuhoku-7-2/housing-resume.json)

- **初期読み込み・検証中**　主な停止は接合切断、地区地表の生成、設備の繰り返し面検索、描画先に合わないシェーダー準備。main.js、src/initial-ground.js、ground-worker.js、ground-pack.js、mesh-transfer.js、generators/build-ground.js、renderer/facilities.js、ssao.js、src/startup-view.js で分離・共有。5ファイル45,147,636バイト。初回描画65.620→11.253秒、操作可能65.656→11.273秒、最大停止33.619→0.940秒、Long Task 14→33件、50ms超過合計63.861→5.663秒。短時間40.4→63.49 FPS、描画1397→1396回。JSヒープ228→691MiB、変更後のGC後159MiB。変更前のGC後は未計測。外部配信環境の転送速度、全地区の基礎データ読込、補正時の再構築コストが残る。
- **読み込み画面・実装済み**　index.html、style.css、src/loading.js と main.js で12工程、経過、転送、エラー、再試行を管理。時計・表示変更時の道路パック再利用も検査した。[配信手順](../LOADING_PIPELINE.md)。
- **茨戸福移通・検証中**　東西2.82km、保存済み写真44断面、原線116/125/51本（道路縁/歩道/分離帯）。arterial.js と data/barato-fgd.json。照合できた断面で5cm超337/702→40/855、未対照531。全標示や設備の実写確定は未完。[照合結果](startup/arterial.json)。既存版で6件のログ再生、接続1946点、最大2.003mmを維持。
- **標示・共通API導入済み**　alignment.js、model.js、src/generators/roads.js、marking-engine.js、src/road-catalog.js と [連携仕様](../ROAD_MARKING_INTEGRATION.md)。エンジン8項目を検査。全現地標示の位置の確認は別途必要。
- **全域・公開保留**　36町丁目のうち5〜8条20町丁目が通常表示。1〜4条16町丁目は未公開候補。道路367区間、車道14面、歩道162面、推定排水479、蓋418、草314。接合検査の新旧5地区合計553453標本、異常0、対照交差点19/19・62/62。公園付近に鋭い端部が残り、未確定は歩道未閉合6・面外原線15（分類重複あり）。新規候補の current.json と公開台帳は切り替えていない。対象コードは scripts/generate/{takuhoku,walk_faces}.py、src/area.js、scripts/validate/{surface_gate.py,park-boundaries.py,candidate-preview.mjs,editor-surfaces.mjs}。検証時にCドライブの空きが0になったため、Chromeの一時保存先だけ作業用の survey/derived/browser-temp に変更した。
- **PLATEAU・既存再利用完了**　全景検査で白色2598棟のうち2546棟がPLATEAU、詳細5棟と踏切2か所を維持。再取得なし。
- **住宅・資料不足**　scripts/validate/housing-queue.mjs で40道路133棟の配布物を照合。既存地上資料10棟、航空調査128棟、屋根反映99棟、HTML・GLB 133棟、部分詳細5棟、比較済み2壁、未確認649壁、全棟実写合格0。今回の追加調査反映0。再開時は[利用判断](../../survey/sapporo/kita-ku/takuhoku/takuhoku-7-2-roof-review.md)と台帳を使い、利用根拠があり建物と対応する新資料だけを対象にする。
- **次回**　起動ログの地表索引生成とメモリ消費を分割計測し、表示範囲外の詳細読込を削減。幹線は残差の大きい断面だけを再照合。追加地区は最長の面外原線27.038m（北緯43.14708266、東経141.38467450付近）と園路端部から、抽出済みXMLと所有範囲の切断を比較する。補正後は [地区手順](../AREA_EXPANSION.md) に従い未確定と自動検査を両方解消し、公開版切替後に起動用パックを再作成する。
- **編集・候補試験完了**　367区間版で境界補正、設備編集、保存・復元を再検査し、対象1地区のエラー0。[検証](startup/takuhoku-1-4/mesh-audit.json)・[編集](startup/takuhoku-1-4/editor.json)。

### 2026/12/28 17:50:43 JST

3丁目を先行候補として抽出。拓北1・2・3・4条の各3丁目、146区間、車道1面・歩道75面、未確定0。行政界欠落0、外周差0.2946㎡が1箇所。Playwrightで推定排水210・蓋175・草138、配置エラー0。茨戸福移通の従来の5cm超40件はすべてT字交差点の北側すり付け区間。交差点と東西の原線参照を共通化し断面の再照合中。公開判定は保留。

### 2026/12/28 17:56:19 JST

全域の試験候補 survey/derived/face-candidates/frontage-check（公開不可）で、同一の歩道原線をまたぐ狭い通路について、両側の真幅道路の折返し・方向・他の道路軸との非干渉を検査。7箇所を復元し walk 6→5、missing 15→8、edge 0。公園の確認は別途継続。公園・出入口の試験3件合格。
先行4町丁目は再生成後も検査ハッシュ一致。全地区391873標本・接合1946点・対照19/19、62/62・ログ再生6件、最大段差2.003mm、エディタ・全景・踏切検査に合格。差分1件は軸から39.274mの道路外縁で、内部欠損・登録軸の切断を検出せず。茨戸福移通の同一照合条件で5cm超40→0/855、未対照531は別管理。
検査済みの takuhoku-1-4-c3 のみ通常版に追加。旧地区の公開先を保持。36町丁目中24町丁目登録。起動用パックと通常画面を再検証する。

### 2026/12/28 18:05:58 JST

## 通常版反映と次回の再開点

- **公開済み**　拓北1〜4条の各3丁目（takuhoku-1-4-c3、f56285eb054397af）。登録町丁目は主地区1、7〜8条拡張9、5条5、6条5、今回4の計24/36。登録済みFGD道路586区間に重複IDなし。現在の通常版は [6パック](../../src/generated/snapshot.js) 合計49,769,482バイト。Playwrightで差替えなしの通常版から6個を読込、追加146区間、配置問題0。[俯瞰](startup/takuhoku-1-4-c3/live/towns.jpg)・[地上](startup/takuhoku-1-4-c3/live/street.jpg)・[公開後の問題再生](../road-regression/issues/c3-live/audit.json)で6件、接合1946点、最大2.003mm、異常0。手順は[地区拡張](../AREA_EXPANSION.md)。
- **未公開**　[全域比較](startup/takuhoku-1-4/frontage-review.json) は元の16町丁目で計測。原線15本のうち7本を復元。残り8本は所有範囲端4、登録軸横断2、敷地端1、短い原線1。未閉合5件はこの内数。最長27.038mは1条4丁目側の所有範囲端。園路開口12組のうち試験面に接する10組を照合し、80m内の60度未満の端部11点を記録。頂点は敷地境界まで1mm以内だが、隣接する切断辺の妥当性は要確認。親一括候補と修正試験用 frontage-check は比較専用。
- **次の候補**　各2丁目70区間。未閉合0、面外原線1（約0.119m）。[被覆差5箇所](startup/takuhoku-1-4-c2/coverage.json) 合計652.146㎡、うち機械検出エラー1。最大410.324㎡。道路の軸が存在する短い区間の先で真幅道路が続く部分あり。隣接地区の軸を全追加する実験は未反映が残り、3丁目の生成結果も変わるため取り下げた。3丁目ハッシュ一致を再確認。次回は元の抽出時に残らなかった細い経路と所有範囲端の復元を別に検証する。親の再公開は町丁目重複検査で拒否。
- **茨戸福移通**　[修正前](startup/arterial-before-tie.json)・[修正後](startup/arterial.json)・[未照合台帳](startup/arterial-rejected.json)・[交差点](startup/takuhoku-1-4-c3/live/junction.jpg)・[地上](startup/takuhoku-1-4-c3/live/verge.jpg)。交差点北側で、写真から作った端部と65m以降のFGD断面を別基準でつないだため東29・西11断面が逸脱。north-extension.js と arterial.js の throughVerge で連続する両原線を共有し、従来の照合855断面では5cm超0。全1386断面の実測合格ではない。除外531の主な理由は歩道境界の探索幅超過285、道路縁の探索帯外167、車道側基準より外に25mまで道路縁なし50、斜交する道路縁18・歩道境界7、歩道境界候補なし4。別検査で歩道側原線の単独候補376のうち289は5cm以内、87は超過、残り155は単独判定不能。東側南縁134〜234m、西側南縁16〜60mを優先。台帳の最寄り写真断面は比較用であり、離れた測点から幅を外挿しない。
- **住宅**　[再開台帳](../../data/areas/takuhoku-7-2/housing-resume.json) groundFollowup と[資料の採否](../../survey/sapporo/kita-ku/takuhoku/takuhoku-7-2-roof-review.md)を更新。路線25の6棟11視点を通常版で撮影。実写比較は新規0。133棟・40道路の整合検査エラー0。詳細5棟・比較済み2壁・未確認649壁・全棟合格0のまま。
- **継続事項**　[起動再計測](startup/c3-live.json) 初回描画13.092秒、操作可能13.123秒、最大停止1.287秒、50ms超過合計8.273秒、JSヒープ483MiB、GC後171MiB。前回の5パックと条件が異なる単発計測。表示範囲外の遅延読込、初期の地表索引生成、手動補正時の再構築、実配信環境を継続調査。road-marking-engine 連携8検査合格。全標示の実際の位置とバス停周辺・交差点の現地照合は未完了。

### 2026/12/29 0:29:35 JST

## 拓北7条2丁目の道路側外観調査

- Playwright の独立 Chrome で[既存の1地点](https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=43.1573469,141.3792075&pano=w4MMWD_3XUs0o7vzgqwpFw&heading=9.14&pitch=0&fov=80)にアクセス。HTTP 200。クリックと方向キーの前後に同じパノラマID、ストリートビューのUI、1280×800の描画領域を確認。画素の表示内容・住宅は未確認。[Google マップ追加規約](https://www.google.com/intl/ja/help/terms_maps/)および[公式利用指針](https://about.google/brand-resource-center/products-and-services/geo-guidelines/)の禁止用途に該当するため、巡回による外観のデータ化、画面保存、画像解析を行わなかった。追加の持込画像なし。
- [道路別・住宅別記録](../../survey/sapporo/kita-ku/takuhoku/takuhoku-7-2-ground-20261229.json)と[再開台帳](../../data/areas/takuhoku-7-2/housing-resume.json)に記録。今回の新規調査・反映・実写比較・棟単位合格は各0。既存の地上記録10棟のうち、個別反映001〜005、旧資料のみ010・025・042・062・107。比較済みは003と005の各W1のみ。道路側の追加資料が133棟とも必要。全方位の未照合は649壁面。航空写真由来の屋根色反映99棟を維持した。
- 40道路のIDと全棟のHTML・GLBヘッダ照合で異常0。scripts/survey/housing_resume.py で調査履歴を保持し、同一リリースの再構築でID・道路順・撮影候補が変わらないことをメモリ上で検査。次回は路線25の001・003・061・108・117・124の道路側写真から。外観の3D化に利用できる撮影資料と撮影位置、方向、画角を照合する。

### 2026/12/29 1:11:27 JST

[屋根の推定と比較](../district/roof-pilot/README.md)を追加。063・073・081・100・101・131の推定版を通常表示と単体画面に反映。原版133 GLBと既存資料7ファイルのSHA-256は一致。102は標本不一致で保留。新規の地上比較0、既存の比較済み2壁面、未照合649壁面、棟単位合格0を維持。

### 2026/12/29 7:16:42 JST

[道路側と家屋090の比較](../district/street-context/README.md)を記録。090の推定屋根と別GLB、独立した小規模建物14件、074付近の推定舗装1件を反映。133棟の既存登録・原版、旧推定6棟、補正データを維持。地上実写の追加照合0棟。

### 2026/12/29 13:20:00 JST

[住宅描画の比較](../district/facade-review/index.html)と[133棟の住宅別記録](../../survey/sapporo/kita-ku/takuhoku/takuhoku-7-2-facade-render-20261229.json)を追加。001〜005の窓と玄関ガラスの陰影、外構材の縮尺、002の出窓、推定屋根7棟の軒のUVを共通描画で修正。ガラスの奥行き、カーテン、点灯は推定表現。GLBの再出力なし。既存の補正・個別設定・原版と推定版の合計280ファイルでSHA-256差異0。

Playwrightで通常版の既存6方向と近接・夕方の計8条件を2回修正して比較。scripts/validate/facade-live.mjs after で同じ構図を再検査できる。beforeは変更前の保存用。UV面積ゼロの非縮退三角形は基礎・軒の材質96、れんが8、出窓の笠木等32から計0へ。対象の頂点位置と部品配置の照合値は同一。単体5棟と133 GLBの読込、比較画面を確認。

Googleの[公式指針](https://about.google/brand-resource-center/products-and-services/geo-guidelines/)と[追加規約](https://www.google.com/intl/ja/help/terms_maps/)を確認。既存の2地点3方向を開き、URLのID・方位と操作UIを確認。撮影月・建物の実景は未照合。画像保存、解析、外観のデータ化なし。新規実写確認0。既存2壁面の比較記録、未照合649壁面、棟単位の合格0を維持。次は道路25の撮影候補を参照。

### 2026/12/29 14:06:53 JST

[家屋067・116の航空写真と3回の試作](../district/roof-street-2/README.md) ／ [全40道路・133棟の判定と再開位置](../../survey/sapporo/kita-ku/takuhoku/takuhoku-7-2-paired-roofs-20261229.json)。通常版と単体HTMLで2棟の推定屋根を反映し、別GLBを保存。推定屋根は計9棟。原版と既存補正等280ファイルに変更なし。Playwrightで俯瞰・正面・斜めと2棟の原版／推定版を検査し、原版133 GLBも復号。航空写真の比較2棟。道路側の新規実景確認・実写比較・棟単位合格は各0。未照合649壁面。道路25の124付近はストリートビューの画面操作のみ。次回は住宅の再開台帳 groundHistory 末尾から道路25の地上資料を確認する。

### 2026/12/29 14:33:52 JST

[ストリートビューの表示診断](../HOUSING_DETAIL.md#ストリートビューの表示診断2026-12-29) ／ [計測値](../../survey/sapporo/kita-ku/takuhoku/takuhoku-7-2-viewer-diagnostic-20261229.json)。家屋001で通常表示と非表示を比較。非表示でタイル403・位置0,0、通常表示で2024年6月・画像受信・WebGL2描画を確認。家屋124の候補W1でもクリック後に描画。全40道路133棟を1棟ずつ開ける手順を追加。実景をAIに渡していないため個別同定0。モデル変更0。再開は node scripts/validate/housing-street-view.mjs --house=001 から。技術確認を実景調査の完了と混同しない。

### 2026/12/29 15:07:26 JST

拓北7条2丁目の住宅再現の続き。40道路・133棟を housing-visual-queue.json に登録し、歩道候補76棟を初回59画角（複数棟15画角）に集約。57棟は位置確認待ち。通常版 index.html をPlaywrightで7方向から描画し、画像受け渡しと既存5棟のモデル外観を目視。002-W0 で001と002の南面を収め、002の1階は植栽による部分遮蔽あり。住宅・台帳・ライブラリ検査エラー0件、HTML・GLB各133件。survey/inbox/ は README.md のみ。新規実景確認0棟、外観更新0棟、実写比較0棟。累計は調査記録10棟、個別反映5棟、比較検証済み2壁面・全棟合格0棟、未確認649壁面。次回は素材の所在を確認し、道路25の001と隣接道路26の002から再開。既存の補正とGLBは維持。手順は HOUSING_DETAIL.md を参照。

### 2026/12/29 15:28:06 JST

家屋001・002の南面・西面は12月27日の住宅別記録を優先し、既存13開口を維持。接合形状を2回調整し、通常版3視点のカメラ一致と単体2棟のダウンロード・建物IDを確認。HTML 133件・原版GLB 133件・外観修正版2件の検査エラー0件。原版等280ファイルのハッシュ差分0件。今回の既存記録による修正2棟、新規実景確認・新規実写比較とも0棟。通常表示Chromeの実景はAIに直接共有されていない。累計の調査記録10棟・個別反映5棟・比較合格0棟・未確認649壁面は維持。詳細は HOUSING_DETAIL.md と housing-resume.json の groundHistory を参照。

### 2026/12/29 16:57:16 JST

拓北7条2丁目の40道路・133棟を継続。公開物件の写真4点を Node.js Playwright の通常表示 Chrome で開き、JPEG・Base64 で画面を目視した。写真は保存せず、掲載元と壁面所見を housing-survey.json に記録。ストリートビューの新規確認は0棟。PLATEAU・FGDの外形と高さを維持した。

| 道路 | 家屋・実写掲載元 | 部分確認面 | モデルと比較後の修正 | 同一カメラの3D前後 |
|---|---|---|---|---|
| 31 | 007 [エストラーダ](https://realestate.yahoo.co.jp/catalog/detail/a14cc8618d97977c1784827c5a30f64b7cc73a8e/) | W0 | 北面の車庫5区画、上部の開口2列と暗色帯を反映。比較後に車庫奥の明るさと奥行表現を修正。 | [北面・開放車庫](../district/facade-review/index.html#estrada) |
| 35 | 009 [ハイムベルグ72](https://www.jogjog.com/rentbknresult/2427310575/) | W1・W2・W3 | 北面のシャッター2区画・4窓、西面の外廊下、東面の張出しを反映。比較後に階段の折返しと手すりを修正。 | [北面・シャッター](../district/facade-review/index.html#berg) / [西面・外階段](../district/facade-review/index.html#stairs) |
| 40 | 049 [ルミエールみかみ](https://www.eheya.net/library/detail/t00140856/) | W3 | 中央のガラス玄関、左右の張出し窓と小庇、駐車区画を反映。比較後に玄関幅と窓の比率を修正。 | [東面・玄関と出窓](../district/facade-review/index.html#lumiere) |

今回の新規実景同定・外観反映・目視比較は各3棟、部分確認5面。写真の構図を推定して通常版で試作・修正後の2回描画し、変更前のカメラとの一致を4方向で検査。外装材、詳細寸法、隠れた開口と屋根奥は未確認。棟単位の実写合格は0棟。累計で個別反映8棟、資料のみ5棟、未調査120棟。全651面のうち比較合格2面、部分反映11面、未調査617面、資料不足21面。未合格649面。

検証は住宅133件・待ち行列40道路・HTML 133件・GLB 138件でエラー0。原版133件を保持し、個別画面で新しい外観版3件の建物IDと4視点の操作を確認した。

次回は housing-resume.json の groundHistory 末尾（street-apt-20261229）を参照し、道路02の家屋042の既存記録の対応確認と同一道路の未完了棟から続ける。001・002は追加実写待ち。[家屋017の候補](https://lifullhomes-index.jp/buildings/b-2902962/)は位置は外形内だが、掲載物件の1985年・共同住宅とPLATEAUの1965年・用途411が不一致。別資料で同定するまで適用しない。

### 2026/12/29 17:34:20 JST

道路02の家屋042から再開。40道路133棟のIDを保持し、9棟・15壁面・40開口を追加。実写の部分比較は7棟9面、図面のみ3面、旧記録のみ2棟3面。ブラウザでの外観目視には通常表示ChromeとJPEGの画面入力を使用。実写は保存せず、比較ページの左右は通常版の3D画像。

| 道路 | 家屋 | 根拠 | 更新箇所 | 3D前後 |
|---|---|---|---|---|
| 02 | [042](../../samples/housing/042.html) | 旧記録のみ | 南W0の水平手すり・端の折返し、東W5の小窓を含む6開口。折返しは推定。 | [比較](../district/facade-review/index.html#ivory) |
| 15 | [081](../../samples/housing/081.html) | [掲載写真](https://saijo-d.com/biorenovation/modelhouse/04/) | 三角妻の横張り、2連窓、風除室、壁面パネル、木製車庫の斜材と柱脚、敷地内の舗装。 | [比較](../district/facade-review/index.html#timber) |
| 15 | [056](../../samples/housing/056.html) | [掲載写真](https://saijo-d.com/biorenovation/modelhouse/04/) | 濃色縦張り、窓列、側窓、庇と目隠し。 | [比較](../district/facade-review/index.html#portwood) |
| 17 | [062](../../samples/housing/062.html) | 旧記録のみ | 西W1上階1開口と青灰色の切妻。凹型外形のまま棟を南北方向へ。 | [比較](../district/facade-review/index.html#blue) |
| 24 | [093](../../samples/housing/093.html) | [掲載写真](https://www.jogjog.com/rentbknresult/2427310575/) | 北W1に4組。西側通路奥の窓の縦横比を再調整。 | [比較](../district/facade-review/index.html#rearleft) |
| 24 | [086](../../samples/housing/086.html) | [掲載写真](https://www.jogjog.com/rentbknresult/2427310575/) | 北W0上階2組。下階を保留。 | [比較](../district/facade-review/index.html#rearright) |
| 32 | [017](../../samples/housing/017.html) | [掲載写真](https://lifullhomes-index.jp/buildings/b-2902962/) | 階段の蹴込み・囲い、横張り、白い基礎、配管の円周UVと屋根見切り。 | [比較](../district/facade-review/index.html#ochre) |
| 36 | [041](../../samples/housing/041.html) | [掲載写真](https://www.eheya.net/library/detail/t00140856/) | 南W0上下5組と茶系横張り。地上部分の用途不明。 | [比較](../district/facade-review/index.html#pairfront) |
| 40 | [027](../../samples/housing/027.html) | [掲載写真](https://www.eheya.net/library/detail/t00140856/) | 北W2上階3組と縦管。地上階の陰は保留。 | [比較](../district/facade-review/index.html#pairfront) |

- 道路02の006・011は対応写真なし。042は南と東各5点で遮蔽を確認。062は025に遮られない西面の上階位置を照合。ともに12月27日の観察からの暫定復元。ストリートビューの追加観察は0。
- [国土地理院 住居表示住所](https://saigai.gsi.go.jp/jusho/download/pref/01.html)を既存外周・全国最新写真と照合。017は掲載2地点が外周内、[別の物件情報](https://sumaity.com/chintai/hokkaido_bldg/bldg_8822870/)と併せ、黄色の外壁と外階段を暫定反映。用途・築年・階数の不一致を維持。081は築年・南向きの妻・西隣の056との並びで推定。住居表示点と中心の距離約15m、掲載建築面積とFGDの違いがあるため個体は要確認。側背面は図面による開口の仮置き。その他の保留は housing-resume.json の groundHistory 末尾を参照。
- 試作と再描画を実施。UVの退化64三角形を0に修正。車庫斜材と柱の接続、妻の板方向を再確認。通常版の変更前後10視点で同一カメラ、個別9ページとGLBの建物ID、比較画面12視点を検査。実写の撮影条件と独立検証点が足りず再投影誤差は未計測。外観版を別保存し、原版GLB 133件のハッシュ変更なし。
- 累計は部分反映17棟、資料のみ3棟、未調査113棟。建物全体の比較合格0。651壁面のうち比較合格2、部分反映26、未調査567、資料不足56。未合格649面。住宅・待ち行列・ライブラリのエラー0。
- 次回は道路03の家屋092・048から再開。道路02の保留は追加資料があるときに戻る。

## 2026-12-29　道路03・04の照合、道路39と既存住宅の部分更新

- 全133棟のうち個別外観は17→20棟。旧資料のみ3棟、未調査110棟。651面のうち比較合格2、部分反映32、資料不足68、未調査549。未合格649面。全体合格0棟。
- 道路03の092・048に向け通常表示ChromeでGoogleマップを開いた。既存台帳の画像利用判断を引き継ぎ、画面のJPEG化・外観抽出は行わず、今回のGoogle実景確認は0棟。道路04の115・026も使用可能な地上写真との対応が取れず保留。街路写真地図、散歩映像、積雪中継、公園写真で同定できた追加棟は0。出典別の保留理由は housing-resume.json の groundHistory 末尾に保存。
- 12月27日の7地点9方向の所見と001〜005の通常版6視点を照合。新規の実写確認には加算しない。既存個別8棟のうち007・009・049は掲載資料で再比較。施工例で056・081も再比較。新規3棟は候補のまま。計8棟で実写の見える部位を比較・再描画。
- [停留所の位置](https://busmaps.com/ja/japan/public_transit-stop-%E3%81%B2%E3%81%BE%E3%82%8F%E3%82%8A%E5%9B%A3%E5%9C%B0-8034471544016327062)とFGD、PLATEAU、住居表示点、[正面・南北の補助写真](https://suumo.jp/tochi/hokkaido_/sc_sapporoshikita/nc_70731388/)で南から016・094・043と暫定照合。094は解体予定との記載があり、資料3階と写真の2層の相違も未解決。建物の外周・高さ・階数は維持。056・081は[施工例](https://saijo-d.com/biorenovation/modelhouse/04/)の隣接関係が仮のまま。

| 道路 | 家屋 | 部分反映と未確認点 | 同視点の3D前後 |
|---|---|---|---|
| 15 | 081 | 板床、玄関と掃き出し窓、皿状部材、車庫筋交い・柱頭金物と土間。部材の奥行は仮。 | [timber](../district/facade-review/index.html#reviewtimber) [portwood](../district/facade-review/index.html#reviewportwood) |
| 15 | 056 | 上階窓の分割、露出した軒裏と目隠し。柱間隔と奥行は仮。 | [portwood](../district/facade-review/index.html#reviewportwood) |
| 31 | 007 | 上帯と中段の点状金物、車庫上の銘板。文字と機能は保留。 | [estrada](../district/facade-review/index.html#reviewestrada) |
| 35 | 009 | 外廊下奥の見えている枠、階段の斜材、シャッター間の袖壁、北の窓幅と銘板。廊下の戸数は未確定。 | [berg](../district/facade-review/index.html#reviewberg) [stairs](../district/facade-review/index.html#reviewstairs) |
| 39 | 094 | 緑の横張りと下屋、東の上階窓と横桟、南2組とガラス囲い、独立車庫、生垣、屋根上の突起。下階の桟奥を窓数に算入しない。 | [busfront](../district/facade-review/index.html#reviewbusfront) [busside](../district/facade-review/index.html#reviewbusside) |
| 39 | 016 | 南隣に写る北壁の梯子と帯。見えない上部後退量と開口は保留。 | [bussouth](../district/facade-review/index.html#reviewbussouth) [busfront](../district/facade-review/index.html#reviewbusfront) |
| 39 | 043 | 北隣の切妻、東面上下の連窓と南面の窓。短い折返しから南面W6へ割当を修正。 | [busnorth](../district/facade-review/index.html#reviewbusnorth) [busside](../district/facade-review/index.html#reviewbusside) |
| 40 | 049 | 玄関の標章・照明の台、中央窓の水平桟と妻下の点状部材。標章の文字は保留。 | [lumiere](../district/facade-review/index.html#reviewlumiere) |

- 通常版で初回描画、修正、再描画。043の窓の壁面逸脱と081の皿状部材のUV退化48面を修正し再検査。選択8ページと外観版GLBの建物ID、比較10組の画像切替を確認。実写カメラは仮で寸法誤差未計測。原版GLBを残した。次回は道路05の091 → 035 → 089。過去の保留は追加根拠が得られた場合に再開。

### 2026-12-29　拓北ライラック公園の背景と道路05

- [2015年9月の公園写真](https://ameblo.jp/heightlegacy/entry-12120520322.html)を通常表示Chromeで目視。公園の道路、塀、隣棟の並びを既存FGD・PLATEAUと照合した。Googleの本用途向け許諾記録は確認できず、新規Street View調査は0棟。個体の確定は0棟。写真は転載していない。
- 4棟4壁面を候補として新規に部分反映。通常版を同じ3視点で撮影し、初回後に2回修正。下屋の立上がりの屋根材、沈んだ縦開口、煙突・タンク・縦窓の位置を調整し、縦継ぎと外壁見切りを追加。実写の撮影位置・角度、現在の外観は未確認。
- 累計133棟中、資料・所見あり27棟（個別外観24棟、資料のみ010・025・107）、未調査106棟。写真との部分比較記録22棟（旧5棟を含み、旧所見だけの042・062を除く）。建物全体の合格0。全651面中、合格2、部分反映36、資料不足80、未調査533。未合格649面。
- 全40道路の台帳・住宅・ライブラリ検査エラー0。HTML133、GLB154（原版を含む）。4ページ7方向、外観版4ファイルの建物ID、通常版の同一カメラ、比較画面の3組を検査。既存形状と高さは維持。

| 道路 | 家屋 | 部分反映 | 通常版の前後 |
|---|---|---|---|
| 03 | 048 W3 | 東側の銀灰色の勾配屋根、縦継ぎ、煙突と横張り。 開口の用途・総数、棟の反対面、煙突の寸法、玄関側は不明。切妻の反対勾配は仮。 | [parkroof](../district/facade-review/index.html#reviewparkroof) [parkwall](../district/facade-review/index.html#reviewparkwall) |
| 03 | 092 W2 | 南西奥の紺の上部、北壁の細い白枠一対。 手前の小外周223・226で下部が隠れる。上階だけの暫定対応。棟の同定、屋根、開口総数は要再確認。陸屋根は仮形状。 | [parkwall](../district/facade-review/index.html#reviewparkwall) [parkroof](../district/facade-review/index.html#reviewparkroof) |
| 09 | 045 W2 | 北の低い下屋、桃色の上階壁、横窓と小窓、設備箱・角形容器・透かし塀。 右隣の桃色棟は別外周101。窓を合算しない。上階の奥行、タンクの用途、隣地境界、玄関は未確定。 | [parkwall](../district/facade-review/index.html#reviewparkwall) [parkroad](../district/facade-review/index.html#reviewparkroad) |
| 09 | 068 W1 | 西側の白い横張り、寄棟状の稜線、見切り、上階2か所と下階、シャッターと生垣。 道路に沿った植栽とシャッターの帰属、扉の用途、樹木の背後と建物側面は未確認。窓の幅と棟の長さは概算。 | [parkroad](../district/facade-review/index.html#reviewparkroad) |

- 道路05の091・035・089は保留。091は手前の別外周151、035は外周163との遮蔽、089は正面写真不足。[角地の補助資料](https://www.ainosato.org/no_026.html)も接道が一致せず採用せず。次回は道路06の060 → 059 → 128。housing-resume.json の groundHistory 最終項目を参照。

### 2026-12-29　道路06から北側沿道、公園周辺と道路07・08

- 本用途の許諾取得申告を受け、通常表示ChromeでGoogle Street Viewを目視照合。2024年6月の37地点・45方向に対応する自作モデルの比較を収録。Googleの画像は収録せず、観察内容とリンクを保存。旧記録の保留理由は当時の記録。
- 今回は29棟58面に部分反映。累計133棟中、資料・所見あり56棟、個別外観53棟、資料のみ010・025・107、未調査77棟。実景部分比較51棟（042・062を除く）。合格0棟。651面のうち合格2面、部分反映94面、資料不足158面、未調査397面。未合格649面。
- 開口を壁の長さに合わせ、段屋根・玄関・張出し・車庫の位置を再描画して調整。通常版と個別版の参照ID、外周・高さ、住宅・道路別調査列・ライブラリを検査。個別HTML29棟77方向、外観版GLBとサムネイル、同一カメラの前後45組を確認。個別形状と撮影条件には推定を含む。

| 道路 | 家屋 | 部分反映 | 通常版の前後 |
|---|---|---|---|
| 06 | 060 W1,W2,W4,W5 | 白い横張り、北壁の段差と角煙突。北の横窓3つ、面格子と庇、東西の上階開口、赤い腰壁と両脇の上屋。 西側上屋の所属・奥行と側面の隠れた窓、南面と出入口は未確認。 | [northwhite](../district/facade-review/index.html#reviewnorthwhite) [northpair](../district/facade-review/index.html#reviewnorthpair) [northbrick](../district/facade-review/index.html#reviewnorthbrick) |
| 06 | 059 W2,W3 | 北面の黄土色縦張り、横長の上窓2組、低い小窓2つ、右端ガラス入口、通気口、暗い石積み。 玄関の引込み、後方の屋根勾配・東壁の奥を保留。 | [northgold](../district/facade-review/index.html#reviewnorthgold) [northpair](../district/facade-review/index.html#reviewnorthpair) [northred](../district/facade-review/index.html#reviewnorthred) |
| 06 | 128 W1,W2 | 白地に赤茶色の縦帯、中央高めの正方形窓、下部の小窓と縦長開口、西面の梯子、道路側の小型物置。 左上と車の背後、縦開口の用途・物置の扉形状は要再確認。 | [northred](../district/facade-review/index.html#reviewnorthred) [northgold](../district/facade-review/index.html#reviewnorthgold) |
| 12 | 121 W1,W2,W3 | 薄いベージュ、北面の上階3連出窓と縦窓、切妻の風除室、基礎前の低木、両側の高窓。 樹木の裏、下階の窓数、西車庫の奥行と南面は未確認。 | [northporch](../district/facade-review/index.html#reviewnorthporch) [northgrey](../district/facade-review/index.html#reviewnorthgrey) [northred](../district/facade-review/index.html#reviewnorthred) [northwest](../district/facade-review/index.html#reviewnorthwest) |
| 12 | 123 W1,W2 | 濃い青灰色の横張り。左寄りに上下の大小窓、白枠の風除室と濃紺の傾斜庇。西側の白い車庫。 西側妻壁の下階、車庫の曲面と南側は未確認。 | [northwest](../district/facade-review/index.html#reviewnorthwest) [northgrey](../district/facade-review/index.html#reviewnorthgrey) [northporch](../district/facade-review/index.html#reviewnorthporch) |
| 16 | 103 W2,W3,W0 | 角の二階建て。ベージュと濃色の水平帯、上階の角窓、北入口の庇、赤茶の木製上屋。 車と木組み背後、上屋の格子・階段段数は未確定。 | [northcorner](../district/facade-review/index.html#reviewnorthcorner) [northwest](../district/facade-review/index.html#reviewnorthwest) [innerpair](../district/facade-review/index.html#reviewinnerpair) |
| 05 | 035 W0 | 上部が一段狭い白い三層、薄緑の見切り。上段2・中段3組の開口。中央の上屋と石積み。 下階の玄関と窓は遮蔽。上階の後退と手すりの奥行は未確認。 | [parksteps](../district/facade-review/index.html#reviewparksteps) |
| 05 | 089 W0 | 庭越しの薄いベージュ。左上縦長開口と横窓、中央の小さな妻、下階の大窓と植込み。 右端は樹木と隣棟で遮蔽。南面の開口総数、玄関と庭の境界は未確認。 | [parkgreen](../district/facade-review/index.html#reviewparkgreen) [parkgarden](../district/facade-review/index.html#reviewparkgarden) [parkgable](../district/facade-review/index.html#reviewparkgable) |
| 11 | 013 W0 | 南面に緑の横張り、右寄りの妻と屋根付きバルコニー、左の2連出窓と上階の連窓、風除室。 バルコニー内部と東側の窓割りは遮蔽。屋根奥の構造と敷地範囲は仮。 | [parkgreen](../district/facade-review/index.html#reviewparkgreen) [parkgable](../district/facade-review/index.html#reviewparkgable) [parkbay](../district/facade-review/index.html#reviewparkbay) |
| 09 | 015 W2 | 北の赤茶色タイル風下階、明るい縦張り上階、黒枠の異なる大きさの開口と角形容器。 画面外の上階端と東側の目隠し奥、扉は要再確認。 | [parkbrick](../district/facade-review/index.html#reviewparkbrick) [parkbeige](../district/facade-review/index.html#reviewparkbeige) |
| 04 | 026 W6,W7 | 北の小窓2枚、外側の細い縦窓、黄土色のタイルと濃色横帯、角タンク。 上階左は画面で遮蔽。西の玄関側の庇と屋根の奥は不明。 | [northbrick](../district/facade-review/index.html#reviewnorthbrick) [northpair](../district/facade-review/index.html#reviewnorthpair) [northwhite](../district/facade-review/index.html#reviewnorthwhite) |
| 05 | 091 W2,W3 | 北の桃茶の横張り、えんじの立ち上がりと腰壁。東に角タンクと砂利、離れた黒いシャッター。 外周151の位置に上屋。住戸との所有関係、奥行・上屋の取り合い、屋根奥は不明。 | [parkwine](../district/facade-review/index.html#reviewparkwine) [parkgarage](../district/facade-review/index.html#reviewparkgarage) |
| 16 | 111 W0,W1,W3 | 白い外壁、南上階横窓と奥まったバルコニー、東の角形出窓と横長小窓、白い車庫。 南側下階、車庫の曲面、道路から見えない北壁を保留。 | [parkbay](../district/facade-review/index.html#reviewparkbay) [innerpair](../district/facade-review/index.html#reviewinnerpair) |
| 16 | 036 W1,W2 | 淡色の細かなタイル。左右の低い袖、青緑の鼻隠しと庇、風除室。ブロック上に白い柵。 二階中央は画面の表示と重なる。塀の透かし模様と袖の奥行は概略。 | [eastcream](../district/facade-review/index.html#revieweastcream) [eastwall](../district/facade-review/index.html#revieweastwall) [northcorner](../district/facade-review/index.html#reviewnorthcorner) |
| 18 | 033 W2 | 濃い紫褐色、基礎階のシャッターと高い外階段、風除室、角形容器と左出窓。 急な見上げで屋根頂部と玄関奥の戸が不明。上部は平坦な仮形。 | [eaststairs](../district/facade-review/index.html#revieweaststairs) [eastcream](../district/facade-review/index.html#revieweastcream) |
| 18 | 053 W2,W3 | 薄いクリーム色。北側の段形張出しと小窓、濃い笠木。東側の庇と木調の玄関。 玄関の引込み、上部の張出し裏と屋根形状は仮。 | [eastcellar](../district/facade-review/index.html#revieweastcellar) [eaststairs](../district/facade-review/index.html#revieweaststairs) [eastgable](../district/facade-review/index.html#revieweastgable) |
| 18 | 047 W1,W2 | 白い上部と青灰色の見切り。北の梯子・横窓・縦窓と半地下車庫。西側の角タンク。 半地下への下り勾配と開いたシャッター奥は未再現。閉じた仮形で高さを保持。 | [eastwhite](../district/facade-review/index.html#revieweastwhite) [eastgable](../district/facade-review/index.html#revieweastgable) [eastcellar](../district/facade-review/index.html#revieweastcellar) |
| 23 | 075 W1,W2 | 白い外壁と幅広の濃色笠木、上階横窓。西に透明な囲い、前面に白い横向きの車庫。 物置による下階遮蔽。蛇腹状の車庫曲面と西側壁の奥は保留。 | [eastribs](../district/facade-review/index.html#revieweastribs) [eastover](../district/facade-review/index.html#revieweastover) |
| 27 | 064 W2,W3 | 黒の縦張り、横長の高窓2つと低窓、外梯子と室外機。茶色の低い部分。 2015年前後との建替えと外周の差は未確定。茶色の張出し境界と西側は要照合。 | [eastribs](../district/facade-review/index.html#revieweastribs) [eastlow](../district/facade-review/index.html#revieweastlow) |
| 27 | 073 W2 | 角地の平屋、低い板金屋根、焦茶の壁、北の横長小窓と右の大窓、板塀。 左端の物置と南側、玄関は視認できず。屋根奥は仮。 | [eastlow](../district/facade-review/index.html#revieweastlow) [eastblack](../district/facade-review/index.html#revieweastblack) |
| 29 | 018 W1,W2 | 紫灰色の横張り、右の一体車庫と上の白枠縦窓、戸と左窓。西に横窓。 側方の入口の奥行・屋根の折れ位置と勾配は仮。 | [eastpair](../district/facade-review/index.html#revieweastpair) [eastplum](../district/facade-review/index.html#revieweastplum) [eastmeter](../district/facade-review/index.html#revieweastmeter) |
| 33 | 057 W1,W2 | 赤褐色タイルの壁。北に上3窓・下3窓と計器、左上の凹み。西側の植栽と東の車庫。 凹みの奥、植栽越しの地階、玄関は不明。車庫寸法は暫定。 | [eastbrick](../district/facade-review/index.html#revieweastbrick) [eastmeter](../district/facade-review/index.html#revieweastmeter) [eastplum](../district/facade-review/index.html#revieweastplum) |
| 33 | 095 W1,W2,W4 | 折れ返す北面、上部アイボリーと下部焦茶、赤錆色の水切りと窓枠。西側二階の異なる窓4枚。 低い袖の軒高は概算。玄関奥は不明。 | [eastsplit](../district/facade-review/index.html#revieweastsplit) [eastreturn](../district/facade-review/index.html#revieweastreturn) |
| 37 | 077 W3,W4 | 白い縦張りと中間帯、上3・下2連の窓。基礎階シャッターと西側の外階段。 下りの傾斜と入口引込みは未確定。 | [eaststep](../district/facade-review/index.html#revieweaststep) [eastsplit](../district/facade-review/index.html#revieweastsplit) [eastarc](../district/facade-review/index.html#revieweastarc) [eastgarden](../district/facade-review/index.html#revieweastgarden) |
| 37 | 070 W2,W4,W6 | 角地の灰茶色の壁、白枠縦窓、中央の出窓、前面ブロック塀と脇の褐色車庫。 屋根の折れ、出窓上の三角庇の出と角度、玄関、上階端部は未確定。 | [eastgarden](../district/facade-review/index.html#revieweastgarden) [eastarc](../district/facade-review/index.html#revieweastarc) [eastbay](../district/facade-review/index.html#revieweastbay) |
| 07 | 020 W0,W3 | 明色横張り、東の張出しに黒枠のガラス戸、2枚窓、暗色の庇、低い塀と植栽。南面は中間帯。 植栽の南側・庇上部と北側は不明。袖の出、網戸は概略。 | [laneentry](../district/facade-review/index.html#reviewlaneentry) [lanegable](../district/facade-review/index.html#reviewlanegable) [lanetwin](../district/facade-review/index.html#reviewlanetwin) |
| 07 | 101 W0,W1 | 角の切妻。青い縦葺きと角煙突。淡桃の側壁に欄間付き白サッシ2組、白い妻に横窓。 車の陰は東隣から照合。掃出し下端と玄関階段は不明。 | [laneblue](../district/facade-review/index.html#reviewlaneblue) [lanegable](../district/facade-review/index.html#reviewlanegable) [lanetwin](../district/facade-review/index.html#reviewlanetwin) |
| 08 | 102 W0,W1 | 緑灰色の屋根、茶色横張り、白い中間帯、妻の小出窓と掃出し、右の黒い戸と赤い箱。透かし塀。 西窓奥の範囲と塀内の小屋の大きさ、屋根北側は不明。 | [lanetwin](../district/facade-review/index.html#reviewlanetwin) [lanegable](../district/facade-review/index.html#reviewlanegable) [laneporch](../district/facade-review/index.html#reviewlaneporch) |
| 08 | 014 W0 | 右の濃色玄関、掃出し窓、左の出窓。上部に手すりと支柱があるバルコニー、室外機、舗装と車庫。 隣との塀と車庫の帰属は仮置き。奥の引き戸と二階の奥行きは暫定。 | [laneporch](../district/facade-review/index.html#reviewlaneporch) [lanerail](../district/facade-review/index.html#reviewlanerail) |


- 保留　019 公園東側。近年の外観と旧外周の対応が不確か。 012 019隣の細い壁と空地を旧外周に確定できず。 079 平屋の登録と隣接する黒い二階建てが一致しない。建替え時期と対応を保留。
- 次回「住宅再現の続き」は housing-resume.json の groundHistory 末尾を参照。道路10を 050 → 085 → 044 → 109 → 096 → 118 → 063 → 100 → 037 → 116 → 024 の順に調査。確認済み部分と推定を分け、過去分の再検証も残す。

### 2026-12-29　道路10 両側と036の西面再照合

- 本用途の許諾取得申告を受け、通常表示ChromeでGoogle Street Viewを目視照合。2024年6月の9地点・20方向に対応する自作モデルの比較を収録。Googleの画像は収録せず、観察内容とリンクを保存。旧記録の保留理由は当時の記録。
- 今回は11棟18面に部分反映（新規10棟16面、036の2面は再補正）。累計133棟中、資料・所見あり66棟、個別外観63棟、資料のみ010・025・107、未調査67棟。実景部分比較61棟（042・062を除く）。合格0棟。651面のうち合格2面、部分反映110面、資料不足188面、未調査351面。未合格649面。
- 開口を壁の長さに合わせ、段屋根・玄関の張出しと長い手すりを再描画して調整。通常版と個別版の参照ID、外周・高さ、住宅・道路別調査列・ライブラリを検査。個別HTML11棟33方向、外観版GLBとサムネイル、同一カメラの前後20組を確認。家屋036は西側の2方向から小窓2つと張出し窓を再確認。以前の北面の出典を西面の根拠から外した。037の西面は斜めに見通せる別カメラに変更。住宅39棟の74面について出典カメラが壁の外側にあることを確認。距離・高さ・死角は推定を含む。

| 道路 | 家屋 | 部分反映 | 通常版の前後 |
|---|---|---|---|
| 10 | 085 W0 | 黄土の横張り、黒枠の上階窓3組と手すり2組、下階の出窓と玄関前の透明な囲い。 植栽越しの下部、右入口の建具と屋根裏は未確認。 | [roadaee](../district/facade-review/index.html#reviewroadaee) [roadbaj](../district/facade-review/index.html#reviewroadbaj) [roadporch](../district/facade-review/index.html#reviewroadporch) |
| 10 | 044 W2 | 淡桃色の壁、北側の格子、庇下の戸、横のタンクと茂み。 西側の看板と側面奥は暫定。上階・西側面は保留。 | [roadaif](../district/facade-review/index.html#reviewroadaif) [roadopen](../district/facade-review/index.html#reviewroadopen) |
| 10 | 096 W0 | アイボリーの縦張り、右端の暗い戸、長い淡色手すり。掃出し窓。床前の段は未再現。 屋根奥・玄関の引込み、手すり支柱位置は概略。 | [roadporch](../district/facade-review/index.html#reviewroadporch) [roadbaj](../district/facade-review/index.html#reviewroadbaj) |
| 10 | 063 W1,W2 | 煉瓦色の下階、白い帯、淡い上階。張出し中央の陰の深い入口、北の縦窓3つ、左寄りの下階3分割。 入口と小妻の寸法、側壁、階段・通路は仮。 | [roadbrick](../district/facade-review/index.html#reviewroadbrick) [roadbbi](../district/facade-review/index.html#reviewroadbbi) [roadbaa](../district/facade-review/index.html#reviewroadbaa) [roadajg](../district/facade-review/index.html#reviewroadajg) |
| 10 | 109 W1,W2 | 灰桃色の壁に暗い縦帯、白い欄間付きのガラス戸と小窓。西面の上下窓。 玄関段と車の背後は暫定。 | [roadrose](../district/facade-review/index.html#reviewroadrose) [roadajg](../district/facade-review/index.html#reviewroadajg) |
| 10 | 118 W0,W2,W6 | 淡い横張りと濃い笠木、張り出した玄関上の白い柵、右の大きな3分割窓。 側面と玄関の引込みは暫定。手前の車庫は別外周。 | [roadagd](../district/facade-review/index.html#reviewroadagd) [roadadh](../district/facade-review/index.html#reviewroadadh) |
| 10 | 116 W0 | 青い妻屋根、妻の白枠窓、黒枠掃出し窓と前庭。 小屋と庭木による遮蔽。玄関・下階端・奥行は未確認。 | [roadtree](../district/facade-review/index.html#reviewroadtree) [roadadh](../district/facade-review/index.html#reviewroadadh) [roadshed](../district/facade-review/index.html#reviewroadshed) [roadblue](../district/facade-review/index.html#reviewroadblue) |
| 10 | 024 W2,W4 | 白い横張り、濃茶の見切りと北の横窓、入口前のカーポート、低塀。 カーポート・塀と隣地境界、高低差と背後の窓は不明。 | [roadbbg](../district/facade-review/index.html#reviewroadbbg) [roadwhite](../district/facade-review/index.html#reviewroadwhite) [roadport](../district/facade-review/index.html#reviewroadport) |
| 10 | 037 W1,W2 | アイボリーの下屋、暗い妻の縁、透明な風除室、腰壁と白いタンク。背後に高い部分。 白い下屋の張出し寸法と背後の棟の境界、玄関奥は未確定。 | [roadwhite](../district/facade-review/index.html#reviewroadwhite) [roadbaa](../district/facade-review/index.html#reviewroadbaa) [roadbbg](../district/facade-review/index.html#reviewroadbbg) |
| 10 | 100 W0 | 濃い青灰の急な切妻、煙突と妻窓。前庭の植栽。 植栽の奥の低層部は形状も窓も未確認。 | [roadblue](../district/facade-review/index.html#reviewroadblue) [roadadh](../district/facade-review/index.html#reviewroadadh) [roadshed](../district/facade-review/index.html#reviewroadshed) |
| 16 | 036 W1,W2 | 淡色の細かなタイル。左右の低い袖、青緑の鼻隠しと庇、風除室。ブロック上に白い柵。 西面は白枠小窓2つと張出し窓。 二階中央は画面の表示と重なる。塀の透かし模様と袖の奥行は概略。 | [eastcream](../district/facade-review/index.html#revieweastcream) [eastwall](../district/facade-review/index.html#revieweastwall) [northcorner](../district/facade-review/index.html#reviewnorthcorner) [roadfence](../district/facade-review/index.html#reviewroadfence) [roadreturn](../district/facade-review/index.html#reviewroadreturn) |


- 保留　050 道路南側。roadopenで空地に見える。北向きの初回写真は反対側。時期を要確認、既存外形を保持。 068 道路北側。2024年6月の手前は空地に見える。2015年公園写真からの補正を保留扱いで維持。
- 次回「住宅再現の続き」は housing-resume.json の groundHistory 末尾を参照。道路11を 012 → 019 の順に調査。確認済み部分と推定を分け、過去分の再検証も残す。

### 2026-12-29　道路11・13〜15の照合と道路側の再現

- 本用途の許諾取得申告を受け、通常表示ChromeでGoogle Street Viewを目視照合。2024年6月の8地点・10方向に対応する自作モデルの比較を収録。Googleの画像は収録せず、観察内容とリンクを保存。旧記録の保留理由は当時の記録。
- 今回は6棟12面に部分反映。累計133棟中、資料・所見あり72棟、個別外観69棟、資料のみ010・025・107、未調査61棟。実景部分比較67棟（042・062を除く）。合格0棟。651面のうち合格2面、部分反映122面、資料不足210面、未調査317面。未合格649面。
- 開口を壁の長さに合わせ、車庫上の手すり、赤い瓦調の見切り、風除室と窓を再描画して調整。通常版と個別版の参照ID、外周・高さ、住宅・道路別調査列・ライブラリを検査。個別HTML6棟13方向、外観版GLBとサムネイル、同一カメラの前後10組を確認。個別形状と撮影条件には推定を含む。道路06からの今回の3回の更新で、重複を除く45棟86面を部分反映。通常版の前後は54地点75方向。原版を残して45棟の個別ページと外観版GLB・サムネイルを更新。追加した全86面について出典視点が壁外にあることを確認。元写真と実測で合致したという意味ではない。

| 道路 | 家屋 | 部分反映 | 通常版の前後 |
|---|---|---|---|
| 13 | 029 W2,W3 | 淡い桃茶色。西に暗い枠の風除室と腰窓、南は低い庇と植栽。 手前の店舗看板と南の張出しの関係は保留。上部と奥の窓は見えない。 | [twostep](../district/facade-review/index.html#reviewtwostep) [twobush](../district/facade-review/index.html#reviewtwobush) |
| 14 | 008 W0,W2,W4 | 赤い段状の瓦調の見切り。左の長い屋外階段とガラス戸、基礎階に複数の車庫、上に柵と大窓。 青いシートの奥、東の階段と車庫開口の幅は不明。 | [twohigh](../district/facade-review/index.html#reviewtwohigh) [twored](../district/facade-review/index.html#reviewtwored) |
| 15 | 030 W0 | 淡い壁と太い横の見切り、4分割に見えるガラス戸、赤い煉瓦塀と庭木。 庭木の奥と西の窓は遮蔽。隣の014との境界は推定。 | [twohedge](../district/facade-review/index.html#reviewtwohedge) |
| 15 | 058 W2 | 北の濃色と淡い石調の壁の切り替え。小高窓3つと白い欄間のある入口、縦長2窓、下階の横長窓。 西端は一部ぼかし。低い東袖、奥行と上端は要照合。 | [twodark](../district/facade-review/index.html#reviewtwodark) [twoyard](../district/facade-review/index.html#reviewtwoyard) |
| 15 | 127 W1,W2 | 淡いピンクの外壁、白枠の切妻風除室。西に大小の白枠窓。 風除室裏と東側は不明。 | [twoglass](../district/facade-review/index.html#reviewtwoglass) [twoyard](../district/facade-review/index.html#reviewtwoyard) [twostack](../district/facade-review/index.html#reviewtwostack) |
| 15 | 046 W1,W2,W3 | 角の縦張り下屋、焦茶の窓、脇のタンク2基、東の入口と上の手すり。 東の下屋と上階、西の配管と上部の窓割りは一部不明。 | [twostack](../district/facade-review/index.html#reviewtwostack) [twoglass](../district/facade-review/index.html#reviewtwoglass) [twoside](../district/facade-review/index.html#reviewtwoside) |


- 保留　012 道路11。2024年の淡色上階と手前の白い小屋。旧外周と張出し位置の整合が取れず保留。 019 道路11。黒い外壁と2台分のカーポート。旧外周からの建替えと区画対応が未確定。 098 道路15。2024年6月のtwoyardで区画が空地に見える。旧形状を削除せず保留。
- 次回「住宅再現の続き」は housing-resume.json の groundHistory 末尾を参照。道路17を 131 → 074 → 034 → 080 → 025 → 104 → 090 の順に調査。確認済み部分と推定を分け、過去分の再検証も残す。

### 2026-12-29　道路17・19・20の照合と道路側の再現

- 本用途の許諾取得申告を受け、通常表示ChromeでGoogle Street Viewを目視照合。2024年6月の11地点・21方向に対応する自作モデルの比較を収録。Googleの画像は収録せず、観察内容とリンクを保存。旧記録の保留理由は当時の記録。
- 今回は11棟21面に部分反映。累計133棟中、資料・所見あり80棟、個別外観80棟、資料のみ0棟、未調査53棟。実景部分比較78棟（042・062を除く）。合格0棟。651面のうち合格2面、部分反映143面、資料不足255面、未調査251面。未合格649面。
- 開口を壁の長さに合わせ、段屋根・玄関・張出し・車庫の位置を再描画して調整。通常版と個別版の参照ID、外周・高さ、住宅・道路別調査列・ライブラリを検査。個別HTML11棟27方向、外観版GLBとサムネイル、同一カメラの前後21組を確認。個別形状と撮影条件には推定を含む。以前の025・107・010の所見は保持。066と078の風除室の枠と上部、025と090の物置などを比較後に再調整。

| 道路 | 家屋 | 部分反映 | 通常版の前後 |
|---|---|---|---|
| 20 | 010 W2,W4,W6 | 木調の平屋。薄緑の笠木、濃色の枠、庭に面した大窓と低い塀。 手前の樹木、入口奥と東の窓は部分確認。旧記録の色を参照。 | [midwood](../district/facade-review/index.html#reviewmidwood) [midcedar](../district/facade-review/index.html#reviewmidcedar) |
| 20 | 107 W0,W2,W5 | クリーム横張り、右の上下窓と玄関、左の出窓と黒い手すり、東の縦小窓。 玄関脇のベンチ状の設備と植栽裏は不明。屋根奥は暫定。 | [midhoney](../district/facade-review/index.html#reviewmidhoney) [midcedar](../district/facade-review/index.html#reviewmidcedar) |
| 19 | 112 W1 | 白い石目の壁、細い茶の縦帯、右の上下二枚窓と枠状の庇。 庇下の奥行と左端の上部は未確認。 | [midstone](../district/facade-review/index.html#reviewmidstone) [midbay](../district/facade-review/index.html#reviewmidbay) |
| 19 | 078 W3 | 東の黒枠出窓、淡褐色の石目と門前の植栽。 右の風除室と上階窓も確認。左上は未確認。塀の範囲は暫定。 | [midbay](../district/facade-review/index.html#reviewmidbay) [midglaze](../district/facade-review/index.html#reviewmidglaze) |
| 17 | 074 W1,W3,W5 | 左側は黒に近い石目の上下窓、右手前は木目調、木の玄関戸。 車の後ろと右の壁は未確認。手前の袖の高さは推定。 | [middark](../district/facade-review/index.html#reviewmiddark) |
| 17 | 104 W1,W3 | 淡いタイル調で左に大きな掃出しと上階窓。右の壁は段差をもつ。 入口引込みと上階の手前の壁は要確認。 | [midtile](../district/facade-review/index.html#reviewmidtile) [midwall](../district/facade-review/index.html#reviewmidwall) |
| 17 | 080 W0 | 白い横張り、青い鼻隠し、右手のガラス風除室と上下の大窓。 台帳は1階。上段の窓と構造階数の対応は未確認。樹木裏の窓は保留。 | [midtree](../district/facade-review/index.html#reviewmidtree) [midtile](../district/facade-review/index.html#reviewmidtile) |
| 17 | 025 W3,W5 | 北面左に横窓と縦小窓、右に庇の入口と一段奥の上階窓。茶系の細かな壁面。 正面上階の一部は表示欄、下は車で遮蔽。玄関奥と物置の寸法不明。 色は日陰の見え方を加味し、従前の色記録は別に保持。 | [midpink](../district/facade-review/index.html#reviewmidpink) [midwhite](../district/facade-review/index.html#reviewmidwhite) [midentry](../district/facade-review/index.html#reviewmidentry) |
| 17 | 090 W1 | 薄いクリーム、正面の張出し窓と右の小窓、上階の手すり。低いブロック塀の庭と右脇の通路。 左側は庭木で遮蔽。バルコニーの奥行と右平屋部の輪郭は保留。 右は仮寸法の小型物置。 | [midwall](../district/facade-review/index.html#reviewmidwall) [midhood](../district/facade-review/index.html#reviewmidhood) |
| 17 | 034 W2,W3 | 北面の白い細窓が上下に並ぶ。西端に縦長の柱状張出し。東側の上下窓、白塀と丸い植栽。 高基礎と東の段差は寸法不明。駐車車両の裏は保留。 | [midporch](../district/facade-review/index.html#reviewmidporch) [midlot](../district/facade-review/index.html#reviewmidlot) [midwhite](../district/facade-review/index.html#reviewmidwhite) [midwest](../district/facade-review/index.html#reviewmidwest) [midentry](../district/facade-review/index.html#reviewmidentry) |
| 19 | 066 W0,W1 | 青灰色の横張り。西は白い縦窓2つ、暗色の風除室、梯子。南は上下3組と中央の出窓。赤い車庫。 車庫の奥行と敷地境界は暫定。庭側の舗装範囲は保留。 | [midgray](../district/facade-review/index.html#reviewmidgray) [midgarden](../district/facade-review/index.html#reviewmidgarden) [midbluefront](../district/facade-review/index.html#reviewmidbluefront) [midblue](../district/facade-review/index.html#reviewmidblue) |


- 保留　131 西側の旧外周に対応する位置が2024年6月には空地に見える。旧棟を維持。 080 上下窓と台帳の1階の関係を保留。
- 次回「住宅再現の続き」は housing-resume.json の groundHistory 末尾を参照。道路21を 083 → 132 → 028 → 076 の順に調査。確認済み部分と推定を分け、過去分の再検証も残す。

### 2026-12-29　道路21の個別反映

- 本用途の許諾取得申告を受け、通常表示ChromeでGoogle Street Viewを目視照合。2024年6月の5地点・8方向に対応する自作モデルの比較を収録。Googleの画像は収録せず、観察内容とリンクを保存。旧記録の保留理由は当時の記録。
- 今回は4棟9面に部分反映。累計133棟中、資料・所見あり84棟、個別外観84棟、資料のみ0棟、未調査49棟。実景部分比較82棟（042・062を除く）。合格0棟。651面のうち合格2面、部分反映152面、資料不足268面、未調査229面。未合格649面。
- 実景と比較して開口や外構を再調整。通常版と個別版の参照ID、外周・高さ、住宅・道路別調査列・ライブラリを検査。個別HTML4棟10方向、外観版GLBとサムネイル、同一カメラの前後8組を確認。個別形状と撮影条件には推定を含む。076の北面は正面側から確認できた写真に修正。028のガラス囲いの奥行、083の切妻と玄関、132の金属壁とシャッターは暫定。

| 道路 | 家屋 | 部分反映 | 通常版の前後 |
|---|---|---|---|
| 21 | 083 W1,W2,W4,W6 | 茶系の上下張り分け、赤褐色の切妻と玄関小屋根。東の高さ違いの白い三つの小窓、南の軒下の横長三窓。 南左の下窓は樹木越しの部分確認。上階東側、玄関の袖、切妻の勾配と外周段差は暫定。 | [laneroofred](../district/facade-review/index.html#reviewlaneroofred) [lanethreewin](../district/facade-review/index.html#reviewlanethreewin) |
| 21 | 132 W1,W2 | 西の細い縦リブ金属壁、北の暗色シャッター。道路ぎわの細長い建物。 車庫状の外観。用途は未確定。屋根の波形寸法は不明。住宅の窓は付与しない。 | [laneribs](../district/facade-review/index.html#reviewlaneribs) [lanesteel](../district/facade-review/index.html#reviewlanesteel) [laneendgarage](../district/facade-review/index.html#reviewlaneendgarage) |
| 21 | 076 W1,W2 | 淡い黄みの壁、金属の段付き鼻隠しと入口の青い庇、濃い色の扉。庭木とブロック塀。 北隅と玄関横は樹木で遮蔽。玄関へ上る段数は未確認。 | [lanerim](../district/facade-review/index.html#reviewlanerim) [lanetop](../district/facade-review/index.html#reviewlanetop) |
| 21 | 028 W2 | 西側の暗い車庫開口とガラス張りの列、淡色の幅広い上壁。左の低い塀と刈込。 ガラスの囲いと母屋の奥行、車庫内は未確認。車庫開口は暗色建具で仮表現。 | [lanescreen](../district/facade-review/index.html#reviewlanescreen) [lanerim](../district/facade-review/index.html#reviewlanerim) [lanesteel](../district/facade-review/index.html#reviewlanesteel) |


- 保留　132 車庫状の外観。用途不明のため住宅の窓は補わない。
- 次回「住宅再現の続き」は housing-resume.json の groundHistory 末尾を参照。道路22を 052 → 054 → 032 → 067 → 126 の順に調査。確認済み部分と推定を分け、過去分の再検証も残す。

### 2026-12-29　道路22の個別反映

- 本用途の許諾取得申告を受け、通常表示ChromeでGoogle Street Viewを目視照合。2024年6月の4地点・9方向に対応する自作モデルの比較を収録。Googleの画像は収録せず、観察内容とリンクを保存。旧記録の保留理由は当時の記録。
- 今回は5棟12面に部分反映。累計133棟中、資料・所見あり89棟、個別外観89棟、資料のみ0棟、未調査44棟。実景部分比較87棟（042・062を除く）。合格0棟。651面のうち合格2面、部分反映164面、資料不足288面、未調査197面。未合格649面。
- 実景と比較して開口や外構を再調整。通常版と個別版の参照ID、外周・高さ、住宅・道路別調査列・ライブラリを検査。個別HTML5棟12方向、外観版GLBとサムネイル、同一カメラの前後9組を確認。個別形状と撮影条件には推定を含む。052の白い破風と木床、054の小窓、032の張出し側の窓を再調整。

| 道路 | 家屋 | 部分反映 | 通常版の前後 |
|---|---|---|---|
| 22 | 052 W1,W2 | 濃茶木調、急な三角屋根の白い二重破風、持ち出した奥行のあるベランダ。右に白枠の小窓三つ、左に扉。 バルコニー奥の開口と西側奥の屋根、妻面の見えない左端は未確認。 | [northgable](../district/facade-review/index.html#reviewnorthgable) [northdeck](../district/facade-review/index.html#reviewnorthdeck) [northpeak](../district/facade-review/index.html#reviewnorthpeak) |
| 22 | 032 W1,W3,W4 | 淡い外壁と濃い下階、中央玄関、右の細窓二本と左の大開口。石調の塀と手前の物置。 左の張出しの奥行と植栽の裏は未確認。 | [northshade](../district/facade-review/index.html#reviewnorthshade) [northdeck](../district/facade-review/index.html#reviewnorthdeck) |
| 22 | 054 W1,W4,W5,W6 | 粉褐色横張りの段屋根と高い基礎。中央に黒枠の小窓二つ、張出しと西の黒手すり階段。 西側は隣の車庫で隠れる。階段上のガラス扉と高低差は暫定。 | [northstep](../district/facade-review/index.html#reviewnorthstep) [northdouble](../district/facade-review/index.html#reviewnorthdouble) |
| 22 | 067 W2,W3 | 薄茶レンガ調の切妻。北の細窓・横窓と中段の小窓、東の上下窓と一続きの塀。 東の張り出しと塀の内側、屋根勾配は要確認。 | [northcornerbay](../district/facade-review/index.html#reviewnorthcornerbay) [northtile](../district/facade-review/index.html#reviewnorthtile) [northice](../district/facade-review/index.html#reviewnorthice) |
| 22 | 126 W0 | 下階は淡い水色の横張り、上階はアイボリー。南西の上下窓、低い塀。 東側の軒と窓右端は画面外。南東隅の開口は不明。 東端は実景と旧外周の相対位置にずれがあり、東向きの比較から除外。 | [northice](../district/facade-review/index.html#reviewnorthice) |


- 保留　126 東端は壁の投影が見切れたため比較から除外。南側の壁だけ照合。
- 次回「住宅再現の続き」は housing-resume.json の groundHistory 末尾を参照。道路25を 061 → 108 → 124 → 117 の順に調査。確認済み部分と推定を分け、過去分の再検証も残す。

### 2026-12-29　道路25・27と道路22東端の個別反映

- 本用途の許諾取得申告を受け、通常表示ChromeでGoogle Street Viewを目視照合。2024年6月の8地点・13方向に対応する自作モデルの比較を収録。Googleの画像は収録せず、観察内容とリンクを保存。旧記録の保留理由は当時の記録。
- 今回は7棟15面に部分反映。累計133棟中、資料・所見あり95棟、個別外観95棟、資料のみ0棟、未調査38棟。実景部分比較93棟（042・062を除く）。合格0棟。651面のうち合格2面、部分反映179面、資料不足302面、未調査168面。未合格649面。
- 実景と比較して開口や外構を再調整。通常版と個別版の参照ID、外周・高さ、住宅・道路別調査列・ライブラリを検査。個別HTML7棟17方向、外観版GLBとサムネイル、同一カメラの前後13組を確認。個別形状と撮影条件には推定を含む。新規6棟と126東面の追加修正。130の階段袖壁、099の側面階段、108の車庫、126の風除室を調整。003の西面は旧観察に概ね整合、南側に黄色いシャッターが見えるが建物との対応は保留。

| 道路 | 家屋 | 部分反映 | 通常版の前後 |
|---|---|---|---|
| 25 | 124 W1,W2 | 上階は濃いチャコール、左寄り横窓と隣の室外機、下階は褐色。幅広いカーポート。 駐車車両の裏、玄関と屋根の奥行、現況と旧棟の同一性は暫定。 | [crossbrown](../district/facade-review/index.html#reviewcrossbrown) [crossyellow](../district/facade-review/index.html#reviewcrossyellow) |
| 25 | 117 W1,W2,W3 | 白い壁と上下の白い二枚窓、右の濃紺縦帯に細窓。左に奥まった玄関。 北の入口の奥行は暫定。車の後ろの基礎と東側は見えない。 | [crossslit](../district/facade-review/index.html#reviewcrossslit) [crosswhite](../district/facade-review/index.html#reviewcrosswhite) [crosswood](../district/facade-review/index.html#reviewcrosswood) |
| 25 | 108 W0,W1 | 白地の右にベージュの縦帯。左に小窓上下、右上の引違い窓と下の扉、黒いカーポートと通気スリット付き車庫。 南側開口は隣家越し。車庫の深さと主屋の対応は要確認。 | [crossstrip](../district/facade-review/index.html#reviewcrossstrip) [crossport](../district/facade-review/index.html#reviewcrossport) [crosswood](../district/facade-review/index.html#reviewcrosswood) |
| 25 | 061 W0,W3 | 上下で明るさの違う細い石目。入口左寄せ、右に縦の上下小窓、細い庇と玄関前舗装。 上階が北側で後退。南側の窓は斜め視認。旧外周からの変化と建築年に留意。 | [crossgrey](../district/facade-review/index.html#reviewcrossgrey) [crossrecess](../district/facade-review/index.html#reviewcrossrecess) |
| 27 | 130 W0,W4,W5 | 薄緑の横張り。高い基礎内にシャッター、右の屋外階段上に黒い入口と深い庇。上階は縦小窓と横窓。 奥の側面と入口脇のタンク、屋根勾配は保留。 | [crossmint](../district/facade-review/index.html#reviewcrossmint) [crosstwo](../district/facade-review/index.html#reviewcrosstwo) |
| 27 | 099 W1,W2 | 青の横張り、白い上下窓。高い基礎と左シャッター。中央玄関前から右へ延びる屋外階段と黒い柵。 地下の窓と庭の支柱、屋根の奥側は未確認。 | [crossbluefront](../district/facade-review/index.html#reviewcrossbluefront) [crossblue](../district/facade-review/index.html#reviewcrossblue) |
| 22 | 126 W0,W3 | 下階は淡い水色の横張り、上階はアイボリー。南西の上下窓、低い塀。 東面は別視点から左の上下窓と右の風除室を追加確認。 東面の庇奥と上階右端、東面と南面の張出し位置は未確定。 | [northice](../district/facade-review/index.html#reviewnorthice) [crosstwo](../district/facade-review/index.html#reviewcrosstwo) |


- 保留　124 現況と旧建物の対応は暫定。 003 南側の黄色シャッター範囲と既存車庫の所有境界は要確認。西の検証済み窓を維持。
- 次回「住宅再現の続き」は housing-resume.json の groundHistory 末尾を参照。道路28を 051 → 022 → 122 → 021 の順に調査。確認済み部分と推定を分け、過去分の再検証も残す。

### 2026-12-29　道路28・32・36の個別反映

- 本用途の許諾取得申告を受け、通常表示ChromeでGoogle Street Viewを目視照合。2024年6月の10地点・19方向に対応する自作モデルの比較を収録。Googleの画像は収録せず、観察内容とリンクを保存。旧記録の保留理由は当時の記録。
- 今回は10棟14面に部分反映。累計133棟中、資料・所見あり105棟、個別外観105棟、資料のみ0棟、未調査28棟。実景部分比較103棟（042・062を除く）。合格0棟。651面のうち合格2面、部分反映193面、資料不足332面、未調査124面。未合格649面。
- 実景と比較して開口や外構を再調整。通常版と個別版の参照ID、外周・高さ、住宅・道路別調査列・ライブラリを検査。個別HTML10棟21方向、外観版GLBとサムネイル、同一カメラの前後19組を確認。個別形状と撮影条件には推定を含む。家屋133の補足XMLにも外周開始点の回転と変形の回帰テストを適用。家屋120の扉と窓、119の車庫を調整。

| 道路 | 家屋 | 部分反映 | 通常版の前後 |
|---|---|---|---|
| 28 | 051 W1,W4 | 赤茶の外壁、白い高基礎と西のシャッター。上に出窓、脇に縦長のガラス入口。北の小窓。 ガラスの階段室の奥、北側上階の窓は遮蔽。 | [ebrick](../district/facade-review/index.html#reviewebrick) [ebrickwall](../district/facade-review/index.html#reviewebrickwall) [ebrickupper](../district/facade-review/index.html#reviewebrickupper) |
| 28 | 022 W2 | 幅の広い鼻隠し。左の車庫上にサッシ囲い、中央に透明の囲い、右の上下窓。 玄関の奥と高低差、囲いの幅は仮。 | [ecream](../district/facade-review/index.html#reviewecream) [eglass](../district/facade-review/index.html#revieweglass) |
| 28 | 021 W0,W1 | 茶のタイル調、幅のある二階中央窓と左右の二枚窓。塀に金属柵。 登録階数3と視認2段の対応は保留。植栽裏と玄関は未確認。 | [ewall](../district/facade-review/index.html#reviewewall) [eiron](../district/facade-review/index.html#revieweiron) [ecream](../district/facade-review/index.html#reviewecream) |
| 28 | 122 W2 | 下部モカ、上部淡色。北の縦窓と庇の下の横窓、道路際の低い塀。 樹木で隠れた窓、隣の車庫、給油タンクの所属は未確定。 | [eplants](../district/facade-review/index.html#revieweplants) [etank](../district/facade-review/index.html#reviewetank) |
| 32 | 120 W1,W2 | 濃い横張り。白い枠の玄関庇、木色の扉、西の掃き出し窓と二階の二窓。 建替えの可能性と北面上階、物置の寸法は要確認。 | [edoor](../district/facade-review/index.html#reviewedoor) [eblack](../district/facade-review/index.html#revieweblack) |
| 32 | 072 W0 | 濃色縦張り、左に小窓が上下。木戸と庇、右上に分割した横窓。前面砂利。 建替えの可能性。現況と旧外周の対応と右下の窓は暫定。 | [evertical](../district/facade-review/index.html#reviewevertical) |
| 36 | 084 W0 | クリーム色の切妻、中央下の大窓と右の二枚窓。庇の左のガラス入口と隣の丸い車庫。 車庫屋根の曲率、屋根の奥の高さは推定。 | [ebay](../district/facade-review/index.html#reviewebay) |
| 36 | 105 W1,W2 | 白い壁の段屋根。北面の高い基礎に暗いシャッター、横長の小窓。西は連窓と青い軒。 西入口は樹木裏。基礎高さと棟の奥行は未確認。 | [efold](../district/facade-review/index.html#reviewefold) [efoldwest](../district/facade-review/index.html#reviewefoldwest) |
| 36 | 119 W0 | 薄桃色の横張り、黒い長い手すりと右のガラス囲い、掃出し窓の上に欄間。 左奥の開口端と車庫の幅は部分確認。 | [epinkdoor](../district/facade-review/index.html#reviewepinkdoor) [epink](../district/facade-review/index.html#reviewepink) [ered](../district/facade-review/index.html#reviewered) |
| 36 | 133 W0 | 白い外壁。赤い段のある笠木、中央の広い窓と右上階の窓手すり。 樹木で左半分と東面は未確認。木の高さ、低い屋根の張出しは暫定。 | [eredtree](../district/facade-review/index.html#revieweredtree) [ered](../district/facade-review/index.html#reviewered) |


- 保留　120 年代に差があり現況と旧外周の一致は暫定。 072 台帳の建築年に対し新しい外観。建替え有無は未確認。
- 次回「住宅再現の続き」は housing-resume.json の groundHistory 末尾を参照。道路30を 125 → 071 → 087 → 113 → 110 → 114 → 038 → 055 の順に調査。確認済み部分と推定を分け、過去分の再検証も残す。

### 2026-12-29　道路30の個別反映

- 本用途の許諾取得申告を受け、通常表示ChromeでGoogle Street Viewを目視照合。2024年6月の7地点・14方向に対応する自作モデルの比較を収録。Googleの画像は収録せず、観察内容とリンクを保存。旧記録の保留理由は当時の記録。
- 今回は8棟13面に部分反映。累計133棟中、資料・所見あり113棟、個別外観113棟、資料のみ0棟、未調査20棟。実景部分比較111棟（042・062を除く）。合格0棟。651面のうち合格2面、部分反映206面、資料不足353面、未調査90面。未合格649面。
- 実景と比較して開口や外構を再調整。通常版と個別版の参照ID、外周・高さ、住宅・道路別調査列・ライブラリを検査。個別HTML8棟22方向、外観版GLBとサムネイル、同一カメラの前後14組を確認。個別形状と撮影条件には推定を含む。通常版の初回試写で検出したアーチ下面80三角形のUV縮退は奥行きに沿うUVで再試験し0。屋根窓とアーチの配置を再調整。

| 道路 | 家屋 | 部分反映 | 通常版の前後 |
|---|---|---|---|
| 30 | 055 W1,W2 | 浅い石目と左寄りの奥まった木の玄関、右の二枚窓。手前の屋根が低い。 上部窓は一部のみ。屋根の四隅の勾配と奥の棟は未確認。 | [sttree](../district/facade-review/index.html#reviewsttree) [stporch](../district/facade-review/index.html#reviewstporch) [strail](../district/facade-review/index.html#reviewstrail) |
| 30 | 110 W1,W2 | 赤茶タイルと白い格子状の風除室。右の張出し窓と上の手すり。 上階は画面表示に隠れ、庇と柵の位置は概略。 | [stporch](../district/facade-review/index.html#reviewstporch) [stside](../district/facade-review/index.html#reviewstside) [strail](../district/facade-review/index.html#reviewstrail) |
| 30 | 038 W1 | 白壁に黒い小さな縦窓と右側の入口。北に淡色車庫。 車庫は隣棟との間で所属不明。玄関形状と屋根奥は未確認。 | [stwhite](../district/facade-review/index.html#reviewstwhite) [stside](../district/facade-review/index.html#reviewstside) [stpanel](../district/facade-review/index.html#reviewstpanel) |
| 30 | 114 W1 | 薄いグレーの段違いの屋根、上階の連窓と木調腰板、左の白い小窓。 木調部の正確な範囲と設備配管は保留。 | [stpanel](../district/facade-review/index.html#reviewstpanel) [stwhite](../district/facade-review/index.html#reviewstwhite) [stshed](../district/facade-review/index.html#reviewstshed) |
| 30 | 113 W1 | 細かいベージュの横張り、左の小窓二枚と右の縦窓、庭木と白い車庫。 低い窓は一部遮蔽。車庫屋根の曲面と奥行は仮。 | [stshed](../district/facade-review/index.html#reviewstshed) [stslant](../district/facade-review/index.html#reviewstslant) |
| 30 | 087 W0,W3 | 右に濃色ガラスの囲いと袖壁、左に黒枠の窓。南側にも二窓。 上階の範囲と南奥の窓は未確認。 | [stglaze](../district/facade-review/index.html#reviewstglaze) [stgreen](../district/facade-review/index.html#reviewstgreen) |
| 30 | 071 W0,W3,W5 | 高床、右側の二層通しのアーチ、左の車庫の上に黒い柵と上下の開口。 手すり奥の踊り場、アーチの曲率と基礎高さは暫定。 | [starch](../district/facade-review/index.html#reviewstarch) [stcream](../district/facade-review/index.html#reviewstcream) [stmeter](../district/facade-review/index.html#reviewstmeter) |
| 30 | 125 W3 | 淡い緑の横張り、切妻の上の小窓、白いアーチの入口。左右に白枠の縦連窓。 北側の小窓数、天窓の奥行、青い物置と舗装は未確定。 | [stdormer](../district/facade-review/index.html#reviewstdormer) [stcream](../district/facade-review/index.html#reviewstcream) [stgreen](../district/facade-review/index.html#reviewstgreen) |


- 保留　125 天窓の奥行と手前の青い物置は未確認。 071 アーチの高さと奥の踊り場の形状は暫定。
- 次回「住宅再現の続き」は housing-resume.json の groundHistory 末尾を参照。道路34を 039 → 069 → 031 → 023 → 082 → 129 → 040 → 065 の順に調査。確認済み部分と推定を分け、過去分の再検証も残す。

### 2026-12-29　道路34・38と西側の残り、旧資料の再照合の個別反映

- 本用途の許諾取得申告を受け、通常表示ChromeでGoogle Street Viewを目視照合。2024年6月の20地点・35方向に対応する自作モデルの比較を収録。Googleの画像は収録せず、観察内容とリンクを保存。旧記録の保留理由は当時の記録。
- 今回は15棟25面に部分反映。累計133棟中、資料・所見あり126棟、個別外観126棟、資料のみ0棟、外観を割り当てられない保留7棟。実景部分比較126棟（042・062を含む）。合格0棟。651面のうち合格2面、部分反映229面、資料不足386面、未調査34面。未合格649面。
- 実景と比較して開口や外構を再調整。通常版と個別版の参照ID、外周・高さ、住宅・道路別調査列・ライブラリを検査。個別HTML15棟40方向、外観版GLBとサムネイル、同一カメラの前後35組を確認。個別形状と撮影条件には推定を含む。家屋040の北隣の淡い桃色は別外周。家屋062の妻窓は方向を訂正し、旧所見を保持。

| 道路 | 家屋 | 部分反映 | 通常版の前後 |
|---|---|---|---|
| 38 | 088 W4 | 東面左に白い帯と上下窓、右は赤味の暗色、奥まった玄関上にバルコニー。 玄関の奥行と右の柱、隣棟境界は暫定。 | [lbox](../district/facade-review/index.html#reviewlbox) |
| 34 | 069 W3 | 濃い紫灰、左の白枠出窓上下と右手の風除室。南の長い屋根付き通路。 カーポートの長さ、風除室が前に出る量は暫定。 | [lgrey](../district/facade-review/index.html#reviewlgrey) [lport](../district/facade-review/index.html#reviewlport) |
| 34 | 039 W2,W4 | 濃色タイル調の壁。道路に向く下階の高さが違う窓、奥まった入口。 上階北側はメニューと重なり未確認。入口の段差と奥行も暫定。 | [lsmall](../district/facade-review/index.html#reviewlsmall) [lport](../district/facade-review/index.html#reviewlport) [lcourt](../district/facade-review/index.html#reviewlcourt) |
| 34 | 129 W1,W2 | 黒褐色の縦張りの張出し、横長の上下スリットと手前の庭木。 植栽で入口は遮蔽。隣の駐車屋根の帰属と現況外周は未確認。 | [lblack](../district/facade-review/index.html#reviewlblack) [lvans](../district/facade-review/index.html#reviewlvans) |
| 34 | 065 W1,W2 | 白い外壁と高基礎。右端にシャッターと小さな庇付き縦出窓が上下、左にガラス階段室。 左上と階段の奥は未確認。切妻と庇の位置関係は暫定。 | [lbay](../district/facade-review/index.html#reviewlbay) [lvans](../district/facade-review/index.html#reviewlvans) [lsteps](../district/facade-review/index.html#reviewlsteps) |
| 34 | 040 W0,W1 | 濃い外壁に縦長の木調張り分け、黒枠横窓、梯子、手前の濃い車庫。 車庫裏の入口と北の低層部は未確認。北隣の桃色は別外周（FGD配列120）で対象外。 北隣との間の駐車屋根はFGD185、高さと帰属は暫定。 | [lladder](../district/facade-review/index.html#reviewlladder) [lshed](../district/facade-review/index.html#reviewlshed) [ltan](../district/facade-review/index.html#reviewltan) [lsteel](../district/facade-review/index.html#reviewlsteel) |
| 34 | 082 W1,W2 | 白い縦目地、暗い細枠、右端に縦長窓、左寄りの小窓上下と北の横窓、透かしブロック塀。 電柱の陰と南の入口は未確認。 | [lwall](../district/facade-review/index.html#reviewlwall) [lwhite](../district/facade-review/index.html#reviewlwhite) [lreturn](../district/facade-review/index.html#reviewlreturn) [lshed](../district/facade-review/index.html#reviewlshed) |
| 34 | 023 W2,W3 | 濃い灰紫、前に出た暗色サッシの風除室、横窓、北の小窓。 東面の左側と風除室奥は一部しか見えない。 | [lvest](../district/facade-review/index.html#reviewlvest) [lport](../district/facade-review/index.html#reviewlport) |
| 34 | 031 W0,W2,W3 | グレー縦張りの平屋と高基礎、濃色の軒。東に水平窓、南に入口。 南は斜め視認で入口と窓の比率が暫定。 | [lhigh](../district/facade-review/index.html#reviewlhigh) [lcorr](../district/facade-review/index.html#reviewlcorr) [lnorth](../district/facade-review/index.html#reviewlnorth) |
| 01 | 106 W1 | 白い外壁。右のガラス風除室と縦窓2枚、左の横窓と低い塀、隣接する白い車庫。 上階の開口・屋根、車庫の奥行と帰属は暫定。 | [lentry](../district/facade-review/index.html#reviewlentry) [lold](../district/facade-review/index.html#reviewlold) |
| 04 | 115 W1,W2 | 灰白の切妻、白い窓枠と青い片開き扉、北妻上部の窓。 金属屋根勾配と煙突位置は未確定。南端の小屋は帰属不明。 | [lsidedoor](../district/facade-review/index.html#reviewlsidedoor) [lroof](../district/facade-review/index.html#reviewlroof) |
| 02 | 011 W2 | 浅いベージュの細かい目地、向かって左の茶色い入口、右側の暗色枠の横窓3組と透かし塀。 上階、塀の透かし形状、玄関の奥は未確定。 | [lbrick](../district/facade-review/index.html#reviewlbrick) [lblock](../district/facade-review/index.html#reviewlblock) |
| 02 | 006 W2 | 淡いクリーム色、北の横窓列と暗い扉、右の幅広い窓と前庭の高木。 用途と奥の増築部、樹木に隠れた壁と窓は未確認。 | [lcream](../district/facade-review/index.html#reviewlcream) [lwood](../district/facade-review/index.html#reviewlwood) [lrow](../district/facade-review/index.html#reviewlrow) |
| 02 | 042 W0 | クリームの縦目地と白い水平手すり、南2階の掃き出し2組と下窓、西の低層部、生け垣と赤葉の木。 東側は旧資料を維持。生垣の奥、屋根勾配と張り出し量は暫定。 | [lrail](../district/facade-review/index.html#reviewlrail) [lhedge](../district/facade-review/index.html#reviewlhedge) |
| 17 | 062 W4,W5 | 白い壁、青の切妻、北妻の引違い上窓、東面は小庇と横窓、北寄りにシャッター。従来の西面上窓を北妻に訂正。 車庫と母屋の境界が一体のL形外周で、庇・車庫上の屋根の分離と奥行は暫定。手前の青い小屋は未確定。 | [lblue](../district/facade-review/index.html#reviewlblue) [lbluegable](../district/facade-review/index.html#reviewlbluegable) [lbluehood](../district/facade-review/index.html#reviewlbluehood) [lbluewest](../district/facade-review/index.html#reviewlbluewest) |


- 保留　131 道路17。西に空地。旧棟との対応未確定。 097 道路35。2024年6月の2方向ともぼかし。判別不能。https://www.google.com/maps/@?api=1&map_action=pano&pano=adVfBevoQMw3NY9H7hgmPg&heading=193&pitch=6 と https://www.google.com/maps/@?api=1&map_action=pano&pano=ngw6jFw6Lmv1vDEG-5flCw&heading=259&pitch=6 012 道路11。新旧外周と張出しの対応未確定。 019 道路11。建替えと敷地の対応未確定。 079 道路29。階数と隣家の対応に疑義。 050 道路10の南側。撮影時空地の可能性。 098 道路15。撮影時空地の可能性。
- 次回「住宅再現の続き」は housing-resume.json の groundHistory 末尾を参照。道路11を 012 → 019 の順に調査。確認済み部分と推定を分け、過去分の再検証も残す。

### 2026-12-29　既存外観の別方向と道路29の個別反映

- 本用途の許諾取得申告を受け、通常表示ChromeでGoogle Street Viewを目視照合。2024年6月の15地点・17方向に対応する自作モデルの比較を収録。Googleの画像は収録せず、観察内容とリンクを保存。旧記録の保留理由は当時の記録。
- 今回は11棟17面に部分反映。累計133棟中、資料・所見あり127棟、個別外観127棟、資料のみ0棟、未反映保留6棟。実景部分比較127棟（過去の資料比較を含む）。合格0棟。651面のうち合格2面、部分反映243面、資料不足376面、未調査30面。未合格649面。
- 実景と比較して開口や外構を再調整。通常版と個別版の参照ID、外周・高さ、住宅・道路別調査列・ライブラリを検査。個別HTML11棟37方向、外観版GLBとサムネイル、同一カメラの前後17組を確認。個別形状と撮影条件には推定を含む。079は区画上の暫定対応。記録上の建築年・階数との不一致を残す。

| 道路 | 家屋 | 部分反映 | 通常版の前後 |
|---|---|---|---|
| 29 | 079 W2 | 北から2方向で東隣の淡褐色シャッターと西隣の低い物置の間を照合。黒い北面の上窓2組、下の細い横窓と玄関脇の縦窓、黒い駐車屋根。 敷地位置での暫定割付。元の1965年1階という属性と現況の上下開口の関係、建替え有無は未確定。高さ・階数は保持。 | [rnfront](../district/facade-review/index.html#reviewrnfront) [rnside](../district/facade-review/index.html#reviewrnside) |
| 32 | 017 W2,W3 | 北の黄土色の壁に上下4組ずつの2枚窓、下に幅の違う白いシャッター4枚。東は配管と設備のみ。 古い資料の東小窓は今回見えず旧記録に保持。シャッター個々の幅や階数区分は暫定。 | [rshut](../district/facade-review/index.html#reviewrshut) [rabhn](../district/facade-review/index.html#reviewrabhn) [rabh](../district/facade-review/index.html#reviewrabh) |
| 36 | 041 W3,W5 | 東の赤褐色壁、下の2連シャッター、左の上下横窓、右の細窓と奥の玄関。 右の玄関ポーチと階段の奥行、左上の開口の端部未確定。 | [raeb](../district/facade-review/index.html#reviewraeb) |
| 40 | 027 W3,W5 | 東のガラス囲い、浅い庇と上の片開き、左の上下縦窓。 外周の東側の凹凸と玄関囲いの出幅、手前の白車庫の帰属は未確定。 | [rsun](../district/facade-review/index.html#reviewrsun) [rach](../district/facade-review/index.html#reviewrach) |
| 39 | 016 W3,W5 | 東側の右に開口した車庫、左の張り出し窓、間のガラス入口と段。 階段とサッシ寸法、植栽の陰、左奥の上階と白い囲いは暫定。 | [rabg](../district/facade-review/index.html#reviewrabg) |
| 39 | 043 W5 | 東の淡黄の妻壁。頂部は左右2枚の三角形、その下に四角い窓が4列2段、右の玄関と駐車屋根。 妻の枠幅、車庫奥と屋根勾配、隣接する物置の帰属は暫定。 | [raed](../district/facade-review/index.html#reviewraed) |
| 09 | 045 W3 | 東面の上部に小さな縦長窓が2組各2枚、下に2連窓と小窓。透かしブロック塀。 壁の凹凸、古い公園写真との色差、奥の接続は暫定。 東の縦窓位置に合わせて北の下屋の出を縮小。北西部の長さは要再検証。 | [raef](../district/facade-review/index.html#reviewraef) |
| 03 | 048 W1 | 公園反対側の西壁は白い横張り、上方に小さな横窓、下にも連窓と手前の白い車庫。 屋根西端は低く見える。公園側の傾斜と反対側の接続、車庫の帰属は暫定。 | [raei](../district/facade-review/index.html#reviewraei) [rajc](../district/facade-review/index.html#reviewrajc) |
| 03 | 092 W1 | 紺の西壁の高い位置に白い引違い窓が横に2組。右下は車庫の屋根で遮蔽。 手前の車庫と壁の接続、北側の窓と軒の出は推定。 | [rajc](../district/facade-review/index.html#reviewrajc) [raei](../district/facade-review/index.html#reviewraei) |
| 24 | 086 W1,W2 | 南側の灰茶と白の張り分け、上階の横桟3段と横窓、白い駐車屋根。東にも横桟と縦の窓。 屋根下の奥の扉、隣との境界、凹部奥の下階は一部遮蔽。 | [raig](../district/facade-review/index.html#reviewraig) [rside](../district/facade-review/index.html#reviewrside) [rajd](../district/facade-review/index.html#reviewrajd) |
| 24 | 093 W3,W5 | 南面の左半分は淡色。上階の格子窓と下の掃き出し、右半は炭色で上下横窓。凹部の奥に扉。 街路樹と屋根に重なり扉脇、上階の窓幅と仕上げは暫定。 | [rajds](../district/facade-review/index.html#reviewrajds) [rajd](../district/facade-review/index.html#reviewrajd) [raig](../district/facade-review/index.html#reviewraig) |


- 保留　131 道路17。西に空地。旧棟との対応未確定。 097 道路35。2024年6月の2方向ともぼかし。判別不能。https://www.google.com/maps/@?api=1&map_action=pano&pano=adVfBevoQMw3NY9H7hgmPg&heading=193&pitch=6 と https://www.google.com/maps/@?api=1&map_action=pano&pano=ngw6jFw6Lmv1vDEG-5flCw&heading=259&pitch=6 012 道路11。新旧外周と張出しの対応未確定。 019 道路11。建替えと敷地の対応未確定。 050 道路10の南側。撮影時空地の可能性。 098 道路15。撮影時空地の可能性。
- 次回「住宅再現の続き」は housing-resume.json の groundHistory 末尾を参照。道路11を 012 → 019 の順に調査。確認済み部分と推定を分け、過去分の再検証も残す。

### 2026-12-29　全40道路の住宅照合の集計

- 対象133棟を照合。2024年6月の Google Street View と同方向の通常版で部分比較126棟。今回の外観更新115棟、変更を要しなかった部分比較11棟。068は2015年の既存資料によるモデルを保存し、今回の比較には含めない。外観データは累計127棟、実写検証合格は0棟。
- 個別モデリング243面、以前からの検証済み2面。資料不足376面、未調査30面。独立検証未了は合計649面。開口627件。寸法、死角の対応、現況と撮影時点の差を未確認として扱う。
- 通常版で修正前・試写・修正後を反復。変更前後211組、対応するパノラマ122地点。画像は自作モデルのみ。個別HTML133件、GLB257件（原版133件と外観版124件）の検査エラー0件。設備と道路は対象外。
- 次回「住宅再現の続き」は housing-resume.json の groundHistory 末尾の sessionSummary.models と各 batch を参照。 道路11 家屋012・019。建替え前後の外周と撮影年代を対応付ける。次に道路10・15・17の空地、道路35の判別不能区画。過去資料の068と暫定079も再照合。 状態「未調査」は壁面データ未登録の区分で、調査を試みた保留地点は次表に明示。

| 道路 | 家屋 | 外観の割当保留 | 資料 |
|---|---|---|---|
| 11 | 012 | 道路11。新旧外周と張出しの対応未確定。 | [方向1](https://www.google.com/maps/@?api=1&map_action=pano&pano=dyPu8ONQBeeBVCDAlLv_zA&heading=185&pitch=5&fov=90) [方向2](https://www.google.com/maps/@?api=1&map_action=pano&pano=ApyqSnYOgBmuhNulgDDJmA&heading=137&pitch=6&fov=90) |
| 11 | 019 | 道路11。建替えと敷地の対応未確定。 | [方向1](https://www.google.com/maps/@?api=1&map_action=pano&pano=0iZsfbtL-Wh9F_D6TMYMvw&heading=176&pitch=6&fov=90) [方向2](https://www.google.com/maps/@?api=1&map_action=pano&pano=POEkdLaES6GyRYtDExJNbw&heading=223&pitch=6&fov=90) |
| 10 | 050 | 道路10の南側。撮影時空地の可能性。 | [方向1](https://www.google.com/maps/@?api=1&map_action=pano&pano=-zXhr84a3H2O9XWvhPdq7Q&heading=165&pitch=5&fov=90) |
| 35 | 097 | 道路35。2024年6月の2方向ともぼかし。判別不能。 | [方向1](https://www.google.com/maps/@?api=1&map_action=pano&pano=adVfBevoQMw3NY9H7hgmPg&heading=193&pitch=6) [方向2](https://www.google.com/maps/@?api=1&map_action=pano&pano=ngw6jFw6Lmv1vDEG-5flCw&heading=259&pitch=6) |
| 15 | 098 | 道路15。撮影時空地の可能性。 | [方向1](https://www.google.com/maps/@?api=1&map_action=pano&pano=JAsyyQa5L5y9bza3x1bhpQ&heading=154&pitch=6&fov=90) |
| 17 | 131 | 道路17。西に空地。旧棟との対応未確定。 | [方向1](https://www.google.com/maps/@?api=1&map_action=pano&pano=POEkdLaES6GyRYtDExJNbw&heading=154&pitch=6&fov=90) |

| 道路 | 既存家屋 | 2024年6月の再照合・現行データを維持した範囲 |
|---|---|---|
| 25 | [001](https://www.google.com/maps/@?api=1&map_action=pano&pano=w4MMWD_3XUs0o7vzgqwpFw&heading=351&pitch=6&fov=90) | W0 黒い横張り、上の左右で異なる窓と右下の縦窓、左の木柵。庇の下と玄関奥は見えない。 |
| 26 | [002](https://www.google.com/maps/@?api=1&map_action=pano&pano=astys1WBOtnAcB7OSFyzOA&heading=7&pitch=6&fov=90) | W0 暗色の段になった軒、角の出窓と横長窓、赤い庭木。植栽で左下が隠れる。 |
| 25 | [003](https://www.google.com/maps/@?api=1&map_action=pano&pano=gvX8C-Fya17AoKyX7ysElg&heading=95&pitch=6&fov=90) | W1 左上1窓、下2窓、左手のシャッターが一致。既存検証面を保持。 |
| 20 | [004](https://www.google.com/maps/@?api=1&map_action=pano&pano=7cqwam7fgm4A5rhemsQfkA&heading=282&pitch=7&fov=90) | W3 門型の囲い、階段、左の3枚窓と三角の屋根。上階の左は部分遮蔽。 |
| 30 | [005](https://www.google.com/maps/@?api=1&map_action=pano&pano=c6r2DTqrA3HqHVjjgSKFvg&heading=268&pitch=6&fov=90) | W1 グレーの折れ屋根、右上2窓、下3窓の間の設備と縦配管。右端が切れる。 |
| 31 | [007](https://www.google.com/maps/@?api=1&map_action=pano&pano=wEORKLTbYFKLtSf_K9jUeQ&heading=181&pitch=7&fov=90) | W0 開放車庫5区画、窓列と上の濃い帯。画面表示で上段の一部が隠れる。 |
| 35 | [009](https://www.google.com/maps/@?api=1&map_action=pano&pano=HslKEtIJBQL6lU2Xm1CWag&heading=183&pitch=6&fov=90) | W2 シャッター2枚、右脇の白い外階段とその上の窓。上階の全体は画角外。 |
| 40 | [049](https://www.google.com/maps/@?api=1&map_action=pano&pano=78DWXtM6jNAM_zUJ0n-vmQ&heading=277&pitch=6&fov=90) | W3 左の切妻の建物。正面玄関、上の横窓、左右の張出し窓を確認。看板・上部に遮蔽。 |
| 15 | [056](https://www.google.com/maps/@?api=1&map_action=pano&pano=7kAJlYXeCxbiU3Vy56MCQw&heading=317&pitch=7&fov=90) | W2 木調の上階と細かい縦目地。手前の081の木造の駐車屋根で下が隠れる。 |
| 09 | [068](https://www.google.com/maps/@?api=1&map_action=pano&pano=WjA6Usnztl21iNNV_vk7Vg&heading=100&pitch=6&fov=90) | 現況保留 2024年6月は手前が更地。奥のベージュの家の特徴は転用せず、既存の旧資料による暫定外観のみ保持。現況の比較対象外。 |
| 15 | [081](https://www.google.com/maps/@?api=1&map_action=pano&pano=7kAJlYXeCxbiU3Vy56MCQw&heading=360&pitch=6&fov=90) | W0 青灰の妻壁に2連の窓、白の縦張りと掃き出し、木造の駐車屋根。奥行は暫定。 |
| 39 | [094](https://www.google.com/maps/@?api=1&map_action=pano&pano=9xbJuOEs02SN_fIDXL7uWg&heading=275&pitch=7&fov=90) | W3 緑の上階の段と窓、下に2組の桟、左側の車庫。植栽奥は未確認。 |

## 2026-12-29　過去撮影と住宅外形の再照合

Google Street Viewの過去撮影でFGD外形に対応する道路側を照合。建替え前・空地区画は現況と区別。寸法とカメラ位置は概算。 133棟を調査対象とし、外観を部分反映・実景と部分比較した棟数は127棟の個別反映から132棟へ増加した。ストリートビューとの部分比較は126棟から132棟。実写検証合格は0棟。651壁面のうち既存の合格2、個別モデル255、資料不足388、未調査6。合格前の649面には個別モデルを含む。097は調査を試みたが判別できず、簡易形状を維持。

|道路|家屋・通常版比較|撮影時期|今回の反映|
|---|---|---|---|
|11|[012](../district/facade-review/index.html#reviewhistcream)|2016-08 / 2010-10|2010・2016年の淡い縦張り、軒下の小口、横長の上階窓と西寄りの入口、道路に張り出す白い横張り。|
|11|[019](../district/facade-review/index.html#reviewhistredside)|2016-08 / 2010-10|2016年旧宅。赤い屋根と下屋、角煙突、左の切妻風除室、大小の引違い、低い塀、西の巻上戸。|
|17|[131](../district/facade-review/index.html#reviewhistslope)|2022-10 / 2016-08|2016・2022年旧宅。白横張り、赤茶の片流れ、格子窓と風除室、側面の角煙突・小扉。|
|10|[050](../district/facade-review/index.html#reviewhistaquafront)|2022-10 / 2016-08 / 2015-06|2015～2022年旧宅。水色の壁、左端の赤茶扉と庇、上下各二組の引違い、右下の植込み、東側小窓。|
|15|[098](../district/facade-review/index.html#reviewhistentrance)|2022-10 / 2015-10|2015・2022年旧宅。横張りの白い妻面、東端の庇と玄関、西壁の上下窓と角煙突。|
|09|[068](../district/facade-review/index.html#reviewhistwhite)|2022-10 / 2016-08|2016・2022年。白い横張りと胴差、上の手すり窓、下の引違いと欄間、シャッター。|
|29|[079](../district/facade-review/index.html#reviewhistoldfront)|2016-08|2016年旧宅の淡い横張り、下屋の破風、茶系の風除室、上階窓と手前の白い波板車庫。|

019・050・068・079・098・131は旧外観。079は[2022年の工事](https://www.google.com/maps/@?api=1&map_action=pano&pano=v-xVPY4fl7y8rwagNqzWpw&heading=181&pitch=7&fov=75)を挟んだ2024年の黒い建物と区別。補正前の[068](../district/facade-review/before/068-prior.glb)と[079](../district/facade-review/before/079-prior.glb)および両棟の旧記録を保存。012は過去画像で現況側の張り出しを補足。

今回の通常版は15パノラマ・18方向で変更前、初回試写、再試写、最終の順に撮影。軒、後退壁の窓、段床、低塀と格子を2回に分けて修正。7棟の個別HTMLで19視点と外観版GLBのIDを確認。住宅・キュー・ライブラリ検証は異常0。比較ビューアには自作画像と実景リンクのみ。視点差と遮蔽が残り、実寸や背面は未確認。再開台帳の groundHistory 最終項目 sv-historical-ac257c31bf を参照。

次回　道路35 家屋097。既存の2方向はぼかしで判別不可。別の利用可能な提供写真がある場合のみ照合。次に道路17 家屋131西面と道路11 家屋019上階の独立対応点・寸法を確認。

## 2026-12-30　家屋109と独立車庫

道路10の109は北・西の2方向を再照合。風除室・タイル階段・外壁・側窓・前庭を調整。車庫は27件中13件を補正し、通常版の干渉検査で0件。全外構の宅地検査は別件108件が残る。更新14棟の個別ページ・GLB・サムネイルと通常版を確認。実測合格数と道路35の再開位置は維持。[比較と検査結果](../district/house-109/README.md)
