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
  key: string,
  artifacts?: io.ModelArtifacts,
  remove = false,
): Promise<io.ModelArtifacts | undefined> {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(
          "models",
          artifacts || remove ? "readwrite" : "readonly",
        ),
        store = tx.objectStore("models");
      const req = remove
        ? store.delete(key)
        : artifacts
          ? store.put(artifacts, key)
          : store.get(key);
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
export const discard = (key: string) => record(key, undefined, true);
export const saveRecord = async (
  artifacts: io.ModelArtifacts,
  key: string = STORE,
) => {
  await record(key, artifacts);
};
export async function loadRecord(key: string = STORE) {
  const r = await record(key);
  if (!r) throw Error("このブラウザに保存モデルはありません");
  return r;
}
