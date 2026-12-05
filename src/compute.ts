// Positive integer work units, FIFO inference before residual training work.
export type Cause =
  "model" | "bypass" | "deadline" | "capacity" | "cancel" | "error";
export type Task = "image" | "motion";
export const cost = { image: 16, motion: 32 };
export const trainingCost = (task: Task, samples: number, epochs: number) =>
  3 * cost[task] * samples * epochs;
type Job = {
  remaining: number;
  score?: number;
  cause?: Cause;
  threshold: number;
  version: number;
};
export class Compute {
  power = 1024;
  training = 0;
  jobs = new Map<number, Job>();
  // Admission failures are recorded on the item, not queued.
  constructor(readonly limit = 4) {}
  submit(id: number, work: number, threshold: number, version: number) {
    if (this.jobs.has(id) || this.jobs.size >= this.limit) return false;
    this.jobs.set(id, { remaining: work, threshold, version });
    return true;
  }
  progress() {
    let budget = this.power;
    for (const job of this.jobs.values()) {
      const used = Math.min(budget, job.remaining);
      job.remaining -= used;
      budget -= used;
    }
    this.training = Math.max(0, this.training - budget);
  }
  reply(id: number, score: number) {
    const j = this.jobs.get(id);
    if (!j || j.score !== undefined || j.cause) return false;
    if (Number.isFinite(score)) j.score = score;
    else j.cause = "error";
    return true;
  }
  // A once-only decision. Called after progress for the arrival tick, never on observation.
  take(id: number): { cause: Cause; hold: boolean } | undefined {
    const j = this.jobs.get(id);
    if (!j) throw Error("Missing inspection request");
    const cause = j.remaining ? "deadline" : (j.cause ?? "model");
    if (cause === "model" && j.score === undefined) return;
    this.jobs.delete(id);
    return { cause, hold: cause !== "model" || j.score! >= j.threshold };
  }
}
