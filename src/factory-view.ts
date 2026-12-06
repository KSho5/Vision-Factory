import * as T from "three";
import { box, part } from "./world";
import {
  appearance,
  W,
  H,
  arrows,
  catalogue,
  veins,
  neighbor,
  outputs,
  type Factory,
  type Kind,
} from "./factory";
import { machine, site, cargo, sideFeed, X, Z } from "./yard-art";
import { readEye } from "./eye";
import { SIDE } from "./camera-format";
import type { Shape } from "./sim";
const axisX = [1, 0, -1, 0],
  axisZ = [0, 1, 0, -1];
const dirVec = new T.Vector3(6, 10, 16),
  floor = new T.Plane(new T.Vector3(0, 1, 0), 0);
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
  private pan = new T.Vector3(-0.8, 0, 0.3);
  private zoom = 1;
  private size = "";
  private ray = new T.Raycaster();
  private ui = new T.Group();
  private ghost?: T.Group;
  private ghostKey = "";
  private markers: T.Mesh[] = [];
  private cursor = new T.Vector3();
  private projected = true;
  private labelsDirty = true;
  private paint = true;
  private lastAlpha = -1;
  private previewID = "";
  constructor(
    private canvas: HTMLCanvasElement,
    overlay: HTMLElement,
  ) {
    this.renderer = new T.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
    });
    // On CPU WebGL, main-view fill and repeated shadow passes contend with real TF.js training.
    // Only display resolution changes. The optical target always remains 24x24.
    const gl = this.renderer.getContext(),
      ext = gl.getExtension("WEBGL_debug_renderer_info");
    const software =
      ext &&
      /swiftshader|llvmpipe|software rasterizer/i.test(
        gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
      );
    this.quality(!software);
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.scene.background = new T.Color("#9cafa9");
    this.scene.add(new T.HemisphereLight(0xfff6df, 0x9ac2d4, 2.1));
    const sun = new T.DirectionalLight(0xffeed7, 2.6);
    sun.position.set(-3, 8, 5).multiplyScalar(3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, {
      left: -18,
      right: 18,
      top: 14,
      bottom: -14,
      far: 55,
    });
    sun.shadow.normalBias = 0.025;
    this.scene.add(sun, site(), this.ui);
    for (let i = 0; i < W * H; i++) {
      const t = document.createElement("button");
      t.className = "anchor";
      t.dataset.i = String(i);
      overlay.append(t);
      this.tiles.push(t);
    }
    for (let j = 0; j < 5; j++) {
      const m = box(this.ui, 0, 0.01, 0, 1.67, 0.045, 1.67, "#d4984e");
      m.visible = false;
      this.markers.push(m);
    }
    this.eye.up.set(0, 0, -1);
    this.target.texture.colorSpace = T.SRGBColorSpace;
    box(this.scene, 40, 0.51, 0, 1.86, 0.06, 1.34, "#253745");
    this.lab.position.set(40, 0.549, 0);
    this.scene.add(this.lab);
  }
  private high = true;
  get lightweight() {
    return !this.high;
  }
  quality(high: boolean) {
    this.paint = true;
    this.renderer.shadowMap.needsUpdate = true;
    this.high = high;
    this.renderer.setPixelRatio(high ? Math.min(devicePixelRatio, 1.5) : 0.6);
    this.renderer.shadowMap.enabled = high;
  }
  // All photographs are taken with the original eye/light direction, without stage effects.
  private shoot(x: number, z: number) {
    this.ui.visible = false;
    this.renderer.shadowMap.enabled = false;
    try {
      return readEye(this.renderer, this.scene, this.eye, this.target, x, z);
    } finally {
      this.ui.visible = true;
      this.renderer.shadowMap.enabled = this.high;
    }
  }
  fixture(shape: Shape) {
    this.lab.clear();
    const g = part(shape);
    g.position.z = shape.offset;
    this.lab.add(g);
    return this.shoot(40, 0);
  }
  capture(s: Factory, i: number) {
    this.sync(s, 1);
    return this.shoot(X(i), Z(i));
  }
  icons() {
    const icons = new Map<Kind, string>();
    const cam = new T.OrthographicCamera(-1.63, 1.63, 1.48, -1.48, 0.1, 40);
    cam.position.set(4, 4.2, 6);
    cam.lookAt(0, 0.98, 0);
    const booth = new T.Scene();
    booth.add(new T.HemisphereLight(0xfff7e2, 0x8cabc4, 2));
    const key = new T.DirectionalLight(0xffffff, 2.7);
    key.position.set(-3, 6, 4);
    booth.add(key);
    this.renderer.setSize(64, 58, false);
    for (const k of Object.keys(catalogue) as Kind[]) {
      const g = machine(k);
      booth.add(g);
      this.renderer.render(booth, cam);
      icons.set(k, this.canvas.toDataURL());
      release(g);
    }
    return icons;
  }
  private aim() {
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight;
    if (!w || !h) return;
    const half = Math.max(4.7, (11.25 * h) / w) / this.zoom;
    Object.assign(this.camera, {
      top: half,
      bottom: -half,
      right: (half * w) / h,
      left: (-half * w) / h,
    });
    this.camera.position.copy(this.pan).add(dirVec);
    this.camera.lookAt(this.pan);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.projected = true;
  }
  private rayAt(x: number, y: number) {
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(
      new T.Vector2(
        (2 * (x - r.left)) / r.width - 1,
        1 - (2 * (y - r.top)) / r.height,
      ),
      this.camera,
    );
  }
  private ground(x: number, y: number) {
    this.rayAt(x, y);
    return this.ray.ray.intersectPlane(floor, new T.Vector3())!;
  }
  pick(x: number, y: number, face = true) {
    const r = this.canvas.getBoundingClientRect();
    if (x < r.left || y < r.top || x >= r.right || y >= r.bottom) return -1;
    const p = this.ground(x, y);
    {
      const hits = this.ray.intersectObjects(
        [...this.structures.values()]
          .filter((o) => face || o.key.startsWith("belt/"))
          .map((o) => o.g),
        true,
      );
      if (hits.length) {
        let obj = hits[0].object;
        while (obj.parent && obj.userData.cell === undefined) obj = obj.parent;
        if (obj.userData.cell !== undefined) return obj.userData.cell as number;
      }
    }
    const col = Math.floor((p.x + W) / 2),
      row = Math.floor((p.z + H) / 2);
    return col >= 0 && col < W && row >= 0 && row < H ? row * W + col : -1;
  }
  focusCell(i: number) {
    const r = this.canvas.getBoundingClientRect();
    const p = new T.Vector3(X(i), 0, Z(i)).project(this.camera);
    if (Math.abs(p.x) > 0.78 || Math.abs(p.y) > 0.68) {
      this.shift((-p.x * r.width) / 2, (p.y * r.height) / 2);
    }
  }
  reset() {
    this.pan.set(-0.8, 0, 0.3);
    this.zoom = 1;
    this.aim();
  }
  shift(dx: number, dy: number) {
    const p = this.ground(0, 0).sub(this.ground(dx, dy));
    this.pan.add(p);
    this.limit();
    this.aim();
  }
  private limit() {
    this.pan.x = T.MathUtils.clamp(this.pan.x, -W, W);
    this.pan.z = T.MathUtils.clamp(this.pan.z, -H, H);
  }
  scale(f: number, x: number, y: number) {
    const before = this.ground(x, y);
    this.zoom = T.MathUtils.clamp(this.zoom * f, 0.55, 2.8);
    this.aim();
    this.pan.add(before.sub(this.ground(x, y)));
    this.limit();
    this.aim();
  }
  preview(
    i: number,
    k: Kind | null,
    d: number,
    invalid: boolean,
    selected: number,
    ports: { cell: number; ok: boolean }[],
  ) {
    const signature = [
      i,
      k,
      d,
      invalid,
      selected,
      ...ports.map((p) => `${p.cell}/${p.ok}`),
    ].join(":");
    if (signature === this.previewID) return;
    this.previewID = signature;
    this.paint = true;
    const key = k + "/" + invalid;
    if (key !== this.ghostKey) {
      this.ghostKey = key;
      if (this.ghost) release(this.ghost);
      this.ghost = undefined;
      if (k) {
        const g = machine(k);
        g.traverse((m) => {
          if (m instanceof T.Mesh) {
            m.material = invalid ? ghostBad : ghostOK;
            m.castShadow = m.receiveShadow = false;
          }
        });
        this.ui.add(g);
        this.ghost = g;
      }
    }
    if (this.ghost) {
      this.ghost.visible = i >= 0;
      this.ghost.position.set(X(i), 0.09, Z(i));
      this.ghost.rotation.y = (-d * Math.PI) / 2;
    }
    const points = [
      { cell: selected, ok: true },
      { cell: i, ok: !invalid },
      ...ports,
    ];
    this.markers.forEach((m, n) => {
      const p = points[n];
      m.visible = !!p && p.cell >= 0;
      if (!m.visible) return;
      const dx = n < 2 ? 0 : X(p.cell) - X(i),
        dz = n < 2 ? 0 : Z(p.cell) - Z(i);
      m.position.set(
        X(p.cell) - dx * 0.47,
        n < 2 ? 0.055 : 0.58,
        Z(p.cell) - dz * 0.47,
      );
      m.material = p.ok ? markerOK : markerBad;
      m.scale.set(
        n < 2 ? 1.96 : dx ? 0.22 : 0.88,
        0.045,
        n < 2 ? 1.96 : dz ? 0.22 : 0.88,
      );
    });
  }
  private sync(s: Factory, alpha: number) {
    const live = new Set<number>();
    for (const [i, c] of s.cells.entries()) {
      const old = this.structures.get(i),
        sides =
          c?.kind === "belt"
            ? [1, 3].filter((turn) => {
                const d = (c.dir + turn) % 4,
                  src = s.cells[neighbor(i, d)];
                return src && outputs(src).includes((d + 2) % 4);
              })
            : [],
        key = c ? `${c.kind}/${c.dir}/${sides.join("")}` : "";
      if (key !== (old?.key ?? "")) {
        if (old) {
          release(old.g);
          this.structures.delete(i);
        }
        if (c) {
          const g = machine(c.kind);
          for (const side of sides) sideFeed(g, side === 1 ? 1 : -1);
          g.position.set(X(i), 0, Z(i));
          g.rotation.y = (-c.dir * Math.PI) / 2;
          g.userData.cell = i;
          this.scene.add(g);
          g.updateMatrixWorld(true);
          this.structures.set(i, { key, g });
        }
        this.projected =
          this.labelsDirty =
          this.renderer.shadowMap.needsUpdate =
            true;
      }
      if (!c) continue;
      const g = this.structures.get(i)!.g;
      if (c.kind === "mine")
        g.getObjectByName("drill")!.position.y =
          -0.19 * Math.sin(((c.work + (c.blocked ? 0 : alpha)) * Math.PI) / 2);
      if (c.kind === "press")
        g.getObjectByName("ram")!.position.y =
          1.38 -
          (c.work ? 0.43 * Math.sin(((c.work + alpha) * Math.PI) / 7) : 0);
      const list = c.out ? [...c.input, c.out] : c.input;
      for (const [n, p] of list.entries()) {
        let m = this.items.get(p.id);
        if (!m) {
          m = p.sku === "part" ? part(appearance(p).shape) : cargo(p);
          this.items.set(p.id, m);
          this.scene.add(m);
        }
        live.add(p.id);
        const arriving = n === c.input.length - 1 && c.entered === s.tick,
          t = arriving ? 1 - alpha : 0;
        const offset = p.sku === "part" ? appearance(p).shape.offset : 0;
        m.position.set(
          X(i) + (axisX[c.from] ?? 0) * 2 * t,
          0.549,
          Z(i) + (axisZ[c.from] ?? 0) * 2 * t + offset + (n === 1 ? 0.28 : 0),
        );
      }
    }
    for (const [id, g] of this.items)
      if (!live.has(id)) {
        g.removeFromParent();
        this.items.delete(id);
      }
  }
  private lastTick = -1;
  private lastDraw = 0;
  draw(s: Factory, alpha: number, learning = false) {
    const now = performance.now();
    if (
      learning &&
      this.lightweight &&
      !this.paint &&
      !this.projected &&
      now - this.lastDraw < 65
    )
      return;
    this.sync(s, alpha);
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight;
    if (!w || !h) return;
    if (this.size !== `${w}/${h}`) {
      this.size = `${w}/${h}`;
      this.renderer.setSize(w, h, false);
      this.aim();
    }
    if (
      !this.paint &&
      this.lastAlpha === alpha &&
      this.lastTick === s.tick &&
      !this.labelsDirty &&
      !this.projected
    )
      return;
    this.paint = false;
    this.lastAlpha = alpha;
    if (this.lastTick !== s.tick || this.labelsDirty || this.projected) {
      for (const [i, t] of this.tiles.entries()) {
        const c = s.cells[i];
        if (this.labelsDirty) {
          t.ariaLabel = `${String.fromCharCode(65 + (i % W))}${Math.floor(i / W) + 1} ${c ? catalogue[c.kind][0] : veins.includes(i) ? "鉱床" : "空地"}`;
          t.textContent = c ? arrows[c.dir] : "";
        }
        t.classList.toggle("jam", !!c?.blocked);
        if (this.projected) {
          const v = this.cursor
            .set(
              X(i),
              c?.kind === "mine" || c?.kind === "dock"
                ? 1.05
                : c?.kind === "generator" ||
                    c?.kind === "furnace" ||
                    c?.kind === "press"
                  ? 1
                  : c
                    ? 0.55
                    : 0,
              Z(i),
            )
            .project(this.camera);
          t.style.left = `${(1 + v.x) * 50}%`;
          t.style.top = `${(1 - v.y) * 50}%`;
        }
      }
      this.lastTick = s.tick;
      this.projected = this.labelsDirty = false;
    }
    this.lastDraw = now;
    this.renderer.render(this.scene, this.camera);
  }
}
// Instanced batches own their GPU buffers; their source geometry/paint is shared.
function release(g: T.Group) {
  g.removeFromParent();
  g.traverse((m) => {
    if (m instanceof T.InstancedMesh) m.dispose();
  });
}
const ghostOK = new T.MeshBasicMaterial({
    color: 0x40dac0,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  }),
  ghostBad = new T.MeshBasicMaterial({
    color: 0xf77756,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
  }),
  markerOK = new T.MeshBasicMaterial({ color: 0x5ac5a6 }),
  markerBad = new T.MeshBasicMaterial({ color: 0xef995e });
