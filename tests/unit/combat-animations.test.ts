import { describe, expect, it, vi } from 'vitest';
import { getMap, getMonster, gameConfig } from '@aetheria/game-data';
import { EV } from '@aetheria/shared';
import { WorldRoom } from '@aetheria/game-server/dist/room.js';
import { WorldState, PlayerState, MonsterState } from '@aetheria/game-server/dist/state.js';

function makeCombatRoom(mapId = 'vega_ceniza') {
  const room: any = Object.create(WorldRoom.prototype);
  room.players = new Map();
  room.monsters = new Map();
  room.state = new WorldState();
  room.state.mapId = mapId;
  room.map = getMap(mapId);
  room.config = gameConfig;
  room.rng = () => 0.5;
  room.combatSeq = 0;
  room.sentCombat = [];
  room.broadcast = (ev: string, payload: any) => {
    if (ev === EV.COMBAT_EVENT) room.sentCombat.push(payload);
  };
  room.checkMonsterAggro = () => {};
  room.grantRewards = async () => {};
  room.killPlayer = (rt: any) => { rt.state.dead = true; rt.state.anim = 'death'; };
  return room;
}

function addPlayer(room: any, id: string, classId: string, x: number, z: number) {
  const ps = new PlayerState();
  ps.id = id;
  ps.name = id;
  ps.classId = classId;
  ps.level = 10;
  ps.x = x;
  ps.z = z;
  ps.hp = 300;
  ps.maxHp = 300;
  room.state.players.set(id, ps);
  const cls = gameConfig.classes.find((c: any) => c.id === classId)!;
  const rt: any = {
    client: { sessionId: 'sess-' + id, send: () => {} },
    state: ps,
    char: {
      id, class: classId, level: 10, exp: 0, gold: 0, statPoints: 0,
      attributes: { str: 30, agi: 25, vit: 20, ene: 20 },
      items: [],
    },
    lastAttackAt: 0,
    comboStep: 0,
    lastComboAt: 0,
    attackToggle: false,
    shieldUntil: 0,
    shieldMitigation: 0,
  };
  void cls;
  room.players.set('sess-' + id, rt);
  return rt;
}

function addMonster(room: any, id: string, defId: string, x: number, z: number, hp = 5000) {
  const def = getMonster(defId)!;
  const ms = new MonsterState();
  ms.id = id;
  ms.defId = defId;
  ms.name = def.name;
  ms.x = x;
  ms.z = z;
  ms.hp = hp;
  ms.maxHp = hp;
  ms.training = true;
  room.state.monsters.set(id, ms);
  const rt: any = {
    state: ms, def, aggroTargetId: '', aggroUntil: 0, swingToggle: false,
    bossWindupUntil: 0, deadAt: 0, respawnAt: 0, lastAttackAt: 0, nextBossAoeAt: 0,
    removedFromState: false,
  };
  room.monsters.set(id, rt);
  return rt;
}

describe('ACTUALIZACIÓN 3 - combate sincronizado y feedback', () => {
  it('emitCombat asigna seq estrictamente creciente e id único', () => {
    const room = makeCombatRoom();
    room.emitCombat({ id: 'e1', type: 'basic_attack', at: 1, sourceId: 'p1', sourceKind: 'player', sourceName: 'P', name: 'Ataque', element: 'physical', anim: 'attack', delivery: 'melee', fromX: 0, fromZ: 0, toX: 1, toZ: 0, radius: 1, impactDelayMs: 200, hits: [] });
    room.emitCombat({ id: 'e2', type: 'basic_attack', at: 2, sourceId: 'p1', sourceKind: 'player', sourceName: 'P', name: 'Ataque', element: 'physical', anim: 'attack', delivery: 'melee', fromX: 0, fromZ: 0, toX: 1, toZ: 0, radius: 1, impactDelayMs: 200, hits: [] });
    expect(room.sentCombat).toHaveLength(2);
    expect(room.sentCombat[0].seq).toBe(1);
    expect(room.sentCombat[1].seq).toBe(2);
  });

  it('computeKnockback normaliza dirección, escala por crit/kill y evita NaN en distancia 0', () => {
    const room = makeCombatRoom();
    expect(room.computeKnockback(0, 0, 3, 4, false, false)).toEqual({ knockbackX: 0.48, knockbackZ: 0.64 });
    const c = room.computeKnockback(0, 0, 0, 5, true, false);
    expect(c.knockbackX).toBe(0);
    expect(c.knockbackZ).toBe(1.35);
    const k = room.computeKnockback(2, 2, 2, 2, false, false);
    expect(k).toEqual({});
  });

  it('applyDamageToPlayer aplica knockback solo sin escudo ni muerte y no mueve x/z autoritativos', () => {
    const room = makeCombatRoom();
    const p = addPlayer(room, 'p1', 'caballero', 5, 0);
    const now = Date.now();
    const h1 = room.applyDamageToPlayer(p, 10, 'Goblin', now, 0, 0);
    expect(h1.knockbackX).toBe(0.8);
    expect(h1.knockbackZ).toBe(0);
    expect(p.state.x).toBe(5);
    expect(p.state.z).toBe(0);

    p.shieldUntil = now + 5000;
    p.shieldMitigation = 0.5;
    const h2 = room.applyDamageToPlayer(p, 10, 'Goblin', now + 10, 0, 0);
    expect(h2.shielded).toBe(true);
    expect(h2.damage).toBe(5);
    expect(h2.knockbackX).toBeUndefined();

    p.shieldUntil = 0;
    const h3 = room.applyDamageToPlayer(p, 9999, 'Goblin', now + 20, 0, 0);
    expect(h3.killed).toBe(true);
    expect(h3.knockbackX).toBeUndefined();
    expect(p.state.dead).toBe(true);
  });

  it('performPlayerAttack melee cicla comboStep 1-2-3 con anim combo y reinicia tras ventana', () => {
    const room = makeCombatRoom();
    const p = addPlayer(room, 'pk', 'caballero', 0, 0);
    const m = addMonster(room, 'm1', 'goblin_saqueador', 1.4, 0, 50000);
    const base = Date.now();
    let t = base;
    const spy = vi.spyOn(Date, 'now').mockImplementation(() => t);
    try {
      const steps: Array<{ comboStep?: number; anim: string; delivery: string; seq?: number; kb?: number }> = [];
      for (let i = 0; i < 4; i++) {
        t = base + i * 900;
        room.performPlayerAttack(p, 'm1');
        const ev = room.sentCombat[room.sentCombat.length - 1];
        steps.push({ comboStep: ev.comboStep, anim: ev.anim, delivery: ev.delivery, seq: ev.seq, kb: ev.hits[0]?.knockbackX });
      }
      expect(steps.map(s => s.comboStep)).toEqual([1, 2, 3, 1]);
      expect(steps.map(s => s.anim)).toEqual(['attack2', 'attack', 'combo', 'attack']);
      expect(steps.every(s => s.delivery === 'melee')).toBe(true);
      expect(steps.every(s => s.kb !== undefined && s.kb > 0)).toBe(true);
      expect(steps[3].seq!).toBeGreaterThan(steps[0].seq!);

      t += 2500;
      room.performPlayerAttack(p, 'm1');
      const afterGap = room.sentCombat[room.sentCombat.length - 1];
      expect(afterGap.comboStep).toBe(1);
      expect(p.state.x).toBe(0);
      expect(m.state.x).toBe(1.4);
    } finally {
      spy.mockRestore();
    }
  });

  it('performPlayerAttack a distancia usa delivery projectile, cast para arcanista y sin comboStep', () => {
    const room = makeCombatRoom();
    const p = addPlayer(room, 'pa', 'arcanista', 0, 0);
    addMonster(room, 'm2', 'goblin_saqueador', 7, 0, 50000);
    room.performPlayerAttack(p, 'm2');
    expect(room.sentCombat).toHaveLength(1);
    const ev = room.sentCombat[0];
    expect(ev.delivery).toBe('projectile');
    expect(ev.anim).toBe('cast');
    expect(ev.comboStep).toBeUndefined();
  });
});
