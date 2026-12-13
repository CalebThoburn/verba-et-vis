// A person is a tree of parts built from data/compositions.src.json, following Pliny's anatomy (NH 11.37ff).
// Damage is not hit points: it is energy breaking bonds, layer by layer, and what a part does when it breaks
// is what Pliny says it does (the heart kills at once, the pierced praecordia kill with laughter, ...).

export function buildBody(things) {
  const make = (spec, path) => {
    const node = {
      n: spec.n, path, mass: spec.mass || 0, brk: spec.break || 0, bond: spec.bond || 0, d: spec.d ?? 0,
      vital: spec.vital || null, bleed: spec.bleed || 0, side: !!spec.side, fluid: !!spec.fluid, aka: spec.aka || [], note: spec.note || null,
      material: spec.material || null, kindling: spec.kindling || 0, ignite: spec.ignite || 0,
      broken: false, burning: 0, detached: false, children: [],
    };
    for (const p of spec.parts || []) {
      const count = p.count || 1;
      for (let k = 0; k < count; k++) node.children.push(make(p, `${path}/${p.n}${k ? k + 1 : ''}`));
    }
    return node;
  };
  const root = make({ n: 'homo', parts: things.homo.parts, mass: things.homo.mass }, 'homo');
  return { root, blood: 5, bloodLoss: 0, dead: false, cause: null, timer: null };
}

export function walk(node, f) { f(node); node.children.forEach(c => walk(c, f)); }
const named = (x, n) => x.n === n || x.aka.includes(n);
export function partsNamed(body, n, within) { const r = []; walk(within || body.root, x => { if (named(x, n) && !x.broken) r.push(x); }); return r; }
export function byPath(body, path) { let r = null; walk(body.root, x => { if (x.path === path) r = x; }); return r; }
/** The top-level region (caput, pectus, bracchium2...) a node belongs to. */
export function regionOf(body, node) { return body.root.children.find(r => node.path === r.path || node.path.startsWith(r.path + '/')) || null; }

export function status(body) {
  const s = { arms: 0, legs: 0, hands: 0, breath: true, bleeding: 0, burning: false, mute: false, blind: 0, deaf: 0, swift: false, paralysed: false, lame: false };
  for (const r of body.root.children) {
    const bad = (v) => r.detached || r.children.some(c => c.vital === v && c.broken);
    if (r.n === 'bracchium') { if (!bad('arm')) s.arms++; const m = r.children.find(c => c.n === 'manus'); if (m && !m.broken && !r.detached) s.hands++; }
    if (r.n === 'crus' && !bad('leg')) s.legs++;
    if (r.detached) s.bleeding += 0.3;
  }
  walk(body.root, x => {
    if (x.burning > 0 && !x.broken) s.burning = true;
    if (!x.broken) return;
    s.bleeding += x.bleed + (x.n === 'caro' ? 0.03 : 0);
    if (x.vital === 'breath') s.breath = false;
    if (x.vital === 'mute' || x.vital === 'suffocate') s.mute = true;
    if (x.vital === 'blind') s.blind++;
    if (x.vital === 'deaf') s.deaf++;
    if (x.vital === 'swift') s.swift = true;
    if (x.vital === 'lame') s.lame = true;
    if (x.vital === 'paralysis') s.paralysed = true;
  });
  if (s.lame || s.paralysed) s.legs = 0;
  if (s.paralysed) { s.arms = 0; s.hands = 0; }
  return s;
}

/** Break one part. What happens next is the part's own nature. */
export function breakPart(body, node, cause) {
  if (node.broken) return node;
  node.broken = true;
  if (body.dead) return node;
  const why = (txt) => `${txt}${node.note ? ` — ${node.note}` : ''}`;
  if (node.vital === 'death') { body.dead = true; body.cause = why(`${cause || 'struck'}: the ${node.n} destroyed`); }
  if (node.vital === 'laugh') { body.dead = true; body.laughing = true; body.cause = why(`died laughing (${cause || 'struck'}), the praecordia pierced`); }
  if (node.vital === 'breathout') setTimer(body, 5, why(`the breath flowed out through the ${node.n} (${cause || 'struck'})`));
  if (node.vital === 'suffocate') setTimer(body, 10, why(`suffocated, the windpipe cut (${cause || 'struck'})`));
  return node;
}
function setTimer(body, t, cause) { if (!body.timer || body.timer.t > t) body.timer = { t, cause }; }

export function detachPart(body, node, cause) {
  walk(node, x => breakPart(body, x, cause));
  node.detached = true;
  if (node.n === 'caput' || node.n === 'collum') { body.dead = true; body.cause = `beheaded (${cause || 'torn away'})`; }
}

/** Kinetic impact: energy spends itself breaking layers from the outside in (depth 0 skin … 4 heart). */
export function impact(body, region, joules, cause) {
  const reg = body.root.children.find(c => (c.n === region || c.path === region) && !c.detached) || body.root.children.find(c => c.n === 'pectus');
  const broken = [];
  let e = joules;
  for (let depth = 0; depth <= 4; depth++) {
    const layer = [];
    walk(reg, x => { if (x !== reg && x.d === depth && !x.side && !x.fluid && !x.broken && x.brk > 0) layer.push(x); });
    if (!layer.length) continue;
    const p = layer[0];
    if (e < p.brk) break;
    e -= p.brk; breakPart(body, p, cause); broken.push(p.n);
  }
  return { broken, left: e };
}
/** Energy a blow must carry to reach a part from outside: the cheapest unbroken layer at each shallower depth, then the part. */
export function layeredCost(body, node) {
  const reg = regionOf(body, node);
  if (!reg || node.side || node === reg) return { J: node.brk || node.bond || 50, path: [node] };
  let J = 0; const path = [];
  for (let depth = 0; depth < node.d; depth++) {
    const layer = [];
    walk(reg, x => { if (x !== reg && x.d === depth && !x.side && !x.fluid && !x.broken && x.brk > 0) layer.push(x); });
    if (!layer.length) continue;
    layer.sort((a, b) => a.brk - b.brk);
    J += layer[0].brk; path.push(layer[0]);
  }
  return { J: J + node.brk, path: [...path, node] };
}

function detachedAbove(body, x) { const r = regionOf(body, x); return !!r?.detached; }
export function heal(body) {
  let cost = 0;
  walk(body.root, x => { if (x.broken && !detachedAbove(body, x)) { cost += x.brk + x.bond; x.broken = false; } x.burning = 0; });
  cost += body.bloodLoss * 20000;
  body.blood = 5; body.bloodLoss = 0; body.timer = null;
  return cost;
}
export function healCost(body) {
  let cost = 0;
  walk(body.root, x => { if (x.broken && !detachedAbove(body, x)) cost += x.brk + x.bond; });
  return cost + body.bloodLoss * 20000;
}

export function serialize(body) {
  const b = [], f = [], dt = [];
  walk(body.root, x => { if (x.broken) b.push(x.path); if (x.burning > 0) f.push(x.path); if (x.detached) dt.push(x.path); });
  return { b, f, dt, bl: +body.blood.toFixed(2), d: body.dead ? 1 : 0, l: body.laughing ? 1 : 0 };
}
/** Apply a remote body state; reports what newly happened so the observer can show it. */
export function deserialize(body, s) {
  const newlyDetached = [];
  const died = !body.dead && !!s.d;
  walk(body.root, x => {
    x.broken = s.b.includes(x.path); x.burning = s.f.includes(x.path) ? 1 : 0;
    const dt = (s.dt || []).includes(x.path);
    if (dt && !x.detached) newlyDetached.push(x);
    x.detached = dt;
  });
  body.blood = s.bl; body.dead = !!s.d; body.laughing = !!s.l;
  return { newlyDetached, died };
}
