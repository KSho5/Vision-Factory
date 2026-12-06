import {
  neighbor,
  outputs,
  accepts,
  placement,
  contents,
  grid,
  arrows,
  catalogue,
  PLATES,
  PARTS,
  W,
  type Factory,
  type Cell,
  type Kind,
  type SKU,
} from "./factory";
import { leg, lines, endsOf, bay, type Port } from "./yard-route";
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
  const c = s.cells[neighbor(i, d)];
  if (!c) return "未接続";
  if (!accepts(c, d)) return "入口の向き・設備を確認";
  if (!accepts(c, d, sku)) return "品種不一致";
  return c.out ||
    c.input.length >= (["press", "furnace"].includes(c.kind) ? 2 : 1)
    ? "搬送待ち"
    : "接続";
}
export function diagnosis(s: Factory, i: number) {
  const c = s.cells[i];
  if (!c) return "";
  if (c.blocked && c.out) {
    const d =
      outputs(c)[
        c.out.quality === "reject" && ["gate", "precise"].includes(c.kind)
          ? 1
          : 0
      ];
    return `${skuName[c.out.sku]}が出口で停止：${link(s, i, d, c.out.sku)}。${neighbor(i, d) >= 0 ? coord(neighbor(i, d)) : "敷地の内側"} の搬送先を確認`;
  }
  if (c.job) return `判定中・残り ${c.job.remaining} 計算単位`;
  if (["press", "furnace", "gate", "precise"].includes(c.kind)) {
    const src = s.cells[neighbor(i, (c.dir + 2) % 4)];
    if (!src || !outputs(src).includes(c.dir))
      return "入口が未接続。背面から搬入するか回転";
    if (!accepts(c, c.dir, product(src)))
      return "入力の品種不一致。上流の加工順を確認";
    if (c.kind === "gate" && !s.version) return "未配備：未検査で通過";
    if (!c.work && !c.out) return "材料が背面に届くのを待機";
  }
  return c.work
    ? "処理中"
    : c.kind === "generator"
      ? "区画へ給電中"
      : c.kind === "node"
        ? "全ゲートで計算を共有"
        : "搬送待機";
}
export type Guidance = {
  hint: string;
  label: string;
  tool?: Kind;
  target: number;
  dir?: number;
  action: "build" | "inspect" | "inspection" | "archive" | "resume" | "wait";
};
export function guide(
  s: Factory,
  active: boolean,
  busy: boolean,
  candidate: boolean,
  ports: number,
  paused = false,
  method?: "gate" | "precise",
): Guidance {
  const msg = (
    hint: string,
    action: Guidance["action"] = "wait",
    label = "",
    target = -1,
  ): Guidance => ({ hint, action, label, target });
  const inspect = (target: number, hint: string) =>
    msg(hint, "inspect", "設備を確認", target);
  const make = (
    tool: Kind,
    target: number,
    dir: number,
    hint: string,
  ): Guidance => {
    const reason =
      target >= 0
        ? placement(s, target, tool)
        : s.cash < catalogue[tool][1]
          ? "資金不足"
          : "";
    if (reason)
      return msg(
        `${reason}：${reason === "資金不足" ? "通常出荷を続けるか、不要な設備を撤去して返金を受けよう" : "空地・向きを確認しよう"}`,
        "archive",
        "出荷を見る",
      );
    return {
      hint,
      tool,
      target,
      dir,
      action: "build",
      label:
        tool === "belt" ? "ベルトをつなぐ" : `${catalogue[tool][0]}を建てる`,
    };
  };
  const wait = (hint: string) =>
    paused
      ? msg("工場は停止中。配置ができたら運転しよう。", "resume", "運転を再開")
      : msg(hint, "archive", "実績を見る");
  const mines = s.cells.flatMap((c, i) => (c?.kind === "mine" ? [i] : [])),
    ore = lines(s, mines, "ore"),
    plates = lines(s, endsOf(s, ore, "furnace"), "plate"),
    parts = lines(s, endsOf(s, plates, "press"), "part");
  const port = (p: Port) => s.cells[p.i]?.kind === "dock";
  const quarantinePossible = (p: Port) => {
    const d = (p.d + 1) % 4,
      i = neighbor(p.i, d);
    return (
      i >= 0 &&
      (!s.cells[i] ||
        leg(s, p.i, d, "part").ends.some((e) =>
          ["bin", "dock"].includes(s.cells[e.i]!.kind),
        ))
    );
  };
  const insert = (routes: ReturnType<typeof lines>, sku: SKU, k: Kind) =>
    routes
      .flatMap((l) => l.belts)
      .filter(
        (p) =>
          s.cells[p.i]!.kind === "belt" &&
          s.cells[p.i]!.dir === p.d &&
          leg(s, p.i, p.d, sku).ends.some(port) &&
          (!["gate", "precise"].includes(k) || quarantinePossible(p)),
      )
      .sort((a, b) => contents(s.cells[a.i]!) - contents(s.cells[b.i]!))[0];
  const fix = (routes: ReturnType<typeof lines>, what: string) => {
    const fault = routes.flatMap((l) => l.faults)[0];
    if (fault) {
      const { i, d, from } = fault;
      if (!s.cells[i] && i >= 0)
        return make(
          "belt",
          i,
          d,
          `${what}の出口から出荷港へ。${coord(i)} からベルトをつなごう。`,
        );
      return inspect(
        i >= 0 ? i : from,
        `${coord(from)} の${what}が進めません。出口${arrows[d]}の向き・品種を確認。`,
      );
    }
    return inspect(
      routes[0]?.i ?? -1,
      `${what}が出荷港に届く経路がありません。循環・行き先を確認。`,
    );
  };
  if (s.wins)
    return msg(
      ports >= 2
        ? "2港で部品を出荷中。直近の出荷量は出荷記録へ。"
        : "任意目標：別の鉱床から第2加工ラインへ。配備モデルは共用。",
      "archive",
      "出荷量を見る",
    );
  if (!plates.length) {
    const p = insert(ore, "ore", "furnace");
    if (p)
      return make(
        "furnace",
        p.i,
        p.d,
        "鉱石2個をそのまま売ると2 CR。板に加工すると3 CR。",
      );
    if (!mines.length)
      return make("mine", -1, 0, "鉱床に採掘機を置いて原料を供給。");
    return fix(ore, "鉱石");
  }
  if (!s.tech.includes("press"))
    return endsOf(s, plates, "dock").length
      ? wait(
          s.delivered.plate
            ? `板を ${s.delivered.plate} 枚販売。${PLATES}枚で加工機が使えます。`
            : "鉱石2個 → 板1枚。出荷港で最初の3 CRを受け取ろう。",
        )
      : fix(plates, "板");
  if (!parts.length) {
    const step = bay(s, plates);
    if (step) {
      const { i, k, d } = step;
      if (s.cells[i])
        return inspect(
          i,
          `${coord(i)} の${catalogue[k][0]}を選び、回転（R）で ${arrows[d]} に。板を加工ラインへ送ろう。`,
        );
      return make(
        k,
        i,
        d,
        k === "press"
          ? "板2枚を部品1個（8 CR）に。横の空地に加工ラインを作ろう。"
          : `新しい加工ラインをつなごう。${coord(i)} に ${arrows[d]} 向きのベルト。ドラッグで連続敷設できます。`,
      );
    }
    const p = insert(plates, "plate", "press");
    return p
      ? make("press", p.i, p.d, "板が通るベルトを加工機に置き換えよう。")
      : fix(plates, "板");
  }
  const inspections = endsOf(s, parts, "gate", "precise")
    .map((i) => {
      const c = s.cells[i]!,
        pass = leg(s, i, c.dir, "part"),
        reject = leg(s, i, (c.dir + 1) % 4, "part"),
        dest = pass.ends.filter(port),
        sink = reject.ends.some((e) =>
          ["dock", "bin"].includes(s.cells[e.i]!.kind),
        ),
        ready = c.kind === "precise" || (active && !!grid(s).nodes);
      return {
        i,
        c,
        pass,
        reject,
        dest,
        sink,
        ready,
        score:
          Number(ready && sink && dest.some((e) => s.cells[e.i]!.contract)) *
            20 +
          Number(!!dest.length && sink && ready) * 10 +
          Number(!!dest.length) * 2 +
          Number(sink) +
          Number(ready),
      };
    })
    .sort((a, b) => b.score - a.score);
  if (!s.tech.includes("cnn.image.v1"))
    return endsOf(s, parts, "dock").length
      ? wait(
          `部品を ${s.delivered.part} 個販売。${PARTS}個で品質検査が使えます。`,
        )
      : fix(parts, "部品");
  const a = inspections[0];
  if (!a) {
    if (!endsOf(s, parts, "dock").length) return fix(parts, "部品");
    if (!method)
      return msg(
        `出荷監査：良品 ${s.good} ／ 欠品 ${s.leaked}。品質注文に向け、検査方式を選ぼう。`,
        "inspection",
        "試験品を比べる",
      );
    const p = insert(parts, "part", method);
    return p
      ? make(
          method,
          p.i,
          p.d,
          "部品が通る場所に検査設備を設置。正面は合格、右手は隔離。",
        )
      : make(
          method,
          -1,
          0,
          "加工機の下流に検査設備を置き、部品を背面から入れよう。",
        );
  }
  if (!a.dest.length) return fix([{ i: a.i, ...a.pass }], "合格品");
  if (!a.sink) {
    const f = a.reject.faults[0];
    if (f && f.i >= 0 && !s.cells[f.i])
      return make(
        "bin",
        f.i,
        f.d,
        "合格品は正面へ。右手の隔離経路を廃棄箱か別の出荷港につなごう。",
      );
    return inspect(
      f && s.cells[f.i] ? f.i : a.i,
      "隔離側が廃棄箱・出荷港につながっていません。向きと行き先を確認。",
    );
  }
  const power = grid(s);
  if (a.c.kind === "gate" && !power.nodes)
    return make(
      "node",
      -1,
      0,
      "空地に計算ノードを建てよう。すべての画像ゲートで共用し、ベルトは不要。",
    );
  if (power.demand > power.supply)
    return make(
      "generator",
      -1,
      0,
      "電力不足で処理が遅くなっています。発電機を追加しよう。",
    );
  if (!a.ready)
    return msg(
      busy
        ? "端末で学習中。閉じて建設に戻れます。"
        : candidate
          ? s.training
            ? "端末の学習完了。工場の計算が終わると配備できます。"
            : "候補の独立評価を確認して、工場で使おう。"
          : "試験品を撮影して、欠品の見分け方を学習しよう。",
      "inspection",
      candidate ? "候補を確認" : "検査室を開く",
    );
  if (!a.dest.some((e) => s.cells[e.i]!.contract))
    return inspect(
      a.dest[0].i,
      "合格品が届く出荷港を「契約優先」に切り替えよう。",
    );
  return msg(
    s.lot
      ? "受領分は未精算。残り時間と納品数を確認。"
      : "品質契約を受けられます。通常価格は変わらず、契約成功時に高値で精算。",
    "archive",
    s.lot ? "納品状況を見る" : "契約条件を見る",
  );
}
