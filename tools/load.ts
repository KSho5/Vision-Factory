// Local-only benchmark entry; not imported by the shipped game.
import * as T from "three";
import { World, box, part } from "../src/world";
import { specimen } from "../src/sim";
import { Compute, cost } from "../src/compute";
import { collect } from "../src/sampling";
import * as ml from "../src/ml";
const state = document.querySelector("#state")!,
  button = document.querySelector("button")!,
  out = document.querySelector("pre")!;
const sleep = () => new Promise<void>((r) => setTimeout(r, 0));
const frame = () => new Promise<number>((r) => requestAnimationFrame(r));
const stats = (v: number[]) => {
  v.sort((a, b) => a - b);
  return {
    p50: v[Math.floor(v.length * 0.5)],
    p95: v[Math.floor(v.length * 0.95)],
  };
};
async function measure() {
  const cold = performance.now(),
    world = new World(document.querySelector("canvas")!);
  await ml.ready();
  const sets = await collect(
    (s) => world.capture(s),
    sleep,
    () => {},
  );
  const fit = (
    seed: number,
    check: () => Promise<void>,
    progress: () => void,
  ) => ml.train(sets[0], sets[1], sets[2], seed, check, progress);
  const active = (await fit(31, sleep, () => {})).model;
  const group = new T.Group();
  world.scene.add(group);
  const items: T.Group[] = [],
    positions: number[][] = [];
  for (let i = 0; i < 50; i++) {
    const x = 55 + (i % 5) * 5,
      z = Math.floor(i / 5) * 1.7;
    box(group, x, 0.27, z, 4.75, 0.54, 1.22, "#384c58");
    for (const side of [-0.63, 0.63])
      box(group, x, 0.54, z + side, 4.75, 0.1, 0.07, "#bdc5bf");
    box(group, x, 1, z - 0.75, 0.17, 1.94, 0.19, "#567680");
    box(group, x, 1.88, z - 0.35, 0.42, 0.2, 0.98, "#d8e1de");
    for (let k = 0; k < 4; k++) {
      const p = part(specimen(0xab73, 4 * i + k).shape);
      p.position.set(x + (k - 1) * 1.12, 0.549, z);
      group.add(p);
      items.push(p);
    }
    if (i % 13 === 0) positions.push([x, z]);
  }
  world.pan.set(65, 0, 7.65);
  world.zoom = 0.51;
  world.draw();
  const gl = world.renderer.getContext(),
    ext = gl.getExtension("WEBGL_debug_renderer_info");
  const platform = {
    userAgent: navigator.userAgent,
    resolution: [innerWidth, innerHeight],
    drawingBuffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
    renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null,
    backend: "tfjs CPU",
  };
  const coldMs = performance.now() - cold;
  for (let i = 0; i < 30; i++) {
    await frame();
    world.draw();
  }
  const windows = [];
  for (const joint of [false, true]) {
    let epochs = 0,
      completedFits = 0,
      stop = false,
      startedFits = 0,
      fitMs: number[] = [],
      completed = 0,
      requested = 0,
      captures = 0,
      deadline = 0,
      maxQueue = 0,
      ticks = 0,
      waitMs = 0,
      waiting = false;
    const c = new Compute();
    const tensorsBefore = ml.tensorCount();
    const trainer = async () => {
      while (!stop) {
        const t = performance.now();
        startedFits++;
        try {
          const r = await fit(
            31 + completedFits,
            async () => {
              await sleep();
              if (stop) throw Error("end");
            },
            () => epochs++,
          );
          r.model.dispose();
          fitMs.push(performance.now() - t);
          completedFits++;
        } catch (e) {
          if (!stop) throw e;
        }
      }
    };
    const pending = new Set<Promise<void>>();
    const durations: number[] = [],
      inference: number[] = [];
    const due = new Map<number, number>();
    let prev = await frame(),
      start = prev,
      carry = 0;
    const training = joint ? trainer() : Promise.resolve();
    let now = prev;
    try {
      while (now - start < 60000) {
        now = await frame();
        const dt = now - prev;
        prev = now;
        durations.push(dt);
        if (document.hidden)
          throw Error("タブが非表示になりました。再測定してください");
        if (waiting) waitMs += dt;
        else carry += dt;
        while (carry >= 50 || waiting) {
          if (!waiting) {
            ticks++;
            carry -= 50;
            c.progress();
          }
          waiting = false;
          for (const [id, t] of due) {
            if (t !== ticks) continue;
            const r = c.take(id);
            if (!r) {
              waiting = true;
              break;
            }
            if (r.cause === "deadline") deadline++;
            due.delete(id);
          }
          if (waiting) break;
          if (joint && ticks % 20 === 0)
            for (const [x, z] of positions) {
              const id = requested++;
              if (!c.submit(id, cost.image, 0.5, 1))
                throw Error("unexpected benchmark saturation");
              const rgb = world.captureAt(x, z);
              captures++;
              const t = performance.now();
              const p = ml
                .infer(active, [rgb], "image")
                .then((s) => {
                  inference.push(performance.now() - t);
                  completed++;
                  c.reply(id, s);
                })
                .finally(() => pending.delete(p));
              pending.add(p);
              due.set(id, ticks + 10);
            }
          maxQueue = Math.max(maxQueue, c.jobs.size);
        }
        items.forEach((p, i) => (p.rotation.y = ticks * 0.03 + i));
        world.draw();
        state.textContent = `${joint ? "同時実行" : "描画のみ"} · ${Math.floor((now - start) / 1000)}/60 秒`;
      }
    } finally {
      stop = true;
    }
    const cancelStart = performance.now(),
      processedAtEnd = completed;
    await training;
    await Promise.all(pending);
    const wallSeconds = (now - start) / 1000;
    windows.push({
      joint,
      wallSeconds,
      factorySeconds: ticks / 20,
      wallPerFactory: wallSeconds / (ticks / 20),
      fps: durations.length / wallSeconds,
      frameMs: stats(durations),
      inferMs: stats(inference),
      requested,
      captures,
      processedAtEnd,
      processedAfterDrain: completed,
      virtualInFlight: due.size,
      maxQueue,
      deadline,
      waitMs,
      stopFraction: waitMs / (now - start),
      epochs,
      completedFits,
      startedFits,
      fitMs: stats(fitMs),
      drainCancelMs: performance.now() - cancelStart,
      tensorsBefore,
      tensorsAfter: ml.tensorCount(),
    });
  }
  active.dispose();
  world.renderer.dispose();
  return {
    platform,
    coldMs,
    equipment: 50,
    items: 200,
    cameraHz: 1,
    views: positions.length,
    windows,
  };
}
button.onclick = async () => {
  button.disabled = true;
  state.textContent = "初期化中";
  try {
    const r = await measure();
    out.textContent = JSON.stringify(r, null, 2);
    const a = document.querySelector<HTMLAnchorElement>("#save")!;
    a.hidden = false;
    a.href = URL.createObjectURL(
      new Blob([out.textContent], { type: "application/json" }),
    );
    a.download = "vf-load.json";
    state.textContent = "完了";
  } catch (e) {
    out.textContent = String(e);
    state.textContent = "失敗";
  }
};
