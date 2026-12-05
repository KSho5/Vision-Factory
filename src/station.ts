import type { Line, Item } from "./sim";
import { EYE } from "./sim";
import { cost } from "./compute";
import { infer, type Model } from "./ml";

type Observation = {
  model?: Model;
  version: number;
  threshold: number;
  frames: Uint8Array[];
  queued: boolean;
};
// Only the correlator sees item identity. Retain snapshots up to the decision
// point, plus at most one outstanding device read even across replay/cancel.
export class Station {
  private shots = new Map<Item, Observation>();
  private running?: Observation;
  requested = 0;
  processed = 0;
  captured = 0;
  inferenceMs = 0;
  readonly started = performance.now();
  readonly inferenceTimes: number[] = [];
  latest: Uint8Array[] = [];
  private faults = new Map<
    Item,
    { item: Item; error: unknown; retry: () => void }
  >();
  get fault() {
    return this.faults.values().next().value;
  }
  constructor(
    readonly line: Line,
    private predict = infer,
  ) {}
  references(model: Model) {
    return (
      this.running?.model === model ||
      [...this.shots.values()].some((s) => s.model === model)
    );
  }
  capture(
    item: Item,
    model: Model | undefined,
    version: number,
    threshold: number,
    shoot: () => Uint8Array,
    preview: (rgb: Uint8Array, index: number) => void,
  ) {
    const o = this.shots.get(item) ?? {
      model,
      version,
      threshold,
      frames: [],
      queued: false,
    };
    this.shots.set(item, o);
    const take = () => {
      try {
        const rgb = shoot(),
          index = (item.age - EYE) / 2;
        this.captured++;
        o.frames[index] = rgb;
        preview(rgb, index);
        if (item.age < EYE + this.line.dwell) return;
        this.latest = o.frames;
        if (!o.model) item.cause = "bypass";
        else {
          this.requested++;
          if (
            this.line.compute.submit(
              item.id,
              cost[this.line.task],
              o.threshold,
              o.version,
            )
          )
            o.queued = true;
          else item.cause = "capacity";
        }
      } catch (error) {
        this.faults.set(item, { item, error, retry: take });
      }
    };
    take();
    this.pump();
  }
  pump() {
    for (const [p, o] of this.shots)
      if (p.route || p.cause) {
        this.shots.delete(p);
        o.queued = false;
      }
    if (this.running || this.fault) return;
    for (const [item, o] of this.shots) {
      if (!o.queued || !o.model) continue;
      const model = o.model;
      o.queued = false;
      this.running = o;
      const start = performance.now();
      void this.predict(model, o.frames, this.line.task)
        .then((score) => {
          this.processed++;
          this.inferenceMs = performance.now() - start;
          this.inferenceTimes.push(this.inferenceMs);
          if (this.inferenceTimes.length > 256) this.inferenceTimes.shift();
          this.line.compute.reply(item.id, score);
        })
        .catch((error) => {
          if (this.line.compute.jobs.has(item.id))
            this.faults.set(item, {
              item,
              error,
              retry: () => {
                o.queued = true;
              },
            });
        })
        .finally(() => {
          this.running = undefined;
          this.pump();
        });
      break;
    }
  }
  retry() {
    const fault = this.fault;
    if (fault) {
      this.faults.delete(fault.item);
      fault.retry();
    }
    this.pump();
  }
  skip() {
    const item = this.fault?.item ?? this.line.waiting;
    if (item) this.line.cancel(item, this.fault ? "error" : "cancel");
    if (item) this.faults.delete(item);
    this.pump();
  }
  get idle() {
    return !this.running;
  }
}
