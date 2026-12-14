// What happens in the world without any spell: who touches what, who stands, lies, jumps, swims, sees, hears.
// Wards read this to watch for verbs like tangere, stare, videre, audire, accedere, as well as the spells spoken.
import { TILE, W, MAT } from './world.js';

const TOUCH_TTL = 0.35;   // s: how long a passing contact (a stone that strikes) counts as touching

/** Keys a contact carries: the thing itself, and what it is made of or what kind it is ("m:lapis", "m:homo"). */
export const keysOfPerson = (p) => ['p:' + p.id, 'm:homo'];
export const keysOfDoor = (d) => ['d:' + d.id, 'm:ianua'];
const MAT_LEMMA = { arbor: 'truncus', terra: 'terra', herba: 'herba', saxum: 'saxum', aqua: 'aqua', radix: 'radix', ramus: 'ramus', frons: 'frons', lignum: 'lignum' };

export class Senses {
  constructor() { this.now = []; this.passing = []; this.treeOf = new Map(); this.treeT = -9; }
  /** A brief contact (a thrown stone striking something). */
  strike(a, b, time) { this.passing.push({ a, b, until: time + TOUCH_TTL }); }
  tileKeys(world, x, y) {
    const m = MAT[world.get(x, y)] || 'air';
    const k = ['x:' + x + ',' + y, 'm:' + m, 'tile'];
    if (MAT_LEMMA[m]) k.push('m:' + MAT_LEMMA[m]);
    const t = this.treeOf.get(y * W + x);
    if (t) k.push('t:' + t, 'm:arbor');
    return k;
  }
  update({ world, persons, debris, time }) {
    if (time - this.treeT > 1) {         // which tiles belong to which tree, refreshed now and then
      this.treeT = time; this.treeOf.clear();
      for (const t of world.trees) for (const part of ['radix', 'truncus', 'ramus', 'frons']) for (const q of world.treeTiles(t, part)) this.treeOf.set(q.y * W + q.x, t.id);
    }
    const now = [];
    const live = persons.filter(p => p.x !== undefined);
    const box = (p) => ({ x: p.x, y: p.y, w: p.w || 12, h: p.h || 44 });
    const over = (a, b, m = 2) => a.x - m < b.x + b.w && a.x + a.w + m > b.x && a.y - m < b.y + b.h && a.y + a.h + m > b.y;
    for (let i = 0; i < live.length; i++) {
      const p = live[i], pb = box(p), pk = keysOfPerson(p);
      // other people
      for (let j = i + 1; j < live.length; j++) if (over(pb, box(live[j]))) now.push({ a: pk, b: keysOfPerson(live[j]) });
      // doors, hanging or flying
      for (const d of world.doors) {
        if (d.broken || (d.attached && d.open)) continue;
        if (over(pb, { x: d.px, y: d.py, w: 14, h: 46 })) now.push({ a: pk, b: keysOfDoor(d) });
      }
      // the tiles around the body: ground, walls, trees, water, fire
      const x0 = Math.floor((pb.x - 1) / TILE), x1 = Math.floor((pb.x + pb.w + 1) / TILE);
      const y0 = Math.floor((pb.y - 1) / TILE), y1 = Math.floor((pb.y + pb.h + 1) / TILE);
      const seen = new Set();
      for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
        if (!world.in(tx, ty)) continue;
        if (world.fire[ty * W + tx] > 0 && !seen.has('fire')) { seen.add('fire'); now.push({ a: pk, b: ['fire', 'm:ignis'] }); }
        const m = world.get(tx, ty);
        if (!m) continue;
        const t = this.treeOf.get(ty * W + tx);
        if (!world.solid(tx, ty) && !t && !world.isLiquidId(m)) continue;
        now.push({ a: pk, b: this.tileKeys(world, tx, ty) });
      }
      // loose pieces: stones, limbs, torn organs, shards
      for (const pc of debris?.list || []) {
        const c = debris.center(pc);
        if (c.x > pb.x - 6 && c.x < pb.x + pb.w + 6 && c.y > pb.y - 6 && c.y < pb.y + pb.h + 6) now.push({ a: pk, b: keysOfPiece(pc) });
      }
    }
    this.passing = this.passing.filter(c => c.until > time);
    this.now = now.concat(this.passing);
  }
  /** Is anything matching `a` touching anything matching `b`? A null side means anything but the ground. */
  touching(a, b) {
    const m = (keys, want) => want ? keys.some(k => want.includes(k)) : !keys.includes('tile');
    return this.now.some(c => (m(c.a, a) && m(c.b, b)) || (m(c.b, a) && m(c.a, b)));
  }
}
export function keysOfPiece(pc) {
  const k = ['g:' + pc.group, 'm:' + pc.mat, 'm:' + pc.name];
  if (pc.owner && pc.path) k.push('p:' + pc.owner + '/' + pc.path);
  return k;
}
