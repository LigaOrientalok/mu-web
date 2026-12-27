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
  herrero: { body: '#7b4b32', trim: '#b0a89d', accent: '#ff9e3d' },
  comerciante: { body: '#3d7a8c', trim: '#d4b474', accent: '#d9b451' },
  bienvenida: { body: '#a65d74', trim: '#e7c9a9', accent: '#5ec8ff' },
  guardia: { body: '#5a6470', trim: '#c0c6cc', accent: '#d9b451' },
  monster: { body: '#8f3b35', trim: '#522b28', accent: '#ff7043' },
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
    const clothMat = this.makeMat(key + 'ClothMat', colors.body, appearance.isSelf ? 0.18 : 0.04);
    const armorMat = this.makeMat(key + 'ArmorMat', '#8f97a3', 0.03);
    armorMat.specularColor = new Color3(0.55, 0.58, 0.62);
    armorMat.specularPower = 48;
    const trimMat = this.makeMat(key + 'TrimMat', colors.trim, 0.05);
    trimMat.specularColor = new Color3(0.5, 0.52, 0.55);
    const accentMat = this.makeMat(key + 'AccentMat', colors.accent, 0.25);
    const skinMat = this.makeMat(key + 'SkinMat', '#e0b994', 0);
    const darkMat = this.makeMat(key + 'DarkMat', '#3a2a20', 0);
    const casters: Mesh[] = [];

    const add = (mesh: Mesh, cast = false) => {
      mesh.parent = this.root;
      mesh.isPickable = true;
      if (cast) casters.push(mesh);
      return mesh;
    };

    this.torso = add(MeshBuilder.CreateBox(key + 'Chest', { width: 0.64, height: 0.76, depth: 0.42 }, scene), true);
    this.torso.position.y = 1.18;
    this.torso.material = armorMat;

    const tabard = add(MeshBuilder.CreateBox(key + 'Tabard', { width: 0.46, height: 0.68, depth: 0.08 }, scene));
    tabard.position.set(0, 1.12, 0.23);
    tabard.material = clothMat;

    const belt = add(MeshBuilder.CreateBox(key + 'Belt', { width: 0.68, height: 0.13, depth: 0.46 }, scene));
    belt.position.y = 0.82;
    belt.material = accentMat;

    const buckle = add(MeshBuilder.CreateBox(key + 'Buckle', { width: 0.16, height: 0.14, depth: 0.06 }, scene));
    buckle.position.set(0, 0.82, 0.25);
    buckle.material = accentMat;

    for (const sx of [-1, 1]) {
      const pauldron = add(MeshBuilder.CreateSphere(key + 'Pauldron' + sx, { diameter: 0.34, segments: 8 }, scene), true);
      pauldron.position.set(sx * 0.42, 1.48, 0);
      pauldron.scaling.set(1, 0.75, 1);
      pauldron.material = trimMat;
    }

    this.head = add(MeshBuilder.CreateSphere(key + 'Head', { diameter: 0.44, segments: 10 }, scene), true);
    this.head.position.y = 1.78;
    this.head.material = skinMat;

    const helm = add(MeshBuilder.CreateSphere(key + 'Helm', { diameter: 0.5, segments: 10, slice: 0.62 }, scene), true);
    helm.position.y = 1.87;
    helm.material = armorMat;
    const visor = add(MeshBuilder.CreateBox(key + 'Visor', { width: 0.42, height: 0.12, depth: 0.14 }, scene));
    visor.position.set(0, 1.77, 0.21);
    visor.material = armorMat;
    const crest = add(MeshBuilder.CreateBox(key + 'Crest', { width: 0.1, height: 0.24, depth: 0.44 }, scene));
    crest.position.set(0, 2.13, -0.04);
    crest.material = clothMat;

    this.armL = new TransformNode(key + 'ArmL', scene);
    this.armL.parent = this.root;
    this.armL.position.set(-0.44, 1.4, 0);
    this.armR = new TransformNode(key + 'ArmR', scene);
    this.armR.parent = this.root;
    this.armR.position.set(0.44, 1.4, 0);
    for (const [side, node] of [['L', this.armL], ['R', this.armR]] as const) {
      const arm = MeshBuilder.CreateBox(key + 'Arm' + side, { width: 0.2, height: 0.58, depth: 0.2 }, scene);
      arm.position.y = -0.29;
      arm.material = armorMat;
      arm.parent = node;
      const gauntlet = MeshBuilder.CreateBox(key + 'Gauntlet' + side, { width: 0.22, height: 0.18, depth: 0.22 }, scene);
      gauntlet.position.y = -0.58;
      gauntlet.material = darkMat;
      gauntlet.parent = node;
      casters.push(arm);
    }

    this.legL = new TransformNode(key + 'LegL', scene);
    this.legL.parent = this.root;
    this.legL.position.set(-0.16, 0.74, 0);
    this.legR = new TransformNode(key + 'LegR', scene);
    this.legR.parent = this.root;
    this.legR.position.set(0.16, 0.74, 0);
    for (const [side, node] of [['L', this.legL], ['R', this.legR]] as const) {
      const leg = MeshBuilder.CreateBox(key + 'Leg' + side, { width: 0.22, height: 0.64, depth: 0.24 }, scene);
      leg.position.y = -0.32;
      leg.material = darkMat;
      leg.parent = node;
      const greave = MeshBuilder.CreateBox(key + 'Greave' + side, { width: 0.24, height: 0.3, depth: 0.26 }, scene);
      greave.position.y = -0.52;
      greave.material = trimMat;
      greave.parent = node;
      const boot = MeshBuilder.CreateBox(key + 'Boot' + side, { width: 0.24, height: 0.14, depth: 0.34 }, scene);
      boot.position.set(0, -0.68, 0.05);
      boot.material = darkMat;
      boot.parent = node;
      casters.push(leg);
    }

    if (appearance.classId === 'caballero' || appearance.npcType === 'guardia' || appearance.npcType === 'herrero') {
      const blade = MeshBuilder.CreateBox(key + 'SwordBlade', { width: 0.1, height: 1.05, depth: 0.16 }, scene);
      blade.position.set(0, -0.82, 0.24);
      blade.material = trimMat;
      blade.parent = this.armR;
      const guard = MeshBuilder.CreateBox(key + 'SwordGuard', { width: 0.42, height: 0.08, depth: 0.1 }, scene);
      guard.position.set(0, -0.34, 0.24);
      guard.material = accentMat;
      guard.parent = this.armR;
      const hilt = MeshBuilder.CreateBox(key + 'SwordHilt', { width: 0.1, height: 0.28, depth: 0.1 }, scene);
      hilt.position.set(0, -0.2, 0.24);
      hilt.material = darkMat;
      hilt.parent = this.armR;
      casters.push(blade);

      const shield = MeshBuilder.CreateCylinder(key + 'Shield', { diameter: 0.66, height: 0.1, tessellation: 8 }, scene);
      shield.rotation.z = Math.PI / 2;
      shield.position.set(-0.14, -0.44, 0.16);
      shield.material = clothMat;
      shield.parent = this.armL;
      const boss = MeshBuilder.CreateSphere(key + 'ShieldBoss', { diameter: 0.2, segments: 8 }, scene);
      boss.position.set(-0.2, -0.44, 0.16);
      boss.material = accentMat;
      boss.parent = this.armL;
      casters.push(shield);

      this.cape = add(MeshBuilder.CreateBox(key + 'Cape', { width: 0.68, height: 1.05, depth: 0.08 }, scene), true);
      this.cape.position.set(0, 1.04, -0.28);
      this.cape.material = clothMat;
    } else if (appearance.classId === 'arcanista') {
      const staff = MeshBuilder.CreateCylinder(key + 'Staff', { diameter: 0.08, height: 1.6, tessellation: 6 }, scene);
      staff.position.set(0, -0.65, 0.24);
      staff.material = darkMat;
      staff.parent = this.armR;
      const orb = MeshBuilder.CreateSphere(key + 'StaffOrb', { diameter: 0.28, segments: 8 }, scene);
      orb.position.set(0, 0.22, 0.24);
      orb.material = accentMat;
      orb.parent = this.armR;
      casters.push(staff);
      this.cape = add(MeshBuilder.CreateBox(key + 'Cape', { width: 0.66, height: 1.0, depth: 0.08 }, scene), true);
      this.cape.position.set(0, 1.06, -0.28);
      this.cape.material = clothMat;
    } else if (appearance.npcType === 'monster') {
      for (const sx of [-1, 1]) {
        const horn = MeshBuilder.CreateCylinder(key + 'Horn' + sx, { diameterTop: 0, diameterBottom: 0.14, height: 0.42, tessellation: 6 }, scene);
        horn.position.set(sx * 0.2, 2.08, 0);
        horn.rotation.z = -sx * 0.35;
        horn.material = accentMat;
        horn.parent = this.root;
      }
    } else {
      const satchel = add(MeshBuilder.CreateBox(key + 'Satchel', { width: 0.36, height: 0.36, depth: 0.2 }, scene));
      satchel.position.set(0.34, 0.92, -0.24);
      satchel.material = darkMat;
      this.cape = add(MeshBuilder.CreateBox(key + 'Cloak', { width: 0.62, height: 0.92, depth: 0.08 }, scene), true);
      this.cape.position.set(0, 1.08, -0.27);
      this.cape.material = clothMat;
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
    for (const m of casters) {
      m.metadata = pickMeta;
      if (shadow) shadow.addShadowCaster(m);
    }
    for (const m of this.root.getChildMeshes()) m.metadata = pickMeta;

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
      this.torso.position.y = 1.18 + bob;
      this.head.position.y = 1.78 + bob;
      this.armL.rotation.x = Math.sin(this.phase) * 0.05;
      this.armR.rotation.x = -Math.sin(this.phase) * 0.05;
      this.legL.rotation.x = 0;
      this.legR.rotation.x = 0;
      this.torso.rotation.x = 0;
      if (this.cape) this.cape.rotation.x = Math.sin(this.phase * 0.6) * 0.04;
      return;
    }
    const amp = this.anim === 'run' ? 0.85 : 0.55;
    const swing = Math.sin(this.phase) * amp;
    this.torso.position.y = 1.18 + Math.abs(Math.sin(this.phase)) * 0.06;
    this.head.position.y = 1.78 + Math.abs(Math.sin(this.phase)) * 0.06;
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
