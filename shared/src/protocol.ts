import { z } from 'zod';

export const MSG = {
  MOVE: 'move',
  TARGET: 'target',
  ATTACK: 'attack',
  CAST_SKILL: 'cast_skill',
  PICKUP: 'pickup',
  USE_ITEM: 'use_item',
  ENTER_PORTAL: 'enter_portal',
  INTERACT_NPC: 'interact_npc',
  ALLOCATE_STAT: 'allocate_stat',
  CHAT: 'chat',
  READY: 'ready',
} as const;

export const EV = {
  WELCOME: 'welcome',
  GAIN: 'gain',
  SYSTEM: 'system',
  ERROR: 'error',
  MONSTER_DIED: 'monster_died',
  CHAT: 'chat',
  MAP_CHANGED: 'map_changed',
  PLAYER_DIED: 'player_died',
  INVENTORY: 'inventory',
  NPC_DIALOG: 'npc_dialog',
  COMBAT_EVENT: 'combat_event',
} as const;

export const moveSchema = z.object({
  x: z.number().finite(),
  z: z.number().finite(),
  run: z.boolean().optional(),
});
export const targetSchema = z.object({ targetId: z.string().nullable() });
export const attackSchema = z.object({ targetId: z.string() });
export const castSkillSchema = z.object({
  skillId: z.string(),
  targetId: z.string().nullable().optional(),
  targetX: z.number().finite().optional(),
  targetZ: z.number().finite().optional(),
});
export const pickupSchema = z.object({ dropId: z.string() });
export const useItemSchema = z.object({ itemId: z.string() });
export const enterPortalSchema = z.object({ portalId: z.string() });
export const npcInteractSchema = z.object({ npcId: z.string() });
export const allocateStatSchema = z.object({
  stat: z.enum(['str', 'agi', 'vit', 'ene']),
});
export const chatSchema = z.object({ text: z.string().min(1).max(200) });

export type MoveIntent = z.infer<typeof moveSchema>;
export type TargetIntent = z.infer<typeof targetSchema>;
export type AttackIntent = z.infer<typeof attackSchema>;
export type CastSkillIntent = z.infer<typeof castSkillSchema>;
export type PickupIntent = z.infer<typeof pickupSchema>;
export type UseItemIntent = z.infer<typeof useItemSchema>;
export type EnterPortalIntent = z.infer<typeof enterPortalSchema>;
export type NpcInteractIntent = z.infer<typeof npcInteractSchema>;
export type AllocateStatIntent = z.infer<typeof allocateStatSchema>;
export type ChatIntent = z.infer<typeof chatSchema>;

export interface InventoryItemDTO {
  id: string;
  itemId: string;
  quantity: number;
  equipped: boolean;
}

export interface GainEvent {
  exp: number;
  gold: number;
  level: number;
  items: { itemId: string; quantity: number }[];
}

export interface InventoryEvent {
  items: InventoryItemDTO[];
}

export type CombatElement = 'physical' | 'fire' | 'lightning' | 'shield' | 'poison' | 'dark' | 'ice';
export type CombatDelivery = 'melee' | 'projectile' | 'aoe' | 'self';
export type CombatEventType =
  | 'cast'
  | 'basic_attack'
  | 'impact'
  | 'monster_attack'
  | 'boss_telegraph'
  | 'death'
  | 'respawn';

export interface CombatHit {
  targetKind: 'monster' | 'player';
  targetId: string;
  name: string;
  x: number;
  z: number;
  damage: number;
  crit: boolean;
  killed: boolean;
  shielded: boolean;
  hpAfter: number;
  maxHp: number;
  knockbackX?: number;
  knockbackZ?: number;
}

export interface CombatEvent {
  id: string;
  seq?: number;
  type: CombatEventType;
  at: number;
  sourceId: string;
  sourceKind: 'player' | 'monster' | 'npc';
  sourceName: string;
  skillId?: string;
  castId?: string;
  name: string;
  element: CombatElement;
  anim: string;
  delivery: CombatDelivery;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  radius: number;
  impactDelayMs: number;
  leadMs?: number;
  shieldDurationMs?: number;
  shieldMitigation?: number;
  cooldownMs?: number;
  training?: boolean;
  comboStep?: number;
  cameraShake?: number;
  hits: CombatHit[];
}
