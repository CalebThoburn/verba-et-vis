// The magic: a parsed intent becomes the cheapest physical event that makes the
// words true, and the caster pays exactly what that event costs in joules.
//   "ianua erepta est"      -> shear 2 hinges + the bolt, fling 31 kg  (~5.6 kJ of work)
//   "ianua clausa non est"  -> slide the bolt 3 cm, swing the door     (~5 J of work)
import { TILE, TILE_M, W, H, M, MAT } from './world.js';
import { partsNamed, healCost, walk } from './body.js';

export const G = 9.81;
export const ETA = 0.25;                 // a body turns food into work at ~25%
export const PXM = TILE / TILE_M;        // pixels per metre
export const TILE_VOL = TILE_M ** 3;     // m^3 per tile
const C_LIGHT = 299792458;
const DOOR = { mass: 31.3, wood: 30, hingeBond: 1500, boltBond: 2000, slide: 0.03, friction: 6, inertia: (1 / 3) * 30 * 0.6 ** 2 };
const LIGHT_W = 40, LIGHT_S = 45;

const fmtJ = (j) => {
  if (!isFinite(j)) return '∞ J';
  const a = Math.abs(j);
  if (a >= 1e9) return j.toExponential(2).replace('e+', '×10^') + ' J';
  if (a >= 1e6) return (j / 1e6).toFixed(2) + ' MJ';
  if (a >= 1e3) return (j / 1e3).toFixed(2) + ' kJ';
  if (a >= 10) return j.toFixed(0) + ' J';
  return j.toFixed(2) + ' J';
};
export { fmtJ };

const center = (p) => ({ x: p.x + p.w / 2, y: p.y + p.h / 2 });
const distM = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / PXM;

export function castSpell(ctx) {
  const { intent, lex } = ctx;
  const plan = { steps: [], fx: [], notes: [...intent.notes], targetDesc: '', targetPos: null, wardOf: null, ok: true };
  const say = (m) => plan.notes.push(m);
  if (intent.words.some(w => w.via === 'unknown')) { plan.ok = false; plan.base = 0; say('The magic will not act on a word it does not know: the spell fizzles.'); return finish(plan, ctx); }
  if (!intent.action) { plan.ok = false; plan.base = 0; return finish(plan, ctx); }
  if (intent.action === 'nothing') { plan.base = 0; say('Nothing happens.'); return finish(plan, ctx); }

  const strength = intent.adverbs.includes('strong') || intent.patient?.mods?.includes('strong') ? 'strong'
    : intent.adverbs.includes('gentle') || intent.patient?.mods?.includes('weak') ? 'gentle' : 'normal';
  const speed = intent.adverbs.includes('fast') ? 40 : intent.adverbs.includes('gentle') ? 12 : 25;
  const step = (what, J, how) => plan.steps.push({ what, J, how });

  // ---- throwing is special: a projectile and a target ----
  if (intent.action === 'throw') return throwSpell(ctx, plan, step, speed);

  const t = resolve(ctx, intent.patient, intent.action);
  if (!t || t.type === 'none') {
    plan.base = 0; plan.ok = false;
    say(t?.why || 'The words find nothing in the world to act upon.');
    return finish(plan, ctx);
  }
  plan.targetDesc = t.desc; plan.targetPos = t.pos;
  const act = intent.action;
  const handler = { door: doorAct, doorpart: doorPartAct, tile: tileAct, person: personAct, part: partAct, fire: fireAct, light: lightAct, stone: stoneAct, energy: energyAct }[t.type];
  handler(ctx, t, act, step, plan, { strength, speed });
  plan.base = plan.steps.reduce((s, x) => s + x.J, 0);
  if (!plan.steps.length && plan.ok) say('Nothing needs to change: the words are already true.');
  return finish(plan, ctx);
}

function finish(plan, ctx) {
  const { intent, caster } = ctx;
  const base = plan.base || 0;
  let ward = 0;
  if (plan.wardOf && plan.wardOf.id !== caster.id && plan.wardOf.ward > 0 && base > 0) ward = plan.wardOf.ward;
  const work = base + ward;
  const dist = plan.targetPos ? distM(center(caster), plan.targetPos) : 0;
  const range = 1 + dist / 20;
  const fuzz = 1 + 0.15 * (intent.fuzzy || 0);
  plan.ward = ward; plan.work = work; plan.dist = dist; plan.range = range; plan.fuzz = fuzz;
  plan.total = plan.selfFree ? work * range * fuzz : (work / ETA) * range * fuzz;
  if (ward) plan.fx.unshift({ k: 'person', id: plan.wardOf.id, op: 'ward', set: 0 });
  return plan;
}

// ------------------------------------------------------------ resolution
function refOf(ctx, lemma) { return ctx.lex.entries.get(lemma)?.ref || null; }
function living(ctx) { return ctx.persons.filter(p => !p.body.dead); }
function nearestPerson(ctx, from, exclude) {
  let best = null, bd = Infinity;
  for (const p of living(ctx)) { if (p === exclude) continue; const d = distM(center(p), from); if (d < bd) { bd = d; best = p; } }
  return best;
}
function nearestDoor(ctx, from) {
  let best = null, bd = Infinity;
  for (const d of ctx.world.doors) { if (d.broken) continue; const c = doorCenter(d); const dd = distM(c, from); if (dd < bd) { bd = dd; best = d; } }
  return bd < 25 ? best : null;
}
const doorCenter = (d) => d.attached ? { x: d.x * TILE + TILE / 2, y: d.y * TILE + TILE * 1.5 } : { x: d.px + TILE / 2, y: d.py + TILE * 1.5 };

function resolvePerson(ctx, np) {
  if (!np) return null;
  if (np.self || np.lemma === 'ego') return ctx.caster;
  if (np.name) return ctx.persons.find(p => p.name === np.name) || null;
  const ref = refOf(ctx, np.lemma);
  if (np.you || ref === 'enemy') return nearestPerson(ctx, center(ctx.caster), ctx.caster);
  if (ref === 'dummy') return ctx.persons.find(p => p.isDummy) || null;
  if (ref === 'person') {
    if (np.mods?.includes('mine')) return ctx.caster;
    return nearestPerson(ctx, ctx.cursor, ctx.caster) || ctx.caster;
  }
  return null;
}

function resolve(ctx, np, act) {
  if (!np) {
    if (act === 'create') return { type: 'none', why: 'Let *what* be? Name it.' };
    return { type: 'none', why: 'The spell names nothing to act on.' };
  }
  if (np.self || np.lemma === 'ego') return asPerson(ctx.caster, ctx);
  if (np.name) { const p = ctx.persons.find(q => q.name === np.name); return p ? asPerson(p, ctx) : { type: 'none', why: `No one named ${np.name} is here.` }; }
  if (np.pos === 'dem') {
    // "hoc/illud": whatever is under the cursor
    const d = nearestDoor(ctx, ctx.cursor); if (d && distM(doorCenter(d), ctx.cursor) < 1.5) return { type: 'door', door: d, desc: 'the door', pos: doorCenter(d) };
    const p = nearestPerson(ctx, ctx.cursor, null); if (p && distM(center(p), ctx.cursor) < 1.5) return asPerson(p, ctx);
    const tx = Math.floor(ctx.cursor.x / TILE), ty = Math.floor(ctx.cursor.y / TILE);
    const m = ctx.world.get(tx, ty);
    if (m !== M.air) return { type: 'tile', mat: MAT[m], tiles: [{ x: tx, y: ty }], desc: MAT[m], pos: { x: (tx + .5) * TILE, y: (ty + .5) * TILE } };
    return { type: 'none', why: 'There is nothing there.' };
  }
  const ref = refOf(ctx, np.lemma);
  if (!ref) return { type: 'none', why: `"${np.lemma}" names nothing the magic can find.` };

  if (ref === 'door') {
    const d = nearestDoor(ctx, ctx.cursor);
    return d ? { type: 'door', door: d, desc: 'the door', pos: doorCenter(d) } : { type: 'none', why: 'There is no door near.' };
  }
  if (ref === 'enemy' || ref === 'person' || ref === 'dummy') {
    const p = resolvePerson(ctx, np);
    return p ? asPerson(p, ctx) : { type: 'none', why: 'There is no such person here.' };
  }
  if (ref.startsWith('part:')) {
    const part = ref.slice(5) === 'vestis' ? 'tunica' : ref.slice(5);
    if (part === 'cardo' || part === 'claustrum') {
      let d = null;
      if (np.poss && refOf(ctx, np.poss.lemma) === 'door') d = nearestDoor(ctx, ctx.cursor);
      else d = nearestDoor(ctx, ctx.cursor);
      return d ? { type: 'doorpart', door: d, part, num: np.num, desc: `the ${part === 'cardo' ? 'hinge' + (np.num === 'pl' ? 's' : '') : 'bolt'} of the door`, pos: doorCenter(d) } : { type: 'none', why: 'There is no door near.' };
    }
    let owner = np.poss ? resolvePerson(ctx, np.poss) : (np.mods?.includes('mine') ? ctx.caster : nearestPerson(ctx, ctx.cursor, ctx.caster));
    if (!owner) return { type: 'none', why: `Whose ${np.lemma}?` };
    let nodes = partsNamed(owner.body, part);
    if (!nodes.length) return { type: 'none', why: `${owner.name} has no unbroken ${np.lemma} left.` };
    if (np.num !== 'pl') nodes = [nodes[0]];
    return { type: 'part', p: owner, nodes, desc: `${owner.name}'s ${np.lemma}`, pos: center(owner) };
  }
  if (ref.startsWith('tile:')) {
    const mat = ref.slice(5);
    const tx = Math.floor(ctx.cursor.x / TILE), ty = Math.floor(ctx.cursor.y / TILE);
    const want = mat === 'terra' ? [M.terra, M.herba] : [M[mat]];
    const n = np.num === 'pl' ? 6 : 1;
    const tiles = ctx.world.nearestTile(tx, ty, 12, (m) => want.includes(m), n);
    if (!tiles.length && act !== 'create') return { type: 'none', why: `There is no ${np.lemma} near where you look.` };
    const tt = tiles.length ? tiles : [{ x: tx, y: ty }];
    return { type: 'tile', mat, tiles: tt, desc: `${tt.length > 1 ? tt.length + ' tiles of ' : ''}${np.lemma}`, pos: { x: (tt[0].x + .5) * TILE, y: (tt[0].y + .5) * TILE } };
  }
  if (ref === 'stone') return { type: 'stone', desc: 'a stone', pos: ctx.cursor };
  if (ref === 'fire') {
    const tx = Math.floor(ctx.cursor.x / TILE), ty = Math.floor(ctx.cursor.y / TILE);
    const tiles = ctx.world.nearestTile(tx, ty, 14, (m, x, y) => ctx.world.fire[y * W + x] > 0, np.num === 'pl' ? 30 : 12);
    const people = living(ctx).filter(p => partsNamed(p.body, 'tunica').some(n => n.burning > 0) && distM(center(p), ctx.cursor) < 10);
    const doors = ctx.world.doors.filter(d => d.fire > 0 && distM(doorCenter(d), ctx.cursor) < 10);
    return { type: 'fire', tiles, people, doors, desc: 'the fire', pos: tiles.length ? { x: (tiles[0].x + .5) * TILE, y: (tiles[0].y + .5) * TILE } : ctx.cursor };
  }
  if (ref === 'light') return { type: 'light', desc: 'light', pos: ctx.cursor };
  if (ref === 'energy') return { type: 'energy', desc: 'your strength', pos: center(ctx.caster) };
  if (ref.startsWith('material:')) {
    const p = np.poss ? resolvePerson(ctx, np.poss) : nearestPerson(ctx, ctx.cursor, ctx.caster);
    if (!p) return { type: 'none', why: 'Whose linen?' };
    return { type: 'part', p, nodes: partsNamed(p.body, 'tunica'), desc: `${p.name}'s tunic`, pos: center(p) };
  }
  return { type: 'none', why: `The magic does not know where to find "${np.lemma}".` };
}
function asPerson(p, ctx) { return { type: 'person', p, desc: p === ctx.caster ? 'yourself' : p.name, pos: center(p) }; }

// ------------------------------------------------------------ doors
function doorAct(ctx, t, act, step, plan, o) {
  const d = t.door, swing = 0.5 * DOOR.inertia * 1.5 ** 2;
  const fx = (set) => plan.fx.push({ k: 'door', id: d.id, set });
  switch (act) {
    case 'open':
      if (!d.attached) return plan.notes.push('The door hangs on nothing; there is nothing to open.');
      if (d.open) return;
      if (d.locked) step('slide the bolt (claustrum) back', DOOR.friction * DOOR.slide, `F·d = ${DOOR.friction} N × ${DOOR.slide} m`);
      step('swing the door on its hinges', swing, `½Iω², I = ⅓·30 kg·(0.6 m)², ω = 1.5 rad/s`);
      step('hinge friction', 1.0, 'two iron pins turning');
      fx({ open: true, locked: false });
      return;
    case 'close':
      if (!d.attached) return plan.notes.push('The door is not on its hinges.');
      if (!d.open && d.locked) return;
      if (d.open) { step('swing the door shut', swing, '½Iω²'); step('hinge friction', 1.0, ''); }
      step('slide the bolt home', DOOR.friction * DOOR.slide, 'F·d');
      fx({ open: false, locked: true });
      return;
    case 'detach': case 'push': case 'pull': case 'move': case 'raise': case 'fall': {
      if (d.attached) {
        for (let i = 0; i < d.hinges; i++) step(`tear hinge ${i + 1} (iron cardo) out of the wall`, DOOR.hingeBond, 'shear iron pin + split the jamb');
        if (d.locked && !d.open) step('shear the iron bolt (claustrum)', DOOR.boltBond, 'shear');
      }
      const away = Math.sign(doorCenter(d).x - center(ctx.caster).x) || 1;
      let vx = 0, vy = 0;
      if (act === 'detach' || act === 'push') { vx = 4 * away; step('fling 31 kg of door at 4 m/s', 0.5 * DOOR.mass * 16, '½mv²'); }
      if (act === 'pull') { vx = -4 * away; step('pull 31 kg of door at 4 m/s', 0.5 * DOOR.mass * 16, '½mv²'); }
      if (act === 'raise') { vy = -6; step('lift 31 kg of door 1.8 m', DOOR.mass * G * 1.8, 'mgh'); }
      fx({ attached: false, hinges: 0, locked: false, open: true, vx: vx * PXM, vy: vy * PXM });
      return;
    }
    case 'break':
      step('splinter 30 kg of wood', DOOR.wood > 0 ? 1800 : 0, 'fracture energy of the planks');
      fx({ broken: true, attached: false });
      plan.fx.push({ k: 'item', x: doorCenter(d).x, y: doorCenter(d).y, m: 'lignum', n: 3 });
      return;
    case 'burn':
      if (d.fire > 0) return;
      step('heat 1 g of wood to ignition (300 °C)', 0.001 * 1700 * 280, 'm·c·ΔT; the fire does the rest');
      fx({ fire: 14 });
      return;
    case 'extinguish': case 'cool':
      if (d.fire <= 0 && act === 'extinguish') return;
      step('draw the heat out of the burning surface', d.fire > 0 ? 3000 : 31.3 * 1700 * 30, 'm·c·ΔT');
      fx({ fire: 0 });
      return;
    case 'heat': step('heat 31 kg of door by 80 °C', DOOR.mass * 1700 * 80, 'm·c·ΔT'); return;
    case 'freeze': step('chill 31 kg of door by 60 °C', DOOR.mass * 1700 * 60, 'm·c·ΔT'); return;
    case 'repair': {
      if (d.broken) { plan.notes.push('The door is splinters; there is nothing left to mend.'); plan.ok = false; return; }
      if (!d.attached) {
        step('re-forge two hinges into the wall', 2 * DOOR.hingeBond, 'bond energy');
        step('carry the door back', DOOR.mass * G * 1.0 + 20, 'mgh + friction');
        fx({ attached: true, hinges: 2, open: false, locked: false, vx: 0, vy: 0 });
      } else if (d.hinges < 2) { step('re-forge hinges', (2 - d.hinges) * DOOR.hingeBond, 'bond'); fx({ hinges: 2 }); }
      return;
    }
    case 'light': lightOn(ctx, plan, step, doorCenter(d)); return;
    case 'create': createMatter(plan, step, 'door', DOOR.mass); return;
    case 'stop': if (!d.attached) { step('stop the flying door', 0.5 * DOOR.mass * ((d.vx / PXM) ** 2 + (d.vy / PXM) ** 2), '½mv²'); fx({ vx: 0, vy: 0 }); } return;
    default: plan.notes.push(`A door cannot be made to "${act}".`); plan.ok = false;
  }
}
function doorPartAct(ctx, t, act, step, plan) {
  const d = t.door, fx = (set) => plan.fx.push({ k: 'door', id: d.id, set });
  if (t.part === 'claustrum') {
    if (['break', 'detach'].includes(act)) { if (!d.locked) return plan.notes.push('The bolt is not shot; nothing holds.'); step('shear the iron bolt', DOOR.boltBond, 'shear'); fx({ locked: false }); return; }
    if (act === 'open' || act === 'pull' || act === 'move') { if (!d.locked) return; step('slide the bolt back', DOOR.friction * DOOR.slide, 'F·d'); fx({ locked: false }); return; }
    if (act === 'close' || act === 'push') { if (d.locked || d.open) return plan.notes.push(d.open ? 'The door is open; the bolt has nothing to catch.' : ''); step('slide the bolt home', DOOR.friction * DOOR.slide, 'F·d'); fx({ locked: true }); return; }
  }
  if (t.part === 'cardo') {
    if (['break', 'detach'].includes(act)) {
      const n = t.num === 'pl' ? d.hinges : Math.min(1, d.hinges);
      if (!n) return plan.notes.push('No hinges remain.');
      for (let i = 0; i < n; i++) step('tear an iron hinge from the jamb', DOOR.hingeBond, 'shear');
      const left = d.hinges - n;
      if (left === 0 && !d.locked) fx({ hinges: 0, attached: false, open: true, vx: 0, vy: 0 });
      else fx({ hinges: left });
      if (left === 0 && d.locked) plan.notes.push('The door hangs by its bolt alone.');
      return;
    }
    if (act === 'repair') { step('re-forge hinges', (2 - d.hinges) * DOOR.hingeBond, 'bond'); fx({ hinges: 2 }); return; }
    if (act === 'heat') { step('heat 0.5 kg of iron by 500 °C', 0.5 * 450 * 500, 'm·c·ΔT'); return; }
  }
  plan.notes.push(`That cannot be done to the ${t.part}.`); plan.ok = false;
}

// ------------------------------------------------------------ tiles
function tileAct(ctx, t, act, step, plan, o) {
  const props = ctx.world.mats[t.mat] || {};
  const mass = (props.density || 0) * TILE_VOL;
  const each = (fn) => t.tiles.forEach(fn);
  const n = t.tiles.length, label = `${n > 1 ? n + '× ' : ''}${t.mat} (${mass.toFixed(0)} kg${n > 1 ? ' each' : ''})`;
  if (props.fluid && ['break', 'dig', 'detach'].includes(act)) { plan.notes.push('Water has no bonds to break.'); plan.ok = false; return; }
  switch (act) {
    case 'break': case 'dig':
      step(`fracture ${label}`, props.break * n, 'fracture energy (Gc × new surface)');
      each(({ x, y }) => { plan.fx.push({ k: 'tile', x, y, m: 'air' }); plan.fx.push({ k: 'item', x: (x + .5) * TILE, y: (y + .5) * TILE, m: props.drops || t.mat, n: 1 }); });
      return;
    case 'detach': case 'fall':
      step(`free ${label} from its neighbours`, props.bond * n, 'bond energy');
      each(({ x, y }) => plan.fx.push({ k: 'block', x, y, m: t.mat, vx: 0, vy: 0 }));
      return;
    case 'raise': case 'push': case 'pull': case 'move': {
      step(`free ${label} from its neighbours`, props.bond * n, 'bond energy');
      const dir = Math.sign(t.pos.x - center(ctx.caster).x) || 1;
      let vx = 0, vy = 0;
      if (act === 'raise') { step(`lift ${label} 1.8 m`, mass * G * 1.8 * n, 'mgh'); vy = -Math.sqrt(2 * G * 1.8); }
      else { const v = 3; vx = (act === 'pull' ? -dir : dir) * v; step(`shove ${label} at 3 m/s`, (0.5 * mass * v * v + 0.6 * mass * G * 0.6) * n, '½mv² + μmgd'); }
      each(({ x, y }) => plan.fx.push({ k: 'block', x, y, m: t.mat, vx: vx * PXM, vy: vy * PXM }));
      return;
    }
    case 'burn':
      if (props.ignite) {
        step(`heat 1 g of ${t.mat} to ignition (${props.ignite} °C)`, 0.001 * props.c * (props.ignite - 20) * n, 'm·c·ΔT; then it burns by itself');
        each(({ x, y }) => plan.fx.push({ k: 'fire', x, y, t: 10 }));
      } else {
        step(`${t.mat} does not burn: heat ${label} to glowing (700 °C)`, mass * (props.c || 800) * 680 * n, 'm·c·ΔT');
        each(({ x, y }) => plan.fx.push({ k: 'glow', x, y }));
      }
      return;
    case 'heat': step(`heat ${label} by 80 °C`, mass * props.c * 80 * n, 'm·c·ΔT'); each(({ x, y }) => plan.fx.push({ k: 'glow', x, y })); return;
    case 'cool': step(`cool ${label} by 30 °C`, mass * props.c * 30 * n, 'm·c·ΔT'); return;
    case 'freeze':
      step(`chill ${label} 20 °C`, mass * props.c * 20 * n, 'm·c·ΔT');
      if (props.latent) step(`freeze ${label} (latent heat 334 kJ/kg)`, mass * props.latent * n, 'm·L');
      if (props.latent) each(({ x, y }) => plan.fx.push({ k: 'tile', x, y, m: 'gemma' }));
      return;
    case 'extinguish': {
      const burning = t.tiles.filter(({ x, y }) => ctx.world.fire[y * W + x] > 0);
      if (!burning.length) return;
      step(`quench ${burning.length} burning tile(s)`, 3000 * burning.length, 'heat drawn from flame and fuel surface');
      burning.forEach(({ x, y }) => plan.fx.push({ k: 'unfire', x, y }));
      return;
    }
    case 'create': {
      createMatter(plan, step, `${t.mat}`, mass);
      const tx = Math.floor(ctx.cursor.x / TILE), ty = Math.floor(ctx.cursor.y / TILE);
      plan.fx.push({ k: 'tile', x: tx, y: ty, m: t.mat });
      return;
    }
    case 'light': lightOn(ctx, plan, step, t.pos); return;
    case 'open': case 'close': plan.notes.push(`${t.mat} has nothing that opens or shuts.`); plan.ok = false; return;
    default: plan.notes.push(`${t.mat} cannot be made to "${act}".`); plan.ok = false;
  }
}

// ------------------------------------------------------------ people
function personAct(ctx, t, act, step, plan, o) {
  const p = t.p, self = p === ctx.caster, m = 70;
  plan.wardOf = p;
  const fx = (op, extra = {}) => plan.fx.push({ k: 'person', id: p.id, op, ...extra });
  const away = Math.sign(center(p).x - center(ctx.caster).x) || 1;
  if (p.body.dead && act !== 'heal') { plan.notes.push(`${t.desc} is already dead.`); plan.ok = false; return; }
  switch (act) {
    case 'kill': {
      const cor = partsNamed(p.body, 'cor')[0], cer = partsNamed(p.body, 'cerebrum')[0];
      const opts = [cor && { node: cor, what: 'stop the heart', J: cor.brk }, cer && { node: cer, what: 'burst a vessel in the brain', J: cer.brk }].filter(Boolean).sort((a, b) => a.J - b.J);
      step(`${opts[0].what} (cheapest way for "${ctx.intent.verb}" to be true)`, opts[0].J, 'bond energy of the tissue');
      fx('break', { paths: [opts[0].node.path], cause: `killed by ${ctx.caster.name}'s word` });
      return;
    }
    case 'break': {
      const bones = partsNamed(p.body, 'os');
      const J = bones.reduce((s, b) => s + b.brk, 0);
      step(`break ${bones.length} bones`, J, 'fracture energy');
      fx('break', { paths: bones.map(b => b.path), cause: `shattered by ${ctx.caster.name}` });
      return;
    }
    case 'raise': step(`lift ${m} kg 2.4 m`, m * G * 2.4, 'mgh — gravity does the rest'); fx('vel', { vx: 0, vy: -Math.sqrt(2 * G * 2.4) * PXM }); return;
    case 'fall': step('knock the legs from under them', 20, 'a small shove at the knee'); fx('stun', { t: 1.5 }); return;
    case 'push': case 'detach': step(`hurl ${m} kg at 8 m/s`, 0.5 * m * 64, '½mv²'); fx('vel', { vx: away * 8 * PXM, vy: -2 * PXM }); return;
    case 'pull': step(`drag ${m} kg toward you at 8 m/s`, 0.5 * m * 64, '½mv²'); fx('vel', { vx: -away * 8 * PXM, vy: -2 * PXM }); return;
    case 'move': { const dir = Math.sign(ctx.cursor.x - center(p).x) || 1; step(`move ${m} kg at 6 m/s`, 0.5 * m * 36, '½mv²'); fx('vel', { vx: dir * 6 * PXM, vy: -1.5 * PXM }); return; }
    case 'stop': { const v2 = ((p.vx || 0) / PXM) ** 2 + ((p.vy || 0) / PXM) ** 2; step('take away their momentum', 0.5 * m * v2, '½mv²'); fx('vel', { vx: 0, vy: 0, stop: true }); return; }
    case 'burn': {
      const tun = partsNamed(p.body, 'tunica')[0];
      if (tun && !tun.burning) { step('heat 1 g of the linen tunic to 255 °C', 0.001 * 1300 * 235, 'm·c·ΔT; linen burns by itself'); fx('burn', { path: tun.path }); }
      else { step('flesh is wet and will not catch: heat 1 kg of skin by 50 °C', 1 * 3500 * 50, 'm·c·ΔT'); fx('break', { paths: partsNamed(p.body, 'cutis').map(c => c.path), cause: 'burned' }); }
      return;
    }
    case 'extinguish': { const tun = partsNamed(p.body, 'tunica').find(n => n.burning); if (!tun) return; step('smother the burning linen', 300, 'heat drawn out'); fx('extinguish'); return; }
    case 'heat': step(`raise ${m} kg of body 6 °C (lethal fever)`, m * 3500 * 6, 'm·c·ΔT'); fx('break', { paths: partsNamed(p.body, 'cerebrum').map(c => c.path), cause: 'cooked from within' }); return;
    case 'cool': case 'freeze': step(`chill ${m} kg of body 12 °C`, m * 3500 * 12, 'm·c·ΔT'); fx('break', { paths: partsNamed(p.body, 'cor').map(c => c.path), cause: 'frozen' }); return;
    case 'heal': case 'repair': {
      const J = healCost(p.body);
      if (!J && !p.body.dead) return;
      if (p.body.dead) { plan.notes.push('The dead cannot be healed. (Not even in Alagaësia.)'); plan.ok = false; return; }
      step('re-knit broken tissue and make new blood', J, 'Σ bond energies + 20 kJ per kg blood');
      fx('heal'); if (self) plan.selfHeal = true;
      return;
    }
    case 'ward': {
      const W_ = o.strength === 'strong' ? 5000 : o.strength === 'gentle' ? 500 : 2000;
      plan.wardOf = null;
      step(`store ${fmtJ(W_)} in a ward around ${t.desc}`, W_, 'energy held ready to cancel any harm');
      fx('ward', { add: W_ });
      return;
    }
    case 'light': lightOn(ctx, plan, step, center(p), p.id); return;
    case 'create': createMatter(plan, step, 'a human being', m); return;
    case 'open': case 'close': plan.notes.push('A person does not open or shut.'); plan.ok = false; return;
    default: plan.notes.push(`A person cannot be made to "${act}".`); plan.ok = false;
  }
}
function partAct(ctx, t, act, step, plan) {
  const p = t.p; plan.wardOf = p;
  const fx = (op, extra = {}) => plan.fx.push({ k: 'person', id: p.id, op, ...extra });
  const cause = `${ctx.caster.name}'s word`;
  if (p.body.dead) { plan.notes.push(`${p.name} is already dead.`); plan.ok = false; return; }
  switch (act) {
    case 'break': case 'kill': case 'stop': case 'dig':
      t.nodes.forEach(n => step(`${act === 'stop' ? 'stop' : 'destroy'} the ${n.n}`, n.brk || 50, 'bond energy'));
      fx('break', { paths: t.nodes.map(n => n.path), cause });
      return;
    case 'detach': case 'pull': case 'push':
      t.nodes.forEach(n => step(`tear away the ${n.n}`, n.bond || n.brk || 100, 'bond energy'));
      fx('detach', { paths: t.nodes.map(n => n.path), cause });
      return;
    case 'burn':
      t.nodes.forEach(n => {
        if (n.material === 'linum') { step('heat 1 g of linen to 255 °C', 0.001 * 1300 * 235, 'm·c·ΔT'); fx('burn', { path: n.path }); }
        else { step(`cook the ${n.n} (${n.mass} kg, +40 °C)`, n.mass * 3500 * 40, 'm·c·ΔT'); fx('break', { paths: [n.path], cause: 'burned' }); }
      });
      return;
    case 'heat': case 'cool': case 'freeze':
      t.nodes.forEach(n => step(`${act === 'heat' ? 'heat' : 'chill'} the ${n.n} (${n.mass} kg) 40 °C`, n.mass * 3500 * 40, 'm·c·ΔT'));
      fx('break', { paths: t.nodes.map(n => n.path), cause });
      return;
    case 'extinguish': if (!t.nodes.some(n => n.burning)) return; step('smother the burning linen', 300, ''); fx('extinguish'); return;
    case 'heal': case 'repair': personAct(ctx, { ...t, type: 'person' }, 'heal', step, plan, {}); return;
    case 'light': lightOn(ctx, plan, step, center(p), p.id); return;
    default: plan.notes.push(`That cannot be done to a ${t.nodes[0].n}.`); plan.ok = false;
  }
}

// ------------------------------------------------------------ fire, light, stones, creation
function fireAct(ctx, t, act, step, plan) {
  if (['extinguish', 'cool', 'freeze', 'stop', 'break', 'kill'].includes(act)) {
    const n = t.tiles.length + t.people.length + t.doors.length;
    if (!n) return plan.notes.push('Nothing is burning.');
    if (t.tiles.length) step(`quench ${t.tiles.length} burning tile(s)`, 3000 * t.tiles.length, 'heat drawn from flame and fuel surface');
    t.tiles.forEach(({ x, y }) => plan.fx.push({ k: 'unfire', x, y }));
    t.people.forEach(p => { step(`smother ${p.name}'s tunic`, 300, ''); plan.fx.push({ k: 'person', id: p.id, op: 'extinguish' }); });
    t.doors.forEach(d => { step('quench the burning door', 3000, ''); plan.fx.push({ k: 'door', id: d.id, set: { fire: 0 } }); });
    return;
  }
  if (act === 'create' || act === 'burn' || act === 'heat') {
    // fire needs fuel: kindle the nearest thing that burns
    const tx = Math.floor(ctx.cursor.x / TILE), ty = Math.floor(ctx.cursor.y / TILE);
    const fuel = ctx.world.nearestTile(tx, ty, 6, (m) => !!ctx.world.mats[MAT[m]]?.ignite, 1)[0];
    if (!fuel) {
      step('no fuel near: hold 1 m³ of air at 900 °C for a moment', 1.2 * 1005 * 880, 'm·c·ΔT of air');
      plan.fx.push({ k: 'flash', x: ctx.cursor.x, y: ctx.cursor.y });
      return;
    }
    const props = ctx.world.mats[MAT[ctx.world.get(fuel.x, fuel.y)]];
    step(`kindle 1 g of ${MAT[ctx.world.get(fuel.x, fuel.y)]}`, 0.001 * props.c * (props.ignite - 20), 'm·c·ΔT');
    plan.fx.push({ k: 'fire', x: fuel.x, y: fuel.y, t: 10 });
    plan.targetPos = { x: (fuel.x + .5) * TILE, y: (fuel.y + .5) * TILE };
    return;
  }
  plan.notes.push(`Fire cannot be made to "${act}".`); plan.ok = false;
}
function lightOn(ctx, plan, step, pos, attach) {
  step(`shine ${LIGHT_W} W for ${LIGHT_S} s`, LIGHT_W * LIGHT_S, 'P·t');
  plan.fx.push({ k: 'light', x: pos.x, y: pos.y, P: LIGHT_W, dur: LIGHT_S, attach: attach || null });
}
function lightAct(ctx, t, act, step, plan) {
  if (act === 'create' || act === 'light') {
    const c = center(ctx.caster), d = distM(c, ctx.cursor);
    const pos = d < 12 ? ctx.cursor : { x: c.x, y: c.y - 40 };
    plan.targetPos = pos;
    return lightOn(ctx, plan, step, pos);
  }
  if (['extinguish', 'break', 'stop', 'darken'].includes(act)) { step('let the light go out', 1, ''); plan.fx.push({ k: 'unlight', x: ctx.cursor.x, y: ctx.cursor.y }); return; }
  plan.notes.push(`Light cannot be made to "${act}".`); plan.ok = false;
}
function stoneAct(ctx, t, act, step, plan, o) {
  if (act === 'create') return createMatter(plan, step, 'a 2 kg stone', 2);
  if (act === 'light') return lightOn(ctx, plan, step, ctx.cursor);
  if (act === 'raise' || act === 'move') { step('lift a 2 kg stone 2 m', 2 * G * 2, 'mgh'); plan.notes.push('A stone hovers, and drops.'); return; }
  plan.notes.push('To use a stone against someone, throw it: "iace lapidem in hostem".'); plan.ok = false;
}
function energyAct(ctx, t, act, step, plan) { plan.notes.push('Energy cannot be conjured from words: it comes from your body.'); plan.ok = false; }
function createMatter(plan, step, what, mass) {
  step(`call ${what} (${mass.toFixed(1)} kg) out of nothing`, mass * C_LIGHT * C_LIGHT, 'E = mc² — matter is the costliest thing there is');
}

function throwSpell(ctx, plan, step, speed) {
  const { intent } = ctx;
  const proj = intent.projectile || { lemma: 'lapis' };
  let target = intent.patient;
  const tgt = target ? resolve(ctx, target, 'throw') : { type: 'cursor', pos: ctx.cursor, desc: 'where you look' };
  if (tgt.type === 'none') { plan.base = 0; plan.ok = false; plan.notes.push(tgt.why); return finish(plan, ctx); }
  const aim = tgt.pos || ctx.cursor;
  const ref = refOf(ctx, proj.lemma);
  const hand = { x: center(ctx.caster).x, y: ctx.caster.y + 10 };
  let mass = 2, kind = 'lapis', from = hand, mat = 'saxum';
  if (ref === 'stone') {
    if ((ctx.caster.inv.lapis || 0) > 0) { step('take a stone from your pouch', 0, ''); plan.fx.push({ k: 'inv', item: 'lapis', n: -1 }); }
    else {
      const tx = Math.floor(hand.x / TILE), ty = Math.floor(hand.y / TILE);
      const rock = ctx.world.nearestTile(tx, ty, 8, m => m === M.saxum, 1)[0];
      if (!rock) { plan.base = 0; plan.ok = false; plan.notes.push('You have no stone, and there is no rock near to break one from.'); return finish(plan, ctx); }
      step('crack a 2 kg stone from the nearest rock', 150, 'fracture energy');
      from = { x: (rock.x + .5) * TILE, y: (rock.y - 0.2) * TILE };
    }
  } else {
    const src = resolve(ctx, proj, 'throw');
    if (src.type === 'tile') { const props = ctx.world.mats[src.mat]; mass = props.density * TILE_VOL; mat = src.mat; kind = 'block'; step(`free ${mass.toFixed(0)} kg of ${src.mat}`, props.bond, 'bond energy'); from = src.pos; plan.fx.push({ k: 'tile', x: src.tiles[0].x, y: src.tiles[0].y, m: 'air' }); }
    else if (src.type === 'door') { mass = DOOR.mass; kind = 'door'; if (src.door.attached) { for (let i = 0; i < src.door.hinges; i++) step('tear a hinge', DOOR.hingeBond, 'shear'); if (src.door.locked) step('shear the bolt', DOOR.boltBond, 'shear'); } from = src.pos; plan.fx.push({ k: 'door', id: src.door.id, set: { broken: true, attached: false } }); mat = 'lignum'; }
    else if (src.type === 'person') {
      // throwing a person at something
      const dir = Math.sign(aim.x - src.pos.x) || 1;
      step(`hurl ${src.p.name} (70 kg) at ${speed / 2} m/s`, 0.5 * 70 * (speed / 2) ** 2, '½mv²');
      plan.wardOf = src.p; plan.targetPos = src.pos;
      plan.fx.push({ k: 'person', id: src.p.id, op: 'vel', vx: dir * speed / 2 * PXM, vy: -3 * PXM });
      plan.base = plan.steps.reduce((s, x) => s + x.J, 0);
      return finish(plan, ctx);
    } else { plan.base = 0; plan.ok = false; plan.notes.push(src.why || 'That cannot be thrown.'); return finish(plan, ctx); }
  }
  const dx = aim.x - from.x, dy = aim.y - from.y, L = Math.hypot(dx, dy) || 1;
  // aim a little high to cancel the drop over the flight time
  const tFlight = (L / PXM) / speed, lift = 0.5 * G * tFlight * PXM;
  const vx = dx / L * speed * PXM, vy = dy / L * speed * PXM - lift;
  const mv = Math.hypot(vx, vy) / PXM;
  step(`hurl ${mass.toFixed(mass < 10 ? 1 : 0)} kg at ${mv.toFixed(0)} m/s`, 0.5 * mass * mv * mv, '½mv²');
  plan.targetDesc = tgt.desc; plan.targetPos = from;   // range is measured to where the force is applied
  plan.fx.push({ k: 'proj', x: from.x, y: from.y, vx, vy, mass, kind, mat, owner: ctx.caster.id });
  plan.base = plan.steps.reduce((s, x) => s + x.J, 0);
  return finish(plan, ctx);
}
