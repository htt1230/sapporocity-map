# 拓北7条2丁目の屋根推定と現況記録　2026-12-29

[住宅別の調査記録](../../../survey/sapporo/kita-ku/takuhoku/takuhoku-7-2-ridges-20261229.json) ／ [再開台帳](../../../data/areas/takuhoku-7-2/housing-resume.json) ／ [個別表示例](../../../samples/housing/100.html)

## 比較

- [地理院写真・原版GLB・推定版GLBの順](gsi-before-after.jpg)。北が上。各辺17.428 m、正射投影。出典は[国土地理院 全国最新写真（シームレス）](https://maps.gsi.go.jp/development/ichiran.html#seamlessphoto)。既存の地理院タイル・基盤地図情報と[札幌市3D都市モデル 2020](https://www.geospatial.jp/ckan/dataset/plateau-01100-sapporo-shi-2020)を加工。撮影年月不明。撮影時刻や太陽角度が不明のため照明は比較用の固定値。
- [道路側の修正前と修正後](street-before-after.jpg)。左右とも通常の index.html を撮影。左は推定データだけを無効にして原形を再現。画角と視点は[カメラ記録](framed-after/shots.json)に保存。073は道路側候補、他は外周の正面辺から14 mの仮想視点。実写の撮影位置とは未照合。102は変更しない対照。背景には隣接する推定棟も写る。
- [色比較](colour.json)は屋根内部各100標本で棟付近を除く。写真と描画のRGB各成分の絶対差の平均が6棟平均で60.23から9.58へ変化した。入力写真を用いた色合わせであり、第三者資料による検証や勾配の実測には使えない。
- 試写後に軒の裏面と縁を分離し、継ぎ目を屋根の流れ方向へそろえた。金属屋根の材質と白色モデルの減光補正の重複を外した。原版GLB、登録済みの補正、外周、最高高さ、窓、壁面の確認状態は維持。個別画面では「元の形状に切り替え」で原版を確認できる。

## 推定の範囲

既存の屋根色保留29棟から、旧補正、標本不一致、非矩形等を除外。四辺形の2方向に内側5断面ずつを取り、2色に分けたときの残差と色差から方向を選ぶ。全断面の変化点が幅の40〜62%で、最大差8%以内、RGB距離55以上、残差中央値11以下のものを候補とした。画素ピッチは約44 cm。補間した標本は独立した測量点ではない。102も明暗はそろうが従来の標本と不一致のため据え置いた。

採用した6棟も陰影、塗り分け、影の可能性が残る。明るい側の参考色を両面に使い、切妻、棟位置、板金、破風厚13 cm、軒の出14 cmは仮説。立ち上がりは幅の22%、高さの24%、計測高とLOD1上下差の差のうち最小値で制限した仮寸法。LOD1の上面は実測軒高を意味しない。壁面は未確認のまま。新しい個別モデル・屋根色確認・形状補正と競合すれば推定を使わない。

## 地上資料

Googleマップ上で south、plaster、fold の3リンクを開き、クリック後もURL内のパノラマIDが既存記録と一致。初期台帳と個別ビューの方位はそれぞれ 9.14°・300° → 14°、122.35° → 99°、296.62° → 306°。画面の撮影年月と住宅の外観は照合できていない。台帳の2024年6月を再確認済みにしない。

[Googleマップ追加規約](https://www.google.com/intl/ja/help/terms_maps/)と[ストリートビューの個別条件](https://about.google/brand-resource-center/products-and-services/geo-guidelines/)を確認。非商用の個人用途であっても、画面保存や画像からデータを作る許諾を確認できず、画像ダウンロード、画面キャプチャ、外観抽出、モデル化には使っていない。既存の補正の利用条件を新たに承認するものでもない。

追加資料として撮影者の許諾のある道路側写真が必要。下表は既存の撮影候補で、真北から時計回り。屋根の推定には直交する側からの写真も必要。開口部、玄関、外構が入るよう撮影位置・年月・方向・画角を残す。

|家屋|第一候補|方位|
|---|---|---|
|063|W2|186.8°|
|073|W1|96.7°|
|081|W0|6.7°|
|100|W0|6.7°|
|101|W1|96.6°|
|131|W2|186.7°|

## 再検査

既存のPython環境で scripts を PYTHONPATH に含める。端末内の takuhoku-ortho キャッシュは保存済みタイルのハッシュを照合する。通常表示に写真キャッシュは不要。生成済み推定データは src/generated/roof-estimates.js で管理。下記は検査・再出力手順。住宅ライブラリ本体の一括再生成は不要。

```
python -m survey.roof_estimates
node scripts/library/roof-variants.mjs
node scripts/validate/roof-pilot-live.mjs before
node scripts/validate/roof-pilot-live.mjs after
node scripts/validate/roof-variants.mjs
python -m validate.roof_compare
node scripts/validate/library.mjs
node scripts/validate/housing-queue.mjs
```
