import { World, TILE, TILE_M, W, H, M, MAT, rng, registerLiquids, LIQUID_OF } from './world.js';
import { Lexicon, parseSpell, parseCast, norm, shown, nameDeclension, nameSex } from './latin.js';
import { bindCondition, conditionValue, triggered, holdsNow, holdingNow, thingKeys, watchedBy } from './wards.js';
import { resolve, useDefinitions, useWorldData } from './target.js';
import { Senses, keysOfPerson } from './senses.js';
import { castSpell, fmtJ, ETA, PXM, G, HOLDS, burstL, heldBy, PAINT, wallsOf, capOf, wallPressure, bodyKg, wallArea } from './magic.js';
import { Liquids } from './liquid.js';
import { buildBody, bledOut, status as bodyStatus, byPath, breakPart, detachPart, impact, heal as healBody, serialize, deserialize, partsNamed, walk, mend, rejoin, lethal, judge, reshapeBody } from './body.js';
import { makeTileAtlas, drawPerson, drawDoor, drawFire, drawStone, poseOf, lookOf, SEG_REGION, squash, applySquash, puffOf } from './sprites.js';
import { drawTerrain, drawLump, INK, OUT, HALO_W } from './vector.js';
import { Wreckage } from './debris.js';
import { Net } from './net.js';

// ------------------------------------------------------------------ data
const [lexSrc, codex, comp, book1, ls, DEFS] = await Promise.all(['data/lexicon.src.json', 'data/codex.json', 'data/compositions.src.json', 'data/lexicon.wide.json', 'data/lexicon.ls.json', 'data/definitiones.json'].map(u => fetch(u, { cache: 'no-cache' }).then(r => r.json())));   // always the newest data, revalidated
useDefinitions(DEFS); useWorldData(comp);
// what each stuff is, an object, a liquid or a gas, is what its definition makes it (definitiones: status)
for (const [m, v] of Object.entries(comp.materials)) { const st = DEFS.status?.[m]; if (!st) continue; v.state = st; v.fluid = st === 'liquid'; v.gas = st === 'gas'; if (st !== 'object') v.solid = false; }
registerLiquids(comp.materials, DEFS.status || {});     // every liquid lies, pools and runs by one rule (liquid.js)
lexSrc.extra = book1;     // every word of Pliny's volumes 1-2, books 1-7 (Whitaker's dictionary); hand-made entries take precedence
lexSrc.ls = ls.words;
lexSrc.plinyOf = (l) => codex.lemmas[l]?.passages?.[0];     // what Lewis & Short says of each in Latin (CC BY-SA 4.0, Perseus Digital Library)
lexSrc.defs = DEFS;       // the magic's own dictionary: what each word means, in Latin, down to a few basic words
const attested = new Set(Object.keys(codex.lemmas));
const lex = new Lexicon(lexSrc, attested);

// ------------------------------------------------------------------ constants
const GAME_G = 1400;                         // px/s² for walking and jumping (Terraria-like feel)
const VSCALE = Math.sqrt(GAME_G / (G * PXM)); // converts real vertical speeds so heights come out right
const PROJ_G = G * PXM;                      // projectiles fly under real gravity
const VIS_DEFAULT = 30000, VIS_REGEN = 250, SPAWN_WARD = 0;   // no one is born warded: wards are spells you write ("si ..., ...")
const WARD_BIND = 50, MAX_WARDS = 6;                    // J of work to set a ward watching; how many one person can hold
const LIGHTNING_J = 900;                      // per mistake: the ancient language punishes the careless
const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ state
const canvas = $('game'), g = canvas.getContext('2d');
const ov = $('overlay'), og = ov.getContext('2d');
let ZOOM = 2, VW = 0, VH = 0;
let world, atlas, me, myId = 'me', room = { lenient: false, code: null, vis: VIS_DEFAULT };   // vis: the energy each player starts with (and can hold), set by whoever opens the room
const persons = new Map();      // id -> person (me, remote players, dummy)
const projs = [], blocks = [], lights = [], particles = [], bubbles = [], bolts = [], holes = [];
const liquids = new Liquids();
// a stream sent into someone ends in them
liquids.absorb = (d) => { const p = persons.get(d.into); return !!p && d.x > p.x - 4 && d.x < p.x + p.w + 4 && d.y > p.y && d.y < p.y + p.h; };
const timeline = [];   // what a spell does later: when a thing it moves arrives, or after a time
let wreck = null;                     // everything broken: loose parts of what was there (debris.js)
let flash = 0;
const keys = new Set();
const mouse = { x: 0, y: 0, l: false, r: false, wx: 0, wy: 0 };
let cam = { x: 0, y: 0 }, time = 0, uidN = 0, hostTick = 0, sendTick = 0;
let dig = null, hot = 0;
const HOTBAR = ['terra', 'saxum', 'lignum', 'harena', 'lapis', 'frons'];
const uid = () => `${myId}:${++uidN}`;

const net = new Net({
  onMessage: (m, from) => onNet(m, from),
  onPeerJoin: (peer) => { if (net.isHost) net.sendTo(peer, { t: 'welcome', seed: world.seed, edits: [...world.edits], doors: world.doors, deadTrees: world.trees.filter(t => t.dead).map(t => t.id), lenient: room.lenient, vis: room.vis, persons: [...persons.values()].map(snap) }); },
  onPeerLeave: (peer) => { if (net.isHost) { persons.delete(peer); net.send({ t: 'leave', id: peer }); } else if (peer === 'host') logNote('The host has left. You are alone.'); },
  onStatus: (s) => { $('lobby-status').textContent = s; $('room').textContent = s; },
});

/** The nearest place to (x, y) where a body can stand: solid ground under its feet and open air for all of it
 *  above, so no one is put inside the earth or in the air to fall. The ground may have been dug or built since. */
function standAt(x, y, h = 44, w = 12) {
  const need = Math.ceil(h / TILE), c0 = Math.floor((x + w / 2) / TILE), f0 = Math.floor((y + h) / TILE);
  const open = (tx, ty) => world.in(tx, ty) && world.get(tx, ty) === M.air && !world.solid(tx, ty);
  let best = null;
  for (let dc = -40; dc <= 40; dc++) {
    const tx = c0 + dc; if (tx < 1 || tx >= W - 1) continue;
    for (let g = Math.max(need + 1, f0 - 30); g <= Math.min(H - 1, f0 + 30); g++) {
      if (!world.solid(tx, g) || world.isLiquid(tx, g)) continue;
      let free = true; for (let k = 1; k <= need && free; k++) free = open(tx, g - k);
      if (!free) continue;
      const cost = Math.abs(dc) + 1.5 * Math.abs(g - f0);
      if (!best || cost < best.cost) best = { cost, x: tx * TILE + (TILE - w) / 2, y: g * TILE - h - 0.5 };
    }
  }
  return best ? { x: best.x, y: best.y } : { x, y };
}
/** The sex a kind of man is made with: a part of one sex (compositions) its definition says it has, or has not
 *  ("fēmina: homō quī uterum habet"; "vir: … quī testēs habet"). */
function sexOfKind(kind) {
  const sexed = []; (function w(s) { for (const q of s.parts || []) { if (q.sex) sexed.push(q); w(q); } })(comp.things.homo);
  for (let l = norm(kind), k = 0; l && k < 12; l = DEFS.clauses?.[l]?.genus, k++)
    for (const c of DEFS.clauses?.[l]?.clauses || []) for (const o of c.others) { const q = sexed.find(x => norm(x.n) === o.l); if (q && c.base === 'sum' && !c.neg) return q.sex; }
  return null;     // its definition gives it no part of either sex
}
function newPerson(id, name, color, x, y, extra = {}) {
  const r = rng([...id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7));
  if (extra.isAnimal) return newBeast(id, extra.isAnimal, x, y, extra);
  if (!extra.made) lex.defineName(name);       // a player's name is a defined word of this game (one the magic made is named by its kind)
  return { id, name, color, x, y, w: 12, h: 44, vx: 0, vy: 0, face: 1, onGround: false, vis: room.vis, ward: SPAWN_WARD, body: buildBody(comp.things, DEFS, 'homo', 0, extra.sex || nameSex(name)), sex: extra.sex || nameSex(name), inv: { lapis: 3 }, skin: Math.floor(r() * 4), hair: ['#2a1a10', '#5a3010', '#c09040', '#111'][Math.floor(r() * 4)], castT: 0, stunT: 0, deadT: 0, kills: 0, deaths: 0, fallY: y, status: {}, wards: [], events: {}, ...extra };
}

/** A creature the magic made ("fīat canis"): a body of its kind (body.js creatureSpec), sized by its weight. */
function newBeast(id, kind, x, y, extra = {}) {
  const kg = comp.animalia?.[kind] || 25, k = Math.cbrt(kg / 25);
  const coat = ['#8a6238', '#5a4030', '#c8a070', '#3a3030'][[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % 4];
  return { id, name: kind, color: coat, coat, x, y, w: Math.round(26 * k), h: Math.round(19 * k), scale: k, kg, vx: 0, vy: 0, face: 1, onGround: false, vis: 0, ward: 0,
    body: buildBody(comp.things, DEFS, kind, kg), inv: {}, castT: 0, stunT: 0, deadT: 0, kills: 0, deaths: 0, fallY: y, status: {}, wards: [], events: {}, isDummy: true, wild: true, ...extra };
}
/** A person given a body of another kind: its size and shape are the new kind's; who it is stays (magic.js
 *  reshapeAct: what both kinds have, the anima, passes on). A man's kind is drawn as a man, any other as a beast. */
function reform(p, kind, kg, body = null) {
  const prev = { x: p.x + p.w / 2, y: p.y + p.h };
  if (kind === 'homo') Object.assign(p, { isAnimal: null, w: 12, h: 44, scale: 1, kg: kg || 70 });
  else { const k = Math.cbrt(kg / 25); Object.assign(p, { isAnimal: kind, coat: p.coat || p.color, w: Math.round(26 * k), h: Math.round(19 * k), scale: k, kg }); }
  if (body) p.body = body;
  p.form = kind;
  p.x = prev.x - p.w / 2; p.y = prev.y - p.h; p.fallY = p.y;
}

// ------------------------------------------------------------------ start
function start(seed, mode) {
  world = new World(seed, comp.materials);
  world.liquidColor = (m) => LIQ_COLOR(m);
  world.onSet = (x, y) => liquids.wake(x, y); liquids.seeded = false; liquids.active.clear();
  { const set0 = world.set.bind(world); world.set = (x, y, m, record) => { changedTiles.add(`x:${x},${y}`); return set0(x, y, m, record); }; }
  atlas = makeTileAtlas(comp.materials);
  wreck = new Wreckage(atlas);
  wreck.puffFor = (id, group) => { const q = persons.get(id); return q && q.corpseId === group ? puffOf(q) : 1; };
  const name = myName();
  const sp = world.spawns[mode === 'guest' ? 1 : 0];
  me = newPerson(myId, name, $('color').value, sp.x, sp.y);
  persons.set(myId, me);
  if (mode !== 'guest') {
    const s2 = world.spawns[1];
    // the dummy's home: by the other hut, or near you in practice; it always stands on the ground there
    const home = standAt(mode === 'practice' ? sp.x + 120 : s2.x - 40, mode === 'practice' ? sp.y : s2.y);
    persons.set('dummy', newPerson('dummy', 'Simulacrum', '#7a7a50', home.x, home.y, { isDummy: true, ward: 0, home }));
    // a stray dog lives by the hut: kept by whoever holds the world (the host), seen by all
    const dog = newPerson('canis1', 'canis', '#8a6238', sp.x + 70, sp.y + 25, { isAnimal: 'canis', maker: null });
    persons.set(dog.id, dog);
  }
  $('lobby').hidden = true; ['hud', 'log', 'spellbar'].forEach(i => $(i).hidden = false);
  buildHotbar();
  logNote(`You stand outside a locked hut. Its door has two iron hinges and an iron bolt. Look at it and try <code>iānua clausa nōn est</code> or <code>iānua ērepta est</code>, and compare the cost.`);
  requestAnimationFrame(loop);
}

/** Every player names themself for each game: one word of letters, which the magic then knows as that player. */
function myName() { return $('name').value.trim().replace(/\s+/g, ''); }
function nameOk() {
  const n = myName();
  if (!n) { $('lobby-status').textContent = 'Name yourself first: the magic must know who you are in this game.'; $('name').focus(); return false; }
  if (!/^[A-Za-zĀ-ſ]+$/.test(n)) { $('lobby-status').textContent = 'A name is one word of letters.'; $('name').focus(); return false; }
  if (!nameDeclension(n)) { $('lobby-status').textContent = `A name must end in -us (second declension: Bromus) or -a (first declension: Durza), so the magic can decline it.`; $('name').focus(); return false; }
  if (lex.analyze(n).via === 'exact') { $('lobby-status').textContent = `"${n}" is already a Latin word: choose a name the magic cannot mistake for one.`; $('name').focus(); return false; }
  return true;
}
const readVis = () => { const kJ = parseFloat($('vis-start').value); room.vis = isFinite(kJ) && kJ > 0 ? Math.round(kJ * 1000) : VIS_DEFAULT; };
$('btn-practice').onclick = () => { if (!nameOk()) return; room.lenient = $('lenient').checked; readVis(); start(Math.floor(Math.random() * 1e9), 'practice'); };
$('btn-host').onclick = async () => {
  if (!nameOk()) return;
  room.lenient = $('lenient').checked; readVis();
  const code = Net.code();
  try { $('lobby-status').textContent = 'Opening a room…'; myId = 'host'; await net.host(code); room.code = code; start(Math.floor(Math.random() * 1e9), 'host'); $('room').textContent = `Room code: ${code} (share it)`; }
  catch (e) { $('lobby-status').textContent = 'Could not host: ' + (e.message || e.type); myId = 'me'; }
};
$('btn-join').onclick = async () => {
  const code = $('code').value.trim().toUpperCase();
  if (!nameOk() || code.length < 4) return;
  try { $('lobby-status').textContent = 'Connecting…'; myId = await net.join(code); room.code = code; $('room').textContent = `Room ${code}`; }
  catch (e) { $('lobby-status').textContent = 'Could not join: ' + (e.message || e.type); }
};

// ------------------------------------------------------------------ networking
function snap(p) { return { id: p.id, name: p.name, color: p.color, x: Math.round(p.x), y: Math.round(p.y), vx: Math.round(p.vx), vy: Math.round(p.vy), face: p.face, vis: Math.round(p.vis), ward: Math.round(p.ward), body: serialize(p.body), castT: p.castT, isDummy: !!p.isDummy, isAnimal: p.isAnimal || null, form: p.form || null, kg: p.kg || 70, wild: !!p.wild, maker: p.maker || null, kills: p.kills, deaths: p.deaths, onGround: p.onGround }; }
function absorb(s) {
  let p = persons.get(s.id);
  if (!p) { p = newPerson(s.id, s.name, s.color, s.x, s.y, { remote: true, isDummy: s.isDummy, ...(s.isAnimal && s.wild ? { isAnimal: s.isAnimal, maker: s.maker } : {}) }); persons.set(s.id, p); if (!s.wild) logNote(`${s.name} has entered the world.`); }
  Object.assign(p, { name: s.name, color: s.color, tx: s.x, ty: s.y, vx: s.vx, vy: s.vy, face: s.face, vis: s.vis, ward: s.ward, castT: s.castT, kills: s.kills, deaths: s.deaths, onGround: s.onGround });
  if (p.x === undefined || Math.hypot(p.x - s.x, p.y - s.y) > 120) { p.x = s.x; p.y = s.y; }
  // a body of another kind on the owner's side: take its shape before its state
  if ((s.form || 'homo') !== (p.form || (p.isAnimal || 'homo')) && !s.wild) reform(p, s.form || 'homo', s.kg || 70, buildBody(comp.things, DEFS, s.form || 'homo', s.kg || 70));
  const pose = poseOf(p, time), look = lookOf(p);
  const { newlyDetached, died, revived } = deserialize(p.body, s.body);
  if (revived && p.corpseId) { wreck.removeGroup(p.corpseId); p.corpseId = null; logNote(`${p.name} lives again.`); }
  // what the owner says broke off, we see fall off
  newlyDetached.forEach(n => limbFalls(p, n, pose, look));
  if (died) corpseFalls(p, pose);
}
function onNet(m, from) {
  if (net.isHost && from !== 'host') net.relay(m, from);
  switch (m.t) {
    case 'flow': if (!net.isHost) for (const [i, k, n] of m.c) world.setLiquid(i % W, Math.floor(i / W), k, k === M.air ? 0 : (n ?? 16)); break;     // bodies of liquid run as the host's world runs them
    case 'welcome':
      room.lenient = m.lenient; room.vis = m.vis || VIS_DEFAULT;
      start(m.seed, 'guest');
      for (const [i, mat] of m.edits) { world.t[i] = mat & 255; world.lvl[i] = mat >> 8; world.updateSky(i % W); }
      m.doors.forEach(d => { const o = world.doors.find(x => x.id === d.id); if (o) Object.assign(o, d); });
      (m.deadTrees || []).forEach(id => { const t = world.trees.find(x => x.id === id); if (t) t.dead = true; });
      m.persons.forEach(absorb);
      net.send({ t: 'state', p: snap(me) });
      break;
    case 'state': if (m.p.id !== myId && !(net.isHost && m.p.id === 'dummy')) absorb(m.p); break;
    case 'fx': applyFx(m.list, m.from); break;
    case 'say': bubble(m.id, m.text); if (m.report) { m.report.by = m.id; addEntry(m.report, false); } break;
    case 'leave': persons.delete(m.id); break;
    case 'pick': wreck.removeGroup(m.id); if (persons.get(m.by)) persons.get(m.by).events.take = time; break;
    case 'projhit': { const i = projs.findIndex(x => x.id === m.id); if (i >= 0) projs.splice(i, 1); break; }
    case 'death': {
      const killer = persons.get(m.by); if (killer) killer.kills = (killer.kills || 0) + (m.by !== m.id ? 1 : 0);
      if (killer && killer === me && m.by !== m.id) me.kills = killer.kills;
      logNote(`☠ ${m.name} died: ${m.cause}.`, 'death');
      break;
    }
  }
}
function broadcastFx(list) { if (list.length) net.send({ t: 'fx', from: myId, list }); }

// ------------------------------------------------------------------ effects (shared by spells and the world sim)
function authoritative(p) { return p.id === myId || (p.wild ? !p.remote : p.isDummy && !p.remote && (net.isHost || !net.online)); }
function applyFx(list, from) {
  for (const f of list) {
    switch (f.k) {
      case 'tile': if (f.level) world.setLiquid(f.x, f.y, LIQUID_OF[f.m] ?? M[f.m], f.level); else world.set(f.x, f.y, M[f.m] ?? 0); if (f.m !== 'air' && persons.get(from)) persons.get(from).events.build = time; break;
      case 'fire': if (world.mats[world.matName(f.x, f.y)]?.ignite) world.fire[f.y * W + f.x] = f.t; break;
      case 'unfire': world.fire[f.y * W + f.x] = 0; break;
      case 'glow': world.heat[f.y * W + f.x] = 1; break;
      case 'bolt': {
        const p = persons.get(f.id); if (!p) break;
        bolts.push({ x: p.x + 6, y: p.y + 4, until: time + 0.35, seed: Math.random() * 1e6 });
        if (Math.hypot(p.x - me.x, p.y - me.y) < 900) flash = 1;
        for (let i = 0; i < 25; i++) particles.push({ x: p.x + 6, y: p.y + 20, vx: (Math.random() - .5) * 260, vy: -Math.random() * 220, life: .5, c: Math.random() < .5 ? '#dff4ff' : '#7fc8ff', grav: 1 });
        break;
      }
      case 'gust': for (let i = 0; i < 24; i++) particles.push({ x: f.x + f.dir * 8, y: f.y - 10 + (Math.random() - .5) * 16, vx: f.dir * (180 + Math.random() * 160), vy: (Math.random() - .5) * 40, life: Math.min(1.2, (f.d || 200) / 300), c: 'rgba(220,235,255,0.7)' }); break;
      case 'flash': for (let i = 0; i < 30; i++) particles.push({ x: f.x, y: f.y, vx: (Math.random() - .5) * 300, vy: (Math.random() - .5) * 300, life: .6, c: '#ffb020' }); break;
      case 'door': {
        const d = world.doors.find(x => x.id === f.id); if (!d) break;
        if (f.set.attached === false && d.attached) { d.px = d.x * TILE; d.py = d.y * TILE; }
        const wasBroken = d.broken;
        Object.assign(d, f.set);
        if (f.set.vy !== undefined) d.vy = f.set.vy * VSCALE;
        if (f.set.broken && !wasBroken) { wreck.fromDoor(d, !!f.set.burnt); delete d.burnt; }
        break;
      }
      case 'block': {
        world.set(f.x, f.y, M.air);
        const b = { x: f.x * TILE, y: f.y * TILE, vx: 0, vy: 0, m: f.m }; blocks.push(b);
        pushOver((x, y) => { b.vx += x; b.vy += y; }, f.vx || 0, (f.vy || 0) * VSCALE, 0.3, f.cast);
        break;
      }
      case 'shatter': {
        if (persons.get(from)) persons.get(from).events.dig = time;
        // a tile breaks into four quarters of itself; they can be picked up as what it drops
        const m = M[f.m]; if (m === undefined) break;
        world.set(f.x, f.y, M.air);
        wreck.fromTile(f.x, f.y, m, f.m, (f.x * 7 + f.y * 13) % atlas.VARIANTS, f.id || `sh:${f.x},${f.y}`, { m: f.drops || f.m, n: 1 }, (comp.materials[f.m]?.density || 1000) * TILE_M ** 3);
        if (f.kick) wreck.kick(f.id || `sh:${f.x},${f.y}`, f.kick.x, f.kick.y, 80);
        break;
      }
      case 'stone': wreck.stone(f.id, f.x, f.y, f.vx || 0, f.vy || 0); break;
      case 'spawn': {
        wreck.made(f.id, f.n, f.mat, f.mass, f.x, f.y, f.len, f.color);
        keepDeed({ by: from, doer: ['p:' + from], verbs: ['facio'], to: ['g:' + f.id] });
        for (let i = 0; i < 18; i++) particles.push({ x: f.x, y: f.y + f.len / 2, vx: (Math.random() - .5) * 120, vy: (Math.random() - .5) * 120, life: .5, c: '#fff6d0' });
        break;
      }
      case 'grant': break;            // the doer now has what it needs: told in the notes
      case 'paint': {
        // the colour stays with the thing: a person, a piece, a door, the tiles, a pool
        if (f.person) { const q = persons.get(f.person); if (q) q.tint = { color: f.color, name: f.name }; }
        if (f.group) for (const d of wreck.list) if (d.group === f.group || String(d.group).startsWith(f.group + ':')) { d.tint = { color: f.color, name: f.name }; }
        if (f.door) { const d = world.doors.find(x => x.id === f.door); if (d) d.tint = { color: f.color, name: f.name }; }
        if (f.tiles) for (const q of f.tiles) world.tint.set(world.idx(q.x, q.y), { color: f.color, name: f.name });
        if (f.pool) { const pl = liquids.pools.find(x => x.id === f.pool); if (pl) pl.color = f.color; }
        break;
      }
    case 'pour': {
        // a thing let go as a liquid: its tiles (if it was tiles) are gone, and its stuff runs from where it was
        if (f.tiles) for (const q of f.tiles) world.set(q.x, q.y, M.air);
        if (f.l > 0) liquids.pour(f.mat, f.l, f.x, f.y, f.vx || 0, f.vy || 0, null, `pour:${f.mat}:${time}`);
        break;
      }
    case 'stream': {
        // what runs like water arcs from where it was into the one it is sent into
        const p = persons.get(f.to); if (!p) break;
        const to = { x: p.x + p.w / 2, y: p.y + p.h * 0.4 }, dx = to.x - f.x, dy = to.y - f.y, T = Math.min(1.2, Math.max(0.4, Math.hypot(dx, dy) / 350));
        const n = Math.min(4, Math.max(1, Math.round(f.l / 200)));
        for (let k = 0; k < n; k++) setTimeout(() => liquids.pour(f.mat, Math.min(2, f.l), f.x, f.y, dx / T, dy / T - 0.5 * GAME_G * T, null, `stream:${f.to}:${k}`, f.to), k * 180);
        break;
      }
    case 'contents': {
        const p = persons.get(f.id); if (!p) break;
        if (f.delay && !f.waited) { setTimeout(() => applyFx([{ ...f, waited: true }], from), f.delay * 1000); break; }
        const b = p.body; b.water ??= 0; b.air ??= HOLDS.air;
        const c = { x: p.x + p.w / 2, y: p.y + p.h * 0.45 };
        if (f.op === 'add') {
          b[f.kind] = (b[f.kind] || 0) + f.l; if (f.stuff) b.taken = f.stuff; if (f.kind === 'blood') b.bloodLoss = b.fluidFull - b.blood;
          // what came in is gone from where it was
          if (f.from?.pool) { const pl = liquids.pools.find(q => q.id === f.from.pool); if (pl) liquids.take(pl, f.l); }
          if (f.from?.tiles) for (const q of f.from.tiles) if (!f.stuff || MAT[world.get(q.x, q.y)] === f.stuff) world.set(q.x, q.y, M.air, true);
          if (f.from?.person) {
            // taken out of another body: from its own fluid if that is what was named, else from what it holds
            const o = persons.get(f.from.person);
            if (o?.body) { const ob = o.body, k = f.stuff && f.stuff === ob.fluid ? 'blood' : f.kind; ob[k] = Math.max(0, (ob[k] || 0) - f.l); if (k === 'blood') ob.bloodLoss = ob.fluidFull - ob.blood; }
          }
          // into a hollow part of it: the part holds it, and past what its walls bear it bursts (and spills into the body)
          if (f.path) {
            const n = byPath(b, f.path);
            if (n) {
              n.held = (n.held || 0) + f.l; n.heldStuff = f.held || f.stuff || n.heldStuff;
              const W = wallsOf(comp), cap = n.holds || n.mass;
              if (n.held > cap * (1 + W.burst / W.stiff) && !n.broken) { breakPart(b, n, `burst: ${n.held.toFixed(2)} L in a ${n.n} that holds ${cap} L`); logNote(`${p.name}'s ${n.n} bursts: ${n.held.toFixed(2)} L in what holds ${cap} L. What was in it runs into the body.`); n.held = 0; afterHarm(p, b.dead, from); }
            }
          }
          if (heldBy(b) > burstL(b, comp)) burst(p);
        } else if (f.op === 'out') {
          if (f.path) { const n = byPath(b, f.path); if (n) { n.held = Math.max(0, (n.held || 0) - f.l); if (!n.held) n.heldStuff = null; } }
          const had = b[f.kind] || 0, l = Math.min(had, f.l ?? had);
          b[f.kind] = had - l;
          if (f.kind === 'air') { for (let k = 0; k < 14; k++) particles.push({ x: c.x, y: c.y - 8, vx: (Math.random() - .5) * 90, vy: -Math.random() * 70, life: .6, c: 'rgba(230,240,255,.8)' }); }
          else { const w = woundAt(p); liquids.pour(f.kind === 'blood' ? b.fluid : f.stuff || 'aqua', l, w.x, w.y, w.dir * 80, -70, null, `${p.id}:out${time}`); }
          if (f.kind === 'blood') { b.bloodLoss = b.fluidFull - b.blood; const v = bledOut(b); if (v && !b.dead) { b.dead = true; b.cause = v; die(p, v, from); } }
        } else if (f.op === 'implode') implode(p, from);
        else if (f.op === 'collapse') collapse(p, from);
        break;
      }
    case 'pool': {
        const pl = liquids.find(f.at); if (!pl) break;
        if (f.op === 'fling') { liquids.pools = liquids.pools.filter(q => q !== pl); liquids.pour(pl.mat, pl.l, pl.x, pl.y - 3, f.vx, f.vy * VSCALE, pl.color); }
        else if (f.op === 'boil') { liquids.pools = liquids.pools.filter(q => q !== pl); for (let k = 0; k < 14; k++) particles.push({ x: pl.x + (Math.random() - .5) * Liquids.width(pl.l), y: pl.y - 2, vx: (Math.random() - .5) * 20, vy: -30 - Math.random() * 30, life: 1, c: '#ddd' }); }
        break;
      }
    case 'debris': {
        if (f.remove) { wreck.removeGroup(f.group); break; }
        if (f.burn) { const ps = wreck.list.filter(q => q.group === f.group); ps.forEach(q => { const c = wreck.center(q); for (let k = 0; k < 8; k++) particles.push({ x: c.x, y: c.y, vx: (Math.random() - .5) * 40, vy: -40 - Math.random() * 60, life: .8, c: '#ff8a20' }); }); wreck.removeGroup(f.group); break; }
        if (f.turn) { wreck.turn(f.group); break; }
        if (f.grow) { wreck.scale(f.group, f.grow); break; }
        wreck.wake(f.group);
        pushOver((x, y) => wreck.nudge(f.group, x, y), f.vx || 0, (f.vy || 0) * VSCALE, 0.3, f.cast);
        break;
      }
      case 'tree': treeFx(f); break;
      case 'carry': carryFx(f, from); break;
      case 'animal': if (f.human && !persons.has(f.id)) {
          // a person the magic made: of its kind's weight, of the sex its definition gives, made by the speaker
          const sex = sexOfKind(f.kind), b = newPerson(f.id, f.kind, '#8a6238', f.x, f.y, { sex, maker: f.by, made: true, remote: from !== myId });
          reform(b, 'homo', f.kg || 70, buildBody(comp.things, DEFS, 'homo', f.kg || 70, sex)); b.x -= b.w / 2; b.y -= b.h; persons.set(f.id, b);
          keepDeed({ by: from, doer: ['p:' + from], verbs: ['facio'], to: ['p:' + f.id] }); break;
        }
        keepDeed({ by: from, doer: ['p:' + from], verbs: ['facio'], to: ['p:' + f.id] });
        if (!persons.has(f.id)) { const b = newPerson(f.id, f.kind, '#8a6238', f.x, f.y, { isAnimal: f.kind, maker: f.by, remote: from !== myId }); if (f.kg) reform(b, f.kind, f.kg, buildBody(comp.things, DEFS, f.kind, f.kg)); b.x -= b.w / 2; b.y -= b.h; persons.set(f.id, b); } break;
      case 'contain': for (const q of wreck.list) if (q.group === f.group) { q.inside = f.in; q.carry = null; } break;
      case 'proj': projs.push({ id: f.id, x: f.x, y: f.y, vx: f.vx, vy: f.vy, mass: f.mass, kind: f.kind, mat: f.mat, owner: f.owner, life: 6 }); break;
      case 'light': lights.push({ x: f.x, y: f.y, P: f.P, until: time + f.dur, attach: f.attach }); break;
      case 'unlight': { let bi = -1, bd = 1e9; lights.forEach((l, i) => { const d = Math.hypot(l.x - f.x, l.y - f.y); if (d < bd) { bd = d; bi = i; } }); if (bi >= 0) lights.splice(bi, 1); break; }
      case 'inv': if (from === myId) me.inv[f.item] = Math.max(0, (me.inv[f.item] || 0) + f.n); break;
      case 'person': {
        const p = persons.get(f.id); if (!p) break;
        if (f.op === 'detach' && f.toward) f.paths.forEach(path => { const n = byPath(p.body, path); if (n) organFalls(p, n, f.toward); });
        if (f.op === 'graft') wreck.removeGroup(f.group);
        if (f.op === 'rejoin' || f.op === 'lose') wreck.list.filter(q => q.owner === p.id && (q.path === f.path)).forEach(q => wreck.removeGroup(q.group));
        if (!authoritative(p)) break;          // the owner applies it and reports their new state
        personFx(p, f, from);
        break;
      }
    }
  }
}
function personFx(p, f, from) {
  const was = p.body.dead;
  switch (f.op) {
    case 'ward': if (f.set !== undefined) p.ward = f.set; if (f.add) p.ward += f.add; break;
    case 'break': f.paths.forEach(path => { const n = byPath(p.body, path); if (n) breakPart(p.body, n, f.cause); }); break;
    case 'detach': f.paths.forEach(path => { const n = byPath(p.body, path); if (n) detachPart(p.body, n, f.cause); }); break;
    case 'burn': { const n = byPath(p.body, f.path); if (n) n.burning = 6; break; }
    case 'extinguish': walk(p.body.root, n => n.burning = 0); break;
    case 'heal': healBody(p.body); break;
    case 'vel':
      if (f.stop) { p.vx = 0; p.vy = 0; p.fallY = p.y; if (f.hold) p.holdT = f.hold; break; }
      pushOver((x, y) => { p.vx += x; p.vy += y * VSCALE; if (y < 0 || Math.abs(x) > 0) p.onGround = false; }, f.vx - (p.vx || 0), f.vy - (p.vy || 0) / VSCALE, 0.22, f.cast);
 p.knock = 0.5; break;
    // the magic stops only the motion the words name: "dēsine cadere" stops moving downward, not a jump's rise
    case 'halt':
      if (f.dir === 'down') { p.vy = Math.min(p.vy, 0); p.fallY = p.y; }
      else if (f.dir === 'up') p.vy = Math.max(p.vy, 0);
      else { p.vx = 0; p.vy = 0; p.fallY = p.y; }
      if (f.hold) p.holdT = f.hold;
      break;
    case 'stun': p.stunT = f.t; break;
    case 'walk': p.walkCast = f.cast; p.walkT = f.t; p.walkDir = f.dir; p.walkTo = f.to; p.walkCarried = !!f.carried; p.face = f.dir; break;    // their own legs carry them
    case 'turn': p.face = -(p.face || 1); break;
    case 'stick': p.stuck = f.into; p.vx = 0; p.vy = 0; p.glide = null; bubble(p.id, 'stuck fast!'); break;
    case 'unstick': p.stuck = null; break;
    case 'vis': p.vis = Math.max(0, Math.min(room.vis * 2, (p.vis || 0) + f.add)); bubble(p.id, f.add > 0 ? `+${(f.add / 1000).toFixed(1)} kJ` : `${(f.add / 1000).toFixed(1)} kJ`); break;
    case 'wake': p.stunT = 0; p.asleepT = 0; bubble(p.id, '!'); break;
    case 'drink': p.events.drink = time; bubble(p.id, `gulp… (${f.mat})`); for (let k = 0; k < 6; k++) particles.push({ x: p.x + p.w / 2 + (p.face || 1) * 4, y: p.y + 8, vx: (Math.random() - .5) * 30, vy: -Math.random() * 30, life: .4, c: f.mat === 'sanguis' ? '#8a1010' : '#6aa8e8' }); break;
    case 'blow': p.events.blow = time; break;
    case 'grow': { const k = f.by || 1.25, s0 = p.scale || 1, s1 = Math.min(3, s0 * k), r = s1 / s0; p.scale = s1; const bottom = p.y + p.h; p.w = Math.round(p.w * r); p.h = Math.round(p.h * r); p.y = bottom - p.h; p.kg = (p.kg || 70) * r ** 3; p.events.grow = time; break; }
    case 'become': {                    // made another kind of creature: the parts both kinds have are kept as they are
      reform(p, f.kind, f.kg, reshapeBody(p.body, comp.things, DEFS, f.kind, f.kg));
      bubble(p.id, f.kind === 'homo' ? '…' : f.kind);
      break;
    }
    case 'unmake': {                    // made into something else: no body is left, not even a corpse
      if (p.deadT > 0) { if (p.corpseId) { wreck.removeGroup(p.corpseId); p.corpseId = null; } break; }
      p.unmade = true; die(p, f.cause || 'unmade', from); if (p.corpseId) { wreck.removeGroup(p.corpseId); p.corpseId = null; }
      break;
    }
    case 'sleep': p.stunT = Math.max(p.stunT, f.t); p.asleepT = time + f.t; bubble(p.id, 'z z z…'); break;
    case 'impact': { let J = f.J; const ab = Math.min(p.ward, J); p.ward -= ab; J -= ab; if (J > 0) impact(p.body, f.region, J, f.cause); break; }
    case 'bleed': p.body.blood -= f.kg; p.body.bloodLoss = p.body.fluidFull - p.body.blood; spill(p, f.kg); { const v = bledOut(p.body); if (v) { p.body.dead = true; p.body.cause = v; } } break;
    case 'reflow': p.body.blood = Math.min(p.body.fluidFull, p.body.blood + f.l); p.body.bloodLoss = p.body.fluidFull - p.body.blood; break;
    case 'supply': p.body.supply[f.of] = Math.max(p.body.supply[f.of] || 0, time) + f.s; delete p.body.since[f.of]; break;   // magic does a part's work
    case 'purge': p.body.purged = true; break;
    case 'mend': mend(p.body, f.paths.map(path => byPath(p.body, path)).filter(Boolean)); break;
    case 'graft': case 'regrow': { const n = byPath(p.body, f.path); if (n) { rejoin(p.body, n); walk(n, x => { x.broken = false; x.torn = false; }); } break; }
    case 'rejoin': { const n = byPath(p.body, f.path); if (n && rejoin(p.body, n)) { const seg = REGION_SEG[n.path] || (n.path === 'homo/collum' ? 'caput' : null); if (seg) wreck.removeGroup(`limb:${p.id}:${p.deaths}:${seg}`); } break; }
    case 'lose': { const n = byPath(p.body, f.path); if (n) walk(n, x => { x.torn = false; }); break; }
    case 'glide': guide(personBody(p), { from: { x: p.x + p.w / 2, y: p.y + p.h / 2 }, to: f.to, dur: f.dur, cast: f.cast }, [], p.id); break;
  }
  if (['vel', 'glide', 'walk'].includes(f.op)) p.events.move = time;
  if (f.op === 'halt') p.events.halt = time;
  if (['impact', 'break', 'detach'].includes(f.op)) { p.events.hit = time; if (p.asleepT > time) { p.asleepT = 0; p.stunT = 0; } }   // struck awake
  if (f.op === 'stun') p.events.fall = time;
  if (f.op === 'detach' && !was) { const pose = poseOf(p, time), look = lookOf(p); f.paths.forEach(path => { const n = byPath(p.body, path); if (n) limbFalls(p, n, pose, look); }); }
  p.lastHitBy = from;
  afterHarm(p, was, from, ['mend', 'rejoin', 'heal', 'reflow', 'supply', 'purge', 'graft', 'regrow'].includes(f.op));
}
/** After anything happens to a body: wards that watch it fire first, then the body is judged dead or alive. */
function afterHarm(p, was, by, mending) {
  if (authoritative(p)) { checkWards(new Set(['p:' + p.id, ...(by ? ['p:' + by] : [])])); judge(p.body, time); }
  if (p.body.dead && !lethal(p.body, time)) {
    if (was && p.deadT > 0 && (mending || p.wardSaved)) revive(p, by);
    else if (!(p.deadT > 0)) { p.body.dead = false; p.body.cause = null; p.body.laughing = false; }
    else if (mending) revive(p, by);
  }
  if (!was && p.body.dead) die(p, p.body.cause || 'slain', by);
}
function revive(p, by) {
  Object.assign(p.body, { dead: false, cause: null, laughing: false });
  p.deadT = 0; p.deaths = Math.max(0, p.deaths - 1);
  if (p.corpseId) { wreck.removeGroup(p.corpseId); p.corpseId = null; }
  if (p === me) $('death').hidden = true;
  logNote(`✦ ${p.name} lives again${by && persons.get(by) && by !== p.id ? ', by ' + persons.get(by).name + "'s word" : ''}.`);
}
function die(p, cause, by) {
  if (p.deadT > 0) return;
  const pose = poseOf(p, time);
  p.body.dead = true; p.body.cause = cause; p.deadT = 6; p.deaths++;
  if (!p.noCorpse) corpseFalls(p, pose);
  if (p.body.laughing) bubble(p.id, 'ha… ha ha…');
  if (p.wards?.length) { logNote(`${p.name}'s ${p.wards.length} ward${p.wards.length > 1 ? 's' : ''} die with them.`); p.wards = []; }
  if (by && by !== p.id) { const k = persons.get(by); if (k && !k.remote) k.kills++; }
  net.send({ t: 'death', id: p.id, name: p.name, by: by || p.id, cause });
  logNote(`☠ ${p.name} died: ${cause}.`, 'death');
  if (p === me) { $('death').hidden = false; $('death-cause').textContent = cause; }
}
function respawn(p) {
  const sp0 = p.home || world.spawns[p.id === 'host' || p.id === 'me' ? 0 : 1], sp = standAt(sp0.x, sp0.y, 44, 12);
  Object.assign(p, { x: sp.x, y: sp.y, vx: 0, vy: 0, vis: room.vis, ward: 0, wards: [], events: {}, body: buildBody(comp.things, DEFS, 'homo', 0, p.sex), deadT: 0, stunT: 0, fallY: sp.y, w: 12, h: 44, scale: 1, kg: 70, unmade: false, stuck: null, isAnimal: null, form: 'homo' });
  if (p === me) $('death').hidden = true;
}
// ------------------------------------------------------------------ breaking into parts
// Nothing becomes a new sprite: a body falls as the same head, torso and limbs; a tree as its own sections.
const REGION_SEG = Object.fromEntries(Object.entries(SEG_REGION).map(([k, v]) => [v, k]));
function limbFalls(p, node, pose, look) {
  const key = REGION_SEG[node.path] || (node.path === 'homo/collum' ? 'caput' : null);
  if (!key) return;                                  // an eye or a hand is too small to draw apart
  const id = `limb:${p.id}:${p.deaths}:${key}`;
  if (wreck.get(id)) return;
  const away = Math.random() < 0.5 ? -1 : 1;
  wreck.fromPerson(id, p, pose, look, [key], { x: p.vx + away * 90, y: p.vy - 160 });
  liquids.pour(p.body.fluid, 0.3, pose.neck.x, pose.neck.y, (Math.random() - .5) * 80, -90);
}
function corpseFalls(p, pose) {
  const id = `corpse:${p.id}:${p.deaths}`;
  if (wreck.get(id)) return;
  const look = lookOf(p);
  const keys = Object.keys(SEG_REGION).filter(k => !look.detached[k]);
  if (!keys.length) return;
  wreck.fromPerson(id, p, pose, look, keys, { x: p.vx, y: p.vy }, { corpse: true });
  p.corpseId = id;
}
/** A part torn out to be carried: the limb already fallen from the body, or the organ, made a piece of flesh. */
function bodypartGroup(src, at) {
  const p = persons.get(src.pid); if (!p) return null;
  const key = REGION_SEG[src.path] || (src.path === 'homo/collum' ? 'caput' : null);
  if (key) { const id = `limb:${p.id}:${p.deaths}:${key}`; return wreck.get(id) ? id : null; }
  const n = byPath(p.body, src.path); if (!n) return null;
  const pc = wreck.add(wreck.rod(src.id, src.id, at.x, at.y, 3, 'organ', {}, n.n, n.mass || 0.3, 0, null, 'caro'));
  pc.owner = p.id; pc.path = n.path;
  return src.id;
}
/** Too full: the body bursts. Its parts fly apart, and what was in it spills out every way. */
function burst(p) {
  const pose = poseOf(p, time), look = lookOf(p), b = p.body, c = { x: p.x + p.w / 2, y: p.y + p.h * 0.45 };
  { const W = wallsOf(comp), A = wallArea(bodyKg(p, comp)), P = wallPressure(W, heldBy(b) / capOf(b));
    p.noCorpse = true; if (!b.dead) die(p, `exploded: ${heldBy(b).toFixed(1)} L in a body that holds ${capOf(b).toFixed(1)}, the walls pushed out with ${(P * A / 1000).toFixed(1)} kN where they bear ${(W.burst * A / 1000).toFixed(1)}`, p.lastHitBy); p.noCorpse = false; }
  if (p.corpseId) { wreck.removeGroup(p.corpseId); p.corpseId = null; }
  for (const key of Object.keys(SEG_REGION)) {
    if (look.detached[key]) continue;
    const a = Math.random() * Math.PI * 2, v = 260 + Math.random() * 200;
    wreck.fromPerson(`gib:${p.id}:${p.deaths}:${key}`, p, pose, look, [key], { x: Math.cos(a) * v, y: Math.sin(a) * v - 200 }, { corpse: false });
  }
  for (let k = 0; k < 6; k++) { const a = -Math.PI * (k + 0.5) / 6; liquids.pour(b.fluid, b.blood / 6, c.x, c.y, Math.cos(a) * 220, Math.sin(a) * 220, null, `${p.id}:burst${k}`); if (b.water > 0) liquids.pour(b.taken || 'aqua', b.water / 6, c.x, c.y, Math.cos(a) * 180, Math.sin(a) * 200, null, `${p.id}:burstw${k}`); }
  for (let k = 0; k < 30; k++) { const a = Math.random() * 7; particles.push({ x: c.x, y: c.y, vx: Math.cos(a) * 200, vy: Math.sin(a) * 200, life: .5, c: '#fff' }); }
  b.blood = 0; b.water = 0; b.air = 0; flash = Math.max(flash, 0.25);
}
/** Emptied and pulled on past what its walls bear: they give way inward. The body is crushed to the volume of its
 *  own flesh (it stays, caved in), and what was near it is drawn in a moment with the rush of air. */
function implode(p, by) {
  const c = { x: p.x + p.w / 2, y: p.y + p.h * 0.5 }, b = p.body;
  b.crushed = true; b.air = 0; b.water = 0;
  if (!b.dead) die(p, 'imploded: emptied, its walls drawn in past what they bear', by);
  for (let k = 0; k < 26; k++) { const a = Math.random() * 7, r = 30 + Math.random() * 20; particles.push({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r, vx: -Math.cos(a) * r * 3, vy: -Math.sin(a) * r * 3, life: .3, c: 'rgba(230,240,255,.9)' }); }
  flash = Math.max(flash, 0.15);
}
/** Crushed past what matter bears: it falls in on itself, to a point that draws in what is near it, and then is gone
 *  in a burst of light (so small a hole cannot last). */
function collapse(p, by) {
  const c = { x: p.x + p.w / 2, y: p.y + p.h * 0.5 };
  p.noCorpse = true; if (!p.body.dead) die(p, 'collapsed: emptied of everything, crushed in on itself to a point', by); p.noCorpse = false;
  if (p.corpseId) { wreck.removeGroup(p.corpseId); p.corpseId = null; }
  holes.push({ x: c.x, y: c.y, born: time, life: 7, by });
}
function runHoles(dt) {
  for (let i = holes.length - 1; i >= 0; i--) {
    const h = holes[i], age = time - h.born;
    if (age > h.life) { flash = Math.max(flash, 0.6); for (let k = 0; k < 40; k++) { const a = Math.random() * 7; particles.push({ x: h.x, y: h.y, vx: Math.cos(a) * 260, vy: Math.sin(a) * 260, life: .7, c: k % 2 ? '#fff' : '#c9a0ff' }); } holes.splice(i, 1); continue; }
    const K = 9e5 * Math.min(1, age * 2), pull = (x, y) => { const dx = h.x - x, dy = h.y - y, r2 = Math.max(64, dx * dx + dy * dy), r = Math.sqrt(r2), a = Math.min(4000, K / r2); return { ax: dx / r * a, ay: dy / r * a, r }; };
    for (const q of particles) { const f = pull(q.x, q.y); q.vx += f.ax * dt; q.vy += f.ay * dt; }
    for (let k = liquids.drops.length - 1; k >= 0; k--) { const d = liquids.drops[k], f = pull(d.x, d.y); if (f.r < 6) { liquids.drops.splice(k, 1); continue; } d.vx += f.ax * dt; d.vy += f.ay * dt; }
    for (let k = liquids.pools.length - 1; k >= 0; k--) { const pl = liquids.pools[k]; if (Math.hypot(pl.x - h.x, pl.y - h.y) < 60) { liquids.pools.splice(k, 1); liquids.pour(pl.mat, pl.l, pl.x, pl.y - 2, 0, -40, pl.color, pl.id); } }
    for (const pc of [...wreck.list]) {
      if (pc.carry) continue;
      let gone = false;
      for (const q of pc.pts) { const f = pull(q.x, q.y); if (f.r < 7) gone = true; q.px -= f.ax * dt * dt * 0.5; q.py -= f.ay * dt * dt * 0.5; }
      pc.sleep = 0; pc.still = 0;
      if (gone) wreck.removeGroup(pc.group);
    }
    for (const p of persons.values()) {
      if (p.body.dead || p.remote) continue;
      const f = pull(p.x + p.w / 2, p.y + p.h / 2);
      if (f.r > 220) continue;
      p.vx += f.ax * dt * 0.35; p.vy += f.ay * dt * 0.35;
      if (f.r < 10) die(p, 'fell into a black hole', h.by);
    }
  }
}
function drawHoles(g) {
  for (const h of holes) {
    const age = time - h.born, grow = Math.min(1, age * 3), fade = Math.max(0, Math.min(1, h.life - age));
    const r = 5 * grow * (0.6 + 0.4 * fade);
    g.save(); g.translate(h.x, h.y);
    // the light bent round it, and the swirl of what falls in
    for (let k = 0; k < 3; k++) {
      g.rotate(time * (2.5 + k)); g.strokeStyle = ['#ff9a3a', '#c070ff', '#ffe08a'][k]; g.lineWidth = 2.2 - k * 0.5; g.lineCap = 'round';
      g.beginPath(); g.ellipse(0, 0, r * (2.6 + k * 0.7), r * (1.1 + k * 0.3), 0, 0.3, 2.6); g.stroke();
    }
    g.restore();
    g.fillStyle = 'rgba(251,246,236,.9)'; g.beginPath(); g.arc(h.x, h.y, r + OUT + HALO_W + 0.6, 0, 7); g.fill();
    g.fillStyle = '#000'; g.beginPath(); g.arc(h.x, h.y, r + OUT, 0, 7); g.fill();
    g.fillStyle = '#050208'; g.beginPath(); g.arc(h.x, h.y, r, 0, 7); g.fill();
  }
}
/** Where a body bleeds from: its first broken, bleeding part, or the middle of it; and which way the blood spurts. */
function woundAt(p) {
  let at = null; walk(p.body.root, x => { if (!at && x.broken && x.bleed > 0) at = x; });
  const pose = p.pose || null, y = at?.path?.includes('caput') || at?.path?.includes('collum') ? p.y + 8 : at?.path?.includes('crus') ? p.y + p.h * 0.75 : p.y + p.h * 0.45;
  return { x: p.x + p.w / 2 + p.face * 3, y, dir: p.face || 1 };
}
/** Blood let out at once (a cut, a draining): a gush in an arc. */
function spill(p, l, mat = p.body.fluid) { const w = woundAt(p); liquids.pour(mat, l, w.x, w.y, w.dir * 70, -60, null, p.id + ':gush' + Math.round(time * 10)); }
// a liquid's colour: the colour word of its definition (sanguis: "ūmor corporis ruber"), else its stuff's own colour
const LIQ_COLOR = (m) => PAINT[DEFS.color?.[m]] || comp.materials[m]?.color || '#888';
function drawLiquids(g) {
  const col = (m, c) => c || LIQ_COLOR(m);
  g.lineJoin = 'round'; g.lineCap = 'round';
  // pools: round puddles, swelling to their size as the liquid comes in
  for (const p of liquids.pools) {
    p.shown = (p.shown || 0) + (p.l - (p.shown || 0)) * 0.12;
    const sh = Liquids.shape(p, Math.max(0.0005, p.shown)), w = sh.w, d = sh.d, px = sh.x;
    // a puddle on open ground is round; hemmed by walls, it fills the space between them, flat on top
    const shape = new Path2D();
    if (p.x0 != null && Liquids.width(p.shown) > p.x1 - p.x0 + 0.5) shape.roundRect(px - w / 2, p.y - d, w, d + 0.4, [1, 1, Math.min(3, d / 2), Math.min(3, d / 2)]);
    else shape.ellipse(px, p.y - d / 2 + 0.3, w / 2, d / 2 + 0.6, 0, 0, Math.PI * 2);
    g.strokeStyle = INK; g.lineWidth = 2; g.stroke(shape);
    g.fillStyle = col(p.mat, p.color); g.fill(shape);
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.ellipse(px - w * 0.18, p.y - d * 0.72, w * 0.16, Math.max(0.5, d * 0.16), 0, 0, Math.PI * 2); g.fill();
  }
  // the stream: drops from one source, in order, drawn as one arc of liquid
  const by = new Map();
  for (const d of liquids.drops) { if (d.delay > 0) continue; const k = d.src || d; if (!by.has(k)) by.set(k, []); by.get(k).push(d); }
  for (const list of by.values()) {
    list.sort((a, b) => (a.born || 0) - (b.born || 0));
    const c = col(list[0].mat, list[0].color);
    const runs = [[list[0]]];
    for (let k = 1; k < list.length; k++) { const a = list[k - 1], b = list[k]; if (Math.hypot(a.x - b.x, a.y - b.y) < 14) runs[runs.length - 1].push(b); else runs.push([b]); }
    for (const run of runs) {
      const w = Math.max(1.4, Math.min(3, Math.sqrt(run.reduce((s, d) => s + d.l, 0) / run.length) * 22));
      const path = new Path2D(); path.moveTo(run[0].x, run[0].y);
      if (run.length === 1) path.lineTo(run[0].x + run[0].vx * 0.01, run[0].y + run[0].vy * 0.01);
      for (let k = 1; k < run.length; k++) { const a = run[k - 1], b = run[k]; path.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2); }
      if (run.length > 1) path.lineTo(run[run.length - 1].x, run[run.length - 1].y);
      g.strokeStyle = INK; g.lineWidth = w + 1.6; g.stroke(path);
      g.strokeStyle = c; g.lineWidth = w; g.stroke(path);
      g.strokeStyle = 'rgba(255,255,255,.3)'; g.lineWidth = Math.max(0.5, w * 0.3); g.stroke(path);
    }
  }
}
/** An organ torn out whole: a small piece of the same flesh, flung toward whoever tore it. */
function organFalls(p, node, toward) {
  if (REGION_SEG[node.path] || node.path === 'homo/collum') return;
  let id = `organ:${p.id}:${p.deaths}:${node.path}`;
  while (wreck.get(id)) id += "'";                 // a heart made again and torn out again is another heart
  const c = { x: p.x + 6, y: p.y + 18 };
  const tw = toward || { x: c.x + (Math.random() - .5) * 40, y: c.y };
  const pc = wreck.add(wreck.rod(id, id, c.x, c.y, 3, 'organ', {}, node.n, node.mass || 0.3, 0, null, 'caro'));
  pc.owner = p.id; pc.path = node.path;
  const dx = tw.x - c.x, T = 0.6;
  wreck.kick(id, dx / T, -GAME_G * T / 2 - 40);
  liquids.pour(p.body.fluid, 0.15, c.x, c.y, dx / T * 0.5, -80);
}
function treeFx(f) {
  const t = world.trees.find(x => x.id === f.id); if (!t) return;
  const tiles = (parts) => parts.flatMap(pt => world.treeTiles(t, pt).map(q => ({ ...q, pt })));
  const drop = (pt) => pt === 'frons' ? 'frons' : 'lignum';
  if (f.op === 'unmade') { t.dead = true; return; }
  if (f.op === 'revive') { t.dead = false; return; }       // made to live again ('sānētur arbor')      // its stuff was made something else (tiles changed by their own effects)
  if (f.op === 'pour') {
    // made a liquid: the whole tree is gone from where it stood; its stuff runs as drops (the 'pour' effect)
    for (const q of tiles(['radix', 'truncus', 'ramus', 'frons'])) world.set(q.x, q.y, M.air);
    t.dead = true; return;
  }
  if (f.op === 'wither') {
    // the leaves fall; the dead trunk stands (Plin. 16.39.192)
    t.dead = true;
    for (const q of tiles(['frons'])) { world.set(q.x, q.y, M.air); wreck.fromTile(q.x, q.y, M.frons, 'frons', (q.x * 7 + q.y * 13) % atlas.VARIANTS, `${t.id}:${q.x},${q.y}`, { m: 'frons', n: 1 }, 2); }
    return;
  }
  const parts = f.op === 'shatter' ? ['truncus', 'ramus', 'frons'] : f.from === 'radix' ? ['radix', 'truncus', 'ramus', 'frons'] : ['truncus', 'ramus', 'frons'];
  const list = tiles(parts);
  const footY = Math.max(...list.filter(q => q.pt !== 'frons').map(q => q.y), t.base);
  for (const q of list) {
    const m = world.get(q.x, q.y), name = MAT[m], group = `${t.id}:${q.x},${q.y}`;
    world.set(q.x, q.y, M.air);
    wreck.fromTile(q.x, q.y, m, name, (q.x * 7 + q.y * 13) % atlas.VARIANTS, group, { m: drop(q.pt), n: 1 }, (comp.materials[name]?.density || 600) * TILE_M ** 3 * (name === 'frons' ? 0.1 : 1));
    if (f.op === 'shatter') wreck.kick(group, (Math.random() - .5) * 160, -Math.random() * 200, 60);
    else { const h = (footY - q.y) * TILE; wreck.kick(group, f.dir * h * 1.6, -h * 0.25, 10); }   // it topples: the higher, the faster
  }
  t.dead = true;
}
/** Where a thing lodged inside another is: in a body (its corpse, once dead), in the ground, a door, a tree. */
function whereIn(k) { const at = whereIn0(k); return at && k.off ? { x: at.x + k.off.x, y: at.y + k.off.y } : at; }
function whereIn0(k) {
  if (k.kind === 'person') { const p = persons.get(k.id); if (!p) return null; const c = p.deadT > 0 && p.corpseId && wreck.get(p.corpseId); return c ? wreck.center(c) : { x: p.x + p.w / 2, y: p.y + p.h * 0.35 }; }
  if (k.kind === 'tile' || k.kind === 'tree') return world.solid(k.x, k.y) || world.get(k.x, k.y) !== M.air ? { x: (k.x + .5) * TILE, y: (k.y + .5) * TILE } : null;
  if (k.kind === 'door') { const d = world.doors.find(x => x.id === k.id); return d && !d.broken ? (d.attached ? { x: d.x * TILE + 8, y: d.y * TILE + 24 } : { x: d.px + 8, y: d.py + 24 }) : null; }
  return null;
}
function carryFx(f, from) {
  const src = f.src || {}, id = f.id || `carry:${time}`;
  const group = src.kind === 'debris' ? src.group : src.kind === 'bodypart' ? bodypartGroup(src, f.from) : id;
  const then = (f.then || []).map(x => x.k === 'shatterCarried' ? { ...x, group } : x.group === '$carried' ? { ...x, group } : x);
  let body = null;
  const tileStuff = (q, gid) => { const m = world.get(q.x, q.y); if (m === M.air) return false; world.set(q.x, q.y, M.air); wreck.fromTile(q.x, q.y, m, MAT[m], (q.x * 7 + q.y * 13) % atlas.VARIANTS, gid, { m: comp.materials[MAT[m]]?.drops || MAT[m], n: 1 }, (comp.materials[MAT[m]]?.density || 1000) * TILE_M ** 3); return true; };
  switch (src.kind) {
    case 'bodypart': if (group) body = pieceBody([group]); break;
    case 'tile': tileStuff(src, id); body = pieceBody([id]); break;
    case 'tiles': for (const q of src.tiles) tileStuff(q, id); body = pieceBody([id]); break;      // a joined mass moves whole, one piece
    case 'stone': wreck.stone(id, f.from.x, f.from.y); body = pieceBody([id]); break;
    case 'debris': body = pieceBody([src.group]); break;
    case 'door': { const d = world.doors.find(x => x.id === src.id); if (!d) break; if (d.attached) { d.px = d.x * TILE; d.py = d.y * TILE; } Object.assign(d, { attached: false, hinges: 0, locked: false, open: true }); body = doorBody(d); break; }
    case 'person': {
      const p = persons.get(src.id); if (!p) break;
      // a body is moved where it is simulated; elsewhere its arrival is awaited
      if (!authoritative(p)) { if (then.length) timeline.push({ at: time + f.dur, list: then, from, cast: f.cast }); return; }
      body = personBody(p); break;
    }
    case 'tree': {
      const t = world.trees.find(x => x.id === src.id); if (!t) break;
      const groups = [];
      for (const q of src.tiles) { const g2 = `${t.id}:${q.x},${q.y}`; if (tileStuff(q, g2)) groups.push(g2); }
      t.dead = true; body = pieceBody(groups); break;
    }
  }
  if (!body) { if (then.length) timeline.push({ at: time + f.dur, list: then, from, cast: f.cast }); return; }
  guide(body, f, then, from);
}
// ------------------------------------------------------------------ guided motion
// A thing a spell moves is not set down where it is going. The magic takes hold of it as it is, where it is and
// however it is already moving, and acts on it until the words are true: each moment it pushes the straightest way
// from its present state toward the goal, never harder than the push allows. So it speeds up, slows to arrive, and
// if the goal runs it overshoots and swings round after it. Done is when it is there ("in arborem": inside the tree).
const guides = [], pushes = [];
function guide(body, f, then, from) {
  for (let i = guides.length - 1; i >= 0; i--) if (guides[i].body.key === body.key) guides.splice(i, 1);     // a new command on the same thing replaces the old
  const into = then.find(x => x.k === 'contain' || (x.k === 'person' && x.op === 'stick'))?.[then.find(x => x.k === 'contain') ? 'in' : 'into'];
  const track = into || f.track || null;
  const at = body.pos(), d0 = Math.max(8, Math.hypot(f.to.x - f.from.x, f.to.y - f.from.y)), cruise = d0 / Math.max(0.35, f.dur);
  const vmax = Math.max(90, cruise * 1.6), amax = Math.max(320, vmax * 2.4);
  let off = { x: 0, y: 0 };
  if (track) { const w = whereIn0(track); if (w) off = { x: f.to.x - w.x, y: f.to.y - w.y }; }
  body.hold();
  guides.push({ body, to: f.to, track, off, v: body.vel(), vmax, amax, then, from, cast: f.cast, age: 0, into: !!into, gv: { x: 0, y: 0 }, last: null, start: at });
}
function runGuides(dt) {
  for (let i = guides.length - 1; i >= 0; i--) {
    const g = guides[i];
    if (!g.body.alive()) { guides.splice(i, 1); if (g.then.length) applyFx(g.then, g.from); continue; }
    g.age += dt;
    let goal = g.to;
    if (g.track) { const w = whereIn0(g.track); if (w) goal = { x: w.x + g.off.x, y: w.y + g.off.y }; }
    // how the goal itself is moving, smoothed: the magic leads a running goal a little
    if (g.last) { const k = Math.min(1, dt * 6); g.gv.x += ((goal.x - g.last.x) / dt - g.gv.x) * k; g.gv.y += ((goal.y - g.last.y) / dt - g.gv.y) * k; }
    g.last = goal;
    const at = g.body.pos(), dx = goal.x - at.x, dy = goal.y - at.y, d = Math.hypot(dx, dy) || 0.001;
    const lead = Math.min(0.5, d / g.vmax), ax = dx + g.gv.x * lead, ay = dy + g.gv.y * lead, ad = Math.hypot(ax, ay) || 0.001;
    // the speed that can still be shed before the goal, and the goal's own speed on top
    const want = Math.min(g.vmax, Math.sqrt(2 * g.amax * 0.8 * ad));
    const tx = ax / ad * want + g.gv.x, ty = ay / ad * want + g.gv.y;
    let px = tx - g.v.x, py = ty - g.v.y; const pm = Math.hypot(px, py), lim = g.amax * dt;
    if (pm > lim) { px *= lim / pm; py *= lim / pm; }
    g.v.x += px; g.v.y += py;
    g.body.move(g.v.x * dt, g.v.y * dt);
    const rel = Math.hypot(g.v.x - g.gv.x, g.v.y - g.gv.y);
    const there = g.into ? d < 9 : d < 6 && rel < 60;
    if (there || g.age > 30) {
      if (!there) g.body.move(dx, dy);           // long past any reason: the magic sets it down
      guides.splice(i, 1);
      g.body.release(g.into ? { x: 0, y: 0 } : { x: g.v.x * 0.3, y: g.v.y * 0.3 });
      if (g.then.length) applyFx(g.then, g.from);
    }
  }
  // a push is a force over a moment, not a jolt: the speed is given over a fifth to a third of a second
  for (let i = pushes.length - 1; i >= 0; i--) {
    const u = pushes[i], k = Math.min(dt, u.left) / u.T;
    u.left -= dt; u.add(u.dv.x * k, u.dv.y * k);
    if (u.left <= 0) pushes.splice(i, 1);
  }
}
function pushOver(add, dvx, dvy, T, cast) { if (dvx || dvy) pushes.push({ add, dv: { x: dvx, y: dvy }, T, left: T, cast }); }
const busy = (cast) => Array.isArray(cast) ? cast.some(c => busy1(c)) : busy1(cast);
const busy1 = (cast) => [...persons.values()].some(p => p.walkCast === cast && p.walkT > 0) || guides.some(g => g.cast === cast) || pushes.some(u => u.cast === cast) || timeline.some(e => e.cast === cast);
// what a guide holds: a group of pieces, a door, a body
function pieceBody(groups) {
  const set = new Set(groups), ps = () => wreck.list.filter(p => set.has(p.group));
  return {
    key: 'g:' + groups.join('|'),
    alive: () => ps().length > 0,
    pos: () => { const l = ps(); if (!l.length) return { x: 0, y: 0 }; const c = l.map(p => wreck.center(p)); return { x: c.reduce((s, q) => s + q.x, 0) / c.length, y: c.reduce((s, q) => s + q.y, 0) / c.length }; },
    vel: () => { const q = ps()[0]?.pts[0]; return q ? { x: (q.x - q.px) * 60, y: (q.y - q.py) * 60 } : { x: 0, y: 0 }; },
    move: (dx, dy) => { for (const p of ps()) for (const q of p.pts) { q.x += dx; q.y += dy; q.px = q.x; q.py = q.y; } },
    hold: () => { for (const p of ps()) { p.carry = { guided: true }; p.sleep = 0; delete p.inside; } },
    release: (v) => { for (const p of ps()) { p.carry = null; p.sleep = 0; p.still = 0; for (const q of p.pts) { q.px = q.x - v.x / 60; q.py = q.y - v.y / 60; } } },
  };
}
function doorBody(d) {
  return {
    key: 'd:' + d.id, alive: () => !d.broken,
    pos: () => ({ x: d.px + 7, y: d.py + 23 }), vel: () => ({ x: d.vx || 0, y: d.vy || 0 }),
    move: (dx, dy) => { d.px += dx; d.py += dy; },
    hold: () => { d.guided = true; d.vx = 0; d.vy = 0; }, release: (v) => { d.guided = false; d.vx = v.x; d.vy = v.y; },
  };
}
function personBody(p) {
  return {
    key: 'p:' + p.id, alive: () => persons.has(p.id) && !(p.body.dead && !p.wild && p.deadT > 0 && p.corpseId),
    pos: () => ({ x: p.x + p.w / 2, y: p.y + p.h / 2 }), vel: () => ({ x: p.vx || 0, y: (p.vy || 0) / VSCALE }),
    move: (dx, dy) => { p.x += dx; p.y += dy; },
    hold: () => { p.glide = { guided: true }; p.stuck = null; },
    release: (v) => { p.glide = null; p.vx = v.x; p.vy = v.y * VSCALE; p.fallY = p.y; },
  };
}
function runTimeline() {
  for (let i = timeline.length - 1; i >= 0; i--) {
    const e = timeline[i]; if (time < e.at) continue;
    timeline.splice(i, 1);
    for (const f of e.list) if (f.k === 'shatterCarried') wreck.kick(f.group, 0, -60, 220);
    applyFx(e.list.filter(f => f.k !== 'shatterCarried'), e.from);
  }
}

// ------------------------------------------------------------------ casting
const names = () => [...persons.values()].map(p => p.name);
function cast(text) {
  if (!text.trim() || !me || me.body.dead) return;
  if (me.stunT > 0) { logNote('You cannot speak: you are stunned.'); return; }
  const st0 = bodyStatus(me.body);
  if (st0.senseless) { logNote('Your brain is broken: the citadel of the senses and the governance of the mind (Plin. 11.37.135). You cannot speak a word of power. Only your wards act for you.'); return; }
  if (st0.mute) { logNote('You have no voice: the words of power need a tongue and a windpipe (Plin. 11.37.175-176). Only your wards act for you.'); bubble(myId, '…'); return; }
  const intent = parseCast(lex, text, names());
  if (intent.errors.length) return smite(text, intent);
  if (intent.refuse) { logNote(intent.refuse); return; }
  if (intent.series) {
    // one command after another: each is done until it is true, then the next is spoken by the magic
    series = { steps: intent.steps, i: 0, cast: null, t: time, text };
    return;
  }
  castOne(text, intent);
}
let series = null;
function runSeries() {
  if (!series || !me) return;
  if (me.body.dead || me.stunT > 0) { logNote(`The rest of "${series.text}" is not done: ${me.body.dead ? 'you are dead' : 'you are stunned'}.`); series = null; return; }
  if (series.cast && (busy(series.cast) || time - series.t < 0.25)) return;
  const st = series.steps[series.i++];
  if (!st) { series = null; return; }
  series.t = time;
  // "dum": the commands joined by it are begun together, and the series waits until all of them are done
  const casts = [castOne(st.text, st.intent)];
  while (series.steps[series.i]?.together) { const nx = series.steps[series.i++]; casts.push(castOne(nx.text, nx.intent)); }
  series.cast = casts.filter(Boolean).length > 1 ? casts.filter(Boolean) : casts.find(Boolean) || null;
  if (series.i >= series.steps.length && !series.cast) series = null;
}
/** Cast one command; what it sets moving carries its cast id, so a series can wait until it is done. */
function castOne(text, intent) {
  me.castT = 0.7;
  const cast = uid();
  if (intent.conditional) {
    if (intent.cond.dropped) fillDropped(intent.cond);
    if (intent.then.dropped && !intent.then.patient && !intent.then.inherited) fillDropped(intent.then);
    remember(intent.cond); remember(intent.then);
    return castConditional(text, intent);
  }
  const filled = fillDropped(intent);
  const plan = castSpell(baseCtx(intent, filled?.cand ? { presetTarget: filled.cand } : {}));
  remember(intent, plan);
  plan.fx.forEach(f => { f.cast = cast; });
  const outcome = spend(plan, text);
  const report = buildReport(text, intent, plan, outcome, me.name);
  addEntry(report, true);
  bubble(myId, text);
  net.send({ t: 'say', id: myId, text, report: { ...report, mine: false } });
  return outcome === 'done' ? cast : null;
}
function baseCtx(intent, extra = {}) { return { lex, intent, world, liquids, history, caster: me, persons: [...persons.values()], cursor: { x: mouse.wx, y: mouse.wy }, debris: wreck, comp, deeds, senses, lights, time, view: { x0: cam.x, y0: cam.y, w: VW, h: VH }, viewSize: { w: VW, h: VH }, ...extra }; }
const senses = new Senses();     // who touches what, without any spell
/** Things that happen to a body as it moves: a landing after a drop is a fall, whoever's body it is. */
function trackBody(p) {
  if (p.body.dead) { p._air = null; return; }
  if (p._face !== undefined && p.face !== p._face) p.events.turn = time;
  p._face = p.face;
  if (!p.onGround) { if (!p._air) p._air = { top: p.y }; p._air.top = Math.min(p._air.top, p.y); }
  else if (p._air) { if ((p.y - p._air.top) / PXM > 1.5) p.events.fall = time; p._air = null; }
}
// ------------------------------------------------------------------ context: what a sentence without a subject means
// The things your spells mention, in the order the words named them. A sentence with no subject ("claudatur",
// "clausa aperiatur", "moriatur") means the last thing mentioned that fits its number, and its gender when a
// nominative adjective gives one; failing that, the nearest such thing.
const mentions = [];
function remember(intent, plan) {
  const list = [];
  const add = (np, cand) => { if (!np) return; if (!np.self && !np.you) list.push({ np, cand: cand || null, at: np.at ?? 99 }); add(np.poss, null); };
  add(intent.patient, plan?.target && plan.target.type !== 'none' ? plan.target : null);
  add(intent.agent); add(intent.means); add(intent.goal); add(intent.projectile);
  list.sort((a, b) => a.at - b.at).forEach(m => mentions.push({ ...m, gen: m.np.gen || null, num: m.np.num || 'sg', t: time }));
  while (mentions.length > 24) mentions.shift();
}
const nameGen = (n) => /um$/i.test(n) ? 'n' : /a$/i.test(n) ? 'f' : 'm';
function fillDropped(it) {
  const d = it.dropped;
  if (!d || (d.role === 'patient' ? it.patient : it.agent)) return null;
  const fits = (num, gen) => num === d.num && (!d.gen || !gen || gen === d.gen);
  const dress = (np) => ({ ...np, at: undefined, mods: [...(np.mods || []), ...d.mods], desc: [...(np.desc || []), ...d.desc] });
  let pick = null;
  for (let k = mentions.length - 1; k >= 0 && !pick; k--) {
    const m = mentions[k];
    if (!fits(m.num, m.gen)) continue;
    const cand = m.cand ? m.cand : resolve(baseCtx(it), m.np, it.action);
    if (cand && cand.type !== 'none') pick = { np: dress(m.np), cand: m.cand, how: 'the last thing mentioned' };
  }
  if (!pick) {
    // nothing mentioned fits: the nearest thing that does
    const kinds = [...[...persons.values()].filter(p => p !== me).map(p => ({ lemma: p.name, name: p.name, pos: 'name', num: 'sg', gen: nameGen(p.name) })),
      { lemma: 'ianua', pos: 'noun', num: 'sg', gen: 'f' }, { lemma: 'arbor', pos: 'noun', num: 'sg', gen: 'f' }, { lemma: 'lapis', pos: 'noun', num: 'sg', gen: 'm' }, { lemma: 'arbor', pos: 'noun', num: 'pl', gen: 'f' }];
    let best = null, bd = Infinity;
    for (const k of kinds) {
      if (!fits(k.num, k.gen)) continue;
      const np = dress({ ...k, mods: [], desc: [] }), cand = resolve(baseCtx(it), np, it.action);
      if (!cand || cand.type === 'none' || !cand.pos || cand.from === 'pouch') continue;     // what you carry is not "the nearest thing"
      const dd = Math.hypot(cand.pos.x - (me.x + 6), cand.pos.y - (me.y + 22));
      if (dd < bd) { bd = dd; best = { np, cand, how: 'the nearest thing' }; }
    }
    pick = best;
  }
  if (!pick) { it.notes.push('The sentence has no subject, and nothing near fits it.'); return null; }
  if (d.role === 'patient') it.patient = pick.np; else it.agent = pick.np;
  it.notes.push(`No subject is spoken, so it is ${pick.np.self ? 'you' : pick.np.name || pick.np.lemma}: ${pick.how}${d.gen ? ` that is ${({ m: 'masculine', f: 'feminine', n: 'neuter' })[d.gen]}` : ''}${d.num === 'pl' ? ' (plural)' : ''}.`);
  return d.role === 'patient' ? pick : null;
}

// every spell spoken, by anyone, is a deed a ward can watch for: who spoke, the verbs, what it touched
const deeds = [];
// and what was done, by whom, to whom, kept for good: every spell that happened (its speaker, the doer of its verb, its
// verbs, what it was done to), every thing made, every blow struck. A definition's clause is tested against it
// (target.js relationHolds: "rēx: vir quī cīvitātem regit" — has he led it?)
const history = [];
function keepDeed(h) { history.push({ t: time, ...h }); if (history.length > 20000) history.shift(); }
function recordDeed(r) {
  if (!r || !r.by) return;
  if (r.outcome === 'done' && r.deed?.verbs?.length) keepDeed({ by: r.by, doer: r.deed.doer?.length ? r.deed.doer : ['p:' + r.by], verbs: r.deed.verbs, to: r.deed.keys || [] });
  const sp = persons.get(r.by);
  deeds.push({ t: time, x: sp?.x, y: sp?.y, by: r.by, wardId: r.wardId || null, verbs: r.deed?.verbs || [], act: r.deed?.act || null, keys: r.deed?.keys || [] });
  while (deeds.length && time - deeds[0].t > 30) deeds.shift();
}
/** Pay for a plan from your vis and make it happen; or, if it costs more than you have, it takes everything and fails. */
function spend(plan, text) {
  const total = plan.total || 0;
  if (total <= me.vis) {
    me.vis -= total;
    const ids = (list) => list.forEach(f => { if (['proj', 'shatter', 'carry', 'stone', 'animal'].includes(f.k) && !f.id) f.id = uid(); if (f.then) ids(f.then); });
    ids(plan.fx);
    applyFx(plan.fx, myId); broadcastFx(plan.fx);
    return plan.steps.length ? 'done' : 'nothing';
  }
  me.vis = 0;
  if (room.lenient) { me.stunT = 5; return 'faint'; }
  die(me, `spent beyond strength on "${text}" (${fmtJ(total)} needed)`, myId);
  return 'death';
}

// ------------------------------------------------------------------ wards: "si ..., ..."
function castConditional(text, intent) {
  const ctx = baseCtx(intent.cond);
  const bound = bindCondition(ctx, intent.cond);
  const say = (report) => { addEntry(report, true); bubble(myId, text); net.send({ t: 'say', id: myId, text, report: { ...report, mine: false } }); };
  const base = { by: myId, deed: { verbs: [], act: null, keys: [], setWard: true }, who: me.name, text, words: buildReport(text, intent, { steps: [], notes: [] }, 'nothing', me.name).words, notes: [...intent.notes], steps: [], base: 0, ward: 0, range: 1, dist: 0, fuzz: 1 + 0.15 * (intent.fuzzy || 0), total: 0, visLeft: me.vis, cite: null, comp: null };
  if (bound.why) return say({ ...base, action: 'ward', outcome: 'nothing', notes: [...base.notes, bound.why] });
  if (intent.standing) {
    // a standing ward: bind it to the thing, and pay only for watching now; each firing is paid when it fires
    const d = Math.hypot(bound.cand.pos.x - (me.x + 6), bound.cand.pos.y - (me.y + 22)) / PXM, range = 1 + d / 20;
    const plan = { steps: [{ what: `bind a ward to watch ${bound.desc}`, J: WARD_BIND, how: 'the attention the ward holds' }], fx: [], notes: [], total: WARD_BIND / ETA * range * base.fuzz, range, dist: d };
    const outcome = spend(plan, text);
    if (outcome === 'done') {
      const wid = uid(); bound.wardId = wid;
      const w0 = { id: wid, text, cond: intent.cond, then: intent.then, bound, prev: conditionValue(bound, ctx), fired: 0, firedAt: -9 };
      if (bound.wide) triggered(w0, ctx);        // learn what already holds: only a change sets it off
      me.wards.push(w0);
      if (me.wards.length > MAX_WARDS) { const old = me.wards.shift(); logNote(`Your oldest ward ("${old.text}") lapses: no one can hold more than ${MAX_WARDS}.`); }
    }
    // the words that set the ward are not themselves something it sees
    const after = (r) => { if (outcome === 'done') { const w = me.wards[me.wards.length - 1]; if (bound.wide) triggered(w, baseCtx(intent.cond)); w.prev = conditionValue(bound, baseCtx(intent.cond)); } return r; };
    return after(say({ ...base, action: 'ward', target: bound.desc, steps: plan.steps, base: WARD_BIND, range, dist: d, total: plan.total, outcome, visLeft: me.vis,
      notes: [...base.notes, `Subjunctive: a standing ward. Whenever ${describeCond(intent.cond, bound)}, "${thenText(text)}" is cast, and you pay for it then. It ends when you die.`] }));
  }
  // indicative: look once, now
  if (!holdsNow(bound, ctx, time)) return say({ ...base, action: 'check', target: bound.desc, outcome: 'nothing', notes: [...base.notes, `Indicative: checked once. It is not so that ${describeCond(intent.cond, bound)}: nothing is done.`] });
  const res = fireThen(intent.then, bound, text, 'once');
  say({ ...res.report, notes: [`Indicative: checked once. It is so that ${describeCond(intent.cond, bound)}, so:`, ...res.report.notes] });
}
const thenText = (text) => { const m = text.split(','); return (/^\s*si\b/i.test(text) ? m.slice(1) : m.slice(0, -1)).join(',').trim() || text; };
function describeCond(A, b) {
  const st = ({ move: 'moved', detach: 'torn away', break: 'broken', kill: 'dead', burn: 'burning', open: 'open', close: 'shut', throw: 'struck', fall: 'knocked down', raise: 'lifted' })[A.baseAction];
  // [he does it, you do it]; verbs with an object take it after
  const K = { die: ['dies', 'die'], live: ['is alive', 'are alive'], breathe: ['breathes', 'breathe'], bleed: ['bleeds', 'bleed'], flow: ['bleeds', 'bleed'], go: ['is on the move', 'are on the move'],
    speak: ['speaks', 'speak'], sleep: ['is senseless', 'are senseless'], wake: ['is awake', 'are awake'], stand: ['stands', 'stand'], lie: ['lies down', 'lie down'], still: ['keeps still', 'keep still'],
    jump: ['jumps', 'jump'], rise: ['rises', 'rise'], descend: ['comes down', 'come down'], swim: ['is in water', 'are in water'], wet: ['is wet', 'are wet'], dry: ['is dry', 'are dry'], sink: ['is under water', 'are under water'],
    warm: ['is warm', 'are warm'], shine: ['is in the light', 'are in the light'], hide: ['is out of sight', 'are out of sight'], appear: ['is in sight', 'are in sight'], ill: ['is hurt', 'are hurt'],
    fly: ['is off the ground', 'are off the ground'], laugh: ['laughs', 'laugh'], blind: ['is blind', 'are blind'], turn: ['turns', 'turn'], rot: ['rots', 'rot'],
    touch: ['touches', 'touch'], enter: ['enters', 'enter'], hit: ['strikes', 'strike'], approach: ['comes near', 'come near'], depart: ['goes away from', 'go away from'], near: ['is near', 'are near'],
    follow: ['follows', 'follow'], see: ['sees', 'see'], hear: ['hears', 'hear'], hold: ['holds', 'hold'], take: ['takes something', 'take something'], dig: ['digs', 'dig'], build: ['builds', 'build'] };
  const name = (c, np) => !c ? (np ? `any ${np.lemma}` : 'anyone') : c.type === 'stone' ? 'any stone' : c.desc === 'yourself' ? 'you' : c.desc;
  const k = K[b.kind];
  if (k) {
    const OBJ = ['touch', 'enter', 'hit', 'see', 'hear', 'hold', 'follow', 'approach', 'depart', 'near'];
    const who = b.subj ? name(b.subj, A.agent) : OBJ.includes(b.kind) && b.cand && (!b.active || b.agent) ? (A.voice === 'pas' ? 'anything' : 'anyone') : name(b.cand, A.patient);
    const what = b.goal ? ' ' + name(b.goal, A.goal) : OBJ.includes(b.kind) && b.cand && (b.subj || A.voice === 'pas') ? ' ' + name(b.cand, A.patient) : ['approach', 'depart', 'near', 'follow'].includes(b.kind) && !b.subj ? ' you' : '';
    return `${b.neg ? 'it is not so that ' : ''}${who} ${who === 'you' ? k[1] : k[0]}${what}`;
  }
  if (st) return `${b.desc} ${b.neg ? 'is not' : 'is'} ${st}`;
  const g = lex.brief(A.verb);
  return `${b.agent && b.cand ? b.agent.desc + ' does' : ''} "${lex.cite(A.verb)}"${g ? ` (${g})` : ''} ${b.cand ? 'to ' + b.cand.desc : 'by ' + b.desc}${b.neg ? ' (not)' : ''}`.trim();
}
/** Cast the main clause of a ward. Its dropped subject is the very thing the si-clause watches. */
function fireThen(B, bound, text, why, wardId = null, onlyIfNeeded = false) {
  const which = bound.hit || bound;           // a ward on "any sanguis" answers the blood that set it off
  const sameThing = which.cand && (B.inherited || (B.patient && !B.patient.poss && B.patient.lemma === (which.cand.nodes?.[0]?.n ?? null)));
  const plan = castSpell(baseCtx(B, { presetTarget: sameThing ? which.cand : null, rescue: true }));
  if (onlyIfNeeded && (!plan.ok || !(plan.base > 0))) return null;     // the answer would change nothing: stay quiet
  const outcome = spend(plan, text);
  const report = buildReport(text, B, plan, outcome, why === 'once' ? me.name : `${me.name}'s ward`);
  if (wardId) report.wardId = wardId;           // a ward's own deed never sets it off again
  return { plan, outcome, report };
}
// ------------------------------------------------------------------ what acted, and the wards it may set off
// Every 20th of a second, each thing that did something (moved, fell, was struck, bled, burned, broke, was
// changed by a spell, or spoke one) is looked at by the wards that watch it; a ward watching nothing that acted is
// not asked. A ward that watches stuff by its kind ("si lapis cadat") is asked whenever anything acts.
const WARD_DT = 0.05;
let wardClock = 0, lastSig = new Map();
const acted = new Set(), changedTiles = new Set();
const markActed = (keys) => { for (const k of keys) acted.add(String(k).split('/')[0]); };
function noteActors() {
  for (const p of persons.values()) {
    const b = p.body;
    const sig = `${Math.round(p.x)},${Math.round(p.y)},${p.face},${b.dead ? 1 : 0},${b.blood.toFixed(2)},${p.stunT > 0 ? 1 : 0},${p.ward}`;
    const hurt = Object.values(p.events || {}).some(t => time - t < WARD_DT * 1.5);
    let burning = false, harm = 0; walk(b.root, x => { if (x.burning > 0) burning = true; if (x.broken) harm++; if (x.detached) harm += 1000; });
    const full = sig + '|' + harm;
    if (lastSig.get(p.id) !== full || hurt || burning) { markActed(['p:' + p.id]); lastSig.set(p.id, full); }
  }
  for (const pc of wreck.list) if (!pc.sleep || pc.carry) { markActed(['g:' + pc.group]); if (pc.owner) markActed(['p:' + pc.owner]); }
  for (const d of world.doors) { const sig = `${d.open},${d.attached},${d.broken},${d.fire > 0},${Math.round(d.px || 0)},${Math.round(d.py || 0)}`; if (lastSig.get('d' + d.id) !== sig) { markActed(['d:' + d.id]); lastSig.set('d' + d.id, sig); } }
  for (const t of world.trees) { const sig = `${t.dead},${!!t.burning}`; if (lastSig.get('t' + t.id) !== sig) { markActed(['t:' + t.id]); lastSig.set('t' + t.id, sig); } }
  for (const k of changedTiles) acted.add(k); changedTiles.clear();
  for (const d of deeds) if (time - d.t < WARD_DT * 1.5) { markActed(['p:' + d.by, ...(d.keys || [])]); }
}
function wardTick(dt) {
  wardClock += dt;
  if (wardClock < WARD_DT) return;
  wardClock = 0;
  noteActors();
  if (acted.size && !me.body.dead) checkWards(acted);
  acted.clear();
}
let wardDepth = 0;
function checkWards(actors = null) {
  if (!me || !me.wards.length || wardDepth > 2) return;
  wardDepth++;
  try {
    const ctx = baseCtx(null);
    const asked = (w) => {
      if (!actors) return true;
      if (typeof w.prev === 'boolean' && (w.bound.neg ? !w.prev : w.prev) && w.firedAt != null && time - w.firedAt >= 1) return true;   // still holding: asked again each second
      const keys = watchedBy(w, ctx);
      return !keys || [...keys].some(k => actors.has(k));
    };
    // every ward sees the event as it happened, before any ward's answer changes it
    // "si" is "whenever": a ward answers when its condition comes true, and again (each second) while it stays
    // true, if its answer would still change something ("si sanguis defluat, refluat": the blood keeps coming back)
    const due = me.wards.filter(asked).map(w => {
      const rising = triggered(w, ctx);
      const holding = !rising && typeof w.prev === 'boolean' && (w.bound.neg ? !w.prev : w.prev) && w.firedAt != null && time - w.firedAt >= 1;
      if (holding && w.bound.wide) { const h = holdingNow(w.bound, ctx); if (!h) return null; w.bound.hit = h; }
      return rising ? [w, false] : holding ? [w, true] : null;
    }).filter(Boolean);
    for (const [w, again] of due) {
      me.wardSaved = true;
      const res = fireThen(w.then, w.bound, w.text, 'ward', w.id, again);
      me.wardSaved = false;
      if (again) w.firedAt = time;
      if (!res) continue;
      w.fired = (w.fired || 0) + 1; w.firedAt = time; w.bound.firedAt = time;   // a deed already answered does not set it off again
      if (again) res.report.notes.unshift(w.fired > 1 ? 'It still holds, so the ward answers again.' : 'It already holds, so the ward answers at once.');
      res.report.notes.unshift(`The ward fires: ${describeCond(w.cond, w.bound)}.`);
      addEntry(res.report, true);
      net.send({ t: 'say', id: myId, text: w.text, report: { ...res.report, mine: false } });
      bubble(myId, '✦ ' + w.text);
    }
  } finally { wardDepth--; }
}

/** A misspoken word: lightning strikes the speaker. The spell itself never happens. */
function smite(text, intent) {
  const n = intent.errors.length, J = LIGHTNING_J * n;
  const absorbed = Math.min(me.ward, J); me.ward -= absorbed;
  const through = J - absorbed;
  let broken = [];
  if (through > 0) {
    if (room.lenient) me.stunT = Math.max(me.stunT, 3);
    else {
      broken = impact(me.body, 'pectus', through, `struck by lightning for misspeaking "${text}"`).broken;
      const tun = partsNamed(me.body, 'tunica')[0]; if (tun && !tun.burning) tun.burning = 6;
      me.stunT = Math.max(me.stunT, 1.5);
    }
  }
  me.castT = 0;
  const fx = [{ k: 'bolt', id: myId }]; applyFx(fx, myId); broadcastFx(fx);
  const report = { smite: true, by: myId, who: me.name, text, errors: intent.errors.map(e => e.msg), J, absorbed, through, broken, lenient: room.lenient };
  addEntry(report, true);
  bubble(myId, text);
  net.send({ t: 'say', id: myId, text, report });
  me.events.hit = time;
  afterHarm(me, false, myId);
}

function buildReport(text, intent, plan, outcome, who) {
  // the doer of the verb: the one named as doing it; else, with a verb that acts on nothing or a passive one, what it
  // is said of ("lapis cadat": the stone falls); else the speaker
  const ve = lex.entries.get(intent.verb), selfDone = !!ve?.intr || intent.voice === 'pas';
  const doerC = intent.agent && !intent.agent.self ? resolve(baseCtx(intent), intent.agent, 'use') : selfDone && intent.patient && !intent.conditional ? (plan.target || resolve(baseCtx(intent), intent.patient, intent.action)) : null;
  const deed = { verbs: [...new Set([intent.verb, intent.frame, ...(intent.words || []).flatMap(w => w.analyses.filter(a => a.pos === 'verb').slice(0, 1).map(a => a.lemma))].filter(Boolean))], act: intent.baseAction || null, keys: thingKeys(plan.target || (intent.patient && !intent.conditional ? resolve(baseCtx(intent), intent.patient, intent.action) : null)) };
  const words = intent.words.map(w => {
    const a = w.analyses[0];
    let tag = a ? (a.pos === 'verb' ? `${lex.cite(a.lemma)} · ${a.mood}${a.morphVoice === 'pas' ? ' pass.' : ''}` : a.pos === 'part' ? `${lex.cite(a.verb)} · ${a.partType} part.` : `${a.lemma}${a.case ? ' · ' + (w.analyses.map(x => x.case).filter((v, i, s) => v && s.indexOf(v) === i).join('/')) : ''}`) : '?';
    return { word: w.word, via: w.via, heard: w.heard, tag };
  });
  const lemma = intent.patient?.lemma;
  const cite = lemma && codex.lemmas[lemma]?.passages[0];
  const ref = lemma && lex.entries.get(lemma)?.ref;
  const sub = lemma && Object.keys(codex.compositions).find(k => k.endsWith('/' + lemma) && (plan.target?.type === 'treepart' ? k.startsWith('arbor') : !k.startsWith('arbor')));
  const compKey = lemma && (comp.things[lemma] ? lemma : sub || (ref === 'door' ? 'ianua' : ref === 'thing:arbor' ? 'arbor' : ['enemy', 'person', 'dummy'].includes(ref) || intent.patient?.self ? 'homo' : plan.target?.type === 'part' ? 'homo' : plan.target?.type === 'treepart' ? 'arbor' : null));
  deed.doer = doerC && doerC.type !== 'none' ? thingKeys(doerC) : ['p:' + myId];
  return {
    by: myId, deed, who, text, words, action: intent.action, target: plan.targetDesc, notes: plan.notes.filter(Boolean),
    steps: plan.steps.map(s => ({ what: s.what, J: s.J, how: s.how })), base: plan.base || 0, ward: plan.ward || 0, wardName: (plan.wardList || []).map(p => p.name).join(' and ') || plan.wardOf?.name || '', range: plan.range || 1, dist: plan.dist || 0, fuzz: plan.fuzz || 1, total: plan.total || 0,
    outcome, visLeft: me.vis, cite: cite ? { lemma, ...cite } : null, comp: compKey && codex.compositions[compKey] ? { key: compKey, ...codex.compositions[compKey] } : null,
  };
}
function addEntry(r, mine) {
  recordDeed(r);
  const el = document.createElement('div');
  if (r.smite) {
    const e2 = (x) => String(x).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    el.className = 'entry death';
    el.innerHTML = `<div class="who">${e2(r.who)} speaks${mine ? '' : ' (you hear it)'}</div><div class="spell">“${e2(r.text)}”</div>`
      + `<div style="color:#bfe4ff"><b>⚡ Lightning!</b> The ancient language does not forgive a careless tongue.</div>`
      + r.errors.map(m => `<div class="note">${e2(m)}</div>`).join('')
      + `<table><tr><td>lightning (${fmtJ(LIGHTNING_J)} × ${r.errors.length} mistake${r.errors.length > 1 ? 's' : ''})</td><td class="j">${fmtJ(r.J)}</td></tr>`
      + `<tr><td class="how">absorbed by ward</td><td class="j how">${fmtJ(r.absorbed)}</td></tr>`
      + `<tr class="total"><td>${r.lenient ? 'struck through (stunned)' : 'struck through'}</td><td class="j">${fmtJ(r.through)}</td></tr></table>`
      + (r.broken.length ? `<div class="note" style="color:#f88">Burned and broken: ${e2(r.broken.join(', '))}. The tunic is alight.</div>` : '');
    const log = $('log'); log.prepend(el); while (log.children.length > 30) log.lastChild.remove();
    return;
  }
  el.className = 'entry' + (r.outcome === 'death' ? ' death' : r.outcome === 'faint' ? ' bad' : '');
  const esc = (s) => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  let h = `<div class="who">${esc(r.who)} speaks${mine ? '' : ' (you hear it)'}</div><div class="spell">“${esc(r.text)}”</div>`;
  h += `<div class="words">${r.words.map(w => `<span class="w ${w.via}" title="${esc(w.via === 'exact' ? '' : 'heard as ' + w.heard)}">${esc(w.word)} <span class="how">${esc(w.tag)}</span></span>`).join('')}</div>`;
  if (r.action) h += `<div><b>${esc(r.action)}</b>${r.target ? ' → ' + esc(r.target) : ''}</div>`;
  if (r.steps.length) {
    h += '<table>' + r.steps.map(s => `<tr><td>${esc(s.what)}<div class="how">${esc(s.how || '')}</div></td><td class="j">${fmtJ(s.J)}</td></tr>`).join('');
    if (r.ward) h += `<tr><td>overcome ${esc(r.wardName)}'s ward</td><td class="j">${fmtJ(r.ward)}</td></tr>`;
    h += `<tr><td class="how">÷ body efficiency ${ETA * 100}%</td><td class="j how">×${(1 / ETA).toFixed(0)}</td></tr>`;
    if (r.dist > 0.05) h += `<tr><td class="how">at a distance of ${r.dist.toFixed(1)} m</td><td class="j how">×${r.range.toFixed(2)}</td></tr>`;
    if (r.fuzz > 1) h += `<tr><td class="how">mispronounced</td><td class="j how">×${r.fuzz.toFixed(2)}</td></tr>`;
    h += `<tr class="total"><td>${r.outcome === 'done' ? 'Energy spent' : 'Energy needed'}</td><td class="j">${fmtJ(r.total)}</td></tr></table>`;
  }
  r.notes.forEach(n => h += `<div class="note">${esc(n)}</div>`);
  if (r.outcome === 'death') h += `<div class="note" style="color:#f88">The spell needed more energy than ${esc(r.who)} had. It took all of it, and their life with it.</div>`;
  if (r.outcome === 'faint') h += `<div class="note" style="color:#f88">The spell drained ${esc(r.who)} dry and failed; they collapse.</div>`;
  if (mine && r.outcome === 'done') h += `<div class="how">Vis left: ${fmtJ(r.visLeft)}</div>`;
  if (r.cite) h += `<div class="pliny"><b>Plin. NH ${esc(r.cite.ref)}</b> on <i>${esc(r.cite.lemma)}</i>: ${esc(r.cite.text)}</div>`;
  if (r.comp) h += `<div class="pliny"><b>Plin. NH ${esc(r.comp.ref)}</b>, the parts of <i>${esc(r.comp.key)}</i> (${esc(r.comp.named.join(', '))}): ${esc(r.comp.text)}</div>`;
  el.innerHTML = h;
  const log = $('log'); log.prepend(el);
  while (log.children.length > 30) log.lastChild.remove();
}
function logNote(html, cls = '') { const el = document.createElement('div'); el.className = 'entry ' + cls; el.innerHTML = `<div class="note">${html}</div>`; $('log').prepend(el); }
function bubble(id, text) { bubbles.push({ id, text, until: time + 4 }); }

// live preview of how the words are heard (not the cost: in the books you only learn that by paying it)
$('incant').addEventListener('input', () => {
  const v = $('incant').value;
  if (!v.trim() || !room.lenient) { $('preview').textContent = ''; return; }   // in a true duel you learn your mistakes from the lightning
  const it = parseCast(lex, v, names());
  if (it.series && !it.errors.length) { $('preview').innerHTML = `<span style="color:#9cf">in order:</span> ` + it.steps.map((st, k) => `${k + 1}. ${esc(st.intent.action || '?')}${st.intent.patient ? ' · ' + esc(st.intent.patient.self ? 'yourself' : st.intent.patient.name || st.intent.patient.lemma) : ''}`).join(' <span style="color:#9cf">→</span> ') + (it.refuse ? ` <span style="color:#f87">${esc(it.refuse)}</span>` : ''); return; }
  if (it.conditional && !it.errors.length) { $('preview').innerHTML = `<span style="color:#9cf">${it.standing ? 'ward (subjunctive): whenever' : 'check once (indicative): if'}</span> ${esc(it.cond.baseAction || it.cond.verb || '?')}${it.condNeg ? ' (not)' : ''} · ${esc(it.cond.patient?.self ? 'you' : it.cond.patient?.lemma || '?')} <span style="color:#9cf">→</span> ${esc(it.then.action || '?')}${it.then.re ? ' (back to where it was)' : ''}${it.then.goal ? ' · to ' + esc(it.then.goal.lemma) : ''}`; return; }
  if (it.errors.length) { $('preview').innerHTML = `<span style="color:#9cf">⚡ ${it.errors.map(e => e.msg.replace(/[<>&]/g, '')).join(' · ')}</span>`; return; }
  $('preview').innerHTML = it.words.map(w => `<span style="color:${w.via === 'exact' ? '#e8c060' : w.via === 'unknown' ? '#f87' : w.via === 'fuzzy' ? '#fc7' : '#9cf'}">${w.via === 'exact' ? w.word : w.via === 'unknown' ? w.word + '?' : w.heard}</span>`).join(' ') + (it.action ? ` → <b>${it.action}</b>${it.patient ? ' · ' + (it.patient.self ? 'yourself' : it.patient.name || it.patient.lemma) + (it.patient.poss ? ' of ' + (it.patient.poss.self ? 'you' : it.patient.poss.lemma) : '') : ''}` : '');
});
/** Latin is written in small letters, and Shift marks a long vowel: Shift+a → ā (and so ē ī ō ū ȳ). A capital is never
 *  typed; Shift on a consonant gives the small letter. The vowels must be marked as Latin says them. */
const MACRON = { a: 'ā', e: 'ē', i: 'ī', o: 'ō', u: 'ū', y: 'ȳ' };
function macronKeys(el) {
  el.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || !/[a-z]/i.test(e.key)) return;
    const k = e.key.toLowerCase();
    if (!e.shiftKey && e.key === k) return;                      // a plain small letter: let it through
    e.preventDefault();
    const ch = e.shiftKey ? (MACRON[k] || k) : k;                // Shift: the long vowel; Caps Lock alone: still small
    const { selectionStart: a, selectionEnd: b, value } = el;
    el.value = value.slice(0, a) + ch + value.slice(b);
    el.selectionStart = el.selectionEnd = a + 1;
    el.dispatchEvent(new Event('input'));
  });
}
macronKeys($('incant'));
$('incant').addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') { cast($('incant').value); $('incant').value = ''; $('preview').textContent = ''; $('incant').blur(); }
  if (e.key === 'Escape') $('incant').blur();
});

// ------------------------------------------------------------------ input
addEventListener('keydown', (e) => {
  if (document.activeElement && ['INPUT'].includes(document.activeElement.tagName)) return;
  if (!me) return;
  if (e.key === 'Enter' || e.key === 't' || e.key === '/') { e.preventDefault(); $('incant').focus(); return; }
  if (e.key === 'F2') { e.preventDefault(); toggleCodex(); return; }
  if (e.key >= '1' && e.key <= '6') { hot = +e.key - 1; buildHotbar(); }
  keys.add(e.key.toLowerCase());
  if ([' ', 'arrowup', 'arrowdown'].includes(e.key.toLowerCase())) e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());
canvas.addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
canvas.addEventListener('mousedown', (e) => { if (e.button === 0) mouse.l = true; if (e.button === 2) { mouse.r = true; place(); } });
addEventListener('mouseup', (e) => { if (e.button === 0) { mouse.l = false; dig = null; } if (e.button === 2) mouse.r = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
function resize() {
  ZOOM = Math.max(2, Math.round(innerHeight / 380));
  // the world is drawn at the screen's own resolution: smooth shapes, not enlarged pixels
  canvas.width = Math.ceil(innerWidth * devicePixelRatio); canvas.height = Math.ceil(innerHeight * devicePixelRatio);
  VW = Math.ceil(innerWidth / ZOOM); VH = Math.ceil(innerHeight / ZOOM);
  ov.width = innerWidth * devicePixelRatio; ov.height = innerHeight * devicePixelRatio;
  g.imageSmoothingEnabled = true;
}
addEventListener('resize', resize); resize();

// ------------------------------------------------------------------ physics
function collides(x, y, w, h) {
  const x0 = Math.floor(x / TILE), x1 = Math.floor((x + w - 1) / TILE), y0 = Math.floor(y / TILE), y1 = Math.floor((y + h - 1) / TILE);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (world.solid(tx, ty)) return true;
  return false;
}
/** Walking by the magic ("ambulet"): which way the legs go this frame, 0 once there or the time is up. */
function legWalk(p, dt) {
  p.walkT -= dt;
  const c = p.x + p.w / 2;
  if (p.walkT <= 0 || (p.walkTo != null && Math.abs(p.walkTo - c) < 6) || (!p.walkCarried && !bodyStatus(p.body).legs)) { p.walkT = 0; return 0; }
  return p.walkDir;
}
/** Where the thing a body clings to holds it now (a tile stays; a man, a door, a tree go where they go). */
function stuckAt(p) {
  const k = p.stuck, mid = (q) => ({ x: q.x + q.w / 2, y: q.y + q.h / 2 }), h = k.kind === 'person' ? (persons.get(k.id) && mid(persons.get(k.id))) : k.kind === 'door' ? (() => { const d = world.doors.find(x => x.id === k.id); return d && (d.attached ? { x: d.x * TILE + 8, y: d.y * TILE + 24 } : { x: d.px + 8, y: d.py + 24 }); })() : { x: (k.x + .5) * TILE, y: (k.y + .5) * TILE };
  if (k.kind === 'tile' && world.get(k.x, k.y) === M.air) return null;       // what it clung to is gone: it is free
  return h ? { x: h.x + (k.off?.x || 0), y: h.y + (k.off?.y || 0) } : null;
}
function moveBody(p, dt, grav = GAME_G) {
  if (p.stuck) {                                   // held fast ("haereat"): it goes where its holder goes, nowhere else
    const at = stuckAt(p);
    if (at) { p.x = at.x - p.w / 2; p.y = at.y - p.h / 2; p.vx = 0; p.vy = 0; p.fallY = p.y; return { landed: false }; }
    p.stuck = null;
  }
  // held where the magic stopped them ("dēsine cadere"): no moving downward until it lets go. Moving up is not
  // falling: a jump still rises and slows as it would, and stops at its top instead of coming down
  if (p.holdT > 0) { p.holdT -= dt; p.vy = Math.min(p.vy + grav * dt, 0); p.fallY = Math.min(p.fallY ?? p.y, p.y); }
  else p.vy = Math.min(p.vy + grav * dt, 900);
  // horizontal with auto step-up of one tile
  let nx = p.x + p.vx * dt;
  if (collides(nx, p.y, p.w, p.h)) {
    if (p.onGround && !collides(nx, p.y - TILE, p.w, p.h) && Math.abs(p.vx) > 1 && !p.noStep) { p.y -= TILE; p.x = nx; }
    else { const s = Math.sign(p.vx); while (!collides(p.x + s, p.y, p.w, p.h) && Math.abs(nx - p.x) >= 1) p.x += s; p.vx = 0; }
  } else p.x = nx;
  let ny = p.y + p.vy * dt;
  const wasGround = p.onGround;
  p.onGround = false;
  if (collides(p.x, ny, p.w, p.h)) {
    const s = Math.sign(p.vy);
    while (!collides(p.x, p.y + s, p.w, p.h) && Math.abs(ny - p.y) >= 1) p.y += s;
    if (s > 0) p.onGround = true;
    p.vy = 0;
  } else p.y = ny;
  p.x = Math.max(0, Math.min(W * TILE - p.w, p.x));
  return { landed: !wasGround && p.onGround };
}

function updateMe(dt) {
  const p = me;
  if (p.body.dead) { p.deadT -= dt; if (p.deadT <= 0) respawn(p); return; }
  p.status = bodyStatus(p.body);
  const st = p.status;
  if (bodyClock(p)) return;
  if (glide(p)) return;
  // energy
  // strength comes from food ripened in the belly (Plin. 11.37.200): with the gullet, stomach or intestines broken it does not come back
  p.vis = Math.min(room.vis, p.vis + VIS_REGEN * (st.breath ? 1 : 0.3) * (st.nourished ? 1 : 0) * dt);
  p.castT = Math.max(0, p.castT - dt); p.stunT = Math.max(0, p.stunT - dt); p.knock = Math.max(0, (p.knock || 0) - dt);
  // movement
  const speed = 150 * (st.legs >= 2 ? 1 : st.legs === 1 ? 0.55 : st.paralysed ? 0 : 0.25) * (p.vis < room.vis * 0.1 ? 0.6 : 1) * (st.swift ? 1.25 : 1);   // Plin. 11.37.205: the spleen hinders running
  let ax = 0;
  if (p.stunT <= 0 && !st.senseless) { if (keys.has('a') || keys.has('arrowleft')) ax -= 1; if (keys.has('d') || keys.has('arrowright')) ax += 1; }
  if (!ax && p.walkT > 0 && ((p.stunT <= 0 && !st.senseless) || p.walkCarried)) ax = legWalk(p, dt);
  if (p.knock > 0 && !p.onGround) { /* flying from a spell: keep momentum */ }
  else p.vx = ax * speed + (p.onGround ? 0 : p.vx * 0) ;
  if (ax && !st.stiff) p.face = ax;                 // Plin. 11.37.177: a broken neck no longer turns to look about
  const inWater = world.submerged(p.x + 6, p.y + 30);
  if (p.stunT <= 0 && !st.senseless && (keys.has('w') || keys.has(' ') || keys.has('arrowup'))) {
    if (p.onGround) { p.vy = -430 * (st.legs >= 2 ? 1 : 0.6); p.onGround = false; }
    else if (inWater) p.vy = Math.max(p.vy - 1600 * dt, -180);
  }
  if (inWater) { p.vy *= 0.92; walk(p.body.root, n => n.burning = 0); }
  const y0 = p.y;
  if (p.onGround) p.fallY = p.y;
  const { landed } = moveBody(p, dt);
  if (!p.onGround && p.vy < 0) p.fallY = Math.min(p.fallY, p.y);
  if (landed) {
    const hM = (p.y - p.fallY) / PXM;
    if (hM > 3 && !inWater) {
      let J = 70 * G * (hM - 3);
      const absorbed = Math.min(p.ward, J); p.ward -= absorbed; J -= absorbed;
      const was = p.body.dead;
      if (J > 0) { impact(p.body, 'crus', J, `fell ${hM.toFixed(1)} m`); if (J > 900) impact(p.body, 'caput', J - 900, `fell ${hM.toFixed(1)} m`); p.events.hit = time; p.events.fall = time; }
      afterHarm(p, was, p.lastHitBy);
    }
    p.fallY = p.y;
  }
  if (p.y > H * TILE) die(p, 'fell into the abyss');
  livingHazards(p, dt);
  // digging by hand: the same joules a spell would cost, from your own vis
  if (mouse.l && p.stunT <= 0 && st.hands > 0) {
    const tx = Math.floor(mouse.wx / TILE), ty = Math.floor(mouse.wy / TILE);
    const near = Math.hypot((tx + .5) * TILE - (p.x + 6), (ty + .5) * TILE - (p.y + 22)) < 5 * TILE;
    const mat = world.get(tx, ty);
    if (near && mat !== M.air && !world.isLiquidId(mat)) {
      if (!dig || dig.x !== tx || dig.y !== ty) dig = { x: tx, y: ty, done: 0 };
      const need = comp.materials[MAT[mat]].break;
      const rate = 900 * (st.arms === 2 ? 1 : 0.5);   // joules of work per second, by hand
      const step = Math.min(rate * dt, need - dig.done);
      if (p.vis > step / ETA) { p.vis -= step / ETA; dig.done += step; }
      if (dig.done >= need - 0.01) {
        // the tile breaks into its own pieces; walk over them to pick them up
        const fx = [{ k: 'shatter', id: uid(), x: tx, y: ty, m: MAT[mat], drops: comp.materials[MAT[mat]].drops || MAT[mat] }];
        applyFx(fx, myId); broadcastFx(fx); dig = null;
      }
    } else dig = null;
  }
}
function livingHazards(p, dt) {
  const st = p.status = bodyStatus(p.body);
  // burning clothes
  walk(p.body.root, n => {
    if (n.burning > 0 && !n.broken) {
      n.burning -= dt;
      let J = 120 * dt;
      const ab = Math.min(p.ward, J); p.ward -= ab; J -= ab;
      if (J > 0) { p.burnAcc = (p.burnAcc || 0) + J; if (p.burnAcc > 100) { impact(p.body, 'pectus', p.burnAcc, 'burned alive'); p.burnAcc = 0; } }
      if (n.burning <= 0) { breakPart(p.body, n, 'burned'); n.burning = 0; }
      if (Math.random() < dt * 20) particles.push({ x: p.x + Math.random() * 12, y: p.y + 14 + Math.random() * 16, vx: (Math.random() - .5) * 20, vy: -60 - Math.random() * 40, life: .5, c: Math.random() < .5 ? '#ffb020' : '#ff5a10' });
    }
  });
  // standing in fire
  const tx = Math.floor((p.x + 6) / TILE);
  for (let ty = Math.floor(p.y / TILE); ty <= Math.floor((p.y + p.h) / TILE); ty++) {
    if (world.in(tx, ty) && world.fire[ty * W + tx] > 0) { const tun = partsNamed(p.body, 'tunica')[0]; if (tun && !tun.burning) tun.burning = 6; }
  }
  if (st.bleeding > 0) {
    // what leaves the body is blood in the world: it arcs from the wound and pools on the ground
    const out = Math.min(p.body.blood, st.bleeding * dt);
    p.body.blood -= out; p.body.bloodLoss = p.body.fluidFull - p.body.blood;
    const w = woundAt(p);
    liquids.leak(p.body.fluid, out / dt / ((comp.materials[p.body.fluid]?.density || 1000) / 1000), dt, w.x, w.y, w.dir, null, p.id);
  }
  { const v = !p.body.dead && bledOut(p.body); if (v) die(p, v, p.lastHitBy); }
  if (p.body.dead && !p.deadT) die(p, p.body.cause || 'slain', p.lastHitBy);
}
/** The body goes without what its broken parts did (body.js officia): judge whether that has killed it yet. */
function bodyClock(p) {
  if (p.body.dead) return false;
  judge(p.body, time, { inLiquid: world.submerged(p.x + p.w / 2, p.y + 6) });     // the head under a liquid: no air to breathe
  const st = p.status = bodyStatus(p.body);
  if ((st.lacking.some(l => l.mora > 0) || st.wanting?.length) && Math.random() < 0.05) bubble(p.id, '…');
  if (p.body.dead) { afterHarm(p, false, p.lastHitBy); return p.body.dead; }
  return false;
}
function glide(p) {
  if (!p.glide) return false;
  if (!guides.some(g => g.body.key === 'p:' + p.id)) { p.glide = null; return false; }     // the guide is gone: it falls free
  p.fallY = p.y; return true;
}
function updateDummy(p, dt) {
  if (p.body.dead) { if (p.wild) return; p.deadT -= dt; if (p.deadT <= 0) respawn(p); return; }    // a creature dies once
  if (bodyClock(p) || glide(p)) return;
  p.castT = 0; p.vx *= p.onGround ? 0.8 : 1; p.stunT = Math.max(0, (p.stunT || 0) - dt);
  if (p.walkT > 0 && p.stunT <= 0) { const a = legWalk(p, dt); if (a) p.vx = a * 150 * (bodyStatus(p.body).legs >= 2 ? 1 : 0.55); }
  else if (p.wild && p.stunT <= 0) beastWill(p, dt);     // a beast's own anima moves it; a man's in a beast's body does not wander
  if (p.onGround) p.fallY = p.y;
  const { landed } = moveBody(p, dt);
  if (!p.onGround && p.vy < 0) p.fallY = Math.min(p.fallY, p.y);
  if (landed) {
    const hM = (p.y - p.fallY) / PXM;
    if (hM > 3) { let J = 70 * G * (hM - 3); const ab = Math.min(p.ward, J); p.ward -= ab; J -= ab; if (J > 0) impact(p.body, 'crus', J, `fell ${hM.toFixed(1)} m`); }
    p.fallY = p.y;
  }
  livingHazards(p, dt);
}

/** What a creature does of itself: it keeps near the one who made it, and leaps what blocks its way. */
function beastWill(p, dt) {
  const st = bodyStatus(p.body); if (!st.legs || st.senseless) return;
  const lead = persons.get(p.maker);
  if (!lead || lead.body.dead) {                     // a stray: it wanders, now this way, now that
    p.wanderT = (p.wanderT || 0) - dt;
    if (p.wanderT <= 0) { p.wanderT = 1.5 + Math.random() * 3; p.wanderDir = Math.random() < 0.4 ? 0 : Math.random() < 0.5 ? -1 : 1; }
    if (p.wanderDir) { p.vx = p.wanderDir * 70; p.face = p.wanderDir; if (p.onGround && collides(p.x + p.wanderDir * 4, p.y, p.w, p.h)) { p.vy = -360; p.onGround = false; } }
    return;
  }
  const dx = (lead.x + lead.w / 2) - (p.x + p.w / 2);
  if (Math.abs(dx) < 2.5 * PXM) return;
  const dir = Math.sign(dx), x0 = p.x;
  p.vx = dir * 160 * (st.legs >= 2 ? 1 : 0.5); p.face = dir;
  if (p.onGround && collides(p.x + dir * 4, p.y - TILE - 2, p.w, p.h) === false && collides(p.x + dir * 4, p.y, p.w, p.h)) { p.vy = -380; p.onGround = false; }
}

function place() {
  if (!me || me.body.dead) return;
  const mat = HOTBAR[hot];
  if (!me.inv[mat]) return;
  const tx = Math.floor(mouse.wx / TILE), ty = Math.floor(mouse.wy / TILE);
  if (Math.hypot((tx + .5) * TILE - (me.x + 6), (ty + .5) * TILE - (me.y + 22)) > 5 * TILE) return;
  if (world.get(tx, ty) !== M.air && !world.isLiquid(tx, ty)) return;
  if (mat === 'lapis') return;   // stones are thrown, not built with
  for (const p of persons.values()) if (!p.body.dead && tx * TILE < p.x + p.w && tx * TILE + TILE > p.x && ty * TILE < p.y + p.h && ty * TILE + TILE > p.y) return;
  me.inv[mat]--; buildHotbar();
  const fx = [{ k: 'tile', x: tx, y: ty, m: mat }]; applyFx(fx, myId); broadcastFx(fx);
}

// projectiles, falling blocks, doors, items
function updateThings(dt) {
  for (let i = projs.length - 1; i >= 0; i--) {
    const pr = projs[i];
    pr.vy += PROJ_G * dt; pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.life -= dt;
    const tx = Math.floor(pr.x / TILE), ty = Math.floor(pr.y / TILE);
    // hits on people are judged by each person's owner
    let hit = null;
    for (const p of persons.values()) {
      if (p.body.dead || p.id === pr.owner && pr.life > 5.6) continue;
      if (pr.x > p.x - 3 && pr.x < p.x + p.w + 3 && pr.y > p.y && pr.y < p.y + p.h) { hit = p; break; }
    }
    if (hit) {
      senses.strike(['j:' + pr.id, 'm:' + (pr.kind === 'lapis' ? 'lapis' : pr.mat)], keysOfPerson(hit), time);
      hit.lastHitBy = pr.owner;
      keepDeed({ by: pr.owner, doer: ['p:' + pr.owner], verbs: ['ferio'], to: ['p:' + hit.id] });
      if (authoritative(hit)) {
        const v2 = (pr.vx ** 2 + pr.vy ** 2) / PXM ** 2;
        let J = 0.5 * pr.mass * v2;
        const ab = Math.min(hit.ward, J); hit.ward -= ab; J -= ab;
        const rel = (pr.y - hit.y) / hit.h;
        const region = rel < 0.25 ? 'caput' : rel < 0.55 ? 'pectus' : rel < 0.68 ? 'venter' : 'crus';
        const was = hit.body.dead;
        const res = J > 0 ? impact(hit.body, region, J, `struck by a hurled ${pr.kind === 'lapis' ? 'stone' : pr.mat}`) : { broken: [] };
        hit.vx += pr.vx * pr.mass / 70; hit.knock = 0.3;
        if (hit === me || hit.isDummy) logNote(`${hit.name} is struck in the ${region} by ${fmtJ(0.5 * pr.mass * v2)}: ward absorbs ${fmtJ(ab)}${res.broken.length ? ', breaks ' + res.broken.join(', ') : ''}.`);
        hit.events.hit = time;
        afterHarm(hit, was, pr.owner);
        net.send({ t: 'projhit', id: pr.id });
      }
      if (hit.body.fluid && hit.body.blood > 0.05) { const l = 0.03; hit.body.blood -= l; hit.body.bloodLoss = hit.body.fluidFull - hit.body.blood; liquids.pour(hit.body.fluid, l, pr.x, pr.y, -pr.vx * 0.15, -60, null, `${hit.id}:hit${time}`); }
      projs.splice(i, 1); continue;
    }
    if (world.solid(tx, ty) || pr.life <= 0 || !world.in(tx, ty)) {
      if (world.in(tx, ty) && world.solid(tx, ty)) senses.strike(['j:' + pr.id, 'm:' + (pr.kind === 'lapis' ? 'lapis' : pr.mat)], senses.tileKeys(world, tx, ty), time);
      if (pr.owner === myId && pr.kind === 'lapis' && world.in(tx, ty)) { const fx = [{ k: 'stone', id: uid(), x: pr.x - pr.vx * dt, y: pr.y - pr.vy * dt, vx: -pr.vx * 0.2, vy: -Math.abs(pr.vy) * 0.2 }]; applyFx(fx, myId); broadcastFx(fx); }
      if (pr.owner === myId && pr.kind === 'block') { const bx = Math.floor((pr.x - pr.vx * dt) / TILE), by = Math.floor((pr.y - pr.vy * dt) / TILE); const fx = [{ k: 'tile', x: bx, y: by, m: pr.mat }]; applyFx(fx, myId); broadcastFx(fx); }
      for (let k = 0; k < 6; k++) particles.push({ x: pr.x, y: pr.y, vx: (Math.random() - .5) * 100, vy: -Math.random() * 100, life: .4, c: '#888', grav: 1 });
      projs.splice(i, 1);
    }
  }
  for (let i = blocks.length - 1; i >= 0; i--) {
    const b = blocks[i];
    b.w = TILE; b.h = TILE; b.noStep = true;
    const prevVy = b.vy;
    moveBody(b, dt);
    b.vx *= b.onGround ? 0.7 : 0.995;
    if (b.onGround && Math.abs(b.vx) < 5) {
      // falling rock hurts whoever is under it
      blocks.splice(i, 1);
      if (net.isHost || !net.online) {
        const tx = Math.round(b.x / TILE), ty = Math.round(b.y / TILE);
        const fx = [{ k: 'tile', x: tx, y: ty, m: b.m }]; applyFx(fx, myId); broadcastFx(fx);
      }
    }
    for (const p of persons.values()) if (authoritative(p) && !p.body.dead && prevVy > 300 && b.x < p.x + p.w && b.x + TILE > p.x && b.y + TILE > p.y && b.y < p.y + 10) {
      const mass = comp.materials[b.m].density * TILE_M ** 3, J = 0.5 * mass * (prevVy / VSCALE / PXM) ** 2;
      let left = J; const ab = Math.min(p.ward, left); p.ward -= ab; left -= ab;
      const was = p.body.dead;
      if (left > 0) impact(p.body, 'caput', left, `crushed by falling ${b.m}`);
      p.events.hit = time;
      afterHarm(p, was, p.lastHitBy);
    }
  }
  for (const d of world.doors) {
    if (d.attached || d.broken || d.guided) continue;
    const body = { x: d.px, y: d.py, w: 14, h: 46, vx: d.vx, vy: d.vy, onGround: false, noStep: true };
    if (Math.abs(d.vx) > 1 || Math.abs(d.vy) > 1 || !collides(d.px, d.py + 1, 14, 46)) {
      moveBody(body, dt);
      d.px = body.x; d.py = body.y; d.vx = body.vx * (body.onGround ? 0.6 : 1); d.vy = body.vy;
      d.rot = body.onGround ? Math.PI / 2 * Math.sign(d.vx || 1) : (d.rot || 0) + d.vx * dt * 0.05;
    }
  }
  runTimeline(); runGuides(dt); runSeries(); liquids.makesBodies = !net.online || net.isHost; liquids.update(dt, world, GAME_G); liquids.flowBodies(world, dt);
  if (liquids.changes.length) { if (net.online && net.isHost) net.send({ t: 'flow', c: liquids.changes }); liquids.changes = []; }
  runHoles(dt);
  wreck.update(dt, (x, y) => world.solid(Math.floor(x / TILE), Math.floor(y / TILE)), time, whereIn);
  // walking over loose pieces picks them up (a whole tile's quarters at once)
  if (!me.body.dead && (me.status?.hands ?? 2) > 0) {
    for (const pc of wreck.list) {
      if (!pc.pickup || pc.carry) continue;
      const c = wreck.center(pc);
      if (Math.abs(c.x - (me.x + 6)) < 14 && Math.abs(c.y - (me.y + 24)) < 26) {
        me.inv[pc.pickup.m] = (me.inv[pc.pickup.m] || 0) + pc.pickup.n; buildHotbar();
        wreck.removeGroup(pc.group); net.send({ t: 'pick', id: pc.group, by: myId }); me.events.take = time;
        break;
      }
    }
  }
  for (let i = lights.length - 1; i >= 0; i--) { const l = lights[i]; if (time > l.until) lights.splice(i, 1); else if (l.attach) { const p = persons.get(l.attach); if (p) { l.x = p.x + 6; l.y = p.y + 10; } } }
  for (let i = particles.length - 1; i >= 0; i--) { const q = particles[i]; q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt; if (q.grav) q.vy += 600 * dt; if (q.life <= 0 || (q.grav && world.solid(Math.floor(q.x / TILE), Math.floor(q.y / TILE)))) particles.splice(i, 1); }
  for (let i = bubbles.length - 1; i >= 0; i--) if (time > bubbles[i].until) bubbles.splice(i, 1);
}

// host-only environment: fire spreads, sand falls, burning doors burn up
function hostSim(dt) {
  hostTick += dt;
  const fx = [];
  // fire burns down on every peer (for looks); spreading and burning out is decided by the host alone
  for (let i = 0; i < world.fire.length; i++) if (world.fire[i] > 0) world.fire[i] -= dt;
  for (const d of world.doors) if (d.fire > 0) { d.fire -= dt; if (Math.random() < dt * 8) particles.push({ x: (d.attached ? d.x * TILE : d.px) + Math.random() * 14, y: (d.attached ? d.y * TILE : d.py) + Math.random() * 48, vx: 0, vy: -50, life: .6, c: '#ff8a20' }); }
  if (net.online && !net.isHost) return;
  if (hostTick < 0.25) return;
  const step = hostTick; hostTick = 0;
  for (let y = H - 2; y >= 0; y--) for (let x = 0; x < W; x++) {
    const i = y * W + x, m = world.t[i];
    if (world.fire[i] > 0) {
      // spread to neighbours that can burn
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, -1], [0, 1]]) {
        const nx = x + dx, ny = y + dy;
        if (!world.in(nx, ny)) continue;
        const nm = world.t[ny * W + nx];
        if (world.fire[ny * W + nx] <= 0 && comp.materials[MAT[nm]]?.ignite && Math.random() < step * (dy === -1 ? 0.5 : 0.22)) { world.fire[ny * W + nx] = 8 + Math.random() * 6; fx.push({ k: 'fire', x: nx, y: ny, t: world.fire[ny * W + nx] }); }
        if (world.isLiquidId(nm)) { world.fire[i] = 0; fx.push({ k: 'unfire', x, y }); }
      }
      for (const d of world.doors) if (d.attached && !d.broken && !d.fire && Math.abs(d.x - x) <= 1 && y >= d.y - 1 && y <= d.y + 3 && Math.random() < step * 0.3) { d.fire = 14; fx.push({ k: 'door', id: d.id, set: { fire: 14 } }); }
      for (const p of persons.values()) { const ptx = Math.floor((p.x + 6) / TILE); if (!p.body.dead && Math.abs(ptx - x) <= 0 && y >= Math.floor(p.y / TILE) && y <= Math.floor((p.y + p.h) / TILE)) { const tun = partsNamed(p.body, 'tunica')[0]; if (tun && !tun.burning) fx.push({ k: 'person', id: p.id, op: 'burn', path: tun.path }); } }
      if (world.fire[i] <= step) { world.fire[i] = 0; world.set(x, y, m === M.herba ? M.terra : M.air); fx.push({ k: 'tile', x, y, m: m === M.herba ? 'terra' : 'air' }); }
    } else if (m === M.harena && y < H - 1 && world.t[i + W] === M.air) {
      world.set(x, y, M.air); world.set(x, y + 1, M.harena);
      fx.push({ k: 'tile', x, y, m: 'air' }, { k: 'tile', x, y: y + 1, m: 'harena' });
    }
  }
  for (const d of world.doors) if (d.fire > 0 && d.fire <= step && !d.broken) { const f = { k: 'door', id: d.id, set: { broken: true, burnt: true, attached: false, fire: 0 } }; applyFx([f], myId); fx.push(f); }
  // person fx produced by the sim go through the normal path
  const personFxs = fx.filter(f => f.k === 'person');
  applyFx(personFxs, myId);
  broadcastFx(fx);
}

// ------------------------------------------------------------------ render
function lightMap(x0, y0, cols, rows) {
  // flood light from open sky through air (soft falloff) and through solid ground (fast falloff)
  const PAD = 12, cw = cols + PAD * 2, ch = rows + PAD * 2, ox = x0 - PAD, oy = y0 - PAD;
  const L = new Float32Array(cw * ch), cost = new Float32Array(cw * ch);
  for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
    const x = ox + i, y = oy + j, k = j * cw + i;
    if (x < 0 || x >= W || y < 0 || y >= H) { cost[k] = 0.2; continue; }
    const m = world.t[y * W + x];
    cost[k] = world.solidMat(m) ? 0.2 : world.isLiquidId(m) ? 0.1 : 0.06;
    if (y < world.sky[x]) L[k] = 1;
  }
  const src = [];
  for (const l of lights) src.push([l.x / TILE, l.y / TILE, 9 * Math.sqrt(l.P / 40)]);
  for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) { const x = ox + i, y = oy + j; if (world.in(x, y) && world.fire[y * W + x] > 0) src.push([x + .5, y + .5, 6]); }
  for (const d of world.doors) if (d.fire > 0) src.push([(d.attached ? d.x : d.px / TILE) + .5, (d.attached ? d.y : d.py / TILE) + 1.5, 7]);
  for (const p of persons.values()) { if (p.body.dead) continue; src.push([(p.x + 6) / TILE, (p.y + 20) / TILE, p.castT > 0 ? 5 : 2.5]); if (p.status?.burning) src.push([(p.x + 6) / TILE, (p.y + 20) / TILE, 5]); }
  for (const [sx, sy, r] of src) {
    const i0 = Math.max(0, Math.floor(sx - r - ox)), i1 = Math.min(cw - 1, Math.ceil(sx + r - ox)), j0 = Math.max(0, Math.floor(sy - r - oy)), j1 = Math.min(ch - 1, Math.ceil(sy + r - oy));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const v = 1 - Math.hypot(ox + i + .5 - sx, oy + j + .5 - sy) / r; if (v > L[j * cw + i]) L[j * cw + i] = v; }
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) { const k = j * cw + i, c = cost[k]; let v = L[k]; if (i > 0) v = Math.max(v, L[k - 1] - c); if (j > 0) v = Math.max(v, L[k - cw] - c); L[k] = v; }
    for (let j = ch - 1; j >= 0; j--) for (let i = cw - 1; i >= 0; i--) { const k = j * cw + i, c = cost[k]; let v = L[k]; if (i < cw - 1) v = Math.max(v, L[k + 1] - c); if (j < ch - 1) v = Math.max(v, L[k + cw] - c); L[k] = v; }
  }
  const out = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) out[j * cols + i] = Math.max(0.03, L[(j + PAD) * cw + i + PAD]);
  return out;
}
const lightCanvas = document.createElement('canvas'), lg = lightCanvas.getContext('2d');
function render() {
  const t = time;
  // camera
  cam.x += ((me.x + 6 - VW / 2) - cam.x) * 0.15; cam.y += ((me.y + 22 - VH / 2) - cam.y) * 0.15;
  cam.x = Math.max(0, Math.min(W * TILE - VW, cam.x)); cam.y = Math.max(0, Math.min(H * TILE - VH, cam.y));
  const cx = Math.round(cam.x), cy = Math.round(cam.y);
  mouse.wx = mouse.x / ZOOM + cx; mouse.wy = mouse.y / ZOOM + cy;
  g.setTransform(ZOOM * devicePixelRatio, 0, 0, ZOOM * devicePixelRatio, 0, 0);
  // sky
  const sky = g.createLinearGradient(0, 0, 0, VH);
  sky.addColorStop(0, '#5f9ad6'); sky.addColorStop(1, '#bcd9f0');
  g.fillStyle = sky; g.fillRect(0, 0, VW, VH);
  // parallax hills
  for (const [k, col, amp, base] of [[0.2, '#a9c6dc', 30, 0.55], [0.4, '#86b88a', 22, 0.7]]) {
    const hill = new Path2D(); hill.moveTo(-4, VH + 4);
    for (let x = -4; x <= VW + 4; x += 3) { const wx = (x + cx * k) / 60; hill.lineTo(x, VH * base - cy * k * 0.3 + Math.sin(wx) * amp + Math.sin(wx * 2.7) * amp * 0.4); }
    hill.lineTo(VW + 4, VH + 4); hill.closePath();
    g.fillStyle = col; g.fill(hill); g.strokeStyle = 'rgba(34,22,31,.35)'; g.lineWidth = 1.2; g.lineJoin = 'round'; g.stroke(hill);
  }
  const x0 = Math.floor(cx / TILE), y0 = Math.floor(cy / TILE), cols = Math.ceil(VW / TILE) + 2, rows = Math.ceil(VH / TILE) + 2;
  g.save(); g.translate(-cx, -cy);
  // background wall underground
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = x0 + i, y = y0 + j;
    if (!world.in(x, y) || y <= world.sky[x] + 1) continue;
    g.fillStyle = '#3a2a20'; g.fillRect(x * TILE - 0.3, y * TILE - 0.3, TILE + 0.6, TILE + 0.6);
  }
  // tiles: the ground as one smooth body
  drawTerrain(g, world, x0, y0, cols, rows, t);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = x0 + i, y = y0 + j;
    if (!world.in(x, y) || !(world.heat[y * W + x] > 0)) continue;
    g.fillStyle = `rgba(255,90,20,${world.heat[y * W + x] * 0.5})`; g.beginPath(); g.roundRect(x * TILE, y * TILE, TILE, TILE, 4); g.fill(); world.heat[y * W + x] = Math.max(0, world.heat[y * W + x] - 0.002);
  }
  // digging crack
  if (dig) { const need = comp.materials[world.matName(dig.x, dig.y)]?.break || 1; g.strokeStyle = '#000a'; g.lineWidth = 1; const k = dig.done / need; g.beginPath(); for (let s = 0; s < k * 6; s++) { g.moveTo(dig.x * TILE + 8, dig.y * TILE + 8); g.lineTo(dig.x * TILE + 8 + Math.cos(s * 2.1) * 8, dig.y * TILE + 8 + Math.sin(s * 2.1) * 8); } g.stroke(); }
  for (const d of world.doors) drawDoor(g, d, t);
  for (const b of blocks) drawLump(g, b.m, b.x, b.y);
  drawLiquids(g);
  wreck.draw(g);
  for (const p of persons.values()) drawPerson(g, p, t);
  drawHoles(g);
  for (const pr of projs) { g.save(); applySquash(g, squash(pr), pr.x, pr.y, pr.y); if (pr.kind === 'lapis') drawStone(g, pr.x, pr.y); else drawLump(g, pr.mat || 'saxum', pr.x - 8, pr.y - 8); g.restore(); }
  // fire
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const x = x0 + i, y = y0 + j; if (world.in(x, y) && world.fire[y * W + x] > 0) drawFire(g, x * TILE, y * TILE, t); }
  for (const d of world.doors) if (d.fire > 0 && !d.broken) for (let k = 0; k < 3; k++) drawFire(g, (d.attached ? d.x * TILE : d.px), (d.attached ? d.y * TILE : d.py) + k * TILE, t + k);
  for (const q of particles) { g.fillStyle = q.c; g.beginPath(); g.arc(q.x + 1, q.y + 1, 1.2, 0, Math.PI * 2); g.fill(); }
  for (let bi = bolts.length - 1; bi >= 0; bi--) {
    const b = bolts[bi]; if (time > b.until) { bolts.splice(bi, 1); continue; }
    const r = rng(Math.floor(b.seed + time * 30)), top = cy - 10;
    for (const [wid, col] of [[5, 'rgba(120,190,255,.45)'], [2, '#f4fbff']]) {
      g.strokeStyle = col; g.lineWidth = wid; g.beginPath(); g.moveTo(b.x + (r() - .5) * 60, top);
      const segs = 14; for (let k = 1; k <= segs; k++) { const yy = top + (b.y - top) * k / segs; g.lineTo(k === segs ? b.x : b.x + (r() - .5) * 26 * (1 - k / segs) + (r() - .5) * 8, yy); }
      g.stroke();
    }
  }
  // wards shimmer when struck or when the caster is casting
  for (const p of persons.values()) if (!p.body.dead && p.ward > 0 && p.castT > 0) { g.strokeStyle = `rgba(150,220,255,${0.3 + 0.2 * Math.sin(t * 10)})`; g.strokeRect(p.x - 4, p.y - 4, p.w + 8, p.h + 8); }
  g.restore();
  // lighting
  const L = lightMap(x0, y0, cols, rows);
  lightCanvas.width = cols; lightCanvas.height = rows;
  const img = lg.createImageData(cols, rows);
  for (let k = 0; k < L.length; k++) { img.data[k * 4 + 3] = Math.round((1 - Math.min(1, L[k])) * 245); }
  lg.putImageData(img, 0, 0);
  g.drawImage(lightCanvas, x0 * TILE - cx - TILE / 2, y0 * TILE - cy - TILE / 2, cols * TILE, rows * TILE);
  // blindness (Plin. 11.37: the eyes); one eye lost narrows the world, both put it out
  const blind = me.status?.blind || 0;
  if (blind && !me.body.dead) { g.fillStyle = blind >= 2 ? 'rgba(0,0,0,.96)' : 'rgba(0,0,0,.45)'; g.fillRect(0, 0, VW, VH); }
  if (flash > 0) { g.fillStyle = `rgba(230,245,255,${flash * 0.7})`; g.fillRect(0, 0, VW, VH); flash = Math.max(0, flash - 0.08); }
  // names, bars and speech: drawn crisp on a full-resolution overlay
  const S = ZOOM * devicePixelRatio, sx = (wx) => (wx - cx) * S, sy = (wy) => (wy - cy) * S;
  og.setTransform(1, 0, 0, 1, 0, 0); og.clearRect(0, 0, ov.width, ov.height);
  og.textAlign = 'center'; og.font = `${Math.round(11 * devicePixelRatio)}px Georgia`;
  for (const p of persons.values()) {
    if (p === me) continue;
    og.fillStyle = '#000'; og.fillText(p.name, sx(p.x + 6) + 1, sy(p.y - 5) + 1); og.fillStyle = p.isDummy ? '#ddd' : '#ffd'; og.fillText(p.name, sx(p.x + 6), sy(p.y - 5));
    if (p.ward > 0 && !p.body.dead) { og.fillStyle = '#3a8ad0'; og.fillRect(sx(p.x - 4), sy(p.y - 3), Math.min(20, 20 * p.ward / 8000) * S, 2 * devicePixelRatio); }
  }
  og.font = `italic ${Math.round(14 * devicePixelRatio)}px Georgia`;
  for (const b of bubbles) {
    const p = persons.get(b.id); if (!p) continue;
    const txt = b.text.length > 60 ? b.text.slice(0, 58) + '…' : b.text, w = og.measureText(txt).width + 14 * devicePixelRatio, hh = 22 * devicePixelRatio;
    const bx = sx(p.x + 6), by = sy(p.y) - 30 * devicePixelRatio;
    og.fillStyle = 'rgba(20,14,8,.88)'; og.fillRect(bx - w / 2, by - hh + 4, w, hh); og.strokeStyle = '#6b5330'; og.strokeRect(bx - w / 2, by - hh + 4, w, hh);
    og.fillStyle = '#e8c060'; og.fillText(txt, bx, by - 2 * devicePixelRatio);
  }
  g.save(); g.translate(-cx, -cy);
  // cursor reticle: where the magic looks
  g.strokeStyle = '#e8c060aa'; g.strokeRect(Math.floor(mouse.wx / TILE) * TILE + .5, Math.floor(mouse.wy / TILE) * TILE + .5, TILE - 1, TILE - 1);
  g.restore();
}

// ------------------------------------------------------------------ HUD
function buildHotbar() {
  const hb = $('hotbar'); hb.innerHTML = '';
  HOTBAR.forEach((m, i) => {
    const d = document.createElement('div'); d.className = i === hot ? 'sel' : '';
    const c = document.createElement('canvas'); c.width = 16; c.height = 16;
    if (m === 'lapis') { const cg = c.getContext('2d'); drawStone(cg, 8, 8); } else c.getContext('2d').drawImage(atlas.atlas, 0, M[m] * TILE, TILE, TILE, 0, 0, 16, 16);
    d.appendChild(c); d.append(String(me?.inv[m] || 0)); d.title = m;
    d.onclick = () => { hot = i; buildHotbar(); };
    hb.appendChild(d);
  });
}
/** The standing wards (subjunctive conditions) you hold, top right. */
let wardsKey = '';
function wardsPanel() {
  const el = $('wards');
  const list = me.body.dead ? [] : me.wards;
  const key = list.map(w => w.id + ':' + w.fired).join('|');
  if (key !== wardsKey) {
    wardsKey = key;
    el.hidden = !list.length;
    el.innerHTML = `<h4>Standing wards · ${list.length}/${MAX_WARDS}</h4>` + list.map(w => `<div class="w${time - w.firedAt < 1.2 ? ' fired' : ''}"><i>${esc(w.text)}</i><div class="how">whenever ${esc(describeCond(w.cond, w.bound))} → ${esc(w.then.action || '?')}${w.then.re ? ' (back where it was)' : ''}${w.fired ? ` · fired ${w.fired}×` : ''}</div></div>`).join('');
  }
  $('log').style.top = (el.hidden ? 10 : el.offsetHeight + 18) + 'px';
}
let hudT = 0;
function hud(dt) {
  hudT += dt; if (hudT < 0.1) return; hudT = 0;
  wardsPanel();
  $('vis-bar').style.width = (100 * me.vis / room.vis) + '%'; $('vis-txt').textContent = fmtJ(me.vis);
  $('ward-bar').style.width = Math.min(100, 100 * me.wards.length / MAX_WARDS) + '%'; $('ward-txt').textContent = `${me.wards.length}`; $('ward-bar').parentElement.parentElement.title = me.wards.map(w => w.text).join('\n') || 'No wards. Write one: si cor meum moveatur, reiungatur ad venam';
  $('blood-bar').style.width = (100 * me.body.blood / (me.body.fluidFull || 5)) + '%'; $('blood-txt').textContent = me.body.blood.toFixed(2) + ' kg';
  const broken = []; walk(me.body.root, n => { if (n.broken && n.n !== 'homo') broken.push(n.path.split('/').slice(1).join(' › ').replace(/\d/g, '')); });
  const st = me.status || {};
  $('bodystat').textContent = (st.burning ? '🔥 Your tunic is burning! (say "ignis exstinguatur" or jump in water) · ' : '') + (broken.length ? 'Broken: ' + broken.join(', ') : '') + (me.stunT > 0 ? ' · stunned' : '');
  // what the body goes without, and what magic is doing in a broken part's place (body.js officia)
  const sup = Object.entries(me.body.supply).filter(([, t]) => t > time).map(([k, t]) => `✦ magic does ${k.split(':')[0]} (${(t - time).toFixed(0)} s)`);
  const lack = (st.lacking || []).map(l => `⚠ no ${l.of}: ${l.en}${l.left != null ? ` — ${l.left.toFixed(0)} s` : ''}`);
  for (const w of st.wanting || []) lack.push(`⚠ no ${w.key} reaching the body (${w.why})${w.left != null ? ` — ${w.left.toFixed(0)} s` : ''}`);
  $('officia').innerHTML = [...lack, ...sup].map(x => `<div>${esc(x)}</div>`).join('');
  $('game')?.style && ($('game').style.filter = st.colourless ? 'grayscale(1)' : '');
  $('players').innerHTML = [...persons.values()].filter(p => !p.isDummy).map(p => `<div style="color:${p.color}">${p.name}${p === me ? ' (you)' : ''}: ${p.kills || 0} kills / ${p.deaths || 0} deaths</div>`).join('');
}

// ------------------------------------------------------------------ codex
function toggleCodex() { const c = $('codex'); c.hidden = !c.hidden; if (!c.hidden) { $('codex-q').focus(); codexHome(); } }
$('codex-close').onclick = toggleCodex;
$('codex-q').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') toggleCodex(); if (e.key === 'Enter') codexSearch($('codex-q').value); });
const esc = (s) => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
function codexHome() {
  const groups = { Nouns: lexSrc.nouns, 'Adjectives (states)': lexSrc.adjectives, Verbs: lexSrc.verbs.filter(v => v.c !== 'sum' && v.c !== 'fio') };
  let h = `<p class="small">The words of power are the lemmas below, and each one is attested in Pliny's text (${codex.source}). Pliny's text supplies the definitions and the composition of things; grammar is generated, so every form of a word works. Click a word, or search any word to find it in all 37 books.</p>`;
  for (const [k, list] of Object.entries(groups)) h += `<h3>${k}</h3>` + list.filter(e => attested.has(e.l)).map(e => `<span class="lemma" data-l="${e.l}" title="${esc(lex.brief(e.l))}">${esc(lex.headword(e.l))}</span>`).join('');
  if (codex.dropped.length) h += `<p class="small">Cut from the magic because Pliny never uses them: ${codex.dropped.join(', ')}.</p>`;
  if (lex.names?.size) h += `<h3>Names in this game</h3><p class="small">Each player's name is a word of this game only: ${[...lex.names.values()].map(n => `<b>${esc(n.name)}</b>: ${esc(n.d[0])}`).join(' · ')} (numerus ${[...lex.names.values()][0].level}).</p>`;
  h += `<h3>Basic words</h3><p class="small">Every definition comes down, without a circle, to these: the magic does the verbs itself, and finds the nouns in the world.</p>` + Object.entries(DEFS.basic).map(([w, b]) => `<span class="lemma" data-l="${lex.lemmaOf(w, b.kind) || w}" title="${esc(b.why)}">${esc(lex.headword(lex.lemmaOf(w, b.kind) || w))}</span>`).join('');
  h += '<h3>How things are built</h3>';
  for (const [k, th] of Object.entries(comp.things)) {
    const c = codex.compositions[k];
    h += `<div><b>${k}</b><div class="tree">${tree({ n: k, parts: th.parts }, '')}</div>${c ? `<blockquote><span class="ref">Plin. NH ${c.ref}</span>, naming ${c.named.join(', ')}: ${esc(c.text)}</blockquote>` : ''}</div>`;
  }
  $('codex-body').innerHTML = h;
  $('codex-body').querySelectorAll('.lemma').forEach(el => el.onclick = () => { $('codex-q').value = el.textContent; codexSearch(el.dataset.l); });
}
const bareL = (l) => norm(String(l));
function tree(node, pad) {
  let s = `${node.n}${node.count ? ' ×' + node.count : ''}${node.mass ? ` — ${node.mass} kg` : ''}${node.break ? `, breaks at ${node.break} J` : ''}${node.bond ? `, held by ${node.bond} J` : ''}${DEFS.does[bareL(node.n)]?.length ? ` [does: ${DEFS.does[bareL(node.n)].join(', ')}]` : ''}${DEFS.nomend?.[bareL(node.n)] ? ' [does not knit]' : ''}\n`;
  (node.parts || []).forEach((p, i, a) => { s += pad + (i === a.length - 1 ? '└─ ' : '├─ ') + tree(p, pad + (i === a.length - 1 ? '   ' : '│  ')); });
  return s;
}
let plinyText = null;
async function loadPliny() {
  if (plinyText) return plinyText;
  const man = await fetch('data/pliny/manifest.json').then(r => r.json());
  const texts = await Promise.all(man.map(m => fetch('data/pliny/' + m.file).then(r => r.text())));
  plinyText = texts.join('\n').split('\n').filter(Boolean).map(l => { const [ref, text] = l.split('\t'); return { ref, text, n: norm(text) }; });
  return plinyText;
}
/** A word's definition in the codex: the magic's own (data/definitiones.json), the one it acts on. Each is said in
 *  words lower than itself, down to the basic words the magic does in the world; every word in it can be clicked. */
function defHtml(l) {
  const o = lex.official(l), e = lex.entries.get(l);
  // each word of a definition, with its number: every one is lower than the word it defines
  const numOf = (w) => { const a = lex.analyze(w).analyses.find(x => x.lemma); if (!a) return 0; const d = lex.official(a.verb || a.lemma); return d ? d.level ?? 0 : 0; };
  const words = (t) => esc(t).replace(/[A-Za-zĀ-ž]+/g, (w) => `<span class="lemma" title="numerus ${numOf(w)}">${w}</span>`);
  const cj = DEFS.coniunctiones?.[l === 'que' ? 'que' : l];
  if (cj) return `<div class="def"><div><b>coniūnctiō</b>: ${esc(cj.d)}</div><div class="small">${esc(cj.note)}. Joined commands are done in the order spoken, each until it is true, then the next.</div></div>`;
  if (o?.basic) return `<div class="def"><div><b>verbum prīmitīvum</b>, numerus 0: the magic does this itself, in the world (${esc(o.why)}).</div></div>`;
  if (o) {
    let h = o.d.length > 1 ? `<ol>${o.d.map(x => `<li>${words(x)}</li>`).join('')}</ol><div class="small">Said in ${o.d.length} ways: the magic does the one that can happen most easily.</div>` : o.d.length ? `<div>${words(o.d[0])}</div>` : '';
    if (o.note) h += `<div class="small">${esc(o.note)}</div>`;
    if (o.plin) h += `<div class="small">Plin. NH ${esc(o.plin)}</div>`;
    return `<div class="def">${h}<div class="small">dēfīnītiō magica, numerus ${o.level}: every word in it has a lower number (hover a word to see it)</div></div>`;
  }
  if (e && ['verb', 'noun', 'adj'].includes(e.kind) && !e.mod) return `<div class="def"><div class="small">Nondum definitum: the magic has no definition of this word yet, and a spell that uses it fizzles.${e.gloss ? ` (Whitaker: “${esc(e.gloss)}”)` : ''}</div></div>`;
  return '';
}
async function codexSearch(q) {
  q = q.trim(); if (!q) return codexHome();
  const a = lex.analyze(q);
  let h = '';
  if (a.analyses.length) {
    const lemmas = [...new Set(a.analyses.map(x => x.verb || x.lemma))];
    for (const l of lemmas) {
      const e = lex.entries.get(l), c = codex.lemmas[l];
      h += `<h3>${esc(lex.headword(l))}${e?.kind === 'verb' && lex.cite(l) !== l ? ` <span class="small">(${esc(l)})</span>` : ''} ${e ? `<span class="small">${e.act ? ` · magic: <b>${e.act}</b>` : e.state ? ` · state: <b>${e.state}</b>` : ''}${e.from ? ` <i>(${esc(e.from)})</i>` : ''}</span>` : ''}</h3>`;
      h += defHtml(l);
      h += `<div class="small">“${esc(q)}” = ${a.analyses.filter(x => (x.verb || x.lemma) === l).map(x => [x.pos, x.case, x.num, x.gen, x.mood, x.morphVoice, x.person && 'p' + x.person, x.partType].filter(Boolean).join(' ')).join(' | ')}${a.via !== 'exact' ? ` (heard as ${a.heard})` : ''}</div>`;
      if (c) { h += `<div class="small">${c.count} occurrences in Pliny; most in book${Object.keys(c.books).length > 1 ? 's' : ''} ${Object.entries(c.books).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([b, n]) => `${b} (${n})`).join(', ')}</div>`; c.passages.forEach(p => h += `<blockquote><span class="ref">Plin. NH ${p.ref}</span> ${esc(p.text)}</blockquote>`); }
      if (e) h += `<div class="small">Forms: ${[...new Set(lex.formsOf(l).flatMap(f => (lex.readings(f) || []).filter(a => (a.verb || a.lemma) === l).map(a => shown(a.q) || f)))].slice(0, 80).join(', ')}</div>`;
    }
  } else h += `<p>“${esc(q)}” is not a word of power.</p>`;
  h += `<h3>In Pliny's full text</h3><div id="ft">searching…</div>`;
  $('codex-body').innerHTML = h;
  $('codex-body').querySelectorAll('.def .lemma').forEach(el => el.onclick = () => { $('codex-q').value = el.textContent; codexSearch(el.textContent); });
  const txt = await loadPliny();
  const nq = norm(q).replace(/[^a-z ]/g, '');
  const re = new RegExp(`\\b${nq}\\b`);
  const hits = txt.filter(p => re.test(p.n));
  $('ft').innerHTML = `<div class="small">${hits.length} passage(s).</div>` + hits.slice(0, 12).map(p => { const i = p.n.search(re); return `<blockquote><span class="ref">NH ${p.ref}</span> ${esc((i > 140 ? '… ' : '') + p.text.slice(Math.max(0, i - 140), i + 260))}…</blockquote>`; }).join('');
}

// ------------------------------------------------------------------ loop
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.033, (now - last) / 1000); last = now; time += dt;
  updateMe(dt);
  for (const p of persons.values()) {
    if (p === me) continue;
    if (p.isDummy && !p.remote) updateDummy(p, dt);
    else if (p.remote) { if (p.tx !== undefined) { p.x += (p.tx - p.x) * 0.3; p.y += (p.ty - p.y) * 0.3; } p.status = bodyStatus(p.body); }
  }
  updateThings(dt);
  for (const p of persons.values()) trackBody(p);
  senses.update({ world, persons: [...persons.values()], debris: wreck, time });
  wardTick(dt);
  hostSim(dt);
  sendTick += dt;
  if (net.online && sendTick > 0.066) {
    sendTick = 0;
    net.send({ t: 'state', p: snap(me) });
    if (net.isHost) { const d = persons.get('dummy'); if (d) net.send({ t: 'state', p: snap(d) }); }
    for (const b of persons.values()) if (b.wild && !b.remote) net.send({ t: 'state', p: snap(b) });     // the creatures one's own magic made
  }
  render(); hud(dt);
  requestAnimationFrame(loop);
}

// debugging handle (console): __vv.cast('fiat lux'), __vv.me, __vv.world
window.__vv = { liquids, get wreck() { return wreck; }, get me() { return me; }, get world() { return world; }, persons, cast, mouse, cam, bolts, get time() { return time; }, get zoom() { return ZOOM; }, lex, senses, baseCtx: (i) => baseCtx(i), deeds };
