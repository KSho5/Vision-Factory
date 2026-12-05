import "./yard.css";
import {
  W,
  HZ,
  catalogue,
  arrows,
  newFactory,
  advance,
  placement,
  neighbor,
  outputs,
  accepts,
  grid,
  contents,
  build,
  remove,
  rotate,
  observe,
  observations,
  startLot,
  settle,
  unlocked,
  TRAIN_WORK,
  type Kind,
} from "./factory";
import { YardView } from "./factory-view";
import { ready, train, probability, reload, type Model } from "./ml";
import { collect } from "./sampling";
import { verified, saveSlot, readSlot, type Slot } from "./yard-save";
import { SIDE } from "./camera-format";
const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
document.title = "Vision Factory | 第一鋳造所";
document.body.innerHTML = `<header><b class="brand">◈ &nbsp; VISION FACTORY</b><span class="badge">WORKS &nbsp; 01</span><div class="hud"><b id="cash"></b><span id="power"></span></div><button id="pause">Ⅱ 停止</button><button id="speed">1×</button><button id="save">保存</button></header>
<main><div class="order"><div><small>PRODUCTION ORDER</small><h1 id="goal"></h1></div><span id="tip"></span></div>
<section id="field" aria-label="建設区画"><canvas id="yard"></canvas><div id="tiles"></div><b class="stamp">N ↑ &nbsp; / &nbsp; 鋳造区画 01</b><span id="preview">精錬炉をベルト上に建設できます</span></section>
<section class="workbench"><div><small>BUILD &nbsp; / &nbsp; 建設パレット</small><div id="palette"></div></div><div class="tools"><button id="inspect">選択</button><button id="rotate">回転 → (R)</button><button id="remove">撤去</button></div></section>
<section class="console"><div><small>DISPATCH &nbsp; / &nbsp; 出荷記録</small><p id="stats"></p><span id="lot"></span> <button id="order" hidden>品質契約を開始</button></div><div><small>STATION &nbsp; / &nbsp; 設備</small><p id="detail"></p><button id="market" hidden></button><div id="optical" hidden><canvas id="feed" width="24" height="24" title="ゲート直近の実RGB"></canvas><button id="train">撮影・学習</button><button id="deploy" disabled>配備</button><button id="cancel" hidden>取消</button><span id="job"></span></div></div></section><footer><span id="notice" role="status">ベルトを精錬炉に置き換えて、板を出荷しよう。</span><div><a href="?line=image">欠品試験室 ↗</a>　<a href="?line=motion">回転試験室 ↗</a></div></footer></main>
<dialog id="resume"><small>WORKSHOP ARCHIVE</small><h2>鋳造所へようこそ</h2><p id="saved"></p><button id="continue">続きから</button> <button id="fresh">新規工場</button></dialog>`;
let s = newFactory(),
  view = new YardView($("yard"), $("tiles")),
  tool: Kind | "inspect" | "remove" = "furnace",
  dir = 0,
  selected = -1,
  hover = -1,
  speed = 1,
  paused = false,
  started = false,
  busySave = false,
  lastSave = 0,
  slot: Slot | undefined;
let active: Model | undefined,
  artifacts: Slot["model"],
  candidate: Model | undefined,
  token = 0,
  busy = false,
  job = "",
  sample: Uint8Array | undefined;
const note = (m: string) => {
  $("notice").textContent = m;
};
const disabled = (id: string, b: boolean) =>
  (($(id) as HTMLButtonElement).disabled = b);
const desc: Record<Kind, string> = {
  mine: "鉱床から鉱石を採掘",
  belt: "矢印へ搬送 · ドラッグで連続敷設",
  furnace: "背面から鉱石2 → 板1",
  press: "背面から板2 → 部品1",
  gate: "正面＝通過 / 右手＝隔離。未配備は素通し",
  precise: "5秒/個の専用検査。正面＝通過 / 右手＝隔離",
  fork: "正面と右手へ交互に分配",
  node: "画像撮影治具 + 8計算単位/稼働tick",
  generator: "全区画に100 PUを供給",
  dock: "全方向から受入・販売",
  bin: "全方向から受入・廃棄",
};
const coord = (i: number) =>
  `${String.fromCharCode(65 + (i % W))}${1 + Math.floor(i / W)}`;
const palette = new Map<Kind, HTMLButtonElement>();
for (const k of Object.keys(catalogue) as Kind[]) {
  const b = document.createElement("button");
  palette.set(k, b);
  b.title = desc[k];
  b.onclick = () => choose(k);
  $("palette").append(b);
}
function choose(k: typeof tool) {
  tool = k;
  selected = -1;
  note(
    k === "remove"
      ? "撤去する設備を選択。建設費を全額返金します。"
      : k === "inspect"
        ? "設備を選択して状態を確認。"
        : desc[k],
  );
  ui();
}
$("inspect").onclick = () => choose("inspect");
$("remove").onclick = () => choose("remove");
function turn() {
  if (tool === "inspect" && selected >= 0 && s.cells[selected]) {
    rotate(s, selected, (s.cells[selected]!.dir + 1) % 4);
    dir = s.cells[selected]!.dir;
  } else dir = (dir + 1) % 4;
  ui();
}
$("rotate").onclick = turn;
document.addEventListener("keydown", (e) => {
  if (!started || e.ctrlKey || e.metaKey) return;
  if (e.key.toLowerCase() === "r") turn();
  if (e.key === "Escape") choose("inspect");
});
function ui() {
  const g = grid(s),
    cnn = s.tech.includes("cnn.image.v1"),
    press = s.tech.includes("press");
  $("cash").textContent = `${s.cash.toLocaleString()} CR`;
  $("power").textContent = `⚡ ${g.demand} / ${g.supply} PU`;
  $("power").classList.toggle("warn", g.demand > g.supply);
  $("pause").textContent = paused ? "▶ 再開" : "Ⅱ 停止";
  $("speed").textContent = speed + "×";
  $("goal").textContent = s.wins
    ? "受注達成 · 第2ラインを開こう"
    : cnn
      ? "良品をそろえて品質契約へ"
      : press
        ? `部品を出荷　${s.delivered.part} / 12`
        : `金属板を出荷　${s.delivered.plate} / 20`;
  $("tip").textContent = s.wins
    ? "別の鉱床に採掘機を増設できます"
    : cnn
      ? !active && !s.cells.some((c) => c?.kind === "precise")
        ? "ゲートと計算ノードを置いて学習。精密検査なら学習不要。"
        : "直進は合格、右手は隔離。両方の出口をつなごう。"
      : press
        ? "精錬炉の下流に加工機を設置しよう。"
        : "稼働中のベルトを精錬炉 → に置き換えよう。";
  for (const [k, b] of palette) {
    const lock = !unlocked(s, k);
    b.disabled = lock;
    b.classList.toggle("active", tool === k);
    const label = `${catalogue[k][0]} <em>${lock ? (k === "press" ? "板20" : "部品12") : catalogue[k][1] + " CR"}</em>`;
    if (b.innerHTML !== label) b.innerHTML = label;
  }
  for (const k of ["inspect", "remove"])
    $(k).classList.toggle("active", k === tool);
  const sel = s.cells[selected];
  $("rotate").textContent =
    `回転 ${arrows[tool === "inspect" && sel ? sel.dir : dir]} (R)`;
  $("stats").textContent =
    `鉱石 ${s.delivered.ore}　 板 ${s.delivered.plate}　 部品 ${s.delivered.part}　｜　良品 ${s.good} · 流出 ${s.leaked} · 隔離判定 ${s.rejected}`;
  $("lot").textContent = s.lot
    ? `契約 ${s.lot.n}/24 · 残り ${Math.ceil(180 - (s.tick - s.lot.start) / HZ)}秒`
    : cnn
      ? s.lastLot || "24個中良品23個 · 180秒以内"
      : "納品で加工機・検査設備が解放されます";
  $("order").hidden = !cnn;
  $("order").textContent = s.lot ? "中止・通常精算" : "品質契約を開始";
  $("detail").textContent = sel
    ? `${coord(selected)} ${catalogue[sel.kind][0]} ${arrows[sel.dir]} · ${sel.blocked ? "出口で停止" : sel.work ? "処理中" : "待機・搬送"} · 在庫 ${contents(sel)}　${desc[sel.kind]}`
    : tool in catalogue
      ? `${catalogue[tool as Kind][0]} ${arrows[dir]}　${desc[tool as Kind]}`
      : "区画をクリックして設備の状態を表示";
  $("market").hidden = sel?.kind !== "dock";
  $("market").textContent = sel?.contract
    ? "納品先：契約優先（切替）"
    : "納品先：通常市場（切替）";
  $("optical").hidden = !cnn;
  disabled("train", busy || !g.nodes || !!candidate);
  disabled("deploy", !candidate || busy || !!s.training || !g.nodes);
  $("cancel").hidden = (!busy && !candidate) || (busy && !!candidate);
  $("job").textContent =
    (active ? `v${s.version} 稼働 · ` : "") +
    (job || (!g.nodes ? "ノードを建設" : "未配備は未検査出荷")) +
    (s.training ? ` · 計算残 ${s.training}` : "") +
    (cnn ? ` ｜ 素通し ${s.bypassed} · 期限超過 ${s.missed}` : "");
  preview();
}
function preview() {
  for (const i of view.tiles.keys()) {
    const t = view.tiles[i];
    t.classList.toggle("selected", i === selected);
    t.classList.remove("ghost", "invalid", "port", "connected");
    delete t.dataset.ghost;
  }
  if (hover < 0) {
    $("preview").textContent =
      tool === "inspect"
        ? "区画を選択して設備を確認"
        : tool === "remove"
          ? "設備を選択して撤去"
          : `${catalogue[tool][0]} ${arrows[dir]} · Rで回転`;
    return;
  }
  const c = s.cells[hover],
    t = view.tiles[hover];
  if (tool === "inspect" || tool === "remove") {
    $("preview").textContent =
      `${coord(hover)} · ${c ? catalogue[c.kind][0] + (c.fixed ? "（固定）" : `　返金 ${c.paid} CR`) : "空地"}`;
    return;
  }
  if (hover === selected && c?.kind === tool) {
    $("preview").textContent =
      `${coord(hover)} · ${catalogue[c.kind][0]} ${arrows[c.dir]} 設置済み`;
    return;
  }
  const reason = placement(s, hover, tool);
  t.classList.add(reason ? "invalid" : "ghost");
  t.dataset.ghost = arrows[dir];
  const routes: string[] = [];
  if (!reason && ["furnace", "press", "gate", "precise"].includes(tool)) {
    const n = neighbor(hover, (dir + 2) % 4),
      src = s.cells[n],
      ok = src && outputs(src).includes(dir);
    view.tiles[n]?.classList.add(ok ? "connected" : "port");
    routes.push(ok ? "入口○" : "入口未接続");
  }
  if (!reason)
    for (const d of outputs({ ...c!, kind: tool, dir })) {
      const n = neighbor(hover, d),
        dest = s.cells[n],
        ok = dest && accepts(dest, d);
      view.tiles[n]?.classList.add(ok ? "connected" : "port");
      routes.push(arrows[d] + (ok ? "接続" : "未接続"));
    }
  $("preview").textContent =
    `${coord(hover)} · ${catalogue[tool][0]} ${arrows[dir]}　${reason || (c ? "ベルト置換 · " : "") + routes.join(" / ")}`;
}
function act(i: number) {
  if (!started) return;
  const c = s.cells[i];
  if (tool === "inspect") {
    selected = i;
  } else if (tool === "remove") {
    if (!c || c.fixed) {
      note("固定設備または空地です");
      return;
    }
    if (
      contents(c) &&
      !confirm(`在庫 ${contents(c)} 個を廃棄して撤去しますか？`)
    )
      return;
    remove(s, i, true);
    note(`${coord(i)} 撤去 · +${c.paid} CR`);
    selected = -1;
  } else {
    const reason = placement(s, i, tool);
    if (reason) {
      note(reason);
      return;
    }
    if (
      c &&
      contents(c) &&
      !confirm(`ベルト上の ${contents(c)} 個を廃棄して置き換えますか？`)
    )
      return;
    if (build(s, i, tool, dir, true)) {
      selected = i;
      note(`${coord(i)} に${catalogue[tool][0]}を設置 · ${desc[tool]}`);
    }
  }
  ui();
}
let drag = -1;
for (const [i, t] of view.tiles.entries()) {
  t.onclick = (e) => {
    if (e.detail === 0 || tool !== "belt") act(i);
  };
  t.onpointerdown = (e) => {
    if (
      tool === "belt" &&
      e.button === 0 &&
      started &&
      !placement(s, i, "belt")
    ) {
      act(i);
      drag = i;
    }
  };
  t.onpointerenter = () => {
    hover = i;
    if (drag >= 0 && tool === "belt" && !placement(s, i, "belt")) {
      const d = [0, 1, 2, 3].find((d) => neighbor(drag, d) === i);
      if (d !== undefined) {
        rotate(s, drag, d);
        dir = d;
        act(i);
        drag = i;
      }
    }
    preview();
  };
  t.onfocus = () => {
    hover = i;
    preview();
  };
}
window.addEventListener("pointerup", () => (drag = -1));
window.addEventListener("pointercancel", () => (drag = -1));
$("tiles").onpointerleave = () => {
  hover = -1;
  preview();
};
$("pause").onclick = () => {
  paused = !paused;
  acc = 0;
  ui();
};
$("speed").onclick = () => {
  speed = speed === 1 ? 4 : speed === 4 ? 12 : 1;
  ui();
};
$("order").onclick = () => {
  if (s.lot) settle(s);
  else startLot(s);
  ui();
};
$("market").onclick = () => {
  const c = s.cells[selected];
  if (c?.kind === "dock") c.contract = !c.contract;
  ui();
};
function showRGB(rgb: Uint8Array) {
  const ctx = ($("feed") as HTMLCanvasElement).getContext("2d")!,
    img = ctx.createImageData(SIDE, SIDE);
  for (let i = 0; i < SIDE * SIDE; i++) {
    img.data.set(rgb.subarray(i * 3, i * 3 + 3), i * 4);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}
const wait = () => new Promise<void>((r) => setTimeout(r, 0));
$("train").onclick = async () => {
  if (busy || candidate || !grid(s).nodes || !s.tech.includes("cnn.image.v1"))
    return;
  busy = true;
  const id = ++token;
  let result: Model | undefined;
  const check = async () => {
    await wait();
    if (token !== id) throw Error("学習を取消しました");
  };
  try {
    s.training = TRAIN_WORK;
    job = "試験品を撮影";
    ui();
    const sets = await collect(
      (shape) => view.fixture(shape),
      check,
      (n) => (job = `撮影 ${n}/404`),
    );
    const r = await train(
      sets[0],
      sets[1],
      sets[2],
      31,
      check,
      (e) => (job = `CNN 学習 ${e}/8`),
    );
    result = r.model;
    await check();
    candidate = result;
    result = undefined;
    sample = sets[2].rgb.slice(0, SIDE * SIDE * 3);
    job = `候補 · 独立評価 ${Math.round(r.metrics.independent.balanced * 100)}%`;
  } catch (e) {
    job = String(e);
    s.training = 0;
  } finally {
    result?.dispose();
    busy = false;
    ui();
  }
};
$("cancel").onclick = () => {
  token++;
  candidate?.dispose();
  candidate = undefined;
  s.training = 0;
  job = "取消 · 現行モデルは変更なし";
  ui();
};
$("deploy").onclick = async () => {
  if (!candidate || busy || s.training || !grid(s).nodes) return;
  busy = true;
  const m = candidate;
  $("cancel").hidden = true;
  try {
    const data = await verified(m, sample!);
    if (m !== candidate) return;
    active?.dispose();
    active = m;
    artifacts = data;
    s.version++;
    candidate = undefined;
    job = "全ゲートへ配備完了";
  } catch (e) {
    job = String(e);
  } finally {
    busy = false;
    ui();
  }
};
async function save() {
  if (!started || busySave) return;
  busySave = true;
  disabled("save", true);
  note("工場を書込中…");
  const tick = s.tick;
  try {
    await saveSlot(s, artifacts, busy || !!candidate);
    note(`工場を保存 · ${Math.floor(tick / HZ)}秒時点`);
  } catch (e) {
    note(`保存失敗（前回の保存は維持） ${e}`);
  } finally {
    busySave = false;
    disabled("save", false);
    lastSave = performance.now();
  }
}
$("save").onclick = save;
let acc = 0,
  last = performance.now(),
  lastPaint = 0;
function frame(now: number) {
  requestAnimationFrame(frame);
  if (now - lastPaint < 30) return;
  lastPaint = now;
  const dt = Math.min(200, now - last);
  last = now;
  if (started && !paused) {
    acc += dt * speed;
    try {
      while (acc >= 1000 / HZ) {
        for (const i of observations(s)) {
          const rgb = view.capture(s, i);
          showRGB(rgb);
          observe(s, i, probability(active!, rgb));
        }
        const n = s.tech.length,
          w = s.wins;
        advance(s);
        if (s.tech.length !== n) note("納品目標達成！ 報酬を受領しました");
        if (w !== s.wins) note(s.lastLot + " · 報酬を次の設備へ");
        acc -= 1000 / HZ;
      }
    } catch (e) {
      paused = true;
      acc = 0;
      note(`端末処理停止。設備確認後に再開してください：${e}`);
    }
  }
  view.draw(s, paused ? 1 : Math.min(1, (acc * HZ) / 1000));
  if (now - lastUI > 180) {
    ui();
    lastUI = now;
  }
  if (started && now - lastSave > 30000) void save();
}
let lastUI = 0;
ui();
requestAnimationFrame(frame);
const dialog = $<HTMLDialogElement>("resume");
dialog.oncancel = (e) => e.preventDefault();
const begin = () => {
  if (dialog.open) dialog.close();
  started = true;
  lastSave = performance.now();
  ui();
};
$("continue").onclick = async () => {
  if (!slot) return;
  disabled("continue", true);
  try {
    const m = slot.model ? await reload("image", slot.model) : undefined;
    s = slot.state;
    s.training = 0;
    active = m;
    artifacts = slot.model;
    note(
      slot.retrain
        ? "復元しました。途中の学習・未配備候補は再実行してください。"
        : "保存した工場を再開しました",
    );
    begin();
  } catch (e) {
    $("saved").textContent = `復元できません（元の保存は維持） ${e}`;
  } finally {
    disabled("continue", false);
  }
};
$("fresh").onclick = () => {
  if (!confirm("新規工場を開始しますか？次の保存で旧工場を置き換えます。"))
    return;
  begin();
};
async function boot() {
  await ready();
  try {
    slot = await readSlot();
    if (!slot) {
      begin();
      return;
    }
    $("saved").textContent =
      `${new Date(slot.at).toLocaleString()} · ${slot.state.cash} CR`;
  } catch (e) {
    $("saved").textContent = `保存領域を読めません ${e}`;
    disabled("continue", true);
  }
  dialog.showModal();
}
void boot().catch((e) => note(`起動失敗：${e}`));
