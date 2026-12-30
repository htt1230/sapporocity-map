# 性能検査

`node scripts/validate/startup.mjs <英小文字の測定名>` を使う。PlaywrightがローカルのChromeを開き、外部通信を遮断して通常のindexを測定する。Playwrightを別ディレクトリに置いた環境では PLAYWRIGHT_PATH にモジュールディレクトリを指定する。

- 同じGPU、960×600、同じ初期カメラ、初期設定、空のブラウザコンテキストで比較。ネットワーク配信時間や実際の街路歩行FPSを表す試験ではない。
- `docs/tasks/startup/` の JSON と JPEG をセットで保持。基準は baseline。before は後処理の最終パスしか数えていないため描画回数の比較から除外する。
- ready はモジュール初期化後の操作可能時刻、first は初回描画後の読み込み表示終了直前。Long Task はブラウザが報告した50ms以上のメインスレッド処理。blocking はそれぞれの50msを超えた時間の合計。JSヒープはCDPのサンプルでGPUメモリやWorkerの最大値を含まない。
- FPSは暖機後の強制再描画8フレームの短時間測定。長時間の歩行ログも別途比較する。描画回数、三角形数は影・後処理を含む。撮影条件、環境、集計方法が異なる値を混ぜない。
- 起動キャッシュの検査では通常の入力、補正あり、パックなしで同じ検査を行う。境界標本数ゼロ、標示二重化、歩行面の欠落、建物グループ欠落は性能の改善として採用しない。

[起動と事前生成](LOADING_PIPELINE.md)・[現時点の実測結果](tasks/TAKUHOKU_PROGRESS.md)

## 診断

`node scripts/validate/first-frame.mjs` で初回描画前後のCDPサンプルを調べる。プログラムのリンク待ちと地表生成を分ける。`node scripts/validate/startup.mjs settings` は新しいブラウザコンテキストで時刻と足踏みを変更し、道路パックの取得を確認する。retainedMB は撮影後にCDPでGCを要求してからのJSヒープであり、起動時の最大使用量ではない。過去の計測に無い値は比較しない。
