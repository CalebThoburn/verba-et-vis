// A person is a tree of parts built from data/compositions.src.json.
// Damage is not hit points: it is energy breaking bonds, layer by layer.

export function buildBody(things) {
  const make = (spec, path) => {
    const node = { n: spec.n, path, mass: spec.mass || 0, brk: spec.break || 0, bond: spec.bond || 0, vital: spec.vital || null, material: spec.material || null, kindling: spec.kindling || 0, broken: false, burning: 0, children: [] };
    (spec.parts || []).forEach((p, i) => {
      const count = p.count || 1;
      for (let k = 0; k < count; k++) node.children.push(make(p, path + '/' + p.n + (count > 1 ? k : '')));
    });
    return node;
  };
  const root = make({ n: 'homo', parts: things.homo.parts, mass: things.homo.mass }, 'homo');
  // limbs come in pairs
  const extra = [];
  for (const c of root.children) if (c.n === 'bracchium' || c.n === 'crus') extra.push(JSON.parse(JSON.stringify(c).replaceAll(`homo/${c.n}`, `homo/${c.n}2`)));
  root.children.push(...extra);
  return { root, blood: 5, bloodLoss: 0, dead: false, cause: null };
}

export function walk(node, f) { f(node); node.children.forEach(c => walk(c, f)); }
export function partsNamed(body, n) { const r = []; walk(body.root, x => { if (x.n === n && !x.broken) r.push(x); }); return r; }
export function byPath(body, path) { let r = null; walk(body.root, x => { if (x.path === path) r = x; }); return r; }

export function status(body) {
  const s = { arms: 2, legs: 2, breath: true, bleeding: 0, burning: false };
  walk(body.root, x => {
    if (!x.broken) { if (x.burning > 0) s.burning = true; return; }
    if (x.vital === 'arm') s.arms -= 0.5;
    if (x.vital === 'leg') s.legs -= 0.5;
    if (x.vital === 'breath') s.breath = false;
    if (x.vital === 'bleed') s.bleeding += 0.08;
    if (x.n === 'caro') s.bleeding += 0.03;
  });
  s.arms = Math.max(0, Math.round(s.arms)); s.legs = Math.max(0, Math.round(s.legs));
  return s;
}

/** Break a part (and everything inside it, if it is a whole limb torn away). */
export function breakPart(body, node, cause) {
  node.broken = true;
  if (node.vital === 'death' && !body.dead) { body.dead = true; body.cause = cause || `${node.n} destroyed`; }
  return node;
}
export function detachPart(body, node, cause) {
  walk(node, x => breakPart(body, x, cause));
}

/** Kinetic impact: energy spends itself breaking layers from the outside in. */
export function impact(body, region, joules, cause) {
  const reg = body.root.children.find(c => c.n === region && !c.broken) || body.root.children.find(c => c.n === 'pectus');
  const order = ['cutis', 'caro', 'os', 'nervus', 'pulmo', 'iecur', 'cerebrum', 'cor'];
  const broken = [];
  let e = joules;
  for (const n of order) {
    const p = reg.children.find(c => c.n === n && !c.broken);
    if (!p) continue;
    if (e < p.brk) break;
    e -= p.brk; breakPart(body, p, cause); broken.push(p.n);
  }
  return { broken, left: e };
}

export function heal(body) {
  let cost = 0;
  walk(body.root, x => { if (x.broken) { cost += x.brk + x.bond; x.broken = false; } x.burning = 0; });
  cost += body.bloodLoss * 20000;
  body.blood = 5; body.bloodLoss = 0;
  return cost;
}
export function healCost(body) {
  let cost = 0;
  walk(body.root, x => { if (x.broken) cost += x.brk + x.bond; });
  return cost + body.bloodLoss * 20000;
}

export function serialize(body) {
  const b = [], f = [];
  walk(body.root, x => { if (x.broken) b.push(x.path); if (x.burning > 0) f.push(x.path); });
  return { b, f, bl: +body.blood.toFixed(2), d: body.dead ? 1 : 0 };
}
export function deserialize(body, s) {
  walk(body.root, x => { x.broken = s.b.includes(x.path); x.burning = s.f.includes(x.path) ? 1 : 0; });
  body.blood = s.bl; body.dead = !!s.d;
}
