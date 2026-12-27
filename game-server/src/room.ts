import { randomUUID } from 'node:crypto';
import { Room, type Client } from '@colyseus/core';
import { gameConfig, getClass, getItem, getMap, getMonster } from '@aetheria/game-data';
import {
  EV, MSG,
  allocateStatSchema, attackSchema, castSkillSchema, chatSchema, enterPortalSchema,
  moveSchema, npcInteractSchema, pickupSchema, targetSchema, useItemSchema,
  computeDamage, computeDerivedStats, distance2D, expForLevel,
  findPath, isWalkable, moveWithCollisions, validateSpawn,
  type GameConfig, type ItemDef, type MonsterDef, type Point2D,
} from '@aetheria/shared';
import type { CharacterSnapshot, Coordination, Repositories } from '@aetheria/database';
import { verifyToken } from './auth.js';
import { WorldState, PlayerState, MonsterState, DropState, PortalState, NpcState } from './state.js';
import type { CharacterWithItems, ItemInstance } from '@aetheria/database';

interface MonsterRuntime {
  state: MonsterState;
  def: MonsterDef;
  respawnAt: number;
  lastAttackAt: number;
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
  lastChatAt: number;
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
        this.spawnMonster(def, pos.x, pos.z);
      }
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
      rt.state.targetId = id && this.state.monsters.has(id) ? id : '';
    });

    this.onMessage(MSG.ATTACK, (client, raw) => {
      const rt = this.players.get(client.sessionId);
      const parsed = attackSchema.safeParse(raw);
      if (!rt || !parsed.success || rt.state.dead) return;
      rt.state.targetId = parsed.data.targetId;
      this.performPlayerAttack(rt, parsed.data.targetId);
    });

    this.onMessage(MSG.CAST_SKILL, (client, raw) => {
      const rt = this.players.get(client.sessionId);
      const parsed = castSkillSchema.safeParse(raw);
      if (!rt || !parsed.success || rt.state.dead) return;
      this.performSkill(rt, parsed.data.skillId, parsed.data.targetId);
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
      this.saveRuntime(rt);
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

    const existingPresence = await this.coordination.getPresence(char.id);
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
      lastChatAt: 0,
    };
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
      rt.destX = rt.destZ = null;
      rt.path = [];
      rt.state.moving = false;
      rt.state.anim = 'idle';
      await this.saveRuntime(rt);
      await this.coordination.removePresence(rt.char.id);
      this.state.players.delete(rt.char.id);
      this.players.delete(client.sessionId);
      this.broadcast(EV.SYSTEM, `${rt.state.name} ha salido.`);
      this.repos.instances.upsert(this.roomId, this.map.id, this.nodeId, this.state.players.size, this.maxClients);
    }
  }

  async onDispose() {
    for (const rt of this.players.values()) await this.saveRuntime(rt);
    this.players.clear();
    this.repos.instances.upsert(this.roomId, this.map.id, this.nodeId, 0, this.maxClients);
  }

  private tick(dt: number) {
    if (!this.state) return;
    const now = Date.now();

    for (const rt of this.players.values()) {
      if (rt.state.dead) {
        if (now >= rt.respawnAt) this.respawnPlayer(rt);
        continue;
      }
      this.tickPlayerMovement(rt, dt);
      this.tickPlayerCombat(rt, now);
      this.tickAutoPickup(rt);
      const s = this.getStats(rt);
      rt.state.hp = Math.min(s.maxHp, rt.state.hp + s.maxHp * 0.004 * dt);
      rt.state.mp = Math.min(s.maxMp, rt.state.mp + s.maxMp * 0.008 * dt);
    }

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
      for (const rt of this.players.values()) this.saveRuntime(rt);
    }
    if (now - this.lastInstanceHeartbeat >= 10000) {
      this.lastInstanceHeartbeat = now;
      this.repos.instances.upsert(this.roomId, this.map.id, this.nodeId, this.state.players.size, this.maxClients);
      for (const rt of this.players.values()) this.coordination.setPresence(rt.char.id, this.roomId, 120);
    }
  }

  private tickPlayerMovement(rt: PlayerRuntime, dt: number) {
    if (rt.path.length === 0) {
      if (rt.state.moving || rt.state.anim !== 'idle') {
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
    this.damageMonster(rt, target, computeDamage(stats, target.def.defense, this.config, 1, this.rng));
  }

  private performSkill(rt: PlayerRuntime, skillId: string, targetId: string | null) {
    const cls = this.getClassDef(rt);
    const skill = cls.skills.find(s => s.id === skillId);
    if (!skill || rt.char.level < skill.unlockLevel) return;
    const now = Date.now();
    if ((rt.skillCooldowns.get(skillId) ?? 0) > now) return;
    if (rt.state.mp < skill.mpCost) return;
    rt.state.mp -= skill.mpCost;
    rt.skillCooldowns.set(skillId, now + skill.cooldownMs);

    const stats = this.getStats(rt);
    if (skill.aoeRadius && skill.aoeRadius > 0) {
      let hits = 0;
      for (const m of this.monsters.values()) {
        if (m.state.dead) continue;
        if (distance2D(rt.state.x, rt.state.z, m.state.x, m.state.z) <= skill.range + m.def.radius) {
          this.damageMonster(rt, m, computeDamage(stats, m.def.defense, this.config, skill.damageMultiplier, this.rng));
          hits++;
        }
      }
      if (hits === 0) rt.client.send(EV.SYSTEM, `${skill.name} no impactó ningún objetivo.`);
    } else {
      const id = targetId || rt.state.targetId;
      const m = id ? this.monsters.get(id) : undefined;
      if (!m || m.state.dead) return;
      if (distance2D(rt.state.x, rt.state.z, m.state.x, m.state.z) > skill.range + m.def.radius) {
        rt.client.send(EV.SYSTEM, 'Objetivo fuera de alcance.');
        return;
      }
      rt.state.targetId = m.state.id;
      this.damageMonster(rt, m, computeDamage(stats, m.def.defense, this.config, skill.damageMultiplier, this.rng));
    }
  }

  private damageMonster(rt: PlayerRuntime, m: MonsterRuntime, result: { damage: number; crit: boolean }) {
    m.state.hp = Math.max(0, m.state.hp - result.damage);
    rt.client.send(EV.SYSTEM, `${result.crit ? 'CRÍTICO ' : ''}${result.damage} daño a ${m.state.name}`);
    if (m.state.hp > 0) return;

    m.state.dead = true;
    this.state.monsters.delete(m.state.id);
    this.monsters.delete(m.state.id);
    m.respawnAt = Date.now() + m.def.respawnMs;
    if (rt.state.targetId === m.state.id) rt.state.targetId = '';

    const gold = m.def.gold[0] + Math.floor(this.rng() * (m.def.gold[1] - m.def.gold[0] + 1));
    const gainedItems: { itemId: string; quantity: number }[] = [];
    for (const d of m.def.drops) {
      if (this.rng() < d.chance) {
        this.spawnDrop(m.state.x, m.state.z, d.itemId);
      }
    }
    this.grantRewards(rt, m.def.exp, gold, gainedItems);
    this.broadcast(EV.MONSTER_DIED, { monsterId: m.state.id, killer: rt.state.name });
  }

  private grantRewards(rt: PlayerRuntime, exp: number, gold: number, items: { itemId: string; quantity: number }[]) {
    rt.char.exp += exp;
    rt.char.gold += gold;
    rt.state.exp = rt.char.exp;
    rt.state.gold = rt.char.gold;
    let leveled = false;
    while (rt.char.level < this.config.maxLevel) {
      const next = expForLevel(rt.char.level + 1, this.config.expCurve);
      if (rt.char.exp < next) break;
      rt.char.level++;
      rt.char.statPoints += this.config.statPointsPerLevel;
      leveled = true;
    }
    if (leveled) {
      this.refreshStats(rt);
      rt.state.level = rt.char.level;
      rt.state.hp = rt.state.maxHp;
      rt.state.mp = rt.state.maxMp;
      this.broadcast(EV.SYSTEM, `${rt.state.name} ha alcanzado el nivel ${rt.char.level}!`);
    }
    rt.client.send(EV.GAIN, { exp, gold, level: rt.char.level, items });
    this.saveRuntime(rt);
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
    rt.client.send(EV.GAIN, { exp: 0, gold: 0, level: rt.char.level, items: [{ itemId: drop.state.itemId, quantity: 1 }] });
    this.saveRuntime(rt);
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
    await this.saveRuntime(rt);
    rt.client.send(EV.MAP_CHANGED, { mapId: targetMap.id, x: dest.x, z: dest.z });
  }

  private tickMonster(m: MonsterRuntime, dt: number, now: number) {
    if (m.state.dead) {
      if (now >= m.respawnAt) {
        m.state.dead = false;
        m.state.hp = m.state.maxHp;
        m.state.x = m.state.homeX;
        m.state.z = m.state.homeZ;
        this.state.monsters.set(m.state.id, m.state);
      }
      return;
    }

    let nearest: PlayerRuntime | null = null;
    let nearestDist = Infinity;
    for (const rt of this.players.values()) {
      if (rt.state.dead || this.isInSafeZone(rt.state.x, rt.state.z)) continue;
      const d = distance2D(m.state.x, m.state.z, rt.state.x, rt.state.z);
      if (d < m.def.aggroRadius && d < nearestDist) { nearest = rt; nearestDist = d; }
    }

    if (nearest) {
      if (nearestDist > m.def.attackRange) {
        const step = Math.min(nearestDist - m.def.attackRange, m.def.moveSpeed * dt);
        const dx = (nearest.state.x - m.state.x) / nearestDist;
        const dz = (nearest.state.z - m.state.z) / nearestDist;
        const pos = moveWithCollisions({ x: m.state.x, z: m.state.z }, dx * step, dz * step, this.map);
        m.state.x = pos.x;
        m.state.z = pos.z;
        m.state.rotation = Math.atan2(dz, dx);
      } else if (now - m.lastAttackAt >= m.def.attackIntervalMs) {
        m.lastAttackAt = now;
        const roll = m.def.damage[0] + Math.floor(this.rng() * (m.def.damage[1] - m.def.damage[0] + 1));
        const playerStats = this.getStats(nearest);
        const dmg = Math.max(1, Math.floor(roll - playerStats.defense * this.config.combat.defenseMitigationFactor));
        nearest.state.hp = Math.max(0, nearest.state.hp - dmg);
        nearest.client.send(EV.SYSTEM, `${m.state.name} te inflige ${dmg} daño`);
        if (nearest.state.hp <= 0) this.killPlayer(nearest, m.state.name);
      }
    } else {
      const hd = distance2D(m.state.x, m.state.z, m.state.homeX, m.state.homeZ);
      if (hd > 0.2) {
        const step = Math.min(hd, m.def.moveSpeed * dt);
        m.state.x += ((m.state.homeX - m.state.x) / hd) * step;
        m.state.z += ((m.state.homeZ - m.state.z) / hd) * step;
      }
    }
  }

  private killPlayer(rt: PlayerRuntime, killer: string) {
    rt.state.dead = true;
    rt.state.hp = 0;
    rt.destX = rt.destZ = null;
    rt.path = [];
    rt.state.moving = false;
    rt.state.anim = 'idle';
    rt.state.targetId = '';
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
    rt.state.hp = Math.floor(rt.state.maxHp * 0.6);
    rt.state.mp = Math.floor(rt.state.maxMp * 0.6);
    rt.client.send(EV.SYSTEM, 'Has renacido en el punto de aparición.');
  }

  private spawnMonster(def: MonsterDef, x: number, z: number) {
    const id = `${def.id}:${randomUUID().slice(0, 8)}`;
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
    this.state.monsters.set(id, state);
    this.monsters.set(id, { state, def, respawnAt: 0, lastAttackAt: 0 });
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
      attributes: rt.char.attributes,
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

  private saveRuntime(rt: PlayerRuntime) {
    rt.char.hp = Math.ceil(rt.state.hp);
    rt.char.mp = Math.ceil(rt.state.mp);
    rt.char.x = rt.state.x;
    rt.char.z = rt.state.z;
    if (this.isInSafeZone(rt.state.x, rt.state.z) && isWalkable(rt.state.x, rt.state.z, this.map)) {
      rt.char.safeX = rt.state.x;
      rt.char.safeZ = rt.state.z;
    }
    rt.char.exp = rt.state.exp;
    rt.char.gold = rt.state.gold;
    rt.char.level = rt.state.level;
    rt.char.statPoints = rt.state.statPoints;
    rt.lastSaveAt = Date.now();
    return this.repos.characters.saveProgress(this.toSnapshot(rt), rt.char.items);
  }
}
