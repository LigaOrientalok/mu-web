import {
  Color3, DynamicTexture, Mesh, MeshBuilder, Scene, ShadowGenerator,
  StandardMaterial, TransformNode,
} from '@babylonjs/core';

export type CharacterAnim = 'idle' | 'walk' | 'run';

export interface CharacterAppearance {
  name: string;
  classId: string;
  level: number;
  kind: 'player' | 'npc' | 'monster';
  npcType?: string;
  isSelf?: boolean;
}

const PALETTE: Record<string, { body: string; trim: string; accent: string }> = {
  caballero: { body: '#3f6ea8', trim: '#c0c6cc', accent: '#d9b451' },
  arcanista: { body: '#6f4ca8', trim: '#b79be0', accent: '#5ec8ff' },
  exploradora: { body: '#3c7d4a', trim: '#9ec48a', accent: '#c89b5a' },
  hibrido: { body: '#a8663b', trim: '#e0b07e', accent: '#ff9e3d' },
  herrero: { body: '#7b4b32', trim: '#4a3022', accent: '#ff9e3d' },
  comerciante: { body: '#3d7a8c', trim: '#d4b474', accent: '#d9b451' },
  bienvenida: { body: '#a65d74', trim: '#e7c9a9', accent: '#5ec8ff' },
  guardia: { body: '#5a6470', trim: '#c0c6cc', accent: '#d9b451' },
  monster: { body: '#8f3b35', trim: '#4a1e1b', accent: '#ff7043' },
};

export class CharacterVisual {
  readonly root: TransformNode;
  readonly body: Mesh;
  private torso: Mesh;
  private head: Mesh;
  private armL: TransformNode;
  private armR: TransformNode;
  private legL: TransformNode;
  private legR: TransformNode;
  private weapon?: Mesh;
  private cape?: Mesh;
  private shadowDisc: Mesh;
  private labelTex?: DynamicTexture;
  private barTex?: DynamicTexture;
  private barLast = '';
  private labelLast = '';
  private anim: CharacterAnim = 'idle';
  private phase = 0;
  private ownedMaterials: StandardMaterial[] = [];

  constructor(private scene: Scene, key: string, appearance: CharacterAppearance, shadow?: ShadowGenerator) {
    this.root = new TransformNode(key, scene);
    const colors = PALETTE[appearance.npcType || appearance.classId] || PALETTE.monster;
    const bodyMat = this.makeMat(key + 'BodyMat', colors.body, appearance.isSelf ? 0.22 : 0);
    const trimMat = this.makeMat(key + 'TrimMat', colors.trim, 0);
    const accentMat = this.makeMat(key + 'AccentMat', colors.accent, 0.25);
    const skinMat = this.makeMat(key + 'SkinMat', '#e0b994', 0);
    const darkMat = this.makeMat(key + 'DarkMat', '#2d2a28', 0);

    this.torso = MeshBuilder.CreateCapsule(key + 'Torso', { height: 0.85, radius: 0.3 }, scene);
    this.torso.position.y = 1.12;
    this.torso.material = bodyMat;
    this.torso.parent = this.root;

    this.head = MeshBuilder.CreateSphere(key + 'Head', { diameter: 0.46, segments: 8 }, scene);
    this.head.position.y = 1.74;
    this.head.material = skinMat;
    this.head.parent = this.root;

    const helm = MeshBuilder.CreateCylinder(key + 'Helm', { diameterTop: 0.34, diameterBottom: 0.52, height: 0.24, tessellation: 8 }, scene);
    helm.position.y = 1.95;
    helm.material = trimMat;
    helm.parent = this.root;

    const belt = MeshBuilder.CreateBox(key + 'Belt', { width: 0.62, height: 0.12, depth: 0.42 }, scene);
    belt.position.y = 0.78;
    belt.material = accentMat;
    belt.parent = this.root;

    this.armL = new TransformNode(key + 'ArmL', scene);
    this.armL.parent = this.root;
    this.armL.position.set(-0.4, 1.42, 0);
    this.armR = new TransformNode(key + 'ArmR', scene);
    this.armR.parent = this.root;
    this.armR.position.set(0.4, 1.42, 0);
    for (const [side, node] of [['L', this.armL], ['R', this.armR]] as const) {
      const arm = MeshBuilder.CreateBox(key + 'Arm' + side, { width: 0.2, height: 0.62, depth: 0.2 }, scene);
      arm.position.y = -0.31;
      arm.material = bodyMat;
      arm.parent = node;
    }

    this.legL = new TransformNode(key + 'LegL', scene);
    this.legL.parent = this.root;
    this.legL.position.set(-0.16, 0.72, 0);
    this.legR = new TransformNode(key + 'LegR', scene);
    this.legR.parent = this.root;
    this.legR.position.set(0.16, 0.72, 0);
    for (const [side, node] of [['L', this.legL], ['R', this.legR]] as const) {
      const leg = MeshBuilder.CreateBox(key + 'Leg' + side, { width: 0.22, height: 0.7, depth: 0.24 }, scene);
      leg.position.y = -0.35;
      leg.material = darkMat;
      leg.parent = node;
    }

    if (appearance.classId === 'caballero' || appearance.npcType === 'guardia' || appearance.npcType === 'herrero') {
      this.weapon = MeshBuilder.CreateBox(key + 'Sword', { width: 0.1, height: 1.05, depth: 0.14 }, scene);
      this.weapon.position.set(0, -0.78, 0.25);
      this.weapon.material = trimMat;
      this.weapon.parent = this.armR;
      this.cape = MeshBuilder.CreateBox(key + 'Cape', { width: 0.62, height: 1.0, depth: 0.08 }, scene);
      this.cape.position.set(0, 1.1, -0.3);
      this.cape.material = bodyMat;
      this.cape.parent = this.root;
    } else if (appearance.classId === 'arcanista') {
      this.weapon = MeshBuilder.CreateCylinder(key + 'Staff', { diameter: 0.08, height: 1.6, tessellation: 6 }, scene);
      this.weapon.position.set(0, -0.65, 0.22);
      this.weapon.material = accentMat;
      this.weapon.parent = this.armR;
    } else if (appearance.classId === 'exploradora' || appearance.npcType === 'comerciante' || appearance.npcType === 'bienvenida') {
      this.weapon = MeshBuilder.CreateBox(key + 'Satchel', { width: 0.36, height: 0.34, depth: 0.18 }, scene);
      this.weapon.position.set(0.35, 0.9, -0.25);
      this.weapon.material = accentMat;
      this.weapon.parent = this.root;
    }

    this.shadowDisc = MeshBuilder.CreateDisc(key + 'Shadow', { radius: 0.55, tessellation: 16 }, scene);
    this.shadowDisc.rotation.x = Math.PI / 2;
    this.shadowDisc.position.y = 0.04;
    const shadowMat = this.makeMat(key + 'ShadowMat', '#000000', 0, 0.32);
    this.shadowDisc.material = shadowMat;
    this.shadowDisc.parent = this.root;
    this.shadowDisc.isPickable = false;

    this.body = this.torso;
    const pickMeta = { kind: appearance.kind, id: key.slice(2) };
    for (const m of [this.torso, this.head, helm, belt, this.shadowDisc]) m.metadata = pickMeta;
    if (shadow) {
      shadow.addShadowCaster(this.torso);
      shadow.addShadowCaster(this.head);
    }

    if (appearance.kind !== 'monster') {
      this.labelTex = new DynamicTexture(key + 'Label', { width: 256, height: 64 }, scene, true);
      this.labelTex.hasAlpha = true;
      const lp = MeshBuilder.CreatePlane(key + 'LabelPlane', { width: 3.0, height: 0.75 }, scene);
      lp.parent = this.root;
      lp.position.y = 2.65;
      lp.billboardMode = Mesh.BILLBOARDMODE_ALL;
      const lm = this.makeMat(key + 'LabelMat', '#ffffff', 0);
      lm.diffuseTexture = this.labelTex;
      lm.opacityTexture = this.labelTex;
      lm.disableLighting = true;
      lm.emissiveColor = new Color3(1, 1, 1);
      lp.material = lm;
      lp.isPickable = false;
      this.setLabel(appearance.name);

      this.barTex = new DynamicTexture(key + 'Bar', { width: 256, height: 32 }, scene, true);
      this.barTex.hasAlpha = true;
      const bp = MeshBuilder.CreatePlane(key + 'BarPlane', { width: 2.3, height: 0.29 }, scene);
      bp.parent = this.root;
      bp.position.y = 2.24;
      bp.billboardMode = Mesh.BILLBOARDMODE_ALL;
      const bm = this.makeMat(key + 'BarMat', '#ffffff', 0);
      bm.diffuseTexture = this.barTex;
      bm.opacityTexture = this.barTex;
      bm.disableLighting = true;
      bm.emissiveColor = new Color3(1, 1, 1);
      bp.material = bm;
      bp.isPickable = false;
      this.setBar(appearance.level, 1, 1);
    }
  }

  private makeMat(name: string, hex: string, emissive = 0, alpha = 1): StandardMaterial {
    const m = new StandardMaterial(name, this.scene);
    m.diffuseColor = Color3.FromHexString(hex);
    if (emissive > 0) m.emissiveColor = Color3.FromHexString(hex).scale(emissive);
    if (alpha < 1) m.alpha = alpha;
    this.ownedMaterials.push(m);
    return m;
  }

  private setLabel(text: string) {
    if (!this.labelTex || this.labelLast === text) return;
    this.labelLast = text;
    const ctx = this.labelTex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 256, 64);
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.strokeText(text.slice(0, 20), 128, 42);
    ctx.fillStyle = '#f6f3e8';
    ctx.fillText(text.slice(0, 20), 128, 42);
    this.labelTex.update();
  }

  setBar(level: number, hp: number, maxHp: number) {
    if (!this.barTex) return;
    const text = `Nv ${level}  ${Math.ceil(hp)}/${maxHp}`;
    if (this.barLast === text) return;
    this.barLast = text;
    const ctx = this.barTex.getContext() as CanvasRenderingContext2D;
    const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
    ctx.clearRect(0, 0, 256, 32);
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(0, 0, 256, 32);
    ctx.fillStyle = ratio > 0.35 ? '#39b54a' : '#e74c3c';
    ctx.fillRect(2, 3, ratio * 252, 26);
    ctx.font = 'bold 17px sans-serif';
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.fillText(text, 128, 22);
    this.barTex.update();
  }

  setDirection(angle: number) {
    this.root.rotation.y = -angle + Math.PI / 2;
  }

  setAnimation(anim: CharacterAnim) {
    if (this.anim !== anim) { this.anim = anim; this.phase = 0; }
  }

  update(dt: number) {
    const speed = this.anim === 'run' ? 13 : this.anim === 'walk' ? 8 : 1.6;
    this.phase += dt * speed;
    if (this.anim === 'idle') {
      const bob = Math.sin(this.phase) * 0.025;
      this.torso.position.y = 1.12 + bob;
      this.head.position.y = 1.74 + bob;
      this.armL.rotation.x = Math.sin(this.phase) * 0.05;
      this.armR.rotation.x = -Math.sin(this.phase) * 0.05;
      this.legL.rotation.x = 0;
      this.legR.rotation.x = 0;
      if (this.cape) this.cape.rotation.x = 0;
      return;
    }
    const amp = this.anim === 'run' ? 0.85 : 0.55;
    const swing = Math.sin(this.phase) * amp;
    this.torso.position.y = 1.12 + Math.abs(Math.sin(this.phase)) * 0.06;
    this.head.position.y = 1.74 + Math.abs(Math.sin(this.phase)) * 0.06;
    this.armL.rotation.x = swing;
    this.armR.rotation.x = -swing;
    this.legL.rotation.x = -swing;
    this.legR.rotation.x = swing;
    this.torso.rotation.x = this.anim === 'run' ? 0.18 : 0.06;
    if (this.cape) this.cape.rotation.x = this.anim === 'run' ? 0.35 : 0.15;
  }

  dispose() {
    this.root.dispose(false, true);
    for (const m of this.ownedMaterials) m.dispose();
    this.labelTex?.dispose();
    this.barTex?.dispose();
  }
}
