import * as T from "three";
import { box } from "./world";
import { H, W, veins, type Kind } from "./factory";
export const X = (i: number) => 2 * ((i % W) - (W - 1) / 2),
  Z = (i: number) => 2 * (Math.floor(i / W) - (H - 1) / 2);
const ink = "#273b48",
  steel = "#607785",
  enamel = "#e5ddc9",
  amber = "#eba94b",
  blue = "#5183a3",
  teal = "#40bbc0";
const cylinder = new T.CylinderGeometry(1, 1, 1, 16),
  cone = new T.ConeGeometry(1, 1, 8);
function kit(g: T.Group) {
  const b = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
  ) => box(g, x, y, z, w, h, d, color);
  const drum = (
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    color: string,
    point = false,
  ) => {
    const m: T.Mesh = b(x, y, z, r, h, r, color);
    m.geometry = point ? cone : cylinder;
    return m;
  };
  return { b, drum };
}
// Consolidate the static castings into batches. Geometry and workshop paints are shared.
function batch(g: T.Group) {
  const buckets = new Map<string, T.Mesh[]>();
  for (const m of [...g.children])
    if (m instanceof T.Mesh && !m.name) {
      const key = m.geometry.uuid + m.material.uuid;
      const a = buckets.get(key) ?? [];
      a.push(m);
      buckets.set(key, a);
    }
  for (const a of buckets.values()) {
    if (a.length < 2) continue;
    const inst = new T.InstancedMesh(a[0].geometry, a[0].material, a.length);
    a.forEach((m, i) => {
      m.updateMatrix();
      inst.setMatrixAt(i, m.matrix);
      g.remove(m);
    });
    g.add(inst);
  }
  return g;
}
const templates = new Map<Kind, T.Group>();
export function machine(k: Kind) {
  if (templates.has(k)) return templates.get(k)!.clone();
  const g = new T.Group(),
    { b, drum } = kit(g);
  for (const x of [-0.66, 0.66]) b(x, 0.14, 0, 0.26, 0.28, 1.35, ink);
  b(0, 0.33, 0, 1.92, 0.27, 1.52, steel);
  b(0, 0.48, 0, 1.94, 0.11, 1.41, enamel);
  b(0, 0.515, 0, 1.86, 0.05, 1.34, "#253745");
  if (k === "belt" || k === "fork") {
    for (let x = -0.86; x < 1; x += 0.31)
      b(x, 0.543, 0, 0.024, 0.008, 1.26, steel);
    for (const s of [-1, 1]) {
      b(0.48, 0.551, s * 0.12, 0.075, 0.016, 0.3, "#93aaa9").rotation.y =
        -s * 0.68;
      b(0, 0.46, s * 0.757, 1.4, 0.075, 0.045, amber);
    }
    if (k === "fork") {
      drum(0, 0.56, 0, 0.41, 0.06, amber);
      b(0.06, 0.61, 0.18, 0.13, 0.09, 0.68, ink).rotation.y = -0.6;
    }
  }
  if (k === "mine") {
    b(-0.28, 0.99, -0.46, 0.43, 1.1, 0.52, ink);
    for (const z of [-0.52, 0.52]) {
      b(-0.36, 1.39, z, 0.22, 2.04, 0.22, amber).rotation.z = -0.18;
      b(-0.18, 2.32, z, 1.5, 0.23, 0.25, enamel);
    }
    b(0.37, 2.35, 0, 0.67, 0.36, 1.22, amber);
    const drill = new T.Group();
    drill.name = "drill";
    const t = kit(drill);
    t.drum(0.36, 1.65, 0, 0.13, 1.12, steel);
    for (let i = 0; i < 4; i++)
      t.drum(
        0.36,
        0.95 + i * 0.17,
        0,
        0.27 + i * 0.028,
        0.32,
        ink,
        true,
      ).rotation.z = Math.PI;
    g.add(drill);
  }
  if (k === "furnace") {
    drum(-0.06, 0.99, 0, 0.71, 0.9, "#9f5842");
    drum(-0.06, 1.48, 0, 0.73, 0.16, enamel);
    drum(-0.12, 1.66, -0.07, 0.48, 0.25, steel);
    drum(-0.34, 1.99, -0.18, 0.19, 0.64, ink);
    drum(-0.34, 2.31, -0.18, 0.23, 0.1, enamel);
    b(0.02, 0.91, 0.64, 0.83, 0.43, 0.13, ink);
    for (let i = 0; i < 4; i++)
      b(-0.24 + i * 0.17, 0.91, 0.72, 0.09, 0.23, 0.03, "#ffac4e");
  }
  if (k === "press") {
    for (const z of [-0.62, 0.62])
      for (const x of [-0.48, 0.48]) drum(x, 1.12, z, 0.088, 1.25, steel);
    b(0, 1.83, 0, 1.48, 0.33, 1.52, blue);
    drum(0, 2.09, 0, 0.36, 0.28, enamel);
    b(0, 1.35, 0, 0.91, 0.26, 0.95, ink).name = "ram";
  }
  if (k === "gate" || k === "precise") {
    for (const x of [-0.67, 0.67]) b(x, 0.55, 0, 0.055, 0.02, 1.38, teal);
    b(-0.12, 1.22, -0.77, 0.26, 1.53, 0.22, steel);
    b(-0.12, 1.99, -0.36, 0.45, 0.22, 1.08, enamel);
    drum(-0.1, 1.79, 0, 0.18, 0.22, ink);
    b(-0.12, 2.14, -0.34, 0.3, 0.09, 0.7, k === "gate" ? teal : amber);
    if (k === "precise") b(0.72, 1.12, -0.58, 0.27, 1.18, 0.29, amber);
  }
  if (k === "gate" || k === "precise" || k === "fork") {
    // Reject/alternate chute goes to the right of the through lane, not straight on.
    b(0.02, 0.401, 0.82, 0.92, 0.22, 0.38, steel);
    for (const sign of [-1, 1])
      b(sign * 0.42, 0.537, 0.81, 0.07, 0.07, 0.35, amber);
    for (let i = 0; i < 3; i++)
      b(0.67, 0.87, -0.47 + i * 0.31, 0.18, 0.58, 0.12, steel);
    b(0.66, 1.18, -0.12, 0.24, 0.09, 0.94, k === "fork" ? amber : teal);
  }
  if (k === "dock" || k === "bin") {
    for (const z of [-0.64, 0.64])
      b(0.03, 0.9, z, 1.65, 0.76, 0.17, k === "bin" ? "#ae7565" : "#548c84");
    b(0.77, 0.88, 0, 0.15, 0.7, 1.44, enamel);
    if (k === "dock") {
      for (const z of [-0.74, 0.74]) b(0.42, 1.3, z, 0.19, 1.75, 0.21, ink);
      b(0.43, 2.18, 0, 0.7, 0.22, 1.87, enamel);
      b(0.45, 2.31, 0, 0.43, 0.08, 1.32, "#62ba9e");
      b(0.46, 1.89, 0, 0.11, 0.38, 0.11, amber);
      b(0.03, 0.94, 0.743, 1.05, 0.26, 0.05, ink);
      for (let j = 0; j < 3; j++)
        b(-0.24 + j * 0.25, 0.95, 0.778, 0.13, 0.085, 0.035, "#8ed9bc");
    }
  }
  if (k === "node") {
    b(0, 1.28, 0, 1.35, 1.51, 1.22, ink);
    for (let n = 0; n < 5; n++) {
      b(0, 0.72 + n * 0.27, 0.64, 1.17, 0.18, 0.08, steel);
      b(-0.35, 0.72 + n * 0.27, 0.69, 0.23, 0.055, 0.03, teal);
    }
    for (const x of [-0.64, 0.64]) b(x, 1.3, 0, 0.12, 1.58, 1.34, enamel);
    b(0, 2.1, 0, 1.44, 0.13, 1.35, "#8672ab");
  }
  if (k === "generator") {
    const motor = drum(0, 1, 0, 0.51, 1.33, amber);
    motor.rotation.z = Math.PI / 2;
    for (const x of [-0.61, -0.38, 0.38, 0.61])
      drum(x, 1, 0, 0.54, 0.11, steel).rotation.z = Math.PI / 2;
    b(-0.4, 1.48, -0.37, 0.24, 0.88, 0.26, ink);
    b(0.28, 1.48, 0, 0.48, 0.22, 0.43, enamel);
  }
  batch(g);
  g.traverse((o) => {
    if (o instanceof T.Mesh) o.castShadow = o.receiveShadow = true;
  });
  templates.set(k, g);
  return g.clone();
}
export function site() {
  const g = new T.Group(),
    { b, drum } = kit(g);
  b(0, -1.21, 0, 180, 0.3, 180, "#778d94");
  // Recessed service channel with twin conduits and access grates beyond the lot.
  for (const z of [-H - 1.05, H + 1.05]) {
    b(0, -0.9, z, 2 * W + 1.4, 0.26, 1.08, ink);
    for (const d of [-0.22, 0.22])
      b(0, -0.71, z + d, 2 * W + 1.1, 0.22, 0.2, steel);
    for (let x = -W; x <= W; x += 0.72)
      b(x, -0.55, z, 0.17, 0.12, 0.9, "#8d9b98");
  }
  b(0, -0.55, 0, 2 * W + 0.68, 0.98, 2 * H + 0.68, steel);
  b(0, -0.12, 0, 2 * W + 0.58, 0.14, 2 * H + 0.58, enamel);
  for (let i = 0; i < W * H; i++) {
    b(
      X(i),
      -0.045,
      Z(i),
      1.992,
      0.08,
      1.992,
      (Math.floor(i / W) + (i % W)) % 3 ? "#a9b6b1" : "#a7b3ac",
    );
    if (veins.includes(i))
      for (let j = 0; j < 7; j++) {
        const r = drum(
          X(i) + Math.sin(j * 2) * 0.55,
          0.06,
          Z(i) + Math.cos(j * 2) * 0.53,
          0.26,
          0.42,
          "#ad7d5b",
          true,
        );
        r.rotation.z = 0.24 * j;
      }
  }
  // Bolted quay edge, loading apron and service pipes give the working floor a scale.
  for (const z of [-H - 0.18, H + 0.18]) {
    b(0, -0.42, z, 2 * W + 0.3, 0.12, 0.28, ink);
    for (let x = -W + 0.55; x < W; x += 2) {
      b(x, -0.49, z, 0.18, 0.76, 0.36, steel);
      b(x, 0.001, z, 0.66, 0.05, 0.15, amber);
    }
  }
  for (const x of [-W + 0.2, W - 0.2])
    for (const z of [-H + 0.2, H - 0.2]) {
      drum(x, 0.08, z, 0.14, 0.18, ink);
      drum(x, 0.28, z, 0.065, 0.3, amber);
    }
  batch(g);
  g.traverse((o) => {
    if (o instanceof T.Mesh) o.receiveShadow = true;
  });
  return g;
}
// A side-fed belt gets a receiving roller and a curved stripe into its outgoing lane.
export function sideFeed(g: T.Group, side: number) {
  const { b } = kit(g);
  b(0, 0.46, side * 0.83, 1.05, 0.14, 0.35, steel);
  b(0, 0.535, side * 0.82, 0.92, 0.02, 0.34, ink);
  let x = 0,
    z = side * 0.94;
  for (let j = 1; j <= 6; j++) {
    const t = j / 6,
      nx = 0.78 * t * t,
      nz = side * 0.94 * (1 - t) ** 2;
    const stripe = b(
      (x + nx) / 2,
      0.551,
      (z + nz) / 2,
      0.055,
      0.015,
      Math.hypot(nx - x, nz - z),
      "#8ca8a4",
    );
    stripe.rotation.y = Math.atan2(nx - x, nz - z);
    x = nx;
    z = nz;
  }
}
const rock = new T.IcosahedronGeometry(1, 0);
export function cargo(p: import("./factory").Cargo) {
  const g = new T.Group(),
    { b, drum } = kit(g);
  if (p.sku === "ore") {
    const m: T.Mesh = b(-0.06, 0.23, 0, 0.44, 0.36, 0.37, "#af7353");
    m.geometry = rock;
    m.rotation.set(0.23, 0.45, 0.28);
    const chip: T.Mesh = b(0.18, 0.13, 0.13, 0.25, 0.21, 0.22, "#d09b68");
    chip.geometry = rock;
    chip.rotation.z = 0.6;
  } else
    for (let i = 0; i < 2; i++)
      b(0, 0.07 + i * 0.09, 0, 0.82, 0.08, 0.54, i ? "#c2d2d5" : steel);
  return g;
}
