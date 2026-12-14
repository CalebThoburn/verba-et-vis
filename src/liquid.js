// Liquids smaller than a tile: what a wound lets out, what a jar spills. Every stuff whose definition makes it a
// liquid (definitiones: status, read from its kind: sanguis is a ūmor, so a liquid) behaves the same way here:
// it leaves its source as a stream of drops in an arc, the drops land and gather into a pool, a pool lies on the
// ground as one round body that grows as more comes into it, and pools of the same stuff that touch run together
// into one. A pool with no ground under it falls; one at a ledge spills over it. Where it meets a body of water
// tiles it is lost into the water.
import { TILE, H as WORLD_H } from './world.js';

export const L_PER_TILE = 1000 * 0.6 ** 3;      // litres in one tile of liquid

export class Liquids {
  constructor() { this.drops = []; this.pools = []; this.seq = 0; }
  /** Let out `l` litres of `mat` from (x, y), thrown at (vx, vy) px/s, as a stream of drops. */
  pour(mat, l, x, y, vx = 0, vy = 0, color = null, src = null) {
    const n = Math.max(1, Math.min(24, Math.round(l / 0.02)));
    for (let k = 0; k < n; k++) {
      const j = (Math.random() - 0.5);
      this.drops.push({ mat, l: l / n, x, y, vx: vx * (0.92 + Math.random() * 0.16) + j * 6, vy: vy * (0.92 + Math.random() * 0.16) - Math.random() * 6, delay: k * 0.012, color, src: src || `pour${this.seq}`, born: ++this.seq });
    }
  }
  /** A steady leak: a little each moment, in an arc from the hole. */
  leak(mat, lps, dt, x, y, dir, color = null, src = null) {
    const l = lps * dt; if (l <= 0) return;
    // a steady jet: the harder it runs, the further it arcs
    const v = 30 + Math.min(70, lps * 400);
    this.drops.push({ mat, l, x, y, vx: dir * v * (0.95 + Math.random() * 0.1), vy: -v * 0.55, delay: 0, color, src, born: ++this.seq });
  }
  /** The litres of `mat` lying in pools (and falling) in the world. */
  total(mat) { return this.pools.filter(p => p.mat === mat).reduce((s, p) => s + p.l, 0); }
  /** A pool's width in px: a round body that spreads as it grows. */
  static width(l) { return Math.min(TILE * 6, 6 + Math.sqrt(l) * 28); }
  static depth(l) { return Math.min(6, 1.2 + Math.sqrt(l) * 2.2); }
  update(dt, world, G) {
    const solid = (px, py) => world.solid(Math.floor(px / TILE), Math.floor(py / TILE));
    const water = (px, py) => world.isWater?.(Math.floor(px / TILE), Math.floor(py / TILE));
    // drops fly, and land
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      if (d.delay > 0) { d.delay -= dt; continue; }
      d.vy += G * dt; d.x += d.vx * dt; d.y += d.vy * dt;
      if (water(d.x, d.y)) { this.drops.splice(i, 1); continue; }
      if (solid(d.x, d.y) || this.pools.some(p => onPool(p, d))) {
        // it lands on the top of the ground it struck
        let y = d.y; while (solid(d.x, y - 1) && y > 0) y -= 1;
        const top = Math.floor(y / TILE) * TILE;
        const surf = solid(d.x, d.y) ? top : this.pools.find(p => onPool(p, d)).y;
        this.add(d.mat, d.l, d.x, surf, d.color);
        this.drops.splice(i, 1);
        continue;
      }
      if (d.y > WORLD_H * TILE + 200) this.drops.splice(i, 1);
    }
    // pools: run together, spill, fall
    for (let i = this.pools.length - 1; i >= 0; i--) {
      const p = this.pools[i];
      p.grow = Math.max(0, (p.grow || 0) - dt * 2);
      const w = Liquids.width(p.l);
      if (water(p.x, p.y + 2)) { this.pools.splice(i, 1); continue; }
      const under = (x) => solid(x, p.y + 2);
      if (!under(p.x)) { this.pools.splice(i, 1); this.pour(p.mat, p.l, p.x, p.y + 2, 0, 0, p.color); continue; }
      // at a ledge it spills: the part over the edge runs off
      for (const side of [-1, 1]) {
        const ex = p.x + side * w / 2;
        if (!under(ex) && p.l > 0.02) {
          const run = Math.min(p.l * 0.5, 0.6 * dt + p.l * 0.4 * dt);
          p.l -= run; p.x -= side * 4 * dt;
          this.drops.push({ mat: p.mat, l: run, x: ex + side * 2, y: p.y - 1, vx: side * 25, vy: 0, delay: 0, color: p.color });
        }
      }
      if (p.l < 0.002) this.pools.splice(i, 1);
    }
    this.merge();
  }
  /** Bring `l` litres into the pool there, or begin one. */
  add(mat, l, x, y, color = null) {
    const p = this.pools.find(q => q.mat === mat && Math.abs(q.y - y) < 3 && Math.abs(q.x - x) <= Liquids.width(q.l) / 2 + 4);
    if (p) { p.x = (p.x * p.l + x * l) / (p.l + l); p.l += l; p.grow = 1; return p; }
    const q = { id: `pool${++this.seq}`, mat, l, x, y, color, grow: 1, shown: 0 };
    this.pools.push(q); return q;
  }
  /** Pools of the same stuff on the same ground that touch are one body. */
  merge() {
    for (let i = 0; i < this.pools.length; i++) for (let j = this.pools.length - 1; j > i; j--) {
      const a = this.pools[i], b = this.pools[j];
      if (a.mat !== b.mat || Math.abs(a.y - b.y) > 2) continue;
      if (Math.abs(a.x - b.x) > (Liquids.width(a.l) + Liquids.width(b.l)) / 2) continue;
      a.x = (a.x * a.l + b.x * b.l) / (a.l + b.l); a.l += b.l; a.grow = 1;
      this.pools.splice(j, 1);
    }
  }
  /** Take up to `l` litres out of a pool; returns what was taken. */
  take(pool, l) { const t = Math.min(l, pool.l); pool.l -= t; if (pool.l < 0.002) this.pools = this.pools.filter(p => p !== pool); return t; }
  /** The pools of `mat` (or any) near a point, nearest first. */
  near(x, y, mat = null, r = Infinity) {
    return this.pools.filter(p => (!mat || p.mat === mat) && Math.hypot(p.x - x, p.y - y) <= r).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
  }
  find(at) { return this.pools.find(p => p.id === at.id) || this.near(at.x, at.y, at.mat, 24)[0] || null; }
}
const onPool = (p, d) => Math.abs(d.y - p.y) < 2 && Math.abs(d.x - p.x) <= Liquids.width(p.l) / 2;
