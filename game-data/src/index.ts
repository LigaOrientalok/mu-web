import { gameConfigSchema, type CityLayout, type GameConfig, type MapDef, type NpcDef, type ObstacleDef } from '@aetheria/shared';
import base from './config.json' with { type: 'json' };
import classes from './classes.json' with { type: 'json' };
import items from './items.json' with { type: 'json' };
import monsters from './monsters.json' with { type: 'json' };
import maps from './maps.json' with { type: 'json' };
import lorenciaLayout from './lorencia.json' with { type: 'json' };

function layoutToCollisions(layout: CityLayout): ObstacleDef[] {
  const obstacles: ObstacleDef[] = [];
  for (const s of layout.structures) {
    if (s.kind === 'gate') {
      const cos = Math.cos(s.rotation), sin = Math.sin(s.rotation);
      for (const sign of [-1, 1]) {
        const lx = sign * (s.width / 2 - 0.45);
        obstacles.push({
          kind: 'circle',
          x: s.x + lx * cos,
          z: s.z + lx * sin,
          radius: 0.7,
          label: `${s.id}_pillar`,
        });
      }
    } else {
      const aligned = Math.abs(Math.cos(s.rotation)) > 0.7;
      const sw = aligned ? s.width : s.depth;
      const sd = aligned ? s.depth : s.width;
      obstacles.push({ kind: 'box', x: s.x, z: s.z, width: sw, depth: sd, label: s.id });
    }
  }
  for (const w of layout.walls) {
    obstacles.push({ kind: 'box', x: w.x, z: w.z, width: w.width, depth: w.depth, label: 'wall' });
  }
  obstacles.push({ kind: 'circle', x: layout.fountain.x, z: layout.fountain.z, radius: layout.fountain.radius, label: 'fountain' });
  for (const t of layout.trees) {
    obstacles.push({ kind: 'circle', x: t.x, z: t.z, radius: t.radius * 0.6, label: 'tree' });
  }
  return obstacles;
}

const parsedLayout: CityLayout = lorenciaLayout as CityLayout;
const enrichedMaps = maps.map(m => m.id === 'lorencia'
  ? { ...m, layout: parsedLayout, obstacles: layoutToCollisions(parsedLayout), npcs: parsedLayout.npcs }
  : m);

export const gameConfig: GameConfig = gameConfigSchema.parse({
  ...base,
  classes,
  items,
  monsters,
  maps: enrichedMaps,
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
export function getMap(id: string): MapDef {
  const normalized = id === 'aurelia' ? 'lorencia' : id;
  const found = gameConfig.maps.find(m => m.id === normalized);
  if (!found) throw new Error(`Mapa desconocido: ${id}`);
  return found;
}
export function getNpc(id: string): NpcDef | undefined {
  for (const map of gameConfig.maps) {
    const found = map.npcs.find(n => n.id === id);
    if (found) return found;
  }
  return undefined;
}
