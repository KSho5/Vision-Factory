import "./style.css";
import { trainingCost, type Task } from "./compute";
import { Station } from "./station";
import { trainMotion } from "./motion";
import { Line, LOT, type Counts } from "./sim";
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
  document.body.replaceChildren(
    document
      .querySelector<HTMLTemplateElement>("#lab-ui")!
      .content.cloneNode(true),
  );
  const task: Task =
    new URLSearchParams(location.search).get("line") === "motion"
      ? "motion"
      : "image";
  const video = task === "motion",
    world = new World(el("world"));
  let line = new Line(task);
  document
    .querySelector(`nav a[href="?line=${task}"]`)
    ?.setAttribute("aria-current", "page");
  if (video) {
    world.installSpinBed();
    document.querySelector(".brief small")!.textContent = "OPERATIONS  /  02";
    document.querySelector("aside > small")!.textContent =
      "MOTION STATION  /  CAM 02";
    document.querySelector("h1")!.textContent = "逆回転を出荷前に止めよう";
    document.querySelector(".brief p")!.textContent =
      "試験台で回転方向を撮影。計算が間に合えば、正転品を出荷できます。";
    el("hint").textContent =
      "同じ外観の正転・逆転を4枚ずつ撮影し、時間順で見分けます。";
    el("strip").hidden = false;
  }
  let station = new Station(line),
    replayPending = false;
  const retired = new Set<ml.Model>();
  const release = () => {
    for (const m of retired)
      if (!station.references(m)) {
        m.dispose();
        retired.delete(m);
      }
  };
  const emptyClip = Array(4).fill(new Uint8Array(SIDE * SIDE * 3));
  await ml.ready();
  let active: ml.Model | undefined,
    candidate: ml.Model | undefined,
    version = 0,
    run = 0,
    busy = false;
  let abort: AbortController | undefined,
    threshold = 0.5;
  let report: Record<string, unknown> = {};
  const setProgress = (v: number) =>
    (el<HTMLProgressElement>("progress").value = v);
  function buttons() {
    button("train").disabled = button("load").disabled = busy || replayPending;
    button("deploy").disabled = busy || replayPending || !candidate;
    button("cancel").hidden = !abort;
  }
  function switchModel(model: ml.Model) {
    if (active) retired.add(active);
    release();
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
      line.compute.training = trainingCost(task, video ? 128 * 2 : 256, 8);
      let fitStart = start;
      const result = video
        ? await trainMotion(
            (s) => world.capture(s, true),
            seed,
            checkpoint,
            (s, n) => {
              message(s);
              setProgress(n);
            },
          )
        : await (async () => {
            const sets = await collect(
              (shape) => world.capture(shape),
              checkpoint,
              (n) => {
                message(`試験台で撮影中 ${n} / 404`);
                setProgress((n / 404) * 35);
              },
            );
            fitStart = performance.now();
            message("CNN 学習中 0 / 8");
            return ml.train(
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
          })();
      const realDone = performance.now();
      if ("collectionMs" in result.metrics)
        fitStart = start + result.metrics.collectionMs;
      try {
        while (line.compute.training > 0) {
          message(`実学習完了 · 仮想計算 残り ${line.compute.training}`);
          await checkpoint();
          await sleep(40);
        }
        ctrl.signal.throwIfAborted();
      } catch (e) {
        result.model.dispose();
        throw e;
      }
      candidate = result.model;
      candidate.setUserDefinedMetadata({
        ...result.metrics,
        generateMs: fitStart - start,
        trainEvaluateMs: realDone - fitStart,
        virtualWaitMs: performance.now() - realDone,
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
      line.compute.training = 0;
      unlock();
    }
  };
  button("cancel").onclick = () => abort?.abort();
  button("deploy").onclick = async () => {
    if (busy || !candidate) return;
    lock();
    let restored: ml.Model | undefined;
    try {
      const saved = await ml.verifiedSave(
        candidate,
        task,
        station.latest.length ? station.latest : emptyClip,
      );
      restored = saved.restored;
      const diff = saved.diff;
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
      switchModel(await ml.reload(task));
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
  el<HTMLSelectElement>("power").onchange = (e) => {
    line.compute.power = Number((e.target as HTMLSelectElement).value);
    line.newLot();
  };
  button("replay").onclick = () => {
    if (busy) return;
    // Queue the click even between predict() and data(). Never silently keep
    // the old cohort because of the device's wall-clock completion phase.
    replayPending = true;
    buttons();
  };
  function restart() {
    replayPending = false;
    const power = line.compute.power;
    line = new Line(task);
    line.compute.power = power;
    world.sync([]);
    station = new Station(line);
    release();
    pause(false);
    error("");
    button("skip").hidden = true;
    buttons();
    stats();
  }
  const ctx = el<HTMLCanvasElement>("rgb").getContext("2d")!;
  function observe(item: NonNullable<ReturnType<Line["step"]>>) {
    world.sync(line.items);
    station.capture(
      item,
      active,
      version,
      threshold,
      () => world.capture(),
      (rgb, index) => {
        el("last").textContent =
          `#${item.id} · tick ${line.tick}` +
          (video ? ` · ${index + 1}/4枚` : "");
        const image = ctx.createImageData(SIDE, SIDE);
        for (let i = 0; i < SIDE * SIDE; i++) {
          image.data.set(rgb.subarray(i * 3, i * 3 + 3), i * 4);
          image.data[i * 4 + 3] = 255;
        }
        ctx.putImageData(image, 0, 0);
        if (video) {
          const strip = el<HTMLCanvasElement>("strip").getContext("2d")!;
          if (index === 0) strip.clearRect(0, 0, 4 * SIDE, SIDE);
          strip.putImageData(image, index * SIDE, 0);
        }
      },
    );
  }
  function pause(v: boolean) {
    line.paused = v;
    button("pause").textContent = v ? "▶ 運転再開" : "Ⅱ 一時停止";
  }
  button("skip").onclick = () => {
    station.skip();
    release();
    error("");
    button("skip").hidden = true;
    pause(false);
  };
  button("pause").onclick = () => {
    if (station.fault) {
      station.retry();
      if (station.fault) {
        error(station.fault.error);
        return;
      }
      error("");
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
    [0, 0, video ? "02 回転試験台" : "02 撮影"],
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
    ["falseHold", "予測で良品隔離"],
    ["caught", "予測で不良隔離"],
    ["unknown", "未判定（通過）"],
    ["deadline", "計算期限超過（隔離）"],
    ["capacity", "容量超過（隔離）"],
    ["error", "実エラー（隔離）"],
    ["cancel", "取消（隔離）"],
    ["total", "処理個数"],
  ];
  function stats() {
    button("replay").disabled = busy || replayPending;
    button("skip").hidden = !station.fault && !line.waiting;
    el("compute").textContent =
      `${line.waiting ? "端末の結果待ち" : `推論待列 ${line.compute.jobs.size}/${line.compute.limit}`} · 判定まで10 tick` +
      (line.compute.training
        ? ` · 学習残 ${line.compute.training}${line.compute.power === 1 ? "（増強で短縮）" : ""}`
        : "");
    el("stats").innerHTML = fields
      .filter(
        ([k]) =>
          !["cancel", "error", "capacity"].includes(k) || line.current[k] > 0,
      )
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
    const sorted = [...station.inferenceTimes].sort((a, b) => a - b);
    el("report").textContent = JSON.stringify(
      {
        ...report,
        task,
        power: line.compute.power,
        requested: station.requested,
        processed: station.processed,
        captured: station.captured,
        factoryTick: line.tick,
        modelVersion: version,
        threshold,
        candidate: candidate?.getUserDefinedMetadata() ?? null,
        tensors: ml.tensorCount(),
        inferenceMs: station.inferenceMs,
        inferenceP95: sorted[Math.floor(sorted.length * 0.95)],
        wallSeconds: (performance.now() - station.started) / 1000,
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
    if (replayPending && station.idle) restart();
    if (!document.hidden && !line.paused && !replayPending) {
      carry += dt;
      while (carry >= 50 && !station.fault) {
        carry -= 50;
        const tick = line.tick,
          item = line.step();
        if (tick === line.tick) {
          carry = 0;
          break;
        }
        if (item && !item.cause) observe(item);
        const decided = line.items.find((p) => p.route && p.age === line.fork);
        if (decided) {
          const reason = {
            deadline: "期限超過 · ノード増強を推奨",
            capacity: "待列満杯",
            bypass: "未検査",
            cancel: "取消",
            error: "実エラー",
            model: `v${decided.version} · スコア ${decided.score?.toFixed(2)}`,
          };
          el("gate").textContent =
            `#${decided.id} ${decided.route === "hold" ? "隔離" : "出荷へ"} ｜ ${reason[decided.cause!]}`;
        }
        station.pump();
        release();
      }
    } else carry = 0;
    if (station.fault) {
      pause(true);
      error(`撮影・推論失敗。再開で再試行: ${station.fault.error}`);
    }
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
  message(
    video
      ? "未検査では、逆回転品も出荷されます。"
      : "未検査では、欠品もそのまま出荷されます。",
  );
  requestAnimationFrame(frame);
}
boot().catch((e) => {
  error(e);
  message(
    "起動できませんでした。デスクトップ版 Chrome / Edge でグラフィック アクセラレーションと WebGL 2 を有効にして再読込してください。",
  );
});
