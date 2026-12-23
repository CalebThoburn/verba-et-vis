// Compile the magic's own dictionary: data/definitiones.src.json -> data/definitiones.json
//   node tools/build_definitions.mjs
// Every definition is read with the game's own Latin morphology. The build fails if a definition uses a word
// that has no definition and is not basic, or if any word's number is not higher than every word it is defined by.
// Every word has a number (n): basic words and words of grammar are 0, and a definition may use only words with a
// lower number than its own. So no word can be defined, however indirectly, by itself.
// Nouns that are parts of a body give the body's officia: what each part does, and what its loss costs.
import fs from 'fs';
import { Lexicon } from '../src/latin.js';
import { parseDef, wordsOf, isGrammar, bare, PRIM_V, expand, actOf, clauseAct, stateActOf, NUM, setKnown } from '../src/defs.js';

const R = new URL('..', import.meta.url).pathname;
const S = JSON.parse(fs.readFileSync(R + 'data/definitiones.src.json'));
const src = JSON.parse(fs.readFileSync(R + 'data/lexicon.src.json'));
src.extra = JSON.parse(fs.readFileSync(R + 'data/lexicon.wide.json'));
const comp = JSON.parse(fs.readFileSync(R + 'data/compositions.src.json'));
const lex = new Lexicon(src);
const errors = [];
const lemmaFor = (w, kind) => { const l = lex.lemmaOf(w, kind); if (!l) errors.push(`${w}: not in the lexicon`); return l ? bare(l) : bare(w); };

// basic words
const basic = new Set();
for (const g of ['verba', 'nomina', 'adiectiva']) for (const w of Object.keys(S.primitiva[g])) basic.add(bare(w));
const D = { verba: {}, nomina: {}, adiectiva: {}, basic: {}, level: {}, officia: {}, does: {}, nomend: [], refs: {}, kinds: {} };
for (const [g, k] of [['verba', 'verb'], ['nomina', 'noun'], ['adiectiva', 'adj']]) for (const [w, why] of Object.entries(S.primitiva[g])) D.basic[bare(w)] = { kind: k, why };

// parse every definition (a reading of a word the dictionary has is preferred)
const KN = new Set([...basic, ...['verba', 'nomina', 'adiectiva'].flatMap(g => Object.keys(S[g]).map(bare)), 'aliquis', 'alius', 'sui', 'suus', 'qui', 'is']);
setKnown((l) => KN.has(l));
for (const [g, kind] of [['verba', 'verb'], ['nomina', 'noun'], ['adiectiva', 'adj']]) {
  for (const [w, e] of Object.entries(S[g])) {
    const l = bare(w);
    if (!lex.entries.has(w) && !lex.lemmaOf(w)) errors.push(`${w}: defined, but not in the lexicon (no one could say it)`);
    if (!Number.isInteger(e.n) || e.n < 0) errors.push(`${w}: has no number ("n"): every word is numbered, and uses only lower ones`);
    const entry = { n: e.n, d: e.d, plin: e.plin || null, W: e.W ? Object.fromEntries(Object.entries(e.W).map(([k, v]) => [bare(k), v])) : null, semel: (e.semel || []).map(bare), note: e.note || null, ast: [] };
    for (const text of e.d) {
      if (text.startsWith('@')) { entry.alias = text.slice(1) ? bare(text.slice(1)) : null; continue; }
      try { entry.ast.push(parseDef(lex, text, kind)); }
      catch (err) { errors.push(`${w}: "${text}": ${err.message}`); }
    }
    D[g][l] = entry;
  }
}

// a compound of a defined verb is defined by its prefix, said in Latin, and the base word's definitions:
// "effluo" = "ex aliquo" + "sicut aqua moveri". Only prefixes that say where, and only bases that do something.
const PREFIX = [['circum', 'circā aliquid'], ['trans', 'trāns aliquid'], ['inter', 'inter alia'], ['super', 'suprā aliquid'], ['ex', 'ex aliquō'], ['ef', 'ex aliquō'], ['e', 'ex aliquō'],
  ['abs', 'ab aliquō'], ['ab', 'ab aliquō'], ['de', 'deōrsum'], ['dis', 'in partēs'], ['dif', 'in partēs'], ['di', 'in partēs'], ['red', 'retrō'], ['re', 'retrō'],
  ['per', 'per aliquid'], ['sub', 'sursum'], ['suf', 'sursum'], ['sus', 'sursum'], ['ad', 'ad aliquid'], ['af', 'ad aliquid'], ['ac', 'ad aliquid'], ['ap', 'ad aliquid'], ['ar', 'ad aliquid'], ['at', 'ad aliquid'],
  ['in', 'in aliquid'], ['im', 'in aliquid'], ['ob', 'contrā aliquid'], ['of', 'contrā aliquid'], ['pro', 'ante']];
// bases whose compounds keep the physical sense of their parts (ad-fluo, ef-fringo, ex-traho); "-cedo" is not "cado",
// "dirigo" is from "rego", and "prohibeo", "invenio", "intueor" long ago stopped meaning what their parts say
const DOES = new Set(['fluo', 'fundo', 'rumpo', 'frango', 'uro', 'mitto', 'pello', 'traho', 'duco', 'pono', 'moueo', 'tollo', 'iacio', 'fodio', 'curro', 'soluo', 'aperio', 'uolo', 'neco', 'morior', 'loquor', 'luceo', 'leuo', 'spiro', 'edo', 'flecto', 'rapio', 'cado']);
const UENIO_OK = new Set(['ad', 'per', 'trans', 'circum', 'super', 're']);
const compounds = [];
for (const e of src.extra.verbs) {
  const l = bare(e.l);
  if (D.verba[l] || basic.has(l)) continue;
  for (const [p, phrase] of PREFIX) {
    if (!l.startsWith(p) || l.length - p.length < 3) continue;
    const rest = l.slice(p.length);
    const cands = [rest, rest.replace(/^fring/, 'frang'), rest.replace(/^rip/, 'rap')];
    let base = cands.find(r => DOES.has(r) || (basic.has(r) && D.basic[r]?.kind === 'verb'));
    if (!base && rest === 'uenio' && UENIO_OK.has(p)) base = 'uenio';
    if (!base) continue;
    const baseDefs = basic.has(base) ? [`aliquid ${bare(base) === 'moueo' ? 'movēre' : null}`] : S.verba[Object.keys(S.verba).find(w => bare(w) === base)].d;
    if (baseDefs.some(d => !d || d.includes('null'))) continue;
    const entry = { d: baseDefs.map(d => `${phrase} ${d}`), plin: null, W: null, semel: [], note: `ex compositione: ${p}- + ${lex.cite(lex.lemmaOf(base, 'verb') || base)}`, ast: [], compound: { p, base } };
    try { for (const t of entry.d) entry.ast.push(parseDef(lex, t, 'verb')); }
    catch (err) { break; }                      // a compound that will not read as its parts is left undefined
    D.verba[l] = entry; compounds.push(l);      // its number: one above the highest word it is made of (set below)
    break;
  }
}

// every word a definition uses must be basic, grammar, or defined
const defined = (l) => basic.has(l) || D.verba[l] || D.nomina[l] || D.adiectiva[l];
const uses = {};
for (const g of ['verba', 'nomina', 'adiectiva']) for (const [l, e] of Object.entries(D[g])) {
  const s = new Set();
  for (const a of e.ast) for (const x of wordsOf(a)) if (x) s.add(x);
  if (e.alias) s.add(e.alias);
  uses[l] = [...s].filter(x => !isGrammar(lex, x) || defined(x));
  for (const x of s) if (!defined(x) && !isGrammar(lex, x)) errors.push(`${l}: uses "${x}", which has no definition`);
}
// numbers: every word uses only words numbered lower than itself (basic words and grammar are 0)
const level = {};
const numOf = (x) => basic.has(x) || (isGrammar(lex, x) && !D.verba[x] && !D.nomina[x] && !D.adiectiva[x]) ? 0 : (D.verba[x] || D.nomina[x] || D.adiectiva[x])?.n;
for (const l of compounds) D.verba[l].n = Math.max(0, ...uses[l].map(x => numOf(x) ?? 0)) + 1;
for (const l of Object.keys(uses)) {
  const n = numOf(l); level[l] = n;
  if (n == null) continue;
  for (const x of uses[l]) {
    const m = numOf(x);
    if (x === l) errors.push(`${l} (${n}): is defined by itself`);
    else if (m != null && m >= n) errors.push(`${l} (${n}): uses "${x}" (${m}), which is not lower`);
  }
}
D.level = level;

// ---------- nouns: what in the world each one finds (the engine's world kinds; others find what falls under them)
const WORLD = {
  ianua: 'door', cardo: 'part:cardo', claustrum: 'part:claustrum', saxum: 'tile:saxum', lapis: 'stone', terra: 'tile:terra', harena: 'tile:harena',
  herba: 'tile:herba', lignum: 'tile:lignum', paries: 'tile:lignum', arbor: 'thing:arbor', folium: 'part:frons', aqua: 'tile:aqua', ignis: 'fire', lux: 'light',
  ferrum: 'tile:ferrum', aurum: 'tile:aurum', argentum: 'tile:argentum', gemma: 'tile:gemma', homo: 'person', hostis: 'enemy', simulacrum: 'dummy',
  uestis: 'part:uestis', linum: 'material:linum', uis: 'energy', silua: 'group:silua', aer: 'air', truncus: 'part:truncus', radix: 'part:radix', ramus: 'part:ramus',
  cortex: 'part:cortex', alburnum: 'part:alburnum', adeps: 'part:alburnum', medulla: 'part:medulla', umor: 'part:sanguis', sucus: 'part:sanguis',
};
const bodyParts = new Set(), partName = {};
(function w(s) { for (const q of s.parts || []) { bodyParts.add(bare(q.n)); partName[bare(q.n)] = q.n; w(q); } })(comp.things.homo);
for (const p of bodyParts) if (!WORLD[p]) WORLD[p] = `part:${partName[p]}`;
// where the old hand lexicon named a world kind, keep its name for it (the engine's own spelling)
for (const e of src.nouns) if (e.ref && WORLD[bare(e.l)]) WORLD[bare(e.l)] = e.ref;
WORLD.silua = 'group:silva';
// a creature the engine can make and keep alive (data/compositions: animalia) is found as one
for (const a of Object.keys(comp.animalia || {})) if (a !== '_comment' && !WORLD[a]) WORLD[a] = 'animal:' + a;
const genusOf = (l) => { const e = D.nomina[l]; if (!e || !e.ast[0]) return null; return e.ast[0].genus; };
const ABSTRACT = new Set(['locus', 'tempus', 'uerbum', 'motus', 'sensus', 'anima', 'is', 'sonus', 'color', 'momentum', 'materia']);
// a creature the world keeps a weight for, whose definition makes it a man ("puer: homō parvus"), is found as a person
const reachesHomo = (l) => { for (let g = genusOf(l), k = 0; g && k < 12; g = genusOf(g), k++) if (g === 'homo') return true; return false; };
for (const l of Object.keys(D.nomina)) if (String(WORLD[l] || '').startsWith('animal:') && reachesHomo(l)) delete WORLD[l];
for (const l of Object.keys(D.nomina).concat([...basic].filter(b => D.basic[b]?.kind === 'noun'))) {
  if (WORLD[l]) { D.refs[l] = WORLD[l]; continue; }
  // a bare synonym or a narrowing of one ("fores: ianua", "porta: ianua magna") finds what its genus finds
  const a = D.nomina[l]?.ast[0];
  if (a && a.genus && WORLD[a.genus] && !a.does.length && !(a.of || []).length) { D.refs[l] = WORLD[a.genus]; continue; }
}
// a genus finds every kind under it ("pars" any part, "corpus" any body, "metallum" iron, gold, silver)
const under = {};
for (const l of Object.keys(D.nomina)) { let g = genusOf(l), seen = new Set([l]); while (g && !seen.has(g)) { (under[g] ||= new Set()).add(l); seen.add(g); g = genusOf(g); } }
for (const [g, set] of Object.entries(under)) {
  if (D.refs[g] || isGrammar(lex, g)) continue;
  const kinds = [...new Set([...set].map(x => D.refs[x]).filter(Boolean))];
  if (kinds.length) D.kinds[g] = kinds;
}
// "res" finds anything
D.kinds.res = [...new Set(Object.values(WORLD))];
// a narrowing of a world kind ("spiritus: aer qui in corpus animalis movetur") finds what its genus finds
for (let changed = true; changed;) {          // a narrowing of a narrowing ("rōs: stilla …", "stilla: aqua …") too
  changed = false;
  for (const l of Object.keys(D.nomina)) {
    if (D.refs[l] || D.kinds[l]) continue;
    const g = genusOf(l);
    if (g && D.refs[g] && !(D.nomina[l].ast[0]?.of || []).length) { D.refs[l] = D.refs[g]; changed = true; }
  }
}
// is it a body at all? (what is not cannot be made)
const physical = (l, seen = new Set()) => { if (seen.has(l)) return false; seen.add(l); { const a = D.nomina[l]?.ast?.[0]; if (a?.genus === 'pars' && (a.of || []).some(o => physical(o, new Set(seen)))) return true; }     // a part of a body is a body (flōs: pars herbae)
  if (ABSTRACT.has(l)) return false; if (['res', 'corpus', 'terra', 'aqua', 'aer', 'ignis', 'lux'].includes(l)) return true; const g = genusOf(l); return g ? physical(g, seen) : false; };
D.physical = Object.fromEntries(Object.keys(D.nomina).map(l => [l, physical(l)]));

// ---------- verbs and states: what each comes to in the world
D.acts = {};
for (const [l, e] of Object.entries(D.verba)) {
  if (e.alias !== undefined) { D.acts[l] = e.alias ? 'alias' : null; continue; }
  const ex = expand(D, l, { O: { slot: 'O' }, S: { slot: 'S' } });
  if (!ex) continue;
  e.opts = ex.map(seq => seq.map(op => ({ act: actOf(op), op })));
  D.acts[l] = e.opts.map(seq => seq.map(x => x.act));
}
for (const [l, e] of Object.entries(D.adiectiva)) { const a = e.ast[0]; if (a) { e.state = stateActOf(D, a); e.made = a.made || null; } }
// a verb that is "to be such" ("vīvere: vīvus esse") comes to what makes that state true
for (const [l, e] of Object.entries(D.verba)) for (const seq of e.opts || []) for (const x of seq) {
  if (x.act || x.op?.v !== 'sum' || x.op.neg || !x.op.pred?.l) continue;
  const st = D.adiectiva[x.op.pred.l]?.state;
  if (st) { x.act = st; D.acts[l] = e.opts.map(sq => sq.map(y => y.act)); }
}

// ---------- the body's officia, from what each part of it does
const NUMV = NUM;
const NUMW = (c) => { for (const pp of c.pps) if (pp.p === 'intra' && pp.np.nums?.length) return pp.np.nums.reduce((s, x) => s + x, 0); return c.advs.includes('statim') ? 0 : null; };
const limbOf = {};
(function w(s, limb) { for (const q of s.parts || []) { const n = bare(q.n); const L = ['bracchium', 'crus'].includes(n) ? n : limb; if (limb) limbOf[n] = (limbOf[n] || new Set()).add(limb); else if (!L) limbOf[n] = (limbOf[n] || new Set()).add('trunk'); w(q, L); } })(comp.things.homo, null);
const countOf = {};
(function w(s, k) { for (const q of s.parts || []) { const n = bare(q.n); countOf[n] = (countOf[n] || 0) + (q.count || 1) * k; w(q, (q.count || 1) * k); } })(comp.things.homo, 1);
const effectsOf = (cost) => {
  const ef = { mora: null, laugh: false, effects: [] };
  for (const c of cost.clauses) {
    const v = c.v, neg = c.neg, subj = c.subj?.head;
    if (v === 'morior') { ef.mora = NUMW(c); ef.laugh = !!c.laugh || (c.subj?.adjs || []).some(a => a.l === 'rideo'); continue; }
    if (neg && v === 'sentio') ef.effects.push('senseless');
    else if (neg && v === 'loquor') ef.effects.push('mute');
    else if (neg && v === 'uideo') ef.effects.push('blind');
    else if (neg && v === 'audio') ef.effects.push('deaf');
    else if (neg && v === 'alo') ef.effects.push('unnourished');
    else if (neg && v === 'circumago') ef.effects.push('stiff');
    else if (neg && v === 'sto') ef.effects.push('lame');
    else if (neg && v === 'moueo' && subj === 'membrum') ef.effects.push('limb');
    else if (neg && v === 'prehendo') ef.effects.push('grasp');
    else if (v === 'curro' && c.advs.includes('celeriter')) ef.effects.push('swift');
    else if (v === 'amitto' && c.obj[0]?.head === 'color') ef.effects.push('colourless');
    else if (v === 'fluo' && subj === 'spiritus') ef.effects.push('breathless');
    else errors.push(`a cost the body does not know how to bear: "${cost.text}"`);
  }
  return ef;
};
const keyOf = (c) => { const thing = c.obj?.[0]?.head || (c.role !== 'subj' ? c.subj?.head : null); return thing && thing !== 'animal' && thing !== 'corpus' ? `${c.v}:${thing}` : c.v; };
const costly = new Set();
for (const part of bodyParts) { const a = D.nomina[part]?.ast[0]; for (const c of a?.does || []) if (c.cost?.length || D.nomina[part].W?.[c.v] != null) costly.add(keyOf(c)); }
for (const part of bodyParts) {
  const e = D.nomina[part]; if (!e || !e.ast[0]) continue;
  const a = e.ast[0];
  if (a.nomend) D.nomend.push(part);
  for (const c of a.does) {
    const key = keyOf(c);
    if (!c.cost?.length && !(e.W && e.W[c.v] != null) && !costly.has(key)) continue;      // a work whose loss costs the body nothing
    (D.does[part] ||= []).push(key);
    const O = D.officia[key] ||= { key, parts: [], fn: [], cite: [], mora: null, laugh: false, effects: [], present: false, die: [], magic: null };
    O.parts.push(part);
    O.fn.push(`${part}: ${c.text}`);
    (O.fnOf ||= {})[part] = c.text;
    if (e.plin && !O.cite.includes(e.plin)) O.cite.push(e.plin);
    if (c.v === 'habito') O.present = true;
    for (const k of c.cost || []) {
      const ef = effectsOf(k);
      if (ef.mora != null) O.mora = O.mora == null ? ef.mora : Math.min(O.mora, ef.mora);
      O.laugh ||= ef.laugh;
      for (const x of ef.effects) if (!O.effects.includes(x)) O.effects.push(x);
      if (k.removed) O.present = true;
      O.die.push(`${part}: ${k.text}`);
    }
    // what the magic must do to do this work instead: the basic acts the work comes to
    const W = e.W?.[c.v];
    if (W != null) {
      const ex = PRIM_V.includes(c.v) ? [[{ v: c.v, obj: { l: c.obj?.[0]?.head || c.subj?.head } }]] : expand(D, c.v, { O: { l: c.obj?.[0]?.head || (c.voice === 'pas' ? c.subj?.head : null) || part } });
      const ops = (ex?.[0] || []).filter(op => op.v !== 'sum').map(op => ({ v: op.v, obj: op.obj?.l || null }));
      O.magic = { W, once: e.semel.includes(c.v), match: ops };
    }
  }
}
for (const O of Object.values(D.officia)) {
  const same = new Set(O.parts).size === 1;
  O.need = same && countOf[O.parts[0]] > 1 && !O.parts.every(p => [...(limbOf[p] || [])].some(x => x !== 'trunk')) ? 'any' : 'all';
  O.scope = O.parts.every(p => [...(limbOf[p] || [])].every(x => x === 'bracchium' || x === 'crus')) ? 'limb' : null;
}

if (errors.length) { console.error(errors.join('\n')); console.error(`\n${errors.length} problem(s): nothing written.`); process.exit(1); }
D.coniunctiones = Object.fromEntries(Object.entries(S.coniunctiones || {}).filter(([k]) => k !== '_comment'));
D.genus = Object.fromEntries(Object.keys(D.nomina).map(l => [l, genusOf(l)]).filter(([, g]) => g));
// ---------- what a stuff is: an object, a liquid or a gas, read from its definition
// A noun is what its kind is (sanguis is a ūmor, so a liquid), unless its own words say otherwise: dūrus makes it an
// object (glacies: "aqua frīgida et dūra"), ūmidus a liquid. The elements say their own: terra an object, aqua a
// liquid, āēr a gas, ignis a gas (flame is burning air).
// the basic nouns say their state in the rule the player reads ("… a liquid …", "… a gas …", "… an object …")
const primState = (l) => { const t = String(S.primitiva?.nomina?.[l] || ''); return /\ba liquid\b/.test(t) ? 'liquid' : /\ba gas\b/.test(t) ? 'gas' : /\ban object\b/.test(t) ? 'object' : null; };
const ELEMENT_STATE = new Proxy({}, { get: (_, l) => primState(l) });
D.status = {};
const stateOf = (l, seen = new Set()) => {
  if (seen.has(l)) return 'object'; seen.add(l);
  const a = D.nomina[l]?.ast?.[0];
  const q = a?.quals || [];
  // a quality whose rule says what state it gives ("dūrus: … is an object", "ūmidus: … is a liquid")
  for (const x of q) { const t = String(S.primitiva?.adiectiva?.[x] || ''); const m = t.match(/ is (an object|a liquid|a gas)\b/); if (m) return m[1].split(' ').pop(); }
  if (ELEMENT_STATE[l] && !a) return ELEMENT_STATE[l];
  const g = a?.genus;
  return g ? stateOf(g, seen) : (ELEMENT_STATE[l] || 'object');
};
for (const l of [...Object.keys(D.nomina), ...[...basic].filter(b => D.basic[b]?.kind === 'noun')]) D.status[l] = stateOf(l);
// ---------- what the definitions say a stuff looks like, what moves through a part, what a body holds
// colour: a colour word among the qualities of its definition, or its kind's ("sanguis: ūmor corporis ruber" → red)
const colourWord = (q) => { const e = lex.entries.get(q) || [...lex.entries.values()].find(x => bare(x.l) === q); return String(e?.desc || '').startsWith('color:') ? e.desc.slice(6) : null; };
const colourOf = (l, seen = new Set()) => { if (seen.has(l)) return null; seen.add(l); const a = D.nomina[l]?.ast?.[0]; if (!a) return null; for (const q of a.quals || []) { const c = colourWord(q); if (c) return c; } return a.genus ? colourOf(a.genus, seen) : null; };
D.color = {};
for (const l of Object.keys(D.nomina)) { const c = colourOf(l); if (c) D.color[l] = c; }
// a channel: "vēna: pars corporis per quam sanguis movētur" → what moves through it
D.channel = {};
for (const [l, e] of Object.entries(D.nomina)) for (const c of e.ast?.[0]?.does || []) if (c.role === 'per' && c.v === 'moueo' && c.subj?.head) D.channel[l] = c.subj.head;
// what grows from what: "rāmus: pars arboris quae ex truncō crēscit" (a kind grows from what its kind grows from)
D.growsFrom = {};
const growFrom = (l, seen = new Set()) => { if (seen.has(l)) return null; seen.add(l); const a = D.nomina[l]?.ast?.[0]; if (!a) return null; for (const c of a.does || []) if (c.v === 'cresco') { const q = (c.pps || []).find(x => x.p === 'ex' || x.p === 'e'); if (q?.np?.head) return q.np.head; } return a.genus ? growFrom(a.genus, seen) : null; };
for (const l of Object.keys(D.nomina)) { const g = growFrom(l); if (g) D.growsFrom[l] = g; }
// what a thing has: "animal: corpus quod animam habet", "vīvus: quī animam habet" (a quality's having is its
// bearer's), and all its kind has. When one thing becomes another, what both have is kept (magic.js becomeAct)
D.has = {};
const havesOf = (a) => [...(a?.does || []), ...(a?.restrict || [])].filter(c => c.v === 'habeo' && !c.neg).flatMap(c => (c.obj || []).map(o => o.head || o.np?.head || o).filter(x => typeof x === 'string'));
const hasOf = (l, seen = new Set()) => {
  if (seen.has(l)) return []; seen.add(l);
  const a = D.nomina[l]?.ast?.[0]; if (!a) return [];
  const out = new Set(havesOf(a));
  for (const q of a.quals || []) for (const x of havesOf(D.adiectiva[q]?.ast?.[0])) out.add(x);
  if (a.genus) for (const x of hasOf(a.genus, seen)) out.add(x);
  return [...out];
};
for (const l of Object.keys(D.nomina)) { const h = hasOf(l); if (h.length) D.has[l] = h; }
// held by a body: a liquid or a gas that its definition says is the body's ("ūmor corporis"; "āēr quī in corpus movētur")
D.heldInBody = {};
for (const [l, e] of Object.entries(D.nomina)) {
  const a = e.ast?.[0]; if (!a || D.status[l] === 'object') continue;
  const ofBody = (a.of || []).includes('corpus') || (a.does || []).some(c => c.v === 'moueo' && (c.pps || []).some(q => q.p === 'in' && /corpus/.test(JSON.stringify(q))));
  if (ofBody) D.heldInBody[l] = D.status[l];
}
// ---------- what a body cannot live without, by the measure: "cuius dīmidiō ex corpore mōtō animal moritur"
// A fraction is read from its own definition ("dīmidium: pars ūna ex duābus" = 1/2).
const fractionOf = (l) => { const a = D.nomina[l]?.ast?.[0]; const of = a?.where?.find(w => w.p === 'ex'); return a && a.nums?.length && of && NUMV[of.np] ? a.nums[0] / NUMV[of.np] : null; };
D.vita = {};
for (const [l, e] of Object.entries(D.nomina)) for (const c of e.ast?.[0]?.does || []) {
  if (c.v !== 'morior') continue;
  const f = (c.abl || []).map(x => fractionOf(x.head)).find(x => x != null);
  if (f == null) continue;
  D.vita[l] = { lose: f, mora: NUMW(c), text: c.text, cite: e.plin || null };
}
// ---------- what the body must be kept supplied with, read from the definitions:
//   the stuff: "spīritus: āēr quī in sanguine per corpus movētur, sine quō animal intra sexaginta mōmenta sentīre
//     nōn potest et intra centum octoginta mōmenta moritur" (what it lies in, and what going without it costs, when)
//   who supplies it: "pulmō: … quae spīritum ex āere in sanguinem movet" (and from what: āēr)
//   who moves what it lies in: "cor: … quae sanguinem per vēnās rigat"
// The body keeps a count of how long it has gone without; supplied again, it recovers (body.js judge).
D.store = {};
const headOf = (x) => x?.head || x?.np?.head || (typeof x === 'string' ? x : null);
const ppHead = (c, ps) => headOf((c.pps || []).find(q => ps.includes(q.p))?.np);
for (const [l, e] of Object.entries(D.nomina)) for (const c of e.ast?.[0]?.does || []) {
  const sine = (c.cost || []).filter(k => k.how === 'sine'); if (!sine.length) continue;
  const costs = [];
  for (const k of sine) for (const cl of k.clauses) {
    const m = NUMW(cl); if (m == null) continue;
    if (cl.v === 'morior') costs.push({ mora: m, die: true, text: k.text });
    else costs.push({ mora: m, effects: effectsOf({ clauses: [cl], text: k.text }).effects, text: k.text });
  }
  if (!costs.length) continue;
  const via = ppHead(c, ['in']);
  const suppliers = [], movers = []; let from = null;
  for (const part of bodyParts) for (const d of D.nomina[part]?.ast?.[0]?.does || []) {
    const obj = headOf(d.obj?.[0]);
    if (['moueo', 'fundo'].includes(d.v) && obj === l && (!via || ppHead(d, ['in']) === via)) { suppliers.push(part); from = from || ppHead(d, ['ex', 'e']); }
    if (via && ['moueo', 'rigo'].includes(d.v) && obj === via && d.role === 'subj') movers.push(part);
  }
  if (!suppliers.length) continue;
  D.store[l] = { via, from, suppliers: [...new Set(suppliers)], movers: [...new Set(movers)], costs: costs.sort((a, b) => a.mora - b.mora), cite: e.plin || null };
}
// hollow parts: what their definitions say is in them ("in quā cibus concoquitur") or moves through them ("per quam
// sanguis movētur"): those, and only those, hold something, and may be filled
D.hollow = {};
for (const part of bodyParts) for (const d of D.nomina[part]?.ast?.[0]?.does || []) {
  if (!['in', 'per'].includes(d.role)) continue;
  const what = headOf(d.subj) || headOf(d.obj?.[0]); if (what && !D.hollow[part]) D.hollow[part] = what;
}
// ---------- a basic adjective that says where a thing is, in the rule the player reads ("on the right: …")
D.place = {};
for (const [l, t] of Object.entries(S.primitiva?.adiectiva || {})) { const m = String(t).match(/^on the (right|left)\b/); if (m) D.place[bare(l)] = m[1]; }
// ---------- what an adjective measures, for comparing (maior, calidissimus, tam … quam): the basic adjectives say in
// their rules ("measured by mass"); a defined one measures what its definition does ("gelidus: valdē frīgidus"; "altus:
// quī sursum est" by where it is, from the adverb's own meaning)
D.measure = {};
for (const [l, t] of Object.entries(S.primitiva?.adiectiva || {})) { const m = String(t).match(/measured by (mass|heat|height|nearness|number)(, the less the more)?/); if (m) D.measure[bare(l)] = { by: m[1], sign: m[2] ? -1 : 1 }; }
const ADV_MEASURE = { up: ['height', 1], down: ['height', -1], near: ['nearness', 1], far: ['nearness', -1] };
const advMeaning = (x) => (src.particles?.adverbs || {})[x] ?? (src.particles?.adverbs || {})[x.replace(/u/g, 'v')];
for (let pass = 0; pass < 3; pass++) for (const [l, e] of Object.entries(D.adiectiva)) {
  if (D.measure[l]) continue;
  const a = e.ast?.[0]; if (!a) continue;
  if (a.base && D.measure[a.base]) { D.measure[l] = D.measure[a.base]; continue; }
  for (const q of a.quals || []) if (D.measure[q]) { D.measure[l] = D.measure[q]; break; }
  if (D.measure[l]) continue;
  for (const c of [...(a.restrict || []), ...(a.does || [])]) for (const x of c.advs || []) { const m = ADV_MEASURE[advMeaning(x)]; if (m && !D.measure[l]) D.measure[l] = { by: m[0], sign: m[1] }; }
}
// ---------- each noun's definition, as the world can test it: its kind, its qualities, and each clause, with the
// role the noun has in it and the other nouns in it (for "rēx": who rules; for "rēx Carthāginis": rules Carthage)
D.clauses = {};
const headOf2 = (x) => x?.head || x?.np?.head || null;
for (const [l, e] of Object.entries(D.nomina)) {
  const a = e.ast?.[0]; if (!a) continue;
  const cls = (a.does || []).map(c => {
    const others = [];
    for (const o of c.obj || []) if (headOf2(o)) others.push({ l: headOf2(o), as: 'obj' });
    if (c.subj && headOf2(c.subj) && c.role !== 'subj') others.push({ l: headOf2(c.subj), as: 'subj' });
    for (const q of c.pps || []) if (headOf2(q)) others.push({ l: headOf2(q), as: 'pp:' + q.p });
    for (const q of c.abl || []) if (headOf2(q)) others.push({ l: headOf2(q), as: 'abl' });
    const op = D.verba[c.v]?.opts?.[0]?.[0]?.op;
    return { v: c.v, neg: !!c.neg, role: c.role, voice: c.voice, others, base: PRIM_V.includes(c.v) ? c.v : op?.v || null, basePas: op?.voice === 'pas', basePP: (op?.pps || []).map(q => q.p) };
  });
  if (cls.length || (a.quals || []).length) D.clauses[l] = { genus: a.genus || null, quals: a.quals || [], clauses: cls };
}
D.world = Object.keys(WORLD);
// ---------- each verb and the verb its definition is made of: a deed of a verb is a deed of every verb above it
// ("dūcere: aliquid sēcum movēre" is a movēre); a verb defined by another and nothing more is that verb ("regere:
// aliquid dūcere" is a dūcere: what leads, rules)
D.verbNext = {};
for (const [l, e] of Object.entries(D.verba)) {
  const c = e.ast?.[0]?.clauses?.[0]; if (!c || !c.v || c.v === l) continue;
  const slotOnly = (xs) => (xs || []).every(x => ['aliquis', 'alius'].includes(x.head));
  D.verbNext[l] = { next: c.v, bare: !c.neg && slotOnly(c.obj) && !(c.pps || []).length && !(c.advs || []).length && !(c.abl || []).length && !c.manner && !c.pred && (c.voice === 'act' || c.voice == null) };
}
for (const g of ['verba', 'nomina', 'adiectiva']) for (const e of Object.values(D[g])) delete e.ast;
fs.writeFileSync(R + 'data/definitiones.json', JSON.stringify(D));
const n = Object.keys(D.verba).length + Object.keys(D.nomina).length + Object.keys(D.adiectiva).length;
console.log(`${n} words defined (${compounds.length} of them compounds) over ${basic.size} basic words; deepest level ${Math.max(...Object.values(level))}; ${Object.keys(D.officia).length} officia.`);
