import "./style.css";
import { inspect } from "./inspection";
import { Line, LOT, EYE, type Counts } from "./sim";
import { World } from "./world";
import * as ml from "./ml";
import { SIDE } from "./camera-format";
import { collect } from "./sampling";
const el = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const button = (id: string) => el<HTMLButtonElement>(id);
const message = (s: string) => (el("job").textContent = s);
const error = (e: unknown) =>
  (el("error").textContent = e instanceof Error ? e.message : String(e));
const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
async function boot() {
  const world = new World(el("world")),
    line = new Line();
  await ml.ready();
  let active: ml.Model | undefined,
    candidate: ml.Model | undefined,
    version = 0,
    run = 0,
    busy = false;
  let abort: AbortController | undefined,
    latest = new Uint8Array(SIDE * SIDE * 3),
    threshold = 0.5;
  let report: Record<string, unknown> = {},
    lastInferenceMs = 0,
    technical = false;
  const setProgress = (v: number) =>
    (el<HTMLProgressElement>("progress").value = v);
  function buttons() {
    button("train").disabled = button("load").disabled = busy;
    button("deploy").disabled = busy || !candidate;
    button("cancel").hidden = !abort;
  }
  function switchModel(model: ml.Model) {
    active?.dispose();
    active = model;
    report = { ...model.getUserDefinedMetadata() };
    version++;
    line.newLot();
    el("mode").textContent = `● 検査運転 v${version}`;
  }
  function lock() {
    busy = true;
    error("");
    buttons();
  }
  function unlock() {
    busy = false;
    abort = undefined;
    buttons();
  }
  button("train").onclick = async () => {
    if (busy) return;
    const ctrl = new AbortController();
    abort = ctrl;
    lock();
    const seed = 31 + run++;
    candidate?.dispose();
    candidate = undefined;
    const checkpoint = async () => {
      await sleep(0);
      while ((line.paused || document.hidden) && !ctrl.signal.aborted)
        await sleep(40);
      ctrl.signal.throwIfAborted();
    };
    try {
      const start = performance.now();
      const sets = await collect(
        (shape) => world.capture(shape),
        checkpoint,
        (n) => {
          message(`試験台で撮影中 ${n} / 404`);
          setProgress((n / 404) * 35);
        },
      );
      const fitStart = performance.now();
      message("CNN 学習中 0 / 8");
      const result = await ml.train(
        sets[0],
        sets[1],
        sets[2],
        seed,
        checkpoint,
        (epoch, loss) => {
          message(`CNN 学習中 ${epoch} / 8 · 損失 ${loss.toFixed(3)}`);
          setProgress(35 + (epoch / 8) * 65);
        },
      );
      candidate = result.model;
      candidate.setUserDefinedMetadata({
        ...result.metrics,
        generateMs: fitStart - start,
        trainEvaluateMs: performance.now() - fitStart,
      });
      const m = result.metrics.independent;
      message(
        `独立評価：良品通過 ${m.tn}/50・不良検出 ${m.tp}/50。候補を配備できます。`,
      );
    } catch (e) {
      setProgress(0);
      message(
        ctrl.signal.aborted
          ? "取り消しました。現行ラインは変更していません。"
          : "学習失敗。再実行できます。",
      );
      if (!ctrl.signal.aborted) error(e);
    } finally {
      unlock();
    }
  };
  button("cancel").onclick = () => abort?.abort();
  button("deploy").onclick = async () => {
    if (busy || !candidate) return;
    lock();
    let restored: ml.Model | undefined;
    try {
      const probe = latest.slice(),
        before = ml.probability(candidate, probe);
      await ml.save(candidate);
      restored = await ml.reload();
      const diff = Math.abs(ml.probability(restored, probe) - before);
      if (diff > 1e-5) throw Error("保存照合に失敗");
      switchModel(restored);
      report.reloadDifference = diff;
      restored = undefined;
      candidate.dispose();
      candidate = undefined;
      message("保存・配備完了。新しい24個の到着先を比較します。");
    } catch (e) {
      error(e);
      message("配備失敗。現行ラインと候補を維持しました。");
    } finally {
      restored?.dispose();
      unlock();
    }
  };
  button("load").onclick = async () => {
    if (busy) return;
    lock();
    try {
      switchModel(await ml.reload());
      message("保存モデルを配備しました。");
    } catch (e) {
      error(e);
      message("読込失敗。保存済みモデルがあるか確認してください。");
    } finally {
      unlock();
    }
  };
  el<HTMLInputElement>("threshold").oninput = (e) => {
    threshold = Number((e.target as HTMLInputElement).value);
    el("value").textContent = threshold.toFixed(2);
    line.newLot();
  };
  button("newLot").onclick = () => line.newLot();
  button("export").onclick = () => {
    const file = new Blob([el("report").textContent || "{}"], {
      type: "application/json",
    });
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = "inspection-lot.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const ctx = el<HTMLCanvasElement>("rgb").getContext("2d")!;
  function observe(item: NonNullable<ReturnType<Line["step"]>>) {
    world.sync(line.items);
    const rgb = world.capture();
    latest.set(rgb);
    const image = ctx.createImageData(SIDE, SIDE);
    for (let i = 0; i < SIDE * SIDE; i++) {
      image.data.set(rgb.subarray(i * 3, i * 3 + 3), i * 4);
      image.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    const start = performance.now(),
      p = inspect(line, item.id, rgb, active, threshold);
    if (active) lastInferenceMs = performance.now() - start;
    el("last").textContent =
      `#${item.id} · tick ${line.tick} / ` +
      (p === null
        ? "未検査で通過"
        : `不良 ${(p * 100).toFixed(1)}% → ${item.route === "hold" ? "隔離" : "通過"}`);
  }
  function pause(v: boolean) {
    line.paused = v;
    button("pause").textContent = v ? "▶ 運転再開" : "Ⅱ 一時停止";
  }
  button("pause").onclick = () => {
    if (technical) {
      try {
        const waiting = line.items.find((p) => !p.route && p.age === EYE);
        if (waiting) observe(waiting);
        technical = false;
        error("");
      } catch (e) {
        error(e);
        return;
      }
    }
    pause(!line.paused);
  };
  document.addEventListener("keydown", (e) => {
    if (e.code === "Space" && e.target === document.body) {
      e.preventDefault();
      button("pause").click();
    }
  });
  button("home").onclick = () => {
    world.pan.set(0, 0, 1);
    world.zoom = 1;
  };
  const pins = [
    [-6.25, 0, "01 製造"],
    [0, 0, "02 撮影"],
    [6.25, 0, "出荷 →"],
    [2, 3.55, "↓ 隔離"],
  ] as const;
  const markers = pins.map(([, , s]) => {
    const tag = document.createElement("span");
    tag.className = "pin";
    tag.textContent = s;
    el("pins").append(tag);
    return tag;
  });
  const fields: [keyof Counts, string][] = [
    ["good", "出荷良品"],
    ["leak", "不良流出"],
    ["falseHold", "良品隔離"],
    ["caught", "不良隔離"],
    ["unknown", "未判定（通過）"],
    ["total", "処理個数"],
  ];
  function stats() {
    el("stats").innerHTML = fields
      .map(
        ([key, label]) =>
          `<tr><th>${label}</th><td>${line.bypass[key]}</td><td>${line.current[key]}</td></tr>`,
      )
      .join("");
    const c = line.current,
      shipped = c.good + c.leak,
      ticks = (c.total === LOT ? line.endTick : line.tick) - line.startTick;
    const perSecond = ticks ? (20 * c.total) / ticks : 0;
    el("lot").textContent =
      `投入 ${line.admitted} · 搬送中 ${line.admitted - c.total} · 同一窓 ${(ticks / 20).toFixed(1)} 工場秒（${perSecond.toFixed(2)}個/秒） · 出荷良品率 ${shipped ? ((100 * c.good) / shipped).toFixed(0) + "%" : "—"}`;
    el("report").textContent = JSON.stringify(
      {
        ...report,
        modelVersion: version,
        threshold,
        candidate: candidate?.getUserDefinedMetadata() ?? null,
        tensors: ml.tensorCount(),
        inferenceMs: lastInferenceMs,
        lotFirst: line.first,
        ticks,
        admitted: line.admitted,
        perFactorySecond: perSecond,
        bypass: line.bypass,
        line: c,
        lifetime: line.all,
      },
      null,
      2,
    );
  }
  let prev = performance.now(),
    carry = 0,
    lastUI = 0;
  function frame(now: number) {
    const dt = Math.min(100, now - prev);
    prev = now;
    if (!document.hidden && !line.paused) {
      carry += dt;
      while (carry >= 50) {
        carry -= 50;
        const item = line.step();
        if (item)
          try {
            observe(item);
          } catch (e) {
            technical = true;
            pause(true);
            error(`撮影・推論失敗。再開で再試行: ${e}`);
            break;
          }
      }
    } else carry = 0;
    world.sync(line.items);
    world.draw();
    pins.forEach(([x, z], i) => {
      const [left, top] = world.marker(x, z);
      markers[i].style.left = `${left}%`;
      markers[i].style.top = `${top}%`;
    });
    if (now - lastUI > 160) {
      stats();
      lastUI = now;
    }
    requestAnimationFrame(frame);
  }
  buttons();
  message("未検査では、欠品もそのまま出荷されます。");
  requestAnimationFrame(frame);
}
boot().catch((e) => {
  error(e);
  message("起動できませんでした。WebGL2 対応ブラウザを確認してください。");
});
