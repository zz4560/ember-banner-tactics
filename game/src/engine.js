// Ember Banner Tactics — pure rules helpers: movement, ranges, damage.
// No DOM in here, so the same code drives the player UI and the enemy AI.

import { COLS, ROWS, TERRAIN } from './data.js';

export const key = (x, y) => x + ',' + y;
export const inBounds = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
export const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

export function terrainAt(chapter, x, y) {
  return TERRAIN[chapter.map[y][x]];
}
export function terrainChar(chapter, x, y) {
  return chapter.map[y][x];
}

// Dijkstra over the grid: returns a Map of "x,y" -> {x, y, cost, prev} for every tile the
// unit can reach with its movement points. Occupied tiles block passage, except the
// unit's own start tile; allies may be passed through but not stopped on.
export function reachable(chapter, units, unit) {
  const occupied = new Map();
  for (const u of units) if (u.hp > 0 && u !== unit) occupied.set(key(u.x, u.y), u);
  const start = { x: unit.x, y: unit.y, cost: 0, prev: null };
  const best = new Map([[key(unit.x, unit.y), start]]);
  const frontier = [start];
  while (frontier.length) {
    frontier.sort((a, b) => a.cost - b.cost);
    const cur = frontier.shift();
    if (best.get(key(cur.x, cur.y)) !== cur) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = cur.x + dx, y = cur.y + dy;
      if (!inBounds(x, y)) continue;
      const step = terrainAt(chapter, x, y).cost;
      if (!Number.isFinite(step)) continue;
      const blocker = occupied.get(key(x, y));
      if (blocker && blocker.side !== unit.side) continue; // cannot pass through enemies
      const cost = cur.cost + step;
      if (cost > unit.moveLeft) continue;
      const k = key(x, y);
      if (!best.has(k) || cost < best.get(k).cost) {
        const node = { x, y, cost, prev: cur };
        best.set(k, node);
        frontier.push(node);
      }
    }
  }
  // Drop tiles occupied by allies: you may pass through, never end stacked.
  for (const [k, node] of [...best]) {
    if (occupied.has(k)) best.delete(k);
    else if (node.cost === 0) best.delete(k);
  }
  return best;
}

// Path (list of tiles, start first) from a reachable() node back to the unit.
export function pathTo(node) {
  const path = [];
  for (let n = node; n; n = n.prev) path.push({ x: n.x, y: n.y });
  return path.reverse();
}

// Effective [min, max] attack range from a tile, including the hill bonus for ranged units.
export function rangeFrom(chapter, unit, x, y) {
  const [lo, hi] = unit.range;
  const bonus = hi > 1 ? terrainAt(chapter, x, y).rangeBonus : 0;
  return [lo, hi + bonus];
}

export function inRange(chapter, unit, fromX, fromY, target) {
  const [lo, hi] = rangeFrom(chapter, unit, fromX, fromY);
  const d = Math.abs(fromX - target.x) + Math.abs(fromY - target.y);
  return d >= lo && d <= hi;
}

// All tiles a unit could attack from its current tile (for the red highlight).
export function attackTiles(chapter, unit) {
  const [lo, hi] = rangeFrom(chapter, unit, unit.x, unit.y);
  const tiles = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const d = Math.abs(x - unit.x) + Math.abs(y - unit.y);
    if (d >= lo && d <= hi) tiles.push({ x, y });
  }
  return tiles;
}

// Damage of one strike: attack minus defence minus terrain, never below 1.
// Bram's Shield Wall aura and a braced stance are folded in by the caller via bonusDef.
export function strikeDamage(chapter, attacker, defender, bonusDef = 0) {
  const ground = terrainAt(chapter, defender.x, defender.y).def;
  return Math.max(1, attacker.atk + (attacker.chargeBonus || 0) - defender.def - ground - bonusDef);
}

// Could the defender counterattack the attacker from where they stand?
export function canCounter(chapter, defender, attacker) {
  return defender.hp > 0 && inRange(chapter, defender, defender.x, defender.y, attacker);
}
