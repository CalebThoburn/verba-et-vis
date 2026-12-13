#!/usr/bin/env node
// Builds data/codex.json from Pliny's text:
//  * which lemmas of the lexicon Pliny actually uses (unattested lemmas are cut from the magic),
//  * how often, in which books, and the passages that best "define" each word,
//  * for every composite thing, the passage that best names it together with its parts.
// usage: node tools/build_codex.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Lexicon, norm } from '../src/latin.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = JSON.parse(fs.readFileSync(path.join(root, 'data/lexicon.src.json'), 'utf8'));
const book1Path = path.join(root, 'data/lexicon.book1.json');
if (fs.existsSync(book1Path)) src.extra = JSON.parse(fs.readFileSync(book1Path, 'utf8'));
const comp = JSON.parse(fs.readFileSync(path.join(root, 'data/compositions.src.json'), 'utf8'));
const plinyDir = path.join(root, 'data/pliny');

const passages = [];
for (const f of fs.readdirSync(plinyDir).filter(f => /^nh\d+\.txt$/.test(f)).sort()) {
  for (const line of fs.readFileSync(path.join(plinyDir, f), 'utf8').split('\n')) {
    if (!line) continue;
    const [ref, text] = line.split('\t');
    const toks = norm(text).replace(/[^a-z]+/g, ' ').trim().split(' ');
    passages.push({ ref, book: +ref.split('.')[0], text, toks });
  }
}
console.log(passages.length, 'passages');

const lex = new Lexicon(src);               // unfiltered
const lemmas = [...src.nouns, ...src.adjectives, ...src.verbs.filter(v => v.c !== 'sum' && v.c !== 'fio')];
const wide = src.extra ? [...src.extra.nouns, ...src.extra.adjectives, ...src.extra.verbs].filter(e => lex.entries.get(e.l)?.wide) : [];
// token -> passages it occurs in (so thousands of lemmas can be counted quickly)
const where = new Map();
passages.forEach((p, i) => { for (const t of new Set(p.toks)) { if (!where.has(t)) where.set(t, []); where.get(t).push(i); } });
const CUES = new Set(['est', 'sunt', 'uocant', 'appellant', 'uocatur', 'appellatur', 'natura', 'genera', 'constat', 'fit', 'fiunt', 'quod', 'quae']);

function excerpt(text, formsSet, max = 360) {
  const words = text.split(/\s+/);
  let at = words.findIndex(w => formsSet.has(norm(w).replace(/[^a-z]/g, '')));
  if (at < 0) at = 0;
  let start = Math.max(0, at - 18), end = Math.min(words.length, start + 60);
  let s = words.slice(start, end).join(' ');
  if (s.length > max) s = s.slice(0, max).replace(/\s+\S*$/, '');
  return (start > 0 ? '… ' : '') + s + (end < words.length ? ' …' : '');
}

const out = { source: 'C. Plinius Secundus, Naturalis Historia, ed. K. Mayhoff (Teubner 1906), TEI via Perseus Digital Library (CC BY-SA)', lemmas: {}, dropped: [], compositions: {} };
for (const e of [...lemmas, ...wide]) {
  const isWide = !lemmas.includes(e);
  const forms = new Set(lex.formsOf(e.l));
  // forms shorter than 3 letters ("os", "a") would match unrelated words: count them only in passages that also have a longer form
  const strong = new Set([...forms].filter(f => f.length >= 3 || f === e.l));
  let count = 0; const books = {}; const scored = [];
  const idx = new Set(); for (const f of strong) for (const i of where.get(f) || []) idx.add(i);
  for (const i of idx) {
    const p = passages[i];
    let n = 0;
    for (const t of p.toks) if (strong.has(t)) n++;
    if (!n) continue;
    count += n; books[p.book] = (books[p.book] || 0) + n;
    if (p.book === 1) continue; // book 1 is Pliny's table of contents: attests, but defines nothing
    let cue = 0; for (const t of p.toks) if (CUES.has(t)) cue++;
    const pref = e.books?.includes(p.book) ? 4 : 0;
    scored.push({ p, s: n * 3 + Math.min(cue, 4) + pref - p.text.length / 500 });
  }
  if (!count) { if (isWide) count = 1; else { out.dropped.push(e.l); continue; } }   // a book-1 word is attested by definition
  scored.sort((a, b) => b.s - a.s);
  // the wider vocabulary keeps one short passage each, so the codex stays small enough to load
  out.lemmas[e.l] = isWide
    ? { count, books, wide: 1, passages: scored.slice(0, 1).map(({ p }) => ({ ref: p.ref, text: excerpt(p.text, strong, 220) })) }
    : { count, books, passages: scored.slice(0, 3).map(({ p }) => ({ ref: p.ref, text: excerpt(p.text, strong) })) };
}

// compositions: for every thing and every sub-group, the passage where it and the most of its parts are named together
const formsFor = (l) => { const f = new Set(lex.formsOf(l).filter(x => x.length >= 3 || x === l)); return f; };
function cite(key, lemma, alts, partNames) {
  const sets = { [lemma]: formsFor(lemma) };
  for (const a of alts || []) formsFor(a).forEach(f => sets[lemma].add(f));
  for (const p of partNames) if (!sets[p]) sets[p] = formsFor(p);
  let best = null;
  for (const p of passages) {
    if (p.book === 1) continue;
    const found = Object.entries(sets).filter(([, s]) => p.toks.some(t => s.has(t))).map(([l]) => l);
    if (!found.includes(lemma) && found.length < 3) continue;
    const score = found.length * 10 + (found.includes(lemma) ? 15 : 0) - p.text.length / 400;
    if (!best || score > best.score) best = { score, p, found };
  }
  if (!best) return;
  const all = new Set(); best.found.forEach(l => sets[l].forEach(f => all.add(f)));
  out.compositions[key] = { ref: best.p.ref, named: best.found, of: partNames.length + 1, text: excerpt(best.p.text, all, 520) };
}
function walkThing(key, node, lemma) {
  const kids = node.parts || [];
  const partNames = [...new Set(kids.map(p => p.n))];
  if (partNames.length) cite(key, lemma, [...(node.alt || []), ...(node.aka || [])], partNames);
  for (const k of kids) {
    if (!out.lemmas[k.n] && !comp.materials[k.n]) console.warn(`  ! part "${k.n}" of ${key} is not an attested lemma`);
    if ((k.parts || []).length && !out.compositions[`${k.n}`]) walkThing(`${key}/${k.n}`, k, k.n);
  }
}
for (const [name, thing] of Object.entries(comp.things)) walkThing(name, thing, thing.lemma);

fs.writeFileSync(path.join(root, 'data/codex.json'), JSON.stringify(out));
console.log(Object.keys(out.lemmas).length, 'lemmas attested;', 'dropped (never in Pliny):', out.dropped.join(', ') || 'none');
for (const [k, v] of Object.entries(out.compositions)) console.log(`  ${k.padEnd(18)} ${v.ref.padEnd(11)} names ${v.named.join(', ')} (${v.named.length}/${v.of})`);
