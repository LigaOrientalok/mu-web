import { Color3, Mesh, MeshBuilder, Node, PointLight, Scene, StandardMaterial, TransformNode, Vector3 } from '@babylonjs/core';
import type { Point2D } from '@aetheria/shared';
import type { CityLayout } from '@aetheria/shared';
import type { WorldMaterials } from './materials.js';

export interface WorldProps {
  casters: Mesh[];
  update: (dt: number, time: number) => void;
  dispose: () => void;
}

export function createProps(scene: Scene, mats: WorldMaterials, layout: CityLayout, shadowCasters: Mesh[]): WorldProps {
  const owned: Node[] = [];
  const root = new TransformNode('lorenciaProps', scene);
  owned.push(root);

  const f = layout.fountain;
  const fountain = new TransformNode('fountain', scene);
  fountain.parent = root;
  fountain.position.set(f.x, 0, f.z);
  const basin = MeshBuilder.CreateCylinder('fountainBasin', { diameter: f.radius * 2, height: 1.1, tessellation: 12 }, scene);
  basin.position.y = 0.55; basin.material = mats.stone; basin.parent = fountain; basin.isPickable = false;
  const rim = MeshBuilder.CreateTorus('fountainRim', { diameter: f.radius * 2, thickness: 0.32, tessellation: 16 }, scene);
  rim.position.y = 1.12; rim.material = mats.darkStone; rim.parent = fountain; rim.isPickable = false;
  const water = MeshBuilder.CreateCylinder('fountainWater', { diameter: f.radius * 1.85, height: 0.12, tessellation: 16 }, scene);
  water.position.y = 1.06; water.material = mats.water; water.parent = fountain; water.isPickable = false;
  const pedestal = MeshBuilder.CreateCylinder('fountainPedestal', { diameter: 0.9, height: 2.2, tessellation: 8 }, scene);
  pedestal.position.y = 1.5; pedestal.material = mats.stone; pedestal.parent = fountain; pedestal.isPickable = false;
  const bowl = MeshBuilder.CreateCylinder('fountainBowl', { diameterTop: 2.2, diameterBottom: 0.8, height: 0.45, tessellation: 12 }, scene);
  bowl.position.y = 2.7; bowl.material = mats.stone; bowl.parent = fountain; bowl.isPickable = false;
  const spire = MeshBuilder.CreateCylinder('fountainSpire', { diameterTop: 0, diameterBottom: 0.5, height: 1.5, tessellation: 8 }, scene);
  spire.position.y = 3.6; spire.material = mats.gold; spire.parent = fountain; spire.isPickable = false;
  shadowCasters.push(basin, pedestal, bowl);

  const trunkMaster = MeshBuilder.CreateCylinder('treeTrunkMaster', { diameterTop: 0.45, diameterBottom: 0.7, height: 2.6, tessellation: 7 }, scene);
  trunkMaster.material = mats.bark;
  trunkMaster.isPickable = false;
  trunkMaster.position.y = -200;
  const canopyMaster = MeshBuilder.CreateSphere('treeCanopyMaster', { diameter: 3.4, segments: 7 }, scene);
  canopyMaster.material = mats.foliage;
  canopyMaster.isPickable = false;
  canopyMaster.position.y = -200;
  const canopyDarkMaster = MeshBuilder.CreateSphere('treeCanopyDarkMaster', { diameter: 2.5, segments: 6 }, scene);
  canopyDarkMaster.material = mats.foliageDark;
  canopyDarkMaster.isPickable = false;
  canopyDarkMaster.position.y = -200;
  shadowCasters.push(trunkMaster, canopyMaster);

  layout.trees.forEach((t, idx) => {
    const scale = t.height / 5.5;
    const trunk = trunkMaster.createInstance('treeTrunk' + idx);
    trunk.position.set(t.x, 1.3 * scale, t.z);
    trunk.scaling.setAll(scale);
    const canopy = (t.kind === 'pine' ? canopyDarkMaster : canopyMaster).createInstance('treeCanopy' + idx);
    canopy.position.set(t.x, 3.6 * scale, t.z);
    canopy.scaling.set(t.radius / 1.0 * scale, (t.kind === 'pine' ? 1.35 : 1.1) * scale, t.radius / 1.0 * scale);
    const upper = canopyDarkMaster.createInstance('treeUpper' + idx);
    upper.position.set(t.x, 4.7 * scale, t.z);
    upper.scaling.setAll(0.7 * scale);
  });

  const postMaster = MeshBuilder.CreateCylinder('lanternPost', { diameter: 0.16, height: 3.0, tessellation: 6 }, scene);
  postMaster.material = mats.iron; postMaster.isPickable = false; postMaster.position.y = -200;
  const lampMaster = MeshBuilder.CreateBox('lanternGlass', { width: 0.46, height: 0.6, depth: 0.46 }, scene);
  lampMaster.material = mats.glow; lampMaster.isPickable = false; lampMaster.position.y = -200;
  layout.lanterns.forEach((l, idx) => {
    const post = postMaster.createInstance('lanternPost' + idx);
    post.position.set(l.x, 1.5, l.z);
    const lamp = lampMaster.createInstance('lanternGlass' + idx);
    lamp.position.set(l.x, 3.2, l.z);
  });

  const bushMaster = MeshBuilder.CreateSphere('bushMaster', { diameter: 1.1, segments: 5 }, scene);
  bushMaster.material = mats.foliageDark; bushMaster.isPickable = false; bushMaster.position.y = -200;
  for (let i = 0; i < 36; i++) {
    const a = i * 2.39996;
    const r = 11 + (i * 13) % 19;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.abs(x) < 4.5 || Math.abs(z) < 4.5) continue;
    let blocked = false;
    for (const s of layout.structures) {
      if (Math.abs(x - s.x) < s.width / 2 + 1.6 && Math.abs(z - s.z) < s.depth / 2 + 1.6) blocked = true;
    }
    if (blocked) continue;
    const bush = bushMaster.createInstance('bush' + i);
    bush.position.set(x, 0.45, z);
    bush.scaling.set(1 + (i % 3) * 0.25, 0.7, 1 + (i % 2) * 0.3);
  }

  const bench = new TransformNode('bench', scene);
  bench.parent = root;
  for (const sign of [-1, 1]) {
    const b = MeshBuilder.CreateBox('bench' + sign, { width: 1.8, height: 0.16, depth: 0.55 }, scene);
    b.position.set(f.x + sign * (f.radius + 2.0), 0.5, f.z);
    b.rotation.y = sign * Math.PI / 2;
    b.material = mats.wood; b.parent = bench; b.isPickable = false;
    shadowCasters.push(b);
  }

  const isFree = (x: number, z: number, pad: number) => {
    if (Math.abs(x) < 5.5 || Math.abs(z) < 5.5) return false;
    if (Math.hypot(x - f.x, z - f.z) < f.radius + pad + 3) return false;
    for (const s of layout.structures) {
      if (Math.abs(x - s.x) < s.width / 2 + pad && Math.abs(z - s.z) < s.depth / 2 + pad) return false;
    }
    return true;
  };

  const rockMaster = MeshBuilder.CreatePolyhedron('rockMaster', { type: 1, size: 0.9 }, scene);
  rockMaster.material = mats.stone; rockMaster.isPickable = false; rockMaster.position.y = -200;
  const rockDarkMaster = MeshBuilder.CreatePolyhedron('rockDarkMaster', { type: 2, size: 0.75 }, scene);
  rockDarkMaster.material = mats.darkStone; rockDarkMaster.isPickable = false; rockDarkMaster.position.y = -200;
  let rockIdx = 0;
  for (let i = 0; i < 48; i++) {
    const a = i * 2.39996 + 0.7;
    const r = 13 + ((i * 17) % 21);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (!isFree(x, z, 2.2)) continue;
    const scale = 0.55 + (i % 5) * 0.22;
    const rock = (i % 3 === 0 ? rockDarkMaster : rockMaster).createInstance('rock' + rockIdx++);
    rock.position.set(x, 0.42 * scale, z);
    rock.scaling.set(scale * 1.25, scale * 0.75, scale);
    rock.rotation.y = a;
  }

  const fencePostMaster = MeshBuilder.CreateBox('fencePostMaster', { width: 0.18, height: 1.15, depth: 0.18 }, scene);
  fencePostMaster.material = mats.wood; fencePostMaster.isPickable = false; fencePostMaster.position.y = -200;
  const fenceRailMaster = MeshBuilder.CreateBox('fenceRailMaster', { width: 2.6, height: 0.14, depth: 0.12 }, scene);
  fenceRailMaster.material = mats.wood; fenceRailMaster.isPickable = false; fenceRailMaster.position.y = -200;
  const plots = [
    { x: -20, z: 16, w: 6, d: 4 },
    { x: 20, z: 16, w: 6, d: 4 },
    { x: -21, z: -20, w: 5, d: 4 },
    { x: 21, z: -20, w: 5, d: 4 },
  ];
  plots.forEach((p, pi) => {
    if (!isFree(p.x, p.z, 1)) return;
    for (let i = 0; i <= 2; i++) {
      const fp = fencePostMaster.createInstance(`fencePost${pi}_${i}`);
      fp.position.set(p.x - p.w / 2 + i * (p.w / 2), 0.58, p.z + p.d / 2);
    }
    for (const y of [0.42, 0.86]) {
      const fr = fenceRailMaster.createInstance(`fenceRail${pi}_${y}`);
      fr.position.set(p.x, y, p.z + p.d / 2);
      fr.scaling.x = p.w / 2.6;
    }
    for (let k = 0; k < 4; k++) {
      const tuft = bushMaster.createInstance(`gardenTuft${pi}_${k}`);
      tuft.position.set(p.x - p.w / 3 + k * (p.w / 5), 0.3, p.z);
      tuft.scaling.set(0.5, 0.45, 0.5);
    }
  });

  const flames: Mesh[] = [];
  const torchSpots = [
    { x: -4.2, z: 33, y: 3.1 }, { x: 4.2, z: 33, y: 3.1 },
    { x: -4.2, z: -33, y: 3.1 }, { x: 4.2, z: -33, y: 3.1 },
    { x: -8, z: -7.4, y: 2.6 }, { x: 8, z: -7.4, y: 2.6 },
  ];
  torchSpots.forEach((t, idx) => {
    const holder = new TransformNode('torch' + idx, scene);
    holder.parent = root;
    holder.position.set(t.x, 0, t.z);
    const bracket = MeshBuilder.CreateCylinder('torchBracket' + idx, { diameterTop: 0.12, diameterBottom: 0.22, height: t.y, tessellation: 6 }, scene);
    bracket.position.y = t.y / 2;
    bracket.material = mats.iron; bracket.parent = holder; bracket.isPickable = false;
    const cup = MeshBuilder.CreateCylinder('torchCup' + idx, { diameterTop: 0.45, diameterBottom: 0.2, height: 0.32, tessellation: 8 }, scene);
    cup.position.y = t.y + 0.1;
    cup.material = mats.iron; cup.parent = holder; cup.isPickable = false;
    const flame = MeshBuilder.CreateSphere('torchFlame' + idx, { diameter: 0.42, segments: 6 }, scene);
    flame.position.y = t.y + 0.42;
    flame.scaling.y = 1.7;
    flame.material = mats.glow; flame.parent = holder; flame.isPickable = false;
    flames.push(flame);
    if (idx < 4) {
      const light = new PointLight('torchLight' + idx, new Vector3(t.x, t.y + 0.45, t.z), scene);
      light.diffuse = Color3.FromHexString('#ffb35c');
      light.intensity = 0.55;
      light.range = 11;
      owned.push(light);
    }
  });

  return {
    casters: shadowCasters,
    update: (_dt, time) => {
      water.position.y = 1.06 + Math.sin(time * 2.4) * 0.025;
      water.rotation.y = time * 0.12;
      flames.forEach((fl, i) => {
        const f = 1 + Math.sin(time * 9 + i * 1.7) * 0.16;
        fl.scaling.set(f, 1.7 * f, f);
      });
    },
    dispose: () => { for (const n of owned) n.dispose(false, true); },
  };
}

export function createPortalVisual(scene: Scene, x: number, z: number, name: string): TransformNode {
  const root = new TransformNode('portal:' + name, scene);
  root.position.set(x, 0, z);
  const ringMat = new StandardMaterial('portalRingMat:' + name, scene);
  ringMat.diffuseColor = Color3.FromHexString('#5ec8ff');
  ringMat.emissiveColor = Color3.FromHexString('#206b9c');
  const ring = MeshBuilder.CreateTorus('portalRing:' + name, { diameter: 3.2, thickness: 0.28, tessellation: 24 }, scene);
  ring.position.y = 1.6;
  ring.material = ringMat;
  ring.parent = root;
  ring.metadata = { kind: 'portal', id: name };
  const base = MeshBuilder.CreateCylinder('portalBase:' + name, { diameter: 3.6, height: 0.2, tessellation: 16 }, scene);
  base.position.y = 0.1;
  base.material = ringMat;
  base.parent = root;
  base.metadata = { kind: 'portal', id: name };
  return root;
}

export function createDestinationMarker(scene: Scene): {
  marker: TransformNode;
  set: (x: number, z: number, path: Point2D[]) => void;
  update: (dt: number) => void;
  hide: () => void;
} {
  const marker = new TransformNode('destinationMarker', scene);
  const mat = new StandardMaterial('destMarkerMat', scene);
  mat.diffuseColor = Color3.FromHexString('#ffe082');
  mat.emissiveColor = Color3.FromHexString('#a87b26');
  mat.alpha = 0.85;
  const ring = MeshBuilder.CreateTorus('destRing', { diameter: 1.2, thickness: 0.1, tessellation: 20 }, scene);
  ring.position.y = 0.1;
  ring.material = mat;
  ring.parent = marker;
  ring.isPickable = false;
  marker.setEnabled(false);
  let pulse = 0;
  return {
    marker,
    set: (x, z, _path) => {
      marker.position.set(x, 0, z);
      marker.setEnabled(true);
      pulse = 0;
    },
    update: (dt) => {
      if (!marker.isEnabled()) return;
      pulse += dt * 4;
      ring.scaling.setAll(1 + Math.sin(pulse) * 0.12);
    },
    hide: () => marker.setEnabled(false),
  };
}
