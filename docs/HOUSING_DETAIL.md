# 拓北7条2丁目の住宅調査と生成

[5棟・6方向を元写真と比較](district/housing-pilot.html) ／ [住宅街を歩く](../index.html#housing) ／ [調査台帳](../survey/sapporo/kita-ku/takuhoku/takuhoku-7-2-housing.json)

[全棟の検査結果と描画例](district/housing-check.md) を記録した。現在の運用は [画像解析・生成と接地](HOUSING_PIPELINE.md) を参照。全棟の状態と撮影方向は [不足資料](../data/areas/takuhoku-7-2/housing-needed.md) に出力する。追加住宅は同じ処理を使用し、歩道敷地側から補間した高さへ建物・外構を配置する。

[屋根の修正前後・未照合壁面の撮影計画](district/housing-roofs/index.html) ／ [資料の範囲と再開手順](../survey/sapporo/kita-ku/takuhoku/takuhoku-7-2-roof-review.md)。航空写真で確認した屋根の参考色と、地上からの壁面照合を分けて集計する。

## 住宅モデルの保存と再利用

[家屋001〜133の一覧](../samples/housing/index.html) ／ [ライブラリの形式と検証](HOUSING_LIBRARY.md)

棟ごとの永続データを samples/housing/data に保存する。registry.json で番号を維持し、既存の手動正本と承認済みの補正に基づいて単体とマップの両方を生成する。GLB と PNG は共通の model.js から作成する。単体の原点は外周中心・Y=0。マップへの設置は住宅生成時に街区の地面へ合わせる。部品を再利用しても実在性の確認は棟単位で行う。

調査後は node scripts/library/build.mjs、node scripts/validate/library.mjs、node scripts/validate/library-browser.mjs の順に実行する。個別HTMLには番号と共通ビューアへの参照だけを出力する。現地資料と比較し、棟全体の検証と一部反映を分ける。

## 初回の比較記録

2026年12月27日。対象は札幌市北区拓北7条2丁目の住宅128棟と共同住宅4棟。試験対象5棟だけに記録のある外観を適用した。ほかの127棟は灰色の簡易形状で表示する。全棟の外観を自動生成した旧版は[過去の記録](HOUSING_LEGACY.md)に分離した。

## 今回確認できた範囲

|確認状態|建物|壁面|
|---|---:|---:|
|未調査|122|625|
|資料取得済み|5|0|
|外観解析済み|0|0|
|個別モデリング済み|5|6|
|比較検証済み|0|2|
|資料不足|0|14|

建物数と壁面数はそれぞれ排他的な集計。旧補正が残る試験外の5棟は資料取得済みに留めた。試験5棟の22面中8面に記録を適用し、7面に31か所の窓・開口を描いた。残る1面は風除室が見える範囲のみ。木柵や庇の陰、背面には未確認の部分がある。描画していない窓や扉について現地での不在を意味しない。

|対象・照合先|配置した窓|主な結果と留保|
|---|---:|---|
|[濃色の角地住宅](district/housing-pilot.html#south)・[西面](district/housing-pilot.html#corner)|6|南の縦窓・上階の大小窓と西面の縦窓を分離。旧平屋と現況の対応、壁の後退量は暫定。|
|[ベージュの家](district/housing-pilot.html#bay)|7|出窓2か所と壁面段差を確認。[側面ガラスと上下板を斜めに修正](district/plateau/index.html)。開き量は推定。|
|[灰色の壁](district/housing-pilot.html#plaster)|3|W1 は下段2窓・上段左1窓の位置関係と枠の色を照合。車庫の所有関係、電柱との距離は判定外。|
|[バルコニーの家](district/housing-pilot.html#porch)|10|玄関の左2・右1、上段7開口。手すり裏の開口下端・扉の区別は保留。|
|[折れ屋根の家](district/housing-pilot.html#fold)|5|W1 は下段3・上段2、配管・メーターとの位置関係を照合。屋根の勾配、風除室の奥は未確定。|

4地点で2024年6月のストリートビューを目視し、撮影位置・方位・仰角をモデルへ適用。写真の画角パラメータと Three.js の縦画角には差があるため、モデルの縦画角と視点高は画面の見え方から調整した。モデル画像は1180×576。写真は元サイトで開く。調査台帳には画像を転載せず参照先と所見を残す。

**判定の単位**　比較検証済みの2面は、写真から読み取れる開口数・上下左右・主要部材に限定した目視判定。外壁色は照明を含む見かけの色で、色番・材種や寸法を測量したものではない。残る6面にも照合記録があるが遮蔽や資料との対応に課題がある。建物全体は全壁面と屋根・玄関・外構に未解決の差がなく、根拠が記録されるまで比較検証済みにしない。

## 家屋001・002の観察記録と描画の再照合（2026-12-29）

12月27日の[地区調査](../survey/sapporo/kita-ku/takuhoku/takuhoku-7-2-housing.json)には7地点9方向の記録がある。南側の初回方位9.14°と、個別比較用 south 14°・bay 53°は同じ地点。西側の corner は別地点。12月26日深夜から27日未明の操作記録では、通常表示Chromeで撮影日を待ち、必要に応じてクリックし、JPEGを視覚入力に渡していた。今回は既存の南側視点を通常表示で開けたが、直接の画面共有がなく、以前の確認条件に従いGoogle画面のJPEG化は行っていない。新規の実景観察は0件。

一時フォルダの review-south.jpg、review-corner.jpg、review-bay.jpg は docs/district の同名ファイルとSHA-256が一致するモデル画像。takuhoku-view-test の quad 付き出力も住宅レンダリング用の形式で、実写の根拠には含めない。housing-observations.json は旧記録。現行の housing-survey.json の面別記録を維持する。

|家屋|既存の記録|今回の形状修正|未確認|
|---|---|---|---|
|001|南面3開口・西面3開口、木柵とカーポート、軒天、室外機|横板柵の角の重複支柱と梁の二重生成を解消。軒天端部、基礎換気口、室外機の支持と配管を接続|旧平屋との対応、玄関、背面、柵の陰|
|002|旧記録の南面4開口を復活させず、後続の南面5・西面2を維持。出窓2か所と段差|隣り合う張り出しの差だけ側壁を生成。基礎と見切りを回し、軒の帯と横桟を段差で接続|植栽の陰、玄関、右奥の後退量、背面|

接合部の細部寸法はモデル上の仮寸法。新規の実測・実景比較合格に加算しない。比較画像はローカルの `survey/derived/takuhoku-7-2/pair-recheck/{before,trial,after}/` に保管。south・corner・bay のカメラ条件を固定したモデル同士の比較。既存GLBを保持し、`samples/housing/facade-revisions.json` の建物IDに対応する別名GLBを個別ページで優先する。更新コマンドは `node scripts/library/build.mjs --house 001,002`。通常版と個別画面は同じ住宅生成器を使う。

## 住宅再現の続き（2026-12-29）

[再開台帳](../data/areas/takuhoku-7-2/housing-resume.json)の groundHistory 末尾と[複数棟の撮影候補](../data/areas/takuhoku-7-2/housing-visual-queue.json)を確認する。写真の受け入れ先は `survey/inbox/takuhoku-7-2/`。直下に置かれた素材も事前に確認する。

1. 撮影位置、壁面の外向き、画角、壁の左・中央・右への見通しを既存の建物外形で計算する。住宅別の houses と道路順の schedule を使う。最初は道路25・26にまたがる家屋001と002の南面 W0。幅0.8 m未満の短辺は全景の目印から除き、元の壁面台帳に残す。needsLocation は位置の追加確認が必要。候補を実写確認済みにしない。
2. 12月27日の画像受け渡し手順のうち、Playwrightで画面を描画して画像を視覚入力に渡す工程をローカルの通常版で確認した。下記の queue モードはブラウザの外部通信を遮断し、`survey/derived/takuhoku-7-2/visual-check/` に JPEG とカメラ情報を出力する。画像を画像表示ツールで直接開き、左右の並び、窓、玄関、遮蔽物を読む。south は既存の垂直画角76°、1180×576で水平約116°。002-W0 は歩道上の候補で水平100°、仮の視点高1.6 m、仰角7°。001の縦窓、002の出窓を確認できたのはモデル画像。ストリートビューの実景照合は未了。
3. 実写が入ったら[既存の取り込み手順](HOUSING_PIPELINE.md)で動画フレームの重複とぶれを除外し、1枚に写る複数棟を assignments.json の同一キーに登録する。実写の撮影位置・画角・隣接関係に合わせ直し、遮蔽部は未確認のままにする。確認できた面だけ差分反映し、実写比較・個別HTML・GLB・通常版を別々に検査して進捗を保存する。

```powershell
python scripts/survey/housing_visual_queue.py takuhoku-7-2
node scripts/validate/facade-live.mjs queue 002-W0 south bay corner plaster porch fold
node scripts/validate/housing-queue.mjs
```

## ストリートビューの表示診断（2026-12-29）

[診断スクリプト](../scripts/validate/housing-street-view.mjs) ／ [計測記録](../survey/sapporo/kita-ku/takuhoku/takuhoku-7-2-viewer-diagnostic-20261229.json)

- 家屋001の南面を既知の基準とする。8d5d7af の住宅調査JSONと現行の views は一致。初期台帳の7地点9方向・10棟の所見と、後の個別5棟・4地点6方向の壁面資料は別段階。scripts/validate/housing-browser.cjs の headless 設定はローカルのモデル検査用。
- 12月26日深夜から27日未明の住宅調査の実行記録には、Playwright から通常表示の専用Chromeを起動し、必要時にクリックして撮影日を待ち、画面を目視した手順がある。過去には画面をJPEGとして出力するコマンドもあった。今回の診断は送受信の成否と描画統計だけを扱い、画像は出力しない。
- Chrome 159.0.8154.113、Playwright 1.67.0-alpha-2026-12-17。通常表示と非表示で同じ家屋001・同じリクエスト画角105°・同じ1180×676・同じウィンドウ引数を比較。非表示では画像が403、座標0,0。通常表示では画像7応答、札幌市、撮影年月2024年6月と正しい座標。サービス側の拒否理由の詳細は不明。通常表示でもページ初期化に計測処理を差し込んだ試行では1画像のまま座標0,0だった。初期化前の計測を避ける。
- 地図は channel chrome、headless false、ja-JP、1180×676、引数 --window-size=1080,780 で起動。前面に出して撮影日を16秒待つ。表示がなければ地図キャンバスを1回クリックし最大55秒待機。7.5秒後に再検査。撮影日、画像の正常応答、表示中のキャンバス、参照地点と方位を確認。403や画像なしは保留。画角はURLの要求値と確定後の値を分けて見る。
- 通常の目視モードではブラウザを閉じるまで待機する。診断専用の --gpu は読込後にドラッグとズームを行うため、操作後の視点を比較用に使わない。テクスチャ付き描画命令は技術的な指標。実際に何が見えたかや、対象棟の識別までは保証しない。

```powershell
node scripts/validate/housing-street-view.mjs
node scripts/validate/housing-street-view.mjs --route=25
node scripts/validate/housing-street-view.mjs --house=001 --gpu
node scripts/validate/housing-street-view.mjs --house=001
node scripts/validate/housing-street-view.mjs --house=124 --wall=W1
```

Playwright の参照先は既存の PLAYWRIGHT_PATH またはローカルの playwright。住宅番号は3桁。番号指定なしでは通信しない。既存の housing-shots.json と再開台帳のリリース・道路・建物IDを照合する。5棟は個別調査の主視点、71棟は既存の撮影候補、57棟は道路両端を結ぶ線に建物中心を投影した検索開始点のみ。検索開始点は公道・歩道上の実測位置を保証しない。実パノラマ位置とのずれ、隣家、遮蔽を確認する。

readyForVisualReview は目視開始の目安。目視した人または画面を実際に見たAIが、家屋001では南側の濃色住宅と右隣の出窓のあるベージュ住宅の並びを既存記録と照合する。確認者・日付・壁面ID・撮影年月・同定できた特徴と差異を別途記録するまで houseConfirmed は false。URL、HTTP、画像数、描画命令数だけで台帳を昇格させない。地上実景の調査・モデル反映・比較合格はそれぞれ別に集計する。

## データと生成の境界

- [housing.json](../data/areas/takuhoku-7-2/housing.json) の建物IDをキーに、国土地理院 BldA 外周、PLATEAU 札幌市2020年度の用途・階数・高さ、既存の地理院写真の屋根参考色を再利用する。[地理データの照合方法](DISTRICT.md#拓北7条2丁目の住宅街)を参照。建物番号は地区リリース内の参照用に限る。
- [housing-survey.json](../data/areas/takuhoku-7-2/housing-survey.json) が手動確認の正本。views は閲覧したパノラマ、緯度・経度、方位、撮影年月、画角、所見と比較画像。buildings は建物IDごとの対応根拠、確認内容、未確認事項、部材、外構、壁面を持つ。現地と旧外周が異なる場合は元データを変更せず profile.offsets に頂点ごとの暫定移動量を m で記録する。
- 壁面IDは建物内の W0 などで固定。edge は地区ローカル XZ 平面で反時計回りに揃えた始終点。窓は始点からの壁長比、中心高、幅、高さ、縦桟数、張出量、枠色の順。比率以外の寸法は m。壁外側から正対すると画面の左が比率の大きい側になる。窓数が同じでも左右の取り違えを検査する。
- profile は階数・高さの例外、仕上げ、屋根形状、色、基礎高。屋根材未確認時の板金調や反対側まで連続する外壁仕上げは仮の表現。陸屋根の指定は外から見える輪郭の近似。bays で壁の区間ごとの張り出し、porch と vestibule で玄関・風除室の中心の壁長比を指定する。site は出典のある塀・車庫・舗装・植栽を地区ローカル座標で記録。空欄は未確認。
- [壁面の対応処理](../src/generators/housing-survey.js) は建物ID、両端の一致と方向を検査する。始点変更は再対応し、辺の分割や位置変更で対応できなければ簡易表示に戻して報告する。2 mm の照合許容値は再生成時の丸め用で、現地精度の主張には使わない。
- [住宅生成](../src/generators/housing.js) は壁面の記録だけから開口を描き、未確認面は無開口の仮壁にする。既存の建具、マテリアル、シェーダー、衝突判定、架線と道路設備を再利用する。部材の微細な質感や夕方の窓の発光は演出で、調査の証拠には含めない。
- 旧 housing-observations.json、frontages.json、residential-sites.json は過去の資料として保持。現行の外観に自動合成しない。住宅街の電柱・架線は既設の位置を引き継いだ。旧版の外構候補を一括生成する residential-sites.py は住宅調査の更新には実行しない。

## 再生成と検査

1. [進捗台帳](../data/areas/takuhoku-7-2/housing-progress.json) と調査台帳を確認し、既存資料で足りない壁面だけを調べる。試験5棟を回帰検査してから全棟を差分処理し、確認対象は区画・壁面ごとに絞る。
2. 手動確認の正本を更新する。未調査から資料取得、解析、個別生成、比較検証へ進め、遮蔽・年代差等で判定できないところは資料不足か暫定とする。地理データの変更時だけ住宅を再照合する。進捗台帳は生成物なので直接編集しない。
3. 下記をリポジトリ直下で実行する。Node.js、Chrome、Playwright、Python、NumPy と Shapely 2.1 以降を使用する。Playwright の場所は PLAYWRIGHT_PATH、モデル画像の出力先は SHOTS で指定できる。指定がなければ一時ディレクトリを使う。

```powershell
$area = "data/areas/takuhoku-7-2"
$mask = Join-Path $env:TEMP "pilot-ground.json"
node scripts/generate/residential-ground.mjs $area $mask
python scripts/validate/housing-frontages.py $area $mask
node scripts/validate/housing.mjs --write
node scripts/validate/housing.mjs
node scripts/validate/housing-browser.cjs
```

4. 初期の5棟・31開口を回帰検査に残す。検査は向きの保持、外周変更時の保留、窓の個別指定との一致、メッシュ、50 m歩行、衝突、外構の平面干渉、Chrome の6方向、日没と表示切替を対象とする。生成検査だけでは比較検証済みにしない。実際に写真を開き、該当面、差異、判定理由を記録し、比較ページとモデル画像を同時に更新する。

## 屋根の推定表示

[推定の範囲と比較・再検査手順](district/roof-pilot/README.md)を参照。原版GLBと推定版を分離し、航空写真の明暗から試した形状を地上外観の確認件数に加えない。

### 2026-12-29　住宅の道路側の再照合

[更新記録](tasks/TAKUHOKU_PROGRESS.md)と housing-resume.json の groundHistory 最新項目で道路順と保留棟を引き継ぐ。今回の対象8棟は [外観比較](district/facade-review/index.html#reviewbusfront) に修正前後10組を保存。両モデルは同じ視点で撮影し、実写は掲載元にリンクした。原版と外観版の区別は samples/housing/facade-revisions.json で維持する。

- 住居表示点は道路沿いの照合に用いる。停留所だけで建物を確定せず、両隣、車庫の空き、外周の折れと築年を照合。壁の向きと窓端を検査し、遮蔽された開口、桟の奥や廊下の暗部は窓数に加算しない。掲載写真の現存時点・階数・位置に疑義があれば暫定。
- housing-survey.json の各壁面に見える範囲の upperCladding、guards、fittings、gallery、openEaves、ridgeDish と fieldNote を保持。高さ・向き・部材間隔は推定。木製車庫の側面筋交いは ports の第7要素に側と柱列の上下の接続先を記録。施工例で見えない奥の構成は未検証。個別指定のない住戸には追加しない。
- 画面を開いた件数、旧所見との照合、実写とモデルの目視比較、全体の検証合格を分ける。今回の撮影点は推定。UV・GLB・壁面検査の成功を実写合格に含めない。

### 公園などから見える側背面の扱い（2026-12-29）

[比較画像](district/facade-review/index.html#reviewparkroof)と[再開記録](tasks/TAKUHOKU_PROGRESS.md)を参照。公園背景は道路側の確認と区別する。周囲の道路の向き、塀、外周順を照合し、住宅台帳にない物置なども含め、同じリリースのFGD外周に対する平面視線を確認する。交差は高さ方向の遮蔽を証明しない。写真で見える上部の暫定対応から下階・玄関の位置を決めない。外周101の窓を045へ、151の開口を091へ転記しない。

- 個別指定に限り四辺の寄棟 hip（hipInset と peak）、断面の壁仕上げ cladStep、切妻軒の seamPitch と ridgeFlue、壁別 oilTanks（壁上比率・離れ・幅・奥行・下端高・高さ、比率以外はm）を共通生成で利用。写真からの形状解釈と寸法は暫定。未指定の住宅には追加しない。
- 既存の比較画面に parkroof・parkwall・parkroad の3組を追加。実写は掲載元を開く。比較画像は自作モデルの変更前後。カメラの一致検査は自作モデル間に限定し、実写の独立検証点が揃うまで合格へ移さない。

### 2026-12-29　道路側の実景比較と外観差分

[通常版の比較](district/facade-review/index.html#reviewlanetwin) と [棟別進捗](tasks/TAKUHOKU_PROGRESS.md) を参照。本件の許諾申告の範囲で、Node.js 版 Playwright と通常表示の Chrome を使用。表示したパノラマの JPEG をメモリ上で目視し、道路の向きと外周順、隣棟を確認。Googleの画像は保存せず housing-survey.json の views に出典、日時、方位、壁別の観察と留保を対応付けた。過去の資料を混ぜて合格を増やさない。

- 壁座標は referenceRing の辺の始点からの比率。highPorch は中心比、高さ、幅、出、開放式の指定。glassEntry は中心比、出、幅、高さ。単位は比率以外 m。個別に確認した面だけに適用する。切妻は standingSeams と側面の seamPitch を併用。棟と軒の対応を保ち、片流れや別の壁に複製しない。
- 家屋095の上下色は段差上部まで接続。070の出窓は三角庇と斜めの側面を付けた。020・101の撮影時に緯度の一部まで画面サイズ置換に巻き込まれたため、カメラ設定の挿入前に寸法だけを変更して再撮影。全視点で local([経度,緯度]) とカメラ原点の一致を検査。
- 撮影は通常版で各方向を変更前・初回・修正後に記録。モデルは垂直画角90度、視点高2.52 mを暫定使用。実景のカメラとは完全一致を保証できない。開口寸法・奥行、陰の玄関や背面、旧外周との不一致は残し、壁単位の独立照合前は検証合格にしない。原版GLBは保持し facade-revisions.json で外観版を指定する。

道路10の実景照合も同じ手順を使用。[前後の比較](district/facade-review/index.html#reviewroadaee) の実景リンクは撮影当時のパノラマと方位を指定。窓が看板や植栽で隠れる場合は未確定のままにする。

道路13〜15の実景照合も同じ手順を使用。[前後の比較](district/facade-review/index.html#reviewtwostep) の実景リンクは撮影当時のパノラマと方位を指定。窓が看板や植栽で隠れる場合は未確定のままにする。

道路17〜20の実景照合も同じ手順を使用。[前後の比較](district/facade-review/index.html#reviewmidgray) の実景リンクは撮影当時のパノラマと方位を指定。窓が看板や植栽で隠れる場合は未確定のままにする。

道路21の実景照合も同じ手順を使用。[前後の比較](district/facade-review/index.html#reviewlaneroofred) の実景リンクは撮影当時のパノラマと方位を指定。窓が看板や植栽で隠れる場合は未確定のままにする。

道路22の実景照合も同じ手順を使用。[前後の比較](district/facade-review/index.html#reviewnorthgable) の実景リンクは撮影当時のパノラマと方位を指定。窓が看板や植栽で隠れる場合は未確定のままにする。

道路25・27と道路22東端の実景照合も同じ手順を使用。[前後の比較](district/facade-review/index.html#reviewcrossmint) の実景リンクは撮影当時のパノラマと方位を指定。窓が看板や植栽で隠れる場合は未確定のままにする。

道路28・32・36の実景照合も同じ手順を使用。[前後の比較](district/facade-review/index.html#reviewebrick) の実景リンクは撮影当時のパノラマと方位を指定。窓が看板や植栽で隠れる場合は未確定のままにする。

道路30の実景照合も同じ手順を使用。[前後の比較](district/facade-review/index.html#reviewsttree) の実景リンクは撮影当時のパノラマと方位を指定。窓が看板や植栽で隠れる場合は未確定のままにする。

道路34・38と西側の残り、旧資料の再照合の実景照合も同じ手順を使用。[前後の比較](district/facade-review/index.html#reviewlbox) の実景リンクは撮影当時のパノラマと方位を指定。窓が看板や植栽で隠れる場合は未確定のままにする。

既存外観の別方向と道路29の実景照合も同じ手順を使用。[前後の比較](district/facade-review/index.html#reviewrnfront) の実景リンクは撮影当時のパノラマと方位を指定。窓が看板や植栽で隠れる場合は未確定のままにする。

### 実景照合の再開と住宅別の追加部品

[進捗の末尾](tasks/TAKUHOKU_PROGRESS.md) と housing-resume.json の groundHistory 末尾の sessionSummary.models を家屋番号で照合する。各 batch は housing-survey.json の views と壁面の source に対応。追加調査で従来と異なる場合は photoReview.prior に旧所見を残す。時点の異なる資料、同一敷地の新旧棟、不可視の壁は同一視しない。実景比較と検証合格は別集計。Google の画像は保存せず、通常表示 Chrome で同一画角の複数棟を目視し自作画像のみを比較ビューアに保存した。

- [043の妻窓](district/facade-review/index.html#reviewraed) は gableLights に中心比・下端高・片側幅・高さ・中央間隔を指定。transoms は中心比、高さ、幅、窓高さ、段数。glassEntry の5番目はガラス分割数で省略時2。garage.height は開放車庫の天井の高さで、他面の基礎高は維持。stripes の4番目は張り分け上端。寸法はメートル。
- [040の車庫](district/facade-review/index.html#reviewlladder) は graphite の丸い肩、[082の塀](district/facade-review/index.html#reviewlwall) は pierced の透かし。地物との対応を確認した面にだけ指定する。下屋の高さと上階の窓の接合は壁長チェックだけでは判定できない。045の初回試写では段の外に窓が出たため、下屋の範囲と窓位置を修正し [東面](district/facade-review/index.html#reviewraef) から再描画して確認。下屋の奥行は暫定。

## 2026-12-29　建替えと後退壁のある住宅

既存外周と現況の張出しが合わない場合、許諾内で通常表示の「他の日付を見る」を使用し、隣家の順、車庫や玄関、撮影年月を複数方向で照合する。ぼかしで判別できない外観は保留。撮影年は views の captureDate と photoReview.epochs に残す。historical が true の場合は旧建物であり、現況再現に算入しない。既存補正の prior と旧GLBを保管する。[今回の棟別記録](tasks/TAKUHOKU_PROGRESS.md) と housing-resume.json の groundHistory 末尾を参照。

- [019](district/facade-review/index.html#reviewhistredside) のような後退壁では windows の第6要素を壁面からの符号付き距離で指定する。負値で出窓は生成しない。section の立上りとガラスの前後を斜めから試写する。fascias は中心比、高さ、幅、成、背面の出、奥行、色。trellis は低い塀と組み合わせる木格子。
- [098](district/facade-review/index.html#reviewhiststack) の landings は中心比、幅、奥行、総高さ、段数。porchPosts は中心比、出、高さ、幅、色。flues は中心比、出、下端、上端、幅、奥行、色。fuelTank は中心比、出、幅、高さ、色。ivory は丸肩の明色シャッター車庫。各寸法はメートルで、今回の数値は目視推定。
- [079](district/facade-review/index.html#reviewhistoldfront) のように年代が異なる場合、同一カメラでの自作画像の前後比較と旧時点の実写との比較を分ける。実写位置の誤差、死角、実測値の不足を残したまま検証合格にしない。

### 風除室と独立車庫の検証

[家屋109の比較](district/house-109/README.md)を参照。下階だけの風除室は壁面の entryTower に幅、奥行、高さ、上部の色帯、引戸・欄間と階段の寸法を記録する。外周全高の bays と重ねない。半透明の戸はGLBでも BLEND を保持する。

敷地データの変更時は既存の housing-frontages.py に加え、リポジトリ直下で node scripts/validate/garage-clearance.mjs を実行する。通常版の車道・歩道・縁石の三角形と、歩行衝突用の住宅・外構の輪郭に対して、独立車庫全体を屋根・前枠まで含めて検査する。異常時は python scripts/survey/garage_fit.py survey/derived/takuhoku-7-2/garages/mesh.json --propose で同じフォルダの proposals.json に候補だけを出す。5cm刻みの移動・短縮を比較し、設置角と幅を保持する。実景と突き合わせてから未測量値だけに適用し、元値を garageFit.prior に残して再検査する。実測済みの値を自動変更しない。
