import { io } from "@tensorflow/tfjs";
import { record } from "./storage";
import { reload, probability, type Model } from "./ml";
import { W, H, catalogue, type Factory } from "./factory";
const KEY = "yard.image.rgb24.cnn.v1";
export type Slot = {
  state: Factory;
  model?: io.ModelArtifacts;
  at: string;
  retrain: boolean;
};
export async function verified(model: Model, rgb: Uint8Array) {
  let data: io.ModelArtifacts | undefined;
  await model.save(
    io.withSaveHandler(async (a) => {
      data = a;
      return { modelArtifactsInfo: io.getModelArtifactsInfoForJSON(a) };
    }),
  );
  if (!data) throw Error("重みを取得できません");
  const clone = await reload("image", data);
  try {
    if (Math.abs(probability(model, rgb) - probability(clone, rgb)) > 1e-5)
      throw Error("重みの照合に失敗");
  } finally {
    clone.dispose();
  }
  return data;
}
export const saveSlot = (
  s: Factory,
  model: Slot["model"],
  retrain: boolean,
) => {
  if (!!s.version !== !!model) throw Error("モデル参照が不整合です");
  const slot: Slot = {
    state: structuredClone(s),
    model,
    retrain,
    at: new Date().toISOString(),
  };
  return record(KEY, slot);
};
export async function readSlot() {
  const a = await record<Slot>(KEY);
  if (!a) return;
  const s = a.state;
  if (
    s?.format !== 1 ||
    s.cells.length !== W * H ||
    !Number.isSafeInteger(s.cash) ||
    s.cash < 0 ||
    s.cells.some(
      (c) => c && (!(c.kind in catalogue) || !Array.isArray(c.input)),
    ) ||
    !!s.version !== !!a.model
  )
    throw Error("セーブの形式を確認できません");
  return a;
}
