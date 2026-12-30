import {
  Color3, DynamicTexture, Engine, Light, Mesh, MeshBuilder, PointLight, Scene, StandardMaterial, TransformNode, Vector3,
} from '@babylonjs/core';
import type { CombatElement, CombatEvent, CombatHit } from '@aetheria/shared';

export type QualityLevel = 'low' | 'medium' | 'high';

export interface VfxContext {
  getEntityPos: (id: string) => { x: number; z: number } | null;
  isEntityAlive?: (id: string) => boolean;
}

interface Palette {
  core: string;
  mid: string;
  glow: string;
  light: string;
}

const PALETTES: Record<CombatElement, Palette> = {
  physical: { core: '#fff6d6', mid: '#ffd166', glow: '#e6a93c', light: '#ffe08a' },
  fire: { core: '#fff0c2', mid: '#ff7b1c', glow: '#ff3d00', light: '#ff8a30' },
  lightning: { core: '#f2fdff', mid: '#59e3ff', glow: '#1fa2ff', light: '#86f0ff' },
  shield: { core: '#eafffb', mid: '#5ef2d2', glow: '#2fb9ff', light: '#88ffe8' },
  poison: { core: '#f2ffd0', mid: '#8be83d', glow: '#3cb818', light: '#a6ff5c' },
  dark: { core: '#ffd2e6', mid: '#d6265b', glow: '#8c1cd4', light: '#ff3d68' },
  ice: { core: '#ffffff', mid: '#9be8ff', glow: '#3cb5e0', light: '#c4f4ff' },
};

interface Scope {
  meshes: Mesh[];
  materials: StandardMaterial[];
  lights: Light[];
  textures: DynamicTexture[];
}

interface EffectInstance {
  kind: string;
  age: number;
  duration: number;
  scope: Scope;
  tick?: (age: number, dt: number, t: number) => boolean | void;
  expiredOnce?: boolean;
}

interface ScheduledCall {
  remaining: number;
  run: () => void;
}

interface ShieldBubble {
  scope: Scope;
  root: TransformNode;
  dome: Mesh;
  ringA: Mesh;
  ringB: Mesh;
}

function newScope(): Scope {
  return { meshes: [], materials: [], lights: [], textures: [] };
}

export class SkillVfxManager {
  private effects: EffectInstance[] = [];
  private scheduled: ScheduledCall[] = [];
  private shields = new Map<string, ShieldBubble>();
  private quality: QualityLevel = 'high';
  private disposed = false;

  readonly stats = {
    eventsReceived: 0,
    castVisuals: 0,
    projectileVisuals: 0,
    aoeTelegraphs: 0,
    impacts: 0,
    bossTelegraphs: 0,
    slashArcs: 0,
    shieldBursts: 0,
    damagePopups: 0,
    monsterAttacks: 0,
    trainingSwings: 0,
    respawnEffects: 0,
    maxConcurrentEffects: 0,
    peakLights: 0,
  };

  constructor(private scene: Scene, private context: VfxContext) {}

  setQuality(q: QualityLevel) {
    this.quality = q;
  }

  getQuality(): QualityLevel {
    return this.quality;
  }

  private get particleFactor(): number {
    return this.quality === 'low' ? 0.35 : this.quality === 'medium' ? 0.7 : 1;
  }
  private get lod() {
    const low = this.quality === 'low';
    return {
      ringTess: low ? 18 : 40, ring2Tess: low ? 14 : 32, castRingTess: low ? 20 : 40, castInnerTess: low ? 16 : 32,
      teleDiscTess: low ? 24 : 48, teleOuterTess: low ? 24 : 56, teleInnerTess: low ? 20 : 48,
      sphereSeg: low ? 6 : 10, sparkSeg: low ? 4 : 6, blastSeg: low ? 8 : 14, shieldSeg: low ? 10 : 18, shieldHitSeg: low ? 6 : 12,
      respTess: low ? 12 : 20, domeSeg: low ? 10 : 18, ringTessShield: low ? 18 : 36, maxSparks: low ? 10 : 999,
    };
  }

  private get maxDynamicLights(): number {
    return this.quality === 'low' ? 0 : this.quality === 'medium' ? 3 : 6;
  }

  private get maxEffects(): number {
    return this.quality === 'low' ? 20 : this.quality === 'medium' ? 70 : 120;
  }

  private mat(scope: Scope, name: string, hex: string, alpha = 1, additive = false): StandardMaterial {
    const m = new StandardMaterial(name, this.scene);
    const c = Color3.FromHexString(hex);
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.emissiveColor = c;
    m.disableLighting = true;
    m.alpha = alpha;
    m.backFaceCulling = false;
    if (additive) m.alphaMode = Engine.ALPHA_ADD;
    scope.materials.push(m);
    return m;
  }

  private trackMesh(scope: Scope, mesh: Mesh, mat?: StandardMaterial): Mesh {
    mesh.isPickable = false;
    mesh.receiveShadows = false;
    mesh.metadata = null;
    if (mat) mesh.material = mat;
    scope.meshes.push(mesh);
    return mesh;
  }

  private addLight(scope: Scope, x: number, y: number, z: number, hex: string, intensity: number, range: number): PointLight | null {
    if (this.countActiveLights() >= this.maxDynamicLights || this.maxDynamicLights <= 0) return null;
    const l = new PointLight('vfxLight_' + Math.random().toString(36).slice(2, 8), new Vector3(x, y, z), this.scene);
    l.diffuse = Color3.FromHexString(hex);
    l.specular = l.diffuse.clone();
    l.intensity = intensity;
    l.range = range;
    l.falloffType = Light.FALLOFF_DEFAULT;
    scope.lights.push(l);
    return l;
  }

  private countActiveLights(): number {
    let n = 0;
    for (const s of this.shields.values()) n += s.scope.lights.length;
    for (const fx of this.effects) n += fx.scope.lights.length;
    return n;
  }

  private register(fx: EffectInstance) {
    if (this.disposed) return;
    while (this.effects.length >= this.maxEffects && this.effects.length > 0) {
      const oldest = this.effects.shift();
      if (oldest) this.cleanupScope(oldest.scope);
    }
    this.effects.push(fx);
    this.stats.maxConcurrentEffects = Math.max(this.stats.maxConcurrentEffects, this.effects.length);
  }

  private cleanupScope(scope: Scope) {
    for (const l of scope.lights) {
      try { l.dispose(); } catch {}
    }
    scope.lights = [];
    for (const m of scope.meshes) {
      try { m.dispose(false, false); } catch {}
    }
    scope.meshes = [];
    for (const m of scope.materials) {
      try { m.dispose(false, false); } catch {}
    }
    scope.materials = [];
    for (const t of scope.textures) {
      try { t.dispose(); } catch {}
    }
    scope.textures = [];
  }

  private schedule(delaySec: number, run: () => void) {
    if (delaySec <= 0) { run(); return; }
    this.scheduled.push({ remaining: delaySec, run });
  }

  handleEvent(ev: CombatEvent) {
    if (this.disposed) return;
    this.stats.eventsReceived++;

    switch (ev.type) {
      case 'boss_telegraph':
        this.stats.bossTelegraphs++;
        this.spawnTelegraph(ev, '#ff2442', true, ev.sourceId);
        break;
      case 'cast':
        this.stats.castVisuals++;
        if (ev.delivery === 'self' || ev.element === 'shield') {
          this.stats.shieldBursts++;
          this.spawnShieldBurst(ev.fromX, ev.fromZ, ev.element === 'shield' ? ev.element : 'shield', ev.radius || 1.5);
        } else {
          this.spawnCastCircle(ev);
          if (ev.delivery === 'aoe') {
            this.stats.aoeTelegraphs++;
            this.spawnTelegraph(ev, PALETTES[ev.element]?.glow || '#ff7b1c', false, undefined, ev.impactDelayMs / 1000);
          } else if (ev.delivery === 'projectile') {
            this.stats.projectileVisuals++;
            const lead = Math.max(0, ev.leadMs ?? 0) / 1000;
            const delay = Math.min(lead, Math.max(0, ev.impactDelayMs / 1000 - 0.15));
            const travel = Math.max(0.16, ev.impactDelayMs / 1000 - delay);
            this.spawnProjectile({
              element: ev.element, sourceId: ev.sourceId,
              fromX: ev.fromX, fromZ: ev.fromZ, toX: ev.toX, toZ: ev.toZ,
              delaySec: delay, travelSec: travel,
              arcHeight: ev.element === 'lightning' ? 0.25 : 1.1,
              scale: 1.15, arrivalBurst: false,
            });
          } else if (ev.delivery === 'melee') {
            this.spawnSlashArc(ev.fromX, ev.fromZ, ev.toX, ev.toZ, ev.element, ev.radius, ev.impactDelayMs / 1000);
            this.schedule(ev.impactDelayMs / 1000, () => {
              this.spawnGroundRing(ev.toX, ev.toZ, ev.radius, ev.element, 0.45);
            });
          }
        }
        break;
      case 'basic_attack': {
        const travel = Math.max(0.08, ev.impactDelayMs / 1000);
        if (ev.delivery === 'projectile') {
          this.stats.projectileVisuals++;
          this.spawnProjectile({
            element: ev.element, sourceId: ev.sourceId,
            fromX: ev.fromX, fromZ: ev.fromZ, toX: ev.toX, toZ: ev.toZ,
            delaySec: 0.08, travelSec: travel,
            arcHeight: ev.element === 'lightning' ? 0.2 : 0.65,
            scale: ev.element === 'physical' ? 0.75 : 0.95, arrivalBurst: true,
          });
        } else {
          this.spawnSlashArc(ev.fromX, ev.fromZ, ev.toX, ev.toZ, ev.element, Math.max(1.3, ev.radius), 0.28);
          this.schedule(travel, () => {
            this.spawnSparks(ev.toX, 1.1, ev.toZ, ev.element, Math.round(10 * this.particleFactor) || 4, 4.2, 0.85);
          });
        }
        this.schedule(travel, () => {
          this.spawnHitPopups(ev.hits, ev.sourceKind === 'monster');
        });
        break;
      }
      case 'impact':
        this.stats.impacts++;
        this.spawnImpact(ev);
        this.spawnHitPopups(ev.hits, ev.sourceKind === 'monster');
        break;
      case 'monster_attack': {
        this.stats.monsterAttacks++;
        if (ev.training) {
          this.stats.trainingSwings++;
          this.spawnTrainingSwing(ev);
        } else if (ev.delivery === 'projectile') {
          this.stats.projectileVisuals++;
          this.spawnProjectile({
            element: ev.element, sourceId: ev.sourceId,
            fromX: ev.fromX, fromZ: ev.fromZ, toX: ev.toX, toZ: ev.toZ,
            delaySec: 0.14, travelSec: Math.max(0.14, ev.impactDelayMs / 1000 - 0.14),
            arcHeight: 0.5, scale: 0.95, arrivalBurst: false,
          });
        } else {
          this.spawnSlashArc(ev.fromX, ev.fromZ, ev.toX, ev.toZ, ev.element, Math.max(1.4, ev.radius), Math.max(0.2, ev.impactDelayMs / 1000));
        }
        break;
      }
      case 'respawn':
        this.stats.respawnEffects++;
        this.spawnRespawnPillar(ev.toX, ev.toZ, ev.element === 'dark' ? 'lightning' : 'shield');
        break;
      default:
        break;
    }
  }

  private spawnCastCircle(ev: CombatEvent) {
    const scope = newScope();
    const pal = PALETTES[ev.element] || PALETTES.physical;
    const mat = this.mat(scope, 'castCircleMat', pal.mid, 0.9, true);
    const ring = MeshBuilder.CreateTorus('castCircleRing', { diameter: 2.7, thickness: 0.1, tessellation: this.lod.castRingTess }, this.scene);
    ring.position.set(ev.fromX, 0.09, ev.fromZ);
    this.trackMesh(scope, ring, mat);
    const inner = MeshBuilder.CreateTorus('castCircleInner', { diameter: 1.8, thickness: 0.07, tessellation: this.lod.castInnerTess }, this.scene);
    inner.position.set(ev.fromX, 0.1, ev.fromZ);
    this.trackMesh(scope, inner, mat);

    const spokes = Math.max(3, Math.round(6 * this.particleFactor));
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2;
      const box = MeshBuilder.CreateBox('castRune', { width: 0.09, height: 0.03, depth: 0.42 }, this.scene);
      box.position.set(ev.fromX + Math.cos(a) * 1.12, 0.1, ev.fromZ + Math.sin(a) * 1.12);
      box.rotation.y = -a;
      this.trackMesh(scope, box, mat);
    }

    const duration = Math.max(0.5, (ev.impactDelayMs + 120) / 1000);
    this.register({
      kind: 'cast_circle',
      age: 0,
      duration,
      scope,
      tick: (age, _dt, t) => {
        inner.rotation.y = age * 4.5;
        const pulse = 1 + Math.sin(age * 16) * 0.08;
        ring.scaling.setAll(pulse * Math.min(1, 0.4 + t * 3));
        const fade = t > 0.72 ? Math.max(0, 1 - (t - 0.72) / 0.28) : 1;
        mat.alpha = 0.9 * fade;
        return true;
      },
    });
  }

  private spawnTelegraph(ev: CombatEvent, hex: string, isBoss: boolean, sourceId?: string, customDurationSec?: number) {
    const scope = newScope();
    const r = Math.max(1.2, ev.radius || 4);
    const duration = customDurationSec ?? Math.max(0.3, ev.impactDelayMs / 1000);
    const fillMat = this.mat(scope, 'teleFillMat', hex, 0.18, false);
    fillMat.alphaMode = Engine.ALPHA_COMBINE;
    const lineMat = this.mat(scope, 'teleLineMat', isBoss ? '#ff4d6d' : hex, 0.85, true);

    const disc = MeshBuilder.CreateDisc('teleDisc', { radius: r, tessellation: this.lod.teleDiscTess }, this.scene);
    disc.rotation.x = Math.PI / 2;
    disc.position.set(ev.toX, 0.07, ev.toZ);
    this.trackMesh(scope, disc, fillMat);

    const outer = MeshBuilder.CreateTorus('teleOuter', { diameter: r * 2, thickness: isBoss ? 0.2 : 0.14, tessellation: this.lod.teleOuterTess }, this.scene);
    outer.position.set(ev.toX, 0.1, ev.toZ);
    this.trackMesh(scope, outer, lineMat);

    const inner = MeshBuilder.CreateTorus('teleInner', { diameter: r * 1.45, thickness: 0.09, tessellation: this.lod.teleInnerTess }, this.scene);
    inner.position.set(ev.toX, 0.11, ev.toZ);
    this.trackMesh(scope, inner, lineMat);

    const spokes = isBoss ? 10 : 6;
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2;
      const rune = MeshBuilder.CreateBox('teleRune', { width: 0.14, height: 0.04, depth: r * 0.38 }, this.scene);
      rune.position.set(ev.toX + Math.cos(a) * r * 0.78, 0.11, ev.toZ + Math.sin(a) * r * 0.78);
      rune.rotation.y = Math.PI / 2 - a;
      this.trackMesh(scope, rune, lineMat);
    }

    const light = this.addLight(scope, ev.toX, 2.4, ev.toZ, isBoss ? '#ff2a4d' : hex, isBoss ? 2.5 : 1.8, r * 3.2);

    this.register({
      kind: isBoss ? 'boss_telegraph' : 'aoe_telegraph',
      age: 0,
      duration: duration + 0.12,
      scope,
      tick: (age, _dt, t) => {
        if (isBoss && sourceId && this.context.isEntityAlive && !this.context.isEntityAlive(sourceId) && age > 0.25) {
          return false;
        }
        const progress = Math.min(1, age / Math.max(0.1, duration));
        const pulse = 0.55 + 0.45 * Math.sin(age * (isBoss ? 22 : 14));
        fillMat.alpha = isBoss
          ? Math.min(0.5, 0.14 + progress * 0.3 + pulse * 0.07)
          : Math.min(0.42, 0.1 + progress * 0.24 + pulse * 0.06);
        lineMat.alpha = 0.65 + pulse * 0.3;
        inner.rotation.y = age * (isBoss ? 1.4 : 0.8);
        if (t > 0.85) {
          const fade = Math.max(0, 1 - (t - 0.85) / 0.15);
          lineMat.alpha *= fade;
          fillMat.alpha *= fade;
        }
        if (light) light.intensity = (isBoss ? 2.2 : 1.5) + pulse * 1.6;
        return true;
      },
    });
  }

  private spawnProjectile(opts: {
    element: CombatElement;
    sourceId?: string;
    fromX: number; fromZ: number;
    toX: number; toZ: number;
    delaySec: number;
    travelSec: number;
    arcHeight: number;
    scale: number;
    arrivalBurst: boolean;
  }) {
    const pal = PALETTES[opts.element] || PALETTES.physical;
    const scope = newScope();
    const root = new TransformNode('projRoot', this.scene);
    const coreMat = this.mat(scope, 'projCoreMat', pal.core, 1, true);
    const midMat = this.mat(scope, 'projMidMat', pal.mid, 0.85, true);

    if (opts.element === 'lightning') {
      for (let i = 0; i < 5; i++) {
        const seg = MeshBuilder.CreateBox('boltSeg', { width: 0.11 * opts.scale, height: 0.11 * opts.scale, depth: 0.62 * opts.scale }, this.scene);
        seg.position.set((i % 2 === 0 ? 1 : -1) * 0.14 * opts.scale, (i % 2) * 0.1, (i - 2) * 0.32 * opts.scale);
        seg.rotation.y = (i % 2 === 0 ? 0.35 : -0.35);
        seg.parent = root;
        this.trackMesh(scope, seg, i % 2 === 0 ? coreMat : midMat);
      }
    } else if (opts.element === 'physical') {
      const shaft = MeshBuilder.CreateCylinder('arrowShaft', { height: 1.1 * opts.scale, diameter: 0.08 * opts.scale, tessellation: 8 }, this.scene);
      shaft.rotation.x = Math.PI / 2;
      shaft.parent = root;
      this.trackMesh(scope, shaft, midMat);
      const head = MeshBuilder.CreateCylinder('arrowHead', { height: 0.28 * opts.scale, diameterTop: 0, diameterBottom: 0.2 * opts.scale, tessellation: 6 }, this.scene);
      head.rotation.x = Math.PI / 2;
      head.position.z = 0.62 * opts.scale;
      head.parent = root;
      this.trackMesh(scope, head, coreMat);
    } else {
      const orb = MeshBuilder.CreateSphere('projOrb', { diameter: 0.72 * opts.scale, segments: this.lod.sphereSeg }, this.scene);
      orb.parent = root;
      this.trackMesh(scope, orb, coreMat);
      const halo = MeshBuilder.CreateSphere('projHalo', { diameter: 1.15 * opts.scale, segments: this.lod.sphereSeg }, this.scene);
      halo.parent = root;
      this.trackMesh(scope, halo, midMat);
    }

    const trailMeshes: Mesh[] = [];
    const trailCount = Math.max(3, Math.round(8 * this.particleFactor));
    for (let i = 0; i < trailCount; i++) {
      const f = 1 - i / (trailCount + 1);
      const tm = this.mat(scope, 'trailMat' + i, pal.glow, 0.65 * f, true);
      const s = MeshBuilder.CreateSphere('trail' + i, { diameter: 0.5 * opts.scale * f, segments: this.lod.sparkSeg }, this.scene);
      this.trackMesh(scope, s, tm);
      trailMeshes.push(s);
    }

    const light = this.addLight(scope, opts.fromX, 1.4, opts.fromZ, pal.light, 3.2, 9);
    root.setEnabled(false);
    for (const t of trailMeshes) t.setEnabled(false);

    const totalDuration = opts.delaySec + opts.travelSec;
    const posAt = (u: number): Vector3 => {
      const live = opts.sourceId ? this.context.getEntityPos(opts.sourceId) : null;
      const sx = live ? live.x : opts.fromX;
      const sz = live ? live.z : opts.fromZ;
      const k = Math.max(0, Math.min(1, u));
      return new Vector3(
        sx + (opts.toX - sx) * k,
        1.2 + Math.sin(k * Math.PI) * opts.arcHeight,
        sz + (opts.toZ - sz) * k,
      );
    };

    let burstDone = false;
    this.register({
      kind: 'projectile',
      age: 0,
      duration: totalDuration + 0.08,
      scope,
      tick: (age) => {
        if (age < opts.delaySec) return true;
        root.setEnabled(true);
        for (const t of trailMeshes) t.setEnabled(true);
        const u = Math.min(1, (age - opts.delaySec) / opts.travelSec);
        const p = posAt(u);
        const ahead = posAt(Math.min(1, u + 0.03));
        root.position.copyFrom(p);
        if (ahead.subtract(p).lengthSquared() > 1e-6) root.lookAt(ahead);
        root.rotation.z = age * 9;
        trailMeshes.forEach((tm, i) => {
          const tp = posAt(Math.max(0, u - (i + 1) * 0.05));
          tm.position.copyFrom(tp);
        });
        if (light) {
          light.position.set(p.x, p.y + 0.4, p.z);
          light.intensity = 2.6 + Math.sin(age * 40) * 0.6;
        }
        if (u >= 1 && !burstDone) {
          burstDone = true;
          if (opts.arrivalBurst) this.spawnSparks(p.x, 1.1, p.z, opts.element, Math.max(4, Math.round(8 * this.particleFactor)), 3.6, 0.8);
        }
        return true;
      },
    });
  }

  private createSlashRibbon(name: string, radius: number, thickness: number, span: number): Mesh {
    const inner: Vector3[] = [];
    const outer: Vector3[] = [];
    const steps = 18;
    for (let i = 0; i <= steps; i++) {
      const a = -span / 2 + (i / steps) * span;
      const taper = Math.sin((i / steps) * Math.PI) * 0.75 + 0.25;
      inner.push(new Vector3(Math.cos(a) * (radius - thickness * taper), Math.sin(a) * (radius - thickness * taper), 0));
      outer.push(new Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0));
    }
    const mesh = MeshBuilder.CreateRibbon(name, { pathArray: [inner, outer], closeArray: false, closePath: false, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    return mesh;
  }

  private spawnSlashArc(fromX: number, fromZ: number, toX: number, toZ: number, element: CombatElement, radius: number, durationSec: number) {
    this.stats.slashArcs++;
    const pal = PALETTES[element] || PALETTES.physical;
    const scope = newScope();
    const dx = toX - fromX;
    const dz = toZ - fromZ;
    const angle = Math.atan2(dx, dz);
    const dist = Math.max(0.9, Math.min(Math.hypot(dx, dz), radius * 0.85));

    const cx = fromX + Math.sin(angle) * dist;
    const cz = fromZ + Math.cos(angle) * dist;
    const mat = this.mat(scope, 'slashMat', pal.mid, 0.95, true);
    const coreMat = this.mat(scope, 'slashCoreMat', pal.core, 1, true);

    const holder = new TransformNode('slashHolder', this.scene);
    holder.position.set(cx, 1.25, cz);
    holder.rotation.y = angle + Math.PI / 2;

    const ribbon = this.createSlashRibbon('slashArc', Math.max(1.3, radius * 0.85), 0.55, 2.3);
    ribbon.parent = holder;
    ribbon.rotation.z = 0.55;
    ribbon.rotation.y = -0.35;
    this.trackMesh(scope, ribbon, mat);

    const coreRibbon = this.createSlashRibbon('slashCore', Math.max(1.3, radius * 0.85), 0.22, 2.1);
    coreRibbon.parent = ribbon;
    this.trackMesh(scope, coreRibbon, coreMat);

    const dur = Math.max(0.18, durationSec);
    this.register({
      kind: 'slash',
      age: 0,
      duration: dur + 0.08,
      scope,
      tick: (age, _dt, t) => {
        const k = Math.min(1, t);
        holder.rotation.z = -0.6 + k * 1.5;
        ribbon.scaling.setAll(0.65 + k * 0.6);
        mat.alpha = Math.max(0, 0.95 * (1 - k));
        coreMat.alpha = Math.max(0, 1 - k * 1.2);
        return true;
      },
    });
  }

  private spawnTrainingSwing(ev: CombatEvent) {
    const scope = newScope();
    const mat = this.mat(scope, 'trainMat', '#7fe8ff', 0.85, true);
    const pal = PALETTES[ev.element] || PALETTES.ice;
    const accent = this.mat(scope, 'trainAccent', pal.mid, 0.7, true);

    const ring = MeshBuilder.CreateTorus('trainRing', { diameter: Math.max(2, ev.radius * 2.2), thickness: 0.08, tessellation: 32 }, this.scene);
    ring.position.set(ev.toX, 0.12, ev.toZ);
    this.trackMesh(scope, ring, mat);

    const slash = this.createSlashRibbon('trainSlash', Math.max(1.2, ev.radius), 0.32, 1.9);
    slash.position.set(ev.toX, 1.15, ev.toZ);
    slash.rotation.y = Math.atan2(ev.fromX - ev.toX, ev.fromZ - ev.toZ) + Math.PI / 2;
    slash.rotation.z = 0.5;
    this.trackMesh(scope, slash, accent);

    const dur = Math.max(0.35, ev.impactDelayMs / 1000 + 0.2);
    this.register({
      kind: 'training_swing',
      age: 0,
      duration: dur,
      scope,
      tick: (_age, _dt, t) => {
        ring.scaling.setAll(0.7 + t * 0.7);
        mat.alpha = 0.85 * (1 - t);
        accent.alpha = 0.75 * (1 - t);
        return true;
      },
    });
  }

  private spawnImpact(ev: CombatEvent) {
    const x = ev.toX, z = ev.toZ;
    const r = Math.max(1.2, ev.radius || 2);
    const isBossBlast = ev.name === 'Cataclismo del Umbral';
    const fromMonsterBasic = ev.sourceKind === 'monster' && ev.delivery !== 'aoe' && ev.radius <= 2.2;
    const effectiveR = isBossBlast ? r : fromMonsterBasic ? Math.min(r, 2.4) : r;

    this.spawnGroundRing(x, z, effectiveR, ev.element, isBossBlast ? 1.1 : 0.65);
    this.spawnSparks(x, 1.0, z, ev.element, Math.round((isBossBlast ? 34 : 18) * this.particleFactor), isBossBlast ? 10 : 6.5, isBossBlast ? 1.4 : 0.9);

    if (ev.element === 'lightning') {
      this.spawnLightningBolts(x, z, effectiveR, isBossBlast);
    } else {
      this.spawnBlastCore(x, z, effectiveR, ev.element, isBossBlast);
    }

    if (ev.hits.some(h => h.shielded)) {
      for (const h of ev.hits.filter(h => h.shielded).slice(0, 4)) {
        this.spawnShieldHitFlash(h.x, h.z);
      }
    }
  }

  private spawnGroundRing(x: number, z: number, radius: number, element: CombatElement, duration: number) {
    const pal = PALETTES[element] || PALETTES.physical;
    const scope = newScope();
    const mat = this.mat(scope, 'ringMat', pal.mid, 0.9, true);
    const ring = MeshBuilder.CreateTorus('shockRing', { diameter: 2, thickness: 0.11, tessellation: this.lod.ringTess }, this.scene);
    ring.position.set(x, 0.12, z);
    this.trackMesh(scope, ring, mat);
    const ring2 = MeshBuilder.CreateTorus('shockRing2', { diameter: 1.4, thickness: 0.07, tessellation: this.lod.ring2Tess }, this.scene);
    ring2.position.set(x, 0.14, z);
    this.trackMesh(scope, ring2, mat);

    this.register({
      kind: 'shock_ring',
      age: 0,
      duration,
      scope,
      tick: (_age, _dt, t) => {
        const s = 0.25 + Math.min(1, t * 1.4) * radius * 2 * 0.92;
        ring.scaling.setAll(s);
        ring2.scaling.setAll(s * (0.55 + t * 0.4));
        ring.scaling.y = Math.max(0.4, 1 - t);
        mat.alpha = Math.max(0, 0.92 * (1 - t));
        return true;
      },
    });
  }

  private spawnSparks(x: number, y: number, z: number, element: CombatElement, count: number, speed: number, duration: number) {
    if (count <= 0) return;
    const pal = PALETTES[element] || PALETTES.physical;
    const scope = newScope();
    const mat = this.mat(scope, 'sparkMat', pal.core, 1, true);
    const parts: { mesh: Mesh; vx: number; vy: number; vz: number }[] = [];
    const n = Math.min(count, this.lod.maxSparks);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.4 + Math.random() * 0.7);
      const m = MeshBuilder.CreateSphere('spark', { diameter: 0.22 + Math.random() * 0.16, segments: this.lod.sparkSeg }, this.scene);
      m.position.set(x, y, z);
      this.trackMesh(scope, m, mat);
      parts.push({ mesh: m, vx: Math.cos(a) * sp, vy: 2.5 + Math.random() * sp * 0.8, vz: Math.sin(a) * sp });
    }
    this.register({
      kind: 'sparks',
      age: 0,
      duration,
      scope,
      tick: (_age, dt, t) => {
        mat.alpha = Math.max(0, 1 - t);
        for (const p of parts) {
          p.vy -= 12 * dt;
          p.mesh.position.x += p.vx * dt;
          p.mesh.position.z += p.vz * dt;
          p.mesh.position.y = Math.max(0.08, p.mesh.position.y + p.vy * dt);
          p.mesh.scaling.setAll(Math.max(0.15, 1 - t * 0.8));
        }
        return true;
      },
    });
  }

  private spawnBlastCore(x: number, z: number, radius: number, element: CombatElement, big: boolean) {
    const pal = PALETTES[element] || PALETTES.physical;
    const scope = newScope();
    const coreMat = this.mat(scope, 'blastCoreMat', pal.core, 0.95, true);
    const glowMat = this.mat(scope, 'blastGlowMat', pal.mid, 0.7, true);
    const core = MeshBuilder.CreateSphere('blastCore', { diameter: 2, segments: this.lod.blastSeg }, this.scene);
    core.position.set(x, big ? 2.2 : 1.1, z);
    this.trackMesh(scope, core, coreMat);
    const glow = MeshBuilder.CreateSphere('blastGlow', { diameter: 3, segments: this.lod.blastSeg }, this.scene);
    glow.position.set(x, big ? 2.2 : 1.1, z);
    this.trackMesh(scope, glow, glowMat);

    const light = this.addLight(scope, x, 2.2, z, pal.light, big ? 8 : 5, big ? 24 : 14);
    const duration = big ? 1.15 : 0.62;
    this.register({
      kind: 'blast_core',
      age: 0,
      duration,
      scope,
      tick: (age, _dt, t) => {
        const expand = 0.4 + Math.min(1, t * 2.4) * radius;
        core.scaling.setAll(expand);
        glow.scaling.setAll(expand * (1.25 + t * 0.5));
        if (element === 'poison') core.position.y = 0.8 + age * 1.8;
        coreMat.alpha = Math.max(0, 0.95 * (1 - t * 1.15));
        glowMat.alpha = Math.max(0, 0.65 * (1 - t));
        if (light) light.intensity = (big ? 8 : 5) * Math.max(0, 1 - t);
        return true;
      },
    });

    if (big) {
      const pScope = newScope();
      const beamMat = this.mat(pScope, 'pillarMat', pal.mid, 0.65, true);
      const beam = MeshBuilder.CreateCylinder('darkPillar', { height: 16, diameter: radius * 1.3, tessellation: this.quality === "low" ? 12 : 24 }, this.scene);
      beam.position.set(x, 8, z);
      this.trackMesh(pScope, beam, beamMat);
      this.register({
        kind: 'boss_pillar',
        age: 0,
        duration: 1.4,
        scope: pScope,
        tick: (_age, _dt, t) => {
          beamMat.alpha = 0.65 * Math.max(0, 1 - t);
          beam.scaling.x = beam.scaling.z = 1 + t * 0.6;
          return true;
        },
      });
    }
  }

  private spawnLightningBolts(x: number, z: number, radius: number, big: boolean) {
    const scope = newScope();
    const pal = PALETTES.lightning;
    const mat = this.mat(scope, 'lboltMat', pal.mid, 1, true);
    const coreMat = this.mat(scope, 'lboltCoreMat', pal.core, 1, true);
    const count = Math.max(3, Math.round((big ? 8 : 5) * this.particleFactor));
    const meshes: Mesh[] = [];

    for (let b = 0; b < count; b++) {
      const targetAngle = (b / count) * Math.PI * 2 + Math.random() * 0.5;
      const endR = b === 0 ? 0 : radius * (0.45 + Math.random() * 0.6);
      const end = new Vector3(x + Math.cos(targetAngle) * endR, 0.12, z + Math.sin(targetAngle) * endR);
      const skyStart = new Vector3(x + (Math.random() - 0.5) * 1.5, 9 + Math.random() * 3, z + (Math.random() - 0.5) * 1.5);
      const segments = 5;
      let prev = skyStart;
      for (let s = 1; s <= segments; s++) {
        const f = s / segments;
        const next = new Vector3(
          skyStart.x + (end.x - skyStart.x) * f + (s < segments ? (Math.random() - 0.5) * 1.2 : 0),
          skyStart.y + (end.y - skyStart.y) * f,
          skyStart.z + (end.z - skyStart.z) * f + (s < segments ? (Math.random() - 0.5) * 1.2 : 0),
        );
        const m = this.makeBeamBetween('lseg', prev, next, big ? 0.16 : 0.11, scope);
        this.trackMesh(scope, m, b % 2 === 0 ? coreMat : mat);
        meshes.push(m);
        prev = next;
      }
    }
    const light = this.addLight(scope, x, 3.5, z, pal.light, big ? 10 : 6, radius * 5);
    this.register({
      kind: 'lightning',
      age: 0,
      duration: big ? 0.85 : 0.58,
      scope,
      tick: (age, _dt, t) => {
        const flicker = (Math.sin(age * 95) > 0 ? 1 : 0.45) * (1 - t);
        mat.alpha = flicker;
        coreMat.alpha = flicker;
        for (const m of meshes) m.setEnabled(t < 0.7 || Math.sin(age * 80) > 0);
        if (light) light.intensity = (big ? 10 : 6) * flicker;
        return true;
      },
    });
  }

  private makeBeamBetween(name: string, a: Vector3, b: Vector3, width: number, scope: Scope): Mesh {
    const len = Vector3.Distance(a, b);
    const mid = a.add(b).scale(0.5);
    const m = MeshBuilder.CreateBox(name, { width, height: width, depth: Math.max(0.05, len) }, this.scene);
    m.position.copyFrom(mid);
    m.lookAt(b);
    void scope;
    return m;
  }

  private spawnShieldBurst(x: number, z: number, element: CombatElement, radius: number) {
    const pal = PALETTES[element] || PALETTES.shield;
    const scope = newScope();
    const mat = this.mat(scope, 'sbDomeMat', pal.mid, 0.42, true);
    const dome = MeshBuilder.CreateSphere('sbDome', { diameter: 2.5, segments: this.lod.shieldSeg }, this.scene);
    dome.position.set(x, 1.05, z);
    this.trackMesh(scope, dome, mat);
    const ringMat = this.mat(scope, 'sbRingMat', pal.core, 0.9, true);
    const ring = MeshBuilder.CreateTorus('sbRing', { diameter: 3.2, thickness: 0.09, tessellation: this.lod.ringTessShield }, this.scene);
    ring.position.set(x, 0.15, z);
    this.trackMesh(scope, ring, ringMat);
    this.addLight(scope, x, 2.2, z, pal.light, 3.5, 10);

    this.register({
      kind: 'shield_burst',
      age: 0,
      duration: 0.85,
      scope,
      tick: (_age, _dt, t) => {
        dome.scaling.setAll(0.65 + Math.min(1, t * 2.2) * 0.45);
        ring.scaling.setAll(0.6 + t * 1.5);
        mat.alpha = 0.45 * (1 - t);
        ringMat.alpha = 0.9 * (1 - t);
        return true;
      },
    });
  }

  private spawnShieldHitFlash(x: number, z: number) {
    const scope = newScope();
    const mat = this.mat(scope, 'shFlashMat', '#7ef9ff', 0.55, true);
    const dome = MeshBuilder.CreateSphere('shFlash', { diameter: 2.2, segments: this.lod.shieldHitSeg }, this.scene);
    dome.position.set(x, 1.05, z);
    this.trackMesh(scope, dome, mat);
    this.register({
      kind: 'shield_flash',
      age: 0,
      duration: 0.4,
      scope,
      tick: (_age, _dt, t) => {
        mat.alpha = 0.55 * (1 - t);
        dome.scaling.setAll(0.9 + t * 0.35);
        return true;
      },
    });
  }

  syncShields(players: Iterable<{ id: string; shieldRatio: number; x: number; z: number; dead: boolean }>) {
    if (this.disposed) return;
    const active = new Set<string>();
    for (const p of players) {
      if (p.shieldRatio > 0.001 && !p.dead) {
        active.add(p.id);
        let bubble = this.shields.get(p.id);
        if (!bubble) bubble = this.createShieldBubble(p.id);
        bubble.root.position.set(p.x, 0, p.z);
        bubble.dome.scaling.setAll(1 + (1 - p.shieldRatio) * 0.12);
      }
    }
    for (const [id, bubble] of this.shields) {
      if (!active.has(id)) {
        this.cleanupScope(bubble.scope);
        bubble.root.dispose(true, false);
        this.shields.delete(id);
      }
    }
  }

  private createShieldBubble(playerId: string): ShieldBubble {
    const scope = newScope();
    const pal = PALETTES.shield;
    const root = new TransformNode('shieldBubble_' + playerId, this.scene);
    const domeMat = this.mat(scope, 'bubbleDomeMat', pal.mid, 0.24, true);
    const dome = MeshBuilder.CreateSphere('bubbleDome', { diameter: 2.55, segments: this.lod.domeSeg }, this.scene);
    dome.parent = root;
    dome.position.y = 1.1;
    dome.scaling.y = 1.15;
    this.trackMesh(scope, dome, domeMat);

    const ringMat = this.mat(scope, 'bubbleRingMat', pal.core, 0.6, true);
    const ringA = MeshBuilder.CreateTorus('bubbleRingA', { diameter: 2.6, thickness: 0.05, tessellation: this.lod.castInnerTess }, this.scene);
    ringA.parent = root;
    ringA.position.y = 1.1;
    ringA.rotation.x = 1.1;
    this.trackMesh(scope, ringA, ringMat);

    const ringB = MeshBuilder.CreateTorus('bubbleRingB', { diameter: 2.65, thickness: 0.04, tessellation: this.lod.castInnerTess }, this.scene);
    ringB.parent = root;
    ringB.position.y = 1.1;
    ringB.rotation.z = 1.2;
    this.trackMesh(scope, ringB, ringMat);

    const b: ShieldBubble = { scope, root, dome, ringA, ringB };
    this.shields.set(playerId, b);
    return b;
  }

  private spawnRespawnPillar(x: number, z: number, element: CombatElement) {
    const pal = PALETTES[element] || PALETTES.shield;
    const scope = newScope();
    const mat = this.mat(scope, 'respMat', pal.core, 0.5, true);
    const cyl = MeshBuilder.CreateCylinder('respCyl', { height: 4.5, diameter: 1.6, tessellation: this.lod.respTess }, this.scene);
    cyl.position.set(x, 2.25, z);
    this.trackMesh(scope, cyl, mat);
    const ring = MeshBuilder.CreateTorus('respRing', { diameter: 2.6, thickness: 0.12, tessellation: this.lod.castInnerTess }, this.scene);
    ring.position.set(x, 0.15, z);
    this.trackMesh(scope, ring, mat);
    this.register({
      kind: 'respawn',
      age: 0,
      duration: 0.95,
      scope,
      tick: (_age, dt, t) => {
        mat.alpha = 0.5 * (1 - t);
        ring.position.y = 0.15 + t * 3.2;
        cyl.scaling.x = cyl.scaling.z = 1 - t * 0.6;
        void dt;
        return true;
      },
    });
  }

  private spawnHitPopups(hits: CombatHit[], fromMonster: boolean) {
    for (const h of hits) {
      const scope = newScope();
      const tex = new DynamicTexture('dmgTex', { width: 320, height: 112 }, this.scene, true);
      tex.hasAlpha = true;
      scope.textures.push(tex);
      const ctx = tex.getContext() as CanvasRenderingContext2D;
      ctx.clearRect(0, 0, 320, 112);
      ctx.textAlign = 'center';
      const isCrit = h.crit;
      const label = isCrit ? `¡${h.damage}!` : h.shielded ? `${h.damage} ⛨` : `${h.damage}`;
      ctx.font = isCrit ? 'bold 58px Georgia, serif' : h.shielded ? 'bold 48px sans-serif' : 'bold 48px sans-serif';
      ctx.lineWidth = isCrit ? 9 : 7;
      ctx.strokeStyle = 'rgba(0,0,0,0.92)';
      ctx.strokeText(label, 160, 76);
      ctx.fillStyle = h.shielded
        ? '#7ef9ff'
        : isCrit
          ? '#ffd84a'
          : fromMonster
            ? '#ff6b6b'
            : h.killed ? '#ffb36b' : '#ffffff';
      ctx.fillText(label, 160, 76);
      tex.update();

      const plane = MeshBuilder.CreatePlane('dmgPlane', { width: isCrit ? 3.2 : 2.3, height: isCrit ? 1.12 : 0.8 }, this.scene);
      plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
      const startY = h.targetKind === 'player' ? 2.2 : 1.9;
      plane.position.set(h.x + (Math.random() - 0.5) * 0.8, startY, h.z + (Math.random() - 0.5) * 0.4);
      const m = new StandardMaterial('dmgMat', this.scene);
      m.diffuseTexture = tex;
      m.opacityTexture = tex;
      m.emissiveColor = Color3.White();
      m.disableLighting = true;
      m.backFaceCulling = false;
      m.alpha = 1;
      scope.materials.push(m);
      this.trackMesh(scope, plane, m);
      this.stats.damagePopups++;

      this.register({
        kind: 'popup',
        age: 0,
        duration: isCrit ? 1.45 : 1.15,
        scope,
        tick: (age, _dt, t) => {
          plane.position.y = startY + (1 - Math.exp(-3.2 * age)) * 1.5;
          m.alpha = t > 0.6 ? Math.max(0, 1 - (t - 0.6) / 0.4) : 1;
          return true;
        },
      });
    }
  }

  update(dt: number) {
    if (this.disposed) return;
    const step = Math.min(1.5, Math.max(0, dt));

    for (let i = this.scheduled.length - 1; i >= 0; i--) {
      const s = this.scheduled[i];
      s.remaining -= step;
      if (s.remaining <= 0) {
        this.scheduled.splice(i, 1);
        try { s.run(); } catch (e) { console.error('[VFX] scheduled error', e); }
      }
    }

    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      if (fx.expiredOnce) {
        this.effects.splice(i, 1);
        this.cleanupScope(fx.scope);
        continue;
      }
      fx.age += step;
      const t = Math.min(1, fx.age / fx.duration);
      let keep = true;
      if (fx.tick) {
        const r = fx.tick(fx.age, step, t);
        keep = r !== false;
      }
      if (!keep) {
        this.effects.splice(i, 1);
        this.cleanupScope(fx.scope);
      } else if (fx.age >= fx.duration) {
        fx.expiredOnce = true;
      }
    }

    let phase = performance.now() * 0.002;
    for (const b of this.shields.values()) {
      phase += 0.3;
      b.ringA.rotation.y = phase * 1.4;
      b.ringB.rotation.z = phase * 1.1;
      const pulse = 0.2 + Math.sin(phase * 5) * 0.05;
      const dm = b.dome.material as StandardMaterial | null;
      if (dm) dm.alpha = pulse;
    }

    this.stats.peakLights = Math.max(this.stats.peakLights, this.scene.lights.length);
  }

  getDebugInfo() {
    return {
      quality: this.quality,
      activeEffects: this.effects.length,
      activeEffectKinds: this.effects.reduce<Record<string, number>>((acc, fx) => {
        acc[fx.kind] = (acc[fx.kind] || 0) + 1;
        return acc;
      }, {}),
      activeShieldBubbles: this.shields.size,
      scheduledCalls: this.scheduled.length,
      lightsInScene: this.scene.lights.length,
      stats: { ...this.stats },
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const fx of this.effects) this.cleanupScope(fx.scope);
    this.effects = [];
    this.scheduled = [];
    for (const b of this.shields.values()) {
      this.cleanupScope(b.scope);
      b.root.dispose(true, false);
    }
    this.shields.clear();
  }
}
