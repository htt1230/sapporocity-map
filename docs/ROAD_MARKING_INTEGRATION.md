# 共通標示エンジンとの接続

[road-marking-engine v0.2.0](https://github.com/htt1230/road-marking-engine/tree/81522ab6ebd877641284b3278bc510d785c32531) を固定。ローカルの同じコミットから `src/geometry.js` をそのままコピーし、`src/adapters/sapporo.js` を esbuild 0.25.12 の `--bundle --minify --format=esm --legal-comments=inline` でまとめる。配置先は `src/vendor/road-marking-engine/`。依存ライセンスも保持し、Three.jsはホストから渡す。更新時はコミットと差分を確認して起動パックを再作成する。

- `alignment.js` の stripes はエンジンの dashIntervals で路線距離から破線を分割する。地区境界や交差口の除外はその後に適用する。連続線の位相をリセットしない。
- `src/generators/roads.js` は通常断面に合わせた中心、幅員、すり付けを `laneStroke` へ渡す。道路縁やrdclに標示を再投影しない。既存の観測済み横断歩道、停止線、特殊な交差点や幹線の基準点は維持する。
- `src/road-catalog.js` の明示的な paint 補正がある場合は自動の標示を置き換え、`authoredPaint` が sapporoMarkings の line と symbol を呼ぶ。from/toは始点からのm、offsetは既存frameの横変位、width/dash/gapはm。color は white、orange、yellow。記号は symbol に straight、left、right、diamond、hatch 等を指定できる。実線化や記号の配置を推測で追加しない。
- 既存の塗膜用頂点色とワールドUVに揃え、濡れ・摩耗用の共通材質を使う。最後に `trimMarkings` を一度だけ通し、歩道と車道外、先に確定した標示を除外する。編集線の高さは路面検索値に2mmを加える。通常の閲覧は[事前計算](LOADING_PIPELINE.md)とブラウザ内の生成処理で動作する。
- 回帰は `node scripts/validate/road-surfaces.mjs`、`node scripts/validate/issue-replay.mjs <識別名>`。実写の根拠と推定は [標示仕様](ROAD_MARKINGS.md) に従い区別する。
