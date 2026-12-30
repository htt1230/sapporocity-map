# 住宅画像の差分処理と街区の接地

[検査結果と描画例](district/housing-check.md) ／ [住宅調査と生成](HOUSING_DETAIL.md) ／ [不足資料の一覧](../data/areas/takuhoku-7-2/housing-needed.md) ／ [処理台帳](../data/areas/takuhoku-7-2/housing-work.json)

## 一括処理

リポジトリ直下で Python 3.11 以上、Node.js の既存環境を使う。比較レンダー時は Chrome と Playwright も必要。写真を外部へ送信しない。新しいモデルの配布や取得は行わない。

```powershell
python -m pip install -r scripts/survey/requirements.txt
python scripts/survey/pipeline.py --pilot
python scripts/validate/housing-media.py
node scripts/validate/housing.mjs
python scripts/survey/pipeline.py --all
python scripts/survey/pipeline.py --unresearched
python scripts/survey/pipeline.py --exceptions
python scripts/survey/pipeline.py --id bldg_af209944-3290-4c39-81a4-8968dd73697d --inspect
python scripts/survey/pipeline.py --all --render
node scripts/generate/residential-ground.mjs data/areas/takuhoku-7-2 --verify-heights
node scripts/validate/housing-browser.cjs
```

- 既定は拓北7条2丁目の全件。別地区は同じ形式の地理データ・調査台帳を準備し `--area 地区ID` を使う。道路のリリースを変更したら外周と参照IDを先に照合し、既存の生成手順で進捗を更新する。試験5棟は既存正本の先頭5件。モデル化を追加する前に小規模な試験と比較を行う。
- `--id` は複数回またはカンマ区切りで指定できる。未調査抽出は旧台帳に調査記録がなく、今回も未調査か資料不足の棟。例外は要修正だけ。通常は集計だけを出力する。詳細は単一棟の `--inspect`。同じコマンドで再開し、24棟ずつのメッシュ検査結果を棟ごとに保存する。`--force` は生成検査を再実行し、画像特徴のキャッシュは保持する。
- `survey/derived/<地区ID>/` はローカル専用。media は動画の時刻付きフレームと画質判定、intake.json は対象回の割当と除外理由、features は候補、records は建物ごとの地理情報・壁・参照元・比較結果、renders は比較画像と投影情報。素材内容、フレーム、四隅、現況寸法、抽出コードの変更で関係する特徴を再評価する。中断時は完了した記録を利用する。原本とレビュー記録は別途アクセスを制限して保管する。
- 公開側では housing.json と housing-progress.json が外形・高さ・階数・屋根参考色の基礎。housing-survey.json が手動正本。housing-approved.json は確認して採用した面だけ。housing-work.json は状態と不足方向、housing-needed.md は撮影リスト。IDで結合する。確認済みの面を再解析で上書きしない。再補正が必要な場合は正本で差分と資料を記録し、比較をやり直す。

## 取り込み・壁面対応

利用・処理・保存が許された写真や動画だけを `survey/inbox/<地区ID>/` に置く。Google ストリートビュー等は利用条件に従い、画像保存ができない場合は従来のURL・観察記録を使用する。元画像や個人情報を公開側へ加えない。inbox と derived は Git 追跡対象外。静的配布時も除外する。

- JPEG、PNG、WebP、TIFF と MP4、MOV、M4V、MKV、AVI に対応。動画は FFmpeg で既定0.75秒ごとに実PTSを残して抽出する。`--step` は秒単位。ブレ、露出、類似フレームを判定する。除外は原本の削除を伴わない。
- EXIF位置と真北方位から、45m以内でカメラ側を向く壁を候補として近さと方向差で並べる。磁北、動画全体の位置、遮蔽、隣家との対応は自動確定しない。位置不明なら既存外形と地図から手動で棟・壁を対応付ける。
- 同じフォルダの assignments.json は相対ファイル名ごとに配列を持つ。1枚の複数面や1面の複数方向も登録できる。frame は抽出後の0始まり、静止画は0。quad は向き補正後の画素で外から見た左上、右上、右下、左下。地面から rise m までの壁面全体を指す。建物高さを壁高とみなせない場合は実際の対応高さを明記する。部分的に隠れた四隅を無理に推定しない。下記は書式例であり実測記録ではない。

```json
{
  "front.jpg": [{
    "id": "建物ID", "wall": "W0", "frame": 0,
    "quad": [[120,80],[920,100],[910,610],[110,630]], "rise": 5.8,
    "camera": {"coordinates":[43.1573,141.3792],"heading":14,"pitch":4,"eye":1.72,"modelFov":60}
  }]
}
```

カメラの配列は緯度・経度順。heading は真北から時計回り、pitch は上向き正、eye はシーン基準の視点標高m、modelFov は垂直画角の度数。カメラ情報が無い場合も指定面を解析できる。自動描画照合は必要なカメラ情報を揃えてから行う。

## 認識・採否・比較

1. OpenCV で壁を射影補正し、陰影や植生を除外した色、上下色差、線の方向、屋根傾斜の候補、暗い矩形、枠周辺色、外構の手掛かりを得る。屋根色は取得済みの標本を優先する。窓・玄関の local は有向辺の始点からの中心比率、基準面から中心までの高さm、幅m、高さm。外から見た左右を反転する。信頼度は判定の目安であり統計的な正解率ではない。光沢・影・遮蔽・材質・車庫とカーポート・外構境界の識別には限界がある。
2. 候補キーと objects の順番を個別記録で確認する。採用するときだけ同じ inbox の review.json を作る。下記の例は配列0・2を採用し、外壁色と手動補正した仕上げを反映する。確認済み壁への追記は手動正本で行う。曖昧な面は保留する。

```json
{"候補キー":{"confirmed":true,"objects":[0,2],"paint":true,"corrections":{"finish":"brick"}}}
```

3. 同じIDを再実行する。既存の住宅部材を共用し、corrections の windows、doors、paint、frame、finish、colors 等を優先する。colors は下から順に [下端m,上端m,色]。profile の屋根設定は新規棟で使用する。細かな外構、複雑な屋根や別形状は既存の site と profile を資料に基づき正本へ記録する。暫定壁は無開口とし、外観不明の棟は灰色を維持する。
4. `--render` では index.html と同じシーン・実際の接地高さを利用し、カメラからモデルの壁四隅を投影する。元写真と描画を同じ縮尺に補正して開口数、中心差（0.24m）、寸法差（0.25m）、色・色分け、輪郭の差などを判定する。屋根・外構・背面・遮蔽部は全景を目視照合する。検出差のない画像も目視確認待ちに留める。同一条件の再比較はキャッシュする。誤認識は対象IDだけを見直し、資料が不十分なら追加撮影待ちにする。
5. 未調査、資料不足、外観解析済み、生成済み、比較検証済み、要修正を棟と壁で分ける。生成済みは一部の面のみでも該当する。全体の完了には正本上の全壁の照合記録と建物全体の比較完了が必要。暫定形状を棟全体の照合済み件数に含めない。

## 街区の地面

道路・縁石を確定した後、site-terrain.js が敷地側の歩道境界と側面上端を取得し、道路を固定境界として1m格子上で街区内の高さを補間する。歩道付近は辺上の高さへ接続する。任意の area.terrain.samples は [x,z,y] の既知点、patches は ring、y と任意の dx、dz を持つ段差・法面の指定。実測資料がない場合の地表勾配は補間値とする。

meadow.js は街区境界から道路、歩道、縁石、表示中の建物を除き、敷地仕上げを分割する。境界の分割点を共有し、上貼りの面を重ねない。site の entry、concrete、paving、parking、gravel、soil、garden、grass は [x,z,u,v] の矩形。未指定の地表は地区の航空写真に基づく地表色を優先し、地区資料がない場合は暫定草地を使う。歩行判定も同じ三角形上で補間する。住宅は外周の平均地表高へ平行移動し、地下側の基礎だけを伸ばす。樹木・外構は接地点をサンプルし、柱の下端を地形に合わせる。歩道の変更時には地形、住宅、外構、接地判定を再計算する。

## ライブラリへの反映

棟別の調査・補正結果と進捗を確定した後、[住宅ライブラリの再生成](HOUSING_LIBRARY.md#再生成)を行う。node scripts/library/build.mjs で固定番号の生成用 JSON と単体ページ、PNG、GLB を更新する。中断後は同じコマンドで再開する。地図の高さ設定を維持し、LOD1 の原形は比較用に残す。単体ビューアでの写真選択はローカル表示だけを行う。正式採用には従来の登録と照合を行う。

## 通り別の調査再開

`python scripts/survey/housing_resume.py` で [housing-resume.json](../data/areas/takuhoku-7-2/housing-resume.json) を更新する。棟別にライブラリの有無、個別外観、未照合の壁面、計測高とLOD1上下差を記録する。streetQueue は最寄り路線の測点と撮影方位候補。視認できることや撮影場所を保証しない。利用許諾、撮影年月、方位、建物と壁面の対応を確認し、同一資料の複数棟への紐付けを保存する。review の小規模建物10件は住宅用途コードだけでは独立住宅と断定できない。新しい資料のあるIDだけを既存パイプラインで処理し、比較前に自動承認しない。

### 航空写真に基づく地表・植生

[拓北7条2丁目の同一視点比較](district/land-cover/index.html) ／ [地理院地図・全国最新写真（シームレス）](https://maps.gsi.go.jp/#18/43.157863/141.378796/&base=seamlessphoto&ls=seamlessphoto&disp=1)。国土地理院の航空写真を加工。個々のタイルの撮影年月は未確認。住宅外観とは撮影時期が異なる場合がある。

- `python scripts/generate/land_cover.py data/areas/takuhoku-7-2 --cache <取得済みz18タイルのフォルダ>`。NumPy、OpenCV、Shapely、Pillowを使う。x-y.jpg の12枚を同じ地図座標から 0.4 m 格子に変換する。housing-roofs.json にハッシュがあるタイルは照合し、使用した全ハッシュを land-cover.json に記録。元写真は配布に含めない。
- 現行リリースの建物・車道・歩道・中央帯、暗部・高輝度・極端な色を除外し、121,796点の採用標本から地表色を作成した。局所平均と中央値で影や車両の影響を弱めた sRGB の ground-colour.png を敷地面だけに投影する。遮蔽や資料不足は近傍色から補間し、近傍にも標本がなければ灰褐色を使う。地色から舗装材や敷地用途を断定しない。個別指定の舗装・庭などが優先。資料がない地区やリリース不一致は従来の地表を維持する。
- `src/network.js` の cover で地区データを指定する。個別植栽と生垣、frontages.json の既存候補、緑域の局所的な広がりと明暗差による推定候補の順で優先する。clearPlanting は自動候補から除外。雑草は緑域内で地表をサンプルし、細かな株の分布と草丈は近似する。樹木の個体・樹種・高さや雑草の実数は未検証。庭木は gardens.js、雑草は24 m単位の InstancedMesh。通常版の住宅表示に連動する。
- `node scripts/validate/land-cover.mjs` で通常版の描画、接地、非表示から再表示した後の個数と重複を検査。既存住宅は `node scripts/validate/housing.mjs` で別に確認する。描画試験は地表色、草の密度、樹冠と道路境界を俯瞰・歩行の両方で比較する。
