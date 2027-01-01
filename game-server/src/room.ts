import { randomUUID } from 'node:crypto';
import { Room, type Client } from '@colyseus/core';
import { gameConfig, getClass, getItem, getMap, getMonster } from '@aetheria/game-data';
import {
  EV, MSG,
  allocateStatSchema, attackSchema, castSkillSchema, chatSchema, enterPortalSchema,
  moveSchema, npcInteractSchema, pickupSchema, targetSchema, useItemSchema,
  computeDamage, computeDerivedStats, distance2D, expForLevel,
  findPath, isWalkable, moveWithCollisions, validateSpawn, clampPosition,
  type CombatEvent, type CombatHit, type SkillDelivery, type SkillElement,
  type GameConfig, type ItemDef, type MonsterDef, type Point2D,
} from '@aetheria/shared';
import type { CharacterSnapshot, Coordination, Repositories } from '@aetheria/database';
import { verifyToken } from './auth.js';
import { WorldState, PlayerState, MonsterState, DropState, PortalState, NpcState } from './state.js';
import type { CharacterWithItems, ItemInstance } from '@aetheria/database';

const CORPSE_DURATION_MS = 2400;

interface MonsterRuntime {
  state: MonsterState;
  def: MonsterDef;
  respawnAt: number;
  lastAttackAt: number;
  deadAt: number;
  removedFromState: boolean;
  nextBossAoeAt: number;
  bossWindupUntil: number;
  aggroTargetId: string;
  aggroUntil: number;
  swingToggle: boolean;
}

interface DropRuntime {
  state: DropState;
  expiresAt: number;
}

interface PlayerRuntime {
  client: Client;
  state: PlayerState;
  char: CharacterWithItems;
  destX: number | null;
  destZ: number | null;
  path: Point2D[];
  running: boolean;
  lastNpcInteractAt: number;
  lastAttackAt: number;
  skillCooldowns: Map<string, number>;
  respawnAt: number;
  lastSaveAt: number;
  saveChain: Promise<void>;
  lastChatAt: number;
  shieldUntil: number;
  shieldDurationMs: number;
  shieldMitigation: number;
  attackToggle: boolean;
  comboStep: number;
  lastComboAt: number;
}

interface PendingImpact {
  id: string;
  castId: string;
  executeAt: number;
  sourceKind: 'player' | 'monster';
  casterSessionId?: string;
  sourceMonsterId?: string;
  sourceId: string;
  sourceName: string;
  skillId?: string;
  name: string;
  element: SkillElement;
  anim: string;
  delivery: SkillDelivery;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  radius: number;
  range: number;
  impactDelayMs: number;
  damageMultiplier: number;
  training?: boolean;
}

export interface WorldRoomOptions {
  mapId: string;
  repos: Repositories;
  coordination: Coordination;
  nodeId: string;
  config?: GameConfig;
  secret: string;
  maxClients?: number;
}

export class WorldRoom extends Room<WorldState> {
  private map = getMap('lorencia');
  private config: GameConfig = gameConfig;
  private repos!: Repositories;
  private coordination!: Coordination;
  private nodeId = 'node-1';
  private secret = '';
  private players = new Map<string, PlayerRuntime>();
  private monsters = new Map<string, MonsterRuntime>();
  private drops = new Map<string, DropRuntime>();
  private pendingImpacts: PendingImpact[] = [];
  private npcTalkUntil = new Map<string, number>();
  private eventSeq = 0;
  private combatSeq = 0;
  private rng: () => number = Math.random;
  private lastInstanceHeartbeat = 0;
  private lastAutoSave = 0;
  maxClients = 100;

  onCreate(options: WorldRoomOptions) {
    this.config = options.config || gameConfig;
    this.repos = options.repos;
    this.coordination = options.coordination;
    this.nodeId = options.nodeId;
    this.secret = options.secret;
    this.maxClients = options.maxClients ?? 100;
    this.map = getMap(options.mapId);
    this.setState(new WorldState());
    this.state.mapId = this.map.id;
    this.state.mapName = this.map.name;

    for (const portal of this.map.portals) {
      const p = new PortalState();
      p.id = portal.id;
      p.name = portal.name;
      p.x = portal.x;
      p.z = portal.z;
      p.targetMap = portal.targetMap;
      this.state.portals.set(p.id, p);
    }

    for (const def of this.map.npcs) {
      const n = new NpcState();
      n.id = def.id;
      n.name = def.name;
      n.type = def.type;
      n.x = def.x;
      n.z = def.z;
      n.rotation = def.rotation;
      this.state.npcs.set(n.id, n);
    }

    for (const def of this.config.monsters.filter(m => m.mapId === this.map.id)) {
      for (const pos of def.spawn) {
        this.spawnMonster(def, pos.x, pos.z, false);
      }
    }

    for (const extra of this.map.extraSpawns) {
      const def = this.config.monsters.find(m => m.id === extra.defId) || getMonster(extra.defId);
      if (!def) continue;
      this.spawnMonster(def, extra.x, extra.z, extra.training);
    }

    this.onMessage(MSG.READY, client => {
      const rt = this.players.get(client.sessionId);
      if (rt) this.sendWelcome(rt);
    });

    this.onMessage(MSG.MOVE, (client, raw) => {
      const rt = this.players.get(client.sessionId);
      const parsed = moveSchema.safeParse(raw);
      if (!rt || rt.state.dead || !parsed.success) return;
      const target = validateSpawn(parsed.data.x, parsed.data.z, this.map);
      const path = findPath({ x: rt.state.x, z: rt.state.z }, target, this.map);
      if (path.length === 0) {
        rt.path = [];
        rt.destX = rt.destZ = null;
        rt.running = false;
        return;
      }
      rt.path = path;
      rt.running = parsed.data.run === true;
      const last = path[path.length - 1];
      rt.destX = last.x;
      rt.destZ = last.z;
    });

    this.onMessage(MSG.INTERACT_NPC, (client, raw) => {
      const rt = this.players.get(client.sessionId);
      const parsed = npcInteractSchema.safeParse(raw);
      if (!rt || rt.state.dead || !parsed.success) return;
      const now = Date.now();
      if (now - rt.lastNpcInteractAt < 350) return;
      const def = this.map.npcs.find(n => n.id === parsed.data.npcId);
      if (!def || distance2D(rt.state.x, rt.state.z, def.x, def.z) > 3.5) {
        rt.client.send(EV.SYSTEM, 'Acércate al NPC para interactuar.');
        return;
      }
      rt.lastNpcInteractAt = now;
      rt.state.rotation = Math.atan2(def.z - rt.state.z, def.x - rt.state.x);
      const npcState = this.state.npcs.get(def.id);
      if (npcState) {
        npcState.anim = 'talk';
        npcState.rotation = Math.atan2(rt.state.z - def.z, rt.state.x - def.x);
        this.npcTalkUntil.set(def.id, now + 3600);
      }
      rt.path = [];
      rt.destX = rt.destZ = null;
      rt.client.send(EV.NPC_DIALOG, {
        id: def.id, name: def.name, type: def.type, dialogue: def.dialogue,
      });
    });

    this.onMessage(MSG.TARGET, (client, raw) => {
      const rt = this.players.get(client.sessionId);
      const parsed = targetSchema.safeParse(raw);
      if (!rt || !parsed.success) return;
      const id = parsed.data.targetId;
      const m = id ? this.monsters.get(id) : undefined;
      rt.state.targetId = m && !m.state.dead ? id! : '';
    });

    this.onMessage(MSG.ATTACK, (client, raw) => {
      const rt = this.players.get(client.sessionId);
      const parsed = attackSchema.safeParse(raw);
      if (!rt || !parsed.success || rt.state.dead) return;
      const m = this.monsters.get(parsed.data.targetId);
      if (m && !m.state.dead) rt.state.targetId = m.state.id;
      this.performPlayerAttack(rt, parsed.data.targetId);
    });

    this.onMessage(MSG.CAST_SKILL, (client, raw) => {
      const rt = this.players.get(client.sessionId);
      const parsed = castSkillSchema.safeParse(raw);
      if (!rt || !parsed.success || rt.state.dead) return;
      this.performSkill(rt, parsed.data.skillId, parsed.data.targetId ?? null, parsed.data.targetX, parsed.data.targetZ);
    });

    this.onMessage(MSG.PICKUP, (client, raw) => {
      const rt = this.players.get(client.sessionId);
      const parsed = pickupSchema.safeParse(raw);
      if (!rt || !parsed.success || rt.state.dead) return;
      this.pickupDrop(rt, parsed.data.dropId);
    });

    this.onMessage(MSG.USE_ITEM, (client, raw) => {
      const rt = this.players.get(client.sessionId);
      const parsed = useItemSchema.safeParse(raw);
      if (!rt || !parsed.success || rt.state.dead) return;
      this.useItem(rt, parsed.data.itemId);
    });

    this.onMessage(MSG.ENTER_PORTAL, async (client, raw) => {
      const rt = this.players.get(client.sessionId);
      const parsed = enterPortalSchema.safeParse(raw);
      if (!rt || !parsed.success || rt.state.dead) return;
      await this.enterPortal(rt, parsed.data.portalId);
    });

    this.onMessage(MSG.ALLOCATE_STAT, (client, raw) => {
      const rt = this.players.get(client.sessionId);
      const parsed = allocateStatSchema.safeParse(raw);
      if (!rt || rt.state.dead || !parsed.success) return;
      if (rt.char.statPoints <= 0) return;
      const stat = parsed.data.stat;
      rt.char.attributes[stat]++;
      rt.char.statPoints--;
      this.refreshStats(rt);
      void this.saveRuntime(rt);
    });

    this.onMessage(MSG.CHAT, async (client, raw) => {
      const rt = this.players.get(client.sessionId);
      const parsed = chatSchema.safeParse(raw);
      if (!rt || !parsed.success) return;
      const now = Date.now();
      if (now - rt.lastChatAt < 700) return;
      rt.lastChatAt = now;
      this.broadcast(EV.CHAT, { name: rt.state.name, text: parsed.data.text.slice(0, 200) });
    });

    this.setSimulationInterval(dtMs => this.tick(Math.min(0.1, dtMs / 1000)), 50);
    this.repos.instances.upsert(this.roomId, this.map.id, this.nodeId, 0, this.maxClients);
  }

  private getClassDef(rt: PlayerRuntime) {
    return getClass(rt.char.class);
  }

  private getStats(rt: PlayerRuntime) {
    const equipped = rt.char.items.filter(i => i.equipped).map(i => getItem(i.itemId)).filter((i): i is ItemDef => !!i);
    return computeDerivedStats(this.getClassDef(rt), rt.char.attributes, rt.char.level, equipped);
  }

  private refreshStats(rt: PlayerRuntime) {
    const s = this.getStats(rt);
    rt.state.maxHp = s.maxHp;
    rt.state.maxMp = s.maxMp;
    rt.state.str = rt.char.attributes.str;
    rt.state.agi = rt.char.attributes.agi;
    rt.state.vit = rt.char.attributes.vit;
    rt.state.ene = rt.char.attributes.ene;
    rt.state.statPoints = rt.char.statPoints;
  }

  private isInSafeZone(x: number, z: number): boolean {
    if (this.map.safeRadius <= 0) return false;
    return distance2D(x, z, this.map.spawn.x, this.map.spawn.z) <= this.map.safeRadius;
  }

  async onJoin(client: Client, options: any) {
    let auth;
    try { auth = verifyToken(String(options?.token || ''), this.secret); }
    catch { throw new Error('Token inválido'); }
    const char = await this.repos.characters.getById(String(options?.characterId || ''));
    if (!char || char.accountId !== auth.sub) throw new Error('Personaje no encontrado');

    let existingPresence = await this.coordination.getPresence(char.id);
    const handoffStart = Date.now();
    while (existingPresence && existingPresence !== this.roomId && Date.now() - handoffStart < 1500) {
      await new Promise(r => setTimeout(r, 60));
      existingPresence = await this.coordination.getPresence(char.id);
    }
    if (existingPresence && existingPresence !== this.roomId) {
      throw new Error('Personaje ya conectado en otra instancia');
    }
    if (this.state.players.has(char.id)) throw new Error('Personaje ya conectado');
    console.log('[room] join', this.roomId, char.name, 'players:', this.state.players.size);

    const state = new PlayerState();
    state.id = char.id;
    state.name = char.name;
    state.classId = char.class;
    state.level = char.level;
    state.exp = char.exp;
    state.gold = char.gold;
    state.hp = Math.min(char.hp, computeDerivedStats(getClass(char.class), char.attributes, char.level).maxHp);
    state.mp = char.mp;
    let spawnPos: Point2D;
    if (char.mapId !== this.map.id) {
      spawnPos = validateSpawn(this.map.spawn.x, this.map.spawn.z, this.map);
    } else if (isWalkable(char.x, char.z, this.map)) {
      spawnPos = { x: char.x, z: char.z };
    } else if (isWalkable(char.safeX, char.safeZ, this.map)) {
      spawnPos = { x: char.safeX, z: char.safeZ };
    } else {
      spawnPos = validateSpawn(char.x, char.z, this.map);
    }
    state.x = spawnPos.x;
    state.z = spawnPos.z;
    this.refreshDerivedForState(state, char);

    const runtime: PlayerRuntime = {
      client, state, char,
      destX: null, destZ: null,
      path: [],
      running: false,
      lastNpcInteractAt: 0,
      lastAttackAt: 0,
      skillCooldowns: new Map(),
      respawnAt: 0,
      lastSaveAt: Date.now(),
      saveChain: Promise.resolve(),
      lastChatAt: 0,
      shieldUntil: 0,
      shieldDurationMs: 0,
      shieldMitigation: 0,
      attackToggle: false,
      comboStep: 0,
      lastComboAt: 0,
    };
    state.anim = 'idle';
    state.moving = false;
    state.dead = false;
    state.hp = Math.max(1, state.hp);
    this.players.set(client.sessionId, runtime);
    this.state.players.set(char.id, state);
    await this.coordination.setPresence(char.id, this.roomId, 120);

    this.repos.instances.upsert(this.roomId, this.map.id, this.nodeId, this.state.players.size, this.maxClients);
  }

  private sendWelcome(rt: PlayerRuntime) {
    rt.client.send(EV.WELCOME, {
      character: this.toSnapshot(rt),
      items: rt.char.items.map(i => ({ id: i.id, itemId: i.itemId, quantity: i.quantity, equipped: i.equipped })),
      map: { id: this.map.id, name: this.map.name, type: this.map.type },
      config: {
        classes: this.config.classes,
        items: this.config.items,
        expCurve: this.config.expCurve,
        maxLevel: this.config.maxLevel,
        statPointsPerLevel: this.config.statPointsPerLevel,
      },
      instanceId: this.roomId,
    });
  }

  private refreshDerivedForState(state: PlayerState, char: CharacterWithItems) {
    const equipped = char.items.filter(i => i.equipped).map(i => getItem(i.itemId)).filter((i): i is ItemDef => !!i);
    const s = computeDerivedStats(getClass(char.class), char.attributes, char.level, equipped);
    state.maxHp = s.maxHp;
    state.maxMp = s.maxMp;
    state.str = char.attributes.str;
    state.agi = char.attributes.agi;
    state.vit = char.attributes.vit;
    state.ene = char.attributes.ene;
    state.statPoints = char.statPoints;
    state.hp = Math.min(state.hp, s.maxHp);
    state.mp = Math.min(state.mp, s.maxMp);
  }

  async onLeave(client: Client) {
    const rt = this.players.get(client.sessionId);
    if (rt) {
      this.players.delete(client.sessionId);
      this.state.players.delete(rt.char.id);
      rt.destX = rt.destZ = null;
      rt.path = [];
      rt.state.moving = false;
      rt.state.anim = 'idle';
      try { await this.coordination.removePresence(rt.char.id); } catch { /* noop */ }
      await this.saveRuntime(rt).catch(() => {});
      this.broadcast(EV.SYSTEM, `${rt.state.name} ha salido.`);
      void this.repos.instances.upsert(this.roomId, this.map.id, this.nodeId, this.state.players.size, this.maxClients).catch(() => {});
    }
  }

  async onDispose() {
    this.pendingImpacts = [];
    this.npcTalkUntil.clear();
    for (const rt of this.players.values()) await this.saveRuntime(rt);
    this.players.clear();
    this.repos.instances.upsert(this.roomId, this.map.id, this.nodeId, 0, this.maxClients);
  }

  private nextEventId(prefix: string) {
    this.eventSeq += 1;
    return `${prefix}_${Date.now().toString(36)}_${this.eventSeq.toString(36)}`;
  }

  private emitCombat(ev: CombatEvent) {
    this.combatSeq += 1;
    ev.seq = this.combatSeq;
    this.broadcast(EV.COMBAT_EVENT, ev);
  }

  private tick(dt: number) {
    if (!this.state) return;
    const now = Date.now();

    for (const rt of this.players.values()) {
      if (rt.state.dead) {
        rt.state.shieldRatio = 0;
        if (now >= rt.respawnAt) this.respawnPlayer(rt);
        continue;
      }
      if (now < rt.shieldUntil && rt.shieldDurationMs > 0) {
        rt.state.shieldRatio = Math.max(0.01, Math.min(1, (rt.shieldUntil - now) / 1500));
      } else if (rt.state.shieldRatio !== 0) {
        rt.state.shieldRatio = 0;
        rt.shieldMitigation = 0;
      }
      this.tickPlayerMovement(rt, dt);
      this.tickPlayerCombat(rt, now);
      this.tickAutoPickup(rt);
      const s = this.getStats(rt);
      rt.state.hp = Math.min(s.maxHp, rt.state.hp + s.maxHp * 0.004 * dt);
      rt.state.mp = Math.min(s.maxMp, rt.state.mp + s.maxMp * 0.008 * dt);
    }

    for (const [npcId, until] of this.npcTalkUntil) {
      if (now >= until) {
        const npcState = this.state.npcs.get(npcId);
        if (npcState) npcState.anim = 'idle';
        this.npcTalkUntil.delete(npcId);
      }
    }

    this.tickPendingImpacts(now);

    for (const m of this.monsters.values()) {
      this.tickMonster(m, dt, now);
    }

    for (const [id, drop] of this.drops) {
      if (now >= drop.expiresAt) {
        this.state.drops.delete(id);
        this.drops.delete(id);
      }
    }

    if (now - this.lastAutoSave >= 10000) {
      this.lastAutoSave = now;
      for (const rt of this.players.values()) void this.saveRuntime(rt);
    }
    if (now - this.lastInstanceHeartbeat >= 10000) {
      this.lastInstanceHeartbeat = now;
      this.repos.instances.upsert(this.roomId, this.map.id, this.nodeId, this.state.players.size, this.maxClients);
      for (const rt of this.players.values()) this.coordination.setPresence(rt.char.id, this.roomId, 120);
    }
  }

  private tickPlayerMovement(rt: PlayerRuntime, dt: number) {
    if (rt.path.length === 0) {
      if (rt.state.moving || (rt.state.anim !== 'idle' && rt.state.anim !== 'death')) {
        rt.state.moving = false;
        rt.state.anim = 'idle';
        rt.running = false;
      }
      return;
    }
    const speed = this.getStats(rt).moveSpeed * (rt.running ? 1.45 : 1);
    let remaining = speed * dt;
    let moved = false;
    while (remaining > 0.0001 && rt.path.length > 0) {
      const wp = rt.path[0];
      const dx = wp.x - rt.state.x;
      const dz = wp.z - rt.state.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.08) { rt.path.shift(); continue; }
      const step = Math.min(d, remaining);
      const next = moveWithCollisions(
        { x: rt.state.x, z: rt.state.z },
        (dx / d) * step,
        (dz / d) * step,
        this.map
      );
      const advanced = Math.hypot(next.x - rt.state.x, next.z - rt.state.z);
      if (advanced < 0.0001) { rt.path = []; break; }
      rt.state.rotation = Math.atan2(next.z - rt.state.z, next.x - rt.state.x);
      rt.state.x = next.x;
      rt.state.z = next.z;
      remaining -= advanced;
      moved = true;
      if (Math.hypot(wp.x - next.x, wp.z - next.z) < 0.08) rt.path.shift();
    }
    if (rt.path.length === 0) { rt.destX = rt.destZ = null; rt.running = false; }
    rt.state.moving = moved;
    rt.state.anim = moved ? (rt.running ? 'run' : 'walk') : 'idle';
  }

  private tickPlayerCombat(rt: PlayerRuntime, now: number) {
    if (!rt.state.targetId) return;
    const target = this.monsters.get(rt.state.targetId);
    if (!target || target.state.dead) { rt.state.targetId = ''; return; }
    const range = this.getStats(rt).attackRange + target.def.radius;
    if (distance2D(rt.state.x, rt.state.z, target.state.x, target.state.z) > range) return;
    this.performPlayerAttack(rt, target.state.id);
  }

  private performPlayerAttack(rt: PlayerRuntime, targetId: string) {
    const now = Date.now();
    const stats = this.getStats(rt);
    if (now - rt.lastAttackAt < stats.attackIntervalMs) return;

    const target = this.monsters.get(targetId);
    if (!target || target.state.dead) return;
    if (distance2D(rt.state.x, rt.state.z, target.state.x, target.state.z) > stats.attackRange + target.def.radius + 0.5) return;

    rt.lastAttackAt = now;
    rt.state.rotation = Math.atan2(target.state.z - rt.state.z, target.state.x - rt.state.x);

    const cls = this.getClassDef(rt);
    const delivery: SkillDelivery = stats.attackRange > 3.5 ? 'projectile' : 'melee';
    if (delivery === 'melee') {
      rt.comboStep = now - rt.lastComboAt <= 1700 ? (rt.comboStep % 3) + 1 : 1;
    } else {
      rt.comboStep = 0;
    }
    rt.lastComboAt = now;
    rt.attackToggle = !rt.attackToggle;
    const anim = cls.id === 'arcanista'
      ? 'cast'
      : delivery === 'melee' && rt.comboStep === 3
        ? 'combo'
        : (rt.attackToggle ? 'attack2' : 'attack');
    const element: SkillElement = cls.id === 'arcanista' ? 'lightning' : 'physical';
    const distance = distance2D(rt.state.x, rt.state.z, target.state.x, target.state.z);
    const impactDelayMs = delivery === 'projectile' ? Math.round(90 + distance * 34) : 200;

    const hit = this.applyDamageToMonster(rt, target, computeDamage(stats, target.def.defense, this.config, 1, this.rng), now);
    this.emitCombat({
      id: this.nextEventId('atk'),
      type: 'basic_attack',
      at: now,
      sourceId: rt.state.id,
      sourceKind: 'player',
      sourceName: rt.state.name,
      name: 'Ataque',
      element,
      anim,
      delivery,
      fromX: rt.state.x,
      fromZ: rt.state.z,
      toX: target.state.x,
      toZ: target.state.z,
      radius: delivery === 'projectile' ? 1.2 : 1.6,
      impactDelayMs,
      comboStep: delivery === 'melee' ? rt.comboStep : undefined,
      hits: [hit],
    });
  }

  private performSkill(rt: PlayerRuntime, skillId: string, targetId?: string | null, targetX?: number, targetZ?: number) {
    const cls = this.getClassDef(rt);
    const skill = cls.skills.find(s => s.id === skillId);
    if (!skill) return;
    if (rt.char.level < skill.unlockLevel) {
      rt.client.send(EV.SYSTEM, `Necesitas nivel ${skill.unlockLevel} para usar ${skill.name}.`);
      return;
    }
    const now = Date.now();
    if ((rt.skillCooldowns.get(skillId) ?? 0) > now) return;
    if (rt.state.mp < skill.mpCost) {
      rt.client.send(EV.SYSTEM, `Maná insuficiente para ${skill.name}.`);
      return;
    }

    let toX = rt.state.x;
    let toZ = rt.state.z;
    if (skill.delivery !== 'self') {
      const tid = targetId || rt.state.targetId;
      const tm = tid ? this.monsters.get(tid) : undefined;
      let ax = rt.state.x + Math.cos(rt.state.rotation) * Math.min(skill.range, 6);
      let az = rt.state.z + Math.sin(rt.state.rotation) * Math.min(skill.range, 6);
      if (tm && !tm.state.dead) {
        ax = tm.state.x;
        az = tm.state.z;
      } else if (typeof targetX === 'number' && Number.isFinite(targetX) && typeof targetZ === 'number' && Number.isFinite(targetZ)) {
        ax = targetX;
        az = targetZ;
      }
      let dx = ax - rt.state.x;
      let dz = az - rt.state.z;
      let dist = Math.hypot(dx, dz);
      if (dist < 0.05) {
        dx = Math.cos(rt.state.rotation);
        dz = Math.sin(rt.state.rotation);
        dist = 1;
      }
      const reach = Math.min(dist, skill.range);
      const clamped = clampPosition(rt.state.x + (dx / dist) * reach, rt.state.z + (dz / dist) * reach, this.map.width, this.map.depth);
      toX = clamped.x;
      toZ = clamped.z;
      rt.state.rotation = Math.atan2(toZ - rt.state.z, toX - rt.state.x);
    }

    rt.state.mp = Math.max(0, rt.state.mp - skill.mpCost);
    rt.skillCooldowns.set(skillId, now + skill.cooldownMs);
    rt.path = [];
    rt.destX = rt.destZ = null;
    rt.state.moving = false;

    const eventId = this.nextEventId('cast');
    const baseRadius = skill.aoeRadius ?? (skill.delivery === 'self' ? 1.5 : 1.6);

    if (skill.delivery === 'self' || skill.element === 'shield') {
      rt.shieldUntil = now + skill.shieldDurationMs;
      rt.shieldDurationMs = skill.shieldDurationMs;
      rt.shieldMitigation = skill.shieldMitigation;
      rt.state.shieldRatio = 1;
    }

    this.emitCombat({
      id: eventId,
      type: 'cast',
      at: now,
      sourceId: rt.state.id,
      sourceKind: 'player',
      sourceName: rt.state.name,
      skillId: skill.id,
      name: skill.name,
      element: skill.element,
      anim: skill.anim,
      delivery: skill.delivery,
      fromX: rt.state.x,
      fromZ: rt.state.z,
      toX,
      toZ,
      radius: baseRadius,
      impactDelayMs: skill.impactDelayMs,
      leadMs: skill.leadMs,
      shieldDurationMs: skill.shieldDurationMs,
      shieldMitigation: skill.shieldMitigation,
      cooldownMs: skill.cooldownMs,
      hits: [],
    });

    if (skill.delivery === 'self') return;

    this.pendingImpacts.push({
      id: this.nextEventId('imp'),
      castId: eventId,
      executeAt: now + skill.impactDelayMs,
      sourceKind: 'player',
      casterSessionId: rt.client.sessionId,
      sourceId: rt.state.id,
      sourceName: rt.state.name,
      skillId: skill.id,
      name: skill.name,
      element: skill.element,
      anim: skill.anim,
      delivery: skill.delivery,
      fromX: rt.state.x,
      fromZ: rt.state.z,
      toX,
      toZ,
      radius: baseRadius,
      range: skill.range,
      impactDelayMs: skill.impactDelayMs,
      damageMultiplier: skill.damageMultiplier,
    });
  }

  private tickPendingImpacts(now: number) {
    if (this.pendingImpacts.length === 0) return;
    const due: PendingImpact[] = [];
    this.pendingImpacts = this.pendingImpacts.filter(p => {
      if (p.executeAt <= now) {
        due.push(p);
        return false;
      }
      return true;
    });

    for (const p of due) {
      const hits: CombatHit[] = [];
      if (p.sourceKind === 'player') {
        const rt = p.casterSessionId ? this.players.get(p.casterSessionId) : undefined;
        if (!rt || rt.state.dead) continue;
        const stats = this.getStats(rt);
        const targets: MonsterRuntime[] = [];
        for (const m of this.monsters.values()) {
          if (m.state.dead) continue;
          const inRange = p.delivery === 'melee'
            ? distance2D(p.fromX, p.fromZ, m.state.x, m.state.z) <= p.range + m.def.radius
            : distance2D(p.toX, p.toZ, m.state.x, m.state.z) <= p.radius + m.def.radius;
          if (inRange) targets.push(m);
        }
        targets.sort((a, b) => distance2D(p.toX, p.toZ, a.state.x, a.state.z) - distance2D(p.toX, p.toZ, b.state.x, b.state.z));
        for (const m of targets.slice(0, 12)) {
          const result = computeDamage(stats, m.def.defense, this.config, p.damageMultiplier, this.rng);
          hits.push(this.applyDamageToMonster(rt, m, result, now));
        }
      } else {
        const src = p.sourceMonsterId ? this.monsters.get(p.sourceMonsterId) : undefined;
        if (!src || src.state.dead) continue;
        for (const prt of this.players.values()) {
          if (prt.state.dead || this.isInSafeZone(prt.state.x, prt.state.z)) continue;
          if (distance2D(p.toX, p.toZ, prt.state.x, prt.state.z) > p.radius) continue;
          const pStats = this.getStats(prt);
          const roll = src.def.damage[0] + this.rng() * (src.def.damage[1] - src.def.damage[0]);
          const raw = Math.max(this.config.combat.minDamage, Math.floor(roll * p.damageMultiplier - pStats.defense * this.config.combat.defenseMitigationFactor));
          hits.push(this.applyDamageToPlayer(prt, raw, src.state.name, now, p.fromX, p.fromZ));
        }
      }

      this.emitCombat({
        id: p.id,
        type: 'impact',
        at: now,
        sourceId: p.sourceId,
        sourceKind: p.sourceKind,
        sourceName: p.sourceName,
        skillId: p.skillId,
        castId: p.castId,
        name: p.name,
        element: p.element,
        anim: p.anim,
        delivery: p.delivery,
        fromX: p.fromX,
        fromZ: p.fromZ,
        toX: p.toX,
        toZ: p.toZ,
        radius: p.radius,
        impactDelayMs: 0,
        training: p.training,
        hits,
      });
    }
  }

  private applyDamageToMonster(rt: PlayerRuntime, target: MonsterRuntime, result: { damage: number; crit: boolean }, now: number): CombatHit {
    if (target.state.dead) {
      return {
        targetKind: 'monster', targetId: target.state.id, name: target.def.name, x: target.state.x, z: target.state.z,
        damage: 0, crit: false, killed: false, shielded: false, hpAfter: 0, maxHp: target.state.maxHp,
      };
    }
    target.state.hp = Math.max(0, target.state.hp - result.damage);
    const killed = target.state.hp <= 0;
    const hit: CombatHit = {
      targetKind: 'monster',
      targetId: target.state.id,
      name: target.def.name,
      x: target.state.x,
      z: target.state.z,
      damage: result.damage,
      crit: result.crit,
      killed,
      shielded: false,
      hpAfter: Math.ceil(target.state.hp),
      maxHp: target.state.maxHp,
      ...this.computeKnockback(rt.state.x, rt.state.z, target.state.x, target.state.z, result.crit, killed),
    };

    if (!killed) {
      target.aggroTargetId = rt.state.id;
      target.aggroUntil = now + 7000;
      this.checkMonsterAggro(target);
      return hit;
    }

    target.state.dead = true;
    target.state.anim = 'death';
    target.deadAt = now;
    target.bossWindupUntil = 0;
    target.aggroTargetId = '';
    target.aggroUntil = 0;
    target.respawnAt = now + (target.state.training ? Math.min(target.def.respawnMs, 4500) : target.def.respawnMs);
    for (const p of this.players.values()) {
      if (p.state.targetId === target.state.id) p.state.targetId = '';
    }

    if (target.state.training) {
      this.broadcast(EV.MONSTER_DIED, { monsterId: target.state.id, killer: rt.state.name, training: true });
      return hit;
    }

    const gold = target.def.gold[0] + Math.floor(this.rng() * (target.def.gold[1] - target.def.gold[0] + 1));
    const gainedItems: { itemId: string; quantity: number }[] = [];
    for (const d of target.def.drops) {
      if (this.rng() < d.chance) {
        this.spawnDrop(target.state.x, target.state.z, d.itemId);
      }
    }
    void this.grantRewards(rt, target.def.exp, gold, gainedItems);
    this.broadcast(EV.MONSTER_DIED, { monsterId: target.state.id, killer: rt.state.name });
    return hit;
  }

  private computeKnockback(fromX: number, fromZ: number, toX: number, toZ: number, crit: boolean, killed: boolean): { knockbackX?: number; knockbackZ?: number } {
    const dx = toX - fromX;
    const dz = toZ - fromZ;
    const len = Math.hypot(dx, dz);
    if (len < 0.001) return {};
    const strength = killed ? 0.7 : crit ? 1.35 : 0.8;
    return {
      knockbackX: Math.round((dx / len) * strength * 1000) / 1000,
      knockbackZ: Math.round((dz / len) * strength * 1000) / 1000,
    };
  }

  private applyDamageToPlayer(rt: PlayerRuntime, rawDamage: number, sourceName: string, now: number, fromX?: number, fromZ?: number): CombatHit {
    const shielded = now < rt.shieldUntil && rt.shieldMitigation > 0;
    const dmg = shielded ? Math.max(1, Math.floor(rawDamage * (1 - rt.shieldMitigation))) : rawDamage;
    rt.state.hp = Math.max(0, rt.state.hp - dmg);
    const killed = rt.state.hp <= 0;
    if (killed) this.killPlayer(rt, sourceName);
    return {
      targetKind: 'player',
      targetId: rt.state.id,
      name: rt.state.name,
      x: rt.state.x,
      z: rt.state.z,
      damage: dmg,
      crit: false,
      killed,
      shielded,
      hpAfter: Math.ceil(rt.state.hp),
      maxHp: rt.state.maxHp,
      ...(fromX !== undefined && fromZ !== undefined && !shielded && !killed ? this.computeKnockback(fromX, fromZ, rt.state.x, rt.state.z, false, false) : {}),
    };
  }

  private checkMonsterAggro(m: MonsterRuntime) {
    if (!m.aggroTargetId || this.findPlayerByCharId(m.aggroTargetId)) return;
    m.aggroTargetId = '';
    m.aggroUntil = 0;
  }

  private findPlayerByCharId(id: string) {
    for (const p of this.players.values()) {
      if (p.state.id === id) return p;
    }
    return null;
  }

  private async grantRewards(rt: PlayerRuntime, exp: number, gold: number, items: { itemId: string; quantity: number }[]) {
    rt.char.exp += exp;
    rt.char.gold += gold;
    let leveled = false;
    while (rt.char.level < this.config.maxLevel) {
      const next = expForLevel(rt.char.level + 1, this.config.expCurve);
      if (rt.char.exp < next) break;
      rt.char.level++;
      rt.char.statPoints += this.config.statPointsPerLevel;
      leveled = true;
    }
    if (leveled) this.refreshStats(rt);
    await this.saveRuntime(rt, true);
    rt.state.exp = rt.char.exp;
    rt.state.gold = rt.char.gold;
    rt.state.level = rt.char.level;
    rt.state.statPoints = rt.char.statPoints;
    if (leveled) {
      rt.state.hp = rt.state.maxHp;
      rt.state.mp = rt.state.maxMp;
      this.broadcast(EV.SYSTEM, `${rt.state.name} ha alcanzado el nivel ${rt.char.level}!`);
    }
    rt.client.send(EV.GAIN, { exp, gold, level: rt.char.level, items });
  }

  private spawnDrop(x: number, z: number, itemId: string) {
    const id = randomUUID();
    const state = new DropState();
    state.id = id;
    state.itemId = itemId;
    state.x = x;
    state.z = z;
    this.state.drops.set(id, state);
    this.drops.set(id, { state, expiresAt: Date.now() + this.config.combat.lootTtlMs });
  }

  private pickupDrop(rt: PlayerRuntime, dropId: string) {
    const drop = this.drops.get(dropId);
    if (!drop) return;
    if (distance2D(rt.state.x, rt.state.z, drop.state.x, drop.state.z) > this.config.combat.lootPickupRadius + 1) return;
    this.addItemToInventory(rt, drop.state.itemId, 1);
    this.state.drops.delete(dropId);
    this.drops.delete(dropId);
    void this.saveRuntime(rt);
    rt.client.send(EV.GAIN, { exp: 0, gold: 0, level: rt.char.level, items: [{ itemId: drop.state.itemId, quantity: 1 }] });
  }

  private tickAutoPickup(rt: PlayerRuntime) {
    for (const [id, drop] of this.drops) {
      if (distance2D(rt.state.x, rt.state.z, drop.state.x, drop.state.z) <= this.config.combat.lootPickupRadius) {
        this.pickupDrop(rt, id);
      }
    }
  }

  private sendInventory(rt: PlayerRuntime) {
    rt.client.send(EV.INVENTORY, {
      items: rt.char.items.map(i => ({ id: i.id, itemId: i.itemId, quantity: i.quantity, equipped: i.equipped })),
    });
  }

  private addItemToInventory(rt: PlayerRuntime, itemId: string, quantity: number) {
    const def = getItem(itemId);
    if (!def) return;
    if (def.kind === 'consumable') {
      const existing = rt.char.items.find(i => i.itemId === itemId && !i.equipped);
      if (existing) { existing.quantity += quantity; this.sendInventory(rt); return; }
    }
    if (rt.char.items.length >= 40) return;
    rt.char.items.push({ id: randomUUID(), ownerId: rt.char.id, itemId, quantity, equipped: false });
    this.sendInventory(rt);
  }

  private useItem(rt: PlayerRuntime, instanceId: string) {
    const idx = rt.char.items.findIndex(i => i.id === instanceId);
    if (idx === -1) return;
    const inst = rt.char.items[idx];
    const def = getItem(inst.itemId);
    if (!def || def.kind !== 'consumable') return;
    if (def.healHp) rt.state.hp = Math.min(rt.state.maxHp, rt.state.hp + def.healHp);
    if (def.healMp) rt.state.mp = Math.min(rt.state.maxMp, rt.state.mp + def.healMp);
    inst.quantity--;
    if (inst.quantity <= 0) rt.char.items.splice(idx, 1);
    this.sendInventory(rt);
    this.saveRuntime(rt);
  }

  private async enterPortal(rt: PlayerRuntime, portalId: string) {
    const portal = this.map.portals.find(p => p.id === portalId);
    if (!portal) return;
    if (distance2D(rt.state.x, rt.state.z, portal.x, portal.z) > portal.radius + 1) {
      rt.client.send(EV.SYSTEM, 'Acércate al portal para usarlo.');
      return;
    }
    const targetMap = getMap(portal.targetMap);
    const dest = validateSpawn(portal.targetX, portal.targetZ, targetMap);
    rt.char.mapId = targetMap.id;
    rt.state.x = dest.x;
    rt.state.z = dest.z;
    rt.path = [];
    rt.destX = rt.destZ = null;
    rt.state.anim = 'idle';
    rt.state.moving = false;
    await this.saveRuntime(rt);
    rt.client.send(EV.MAP_CHANGED, { mapId: targetMap.id, x: dest.x, z: dest.z });
  }

  private tickMonster(m: MonsterRuntime, dt: number, now: number) {
    if (m.state.dead) {
      m.state.anim = 'death';
      if (!m.removedFromState && now - m.deadAt >= CORPSE_DURATION_MS) {
        this.state.monsters.delete(m.state.id);
        m.removedFromState = true;
      }
      if (now >= m.respawnAt) {
        if (m.removedFromState) {
          m.state = this.buildMonsterState(m.def, m.state.homeX, m.state.homeZ, m.state.training, m.state.id);
          this.state.monsters.set(m.state.id, m.state);
          m.removedFromState = false;
        } else {
          m.state.dead = false;
          m.state.hp = m.state.maxHp;
          m.state.x = m.state.homeX;
          m.state.z = m.state.homeZ;
          m.state.rotation = 0;
          m.state.anim = 'idle';
        }
        m.aggroTargetId = '';
        m.aggroUntil = 0;
        m.bossWindupUntil = 0;
        m.lastAttackAt = now;
        m.nextBossAoeAt = now + (m.def.bossAoe ? 3000 : 0);
        this.emitCombat({
          id: this.nextEventId('mresp'),
          type: 'respawn',
          at: now,
          sourceId: m.state.id,
          sourceKind: 'monster',
          sourceName: m.state.name,
          name: m.state.name,
          element: m.def.element,
          anim: 'idle',
          delivery: 'self',
          fromX: m.state.x,
          fromZ: m.state.z,
          toX: m.state.x,
          toZ: m.state.z,
          radius: m.def.radius,
          impactDelayMs: 0,
          training: m.state.training,
          hits: [],
        });
      }
      return;
    }

    if (m.state.training) {
      m.state.anim = 'idle';
      if (m.aggroTargetId && now < m.aggroUntil) {
        const target = this.findPlayerByCharId(m.aggroTargetId);
        if (target && !target.state.dead) {
          const d = distance2D(m.state.x, m.state.z, target.state.x, target.state.z);
          m.state.rotation = Math.atan2(target.state.z - m.state.z, target.state.x - m.state.x);
          if (d <= 12 && now - m.lastAttackAt >= m.def.attackIntervalMs + 700) {
            m.lastAttackAt = now;
            this.emitCombat({
              id: this.nextEventId('train'),
              type: 'monster_attack',
              at: now,
              sourceId: m.state.id,
              sourceKind: 'monster',
              sourceName: m.state.name,
              name: 'Ataque de entrenamiento',
              element: m.def.element,
              anim: m.def.attackAnim,
              delivery: m.def.attackKind === 'projectile' ? 'projectile' : 'melee',
              fromX: m.state.x,
              fromZ: m.state.z,
              toX: target.state.x,
              toZ: target.state.z,
              radius: 1.4,
              impactDelayMs: 260,
              training: true,
              hits: [],
            });
          }
        }
      } else {
        m.aggroTargetId = '';
      }
      return;
    }

    if (now < m.bossWindupUntil) {
      m.state.anim = 'idle';
      return;
    }

    let nearest: PlayerRuntime | null = null;
    let nearestDist = Infinity;
    const aggroPlayer = m.aggroTargetId && now < m.aggroUntil ? this.findPlayerByCharId(m.aggroTargetId) : null;
    for (const rt of this.players.values()) {
      if (rt.state.dead || this.isInSafeZone(rt.state.x, rt.state.z)) continue;
      const d = distance2D(m.state.x, m.state.z, rt.state.x, rt.state.z);
      if (d < m.def.aggroRadius && d < nearestDist) { nearest = rt; nearestDist = d; }
    }
    if (aggroPlayer && !aggroPlayer.state.dead && !this.isInSafeZone(aggroPlayer.state.x, aggroPlayer.state.z)) {
      const ad = distance2D(m.state.x, m.state.z, aggroPlayer.state.x, aggroPlayer.state.z);
      if (ad < m.def.aggroRadius * 1.8) { nearest = aggroPlayer; nearestDist = ad; }
    }

    const homeDist = distance2D(m.state.x, m.state.z, m.state.homeX, m.state.homeZ);
    if (nearest && homeDist > 32) {
      nearest = null;
      m.aggroTargetId = '';
      m.aggroUntil = 0;
    }

    if (nearest) {
      if (m.def.bossAoe && nearestDist <= m.def.bossAoe.range && now >= m.nextBossAoeAt) {
        const aoe = m.def.bossAoe;
        m.nextBossAoeAt = now + aoe.cooldownMs;
        m.lastAttackAt = now;
        m.bossWindupUntil = now + aoe.windupMs;
        m.state.rotation = Math.atan2(nearest.state.z - m.state.z, nearest.state.x - m.state.x);
        m.state.anim = 'idle';
        const aoeId = this.nextEventId('baoe');
        this.emitCombat({
          id: aoeId,
          type: 'boss_telegraph',
          at: now,
          sourceId: m.state.id,
          sourceKind: 'monster',
          sourceName: m.state.name,
          name: aoe.name,
          element: m.def.element,
          anim: aoe.anim || 'skill',
          delivery: 'aoe',
          fromX: m.state.x,
          fromZ: m.state.z,
          toX: m.state.x,
          toZ: m.state.z,
          radius: aoe.radius,
          impactDelayMs: aoe.windupMs,
          leadMs: aoe.windupMs,
          training: false,
          hits: [],
        });
        this.pendingImpacts.push({
          id: this.nextEventId('bimp'),
          castId: aoeId,
          executeAt: now + aoe.windupMs,
          sourceKind: 'monster',
          sourceMonsterId: m.state.id,
          sourceId: m.state.id,
          sourceName: m.state.name,
          name: aoe.name,
          element: m.def.element,
          anim: aoe.anim || 'skill',
          delivery: 'aoe',
          fromX: m.state.x,
          fromZ: m.state.z,
          toX: m.state.x,
          toZ: m.state.z,
          radius: aoe.radius,
          range: aoe.range,
          impactDelayMs: aoe.windupMs,
          damageMultiplier: aoe.multiplier,
        });
        return;
      }

      if (nearestDist > m.def.attackRange) {
        m.state.anim = m.def.moveSpeed >= 3.2 ? 'run' : 'walk';
        const step = Math.min(nearestDist - m.def.attackRange, m.def.moveSpeed * dt);
        const dx = (nearest.state.x - m.state.x) / nearestDist;
        const dz = (nearest.state.z - m.state.z) / nearestDist;
        const pos = moveWithCollisions({ x: m.state.x, z: m.state.z }, dx * step, dz * step, this.map);
        m.state.x = pos.x;
        m.state.z = pos.z;
        m.state.rotation = Math.atan2(dz, dx);
      } else if (now - m.lastAttackAt >= m.def.attackIntervalMs) {
        m.lastAttackAt = now;
        m.swingToggle = !m.swingToggle;
        m.state.anim = 'idle';
        const anim = m.state.isBoss
          ? (m.swingToggle ? 'attack2' : (m.def.attackAnim || 'attack'))
          : (m.def.attackAnim || (m.swingToggle ? 'attack2' : 'attack'));
        const delivery: SkillDelivery = m.def.attackKind === 'projectile' ? 'projectile' : 'melee';
        const impactDelayMs = delivery === 'projectile' ? Math.round(240 + nearestDist * 42) : 240;
        const blastRadius = delivery === 'projectile' ? 1.8 : Math.max(2.0, m.def.attackRange + 0.5);
        this.emitCombat({
          id: this.nextEventId('matk'),
          type: 'monster_attack',
          at: now,
          sourceId: m.state.id,
          sourceKind: 'monster',
          sourceName: m.state.name,
          name: m.def.name,
          element: m.def.element,
          anim,
          delivery,
          fromX: m.state.x,
          fromZ: m.state.z,
          toX: nearest.state.x,
          toZ: nearest.state.z,
          radius: blastRadius,
          impactDelayMs,
          training: false,
          hits: [],
        });
        this.pendingImpacts.push({
          id: this.nextEventId('mimp'),
          castId: '',
          executeAt: now + impactDelayMs,
          sourceKind: 'monster',
          sourceMonsterId: m.state.id,
          sourceId: m.state.id,
          sourceName: m.state.name,
          name: m.def.name,
          element: m.def.element,
          anim,
          delivery,
          fromX: m.state.x,
          fromZ: m.state.z,
          toX: nearest.state.x,
          toZ: nearest.state.z,
          radius: blastRadius,
          range: m.def.attackRange,
          impactDelayMs,
          damageMultiplier: 1,
        });
      } else {
        m.state.anim = 'idle';
      }
    } else {
      const hd = distance2D(m.state.x, m.state.z, m.state.homeX, m.state.homeZ);
      if (hd > 0.6) {
        m.state.anim = 'walk';
        m.state.rotation = Math.atan2(m.state.homeZ - m.state.z, m.state.homeX - m.state.x);
        const step = Math.min(hd, m.def.moveSpeed * dt);
        m.state.x += ((m.state.homeX - m.state.x) / hd) * step;
        m.state.z += ((m.state.homeZ - m.state.z) / hd) * step;
      } else {
        m.state.anim = 'idle';
      }
    }
  }

  private killPlayer(rt: PlayerRuntime, killer: string) {
    if (rt.state.dead) return;
    rt.state.dead = true;
    rt.state.hp = 0;
    rt.destX = rt.destZ = null;
    rt.path = [];
    rt.state.moving = false;
    rt.state.anim = 'death';
    rt.state.targetId = '';
    rt.shieldUntil = 0;
    rt.shieldDurationMs = 0;
    rt.shieldMitigation = 0;
    rt.state.shieldRatio = 0;
    rt.respawnAt = Date.now() + 4000;
    const lostGold = Math.floor(rt.char.gold * 0.03);
    rt.char.gold -= lostGold;
    rt.state.gold = rt.char.gold;
    rt.client.send(EV.PLAYER_DIED, { killer, lostGold });
    this.saveRuntime(rt);
  }

  private respawnPlayer(rt: PlayerRuntime) {
    rt.state.dead = false;
    const safe = isWalkable(rt.char.safeX, rt.char.safeZ, this.map)
      ? { x: rt.char.safeX, z: rt.char.safeZ }
      : validateSpawn(this.map.spawn.x, this.map.spawn.z, this.map);
    rt.state.x = safe.x;
    rt.state.z = safe.z;
    rt.state.hp = Math.floor(rt.state.maxHp);
    rt.state.mp = Math.floor(rt.state.maxMp);
    rt.state.anim = 'idle';
    rt.state.moving = false;
    rt.path = [];
    rt.destX = rt.destZ = null;
    rt.shieldUntil = 0;
    rt.shieldDurationMs = 0;
    rt.shieldMitigation = 0;
    rt.state.shieldRatio = 0;
    rt.client.send(EV.SYSTEM, 'Has renacido en el punto de aparición.');
    this.emitCombat({
      id: this.nextEventId('resp'),
      type: 'respawn',
      at: Date.now(),
      sourceId: rt.state.id,
      sourceKind: 'player',
      sourceName: rt.state.name,
      name: 'Renacimiento',
      element: 'physical',
      anim: 'idle',
      delivery: 'self',
      fromX: rt.state.x,
      fromZ: rt.state.z,
      toX: rt.state.x,
      toZ: rt.state.z,
      radius: 1.5,
      impactDelayMs: 0,
      hits: [],
    });
  }

  private buildMonsterState(def: MonsterDef, x: number, z: number, training: boolean, id: string): MonsterState {
    const state = new MonsterState();
    state.id = id;
    state.defId = def.id;
    state.name = def.name;
    state.level = def.level;
    state.hp = def.hp;
    state.maxHp = def.hp;
    state.x = x;
    state.z = z;
    state.homeX = x;
    state.homeZ = z;
    state.anim = 'idle';
    state.training = training;
    state.isBoss = def.isBoss;
    state.element = def.element;
    state.displayScale = def.displayScale;
    return state;
  }

  private spawnMonster(def: MonsterDef, x: number, z: number, training = false) {
    const id = `${def.id}:${randomUUID().slice(0, 8)}`;
    const state = this.buildMonsterState(def, x, z, training, id);
    this.state.monsters.set(id, state);
    this.monsters.set(id, {
      state,
      def,
      respawnAt: 0,
      lastAttackAt: 0,
      deadAt: 0,
      removedFromState: false,
      nextBossAoeAt: Date.now() + 4000,
      bossWindupUntil: 0,
      aggroTargetId: '',
      aggroUntil: 0,
      swingToggle: false,
    });
  }

  private toSnapshot(rt: PlayerRuntime): CharacterSnapshot {
    return {
      id: rt.char.id,
      accountId: rt.char.accountId,
      name: rt.char.name,
      class: rt.char.class,
      level: rt.char.level,
      exp: rt.char.exp,
      statPoints: rt.char.statPoints,
      attributes: { ...rt.char.attributes },
      hp: Math.ceil(rt.state.hp),
      mp: Math.ceil(rt.state.mp),
      mapId: rt.char.mapId,
      x: rt.state.x,
      z: rt.state.z,
      safeX: rt.char.safeX,
      safeZ: rt.char.safeZ,
      gold: rt.char.gold,
    };
  }

  private saveRuntime(rt: PlayerRuntime, deferProgressState = false): Promise<void> {
    rt.char.hp = Math.ceil(rt.state.hp);
    rt.char.mp = Math.ceil(rt.state.mp);
    rt.char.x = rt.state.x;
    rt.char.z = rt.state.z;
    if (this.isInSafeZone(rt.state.x, rt.state.z) && isWalkable(rt.state.x, rt.state.z, this.map)) {
      rt.char.safeX = rt.state.x;
      rt.char.safeZ = rt.state.z;
    }
    if (!deferProgressState) {
      rt.state.exp = rt.char.exp;
      rt.state.gold = rt.char.gold;
      rt.state.level = rt.char.level;
      rt.state.statPoints = rt.char.statPoints;
    }
    rt.lastSaveAt = Date.now();
    const snapshot = this.toSnapshot(rt);
    const items = rt.char.items.map(i => ({ ...i }));
    const task = rt.saveChain.then(() => this.repos.characters.saveProgress(snapshot, items));
    rt.saveChain = task.catch(err => {
      console.error(`[room] saveProgress failed for ${rt.char.id}:`, err);
    });
    return rt.saveChain;
  }
}
