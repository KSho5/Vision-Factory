import * as T from "three";
import { box, part } from "./world";
import {
  appearance,
  W,
  H,
  veins,
  arrows,
  catalogue,
  type Factory,
  type Kind,
  type Cargo,
} from "./factory";
import { readEye } from "./eye";
import { SIDE } from "./camera-format";
import type { Shape } from "./sim";
const X = (i: number) => ((i % W) - (W - 1) / 2) * 2,
  Z = (i: number) => (Math.floor(i / W) - (H - 1) / 2) * 2;
const dark = "#354955",
  cream = "#ebe6d5",
  copper = "#d69350",
  mint = "#57c59d";
const accents: Record<Kind, string> = {
  belt: "#697e82",
  fork: "#dcc478",
  mine: "#6293ab",
  furnace: "#cf7746",
  press: "#62959d",
  gate: "#43c5ce",
  precise: "#bf9cc7",
  node: "#7596cf",
  dock: mint,
  generator: "#dfb763",
  bin: "#ae7871",
};
function machine(k: Kind) {
  const g = new T.Group(),
    b = (
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      col: string,
    ) => box(g, x, y, z, w, h, d, col),
    a = accents[k];
  b(0.07, 0.035, 0.09, 1.85, 0.07, 1.8, "#778d8e");
  b(0, 0.21, 0, 1.84, 0.34, 1.64, dark);
  b(0, 0.435, 0, 1.89, 0.12, 1.53, a);
  b(0, 0.515, 0, 1.86, 0.05, 1.34, "#253745");
  if (k === "belt" || k === "fork") {
    for (const x of [-0.8, -0.45, -0.1, 0.25, 0.6])
      b(x, 0.545, 0, 0.035, 0.012, 1.32, "#687c80");
    for (const z of [-0.78, 0.78]) b(0, 0.55, z, 1.89, 0.12, 0.09, cream);
  }
  if (k === "belt" || k === "fork")
    for (const sign of [-1, 1])
      b(0.55, 0.562, sign * 0.15, 0.09, 0.022, 0.38, "#97adb0").rotation.y =
        -sign * 0.68;
  if (k === "gate" || k === "precise") {
    for (const x of [-0.66, 0.66]) b(x, 0.55, 0, 0.055, 0.02, 1.38, a);
    b(-0.12, 0.91, -0.74, 0.24, 0.88, 0.24, cream);
    b(-0.12, 1.64, -0.35, 0.39, 0.18, 1.08, cream);
    b(-0.12, 1.56, 0, 0.25, 0.13, 0.28, dark);
  }
  if (k === "furnace" || k === "press") {
    b(-0.09, 0.9, -0.12, 1.35, 0.76, 1.06, cream);
    b(-0.15, 1.33, -0.14, 1.51, 0.14, 1.19, a);
    b(-0.08, 0.88, 0.425, 0.85, 0.33, 0.06, dark);
    b(-0.08, 0.85, 0.466, 0.68, 0.09, 0.03, a);
    for (let t = 0; t < 4; t++)
      b(-0.43 + t * 0.23, 1.42, -0.25, 0.09, 0.05, 0.52, dark);
    if (k === "furnace") b(-0.55, 1.53, -0.53, 0.3, 0.52, 0.3, dark);
  }
  if (k === "mine") {
    for (const z of [-0.42, 0.42])
      b(-0.32, 1, z, 0.21, 1, 0.18, cream).rotation.z = -0.32;
    b(-0.06, 1.5, 0, 1.1, 0.24, 1.2, a);
    b(0.25, 1.12, 0, 0.28, 0.65, 0.28, dark).name = "drill";
  }
  if (k === "dock" || k === "bin") {
    for (const z of [-0.67, 0.67]) b(0, 0.8, z, 1.6, 0.53, 0.15, cream);
    b(0.76, 0.82, 0, 0.15, 0.6, 1.43, a);
    for (const x of [-0.46, 0.06, 0.56]) b(x, 0.85, 0.76, 0.18, 0.13, 0.04, a);
  }
  if (k === "node" || k === "generator") {
    b(0, 0.88, 0, 1.35, 0.81, 1.18, cream);
    for (let i = 0; i < 5; i++)
      b(-0.48 + i * 0.24, 1.31, 0, 0.11, 0.1, 0.95, dark);
    b(0, 0.92, 0.61, 1.02, 0.23, 0.07, dark);
    b(-0.27, 0.93, 0.66, 0.32, 0.06, 0.035, a);
  }
  return g;
}
function goods(p: Cargo) {
  if (p.sku === "part") return part(appearance(p).shape);
  const g = new T.Group();
  if (p.sku === "ore") {
    const m = box(g, 0, 0.12, 0, 0.45, 0.36, 0.41, "#a97556");
    m.rotation.set(0.26, 0.51, 0.3);
    box(g, 0.18, 0.11, 0.1, 0.24, 0.21, 0.27, "#c99c71");
  } else
    for (let i = 0; i < 2; i++)
      box(
        g,
        0,
        0.07 + i * 0.09,
        0,
        0.68,
        0.08,
        0.46,
        i ? "#cad6d7" : "#718d9a",
      );
  return g;
}
export class YardView {
  scene = new T.Scene();
  renderer: T.WebGLRenderer;
  camera = new T.OrthographicCamera();
  eye = new T.OrthographicCamera(-0.56, 0.56, 0.56, -0.56, 0.01, 1.55);
  target = new T.WebGLRenderTarget(SIDE, SIDE);
  lab = new T.Group();
  structures = new Map<number, { key: string; g: T.Group }>();
  items = new Map<number, T.Group>();
  tiles: HTMLButtonElement[] = [];
  size = "";
  constructor(
    private canvas: HTMLCanvasElement,
    overlay: HTMLElement,
  ) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.scene.background = new T.Color("#afc3c2");
    this.scene.add(new T.HemisphereLight(0xfff6df, 0x9ac2d4, 2.1));
    const sun = new T.DirectionalLight(0xffeed7, 2.6);
    sun.position.set(-3, 8, 5);
    this.scene.add(sun);
    box(this.scene, 0, -0.25, 0, 24.2, 0.4, 14.2, "#677e80");
    for (let i = 0; i < W * H; i++) {
      box(
        this.scene,
        X(i),
        -0.055,
        Z(i),
        1.975,
        0.1,
        1.975,
        veins.includes(i)
          ? "#ac9781"
          : ((i % W) + Math.floor(i / W)) % 2
            ? "#abbab4"
            : "#b0beb8",
      );
      if (veins.includes(i))
        for (let j = 0; j < 4; j++)
          box(
            this.scene,
            X(i) + Math.sin(j * 2) * 0.52,
            0.12,
            Z(i) + Math.cos(j * 2) * 0.54,
            0.44,
            0.23,
            0.38,
            "#bb8a60",
          ).rotation.y = j;
      const btn = document.createElement("button");
      btn.className = "tile";
      btn.dataset.i = String(i);
      overlay.append(btn);
      this.tiles.push(btn);
    }
    this.eye.up.set(0, 0, -1);
    this.target.texture.colorSpace = T.SRGBColorSpace;
    box(this.scene, 40, 0.51, 0, 1.86, 0.06, 1.34, "#253745");
    this.lab.position.set(40, 0.549, 0);
    this.scene.add(this.lab);
  }
  fixture(shape: Shape) {
    this.lab.clear();
    const g = part(shape);
    g.position.z = shape.offset;
    this.lab.add(g);
    return this.shoot(40, 0);
  }
  shoot(x: number, z: number) {
    return readEye(this.renderer, this.scene, this.eye, this.target, x, z);
  }
  capture(s: Factory, i: number) {
    this.sync(s, 1);
    return this.shoot(X(i), Z(i));
  }
  sync(s: Factory, alpha: number) {
    const live = new Set<number>();
    for (const [i, c] of s.cells.entries()) {
      const old = this.structures.get(i),
        key = c ? `${c.kind}/${c.dir}` : "";
      if (key !== old?.key) {
        if (old) {
          old.g.removeFromParent();
          this.structures.delete(i);
        }
        if (c) {
          const g = machine(c.kind);
          g.position.set(X(i), 0, Z(i));
          g.rotation.y = (-c.dir * Math.PI) / 2;
          this.scene.add(g);
          this.structures.set(i, { key, g });
        }
      }
      const tile = this.tiles[i],
        label = `${String.fromCharCode(65 + (i % W))}${1 + Math.floor(i / W)} ${c ? catalogue[c.kind][0] : veins.includes(i) ? "鉱床" : "空地"}`;
      if (tile.ariaLabel !== label) {
        tile.ariaLabel = label;
        tile.title = label;
      }
      if (c && c.kind !== "belt") tile.dataset.name = catalogue[c.kind][0];
      else delete tile.dataset.name;
      const text = c
        ? (c.blocked ? "! " : "") +
          (["generator", "bin", "dock", "node"].includes(c.kind)
            ? ""
            : arrows[c.dir])
        : veins.includes(i)
          ? "◆ 鉱床"
          : "";
      if (tile.textContent !== text) tile.textContent = text;
      tile.classList.toggle("jam", !!c?.blocked);
      if (!c) continue;
      if (c.kind === "mine") {
        const drill = this.structures.get(i)?.g.getObjectByName("drill");
        if (drill)
          drill.position.y =
            0.99 + 0.23 * Math.cos(((c.work + alpha) * Math.PI) / 2);
      }
      const p = c.out ?? c.input[0];
      if (!p) continue;
      let g = this.items.get(p.id);
      if (!g) {
        g = goods(p);
        this.scene.add(g);
        this.items.set(p.id, g);
      }
      live.add(p.id);
      const t = c.entered === s.tick ? 1 - alpha : 0,
        d = c.from,
        high = ["furnace", "press"].includes(c.kind);
      g.position.set(
        X(i) + ([1, 0, -1, 0][d] ?? 0) * 2 * t,
        high ? 1.45 : 0.549,
        Z(i) +
          ([0, 1, 0, -1][d] ?? 0) * 2 * t +
          (p.sku === "part" ? appearance(p).shape.offset : 0),
      );
    }
    for (const [id, g] of this.items)
      if (!live.has(id)) {
        g.removeFromParent();
        this.items.delete(id);
      }
  }
  draw(s: Factory, alpha: number) {
    this.sync(s, alpha);
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight;
    if (!w || !h) return;
    if (this.size !== `${w}/${h}`) {
      this.size = `${w}/${h}`;
      const half = Math.max(6.2, (13.3 * h) / w);
      Object.assign(this.camera, {
        left: (-half * w) / h,
        right: (half * w) / h,
        top: half,
        bottom: -half,
      });
      this.camera.position.set(0, 24, 15);
      this.camera.lookAt(0, 0, 0);
      this.camera.updateProjectionMatrix();
      this.camera.updateMatrixWorld();
      this.renderer.setSize(w, h, false);
      for (let i = 0; i < this.tiles.length; i++) {
        const v = new T.Vector3(X(i), 0, Z(i)).project(this.camera);
        Object.assign(this.tiles[i].style, {
          left: `${(1 + v.x) * 50}%`,
          top: `${(1 - v.y) * 50}%`,
          width: `${100 / this.camera.right}%`,
          height: `${(100 * 24) / Math.hypot(24, 15) / half}%`,
        });
      }
    }
    this.renderer.render(this.scene, this.camera);
  }
}
