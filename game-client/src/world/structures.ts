import { Color3, Mesh, MeshBuilder, Scene, StandardMaterial, TransformNode, Vector3 } from '@babylonjs/core';
import type { CityLayout, StructureDef } from '@aetheria/shared';
import type { WorldMaterials } from './materials.js';

function box(name: string, scene: Scene, w: number, h: number, d: number, x: number, y: number, z: number, mat: StandardMaterial, parent?: TransformNode): Mesh {
  const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
  m.position.set(x, y, z);
  m.material = mat;
  if (parent) m.parent = parent;
  m.isPickable = false;
  return m;
}

function gableRoof(root: TransformNode, scene: Scene, mats: WorldMaterials, w: number, d: number, baseY: number, color?: string) {
  const mat = color ? mats.roof.clone('roofCustom') : mats.roof;
  if (color) (mat as StandardMaterial).diffuseColor = Color3.FromHexString(color);
  const rise = 2.0;
  const slope = Math.hypot(d / 2, rise);
  const angle = Math.atan2(rise, d / 2);
  for (const sign of [-1, 1]) {
    const panel = MeshBuilder.CreateBox(root.name + 'Roof' + sign, { width: w + 0.8, height: 0.28, depth: slope + 0.3 }, scene);
    panel.position.set(0, baseY + rise / 2, sign * d / 4);
    panel.rotation.x = -sign * angle;
    panel.material = mat;
    panel.parent = root;
    panel.isPickable = false;
  }
  const ridge = box(root.name + 'Ridge', scene, w + 1, 0.25, 0.35, 0, baseY + rise, 0, mats.timber, root);
  void ridge;
}

function buildHouse(root: TransformNode, scene: Scene, mats: WorldMaterials, def: StructureDef, casters: Mesh[]) {
  const { width: w, depth: d, height: h } = def;
  box(def.id + 'Foundation', scene, w + 0.24, 0.55, d + 0.24, 0, 0.28, 0, mats.darkStone, root);
  const body = box(def.id + 'Body', scene, w, h, d, 0, h / 2 + 0.3, 0, mats.plaster, root);
  casters.push(body);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box(def.id + 'Beam', scene, 0.3, h, 0.3, sx * (w / 2 - 0.1), h / 2 + 0.3, sz * (d / 2 - 0.1), mats.timber, root);
    }
  }
  box(def.id + 'Belt', scene, w + 0.12, 0.24, d + 0.12, 0, h * 0.55 + 0.3, 0, mats.timber, root);
  for (const sx of [-1, 1]) {
    const brace = box(def.id + 'Brace' + sx, scene, 0.18, 2.2, 0.18, sx * (w / 2 - 0.9), h * 0.32, d / 2 + 0.1, mats.timber, root);
    brace.rotation.z = sx * 0.65;
  }
  gableRoof(root, scene, mats, w, d, h + 0.3, def.roofColor);
  box(def.id + 'Door', scene, 1.1, 2.1, 0.16, 0, 1.35, d / 2 + 0.06, mats.wood, root);
  box(def.id + 'DoorArch', scene, 1.4, 0.24, 0.24, 0, 2.48, d / 2 + 0.08, mats.stone, root);
  for (const sx of [-1, 1]) {
    box(def.id + 'Window', scene, 0.9, 0.9, 0.14, sx * (w / 2 - 1.4), h * 0.62 + 0.3, d / 2 + 0.06, mats.glow, root);
    box(def.id + 'Frame', scene, 1.05, 1.05, 0.08, sx * (w / 2 - 1.4), h * 0.62 + 0.3, d / 2 + 0.04, mats.timber, root);
    box(def.id + 'Shutter' + sx, scene, 0.34, 0.95, 0.1, sx * (w / 2 - 1.4) + sx * 0.72, h * 0.62 + 0.3, d / 2 + 0.12, mats.wood, root);
  }
  const chimney = box(def.id + 'Chimney', scene, 0.8, 1.8, 0.8, w / 2 - 1.2, h + 1.9, -d / 4, mats.stone, root);
  casters.push(chimney);
}

function buildSmithy(root: TransformNode, scene: Scene, mats: WorldMaterials, def: StructureDef, casters: Mesh[]) {
  buildHouse(root, scene, mats, def, casters);
  const forge = box('forgeFurnace', scene, 2.2, 1.6, 1.2, -2, 0.8, def.depth / 2 + 0.9, mats.darkStone, root);
  casters.push(forge);
  box('forgeEmber', scene, 1.4, 0.5, 0.2, -2, 0.65, def.depth / 2 + 1.52, mats.glow, root);
  box('forgeAnvilBase', scene, 0.7, 0.6, 0.5, 1.4, 0.3, def.depth / 2 + 1.1, mats.wood, root);
  box('forgeAnvil', scene, 1.0, 0.35, 0.45, 1.4, 0.78, def.depth / 2 + 1.1, mats.iron, root);
  box('forgeChimney', scene, 1.1, 2.4, 1.1, -2, 3.6, def.depth / 2 + 0.9, mats.stone, root);
  box('forgeSignArm', scene, 0.12, 0.12, 1.4, 2.4, 3.2, def.depth / 2 + 0.2, mats.iron, root);
  box('forgeSign', scene, 1.2, 0.8, 0.12, 2.4, 2.7, def.depth / 2 + 0.85, mats.wood, root);
}

function buildShop(root: TransformNode, scene: Scene, mats: WorldMaterials, def: StructureDef, casters: Mesh[]) {
  buildHouse(root, scene, mats, def, casters);
  const awning = box('shopAwning', scene, def.width - 0.6, 0.16, 2.0, 0, 2.9, def.depth / 2 + 1.0, mats.cloth, root);
  awning.rotation.x = 0.32;
  for (const sx of [-1, 1]) {
    box('shopPost', scene, 0.14, 2.9, 0.14, sx * (def.width / 2 - 0.6), 1.45, def.depth / 2 + 1.8, mats.wood, root);
  }
  for (let i = 0; i < 3; i++) {
    const crate = box('shopCrate' + i, scene, 0.75, 0.75, 0.75, -2.6 + i * 0.9, 0.38, def.depth / 2 + 0.55, mats.wood, root);
    casters.push(crate);
  }
  box('shopSignArm', scene, 0.12, 0.12, 1.4, -2.4, 3.2, def.depth / 2 + 0.2, mats.iron, root);
  box('shopSign', scene, 1.2, 0.8, 0.12, -2.4, 2.7, def.depth / 2 + 0.85, mats.cloth, root);
}

function buildTower(root: TransformNode, scene: Scene, mats: WorldMaterials, def: StructureDef, casters: Mesh[]) {
  const body = MeshBuilder.CreateCylinder(def.id + 'Body', {
    diameter: Math.max(def.width, def.depth), height: def.height, tessellation: 10,
  }, scene);
  body.position.set(0, def.height / 2, 0);
  body.material = mats.stone;
  body.parent = root;
  body.isPickable = false;
  casters.push(body);
  const cap = MeshBuilder.CreateCylinder(def.id + 'Cap', {
    diameterTop: 0, diameterBottom: def.width + 1.6, height: 3.6, tessellation: 10,
  }, scene);
  cap.position.set(0, def.height + 1.8, 0);
  cap.material = mats.roof;
  cap.parent = root;
  cap.isPickable = false;
  casters.push(cap);
}

function buildGate(root: TransformNode, scene: Scene, mats: WorldMaterials, def: StructureDef, casters: Mesh[]) {
  const half = def.width / 2 - 0.45;
  for (const sign of [-1, 1]) {
    const pillar = box(def.id + 'Pillar' + sign, scene, 1.4, def.height, def.depth + 0.6, sign * half, def.height / 2, 0, mats.stone, root);
    casters.push(pillar);
  }
  box(def.id + 'Lintel', scene, def.width + 0.6, 1.0, def.depth + 0.6, 0, def.height - 0.5, 0, mats.stone, root);
  const cap = MeshBuilder.CreateCylinder(def.id + 'Arch', { diameterTop: 0, diameterBottom: def.width + 2, height: 2.4, tessellation: 4 }, scene);
  cap.position.set(0, def.height + 1.2, 0);
  cap.rotation.y = Math.PI / 4;
  cap.material = mats.roof;
  cap.parent = root;
  cap.isPickable = false;
  casters.push(cap);
  box(def.id + 'Banner', scene, 1.4, 2.2, 0.08, 0, def.height - 2.2, def.depth / 2 + 0.35, mats.cloth, root);
}

export function buildStructures(scene: Scene, mats: WorldMaterials, layout: CityLayout): Mesh[] {
  const casters: Mesh[] = [];
  for (const def of layout.structures) {
    const root = new TransformNode(def.id, scene);
    root.position.set(def.x, 0, def.z);
    root.rotation.y = def.rotation;
    if (def.kind === 'house') buildHouse(root, scene, mats, def, casters);
    else if (def.kind === 'smithy') buildSmithy(root, scene, mats, def, casters);
    else if (def.kind === 'shop') buildShop(root, scene, mats, def, casters);
    else if (def.kind === 'tower') buildTower(root, scene, mats, def, casters);
    else if (def.kind === 'gate') buildGate(root, scene, mats, def, casters);
  }

  for (let i = 0; i < layout.walls.length; i++) {
    const w = layout.walls[i];
    const wall = box('wall' + i, scene, w.width, w.height, w.depth, w.x, w.height / 2, w.z, mats.stone);
    casters.push(wall);
    const alongX = w.width > w.depth;
    const len = alongX ? w.width : w.depth;
    for (let t = -len / 2 + 1; t <= len / 2 - 1; t += 2.4) {
      box('merlon' + i + '_' + t, scene, alongX ? 1.2 : w.depth + 0.2, 0.7, alongX ? w.depth + 0.2 : 1.2,
        w.x + (alongX ? t : 0), w.height + 0.35, w.z + (alongX ? 0 : t), mats.darkStone);
    }
  }
  return casters;
}

export function getStructureColor(kind: StructureDef['kind']): string {
  switch (kind) {
    case 'smithy': return '#b06b45';
    case 'shop': return '#4b8ca8';
    case 'tower': return '#8a8580';
    case 'gate': return '#5ec8ff';
    default: return '#c2a878';
  }
}

export function disposeCasters(casters: Mesh[]) {
  for (const m of casters) m.dispose();
}

export function makeVector(x: number, y: number, z: number) { return new Vector3(x, y, z); }
