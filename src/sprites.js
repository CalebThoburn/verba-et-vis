// Procedural drawing: every tile and figure is drawn from code. The tile atlas (pixel textures) is kept for the hotbar; the world itself is drawn as smooth vector shapes (vector.js).
import { MAT, TILE, rng, LIQ } from './world.js';
import { INK, HALO, OUT, HALO_W, drawLump } from './vector.js';
import { capOf } from './magic.js';

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const rgb = ([r, g, b], k = 1) => `rgb(${Math.max(0, Math.min(255, r * k)) | 0},${Math.max(0, Math.min(255, g * k)) | 0},${Math.max(0, Math.min(255, b * k)) | 0})`;

export function makeTileAtlas(materials) {
  const VARIANTS = 4;
  const atlas = document.createElement('canvas');
  atlas.width = TILE * VARIANTS; atlas.height = TILE * MAT.length;
  const g = atlas.getContext('2d');
  MAT.forEach((name, mi) => {
    if (name === 'air') return;
    const base = hex(materials[name]?.color || '#ff00ff'), wet = !!LIQ[mi] || !!materials[name]?.fluid;     // any liquid: clear, with a sheen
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
        if (wet) { k = 0.85 + 0.1 * Math.sin((x + y * 2 + v * 4) / 3); }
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
        g.globalAlpha = wet ? 0.78 : 1;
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
    skin: p.tint?.color || (p.isAnimal ? (p.coat || '#8a6238') : SKIN[p.skin || 0]), hair: p.isAnimal ? shade(p.coat || '#8a6238', 0.6) : p.hair || '#4a2a14', color: p.tint ? shade(p.tint.color, 0.85) : p.color || '#a33', scale: p.isAnimal ? (p.scale || 1) : 1,
    tunic: !!tun && !tun.broken, burning: !!tun && tun.burning > 0,
    bald: any('homo/caput', x => x.n === 'capillus' && x.broken), hairBurning: any('homo/caput', x => x.n === 'capillus' && x.burning > 0),
    eyes: any('homo/caput', x => x.n === 'oculus' && x.broken) ? 'hurt' : 'ok',
    wound: { caput: any('homo/caput', x => x.broken && !x.side && x.n !== 'capillus') || any('homo/collum', x => x.broken), pectus: any('homo/pectus', x => x.broken && (x.n === 'cutis' || x.n === 'caro')), venter: any('homo/venter', x => x.broken) },
    bone: { arm1: any('homo/bracchium', x => x.does?.includes('moueo:membrum') && x.broken), arm2: any('homo/bracchium2', x => x.does?.includes('moueo:membrum') && x.broken), leg1: any('homo/crus', x => x.does?.includes('moueo:membrum') && x.broken), leg2: any('homo/crus2', x => x.does?.includes('moueo:membrum') && x.broken) },
    beast: !!p.isAnimal, detached: det, dead: !!b?.dead, laughing: !!b?.laughing, face: p.face || 1, casting: p.castT > 0,
  };
}

/** Draw one segment from a to b; the part is drawn in a frame where +y runs along the segment.
 *  pass: 'halo' (the white outer stroke), 'body' (ink, then colour), or 'all'. */
export function drawSeg(g, a, b, kind, look, key, extra = {}, pass = 'all') {
  if (pass === 'all') { drawSeg(g, a, b, kind, look, key, extra, 'halo'); drawSeg(g, a, b, kind, look, key, extra, 'body'); return; }
  const L = look || {};
  const len = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
  const ang = Math.atan2(b.y - a.y, b.x - a.x) - Math.PI / 2;
  g.save(); g.translate(a.x, a.y);
  const beastHead = kind === 'caput' && L.beast;
  if (!beastHead) g.rotate(ang);
  if ((L.face || 1) < 0) g.scale(-1, 1);
  g.lineJoin = 'round'; g.lineCap = 'round';
  const halo = pass === 'halo', E = halo ? OUT + HALO_W : OUT;
  // a shape drawn three ways: white beyond, ink, colour
  const blob = (path, fill) => {
    if (halo) { g.strokeStyle = HALO; g.lineWidth = 2 * E; g.stroke(path); g.fillStyle = HALO; g.fill(path); return; }
    g.strokeStyle = INK; g.lineWidth = 2 * OUT; g.stroke(path); g.fillStyle = fill; g.fill(path);
  };
  const limb = (x1, y1, x2, y2, w, fill) => {
    const p = new Path2D(); p.moveTo(x1, y1); p.lineTo(x2, y2);
    g.lineWidth = w + 2 * E; g.strokeStyle = halo ? HALO : INK; g.stroke(p);
    if (!halo) { g.lineWidth = w; g.strokeStyle = fill; g.stroke(p); }
  };
  const circ = (x, y, r) => { const p = new Path2D(); p.arc(x, y, Math.max(0.1, r), 0, Math.PI * 2); return p; };
  const rr = (x, y, w, h, r) => { const p = new Path2D(); p.roundRect(x, y, w, h, r); return p; };
  const dot = (x, y, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
  const puff = L.puff || 1;
  // how full a thing is shows in its walls: overfull, they round out (the sides bulge, the ends round); underfull,
  // the frame keeps its size and the walls between cave in
  const hull = (w0, y0, h, rTop, rBot) => {
    const w = w0 * (puff > 1 ? Math.sqrt(puff) : 1);
    if (Math.abs(puff - 1) < 0.03) return { w, path: rr(-w / 2, y0, w, h, [rTop, rTop, rBot, rBot]) };
    const bulge = puff > 1 ? (puff - 1) * w * 0.55 : -Math.min(w * 0.4, (1 - puff) * w * 0.7), x0 = -w / 2, x1 = w / 2, y1 = y0 + h, ym = y0 + h / 2;
    const rt = puff > 1 ? Math.min(w / 2, rTop + (puff - 1) * w) : rTop, rb = puff > 1 ? Math.min(w / 2, rBot + (puff - 1) * w) : rBot;
    const p = new Path2D();
    p.moveTo(x0, y0 + rt); p.quadraticCurveTo(x0, y0, x0 + rt, y0); p.quadraticCurveTo(0, y0 - bulge * 0.6, x1 - rt, y0);
    p.quadraticCurveTo(x1, y0, x1, y0 + rt); p.quadraticCurveTo(x1 + 2 * bulge, ym, x1, y1 - rb);
    p.quadraticCurveTo(x1, y1, x1 - rb, y1); p.quadraticCurveTo(0, y1 + bulge * 0.6, x0 + rb, y1);
    p.quadraticCurveTo(x0, y1, x0, y1 - rb); p.quadraticCurveTo(x0 - 2 * bulge, ym, x0, y0 + rt); p.closePath();
    return { w, path: p };
  };
  // a head: round, swollen when overfull; underfull the skull keeps its size and the cheeks and temples sink
  const headShape = (cx, cy, R0) => {
    if (puff >= 1) return { r: R0 * puff, path: circ(cx, cy, R0 * puff) };
    const d = (1 - puff) * 0.45, p = new Path2D();
    for (let k = 0; k <= 48; k++) { const t = k / 48 * Math.PI * 2, r = R0 * (1 - d * Math.cos(t) ** 4 - d * 0.5 * Math.sin(t) ** 8); const x = cx + Math.cos(t) * r, y = cy + Math.sin(t) * r; k ? p.lineTo(x, y) : p.moveTo(x, y); }
    p.closePath(); return { r: R0, path: p };
  };
  switch (kind) {
    case 'caput': {
      if (beastHead) {
        // a creature's head: round skull, a muzzle before it, an ear
        const k = L.scale || 1, s = headShape(0, 2 * k, 4.6 * k).path, m = rr(1.5 * k, 1 * k, 7 * k, 5 * k, 2.5 * k), ear = new Path2D();
        ear.moveTo(-2.5 * k, -1 * k); ear.lineTo(-1 * k, -6 * k); ear.lineTo(1.5 * k, -1.5 * k); ear.closePath();
        blob(ear, shade(L.hair, 0.9)); blob(s, L.skin); blob(m, L.skin);
        if (!halo) { dot(8.2 * k, 2.2 * k, 1.1 * k, INK); if (L.dead) { g.strokeStyle = INK; g.lineWidth = 0.8; g.beginPath(); g.moveTo(0.5 * k, 0.5 * k); g.lineTo(2.5 * k, 2.5 * k); g.moveTo(2.5 * k, 0.5 * k); g.lineTo(0.5 * k, 2.5 * k); g.stroke(); } else dot(1.6 * k, 1.2 * k, 0.9 * k, INK); }
        break;
      }
      const cy = 6.3, hs = headShape(0, cy, 6.3), r = hs.r;
      const head = hs.path;
      blob(head, L.skin);
      if (halo) break;
      // soft shade: the back and under side a little darker
      g.save(); g.clip(head); dot(-1.5, cy + 1.5, r, shade(L.skin, 0.86)); dot(0.6, cy - 0.6, r * 0.93, L.skin); g.restore();
      if (!L.bald) {
        // hair: a cap over the crown, a zigzag fringe on the brow
        const hp = new Path2D();
        hp.moveTo(-r - 0.2, cy + 1.5);
        hp.arc(0, cy, r + 0.2, Math.PI * 0.94, Math.PI * 1.92);
        const fr = [[r * 0.85, cy - 1.2], [r * 0.55, cy - 2.6], [r * 0.3, cy - 0.9], [0, cy - 2.7], [-r * 0.3, cy - 1.1], [-r * 0.55, cy - 2.4], [-r * 0.75, cy - 0.2]];
        for (const [x, y] of fr) hp.lineTo(x, y);
        hp.lineTo(-r * 0.95, cy + 2.5); hp.closePath();
        g.save(); g.clip(head); g.fillStyle = L.hairBurning ? '#ff7a20' : L.hair; g.fill(hp);
        g.fillStyle = 'rgba(255,255,255,.18)'; g.beginPath(); g.ellipse(-1.5, cy - r * 0.65, r * 0.4, 1, -0.2, 0, Math.PI * 2); g.fill(); g.restore();
        g.strokeStyle = INK; g.lineWidth = 0.9; g.save(); g.clip(head); g.stroke(hp); g.restore();
      }
      // face: dot eyes, a grin
      if (L.eyes === 'hurt') dot(2.8, cy - 0.3, 1.2, '#b0201a');
      else if (L.dead) { g.strokeStyle = INK; g.lineWidth = 0.9; g.beginPath(); g.moveTo(1.9, cy - 1.2); g.lineTo(3.7, cy + 0.6); g.moveTo(3.7, cy - 1.2); g.lineTo(1.9, cy + 0.6); g.stroke(); }
      else { dot(2.9, cy - 0.3, 1.05, INK); dot(2.6, cy - 0.65, 0.35, '#fff'); }
      if (L.laughing) { g.fillStyle = '#6a1a1a'; g.strokeStyle = INK; g.lineWidth = 0.8; g.beginPath(); g.moveTo(0.6, cy + 2.4); g.quadraticCurveTo(3.4, cy + 6.2, 5.6, cy + 2.1); g.closePath(); g.fill(); g.stroke(); }
      else if (!L.dead) { g.strokeStyle = INK; g.lineWidth = 0.85; g.beginPath(); g.moveTo(1.2, cy + 2.6); g.quadraticCurveTo(3.4, cy + 4.6, 5.3, cy + 2.2); g.stroke(); }
      else { g.strokeStyle = INK; g.lineWidth = 0.8; g.beginPath(); g.moveTo(1.5, cy + 3.2); g.lineTo(4.8, cy + 3); g.stroke(); }
      dot(-0.4, cy + 2.2, 1.1, 'rgba(230,90,80,.35)');      // a cheek
      if (L.wound?.caput) dot(-2.5, cy - 1, 1.6, '#9b1b1b');
      break;
    }
    case 'torso': {
      if (L.beast) {
        const k = L.scale || 1, { w, path: body } = hull(9 * k, -2 * k, len + 4 * k, 4.5 * k, 4.5 * k);
        blob(body, L.skin);
        if (!halo) { g.save(); g.clip(body); g.fillStyle = shade(L.skin, 0.75); g.fillRect(-w / 2, -3 * k, w * 0.38, len + 6 * k); g.restore(); }
        break;
      }
      const { w, path: body } = hull(L.tunic ? 11 : 9.5, -1, len + 2, 3.5, 2.5);
      blob(body, L.tunic ? L.color : L.skin);
      if (halo) break;
      g.save(); g.clip(body);
      g.fillStyle = shade(L.tunic ? L.color : L.skin, 0.82); g.fillRect(-w / 2 - 1, -2, w * 0.3, len + 4);     // the back in shade
      g.fillStyle = 'rgba(255,255,255,.15)'; g.fillRect(w * 0.12, 1, w * 0.2, len * 0.45);                    // light on the front
      if (L.tunic) {
        g.fillStyle = '#6b4a1a'; g.fillRect(-w / 2 - 1, len * 0.5, w + 2, 2.2);
        g.strokeStyle = INK; g.lineWidth = 0.7; g.beginPath(); g.moveTo(-w / 2, len * 0.5); g.lineTo(w / 2, len * 0.5); g.moveTo(-w / 2, len * 0.5 + 2.2); g.lineTo(w / 2, len * 0.5 + 2.2); g.stroke();
        g.fillStyle = shade(L.color, 0.7); g.fillRect(-w / 2 - 1, len - 1.2, w + 2, 2.5);
        g.strokeStyle = 'rgba(34,22,31,.6)'; g.lineWidth = 0.7; g.beginPath(); g.moveTo(-1.8, -1); g.lineTo(0.5, 2.6); g.lineTo(2.2, -1); g.stroke();   // the neck of the tunic
      } else { g.fillStyle = '#e6e0d0'; g.fillRect(-w / 2 - 1, len * 0.62, w + 2, len); }
      if (L.burning) { g.fillStyle = 'rgba(255,120,20,.55)'; g.fillRect(-w / 2, 0, w, len); }
      g.restore();
      if (L.wound?.pectus) dot(0.5, 4.5, 1.8, '#8a1010');
      if (L.wound?.venter) dot(1, len * 0.7, 1.5, '#8a1010');
      break;
    }
    case 'arm': {
      const w = 3.4 * Math.sqrt(puff), sh = L.beast ? 0 : 3;      // from the shoulder, below the chin
      limb(0, sh, 0, len, w, L.skin);
      if (halo) { g.fillStyle = HALO; g.beginPath(); g.arc(0, len, 2.2 + E, 0, 7); g.fill(); break; }
      g.fillStyle = INK; g.beginPath(); g.arc(0, len, 2.2 + OUT, 0, 7); g.fill();
      dot(0, len, 2.2, L.skin);
      if (L.tunic && !L.beast) { g.lineWidth = w + 0.6; g.strokeStyle = L.color; g.beginPath(); g.moveTo(0, sh); g.lineTo(0, sh + 3.4); g.stroke(); g.strokeStyle = INK; g.lineWidth = 0.7; g.beginPath(); g.moveTo(-w / 2 - 0.3, sh + 3.6); g.lineTo(w / 2 + 0.3, sh + 3.6); g.stroke(); }
      if (L.bone?.[key]) dot(0, len * 0.5, 1.3, '#a0322d');
      if (L.casting && key === 'arm1') { dot(0, len, 3.2, 'rgba(255,233,168,.55)'); dot(0, len, 1.6, '#fff6c8'); }
      break;
    }
    case 'leg': {
      const w = 3.6 * Math.sqrt(puff);
      limb(0, 0, 0, len, w, L.bone?.[key] ? '#c0623d' : L.skin);
      const shoe = new Path2D(); shoe.ellipse(L.beast ? 0 : 0.9, len + 0.3, L.beast ? 1.9 : 2.8, 1.8, 0, 0, Math.PI * 2);
      blob(shoe, L.beast ? shade(L.skin, 0.6) : '#5a3a1a');
      break;
    }
    case 'doorSlice': { // one third of the door's planks
      g.translate(-8, -16 * extra.k); g.beginPath(); g.rect(0, 16 * extra.k - 1, 16, 18); g.clip();
      drawDoorBody(g, { hinges: 0, locked: false, tint: extra.tint }, halo ? 'halo' : 'body');
      break;
    }
    case 'hinge': blob(rr(-2.5, 0, 5, 4, 1.2), '#4a4a55'); break;
    case 'bolt': blob(rr(-1.6, 0, 3.2, 8, 1.4), '#8a8a95'); break;
    case 'organ': blob(circ(0, 1.6, 2.3), '#8a1a1a'); if (!halo) dot(-0.6, 1, 0.7, 'rgba(255,255,255,.35)'); break;
    case 'made': {
      const w = extra.w || 4, col = extra.tint || extra.color || '#8a7a6a';
      blob(rr(-w / 2, 0, w, len, Math.min(w / 2, 2.5)), col);
      if (!halo) { g.fillStyle = shade(col, 1.25); g.fillRect(-w / 2 + 0.8, 1, Math.max(0.8, w / 4), len - 2); }
      break;
    }
    case 'stone': { const p = new Path2D(); p.ellipse(0, 3, 3.6, 3, 0.2, 0, Math.PI * 2); blob(p, extra.tint || '#7d7b86'); if (!halo) dot(-1.2, 1.8, 1, 'rgba(255,255,255,.45)'); break; }
    case 'tileFrag': {
      g.restore(); g.save(); g.translate(a.x, a.y); g.rotate(ang);
      const m = MAT[extra.m] || 'terra';
      if (halo) { g.fillStyle = HALO; g.beginPath(); g.roundRect(-4 - E, -E, 8 + 2 * E, 8 + 2 * E, 3 + E); g.fill(); }
      else drawLump(g, m, -4, 0, 8, extra.tint);
      break;
    }
  }
  g.restore();
}

/** How full a body looks: its blood, the water in it, the air in it, against what a whole one holds. */
export function puffOf(p) {
  const b = p.body; if (!b) return 1;
  if (b.crushed) return 0.3;                                         // imploded: caved all the way in
  const cap = capOf(b), f = (b.blood + (b.water || 0) + (b.air ?? 3)) / cap;
  return f >= 1 ? Math.min(1.9, Math.sqrt(f)) : 0.55 + 0.45 * f;
}

/** The stretch of a thing moving fast, the squash of one that has just struck: a scale along its motion. */
export function squash(o, dt = 1 / 60) {
  const v = Math.hypot(o.vx || 0, o.vy || 0);
  const want = 1 + Math.min(0.32, v / 1100);
  o._ss = (o._ss || 1) + (want - (o._ss || 1)) * Math.min(1, dt * 14);
  // a hard stop: the vertical speed lost at once becomes a squash that springs back
  const dv = (o._pvy || 0) - (o.vy || 0);
  if (dv > 220 && Math.abs(o.vy || 0) < 60) o._land = Math.min(0.32, dv / 1400);
  o._land = (o._land || 0) * Math.pow(0.0009, dt);
  o._pvy = o.vy || 0;
  return { s: o._ss, ang: v > 5 ? Math.atan2(o.vy || 0, o.vx || 0) : 0, land: o._land };
}
/** Apply a squash about a point (cx, cy), with the feet at fy kept down for the landing squash. */
export function applySquash(g, q, cx, cy, fy) {
  if (q.land > 0.01) { g.translate(cx, fy); g.scale(1 + q.land, 1 - q.land); g.translate(-cx, -fy); }
  if (q.s > 1.005) { g.translate(cx, cy); g.rotate(q.ang); g.scale(q.s, 1 / q.s); g.rotate(-q.ang); g.translate(-cx, -cy); }
}

export function drawPerson(g, p, t) {
  if (p.body?.dead) return;              // the fallen body is a separate heap of the same parts
  // one made greater ("augē mē") is drawn as at its own size, scaled about its feet
  const k = p.scale || 1, base = k === 1 ? p : { ...p, w: p.w / k, h: p.h / k, scale: 1 };
  const P = poseOf(base, t), L = lookOf(p);
  L.puff = puffOf(p);
  g.save();
  applySquash(g, squash(p), p.x + p.w / 2, p.y + p.h / 2, p.y + p.h);
  if (k !== 1) { g.translate(p.x, p.y + p.h); g.scale(k, k); g.translate(-p.x, -(p.y + base.h)); }
  const order = (p.isAnimal ? ['arm2', 'leg2', 'torso', 'leg1', 'arm1', 'caput'] : ['arm2', 'leg2', 'leg1', 'torso', 'arm1', 'caput']).filter(key => !L.detached[key]);
  for (const key of order) { const [a, b] = RIG_SEGS[key]; drawSeg(g, P[a], P[b], SEG_KIND[key], L, key, {}, 'halo'); }
  for (const key of order) { const [a, b] = RIG_SEGS[key]; drawSeg(g, P[a], P[b], SEG_KIND[key], L, key, {}, 'body'); }
  g.restore();
}
export function shade(h, k) { return h && h[0] === '#' ? rgb(hex(h), k) : h; }

/** The door, drawn from its parts: planks (lignum), iron hinges (cardines), the bolt (claustrum). */
export function drawDoorBody(g, d, pass = 'all') {
  const plank = d.tint?.color || d.tint || '#a8703c', iron = '#45444f';
  g.lineJoin = 'round'; g.lineCap = 'round';
  const body = new Path2D(); body.roundRect(2, 0, 12, 48, 2.5);
  if (pass !== 'body') { g.strokeStyle = HALO; g.lineWidth = 2 * (OUT + HALO_W); g.stroke(body); if (pass === 'halo') return; }
  g.strokeStyle = INK; g.lineWidth = 2 * OUT; g.stroke(body);
  g.fillStyle = plank; g.fill(body);
  g.save(); g.clip(body);
  g.fillStyle = shade(plank, 0.8); g.fillRect(2, 0, 2.5, 48);
  g.strokeStyle = 'rgba(34,22,31,.5)'; g.lineWidth = 0.8;
  g.beginPath(); g.moveTo(6, 0); g.lineTo(6, 48); g.moveTo(10, 0); g.lineTo(10, 48); g.stroke();
  // the brace: two rails and a slant between them
  g.fillStyle = shade(plank, 0.88); g.strokeStyle = INK; g.lineWidth = 0.9;
  for (const y of [8, 37]) { g.beginPath(); g.roundRect(2, y, 12, 3.2, 1); g.fill(); g.stroke(); }
  g.beginPath(); g.moveTo(3, 36); g.lineTo(13, 12); g.lineTo(13, 15.5); g.lineTo(3, 39.5); g.closePath(); g.fill(); g.stroke();
  g.restore();
  for (let i = 0; i < (d.hinges || 0); i++) { const h = new Path2D(); h.roundRect(10, 4 + i * 34, 6.5, 4.2, 1.5); g.strokeStyle = INK; g.lineWidth = 2 * OUT * 0.7; g.stroke(h); g.fillStyle = iron; g.fill(h); }
  { const r = new Path2D(); r.arc(4.5, 25, 1.4, 0, 7); g.fillStyle = iron; g.fill(r); g.strokeStyle = INK; g.lineWidth = 0.7; g.stroke(r); }
  if (d.locked) { const bl = new Path2D(); bl.roundRect(-3.5, 21, 9, 3.4, 1.4); g.strokeStyle = INK; g.lineWidth = 1.6; g.stroke(bl); g.fillStyle = '#8a8a95'; g.fill(bl); }
}
export function drawDoor(g, d, t) {
  if (d.broken) return;                  // its planks, hinges and bolt now lie about as wreckage
  if (d.attached) {
    const x = d.x * TILE, y = d.y * TILE;
    if (d.open) {
      const p = new Path2D(); p.roundRect(x + 12, y, 4, TILE * 3, 1.5);
      g.strokeStyle = INK; g.lineWidth = 2 * OUT; g.stroke(p); g.fillStyle = shade(d.tint?.color || '#a8703c', 0.8); g.fill(p); return;
    }
    g.save(); g.translate(x, y); drawDoorBody(g, d); g.restore();
  } else {
    g.save(); g.translate(d.px + 8, d.py + 24); g.rotate(d.rot || 0); g.translate(-8, -24); drawDoorBody(g, d); g.restore();
  }
}

/** Flames: tongues of fire, each a teardrop with its own ink, yellow within red. */
export function drawFire(g, x, y, t, s = 1) {
  g.lineJoin = 'round';
  for (let i = 0; i < 3; i++) {
    const ph = t * 8 + i * 2.1 + x * 0.13;
    const h = (9 + Math.sin(ph) * 3 + (i === 1 ? 4 : 0)) * s, w = (4 + (i === 1 ? 1.5 : 0)) * s;
    const fx = x + 3 + i * 5 + Math.sin(ph * 1.3) * 1.2, base = y + TILE;
    const tear = (hh, ww, lean) => { const p = new Path2D(); p.moveTo(fx + lean, base - hh); p.bezierCurveTo(fx + ww, base - hh * 0.45, fx + ww, base, fx, base); p.bezierCurveTo(fx - ww, base, fx - ww, base - hh * 0.45, fx + lean, base - hh); return p; };
    const lean = Math.sin(ph * 0.7) * 1.5, outer = tear(h, w, lean);
    g.strokeStyle = INK; g.lineWidth = 1.6; g.stroke(outer);
    g.fillStyle = '#ff6a1a'; g.fill(outer);
    g.fillStyle = '#ffd23a'; g.fill(tear(h * 0.6, w * 0.55, lean * 0.6));
  }
}
export function drawStone(g, x, y, tint = null) {
  g.lineJoin = 'round';
  const p = new Path2D(); p.ellipse(x, y, 3.8, 3.2, 0.2, 0, Math.PI * 2);
  g.strokeStyle = HALO; g.lineWidth = 2 * (OUT + HALO_W); g.stroke(p);
  g.strokeStyle = INK; g.lineWidth = 2 * OUT; g.stroke(p);
  g.fillStyle = tint || '#7d7b86'; g.fill(p);
  g.fillStyle = 'rgba(255,255,255,.45)'; g.beginPath(); g.ellipse(x - 1.2, y - 1.2, 1.2, 0.8, -0.4, 0, Math.PI * 2); g.fill();
}
