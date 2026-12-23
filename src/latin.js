// Latin morphology + a small semantic parser for incantations.
// Pure module: runs in the browser and in Node (tools/build_codex.mjs).
//
// Every lemma's paradigm is generated from its principal parts, so the magic
// understands any grammatical form, not just the ones Pliny happened to use.
// Every form also carries its vowel quantities (q): ā long, ă short, a plain vowel one whose length is not known.
// The endings are written with their long vowels; Latin's own laws then shorten what they shorten.

export const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/j/g, 'i').replace(/v/g, 'u');

// ---------- vowel quantity ----------
const LONGV = 'āēīōūȳ', SHORTV = 'ăĕĭŏŭ';
const TO_SHORT = { ā: 'ă', ē: 'ĕ', ī: 'ĭ', ō: 'ŏ', ū: 'ŭ', ȳ: 'y' };
const TO_BREVE = { a: 'ă', e: 'ĕ', i: 'ĭ', o: 'ŏ', u: 'ŭ' };
const isVowel = (c) => !!c && c !== 'v' && c !== 'j' && /[aeiouy]/.test(norm(c));
/** A stem from the dictionary, ready for its endings: the vowels whose length it does not say are set apart
 *  (upper case) from the endings' plain vowels, which are short. */
const prep = (s) => s == null ? s : String(s).normalize('NFC').replace(/[aeiouy]/g, c => c.toUpperCase());
/** A form exactly as written: no law applies to it (a nominative, an irregular form). */
const asIs = (s) => '\u0001' + s;
/** The laws of quantity, and the marking of what is short. */
function fin(q) {
  let a;
  if (q[0] === '\u0001') a = [...q.slice(1)];
  else {
    a = [...q];
    for (let i = 0; i < a.length; i++) {
      if (!LONGV.includes(a[i])) continue;
      const rest = norm(a.slice(i + 1).join(''));
      // vocalis ante vocalem corripitur (audiō, moneō; but diēī). Where the dictionary itself marks both vowels
      // (āĕr: a breve is only ever the dictionary's), it has said the length, and the law yields to it
      if (isVowel(a[i + 1]) && !SHORTV.includes(a[i + 1]) && !(a[i] === 'ē' && norm(a[i + 1]) === 'i' && i > 0 && norm(a[i - 1]) === 'i')) a[i] = TO_SHORT[a[i]];
      // short before final -m, -t, -r, and before -nt, -nd (amat, amem, amer, amant, amandus; but amāns)
      else if (/^(m|t|r)$/.test(rest) || /^n[td]/.test(rest)) a[i] = TO_SHORT[a[i]];
    }
  }
  return a.join('').replace(/ae|au|oe|[aeiou]/g, m => m.length > 1 ? m : TO_BREVE[m]).toLowerCase();
}
/** Do the vowels typed agree with a form's quantities? A long vowel must be marked, a short one must not;
 *  a vowel whose length is not known must not be marked long either: no one can mark what no one knows. */
export function qOK(typed, q) {
  if (!q) return true;
  const t = [...String(typed).normalize('NFC').toLowerCase()], Q = [...q];
  if (t.length !== Q.length) return true;
  for (let i = 0; i < Q.length; i++) {
    if (LONGV.includes(Q[i]) && !LONGV.includes(t[i])) return false;
    if (!LONGV.includes(Q[i]) && LONGV.includes(t[i])) return false;
  }
  return true;
}
/** A form as the player should write it: long vowels marked, nothing else. */
export const shown = (q) => q ? q.replace(/[ăĕĭŏŭ]/g, c => norm(c)) : q;
/** Does a typed word mark any vowel long? */
export const hasMacron = (s) => /[āēīōūȳ]/.test(String(s).normalize('NFC'));

const cut = (s, suf, rep = '') => norm(s).endsWith(suf) ? s.slice(0, s.length - suf.length) + rep : s;
const cutAny = (s, sufs, rep = '') => { for (const x of sufs) if (norm(s).endsWith(x)) return s.slice(0, s.length - x.length) + rep; return s; };
const ends = (s, suf) => norm(s).endsWith(suf);
/** A field of an entry, with its quantities where the dictionary gives them (e.q), set apart for its endings. */
function F(e, k) { const v = e.q && e.q[k] != null ? e.q[k] : e[k]; return Array.isArray(v) ? v.map(prep) : prep(v); }

const CASES = ['nom', 'gen', 'dat', 'acc', 'abl', 'voc'];

// ---------- nouns ----------
const ENDINGS = {
  1: { sg: ['a', 'ae', 'ae', 'am', 'ā', 'a'], pl: ['ae', 'ārum', 'īs', 'ās', 'īs', 'ae'] },
  '2m': { sg: ['us', 'ī', 'ō', 'um', 'ō', 'e'], pl: ['ī', 'ōrum', 'īs', 'ōs', 'īs', 'ī'] },
  '2n': { sg: ['um', 'ī', 'ō', 'um', 'ō', 'um'], pl: ['a', 'ōrum', 'īs', 'a', 'īs', 'a'] },
  '3': { sg: [null, 'is', 'ī', 'em', 'e', null], pl: ['ēs', 'um', 'ibus', 'ēs', 'ibus', 'ēs'] },
  '3i': { sg: [null, 'is', 'ī', 'em', 'e', null], pl: ['ēs', 'ium', 'ibus', 'ēs', 'ibus', 'ēs'] },
  '3n': { sg: [null, 'is', 'ī', null, 'e', null], pl: ['a', 'um', 'ibus', 'a', 'ibus', 'a'] },
  '3ni': { sg: [null, 'is', 'ī', null, 'ī', null], pl: ['ia', 'ium', 'ibus', 'ia', 'ibus', 'ia'] },
  4: { sg: ['us', 'ūs', 'uī', 'um', 'ū', 'us'], pl: ['ūs', 'uum', 'ibus', 'ūs', 'ibus', 'ūs'] },
  '4n': { sg: ['ū', 'ūs', 'ū', 'ū', 'ū', 'ū'], pl: ['ua', 'uum', 'ibus', 'ua', 'ibus', 'ua'] },
  5: { sg: ['ēs', 'ēī', 'ēī', 'em', 'ē', 'ēs'], pl: ['ēs', 'ērum', 'ēbus', 'ēs', 'ēbus', 'ēs'] },
};

export function nounForms(e) {
  const out = [];
  const add = (q, c, n) => { const f = fin(q); out.push({ form: norm(f), q: f, lemma: e.l, pos: 'noun', case: c, num: n, gen: e.g }); };
  if (e.d === 'fixed') { (F(e, 'forms') || [F(e, 'l')]).forEach(x => { const f = fin(asIs(x)); out.push({ form: norm(f), q: f, lemma: e.l, pos: 'noun', case: 'any', num: e.num || 'sg', gen: e.g }); }); return out; }
  if (e.d === 'vis') {
    [['vīs', 'nom', 'sg'], ['vim', 'acc', 'sg'], ['vī', 'abl', 'sg'], ['vīrēs', 'nom', 'pl'], ['vīrēs', 'acc', 'pl'], ['vīrium', 'gen', 'pl'], ['vīribus', 'abl', 'pl']]
      .forEach(([f, c, n]) => add(asIs(f), c, n));
    return out;
  }
  const L = F(e, 'l'), nom = F(e, 'nom') || L;
  let table, stem;
  if (e.d === 1) { table = ENDINGS[1]; stem = cut(L, 'a'); }
  else if (e.d === 2) {
    if (e.g === 'n') { table = ENDINGS['2n']; stem = F(e, 'st') || cut(L, 'um'); }
    else if (ends(L, 'us')) { table = ENDINGS['2m']; stem = cut(L, 'us'); }
    else { table = { sg: [null, ...ENDINGS['2m'].sg.slice(1, 5), null], pl: ENDINGS['2m'].pl }; stem = F(e, 'st') || L; }
  } else if (e.d === 3) {
    stem = F(e, 'st') || cut(F(e, 'gen'), 'is');
    table = e.g === 'n' ? ENDINGS[e.i ? '3ni' : '3n'] : ENDINGS[e.i ? '3i' : '3'];
  } else if (e.d === 4) { table = ENDINGS[4]; stem = cut(L, 'us'); }
  else if (e.d === '4n') { table = ENDINGS['4n']; stem = cut(L, 'u'); }
  else if (e.d === 5) { table = ENDINGS[5]; stem = cut(L, 'es'); }
  for (const n of ['sg', 'pl']) {
    if (e.plOnly && n === 'sg') continue;
    table[n].forEach((end, i) => {
      const c = CASES[i];
      if (end === null) add(asIs(nom), c, n);           // 3rd-decl nominative (and neuter acc/voc)
      else add(stem + end, c, n);
    });
  }
  if (e.d === 3 && e.i && e.g !== 'n') add(stem + 'īs', 'acc', 'pl');     // i-stems: fīnīs, turrīs
  if (e.plOnly) add(asIs(L), 'nom', 'pl');
  return out;
}

// ---------- adjectives (and participles, which decline like them) ----------
// a nominative that is the dictionary's own word comes in as asIs(); one that is built (amātus) takes the laws
function adj12(lemma, stem, mNom, extra) {
  const out = [];
  const push = (q, c, n, g) => { const f = fin(q); out.push({ form: norm(f), q: f, lemma, pos: 'adj', case: c, num: n, gen: g, ...extra }); };
  for (const n of ['sg', 'pl']) {
    ENDINGS['2m'][n].forEach((end, i) => push(i === 0 && n === 'sg' ? mNom : stem + end, CASES[i], n, 'm'));
    ENDINGS[1][n].forEach((end, i) => push(stem + end, CASES[i], n, 'f'));
    ENDINGS['2n'][n].forEach((end, i) => push(stem + end, CASES[i], n, 'n'));
  }
  return out;
}
function adj3(lemma, nomMF, nomN, stem, extra) {
  const out = [];
  const push = (q, c, n, g) => { const f = fin(q); out.push({ form: norm(f), q: f, lemma, pos: 'adj', case: c, num: n, gen: g, ...extra }); };
  for (const g of ['m', 'f', 'n']) {
    const neut = g === 'n';
    const sg = [neut ? nomN : nomMF, stem + 'is', stem + 'ī', neut ? nomN : stem + 'em', stem + 'ī', neut ? nomN : nomMF];
    const pl = neut ? [stem + 'ia', stem + 'ium', stem + 'ibus', stem + 'ia', stem + 'ibus', stem + 'ia']
                    : [stem + 'ēs', stem + 'ium', stem + 'ibus', stem + 'ēs', stem + 'ibus', stem + 'ēs'];
    sg.forEach((f, i) => push(f, CASES[i], 'sg', g));
    pl.forEach((f, i) => push(f, CASES[i], 'pl', g));
    push(stem + 'e', 'abl', 'sg', g); // participles used as nouns often take -e
    if (!neut) push(stem + 'īs', 'acc', 'pl', g);
  }
  return out;
}
export function adjForms(e) {
  if (e.d === 'fixed') return (F(e, 'forms') || [F(e, 'l')]).map(x => { const f = fin(asIs(x)); return { form: norm(f), q: f, lemma: e.l, pos: 'adj', case: 'any', num: e.num || 'pl', gen: 'any' }; });
  const L = F(e, 'l');
  const stem = e.d === 12 ? (F(e, 'st') || cut(L, 'us')) : cut(F(e, 'gen'), 'is');
  const out = e.d === 12 ? adj12(e.l, stem, asIs(L), {}) : adj3(e.l, asIs(L), asIs(F(e, 'n') || L), stem, {});
  // irregular degrees (lexicon: irreg): māior, māius, māximus; minor, minus, minimus
  if (e.irreg) {
    const I = e.irreg, R = asIs(prep(I.comp)), N = asIs(prep(I.compN)), S = asIs(prep(I.sup));
    const comp = (g, q, c, n) => { const f = fin(q); out.push({ form: norm(f), q: f, lemma: e.l, pos: 'adj', case: c, num: n, gen: g, degree: 'comp' }); };
    for (const g of ['m', 'f', 'n']) {
      const nom = g === 'n' ? N : R + 'or';
      [nom, R + 'ōris', R + 'ōrī', g === 'n' ? nom : R + 'ōrem', R + 'ōre', nom].forEach((f, i) => comp(g, f, CASES[i], 'sg'));
      (g === 'n' ? ['ōra', 'ōrum', 'ōribus', 'ōra', 'ōribus', 'ōra'] : ['ōrēs', 'ōrum', 'ōribus', 'ōrēs', 'ōribus', 'ōrēs']).forEach((x, i) => comp(g, R + x, CASES[i], 'pl'));
    }
    out.push(...adj12(e.l, S, S + 'us', { pos: 'adj', degree: 'sup' }));
    return out;
  }
  if (e.mod || e.noDegree) return out;
  // degrees (longior, longissimus; ācerrimus, facillimus) and the adverb (longē, fortiter)
  const comp = (g, q, c, n) => { const f = fin(q); out.push({ form: norm(f), q: f, lemma: e.l, pos: 'adj', case: c, num: n, gen: g, degree: 'comp' }); };
  for (const g of ['m', 'f', 'n']) {
    const nom = g === 'n' ? stem + 'ius' : stem + 'iōr';
    [nom, stem + 'iōris', stem + 'iōrī', g === 'n' ? nom : stem + 'iōrem', stem + 'iōre', nom].forEach((f, i) => comp(g, f, CASES[i], 'sg'));
    (g === 'n' ? ['iōra', 'iōrum', 'iōribus', 'iōra', 'iōribus', 'iōra'] : ['iōrēs', 'iōrum', 'iōribus', 'iōrēs', 'iōribus', 'iōrēs']).forEach((x, i) => comp(g, stem + x, CASES[i], 'pl'));
  }
  const sup = ends(L, 'er') ? L + 'rim' : /(fac|simil|difficil|dissimil|gracil|humil)is$/.test(norm(L)) ? stem + 'lim' : stem + 'issim';
  out.push(...adj12(e.l, sup, sup + 'us', { pos: 'adj', degree: 'sup' }));
  const adv = (q, extra = {}) => { const f = fin(q); out.push({ form: norm(f), q: f, lemma: e.l, pos: 'adv', role: null, ...extra }); };
  adv(e.d === 12 ? stem + 'ē' : (ends(stem, 'nt') ? stem + 'er' : stem + 'iter')); adv(stem + 'ius', { degree: 'comp' }); adv(sup + 'ē', { degree: 'sup' });
  return out;
}

// ---------- verbs ----------
const SUM = [
  ['sum', 'ind', 1, 'sg'], ['es', 'ind', 2, 'sg'], ['est', 'ind', 3, 'sg'], ['sumus', 'ind', 1, 'pl'], ['estis', 'ind', 2, 'pl'], ['sunt', 'ind', 3, 'pl'],
  ['sim', 'subj', 1, 'sg'], ['sīs', 'subj', 2, 'sg'], ['sit', 'subj', 3, 'sg'], ['sīmus', 'subj', 1, 'pl'], ['sint', 'subj', 3, 'pl'],
  ['es', 'imp', 2, 'sg'], ['este', 'imp', 2, 'pl'], ['estō', 'imp', 3, 'sg'], ['suntō', 'imp', 3, 'pl'],
  ['erit', 'ind', 3, 'sg', 'fut'], ['erunt', 'ind', 3, 'pl', 'fut'], ['erat', 'ind', 3, 'sg', 'impf'], ['fuit', 'ind', 3, 'sg', 'perf'], ['fuērunt', 'ind', 3, 'pl', 'perf'],
  ['esse', 'inf', 0, null], ['fīat', 'subj', 3, 'sg'], // fiat handled by fio too
];
['eram', 'erās', 'erat', 'erāmus', 'erātis', 'erant'].forEach((f, i) => SUM.splice(-1, 0, [f, 'ind', i % 3 + 1, i < 3 ? 'sg' : 'pl', 'impf']));
['erō', 'eris', 'erit', 'erimus', 'eritis', 'erunt'].forEach((f, i) => SUM.splice(-1, 0, [f, 'ind', i % 3 + 1, i < 3 ? 'sg' : 'pl', 'fut']));
['essem', 'essēs', 'esset', 'essēmus', 'essētis', 'essent', 'forem', 'forēs', 'foret', 'forēmus', 'forētis', 'forent'].forEach((f, i) => SUM.splice(-1, 0, [f, 'subj', i % 3 + 1, i % 6 < 3 ? 'sg' : 'pl', 'impf']));
SUM.splice(-1, 0, ['sītis', 'subj', 2, 'pl'], ['fore', 'inf', 0, null, 'fut'], ['futūrus', 'part', 0, 'sg', 'fut']);
SUM.splice(-1, 0, ['fuēre', 'ind', 3, 'pl', 'perf']);
for (const [ends_, mood, t] of [[['ī', 'istī', 'it', 'imus', 'istis', 'ērunt'], 'ind', 'perf'], [['eram', 'erās', 'erat', 'erāmus', 'erātis', 'erant'], 'ind', 'plup'], [['erō', 'eris', 'erit', 'erimus', 'eritis', 'erint'], 'ind', 'futp'], [['erim', 'erīs', 'erit', 'erīmus', 'erītis', 'erint'], 'subj', 'perf'], [['issem', 'issēs', 'isset', 'issēmus', 'issētis', 'issent'], 'subj', 'plup']])
  ends_.forEach((x, i) => SUM.splice(-1, 0, ['fu' + x, mood, i % 3 + 1, i < 3 ? 'sg' : 'pl', t]));
SUM.splice(-1, 0, ['fuisse', 'inf', 0, null, 'perf']);
const FIO = [
  ['fīō', 'ind', 1, 'sg'], ['fīs', 'ind', 2, 'sg'], ['fīmus', 'ind', 1, 'pl'], ['fītis', 'ind', 2, 'pl'],
  ['fīēbam', 'ind', 1, 'sg', 'impf'], ['fīēbat', 'ind', 3, 'sg', 'impf'], ['fīēbant', 'ind', 3, 'pl', 'impf'], ['fīam', 'subj', 1, 'sg'], ['fīāmus', 'subj', 1, 'pl'],
  ['fierem', 'subj', 1, 'sg', 'impf'], ['fieret', 'subj', 3, 'sg', 'impf'], ['fierent', 'subj', 3, 'pl', 'impf'], ['fīent', 'ind', 3, 'pl', 'fut'],
  ['fit', 'ind', 3, 'sg'], ['fīunt', 'ind', 3, 'pl'], ['fīat', 'subj', 3, 'sg'], ['fīant', 'subj', 3, 'pl'], ['fī', 'imp', 2, 'sg'], ['fīte', 'imp', 2, 'pl'], ['fierī', 'inf', 0, null], ['fīet', 'ind', 3, 'sg', 'fut'], ['factum', 'part', 0, null],
];

export function verbForms(e) {
  const out = [];
  const add = (q, mood, person, num, voice = 'act', tense = 'pres', extra = {}) => {
    if (!q) return;
    const f = fin(q);
    out.push({ form: norm(f), q: /^(.*d)ă(s?)$/.test(f) && /do$/.test(bareLemma(e.l)) && (mood === 'imp' || f.endsWith('s')) ? f.replace(/ă(s?)$/, 'ā$1') : f, lemma: e.l, pos: 'verb', mood, person, num, voice: e.dep ? 'act' : voice, morphVoice: voice, tense, ...extra });
  };
  if (e.c === 'sum') { SUM.slice(0, -1).forEach(([f, m, p, n, t]) => add(asIs(f), m, p, n, 'act', t || 'pres')); return out; }
  if (e.c === 'fio') {
    FIO.forEach(([f, m, p, n, t]) => add(asIs(f), m, p, n, 'act', t || 'pres'));
    out.push(...adj12(e.l, 'fact', 'factus', { pos: 'part', partType: 'perf', verb: e.l }));
    return out;
  }
  if (IRREGULAR[e.c]) return IRREGULAR[e.c](e, add, out);
  const [, inf, perf, sup] = F(e, 'pp');
  const c = e.c;
  let s; // present stem with its theme vowel, long where Latin makes it long
  if (c === 1) s = cutAny(inf, ['are', 'ari'], 'ā');
  else if (c === 2) s = cutAny(inf, ['ere', 'eri'], 'ē');
  else if (c === 4) s = cutAny(inf, ['ire', 'iri'], 'ī');
  else if (c === 3 || c === '3io') s = cut(cut(inf, 'ere'), 'i'); // consonant stem
  if (bareLemma(e.l) === 'do' || /^(circum|re|super|vendi|pessum|venum)do$/.test(bareLemma(e.l))) s = s.slice(0, -1) + 'ă';   // dō: dare, damus, dabam (but dās, dā)
  const io = c === '3io';
  const b = /[aei]$/.test(norm(s)) ? s.slice(0, -1) : s; // bare root for conj 1
  const act = !e.dep, pas = true;
  const presAct = {
    1: [b + 'ō', s + 's', s + 't', s + 'mus', s + 'tis', s + 'nt'],
    2: [s + 'ō', s + 's', s + 't', s + 'mus', s + 'tis', s + 'nt'],
    3: [s + 'ō', s + 'is', s + 'it', s + 'imus', s + 'itis', s + 'unt'],
    '3io': [s + 'iō', s + 'is', s + 'it', s + 'imus', s + 'itis', s + 'iunt'],
    4: [s + 'ō', s + 's', s + 't', s + 'mus', s + 'tis', s + 'unt'],
  }[c];
  const presPas = {
    1: [b + 'or', s + 'ris', s + 'tur', s + 'mur', s + 'minī', s + 'ntur'],
    2: [s + 'or', s + 'ris', s + 'tur', s + 'mur', s + 'minī', s + 'ntur'],
    3: [s + 'or', s + 'eris', s + 'itur', s + 'imur', s + 'iminī', s + 'untur'],
    '3io': [s + 'ior', s + 'eris', s + 'itur', s + 'imur', s + 'iminī', s + 'iuntur'],
    4: [s + 'or', s + 'ris', s + 'tur', s + 'mur', s + 'minī', s + 'untur'],
  }[c];
  const subjStem = { 1: b + 'ē', 2: s + 'ā', 3: s + 'ā', '3io': s + 'iā', 4: s + 'ā' }[c];
  const P = [[1, 'sg'], [2, 'sg'], [3, 'sg'], [1, 'pl'], [2, 'pl'], [3, 'pl']];
  const infAct = { 1: s + 're', 2: s + 're', 3: s + 'ere', '3io': s + 'ere', 4: s + 're' }[c];
  const pinf = { 1: s + 'rī', 2: s + 'rī', 3: s + 'ī', '3io': s + 'ī', 4: s + 'rī' }[c];
  if (act) {
    presAct.forEach((f, i) => add(f, 'ind', ...P[i], 'act'));
    ['m', 's', 't', 'mus', 'tis', 'nt'].forEach((end, i) => add(subjStem + end, 'subj', ...P[i], 'act'));
    const impSg = { 1: s, 2: s, 3: s + 'e', '3io': s + 'e', 4: s }[c];
    const impPl = { 1: s + 'te', 2: s + 'te', 3: s + 'ite', '3io': s + 'ite', 4: s + 'te' }[c];
    add(impSg, 'imp', 2, 'sg', 'act'); add(impPl, 'imp', 2, 'pl', 'act');
    // the short imperatives: fac, dīc, dūc (and their compounds: effice keeps the long form)
    const short = { facio: 'fac', dico: 'dīc', duco: 'dūc' }[bareLemma(e.l)];
    if (short) add(asIs(short), 'imp', 2, 'sg', 'act');
    const impFut = { 1: s + 'tō', 2: s + 'tō', 3: s + 'itō', '3io': s + 'itō', 4: s + 'tō' }[c];
    add(impFut, 'imp', 3, 'sg', 'act');
    add(infAct, 'inf', 0, null, 'act');
    const fut = (c === 1 || c === 2) ? [s + 'bit', s + 'bunt'] : io ? [s + 'iet', s + 'ient'] : [s + 'et', s + 'ent'];
    add(fut[0], 'ind', 3, 'sg', 'act', 'fut'); add(fut[1], 'ind', 3, 'pl', 'act', 'fut');
    if (perf) { const ps = cut(perf, 'i'); add(ps + 'it', 'ind', 3, 'sg', 'act', 'perf'); add(ps + 'ērunt', 'ind', 3, 'pl', 'act', 'perf'); add(ps + 'ī', 'ind', 1, 'sg', 'act', 'perf'); }
    // present participle
    const ppStem = { 1: s + 'nt', 2: s + 'nt', 3: s + 'ēnt', '3io': s + 'iēnt', 4: s + 'ēnt' }[c];
    out.push(...adj3(e.l, ppStem.replace(/nt$/, 'ns'), ppStem.replace(/nt$/, 'ns'), ppStem, { pos: 'part', partType: 'pres', verb: e.l }));
  } else add(pinf, 'inf', 0, null, 'act');
  if (pas && !(e.intr && !e.dep)) {
    presPas.forEach((f, i) => add(f, 'ind', ...P[i], 'pas'));
    ['r', 'ris', 'tur', 'mur', 'minī', 'ntur'].forEach((end, i) => add(subjStem + end, 'subj', ...P[i], 'pas'));
    add(pinf, 'inf', 0, null, 'pas');
    const impSgP = { 1: s + 're', 2: s + 're', 3: s + 'ere', '3io': s + 'ere', 4: s + 're' }[c];
    add(impSgP, 'imp', 2, 'sg', 'pas'); add(presPas[4], 'imp', 2, 'pl', 'pas');
    const futP = (c === 1 || c === 2) ? [s + 'bitur', s + 'buntur'] : io ? [s + 'iētur', s + 'ientur'] : [s + 'ētur', s + 'entur'];
    add(futP[0], 'ind', 3, 'sg', 'pas', 'fut'); add(futP[1], 'ind', 3, 'pl', 'pas', 'fut');
    if (e.dep) {
      const ppStem = { 1: s + 'nt', 2: s + 'nt', 3: s + 'ēnt', '3io': s + 'iēnt', 4: s + 'ēnt' }[c];
      out.push(...adj3(e.l, ppStem.replace(/nt$/, 'ns'), ppStem.replace(/nt$/, 'ns'), ppStem, { pos: 'part', partType: 'pres', verb: e.l }));
    }
  }
  if (sup) {
    const st = cut(sup, 'um');
    out.push(...adj12(e.l, st, st + 'us', { pos: 'part', partType: 'perf', verb: e.l }));
  }
  moreTenses(e, add, out, {
    act, pas: pas && !(e.intr && !e.dep),
    impf: { 1: s + 'bā', 2: s + 'bā', 3: s + 'ēbā', '3io': s + 'iēbā', 4: s + 'ēbā' }[c],
    fut: (c === 1 || c === 2) ? ['bi', s] : ['e', { 3: s, '3io': s + 'i', 4: s }[c]],
    subjImpf: infAct.slice(0, -1) + 'ē', perf: perf && cut(perf, 'i'), sup: sup && cut(sup, 'um'),
    gerund: { 1: s + 'nd', 2: s + 'nd', 3: s + 'ēnd', '3io': s + 'iēnd', 4: s + 'ēnd' }[c],
  });
  return out;
}

// the rest of a verb's paradigm: imperfect, future, imperfect subjunctive, the whole perfect system,
// gerund and gerundive, future participle (Pliny writes all of them; a spell may too)
const A6 = ['m', 's', 't', 'mus', 'tis', 'nt'], PS6 = ['r', 'ris', 'tur', 'mur', 'minī', 'ntur'];
function bareLemma(l) { return norm(String(l)).replace(/[²³⁴⁵⁶⁷⁸⁹]/g, ''); }
function moreTenses(e, add, out, o) {
  const six = (stem, ends_, mood, voice, tense) => ends_.forEach((x, i) => add(stem + x, mood, ...P6[i], voice, tense));
  if (o.impf) { if (o.act) six(o.impf, A6, 'ind', 'act', 'impf'); if (o.pas) six(o.impf, PS6, 'ind', 'pas', 'impf'); }
  if (o.fut) {
    const [kind, st] = o.fut;
    if (kind === 'bi') {
      if (o.act) ['bō', 'bis', 'bit', 'bimus', 'bitis', 'bunt'].forEach((x, i) => add(st + x, 'ind', ...P6[i], 'act', 'fut'));
      if (o.pas) ['bor', 'beris', 'bitur', 'bimur', 'biminī', 'buntur'].forEach((x, i) => add(st + x, 'ind', ...P6[i], 'pas', 'fut'));
    } else {
      if (o.act) ['am', 'ēs', 'et', 'ēmus', 'ētis', 'ent'].forEach((x, i) => add(st + x, 'ind', ...P6[i], 'act', 'fut'));
      if (o.pas) ['ar', 'ēris', 'ētur', 'ēmur', 'ēminī', 'entur'].forEach((x, i) => add(st + x, 'ind', ...P6[i], 'pas', 'fut'));
    }
  }
  if (o.subjImpf) { if (o.act) six(o.subjImpf, A6, 'subj', 'act', 'impf'); if (o.pas) six(o.subjImpf, PS6, 'subj', 'pas', 'impf'); }
  if (o.perf && o.act !== false) perfectSystem(add, o.perf);
  if (o.sup) out.push(...adj12(e.l, o.sup + 'ūr', o.sup + 'ūrus', { pos: 'part', partType: 'fut', verb: e.l }));
  if (o.gerund) out.push(...adj12(e.l, o.gerund, o.gerund + 'us', { pos: 'part', partType: 'gerundive', verb: e.l }));
}
function perfectSystem(add, ps) {
  const T = (ends_, mood, tense) => ends_.forEach((x, i) => add(ps + x, mood, ...P6[i], 'act', tense));
  T(['ī', 'istī', 'it', 'imus', 'istis', 'ērunt'], 'ind', 'perf'); add(ps + 'ēre', 'ind', 3, 'pl', 'act', 'perf');
  T(['eram', 'erās', 'erat', 'erāmus', 'erātis', 'erant'], 'ind', 'plup');
  T(['erō', 'eris', 'erit', 'erimus', 'eritis', 'erint'], 'ind', 'futp');
  T(['erim', 'erīs', 'erit', 'erīmus', 'erītis', 'erint'], 'subj', 'perf');
  T(['issem', 'issēs', 'isset', 'issēmus', 'issētis', 'issent'], 'subj', 'plup');
  add(ps + 'isse', 'inf', 0, null, 'act', 'perf');
  // syncopated perfects: amāstī, amārunt, nōsse; dēsiit, petiit
  if (/[aeo]u$/.test(norm(ps))) { const q = ps.slice(0, -1); [['stī', 'ind', 2, 'sg', 'perf'], ['stis', 'ind', 2, 'pl', 'perf'], ['runt', 'ind', 3, 'pl', 'perf'], ['ram', 'ind', 1, 'sg', 'plup'], ['rat', 'ind', 3, 'sg', 'plup'], ['rant', 'ind', 3, 'pl', 'plup'], ['rit', 'subj', 3, 'sg', 'perf'], ['rint', 'subj', 3, 'pl', 'perf'], ['ssem', 'subj', 1, 'sg', 'plup'], ['sset', 'subj', 3, 'sg', 'plup'], ['ssent', 'subj', 3, 'pl', 'plup'], ['sse', 'inf', 0, null, 'perf']].forEach(([x, m, p, n, t]) => add(q + x, m, p, n, 'act', t)); }
  if (/iu$/.test(norm(ps))) { const q = ps.slice(0, -1); [['ī', 'ind', 1, 'sg', 'perf'], ['it', 'ind', 3, 'sg', 'perf'], ['istī', 'ind', 2, 'sg', 'perf'], ['ērunt', 'ind', 3, 'pl', 'perf'], ['erat', 'ind', 3, 'sg', 'plup'], ['isse', 'inf', 0, null, 'perf'], ['sse', 'inf', 0, null, 'perf'], ['sset', 'subj', 3, 'sg', 'plup']].forEach(([x, m, p, n, t]) => add(q + x, m, p, n, 'act', t)); }
}

// ---------- irregular verbs (eo, fero, the compounds of sum, volo/nolo/malo) ----------
// Each takes Whitaker's stems: e.st = [present, infinitive, perfect, supine].
const P6 = [[1, 'sg'], [2, 'sg'], [3, 'sg'], [1, 'pl'], [2, 'pl'], [3, 'pl']];
const many = (add, forms, mood, voice, tense = 'pres') => forms.forEach((f, i) => f && add(f, mood, ...P6[i], voice, tense));
function perfAndSupine(e, add, out, perf, sup) {
  if (perf) perfectSystem(add, perf);
  if (sup) { out.push(...adj12(e.l, sup, sup + 'us', { pos: 'part', partType: 'perf', verb: e.l })); out.push(...adj12(e.l, sup + 'ūr', sup + 'ūrus', { pos: 'part', partType: 'fut', verb: e.l })); }
}
const IRREGULAR = {
  // eo and its compounds: ab-eo, ex-eo, trans-eo ...
  eo(e, add, out) {
    const [s1, , s3, s4] = F(e, 'st'), P = cut(s1, 'e');
    many(add, [P + 'eō', P + 'īs', P + 'it', P + 'īmus', P + 'ītis', P + 'eunt'], 'ind', 'act');
    many(add, [P + 'eam', P + 'eās', P + 'eat', P + 'eāmus', P + 'eātis', P + 'eant'], 'subj', 'act');
    add(P + 'ī', 'imp', 2, 'sg'); add(P + 'īte', 'imp', 2, 'pl'); add(P + 'ītō', 'imp', 3, 'sg'); add(P + 'īre', 'inf', 0, null);
    add(P + 'ībit', 'ind', 3, 'sg', 'act', 'fut'); add(P + 'ībunt', 'ind', 3, 'pl', 'act', 'fut');
    add(P + 'iit', 'ind', 3, 'sg', 'act', 'perf'); add(P + 'iērunt', 'ind', 3, 'pl', 'act', 'perf');
    if (!e.intr) { many(add, [P + 'eor', P + 'īris', P + 'ītur', P + 'īmur', P + 'īminī', P + 'euntur'], 'ind', 'pas'); add(P + 'eātur', 'subj', 3, 'sg', 'pas'); add(P + 'eantur', 'subj', 3, 'pl', 'pas'); add(P + 'īrī', 'inf', 0, null, 'pas'); }
    out.push(...adj3(e.l, P + 'iēns', P + 'iēns', P + 'eunt', { pos: 'part', partType: 'pres', verb: e.l }));
    moreTenses(e, add, out, { act: true, pas: !e.intr, impf: P + 'ībā', fut: ['bi', P + 'ī'], subjImpf: P + 'īrē', gerund: P + 'eund' });
    perfectSystem(add, P + 'i'); add(P + 'īsse', 'inf', 0, null, 'act', 'perf');   // contracted: abiī, abiit, abīsse
    perfAndSupine(e, add, out, s3, s4);
    return out;
  },
  // fero and its compounds: af-fero, au-fero, trans-fero ...
  fero(e, add, out) {
    const [X, , s3, s4] = F(e, 'st');
    many(add, [X + 'ō', X + 's', X + 't', X + 'imus', X + 'tis', X + 'unt'], 'ind', 'act');
    many(add, [X + 'am', X + 'ās', X + 'at', X + 'āmus', X + 'ātis', X + 'ant'], 'subj', 'act');
    add(X, 'imp', 2, 'sg'); add(X + 'te', 'imp', 2, 'pl'); add(X + 'tō', 'imp', 3, 'sg'); add(X + 're', 'inf', 0, null);
    add(X + 'et', 'ind', 3, 'sg', 'act', 'fut'); add(X + 'ent', 'ind', 3, 'pl', 'act', 'fut');
    many(add, [X + 'or', X + 'ris', X + 'tur', X + 'imur', X + 'iminī', X + 'untur'], 'ind', 'pas');
    many(add, [X + 'ar', X + 'āris', X + 'ātur', X + 'āmur', X + 'āminī', X + 'antur'], 'subj', 'pas');
    add(X + 'rī', 'inf', 0, null, 'pas'); add(X + 'ētur', 'ind', 3, 'sg', 'pas', 'fut'); add(X + 'entur', 'ind', 3, 'pl', 'pas', 'fut');
    out.push(...adj3(e.l, X + 'ēns', X + 'ēns', X + 'ēnt', { pos: 'part', partType: 'pres', verb: e.l }));
    moreTenses(e, add, out, { act: true, pas: true, impf: X + 'ēbā', fut: ['e', X], subjImpf: X + 'rē', gerund: X + 'ēnd' });
    perfAndSupine(e, add, out, s3, s4);
    return out;
  },
  // compounds of sum: ab-sum, ad-sum, pro-sum, possum ...
  sumc(e, add, out) {
    const [S, V, s3] = F(e, 'st'), pot = norm(S) === 'poss';
    many(add, [S + 'um', V + 'es', V + 'est', S + 'umus', V + 'estis', S + 'unt'], 'ind', 'act');
    many(add, [S + 'im', S + 'īs', S + 'it', S + 'īmus', S + 'ītis', S + 'int'], 'subj', 'act');
    add(pot ? S + 'e' : V + 'esse', 'inf', 0, null);
    add(V + 'erit', 'ind', 3, 'sg', 'act', 'fut'); add(V + 'erunt', 'ind', 3, 'pl', 'act', 'fut');
    add(V + 'erat', 'ind', 3, 'sg', 'act', 'impf'); add(V + 'erant', 'ind', 3, 'pl', 'act', 'impf');
    if (!pot) { add(V + 'es', 'imp', 2, 'sg'); add(V + 'este', 'imp', 2, 'pl'); }
    ['eram', 'erās', 'erat', 'erāmus', 'erātis', 'erant'].forEach((x, i) => add(V + x, 'ind', ...P6[i], 'act', 'impf'));
    ['erō', 'eris', 'erit', 'erimus', 'eritis', 'erunt'].forEach((x, i) => add(V + x, 'ind', ...P6[i], 'act', 'fut'));
    A6.forEach((x, i) => add((pot ? S + 'ē' : V + 'essē') + x, 'subj', ...P6[i], 'act', 'impf'));
    const pp = pot ? V : S;
    if (pot || /s$/.test(norm(S))) out.push(...adj3(e.l, pp + 'ēns', pp + 'ēns', pp + 'ēnt', { pos: 'part', partType: 'pres', verb: e.l }));
    perfAndSupine(e, add, out, s3, null);
    return out;
  },
  volo(e, add, out) { return wish(e, add, out, ['volō', 'vīs', 'vult', 'volumus', 'vultis', 'volunt'], 'vel', 'velle', 'volu', 'volēnt'); },
  nolo(e, add, out) { wish(e, add, out, ['nōlō', 'non vis', 'non vult', 'nōlumus', 'non vultis', 'nōlunt'], 'nōl', 'nōlle', 'nōlu', 'nōlēnt'); add('nōlī', 'imp', 2, 'sg'); add('nōlīte', 'imp', 2, 'pl'); return out; },
  malo(e, add, out) { return wish(e, add, out, ['mālō', 'māvīs', 'māvult', 'mālumus', 'māvultis', 'mālunt'], 'māl', 'mālle', 'mālu', null); },
};
function wish(e, add, out, pres, subj, inf, perf, part) {
  many(add, pres.map(f => f.includes(' ') ? null : f), 'ind', 'act');
  many(add, ['im', 'īs', 'it', 'īmus', 'ītis', 'int'].map(x => subj + x), 'subj', 'act');
  add(inf, 'inf', 0, null);
  const r = pres[0].slice(0, -1);
  moreTenses(e, add, out, { act: true, impf: r + 'ēbā', fut: ['e', r], subjImpf: inf.slice(0, -1) + 'ē' });
  perfAndSupine(e, add, out, perf, null);
  if (part) out.push(...adj3(e.l, part.replace(/nt$/, 'ns'), part.replace(/nt$/, 'ns'), part, { pos: 'part', partType: 'pres', verb: e.l }));
  return out;
}

// ---------- pronouns (Whitaker keeps their paradigms apart from his dictionary; these are the classical ones) ----------
const CASE6 = ['nom', 'gen', 'dat', 'acc', 'abl'];
const PRON = {
  // lemma: [person, { m: [sg nom gen dat acc abl, pl ...], f: [...], n: [...] }]  (a plain vowel is short)
  is: { m: 'is eius eī eum eō iī eōrum eīs eōs eīs', f: 'ea eius eī eam eā eae eārum eīs eās eīs', n: 'id eius eī id eō ea eōrum eīs ea eīs' },
  hic: { m: 'hic huius huic hunc hōc hī hōrum hīs hōs hīs', f: 'haec huius huic hanc hāc hae hārum hīs hās hīs', n: 'hoc huius huic hoc hōc haec hōrum hīs haec hīs' },
  ille: { m: 'ille illīus illī illum illō illī illōrum illīs illōs illīs', f: 'illa illīus illī illam illā illae illārum illīs illās illīs', n: 'illud illīus illī illud illō illa illōrum illīs illa illīs' },
  iste: { m: 'iste istīus istī istum istō istī istōrum istīs istōs istīs', f: 'ista istīus istī istam istā istae istārum istīs istās istīs', n: 'istud istīus istī istud istō ista istōrum istīs ista istīs' },
  ipse: { m: 'ipse ipsīus ipsī ipsum ipsō ipsī ipsōrum ipsīs ipsōs ipsīs', f: 'ipsa ipsīus ipsī ipsam ipsā ipsae ipsārum ipsīs ipsās ipsīs', n: 'ipsum ipsīus ipsī ipsum ipsō ipsa ipsōrum ipsīs ipsa ipsīs' },
  idem: { m: 'īdem eiusdem eīdem eundem eōdem iīdem eōrundem eīsdem eōsdem eīsdem', f: 'eadem eiusdem eīdem eandem eādem eaedem eārundem eīsdem eāsdem eīsdem', n: 'idem eiusdem eīdem idem eōdem eadem eōrundem eīsdem eadem eīsdem' },
  qui: { m: 'quī cuius cui quem quō quī quōrum quibus quōs quibus', f: 'quae cuius cui quam quā quae quārum quibus quās quibus', n: 'quod cuius cui quod quō quae quōrum quibus quae quibus' },
  quis: { m: 'quis cuius cui quem quō quī quōrum quibus quōs quibus', f: 'quis cuius cui quam quā quae quārum quibus quās quibus', n: 'quid cuius cui quid quō quae quōrum quibus quae quibus' },
  aliquis: { m: 'aliquis alicuius alicui aliquem aliquō aliquī aliquōrum aliquibus aliquōs aliquibus', f: 'aliqua alicuius alicui aliquam aliquā aliquae aliquārum aliquibus aliquās aliquibus', n: 'aliquid alicuius alicui aliquid aliquō aliqua aliquōrum aliquibus aliqua aliquibus' },
  quisque: { m: 'quisque cuiusque cuique quemque quōque quīque quōrumque quibusque quōsque quibusque', f: 'quaeque cuiusque cuique quamque quāque quaeque quārumque quibusque quāsque quibusque', n: 'quidque cuiusque cuique quidque quōque quaeque quōrumque quibusque quaeque quibusque' },
  quidam: { m: 'quīdam cuiusdam cuidam quendam quōdam quīdam quōrundam quibusdam quōsdam quibusdam', f: 'quaedam cuiusdam cuidam quandam quādam quaedam quārundam quibusdam quāsdam quibusdam', n: 'quoddam cuiusdam cuidam quoddam quōdam quaedam quōrundam quibusdam quaedam quibusdam' },
  alius: { m: 'alius alterīus aliī alium aliō aliī aliōrum aliīs aliōs aliīs', f: 'alia alterīus aliī aliam aliā aliae aliārum aliīs aliās aliīs', n: 'aliud alterīus aliī aliud aliō alia aliōrum aliīs alia aliīs' },
  quicumque: { m: 'quīcumque cuiuscumque cuicumque quemcumque quōcumque quīcumque quōrumcumque quibuscumque quōscumque quibuscumque', f: 'quaecumque cuiuscumque cuicumque quamcumque quācumque quaecumque quārumcumque quibuscumque quāscumque quibuscumque', n: 'quodcumque cuiuscumque cuicumque quodcumque quōcumque quaecumque quōrumcumque quibuscumque quaecumque quibuscumque' },
  quisquam: { m: 'quisquam cuiusquam cuiquam quemquam quōquam - - - - -', f: 'quisquam cuiusquam cuiquam quemquam quōquam - - - - -', n: 'quicquam cuiusquam cuiquam quicquam quōquam - - - - -' },
  quisquis: { m: 'quisquis - - quemquem quōquō - - - - -', f: 'quisquis - - quemquem quōquō - - - - -', n: 'quicquid - - quicquid quōquō - - - - -' },
  quidquid: { n: 'quidquid - - quidquid - - - - - -', m: '- - - - - - - - - -', f: '- - - - - - - - - -' },
  quidquam: { n: 'quidquam - - quidquam - - - - - -', m: '- - - - - - - - - -', f: '- - - - - - - - - -' },
  ii: { m: '- - - - - iī iīs iīs iīs iīs', f: '- - - - - - iīs iīs - iīs', n: '- - - - - - - iīs - iīs' },
  plerique: { m: '- - - - - plērīque plērōrumque plērīsque plērōsque plērīsque', f: '- - - - - plēraeque plērārumque plērīsque plērāsque plērīsque', n: '- - - - - plēraque plērōrumque plērīsque plēraque plērīsque' },
  nos: { c: 'nōs nostrum nōbīs nōs nōbīs', person: 1, plOnly: true },
  vos: { c: 'vōs vestrum vōbīs vōs vōbīs', person: 2, plOnly: true },
  sui: { c: '- suī sibi sē sē', person: 3 },
};
export function pronounForms() {
  const out = [];
  for (const [l, t] of Object.entries(PRON)) {
    const push = (f, c, num, gen) => { if (f && f !== '-') { const q = fin(asIs(f)); out.push({ form: norm(q), q, lemma: l, pos: 'pron', person: t.person || 3, case: c, num, gen, wide: true }); } };
    if (t.c) { t.c.split(' ').forEach((f, i) => push(f, CASE6[i], t.plOnly ? 'pl' : 'sg', null)); continue; }
    for (const g of ['m', 'f', 'n']) t[g].split(' ').forEach((f, i) => push(f, CASE6[i % 5], i < 5 ? 'sg' : 'pl', g));
  }
  return out;
}
/** A word written out with its quantities (a plain vowel short), as the reading of an uninflected word. */
export const quant = (s) => fin(asIs(s));

// ---------- the dictionary ----------
/** A name's singular forms, by its ending: -us (2nd declension, masculine), -a (1st, feminine), -um (2nd, neuter). */
const NAME_FORMS = new Map();
export function nameForms(name) {
  if (NAME_FORMS.has(name)) return NAME_FORMS.get(name);
  const b = String(name).toLowerCase(), e = /us$/.test(b) ? { d: 2, g: 'm' } : /a$/.test(b) ? { d: 1, g: 'f' } : /um$/.test(b) ? { d: 2, g: 'n' } : null;
  const out = e ? nounForms({ l: b, ...e }).filter(r => r.num === 'sg') : [];
  NAME_FORMS.set(name, out);
  return out;
}
/** A player's name must end in -us or -a: a noun of the second or the first declension. */
/** The sex of the one a name names: the gender it is declined in (Durza, first declension, feminine; Bromus masculine). */
export const nameSex = (name) => /a$/i.test(name) ? 'f' : /us$/i.test(name) ? 'm' : null;
export const nameDeclension = (name) => /us$/i.test(name) ? 2 : /a$/i.test(name) ? 1 : 0;
// the quantity of a prefix, where it is fixed: ē-, ā-, dē-, dī- are long; ex-, ab-, ad-, re- short
const PREFIX_Q = { e: 'ē', a: 'ā', de: 'dē', di: 'dī', ex: 'ĕx', ab: 'ăb', abs: 'ăbs', ad: 'ăd', ob: 'ŏb', per: 'pĕr', sub: 'sŭb', re: 'rĕ', dis: 'dĭs' };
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
    const PQ = src.particles?.q || {};
    const H = (a) => this.hand.add(a.q || !PQ[a.form] ? a : { ...a, q: PQ[a.form] });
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
    // "mē", "tē" are ablative too ("ā mē", "ā tē"); "nōbīs" ablative as well as dative
    [['me', 'ego', 1], ['te', 'tu', 2]].forEach(([w, l, person]) => H({ form: w, lemma: l, pos: 'pron', person, case: 'abl', num: 'sg' }));
    if (P.self.nobis) H({ form: 'nobis', lemma: 'ego', pos: 'pron', person: 1, case: 'abl', num: 'sg' });
    P.demonstr.forEach(w => H({ form: w, lemma: 'is', pos: 'dem' }));
    // the wider vocabulary (Whitaker's dictionary over Pliny): it never overrides a hand-made entry,
    // and a form the hand-made lexicon has keeps only the hand-made readings
    if (src.extra) {
      const M = (a) => { if (!this.hand.map.has(a.form)) this.more.add(a.q || !PQ[a.form] || !['conj', 'prep', 'adv'].includes(a.pos) ? a : { ...a, q: PQ[a.form] }); };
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
      for (const [f, l, person, num] of [['mēcum', 'ego', 1, 'sg'], ['tēcum', 'tu', 2, 'sg'], ['sēcum', 'sui', 3, 'sg'], ['nōbīscum', 'nos', 1, 'pl'], ['vōbīscum', 'vos', 2, 'pl'], ['quōcum', 'qui', 3, 'sg'], ['quibuscum', 'qui', 3, 'pl']])
        M({ form: norm(f), q: quant(f), lemma: l, pos: 'pron', person, case: 'abl', num, with: true });
      // defective verbs of saying
      for (const [l, fs] of [['aio', 'aio ais ait - - aiunt'], ['inquam', 'inquam inquis inquit inquimus inquitis inquiunt']]) {
        this.entries.set(l, { l, kind: 'verb', wide: true, intr: true, gloss: 'say' });
        fs.split(' ').forEach((f, i) => f !== '-' && M({ form: f, q: quant(f), lemma: l, pos: 'verb', mood: 'ind', person: i % 3 + 1, num: i < 3 ? 'sg' : 'pl', voice: 'act', morphVoice: 'act', tense: 'pres' }));
      }
      // (a compound verb's act, de-fluo flowing as fluo does, was settled with the rest: tools/assign_meanings.mjs)
      // a preposition that is a hand-made adverb too ("prope", "suprā", "post") keeps both readings
      for (const [w, gov] of src.extra.prepositions || []) { const a = { form: norm(w), lemma: w, pos: 'prep', governs: gov, role: null }; if (this.hand.map.has(a.form) && !this.hand.map.get(a.form).some(x => x.pos === 'prep' && x.governs === gov)) H(a); else M(a); }
      for (const w of src.extra.conjunctions || []) M({ form: norm(w), lemma: w, pos: 'conj' });
      for (const e of src.extra.adverbs || []) { const f = norm(e.l); if (!this.hand.map.has(f) && !this.entries.has(e.l)) { this.entries.set(e.l, { ...e, kind: 'adv', wide: true }); this.more.add({ form: f, lemma: e.l, pos: 'adv', role: null }); } }
    }
    if (src.defs) this.applyDefs(src.defs);
    // "omnis": every one of them (in sight); it picks out no quality, it widens the choice to all
    const om = this.entries.get('omnis'); if (om) { om.mod = 'all'; delete om.quality; }
  }
  /** The magic's own dictionary (data/definitiones.json) decides what every word does: a verb's act (and the other
   *  ways it may happen), a noun's place in the world, an adjective's state. A word it does not define means nothing
   *  to the magic: its old English-derived meaning is dropped, and a spell that leans on it fizzles. */
  applyDefs(D) {
    this.D = D;
    const B = (l) => norm(String(l)).replace(/[²³⁴⁵⁶⁷⁸⁹]/g, '');
    const BASIC_ACT = { moueo: 'move', diuido: 'break', iungo: 'join', facio: 'create', dico: 'speak', sentio: 'sense', muto: 'become' };
    for (const [l, e] of this.entries) {
      const b = B(l), basic = D.basic[b];
      if (e.kind === 'verb') {
        if (b === 'sum' || b === 'fio' || b === 'possum') { e.defd = true; continue; }
        const d = D.verba[b];
        if (basic) { e.defd = true; e.basic = true; e.act = BASIC_ACT[b] || null; e.acts = e.act ? [[e.act]] : null; continue; }
        if (d) { const o0 = d.opts?.[0]?.[0]?.op; e.defOp = o0 || null; e.defVoice = o0?.voice || null; e.defObj = o0?.obj?.slot ? 'slot' : o0?.obj?.l || null; }
        // whether a verb takes an object is what its definition says, whatever the old dictionary said: it does when
        // its definition acts on something other than its doer ("frangere: aliquid … dīvidere", "bibere: ūmōrem …
        // movēre") or has a place for another ("fugere: sē ab aliquō … movēre": "fuge hostem"). A passive definition's
        // "aliquid" is the one the verb is said of, its subject ("fluere: sīcut aqua movērī": "lignum fluat" is the
        // wood flowing, not something making it flow); "sē" is the doer itself.
        // A definition that names what it acts on outright ("morī: animam … mittere", "bibere: ūmōrem … movēre")
        // takes an object only of that kind ("bibe aquam": water is a ūmor), or none.
        if (d) {
          const other = (op) => { if (!op) return false; const o = { ...op }; if (op.voice === 'pas' && op.obj?.slot === 'O') o.obj = null; return JSON.stringify(o).includes('"slot":"O"'); };
          const ops = (d.opts || []).flatMap(seq => seq.map(o => o.op)).filter(Boolean);
          const fixed = ops.find(op => op.voice !== 'pas' && op.obj?.l && op.obj.l !== 'res')?.obj.l;
          e.intr = !ops.some(other) && !fixed;
          e.objKind = !ops.some(other) && fixed ? fixed : null;
        }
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
        // a colour word: to make it true is to give the thing that colour
        if (basic && String(e.desc || '').startsWith('color:')) { e.defd = true; e.basic = true; e.state = 'paint'; e.paint = e.desc.slice(6); continue; }
        // the basic adjectives whose rule (primitiva, as the player reads it) is an act
        if (basic) { e.defd = true; e.basic = true; const PA = { calidus: 'heat', frigidus: 'cool', plenus: 'fill' }; if (PA[b]) e.state = PA[b]; else if (D.place?.[b]) e.state = D.place[b]; continue; }     // where it is, from its rule (D.place)
        if (d) { e.defd = true; if (d.state) e.state = d.state; else delete e.state; e.made = d.made || null; continue; }
        if (!e.mod) { e.undefined = true; delete e.state; delete e.desc; }
      }
    }
  }
  /** A player's name is a word of this game only: defined as the one who bears it, "hic homō", one level above homō. */
  defineName(name) {
    if (!name || this.entries.has(norm(name)) || this.entries.has(name)) return;     // a word the dictionary has keeps its own definition
    const dcl = nameDeclension(name);
    (this.names ||= new Map()).set(norm(name), { name, d: ['hic homō'], note: `nōmen lūsōris huius certāminis; dēclīnātiō ${dcl === 1 ? 'prīma' : 'secunda'}`, level: (this.D?.level?.homo ?? 1) + 1 });
  }
  /** The magic's own definition of a word, in Latin: { d: [...], basic, why, level, plin } or null. */
  official(l) {
    const nm = this.names?.get(norm(String(l)));
    if (nm) return { d: nm.d, note: nm.note, level: nm.level, name: true };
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
      // a hand-made form wins, except that a noun of the wider vocabulary is kept beside a hand form that is no noun
      if (this.hand.map.has(a.form) && (kind !== 'noun' || this.hand.map.get(a.form).some(x => x.pos === 'noun'))) continue;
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
    if (this.hand.map.has(w)) {
      // a hand-made verb form that is also a noun of the wider vocabulary ("pellis": you push, and a skin) is both
      const hand = this.hand.map.get(w);
      if (hand.some(a => a.pos === 'noun')) return hand;
      if (!this.both) this.both = new Map();
      if (!this.both.has(w)) {
        const extra = [];
        for (const n of this._candidates(w)) { if (this.wide[n].kind !== 'noun') continue; const r = this._paradigm(n).get(w); if (r) extra.push(...r.filter(x => x.pos === 'noun')); }
        this.both.set(w, extra.length ? [...hand, ...extra] : hand);
      }
      return this.both.get(w);
    }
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
    if (!e) return l;
    if (e.kind !== 'verb') {
      if (this._cite?.has(l)) return this._cite.get(l);
      const b = norm(String(l)).replace(/[²³⁴⁵⁶⁷⁸⁹]/g, '');
      const r = (this.readings(b) || []).find(a => a.lemma === l && a.q && (a.case === 'nom' || a.case === 'any' || !a.case) && (a.num !== 'pl' || e.plOnly));
      const out = r ? shown(r.q).replace(/^u(?=[aeiouāēīōū])/, /^v/.test(l) ? 'v' : 'u') : l;
      (this._cite ||= new Map()).set(l, out);
      return out;
    }
    if (this._cite?.has(l)) return this._cite.get(l);
    let inf = e.pp?.[1] || null;
    if (!inf || e.c === 'sum' || e.c === 'fio') {
      const fs = this.formsOf(l).flatMap(f => this.readings(f).filter(a => a.lemma === l && a.mood === 'inf' && a.tense === 'pres'));
      inf = (fs.find(a => a.morphVoice === 'act') || fs[0])?.form || l;
    }
    const qr = (this.readings(norm(inf)) || []).find(a => (a.verb || a.lemma) === l && a.mood === 'inf' && a.q);
    if (qr) inf = shown(qr.q);
    if (/^v/.test(l) && /^u[aeiouāēīōū]/.test(inf)) inf = 'v' + inf.slice(1);      // the dictionary's v, not the parser's u: velle
    (this._cite ||= new Map()).set(l, inf);
    return inf;
  }
  /** How the dictionary heads a word: a noun by its nominative singular and its gender ("canis m.", "aqua f.",
   *  "lignum n."; a noun with no singular by its nominative plural: "forēs f."), anything else as cite() names it. */
  headword(l) {
    const e = this.entries.get(l), c = this.cite(l);
    if (e?.kind !== 'noun' || !e.g) return c;
    const g = String(e.g).split(/[\s,/]+/).filter(Boolean).map(x => x[0] + '.').join(' / ');
    return `${c} ${g}`;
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
  /** Analyze one word. Returns {word, analyses, via, heard}. The vowels must be marked as Latin says them:
   *  only the readings whose quantities agree with what was typed are kept (rosa is not rosā), and a word that
   *  agrees with none is heard, at the cost of a misspoken word, with via 'quantity' and the form it should be. */
  analyze(raw) {
    const w = norm(raw), t = String(raw).normalize('NFC').toLowerCase(), R = (x) => this.readings(x);
    // of two words with the same form, the one the magic's dictionary defines is meant ("dormit": dormiō, not
    // the stray "dormeō"; "venit": veniō, not vēneō, to be sold)
    const known = (an) => { const und = (a) => this.entries.get(a.lemma)?.undefined; return an.filter(a => !und(a) || !an.some(b => b.pos === a.pos && b !== a && !und(b))); };
    const fit = (an, typed, via, heard, pre = '', extra = {}) => {
      an = known(an);
      const ok = an.filter(a => qOK(typed, a.q));
      if (ok.length) return { word: raw, analyses: ok, via, heard, ...extra };
      const alts = [...new Set(an.map(a => pre + shown(a.q || a.form)))].slice(0, 3);
      return { word: raw, analyses: an, via: 'quantity', heard, want: alts[0], wants: alts, ...extra };
    };
    if (R(w)) return fit(R(w), t, 'exact', w);
    // enclitic -que
    if (w.endsWith('que') && R(w.slice(0, -3))) return fit(R(w.slice(0, -3)), t.slice(0, -3), 'exact', w.slice(0, -3), '', {});
    // enclitics -ue ("or") and -ne (a question)
    for (const enc of ['ue', 'ne']) if (w.endsWith(enc) && w.length > enc.length + 2 && R(w.slice(0, -enc.length))) return fit(R(w.slice(0, -enc.length)), t.slice(0, -enc.length), 'exact', w.slice(0, -enc.length));
    // verbal prefix (ex-rapta, de-iace, dis-frange ...). Allows non-classical compounds too.
    for (const [p, meaning] of PREFIXES) {
      if (w.startsWith(p) && w.length - p.length >= 3) {
        const rest = w.slice(p.length);
        const cands = [rest, rest.replace(/^([^aeiou]*)[ei]/, '$1a'), rest.replace(/^e/, 'a'), rest.replace(/^i/, 'a')]; // vowel weakening: e-rep-tus < rap-tus, con-fic- < fac-
        for (const r of cands) {
          const an = (R(r) || []).filter(a => a.pos === 'verb' || a.pos === 'part');
          if (!an.length) continue;
          const pq = PREFIX_Q[p], heard = p + '+' + r, ext = an.map(a => ({ ...a, prefix: p, prefixMeaning: meaning }));
          const res = fit(ext, t.slice(p.length), 'prefix', heard, pq ? shown(pq) : t.slice(0, p.length));
          if (pq && !qOK(t.slice(0, p.length), pq)) { const want = shown(pq) + (res.want ? res.want.slice(shown(pq).length) : t.slice(p.length)); return { word: raw, analyses: ext, via: 'quantity', heard, want, wants: [want] }; }
          return res;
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
      if (best && bd <= maxD) { const an = R(best); return { word: raw, analyses: an, via: 'fuzzy', heard: shown(an.find(a => a.q)?.q || best), distance: bd }; }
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
  if (n.pos === 'dem') return true;
  // a name is declined (Bromus, Bromī; Durza, Durzae): it agrees in case and number; its gender is the bearer's
  if (n.pos === 'name') return n.case === 'any' || adj.case === 'any' || (adj.case === n.case && (!n.num || adj.num === n.num));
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
      if (a.pos === 'verb') { if (b.person === w.person && b.num === w.num) return ` (say "${shown(b.q) || form}")`; continue; }
      if (b.case === w.case && b.num === (w.num || a.num) && (a.pos === 'noun' || a.pos === 'pron' || b.gen === w.gen)) return ` (say "${shown(b.q) || form}")`;
    }
  }
  return '';
}
export const INVERSE = { walk: 'stop', jump: 'stop', flow: 'stanch', stanch: 'flow', move: 'stop', open: 'close', close: 'open', burn: 'extinguish', extinguish: 'burn', heat: 'cool', cool: 'heat', freeze: 'heat', kill: 'heal', heal: 'kill', repair: 'break', break: 'repair', raise: 'stop', fall: 'stop', push: 'stop', pull: 'stop', throw: 'stop', light: 'darken', detach: 'repair', stop: 'move', join: 'detach' };

/** Where each preposition puts a thing, by the case it takes. With the accusative a place it goes to; with the
 *  ablative a place it is at; ex/ē, ab/ā, dē (and extrā) a place it comes out of, away from, down from. */
const PREP_REL = {
  acc: { in: 'in', intra: 'in', ad: 'at', usque: 'at', prope: 'at', iuxta: 'at', apud: 'at', aput: 'at', secundum: 'at', fine: 'at',
    super: 'over', supra: 'over', insuper: 'over', sub: 'under', subter: 'under', infra: 'under',
    ante: 'front', citra: 'front', post: 'behind', pone: 'behind', trans: 'across', ultra: 'across', praeter: 'across', praeterquam: 'across',
    per: 'through', contra: 'against', aduersus: 'against', aduersum: 'against', circa: 'around', circum: 'around', circiter: 'around',
    inter: 'between', uersus: 'toward', uersum: 'toward', dextra: 'right', extra: 'out', ob: 'cause', propter: 'cause', erga: 'cause' },
  abl: { in: 'in', sub: 'under', subter: 'under', super: 'over', ex: 'out', e: 'out', ab: 'away', a: 'away', abs: 'away', de: 'down',
    cum: 'with', sine: 'without', prae: 'front', pro: 'front', palam: 'front', coram: 'front', fine: 'at' },
  gen: { causa: 'cause', gratia: 'cause' },
};
export function prepRel(lemma, cas) {
  const k = norm(lemma).replace(/v/g, 'u');
  return PREP_REL[cas]?.[k] || PREP_REL.acc[k] || PREP_REL.abl[k] || PREP_REL.gen[k] || 'at';
}
const relRole = (rel, cas) => ['out', 'away', 'down'].includes(rel) ? 'source' : ['with', 'without', 'cause'].includes(rel) ? rel : cas === 'abl' ? 'at' : 'goal';

/**
 * Parse an incantation into an intent:
 * { action, patient:{lemma,num,poss,mods,self}, agent, goal, source, adverbs:[], neg, notes:[], words:[], fuzzy }
 */
/** Read a clause. Every word may be read in more than one way (a case, a number, a noun or a verb …). The first
 *  reading tried lets the parser choose among them all; if that reading breaks the grammar, every other way of
 *  reading the words is tried, holding words to one reading at a time, then two, then three, and the first that
 *  makes good Latin is used. Only when none does is the speaker punished. */
/** Is a thing of kind `x` one of kind `k`, by the definitions? Its genus, and its genus's, up the chain; or, where `k`
 *  is defined as "rēs" with a quality ("ūmor: rēs ūmida"), anything whose definition gives it that state of matter. */
function fitsKind(lex, x, k) {
  const D = lex.D || {}, b = (l) => bareLemma(l);
  let c = b(x); const K = b(k);
  for (let n = 0; c && n < 12; n++, c = D.genus?.[c]) if (c === K) return true;
  return D.genus?.[K] === 'res' && D.status?.[K] && D.status[K] !== 'object' && D.status[b(x)] === D.status[K];
}
/** The act that makes a thing more or less what an adjective measures (D.measure): more mass grows it, less breaks it
 *  into smaller; more heat heats it; more height raises it; more nearness draws it to the speaker. */
function cmpAct(lex, k) {
  const m = lex.D?.measure?.[bareLemma(k.adj)], up = (['less', 'least'].includes(k.op) ? -1 : 1) * (m?.sign || 1);
  const ACT = { mass: ['grow', 'break'], heat: ['heat', 'cool'], height: ['raise', 'fall'], nearness: ['pull', 'push'] };
  return m ? ACT[m.by]?.[up > 0 ? 0 : 1] || null : null;
}
function parseSimple(lex, text, knownNames = [], frame = null) {
  const first = parseSimple0(lex, text, knownNames, frame);
  const grammar = (it) => it.errors.filter(e => e.kind !== 'quantity' && e.kind !== 'unknown').length + (it.strain || 0) + (it.refuse ? 1 : 0);
  // a reading the magic cannot do (a word in it has no definition) is kept only if no reading can be done
  const undefinedIn = (it) => [it.verb, it.patient?.lemma, it.agent?.lemma, it.into?.lemma].some(l => l && lex.entries.get(l)?.undefined);
  if (!grammar(first) && !undefinedIn(first)) return first;
  if (grammar(first) && !first.errors.some(e => e.kind !== 'quantity' && e.kind !== 'unknown') && !first.refuse && !undefinedIn(first)) return first;
  let fallback = !grammar(first) ? first : null;
  // each word's distinct readings
  const keyOf = (a) => [a.lemma, a.pos, a.case, a.num, a.gen, a.mood, a.person, a.morphVoice, a.tense, a.partType].join('|');
  const groups = first.words.map(w => { const m = new Map(); (w.analyses || []).forEach(a => { const k = keyOf(a); if (!m.has(k)) m.set(k, []); m.get(k).push(a); }); return [...m.values()]; });
  const choices = [];      // [word, readings]
  groups.forEach((g, i) => { if (g.length > 1) g.forEach(rs => choices.push([i, rs])); });
  const t0 = Date.now(), budget = 120;
  let best = null;
  const tryPins = (pins) => {
    const it = parseSimple0(lex, text, knownNames, frame, pins);
    if (grammar(it)) return false;
    if (undefinedIn(it)) { fallback ||= it; return false; }
    best = it; return true;
  };
  for (let size = 1; size <= 3 && !best; size++) {
    const pick = (start, chosen) => {
      if (best || Date.now() - t0 > budget) return;
      if (chosen.length === size) { tryPins(new Map(chosen)); return; }
      for (let c = start; c < choices.length; c++) {
        if (chosen.some(([i]) => i === choices[c][0])) continue;
        pick(c + 1, [...chosen, choices[c]]);
        if (best) return;
      }
    };
    pick(0, []);
  }
  best ||= fallback;
  if (best && best !== first) { best.notes.push('The words can be read more than one way: the magic takes the reading that makes good Latin.'); return best; }
  return first;
}
function parseSimple0(lex, text, knownNames = [], frame = null, pins = null) {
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
  const words0 = tokens.map(t => {
    const nt = norm(t);
    // a name is a noun of the declension its ending says: -us the second (Bromus, Bromī, Bromō, Bromum, Brome),
    // -a the first (Durza, Durzae, Durzam, Durzā); -um the second neuter (the dummy, Simulacrum)
    for (const name of knownNames) {
      const rs = nameForms(name).filter(r => r.form === nt);
      if (!rs.length) continue;
      const asWord = lex.entries.has(norm(name)) ? lex.analyze(t) : null, own = asWord?.analyses.filter(a => a.lemma === norm(name)) || [];
      if (own.length) {
        const qOf = (r) => own.find(a => a.case === r.case)?.q || own[0].q;
        const an = rs.map(r => ({ form: nt, q: qOf(r), lemma: name, pos: 'name', case: r.case, num: 'sg' }));
        if (asWord.via === 'quantity') return { word: t, analyses: an, via: 'quantity', heard: nt, want: asWord.want, wants: asWord.wants || [asWord.want] };
        return { word: t, analyses: an, via: 'exact', heard: nt };
      }
      const ok = rs.filter(r => qOK(t, r.q));
      if (ok.length) return { word: t, analyses: ok.map(r => ({ form: nt, q: r.q, lemma: name, pos: 'name', case: r.case, num: 'sg' })), via: 'exact', heard: nt };
      return { word: t, analyses: rs.map(r => ({ form: nt, q: r.q, lemma: name, pos: 'name', case: r.case, num: 'sg' })), via: 'quantity', heard: nt, want: shown(rs[0].q), wants: [...new Set(rs.map(r => shown(r.q)))] };
    }
    return lex.analyze(t);
  });
  const words = pins ? words0.map((w, i) => pins.has(i) ? { ...w, analyses: pins.get(i) } : w) : words0;
  // the one addressed is a comma group of its own, with no verb in it ("lapis, frange ianuam"; "frange cor, hostis")
  if (g > 0) {
    const verbGroup = new Set();
    words.forEach((w, i) => { if (w.analyses.some(a => a.pos === 'verb' || a.pos === 'part')) verbGroup.add(grp[i]); });
    words.forEach((w, i) => { if (!verbGroup.has(grp[i])) vocMarked.add(i); });
  }
  let fuzzy = 0;
  const errors = [];   // every mistake here calls down lightning on the speaker
  words.forEach((w, i) => {
    if (w.via === 'quantity') { fuzzy += 1; errors.push({ i, word: w.word, kind: 'quantity', msg: `"${w.word}" is misspoken: say ${(w.wants || [w.want]).map(x => `"${x}"`).join(' or ')} (hold Shift on a vowel to make it long).` }); }
    if (w.via === 'fuzzy') { fuzzy += w.distance; errors.push({ i, word: w.word, kind: 'misspelled', msg: `"${w.word}" is misspelled. Did you mean "${w.heard}"?` }); }
    if (w.via === 'prefix') notes.push(`"${w.word}" heard as ${w.heard} (prefix ${w.analyses[0].prefix}- = "${w.analyses[0].prefixMeaning}").`);
    if (w.via === 'unknown') errors.push({ i, word: w.word, kind: 'unknown', msg: `"${w.word}" is not a word of power: Pliny never wrote it, or it is not in the lexicon.` });
  });
  const has = (w, pos) => w.analyses.some(a => a.pos === pos);
  const intent = { action: null, verb: null, patient: null, agent: null, goal: null, source: null, adverbs: [], neg: !!frame?.neg, notes, words, fuzzy, errors, refuse: null, mood: null, voice: null };

  // particles
  const used = new Set(), advs = [];
  const role = new Set();      // word indices that found a place in the sentence
  // "prope", "suprā", "post": a preposition when the next word is a noun in the case it takes, else an adverb
  const prepTakesNext = (i) => { const nx = words[i + 1]; return !!nx && grp[i + 1] === grp[i] && words[i].analyses.some(pa => pa.pos === 'prep' && nx.analyses.some(a => ['noun', 'pron', 'name', 'dem'].includes(a.pos) && (a.case === pa.governs || a.case === 'any' || a.pos === 'dem' || (a.case === 'abl' && ['in', 'sub', 'super', 'subter'].includes(pa.lemma))))); };
  words.forEach((w, i) => {
    if (has(w, 'neg')) { intent.neg = !intent.neg; used.add(i); }
    else if (has(w, 'adv') && (w.analyses.length === 1 || (w.analyses.every(a => a.pos === 'adv' || a.pos === 'prep') && !prepTakesNext(i)))) { w.analyses = w.analyses.filter(a => a.pos === 'adv'); advs.push(i); used.add(i); }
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
  // a word that is a noun too ("pellis": a skin, or you push) is the verb only when nothing else can be:
  // not beside another verb, nor beside "est" and a participle ("pellis simulacrī rapta est")
  const nounToo = (w) => w.analyses.some(a => ['noun', 'name', 'pron'].includes(a.pos));
  const verbish = (w) => w.analyses.some(a => a.pos === 'verb' && a.mood !== 'inf' && a.lemma !== 'sum');
  const plainVerb = words.some((w, i) => !used.has(i) && verbish(w) && !nounToo(w));
  const hasCopula = words.some((w, i) => !used.has(i) && w.analyses.some(a => a.pos === 'verb' && a.lemma === 'sum'));
  if (!frame?.inf) words.forEach((w, i) => {
    if (used.has(i)) return;
    if (nounToo(w) && verbish(w) && (plainVerb || hasCopula)) return;
    for (const a of w.analyses) {
      if (a.pos !== 'verb' || a.mood === 'inf') continue;
      if (a.lemma === 'sum') { if (!copula) copula = { i, a }; continue; }
      if (!vA || (a.mood !== 'ind' && vA.mood === 'ind')) { vIdx = i; vA = a; }
    }
  });
  if (vA) used.add(vIdx);
  if (copula) used.add(copula.i);
  used.forEach(i => role.add(i));
  // a word that is also a noun, taken as the noun ("canis dormiat": the dog, not "you sing"), is no second command
  const finiteCopula = vA && copula && ['ind', 'subj', 'imp'].includes(copula.a.mood) && !frame?.inf ? 1 : 0;     // "sum" beside another verb: two verbs and no conjunction
  const finiteVerbs = finiteCopula + (frame?.inf ? 1 : words.filter((w, i) => i !== vIdx ? w.analyses.some(a => a.pos === 'verb' && a.lemma !== 'sum' && a.mood !== 'inf') && !(nounToo(w) && vA) : true).filter((w, i) => w.analyses.some(a => a.pos === 'verb' && a.lemma !== 'sum' && a.mood !== 'inf')).length);
  if (copula && !vA) {
    // "fiat lux" goes through fio, but the plain "sit lux" means let there be light too.
  }

  // comparisons: "maior", "calidissimus", "magis/minus/maximē/minimē calidus", "tam magnus" — and what it is compared
  // with: "quam canis", or a noun in the ablative beside a comparative ("cane maior")
  const cmpAt = new Map();
  { const nm = (i) => norm(tokens[i] || ''), PRE = { magis: 'more', minus: 'less', maxime: 'most', minime: 'least', tam: 'as' };
    const NOUNISH = ['noun', 'name', 'pron', 'dem'];
    words.forEach((w, i) => {
      if (used.has(i) && !advs.includes(i)) return;
      const adj = w.analyses.filter(a => a.pos === 'adj'); if (!adj.length || advs.includes(i)) return;
      const deg = adj.find(a => a.degree)?.degree, pi = i - 1, pre = pi >= 0 && grp[pi] === grp[i] ? PRE[nm(pi)] : null;
      const op = deg === 'sup' ? 'most' : deg === 'comp' ? (pre === 'less' ? 'less' : 'more') : pre;
      if (!op) return;
      if (pre) { used.add(pi); role.add(pi); const k = advs.indexOf(pi); if (k >= 0) advs.splice(k, 1); }
      if (deg) w.analyses = w.analyses.filter(a => a.pos !== 'adj' || a.degree === deg);
      let than = null;
      if (['more', 'less', 'as'].includes(op)) {
        if (nm(i + 1) === 'quam' && words[i + 2] && grp[i + 2] === grp[i]) { than = i + 2; used.add(i + 1); role.add(i + 1); }
        else if (deg === 'comp') for (const j of [i - 1, i + 1]) {
          const nw = words[j]; if (!nw || used.has(j) || grp[j] !== grp[i]) continue;
          if (nw.analyses.some(a => NOUNISH.includes(a.pos) && a.case === 'abl') && !nw.analyses.some(a => NOUNISH.includes(a.pos) && adj.some(aa => agrees(aa, a)))) { than = j; break; }
        }
      }
      let thanNP = null;
      if (than != null) { const a = words[than].analyses.find(x => NOUNISH.includes(x.pos)); if (a) { used.add(than); role.add(than); thanNP = { lemma: a.lemma, pos: a.pos, num: a.num, name: a.pos === 'name' ? a.lemma : null, self: a.lemma === 'ego', you: a.lemma === 'tu', mods: [], desc: [] }; } }
      cmpAt.set(i, { op, adj: adj[0].lemma, than: thanNP });
    });
  }
  // nominal groups
  const nominals = [];
  words.forEach((w, i) => {
    if (used.has(i)) return;
    const nomA = w.analyses.filter(a => ['noun', 'pron', 'name', 'dem'].includes(a.pos));
    const adjA = w.analyses.filter(a => a.pos === 'adj' || a.pos === 'part');
    const prepAs = w.analyses.filter(a => a.pos === 'prep');
    // "prope", "suprā", "post" are adverbs too: a preposition when a noun in the case it takes comes next
    const nx = words[i + 1], takes = (pa) => nx && grp[i + 1] === grp[i] && nx.analyses.some(a => ['noun', 'pron', 'name', 'dem'].includes(a.pos) && (a.case === pa.governs || a.case === 'any' || a.pos === 'dem' || (a.case === 'abl' && ['in', 'sub', 'super', 'subter'].includes(pa.lemma))));
    const prepA = prepAs.find(takes) || (w.analyses.length === prepAs.length ? prepAs[0] : null);
    if (prepA) { w.analyses = [prepA]; nominals.push({ i, prep: prepA }); used.add(i); return; }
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
        const ok = (x) => x.case === n.prep.governs || x.case === 'any' || x.pos === 'dem' || (x.case === 'abl' && ['in', 'sub', 'super', 'subter'].includes(n.prep.lemma));
        const a = nxt.nounA.find(ok);
        if (!a) errors.push({ i: nxt.i, word: nxt.w.word, kind: 'form', msg: `"${words[n.i].word}" takes the ${n.prep.governs === 'acc' ? 'accusative' : 'ablative'}, but "${nxt.w.word}" is not ${n.prep.governs === 'acc' ? 'accusative' : 'ablative'}${hint(lex, nxt.nounA[0], { case: n.prep.governs })}.` });
        // every preposition says where: "in", "sub", "super" with the ablative where a thing is ("lignum in aquā"),
        // with the accusative where it goes; "ex", "ab", "dē" where it comes from (PREP_REL)
        const cas = a && ['acc', 'abl', 'gen'].includes(a.case) ? a.case : n.prep.governs;
        const rel = prepRel(n.prep.lemma, cas);
        const ppn = { role: relRole(rel, cas), rel, prep: n.prep.lemma, a: a || nxt.nounA[0], i: nxt.i, w: nxt.w, pp: [a || nxt.nounA[0]] };
        nps.push(ppn);
        role.add(nxt.i);
        k++;
        // "inter Bromum et simulacrum": a noun joined by "et" in the same case goes with the same preposition
        const and = nominals[k + 1];
        if (and?.nounA && and.i === nxt.i + 2 && ['et', 'atque', 'ac'].includes(norm(words[nxt.i + 1]?.word || '')) && grp[and.i] === grp[nxt.i]) {
          const b = and.nounA.find(x => x.case === ppn.a.case || x.case === 'any');
          if (b) { ppn.and = { a: b, i: and.i, w: and.w }; role.add(and.i); role.add(nxt.i + 1); k++; }
        }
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
  // genitive possessors: a genitive belongs to the noun just before it ("membrana cerebri hostis") or to a
  // part-noun elsewhere in its comma group ("hostis cor"). Whether a word is genitive at all is weighed along
  // with the other roles below: it is genitive only where reading it as the subject would make no sense.
  const isPart = (m) => m.cands.some(a => /^part:/.test(lex.entries.get(a.lemma)?.ref || ''));
  const ordered = [...free].sort((x, y) => x.i - y.i);
  ordered.forEach((n, k) => {
    n.g = n.cands.find(a => a.case === 'gen' || a.pos === 'name' || (a.pos === 'dem' && /ius$/.test(a.form)));
    if (!n.g) return;
    const prev = ordered[k - 1], ppPrev = nps.find(m => m.pp && (m.and ? m.and.i : m.i) === n.i - 1 && grp[m.i] === grp[n.i]);
    n.heads = [prev && prev.i === n.i - 1 && grp[prev.i] === grp[n.i] ? prev : null, ppPrev || null, ...ordered.filter(m => m !== n && isPart(m) && grp[m.i] === grp[n.i])].filter((m, j, a) => m && a.indexOf(m) === j);
  });
  const pick = (n, cases) => n.cands.find(a => cases.includes(a.case) || a.case === 'any');
  // roles are set on the noun-group objects themselves, so adjectives attached to them travel along
  let subj = null, obj = null, means = null, datN = null, pnomN = null;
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
  // a verb whose definition's place for another is a phrase ("ab aliquō") has it filled when that phrase is spoken
  // ("fugiat ā mē"): then it wants no object besides
  const defSlotPP = (() => { const op = vA && lex.D?.verba?.[bareLemma(vA.lemma)]?.opts?.[0]?.[0]?.op; return op && !(op.obj?.slot === 'O') ? (op.pps || []).find(q => q.a?.slot === 'O')?.p : null; })();
  const SAMEP = { ab: ['a', 'ab', 'abs'], a: ['a', 'ab', 'abs'], ex: ['e', 'ex'], e: ['e', 'ex'] };
  const slotFilled = defSlotPP && nps.some(n => n.pp && (SAMEP[defSlotPP] || [defSlotPP]).includes(bareLemma(n.prep)));
  const canObj = !!vA && !passive && !intrans && !slotFilled && vA.lemma !== 'fio' && vA.lemma !== 'creo';
  const vForms = vA ? words[vIdx].analyses.filter(a => a.pos === 'verb' && a.lemma === vA.lemma && (a.mood === 'ind' || a.mood === 'subj')) : [];
  const frameForms = frame?.forms || [];
  const agreesV = (a) => (frame?.inf && a.case !== 'acc') ? (frame.mood === 'imp' || a.case === 'any' || a.pos === 'dem' || frameForms.some(f => (a.pos === 'pron' ? f.person === a.person : f.person === 3) && f.num === a.num)) : !vA || vA.mood === 'imp' || vA.mood === 'inf' || a.case === 'any' || a.pos === 'dem' ||
    vForms.some(f => (a.pos === 'pron' ? f.person === a.person : f.person === 3) && f.num === a.num);
  // a verb of joining takes a dative: what the thing is joined to, clings to ("lapis iānuae haeret")
  const vE = vA ? lex.entries.get(vA.lemma) : null, takesDat = !!vE && (vE.act === 'join' || vE.acts?.some(seq => seq.includes('join')));
  const options = (n) => {
    const marked = vocMarked.has(n.i), o = [];
    const dat = n.cands.find(a => a.case === 'dat');
    for (const h of n.heads || []) o.push({ r: 'gen', a: n.g, head: h, bad: takesDat && dat ? 1 : 0, genNom: n.cands.some(a => ['nom', 'any'].includes(a.case)) ? 1 : 0 });
    if (dat && !marked) o.push({ r: 'dat', a: dat, bad: takesDat ? 0 : 2 });
    const nom = pick(n, ['nom']) || pick(n, ['voc']), acc = pick(n, ['acc']), abl = n.cands.find(a => a.case === 'abl');
    // in a command the "subject" is the one addressed: a vocative. That reading is the last resort, unless
    // commas or "o" mark the word as addressed. Outside a command a word that is only vocative is no subject.
    const command = vA?.mood === 'imp';
    // with "esse" and no other verb, the subject agrees with "esse" ("sum canis": canis cannot be the subject of sum)
    const copAgrees = (x) => !(copula && !vA) || x.case === 'any' || ((x.pos === 'pron' ? copula.a.person === x.person : (copula.a.person || 3) === 3) && (!copula.a.num || !x.num || copula.a.num === x.num));
    if (nom) o.push({ r: 'subj', a: nom, bad: (agreesV(nom) && copAgrees(nom) ? 0 : 1) + (!command && nom.case === 'voc' && !marked ? 1 : 0), voc: command && !marked ? 1 : 0, impMeans: isImpAct && !marked && abl ? 1 : 0 });
    // "arbor est terra": with "esse" a second nominative is what the subject is (it need not agree with the verb);
    // with "fierī" what it comes to be ("Simulācrum fīat canis")
    if (nom && ((!vA && copula) || vA?.lemma === 'fio') && !marked) o.push({ r: 'pnom', a: nom, bad: 0, pn: 1 });
    // the subject of an infinitive under a frame verb is accusative ("iube hostem cadere")
    if (frame?.inf && acc && !marked) o.push({ r: 'subj', a: acc, bad: 0, accSubj: true });
    if (acc && !marked) o.push({ r: 'obj', a: acc, bad: canObj && (!vE?.objKind || fitsKind(lex, acc.lemma, vE.objKind)) ? 0 : 1 });
    if (abl && !marked) o.push({ r: 'means', a: abl, bad: !isImpAct && nom ? 1 : 0 });   // outside a command, a word that can be nominative is not the means
    o.push({ r: 'subj', a: n.cands[0], bad: 2, last: true });     // nothing fits: the checks below will say why
    o.push({ r: null, bad: 3 });
    return o.filter((x, k) => !x.last || !o.slice(0, k).some(y => y.r === 'subj'));
  };
  let best = null;
  const score = (as) => {
    const has = (r) => as.find(x => x.o.r === r);
    // with no subject spoken, "sum canis" / "fīās canis": the verb's person is the subject, the nominative what it is
    const cop0 = vA?.lemma === 'fio' ? vA : copula?.a, ownSubj = cop0 && (cop0.person === 1 || cop0.person === 2 || cop0.mood === 'imp');
    const s = has('subj'), lonePn = has('pnom') && !s && !ownSubj ? 3 : 0;
    // a word read as genitive must have a head that is itself in the sentence, and no circle of possessors
    const roleOf = new Map(as.map(x => [x.n, x.o]));
    const genBad = as.reduce((t, x) => t + (x.o.r === 'gen' && !x.o.head.pp && (!roleOf.get(x.o.head)?.r || roleOf.get(x.o.head).head === x.n) ? 3 : 0), 0)
      + [...new Set(as.filter(x => x.o.r === 'gen').map(x => x.o.head))].reduce((t, h) => t + as.filter(x => x.o.r === 'gen' && x.o.head === h).length - 1, 0) * 3;
    return [as.reduce((t, x) => t + x.o.bad, 0) + genBad + lonePn, as.reduce((t, x) => t + (x.o.voc || 0), 0), canObj && !has('obj') ? 1 : 0, as.reduce((t, x) => t + (x.o.genNom || 0), 0), as.reduce((t, x) => t + (x.o.r === 'subj' && x.o.impMeans ? 1 : 0), 0), s ? s.n.i : 1e9];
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
  const strain = best?.sc?.[0] || 0;          // what the best sharing of roles still gets wrong
  for (const { n, o } of best?.as || []) {
    if (o.r === 'subj') subj = take(n, o.a);
    else if (o.r === 'obj') obj = take(n, o.a);
    else if (o.r === 'means') means = take(n, o.a);
    else if (o.r === 'pnom') pnomN = take(n, o.a);
    else if (o.r === 'dat') datN = take(n, o.a);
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
    const K = cmpAt.get(n.i);
    if (K) {
      if (copular && !predicate) { predicate = { a: n.adjOnly[0], all: n.adjOnly, e, prefix: null, i: n.i, w: n.w, cmp: K }; continue; }
      const host = hostFor(n);
      if (host) { (host.cmps ||= []).push(K); role.add(n.i); continue; }
      if (nomAdj(n)) { role.add(n.i); continue; }
    }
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
    else if (host) { role.add(n.i); notes.push(`"${n.w.word}" (${lex.brief(n.adjOnly[0].lemma)}): the magic sees no such quality in things, so it does not narrow the choice.`); }
    else if (!host && nomAdj(n)) { const a = nomAdj(n); if (state) dropped.desc.push(state); dropped.gen ||= a.gen; dropped.num ||= a.num; role.add(n.i); }
    else if (!copular) errors.push({ i: n.i, word: n.w.word, kind: 'form', msg: `"${n.w.word}" agrees with no noun in the sentence${(subj || obj) ? hint(lex, n.adjOnly[0], pickAgree((subj || obj).a)) : ''}.` });
  }
  if (subj) role.add(subj.i);
  if (pnomN) role.add(pnomN.i);
  if (obj) role.add(obj.i);
  if (means) role.add(means.i);
  if (datN) role.add(datN.i);
  free.filter(n => n.isGen).forEach(n => role.add(n.i));

  const genOf = (a) => a.pos === 'name' ? (/um$/.test(a.lemma) ? 'n' : /a$/.test(a.lemma) ? 'f' : 'm') : a.gen || null;
  const possOf = (m) => m ? { at: m.i, gen: genOf(m.gA), lemma: m.gA.lemma, num: m.gA.num, self: m.gA.lemma === 'ego', name: m.gA.pos === 'name' ? m.gA.lemma : null, pos: m.gA.pos, mods: [...(m.mods || [])], desc: [...(m.desc || [])], poss: possOf(m.possN) } : null;
  const personNP = (a) => a?.person === 1 ? { lemma: 'ego', self: true, pos: 'pron', num: 'sg', mods: [], desc: [] } : (a?.person === 2 || a?.mood === 'imp') ? { lemma: 'tu', you: true, pos: 'pron', num: 'sg', mods: [], desc: [] } : null;
  const np = (n) => n && ({
    at: n.i, gen: genOf(n.a), lemma: n.a.lemma, num: n.a.num, pos: n.a.pos, self: n.a.lemma === 'ego', you: n.a.lemma === 'tu', name: n.a.pos === 'name' ? n.a.lemma : null,
    poss: possOf(n.possN),
    mods: [...(n.mods || [])], desc: [...(n.desc || [])], cmps: [...(n.cmps || [])],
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
  const pp = (x) => x && { ...ppNP(x), prep: x.prep, rel: x.rel, and: x.and ? ppNP(x.and) : null };
  if (goalNP) intent.goal = pp(goalNP);
  if (srcNP) intent.source = pp(srcNP);
  intent.at = pp(nps.find(n => n.role === 'at'));
  intent.with = pp(nps.find(n => n.role === 'with'));
  intent.without = pp(nps.find(n => n.role === 'without'));
  for (const n of nps.filter(x => x.role === 'cause')) notes.push(`"${n.prep} ${n.w.word}" says why: the magic does not ask why, only what is to be.`);
  intent.means = np(means);
  // the dative a joining verb takes is where the thing is joined: a goal "ad" it
  if (datN && !intent.goal) intent.goal = { ...np(datN), rel: 'at', prep: null, dative: true };

  // decide action
  let action = null, patient = null, agent = null;
  const accSubj = !!(frame?.inf && subj && subj.a.case === 'acc');
  if (accSubj && vA) vA = { ...vA, person: 3 };
  const prefixMod = (verbA) => {
    const p = verbA?.prefix || lex.entries.get(verbA?.lemma)?.prefix;
    if (!p) return null;
    if (p === 're') { intent.re = true; return null; }      // re-: back to the way it was ("reiungatur": joined again to what it was joined to)
    // ex-, ab-: out of, away from where it is. With no source named, that is what holds it: the body it is part of,
    // or what it is in (magic.js placeAct: intent.fromHolder). It parts only if it must, to be out of that's range
    if (['e', 'ex', 'ab', 'a', 'abs'].includes(p)) { intent.fromHolder = ['ab', 'a', 'abs'].includes(p) ? 'away' : 'out'; return null; }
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
    if (vA.lemma === 'fio' && pnomN && (subj || personNP(vA))) {
      // "Simulācrum fīat canis": the subject comes to be what the second nominative names ("fīam canis": I)
      patient = subj ? np(subj) : personNP(vA); action = 'become'; intent.into = np(pnomN);
    } else if (vA.lemma === 'fio' || vA.lemma === 'creo') {
      patient = np(subj || obj);
      action = predicate ? (predicate.e?.state || actOf(predicate.a.verb)) : 'create';
      if (predicate?.cmp) { action = cmpAct(lex, predicate.cmp); intent.cmp = predicate.cmp; }     // "Simulācrum māius fīat"
    } else if (passive || intrans || (vEntry?.dep && !obj)) {
      patient = np(subj || obj);
      // "ianua a lapide aperiatur": with a passive verb, a/ab + ablative names the doer
      // only one who can act is a doer; "ab arbore" is away from the tree, wherever it is
      const living = (x) => x.a.pos === 'name' || ['ego', 'tu', 'is', 'ille', 'hic', 'sui'].includes(x.a.lemma) || ['person', 'enemy'].includes(lex.entries.get(x.a.lemma)?.ref);
      // Both readings are kept: the one tried first is the doer when it can act, except that ā/ab of the very whole the
      // thing belongs to ("caput Simulācrī ab Simulācrō") is where it is moved from. The magic does the first reading
      // that can happen in the world (magic.js castSpell: intent.readings)
      if (passive && srcNP && ['a', 'ab'].includes(srcNP.prep)) {
        const asAgent = { agent: ppNP(srcNP), source: null }, asSource = { agent: null, source: intent.source };
        let whole = patient, own = false; for (let k = 0; whole?.poss && k < 6; k++) { whole = whole.poss; if ((whole.name || whole.lemma) === (srcNP.a.pos === 'name' ? srcNP.a.lemma : srcNP.a.lemma)) own = true; }
        const order = living(srcNP) && !own ? [asAgent, asSource] : [asSource, asAgent];
        agent = order[0].agent; intent.source = order[0].source; intent.readings = order.slice(1);
      }
    } else {
      patient = np(obj || (isImpAct ? null : null));
      agent = np(subj);
      if (!patient && subj && (vA.person === 3)) { patient = np(subj); agent = null; }
      if (!patient && !subj && intent.goal) { /* "iace in hostem": throw something at */ }
    }
    // A verb whose own definition acts on its doer ("fugere: sē ab aliquō celeriter movēre"): the doer is what is
    // acted on, and the one named in the accusative is the definition's "aliquis", where the act goes from (ab, ex,
    // dē) or to (in, ad). With no doer named, a command's doer is the one it is said to: the speaker, if no one is
    // called. This reads the definition the player sees and holds for every verb so defined.
    const dop = !passive && lex.D?.verba?.[bareLemma(vA.lemma)]?.opts?.[0]?.[0]?.op;
    if (dop && dop.voice === 'act' && dop.obj?.slot === 'S') {
      const ref = dop.pps?.find(q => q.a?.slot === 'O');
      const named = obj;
      const doer = (subj && np(subj)) || agent || (vA.mood === 'imp' || vA.person === 2 ? { lemma: 'ego', self: true, pos: 'pron', num: 'sg', mods: [], desc: [] } : null);
      if (doer) {
        if (named && ref) {
          const there = { ...np(named), prep: ref.p, and: null };
          if (['ab', 'a', 'ex', 'e', 'de'].includes(ref.p)) intent.source = { ...there, rel: 'away' };
          else intent.goal = { ...there, rel: ref.p === 'in' ? 'in' : 'at' };
        }
        patient = doer; agent = null;
        notes.push(`"${vA.lemma}" (${(lex.D.verba[bareLemma(vA.lemma)].d || [])[0]}): ${doer.self ? 'the speaker' : doer.name || doer.lemma} is the one it moves${named ? `, ${ref && ['ab', 'a', 'ex', 'e', 'de'].includes(ref.p) ? 'away from' : 'to'} ${np(named).name || np(named).lemma}` : ''}.`);
      }
    }
    // "mūtā lapidem in aurum", "terra mūtat in aquam", "lapis in aurum mūtātur": what it is changed into is what
    // "in" with the accusative names; it is made to be that
    if (action === 'become') {
      if (intent.goal && intent.goal.rel === 'in') { intent.into = { ...intent.goal, mods: intent.goal.mods || [] }; intent.goal = null; }
      else if (!intent.into) { intent.refuse = `"${vA.lemma}": into what? Say it with "in" and the accusative ("mūtā lapidem in aurum").`; }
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
    if (predicate?.cmp) {
      // "lapis maior fīat", "lapis tam calidus quam ignis sit": what the adjective measures (D.measure), made more or less
      action = cmpAct(lex, predicate.cmp);
      intent.cmp = predicate.cmp; intent.verb = predicate.a.lemma;
      if (action && copula?.a.mood === 'ind' && !intent.neg && patient && !patient.self && !patient.you) { intent.such = action; intent.suchWord = predicate.w.word; }
    } else if (predicate) {
      action = predicate.e?.state || actOf(predicate.a.verb);
      const pm = prefixMod(predicate.a);
      if (pm) action = pm;
      intent.verb = predicate.a.lemma;
      if (predicate.a.partType === 'pres' && action === 'burn') action = 'burn';
      // "caput ēreptum est", "iānua aperta est": said as a fact (sum, indicative), it is true if SUCH a thing exists.
      // The magic looks for one first (magic.js castAct: intent.such); only if there is none does it make one so
      if (action && copula?.a.mood === 'ind' && !intent.neg && patient && !patient.self && !patient.you) { intent.such = action; intent.suchWord = predicate.w.word; }
    } else if (pnomN) {
      // "arbor est terra": the subject is made to be what the second nominative names ("sum canis": I)
      action = 'become'; intent.verb = 'sum'; intent.into = np(pnomN); if (!patient) patient = personNP(copula.a);
    } else {
      // "lapis est", "sit lux": that it is. Said, it is made true: if there is none, one is made
      action = 'create'; intent.verb = 'sum'; intent.exist = true;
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
    const ok = subjNoms.some(n => forms.some(f => (n.pos === 'pron' ? f.person === n.person : f.person === 3) && (n.case === 'any' || !n.num || f.num === n.num)));     // a demonstrative (is, ipse) agrees in any number
    if (!ok) { const n = subjNoms[0]; formErr(i, `"${words[i].word}" does not agree with its subject "${subj.w.word}"${hint(lex, a, { person: n.pos === 'pron' ? n.person : 3, num: n.case === 'any' ? 'sg' : n.num })}.`); }
  };
  if (vA) checkVerb(vIdx, vA);
  if (copula && !vA) checkVerb(copula.i, copula.a);
  // a predicate adjective or participle agrees with its subject
  if (usesPredicate && subjNoms.length && !predicate.all.some(aa => subjNoms.some(n => agrees(aa, { ...n, case: n.case === 'voc' ? 'nom' : n.case }) || (accSubj && agrees({ ...aa }, n))))) {
    formErr(predicate.i, `"${predicate.w.word}" does not agree with "${subj.w.word}"${hint(lex, predicate.a, pickAgree(subjNoms[0]))}.`);
  }
  // with no subject spoken, a predicate still agrees in number with its verb ("frāctī sunt", not "frāctus sunt")
  const cop = vA || copula?.a;
  if (usesPredicate && !subjNoms.length && cop?.num && predicate.all.length && !predicate.all.some(aa => !aa.num || aa.num === cop.num)) formErr(predicate.i, `"${predicate.w.word}" does not agree with "${words[vA ? vIdx : copula.i].word}" in number.`);
  if (finiteVerbs > 1) {
    intent.refuse = 'The magic heeds one command at a time: say each clause as its own spell.';
  } else {
    words.forEach((w, i) => { if (!role.has(i) && w.analyses.length) formErr(i, `"${w.word}" has no place in this sentence.`); });
  }
  // a colour said of the thing: which colour it is to be
  if (action === 'paint' && predicate?.e?.paint) intent.paint = predicate.e.paint;
  intent.baseAction = action;
  intent.strain = strain;
  if (intent.neg && action) {
    const inv = INVERSE[action];
    if (inv) { notes.push(`"non" inverts the act: ${action} → ${inv}.`); action = inv; }
    else { notes.push(`"non ${action}" asks for nothing to happen.`); action = 'nothing'; }
  }
  // "dēsine cadere", with no one named: the speaker stops their own falling. Only an act that can do no harm
  // (stopping, quenching, stanching, closing, cooling) falls back on the speaker; "dēsine vīvere" does not.
  if (!patient && !agent && frame && NEG_FRAME.has(bareLemma(frame.lemma)) && ['stop', 'extinguish', 'stanch', 'close', 'cool', 'darken'].includes(action)) {
    patient = { lemma: 'ego', self: true, pos: 'pron', num: 'sg', mods: [], desc: [] };
    notes.push('No one is named: it is the speaker who stops.');
  }
  // "sē": the doer itself. "Bromus sē vertit": Bromus is turned; with no subject named, the one spoken of
  if (patient?.lemma === 'sui') {
    const doer = agent || (subj && np(subj)) || null;
    if (doer && doer.lemma !== 'sui') { patient = { ...doer, mods: [...(doer.mods || [])] }; agent = null; notes.push(`"sē" is ${doer.name || doer.lemma} itself.`); }
    else errors.push({ i: patient.at ?? 0, word: 'sē', kind: 'form', msg: '"sē" is the doer itself, but the sentence names no doer: say who ("lapis sē vertit").' });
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
const SUBORD_ALL = new Set([...SUBORD, 'si']);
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


// ---------- a series: "frange iānuam et aperī" ----------
// Commands joined by et, atque, ac, -que, deinde, tum, posteā, sed … are done one after another, in the order
// spoken: each is done until it is true, then the next. A later clause that names no one is about the same
// thing as the one before ("Bromus cadat et surgat"; "frange iānuam et aperī", where aperīre takes a thing).
// Two nouns joined by et with one verb are one command ("movē lapidem et lignum"): only clauses are split.
const SERIES_JOIN = new Set(['et', 'atque', 'ac', 'deinde', 'dein', 'tum', 'tunc', 'postea', 'posthac', 'inde', 'denique', 'tandem', 'mox', 'deinceps', 'sed', 'autem']);
const SERIES_NEG = new Set(['nec', 'neque']);
const SERIES_TOGETHER = new Set(['dum']);     // "while": the commands either side are begun at once        // "and not": the word stays, as the next clause's "not"
/** A joining word the dictionary says joins as "et" does (coniunctiones: "tamen … as et"), however deep the chain. */
function joinsAsEt(lex, n) { const C = lex.D?.coniunctiones || {}; for (let k = 0, w = n; w && C[w] && k < 6; k++) { if (SERIES_JOIN.has(w)) return true; const m = String(C[w].note || '').match(/^as (\S+)/); w = m ? m[1] : null; if (w && SERIES_JOIN.has(w)) return true; } return false; }
function parseSeries(lex, text, knownNames) {
  let toks = text.match(/[^\s,.;:!?"'()]+|[,;.]/g) || [];
  // "dum X, Y": the clause "dum" begins is said first; the comma after it is where the other begins
  if (toks.length && SERIES_TOGETHER.has(norm(toks[0]))) { const c = toks.indexOf(','); if (c > 1) toks = [...toks.slice(1, c), toks[0], ...toks.slice(c + 1)]; }
  if (toks.some(t => SUBORD_ALL.has(norm(t)))) return null;
  const isName = (t) => knownNames.some(n => norm(t).startsWith(norm(n).replace(/(us|a|um)$/, '')));
  // a word that commands: a finite verb that is not as well a noun ("canis": the dog, not "you sing")
  // a word that commands: a finite verb; "weak" when it is as well a noun ("canis": the dog, or "you sing")
  const verbOf = (t) => { if (isName(t) || /^[,;.]$/.test(t)) return 0; const w = lex.analyze(t); return !finiteA(w).length ? 0 : w.analyses.some(a => ['noun', 'name', 'pron'].includes(a.pos)) ? 1 : 2; };
  let verbish = (t) => verbOf(t) === 2;
  // cut points: a joining word, or "-que" on a verb, or ; and .
  const cuts = [];        // { at, drop, keep, glue }
  toks.forEach((t, i) => {
    const n = norm(t);
    if (t === ';' || t === '.') cuts.push({ at: i, drop: 1 });
    else if (SERIES_JOIN.has(n) || joinsAsEt(lex, n)) cuts.push({ at: i, drop: 1, word: t });
    else if (SERIES_TOGETHER.has(n)) cuts.push({ at: i, drop: 1, word: t, together: true });
    else if (SERIES_NEG.has(n)) cuts.push({ at: i, drop: 0, word: t });
    else if (n.length > 4 && n.endsWith('que') && !lex.analyze(t).analyses.some(a => a.lemma && norm(a.lemma).endsWith('que') && a.via !== 'enclitic') && verbish(t.slice(0, -3))) cuts.push({ at: i, que: true, word: t });
  });
  if (!cuts.length) return null;
  // ranges between cuts; a range with no command is joined back to the one before ("lapidem et lignum")
  const ranges = []; let from = 0, joinIn = null;
  for (const c of cuts) { ranges.push({ a: from, b: c.at, joinIn }); from = c.que ? c.at : c.at + c.drop; joinIn = c; }
  ranges.push({ a: from, b: toks.length, joinIn });
  const tokOf = (r) => toks.slice(r.a, r.b).map((t, k) => k === 0 && r.joinIn?.que ? t.slice(0, -3) : t).filter((t, k, arr) => !(t === ',' && (k === 0 || k === arr.length - 1)));
  const group = () => {
    const out = [];
    for (const r of ranges) {
      const prev = out[out.length - 1];
      if (prev && (!tokOf(prev).some(verbish) || !tokOf(r).some(verbish))) { prev.b = r.b; continue; }      // one command still
      out.push({ ...r });
    }
    return out;
  };
  // a word that may be noun or verb is read whichever way makes good Latin: "ambulā et salī" is two commands,
  // "canis et Bromus" two nouns
  let clauses = group();
  if (ranges.some(r => tokOf(r).some(t => verbOf(t) === 1))) {
    const strict = clauses; verbish = (t) => verbOf(t) > 0; const loose = group();
    const bad = (cs) => cs.reduce((n, c) => { const it = parseCast(lex, tokOf(c).join(' '), knownNames, true); return n + it.errors.length + (it.refuse ? 1 : 0) + (it.action ? 0 : 1); }, 0);
    clauses = loose.length !== strict.length && bad(loose) < bad(strict) ? loose : strict;
  }
  if (clauses.length < 2) return null;
  clauses.forEach(c => { c.toks = tokOf(c); c.join = c.joinIn; });
  const textOf = (ts) => ts.join(' ').replace(/ ([,;.])/g, '$1');
  const steps = [];
  for (const c of clauses) {
    const t = textOf(c.toks), it = parseCast(lex, t, knownNames);
    const prev = steps[steps.length - 1]?.intent;
    // a clause that names no one goes on with what the clause before was about
    // a command that takes a thing ("aperī") takes the one before; one that does not ("ambulā", "salī": by one's
    // own legs) is the speaker's own, as when it is said alone
    const ownAct = it.mood === 'imp' && (lex.entries.get(it.verb)?.intr || ['walk', 'jump'].includes(it.action));
    if (prev && !it.conditional && it.action && !it.patient && !ownAct) {
      if (it.person === 1) it.patient = { lemma: 'ego', self: true, num: 'sg', pos: 'pron', mods: [], desc: [] };
      else if (prev.patient) { it.patient = prev.patient; it.inherited = true; it.notes.push(`No one is named: it is ${prev.patient.self ? 'you' : prev.patient.name || prev.patient.lemma}, as in the clause before.`); }
    }
    steps.push({ text: t, intent: it, join: c.join?.word || null, together: !!c.join?.together });
    if (c.join?.que) it.words.forEach((w, k) => { if (k === 0) w.word = w.word; });
  }
  const conjW = (w) => ({ word: w, analyses: [{ lemma: norm(w), pos: 'conj' }], via: 'exact', heard: norm(w) });
  const words = steps.flatMap((s, k) => [...(k && clauses[k].join?.drop && clauses[k].join.word ? [conjW(clauses[k].join.word)] : []), ...s.intent.words, ...(clauses[k + 1]?.join?.que ? [conjW('-que')] : [])]);
  return {
    series: true, steps, words, fuzzy: steps.reduce((s, x) => s + (x.intent.fuzzy || 0), 0),
    errors: steps.flatMap(x => x.intent.errors), notes: [], refuse: steps.map(x => x.intent.refuse).find(Boolean) || null,
    action: steps[0].intent.action, patient: null, adverbs: [],
  };
}

// ---------- conditions: "si ..., ..." ----------
// The mood of the si-clause decides what kind of spell it is:
//   subjunctive "si cor moveatur, reiungatur ad venam"  -> a standing ward: whenever the first happens, the second is done
//   indicative  "si cor movetur, reiungitur ad venam"   -> checked once, now: if the first is true, the second is done
export function parseCast(lex, text, knownNames = [], whole = false) {
  const series = whole ? null : parseSeries(lex, text, knownNames);
  if (series) return series;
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
