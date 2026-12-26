import { gameConfigSchema, type GameConfig } from '@aetheria/shared';
import base from './config.json' with { type: 'json' };
import classes from './classes.json' with { type: 'json' };
import items from './items.json' with { type: 'json' };
import monsters from './monsters.json' with { type: 'json' };
import maps from './maps.json' with { type: 'json' };

export const gameConfig: GameConfig = gameConfigSchema.parse({
  ...base,
  classes,
  items,
  monsters,
  maps,
});

export function getClass(id: string) {
  const found = gameConfig.classes.find(c => c.id === id);
  if (!found) throw new Error(`Clase desconocida: ${id}`);
  return found;
}
export function getItem(id: string) {
  return gameConfig.items.find(i => i.id === id);
}
export function getMonster(id: string) {
  return gameConfig.monsters.find(m => m.id === id);
}
export function getMap(id: string) {
  const found = gameConfig.maps.find(m => m.id === id);
  if (!found) throw new Error(`Mapa desconocido: ${id}`);
  return found;
}
