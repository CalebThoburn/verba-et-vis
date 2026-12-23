// A person is a tree of parts built from data/compositions.src.json, following Pliny's anatomy (NH 11.37ff).
// Damage is not hit points: it is energy breaking bonds, layer by layer. A part does not kill by being broken:
// each part does what its definition says it does (data/definitiones.src.json: "cor: pars pectoris quae sanguinem
// per venas rigat, qua fracta animal statim moritur ..."). When no whole part does a work, the body goes without,
// and what that costs is what the definition says, at once or in its own time. Magic may do a part's work in its
// place (magic.js: "sanguis meus fluat" when the heart is broken), for a while, at the power that work takes.
import { bare } from './defs.js';

/** The body's officia, from the compiled dictionary: one for each work whose loss costs the body something. */
export function officiaFrom(D) {
  const O = {};
  for (const [key, o] of Object.entries(D?.officia || {})) {
    O[key] = {
      key, need: o.need, scope: o.scope, present: o.present, mora: o.mora, laugh: o.laugh, effects: o.effects,
      en: o.fn.map(f => f.replace(/^[^:]+: /, '')).join('; '),        // the work, in the definition's own words
      fnOf: o.fnOf || {}, die: o.die[0] || null, cite: o.cite.join(', ') || null, magic: o.magic,
    };
  }
  return O;
}
/** The parts of a creature that is not a man (data/compositions: animalia gives its weight): a man's parts, on four
 *  legs and no arms, without a tunic, each part as heavy as the creature is to a man. The forelegs keep the arms'
 *  places in the body (their paths) so the body is drawn and broken the same way; they are legs (crura). */
export function creatureSpec(things, kind, kg) {
  const k = kg / (things.homo.mass || 70), bk = Math.sqrt(k);
  const scale = (q) => ({ ...q, mass: (q.mass || 0) * k, break: q.break ? q.break * bk : q.break, bond: q.bond ? q.bond * bk : q.bond, parts: (q.parts || []).map(scale) });
  const parts = [];
  for (const q of things.homo.parts) {
    if (q.n === 'tunica') continue;
    if (q.n === 'bracchium') { const leg = things.homo.parts.find(x => x.n === 'crus'); parts.push({ ...scale(leg), as: 'bracchium', count: 2 }); continue; }
    parts.push(scale(q));
  }
  return { n: kind, mass: kg, parts };
}
/** A body's spec at another weight: every part in proportion. */
function scaledSpec(spec, kg) {
  const k = kg / (spec.mass || 70), bk = Math.sqrt(k);
  const scale = (q) => ({ ...q, mass: (q.mass || 0) * k, break: q.break ? q.break * bk : q.break, bond: q.bond ? q.bond * bk : q.bond, holds: q.holds ? q.holds * k : q.holds, parts: (q.parts || []).map(scale) });
  return { ...scale(spec), n: spec.n, mass: kg };
}
export function buildBody(things, D = null, kind = 'homo', kg = 0, sex = null) {
  const O = officiaFrom(D), does = D?.does || {}, nomend = new Set(D?.nomend || []);
  const make = (spec, path) => {
    const node = {
      n: spec.n, path, mass: spec.mass || 0, brk: spec.break || 0, bond: spec.bond || 0, d: spec.d ?? 0,
      does: (does[bare(spec.n)] || []).filter(k => O[k]), nomend: nomend.has(bare(spec.n)), offpath: !!spec.offpath, bleed: spec.bleed || 0, side: !!spec.side, fluid: !!spec.fluid, aka: spec.aka || [], note: spec.note || null,
      material: spec.material || null, kindling: spec.kindling || 0, ignite: spec.ignite || 0, holds: spec.holds || 0, held: 0,
      broken: false, burning: 0, detached: false, children: [],
    };
    for (const p of spec.parts || []) {
      if (p.sex && p.sex !== sex) continue;          // a part of one sex only (world data)
      const count = p.count || 1;
      for (let k = 0; k < count; k++) { const ch = make(p, `${path}/${p.as || p.n}${k ? k + 1 : ''}`); if (p.pair?.[k]) walk(ch, x => { x.pair ||= p.pair[k]; }); node.children.push(ch); }     // which of a pair (world data)
    }
    return node;
  };
  // every body's paths start "homo": the drawing and the wounds find their places the same way in any creature
  const spec = kind === 'homo' ? (kg && Math.abs(kg - (things.homo.mass || 70)) > 0.5 ? scaledSpec(things.homo, kg) : { n: 'homo', parts: things.homo.parts, mass: things.homo.mass }) : creatureSpec(things, kind, kg);
  const root = make(spec, 'homo');
  // the body's own fluid is the part of its makeup that is fluid (compositions: homo's "sanguis", 5 kg); body.blood
  // is how much of it is in the body now. Which words are held by a body, and what losing them does, is read from
  // their definitions (D.heldInBody, D.vita), never from their names.
  let fl = null; walk(root, x => { if (!fl && x.fluid) fl = x; });
  return { root, sex, fluid: fl?.n || null, fluidFull: fl?.mass || 5, blood: fl?.mass || 5, water: 0, air: 3, bloodLoss: 0, dead: false, cause: null, O, supply: {}, since: {}, purged: false, now: 0, vita: D?.vita || {},
    stores: D?.store || {}, matter: D?.status || {}, lack: Object.fromEntries(Object.keys(D?.store || {}).map(k => [k, 0])), hollow: D?.hollow || {} };
}

/** One body become another kind ("mūtā mē in canem"): a new body of that kind, in which every part both bodies have
 *  (the same part, in the same place) is kept as it was, wounds and all; what the blood, water and air were, in
 *  proportion. The parts both have, and the paths of those kept, are given by sharedParts. */
export function reshapeBody(old, things, D, kind, kg) {
  const nb = buildBody(things, D, kind, kg, old.sex), was = new Map();
  // what a body wears is not the body: a body made of another has no clothes but what it already wore
  nb.root.children = nb.root.children.filter(x => !(x.material && x.material !== 'caro') || byPath(old, x.path));
  walk(old.root, x => was.set(x.path, x));
  for (const path of sharedParts(old, nb)) {
    const o = was.get(path), n = byPath(nb, path);
    Object.assign(n, { broken: o.broken, burning: o.burning, detached: o.detached, torn: o.torn });
  }
  const f = old.fluidFull ? old.blood / old.fluidFull : 1;
  nb.blood = nb.fluidFull * f; nb.bloodLoss = nb.fluidFull - nb.blood;
  nb.water = old.water || 0; nb.air = old.air ?? nb.air;
  return nb;
}
/** The paths of the parts two bodies both have: the same part, in the same place. */
export function sharedParts(a, b) {
  const was = new Map(); walk(a.root, x => was.set(x.path, x.n));
  const out = []; walk(b.root, x => { if (x !== b.root && was.get(x.path) === x.n) out.push(x.path); });
  return out;
}
export function walk(node, f) { f(node); node.children.forEach(c => walk(c, f)); }
const named = (x, n) => x.n === n || x.aka?.includes(n);
export function partsNamed(body, n, within) { const r = []; walk(within || body.root, x => { if (named(x, n) && !x.broken) r.push(x); }); return r; }
export function byPath(body, path) { let r = null; walk(body.root, x => { if (x.path === path) r = x; }); return r; }
/** The top-level region (caput, pectus, bracchium2...) a node belongs to. */
export function regionOf(body, node) { return body.root.children.find(r => node.path === r.path || node.path.startsWith(r.path + '/')) || null; }

// ------------------------------------------------------------ what the parts do (officia)
/** Is this part out of the work: broken, or no longer in the body? ("present": only leaving the body counts) */
function ruined(body, x, presentOnly) { return presentOnly ? (x.torn || detachedAbove(body, x)) : (x.broken || detachedAbove(body, x)); }
/** Every officium the body has, each with the parts that do it: [{ key, of, def, region, nodes }]. Limb-scoped
 *  officia are kept apart for each arm and leg ("membrum:homo/crus2"). */
export function officia(body) {
  const out = new Map();
  for (const reg of body.root.children) walk(reg, x => {
    for (const of of x.does) {
      const def = body.O[of]; if (!def) continue;
      const key = def.scope === 'limb' ? `${of}:${reg.path}` : of;
      if (!out.has(key)) out.set(key, { key, of, def, region: def.scope === 'limb' ? reg : null, nodes: [] });
      out.get(key).nodes.push(x);
    }
  });
  return [...out.values()];
}
/** Does the body go without this officium now (no whole part does it, and no magic does it for them)? */
export function lacks(body, o, now = body.now) {
  const bad = o.nodes.filter(x => ruined(body, x, o.def.present));
  let lack = o.def.need === 'any' ? bad.length === o.nodes.length : bad.length > 0;
  if (o.def.magic?.once && body.purged) lack = false;       // the spilled bile has been drawn out, once for good
  return lack && !supplied(body, o.key, now);
}
export function supplied(body, key, now = body.now) { return (body.supply[key] || 0) > now; }
/** The officia the parts no longer do, magic or not: what a spell could stand in for. */
export function failing(body) { return officia(body).filter(o => { const bad = o.nodes.filter(x => ruined(body, x, o.def.present)); return (o.def.need === 'any' ? bad.length === o.nodes.length : bad.length > 0) && !(o.def.magic?.once && body.purged); }); }

export function status(body) {
  const s = { arms: 0, legs: 0, hands: 0, breath: true, bleeding: 0, burning: false, mute: false, blind: 0, deaf: 0, swift: false, paralysed: false, lame: false, senseless: false, stiff: false, nourished: true, colourless: false, lacking: [] };
  const O = officia(body), lack = new Set(O.filter(o => lacks(body, o)).map(o => o.key));
  for (const r of body.root.children) {
    const limbLacks = (eff) => O.some(o => o.region === r && lack.has(o.key) && o.def.effects?.includes(eff));
    if (r.n === 'bracchium') { if (!r.detached && !limbLacks('limb')) { s.arms++; if (!limbLacks('grasp')) s.hands++; } }
    if (r.n === 'crus' && !r.detached && !limbLacks('limb')) s.legs++;
    if (r.detached) s.bleeding += 0.3;
  }
  walk(body.root, x => {
    if (x.burning > 0 && !x.broken) s.burning = true;
    if (!x.broken) return;
    s.bleeding += x.bleed + (x.n === 'caro' ? 0.03 : 0);
    if (x.n === 'oculus') s.blind++;
    if (x.n === 'auris') s.deaf++;
  });
  // what the body cannot do: the costs its parts' definitions name ("qua fracta animal loqui non potest")
  const ef = new Set([...O.filter(o => lack.has(o.key)).flatMap(o => o.def.effects || []), ...storeCosts(body).effects]);
  if (ef.has('breathless') || O.some(o => lack.has(o.key) && o.of === 'spiro')) s.breath = false;
  if (ef.has('mute')) s.mute = true;
  if (ef.has('senseless')) { s.senseless = true; s.blind = 2; s.deaf = 2; s.mute = true; s.arms = 0; s.hands = 0; s.legs = 0; }
  if (ef.has('swift')) s.swift = true;
  if (ef.has('lame')) s.lame = true;
  if (ef.has('stiff')) s.stiff = true;
  if (ef.has('unnourished')) s.nourished = false;
  if (ef.has('colourless')) s.colourless = true;
  if (s.lame) s.legs = 0;
  // going without a store: what it lacks, and how long it has left
  s.wanting = Object.entries(body.want || {}).filter(([, w]) => w).map(([k, w]) => { const d = body.stores[k], die = d.costs.find(c => c.die); return { key: k, why: w, lack: +(body.lack[k] || 0).toFixed(1), left: die ? Math.max(0, die.mora - (body.lack[k] || 0)) : null }; });
  s.lacking = O.filter(o => lack.has(o.key)).map(o => ({ key: o.key, of: o.of, en: o.def.en, mora: o.def.mora, left: o.def.mora != null && body.since[o.key] != null ? Math.max(0, o.def.mora - (body.now - body.since[o.key])) : o.def.mora ?? null }));
  return s;
}

// ------------------------------------------------------------ what the body must be kept supplied with (D.store)
// "spīritus: āēr quī in sanguine per corpus movētur, sine quō …": the blood must have it, its suppliers must move
// it in ("pulmō: quae spīritum ex āere in sanguinem movet"), from what they take it from (the air: so not with the
// head under a liquid), and what it lies in must be moved round ("cor: quae sanguinem per vēnās rigat").
/** Does a part do its work: whole, in the body, and no officium it takes part in failing (the lung with no windpipe)? */
function works(body, x, O) { const mine = O.filter(o => o.nodes.includes(x)); const broke = mine.filter(o => !o.def.present); return (!ruined(body, x, false) || (broke.length > 0 && broke.every(o => supplied(body, o.key)))) && !mine.some(o => lacks(body, o)); }     // magic doing a broken part's work counts
/** Is the body supplied with this stuff now? What is missing, or null. env.inLiquid: the head is under a liquid. */
export function storeWant(body, k, env = {}) {
  const d = body.stores?.[k]; if (!d) return null;
  const O = officia(body), parts = (ns) => { const r = []; walk(body.root, x => { if (ns.some(n => named(x, n))) r.push(x); }); return r; };
  const sup = parts(d.suppliers);
  if (!sup.some(x => works(body, x, O))) return `${d.suppliers.join(', ')}: ${sup.length ? 'not doing its work' : 'gone'}`;
  // a supplier filled with something other than what it takes the store from (a lung full of water) takes in none
  if (d.from && sup.filter(x => works(body, x, O)).every(x => x.heldStuff && (body.matter[x.heldStuff] || 'liquid') !== (body.matter[d.from] || 'gas') && x.held >= 0.5 * (x.holds || x.mass))) return `${d.suppliers.join(', ')}: full of ${sup.find(x => x.heldStuff)?.heldStuff}, with no ${d.from} in it`;
  if (d.from && env.inLiquid) return `no ${d.from} to take it from: the head is under a liquid`;
  if (d.via && d.via === body.fluid && body.blood <= 0.05) return `no ${d.via} to carry it`;
  if (d.movers?.length && !parts(d.movers).some(x => works(body, x, O))) return `${d.movers.join(', ')}: the ${d.via} is not moved`;
  return null;
}
/** Count the time the body goes without each store; supplied again, it recovers twice as fast. */
function runStores(body, now, env) {
  const dt = Math.max(0, Math.min(1, now - (body.storeT ?? now))); body.storeT = now;
  body.want = {};
  for (const k of Object.keys(body.stores || {})) {
    const w = storeWant(body, k, env); body.want[k] = w;
    body.lack[k] = w ? (body.lack[k] || 0) + dt : Math.max(0, (body.lack[k] || 0) - 2 * dt);
  }
}
/** What going without a store has done so far: { effects, death } (the costs its definition names, by their times). */
function storeCosts(body) {
  const ef = new Set(); let death = null;
  for (const [k, d] of Object.entries(body.stores || {})) for (const c of d.costs) {
    if ((body.lack?.[k] || 0) < c.mora) continue;
    if (c.die) death ||= `${k}: sine ${c.text}${d.cite ? ` (Plin. ${d.cite})` : ''}`; else (c.effects || []).forEach(e => ef.add(e));
  }
  return { effects: ef, death };
}
/** Has the body lost what its stuffs' definitions say it cannot live without? (sanguis: "cuius dīmidiō ex corpore
 *  mōtō animal moritur", Plin. 11.38.221: half the blood out, the body dies). The cause, or null. */
export function bledOut(body) {
  // every stuff whose definition says the animal dies when so much of it has left the body
  for (const [stuff, r] of Object.entries(body.vita || {})) {
    const full = stuff === body.fluid ? body.fluidFull : null, have = stuff === body.fluid ? body.blood : null;
    if (full == null) continue;
    if (have <= full * (1 - r.lose) + 1e-9) return `${stuff}: ${r.text}${r.cite ? ` (Plin. ${r.cite})` : ''}`;
  }
  return null;
}
/** Judge the body at this moment: what it goes without, and whether that has killed it yet. */
export function judge(body, now, env = {}) {
  body.now = now;
  if (body.dead) return body;
  runStores(body, now, env);
  { const c = storeCosts(body).death; if (c) { body.dead = true; body.cause = c; return body; } }
  const v = bledOut(body); if (v) { body.dead = true; body.cause = v; return body; }
  if (body.root.children.some(r => r.detached && (r.n === 'caput' || r.n === 'collum'))) { body.dead = true; body.cause = 'beheaded'; return body; }
  for (const o of officia(body)) {
    if (o.def.mora == null) continue;
    if (!lacks(body, o, now)) { delete body.since[o.key]; continue; }
    body.since[o.key] ??= now;
    if (now - body.since[o.key] >= o.def.mora) {
      body.dead = true; body.laughing = !!o.def.laugh;
      body.cause = `${o.def.die}${o.def.cite ? ` (Plin. ${o.def.cite})` : ''}`;
      return body;
    }
  }
  return body;
}
/** Would this body be dead as it is now? (Used to undo a death that a ward answered.) */
export function lethal(body, now = body.now) {
  if (bledOut(body)) return true;
  if (storeCosts(body).death) return true;
  if (body.root.children.some(r => r.detached && (r.n === 'caput' || r.n === 'collum'))) return true;
  return officia(body).some(o => o.def.mora != null && lacks(body, o, now) && now - (body.since[o.key] ?? now) >= o.def.mora);
}

/** Break one part. What happens next is the part's own nature. */
export function breakPart(body, node, cause) {
  if (node.broken) { node.torn = false; return node; }      // a torn-out part smashed is now truly broken
  node.broken = true;
  node.cause = cause || null;
  return node;                     // what its loss costs the body is judged by its officia (judge)
}

/** Tear a part loose. Its tissue is whole, only its joining is gone ("torn"), so it can be joined back. */
export function detachPart(body, node, cause) {
  walk(node, x => { if (!x.broken) { x.torn = true; breakPart(body, x, cause ? `${cause}, torn out` : 'torn out'); } });
  node.detached = true;
}

/** Kinetic impact: energy spends itself breaking layers from the outside in (depth 0 skin … 4 heart). */
export function impact(body, region, joules, cause) {
  const reg = body.root.children.find(c => (c.n === region || c.path === region) && !c.detached) || body.root.children.find(c => c.n === 'pectus');
  const broken = [];
  let e = joules;
  for (let depth = 0; depth <= 4; depth++) {
    const layer = [];
    walk(reg, x => { if (x !== reg && x.d === depth && !x.side && !x.fluid && !x.offpath && !x.broken && x.brk > 0) layer.push(x); });
    if (!layer.length) continue;
    const p = layer[0];
    if (e < p.brk) break;
    e -= p.brk; breakPart(body, p, cause); broken.push(p.n);
  }
  return { broken, left: e };
}
/** Energy a blow must carry to reach a part from outside: the cheapest unbroken layer at each shallower depth, then the part. */
export function layeredCost(body, node) {
  const reg = regionOf(body, node);
  if (!reg || node.side || node === reg) return { J: node.brk || node.bond || 50, path: [node] };
  let J = 0; const path = [];
  for (let depth = 0; depth < node.d; depth++) {
    const layer = [];
    walk(reg, x => { if (x !== reg && x.d === depth && !x.side && !x.fluid && !x.offpath && !x.broken && x.brk > 0) layer.push(x); });
    if (!layer.length) continue;
    layer.sort((a, b) => a.brk - b.brk);
    J += layer[0].brk; path.push(layer[0]);
  }
  return { J: J + node.brk, path: [...path, node] };
}

/** True if the part, or anything it hangs from, has been torn loose: healing cannot put it back, only rejoining. */
function detachedAbove(body, x) { let hit = false; walk(body.root, y => { if (y.detached && (x === y || x.path.startsWith(y.path + '/'))) hit = true; }); return hit; }
export function heal(body) {
  let cost = 0;
  walk(body.root, x => { if (x.broken && !x.nomend && !detachedAbove(body, x)) { cost += x.brk + x.bond; x.broken = false; x.torn = false; } x.burning = 0; });
  cost += body.bloodLoss * 20000;
  body.blood = body.fluidFull || 5; body.air = Math.max(body.air ?? 3, 3); body.bloodLoss = 0; body.since = {}; body.purged = false; for (const k of Object.keys(body.lack || {})) body.lack[k] = 0;
  return cost;
}
export function healCost(body) {
  let cost = 0;
  walk(body.root, x => { if (x.broken && !x.nomend && !detachedAbove(body, x)) cost += x.brk + x.bond; });
  return cost + body.bloodLoss * 20000;
}

/** Mend only these parts (and what is inside them), unless they are torn loose. */
export function mend(body, nodes) {
  let cost = 0;
  for (const n of nodes) walk(n, x => { if (x.broken && !x.nomend && !detachedAbove(body, x)) { cost += x.brk + (x.bond || 0); x.broken = false; x.torn = false; } x.burning = 0; });
  return cost;
}
export function mendCost(body, nodes) { let c = 0; for (const n of nodes) walk(n, x => { if (x.broken && !x.nomend && !detachedAbove(body, x)) c += x.brk + (x.bond || 0); }); return c; }
/** Broken parts that will not knit, whatever is spent (Plin. 11.37.208, 216, 218: membranes, sinews). */
export function unmendable(body, nodes = [body.root]) { const r = []; for (const n of nodes) walk(n, x => { if (x.broken && x.nomend && !detachedAbove(body, x)) r.push(x); }); return r; }
/** Join a torn-out part back where it was: its tissue was whole, so it lives again. */
export function rejoin(body, node) {
  if (!node.detached) return false;
  walk(node, x => { if (x.torn) { x.broken = false; x.torn = false; } });
  node.detached = false;
  return true;
}
export function serialize(body) {
  const b = [], f = [], dt = [];
  const tn = [];
  walk(body.root, x => { if (x.broken) b.push(x.path); if (x.torn) tn.push(x.path); if (x.burning > 0) f.push(x.path); if (x.detached) dt.push(x.path); });
  const sp = {}; for (const [k, t] of Object.entries(body.supply)) if (t > body.now) sp[k] = +(t - body.now).toFixed(1);
  return { b, f, dt, tn, bl: +body.blood.toFixed(2), bw: +(body.water || 0).toFixed(2), ba: +(body.air ?? 3).toFixed(2), d: body.dead ? 1 : 0, l: body.laughing ? 1 : 0, sp, pg: body.purged ? 1 : 0, lk: Object.fromEntries(Object.entries(body.lack || {}).map(([k, v]) => [k, +v.toFixed(1)])) };
}
/** Apply a remote body state; reports what newly happened so the observer can show it. */
export function deserialize(body, s) {
  const newlyDetached = [];
  const died = !body.dead && !!s.d, revived = body.dead && !s.d;
  walk(body.root, x => {
    x.broken = s.b.includes(x.path); x.torn = (s.tn || []).includes(x.path); x.burning = s.f.includes(x.path) ? 1 : 0;
    const dt = (s.dt || []).includes(x.path);
    if (dt && !x.detached) newlyDetached.push(x);
    x.detached = dt;
  });
  body.blood = s.bl; if (s.bw != null) body.water = s.bw; if (s.ba != null) body.air = s.ba; body.dead = !!s.d; body.laughing = !!s.l; body.purged = !!s.pg;
  body.supply = {}; for (const [k, t] of Object.entries(s.sp || {})) body.supply[k] = body.now + t;
  if (s.lk) body.lack = { ...(body.lack || {}), ...s.lk };
  return { newlyDetached, died, revived };
}
