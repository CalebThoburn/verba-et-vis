#!/usr/bin/env node
// What every word of the wider vocabulary means to the magic, settled from its Latin first.
//
//   1. Latin: Lewis & Short's synonyms ("cf.: rumpo") and opposites ("opp. surgo") lead back to words whose meaning
//      is already settled: the hand-made lexicon, or words settled earlier the same way (followed to a fixed point).
//      An opposite gives the inverse act or state.
//   2. Latin: a compound verb does what its simple verb does (de-fluo, re-fluo), its prefix saying how.
//   3. Only where the Latin says nothing usable: English, Whitaker's first sense, then L&S's.
//
// Each word keeps where its meaning came from (e.from). L&S's own grammar decides whether a verb takes an
// object (v. a. / v. n.), where it says.
//
// usage: node tools/assign_meanings.mjs        (after import_whitaker.mjs and import_ls.mjs)
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { verbMeaning, nounMeaning, adjMeaning, REALMS } from './meanings.mjs';
import { INVERSE, PREFIXES } from '../src/latin.js';
import { KINDS, HAND_KIND } from '../src/wards.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, 'data', f)));
const src = read('lexicon.src.json'), wide = read('lexicon.wide.json'), LS = read('lexicon.ls.json').words;
const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/j/g, 'i').replace(/v/g, 'u');
const bare = (l) => norm(l).replace(/[²³⁴⁵⁶⁷⁸⁹\d]/g, '');

// glosses whose first words mislead ("fall in love", "cast lots", "join company")
const NOT_PHYSICAL = new Set(['adamo', 'obsolesco', 'sortior', 'umbro', 'comitor', 'consentio', 'interrumpo', 'auctoro', 'uersor', 'reiecto']);
// L&S compares these with a word whose meaning in the game is narrower than the comparison (parco "spare" with
// mitto, libero "free" with levo, sermo "speech" with lingua): the comparison is not a sameness of act
const LOOSE = new Set(['parco', 'tempero', 'libero', 'sermo', 'rudis', 'secundus', 'contueor', 'rarus']);
// meanings that belong to the game, not to the word: the practice dummy, the caster's own strength, force words
const OWN = (m) => !m || ['dummy', 'energy'].includes(m.ref) || ['strong', 'weak', 'near', 'mine', 'yours', 'all'].includes(m.mod) || m.act === 'ward';

// ---------------------------------------------------------------- what is already settled: the hand-made lexicon
const known = new Map();          // lemma -> { kind, m: {act|realm|ref|absent|state|desc|mod|quality}, watch }
const byBare = new Map();         // bare spelling -> [lemma]
const index = (l) => { const b = bare(l); if (!byBare.has(b)) byBare.set(b, []); byBare.get(b).push(l); };
const kindOf = new Map();
for (const e of src.verbs) { kindOf.set(e.l, 'verb'); index(e.l); const hk = bare(e.l); known.set(e.l, { kind: 'verb', m: e.act ? { act: e.act } : e.state ? { act: e.state } : null, watch: hk in HAND_KIND ? HAND_KIND[hk] : undefined }); }
for (const e of src.nouns) { kindOf.set(e.l, 'noun'); index(e.l); if (e.ref) known.set(e.l, { kind: 'noun', m: { ref: e.ref } }); }
for (const e of src.adjectives) { kindOf.set(e.l, 'adj'); index(e.l); if (e.state || e.mod) known.set(e.l, { kind: 'adj', m: e.state ? { state: e.state } : { mod: e.mod } }); }
const all = [['verb', wide.verbs], ['noun', wide.nouns], ['adj', wide.adjectives]];
for (const [k, list] of all) for (const e of list) { if (!kindOf.has(e.l)) kindOf.set(e.l, k); index(e.l); }

// clear what an earlier run decided
const FIELDS = ['act', 'actFrom', 'realm', 'ref', 'absent', 'state', 'desc', 'quality', 'watch', 'from', 'prefix', 'simple'];
for (const [, list] of all) for (const e of list) for (const f of FIELDS) delete e[f];

const settle = (e, kind, m, from, watch) => { Object.assign(e, m); e.from = from; if (kind === 'verb' && watch !== undefined) e.watch = watch; known.set(e.l, { kind, m, watch }); };
const settledOf = (w, kind) => (byBare.get(w) || []).map(l => [l, known.get(l)]).find(([, x]) => x && x.kind === kind && (x.m || x.watch));
const invert = (kind, m) => kind === 'verb' && m?.act && INVERSE[m.act] ? { act: INVERSE[m.act] } : kind === 'adj' && m?.state && INVERSE[m.state] ? { state: INVERSE[m.state] } : null;

// ---------------------------------------------------------------- 1. Latin synonyms and opposites, to a fixed point
let rounds = 0, changed = true;
while (changed && rounds++ < 8) {
  changed = false;
  for (const [kind, list] of all) for (const e of list) {
    if (known.has(e.l) || NOT_PHYSICAL.has(e.l) || LOOSE.has(e.l)) continue;
    const ls = LS[e.l]; if (!ls) continue;
    let done = false;
    for (const w of ls.syn) {
      const hit = settledOf(w, kind); if (!hit || OWN(hit[1].m)) continue;
      settle(e, kind, hit[1].m, `Latin: cf. ${hit[0]}`, hit[1].watch); done = changed = true; break;
    }
    if (done) continue;
    for (const w of ls.opp) {
      const hit = settledOf(w, kind), m = hit && invert(kind, hit[1].m); if (!m) continue;
      settle(e, kind, m, `Latin: opp. ${hit[0]}`, undefined); changed = true; break;
    }
  }
}

// ---------------------------------------------------------------- 2. compound verbs: de-fluo flows as fluo does
for (const e of wide.verbs) {
  if (known.has(e.l) || NOT_PHYSICAL.has(e.l) || e.c === 'sumc') continue;
  const w = norm(e.l);
  for (const [p] of PREFIXES) {
    if (!w.startsWith(p) || w.length - p.length < 3) continue;
    const rest = w.slice(p.length);
    const hit = [rest, rest.replace(/^([^aeiou]*)[ei]/, '$1a'), rest.replace(/^e/, 'a'), rest.replace(/^i/, 'a')].map(r => settledOf(r, 'verb')).find(h => h && h[1].m?.act && !OWN(h[1].m));
    if (!hit) continue;
    // the dictionary must agree that the compound is still that act: L&S compares it, or its sense names it
    const simpleSense = String(src.verbs.find(v => v.l === hit[0])?.gloss || wide.verbs.find(v => v.l === hit[0])?.gloss || '').toLowerCase().split(/[;,/ ]/)[0];
    // (Whitaker's sense, not L&S's: the two may describe different homographs, con-cīdo "cut up" and con-cĭdo "fall")
    const agrees = (LS[e.l]?.syn || []).includes(bare(hit[0])) || (simpleSense && String(e.gloss || '').toLowerCase().split(';').slice(0, 2).join(';').includes(simpleSense));
    if (!agrees) break;
    settle(e, 'verb', hit[1].m, `Latin: ${p}- + ${hit[0]}`, hit[1].watch);
    e.prefix = p; e.simple = hit[0];
    break;
  }
}

// ---------------------------------------------------------------- 3. where the Latin says nothing usable: English
const englishKind = (g) => { const s = String(g || '').toLowerCase().split(/[;,(]/)[0].trim(); for (const [k, re] of KINDS) if (re.test(s)) return k; return null; };
for (const [kind, list] of all) for (const e of list) {
  const ls = LS[e.l];
  // Whitaker's English before L&S's for this: its first sense is the common one, and the rules are made for its
  // wording; L&S's first English sense is often the oldest or most literal one ("Italia" as a person, "lutum" as a weed)
  const tries = (e.gloss ? [[e.gloss, 'English: Whitaker']] : [[ls?.en, 'English: Lewis & Short']]).filter(([g]) => g);
  if (kind === 'verb') {
    if (!known.has(e.l)) {
      let m = null, from = null;
      if (NOT_PHYSICAL.has(e.l)) { m = 'relation'; from = 'English: Whitaker'; }
      for (const [g, f] of tries) { if (m) break; const x = verbMeaning(g, true); if (x) { m = x; from = f; } }
      if (!m) { m = 'relation'; from = 'nothing plain in either dictionary'; }
      settle(e, kind, REALMS.has(m) ? { realm: m } : { act: m }, from, undefined);
    }
    // what a ward can watch of it: from its Latin if that settled it, else the English sense
    if (e.watch === undefined) { let k = null; for (const [g] of tries) { k = englishKind(g); if (k) break; } e.watch = k; }
    // L&S's grammar: v. n. takes no object
    if (ls?.vt === 'n') e.intr = true; else if (ls?.vt === 'a' || ls?.vt === 'an') delete e.intr;
  }
  if (kind === 'noun' && !known.has(e.l)) {
    let m = null, from = null;
    for (const [g, f] of tries) { const x = nounMeaning(g, e.l, true); if (x) { m = x; from = f; break; } }
    if (!m) { m = nounMeaning(tries[0]?.[0] || '', e.l); from = tries[0]?.[1] || 'nothing plain in either dictionary'; }
    settle(e, kind, m, from);
  }
  if (kind === 'adj' && !known.has(e.l)) {
    let m = null, from = null;
    for (const [g, f] of tries) { const x = adjMeaning(g, true); if (x) { m = x; from = f; break; } }
    if (!m) { m = { quality: true }; from = tries[0]?.[1] || 'English: Whitaker'; }
    settle(e, kind, m, from);
  }
}

fs.writeFileSync(path.join(root, 'data/lexicon.wide.json'), JSON.stringify(wide));
const count = (f) => { const c = {}; for (const [, list] of all) for (const e of list) { const k = f(e); c[k] = (c[k] || 0) + 1; } return c; };
console.log(`${rounds} rounds of Latin synonyms. Meanings by source:`, count(e => e.from.startsWith('Latin') ? 'Latin' : e.from));
