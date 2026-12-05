# Vision Factory（仮称）

物を作る自動化から、判断する自動化、判断を改善する自動化へ。

Vision Factory は、工場建設・物流・大量生産の面白さに、実際の画像処理、画像・動画認識、モデル学習、推論、AI運用を融合するシングルプレイヤーの3Dブラウザゲームです。プレイヤーは仮想カメラで工場を観測し、収集した映像でモデルを学習させ、その出力によって設備を制御します。最優先はゲームとしての面白さと完成度です。学習教材や学術研究用シミュレータを目的とはしません。

## 開発状況

**[公開試作版を遊ぶ](https://ksho5.github.io/Vision-Factory/)**（デスクトップ Chromium / WebGL 2）。欠品検査と回転検査の2つの固定ラインで、3Dの軸受を撮影し、その場でモデルを学習・配備します。画像・重みは端末外へ送信しません。Three.js / TypeScript / Vite / DOM / TensorFlow.js (CPU)。自由建設、経済、工場全体のセーブはまだありません。

## 起動と遊び方

WebGL 2 対応のデスクトップ Chromium 系ブラウザと Node.js（CI の版は `.nvmrc`）を使用します。

```sh
npm ci
npm run dev
```

表示されたローカルURLを開きます。最初は未検査で全品が出荷されます。右上の実入力を見て「試験品を収集して学習」→「候補を保存して配備」。分岐と、配備後に投入された24個の行き先を見比べてください。判定閾値を変えると新しい比較ロットが始まります。ドラッグ／ホイールで移動・ズーム、上部のボタンで一時停止。再訪時は同じブラウザ・オリジンで「保存モデルを読込・配備」を押します（1タブで運転）。

上部の「02 回転検査」では、試験台が軸受を止めて回している間に実カメラが4枚撮影します。向きではなく回る**順番**を学習して逆転品を隔離します。配備後「省電力」で計算期限を逃した品が隔離に回るのを確認し、「増強」で正転品を出荷に戻してください。「計測記録 → 同じ投入系列で試運転を再開」でモデルと設定を維持して #0 から比較できます。ライン切替で運転は最初から、保存モデルはライン別です。保存領域は localhost と公開サイトで別です。

## 公開

本リポジトリの Settings → Pages → Source は **GitHub Actions**。`.github/workflows/check.yml` が固定依存で型チェック・単体→ビルド→配信パスで実ブラウザテストを行い、main のみ同じ `dist` をアップロードして `github-pages` に配備します。PR/作業ブランチには公開権限がありません。Actions の commit / deployment URL を照合し、`node tools/public-smoke.mjs` で公開サイトの両ラインを新規プロファイルから実学習・配備・再訪確認できます。

## 検証

```sh
npm run check && npm test && npm run build
npx playwright install chromium --only-shell  # Linuxでシステム依存が不足する場合は --with-deps も指定
npm run e2e
```

E2Eはビルド成果物を `/Vision-Factory/` で配信し、静止画と動画を各2学習seedで検証します。`test-results/` に画面と計測JSONを出力します。既存のChromeを使う場合は `CHROME_PATH` に実行ファイルの絶対パスを指定してください。[静止画の初期実測](docs/phase-0a.md)・[動画の画面、実測とPhase 1判断](docs/phase-0b.md)。同時負荷測定は `npm run dev` → `/tools/load.html` → 測定 → JSON保存（ローカル専用）。

## 設計文書

- [ゲーム仕様](docs/game-design.md) — 進行、経済、設備、物流、AI課題、初期版の内容
- [技術設計](docs/architecture.md) — 実学習・実推論、データ境界、時間管理、保存、性能
- [アート・操作設計](docs/art-ux.md) — 見下ろし3D、UI、操作、演出、視覚品質
- [開発・検証計画](docs/development.md) — 段階ごとの完了条件と検証方法
- [AGENTS.md](AGENTS.md) — 開発エージェントの基本ルール

[Issue #1](https://github.com/KSho5/Vision-Factory/issues/1) の小さな稼働工場を土台に、[Issue #2](https://github.com/KSho5/Vision-Factory/issues/2) で動画認識・計算制約・自動配信を加えました。次は固定試験台から自分で建設・物流・生産・実AI検査・拡張を楽しめる工場へ発展させます（Phase 1）。続いてAIの技術ツリー（MLP/CNN、カメラ、計算設備など）を導入し、Vertical Sliceで動画検査を同じ生産工場に統合して20〜30分程度の一巡を目指します。その後、再学習、計算基盤の運用、大規模工場へと発展させます。実装タスクと現状は [Issues](https://github.com/KSho5/Vision-Factory/issues) を参照してください。

製品全体の不変条件と、各Issueの必須成果、調整可能な初期値・目標を区別します。開発エージェント向けの専門作業手順は [.agents/skills/](.agents/skills/) にあり、必要なときだけ参照します。
