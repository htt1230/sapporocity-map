# 拓北7条2丁目　道路側の建物と敷地 2026-12-29

[住宅別記録](../../../survey/sapporo/kita-ku/takuhoku/takuhoku-7-2-street-context-20261229.json) ／ [現況判定と保護対象](../../../survey/sapporo/kita-ku/takuhoku/takuhoku-7-2-frontage-review.json) ／ [推定屋根090](../../../samples/housing/090.html) ／ [原形](../../../samples/housing/090.html?original=1)

## 比較記録

- [道路側の変更前・変更後](street.jpg)。15組。各組は同じカメラ。通常の index.html を使用し、変更前の再現は今回の追加分だけ除外した。左右とも3D。元の6棟の屋根、地上補正と開口31か所を維持。初回の試写で074の至近の壁が画面を覆ったので、前後両方で道路に沿って視点を移した。[視点記録](after/shots.json)の単位はm、画角は水平度数。090は合成視点。他の14件は近接道路から小規模建物へ向けた。道路側実写の撮影位置は未同定。
- [国土地理院の写真と描画後の比較](north.jpg)。北が上で一辺22.6564 m。地理院タイルと正射投影の3D表示。縮尺は既存の1画素約0.4357 m換算で、独立した検証点によるカメラ校正は未実施。左上の番号は最も近い住宅への参照。小規模建物の所有関係は不明。
- 出典は[国土地理院の全国最新写真（シームレス）](https://maps.gsi.go.jp/development/ichiran.html#seamlessphoto)と基盤地図情報 BldA、[札幌市3D都市モデル2020](https://www.geospatial.jp/ckan/dataset/plateau-01100-sapporo-shi-2020)。手元のデータを加工。航空写真の撮影年月は未確認。PLATEAUの現存性・屋根型・軒高は未確認。

## 反映範囲と残件

- 家屋090の屋根は推定。外周の中間点を落とさず、最大乖離2.5 cm以内の矩形が得られる場合に明暗の変化を5断面で照合する。明暗境界は幅の41.25〜43.75%。高さ6.9 mを保持し、棟の立ち上がり1.617 m、軒の出14 cmは仮寸法。屋根内部100標本のRGB平均絶対差は専用ビューアの固定照明で77.69から8.15。色合わせに使った入力からの差に限る。地図の実際の照明では青みがあり、材質・形状の正しさを表さない。次に必要なのは家屋090のW1（6.8°）とW2（96.6°）からの使用許諾がある地上実写。
- 道路から見える可能性のある小規模建物28候補のうち、写真と既存外形の対応が読める14件を別IDの簡易形状として採用。FGDとPLATEAUの平面重なり率99.86%以上。高さはPLATEAUのmeasuredHeight。近隣住宅への帰属、車庫等の用途、壁・扉・屋根形状は未確認。屋根色は13件に参考色を使用し、045付近の1件は色のばらつきにより保留。111周辺等の未採用建物と庭は未再現。地図内では小規模建物も接地、地表除外、歩行衝突の対象。住宅133棟の個別GLBへ他の建物は含めない。
- 074付近は道路に続く灰色面の範囲を暫定舗装として既存の敷地メッシュへ組み込んだ。面積約36 m²は推定。駐車用途は未確認。118と119付近は土、砂利、車や影との区別が難しく保留。090の外構も未確定。
- [Googleのガイド](https://about.google/brand-resource-center/products-and-services/geo-guidelines/)はストリートビューの画面キャプチャ、画像からのデータ化、アプリでの解析・抽出、サービス外での画像利用のためのダウンロードを制限する。[マップ追加規約](https://www.google.com/intl/ja/help/terms_maps/)の大量取得や類似サービス向けデータ作成の条件とは別に確認した。個人用の例外を確認できず、通常画面のリンクとUIの照合に限定。Chromeで前回未確認の4地点を開き、パノラマID・指定方位の一致をURLで確認。撮影年月や住宅の見た目は未照合。既存補正の許諾を遡って判断していない。
- 通常版で住宅133棟、既存開口31、推定屋根7、小規模建物14。原版GLB133、従来の推定版6、既存の補正等7資料をハッシュ照合。住宅の地上照合済みは既存の2壁面、未確認649壁面、全体合格0棟。

## 再検査

既存の環境で scripts を PYTHONPATH に含め、地理院タイルの端末内キャッシュ、PLATEAUの抽出済みJSONL、既存リリースを使う。資料とリリースが異なるときは対応を再確認する。推定版GLBの差異は自動上書きしない。

```
python -m survey.frontage_context
python -m survey.roof_estimates
node scripts/library/roof-variants.mjs
node scripts/validate/street-context.mjs before
node scripts/validate/street-context.mjs after
python -m validate.street_context_compare
node scripts/validate/roof-variants.mjs
node scripts/validate/library.mjs
node scripts/validate/housing-queue.mjs
```
