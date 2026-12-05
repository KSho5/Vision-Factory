import * as tf from "@tensorflow/tfjs";
import { SIDE } from "./camera-format";
import { loadRecord, saveRecord } from "./storage";
export type Model = tf.LayersModel;
export const ready = async () => {
  await tf.setBackend("cpu");
  await tf.ready();
};
export const tensorCount = () => tf.memory().numTensors;
export interface Samples {
  rgb: Uint8Array;
  labels: number[];
}
const pixels = (rgb: Uint8Array) =>
  tf.tidy(
    () =>
      tf
        .tensor4d(
          rgb,
          [rgb.length / (SIDE * SIDE * 3), SIDE, SIDE, 3],
          "float32",
        )
        .div(255) as tf.Tensor4D,
  );
// Only interleaved top-down RGB crosses this API: no item, ID, teacher, or simulation state.
export function probability(model: Model, rgb: Uint8Array) {
  return tf.tidy(() => {
    const score = (model.predict(pixels(rgb)) as tf.Tensor).dataSync()[0];
    if (!Number.isFinite(score)) throw Error("推論値が無効です");
    return score;
  });
}
export async function reload() {
  const m = await tf.loadLayersModel(tf.io.fromMemory(await loadRecord()));
  try {
    if (
      m.inputs.length !== 1 ||
      m.inputs[0].shape.slice(1).join() !== [SIDE, SIDE, 3].join() ||
      m.outputs[0].shape.slice(1).join() !== "1"
    )
      throw Error("モデルの形式が異なります");
    probability(m, new Uint8Array(SIDE * SIDE * 3));
    return m;
  } catch (e) {
    m.dispose();
    throw e;
  }
}
export const save = (model: Model) =>
  model.save(
    tf.io.withSaveHandler(async (artifacts) => {
      await saveRecord(artifacts);
      return {
        modelArtifactsInfo: tf.io.getModelArtifactsInfoForJSON(artifacts),
      };
    }),
  );
export function evaluate(model: Model, s: Samples) {
  return tf.tidy(() => {
    const pred = (model.predict(pixels(s.rgb)) as tf.Tensor).dataSync();
    let tn = 0,
      fp = 0,
      tp = 0,
      fn = 0;
    s.labels.forEach((label, i) => {
      if (!Number.isFinite(pred[i])) throw Error("評価値が無効です");
      if (label) {
        if (pred[i] >= 0.5) tp++;
        else fn++;
      } else if (pred[i] >= 0.5) fp++;
      else tn++;
    });
    return { tn, fp, tp, fn, balanced: (tn / (tn + fp) + tp / (tp + fn)) / 2 };
  });
}
export const EPOCHS = 8;
export async function train(
  trainSet: Samples,
  val: Samples,
  test: Samples,
  seed: number,
  checkpoint: () => Promise<void>,
  progress: (epoch: number, loss: number, valLoss: number) => void,
) {
  const m = tf.sequential();
  const init = (k: number) => tf.initializers.glorotUniform({ seed: seed + k });
  m.add(
    tf.layers.conv2d({
      inputShape: [SIDE, SIDE, 3],
      filters: 4,
      kernelSize: 3,
      strides: 2,
      activation: "relu",
      kernelInitializer: init(1),
    }),
  );
  m.add(tf.layers.averagePooling2d({ poolSize: 2 }));
  m.add(tf.layers.flatten());
  m.add(
    tf.layers.dense({
      units: 1,
      activation: "sigmoid",
      kernelInitializer: init(2),
    }),
  );
  const opt = tf.train.adam(0.009);
  m.compile({ optimizer: opt, loss: "binaryCrossentropy" });
  const xs = pixels(trainSet.rgb),
    ys = tf.tensor2d(trainSet.labels, [trainSet.labels.length, 1]);
  const vx = pixels(val.rgb),
    vy = tf.tensor2d(val.labels, [val.labels.length, 1]);
  const weights = () => Array.from(m.layers[0].getWeights()[0].dataSync());
  const before = weights();
  const history: { loss: number; valLoss: number }[] = [];
  try {
    for (let e = 1; e <= EPOCHS; e++) {
      // Keep each fit bounded. Never publish a partial/aborted model.
      await checkpoint();
      const h = await m.fit(xs, ys, {
        epochs: 1,
        batchSize: 16,
        shuffle: false,
        verbose: 0,
        validationData: [vx, vy],
        callbacks: {
          onBatchEnd: async () => {
            try {
              await checkpoint();
            } catch {
              m.stopTraining = true;
            }
          },
        },
      });
      const loss = Number(h.history.loss[0]),
        valLoss = Number(h.history.val_loss[0]);
      history.push({ loss, valLoss });
      progress(e, loss, valLoss);
    }
    await checkpoint();
    const delta = Math.max(...weights().map((v, i) => Math.abs(v - before[i])));
    return {
      model: m,
      metrics: {
        seed,
        history,
        delta,
        validation: evaluate(m, val),
        independent: evaluate(m, test),
      },
    };
  } catch (e) {
    m.dispose();
    throw e;
  } finally {
    tf.dispose([xs, ys, vx, vy]);
    opt.dispose();
  }
}
