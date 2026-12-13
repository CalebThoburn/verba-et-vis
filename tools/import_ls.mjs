#!/usr/bin/env node
// The Latin side of Lewis & Short (A Latin Dictionary, 1879), for every lemma the game knows:
//   syn    – the Latin words it is compared with ("cf.: rumpo, diffringo")
//   opp    – the Latin words set against it ("opp. surgo, sto")
//   pliny  – Pliny's own sentences that use it: [NH book.section, the words L&S quotes, the whole sentence if found]
//   en     – L&S's first English sense: kept only as a last resort, where the Latin says nothing usable
//
// Source: Perseus Digital Library, PerseusDL/lexica, lat.ls.perseus-eng1.xml, CC BY-SA 4.0.
// The file this writes (data/lexicon.ls.json) is derived from it and shares that licence.
//
// usage: node tools/import_ls.mjs /path/to/lat.ls.perseus-eng1.xml
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/j/g, 'i').replace(/v/g, 'u');
const bare = (l) => norm(l).replace(/[²³⁴⁵⁶⁷⁸⁹\d]/g, '');

// every lemma the game knows, by its bare spelling, with its kind
const src = JSON.parse(fs.readFileSync(path.join(root, 'data/lexicon.src.json')));
const wide = JSON.parse(fs.readFileSync(path.join(root, 'data/lexicon.wide.json')));
const known = new Map();               // bare -> [{ l, kind }]
const put = (l, kind) => { const b = bare(l); if (!known.has(b)) known.set(b, []); known.get(b).push({ l, kind }); };
for (const e of src.nouns) put(e.l, 'noun'); for (const e of src.adjectives) put(e.l, 'adj'); for (const e of src.verbs) put(e.l, 'verb');
for (const e of wide.nouns) put(e.l, 'noun'); for (const e of wide.adjectives) put(e.l, 'adj'); for (const e of wide.verbs) put(e.l, 'verb');

const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const kindOf = (head) => /\bv\. ?(?:a|n|dep|freq|inch|impers)\b|\bv\. a\.|\d\s*,?\s*v\./.test(head) || /<pos>v\./.test(head) ? 'verb' : /\badj\b|<pos>adj/.test(head) ? 'adj' : 'noun';
const listAfter = (text, re) => {
  const out = [];
  for (const m of text.matchAll(re)) for (const w of m[1].split(/,|\band\b|\bor\b|\betc\b/)) { const x = bare(w.trim().replace(/[^a-zA-Zāēīōūăĕĭŏŭ]/g, '')); if (x.length > 1) out.push(x); }
  return out;
};

// Pliny's text, passage by passage ("18.1.72" -> book 18, section 72): L&S often quotes only a few words
const NH = new Map();
for (const f of fs.readdirSync(path.join(root, 'data/pliny')).filter(f => /^nh\d+\.txt$/.test(f)))
  for (const line of fs.readFileSync(path.join(root, 'data/pliny', f), 'utf8').split('\n')) {
    const [ref, text] = line.split('\t'); if (!text) continue;
    const [b, , sec] = ref.replace(/\?$/, '').split('.'); if (sec) NH.set(`${b}.${sec}`, (NH.get(`${b}.${sec}`) || '') + ' ' + text);
  }
/** The whole sentence of Pliny's that L&S's words come from, or the words themselves. */
function sentence(ref, q, lemma) {
  const text = NH.get(ref); if (!text) return q;
  const words = norm(q).split(/[^a-z]+/).filter(w => w.length > 3).sort((a, b) => b.length - a.length);
  const stem = bare(lemma).slice(0, Math.max(3, bare(lemma).length - 2));
  const ss = text.split(/(?<=[.;?!])\s+/);
  const hit = ss.find(x => words.length && words.every(w => norm(x).includes(w)) && (words.length >= 2 || norm(x).includes(stem)));
  if (!hit) return q;
  const t = hit.trim();
  if (t.length <= 220) return t;
  // a long sentence: the clause around the word, from the comma before to the comma after
  const at = Math.max(0, norm(t).indexOf(words[0] || stem));
  const from = Math.max(0, t.lastIndexOf(',', Math.max(0, at - 60)) + 1), to = t.indexOf(',', at + 60);
  return (from > 0 ? '… ' : '') + t.slice(from, to < 0 ? undefined : to).trim() + (to < 0 ? '' : ' …');
}

const out = {};
const xml = fs.readFileSync(process.argv[2], 'utf8');
let entries = 0;
for (const m of xml.matchAll(/<entryFree[^>]*key="([^"]+)"[^>]*>([\s\S]*?)<\/entryFree>/g)) {
  entries++;
  const key = bare(m[1]), body = m[2];
  const mine = known.get(key);
  if (!mine) continue;
  const head = body.slice(0, 600), itype = strip((body.match(/<itype>([\s\S]*?)<\/itype>/) || [, ''])[1]);
  const kind = /\b[1-4]\s*$/.test(itype) || /\b(?:dep|v\. ?a|v\. ?n)\b/.test(strip(body.slice(0, 3000)).slice(0, 700)) ? 'verb' : kindOf(head);
  const all = mine.filter(x => x.kind === kind && !out[x.l]);
  const who = all[0] || (mine.length === 1 && !out[mine[0].l] ? mine[0] : null);
  if (!who) continue;                                          // the first homograph of the right kind
  // the definition proper: the entry without its quotations and references
  const senses = body.slice(Math.max(0, body.indexOf('<sense')));          // the senses, not the etymology before them
  const defText = strip(senses.replace(/\[[^\]]*\]/g, ' ').replace(/<cit>[\s\S]*?<\/cit>/g, ' ').replace(/<bibl[\s\S]*?<\/bibl>/g, ' ').replace(/<etym>[\s\S]*?<\/etym>/g, ' ')).slice(0, 2500);
  const self = bare(who.l), isKnown = (w) => w !== self && known.has(w);
  // a comparison is a list of Latin words, and nothing else, closed by ")" or ";": "(cf.: mano, labor, etc.)"
  const LIST = '((?:[a-zāēīōūăĕĭŏŭ]{3,}(?:,\\s*|\\s+and\\s+|\\s+or\\s+)?)+?)(?:,?\\s*etc\\.?)?\\s*[);]';
  const syn = [...new Set(listAfter(defText, new RegExp('\\bcf\\.?(?:\\s*for syn\\.)?:?\\s*(?:also:?\\s*)?' + LIST, 'gi')).filter(isKnown))].slice(0, 6);
  const opp = [...new Set(listAfter(defText, new RegExp('\\bopp\\.?:?\\s*(?:to\\s*)?' + LIST, 'gi')).filter(isKnown))].slice(0, 4);
  // Pliny's sentences (Naturalis Historia is phi0978.phi001 in the Perseus references)
  const pliny = [];
  for (const c of body.matchAll(/<cit><quote lang="la">((?:(?!<\/quote>)[\s\S])*)<\/quote>((?:(?!<\/cit>)[\s\S])*?)<bibl n="urn:cts:latinLit:phi0978\.phi001:(\d+):(\d+)"/g)) {
    if (/<bibl/.test(c[2]) || /\b[A-Z][a-z]{0,5}\. /.test(strip(c[1]))) continue;      // the quotation is someone else's, or several
    const q = strip(c[1]).replace(/[,;:.]*\s*\betc\.?$/, '').replace(/[,;:.]+$/, '');
    if (q.split(' ').length >= 2 && pliny.length < 3) { const full = sentence(`${c[3]}.${c[4]}`, q, who.l); pliny.push(full === q ? [`${c[3]}.${c[4]}`, q] : [`${c[3]}.${c[4]}`, q, full]); }
  }
  // L&S's first English sense, only for when the Latin gives nothing
  const en = ((senses.replace(/<etym>[\s\S]*?<\/etym>/g, '').replace(/<cit>[\s\S]*?<\/cit>/g, '').match(/<hi rend="ital">([^<]{3,80})<\/hi>/g) || [])
    .map(strip).find(x => !/\.$/.test(x) && !/\b(sing|plur|gen|acc|abl|dat|nom|voc|part|pres|perf|fut|inf|fem|masc|neutr|comp|sup)\b/i.test(x) && /^[a-z]/.test(x) && /[a-z]{3}/.test(x)) || '').trim();
  // L&S's own grammar: v. a. (takes an object), v. n. (takes none), or both
  const h = strip(body.slice(0, 3000)).slice(0, 700), va = /\bv\. ?a\./.test(h) || /\ba\. and n\./.test(h), vn = /\bv\. ?n\./.test(h) || /\ba\. and n\./.test(h);
  const vt = kind === 'verb' ? (va && vn ? 'an' : va ? 'a' : vn ? 'n' : null) : null;
  for (const x of all.length ? all : [who]) out[x.l] = { syn, opp, pliny, en, ...(vt ? { vt } : {}) };
}
fs.writeFileSync(path.join(root, 'data/lexicon.ls.json'), JSON.stringify({ source: 'Lewis & Short, A Latin Dictionary (1879), Perseus Digital Library (PerseusDL/lexica), CC BY-SA 4.0', words: out }));
const vals = Object.values(out);
console.log(`${entries} L&S entries; matched ${vals.length} of ${[...known.values()].flat().length} lemmas: ${vals.filter(v => v.syn.length).length} with Latin synonyms, ${vals.filter(v => v.opp.length).length} with opposites, ${vals.filter(v => v.pliny.length).length} with Pliny's sentences, ${vals.filter(v => v.en).length} with an English sense`);
