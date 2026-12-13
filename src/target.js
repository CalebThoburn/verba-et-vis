// Which thing in the world a noun phrase means.
// Every thing the words could name is a candidate. Candidates are ranked by how well they fit the
// words: what the noun names exactly, then what has it as a part, then what is made of it, plus
// descriptors ("ianuam clausam") and possession ("meum", a genitive). Ties go to whatever is CLOSEST
// TO THE CASTER. So a bare "caput" means your own head; the enemy's head needs "caput hostis".
import { TILE, W, M, MAT } from './world.js';
import { partsNamed, regionOf, walk } from './body.js';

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
    if (owner && !ownedBy(c, owner)) continue;
    if (opts.exclude && opts.exclude(c)) continue;
    let s = c.tier;
    for (const st of np.desc || []) { const m = stateMatch(c, st); if (m === true) s += 2; if (m === false) s -= 2; }
    if (np.mods?.includes('mine')) s += c.ownerP === ctx.caster ? 3 : -3;
    if (np.mods?.includes('alien') || np.mods?.includes('yours')) s += c.ownerP && c.ownerP !== ctx.caster ? 3 : -3;
    c.score = s;
    c.dist = distM(center(ctx.caster), c.pos);
    // no thing is out of the magic's reach: what is far only costs more to reach (magic.js finish: range)
    out.push(c);
  }
  // the rest of the sentence chooses too, before nearness does. What it says of where the thing is now must be
  // true of it ("lignum ex aquā movētur", "lignum in aquā": the wood in the water); what it says of where it is to
  // end up should not be true already ("in aquam", "sursum": the wood not yet in the water, the one lying low)
  const it = ctx.intent;
  if (it && out.length > 1 && (np === it.patient || (np === it.agent && !it.patient))) {
    const now = [it.source, it.at].filter(Boolean), then = it.goal ? [it.goal] : [];
    for (const c of out) {
      for (const x of now) c.score += locatedIn(ctx, c, x) ? 3 : -1;
      for (const x of then) if (locatedIn(ctx, c, x)) c.score -= 1;
    }
    const ys = out.map(c => c.pos.y), ds = out.map(c => c.dist);
    const adv = { up: (c) => c.pos.y >= Math.max(...ys) - 1, down: (c) => c.pos.y <= Math.min(...ys) + 1, far: (c) => c.dist <= Math.min(...ds) + 1e-6, near: (c) => c.dist >= Math.max(...ds) - 1e-6 };
    for (const a of it.adverbs || []) if (adv[a]) for (const c of out) if (adv[a](c)) c.score += 1;
  }
  // descriptions that compare the candidates: the biggest, the smallest, the farthest, the nearest, the highest
  const rel = { 'size+': (c) => massOf(c), 'size-': (c) => -massOf(c), far: (c) => c.dist, near: (c) => -c.dist, raise: (c) => -c.pos.y, fall: (c) => c.pos.y };
  for (const st of np.desc || []) {
    const f = rel[st]; if (!f || out.length < 2) continue;
    if (st === 'fall' && out.some(c => c.type === 'person')) continue;          // a lying person is told by his state
    const best = Math.max(...out.map(f));
    for (const c of out) if (f(c) >= best - 1e-6) c.score += 2;
  }
  out.sort((a, b) => b.score - a.score || a.dist - b.dist);
  return out;
}
/** Is the candidate in, or at, what a phrase names? In a material when a tile of it touches the thing ("in aquā");
 *  in anything else when it is a part of it or lies within a body's length of it ("ex hoste", "dē arbore"). */
function locatedIn(ctx, c, x) {
  const { world } = ctx;
  if (x.self) return c.ownerP === ctx.caster || distM(center(ctx.caster), c.pos) < 1.2;
  const ref = refOf(ctx, x.lemma);
  if (ref?.startsWith('tile:') && world) {
    const mat = ref.slice(5), want = mat === 'terra' ? [M.terra, M.herba] : [M[mat]];
    const spots = (c.tiles?.length ? c.tiles : [{ x: Math.floor(c.pos.x / TILE), y: Math.floor(c.pos.y / TILE) }]).slice(0, 40);
    for (const t of spots) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (c.tiles?.some(u => u.x === t.x + dx && u.y === t.y + dy)) continue;     // the thing itself is not where it is
      if (want.includes(world.get(t.x + dx, t.y + dy))) return true;
    }
    return false;
  }
  const hosts = candidates(ctx, x, 'use').filter(h => h !== c);
  return hosts.some(h => ownedBy(c, h) || distM(h.pos, c.pos) < 1.2);
}
/** Roughly how much there is of a candidate, in kg: enough to tell the big from the small. */
function massOf(c) {
  if (c.mass) return c.mass;
  if (c.tiles) return c.tiles.length * 500;
  if (c.type === 'person') return 70;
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
function colorOf(c) {
  if (c.type === 'fire') return ['red', 'yellow'];
  if (c.type === 'light') return ['white', 'yellow'];
  if (c.type === 'part' && c.nodes.some(n => n.n === 'sanguis')) return ['red'];
  if (c.type === 'part' && c.nodes.some(n => n.n === 'capillus')) return ['black', 'brown', 'yellow'];
  if (c.type === 'tile' && c.mat === 'gemma') return ['red', 'green', 'blue', 'white'];
  const m = matOf(c); return m && COLOR[m] ? [COLOR[m]] : null;
}
const broken = (body) => { let b = false; walk(body.root, x => { if (x.broken && !['tunica', 'capillus'].includes(x.n)) b = true; }); return b; };

function ownedBy(c, o) {
  if (o.type === 'person') return c.ownerP === o.p;
  if (o.type === 'part') return c.ownerP === o.p && (!c.nodes || c.nodes.every(n => o.nodes.some(on => n.path.startsWith(on.path + '/') || regionOf(o.p.body, on) === regionOf(o.p.body, n))));
  if (o.type === 'door') return c.door === o.door;
  if (o.type === 'tree') return c.tree === o.tree;
  if (o.type === 'treepart') return c.tree === o.tree && (!c.part || c.part === o.part);
  if (o.type === 'silva') return o.trees.includes(c.tree);
  return false;
}
function stateMatch(c, st) {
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
    if (st === 'flow') return c.type === 'part' ? c.nodes.some(n => n.n === 'sanguis') : null;
    if (st === 'heat') return partsNamed(b, 'tunica').some(n => n.burning);
    if (st === 'detach') return c.type === 'part' ? c.nodes.some(n => n.detached) : null;
    if (st === 'join') return c.type === 'part' ? !c.nodes.some(n => n.detached) : null;
  }
  if (c.type === 'tree' && st === 'heal') return !c.tree.dead;
  if (c.type === 'door') { if (st === 'join') return c.door.attached; if (st === 'heal' || st === 'repair') return !c.door.broken; }
  if (c.type === 'fire' || c.type === 'light') { if (st === 'light' || st === 'burn' || st === 'heat') return true; if (st === 'darken' || st === 'cool' || st === 'freeze') return false; }
  if (c.type === 'tile' && c.mat === 'aqua') { if (st === 'flow') return true; if (st === 'freeze') return false; }
  if (c.type === 'piece') { if (st === 'detach') return true; if (st === 'join') return false; if (st === 'move') return Math.hypot(c.piece.vx || 0, c.piece.vy || 0) > 30; if (st === 'stop') return Math.hypot(c.piece.vx || 0, c.piece.vy || 0) < 10; }
  return null;
}

// ------------------------------------------------------------ every thing the noun could name
function candidates(ctx, np, act) {
  const { world, caster } = ctx;
  const all = [];
  const add = (c) => all.push(c);
  const persons = ctx.persons;
  const asPerson = (p, tier) => ({ type: 'person', p, ownerP: p, tier: tier + (p.body.dead ? -1 : 0), desc: p === caster ? 'yourself' : p.name + (p.body.dead ? ' (dead)' : ''), pos: personPos(ctx, p) });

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
  if (ref === 'person') persons.forEach(p => add(asPerson(p, EXACT)));
  if (ref === 'enemy') persons.filter(p => p !== caster).forEach(p => add(asPerson(p, EXACT)));
  if (ref === 'dummy') persons.filter(p => p.isDummy).forEach(p => add(asPerson(p, EXACT)));

  // doors and their parts, standing or in pieces
  if (ref === 'door') world.doors.filter(d => !d.broken).forEach(d => add({ type: 'door', door: d, tier: EXACT, desc: 'the door', pos: doorCenter(d) }));
  if (ref === 'part:cardo' || ref === 'part:claustrum') {
    const part = ref.slice(5);
    world.doors.filter(d => !d.broken && (part === 'claustrum' || d.hinges > 0)).forEach(d => add({ type: 'doorpart', door: d, part, num: np.num, tier: EXACT, desc: `the ${part === 'cardo' ? 'hinge' + (np.num === 'pl' ? 's' : '') : 'bolt'} of the door`, pos: doorCenter(d) }));
  }

  // anatomy: every body that has an unbroken part of that name (Plin. 11.37ff)
  if (ref.startsWith('part:') || ref.startsWith('material:linum')) {
    const part = ref === 'material:linum' || ref === 'part:vestis' ? 'tunica' : ref.slice(5);
    for (const p of persons) {
      let nodes = partsNamed(p.body, part).filter(n => !regionOf(p.body, n)?.detached);
      // a broken part is still there, and still named: "cor meum" is your heart, broken or not
      if (!nodes.length) { nodes = []; walk(p.body.root, x => { if ((x.n === part || x.aka.includes(part)) && x.broken && !x.detached && !regionOf(p.body, x)?.detached) nodes.push(x); }); }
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
    const mat = ref.slice(5), want = mat === 'terra' ? [M.terra, M.herba] : [M[mat]];
    const c = center(caster), tx = Math.floor(c.x / TILE), ty = Math.floor(c.y / TILE);
    const tiles = world.nearestTile(tx, ty, 40, (m) => want.includes(m), np.num === 'pl' ? 6 : 1);
    if (tiles.length) add({ type: 'tile', mat, tiles, tier: EXACT, desc: `${tiles.length > 1 ? tiles.length + ' tiles of ' : ''}${lemma}`, pos: tileC(tiles[0]) });
    if (mat === 'lignum') world.trees.filter(t => world.treeAlive(t)).forEach(t => { const tl = world.treeTiles(t, 'truncus'); add({ type: 'treepart', tree: t, part: 'truncus', tiles: tl, tier: MATERIAL, desc: 'the wood of a tree trunk', pos: tileC(tl[0]) }); });
  }

  // stones: one in your pouch, one lying loose, or one cracked from rock
  if (ref === 'stone') {
    if ((caster.inv?.lapis || 0) > 0) add({ type: 'stone', from: 'pouch', tier: EXACT, desc: 'the stone in your pouch', pos: { x: center(caster).x, y: caster.y + 10 } });
    const c = center(caster), rock = world.nearestTile(Math.floor(c.x / TILE), Math.floor(c.y / TILE), 12, m => m === M.saxum, 1)[0];
    if (rock) add({ type: 'stone', from: 'rock', rock, tier: MATERIAL, desc: 'a stone cracked from the rock', pos: tileC(rock) });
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
        tier: exact ? PIECE : COMPONENT, desc: `a loose ${pc.name === 'lignum' ? 'plank' : pc.name}${pc.owner ? ` (${label(ctx, persons.find(p => p.id === pc.owner) || { name: '?' })})` : ''}`, pos: ctx.debris.center(pc) });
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
