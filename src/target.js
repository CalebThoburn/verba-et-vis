// Which thing in the world a noun phrase means.
// Every thing the words could name is a candidate. Candidates are ranked by how well they fit the
// words: what the noun names exactly, then what has it as a part, then what is made of it, plus
// descriptors ("ianuam clausam") and possession ("meum", a genitive). Ties go to whatever is CLOSEST
// TO THE CASTER. So a bare "caput" means your own head; the enemy's head needs "caput hostis".
import { TILE, W, M, MAT, LIQUID_OF } from './world.js';
import { partsNamed, regionOf, walk } from './body.js';
import { bodiesOf, joined } from './links.js';

export const PXM_T = TILE / 0.6;
const center = (p) => ({ x: p.x + p.w / 2, y: p.y + p.h / 2 });
const distM = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / PXM_T;
const tileC = ({ x, y }) => ({ x: (x + .5) * TILE, y: (y + .5) * TILE });
export const doorCenter = (d) => d.attached ? { x: d.x * TILE + TILE / 2, y: d.y * TILE + TILE * 1.5 } : { x: d.px + TILE / 2, y: d.py + TILE * 1.5 };
const TREE_PARTS = ['radix', 'truncus', 'ramus', 'frons'];
const WOOD_SUBS = ['cortex', 'alburnum', 'caro', 'os', 'medulla', 'vena', 'sanguis'];   // Plin. 16.38.181-182
const EXACT = 10, PIECE = 8, SUB = 7, COMPONENT = 6, MATERIAL = 3;

export function refOf(ctx, lemma) { return ctx.lex.entries.get(lemma)?.ref || null; }
export function personPos(ctx, p) {
  if (p.body.dead && ctx.debris) { const c = ctx.debris.list.find(x => x.corpse && x.owner === p.id); if (c) return ctx.debris.center(c); }
  return center(p);
}
const label = (ctx, p) => p === ctx.caster ? 'your' : `${p.name}'s`;
const treeCenter = (world, t) => { const tr = world.treeTiles(t, 'truncus'); return tileC(tr[Math.floor(tr.length / 2)] || { x: t.x, y: t.base - 1 }); };

/** The candidate the words mean, or { type: 'none', why }. */
export function resolve(ctx, np, act, opts = {}) {
  if (!np) return { type: 'none', why: act === 'create' ? 'Let *what* be? Name it.' : 'The spell names nothing to act on.' };
  const best = rank(ctx, np, act, opts);
  return best[0] || { type: 'none', why: whyNone(ctx, np) };
}
function whyNone(ctx, np) {
  if (!np.pos || np.pos === 'dem') return 'There is nothing there.';
  if (np.name || np.pos === 'name') return `no one called ${np.name || np.lemma} is in this world.`;
  const ref = refOf(ctx, np.lemma);
  if (!ref) {
    const e = ctx.lex.entries.get(np.lemma), b = ctx.lex.brief?.(np.lemma), g = b ? ` (${b})` : '';
    if (e?.absent === 'abstract') return `"${np.lemma}"${g} is not a body: the magic acts only on things.`;
    if (e?.absent === 'thing') return `"${np.lemma}"${g}: there is none in this world for the magic to find.`;
    return `"${np.lemma}" names nothing the magic can find.`;
  }
  if (np.poss) return `There is no ${np.lemma} of that ${np.poss.lemma || np.poss.name}.`;
  return `There is no ${np.lemma} in this world.`;
}

export function rank(ctx, np, act, opts = {}) {
  const C = candidates(ctx, np, act);
  // possession: a genitive owner restricts the field to its own parts
  let owner = null;
  if (np.poss) {
    owner = resolve(ctx, np.poss, act, opts);
    if (owner.type === 'none') return [];
  }
  const out = [];
  for (const c of C) {
    // what the noun names must be such by its definition, and by its kinds' ("rēx: vir quī cīvitātem regit")
    if (np.lemma && !np.name && np.pos !== 'dem' && !kindOf(ctx, c, bareL(np.lemma), opts.depth || 0)) continue;
    // the genitive (possLevel): held, holding, in or within it, or come from it; else its place in the definition
    if (owner) { const lv = possLevel(ctx, c, owner, bareL(np.lemma), opts.depth || 0); if (!lv) continue; c.possLvl = lv; }
    if (opts.exclude && opts.exclude(c)) continue;
    let s = c.tier;
    for (const st of np.desc || []) { const m = stateMatch(c, st, ctx); if (m === true) s += 2; if (m === false) s -= 2; }
    if (np.mods?.includes('mine')) s += c.ownerP === ctx.caster ? 3 : -3;
    if (np.mods?.includes('alien') || np.mods?.includes('yours')) s += c.ownerP && c.ownerP !== ctx.caster ? 3 : -3;
    // to move or wield a thing, the one that can move is meant before the one that is one with the land
    if ((MOTION.includes(act) || act === 'use') && ctx.world && !['person', 'part'].includes(c.type) && joined(ctx, c).land) s -= 2;
    c.score = s;
    c.dist = distM(center(ctx.caster), c.pos);
    // no thing is out of the magic's reach: what is far only costs more to reach (magic.js finish: range)
    out.push(c);
  }
  // the rest of the sentence chooses too, before nearness does. What it says of where the thing is now must be
  // true of it ("lignum ex aquā movētur", "lignum in aquā": the wood in the water); what it says of where it is to
  // end up should not be true already ("in aquam", "sursum": the wood not yet in the water, the one lying low)
  const it = opts.depth ? null : ctx.intent;     // a search inside a definition (kindOf, possLevel) is not shaped by the sentence
  if (it && out.length > 1 && (np === it.patient || (np === it.agent && !it.patient))) {
    // with a verb of motion, a place in the accusative is where the thing goes; with any other verb, where it is
    // ("frange lapidem prope arborem": the stone by the tree)
    const moving = MOTION.includes(act);
    const now = [it.source, it.at, it.with, it.without, !moving && it.goal].filter(Boolean), then = moving && it.goal ? [it.goal] : [];
    for (const c of out) {
      for (const x of now) c.score += placeFit(ctx, c, x);
      for (const x of then) if (placeFit(ctx, c, x) >= 3) c.score -= 1;
    }
    const ys = out.map(c => c.pos.y), ds = out.map(c => c.dist);
    const adv = { up: (c) => c.pos.y >= Math.max(...ys) - 1, down: (c) => c.pos.y <= Math.min(...ys) + 1, far: (c) => c.dist <= Math.min(...ds) + 1e-6, near: (c) => c.dist >= Math.max(...ds) - 1e-6 };
    for (const a of it.adverbs || []) if (adv[a]) for (const c of out) if (adv[a](c)) c.score += 1;
  }
  if (owner && out.length) { const best = Math.min(...out.map(c => c.possLvl)); for (let i = out.length - 1; i >= 0; i--) if (out[i].possLvl !== best) out.splice(i, 1); }
  // comparisons said of it: "maior quam canis", "tam calidus quam ignis", "maximus" (cmpScore)
  for (const k of np.cmps || []) { const sc = cmpScores(ctx, out, k, opts.depth || 0); out.forEach((c, i) => { c.score += sc[i]; }); }
  // descriptions that compare the candidates: the biggest, the smallest, the farthest, the nearest, the highest
  const rel = { 'size+': (c) => massOf(c), 'size-': (c) => -massOf(c), far: (c) => c.dist, near: (c) => -c.dist, raise: (c) => -c.pos.y, fall: (c) => c.pos.y };
  for (const st of np.desc || []) {
    const f = rel[st]; if (!f || out.length < 2) continue;
    if (st === 'fall' && out.some(c => c.type === 'person')) continue;          // a lying person is told by his state
    const best = Math.max(...out.map(f));
    for (const c of out) if (f(c) >= best - 1e-6) c.score += 2;
  }
  // ties: the subject is the one nearest the speaker; every other noun the one nearest the subject
  // ("Bromus lapidem moveat": the stone nearest Bromus). A command's subject is the one who speaks it.
  // And as Latin says it: an object that is its own subject is said with sē, mē or tē, so a noun object is
  // someone else wherever there is someone else ("percute virum": not yourself; "percute mē": yourself).
  const imp = it?.mood === 'imp', sub = it ? it.agent || (!imp ? it.patient : null) : null;
  let subC = null;
  if (it && np !== sub && !opts.asSubject) {
    if (sub) { if (!ctx._subjAt || ctx._subjAt.np !== sub) ctx._subjAt = { np: sub, c: resolve(ctx, sub, 'use', { asSubject: true }) }; subC = ctx._subjAt.c?.type !== 'none' ? ctx._subjAt.c : null; }
    else if (imp) subC = asSelf(ctx);
  }
  const from = subC?.pos || center(ctx.caster);
  if (subC && !np.self && !np.you && np.lemma !== 'sui') for (const c of out) if (same(c, subC) || (c.p && c.p === subC.p && ['person', 'part'].includes(subC.type) && c.type === 'person')) c.score -= 0.5;
  for (const c of out) c.tie = distM(from, c.pos);
  out.sort((a, b) => b.score - a.score || a.tie - b.tie);
  return out;
}
/** What a person sees: what is on their screen. The speaker's own view is the screen itself; anyone else's, a
 *  screen's breadth around them ("omnēs lapidēs": every stone in sight; "si hostem videam": on my screen). */
export function viewOf(ctx, p) {
  if (p === ctx.caster && ctx.view) return ctx.view;
  const sz = ctx.viewSize || { w: 720, h: 400 }, c = center(p);
  return { x0: c.x - sz.w / 2, y0: c.y - sz.h / 2, w: sz.w, h: sz.h };
}
export function inView(ctx, p, pos) { const v = viewOf(ctx, p); return !!pos && pos.x >= v.x0 && pos.x <= v.x0 + v.w && pos.y >= v.y0 && pos.y <= v.y0 + v.h; }
export const MOTION = ['move', 'push', 'pull', 'raise', 'fall', 'throw', 'detach', 'flow', 'create', 'walk', 'jump'];
/** How well the candidate stands where a phrase puts it: 3 if it does, 1 if near enough to be meant, -1 if not.
 *  in/ex: inside it (a part of a body, a thing lodged in it, buried, under water); ad, prope: beside it;
 *  super/suprā, sub/īnfrā: above, below; ante, post, trāns: on the speaker's side of it, or the far side;
 *  inter: between two; cum: with it; sine: away from it. */
/** The range of a thing: within it, a thing is AT it ("ad": moving to it is done when inside); outside it, a
 *  thing is AWAY from it ("ab": moving away is done only when outside). Metres from the edge of the thing. */
export const NEAR_M = 1.5;
/** How far (m) a point is from the edge of a thing: 0 inside it. */
export function gapM(ctx, pt, h) {
  const E = extentOf(ctx, h), dx = Math.max(E.x0 - pt.x, 0, pt.x - E.x1), dy = Math.max(E.y0 - pt.y, 0, pt.y - E.y1);
  return Math.hypot(dx, dy) / PXM_T;
}
export function placeFit(ctx, c, x) {
  const rel = x.rel || 'in';
  if (rel === 'without') return placeFit(ctx, c, { ...x, rel: 'with' }) >= 1 ? -1 : 3;
  if (['in', 'out', 'at', 'with', 'down'].includes(rel) && x.self) return c.ownerP === ctx.caster && c.type !== 'piece' || inside(ctx, c)?.p === ctx.caster ? 3 : distM(center(ctx.caster), c.pos) < 1.5 ? 1 : -1;
  const ref = x.self ? null : refOf(ctx, x.lemma);
  if (ref?.startsWith('tile:') && ['in', 'out'].includes(rel) && !c.tiles?.length && !ctx.world?.mats[ref.slice(5)]?.fluid) {
    // in solid ground only when buried in it: what lies on the earth is not in it
    const k = inside(ctx, c), mat = ref.slice(5);
    return k?.type === 'tile' && (k.mat === mat || (mat === 'terra' && k.mat === 'herba')) ? 3 : -1;
  }
  if (ref?.startsWith('tile:') && ['in', 'out', 'at', 'under', 'with', 'down'].includes(rel)) return locatedIn(ctx, c, x) ? 3 : -1;
  const hosts = x.self ? [asSelf(ctx)] : candidates(ctx, x, 'use').filter(h => !same(h, c));
  if (!hosts.length) return -1;
  if (rel === 'between') {
    const pair = x.and ? [hosts[0], (x.and.self ? [asSelf(ctx)] : candidates(ctx, x.and, 'use'))[0]].filter(Boolean) : hosts.sort((p, q) => distM(p.pos, c.pos) - distM(q.pos, c.pos)).slice(0, 2);
    if (pair.length < 2) return -1;
    const [a, b] = pair;
    return (c.pos.x - a.pos.x) * (c.pos.x - b.pos.x) < 0 && Math.abs(c.pos.y - (a.pos.y + b.pos.y) / 2) < 2 * PXM_T ? 3 : -1;
  }
  const casterX = center(ctx.caster).x;
  let best = -1;
  for (const h of hosts) {
    const E = extentOf(ctx, h), d = distM(h.pos, c.pos), over = c.pos.x > E.x0 - 8 && c.pos.x < E.x1 + 8, side = Math.sign(c.pos.x - h.pos.x), near = Math.abs(c.pos.x - h.pos.x) / PXM_T < 4 && c.pos.y > E.y0 - 2 * PXM_T && c.pos.y < E.y1 + 1 * PXM_T;
    let f = -1;
    switch (rel) {
      case 'in': case 'out': f = holds(ctx, h, c) ? 3 : d < 1.2 ? 1 : -1; break;
      case 'at': case 'around': case 'with': f = holds(ctx, h, c) || gapM(ctx, c.pos, h) <= NEAR_M ? 3 : gapM(ctx, c.pos, h) <= 2 * NEAR_M ? 1 : -1; break;
      // "ab": what is moved away from a thing starts within its range (or is part of it); what is out of range is away already
      case 'away': f = holds(ctx, h, c) || (c.p && h.p === c.p) || gapM(ctx, c.pos, h) <= NEAR_M ? 3 : -1; break;
      case 'down': f = holds(ctx, h, c) || (over && c.pos.y < E.y0 + 8) ? 3 : d < 1.5 ? 1 : -1; break;
      case 'over': f = over && c.pos.y < E.y0 ? 3 : -1; break;
      case 'under': f = over && c.pos.y > E.y1 ? 3 : -1; break;
      case 'front': f = side === Math.sign(casterX - h.pos.x) && near ? 3 : -1; break;
      case 'behind': case 'across': f = side === -Math.sign(casterX - h.pos.x) && near ? 3 : -1; break;
      case 'right': f = side > 0 && near ? 3 : -1; break;
      default: f = d < 1.5 ? 1 : -1;
    }
    best = Math.max(best, f);
  }
  return best;
}
const asSelf = (ctx) => ({ type: 'person', p: ctx.caster, pos: center(ctx.caster), desc: 'you' });

/** Where a statement with "sum" says the thing is: its place phrases ("in aquā", "sub arbore", "prope mē", "ā mē",
 *  "cum Simulācrō") and its adverbs of place ("procul", "prope", "sursum", "deorsum"). Adverbs of manner
 *  ("celeriter") say how a thing is made so, not where it is: they are not here. */
const PLACE_ADV = ['far', 'near', 'up', 'down'];
export function wherePhrases(it) {
  const w = [];
  for (const x of [it.at, it.goal, it.with]) if (x) w.push({ np: x, rel: x.rel === 'with' ? 'at' : x.rel || 'at' });
  if (it.source) w.push({ np: it.source, rel: it.source.rel === 'out' ? 'not-in' : 'away' });
  for (const a of it.adverbs || []) if (PLACE_ADV.includes(a)) w.push({ adv: a });
  return w;
}
/** Is it there? Measured by the same range as motion (NEAR_M): "ad / prope" within it, "ab / procul" outside it. */
export function isWhere(ctx, c, w) {
  if (w.adv) {
    const me = ctx.caster, g = gapM(ctx, c.pos, asSelf(ctx));
    if (w.adv === 'near') return g <= NEAR_M;
    if (w.adv === 'far') return g > NEAR_M;
    if (w.adv === 'up') return c.pos.y < me.y;                // above the speaker's head
    if (w.adv === 'down') return c.pos.y > me.y + me.h;       // below the speaker's feet
    return true;
  }
  if (w.rel === 'away') return placeFit(ctx, c, { ...w.np, rel: 'at' }) < 3;
  if (w.rel === 'not-in') return placeFit(ctx, c, { ...w.np, rel: 'in' }) < 3;
  return placeFit(ctx, c, { ...w.np, rel: w.rel }) >= 3;
}
const same = (a, b) => a === b || (a.type === b.type && ((a.p && a.p === b.p && a.type === 'person') || (a.group && a.group === b.group) || (a.door && a.door === b.door && a.type === 'door') || (a.tree && a.tree === b.tree && a.type === 'tree')));
/** What holds a thing now, if anything: the body it is part of or lodged in, the ground it is buried in, the
 *  door or tree it is driven into. Where it came from is another matter (ownedBy: the genitive). */
export function inside(ctx, c) {
  if (c.type === 'part') return { type: 'person', p: c.p, pos: personPos(ctx, c.p), desc: c.p === ctx.caster ? 'your body' : `${c.p.name}'s body` };
  const into = c.type === 'piece' && c.piece?.inside;
  if (!into) return null;
  if (into.kind === 'person') { const p = ctx.persons.find(q => q.id === into.id); return p ? { type: 'person', p, region: into.region, on: !!into.on, pos: personPos(ctx, p), desc: p === ctx.caster ? 'you' : p.name } : null; }
  if (into.kind === 'tile') { const m = MAT[ctx.world.get(into.x, into.y)]; return { type: 'tile', mat: m, tiles: [{ x: into.x, y: into.y }], pos: tileC(into), desc: `the ${m}` }; }
  if (into.kind === 'door') { const d = ctx.world.doors.find(q => q.id === into.id); return d ? { type: 'door', door: d, on: !!into.on, pos: doorCenter(d), desc: 'the door' } : null; }
  if (into.kind === 'tree') { const t = ctx.world.trees.find(q => q.id === into.id); return t ? { type: 'tree', tree: t, pos: tileC(into), desc: 'the tree' } : null; }
  return null;
}
/** Does h hold c inside it? */
function holds(ctx, h, c) {
  const k = inside(ctx, c);
  if (!k) return h.type === 'treepart' && c.type === 'treepart' && h.tree === c.tree;
  if (k.type === 'person') return (h.type === 'person' || h.type === 'part') && h.p === k.p;
  if (k.type === 'tile') return h.type === 'tile' && h.tiles?.some(q => q.x === k.tiles[0].x && q.y === k.tiles[0].y) || (h.type === 'tile' && h.mat === k.mat && distM(h.pos, k.pos) < 1);
  if (k.type === 'door') return h.type === 'door' && h.door === k.door;
  if (k.type === 'tree') return (h.type === 'tree' || h.type === 'treepart') && h.tree === k.tree;
  return false;
}
/** The box a thing fills, in pixels. */
export function extentOf(ctx, c) {
  const box = (pts) => { let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const q of pts) { if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x; if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y; } return { x0, x1, y0, y1 }; };
  if (c.tiles?.length) return box(c.tiles.flatMap(q => [{ x: q.x * TILE, y: q.y * TILE }, { x: (q.x + 1) * TILE, y: (q.y + 1) * TILE }]));
  if (c.type === 'tree') { const ts = ['radix', 'truncus', 'ramus', 'frons'].flatMap(pt => ctx.world.treeTiles(c.tree, pt)); if (ts.length) return box(ts.flatMap(q => [{ x: q.x * TILE, y: q.y * TILE }, { x: (q.x + 1) * TILE, y: (q.y + 1) * TILE }])); }
  if (c.type === 'person' || c.type === 'part') { const p = c.p; if (!p.body?.dead || !ctx.debris) return { x0: p.x, x1: p.x + p.w, y0: p.y, y1: p.y + p.h }; }
  if (c.type === 'piece' && c.piece?.pts && !c.piece.inside) return box(ctx.debris.list.filter(q => q.group === c.group).flatMap(q => q.pts));
  if (c.type === 'door') return { x0: c.pos.x - 4, x1: c.pos.x + 4, y0: c.pos.y - 24, y1: c.pos.y + 24 };
  return { x0: c.pos.x - 6, x1: c.pos.x + 6, y0: c.pos.y - 6, y1: c.pos.y + 6 };
}
/** Is the candidate in, or at, what a phrase names? In a material when a tile of it touches the thing ("in aquā");
 *  in anything else when it is a part of it or lies within a body's length of it ("ex hoste", "dē arbore"). */
export function locatedIn(ctx, c, x) {
  const { world } = ctx;
  if (x.self) return c.ownerP === ctx.caster || distM(center(ctx.caster), c.pos) < 1.2;
  const k = inside(ctx, c);
  const ref = refOf(ctx, x.lemma);
  if (ref?.startsWith('tile:') && k?.type === 'tile') { const mat = ref.slice(5); return k.mat === mat || (mat === 'terra' && k.mat === 'herba'); }
  if (ref?.startsWith('tile:') && world) {
    const mat = ref.slice(5), want = mat === 'terra' ? [M.terra, M.herba] : [M[mat]];
    const spots = (c.tiles?.length ? c.tiles : [{ x: Math.floor(c.pos.x / TILE), y: Math.floor(c.pos.y / TILE) }]).slice(0, 5000);
    const own = new Set((c.tiles || []).map(u => u.x + ',' + u.y));
    for (const t of spots) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (own.has((t.x + dx) + ',' + (t.y + dy))) continue;     // the thing itself is not where it is
      if (want.includes(world.get(t.x + dx, t.y + dy))) return true;
    }
    return false;
  }
  const hosts = candidates(ctx, x, 'use').filter(h => h !== c);
  return hosts.some(h => holds(ctx, h, c) || distM(h.pos, c.pos) < 1.2);
}
/** Roughly how much there is of a candidate, in kg: enough to tell the big from the small. */
function massOf(c) {
  if (c.mass) return c.mass;
  if (c.tiles) return c.tiles.length * 500;
  if (c.type === 'person') return c.p?.kg || (c.p?.isAnimal ? 25 : 70);     // a body weighs what it is made to weigh
  if (c.type === 'part') return c.nodes.reduce((s, n) => s + (n.mass || 1), 0);
  if (c.type === 'tree') return 2000;
  if (c.type === 'silva') return 2000 * c.trees.length;
  if (c.type === 'door') return 30;
  if (c.type === 'stone') return 2;
  return 1;
}
/** What a candidate is made of, as the lexicon names materials. */
function matOf(c) {
  if (c.type === 'tile' || c.type === 'piece') return c.mat;
  if (c.type === 'stone') return 'saxum';
  if (['door', 'doorpart', 'tree', 'treepart', 'silva'].includes(c.type)) return 'lignum';
  if (c.type === 'person' || c.type === 'part') return 'caro';
  return null;
}
const COLOR = { terra: 'brown', herba: 'green', frons: 'green', harena: 'yellow', saxum: 'white', lignum: 'brown', arbor: 'brown', radix: 'brown', ramus: 'brown', aqua: 'blue', ferrum: 'black', argentum: 'white', aurum: 'yellow', caro: 'red' };
let VNEXT = {};
let COLOR_D = null, STATUS_D = null, CLAUSES_D = {}, MEASURE_D = {}, WORLD_D = new Set();
/** The definitions' own colours and states (definitiones.json: color, status). */
/** A stuff's state of matter by its definition (liquid, gas, solid), or null. */
export function statusOf(l) { return STATUS_D?.[l] || null; }
export function useDefinitions(D) { VNEXT = D?.verbNext || {}; CLAUSES_D = D?.clauses || {}; MEASURE_D = D?.measure || {}; WORLD_D = new Set(D?.world || []); COLOR_D = D?.color || null; STATUS_D = D?.status || null; }
function colorOf(c) {
  // a thing given a colour by the magic has that colour
  const painted = c.type === 'person' || c.type === 'part' ? c.p.tint?.name : c.type === 'piece' ? c.piece?.tint?.name : c.type === 'door' || c.type === 'doorpart' ? c.door.tint?.name : c.type === 'pool' ? null : null;
  if (painted) return [painted];
  // a stuff's colour is the colour word of its definition (sanguis: "… ruber")
  if (c.type === 'pool') return COLOR_D?.[c.mat] ? [COLOR_D[c.mat]] : COLOR[c.mat] ? [COLOR[c.mat]] : null;
  if (c.type === 'fire') return ['red', 'yellow'];
  if (c.type === 'light') return ['white', 'yellow'];
  if (c.type === 'part') { const k = [...new Set(c.nodes.map(n => COLOR_D?.[n.n]).filter(Boolean))]; return k.length ? k : null; }
  if (c.type === 'tile' && c.mat === 'gemma') return ['red', 'green', 'blue', 'white'];
  const m = matOf(c); return m && COLOR[m] ? [COLOR[m]] : null;
}
const broken = (body) => { let b = false; walk(body.root, x => { if (x.broken && !['tunica', 'capillus'].includes(x.n)) b = true; }); return b; };

/** The genitive: a thing is X's if it is part of X, or came from X (a heart torn out is still Simulacrum's heart,
 *  a plank of a broken door the door's, a log of a felled tree the tree's). */
function ownedBy(c, o) {
  const from = c.type === 'piece' ? String(c.group || '') : '';
  if (from && o.type === 'door' && from.startsWith(o.door.id + ':')) return true;
  if (from && (o.type === 'tree' || o.type === 'treepart') && from.startsWith(o.tree.id + ':')) return true;
  if (o.type === 'person') return c.ownerP === o.p;
  if (o.type === 'part') return c.ownerP === o.p && (!c.nodes || c.nodes.every(n => o.nodes.some(on => n.path.startsWith(on.path + '/') || regionOf(o.p.body, on) === regionOf(o.p.body, n))));
  if (o.type === 'door') return c.door === o.door;
  if (o.type === 'tree') return c.tree === o.tree;
  if (o.type === 'treepart') return c.tree === o.tree && (!c.part || c.part === o.part);
  if (o.type === 'silva') return o.trees.includes(c.tree);
  return false;
}
/** On the speaker's right or left (dexter, sinister: their rules, D.place): of a pair of a body's parts the copy the
 *  world marks so; of anything else, which side of the speaker it lies, as the world is seen. */
function sideMatch(c, st, ctx) {
  if (c.type === 'part' && c.nodes?.some(n => n.pair)) return c.nodes.some(n => n.pair === st);
  if (!ctx?.caster || !c.pos) return null;
  const dx = c.pos.x - center(ctx.caster).x;
  return Math.abs(dx) < 2 ? false : (st === 'right' ? dx > 0 : dx < 0);
}
export function stateMatch(c, st, ctx = null) {
  if (st === 'right' || st === 'left') return sideMatch(c, st, ctx);
  if (c.type === 'door') {
    if (st === 'close') return !c.door.open; if (st === 'open') return c.door.open;
    if (st === 'burn') return c.door.fire > 0; if (st === 'detach') return !c.door.attached;
  }
  if (c.type === 'person') { if (st === 'kill') return c.p.body.dead; if (st === 'burn') return partsNamed(c.p.body, 'tunica').some(n => n.burning); }
  if (c.type === 'tree') { if (st === 'kill') return !!c.tree.dead; if (st === 'burn') return c.burning; }
  if (st.startsWith('mat:')) { const m = matOf(c); return m ? m === st.slice(4) || (st === 'mat:lignum' && m === 'arbor') : null; }
  if (st.startsWith('color:')) { const k = colorOf(c); return k ? k.includes(st.slice(6)) : null; }
  if (c.type === 'person' || c.type === 'part') {
    const p = c.p, b = p.body;
    if (st === 'heal') return !b.dead && !broken(b);
    if (st === 'break') return broken(b);
    if (st === 'fall') return b.dead || (p.stunT || 0) > 0;
    if (st === 'move') return Math.hypot(p.vx || 0, p.vy || 0) > 30;
    if (st === 'stop') return Math.hypot(p.vx || 0, p.vy || 0) < 10;
    if (st === 'flow') return c.type === 'part' ? c.nodes.some(n => ['liquid', 'gas'].includes(STATUS_D?.[n.n])) : null;
    if (st === 'heat') return partsNamed(b, 'tunica').some(n => n.burning);
    if (st === 'detach') return c.type === 'part' ? c.nodes.some(n => n.detached) : null;
    if (st === 'join') return c.type === 'part' ? !c.nodes.some(n => n.detached) : null;
  }
  if (c.type === 'tree' && st === 'heal') return !c.tree.dead;
  if (c.type === 'door') { if (st === 'join') return c.door.attached; if (st === 'heal' || st === 'repair') return !c.door.broken; }
  if (c.type === 'fire' || c.type === 'light') { if (st === 'light' || st === 'burn' || st === 'heat') return true; if (st === 'darken' || st === 'cool' || st === 'freeze') return false; }
  if (c.type === 'tile' && (c.liquid || STATUS_D?.[c.mat] === 'liquid')) { if (st === 'flow') return true; if (st === 'freeze') return false; }
  if (c.type === 'piece') { if (st === 'detach') return true; if (st === 'join') return false; if (st === 'move') return Math.hypot(c.piece.vx || 0, c.piece.vy || 0) > 30; if (st === 'stop') return Math.hypot(c.piece.vx || 0, c.piece.vy || 0) < 10; }
  return null;
}

// ------------------------------------------------------------ every thing the noun could name
const norm0 = (l) => String(l || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/v/g, 'u');
function candidates(ctx, np, act) {
  const { world, caster } = ctx;
  const all = [];
  const add = (c) => all.push(c);
  const persons = ctx.persons;
  const asPerson = (p, tier) => ({ type: 'person', p, ownerP: p, tier: tier + (p.body.dead ? -1 : 0), desc: p === caster ? 'yourself' : (p.isAnimal ? 'the ' : '') + p.name + (p.body.dead ? ' (dead)' : ''), pos: personPos(ctx, p) });

  if (np.self || np.lemma === 'ego') return [asPerson(caster, EXACT)];
  if (np.you) { persons.filter(p => p !== caster).forEach(p => add(asPerson(p, EXACT))); return all; }
  if (np.name) { const p = persons.find(q => q.name.toLowerCase() === np.name.toLowerCase()); return p ? [asPerson(p, EXACT)] : []; }
  if (np.pos === 'dem') return underCursor(ctx);

  const ref = np._ref || refOf(ctx, np.lemma);
  if (!ref) {
    // a noun whose definition makes it a genus finds every kind of thing under it: "pars" any part, "corpus" any body,
    // "metallum" iron, gold and silver, "res" anything at all (data/definitiones.json)
    const ks = ctx.lex.entries.get(np.lemma)?.kinds;
    if (!ks) return [];
    const name = (k) => ({ person: 'homo', enemy: 'hostis', dummy: 'simulacrum', door: 'ianua', stone: 'lapis', fire: 'ignis', light: 'lux', air: 'aer', energy: 'uis' })[k] || k.split(':')[1] || k;
    for (const k of ks) for (const c of candidates(ctx, { ...np, _ref: k, lemma: name(k) }, act)) all.push(c);
    return all;
  }
  const lemma = np.lemma;

  // people
  // a man is not a dog: "homo", "hostis", "simulācrum" find people; "canis" finds the dogs
  const men = persons.filter(p => !p.isAnimal);
  if (ref === 'person') men.forEach(p => add(asPerson(p, EXACT)));
  if (ref === 'enemy') men.filter(p => p !== caster).forEach(p => add(asPerson(p, EXACT)));
  if (ref === 'dummy') men.filter(p => p.isDummy).forEach(p => add(asPerson(p, EXACT)));
  if (ref.startsWith('animal:')) persons.filter(p => p.isAnimal === ref.slice(7)).forEach(p => add(asPerson(p, EXACT)));

  // doors and their parts, standing or in pieces
  if (ref === 'door') world.doors.filter(d => !d.broken).forEach(d => add({ type: 'door', door: d, tier: EXACT, desc: 'the door', pos: doorCenter(d) }));
  if (ref === 'part:cardo' || ref === 'part:claustrum') {
    const part = ref.slice(5);
    world.doors.filter(d => !d.broken && (part === 'claustrum' || d.hinges > 0)).forEach(d => add({ type: 'doorpart', door: d, part, num: np.num, tier: EXACT, desc: `the ${part === 'cardo' ? 'hinge' + (np.num === 'pl' ? 's' : '') : 'bolt'} of the door`, pos: doorCenter(d) }));
  }

  // a liquid lying out in the world: each pool of it is one body of that stuff ("sanguis": the blood on the ground)
  if (ctx.liquids) for (const pl of ctx.liquids.pools) if (pl.mat === norm0(np.lemma)) add({ type: 'pool', pool: pl, mat: pl.mat, l: pl.l, tier: EXACT, desc: `the pool of ${pl.mat} (${pl.l.toFixed(2)} L)`, pos: { x: pl.x, y: pl.y - 2 } });
  // anatomy: every body that has an unbroken part of that name (Plin. 11.37ff)
  if (ref.startsWith('part:') || ref.startsWith('material:linum')) {
    const part = ref === 'material:linum' || ref === 'part:vestis' ? 'tunica' : ref.slice(5);
    for (const p of persons) {
      let nodes = partsNamed(p.body, part).filter(n => !regionOf(p.body, n)?.detached);
      // a broken part is still there, and still named: "cor meum" is your heart, broken or not
      if (!nodes.length) { nodes = []; walk(p.body.root, x => { if ((x.n === part || x.aka.includes(part)) && x.broken && !x.detached && !regionOf(p.body, x)?.detached) nodes.push(x); }); }
      if (!nodes.length) continue;
      // one of a pair named by its side (dexter, sinister: D.place) is that copy; else the first
      const side = (np.desc || []).find(st => st === 'right' || st === 'left');
      if (side && nodes.some(n => n.pair)) nodes = nodes.filter(n => n.pair === side);
      if (!nodes.length) continue;
      if (np.num !== 'pl') nodes = [nodes[0]];
      add({ type: 'part', p, ownerP: p, nodes, tier: EXACT + (p.body.dead ? -1 : 0), desc: `${label(ctx, p)} ${lemma}${np.num === 'pl' && nodes.length > 1 ? ` (${nodes.length})` : ''}`, pos: personPos(ctx, p) });
    }
    // trees have the same anatomy (Plin. 16.38.181): parts of trees, and the tissues inside them
    const tp = TREE_PARTS.includes(part) ? part : null, sub = WOOD_SUBS.includes(part) ? part : null;
    for (const t of world.trees) {
      if (tp) {
        const tiles = world.treeTiles(t, tp);
        if (tiles.length) add({ type: 'treepart', tree: t, part: tp, tiles, tier: EXACT, desc: `the ${lemma} of a tree`, pos: tileC(tiles[0]) });
      } else if (sub && world.treeAlive(t)) {
        const tiles = world.treeTiles(t, 'truncus');
        add({ type: 'treepart', tree: t, part: 'truncus', sub, tiles, tier: SUB, desc: `the ${lemma} of a tree`, pos: tileC(tiles[0]) });
      }
    }
  }

  // whole things built of groups
  if (ref === 'thing:arbor') world.trees.filter(t => world.treeAlive(t)).forEach(t => add({ type: 'tree', tree: t, tier: EXACT, burning: world.trees && TREE_PARTS.some(pt => world.treeTiles(t, pt).some(({ x, y }) => world.fire[y * W + x] > 0)), desc: t.dead ? 'a dead tree' : 'a tree', pos: treeCenter(world, t) }));
  if (ref === 'group:silva') world.silvae().forEach(g => add({ type: 'silva', trees: g, tier: EXACT, desc: `a wood of ${g.length} trees`, pos: treeCenter(world, g[Math.floor(g.length / 2)]) }));

  // tiles of a material, and what is made of it
  if (ref.startsWith('tile:')) {
    // a stuff names the whole body of it, not one bit: all the earth that touches, the whole pool, the whole wall
    const mat = ref.slice(5), c = center(caster);
    for (const b of bodiesOf(world, M[mat])) {
      let near = b.tiles[0], nd = Infinity;
      for (const q of b.tiles) { const d = (tileC(q).x - c.x) ** 2 + (tileC(q).y - c.y) ** 2; if (d < nd) { nd = d; near = q; } }
      add({ type: 'tile', mat, tiles: b.tiles, mass: b.kg, tier: EXACT, desc: `the ${lemma}${b.tiles.length > 1 ? ` (${b.tiles.length} tiles)` : ''}`, pos: tileC(near) });
    }
    if (mat === 'lignum') world.trees.filter(t => world.treeAlive(t)).forEach(t => { const tl = world.treeTiles(t, 'truncus'); add({ type: 'treepart', tree: t, part: 'truncus', tiles: tl, tier: MATERIAL, desc: 'the wood of a tree trunk', pos: tileC(tl[0]) }); });
  }
  // a body of a stuff lying as a liquid (water, blood, molten iron …): the whole body is the thing
  { const mat = ref.startsWith('tile:') ? ref.slice(5) : norm0(np.lemma), id = LIQUID_OF[mat], c = center(caster);
    if (id != null && (id !== M[mat] || !ref.startsWith('tile:'))) for (const b of bodiesOf(world, id)) {
      let near = b.tiles[0], nd = Infinity;
      for (const q of b.tiles) { const d = (tileC(q).x - c.x) ** 2 + (tileC(q).y - c.y) ** 2; if (d < nd) { nd = d; near = q; } }
      add({ type: 'tile', mat, liquid: true, tiles: b.tiles, mass: b.kg, tier: EXACT, desc: `the ${lemma}${id !== M[mat] ? ' (a liquid)' : ''}${b.tiles.length > 1 ? ` (${b.tiles.length} tiles)` : ''}`, pos: tileC(near) });
    }
  }

  // stones: one in your pouch, or one lying loose
  if (ref === 'stone') {
    if ((caster.inv?.lapis || 0) > 0) add({ type: 'stone', from: 'pouch', tier: EXACT, desc: 'the stone in your pouch', pos: { x: center(caster).x, y: caster.y + 10 } });
    // a stone is a stone: one lying loose (below) or in the pouch. Rock is not a stone until something parts one from it
  }

  // wreckage: loose pieces are still the things they were
  if (ctx.debris) {
    const want = ref.startsWith('part:') ? ref.slice(5) : ref.startsWith('tile:') ? ref.slice(5) : ref === 'stone' ? 'lapis' : ref === 'door' ? null : lemma;
    const seen = new Set();
    for (const pc of ctx.debris.list) {
      if (seen.has(pc.group) || pc.corpse) continue;
      const names = [pc.name, ...pc.segs.flatMap(s => s.names || [])];
      if (!want || !names.includes(want)) continue;
      seen.add(pc.group);
      const exact = names[0] === want || pc.name === want;
      add({ type: 'piece', group: pc.group, piece: pc, mat: pc.mat, mass: ctx.debris.list.filter(q => q.group === pc.group).reduce((s, q) => s + q.mass, 0), ownerP: pc.owner ? persons.find(p => p.id === pc.owner) : null,
        tier: exact ? PIECE : COMPONENT, desc: `${pc.inside ? 'the' : 'a loose'} ${pc.name === 'lignum' ? 'plank' : pc.name}${pc.owner ? ` (${label(ctx, persons.find(p => p.id === pc.owner) || { name: '?' })})` : ''}`, pos: ctx.debris.center(pc) });
      const c = all[all.length - 1];
      if (c?.group === pc.group && pc.inside) { const k = inside(ctx, c); if (k) { if (!pc.inside.on) c.pos = k.pos; c.desc += ` ${pc.inside.on ? 'stuck to' : 'inside'} ${k.desc}`; } }
    }
  }

  if (ref === 'fire') add(fireCand(ctx, np));
  if (ref === 'air') add({ type: 'air', tier: EXACT, desc: 'the air', pos: ctx.cursor });
  if (ref === 'light') add({ type: 'light', tier: EXACT, desc: 'light', pos: ctx.cursor });
  if (ref === 'energy') add({ type: 'energy', tier: EXACT, desc: 'your strength', pos: center(caster) });
  return all;
}

function fireCand(ctx, np) {
  const { world } = ctx, c = center(ctx.caster);
  const tiles = world.nearestTile(Math.floor(c.x / TILE), Math.floor(c.y / TILE), 30, (m, x, y) => world.fire[y * W + x] > 0, np.num === 'pl' ? 30 : 12);
  const people = ctx.persons.filter(p => !p.body.dead && partsNamed(p.body, 'tunica').some(n => n.burning > 0));
  const doors = world.doors.filter(d => d.fire > 0);
  const pos = tiles.length ? tileC(tiles[0]) : people[0] ? center(people[0]) : doors[0] ? doorCenter(doors[0]) : ctx.cursor;
  return { type: 'fire', tiles, people, doors, tier: EXACT, desc: 'the fire', pos };
}

/** "hoc", "illud": whatever is under the cursor. */
function underCursor(ctx) {
  const { world, cursor } = ctx;
  for (const d of world.doors) if (!d.broken && distM(doorCenter(d), cursor) < 1.5) return [{ type: 'door', door: d, tier: EXACT, desc: 'the door', pos: doorCenter(d) }];
  for (const p of ctx.persons) if (distM(personPos(ctx, p), cursor) < 1.2) return [{ type: 'person', p, ownerP: p, tier: EXACT, desc: p === ctx.caster ? 'yourself' : p.name, pos: personPos(ctx, p) }];
  if (ctx.debris) for (const pc of ctx.debris.list) if (!pc.corpse && distM(ctx.debris.center(pc), cursor) < 0.6) return [{ type: 'piece', group: pc.group, piece: pc, mat: pc.mat, mass: pc.mass, tier: EXACT, desc: `the loose ${pc.name}`, pos: ctx.debris.center(pc) }];
  const tx = Math.floor(cursor.x / TILE), ty = Math.floor(cursor.y / TILE), m = world.get(tx, ty);
  const tree = world.trees.find(t => TREE_PARTS.some(pt => t.parts[pt].some(q => q.x === tx && q.y === ty)));
  if (tree && m !== M.air) return [{ type: 'tree', tree, tier: EXACT, desc: 'that tree', pos: treeCenter(world, tree) }];
  if (m !== M.air) return [{ type: 'tile', mat: MAT[m], tiles: [{ x: tx, y: ty }], tier: EXACT, desc: MAT[m], pos: tileC({ x: tx, y: ty }) }];
  return [];
}

// ------------------------------------------------------------ what a thing is, by its definition (kinds of people)
// A noun the world finds directly (homo, lapis …) is that. Any other is what its definition says, down to such a noun:
// each quality must hold of it (magnus, parvus: its mass against its kind's; multus: many together), and each clause
// must be true in the world, for some thing of the kind the clause names. A clause is tested by the basic act its verb
// comes to: facere (who made what: the world keeps the maker), esse apud (having: a part of its body, or what it
// holds), esse in (being in or by), movēre (a deed of moving it: regere is dūcere, sēcum movēre), dīcere (a deed of
// speaking). A clause of any other kind the world cannot test, and it is not held against the thing.
const bareL = (l) => String(l || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/v/g, 'u').replace(/[²³⁴⁵⁶⁷⁸⁹]/g, '');
/** A deed of verb v is a deed of every verb its definition is made of, up to the basic ones (dūcere is a movēre); and a
 *  verb defined by another and nothing more is that one (regere: aliquid dūcere). Did a deed with these verbs do c? */
const upVerbs = (v) => { const out = []; for (let k = 0; v && k < 16; v = VNEXT[v]?.next, k++) out.push(v); return out; };
const canonVerb = (v) => { for (let k = 0; VNEXT[v]?.bare && k < 16; k++) v = VNEXT[v].next; return v; };
export function verbDone(verbs, c) { const C = bareL(c), K = canonVerb(C); return (verbs || []).some(v => { const up = upVerbs(bareL(v)); return up.includes(C) || up.includes(K); }); }
const keysC = (c) => !c ? [] : c.type === 'person' || c.type === 'part' ? ['p:' + c.p.id] : c.type === 'piece' ? ['g:' + c.group] : c.door ? ['d:' + c.door.id] : c.tree ? ['t:' + c.tree.id] : c.tiles ? c.tiles.map(q => 'x:' + q.x + ',' + q.y) : [];
/** Does the world remember doer doing verb v to done (ctx.history)? */
export function didTo(ctx, doer, v, done) { const dk = keysC(doer), tk = keysC(done); return (ctx.history || []).some(h => h.doer?.some(k => dk.includes(k)) && h.to?.some(k => tk.includes(k)) && verbDone(h.verbs, v)); }
function typicalKg(ctx, c) { const A = ctx.comp?.animalia || {}; return c.p ? (c.p.isAnimal ? A[c.p.isAnimal] : A.homo) || 70 : null; }
function qualHolds(ctx, c, q) {
  const m = MEASURE_D[q];
  if (m?.by === 'mass') { const t = typicalKg(ctx, c); if (!t) return null; const big = massOf(c) >= 0.75 * t; return m.sign > 0 ? big : !big; }
  if (m?.by === 'number' && c.p) return ctx.persons.filter(p => !p.body?.dead && Math.hypot(p.x - c.p.x, p.y - c.p.y) / PXM_T <= 6).length >= 3;     // many (its rule): three or more together
  return null;
}
/** Is the clause true of c, with G in the other noun's place o? true, false, or null (the world cannot tell).
 *  Having and being in are states the world shows; every other verb is a deed the world remembers (didTo). */
export function relationHolds(ctx, c, cl, G, o = null) {
  const subj = cl.role === 'subj';
  if (cl.base === 'sum' && cl.basePP.includes('apud')) { const has = subj ? c : G, had = subj ? G : c; return (had.p && has.p && had.p === has.p && had.type === 'part') || same(inside(ctx, had) || {}, has); }
  if (cl.base === 'sum' && cl.basePP.includes('in')) { const a = subj ? c : G, b = subj ? G : c; if (!a.pos || !b.pos) return null; return same(inside(ctx, a) || {}, b) || gapM(ctx, a.pos, b) <= 2 * NEAR_M; }
  let doer = null, done = null;
  if (cl.voice !== 'pas') { if (subj) { doer = c; done = o?.as === 'obj' ? G : null; } else { doer = o?.as === 'subj' ? G : null; done = c; } }
  else { done = subj ? c : G; doer = /^pp:(a|ab|abs)$/.test(o?.as || '') ? (subj ? G : c) : null; }
  if (!doer || !done) return null;
  return didTo(ctx, doer, cl.v, done);
}
/** Is some thing of the clause's other kind in that relation to c (or, for a part of a body, does c's body have one)?
 *  null when the world cannot test it (a passive clause; a verb that comes to no act the world keeps; a kind such as
 *  locus that is no thing). false when the kind is one the world finds and none of them will do. */
function clauseHolds(ctx, c, cl, depth) {
  const apud = cl.base === 'sum' && cl.basePP.includes('apud'), inn = cl.base === 'sum' && cl.basePP.includes('in');
  if (!cl.others.length) return null;
  let known = false;
  for (const o of cl.others) {
    if (apud && cl.role === 'subj' && partNames().has(o.l)) { if (!c.p) return null; let f = false; walk(c.p.body.root, x => { if (bareL(x.n) === o.l && !x.detached) f = true; }); return f; }
    if (!apud && !inn && !['obj', 'subj'].includes(o.as) && !/^pp:(a|ab|abs)$/.test(o.as)) continue;
    if (depth > 1 || !refOf(ctx, o.l)) continue;
    known = true;
    for (const G of rank(ctx, { lemma: o.l, mods: [], desc: [] }, 'use', { depth: depth + 1 })) { if (same(G, c)) continue; if (relationHolds(ctx, c, cl, G, o) === true) return true; }
  }
  return known ? false : null;
}
let PART_NAMES = null;
function partNames() { if (!PART_NAMES) { PART_NAMES = new Set(); (function w(s) { for (const q of s?.parts || []) { PART_NAMES.add(bareL(q.n)); w(q); } })(COMP_THINGS?.homo); } return PART_NAMES; }
let COMP_THINGS = null;
export function useWorldData(comp) { COMP_THINGS = comp?.things || null; PART_NAMES = null; }
/** Is c such as the noun l names, by l's definition and its kinds' (down to a noun the world finds directly)? */
export function kindOf(ctx, c, l, depth = 0) {
  for (let k = 0; l && !WORLD_D.has(l) && k < 12; l = CLAUSES_D[l]?.genus, k++) {
    const D = CLAUSES_D[l]; if (!D) return true;
    for (const q of D.quals) if (qualHolds(ctx, c, q) === false) return false;
    for (const cl of D.clauses) { const r = clauseHolds(ctx, c, cl, depth); if (r === null) continue; if (r === cl.neg) return false; }
  }
  return true;
}
/** How a thing is the owner's: 1 held, holding, in or containing it, or come from it; 2 its place in the noun's
 *  definition filled by the owner ("rēx Carthāginis": the rēx whose cīvitās is Carthage); 0 not at all. */
function possLevel(ctx, c, owner, l, depth) {
  if (ownedBy(c, owner)) return 1;
  if (same(inside(ctx, c) || {}, owner) || same(inside(ctx, owner) || {}, c)) return 1;
  if (didTo(ctx, owner, 'facio', c)) return 1;          // come from it: what it made
  for (let k = 0, m = l; m && !WORLD_D.has(m) && k < 12; m = CLAUSES_D[m]?.genus, k++)
    for (const cl of CLAUSES_D[m]?.clauses || []) {
      if (cl.neg) continue;
      for (const o of cl.others) {
        if (depth > 1) continue;
        const ofKind = rank(ctx, { lemma: o.l, mods: [], desc: [] }, 'use', { depth: depth + 1 }).some(G => same(G, owner));
        if (ofKind && relationHolds(ctx, c, cl, owner, o) === true) return 2;
      }
    }
  return 0;
}
// ------------------------------------------------------------ comparing: what an adjective measures (D.measure)
function measureOf(ctx, c, by) {
  if (by === 'mass') return massOf(c);
  if (by === 'height') return c.pos ? -c.pos.y : null;
  if (by === 'nearness') return c.pos ? -distM(center(ctx.caster), c.pos) : null;
  if (by === 'heat') {
    if (c.type === 'fire') return 800;
    if (c.p) return c.p.body?.root && (() => { let b = false; walk(c.p.body.root, x => { if (x.burning > 0) b = true; }); return b; })() ? 600 : c.p.body?.dead ? 20 : 37;
    if (c.tiles?.length && ctx.world) { const W0 = ctx.world; let t = 0; for (const q of c.tiles) { const i = q.y * W + q.x; t += W0.fire?.[i] > 0 ? 600 : 20 + (W0.heat?.[i] || 0); } return t / c.tiles.length; }
    if (c.door) return c.door.fire > 0 ? 600 : 20;
    return 20;
  }
  return null;
}
/** The scores a comparison gives the candidates: with a standard ("quam canis", "cane"), what is more, less or as much
 *  as it; without, the most or least of them ("maximus", "maior" of two). */
export function cmpScores(ctx, out, k, depth = 0) {
  const m = MEASURE_D[bareL(k.adj)]; if (!m) return out.map(() => 0);
  const val = (c) => { const v = measureOf(ctx, c, m.by); return v == null ? null : v * m.sign; };
  const vs = out.map(val);
  if (k.than && depth < 2) {
    const S = resolve(ctx, k.than, 'use', { depth: depth + 1 }); const s0 = S && S.type !== 'none' ? val(S) : null;
    if (s0 == null) return out.map(() => 0);
    return vs.map((v, i) => { if (v == null || same(out[i], S)) return -3; const ok = k.op === 'more' ? v > s0 : k.op === 'less' ? v < s0 : Math.abs(v - s0) <= 0.2 * Math.abs(s0) + 1e-6; return ok ? 3 : -3; });
  }
  const ok = vs.filter(v => v != null); if (!ok.length) return out.map(() => 0);
  const best = ['less', 'least'].includes(k.op) ? Math.min(...ok) : Math.max(...ok);
  return vs.map(v => v != null && Math.abs(v - best) < 1e-9 ? 2 : 0);
}
/** Is c compared so (for "est": is there such a one)? */
export function cmpHolds(ctx, c, k, pool) { const all = pool && pool.length ? pool : [c]; const sc = cmpScores(ctx, all, k); const i = all.findIndex(x => same(x, c)); return i >= 0 && sc[i] > 0; }
