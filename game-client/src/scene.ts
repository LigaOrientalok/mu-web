import {
  Color3, DynamicTexture, Engine, Mesh, MeshBuilder, PointerEventTypes, Scene,
  StandardMaterial, TransformNode, Vector3,
} from '@babylonjs/core';
import type { MapDef, Point2D } from '@aetheria/shared';
import { findPath } from '@aetheria/shared';
import { CameraRig } from './world/CameraRig.js';
import { LorenciaWorld } from './world/LorenciaWorld.js';
import { createDestinationMarker, createPortalVisual } from './world/props.js';
import { CharacterVisual, type CharacterAnim } from './entities/CharacterVisual.js';

export interface SceneStatePlayer {
  id: string; name: string; classId: string; level: number;
  x: number; z: number; rotation: number; anim: string; moving: boolean;
  hp: number; maxHp: number; dead: boolean;
}
export interface SceneStateNpc { id: string; name: string; type: string; x: number; z: number; rotation: number }
export interface SceneStateMonster {
  id: string; name: string; level: number; hp: number; maxHp: number;
  x: number; z: number; rotation: number; dead: boolean;
}
export interface SceneStateDrop { id: string; itemId: string; x: number; z: number }
export interface SceneStatePortal { id: string; name: string; x: number; z: number; targetMap: string }
export interface SceneSnapshot {
  mapId: string;
  mapName: string;
  players: SceneStatePlayer[];
  npcs: SceneStateNpc[];
  monsters: SceneStateMonster[];
  drops: SceneStateDrop[];
  portals: SceneStatePortal[];
}

export interface MinimapData {
  width: number;
  depth: number;
  obstacles: Point2D[];
  myPos: Point2D;
  players: Point2D[];
  npcs: Point2D[];
  portals: Point2D[];
}

interface VisualEntry {
  root: TransformNode;
  target: Vector3;
  targetRot: number;
  char?: CharacterVisual;
  bar?: DynamicTexture;
  barLast?: string;
  body?: Mesh;
}

export class GameScene {
  private engine;
  private scene: Scene;
  private rig: CameraRig;
  private world: LorenciaWorld;
  private destMarker;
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
  private onFatalError?: (message: string) => void;
  private frames = 0;
  private fps = 0;
  private fpsTimer = 0;

  constructor(canvas: HTMLCanvasElement, map: MapDef, callbacks: {
    onMove: (x: number, z: number, run: boolean) => void;
    onTarget: (id: string) => void;
    onInteract: (portalId: string) => void;
    onNpcInteract: (npcId: string) => void;
    onFatalError?: (message: string) => void;
  }) {
    this.canvas = canvas;
    this.map = map;
    this.onMove = callbacks.onMove;
    this.onTarget = callbacks.onTarget;
    this.onInteract = callbacks.onInteract;
    this.onNpcInteract = callbacks.onNpcInteract;
    this.onFatalError = callbacks.onFatalError;
    console.info('[Aetheria Render] Inicializando Babylon.js', {
      canvas: `${canvas.clientWidth}x${canvas.clientHeight}`,
      map: map.id,
      engineVersion: Engine.Version,
    });

    this.engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true }, true);
    this.scene = new Scene(this.engine);
    this.rig = new CameraRig(this.scene, canvas, map.width, map.depth, new Vector3(map.spawn.x, 0, map.spawn.z));
    this.world = new LorenciaWorld(this.scene, this.engine, map);
    this.destMarker = createDestinationMarker(this.scene);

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
      if (meta?.kind === 'monster' && meta.id) { this.onTarget(meta.id); return; }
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
    if (this.frames === 3) console.info('[Aetheria Render] Diagnóstico inicial', diag);
    else if (this.frames % 180 === 0) console.info('[Aetheria Render] Diagnóstico', diag);
  }

  snapTo(x: number, z: number) {
    this.rig.snapTo(new Vector3(x, 0, z));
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
    char.body.metadata = { kind: 'npc', id };
    for (const m of char.root.getChildMeshes()) {
      if (m.metadata && typeof m.metadata === 'object') m.metadata = { kind: 'npc', id };
    }
    const entry: VisualEntry = { root: char.root, target: new Vector3(x, 0, z), targetRot: rotation, char, body: char.body };
    this.visuals.set(key, entry);
    return entry;
  }

  private resize = () => {
    this.engine.resize();
    this.rig.resize(this.canvas);
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    this.keys.add(e.key.toLowerCase());
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.key.toLowerCase());
  };

  setMyId(id: string) { this.myId = id; }

  sync(snap: SceneSnapshot) {
    const seen = new Set<string>();
    for (const p of snap.players) {
      seen.add('p:' + p.id);
      const v = this.ensurePlayer(p);
      v.target.set(p.x, 0, p.z);
      v.targetRot = Math.PI / 2 - p.rotation;
      v.root.setEnabled(!p.dead);
      v.char?.setBar(p.level, p.hp, p.maxHp);
      v.char?.setAnimation((p.anim as CharacterAnim) || (p.moving ? 'walk' : 'idle'));
    }
    for (const n of snap.npcs) {
      seen.add('n:' + n.id);
      this.ensureNpc(n.id, n.name, n.type, n.x, n.z, n.rotation);
    }
    for (const m of snap.monsters) {
      if (m.dead) continue;
      seen.add('m:' + m.id);
      const v = this.ensureMonster(m);
      v.target.set(m.x, 0, m.z);
      v.targetRot = Math.PI / 2 - m.rotation;
      this.updateBar(v, `${Math.ceil(m.hp)}/${m.maxHp}`, m.hp / Math.max(1, m.maxHp), '#e74c3c');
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
      if (!seen.has(id) && !id.startsWith('n:') && !id.startsWith('t:')) {
        v.char?.dispose();
        v.root.dispose(false, true);
        this.visuals.delete(id);
      }
    }
  }

  private ensurePlayer(p: SceneStatePlayer): VisualEntry {
    const key = 'p:' + p.id;
    const existing = this.visuals.get(key);
    if (existing) return existing;
    const char = new CharacterVisual(this.scene, key, {
      name: p.name, classId: p.classId, level: p.level, kind: 'player', isSelf: p.id === this.myId,
    }, this.world.shadow);
    char.root.position.set(p.x, 0, p.z);
    char.body.metadata = { kind: 'player', id: p.id };
    for (const m of char.root.getChildMeshes()) {
      if (m.metadata && typeof m.metadata === 'object') m.metadata = { kind: 'player', id: p.id };
    }
    const entry: VisualEntry = { root: char.root, target: new Vector3(p.x, 0, p.z), targetRot: p.rotation, char, body: char.body };
    this.visuals.set(key, entry);
    return entry;
  }

  private ensureMonster(m: SceneStateMonster): VisualEntry {
    const key = 'm:' + m.id;
    const existing = this.visuals.get(key);
    if (existing) return existing;
    const char = new CharacterVisual(this.scene, key, {
      name: m.name, classId: 'hibrido', level: m.level, kind: 'monster',
    }, this.world.shadow);
    char.root.position.set(m.x, 0, m.z);
    char.root.scaling.setAll(0.95);
    char.body.metadata = { kind: 'monster', id: m.id };
    for (const c of char.root.getChildMeshes()) c.metadata = { kind: 'monster', id: m.id };
    const bar = new DynamicTexture(key + 'Bar', { width: 256, height: 32 }, this.scene, true);
    bar.hasAlpha = true;
    const bp = MeshBuilder.CreatePlane(key + 'BarPlane', { width: 2.2, height: 0.28 }, this.scene);
    bp.parent = char.root; bp.position.y = 2.5; bp.billboardMode = Mesh.BILLBOARDMODE_ALL;
    const bm = new StandardMaterial(key + 'BarMat', this.scene);
    bm.diffuseTexture = bar; bm.opacityTexture = bar; bm.disableLighting = true; bm.emissiveColor = new Color3(1, 1, 1);
    bp.material = bm; bp.isPickable = false;
    const entry: VisualEntry = { root: char.root, target: new Vector3(m.x, 0, m.z), targetRot: m.rotation, char, bar, body: char.body };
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

  private updateBar(v: VisualEntry, text: string, ratio: number, color: string) {
    if (!v.bar || v.barLast === text) return;
    v.barLast = text;
    const ctx = v.bar.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 256, 32);
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(0, 0, 256, 32);
    ctx.fillStyle = color;
    ctx.fillRect(2, 4, Math.max(0, Math.min(252, ratio * 252)), 24);
    ctx.font = 'bold 17px sans-serif';
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.fillText(text, 128, 22);
    v.bar.update();
  }

  update(dt: number) {
    const step = Math.min(0.1, Math.max(0, dt));
    this.elapsed += step;
    this.fpsTimer += step;
    if (this.fpsTimer >= 1) { this.fps = Math.round(this.frames / this.fpsTimer); this.fpsTimer = 0; }
    let mx = 0, mz = 0;
    const alpha = this.rig.camera.alpha;
    const fwdX = -Math.cos(alpha), fwdZ = -Math.sin(alpha);
    const rightX = -Math.sin(alpha), rightZ = Math.cos(alpha);
    if (this.keys.has('w') || this.keys.has('arrowup')) { mx += fwdX; mz += fwdZ; }
    if (this.keys.has('s') || this.keys.has('arrowdown')) { mx -= fwdX; mz -= fwdZ; }
    if (this.keys.has('d') || this.keys.has('arrowright')) { mx += rightX; mz += rightZ; }
    if (this.keys.has('a') || this.keys.has('arrowleft')) { mx -= rightX; mz -= rightZ; }
    const me = this.visuals.get('p:' + this.myId);
    if (me && (mx !== 0 || mz !== 0)) {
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
    const k = Math.min(1, step * 12);
    for (const v of this.visuals.values()) {
      Vector3.LerpToRef(v.root.position, v.target, k, v.root.position);
      let delta = v.targetRot - v.root.rotation.y;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      v.root.rotation.y += delta * k;
      v.char?.update(step);
    }
    this.world.update(step, this.elapsed);
    this.destMarker.update(step);
    if (me) this.rig.follow(me.root.position, step);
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

  dispose() {
    this.disposed = true;
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('resize', this.resize);
    this.rig.dispose(this.canvas);
    for (const v of this.visuals.values()) v.char?.dispose();
    this.visuals.clear();
    this.world.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}
