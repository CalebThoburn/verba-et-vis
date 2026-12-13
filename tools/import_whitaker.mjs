#!/usr/bin/env node
// Widen the vocabulary to every word Pliny uses in volumes 1 and 2 (NH books 1 to 7).
// Each word of book 1 is lemmatised against William Whitaker's WORDS dictionary (DICTLINE.GEN,
// "permission is hereby freely given for any and all use of program and data"): every dictionary
// entry is turned into our own lexicon format, all its forms are generated with our own grammar,
// and the entry is kept if Pliny's book 1 contains one of them.
// usage: node tools/import_whitaker.mjs /path/to/DICTLINE.GEN   -> data/lexicon.wide.json
import { verbMeaning, nounMeaning, adjMeaning, REALMS } from './meanings.mjs';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { nounForms, adjForms, verbForms, norm } from '../src/latin.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dictPath = process.argv[2];
if (!dictPath) { console.error('usage: node tools/import_whitaker.mjs DICTLINE.GEN'); process.exit(1); }
const hand = JSON.parse(fs.readFileSync(path.join(root, 'data/lexicon.src.json'), 'utf8'));
const handParticles = new Set([...Object.keys(hand.particles.prep_acc), ...Object.keys(hand.particles.prep_abl), ...(hand.particles.conj || [])].map(norm));
const handKinds = new Set([...hand.nouns.map(e => 'noun|' + norm(e.l)), ...hand.adjectives.map(e => 'adj|' + norm(e.l)), ...hand.verbs.map(e => 'verb|' + norm(e.l))]);
const handLemmas = new Set([...hand.nouns, ...hand.adjectives, ...hand.verbs].map(e => norm(e.l)));

// every word form in volume 1 (books 1 and 2: the contents, and the cosmos); section numbers are not words
const book1 = new Set();
for (const line of ['nh01', 'nh02', 'nh03', 'nh04', 'nh05', 'nh06', 'nh07'].flatMap(b => fs.readFileSync(path.join(root, `data/pliny/${b}.txt`), 'utf8').split('\n'))) {
  const text = line.split('\t')[1] || '';
  for (const w of norm(text).replace(/[^a-z]+/g, ' ').split(' ')) if (w.length >= 2 && !/^[iuxlcdm]+$/.test(w)) book1.add(w);
}

// what each sense of a verb does in the world, when its FIRST English sense says so plainly
const ACT = [
  [/^(kill|slay|murder|put to death)\b/, 'kill'], [/^(burn|set on fire|kindle|ignite|scorch)\b/, 'burn'], [/^(open|uncover|unlock)\b/, 'open'],
  [/^(close|shut|lock)\b/, 'close'], [/^(break|shatter|smash|crush|split|cut|chop|cleave|crack)\b/, 'break'], [/^(heal|cure|restore)\b/, 'heal'],
  [/^(join|unite|attach|fasten|bind|tie)\b/, 'join'], [/^(move|stir|shake)\b/, 'move'], [/^(raise|lift|elevate)\b/, 'raise'], [/^(throw|hurl|cast|fling)\b/, 'throw'],
  [/^(pull|drag|draw out)\b/, 'pull'], [/^(push|thrust|drive|shove)\b/, 'push'], [/^(dig|excavate)\b/, 'dig'], [/^(cool|chill)\b/, 'cool'],
  [/^(heat|warm)\b/, 'heat'], [/^(freeze|congeal)\b/, 'freeze'], [/^(extinguish|quench|put out)\b/, 'extinguish'], [/^(tear|rip|pluck|uproot|snatch)\b/, 'detach'],
  [/^(fall|drop)\b/, 'fall'], [/^(stop|halt|check|restrain)\b/, 'stop'], [/^(strike|hit|beat|smite|wound)\b/, 'throw'], [/^(repair|mend)\b/, 'repair'],
];
const gloss = (m) => m.replace(/\s+/g, ' ').trim().replace(/;$/, '').slice(0, 90);
// glosses whose first word misleads: "fall in love", "fall into disuse", "cast lots", "cast a shadow", "join company" ...
const NOT_PHYSICAL = new Set(['adamo', 'obsolesco', 'sortior', 'umbro', 'comitor', 'consentio', 'interrumpo', 'auctoro', 'uersor', 'reiecto']);
const actOf = (m) => { const first = m.trim().toLowerCase().split(/[;,]/)[0].trim(); for (const [re, a] of ACT) if (re.test(first)) return a; return null; };
// verbs whose first sense is plainly intransitive (going, coming, dying, standing ...) take no object, whatever the dictionary's flag says
const INTR_GLOSS = /^(go|come|approach|draw near|arrive|depart|flee|go away|withdraw|retreat|recede|die|perish|live|stand|lie|sit|jump|leap|spring|fall|rise|ascend|descend|flow|stream|sleep|walk|run|hasten|hurry|laugh|swim|float|sink|be|become|happen|exist|remain|stay|wait|shine|glow|gleam|burn|blaze|tremble|creep|crawl|wander|march|proceed|advance)\b/;
const GEN = { M: 'm', F: 'f', N: 'n', C: 'm', X: 'm' };

function convert(line) {
  const st = [0, 1, 2, 3].map(k => line.slice(k * 19, k * 19 + 19).trim()).map(s => s === 'zzz' ? '' : norm(s));
  const rest = line.slice(76).trim().split(/\s+/);
  const pos = rest[0], a = +rest[1], b = +rest[2];
  const meaning = line.slice(line.search(/ [A-Z] [A-Z] [A-Z] [A-Z] [A-Z] /) + 11);
  const flags = (line.match(/ ([A-Z]) ([A-Z]) ([A-Z]) ([A-Z]) ([A-Z]) /) || []);
  const age = flags[1], freq = flags[4];
  if (['F', 'G', 'H'].includes(age)) return null;                    // late and medieval words: not Pliny's Latin
  const rank = 'ABCDEFI'.indexOf(freq) < 0 ? 9 : 'ABCDEFI'.indexOf(freq);
  if (pos === 'N' && a === 9) return st[0] ? { kind: 'noun', e: { l: st[0], d: 'fixed', g: GEN[rest[3]] || 'n', gloss: gloss(meaning) }, rank, forms: () => nounForms({ l: st[0], d: 'fixed' }) } : null;
  if (pos === 'N') {
    const g = GEN[rest[3]] || 'm', [s1, s2] = st;
    let e = null;
    if (a === 1 && b === 1) e = { l: s1 + 'a', d: 1, g };
    else if (a === 2 && (b === 1 || b === 4) && g !== 'n') e = { l: s1 + 'us', d: 2, g };
    else if (a === 2 && (b === 2 || b === 4)) e = { l: s1 + 'um', d: 2, g: 'n' };
    else if (a === 2 && b === 3) e = { l: s1, d: 2, g, st: s2 };
    else if (a === 3 && (b === 1 || b === 3) && g !== 'n') e = !s2 ? { l: s1, d: 'fixed', g } : { l: s1, d: 3, g, gen: s2 + 'is', ...(b === 3 ? { i: true } : {}) };
    else if (a === 3 && (b === 2 || b === 4)) e = !s2 ? { l: s1, d: 'fixed', g: 'n' } : { l: s1, d: 3, g: 'n', gen: s2 + 'is', ...(b === 4 ? { i: true } : {}) };
    else if (a === 4 && b === 1) e = { l: s1 + 'us', d: 4, g };
    else if (a === 4 && b === 2) e = { l: s1 + 'u', d: '4n', g: 'n' };
    else if (a === 5 && b === 1) e = { l: s1 + 'es', d: 5, g: 'f' };
    if (!e || !s1) return null;
    return { kind: 'noun', e: { ...e, gloss: gloss(meaning) }, rank, forms: () => nounForms(e) };
  }
  if (pos === 'NUM') {
    // cardinals (unus, duo, tres, ducenti; centum and decem do not decline), and their ordinals
    const [s1, s2] = st, list = [];
    const fixed = { du: ['duo', 'duae', 'duorum', 'duarum', 'duobus', 'duabus', 'duos', 'duas'], tr: ['tres', 'tria', 'trium', 'tribus'] };
    if (a === 2 && s1) list.push({ l: s1, d: 'fixed', num: 'pl' });
    else if (a === 1 && b === 1 && s1) list.push({ l: s1 + 'us', d: 12, st: s1 });
    else if (a === 1 && fixed[s1]) list.push({ l: fixed[s1][0], d: 'fixed', forms: fixed[s1], num: 'pl' });
    else if (a === 1 && b === 4 && s1) list.push({ l: s1 + 'i', d: 12, st: s1, noDegree: true });
    if (s2 && s2.length > 2) list.push({ l: s2 + 'us', d: 12, st: s2, noDegree: true });
    if (!list.length) return null;
    return list.map(e => ({ kind: 'adj', e: { ...e, gloss: gloss(meaning) }, rank, forms: () => adjForms(e) }));
  }
  if (pos === 'ADJ' && ['POS', 'X'].includes(rest[3])) {
    const [s1, s2] = st;
    let e = null;
    if (a === 1 && (b === 1 || b === 3)) e = { l: s1 + 'us', d: 12, st: s2 };     // 1 3: unus, solus, totus (genitive -ius)
    else if (a === 1 && b === 2) e = { l: s1, d: 12, st: s2 };
    else if (a === 3 && b === 1) e = !s2 ? { l: s1, d: 'fixed' } : { l: s1, d: 3, n: s1, gen: s2 + 'is' };
    else if (a === 3 && b === 2) e = { l: s1 + 'is', d: 3, n: s1 + 'e', gen: s2 + 'is' };
    else if (a === 3 && b === 3) e = { l: s1, d: 3, n: s2 + 'e', gen: s2 + 'is' };
    if (!e || !s1) return null;
    return { kind: 'adj', e: { ...e, gloss: gloss(meaning) }, rank, forms: () => adjForms(e) };
  }
  if (pos === 'ADV' && ['POS', 'COMP', 'SUPER', 'X', undefined].includes(rest[1]) && st[0]) {
    const e = { l: st[0], gloss: gloss(meaning) };
    return { kind: 'adv', e, rank, forms: () => [{ form: st[0] }] };
  }
  if (pos === 'V' && [[3, 2], [6, 1], [5, 1], [5, 2], [6, 2]].some(([x, y]) => a === x && b === y)) {
    // irregular families: fero, eo, compounds of sum, possum, volo/nolo/malo
    const kind = rest[3] || '', [s1, s2, s3, s4] = st;
    if (!s1) return null;
    let c, l;
    if (a === 3) { c = 'fero'; l = s1 + 'o'; }
    else if (a === 6 && b === 1) { c = 'eo'; l = s1.replace(/e$/, '') + 'eo'; }
    else if (a === 5) { c = 'sumc'; l = s1 + 'um'; if (l === 'sum') return null; }
    else { c = { uol: 'volo', nol: 'nolo', mal: 'malo' }[s1]; l = c; if (!c) return null; }
    const e = { l, c, st: [s1, s2, s3, s4], gloss: gloss(meaning) };
    if (kind === 'INTRANS' || c === 'sumc' || c === 'eo' && kind !== 'TRANS') e.intr = true;
    const act = NOT_PHYSICAL.has(l) ? null : actOf(meaning);
    if (act) { e.act = act; e.actFrom = 'gloss'; }
    return { kind: 'verb', e, rank, forms: () => verbForms(e) };
  }
  if (pos === 'PREP' && st[0]) return { kind: 'prep', e: { l: st[0], gov: (rest[1] || '').toLowerCase() }, rank, forms: () => [{ form: st[0] }] };
  if (pos === 'CONJ' && st[0]) return { kind: 'conj', e: { l: st[0] }, rank, forms: () => [{ form: st[0] }] };
  if (pos === 'V') {
    const kind = rest[3] || '', dep = kind === 'DEP', [s1, s2, s3, s4] = st;
    if (['IMPERS', 'PERFDEF'].includes(kind) || !s1 || !s2) return null;   // semideponents (audeo, soleo) keep an active present
    let c = null, p1, inf;
    if (a === 1 && b === 1) { c = 1; p1 = s1 + (dep ? 'or' : 'o'); inf = s2 + (dep ? 'ari' : 'are'); }
    else if (a === 2 && b === 1) { c = 2; p1 = s1 + (dep ? 'eor' : 'eo'); inf = s2 + (dep ? 'eri' : 'ere'); }
    else if (a === 3 && b === 1) { c = s1.endsWith('i') ? '3io' : 3; p1 = s1 + (dep ? 'or' : 'o'); inf = s2 + (dep ? 'i' : 'ere'); }
    else if (a === 3 && b === 4) { c = 4; p1 = s1 + (dep ? 'or' : 'o'); inf = s2 + (dep ? 'iri' : 'ire'); }
    if (!c) return null;
    const e = { l: p1, c, pp: [p1, inf, dep || !s3 ? null : s3 + 'i', s4 ? s4 + 'um' : null], gloss: gloss(meaning) };
    if (kind === 'SEMIDEP') e.pp[2] = null;
    if (dep) e.dep = true;
    if (kind === 'INTRANS' || INTR_GLOSS.test(meaning.trim().toLowerCase().split(/[;,(]/)[0].trim())) e.intr = true;
    const act = NOT_PHYSICAL.has(p1) ? null : actOf(meaning);
    if (act) { e.act = act; e.actFrom = 'gloss'; }
    return { kind: 'verb', e, rank, forms: () => verbForms(e) };
  }
  return null;
}

// a word also counts as this entry's if it is one of the entry's stems plus a regular ending of its kind
// (our generator makes the present system; Pliny writes perfects, imperfects, comparatives too)
const E = (s) => s.split(' ');
const NOUN_END = new Set(E('a ae am as is arum us i o um os orum er is em e es ibus ium u ui uum ei ebus erum ia im'));
const ADJ_END = new Set([...NOUN_END, ...E('ior ius ioris iori iorem iore iores iorum ioribus issimus issima issimum issimi issimae issimo issimos issimas issimis errimus errima errimum illimus ius iter ter e ia ium'), '']);
const PRES = 'o or as at amus atis ant abam abas abat abamus abatis abant abo abis abit abimus abitis abunt em es et emus etis ent arem ares aret arent are ari atur antur abatur abantur abitur abuntur aretur arentur ans antis anti antem ante antes antium antibus andus anda andum andi ando andae andos andas andis andorum andarum eo es et emus etis ent ebam ebas ebat ebamus ebatis ebant ebo ebis ebit ebimus ebitis ebunt eam eas eat eamus eatis eant erem eres eret erent ere eri etur entur ebatur ebantur eatur eantur ens entis enti entem ente entes entium entibus endus enda endum endi endo endae endos endas endis is it imus itis unt am at amus atis ant itur untur atur antur iam ies iet iemus ietis ient iebam iebas iebat iebant iens ientis iendus ienda iendum io iunt iuntur ire iri itur iatur iantur iar ietur i e ar ere eretur erentur';
const PERF = 'i isti it imus istis erunt ere eram eras erat eramus eratis erant ero eris erit erimus eritis erint erim isse issem isses isset issemus issetis issent';
const SUP = 'us a um i o os as is ae orum arum ui urus ura urum uri uros uras uris u';
const VERB_PRES = new Set(E(PRES)), VERB_PERF = new Set(E(PERF)), VERB_SUP = new Set(E(SUP));
function stemHits(line, kind) {
  const st = [0, 1, 2, 3].map(k => line.slice(k * 19, k * 19 + 19).trim()).map(s => s === 'zzz' ? '' : norm(s));
  const sets = kind === 'verb' ? [VERB_PRES, VERB_PRES, VERB_PERF, VERB_SUP] : kind === 'adj' ? [ADJ_END, ADJ_END, ADJ_END, ADJ_END] : [NOUN_END, NOUN_END, NOUN_END, NOUN_END];
  const hits = [];
  st.forEach((stem, k) => { if (stem.length < 3) return; for (const w of byPrefix.get(stem.slice(0, 3)) || []) if (w.startsWith(stem) && sets[k].has(w.slice(stem.length))) hits.push(w); });
  return hits;
}
const byPrefix = new Map();
for (const w of book1) { const k = w.slice(0, 3); if (!byPrefix.has(k)) byPrefix.set(k, []); byPrefix.get(k).push(w); }

const keep = new Map();      // lemma -> best entry
let n = 0;
for (const raw of fs.readFileSync(dictPath, 'latin1').split(/\r?\n/)) {
  if (raw.length < 80) continue;
  const cs = convert(raw);
  if (!cs) continue;
  for (const c of [].concat(cs)) {
  n++;
  // a hand verb and an irregular one with the same first form (volo "fly", volo "want") are both kept
  if (handKinds.has(c.kind + '|' + c.e.l) && !(c.kind === 'verb' && typeof c.e.c === 'string' && c.e.c !== '3io') || handParticles.has(c.e.l) && (c.kind === 'prep' || c.kind === 'conj')) continue;
  let forms; try { forms = c.forms(); } catch { continue; }
  const regular = ['noun', 'adj'].includes(c.kind) && c.e.d !== 'fixed' || c.kind === 'verb' && typeof c.e.c !== 'string' || c.e.c === '3io';
  const hits = [...forms.filter(f => book1.has(f.form)).map(f => f.form), ...(regular ? stemHits(raw, c.kind) : [])];
  if (!hits.length) continue;
  const key = c.kind === 'prep' ? c.e.l + '|' + c.e.gov : [c.kind, c.e.l, c.e.d, c.e.g, c.e.st, c.e.gen, c.e.c].join('|');   // homographs that decline differently are kept apart
  const prev = keep.get(key);
  if (!prev || c.rank < prev.rank) keep.set(key, { ...c, hits: new Set(hits) });
  }
}
const out = { source: "Every word of Pliny, NH volumes 1 and 2 (books 1 to 7), lemmatised with William Whitaker's WORDS (DICTLINE.GEN; free for any use)", nouns: [], adjectives: [], verbs: [], adverbs: [], prepositions: [], conjunctions: [] };
const covered = new Set();
// a lemma that is both noun and verb etc. keeps each reading; the same lemma twice in one kind keeps the commonest
const seenL = new Set();
for (const c of [...keep.values()].sort((x, y) => x.rank - y.rank)) {
  c.hits.forEach(h => covered.add(h));
  if (c.kind === 'prep') { out.prepositions.push([c.e.l, c.e.gov]); continue; }
  if (c.kind === 'conj') { out.conjunctions.push(c.e.l); continue; }
  // a homograph of another lemma (liber "book" beside liber "free") is told apart by a mark: liber²
  if (handLemmas.has(norm(c.e.l)) || seenL.has(c.e.l)) { let k = 2; while (seenL.has(c.e.l + '⁰¹²³⁴⁵⁶⁷⁸⁹'[k])) k++; c.e.l += '⁰¹²³⁴⁵⁶⁷⁸⁹'[k]; }
  seenL.add(c.e.l);
  out[{ noun: 'nouns', adj: 'adjectives', verb: 'verbs', adv: 'adverbs' }[c.kind]].push(c.e);
}
for (const k of ['nouns', 'adjectives', 'verbs', 'adverbs']) out[k].sort((x, y) => x.l.localeCompare(y.l));
out.conjunctions = [...new Set(out.conjunctions)];
// every word means something to the magic: what it does or names in the world, or why it cannot
for (const e of out.verbs) if (!e.act) { const m = NOT_PHYSICAL.has(e.l) ? 'relation' : verbMeaning(e.gloss); if (REALMS.has(m)) e.realm = m; else { e.act = m; e.actFrom = 'sense'; } }
for (const e of out.nouns) Object.assign(e, nounMeaning(e.gloss, e.l));
for (const e of out.adjectives) Object.assign(e, adjMeaning(e.gloss));
fs.writeFileSync(path.join(root, 'data/lexicon.wide.json'), JSON.stringify(out));
const miss = [...book1].filter(w => !covered.has(w));
console.log(`${n} dictionary entries read; kept ${out.nouns.length} nouns, ${out.adjectives.length} adjectives, ${out.adverbs.length} adverbs, ${out.verbs.length} verbs (${out.verbs.filter(v => v.act).length} with a physical act from their gloss)`);
console.log(`books 1-7 forms: ${book1.size}; covered ${covered.size}; not lemmatised ${miss.length} (names, particles, irregulars), e.g. ${miss.slice(0, 40).join(' ')}`);
if (process.argv[3] === '--misses') fs.writeFileSync(process.argv[4], miss.join('\n'));
