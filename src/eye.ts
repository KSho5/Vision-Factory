import * as T from "three";
import { SIDE } from "./camera-format";
/** Shared optical path for the fixture and every production camera. */
export function readEye(
  renderer: T.WebGLRenderer,
  scene: T.Scene,
  eye: T.OrthographicCamera,
  target: T.WebGLRenderTarget,
  x: number,
  z: number,
) {
  if (renderer.getContext().isContextLost())
    throw Error("GPU 接続が失われました");
  eye.position.set(x, 1.56, z);
  eye.lookAt(x, 0.5, z);
  const rgba = new Uint8Array(SIDE * SIDE * 4),
    rgb = new Uint8Array(SIDE * SIDE * 3);
  renderer.setRenderTarget(target);
  try {
    renderer.render(scene, eye);
    renderer.readRenderTargetPixels(target, 0, 0, SIDE, SIDE, rgba);
  } finally {
    renderer.setRenderTarget(null);
  }
  for (let y = 0; y < SIDE; y++)
    for (let u = 0; u < SIDE; u++) {
      const i = ((SIDE - 1 - y) * SIDE + u) * 4;
      rgb.set(rgba.subarray(i, i + 3), (y * SIDE + u) * 3);
    }
  return rgb;
}
