import {
  Color3, Color4, DirectionalLight, Engine, HemisphericLight, ImageProcessingConfiguration,
  MeshBuilder, Scene, ShadowGenerator, TransformNode, Vector3,
} from '@babylonjs/core';
import type { MapDef } from '@aetheria/shared';
import { createWorldMaterials, type WorldMaterials } from './materials.js';
import { buildStructures } from './structures.js';
import { createProps, type WorldProps } from './props.js';

export class LorenciaWorld {
  readonly materials: WorldMaterials;
  readonly shadow: ShadowGenerator;
  readonly sun: DirectionalLight;
  readonly props: WorldProps;
  readonly pickables: TransformNode[] = [];
  private root: TransformNode;

  constructor(private scene: Scene, private engine: Engine, map: MapDef) {
    this.scene.clearColor = Color4.FromHexString(map.ambientColor + 'ff');
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogDensity = 0.003;
    this.scene.fogColor = Color3.FromHexString(map.ambientColor);
    this.scene.imageProcessingConfiguration.toneMappingEnabled = true;
    this.scene.imageProcessingConfiguration.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    this.scene.imageProcessingConfiguration.contrast = 1.12;
    this.scene.imageProcessingConfiguration.exposure = 1.08;
    this.materials = createWorldMaterials(scene);
    this.root = new TransformNode('lorenciaWorld', scene);

    const highQuality = engine.getCaps().maxTextureSize >= 4096 && (navigator.hardwareConcurrency ?? 4) >= 4;
    engine.setHardwareScalingLevel(highQuality ? 1 / Math.min(window.devicePixelRatio || 1, 1.5) : 1.4);

    const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
    hemi.intensity = 0.72;
    hemi.diffuse = Color3.FromHexString(map.ambientColor);
    hemi.groundColor = Color3.FromHexString('#454b38');

    this.sun = new DirectionalLight('sun', new Vector3(-0.55, -1, -0.35), scene);
    this.sun.intensity = 1.05;
    this.sun.diffuse = Color3.FromHexString('#fff3d6');
    this.sun.position = new Vector3(30, 45, 20);
    this.sun.autoCalcShadowZBounds = true;
    this.shadow = new ShadowGenerator(highQuality ? 2048 : 1024, this.sun);
    this.shadow.useBlurExponentialShadowMap = true;
    this.shadow.blurKernel = highQuality ? 12 : 6;
    this.shadow.darkness = 0.28;

    const ground = MeshBuilder.CreateGround('ground', { width: map.width, height: map.depth }, scene);
    ground.material = this.materials.grass;
    ground.receiveShadows = true;
    ground.isPickable = true;

    const plaza = MeshBuilder.CreateDisc('plaza', { radius: 10.5, tessellation: 36 }, scene);
    plaza.rotation.x = Math.PI / 2;
    plaza.position.y = 0.025;
    plaza.material = this.materials.cobble;
    plaza.receiveShadows = true;
    plaza.isPickable = true;

    const roadNS = MeshBuilder.CreateGround('roadNS', { width: 6.4, height: map.depth - 2 }, scene);
    roadNS.position.y = 0.02;
    roadNS.material = this.materials.road;
    roadNS.isPickable = true;

    const roadEW = MeshBuilder.CreateGround('roadEW', { width: map.width - 2, height: 6.4 }, scene);
    roadEW.position.y = 0.022;
    roadEW.material = this.materials.road;
    roadEW.isPickable = true;

    const border = MeshBuilder.CreateTorus('plazaBorder', { diameter: 21.2, thickness: 0.35, tessellation: 40 }, scene);
    border.position.y = 0.12;
    border.material = this.materials.darkStone;
    border.isPickable = false;

    this.pickables.push(ground, plaza, roadNS, roadEW);

    const layout = map.layout;
    if (layout) {
      const casters = buildStructures(scene, this.materials, layout);
      this.props = createProps(scene, this.materials, layout, casters);
      for (const c of this.props.casters) this.shadow.addShadowCaster(c);
    } else {
      this.props = {
        casters: [],
        update: () => {},
        dispose: () => {},
      };
      this.buildFallbackProps(map);
    }
    Object.values(this.materials).forEach(m => m.freeze());
  }

  private buildFallbackProps(map: MapDef) {
    const stone = this.materials.stone;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r = map.type === 'city' ? 18 : 14;
      const rock = MeshBuilder.CreatePolyhedron('fallbackProp' + i, { type: 1, size: 1.2 + (i % 3) * 0.5 }, this.scene);
      rock.position.set(Math.cos(a) * r, 0.8, Math.sin(a) * r);
      rock.material = stone;
      rock.isPickable = false;
      this.shadow.addShadowCaster(rock);
    }
  }

  update(dt: number, time: number) {
    this.props.update(dt, time);
  }

  dispose() {
    this.props.dispose();
    this.root.dispose(false, true);
    this.shadow.dispose();
  }
}
