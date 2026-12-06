import {
  neighbor,
  outputs,
  accepts,
  W,
  grid,
  type Factory,
  type Cell,
  type Kind,
  type SKU,
} from "./factory";
export const coord = (i: number) =>
  `${String.fromCharCode(65 + (i % W))}${1 + Math.floor(i / W)}`;
const produces: Partial<Record<Kind, SKU>> = {
  mine: "ore",
  furnace: "plate",
  press: "part",
  gate: "part",
  precise: "part",
};
export const skuName = { ore: "鉱石", plate: "板", part: "部品" };
export const product = (c: Cell) =>
  produces[c.kind] ?? c.out?.sku ?? c.input[0]?.sku;
export function link(s: Factory, i: number, d: number, sku?: SKU) {
  const n = neighbor(i, d),
    c = s.cells[n];
  if (!c) return "未接続";
  if (!accepts(c, d)) return "入口の向き・設備を確認";
  if (!accepts(c, d, sku)) return "品種不一致";
  if (
    c.out ||
    c.input.length >= (["press", "furnace"].includes(c.kind) ? 2 : 1)
  )
    return "搬送待ち";
  return "接続";
}
export function diagnosis(s: Factory, i: number) {
  const c = s.cells[i];
  if (!c) return "";
  if (c.blocked && c.out) {
    const dirs = outputs(c);
    const d = c.out.quality === "reject" && dirs.length > 1 ? dirs[1] : dirs[0],
      issue = link(s, i, d, c.out.sku);
    return `${skuName[c.out.sku]}が出口で停止：${issue}。${neighbor(i, d) >= 0 ? coord(neighbor(i, d)) : "敷地の内側"} の搬送先を確認`;
  }
  if (c.kind === "gate" && !s.version)
    return "未配備：通過しても未検査。ノードで撮影・学習して配備";
  if (c.job) return `判定中・残り ${c.job.remaining} 計算単位`;
  if (["press", "furnace", "precise", "gate"].includes(c.kind)) {
    const d = c.dir,
      src = s.cells[neighbor(i, (d + 2) % 4)];
    if (!src || !outputs(src).includes(d))
      return "入口が未接続。背面から搬入するか回転";
    if (!accepts(c, d, product(src)))
      return "入力の品種不一致。上流の加工順を確認";
    if (!c.work && !c.out)
      return `材料待ち：${c.kind === "furnace" ? "鉱石2個" : c.kind === "press" ? "板2枚" : "部品1個"}を背面から供給`;
  }
  return c.work
    ? "処理中"
    : c.kind === "generator"
      ? "区画へ給電中"
      : c.kind === "node"
        ? "全ゲートで計算を共有"
        : "搬送待機";
}
export function guide(
  s: Factory,
  active: boolean,
  busy: boolean,
  candidate: boolean,
  ports: number,
) {
  const find = (k: Kind) => s.cells.findIndex((c) => c?.kind === k),
    f = find("furnace"),
    p = find("press"),
    g = find("gate"),
    prec = find("precise"),
    power = grid(s);
  let hint = "",
    target = -1,
    tool: Kind | undefined;
  if (power.demand > power.supply) {
    hint = "電力不足で稼働が間引かれています。空地に発電機を増設";
    tool = "generator";
  } else if (s.wins) {
    hint =
      ports >= 2
        ? "二つの出荷港から部品が到着。直近の出荷量を比べよう"
        : "別の鉱床から炉 → 加工機 → ゲート → 出荷港へ。学習済みモデルは共用";
    tool = "mine";
  } else if (f < 0) {
    hint =
      "鉱石を板にしよう。精錬炉を選び、ベルト上で搬送と向きを合わせてクリック";
    target = s.cells.findIndex(
      (c, i) =>
        c?.kind === "belt" &&
        s.cells[neighbor(i, (c.dir + 2) % 4)]?.kind === "mine",
    );
    tool = "furnace";
  } else if (!s.tech.includes("press")) {
    hint = `鉱石2個で板1枚。板を20枚出荷すると加工機が使えます`;
    target = -1;
  } else if (p < 0) {
    hint = "加工機を炉の下流へ。板2枚で高単価の部品1個";
    target = neighbor(f, s.cells[f]!.dir);
    tool = "press";
  } else if (!s.tech.includes("cnn.image.v1")) {
    hint = "部品12個の出荷で検査設備を解放。空の鉱床にもラインを計画できます";
  } else if (g < 0 && prec < 0) {
    hint =
      "欠品を選別しよう。加工機の下流に画像ゲート、または学習不要の精密検査を設置";
    tool = "gate";
  } else {
    const i = g >= 0 ? g : prec,
      c = s.cells[i]!;
    const d = (c.dir + 1) % 4;
    if (!s.cells[neighbor(i, d)]) {
      hint = "隔離品の出口は進行方向の右側。廃棄箱か市場へつなごう";
      target = neighbor(i, d);
      tool = "bin";
    } else if (g >= 0 && !active && prec < 0) {
      if (!power.nodes) {
        hint = "空地に計算ノードを置こう。ベルト接続は不要";
        tool = "node";
      } else
        hint = busy
          ? "学習中も建設できます。候補の評価を待とう"
          : candidate
            ? "候補の評価を見て「配備」。すべてのゲートで使えます"
            : "「撮影・学習」で欠品の実画像から判定を学習";
    } else
      hint = s.lot
        ? "検査合格の新造部品が契約優先の港に着くまで運転"
        : "契約優先の出荷港につないで品質契約を開始";
  }
  const jam = s.cells.findIndex((c, i) => {
    if (!c?.blocked || !c.out) return false;
    const dirs = outputs(c);
    const d =
      (c.kind === "gate" || c.kind === "precise") && c.out.quality === "reject"
        ? dirs[1]
        : dirs[0];
    const status = link(s, i, d, c.out.sku);
    return status !== "搬送待ち" && status !== "接続";
  });
  if (jam >= 0) {
    hint = diagnosis(s, jam);
    target = jam;
    tool = undefined;
  }
  return { hint, target, tool };
}
