import { probability, type Model } from "./ml";
import type { Line } from "./sim";

// Synchronous, one capture per decision in 0A. IDs correlate the observation
// to the waiting item but never enter the prediction tensor.
export function inspect(
  line: Line,
  id: number,
  rgb: Uint8Array,
  model: Model | undefined,
  threshold: number,
) {
  const score = model ? probability(model, rgb) : null;
  if (!line.decide(id, score, threshold))
    throw Error("対象物品が撮影位置にありません");
  return score;
}
