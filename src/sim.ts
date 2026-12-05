import { Compute, type Task, type Cause } from "./compute";
export const FRAME_TICKS = [0, 2, 4, 6] as const;
export const DWELL = 6;
export const spin = (phase: number, reverse: boolean, elapsed: number) =>
  phase + ((reverse ? -1 : 1) * elapsed * Math.PI) / 16;
// One object per seed/index; appearance is the only observation exposed to the renderer.
export function noise(seed: number, i: number) {
  let x = Math.imul(i + 1, 0x9e3779b1) ^ seed;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 2 ** 32;
}
export function specimen(seed: number, i: number, teacher?: boolean) {
  const bad = teacher ?? noise(seed, i * 5) < 0.29;
  return {
    bad,
    shape: {
      plug: !bad,
      angle: noise(seed, i * 5 + 1) * Math.PI,
      size: 0.9 + noise(seed, i * 5 + 2) * 0.16,
      offset: (noise(seed, i * 5 + 3) - 0.5) * 0.12,
      finish: noise(seed, i * 5 + 4),
    },
  };
}
export type Shape = ReturnType<typeof specimen>["shape"];
export const EYE = 32,
  FORK = 42,
  EXIT = 67,
  PERIOD = 9,
  LOT = 24;
export type Item = ReturnType<typeof specimen> & {
  id: number;
  age: number;
  rotor?: boolean;
  angle?: number;
  cause?: Cause;
  version?: number;
  score?: number;
  route?: "ship" | "hold" | "bypass";
};
export const empty = () => ({
  good: 0,
  leak: 0,
  falseHold: 0,
  caught: 0,
  unknown: 0,
  total: 0,
  deadline: 0,
  capacity: 0,
  cancel: 0,
  error: 0,
});
export type Counts = ReturnType<typeof empty>;
function audit(c: Counts, item: Item, route: Item["route"]) {
  if (!route) throw Error("Missing routing decision");
  c.total++;
  if (
    route === "hold" &&
    item.cause &&
    item.cause !== "model" &&
    item.cause !== "bypass"
  ) {
    c[item.cause]++;
    return;
  }
  if (route === "bypass") c.unknown++;
  c[
    route === "hold"
      ? item.bad
        ? "caught"
        : "falseHold"
      : item.bad
        ? "leak"
        : "good"
  ]++;
}
export class Line {
  constructor(readonly task: Task = "image") {}
  compute = new Compute();
  get dwell() {
    return this.task === "motion" ? DWELL : 0;
  }
  get fork() {
    return FORK + this.dwell;
  }
  get waiting() {
    return this.items.find((p) => p.age === this.fork && !p.route);
  }
  settle(p: Item) {
    if (p.age !== this.fork || p.route) return;
    const job = this.compute.jobs.get(p.id);
    const result = p.cause
      ? { cause: p.cause, hold: p.cause !== "bypass" }
      : this.compute.take(p.id);
    if (result) {
      p.version = job?.version;
      p.score = result.cause === "model" ? job?.score : undefined;
      p.cause = result.cause;
      p.route =
        result.cause === "bypass" ? "bypass" : result.hold ? "hold" : "ship";
    }
  }
  cancel(p: Item, reason: "cancel" | "error") {
    if (p.route || !this.items.includes(p)) return;
    this.compute.jobs.delete(p.id);
    p.cause = reason;
    this.settle(p);
  }
  tick = 0;
  next = 0;
  items: Item[] = [];
  paused = false;
  all = empty();
  current = empty();
  bypass = empty();
  first = 0;
  startTick = 0;
  endTick = 0;
  newLot() {
    this.first = this.next;
    this.startTick = this.tick;
    this.endTick = 0;
    this.current = empty();
    this.bypass = empty();
  }
  get admitted() {
    return Math.min(LOT, this.next - this.first);
  }
  step() {
    if (this.paused) return;
    const waiting = this.waiting;
    if (waiting) {
      this.settle(waiting);
      if (!waiting.route) return;
    }
    this.compute.progress();
    if (this.tick++ % (this.dwell ? PERIOD * 2 : PERIOD) === 0) {
      const id = this.next++;
      const part = specimen(0x51a72, id);
      if (this.dwell) {
        part.shape.plug = true;
        part.shape.angle *= 2;
      }
      this.items.push({ id, age: 0, rotor: !!this.dwell, ...part });
    }
    let capture: Item | undefined;
    for (const p of this.items) {
      p.age++;
      if (p.rotor)
        p.angle = spin(
          p.shape.angle,
          p.bad,
          Math.max(0, Math.min(this.dwell, p.age - EYE)),
        );
      if (p.age >= EYE && p.age <= EYE + this.dwell && (p.age - EYE) % 2 === 0)
        capture = p;
      if (p.age === this.fork) this.settle(p);
      if (p.age !== EXIT + this.dwell) continue;
      audit(this.all, p, p.route);
      // Matched counterfactual: bypass every member of the exact same cohort.
      // Both arms have identical transit ticks, no discards, buffering or early exits.
      if (p.id >= this.first && p.id < this.first + LOT) {
        audit(this.current, p, p.route);
        audit(this.bypass, p, "bypass");
        this.endTick = this.tick;
      }
    }
    this.items = this.items.filter((p) => p.age < EXIT + this.dwell);
    return capture;
  }
}
