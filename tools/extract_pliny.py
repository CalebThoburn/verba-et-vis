#!/usr/bin/env python3
"""Turn the Perseus TEI of Pliny's Naturalis Historia (Mayhoff 1906) into clean
plain text, one passage per line, keyed by book.chapter.section.

usage: python3 -I tools/extract_pliny.py <phi0978.phi001.perseus-lat2.xml> data/pliny
"""
import re, sys, json, pathlib
import xml.etree.ElementTree as ET

NS = {'t': 'http://www.tei-c.org/ns/1.0'}
T = '{http://www.tei-c.org/ns/1.0}'

def text_of(el, out, ref, passages):
    """Walk el in document order, skipping editorial notes, splitting at section milestones."""
    tag = el.tag.replace(T, '')
    if tag in ('note', 'head', 'pb'):
        pass
    elif tag == 'milestone':
        if el.get('unit') == 'section':
            flush(out, ref, passages)
            ref['sec'] = el.get('n')
    else:
        if tag == 'add' and out and (el.tail or '')[:1].isalpha() and re.search(r'[a-z]\n\s*$', out[-1]):
            # editor's supplement inside a word broken across a line: re-join it
            out[-1] = out[-1].rstrip()
        if el.text:
            out.append(el.text)
        for ch in el:
            text_of(ch, out, ref, passages)
            if ch.tail:
                out.append(ch.tail)
            continue
        return
    # tail is handled by the parent

def flush(out, ref, passages):
    s = ''.join(out)
    s = re.sub(r'\s+', ' ', s).strip()
    s = re.sub(r'\s+([,.;:?!])', r'\1', s)
    if s:
        passages.append((f"{ref['book']}.{ref['ch']}.{ref['sec']}", s))
    out.clear()

def main(src, dst):
    root = ET.parse(src).getroot()
    dst = pathlib.Path(dst); dst.mkdir(parents=True, exist_ok=True)
    edition = root.find('.//t:div[@type="edition"]', NS)
    manifest = []
    for book in edition.findall('t:div[@subtype="book"]', NS):
        b = book.get('n')
        passages = []
        for ch in book.findall('t:div[@subtype="chapter"]', NS):
            ref = {'book': b, 'ch': ch.get('n'), 'sec': '0'}
            out = []
            for p in ch:
                text_of(p, out, ref, passages)
                if p.tail: out.append(p.tail)
                out.append(' ')
            flush(out, ref, passages)
        name = f'nh{int(b):02d}.txt'
        with open(dst / name, 'w', encoding='utf-8') as f:
            for r, s in passages:
                f.write(f'{r}\t{s}\n')
        manifest.append({'book': int(b), 'file': name, 'passages': len(passages)})
    (dst / 'manifest.json').write_text(json.dumps(manifest, indent=1))
    print(sum(m['passages'] for m in manifest), 'passages in', len(manifest), 'books')

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
