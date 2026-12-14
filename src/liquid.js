// Every liquid follows one rule, the rule of ūmidus in the definitions the player reads: water, blood, sap, and
// anything made a liquid (molten, or ground fine enough to pour). It leaves its source as a stream of drops in an
// arc; the drops land and gather into a pool; a pool lies on the ground as one round body that grows as more comes
// into it, and pools of the same stuff that touch run together into one. A pool with no ground under it falls; one
// at a ledge spills over it. When a pool holds a tile's worth, that much of it lies as a body of the liquid (tiles),
// and a body runs down and levels itself. A drop that falls into a body of its own stuff adds to it; into a body
// of another liquid, it is lost in it.
import { TILE, H as WORLD_H, W as WORLD_W, M, MAT, LIQUID_OF } from './world.js';

export const L_PER_TILE = 1000 * 0.6 ** 3;      // litres in one tile of liquid

export class Liquids {
  constructor() { this.drops = []; this.pools = []; this.seq = 0; this.active = new Set(); this.moved = []; this.changes = []; this.fed = new Map(); this.makesBodies = true; this.time = 0; }
  /** Let out `l` litres of `mat` from (x, y), thrown at (vx, vy) px/s, as a stream of drops. */
  pour(mat, l, x, y, vx = 0, vy = 0, color = null, src = null, into = null) {
    const n = Math.max(1, Math.min(24, Math.round(l / 0.02)));
    for (let k = 0; k < n; k++) {
      const j = (Math.random() - 0.5);
      this.drops.push({ mat, l: l / n, x, y, vx: vx * (0.92 + Math.random() * 0.16) + j * 6, vy: vy * (0.92 + Math.random() * 0.16) - Math.random() * 6, delay: k * 0.012, color, src: src || `pour${this.seq}`, born: ++this.seq, into });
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
  /** The pool as it lies: its centre, width and depth, within the walls that hem it. */
  static shape(p, l = p.l) {
    const w0 = Liquids.width(l), d0 = Liquids.depth(l);
    if (p.x0 == null) return { x: p.x, w: w0, d: d0 };
    const w = Math.max(3, Math.min(w0, p.x1 - p.x0)), d = Math.min(TILE * 0.9, d0 * Math.sqrt(w0 / w));
    return { x: (p.x0 + p.x1) / 2, w, d };
  }
  update(dt, world, G) {
    const solid = this.solid = (px, py) => world.solid(Math.floor(px / TILE), Math.floor(py / TILE));
    const water = (px, py) => world.liquidAt?.(Math.floor(px / TILE), Math.floor(py / TILE)) || null;
    this.time += dt;
    // drops fly in small steps, so none passes through a wall: struck from the side, a drop runs down the wall;
    // struck from above, it lands on the top of what it struck
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      if (d.delay > 0) { d.delay -= dt; continue; }
      // a drop let out inside something solid (a wound against a wall) comes out on the open side of it
      if (!d.out) { d.out = true; for (let k = 0; k < 3 && solid(d.x, d.y); k++) d.y = Math.floor(d.y / TILE) * TILE - 1; }
      const inL = water(d.x, d.y);
      if (inL || (d.into && this.absorb?.(d))) { if (inL) this.feed(world, d.mat, d.x, d.y, d.l); this.drops.splice(i, 1); continue; }
      const n = Math.max(1, Math.ceil(Math.hypot(d.vx, d.vy) * dt / 2)), h = dt / n;
      let landed = null;
      for (let k = 0; k < n && !landed; k++) {
        d.vy += G * h;
        const nx = d.x + d.vx * h, ny = d.y + d.vy * h;
        if (solid(nx, d.y)) { d.vx *= -0.15; } else d.x = nx;           // a wall: it does not go through
        if (solid(d.x, ny)) {
          if (d.vy > 0) landed = { x: d.x, y: Math.floor(ny / TILE) * TILE };   // the top of the tile it fell on
          else d.vy = 0;                                                         // a ceiling
        } else d.y = ny;
        if (!landed) { const on = this.pools.find(p => onPool(p, d)); if (on && d.vy > 0) landed = { x: d.x, y: on.y }; }
        if (water(d.x, d.y)) break;
      }
      { const L = water(d.x, d.y); if (L && !landed) { this.feed(world, d.mat, d.x, d.y, d.l); this.drops.splice(i, 1); continue; } }
      if (landed) { this.add(d.mat, d.l, landed.x, landed.y, d.color); this.drops.splice(i, 1); continue; }
      if (d.y > WORLD_H * TILE + 200) this.drops.splice(i, 1);
    }
    // pools: lie between the walls, spill over ledges, fall when the ground goes
    for (let i = this.pools.length - 1; i >= 0; i--) {
      const p = this.pools[i];
      p.grow = Math.max(0, (p.grow || 0) - dt * 2);
      if (water(p.x, p.y + 2)) { this.feed(world, p.mat, p.x, p.y + 2, p.l); this.pools.splice(i, 1); continue; }
      if (water(p.x, p.y - 2)) { this.feed(world, p.mat, p.x, p.y - 2, p.l); this.pools.splice(i, 1); continue; }     // a body has run over it
      // a tile's worth lies as a body of the liquid, where the pool lies
      while (p.l >= L_PER_TILE) {
        p.l -= L_PER_TILE;
        if (!this.makesBodies) continue;                 // another peer makes the body; its tiles come over the network
        const tx = Math.floor(p.x / TILE), ty = Math.floor((p.y - 1) / TILE);
        this.put(world, p.mat, tx, ty);
      }
      if (p.l < 0.002) { this.pools.splice(i, 1); continue; }
      if (solid(p.x, p.y - 1)) {                    // buried by something put on it: it is pushed up on top
        let y = p.y - 1; while (y > 0 && solid(p.x, y - 1)) y--; p.y = Math.floor(y / TILE) * TILE; continue;
      }
      if (!solid(p.x, p.y + 2)) { this.pools.splice(i, 1); this.pour(p.mat, p.l, p.x, p.y + 2, 0, 0, p.color); continue; }
      // the span it can lie in: to the walls, or to the edge where the ground ends
      const w = Liquids.width(p.l), y = p.y - 1;
      let L = p.x, R = p.x, edgeL = false, edgeR = false;
      while (p.x - L < w / 2) { if (solid(L - 1, y)) break; if (!solid(L - 1, p.y + 2)) { edgeL = true; break; } L--; }
      while (R - p.x < w / 2) { if (solid(R + 1, y)) break; if (!solid(R + 1, p.y + 2)) { edgeR = true; break; } R++; }
      // hemmed in on one side, it shifts away from the wall to lie whole
      p.x0 = L; p.x1 = R;
      for (const [edge, side, ex] of [[edgeL, -1, L], [edgeR, 1, R]]) {
        if (!edge || p.l < 0.02) continue;
        const run = Math.min(p.l * 0.5, 0.6 * dt + p.l * 0.4 * dt);
        p.l -= run;
        this.drops.push({ mat: p.mat, l: run, x: ex + side * 2, y: p.y - 1, vx: side * 25, vy: 0, delay: 0, color: p.color, src: p.id + ':spill' + side, born: ++this.seq });
      }
      if (p.l < 0.002) this.pools.splice(i, 1);
    }
    this.merge();
  }
  /** A tile of `mat` as a liquid at (tx, ty), or on top of what is there; false if there is no room. */
  put(world, mat, tx, ty) {
    const id = LIQUID_OF[mat]; if (id == null) return false;
    for (let k = 0; k < 8 && world.in(tx, ty) && world.get(tx, ty) !== M.air; k++) ty--;
    if (!world.in(tx, ty) || world.get(tx, ty) !== M.air || world.solid(tx, ty)) return false;
    world.set(tx, ty, id); this.changes.push([ty * WORLD_W + tx, id]); return true;
  }
  /** `l` litres of `mat` come into the body of liquid at (px, py): into its own stuff it adds, and a tile's worth
   *  more raises it a tile; into another liquid it is lost in it. */
  feed(world, mat, px, py, l) {
    const tx = Math.floor(px / TILE), ty = Math.floor(py / TILE);
    if (world.liquidAt(tx, ty) !== mat || !this.makesBodies) return;
    const k = mat + ':' + tx, v = (this.fed.get(k) || 0) + l;
    if (v < L_PER_TILE) { this.fed.set(k, v); return; }
    this.fed.set(k, v - L_PER_TILE);
    let y = ty; while (y > 0 && world.liquidAt(tx, y - 1) === mat) y--;
    this.put(world, mat, tx, y - 1);
  }
  /** A tile changed: what is next to it may now run. */
  wake(x, y) { for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) this.active.add((y + j) * WORLD_W + (x + i)); }
  /** Bodies of liquid run down and level: each tick, bottom up, a liquid tile falls into the open below it, or runs
   *  to a side that is open and lower, or (pressed by liquid above it) to a side that is open, or (at the top) over
   *  the body's surface to the nearest place lower than itself. Returns nothing;
   *  what changed is in this.changes, and what moved is in this.moved (for those who watch it flow). */
  flowBodies(world, dt) {
    const TICK = 1 / 12;
    this.flowT = (this.flowT || 0) + dt;
    this.moved = this.moved.filter(m => this.time - m.t < 0.6);
    if (!this.makesBodies) { this.flowT = 0; return; }
    if (!this.seeded) { this.seeded = true; for (let i = 0; i < world.t.length; i++) if (world.isLiquidId(world.t[i])) this.active.add(i); }
    let n = 0;
    while (this.flowT >= TICK && n++ < 3) {
      this.flowT -= TICK; this.tick = (this.tick || 0) + 1;
      const act = [...this.active].filter(i => i >= 0 && i < world.t.length).sort((a, b) => b - a);
      this.active.clear();
      const open = (x, y) => world.in(x, y) && world.t[y * WORLD_W + x] === M.air && !world.solid(x, y);
      for (const i of act) {
        const m = world.t[i]; if (!world.isLiquidId(m)) continue;
        const x = i % WORLD_W, y = Math.floor(i / WORLD_W);
        let to = null;
        if (open(x, y + 1)) to = [x, y + 1];
        else {
          const sides = (this.tick + x) % 2 ? [-1, 1] : [1, -1];
          for (const s of sides) if (open(x + s, y) && open(x + s, y + 1)) { to = [x + s, y]; break; }
          if (!to && world.isLiquidId(world.get(x, y - 1))) for (const s of sides) if (open(x + s, y)) { to = [x + s, y]; break; }
          // at the top, it runs over the body's surface to the nearest place lower than itself: a body levels
          if (!to && !world.isLiquidId(world.get(x, y - 1))) for (const s of sides) {
            for (let k = 1; k <= 24 && !to; k++) {
              const cx = x + s * k;
              if (!open(cx, y)) break;
              if (open(cx, y + 1)) to = [cx, y + 1];
              else if (!world.isLiquidId(world.get(cx, y + 1))) break;
            }
            if (to) break;
          }
        }
        if (!to) continue;
        const tint = world.tint?.get(i);
        world.set(x, y, M.air); world.set(to[0], to[1], m);
        if (tint) { world.tint.delete(i); world.tint.set(to[1] * WORLD_W + to[0], tint); }
        this.changes.push([i, M.air], [to[1] * WORLD_W + to[0], m]);
        this.moved.push({ mat: MAT[m], x: (to[0] + 0.5) * TILE, y: (to[1] + 0.5) * TILE, vx: (to[0] - x) * TILE / TICK, vy: (to[1] - y) * TILE / TICK, t: this.time });
      }
    }
  }
  /** Bring `l` litres into the pool there, or begin one. */
  add(mat, l, x, y, color = null) {
    const p = this.pools.find(q => q.mat === mat && Math.abs(q.y - y) < 3 && Math.abs(q.x - x) <= Liquids.width(q.l) / 2 + 4 && this.open(q.x, x, y));
    if (p) { p.x = (p.x * p.l + x * l) / (p.l + l); p.l += l; p.grow = 1; return p; }
    const q = { id: `pool${++this.seq}`, mat, l, x, y, color, grow: 1, shown: 0 };
    this.pools.push(q); return q;
  }
  /** Is there no wall between x0 and x1 just above the ground at y? */
  open(x0, x1, y) { if (!this.solid) return true; const a = Math.min(x0, x1), b = Math.max(x0, x1); for (let x = a; x <= b; x += 4) if (this.solid(x, y - 2)) return false; return !this.solid(b, y - 2); }
  /** Pools of the same stuff on the same ground that touch are one body. */
  merge() {
    for (let i = 0; i < this.pools.length; i++) for (let j = this.pools.length - 1; j > i; j--) {
      const a = this.pools[i], b = this.pools[j];
      if (a.mat !== b.mat || Math.abs(a.y - b.y) > 2) continue;
      if (Math.abs(a.x - b.x) > (Liquids.width(a.l) + Liquids.width(b.l)) / 2 || !this.open(a.x, b.x, a.y)) continue;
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
