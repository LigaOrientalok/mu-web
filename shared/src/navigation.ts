import type { MapDef, ObstacleDef } from './config.js';
import { clampPosition } from './formulas.js';

export const PLAYER_RADIUS = 0.45;
export const MAP_MARGIN = 1.5;
const GRID_STEP = 1;

export interface Point2D { x: number; z: number }

interface NavGrid {
  cols: number;
  rows: number;
  blocked: Uint8Array;
}

const gridCache = new WeakMap<MapDef, NavGrid>();

function insideBounds(x: number, z: number, map: MapDef): boolean {
  return Math.abs(x) <= map.width / 2 - MAP_MARGIN && Math.abs(z) <= map.depth / 2 - MAP_MARGIN;
}

function hitsObstacle(x: number, z: number, ob: ObstacleDef, radius: number): boolean {
  if (ob.kind === 'box') {
    return Math.abs(x - ob.x) < ob.width / 2 + radius && Math.abs(z - ob.z) < ob.depth / 2 + radius;
  }
  return Math.hypot(x - ob.x, z - ob.z) < ob.radius + radius;
}

export function isWalkable(x: number, z: number, map: MapDef, radius = PLAYER_RADIUS): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (!insideBounds(x, z, map)) return false;
  for (const ob of map.obstacles) {
    if (hitsObstacle(x, z, ob, radius)) return false;
  }
  for (const npc of map.npcs) {
    if (Math.hypot(x - npc.x, z - npc.z) < 0.55 + radius) return false;
  }
  return true;
}

function cellIndex(cx: number, cz: number, cols: number): number {
  return cz * cols + cx;
}

function cellCenter(cx: number, cz: number, map: MapDef): Point2D {
  return {
    x: -map.width / 2 + (cx + 0.5) * GRID_STEP,
    z: -map.depth / 2 + (cz + 0.5) * GRID_STEP,
  };
}

function getNavGrid(map: MapDef): NavGrid {
  const cached = gridCache.get(map);
  if (cached) return cached;
  const cols = Math.floor(map.width / GRID_STEP);
  const rows = Math.floor(map.depth / GRID_STEP);
  const blocked = new Uint8Array(cols * rows);
  for (let cz = 0; cz < rows; cz++) {
    for (let cx = 0; cx < cols; cx++) {
      const p = cellCenter(cx, cz, map);
      if (!isWalkable(p.x, p.z, map)) blocked[cellIndex(cx, cz, cols)] = 1;
    }
  }
  const grid = { cols, rows, blocked };
  gridCache.set(map, grid);
  return grid;
}

function nearestWalkableCell(cx: number, cz: number, grid: NavGrid): number {
  const { cols, rows, blocked } = grid;
  const sx = Math.max(0, Math.min(cols - 1, cx));
  const sz = Math.max(0, Math.min(rows - 1, cz));
  if (!blocked[cellIndex(sx, sz, cols)]) return cellIndex(sx, sz, cols);
  for (let r = 1; r < Math.max(cols, rows); r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = sx + dx, z = sz + dz;
        if (x < 0 || z < 0 || x >= cols || z >= rows) continue;
        const idx = cellIndex(x, z, cols);
        if (!blocked[idx]) return idx;
      }
    }
  }
  return -1;
}

function toCell(p: Point2D, grid: NavGrid, map: MapDef): number {
  const cx = Math.floor((p.x + map.width / 2) / GRID_STEP);
  const cz = Math.floor((p.z + map.depth / 2) / GRID_STEP);
  return nearestWalkableCell(cx, cz, grid);
}

class MinHeap {
  private data: { idx: number; f: number }[] = [];
  get length() { return this.data.length; }
  push(item: { idx: number; f: number }) {
    const d = this.data;
    d.push(item);
    let i = d.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (d[p].f <= d[i].f) break;
      [d[p], d[i]] = [d[i], d[p]];
      i = p;
    }
  }
  pop(): { idx: number; f: number } | undefined {
    const d = this.data;
    if (d.length === 0) return undefined;
    const top = d[0];
    const last = d.pop()!;
    if (d.length > 0) {
      d[0] = last;
      let i = 0;
      while (true) {
        const l = i * 2 + 1, r = l + 1;
        let s = i;
        if (l < d.length && d[l].f < d[s].f) s = l;
        if (r < d.length && d[r].f < d[s].f) s = r;
        if (s === i) break;
        [d[i], d[s]] = [d[s], d[i]];
        i = s;
      }
    }
    return top;
  }
}

const DIRECTIONS = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
];

function hasLineOfSight(a: Point2D, b: Point2D, map: MapDef): boolean {
  const dist = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.ceil(dist / 0.25);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (!isWalkable(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, map)) return false;
  }
  return true;
}

export function findPath(from: Point2D, to: Point2D, map: MapDef): Point2D[] {
  if (from.x === to.x && from.z === to.z) return [];
  if (hasLineOfSight(from, to, map)) return [{ x: to.x, z: to.z }];

  const grid = getNavGrid(map);
  const start = toCell(from, grid, map);
  const goal = toCell(to, grid, map);
  if (start < 0 || goal < 0) return [];

  const total = grid.cols * grid.rows;
  const gScore = new Float32Array(total).fill(Infinity);
  const cameFrom = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);
  const heap = new MinHeap();
  const gx = goal % grid.cols, gz = Math.floor(goal / grid.cols);
  gScore[start] = 0;
  heap.push({ idx: start, f: Math.hypot((start % grid.cols) - gx, Math.floor(start / grid.cols) - gz) });

  while (heap.length > 0) {
    const current = heap.pop()!;
    if (closed[current.idx]) continue;
    closed[current.idx] = 1;
    if (current.idx === goal) break;
    const cx = current.idx % grid.cols;
    const cz = Math.floor(current.idx / grid.cols);
    for (const [dx, dz, cost] of DIRECTIONS) {
      const nx = cx + dx, nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= grid.cols || nz >= grid.rows) continue;
      const nIdx = cellIndex(nx, nz, grid.cols);
      if (grid.blocked[nIdx] || closed[nIdx]) continue;
      if (dx !== 0 && dz !== 0) {
        if (grid.blocked[cellIndex(cx + dx, cz, grid.cols)] || grid.blocked[cellIndex(cx, cz + dz, grid.cols)]) continue;
      }
      const tentative = gScore[current.idx] + cost;
      if (tentative < gScore[nIdx]) {
        gScore[nIdx] = tentative;
        cameFrom[nIdx] = current.idx;
        const h = Math.hypot(nx - gx, nz - gz);
        heap.push({ idx: nIdx, f: tentative + h });
      }
    }
  }

  if (cameFrom[goal] === -1 && goal !== start) return [];
  const raw: Point2D[] = [];
  let idx = goal;
  while (idx !== start && idx !== -1) {
    const cx = idx % grid.cols, cz = Math.floor(idx / grid.cols);
    raw.push(cellCenter(cx, cz, map));
    idx = cameFrom[idx];
  }
  raw.reverse();
  if (isWalkable(to.x, to.z, map) && hasLineOfSight(raw[raw.length - 1] ?? from, to, map)) {
    raw.push({ x: to.x, z: to.z });
  }

  const smoothed: Point2D[] = [];
  let anchor = from;
  let i = 0;
  while (i < raw.length) {
    let furthest = i;
    for (let j = raw.length - 1; j > i; j--) {
      if (hasLineOfSight(anchor, raw[j], map)) { furthest = j; break; }
    }
    smoothed.push(raw[furthest]);
    anchor = raw[furthest];
    i = furthest + 1;
  }
  return smoothed;
}

export function moveWithCollisions(from: Point2D, dx: number, dz: number, map: MapDef): Point2D {
  const full = { x: from.x + dx, z: from.z + dz };
  if (isWalkable(full.x, full.z, map)) return full;
  const xOnly = { x: from.x + dx, z: from.z };
  if (isWalkable(xOnly.x, xOnly.z, map)) return xOnly;
  const zOnly = { x: from.x, z: from.z + dz };
  if (isWalkable(zOnly.x, zOnly.z, map)) return zOnly;
  return { x: from.x, z: from.z };
}

export function validateSpawn(x: number, z: number, map: MapDef): Point2D {
  if (isWalkable(x, z, map)) return { x, z };
  const clamped = clampPosition(x, z, map.width, map.depth);
  if (isWalkable(clamped.x, clamped.z, map)) return clamped;
  const grid = getNavGrid(map);
  const idx = toCell(clamped, grid, map);
  if (idx >= 0) {
    const p = cellCenter(idx % grid.cols, Math.floor(idx / grid.cols), map);
    if (isWalkable(p.x, p.z, map)) return p;
  }
  const spawn = { x: map.spawn.x, z: map.spawn.z };
  if (isWalkable(spawn.x, spawn.z, map)) return spawn;
  return cellCenter(Math.floor(grid.cols / 2), Math.floor(grid.rows / 2), map);
}
