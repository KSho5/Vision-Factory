// A structural walk, not a simulation: a full belt remains connected. Stop at
// each machine so a recipe (and each inspection outlet) is checked separately.
import {
  accepts,
  neighbor,
  outputs,
  type Factory,
  type SKU,
  type Kind,
} from "./factory";
export type Port = { i: number; d: number; from: number };
export function leg(s: Factory, from: number, d: number, sku: SKU) {
  const queue: Port[] = [{ from, d, i: neighbor(from, d) }],
    seen = new Set<string>();
  const belts: Port[] = [],
    ends: Port[] = [],
    faults: Port[] = [];
  for (let n = 0; n < queue.length; n++) {
    const p = queue[n],
      c = s.cells[p.i],
      key = `${p.i}/${p.d}`;
    if (!c || !accepts(c, p.d, sku)) {
      faults.push(p);
      continue;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    if (c.kind !== "belt" && c.kind !== "fork") {
      ends.push(p);
      continue;
    }
    belts.push(p);
    for (const dir of outputs(c))
      queue.push({ from: p.i, d: dir, i: neighbor(p.i, dir) });
  }
  return { belts, ends, faults };
}
export function lines(s: Factory, sources: number[], sku: SKU) {
  return sources.map((i) => ({ i, ...leg(s, i, s.cells[i]!.dir, sku) }));
}
export const endsOf = (
  s: Factory,
  ls: ReturnType<typeof lines>,
  ...k: Kind[]
) => [
  ...new Set(
    ls.flatMap((l) =>
      l.ends.filter((e) => k.includes(s.cells[e.i]!.kind)).map((e) => e.i),
    ),
  ),
];
// Look for a short parallel bay beside a working straight plate belt. Build
// the new route before turning its feed. A working free-form route wins first.
export function bay(s: Factory, plates: ReturnType<typeof lines>) {
  const plans = [];
  for (const line of plates)
    for (const p of line.belts) {
      if (s.cells[p.i]?.kind !== "belt") continue;
      const d = p.d,
        side = (d + 1) % 4,
        back = (d + 3) % 4,
        feed = p.i;
      const corner = neighbor(feed, side),
        press = neighbor(corner, d),
        lane = neighbor(press, d),
        turn = neighbor(lane, d),
        merge = neighbor(turn, back);
      if ([corner, press, lane, turn, merge].some((i) => i < 0)) continue;
      if (
        !s.cells[merge] ||
        !accepts(s.cells[merge]!, back, "part") ||
        !(
          s.cells[merge]!.kind === "dock" ||
          (s.cells[merge]!.kind === "belt" &&
            leg(s, merge, s.cells[merge]!.dir, "part").ends.some(
              (e) => s.cells[e.i]?.kind === "dock",
            ))
        )
      )
        continue;
      const steps = [
        { i: press, k: "press", d },
        { i: corner, k: "belt", d },
        { i: lane, k: "belt", d },
        { i: turn, k: "belt", d: back },
        { i: feed, k: "belt", d: side },
      ] as const;
      if (steps.some(({ i, k }) => s.cells[i] && s.cells[i]!.kind !== k))
        continue;
      const existing = steps.slice(0, 4).filter(({ i }) => s.cells[i]).length;
      if (!existing && !line.ends.some((e) => s.cells[e.i]?.kind === "dock"))
        continue;
      plans.push({ steps, existing });
    }
  return plans
    .sort((a, b) => b.existing - a.existing)[0]
    ?.steps.find(
      ({ i, k, d }) => s.cells[i]?.kind !== k || s.cells[i]?.dir !== d,
    );
}
