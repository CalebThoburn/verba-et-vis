// The magic's own dictionary (data/definitiones.src.json). A few basic words the magic does or knows directly;
// every other word is defined in Latin by words below it, never in a circle. This module reads those definitions:
//   parseDef(lex, text, kind)  -> a clause tree (build time: tools/build_definitions.mjs)
//   expand(D, clause, bind)    -> the basic acts a clause comes to, once every word is defined away
//   actOf(op)                  -> what the magic does in the world for one basic act (the engine's own verbs)
import { norm, qOK, shown } from './latin.js';

export const bare = (l) => norm(String(l || '')).replace(/[²³⁴⁵⁶⁷⁸⁹]/g, '');
export const PRIM_V = ['moueo', 'muto', 'diuido', 'iungo', 'facio', 'dico', 'sentio', 'sum'];
// grammar: words that are not things or doings, and need no definition
const GRAMMAR_POS = new Set(['pron', 'dem', 'prep', 'conj', 'neg']);
export const NUM = { unus: 1, duo: 2, tres: 3, quattuor: 4, quinque: 5, sex: 6, septem: 7, octo: 8, nouem: 9, decem: 10, uiginti: 20, triginta: 30, quadraginta: 40, quinquaginta: 50, sexaginta: 60, septuaginta: 70, octoginta: 80, nonaginta: 90, centum: 100, ducenti: 200, trecenti: 300 };
const BASIC_ADV = new Set(['non', 'celeriter', 'cito', 'leniter', 'ualde', 'fortiter', 'maxime', 'magis', 'minus', 'sursum', 'deorsum', 'procul', 'longe', 'prope', 'statim', 'nunc', 'iam', 'semper', 'diu', 'retro', 'saepe', 'deinde', 'sicut', 'ita', 'circum', 'intus', 'semel', 'bis', 'ter', 'omnino', 'intra', 'extra', 'supra', 'infra', 'circa', 'contra', 'ante', 'post']);
const SLOT = { aliquis: true, alius: true };
const REL = 'qui';
const CASES = ['nom', 'gen', 'dat', 'acc', 'abl'];

// ------------------------------------------------------------ reading a definition
function tokens(lex, text) {
  const out = [];
  for (const raw of text.replace(/([,;.])/g, ' $1 ').split(/\s+/).filter(Boolean)) {
    if (/^[,;.]$/.test(raw)) { out.push({ w: raw, punct: raw }); continue; }
    const all = (lex.allReadings(norm(raw)) || []).filter(a => a.case !== 'voc' && a.pos !== 'name');
    // the dictionary's own words are marked as the player must mark them: only readings that agree are kept
    const an = all.filter(a => qOK(raw, a.q));
    if (all.length && !an.length) throw new Error(`"${raw}" is marked wrongly: ${[...new Set(all.map(a => shown(a.q || a.form)))].slice(0, 3).join(' or ')}`);
    if (!an.length) throw new Error(`"${raw}" is not a form the lexicon knows`);
    out.push({ w: raw, an });
  }
  return out;
}
const isVerbA = (a, moods) => a.pos === 'verb' && moods.includes(a.mood);
const nominal = (t) => t.an && !t.an.some(a => a.pos === 'prep' || (a.pos === 'adv' && BASIC_ADV.has(bare(a.lemma))) || (a.pos === 'conj' && ['sicut', 'et', 'aut'].includes(bare(a.lemma)))) && t.an.some(a => ['noun', 'adj', 'pron', 'dem', 'part'].includes(a.pos) && (a.case || a.pos === 'dem'));
const relA = (t) => t.an?.find(a => a.pos === 'pron' && bare(a.lemma) === REL);
const prepA = (t) => t.an?.find(a => a.pos === 'prep');
const advA = (t) => t.an?.find(a => a.pos === 'adv' || a.pos === 'neg');
const conjIs = (t, ...ws) => t.an?.some(a => a.pos === 'conj' && ws.includes(bare(a.lemma)));
const agree = (a, b) => (a.case === b.case || a.case === 'any' || b.case === 'any') && (!a.num || !b.num || a.num === b.num || a.num === 'any' || b.num === 'any') && (!a.gen || !b.gen || a.gen === b.gen || a.gen === 'any' || b.gen === 'any');

// which lemmas the dictionary knows: a reading of a known word is preferred ("alio" is alius, not alium, garlic)
let KNOWN = () => false;
export function setKnown(fn) { KNOWN = fn; }
const rank = (a) => (KNOWN(bare(a.lemma)) ? 0 : 1) + (a.pos === 'pron' || a.pos === 'dem' ? 0 : a.pos === 'part' ? 0.75 : 0.5);
const byKnown = (an) => [...an].sort((x, y) => rank(x) - rank(y));
const NOMPOS = ['noun', 'adj', 'pron', 'dem', 'part'];
/** A run of nominal words becomes noun phrases: each head with what agrees with it, genitives hung on it,
 *  nouns joined by "aut"/"et". Returns the phrases in order. */
function npsAll(run, prefCases) {
  // try a few readings of the first word's case; keep the split into the fewest phrases
  let best = null;
  for (const c of prefCases) {
    const r = segment(run, c);
    if (r && (!best || r.length < best.length)) best = r;
  }
  if (!best) throw new Error(`"${run.map(t => t.w).join(' ')}": no reading`);
  return best;
}
function segment(run, firstCase) {
  const out = [];
  let cur = null, lastGen = null, coord = null;
  const open = (t, wantCase) => {
    const cands = byKnown(t.an.filter(a => NOMPOS.includes(a.pos) && (a.case || a.pos === 'dem')));
    const okCase = (x) => !wantCase || x.case === wantCase || x.case === 'any' || x.pos === 'dem';
    const known = cands.filter(x => KNOWN(bare(x.lemma)));
    const a = known.find(okCase) || known[0] || cands.find(okCase) || cands[0];
    if (!a) return null;
    const np = { head: bare(a.lemma), pos: a.pos, case: a.case && a.case !== 'any' ? a.case : (wantCase || 'any'), num: a.num, gen: a.gen, adjs: [], gens: [], nums: [], w: t.w, combos: cands.filter(x => x.lemma === a.lemma && (x.case === a.case || !wantCase)).map(x => ({ case: x.case === 'any' ? (wantCase || 'any') : x.case, num: x.num, gen: x.gen })) };
    Object.defineProperty(np, 'cases', { value: new Set(cands.filter(x => x.lemma === a.lemma).map(x => x.case)), enumerable: false });
    if (NUM[bare(a.lemma)]) { np.nums.push(NUM[bare(a.lemma)]); np.numOnly = true; }
    return np;
  };
  const fits = (np, t) => {
    const combos = np.combos.filter(cb => t.an.some(a => NOMPOS.includes(a.pos) && (a.pos === 'dem' || agree(a, cb))));
    return combos.length ? combos : null;
  };
  for (let i = 0; i < run.length; i++) {
    const t = run[i];
    if (t.aut || t.et) { coord = t.aut ? 'aut' : 'et'; continue; }
    if (!cur) { cur = open(t, out.length ? null : firstCase); if (!cur) return null; lastGen = null; continue; }
    // agrees with the phrase being built: an adjective, a participle, a number, or the noun the adjectives were waiting for
 // a noun with a genitive reading after a noun is whose it is ("pars manus"), not a second noun
    const genNoun = cur.pos === 'noun' && t.an.some(a => a.case === 'gen' && a.pos === 'noun');
    let cb = genNoun ? null : fits(cur, t);
    // a reading of a word the dictionary does not have gives way to one it has ("secum" is cum se, not a noun)
    if (cb) { const ag = t.an.filter(x => NOMPOS.includes(x.pos) && (x.pos === 'dem' || cb.some(c => agree(x, c)))); if (!ag.some(x => KNOWN(bare(x.lemma))) && t.an.some(x => KNOWN(bare(x.lemma)))) cb = null; }
    if (cb && !(coord && t.an.some(a => a.pos === 'noun') && !t.an.some(a => a.pos === 'adj'))) {
      const a = byKnown(t.an.filter(x => NOMPOS.includes(x.pos) && (x.pos === 'dem' || cb.some(c => agree(x, c)))))[0];
      cur.combos = cb;
      const isNoun = a.pos === 'noun' || a.pos === 'pron';
      if (NUM[bare(a.lemma)]) cur.nums.push(NUM[bare(a.lemma)]);
      else if (isNoun && (cur.numOnly || (a.pos === 'noun' && (['adj', 'part'].includes(cur.pos) || ['alius', 'omnis', 'nullus', 'ullus', 'totus', 'idem', 'ipse', 'unus', 'multus'].includes(cur.head))))) { cur.adjs.push({ l: cur.head, pos: cur.pos }); cur.head = bare(a.lemma); cur.pos = a.pos; cur.numOnly = false; }
      else if (isNoun && a.pos === 'noun' && cur.pos === 'noun') { out.push(cur); cur = open(t, null); lastGen = null; coord = null; continue; }
      else cur.adjs.push({ l: bare(a.lemma), pos: a.pos });
      cur.case = cb[0].case !== 'any' ? cb[0].case : cur.case; cur.num = cb[0].num || cur.num; cur.gen = cb[0].gen || cur.gen;
      coord = null; continue;
    }
    // a noun joined by aut/et in the same case: "pectus aut ventrem"
    if (coord) {
      const n = t.an.find(a => (a.pos === 'noun' || a.pos === 'pron') && cur.combos.some(c => c.case === a.case));
      if (n) { (cur.alt ||= []).push(bare(n.lemma)); coord = null; continue; }
      const g = t.an.find(a => a.case === 'gen' && a.pos === 'noun');
      if (g && lastGen) { (lastGen.alt ||= []).push(bare(g.lemma)); coord = null; continue; }
    }
    // a genitive: whose it is ("partes corporis alicuius")
    let g = byKnown(t.an.filter(a => a.case === 'gen' && ['noun', 'pron', 'adj', 'part'].includes(a.pos)))[0];
    if (g && !KNOWN(bare(g.lemma)) && t.an.some(x => KNOWN(bare(x.lemma)))) g = null;
    if (g) {
      if (lastGen && (g.pos === 'adj' || g.pos === 'part') && agree(g, { case: 'gen', num: lastGen.num, gen: lastGen.gen })) { lastGen.adjs.push({ l: bare(g.lemma), pos: g.pos }); continue; }
      const ng = { head: bare(g.lemma), pos: g.pos, num: g.num, gen: g.gen, adjs: [], gens: [] };
      (lastGen && g.pos === 'pron' ? lastGen : cur).gens.push(ng);
      if (g.pos === 'noun') lastGen = ng; else if (!lastGen) lastGen = ng;
      continue;
    }
    // anything else begins a new phrase
    out.push(cur); cur = open(t, null); lastGen = null; coord = null;
    if (!cur) return null;
  }
  if (cur) out.push(cur);
  for (const n of out) delete n.combos;
  return out;
}
function nps(run, prefCases) {
  const all = npsAll(run, prefCases);
  if (all.length !== 1) throw new Error(`"${run.map(t => t.w).join(' ')}": the words do not agree`);
  return all[0];
}

/** One clause: its verb, and every phrase given its role. mood: 'inf' | 'fin' | 'part'. */
function clause(toks, mood, ctx = {}) {
  const moods = mood === 'inf' ? ['inf'] : mood === 'fin' ? ['ind', 'subj'] : [];
  // the verb: the last word that can be one; "non potest" with an infinitive is that infinitive, made modal
  let vi = -1, va = null;
  for (let i = toks.length - 1; i >= 0; i--) { const a = toks[i].an?.find(x => isVerbA(x, moods)); if (a) { vi = i; va = a; break; } }
  let modal = null;
  if (va && bare(va.lemma) === 'possum') {
    const j = toks.findIndex((t, k) => k !== vi && t.an?.some(x => isVerbA(x, ['inf'])));
    if (j >= 0) { modal = 'possum'; const inf = toks[j].an.find(x => isVerbA(x, ['inf'])); toks = toks.filter((_, k) => k !== vi); vi = toks.indexOf(toks.find((t, k) => k === (j < vi ? j : j))); va = inf; vi = j; }
  }
  if (!va && mood === 'part') { /* a participle phrase: the participle is the verb */ }
  if (!va && !ctx.verbless) throw new Error(`no ${mood === 'inf' ? 'infinitive' : 'verb'} in "${toks.map(t => t.w).join(' ')}"`);
  const c = { v: va ? bare(va.lemma) : null, voice: va ? (va.voice === 'pas' ? 'pas' : 'act') : null, mood, neg: false, modal, obj: [], pps: [], advs: [], nums: [] };
  if (va && bare(va.lemma) === 'fio') { c.v = 'facio'; c.voice = 'pas'; }
  const rest = toks.filter((_, i) => i !== vi);
  const prefer = (mood === 'fin' || ctx.finite) ? ['nom', 'acc', 'dat', 'abl', 'gen'] : ['acc', 'dat', 'abl', 'gen', 'nom'];
  let i = 0;
  const takeRun = () => { const run = []; while (i < rest.length && !rest[i].punct && (nominal(rest[i]) || (conjIs(rest[i], 'aut', 'et') && run.length && rest[i + 1] && nominal(rest[i + 1])))) { if (conjIs(rest[i], 'aut')) run.push({ ...rest[i], aut: true }); else if (conjIs(rest[i], 'et')) run.push({ ...rest[i], et: true }); else run.push(rest[i]); i++; } return run; };
  const free = [];
  while (i < rest.length) {
    const t = rest[i];
    if (t.punct) { i++; continue; }
    const p = prepA(t);
    if (p && !(t.an.some(a => a.pos === 'adv') && !(rest[i + 1] && nominal(rest[i + 1])))) {
      i++; const run = takeRun(); if (!run.length) throw new Error(`"${t.w}" has no noun`);
      const pc = p.governs ? (bare(p.lemma) === 'in' || bare(p.lemma) === 'sub' || bare(p.lemma) === 'super' ? ['acc', 'abl'] : [p.governs]) : ['acc', 'abl'];
      const all = npsAll(run, pc);
      c.pps.push({ p: bare(p.lemma), np: all[0] });
      if (all.length > 1) free.push(...all.slice(1).map(n => ({ np: n })));
      continue;
    }
    if (bare(t.w) === 'sicut') { i++; const run = takeRun(); c.manner = npsAll(run, ['nom', 'abl', 'acc'])[0]; continue; }
    if (t.an.some(a => a.pos === 'neg')) { c.neg = true; i++; continue; }
    if (conjIs(t, 'et', 'aut', 'atque')) { i++; continue; }
    if (nominal(t)) {
      // a noun that cannot be the subject (it does not agree with the verb in number: "quī testēs habet") is not read so
      const head = t.an.filter(x => ['noun', 'pron'].includes(x.pos)), noNom = (mood === 'fin' || ctx.finite) && va?.num && head.some(x => x.case === 'nom') && head.filter(x => x.case === 'nom').every(x => x.num && x.num !== va.num) && head.some(x => x.case !== 'nom');
      const run = takeRun(); if (run.length) { npsAll(run, noNom ? prefer.filter(x => x !== 'nom').concat('nom') : prefer).forEach(n => free.push({ np: n })); continue; }
    }
    const ad = advA(t);
    if (ad) { c.advs.push(bare(ad.lemma)); i++; continue; }
    throw new Error(`"${t.w}" has no place`);
  }
  // free noun phrases take roles by case
  const passiveLike = c.voice === 'pas' || c.v === 'sum';
  for (const { np } of free) {
    if (!np) continue;
    if (np.case === 'nom' && c.v === 'sum' && ['adj', 'part'].includes(np.pos) && !c.pred) { c.pred = np; continue; }
    if (np.case === 'nom') { if (!c.subj) c.subj = np; else if (passiveLike || c.v === 'facio') c.pred = np; else c.pred = np; }
    else if (np.case === 'acc') {
      const onlyAdj = ['adj', 'part'].includes(np.pos);
      if (onlyAdj && (c.v === 'sum' || c.obj.length)) c.pred = np;
      else if (mood === 'inf' && passiveLike && !c.subj && !ctx.finite) c.subj = np;     // acc + inf: "aliquid apud se esse"
      else c.obj.push(np);
    }
    // a form that is dative or ablative: with a verb that gives or joins to someone it is the dative; with any other,
    // the ablative, the means ("crūribus movērī": moved by the legs)
    else if (np.case === 'dat' && !['iungo', 'dico', 'do'].includes(c.v) && np.cases?.has('abl')) { np.case = 'abl'; (c.abl ||= []).push(np); }
    else if (np.case === 'dat') c.dat = np;
    else if (np.case === 'abl') (c.abl ||= []).push(np);
    else if (np.case === 'gen') { const host = c.obj[c.obj.length - 1] || c.subj; if (host) host.gens.push(np); else throw new Error(`genitive "${np.w}" belongs to nothing`); }
  }
  return c;
}

/** Split at a top-level "et"/"deinde" where both sides have their own verb of the mood. */
function splitCoord(toks, moods) {
  const parts = []; let cur = [];
  for (const t of toks) {
    if ((conjIs(t, 'et') || bare(t.w) === 'deinde') && cur.some(x => x.an?.some(a => isVerbA(a, moods)))) { parts.push(cur); cur = []; continue; }
    cur.push(t);
  }
  parts.push(cur);
  // an "et" that joins two nouns stays inside its part: rejoin parts with no verb
  const out = [];
  for (const p of parts) { if (out.length && !p.some(x => x.an?.some(a => isVerbA(a, moods)))) out[out.length - 1].push({ w: 'et', an: [{ pos: 'conj', lemma: 'et' }] }, ...p); else out.push(p); }
  return out;
}

/** A verb's definition: an infinitive phrase, or several joined by "et" (done one after another). */
function verbDef(lex, text) {
  const toks = tokens(lex, text).filter(t => !t.punct || t.punct === ',');
  return splitCoord(toks, ['inf']).map(p => clause(p, 'inf'));
}

// the relative clause kinds in a noun's definition
const ABL_ABS = new Set(['frango', 'rumpo', 'perfodio', 'moueo']);
/** A noun's (or adjective's) definition: what it is, what it does, and what its loss costs. */
function nounDef(lex, text, kind) {
  const toks = tokens(lex, text);
  const out = { genus: null, of: [], made: null, where: [], does: [], nomend: false, quals: [], restrict: [] };
  // the head: up to the first relative pronoun or comma
  let k = toks.findIndex(t => t.punct || relA(t) || (prepA(t) && toks[toks.indexOf(t) + 1] && relA(toks[toks.indexOf(t) + 1])));
  if (k < 0) k = toks.length;
  const head = toks.slice(0, k);
  if (kind === 'noun') {
    // a participle in the head is a reduced clause: "res ex ligno facta", "terra in partes parvas divisa"
    const pi = head.findIndex((t, i) => i > 0 && t.an.some(a => a.pos === 'part' && a.case === 'nom' && KNOWN(bare(a.lemma))) && !t.an.some(a => a.pos === 'noun' && KNOWN(bare(a.lemma))));
    const np0 = head.slice(0, pi > 0 ? pi : head.length).filter(t => !prepA(t));
    const ppStart = head.findIndex(t => prepA(t));
    const nomPart = (ppStart > 0 && (pi < 0 || ppStart < pi)) ? head.slice(0, ppStart) : head.slice(0, pi > 0 ? pi : head.length);
    const mark = (ts) => ts.filter(t => { if (t.an.some(a => a.pos === 'adv' && BASIC_ADV.has(bare(a.lemma))) && !nominal(t)) { (out.advs ||= []).push(bare(t.w)); return false; } return true; })
      .map(t => conjIs(t, 'aut') ? { ...t, aut: true } : conjIs(t, 'et') ? { ...t, et: true } : t);
    const h = nps(mark(nomPart.length ? nomPart : np0), ['nom', 'acc']);
    out.genus = h.head; out.alt = h.alt || null; out.quals = h.adjs.map(a => a.l); out.nums = h.nums;
    out.of = h.gens.map(g => [g.head, ...(g.alt || [])]).flat();
    const tail = head.slice(nomPart.length);
    if (tail.length) {
      const c = clause(tail, 'part', { verbless: true });
      for (const pp of c.pps) { if (pp.p === 'ex' && (c.v === 'facio')) out.made = pp.np.head; else out.where.push({ p: pp.p, np: pp.np.head }); }
      if (c.pred) out.quals.push(c.pred.head);
      if (c.dat) out.like = c.dat.head;
      (c.obj || []).forEach(o => out.quals.push(o.head));
      if (c.v && c.v !== 'facio') out.restrict.push(c);
    }
    // a word whose part-participle stands alone: "factum" in "corpus factum simile homini"
    const partTok = head.find(t => t.an.some(a => a.pos === 'part' && bare(a.lemma) === 'fio'));
    if (partTok) out.factum = true;
  } else {
    // an adjective: "valde frigidus", "ex ferro factus", or a relative clause below
    const c = clause(head, 'part', { verbless: true });
    out.genus = null;
    const adj = head.find(t => t.an.some(a => a.pos === 'adj'));
    if (adj && !c.v) { out.base = bare(adj.an.find(a => a.pos === 'adj').lemma); out.advs = c.advs; }
    const factus = head.some(t => t.an.some(a => a.pos === 'part' && bare(a.lemma) === 'fio'));
    for (const pp of c.pps) if (pp.p === 'ex' && (c.v === 'facio' || factus)) out.made = pp.np.head;
  }
  // relative clauses: what it does, and what its loss costs
  let i = k, last = null;
  const segs = [];
  let cur = [];
  for (; i < toks.length; i++) { const t = toks[i]; if (t.punct === ',' || t.punct === ';' || t.punct === '.') { if (cur.length) segs.push(cur); cur = []; continue; } cur.push(t); }
  if (cur.length) segs.push(cur);
  for (let seg of segs) {
    if (conjIs(seg[0], 'et')) seg = seg.slice(1);
    let prep = null;
    if (prepA(seg[0]) && seg[1] && relA(seg[1])) { prep = bare(prepA(seg[0]).lemma); seg = seg.slice(1); }
    const r = relA(seg[0]);
    if (!r) throw new Error(`"${seg.map(t => t.w).join(' ')}": a clause must begin with qui/quae/quod`);
    const relCases = seg[0].an.filter(a => bare(a.lemma) === REL).map(a => a.case);
    const body = seg.slice(1);
    // consequence: "qua fracta ...", "quo fracto ...", "qua ex corpore mota ...", "sine qua ..."
    const abs = body.findIndex(t => t.an?.some(a => a.pos === 'part' && a.case === 'abl' && ABL_ABS.has(bare(a.lemma))));
    const firstVerb = body.findIndex(t => t.an?.some(a => isVerbA(a, ['ind', 'subj'])));
    if (prep === 'sine' || (relCases.includes('abl') && abs >= 0 && (firstVerb < 0 || abs < firstVerb))) {
      const how = prep === 'sine' ? 'sine' : bare(body[abs].an.find(a => a.pos === 'part').lemma);
      const absPP = abs > 0 ? clause(body.slice(0, abs), 'part', { verbless: true }).pps : [];
      const rest = prep === 'sine' ? body : body.slice(abs + 1);
      const conseq = splitCoord(rest, ['ind', 'subj']).map(p => clause(p, 'fin', { finite: true }));
      // a participle beside the subject ("animal ridens statim moritur")
      for (const q of conseq) { if (q.subj?.adjs?.some(a => a.l === 'rideo')) q.laugh = true; }
      const target = last || out;
      (target.cost ||= []).push({ how, removed: how === 'moueo' && absPP.some(p => ['ex', 'ab', 'e', 'a'].includes(p.p)), clauses: conseq, text: seg.map(t => t.w).join(' ').replace(/^(qua|quo) /, (m) => (prep ? prep + ' ' : '') + m) });
      continue;
    }
    // "quae rupta non iungitur": it does not knit
    const pr = body.findIndex(t => t.an?.some(a => a.pos === 'part' && a.case === 'nom'));
    const cls = splitCoord(body, ['ind', 'subj']);
    for (const p of cls) {
      const c = clause(p, 'fin', { finite: true });
      if (c.v === 'iungo' && c.neg && pr >= 0) { out.nomend = true; continue; }
      // the thing's own role in it: subject (quae ... rigat), means (qua ... videt), place (in qua, per quam), object (quam ... movet)
      c.role = prep ? prep : relCases.includes('nom') && !c.subj ? 'subj' : relCases.includes('acc') && !c.obj.length ? 'obj' : relCases.includes('abl') ? 'means' : relCases.includes('nom') ? 'subj' : 'obj';
      c.text = (prep ? prep + ' ' : '') + seg.map(t => t.w).join(' ');
      if (kind === 'noun') { out.does.push(c); last = c; }
      else out.restrict.push(c);
    }
  }
  return out;
}

export function parseDef(lex, text, kind) {
  if (kind === 'verb') return { clauses: verbDef(lex, text) };
  return nounDef(lex, text, kind);
}

// ------------------------------------------------------------ the words a definition uses (for levels and cycles)
export function wordsOf(ast) {
  const s = new Set();
  const np = (n) => { if (!n) return; s.add(n.head); (n.alt || []).forEach(x => s.add(x)); n.adjs?.forEach(a => s.add(a.l)); n.gens?.forEach(np); };
  const cl = (c) => { if (!c) return; if (c.v) s.add(c.v); [c.subj, c.pred, c.dat, c.manner, ...(c.obj || []), ...(c.abl || []), ...c.pps.map(p => p.np)].forEach(np); (c.advs || []).forEach(a => s.add(a)); };
  if (ast.clauses) ast.clauses.forEach(cl);
  else {
    [ast.genus, ast.base, ast.made, ast.like, ...(ast.alt || []), ...(ast.of || []), ...(ast.quals || []), ...(ast.where || []).map(w => w.np)].filter(Boolean).forEach(x => s.add(x));
    [...(ast.does || []), ...(ast.restrict || [])].forEach(c => { cl(c); (c.cost || []).forEach(k => k.clauses.forEach(cl)); });
    (ast.cost || []).forEach(k => k.clauses.forEach(cl));
    (ast.advs || []).forEach(a => s.add(a));
  }
  return s;
}
export const isGrammar = (lex, l) => {
  if (BASIC_ADV.has(l) || NUM[l] || SLOT[l]) return true;
  const e = lex.entries.get(l);
  if (e) return false;
  return true;   // pronouns, prepositions, conjunctions: forms with no dictionary entry of their own
};

// ------------------------------------------------------------ expanding a clause to basic acts
// slots: O = what is acted on, S = the doer, D = to whom, G = whose. A slot word in a definition is bound to what
// the calling clause put in that place; anything else is a constant noun (anima, ignis, ostium ...).
function slotOf(np, where) {
  if (!np) return null;
  if (np.head === 'aliquis') return np.case === 'gen' ? 'G' : np.case === 'dat' ? 'D' : 'O';
  if (np.head === 'sui' || np.head === 'suus') return 'S';
  if (np.head === 'alius') return 'X';
  return null;
}
const argOf = (np) => {
  if (!np) return null;
  const s = slotOf(np);
  if (s) return { slot: s };
  const a = { l: np.head, adjs: (np.adjs || []).map(x => x.l) };
  if (np.gens?.length) { const g = np.gens[0]; const gs = slotOf(g); a.of = gs ? { slot: gs } : { l: g.head, of: g.gens?.[0] ? (slotOf(g.gens[0]) ? { slot: slotOf(g.gens[0]) } : { l: g.gens[0].head }) : null }; }
  if (np.adjs?.some(x => x.l === 'suus')) a.own = true;
  return a;
};
/** A basic act in a form the engine reads: { v, neg, voice, obj, subj, pps: [{p, a}], advs, into, manner, pred } */
function opOf(c) {
  if (c.v === 'sum' && c.pred?.pos === 'part') c = { ...c, v: c.pred.head, voice: 'pas', obj: c.subj ? [c.subj] : c.obj, subj: null, pred: null };
  // "aliquem vigilem facere": with making or changing, a quality on the "someone" is what it is made
  const qual = ['facio', 'muto'].includes(c.v) && !c.pred && c.obj?.[0] && slotOf(c.obj[0]) ? c.obj[0].adjs?.find(x => x.l !== 'suus' && x.pos !== 'part') : null;
  const op = { v: c.v, neg: !!c.neg, voice: c.voice, obj: argOf(c.obj?.[0]), obj2: argOf(c.obj?.[1]), subj: argOf(c.subj), pred: argOf(c.pred) || (qual ? { l: qual.l, adjs: [] } : null), manner: argOf(c.manner), abl: argOf(c.abl?.[0]), advs: [...(c.advs || [])], pps: c.pps.map(p => ({ p: p.p, a: argOf(p.np) })) };
  if (c.v === 'muto') { const into = op.pps.find(p => p.p === 'in'); if (into) { op.into = into.a; op.pps = op.pps.filter(p => p !== into); } }
  return op;
}
const bindArg = (a, B) => {
  if (!a) return a;
  if (a.slot) return B[a.slot] !== undefined ? B[a.slot] : a;
  return a.of ? { ...a, of: bindArg(a.of, B) } : a;
};
/** Every way a verb's clause comes down to basic acts: [[op, op ...] (one option) ...]. D: compiled dictionary. */
export function expand(D, v, B = {}, depth = 0, seen = new Set()) {
  if (depth > 40 || seen.has(v)) return [];
  if (PRIM_V.includes(v)) return null;          // basic: the caller keeps its own clause
  const e = D.verba[v];
  if (!e) return [];
  const out = [];
  for (const opt of e.ast) {
    let seq = [];
    let ok = true;
    for (const c of opt.clauses) {
      const op = opOf(c);
      // bind the definition's slots to the caller's arguments
      const b = (a) => bindArg(a, B);
      const bound = { ...op, obj: b(op.obj), obj2: b(op.obj2), subj: b(op.subj), pred: b(op.pred), manner: b(op.manner), abl: b(op.abl), into: b(op.into), pps: op.pps.map(p => ({ p: p.p, a: b(p.a) })) };
      if (!bound.obj && bound.voice === 'pas') bound.obj = bound.subj || B.O || null;   // "sicut aqua moveri": what is moved is the subject
      if (PRIM_V.includes(bound.v)) { seq.push(bound); continue; }
      // a defined word: its own slots take this clause's arguments
      const inner = expand(D, bound.v, { O: bound.obj || (bound.voice === 'pas' ? bound.subj : undefined) || B.O, S: bound.voice === 'pas' ? B.S : (bound.subj || B.S), D: bound.dat, G: B.G }, depth + 1, new Set([...seen, v]));
      if (!inner || !inner.length) { ok = false; break; }
      const first = inner[0].map(o => ({ ...o, neg: o.neg !== !!c.neg, advs: [...o.advs, ...bound.advs], pps: [...o.pps, ...bound.pps.filter(p => !o.pps.some(q => q.p === p.p))] }));
      seq.push(...first);
    }
    if (ok) out.push(seq);
  }
  return out;
}

// ------------------------------------------------------------ what the engine does for a basic act
const L = (a) => a && !a.slot ? a.l : null;
const isSelf = (a) => a && a.slot === 'S';
const pp = (op, ...ps) => op.pps.find(p => ps.includes(p.p));
/** The engine's act for one basic act, or null when it is not something done in the world. */
export function actOf(op) {
  const has = (adv) => op.advs.includes(adv);
  switch (op.v) {
    case 'moueo': {
      if (op.neg) return 'stop';
      const from = pp(op, 'ex', 'e', 'ab', 'a', 'de'), to = pp(op, 'in', 'ad'), via = pp(op, 'per');
      const round = pp(op, 'circa', 'circum');
      if (round && isSelf(round.a)) return 'turn';                 // moved round itself: turned
      if (L(op.obj) === 'anima' && from) return 'kill';
      if (from && L(from.a) === 'ostium') return 'open';
      if (to && L(to.a) === 'ostium') return 'close';
      if (L(op.obj) === 'claustrum' && has('retro')) return 'open';
      if (['umor', 'aqua'].includes(L(op.obj)) && to && L(to.a) === 'corpus') return 'drink';     // a fluid moved into the body
      if (L(op.obj) === 'aer' && !from && !to && has('celeriter')) return 'blow';               // air moved fast
      if (op.manner && ['aqua', 'umor'].includes(L(op.manner))) return 'flow';
      if (op.abl && ['crus', 'pes'].includes(L(op.abl))) return has('sursum') ? 'jump' : 'walk';   // moved by means of legs
      if (has('sursum') || (via && L(via.a) === 'aer')) return 'raise';
      if (has('deorsum')) return 'fall';
      if (has('celeriter') && L(op.obj) === 'res' && to) return 'strike';
      if (has('celeriter') && from && isSelf(from.a)) return 'throw';
      if (to && isSelf(to.a)) return 'pull';
      if (from && isSelf(from.a)) return 'push';
      if (to && L(to.a) === 'locutor') return 'pull';
      if (has('celeriter')) return 'move';
      return 'move';
    }
    case 'diuido': return op.neg ? 'repair' : pp(op, 'ab', 'a', 'ex', 'e') && !op.pps.some(p => p.p === 'in') ? 'detach' : 'break';
    case 'iungo': {
      if (op.neg) return 'detach';
      if (pp(op, 'ad', 'cum')) return 'join';
      if (L(op.obj) === 'pars') return op.obj?.of && L(op.obj.of) === 'corpus' ? 'heal' : 'repair';
      return 'join';
    }
    case 'muto': {
      const q = L(op.into) || L(op.pred);
      if (q === 'nihil') { const o = L(op.obj); return o === 'lux' ? 'darken' : o === 'motus' ? 'stop' : 'extinguish'; }
      if (q === 'calidus') return 'heat';
      if (q === 'uigil') return 'wake';                                   // made one who senses
      if (q === 'magnus') return 'grow';                                  // made (more) great
      if (q === 'plenus') return 'fill';                                  // made full (primitive rule: plēnus)
      if (q === 'frigidus') return op.advs.includes('ualde') ? 'freeze' : 'cool';
      if (q === 'glacies') return 'freeze';
      if (q === 'ignis') return 'burn';
      if (q === 'umidus' || q === 'aqua') return 'flow';
      return null;
    }
    case 'facio': {
      const o = L(op.obj) || (op.voice === 'pas' ? L(op.subj) : null);
      if (o === 'uis' && pp(op, 'circa')) return 'ward';
      if (o === 'lux') return 'light';
      if (o === 'ignis') return 'burn';
      if (op.pred) return actOf({ ...op, v: 'muto', into: op.pred });
      return 'create';
    }
    case 'dico': return 'speak';
    case 'sentio': return op.neg ? 'sleep' : 'sense';             // to perceive nothing: sleep
    case 'sum': {
      if (op.pred && op.pred.l && op.predVerb) return null;
      if (op.advs.includes('sursum')) return 'raise';
      if (L(op.subj) === 'anima' && pp(op, 'apud', 'in')) return op.neg ? 'kill' : 'heal';
      return null;
    }
  }
  return null;
}

/** A state ("mortuus", "apertus", "integer") as an act: what making it true comes to. */
export function stateActOf(D, ast) {
  if (ast.base) { const a = actOf({ v: 'muto', into: { l: ast.base }, advs: ast.advs || [], pps: [] }); return a; }
  for (const c of ast.restrict || []) {
    const r = clauseAct(D, c);
    if (r) return r;
  }
  return null;
}
/** The act of one clause of a definition, whether its verb is basic or defined (a participle predicate counts). */
export function clauseAct(D, c) {
  if (c.v === 'sum' && c.pred?.pos === 'part') {
    // "cuius anima ex corpore mota est": the participle is the act
    const v = bare(c.pred.head);
    const sub = { ...c, v, voice: 'pas', obj: c.subj ? [c.subj] : [], subj: null, pred: null };
    return clauseAct(D, sub);
  }
  if (PRIM_V.includes(c.v)) return actOf(opOf(c));
  const ex = expand(D, c.v, { O: argOf(c.obj?.[0] || c.subj) });
  if (!ex || !ex.length) return null;
  const op = ex[0][0];
  return actOf({ ...op, neg: op.neg !== !!c.neg });
}
