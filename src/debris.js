// Wreckage: when something breaks, it falls apart into the parts it was already drawn from.
// A fallen person is the same head, torso, arms and legs, now loose (a verlet ragdoll);
// a smashed door is its own planks, hinges and bolt; a broken tile is four pieces of itself.
import { TILE } from './world.js';
import { drawSeg, squash, applySquash, RIG_POINTS, RIG_SEGS, SEG_KIND, SEG, SEG_REGION } from './sprites.js';

const GRAV = 1400, H = 1 / 60;
// which words find which piece of a body ("caput" finds a severed head, "cor" the torso it is inside)
const SEG_NAMES = {
  caput: ['caput', 'cerebrum', 'membrana', 'calvaria', 'oculus', 'auris', 'lingua', 'dens', 'capillus', 'os', 'cutis'],
  torso: ['pectus', 'venter', 'collum', 'tunica', 'vestis', 'cor', 'pulmo', 'praecordia', 'costa', 'spina', 'iecur', 'lien', 'ren', 'fel', 'stomachus', 'intestinum', 'vesica', 'vena', 'sanguis', 'caro', 'os', 'cutis', 'corpus'],
  arm: ['bracchium', 'manus', 'digitus', 'umerus', 'os', 'caro', 'nervus', 'vena', 'cutis'], leg: ['crus', 'femur', 'genu', 'pes', 'os', 'caro', 'nervus', 'vena', 'cutis'],
};

export class Wreckage {
  constructor(atlas) { this.list = []; this.atlas = atlas; }
  add(piece) {
    piece.sleep = 0; piece.still = 0; piece.wakeT = 0;
    this.list.push(piece);
    // keep the world from silting up: oldest small pieces go first, corpses are capped at 12
    const corpses = this.list.filter(p => p.corpse);
    if (corpses.length > 12) this.remove(corpses[0].id);
    if (this.list.length > 400) this.list.splice(this.list.findIndex(p => !p.corpse), 1);
    return piece;
  }
  remove(id) { const i = this.list.findIndex(p => p.id === id); if (i >= 0) return this.list.splice(i, 1)[0]; }
  removeGroup(group) { const out = this.list.filter(p => p.group === group); this.list = this.list.filter(p => p.group !== group); return out; }
  get(id) { return this.list.find(p => p.id === id); }
  center(p) { let x = 0, y = 0; for (const q of p.pts) { x += q.x; y += q.y; } return { x: x / p.pts.length, y: y / p.pts.length }; }

  /** A person falls apart into the segments of their rig. keys: which segments to take. */
  fromPerson(id, person, pose, look, keys, vel = { x: 0, y: 0 }, opts = {}) {
    const used = [...new Set(keys.flatMap(k => RIG_SEGS[k]))];
    const idx = Object.fromEntries(used.map((n, i) => [n, i]));
    const pts = used.map(n => ({ x: pose[n].x, y: pose[n].y, px: pose[n].x - vel.x * H, py: pose[n].y - vel.y * H }));
    const segs = keys.map(k => ({ a: idx[RIG_SEGS[k][0]], b: idx[RIG_SEGS[k][1]], len: SEG[SEG_KIND[k]], kind: SEG_KIND[k], key: k, names: SEG_NAMES[SEG_KIND[k]], region: SEG_REGION[k] }));
    // a little give so the fallen body does not land as a rigid stick
    pts.forEach((q, i) => { q.px -= (i % 2 ? 1 : -1) * 0.6; });
    const mass = keys.reduce((s, k) => s + ({ caput: 5, torso: 40, arm: 4, leg: 12 }[SEG_KIND[k]]), 0);
    return this.add({ id, group: id, owner: person.id, name: opts.corpse ? 'corpus' : SEG_NAMES[SEG_KIND[keys[0]]][0], corpse: !!opts.corpse, mat: 'caro', mass, pts, segs, look: { ...look, casting: false, dead: true }, pickup: null });
  }
  /** A door breaks into its parts: three runs of planks, its iron hinges, and its bolt. */
  fromDoor(d, burnt) {
    const ox = d.attached ? d.x * TILE : d.px, oy = d.attached ? d.y * TILE : d.py, out = [];
    const kick = () => (Math.random() - 0.5) * 3;
    if (!burnt) for (let k = 0; k < 3; k++) out.push(this.add(this.rod(`${d.id}:plank${k}`, `${d.id}:plank${k}`, ox + 8, oy + 16 * k, 16, 'doorSlice', { k }, 'lignum', 10, kick(), { m: 'lignum', n: 1 })));
    for (let i = 0; i < 2; i++) out.push(this.add(this.rod(`${d.id}:cardo${i}`, `${d.id}:cardo${i}`, ox + 13, oy + 4 + i * 34, 4, 'hinge', {}, 'cardo', 0.5, kick(), null, 'ferrum')));
    out.push(this.add(this.rod(`${d.id}:claustrum`, `${d.id}:claustrum`, ox + 1, oy + 20, 8, 'bolt', {}, 'claustrum', 0.3, kick(), null, 'ferrum')));
    return out;
  }
  /** A tile breaks into four quarters of itself; picking up any of them collects the whole. */
  fromTile(x, y, m, matName, v, group, pickup, mass) {
    for (let q = 0; q < 4; q++) {
      const qx = q % 2, qy = q >> 1;
      const p = this.rod(`${group}:${q}`, group, x * TILE + qx * 8 + 4, y * TILE + qy * 8, 8, 'tileFrag', { atlas: this.atlas, m, v, qx, qy }, matName, mass / 4, (qx - 0.5) * 2 + (Math.random() - .5), pickup, matName);
      p.pts.forEach(pt => { pt.py += 1.5; });
      this.add(p);
    }
  }
  stone(id, x, y, vx = 0, vy = 0) {
    const p = this.rod(id, id, x, y - 3, 6, 'stone', {}, 'lapis', 2, 0, { m: 'lapis', n: 1 }, 'saxum');
    p.pts.forEach(pt => { pt.px = pt.x - vx * H; pt.py = pt.y - vy * H; });
    return this.add(p);
  }
  /** A thing the magic made: a lump of what it is made of, named for what it was called. */
  made(id, name, mat, mass, x, y, len, color) {
    const w = Math.max(3, Math.min(14, len * 0.6));
    return this.add(this.rod(id, id, x, y, len, 'made', { color, w }, name, mass, 0, null, mat));
  }
  rod(id, group, x, y, len, kind, extra, name, mass, spin, pickup, mat) {
    return { id, group, name, mat: mat || name, mass, pickup, pts: [{ x, y, px: x - spin * 0.2, py: y + 0.5 }, { x, y: y + len, px: x + spin * 0.2, py: y + len + 0.5 }], segs: [{ a: 0, b: 1, len, kind, extra, names: [name] }] };
  }

  /** Set a whole group moving (px/s). */
  kick(group, vx, vy, spread = 0) {
    for (const p of this.list) if (p.group === group) { p.sleep = 0; p.still = 0; p.carry = null; for (const q of p.pts) { const r = (Math.random() - .5) * spread; q.px = q.x - (vx + r) * H; q.py = q.y - (vy - Math.abs(r)) * H; } }
  }
  /** Made larger by k in every length ("augē lapidem"): its points spread from its middle, its weight by k³. */
  scale(group, k) {
    const ps = this.list.filter(p => p.group === group); if (!ps.length) return;
    const all = ps.flatMap(p => p.pts), cx = all.reduce((s, q) => s + q.x, 0) / all.length, cy = all.reduce((s, q) => s + q.y, 0) / all.length;
    for (const p of ps) {
      p.sleep = 0; p.still = 0; p.mass *= k ** 3;
      for (const q of p.pts) { q.x = cx + (q.x - cx) * k; q.y = cy + (q.y - cy) * k; q.px = q.x; q.py = q.y; }
      for (const sg of p.segs) { sg.len *= k; if (sg.extra?.w) sg.extra.w *= k; }
    }
  }
  /** Half a turn: every point of the group set opposite where it was, about the group's middle. */
  turn(group) {
    const ps = this.list.filter(p => p.group === group); if (!ps.length) return;
    const all = ps.flatMap(p => p.pts), cx = all.reduce((s, q) => s + q.x, 0) / all.length, cy = all.reduce((s, q) => s + q.y, 0) / all.length;
    for (const p of ps) { p.sleep = 0; p.still = 0; for (const q of p.pts) { q.x = 2 * cx - q.x; q.y = 2 * cy - q.y; q.px = q.x; q.py = q.y; } }
  }
  /** Carry a group through the air to a point, keeping its shape. */
  /** Add speed to a whole group (px/s), as a push over a moment does. */
  nudge(group, dvx, dvy) { for (const p of this.list) if (p.group === group && !p.carry) { p.sleep = 0; p.still = 0; for (const q of p.pts) { q.px -= dvx * H; q.py -= dvy * H; } } }
  wake(group) { for (const p of this.list) if (p.group === group) { p.sleep = 0; p.still = 0; } }
  /** Verlet step with tile collisions; pieces at rest fall asleep and wake when the ground goes. */
  update(dt, solidAt, now, whereIn) {
    for (const p of this.list) {
      // a thing lodged inside another goes where that goes, unseen; when what held it is gone, it is loose again
      if (p.inside && !p.carry) {
        const at = whereIn?.(p.inside);
        if (!at) { delete p.inside; p.sleep = 0; p.still = 0; }
        else { const c = this.center(p); for (const q of p.pts) { q.x += at.x - c.x; q.y += at.y - c.y; q.px = q.x; q.py = q.y; } continue; }
      }
      if (p.carry) continue;          // a spell holds it: its guide moves it
      if (p.sleep) {
        if ((p.wakeT += dt) > 0.5) { p.wakeT = 0; if (p.pts.some(q => !solidAt(q.x, q.y + 2))) { p.sleep = 0; p.still = 0; } }
        continue;
      }
      let moved = 0;
      for (const q of p.pts) {
        const vx = (q.x - q.px) * 0.995, vy = (q.y - q.py) * 0.995 + GRAV * H * H;
        let nx = q.x + vx, ny = q.y + vy;
        q.px = q.x; q.py = q.y;
        if (solidAt(nx, ny)) {
          if (!solidAt(nx, q.y)) { ny = q.y; q.py = ny; q.px = nx - vx * 0.55; }        // hit floor or ceiling: friction
          else if (!solidAt(q.x, ny)) { nx = q.x; q.px = nx; }                          // hit a wall
          else { nx = q.x; ny = q.y; q.px = nx; q.py = ny; }
        }
        q.x = nx; q.y = ny;
        moved = Math.max(moved, Math.abs(vx) + Math.abs(vy));
      }
      for (let it = 0; it < 4; it++) for (const s of p.segs) {
        const A = p.pts[s.a], B = p.pts[s.b];
        const dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy) || 0.001, k = (d - s.len) / d / 2;
        const ax = A.x + dx * k, ay = A.y + dy * k, bx = B.x - dx * k, by = B.y - dy * k;
        if (!solidAt(ax, ay)) { A.x = ax; A.y = ay; }
        if (!solidAt(bx, by)) { B.x = bx; B.y = by; }
      }
      if (moved < 0.05) { if (++p.still > 40) p.sleep = 1; } else p.still = 0;
    }
  }
  draw(g) {
    for (const p of this.list) {
      if (p.inside && !p.inside.on) continue;
      const ex = (s) => p.tint ? { ...(s.extra || {}), tint: p.tint.color } : (s.extra || {});
      let look = p.tint && p.look ? { ...p.look, skin: p.tint.color, color: p.tint.color } : p.look;
      // a corpse looks as full as the body it was
      if (p.corpse && look && this.puffFor) look = { ...look, puff: this.puffFor(p.owner, p.group) };
      // a thing in flight stretches along its way; one that strikes squashes, and springs back
      const c = p.pts.reduce((a, q) => ({ x: a.x + q.x / p.pts.length, y: a.y + q.y / p.pts.length }), { x: 0, y: 0 });
      const v = p.pts.reduce((a, q) => ({ vx: a.vx + (q.x - (q.px ?? q.x)) * 60 / p.pts.length, vy: a.vy + (q.y - (q.py ?? q.y)) * 60 / p.pts.length }), { vx: 0, vy: 0 });
      p._sq = p._sq || {}; p._sq.vx = v.vx; p._sq.vy = v.vy;
      g.save(); applySquash(g, squash(p._sq), c.x, c.y, c.y);
      for (const s of p.segs) drawSeg(g, p.pts[s.a], p.pts[s.b], s.kind, look, s.key, ex(s), 'halo');
      for (const s of p.segs) drawSeg(g, p.pts[s.a], p.pts[s.b], s.kind, look, s.key, ex(s), 'body');
      g.restore();
    }
  }
}
export { SEG_NAMES };
