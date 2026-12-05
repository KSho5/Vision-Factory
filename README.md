# Vision Factory（仮称）

物を作る自動化から、判断する自動化、判断を改善する自動化へ。

Vision Factory は、工場建設・物流・大量生産の面白さに、実際の画像処理、画像・動画認識、モデル学習、推論、AI運用を融合するシングルプレイヤーの3Dブラウザゲームです。プレイヤーは仮想カメラで工場を観測し、収集した映像でモデルを学習させ、その出力によって設備を制御します。最優先はゲームとしての面白さと完成度です。学習教材や学術研究用シミュレータを目的とはしません。

## 開発状況

Phase 0A の固定検査ラインを実装しました。3Dの軸受を撮影し、小型CNNをその場で学習・配備して、中央の栓がない部品を隔離します。画像・重みは端末外へ送信しません。型チェック・単体・実ブラウザE2Eは[確認済み](https://github.com/KSho5/Vision-Factory/actions/runs/47528771788)。採用構成は Three.js / TypeScript / Vite / DOM / TensorFlow.js (CPU)。公開サイト、動画認識、自由建設、経済、工場全体のセーブはまだありません。

## 起動と遊び方

WebGL 2 対応のデスクトップ Chromium 系ブラウザと Node.js（CI の版は `.nvmrc`）を使用します。

```sh
npm ci
npm run dev
```

表示されたローカルURLを開きます。最初は未検査で全品が出荷されます。右上の実入力を見て「試験品を収集して学習」→「候補を保存して配備」。分岐と、配備後に投入された24個の行き先を見比べてください。判定閾値を変えると新しい比較ロットが始まります。ドラッグ／ホイールで移動・ズーム、上部のボタンで一時停止。再訪時は同じブラウザ・オリジンで「保存モデルを読込・配備」を押します（1タブで運転）。

## 検証

```sh
npm run check && npm test && npm run build
npx playwright install chromium --only-shell  # Linuxでシステム依存が不足する場合は --with-deps も指定
npm run e2e
```

E2Eはビルド成果物を `/factory/` で配信し、実学習を2回行います。`test-results/` に画面と計測JSONを出力します。既存のChromeを使う場合は `CHROME_PATH` に実行ファイルの絶対パスを指定してください。[Phase 0Aの実測・画面・#2への引継ぎ](docs/phase-0a.md)。

## 設計文書

- [ゲーム仕様](docs/game-design.md) — 進行、経済、設備、物流、AI課題、初期版の内容
- [技術設計](docs/architecture.md) — 実学習・実推論、データ境界、時間管理、保存、性能
- [アート・操作設計](docs/art-ux.md) — 見下ろし3D、UI、操作、演出、視覚品質
- [開発・検証計画](docs/development.md) — 段階ごとの完了条件と検証方法
- [AGENTS.md](AGENTS.md) — 開発エージェントの基本ルール

[Issue #1](https://github.com/KSho5/Vision-Factory/issues/1) の小さな稼働工場を土台に、続く [Issue #2](https://github.com/KSho5/Vision-Factory/issues/2) で動画認識と実行基盤を検証し、GitHub Pagesの自動配信を整えます。公開予定のパスは https://ksho5.github.io/Vision-Factory/（公開成功後に実URLを確認）。その成果を再利用して20〜30分程度の完成したプレイ体験（Vertical Slice）を構築します。その後、動画認識、再学習、計算基盤の運用、大規模工場へと発展させます。実装タスクと現状は [Issues](https://github.com/KSho5/Vision-Factory/issues) を参照してください。

製品全体の不変条件と、各Issueの必須成果、調整可能な初期値・目標を区別します。開発エージェント向けの専門作業手順は [.agents/skills/](.agents/skills/) にあり、必要なときだけ参照します。
