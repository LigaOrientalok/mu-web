import type { Attributes, ClassDef, ExpCurve, GameConfig, ItemDef } from './config.js';
import { MAX_LEVEL } from './config.js';

export interface DerivedStats {
  maxHp: number;
  maxMp: number;
  dmgMin: number;
  dmgMax: number;
  defense: number;
  attackIntervalMs: number;
  moveSpeed: number;
  attackRange: number;
  critChance: number;
}

export function expForLevel(level: number, curve: ExpCurve): number {
  const clamped = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
  return Math.floor(curve.base * Math.pow(clamped, curve.exponent) + curve.linear * clamped);
}

export function expRemaining(level: number, exp: number, curve: ExpCurve): { needed: number; current: number; next: number } {
  if (level >= MAX_LEVEL) return { needed: 0, current: 0, next: 0 };
  const current = expForLevel(level, curve);
  const next = expForLevel(level + 1, curve);
  return { needed: Math.max(1, next - current), current: Math.max(0, exp - current), next };
}

export function computeDerivedStats(
  cls: ClassDef,
  attributes: Attributes,
  level: number,
  equipped: ItemDef[] = []
): DerivedStats {
  const bonus: Attributes = { str: 0, agi: 0, vit: 0, ene: 0 };
  let flatDefense = 0;
  let dmgBonusMin = 0;
  let dmgBonusMax = 0;
  for (const item of equipped) {
    if (item.bonus) {
      bonus.str += item.bonus.str ?? 0;
      bonus.agi += item.bonus.agi ?? 0;
      bonus.vit += item.bonus.vit ?? 0;
      bonus.ene += item.bonus.ene ?? 0;
    }
    flatDefense += item.defense ?? 0;
    if (item.damageBonus) {
      dmgBonusMin += item.damageBonus[0];
      dmgBonusMax += item.damageBonus[1];
    }
  }
  const str = attributes.str + bonus.str;
  const agi = attributes.agi + bonus.agi;
  const vit = attributes.vit + bonus.vit;
  const ene = attributes.ene + bonus.ene;

  return {
    maxHp: Math.floor(cls.baseHp + level * 10 + vit * cls.hpPerVit),
    maxMp: Math.floor(cls.baseMp + level * 4 + ene * cls.mpPerEne),
    dmgMin: Math.floor(cls.baseDamage[0] + level * 1.5 + str * cls.damagePerStr + dmgBonusMin),
    dmgMax: Math.floor(cls.baseDamage[1] + level * 2.1 + str * cls.damagePerStr * 1.3 + dmgBonusMax),
    defense: Math.floor(agi * cls.defensePerAgi + vit * cls.defensePerVit + flatDefense),
    attackIntervalMs: Math.max(250, Math.round(cls.attackIntervalMs - agi * 1.2)),
    moveSpeed: cls.moveSpeed + Math.min(2.5, agi * 0.01),
    attackRange: cls.attackRange,
    critChance: Math.min(0.5, agi * 0.0015),
  };
}

export interface DamageResult {
  damage: number;
  crit: boolean;
}

export function computeDamage(
  stats: Pick<DerivedStats, 'dmgMin' | 'dmgMax' | 'critChance'>,
  targetDefense: number,
  config: GameConfig,
  multiplier = 1,
  rng: () => number = Math.random
): DamageResult {
  const span = Math.max(1, stats.dmgMax - stats.dmgMin + 1);
  const roll = stats.dmgMin + Math.floor(rng() * span);
  const crit = rng() < stats.critChance;
  const mitigated = Math.max(
    config.combat.minDamage,
    Math.floor((roll * multiplier - targetDefense * config.combat.defenseMitigationFactor) * (crit ? config.combat.critMultiplier : 1))
  );
  return { damage: Math.max(config.combat.minDamage, mitigated), crit };
}

export function distance2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

export function clampPosition(x: number, z: number, width: number, depth: number): { x: number; z: number } {
  const margin = 1.5;
  return {
    x: Math.max(-width / 2 + margin, Math.min(width / 2 - margin, x)),
    z: Math.max(-depth / 2 + margin, Math.min(depth / 2 - margin, z)),
  };
}
