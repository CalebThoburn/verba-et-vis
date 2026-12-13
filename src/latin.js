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
  if (e.d === 'fixed') { (e.forms || [e.l]).forEach(f => out.push({ form: norm(f), lemma: e.l, pos: 'noun', case: 'any', num: e.num || 'sg', gen: e.g })); return out; }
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
  if (e.d === 'fixed') return (e.forms || [e.l]).map(f => ({ form: norm(f), lemma: e.l, pos: 'adj', case: 'any', num: e.num || 'pl', gen: 'any' }));
  const stem = e.d === 12 ? (e.st || e.l.replace(/us$/, '')) : e.gen.replace(/is$/, '');
  const out = e.d === 12 ? adj12(e.l, stem, e.l, {}) : adj3(e.l, e.l, e.n || e.l, stem, {});
  if (e.mod || e.noDegree) return out;
  // degrees (longior, longissimus; acerrimus, facillimus) and the adverb (longe, fortiter)
  const comp = (g, f, c, n) => out.push({ form: norm(f), lemma: e.l, pos: 'adj', case: c, num: n, gen: g, degree: 'comp' });
  for (const g of ['m', 'f', 'n']) {
    const nom = g === 'n' ? stem + 'ius' : stem + 'ior';
    [nom, stem + 'ioris', stem + 'iori', g === 'n' ? nom : stem + 'iorem', stem + 'iore', nom].forEach((f, i) => comp(g, f, CASES[i], 'sg'));
    (g === 'n' ? ['iora', 'iorum', 'ioribus', 'iora', 'ioribus', 'iora'] : ['iores', 'iorum', 'ioribus', 'iores', 'ioribus', 'iores']).forEach((x, i) => comp(g, stem + x, CASES[i], 'pl'));
  }
  const sup = /er$/.test(e.l) ? e.l + 'rim' : /(fac|simil|difficil|dissimil|gracil|humil)is$/.test(e.l) ? stem + 'lim' : stem + 'issim';
  out.push(...adj12(e.l, sup, sup + 'us', { pos: 'adj', degree: 'sup' }));
  out.push({ form: norm(e.d === 12 ? stem + 'e' : (/nt$/.test(stem) ? stem + 'er' : stem + 'iter')), lemma: e.l, pos: 'adv', role: null }, { form: norm(stem + 'ius'), lemma: e.l, pos: 'adv', role: null, degree: 'comp' }, { form: norm(sup + 'e'), lemma: e.l, pos: 'adv', role: null, degree: 'sup' });
  return out;
}

// ---------- verbs ----------
const SUM = [
  ['sum', 'ind', 1, 'sg'], ['es', 'ind', 2, 'sg'], ['est', 'ind', 3, 'sg'], ['sumus', 'ind', 1, 'pl'], ['estis', 'ind', 2, 'pl'], ['sunt', 'ind', 3, 'pl'],
  ['sim', 'subj', 1, 'sg'], ['sis', 'subj', 2, 'sg'], ['sit', 'subj', 3, 'sg'], ['simus', 'subj', 1, 'pl'], ['sint', 'subj', 3, 'pl'],
  ['es', 'imp', 2, 'sg'], ['este', 'imp', 2, 'pl'], ['esto', 'imp', 3, 'sg'], ['sunto', 'imp', 3, 'pl'],
  ['erit', 'ind', 3, 'sg', 'fut'], ['erunt', 'ind', 3, 'pl', 'fut'], ['erat', 'ind', 3, 'sg', 'impf'], ['fuit', 'ind', 3, 'sg', 'perf'], ['fuerunt', 'ind', 3, 'pl', 'perf'],
  ['esse', 'inf', 0, null], ['fiat', 'subj', 3, 'sg'], // fiat handled by fio too
];
['eram', 'eras', 'erat', 'eramus', 'eratis', 'erant'].forEach((f, i) => SUM.splice(-1, 0, [f, 'ind', i % 3 + 1, i < 3 ? 'sg' : 'pl', 'impf']));
['ero', 'eris', 'erit', 'erimus', 'eritis', 'erunt'].forEach((f, i) => SUM.splice(-1, 0, [f, 'ind', i % 3 + 1, i < 3 ? 'sg' : 'pl', 'fut']));
['essem', 'esses', 'esset', 'essemus', 'essetis', 'essent', 'forem', 'fores', 'foret', 'foremus', 'foretis', 'forent'].forEach((f, i) => SUM.splice(-1, 0, [f, 'subj', i % 3 + 1, i % 6 < 3 ? 'sg' : 'pl', 'impf']));
SUM.splice(-1, 0, ['sitis', 'subj', 2, 'pl'], ['sis', 'subj', 2, 'sg'], ['fore', 'inf', 0, null, 'fut'], ['futurus', 'part', 0, 'sg', 'fut']);
SUM.splice(-1, 0, ['fuere', 'ind', 3, 'pl', 'perf']);
for (const [ends, mood, t] of [[['i', 'isti', 'it', 'imus', 'istis', 'erunt'], 'ind', 'perf'], [['eram', 'eras', 'erat', 'eramus', 'eratis', 'erant'], 'ind', 'plup'], [['ero', 'eris', 'erit', 'erimus', 'eritis', 'erint'], 'ind', 'futp'], [['erim', 'eris', 'erit', 'erimus', 'eritis', 'erint'], 'subj', 'perf'], [['issem', 'isses', 'isset', 'issemus', 'issetis', 'issent'], 'subj', 'plup']])
  ends.forEach((x, i) => SUM.splice(-1, 0, ['fu' + x, mood, i % 3 + 1, i < 3 ? 'sg' : 'pl', t]));
SUM.splice(-1, 0, ['fuisse', 'inf', 0, null, 'perf']);
const FIO = [
  ['fio', 'ind', 1, 'sg'], ['fis', 'ind', 2, 'sg'], ['fimus', 'ind', 1, 'pl'], ['fitis', 'ind', 2, 'pl'],
  ['fiebam', 'ind', 1, 'sg', 'impf'], ['fiebat', 'ind', 3, 'sg', 'impf'], ['fiebant', 'ind', 3, 'pl', 'impf'], ['fiam', 'subj', 1, 'sg'], ['fiamus', 'subj', 1, 'pl'],
  ['fierem', 'subj', 1, 'sg', 'impf'], ['fieret', 'subj', 3, 'sg', 'impf'], ['fierent', 'subj', 3, 'pl', 'impf'], ['fient', 'ind', 3, 'pl', 'fut'],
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
  if (IRREGULAR[e.c]) return IRREGULAR[e.c](e, add, out);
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
    // the short imperatives: fac, dic, duc (and their compounds: effice keeps the long form)
    const short = { facio: 'fac', dico: 'dic', duco: 'duc' }[bareLemma(e.l)];
    if (short) add(short, 'imp', 2, 'sg', 'act');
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
  const infA = { 1: s + 're', 2: s + 're', 3: s + 'ere', '3io': s + 'ere', 4: s + 're' }[c];
  moreTenses(e, add, out, {
    act, pas: pas && !(e.intr && !e.dep),
    impf: { 1: s + 'ba', 2: s + 'ba', 3: s + 'eba', '3io': s + 'ieba', 4: s + 'eba' }[c],
    fut: (c === 1 || c === 2) ? ['bi', s] : ['e', { 3: s, '3io': s + 'i', 4: s }[c]],
    subjImpf: infA, perf: perf && perf.replace(/i$/, ''), sup: sup && sup.replace(/um$/, ''),
    gerund: { 1: s + 'nd', 2: s + 'nd', 3: s + 'end', '3io': s + 'iend', 4: s + 'end' }[c],
  });
  return out;
}

// the rest of a verb's paradigm: imperfect, future, imperfect subjunctive, the whole perfect system,
// gerund and gerundive, future participle (Pliny writes all of them; a spell may too)
const A6 = ['m', 's', 't', 'mus', 'tis', 'nt'], PS6 = ['r', 'ris', 'tur', 'mur', 'mini', 'ntur'];
function bareLemma(l) { return norm(String(l)).replace(/[²³⁴⁵⁶⁷⁸⁹]/g, ''); }
function moreTenses(e, add, out, o) {
  const six = (stem, ends, mood, voice, tense) => ends.forEach((x, i) => add(stem + x, mood, ...P6[i], voice, tense));
  if (o.impf) { if (o.act) six(o.impf, A6, 'ind', 'act', 'impf'); if (o.pas) six(o.impf, PS6, 'ind', 'pas', 'impf'); }
  if (o.fut) {
    const [kind, st] = o.fut;
    if (kind === 'bi') {
      if (o.act) ['bo', 'bis', 'bit', 'bimus', 'bitis', 'bunt'].forEach((x, i) => add(st + x, 'ind', ...P6[i], 'act', 'fut'));
      if (o.pas) ['bor', 'beris', 'bitur', 'bimur', 'bimini', 'buntur'].forEach((x, i) => add(st + x, 'ind', ...P6[i], 'pas', 'fut'));
    } else {
      if (o.act) ['am', 'es', 'et', 'emus', 'etis', 'ent'].forEach((x, i) => add(st + x, 'ind', ...P6[i], 'act', 'fut'));
      if (o.pas) ['ar', 'eris', 'etur', 'emur', 'emini', 'entur'].forEach((x, i) => add(st + x, 'ind', ...P6[i], 'pas', 'fut'));
    }
  }
  if (o.subjImpf) { if (o.act) six(o.subjImpf, A6, 'subj', 'act', 'impf'); if (o.pas) six(o.subjImpf, PS6, 'subj', 'pas', 'impf'); }
  if (o.perf && o.act !== false) perfectSystem(add, o.perf);
  if (o.sup) out.push(...adj12(e.l, o.sup + 'ur', o.sup + 'urus', { pos: 'part', partType: 'fut', verb: e.l }));
  if (o.gerund) out.push(...adj12(e.l, o.gerund, o.gerund + 'us', { pos: 'part', partType: 'gerundive', verb: e.l }));
}
function perfectSystem(add, ps) {
  const T = (ends, mood, tense) => ends.forEach((x, i) => add(ps + x, mood, ...P6[i], 'act', tense));
  T(['i', 'isti', 'it', 'imus', 'istis', 'erunt'], 'ind', 'perf'); add(ps + 'ere', 'ind', 3, 'pl', 'act', 'perf');
  T(['eram', 'eras', 'erat', 'eramus', 'eratis', 'erant'], 'ind', 'plup');
  T(['ero', 'eris', 'erit', 'erimus', 'eritis', 'erint'], 'ind', 'futp');
  T(['erim', 'eris', 'erit', 'erimus', 'eritis', 'erint'], 'subj', 'perf');
  T(['issem', 'isses', 'isset', 'issemus', 'issetis', 'issent'], 'subj', 'plup');
  add(ps + 'isse', 'inf', 0, null, 'act', 'perf');
  // syncopated perfects: amasti, amarunt, nosse; desiit, petiit
  if (/[aeo][uv]$/.test(ps)) { const q = ps.slice(0, -1); [['sti', 'ind', 2, 'sg', 'perf'], ['stis', 'ind', 2, 'pl', 'perf'], ['runt', 'ind', 3, 'pl', 'perf'], ['ram', 'ind', 1, 'sg', 'plup'], ['rat', 'ind', 3, 'sg', 'plup'], ['rant', 'ind', 3, 'pl', 'plup'], ['rit', 'subj', 3, 'sg', 'perf'], ['rint', 'subj', 3, 'pl', 'perf'], ['ssem', 'subj', 1, 'sg', 'plup'], ['sset', 'subj', 3, 'sg', 'plup'], ['ssent', 'subj', 3, 'pl', 'plup'], ['sse', 'inf', 0, null, 'perf']].forEach(([x, m, p, n, t]) => add(q + x, m, p, n, 'act', t)); }
  if (/i[uv]$/.test(ps)) { const q = ps.slice(0, -1); [['i', 'ind', 1, 'sg', 'perf'], ['it', 'ind', 3, 'sg', 'perf'], ['isti', 'ind', 2, 'sg', 'perf'], ['erunt', 'ind', 3, 'pl', 'perf'], ['erat', 'ind', 3, 'sg', 'plup'], ['isse', 'inf', 0, null, 'perf'], ['sse', 'inf', 0, null, 'perf'], ['sset', 'subj', 3, 'sg', 'plup']].forEach(([x, m, p, n, t]) => add(q + x, m, p, n, 'act', t)); }
}

// ---------- irregular verbs (eo, fero, the compounds of sum, volo/nolo/malo) ----------
// Each takes Whitaker's stems: e.st = [present, infinitive, perfect, supine].
const P6 = [[1, 'sg'], [2, 'sg'], [3, 'sg'], [1, 'pl'], [2, 'pl'], [3, 'pl']];
const many = (add, forms, mood, voice, tense = 'pres') => forms.forEach((f, i) => f && add(f, mood, ...P6[i], voice, tense));
function perfAndSupine(e, add, out, perf, sup) {
  if (perf) perfectSystem(add, perf);
  if (sup) { out.push(...adj12(e.l, sup, sup + 'us', { pos: 'part', partType: 'perf', verb: e.l })); out.push(...adj12(e.l, sup + 'ur', sup + 'urus', { pos: 'part', partType: 'fut', verb: e.l })); }
}
const IRREGULAR = {
  // eo and its compounds: ab-eo, ex-eo, trans-eo ...
  eo(e, add, out) {
    const [s1, , s3, s4] = e.st, P = s1.replace(/e$/, '');
    many(add, [P + 'eo', P + 'is', P + 'it', P + 'imus', P + 'itis', P + 'eunt'], 'ind', 'act');
    many(add, [P + 'eam', P + 'eas', P + 'eat', P + 'eamus', P + 'eatis', P + 'eant'], 'subj', 'act');
    add(P + 'i', 'imp', 2, 'sg'); add(P + 'ite', 'imp', 2, 'pl'); add(P + 'ito', 'imp', 3, 'sg'); add(P + 'ire', 'inf', 0, null);
    add(P + 'ibit', 'ind', 3, 'sg', 'act', 'fut'); add(P + 'ibunt', 'ind', 3, 'pl', 'act', 'fut');
    add(P + 'iit', 'ind', 3, 'sg', 'act', 'perf'); add(P + 'ierunt', 'ind', 3, 'pl', 'act', 'perf');
    if (!e.intr) { many(add, [P + 'eor', P + 'iris', P + 'itur', P + 'imur', P + 'imini', P + 'euntur'], 'ind', 'pas'); add(P + 'eatur', 'subj', 3, 'sg', 'pas'); add(P + 'eantur', 'subj', 3, 'pl', 'pas'); add(P + 'iri', 'inf', 0, null, 'pas'); }
    out.push(...adj3(e.l, P + 'iens', P + 'iens', P + 'eunt', { pos: 'part', partType: 'pres', verb: e.l }));
    moreTenses(e, add, out, { act: true, pas: !e.intr, impf: P + 'iba', fut: ['bi', P + 'i'], subjImpf: P + 'ire', gerund: P + 'eund' });
    perfectSystem(add, P + 'i'); add(P + 'isse', 'inf', 0, null, 'act', 'perf');   // contracted: abii, abiit, abisse
    perfAndSupine(e, add, out, s3, s4);
    return out;
  },
  // fero and its compounds: af-fero, au-fero, trans-fero ...
  fero(e, add, out) {
    const [X, , s3, s4] = e.st;
    many(add, [X + 'o', X + 's', X + 't', X + 'imus', X + 'tis', X + 'unt'], 'ind', 'act');
    many(add, [X + 'am', X + 'as', X + 'at', X + 'amus', X + 'atis', X + 'ant'], 'subj', 'act');
    add(X, 'imp', 2, 'sg'); add(X + 'te', 'imp', 2, 'pl'); add(X + 'to', 'imp', 3, 'sg'); add(X + 're', 'inf', 0, null);
    add(X + 'et', 'ind', 3, 'sg', 'act', 'fut'); add(X + 'ent', 'ind', 3, 'pl', 'act', 'fut');
    many(add, [X + 'or', X + 'ris', X + 'tur', X + 'imur', X + 'imini', X + 'untur'], 'ind', 'pas');
    many(add, [X + 'ar', X + 'aris', X + 'atur', X + 'amur', X + 'amini', X + 'antur'], 'subj', 'pas');
    add(X + 'ri', 'inf', 0, null, 'pas'); add(X + 'etur', 'ind', 3, 'sg', 'pas', 'fut'); add(X + 'entur', 'ind', 3, 'pl', 'pas', 'fut');
    out.push(...adj3(e.l, X + 'ens', X + 'ens', X + 'ent', { pos: 'part', partType: 'pres', verb: e.l }));
    moreTenses(e, add, out, { act: true, pas: true, impf: X + 'eba', fut: ['e', X], subjImpf: X + 're', gerund: X + 'end' });
    perfAndSupine(e, add, out, s3, s4);
    return out;
  },
  // compounds of sum: ab-sum, ad-sum, pro-sum, possum ...
  sumc(e, add, out) {
    const [S, V, s3] = e.st, pot = S === 'poss';
    many(add, [S + 'um', V + 'es', V + 'est', S + 'umus', V + 'estis', S + 'unt'], 'ind', 'act');
    many(add, [S + 'im', S + 'is', S + 'it', S + 'imus', S + 'itis', S + 'int'], 'subj', 'act');
    add(pot ? 'posse' : V + 'esse', 'inf', 0, null);
    add(V + 'erit', 'ind', 3, 'sg', 'act', 'fut'); add(V + 'erunt', 'ind', 3, 'pl', 'act', 'fut');
    add(V + 'erat', 'ind', 3, 'sg', 'act', 'impf'); add(V + 'erant', 'ind', 3, 'pl', 'act', 'impf');
    if (!pot) { add(V + 'es', 'imp', 2, 'sg'); add(V + 'este', 'imp', 2, 'pl'); }
    ['eram', 'eras', 'erat', 'eramus', 'eratis', 'erant'].forEach((x, i) => add(V + x, 'ind', ...P6[i], 'act', 'impf'));
    ['ero', 'eris', 'erit', 'erimus', 'eritis', 'erunt'].forEach((x, i) => add(V + x, 'ind', ...P6[i], 'act', 'fut'));
    A6.forEach((x, i) => add((pot ? 'posse' : V + 'esse') + x, 'subj', ...P6[i], 'act', 'impf'));
    const pp = pot ? 'pot' : S;
    if (pot || /s$/.test(S)) out.push(...adj3(e.l, pp + 'ens', pp + 'ens', pp + 'ent', { pos: 'part', partType: 'pres', verb: e.l }));
    perfAndSupine(e, add, out, s3, null);
    return out;
  },
  volo(e, add, out) { return wish(e, add, out, ['volo', 'vis', 'vult', 'volumus', 'vultis', 'volunt'], 'vel', 'velle', 'volu', 'volent'); },
  nolo(e, add, out) { wish(e, add, out, ['nolo', 'non vis', 'non vult', 'nolumus', 'non vultis', 'nolunt'], 'nol', 'nolle', 'nolu', 'nolent'); add('noli', 'imp', 2, 'sg'); add('nolite', 'imp', 2, 'pl'); return out; },
  malo(e, add, out) { return wish(e, add, out, ['malo', 'mavis', 'mavult', 'malumus', 'mavultis', 'malunt'], 'mal', 'malle', 'malu', null); },
};
function wish(e, add, out, pres, subj, inf, perf, part) {
  many(add, pres.map(f => f.includes(' ') ? null : f), 'ind', 'act');
  many(add, ['im', 'is', 'it', 'imus', 'itis', 'int'].map(x => subj + x), 'subj', 'act');
  add(inf, 'inf', 0, null);
  const r = pres[0].slice(0, -1);
  moreTenses(e, add, out, { act: true, impf: r + 'eba', fut: ['e', r], subjImpf: inf });
  add(pres[0].slice(0, -1) + 'et', 'ind', 3, 'sg', 'act', 'fut'); add(pres[0].slice(0, -1) + 'ent', 'ind', 3, 'pl', 'act', 'fut');
  perfAndSupine(e, add, out, perf, null);
  if (part) out.push(...adj3(e.l, part.replace(/nt$/, 'ns'), part.replace(/nt$/, 'ns'), part, { pos: 'part', partType: 'pres', verb: e.l }));
  return out;
}

// ---------- pronouns (Whitaker keeps their paradigms apart from his dictionary; these are the classical ones) ----------
const CASE6 = ['nom', 'gen', 'dat', 'acc', 'abl'];
const PRON = {
  // lemma: [person, { m: [sg nom gen dat acc abl, pl ...], f: [...], n: [...] }]
  is: { m: 'is eius ei eum eo ii eorum eis eos eis', f: 'ea eius ei eam ea eae earum eis eas eis', n: 'id eius ei id eo ea eorum eis ea eis' },
  hic: { m: 'hic huius huic hunc hoc hi horum his hos his', f: 'haec huius huic hanc hac hae harum his has his', n: 'hoc huius huic hoc hoc haec horum his haec his' },
  ille: { m: 'ille illius illi illum illo illi illorum illis illos illis', f: 'illa illius illi illam illa illae illarum illis illas illis', n: 'illud illius illi illud illo illa illorum illis illa illis' },
  iste: { m: 'iste istius isti istum isto isti istorum istis istos istis', f: 'ista istius isti istam ista istae istarum istis istas istis', n: 'istud istius isti istud isto ista istorum istis ista istis' },
  ipse: { m: 'ipse ipsius ipsi ipsum ipso ipsi ipsorum ipsis ipsos ipsis', f: 'ipsa ipsius ipsi ipsam ipsa ipsae ipsarum ipsis ipsas ipsis', n: 'ipsum ipsius ipsi ipsum ipso ipsa ipsorum ipsis ipsa ipsis' },
  idem: { m: 'idem eiusdem eidem eundem eodem iidem eorundem eisdem eosdem eisdem', f: 'eadem eiusdem eidem eandem eadem eaedem earundem eisdem easdem eisdem', n: 'idem eiusdem eidem idem eodem eadem eorundem eisdem eadem eisdem' },
  qui: { m: 'qui cuius cui quem quo qui quorum quibus quos quibus', f: 'quae cuius cui quam qua quae quarum quibus quas quibus', n: 'quod cuius cui quod quo quae quorum quibus quae quibus' },
  quis: { m: 'quis cuius cui quem quo qui quorum quibus quos quibus', f: 'quis cuius cui quam qua quae quarum quibus quas quibus', n: 'quid cuius cui quid quo quae quorum quibus quae quibus' },
  aliquis: { m: 'aliquis alicuius alicui aliquem aliquo aliqui aliquorum aliquibus aliquos aliquibus', f: 'aliqua alicuius alicui aliquam aliqua aliquae aliquarum aliquibus aliquas aliquibus', n: 'aliquid alicuius alicui aliquid aliquo aliqua aliquorum aliquibus aliqua aliquibus' },
  quisque: { m: 'quisque cuiusque cuique quemque quoque quique quorumque quibusque quosque quibusque', f: 'quaeque cuiusque cuique quamque quaque quaeque quarumque quibusque quasque quibusque', n: 'quidque cuiusque cuique quidque quoque quaeque quorumque quibusque quaeque quibusque' },
  quidam: { m: 'quidam cuiusdam cuidam quendam quodam quidam quorundam quibusdam quosdam quibusdam', f: 'quaedam cuiusdam cuidam quandam quadam quaedam quarundam quibusdam quasdam quibusdam', n: 'quoddam cuiusdam cuidam quoddam quodam quaedam quorundam quibusdam quaedam quibusdam' },
  alius: { m: 'alius alterius alii alium alio alii aliorum aliis alios aliis', f: 'alia alterius alii aliam alia aliae aliarum aliis alias aliis', n: 'aliud alterius alii aliud alio alia aliorum aliis alia aliis' },
  quicumque: { m: 'quicumque cuiuscumque cuicumque quemcumque quocumque quicumque quorumcumque quibuscumque quoscumque quibuscumque', f: 'quaecumque cuiuscumque cuicumque quamcumque quacumque quaecumque quarumcumque quibuscumque quascumque quibuscumque', n: 'quodcumque cuiuscumque cuicumque quodcumque quocumque quaecumque quorumcumque quibuscumque quaecumque quibuscumque' },
  quisquam: { m: 'quisquam cuiusquam cuiquam quemquam quoquam - - - - -', f: 'quisquam cuiusquam cuiquam quemquam quoquam - - - - -', n: 'quicquam cuiusquam cuiquam quicquam quoquam - - - - -' },
  quisquis: { m: 'quisquis - - quemquem quoquo - - - - -', f: 'quisquis - - quemquem quoquo - - - - -', n: 'quicquid - - quicquid quoquo - - - - -' },
  quidquid: { n: 'quidquid - - quidquid - - - - - -', m: '- - - - - - - - - -', f: '- - - - - - - - - -' },
  quidquam: { n: 'quidquam - - quidquam - - - - - -', m: '- - - - - - - - - -', f: '- - - - - - - - - -' },
  ii: { m: '- - - - - ii iis iis iis iis', f: '- - - - - - iis iis - iis', n: '- - - - - - - iis - iis' },
  plerique: { m: '- - - - - plerique plerorumque plerisque plerosque plerisque', f: '- - - - - pleraeque plerarumque plerisque plerasque plerisque', n: '- - - - - pleraque plerorumque plerisque pleraque plerisque' },
  nos: { c: 'nos nostrum nobis nos nobis', person: 1, plOnly: true },
  vos: { c: 'vos vestrum vobis vos vobis', person: 2, plOnly: true },
  sui: { c: '- sui sibi se se', person: 3 },
};
export function pronounForms() {
  const out = [];
  for (const [l, t] of Object.entries(PRON)) {
    const push = (f, c, num, gen) => { if (f && f !== '-') out.push({ form: norm(f), lemma: l, pos: 'pron', person: t.person || 3, case: c, num, gen, wide: true }); };
    if (t.c) { t.c.split(' ').forEach((f, i) => push(f, CASE6[i], t.plOnly ? 'pl' : 'sg', null)); continue; }
    for (const g of ['m', 'f', 'n']) t[g].split(' ').forEach((f, i) => push(f, CASE6[i % 5], i < 5 ? 'sg' : 'pl', g));
  }
  return out;
}

// ---------- the dictionary ----------
export const PREFIXES = [
  ['ex', 'away'], ['e', 'away'], ['ab', 'away'], ['abs', 'away'], ['a', 'away'], ['de', 'down'], ['dis', 'apart'], ['di', 'apart'],
  ['re', 'back'], ['con', 'together'], ['com', 'together'], ['co', 'together'], ['per', 'through'], ['sub', 'up'], ['ad', 'to'], ['ob', 'against'], ['in', 'into'], ['im', 'into'], ['pro', 'forward'],
];

// Where every form of a dictionary lemma begins: the stems its paradigm is built on. A typed word is looked up
// by its beginnings, and only the lemmas whose stem it starts with have their paradigm generated (then cached).
function stemKeys(kind, e) {
  const k = [], add = (x) => { if (x) k.push(norm(String(x))); };
  if (kind === 'noun') {
    if (e.d === 'fixed') { (e.forms || [e.l]).forEach(add); return k; }
    if (e.d === 'vis') return ['ui'];
    add(e.nom || e.l); add(e.l); add(e.st);
    if (e.d === 1) add(e.l.replace(/a$/, ''));
    else if (e.d === 2) add(e.g === 'n' ? e.l.replace(/um$/, '') : e.l.replace(/us$/, ''));
    else if (e.d === 3) add(e.gen.replace(/is$/, ''));
    else if (e.d === 4) add(e.l.replace(/us$/, ''));
    else if (e.d === '4n') add(e.l.replace(/u$/, ''));
    else if (e.d === 5) add(e.l.replace(/es$/, ''));
    return k;
  }
  if (kind === 'adj') {
    if (e.d === 'fixed') { (e.forms || [e.l]).forEach(add); return k; }
    add(e.l); add(e.n); add(e.d === 12 ? (e.st || e.l.replace(/us$/, '')) : e.gen.replace(/is$/, ''));
    return k;
  }
  if (['volo', 'nolo', 'malo'].includes(e.c)) return ['uo', 'ui', 'uu', 'ue', 'no', 'ma'];
  const perf = (ps) => { if (ps) { add(ps); add(ps.slice(0, -1)); add(ps.slice(0, -2)); } };
  if (e.c === 'eo') { const [s1, , s3, s4] = e.st, P = s1.replace(/e$/, ''); add(P); add(P + 'e'); add(P + 'i'); perf(s3); add(s4); return k; }
  if (e.c === 'fero') { const [X, , s3, s4] = e.st; add(X); perf(s3); add(s4); return k; }
  if (e.c === 'sumc') { const [S, V, s3] = e.st; add(S); add(V); perf(s3); if (S === 'poss') { add('posse'); add('pot'); } return k; }
  const [, inf, pf, sup] = e.pp, c = e.c;
  let sv;
  if (c === 1) sv = inf.replace(/are$/, 'a').replace(/ari$/, 'a');
  else if (c === 2) sv = inf.replace(/ere$/, 'e').replace(/eri$/, 'e');
  else if (c === 4) sv = inf.replace(/ire$/, 'i').replace(/iri$/, 'i');
  else if (c === 3 || c === '3io') sv = inf.replace(/ere$/, '').replace(/i$/, '');
  add(sv); add(sv.replace(/[aei]$/, '')); add(inf); perf(pf); if (sup) add(sup.replace(/um$/, ''));
  add({ facio: 'fac', dico: 'dic', duco: 'duc' }[bareLemma(e.l)]);
  return k;
}
const GEN = { noun: nounForms, adj: adjForms, verb: verbForms };
const keyOf = (a) => `${a.lemma}|${a.pos}|${a.case}|${a.num}|${a.gen}|${a.mood}|${a.person}|${a.morphVoice}|${a.tense}|${a.partType}|${a.role}|${a.governs}`;

/** A small stored table: form -> readings (each reading once), lemma -> its forms. */
class FormTable {
  constructor() { this.map = new Map(); this.seen = new Map(); this.byLemma = new Map(); }
  add(a) {
    const k = a.form;
    if (!this.map.has(k)) { this.map.set(k, []); this.seen.set(k, new Set()); }
    const key = keyOf(a), seen = this.seen.get(k);
    if (seen.has(key)) return;
    seen.add(key); this.map.get(k).push(a);
    const l = a.verb || a.lemma;
    if (!this.byLemma.has(l)) this.byLemma.set(l, new Set());
    this.byLemma.get(l).add(k);
  }
}

export class Lexicon {
  constructor(src, attested = null) {
    this.src = src;
    this.entries = new Map();     // lemma -> entry (+ kind)
    this.hand = new FormTable();  // the hand-made lexicon: its forms shadow every other reading
    this.more = new FormTable();  // pronouns, prepositions, conjunctions, adverbs of the wider vocabulary
    this.wide = [];               // the wider vocabulary's lemmas, in dictionary order: {e, kind}
    this.index = new Map();       // stem -> [ordinals in this.wide]
    this.wideOf = new Map();      // lemma -> [ordinals in this.wide]
    this.cache = new Map();       // ordinal -> Map(form -> readings), most recently used last
    this.found = new Map();       // word -> readings (or null), most recently used last
    const keep = (l) => !attested || attested.has(l);
    const H = (a) => this.hand.add(a);
    for (const e of src.nouns) if (keep(e.l)) { this.entries.set(e.l, { ...e, kind: 'noun' }); nounForms(e).forEach(H); }
    for (const e of src.adjectives) if (keep(e.l)) { this.entries.set(e.l, { ...e, kind: 'adj' }); adjForms(e).forEach(H); }
    for (const e of src.verbs) if (keep(e.l) || e.c === 'sum' || e.c === 'fio') { this.entries.set(e.l, { ...e, kind: 'verb' }); verbForms(e).forEach(H); }
    const P = src.particles;
    P.neg.forEach(w => H({ form: w, lemma: w, pos: 'neg' }));
    Object.entries(P.prep_acc).forEach(([w, r]) => H({ form: w, lemma: w, pos: 'prep', governs: 'acc', role: r }));
    Object.entries(P.prep_abl).forEach(([w, r]) => H({ form: norm(w), lemma: w, pos: 'prep', governs: 'abl', role: r }));
    Object.entries(P.adverbs).forEach(([w, r]) => H({ form: norm(w), lemma: w, pos: 'adv', role: r }));
    P.conj.forEach(w => H({ form: w, lemma: w, pos: 'conj' }));
    Object.entries(P.self).forEach(([w, c]) => H({ form: w, lemma: 'ego', pos: 'pron', person: 1, case: c, num: 'sg' }));
    Object.entries(P.you).forEach(([w, c]) => H({ form: w, lemma: 'tu', pos: 'pron', person: 2, case: c, num: 'sg' }));
    P.demonstr.forEach(w => H({ form: w, lemma: 'is', pos: 'dem' }));
    // the wider vocabulary (Whitaker's dictionary over Pliny): it never overrides a hand-made entry,
    // and a form the hand-made lexicon has keeps only the hand-made readings
    if (src.extra) {
      const M = (a) => { if (!this.hand.map.has(a.form)) this.more.add(a); };
      for (const [kind, list] of [['noun', src.extra.nouns], ['adj', src.extra.adjectives], ['verb', src.extra.verbs]]) {
        for (const e of list || []) {
          if (this.entries.has(e.l) || !keep(e.l)) continue;
          let keys; try { keys = stemKeys(kind, e); } catch { continue; }       // a paradigm that cannot be built
          const n = this.wide.push({ e, kind }) - 1;
          if (!this.wideOf.has(e.l)) this.wideOf.set(e.l, []); this.wideOf.get(e.l).push(n);
          this.entries.set(e.l, { ...e, kind, wide: true });
          for (const key of new Set(keys)) { if (!this.index.has(key)) this.index.set(key, []); this.index.get(key).push(n); }
        }
      }
      pronounForms().forEach(M);
      // pronouns with -cum fused on: mecum, tecum, secum, nobiscum, vobiscum
      for (const [f, l, person, num] of [['mecum', 'ego', 1, 'sg'], ['tecum', 'tu', 2, 'sg'], ['secum', 'sui', 3, 'sg'], ['nobiscum', 'nos', 1, 'pl'], ['vobiscum', 'vos', 2, 'pl'], ['quocum', 'qui', 3, 'sg'], ['quibuscum', 'qui', 3, 'pl']])
        M({ form: norm(f), lemma: l, pos: 'pron', person, case: 'abl', num, with: true });
      // defective verbs of saying
      for (const [l, fs] of [['aio', 'aio ais ait - - aiunt'], ['inquam', 'inquam inquis inquit inquimus inquitis inquiunt']]) {
        this.entries.set(l, { l, kind: 'verb', wide: true, intr: true, gloss: 'say' });
        fs.split(' ').forEach((f, i) => f !== '-' && M({ form: f, lemma: l, pos: 'verb', mood: 'ind', person: i % 3 + 1, num: i < 3 ? 'sg' : 'pl', voice: 'act', morphVoice: 'act', tense: 'pres' }));
      }
      // (a compound verb's act, de-fluo flowing as fluo does, was settled with the rest: tools/assign_meanings.mjs)
      for (const [w, gov] of src.extra.prepositions || []) M({ form: norm(w), lemma: w, pos: 'prep', governs: gov, role: null });
      for (const w of src.extra.conjunctions || []) M({ form: norm(w), lemma: w, pos: 'conj' });
      for (const e of src.extra.adverbs || []) { const f = norm(e.l); if (!this.hand.map.has(f) && !this.entries.has(e.l)) { this.entries.set(e.l, { ...e, kind: 'adv', wide: true }); this.more.add({ form: f, lemma: e.l, pos: 'adv', role: null }); } }
    }
    if (src.defs) this.applyDefs(src.defs);
  }
  /** The magic's own dictionary (data/definitiones.json) decides what every word does: a verb's act (and the other
   *  ways it may happen), a noun's place in the world, an adjective's state. A word it does not define means nothing
   *  to the magic: its old English-derived meaning is dropped, and a spell that leans on it fizzles. */
  applyDefs(D) {
    this.D = D;
    const B = (l) => norm(String(l)).replace(/[²³⁴⁵⁶⁷⁸⁹]/g, '');
    const BASIC_ACT = { moueo: 'move', diuido: 'break', iungo: 'join', facio: 'create', dico: 'speak', sentio: 'sense' };
    for (const [l, e] of this.entries) {
      const b = B(l), basic = D.basic[b];
      if (e.kind === 'verb') {
        if (b === 'sum' || b === 'fio' || b === 'possum') { e.defd = true; continue; }
        const d = D.verba[b];
        if (basic) { e.defd = true; e.basic = true; e.act = BASIC_ACT[b] || null; e.acts = e.act ? [[e.act]] : null; continue; }
        if (d) { e.defd = true; const acts = D.acts[b]; e.acts = Array.isArray(acts) ? acts.filter(o => o.every(Boolean)) : null; e.act = e.acts?.[0]?.[0] || null; if (!e.act) { delete e.act; e.realm = e.realm || 'relation'; } continue; }
        if (e.act || e.state) { e.undefined = true; delete e.act; delete e.state; }
        else e.undefined = true;
      } else if (e.kind === 'noun') {
        const d = D.nomina[b];
        if (d || (basic && basic.kind === 'noun')) {
          e.defd = true; e.basic = !!basic;
          e.ref = D.refs[b] || null; e.kinds = D.kinds[b] || null;
          if (!e.ref) delete e.ref;
          if (e.ref || e.kinds) delete e.absent; else e.absent = D.physical[b] ? 'thing' : 'abstract';
          continue;
        }
        e.undefined = true; delete e.ref; delete e.kinds; e.absent = e.absent || 'abstract';
      } else if (e.kind === 'adj') {
        const d = D.adiectiva[b];
        if (basic) { e.defd = true; e.basic = true; if (b === 'calidus') e.state = 'heat'; if (b === 'frigidus') e.state = 'cool'; continue; }
        if (d) { e.defd = true; if (d.state) e.state = d.state; else delete e.state; e.made = d.made || null; continue; }
        if (!e.mod) { e.undefined = true; delete e.state; delete e.desc; }
      }
    }
  }
  /** The magic's own definition of a word, in Latin: { d: [...], basic, why, level, plin } or null. */
  official(l) {
    const D = this.D; if (!D) return null;
    const b = norm(String(l)).replace(/[²³⁴⁵⁶⁷⁸⁹]/g, '');
    if (D.basic[b]) return { basic: true, why: D.basic[b].why, level: 0 };
    const e = D.verba[b] || D.nomina[b] || D.adiectiva[b];
    if (!e) return null;
    return { d: e.d.filter(x => !x.startsWith('@')), note: e.note, plin: e.plin, level: D.level[b] ?? 0 };
  }
  /** What Lewis & Short says of a word in Latin: {syn, opp, pliny: [[ref, sentence]], en}, or null. */
  def(l) { return this.src.ls?.[l] || null; }
  /** A word's meaning, said briefly and in Latin where the dictionary gives any: "cf. mano, labor", "opp. orior",
   *  or Pliny's own words with it; L&S's English only where there is no Latin, and Whitaker's after that. */
  brief(l) {
    const o = this.official(l);
    if (o) return o.basic ? `verbum primitivum` : o.d.length ? o.d[0] + (o.d.length > 1 ? ` (vel: ${o.d.slice(1).join('; ')})` : '') : (o.note || '');
    if (this.D) return 'nondum definitum';
    const d = this.def(l), k = this.entries.get(l)?.kind, cite = (w) => this.cite(this.lemmaOf(w, k));
    if (d?.syn?.length) return `cf. ${d.syn.slice(0, 3).map(cite).join(', ')}${d.opp?.length ? `; opp. ${cite(d.opp[0])}` : ''}`;
    if (d?.opp?.length) return `opp. ${d.opp.slice(0, 2).map(cite).join(', ')}`;
    if (d?.pliny?.length) { const [ref, q] = d.pliny.reduce((a, b) => b[1].length < a[1].length ? b : a); return `Plin. ${ref}: «${q.length > 90 ? q.slice(0, 88).replace(/\s\S*$/, '') + ' …' : q}»`; }
    // L&S quotes no Pliny for it: Pliny's own words with it, from the codex
    const p = this.src.plinyOf?.(l);
    if (p) { const w = this.inPliny(l, p.text); if (w) return `Plin. ${p.ref}: «${w}»`; }
    const en = d?.en || String(this.entries.get(l)?.gloss || '').split(/[;,]/)[0].trim();
    return en ? `Eng. “${en}”` : '';
  }
  /** A few words of Pliny's around a form of the lemma, or null. */
  inPliny(l, text) {
    const forms = new Set(this.formsOf(l).map(norm));
    const words = text.replace(/[…]/g, ' ').split(/\s+/);
    const i = words.findIndex(w => forms.has(norm(w.replace(/[^\p{L}]/gu, ''))));
    if (i < 0) return null;
    const a = Math.max(0, i - 4), b = Math.min(words.length, i + 5);
    return (a > 0 ? '… ' : '') + words.slice(a, b).join(' ').replace(/[,;:.]+$/, '') + (b < words.length ? ' …' : '');
  }
  /** The lemma a bare dictionary spelling stands for (L&S writes "fluo"; the lexicon may hold "fluo" or "fluo²"). */
  lemmaOf(w, kind = null) {
    if (!this._bare) { this._bare = new Map(); for (const l of this.entries.keys()) { const b = norm(l).replace(/[²³⁴⁵⁶⁷⁸⁹]/g, ''); if (!this._bare.has(b)) this._bare.set(b, []); this._bare.get(b).push(l); } }
    const all = this._bare.get(norm(w)) || [];
    // L&S compares a word with words of its own kind: "labor" beside fluo is the verb (labi), not the noun
    return all.find(l => this.entries.get(l).kind === kind) || all[0] || w;
  }
  /** The paradigm of one wider-vocabulary lemma, form -> readings (generated once, then kept while it is in use). */
  _paradigm(n) {
    let m = this.cache.get(n);
    if (m) { this.cache.delete(n); this.cache.set(n, m); return m; }
    m = new Map();
    const { e, kind } = this.wide[n], seen = new Set();
    let list; try { list = GEN[kind](e); } catch { list = []; }
    for (const a of list) {
      if (this.hand.map.has(a.form)) continue;
      const key = a.form + '#' + keyOf(a);
      if (seen.has(key)) continue;
      seen.add(key);
      if (!m.has(a.form)) m.set(a.form, []);
      m.get(a.form).push(a);
    }
    this.cache.set(n, m);
    if (this.cache.size > 3000) this.cache.delete(this.cache.keys().next().value);
    return m;
  }
  /** The wider-vocabulary lemmas a word could belong to: those with a stem the word begins with. */
  _candidates(w) {
    const out = new Set();
    for (let i = 1; i <= w.length; i++) for (const n of this.index.get(w.slice(0, i)) || []) out.add(n);
    return [...out].sort((a, b) => a - b);
  }
  /** Every reading of an exact (normalized) form, or undefined. */
  /** Every reading of a form, the wider vocabulary's too, even where a hand-made form shadows it ("motum": moveo's
   *  participle, and the noun motus). The magic's own definitions are read this way. */
  allReadings(w) {
    const out = [...(this.hand.map.get(w) || [])];
    for (const n of this._candidates(w)) {
      const { e, kind } = this.wide[n];
      let list; try { list = GEN[kind](e); } catch { list = []; }
      for (const x of list) if (x.form === w && !out.some(y => y.lemma === x.lemma && keyOf(y) === keyOf(x))) out.push(x);
    }
    out.push(...(this.more.map.get(w) || []));
    return out.length ? out : undefined;
  }
  readings(w) {
    if (this.hand.map.has(w)) return this.hand.map.get(w);
    if (this.found.has(w)) { const r = this.found.get(w); this.found.delete(w); this.found.set(w, r); return r || undefined; }
    const out = [];
    for (const n of this._candidates(w)) { const r = this._paradigm(n).get(w); if (r) out.push(...r); }
    const more = this.more.map.get(w);
    if (more) out.push(...more);
    const r = out.length ? out : null;
    this.found.set(w, r);
    if (this.found.size > 20000) this.found.delete(this.found.keys().next().value);
    return r || undefined;
  }
  has(w) { return !!this.readings(w); }
  /** How a word is named: a verb by its present infinitive (fluere, velle, mori), anything else by its lemma. */
  cite(l) {
    const e = this.entries.get(l);
    if (!e || e.kind !== 'verb') return l;
    if (this._cite?.has(l)) return this._cite.get(l);
    let inf = e.pp?.[1] || null;
    if (!inf || e.c === 'sum' || e.c === 'fio') {
      const fs = this.formsOf(l).flatMap(f => this.readings(f).filter(a => a.lemma === l && a.mood === 'inf' && a.tense === 'pres'));
      inf = (fs.find(a => a.morphVoice === 'act') || fs[0])?.form || l;
    }
    if (/^v/.test(l) && /^u[aeiou]/.test(inf)) inf = 'v' + inf.slice(1);      // the dictionary's v, not the parser's u: velle
    (this._cite ||= new Map()).set(l, inf);
    return inf;
  }
  /** Forms of a lemma (for the codex and corpus search). */
  formsOf(lemma) {
    const out = new Set(this.hand.byLemma.get(lemma) || []);
    for (const n of this.wideOf.get(lemma) || []) {
      for (const [f, list] of this._paradigm(n)) if (list.some(a => (a.verb || a.lemma) === lemma)) out.add(f);
    }
    for (const f of this.more.byLemma.get(lemma) || []) out.add(f);
    return [...out];
  }
  /** Analyze one word. Returns {word, analyses, via, heard}. */
  analyze(raw) {
    const w = norm(raw), R = (x) => this.readings(x);
    if (R(w)) return { word: raw, analyses: R(w), via: 'exact', heard: w };
    // enclitic -que
    if (w.endsWith('que') && R(w.slice(0, -3))) return { word: raw, analyses: R(w.slice(0, -3)), via: 'exact', heard: w.slice(0, -3) };
    // enclitics -ue ("or") and -ne (a question)
    for (const enc of ['ue', 'ne']) if (w.endsWith(enc) && w.length > enc.length + 2 && R(w.slice(0, -enc.length))) return { word: raw, analyses: R(w.slice(0, -enc.length)), via: 'exact', heard: w.slice(0, -enc.length) };
    // verbal prefix (ex-rapta, de-iace, dis-frange ...). Allows non-classical compounds too.
    for (const [p, meaning] of PREFIXES) {
      if (w.startsWith(p) && w.length - p.length >= 3) {
        const rest = w.slice(p.length);
        const cands = [rest, rest.replace(/^([^aeiou]*)[ei]/, '$1a'), rest.replace(/^e/, 'a'), rest.replace(/^i/, 'a')]; // vowel weakening: e-rep-tus < rap-tus, con-fic- < fac-
        for (const r of cands) {
          const an = (R(r) || []).filter(a => a.pos === 'verb' || a.pos === 'part');
          if (an.length) return { word: raw, analyses: an.map(a => ({ ...a, prefix: p, prefixMeaning: meaning })), via: 'prefix', heard: p + '+' + r };
        }
      }
    }
    // mispronounced: nearest form (the magic hears what you nearly said, at a cost)
    if (w.length >= 4) {
      const maxD = w.length >= 7 ? 2 : 1;
      let best = null, bd = 99;
      const consider = (f) => {
        if (Math.abs(f.length - w.length) > maxD) return;
        const d = lev(w, f, maxD);
        if (d < bd || (d === bd && best && R(f).length > R(best).length)) { bd = d; best = f; }
      };
      for (const t of [this.hand, this.more]) for (const f of t.map.keys()) consider(f);
      // the dictionary's lemmas whose stem begins the word, or begins the word with one slip mended
      // (so every form one slip away is found; two slips, when one of them is in the ending)
      const lemmas = new Set(this._candidates(w));
      for (const v of edits1(w)) for (const n of this._candidates(v)) lemmas.add(n);
      for (const n of [...lemmas].sort((a, b) => a - b)) for (const f of this._paradigm(n).keys()) consider(f);
      if (best && bd <= maxD) return { word: raw, analyses: R(best), via: 'fuzzy', heard: best, distance: bd };
    }
    return { word: raw, analyses: [], via: 'unknown', heard: w };
  }
}

const ALPHA = 'abcdefghiklmnopqrstuxyz';
/** Every string one slip from w: a letter dropped, added, changed, or two swapped. */
function edits1(w) {
  const out = new Set();
  for (let i = 0; i <= w.length; i++) {
    if (i < w.length) out.add(w.slice(0, i) + w.slice(i + 1));
    if (i < w.length - 1) out.add(w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2));
    for (const c of ALPHA) { out.add(w.slice(0, i) + c + w.slice(i)); if (i < w.length) out.add(w.slice(0, i) + c + w.slice(i + 1)); }
  }
  out.delete(w);
  return out;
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
  if (n.case !== 'any' && adj.case !== 'any' && adj.case !== n.case) return false;
  if (adj.case === 'any') return true;          // indeclinable (centum, decem)
  if (adj.num !== n.num) return false;
  if (n.pos === 'pron') return true;            // ego/me take any gender
  return adj.gen === n.gen;
}
const pickAgree = (n) => ({ case: n.case === 'voc' || n.case === 'any' ? 'nom' : n.case, num: n.num === 'pl' ? 'pl' : 'sg', gen: n.gen || 'm' });
/** Suggest the correct form of an analysed word: ` (say "ianuam")`. */
function hint(lex, a, want) {
  if (!a || !lex) return '';
  const lemma = a.verb && a.pos === 'part' ? a.verb : a.lemma;
  for (const form of lex.formsOf(lemma)) {
    for (const b of lex.readings(form) || []) {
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
export const INVERSE = { flow: 'stanch', stanch: 'flow', move: 'stop', open: 'close', close: 'open', burn: 'extinguish', extinguish: 'burn', heat: 'cool', cool: 'heat', freeze: 'heat', kill: 'heal', heal: 'kill', repair: 'break', break: 'repair', raise: 'fall', fall: 'raise', light: 'darken', detach: 'repair', stop: 'move', join: 'detach' };

/**
 * Parse an incantation into an intent:
 * { action, patient:{lemma,num,poss,mods,self}, agent, goal, source, adverbs:[], neg, notes:[], words:[], fuzzy }
 */
function parseSimple(lex, text, knownNames = [], frame = null) {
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
    if (name) {
      // a name declines too: Simulacrum / Simulacri / Simulacro
      const b = norm(name), cases = nt === b ? ['nom', 'voc', ...(/um$/.test(b) ? ['acc'] : [])] : /(em|um|am)$/.test(nt) ? ['acc'] : /(is|i|ae)$/.test(nt) ? ['gen', 'dat'] : /o$/.test(nt) ? ['abl', 'dat'] : ['any'];
      return { word: t, analyses: cases.map(c => ({ form: nt, lemma: name, pos: 'name', case: c, num: 'sg' })), via: 'exact', heard: nt };
    }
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
  const intent = { action: null, verb: null, patient: null, agent: null, goal: null, source: null, adverbs: [], neg: !!frame?.neg, notes, words, fuzzy, errors, refuse: null, mood: null, voice: null };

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
  // under a frame verb ("desine cor movere", "iube ianuam aperiri", "volo ianuam apertam esse") the infinitive
  // is the act, and the frame's mood is the spell's
  if (frame?.inf) words.forEach((w, i) => {
    if (used.has(i) || vA || copula) return;
    const a = w.analyses.find(x => x.pos === 'verb' && x.mood === 'inf');
    if (!a) return;
    const asFrame = { ...a, mood: frame.mood, person: frame.person, num: frame.num, inf: true };
    if (a.lemma === 'sum') copula = { i, a: asFrame }; else { vIdx = i; vA = asFrame; }
  });
  if (!frame?.inf) words.forEach((w, i) => {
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
  const finiteVerbs = frame?.inf ? 1 : words.filter((w, i) => w.analyses.some(a => a.pos === 'verb' && a.lemma !== 'sum' && a.mood !== 'inf')).length;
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

  // a word that is an adjective and also a dictionary noun ("fortis": brave, or the genitive of fors) is the
  // adjective when it agrees with the noun beside it: "fortis homo"
  nominals.forEach((n, k) => {
    if (!n.nounA || !n.adjA?.length || !n.nounA.every(a => lex.entries.get(a.lemma)?.wide)) return;
    const near = [nominals[k - 1], nominals[k + 1]].filter(m => m?.nounA && !m.adjA?.length && grp[m.i] === grp[n.i]);
    if (near.some(m => m.nounA.some(na => n.adjA.some(aa => agrees(aa, na))))) { n.adjOnly = n.adjA; delete n.nounA; }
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
        nps.push({ role: n.prep.role, prep: n.prep.lemma, a: a || nxt.nounA[0], i: nxt.i, w: nxt.w, pp: [a || nxt.nounA[0]] });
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
  // genitive possessors: a genitive belongs to the noun just before it ("membrana cerebri hostis") or to a
  // part-noun elsewhere in its comma group ("hostis cor"). Whether a word is genitive at all is weighed along
  // with the other roles below: it is genitive only where reading it as the subject would make no sense.
  const isPart = (m) => m.cands.some(a => /^part:/.test(lex.entries.get(a.lemma)?.ref || ''));
  const ordered = [...free].sort((x, y) => x.i - y.i);
  ordered.forEach((n, k) => {
    n.g = n.cands.find(a => a.case === 'gen' || a.pos === 'name' || (a.pos === 'dem' && /ius$/.test(a.form)));
    if (!n.g) return;
    const prev = ordered[k - 1];
    n.heads = [prev && prev.i === n.i - 1 && grp[prev.i] === grp[n.i] ? prev : null, ...ordered.filter(m => m !== n && isPart(m) && grp[m.i] === grp[n.i])].filter((m, j, a) => m && a.indexOf(m) === j);
  });
  const pick = (n, cases) => n.cands.find(a => cases.includes(a.case) || a.case === 'any');
  // roles are set on the noun-group objects themselves, so adjectives attached to them travel along
  let subj = null, obj = null, means = null;
  const take = (n, a) => { n.a = a; return n; };
  // Every way the free nouns could share the roles (one subject, one object, one means; a noun may also be
  // left without a role) is weighed, and the best wins:
  //   1. a reading the grammar allows (the subject agrees with the verb, an object only where the verb takes one,
  //      every noun with a role) beats one that would call down lightning;
  //   2. a reading with no vocative beats one with: a word is the one addressed only if nothing else makes
  //      sense (commas and "o" still mark it outright);
  //   3. a reading in which the phrase has an object beats one without;
  //   5. in a command, a noun that could be nominative or ablative, not set off by commas, is the means
  //      (outside a command it is the subject);
  //   4. a word that could be nominative is genitive only if the nominative reading loses on the points above;
  //   6. then the earlier noun is the subject.
  const canObj = !!vA && !passive && !intrans && vA.lemma !== 'fio' && vA.lemma !== 'creo';
  const vForms = vA ? words[vIdx].analyses.filter(a => a.pos === 'verb' && a.lemma === vA.lemma && (a.mood === 'ind' || a.mood === 'subj')) : [];
  const frameForms = frame?.forms || [];
  const agreesV = (a) => (frame?.inf && a.case !== 'acc') ? (frame.mood === 'imp' || a.case === 'any' || a.pos === 'dem' || frameForms.some(f => (a.pos === 'pron' ? f.person === a.person : f.person === 3) && f.num === a.num)) : !vA || vA.mood === 'imp' || vA.mood === 'inf' || a.case === 'any' || a.pos === 'dem' ||
    vForms.some(f => (a.pos === 'pron' ? f.person === a.person : f.person === 3) && f.num === a.num);
  const options = (n) => {
    const marked = vocMarked.has(n.i), o = [];
    for (const h of n.heads || []) o.push({ r: 'gen', a: n.g, head: h, bad: 0, genNom: n.cands.some(a => ['nom', 'any'].includes(a.case)) ? 1 : 0 });
    const nom = pick(n, ['nom']) || pick(n, ['voc']), acc = pick(n, ['acc']), abl = n.cands.find(a => a.case === 'abl');
    // in a command the "subject" is the one addressed: a vocative. That reading is the last resort, unless
    // commas or "o" mark the word as addressed. Outside a command a word that is only vocative is no subject.
    const command = vA?.mood === 'imp';
    if (nom) o.push({ r: 'subj', a: nom, bad: (agreesV(nom) ? 0 : 1) + (!command && nom.case === 'voc' && !marked ? 1 : 0), voc: command && !marked ? 1 : 0, impMeans: isImpAct && !marked && abl ? 1 : 0 });
    // the subject of an infinitive under a frame verb is accusative ("iube hostem cadere")
    if (frame?.inf && acc && !marked) o.push({ r: 'subj', a: acc, bad: 0, accSubj: true });
    if (acc && !marked) o.push({ r: 'obj', a: acc, bad: canObj ? 0 : 1 });
    if (abl && !marked) o.push({ r: 'means', a: abl, bad: !isImpAct && nom ? 1 : 0 });   // outside a command, a word that can be nominative is not the means
    o.push({ r: 'subj', a: n.cands[0], bad: 2, last: true });     // nothing fits: the checks below will say why
    o.push({ r: null, bad: 3 });
    return o.filter((x, k) => !x.last || !o.slice(0, k).some(y => y.r === 'subj'));
  };
  let best = null;
  const score = (as) => {
    const has = (r) => as.find(x => x.o.r === r);
    const s = has('subj');
    // a word read as genitive must have a head that is itself in the sentence, and no circle of possessors
    const roleOf = new Map(as.map(x => [x.n, x.o]));
    const genBad = as.reduce((t, x) => t + (x.o.r === 'gen' && (!roleOf.get(x.o.head)?.r || roleOf.get(x.o.head).head === x.n) ? 3 : 0), 0)
      + [...new Set(as.filter(x => x.o.r === 'gen').map(x => x.o.head))].reduce((t, h) => t + as.filter(x => x.o.r === 'gen' && x.o.head === h).length - 1, 0) * 3;
    return [as.reduce((t, x) => t + x.o.bad, 0) + genBad, as.reduce((t, x) => t + (x.o.voc || 0), 0), canObj && !has('obj') ? 1 : 0, as.reduce((t, x) => t + (x.o.genNom || 0), 0), as.reduce((t, x) => t + (x.o.r === 'subj' && x.o.impMeans ? 1 : 0), 0), s ? s.n.i : 1e9];
  };
  const better = (a, b) => { for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] < b[k]; return false; };
  const walkRoles = (k, as, used) => {
    if (k === free.length) { const sc = score(as); if (!best || better(sc, best.sc)) best = { sc, as: [...as] }; return; }
    for (const o of options(free[k])) {
      if (o.r && o.r !== 'gen' && used.has(o.r)) continue;
      as.push({ n: free[k], o }); if (o.r && o.r !== 'gen') used.add(o.r);
      walkRoles(k + 1, as, used);
      as.pop(); if (o.r && o.r !== 'gen') used.delete(o.r);
    }
  };
  walkRoles(0, [], new Set());
  for (const { n, o } of best?.as || []) {
    if (o.r === 'subj') subj = take(n, o.a);
    else if (o.r === 'obj') obj = take(n, o.a);
    else if (o.r === 'means') means = take(n, o.a);
    else if (o.r === 'gen') { o.head.possN = n; n.isGen = true; n.gA = o.a; }
  }
  const cores = free.filter(n => !n.isGen);

  // adjectives: modifiers (totus, meus), descriptions that pick out a thing (ianuam clausam),
  // or the predicate of a copula (ianua clausa est)
  let predicate = null;
  const copular = (!vA && copula) || (vA && (vA.lemma === 'fio' || vA.lemma === 'creo'));
  // the nouns an adjective may go with, the objects of prepositions too ("in pulmonem meum")
  const ppHosts = nps.filter(n => n.pp).map(n => { n.cands = n.pp; return n; });
  const hosts = () => [subj, obj, means, ...cores, ...free.filter(n => n.isGen), ...ppHosts].filter((x, k, arr) => x && arr.indexOf(x) === k);
  // an adjective goes with the nearest noun it agrees with ("iace lapidem in hostem meum": my enemy, not my stone)
  const hostFor = (n) => hosts().map((c, k) => ({ c, k })).filter(({ c }) => grp[c.i] === grp[n.i] && c.cands.some(na => n.adjOnly.some(aa => agrees(aa, na))))
    .sort((x, y) => Math.abs(x.c.i - n.i) - Math.abs(y.c.i - n.i) || x.k - y.k)[0]?.c;
  // a nominative adjective with no noun of its own describes the subject the sentence leaves out
  // ("clausa aperiatur": the shut one, feminine, is to be opened)
  const dropped = { mods: [], desc: [], gen: null, num: null };
  const nomAdj = (n) => !subj && n.adjOnly.find(a => a.case === 'nom' || a.case === 'any');
  for (const n of adjs) {
    const e = lex.entries.get(n.adjOnly[0].lemma);
    const across = hosts().find(c => grp[c.i] !== grp[n.i] && c.cands.some(na => n.adjOnly.some(aa => agrees(aa, na))));
    if (!hostFor(n) && across && !(copular && !predicate && !e?.mod)) { errors.push({ i: n.i, word: n.w.word, kind: 'form', msg: `"${n.w.word}" agrees with "${across.w.word}", but a comma cuts it off from it.` }); continue; }
    if (e?.mod) {
      const host = hostFor(n);
      if (!host && nomAdj(n)) { const a = nomAdj(n); dropped.mods.push(e.mod); dropped.gen ||= a.gen; dropped.num ||= a.num; role.add(n.i); continue; }
      if (host) { (host.mods ||= []).push(e.mod); role.add(n.i); }
      else errors.push({ i: n.i, word: n.w.word, kind: 'form', msg: `"${n.w.word}" agrees with no noun in the sentence${(subj || obj) ? hint(lex, n.adjOnly[0], pickAgree((subj || obj).a)) : ''}.` });
      continue;
    }
    if (copular && !predicate) { predicate = { a: n.adjOnly[0], all: n.adjOnly, e, prefix: n.adjOnly[0].prefix, i: n.i, w: n.w }; if (nomAdj(n)) { const a = nomAdj(n); dropped.gen ||= a.gen; dropped.num ||= a.num; } continue; }
    // an attribute: the door that is shut, the man who is burning
    const state = e?.state || e?.desc || lex.entries.get(n.adjOnly[0].verb)?.act;
    const host = hostFor(n);
    if (host && state) { (host.desc ||= []).push(state); role.add(n.i); }
    else if (host && e?.quality) { role.add(n.i); notes.push(`"${n.w.word}" (${lex.brief(n.adjOnly[0].lemma)}): the magic sees no such quality in things, so it does not narrow the choice.`); }
    else if (!host && nomAdj(n)) { const a = nomAdj(n); if (state) dropped.desc.push(state); dropped.gen ||= a.gen; dropped.num ||= a.num; role.add(n.i); }
    else if (!copular) errors.push({ i: n.i, word: n.w.word, kind: 'form', msg: `"${n.w.word}" agrees with no noun in the sentence${(subj || obj) ? hint(lex, n.adjOnly[0], pickAgree((subj || obj).a)) : ''}.` });
  }
  if (subj) role.add(subj.i);
  if (obj) role.add(obj.i);
  if (means) role.add(means.i);
  free.filter(n => n.isGen).forEach(n => role.add(n.i));

  const genOf = (a) => a.pos === 'name' ? (/um$/.test(a.lemma) ? 'n' : /a$/.test(a.lemma) ? 'f' : 'm') : a.gen || null;
  const possOf = (m) => m ? { at: m.i, gen: genOf(m.gA), lemma: m.gA.lemma, num: m.gA.num, self: m.gA.lemma === 'ego', name: m.gA.pos === 'name' ? m.gA.lemma : null, pos: m.gA.pos, mods: [...(m.mods || [])], desc: [...(m.desc || [])], poss: possOf(m.possN) } : null;
  const np = (n) => n && ({
    at: n.i, gen: genOf(n.a), lemma: n.a.lemma, num: n.a.num, pos: n.a.pos, self: n.a.lemma === 'ego', you: n.a.lemma === 'tu', name: n.a.pos === 'name' ? n.a.lemma : null,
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
  const ppNP = (x) => ({ at: x.i, gen: genOf(x.a), lemma: x.a.lemma, self: x.a.lemma === 'ego', name: x.a.pos === 'name' ? x.a.lemma : null, pos: x.a.pos, num: x.a.num, mods: [...(x.mods || [])], desc: [...(x.desc || [])], poss: possOf(x.possN) });
  if (goalNP) intent.goal = ppNP(goalNP);
  if (srcNP) intent.source = ppNP(srcNP);
  intent.means = np(means);

  // decide action
  let action = null, patient = null, agent = null;
  const accSubj = !!(frame?.inf && subj && subj.a.case === 'acc');
  if (accSubj && vA) vA = { ...vA, person: 3 };
  const prefixMod = (verbA) => {
    const p = verbA?.prefix || lex.entries.get(verbA?.lemma)?.prefix;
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

  // no subject: the speaker (saner), the one addressed (sanaris), or for the third person whatever the
  // context gives (the game fills it: the last thing mentioned, or the nearest thing, of that number and gender)
  const finiteV = vA && !vA.inf && ['ind', 'subj'].includes(vA.mood) ? vA : (!vA && copula && ['ind', 'subj'].includes(copula.a.mood) ? copula.a : null);
  if (!subj && finiteV && !(vA?.lemma === 'fio' || vA?.lemma === 'creo') && (vA || predicate)) {
    const subjRole = !vA || passive || intrans || (vEntry?.dep && !obj) ? 'patient' : 'agent';
    const pron = finiteV.person === 1 ? { lemma: 'ego', self: true } : finiteV.person === 2 ? { lemma: 'tu', you: true } : null;
    if (pron) {
      const it = { ...pron, num: 'sg', pos: 'pron', mods: [...dropped.mods], desc: [...dropped.desc] };
      if (subjRole === 'patient' && !patient) patient = it; else if (subjRole === 'agent' && !agent && finiteV.person !== 1) agent = it;
    } else intent.dropped = { role: subjRole, num: dropped.num || finiteV.num || 'sg', gen: dropped.gen, mods: dropped.mods, desc: dropped.desc };
  }
  if (subj?.mods && patient && subj && patient.lemma === subj.a.lemma) patient.mods = subj.mods;
  if (obj?.mods && patient && obj && patient.lemma === obj.a.lemma) patient.mods = obj.mods;

  // ---------------- grammar: wrong forms call down lightning too ----------------
  const usesPredicate = predicate && (!vA || vA.lemma === 'fio' || vA.lemma === 'creo');
  if (usesPredicate) role.add(predicate.i);
  const spelled = new Set(errors.map(e => e.i));
  const formErr = (i, msg) => { if (!spelled.has(i)) { errors.push({ i, word: words[i].word, kind: 'form', msg }); spelled.add(i); } };
  const subjNoms = !subj ? [] : accSubj ? [subj.a] : subj.cands.filter(a => ['nom', 'voc', 'any'].includes(a.case) || a.pos === 'dem');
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
    if (accSubj) return;          // an infinitive's accusative subject agrees with nothing
    if (a.inf && frame) {         // a nominative subject agrees with the frame verb ("cor desinat moveri")
      if (!subjNoms.length || frame.mood === 'imp' || agreesV(subjNoms[0]) || subjNoms.some(agreesV)) return;
      formErr(i, `"${frame.word}" does not agree with its subject "${subj.w.word}".`); return;
    }
    if (!subjNoms.length || a.mood === 'imp' || a.mood === 'inf') return;
    const forms = finiteOf(i, a.lemma);
    const ok = subjNoms.some(n => forms.some(f => (n.pos === 'pron' ? f.person === n.person : f.person === 3) && (n.case === 'any' || f.num === n.num)));
    if (!ok) { const n = subjNoms[0]; formErr(i, `"${words[i].word}" does not agree with its subject "${subj.w.word}"${hint(lex, a, { person: n.pos === 'pron' ? n.person : 3, num: n.case === 'any' ? 'sg' : n.num })}.`); }
  };
  if (vA) checkVerb(vIdx, vA);
  if (copula && !vA) checkVerb(copula.i, copula.a);
  // a predicate adjective or participle agrees with its subject
  if (usesPredicate && subjNoms.length && !predicate.all.some(aa => subjNoms.some(n => agrees(aa, { ...n, case: n.case === 'voc' ? 'nom' : n.case }) || (accSubj && agrees({ ...aa }, n))))) {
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
  // the other ways the verb's definitions say it may happen: the magic does the one that can happen most easily
  const ve = intent.verb && lex.entries.get(intent.verb);
  if (ve?.acts?.length && intent.baseAction === ve.act && action && action !== 'nothing' && intent.baseAction !== 'throw')
    intent.options = ve.acts.map(seq => seq.map(a => intent.neg ? (INVERSE[a] || 'nothing') : a));
  intent.ownMood = intent.mood;
  if (frame) {
    intent.mood = frame.mood;
    if (frame.inf && !accSubj) intent.person = frame.person;
    intent.frame = frame.lemma;
  }
  return intent;
}

// ---------- frames: a verb that governs another clause ----------
// "desine cor movere", "cor desinat moveri", "iube ianuam aperiri", "volo ianuam apertam esse" (infinitives);
// "fac ut ianua aperiatur", "cave ne cor moveatur", "fac aperiatur ianua" (subjunctivus substantivus).
// The governed clause is what happens; the frame verb gives its mood (command, standing wish, statement),
// and some frames turn it round: what one stops, refuses or forbids does not happen.
const NEG_FRAME = new Set(['desino', 'desisto', 'cesso', 'omitto', 'nolo', 'ueto', 'prohibeo', 'recuso', 'caueo', 'parco', 'impedio']);
const FEAR = new Set(['timeo', 'metuo', 'uereor']);
const SUBJ_FRAME = new Set(['uolo', 'nolo', 'malo', 'facio', 'curo', 'sino', 'oro', 'rogo', 'licet', 'oportet', 'caueo', 'opto', 'precor', 'quaeso']);
const SUBORD = new Set(['ut', 'uti', 'ne', 'quin', 'quominus']);
const bareL = (l) => norm(String(l || '')).replace(/[²³⁴⁵⁶⁷⁸⁹]/g, '');
const finiteA = (w) => w.analyses.filter(a => a.pos === 'verb' && a.lemma !== 'sum' && ['ind', 'subj', 'imp'].includes(a.mood));
function frameOf(w, prefer) {
  const fs = finiteA(w);
  const pick = fs.find(a => prefer.has(bareL(a.lemma))) || fs.find(a => a.mood === 'imp') || fs.find(a => a.mood === 'subj') || fs[0];
  if (!pick) return null;
  return { word: w.word, lemma: pick.lemma, mood: pick.mood, person: pick.person, num: pick.num, forms: fs.filter(a => a.lemma === pick.lemma) };
}
export function parseSpell(lex, text, knownNames = []) {
  const raw = text.match(/[^\s,.;:!?"'()]+|,/g) || [];
  const isName = (t) => knownNames.some(n => norm(t).startsWith(norm(n).replace(/(us|a|um)$/, '')));
  const W = raw.map(t => t === ',' ? null : isName(t) ? { word: t, analyses: [] } : lex.analyze(t));
  const idx = raw.map((t, i) => i).filter(i => W[i]);
  const join = (is) => is.map(i => raw[i]).join(' ').replace(/ ,/g, ',').replace(/^,\s*|,\s*$/g, '');
  const finish = (it, frame, frameIdx, extra) => {
    // the whole sentence is shown in order; the frame's own words keep their analyses
    const lead = (w) => w.word === frame.word ? { ...w, analyses: [...w.analyses.filter(a => a.lemma === frame.lemma && a.mood === frame.mood), ...w.analyses.filter(a => !(a.lemma === frame.lemma && a.mood === frame.mood))] } : w;
    it.words = idx.map(i => frameIdx.includes(i) ? lead(W[i]) : null).filter(Boolean).concat(it.words);
    it.notes.unshift(`"${frame.word}" frames the clause${frame.neg ? ': what it governs is not to happen' : ''}.`);
    for (const i of extra) it.errors.push({ i: -1, word: raw[i], kind: 'form', msg: `"${raw[i]}" has no place in this sentence.` });
    return it;
  };
  const polarity = (f, frameIs) => (NEG_FRAME.has(bareL(f.lemma)) ? 1 : 0) + frameIs.filter(i => W[i].analyses.some(a => a.pos === 'neg')).length;
  const DROP = new Set(['mihi', 'tibi', 'sibi', 'nobis', 'uobis']);

  // 1. ut / ne / quin / quominus + subjunctive
  const s = raw.findIndex(t => SUBORD.has(norm(t)));
  if (s >= 0) {
    let frameIs, contentIs;
    const c = raw.indexOf(',', s);
    const all = raw.map((t, i) => i);
    if (s > 0) { frameIs = idx.filter(i => i < s); contentIs = all.filter(i => i > s); }
    else if (c > 0) { contentIs = all.filter(i => i > s && i < c); frameIs = idx.filter(i => i > c); }
    const fv = frameIs?.filter(i => finiteA(W[i]).length) || [];
    if (fv.length === 1) {
      const f = frameOf(W[fv[0]], new Set()), sub = norm(raw[s]);
      // verbs of caution and hindering put their "not" in the ne itself ("cave ne cor moveatur");
      // what one fears ("timeo ne ...") is what the magic keeps from happening
      const carriedByNe = ['caueo', 'impedio', 'prohibeo', 'ueto', 'parco', ...FEAR].includes(bareL(f.lemma));
      let neg = polarity(f, frameIs) - (carriedByNe && NEG_FRAME.has(bareL(f.lemma)) ? 1 : 0) + (['ne', 'quominus'].includes(sub) ? 1 : 0);
      f.neg = neg % 2 === 1;
      const content = parseSimple(lex, join(contentIs), knownNames, { ...f, inf: false });
      if (content.ownMood && content.ownMood !== 'subj') content.errors.push({ i: -1, word: raw[s], kind: 'form', msg: `After "${raw[s]}" the verb must be subjunctive.` });
      const extra = frameIs.filter(i => i !== fv[0] && !W[i].analyses.some(a => a.pos === 'neg') && !DROP.has(norm(raw[i])));
      const it = finish(content, f, [...frameIs.filter(i => !extra.includes(i))], extra);
      it.words.splice(frameIs.length, 0, { word: raw[s], analyses: [{ lemma: norm(raw[s]), pos: 'conj' }], via: 'exact', heard: norm(raw[s]) });
      return it;
    }
  }
  // 2. a finite verb and an infinitive: the infinitive's clause is the act
  const infAt = idx.filter(i => W[i].analyses.some(a => a.pos === 'verb' && a.mood === 'inf'));
  const finAt = idx.filter(i => finiteA(W[i]).length && !W[i].analyses.some(a => a.pos === 'verb' && a.mood === 'inf'));
  if (infAt.length && finAt.length === 1) {
    const f = frameOf(W[finAt[0]], NEG_FRAME);
    f.neg = polarity(f, [finAt[0], ...idx.filter(i => W[i].analyses.some(a => a.pos === 'neg') && i < finAt[0])]) % 2 === 1;
    const negBefore = idx.filter(i => W[i].analyses.some(a => a.pos === 'neg') && i < finAt[0]);
    const content = parseSimple(lex, join(idx.filter(i => i !== finAt[0] && !negBefore.includes(i)).flatMap(i => [i, raw[i + 1] === ',' ? i + 1 : null]).filter(x => x !== null)), knownNames, { ...f, inf: true });
    return finish(content, f, [finAt[0], ...negBefore], []);
  }
  // 3. two finite verbs, one a frame and the other subjunctive, without ut: "fac aperiatur ianua", "cave cadas"
  const fin2 = idx.filter(i => finiteA(W[i]).length);
  if (fin2.length === 2) {
    const fi = fin2.find(i => finiteA(W[i]).some(a => SUBJ_FRAME.has(bareL(a.lemma))));
    const ci = fin2.find(i => i !== fi);
    if (fi !== undefined && finiteA(W[ci]).some(a => a.mood === 'subj')) {
      const f = frameOf(W[fi], SUBJ_FRAME);
      f.neg = polarity(f, [fi]) % 2 === 1;
      const content = parseSimple(lex, join(idx.filter(i => i !== fi).flatMap(i => [i, raw[i + 1] === ',' ? i + 1 : null]).filter(x => x !== null)), knownNames, { ...f, inf: false });
      return finish(content, f, [fi], []);
    }
  }
  return parseSimple(lex, text, knownNames);
}


// ---------- conditions: "si ..., ..." ----------
// The mood of the si-clause decides what kind of spell it is:
//   subjunctive "si cor moveatur, reiungatur ad venam"  -> a standing ward: whenever the first happens, the second is done
//   indicative  "si cor movetur, reiungitur ad venam"   -> checked once, now: if the first is true, the second is done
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
  else if (!A.mood && (A.baseAction || A.verb)) intent.errors.push({ word: '?', kind: 'form', msg: 'The si-clause needs a finite verb.' });
  // any verb can be watched: the world's states for the acts it simulates, and deeds (spells spoken) for every verb
  if (!A.baseAction && !A.verb && !intent.errors.length) intent.refuse = intent.refuse || 'The si-clause names nothing that can happen.';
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
