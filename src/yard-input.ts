import { W, neighbor } from "./factory";
import type { YardView } from "./factory-view";
// Gestures have a single owner until release. Pan and cancelled clicks never commit.
export function controls(
  canvas: HTMLCanvasElement,
  view: YardView,
  h: {
    ready: () => boolean;
    belt: () => boolean;
    hover: (i: number) => void;
    act: (i: number) => void;
    start: (i: number) => boolean;
    extend: (from: number, to: number, d: number) => boolean;
    inspect: () => boolean;
  },
) {
  let mode: "idle" | "click" | "belt" | "pan" | "stopped" = "idle",
    id = -1,
    last = -1,
    x = 0,
    y = 0;
  const reset = () => {
    if (id >= 0 && canvas.hasPointerCapture(id))
      canvas.releasePointerCapture(id);
    mode = "idle";
    id = last = -1;
  };
  // A captured stroke can leave the canvas or cross a floating view control.
  const pick = (x: number, y: number) =>
    document.elementFromPoint(x, y) === canvas
      ? view.pick(x, y, h.inspect())
      : -1;
  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.onpointerdown = (e) => {
    if (!h.ready() || id >= 0) return;
    canvas.focus({ preventScroll: true });
    x = e.clientX;
    y = e.clientY;
    id = e.pointerId;
    canvas.setPointerCapture(id);
    if (e.button !== 0 || e.shiftKey) {
      mode = "pan";
      h.hover(-1);
      return;
    }
    last = pick(x, y);
    if (last < 0) {
      mode = "stopped";
      return;
    }
    if (h.belt()) {
      mode = h.start(last) ? "belt" : "stopped";
    } else mode = "click";
  };
  canvas.onpointermove = (e) => {
    if (id >= 0 && e.pointerId !== id) return;
    if (mode === "pan") {
      view.shift(e.clientX - x, e.clientY - y);
      x = e.clientX;
      y = e.clientY;
      return;
    }
    const i = pick(e.clientX, e.clientY);
    h.hover(i);
    if (
      mode === "click" &&
      (Math.hypot(e.clientX - x, e.clientY - y) > 7 || i !== last)
    )
      mode = "stopped";
    if (mode !== "belt") return;
    if (i < 0) {
      mode = "stopped";
      return;
    }
    while (last !== i) {
      const dx = (i % W) - (last % W),
        dz = Math.floor(i / W) - Math.floor(last / W);
      const d =
          Math.abs(dx) >= Math.abs(dz) ? (dx > 0 ? 0 : 2) : dz > 0 ? 1 : 3,
        n = neighbor(last, d);
      if (n < 0 || !h.extend(last, n, d)) {
        mode = "stopped";
        return;
      }
      last = n;
    }
  };
  canvas.onpointerup = (e) => {
    if (id !== e.pointerId) return;
    const i = pick(e.clientX, e.clientY);
    if (mode === "click" && last === i && i >= 0) h.act(i);
    reset();
    h.hover(i);
  };
  canvas.onlostpointercapture = canvas.onpointercancel = () => {
    mode = "idle";
    id = last = -1;
  };
  canvas.onpointerleave = () => h.hover(-1);
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (!h.ready()) return;
      e.preventDefault();
      reset();
      view.scale(
        Math.exp(
          -Math.sign(e.deltaY) * Math.min(0.24, Math.abs(e.deltaY) * 0.005),
        ),
        e.clientX,
        e.clientY,
      );
      h.hover(pick(e.clientX, e.clientY));
    },
    { passive: false },
  );
  return reset;
}
