// Wards are conditions. "si X, Y":
//   subjunctive  -> standing: whenever X comes to be true (or happens), Y is cast, and the warder pays for Y then
//   indicative   -> once: X is checked now; if it is true, Y is cast now
// X is bound to a particular thing when the ward is made (your heart, that door), and watched from then on.
import { byPath, walk, status, partsNamed } from './body.js';
import { resolve, rank, inView, statusOf, gapM, extentOf, NEAR_M } from './target.js';
import { W } from './world.js';

const EVENT = { throw: 'hit', move: 'move', fall: 'fall', raise: 'move' };   // things that happen, rather than states that hold
const RECENT = 2;                                                             // s: how long ago an event may be, for a once-only check
const RECENT_DEED = 10;                                                       // s: and a deed (a spell someone spoke)

// Any verb can be watched. A verb the world simulates (open, break, burn ...) is watched as a state or an event
// of the thing; a verb of a kind the world knows (dying, living, going, speaking, bleeding ...) through that;
// and every verb at all through deeds: whenever anyone's spell does that verb to the thing, or the thing
// (a person) speaks a spell with that verb in it.
export const KINDS = [
  ['die', /^(die|perish|expire|be killed|pass away)\b/], ['live', /^(live|be alive|survive)\b/], ['breathe', /^(breathe|respire)\b/],
  ['bleed', /^(bleed|shed blood)\b/], ['flow', /^(flow|stream|pour|drip|leak|gush|run out)\b/],
  ['touch', /^(touch|handle|feel|stroke|lay hands|come into contact|graze|brush|adhere|stick|cling|hold fast|press|squeeze|lean|rub|scratch)\b/], ['enter', /^(enter|go into|come into|go in)\b/],
  ['hit', /^(strike|hit|beat|smite|knock|wound|injure|hurt|pierce|stab|batter|pound|bruise|attack|assail|assault|bite)\b/],
  ['approach', /^(approach|draw near|come near|come to(?! be)|arrive|reach)\b/], ['follow', /^(follow|pursue|chase|come after)\b/],
  ['hide', /^(hide|conceal|cover|lie hidden|bury|wrap)\b/], ['appear', /^(appear|come in sight|become visible)\b/],
  ['still', /^(remain|stay|wait|linger|sit)\b/], ['wet', /^(be wet|wet|moisten|wash|dip|soak)\b/], ['dry', /^(be dry|dry)\b/],
  ['ill', /^(be sick|be ill|ail|languish)\b/], ['fly', /^(fly)\b/], ['laugh', /^(laugh)\b/], ['blind', /^(blind)\b/],
  ['turn', /^(turn|bend|twist)\b/], ['rot', /^(rot|decay|putrefy|wither)\b/], ['depart', /^(depart|flee|go away|withdraw|retreat|leave|escape|run away|recede|go off)\b/],
  ['near', /^(be near|be present|be at hand|be close)\b/],
  ['jump', /^(jump|leap|spring|vault)\b/], ['rise', /^(rise|climb|ascend|mount|go up)\b/], ['descend', /^(descend|go down|come down)\b/],
  ['stand', /^(stand|be standing)\b/], ['lie', /^(lie down|lie|recline)\b/],
  ['swim', /^(swim|float|bathe|wade|dive)\b/], ['sink', /^(sink|drown|be submerged|be immersed)\b/],
  ['go', /^(go|walk|run|come|hasten|hurry|advance|proceed|wander|march|step|rush|move|crawl|creep|ride|sail)\b/],
  ['speak', /^(speak|say|talk|call|shout|cry|utter|sing|tell|declare|pronounce|chant|recite|address)\b/], ['sleep', /^(sleep|faint|swoon|rest)\b/], ['wake', /^(wake|awake|rouse)\b/],
  ['see', /^(see|look|behold|watch|observe|perceive|notice|catch sight|gaze|view|spy)\b/], ['hear', /^(hear|listen)\b/],
  ['hold', /^(hold|carry|bear|have|keep|possess|grasp|grip|clutch|bring)\b/], ['take', /^(take|seize|pick up|grab|snatch|catch(?! fire)|gather|collect|lay hold)\b/],
  ['dig', /^(dig|excavate|delve|burrow)\b/], ['build', /^(build|construct|erect|place|put(?! to)|set up|pile)\b/],
  ['warm', /^(be warm|be hot|grow warm|boil|seethe|be heated|warm|heat)\b/], ['shine', /^(shine|gleam|glitter|be bright|sparkle|glow)\b/],
];
export const HAND_KIND = {
  moveo: 'go', volo: 'fly', calefacio: 'warm', fluo: 'flow', pateo: null,
  morior: 'die', pereo: 'die', intereo: 'die', vivo: 'live', spiro: 'breathe', eo: 'go', ambulo: 'go', curro: 'go', venio: 'go', fugio: 'depart', discedo: 'depart', abeo: 'depart',
  accedo: 'approach', appropinquo: 'approach', adsum: 'near', intro: 'enter', ingredior: 'enter', sto: 'stand', iaceo: 'lie', cubo: 'lie', salio: 'jump', scando: 'rise', ascendo: 'rise', descendo: 'descend',
  nato: 'swim', no: 'swim', mergo: 'sink', tango: 'touch', attingo: 'touch', contingo: 'touch', ferio: 'hit', percutio: 'hit', pulso: 'hit', uulnero: 'hit', laedo: 'hit',
  teneo: 'hold', porto: 'hold', gero: 'hold', habeo: 'hold', capio: 'take', sumo: 'take', tollo: 'take', fodio: 'dig', effodio: 'dig', struo: 'build', aedifico: 'build', pono: 'build',
  fio: null, sum: null, patior: null, uigilo: 'wake', sedeo: 'still', maneo: 'still', remaneo: 'still', bibo: null,
  caleo: 'warm', ferueo: 'warm', luceo: 'shine', fulgeo: 'shine', expergiscor: 'wake', mentior: 'speak',
  loquor: 'speak', dico: 'speak', inquam: 'speak', aio: 'speak', clamo: 'speak', voco: 'speak', uoco: 'speak', video: 'see', uideo: 'see', aspicio: 'see', conspicio: 'see', specto: 'see', cerno: 'see', audio: 'hear', dormio: 'sleep',
};
const bare = (l) => String(l || '').normalize('NFKD').replace(/[²³⁴⁵⁶⁷⁸⁹]/g, '').toLowerCase().replace(/v/g, 'u').replace(/j/g, 'i');
// what a ward watches for is what the verb's definition says, read from its basic act:
//   the thing itself moves (passive "movērī", or no object): cadere "deōrsum movērī" is moving downward (not landing)
const SELF_KIND = { wake: 'wake', grow: 'grow', fall: 'descend', raise: 'rise', jump: 'jump', walk: 'walk', move: 'go', pull: 'approach', push: 'depart', stop: 'still', turn: 'turn', sleep: 'sleep', kill: 'die', flow: 'flow', heat: 'warm', light: 'shine', speak: 'speak' };
//   it does a fixed thing (morī "animam … mittere", lūcēre "lūcem facere", loquī "verba dīcere")
const FIXED_KIND = { drink: 'drink', blow: 'blow', kill: 'die', light: 'shine', speak: 'speak', strike: 'hit', heat: 'warm' };
//   it acts on something: the state of that thing is watched (null), except a blow, felt by what is struck
const OBJ_KIND = { strike: 'hit', heat: 'warm', wake: 'wake', grow: 'grow' };
export function verbKind(lex, lemma) {
  if (motionOf(lex, lemma)) return null;          // judged clause by clause from its definition (motionValue)
  const e = lex?.entries.get(lemma), first = e?.defd ? e.acts?.[0]?.[0] : null;
  if (first) {
    const map = e.defVoice === 'pas' || !e.defObj ? SELF_KIND : e.defObj === 'slot' ? OBJ_KIND : FIXED_KIND;
    if (first in map) return map[first];
    if (e.defObj === 'slot' && first !== 'sense') return null;
  }
  const hk = bare(lemma); if (hk in HAND_KIND) return HAND_KIND[hk];
  // every other verb's watch was settled when the vocabulary was made (tools/assign_meanings.mjs), from its Latin first
  return lex?.entries.get(lemma)?.watch ?? null;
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

// A noun the speaker did not narrow ("sanguis", "hostis", "ianua") means any such thing, wherever it is and whoever's
// it is; it is narrowed by a name, a possessor (sanguis hostis), meus/tuus, ego/tu, or a pointing word (hic).
const narrowed = (np) => !np || !!(np.poss || np.self || np.you || np.name || ['dem', 'pron', 'name'].includes(np.pos) || (np.mods || []).some(m => ['mine', 'yours', 'alien', 'near'].includes(m)));
/** Every thing an unnarrowed noun could mean now: all the candidates the words fit best. */
function everyOne(ctx, np, act) {
  const all = rank(ctx, np, act);
  if (!all.length) return [];
  const top = all[0].score;
  return all.filter(c => c.score === top);
}
function anyDesc(np, c) { return c?.type === 'part' ? `anyone's ${np.lemma}` : c?.type === 'person' && np.lemma === 'homo' ? 'anyone' : `any ${np.lemma}`; }

/** The watch for one reading of the clause: this patient, this doer, this goal. */
function shape(ctx, A, cand, agent, goal, kind) {
  // who does it and to what: "si hostis me tangat" (hostis touches me), "si tangar" (anything touches me),
  // "si hostem tangam" (I touch him), "si hostis accedat" (he comes near me), "si hostis ad ianuam accedat"
  const active = A.voice !== 'pas';
  const subj = agent || (active && !agent && A.person === 1 && cand ? { type: 'person', p: ctx.caster, desc: 'you' } : null);
  return { cand, agent, goal, act: A.baseAction, verb: A.verb, kind, neg: !!A.neg, desc: cand?.desc || agent?.desc || 'anyone', keys: thingKeys(cand), agentId: agent?.p?.id || null,
    motion: motionOf(ctx.lex, A.verb), anyStuff: !!cand?.mat && !!A.patient && !narrowed(A.patient), source: A.source ? resolve(ctx, A.source, A.baseAction) : null,
    active, subj, subjKeys: contactKeys(subj, A.agent), objKeys: contactKeys(cand, A.patient), goalKeys: contactKeys(goal, A.goal), np: A.patient };
}
export function bindCondition(ctx, A) {
  const kind = verbKind(ctx.lex, A.verb);
  let cand = A.patient ? resolve(ctx, A.patient, A.baseAction) : null;
  if (cand && cand.type === 'none') return { why: cand.why };
  let agent = A.agent ? resolve(ctx, A.agent, A.baseAction) : null;
  if (agent && agent.type === 'none') return { why: agent.why };
  let goal = A.goal ? resolve(ctx, A.goal, A.baseAction) : null;
  if (!cand && !agent && !A.verb) return { why: 'The si-clause names nothing that can happen.' };
  const wide = { cand: !!cand && !narrowed(A.patient), agent: !!agent && !narrowed(A.agent), goal: !!goal && !narrowed(A.goal) };
  if (wide.cand) cand = { ...cand, desc: anyDesc(A.patient, cand) };
  if (wide.agent) agent = { ...agent, desc: anyDesc(A.agent, agent) };
  if (wide.goal) goal = { ...goal, desc: anyDesc(A.goal, goal) };
  const b = shape(ctx, A, cand, agent, goal, kind);
  if (wide.cand || wide.agent || wide.goal) { b.wide = wide; b.A = A; }
  return b;
}
/** Each reading of a ward whose nouns mean any such thing, as the world is now (looked for again every half second). */
function readings(b, ctx) {
  const now = ctx.time ?? 0;
  if (!b._seen || now - b._seenAt > 0.5 || now < b._seenAt) {
    const A = b.A, act = A.baseAction;
    const list = (on, np, one) => on ? everyOne(ctx, np, act) : [one];
    const out = [];
    for (const c of list(b.wide.cand, A.patient, b.cand)) for (const a of list(b.wide.agent, A.agent, b.agent)) for (const g of list(b.wide.goal, A.goal, b.goal)) {
      if (c && a && c.p && a.p && c.p.id === a.p.id && b.wide.cand && b.wide.agent) continue;     // one does it to another
      const r = shape(ctx, A, c, a, g, b.kind);
      r.key = [thingKeys(c).join(','), a?.p?.id || thingKeys(a).join(','), thingKeys(g).join(',')].join('|');
      out.push(r);
    }
    b._seen = out; b._seenAt = now;
  }
  for (const r of b._seen) { r.wardId = b.wardId; r.firedAt = b.firedAt; }
  return b._seen;
}
const OUTER = new Set(['caput', 'facies', 'frons', 'nasus', 'auris', 'oculus', 'os', 'labrum', 'mentum', 'collum', 'cervix', 'pectus', 'venter', 'tergum', 'umerus', 'bracchium', 'manus', 'digitus', 'crus', 'femur', 'genu', 'pes', 'capillus', 'cutis', 'tunica', 'vestis', 'unguis', 'latus']);
/** What contact with a thing looks like: its own keys, and for stuff named by its kind (lapis, terra, aqua) the kind. */
function contactKeys(c, np) {
  if (!c) return np ? ['m:' + np.lemma] : null;
  if (c.type === 'part') return c.nodes.some(n => OUTER.has(n.n)) ? ['p:' + c.p.id] : c.nodes.map(n => 'p:' + c.p.id + '/' + n.path);   // only the outside of a body is touched
  const k = thingKeys(c);
  if (['tile', 'stone', 'piece', 'fire'].includes(c.type) && np) k.push('m:' + np.lemma);
  if (c.type === 'stone') k.push('m:lapis');
  return k;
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
// ------------------------------------------------------------ motion, read from the definition
// A verb whose definition is the thing's own motion ("X movērī", or "sē … movēre") is watched as exactly that
// motion, clause by clause, with the rules of the basic words the player reads:
//   movērī              the thing moves (a body faster than a walk's start; a stuff while drops of it are in flight)
//   nōn                 it does not move
//   sicut X             it moves as X moves: in X's state of matter (a liquid moves as drops in flight, poured)
//   sursum / deōrsum    upward / downward;  celeriter fast;  retrō backward;  ante forward
//   X-ō (a part)        by its own X: the part is whole, and it is what carries the body (on the ground, or leaving it upward)
//   per X (a gas)       through the air: nothing under it
//   ad O / in O         it is within O's range (rule 8) / inside O;   ab O / ex O   it moves away and is out of O's range
export function motionOf(lex, lemma) {
  const op = lex?.entries.get(lemma)?.defOp;
  if (!op || bare(op.v) !== 'moueo' || !(op.voice === 'pas' || op.obj?.slot === 'S')) return null;
  const pp = (ps) => (op.pps || []).filter(x => ps.includes(bare(x.p)));
  return { neg: !!op.neg, advs: (op.advs || []).map(bare), manner: op.manner?.l || null, by: op.abl?.l || null,
    via: pp(['per'])[0]?.a?.l || null, to: pp(['ad']).length > 0, into: pp(['in']).length > 0, from: pp(['ab', 'a', 'abs', 'ex', 'e']).length > 0,
    toSpeaker: pp(['ad']).some(x => x.a?.l === 'locutor') };
}
const FAST = 160, MOVING = 30;     // px/s
/** What of the thing is moving now: a list of { x, y, vx, vy, liquid, p }; [] if it is still; null if the world cannot tell. */
function movers(b, ctx) {
  const c = b.cand; if (!c) return null;
  const drops = ctx.liquids?.drops || [];
  const flying = (f) => drops.filter(d => !(d.delay > 0) && f(d)).map(d => ({ x: d.x, y: d.y, vx: d.vx, vy: d.vy, liquid: true }));
  const near = (d) => gapM(ctx, d, c) <= NEAR_M;
  // a stuff: its drops in flight (anywhere, for "any aqua"; near it, for this pool)
  if (c.mat && ['pool', 'tile'].includes(c.type)) return [...flying(d => d.mat === c.mat && (b.anyStuff || near(d))),
    ...(ctx.liquids?.moved || []).filter(m => m.mat === c.mat && (b.anyStuff || near(m))).map(m => ({ ...m, liquid: true }))];     // and a body of it running
  if (c.type === 'person' || c.type === 'part') {
    const p = ctx.persons.find(q => q.id === c.p.id) || c.p;
    // a liquid of the body moves when it leaves it: its drops, and the bleeding the body shows
    const liq = c.type === 'part' ? c.nodes.filter(n => ['liquid', 'gas'].includes(statusOf(n.n))) : [];
    if (liq.length) {
      const own = flying(d => liq.some(n => n.n === d.mat) && String(d.src || '').startsWith(p.id));
      if (!own.length && status(p.body).bleeding > 0) own.push({ x: p.x + 6, y: p.y + 22, vx: 0, vy: 60, liquid: true });
      return own;
    }
    if (c.type === 'part' && c.nodes.every(n => n.detached)) return null;
    const v = Math.hypot(p.vx || 0, p.vy || 0);
    return !p.body.dead && (v > MOVING || p.glide) ? [{ x: p.x + 6, y: p.y + 22, vx: p.vx || 0, vy: p.vy || 0, p }] : [];
  }
  if (c.type === 'piece') { const pc = ctx.debris?.list.find(q => q.group === c.group); if (!pc) return null; const at = ctx.debris.center(pc); return pc.sleep ? [] : [{ ...at, vx: pc.vx || 0, vy: pc.vy || 0 }]; }
  return null;
}
export function motionValue(b, ctx, M) {
  let ms = movers(b, ctx);
  if (ms === null) return null;
  const st = M.manner ? statusOf(M.manner) : null;
  ms = ms.filter(m => {
    if (st === 'liquid' && !m.liquid) return false;               // sicut aqua: as a liquid moves
    for (const a of M.advs) {
      if (a === 'sursum' && !(m.vy < -40)) return false;
      if (a === 'deorsum' && !(m.vy > 40)) return false;
      if (a === 'celeriter' && Math.hypot(m.vx, m.vy) < FAST) return false;
      if ((a === 'retro' || a === 'ante') && m.p && Math.sign(m.vx || 0) !== (a === 'ante' ? 1 : -1) * (m.p.face || 1)) return false;
    }
    if (M.by && m.p) {                                            // by its own part: whole, and carrying it
      const whole = partsNamed(m.p.body, M.by).some(n => !n.detached);
      if (!whole || !(m.p.onGround || m.vy < -40)) return false;
    }
    if (M.via && statusOf(M.via) === 'gas' && m.p && m.p.onGround) return false;
    const g = b.goal || (M.toSpeaker ? { type: 'person', p: ctx.caster } : null);
    if (M.to && g) { if (gapM(ctx, m, g) > NEAR_M) return false; }
    if (M.into && g) { const E = extentOf(ctx, g); if (m.x < E.x0 || m.x > E.x1 || m.y < E.y0 || m.y > E.y1) return false; }
    if (M.from && b.source) {
      if (gapM(ctx, m, b.source) <= NEAR_M) return false;
      const s = extentOf(ctx, b.source), sx = (s.x0 + s.x1) / 2, sy = (s.y0 + s.y1) / 2;
      if ((m.x - sx) * m.vx + (m.y - sy) * m.vy <= 0) return false;  // and going away
    }
    return true;
  });
  return M.neg ? ms.length === 0 : ms.length > 0;
}
/** States of the kinds of verb the world knows; null if this kind has none for this thing. */
const near = 3, far = 10, sight = 30;
function posOf(c, ctx) {
  if (!c) return null;
  if (c.p) { const p = ctx.persons.find(q => q.id === c.p.id) || c.p; return { x: p.x + 6, y: p.y + 22, p }; }
  if (c.door) return { x: c.door.px + 7, y: c.door.py + 23 };
  if (c.type === 'piece') { const pc = ctx.debris?.list.find(q => q.group === c.group); return pc ? ctx.debris.center(pc) : null; }
  if (c.type === 'stone' && c.from === 'pouch') return { x: ctx.caster.x + 6, y: ctx.caster.y + 22 };
  return c.pos || null;
}
const PXM = 16 / 0.5;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / PXM;
function clearLine(w, a, b) {
  const L = Math.hypot(b.x - a.x, b.y - a.y), n = Math.ceil(L / 6);
  for (let i = 1; i < n; i++) {
    const x = a.x + (b.x - a.x) * i / n, y = a.y + (b.y - a.y) * i / n;
    if (L * i / n < 10 || L * (n - i) / n < 10) continue;            // the tiles the eye and the thing stand in
    if (w.solid(Math.floor(x / 16), Math.floor(y / 16))) return false;
  }
  return true;
}
/** To see a thing is to have it on one's screen (target.js viewOf), with eyes to see it. */
function sees(p, target, ctx) {
  if (!p || p.body?.dead || (p.status?.blind || status(p.body).blind) >= 2 || !target) return false;
  return inView(ctx, p, target);
}
function kindValue(b, ctx) {
  const S = ctx.senses, w = ctx.world;
  const self = b.cand && ['person', 'part'].includes(b.cand.type) ? ctx.persons.find(q => q.id === b.cand.p.id) : b.agentId ? ctx.persons.find(q => q.id === b.agentId) : null;
  const p = (b.subj?.p && ctx.persons.find(q => q.id === b.subj.p.id)) || self;
  const st = p ? status(p.body) : null;
  const inTile = (q, dy) => { const x = Math.floor((q.x + 6) / 16), y = Math.floor((q.y + dy) / 16); return !!w.liquidAt?.(x, y); };     // in a body of any liquid
  switch (b.kind) {
    case 'die': if (!p && (b.cand?.tree || b.cand?.trees)) return (b.cand.trees || [b.cand.tree]).some(t => t.dead || !w.treeAlive(t)); return p ? !!p.body.dead : null;
    case 'live': return p ? !p.body.dead : null;
    case 'breathe': return p ? !p.body.dead && st.breath && !inTile(p, 6) : null;
    case 'bleed': return p ? st.bleeding > 0 : null;
    case 'go': return p ? !p.body.dead && (Math.hypot(p.vx || 0, p.vy || 0) > 30 || !!p.glide) : null;
    case 'sleep': return p ? (p.stunT || 0) > 0 : null;
    case 'drink': return p ? (p.events?.drink || 0) : null;       // a moment: when it last drank
    case 'blow': return p ? (p.events?.blow || 0) : null;
    case 'grow': return p ? (p.events?.grow || 0) : null;
    case 'wake': return p ? !p.body.dead && !((p.stunT || 0) > 0) : null;
    case 'stand': return p ? !p.body.dead && !(p.stunT > 0) && p.onGround && Math.abs(p.vx || 0) < 10 : null;
    case 'lie': return p ? !!p.body.dead || (p.stunT || 0) > 0 : null;
    case 'jump': return p ? !p.body.dead && st.legs > 0 && !p.onGround && (p.vy || 0) < -40 : null;     // up, by the legs
    case 'rise': return p ? !p.body.dead && !p.onGround && (p.vy || 0) < -40 : null;
    case 'walk': return p ? !p.body.dead && st.legs > 0 && p.onGround && Math.abs(p.vx || 0) > 30 : null;     // along, by the legs
    case 'descend': return p ? !p.onGround && (p.vy || 0) > 40 : null;
    case 'swim': return p ? inTile(p, 26) : null;
    case 'sink': return p ? inTile(p, 4) : null;
    case 'follow': {
      const mover = b.subj ? posOf(b.subj, ctx) : posOf(b.cand, ctx), who = (b.subj?.p || (!b.subj && b.cand?.p)) && ctx.persons.find(q => q.id === (b.subj?.p || b.cand.p).id);
      const to = b.subj && b.cand ? posOf(b.cand, ctx) : b.goal ? posOf(b.goal, ctx) : { x: ctx.caster.x + 6, y: ctx.caster.y + 22 };
      if (!mover || !to || !who) return null;
      return !who.body.dead && Math.abs(who.vx || 0) > 30 && dist(mover, to) < 8;
    }
    case 'hide': case 'appear': {
      const target = posOf(b.cand || b.subj, ctx); if (!target) return null;
      const seen = ctx.persons.some(q => q.id !== (b.cand || b.subj)?.p?.id && sees(q, target, ctx));
      return b.kind === 'hide' ? !seen : seen;
    }
    case 'still': return p ? !p.body.dead && Math.hypot(p.vx || 0, p.vy || 0) < 10 : null;
    case 'wet': return p ? inTile(p, 26) : null;
    case 'dry': return p ? !inTile(p, 26) : null;
    case 'ill': { if (!p) return null; let hurt = st.bleeding > 0; (function walk(n) { if (n.broken && !n.torn && n.n !== 'tunica' && n.n !== 'capillus') hurt = true; n.children.forEach(walk); })(p.body.root); return hurt; }
    case 'fly': return p ? !p.body.dead && !p.onGround : null;
    case 'laugh': { if (!p) return null; let l = !!p.body.laughing; (function walk(n) { if (n.does?.some(k => p.body.O[k]?.laugh) && n.broken) l = true; n.children.forEach(walk); })(p.body.root); return l; }
    case 'blind': return p ? st.blind >= 2 : null;
    case 'turn': return p ? (p.events?.turn || 0) : null;
    case 'rot': {
      if (b.cand?.tree || b.cand?.trees) return (b.cand.trees || [b.cand.tree]).some(t => t.dead || !w.treeAlive(t));
      return p ? !!p.body.dead : null;
    }
    case 'warm': {
      const at = posOf(b.cand || b.subj, ctx); if (!at) return null;
      if (p) { let f = false; (function walk(n) { if (n.burning > 0) f = true; n.children.forEach(walk); })(p.body.root); if (f) return true; }
      const tx = Math.floor(at.x / 16), ty = Math.floor(at.y / 16);
      for (let y = ty - 2; y <= ty + 2; y++) for (let x = tx - 2; x <= tx + 2; x++) if (w.in(x, y) && w.fire[y * W + x] > 0) return true;
      return false;
    }
    case 'shine': {
      const at = posOf(b.cand || b.subj, ctx); if (!at) return null;
      return (ctx.lights || []).some(l => Math.hypot(l.x - at.x, l.y - at.y) < 64);
    }
    case 'touch': case 'enter': {
      if (!S) return null;
      if (b.active && (b.subj || b.agent)) return S.touching(b.subjKeys, b.goalKeys || b.objKeys);
      if (b.active && !b.agent && !b.cand) return null;
      if (b.active && !b.agent) return S.touching(b.objKeys, b.goalKeys);      // "si hostis ad ianuam accedat"-like, or an intransitive touching
      return S.touching(null, b.objKeys);                                       // passive: anything but the ground touches it
    }
    case 'hit': {
      if (!self) return null;
      const by = b.subj?.p?.id;
      return by && self.lastHitBy !== by ? 0 : (self.events?.hit || 0);
    }
    case 'approach': case 'depart': case 'near': {
      const mover = b.subj ? posOf(b.subj, ctx) : posOf(b.cand, ctx);
      const to = b.goal ? posOf(b.goal, ctx) : b.subj && b.cand ? posOf(b.cand, ctx) : { x: ctx.caster.x + 6, y: ctx.caster.y + 22 };
      if (!mover || !to) return null;
      return b.kind === 'depart' ? dist(mover, to) > far : dist(mover, to) < near;
    }
    case 'see': {
      // "si hostis me videat": he sees me. "si videar": anyone sees me. "si hostem videam": I see him.
      const target = posOf(b.cand, ctx);
      if (b.subj) return sees(ctx.persons.find(q => q.id === b.subj.p?.id), target, ctx);
      return ctx.persons.some(q => q.id !== b.cand?.p?.id && sees(q, target, ctx));
    }
    case 'hear': {
      const listener = b.subj?.p ? ctx.persons.find(q => q.id === b.subj.p.id) : null;
      const speaker = b.cand?.p?.id;
      let t = 0;
      for (const d of ctx.deeds || []) {
        if (d.wardId || (speaker && d.by !== speaker) || d.x === undefined) continue;
        const ls = listener ? [listener] : ctx.persons.filter(q => q.id !== d.by);
        if (ls.some(q => !q.body.dead && status(q.body).deaf < 2 && Math.hypot(q.x - d.x, q.y - d.y) / PXM < sight)) t = Math.max(t, d.t);
      }
      return t;
    }
    case 'hold': {
      const holder = b.subj?.p || (b.active ? ctx.caster : null);
      if (!holder || holder.id !== ctx.caster.id) return null;           // only your own pouch is known to you
      const what = b.np?.lemma; return what ? (ctx.caster.inv?.[what] || 0) > 0 : null;
    }
    case 'take': case 'dig': case 'build': {
      const q = b.subj?.p ? ctx.persons.find(x => x.id === b.subj.p.id) : self;
      return q ? (q.events?.[b.kind] || 0) : null;
    }
  }
  return null;
}
export function conditionValue(b, ctx) {
  if (b.wide) {
    // any of them: the latest event among them, or true if it holds for any
    let v = false;
    for (const r of readings(b, ctx)) { const x = conditionValue(r, ctx); if (typeof x === 'number') v = Math.max(typeof v === 'number' ? v : 0, x); else if (x && typeof v !== 'number') v = true; }
    return v;
  }
  const d = b.verb ? deedValue(b, ctx) : 0;
  if (b.motion) {
    const v = motionValue(b, ctx, b.motion);
    if (v !== null) return !!v || (d > 0 && d > (b.firedAt ?? -1) && (ctx.time ?? 0) - d < 0.5);
  }
  if (b.kind) {
    const v = kindValue(b, ctx);
    // a state the world shows: true while it holds; a spell that does the verb counts for a moment
    if (v !== null) return typeof v === 'number' ? Math.max(v, d) : (!!v || (d > 0 && d > (b.firedAt ?? -1) && (ctx.time ?? 0) - d < 0.5));
  }
  const known = b.cand && b.act && SIMULATED.includes(b.act) ? stateValue(b, ctx) : null;
  if (known !== null && known !== false && known !== 0) return known;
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
  const b = ward.bound;
  if (b.wide && !b.neg) {
    // each thing it watches comes true on its own: the ward answers the one that did
    const was = ward.prevBy || {}, now = {};
    let hit = null;
    for (const r of readings(b, ctx)) {
      const x = conditionValue(r, ctx); now[r.key] = x;
      const p = was[r.key];
      const rose = typeof x === 'number' ? x > (p || 0) : (!!x && !p);
      if (rose && ward.prevBy && !hit) hit = r;
    }
    ward.prevBy = now;
    ward.prev = Object.values(now).some(x => !!x);
    if (hit) b.hit = hit;
    return !!hit;
  }
  const v = conditionValue(ward.bound, ctx);
  const prev = ward.prev;
  ward.prev = v;
  if (typeof v === 'number') return !ward.bound.neg && v > (prev || 0);
  return ward.bound.neg ? (prev && !v) : (!prev && v);
}
/** The things whose acts could set a ward off, as actor keys ("p:id", "g:group", "d:id", "t:id", "x:x,y");
 *  null when it watches stuff by its kind ("lapis", "aqua", "ignis") or nothing in particular: then any act may. */
export function watchedBy(ward, ctx) {
  const b = ward.bound, out = new Set(); let any = false;
  const add = (ks) => { for (const k of ks || []) { if (k.startsWith('m:') || k === 'fire' || !k.includes(':')) any = true; else out.add(k.split('/')[0]); } };
  for (const r of b.wide ? readings(b, ctx) : [b]) {
    add(r.keys); add(r.subjKeys); add(r.objKeys); add(r.goalKeys);
    if (r.agentId) out.add('p:' + r.agentId);
    if (r.subj?.p) out.add('p:' + r.subj.p.id);
  }
  return any || !out.size ? null : out;
}
/** For a ward that answers again while its condition holds: one of the things it watches for which it holds now. */
export function holdingNow(b, ctx) {
  if (!b.wide) return b;
  return readings(b, ctx).find(r => { const x = conditionValue(r, ctx); return typeof x === 'number' ? false : !!x; }) || null;
}
/** For a once-only check: is it true now? */
export function holdsNow(bound, ctx, now) {
  const v = conditionValue(bound, ctx);
  const t = typeof v === 'number' ? v > 0 && now - v < (b => b.act && SIMULATED.includes(b.act) && EVENT[b.act] ? RECENT : RECENT_DEED)(bound) : !!v;
  return bound.neg ? !t : t;
}
