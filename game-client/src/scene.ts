import {
  Color3, CubeTexture, DynamicTexture, Engine, GlowLayer, Mesh, MeshBuilder,
  PointerEventTypes, Scene, StandardMaterial, TransformNode, Vector3,
} from '@babylonjs/core';
import type { MapDef, Point2D, CombatEvent } from '@aetheria/shared';
import { findPath } from '@aetheria/shared';
import { getMonster } from '@aetheria/game-data';
import { CameraRig } from './world/CameraRig.js';
import { LorenciaWorld } from './world/LorenciaWorld.js';
import { createDestinationMarker, createPortalVisual } from './world/props.js';
import { CharacterVisual, type CharacterAnim } from './entities/CharacterVisual.js';
import { SkillVfxManager, type QualityLevel } from './vfx/SkillVfxManager.js';

import '@babylonjs/loaders/glTF';

export interface SceneStatePlayer {
  id: string; name: string; classId: string; level: number;
  x: number; z: number; rotation: number; anim: string; moving: boolean;
  hp: number; maxHp: number; dead: boolean; shieldRatio?: number;
  mp: number; exp: number; gold: number;
}

export interface SceneStateNpc {
  id: string; name: string; type: string; x: number; z: number; rotation: number; anim?: string;
}

export interface SceneStateMonster {
  id: string; name: string; defId?: string; level: number; hp: number; maxHp: number;
  x: number; z: number; rotation: number; dead: boolean; anim?: string;
  training?: boolean; isBoss?: boolean; element?: string; displayScale?: number; modelKey?: string;
}

export interface SceneStateDrop { id: string; itemId: string; x: number; z: number; }
export interface SceneStatePortal { id: string; name: string; x: number; z: number; targetMap: string; }

export interface SceneSnapshot {
  mapId: string; mapName: string;
  players: SceneStatePlayer[];
  npcs: SceneStateNpc[];
  monsters: SceneStateMonster[];
  drops: SceneStateDrop[];
  portals: SceneStatePortal[];
}

export interface MinimapData {
  width: number; depth: number; obstacles: Point2D[];
  myPos: Point2D; players: Point2D[]; npcs: Point2D[]; portals: Point2D[];
}

interface VisualEntry {
  root: TransformNode;
  target: Vector3;
  targetRot: number;
  char?: CharacterVisual;
  bar?: DynamicTexture;
  barLast?: string;
  body?: Mesh;
  isDead?: boolean;
}

interface RecentCombatEvent {
  seq: number;
  id: string;
  type: string;
  name: string;
  skillId?: string | null;
  training?: boolean;
  element: string;
  delivery: string;
  sourceId: string;
  sourceKind: string;
  castId?: string;
  fromX?: number;
  fromZ?: number;
  toX?: number;
  toZ?: number;
  radius?: number;
  impactDelayMs: number;
  anim: string;
  hitsCount: number;
  hits?: Array<{ targetKind: string; targetId: string; x?: number; z?: number; damage: number; crit: boolean; killed: boolean; shielded: boolean; hpAfter: number; maxHp: number }>;
  receivedAt: number;
}

export class GameScene {
  private engine: Engine;
  private scene: Scene;
  private rig: CameraRig;
  private world: LorenciaWorld;
  private destMarker;
  private vfx: SkillVfxManager;
  private glow: GlowLayer;
  private envTexture: CubeTexture;
  private quality: QualityLevel = 'high';
  private lodAcc = 0;
  private visuals = new Map<string, VisualEntry>();
  private keys = new Set<string>();
  private lastMoveSent = 0;
  private myId = '';
  private elapsed = 0;
  private disposed = false;
  private canvas: HTMLCanvasElement;
  private map: MapDef;
  private onMove: (x: number, z: number, run: boolean) => void;
  private onTarget: (id: string) => void;
  private onInteract: (portalId: string) => void;
  private onNpcInteract: (npcId: string) => void;
  private onSkill?: (slot: number) => void;
  private onTargetSelect?: (monsterId: string | null) => void;
  private onFatalError?: (message: string) => void;
  private frames = 0;
  private fps = 0;
  private fpsTimer = 0;
  private selectedTargetId: string | null = null;
  private lastSnap: SceneSnapshot | null = null;
  private recentEvents: RecentCombatEvent[] = [];
  private eventSeq = 0;

  constructor(canvas: HTMLCanvasElement, map: MapDef, callbacks: {
    onMove: (x: number, z: number, run: boolean) => void;
    onTarget: (id: string) => void;
    onInteract: (portalId: string) => void;
    onNpcInteract: (npcId: string) => void;
    onSkill?: (slot: number) => void;
    onTargetSelect?: (monsterId: string | null) => void;
    onFatalError?: (message: string) => void;
  }) {
    this.canvas = canvas;
    this.map = map;
    this.onMove = callbacks.onMove;
    this.onTarget = callbacks.onTarget;
    this.onInteract = callbacks.onInteract;
    this.onNpcInteract = callbacks.onNpcInteract;
    this.onSkill = callbacks.onSkill;
    this.onTargetSelect = callbacks.onTargetSelect;
    this.onFatalError = callbacks.onFatalError;

    console.info('[Aetheria Render] Inicializando Babylon.js GLB/IBL', {
      canvas: `${canvas.clientWidth}x${canvas.clientHeight}`,
      map: map.id,
      engineVersion: Engine.Version,
    });

    this.engine = new Engine(canvas, false, { preserveDrawingBuffer: false, stencil: false, antialias: false }, true);
    this.scene = new Scene(this.engine);
    this.envTexture = CubeTexture.CreateFromPrefilteredData('/env/environmentSpecular.env', this.scene);
    this.scene.environmentTexture = this.envTexture;
    this.scene.environmentIntensity = 1.15;

    this.rig = new CameraRig(this.scene, canvas, map.width, map.depth, new Vector3(map.spawn.x, 0, map.spawn.z));
    this.world = new LorenciaWorld(this.scene, this.engine, map);
    this.destMarker = createDestinationMarker(this.scene);

    this.glow = new GlowLayer('glow', this.scene, { blurKernelSize: 32 });
    this.glow.intensity = 0.8;

    this.vfx = new SkillVfxManager(this.scene, {
      getEntityPos: id => {
        const v = this.visuals.get('p:' + id) || this.visuals.get('m:' + id);
        return v ? { x: v.root.position.x, z: v.root.position.z } : null;
      },
      isEntityAlive: id => {
        const v = this.visuals.get('m:' + id) || this.visuals.get('p:' + id);
        return v ? !v.isDead && v.root.isEnabled() : false;
      },
    });

    for (const npc of map.npcs) {
      this.ensureNpc(npc.id, npc.name, npc.type, npc.x, npc.z, npc.rotation);
    }
    for (const portal of map.portals) {
      const root = createPortalVisual(this.scene, portal.x, portal.z, portal.id);
      this.visuals.set('t:' + portal.id, {
        root, target: new Vector3(portal.x, 0, portal.z), targetRot: 0,
        body: root.getChildMeshes()[0] as Mesh,
      });
    }

    this.scene.onPointerObservable.add(info => {
      if (info.type !== PointerEventTypes.POINTERPICK || !info.pickInfo?.hit) return;
      const meta = info.pickInfo.pickedMesh?.metadata as { kind?: string; id?: string } | undefined;
      if (meta?.kind === 'npc' && meta.id) { this.onNpcInteract(meta.id); return; }
      if (meta?.kind === 'monster' && meta.id) {
        this.setSelectedTarget(meta.id);
        this.onTarget(meta.id);
        return;
      }
      if (meta?.kind === 'portal' && meta.id) { this.onInteract(meta.id); return; }
      const point = info.pickInfo.pickedPoint;
      if (!point) return;
      const me = this.visuals.get('p:' + this.myId);
      const from = me ? { x: me.root.position.x, z: me.root.position.z } : { x: map.spawn.x, z: map.spawn.z };
      const path = findPath(from, { x: point.x, z: point.z }, map);
      this.destMarker.set(point.x, point.z, path);
      this.onMove(point.x, point.z, this.keys.has('shift'));
    });

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('resize', this.resize);
    this.engine.onContextLostObservable.add(() => this.onFatalError?.('Contexto WebGL perdido. Recarga la página.'));
    this.resize();
    this.engine.runRenderLoop(() => {
      if (this.disposed) return;
      this.scene.render();
      this.frames++;
      if (this.frames === 3 || this.frames % 30 === 0) this.publishDiagnostics();
    });
    this.publishDiagnostics();
    (window as any).__AETHERIA_SCENE__ = this;
  }

  private publishDiagnostics() {
    const cam = this.rig.camera;
    const diag = {
      engineVersion: Engine.Version,
      canvas: `${this.canvas.width}x${this.canvas.height} (CSS ${this.canvas.clientWidth}x${this.canvas.clientHeight})`,
      meshes: this.scene.meshes.length,
      activeMeshes: this.scene.getActiveMeshes().length,
      lights: this.scene.lights.map(l => l.name),
      activeCamera: this.scene.activeCamera?.name,
      cameraPosition: cam.position.asArray().map(n => Math.round(n * 10) / 10),
      cameraTarget: cam.target.asArray().map(n => Math.round(n * 10) / 10),
      ortho: [cam.orthoLeft, cam.orthoRight, cam.orthoTop, cam.orthoBottom],
      orthoSize: this.rig.getOrthoSize(),
      quality: this.quality,
      visuals: this.visuals.size,
      playerPosition: (() => {
        const me = this.visuals.get('p:' + this.myId);
        return me ? [Math.round(me.root.position.x * 10) / 10, Math.round(me.root.position.z * 10) / 10] : null;
      })(),
      frames: this.frames,
      fps: this.fps,
      contextLost: this.engine.isDisposed || this.engine.getRenderingCanvas()?.getContext('webgl2')?.isContextLost() || false,
    };
    (window as any).__AETHERIA_DIAG__ = diag;
  }

  snapTo(x: number, z: number) {
    this.rig.snapTo(new Vector3(x, 0, z));
  }

  zoomIn() { this.rig.zoomBy(-1.8); }
  zoomOut() { this.rig.zoomBy(1.8); }

  setQuality(q: QualityLevel) {
    this.quality = q;
    this.vfx.setQuality(q);
    document.body.dataset.quality = q;
    if (q === 'low') {
      this.engine.setHardwareScalingLevel(1.35);
      this.glow.intensity = 0;
      this.glow.isEnabled = false;
      if (this.scene.shadowsEnabled) this.scene.shadowsEnabled = false;
    } else if (q === 'medium') {
      this.engine.setHardwareScalingLevel(1.1);
      this.glow.intensity = 0.55;
      this.glow.isEnabled = true;
      if (!this.scene.shadowsEnabled) this.scene.shadowsEnabled = true;
    } else {
      this.engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 1.5));
      this.glow.intensity = 0.8;
      this.glow.isEnabled = true;
      if (!this.scene.shadowsEnabled) this.scene.shadowsEnabled = true;
    }
    for (const m of this.scene.materials) {
      if ((m as any).getClassName?.() === 'PBRMaterial') {
        (m as any).maxSimultaneousLights = q === 'low' ? 2 : 8;
      }
    }
    if (q !== 'low') this.restoreVisualLod();
    this.resize();
  }

  getQuality(): QualityLevel {
    return this.quality;
  }

  setSelectedTarget(id: string | null, notify = true) {
    if (this.selectedTargetId === id) return;
    this.selectedTargetId = id;
    for (const [key, v] of this.visuals) {
      if (key.startsWith('m:')) v.char?.setSelected(key.slice(2) === id);
    }
    if (notify) this.onTargetSelect?.(id);
  }

  private selectNearestMonster() {
    const me = this.visuals.get('p:' + this.myId);
    if (!me) return;
    let bestId: string | null = null;
    let bestD = Infinity;
    if (this.lastSnap) {
      for (const m of this.lastSnap.monsters) {
        if (m.dead) continue;
        const d = Math.hypot(m.x - me.root.position.x, m.z - me.root.position.z);
        const score = m.id === this.selectedTargetId ? d + 2.5 : d;
        if (d < 28 && score < bestD) { bestD = score; bestId = m.id; }
      }
    }
    if (bestId) {
      this.setSelectedTarget(bestId);
      this.onTarget(bestId);
    }
  }

  private ensureNpc(id: string, name: string, type: string, x: number, z: number, rotation: number): VisualEntry {
    const key = 'n:' + id;
    const existing = this.visuals.get(key);
    if (existing) return existing;
    const char = new CharacterVisual(this.scene, key, {
      name, classId: 'caballero', level: 1, kind: 'npc', npcType: type,
    }, this.world.shadow);
    char.root.position.set(x, 0, z);
    char.root.rotation.y = Math.PI / 2 - rotation;
    char.setAnimation('idle');
    this.excludeOverlaysFromGlow(char);
    const entry: VisualEntry = { root: char.root, target: new Vector3(x, 0, z), targetRot: Math.PI / 2 - rotation, char, body: char.body };
    this.visuals.set(key, entry);
    return entry;
  }

  private excludeOverlaysFromGlow(char: CharacterVisual) {
    for (const m of char.root.getChildMeshes()) {
      if (m instanceof Mesh && (m.name.endsWith('Plane') || m.name.includes('Ring'))) this.glow.addExcludedMesh(m);
    }
    window.setTimeout(() => {
      if (this.disposed || this.scene.isDisposed) return;
      for (const m of char.root.getChildMeshes()) {
        if (m instanceof Mesh && m.name.endsWith('Plane')) this.glow.addExcludedMesh(m);
      }
    }, 1500);
  }

  private resize = () => {
    this.engine.resize();
    this.rig.resize(this.canvas);
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const key = e.key.toLowerCase();
    if (key === '1' || key === '2' || key === '3' || key === '4') {
      e.preventDefault();
      if (!e.repeat) this.onSkill?.(Number(key) - 1);
      return;
    }
    if (key === 'tab') {
      e.preventDefault();
      if (!e.repeat) this.selectNearestMonster();
      return;
    }
    if (key === 'escape') {
      this.setSelectedTarget(null);
      return;
    }
    this.keys.add(key);
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.key.toLowerCase());
  };

  setMyId(id: string) {
    this.myId = id;
  }

  handleCombatEvent(ev: CombatEvent) {
    if (this.disposed) return;
    this.recentEvents.push({
      seq: ++this.eventSeq,
      id: ev.id, type: ev.type, name: ev.name, skillId: ev.skillId || null, training: !!ev.training,
      element: ev.element, delivery: ev.delivery,
      sourceId: ev.sourceId, sourceKind: ev.sourceKind, castId: ev.castId,
      fromX: ev.fromX, fromZ: ev.fromZ, toX: ev.toX, toZ: ev.toZ, radius: ev.radius,
      impactDelayMs: ev.impactDelayMs, anim: ev.anim, hitsCount: ev.hits.length,
      hits: ev.hits.map(h => ({
        targetKind: h.targetKind, targetId: h.targetId, x: h.x, z: h.z, damage: h.damage,
        crit: h.crit, killed: h.killed, shielded: h.shielded, hpAfter: h.hpAfter, maxHp: h.maxHp,
      })),
      receivedAt: performance.now(),
    });
    if (this.recentEvents.length > 2000) this.recentEvents.splice(0, this.recentEvents.length - 2000);

    const camT = this.rig.camera.target;
    const cullR = Math.max(28, this.rig.getOrthoSize() * 2.2);
    const nearView = (x?: number, z?: number) => Math.hypot((x ?? camT.x) - camT.x, (z ?? camT.z) - camT.z) <= cullR;
    const isKeyEvent = ev.sourceKind === 'player' || ev.type === 'boss_telegraph' || ev.type === 'respawn' || ev.name === 'Cataclismo del Umbral';

    const srcVisual = ev.sourceKind === 'monster'
      ? this.visuals.get('m:' + ev.sourceId)
      : this.visuals.get('p:' + ev.sourceId);
    const srcChar = srcVisual?.char;
    const animInRange = isKeyEvent || nearView(ev.fromX, ev.fromZ);

    if (srcChar && animInRange) {
      if (ev.type === 'cast') {
        srcChar.playOneShot(ev.anim as CharacterAnim, { durationMs: Math.max(380, ev.impactDelayMs) });
      } else if (ev.type === 'basic_attack') {
        srcChar.playOneShot(ev.anim as CharacterAnim, { durationMs: Math.max(380, ev.impactDelayMs + 160) });
      } else if (ev.type === 'monster_attack') {
        srcChar.playOneShot(ev.anim as CharacterAnim, { durationMs: Math.max(380, ev.impactDelayMs) });
      } else if (ev.type === 'boss_telegraph') {
        srcChar.playOneShot((ev.anim || 'skill') as CharacterAnim, { durationMs: ev.impactDelayMs, force: true });
      }
    }

    if (ev.type === 'impact' && (isKeyEvent || nearView(ev.toX, ev.toZ))) {
      for (const h of ev.hits) {
        const tv = this.visuals.get((h.targetKind === 'monster' ? 'm:' : 'p:') + h.targetId)?.char;
        if (!tv) continue;
        if (h.killed) tv.playOneShot('death', { force: true });
        else tv.playOneShot('hit');
      }
    }

    if (isKeyEvent || nearView(ev.toX ?? ev.fromX, ev.toZ ?? ev.fromZ)) {
      this.vfx.handleEvent(ev);
    }
  }

  sync(snap: SceneSnapshot) {
    if (this.disposed) return;
    this.lastSnap = snap;
    const seen = new Set<string>();

    for (const p of snap.players) {
      seen.add('p:' + p.id);
      const v = this.ensurePlayer(p);
      v.target.set(p.x, 0, p.z);
      v.targetRot = Math.PI / 2 - p.rotation;
      v.root.setEnabled(true);
      v.char?.setBar(p.level, p.hp, p.maxHp);
      v.char?.setSelected(p.id === this.selectedTargetId);
      if (p.dead || p.anim === 'death') {
        v.char?.setAnimation('death');
        v.isDead = true;
      } else {
        v.isDead = false;
        const loco = p.anim === 'walk' || p.anim === 'run' || p.anim === 'sprint' || p.anim === 'idle'
          ? p.anim : (p.moving ? 'walk' : 'idle');
        v.char?.setAnimation(loco);
      }
    }

    for (const n of snap.npcs) {
      seen.add('n:' + n.id);
      const v = this.ensureNpc(n.id, n.name, n.type, n.x, n.z, n.rotation);
      v.target.set(n.x, 0, n.z);
      v.targetRot = Math.PI / 2 - n.rotation;
      v.char?.setAnimation(n.anim === 'talk' ? 'talk' : 'idle');
    }

    for (const m of snap.monsters) {
      seen.add('m:' + m.id);
      const v = this.ensureMonster(m);
      if (!m.dead || !v.isDead) v.target.set(m.x, 0, m.z);
      v.targetRot = Math.PI / 2 - m.rotation;
      v.root.setEnabled(true);
      v.char?.setBar(m.level, m.hp, m.maxHp, m.isBoss ? '#c62846' : m.training ? '#c85a4a' : undefined);
      v.char?.setSelected(m.id === this.selectedTargetId);
      if (m.dead || m.anim === 'death') {
        v.char?.setAnimation('death');
        v.isDead = true;
      } else {
        v.isDead = false;
        const loco = m.anim === 'walk' || m.anim === 'run' || m.anim === 'idle' ? m.anim : 'idle';
        v.char?.setAnimation(loco);
      }
      if (m.dead && this.selectedTargetId === m.id) this.setSelectedTarget(null);
    }

    for (const d of snap.drops) {
      seen.add('d:' + d.id);
      const v = this.ensureVisual('d:' + d.id, 'drop', d.itemId, '#f1c40f', d.x, 0.45, d.z);
      v.target.set(d.x, 0.45, d.z);
    }

    for (const portal of snap.portals) {
      seen.add('t:' + portal.id);
      const v = this.visuals.get('t:' + portal.id);
      if (v) v.target.set(portal.x, 0, portal.z);
    }

    for (const [id, v] of this.visuals) {
      if (seen.has(id) || id.startsWith('n:') || id.startsWith('t:')) continue;
      if (v.char) v.char.dispose();
      else v.root.dispose(false, true);
      this.visuals.delete(id);
    }

    this.vfx.syncShields(snap.players.map(p => ({
      id: p.id, shieldRatio: p.shieldRatio || 0, x: p.x, z: p.z, dead: p.dead,
    })));
  }

  private ensurePlayer(p: SceneStatePlayer): VisualEntry {
    const key = 'p:' + p.id;
    const existing = this.visuals.get(key);
    if (existing) return existing;
    const char = new CharacterVisual(this.scene, key, {
      name: p.name, classId: p.classId, level: p.level, kind: 'player', isSelf: p.id === this.myId,
    }, this.world.shadow);
    char.root.position.set(p.x, 0, p.z);
    this.excludeOverlaysFromGlow(char);
    const entry: VisualEntry = { root: char.root, target: new Vector3(p.x, 0, p.z), targetRot: Math.PI / 2 - p.rotation, char, body: char.body };
    this.visuals.set(key, entry);
    return entry;
  }

  private ensureMonster(m: SceneStateMonster): VisualEntry {
    const key = 'm:' + m.id;
    const existing = this.visuals.get(key);
    if (existing) return existing;
    const def = m.defId ? getMonster(m.defId) : undefined;
    const modelKey = m.modelKey || def?.modelKey || undefined;
    const scale = m.displayScale && m.displayScale > 0 ? m.displayScale : (def?.displayScale || 1);
    const char = new CharacterVisual(this.scene, key, {
      name: m.name, classId: modelKey || 'goblin', level: m.level, kind: 'monster',
      modelKey, displayScale: scale, isBoss: m.isBoss, isTraining: m.training,
    }, this.world.shadow);
    char.root.position.set(m.x, 0, m.z);
    this.excludeOverlaysFromGlow(char);
    const entry: VisualEntry = { root: char.root, target: new Vector3(m.x, 0, m.z), targetRot: Math.PI / 2 - m.rotation, char, body: char.body };
    this.visuals.set(key, entry);
    return entry;
  }

  private ensureVisual(key: string, kind: string, title: string, color: string, x: number, y: number, z: number): VisualEntry {
    const existing = this.visuals.get(key);
    if (existing) return existing;
    const root = new TransformNode(key, this.scene);
    root.position.set(x, y, z);
    const mat = new StandardMaterial(key + 'Mat', this.scene);
    mat.diffuseColor = Color3.FromHexString(color);
    mat.emissiveColor = Color3.FromHexString(color).scale(0.45);
    const body = MeshBuilder.CreatePolyhedron(key + 'Body', { type: 0, size: 0.35 }, this.scene);
    body.parent = root;
    body.material = mat;
    body.metadata = { kind, id: key.slice(2) };
    const entry: VisualEntry = { root, target: new Vector3(x, y, z), targetRot: 0, body };
    this.visuals.set(key, entry);
    return entry;
  }

  update(dt: number) {
    if (this.disposed) return;
    const realDt = Math.max(0, Math.min(2, dt));
    const step = Math.min(0.1, realDt);
    this.elapsed += realDt;
    this.fpsTimer += realDt;
    if (this.fpsTimer >= 1) { this.fps = Math.round(this.frames / this.fpsTimer); this.fpsTimer = 0; }

    const me = this.visuals.get('p:' + this.myId);
    if (me && !me.isDead) {
      const alpha = this.rig.camera.alpha;
      const fwdX = -Math.cos(alpha), fwdZ = -Math.sin(alpha);
      const rightX = -Math.sin(alpha), rightZ = Math.cos(alpha);
      let mx = 0, mz = 0;
      if (this.keys.has('w') || this.keys.has('arrowup')) { mx += fwdX; mz += fwdZ; }
      if (this.keys.has('s') || this.keys.has('arrowdown')) { mx -= fwdX; mz -= fwdZ; }
      if (this.keys.has('d') || this.keys.has('arrowright')) { mx += rightX; mz += rightZ; }
      if (this.keys.has('a') || this.keys.has('arrowleft')) { mx -= rightX; mz -= rightZ; }
      if (mx !== 0 || mz !== 0) {
        const now = performance.now();
        if (now - this.lastMoveSent > 110) {
          this.lastMoveSent = now;
          const len = Math.hypot(mx, mz);
          const tx = me.root.position.x + (mx / len) * 6;
          const tz = me.root.position.z + (mz / len) * 6;
          this.destMarker.set(tx, tz, []);
          this.onMove(tx, tz, this.keys.has('shift'));
        }
      }
    }

    const k = Math.min(1, realDt * 12);
    for (const [key, v] of this.visuals) {
      if (v.isDead) {
        v.root.position.x = v.target.x;
        v.root.position.z = v.target.z;
      } else {
        Vector3.LerpToRef(v.root.position, v.target, k, v.root.position);
      }
      let delta = v.targetRot - v.root.rotation.y;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      v.root.rotation.y += delta * k;
      v.char?.update(Math.min(1, realDt));
      if (!v.char && key.startsWith('d:')) {
        v.root.rotation.y += step * 1.5;
      }
    }

    if (this.lastSnap) {
      this.vfx.syncShields(this.lastSnap.players.map(p => ({
        id: p.id, shieldRatio: p.shieldRatio || 0, x: p.x, z: p.z, dead: p.dead,
      })));
    }

    this.lodAcc += realDt;
    if (this.lodAcc >= 0.22) {
      this.lodAcc = 0;
      this.updateVisualLod();
    }
    this.vfx.update(realDt);
    this.world.update(Math.min(0.25, realDt), this.elapsed);
    this.destMarker.update(Math.min(0.5, realDt));
    if (me) this.rig.follow(me.root.position, realDt);
  }

  private restoreVisualLod() {
    for (const [key, v] of this.visuals.entries()) {
      if (!key.startsWith('m:')) continue;
      const meshes = v.char?.root.getChildMeshes() ?? v.root.getChildMeshes();
      for (const cm of meshes) {
        if (cm.skeleton || cm.name.endsWith('_labelPlane') || cm.name.endsWith('_barPlane')) cm.isVisible = true;
      }
    }
  }

  private updateVisualLod() {
    if (this.quality !== 'low') return;
    const ct = this.rig.camera.target;
    const maxR = 16;
    for (const [key, v] of this.visuals.entries()) {
      if (!key.startsWith('m:')) continue;
      const id = key.slice(2);
      const d = Math.hypot(v.root.position.x - ct.x, v.root.position.z - ct.z);
      const show = d <= maxR || id === this.selectedTargetId;
      const meshes = v.char?.root.getChildMeshes() ?? v.root.getChildMeshes();
      for (const cm of meshes) {
        if (cm.skeleton || cm.name.endsWith('_labelPlane') || cm.name.endsWith('_barPlane')) cm.isVisible = show;
      }
    }
    for (const m of this.scene.materials) {
      if ((m as any).getClassName?.() === 'PBRMaterial') (m as any).maxSimultaneousLights = 2;
    }
  }

  getMinimapData(): MinimapData {
    const me = this.visuals.get('p:' + this.myId);
    const players: Point2D[] = [];
    for (const [key, v] of this.visuals) {
      if (key.startsWith('p:')) players.push({ x: v.root.position.x, z: v.root.position.z });
    }
    return {
      width: this.map.width,
      depth: this.map.depth,
      obstacles: this.map.obstacles.map(o => ({ x: o.x, z: o.z })),
      myPos: me ? { x: me.root.position.x, z: me.root.position.z } : { x: this.map.spawn.x, z: this.map.spawn.z },
      players,
      npcs: this.map.npcs.map(n => ({ x: n.x, z: n.z })),
      portals: this.map.portals.map(p => ({ x: p.x, z: p.z })),
    };
  }

  getDebugInfo() {
    const characters: any[] = [];
    for (const [key, v] of this.visuals) {
      if (!v.char) continue;
      const c = v.char;
      const bones: Record<string, number[] | null> = {};
      for (const name of ['Hips', 'Head', 'RightHand', 'LeftHand']) bones[name] = c.getBonePosition(name);
      const allNames = c.getBoneNames();
      if (allNames[0]) bones.first = c.getBonePosition(allNames[0]);
      if (allNames[2]) bones.third = c.getBonePosition(allNames[2]);
      characters.push({
        key,
        kind: key.slice(0, 1),
        id: key.slice(2),
        modelKey: c.modelKey,
        displayScale: Math.round(c.displayScale * 1000) / 1000,
        loaded: c.isLoaded(),
        enabled: v.root.isEnabled(),
        pos: [v.root.position.x, v.root.position.y, v.root.position.z].map(n => Math.round(n * 100) / 100),
        target: [v.target.x, v.target.z],
        anim: c.getCurrentAnim(),
        isOneShot: c.isOneShotPlaying(),
        isDead: !!v.isDead,
        playingGroups: c.getPlayingGroupCount(),
        modelMeshes: c.getModelMeshesInfo(),
        skeletonIds: c.getSkeletonIds(),
        armatureIds: c.getArmatureNodeIds(),
        boneNamesCount: allNames.length,
        bones,
      });
    }
    const myV = this.visuals.get('p:' + this.myId);
    return {
      mapId: this.map.id,
      myId: this.myId,
      quality: this.quality,
      envReady: this.envTexture.isReady(),
      hasEnv: this.scene.environmentTexture === this.envTexture,
      glowIntensity: this.glow.intensity,
      orthoSize: this.rig.getOrthoSize(),
      fps: this.fps,
      frames: this.frames,
      selectedTargetId: this.selectedTargetId,
      mePos: myV ? [myV.root.position.x, myV.root.position.z] : null,
      playersInState: this.lastSnap ? this.lastSnap.players.map(p => ({
        id: p.id, name: p.name, classId: p.classId, level: p.level, x: p.x, z: p.z, dead: p.dead, shieldRatio: p.shieldRatio || 0, anim: p.anim,
        hp: p.hp, maxHp: p.maxHp, mp: p.mp, exp: p.exp, gold: p.gold,
      })) : [],
      monstersInState: this.lastSnap ? this.lastSnap.monsters.map(m => ({
        id: m.id, defId: m.defId, name: m.name, level: m.level, hp: m.hp, maxHp: m.maxHp, x: m.x, z: m.z, dead: m.dead,
        training: !!m.training, isBoss: !!m.isBoss, anim: m.anim, displayScale: m.displayScale,
      })) : [],
      npcsInState: this.lastSnap ? this.lastSnap.npcs.map(n => ({ id: n.id, name: n.name, type: n.type, x: n.x, z: n.z, anim: n.anim })) : [],
      dropsInState: this.lastSnap ? this.lastSnap.drops.map(d => ({ id: d.id, itemId: d.itemId, x: d.x, z: d.z })) : [],
      characters,
      vfx: this.vfx.getDebugInfo(),
      lightsCount: this.scene.lights.length,
      recentEvents: this.recentEvents.slice(-300),
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('resize', this.resize);
    if ((window as any).__AETHERIA_SCENE__ === this) {
      try { delete (window as any).__AETHERIA_SCENE__; } catch {}
    }
    this.rig.dispose(this.canvas);
    for (const v of this.visuals.values()) {
      if (v.char) v.char.dispose();
      else v.root.dispose(false, true);
    }
    this.visuals.clear();
    this.vfx.dispose();
    this.world.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}
