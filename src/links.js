// What is joined to what. Things may be nested (a stone in a pouch, a heart lodged in a breast: not joined) or
// joined (a head to its body, a tile to the tiles it touches, a tree to the earth by its roots, a door to its wall
// by hinges, a thing stuck fast with "haeret"). To move a thing is to move everything joined to it: only
// "dīvidere" parts what is joined. Whatever is joined to the bottom of the world is the land, and moves only if
// the whole land does.
import { TILE, TILE_M, W, H, M, MAT } from './world.js';

const TILE_VOL = TILE_M ** 3;
const TREE = new Set(['arbor', 'radix', 'ramus', 'frons']);
const matKey = (m) => m === M.herba ? M.terra : m;          // grass is the skin of the earth: one body with it
let memo = { world: null, version: -1 };

function tileKg(world, m) { const n = MAT[m], p = world.mats[n] || {}; return (p.density || 1000) * TILE_VOL * (n === 'frons' ? 0.1 : 1); }
const joins = (world, m) => m !== M.air && !world.isLiquidId(m) && (world.solidMat(m) || TREE.has(MAT[m]));     // a liquid holds to nothing

/** Label every tile twice: by the body of one stuff it belongs to (all the touching earth; one pool of water), and by
 *  the joined mass it is part of (all touching solid tiles of any stuff, with the trees rooted in them). */
function build(world) {
  if (memo.world === world && memo.version === (world.version || 0)) return memo;
  const N = W * H, mat = new Int32Array(N).fill(-1), solid = new Int32Array(N).fill(-1);
  const mats = [], solids = [];
  const flood = (start, lab, fits, out) => {
    const id = out.length, stack = [start], body = { tiles: [], kg: 0, land: false, m: world.t[start] };
    lab[start] = id;
    while (stack.length) {
      const i = stack.pop(), x = i % W, y = (i - x) / W;
      body.tiles.push({ x, y }); body.kg += tileKg(world, world.t[i]) * (world.lvl?.[i] ? world.lvl[i] / 16 : 1);     // a liquid tile only as full as it is
      if (y === H - 1) body.land = true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx; if (lab[j] >= 0 || !fits(world.t[j])) continue;
        lab[j] = id; stack.push(j);
      }
    }
    out.push(body);
  };
  for (let i = 0; i < N; i++) {
    const m = world.t[i]; if (m === M.air) continue;
    if (mat[i] < 0) { const k = matKey(m); flood(i, mat, (n) => matKey(n) === k, mats); }
    if (solid[i] < 0 && joins(world, m)) flood(i, solid, (n) => joins(world, n), solids);
  }
  memo = { world, version: world.version || 0, mat, solid, mats, solids };
  return memo;
}

/** Every body of one stuff in the world ("terra": each stretch of earth; "aqua": each pool). */
export function bodiesOf(world, m) {
  const B = build(world), k = matKey(m);
  return B.mats.filter(b => matKey(b.m) === k);
}
/** The body of one stuff a tile belongs to. */
export function bodyAt(world, x, y) { const B = build(world), i = B.mat[y * W + x]; return i >= 0 ? B.mats[i] : null; }
/** The joined mass a tile belongs to: { tiles, kg, land }. */
export function massAt(world, x, y) { const B = build(world), i = B.solid[y * W + x]; return i >= 0 ? B.solids[i] : null; }

/** Everything joined to a candidate thing: what moving it moves.
 *  { kg, land, person (when the thing is a body's part or stuck to a body: the body is what moves), holder, why } */
export function joined(ctx, t) {
  const w = ctx.world;
  const fromTiles = (tiles, own) => {
    if (!tiles?.length) return null;
    const q = tiles[0], m = w.get(q.x, q.y);
    if (w.isLiquidId(m)) return { kg: own, land: false };                 // water holds to nothing
    const J = massAt(w, q.x, q.y);
    if (!J) return { kg: own, land: false };
    return { kg: J.kg, land: J.land, tiles: J.tiles.length, why: J.tiles.length > tiles.length ? `joined to ${J.tiles.length} tiles of ground${J.land ? ', the land itself' : ''}` : null };
  };
  const stuckOn = (holderId) => (ctx.debris?.list || []).filter(pc => pc.inside?.on && pc.inside.kind === 'person' && pc.inside.id === holderId).reduce((s, pc) => s + (pc.mass || 0), 0);
  switch (t.type) {
    case 'person': return { kg: 70 + stuckOn(t.p.id), land: false, person: t.p };
    case 'part': return { kg: 70 + stuckOn(t.p.id), land: false, person: t.p, why: `joined to ${t.p === ctx.caster ? 'your' : t.p.name + "'s"} body: the body moves with it` };
    case 'piece': {
      const on = t.piece?.inside?.on ? t.piece.inside : null;
      if (!on) return { kg: t.mass || 1, land: false };
      if (on.kind === 'person') { const p = ctx.persons.find(q => q.id === on.id); return p ? { kg: 70 + stuckOn(p.id), land: false, person: p, why: `stuck fast to ${p === ctx.caster ? 'you' : p.name}: ${p === ctx.caster ? 'you move' : 'they move'} with it` } : { kg: t.mass || 1, land: false }; }
      if (on.kind === 'door') { const d = w.doors.find(q => q.id === on.id); return d ? { ...joined(ctx, { type: 'door', door: d }), why: 'stuck fast to the door' } : { kg: t.mass || 1, land: false }; }
      const J = fromTiles([{ x: on.x, y: on.y }], t.mass || 1); return { ...J, why: `stuck fast to the ${MAT[w.get(on.x, on.y)]}${J.land ? ', which is one with the land' : ''}` };
    }
    case 'door': case 'doorpart': {
      const d = t.door;
      if (!d.attached) return { kg: 31.3, land: false };
      // hung on its hinges in the wall: it swings freely; any other motion moves the wall it hangs in
      const frame = [{ x: d.x - 1, y: d.y }, { x: d.x + 1, y: d.y }, { x: d.x, y: d.y - 1 }, { x: d.x, y: d.y + 3 }].find(q => w.solid(q.x, q.y) && w.get(q.x, q.y) !== M.air);
      const J = frame ? fromTiles([frame], 31.3) : { kg: 31.3, land: false };
      return { ...J, kg: J.kg + 31.3, hinged: true, why: `hung by its hinges in the wall${J.land ? ', which is one with the land' : ''}` };
    }
    case 'tree': case 'treepart': case 'silva': {
      const tree = t.tree || t.trees?.[0]; const roots = tree ? w.treeTiles(tree, 'radix') : [];
      const J = fromTiles(roots.length ? roots : t.tiles, 500);
      return J ? { ...J, why: `rooted in the earth${J.land ? ', which is one with the land' : ''}` } : { kg: 500, land: false };
    }
    case 'tile': return fromTiles(t.tiles, (t.tiles?.length || 1) * tileKg(w, M[t.mat] ?? M.terra)) || { kg: 1, land: false };
    case 'stone': return { kg: 2, land: false };
  }
  return { kg: t.mass || 1, land: false };
}
export const kgText = (kg) => kg >= 1e6 ? `${(kg / 1000).toLocaleString('en', { maximumFractionDigits: 0 })} t` : kg >= 1000 ? `${(kg / 1000).toFixed(1)} t` : `${kg.toFixed(kg < 10 ? 1 : 0)} kg`;
