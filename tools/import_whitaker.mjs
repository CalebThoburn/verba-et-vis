#!/usr/bin/env node
// Widen the vocabulary to every word Pliny uses in book 1 (his table of contents, NH 1).
// Each word of book 1 is lemmatised against William Whitaker's WORDS dictionary (DICTLINE.GEN,
// "permission is hereby freely given for any and all use of program and data"): every dictionary
// entry is turned into our own lexicon format, all its forms are generated with our own grammar,
// and the entry is kept if Pliny's book 1 contains one of them.
// usage: node tools/import_whitaker.mjs /path/to/DICTLINE.GEN   -> data/lexicon.book1.json
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { nounForms, adjForms, verbForms, norm } from '../src/latin.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dictPath = process.argv[2];
if (!dictPath) { console.error('usage: node tools/import_whitaker.mjs DICTLINE.GEN'); process.exit(1); }
const hand = JSON.parse(fs.readFileSync(path.join(root, 'data/lexicon.src.json'), 'utf8'));
const handLemmas = new Set([...hand.nouns, ...hand.adjectives, ...hand.verbs].map(e => norm(e.l)));

// every word form in book 1 (section numbers and page refs are not words)
const book1 = new Set();
for (const line of fs.readFileSync(path.join(root, 'data/pliny/nh01.txt'), 'utf8').split('\n')) {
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
  if (pos === 'N') {
    const g = GEN[rest[3]] || 'm', [s1, s2] = st;
    let e = null;
    if (a === 1 && b === 1) e = { l: s1 + 'a', d: 1, g };
    else if (a === 2 && (b === 1 || b === 4) && g !== 'n') e = { l: s1 + 'us', d: 2, g };
    else if (a === 2 && (b === 2 || b === 4)) e = { l: s1 + 'um', d: 2, g: 'n' };
    else if (a === 2 && b === 3) e = { l: s1, d: 2, g, st: s2 };
    else if (a === 3 && (b === 1 || b === 3) && g !== 'n') e = { l: s1, d: 3, g, gen: s2 + 'is', ...(b === 3 ? { i: true } : {}) };
    else if (a === 3 && (b === 2 || b === 4)) e = { l: s1, d: 3, g: 'n', gen: s2 + 'is', ...(b === 4 ? { i: true } : {}) };
    else if (a === 4 && b === 1) e = { l: s1 + 'us', d: 4, g };
    else if (a === 4 && b === 2) e = { l: s1 + 'u', d: '4n', g: 'n' };
    else if (a === 5 && b === 1) e = { l: s1 + 'es', d: 5, g: 'f' };
    if (!e || !s1) return null;
    return { kind: 'noun', e: { ...e, gloss: gloss(meaning) }, rank, forms: () => nounForms(e) };
  }
  if (pos === 'ADJ' && rest[3] === 'POS' || pos === 'ADJ' && st[2] && st[3]) {
    const [s1, s2] = st;
    let e = null;
    if (a === 1 && b === 1) e = { l: s1 + 'us', d: 12, st: s2 };
    else if (a === 1 && b === 2) e = { l: s1, d: 12, st: s2 };
    else if (a === 3 && b === 1) e = { l: s1, d: 3, n: s1, gen: s2 + 'is' };
    else if (a === 3 && b === 2) e = { l: s1 + 'is', d: 3, n: s1 + 'e', gen: s2 + 'is' };
    else if (a === 3 && b === 3) e = { l: s1, d: 3, n: s2 + 'e', gen: s2 + 'is' };
    if (!e || !s1) return null;
    return { kind: 'adj', e: { ...e, gloss: gloss(meaning) }, rank, forms: () => adjForms(e) };
  }
  if (pos === 'ADV' && (rest[1] === 'POS' || !rest[1]) && st[0]) {
    const e = { l: st[0], gloss: gloss(meaning) };
    return { kind: 'adv', e, rank, forms: () => [{ form: st[0] }] };
  }
  if (pos === 'V') {
    const kind = rest[3] || '', dep = kind === 'DEP', [s1, s2, s3, s4] = st;
    if (['IMPERS', 'SEMIDEP', 'PERFDEF'].includes(kind) || !s1 || !s2) return null;
    let c = null, p1, inf;
    if (a === 1 && b === 1) { c = 1; p1 = s1 + (dep ? 'or' : 'o'); inf = s2 + (dep ? 'ari' : 'are'); }
    else if (a === 2 && b === 1) { c = 2; p1 = s1 + (dep ? 'eor' : 'eo'); inf = s2 + (dep ? 'eri' : 'ere'); }
    else if (a === 3 && b === 1) { c = s1.endsWith('i') ? '3io' : 3; p1 = s1 + (dep ? 'or' : 'o'); inf = s2 + (dep ? 'i' : 'ere'); }
    else if (a === 3 && b === 4) { c = 4; p1 = s1 + (dep ? 'or' : 'o'); inf = s2 + (dep ? 'iri' : 'ire'); }
    if (!c) return null;
    const e = { l: p1, c, pp: [p1, inf, dep || !s3 ? null : s3 + 'i', s4 ? s4 + 'um' : null], gloss: gloss(meaning) };
    if (dep) e.dep = true;
    if (kind === 'INTRANS') e.intr = true;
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
  const c = convert(raw);
  if (!c) continue;
  n++;
  if (handLemmas.has(c.e.l)) continue;
  let forms; try { forms = c.forms(); } catch { continue; }
  const hits = [...forms.filter(f => book1.has(f.form)).map(f => f.form), ...(c.kind === 'adv' ? [] : stemHits(raw, c.kind))];
  if (!hits.length) continue;
  const prev = keep.get(c.e.l);
  if (!prev || c.rank < prev.rank) keep.set(c.e.l, { ...c, hits: new Set(hits) });
}
const out = { source: "Every word of Pliny, NH book 1, lemmatised with William Whitaker's WORDS (DICTLINE.GEN; free for any use)", nouns: [], adjectives: [], verbs: [], adverbs: [] };
const covered = new Set();
for (const c of keep.values()) { out[{ noun: 'nouns', adj: 'adjectives', verb: 'verbs', adv: 'adverbs' }[c.kind]].push(c.e); c.hits.forEach(h => covered.add(h)); }
for (const k of ['nouns', 'adjectives', 'verbs', 'adverbs']) out[k].sort((x, y) => x.l.localeCompare(y.l));
fs.writeFileSync(path.join(root, 'data/lexicon.book1.json'), JSON.stringify(out));
const miss = [...book1].filter(w => !covered.has(w));
console.log(`${n} dictionary entries read; kept ${out.nouns.length} nouns, ${out.adjectives.length} adjectives, ${out.adverbs.length} adverbs, ${out.verbs.length} verbs (${out.verbs.filter(v => v.act).length} with a physical act from their gloss)`);
console.log(`book 1 forms: ${book1.size}; covered ${covered.size}; not lemmatised ${miss.length} (names, particles, irregulars), e.g. ${miss.slice(0, 40).join(' ')}`);
if (process.argv[3] === '--misses') fs.writeFileSync(process.argv[4], miss.join('\n'));
