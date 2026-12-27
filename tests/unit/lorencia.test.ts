import { describe, expect, it } from 'vitest';
import { getMap, getNpc } from '@aetheria/game-data';
import { findPath, isWalkable, moveWithCollisions, validateSpawn } from '@aetheria/shared';

const lorencia = getMap('lorencia');

describe('Lorencia: layout, navegación y NPCs', () => {
  it('define ciudad completa con estructura, obstáculos, portales y NPCs', () => {
    expect(lorencia.type).toBe('city');
    expect(lorencia.spawn).toEqual({ x: 0, z: 6 });
    expect(lorencia.layout).toBeDefined();
    expect(lorencia.layout!.structures.length).toBeGreaterThanOrEqual(15);
    expect(lorencia.obstacles.length).toBeGreaterThan(40);
    expect(lorencia.npcs).toHaveLength(4);
    expect(lorencia.portals.length).toBe(4);
    expect(getMap('aurelia').id).toBe('lorencia');
    expect(getNpc('guia_elena')?.name).toBe('Guía Elena');
    expect(getNpc('herrero_dorn')?.name).toBe('Herrero Dorn');
    expect(getNpc('comerciante_lira')?.name).toBe('Comerciante Lira');
    expect(getNpc('guardia_roland')?.name).toBe('Guardia Roland');
  });

  it('el spawn es transitable, los NPCs tienen punto de acceso y la herrería bloquea', () => {
    expect(isWalkable(lorencia.spawn.x, lorencia.spawn.z, lorencia)).toBe(true);
    for (const npc of lorencia.npcs) {
      const near = validateSpawn(npc.x, npc.z, lorencia);
      expect(isWalkable(near.x, near.z, lorencia)).toBe(true);
      expect(Math.hypot(near.x - npc.x, near.z - npc.z)).toBeLessThan(2.5);
    }
    expect(isWalkable(-14, -11, lorencia)).toBe(false);
    const spawn = validateSpawn(0, 0, lorencia);
    expect(isWalkable(spawn.x, spawn.z, lorencia)).toBe(true);
  });

  it('encuentra una ruta que rodea las estructuras y todos los waypoints son transitables', () => {
    const path = findPath({ x: -22, z: -11 }, { x: -6, z: -11 }, lorencia);
    expect(path.length).toBeGreaterThan(1);
    for (const p of path) expect(isWalkable(p.x, p.z, lorencia)).toBe(true);
    expect(path.some(p => Math.abs(p.x + 14) < 3 && Math.abs(p.z + 11) < 3)).toBe(false);
  });

  it('moveWithCollisions impide atravesar paredes y respeta límites del mapa', () => {
    const blocked = moveWithCollisions({ x: -17, z: -11 }, 7, 0, lorencia);
    expect(blocked.x).toBeLessThan(-14);
    const edge = moveWithCollisions({ x: 0, z: 0 }, 999, 999, lorencia);
    expect(edge.x).toBeLessThanOrEqual(lorencia.width / 2 - 1);
    expect(edge.z).toBeLessThanOrEqual(lorencia.depth / 2 - 1);
  });
});
