import type { io } from "@tensorflow/tfjs";
import { STORE } from "./camera-format";

// Topology and all weight bytes are one structured clone in one transaction.
// Resolve on commit (not request success); an aborted overwrite leaves the prior record intact.
async function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("vision-factory", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("models");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function record(
  artifacts?: io.ModelArtifacts,
): Promise<io.ModelArtifacts | undefined> {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("models", artifacts ? "readwrite" : "readonly"),
        store = tx.objectStore("models");
      const req = artifacts ? store.put(artifacts, STORE) : store.get(STORE);
      tx.oncomplete = () =>
        resolve(
          artifacts ? undefined : (req.result as io.ModelArtifacts | undefined),
        );
      tx.onabort = () =>
        reject(tx.error ?? Error("モデル保存領域の取引が中断されました"));
    });
  } finally {
    db.close();
  }
}
export const saveRecord = async (artifacts: io.ModelArtifacts) => {
  await record(artifacts);
};
export async function loadRecord() {
  const r = await record();
  if (!r) throw Error("このブラウザに保存モデルはありません");
  return r;
}
