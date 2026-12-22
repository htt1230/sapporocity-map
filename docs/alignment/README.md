# 道路線形の比較　2026-12-21

[全域のVectorとフィット結果](network.svg) ・ [西側の接続部](plan.svg) ・ [西側カーブ](curve.svg)

各SVGの上から順に、地理院Vectorの道路縁等と中心線、選択経路の生座標、補正後の中心線。灰色は道路縁等、橙は平滑化前、緑は生成線。中央の交差点は独立生成のため緑線を描かない。経路選択と端のクリップ後、平滑化前の座標は [vector.json](../../survey/vector.json) に保存。出典は国土地理院 地理院地図Vector（試験公開）を加工して作成。

## Chromeでの描画比較

左右で同一のカメラと路面設定を使用。1280×640、2026年9月9日14時30分 JST、天候 preset 1。正投影はモデル −Z が上、対応するSVGと同じ中心・縮尺。地上視点は垂直画角43度、注視点の高さ0 m。クリックで拡大。

|対象・撮影位置（m）|変更前|変更後|
|---|---|---|
|西向き　−17, 1.65, −308 → −44, −307|[![before](./before-street.jpg)](./before-street.jpg)|[![after](./after-street.jpg)](./after-street.jpg)|
|西の接続　中心 −150, −313　幅320|[![before](./before-plan.jpg)](./before-plan.jpg)|[![after](./after-plan.jpg)](./after-plan.jpg)|
|T字路　中心 0, −313　幅148|[![before](./before-join.jpg)](./before-join.jpg)|[![after](./after-join.jpg)](./after-join.jpg)|
|東向き　21, 1.3, −317 → 48, −317|[![before](./before-east.jpg)](./before-east.jpg)|[![after](./after-east.jpg)](./after-east.jpg)|
|北向き　−2, 1.3, −50 → −2, −71|[![before](./before-north.jpg)](./before-north.jpg)|[![after](./after-north.jpg)](./after-north.jpg)|
|カーブ　中心 −1660, −75　幅600|[![before](./before-curve.jpg)](./before-curve.jpg)|[![after](./after-curve.jpg)](./after-curve.jpg)|
|曲線進入　−1426, 1.5, −286 → −1464, −262|[![before](./before-bend.jpg)](./before-bend.jpg)|[![after](./after-bend.jpg)](./after-bend.jpg)|
|全域　中心 −890, −104　幅2900|[![before](./before-network.jpg)](./before-network.jpg)|[![after](./after-network.jpg)](./after-network.jpg)|

## 観察と数値

- 西向きの直後で縁石・中央帯・車線境界線が同時に折れ、短く斜行した破線が出ていた。共通の切断断面に合わせ、白線を接続端から開始した。直線と拡幅が重なる場所は車道端だけが緩やかに移る。カーブでは中央帯が沿道と平行に曲がる。
- `node check-alignment.mjs --svg --mesh` を roadmodule で実行。西の70〜1200 m、東の70〜330 m、北の北向き距離90〜230 mで断面の4端が直線上にあることを1 mごとに確認した。歩道がない区間の外縁は仮想断面であり舗装しない。許容差10⁻⁶ mは計算上の直線性だけに適用する。
- 東西の接続4端を既存切断断面と比較。全区間1 m刻みで中心から車道端までの距離変化は西最大約4.0 cm、東約1.2 cm。単位接線の差から求めた1 mごとの方向変化は西最大約0.70度、東約0.065度。最初の65 mの斜めの接続断面も含む。延伸100 mで301メッシュ・528,466三角形、0 mで301メッシュ・512,596三角形。検査用材質で道路本体のみを数え、設備や空を含むフレーム時間は未計測。
- 東西の開口のうち西4/7、東3/4で12 m以内に対象側へ向かう2701の分岐を一意に照合した。残り4開口と北側の既存枝道は従来資料由来。枝道の切断幅と隅切り、切り下げ長は推定で、全候補を新設していない。現地の全交差点の測量、最新の標示・右折帯、国道231号の供用後形状との一致を保証しない。西側はVector上のT字路で本線が終わるため、仮の終端よりX方向で約20 m短い。
- 今回の地上写真照合には既存の台帳と提供画像を使用した。新規のストリートビュー全線走査、夜間・雨・歩行操作・設備すべての再検査は未実施。実地誤差と生成上の接続誤差は別に記録する。
