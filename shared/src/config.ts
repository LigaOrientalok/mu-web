import { z } from 'zod';

export const MAX_LEVEL = 400;
export const CLASS_IDS = ['caballero', 'arcanista', 'exploradora', 'hibrido'] as const;
export type ClassId = (typeof CLASS_IDS)[number];

export const attributeSchema = z.object({
  str: z.number().int().min(1).max(500),
  agi: z.number().int().min(1).max(500),
  vit: z.number().int().min(1).max(500),
  ene: z.number().int().min(1).max(500),
});
export type Attributes = z.infer<typeof attributeSchema>;
export type AttributeKey = keyof Attributes;

export const SKILL_ELEMENTS = ['physical', 'fire', 'lightning', 'shield', 'poison', 'dark', 'ice'] as const;
export type SkillElement = (typeof SKILL_ELEMENTS)[number];
export const SKILL_DELIVERIES = ['melee', 'projectile', 'aoe', 'self'] as const;
export type SkillDelivery = (typeof SKILL_DELIVERIES)[number];

export const skillDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  mpCost: z.number().min(0),
  cooldownMs: z.number().int().min(0),
  range: z.number().positive(),
  damageMultiplier: z.number().positive(),
  aoeRadius: z.number().positive().optional(),
  unlockLevel: z.number().int().min(1).max(MAX_LEVEL).default(1),
  element: z.enum(SKILL_ELEMENTS).default('physical'),
  delivery: z.enum(SKILL_DELIVERIES).default('melee'),
  anim: z.string().default('attack'),
  impactDelayMs: z.number().int().min(0).default(350),
  leadMs: z.number().int().min(0).default(0),
  shieldDurationMs: z.number().int().min(0).default(0),
  shieldMitigation: z.number().min(0).max(0.95).default(0),
  description: z.string().default(''),
});
export type SkillDef = z.infer<typeof skillDefSchema>;

export const classDefSchema = z.object({
  id: z.enum(CLASS_IDS),
  name: z.string().min(1),
  description: z.string(),
  base: attributeSchema,
  baseHp: z.number().int().positive(),
  baseMp: z.number().int().positive(),
  hpPerVit: z.number().positive(),
  mpPerEne: z.number().positive(),
  baseDamage: z.tuple([z.number().positive(), z.number().positive()]),
  damagePerStr: z.number().positive(),
  defensePerAgi: z.number().positive(),
  defensePerVit: z.number().positive(),
  moveSpeed: z.number().positive(),
  attackRange: z.number().positive(),
  attackIntervalMs: z.number().int().positive(),
  skills: z.array(skillDefSchema).min(1),
  hybridUnlockLevel: z.number().int().positive().optional(),
});
export type ClassDef = z.infer<typeof classDefSchema>;

export const expCurveSchema = z.object({
  model: z.literal('polynomial'),
  base: z.number().positive(),
  exponent: z.number().positive(),
  linear: z.number().min(0),
  maxLevel: z.literal(MAX_LEVEL),
});
export type ExpCurve = z.infer<typeof expCurveSchema>;

export const itemDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: z.enum(['consumable', 'equipment']),
  slot: z.enum(['weapon', 'armor', 'helm', 'boots']).optional(),
  rarity: z.enum(['comun', 'raro', 'epico']),
  healHp: z.number().int().min(0).optional(),
  healMp: z.number().int().min(0).optional(),
  bonus: attributeSchema.partial().optional(),
  defense: z.number().int().min(0).optional(),
  damageBonus: z.tuple([z.number(), z.number()]).optional(),
  price: z.number().int().min(0),
});
export type ItemDef = z.infer<typeof itemDefSchema>;

export const monsterDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  mapId: z.string().min(1),
  level: z.number().int().min(1),
  hp: z.number().int().positive(),
  damage: z.tuple([z.number().int().min(1), z.number().int().min(1)]),
  defense: z.number().int().min(0),
  exp: z.number().int().positive(),
  gold: z.tuple([z.number().int().min(0), z.number().int().min(0)]),
  moveSpeed: z.number().positive(),
  aggroRadius: z.number().positive(),
  attackRange: z.number().positive(),
  attackIntervalMs: z.number().int().positive(),
  respawnMs: z.number().int().positive(),
  radius: z.number().positive(),
  color: z.string().min(4),
  spawn: z.array(z.object({ x: z.number(), z: z.number() })).min(1),
  drops: z.array(z.object({ itemId: z.string(), chance: z.number().min(0).max(1) })),
  modelKey: z.string().default(''),
  displayScale: z.number().positive().default(1),
  element: z.enum(SKILL_ELEMENTS).default('physical'),
  attackKind: z.enum(['melee', 'projectile']).default('melee'),
  attackAnim: z.string().default('attack'),
  isBoss: z.boolean().default(false),
  bossAoe: z.object({
    name: z.string().min(1),
    cooldownMs: z.number().int().positive(),
    radius: z.number().positive(),
    windupMs: z.number().int().positive(),
    multiplier: z.number().positive(),
    range: z.number().positive(),
    anim: z.string().default('skill'),
  }).optional(),
});
export type MonsterDef = z.infer<typeof monsterDefSchema>;

export const portalDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  x: z.number(),
  z: z.number(),
  radius: z.number().positive(),
  targetMap: z.string().min(1),
  targetX: z.number(),
  targetZ: z.number(),
});
export type PortalDef = z.infer<typeof portalDefSchema>;

export const obstacleDefSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('box'),
    x: z.number(), z: z.number(),
    width: z.number().positive(), depth: z.number().positive(),
    label: z.string().optional(),
  }),
  z.object({
    kind: z.literal('circle'),
    x: z.number(), z: z.number(),
    radius: z.number().positive(),
    label: z.string().optional(),
  }),
]);
export type ObstacleDef = z.infer<typeof obstacleDefSchema>;

export const npcDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: z.enum(['herrero', 'comerciante', 'bienvenida', 'guardia']),
  x: z.number(), z: z.number(),
  rotation: z.number(),
  dialogue: z.array(z.string().min(1)).min(1),
});
export type NpcDef = z.infer<typeof npcDefSchema>;

export const structureDefSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['house', 'smithy', 'shop', 'gate', 'tower']),
  x: z.number(), z: z.number(),
  width: z.number().positive(), depth: z.number().positive(), height: z.number().positive(),
  rotation: z.number().default(0),
  wallColor: z.string().min(4),
  roofColor: z.string().min(4),
});
export type StructureDef = z.infer<typeof structureDefSchema>;

export const treeDefSchema = z.object({
  x: z.number(), z: z.number(),
  radius: z.number().positive(), height: z.number().positive(),
  kind: z.enum(['oak', 'pine']),
});
export type TreeDef = z.infer<typeof treeDefSchema>;

export const cityLayoutSchema = z.object({
  structures: z.array(structureDefSchema),
  trees: z.array(treeDefSchema),
  lanterns: z.array(z.object({ x: z.number(), z: z.number() })),
  fountain: z.object({ x: z.number(), z: z.number(), radius: z.number().positive() }),
  walls: z.array(z.object({ x: z.number(), z: z.number(), width: z.number().positive(), depth: z.number().positive(), height: z.number().positive() })),
  npcs: z.array(npcDefSchema),
});
export type CityLayout = z.infer<typeof cityLayoutSchema>;

export const mapDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: z.enum(['city', 'combat']),
  width: z.number().positive(),
  depth: z.number().positive(),
  spawn: z.object({ x: z.number(), z: z.number() }),
  safeRadius: z.number().min(0).default(0),
  ambientColor: z.string().min(4),
  groundColor: z.string().min(4),
  portals: z.array(portalDefSchema),
  obstacles: z.array(obstacleDefSchema).default([]),
  npcs: z.array(npcDefSchema).default([]),
  layout: cityLayoutSchema.optional(),
  extraSpawns: z.array(z.object({
    defId: z.string().min(1),
    x: z.number(),
    z: z.number(),
    training: z.boolean().default(false),
  })).default([]),
});
export type MapDef = z.infer<typeof mapDefSchema>;

export const gameConfigSchema = z.object({
  version: z.string(),
  maxLevel: z.literal(MAX_LEVEL),
  startingStatPoints: z.number().int().min(0),
  statPointsPerLevel: z.number().int().min(1),
  expCurve: expCurveSchema,
  classes: z.array(classDefSchema).min(3),
  items: z.array(itemDefSchema).min(1),
  monsters: z.array(monsterDefSchema).min(1),
  maps: z.array(mapDefSchema).min(1),
  combat: z.object({
    defenseMitigationFactor: z.number().min(0).max(1),
    minDamage: z.number().int().min(1),
    critChancePerAgi: z.number().min(0),
    critMultiplier: z.number().min(1),
    lootPickupRadius: z.number().positive(),
    lootTtlMs: z.number().int().positive(),
  }),
});
export type GameConfig = z.infer<typeof gameConfigSchema>;
