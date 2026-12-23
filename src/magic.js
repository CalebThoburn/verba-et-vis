// The magic: a parsed intent becomes the cheapest physical event that makes the
// words true, and the caster pays exactly what that event costs in joules.
//   "ianua erepta est"      -> shear 2 hinges + the bolt, fling 31 kg  (~5.6 kJ of work)
//   "ianua clausa non est"  -> slide the bolt 3 cm, swing the door     (~5 J of work)
import { TILE, TILE_M, W, H, M, MAT, LIQUID_OF } from './world.js';
import { joined, massAt, kgText } from './links.js';
import { partsNamed, healCost, walk, layeredCost, regionOf, byPath, mendCost, failing, unmendable, status as bodyStatus, buildBody, sharedParts } from './body.js';
import { cmpHolds, resolve as resolveNP, rank as rankNP, refOf, doorCenter, personPos, inside as insideOf, extentOf, placeFit, inView, gapM, NEAR_M, stateMatch, wherePhrases, isWhere } from './target.js';

export const G = 9.81;
export const ETA = 0.25;                 // a body turns food into work at ~25%
export const PXM = TILE / TILE_M;        // pixels per metre
export const TILE_VOL = TILE_M ** 3;     // m^3 per tile
const C_LIGHT = 299792458;
const DOOR = { mass: 31.3, wood: 30, hingeBond: 1500, boltBond: 2000, slide: 0.03, friction: 6, inertia: (1 / 3) * 30 * 0.6 ** 2 };
const LIGHT_W = 40, LIGHT_S = 45;

const fmtJ = (j) => {
  if (!isFinite(j)) return '∞ J';
  const a = Math.abs(j);
  if (a >= 1e9) return j.toExponential(2).replace('e+', '×10^') + ' J';
  if (a >= 1e6) return (j / 1e6).toFixed(2) + ' MJ';
  if (a >= 1e3) return (j / 1e3).toFixed(2) + ' kJ';
  if (a >= 10) return j.toFixed(0) + ' J';
  return j.toFixed(2) + ' J';
};
export { fmtJ };

const center = (p) => ({ x: p.x + p.w / 2, y: p.y + p.h / 2 });
const distM = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / PXM;

/** The words, made true. The verb's definitions are tried in their order, and the magic does the one that costs
 *  least of those that can happen (data/definitiones.json: "aperire: aliquid ex ostio movere | aliquid in partes
 *  dividere" opens a door on its hinges, and cuts a stone open). A definition of several acts does them in turn. */
export function castSpell(ctx) {
  // the words may be read more than one way (latin.js: intent.readings). The first reading is done if it can happen
  // in the world; if it cannot, the next that can is done. Only when none can does the spell fail
  const first = castSpell0(ctx), alts = ctx.intent.readings || [];
  if (first.ok || !alts.length) return first;
  for (const r of alts) {
    const it = { ...ctx.intent, ...r, readings: null }, plan = castSpell0({ ...ctx, intent: it, _subjAt: null });
    if (!plan.ok) continue;
    const said = (n) => n ? n.name || n.lemma : '';
    plan.notes.unshift(`The words can be read two ways. Read first, ${first.notes.slice(-1)[0] || 'they cannot happen'}. So they are read the other way: ${r.agent ? `done by ${said(r.agent)}` : r.source ? `moved away from ${said(r.source)}` : 'the other reading'}.`);
    plan.intent = it;
    return plan;
  }
  return first;
}
function castSpell0(ctx) {
  const { intent, lex } = ctx;
  // a word the magic's own dictionary does not define: it will not guess
  const lemmas = [];
  const np = (n) => { for (let k = 0; n && k < 6; k++, n = n.poss) if (n.lemma && !n.self && !n.name && !n.you) lemmas.push(n.lemma); };
  [intent.patient, intent.agent, intent.means, intent.goal, intent.projectile, intent.source].forEach(np);
  if (intent.verb) lemmas.push(intent.verb);
  const undef = lemmas.find(l => lex.entries.get(l)?.undefined);
  if (undef) {
    const plan = { steps: [], fx: [], notes: [...intent.notes], targetDesc: '', targetPos: null, wardOf: null, ok: false, base: 0 };
    plan.notes.push(`"${lex.cite(undef)}" has no definition yet in the magic's own dictionary, so the magic will not guess what it means: the spell fizzles.`);
    return finish(plan, ctx);
  }
  const opts = intent.options;
  if (!opts || opts.length === 0 || intent.action === 'throw' || (opts.length === 1 && opts[0].length === 1)) return castAct(ctx);
  let best = null, first = null;
  for (const seq of opts) {
    const plan = castSeq(ctx, seq);
    first ||= plan;
    if (plan.ok && (!best || plan.total < best.total)) best = plan;
  }
  const pick = best || first;
  if (opts.length > 1) {
    const d = lex.official(intent.verb)?.d || [];
    const which = d[pick._opt];
    if (which) pick.notes.unshift(`"${lex.cite(intent.verb)}" is said ${d.length} ways: the magic does the one that can happen most easily: «${which}».`);
  }
  return pick;
}
function castSeq(ctx, seq) {
  const k = ctx.intent.options.indexOf(seq);
  const one = (act, extra = {}) => castAct({ ...ctx, optIndex: k, ...extra, intent: { ...ctx.intent, action: act } });
  const plan = one(seq[0]);
  // what follows is done to the same thing, already freed or broken: only its motion is paid again
  // a part of a body or a tree the first act tore loose is already gone with it: what follows would move the whole
  const t0 = resolve(ctx, ctx.intent.patient, seq[0]);
  if (t0 && ['part', 'treepart', 'tree', 'person'].includes(t0.type)) { plan._opt = k; return plan; }
  for (const act of seq.slice(1)) {
    if (!plan.ok) break;
    const p2 = one(act, { noWard: true });
    if (!p2.ok) continue;
    const moving = p2.steps.filter(x => /½mv²|mgh/.test(x.how || ''));
    if (!moving.length) continue;
    const J = moving.reduce((s, x) => s + x.J, 0);
    plan.steps.push(...moving);
    plan.base += J; plan.work += J;
    plan.total += (J / ETA) * plan.range * plan.fuzz;
    plan.fx.push(...p2.fx.filter(f => f.k === 'debris' || f.k === 'block' || (f.k === 'person' && f.op === 'vel')));
  }
  plan._opt = k;
  return plan;
}

/** A plural names every thing that fits the words best ("frange lapidēs", "movē ligna ad mē"): each is made so, and
 *  the cost is the sum. A singular names the one that fits best. */
function castAct(ctx) {
  const np = ctx.intent.patient, every = !!np?.mods?.includes('all');
  // "caput ēreptum est": is there such a thing? If one is in the world (of the owner the words name), the words are
  // true already and cost nothing; if none is, the magic makes one so: the one the words pick (ties: nearest)
  // "lapis in aquā est", "caput ēreptum sub arbore est": what is said of where it is, is part of what is said of it.
  // It is true if such a thing is there; if none is, the magic makes one so: it is given the state, then moved there
  const it0 = ctx.intent, where = (it0.such || it0.exist) && np && !np.self && !ctx.presetTarget ? wherePhrases(it0) : [];
  if ((it0.such || where.length) && np && !ctx.presetTarget) {
    const st = it0.such, word = it0.suchWord || it0.verb;
    const all = rankNP(ctx, np, st || 'use');
    const fits = all.filter(c => (it0.cmp ? cmpHolds(ctx, c, it0.cmp, all) : (!st || stateMatch(c, st, ctx) === true)) && where.every(w => isWhere(ctx, c, w)));
    const said = [st ? word : null, ...where.map(w => w.adv ? (it0.words || []).find(x => x.analyses?.some(a => a.pos === 'adv' && a.role === w.adv))?.word || w.adv : `${w.rel === 'away' ? 'away from' : w.rel === 'not-in' ? 'out of' : w.rel === 'at' ? 'at' : w.rel} ${w.np.name || (w.np.self ? 'you' : w.np.lemma)}`)].filter(Boolean).join(', ');
    if (fits.length >= (np.num === 'pl' ? 2 : 1)) {
      const plan = { steps: [], fx: [], notes: [...it0.notes, `${cap(fits[0].desc)} is ${said}: such ${/^[aeiou]/.test(np.lemma) ? 'an' : 'a'} ${np.lemma} is in the world, so the words are true already.`], targetDesc: fits[0].desc, targetPos: fits[0].pos, wardOf: null, ok: true, base: 0 };
      return finish(plan, ctx);
    }
    const note = `No ${np.lemma} ${np.poss ? `of ${np.poss.name || np.poss.lemma} ` : ''}is ${said}: to make the words true, the magic makes one so.`;
    if (!where.length) ctx = { ...ctx, intent: { ...it0, notes: [...it0.notes, note] } };
    else {
      // made so: the state first (a description castOne makes true), then carried where the words say
      const pl = where.find(w => !w.adv), adv = where.find(w => w.adv);
      const toPlace = pl ? (pl.rel === 'away' ? { source: { ...pl.np, rel: 'away' }, goal: null } : pl.rel === 'not-in' ? { source: { ...pl.np, rel: 'out' }, goal: null } : { goal: { ...pl.np, rel: pl.rel }, source: null })
        : adv.adv === 'near' ? { goal: { lemma: 'ego', self: true, pos: 'pron', num: 'sg', mods: [], desc: [], rel: 'at' }, source: null }
        : adv.adv === 'far' ? { source: { lemma: 'ego', self: true, pos: 'pron', num: 'sg', mods: [], desc: [], rel: 'away' }, goal: null } : { goal: null, source: null };
      const action = !pl && adv?.adv === 'up' ? 'raise' : !pl && adv?.adv === 'down' ? 'fall' : 'move';
      ctx = { ...ctx, intent: { ...it0, ...toPlace, at: null, with: null, action, exist: false, such: null, readings: null, patient: { ...np, desc: [...(np.desc || []), ...(st ? [st] : [])] }, notes: [...it0.notes, note] } };
    }
  }
  if (!ctx.presetTarget && np && (np.num === 'pl' || every) && !np.self && !['throw', 'create'].includes(ctx.intent.action) && ctx.intent.action) {
    // a block of tiles is many things: each tile is one of them ("ligna": every piece of wood, wall or plank)
    const all = rankNP(ctx, np, ctx.intent.action);
    // "omnēs": every one of them in sight (on the speaker's screen), up to 40; a plain plural: those that fit best
    const top = all[0]?.score, group = [], cap = every ? 40 : 12;
    for (const c of all) if ((every ? inView(ctx, ctx.caster, c.pos) && !(c.type === 'stone' && c.from === 'rock') : c.score >= top) && !group.some(d => sameThing(c, d)) && group.length < cap) group.push(c);
    if (every && !group.length) { const plan = { steps: [], fx: [], notes: [`"omnēs": there is no ${np.lemma} in sight.`], ok: false, base: 0 }; return finish(plan, ctx); }
    if (every && group.length === 1) return castOne({ ...ctx, presetTarget: group[0] });
    if (group.length > 1) {
      const plans = group.map(c => castOne({ ...ctx, presetTarget: c }));
      const ok = plans.filter(q => q.ok), use = ok.length ? ok : plans;
      const P = { ...use[0], steps: [], fx: [], notes: [], wardList: [] };
      for (const q of use) {
        P.steps.push(...q.steps.map(x => ({ ...x, what: `${q.targetDesc}: ${x.what}` })));
        P.fx.push(...q.fx);
        for (const n of q.notes) if (!P.notes.includes(n)) P.notes.push(n);
        for (const w of q.wardList || []) if (!P.wardList.includes(w)) P.wardList.push(w);
      }
      for (const k of ['base', 'ward', 'work', 'total']) P[k] = use.reduce((s, q) => s + (q[k] || 0), 0);
      P.ok = ok.length > 0;
      P.targetDesc = `${use.length} things: ${use.map(q => q.targetDesc).join(', ')}`;
      P.notes.unshift(every ? `"omnēs": every ${np.lemma} in sight, ${use.length} of them${group.length >= cap ? ' (no more than 40 at once)' : ''}${ok.length < plans.length ? `; ${plans.length - ok.length} could not be made so` : ''}.`
        : `"${np.lemma}" is plural: the words name ${use.length} of them${ok.length < plans.length ? ` (${plans.length - ok.length} could not be made so)` : ''}.`);
      return P;
    }
  }
  return castOne(ctx);
}
function castOne(ctx) {
  let { intent } = ctx; const { lex } = ctx;
  const plan = { steps: [], fx: [], notes: [...intent.notes], targetDesc: '', targetPos: null, wardOf: null, ok: true };
  const say = (m) => plan.notes.push(m);
  if (intent.words.some(w => w.via === 'unknown')) { plan.ok = false; plan.base = 0; say('The magic will not act on a word it does not know: the spell fizzles.'); return finish(plan, ctx); }
  // "posse" is a basic word: to be able is to have whole what the act is done with
  if (intent.frame && bareF(intent.frame) === 'possum' && lex.official('possum')?.basic) return ableAct(ctx, plan);
  // "dicere" and "sentire" are basic acts: the magic gives the doer what it needs to do them (a tongue, an eye)
  if (intent.action === 'speak' || intent.action === 'sense') {
    const doerNp = intent.agent || intent.patient || { self: true, lemma: 'ego' };
    const doer = doerNp.self && !intent.agent && !intent.patient ? { type: 'person', p: ctx.caster, desc: 'you' } : resolve(ctx, doerNp, 'use');
    const step = (what, J, how) => plan.steps.push({ what, J, how });
    if (doer.type === 'none') createThing(ctx, doerNp, 'create', step, plan);
    const d = doer.type === 'none' ? { type: 'piece', desc: `the new ${doerNp.lemma}` } : doer;
    const realm = intent.action === 'speak' ? 'speech' : 'sense';
    if (plan.ok && enableDoer(ctx, d, DOER_KIND[intent.verb] || null, realm, step, plan)) {
      plan.targetDesc = d.desc; plan.targetPos = d.pos || plan.targetPos;
      if (intent.action === 'speak') step(`shake the air as a voice does, for a breath`, 2, '≈ 1 W of sound and breath × 2 s');
      plan.base = plan.steps.reduce((s, x) => s + x.J, 0);
      return finish(plan, ctx);
    }
    // it cannot be given what speaks or senses: the magic does the work itself, from where it is
    plan.ok = true; plan.targetDesc = d.desc; plan.targetPos = d.pos || plan.targetPos;
    if (intent.action === 'speak') { step(`shake the air where ${d.desc || 'it'} is, as a voice does`, 4, '≈ 1 W of sound × 2 s, doubled: no throat to help'); say(`${cap(d.desc || 'it')} cannot be given a voice: the magic makes the sound from it.`); }
    else say(`${cap(d.desc || 'it')} cannot be given senses: what it would sense, the magic notes for it.`);
    plan.base = plan.steps.reduce((s, x) => s + x.J, 0);
    return finish(plan, ctx);
  }
  if (!intent.action) {
    plan.ok = false; plan.base = 0;
    const v = intent.verb && lex.entries.get(intent.verb);
    const why = {
      mind: 'is a working of the mind. The magic moves matter and spends energy; it does not reach into a will or a thought',
      speech: 'is done with words and meaning, not with force: the magic does not speak for you or make anyone believe',
      dealings: 'is a dealing between people (giving, ruling, helping, owing): no force of the magic makes it so',
      sense: 'is a sense at work: the magic does not see or hear for anyone. A ward can watch for it ("si ... videat, ...")',
      body: 'is something a living body does of itself: the magic can only do to a body what force does to it',
      shape: 'reshapes, measures or orders a thing: a craft the magic does not have; name the force instead (break it, join it, move it, heat it)',
      relation: 'says how things are or stand to each other, not something done to them: there is nothing for the magic to do',
    }[v?.realm];
    const doerNp = intent.agent || intent.patient;
    if (v && doerNp && ['sense', 'speech', 'body', 'mind'].includes(v.realm)) {
      const kind = DOER_KIND[intent.verb] || null;
      const doer = resolve(ctx, doerNp, 'use');
      const step = (what, J, how) => plan.steps.push({ what, J, how });
      plan.ok = true;
      if (doer.type === 'none') createThing(ctx, doerNp, 'create', step, plan);
      const d = doer.type === 'none' ? { type: 'piece', desc: `the new ${doerNp.lemma}` } : doer;
      if (enableDoer(ctx, d, kind, v.realm, step, plan)) {
        plan.targetDesc = d.desc; plan.targetPos = d.pos || plan.targetPos;
        plan.notes.push(`"${lex.cite(intent.verb)}" (${lex.brief(intent.verb)}): the magic gives ${d.desc} what it needs to do it.`);
        plan.base = plan.steps.reduce((s, x) => s + x.J, 0);
        return finish(plan, ctx);
      }
      plan.ok = false; plan.steps = []; plan.fx = [];
    }
    if (v && why) say(`"${lex.cite(intent.verb)}" (${lex.brief(intent.verb)}) ${why}. Nothing happens.`);
    else if (v && v.wide) say(`The magic knows "${lex.cite(intent.verb)}" (${lex.brief(intent.verb)}), from Pliny's own words, but not yet what it does in the world: nothing happens.`);
    return finish(plan, ctx);
  }
  if (intent.action === 'nothing') { plan.base = 0; say('Nothing happens.'); return finish(plan, ctx); }

  const strength = intent.adverbs.includes('strong') || intent.patient?.mods?.includes('strong') ? 'strong'
    : intent.adverbs.includes('gentle') || intent.patient?.mods?.includes('weak') ? 'gentle' : 'normal';
  const speed = intent.adverbs.includes('fast') ? 40 : intent.adverbs.includes('gentle') ? 12 : 25;
  const step = (what, J, how) => plan.steps.push({ what, J, how });

  // ---- throwing is special: a projectile and a target ----
  if (intent.action === 'throw') return throwSpell(ctx, plan, step, speed);
  if (intent.action === 'blow') return blowSpell(ctx, plan, step);
  if (intent.action === 'drink') return drinkSpell(ctx, plan, step);

  // a verb whose definition names what it makes ("pullulāre: germina ex sē facere"): that is made, of the one the
  // verb is said of and where it is ("arbor pullulet": buds, from the tree)
  const vE = lex.entries.get(intent.verb);
  if (intent.action === 'create' && vE?.objKind && intent.patient && !ctx.presetTarget) {
    const from = resolve(ctx, intent.patient, 'use');
    if (from && from.type !== 'none') {
      // out of itself ("ex sē"): its own matter is reshaped into what is made, as much of it as that weighs
      const mk = makeup(ctx, vE.objKind), kg = mk.leaves.reduce((s, l) => s + l.kg, 0) || 0.01, own = stuffOf(ctx, from);
      say(`"${lex.cite(intent.verb)}" makes ${vE.objKind}, out of ${from.desc} itself.`);
      step(`reshape ${kgs(kg)} of ${from.desc}'s own ${own} into ${vE.objKind}`, bondsOf(ctx, own, kg, true) * 2, 'its bonds taken apart and joined again');
      const at = from.pos || ctx.cursor, id = `mk${Math.random().toString(36).slice(2, 8)}`;
      plan.fx.push({ k: 'spawn', id, n: vE.objKind, mat: mk.mat || own, mass: kg, x: at.x, y: at.y - 6, len: 3, color: mk.color || ctx.world.mats[mk.mat || own]?.color });
      plan.targetDesc = from.desc; plan.targetPos = from.pos; plan.base = plan.ok ? plan.steps.reduce((s, x) => s + x.J, 0) : 0; return finish(plan, ctx);
    }
  }
  let t = ctx.presetTarget ? refresh(ctx, ctx.presetTarget) : resolve(ctx, intent.patient, intent.action);
  // "cor simulacrī" when the simulacrum has no heart: the words name it, so the magic makes it, in its body
  if ((!t || t.type === 'none') && intent.patient?.poss && intent.action !== 'create') t = regrowPart(ctx, intent.patient, step, plan) || t;
  // "ambulā", "salī" with no one named: the speaker's own legs (harmless, unlike "dormī")
  if ((!t || t.type === 'none') && !intent.patient && !intent.agent && ['walk', 'jump'].includes(intent.action)) {
    t = { type: 'person', p: ctx.caster, pos: center(ctx.caster), desc: 'yourself' }; say('No one is named: it is the speaker who goes.');
  }
  // "lapis est": that it is. If it is, the words are true already
  if (intent.exist && t && t.type !== 'none') { plan.targetDesc = t.desc; plan.targetPos = t.pos; plan.base = 0; say(`${cap(t.desc)} is here: the words are already true.`); return finish(plan, ctx); }
  // "canis est lapis" with no dog: what the words say there is, is made, as what they say it is
  if (intent.action === 'become' && (!t || t.type === 'none') && intent.into) {
    say(`There is no ${intent.patient?.lemma || 'such thing'}: the magic makes it, and makes it ${intent.into.lemma}.`);
    createThing(ctx, { lemma: intent.into.lemma }, 'create', step, plan);
    plan.base = plan.steps.reduce((s, x) => s + x.J, 0); return finish(plan, ctx);
  }
  if (!t || t.type === 'none') {
    const np = intent.patient, e = np && lex.entries.get(np.lemma);
    if (np && np.pos !== 'dem' && (!np.poss || resolve(ctx, np.poss, 'use').type !== 'none') && e && e.absent !== 'abstract' && (e.ref || e.absent === 'thing' || e.pos === 'N')) {
      createThing(ctx, np, intent.action, step, plan);
      plan.base = plan.ok ? plan.steps.reduce((s, x) => s + x.J, 0) : 0;
      return finish(plan, ctx);
    }
    plan.base = 0; plan.ok = false;
    if (!np && intent.verb) say(`"${lex.cite(intent.verb)}": who or what? The words name no one. Name it in the sentence ("dormiat Durza"), or call it by name ("Durza, dormī").`);
    else say(t?.why || 'The words find nothing in the world to act upon.');
    return finish(plan, ctx);
  }
  // An adjective or participle that says what state the thing is in ("arborem mortuam", "caput ēreptum") is part of
  // what the words say. Ranking prefers a thing that is so already (target.js); if none is, the magic makes the chosen
  // one so first, and charges for it. Comparisons (the biggest, the nearest), stuff and colour only choose
  const COMPARE = ['size+', 'size-', 'far', 'near', 'raise', 'fall', 'right', 'left'];      // which one is meant, not a change to make
  for (const st of intent.patient?.desc || []) {
    if (COMPARE.includes(st) || st.includes(':') || st === intent.action || stateMatch(t, st) !== false) continue;
    const by = (intent.words || []).find(w => w.analyses?.some(an => (an.verb && lex.entries.get(an.verb)?.act === st) || lex.entries.get(an.lemma)?.state === st));
    const word = by?.word || st, byA = by?.analyses.find(an => (an.verb && lex.entries.get(an.verb)?.act === st) || lex.entries.get(an.lemma)?.state === st);
    if (st === 'detach' && t.type === 'part' && ['move', 'push', 'pull', 'raise', 'fall', 'throw'].includes(intent.action)) {
      // torn away and moved: it is torn from its body and goes by itself (placeAct tears the joint)
      say(`${cap(t.desc)} is not ${word}: to make the words true, the magic first tears it away.`);
      ctx = { ...ctx, intent: { ...intent, tearFirst: true, fromHolder: !intent.goal && !intent.source ? intent.fromHolder || 'away' : intent.fromHolder } }; intent = ctx.intent;
      continue;
    }
    const sub = castOne({ ...ctx, presetTarget: t, intent: { ...intent, verb: byA?.verb || byA?.lemma || intent.verb, action: st, patient: { ...intent.patient, desc: [] }, goal: null, source: null, agent: null, means: null, fromHolder: null, readings: null, such: null, exist: false, notes: [] } });
    if (!sub.ok) { say(`${cap(t.desc)} is not ${word}, and the magic cannot make it so: it acts on it as it is.`); continue; }
    say(`${cap(t.desc)} is not ${word}: to make the words true, the magic first makes it so.`);
    plan.steps.push(...sub.steps.map(x => ({ ...x, what: `first, ${x.what}` }))); plan.fx.push(...sub.fx);
    if (sub.wardOf) plan.wardOf = sub.wardOf;
  }
  plan.targetDesc = t.desc; plan.targetPos = t.pos; plan.target = t;
  const act = intent.action;
  // a liquid or a gas moved out of a body, or into one: what the body holds changes (contentsAct)
  if (!ctx.presetTarget?.noContents && contentsAct(ctx, t, act, step, plan)) { plan.base = plan.steps.reduce((s, x) => s + x.J, 0); return finish(plan, ctx); }

  // ---- an agent ("lapis, aperi ianuam") or a means ("aperi ianuam lapide") does the work physically
  const inp = intent.agent || intent.means;
  let I = null;
  if (inp && !inp.self) {
    // the doer is not the target itself; but a body may be the doer to itself or its own part ("caput ā Simulācrō movētur")
    I = resolve(ctx, inp, 'use', { exclude: (c) => sameThing(c, t) && c.type !== 'person' });
    if (!I || I.type === 'none') {
      const e = lex.entries.get(inp.lemma);
      if (!e || e.absent === 'abstract' || inp.pos === 'dem' || inp.name) { plan.base = 0; plan.ok = false; say(`${intent.agent ? 'The one you call' : 'The means you name'}: ${I?.why || 'nothing answers'}`); return finish(plan, ctx); }
      // the doer is not here: make it beside the target, then let it act
      const sub = { ...plan, steps: [], fx: [], notes: [] }, at = t.pos || ctx.cursor;
      createThing({ ...ctx, cursor: { x: at.x - 30, y: at.y } }, inp, 'create', (w, J, h) => sub.steps.push({ what: w, J, how: h }), sub);
      plan.steps.push(...sub.steps); plan.fx.push(...sub.fx); plan.notes.push(...sub.notes);
      const mk = sub.fx.find(f => f.k === 'spawn');
      I = mk ? { type: 'piece', group: mk.id, piece: { name: inp.lemma }, mat: mk.mat, mass: mk.mass, pos: { x: mk.x, y: mk.y }, desc: `the new ${inp.lemma}`, fresh: true } : null;
    }
    if (I?.type === 'person' && I.p === ctx.caster) I = null;
    // a body acting on a part of itself is no tool against it: the magic does the act, as the body would
    if (I && I.type === 'person' && t.p && I.p === t.p) { plan.notes.push(`${cap(I.desc)} acts on ${I.p === t.p && t.type === 'person' ? 'itself' : 'a part of itself'}: no tool is needed, the magic does it in its place.`); I = null; }
  }
  const o = { strength, speed, instrument: I ? instrumentOf(ctx, I) : null };
  if (I && !o.instrument) { const v = matterOf(ctx, I); o.instrument = { name: I.desc, mass: v.mass || 0, mat: v.mat || I.type, hard: 0, fire: I.type === 'fire', free: [], pos: I.pos || ctx.cursor, src: null }; }

  // "movē lapidem ad hostem", "saxum in aquam movētur": the thing is carried where the words say
  if (!o.instrument && (intent.goal || intent.source || intent.fromHolder) && (['move', 'push', 'pull', 'raise', 'fall'].includes(act) || (act === 'detach' && (intent.goal || intent.source || t.type !== 'part'))) && placeAct(ctx, t, step, plan, o)) { plan.base = plan.steps.reduce((s, x) => s + x.J, 0); if (!plan.steps.length && plan.ok) say('Nothing needs to change: the words are already true.'); return finish(plan, ctx); }
  if (['walk', 'jump'].includes(act) && t.type !== 'person') {
    if (t.type === 'part') { const q = { type: 'person', p: t.p, pos: personPos(ctx, t.p), desc: t.p === ctx.caster ? 'you' : t.p.name }; plan.notes.push(`${cap(t.desc)} is joined to ${q.desc === 'you' ? 'you' : q.desc}: the body is what walks.`); personAct(ctx, q, act, step, plan, o); }
    else forceWay(ctx, t, act, step, plan, o);
    plan.base = plan.steps.reduce((s, x) => s + x.J, 0); return finish(plan, ctx);
  }
  // moving moves whatever is joined: a head its body, a rooted tree the land (links.js). Nothing is torn free.
  if (!o.instrument && ['move', 'push', 'pull', 'raise', 'fall', 'turn'].includes(act) && moveJoined(ctx, t, act, step, plan, o)) { plan.base = plan.steps.reduce((s, x) => s + x.J, 0); return finish(plan, ctx); }
  // a broken part's work, done by the magic in its place: "sanguis meus fluat" when the heart is broken
  if (!o.instrument && officiumAct(ctx, t, act, step, plan)) { plan.base = plan.steps.reduce((s, x) => s + x.J, 0); return finish(plan, ctx); }
  if (act === 'flow' || act === 'stanch') { o.stanch = act === 'stanch'; const n0 = plan.notes.length; flowAct(ctx, t, step, plan, o); if (!plan.ok && !plan.steps.length) { plan.notes.length = n0; physical(ctx, t, act, step, plan, o); } plan.base = plan.steps.reduce((s, x) => s + x.J, 0); if (!plan.steps.length && plan.ok) say('Nothing needs to change: the words are already true.'); return finish(plan, ctx); }
  if (act === 'join') { joinAct(ctx, t, step, plan, o); plan.base = plan.steps.reduce((s, x) => s + x.J, 0); return finish(plan, ctx); }
  if (t.type === 'energy') { energyAct(ctx, t, act, step, plan); plan.base = plan.steps.reduce((s, x) => s + x.J, 0); return finish(plan, ctx); }
  if (act === 'paint') { paintAct(ctx, t, step, plan); plan.base = plan.steps.reduce((s, x) => s + x.J, 0); return finish(plan, ctx); }
  if (act === 'become') { becomeAct(ctx, t, step, plan); plan.base = plan.steps.reduce((s, x) => s + x.J, 0); return finish(plan, ctx); }
  if (act === 'grow') { growAct(ctx, t, step, plan, o); plan.base = plan.steps.reduce((s, x) => s + x.J, 0); return finish(plan, ctx); }
  if (act === 'wake') {
    if (t.type === 'person' || t.type === 'part') wakeAct(ctx, t.type === 'part' ? { type: 'person', p: t.p, pos: personPos(ctx, t.p), desc: t.p === ctx.caster ? 'yourself' : t.p.name } : t, step, plan, o);
    else { plan.notes.push(`${cap(t.desc)} never sensed: to be one who senses, it is given what senses.`); enableDoer(ctx, t, 'see', 'sense', step, plan); }
    plan.base = plan.steps.reduce((s, x) => s + x.J, 0); return finish(plan, ctx);
  }
  const handler = { pool: poolAct, air: airAct, door: doorAct, doorpart: doorPartAct, tile: tileAct, person: personAct, part: partAct, fire: fireAct, light: lightAct, stone: stoneAct, energy: energyAct, tree: treeAct, treepart: treePartAct, silva: silvaAct, piece: pieceAct }[t.type] || physical[t.type];
  if (o.instrument) {
    instrumentCast(ctx, t, act, step, plan, o, handler);
  } else {
    const n0 = plan.notes.length, s0 = plan.steps.length, f0 = plan.fx.length;
    handler(ctx, t, act, step, plan, o);
    if (!plan.ok && plan.steps.length === s0 && t.type !== 'energy' && !(t.type === 'person' && ['walk', 'jump'].includes(act))) {
      plan.notes.length = n0; plan.fx.length = f0;
      physical(ctx, t, act, step, plan, o);
    }
  }
  // the canon: a spell never fails. What the world's own ways could not do, the magic does by force
  if (!plan.ok && !plan.refFail) forceWay(ctx, t, act, step, plan, { ...o, instrument: null });
  plan.base = plan.steps.reduce((s, x) => s + x.J, 0);
  if (!plan.steps.length && plan.ok) say('Nothing needs to change: the words are already true.');
  return finish(plan, ctx);
}

// ------------------------------------------------------------ the work of the parts (body.js officia)
// Each part of a body does something for it (Plin. NH 11.37ff). When the part is broken, a spell that does that
// thing does it in the part's place, for a while, at the power the work takes: "sanguis meus fluat" drives the
// blood as the heart did; "spiritus intret in pulmonem meum" breathes as the lung did; "claudatur membrana" holds
// the brain's rent membrane shut. A ward ("si cor meum frangatur, sanguis meus fluat") keeps doing it.
const SUPPLY_S = 10;
/** A pool of a liquid (sanguis, aqua …): it has no bonds; it is moved by being thrown, broken by being scattered,
 *  heated until it boils away, and gathered by being moved somewhere. */
function poolAct(ctx, t, act, step, plan, o = {}) {
  const pl = t.pool, kg = pl.l * (ctx.world.mats[pl.mat]?.density || 1000) / 1000, at = { id: pl.id, x: pl.x, y: pl.y, mat: pl.mat };
  const props = ctx.world.mats[pl.mat] || { c: 3600, latent: 2.26e6 };
  const dir = Math.sign(pl.x - center(ctx.caster).x) || 1;
  switch (act) {
    case 'move': case 'push': case 'pull': case 'raise': case 'throw': case 'fall': case 'break': case 'dig': case 'strike': case 'detach': {
      const v = act === 'raise' ? 0 : 3, vy = act === 'raise' ? -Math.sqrt(2 * G * 1.8) : -2;
      const d = act === 'pull' ? -dir : dir;
      step(`${act === 'break' || act === 'dig' ? 'scatter' : act === 'raise' ? 'lift' : 'throw'} ${t.desc}`, 0.5 * kg * (v * v + vy * vy) + (act === 'raise' ? kg * G * 1.8 : 0), '½mv²: a liquid has no bonds');
      plan.fx.push({ k: 'pool', at, op: 'fling', vx: d * v * PXM, vy: vy * PXM });
      return;
    }
    case 'heat': case 'burn': case 'kill': case 'extinguish': {
      const J = kg * (props.c || 3600) * 80 + kg * (props.latent ? 2.26e6 : 2.26e6);
      step(`boil away ${t.desc}`, J, 'm·c·ΔT to 100 °C + m·L of boiling');
      plan.fx.push({ k: 'pool', at, op: 'boil' }); return;
    }
  }
  forceWay(ctx, t, act, step, plan, o);
}
const bareF = (l) => String(l || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/v/g, 'u').replace(/j/g, 'i').replace(/[²³⁴⁵⁶⁷⁸⁹]/g, '');
/** "Bromus ambulāre potest" (possum, a basic word): to be able to do an act is to have whole what it is done with.
 *  That is read from the definitions alone: the parts the act's own definition does it with (ambulāre is
 *  "crūribus movērī": the legs), and the parts whose work the act is (lingua: loquī). The act itself is not done.
 *  "nōn potest": those parts are made unable: broken. */
function ableAct(ctx, plan) {
  const { intent, lex } = ctx, D = lex.D || {}, v = bareF(intent.verb), say = (m) => plan.notes.push(m);
  plan.notes = plan.notes.filter(n => !/^"non" inverts the act/.test(n));        // "nōn posse" is unable, not the act undone
  const step = (what, J, how) => plan.steps.push({ what, J, how });
  const parts = new Set();
  for (const seq of D.verba?.[v]?.opts || []) for (const o of seq) { const a = o.op?.abl?.l; if (a && (D.does?.[a] || isBodyPart(ctx, a))) parts.add(a); }
  for (const [part, list] of Object.entries(D.does || {})) if (list.some(k => k.split(':')[0] === v)) parts.add(part);
  const doerNp = intent.agent || intent.patient || { self: true, lemma: 'ego' };
  const doer = doerNp.self && !intent.agent && !intent.patient ? { type: 'person', p: ctx.caster, pos: center(ctx.caster), desc: 'you' } : resolve(ctx, doerNp, 'use');
  const cite = lex.cite(intent.verb);
  if (!parts.size) {
    say(`The definition of "${cite}" names nothing it is done with: anything can be made to do it, so ${doer.desc || 'it'} is able already. The words are true.`);
    plan.base = 0; return finish(plan, ctx);
  }
  say(`"${cite}" is done with ${[...parts].join(', ')} (by its definition): to be able, ${doer.desc || 'it'} must have ${parts.size > 1 ? 'them' : 'it'} whole.`);
  if (doer.type === 'none') createThing(ctx, doerNp, 'create', step, plan);
  const d = doer.type === 'none' ? { type: 'piece', desc: `the new ${doerNp.lemma}` } : doer;
  plan.targetDesc = d.desc; plan.targetPos = d.pos || plan.targetPos;
  const homo = ctx.comp?.things?.homo, count = (n) => { let k = 0; const f = (x) => { for (const q of x.parts || []) { if (q.n === n) k += q.count || 1; f(q); } }; if (homo) f(homo); return Math.max(1, k); };
  const need = [...parts].flatMap(n => Array(count(n)).fill(n));
  if (intent.neg) {
    // unable: what it is done with is broken
    if (d.type !== 'person') { say(`${cap(d.desc)} has no ${[...parts].join(', ')}: it is unable already.`); plan.base = 0; return finish(plan, ctx); }
    for (const n of parts) { const pt = resolve(ctx, { lemma: n, pos: 'noun', num: 'pl', mods: [], desc: [], poss: doerNp }, 'break'); if (pt.type !== 'none') partAct(ctx, pt, 'break', step, plan, {}); }
  } else enableDoer(ctx, d, null, null, step, plan, need);
  plan.base = plan.steps.reduce((s, x) => s + x.J, 0);
  return finish(plan, ctx);
}
const isBodyPart = (ctx, n) => { let hit = false; const f = (x) => { for (const q of x.parts || []) { if (q.n === n) hit = true; f(q); } }; if (ctx.comp?.things?.homo) f(ctx.comp.things.homo); return hit; };
const DOER_KIND = { uideo: 'see', aspicio: 'see', specto: 'see', cerno: 'see', audio: 'hear', loquor: 'speak', dico: 'speak', clamo: 'speak', canto: 'speak', cano: 'speak', spiro: 'breathe', respiro: 'breathe', uiuo: 'live', rideo: 'laugh', dormio: 'sleep', uigilo: 'wake', expergiscor: 'wake' };
/** What the spell's words come to in basic acts (data/definitiones.json), with "aliquid" made the thing named. */
function spellOps(ctx) {
  const D = ctx.lex.D, v = ctx.intent.verb && bareL(ctx.intent.verb);
  if (!D || !v) return [];
  const opts = D.basic[v] ? [[{ op: { v, obj: { slot: 'O' } } }]] : D.verba[v]?.opts || [];
  const O = ctx.intent.patient?.lemma ? bareL(ctx.intent.patient.lemma) : null;
  return (opts[ctx.optIndex || 0] || opts[0] || []).map(x => ({ v: x.op.v, obj: x.op.obj?.slot ? O : x.op.obj?.l || null, to: (x.op.pps || []).map(p => p.a?.l).filter(Boolean) }));
}
const bareL = (l) => String(l || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/j/g, 'i').replace(/v/g, 'u').replace(/[²³⁴⁵⁶⁷⁸⁹]/g, '');
/** Is this lemma the thing named, or a kind of it (spiritus is aer)? */
function isA(D, l, want) { for (let k = 0, x = l; x && k < 20; k++, x = D?.genus?.[x]) if (x === want) return true; return false; }
function officiumAct(ctx, t, act, step, plan) {
  let p = null, nodes = [];
  if (t.type === 'part') { p = t.p; nodes = t.nodes; }
  else if (t.type === 'air') {
    const g = ctx.intent.goal ? resolve(ctx, ctx.intent.goal, act) : null;
    if (!g || (g.type !== 'part' && g.type !== 'person')) return false;
    p = g.p; nodes = g.nodes || [];
  } else return false;
  if (p.body.dead && !ctx.rescue) return false;
  const D = ctx.lex.D, ops = spellOps(ctx);
  const within = (o) => nodes.some(n => o.nodes.includes(n) || (o.region && (n === o.region || n.path.startsWith(o.region.path + '/'))));
  // a broken part's work is done by the magic when the spell does that work (its definition comes to the same basic
  // act: "sanguis meus fluat" moves the blood as the heart's "sanguinem per venas rigat" does), or when the spell
  // moves or holds together the broken part itself ("claudatur membrana mea", "moveatur crus meum")
  const fails = failing(p.body).filter(o => o.def.magic && (
    o.def.magic.match.some(m => ops.some(op => op.v === m.v && op.obj && m.obj && isA(D, op.obj, m.obj)) && (!o.region || within(o)))
    || (ops.some(op => op.v === 'iungo' || (op.v === 'moueo' && !op.to.includes('ostium'))) && within(o))));
  if (!fails.length) return false;
  plan.wardOf = p;
  const now = ctx.time ?? 0;
  for (const o of fails) {
    const m = o.def.magic, who = (o.nodes.find(x => x.broken || x.torn) || o.nodes[0]).n, fn = o.def.fnOf?.[bareL(who)] || o.def.en;
    const cite = o.def.cite ? `(Plin. ${o.def.cite})` : '';
    if (m.once) {
      step(`draw it out of the body, once: ${o.def.en}`, 0.05 * G * 0.5 + 0.5 * 0.05, 'mgh + ½mv²');
      plan.fx.push({ k: 'person', id: p.id, op: 'purge' });
      plan.notes.push(`The ${who} is broken: no longer «${fn}». The magic draws it out of the body, once and for good.${cite ? ' ' + cite : ''}`);
      continue;
    }
    const left = (p.body.supply[o.key] || 0) - now;
    if (left > 2) { plan.notes.push(`The magic is already doing the ${who}'s work («${fn}») for ${left.toFixed(0)} s more.`); continue; }
    step(`do the broken ${who}'s work for ${SUPPLY_S} s: «${fn}»`, m.W * SUPPLY_S, `${m.W} W × ${SUPPLY_S} s`);
    plan.fx.push({ k: 'person', id: p.id, op: 'supply', of: o.key, s: SUPPLY_S });
    plan.notes.push(`The ${who} is broken, so no longer by itself «${fn}»: the magic does it instead${o.region ? ` for the ${o.region.n}` : ''}.${cite ? ' ' + cite : ''}`);
  }
  return true;
}
/** The air: what a spell does to it when it is not doing a lung's work. */
function airAct(ctx, t, act, step, plan) {
  const kg = 1.2;                                         // a cubic metre of air
  if (['push', 'pull', 'move', 'raise', 'flow', 'throw'].includes(act)) { step('drive a cubic metre of air at 10 m/s', 0.5 * kg * 100, '½mv²'); plan.notes.push('A gust of wind blows, and nothing more: say where it goes ("in pulmonem meum") to breathe with it.'); return; }
  if (act === 'heat') { step('warm a cubic metre of air by 30 °C', kg * 1005 * 30, 'm·c·ΔT'); return; }
  if (act === 'cool' || act === 'freeze') { step('chill a cubic metre of air by 30 °C', kg * 1005 * 30, 'm·c·ΔT'); return; }
  if (act === 'light') { lightOn(ctx, plan, step, t.pos); return; }
  plan.ok = false; plan.notes.push(`The air cannot be made to "${act}".`);
}

/** A target bound earlier (by a ward) is looked at again as it is now: a part keeps its path, a person their id. */
function refresh(ctx, t) {
  if (t.type === 'part') { const p = ctx.persons.find(q => q.id === t.p.id) || t.p; const nodes = t.nodes.map(n => byPath(p.body, n.path)).filter(Boolean); return { ...t, p, nodes, pos: personPos(ctx, p) }; }
  if (t.type === 'person') { const p = ctx.persons.find(q => q.id === t.p.id) || t.p; return { ...t, p, pos: personPos(ctx, p) }; }
  return t;
}

// ------------------------------------------------------------ flowing ("fluat": what flows is a fluid, and it flows somewhere)
// Plin. 2.106: "amnes retro fluere"; 16.39.192: trees girdled to the pith so that their moisture flows out.
function flowAct(ctx, t, step, plan, o) {
  const w = ctx.world, I = o.instrument;
  const toward = ctx.intent.goal ? resolve(ctx, ctx.intent.goal, 'flow') : null;
  if (toward && toward.type === 'none') { plan.ok = false; plan.refFail = true; plan.notes.push(toward.why); return; }
  if (t.type === 'tile' && (w.mats[t.mat]?.fluid || t.liquid)) {
    const aim = toward?.pos || ctx.cursor;
    const back = ctx.intent.adverbs.includes('back') || !!ctx.intent.re;
    if (o.stanch) { plan.notes.push(`Standing ${t.mat} does not flow: there is nothing to stop.`); return; }
    const mass = w.mats[t.mat].density * TILE_VOL, v = 2;
    for (const q of t.tiles) {
      const from = { x: (q.x + .5) * TILE, y: (q.y + .5) * TILE }, dir = (back ? -1 : 1) * (Math.sign(aim.x - from.x) || 1);
      const rise = Math.max(0, (from.y - aim.y) / PXM);
      step(`set ${mass.toFixed(0)} kg of ${t.mat} flowing at ${v} m/s${rise > 0.1 ? `, ${rise.toFixed(1)} m uphill` : ''}`, 0.5 * mass * v * v + mass * G * rise, rise > 0.1 ? '½mv² + mgh: water does not climb by itself' : '½mv²');
      plan.fx.push({ k: 'pour', mat: t.mat, l: TILE_VOL * 1000 * (w.level?.(q.x, q.y) || 16) / 16, x: from.x, y: from.y, vx: dir * v * PXM, vy: rise > 0.1 ? -Math.sqrt(2 * G * rise) * PXM : 0, tiles: [q] });     // it runs as a liquid
    }
    return;
  }
  // a body's fluid flows when a channel of it is opened: the cheapest to reach
  if ((t.type === 'part' && t.nodes.some(n => flowPart(ctx, n.n))) || (t.type === 'person' && (o.stanch || ctx.intent.re))) {
    const p = t.p; plan.wardOf = p;
    // stop the flow: close every wound that bleeds (a torn-off limb bleeds until it is joined back)
    if (o.stanch) {
      const open = []; walk(p.body.root, x => { if (x.broken && (x.bleed > 0 || x.n === 'caro') && !x.torn) open.push(x); });
      const stumps = p.body.root.children.filter(r => r.detached);
      if (!open.length && !stumps.length) { plan.notes.push('No blood is flowing.'); return; }
      if (open.length) { const J = mendCost(p.body, open); step(`close ${open.length === 1 ? 'the open ' + open[0].n : open.length + ' bleeding wounds'}`, J, 'Σ bond energies of the opened tissue'); plan.fx.push({ k: 'person', id: p.id, op: 'mend', paths: open.map(x => x.path) }); }
      if (stumps.length) plan.notes.push(`The ${stumps[0].n} is torn off: it bleeds until it is joined back ("reiungatur").`);
      return;
    }
    // flow back: the blood that has run out is gathered and returned to the body it came from
    const back = ctx.intent.adverbs.includes('back') || !!ctx.intent.re;
    if (back) {
      if (toward && toward.type === 'person' && toward.p.id !== p.id) {
        // into another body: the magic opens a way and moves it, as a surgeon would
        const l = Math.min(0.5, Math.max(0, p.body.blood - 2.6)), kg = l * 1.06;
        if (l <= 0) { plan.notes.push(`${cap(t.desc)} has no blood left to give.`); return; }
        step(`draw ${l.toFixed(2)} L of blood from ${p === ctx.caster ? 'you' : p.name} into ${toward.desc}`, 2 * 50 + 0.5 * kg * 4 + kg * G, 'open a vein in each + ½mv² + mgh');
        plan.fx.push({ k: 'person', id: p.id, op: 'bleed', kg: l }, { k: 'person', id: toward.p.id, op: 'reflow', l });
        return;
      }
      const lost = Math.max(0, (p.body.fluidFull || 5) - p.body.blood);
      if (lost < 0.01) { plan.notes.push('No blood has been lost: there is none to flow back.'); return; }
      const kg = lost * 1.06;
      step(`gather ${lost.toFixed(2)} L of spilled blood and send it back in (1 m up, 2 m/s)`, kg * G * 1 + 0.5 * kg * 4, 'mgh + ½mv²');
      plan.fx.push({ k: 'person', id: p.id, op: 'reflow', l: lost });
      let open = 0; walk(p.body.root, x => { if (x.broken && (x.bleed > 0 || x.n === 'caro') && !x.torn) open++; });
      if (open || p.body.root.children.some(r => r.detached)) plan.notes.push('The wounds are still open: the blood keeps running out. Stop it with "desinat fluere".');
      return;
    }
    if (t.type === 'person') { plan.ok = false; plan.notes.push('Say what flows: "fluat sanguis ...".'); return; }
    const veins = partsNamed(p.body, 'vena');
    if (!veins.length) { plan.notes.push('Every vein is already open: the blood is flowing.'); return; }
    const opts = veins.map(n => I ? { n, ...layeredCost(p.body, n) } : { n, J: n.brk, path: [n] }).sort((a, b) => a.J - b.J);
    const c = opts[0];
    for (const q of c.path) step(`${q === c.n ? 'open a vein' : 'cut through the ' + q.n}${q === c.n ? ` in the ${regionOf(p.body, q)?.n || 'body'}` : ''}`, q.brk, q === c.n ? 'Plin. 11.37.219: the veins are the rivers of the blood' : 'bond energy');
    plan.fx.push({ k: 'person', id: p.id, op: 'break', paths: c.path.map(q => q.path), cause: `bled by ${ctx.caster.name}'s word` });
    return;
  }
  // a tree's moisture (a part of it that is a liquid, or a way for one) flows out when it is cut round into the pith
  if (t.type === 'treepart' && flowPart(ctx, t.sub)) {
    if (o.stanch) { plan.notes.push('The sap of a standing tree is not flowing out.'); return; }
    const tb = w.mats.arbor.break;
    step('cut a ring into the pith so the moisture runs out', 0.92 * tb / 12, 'Plin. 16.39.192: girdled into the pith, "ut omnis umor stantibus defluat"');
    plan.fx.push({ k: 'tree', id: t.tree.id, op: 'wither' });
    return;
  }
  plan.ok = false; plan.notes.push(`${t.desc} is not a fluid: it cannot flow.`);
}

// ------------------------------------------------------------ joining ("iunge", and "reiunge": join back to what it was joined to)
function joinAct(ctx, t, step, plan, o) {
  const re = !!ctx.intent.re, goal = ctx.intent.goal || ctx.intent.at;
  // joined to a thing that is no part of a body ("lapis iānuae haeret", "cor in iānuā haereat"): it is stuck fast to it
  if (goal && !re && (!(t.type === 'part' || t.piece?.path) || goal.self || !isBodyPartWord(ctx, goal.lemma))) {
    if (stickAct(ctx, t, goal, step, plan, o)) return;
  }
  // the torn-out part: either the bound part itself, or the loose piece of it lying somewhere
  let owner = null, node = null, piece = null;
  if (t.type === 'part') { owner = t.p; node = t.nodes[0]; }
  else if (t.type === 'piece' && t.piece.path) { owner = ctx.persons.find(p => p.id === t.piece.owner); node = owner && byPath(owner.body, t.piece.path); piece = t.piece; }
  else if (t.type === 'door' || t.type === 'doorpart') return (t.type === 'door' ? doorAct : doorPartAct)(ctx, t, 'repair', step, plan, o);
  else { plan.ok = false; plan.notes.push(`${t.desc} has nothing it could be joined to.`); return; }
  if (!owner || !node) { plan.ok = false; plan.notes.push('Whose is it? Nothing is left of the body it came from.'); return; }
  if (!node.detached) { plan.notes.push(`The ${node.n} is still joined where it belongs.`); return; }
  if (!piece && ctx.debris) piece = ctx.debris.list.find(q => q.owner === owner.id && (q.path === node.path || q.segs?.some(sg => sg.region === node.path)));
  const at = piece ? ctx.debris.center(piece) : personPos(ctx, owner);
  plan.wardOf = owner; plan.targetPos = at;
  const home = personPos(ctx, owner);
  const m = node.mass || 0.3;
  const carry = (to, who) => {
    const d = distM(at, to);
    if (d > 0.2) { step(`carry the ${node.n} ${d.toFixed(1)} m back to ${who}`, 0.5 * m * 16, '½mv² at 4 m/s'); const rise = (at.y - to.y) / PXM; if (rise > 0) step(`lift it ${rise.toFixed(1)} m`, m * G * rise, 'mgh'); }
  };
  const knit = Math.max(node.bond || 0, 2 * (node.brk || 30));
  const fxRejoin = () => { plan.fx.push({ k: 'person', id: owner.id, op: 'rejoin', path: node.path, cause: ctx.caster.name }); if (piece) plan.fx.push({ k: 'debris', group: piece.group, remove: true }); };
  // what it was joined to: the body it hung in, and the parts beside it
  const reg = regionOf(owner.body, node);
  const besideNames = new Set([...(reg ? [reg.n] : []), ...((reg && reg !== node) ? reg.children.map(c => c.n).concat(...reg.children.map(c => c.aka || [])) : ['homo'])]);
  if (re) {
    if (goal && !besideNames.has(goal.lemma) && goal.lemma !== 'homo' && !goal.self) { plan.ok = false; plan.notes.push(`The ${node.n} was never joined to a ${goal.lemma}: "re-" can only join it back to what it was joined to.`); return; }
    carry(home, owner === ctx.caster ? 'you' : owner.name);
    step(`knit the ${node.n} back to the ${goal?.lemma || (reg && reg !== node ? reg.n : 'body')} it was torn from`, knit, node.n === 'cor' ? 'Plin. 11.37.182: from the heart two great veins run out to the body' : 'bond energy of the joining');
    fxRejoin();
    return;
  }
  // without re-: joined to the nearest thing of that name, wherever that is
  if (!goal) { plan.ok = false; plan.notes.push(`Joined to what? Name it ("ad venam"), or say "re-" to join it back where it was.`); return; }
  let best = null, bd = Infinity;
  for (const p of ctx.persons) {
    const hits = partsNamed(p.body, goal.lemma);
    if (!hits.length) continue;
    const d = distM(at, personPos(ctx, p));
    if (d < bd) { bd = d; best = { p, n: hits.find(h => regionOf(p.body, h) === reg) || hits[0] }; }
  }
  if (!best) { plan.ok = false; plan.notes.push(`There is no ${goal.lemma} near the ${node.n} to join it to.`); return; }
  carry(personPos(ctx, best.p), best.p === ctx.caster ? 'you' : best.p.name);
  step(`join the ${node.n} to the nearest ${goal.lemma} (${best.p === owner ? 'its own' : best.p.name + "'s"})`, knit, 'bond energy of the joining');
  if (best.p === owner && regionOf(owner.body, best.n) === reg) { plan.notes.push(`The nearest ${goal.lemma} happens to be its own.`); fxRejoin(); return; }
  plan.notes.push(`The ${node.n} is joined to ${best.p === ctx.caster ? 'your' : best.p.name + "'s"} ${goal.lemma}, not to the body it came from: ${owner.name} gains nothing by it. ("re-" would have joined it back.)`);
  if (piece) plan.fx.push({ k: 'debris', group: piece.group, remove: true });
  plan.fx.push({ k: 'person', id: owner.id, op: 'lose', path: node.path });
}

function sameThing(a, b) {
  if (a.type !== b.type && !(a.type === 'part' && b.type === 'person') && !(a.type === 'person' && b.type === 'part')) return false;
  return (a.door && a.door === b.door) || (a.p && a.p === b.p) || (a.tree && a.tree === b.tree) || (a.group && a.group === b.group) || (a.tiles && b.tiles && a.tiles[0].x === b.tiles[0].x && a.tiles[0].y === b.tiles[0].y);
}

function finish(plan, ctx) {
  const { intent, caster } = ctx;
  const base = plan.base || 0;
  // every ward the act must break through: the patient's, and an agent's own if a person is made to act
  const wards = ctx.noWard ? [] : [...new Set([plan.wardOf, ...(plan.wards || [])].filter(p => p && p.id !== caster.id && p.ward > 0))];
  const ward = base > 0 ? wards.reduce((s, p) => s + p.ward, 0) : 0;
  const work = base + ward;
  const dist = Math.max(plan.targetPos ? distM(center(caster), plan.targetPos) : 0, plan.instrPos ? distM(center(caster), plan.instrPos) : 0);
  const range = 1 + dist / 20;
  const fuzz = 1 + 0.15 * (intent.fuzzy || 0);
  plan.ward = ward; plan.work = work; plan.dist = dist; plan.range = range; plan.fuzz = fuzz;
  plan.wardList = ward ? wards : [];
  plan.total = plan.selfFree ? work * range * fuzz : (work / ETA) * range * fuzz;
  if (ward) for (const p of wards) plan.fx.unshift({ k: 'person', id: p.id, op: 'ward', set: 0 });
  return plan;
}

// ------------------------------------------------------------ resolution (see target.js)
function resolve(ctx, np, act, opts) { return resolveNP(ctx, np, act, opts); }

// ------------------------------------------------------------ instruments and agents
// What a thing is as a tool: its mass, what it is made of, how hard, how it gets free, where it is.
function instrumentOf(ctx, I) {
  const T = instrumentOf0(ctx, I);
  if (!T || ['stone', 'fire'].includes(I.type)) return T;
  // what is wielded is all that is joined to it: nothing is torn free to make a tool of it
  const J = joined(ctx, I);
  if (J.land) return { ...T, free: divideFromLand(ctx, I), mass: I.type === 'tile' ? massOfThing(ctx, I) : T.mass, src: I.type === 'tile' ? { kind: 'tiles', tiles: I.tiles } : T.src, why: J.why, parted: true };
  return { ...T, free: [], mass: Math.max(T.mass, J.kg), why: J.why };
}
function instrumentOf0(ctx, I) {
  const mats = ctx.world.mats;
  const hardOf = (m) => mats[m]?.hard ?? 1;
  switch (I.type) {
    case 'tile': { const m = I.mat, pr = mats[m]; if (pr.fluid) return { name: m, mass: pr.density * TILE_VOL, mat: m, hard: 0, fluid: true, free: [], pos: I.pos, src: { kind: 'tile', x: I.tiles[0].x, y: I.tiles[0].y, m } };
      return { name: m, mass: pr.density * TILE_VOL, mat: m, hard: hardOf(m), free: [[`break ${(pr.density * TILE_VOL).toFixed(0)} kg of ${m} free of its neighbours`, pr.bond, 'bond energy']], pos: I.pos, src: { kind: 'tile', x: I.tiles[0].x, y: I.tiles[0].y, m } }; }
    case 'stone':
      if (I.from === 'pouch') return { name: 'stone', mass: 2, mat: 'saxum', hard: hardOf('saxum'), free: [], pos: I.pos, pouch: true, src: { kind: 'stone' } };
      return { name: 'stone', mass: 2, mat: 'saxum', hard: hardOf('saxum'), free: [['crack a 2 kg stone from the rock', 150, 'fracture energy']], pos: I.pos, src: { kind: 'stone' } };
    case 'piece': return { name: I.piece.name, mass: I.mass, mat: I.mat, hard: hardOf(I.mat === 'caro' ? 'caro' : I.mat), free: [], pos: I.pos, src: { kind: 'debris', group: I.group } };
    case 'door': { const d = I.door, free = [];
      if (d.attached) { for (let i = 0; i < d.hinges; i++) free.push([`tear hinge ${i + 1} out of the wall`, DOOR.hingeBond, 'shear']); if (d.locked && !d.open) free.push(['shear the bolt', DOOR.boltBond, 'shear']); }
      return { name: 'door', mass: DOOR.mass, mat: 'lignum', hard: hardOf('lignum'), free, pos: I.pos, src: { kind: 'door', id: d.id } }; }
    case 'person': return { name: I.p.name, mass: 70, mat: 'caro', hard: hardOf('caro'), free: [], pos: I.pos, person: I.p, src: { kind: 'person', id: I.p.id } };
    case 'part': { const reg = regionOf(I.p.body, I.nodes[0]); return { name: `${I.p.name}'s ${I.nodes[0].n}`, mass: 70, mat: 'caro', hard: hardOf('caro'), free: [], pos: I.pos, person: I.p, region: reg?.n, src: { kind: 'person', id: I.p.id } }; }
    case 'tree': { const t = I.tree, w = ctx.world, roots = w.treeTiles(t, 'radix');
      const all = ['radix', 'truncus', 'ramus', 'frons'].flatMap(pt => w.treeTiles(t, pt).map(q => ({ ...q, m: MAT[w.get(q.x, q.y)] })));
      const mass = all.reduce((s, q) => s + (mats[q.m]?.density || 0) * TILE_VOL * (q.m === 'frons' ? 0.1 : 1), 0);
      return { name: 'tree', mass, mat: 'lignum', hard: hardOf('arbor'), free: [[`tear ${roots.length} root tiles out of the soil`, roots.reduce((s, q) => s + (mats.radix.bond || 1200), 0), 'bond energy of root in earth']], pos: I.pos, src: { kind: 'tree', id: t.id, tiles: all } }; }
    case 'fire': return { name: 'fire', mass: 0, mat: 'ignis', hard: 0, fire: true, free: [], pos: I.pos, src: null };
    default: return null;
  }
}
const CONTACT = ['open', 'close', 'break', 'dig', 'detach', 'push', 'pull', 'move', 'raise', 'fall', 'kill', 'stop', 'strike'];
const SMASH = ['break', 'dig', 'detach', 'kill', 'fall'];

/** The thing is carried to the target, then made to do the act; the act costs what it costs through that thing. */
function instrumentCast(ctx, t, act, step, plan, o, handler) {
  const T = o.instrument, w = ctx.world;
  plan.instrPos = T.pos;
  if (T.person) plan.wards = [T.person];
  const name = T.name;
  // fire carries fire; water quenches; nothing else works at a distance
  if (!CONTACT.includes(act)) {
    if (T.fire && ['burn', 'heat'].includes(act)) { plan.notes.push('The fire is brought to it: kindling costs nothing more.'); const before = plan.fx.length; handler(ctx, t, act, () => {}, plan, { ...o, instrument: null }); return; }
    if (T.fluid && ['extinguish', 'cool'].includes(act)) { /* water carried to the fire, below */ }
    else {
      // it cannot do that by itself: the magic makes it able, carrying it there and working through it
      plan.notes.push(`${cap(name)} cannot ${act === 'heal' || act === 'repair' ? 'heal' : act} by itself: the magic makes it able, carrying it to ${t.desc} and doing the work through it.`);
      for (const [what, J, how] of T.free) step(what, J, how);
      if (T.mass) step(`carry ${name} (${T.mass.toFixed(T.mass < 10 ? 1 : 0)} kg) there`, 0.5 * T.mass * 9, '½mv² at 3 m/s');
      const f0 = plan.fx.length; handler(ctx, t, act, step, plan, { ...o, instrument: null });
      if (!plan.ok) { plan.ok = true; physical(ctx, t, act, step, plan, o); }
      return;
    }
  }
  // the way must be open
  const from = T.pos, to = t.pos;
  const bore = blocked(w, from, to, t, T) ? solidBetween(w, from, to, t, T) : [];
  if (bore.length) {
    plan.notes.push(`The way from ${name === 'tree' ? 'the tree' : 'the ' + name} to ${t.desc} is shut by solid ground: the magic bores through ${bore.length} tile${bore.length > 1 ? 's' : ''} of it.`);
    step(`bore a way through ${bore.length} tile${bore.length > 1 ? 's' : ''}`, bore.reduce((s, q) => s + (w.mats[q.m]?.break || 300), 0), 'fracture energy');
    bore.forEach(q => plan.fx.push({ k: 'shatter', x: q.x, y: q.y, m: q.m, drops: w.mats[q.m]?.drops || q.m }));
  }
  // 1. what it is joined to comes with it; what is one with the land is parted from it
  if (T.parted) plan.notes.push(`${cap(name)} is ${T.why}: the land cannot be moved, so the magic parts it from the land to wield it.`);
  for (const [what, J, how] of T.free) step(what, J, how);
  if (T.pouch) plan.fx.push({ k: 'inv', item: 'lapis', n: -1 });
  // 2. carry it
  const d = distM(from, to), v = o.speed >= 40 ? 10 : o.speed <= 12 ? 1.5 : 4;
  const rise = Math.max(0, (from.y - to.y) / PXM);
  if (T.mass > 0 && d > 0.3) {
    step(`carry ${T.person ? name : 'the ' + name} ${d.toFixed(1)} m (${T.mass.toFixed(T.mass < 10 ? 1 : 0)} kg at ${v} m/s)`, 0.5 * T.mass * v * v, '½mv² to set it moving');
    if (rise > 0.05) step(`lift it ${rise.toFixed(1)} m`, T.mass * G * rise, 'mgh');
  }
  // 3. the act itself, done by the thing
  const inner = [], innerFx = [];
  const sub = { ...plan, steps: inner, fx: innerFx, notes: plan.notes };
  handler(ctx, t, act, (what, J, how) => inner.push({ what, J, how }), sub, o);
  if (!sub.ok) { plan.ok = false; return; }
  if (sub.wardOf) plan.wardOf = sub.wardOf;
  const hardT = targetHardness(ctx, t);
  let eta = 0.9, why = 'lever and contact losses';
  if (SMASH.includes(act)) {
    eta = T.hard >= hardT ? 0.8 : Math.max(0.1, 0.8 * T.hard / Math.max(hardT, 0.01));
    why = T.hard >= hardT ? `${T.mat} (hardness ${T.hard}) is harder than ${t.desc} (${hardT}): 80% of the blow goes into it`
      : `${T.mat} (hardness ${T.hard}) is softer than ${t.desc} (${hardT}): only ${(eta * 100).toFixed(0)}% of the blow goes into it`;
  }
  for (const s of inner) step(`${s.what} — by ${T.person ? name : 'the ' + name}`, s.J / eta, `${s.how}; ÷ ${eta.toFixed(2)} (${why})`);
  // a softer thing breaks against a harder one; a person struck against a door is hurt by it
  const work = inner.reduce((s, x) => s + x.J, 0);
  if (SMASH.includes(act) && T.hard < hardT && work > 0) {
    if (T.person) innerFx.push({ k: 'person', id: T.person.id, op: 'impact', region: T.region || 'bracchium', J: work * (1 - eta), cause: `dashed against ${t.desc}` });
    else if (T.src?.kind === 'debris' || T.src?.kind === 'stone' || T.src?.kind === 'tile') innerFx.push({ k: 'shatterCarried' });
    plan.notes.push(`${T.person ? name : 'The ' + name} is softer than what it strikes${T.person ? ' and takes the blow back' : ' and breaks'}.`);
  }
  const dur = Math.max(0.35, Math.min(3, d / v));
  plan.fx.push({ k: 'carry', src: T.src, from, to, dur, by: ctx.caster.id, then: innerFx, track: trackOf(t) });
}
/** What a moved thing keeps after, if its goal can move: a body or a door. */
const trackOf = (c) => !c ? null : c.p && ['person', 'part', 'enemy', 'dummy'].includes(c.type) ? { kind: 'person', id: c.p.id } : c.type === 'door' && c.door ? { kind: 'door', id: c.door.id } : null;
const cap = (x) => x[0].toUpperCase() + x.slice(1);
// ------------------------------------------------------------ places: into, out of, onto, under, through
// "cor ex simulacrō in Bromum movētur": the heart is torn out of the one body, carried, and set in the other.
// Whatever holds the thing is undone (a body opened, the earth broken, roots torn), the thing is carried along a
// way bored open where it must be, and set where the preposition says: in it, beside it, on it, under it, before
// or behind it, across or through it, against it, between two things.

/** What holds the thing now, what freeing it costs, and what is carried. */
function holdOf(ctx, t, step, plan) {
  // a thing lodged inside another (not joined to it) must find its way out through what holds it
  if (t.type === 'piece' && t.piece?.inside && !t.piece.inside.on) {
    const k = insideOf(ctx, t), cause = `${ctx.caster.name}'s word`;
    if (k?.type === 'person') {
      const open = woundWay(k.p, k.region);
      for (const q of open) step(`force a way out through ${k.p === ctx.caster ? 'your' : k.p.name + "'s"} ${q.n}`, q.brk || 50, 'bond energy of what it breaks on the way');
      if (open.length) plan.fx.push({ k: 'person', id: k.p.id, op: 'break', paths: open.map(q => q.path), cause });
      plan.wardOf = k.p;
    } else if (k) step(`force a way out of ${k.desc}`, embedJ(ctx, k.mat || 'lignum', t.mass, t.mat), 'fracture energy of what it breaks on the way');
    return { name: t.piece.name, mass: t.mass || 1, src: { kind: 'debris', group: t.group }, organ: t.piece.path ? t.piece.name : null, from: t.pos, held: k };
  }
  // anything joined to it comes with it: a head brings its body, a stone stuck to a man brings the man
  const J = joined(ctx, t);
  if (J.person) {
    const p = J.person;
    if (t.type !== 'person') plan.notes.push(`${cap(t.desc)} is ${J.why}.`);
    if (p !== ctx.caster) plan.wardOf = p;
    return { name: p === ctx.caster ? 'yourself' : p.name, mass: J.kg, src: { kind: 'person', id: p.id }, person: p, from: t.pos, offset: { x: personPos(ctx, p).x - t.pos.x, y: personPos(ctx, p).y - t.pos.y }, held: null };
  }
  if (J.land) {
    plan.notes.push(`${cap(t.desc)} is ${J.why}. The land rests on the bottom of the world and cannot be moved, so the magic parts it from the land.`);
    for (const [what, J1, how] of divideFromLand(ctx, t)) step(what, J1, how);
    const kg = massOfThing(ctx, t);
    if (t.type === 'tile') return { name: t.mat, mass: kg, src: { kind: 'tiles', tiles: t.tiles }, from: t.pos, held: null, tiles: t.tiles };
    if (t.type === 'tree') { const tl = ['radix', 'truncus', 'ramus', 'frons'].flatMap(pt => ctx.world.treeTiles(t.tree, pt)); return { name: 'tree', mass: instrumentOf0(ctx, t).mass, src: { kind: 'tree', id: t.tree.id, tiles: tl }, from: t.pos, held: null }; }
    if (t.type === 'door' || t.type === 'doorpart') return { name: 'door', mass: DOOR.mass, src: { kind: 'door', id: t.door.id }, from: t.pos, held: null };
    if (t.type === 'piece') return { name: t.piece.name, mass: t.mass || 1, src: { kind: 'debris', group: t.group }, from: t.pos, held: null };
  }
  if (t.type === 'piece' && t.piece?.path) return { name: t.piece.name, mass: t.mass || 0.3, src: { kind: 'debris', group: t.group }, organ: t.piece.name, from: t.pos, held: null };
  if (t.type === 'stone') { if (t.from === 'pouch') plan.fx.push({ k: 'inv', item: 'lapis', n: -1 }); return { name: 'stone', mass: 2, src: { kind: 'stone' }, from: t.pos, held: null }; }
  if (t.type === 'piece') return { name: t.piece.name, mass: J.kg, src: { kind: 'debris', group: t.group }, from: t.pos, held: null };
  if (t.type === 'door') return { name: 'door', mass: J.kg, src: { kind: 'door', id: t.door.id }, from: t.pos, held: null };
  if (t.type === 'tile') { const all = massAt(ctx.world, t.tiles[0].x, t.tiles[0].y)?.tiles || t.tiles; return { name: t.mat, mass: J.kg, src: { kind: 'tiles', tiles: all }, from: t.pos, held: null, tiles: all }; }
  return null;
}
/** The layers between the skin and the inside of a body's region, the ones not broken yet. */
function woundWay(p, regionName) {
  const reg = p.body.root.children.find(r => r.n === (regionName || 'pectus') && !r.detached) || p.body.root.children.find(r => r.n === 'pectus');
  const out = [];
  for (let depth = 0; depth < 3; depth++) {
    const layer = []; walk(reg, x => { if (x !== reg && x.d === depth && !x.side && !x.fluid && !x.offpath && !x.broken && x.brk > 0) layer.push(x); });
    if (layer.length) out.push(layer.sort((a, b) => a.brk - b.brk)[0]);
  }
  return out;
}
/** Driving a thing into solid matter: the matter it displaces is broken. */
function embedJ(ctx, mat, mass, ownMat) {
  const mp = ctx.world.mats[mat] || {}, own = ctx.world.mats[ownMat] || {};
  const vol = (mass || 1) / (own.density || 1000), frac = Math.min(1, vol / TILE_VOL);
  return (mp.break || 300) * Math.max(0.05, frac);
}
/** The landmark a phrase names: one thing, or for "inter" the two that the thing is to be between. */
function landmark(ctx, np, t) {
  if (np.self) return { type: 'person', p: ctx.caster, pos: center(ctx.caster), desc: 'yourself' };
  if (np.rel === 'between') {
    const two = np.and ? [resolve(ctx, { ...np, and: null }, 'use', { exclude: (c) => sameThing(c, t) }), resolve(ctx, np.and, 'use', { exclude: (c) => sameThing(c, t) })].filter(c => c.type !== 'none')
      : rankNP(ctx, np, 'use', { exclude: (c) => sameThing(c, t) }).slice(0, 2);
    if (two.length < 2) return { type: 'none', why: `"inter" needs two things to be between: there is ${two.length ? 'only one' : 'none'}.` };
    return { type: 'pair', two, pos: { x: (two[0].pos.x + two[1].pos.x) / 2, y: Math.max(two[0].pos.y, two[1].pos.y) }, desc: `${two[0].desc} and ${two[1].desc}` };
  }
  // a body is the place its own parts come out of: only the very thing is not its own landmark
  return resolve(ctx, np, 'use', { exclude: (c) => c.type === t.type && sameThing(c, t) });
}
/** First open (not solid, not water) cell at or above a point: where a thing comes out of the ground or water. */
function surfaceAbove(w, pt) {
  let tx = Math.floor(pt.x / TILE), ty = Math.floor(pt.y / TILE);
  for (let k = 0; k < 40 && (w.solid(tx, ty) || w.isLiquid(tx, ty)); k++) ty--;
  return { x: (tx + .5) * TILE, y: (ty + .5) * TILE };
}
function placeAct(ctx, t, step, plan, o, made = null) {
  const w = ctx.world, it = ctx.intent, say = (m) => plan.notes.push(m);
  const G_ = made || (it.goal ? landmark(ctx, it.goal, t) : null);
  // a verb with ex-/ab- and no source named: out of what holds it (the body it is part of, or what it is in)
  const holder = !it.source && it.fromHolder ? (t.type === 'part' ? { type: 'person', p: t.p, pos: personPos(ctx, t.p), desc: t.p === ctx.caster ? 'you' : t.p.name } : insideOf(ctx, t)) : null;
  const S0 = holder || (it.source ? landmark(ctx, it.source, t) : null);
  const S = S0?.type === 'none' && !made ? (say(`${S0.why || 'There is no such thing'}: it is in nothing of that name, so it need not be taken out.`), null) : S0;
  if (G_ && G_.type === 'none') {
    // the words name a place that is not here: the magic makes it, where you look, and the thing goes there
    const e = ctx.lex.entries.get(it.goal.lemma);
    if (!e || e.absent === 'abstract' || it.goal.name) { plan.ok = false; plan.refFail = true; say(G_.why || 'Where to? The words name no place.'); return true; }
    createThing({ ...ctx, intent: { ...it, goal: null } }, { lemma: it.goal.lemma }, 'create', step, plan);
    return placeAct(ctx, t, step, plan, o, { type: 'made', pos: ctx.cursor, desc: `the new ${it.goal.lemma}` });
  }

  const rel = it.goal?.rel || 'at', srel = holder ? it.fromHolder : it.source?.rel || 'out';
  const name = t.desc;
  // what the words say it comes out of must hold it, or be where it is
  const inS = holder ? 3 : S ? placeFit(ctx, t, { ...it.source, rel: srel }) : 0;   // what holds it holds it
  if (S && inS < 1 && srel !== 'away') {
    say(`${cap(name)} is not ${srel === 'out' ? 'in' : srel === 'down' ? 'on' : 'at'} ${S.desc}: there is nothing to take it ${srel === 'out' ? 'out of' : srel === 'down' ? 'down from' : 'away from'}.`);
    if (!G_) return true;
  }
  // already where it is to be?
  if (G_ && !(S && inS >= 3) && placeFit(ctx, t, it.goal) >= 3 && !(rel === 'in' && !insideOf(ctx, t) && G_.type === 'person')) { say(`${cap(name)} is ${relWord(rel)} ${G_.desc} already: the words are true.`); return true; }
  if (G_ && rel === 'in' && G_.type === 'person' && t.type === 'part' && t.p === G_.p) { say(`${cap(name)} is in ${G_.desc} already: the words are true.`); return true; }
  // "away from" is done only out of the thing's range (target.js NEAR_M); what is out of it already is away already
  const SL = S && S.type === 'pair' ? S.two[0] : S;
  // a part joined to the body the words take it from can never leave that body's range while joined, and what is torn
  // away (the act "detach") comes away alone: either way the joint is torn first, and the part goes by itself
  const sever = t.type === 'part' && t.nodes?.length && ((SL && SL.p === t.p) || it.action === 'detach' || it.tearFirst) ? t.p : null;
  if (!G_ && !S) {
    // the words name as its source only the thing itself (a thing is never its own landmark): it cannot leave itself
    if (it.source?.name && t.p?.name === it.source.name) { plan.ok = false; plan.notes.length = 0; say(`${cap(name)} cannot be moved away from itself: wherever it goes, it is itself`); }
    return true;
  }
  if (!G_ && SL && srel === 'away' && !sever) {
    const g0 = gapM(ctx, t.pos, SL);
    if (g0 > NEAR_M) { say(`${cap(name)} is out of the range of ${SL.desc} already (${g0.toFixed(1)} m from it, more than ${NEAR_M} m): the words are true.`); return true; }
  }
  const plan0 = plan.steps.length;
  let H;
  if (sever) {
    const who = sever === ctx.caster ? 'you' : sever.name;
    say(SL && SL.p === sever ? `${cap(name)} is part of ${who}: joined, it can never be out of the range of ${SL.desc}, so the magic tears it free first.` : `${cap(name)} is torn from ${who}, and goes by itself.`);
    partAct(ctx, t, 'detach', step, plan, { instrument: null });
    const n = t.nodes[0]; let kg = 0; for (const x of t.nodes) walk(x, q => { kg += q.mass || 0; });
    H = { name: n.n, mass: Math.max(0.3, kg), src: { kind: 'bodypart', pid: sever.id, path: n.path, id: `bp:${sever.id}:${n.path}` }, from: t.pos, organ: n.n, held: null };
  } else H = holdOf(ctx, t, step, plan);
  if (!H) { plan.steps.length = plan0; return false; }
  const from = H.from, casterX = center(ctx.caster).x, m = PXM;
  let to = null, then = [], speed = o.speed >= 40 ? 10 : o.speed <= 12 ? 1.5 : 4, how = '';
  const beside = (L, side) => { const E = extentOf(ctx, L); return { x: (side > 0 ? E.x1 : E.x0) + side * 0.6 * m, y: E.y1 - 0.3 * m }; };
  const sideOf = (L) => Math.sign(from.x - L.pos.x) || -(Math.sign(casterX - L.pos.x) || 1);
  if (G_) {
    const L = G_, E = L.type === 'pair' ? null : extentOf(ctx, L), toCaster = Math.sign(casterX - L.pos.x) || 1;
    switch (rel) {
      case 'in': { const r = intoOf(ctx, t, H, L, step, plan); if (!r) return true; to = r.to; then = r.then; how = r.how; break; }
      case 'over': to = { x: L.pos.x, y: E.y0 - 0.4 * m }; how = `onto ${L.desc}`; break;
      case 'under': {
        to = { x: L.pos.x, y: E.y1 + 0.4 * m }; how = `under ${L.desc}`;
        const tx = Math.floor(to.x / TILE), ty = Math.floor(to.y / TILE);
        if (w.solid(tx, ty)) { const mt = MAT[w.get(tx, ty)]; step(`drive it into the ${mt} under ${L.desc}`, embedJ(ctx, mt, H.mass, matOfThing(ctx, t)), 'fracture energy of what it displaces'); then.push({ k: 'contain', group: '$carried', in: { kind: 'tile', x: tx, y: ty } }); how = `into the ${mt} under ${L.desc}`; }
        break;
      }
      case 'front': to = beside(L, toCaster); how = `before ${L.desc}`; break;
      case 'behind': to = beside(L, -toCaster); how = `behind ${L.desc}`; break;
      case 'across': { const b = beside(L, -sideOf(L)); to = { x: b.x - sideOf(L) * 0.9 * m, y: b.y }; how = `across ${L.desc}`; break; }
      case 'around': to = beside(L, -sideOf(L)); how = `round ${L.desc}`; break;
      case 'right': to = beside(L, 1); how = `to the right of ${L.desc}`; break;
      case 'between': to = { x: L.pos.x, y: L.pos.y }; how = `between ${L.desc}`; break;
      case 'toward': { const d = distM(from, L.pos), k = Math.min(1, 2 / Math.max(d, 0.01)) * Math.max(0, (d - 0.8) / d); to = { x: from.x + (L.pos.x - from.x) * k, y: from.y + (L.pos.y - from.y) * k }; how = `toward ${L.desc}`; break; }
      case 'through': {
        const s = sideOf(L), b = beside(L, -s); to = { x: b.x - s * 0.3 * m, y: L.pos.y }; how = `through ${L.desc}`;
        if (L.type === 'person' || L.type === 'part') { speed = 10; const J = 0.5 * H.mass * speed * speed; say(`It is driven through ${L.desc} with ${J.toFixed(0)} J.`); then.push({ k: 'person', id: L.p.id, op: 'impact', region: L.nodes ? regionOf(L.p.body, L.nodes[0])?.n : 'pectus', J, cause: `${H.name} driven through by ${ctx.caster.name}'s word` }); plan.wardOf = L.p; }
        else if (L.tiles?.length || L.type === 'tree' || L.type === 'door') { /* bored below, with the rest of the way */ }
        break;
      }
      case 'against': {
        speed = 10; to = { x: L.pos.x - sideOf(L) * 0.3 * m, y: L.pos.y }; how = `against ${L.desc}`;
        const J = 0.5 * H.mass * speed * speed;
        if (L.type === 'person' || L.type === 'part') { then.push({ k: 'person', id: L.p.id, op: 'impact', region: L.nodes ? regionOf(L.p.body, L.nodes[0])?.n : 'pectus', J, cause: `${H.name} dashed against them by ${ctx.caster.name}'s word` }); plan.wardOf = L.p; }
        say(`It strikes ${L.desc} with ${J.toFixed(0)} J.`);
        break;
      }
      default: { const d0 = distM(from, L.pos), k = Math.max(0, (d0 - 0.8) / Math.max(d0, 0.01)); to = { x: from.x + (L.pos.x - from.x) * k, y: from.y + (L.pos.y - from.y) * k }; how = `to ${L.desc}`; }
    }
  } else {
    // only where it comes from: out of it, away from it, down off it
    if (srel === 'out' || inS >= 3 && srel !== 'away') {
      if (S.type === 'person' || S.type === 'part' || H.held?.type === 'person') { const L = S.type === 'pair' ? S.two[0] : S; to = beside(L, Math.sign(casterX - L.pos.x) || 1); }
      else if (S.type === 'tile' || H.held?.type === 'tile' || refOf(ctx, it.source?.lemma)?.startsWith('tile:')) to = surfaceAbove(w, from);
      else to = beside(S, Math.sign(casterX - S.pos.x) || 1);
      how = `out of ${S.desc}`;
    } else if (srel === 'down') { to = beside(S, Math.sign(casterX - S.pos.x) || 1); to.y = Math.max(to.y, from.y); how = `down off ${S.desc}`; }
    else {
      // "ab": away from it, wherever it is: on its far side from the thing, just out of its range (NEAR_M)
      const side = sideOf(SL), y = Math.min(from.y, SL.pos.y + 0.3 * m);
      let k = 0; while (k < 30 * m && gapM(ctx, { x: from.x + side * k, y }, SL) <= NEAR_M + 0.3) k += 4;
      to = { x: from.x + side * k, y }; how = `away from ${S.desc}, out of its range`;
    }
  }
  // the way there, bored open where it is shut
  const L = G_ && G_.type !== 'pair' ? G_ : { tiles: [] };
  const lodged = H.held?.type === 'tile' ? [{ x: Math.floor(from.x / TILE), y: Math.floor(from.y / TILE) }] : [];
  const pass = { ...L, tiles: [...(L.tiles || []), ...lodged, ...(then.find(f => f.k === 'contain' && f.in.kind === 'tile') ? [then.find(f => f.k === 'contain').in] : []), ...(rel === 'in' && G_?.tiles ? G_.tiles : [])] };
  const T = { src: H.src };
  const bore = blocked(w, from, to, pass, T) || rel === 'through' ? solidBetween(w, from, to, pass, T) : [];
  if (bore.length) {
    say(`The way ${how} is shut by solid ${bore.length > 1 ? 'matter' : bore[0].m}: the magic bores through ${bore.length} tile${bore.length > 1 ? 's' : ''} of it.`);
    step(`bore a way through ${bore.length} tile${bore.length > 1 ? 's' : ''}`, bore.reduce((s, q) => s + (w.mats[q.m]?.break || 300), 0), 'fracture energy');
    bore.forEach(q => plan.fx.push({ k: 'shatter', x: q.x, y: q.y, m: q.m, drops: w.mats[q.m]?.drops || q.m }));
  }
  const d = distM(from, to), rise = Math.max(0, (from.y - to.y) / PXM);
  step(`carry ${H.person ? H.name : 'the ' + H.name} ${d.toFixed(1)} m ${how} (${H.mass.toFixed(H.mass < 10 ? 1 : 0)} kg at ${speed} m/s)`, 0.5 * H.mass * speed * speed, '½mv² to set it moving');
  if (rise > 0.05) step(`lift it ${rise.toFixed(1)} m`, H.mass * G * rise, 'mgh');
  if (H.person && H.person !== ctx.caster) plan.wardOf = H.person;
  if (H.land) return true;                       // the cost is shown; the land does not fly
  const at = H.offset ? { x: to.x + H.offset.x, y: to.y + H.offset.y } : to;
  plan.fx.push({ k: 'carry', src: H.src, from, to: at, dur: Math.max(0.35, Math.min(3, d / speed)), by: ctx.caster.id, then, track: trackOf(G_) });
  return true;
}
const relWord = (rel) => ({ in: 'in', over: 'on', under: 'under', front: 'before', behind: 'behind', across: 'across', around: 'round', between: 'between', right: 'right of' })[rel] || 'at';
function matOfThing(ctx, t) { return t.mat || (t.type === 'part' || t.type === 'person' ? 'caro' : t.type === 'stone' ? 'saxum' : 'lignum'); }
/** Into a thing: a body takes a part it lacks as its own, and anything small lodged in it; the earth and the
 *  rock are broken to make room; water and fire take anything. */
function intoOf(ctx, t, H, L, step, plan) {
  const w = ctx.world, say = (m) => plan.notes.push(m), cause = `${ctx.caster.name}'s word`;
  if (L.type === 'person' || L.type === 'part') {
    const q = L.p, whose = q === ctx.caster ? 'your' : `${q.name}'s`;
    if (H.person) { say(`A body is no thing to be held inside another: the magic brings ${H.name} as far in as a body goes, pressed against ${q === ctx.caster ? 'you' : q.name}.`); return { to: personPos(ctx, q), how: `against ${q === ctx.caster ? 'you' : q.name}`, then: [] }; }
    plan.wards = [...(plan.wards || []), q];
    // a part the body lacks: it takes this one as its own
    if (H.organ) {
      let gap = null; walk(q.body.root, x => { if (!gap && (x.n === H.organ) && (x.detached || x.torn)) gap = x; });
      if (gap) {
        const r = layeredCost(q.body, gap);
        for (const x of r.path) if (x !== gap && !x.broken) step(`open ${whose} ${x.n}`, x.brk || 50, 'bond energy');
        step(`join the ${H.organ} into ${whose} body, in place of the one it lost`, gap.bond || gap.brk || 100, 'bond energy, made whole');
        say(`${cap(whose)} body lacks a ${H.organ}: this one is joined in its place, and works as its own.`);
        return { to: personPos(ctx, q), how: `into ${q === ctx.caster ? 'you' : q.name}`, then: [{ k: 'person', id: q.id, op: 'graft', path: gap.path, group: '$carried' }] };
      }
    }
    if (H.mass > 15) { say(`${cap(t.desc)} (${H.mass.toFixed(0)} kg) is bigger than a body holds: the magic tears the body open wide enough.`); const flesh = partsNamed(q.body, 'caro').slice(0, 2); step(`tear ${whose} flesh wide open`, flesh.reduce((s2, n) => s2 + (n.brk || 100), 0) * Math.ceil(H.mass / 15), 'bond energy'); plan.fx.push({ k: 'person', id: q.id, op: 'break', paths: flesh.map(n => n.path), cause }); }
    const region = L.nodes ? regionOf(q.body, L.nodes[0])?.n || 'pectus' : 'pectus';
    const open = woundWay(q, region);
    for (const x of open) step(`open ${whose} ${x.n}`, x.brk || 50, 'bond energy');
    say(`It is lodged inside ${whose} ${region}${H.organ ? `, beside the ${H.organ} ${q === ctx.caster ? 'you have' : 'they have'}` : ''}.`);
    return { to: personPos(ctx, q), how: `into ${q === ctx.caster ? 'you' : q.name}`, then: [...(open.length ? [{ k: 'person', id: q.id, op: 'break', paths: open.map(x => x.path), cause }] : []), { k: 'contain', group: '$carried', in: { kind: 'person', id: q.id, region } }] };
  }
  if (L.type === 'tile' || L.type === 'tree' || L.type === 'treepart') {
    const tiles = L.tiles?.length ? L.tiles : w.treeTiles(L.tree, 'truncus');
    const near = [...tiles].sort((a, b) => Math.hypot((a.x + .5) * TILE - H.from.x, (a.y + .5) * TILE - H.from.y) - Math.hypot((b.x + .5) * TILE - H.from.x, (b.y + .5) * TILE - H.from.y))[0];
    const mt = MAT[w.get(near.x, near.y)], mp = w.mats[mt] || {};
    const to = { x: (near.x + .5) * TILE, y: (near.y + .5) * TILE };
    if (mp.fluid || (!w.solid(near.x, near.y) && !L.tree)) return { to, how: `into the ${mt}`, then: [] };
    if (H.mass > 60 || H.person) {
      // too big to be driven in: the matter is broken out to make room, and it goes into the hole
      const room = H.person ? [near, { x: near.x, y: near.y - 1 }] : [near];
      step(`break out ${room.length} tile${room.length > 1 ? 's' : ''} of ${mt} to make room`, room.reduce((s, q) => s + (w.mats[MAT[w.get(q.x, q.y)]]?.break || 300), 0), 'fracture energy');
      room.forEach(q => plan.fx.push({ k: 'shatter', x: q.x, y: q.y, m: MAT[w.get(q.x, q.y)], drops: null }));
      return { to, how: `into the ${mt}`, then: [] };
    }
    step(`drive it into the ${mt}`, embedJ(ctx, mt, H.mass, matOfThing(ctx, t)), 'fracture energy of what it displaces');
    say(L.tree ? 'It is driven into the wood of the tree.' : `It is buried in the ${mt}.`);
    return { to, how: `into the ${mt}`, then: [{ k: 'contain', group: '$carried', in: L.tree ? { kind: 'tree', id: L.tree.id, x: near.x, y: near.y } : { kind: 'tile', x: near.x, y: near.y } }] };
  }
  if (L.type === 'door') {
    if (H.mass > 5) { say(`${cap(t.desc)} is too big for the door: it is driven through the planks.`); step('splinter the door around it', DOOR.wood * 100, 'fracture energy of the planks'); }
    step('drive it into the wood of the door', embedJ(ctx, 'lignum', H.mass, matOfThing(ctx, t)), 'fracture energy of what it displaces');
    return { to: L.pos, how: 'into the door', then: [{ k: 'contain', group: '$carried', in: { kind: 'door', id: L.door.id } }] };
  }
  if (L.type === 'fire' || L.type === 'air' || L.type === 'light') return { to: L.pos || ctx.cursor, how: `into ${L.desc}`, then: [] };
  say(`${cap(L.desc)} has no inside to hold ${t.desc}: it is put where ${L.desc} is.`); return { to: L.pos || ctx.cursor, how: `to ${L.desc}`, then: [] };
}
/** A part the words name that its body has lost ("cor simulacrī" after it was torn out): made anew in that body. */
function regrowPart(ctx, np, step, plan) {
  const owner = resolve(ctx, np.poss, 'use');
  if (!owner || !['person', 'part'].includes(owner.type)) return null;
  const p = owner.p; let gap = null;
  walk(p.body.root, x => { if (!gap && (x.n === np.lemma || x.aka?.includes(np.lemma)) && (x.detached || x.torn)) gap = x; });
  if (!gap) return null;
  let kg = 0; walk(gap, x => { kg += x.mass || 0; });
  const whose = p === ctx.caster ? 'your' : `${p.name}'s`;
  plan.notes.push(`${cap(whose)} ${np.lemma} is gone from ${p === ctx.caster ? 'your' : 'their'} body: the words name it, so the magic makes it again where it belongs.`);
  createMatter(plan, step, `a new ${gap.n} in ${whose} body`, Math.max(0.05, kg || gap.mass || 0.3));
  plan.fx.push({ k: 'person', id: p.id, op: 'regrow', path: gap.path });
  return { type: 'part', p, ownerP: p, nodes: [gap], regrown: true, tier: 10, desc: `${whose} new ${np.lemma}`, pos: personPos(ctx, p) };
}
const isBodyPartWord = (ctx, l) => !!l && /^part:/.test(refOf(ctx, l) || '') && !['cardo', 'claustrum'].includes(l);
/** Stuck fast to a thing: freed, carried to its surface, bound there, and from then on goes where it goes. */
function stickAct(ctx, t, goalNP, step, plan, o) {
  const L = goalNP._near ? { type: 'tile', mat: goalNP.lemma, tiles: [goalNP._near], pos: { x: (goalNP._near.x + .5) * TILE, y: (goalNP._near.y + .5) * TILE }, desc: 'the ground nearest it' }
    : goalNP.self ? { type: 'person', p: ctx.caster, pos: center(ctx.caster), desc: 'you' } : resolve(ctx, goalNP, 'use', { exclude: (c) => c.type === t.type && sameThing(c, t) });
  if (!L || L.type === 'none') { plan.ok = false; plan.refFail = true; plan.notes.push(L?.why || 'Stuck to what? The words name nothing.'); return true; }
  if (sameThing(L, t)) { plan.notes.push(`${cap(t.desc)} cannot cling to itself.`); return true; }
  const k = insideOf(ctx, t);
  if (k?.on && ((k.type === 'person' && L.p === k.p) || (k.type === 'door' && L.door === k.door))) { plan.notes.push(`${cap(t.desc)} clings to ${L.desc} already: the words are true.`); return true; }
  let into = null, to = L.pos;
  if (L.type === 'person' || L.type === 'part') into = { kind: 'person', id: L.p.id, region: L.nodes ? regionOf(L.p.body, L.nodes[0])?.n : 'pectus' };
  else if (L.type === 'door') into = { kind: 'door', id: L.door.id };
  else if (L.tiles?.length || L.type === 'tree') {
    const tiles = L.tiles?.length ? L.tiles : ctx.world.treeTiles(L.tree, 'truncus');
    const from = t.pos, q = [...tiles].sort((a, b) => Math.hypot((a.x + .5) * TILE - from.x, (a.y + .5) * TILE - from.y) - Math.hypot((b.x + .5) * TILE - from.x, (b.y + .5) * TILE - from.y))[0];
    const c = { x: (q.x + .5) * TILE, y: (q.y + .5) * TILE }, dx = from.x - c.x, dy = from.y - c.y, side = Math.abs(dx) > Math.abs(dy) ? { x: Math.sign(dx) * TILE * 0.6, y: 0 } : { x: 0, y: Math.sign(dy || -1) * TILE * 0.6 };
    to = { x: c.x + side.x, y: c.y + side.y };
    into = L.tree ? { kind: 'tree', id: L.tree.id, x: q.x, y: q.y } : { kind: 'tile', x: q.x, y: q.y };
  }
  if (!into) {
    // fire, light, air: nothing to hold on to. The thing is set fast to the ground where that is
    const q = ctx.world.nearestTile(Math.floor(L.pos.x / TILE), Math.floor(L.pos.y / TILE), 20, (m) => ctx.world.solidMat(m), 1)[0];
    plan.notes.push(`${cap(L.desc)} has no body to cling to: the magic sets ${t.desc} fast to the ground where ${L.desc} is.`);
    if (q) { into = { kind: 'tile', x: q.x, y: q.y }; to = { x: (q.x + .5) * TILE, y: q.y * TILE - 4 }; }
    else into = { kind: 'tile', x: Math.floor(L.pos.x / TILE), y: Math.floor(L.pos.y / TILE) };
  }
  const H = holdOf(ctx, t, step, plan);
  if (!H) return false;
  const holder = into.kind === 'person' ? personPos(ctx, L.p) : into.kind === 'door' ? L.pos : { x: (into.x + .5) * TILE, y: (into.y + .5) * TILE };
  const d = distM(H.from, to);
  if (d > 0.2) step(`carry ${H.person ? H.name : 'the ' + H.name} ${d.toFixed(1)} m to ${L.desc} (${H.mass.toFixed(H.mass < 10 ? 1 : 0)} kg at 4 m/s)`, 0.5 * H.mass * 16, '½mv² to set it moving');
  const rise = Math.max(0, (H.from.y - to.y) / PXM); if (rise > 0.05) step(`lift it ${rise.toFixed(1)} m`, H.mass * G * rise, 'mgh');
  const bond = Math.max(50, Math.min(H.mass, 5) * 100);
  step(`make it cling fast to ${L.desc}`, bond, 'bond energy of the joining');
  if (into.kind === 'person') plan.wards = [...(plan.wards || []), L.p];
  plan.notes.push(H.person === ctx.caster ? `You cling to ${L.desc}, held fast where it is.` : `${H.person ? H.name : 'The ' + H.name} clings to ${L.desc}, and goes where it goes.`);
  if (H.person) {
    // a body glued fast: carried there, and held where it clings until something parts it
    const p = H.person, at = { x: to.x, y: to.y - (p.h || 44) / 2 + 6 };
    plan.fx.push({ k: 'carry', src: H.src, from: H.from, to: at, dur: Math.max(0.35, Math.min(3, d / 4)), by: ctx.caster.id, then: [{ k: 'person', id: p.id, op: 'stick', into: { ...into, off: { x: at.x - holder.x, y: at.y - holder.y } } }] });
    return true;
  }
  plan.fx.push({ k: 'carry', src: H.src, from: H.from, to, dur: Math.max(0.35, Math.min(3, d / 4)), by: ctx.caster.id, then: [{ k: 'contain', group: '$carried', in: { ...into, on: true, off: { x: to.x - holder.x, y: to.y - holder.y } } }] });
  return true;
}
/** What parting a thing from the land costs: every face where it touches other solid ground is broken (tiles),
 *  roots torn from the soil (a tree), hinges torn from the wall (a door). [[what, J, how]] */
function divideFromLand(ctx, t) {
  const w = ctx.world, mats = w.mats;
  if (t.type === 'door' || t.type === 'doorpart' || t.type === 'tree' || t.type === 'treepart' || t.type === 'silva' || t.type === 'stone') return instrumentOf0(ctx, t.type === 'doorpart' ? { ...t, type: 'door' } : t.type === 'treepart' ? { ...t, type: 'tree' } : t)?.free || [];
  const tl = t.tiles?.length ? t.tiles : t.piece?.inside?.on && t.piece.inside.kind === 'tile' ? null : null;
  if (!tl) return [[`break ${t.desc} free of the ground it is stuck to`, 300, 'bond energy']];
  const own = new Set(tl.map(q => q.x + ',' + q.y)); let faces = 0, J = 0;
  for (const q of tl) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = q.x + dx, y = q.y + dy; if (own.has(x + ',' + y) || !w.in(x, y)) continue;
    const m = w.get(x, y); if (m === M.air || !(w.solidMat(m) || ['arbor', 'radix', 'ramus', 'frons'].includes(MAT[m]))) continue;
    faces++; J += Math.min(mats[MAT[m]]?.bond || 1200, mats[MAT[w.get(q.x, q.y)]]?.bond || 1200) / 4;
  }
  return faces ? [[`part ${t.desc} from the land: break ${faces} faces where it meets the ground about it`, J, 'bond energy, a quarter of a tile’s for each face']] : [];
}
/** Motion of a thing joined to others: the body its part belongs to moves; a hung door swings; what is one with the
 *  land moves only with the whole land; a joined mass not anchored moves whole. False: an unjoined thing, the
 *  ordinary handlers move it. */
function moveJoined(ctx, t, act, step, plan, o) {
  if (['person', 'fire', 'light', 'air', 'energy'].includes(t.type)) return false;
  const J = joined(ctx, t), say = (m) => plan.notes.push(m);
  if (act === 'turn' && t.type === 'part') return false;                       // a part turns in its joint
  if (J.person && t.type !== 'person') {
    say(`${cap(t.desc)} is ${J.why}.`);
    personAct(ctx, { type: 'person', p: J.person, pos: personPos(ctx, J.person), desc: J.person === ctx.caster ? 'yourself' : J.person.name }, act, step, plan, o);
    return true;
  }
  if (J.hinged && ['move', 'push', 'pull', 'turn'].includes(act)) { say('A door hung on hinges moves by swinging on them.'); doorAct(ctx, t.type === 'door' ? t : { ...t, type: 'door' }, t.door.open ? 'close' : 'open', step, plan, o); return true; }
  if (J.land) {
    // the land rests on the bottom of the world and cannot itself be moved: the spell finds the way that can be
    // done, and parts the thing from the land first. Then it moves as a thing of its own (a tree's own handler
    // cuts it where a tree is cut)
    if (t.type !== 'treepart') say(`${cap(t.desc)} is ${J.why}. The land rests on the bottom of the world and cannot be moved, so the magic parts ${t.desc.replace(/^the /, 'the ')} from it.`);
    if (!['tree', 'treepart', 'silva'].includes(t.type)) for (const [what, J1, how] of divideFromLand(ctx, t)) step(what, J1, how);
    o.parted = true;
    return false;
  }
  if (t.type === 'tile') {
    // a joined mass that rests on nothing: all of it moves together
    const all = massAt(ctx.world, t.tiles[0].x, t.tiles[0].y)?.tiles || t.tiles, kg = J.kg;
    if (all.length > t.tiles.length) say(`${cap(t.desc)} is joined to ${all.length - t.tiles.length} more tiles: they move with it.`);
    const away = Math.sign(t.pos.x - center(ctx.caster).x) || 1;
    const [vx, vy, J1, how] = act === 'raise' ? [0, -Math.sqrt(2 * G * 2), kg * G * 2, 'mgh'] : act === 'fall' ? [0, 0, 0, 'it rests on nothing: gravity does it'] : act === 'turn' ? [0, 0, 0.5 * kg * 0.25 / 12 * (2 * Math.PI) ** 2, '½Iω²'] : [(act === 'pull' ? -away : away) * 6, -1, 0.5 * kg * 36, '½mv²'];
    step(`${act === 'raise' ? 'lift' : act === 'fall' ? 'let fall' : act === 'turn' ? 'turn' : 'move'} ${kgText(kg)} of joined ${t.mat}`, J1, how);
    if (act !== 'turn') plan.fx.push(...all.map(({ x, y }) => ({ k: 'block', x, y, m: MAT[ctx.world.get(x, y)], vx: vx * PXM, vy: vy * PXM })));
    return true;
  }
  if (t.type === 'piece' && t.piece?.inside?.on && J.kg > (t.mass || 1)) {
    say(`${cap(t.desc)} is ${J.why}: ${J.land ? 'it' : 'what holds it'} must move too.`);
    return false;
  }
  return false;
}
function intentRole(ctx) { return ctx.intent.agent ? 'vocative' : 'ablative'; }
function targetHardness(ctx, t) {
  const H = (m) => ctx.world.mats[m]?.hard ?? 1;
  switch (t.type) {
    case 'door': return H('lignum');
    case 'doorpart': return H('ferrum');
    case 'tile': return H(t.mat);
    case 'tree': case 'silva': return H('arbor');
    case 'treepart': return H(t.part === 'radix' ? 'radix' : t.part === 'ramus' ? 'ramus' : t.part === 'frons' ? 'frons' : 'arbor');
    case 'person': case 'part': return t.nodes?.some(n => n.aka?.includes('os')) ? 2 : H('caro');
    case 'piece': return H(t.mat);
    default: return 1;
  }
}
function solidBetween(world, a, b, t, T) {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 4), out = new Map();
  const skip = new Set([...(t.tiles || []), ...(T.src?.kind === 'tile' ? [T.src] : []), ...(T.src?.tiles || [])].map(q => q.x + ',' + q.y));
  for (let i = 2; i < n - 2; i++) {
    const tx = Math.floor((a.x + (b.x - a.x) * i / n) / TILE), ty = Math.floor((a.y + (b.y - a.y) * i / n) / TILE), k = tx + ',' + ty;
    const m = MAT[world.get(tx, ty)];
    if (!skip.has(k) && world.solid(tx, ty) && world.mats[m]?.solid) out.set(k, { x: tx, y: ty, m });
  }
  return [...out.values()];
}
function blocked(world, a, b, t, T) {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 4);
  const skip = new Set([...(t.tiles || []), ...(T.src?.kind === 'tile' ? [T.src] : []), ...(T.src?.tiles || [])].map(q => q.x + ',' + q.y));
  let hits = 0;
  for (let i = 2; i < n - 2; i++) {
    const x = a.x + (b.x - a.x) * i / n, y = a.y + (b.y - a.y) * i / n, tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    if (skip.has(tx + ',' + ty)) continue;
    if (world.solid(tx, ty) && ++hits > 1) return true;
  }
  return false;
}

// ------------------------------------------------------------ doors
function doorAct(ctx, t, act, step, plan, o) {
  const d = t.door, swing = 0.5 * DOOR.inertia * 1.5 ** 2;
  const fx = (set) => plan.fx.push({ k: 'door', id: d.id, set });
  switch (act) {
    case 'open':
      if (!d.attached) return plan.notes.push('The door hangs on nothing; there is nothing to open.');
      if (d.open) return;
      if (d.locked) step('slide the bolt (claustrum) back', DOOR.friction * DOOR.slide, `F·d = ${DOOR.friction} N × ${DOOR.slide} m`);
      step('swing the door on its hinges', swing, `½Iω², I = ⅓·30 kg·(0.6 m)², ω = 1.5 rad/s`);
      step('hinge friction', 1.0, 'two iron pins turning');
      fx({ open: true, locked: false });
      return;
    case 'close':
      if (!d.attached) return plan.notes.push('The door is not on its hinges.');
      if (!d.open && d.locked) return;
      if (d.open) { step('swing the door shut', swing, '½Iω²'); step('hinge friction', 1.0, ''); }
      step('slide the bolt home', DOOR.friction * DOOR.slide, 'F·d');
      fx({ open: false, locked: true });
      return;
    case 'detach': case 'push': case 'pull': case 'move': case 'raise': case 'fall': {
      if (d.attached) {
        for (let i = 0; i < d.hinges; i++) step(`tear hinge ${i + 1} (iron cardo) out of the wall`, DOOR.hingeBond, 'shear iron pin + split the jamb');
        if (d.locked && !d.open) step('shear the iron bolt (claustrum)', DOOR.boltBond, 'shear');
      }
      const away = Math.sign(doorCenter(d).x - center(ctx.caster).x) || 1;
      let vx = 0, vy = 0;
      if (act === 'detach' || act === 'push') { vx = 4 * away; step('fling 31 kg of door at 4 m/s', 0.5 * DOOR.mass * 16, '½mv²'); }
      if (act === 'pull') { vx = -4 * away; step('pull 31 kg of door at 4 m/s', 0.5 * DOOR.mass * 16, '½mv²'); }
      if (act === 'raise') { vy = -6; step('lift 31 kg of door 1.8 m', DOOR.mass * G * 1.8, 'mgh'); }
      fx({ attached: false, hinges: 0, locked: false, open: true, vx: vx * PXM, vy: vy * PXM });
      return;
    }
    case 'break':
      step('splinter 30 kg of wood', DOOR.wood > 0 ? 1800 : 0, 'fracture energy of the planks');
      fx({ broken: true, attached: false });
      return;
    case 'burn':
      if (d.fire > 0) return;
      step('heat 1 g of wood to ignition (300 °C)', 0.001 * 1700 * 280, 'm·c·ΔT; the fire does the rest');
      fx({ fire: 14 });
      return;
    case 'extinguish': case 'cool':
      if (d.fire <= 0 && act === 'extinguish') return;
      step('draw the heat out of the burning surface', d.fire > 0 ? 3000 : 31.3 * 1700 * 30, 'm·c·ΔT');
      fx({ fire: 0 });
      return;
    case 'heat': step('heat 31 kg of door by 80 °C', DOOR.mass * 1700 * 80, 'm·c·ΔT'); return;
    case 'freeze': step('chill 31 kg of door by 60 °C', DOOR.mass * 1700 * 60, 'm·c·ΔT'); return;
    case 'repair': {
      if (d.broken) { plan.notes.push('The door is splinters; there is nothing left to mend.'); plan.ok = false; return; }
      if (!d.attached) {
        step('re-forge two hinges into the wall', 2 * DOOR.hingeBond, 'bond energy');
        step('carry the door back', DOOR.mass * G * 1.0 + 20, 'mgh + friction');
        fx({ attached: true, hinges: 2, open: false, locked: false, vx: 0, vy: 0 });
      } else if (d.hinges < 2) { step('re-forge hinges', (2 - d.hinges) * DOOR.hingeBond, 'bond'); fx({ hinges: 2 }); }
      return;
    }
    case 'light': lightOn(ctx, plan, step, doorCenter(d)); return;
    case 'create': createMatter(plan, step, 'door', DOOR.mass); return;
    case 'stop': if (!d.attached) { step('stop the flying door', 0.5 * DOOR.mass * ((d.vx / PXM) ** 2 + (d.vy / PXM) ** 2), '½mv²'); fx({ vx: 0, vy: 0 }); } return;
    default: plan.notes.push(`A door cannot be made to "${act}".`); plan.ok = false;
  }
}
function doorPartAct(ctx, t, act, step, plan) {
  const d = t.door, fx = (set) => plan.fx.push({ k: 'door', id: d.id, set });
  if (t.part === 'claustrum') {
    if (['break', 'detach'].includes(act)) { if (!d.locked) return plan.notes.push('The bolt is not shot; nothing holds.'); step('shear the iron bolt', DOOR.boltBond, 'shear'); fx({ locked: false }); return; }
    if (act === 'open' || act === 'pull' || act === 'move') { if (!d.locked) return; step('slide the bolt back', DOOR.friction * DOOR.slide, 'F·d'); fx({ locked: false }); return; }
    if (act === 'close' || act === 'push') { if (d.locked || d.open) return plan.notes.push(d.open ? 'The door is open; the bolt has nothing to catch.' : ''); step('slide the bolt home', DOOR.friction * DOOR.slide, 'F·d'); fx({ locked: true }); return; }
  }
  if (t.part === 'cardo') {
    if (['break', 'detach'].includes(act)) {
      const n = t.num === 'pl' ? d.hinges : Math.min(1, d.hinges);
      if (!n) return plan.notes.push('No hinges remain.');
      for (let i = 0; i < n; i++) step('tear an iron hinge from the jamb', DOOR.hingeBond, 'shear');
      const left = d.hinges - n;
      if (left === 0 && !d.locked) fx({ hinges: 0, attached: false, open: true, vx: 0, vy: 0 });
      else fx({ hinges: left });
      if (left === 0 && d.locked) plan.notes.push('The door hangs by its bolt alone.');
      return;
    }
    if (act === 'repair') { step('re-forge hinges', (2 - d.hinges) * DOOR.hingeBond, 'bond'); fx({ hinges: 2 }); return; }
    if (act === 'heat') { step('heat 0.5 kg of iron by 500 °C', 0.5 * 450 * 500, 'm·c·ΔT'); return; }
  }
  plan.notes.push(`That cannot be done to the ${t.part}.`); plan.ok = false;
}

// ------------------------------------------------------------ tiles
function tileAct(ctx, t, act, step, plan, o) {
  const props = ctx.world.mats[t.mat] || {};
  const mass = (props.density || 0) * TILE_VOL;
  const each = (fn) => t.tiles.forEach(fn);
  const n = t.tiles.length, label = `${n > 1 ? n + '× ' : ''}${t.mat} (${mass.toFixed(0)} kg${n > 1 ? ' each' : ''})`;
  if (props.fluid && ['break', 'dig', 'detach'].includes(act)) { plan.notes.push('Water has no bonds to break.'); plan.ok = false; return; }
  switch (act) {
    case 'break': case 'dig':
      step(`fracture ${label}`, props.break * n, 'fracture energy (Gc × new surface)');
      each(({ x, y }) => plan.fx.push({ k: 'shatter', x, y, m: t.mat, drops: props.drops || t.mat }));
      return;
    case 'detach': case 'fall':
      if (!o.parted) for (const [a, J, h] of divideFromLand(ctx, t)) step(a, J, h);
      each(({ x, y }) => plan.fx.push({ k: 'block', x, y, m: t.mat, vx: 0, vy: 0 }));
      return;
    case 'raise': case 'push': case 'pull': case 'move': {
      if (!o.parted) for (const [a, J, h] of divideFromLand(ctx, t)) step(a, J, h);
      const dir = Math.sign(t.pos.x - center(ctx.caster).x) || 1;
      let vx = 0, vy = 0;
      if (act === 'raise') { step(`lift ${label} 1.8 m`, mass * G * 1.8 * n, 'mgh'); vy = -Math.sqrt(2 * G * 1.8); }
      else { const v = 3; vx = (act === 'pull' ? -dir : dir) * v; step(`shove ${label} at 3 m/s`, (0.5 * mass * v * v + 0.6 * mass * G * 0.6) * n, '½mv² + μmgd'); }
      each(({ x, y }) => plan.fx.push({ k: 'block', x, y, m: t.mat, vx: vx * PXM, vy: vy * PXM }));
      return;
    }
    case 'burn':
      if (props.ignite) {
        step(`heat 1 g of ${t.mat} to ignition (${props.ignite} °C)`, 0.001 * props.c * (props.ignite - 20) * n, 'm·c·ΔT; then it burns by itself');
        each(({ x, y }) => plan.fx.push({ k: 'fire', x, y, t: 10 }));
      } else {
        step(`${t.mat} does not burn: heat ${label} to glowing (700 °C)`, mass * (props.c || 800) * 680 * n, 'm·c·ΔT');
        each(({ x, y }) => plan.fx.push({ k: 'glow', x, y }));
      }
      return;
    case 'heat': step(`heat ${label} by 80 °C`, mass * props.c * 80 * n, 'm·c·ΔT'); each(({ x, y }) => plan.fx.push({ k: 'glow', x, y })); return;
    case 'cool': step(`cool ${label} by 30 °C`, mass * props.c * 30 * n, 'm·c·ΔT'); return;
    case 'freeze':
      step(`chill ${label} 20 °C`, mass * props.c * 20 * n, 'm·c·ΔT');
      if (props.latent) step(`freeze ${label} (latent heat 334 kJ/kg)`, mass * props.latent * n, 'm·L');
      if (props.latent) each(({ x, y }) => plan.fx.push({ k: 'tile', x, y, m: 'gemma' }));
      return;
    case 'extinguish': {
      const burning = t.tiles.filter(({ x, y }) => ctx.world.fire[y * W + x] > 0);
      if (!burning.length) return;
      step(`quench ${burning.length} burning tile(s)`, 3000 * burning.length, 'heat drawn from flame and fuel surface');
      burning.forEach(({ x, y }) => plan.fx.push({ k: 'unfire', x, y }));
      return;
    }
    case 'create': {
      // shaped from the nearest matter of its kind if that is cheaper than calling it out of nothing
      const f0 = plan.fx.length;
      createThing(ctx, { lemma: t.mat }, 'create', step, plan, t);
      plan.fx.splice(f0, Infinity, ...plan.fx.slice(f0).filter(f => f.k !== 'spawn'));
      const tx = Math.floor(ctx.cursor.x / TILE), ty = Math.floor(ctx.cursor.y / TILE);
      plan.fx.push({ k: 'tile', x: tx, y: ty, m: t.mat });
      return;
    }
    case 'light': lightOn(ctx, plan, step, t.pos); return;
    case 'open': case 'close': plan.notes.push(`${t.mat} has nothing that opens or shuts.`); plan.ok = false; return;
    default: plan.notes.push(`${t.mat} cannot be made to "${act}".`); plan.ok = false;
  }
}

// ------------------------------------------------------------ people
function personAct(ctx, t, act, step, plan, o) {
  const p = t.p, self = p === ctx.caster, m = p.isAnimal ? (p.kg || ctx.comp?.animalia?.[p.isAnimal] || 25) : (p.kg || 70), I = o.instrument;
  plan.wardOf = p;
  const fx = (op, extra = {}) => plan.fx.push({ k: 'person', id: p.id, op, ...extra });
  const away = Math.sign(t.pos.x - center(ctx.caster).x) || 1;
  const by = I ? `by ${I.person ? I.name : 'the ' + I.name}` : `by ${ctx.caster.name}'s word`;
  if (p.stuck && ['move', 'push', 'pull', 'raise', 'fall', 'throw', 'walk', 'jump', 'turn', 'detach'].includes(act)) {
    // held fast where it was made to cling: parted first, then it moves
    step(`part ${self ? 'yourself' : t.desc} from what ${self ? 'you cling' : 'it clings'} to`, Math.max(50, Math.min(m, 5) * 100), 'bond energy of the joining');
    fx('unstick');
    if (act === 'detach') return;
  }
  if (p.body.dead && act === 'sleep') { plan.notes.push(`${cap(t.desc)} is dead: not sensing and not moving, which is what sleep is. The words are true.`); return; }
  if (p.body.dead && !['heal', 'repair', 'push', 'pull', 'raise', 'move', 'burn', 'detach', 'break', 'turn', 'wake'].includes(act)) { plan.notes.push(`${cap(t.desc)} is dead.`); plan.ok = false; return; }
  switch (act) {
    case 'turn': {
      // half a turn about the upright axis in half a second: a body of 70 kg, I ≈ 1.2 kg·m²
      const Iz = 1.2, w = 2 * Math.PI;
      step(`turn ${self ? 'yourself' : t.desc} about (70 kg, I ≈ ${Iz} kg·m², half a turn in ½ s)`, 0.5 * Iz * w * w, '½Iω²');
      fx('turn');
      return;
    }
    case 'sleep': {
      // the senses are stilled: the brain is cooled until they fall away, and the body lies still till struck awake
      const brain = partsNamed(p.body, 'cerebrum')[0];
      if (!brain) { plan.notes.push(`${cap(t.desc)} has no brain: nothing in ${self ? 'you' : 'them'} senses, which is what sleep is. The words are true.`); return; }
      if ((p.asleepT || 0) > (ctx.time || 0)) { plan.notes.push(`${cap(t.desc)} is asleep already: the words are true.`); return; }
      const kg = brain.mass || 1.4;
      step(`still ${self ? 'your' : p.name + "'s"} senses: cool the cerebrum (${kg} kg) by ½ °C`, kg * 3600 * 0.5, 'm·c·ΔT');
      plan.notes.push(`${self ? 'You sleep' : p.name + ' sleeps'} for 12 s, or until struck.`);
      fx('sleep', { t: 12 });
      return;
    }
    case 'kill': {
      // every part whose breaking kills, by what it costs to reach it: a word reaches straight in,
      // a thing must break its way through skin, flesh and bone first
      const vit = [];
      walk(p.body.root, x => { if (!x.broken && x.does.some(of => p.body.O[of]?.mora === 0 && !p.body.O[of]?.present)) vit.push(x); });
      const opts = vit.map(n => I ? { node: n, ...layeredCost(p.body, n) } : { node: n, J: n.brk, path: [n] }).sort((a, b) => a.J - b.J);
      if (!opts.length) {
        // no part kills at once by its breaking (the lungs and heart kill only as the blood goes without breath):
        // what kills at once is the part that leaves the body with the anima in it ("cor: in quā anima habitat, quā
        // ex corpore mōtā animal statim moritur"). It is torn out.
        const seat = []; walk(p.body.root, x => { if (!x.detached && x.does.some(of => p.body.O[of]?.mora === 0 && p.body.O[of]?.present)) seat.push(x); });
        const tear = seat.map(n => I ? { node: n, ...layeredCost(p.body, n) } : { node: n, J: n.brk, path: [n] }).sort((a, b) => a.J - b.J)[0];
        if (!tear) { plan.notes.push(`Nothing is left in ${self ? 'you' : t.desc} that holds the anima: the words are true.`); return; }
        for (const n of tear.path) if (n !== tear.node) step(`break through the ${n.n}`, n.brk, 'bond energy');
        step(`tear the ${tear.node.n} out of ${self ? 'your body' : t.desc}, and the anima in it (the cheapest way for "${ctx.lex.cite(ctx.intent.verb)}" to be true)`, tear.node.brk + (tear.node.bond || 0), 'its bonds, and what holds it in place');
        fx('detach', { paths: [tear.node.path], cause: `killed ${by}`, toward: { x: t.pos.x + away * 20, y: t.pos.y - 10 } });
        return;
      }
      const c = opts[0];
      for (const n of c.path) step(`${n === c.node ? 'destroy' : 'break through'} the ${n.n}${n === c.node ? ` (the cheapest way for "${ctx.lex.cite(ctx.intent.verb)}" to be true)` : ''}`, n.brk, n.note ? n.note.split(':')[0] : 'bond energy of the tissue');
      fx('break', { paths: c.path.map(n => n.path), cause: `killed ${by}` });
      return;
    }
    case 'break': {
      const bones = partsNamed(p.body, 'os');
      if (!bones.length) { plan.notes.push('Every bone is already broken.'); return; }
      const J = bones.reduce((s, b) => s + b.brk, 0);
      step(`break ${bones.length} bones (${bones.map(b => b.n).filter((v, i, a) => a.indexOf(v) === i).join(', ')})`, J, 'fracture energy');
      fx('break', { paths: bones.map(b => b.path), cause: `shattered ${by}` });
      return;
    }
    // ambulāre "crūribus movērī", salīre "crūribus sursum movērī": moved by their own legs, so they must have legs
    case 'walk': case 'jump': {
      const st = bodyStatus(p.body);
      const Who = self ? 'You' : cap(t.desc);
      const legless = !st.legs || st.paralysed || st.senseless;
      if (legless) plan.notes.push(`${Who} ${self ? 'have' : 'has'} no legs that move: ${act === 'walk' ? 'ambulāre' : 'salīre'} is to be moved by the legs ("crūribus ${act === 'jump' ? 'sursum ' : ''}movērī"), so the magic does the legs' work.`);
      const v = 150 / PXM * (st.legs >= 2 || !st.legs ? 1 : 0.55);                     // a walking pace: what the player's legs do
      if (act === 'jump') {
        if (!p.onGround) plan.notes.push(`${Who} ${self ? 'are' : 'is'} off the ground, with nothing for the legs to spring from: the magic gives the push the ground would.`);
        const h = st.legs >= 2 ? 1.2 : 0.45, u = Math.sqrt(2 * G * h);
        step(`spring ${m} kg ${h} m up by the legs`, 0.5 * m * u * u, '½mv² = mgh');
        fx('vel', { vx: p.vx || 0, vy: -u * PXM, legs: true }); return;
      }
      let goalX = ctx.cursor?.x ?? center(p).x + (p.face || 1) * 3 * PXM;
      if (ctx.intent?.goal) { const g = resolveNP(ctx, ctx.intent.goal, 'move'); if (g && g.type !== 'none' && g.pos) goalX = g.pos.x; }
      const dx = goalX - center(p).x, dist = Math.min(12, Math.max(1, Math.abs(dx) / PXM)), dir = Math.sign(dx) || p.face || 1;
      step(`set ${m} kg walking at ${v.toFixed(1)} m/s ${legless ? 'as legs would' : 'by the legs'}, and stop again`, m * v * v + (legless ? m * 5 : 0), legless ? '½mv², twice, + holding the body up' : '½mv², twice');
      fx('walk', { dir, t: dist / v, to: goalX, carried: legless }); return;
    }
    case 'raise': step(`lift ${m} kg 2.4 m`, m * G * 2.4, 'mgh — gravity does the rest'); fx('vel', { vx: 0, vy: -Math.sqrt(2 * G * 2.4) * PXM }); return;
    case 'fall': step('knock the legs from under them', 20, 'a small shove at the knee'); fx('stun', { t: 1.5 }); return;
    case 'push': case 'detach': step(`hurl ${m} kg at 8 m/s`, 0.5 * m * 64, '½mv²'); fx('vel', { vx: away * 8 * PXM, vy: -2 * PXM }); return;
    case 'pull': step(`drag ${m} kg toward you at 8 m/s`, 0.5 * m * 64, '½mv²'); fx('vel', { vx: -away * 8 * PXM, vy: -2 * PXM }); return;
    case 'move': { const dir = Math.sign(ctx.cursor.x - t.pos.x) || 1; step(`move ${m} kg at 6 m/s`, 0.5 * m * 36, '½mv²'); fx('vel', { vx: dir * 6 * PXM, vy: -1.5 * PXM }); return; }
    case 'stop': {
      // what stops is the motion the stopped verb's definition names: cadere "deōrsum movērī" is motion downward,
      // so only that is taken away (a jump's rise is not falling); surgere "sursum movērī" upward; movērī all of it
      const base = ctx.intent?.baseAction, PX = (v) => (v || 0) / PXM;
      const dir = base === 'fall' ? 'down' : base === 'raise' ? 'up' : 'all';
      const vy = PX(p.vy), vx = PX(p.vx);
      const v2 = dir === 'down' ? Math.max(0, vy) ** 2 : dir === 'up' ? Math.min(0, vy) ** 2 : vx * vx + vy * vy;
      const who = self ? 'You' : p.name;
      if (dir === 'all' && !v2) { plan.notes.push(`${cap(t.desc)} is not moving: still already.`); return; }
      if (v2) step(`take away their ${dir === 'down' ? 'downward ' : dir === 'up' ? 'upward ' : ''}momentum`, 0.5 * m * v2, '½mv²');
      if (dir === 'down') {
        step('bear them up for 1.5 s', 0.5 * m * (G * 1.5) ** 2 * 0.02, 'a little of ½m(gt)², the rest is borne, not spent');
        plan.notes.push(p.onGround ? `${who} ${self ? 'are' : 'is'} not falling now; for 1.5 s ${self ? 'you' : 'they'} will not move downward.`
          : vy > 0 ? `${who} ${self ? 'stop' : 'stops'} falling and ${self ? 'are' : 'is'} borne up 1.5 s; the fall counts from there.`
          : `${who} ${self ? 'are' : 'is'} rising, not falling: the rise goes on, and for 1.5 s ${self ? 'you' : 'they'} will not come down.`);
      } else if (dir === 'up' && !v2) plan.notes.push(`${who} ${self ? 'are' : 'is'} not moving upward.`);
      fx('halt', { dir, hold: dir === 'down' ? 1.5 : 0 }); return;
    }
    case 'burn': {
      const tun = partsNamed(p.body, 'tunica')[0], hair = partsNamed(p.body, 'capillus')[0];
      if (tun && !tun.burning) { step('heat 1 g of the linen tunic to 255 °C', 0.001 * 1300 * 235, 'm·c·ΔT; linen burns by itself'); fx('burn', { path: tun.path }); }
      else if (hair && !hair.burning) { step('heat 0.5 g of hair to 230 °C', 0.0005 * 1300 * 210, 'm·c·ΔT'); fx('burn', { path: hair.path }); }
      else { step('flesh is wet and will not catch: heat 1 kg of skin by 50 °C', 1 * 3500 * 50, 'm·c·ΔT'); fx('break', { paths: partsNamed(p.body, 'cutis').map(c => c.path), cause: 'burned' }); }
      return;
    }
    case 'extinguish': { const any = []; walk(p.body.root, x => { if (x.burning) any.push(x); }); if (!any.length) return; step('smother the burning linen and hair', 300, 'heat drawn out'); fx('extinguish'); return; }
    case 'heat': step(`raise ${m} kg of body 6 °C (lethal fever)`, m * 3500 * 6, 'm·c·ΔT'); fx('break', { paths: partsNamed(p.body, 'cerebrum').map(c => c.path), cause: 'cooked from within' }); return;
    case 'cool': case 'freeze': step(`chill ${m} kg of body 12 °C`, m * 3500 * 12, 'm·c·ΔT'); fx('break', { paths: partsNamed(p.body, 'cor').map(c => c.path), cause: 'frozen' }); return;
    case 'heal': case 'repair': {
      const J = healCost(p.body);
      const nk = unmendable(p.body);
      if (nk.length) plan.notes.push(`The ${nk.map(x => x.n).join(', ')} will not knit, whatever is spent (Plin. 11.37.208, 218). Only magic can do ${nk.length > 1 ? 'their' : 'its'} work now: set a ward.`);
      if (!J && !p.body.dead) return;
      if (p.body.dead && !(p.deadT > 0) && !ctx.rescue) { plan.notes.push('The body is gone: there is nothing left to heal.'); plan.ok = false; return; }
      step('re-knit broken tissue and make new blood', J, 'Σ bond energies + 20 kJ per kg blood');
      if (p.body.dead) plan.notes.push('If nothing torn out is missing, the body lives again.');
      fx('heal'); if (self) plan.selfHeal = true;
      return;
    }
    case 'ward':
      plan.ok = false; plan.refFail = true;
      plan.notes.push('A ward is not a wall: it must say what it does. Write it as a condition in the subjunctive, e.g. "si cor meum moveatur, reiungatur ad venam" or "si moriar, saner". Whenever the first happens, the second is done, and you pay for it then.');
      return;
    case 'light': lightOn(ctx, plan, step, t.pos, p.id); return;
    case 'create': createMatter(plan, step, 'a human being', m); return;
    case 'open': { const skin = partsNamed(p.body, 'cutis').find(n => regionOf(p.body, n)?.n === 'pectus'); if (!skin) { plan.notes.push(`${cap(t.desc)} lies open already.`); return; } step('cut open the skin of the breast', skin.brk, 'bond energy'); fx('break', { paths: [skin.path], cause: `opened ${by}` }); return; }
    case 'close': { const rent = []; walk(p.body.root, x => { if (x.broken && !x.torn && ['cutis', 'caro'].includes(x.n)) rent.push(x); }); if (!rent.length) { plan.notes.push(`${cap(t.desc)} is closed: no wound is open.`); return; } step(`close the ${rent.length} wounds`, mendCost(p.body, rent), 'Σ bond energies'); fx('mend', { paths: rent.map(x => x.path) }); return; }
    default: plan.notes.push(`A person cannot be made to "${act}".`); plan.ok = false;
  }
}
/** A named part of a body: Pliny's anatomy decides what its loss does (see body.js). */
function partAct(ctx, t, act, step, plan, o) {
  const p = t.p, I = o.instrument; plan.wardOf = p;
  const fx = (op, extra = {}) => plan.fx.push({ k: 'person', id: p.id, op, ...extra });
  const cause = I ? `${ctx.caster.name} by the ${I.name}` : `${ctx.caster.name}'s word`;
  // what the body goes without when this part is lost (body.js officia), and how soon that kills
  const effect = (n) => { const d = n.does.map(of => p.body.O[of]).filter(x => x?.en); return d.length ? d.map(x => `${x.en}: no more${x.mora === 0 ? ' — death at once' : x.mora ? ` — death in ${x.mora} s` : ''}`).join('; ') : null; };
  const inside = (n) => { const r = []; walk(n, x => { if (x !== n && !x.side && !x.fluid && !x.broken && x.brk > 0 && !x.children.length) r.push(x); }); return r.sort((a, b) => a.d - b.d); };
  const reach = (n) => n.children.length && !n.brk ? { J: 0, path: inside(n) } : I ? layeredCost(p.body, n) : { J: n.brk || 50, path: [n] };
  switch (act) {
    case 'break': case 'kill': case 'stop': case 'dig': case 'strike': {
      const paths = [];
      for (const n of t.nodes) {
        if (n.fluid) { step(`draw out ${n.mass} kg of ${n.n}`, n.mass * 20000, 'what it costs the body to make it'); fx('bleed', { kg: n.mass }); continue; }
        const r = reach(n);
        const whole = n.children.length && !n.brk;
        for (const q of r.path) { const last = whole || q === n; step(`${last ? (act === 'stop' ? 'stop' : 'destroy') : 'break through'} the ${q.n}${last && effect(q) ? ` → ${effect(q)}` : ''}`, q.brk || 50, last && q.note ? q.note : 'bond energy'); paths.push(q.path); }
      }
      if (paths.length) fx('break', { paths, cause });
      return;
    }
    case 'detach': case 'pull': case 'push': {
      for (const n of t.nodes) {
        const outer = !n.d || n.side || n.children.length;
        if (outer) step(`tear away the ${n.n}${effect(n) ? ` → ${effect(n)}` : ''}`, (n.bond || n.brk || 100) / (I ? 1 : 1), 'bond energy');
        else { const r = layeredCost(p.body, n); for (const q of r.path) step(`${q === n ? 'tear out' : 'open'} the ${q.n}`, q.brk || 50, 'bond energy'); }
      }
      const limbs = t.nodes.filter(n => !n.d || n.side || n.children.length);
      if (limbs.length) fx('detach', { paths: limbs.map(n => n.path), cause });
      const organs = t.nodes.filter(n => !limbs.includes(n));
      // an organ is torn out whole: the way to it is broken, the organ itself comes away and lands at the caster's feet
      const outer = organs.flatMap(n => layeredCost(p.body, n).path.filter(q => q !== n).map(q => q.path));
      if (outer.length) fx('break', { paths: outer, cause });
      if (organs.length) fx('detach', { paths: organs.map(n => n.path), cause, toward: center(ctx.caster) });
      return;
    }
    case 'burn':
      t.nodes.forEach(n => {
        if (n.material === 'linum' || n.n === 'capillus') { step(`heat 1 g of ${n.n === 'capillus' ? 'hair' : 'linen'} to ${n.ignite || 255} °C`, 0.001 * 1300 * ((n.ignite || 255) - 20), 'm·c·ΔT'); fx('burn', { path: n.path }); }
        else { step(`cook the ${n.n} (${n.mass} kg, +40 °C)`, n.mass * 3500 * 40, 'm·c·ΔT'); fx('break', { paths: [n.path], cause: 'burned' }); }
      });
      return;
    case 'heat': case 'cool': case 'freeze':
      t.nodes.forEach(n => step(`${act === 'heat' ? 'heat' : 'chill'} the ${n.n} (${n.mass} kg) 40 °C${effect(n) ? ` → ${effect(n)}` : ''}`, n.mass * 3500 * 40, 'm·c·ΔT'));
      fx('break', { paths: t.nodes.map(n => n.path), cause });
      return;
    case 'extinguish': if (!t.nodes.some(n => n.burning)) return; step('smother the flame', 300, ''); fx('extinguish'); return;
    case 'heal': case 'repair': {
      const torn = t.nodes.filter(n => n.detached);
      if (torn.length) plan.notes.push(`The ${torn[0].n} is torn out: healing cannot put it back. Join it back: "reiungatur".`);
      const nk = unmendable(p.body, t.nodes);
      if (nk.length) plan.notes.push(`The ${nk[0].n} does not knit, whatever is spent (Plin. 11.37.208, 218). Only magic can do its work now: set a ward.`);
      const J = mendCost(p.body, t.nodes);
      if (!J) return;
      step(`mend the ${t.nodes.map(n => n.n).join(', ')}`, J, 'Σ bond energies of the broken tissue');
      fx('mend', { paths: t.nodes.map(n => n.path) });
      return;
    }
    case 'light': lightOn(ctx, plan, step, t.pos, p.id); return;
    default: plan.notes.push(`That cannot be done to a ${t.nodes[0].n}.`); plan.ok = false;
  }
}

// ------------------------------------------------------------ trees and woods (Plin. 16.30-16.39)
const WOOD_F = { cortex: 0.08, alburnum: 0.2, caro: 0.3, os: 0.3, medulla: 0.04, vena: 0.04, sanguis: 0.04 };
const WOOD_ORDER = ['cortex', 'alburnum', 'caro', 'os', 'medulla'];
const RING = 1 / 12;                                         // a cut ring 5 cm wide in a 60 cm trunk
function treeTilesAll(w, tree) { return ['radix', 'truncus', 'ramus', 'frons'].flatMap(pt => w.treeTiles(tree, pt).map(q => ({ ...q, part: pt, m: MAT[w.get(q.x, q.y)] }))); }
function treeAct(ctx, t, act, step, plan, o) {
  const w = ctx.world, tree = t.tree, mats = w.mats;
  const trunk = w.treeTiles(tree, 'truncus'), tiles = treeTilesAll(w, tree);
  const prop = (m) => mats[m] || {};
  const massOf = (q) => (prop(q.m).density || 0) * TILE_VOL * (q.m === 'frons' ? 0.1 : 1);
  const mass = tiles.reduce((s, q) => s + massOf(q), 0);
  const away = Math.sign(t.pos.x - center(ctx.caster).x) || 1;
  switch (act) {
    case 'kill': {
      // Plin. 16.39.192: trees cut round into the pith are left standing so all the moisture drains out of them
      const tb = prop('arbor').break;
      const J = WOOD_ORDER.reduce((s, k) => s + WOOD_F[k], 0) * tb * RING;
      step('cut a ring through bark, sapwood, flesh and bone into the pith', J, 'Plin. 16.39.192: girdled into the pith, the sap runs out and the tree dies standing');
      plan.fx.push({ k: 'tree', id: tree.id, op: 'wither' });
      return;
    }
    case 'fall': case 'push': {
      const tb = prop('arbor').break;
      step('sever the trunk at its foot', tb, `fracture energy of one ${TILE_M} m trunk section`);
      plan.fx.push({ k: 'tree', id: tree.id, op: 'fell', dir: act === 'push' ? away : (Math.random() < 0.5 ? -1 : 1), from: 'truncus' });
      return;
    }
    case 'break': case 'dig': {
      const live = tiles.filter(q => q.part !== 'radix');
      const J = live.reduce((s, q) => s + (prop(q.m).break || 0), 0);
      step(`splinter the tree: ${live.length} sections of trunk, branch and leaf`, J, 'fracture energy of each');
      plan.fx.push({ k: 'tree', id: tree.id, op: 'shatter' });
      return;
    }
    case 'detach': case 'raise': case 'pull': case 'move': {
      const roots = w.treeTiles(tree, 'radix');
      step(`tear ${roots.length} sections of root out of the earth`, roots.length * (prop('radix').bond || 1200), 'bond of root in soil (Plin. 16.31.127-130 on roots)');
      if (act === 'raise') step(`lift the whole tree (${mass.toFixed(0)} kg) 1 m`, mass * G, 'mgh');
      else step(`topple ${mass.toFixed(0)} kg of tree`, mass * G * 0.3, 'raise its centre of mass over its foot');
      plan.fx.push({ k: 'tree', id: tree.id, op: 'fell', dir: act === 'pull' ? -away : away, from: 'radix' });
      return;
    }
    case 'burn': {
      const leaf = w.treeTiles(tree, 'frons')[0] || trunk[trunk.length - 1];
      if (!leaf) return;
      const pr = prop(MAT[w.get(leaf.x, leaf.y)]);
      step(`kindle 1 g of the ${MAT[w.get(leaf.x, leaf.y)] === 'frons' ? 'foliage' : 'trunk'}`, 0.001 * (pr.c || 1700) * ((pr.ignite || 300) - 20), 'm·c·ΔT; the tree burns by itself');
      plan.fx.push({ k: 'fire', x: leaf.x, y: leaf.y, t: 10 });
      return;
    }
    case 'extinguish': {
      const burning = tiles.filter(q => w.fire[q.y * W + q.x] > 0);
      if (!burning.length) return;
      step(`quench ${burning.length} burning sections`, 3000 * burning.length, 'heat drawn out');
      burning.forEach(q => plan.fx.push({ k: 'unfire', x: q.x, y: q.y }));
      return;
    }
    case 'heat': case 'cool': case 'freeze': {
      step(`${act === 'heat' ? 'heat' : 'chill'} ${mass.toFixed(0)} kg of tree by ${act === 'heat' ? 80 : 30} °C`, mass * 1700 * (act === 'heat' ? 80 : 30), 'm·c·ΔT');
      if (act === 'freeze') { step('freeze the sap', mass * WOOD_F.sanguis * 334000, 'm·L (Plin. 16.38.181: the sap is the tree\'s blood)'); plan.fx.push({ k: 'tree', id: tree.id, op: 'wither' }); }
      return;
    }
    case 'heal': case 'repair': plan.notes.push(tree.dead ? 'A dead tree does not live again.' : 'The tree is whole.'); if (tree.dead) plan.ok = false; return;
    case 'light': lightOn(ctx, plan, step, t.pos); return;
    case 'create': createMatter(plan, step, 'a tree', 800); return;
    default: plan.notes.push(`A tree cannot be made to "${act}".`); plan.ok = false;
  }
}
function treePartAct(ctx, t, act, step, plan, o) {
  const w = ctx.world, tree = t.tree, tb = (w.mats[t.part === 'truncus' ? 'arbor' : t.part]?.break) || 1500;
  const n = t.tiles.length;
  if (t.sub) {
    const sub = t.sub, i = WOOD_ORDER.indexOf(sub);
    if (['break', 'dig', 'kill', 'detach', 'stop', 'strike'].includes(act)) {
      if (flowPart(ctx, sub)) {
        const m = n * w.mats.arbor.density * TILE_VOL * WOOD_F.sanguis;
        step(`boil ${m.toFixed(0)} kg of sap out of the trunk`, m * 2.26e6, 'm·L of evaporation (Plin. 16.38.181: a tree\'s moisture is its blood)');
        plan.notes.push('Girdling to the pith would let it drain for far less ("arborem neca").');
        plan.fx.push({ k: 'tree', id: tree.id, op: 'wither' });
        return;
      }
      if (sub === 'cortex' && act === 'detach') {
        step(`strip the bark from ${n} trunk sections`, n * tb * WOOD_F.cortex, 'Plin. 16.38.182: for skin, bark — stripped, the tree dies');
        plan.fx.push({ k: 'tree', id: tree.id, op: 'wither' });
        return;
      }
      const layers = WOOD_ORDER.slice(0, i + 1);
      for (const L of layers) step(`${L === sub ? 'cut' : 'cut through'} the ${L} in a ring`, WOOD_F[L] * tb * RING * (L === sub ? 1 : 1), L === 'alburnum' ? 'Plin. 16.38.182: the fat of the tree, the softest wood' : L === 'os' ? 'Plin. 16.38.182: the bones, the best of the timber' : 'fracture energy');
      if (sub === 'os') { plan.notes.push('Its bones cut, the tree falls.'); plan.fx.push({ k: 'tree', id: tree.id, op: 'fell', dir: Math.sign(t.pos.x - center(ctx.caster).x) || 1, from: 'truncus' }); }
      else if (sub === 'medulla') { plan.notes.push('Cut to the pith, its moisture runs out (Plin. 16.39.192).'); plan.fx.push({ k: 'tree', id: tree.id, op: 'wither' }); }
      else plan.notes.push(`The ${sub} is wounded; the tree stands.`);
      return;
    }
    plan.notes.push(`That cannot be done to the ${sub} of a tree.`); plan.ok = false; return;
  }
  // a whole part: roots, trunk, branches, foliage
  if (['break', 'dig'].includes(act) || (act === 'detach' && t.part !== 'radix')) {
    const tiles = t.tiles;
    step(`${act === 'detach' ? 'tear off' : 'splinter'} ${tiles.length} sections of ${t.part}`, tiles.reduce((s, q) => s + ((act === 'detach' ? w.mats[MAT[w.get(q.x, q.y)]]?.bond : w.mats[MAT[w.get(q.x, q.y)]]?.break) || 0), 0), act === 'detach' ? 'bond energy' : 'fracture energy');
    tiles.forEach(q => plan.fx.push({ k: 'shatter', x: q.x, y: q.y, m: MAT[w.get(q.x, q.y)], drops: w.mats[MAT[w.get(q.x, q.y)]]?.drops || 'lignum' }));
    if (t.part === 'truncus' || t.part === 'radix') { plan.notes.push(t.part === 'radix' ? 'Without roots, the tree falls.' : 'The tree comes down.'); plan.fx.push({ k: 'tree', id: tree.id, op: 'fell', dir: Math.sign(t.pos.x - center(ctx.caster).x) || 1, from: 'truncus' }); }
    return;
  }
  // a part moved: it is cut where it grows from its parent part, and what grows from it goes with it (definitions:
  // "rāmus … quae ex truncō crēscit", "folium … quae ex rāmō crēscit")
  if (['fall', 'move', 'push', 'pull', 'raise', 'throw'].includes(act)) {
    const GF = ctx.lex.D?.growsFrom || {}, parent = GF[t.part];
    const tt = (pt) => tree.parts?.[pt] ? w.treeTiles(tree, pt) : [];
    const kids = (pt, seen = new Set([pt])) => Object.keys(GF).filter(k => GF[k] === pt && !seen.has(k) && (seen.add(k), true)).flatMap(k => [k, ...kids(k, seen)]);
    const carried = kids(t.part).filter(k => tt(k).length);
    const tiles = [...new Set([t.part, ...carried])].flatMap(pt => tt(pt));
    if (parent && tt(parent).length) step(`cut the ${t.part} where it grows from the ${parent}`, tb * 1.0, `fracture energy of one ${t.part} section (definition: "ex ${parent} crēscit")`);
    if (carried.length) plan.notes.push(`What grows from the ${t.part} goes with it: ${carried.join(', ')}.`);
    // cut from what is in the earth, everything above falls as a felled tree
    if (act === 'fall' && parent && !GF[parent]) { plan.fx.push({ k: 'tree', id: tree.id, op: 'fell', dir: Math.sign(t.pos.x - center(ctx.caster).x) || 1, from: t.part }); return; }
    const kg = tiles.reduce((s2, q) => s2 + (w.mats[MAT[w.get(q.x, q.y)]]?.density || 600) * TILE_VOL * (MAT[w.get(q.x, q.y)] === 'frons' ? 0.1 : 1), 0);
    const away = Math.sign(t.pos.x - center(ctx.caster).x) || 1;
    const [vx, vy, J1, how] = act === 'fall' ? [0, 0, 0, 'cut free, it falls: gravity does the rest'] : act === 'raise' ? [0, -Math.sqrt(2 * G * 2), kg * G * 2, 'mgh'] : [(act === 'pull' ? -away : away) * 4, act === 'throw' ? -3 : 0, 0.5 * kg * 16, '½mv²'];
    if (J1) step(`${act === 'raise' ? 'lift' : 'move'} ${kgText(kg)} of ${t.part}${carried.length ? ' and what grows from it' : ''}`, J1, how);
    plan.fx.push(...tiles.map(({ x, y }) => ({ k: 'block', x, y, m: MAT[w.get(x, y)], vx: vx * PXM, vy: vy * PXM })));
    return;
  }
  if (act === 'detach' && t.part === 'radix') return treeAct(ctx, { ...t, type: 'tree' }, 'detach', step, plan, o);
  if (act === 'kill') return treeAct(ctx, { ...t, type: 'tree' }, 'kill', step, plan, o);
  return tileAct(ctx, { ...t, type: 'tile', mat: MAT[w.get(t.tiles[0].x, t.tiles[0].y)] }, act, step, plan, o);
}
function silvaAct(ctx, t, act, step, plan, o) {
  // a wood is its trees: do the act to each, and pay for each
  const agg = new Map();
  for (const tree of t.trees) {
    treeAct(ctx, { type: 'tree', tree, pos: t.pos, desc: 'a tree' }, act, (what, J, how) => {
      const a = agg.get(what) || { what, J: 0, how, n: 0 }; a.J += J; a.n++; agg.set(what, a);
    }, plan, o);
    if (!plan.ok) return;
  }
  for (const a of agg.values()) step(`${a.n > 1 ? a.n + ' trees: ' : ''}${a.what}`, a.J, a.how);
}
/** A loose piece of wreckage. */
function pieceAct(ctx, t, act, step, plan, o) {
  const m = t.mass || 1, mat = ctx.world.mats[t.mat] || {};
  const fx = (extra) => plan.fx.push({ k: 'debris', group: t.group, ...extra });
  switch (act) {
    case 'raise': step(`lift ${m.toFixed(1)} kg 2 m`, m * G * 2, 'mgh'); fx({ vy: -Math.sqrt(2 * G * 2) * PXM }); return;
    case 'push': case 'pull': case 'move': case 'detach': { const dir = (act === 'pull' ? -1 : 1) * (Math.sign(t.pos.x - center(ctx.caster).x) || 1); step(`fling ${m.toFixed(1)} kg at 6 m/s`, 0.5 * m * 36, '½mv²'); fx({ vx: dir * 6 * PXM, vy: -2 * PXM }); return; }
    case 'break': case 'dig': case 'kill': step(`grind ${m.toFixed(1)} kg of ${t.mat} to nothing`, (mat.break || 300) * Math.max(0.1, m / ((mat.density || 1000) * TILE_VOL)) * 3, 'fracture energy, many times over'); fx({ remove: true }); return;
    case 'burn': if (!mat.ignite && t.mat !== 'caro') { plan.notes.push(`${t.mat} does not burn.`); plan.ok = false; return; } step(`burn ${m.toFixed(1)} kg of ${t.mat} away`, 0.001 * (mat.c || 1700) * ((mat.ignite || 300) - 20), 'm·c·ΔT; then it burns by itself'); fx({ burn: true }); return;
    default: plan.notes.push(`A loose ${t.piece.name} cannot be made to "${act}".`); plan.ok = false;
  }
}

// ------------------------------------------------------------ every thing is matter: any verb on any noun
// A thing is matter of some kind and mass, lying in the world or held inside something else (a stone in a pouch or
// in the rock, an organ in a body, a hinge in a door, a root in the earth), which it can leave at the cost of what
// holds it there. Whatever the words say of it, the magic does the cheapest physical thing that makes them true:
// what cannot be opened is cut open; a solid made to flow is first melted (or ground fine enough to pour); what
// is not alive is already "dead"; what is whole is already "healed". The special handlers above know how doors
// swing and trees fall; this is what every thing has in common, and where they have nothing to say.
const MELT_NONE = new Set(['lignum', 'arbor', 'herba', 'frons', 'linum', 'caro', 'radix', 'ramus']);
/** What a thing is, as matter: the same few facts for every kind of thing. */
export function matterOf(ctx, t) {
  const mats = ctx.world.mats, M_ = (m) => mats[m] || {};
  const tileMass = (m) => (M_(m).density || 1000) * TILE_VOL;
  switch (t.type) {
    case 'tile': return { mat: t.mat, mass: tileMass(t.mat) * t.tiles.length, inside: 'the ground', bond: (M_(t.mat).bond || 0) * t.tiles.length, burning: t.tiles.some(({ x, y }) => ctx.world.fire[y * W + x] > 0) };
    case 'piece': return { mat: t.mat, mass: t.mass || 1, inside: null, bond: 0 };
    case 'stone': return { mat: 'saxum', mass: 2, inside: t.from === 'pouch' ? 'your pouch' : 'the rock', bond: t.from === 'pouch' ? 0 : 150 };
    case 'door': return { mat: 'lignum', mass: DOOR.mass, inside: t.door.attached ? 'its doorway' : null, bond: t.door.attached ? t.door.hinges * DOOR.hingeBond + (t.door.locked ? DOOR.boltBond : 0) : 0, burning: t.door.fire > 0 };
    case 'doorpart': return { mat: 'ferrum', mass: t.part === 'cardo' ? 0.5 : 0.3, inside: 'the door', bond: t.part === 'cardo' ? DOOR.hingeBond : DOOR.boltBond };
    case 'person': return { mat: 'caro', mass: 70, alive: !t.p.body.dead, inside: null, bond: 0, burning: partsNamed(t.p.body, 'tunica').some(n => n.burning) };
    case 'part': { const n = t.nodes[0]; return { mat: n.material || (n.aka?.includes('os') ? 'saxum' : 'caro'), mass: t.nodes.reduce((s, x) => s + (x.mass || 0.1), 0), alive: !t.p.body.dead, inside: `${t.p.name}'s body`, bond: t.nodes.reduce((s, x) => s + (x.bond || x.brk || 100), 0), burning: t.nodes.some(x => x.burning) }; }
    case 'tree': return { mat: 'arbor', mass: 2000, alive: !t.tree.dead && ctx.world.treeAlive(t.tree), inside: 'the earth', bond: ctx.world.treeTiles(t.tree, 'radix').length * (M_('radix').bond || 1200), burning: !!t.burning };
    case 'treepart': return { mat: t.part === 'truncus' ? 'arbor' : t.part, mass: t.tiles.length * tileMass('arbor'), alive: !t.tree.dead, inside: 'the tree', bond: t.tiles.length * (M_(t.part === 'truncus' ? 'arbor' : t.part).bond || 1000) };
    case 'silva': return { mat: 'arbor', mass: 2000 * t.trees.length, alive: true, inside: 'the earth', bond: 0 };
    case 'fire': case 'light': case 'air': case 'energy': return { immaterial: true };
  }
  return { mat: null, mass: 1, inside: null, bond: 0 };
}
/** The thing let go of what holds it and set moving at (vx, vy) m/s: the fx for each kind of thing. */
function freeFx(ctx, t, vx, vy) {
  const P = (v) => v * PXM;
  switch (t.type) {
    case 'tile': return t.tiles.map(({ x, y }) => ({ k: 'block', x, y, m: t.mat, vx: P(vx), vy: P(vy) }));
    case 'piece': return [{ k: 'debris', group: t.group, vx: P(vx), vy: P(vy) }];
    case 'stone': { const id = `st${Math.random().toString(36).slice(2, 8)}`, at = t.from === 'pouch' ? { x: center(ctx.caster).x, y: ctx.caster.y + 10 } : t.pos; return [...(t.from === 'pouch' ? [{ k: 'inv', item: 'lapis', n: -1 }] : []), { k: 'stone', id, x: at.x, y: at.y, vx: P(vx), vy: P(vy) }]; }
    case 'door': return [{ k: 'door', id: t.door.id, set: { attached: false, hinges: 0, locked: false, open: true, vx: P(vx), vy: P(vy) } }];
    case 'doorpart': return [{ k: 'door', id: t.door.id, set: t.part === 'cardo' ? { hinges: Math.max(0, t.door.hinges - 1) } : { locked: false } }];
    case 'person': return [{ k: 'person', id: t.p.id, op: 'vel', vx: P(vx), vy: P(vy) }];
    case 'part': return [{ k: 'person', id: t.p.id, op: 'detach', paths: t.nodes.map(n => n.path), cause: `${ctx.caster.name}'s word`, toward: { x: t.pos.x + vx * 20, y: t.pos.y - 10 } }];
    case 'tree': return [{ k: 'tree', id: t.tree.id, op: 'fell', dir: Math.sign(vx) || 1, from: 'radix' }];
    case 'treepart': return t.tiles.map(({ x, y }) => ({ k: 'shatter', x, y, m: MAT[ctx.world.get(x, y)], drops: 'lignum' }));
    case 'silva': return t.trees.map(tree => ({ k: 'tree', id: tree.id, op: 'fell', dir: Math.sign(vx) || 1, from: 'radix' }));
  }
  return [];
}
/** The thing as a liquid, let go at vx m/s: whatever it was, it is now drops of its own stuff, which fall, pool and,
 *  a tile's worth together, lie as a body of that liquid (liquid.js: the one rule of every liquid). */
function pourFx(ctx, t, v, vx) {
  const rho = ctx.world.mats[v.mat]?.density || 1000, l = (v.mass || 0) / rho * 1000, at = t.pos || { x: 0, y: 0 };
  const gone = t.type === 'tile' ? [] : t.type === 'tree' ? [{ k: 'tree', id: t.tree.id, op: 'pour' }] : t.type === 'silva' ? t.trees.map(tr => ({ k: 'tree', id: tr.id, op: 'pour' })) : unmakeFx(ctx, t);
  return [...gone, { k: 'pour', mat: v.mat, l, x: at.x, y: at.y, vx: vx * PXM, vy: -20, tiles: t.tiles || null }];
}
/** The thing broken into the pieces it is made of. */
function breakFx(ctx, t) {
  switch (t.type) {
    case 'tile': return t.tiles.map(({ x, y }) => ({ k: 'shatter', x, y, m: t.mat, drops: ctx.world.mats[t.mat]?.drops || t.mat }));
    case 'piece': return [{ k: 'debris', group: t.group, remove: true }];
    case 'stone': return t.from === 'pouch' ? [{ k: 'inv', item: 'lapis', n: -1 }] : [];
    case 'door': return [{ k: 'door', id: t.door.id, set: { broken: true, attached: false } }];
    case 'doorpart': return freeFx(ctx, t, 0, 0);
    case 'person': return [{ k: 'person', id: t.p.id, op: 'break', paths: partsNamed(t.p.body, 'os').map(n => n.path), cause: `${ctx.caster.name}'s word` }];
    case 'part': return [{ k: 'person', id: t.p.id, op: 'break', paths: t.nodes.map(n => n.path), cause: `${ctx.caster.name}'s word` }];
    case 'tree': return [{ k: 'tree', id: t.tree.id, op: 'shatter' }];
    case 'treepart': return freeFx(ctx, t, 0, 0);
    case 'silva': return t.trees.map(tree => ({ k: 'tree', id: tree.id, op: 'shatter' }));
  }
  return [];
}
const breakJ = (ctx, t, v) => {
  const mp = ctx.world.mats[v.mat] || {};
  if (t.type === 'part') return t.nodes.reduce((s, n) => s + (n.brk || 50), 0);
  if (t.type === 'stone') return 150;
  const tileMass = (mp.density || 1000) * TILE_VOL;
  return (mp.break || 300) * Math.max(0.05, v.mass / tileMass);
};
/** Any act on any thing, made true by the cheapest physical event. */
export function physical(ctx, t, act, step, plan, o = {}) {
  plan.ok = true;
  const v = matterOf(ctx, t), say = (m) => plan.notes.push(m), mp = ctx.world.mats[v.mat] || {};
  const name = t.desc || 'it';
  if (v.immaterial) return immaterial(ctx, t, act, step, plan);
  const fx = (list) => plan.fx.push(...list);
  const away = Math.sign((t.pos?.x ?? 0) - center(ctx.caster).x) || 1;
  const leave = () => {};               // nothing is torn free by moving it (moveJoined has moved what is joined)
  const thermal = (dT, what) => step(`${what} ${v.mass.toFixed(v.mass < 10 ? 1 : 0)} kg of ${v.mat || 'it'} by ${Math.abs(dT)} °C`, v.mass * (mp.c || 1500) * Math.abs(dT), 'm·c·ΔT');
  switch (act) {
    case 'open': {
      // nothing in it opens: the magic makes an opening, by breaking through it
      say(`${cap(name)} has no door or lid of its own: to open it, the magic cuts it open.`);
      if (t.type === 'person') { const skin = partsNamed(t.p.body, 'cutis').find(n => regionOf(t.p.body, n)?.n === 'pectus'); if (skin) { step('cut open the skin of the breast', skin.brk, 'bond energy'); fx([{ k: 'person', id: t.p.id, op: 'break', paths: [skin.path], cause: `opened by ${ctx.caster.name}'s word` }]); } return; }
      step(`split ${name}`, breakJ(ctx, t, v) / 2, 'fracture energy of one cut through it'); fx(breakFx(ctx, t)); return;
    }
    case 'close': {
      // a rent part is open: to close it is to join its edges, and some parts never knit (membrana, nervus)
      if (t.type === 'part') {
        const rent = []; t.nodes.forEach(n => walk(n, x => { if (x.broken && !x.torn) rent.push(x); }));
        const never = rent.filter(x => x.nomend);
        if (never.length) { say(`${cap(name)} is rent, and a ${never[0].n} does not knit: the magic makes a new one in its place.`); never.forEach(x => { step(`make a new ${x.n} (${kgs(x.mass || 0.05)} of living flesh)`, (x.mass || 0.05) * FLESH_J, 'the energy flesh holds'); fx([{ k: 'person', id: t.p.id, op: 'regrow', path: x.path }]); }); }
        if (rent.length) { step(`join the edges of the ${rent.map(x => x.n).join(', ')}`, mendCost(t.p.body, rent), 'Σ bond energies'); fx([{ k: 'person', id: t.p.id, op: 'mend', paths: rent.map(x => x.path) }]); return; }
      }
      if (t.type === 'person' || t.type === 'part') { const p = t.p, open = []; walk(p.body.root, x => { if (x.broken && !x.torn && (x.n === 'cutis' || x.n === 'caro')) open.push(x); }); if (open.length) { step(`close ${open.length} open wound${open.length > 1 ? 's' : ''}`, mendCost(p.body, open), 'Σ bond energies'); fx([{ k: 'person', id: p.id, op: 'mend', paths: open.map(x => x.path) }]); return; } }
      say(`${cap(name)} has no opening: it is shut already.`); return;
    }
    case 'kill': if (!v.alive) { say(`${cap(name)} was never alive: it is as dead as it can be.`); return; } step(`break ${name} past living`, breakJ(ctx, t, v), 'fracture energy'); fx(breakFx(ctx, t)); return;
    case 'heal': case 'repair': {
      if (t.type === 'tree' && !v.alive) { say('A dead tree\'s living tissue is gone: to make it live, the magic must make a living tree again.'); createMatter(plan, step, 'a living tree', 800); return; }
      say(`${cap(name)} is whole in itself: nothing needs mending.`); return;
    }
    case 'flow': {
      // "fluere: sīcut aqua movērī": it moves as water moves. Where the words send it, it runs there
      const runTo = () => {
        if (!ctx.intent.goal) return false;
        say(`Able to run like water, ${name} runs where the words send it.`);
        // into a body it runs as any liquid does: it fills it (contentsAct)
        const g = ctx.intent.goal.rel === 'in' ? resolve(ctx, ctx.intent.goal, 'move') : null;
        if (g?.type === 'person') {
          const rho = mp.density || 1000, l = v.mass / rho * 1000, from = t.pos || pos, to = center(g.p), d = Math.hypot(to.x - from.x, to.y - from.y) / PXM;
          step(`run ${kgs(v.mass)} of it ${d.toFixed(1)} m into ${g.desc}`, 0.5 * v.mass * 16 + v.mass * G * Math.max(0, (from.y - to.y) / PXM), '½mv² + mgh');
          plan.fx.push(...unmakeFx(ctx, t), { k: 'stream', x: from.x, y: from.y, to: g.p.id, mat: v.mat, l }, { k: 'contents', id: g.p.id, op: 'add', kind: 'water', stuff: v.mat, l, delay: Math.min(1.2, Math.max(0.4, d / 12)) });
          return true;
        }
        placeAct(ctx, t, step, plan, {}); return true;
      };
      const liquidNow = mp.fluid || (t.tiles?.length && t.tiles.every(q => ctx.world.isLiquid?.(q.x, q.y)));
      const poured = !['person', 'part', 'door', 'doorpart'].includes(t.type);
      if (liquidNow) { if (runTo()) return; step(`set ${name} flowing at 2 m/s`, 0.5 * v.mass * 4, '½mv²'); leave(); fx(poured ? pourFx(ctx, t, v, away * 2) : freeFx(ctx, t, away * 2, 0)); return; }
      if (mp.melt != null && !MELT_NONE.has(v.mat)) {
        // a solid flows once it is molten: heat it to its melting point, then melt it
        step(`heat ${v.mass.toFixed(v.mass < 10 ? 1 : 0)} kg of ${v.mat} to its melting point (${mp.melt} °C)`, v.mass * (mp.c || 800) * (mp.melt - 20), 'm·c·ΔT');
        step(`melt it (${(mp.fusion / 1000).toFixed(0)} kJ/kg)`, v.mass * mp.fusion, 'm·L of fusion');
        say(`Molten, ${name} is a liquid, and flows.`); if (runTo()) return; leave(); fx(poured ? pourFx(ctx, t, v, away * 1.5) : freeFx(ctx, t, away * 1.5, 0)); return;
      }
      // what does not melt (wood, flesh, leaves) flows only when ground fine enough to pour
      step(`grind ${name} fine enough to pour`, breakJ(ctx, t, v) * 3, 'fracture energy, many times over');
      say(`${cap(name)} does not melt: ground to dust and pulp, it pours as a liquid.`); if (runTo()) return; fx(poured ? pourFx(ctx, t, v, away) : breakFx(ctx, t)); return;
    }
    case 'stanch': say(`${cap(name)} is not flowing: there is nothing to stop.`); return;
    case 'burn': {
      if (mp.ignite) { step(`heat 1 g of ${v.mat} to ignition (${mp.ignite} °C)`, 0.001 * (mp.c || 1500) * (mp.ignite - 20), 'm·c·ΔT; then it burns by itself'); fx(t.type === 'piece' ? [{ k: 'debris', group: t.group, burn: true }] : (t.tiles || []).map(({ x, y }) => ({ k: 'fire', x, y, t: 10 }))); return; }
      say(`${cap(name)} does not catch fire: the magic makes it glow as fire does.`); thermal(680, 'heat'); fx((t.tiles || []).map(({ x, y }) => ({ k: 'glow', x, y }))); return;
    }
    case 'heat': thermal(80, 'heat'); fx((t.tiles || []).map(({ x, y }) => ({ k: 'glow', x, y }))); return;
    case 'cool': thermal(30, 'cool'); return;
    case 'freeze': thermal(40, 'chill'); if (mp.latent) step('freeze it', v.mass * mp.latent, 'm·L'); return;
    case 'light': lightOn(ctx, plan, step, t.pos || ctx.cursor); return;
    case 'darken': case 'extinguish': if (v.burning) { step(`quench ${name}`, 3000, 'heat drawn out of flame and fuel'); fx(t.type === 'person' ? [{ k: 'person', id: t.p.id, op: 'extinguish' }] : t.type === 'door' ? [{ k: 'door', id: t.door.id, set: { fire: 0 } }] : (t.tiles || []).map(({ x, y }) => ({ k: 'unfire', x, y }))); return; } say(`${cap(name)} gives no light and holds no fire: it is dark already.`); return;
    case 'stop': say(`${cap(name)} is not moving: it is still already.`); return;
    case 'sleep': say(`${cap(name)} has no senses to still: it is as asleep as it can be.`); return;
    case 'turn': {
      // half a turn in half a second: ½Iω², I = mL²/12 for a thing of length L
      const L = t.type === 'piece' ? Math.max(0.1, (t.piece.len || 8) / PXM) : t.type === 'door' ? 2 : t.type === 'tree' ? 6 : t.type === 'part' ? 0.15 : 0.5, w = 2 * Math.PI, Iz = v.mass * L * L / 12;
      if (t.type === 'door' && t.door.attached) { say('A door turns on its hinges: turned, it swings.'); return doorAct(ctx, t, t.door.open ? 'close' : 'open', step, plan, o); }
      if (t.type === 'part') { step(`turn ${name} about in its place`, 0.5 * Iz * w * w, '½Iω², I = mL²/12'); say(`${cap(name)} is turned where it lies in the body, and stays joined.`); return; }
      leave();
      if (t.type === 'tree') say('A rooted tree turns only once its roots are torn: it is turned over, and falls.');
      step(`turn ${name} about (${v.mass.toFixed(v.mass < 10 ? 1 : 0)} kg, ${L.toFixed(1)} m long, half a turn in ½ s)`, 0.5 * Iz * w * w, '½Iω², I = mL²/12');
      if (t.type === 'piece') fx([{ k: 'debris', group: t.group, turn: true }]);
      else if (t.type === 'door') fx([{ k: 'door', id: t.door.id, set: { open: !t.door.open } }]);
      else if (t.type === 'tree') fx(freeFx(ctx, t, 1, 0));
      else if (t.type === 'tile') { say(`${cap(name)} is turned over in its place: one side of it is like the other.`); }
      else fx(freeFx(ctx, t, 0, -1));
      return;
    }
    case 'break': case 'dig': case 'strike':
      if (ctx.world.mats[v.mat]?.fluid) { step(`scatter ${name}`, 0.5 * (v.mass || 1) * 9, '½mv² at 3 m/s: water has no bonds; it is broken by being thrown apart'); fx(freeFx(ctx, t, away * 2, -3)); return; }
      step(`break ${name}`, breakJ(ctx, t, v), 'fracture energy'); fx(breakFx(ctx, t)); return;
    case 'raise': leave(); step(`lift ${v.mass.toFixed(1)} kg 2 m`, v.mass * G * 2, 'mgh'); fx(freeFx(ctx, t, 0, -Math.sqrt(2 * G * 2))); return;
    case 'fall': leave(); say(`Let go, ${name} falls by itself.`); fx(freeFx(ctx, t, 0, 0)); return;
    case 'move': case 'push': case 'pull': case 'detach': case 'throw': {
      leave(); const s = act === 'detach' ? 1 : 6, dir = act === 'pull' ? -away : away;
      step(`fling ${v.mass.toFixed(1)} kg at ${s} m/s`, 0.5 * v.mass * s * s, '½mv²'); fx(freeFx(ctx, t, dir * s, -1)); return;
    }
    case 'join': say(`Joined to what? Name it ("ad ...").`); plan.ok = false; return;
    case 'create': return createThing(ctx, { lemma: t.n || ctx.intent.patient?.lemma }, act, step, plan, t);
  }
  say(`Nothing physical answers to "${act}".`); plan.ok = false;
}
/** Fire, light, the air: no body of their own, but the words still say what happens to them. */
function immaterial(ctx, t, act, step, plan) {
  const at = ctx.intent.goal ? (resolve(ctx, ctx.intent.goal, act).pos || ctx.cursor) : ctx.cursor;
  const OUT = ['extinguish', 'cool', 'freeze', 'stop', 'break', 'kill', 'close', 'darken', 'dig', 'strike', 'stanch'];
  const MORE = ['create', 'burn', 'heat', 'open', 'heal', 'repair', 'light'];
  if (t.type === 'energy') return energyAct(ctx, t, act, step, plan);
  if (t.type === 'fire') {
    if (OUT.includes(act)) return fireAct(ctx, t, 'extinguish', step, plan);
    if (MORE.includes(act)) return fireAct(ctx, t, 'create', step, plan);
    // fire carried elsewhere: kindle it there and put it out here
    fireAct(ctx, { ...t }, 'extinguish', step, plan);
    return fireAct({ ...ctx, cursor: at }, t, 'create', step, plan);
  }
  if (t.type === 'light') {
    if (OUT.includes(act)) return lightAct(ctx, t, 'darken', step, plan);
    return lightOn(ctx, plan, step, at);
  }
  if (t.type === 'air') {
    if (act === 'burn' || act === 'light') { step('hold 1 m³ of air at 900 °C for a moment', 1.2 * 1005 * 880, 'm·c·ΔT of air'); plan.fx.push({ k: 'flash', x: at.x, y: at.y }); return; }
    step(`${OUT.includes(act) ? 'still' : 'stir'} a cubic metre of air`, 0.5 * 1.2 * 100, '½mv²');
    plan.notes.push(OUT.includes(act) ? 'The air goes still; it closes again behind whatever passed through it.' : 'A gust of wind blows.');
  }
}

// ------------------------------------------------------------ bringing into being what is not there
// When nothing in the world answers to the words, the magic makes the thing, by the cheaper of two ways:
// shape it out of the matter it is made of, wherever that is nearest (cut out, then carried: fracture + ½mv² + mgh),
// or call it out of nothing (E = mc²). Then the rest of the words happen to it.
const KG = { person: 70, enemy: 70, dummy: 70, door: DOOR.mass, stone: 2, 'thing:arbor': 2000, 'material:linum': 0.8 };
const FLESH_J = 7e6;              // J per kg: what flesh holds (and gives, eaten); what building it costs
const SRC_TILE = { lignum: ['lignum', 'arbor'], saxum: ['saxum'], terra: ['terra', 'herba'], ferrum: ['ferrum'], aurum: ['aurum'], argentum: ['argentum'], aqua: ['aqua'], harena: ['harena'], gemma: ['gemma'], herba: ['herba'], linum: [] };
/** What a noun would be made of, if it had to be made: [{ mat, kg }], its mass, and its sprite's colour. */
function makeup(ctx, lemma) {
  const comp = ctx.comp, ref = refOf(ctx, lemma) || '', e = ctx.lex.entries.get(lemma);
  const spec = comp?.things?.[lemma] || comp?.things?.[{ person: 'homo', enemy: 'homo', dummy: 'homo', door: 'ianua', stone: 'lapis', 'thing:arbor': 'arbor' }[ref]];
  const leaves = [];
  const walkSpec = (s) => { if (s.parts?.length) s.parts.forEach(q => { for (let k = 0; k < (q.count || 1); k++) walkSpec(q); }); else if (s.mass) leaves.push({ mat: s.material || 'caro', kg: s.mass }); };
  if (spec?.mass && (spec.material || !spec.parts)) leaves.push({ mat: spec.material || 'caro', kg: spec.mass });
  else if (spec) walkSpec(spec);
  if (ref.startsWith('tile:')) { const m = ref.slice(5), d = ctx.world.mats[m]?.density || 1000; leaves.push({ mat: m, kg: d * TILE_VOL }); }
  if (ref.startsWith('part:')) { let kg = 0.2; walk({ children: [] }, () => {}); const find = (s) => { for (const q of s.parts || []) { if (q.n === ref.slice(5)) { kg = q.mass || kg; return true; } if (find(q)) return true; } }; if (comp?.things?.homo) find(comp.things.homo); leaves.push({ mat: 'caro', kg }); }
  if (!leaves.length && KG[ref]) leaves.push({ mat: ref === 'thing:arbor' ? 'lignum' : 'caro', kg: KG[ref] });
  if (!leaves.length && comp?.animalia?.[lemma]) leaves.push({ mat: 'caro', kg: comp.animalia[lemma] });
  const known = leaves.length > 0;
  if (!known) leaves.push({ mat: null, kg: 1 });
  const kg = leaves.reduce((s, l) => s + l.kg, 0);
  const main = leaves.slice().sort((a, b) => b.kg - a.kg)[0].mat;
  // a body is made of its own flesh: what it would wear (a tunic) is not the body, and is not made with it
  if (ref === 'person' || ref.startsWith('animal:')) for (let i = leaves.length - 1; i >= 0; i--) if (leaves[i].mat && leaves[i].mat !== 'caro') leaves.splice(i, 1);
  // one stuff is made at once, not part by part
  { const by = new Map(); for (const l of leaves) by.set(l.mat, (by.get(l.mat) || 0) + l.kg); leaves.length = 0; for (const [mat, kg] of by) leaves.push({ mat, kg }); }
  // a kind of man ('person': puer, fēmina, rēx …) is made as a person, of its kind's weight
  if (ref === 'person' && comp?.animalia?.[lemma] && leaves.length) { const k = comp.animalia[lemma] / (leaves.reduce((s, l) => s + l.kg, 0) || 1); leaves.forEach(l => { l.kg *= k; }); }
  return { creature: ref.startsWith('animal:') || ref === 'person', human: ref === 'person', leaves, kg: leaves.reduce((t, l) => t + l.kg, 0), mat: main, known, color: ctx.world.mats[main]?.color || { caro: '#b06a55', linum: '#d8d0b8', lux: '#fff2b0' }[main] || '#8a7a6a', absent: e?.absent };
}
export function createThing(ctx, np, act, step, plan, existing = null) {
  const lemma = np.lemma, mk = makeup(ctx, lemma);
  if (mk.absent === 'abstract') { plan.ok = false; plan.notes.push(`"${lemma}" is not a body: there is no matter the magic could make it of.`); return; }
  const at = ctx.intent.goal ? (resolve(ctx, ctx.intent.goal, act).pos || ctx.cursor) : ctx.cursor;
  const c = center(ctx.caster), w = ctx.world;
  if (!mk.known) plan.notes.push(`What "${lemma}" is made of, the magic does not know: it makes 1 kg of it.`);
  if (!existing) plan.notes.push(`There is no ${lemma} here: to make the words true, the magic must first bring one into being.`);
  for (const l of mk.leaves) {
    // living flesh is built as a body builds it, from earth, water and what grows: at the energy flesh holds
    if (l.mat === 'caro') { step(`build ${kgs(l.kg)} of living flesh${mk.creature ? `, a ${lemma}` : ''} from earth, water and what grows`, l.kg * FLESH_J, 'the energy flesh holds, ~7 MJ/kg (what eating it gives)'); continue; }
    const srcs = (SRC_TILE[l.mat] || []).map(m => M[m]).filter(m => m !== undefined);
    const near = srcs.length ? w.nearestTile(Math.floor(c.x / TILE), Math.floor(c.y / TILE), 60, (m) => srcs.includes(m), 1)[0] : null;
    const fromNothing = l.kg * C_LIGHT * C_LIGHT;
    if (near) {
      const mp = w.mats[MAT[w.get(near.x, near.y)]] || {}, tileKg = (mp.density || 1000) * TILE_VOL;
      const d = Math.hypot((near.x + .5) * TILE - at.x, (near.y + .5) * TILE - at.y) / PXM;
      const J = (mp.break || 300) * Math.min(1, l.kg / tileKg) + 0.5 * l.kg * 25 + l.kg * G * Math.max(1, d / 10);
      if (J < fromNothing) {
        // matter is not made from nothing here: what is taken leaves the place it was taken from
        if (l.kg >= tileKg / 2) plan.fx.push({ k: 'tile', x: near.x, y: near.y, m: 'air' });
        step(`shape ${kgs(l.kg)} of ${l.mat} out of the nearest ${MAT[w.get(near.x, near.y)]}, ${d.toFixed(0)} m off, and carry it`, J, 'fracture + ½mv² + mgh'); continue;
      }
    }
    step(`call ${kgs(l.kg)} of ${l.mat === 'caro' ? `living flesh, to be ${lemma}` : l.mat || lemma} out of nothing`, fromNothing, `E = mc²${l.mat && !srcs.length ? `: there is no ${l.mat} in the world to shape it from` : ''}`);
  }
  const id = `mk${Math.random().toString(36).slice(2, 8)}`, len = Math.max(3, Math.min(24, Math.cbrt(mk.kg / 1000) * PXM));
  if (mk.creature) {
    // a creature is made alive, whole, on its feet: it does what such a creature does
    plan.fx.push({ k: 'animal', id: 'an' + id, kind: lemma, x: at.x, y: at.y, by: ctx.caster.id, kg: mk.human ? mk.kg : undefined, human: mk.human || undefined });
    if (mk.human) plan.notes.push(`Made by ${ctx.caster.name}: ${ctx.caster.name} is the one who made this ${lemma}.`);
    plan.targetPos = at;
    if (!['create', 'nothing'].includes(act)) {
      // then the rest of the words happen to it, as to any creature
      const kg = mk.human ? mk.kg : ctx.comp.animalia[lemma], b = buildBody(ctx.comp.things, null, mk.human ? 'homo' : lemma, kg);
      const p = { id: 'an' + id, name: lemma, isAnimal: mk.human ? null : lemma, maker: ctx.caster.id, body: b, x: at.x - 13, y: at.y - 19, w: 26, h: 19, vx: 0, vy: 0, face: 1, onGround: true, stunT: 0, events: {} };
      personAct(ctx, { type: 'person', p, pos: at, desc: `the new ${lemma}` }, act, step, plan, { instrument: null });
    }
    return;
  }
  plan.fx.push({ k: 'spawn', id, n: lemma, mat: mk.mat || 'res', mass: mk.kg, x: at.x, y: at.y - len, len, color: mk.color });
  plan.targetPos = at;
  if (act === 'create' || act === 'nothing') return;
  // then the rest of the words happen to what was made
  const made = { type: 'piece', group: id, piece: { name: lemma }, mat: mk.mat || 'res', mass: mk.kg, pos: at, desc: `the new ${lemma}`, n: lemma };
  const sub = { ...plan, notes: [], fx: [] };
  if ((ctx.intent.goal || ctx.intent.source) && ['move', 'push', 'pull', 'raise', 'fall'].includes(act)) placeAct(ctx, made, step, sub, {});
  else if (act === 'paint') paintAct(ctx, made, step, sub);
  else if (act === 'grow') growAct(ctx, made, step, sub, {}); else if (act === 'become') becomeAct(ctx, made, step, sub); else physical(ctx, made, act, step, sub);
  if (!sub.ok) { sub.ok = true; forceWay(ctx, made, act, step, sub, {}); }
  plan.fx.push(...sub.fx); plan.notes.push(...sub.notes);
}

// ------------------------------------------------------------ the canon: a spell never fails
/** When nothing in the world's own ways makes the words true, the magic does it by force, at what force costs:
 *  what a thing must first be made (parted, melted, given legs' work, set glowing) to do the act, it is made. */
function forceWay(ctx, t, act, step, plan, o) {
  const say = (m) => plan.notes.push(m), w = ctx.world, kg = massOfThing(ctx, t), mat = stuffOf(ctx, t), pos = t.pos || ctx.cursor;
  const away = Math.sign(pos.x - center(ctx.caster).x) || 1, mp = w.mats[mat] || {};
  plan.ok = true;
  say('The spell finds a way:');
  const isBody = t.type === 'person' || t.type === 'part';
  const p = isBody ? t.p : null;
  const moveFx = (vx, vy) => isBody ? [{ k: 'person', id: p.id, op: 'vel', vx: vx * PXM, vy: vy * PXM }] : t.type === 'tree' || t.type === 'silva' || t.type === 'treepart' ? freeFx(ctx, t, vx, vy) : t.type === 'part' ? [] : freeFx(ctx, t, vx, vy);
  const move = (vx, vy, what) => {
    if (!isBody && joined(ctx, t).land) for (const [a, J, h] of divideFromLand(ctx, t)) step(a, J, h);
    step(`${what} ${t.desc} (${kgs(kg)})`, 0.5 * kg * (vx * vx + vy * vy), '½mv²'); plan.fx.push(...moveFx(vx, vy));
  };
  switch (act) {
    case 'move': case 'push': return move(away * 6, -1, 'set moving');
    case 'pull': return move(-away * 6, -1, 'drag toward you');
    case 'throw': return move(away * 12, -3, 'hurl');
    case 'raise': return move(0, -Math.sqrt(2 * G * 2), 'lift 2 m');
    case 'fall': return move(0, 1, 'let fall');
    case 'turn': step(`turn ${t.desc} about`, 0.5 * kg * 0.3 * (2 * Math.PI) ** 2, '½Iω²'); if (t.type === 'piece') plan.fx.push({ k: 'debris', group: t.group, turn: true }); if (isBody) plan.fx.push({ k: 'person', id: p.id, op: 'turn' }); return;
    case 'walk': case 'jump': {
      // it has no legs that can do it: the magic does the legs' work, moving it as legs would
      say(`${cap(t.desc)} has no legs that can: the magic does their work.`);
      if (act === 'jump') return move(0, -Math.sqrt(2 * G * 1.2), 'spring 1.2 m up');
      const dir = Math.sign((ctx.intent.goal ? resolve(ctx, ctx.intent.goal, 'move').pos?.x : ctx.cursor.x) - pos.x) || 1;
      if (isBody) { step(`carry ${t.desc} along at a walking pace (${kgs(kg)})`, kg * 1.4 * 1.4 + kg * 5, '½mv² twice + holding it up'); plan.fx.push({ k: 'person', id: p.id, op: 'walk', dir, t: 3, to: null, carried: true }); return; }
      return move(dir * 1.4, -0.5, 'carry along at a walking pace');
    }
    case 'break': case 'dig': case 'detach': case 'kill': case 'strike': case 'open': {
      if (mp.fluid) { step(`scatter ${t.desc}`, 0.5 * kg * 9, '½mv² at 3 m/s: water has no bonds; it is broken by being thrown apart'); plan.fx.push(...freeFx(ctx, t, away * 2, -3)); return; }
      if (act === 'kill' && !isBody) say(`${cap(t.desc)} has no life to take: it is unmade instead.`);
      step(`${act === 'open' ? 'split' : 'break'} ${t.desc} (${kgs(kg)} of ${mat})`, bondsOf(ctx, mat, act === 'open' ? kg * 0.1 : kg, true), 'bond energy');
      plan.fx.push(...breakFx(ctx, t)); return;
    }
    case 'close': case 'repair': case 'heal': case 'stanch': {
      step(`remake what is broken in ${t.desc}`, bondsOf(ctx, mat, kg * 0.2), 'bond energy of what is made whole');
      if (t.type === 'door' || t.type === 'doorpart') plan.fx.push({ k: 'door', id: t.door.id, set: { broken: false, gone: false, attached: true, hinges: 2, open: act !== 'close' ? t.door.open : false, fire: 0 } });
      else if (t.type === 'tree' || t.type === 'silva') (t.trees || [t.tree]).forEach(tr => plan.fx.push({ k: 'tree', id: tr.id, op: 'revive' }));
      else if (isBody) plan.fx.push({ k: 'person', id: p.id, op: 'heal' });
      return;
    }
    case 'burn': case 'heat': {
      const T = act === 'burn' ? (mp.ignite || 1000) : 80;
      step(`heat ${kgs(kg)} of ${mat} to ${T} °C${act === 'burn' && !mp.ignite ? ': it will not burn, so it is made to glow' : ''}`, kg * (mp.c || 1000) * T, 'm·c·ΔT');
      if (t.tiles?.length) plan.fx.push(...t.tiles.slice(0, 40).map(({ x, y }) => mp.ignite ? { k: 'fire', x, y, t: 10 } : { k: 'glow', x, y }));
      else plan.fx.push({ k: 'flash', x: pos.x, y: pos.y });
      if (isBody && act === 'burn') plan.fx.push({ k: 'person', id: p.id, op: 'burn', path: partsNamed(p.body, 'cutis')[0]?.path });
      return;
    }
    case 'cool': case 'freeze': case 'extinguish': step(`draw heat from ${kgs(kg)} of ${mat}`, kg * (mp.c || 1000) * (act === 'freeze' ? 40 : 20), 'm·c·ΔT'); if (t.tiles?.length) plan.fx.push(...t.tiles.slice(0, 40).map(({ x, y }) => ({ k: 'unfire', x, y }))); return;
    case 'flow': if (isBody) return move(away * 2, 0, 'set flowing along the ground like water,');
      step(`grind ${t.desc} to grains that run like water`, bondsOf(ctx, mat, kg, true) * 2, 'bond energy of every grain');
      if (ctx.intent.goal) { plan.notes.push(`Ground to grains, ${t.desc} runs where the words send it.`); placeAct(ctx, t, step, plan, {}); return; }
      plan.fx.push(...breakFx(ctx, t), ...moveFx(away * 2, 0)); return;
    case 'stop': step(`hold ${t.desc} still`, 0.5 * kg * 1, '½mv²'); if (isBody) plan.fx.push({ k: 'person', id: p.id, op: 'halt', dir: 'all' }); else if (t.type === 'piece') plan.fx.push({ k: 'debris', group: t.group, vx: 0, vy: 0 }); return;
    case 'sleep': say(`${cap(t.desc)} never senses and does not move of itself: it sleeps already.`); return;
    case 'light': step(`make ${t.desc} shine for 10 s`, 100 * 10, '100 W of light'); plan.fx.push({ k: 'light', x: pos.x, y: pos.y, P: 100, dur: 10 }); return;
    case 'darken': step(`take the light from about ${t.desc}`, 10, ''); plan.fx.push({ k: 'unlight', x: pos.x, y: pos.y }); return;
    case 'join': {
      if (ctx.intent.goal || ctx.intent.at) return stickAct(ctx, t, ctx.intent.goal || ctx.intent.at, step, plan, o);
      const q = w.nearestTile(Math.floor(pos.x / TILE), Math.floor(pos.y / TILE), 20, (m) => w.solidMat(m), 1)[0];
      if (!q) { say('There is nothing near to join it to.'); return; }
      return stickAct(ctx, t, { lemma: MAT[w.get(q.x, q.y)], _near: q }, step, plan, o);
    }
    case 'create': return createThing(ctx, { lemma: t.n || ctx.intent.patient?.lemma }, act, step, plan, t);
  }
  step(`force ${t.desc} to it`, kg * G * 1, 'the least force that can be: a game rule for what has no physics of its own');
}

// ------------------------------------------------------------ being and becoming, waking, drinking, blowing, growing
/** How heavy a thing found in the world is. */
// ------------------------------------------------------------ what a body holds
// A body holds stuffs that are not solid: its blood, what water it has taken in, the air in its lungs (body.blood,
// body.water, body.air, in litres). Whether a stuff is a liquid or a gas is what its definition makes it (D.status).
// Moved out of a body, it leaves it, through a way the magic opens; moved in, it fills it, and the body swells.
// How full it is is a pressure on its walls: overfilled, the stretched walls push out (walls.stiff × how far past
// full); underfilled, the air outside pushes in (ATM × how far short of full). That pressure over the walls' area
// is the force on them. Past what the walls bear (compositions: walls.burst outward, walls.crush inward) they give
// way: outward it explodes, inward it implodes, crushed to the volume of its own flesh. Crushed further than any
// matter can bear, within its Schwarzschild radius (r = 2Gm/c², the work G·m²/r = ½mc²), it is a black hole.
export const HOLDS = { blood: 5, water: 0, air: 3 };            // a whole body, litres
const ATM = 101325, G_N = 6.674e-11;
export const WALLS = { stiff: 5e4, burst: 6e4, crush: 1.5e5 };
export const wallsOf = (comp) => ({ ...WALLS, ...(comp?.walls || {}) });
/** What a whole body holds (L): its own fluid and its breath, in proportion to its size. */
export const capOf = (b) => (b?.fluidFull || HOLDS.blood) * (HOLDS.blood + HOLDS.air) / HOLDS.blood;
/** The net pressure on the walls (Pa) at fullness f (held / what it holds): + outward, − inward. */
export const wallPressure = (W, f) => f >= 1 ? W.stiff * (f - 1) : -ATM * (1 - f);
/** The litres past which the walls burst. */
export const burstL = (b, comp) => { const W = wallsOf(comp); return capOf(b) * (1 + W.burst / W.stiff); };
export const BURST_L = burstL(null);                              // a man's
/** A body's mass (kg) and the area of its walls (m², as a sphere of its volume). */
export const bodyKg = (p, comp) => p?.isAnimal ? (p.kg || comp?.animalia?.[p.isAnimal] || 25) : (p?.kg || comp?.animalia?.homo || 70);
export const wallArea = (kg) => 4 * Math.PI * Math.cbrt(3 * (kg / 1000) / (4 * Math.PI)) ** 2;
// which store of a body a stuff goes to: its own fluid (the part of its makeup that is fluid, by name in the world
// data), its air (any gas, by its definition), or the water it has taken in (any other liquid, by its definition)
const contentKind = (ctx, lemma, body = null) => {
  const D = ctx.lex.D || {}, l = bareF(lemma || '');
  if (!l) return null;
  const st = D.status?.[l];
  if (st === 'object' || !st) return null;
  if (body && l === body.fluid) return 'blood';
  if (!body && ctx.persons?.some(p => p.body?.fluid === l)) return 'blood';
  return st === 'gas' ? 'air' : 'water';
};
const stuffName = (ctx, kind, body, lemma) => kind === 'blood' ? body?.fluid : bareF(lemma || '') || (kind === 'air' ? 'aer' : 'aqua');
export const heldBy = (b) => (b.blood || 0) + (b.water || 0) + (b.air ?? HOLDS.air);
/** A part that is itself a liquid or a gas by its definition (sanguis: ūmor …), or that its definition makes a way
 *  for one (vēna: pars corporis per quam sanguis movētur). */
function flowPart(ctx, l) {
  const D = ctx.lex.D || {}, b = bareF(l || '');
  return ['liquid', 'gas'].includes(D.status?.[b]) || ['liquid', 'gas'].includes(D.status?.[D.channel?.[b]]);
}
/** plēnus (primitive): "as much of what is named with it in the ablative as it can hold, short of bursting it". */
function fillAct(ctx, t, step, plan) {
  const it = ctx.intent, say = (m) => plan.notes.push(m);
  // full of what is named in the ablative; with nothing named, of what is all around it: the air
  let np = it.means || it.with;
  if (!np) { np = { lemma: 'aer', mods: [] }; say('With nothing named, it fills with what is all around it: the air.'); }
  const stuff = bareF(np.lemma);
  // what holds a liquid or a gas: a body, or a part of one that its definition makes hollow ("stomachus: in quā cibus
  // concoquitur", "pulmō: in quā āēr continētur"), however deep within things it lies
  const hollowNode = t.type === 'part' ? t.nodes.find(n => !n.fluid && ctx.lex.D?.hollow?.[bareF(n.n)] && !n.broken) : null;
  if (t.type !== 'person' && !hollowNode) return fillSolid(ctx, t, np, stuff, step, plan);
  const p = t.p, b = p.body;
  let kind = contentKind(ctx, np.lemma, b);
  if (!kind) {
    // a solid runs into it only as grains that run like water (fluere: "sīcut aqua movērī")
    const kg0 = (burstL(b, ctx.comp) - 0.5 - heldBy(b)) / 1000 * (ctx.world.mats[stuff]?.density || 1000);
    if (ctx.world.mats[stuff]) step(`grind ${kgs(kg0)} of ${stuff} to grains that run like water`, bondsOf(ctx, stuff, kg0, true) * 2, 'bond energy of every grain');
    say(`${cap(stuff)} is no liquid: ground to grains, it runs in as water does.`);
    kind = 'water';
  }
  const W = wallsOf(ctx.comp), partCap = hollowNode ? (hollowNode.holds || hollowNode.mass) : 0;
  // a part inside a body has only the room the body has too: filled, the body round it fills with it
  let l = hollowNode ? Math.min(partCap * (1 + W.burst / W.stiff) * 0.95 - (hollowNode.held || 0), burstL(b, ctx.comp) - 0.5 - heldBy(b)) : burstL(b, ctx.comp) - 0.5 - heldBy(b);
  const name = hollowNode ? t.desc : p === ctx.caster ? 'you' : p.name;
  // where it comes from: the nearest of it in the world, not the body being filled; the air is everywhere
  const src = kind === 'air' ? null : resolve(ctx, { ...np, mods: np.mods || [] }, 'move', { exclude: (c) => c.p === p });
  if (src?.p?.body) { const ob = src.p.body; l = Math.min(l, stuff === ob.fluid ? ob.blood : (ob[kind] || 0)); }   // another body gives only what it has
  if (l <= 0.05) { say(`${cap(name)} ${p === ctx.caster ? 'are' : 'is'} as full as a body can be: the words are already true.`); return; }
  const kg = l / 1000 * (ctx.world.mats[stuff]?.density || (kind === 'air' ? 1.2 : 1000));
  const at = center(p), from = src && src.type !== 'none' ? src.pos : null;
  if (kind !== 'air' && !from) step(`call ${kgs(kg)} of ${stuff} out of nothing`, kg * C_LIGHT * C_LIGHT, `E = mc²: there is no ${stuff} in the world to take`);
  const d = from ? Math.hypot(at.x - from.x, at.y - from.y) / PXM : 1;
  step(`run ${l.toFixed(1)} L of ${stuff} into ${name}${from ? `, from ${d.toFixed(0)} m off` : ''}`, 0.5 * kg * 16 + (kind === 'air' ? ATM * l / 1000 : kg * G * Math.max(0, (from ? from.y - at.y : 0) / PXM)), kind === 'air' ? '½mv² + p·ΔV' : '½mv² + mgh');
  if (from) plan.fx.push({ k: 'stream', x: from.x, y: from.y, to: p.id, mat: stuff, l });
  plan.fx.push({ k: 'contents', id: p.id, op: 'add', kind, l, stuff: kind === 'water' ? stuff : undefined, held: stuff, path: hollowNode?.path, from: src?.type === 'pool' ? { pool: src.pool.id } : src?.p ? { person: src.p.id } : src?.tiles ? { tiles: src.tiles.slice(0, Math.max(1, Math.round(l / 216))) } : null, delay: from ? Math.min(1.2, Math.max(0.4, d / 12)) : 0 });
  say(hollowNode ? `${cap(name)} fills with ${stuff} (it holds ${partCap} L), as full as it can be without bursting.` : `${cap(name)} ${p === ctx.caster ? 'fill' : 'fills'} with ${stuff}, as full as a body can be without bursting.`);
}
/** What has no hollow in it is full already, of its own stuff: a stone is full of stone, a bone of bone, a pool of its
 *  own liquid. More forced in splits a solid along its grain (it cracks: the work of breaking it), and what was
 *  forced in runs into the cracks and out of them; into a liquid it simply runs, and is more of it, or mixed. */
function fillSolid(ctx, t, np, stuff, step, plan) {
  const say = (m) => plan.notes.push(m), own = (t.type === 'part' ? t.nodes[0]?.n : null) || stuffOf(ctx, t) || 'itself';
  const liquid = t.type === 'pool' || (t.type === 'tile' && t.tiles?.every(q => ctx.world.isLiquid?.(q.x, q.y)));
  const rho = ctx.world.mats[stuff]?.density || (ctx.lex.D?.status?.[stuff] === 'gas' ? 1.2 : 1000);
  if (liquid) {
    const l = 5, kg = l / 1000 * rho;
    step(`run ${l} L of ${stuff} into ${t.desc}`, 0.5 * kg * 16, '½mv²');
    plan.fx.push({ k: 'pour', mat: stuff, l, x: t.pos.x, y: t.pos.y - 8, vx: 0, vy: 0 });
    say(`${cap(t.desc)} is a liquid, full of itself: what runs into it is ${stuff === own ? 'more of it' : 'mixed into it'}.`);
    return;
  }
  // a solid: forced fuller than full, it cracks; the magic does the breaking, and the stuff runs into the cracks
  const sub = castOne({ ...ctx, presetTarget: { ...t, noContents: true }, intent: { ...ctx.intent, action: 'break', means: null, with: null, agent: null, goal: null, source: null } });
  say(`${cap(t.desc)} is full already, of ${own}: there is no room in it. Forced in, the ${stuff} splits it: it cracks, and the ${stuff} runs into the cracks.`);
  plan.steps.push(...sub.steps.map(x => ({ ...x, what: `force ${stuff} into it: ${x.what}` }))); plan.fx.push(...sub.fx);
  if (sub.wardOf) plan.wardOf = sub.wardOf;
  const kg = (massOfThing(ctx, t) || 1) / (ctx.world.mats[own]?.density || 1000) * 0.05 * rho;    // the cracks: a twentieth of it
  if (ctx.lex.D?.status?.[stuff] === 'liquid' && t.pos) plan.fx.push({ k: 'pour', mat: stuff, l: kg / rho * 1000, x: t.pos.x, y: t.pos.y, vx: 0, vy: -20 });
}
function contentsAct(ctx, t, act, step, plan) {
  if (act === 'fill') { fillAct(ctx, t, step, plan); return true; }
  const it = ctx.intent, kind0 = contentKind(ctx, it.patient?.lemma);
  let kind = kind0;
  if (!kind || !['move', 'push', 'pull', 'throw', 'raise', 'fall', 'detach', 'drink'].includes(act)) return false;
  const personAt = (np) => { if (!np) return null; const c = resolve(ctx, np, 'move'); return c?.type === 'person' ? c.p : null; };
  const say = (m) => plan.notes.push(m);
  // into a body
  // into a body, or into a hollow part of one ("aqua in stomachum Simulācrī moveātur")
  const gC = it.goal && it.goal.rel === 'in' ? resolve(ctx, it.goal, 'move') : null;
  const intoNode = gC?.type === 'part' ? gC.nodes.find(n => !n.fluid && ctx.lex.D?.hollow?.[bareF(n.n)] && !n.broken) : null;
  const into = gC?.type === 'person' || intoNode ? gC.p : null;
  if (into && act !== 'drink') {
    const b = into.body, Wl = wallsOf(ctx.comp), nCap = intoNode ? (intoNode.holds || intoNode.mass) : 0;
    const room = intoNode ? nCap * (1 + Wl.burst / Wl.stiff) - (intoNode.held || 0) : burstL(b, ctx.comp) - heldBy(b); kind = contentKind(ctx, it.patient?.lemma, b) || kind;
    const STUFF_OF = { [kind]: stuffName(ctx, kind, b, it.patient?.lemma) };
    const have = t.type === 'pool' ? t.pool.l : t.type === 'tile' || t.tiles ? (t.tiles?.length || 1) * 216 : Infinity;
    // what is everywhere (the air) runs in until the thing is full; a body of it is driven in, all of it
    const endless = have === Infinity, l = endless ? Math.max(0, intoNode ? nCap - (intoNode.held || 0) : capOf(b) - heldBy(b)) : Math.min(have, room + (intoNode ? 0.05 * nCap : 0.5)), kg = kind === 'air' ? l * 0.0012 : l;
    step(`drive ${l.toFixed(1)} L of ${STUFF_OF[kind]} into ${intoNode ? `${into === ctx.caster ? 'your' : into.name + "'s"} ${intoNode.n}` : into === ctx.caster ? 'yourself' : into.name}`, 0.5 * kg * 16 + (kind === 'air' ? ATM * l / 1000 : kg * G * 1), kind === 'air' ? '½mv² + p·ΔV' : '½mv² + mgh');
    plan.fx.push({ k: 'contents', id: into.id, op: 'add', kind, l, stuff: kind === 'water' ? bareF(it.patient?.lemma) : undefined, held: bareF(it.patient?.lemma) || undefined, path: intoNode?.path, from: t.type === 'pool' ? { pool: t.pool.id } : t.tiles ? { tiles: t.tiles.slice(0, Math.ceil(l / 216)) } : null });
    if (intoNode) {        // the force on the part's own walls
      const f = ((intoNode.held || 0) + l) / nCap, P = wallPressure(Wl, f), part = `${into === ctx.caster ? 'your' : into.name + "'s"} ${intoNode.n}`;
      say(P > Wl.burst ? `So full (${(f * 100).toFixed(0)}% of the ${nCap} L it holds), the walls of ${part} are pushed out with ${(P / 1000).toFixed(0)} kPa, more than the ${(Wl.burst / 1000).toFixed(0)} kPa they bear: it bursts, and what was in it runs into the body.` : `${cap(part)} swells with it.`);
    } else { // the force on the walls, outward, against what they bear
      const W = wallsOf(ctx.comp), A = wallArea(bodyKg(into, ctx.comp)), f = (heldBy(b) + l) / capOf(b), P = wallPressure(W, f), who = into === ctx.caster ? 'your' : into.name + "'s";
      if (P > W.burst) say(`So full (${(f * 100).toFixed(0)}% of what it holds), the walls are pushed out with ${(P / 1000).toFixed(0)} kPa over ${A.toFixed(2)} m²: ${(P * A / 1000).toFixed(1)} kN, more than the ${(W.burst * A / 1000).toFixed(1)} kN ${who} walls bear. They give way outward: it explodes.`);
      else say(`${into === ctx.caster ? 'You swell' : into.name + ' swells'} with it${f > 1 ? `, rounded out: ${(P / 1000).toFixed(0)} kPa on the walls, ${(P * A / 1000).toFixed(1)} kN of the ${(W.burst * A / 1000).toFixed(1)} kN they bear` : ''}.`);
    }
    return true;
  }
  // out of a body: "sanguis ex Simulācrō moveātur", "āēr ex Simulācrō", "sanguis Simulācrī effluat"
  // out of a hollow part of a body ("aqua ex pulmōne Simulācrī moveātur"): what it holds, and only that
  const sC = it.source ? resolve(ctx, it.source, 'move') : null;
  const fromNode = sC?.type === 'part' ? sC.nodes.find(n => (n.held || 0) > 0) : null;
  if (fromNode) {
    const l = fromNode.held, who = sC.p === ctx.caster ? 'your' : sC.p.name + "'s";
    step(`draw ${l.toFixed(2)} L of ${fromNode.heldStuff} out of ${who} ${fromNode.n}`, 200 + 0.5 * l * 16, 'a way opened, and ½mv²');
    plan.fx.push({ k: 'contents', id: sC.p.id, op: 'out', kind: kind || 'water', l, path: fromNode.path, stuff: fromNode.heldStuff });
    return true;
  }
  const from = (t.type === 'part' && t.nodes?.every(n => contentKind(ctx, n.n)) ? t.p : null) || (it.source ? personAt(it.source) : null);
  if (!from || into === from) return false;
  kind = contentKind(ctx, it.patient?.lemma, from.body) || kind;
  const STUFF_OF = { [kind]: stuffName(ctx, kind, from.body, it.patient?.lemma) };
  const b = from.body, had = kind === 'air' ? (b.air ?? HOLDS.air) : b[kind] || 0, name = from === ctx.caster ? 'you' : from.name;
  if (had <= 0.05 && heldBy(b) < 0.3) {
    // nothing left to draw out: what the pull draws on is the body's own walls
    const W = wallsOf(ctx.comp), m = bodyKg(from, ctx.comp), A = wallArea(m), V = capOf(b) / 1000;
    if (!b.crushed) {
      // emptied, the air outside already presses in with a full atmosphere; the pull adds what the walls cannot bear
      step(`draw ${name}'s emptied walls in, past the ${(W.crush / 1000).toFixed(0)} kPa they bear (the air outside gives ${(ATM / 1000).toFixed(0)})`, (W.crush - ATM) * V + W.crush * V, 'pressure × the volume they are drawn in by');
      plan.fx.push({ k: 'contents', id: from.id, op: 'implode' });
      say(`There is nothing left in ${name} to draw out. Emptied, the air outside presses on the walls with ${(ATM * A / 1000).toFixed(0)} kN; the walls bear ${(W.crush * A / 1000).toFixed(0)} kN. The pull adds the rest: they give way inward, and the body implodes, crushed to the volume of its own flesh.`);
      return true;
    }
    // crushed already: what is left is matter itself; past what matter can bear, only a black hole is smaller
    const rs = 2 * G_N * m / C_LIGHT ** 2;
    step(`crush ${kgs(m)} within its Schwarzschild radius (${rs.toExponential(2)} m)`, 0.5 * m * C_LIGHT ** 2, 'G·m²/r at r = 2Gm/c²: ½mc²');
    plan.fx.push({ k: 'contents', id: from.id, op: 'collapse' });
    say(`Crushed already, there is nothing in ${name} but matter, and matter gives way no further except all the way: drawn in within ${rs.toExponential(2)} m, it is a black hole, and the hole swallows what comes near it.`);
    return true;
  }
  if (had <= 0.05) { say(`There is no ${STUFF_OF[kind]} left in ${name}: the words are already true.`); return true; }
  const kg = kind === 'air' ? had * 0.0012 : had;
  step(`open a way in ${name}'s skin`, 200, 'bond energy of a small opening');
  step(`draw ${had.toFixed(2)} L of ${STUFF_OF[kind]} out of ${name}`, 0.5 * kg * 16 + (kind === 'air' ? ATM * had / 1000 : 0), kind === 'air' ? '½mv² + p·V' : '½mv²');
  plan.fx.push({ k: 'contents', id: from.id, op: 'out', kind, l: had });
  return true;
}

/** The colours the colour words name, as the eye sees them. */
export const PAINT = { red: '#b8241c', white: '#f1ece0', black: '#1d1a1c', yellow: '#e9c23a', green: '#4c9a3c', blue: '#2e63bb', brown: '#7a4e2a', purple: '#6c2b7c' };
/** "lapis ruber fiat": a colour is what a surface gives back of light. To give a thing another, the magic remakes the
 *  stuff of its skin, a layer a tenth of a millimetre deep: the bonds of that much of it, unmade and made again. */
function paintAct(ctx, t, step, plan) {
  const col = ctx.intent.paint, kg = massOfThing(ctx, t), mat = stuffOf(ctx, t);
  const rho = ctx.world.mats[mat]?.density || 1000, vol = kg / rho, area = 6 * Math.cbrt(vol) ** 2, skin = area * 1e-4 * rho;
  step(`remake the skin of ${t.desc} (${(area).toFixed(2)} m², ${kgs(skin)}) to give back ${col} light`, 2 * bondsOf(ctx, mat, skin, true) + skin * 4e5, 'the bonds of a 0.1 mm layer, unmade and made again');
  const ref = t.type === 'person' || t.type === 'part' ? { person: t.p.id } : t.type === 'piece' ? { group: t.group } : t.type === 'door' || t.type === 'doorpart' ? { door: t.door.id } : t.type === 'stone' && t.group ? { group: t.group } : t.tiles ? { tiles: t.tiles } : t.type === 'pool' ? { pool: t.pool.id } : null;
  if (!ref) { plan.notes.push(`${cap(t.desc)} has no surface the magic can colour.`); return; }
  plan.fx.push({ k: 'paint', ...ref, color: PAINT[col] || col, name: col });
}
function massOfThing(ctx, t) {
  if (t.type === 'person' || t.type === 'part') return t.p.kg || (t.p.isAnimal ? 25 : 70);
  if (t.type === 'door' || t.type === 'doorpart') return DOOR.mass;
  if (t.type === 'stone') return 2;
  if (t.tiles?.length) return t.tiles.reduce((s, q) => s + (ctx.world.mats[MAT[ctx.world.get(q.x, q.y)]]?.density || 1000) * TILE_VOL, 0);
  return t.mass || 1;
}
const stuffOf = (ctx, t) => t.type === 'person' || t.type === 'part' ? 'caro' : t.type === 'door' || t.type === 'doorpart' ? 'lignum' : t.type === 'stone' ? 'saxum' : t.mat || 'lignum';
/** The bonds of so much of a stuff: what it takes to unmake it, or to make it (a game rule: the same both ways). */
const bondsOf = (ctx, mat, kg, unmake = false) => { if (mat === 'caro') return kg * (unmake ? 2000 : FLESH_J); const mp = ctx.world.mats[mat] || {}; return (mp.break || 300) * kg / ((mp.density || 1000) * TILE_VOL); };
/** Unmake a thing where it is (it is no more: no corpse, no pieces), for "est" to make it something else. */
function unmakeFx(ctx, t) {
  switch (t.type) {
    case 'piece': return [{ k: 'debris', group: t.group, remove: true }];
    case 'stone': return t.from === 'pouch' ? [{ k: 'inv', item: 'lapis', n: -1 }] : t.group ? [{ k: 'debris', group: t.group, remove: true }] : [];
    case 'door': case 'doorpart': return [{ k: 'door', id: t.door.id, set: { broken: true, attached: false, gone: true } }];
    case 'person': case 'part': return [{ k: 'person', id: t.p.id, op: 'unmake', cause: `made into something else by ${ctx.caster.name}'s word` }];
    case 'tree': case 'treepart': case 'silva': case 'tile': return (t.tiles || []).map(({ x, y }) => ({ k: 'tile', x, y, m: 'air' }));
  }
  return [];
}
/** "arbor est terra", "lapis est aqua", "simulācrum est lapis": the thing is made to be what the second noun names. */
/** A body become a body of another kind ("mūtā mē in canem", "Simulācrum fīat canis"). What both kinds have by their
 *  definitions (D.has: "animal: corpus quod animam habet") passes from the one to the other, and the one who had it
 *  lives on in the new body. Every part both bodies have is kept as it is; only what the one has and the other has
 *  not is unmade or built. Returns false when the words name no body the magic can give, or the two share nothing. */
function reshapeAct(ctx, t, step, plan) {
  const lemma = bareF(ctx.intent.into.lemma), ref = refOf(ctx, lemma) || '', A = ctx.comp?.animalia || {};
  const toKind = A[lemma] && lemma !== '_comment' ? lemma : ['person', 'enemy'].includes(ref) ? 'homo' : null;
  if (!toKind || t.type !== 'person') return false;
  const p = t.p, fromKind = p.isAnimal || 'homo', who = p === ctx.caster ? 'you' : p.name, say = (m) => plan.notes.push(m);
  const H = ctx.lex.D?.has || {}, kept = (H[bareF(fromKind)] || []).filter(x => (H[lemma] || H[toKind] || []).includes(x));
  if (!kept.length) return false;
  if (toKind === fromKind) { say(`${cap(who)} ${p === ctx.caster ? 'are' : 'is'} a ${lemma} already: the words are true.`); return true; }
  // the same flesh, reshaped: the new body weighs what the old one did, less what it wore (which falls away)
  const worn = p.body.root.children.filter(x => x.material && x.material !== 'caro' && !x.detached);
  const kg = bodyKg(p, ctx.comp) - (toKind === 'homo' ? 0 : worn.reduce((s, x) => s + x.mass, 0));
  const nb = buildBody(ctx.comp.things, ctx.lex.D, toKind, kg);
  nb.root.children = nb.root.children.filter(x => !(x.material && x.material !== 'caro') || byPath(p.body, x.path));
  const shared = new Set(sharedParts(p.body, nb));
  const leaves = (b) => { const r = []; walk(b.root, x => { if (!x.children.length && x !== b.root) r.push(x); }); return r; };
  const old = new Map(leaves(p.body).map(x => [x.path, x]));
  let unmade = 0, built = 0; const gone = new Set(), made = new Set(), stuffs = new Map();
  for (const x of leaves(p.body)) if (!shared.has(x.path)) { unmade += x.mass; gone.add(regionOf(p.body, x)?.n || x.n); stuffs.set(x.material || 'caro', (stuffs.get(x.material || 'caro') || 0) + x.mass); }
  for (const x of leaves(nb)) {
    if (!shared.has(x.path)) { built += x.mass; made.add(regionOf(nb, x)?.n || x.n); continue; }
    const d = x.mass - old.get(x.path).mass;                           // a part both have, made the other's size
    if (d < 0) { unmade -= d; stuffs.set('caro', (stuffs.get('caro') || 0) - d); } else built += d;
  }
  say(`What a ${fromKind} and a ${lemma} both have, by their definitions, passes from the one to the other: ${kept.join(', ')}. ${cap(who)} ${p === ctx.caster ? 'live' : 'lives'} on in the new body.`);
  say(`${shared.size} parts both bodies have are kept as they are, wounds and all.`);
  for (const x of worn) if (!byPath(nb, x.path)) { stuffs.delete(x.material); unmade -= x.mass; gone.delete(x.n); }
  if (toKind !== 'homo' && worn.length) { plan.fx.push({ k: 'person', id: p.id, op: 'detach', paths: worn.map(x => x.path), cause: 'fell away', toward: { x: t.pos.x, y: t.pos.y + 10 } }); say(`What ${who} wore (${worn.map(x => x.n).join(', ')}) is not ${p === ctx.caster ? 'your' : 'their'} body: it falls away.`); }
  // the flesh is not made or unmade: it is taken apart where the one body has what the other has not, and joined
  // again into what the other has
  const moved = Math.max(unmade, built);
  if (moved > 0.001) step(`rework ${kgs(moved)} of flesh: from what a ${fromKind} has and a ${lemma} has not${gone.size ? ` (${[...gone].join(', ')})` : ''}, into what a ${lemma} has${made.size ? ` (${[...made].join(', ')})` : ''}`, bondsOf(ctx, 'caro', moved, true) * 2, 'tissue taken apart and joined again, ~2 kJ/kg each way');
  say(`The same ${kgs(kg)} of flesh, reshaped: nothing is made and nothing lost.`);
  plan.fx.push({ k: 'person', id: p.id, op: 'become', kind: toKind, kg });
  if (p !== ctx.caster) plan.wardOf = p;
  return true;
}
// ------------------------------------------------------------ one stuff turned into another
// What goes in comes out: the same mass. What it costs is how hard the change is (compositions: constat, the
// elements each stuff is made of and its energy of formation; elementa, each element's nuclear binding):
//   its grain taken apart (fracture energy);
//   the molecules that must change taken apart: as much of the stuff's energy of formation as its makeup differs
//     from what it is to be (none, between stuffs of the same makeup);
//   the nuclei that must become other elements taken apart: the binding of every nucleus of an element there is more
//     of than the new stuff has (a lone proton, hydrogen, is free already).
// What the new molecules and nuclei give off as they form is not the magic's: it goes out as heat. Nothing is made
// out of nothing, and nothing is lost.
const NUC_J = 6.02214e26 * 1.602177e-13;            // J per kg of nucleons, per MeV of binding per nucleon
function transmute(ctx, fromKg, toKg) {
  const K = ctx.comp?.constat || {}, El = ctx.comp?.elementa || {};
  const unknown = [...Object.keys(fromKg), ...Object.keys(toKg)].filter(m => !K[m]);
  if (unknown.length) return { unknown: [...new Set(unknown)] };
  const els = (kgs) => { const e = {}; for (const [m, kg] of Object.entries(kgs)) for (const [x, f] of Object.entries(K[m].elementa)) e[x] = (e[x] || 0) + f * kg; return e; };
  const ef = els(fromKg), et = els(toKg), M = Object.values(fromKg).reduce((s, x) => s + x, 0);
  const xs = Object.keys({ ...ef, ...et });
  const nucNet = xs.reduce((s, x) => s + ((ef[x] || 0) - (et[x] || 0)) * (El[x]?.be || 0) * NUC_J, 0);           // binding lost (+) or gained (−)
  const nucCost = xs.reduce((s, x) => s + Math.max(0, (ef[x] || 0) - (et[x] || 0)) * (El[x]?.be || 0) * NUC_J, 0);  // the nuclei taken apart
  const rebuilt = xs.reduce((s, x) => s + Math.max(0, (et[x] || 0) - (ef[x] || 0)), 0);
  const chemOf = (kgs) => Object.entries(kgs).reduce((s, [m, kg]) => s + kg * K[m].formatio, 0);
  const chemNet = chemOf(toKg) - chemOf(fromKg);
  const sameStuff = Object.keys(fromKg).length === Object.keys(toKg).length && Object.keys(fromKg).every(m => toKg[m] != null);
  const differ = rebuilt / (M || 1);                                                 // how much of its makeup must change
  const chemCost = sameStuff ? 0 : Math.max(Math.abs(chemNet), differ * Object.entries(fromKg).reduce((s, [m, kg]) => s + kg * Math.abs(K[m].formatio), 0));
  const heat = chemCost + nucCost - (chemNet + nucNet);
  const sig = (e) => Object.entries(e).filter(([, kg]) => kg > 1e-6).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([x]) => x).join(', ');
  return { chemCost, nucCost, heat: Math.max(0, heat), rebuilt, fromEl: sig(ef), toEl: sig(et) };
}
/** Charge a change of stuff, step by step, and say what it gives off. Returns the energy spent (J). */
function chargeTransmute(ctx, desc, fromKg, toKg, step, plan) {
  const say = (m) => plan.notes.push(m), K = ctx.comp?.constat || {}, T = transmute(ctx, fromKg, toKg);
  const kgIn = Object.values(fromKg).reduce((s, x) => s + x, 0), q = (m) => K[m]?.quid || m;
  const grain = Object.entries(fromKg).reduce((s, [m, kg]) => s + bondsOf(ctx, m, kg, true), 0);
  step(`take apart the grain of ${desc} (${kgs(kgIn)})`, grain, 'fracture energy of its structure');
  if (T.unknown) { say(`What ${T.unknown.join(' and ')} ${T.unknown.length > 1 ? 'are' : 'is'} made of, the world does not say: only its grain is reworked.`); return grain; }
  if (T.chemCost > 0) step(`take apart its molecules (${Object.keys(fromKg).map(q).join('; ')}), to make ${Object.keys(toKg).map(q).join('; ')}`, T.chemCost, 'its energy of formation, as much as its makeup must change');
  if (T.nucCost > 0 || T.rebuilt > 1e-9) step(`take apart the nuclei that must become other elements (${T.fromEl} → ${T.toEl}: ${kgs(T.rebuilt)} of it rebuilt)`, T.nucCost, 'the nuclear binding of every nucleus taken apart (8 MeV a nucleon, ~8×10¹⁴ J/kg)');
  if (T.heat > 1) { say(`As the new ${T.rebuilt > 1e-9 ? 'nuclei and ' : ''}molecules form they give off ${fmtJ(T.heat)}, which goes out as heat.`); if (T.heat > 1e6) plan.fx.push({ k: 'flash', x: plan.targetPos?.x || 0, y: plan.targetPos?.y || 0 }); }
  say(`The same ${kgs(kgIn)} goes in and comes out: nothing is made out of nothing, and nothing is lost.`);
  return grain + T.chemCost + T.nucCost;
}
function becomeAct(ctx, t, step, plan) {
  if (!ctx.intent.into) { plan.ok = false; plan.notes.push(ctx.intent.refuse || 'Into what? The words do not say.'); return; }
  if (reshapeAct(ctx, t, step, plan)) return;
  const w = ctx.world, into = ctx.intent.into, lemma = into.lemma, ref = refOf(ctx, lemma) || '', say = (m) => plan.notes.push(m);
  const tl = t.type === 'tree' ? ['radix', 'truncus', 'ramus', 'frons'].flatMap(pt => w.treeTiles(t.tree, pt))
    : t.type === 'silva' ? t.trees.flatMap(tr => ['radix', 'truncus', 'ramus', 'frons'].flatMap(pt => w.treeTiles(tr, pt)))
    : ['tile', 'treepart'].includes(t.type) ? t.tiles : null;
  const name = (q) => MAT[w.get(q.x, q.y)], at = t.pos || ctx.cursor;
  plan.targetPos = at;
  if (ref === 'fire') { const kg = massOfThing(ctx, t); step(`set ${kgs(kg)} of it alight where it stood`, kg * 1700 * 300, 'm·c·ΔT to burning'); plan.fx.push({ k: 'flash', x: at.x, y: at.y }); return; }
  // what it is made of now: every tile by its own stuff, as full as it is; else the thing's own stuff
  const fromKg = {};
  if (tl) for (const q of tl) { const m = name(q); if (m === 'air') continue; fromKg[m] = (fromKg[m] || 0) + (w.mats[m]?.density || 1000) * TILE_VOL * (w.level?.(q.x, q.y) ? w.level(q.x, q.y) / 16 : 1); }
  else fromKg[stuffOf(ctx, t)] = massOfThing(ctx, t);
  const KG = Object.values(fromKg).reduce((s, x) => s + x, 0);
  // what it is to be: a stuff, or a thing of a known make, of the same mass
  const toMat = ref.startsWith('tile:') ? ref.slice(5) : ref === 'stone' ? 'saxum' : null;
  const mk = toMat ? null : makeup(ctx, lemma);
  if (mk?.absent === 'abstract') { plan.ok = false; say(`"${lemma}" is not a body: there is no matter the magic could turn it into.`); return; }
  const same = (n) => n === toMat || (toMat === 'terra' && n === 'herba');
  if (toMat && Object.keys(fromKg).every(same)) { say(`${cap(t.desc)} is ${lemma} already: the words are true.`); return; }
  if (!toMat && ref && refOf(ctx, t.n || ctx.intent.patient?.lemma) === ref) { say(`${cap(t.desc)} is a ${lemma} already: the words are true.`); return; }
  const toKg = {};
  if (toMat) toKg[toMat] = KG;
  else { const tot = mk.leaves.reduce((s, l) => s + l.kg, 0) || 1; for (const l of mk.leaves) { const m = l.mat || bareF(lemma); toKg[m] = (toKg[m] || 0) + l.kg / tot * KG; } }
  chargeTransmute(ctx, t.desc, fromKg, toKg, step, plan);
  // where it was, it is now the other: tiles turned in place (as many as that mass of it fills); else a thing
  const isLiquid = (m) => !!w.mats[m]?.fluid || ctx.lex.D?.status?.[m] === 'liquid';
  if (tl && toMat && (M[toMat] !== undefined || LIQUID_OF[toMat] !== undefined)) {
    const rho = w.mats[toMat]?.density || 1000, order = [...tl].filter(q => w.get(q.x, q.y) !== M.air).sort((a, b) => b.y - a.y || a.x - b.x);
    if (isLiquid(toMat)) {
      let n16 = Math.round(KG / rho / (TILE_VOL / 16));
      for (const q of order) { const n = Math.min(16, n16); n16 -= n; plan.fx.push(n > 0 ? { k: 'tile', x: q.x, y: q.y, m: toMat, level: n } : { k: 'tile', x: q.x, y: q.y, m: 'air' }); }
      if (n16 > 0) plan.fx.push({ k: 'pour', mat: toMat, l: n16 * TILE_VOL / 16 * 1000, x: at.x, y: at.y - 8, vx: 0, vy: 0 });
    } else {
      const per = rho * TILE_VOL; let left = KG;
      for (const q of order) { if (left >= per * 0.999) { plan.fx.push({ k: 'tile', x: q.x, y: q.y, m: toMat }); left -= per; } else plan.fx.push({ k: 'tile', x: q.x, y: q.y, m: 'air' }); }
      if (left > 0.01) { const len = Math.max(3, Math.min(24, Math.cbrt(left / 1000) * PXM)); plan.fx.push({ k: 'spawn', id: `mk${Math.random().toString(36).slice(2, 8)}`, n: toMat, mat: toMat, mass: left, x: at.x, y: at.y - len - 8, len, color: w.mats[toMat]?.color }); say(`The ${kgs(left)} of ${toMat} that does not fill a whole tile lies loose.`); }
      const tiles = order.length, whole = Math.floor(KG / per + 1e-9);
      if (whole !== tiles) say(`${toMat} is ${rho > KG / tiles / TILE_VOL ? 'denser' : 'lighter'} than what it was: the same ${kgs(KG)} fills ${whole} tile${whole === 1 ? '' : 's'} where it filled ${tiles}.`);
    }
    (t.trees || (t.tree ? [t.tree] : [])).forEach(tr => plan.fx.push({ k: 'tree', id: tr.id, op: 'unmade' }));
    return;
  }
  plan.fx.push(...unmakeFx(ctx, t));
  if (toMat && isLiquid(toMat)) { plan.fx.push({ k: 'pour', mat: toMat, l: KG / (w.mats[toMat]?.density || 1000) * 1000, x: at.x, y: at.y, vx: 0, vy: 0 }); return; }
  const id = `mk${Math.random().toString(36).slice(2, 8)}`, len = Math.max(3, Math.min(24, Math.cbrt(KG / 1000) * PXM));
  if (mk?.creature) { plan.fx.push({ k: 'animal', id: 'an' + id, kind: lemma, kg: KG, x: at.x, y: at.y, by: ctx.caster.id }); say(`A ${lemma} of ${kgs(KG)}: as heavy as what it was made from.`); return; }
  const m = toMat || mk?.mat || 'res';
  plan.fx.push({ k: 'spawn', id, n: toMat ? (ref === 'stone' ? 'lapis' : toMat) : lemma, mat: m, mass: KG, x: at.x, y: at.y - len, len, color: w.mats[m]?.color || mk?.color });
}
/** "excitā simulācrum": made one who senses again: sleep is ended, a stunned man comes to, a brain is mended,
 *  the dead are brought back; a thing that never sensed is given what senses. */
function wakeAct(ctx, t, step, plan, o) {
  const p = t.p, fx = (op, x = {}) => plan.fx.push({ k: 'person', id: p.id, op, ...x }), st = bodyStatus(p.body);
  if (p.body.dead) { plan.notes.push(`${cap(t.desc)} is dead: to sense again, ${p === ctx.caster ? 'you' : 'they'} must first live.`); personAct(ctx, t, 'heal', step, plan, o); }
  const brain = partsNamed(p.body, 'cerebrum')[0];
  const broken = []; walk(p.body.root, x => { if (x.broken && ['cerebrum', 'membrana', 'cervix', 'spina'].includes(x.n)) broken.push(x); });
  if (broken.length) { step(`mend the ${broken.map(x => x.n).join(', ')}`, mendCost(p.body, broken), 'Σ bond energies'); fx('mend', { paths: broken.map(x => x.path) }); }
  if (!brain && !broken.length && st.senseless) { step('make a brain (1.4 kg of living flesh)', 1.4 * FLESH_J, 'the energy flesh holds'); fx('regrow', { path: 'homo/caput/cerebrum' }); }
  if ((p.stunT || 0) > 0 || p.asleepT > 0) { step('warm the cerebrum by ½ °C and stir the senses', 1.4 * 3600 * 0.5, 'm·c·ΔT'); fx('wake'); return; }
  if (!broken.length && !p.body.dead) plan.notes.push(`${cap(t.desc)} ${p === ctx.caster ? 'are' : 'is'} awake: the words are already true.`);
}
/** "bibe aquam", "canis bibat": a fluid moved through the throat into the body. If there is none at the lips, the
 *  nearest is drawn there; a solid named is first made to flow. */
function drinkSpell(ctx, plan, step) {
  const it = ctx.intent, w = ctx.world, say = (m) => plan.notes.push(m);
  // who drinks: the doer named, else the one the words are about if it is a body, else the speaker
  let who = it.agent ? resolve(ctx, it.agent, 'use') : null;
  let what = it.patient ? resolve(ctx, it.patient, 'move') : null;
  if ((!who || who.type !== 'person') && what?.type === 'person' && !it.agent) { who = what; what = null; }
  if (!who || who.type !== 'person') who = { type: 'person', p: ctx.caster, pos: center(ctx.caster), desc: 'yourself' };
  const p = who.p, mouth = { x: center(p).x + (p.face || 1) * 4, y: p.y + 8 }, kg = 0.5;
  plan.targetDesc = who.desc; plan.targetPos = mouth; plan.wardOf = p;
  if (!bodyStatus(p.body).breath && !p.body.dead) say('The throat is broken: the magic carries it down past the wound.');
  if (p.body.dead) { say(`${cap(who.desc)} is dead: the magic must make the body live to drink.`); personAct(ctx, who, 'heal', step, plan, { instrument: null }); }
  // what is drunk
  let src = null;
  if (what && what.type === 'tile' && w.mats[what.mat]?.fluid) src = { mat: what.mat, at: what.pos, d: distM(mouth, what.pos || mouth) };
  else if (what && what.type === 'part' && what.nodes?.some(n => flowPart(ctx, n.n))) {
    step(`open a vein of ${what.p.name} and draw ${kgs(kg)} of blood`, 50 + 0.5 * kg * 9, 'bond energy of the vein + ½mv²'); plan.fx.push({ k: 'person', id: what.p.id, op: 'break', paths: what.nodes.filter(n => n.n === 'vena').slice(0, 1).map(n => n.path), cause: 'drunk from' });
    src = { mat: what.p?.body?.fluid || bareF(what.nodes.find(n => flowPart(ctx, n.n))?.n), at: what.pos, d: distM(mouth, what.pos || mouth), done: true };
  } else if (what && what.type !== 'none' && !(what.type === 'tile' && w.mats[what.mat]?.fluid)) {
    const mat = stuffOf(ctx, what), mp = w.mats[mat] || {}, T = (mp.melt || mp.ignite || 1000);
    step(`make ${kgs(kg)} of ${what.desc} flow (heat it to ${T} °C) and cool it again to drink`, kg * (mp.c || 1000) * T, 'm·c·ΔT, given back as it cools');
    src = { mat, at: what.pos, d: distM(mouth, what.pos || mouth), done: true };
  }
  if (!src) {
    const c = { x: Math.floor(mouth.x / TILE), y: Math.floor(mouth.y / TILE) };
    const q = w.nearestTile(c.x, c.y, 200, (m) => !!w.mats[MAT[m]]?.fluid, 1)[0];     // the nearest ūmor: a stuff that is a liquid
    if (q) src = { mat: 'aqua', at: { x: (q.x + .5) * TILE, y: (q.y + .5) * TILE }, d: Math.hypot((q.x + .5) * TILE - mouth.x, (q.y + .5) * TILE - mouth.y) / PXM };
    else { step(`call ${kgs(kg)} of water out of nothing`, kg * C_LIGHT * C_LIGHT, 'E = mc²: there is no water in the world'); src = { mat: 'aqua', d: 0, done: true }; }
  }
  if (!src.done && src.d > 0.6) step(`draw ${kgs(kg)} of ${src.mat} ${src.d.toFixed(1)} m to the lips`, 0.5 * kg * 16 + kg * G * Math.max(0, (src.at.y - mouth.y) / PXM), '½mv² + mgh');
  step(`move ${kgs(kg)} of it through the throat into the body`, kg * G * 0.5 + 5, 'mgh down the gullet + the swallow');
  plan.fx.push({ k: 'person', id: p.id, op: 'drink', mat: src.mat, kg });
  plan.base = plan.steps.reduce((s, x) => s + x.J, 0);
  return finish(plan, ctx);
}
/** "flā", "flā in ignem", "Bromus flet": air moved fast, from the one who blows toward what is named (or where they
 *  look): a small fire is blown out, a light thing pushed, a man staggered. */
function blowSpell(ctx, plan, step) {
  const it = ctx.intent, say = (m) => plan.notes.push(m);
  let who = it.agent ? resolve(ctx, it.agent, 'use') : null;
  if (!who || who.type === 'none') who = { type: 'person', p: ctx.caster, pos: center(ctx.caster), desc: 'you' };
  const np = it.goal || it.patient || it.at;
  let at = np ? resolve(ctx, np, 'push') : null;
  if (at?.type === 'none') at = null;
  const from = who.pos || center(ctx.caster), to = at?.pos || ctx.cursor || { x: from.x + 100, y: from.y };
  const dir = Math.sign(to.x - from.x) || 1, d = Math.max(0.5, distM(from, to));
  // a gust: 1 m³ of air (1.2 kg) at 15 m/s, losing speed as it spreads
  const v = 15 / Math.max(1, d / 2), air = 1.2 * Math.max(1, d / 2);
  step(`move ${air.toFixed(1)} kg of air at 15 m/s toward ${at ? at.desc : 'where you look'}`, 0.5 * air * 225, '½mv² of the air');
  plan.targetDesc = at?.desc || 'the air'; plan.targetPos = to;
  // what it does when it gets there
  const tx = Math.floor(to.x / TILE), ty = Math.floor(to.y / TILE), fires = [];
  for (let y = ty - 1; y <= ty + 1; y++) for (let x = tx - 1; x <= tx + 1; x++) if (ctx.world.in(x, y) && ctx.world.fire[y * W + x] > 0) fires.push({ x, y });
  if (fires.length) { say(`The gust strips the flame from its fuel: ${fires.length} burning tile${fires.length > 1 ? 's go' : ' goes'} out.`); plan.fx.push(...fires.map(({ x, y }) => ({ k: 'unfire', x, y }))); }
  if (at?.type === 'piece' || at?.type === 'stone') { const m = at.mass || 2, u = Math.min(v, Math.sqrt(air * v * v / m)); plan.fx.push(...freeFx(ctx, at, dir * u, -0.5)); }
  if (at?.type === 'person' && at.p !== who.p) { const u = Math.min(2, air * v / 70); plan.fx.push({ k: 'person', id: at.p.id, op: 'vel', vx: dir * u * PXM, vy: -0.5 * PXM }); plan.wardOf = at.p; }
  if (at?.type === 'person' && at.p.body.burning !== undefined) plan.fx.push({ k: 'person', id: at.p.id, op: 'extinguish' });
  plan.fx.push({ k: 'gust', x: from.x, y: from.y, dir, d: d * PXM });
  if (who.p) plan.fx.push({ k: 'person', id: who.p.id, op: 'blow' });
  plan.base = plan.steps.reduce((s, x) => s + x.J, 0);
  return finish(plan, ctx);
}
/** "augē lapidem", "augeātur ignis", "augē mē": made greater. Matter for it is built of what is about. */
function growAct(ctx, t, step, plan, o) {
  const w = ctx.world, say = (m) => plan.notes.push(m), k = 1.25;
  if (t.type === 'person' || t.type === 'part') {
    const p = t.p, kg = massOfThing(ctx, { type: 'person', p }), now = p.scale || 1;
    if (now >= 2) say(`${cap(t.desc)} ${p === ctx.caster ? 'are' : 'is'} already twice the size; the magic makes ${p === ctx.caster ? 'you' : 'them'} greater still.`);
    const add = kg * (k ** 3 - 1);
    step(`build ${kgs(add)} more living flesh and bone, a quarter taller`, add * FLESH_J, 'the energy flesh holds, ~7 MJ/kg');
    plan.fx.push({ k: 'person', id: p.id, op: 'grow', by: k }); plan.wardOf = p; return;
  }
  if (t.type === 'fire') {
    const spread = []; for (const { x, y } of t.tiles || []) for (const [dx, dy] of [[1, 0], [-1, 0], [0, -1], [0, 1]]) { const m = w.get(x + dx, y + dy); if (w.mats[MAT[m]]?.ignite && !w.fire[(y + dy) * W + x + dx]) spread.push({ x: x + dx, y: y + dy }); }
    if (!spread.length) { step('feed the flame: 1 m³ of air at 900 °C about it', 1.2 * 1005 * 880, 'm·c·ΔT of air'); plan.fx.push({ k: 'flash', x: t.pos.x, y: t.pos.y }); return; }
    step(`kindle ${spread.length} tiles about the fire`, spread.length * 0.001 * 1700 * 280, 'm·c·ΔT'); plan.fx.push(...spread.map(({ x, y }) => ({ k: 'fire', x, y, t: 10 }))); return;
  }
  if (t.type === 'piece') { const add = (t.mass || 1) * (k ** 3 - 1); step(`build ${kgs(add)} more ${t.mat} onto it`, bondsOf(ctx, t.mat, add) + add * G * 2, 'bond energy + carrying it there'); plan.fx.push({ k: 'debris', group: t.group, grow: k }); return; }
  if (t.type === 'stone') { const add = 2 * (k ** 3 - 1); step(`build ${kgs(add)} more stone onto it`, bondsOf(ctx, 'saxum', add), 'bond energy'); if (t.group) plan.fx.push({ k: 'debris', group: t.group, grow: k }); return; }
  // a body of stuff, a tree, a door: more of it is built onto it where it meets the air
  const tl = t.tiles?.length ? t.tiles : t.type === 'tree' ? ['truncus', 'ramus', 'frons'].flatMap(pt => w.treeTiles(t.tree, pt)) : t.type === 'door' ? [{ x: t.door.x, y: t.door.y - 1 }] : [];
  if (!tl.length) { const add = massOfThing(ctx, t) * (k ** 3 - 1); step(`build ${kgs(add)} more onto ${t.desc}`, bondsOf(ctx, stuffOf(ctx, t), add), 'bond energy'); return; }
  const own = new Set(tl.map(q => q.x + ',' + q.y)), edge = [];
  for (const q of tl) for (const [dx, dy] of [[0, -1], [1, 0], [-1, 0], [0, 1]]) { const x = q.x + dx, y = q.y + dy, key = x + ',' + y; if (!own.has(key) && w.in(x, y) && w.get(x, y) === M.air && !edge.some(e => e.x === x && e.y === y)) edge.push({ x, y, m: MAT[w.get(q.x, q.y)] }); }
  const c = t.pos || center(ctx.caster);
  edge.sort((a, b) => Math.hypot((a.x + .5) * TILE - c.x, (a.y + .5) * TILE - c.y) - Math.hypot((b.x + .5) * TILE - c.x, (b.y + .5) * TILE - c.y));
  const n = Math.max(1, Math.min(40, Math.ceil(tl.length * (k - 1)))), add = edge.slice(0, n);
  if (!add.length) { say(`${cap(t.desc)} has no air about it to grow into: the magic thickens it where it is.`); step(`pack ${t.desc} denser`, tl.length * 300, 'bond energy'); return; }
  const J = add.reduce((s, q) => { const kg = (w.mats[q.m]?.density || 1000) * TILE_VOL; return s + bondsOf(ctx, q.m, kg) + kg * G * 3; }, 0);
  step(`build ${add.length} tiles more of ${[...new Set(add.map(q => q.m))].join(' and ')} onto ${t.desc}`, J, 'bond energy + carrying the matter there (~3 m)');
  plan.fx.push(...add.map(({ x, y, m }) => ({ k: 'tile', x, y, m })));
}

// ------------------------------------------------------------ making the doer able
// "lapis videat": a stone has no eyes and no brain. To make the words true the magic must give it them, at what
// it costs to make them; "caecus videat": a blind man's eyes are mended. What the doer does with what it was
// given is its own: the magic does not reach into a will.
const ORGANS = { see: ['oculus', 'oculus', 'cerebrum'], hear: ['auris', 'auris', 'cerebrum'], speak: ['lingua', 'arteria', 'pulmo', 'cerebrum'], breathe: ['pulmo', 'arteria'], live: ['cor', 'pulmo', 'cerebrum'], laugh: ['praecordia', 'pulmo'], sleep: ['cerebrum'], wake: ['cerebrum'] };
const REALM_ORGANS = { sense: ORGANS.see, speech: ORGANS.speak, mind: ['cerebrum', 'cor'], body: ORGANS.live };
export function enableDoer(ctx, doer, kind, realm, step, plan, needIn = null) {
  const need = needIn || ORGANS[kind] || REALM_ORGANS[realm];
  if (!need) return false;
  const homo = ctx.comp?.things?.homo, massOf = (n) => { let kg = 0.1; const f = (s) => { for (const q of s.parts || []) { if (q.n === n) { kg = q.mass; return true; } if (f(q)) return true; } }; if (homo) f(homo); return kg; };
  if (doer.type === 'person') {
    const b = doer.p.body, gone = [], broke = [];
    const have = {}; walk(b.root, x => { if (need.includes(x.n)) (have[x.n] ||= []).push(x); });
    const counts = need.reduce((m, n) => (m[n] = (m[n] || 0) + 1, m), {});
    for (const [n, k] of Object.entries(counts)) { const xs = have[n] || []; for (let i = 0; i < k; i++) { const x = xs[i]; if (!x || x.torn || x.detached) gone.push(n); else if (x.broken) broke.push(x); } }
    if (!gone.length && !broke.length) { plan.notes.push(`${cap(doer.desc)} has all it needs for it: the words are already true as far as the body goes. Whether ${doer.p === ctx.caster ? 'you do' : 'they do'} is a matter of the will, which the magic does not reach.`); return true; }
    if (broke.length) { step(`mend the ${broke.map(x => x.n).join(', ')}`, mendCost(b, broke), 'Σ bond energies'); plan.fx.push({ k: 'person', id: doer.p.id, op: 'mend', paths: broke.map(x => x.path) }); }
    for (const n of gone) createMatter(plan, step, `a new ${n} for ${doer.desc}`, massOf(n));
    plan.wardOf = doer.p;
    return true;
  }
  plan.notes.push(`${cap(doer.desc)} has no ${[...new Set(need)].join(', ')}: to make the words true, the magic must make ${need.length > 1 ? 'them' : 'it'} for it.`);
  for (const n of need) createMatter(plan, step, `${n === 'oculus' || n === 'auris' ? 'an' : 'a'} ${n} for ${doer.desc}`, massOf(n));
  plan.fx.push({ k: 'grant', what: need, to: doer.desc });
  return true;
}

// ------------------------------------------------------------ fire, light, stones, creation
function fireAct(ctx, t, act, step, plan) {
  if (['extinguish', 'cool', 'freeze', 'stop', 'break', 'kill'].includes(act)) {
    const n = t.tiles.length + t.people.length + t.doors.length;
    if (!n) return plan.notes.push('Nothing is burning.');
    if (t.tiles.length) step(`quench ${t.tiles.length} burning tile(s)`, 3000 * t.tiles.length, 'heat drawn from flame and fuel surface');
    t.tiles.forEach(({ x, y }) => plan.fx.push({ k: 'unfire', x, y }));
    t.people.forEach(p => { step(`smother ${p.name}'s tunic`, 300, ''); plan.fx.push({ k: 'person', id: p.id, op: 'extinguish' }); });
    t.doors.forEach(d => { step('quench the burning door', 3000, ''); plan.fx.push({ k: 'door', id: d.id, set: { fire: 0 } }); });
    return;
  }
  if (act === 'create' || act === 'burn' || act === 'heat') {
    // fire needs fuel: kindle the nearest thing that burns
    const tx = Math.floor(ctx.cursor.x / TILE), ty = Math.floor(ctx.cursor.y / TILE);
    const fuel = ctx.world.nearestTile(tx, ty, 6, (m) => !!ctx.world.mats[MAT[m]]?.ignite, 1)[0];
    if (!fuel) {
      step('no fuel near: hold 1 m³ of air at 900 °C for a moment', 1.2 * 1005 * 880, 'm·c·ΔT of air');
      plan.fx.push({ k: 'flash', x: ctx.cursor.x, y: ctx.cursor.y });
      return;
    }
    const props = ctx.world.mats[MAT[ctx.world.get(fuel.x, fuel.y)]];
    step(`kindle 1 g of ${MAT[ctx.world.get(fuel.x, fuel.y)]}`, 0.001 * props.c * (props.ignite - 20), 'm·c·ΔT');
    plan.fx.push({ k: 'fire', x: fuel.x, y: fuel.y, t: 10 });
    plan.targetPos = { x: (fuel.x + .5) * TILE, y: (fuel.y + .5) * TILE };
    return;
  }
  plan.notes.push(`Fire cannot be made to "${act}".`); plan.ok = false;
}
function lightOn(ctx, plan, step, pos, attach) {
  step(`shine ${LIGHT_W} W for ${LIGHT_S} s`, LIGHT_W * LIGHT_S, 'P·t');
  plan.fx.push({ k: 'light', x: pos.x, y: pos.y, P: LIGHT_W, dur: LIGHT_S, attach: attach || null });
}
function lightAct(ctx, t, act, step, plan) {
  if (act === 'create' || act === 'light') {
    const c = center(ctx.caster), d = distM(c, ctx.cursor);
    const pos = d < 12 ? ctx.cursor : { x: c.x, y: c.y - 40 };
    plan.targetPos = pos;
    return lightOn(ctx, plan, step, pos);
  }
  if (['extinguish', 'break', 'stop', 'darken'].includes(act)) { step('let the light go out', 1, ''); plan.fx.push({ k: 'unlight', x: ctx.cursor.x, y: ctx.cursor.y }); return; }
  plan.notes.push(`Light cannot be made to "${act}".`); plan.ok = false;
}
function stoneAct(ctx, t, act, step, plan, o) {
  if (act === 'create') {
    const f0 = plan.fx.length;
    createThing(ctx, { lemma: 'lapis' }, 'create', step, plan, t);
    plan.fx.splice(f0, Infinity, ...plan.fx.slice(f0).filter(f => f.k !== 'spawn'));
    plan.fx.push({ k: 'stone', id: `st${Math.random().toString(36).slice(2, 8)}`, x: ctx.cursor.x, y: ctx.cursor.y - 8 });
    return;
  }
  if (act === 'light') return lightOn(ctx, plan, step, ctx.cursor);
  if (act === 'raise' || act === 'move') { step('lift a 2 kg stone 2 m', 2 * G * 2, 'mgh'); plan.notes.push('A stone hovers, and drops.'); return; }
  plan.notes.push('To use a stone against someone, throw it: "iace lapidem in hostem".'); plan.ok = false;
}
/** "vīs mea augeātur", "vīs Durzae pereat": energy is never made or unmade, so the spell finds it where it is: it is
 *  drawn out of the nearest other living body into the one named, or out of the one named into the speaker. */
function energyAct(ctx, t, act, step, plan) {
  const owner = t.ownerP || ctx.caster, say = (m) => plan.notes.push(m), J = 5000;
  const LESS = ['kill', 'break', 'extinguish', 'cool', 'stop', 'detach', 'darken', 'freeze', 'fall', 'stanch'];
  const near = (who) => ctx.persons.filter(q => q !== who && !q.body.dead && (q.vis || 0) > 0).sort((a, b) => distM(center(a), center(who)) - distM(center(b), center(who)))[0];
  if (LESS.includes(act)) {
    const to = owner === ctx.caster ? near(owner) : ctx.caster;
    const take = Math.min(J, owner.vis || 0);
    if (!take) { say(`${owner === ctx.caster ? 'Your' : owner.name + "'s"} strength is spent already: the words are true.`); return; }
    step(`draw ${(take / 1000).toFixed(1)} kJ of strength out of ${owner === ctx.caster ? 'you' : owner.name}${to ? ` into ${to === ctx.caster ? 'you' : to.name}` : ''}`, take * 0.1, 'a tenth lost in the moving');
    plan.fx.push({ k: 'person', id: owner.id, op: 'vis', add: -take }); if (to) plan.fx.push({ k: 'person', id: to.id, op: 'vis', add: take * 0.9 });
    plan.wardOf = owner; return;
  }
  // more strength: drawn from another, never from nothing
  const from = near(owner);
  if (!from) { say('Energy is never made from nothing, and there is no other living body near to draw it from: the magic can only move your own strength about, and loses a tenth in the moving.'); step('move your own strength about', J * 0.1, 'a tenth lost'); return; }
  const take = Math.min(J, from.vis || 0);
  say('Energy is never made from nothing: the magic draws it from the nearest other living body.');
  step(`draw ${(take / 1000).toFixed(1)} kJ of strength out of ${from === ctx.caster ? 'you' : from.name} into ${owner === ctx.caster ? 'you' : owner.name}`, take * 0.1, 'a tenth lost in the moving');
  plan.fx.push({ k: 'person', id: from.id, op: 'vis', add: -take }, { k: 'person', id: owner.id, op: 'vis', add: take * 0.9 });
  plan.wardOf = from;
}
const kgs = (kg) => kg < 1 ? `${+(kg * 1000).toPrecision(2)} g` : `${kg < 10 ? kg.toFixed(1) : kg.toFixed(0)} kg`;
function createMatter(plan, step, what, mass) {
  step(`call ${what} (${kgs(mass)}) out of nothing`, mass * C_LIGHT * C_LIGHT, 'E = mc² — matter is the costliest thing there is');
}

function throwSpell(ctx, plan, step, speed) {
  const { intent } = ctx;
  const proj = intent.projectile || { lemma: 'lapis' };
  let target = intent.patient;
  const tgt = target ? resolve(ctx, target, 'throw') : { type: 'cursor', pos: ctx.cursor, desc: 'where you look' };
  const aim = tgt.pos || ctx.cursor;
  if (tgt.type === 'none') plan.notes.push(`${tgt.why} It is thrown where you look.`);
  const ref = refOf(ctx, proj.lemma);
  const hand = { x: center(ctx.caster).x, y: ctx.caster.y + 10 };
  let mass = 2, kind = 'lapis', from = hand, mat = 'saxum';
  const srcC = ref === 'stone' ? null : resolve(ctx, proj, 'throw');
  if (ref === 'stone') {
    if ((ctx.caster.inv.lapis || 0) > 0) { step('take a stone from your pouch', 0, ''); plan.fx.push({ k: 'inv', item: 'lapis', n: -1 }); }
    else {
      const tx = Math.floor(hand.x / TILE), ty = Math.floor(hand.y / TILE);
      const rock = ctx.world.nearestTile(tx, ty, 8, m => m === M.saxum, 1)[0];
      if (!rock) { step('make a 2 kg stone of the nearest earth, pressed hard', 2 * 2000 + 150, 'bond energy (a game rule)'); from = { x: hand.x, y: hand.y - 4 }; }
      else { step('crack a 2 kg stone from the nearest rock', 150, 'fracture energy'); from = { x: (rock.x + .5) * TILE, y: (rock.y - 0.2) * TILE }; }
    }
  } else {
    const src = srcC;
    if (src.type === 'piece') { mass = src.mass; mat = src.mat; kind = 'debris'; from = src.pos; plan.fx.push({ k: 'debris', group: src.group, remove: true }); step(`take up the loose ${src.piece.name}`, 0, ''); }
    else if (src.type === 'tile') { const props = ctx.world.mats[src.mat]; mass = props.density * TILE_VOL; mat = src.mat; kind = 'block'; step(`free ${mass.toFixed(0)} kg of ${src.mat}`, props.bond, 'bond energy'); from = src.pos; plan.fx.push({ k: 'tile', x: src.tiles[0].x, y: src.tiles[0].y, m: 'air' }); }
    else if (src.type === 'door') { mass = DOOR.mass; kind = 'door'; if (src.door.attached) { for (let i = 0; i < src.door.hinges; i++) step('tear a hinge', DOOR.hingeBond, 'shear'); if (src.door.locked) step('shear the bolt', DOOR.boltBond, 'shear'); } from = src.pos; plan.fx.push({ k: 'door', id: src.door.id, set: { broken: true, attached: false } }); mat = 'lignum'; }
    else if (src.type === 'person') {
      // throwing a person at something
      const dir = Math.sign(aim.x - src.pos.x) || 1;
      step(`hurl ${src.p.name} (70 kg) at ${speed / 2} m/s`, 0.5 * 70 * (speed / 2) ** 2, '½mv²');
      plan.wardOf = src.p; plan.targetPos = src.pos;
      plan.fx.push({ k: 'person', id: src.p.id, op: 'vel', vx: dir * speed / 2 * PXM, vy: -3 * PXM });
      plan.base = plan.steps.reduce((s, x) => s + x.J, 0);
      return finish(plan, ctx);
    } else if (src.type === 'none') {
      // the thing to throw is not here: it is made in the hand, then thrown
      plan.notes.push(`${(src.why || 'There is none here').replace(/\.$/, '')}: the magic makes one in your hand.`);
      createThing({ ...ctx, cursor: hand }, proj, 'create', step, plan);
      const an = plan.fx.find(f => f.k === 'animal');
      if (an) {
        const kg = ctx.comp.animalia[an.kind] || 25, dir = Math.sign(aim.x - hand.x) || 1, v = speed / 2;
        step(`hurl the ${an.kind} (${kgs(kg)}) at ${v} m/s`, 0.5 * kg * v * v, '½mv²');
        plan.fx.push({ k: 'person', id: an.id, op: 'vel', vx: dir * v * PXM, vy: -3 * PXM });
        plan.base = plan.steps.reduce((s, x) => s + x.J, 0); return finish(plan, ctx);
      }
      const mk = plan.fx.find(f => f.k === 'spawn'); mass = mk?.mass || 1; mat = mk?.mat || 'saxum'; kind = 'debris'; from = hand;
      if (mk) plan.fx.push({ k: 'debris', group: mk.id, remove: true });
    } else {
      // anything else: whatever holds it is parted, and it is hurled whole
      const T = instrumentOf(ctx, src) || { mass: massOfThing(ctx, src), free: [] };
      for (const [what, J, how] of T.free || []) step(what, J, how);
      mass = T.mass || massOfThing(ctx, src); mat = stuffOf(ctx, src); kind = 'debris'; from = src.pos || hand;
      plan.fx.push(...unmakeFx(ctx, src));
    }
  }
  const dx = aim.x - from.x, dy = aim.y - from.y, L = Math.hypot(dx, dy) || 1;
  // aim a little high to cancel the drop over the flight time
  const tFlight = (L / PXM) / speed, lift = 0.5 * G * tFlight * PXM;
  const vx = dx / L * speed * PXM, vy = dy / L * speed * PXM - lift;
  const mv = Math.hypot(vx, vy) / PXM;
  step(`hurl ${mass.toFixed(mass < 10 ? 1 : 0)} kg at ${mv.toFixed(0)} m/s`, 0.5 * mass * mv * mv, '½mv²');
  plan.targetDesc = tgt.desc; plan.targetPos = from;   // range is measured to where the force is applied
  plan.fx.push({ k: 'proj', x: from.x, y: from.y, vx, vy, mass, kind: kind === 'debris' ? (mat === 'saxum' ? 'lapis' : 'block') : kind, mat, owner: ctx.caster.id });
  plan.base = plan.steps.reduce((s, x) => s + x.J, 0);
  return finish(plan, ctx);
}
