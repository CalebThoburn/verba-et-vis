// Procedural pixel art: every tile and figure is drawn from code at 16 px per tile.
import { MAT, TILE, rng } from './world.js';

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const rgb = ([r, g, b], k = 1) => `rgb(${Math.max(0, Math.min(255, r * k)) | 0},${Math.max(0, Math.min(255, g * k)) | 0},${Math.max(0, Math.min(255, b * k)) | 0})`;

export function makeTileAtlas(materials) {
  const VARIANTS = 4;
  const atlas = document.createElement('canvas');
  atlas.width = TILE * VARIANTS; atlas.height = TILE * MAT.length;
  const g = atlas.getContext('2d');
  MAT.forEach((name, mi) => {
    if (name === 'air') return;
    const base = hex(materials[name]?.color || '#ff00ff');
    for (let v = 0; v < VARIANTS; v++) {
      const r = rng(mi * 97 + v * 13 + 1);
      const ox = v * TILE, oy = mi * TILE;
      for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
        let k = 0.9 + r() * 0.2;
        if (name === 'saxum' || name === 'ferrum' || name === 'argentum' || name === 'aurum' || name === 'gemma') {
          // cracked stone with blocky facets
          if ((x + v * 5) % 8 === 0 && y % 5 < 3) k *= 0.75;
          if ((y + v * 3) % 7 === 0) k *= 0.8;
        }
        if (name === 'lignum') { k = 0.95 + 0.08 * Math.sin(y * 1.7 + v) ; if (y % 4 === 3) k = 0.7; if ((x + (y >> 2) * 7) % 16 === 0) k = 0.7; }
        if (name === 'arbor') { k = (x % 5 === 0 ? 0.75 : 1) * (0.92 + r() * 0.1); if (x < 2 || x > 13) k = 0; }
        if (name === 'frons') { if (r() < 0.18) k = 0; else k = 0.75 + r() * 0.45; }
        if (name === 'aqua') { k = 0.85 + 0.1 * Math.sin((x + y * 2 + v * 4) / 3); }
        if (name === 'harena') k = 0.92 + r() * 0.14;
        if (name === 'radix') { // roots threading through soil
          const onRoot = Math.abs(((x + y * (v % 2 ? 1 : -1) + v * 3) % 8) - 4) < 1.5 || Math.abs(y - 8 - Math.sin(x / 3 + v) * 3) < 1.2;
          if (!onRoot) { g.fillStyle = rgb(hex(materials.terra.color), 0.9 + r() * 0.2); g.fillRect(ox + x, oy + y, 1, 1); continue; }
          k = 0.85 + r() * 0.25;
        }
        if (name === 'ramus') { const yy = 8 + Math.round(Math.sin(x / 4 + v) * 2); if (Math.abs(y - yy) > 2) k = 0; else k = y === yy - 2 ? 1.15 : 0.95; }
        if (name === 'terra' && r() < 0.06) k = 0.7;
        if (k === 0) continue;
        let c = base;
        if (name === 'herba' && y > 3 + (Math.sin(x * 2.3 + v) > 0.3 ? 1 : 0)) c = hex(materials.terra.color);
        g.fillStyle = rgb(c, k);
        g.globalAlpha = name === 'aqua' ? 0.78 : 1;
        g.fillRect(ox + x, oy + y, 1, 1);
      }
      g.globalAlpha = 1;
      // ore flecks
      const fleck = { ferrum: '#c47a52', argentum: '#eef2ff', aurum: '#ffe066', gemma: '#7affea' }[name];
      if (fleck) {
        for (let i = 0; i < 9; i++) { g.fillStyle = fleck; const fx = 2 + Math.floor(r() * 12), fy = 2 + Math.floor(r() * 12); g.fillRect(ox + fx, oy + fy, 2, 2); g.fillStyle = 'rgba(255,255,255,.6)'; g.fillRect(ox + fx, oy + fy, 1, 1); }
        // under-colour: stone body
        g.globalCompositeOperation = 'destination-over'; g.fillStyle = materials.saxum.color; g.fillRect(ox, oy, TILE, TILE); g.globalCompositeOperation = 'source-over';
      }
    }
  });
  return { atlas, VARIANTS };
}

// ---------------- figures ----------------
// A person is drawn as jointed segments, one per body region in compositions.src.json.
// The living pose and the fallen body use the same parts: nothing is ever swapped for a "dead" sprite.
const SKIN = ['#e8b58a', '#c68a5e', '#8d5a3b', '#f1c9a5'];
export const SEG = { caput: 12, torso: 17, arm: 11, leg: 14 };
// region path (in the body tree) drawn by each segment
export const SEG_REGION = { caput: 'homo/caput', torso: 'homo/pectus', arm1: 'homo/bracchium', arm2: 'homo/bracchium2', leg1: 'homo/crus', leg2: 'homo/crus2' };
export const SEG_KIND = { caput: 'caput', torso: 'torso', arm1: 'arm', arm2: 'arm', leg1: 'leg', leg2: 'leg' };
// which point pair each segment spans, in the 7-point rig
export const RIG_POINTS = ['top', 'neck', 'pelvis', 'hand1', 'hand2', 'foot1', 'foot2'];
export const RIG_SEGS = { caput: ['top', 'neck'], torso: ['neck', 'pelvis'], arm1: ['neck', 'hand1'], arm2: ['neck', 'hand2'], leg1: ['pelvis', 'foot1'], leg2: ['pelvis', 'foot2'] };

/** World-space joint positions of a living person this frame. */
export function poseOf(p, t) {
  if (p.isAnimal) return beastPose(p, t);
  const f = p.face || 1, X = (x) => p.x + (f > 0 ? x : p.w - x), Y = (y) => p.y + y;
  const walking = Math.abs(p.vx) > 10 && p.onGround, sw = walking ? Math.sin(t * 14) : 0;
  const air = !p.onGround;
  const at = (ox, oy, len, ang) => ({ x: X(ox + Math.sin(ang) * len), y: Y(oy + Math.cos(ang) * len) });
  const lA = air ? 0.35 : 0.4 * sw, lB = air ? -0.2 : -0.4 * sw;
  const casting = p.castT > 0;
  return {
    top: { x: X(6), y: Y(1) }, neck: { x: X(6), y: Y(13) }, pelvis: { x: X(6), y: Y(30) },
    hand1: casting ? at(6, 14, SEG.arm, 2.5) : at(6, 14, SEG.arm, 0.1 - 0.35 * sw),   // front arm
    hand2: at(6, 14, SEG.arm, -0.1 + 0.35 * sw),
    foot1: at(6, 30, SEG.leg, lA), foot2: at(6, 30, SEG.leg, lB),
  };
}

/** A four-footed creature: the same seven points, laid along: the head before, the neck at the shoulders, the
 *  "pelvis" at the haunches; the "hands" are the forefeet. Sized by the creature (p.scale: 1 for a dog). */
function beastPose(p, t) {
  const k = p.scale || 1, f = p.face || 1, X = (x) => p.x + (f > 0 ? x * k : p.w - x * k), Y = (y) => p.y + y * k;
  const walking = Math.abs(p.vx) > 10 && p.onGround, sw = walking ? Math.sin(t * 16) : 0, air = !p.onGround;
  const at = (ox, oy, len, ang) => ({ x: X(ox + Math.sin(ang) * len), y: Y(oy + Math.cos(ang) * len) });
  const leg = 11, a = air ? 0.6 : 0.45 * sw, b = air ? -0.6 : -0.45 * sw;
  return {
    top: { x: X(24), y: Y(0) }, neck: { x: X(17), y: Y(8) }, pelvis: { x: X(3), y: Y(8) },
    hand1: at(17, 8, leg, a), hand2: at(17, 8, leg, b), foot1: at(3, 8, leg, b), foot2: at(3, 8, leg, a),
  };
}

/** What a body looks like, read from its parts. */
export function lookOf(p) {
  const b = p.body, R = (path) => b?.root.children.find(c => c.path === path);
  const any = (path, f) => { const r = R(path); let hit = false; if (r) (function w(x) { if (f(x)) hit = true; x.children.forEach(w); })(r); return hit; };
  const tun = R('homo/tunica');
  const det = Object.fromEntries(Object.entries(SEG_REGION).map(([k, path]) => [k, !!R(path)?.detached]));
  det.caput = det.caput || !!R('homo/collum')?.detached;
  return {
    skin: p.isAnimal ? (p.coat || '#8a6238') : SKIN[p.skin || 0], hair: p.isAnimal ? shade(p.coat || '#8a6238', 0.6) : p.hair || '#2a1a10', color: p.color || '#a33',
    tunic: !!tun && !tun.broken, burning: !!tun && tun.burning > 0,
    bald: any('homo/caput', x => x.n === 'capillus' && x.broken), hairBurning: any('homo/caput', x => x.n === 'capillus' && x.burning > 0),
    eyes: any('homo/caput', x => x.n === 'oculus' && x.broken) ? 'hurt' : 'ok',
    wound: { caput: any('homo/caput', x => x.broken && !x.side && x.n !== 'capillus') || any('homo/collum', x => x.broken), pectus: any('homo/pectus', x => x.broken && (x.n === 'cutis' || x.n === 'caro')), venter: any('homo/venter', x => x.broken) },
    bone: { arm1: any('homo/bracchium', x => x.does?.includes('moueo:membrum') && x.broken), arm2: any('homo/bracchium2', x => x.does?.includes('moueo:membrum') && x.broken), leg1: any('homo/crus', x => x.does?.includes('moueo:membrum') && x.broken), leg2: any('homo/crus2', x => x.does?.includes('moueo:membrum') && x.broken) },
    beast: !!p.isAnimal, detached: det, dead: !!b?.dead, laughing: !!b?.laughing, face: p.face || 1, casting: p.castT > 0,
  };
}

/** Draw one segment from a to b; the part is drawn in a frame where +y runs along the segment. */
export function drawSeg(g, a, b, kind, look, key, extra = {}) {
  const ang = Math.atan2(b.y - a.y, b.x - a.x) - Math.PI / 2;
  g.save(); g.translate(a.x, a.y); g.rotate(ang);
  if ((look?.face || 1) < 0) g.scale(-1, 1);
  const px = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  const L = look || {};
  switch (kind) {
    case 'caput':
      px(-4.5, 2, 9, 10, L.skin);
      if (!L.bald) { px(-4.5, 0, 9, 4, L.hair); px(-5.5, 1, 2, 7, L.hair); } else px(-4.5, 1, 9, 2, L.skin);
      if (L.eyes === 'hurt') px(1.5, 5, 2, 2, '#9b1b1b');
      else if (L.dead) px(1.5, 6, 2, 1, '#1a1a1a'); else px(1.5, 5, 2, 2, '#1a1a1a');
      if (L.laughing) px(0.5, 9, 4, 1, '#3a1010');
      if (L.wound?.caput) px(-2.5, 3, 3, 2, '#9b1b1b');
      break;
    case 'torso':
      if (L.tunic) { px(-5.5, 0, 11, 18, L.color); px(-5.5, 16, 11, 2, shade(L.color, 0.7)); px(-5.5, 8, 11, 2, '#6b4a1a'); }
      else if (L.beast) { px(-4, 0, 8, 17, L.skin); px(-4, 0, 3, 17, L.hair); }     // a coat, darker along the back
      else { px(-4.5, 0, 9, 17, L.skin); px(-4.5, 11, 9, 6, '#ddd'); }
      if (L.wound?.pectus) px(-2, 3, 4, 3, '#8a1010');
      if (L.wound?.venter) px(-1, 11, 3, 2, '#8a1010');
      break;
    case 'arm':
      px(-1.5, 0, 3, 11, L.skin);
      if (L.tunic) px(-1.5, 0, 3, 3, L.color);
      if (L.bone?.[key]) px(-1.5, 5, 3, 2, '#a0522d');
      if (L.casting && key === 'arm1') px(-1.5, 9, 3, 3, '#ffe9a8');
      break;
    case 'leg':
      px(-1.5, 0, 3, 11, L.bone?.[key] ? '#b0623d' : L.skin);
      px(-2, 11, 4, 3, '#5a3a1a'); px(2, 12, 1, 2, '#4a2a10');
      break;
    case 'doorSlice': { // one third of the door's planks
      g.translate(-8, -16 * extra.k); g.beginPath(); g.rect(2, 16 * extra.k, 12, 16); g.clip();
      drawDoorBody(g, { hinges: 0, locked: false });
      break;
    }
    case 'hinge': px(-2.5, 0, 5, 4, '#3a3a40'); px(-2.5, 0, 5, 1, '#55555c'); break;
    case 'bolt': px(-1.5, 0, 3, 8, '#777'); px(-1.5, 0, 1, 8, '#999'); break;
    case 'organ': px(-2, 0, 4, 3, '#7a1414'); px(-2, 0, 2, 1, '#a83030'); break;
    case 'made': { const w = extra.w || 4, len = Math.hypot(b.x - a.x, b.y - a.y); px(-w / 2, 0, w, len, extra.color || '#8a7a6a'); px(-w / 2, 0, Math.max(1, w / 3), len, shade(extra.color || '#8a7a6a', 1.25)); px(-w / 2, len - 1, w, 1, shade(extra.color || '#8a7a6a', 0.6)); break; }
    case 'stone': px(-3, 0, 6, 6, '#5c5c62'); px(-3, 0, 3, 2, '#8a8a92'); break;
    case 'tileFrag': g.drawImage(extra.atlas.atlas || extra.atlas, extra.v * TILE + extra.qx * 8, extra.m * TILE + extra.qy * 8, 8, 8, -4, 0, 8, 8); break;
  }
  g.restore();
}

export function drawPerson(g, p, t) {
  if (p.body?.dead) return;              // the fallen body is a separate heap of the same parts
  // one made greater ("augē mē") is drawn as at its own size, scaled about its feet
  const k = p.scale || 1, base = k === 1 ? p : { ...p, w: p.w / k, h: p.h / k, scale: 1 };
  const P = poseOf(base, t), L = lookOf(p);
  if (k !== 1) { g.save(); g.translate(p.x, p.y + p.h); g.scale(k, k); g.translate(-p.x, -(p.y + base.h)); }
  const order = ['arm2', 'leg2', 'leg1', 'torso', 'caput', 'arm1'];
  for (const key of order) {
    if (L.detached[key]) continue;
    const [a, b] = RIG_SEGS[key];
    drawSeg(g, P[a], P[b], SEG_KIND[key], L, key);
  }
  if (k !== 1) g.restore();
}
export function shade(h, k) { return rgb(hex(h), k); }

/** The door, drawn from its parts: planks (lignum), iron hinges (cardines), the bolt (claustrum). */
export function drawDoorBody(g, d) {
  const plank = '#8a5a2b', dark = '#5e3a18', iron = '#3a3a40';
  g.fillStyle = plank; g.fillRect(2, 0, 12, 48);
  g.fillStyle = dark; g.fillRect(7, 0, 1, 48); g.fillRect(2, 10, 12, 2); g.fillRect(2, 36, 12, 2);
  g.fillStyle = iron;
  for (let i = 0; i < (d.hinges || 0); i++) g.fillRect(11, 4 + i * 34, 5, 4);
  g.fillRect(2, 24, 4, 2);
  if (d.locked) { g.fillStyle = '#777'; g.fillRect(-3, 21, 8, 3); }
}
export function drawDoor(g, d, t) {
  if (d.broken) return;                  // its planks, hinges and bolt now lie about as wreckage
  if (d.attached) {
    const x = d.x * TILE, y = d.y * TILE;
    if (d.open) { g.fillStyle = '#5e3a18'; g.fillRect(x + 12, y, 4, TILE * 3); g.fillStyle = '#8a5a2b'; g.fillRect(x + 13, y, 2, TILE * 3); return; }
    g.save(); g.translate(x, y); drawDoorBody(g, d); g.restore();
  } else {
    g.save(); g.translate(d.px + 8, d.py + 24); g.rotate(d.rot || 0); g.translate(-8, -24); drawDoorBody(g, d); g.restore();
  }
}

export function drawFire(g, x, y, t, s = 1) {
  for (let i = 0; i < 5; i++) {
    const ph = t * 9 + i * 1.7 + x * 0.13;
    const h = (6 + Math.sin(ph) * 4 + i % 3 * 2) * s;
    const fx = x + 2 + i * 3 + Math.sin(ph * 1.3) * 1.5;
    g.fillStyle = i % 2 ? '#ffb020' : '#ff5a10';
    g.fillRect(fx, y + TILE - h, 3, h);
    g.fillStyle = '#fff3a0'; g.fillRect(fx + 1, y + TILE - h * 0.5, 1, h * 0.4);
  }
}
export function drawStone(g, x, y) {
  g.fillStyle = '#5c5c62'; g.fillRect(x - 3, y - 3, 6, 6);
  g.fillStyle = '#8a8a92'; g.fillRect(x - 3, y - 3, 3, 2);
}
