// Wards are conditions. "si X, Y":
//   subjunctive  -> standing: whenever X comes to be true (or happens), Y is cast, and the warder pays for Y then
//   indicative   -> once: X is checked now; if it is true, Y is cast now
// X is bound to a particular thing when the ward is made (your heart, that door), and watched from then on.
import { byPath, walk } from './body.js';
import { resolve } from './target.js';
import { W } from './world.js';

const EVENT = { throw: 'hit', move: 'move', fall: 'fall', raise: 'move' };   // things that happen, rather than states that hold
const RECENT = 2;                                                             // s: how long ago an event may be, for a once-only check

export function bindCondition(ctx, A) {
  const cand = resolve(ctx, A.patient, A.baseAction);
  if (!cand || cand.type === 'none') return { why: cand?.why || 'The si-clause names nothing in the world.' };
  return { cand, act: A.baseAction, neg: !!A.neg, desc: cand.desc };
}

/** The present value of a bound condition: a boolean state, or the time an event last happened. */
export function conditionValue(b, ctx) {
  const c = b.cand, a = b.act, w = ctx.world;
  if (c.type === 'part' || c.type === 'person') {
    const p = ctx.persons.find(q => q.id === c.p.id); if (!p) return false;
    const ev = p.events || {};
    if (c.type === 'part') {
      const nodes = c.nodes.map(n => byPath(p.body, n.path)).filter(Boolean);
      if (!nodes.length) return false;
      if (a === 'move' || a === 'detach') return nodes.some(n => n.detached) || (a === 'move' && false);
      if (a === 'break' || a === 'kill') return nodes.some(n => n.broken && !n.torn);
      if (a === 'burn') return nodes.some(n => n.burning > 0);
      if (EVENT[a]) return ev[EVENT[a]] || 0;
      return false;
    }
    if (a === 'kill') return !!p.body.dead;
    if (a === 'burn') { let f = false; walk(p.body.root, n => { if (n.burning > 0) f = true; }); return f; }
    if (a === 'break') { let f = false; walk(p.body.root, n => { if (n.broken && !n.torn && (n.n === 'os' || n.aka?.includes('os'))) f = true; }); return f; }
    if (a === 'detach') return p.body.root.children.some(r => r.detached);
    if (EVENT[a]) return ev[EVENT[a]] || 0;
    return false;
  }
  if (c.type === 'door' || c.type === 'doorpart') {
    const d = c.door;
    if (a === 'open') return !!d.open; if (a === 'close') return !d.open;
    if (a === 'move') return !!d.open || !d.attached; if (a === 'detach' || a === 'fall') return !d.attached;
    if (a === 'break' || a === 'kill') return !!d.broken; if (a === 'burn') return d.fire > 0;
    return false;
  }
  if (c.type === 'tree' || c.type === 'treepart' || c.type === 'silva') {
    const trees = c.trees || [c.tree];
    if (a === 'burn') return trees.some(t => ['radix', 'truncus', 'ramus', 'frons'].some(pt => w.treeTiles(t, pt).some(q => w.fire[q.y * W + q.x] > 0)));
    if (a === 'kill') return trees.some(t => t.dead);
    return trees.some(t => !w.treeAlive(t));
  }
  if (c.type === 'tile') {
    const { x, y } = c.tiles[0];
    if (a === 'burn') return w.fire[y * W + x] > 0;
    return w.matName(x, y) !== c.mat && !(c.mat === 'terra' && w.matName(x, y) === 'herba');
  }
  if (c.type === 'piece') {
    const pc = ctx.debris?.list.find(q => q.group === c.group);
    if (c.piece?.path) {        // a torn-out organ or limb: it is "moved" as long as it is out of its body
      const p = ctx.persons.find(q => q.id === c.piece.owner), n = p && byPath(p.body, c.piece.path);
      if (a === 'move' || a === 'detach') return !!n?.detached;
    }
    if (a === 'move') return !!pc && !pc.sleep;
    return !pc;
  }
  return false;
}

/** For a standing ward: did the condition just come to pass? Updates the ward's memory. */
export function triggered(ward, ctx) {
  const v = conditionValue(ward.bound, ctx);
  const prev = ward.prev;
  ward.prev = v;
  if (typeof v === 'number') return !ward.bound.neg && v > (prev || 0);
  return ward.bound.neg ? (prev && !v) : (!prev && v);
}
/** For a once-only check: is it true now? */
export function holdsNow(bound, ctx, now) {
  const v = conditionValue(bound, ctx);
  const t = typeof v === 'number' ? v > 0 && now - v < RECENT : !!v;
  return bound.neg ? !t : t;
}
