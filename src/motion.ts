// Ordered angular correlations of the observed rotor's cyan vane. No geometry,
// phase, item identity or direction is available to these functions.
import * as tf from "@tensorflow/tfjs";
import { SIDE } from "./camera-format";
import { FRAME_TICKS, specimen, spin, type Shape } from "./sim";
const BINS = 16;
const bins = Array.from(
  { length: SIDE * SIDE },
  (_, i) =>
    Math.floor(
      (Math.atan2(
        Math.floor(i / SIDE) + 0.5 - SIDE / 2,
        (i % SIDE) + 0.5 - SIDE / 2,
      ) /
        (2 * Math.PI) +
        1) *
        BINS,
    ) % BINS,
);
function angular(rgb: Uint8Array) {
  const h = new Array<number>(BINS).fill(0);
  let sum = 0;
  bins.forEach((b, i) => {
    const j = i * 3,
      w = Math.max(0, Math.min(rgb[j + 1], rgb[j + 2]) - rgb[j] - 20);
    h[b] += w;
    sum += w;
  });
  return h.map((x) => x / Math.max(1, sum));
}
function correlate(frames: number[][]) {
  const x = new Array<number>(BINS).fill(0);
  for (let t = 1; t < frames.length; t++)
    for (let k = 0; k < BINS; k++)
      for (let b = 0; b < BINS; b++)
        x[k] += frames[t - 1][b] * frames[t][(b + k) % BINS];
  return x;
}
export const motionInput = (frames: Uint8Array[]) =>
  tf.tensor2d([correlate(frames.map(angular))]);
export function motionScore(m: tf.LayersModel, frames: Uint8Array[]) {
  if (frames.length !== FRAME_TICKS.length) throw Error("クリップが不完全です");
  const s = tf.tidy(
    () => (m.predict(motionInput(frames)) as tf.Tensor).dataSync()[0],
  );
  if (!Number.isFinite(s)) throw Error("動画スコアが無効です");
  return s;
}
export async function trainMotion(
  shoot: (s: Shape) => Uint8Array,
  seed: number,
  checkpoint: () => Promise<void>,
  progress: (s: string, n: number) => void,
) {
  const start = performance.now();
  const sets = [];
  for (const [series, pairs] of [
    [71024, 64],
    [84180, 12],
    [39042, 50],
  ]) {
    const ordered: number[][] = [],
      single: number[][] = [],
      reversed: number[][] = [],
      labels: number[] = [],
      classic: number[] = [];
    for (let i = 0; i < pairs; i++) {
      await checkpoint();
      progress(
        `回転試験台で撮影中 · 系列 ${sets.length + 1}/3 · ${i + 1}/${pairs}`,
        (sets.length + i / pairs) * 22,
      );
      const s = specimen(series, i, false).shape;
      // Matched initial state, stratified full-circle phase. BOTH directions are rendered.
      const phase = ((i + s.angle / Math.PI) * 2 * Math.PI) / pairs;
      for (const reverse of [false, true]) {
        const frames = FRAME_TICKS.map((t) =>
          angular(shoot({ ...s, angle: spin(phase, reverse, t) })),
        );
        const features = correlate(frames);
        labels.push(+reverse);
        single.push(frames[0]);
        ordered.push(features);
        reversed.push(correlate([...frames].reverse()));
        // Peak signed angular displacement, no learned parameters.
        const peak = features.indexOf(Math.max(...features));
        classic.push(+(peak > 0 && peak < BINS / 2));
      }
    }
    sets.push({ ordered, single, reversed, labels, classic });
  }
  const collectionMs = performance.now() - start;
  const [train, val, test] = sets;
  const assess = (scores: number[], labels: number[]) => {
    let tn = 0,
      tp = 0,
      fn = 0,
      fp = 0;
    labels.forEach((l, i) => {
      if (scores[i] >= 0.5) {
        if (l) tp++;
        else fp++;
      } else if (l) fn++;
      else tn++;
    });
    return { tn, tp, fn, fp, balanced: (tp / (tp + fn) + tn / (tn + fp)) / 2 };
  };
  const results = [];
  for (const feature of ["single", "ordered"] as const) {
    const m = tf.sequential();
    m.add(
      tf.layers.dense({
        inputShape: [BINS],
        units: 1,
        activation: "sigmoid",
        kernelInitializer: tf.initializers.glorotUniform({ seed }),
      }),
    );
    const opt = tf.train.adam(0.08);
    m.compile({ optimizer: opt, loss: "binaryCrossentropy" });
    const xs = tf.tensor2d(train[feature]),
      ys = tf.tensor2d(train.labels, [train.labels.length, 1]);
    const initial = Array.from(m.layers[0].getWeights()[0].dataSync());
    try {
      for (let e = 0; e < 8; e++) {
        await checkpoint();
        await m.fit(xs, ys, {
          epochs: 1,
          batchSize: 32,
          shuffle: false,
          verbose: 0,
        });
        progress(
          `${feature === "single" ? "単一画像" : "順序保持"}モデル 学習中 ${e + 1}/8`,
          65 + (feature === "single" ? 0 : 16) + 2 * (e + 1),
        );
      }
      const predict = (f: number[][]) =>
        tf.tidy(() =>
          Array.from((m.predict(tf.tensor2d(f)) as tf.Tensor).dataSync()),
        );
      const scores = predict(test[feature]);
      results.push(assess(scores, test.labels));
      if (feature === "ordered") {
        const flip = predict(test.reversed);
        return {
          model: m,
          metrics: {
            seed,
            delta: Math.max(
              ...Array.from(m.layers[0].getWeights()[0].dataSync(), (v, i) =>
                Math.abs(v - initial[i]),
              ),
            ),
            collectionMs,
            validation: assess(predict(val.ordered), val.labels),
            independent: results[1],
            single: results[0],
            classic: assess(test.classic, test.labels),
            flipped: flip.filter((s, i) => s >= 0.5 !== scores[i] >= 0.5)
              .length,
            clips: sets.map((s) => s.labels.length),
            framesPerClip: FRAME_TICKS.length,
          },
        };
      }
    } catch (e) {
      m.dispose();
      throw e;
    } finally {
      xs.dispose();
      ys.dispose();
      opt.dispose();
    }
    m.dispose();
  }
  throw Error("動画学習に失敗");
}
