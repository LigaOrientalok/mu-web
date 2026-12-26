/**
 * MU Web - Prototype
 * Top-down action RPG inspired by MU Online.
 * Single-file vanilla JS, canvas rendering.
 */

// ========== CONFIG ==========
const TILE = 48; // world tile size
const MAP_W = 60;
const MAP_H = 60;
const WORLD_W = MAP_W * TILE;
const WORLD_H = MAP_H * TILE;

const CLASS_DEFS = {
  dk: {
    name: 'Dark Knight',
    icon: '⚔',
    color: '#d7b46a',
    hp: 120, mp: 40,
    str: 28, agi: 20, vit: 25, ene: 10,
    dmgBase: [6, 10], defBase: 4, aspd: 1.0, range: 46,
    skill1: { name: 'Golpe', icon: '⚔', cost: 0, cd: 700, type: 'melee' },
    skill2: { name: 'Twisting', icon: '🌀', cost: 12, cd: 3200, type: 'aoe', radius: 90, dmgMult: 1.6 },
  },
  dw: {
    name: 'Dark Wizard',
    icon: '✦',
    color: '#8ab4ff',
    hp: 80, mp: 120,
    str: 14, agi: 18, vit: 18, ene: 30,
    dmgBase: [4, 7], defBase: 2, aspd: 0.9, range: 220,
    skill1: { name: 'Energía', icon: '✦', cost: 4, cd: 800, type: 'projectile', projSpeed: 420, dmgMult: 1.2 },
    skill2: { name: 'Meteorito', icon: '☄', cost: 28, cd: 4500, type: 'aoe', radius: 110, dmgMult: 2.2 },
  },
  elf: {
    name: 'Elf',
    icon: '➹',
    color: '#9ad46a',
    hp: 95, mp: 80,
    str: 18, agi: 28, vit: 20, ene: 18,
    dmgBase: [5, 9], defBase: 3, aspd: 1.2, range: 240,
    skill1: { name: 'Flecha', icon: '➹', cost: 3, cd: 550, type: 'projectile', projSpeed: 520, dmgMult: 1.1 },
    skill2: { name: 'Multishot', icon: '⤴', cost: 18, cd: 3500, type: 'multishot', count: 5, dmgMult: 0.9 },
  }
};

const MONSTER_DEFS = [
  { id: 'spider', name: 'Spider', hp: 40, dmg: [3, 6], def: 1, exp: 18, zen: [5, 15], speed: 55, aggro: 200, color: '#6a7a5a', size: 14, respawn: 8000 },
  { id: 'bull', name: 'Bull Fighter', hp: 90, dmg: [6, 11], def: 3, exp: 40, zen: [15, 35], speed: 48, aggro: 220, color: '#a86a4a', size: 18, respawn: 10000 },
  { id: 'hound', name: 'Hell Hound', hp: 70, dmg: [8, 13], def: 2, exp: 35, zen: [12, 30], speed: 75, aggro: 260, color: '#b85a4a', size: 15, respawn: 9000 },
  { id: 'lich', name: 'Lich', hp: 140, dmg: [10, 18], def: 5, exp: 80, zen: [30, 60], speed: 40, aggro: 260, color: '#8a7ad0', size: 17, respawn: 14000 },
  { id: 'golem', name: 'Stone Golem', hp: 260, dmg: [14, 24], def: 10, exp: 160, zen: [60, 120], speed: 30, aggro: 200, color: '#8a8a7a', size: 24, respawn: 20000 },
];

// Spawn zones (world coords)
const SPAWN_ZONES = [
  { def: 'spider', x: 900, y: 900, r: 380, count: 7 },
  { def: 'spider', x: 1700, y: 700, r: 320, count: 5 },
  { def: 'bull',   x: 700, y: 1700, r: 350, count: 5 },
  { def: 'hound',  x: 1900, y: 1600, r: 420, count: 6 },
  { def: 'hound',  x: 600, y: 700, r: 260, count: 4 },
  { def: 'lich',   x: 2200, y: 2200, r: 380, count: 4 },
  { def: 'golem',  x: 1200, y: 2300, r: 300, count: 2 },
  { def: 'bull',   x: 2300, y: 900, r: 300, count: 4 },
];

// ========== UTIL ==========
const rand = (a, b) => Math.random() * (b - a) + a;
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a, b, t) => a + (b - a) * t;
const now = () => performance.now();

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

// ========== WORLD / MAP ==========
const map = []; // 0 grass, 1 dirt, 2 water, 3 stone, 4 tree, 5 wall
function generateMap() {
  let seed = 0x51A7C0DE;
  const seededRand = () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let y = 0; y < MAP_H; y++) {
    map[y] = [];
    for (let x = 0; x < MAP_W; x++) {
      // base grass with some noise
      let t = 0;
      const n = Math.sin(x * 0.3) + Math.cos(y * 0.25) + Math.sin((x + y) * 0.18);
      if (n > 1.2) t = 1; // dirt patches
      // river
      const river = Math.abs((x + Math.sin(y * 0.15) * 4) - 35);
      if (river < 2.2) t = 2;
      // lake
      const lakeD = Math.hypot(x - 14, y - 14);
      if (lakeD < 4.5) t = 2;
      // stone area
      const stoneD = Math.hypot(x - 45, y - 46);
      if (stoneD < 5) t = 3;
      // borders
      if (x === 0 || y === 0 || x === MAP_W - 1 || y === MAP_H - 1) t = 5;
      // scattered trees (avoid safe zone)
      const safeD = Math.hypot(x - 30, y - 30);
      if (t === 0 && safeD > 7 && seededRand() < 0.06) t = 4;
      // safe town area clear
      if (safeD < 6) t = (safeD < 2.5) ? 3 : 1;
      map[y][x] = t;
    }
  }
  // carve a few paths
  for (let i = 5; i < MAP_W - 5; i++) {
    if (map[30][i] !== 2 && map[30][i] !== 5) map[30][i] = 1;
    if (map[i][30] !== 2 && map[i][30] !== 5) map[i][30] = 1;
  }
}

function tileAt(wx, wy) {
  const tx = Math.floor(wx / TILE);
  const ty = Math.floor(wy / TILE);
  if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return 5;
  return map[ty][tx];
}
function isBlocked(wx, wy) {
  const t = tileAt(wx, wy);
  return t === 2 || t === 4 || t === 5;
}
function isWalkable(wx, wy) {
  // check 4 corners of a small hitbox
  const r = 10;
  return !isBlocked(wx - r, wy - r) && !isBlocked(wx + r, wy - r) && !isBlocked(wx - r, wy + r) && !isBlocked(wx + r, wy + r);
}

// ========== STATE ==========
const state = {
  screen: 'menu',
  running: false,
  paused: false,
  lastTime: 0,
  camera: { x: 0, y: 0 },
  mouse: { x: 0, y: 0, worldX: 0, worldY: 0, down: false },
  keys: {},
  player: null,
  monsters: [],
  projectiles: [],
  particles: [],
  floatTexts: [],
  drops: [],
  messages: [],
  targetId: null,
  hoveredId: null,
  respawnQueue: [],
  selectedClass: 'dk',
};

let nextId = 1;
const uid = () => nextId++;

// ========== PLAYER ==========
function createPlayer(clsKey, name) {
  const def = CLASS_DEFS[clsKey];
  const p = {
    id: uid(),
    type: 'player',
    name: name || def.name,
    cls: clsKey,
    def: def,
    x: 30 * TILE + TILE / 2,
    y: 30 * TILE + TILE / 2,
    destX: null,
    destY: null,
    radius: 14,
    speed: 135,
    dir: { x: 0, y: 1 },
    level: 1,
    exp: 0,
    expToNext: 100,
    statPoints: 0,
    str: def.str,
    agi: def.agi,
    vit: def.vit,
    ene: def.ene,
    hp: 0, maxHp: 0,
    mp: 0, maxMp: 0,
    zen: 0,
    potions: 5,
    inventory: [],
    attackCooldown: 0,
    skillCooldowns: { 1: 0, 2: 0, 3: 0 },
    dead: false,
    anim: 0,
    lastHit: 0,
  };
  recalcStats(p);
  p.hp = p.maxHp;
  p.mp = p.maxMp;
  // starter inventory
  p.inventory.push({ id: uid(), kind: 'potion', name: 'Apple', icon: '🍎', desc: 'Restaura 50 HP', heal: 50, count: 5 });
  p.inventory.push({ id: uid(), kind: 'mana', name: 'Mana Potion', icon: '🧪', desc: 'Restaura 40 MP', mana: 40, count: 3 });
  return p;
}

function recalcStats(p) {
  const def = p.def;
  p.maxHp = Math.floor(def.hp + p.vit * 6 + p.level * 8);
  p.maxMp = Math.floor(def.mp + p.ene * 4 + p.level * 3);
  const baseMin = def.dmgBase[0] + Math.floor(p.str / 4) + Math.floor(p.level * 1.2);
  const baseMax = def.dmgBase[1] + Math.floor(p.str / 3) + Math.floor(p.level * 1.6);
  p.dmgMin = baseMin;
  p.dmgMax = Math.max(baseMin + 1, baseMax);
  p.defense = Math.floor(def.defBase + p.agi / 5 + p.vit / 8);
  p.aspd = def.aspd + p.agi * 0.008;
  p.attackInterval = Math.max(320, 900 / p.aspd);
  p.speed = 125 + Math.min(50, p.agi * 0.5);
}

// ========== MONSTERS ==========
function createMonster(defId, x, y) {
  const def = MONSTER_DEFS.find(m => m.id === defId);
  return {
    id: uid(),
    type: 'monster',
    defId: def.id,
    name: def.name,
    def: def,
    x, y,
    homeX: x, homeY: y,
    radius: def.size,
    speed: def.speed,
    hp: def.hp,
    maxHp: def.hp,
    dmg: def.dmg.slice(),
    defense: def.def,
    exp: def.exp,
    zen: def.zen.slice(),
    aggro: def.aggro,
    dir: { x: 0, y: 1 },
    state: 'idle', // idle, chase, return
    target: null,
    attackCooldown: rand(200, 800),
    wanderTimer: rand(1000, 3000),
    wanderDest: null,
    dead: false,
    anim: Math.random() * 10,
    hitFlash: 0,
  };
}

function spawnMonsters() {
  state.monsters = [];
  for (const zone of SPAWN_ZONES) {
    for (let i = 0; i < zone.count; i++) {
      let x, y, tries = 0;
      do {
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * zone.r;
        x = zone.x + Math.cos(a) * r;
        y = zone.y + Math.sin(a) * r;
        tries++;
      } while ((!isWalkable(x, y) || dist({x,y}, state.player) < 180) && tries < 30);
      if (tries < 30) state.monsters.push(createMonster(zone.def, x, y));
    }
  }
}

function scheduleRespawn(m) {
  state.respawnQueue.push({
    defId: m.defId,
    x: m.homeX,
    y: m.homeY,
    at: now() + m.def.respawn + rand(0, 2000),
  });
}

function processRespawns() {
  const t = now();
  for (let i = state.respawnQueue.length - 1; i >= 0; i--) {
    const r = state.respawnQueue[i];
    if (t >= r.at) {
      // don't spawn on top of player
      if (dist({x:r.x,y:r.y}, state.player) > 180) {
        state.monsters.push(createMonster(r.defId, r.x, r.y));
      } else {
        r.at = t + 2000; // retry later
        continue;
      }
      state.respawnQueue.splice(i, 1);
    }
  }
}

// ========== COMBAT & ACTIONS ==========
function getPlayerDamage(mult = 1) {
  const p = state.player;
  const base = randInt(p.dmgMin, p.dmgMax);
  // small crit chance
  const crit = Math.random() < (0.05 + p.agi * 0.001);
  return { dmg: Math.floor(base * mult * (crit ? 1.6 : 1)), crit };
}

function applyDamageToMonster(m, amount, crit, source) {
  if (m.dead) return;
  const final = Math.max(1, amount - Math.floor(m.defense * 0.6));
  m.hp -= final;
  m.hitFlash = 120;
  spawnFloatText(m.x, m.y - m.radius - 8, String(final) + (crit ? '!' : ''), crit ? '#ffe08a' : '#ffffff');
  spawnParticles(m.x, m.y, crit ? '#ffe08a' : '#d8c8a8', crit ? 10 : 5);
  if (source === 'player') {
    m.state = 'chase';
    m.target = state.player;
  }
  if (m.hp <= 0) {
    m.hp = 0;
    m.dead = true;
    onMonsterKilled(m);
  }
}

function onMonsterKilled(m) {
  const p = state.player;
  // exp
  gainExp(m.exp);
  // zen
  const zen = randInt(m.zen[0], m.zen[1]);
  p.zen += zen;
  // drop
  spawnDrop(m.x, m.y, zen);
  spawnParticles(m.x, m.y, '#f2d98a', 12);
  addMsg(`Has derrotado a ${m.name}. +${m.exp} EXP, +${zen} Zen`, 'loot');
  if (state.targetId === m.id) state.targetId = null;
  scheduleRespawn(m);
}

function spawnDrop(x, y, zen) {
  // small chance to drop potion
  const roll = Math.random();
  if (roll < 0.35) {
    state.drops.push({ id: uid(), kind: 'potion', name: 'Apple', icon: '🍎', x: x + rand(-10,10), y: y + rand(-10,10), heal: 50, count: 1, ttl: 30000 });
  } else if (roll < 0.5) {
    state.drops.push({ id: uid(), kind: 'mana', name: 'Mana', icon: '🧪', x: x + rand(-10,10), y: y + rand(-10,10), mana: 40, count: 1, ttl: 30000 });
  } else if (roll < 0.58) {
    state.drops.push({ id: uid(), kind: 'zen', name: 'Zen', icon: '💰', x: x + rand(-10,10), y: y + rand(-10,10), zen: randInt(10, 40), ttl: 30000 });
  }
}

function gainExp(amount) {
  const p = state.player;
  p.exp += amount;
  while (p.exp >= p.expToNext) {
    p.exp -= p.expToNext;
    p.level++;
    p.statPoints += 5;
    p.expToNext = Math.floor(p.expToNext * 1.35 + 40);
    recalcStats(p);
    p.hp = p.maxHp;
    p.mp = p.maxMp;
    spawnFloatText(p.x, p.y - 40, 'LEVEL UP!', '#ffe08a');
    spawnParticles(p.x, p.y, '#ffe08a', 24);
    addMsg(`¡Subiste a nivel ${p.level}! Tienes 5 puntos para asignar.`, 'level');
    saveCurrentCharacter();
  }
}

function damagePlayer(amount, sourceName) {
  const p = state.player;
  if (p.dead) return;
  const final = Math.max(1, amount - Math.floor(p.defense * 0.5));
  p.hp -= final;
  p.lastHit = now();
  spawnFloatText(p.x, p.y - 30, '-' + final, '#ff8080');
  spawnParticles(p.x, p.y, '#b83a2e', 6);
  if (p.hp <= 0) {
    p.hp = 0;
    p.dead = true;
    p.destX = p.destY = null;
    addMsg(`Has sido derrotado por ${sourceName}.`, 'damage');
    document.getElementById('death-overlay').classList.remove('hidden');
    saveCurrentCharacter();
  }
}

function usePotion() {
  const p = state.player;
  if (p.dead) return;
  // find potion in inventory
  const item = p.inventory.find(i => i.kind === 'potion' && i.count > 0);
  if (!item) { addMsg('No tienes pociones.', 'system'); return; }
  if (p.hp >= p.maxHp) { addMsg('Tu HP ya está lleno.', 'system'); return; }
  item.count--;
  if (item.count <= 0) p.inventory = p.inventory.filter(i => i !== item);
  p.hp = Math.min(p.maxHp, p.hp + (item.heal || 50));
  spawnFloatText(p.x, p.y - 30, '+' + (item.heal || 50) + ' HP', '#90f090');
  addMsg('Usaste una Apple.', 'loot');
  syncInventoryUI();
}

// ========== PLAYER ACTIONS ==========
function tryBasicAttack(target) {
  const p = state.player;
  if (p.dead) return;
  const t = now();
  if (t < p.attackCooldown) return;
  const def = p.def;
  const s1 = def.skill1;

  if (target && target.dead) target = null;
  if (!target) {
    // find nearest monster in range
    target = nearestMonsterInRange(p, def.range + 20);
  }
  if (!target) return;

  const d = dist(p, target);
  if (d > def.range + target.radius) {
    // move towards target
    p.destX = target.x;
    p.destY = target.y;
    p.pendingAttack = target.id;
    return;
  }

  // face target
  p.dir = norm({ x: target.x - p.x, y: target.y - p.y });

  if (s1.type === 'projectile') {
    if (p.mp < s1.cost) { addMsg('No tienes suficiente maná.', 'system'); return; }
    p.mp -= s1.cost;
    p.attackCooldown = t + Math.max(250, s1.cd / p.aspd);
    spawnProjectile(p, target, s1);
  } else {
    p.attackCooldown = t + Math.max(250, s1.cd / p.aspd);
    const { dmg, crit } = getPlayerDamage(1);
    applyDamageToMonster(target, dmg, crit, 'player');
    spawnSlash(p, target);
  }
}

function trySkill2(targetX, targetY) {
  const p = state.player;
  if (p.dead) return;
  const t = now();
  const s2 = p.def.skill2;
  if (t < p.skillCooldowns[2]) { addMsg('Habilidad en enfriamiento.', 'system'); return; }
  if (p.mp < s2.cost) { addMsg('No tienes suficiente maná.', 'system'); return; }

  p.mp -= s2.cost;
  p.skillCooldowns[2] = t + s2.cd;
  p.dir = norm({ x: targetX - p.x, y: targetY - p.y });

  if (s2.type === 'aoe') {
    // AoE around player (Twisting Slash) or at cursor (Meteor)
    const cx = s2.name === 'Meteorito' ? targetX : p.x;
    const cy = s2.name === 'Meteorito' ? targetY : p.y;
    spawnAoeEffect(cx, cy, s2.radius, p.def.color);
    let hits = 0;
    for (const m of state.monsters) {
      if (m.dead) continue;
      if (dist(m, {x: cx, y: cy}) <= s2.radius + m.radius) {
        const { dmg, crit } = getPlayerDamage(s2.dmgMult);
        applyDamageToMonster(m, dmg, crit, 'player');
        hits++;
      }
    }
    if (hits === 0) addMsg(`${s2.name} no golpeó a ningún enemigo.`, 'system');
    else addMsg(`${s2.name} golpeó a ${hits} enemigo(s).`, 'system');
  } else if (s2.type === 'multishot') {
    // fire multiple projectiles in a fan
    const baseAngle = Math.atan2(targetY - p.y, targetX - p.x);
    const count = s2.count || 5;
    const spread = 0.6;
    for (let i = 0; i < count; i++) {
      const a = baseAngle - spread / 2 + (spread * i) / (count - 1);
      const fakeTarget = { x: p.x + Math.cos(a) * 300, y: p.y + Math.sin(a) * 300, radius: 0, id: -1 };
      spawnProjectile(p, fakeTarget, { ...s2, projSpeed: 480, type: 'projectile' });
    }
    addMsg('Multishot disparado.', 'system');
  }
}

function spawnProjectile(owner, target, skill) {
  const angle = Math.atan2(target.y - owner.y, target.x - owner.x);
  const speed = skill.projSpeed || 400;
  state.projectiles.push({
    id: uid(),
    owner: 'player',
    x: owner.x + Math.cos(angle) * 20,
    y: owner.y + Math.sin(angle) * 20,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    radius: 5,
    dmgMult: skill.dmgMult || 1,
    color: owner.def.color,
    ttl: 1600,
    pierce: 0,
  });
}

function nearestMonsterInRange(p, range) {
  let best = null, bestD = Infinity;
  for (const m of state.monsters) {
    if (m.dead) continue;
    const d = dist(p, m);
    if (d < range + m.radius && d < bestD) { best = m; bestD = d; }
  }
  return best;
}

// ========== EFFECTS ==========
function spawnFloatText(x, y, text, color) {
  state.floatTexts.push({ x, y, text, color, life: 900, maxLife: 900, vy: -32 });
}
function spawnParticles(x, y, color, count) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = rand(10, 80);
    state.particles.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      life: rand(250, 700), maxLife: 700, color, size: rand(1.5, 3.5)
    });
  }
}
function spawnSlash(p, target) {
  // a quick arc particle effect
  const midX = (p.x + target.x) / 2;
  const midY = (p.y + target.y) / 2;
  for (let i = 0; i < 6; i++) {
    state.particles.push({
      x: midX + rand(-10, 10), y: midY + rand(-10, 10),
      vx: rand(-30, 30), vy: rand(-30, 30),
      life: 220, maxLife: 220, color: '#f6e6b0', size: rand(2, 4)
    });
  }
}
function spawnAoeEffect(x, y, radius, color) {
  state.particles.push({ x, y, vx: 0, vy: 0, life: 420, maxLife: 420, color, size: radius, type: 'ring' });
  for (let i = 0; i < 18; i++) {
    const a = (Math.PI * 2 * i) / 18;
    state.particles.push({
      x: x + Math.cos(a) * radius * 0.3,
      y: y + Math.sin(a) * radius * 0.3,
      vx: Math.cos(a) * 60, vy: Math.sin(a) * 60,
      life: 450, maxLife: 450, color, size: 3
    });
  }
}

function addMsg(text, type = '') {
  state.messages.push({ text, type, time: now() });
  if (state.messages.length > 40) state.messages.shift();
  renderMessages();
}

function renderMessages() {
  const el = document.getElementById('message-log');
  const recent = state.messages.slice(-6);
  el.innerHTML = recent.map(m => `<div class="msg ${m.type}">${escapeHtml(m.text)}</div>`).join('');
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

// ========== UPDATE ==========
function updateMonsters(dt) {
  const p = state.player;
  for (const m of state.monsters) {
    if (m.dead) continue;
    m.anim += dt;
    if (m.hitFlash > 0) m.hitFlash -= dt * 1000;

    const dToPlayer = dist(m, p);
    const dHome = Math.hypot(m.x - m.homeX, m.y - m.homeY);

    const playerSafe = Math.hypot(p.x - (30*TILE+TILE/2), p.y - (30*TILE+TILE/2)) < 6*TILE;
    if (p.dead || playerSafe) {
      if (m.state === 'chase') { m.state = 'return'; m.target = null; }
      else if (dHome > 10) m.state = 'return';
      else m.state = 'idle';
    } else if (dToPlayer < m.aggro && dHome < 500) {
      m.state = 'chase';
      m.target = p;
    } else if (m.state === 'chase' && (dHome > 550 || dToPlayer > 600)) {
      m.state = 'return';
      m.target = null;
    } else if (m.state !== 'chase') {
      m.state = dHome > 10 ? 'return' : 'idle';
    }

    let moveTarget = null;
    if (m.state === 'chase' && m.target && !p.dead) {
      // move toward player but stop at attack range
      const attackRange = m.radius + p.radius + 6;
      if (dToPlayer > attackRange) {
        moveTarget = { x: p.x, y: p.y };
      } else {
        // attack
        m.attackCooldown -= dt * 1000;
        if (m.attackCooldown <= 0) {
          m.attackCooldown = 1200 + rand(-150, 150);
          const dmg = randInt(m.dmg[0], m.dmg[1]);
          damagePlayer(dmg, m.name);
          // lunge effect
          m.dir = norm({ x: p.x - m.x, y: p.y - m.y });
        }
      }
    } else if (m.state === 'return') {
      moveTarget = { x: m.homeX, y: m.homeY };
      if (dHome < 4) { m.state = 'idle'; m.x = m.homeX; m.y = m.homeY; }
    } else {
      // idle wander
      m.wanderTimer -= dt * 1000;
      if (m.wanderTimer <= 0) {
        m.wanderTimer = rand(1500, 3500);
        const a = Math.random() * Math.PI * 2;
        const r = rand(20, 80);
        m.wanderDest = { x: m.homeX + Math.cos(a) * r, y: m.homeY + Math.sin(a) * r };
      }
      if (m.wanderDest) {
        if (Math.hypot(m.wanderDest.x - m.x, m.wanderDest.y - m.y) < 4) m.wanderDest = null;
        else moveTarget = m.wanderDest;
      }
    }

    if (moveTarget) {
      const dx = moveTarget.x - m.x;
      const dy = moveTarget.y - m.y;
      const d = Math.hypot(dx, dy);
      if (d > 1) {
        const sp = m.state === 'return' ? m.speed * 1.2 : m.speed;
        const step = sp * dt;
        const nx = m.x + (dx / d) * Math.min(step, d);
        const ny = m.y + (dy / d) * Math.min(step, d);
        m.dir = { x: dx / d, y: dy / d };
        // avoid other monsters a bit
        let blocked = !isWalkable(nx, ny);
        if (!blocked) {
          for (const o of state.monsters) {
            if (o === m || o.dead) continue;
            const dd = Math.hypot(nx - o.x, ny - o.y);
            if (dd < m.radius + o.radius - 4) { blocked = true; break; }
          }
        }
        if (!blocked) { m.x = nx; m.y = ny; }
        else if (isWalkable(nx, m.y)) m.x = nx;
        else if (isWalkable(m.x, ny)) m.y = ny;
        else m.wanderDest = null;
      }
    }
  }

  // remove dead after short delay (keep corpses briefly? we just filter)
  state.monsters = state.monsters.filter(m => !m.dead);
}

function updateProjectiles(dt) {
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const pr = state.projectiles[i];
    pr.x += pr.vx * dt;
    pr.y += pr.vy * dt;
    pr.ttl -= dt * 1000;
    if (pr.ttl <= 0 || isBlocked(pr.x, pr.y)) {
      state.projectiles.splice(i, 1);
      continue;
    }
    // hit monsters
    if (pr.owner === 'player') {
      let hit = false;
      for (const m of state.monsters) {
        if (m.dead) continue;
        if (dist(pr, m) < pr.radius + m.radius) {
          const { dmg, crit } = getPlayerDamage(pr.dmgMult);
          applyDamageToMonster(m, dmg, crit, 'player');
          hit = true;
          break;
        }
      }
      if (hit) { state.projectiles.splice(i, 1); continue; }
    }
  }
}

function updateParticles(dt) {
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i];
    p.life -= dt * 1000;
    p.x += (p.vx || 0) * dt;
    p.y += (p.vy || 0) * dt;
    if (p.life <= 0) state.particles.splice(i, 1);
  }
  for (let i = state.floatTexts.length - 1; i >= 0; i--) {
    const f = state.floatTexts[i];
    f.life -= dt * 1000;
    f.y += f.vy * dt;
    if (f.life <= 0) state.floatTexts.splice(i, 1);
  }
}

function updateDrops(dt) {
  const p = state.player;
  for (let i = state.drops.length - 1; i >= 0; i--) {
    const d = state.drops[i];
    d.ttl -= dt * 1000;
    if (d.ttl <= 0) { state.drops.splice(i, 1); continue; }
    if (!p.dead && dist(p, d) < 26) {
      pickupDrop(d);
      state.drops.splice(i, 1);
    }
  }
}

function pickupDrop(d) {
  const p = state.player;
  if (d.kind === 'zen') {
    p.zen += d.zen;
    addMsg(`Recogiste ${d.zen} Zen.`, 'loot');
  } else if (d.kind === 'potion') {
    addToInventory({ kind: 'potion', name: 'Apple', icon: '🍎', desc: 'Restaura 50 HP', heal: 50, count: 1 });
    addMsg('Recogiste una Apple.', 'loot');
  } else if (d.kind === 'mana') {
    addToInventory({ kind: 'mana', name: 'Mana Potion', icon: '🧪', desc: 'Restaura 40 MP', mana: 40, count: 1 });
    addMsg('Recogiste una Mana Potion.', 'loot');
  }
  syncInventoryUI();
}

function addToInventory(item) {
  const p = state.player;
  const existing = p.inventory.find(i => i.kind === item.kind && i.name === item.name);
  if (existing) { existing.count += (item.count || 1); return; }
  if (p.inventory.length >= 20) { addMsg('Inventario lleno.', 'system'); return; }
  p.inventory.push({ id: uid(), ...item, count: item.count || 1 });
}

function norm(v) {
  const d = Math.hypot(v.x, v.y) || 1;
  return { x: v.x / d, y: v.y / d };
}

// ========== RENDER ==========
function drawDrops(ctx) {
  const t = now() * 0.003;
  for (const d of state.drops) {
    const bob = Math.sin(t + d.x * 0.1) * 3;
    ctx.save();
    ctx.globalAlpha = d.ttl < 3000 ? 0.4 + 0.6 * (Math.sin(now() * 0.02) * 0.5 + 0.5) : 1;
    // glow
    ctx.fillStyle = 'rgba(215,180,106,0.2)';
    ctx.beginPath();
    ctx.arc(d.x, d.y + bob, 12, 0, Math.PI * 2);
    ctx.fill();
    // icon
    ctx.font = '18px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(d.icon, d.x, d.y + bob);
    ctx.restore();
  }
}

function drawShadowsAndEntities(ctx) {
  // collect and sort by y
  const entities = [];
  for (const m of state.monsters) if (!m.dead) entities.push(m);
  const p = state.player;
  if (p) entities.push(p);
  entities.sort((a, b) => a.y - b.y);

  // shadows
  for (const e of entities) {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(e.x, e.y + e.radius * 0.7, e.radius * 0.9, e.radius * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // bodies
  for (const e of entities) {
    if (e.type === 'player') drawPlayer(ctx, e);
    else drawMonster(ctx, e);
  }
}

function drawPlayer(ctx, p) {
  if (p.dead) {
    // corpse
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = '#6a5555';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, 16, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }
  const bob = Math.sin(p.anim * 6) * (p.destX !== null ? 2 : 0.5);
  const dir = p.dir.x < -0.2 ? -1 : 1;

  ctx.save();
  ctx.translate(p.x, p.y + bob);

  // selection/target ring
  ctx.strokeStyle = 'rgba(120, 220, 255, 0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 4, p.radius + 6, 0, Math.PI * 2);
  ctx.stroke();

  // cape/body
  const c = p.def.color;
  ctx.fillStyle = '#2a2320';
  ctx.beginPath();
  ctx.ellipse(0, 2, 10, 14, 0, 0, Math.PI * 2);
  ctx.fill();

  // armor torso
  ctx.fillStyle = shade(c, -0.35);
  roundRect(ctx, -9, -10, 18, 20, 4);
  ctx.fill();
  ctx.strokeStyle = shade(c, 0.1);
  ctx.lineWidth = 1;
  ctx.stroke();

  // shoulders
  ctx.fillStyle = shade(c, -0.15);
  ctx.fillRect(-13, -10, 5, 6);
  ctx.fillRect(8, -10, 5, 6);

  // head
  ctx.fillStyle = '#e8cba0';
  ctx.beginPath();
  ctx.arc(0, -16, 6, 0, Math.PI * 2);
  ctx.fill();
  // hair/helm
  ctx.fillStyle = shade(c, -0.45);
  ctx.beginPath();
  ctx.arc(0, -18, 6.5, Math.PI, Math.PI * 2);
  ctx.fill();
  // eyes
  ctx.fillStyle = '#2a1a10';
  ctx.fillRect(-2 + dir * 1, -17, 1.5, 1.5);
  ctx.fillRect(2 + dir * 1, -17, 1.5, 1.5);

  // legs
  ctx.fillStyle = '#3a2e28';
  const legOff = p.destX !== null ? Math.sin(p.anim * 10) * 3 : 0;
  ctx.fillRect(-6, 8 + legOff, 4, 10);
  ctx.fillRect(2, 8 - legOff, 4, 10);

  // weapon
  drawWeapon(ctx, p, dir);

  // name
  ctx.fillStyle = '#b8f0ff';
  ctx.font = '10px "Cinzel", serif';
  ctx.textAlign = 'center';
  ctx.fillText(p.name, 0, -30);

  ctx.restore();
}

function drawWeapon(ctx, p, dir) {
  const cls = p.cls;
  if (cls === 'dk') {
    // sword
    ctx.save();
    ctx.translate(dir * 10, -2);
    ctx.rotate(dir * 0.5);
    ctx.fillStyle = '#a8b0b8';
    ctx.fillRect(-2, -20, 3, 22);
    ctx.fillStyle = '#d7b46a';
    ctx.fillRect(-4, 0, 7, 3);
    ctx.fillStyle = '#6a4a30';
    ctx.fillRect(-1.5, 3, 2, 6);
    ctx.restore();
  } else if (cls === 'dw') {
    // staff
    ctx.save();
    ctx.translate(dir * 10, -4);
    ctx.rotate(dir * 0.2);
    ctx.fillStyle = '#6a4a30';
    ctx.fillRect(-1.5, -22, 3, 32);
    ctx.fillStyle = '#8ad0ff';
    ctx.beginPath();
    ctx.arc(0, -24, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else {
    // bow
    ctx.save();
    ctx.translate(dir * 10, -4);
    ctx.strokeStyle = '#a07040';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(dir * 2, 0, 14, -Math.PI * 0.6, Math.PI * 0.6);
    ctx.stroke();
    ctx.strokeStyle = '#ddd';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(dir * 2 + Math.cos(-Math.PI*0.6)*14, Math.sin(-Math.PI*0.6)*14);
    ctx.lineTo(dir * 2 + Math.cos(Math.PI*0.6)*14, Math.sin(Math.PI*0.6)*14);
    ctx.stroke();
    ctx.restore();
  }
}

function drawMonster(ctx, m) {
  const bob = Math.sin(m.anim * (m.state === 'chase' ? 8 : 3)) * 2;
  const hit = m.hitFlash > 0;
  const dir = m.dir.x < -0.1 ? -1 : 1;

  ctx.save();
  ctx.translate(m.x, m.y + bob);

  // target indicator
  if (state.targetId === m.id) {
    ctx.strokeStyle = 'rgba(255, 90, 70, 0.9)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 4, m.radius + 8, 0, Math.PI * 2);
    ctx.stroke();
    // corners
    for (let i = 0; i < 4; i++) {
      const a = (Math.PI / 2) * i + Math.PI / 4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (m.radius + 12), 4 + Math.sin(a) * (m.radius + 12));
      ctx.lineTo(Math.cos(a) * (m.radius + 7), 4 + Math.sin(a) * (m.radius + 7));
      ctx.stroke();
    }
  } else if (state.hoveredId === m.id) {
    ctx.strokeStyle = 'rgba(255, 220, 120, 0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 4, m.radius + 7, 0, Math.PI * 2);
    ctx.stroke();
  }

  const base = hit ? '#ffe0d0' : m.def.color;
  const dark = hit ? '#d8a090' : shade(m.def.color, -0.35);

  // body shape per type
  if (m.defId === 'spider') {
    // legs
    ctx.strokeStyle = dark;
    ctx.lineWidth = 2;
    for (let i = -2; i <= 2; i++) {
      if (i === 0) continue;
      ctx.beginPath();
      ctx.moveTo(i * 3, 0);
      ctx.lineTo(i * 7, -6 + Math.abs(i) * 2);
      ctx.lineTo(i * 10, 6);
      ctx.stroke();
    }
    ctx.fillStyle = base;
    ctx.beginPath(); ctx.ellipse(0, 0, 12, 9, 0, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = dark;
    ctx.beginPath(); ctx.ellipse(5 * dir, -2, 7, 6, 0, 0, Math.PI*2); ctx.fill();
    // eyes
    ctx.fillStyle = '#ff6060';
    ctx.fillRect(3*dir, -4, 2, 2); ctx.fillRect(6*dir, -3, 2, 2);
  } else if (m.defId === 'bull') {
    // bull fighter
    ctx.fillStyle = dark;
    ctx.fillRect(-10, -2, 20, 16); // body
    ctx.fillStyle = base;
    ctx.beginPath(); ctx.ellipse(0, 2, 13, 11, 0, 0, Math.PI*2); ctx.fill();
    // head
    ctx.fillStyle = base;
    ctx.beginPath(); ctx.arc(dir*6, -8, 8, 0, Math.PI*2); ctx.fill();
    // horns
    ctx.strokeStyle = '#e8d8b0';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(dir*2, -14); ctx.lineTo(dir*-4, -20); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(dir*10, -14); ctx.lineTo(dir*16, -20); ctx.stroke();
    // axe
    ctx.strokeStyle = '#8a6a50'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-dir*10, -18); ctx.lineTo(-dir*10, 12); ctx.stroke();
    ctx.fillStyle = '#b0b8c0';
    ctx.beginPath(); ctx.moveTo(-dir*10, -18); ctx.lineTo(-dir*20, -10); ctx.lineTo(-dir*10, -4); ctx.fill();
    // legs
    ctx.fillStyle = '#5a3a2a';
    ctx.fillRect(-8, 12, 5, 8); ctx.fillRect(3, 12, 5, 8);
  } else if (m.defId === 'hound') {
    ctx.fillStyle = base;
    ctx.beginPath(); ctx.ellipse(0, 2, 15, 9, 0, 0, Math.PI*2); ctx.fill();
    // head
    ctx.fillStyle = base;
    ctx.beginPath(); ctx.ellipse(dir*12, -4, 7, 6, 0, 0, Math.PI*2); ctx.fill();
    // ear
    ctx.fillStyle = dark;
    ctx.beginPath(); ctx.moveTo(dir*10,-10); ctx.lineTo(dir*14,-16); ctx.lineTo(dir*16,-8); ctx.fill();
    // eye
    ctx.fillStyle = '#ffcc44';
    ctx.fillRect(dir*14, -6, 2, 2);
    // legs
    ctx.strokeStyle = dark; ctx.lineWidth = 3;
    [[-8,8],[-3,9],[4,9],[9,8]].forEach(([lx,ly]) => {
      ctx.beginPath(); ctx.moveTo(lx,4); ctx.lineTo(lx + (lx<0?-2:2), ly+6); ctx.stroke();
    });
    // tail
    ctx.beginPath(); ctx.moveTo(-dir*14,0); ctx.lineTo(-dir*22,-6); ctx.stroke();
  } else if (m.defId === 'lich') {
    // robe
    ctx.fillStyle = '#3a2a5a';
    ctx.beginPath();
    ctx.moveTo(0,-18); ctx.lineTo(14,14); ctx.lineTo(-14,14); ctx.closePath(); ctx.fill();
    ctx.fillStyle = base;
    ctx.beginPath();
    ctx.moveTo(0,-16); ctx.lineTo(10,10); ctx.lineTo(-10,10); ctx.closePath(); ctx.fill();
    // head/skull
    ctx.fillStyle = '#d8d0c0';
    ctx.beginPath(); ctx.arc(0, -14, 7, 0, Math.PI*2); ctx.fill();
    // eyes
    ctx.fillStyle = '#8080ff';
    ctx.fillRect(-4, -16, 3, 3); ctx.fillRect(1, -16, 3, 3);
    // staff
    ctx.strokeStyle = '#6a5a40'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(dir*12, -22); ctx.lineTo(dir*10, 16); ctx.stroke();
    ctx.fillStyle = '#a090ff';
    ctx.beginPath(); ctx.arc(dir*12, -24, 4, 0, Math.PI*2); ctx.fill();
  } else if (m.defId === 'golem') {
    ctx.fillStyle = dark;
    roundRect(ctx, -18, -10, 36, 30, 4); ctx.fill();
    ctx.fillStyle = base;
    roundRect(ctx, -15, -14, 30, 28, 3); ctx.fill();
    // head
    ctx.fillStyle = base;
    roundRect(ctx, -10, -28, 20, 16, 3); ctx.fill();
    // eyes
    ctx.fillStyle = '#ffcc66';
    ctx.fillRect(-6, -24, 4, 3); ctx.fillRect(2, -24, 4, 3);
    // cracks
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-4,-6); ctx.lineTo(2,4); ctx.lineTo(-2,12); ctx.stroke();
    // arms
    ctx.fillStyle = dark;
    ctx.fillRect(-26, -8, 10, 18); ctx.fillRect(16, -8, 10, 18);
    // legs
    ctx.fillRect(-12, 14, 9, 12); ctx.fillRect(3, 14, 9, 12);
  } else {
    // fallback
    ctx.fillStyle = base;
    ctx.beginPath(); ctx.arc(0, 0, m.radius, 0, Math.PI*2); ctx.fill();
  }

  // hp bar
  const hpPct = clamp(m.hp / m.maxHp, 0, 1);
  const bw = m.radius * 2 + 10;
  ctx.fillStyle = 'rgba(0,0,0,0.7)';
  ctx.fillRect(-bw/2, -m.radius - 18, bw, 4);
  ctx.fillStyle = hpPct > 0.5 ? '#7ad45a' : (hpPct > 0.25 ? '#e0c050' : '#e05545');
  ctx.fillRect(-bw/2, -m.radius - 18, bw * hpPct, 4);

  // name
  ctx.fillStyle = '#f0e0c8';
  ctx.font = '9px Spectral, serif';
  ctx.textAlign = 'center';
  ctx.fillText(m.name, 0, -m.radius - 22);

  ctx.restore();
}

function drawProjectiles(ctx) {
  for (const pr of state.projectiles) {
    ctx.save();
    // trail
    ctx.strokeStyle = pr.color;
    ctx.globalAlpha = 0.4;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(pr.x, pr.y);
    ctx.lineTo(pr.x - pr.vx * 0.03, pr.y - pr.vy * 0.03);
    ctx.stroke();
    // core
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(pr.x, pr.y, pr.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pr.color;
    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    ctx.arc(pr.x, pr.y, pr.radius + 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawParticles(ctx) {
  for (const p of state.particles) {
    const a = clamp(p.life / p.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = a * 0.8;
    if (p.type === 'ring') {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      const r = p.size * (1.2 - a * 0.6);
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawFloatTexts(ctx) {
  for (const f of state.floatTexts) {
    const a = clamp(f.life / f.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = f.color;
    ctx.font = 'bold 14px Spectral, serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.lineWidth = 3;
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillText(f.text, f.x, f.y);
    ctx.restore();
  }
}

function drawMinimap(ctx, w, h) {
  const mw = 150, mh = 150;
  const mx = w - mw - 16;
  const my = 16;
  const scaleX = mw / WORLD_W;
  const scaleY = mh / WORLD_H;

  ctx.save();
  ctx.fillStyle = 'rgba(10, 10, 10, 0.7)';
  ctx.fillRect(mx - 2, my - 2, mw + 4, mh + 4);
  ctx.strokeStyle = 'rgba(215,180,106,0.4)';
  ctx.strokeRect(mx - 2, my - 2, mw + 4, mh + 4);

  // terrain rough
  for (let y = 0; y < MAP_H; y += 2) {
    for (let x = 0; x < MAP_W; x += 2) {
      const t = map[y][x];
      let c = '#3f5a35';
      if (t === 1) c = '#6a5a42';
      if (t === 2) c = '#2f5f7a';
      if (t === 3) c = '#6a6762';
      if (t === 4) c = '#2f4a28';
      if (t === 5) c = '#4a4440';
      ctx.fillStyle = c;
      ctx.fillRect(mx + x * TILE * scaleX, my + y * TILE * scaleY, TILE * 2 * scaleX + 1, TILE * 2 * scaleY + 1);
    }
  }

  // monsters
  ctx.fillStyle = '#ff6a5a';
  for (const m of state.monsters) {
    if (m.dead) continue;
    ctx.fillRect(mx + m.x * scaleX - 1, my + m.y * scaleY - 1, 2, 2);
  }

  // player
  const p = state.player;
  ctx.fillStyle = '#7ff0ff';
  ctx.fillRect(mx + p.x * scaleX - 2, my + p.y * scaleY - 2, 4, 4);

  // camera rect
  const cvs = getCanvasSize();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 1;
  ctx.strokeRect(
    mx + state.camera.x * scaleX,
    my + state.camera.y * scaleY,
    cvs.w * scaleX,
    cvs.h * scaleY
  );

  // label
  ctx.fillStyle = '#d7b46a';
  ctx.font = '9px Cinzel, serif';
  ctx.textAlign = 'left';
  ctx.fillText('LORENCIA', mx + 4, my + mh - 4);

  ctx.restore();
}

function drawTargetFrame(ctx, w, h) {
  const t = state.monsters.find(m => m.id === state.targetId && !m.dead);
  if (!t) return;
  const tw = 220, th = 52;
  const tx = w / 2 - tw / 2;
  const ty = 16;
  ctx.save();
  ctx.fillStyle = 'rgba(20,16,14,0.88)';
  ctx.fillRect(tx, ty, tw, th);
  ctx.strokeStyle = 'rgba(200,80,70,0.7)';
  ctx.strokeRect(tx, ty, tw, th);
  ctx.fillStyle = '#f0d8c8';
  ctx.font = '12px Cinzel, serif';
  ctx.textAlign = 'center';
  ctx.fillText(t.name, tx + tw / 2, ty + 18);
  // hp bar
  const pct = clamp(t.hp / t.maxHp, 0, 1);
  ctx.fillStyle = '#1a0a0a';
  ctx.fillRect(tx + 12, ty + 28, tw - 24, 12);
  ctx.fillStyle = '#c84838';
  ctx.fillRect(tx + 12, ty + 28, (tw - 24) * pct, 12);
  ctx.fillStyle = '#fff';
  ctx.font = '9px Spectral, serif';
  ctx.fillText(`${Math.ceil(t.hp)} / ${t.maxHp}`, tx + tw / 2, ty + 38);
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function shade(hex, amt) {
  // hex like #rrggbb
  const num = parseInt(hex.slice(1), 16);
  let r = (num >> 16) & 0xff, g = (num >> 8) & 0xff, b = num & 0xff;
  if (amt < 0) { r = Math.floor(r * (1 + amt)); g = Math.floor(g * (1 + amt)); b = Math.floor(b * (1 + amt)); }
  else { r = Math.floor(r + (255 - r) * amt); g = Math.floor(g + (255 - g) * amt); b = Math.floor(b + (255 - b) * amt); }
  return '#' + [r,g,b].map(v => clamp(v,0,255).toString(16).padStart(2,'0')).join('');
}

// ========== UI ==========
function syncHud() {
  const p = state.player;
  if (!p) return;
  document.getElementById('hud-name').textContent = p.name;
  document.getElementById('hud-level').textContent = `Lv. ${p.level}`;
  document.getElementById('portrait-icon').textContent = p.def.icon;
  document.getElementById('portrait-icon').style.color = p.def.color;

  const hpPct = clamp(p.hp / p.maxHp, 0, 1) * 100;
  const mpPct = clamp(p.mp / p.maxMp, 0, 1) * 100;
  const expPct = clamp(p.exp / p.expToNext, 0, 1) * 100;
  document.getElementById('hp-fill').style.width = hpPct + '%';
  document.getElementById('mp-fill').style.width = mpPct + '%';
  document.getElementById('exp-fill').style.width = expPct + '%';
  document.getElementById('hp-text').textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;
  document.getElementById('mp-text').textContent = `${Math.ceil(p.mp)} / ${p.maxMp}`;
  document.getElementById('exp-text').textContent = `EXP ${Math.floor(expPct)}%`;

  document.getElementById('hud-zen').textContent = `Zen: ${p.zen}`;
  document.getElementById('hud-coords').textContent = `X: ${Math.floor(p.x / TILE)} Y: ${Math.floor(p.y / TILE)}`;

  // skills
  document.getElementById('skill-1-icon').textContent = p.def.skill1.icon;
  document.getElementById('skill-1-name').textContent = p.def.skill1.name;
  document.getElementById('skill-2-icon').textContent = p.def.skill2.icon;
  document.getElementById('skill-2-name').textContent = p.def.skill2.name;

  const t = now();
  syncCooldown('cd-1', p.attackCooldown, p.attackInterval);
  syncCooldown('cd-2', p.skillCooldowns[2], p.def.skill2.cd);
  // potion count
  const pot = p.inventory.find(i => i.kind === 'potion');
  document.getElementById('potion-count').textContent = pot ? pot.count : 0;
  syncCharacterUIQuiet();
}

function syncCharacterUIQuiet() {
  // keep panel stats fresh if open
  const panel = document.getElementById('panel-character');
  if (panel && !panel.classList.contains('hidden')) syncCharacterUI();
}

function syncCooldown(id, readyAt, total) {
  const el = document.getElementById(id);
  const t = now();
  const remain = Math.max(0, readyAt - t);
  const pct = total > 0 ? clamp(remain / total, 0, 1) : 0;
  el.style.transform = `scaleY(${pct})`;
  const slot = el.parentElement;
  if (pct > 0) slot.classList.add('on-cooldown'); else slot.classList.remove('on-cooldown');
}

function syncCharacterUI() {
  const p = state.player;
  if (!p) return;
  document.getElementById('sheet-name').textContent = p.name;
  document.getElementById('sheet-class').textContent = p.def.name;
  document.getElementById('stat-level').textContent = p.level;
  document.getElementById('stat-str').textContent = p.str;
  document.getElementById('stat-agi').textContent = p.agi;
  document.getElementById('stat-vit').textContent = p.vit;
  document.getElementById('stat-ene').textContent = p.ene;
  document.getElementById('stat-points').textContent = p.statPoints;
  document.getElementById('stat-dmg').textContent = `${p.dmgMin}-${p.dmgMax}`;
  document.getElementById('stat-def').textContent = p.defense;
  document.getElementById('stat-aspd').textContent = p.aspd.toFixed(2);

  document.querySelectorAll('.stat-plus').forEach(btn => {
    btn.disabled = p.statPoints <= 0;
  });
}

function syncInventoryUI() {
  const p = state.player;
  if (!p) return;
  const grid = document.getElementById('inv-grid');
  const slots = 20;
  let html = '';
  for (let i = 0; i < slots; i++) {
    const item = p.inventory[i];
    if (item) {
      html += `<div class="inv-slot" data-inv="${i}">
        <span class="item-icon">${item.icon}</span>
        ${item.count > 1 ? `<span class="item-count">${item.count}</span>` : ''}
        <span class="item-name">${escapeHtml(item.name)}${item.desc ? ' - '+escapeHtml(item.desc) : ''}</span>
      </div>`;
    } else {
      html += `<div class="inv-slot empty" data-inv="${i}"></div>`;
    }
  }
  grid.innerHTML = html;
  document.getElementById('inv-zen').textContent = `Zen: ${p.zen}`;

  grid.querySelectorAll('.inv-slot:not(.empty)').forEach(el => {
    el.addEventListener('click', () => {
      const idx = parseInt(el.getAttribute('data-inv'), 10);
      useInventoryItem(idx);
    });
  });
}

function useInventoryItem(idx) {
  const p = state.player;
  const item = p.inventory[idx];
  if (!item) return;
  if (item.kind === 'potion') {
    if (p.hp >= p.maxHp) { addMsg('Tu HP ya está lleno.', 'system'); return; }
    item.count--;
    p.hp = Math.min(p.maxHp, p.hp + (item.heal || 50));
    spawnFloatText(p.x, p.y - 30, '+' + (item.heal || 50) + ' HP', '#90f090');
    addMsg('Usaste una Apple.', 'loot');
  } else if (item.kind === 'mana') {
    if (p.mp >= p.maxMp) { addMsg('Tu MP ya está lleno.', 'system'); return; }
    item.count--;
    p.mp = Math.min(p.maxMp, p.mp + (item.mana || 40));
    spawnFloatText(p.x, p.y - 30, '+' + (item.mana || 40) + ' MP', '#90c8ff');
    addMsg('Usaste una Mana Potion.', 'loot');
  } else {
    addMsg('No puedes usar ese objeto.', 'system');
    return;
  }
  if (item.count <= 0) p.inventory.splice(idx, 1);
  syncInventoryUI();
  saveCurrentCharacter();
}

// ========== INPUT ==========
function setupInput() {
  const canvas = document.getElementById('game-canvas');

  function updateMouseFromEvent(e) {
    const rect = canvas.getBoundingClientRect();
    const dpr = canvas._dpr || 1;
    state.mouse.x = (e.clientX - rect.left) * (canvas.width / rect.width) / dpr;
    state.mouse.y = (e.clientY - rect.top) * (canvas.height / rect.height) / dpr;
    state.mouse.worldX = state.mouse.x + state.camera.x;
    state.mouse.worldY = state.mouse.y + state.camera.y;
  }

  canvas.addEventListener('mousemove', updateMouseFromEvent);
  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    updateMouseFromEvent(e);
    state.mouse.down = true;
    handleClick();
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) state.mouse.down = false;
  });

  // touch
  canvas.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    if (!t) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = canvas._dpr || 1;
    state.mouse.x = (t.clientX - rect.left) * (canvas.width / rect.width) / dpr;
    state.mouse.y = (t.clientY - rect.top) * (canvas.height / rect.height) / dpr;
    state.mouse.worldX = state.mouse.x + state.camera.x;
    state.mouse.worldY = state.mouse.y + state.camera.y;
    state.mouse.down = true;
    handleClick();
    e.preventDefault();
  }, { passive: false });
  canvas.addEventListener('touchend', () => { state.mouse.down = false; });

  window.addEventListener('keydown', (e) => {
    if (state.screen !== 'game') return;
    const k = e.key.toLowerCase();
    if (k === '1') { triggerSkill1(); }
    else if (k === '2') { trySkill2(state.mouse.worldX, state.mouse.worldY); }
    else if (k === '3') { usePotion(); syncInventoryUI(); }
    else if (k === 'i') { togglePanel('panel-inventory'); }
    else if (k === 'c') { togglePanel('panel-character'); syncCharacterUI(); }
    else if (k === 'h' || k === '?') { togglePanel('panel-help'); }
    else if (k === 'escape') { closeAllPanels(); }
  });

  // HUD buttons
  document.getElementById('btn-char').addEventListener('click', () => { togglePanel('panel-character'); syncCharacterUI(); });
  document.getElementById('btn-inv').addEventListener('click', () => { togglePanel('panel-inventory'); syncInventoryUI(); });
  document.getElementById('btn-help').addEventListener('click', () => togglePanel('panel-help'));

  // skill clicks
  document.getElementById('skill-1').addEventListener('click', triggerSkill1);
  document.getElementById('skill-2').addEventListener('click', () => trySkill2(state.mouse.worldX, state.mouse.worldY));
  document.getElementById('skill-3').addEventListener('click', () => { usePotion(); syncInventoryUI(); });

  // panel closes
  document.querySelectorAll('.panel-close').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-close');
      if (id) document.getElementById(id).classList.add('hidden');
    });
  });

  // stat plus
  document.querySelectorAll('.stat-plus').forEach(btn => {
    btn.addEventListener('click', () => {
      const stat = btn.getAttribute('data-stat');
      allocateStat(stat);
    });
  });

  // respawn
  document.getElementById('respawn-btn').addEventListener('click', respawnPlayer);
}

function handleClick() {
  const p = state.player;
  if (!p || p.dead || state.screen !== 'game') return;
  // check monster click
  let clicked = null;
  for (const m of state.monsters) {
    if (m.dead) continue;
    if (dist({x: state.mouse.worldX, y: state.mouse.worldY}, m) < m.radius + 10) {
      clicked = m; break;
    }
  }
  if (clicked) {
    state.targetId = clicked.id;
    p.pendingAttack = clicked.id;
    p.destX = clicked.x;
    p.destY = clicked.y;
  } else {
    state.targetId = null;
    p.pendingAttack = null;
    p.destX = state.mouse.worldX;
    p.destY = state.mouse.worldY;
  }
}

function triggerSkill1() {
  const p = state.player;
  if (!p || p.dead) return;
  let target = null;
  if (state.targetId) target = state.monsters.find(m => m.id === state.targetId && !m.dead);
  if (!target) target = nearestMonsterInRange(p, p.def.range + 40);
  tryBasicAttack(target);
}

function allocateStat(stat) {
  const p = state.player;
  if (!p || p.statPoints <= 0) return;
  if (stat === 'str') p.str++;
  else if (stat === 'agi') p.agi++;
  else if (stat === 'vit') p.vit++;
  else if (stat === 'ene') p.ene++;
  else return;
  p.statPoints--;
  const hpPct = p.hp / p.maxHp;
  const mpPct = p.mp / p.maxMp;
  recalcStats(p);
  p.hp = Math.min(p.maxHp, Math.floor(p.maxHp * hpPct) + (stat === 'vit' ? 6 : 0));
  p.mp = Math.min(p.maxMp, Math.floor(p.maxMp * mpPct) + (stat === 'ene' ? 4 : 0));
  syncCharacterUI();
  syncHud();
  saveCurrentCharacter();
}

function togglePanel(id) {
  const el = document.getElementById(id);
  const wasHidden = el.classList.contains('hidden');
  // close others except when opening same
  if (id !== 'panel-help') {
    // don't force close others
  }
  el.classList.toggle('hidden');
  if (wasHidden && id === 'panel-inventory') syncInventoryUI();
  if (wasHidden && id === 'panel-character') syncCharacterUI();
}
function closeAllPanels() {
  document.querySelectorAll('.side-panel').forEach(p => p.classList.add('hidden'));
}

function respawnPlayer() {
  const p = state.player;
  p.dead = false;
  p.hp = Math.floor(p.maxHp * 0.6);
  p.mp = Math.floor(p.maxMp * 0.6);
  p.x = 30 * TILE + TILE / 2;
  p.y = 30 * TILE + TILE / 2;
  p.destX = p.destY = null;
  p.pendingAttack = null;
  p.skillCooldowns = {1:0,2:0,3:0};
  // small penalty
  const lostZen = Math.floor(p.zen * 0.05);
  p.zen -= lostZen;
  // push monsters away from spawn
  for (const m of state.monsters) {
    if (dist(m, p) < 180) {
      m.x = m.homeX; m.y = m.homeY; m.state = 'idle'; m.target = null;
    }
  }
  document.getElementById('death-overlay').classList.add('hidden');
  addMsg(`Revives en Lorencia. Perdiste ${lostZen} Zen.`, 'system');
  saveCurrentCharacter();
}

// ========== MAIN LOOP & BOOT ==========
function resizeCanvas() {
  const canvas = document.getElementById('game-canvas');
  const dpr = window.devicePixelRatio || 1;
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // We'll draw in CSS pixels by scaling via DPR; but easier to use canvas.width/height in logic.
  // To keep it simple, store a logical scale:
  canvas._dpr = dpr;
}

function getCanvasSize() {
  const canvas = document.getElementById('game-canvas');
  const dpr = canvas._dpr || 1;
  return { w: canvas.width / dpr, h: canvas.height / dpr, dpr };
}

// Patch render/camera to use logical size
function renderWithDpr() {
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');
  const dpr = canvas._dpr || 1;
  const w = canvas.width / dpr;
  const h = canvas.height / dpr;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  ctx.save();
  ctx.translate(-Math.floor(state.camera.x), -Math.floor(state.camera.y));

  drawMapCtx(ctx, w, h);
  drawDrops(ctx);
  drawShadowsAndEntities(ctx);
  drawProjectiles(ctx);
  drawParticles(ctx);
  drawFloatTexts(ctx);

  ctx.restore();

  drawMinimap(ctx, w, h);
  drawTargetFrame(ctx, w, h);
  ctx.restore();
}

function drawTile(ctx, t, px, py, tx, ty) {
  let base = '#3f5a35';
  if (t === 1) base = '#6a5a42';
  if (t === 2) base = '#2f5f7a';
  if (t === 3) base = '#6a6762';
  if (t === 4) base = '#35502d';
  if (t === 5) base = '#3a3532';
  ctx.fillStyle = base;
  ctx.fillRect(px, py, TILE, TILE);

  const v = ((tx * 73856093) ^ (ty * 19349663)) & 7;
  if (t === 0 || t === 1) {
    ctx.fillStyle = t === 0 ? 'rgba(30,60,20,0.18)' : 'rgba(40,25,15,0.15)';
    ctx.fillRect(px + (v % 4) * 8, py + ((v >> 1) % 4) * 8, 8, 8);
    if (t === 0 && v < 3) {
      ctx.strokeStyle = 'rgba(90,140,60,0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px + 10 + v * 6, py + 30);
      ctx.lineTo(px + 8 + v * 6, py + 20);
      ctx.moveTo(px + 14 + v * 6, py + 30);
      ctx.lineTo(px + 14 + v * 6, py + 18);
      ctx.stroke();
    }
  }
  if (t === 2) {
    ctx.fillStyle = 'rgba(120, 190, 230, 0.12)';
    ctx.fillRect(px + 6, py + 10 + (v % 3) * 6, 18, 3);
    ctx.fillRect(px + 20, py + 26 - (v % 2) * 6, 14, 3);
    ctx.strokeStyle = 'rgba(180,220,255,0.12)';
    ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
  }
  if (t === 3) {
    ctx.strokeStyle = 'rgba(0,0,0,0.2)';
    ctx.strokeRect(px + 2, py + 2, TILE - 4, TILE - 4);
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.fillRect(px + 4, py + 4, TILE - 10, TILE - 10);
  }
  if (t === 4) {
    ctx.fillStyle = '#2f4a28';
    ctx.fillRect(px, py, TILE, TILE);
    ctx.fillStyle = '#5a3e28';
    ctx.fillRect(px + 20, py + 28, 8, 16);
    ctx.fillStyle = '#2f6a35';
    ctx.beginPath();
    ctx.arc(px + 24, py + 20, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3a7a42';
    ctx.beginPath();
    ctx.arc(px + 20, py + 16, 10, 0, Math.PI * 2);
    ctx.fill();
  }
  if (t === 5) {
    ctx.fillStyle = '#4a4440';
    ctx.fillRect(px, py, TILE, TILE);
    ctx.fillStyle = '#5a5550';
    ctx.fillRect(px + 4, py + 4, TILE - 8, TILE - 18);
    ctx.fillStyle = '#2e2a28';
    ctx.fillRect(px + 2, py + TILE - 10, TILE - 4, 8);
  }

  ctx.strokeStyle = 'rgba(0,0,0,0.07)';
  ctx.strokeRect(px, py, TILE, TILE);
}

function drawMapCtx(ctx, viewW, viewH) {
  const cam = state.camera;
  const startX = Math.max(0, Math.floor(cam.x / TILE));
  const startY = Math.max(0, Math.floor(cam.y / TILE));
  const endX = Math.min(MAP_W - 1, Math.floor((cam.x + viewW) / TILE) + 1);
  const endY = Math.min(MAP_H - 1, Math.floor((cam.y + viewH) / TILE) + 1);

  for (let y = startY; y <= endY; y++) {
    for (let x = startX; x <= endX; x++) {
      drawTile(ctx, map[y][x], x * TILE, y * TILE, x, y);
    }
  }

  // safe zone marker
  ctx.save();
  ctx.strokeStyle = 'rgba(120, 200, 255, 0.15)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(30 * TILE + TILE/2, 30 * TILE + TILE/2, 6 * TILE, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(120, 200, 255, 0.04)';
  ctx.fill();
  ctx.restore();
}

function updateCamera() {
  const { w, h } = getCanvasSize();
  const p = state.player;
  state.camera.x = clamp(p.x - w / 2, 0, Math.max(0, WORLD_W - w));
  state.camera.y = clamp(p.y - h / 2, 0, Math.max(0, WORLD_H - h));
}

function updateGame(dt) {
  const p = state.player;
  if (!p) return;
  p.anim += dt;
  if (!p.dead) {
    p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.008 * dt);
    p.mp = Math.min(p.maxMp, p.mp + p.maxMp * 0.012 * dt);
  }
  // movement
  if (!p.dead && p.destX !== null) {
    const dx = p.destX - p.x;
    const dy = p.destY - p.y;
    const d = Math.hypot(dx, dy);
    if (d < 3) { p.destX = p.destY = null; }
    else {
      const step = p.speed * dt;
      const nx = p.x + (dx / d) * Math.min(step, d);
      const ny = p.y + (dy / d) * Math.min(step, d);
      p.dir = { x: dx / d, y: dy / d };
      if (isWalkable(nx, ny)) { p.x = nx; p.y = ny; }
      else if (isWalkable(nx, p.y)) { p.x = nx; }
      else if (isWalkable(p.x, ny)) { p.y = ny; }
      else { p.destX = p.destY = null; }
    }
  }
  // pending attack
  if (!p.dead && p.pendingAttack) {
    const t = state.monsters.find(m => m.id === p.pendingAttack && !m.dead);
    if (!t) p.pendingAttack = null;
    else {
      const d = dist(p, t);
      if (d <= p.def.range + t.radius) {
        p.destX = p.destY = null;
        tryBasicAttack(t);
        p.pendingAttack = null;
      } else { p.destX = t.x; p.destY = t.y; }
    }
  }
  if (!p.dead && state.mouse.down && state.targetId) {
    const t = state.monsters.find(m => m.id === state.targetId && !m.dead);
    if (t && dist(p, t) <= p.def.range + t.radius + 30) tryBasicAttack(t);
  }

  updateMonsters(dt);
  updateProjectiles(dt);
  updateParticles(dt);
  updateDrops(dt);
  processRespawns();
  updateCamera();

  // keep mouse world coords in sync with camera
  state.mouse.worldX = state.mouse.x + state.camera.x;
  state.mouse.worldY = state.mouse.y + state.camera.y;

  // hover
  state.hoveredId = null;
  for (const m of state.monsters) {
    if (m.dead) continue;
    if (dist({x: state.mouse.worldX, y: state.mouse.worldY}, m) < m.radius + 8) { state.hoveredId = m.id; break; }
  }
  const canvasEl = document.getElementById('game-canvas');
  canvasEl.style.cursor = state.hoveredId ? 'crosshair' : 'pointer';
}

function gameLoop(ts) {
  if (!state.running) return;
  const dt = Math.min(0.05, (ts - state.lastTime) / 1000);
  state.lastTime = ts;
  updateGame(dt);
  renderWithDpr();
  syncHud();
  requestAnimationFrame(gameLoop);
}

// ========== CHARACTER PREVIEW ==========
let previewAnim = 0;

function drawCharacterPortrait(canvas, cls, name = '', anim = 0, scale = 3) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  const def = CLASS_DEFS[cls] || CLASS_DEFS.dk;
  ctx.clearRect(0, 0, w, h);

  // aura glow
  const glow = ctx.createRadialGradient(w / 2, h * 0.48, 4, w / 2, h * 0.48, w * 0.42);
  glow.addColorStop(0, hexToRgba(def.color, 0.22));
  glow.addColorStop(1, hexToRgba(def.color, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // floor pedestal
  ctx.save();
  ctx.fillStyle = 'rgba(215, 180, 106, 0.08)';
  ctx.beginPath();
  ctx.ellipse(w / 2, h * 0.74, w * 0.22, h * 0.045, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(215, 180, 106, 0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  const fake = {
    cls,
    def,
    name,
    radius: 14,
    dir: { x: 1, y: 0 },
    anim,
    destX: null,
    dead: false,
  };
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(w / (2 * scale), h * 0.64 / scale);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(0, 19, 13, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  drawPlayer(ctx, fake);
  ctx.restore();
}

function hexToRgba(hex, a) {
  const num = parseInt(hex.slice(1), 16);
  return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${a})`;
}

function startCreatePreview() {
  const canvas = document.getElementById('create-preview');
  if (!canvas) return;
  let last = performance.now();
  function frame(ts) {
    const overlay = document.getElementById('create-char-overlay');
    if (!overlay || overlay.classList.contains('hidden')) return;
    previewAnim += Math.min(0.05, (ts - last) / 1000);
    last = ts;
    const name = document.getElementById('hero-name').value.trim();
    drawCharacterPortrait(canvas, createClass, name, previewAnim, 3);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// ========== ACCOUNTS & PERSISTENCE ==========
const DB_KEY = 'muweb_accounts_v1';
const SESSION_KEY = 'muweb_session_v1';
const MAX_CHARS = 5;

function loadDB() {
  try { return JSON.parse(localStorage.getItem(DB_KEY) || '{}'); }
  catch { return {}; }
}
function saveDB(db) {
  localStorage.setItem(DB_KEY, JSON.stringify(db));
}
function getSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); }
  catch { return null; }
}
function setSession(user) {
  if (user) localStorage.setItem(SESSION_KEY, JSON.stringify({ user }));
  else localStorage.removeItem(SESSION_KEY);
}
async function hashPass(pass) {
  if (window.crypto && crypto.subtle) {
    const data = new TextEncoder().encode('muweb::' + pass);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 2166136261;
  for (let i = 0; i < pass.length; i++) { h ^= pass.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
}

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
  state.screen = id === 'auth-screen' ? 'auth' : (id === 'char-screen' ? 'chars' : 'game');
}

function serializePlayer(p) {
  return {
    id: state.activeCharId || uid(),
    name: p.name,
    cls: p.cls,
    level: p.level,
    exp: p.exp,
    expToNext: p.expToNext,
    statPoints: p.statPoints,
    str: p.str, agi: p.agi, vit: p.vit, ene: p.ene,
    hp: Math.ceil(p.hp), mp: Math.ceil(p.mp),
    zen: p.zen,
    inventory: p.inventory.map(i => ({ ...i })),
    x: Math.round(p.x), y: Math.round(p.y),
  };
}

function applyCharData(p, d) {
  p.level = d.level || 1;
  p.exp = d.exp || 0;
  p.expToNext = d.expToNext || 100;
  p.statPoints = d.statPoints || 0;
  p.str = d.str ?? p.def.str;
  p.agi = d.agi ?? p.def.agi;
  p.vit = d.vit ?? p.def.vit;
  p.ene = d.ene ?? p.def.ene;
  p.zen = d.zen || 0;
  p.inventory = (d.inventory || []).map(i => ({ ...i, id: uid() }));
  recalcStats(p);
  p.hp = clamp(d.hp ?? p.maxHp, 1, p.maxHp);
  p.mp = clamp(d.mp ?? p.maxMp, 0, p.maxMp);
  p.x = d.x ?? (30 * TILE + TILE / 2);
  p.y = d.y ?? (30 * TILE + TILE / 2);
  if (!isWalkable(p.x, p.y)) {
    p.x = 30 * TILE + TILE / 2;
    p.y = 30 * TILE + TILE / 2;
  }
}

function saveCurrentCharacter() {
  if (state.screen !== 'game' || !state.player || !state.accountUser || !state.activeCharId) return;
  const db = loadDB();
  const acc = db[state.accountUser];
  if (!acc) return;
  const idx = acc.chars.findIndex(c => String(c.id) === String(state.activeCharId));
  if (idx === -1) return;
  acc.chars[idx] = serializePlayer(state.player);
  saveDB(db);
}

// ========== AUTH SCREEN ==========
let authMode = 'login';

function setAuthError(msg) {
  const el = document.getElementById('auth-error');
  el.textContent = msg || '';
  el.classList.toggle('hidden', !msg);
}

function setAuthMode(mode) {
  authMode = mode;
  document.querySelectorAll('.auth-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === mode));
  document.getElementById('register-extra').classList.toggle('hidden', mode !== 'register');
  document.getElementById('auth-submit').textContent = mode === 'register' ? 'CREAR CUENTA' : 'ENTRAR';
  document.getElementById('auth-pass2').required = mode === 'register';
  setAuthError('');
}

function setupAuth() {
  document.querySelectorAll('.auth-tab').forEach(t => {
    t.addEventListener('click', () => setAuthMode(t.dataset.tab));
  });
  document.getElementById('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    setAuthError('');
    const user = document.getElementById('auth-user').value.trim();
    const pass = document.getElementById('auth-pass').value;
    const pass2 = document.getElementById('auth-pass2').value;
    if (!/^[A-Za-z0-9_]{3,20}$/.test(user)) {
      setAuthError('Usuario: 3-20 caracteres (letras, números o _).');
      return;
    }
    if (pass.length < 4) { setAuthError('La contraseña debe tener al menos 4 caracteres.'); return; }
    const db = loadDB();
    const hash = await hashPass(pass);

    if (authMode === 'register') {
      if (pass !== pass2) { setAuthError('Las contraseñas no coinciden.'); return; }
      if (db[user]) { setAuthError('Ese usuario ya existe.'); return; }
      db[user] = { pass: hash, chars: [] };
      saveDB(db);
    } else {
      if (!db[user] || db[user].pass !== hash) { setAuthError('Usuario o contraseña incorrectos.'); return; }
    }
    state.accountUser = user;
    setSession(user);
    document.getElementById('auth-form').reset();
    showCharScreen();
  });
}

// ========== CHARACTER SELECTION ==========
let selectedCharId = null;
let createClass = 'dk';

function showCharScreen(keepSelected = null) {
  state.running = false;
  document.getElementById('account-label').textContent = state.accountUser || 'Hero';
  selectedCharId = keepSelected;
  renderCharSlots();
  document.getElementById('enter-game-btn').disabled = !selectedCharId;
  showScreen('char-screen');
}

function renderCharSlots() {
  const db = loadDB();
  const acc = db[state.accountUser] || { chars: [] };
  const chars = acc.chars || [];
  const el = document.getElementById('char-slots');
  let html = '';
  for (let i = 0; i < MAX_CHARS; i++) {
    const c = chars[i];
    if (!c) {
      html += `<div class="char-slot empty" data-empty="${i}">
        <div class="slot-plus">+</div>
        <div class="slot-add-label">CREAR PERSONAJE</div>
      </div>`;
      continue;
    }
    const def = CLASS_DEFS[c.cls] || CLASS_DEFS.dk;
    const sel = String(c.id) === String(selectedCharId) ? ' selected' : '';
    html += `<div class="char-slot${sel}" data-char-id="${c.id}">
      <div>
        <div class="slot-top">
          <canvas class="slot-avatar" width="58" height="58" data-slot-preview="${c.id}"></canvas>
          <div>
            <div class="slot-name">${escapeHtml(c.name)}</div>
            <div class="slot-class">${def.name}</div>
            <div class="slot-level">Nivel ${c.level}</div>
          </div>
        </div>
        <div class="slot-meta"><span>Zen: ${c.zen || 0}</span><span>EXP: ${Math.floor(clamp((c.exp || 0) / (c.expToNext || 100), 0, 1) * 100)}%</span></div>
      </div>
      <div class="slot-actions">
        <button class="slot-btn" data-play="${c.id}">JUGAR</button>
        <button class="slot-btn danger" data-delete="${c.id}">BORRAR</button>
      </div>
    </div>`;
  }
  el.innerHTML = html;

  el.querySelectorAll('[data-slot-preview]').forEach(cv => {
    const ch = chars.find(c => String(c.id) === String(cv.getAttribute('data-slot-preview')));
    if (ch) drawCharacterPortrait(cv, ch.cls, '', 0, 1.35);
  });

  el.querySelectorAll('.char-slot.empty').forEach(slot => {
    slot.addEventListener('click', openCreateChar);
  });
  el.querySelectorAll('.char-slot[data-char-id]').forEach(slot => {
    slot.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      selectChar(slot.getAttribute('data-char-id'));
    });
  });
  el.querySelectorAll('[data-play]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-play');
      selectChar(id);
      enterSelectedChar();
    });
  });
  el.querySelectorAll('[data-delete]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-delete');
      const db2 = loadDB();
      const acc2 = db2[state.accountUser];
      const ch = acc2.chars.find(c => String(c.id) === String(id));
      if (!ch) return;
      if (!confirm(`¿Borrar a ${ch.name}? Esta acción no se puede deshacer.`)) return;
      acc2.chars = acc2.chars.filter(c => c.id !== id);
      saveDB(db2);
      if (String(selectedCharId) === String(id)) { selectedCharId = null; document.getElementById('enter-game-btn').disabled = true; }
      renderCharSlots();
    });
  });
}

function selectChar(id) {
  selectedCharId = id;
  document.getElementById('enter-game-btn').disabled = !id;
  document.querySelectorAll('.char-slot[data-char-id]').forEach(s => {
    s.classList.toggle('selected', String(s.getAttribute('data-char-id')) === String(id));
  });
}

function enterSelectedChar() {
  if (!selectedCharId) return;
  const db = loadDB();
  const acc = db[state.accountUser];
  const data = acc && acc.chars.find(c => String(c.id) === String(selectedCharId));
  if (!data) return;
  state.activeCharId = data.id;
  startGame(data);
}

function updateCreateStats() {
  const def = CLASS_DEFS[createClass];
  const hp = Math.floor(def.hp + def.vit * 6 + 8);
  const mp = Math.floor(def.mp + def.ene * 4 + 3);
  const dmg = `${def.dmgBase[0] + Math.floor(def.str / 4) + 1}-${def.dmgBase[1] + Math.floor(def.str / 3) + 1}`;
  document.getElementById('create-stats').innerHTML = `
    <div>HP: <b>${hp}</b></div><div>MP: <b>${mp}</b></div>
    <div>Daño: <b>${dmg}</b></div><div>Defensa: <b>${def.defBase + Math.floor(def.agi / 5 + def.vit / 8)}</b></div>
    <div>Habilidad: <b>${def.skill2.name}</b></div><div>Armas: <b>${def.name}</b></div>`;
}

function openCreateChar() {
  const db = loadDB();
  const acc = db[state.accountUser] || { chars: [] };
  if ((acc.chars || []).length >= MAX_CHARS) {
    alert('Ya tienes el máximo de 5 personajes.');
    return;
  }
  document.getElementById('hero-name').value = '';
  setCreateError('');
  createClass = 'dk';
  document.querySelectorAll('.create-panel .class-card').forEach(c => c.classList.toggle('selected', c.dataset.class === createClass));
  updateCreateStats();
  document.getElementById('preview-caption').textContent = CLASS_DEFS[createClass].name;
  document.getElementById('create-char-overlay').classList.remove('hidden');
  startCreatePreview();
}

function setCreateError(msg) {
  const el = document.getElementById('create-error');
  el.textContent = msg || '';
  el.classList.toggle('hidden', !msg);
}

function setupCreateChar() {
  const cards = document.querySelectorAll('.create-panel .class-card');
  cards.forEach(card => {
    card.addEventListener('click', () => {
      cards.forEach(c => c.classList.remove('selected'));
      card.classList.add('selected');
      createClass = card.dataset.class;
      updateCreateStats();
      document.getElementById('preview-caption').textContent = CLASS_DEFS[createClass].name;
    });
  });
  document.getElementById('close-create-btn').addEventListener('click', () => {
    document.getElementById('create-char-overlay').classList.add('hidden');
  });
  document.getElementById('create-char-submit').addEventListener('click', () => {
    setCreateError('');
    const name = document.getElementById('hero-name').value.trim();
    if (!/^[A-Za-z0-9_]{3,14}$/.test(name)) {
      setCreateError('Nombre: 3-14 caracteres (letras, números o _).');
      return;
    }
    const db = loadDB();
    const acc = db[state.accountUser];
    if (!acc) return;
    if ((acc.chars || []).length >= MAX_CHARS) { setCreateError('Máximo de 5 personajes alcanzado.'); return; }
    if (acc.chars.some(c => c.name.toLowerCase() === name.toLowerCase())) {
      setCreateError('Ya tienes un personaje con ese nombre.');
      return;
    }
    const p = createPlayer(createClass, name);
    const data = serializePlayer(p);
    data.id = uid();
    acc.chars.push(data);
    saveDB(db);
    document.getElementById('create-char-overlay').classList.add('hidden');
    renderCharSlots();
    selectChar(data.id);
  });
}

// ========== START / EXIT GAME ==========
function startGame(charData) {
  generateMap();
  state.player = createPlayer(charData.cls, charData.name);
  applyCharData(state.player, charData);
  state.monsters = [];
  state.projectiles = [];
  state.particles = [];
  state.floatTexts = [];
  state.drops = [];
  state.messages = [];
  state.targetId = null;
  state.respawnQueue = [];
  state.camera = { x: 0, y: 0 };

  spawnMonsters();
  resizeCanvas();
  updateCamera();

  showScreen('game-screen');
  document.getElementById('death-overlay').classList.add('hidden');
  closeAllPanels();

  syncHud();
  syncCharacterUI();
  syncInventoryUI();
  addMsg('Bienvenido a Lorencia. ¡Defiende la ciudad!', 'system');
  addMsg('Consejo: haz click en un monstruo para atacar.', 'system');

  state.running = true;
  state.lastTime = performance.now();
  requestAnimationFrame(gameLoop);
}

function returnToCharacters() {
  saveCurrentCharacter();
  state.running = false;
  closeAllPanels();
  document.getElementById('death-overlay').classList.add('hidden');
  showCharScreen(state.activeCharId);
}

// ========== BOOT ==========
window.addEventListener('load', () => {
  setupAuth();
  setupCreateChar();
  setupInput();
  document.getElementById('enter-game-btn').addEventListener('click', enterSelectedChar);
  document.getElementById('logout-btn').addEventListener('click', () => {
    saveCurrentCharacter();
    state.accountUser = null;
    state.activeCharId = null;
    setSession(null);
    setAuthMode('login');
    showScreen('auth-screen');
  });
  document.getElementById('btn-exit').addEventListener('click', returnToCharacters);

  window.addEventListener('resize', () => {
    if (state.screen === 'game') {
      resizeCanvas();
      updateCamera();
    }
  });
  window.addEventListener('beforeunload', saveCurrentCharacter);
  setInterval(saveCurrentCharacter, 10000);
  document.getElementById('game-canvas').addEventListener('contextmenu', e => e.preventDefault());

  const session = getSession();
  const db = loadDB();
  if (session && session.user && db[session.user]) {
    state.accountUser = session.user;
    showCharScreen();
  } else {
    setSession(null);
    setAuthMode('login');
    showScreen('auth-screen');
  }
});
