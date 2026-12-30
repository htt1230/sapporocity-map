# 住宅ライブラリ

[一覧](../samples/housing/index.html) · [家屋001](../samples/housing/001.html) · [資料の取り込み](HOUSING_PIPELINE.md) · [不足資料](../data/areas/takuhoku-7-2/housing-needed.md)

## 閲覧

リポジトリのルートで `python -m http.server 8000 --bind 127.0.0.1` を起動し、[一覧](http://127.0.0.1:8000/samples/housing/) を開く。全体マップの「住宅街」で表示される棟数のリンクからも移動できる。GitHub Pages では静的ファイルだけを配信する。

一覧は検索・絞り込み用の軽量な台帳と遅延読込の PNG を使う。番号、PLATEAU ID、BldA の fid と gml:id を検索できる。色は記録値の RGB。外観未確認の灰色や航空写真の屋根参考色を外壁色の根拠にしない。

個別ページは共通の viewer.js で1棟を生成する。ドラッグで回転、ホイールかボタンで拡縮する。立体・正面・左右の側面・背面・俯瞰、ワイヤーフレーム、日付・日本時間・天候を切り替えられる。「マテリアルと元の立体形状」で粗さ・金属度と PLATEAU の輪郭を確認できる。正面は調査面または道路側の便宜的な方向。外周の中心は敷地や玄関の位置を示さない。

「写真比較」から利用可能な実写を選ぶ。元写真をブラウザ内で表示し、送信・公開・永続コピーしない。資料が対応付いている面は「撮影視点へ」で撮影方位と調整済み画角を呼び出せる。ストリートビューは元サービスの参照リンクを保持する。画像を並べたことだけで検証済みにしない。登録・比較の手順は [画像処理](HOUSING_PIPELINE.md) に従う。

## 保存形式

|場所|内容|
|---|---|
| `samples/housing/registry.json` | 地区IDと PLATEAU ID の組を固定番号に対応付ける。初回だけ調整5棟を001〜005、残りを外形データ順に採番。追加は末尾。並べ替えで変更しない |
| `samples/housing/catalog.json` | 一覧用の番号、主要ID、階数、高さ、屋根・外壁、反映面数、確認状態 |
| `samples/housing/data/NNN.json` | 棟別の生成入力・根拠・比較と確認結果。profile は地理属性、footprint は BldA、shape は補正後の輪郭、survey は反映可能な調査、archive は採用していない旧補正、wallData と check は壁面ごとの出典・進捗。位置は location.lat と lon、寸法は m |
| `samples/housing/NNN.html` | 自動生成する薄い入口。番号から共通ビューアが1棟分の JSON を読む |
| `samples/housing/thumb/NNN.png` | Three.js で生成した480×320の見本。実写とは区別する |
| `samples/housing/glb/NNN.glb` | 単体の静的 glTF 2.0。Y 上向き、単位 m。頂点色、対応する材質の PBR テクスチャ、識別子、確認状態を含む |
| `data/areas/<地区>/housing-gsi.json` | BldA 原本のファイル名、fid、gml:id、外周の照合誤差 |
| `data/areas/<地区>/housing-lod1.json` | 既存 CityGML から抽出した対象棟だけの LOD1 面列。X・Z はマップ座標、Y は原本の標高 |
| `survey/derived/<地区>/library/` | 非公開の再開用チェックポイント。原本・画像・候補は従来の非公開管理を続ける |

生成物は直接編集しない。全体マップと単体表示の両方で mergeReviewed、resolveSurvey、residences を使用する。単体の基準面は Y=0、建物外周の外接矩形中心を水平原点にする。地下側の基礎は残し、建物寸法を伸縮しない。マップは街区補間の高さへ配置する。GLB には観察用の無限平面、太陽、天候、夜間発光など実行時のシェーダーは含めない。

## 再生成

Node.js 24、Playwright と Chrome を使用する。既存 Playwright がプロジェクト外なら PLAYWRIGHT_PATH にパッケージの絶対パスを指定する。既存地区は保管済みの ID と立体形状を再利用する。素材更新のない定期生成は最初の Node コマンドから実行できる。

```powershell
python scripts/survey/pipeline.py --all
node scripts/library/build.mjs
node scripts/validate/library.mjs
node scripts/validate/library-browser.mjs
```

- 初回は台帳、個別 JSON、HTML、GLB と PNG を作る。2回目以降は入力と生成コードのハッシュで判別し、中断後も同じコマンドを使う。GLB とサムネイルを別々に記録する。出力欠損は再生成し、全件強制作成は `--force` の場合だけ行う。未確認の住宅を一律に詳細化しない。
- 新地区では既存と同形式の地理データと調査正本を先に用意する。BldA 原本の追加時のみ `python scripts/library/source_ids.py --area <地区> <メッシュ番号>`、CityGML からの初回抽出時のみ `python scripts/library/solids.py --area <地区> <取得済みGMLのフォルダ>` を実行する。拓北のメッシュ番号は 644153。BldA は外周の Hausdorff 距離2cm以内かつ面積差0.2m²以下で一意なものを採用する。原本が変わった場合は旧IDの対応を確認する。地区の地図座標系と調査資料への参照を設定し、`node scripts/library/build.mjs --area <地区>` を使う。
- 部品や外観設定の別地区での試用は可能。実在棟の判定と資料は流用しない。住宅別の JavaScript を増やさず、共通部品と壁面ローカル座標を使用する。

## 拓北の検査記録

初回の132棟分の国土地理院IDと PLATEAU ID、外形、高さ、階数、既存屋根参考色、LOD1、647壁面を対応付けた。元の BldA と LOD1 水平投影の交差面積 / 合併面積は全棟で85%以上。元の LOD1 高低差とマップの高さ設定には約0.14〜3.70mの差があった。既存の measuredHeight と手動補正を優先し、差は棟別に記録した。両者の差は現地との誤差を示さない。

原本照合後は133棟651壁面。5棟で8面に外観記録を反映し、128棟は未確認の簡易形状。棟全体の比較検証済みは0棟。133棟の形状ファイルを読み込めても、未確認の窓や玄関の位置は判定できない。Node で全件の外周・高さ・開口・識別子・生成物・GLB の幾何を確認し、Chrome で一覧、代表棟の操作、スマートフォン表示、全 GLB の画像を含む読み込みを試験する。検査出力は集計に限る。

差分生成には `node scripts/library/build.mjs --house 002` のように固定番号かPLATEAU IDを指定する。既存の棟は再採番しない。家屋133は原本XMLの外周を housing.json の supplement に保持する。リリース内の配列番号との衝突を防ぐため xml- と fid を連結したキーを使う。追加時には `node scripts/validate/housing.mjs --write`、`python scripts/survey/pipeline.py --id 建物ID`、差分生成、再照合、再開台帳の順で更新する。単体と全体の外形、GLBのID、画像、6方向と比較入力は library.mjs と library-browser.mjs で検査する。

[一覧の描画例](district/library-list.jpg) ／ [家屋001の描画例](district/library-detail.jpg)
