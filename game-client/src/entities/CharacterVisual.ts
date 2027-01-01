import {
  AssetContainer, Color3, DynamicTexture, Mesh, MeshBuilder, Node, PBRMaterial,
  Scene, SceneLoader, ShadowGenerator, Skeleton, StandardMaterial, TransformNode, Vector3,
} from '@babylonjs/core';
import type { AnimationGroup } from '@babylonjs/core';
import '@babylonjs/loaders/glTF';

export type CharacterAnim =
  | 'idle' | 'walk' | 'run' | 'sprint' | 'talk'
  | 'attack' | 'attack2' | 'combo' | 'crit' | 'skill' | 'cast' | 'shield'
  | 'windup' | 'hit' | 'knockback' | 'victory' | 'death';

export interface CharacterAppearance {
  name: string;
  classId: string;
  level: number;
  kind: 'player' | 'npc' | 'monster';
  npcType?: string;
  modelKey?: string;
  displayScale?: number;
  isBoss?: boolean;
  isTraining?: boolean;
  isSelf?: boolean;
}

interface OneShotRequest {
  anim: CharacterAnim;
  durationMs?: number;
  speedRatio?: number;
  force?: boolean;
  requestedAt: number;
}

const NPC_MODELS: Record<string, string> = {
  bienvenida: 'npc_elena',
  herrero: 'npc_dorn',
  comerciante: 'npc_lira',
  guardia: 'npc_roland',
  npc_elena: 'npc_elena',
  npc_dorn: 'npc_dorn',
  npc_lira: 'npc_lira',
  npc_roland: 'npc_roland',
};

const MODEL_HEIGHTS: Record<string, number> = {
  caballero: 1.82, arcanista: 1.85, exploradora: 1.8, hibrido: 1.79,
  npc_elena: 1.8, npc_dorn: 1.81, npc_lira: 1.81, npc_roland: 2.11,
  lobo_sombra: 1.24, goblin: 1.81, skeleton_warrior: 1.8, centinela: 2.0,
  golem: 1.5, demonio: 1.49, boss_umbral: 1.83,
};

const LOOP_ANIMS = new Set(['idle', 'walk', 'run', 'sprint', 'talk']);
const ONE_SHOT_PRIORITY: Record<string, number> = {
  attack: 50, attack2: 50, combo: 56, crit: 56, shield: 55, skill: 60, cast: 60,
  windup: 58, hit: 45, knockback: 46, victory: 44, death: 100,
};

const FADE_DURATION_SEC = 0.14;

const FALLBACKS: Record<string, string[]> = {
  attack2: ['attack2', 'attack', 'skill'],
  attack: ['attack', 'attack2', 'skill'],
  combo: ['skill', 'attack2', 'attack'],
  crit: ['attack2', 'attack', 'skill'],
  cast: ['cast', 'skill', 'attack'],
  skill: ['skill', 'cast', 'attack'],
  windup: ['skill', 'cast', 'attack'],
  shield: ['shield', 'skill', 'cast'],
  hit: ['hit', 'attack'],
  knockback: ['hit', 'attack'],
  victory: ['shield', 'skill', 'idle'],
  sprint: ['sprint', 'run'],
  walk: ['walk', 'idle'],
  run: ['run', 'walk', 'idle'],
  talk: ['talk', 'idle'],
};

const MODEL_SCALE_DEFAULTS: Record<string, number> = {
  goblin: 0.78, lobo_sombra: 1.18, skeleton_warrior: 1.06, golem: 2.05,
  centinela: 1.28, demonio: 1.85, boss_umbral: 2.35,
};

type ContainerCache = Map<string, Promise<AssetContainer>>;
const containerCaches = new WeakMap<Scene, ContainerCache>();

function releaseContainer(container: AssetContainer) {
  try {
    for (const g of [...container.animationGroups]) g.dispose();
    for (const s of [...container.skeletons]) s.dispose();
    for (const m of [...container.meshes]) m.dispose(false, false);
    for (const tn of [...container.transformNodes]) tn.dispose(true);
  } catch {
    // La escena ya se está destruyendo.
  }
}

export function loadModelContainer(scene: Scene, modelKey: string): Promise<AssetContainer> {
  let cache = containerCaches.get(scene);
  if (!cache) {
    cache = new Map();
    containerCaches.set(scene, cache);
    const owned = cache;
    scene.onDisposeObservable.addOnce(() => {
      for (const p of owned.values()) {
        p.then(c => releaseContainer(c)).catch(() => {});
      }
      owned.clear();
    });
  }
  const existing = cache.get(modelKey);
  if (existing) return existing;

  const promise = SceneLoader.LoadAssetContainerAsync('', `/models/${modelKey}.glb`, scene, undefined, '.glb')
    .then(container => {
      for (const g of container.animationGroups) {
        try { if (g.isStarted) g.stop(true); } catch {}
      }
      for (const mat of container.materials) {
        if (mat instanceof PBRMaterial) {
          mat.environmentIntensity = 1.25;
          mat.maxSimultaneousLights = 8;
        }
      }
      return container;
    })
    .catch(err => {
      cache!.delete(modelKey);
      console.error(`[CharacterVisual] No se pudo cargar /models/${modelKey}.glb`, err);
      throw err;
    });
  cache.set(modelKey, promise);
  return promise;
}

function resolveModelKey(appearance: CharacterAppearance): string {
  if (appearance.modelKey) return appearance.modelKey;
  if (appearance.kind === 'npc') return NPC_MODELS[appearance.npcType || ''] || 'npc_elena';
  if (appearance.kind === 'monster') return MODEL_SCALE_DEFAULTS[appearance.classId] ? appearance.classId : 'goblin';
  return ['caballero', 'arcanista', 'exploradora', 'hibrido'].includes(appearance.classId) ? appearance.classId : 'caballero';
}

export class CharacterVisual {
  readonly root: TransformNode;
  readonly modelPivot: TransformNode;
  readonly modelKey: string;
  readonly displayScale: number;
  body: Mesh;

  private appearance: CharacterAppearance;
  private shadow?: ShadowGenerator;
  private modelNodes: Node[] = [];
  private modelMeshes: Mesh[] = [];
  private skeletons: Skeleton[] = [];
  private groups = new Map<string, AnimationGroup>();
  private ownedGroups: AnimationGroup[] = [];
  private activeGroup: AnimationGroup | null = null;
  private activeGroupIsLoop = false;
  private activePriority = 0;
  private activeOneShotName = '';
  private oneShotTimer = 0;
  private baseAnim = 'idle';
  private activeFade: { group: AnimationGroup; remaining: number; duration: number } | null = null;
  private fadingOut: Array<{ group: AnimationGroup; remaining: number; duration: number }> = [];
  private recoilX = 0;
  private recoilZ = 0;
  private recoilVelX = 0;
  private recoilVelZ = 0;
  private isDead = false;
  private loaded = false;
  private disposed = false;
  private labelTex?: DynamicTexture;
  private labelPlane?: Mesh;
  private barTex?: DynamicTexture;
  private barPlane?: Mesh;
  private selfRing?: Mesh;
  private selectRing?: Mesh;
  private barLast = '';
  private labelLast = '';
  private pendingOneShot: OneShotRequest | null = null;
  private boneCache = new Map<string, { obj: { getAbsolutePosition: () => { x: number; y: number; z: number } } } | null>();
  private boneNamesCache: string[] | null = null;
  private meshInfoCache: Array<{ name: string; uniqueId: number; vertices: number; hasSkeleton: boolean; isPickable: boolean; metadataKind: string | undefined; materialName: string }> | null = null;
  private labelY: number;
  private pickMeta: { kind: string; id: string; glbPart?: boolean; modelKey?: string };

  constructor(private scene: Scene, key: string, appearance: CharacterAppearance, shadow?: ShadowGenerator) {
    this.appearance = appearance;
    this.shadow = shadow;
    this.modelKey = resolveModelKey(appearance);
    this.displayScale = appearance.displayScale && appearance.displayScale > 0
      ? appearance.displayScale
      : (appearance.kind === 'monster' ? (MODEL_SCALE_DEFAULTS[this.modelKey] || 1) : 1);

    this.root = new TransformNode(key, scene);
    this.modelPivot = new TransformNode(key + '_modelPivot', scene);
    this.modelPivot.parent = this.root;
    this.modelPivot.scaling.setAll(this.displayScale);

    const baseH = MODEL_HEIGHTS[this.modelKey] || 1.8;
    const worldH = baseH * this.displayScale;
    this.labelY = worldH + (this.displayScale > 1.5 ? 0.65 : 0.42);

    this.pickMeta = {
      kind: appearance.kind,
      id: key.slice(2),
      modelKey: this.modelKey,
    };

    const proxyH = worldH;
    const proxyW = Math.max(0.9, Math.min(3.2, worldH * 0.75));
    this.body = MeshBuilder.CreateBox(key + '_pickProxy', { width: proxyW, height: proxyH, depth: proxyW }, scene);
    this.body.parent = this.root;
    this.body.position.y = proxyH / 2;
    this.body.visibility = 0;
    this.body.isPickable = true;
    this.body.metadata = this.pickMeta;

    this.buildOverlays(key, worldH);

    loadModelContainer(scene, this.modelKey)
      .then(container => {
        if (this.disposed || this.scene.isDisposed) return;
        this.attachInstance(container);
      })
      .catch(err => {
        console.error(`[CharacterVisual] Fallo instanciando ${this.modelKey}`, err);
      });
  }

  private buildOverlays(key: string, worldH: number) {
    const labelW = Math.max(2.6, Math.min(6.5, worldH * 1.9));
    const labelH = labelW * 0.1875;
    this.labelTex = new DynamicTexture(key + '_labelTex', { width: 512, height: 96 }, this.scene, true);
    this.labelTex.hasAlpha = true;
    this.labelPlane = MeshBuilder.CreatePlane(key + '_labelPlane', { width: labelW, height: labelH }, this.scene);
    this.labelPlane.parent = this.root;
    this.labelPlane.position.y = this.labelY + (this.appearance.kind !== 'npc' ? 0.22 : 0);
    this.labelPlane.billboardMode = Mesh.BILLBOARDMODE_ALL;
    this.labelPlane.isPickable = false;
    this.labelPlane.metadata = null;
    const lmat = new StandardMaterial(key + '_labelMat', this.scene);
    lmat.diffuseTexture = this.labelTex;
    lmat.opacityTexture = this.labelTex;
    lmat.disableLighting = true;
    lmat.emissiveColor = new Color3(1, 1, 1);
    lmat.specularColor = Color3.Black();
    lmat.backFaceCulling = false;
    this.labelPlane.material = lmat;

    if (this.appearance.kind !== 'npc') {
      const barW = Math.max(2.0, Math.min(4.6, worldH * 1.15));
      const barH = barW * 0.125;
      this.barTex = new DynamicTexture(key + '_barTex', { width: 256, height: 32 }, this.scene, true);
      this.barTex.hasAlpha = true;
      this.barPlane = MeshBuilder.CreatePlane(key + '_barPlane', { width: barW, height: barH }, this.scene);
      this.barPlane.parent = this.root;
      this.barPlane.position.y = this.labelY - 0.18;
      this.barPlane.billboardMode = Mesh.BILLBOARDMODE_ALL;
      this.barPlane.isPickable = false;
      this.barPlane.metadata = null;
      const bmat = new StandardMaterial(key + '_barMat', this.scene);
      bmat.diffuseTexture = this.barTex;
      bmat.opacityTexture = this.barTex;
      bmat.disableLighting = true;
      bmat.emissiveColor = new Color3(1, 1, 1);
      bmat.specularColor = Color3.Black();
      bmat.backFaceCulling = false;
      this.barPlane.material = bmat;
    }

    if (this.appearance.kind === 'monster' && (this.appearance.isTraining || this.appearance.isBoss)) {
      const ringMat = new StandardMaterial(key + '_tagRingMat', this.scene);
      const col = this.appearance.isBoss ? '#ff4d6d' : '#6fd6ff';
      ringMat.diffuseColor = Color3.FromHexString(col);
      ringMat.emissiveColor = Color3.FromHexString(col).scale(0.7);
      ringMat.alpha = this.appearance.isBoss ? 0.85 : 0.45;
      ringMat.disableLighting = true;
      const ring = MeshBuilder.CreateTorus(key + '_tagRing', { diameter: Math.max(1.6, worldH * 0.95), thickness: 0.08, tessellation: 28 }, this.scene);
      ring.parent = this.root;
      ring.position.y = 0.05;
      ring.material = ringMat;
      ring.isPickable = false;
      ring.metadata = null;
      this.selfRing = ring;
    } else if (this.appearance.kind === 'player' && this.appearance.isSelf) {
      const ringMat = new StandardMaterial(key + '_selfRingMat', this.scene);
      ringMat.diffuseColor = Color3.FromHexString('#ffd166');
      ringMat.emissiveColor = Color3.FromHexString('#d4a437');
      ringMat.alpha = 0.7;
      ringMat.disableLighting = true;
      const ring = MeshBuilder.CreateTorus(key + '_selfRing', { diameter: 1.85, thickness: 0.06, tessellation: 32 }, this.scene);
      ring.parent = this.root;
      ring.position.y = 0.05;
      ring.material = ringMat;
      ring.isPickable = false;
      ring.metadata = null;
      this.selfRing = ring;
    }

    this.renderLabel();
  }

  private renderLabel() {
    if (!this.labelTex) return;
    const prefix = this.appearance.isBoss ? '♛ ' : '';
    const suffix = this.appearance.isTraining ? ' [Entreno]' : '';
    const text = `${prefix}${this.appearance.name}${suffix}`.slice(0, 30);
    if (this.labelLast === text) return;
    this.labelLast = text;
    const ctx = this.labelTex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 512, 96);
    ctx.font = this.appearance.isBoss ? 'bold 32px Georgia, serif' : 'bold 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(0,0,0,0.88)';
    ctx.strokeText(text, 256, 48);
    const color = this.appearance.isBoss
      ? '#ffb36b'
      : this.appearance.isTraining
        ? '#8fe3ff'
        : this.appearance.kind === 'npc'
          ? '#f4d06f'
          : this.appearance.kind === 'player'
            ? (this.appearance.isSelf ? '#7ee787' : '#ffffff')
            : '#ffd0d0';
    ctx.fillStyle = color;
    ctx.fillText(text, 256, 48);
    ctx.font = '20px sans-serif';
    const sub = this.appearance.kind === 'npc' ? 'NPC' : `Nv ${this.appearance.level}${this.appearance.isBoss ? ' · JEFE' : ''}`;
    ctx.strokeText(sub, 256, 78, 440);
    ctx.fillStyle = this.appearance.kind === 'npc' ? '#e8d9a0' : '#d9dee8';
    ctx.fillText(sub, 256, 78, 440);
    this.labelTex.update();
  }

  setLevel(level: number) {
    if (this.appearance.level === level) return;
    this.appearance.level = level;
    this.renderLabel();
  }

  private attachInstance(container: AssetContainer) {
    const entries = container.instantiateModelsToScene(name => name, false, { doNotInstantiate: true });
    this.modelNodes = entries.rootNodes;
    for (const node of entries.rootNodes) {
      node.parent = this.modelPivot;
    }
    this.skeletons = entries.skeletons;

    const childMeshes = this.modelPivot.getChildMeshes().filter(m => m.getTotalVertices() > 0) as Mesh[];
    this.modelMeshes = childMeshes;
    for (const m of childMeshes) {
      m.isPickable = true;
      m.receiveShadows = true;
      m.metadata = { ...this.pickMeta, glbPart: true };
      if (m.material instanceof PBRMaterial) {
        m.material.environmentIntensity = 1.25;
        m.material.maxSimultaneousLights = 8;
      }
      this.shadow?.addShadowCaster(m);
    }

    for (const g of entries.animationGroups) {
      this.ownedGroups.push(g);
      const clean = g.name.split('|').pop() || g.name;
      if (!this.groups.has(clean)) this.groups.set(clean, g);
    }

    this.boneCache.clear();
    this.boneNamesCache = null;
    this.meshInfoCache = null;
    this.body.isPickable = false;
    this.body.setEnabled(false);
    this.loaded = true;

    const queued = this.pendingOneShot;
    this.pendingOneShot = null;
    if (queued && performance.now() - queued.requestedAt < 2500) {
      this.playOneShot(queued.anim, { durationMs: queued.durationMs, speedRatio: queued.speedRatio, force: true });
    } else {
      this.playLoop(this.baseAnim, true);
    }
  }

  private resolveGroup(name: string): AnimationGroup | undefined {
    const chain = FALLBACKS[name] || [name, 'idle'];
    for (const candidate of chain) {
      const g = this.groups.get(candidate);
      if (g) return g;
    }
    return this.groups.get('idle');
  }

  private groupDuration(g: AnimationGroup): number {
    const anim = g.targetedAnimations[0]?.animation;
    const fps = anim?.framePerSecond || 30;
    return Math.max(0.05, (g.to - g.from) / fps);
  }

  private stopAllGroups(except?: AnimationGroup, keepForFade = false) {
    const fading = new Set<AnimationGroup>(this.fadingOut.map(f => f.group));
    if (this.activeFade) fading.add(this.activeFade.group);
    for (const g of this.ownedGroups) {
      if (g === except) continue;
      if (keepForFade && fading.has(g)) continue;
      try { if (g.isPlaying) g.stop(true); } catch {}
      try { g.weight = -1; } catch {}
    }
    if (!keepForFade) {
      this.fadingOut = [];
      this.activeFade = null;
    }
  }

  private startGroupWithFade(g: AnimationGroup, loop: boolean, ratio: number, allowFade: boolean) {
    if (!allowFade) {
      this.stopAllGroups(g, false);
      g.weight = -1;
      g.stop(true);
      g.start(loop, ratio);
      return;
    }

    const fadeList: Array<{ group: AnimationGroup; remaining: number; duration: number }> = [];
    for (const other of this.ownedGroups) {
      if (other !== g && other.isPlaying) {
        fadeList.push({ group: other, remaining: FADE_DURATION_SEC, duration: FADE_DURATION_SEC });
      } else if (other !== g) {
        try { other.weight = -1; } catch {}
      }
    }
    this.fadingOut = fadeList;
    this.activeFade = { group: g, remaining: FADE_DURATION_SEC, duration: FADE_DURATION_SEC };

    g.stop(true);
    g.weight = 0.02;
    g.start(loop, ratio);
  }

  private updateCrossfade(dt: number) {
    if (this.activeFade) {
      const f = this.activeFade;
      f.remaining = Math.max(0, f.remaining - dt);
      const t = 1 - f.remaining / f.duration;
      f.group.weight = Math.max(0.02, t);
      if (f.remaining <= 0) {
        f.group.weight = -1;
        this.activeFade = null;
      }
    }
    if (this.fadingOut.length > 0) {
      const keep: typeof this.fadingOut = [];
      for (const f of this.fadingOut) {
        f.remaining -= dt;
        if (f.remaining <= 0) {
          try { if (f.group.isPlaying) f.group.stop(true); } catch {}
          try { f.group.weight = -1; } catch {}
        } else {
          f.group.weight = Math.max(0.001, f.remaining / f.duration);
          keep.push(f);
        }
      }
      this.fadingOut = keep;
    }
  }

  setLoopPlaybackRate(rate: number) {
    if (this.disposed || this.isDead || !this.activeGroupIsLoop || !this.activeGroup) return;
    if (this.activeFade) return;
    this.activeGroup.speedRatio = Math.max(0.6, Math.min(2.1, rate));
  }

  applyKnockback(kx: number, kz: number) {
    if (this.disposed || this.isDead || this.baseAnim === 'death') return;
    const maxImpulse = this.appearance.isBoss ? 0.5 : 1;
    const mag = Math.hypot(kx, kz);
    const scale = mag > 0.001 ? Math.min(1.6, mag) / mag : 0;
    const imp = this.appearance.kind === 'monster' ? 2.4 : 1.7;
    this.recoilVelX += kx * scale * imp * maxImpulse;
    this.recoilVelZ += kz * scale * imp * maxImpulse;
  }

  private updateRecoil(dt: number) {
    if (Math.abs(this.recoilX) + Math.abs(this.recoilZ) + Math.abs(this.recoilVelX) + Math.abs(this.recoilVelZ) < 0.0008) {
      if (this.recoilX !== 0 || this.recoilZ !== 0) this.modelPivot.position.set(0, 0, 0);
      this.recoilX = 0; this.recoilZ = 0; this.recoilVelX = 0; this.recoilVelZ = 0;
      return;
    }
    const stiffness = this.isDead ? 260 : 150;
    const damping = this.isDead ? 24 : 15;
    const ax = -stiffness * this.recoilX - damping * this.recoilVelX;
    const az = -stiffness * this.recoilZ - damping * this.recoilVelZ;
    this.recoilVelX += ax * dt;
    this.recoilVelZ += az * dt;
    this.recoilX += this.recoilVelX * dt;
    this.recoilZ += this.recoilVelZ * dt;
    const maxOffset = this.appearance.isBoss ? 0.16 : 0.48;
    const off = Math.hypot(this.recoilX, this.recoilZ);
    if (off > maxOffset) {
      this.recoilX = (this.recoilX / off) * maxOffset;
      this.recoilZ = (this.recoilZ / off) * maxOffset;
    }
    this.modelPivot.position.set(this.recoilX, 0, this.recoilZ);
  }

  private playLoop(name: string, force = false): boolean {
    if (this.disposed || !this.loaded) {
      this.baseAnim = name;
      return false;
    }
    if (this.isDead && !force) {
      this.baseAnim = name;
      return false;
    }
    const g = this.resolveGroup(name);
    if (!g) return false;
    this.baseAnim = name;
    if (this.activeGroup === g && this.activeGroupIsLoop && g.isPlaying && !this.activeFade) {
      this.activeGroup.speedRatio = name === 'run' ? 1.15 : 1;
      return true;
    }
    const ratio = name === 'run' ? 1.15 : 1;
    this.startGroupWithFade(g, true, ratio, true);
    this.activeGroup = g;
    this.activeGroupIsLoop = true;
    this.activePriority = 0;
    this.oneShotTimer = 0;
    this.activeOneShotName = '';
    return true;
  }

  playOneShot(anim: CharacterAnim | string, opts: { durationMs?: number; speedRatio?: number; force?: boolean } = {}): boolean {
    if (this.disposed) return false;
    const normalized = (anim || 'attack') as CharacterAnim;
    if (!this.loaded) {
      this.pendingOneShot = { anim: normalized, ...opts, requestedAt: performance.now() };
      if (normalized === 'death') {
        this.isDead = true;
        this.baseAnim = 'death';
      }
      return true;
    }

    const priority = ONE_SHOT_PRIORITY[normalized] ?? 50;
    const activeName = this.activeGroup?.name || '';
    const activeLogical = this.activeOneShotName || activeName;
    const isBasicAttackActive = !!this.activeGroup && (
      activeLogical === 'attack' || activeLogical === 'attack2' || activeLogical === 'combo'
    );
    if (!opts.force && this.activeGroup && !this.activeGroupIsLoop) {
      if (this.isDead || activeLogical === 'death') return false;
      if (priority < this.activePriority) {
        const canInterruptBasic = ((normalized === 'hit' || normalized === 'knockback') && isBasicAttackActive)
          || (isBasicAttackActive && (normalized === 'attack' || normalized === 'attack2' || normalized === 'combo'));
        if (!canInterruptBasic) return false;
      }
      if (priority === this.activePriority && (normalized === 'hit' || normalized === 'knockback') && activeName !== 'hit') return false;
    }

    const g = this.resolveGroup(normalized);
    if (!g) return false;

    if (LOOP_ANIMS.has(g.name) && !LOOP_ANIMS.has(normalized)) {
      this.startGroupWithFade(g, true, 1, true);
      this.activeGroup = g;
      this.activeGroupIsLoop = true;
      this.activePriority = 0;
      this.activeOneShotName = normalized;
      return true;
    }

    const clipSec = this.groupDuration(g);
    const defaultRatios: Record<string, number> = {
      hit: 1.1, crit: 1.45, combo: 1.2, knockback: 1.2, victory: 1, windup: 0.9,
    };
    let ratio = opts.speedRatio ?? defaultRatios[normalized] ?? 1.15;
    if (opts.durationMs && opts.durationMs > 0) {
      ratio = clipSec / Math.max(0.08, opts.durationMs / 1000);
    }
    ratio = Math.max(0.65, Math.min(opts.durationMs && opts.durationMs > 0 ? 4.5 : 2.4, ratio));

    const isDeath = normalized === 'death';
    this.startGroupWithFade(g, false, ratio, !isDeath);
    this.activeGroup = g;
    this.activeGroupIsLoop = false;
    this.activePriority = priority;
    this.activeOneShotName = normalized;
    this.oneShotTimer = Math.max(0.08, clipSec / ratio - 0.04);

    if (normalized === 'death') {
      this.isDead = true;
      this.baseAnim = 'death';
      this.oneShotTimer = 0;
    }
    return true;
  }

  setSelected(selected: boolean) {
    if (this.disposed) return;
    if (selected && !this.selectRing) {
      const mat = new StandardMaterial(this.root.name + '_selectMat', this.scene);
      mat.diffuseColor = Color3.FromHexString('#ffd700');
      mat.emissiveColor = Color3.FromHexString('#ffcf40');
      mat.alpha = 0.85;
      mat.disableLighting = true;
      const ring = MeshBuilder.CreateTorus(this.root.name + '_selectRing', { diameter: 2.1 * Math.min(2.5, this.displayScale), thickness: 0.09, tessellation: 32 }, this.scene);
      ring.parent = this.root;
      ring.position.y = 0.07;
      ring.material = mat;
      ring.isPickable = false;
      ring.metadata = null;
      this.selectRing = ring;
    } else if (!selected && this.selectRing) {
      const ring = this.selectRing;
      this.selectRing = undefined;
      ring.material?.dispose(false, true);
      ring.dispose(false, true);
    }
  }

  setAnimation(anim: CharacterAnim | string) {
    if (this.disposed) return;
    if (anim === 'death') {
      if (!this.isDead) this.playOneShot('death', { speedRatio: 1 });
      return;
    }
    if (LOOP_ANIMS.has(anim)) {
      if (this.isDead || this.activeGroup?.name === 'death' || this.baseAnim === 'death') {
        this.isDead = false;
        this.baseAnim = anim;
        this.recoilX = 0; this.recoilZ = 0; this.recoilVelX = 0; this.recoilVelZ = 0;
        this.modelPivot.position.set(0, 0, 0);
        this.playLoop(anim, true);
        return;
      }
      this.baseAnim = anim;
      if (!this.activeGroup || this.activeGroupIsLoop || !this.activeGroup.isPlaying) {
        if (!this.isDead) this.playLoop(anim);
      }
      return;
    }
    if (this.isDead) return;
    this.playOneShot(anim as CharacterAnim);
  }

  setDirection(angle: number) {
    this.root.rotation.y = Math.PI / 2 - angle;
  }

  setBar(level: number, hp: number, maxHp: number, color?: string) {
    if (!this.barTex) return;
    if (this.appearance.level !== level) this.setLevel(level);
    const text = `${Math.ceil(Math.max(0, hp))}/${maxHp}`;
    const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
    const key = `${text}|${ratio.toFixed(3)}|${color || ''}|${level}`;
    if (this.barLast === key) return;
    this.barLast = key;
    const ctx = this.barTex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 256, 32);
    ctx.fillStyle = 'rgba(8,10,16,0.82)';
    ctx.fillRect(0, 0, 256, 32);
    const fill = color || (this.appearance.kind === 'monster' ? '#d94141' : ratio > 0.3 ? '#35c759' : '#e74c3c');
    ctx.fillStyle = fill;
    ctx.fillRect(2, 3, Math.round(252 * ratio), 26);
    ctx.strokeStyle = 'rgba(255,220,130,0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, 254, 30);
    ctx.font = 'bold 17px sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.strokeText(`${this.appearance.kind === 'player' ? 'Nv ' + level + ' · ' : ''}${text}`, 128, 22);
    ctx.fillText(`${this.appearance.kind === 'player' ? 'Nv ' + level + ' · ' : ''}${text}`, 128, 22);
    this.barTex.update();
  }

  isLoaded(): boolean {
    return this.loaded;
  }

  isOneShotPlaying(): boolean {
    return !this.activeGroupIsLoop && !!this.activeGroup?.isPlaying;
  }

  getCurrentAnim(): string {
    return this.activeGroup?.name || this.baseAnim;
  }

  getBaseAnim(): string {
    return this.baseAnim;
  }

  getPlayingGroupCount(): number {
    return this.ownedGroups.filter(g => g.isPlaying).length;
  }

  getModelMeshes(): Mesh[] {
    return this.modelMeshes;
  }

  getModelMeshesInfo() {
    if (!this.meshInfoCache) {
      this.meshInfoCache = this.modelMeshes.map(m => ({
        name: m.name, uniqueId: m.uniqueId, vertices: m.getTotalVertices(),
        hasSkeleton: !!m.skeleton, isPickable: m.isPickable, metadataKind: m.metadata?.kind,
        materialName: m.material?.name || '',
      }));
    }
    return this.meshInfoCache;
  }

  getSkeletonIds(): number[] {
    return this.skeletons.map(s => s.uniqueId);
  }

  getArmatureNodeIds(): number[] {
    return this.modelNodes.map(n => n.uniqueId);
  }

  getBoneNames(): string[] {
    if (!this.boneNamesCache) {
      const names: string[] = [];
      for (const s of this.skeletons) for (const b of s.bones) names.push(b.name);
      this.boneNamesCache = names;
    }
    return this.boneNamesCache;
  }

  getBonePosition(fragment: string): [number, number, number] | null {
    const q = fragment.toLowerCase();
    let entry = this.boneCache.get(q);
    if (entry === undefined) {
      let found: { getAbsolutePosition: () => { x: number; y: number; z: number } } | null = null;
      for (const s of this.skeletons) {
        const bone = s.bones.find(b => b.name.toLowerCase().includes(q));
        if (bone) { found = bone; break; }
      }
      if (!found) {
        const node = this.modelPivot.getDescendants(false).find(n => n.name.toLowerCase().includes(q));
        if (node) found = node as TransformNode;
      }
      entry = found ? { obj: found } : null;
      this.boneCache.set(q, entry);
    }
    if (entry) {
      const p = entry.obj.getAbsolutePosition();
      return [p.x, p.y, p.z];
    }
    return null;
  }

  update(dt: number) {
    if (this.disposed || !this.loaded) return;
    const step = Math.min(0.1, Math.max(0, dt));
    const realStep = Math.min(1, Math.max(0, dt));
    this.updateCrossfade(realStep);
    this.updateRecoil(step);
    if (!this.activeGroupIsLoop && !this.isDead) {
      this.oneShotTimer -= realStep;
      if (this.oneShotTimer <= 0 || !this.activeGroup || !this.activeGroup.isPlaying) {
        this.playLoop(this.baseAnim, true);
      }
    }
    if (this.activeGroupIsLoop && !this.isDead) {
      const g = this.resolveGroup(this.baseAnim);
      if (g && this.activeGroup !== g) this.playLoop(this.baseAnim);
    }
    if (this.appearance.kind === 'player' && this.appearance.isSelf) {
      const cam = this.scene.activeCamera;
      const bob = 1 + Math.sin(performance.now() * 0.004) * 0.04;
      if (this.selfRing && cam) this.selfRing.scaling.setAll(bob);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.loaded = false;
    for (const g of this.ownedGroups) {
      try { g.dispose(); } catch {}
    }
    this.ownedGroups = [];
    this.groups.clear();
    for (const s of this.skeletons) {
      try { s.dispose(); } catch {}
    }
    this.skeletons = [];
    for (const node of [...this.modelNodes].reverse()) {
      try { node.dispose(false, false); } catch {}
    }
    this.modelNodes = [];
    this.modelMeshes = [];
    this.boneCache.clear();
    this.boneNamesCache = null;
    this.meshInfoCache = null;
    this.fadingOut = [];
    this.activeFade = null;
    this.activeGroup = null;

    this.labelTex?.dispose();
    this.barTex?.dispose();
    if (this.labelPlane) {
      this.labelPlane.material?.dispose(false, true);
      this.labelPlane.dispose(false, false);
    }
    if (this.barPlane) {
      this.barPlane.material?.dispose(false, true);
      this.barPlane.dispose(false, false);
    }
    if (this.selfRing) {
      this.selfRing.material?.dispose(false, true);
      this.selfRing.dispose(false, false);
    }
    if (this.selectRing) {
      this.selectRing.material?.dispose(false, true);
      this.selectRing.dispose(false, false);
    }
    this.body.dispose(false, false);
    this.modelPivot.dispose(true, false);
    this.root.dispose(true, false);
  }
}
