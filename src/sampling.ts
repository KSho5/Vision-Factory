import { SIDE } from "./camera-format";
import { specimen, type Shape } from "./sim";
import type { Samples } from "./ml";
// Separate fixture series, one capture per independently generated individual.
export const splits = [
  [71023, 256],
  [84179, 48],
  [39041, 100],
] as const;
export async function collect(
  shoot: (shape: Shape) => Uint8Array,
  checkpoint: () => Promise<void>,
  progress: (n: number) => void,
) {
  const sets: Samples[] = [];
  let n = 0;
  for (const [seed, count] of splits) {
    const labels: number[] = [],
      rgb = new Uint8Array(count * SIDE * SIDE * 3);
    for (let i = 0; i < count; i++) {
      if (i % 4 === 0) {
        await checkpoint();
        progress(n);
      }
      const item = specimen(seed, i, Boolean(i % 2));
      rgb.set(shoot(item.shape), i * SIDE * SIDE * 3);
      labels.push(Number(item.bad));
      n++;
    }
    sets.push({ rgb, labels });
  }
  progress(n);
  return sets;
}
