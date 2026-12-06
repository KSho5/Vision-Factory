// Four clock ticks per game second. Only this module mutates logistics and money.
import { noise, specimen } from "./sim";
import { cost, trainingCost } from "./compute";
export const W = 12,
  H = 7,
  HZ = 4;
// First unlocks follow real deliveries (one mine feeds a plate about every 2 s).
export const PLATES = 5,
  PARTS = 6;
export const catalogue = {
  belt: ["ベルト", 2, 0],
  furnace: ["精錬炉", 100, 15],
  press: ["加工機", 120, 20],
  fork: ["分岐器", 12, 0],
  mine: ["採掘機", 80, 10],
  dock: ["出荷港", 40, 0],
  generator: ["発電機", 150, 0],
  gate: ["画像ゲート", 120, 10],
  node: ["計算ノード", 120, 20],
  precise: ["精密検査", 100, 10],
  bin: ["廃棄箱", 16, 0],
} as const;
export type Kind = keyof typeof catalogue;
export type SKU = "ore" | "plate" | "part";
export type Cargo = {
  id: number;
  sku: SKU;
  born: number;
  quality: "raw" | "pass" | "reject";
  serial: number;
};
export type Cell = {
  kind: Kind;
  dir: number;
  paid: number;
  fixed: boolean;
  input: Cargo[];
  out: Cargo | null;
  work: number;
  last: number;
  branch: number;
  entered: number;
  from: number;
  blocked: boolean;
  contract: boolean;
  job: null | { remaining: number; score: number; version: number; at: number };
};
export const veins = [37, 13, 64];
export const arrows = ["→", "↓", "←", "↑"];
export function neighbor(i: number, d: number) {
  const x = (i % W) + [1, 0, -1, 0][d],
    y = Math.floor(i / W) + [0, 1, 0, -1][d];
  return x < 0 || y < 0 || x >= W || y >= H ? -1 : y * W + x;
}
const cell = (kind: Kind, dir = 0, fixed = false): Cell => ({
  kind,
  dir,
  paid: fixed ? 0 : catalogue[kind][1],
  fixed,
  input: [],
  out: null,
  work: 0,
  last: -1,
  branch: 0,
  entered: -1,
  from: -1,
  blocked: false,
  contract: true,
  job: null,
});
export function newFactory() {
  const cells: (Cell | null)[] = Array(W * H).fill(null);
  cells[37] = cell("mine", 0, true);
  cells[45] = cell("dock", 0, true);
  cells[73] = cell("generator", 0, true);
  for (let i = 38; i < 45; i++) cells[i] = cell("belt");
  // The starter shipment is already on the belt and included in the ledger.
  [40, 44].forEach((i, n) =>
    cells[i]!.input.push({
      id: n + 1,
      sku: "ore",
      born: 0,
      quality: "raw",
      serial: 0,
    }),
  );
  return {
    format: 1,
    cells,
    tick: 0,
    powerRemainder: 0,
    next: 3,
    serial: 0,
    cash: 800,
    tech: [] as string[],
    delivered: { ore: 0, plate: 0, part: 0 },
    discarded: { ore: 0, plate: 0, part: 0 },
    mined: 2,
    leaked: 0,
    good: 0,
    rejected: 0,
    missed: 0,
    bypassed: 0,
    wins: 0,
    lastLot: "",
    lot: null as null | { start: number; n: number; good: number },
    version: 0,
    training: 0,
  };
}
export type Factory = ReturnType<typeof newFactory>;
export const appearance = (p: Cargo) =>
  specimen(60413, p.serial, noise(91031, p.serial) < 0.18);
export const unlocked = (s: Factory, k: Kind) =>
  k === "press"
    ? s.tech.includes("press")
    : ["gate", "node", "precise", "bin"].includes(k)
      ? s.tech.includes("cnn.image.v1")
      : true;
export function grid(s: Factory) {
  let supply = 0,
    demand = 0,
    nodes = 0;
  for (const c of s.cells)
    if (c) {
      demand += catalogue[c.kind][2];
      if (c.kind === "generator") supply += 100;
      if (c.kind === "node") nodes++;
    }
  return { supply, demand, nodes };
}
export function placement(s: Factory, i: number, k: Kind) {
  const c = s.cells[i];
  if (!Number.isInteger(i) || i < 0 || i >= s.cells.length) return "区画外";
  if (c && (c.kind !== "belt" || k === "belt")) return "設備あり";
  if (k === "mine" && !veins.includes(i)) return "鉱床に設置";
  if (!unlocked(s, k)) return "納品で解放";
  if (s.cash + (c?.paid ?? 0) < catalogue[k][1]) return "資金不足";
  return "";
}
export const contents = (c: Cell) => c.input.length + Number(!!c.out);
export function remove(s: Factory, i: number, discard = false) {
  const c = s.cells[i];
  if (!c || c.fixed || (contents(c) && !discard)) return false;
  for (const p of [...c.input, ...(c.out ? [c.out] : [])]) s.discarded[p.sku]++;
  s.cash += c.paid;
  s.cells[i] = null;
  return true;
}
export function build(
  s: Factory,
  i: number,
  k: Kind,
  dir: number,
  discard = false,
) {
  if (placement(s, i, k) || !Number.isInteger(dir) || dir < 0 || dir > 3)
    return false;
  const old = s.cells[i];
  if (old && !remove(s, i, discard)) return false;
  s.cash -= catalogue[k][1];
  s.cells[i] = cell(k, dir);
  return true;
}
export function rotate(s: Factory, i: number, d: number) {
  const c = s.cells[i];
  if (c && !c.fixed && Number.isInteger(d) && d >= 0 && d < 4) c.dir = d;
}
export const TRAIN_WORK = Math.ceil(trainingCost("image", 256, 8) / 128);
export function startLot(s: Factory) {
  if (!s.lot && s.tech.includes("cnn.image.v1"))
    s.lot = { start: s.tick, n: 0, good: 0 };
}
export function settle(s: Factory) {
  const l = s.lot;
  if (!l) return;
  const won = l.n === 24 && l.good >= 23;
  const amount = won ? 20 * l.good + (s.wins === 0 ? 160 : 0) : 8 * l.n;
  s.cash += amount;
  if (won) s.wins++;
  s.lastLot = won
    ? `品質契約達成！ 良品 ${l.good}/24 · +${amount} CR`
    : `${l.n === 24 ? "品質不足" : s.tick - l.start > 180 * HZ ? "時間切れ" : "契約中止"}：通常価格で精算 · ${l.n}個 +${amount} CR`;
  s.lot = null;
}
function ship(s: Factory, c: Cell, p: Cargo) {
  s.delivered[p.sku]++;
  const bad = p.sku === "part" && appearance(p).bad;
  if (p.sku === "part") {
    if (bad) s.leaked++;
    else s.good++;
  }
  let market = 0;
  if (
    s.lot &&
    c.contract &&
    p.sku === "part" &&
    p.quality === "pass" &&
    p.born > s.lot.start
  ) {
    s.lot.n++;
    if (!bad) s.lot.good++;
    if (s.lot.n === 24) settle(s);
  } else {
    market = { ore: 1, plate: 3, part: 8 }[p.sku];
    s.cash += market;
  }
  for (const [key, sku, n, bonus] of [
    ["ore.20", "ore", 20, 80],
    ["press", "plate", PLATES, 120],
    ["cnn.image.v1", "part", PARTS, 200],
  ] as const)
    if (s.delivered[sku] >= n && !s.tech.includes(key)) {
      s.tech.push(key);
      s.cash += bonus;
    }
  return market;
}
export function accepts(c: Cell, inDir: number, sku?: SKU) {
  if (c.kind === "dock" || c.kind === "bin") return true;
  if (c.kind === "mine" || c.kind === "node" || c.kind === "generator")
    return false;
  if (c.kind === "belt" || c.kind === "fork") return (inDir + 2) % 4 !== c.dir;
  return (
    inDir === c.dir &&
    (!sku ||
      sku ===
        (
          {
            furnace: "ore",
            press: "plate",
            gate: "part",
            precise: "part",
          } as const
        )[c.kind])
  );
}
const limit = (c: Cell) => (c.kind === "press" || c.kind === "furnace" ? 2 : 1);
export function outputs(c: Cell) {
  return c.kind === "fork" || c.kind === "gate" || c.kind === "precise"
    ? [c.dir, (c.dir + 1) % 4]
    : ["dock", "node", "bin", "generator"].includes(c.kind)
      ? []
      : [c.dir];
}
// Production photographs are taken while the part is physically centered at its gate.
// Synchronous CPU inference finishes outside virtual time. Only its scalar + virtual work persist.
export function observations(s: Factory) {
  return s.cells.flatMap((c, i) =>
    s.version &&
    c?.kind === "gate" &&
    c.input.length &&
    !c.job &&
    !c.out &&
    c.work === 0
      ? [i]
      : [],
  );
}
export function observe(s: Factory, i: number, score: number) {
  const c = s.cells[i];
  if (!c || !Number.isFinite(score) || !observations(s).includes(i))
    throw Error("撮影対象が無効");
  c.job = { remaining: cost.image, score, version: s.version, at: s.tick };
}
export type Dispatch = {
  dock: number;
  sku: SKU;
  cash: number;
  held: boolean;
  pass: boolean;
};
export function advance(s: Factory, receipts?: Dispatch[]) {
  if (observations(s).length) throw Error("ゲートの実入力待ち");
  s.tick++;
  if (s.lot && s.tick - s.lot.start > 180 * HZ) settle(s);
  const { supply, demand, nodes } = grid(s);
  const unit = Math.max(1, demand);
  s.powerRemainder =
    Math.min(s.powerRemainder, unit - 1) + Math.min(unit, supply);
  if (s.powerRemainder < unit) return;
  s.powerRemainder -= unit;
  let budget = 8 * nodes;
  for (const c of s.cells
    .filter((c) => c?.job)
    .sort((a, b) => a!.job!.at - b!.job!.at)) {
    const j = c!.job!,
      use = Math.min(budget, j.remaining);
    budget -= use;
    j.remaining -= use;
  }
  s.training = Math.max(0, s.training - budget);
  const make = (sku: SKU): Cargo => ({
    id: s.next++,
    sku,
    born: s.tick,
    quality: "raw",
    serial: sku === "part" ? ++s.serial : 0,
  });
  for (const c of s.cells) {
    if (!c || c.out) continue;
    const p = c.input[0];
    switch (c.kind) {
      case "mine":
        if (++c.work >= 4) {
          c.out = make("ore");
          s.mined++;
          c.work = 0;
        }
        break;
      case "press":
      case "furnace":
        if (c.input.length === 2 && ++c.work >= (c.kind === "press" ? 6 : 3)) {
          c.input = [];
          c.out = make(c.kind === "press" ? "part" : "plate");
          c.work = 0;
        }
        break;
      case "dock":
        if (p) {
          const market = ship(s, c, p);
          receipts?.push({
            dock: s.cells.indexOf(c),
            sku: p.sku,
            held: market === 0,
            pass: p.quality === "pass",
            cash: market,
          });
          c.input.shift();
        }
        break;
      case "bin":
        if (p) {
          s.discarded[p.sku]++;
          c.input.shift();
        }
        break;
      case "belt":
      case "fork":
        if (p) c.out = c.input.shift()!;
        break;
      case "gate":
      case "precise":
        if (p && ++c.work >= (c.kind === "gate" ? 2 : 20)) {
          const j = c.job;
          const reject =
            c.kind === "precise"
              ? appearance(p).bad
              : j
                ? j.remaining > 0 || j.score >= 0.5
                : false;
          p.quality =
            c.kind === "gate" && !j ? "raw" : reject ? "reject" : "pass";
          if (p.quality === "raw") s.bypassed++;
          if (reject) s.rejected++;
          if (j?.remaining) s.missed++;
          c.out = c.input.shift()!;
          c.job = null;
          c.work = 0;
        }
        break;
    }
  }
  // Propose before committing: one hop per item, rotating priority at every merge.
  const offers = new Map<number, { src: number; d: number }[]>();
  for (const [i, c] of s.cells.entries()) {
    if (!c?.out) continue;
    c.blocked = true;
    let dirs = outputs(c);
    if (c.kind === "fork" && c.branch) dirs.reverse();
    if (c.kind === "gate" || c.kind === "precise")
      dirs = [dirs[c.out.quality === "reject" ? 1 : 0]];
    for (const d of dirs) {
      const t = neighbor(i, d),
        dst = s.cells[t];
      if (
        !dst ||
        !accepts(dst, d, c.out.sku) ||
        dst.out ||
        dst.input.length >= limit(dst)
      )
        continue;
      const list = offers.get(t) ?? [];
      list.push({ src: i, d });
      offers.set(t, list);
      break;
    }
  }
  for (const [t, list] of offers) {
    const dst = s.cells[t]!,
      win = list.find((o) => o.src > dst.last) ?? list[0],
      src = s.cells[win.src]!;
    dst.input.push(src.out!);
    dst.last = win.src;
    dst.entered = s.tick;
    dst.from = (win.d + 2) % 4;
    src.out = null;
    src.blocked = false;
    if (src.kind === "fork") src.branch = Number(win.d === src.dir);
  }
}
