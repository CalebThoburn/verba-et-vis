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
const SKIN = ['#e8b58a', '#c68a5e', '#8d5a3b', '#f1c9a5'];
export function drawPerson(g, p, t) {
  const x = Math.round(p.x), y = Math.round(p.y), f = p.face || 1;
  const px = (dx, dy, w, h, c) => { g.fillStyle = c; g.fillRect(f > 0 ? x + dx : x + p.w - dx - w, y + dy, w, h); };
  const skin = SKIN[p.skin || 0], tunic = p.color || '#a33', dark = shade(tunic, 0.7);
  const st = p.status || {};
  if (p.body?.dead) {
    // lying down
    g.fillStyle = tunic; g.fillRect(x - 14, y + p.h - 8, 26, 6);
    g.fillStyle = skin; g.fillRect(x + 12, y + p.h - 9, 7, 7);
    g.fillStyle = '#6b1010'; g.fillRect(x - 10, y + p.h - 2, 30, 2);
    return;
  }
  const walking = Math.abs(p.vx) > 10 && p.onGround;
  const ph = walking ? Math.sin(t * 14) : 0;
  const lift = !p.onGround ? 2 : 0;
  // legs
  const legC = st.legs < 2 ? '#a0522d' : skin;
  px(3, 30, 3, 12 - (ph > 0 ? 2 : 0) - lift, legC);
  px(7, 30, 3, 12 - (ph < 0 ? 2 : 0), legC);
  px(2, 41 - (ph > 0 ? 2 : 0) - lift, 5, 3, '#5a3a1a'); // sandals
  px(6, 41 - (ph < 0 ? 2 : 0), 5, 3, '#5a3a1a');
  // tunic
  const tun = p.body && p.body.root.children.find(c => c.n === 'tunica');
  if (!tun || !tun.broken) {
    px(1, 13, 11, 18, tunic); px(1, 29, 11, 2, dark); px(1, 21, 11, 2, '#6b4a1a');
  } else { px(2, 13, 9, 17, skin); px(2, 24, 9, 6, '#ddd'); }
  // arms
  const casting = p.castT > 0;
  if (casting) { px(10, 6, 3, 9, skin); px(10, 4, 3, 3, '#ffe9a8'); }
  else px(10, 14, 3, 11 + (walking ? Math.round(ph) : 0), st.arms < 2 ? '#a0522d' : skin);
  px(-1, 14, 3, 11 - (walking ? Math.round(ph) : 0), skin);
  // head
  px(2, 2, 9, 10, skin);
  px(2, 0, 9, 4, p.hair || '#2a1a10'); px(1, 1, 2, 7, p.hair || '#2a1a10');
  px(8, 5, 2, 2, '#1a1a1a');                    // eye
  if (p.body && p.body.root.children.find(c => c.n === 'caput')?.children.some(c => c.broken)) px(4, 3, 3, 2, '#9b1b1b');
}
export function shade(h, k) { return rgb(hex(h), k); }

export function drawDoor(g, d, t) {
  const plank = '#8a5a2b', dark = '#5e3a18', iron = '#3a3a40';
  if (d.broken) return;
  if (d.attached) {
    const x = d.x * TILE, y = d.y * TILE;
    if (d.open) {
      g.fillStyle = dark; g.fillRect(x + 12, y, 4, TILE * 3);
      g.fillStyle = plank; g.fillRect(x + 13, y, 2, TILE * 3);
      return;
    }
    g.fillStyle = plank; g.fillRect(x + 2, y, 12, TILE * 3);
    g.fillStyle = dark; g.fillRect(x + 7, y, 1, TILE * 3); g.fillRect(x + 2, y + 10, 12, 2); g.fillRect(x + 2, y + 36, 12, 2);
    g.fillStyle = iron;
    for (let i = 0; i < d.hinges; i++) g.fillRect(x + 11, y + 4 + i * 34, 5, 4);
    g.fillRect(x + 2, y + 24, 4, 2);                     // handle
    if (d.locked) { g.fillStyle = '#777'; g.fillRect(x - 3, y + 21, 8, 3); }
  } else {
    g.save(); g.translate(d.px + 8, d.py + 24); g.rotate(d.rot || 0);
    g.fillStyle = plank; g.fillRect(-6, -24, 12, 48);
    g.fillStyle = dark; g.fillRect(-1, -24, 1, 48); g.fillRect(-6, -14, 12, 2); g.fillRect(-6, 12, 12, 2);
    g.restore();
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
