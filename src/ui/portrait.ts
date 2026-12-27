import { AmbientLight, Box3, Color, DirectionalLight, type Object3D, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from "three";

const [WIDE, TALL] = [240, 300];

/** A small picture of a character from the front, a little to one side. */
export async function portraitOf(model: Object3D): Promise<Blob | null> {
  const before = model.parent;
  const scene = new Scene();
  scene.background = new Color("#4b5259");
  const sun = new DirectionalLight("white", 2);
  sun.position.set(2, 4, 5);
  scene.add(new AmbientLight("white", 1), sun, model);
  const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  try {
    renderer.setSize(WIDE, TALL, false);
    model.updateMatrixWorld(true);
    const box = new Box3().setFromObject(model, true);
    const size = box.getSize(new Vector3());
    const middle = box.getCenter(new Vector3());
    const camera = new PerspectiveCamera(20, WIDE / TALL, 0.01, 1000);
    // Arms held out would make the body tiny, so they may run out of the picture.
    const away = Math.max(size.y * 1.08, Math.min(size.x, size.y * 0.62) * (TALL / WIDE)) / 2 / Math.tan((10 * Math.PI) / 180) + size.z / 2;
    camera.position.copy(middle).add(new Vector3(0.32, 0.08, 1).normalize().multiplyScalar(away));
    camera.lookAt(middle);
    renderer.render(scene, camera);
    return await new Promise((ok) => renderer.domElement.toBlob(ok, "image/webp", 0.86));
  } finally {
    if (before) before.add(model); else model.removeFromParent();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
