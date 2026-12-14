// Tile world: a Terraria-like 2D grid generated from a shared seed, so every peer
// builds the identical world and only edits travel over the network.
export const TILE = 16;          // pixels per tile
export const TILE_M = 0.6;       // metres per tile (a person is three tiles tall)
export const W = 420, H = 170;

export const MAT = ['air', 'terra', 'herba', 'harena', 'saxum', 'lignum', 'arbor', 'frons', 'aqua', 'ferrum', 'argentum', 'aurum', 'gemma', 'radix', 'ramus'];
export const M = Object.fromEntries(MAT.map((n, i) => [n, i]));
// One rule for every liquid (ūmidus, in the definitions the player reads): it runs down and spreads, gathers into a
// pool where it stops, and enough of it (a tile's worth) lies as a body of that liquid, which runs and levels in turn.
// A stuff its definition makes a liquid (aqua, sanguis, …) has its own tile. Every other stuff has a second tile:
// itself lying as a liquid (molten, or ground fine enough to pour). LIQ marks those.
export const LIQ = new Uint8Array(256);
export const LIQUID_OF = {};                 // stuff -> the tile it is as a liquid
/** Make the liquid tiles. Called once, with the same data on every peer, before any world is made. */
export function registerLiquids(materials, status = {}) {
  if (registerLiquids.done) return; registerLiquids.done = true;
  for (const n of Object.keys(status).filter(n => status[n] === 'liquid').sort()) {
    if (!materials[n]) materials[n] = { hard: 0, density: 1000, c: 4186, break: 0, bond: 0, solid: false };
    materials[n].fluid = true; materials[n].solid = false;
    if (!(n in M)) { M[n] = MAT.length; MAT.push(n); }
    LIQUID_OF[n] = M[n];
  }
  for (const n of Object.keys(materials).sort()) {
    if (n in LIQUID_OF || n === 'air' || n === '_comment') continue;
    LIQ[MAT.length] = 1; LIQUID_OF[n] = MAT.length; MAT.push(n);
  }
}

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function valueNoise2(seed) {
  const r = rng(seed), P = new Float32Array(256 * 256);
  for (let i = 0; i < P.length; i++) P[i] = r();
  const at = (x, y) => P[((y & 255) << 8) | (x & 255)];
  const sm = t => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = sm(x - xi), yf = sm(y - yi);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
  };
}

export class World {
  constructor(seed, materials) {
    this.seed = seed;
    this.mats = materials;               // from compositions.src.json
    this.t = new Uint8Array(W * H);
    this.fire = new Float32Array(W * H); // seconds of burning left
    this.heat = new Float32Array(W * H); // degrees above ambient (cosmetic glow)
    this.doors = [];
    this.trees = [];                     // each tree: its roots, trunk, branches and foliage, as tile lists
    this.spawns = [];
    this.sky = new Int16Array(W);
    this.edits = new Map();              // host: idx -> material (for late joiners); a liquid's level rides above bit 8
    this.lvl = new Uint8Array(W * H);    // how full a liquid tile is, in sixteenths (0: full)
    this.tint = new Map();               // idx -> { color, name }: a colour the magic gave the tile
    this.generate();
  }
  idx(x, y) { return y * W + x; }
  in(x, y) { return x >= 0 && y >= 0 && x < W && y < H; }
  get(x, y) { return this.in(x, y) ? this.t[y * W + x] : M.saxum; }
  matName(x, y) { return MAT[this.get(x, y)]; }
  set(x, y, m, record = true) {
    if (!this.in(x, y)) return;
    this.t[y * W + x] = m; this.lvl[y * W + x] = 0;
    this.version = (this.version || 0) + 1;      // links.js recounts what is joined to what
    if (m === M.air || !this.mats[MAT[m]]?.ignite) this.fire[y * W + x] = 0;
    if (record) this.edits.set(y * W + x, m);
    this.updateSky(x);
    this.onSet?.(x, y);
  }
  /** Is tile m a liquid lying in the world (a stuff that is a liquid, or one made to lie as a liquid)? */
  isLiquidId(m) { return m !== M.air && (!!LIQ[m] || !!this.mats[MAT[m]]?.fluid); }
  /** The stuff of the liquid at (x, y), or null. */
  liquidAt(x, y) { if (!this.in(x, y)) return null; const m = this.t[y * W + x]; return this.isLiquidId(m) ? MAT[m] : null; }
  isLiquid(x, y) { return this.liquidAt(x, y) !== null; }
  /** How full the liquid at (x, y) is, in sixteenths of a tile (0 if there is none). */
  level(x, y) { if (!this.in(x, y)) return 0; const i = y * W + x; return this.isLiquidId(this.t[i]) ? (this.lvl[i] || 16) : 0; }
  /** Is the point (px, py), in pixels, under the surface of a liquid (as deep as that tile of it is)? */
  submerged(px, py) { const x = Math.floor(px / TILE), y = Math.floor(py / TILE), n = this.level(x, y); return n > 0 && py >= (y + 1) * TILE - TILE * n / 16; }
  /** Lay n sixteenths of liquid m at (x, y); 0 leaves air. */
  setLiquid(x, y, m, n, record = true) {
    if (!this.in(x, y)) return;
    const i = y * W + x;
    if (n <= 0) { if (this.t[i] !== M.air) this.set(x, y, M.air, record); return; }
    if (this.t[i] !== m) this.set(x, y, m, record);
    this.lvl[i] = n >= 16 ? 0 : n;
    if (record) this.edits.set(i, m | (this.lvl[i] << 8));
    this.onSet?.(x, y);
  }
  solidMat(m) { return m !== M.air && !LIQ[m] && !this.mats[MAT[m]]?.fluid && !!this.mats[MAT[m]]?.solid; }
  solid(x, y) {
    if (!this.in(x, y)) return true;
    if (this.solidMat(this.t[y * W + x])) return true;
    for (const d of this.doors) if (d.attached && !d.open && !d.broken && x === d.x && y >= d.y && y < d.y + 3) return true;
    return false;
  }
  updateSky(x) {
    let y = 0;
    while (y < H && !this.solidMat(this.t[y * W + x]) && !this.isLiquidId(this.t[y * W + x])) y++;
    this.sky[x] = y;
  }

  generate() {
    const r = rng(this.seed), n2 = valueNoise2(this.seed ^ 0x9e37), n3 = valueNoise2(this.seed ^ 0x1234);
    const ph = [r() * 6.28, r() * 6.28, r() * 6.28];
    const surf = new Int16Array(W);
    for (let x = 0; x < W; x++) {
      surf[x] = Math.round(58 + Math.sin(x / 37 + ph[0]) * 7 + Math.sin(x / 13 + ph[1]) * 3 + Math.sin(x / 91 + ph[2]) * 10 + (n2(x / 9, 3) - 0.5) * 4);
    }
    // flat building plots: two spawns and a central ruin
    const plots = [52, Math.floor(W / 2), W - 62];
    for (const px of plots) { const y0 = surf[px]; for (let x = px - 10; x <= px + 12; x++) surf[x] = y0; }
    for (let x = 0; x < W; x++) {
      const s = surf[x], dirt = 5 + Math.floor(n2(x / 7, 11) * 5);
      for (let y = 0; y < H; y++) {
        let m = M.air;
        if (y === s) m = M.herba;
        else if (y > s && y <= s + dirt) m = M.terra;
        else if (y > s + dirt) m = M.saxum;
        if (y > s + 6 && y < H - 2) {
          const cave = n3(x / 14, y / 9) + n2(x / 31, y / 23) * 0.6;
          if (cave > 1.05) m = M.air;
        }
        if (y >= H - 2) m = M.saxum;
        this.t[y * W + x] = m;
      }
    }
    // ore veins by depth (Pliny 33-37: gold lies deepest, gems in the darkest stone)
    const veins = [['ferrum', 14, 110, 4], ['argentum', 35, 60, 3], ['aurum', 55, 40, 3], ['gemma', 80, 25, 2]];
    for (const [mat, minDepth, count, size] of veins) {
      for (let k = 0; k < count; k++) {
        let x = Math.floor(r() * W), y = 60 + minDepth + Math.floor(r() * (H - 64 - minDepth));
        for (let s = 0; s < size * 3; s++) {
          if (this.in(x, y) && this.t[y * W + x] === M.saxum) this.t[y * W + x] = M[mat];
          x += Math.round(r() * 2 - 1); y += Math.round(r() * 2 - 1);
        }
      }
    }
    // a lake and sandy shores
    for (let k = 0; k < 2; k++) {
      const cx = Math.floor(W * (0.3 + 0.4 * k) + r() * 20), rad = 9 + Math.floor(r() * 5), base = surf[cx];
      for (let x = cx - rad - 3; x <= cx + rad + 3; x++) {
        const depth = Math.max(0, Math.round(Math.sqrt(Math.max(0, rad * rad - (x - cx) ** 2)) * 0.5));
        for (let y = base - 4; y < base + depth + 3; y++) {
          if (!this.in(x, y)) continue;
          if (y < base) { this.t[y * W + x] = M.air; continue; }
          if (Math.abs(x - cx) <= rad && y < base + depth) this.t[y * W + x] = M.aqua;
          else if (this.t[y * W + x] !== M.air) this.t[y * W + x] = M.harena;
        }
        surf[x] = Math.min(surf[x], base);
      }
    }
    // trees, each one a structure: roots below, trunk, branches, foliage (Plin. 16.30-31)
    for (let x = 5; x < W - 5; x++) {
      if (plots.some(p => Math.abs(x - p) < 14)) continue;
      const s = surf[x];
      if (this.t[s * W + x] !== M.herba || r() > 0.11) continue;
      const tree = { id: 't' + this.trees.length, x, base: s, parts: { radix: [], truncus: [], ramus: [], frons: [] }, barkless: false };
      const put = (xx, yy, m, part, onlyInto) => {
        if (!this.in(xx, yy)) return;
        const cur = this.t[yy * W + xx];
        if (onlyInto && !onlyInto.includes(cur)) return;
        this.t[yy * W + xx] = m; tree.parts[part].push({ x: xx, y: yy });
      };
      const h = 5 + Math.floor(r() * 5);
      for (let y = s - 1; y >= s - h; y--) put(x, y, M.arbor, 'truncus');
      // roots spread down and out through the soil
      put(x, s + 1, M.radix, 'radix', [M.terra]); put(x, s + 2, M.radix, 'radix', [M.terra]);
      for (const dir of [-1, 1]) { let rx = x, ry = s + 1; for (let k = 0; k < 2 + Math.floor(r() * 3); k++) { rx += dir; ry += r() < 0.6 ? 1 : 0; put(rx, ry, M.radix, 'radix', [M.terra]); } }
      // branches from the upper trunk
      for (let k = 0; k < 2; k++) {
        const by = s - h + 1 + Math.floor(r() * Math.max(1, h - 3)), dir = k ? 1 : -1, len = 1 + Math.floor(r() * 2);
        for (let j = 1; j <= len; j++) put(x + dir * j, by - (j > 1 ? 1 : 0), M.ramus, 'ramus', [M.air]);
      }
      for (let dy = -2; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) {
        if (Math.abs(dx) + Math.abs(dy) < 4) put(x + dx, s - h + dy, M.frons, 'frons', [M.air]);
      }
      this.trees.push(tree);
      x += 4;
    }
    // huts with locked doors
    plots.forEach((px, i) => this.hut(px, surf[px], i));
    for (let x = 0; x < W; x++) this.updateSky(x);
  }
  hut(px, gy, i) {
    const w = 9, h = 5, left = px - 4;
    for (let x = left; x < left + w; x++) {
      for (let y = gy - h; y < gy; y++) this.t[y * W + x] = M.air;
      this.t[(gy - h - 1) * W + x] = M.lignum;          // roof
      this.t[gy * W + x] = M.lignum;                    // floor
    }
    for (let y = gy - h - 1; y < gy; y++) { this.t[y * W + left] = M.lignum; this.t[y * W + left + w - 1] = M.lignum; }
    // doorway in the right wall, 3 tall
    const dx = left + w - 1;
    for (let y = gy - 3; y < gy; y++) this.t[y * W + dx] = M.air;
    this.doors.push({ id: 'd' + i, x: dx, y: gy - 3, open: false, locked: true, hinges: 2, attached: true, broken: false, fire: 0, vx: 0, vy: 0, px: dx * TILE, py: (gy - 3) * TILE, rot: 0 });
    this.t[(gy - 1) * W + px] = M.gemma;                // treasure inside
    if (i !== 1) this.spawns.push({ x: (dx + 3) * TILE, y: (gy - 3) * TILE });
  }
  /** A tree's tiles of one part that still exist. */
  treeTiles(tree, part) {
    const want = { radix: M.radix, truncus: M.arbor, ramus: M.ramus, frons: M.frons }[part];
    return tree.parts[part].filter(({ x, y }) => this.t[y * W + x] === want);
  }
  treeAlive(tree) { return this.treeTiles(tree, 'truncus').length > 0; }
  /** Forests: trees whose trunks stand within `prox` tiles of one another, chained. */
  silvae(prox = 10) {
    const live = this.trees.filter(t => this.treeAlive(t)), seen = new Set(), out = [];
    for (const t of live) {
      if (seen.has(t)) continue;
      const group = [t]; seen.add(t);
      for (let k = 0; k < group.length; k++) for (const u of live) if (!seen.has(u) && Math.abs(u.x - group[k].x) <= prox) { seen.add(u); group.push(u); }
      if (group.length >= 2) out.push(group);
    }
    return out;
  }
  surfaceAt(x) { return this.sky[Math.max(0, Math.min(W - 1, x))]; }
  /** Nearest tile (by squared distance) satisfying pred, within r tiles of (cx,cy). */
  nearestTile(cx, cy, r, pred, n = 1) {
    const found = [];
    for (let y = Math.max(0, cy - r); y <= Math.min(H - 1, cy + r); y++)
      for (let x = Math.max(0, cx - r); x <= Math.min(W - 1, cx + r); x++)
        if (pred(this.t[y * W + x], x, y)) found.push({ x, y, d: (x - cx) ** 2 + (y - cy) ** 2 });
    found.sort((a, b) => a.d - b.d);
    return found.slice(0, n);
  }
}
