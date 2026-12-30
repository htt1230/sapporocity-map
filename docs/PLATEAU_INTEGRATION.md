# 札幌市の建物と PLATEAU

## 出典と座標

[PLATEAU ポータル](https://front.geospatial.jp/plateau_portal_site/) と [札幌市の配布元](https://www.geospatial.jp/ckan/dataset/plateau-01100-sapporo-shi-2020) を照合した。使用データは国土交通省 3D都市モデル札幌市（2020年度）を加工したもの。[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja) に基づき出典と加工内容を保持する。[PLATEAU VIEW](https://plateauview.mlit.go.jp/) は閲覧用。高さは CityGML から取得する。

EPSG 6697 の緯度・経度・標高を読み、既存の `generate.housing.local(lon, lat)` で地図の X,Z に変換する。回転6.3度と縮尺は src/geo.js と同じ。標高をローカル Y に加算しない。ground と lod1Top は原標高。LOD1上下差、measuredHeight、階数、手動補正を別々に保持する。軒高や棟高は不明のままとする。

## 取得と再開

Python 3.11 以上、Shapely 2、Pillow、curl、Node、Chrome と Playwright を使う。リポジトリ直下から実行する。

1. `python scripts/import/match_buildings.py --fetch` は地区の地域メッシュを選び、不足する ZIP メンバーだけを取得する。通常の再照合では --fetch を外す。地区別に結果を書き出すときは `--area takuhoku-6` を指定する。地区境界の競合を検出するため隣接地区も照合に含む。
2. 個別メッシュは `python scripts/import/fetch_plateau.py 64415380` と `python scripts/import/extract_plateau.py 64415380`。extracted、環境変数 CITYGML で指定したフォルダーまたは一時フォルダーを先に調べる。公式ZIPのバイト数とETag、取得先、空き容量、対象年度・LOD・利用条件を更新前に確認する。配布版を変えるときは旧保存先を別名で保持し URL・サイズ・ETag をまとめて更新する。
3. `scraping/plateau/` の raw は Range 応答、extracted は元XML、cache はファイルSHA256と抽出形式版で識別する地物単位の JSONL、metadata は採用・保留を含む地区別の判定、manifest.json は取得元とハッシュ。これらは既存の scraping 除外規則に従ってローカルに保持する。原本は不変。抽出仕様変更時はキャッシュ版を上げる。
4. `python scripts/import/recover_housing.py takuhoku-7-2` は公開ポリゴンとの対応がない住宅候補に限り原本 BldA を照合する。行政区域内、単独一致、面積30㎡以上、IoU 0.98以上、外周差5cm以内、既存面との非交差等を要求する。追加後は住宅進捗を更新し、再照合する。[住宅ライブラリ](HOUSING_LIBRARY.md)を参照。

## 空間照合と描画

- BldA と LOD1 の底面を空間索引で突き合わせる。IoU、重心距離、面積比、最小回転矩形の角度差、ハウスドルフ距離を記録する。重なりなしは各データのみ、0.15未満は不一致、競合や既存対応IDの相違は要確認とする。
- 採用は相互に一意で IoU 0.85以上、距離0.9m以内、面積比0.88以上、方向差8度以内、外周差1.8m以内。他は一部一致として保留。2020年からの建て替えを自動確定しない。外周差0.55m超、複数底面、隣棟・道路との干渉時は現行FGD外形を保持する。2026年のFGD配布時期は建築時期を意味しない。
- 既存公開版は `data/areas/index.json` とリリースIDが一致する各地区の plateau.json から補う。新規拡張では `scripts/generate/takuhoku.py` が道路と鉄道の確定後に同じ照合を呼び、候補の buildingInfo に格納する。不足時の取得には `--fetch-plateau` を付ける。別の候補群は `python scripts/import/match_buildings.py --stage survey/derived/face-candidates/地区名` で処理する。検査前の候補ディレクトリだけに書き込み、surface_gate と通常の公開手順を通す。
- 鉄道置換ID・詳細住宅・手動高さを保護する。単一の水平なLOD1底面に対応する白色モデルは底面と上下差で柱状に再構成する。タイル内で建物別の高さを保持して一括描画。個別住宅は最新外周と計測高、確認された個別形状を維持し、単体画面で元の立体を重ねられる。LOD2がある地域は屋根面とテクスチャの対応を追加検証するまで自動採用しない。
- `python scripts/validate/plateau-stage.py` は候補と公開補完の照合、往復座標、原形不変を検査する。`node scripts/validate/plateau-views.mjs after` は通常の画面でID、頂点、基準高と高さ、補完棟の歩車道との交差を確認する。[比較記録](district/plateau/index.html)を参照。

## 拓北の再開地点

公式ZIP 2,656,260,139バイトのうち6メッシュの建物XML 114,346,642バイトを保持。4枚を再利用し、64415289・64415299の2枚を補った。合計12,519件にLOD1があり、対象抽出でLOD2は検出されなかった。地区内の照合結果は [再開台帳](../data/areas/takuhoku-7-2/housing-resume.json) の matches に集計する。

道路6件と白色建物の検査は済んだ。住宅は家屋133まで登録済み。建物を再生成する前に survey/inbox の利用可能な新規資料、台帳の streetQueue と review を確認する。未確認の小規模10件の用途と、家屋002の出窓側面を含む未照合壁面が残る。外観判定の完了には同一視点の実写資料が必要。
