import {
  Engine, Scene, ArcRotateCamera, Vector3, Color3, Color4,
  HemisphericLight, DirectionalLight, MeshBuilder, StandardMaterial,
  DynamicTexture, Mesh, TransformNode, PointerEventTypes,
} from '@babylonjs/core';
import { getMap } from '@aetheria/game-data';

type MapDef = ReturnType<typeof getMap>;

export interface SceneStatePlayer {
  id: string; name: string; classId: string; level: number;
  x: number; z: number; rotation: number; hp: number; maxHp: number; dead: boolean;
}
export interface SceneStateMonster {
  id: string; name: string; level: number; hp: number; maxHp: number;
  x: number; z: number; dead: boolean;
}
export interface SceneStateDrop { id: string; itemId: string; x: number; z: number }
export interface SceneStatePortal { id: string; name: string; x: number; z: number; targetMap: string }
export interface SceneSnapshot {
  mapId: string;
  mapName: string;
  players: SceneStatePlayer[];
  monsters: SceneStateMonster[];
  drops: SceneStateDrop[];
  portals: SceneStatePortal[];
}

interface EntityVisual {
  root: TransformNode;
  target: Vector3;
  body: Mesh;
  bar?: DynamicTexture;
  barLast?: string;
  label?: DynamicTexture;
}

const CLASS_COLORS: Record<string, string> = {
  caballero: '#4f86c6',
  arcanista: '#9b5de5',
  exploradora: '#38b000',
  hibrido: '#f4a261',
};

export class GameScene {
  private engine: Engine;
  private scene: Scene;
  private camera: ArcRotateCamera;
  private ground: Mesh;
  private visuals = new Map<string, EntityVisual>();
  private keys = new Set<string>();
  private lastMoveSent = 0;
  private myId = '';
  private onMove: (x: number, z: number) => void;
  private onTarget: (id: string) => void;
  private onInteract: (portalId: string) => void;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, map: MapDef, callbacks: {
    onMove: (x: number, z: number) => void;
    onTarget: (id: string) => void;
    onInteract: (portalId: string) => void;
  }) {
    this.onMove = callbacks.onMove;
    this.onTarget = callbacks.onTarget;
    this.onInteract = callbacks.onInteract;
    this.engine = new Engine(canvas, true, { preserveDrawingBuffer: true }, true);
    this.scene = new Scene(this.engine);
    this.scene.clearColor = Color4.FromHexString(map.ambientColor + 'ff');
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogDensity = 0.006;
    this.scene.fogColor = Color3.FromHexString(map.ambientColor);

    this.camera = new ArcRotateCamera('iso', -Math.PI / 4, Math.PI / 3.1, 34, new Vector3(map.spawn.x, 0, map.spawn.z), this.scene);
    this.camera.mode = ArcRotateCamera.ORTHOGRAPHIC_CAMERA;
    this.camera.lowerBetaLimit = 0.45;
    this.camera.upperBetaLimit = 1.25;
    this.camera.lowerRadiusLimit = 14;
    this.camera.upperRadiusLimit = 60;
    this.camera.wheelDeltaPercentage = 0.02;
    this.camera.panningSensibility = 0;
    this.camera.attachControl(canvas, true);

    const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), this.scene);
    hemi.intensity = 0.85;
    hemi.diffuse = Color3.FromHexString(map.ambientColor);
    const sun = new DirectionalLight('sun', new Vector3(-0.6, -1, -0.4), this.scene);
    sun.intensity = 0.85;

    this.ground = this.createGround(map);
    this.createProps(map);

    this.scene.onPointerObservable.add(info => {
      if (info.type !== PointerEventTypes.POINTERPICK || !info.pickInfo?.hit) return;
      const picked = info.pickInfo.pickedMesh;
      const meta = picked?.metadata as { kind?: string; id?: string } | undefined;
      if (meta?.kind === 'monster' && meta.id) { this.onTarget(meta.id); return; }
      if (meta?.kind === 'portal' && meta.id) { this.onInteract(meta.id); return; }
      const point = info.pickInfo.pickedPoint;
      if (point) this.onMove(point.x, point.z);
    });

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('resize', this.resize);
    this.resize();
    this.engine.runRenderLoop(() => {
      if (!this.disposed) this.scene.render();
    });
  }

  private resize = () => {
    const ratio = this.engine.getRenderWidth() / Math.max(1, this.engine.getRenderHeight());
    const size = 24;
    this.camera.orthoLeft = -size * ratio;
    this.camera.orthoRight = size * ratio;
    this.camera.orthoTop = size;
    this.camera.orthoBottom = -size;
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    this.keys.add(e.key.toLowerCase());
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.key.toLowerCase());
  };

  private createGround(map: MapDef): Mesh {
    const ground = MeshBuilder.CreateGround('ground', { width: map.width, height: map.depth }, this.scene);
    const tex = new DynamicTexture('groundTex', { width: 1024, height: 1024 }, this.scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.fillStyle = map.groundColor;
    ctx.fillRect(0, 0, 1024, 1024);
    const tile = 32;
    for (let y = 0; y < 1024; y += tile) {
      for (let x = 0; x < 1024; x += tile) {
        const shade = ((x / tile + y / tile) % 2 === 0) ? 12 : -10;
        ctx.fillStyle = `rgba(${shade > 0 ? '255,255,255' : '0,0,0'},${Math.abs(shade) / 255})`;
        ctx.fillRect(x, y, tile, tile);
      }
    }
    if (map.type === 'city') {
      ctx.strokeStyle = 'rgba(210,195,160,0.45)';
      ctx.lineWidth = 38;
      ctx.beginPath();
      ctx.moveTo(512, 0); ctx.lineTo(512, 1024);
      ctx.moveTo(0, 512); ctx.lineTo(1024, 512);
      ctx.stroke();
      ctx.fillStyle = 'rgba(120,170,220,0.12)';
      ctx.beginPath();
      ctx.arc(512, 512, (map.safeRadius / map.width) * 1024, 0, Math.PI * 2);
      ctx.fill();
    } else {
      for (let i = 0; i < 90; i++) {
        const x = (i * 137) % 1024;
        const y = (i * 251) % 1024;
        ctx.fillStyle = i % 3 === 0 ? 'rgba(220,90,30,0.22)' : 'rgba(30,20,15,0.25)';
        ctx.beginPath();
        ctx.arc(x, y, 8 + (i % 16), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    tex.update();
    const mat = new StandardMaterial('groundMat', this.scene);
    mat.diffuseTexture = tex;
    mat.specularColor = new Color3(0.05, 0.05, 0.05);
    ground.material = mat;
    ground.isPickable = true;
    return ground;
  }

  private createProps(map: MapDef) {
    const stone = new StandardMaterial('stone', this.scene);
    stone.diffuseColor = Color3.FromHexString(map.type === 'city' ? '#a89f91' : '#4a4038');
    const roof = new StandardMaterial('roof', this.scene);
    roof.diffuseColor = Color3.FromHexString(map.type === 'city' ? '#7b3f3f' : '#2d2622');
    const wood = new StandardMaterial('wood', this.scene);
    wood.diffuseColor = Color3.FromHexString('#6b4b32');

    if (map.type === 'city') {
      const half = map.width / 2 - 6;
      for (const [x, z] of [[-half, -half], [half, -half], [-half, half], [half, half]]) {
        const tower = MeshBuilder.CreateCylinder('tower', { diameter: 4, height: 10, tessellation: 8 }, this.scene);
        tower.position.set(x, 5, z); tower.material = stone;
        const cap = MeshBuilder.CreateCylinder('cap', { diameterTop: 0, diameterBottom: 5, height: 4, tessellation: 8 }, this.scene);
        cap.position.set(x, 12, z); cap.material = roof;
      }
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        const x = Math.cos(angle) * 22;
        const z = Math.sin(angle) * 22;
        const house = MeshBuilder.CreateBox('house', { width: 6, height: 4.5, depth: 5 }, this.scene);
        house.position.set(x, 2.25, z); house.rotation.y = -angle; house.material = stone;
        const top = MeshBuilder.CreateBox('roof', { width: 6.6, height: 1.8, depth: 5.6 }, this.scene);
        top.position.set(x, 5.4, z); top.rotation.y = -angle; top.material = roof;
      }
      const fountain = MeshBuilder.CreateCylinder('fountain', { diameter: 6, height: 1.2, tessellation: 16 }, this.scene);
      fountain.position.set(8, 0.6, -8); fountain.material = stone;
      const waterMat = new StandardMaterial('water', this.scene);
      waterMat.diffuseColor = Color3.FromHexString('#3d8fd1');
      waterMat.emissiveColor = Color3.FromHexString('#113355');
      const water = MeshBuilder.CreateCylinder('water', { diameter: 5.2, height: 0.15, tessellation: 16 }, this.scene);
      water.position.set(8, 1.25, -8); water.material = waterMat;
    } else {
      for (let i = 0; i < 36; i++) {
        const a = (i * 2.399);
        const r = 12 + (i * 7) % 30;
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        if (Math.hypot(x - map.spawn.x, z - map.spawn.z) < 8) continue;
        const rock = MeshBuilder.CreatePolyhedron('rock', { type: 1, size: 1 + (i % 3) * 0.7 }, this.scene);
        rock.position.set(x, 0.8, z); rock.rotation.y = a; rock.material = stone;
      }
      const ember = new StandardMaterial('ember', this.scene);
      ember.emissiveColor = Color3.FromHexString('#ff5511');
      ember.diffuseColor = Color3.FromHexString('#ff8844');
      for (let i = 0; i < 14; i++) {
        const x = Math.cos(i * 1.7) * (10 + (i * 5) % 28);
        const z = Math.sin(i * 1.7) * (10 + (i * 5) % 28);
        const pool = MeshBuilder.CreateDisc('ember', { radius: 1.4 + (i % 3) }, this.scene);
        pool.rotation.x = Math.PI / 2;
        pool.position.set(x, 0.04, z); pool.material = ember;
      }
      void wood;
    }
  }

  setMyId(id: string) { this.myId = id; }

  sync(snap: SceneSnapshot) {
    const seen = new Set<string>();
    for (const p of snap.players) {
      seen.add('p:' + p.id);
      const v = this.ensureEntity('p:' + p.id, 'player', p.name, CLASS_COLORS[p.classId] || '#cccccc', p.x, p.z);
      v.target.set(p.x, 0, p.z);
      v.root.setEnabled(!p.dead);
      this.updateBar(v, `Nv ${p.level}  ${Math.ceil(p.hp)}/${p.maxHp}`, p.hp / Math.max(1, p.maxHp), '#35c759');
    }
    for (const m of snap.monsters) {
      if (m.dead) continue;
      seen.add('m:' + m.id);
      const v = this.ensureEntity('m:' + m.id, 'monster', `${m.name} Nv${m.level}`, '#c0392b', m.x, m.z);
      v.target.set(m.x, 0, m.z);
      v.root.metadata = { kind: 'monster', id: m.id };
      v.body.metadata = { kind: 'monster', id: m.id };
      this.updateBar(v, `${Math.ceil(m.hp)}/${m.maxHp}`, m.hp / Math.max(1, m.maxHp), '#e74c3c');
    }
    for (const d of snap.drops) {
      seen.add('d:' + d.id);
      const v = this.ensureEntity('d:' + d.id, 'drop', d.itemId, '#f1c40f', d.x, d.z);
      v.target.set(d.x, 0.45, d.z);
    }
    for (const portal of snap.portals) {
      seen.add('t:' + portal.id);
      const v = this.ensureEntity('t:' + portal.id, 'portal', portal.name, '#5ec8ff', portal.x, portal.z);
      v.target.set(portal.x, 0, portal.z);
      v.root.metadata = { kind: 'portal', id: portal.id };
      v.body.metadata = { kind: 'portal', id: portal.id };
    }
    for (const [id, v] of this.visuals) {
      if (!seen.has(id)) {
        v.root.dispose(false, true);
        this.visuals.delete(id);
      }
    }
  }

  private ensureEntity(key: string, kind: string, title: string, color: string, x: number, z: number): EntityVisual {
    const existing = this.visuals.get(key);
    if (existing) return existing;
    const root = new TransformNode(key, this.scene);
    root.position.set(x, 0, z);
    const mat = new StandardMaterial(key + 'Mat', this.scene);
    mat.diffuseColor = Color3.FromHexString(color);
    if (kind === 'drop') mat.emissiveColor = Color3.FromHexString(color).scale(0.5);
    let body: Mesh;
    if (kind === 'player') {
      body = MeshBuilder.CreateCapsule(key + 'Body', { height: 1.7, radius: 0.42 }, this.scene);
      body.position.y = 0.9;
    } else if (kind === 'monster') {
      body = MeshBuilder.CreatePolyhedron(key + 'Body', { type: 1, size: 0.9 }, this.scene);
      body.position.y = 0.9;
    } else if (kind === 'portal') {
      body = MeshBuilder.CreateTorus(key + 'Body', { diameter: 2.8, thickness: 0.35, tessellation: 20 }, this.scene);
      body.position.y = 1.5;
      mat.emissiveColor = Color3.FromHexString(color).scale(0.6);
    } else {
      body = MeshBuilder.CreatePolyhedron(key + 'Body', { type: 0, size: 0.35 }, this.scene);
      body.position.y = 0.5;
    }
    body.parent = root;
    body.material = mat;
    body.metadata = { kind, id: key.slice(2) };
    if (kind === 'player' && key === 'p:' + this.myId) {
      mat.emissiveColor = Color3.FromHexString(color).scale(0.25);
    }

    if (kind === 'player' || kind === 'monster' || kind === 'portal') {
      const label = new DynamicTexture(key + 'Label', { width: 256, height: 64 }, this.scene, true);
      label.hasAlpha = true;
      const plane = MeshBuilder.CreatePlane(key + 'LabelPlane', { width: 3.4, height: 0.85 }, this.scene);
      plane.parent = root;
      plane.position.y = kind === 'portal' ? 3.2 : 2.45;
      plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
      const lmat = new StandardMaterial(key + 'LabelMat', this.scene);
      lmat.diffuseTexture = label;
      lmat.opacityTexture = label;
      lmat.emissiveColor = new Color3(1, 1, 1);
      lmat.disableLighting = true;
      plane.material = lmat;
      plane.isPickable = false;
      const v: EntityVisual = { root, target: new Vector3(x, 0, z), body, label };
      this.drawLabel(label, title);
      if (kind === 'player' || kind === 'monster') {
        const bar = new DynamicTexture(key + 'Bar', { width: 256, height: 32 }, this.scene, true);
        bar.hasAlpha = true;
        const bp = MeshBuilder.CreatePlane(key + 'BarPlane', { width: 2.6, height: 0.32 }, this.scene);
        bp.parent = root; bp.position.y = kind === 'player' ? 2.0 : 2.0;
        bp.billboardMode = Mesh.BILLBOARDMODE_ALL;
        const bmat = new StandardMaterial(key + 'BarMat', this.scene);
        bmat.diffuseTexture = bar; bmat.opacityTexture = bar;
        bmat.emissiveColor = new Color3(1, 1, 1); bmat.disableLighting = true;
        bp.material = bmat; bp.isPickable = false;
        v.bar = bar;
      }
      this.visuals.set(key, v);
      return v;
    }
    const v: EntityVisual = { root, target: new Vector3(x, 0.45, z), body };
    this.visuals.set(key, v);
    return v;
  }

  private drawLabel(tex: DynamicTexture, text: string) {
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 256, 64);
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    ctx.strokeText(text.slice(0, 24), 128, 42);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text.slice(0, 24), 128, 42);
    tex.update();
  }

  private updateBar(v: EntityVisual, text: string, ratio: number, color: string) {
    if (v.bar && v.barLast !== text) {
      v.barLast = text;
      const ctx = v.bar.getContext() as CanvasRenderingContext2D;
      ctx.clearRect(0, 0, 256, 32);
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.fillRect(0, 0, 256, 32);
      ctx.fillStyle = color;
      ctx.fillRect(2, 4, Math.max(0, Math.min(252, ratio * 252)), 24);
      ctx.font = 'bold 18px sans-serif';
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.fillText(text, 128, 22);
      v.bar.update();
    }
  }

  update(dt: number) {
    let mx = 0, mz = 0;
    const fwdX = -Math.cos(this.camera.alpha), fwdZ = -Math.sin(this.camera.alpha);
    const rightX = -Math.sin(this.camera.alpha), rightZ = Math.cos(this.camera.alpha);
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
        this.onMove(me.root.position.x + (mx / len) * 7, me.root.position.z + (mz / len) * 7);
      }
    }
    for (const v of this.visuals.values()) {
      Vector3.LerpToRef(v.root.position, v.target, Math.min(1, dt * 12), v.root.position);
      v.root.position.y = v.target.y;
    }
    if (me) {
      this.camera.target.x += (me.root.position.x - this.camera.target.x) * Math.min(1, dt * 4);
      this.camera.target.z += (me.root.position.z - this.camera.target.z) * Math.min(1, dt * 4);
    }
  }

  dispose() {
    this.disposed = true;
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('resize', this.resize);
    this.scene.dispose();
    this.engine.dispose();
  }
}
