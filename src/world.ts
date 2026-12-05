import * as T from "three";
import { DWELL, EYE, EXIT, FORK, type Item, type Shape } from "./sim";
import { SIDE } from "./camera-format";
const beltY = 0.54,
  geo = new T.BoxGeometry(),
  metal = new Map<string, T.MeshStandardMaterial>();
function material(color: string) {
  if (!metal.has(color))
    metal.set(color, new T.MeshStandardMaterial({ color, roughness: 0.72 }));
  return metal.get(color)!;
}
export function box(
  parent: T.Object3D,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: string,
) {
  const m = new T.Mesh(geo, material(color));
  m.position.set(x, y, z);
  m.scale.set(w, h, d);
  parent.add(m);
  return m;
}
const ring = new T.ExtrudeGeometry(
  (() => {
    const s = new T.Shape();
    s.absarc(0, 0, 0.4, 0, 2 * Math.PI, false);
    const h = new T.Path();
    h.absarc(0, 0, 0.235, 0, 2 * Math.PI, true);
    s.holes.push(h);
    return s;
  })(),
  { depth: 0.14, bevelEnabled: false, curveSegments: 10 },
);
ring.rotateX(-Math.PI / 2);
const cap = new T.CylinderGeometry(0.237, 0.237, 0.19, 8);
export function part(s: Shape, rotor = false) {
  const g = new T.Group(),
    rim = new T.Mesh(ring, material("#d2baa0"));
  g.add(rim);
  if (s.plug) {
    const p = new T.Mesh(cap, material("#d2baa0"));
    p.position.y = 0.095;
    g.add(p);
  }
  for (const x of [-0.32, 0.32])
    box(g, x, 0.08, 0, 0.21, 0.12, 0.19, "#a39c91");
  if (rotor) box(g, 0.22, 0.22, 0, 0.31, 0.09, 0.19, "#22bfd4");
  g.rotation.y = s.angle;
  g.scale.setScalar(s.size);
  rim.material = material(s.finish > 0.5 ? "#c7b49a" : "#d2baa0");
  return g;
}
export class World {
  scene = new T.Scene();
  renderer: T.WebGLRenderer;
  camera = new T.OrthographicCamera();
  eye = new T.OrthographicCamera(-0.56, 0.56, 0.56, -0.56, 0.01, 1.55);
  target = new T.WebGLRenderTarget(SIDE, SIDE);
  nodes = new Map<number, T.Group>();
  lab = new T.Group();
  gate: T.Mesh;
  pan = new T.Vector3(0, 0, 1);
  zoom = 1;
  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.scene.background = new T.Color("#aec6ca");
    this.scene.add(new T.HemisphereLight(0xfff6df, 0x9ac2d4, 2.1));
    const sun = new T.DirectionalLight(0xffeed7, 2.6);
    sun.position.set(-3, 8, 5);
    this.scene.add(sun);
    const floor = box(this.scene, 0, -0.24, 0, 170, 0.35, 170, "#98aeb2");
    const grid = new T.GridHelper(110, 110, 0x90a6ab, 0x90a6ab);
    grid.position.y = floor.position.y + 0.18;
    this.scene.add(grid);
    const belt = (x: number, z: number, length: number, turn = false) => {
      const g = new T.Group();
      g.position.set(x, 0, z);
      if (turn) g.rotation.y = Math.PI / 2;
      this.scene.add(g);
      box(g, 0, 0.31, 0, length, 0.44, 1.38, "#384c58");
      box(g, 0, beltY - 0.015, 0, length, 0.03, 1.16, "#253745");
      for (const side of [-0.65, 0.65])
        box(g, 0, 0.54, side, length, 0.08, 0.085, "#bdc5bf");
      for (let a = -length / 2 + 0.25; a < length / 2; a += 0.5)
        box(g, a, beltY + 0.002, 0, 0.023, 0.004, 1.12, "#3d505a");
    };
    belt(0, 0, 13);
    belt(2, 2.03, 2.8, true);
    belt(30, 0, 13);
    this.scene.add(this.lab);
    this.lab.position.set(30, beltY + 0.009, 0);
    const dock = (x: number, z: number, accent: string) => {
      box(this.scene, x, 0.25, z, 1.65, 0.5, 1.95, "#3a5360");
      for (const side of [-0.83, 0.83])
        box(this.scene, x, 0.89, z + side, 1.62, 1, 0.29, "#e0e1d5");
      box(this.scene, x, 1.48, z, 1.72, 0.28, 2.0, "#eff0e1");
      box(this.scene, x, 1.66, z, 0.9, 0.095, 1.4, accent);
      for (let a = -0.4; a <= 0.4; a += 0.2)
        box(this.scene, x + a, 1.72, z, 0.06, 0.04, 0.68, "#455e68");
    };
    dock(-6.25, 0, "#648fc7");
    dock(6.25, 0, "#64b193"); // An open receiving crate faces the branch, unlike the two through-portals.
    box(this.scene, 2, 0.26, 3.66, 1.95, 0.56, 1.48, "#455966");
    for (const x of [1.1, 2.9])
      box(this.scene, x, 0.69, 3.66, 0.17, 0.73, 1.49, "#d7c9a8");
    box(this.scene, 2, 0.7, 4.33, 1.96, 0.77, 0.16, "#c69950");
    box(this.scene, 2, 0.64, 4.43, 1.18, 0.28, 0.08, "#384751");
    for (const x of [1.58, 1.86, 2.14, 2.42])
      box(this.scene, x, 0.64, 4.48, 0.11, 0.17, 0.02, "#e9b669").rotation.z =
        -0.35;
    for (const x of [-6.25, 6.25]) {
      box(this.scene, x, 0.96, 1, 0.94, 0.36, 0.08, "#344a58");
      box(
        this.scene,
        x - 0.12,
        0.99,
        1.055,
        0.42,
        0.09,
        0.025,
        x < 0 ? "#82b4d4" : "#82c9a8",
      );
    }
    for (const [x, z, w, d] of [
      [0, 0, 13.3, 1.5],
      [2, 2, 1.5, 3.9],
      [-6.25, 0, 1.98, 2.2],
      [6.25, 0, 1.98, 2.2],
      [2, 3.66, 2.16, 1.65],
    ])
      box(this.scene, x + 0.12, -0.055, z + 0.09, w, 0.018, d, "#788d92");
    box(this.scene, 0, 1, -0.92, 0.27, 2, 0.28, "#567680");
    box(this.scene, 0, 1.95, -0.38, 0.5, 0.23, 1.32, "#d8e1de");
    box(this.scene, 0, 1.76, 0, 0.44, 0.18, 0.42, "#236170");
    for (const x of [-0.58, 0.58])
      box(this.scene, x, 0.56, 0, 0.025, 0.012, 1.15, "#64f0e0");
    box(this.scene, 1.97, 0.65, -0.79, 0.57, 0.52, 0.4, "#e5a857");
    this.gate = box(this.scene, 2.29, 0.72, -0.54, 0.82, 0.13, 0.12, "#e2a648");
    this.eye.up.set(0, 0, -1);
    this.target.texture.colorSpace = T.SRGBColorSpace;
    let start: { x: number; y: number } | undefined;
    canvas.onpointerdown = (e) => {
      start = { x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    };
    canvas.onpointermove = (e) => {
      if (!start) return;
      const dx = ((e.clientX - start.x) * 0.015) / this.zoom,
        dy = ((e.clientY - start.y) * 0.022) / this.zoom;
      this.pan.x -= dx * 0.92 + dy * 0.39;
      this.pan.z -= dy * 0.92 - dx * 0.39;
      start = { x: e.clientX, y: e.clientY };
    };
    canvas.onpointerup = canvas.onpointercancel = () => {
      start = undefined;
    };
    canvas.onwheel = (e) => {
      e.preventDefault();
      this.zoom = T.MathUtils.clamp(
        this.zoom * Math.exp(-e.deltaY * 0.001),
        0.65,
        2.3,
      );
    };
  }
  installSpinBed() {
    // Side-mounted servo housings lie outside the 24px inspection field.
    for (const z of [-0.82, 0.82]) {
      box(this.scene, 0, 0.36, z, 1.65, 0.54, 0.4, "#56677e");
      box(this.scene, 0, 0.64, z, 1.4, 0.07, 0.35, "#a4a0d5");
      for (const x of [-0.48, -0.24, 0, 0.24, 0.48])
        box(this.scene, x, 0.69, z, 0.12, 0.03, 0.21, "#dcd8e6");
    }
  }
  sync(
    items: ReadonlyArray<
      Pick<Item, "id" | "age" | "route" | "shape" | "rotor" | "angle">
    >,
  ) {
    const holding = items.some(
      (p) =>
        p.route === "hold" &&
        p.age >= FORK + (p.rotor ? DWELL : 0) &&
        p.age < FORK + (p.rotor ? DWELL : 0) + 6,
    );
    this.gate.rotation.y = holding ? -0.92 : 0;
    this.gate.position.z = holding ? -0.23 : -0.54;
    const live = new Set(items.map((p) => p.id));
    for (const [id, g] of this.nodes)
      if (!live.has(id)) {
        g.removeFromParent();
        this.nodes.delete(id);
      }
    for (const p of items) {
      let g = this.nodes.get(p.id);
      if (!g) {
        g = part(p.shape, p.rotor);
        this.nodes.set(p.id, g);
        this.scene.add(g);
      }
      const age = p.rotor && p.age > EYE ? Math.max(EYE, p.age - DWELL) : p.age;
      if (p.angle !== undefined) g.rotation.y = p.angle;
      const x =
        age <= EYE
          ? (age - EYE) * 0.19
          : age < FORK
            ? (age - EYE) * 0.2
            : 2 +
              (p.route === "hold" ? 0 : ((age - FORK) * 4.3) / (EXIT - FORK));
      g.position.set(
        x,
        beltY + 0.009,
        (p.route === "hold"
          ? (Math.max(0, age - FORK) * 3.6) / (EXIT - FORK)
          : 0) + p.shape.offset,
      );
    }
  }
  capture(shape?: Shape, rotor = false) {
    // No shape argument: photograph the item currently at the production eye.
    if (this.renderer.getContext().isContextLost())
      throw Error("GPU 接続が失われました");
    const x = shape ? 30 : 0;
    if (shape) {
      this.lab.clear();
      const g = part(shape, rotor);
      g.position.z = shape.offset;
      this.lab.add(g);
    }
    return this.captureAt(x, 0);
  }
  captureAt(x: number, z: number) {
    this.eye.position.set(x, 1.56, z);
    this.eye.lookAt(x, 0.5, z);
    const rgba = new Uint8Array(SIDE * SIDE * 4),
      rgb = new Uint8Array(SIDE * SIDE * 3);
    this.renderer.setRenderTarget(this.target);
    try {
      this.renderer.render(this.scene, this.eye);
      this.renderer.readRenderTargetPixels(this.target, 0, 0, SIDE, SIDE, rgba);
    } finally {
      this.renderer.setRenderTarget(null);
    }
    for (let y = 0; y < SIDE; y++)
      for (let u = 0; u < SIDE; u++) {
        const i = ((SIDE - 1 - y) * SIDE + u) * 4;
        rgb.set(rgba.subarray(i, i + 3), (y * SIDE + u) * 3);
      }
    return rgb;
  }
  draw() {
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight;
    if (!w || !h) return;
    const scale = Math.max(4.5, (8.5 * h) / w) / this.zoom;
    this.camera.left = (-scale * w) / h;
    this.camera.right = -this.camera.left;
    this.camera.top = scale;
    this.camera.bottom = -scale;
    this.camera.position.copy(this.pan).add(new T.Vector3(6, 12, 15));
    this.camera.lookAt(this.pan);
    this.camera.updateProjectionMatrix();
    if (
      Math.abs(this.canvas.width - w * this.renderer.getPixelRatio()) >= 1 ||
      Math.abs(this.canvas.height - h * this.renderer.getPixelRatio()) >= 1
    )
      this.renderer.setSize(w, h, false);
    this.renderer.render(this.scene, this.camera);
  }
  marker(x: number, z: number) {
    const p = new T.Vector3(x, 1.85, z).project(this.camera);
    return [(1 + p.x) * 50, (1 - p.y) * 50];
  }
}
