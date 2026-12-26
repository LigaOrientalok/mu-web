import { describe, expect, it } from 'vitest';
import { gameConfig, getClass, getMap, getItem, getMonster } from '@aetheria/game-data';
import {
  MAX_LEVEL, clampPosition, computeDamage, computeDerivedStats,
  expForLevel, moveSchema, attackSchema, allocateStatSchema,
} from '@aetheria/shared';

describe('configuración', () => {
  it('carga clases, mapas, monstruos e ítems válidos', () => {
    expect(gameConfig.maxLevel).toBe(MAX_LEVEL);
    expect(gameConfig.classes).toHaveLength(4);
    expect(getClass('caballero').base.str).toBeGreaterThan(getClass('arcanista').base.str);
    expect(getMap('aurelia').type).toBe('city');
    expect(getMap('vega_ceniza').type).toBe('combat');
    expect(getMonster('lobo_sombra').mapId).toBe('vega_ceniza');
    expect(getItem('pocion_vida')?.healHp).toBeGreaterThan(0);
  });

  it('curva de EXP es monótona hasta nivel 400', () => {
    let prev = 0;
    for (let l = 2; l <= MAX_LEVEL; l++) {
      const cur = expForLevel(l, gameConfig.expCurve);
      expect(cur).toBeGreaterThan(prev);
      prev = cur;
    }
  });
});

describe('fórmulas', () => {
  it('deriva atributos según clase y equipo', () => {
    const base = computeDerivedStats(getClass('caballero'), { str: 10, agi: 10, vit: 10, ene: 10 }, 1);
    expect(base.maxHp).toBeGreaterThan(0);
    expect(base.moveSpeed).toBeGreaterThan(0);
    const geared = computeDerivedStats(getClass('caballero'), { str: 10, agi: 10, vit: 10, ene: 10 }, 1, [getItem('espada_heno')!]);
    expect(geared.dmgMax).toBeGreaterThan(base.dmgMax);
  });

  it('calcula daño con críticos y defensas', () => {
    const stats = computeDerivedStats(getClass('caballero'), { str: 20, agi: 10, vit: 10, ene: 10 }, 10);
    const critRolls = [0.5, 0.001];
    const res = computeDamage(stats, 5, gameConfig, 1, () => critRolls.shift() ?? 0);
    expect(res.damage).toBeGreaterThan(0);
    expect(res.crit).toBe(true);
    const noCritRolls = [0.5, 0.9];
    const noCrit = computeDamage(stats, 5, gameConfig, 1, () => noCritRolls.shift() ?? 0);
    expect(noCrit.crit).toBe(false);
    expect(noCrit.damage).toBeLessThan(res.damage);
  });

  it('acota posiciones dentro del mapa', () => {
    expect(clampPosition(9999, -9999, 70, 70)).toEqual({ x: 33.5, z: -33.5 });
  });
});

describe('protocolo', () => {
  it('valida intents y rechaza valores maliciosos', () => {
    expect(moveSchema.safeParse({ x: 1, z: 2 }).success).toBe(true);
    expect(moveSchema.safeParse({ x: NaN, z: 2 }).success).toBe(false);
    expect(attackSchema.safeParse({ targetId: 'm:1' }).success).toBe(true);
    expect(allocateStatSchema.safeParse({ stat: 'str' }).success).toBe(true);
    expect(allocateStatSchema.safeParse({ stat: 'admin' }).success).toBe(false);
  });
});
