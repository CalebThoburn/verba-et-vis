// Latin morphology + a small semantic parser for incantations.
// Pure module: runs in the browser and in Node (tools/build_codex.mjs).
//
// Every lemma's paradigm is generated from its principal parts, so the magic
// understands any grammatical form, not just the ones Pliny happened to use.

export const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/j/g, 'i').replace(/v/g, 'u');

const CASES = ['nom', 'gen', 'dat', 'acc', 'abl', 'voc'];

// ---------- nouns ----------
const ENDINGS = {
  1: { sg: ['a', 'ae', 'ae', 'am', 'a', 'a'], pl: ['ae', 'arum', 'is', 'as', 'is', 'ae'] },
  '2m': { sg: ['us', 'i', 'o', 'um', 'o', 'e'], pl: ['i', 'orum', 'is', 'os', 'is', 'i'] },
  '2n': { sg: ['um', 'i', 'o', 'um', 'o', 'um'], pl: ['a', 'orum', 'is', 'a', 'is', 'a'] },
  '3': { sg: [null, 'is', 'i', 'em', 'e', null], pl: ['es', 'um', 'ibus', 'es', 'ibus', 'es'] },
  '3i': { sg: [null, 'is', 'i', 'em', 'e', null], pl: ['es', 'ium', 'ibus', 'es', 'ibus', 'es'] },
  '3n': { sg: [null, 'is', 'i', null, 'e', null], pl: ['a', 'um', 'ibus', 'a', 'ibus', 'a'] },
  '3ni': { sg: [null, 'is', 'i', null, 'i', null], pl: ['ia', 'ium', 'ibus', 'ia', 'ibus', 'ia'] },
  4: { sg: ['us', 'us', 'ui', 'um', 'u', 'us'], pl: ['us', 'uum', 'ibus', 'us', 'ibus', 'us'] },
  '4n': { sg: ['u', 'us', 'u', 'u', 'u', 'u'], pl: ['ua', 'uum', 'ibus', 'ua', 'ibus', 'ua'] },
  5: { sg: ['es', 'ei', 'ei', 'em', 'e', 'es'], pl: ['es', 'erum', 'ebus', 'es', 'ebus', 'es'] },
};

export function nounForms(e) {
  const out = [];
  const add = (form, c, n) => out.push({ form: norm(form), lemma: e.l, pos: 'noun', case: c, num: n, gen: e.g });
  if (e.d === 'vis') {
    [['uis', 'nom', 'sg'], ['uim', 'acc', 'sg'], ['ui', 'abl', 'sg'], ['uires', 'nom', 'pl'], ['uires', 'acc', 'pl'], ['uirium', 'gen', 'pl'], ['uiribus', 'abl', 'pl']]
      .forEach(([f, c, n]) => add(f, c, n));
    return out;
  }
  let table, stem, nom = e.nom || e.l;
  if (e.d === 1) { table = ENDINGS[1]; stem = e.l.replace(/a$/, ''); }
  else if (e.d === 2) {
    if (e.g === 'n') { table = ENDINGS['2n']; stem = e.st || e.l.replace(/um$/, ''); }
    else if (/us$/.test(e.l)) { table = ENDINGS['2m']; stem = e.l.replace(/us$/, ''); }
    else { table = { sg: [null, ...ENDINGS['2m'].sg.slice(1, 5), null], pl: ENDINGS['2m'].pl }; stem = e.st || e.l; }
  } else if (e.d === 3) {
    stem = e.st || e.gen.replace(/is$/, '');
    table = e.g === 'n' ? ENDINGS[e.i ? '3ni' : '3n'] : ENDINGS[e.i ? '3i' : '3'];
  } else if (e.d === 4) { table = ENDINGS[4]; stem = e.l.replace(/us$/, ''); }
  else if (e.d === '4n') { table = ENDINGS['4n']; stem = e.l.replace(/u$/, ''); }
  else if (e.d === 5) { table = ENDINGS[5]; stem = e.l.replace(/es$/, ''); }
  for (const n of ['sg', 'pl']) {
    if (e.plOnly && n === 'sg') continue;
    table[n].forEach((end, i) => {
      const c = CASES[i];
      if (end === null) add(nom, c, n);           // 3rd-decl nominative (and neuter acc/voc)
      else add(stem + end, c, n);
    });
  }
  if (e.plOnly) add(e.l, 'nom', 'pl');
  return out;
}

// ---------- adjectives (and participles, which decline like them) ----------
function adj12(lemma, stem, mNom, extra) {
  const out = [];
  const push = (form, c, n, g) => out.push({ form: norm(form), lemma, pos: 'adj', case: c, num: n, gen: g, ...extra });
  for (const n of ['sg', 'pl']) {
    ENDINGS['2m'][n].forEach((end, i) => push(i === 0 && n === 'sg' ? mNom : stem + end, CASES[i], n, 'm'));
    ENDINGS[1][n].forEach((end, i) => push(stem + end, CASES[i], n, 'f'));
    ENDINGS['2n'][n].forEach((end, i) => push(stem + end, CASES[i], n, 'n'));
  }
  return out;
}
function adj3(lemma, nomMF, nomN, stem, extra) {
  const out = [];
  const push = (form, c, n, g) => out.push({ form: norm(form), lemma, pos: 'adj', case: c, num: n, gen: g, ...extra });
  for (const g of ['m', 'f', 'n']) {
    const neut = g === 'n';
    const sg = [neut ? nomN : nomMF, stem + 'is', stem + 'i', neut ? nomN : stem + 'em', stem + 'i', neut ? nomN : nomMF];
    const pl = neut ? [stem + 'ia', stem + 'ium', stem + 'ibus', stem + 'ia', stem + 'ibus', stem + 'ia']
                    : [stem + 'es', stem + 'ium', stem + 'ibus', stem + 'es', stem + 'ibus', stem + 'es'];
    sg.forEach((f, i) => push(f, CASES[i], 'sg', g));
    pl.forEach((f, i) => push(f, CASES[i], 'pl', g));
    push(stem + 'e', 'abl', 'sg', g); // participles used as nouns often take -e
  }
  return out;
}
export function adjForms(e) {
  if (e.d === 12) {
    const stem = e.st || e.l.replace(/us$/, '');
    return adj12(e.l, stem, e.l, {});
  }
  return adj3(e.l, e.l, e.n || e.l, e.gen.replace(/is$/, ''), {});
}

// ---------- verbs ----------
const SUM = [
  ['sum', 'ind', 1, 'sg'], ['es', 'ind', 2, 'sg'], ['est', 'ind', 3, 'sg'], ['sumus', 'ind', 1, 'pl'], ['estis', 'ind', 2, 'pl'], ['sunt', 'ind', 3, 'pl'],
  ['sim', 'subj', 1, 'sg'], ['sis', 'subj', 2, 'sg'], ['sit', 'subj', 3, 'sg'], ['simus', 'subj', 1, 'pl'], ['sint', 'subj', 3, 'pl'],
  ['es', 'imp', 2, 'sg'], ['este', 'imp', 2, 'pl'], ['esto', 'imp', 3, 'sg'], ['sunto', 'imp', 3, 'pl'],
  ['erit', 'ind', 3, 'sg', 'fut'], ['erunt', 'ind', 3, 'pl', 'fut'], ['erat', 'ind', 3, 'sg', 'impf'], ['fuit', 'ind', 3, 'sg', 'perf'], ['fuerunt', 'ind', 3, 'pl', 'perf'],
  ['esse', 'inf', 0, null], ['fiat', 'subj', 3, 'sg'], // fiat handled by fio too
];
const FIO = [
  ['fit', 'ind', 3, 'sg'], ['fiunt', 'ind', 3, 'pl'], ['fiat', 'subj', 3, 'sg'], ['fiant', 'subj', 3, 'pl'], ['fi', 'imp', 2, 'sg'], ['fite', 'imp', 2, 'pl'], ['fieri', 'inf', 0, null], ['fiet', 'ind', 3, 'sg', 'fut'], ['factum', 'part', 0, null],
];

export function verbForms(e) {
  const out = [];
  const add = (form, mood, person, num, voice = 'act', tense = 'pres', extra = {}) => {
    if (!form) return;
    out.push({ form: norm(form), lemma: e.l, pos: 'verb', mood, person, num, voice: e.dep ? 'act' : voice, morphVoice: voice, tense, ...extra });
  };
  if (e.c === 'sum') { SUM.slice(0, -1).forEach(([f, m, p, n, t]) => add(f, m, p, n, 'act', t || 'pres')); return out; }
  if (e.c === 'fio') {
    FIO.forEach(([f, m, p, n, t]) => add(f, m, p, n, 'act', t || 'pres'));
    out.push(...adj12(e.l, 'fact', 'factus', { pos: 'part', partType: 'perf', verb: e.l }));
    return out;
  }
  const [p1, inf, perf, sup] = e.pp;
  const c = e.c;
  let s; // present stem with theme vowel where relevant
  if (c === 1) s = inf.replace(/are$/, 'a').replace(/ari$/, 'a');
  else if (c === 2) s = inf.replace(/ere$/, 'e').replace(/eri$/, 'e');
  else if (c === 4) s = inf.replace(/ire$/, 'i').replace(/iri$/, 'i');
  else if (c === 3 || c === '3io') s = inf.replace(/ere$/, '').replace(/i$/, ''); // consonant stem
  const io = c === '3io';
  const b = s.replace(/[aei]$/, ''); // bare root for conj 1
  const act = !e.dep, pas = true;
  // present indicative
  const presAct = {
    1: [b + 'o', s + 's', s + 't', s + 'mus', s + 'tis', s + 'nt'],
    2: [s + 'o', s + 's', s + 't', s + 'mus', s + 'tis', s + 'nt'],
    3: [s + 'o', s + 'is', s + 'it', s + 'imus', s + 'itis', s + 'unt'],
    '3io': [s + 'io', s + 'is', s + 'it', s + 'imus', s + 'itis', s + 'iunt'],
    4: [s + 'o', s + 's', s + 't', s + 'mus', s + 'tis', s + 'unt'],
  }[c];
  const presPas = {
    1: [b + 'or', s + 'ris', s + 'tur', s + 'mur', s + 'mini', s + 'ntur'],
    2: [s + 'or', s + 'ris', s + 'tur', s + 'mur', s + 'mini', s + 'ntur'],
    3: [s + 'or', s + 'eris', s + 'itur', s + 'imur', s + 'imini', s + 'untur'],
    '3io': [s + 'ior', s + 'eris', s + 'itur', s + 'imur', s + 'imini', s + 'iuntur'],
    4: [s + 'or', s + 'ris', s + 'tur', s + 'mur', s + 'mini', s + 'untur'],
  }[c];
  const subjStem = { 1: b + 'e', 2: s + 'a', 3: s + 'a', '3io': s + 'ia', 4: s + 'a' }[c];
  const P = [[1, 'sg'], [2, 'sg'], [3, 'sg'], [1, 'pl'], [2, 'pl'], [3, 'pl']];
  if (act) {
    presAct.forEach((f, i) => add(f, 'ind', ...P[i], 'act'));
    ['m', 's', 't', 'mus', 'tis', 'nt'].forEach((end, i) => add(subjStem + end, 'subj', ...P[i], 'act'));
    const impSg = { 1: s, 2: s, 3: s + 'e', '3io': s + 'e', 4: s }[c];
    const impPl = { 1: s + 'te', 2: s + 'te', 3: s + 'ite', '3io': s + 'ite', 4: s + 'te' }[c];
    add(impSg, 'imp', 2, 'sg', 'act'); add(impPl, 'imp', 2, 'pl', 'act');
    const impFut = { 1: s + 'to', 2: s + 'to', 3: s + 'ito', '3io': s + 'ito', 4: s + 'to' }[c];
    add(impFut, 'imp', 3, 'sg', 'act');
    add(inf, 'inf', 0, null, 'act');
    const fut = (c === 1 || c === 2) ? [s + 'bit', s + 'bunt'] : [s + (io || c === 4 ? 'iet' : 'et').replace(/^i/, ''), s + (io || c === 4 ? 'ient' : 'ent').replace(/^i/, '')];
    if (c === 4) { fut[0] = s + 'et'; fut[1] = s + 'ent'; }
    if (io) { fut[0] = s + 'iet'; fut[1] = s + 'ient'; }
    add(fut[0], 'ind', 3, 'sg', 'act', 'fut'); add(fut[1], 'ind', 3, 'pl', 'act', 'fut');
    if (perf) { const ps = perf.replace(/i$/, ''); add(ps + 'it', 'ind', 3, 'sg', 'act', 'perf'); add(ps + 'erunt', 'ind', 3, 'pl', 'act', 'perf'); add(perf, 'ind', 1, 'sg', 'act', 'perf'); }
    // present participle
    const ppStem = { 1: s + 'nt', 2: s + 'nt', 3: s + 'ent', '3io': s + 'ient', 4: s + 'ent' }[c];
    out.push(...adj3(e.l, ppStem.replace(/nt$/, 'ns'), ppStem.replace(/nt$/, 'ns'), ppStem, { pos: 'part', partType: 'pres', verb: e.l }));
  }
  if (pas && !(e.intr && !e.dep)) {
    presPas.forEach((f, i) => add(f, 'ind', ...P[i], 'pas'));
    ['r', 'ris', 'tur', 'mur', 'mini', 'ntur'].forEach((end, i) => add(subjStem + end, 'subj', ...P[i], 'pas'));
    const pinf = { 1: s + 'ri', 2: s + 'ri', 3: s + 'i', '3io': s + 'i', 4: s + 'ri' }[c];
    add(pinf, 'inf', 0, null, 'pas');
    const impSgP = { 1: s + 're', 2: s + 're', 3: s + 'ere', '3io': s + 'ere', 4: s + 're' }[c];
    add(impSgP, 'imp', 2, 'sg', 'pas'); add(presPas[4], 'imp', 2, 'pl', 'pas');
    const futP = (c === 1 || c === 2) ? [s + 'bitur', s + 'buntur'] : (io || c === 4) ? [s + (io ? 'i' : '') + 'etur', s + (io ? 'i' : '') + 'entur'] : [s + 'etur', s + 'entur'];
    add(futP[0], 'ind', 3, 'sg', 'pas', 'fut'); add(futP[1], 'ind', 3, 'pl', 'pas', 'fut');
    if (e.dep) {
      const ppStem = { 1: s + 'nt', 2: s + 'nt', 3: s + 'ent', '3io': s + 'ient', 4: s + 'ent' }[c];
      out.push(...adj3(e.l, ppStem.replace(/nt$/, 'ns'), ppStem.replace(/nt$/, 'ns'), ppStem, { pos: 'part', partType: 'pres', verb: e.l }));
    }
  }
  if (sup) {
    const st = sup.replace(/um$/, '');
    out.push(...adj12(e.l, st, st + 'us', { pos: 'part', partType: 'perf', verb: e.l }));
  }
  return out;
}

// ---------- the dictionary ----------
export const PREFIXES = [
  ['ex', 'away'], ['e', 'away'], ['ab', 'away'], ['abs', 'away'], ['a', 'away'], ['de', 'down'], ['dis', 'apart'], ['di', 'apart'],
  ['re', 'back'], ['con', 'together'], ['com', 'together'], ['co', 'together'], ['per', 'through'], ['sub', 'up'], ['ad', 'to'], ['ob', 'against'], ['in', 'into'], ['im', 'into'], ['pro', 'forward'],
];

export class Lexicon {
  constructor(src, attested = null) {
    this.src = src;
    this.entries = new Map();     // lemma -> entry (+ kind)
    this.forms = new Map();       // normalized form -> [analysis]
    this.lemmaForms = new Map();  // lemma -> Set of forms
    const keep = (l) => !attested || attested.has(l);
    for (const e of src.nouns) if (keep(e.l)) { this.entries.set(e.l, { ...e, kind: 'noun' }); nounForms(e).forEach(a => this._add(a)); }
    for (const e of src.adjectives) if (keep(e.l)) { this.entries.set(e.l, { ...e, kind: 'adj' }); adjForms(e).forEach(a => this._add(a)); }
    for (const e of src.verbs) if (keep(e.l) || e.c === 'sum' || e.c === 'fio') { this.entries.set(e.l, { ...e, kind: 'verb' }); verbForms(e).forEach(a => this._add(a)); }
    const P = src.particles;
    P.neg.forEach(w => this._add({ form: w, lemma: w, pos: 'neg' }));
    Object.entries(P.prep_acc).forEach(([w, r]) => this._add({ form: w, lemma: w, pos: 'prep', governs: 'acc', role: r }));
    Object.entries(P.prep_abl).forEach(([w, r]) => this._add({ form: norm(w), lemma: w, pos: 'prep', governs: 'abl', role: r }));
    Object.entries(P.adverbs).forEach(([w, r]) => this._add({ form: norm(w), lemma: w, pos: 'adv', role: r }));
    P.conj.forEach(w => this._add({ form: w, lemma: w, pos: 'conj' }));
    Object.entries(P.self).forEach(([w, c]) => this._add({ form: w, lemma: 'ego', pos: 'pron', person: 1, case: c, num: 'sg' }));
    Object.entries(P.you).forEach(([w, c]) => this._add({ form: w, lemma: 'tu', pos: 'pron', person: 2, case: c, num: 'sg' }));
    P.demonstr.forEach(w => this._add({ form: w, lemma: 'is', pos: 'dem' }));
    // the wider vocabulary (every word of Pliny's book 1, from Whitaker's dictionary): it never overrides a
    // hand-made entry, and a form the hand-made lexicon already has keeps only the hand-made readings
    if (src.extra) {
      const shadow = new Set(this.forms.keys());
      const addX = (a) => { if (!shadow.has(a.form)) this._add(a); };
      const gen = { noun: nounForms, adj: adjForms, verb: verbForms };
      for (const [kind, list] of [['noun', src.extra.nouns], ['adj', src.extra.adjectives], ['verb', src.extra.verbs]]) {
        for (const e of list || []) {
          if (this.entries.has(e.l) || !keep(e.l)) continue;
          let forms; try { forms = gen[kind](e); } catch { continue; }
          this.entries.set(e.l, { ...e, kind, wide: true });
          forms.forEach(addX);
        }
      }
      for (const e of src.extra.adverbs || []) { const f = norm(e.l); if (!shadow.has(f) && !this.entries.has(e.l)) { this.entries.set(e.l, { ...e, kind: 'adv', wide: true }); this._add({ form: f, lemma: e.l, pos: 'adv', role: null }); } }
    }
    this.allForms = [...this.forms.keys()];
  }
  _add(a) {
    const k = a.form;
    if (!this.forms.has(k)) { this.forms.set(k, []); this._seen = this._seen || new Map(); this._seen.set(k, new Set()); }
    const key = `${a.lemma}|${a.pos}|${a.case}|${a.num}|${a.gen}|${a.mood}|${a.person}|${a.morphVoice}|${a.tense}|${a.partType}|${a.role}|${a.governs}`;
    const seen = this._seen.get(k);
    if (seen.has(key)) return;
    seen.add(key); this.forms.get(k).push(a);
    const l = a.verb || a.lemma;
    if (!this.lemmaForms.has(l)) this.lemmaForms.set(l, new Set());
    this.lemmaForms.get(l).add(k);
  }
  /** Forms of a lemma (used for corpus search). */
  formsOf(lemma) { return [...(this.lemmaForms.get(lemma) || [])]; }
  /** Analyze one word. Returns {word, analyses, via, heard}. */
  analyze(raw) {
    const w = norm(raw);
    if (this.forms.has(w)) return { word: raw, analyses: this.forms.get(w), via: 'exact', heard: w };
    // enclitic -que
    if (w.endsWith('que') && this.forms.has(w.slice(0, -3))) return { word: raw, analyses: this.forms.get(w.slice(0, -3)), via: 'exact', heard: w.slice(0, -3) };
    // verbal prefix (ex-rapta, de-iace, dis-frange ...). Allows non-classical compounds too.
    for (const [p, meaning] of PREFIXES) {
      if (w.startsWith(p) && w.length - p.length >= 3) {
        const rest = w.slice(p.length);
        const cands = [rest, rest.replace(/^([^aeiou]*)[ei]/, '$1a'), rest.replace(/^e/, 'a'), rest.replace(/^i/, 'a')]; // vowel weakening: e-rep-tus < rap-tus, con-fic- < fac-
        for (const r of cands) {
          const an = (this.forms.get(r) || []).filter(a => a.pos === 'verb' || a.pos === 'part');
          if (an.length) return { word: raw, analyses: an.map(a => ({ ...a, prefix: p, prefixMeaning: meaning })), via: 'prefix', heard: p + '+' + r };
        }
      }
    }
    // mispronounced: nearest form (the magic hears what you nearly said, at a cost)
    if (w.length >= 4) {
      const maxD = w.length >= 7 ? 2 : 1;
      let best = null, bd = 99;
      for (const f of this.allForms) {
        if (Math.abs(f.length - w.length) > maxD) continue;
        const d = lev(w, f, maxD);
        if (d < bd || (d === bd && best && this.forms.get(f).length > this.forms.get(best).length)) { bd = d; best = f; }
      }
      if (best && bd <= maxD) return { word: raw, analyses: this.forms.get(best), via: 'fuzzy', heard: best, distance: bd };
    }
    return { word: raw, analyses: [], via: 'unknown', heard: w };
  }
}

function lev(a, b, cap) {
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let rowMin = i;
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > cap) return 99;
    prev = cur;
  }
  return prev[n];
}

// ---------- sentence parsing ----------
/** Does an adjective/participle analysis agree with a noun analysis? */
function agrees(adj, n) {
  if (n.pos === 'name' || n.pos === 'dem') return true;
  if (n.case !== 'any' && adj.case !== n.case) return false;
  if (adj.num !== n.num) return false;
  if (n.pos === 'pron') return true;            // ego/me take any gender
  return adj.gen === n.gen;
}
const pickAgree = (n) => ({ case: n.case === 'voc' || n.case === 'any' ? 'nom' : n.case, num: n.num === 'pl' ? 'pl' : 'sg', gen: n.gen || 'm' });
/** Suggest the correct form of an analysed word: ` (say "ianuam")`. */
function hint(lex, a, want) {
  if (!a || !lex) return '';
  const lemma = a.verb && a.pos === 'part' ? a.verb : a.lemma;
  for (const [form, list] of lex.forms) {
    for (const b of list) {
      if ((b.verb && b.pos === 'part' ? b.verb : b.lemma) !== lemma || b.pos !== a.pos) continue;
      if (a.pos === 'part' && b.partType !== a.partType) continue;
      if (a.pos === 'verb' && (b.mood !== a.mood || b.morphVoice !== a.morphVoice || b.tense !== a.tense)) continue;
      const w = { case: a.case, num: a.num, gen: a.gen, person: a.person, ...want };
      if (a.pos === 'verb') { if (b.person === w.person && b.num === w.num) return ` (say "${form}")`; continue; }
      if (b.case === w.case && b.num === (w.num || a.num) && (a.pos === 'noun' || a.pos === 'pron' || b.gen === w.gen)) return ` (say "${form}")`;
    }
  }
  return '';
}
const INVERSE = { open: 'close', close: 'open', burn: 'extinguish', extinguish: 'burn', heat: 'cool', cool: 'heat', freeze: 'heat', kill: 'heal', heal: 'kill', repair: 'break', break: 'repair', raise: 'fall', fall: 'raise', light: 'darken', detach: 'repair', stop: 'move', join: 'detach' };

/**
 * Parse an incantation into an intent:
 * { action, patient:{lemma,num,poss,mods,self}, agent, goal, source, adverbs:[], neg, notes:[], words:[], fuzzy }
 */
export function parseSpell(lex, text, knownNames = []) {
  // commas matter: they set off the one you address ("lapis, frange ianuam")
  const raw = text.match(/[^\s,.;:!?"'()]+|,/g) || [];
  // commas trump every other way of grouping words: no phrase, modifier or attachment reaches across one
  const tokens = [], vocMarked = new Set(), grp = [];
  let g = 0;
  raw.forEach((t, k) => {
    if (t === ',') { g++; return; }
    const i = tokens.length;
    grp[i] = g;
    if (norm(raw[k - 1] || '') === 'o') vocMarked.add(i);
    tokens.push(t);
  });
  const notes = [];
  const words = tokens.map(t => {
    const nt = norm(t);
    const name = knownNames.find(n => { const b = norm(n), st = b.replace(/(us|a|um)$/, ''); return [b, b + 'em', b + 'um', b + 'is', b + 'i', b + 'ae', st + 'um', st + 'i', st + 'ae', st + 'am', st + 'o'].includes(nt); });
    if (name) return { word: t, analyses: [{ form: nt, lemma: name, pos: 'name', case: 'any', num: 'sg' }], via: 'exact', heard: nt };
    return lex.analyze(t);
  });
  // the one addressed is a comma group of its own, with no verb in it ("lapis, frange ianuam"; "frange cor, hostis")
  if (g > 0) {
    const verbGroup = new Set();
    words.forEach((w, i) => { if (w.analyses.some(a => a.pos === 'verb' || a.pos === 'part')) verbGroup.add(grp[i]); });
    words.forEach((w, i) => { if (!verbGroup.has(grp[i])) vocMarked.add(i); });
  }
  let fuzzy = 0;
  const errors = [];   // every mistake here calls down lightning on the speaker
  words.forEach((w, i) => {
    if (w.via === 'fuzzy') { fuzzy += w.distance; errors.push({ i, word: w.word, kind: 'misspelled', msg: `"${w.word}" is misspelled. Did you mean "${w.heard}"?` }); }
    if (w.via === 'prefix') notes.push(`"${w.word}" heard as ${w.heard} (prefix ${w.analyses[0].prefix}- = "${w.analyses[0].prefixMeaning}").`);
    if (w.via === 'unknown') errors.push({ i, word: w.word, kind: 'unknown', msg: `"${w.word}" is not a word of power: Pliny never wrote it, or it is not in the lexicon.` });
  });
  const has = (w, pos) => w.analyses.some(a => a.pos === pos);
  const intent = { action: null, verb: null, patient: null, agent: null, goal: null, source: null, adverbs: [], neg: false, notes, words, fuzzy, errors, refuse: null, mood: null, voice: null };

  // particles
  const used = new Set(), advs = [];
  const role = new Set();      // word indices that found a place in the sentence
  words.forEach((w, i) => {
    if (has(w, 'neg')) { intent.neg = !intent.neg; used.add(i); }
    else if (has(w, 'adv') && w.analyses.length === 1) { advs.push(i); used.add(i); }
    else if (has(w, 'conj') && w.analyses.length === 1) used.add(i);
  });

  // finite verb (prefer non-'sum' verbs; imperative/subjunctive/indicative)
  let vIdx = -1, vA = null, copula = null;
  words.forEach((w, i) => {
    if (used.has(i)) return;
    for (const a of w.analyses) {
      if (a.pos !== 'verb' || a.mood === 'inf') continue;
      if (a.lemma === 'sum') { if (!copula) copula = { i, a }; continue; }
      if (!vA || (a.mood !== 'ind' && vA.mood === 'ind')) { vIdx = i; vA = a; }
    }
  });
  if (vA) used.add(vIdx);
  if (copula) used.add(copula.i);
  used.forEach(i => role.add(i));
  const finiteVerbs = words.filter((w, i) => w.analyses.some(a => a.pos === 'verb' && a.lemma !== 'sum' && a.mood !== 'inf')).length;
  if (copula && !vA) {
    // "fiat lux" goes through fio, but the plain "sit lux" means let there be light too.
  }

  // nominal groups
  const nominals = [];
  words.forEach((w, i) => {
    if (used.has(i)) return;
    const nomA = w.analyses.filter(a => ['noun', 'pron', 'name', 'dem'].includes(a.pos));
    const adjA = w.analyses.filter(a => a.pos === 'adj' || a.pos === 'part');
    const prepA = w.analyses.find(a => a.pos === 'prep');
    if (prepA && w.analyses.length === 1) { nominals.push({ i, prep: prepA }); used.add(i); return; }
    if (nomA.length) nominals.push({ i, nounA: nomA, adjA, w });
    else if (adjA.length) nominals.push({ i, adjOnly: adjA, w });
    if (nomA.length || adjA.length) used.add(i);
  });

  // attach prepositions to the following noun
  const nps = [];
  for (let k = 0; k < nominals.length; k++) {
    const n = nominals[k];
    if (n.prep) {
      const nxt = nominals[k + 1];
      role.add(n.i);
      if (nxt && nxt.nounA && grp[nxt.i] !== grp[n.i]) { errors.push({ i: n.i, word: words[n.i].word, kind: 'form', msg: `"${words[n.i].word}" needs a noun after it: a comma cuts it off from "${nxt.w.word}".` }); continue; }
      if (nxt && nxt.nounA) {
        const ok = (x) => x.case === n.prep.governs || x.case === 'any' || x.pos === 'dem' || (x.case === 'abl' && ['in', 'sub', 'super'].includes(n.prep.lemma));
        const a = nxt.nounA.find(ok);
        if (!a) errors.push({ i: nxt.i, word: nxt.w.word, kind: 'form', msg: `"${words[n.i].word}" takes the ${n.prep.governs === 'acc' ? 'accusative' : 'ablative'}, but "${nxt.w.word}" is not ${n.prep.governs === 'acc' ? 'accusative' : 'ablative'}${hint(lex, nxt.nounA[0], { case: n.prep.governs })}.` });
        nps.push({ role: n.prep.role, prep: n.prep.lemma, a: a || nxt.nounA[0], i: nxt.i, w: nxt.w });
        role.add(nxt.i);
        k++;
      } else errors.push({ i: n.i, word: words[n.i].word, kind: 'form', msg: `"${words[n.i].word}" needs a noun after it.` });
      continue;
    }
    if (n.nounA) nps.push({ role: null, cands: n.nounA, i: n.i, w: n.w, adjA: n.adjA });
    else nps.push({ role: null, adjOnly: n.adjOnly, i: n.i, w: n.w });
  }

  // voice/mood semantics
  const vEntry = vA ? lex.entries.get(vA.lemma) : null;
  const passive = vA && vA.morphVoice === 'pas' && !vEntry?.dep;
  const intrans = vEntry?.intr;
  const isImpAct = vA && vA.mood === 'imp' && !passive;
  intent.mood = vA?.mood || (copula ? copula.a.mood : null);
  intent.person = vA?.person || null;
  intent.voice = passive ? 'pas' : 'act';

  // choose case readings
  const free = nps.filter(n => !n.role && n.cands);
  const adjs = nps.filter(n => n.adjOnly);
  const componentWords = new Set(['cardo', 'claustrum', 'lignum', 'ferrum', 'cor', 'cerebrum', 'os', 'sanguis', 'caro', 'cutis', 'nervus', 'pulmo', 'iecur', 'caput', 'pectus', 'venter', 'bracchium', 'crus', 'vestis', 'tunica', 'linum', 'lapis', 'folium', 'frons']);
  // genitive possessors: a genitive belongs to the noun just before it ("membrana cerebri hostis"),
  // or failing that to a part-noun elsewhere ("hostis cor")
  const isPart = (m) => m.cands.some(a => /^part:/.test(lex.entries.get(a.lemma)?.ref || ''));
  const ordered = [...free].sort((x, y) => x.i - y.i);
  ordered.forEach((n, k) => {
    const g = n.cands.find(a => a.case === 'gen' || a.pos === 'name' || (a.pos === 'dem' && /ius$/.test(a.form)));
    if (!g || (n.cands.some(a => a.case === 'acc' || a.case === 'abl') && !n.cands.some(a => a.case === 'gen'))) return;
    const prev = ordered[k - 1];
    let head = prev && prev.i === n.i - 1 && !prev.possN && grp[prev.i] === grp[n.i] ? prev : null;
    if (!head) head = ordered.find(m => m !== n && !m.isGen && !m.possN && isPart(m) && grp[m.i] === grp[n.i]);
    if (!head || (n.cands.some(a => a.case === 'nom') && !isPart(head) && head.i > n.i)) return;
    head.possN = n; n.isGen = true; n.gA = g;
  });
  const cores = free.filter(n => !n.isGen);
  const pick = (n, cases) => n.cands.find(a => cases.includes(a.case) || a.case === 'any');
  // roles are set on the noun-group objects themselves, so adjectives attached to them travel along
  let subj = null, obj = null, means = null;
  const take = (n, a) => { n.a = a; return n; };
  for (const n of cores) {
    const acc = pick(n, ['acc']), nom = pick(n, ['nom', 'voc']), abl = n.cands.find(a => a.case === 'abl');
    const marked = vocMarked.has(n.i);
    if (isImpAct && !intrans && acc && !obj && !marked) { obj = take(n, acc); continue; }
    // in a command, a bare noun that could be ablative is the means ("frange ianuam lapide"),
    // unless commas mark it as the one addressed ("lapis, frange ianuam")
    if (isImpAct && nom && abl && !marked && !means) { means = take(n, abl); continue; }
    if (nom && !subj) { subj = take(n, nom); continue; }
    if (acc && !obj) { obj = take(n, acc); continue; }
    if (abl && !means) { means = take(n, abl); continue; }
    if (!subj) subj = take(n, n.cands[0]);
  }
  // a nominative subject that is really an accusative object of an active transitive verb
  if (vA && !passive && !intrans && subj && !obj && cores.length === 1 && !vocMarked.has(subj.i)) {
    const acc = pick(subj, ['acc']);
    if (acc && (isImpAct || vA.person !== 3)) { obj = take(subj, acc); subj = null; }
  }

  // adjectives: modifiers (totus, meus), descriptions that pick out a thing (ianuam clausam),
  // or the predicate of a copula (ianua clausa est)
  let predicate = null;
  const copular = (!vA && copula) || (vA && (vA.lemma === 'fio' || vA.lemma === 'creo'));
  const hosts = () => [subj, obj, means, ...cores, ...free.filter(n => n.isGen)].filter((x, k, arr) => x && arr.indexOf(x) === k);
  const hostFor = (n) => hosts().find(c => grp[c.i] === grp[n.i] && c.cands.some(na => n.adjOnly.some(aa => agrees(aa, na))));
  for (const n of adjs) {
    const e = lex.entries.get(n.adjOnly[0].lemma);
    const across = hosts().find(c => grp[c.i] !== grp[n.i] && c.cands.some(na => n.adjOnly.some(aa => agrees(aa, na))));
    if (!hostFor(n) && across && !(copular && !predicate && !e?.mod)) { errors.push({ i: n.i, word: n.w.word, kind: 'form', msg: `"${n.w.word}" agrees with "${across.w.word}", but a comma cuts it off from it.` }); continue; }
    if (e?.mod) {
      const host = hostFor(n);
      if (host) { (host.mods ||= []).push(e.mod); role.add(n.i); }
      else errors.push({ i: n.i, word: n.w.word, kind: 'form', msg: `"${n.w.word}" agrees with no noun in the sentence${(subj || obj) ? hint(lex, n.adjOnly[0], pickAgree((subj || obj).a)) : ''}.` });
      continue;
    }
    if (copular && !predicate) { predicate = { a: n.adjOnly[0], all: n.adjOnly, e, prefix: n.adjOnly[0].prefix, i: n.i, w: n.w }; continue; }
    // an attribute: the door that is shut, the man who is burning
    const state = e?.state || lex.entries.get(n.adjOnly[0].verb)?.act;
    const host = hostFor(n);
    if (host && state) { (host.desc ||= []).push(state); role.add(n.i); }
    else if (!copular) errors.push({ i: n.i, word: n.w.word, kind: 'form', msg: `"${n.w.word}" agrees with no noun in the sentence${(subj || obj) ? hint(lex, n.adjOnly[0], pickAgree((subj || obj).a)) : ''}.` });
  }
  if (subj) role.add(subj.i);
  if (obj) role.add(obj.i);
  if (means) role.add(means.i);
  free.filter(n => n.isGen).forEach(n => role.add(n.i));

  const possOf = (m) => m ? { lemma: m.gA.lemma, num: m.gA.num, self: m.gA.lemma === 'ego', name: m.gA.pos === 'name' ? m.gA.lemma : null, pos: m.gA.pos, mods: [...(m.mods || [])], desc: [...(m.desc || [])], poss: possOf(m.possN) } : null;
  const np = (n) => n && ({
    lemma: n.a.lemma, num: n.a.num, pos: n.a.pos, self: n.a.lemma === 'ego', you: n.a.lemma === 'tu', name: n.a.pos === 'name' ? n.a.lemma : null,
    poss: possOf(n.possN),
    mods: [...(n.mods || [])], desc: [...(n.desc || [])],
  });
  // every prepositional phrase and adverb goes with some verb, in its own comma group: the nearest one there.
  // Only those that go with the main verb (or the copula and its predicate) shape what the spell does.
  const verbAt = new Set();
  words.forEach((w, i) => { if (w.analyses.some(a => a.pos === 'verb' || a.pos === 'part')) verbAt.add(i); });
  const main = new Set([vIdx, copula?.i, predicate?.i].filter(i => i !== undefined && i >= 0));
  const attach = (i, label) => {
    const here = [...verbAt].filter(v => grp[v] === grp[i]);
    if (!here.length) {
      const other = [...verbAt].sort((a, b) => Math.abs(a - i) - Math.abs(b - i))[0];
      errors.push({ i, word: words[i].word, kind: 'form', msg: `"${label}" goes with no verb${other !== undefined ? `: a comma cuts it off from "${words[other].word}"` : ''}.` });
      return null;
    }
    here.sort((a, b) => (Math.abs(a - i) - Math.abs(b - i)) || (main.has(b) - main.has(a)));
    if (!main.has(here[0])) notes.push(`"${label}" goes with "${words[here[0]].word}", not with the main verb.`);
    return main.has(here[0]);
  };
  for (const n of nps.filter(x => x.prep)) { if (!attach(n.i, `${words[n.i - 1]?.word || ''} ${n.w.word}`.trim())) n.role = null; }
  for (const i of advs) { const ok = attach(i, words[i].word); if (ok && words[i].analyses[0].role) intent.adverbs.push(words[i].analyses[0].role); }
  const goalNP = nps.find(n => n.role === 'goal');
  const srcNP = nps.find(n => n.role === 'source');
  const ppNP = (x) => ({ lemma: x.a.lemma, self: x.a.lemma === 'ego', name: x.a.pos === 'name' ? x.a.lemma : null, pos: x.a.pos, num: x.a.num, mods: [], desc: [] });
  if (goalNP) intent.goal = ppNP(goalNP);
  if (srcNP) intent.source = ppNP(srcNP);
  intent.means = np(means);

  // decide action
  let action = null, patient = null, agent = null;
  const prefixMod = (verbA) => {
    const p = verbA?.prefix;
    if (!p) return null;
    if (p === 're') { intent.re = true; return null; }      // re-: back to the way it was ("reiungatur": joined again to what it was joined to)
    if (['ex', 'e', 'ab', 'abs', 'a'].includes(p)) return 'detach';
    if (['dis', 'di'].includes(p)) return 'break';
    if (['con', 'com', 'co'].includes(p)) return 'repair';
    if (p === 'de') return 'fall';
    if (p === 'sub') return 'raise';
    return null;
  };
  const actOf = (lemma) => lex.entries.get(lemma)?.act || lex.entries.get(lemma)?.state;

  if (vA && vA.lemma !== 'sum') {
    action = actOf(vA.lemma);
    const pm = prefixMod(vA);
    if (pm && ['break', 'move', 'push', 'pull', 'detach', 'throw', 'raise', 'fall', 'open'].includes(action)) action = pm === 'repair' && action !== 'break' ? action : pm;
    intent.verb = vA.lemma;
    if (vA.lemma === 'fio' || vA.lemma === 'creo') {
      patient = np(subj || obj);
      action = predicate ? (predicate.e?.state || actOf(predicate.a.verb)) : 'create';
    } else if (passive || intrans || (vEntry?.dep && !obj)) {
      patient = np(subj || obj);
      // "ianua a lapide aperiatur": with a passive verb, a/ab + ablative names the doer
      if (passive && srcNP && ['a', 'ab'].includes(srcNP.prep)) { agent = ppNP(srcNP); intent.source = null; }
    } else {
      patient = np(obj || (isImpAct ? null : null));
      agent = np(subj);
      if (!patient && subj && (vA.person === 3)) { patient = np(subj); agent = null; }
      if (!patient && !subj && intent.goal) { /* "iace in hostem": throw something at */ }
    }
    if (action === 'strike' || action === 'throw') {
      // "lapis hostem feriat" -> projectile=agent, target=patient; "iace lapidem in hostem"
      if (action === 'strike') { intent.projectile = agent || null; }
      else { intent.projectile = patient; patient = intent.goal ? { ...intent.goal, mods: [] } : null; }
      if (action === 'strike' && !intent.projectile && patient && intent.goal) { intent.projectile = patient; patient = { ...intent.goal, mods: [] }; }
      action = 'throw';
    }
  } else if (predicate || copula) {
    // state predicate: "ianua clausa non est", "hostis mortuus sit", "fiat lux"/"sit lux"
    patient = np(subj || obj);
    if (predicate) {
      action = predicate.e?.state || actOf(predicate.a.verb);
      const pm = prefixMod(predicate.a);
      if (pm) action = pm;
      intent.verb = predicate.a.lemma;
      if (predicate.a.partType === 'pres' && action === 'burn') action = 'burn';
    } else if (copula.a.mood === 'subj' || copula.a.mood === 'imp') {
      action = 'create';          // "sit lux" = let there be light
      intent.verb = 'sum';
    } else {
      action = null;
      notes.push('"est" alone only says that it exists.');
    }
  } else if (cores.length) {
    patient = np(subj || obj);
    action = null;
    notes.push('There is no verb: the magic does not know what you want done.');
  }

  if (subj?.mods && patient && subj && patient.lemma === subj.a.lemma) patient.mods = subj.mods;
  if (obj?.mods && patient && obj && patient.lemma === obj.a.lemma) patient.mods = obj.mods;

  // ---------------- grammar: wrong forms call down lightning too ----------------
  const usesPredicate = predicate && (!vA || vA.lemma === 'fio' || vA.lemma === 'creo');
  if (usesPredicate) role.add(predicate.i);
  const spelled = new Set(errors.map(e => e.i));
  const formErr = (i, msg) => { if (!spelled.has(i)) { errors.push({ i, word: words[i].word, kind: 'form', msg }); spelled.add(i); } };
  const subjNoms = subj ? subj.cands.filter(a => ['nom', 'voc', 'any'].includes(a.case) || a.pos === 'dem') : [];
  if (subj && !subjNoms.length) {
    if (vA && !passive && !intrans && obj) formErr(subj.i, `"${subj.w.word}" has no place here: is it meant to be genitive${hint(lex, subj.cands[0], { case: 'gen' })}?`);
    else formErr(subj.i, `"${subj.w.word}" is the subject, so it must be nominative${hint(lex, subj.cands[0], { case: 'nom' })}.`);
  }
  if (vA && (passive || intrans || vA.lemma === 'fio') && obj && !subj && !obj.cands.some(a => a.pos === 'dem' || a.case === 'any' || a.case === 'nom')) {
    formErr(obj.i, `With "${words[vIdx].word}" the thing acted on is the subject, so "${obj.w.word}" must be nominative${hint(lex, obj.a, { case: 'nom' })}.`);
  }
  if (vA && isImpAct && !intrans && !obj && !subj && means && vA.lemma !== 'fio' && !['throw', 'strike'].includes(lex.entries.get(vA.lemma)?.act)) {
    formErr(means.i, `"${words[vIdx].word}" has nothing to act on: "${means.w.word}" reads as the means ("by the ${means.a.lemma}")${hint(lex, means.a, { case: 'acc' }) ? '; for the object' + hint(lex, means.a, { case: 'acc' }).replace(' (', ' ').replace(')', '') : ''}.`);
  }
  if (vA && vA.lemma !== 'sum' && vA.lemma !== 'fio' && !passive && !intrans && !obj && subj && isImpAct && subj.cands.every(a => a.case !== 'acc' && a.pos !== 'dem' && a.case !== 'any')) {
    formErr(subj.i, `A command acts on an accusative object, but "${subj.w.word}" is not accusative${hint(lex, subj.cands[0], { case: 'acc' })}.`);
  }
  // subject and verb agree in person and number
  const finiteOf = (i, lemma) => words[i].analyses.filter(a => a.pos === 'verb' && a.lemma === lemma && (a.mood === 'ind' || a.mood === 'subj'));
  const checkVerb = (i, a) => {
    if (!subjNoms.length || a.mood === 'imp' || a.mood === 'inf') return;
    const forms = finiteOf(i, a.lemma);
    const ok = subjNoms.some(n => forms.some(f => (n.pos === 'pron' ? f.person === n.person : f.person === 3) && (n.case === 'any' || f.num === n.num)));
    if (!ok) { const n = subjNoms[0]; formErr(i, `"${words[i].word}" does not agree with its subject "${subj.w.word}"${hint(lex, a, { person: n.pos === 'pron' ? n.person : 3, num: n.case === 'any' ? 'sg' : n.num })}.`); }
  };
  if (vA) checkVerb(vIdx, vA);
  if (copula && !vA) checkVerb(copula.i, copula.a);
  // a predicate adjective or participle agrees with its subject
  if (usesPredicate && subjNoms.length && !predicate.all.some(aa => subjNoms.some(n => agrees(aa, { ...n, case: n.case === 'voc' ? 'nom' : n.case })))) {
    formErr(predicate.i, `"${predicate.w.word}" does not agree with "${subj.w.word}"${hint(lex, predicate.a, pickAgree(subjNoms[0]))}.`);
  }
  if (finiteVerbs > 1) {
    intent.refuse = 'The magic heeds one command at a time: say each clause as its own spell.';
  } else {
    words.forEach((w, i) => { if (!role.has(i) && w.analyses.length) formErr(i, `"${w.word}" has no place in this sentence.`); });
  }
  intent.baseAction = action;
  if (intent.neg && action) {
    const inv = INVERSE[action];
    if (inv) { notes.push(`"non" inverts the act: ${action} → ${inv}.`); action = inv; }
    else { notes.push(`"non ${action}" asks for nothing to happen.`); action = 'nothing'; }
  }
  intent.action = action; intent.patient = patient; intent.agent = agent;
  return intent;
}


// ---------- conditions: "si ..., ..." ----------
// The mood of the si-clause decides what kind of spell it is:
//   subjunctive "si cor moveatur, reiungatur ad venam"  -> a standing ward: whenever the first happens, the second is done
//   indicative  "si cor movetur, reiungitur ad venam"   -> checked once, now: if the first is true, the second is done
const WATCHABLE = ['move', 'detach', 'break', 'kill', 'burn', 'open', 'close', 'throw', 'fall', 'raise'];
export function parseCast(lex, text, knownNames = []) {
  const toks = (text.match(/[^\s,.;:!?"'()]+|,/g) || []);
  const siAt = toks.findIndex(t => norm(t) === 'si');
  if (siAt < 0) return parseSpell(lex, text, knownNames);
  // "si A, B" or "B, si A"
  let condToks, thenToks;
  if (siAt === 0) {
    const c = toks.indexOf(',');
    if (c < 0) return refuseIntent(lex, text, knownNames, 'Mark where the si-clause ends with a comma: "si cor moveatur, reiungatur ad venam".');
    condToks = toks.slice(1, c); thenToks = toks.slice(c + 1);
  } else {
    thenToks = toks.slice(0, siAt).filter((t, i, a) => !(t === ',' && i === a.length - 1)); condToks = toks.slice(siAt + 1);
  }
  const join = (a) => a.join(' ').replace(/ ,/g, ',');
  const A = parseSpell(lex, join(condToks), knownNames), B = parseSpell(lex, join(thenToks), knownNames);
  const intent = {
    conditional: true, cond: A, then: B, words: [...A.words, ...B.words], fuzzy: (A.fuzzy || 0) + (B.fuzzy || 0),
    errors: [...A.errors, ...B.errors], notes: [...A.notes, ...B.notes], refuse: A.refuse || B.refuse || null, action: B.action, patient: null, adverbs: [],
  };
  const siWord = { word: 'si', analyses: [{ lemma: 'si', pos: 'conj' }], via: 'exact', heard: 'si' };
  intent.words.unshift(siWord);
  // the si-clause states a fact or a possibility; it cannot command
  if (A.mood === 'imp') intent.errors.push({ word: A.words.find(w => w.analyses.some(a => a.mood === 'imp'))?.word || '?', kind: 'form', msg: 'A si-clause cannot be a command: use the indicative (checked once) or the subjunctive (a standing ward).' });
  else if (!A.mood && A.baseAction) intent.errors.push({ word: '?', kind: 'form', msg: 'The si-clause needs a finite verb.' });
  if (!A.baseAction && !intent.errors.length) intent.refuse = intent.refuse || 'The si-clause names nothing that can happen.';
  if (A.baseAction && !WATCHABLE.includes(A.baseAction)) intent.refuse = intent.refuse || `The magic cannot watch for "${A.verb}": it can watch for a thing being moved, torn away, broken, killed, burning, opened, shut, struck, falling or lifted.`;
  // a dropped subject in the si-clause is the speaker (moriar) or the one addressed (moriaris)
  if (!A.patient && A.person === 1) A.patient = { lemma: 'ego', self: true, num: 'sg', pos: 'pron', mods: [], desc: [] };
  if (!A.patient && A.person === 2) A.patient = { lemma: 'tu', you: true, num: 'sg', pos: 'pron', mods: [], desc: [] };
  if (!A.patient && B.patient && A.baseAction) A.patient = B.patient;      // "sanetur cor, si frangatur"
  // a dropped subject in the main clause is the thing the si-clause is about
  if (!B.patient && B.action && B.person === 1) B.patient = { lemma: 'ego', self: true, num: 'sg', pos: 'pron', mods: [], desc: [] };        // "saner": me
  else if (!B.patient && B.action && B.person === 2) B.patient = { lemma: 'tu', you: true, num: 'sg', pos: 'pron', mods: [], desc: [] };
  else if (!B.patient && B.action) { B.patient = A.patient; B.inherited = true; }
  intent.standing = A.mood === 'subj';
  intent.condNeg = !!A.neg;
  intent.mood = A.mood;
  return intent;
}
function refuseIntent(lex, text, knownNames, why) { const it = parseSpell(lex, text.replace(/\bsi\b/i, ''), knownNames); it.refuse = why; return it; }
