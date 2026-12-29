import { ArcRotateCamera, Scene, Vector3 } from '@babylonjs/core';

export class CameraRig {
  readonly camera: ArcRotateCamera;
  private orthoSize = 13.5;
  private minSize = 6.5;
  private maxSize = 30;
  private aspect = 1;
  private wheelHandler: (e: WheelEvent) => void;

  constructor(scene: Scene, canvas: HTMLCanvasElement, private mapWidth: number, private mapDepth: number, spawn: Vector3) {
    this.camera = new ArcRotateCamera('isoCamera', -Math.PI / 4, 0.88, 48, spawn.clone(), scene);
    this.camera.mode = ArcRotateCamera.ORTHOGRAPHIC_CAMERA;
    this.camera.inputs.clear();
    this.resize(canvas);
    this.wheelHandler = (e: WheelEvent) => {
      e.preventDefault();
      this.zoomBy(Math.sign(e.deltaY) * 1.4);
    };
    canvas.addEventListener('wheel', this.wheelHandler, { passive: false });
  }

  resize(canvas: HTMLCanvasElement) {
    this.aspect = Math.max(0.5, canvas.clientWidth / Math.max(1, canvas.clientHeight));
    this.applyOrtho();
  }

  zoomBy(delta: number) {
    this.orthoSize = Math.max(this.minSize, Math.min(this.maxSize, this.orthoSize + delta));
    this.applyOrtho();
  }

  getOrthoSize(): number {
    return this.orthoSize;
  }

  private applyOrtho() {
    this.camera.orthoTop = this.orthoSize;
    this.camera.orthoBottom = -this.orthoSize;
    this.camera.orthoLeft = -this.orthoSize * this.aspect;
    this.camera.orthoRight = this.orthoSize * this.aspect;
  }

  snapTo(target: Vector3) {
    const limitX = Math.max(2, this.mapWidth / 2 - 4);
    const limitZ = Math.max(2, this.mapDepth / 2 - 4);
    this.camera.target.set(
      Math.max(-limitX, Math.min(limitX, target.x)),
      0.8,
      Math.max(-limitZ, Math.min(limitZ, target.z)),
    );
  }

  follow(target: Vector3, dt: number) {
    const limitX = Math.max(2, this.mapWidth / 2 - 4);
    const limitZ = Math.max(2, this.mapDepth / 2 - 4);
    const tx = Math.max(-limitX, Math.min(limitX, target.x));
    const tz = Math.max(-limitZ, Math.min(limitZ, target.z));
    const k = Math.min(1, dt * 5.5);
    this.camera.target.x += (tx - this.camera.target.x) * k;
    this.camera.target.z += (tz - this.camera.target.z) * k;
    this.camera.target.y = 0.8;
  }

  dispose(canvas: HTMLCanvasElement) {
    canvas.removeEventListener('wheel', this.wheelHandler);
  }
}
