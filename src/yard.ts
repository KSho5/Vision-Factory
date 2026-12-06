import "./yard.css";
import {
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
  type Dispatch,
} from "./factory";
import { controls } from "./yard-input";
import { guide, diagnosis, product, link, skuName, coord } from "./yard-guide";
import { YardView } from "./factory-view";
import { ready, train, probability, reload, type Model } from "./ml";
import { collect } from "./sampling";
import { verified, saveSlot, readSlot, type Slot } from "./yard-save";
import { SIDE } from "./camera-format";
const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
document.title = "Vision Factory | 第一鋳造所";
document.body.innerHTML = `<header><b class="brand">◈ &nbsp; VISION FACTORY</b><span class="badge">第一鋳造所</span><div class="hud"><b id="cash" title="建設資金"></b><span id="power" title="電力需要 / 供給"></span></div><button id="pause">Ⅱ 停止</button><button id="speed">1×</button><button id="save">保存</button></header>
<main><div class="order"><div><small>生産目標</small><h1 id="goal"></h1></div><span id="tip"></span><button id="guide">案内を隠す</button></div>
<section id="field" aria-label="建設区画"><canvas id="yard" tabindex="0" aria-label="工場。Shiftドラッグで移動、スクロールで拡大"></canvas><div id="tiles"></div><div class="viewtools"><button id="reset">視点リセット</button><button id="quality" aria-pressed="false">軽量表示</button><span>Shift＋ドラッグで移動 · スクロールで拡大</span></div><div id="feedback" role="presentation"></div><span id="preview"></span></section>
<section class="workbench"><div><small>建設パレット</small><div id="palette"></div></div><div class="tools"><button id="inspect">選択</button><button id="rotate">回転 → (R)</button><button id="remove">撤去</button></div></section>
<section class="console"><div><small>出荷記録</small><p id="sales"></p><span id="stats"></span><br><span id="lot"></span> <button id="order" hidden>品質契約を開始</button></div><div><small>設備・検査</small><p id="detail"></p><button id="market" hidden></button><div id="optical" hidden><canvas id="feed" width="24" height="24" title="ゲート直近の実RGB"></canvas><small id="exposure"></small><button id="train">撮影・学習</button><button id="deploy" disabled>配備</button><button id="cancel" hidden>取消</button><span id="job"></span></div></div></section><footer><span id="notice" role="status">ベルトを精錬炉に置き換えて、板を出荷しよう。</span><div><a href="?line=image">欠品試験室 ↗</a>　<a href="?line=motion">回転試験室 ↗</a></div></footer></main>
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
  const t = $("feedback");
  t.textContent = m;
  t.getAnimations().forEach((a) => a.cancel());
  t.animate([{ opacity: 1 }, { opacity: 1, offset: 0.78 }, { opacity: 0 }], {
    duration: 2400,
  });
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
let guiding = true;
const records: {
  tick: number;
  dock: number;
  part: boolean;
  cash: number;
  held: boolean;
}[] = [];
const icons = view.icons();
$("guide").onclick = () => {
  guiding = !guiding;
  ui();
};
$("quality").ariaPressed = String(view.lightweight);
$("quality").classList.toggle("active", view.lightweight);
$("quality").onclick = () => {
  const b = $("quality");
  const low = b.ariaPressed !== "true";
  b.ariaPressed = String(low);
  b.classList.toggle("active", low);
  view.quality(!low);
};
$("reset").onclick = () => {
  cancelGesture();
  view.reset();
  hover = -1;
  preview();
};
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
  if (e.key === "Escape") {
    cancelGesture();
    choose("inspect");
  }
  if (e.target === $("yard")) {
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [60, 0],
      ArrowRight: [-60, 0],
      ArrowUp: [0, 60],
      ArrowDown: [0, -60],
    };
    if (delta[e.key]) {
      e.preventDefault();
      cancelGesture();
      view.shift(...delta[e.key]);
      hover = -1;
      preview();
    }
    if (e.code === "Space") {
      e.preventDefault();
      $("pause").click();
    }
  }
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
  while (records.length && records[0].tick <= s.tick - 60 * HZ) records.shift();
  const ports = new Set(records.filter((v) => v.part).map((v) => v.dock)).size;
  const guidance = guide(s, !!active, busy, !!candidate, ports);
  $("tip").textContent = guiding ? guidance.hint : "";
  $("guide").textContent = guiding ? "案内を隠す" : "案内を表示";
  view.tiles.forEach((t, i) => {
    const tag =
      guiding && i === guidance.target
        ? guidance.tool === "furnace"
          ? "炉の設置例"
          : guidance.tool === "bin"
            ? "隔離出口"
            : "確認"
        : "";
    if (t.dataset.tag !== tag) t.dataset.tag = tag;
  });
  $("sales").textContent =
    `直近60秒　出荷 ${records.length}個 · 通常売上 ${records.reduce((n, v) => n + v.cash, 0)} CR ｜ 部品出荷港 ${ports}`;
  if (s.wins && ports >= 2)
    $("goal").textContent = "増設稼働 · 2港から部品を出荷中";
  for (const [k, b] of palette) {
    const lock = !unlocked(s, k);
    b.disabled = lock;
    b.classList.toggle("active", tool === k);
    if (!b.firstChild)
      b.innerHTML = `<img src="${icons.get(k)}" alt=""><span>${catalogue[k][0]}<em></em></span>`;
    b.querySelector("em")!.textContent = lock
      ? k === "press"
        ? "板20で解放"
        : "部品12で解放"
      : catalogue[k][1] + " CR";
    b.classList.toggle("suggested", guiding && guidance.tool === k);
  }
  for (const k of ["inspect", "remove"])
    $(k).classList.toggle("active", k === tool);
  const sel = s.cells[selected];
  $("rotate").textContent =
    `回転 ${arrows[tool === "inspect" && sel ? sel.dir : dir]} (R)`;
  $("stats").textContent =
    `鉱石 ${s.delivered.ore}　 板 ${s.delivered.plate}　 部品 ${s.delivered.part}　｜　良品 ${s.good} · 流出 ${s.leaked} · 隔離判定 ${s.rejected}`;
  $("lot").textContent = s.lot
    ? `契約未精算 ${s.lot.n}/24（良品 ${s.lot.good}）· 残り ${Math.ceil(180 - (s.tick - s.lot.start) / HZ)}秒`
    : cnn
      ? (s.lastLot ? s.lastLot + " ｜ " : "") +
        "開始後の検査通過24個中、良品23個 · 3分（8個/分）。未検査は通常売上"
      : "納品で加工機・検査設備が解放されます";
  $("order").hidden = !cnn;
  $("order").textContent = s.lot ? "中止・通常精算" : "品質契約を開始";
  $("detail").parentElement!.hidden = !sel && !cnn;
  $("detail").textContent = sel
    ? `${coord(selected)} ${catalogue[sel.kind][0]} ${arrows[sel.dir]} · ${diagnosis(s, selected)} · 在庫 ${contents(sel)}　${desc[sel.kind]}`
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
    (cnn
      ? ` ｜ 未検査 ${s.bypassed} · 期限超過 ${s.missed}${s.missed ? "（ノード増設で改善）" : ""}`
      : "");
  preview();
}
function preview() {
  const ports: { cell: number; ok: boolean }[] = [];
  const show = (k: Kind | null = null, invalid = false) =>
    view.preview(hover, k, dir, invalid, selected, ports);
  if (hover < 0) {
    show();
    $("preview").textContent =
      tool === "inspect"
        ? "設備をクリックして状態を確認"
        : tool === "remove"
          ? "設備を選択して撤去"
          : `${catalogue[tool][0]} · ${desc[tool]} ｜ ${catalogue[tool][1]} CR · Rで回転`;
    return;
  }
  const c = s.cells[hover];
  if (tool === "inspect" || tool === "remove") {
    show();
    $("preview").textContent =
      `${coord(hover)} · ${c ? catalogue[c.kind][0] + (c.fixed ? "（固定）" : `　返金 ${c.paid} CR`) : "空地"}`;
    return;
  }
  if (hover === selected && c?.kind === tool) {
    show();
    $("preview").textContent =
      `${coord(hover)} · ${catalogue[c.kind][0]} ${arrows[c.dir]} 設置済み`;
    return;
  }
  const reason = placement(s, hover, tool);

  const routes: string[] = [];
  if (!reason && ["furnace", "press", "gate", "precise"].includes(tool)) {
    const n = neighbor(hover, (dir + 2) % 4),
      src = s.cells[n],
      ok =
        !!src &&
        outputs(src).includes(dir) &&
        accepts({ ...src, kind: tool, dir }, dir, product(src));
    ports.push({ cell: n, ok });
    routes.push(ok ? "入口○" : "入口未接続");
  }
  if (!reason)
    for (const d of outputs({ ...c!, kind: tool, dir })) {
      const n = neighbor(hover, d),
        state = link(
          s,
          hover,
          d,
          product({
            ...c!,
            kind: tool,
            input: c?.input ?? [],
            out: c?.out ?? null,
          }),
        );
      ports.push({ cell: n, ok: state === "接続" });
      routes.push((d === dir ? "正面" : "右側") + arrows[d] + state);
    }
  show(tool, !!reason);
  $("preview").textContent =
    `${catalogue[tool][0]} ${arrows[dir]}　${reason || `${catalogue[tool][1]} CR${c ? `（置換返金 ${c.paid}）` : ""} · ` + routes.join(" / ")}`;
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
const setHover = (i: number) => {
  if (i !== hover) {
    hover = i;
    preview();
  }
};
const cancelGesture = controls($("yard"), view, {
  ready: () => started,
  belt: () => tool === "belt",
  act,
  hover: setHover,
  inspect: () => tool === "inspect" || tool === "remove",
  start(i) {
    if (s.cells[i]?.kind === "belt") return true; // Rotate the starting belt only after a valid extension.
    const reason = placement(s, i, "belt");
    if (reason) {
      note(reason + " · 空地または既存ベルトからドラッグ");
      return false;
    }
    act(i);
    return true;
  },
  extend(from, to, d) {
    const dest = s.cells[to];
    if (dest) {
      if (accepts(dest, d)) {
        rotate(s, from, d);
        note("既存の入口に接続しました");
      } else note("設備に当たったため手前で敷設を終了");
      ui();
      return false;
    }
    const reason = placement(s, to, "belt");
    if (reason) {
      note(reason + " · 手前まで敷設");
      return false;
    }
    dir = d;
    rotate(s, from, d);
    act(to);
    return true;
  },
});
view.tiles.forEach((t, i) => {
  t.onfocus = () => setHover(i);
  t.onclick = (e) => {
    if (!e.detail) act(i);
  };
});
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
  last = performance.now();
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(200, now - last);
  last = now;
  if (started && !paused) {
    acc += dt * speed;
    try {
      while (acc >= 1000 / HZ) {
        for (const i of observations(s)) {
          const rgb = view.capture(s, i);
          showRGB(rgb);
          const score = probability(active!, rgb);
          observe(s, i, score);
          $("exposure").textContent =
            `${coord(i)} #${s.cells[i]!.input[0].id} · 欠品スコア ${score.toFixed(2)}`;
        }
        const n = s.tech.length,
          w = s.wins;
        const receipts: Dispatch[] = [];
        advance(s, receipts);
        acc -= 1000 / HZ;
        for (const { dock, sku, held, cash } of receipts) {
          records.push({
            tick: s.tick,
            dock,
            part: sku === "part",
            cash,
            held,
          });
          const t = view.tiles[dock];
          t.dataset.ship = held ? "契約 +1" : `${skuName[sku]} +${cash} CR`;
          t.getAnimations().forEach((a) => a.cancel());
          t.animate(
            [{ opacity: 1 }, { opacity: 1, offset: 0.64 }, { opacity: 0 }],
            { duration: 950, fill: "forwards" },
          );
        }
        for (const unlocked of s.tech.slice(n))
          note(
            unlocked === "cnn.image.v1"
              ? "部品供給達成 · 検査設備を解放！ +200 CR"
              : unlocked === "press"
                ? "板の供給達成 · 加工機を解放！ +120 CR"
                : "鉱石供給達成 · +80 CR",
          );
        if (w !== s.wins) note(s.lastLot + " · 報酬を次の設備へ");
      }
    } catch (e) {
      paused = true;
      acc = 0;
      note(`端末処理停止。設備確認後に再開してください：${e}`);
    }
  }
  view.draw(s, paused ? 1 : Math.min(1, (acc * HZ) / 1000), busy);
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
