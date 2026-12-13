// Wards are conditions. "si X, Y":
//   subjunctive  -> standing: whenever X comes to be true (or happens), Y is cast, and the warder pays for Y then
//   indicative   -> once: X is checked now; if it is true, Y is cast now
// X is bound to a particular thing when the ward is made (your heart, that door), and watched from then on.
import { byPath, walk, status } from './body.js';
import { resolve } from './target.js';
import { W } from './world.js';

const EVENT = { throw: 'hit', move: 'move', fall: 'fall', raise: 'move' };   // things that happen, rather than states that hold
const RECENT = 2;                                                             // s: how long ago an event may be, for a once-only check
const RECENT_DEED = 10;                                                       // s: and a deed (a spell someone spoke)

// Any verb can be watched. A verb the world simulates (open, break, burn ...) is watched as a state or an event
// of the thing; a verb of a kind the world knows (dying, living, going, speaking, bleeding ...) through that;
// and every verb at all through deeds: whenever anyone's spell does that verb to the thing, or the thing
// (a person) speaks a spell with that verb in it.
const KINDS = [
  ['die', /^(die|perish|expire|be killed|pass away)\b/], ['live', /^(live|be alive|survive)\b/], ['breathe', /^(breathe|respire)\b/],
  ['bleed', /^(bleed|shed blood)\b/], ['flow', /^(flow|stream|pour|drip|leak|gush|run out)\b/], ['go', /^(go|walk|run|come|approach|flee|depart|hasten|hurry|advance|proceed|leave|enter|jump|leap|climb|wander|march|step|rush|move)\b/],
  ['speak', /^(speak|say|talk|call|shout|cry|utter|sing|tell|declare|pronounce|chant|recite|address)\b/], ['sleep', /^(sleep|faint|swoon|rest)\b/],
  ['see', /^(see|look|behold|watch|observe|perceive|notice)\b/], ['hear', /^(hear|listen)\b/],
];
const HAND_KIND = { morior: 'die', pereo: 'die', intereo: 'die', vivo: 'live', spiro: 'breathe', eo: 'go', ambulo: 'go', curro: 'go', venio: 'go', fugio: 'go', loquor: 'speak', dico: 'speak', inquam: 'speak', aio: 'speak', clamo: 'speak', voco: 'speak', uoco: 'speak', video: 'see', uideo: 'see', audio: 'hear', dormio: 'sleep' };
const bare = (l) => String(l || '').normalize('NFKD').replace(/[²³⁴⁵⁶⁷⁸⁹]/g, '').toLowerCase().replace(/v/g, 'u').replace(/j/g, 'i');
export function verbKind(lex, lemma) {
  const h = HAND_KIND[bare(lemma)] || HAND_KIND[lemma]; if (h) return h;
  const g = (lex?.entries.get(lemma)?.gloss || '').toLowerCase().split(/[;,(]/)[0].trim();
  for (const [k, re] of KINDS) if (re.test(g)) return k;
  return null;
}
/** What a deed touched: keys for the thing (and, for a body part, the person). */
export function thingKeys(c) {
  if (!c || c.type === 'none') return [];
  const p = c.p || c.ownerP;
  if (c.type === 'person') return ['p:' + c.p.id];
  if (c.type === 'part') return ['p:' + c.p.id, ...c.nodes.map(n => 'p:' + c.p.id + '/' + n.path)];
  if (c.type === 'door' || c.type === 'doorpart') return ['d:' + c.door.id];
  if (c.type === 'tree' || c.type === 'treepart') return ['t:' + c.tree.id];
  if (c.type === 'silva') return c.trees.map(t => 't:' + t.id);
  if (c.type === 'tile') return c.tiles.map(q => 'x:' + q.x + ',' + q.y);
  if (c.type === 'piece') return ['g:' + c.group, ...(c.piece?.owner ? ['p:' + c.piece.owner + '/' + c.piece.path] : [])];
  if (c.type === 'fire') return ['fire'];
  return p ? ['p:' + p.id] : [c.type];
}

export function bindCondition(ctx, A) {
  const kind = verbKind(ctx.lex, A.verb);
  let cand = A.patient ? resolve(ctx, A.patient, A.baseAction) : null;
  if (cand && cand.type === 'none') return { why: cand.why };
  const agent = A.agent ? resolve(ctx, A.agent, A.baseAction) : null;
  if (agent && agent.type === 'none') return { why: agent.why };
  if (!cand && !agent && !A.verb) return { why: 'The si-clause names nothing that can happen.' };
  const desc = cand?.desc || agent?.desc || 'anyone';
  return { cand, agent, act: A.baseAction, verb: A.verb, kind, neg: !!A.neg, desc, keys: thingKeys(cand), agentId: agent?.p?.id || null };
}

/** The last time a deed with this verb touched the watched thing (or was done or spoken by the watched person). */
function deedValue(b, ctx) {
  const who = b.agentId || (b.cand?.type === 'person' ? b.cand.p.id : null);
  let t = 0;
  for (const d of ctx.deeds || []) {
    if (d.wardId && d.wardId === b.wardId) continue;
    const sameVerb = (d.verbs || []).some(v => bare(v) === bare(b.verb)) || (b.act && d.act === b.act);
    if (b.kind === 'speak' && who && d.by === who && !d.wardId) { t = Math.max(t, d.t); continue; }      // he spoke at all
    if (!sameVerb) continue;
    const touches = !b.keys.length || d.keys.some(k => b.keys.includes(k));
    const doneBy = !b.agentId || d.by === b.agentId;
    if ((touches && doneBy) || (who && d.by === who && !b.agentId && b.cand?.type === 'person')) t = Math.max(t, d.t);
  }
  return t;
}
/** States of the kinds of verb the world knows, for a person; null if this kind has none. */
function kindValue(b, ctx) {
  const pid = b.cand?.type === 'person' || b.cand?.type === 'part' ? b.cand.p.id : b.agentId;
  const p = pid && ctx.persons.find(q => q.id === pid);
  if (!p) return null;
  const st = status(p.body);
  switch (b.kind) {
    case 'die': return !!p.body.dead;
    case 'live': return !p.body.dead;
    case 'breathe': return !p.body.dead && st.breath;
    case 'bleed': return st.bleeding > 0;
    case 'flow': return b.cand?.type === 'part' || b.cand?.type === 'person' ? st.bleeding > 0 : null;   // a body's blood flows while it bleeds
    case 'go': return !p.body.dead && (Math.hypot(p.vx || 0, p.vy || 0) > 30 || !!p.glide);
    case 'sleep': return (p.stunT || 0) > 0;
  }
  return null;
}
export function conditionValue(b, ctx) {
  if (b.kind && b.cand?.type !== 'door' && !(b.kind === 'flow' && b.cand && !['part', 'person'].includes(b.cand.type))) { const v = kindValue(b, ctx); if (v !== null) return v; }
  const known = b.cand && b.act && SIMULATED.includes(b.act) ? stateValue(b, ctx) : null;
  if (known !== null && known !== false && known !== 0) return known;
  const d = b.verb ? deedValue(b, ctx) : 0;
  return known === false && !d ? false : (d || known || 0);
}
const SIMULATED = ['move', 'detach', 'break', 'kill', 'burn', 'open', 'close', 'throw', 'fall', 'raise'];

/** The present value of a simulated act: a boolean state, or the time an event last happened. */
function stateValue(b, ctx) {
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
  const t = typeof v === 'number' ? v > 0 && now - v < (b => b.act && SIMULATED.includes(b.act) && EVENT[b.act] ? RECENT : RECENT_DEED)(bound) : !!v;
  return bound.neg ? !t : t;
}
