// The look of the world: smooth vector shapes drawn from code. Thick dark ink round every body, flat colours with a
// soft light from above-left, a white outer stroke round figures and loose things. The ground is one body: tiles of
// it run together, and only where it meets air is it outlined and rounded.
import { MAT, TILE, W } from './world.js';

export const INK = '#22161f', HALO = '#fbf6ec';
export const OUT = 1.25;          // half the ink line, in world px
export const HALO_W = 1.1;        // the white beyond the ink

const hexRGB = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
export const tone = (h, k) => { if (!h || h[0] !== '#') return h; const [r, g, b] = hexRGB(h); const f = (c) => Math.max(0, Math.min(255, k >= 1 ? c + (255 - c) * (k - 1) : c * k)) | 0; return `rgb(${f(r)},${f(g)},${f(b)})`; };

// what draws as ground (one body, outlined where it meets air), as leaves, as water
const GROUND = new Set(['terra', 'herba', 'harena', 'saxum', 'lignum', 'ferrum', 'argentum', 'aurum', 'gemma', 'radix', 'arbor', 'ramus']);
const FILL = { terra: '#8a5a34', herba: '#8a5a34', harena: '#e2c983', saxum: '#7d7b86', lignum: '#b07a44', ferrum: '#7d7b86', argentum: '#7d7b86', aurum: '#7d7b86', gemma: '#7d7b86', radix: '#7a4f2c', arbor: '#7a4c28', ramus: '#7a4c28', frons: '#4f9a3a', aqua: '#3f86d6' };
const ORE = { ferrum: '#c9774e', argentum: '#eef1fb', aurum: '#ffd23f', gemma: '#5ef0d0' };
const GRASS = '#5fae3b';

const hash = (x, y, k = 0) => { let h = (x * 374761393 + y * 668265263 + k * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** Draw the tiles in view: x0, y0 the first tile, cols × rows of them. */
export function drawTerrain(g, world, x0, y0, cols, rows, t) {
  const at = (x, y) => (world.in(x, y) ? MAT[world.t[y * W + x]] : 'terra');
  const wet = (x, y) => world.in(x, y) && world.isLiquidId(world.t[y * W + x]);     // a stuff lying as a liquid is drawn as one
  const isG = (x, y) => GROUND.has(at(x, y)) && !wet(x, y);
  const R = 5.5;
  const ink = new Path2D(), fills = new Map(), lights = new Map(), shades = new Map(), grass = new Path2D(), grassInk = new Path2D();
  const seams = new Path2D(), detail = [];
  const fillOf = (x, y, m) => world.tint?.get(y * W + x)?.color || FILL[m];
  const pathFor = (map, key) => { let p = map.get(key); if (!p) map.set(key, p = new Path2D()); return p; };
  for (let j = -1; j <= rows; j++) for (let i = -1; i <= cols; i++) {
    const x = x0 + i, y = y0 + j;
    if (!world.in(x, y)) continue;
    const m = at(x, y);
    if (!GROUND.has(m) || wet(x, y)) continue;
    const u = isG(x, y - 1), d = isG(x, y + 1), l = isG(x - 1, y), r = isG(x + 1, y);
    const px = x * TILE, py = y * TILE;
    const rad = [!u && !l ? R : 0, !u && !r ? R : 0, !d && !r ? R : 0, !d && !l ? R : 0];
    // a hair over into neighbours, so no seam shows between them
    const e = 0.35, X = px - (l ? e : 0), Y = py - (u ? e : 0), Wd = TILE + (l ? e : 0) + (r ? e : 0), Hd = TILE + (u ? e : 0) + (d ? e : 0);
    ink.roundRect(px, py, TILE, TILE, rad);
    const col = fillOf(x, y, m);
    pathFor(fills, col).roundRect(X, Y, Wd, Hd, rad);
    // soft light from above: a lighter lip where the top meets air, a darker one beneath
    if (!u) pathFor(lights, col).roundRect(px + (l ? 0 : 1.2), py + 1.2, TILE - (l ? 0 : 1.2) - (r ? 0 : 1.2), 3.2, [rad[0] ? R - 1.2 : 0, rad[1] ? R - 1.2 : 0, 1.5, 1.5]);
    if (!d) pathFor(shades, col).roundRect(px + (l ? 0 : 1), py + TILE - 4, TILE - (l ? 0 : 1) - (r ? 0 : 1), 3, [1.5, 1.5, rad[2] ? R - 1 : 0, rad[3] ? R - 1 : 0]);
    // where two stuffs meet within the ground, a fine line
    const other = (xx, yy) => isG(xx, yy) && at(xx, yy) !== m && !(m === 'herba' && at(xx, yy) === 'terra') && !(m === 'terra' && at(xx, yy) === 'herba');
    if (r && other(x + 1, y)) { seams.moveTo(px + TILE, py); seams.lineTo(px + TILE, py + TILE); }
    if (d && other(x, y + 1)) { seams.moveTo(px, py + TILE); seams.lineTo(px + TILE, py + TILE); }
    // grass: a scalloped green cap
    if (m === 'herba' && !u) {
      const top = py, base = py + 5.5;
      grass.moveTo(px + (l ? -e : rad[0] ? 2 : 0), top);
      grass.lineTo(px + TILE + (r ? e : 0) - (rad[1] ? 2 : 0), top);
      grass.lineTo(px + TILE + (r ? e : 0), base);
      for (let k = 3; k >= 0; k--) { const cx = px + k * 4 + 2; grass.quadraticCurveTo(cx + 1, base + 3 + hash(x, k) * 2, px + k * 4, base); }
      grass.closePath();
      grassInk.moveTo(px + TILE, base); for (let k = 3; k >= 0; k--) { const cx = px + k * 4 + 2; grassInk.quadraticCurveTo(cx + 1, base + 3 + hash(x, k) * 2, px + k * 4, base); }
    }
    detail.push({ x, y, m, px, py, u, d, l, r });
  }
  // the ink first, then the colours over it: only the outer edge of the ground keeps its line
  g.lineJoin = 'round'; g.lineCap = 'round';
  g.strokeStyle = INK; g.lineWidth = OUT * 2; g.stroke(ink);
  for (const [c, p] of fills) { g.fillStyle = c; g.fill(p); }
  for (const [c, p] of lights) { g.fillStyle = tone(c, 1.18); g.fill(p); }
  for (const [c, p] of shades) { g.fillStyle = tone(c, 0.8); g.fill(p); }
  g.fillStyle = GRASS; g.fill(grass);
  g.fillStyle = tone(GRASS, 1.25); for (const q of detail) if (q.m === 'herba' && !q.u) g.fillRect(q.px + 1, q.py + 1.2, TILE - 2, 1.3);
  g.strokeStyle = INK; g.lineWidth = 0.9; g.stroke(grassInk);
  g.strokeStyle = 'rgba(34,22,31,.55)'; g.lineWidth = 0.8; g.stroke(seams);
  // the small things on each tile: pebbles in earth, grain in wood, facets in stone, ore
  for (const q of detail) tileDetail(g, q, at);
  drawLeaves(g, world, x0, y0, cols, rows, at);
  drawWater(g, world, x0, y0, cols, rows, at, t);
}

function tileDetail(g, q, at) {
  const { x, y, m, px, py } = q, h = (k) => hash(x, y, k);
  if (m === 'terra' || m === 'herba') {
    if (h(1) < 0.35) { g.fillStyle = 'rgba(40,22,12,.28)'; g.beginPath(); g.ellipse(px + 3 + h(2) * 10, py + 7 + h(3) * 6, 1.6, 1.1, 0, 0, 7); g.fill(); }
    if (h(4) < 0.2) { g.fillStyle = 'rgba(255,230,200,.16)'; g.beginPath(); g.arc(px + 3 + h(5) * 10, py + 4 + h(6) * 8, 1, 0, 7); g.fill(); }
  } else if (m === 'harena') {
    g.fillStyle = 'rgba(120,90,30,.22)'; for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(px + 2 + h(k + 7) * 12, py + 3 + h(k + 11) * 10, 0.7, 0, 7); g.fill(); }
  } else if (m === 'lignum') {
    g.strokeStyle = 'rgba(60,30,10,.45)'; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(px, py + 8); g.lineTo(px + TILE, py + 8); g.stroke();
    g.beginPath(); const sx = px + ((x + y) % 2 ? 5 : 11); g.moveTo(sx, py + (y % 2 ? 0 : 8)); g.lineTo(sx, py + (y % 2 ? 8 : 16)); g.stroke();
  } else if (m === 'arbor' || m === 'ramus') {
    g.strokeStyle = 'rgba(40,20,8,.4)'; g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(px + 4 + h(1) * 2, py); g.quadraticCurveTo(px + 6, py + 8, px + 4 + h(2) * 2, py + TILE); g.stroke();
    g.beginPath(); g.moveTo(px + 10 + h(3) * 2, py + 2); g.lineTo(px + 10 + h(3) * 2, py + 10); g.stroke();
  } else if (m === 'radix') {
    g.strokeStyle = '#5a3418'; g.lineWidth = 2; g.beginPath(); g.moveTo(px, py + 6 + h(1) * 4); g.quadraticCurveTo(px + 8, py + 2 + h(2) * 12, px + TILE, py + 6 + h(3) * 4); g.stroke();
  } else if (m in ORE || m === 'saxum') {
    g.strokeStyle = 'rgba(34,22,31,.35)'; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(px + 2 + h(1) * 4, py + 3 + h(2) * 3); g.lineTo(px + 8 + h(3) * 3, py + 7 + h(4) * 3); g.lineTo(px + 6 + h(5) * 6, py + 13); g.stroke();
    if (ORE[m]) for (let k = 0; k < 3; k++) {
      const cx = px + 3 + h(k + 10) * 10, cy = py + 3 + h(k + 20) * 10, r = 1.6 + h(k + 30);
      g.fillStyle = INK; g.beginPath(); g.arc(cx, cy, r + 0.7, 0, 7); g.fill();
      g.fillStyle = ORE[m]; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,255,255,.7)'; g.beginPath(); g.arc(cx - r * 0.35, cy - r * 0.35, r * 0.35, 0, 7); g.fill();
    }
  }
}

/** Leaves: round clumps, run together into one canopy with one outline. */
function drawLeaves(g, world, x0, y0, cols, rows, at) {
  const ink = new Path2D(), fill = new Path2D(), hi = new Path2D();
  let any = false;
  for (let j = -1; j <= rows; j++) for (let i = -1; i <= cols; i++) {
    const x = x0 + i, y = y0 + j;
    if (at(x, y) !== 'frons') continue;
    any = true;
    const cx = x * TILE + 8 + (hash(x, y, 1) - 0.5) * 4, cy = y * TILE + 8 + (hash(x, y, 2) - 0.5) * 4, r = 10 + hash(x, y, 3) * 2;
    ink.moveTo(cx + r, cy); ink.arc(cx, cy, r, 0, Math.PI * 2);
    fill.moveTo(cx + r, cy); fill.arc(cx, cy, r, 0, Math.PI * 2);
    if (at(x, y - 1) !== 'frons') { hi.moveTo(cx - 2 + r * 0.45, cy - 3); hi.arc(cx - 2, cy - 3, r * 0.45, 0, Math.PI * 2); }
  }
  if (!any) return;
  g.strokeStyle = INK; g.lineWidth = OUT * 2; g.stroke(ink);
  g.fillStyle = FILL.frons; g.fill(fill);
  g.fillStyle = tone(FILL.frons, 1.2); g.fill(hi);
}

/** A body of any liquid, as deep as each tile of it is (sixteenths): a little clear, coloured by its stuff, with a
 *  small wave and a bright line where it meets the air. */
function drawWater(g, world, x0, y0, cols, rows, at, t) {
  const bodies = new Map(), top = new Path2D();
  let any = false;
  for (let j = -1; j <= rows; j++) for (let i = -1; i <= cols; i++) {
    const x = x0 + i, y = y0 + j;
    const name = world.liquidAt(x, y); if (!name) continue;
    any = true;
    const col = world.liquidColor?.(name) || '#3f86d6';
    let body = bodies.get(col); if (!body) bodies.set(col, body = new Path2D());
    // as deep as it is, by sixteenths of a tile; where it meets the air, a small wave runs along its top
    const px = x * TILE, py = y * TILE, n = world.level(x, y), open = n < 16 || !world.liquidAt(x, y - 1);
    if (open) {
      const depth = TILE * n / 16, top0 = py + TILE - depth, amp = Math.min(0.9, depth * 0.35);
      const wv = (k) => top0 + amp + Math.sin(t * 2.5 + (px + k) / 7) * amp;
      body.moveTo(px - 0.3, wv(0)); for (let k = 4; k <= TILE; k += 4) body.lineTo(px + k + (k === TILE ? 0.3 : 0), wv(k));
      body.lineTo(px + TILE + 0.3, py + TILE + 0.3); body.lineTo(px - 0.3, py + TILE + 0.3); body.closePath();
      top.moveTo(px, wv(0)); for (let k = 4; k <= TILE; k += 4) top.lineTo(px + k, wv(k));
    } else body.rect(px - 0.3, py - 0.3, TILE + 0.6, TILE + 0.6);
  }
  if (!any) return;
  g.globalAlpha = 0.75; for (const [col, body] of bodies) { g.fillStyle = col; g.fill(body); } g.globalAlpha = 1;
  g.strokeStyle = INK; g.lineWidth = 1.6; g.stroke(top);
  g.strokeStyle = 'rgba(220,240,255,.9)'; g.lineWidth = 0.9; g.save(); g.translate(0, 1.4); g.stroke(top); g.restore();
}

/** One loose tile's worth of a stuff (a falling block, a thrown clod), as a rounded lump. */
export function drawLump(g, m, x, y, s = TILE, tint = null) {
  const col = tint || FILL[m] || '#888';
  const r = s * 0.3;
  g.lineJoin = 'round';
  g.fillStyle = HALO; g.beginPath(); g.roundRect(x - OUT - HALO_W, y - OUT - HALO_W, s + 2 * (OUT + HALO_W), s + 2 * (OUT + HALO_W), r + OUT + HALO_W); g.fill();
  g.fillStyle = INK; g.beginPath(); g.roundRect(x - OUT, y - OUT, s + 2 * OUT, s + 2 * OUT, r + OUT); g.fill();
  g.fillStyle = col; g.beginPath(); g.roundRect(x, y, s, s, r); g.fill();
  g.fillStyle = tone(col, 1.2); g.beginPath(); g.roundRect(x + s * 0.12, y + s * 0.1, s * 0.6, s * 0.22, s * 0.11); g.fill();
  g.fillStyle = tone(col, 0.8); g.beginPath(); g.roundRect(x + s * 0.1, y + s * 0.74, s * 0.8, s * 0.16, s * 0.08); g.fill();
  if (ORE[m]) { g.fillStyle = ORE[m]; g.beginPath(); g.arc(x + s * 0.6, y + s * 0.5, s * 0.14, 0, 7); g.fill(); }
}
export const matFill = (m) => FILL[m];
