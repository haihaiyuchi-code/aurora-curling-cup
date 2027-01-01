// Aurora Curling Cup — a complete original curling game.
// Top-down sheet, house, both teams' stones, brush trails, end / hammer / score HUD.
// You are Aurora Red; the computer is Glacier Blue. 4 ends, 6 stones each per end,
// hammer (last stone) to the team that did not score. Static files, no network.
import { sfx, setMuted, isMuted } from './audio.js';

const W = 1280, H = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
let scale = 1, ox = 0, oy = 0;
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  scale = Math.min(canvas.width / W, canvas.height / H);
  ox = (canvas.width - W * scale) / 2; oy = (canvas.height - H * scale) / 2;
}
addEventListener('resize', resize); resize();

// ---- sheet geometry -------------------------------------------------------
const SHEET = { x: 90, y: 118, w: 1100, h: 500 };
const HOUSE = { x: 960, y: 368, rings: [152, 104, 58, 20] };
const HACK = { x: 215, y: 368 };
const HOG_X = 655;              // stones stopping short of here are removed
const R = 19;                   // stone radius
const RED = 'red', BLUE = 'blue';
const COL = { red: '#e23b3b', redDark: '#9e1f1f', blue: '#2f7fe0', blueDark: '#1a4f94' };

// ---- state ----------------------------------------------------------------
const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed') || 7);
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }

let screen = 'title';           // title | play | endSummary | final
let difficulty = 1;             // 0 rookie, 1 club, 2 champion
const DIFF = [
  { name: 'Rookie', aiError: 0.055, aiPower: 0.09 },
  { name: 'Club', aiError: 0.03, aiPower: 0.05 },
  { name: 'Champion', aiError: 0.014, aiPower: 0.026 },
];
let stones = [];                // {x,y,vx,vy,team,spin,moving,dead,trail:[]}
let end = 1, score = { red: 0, blue: 0 }, hammer = RED;
let thrown = { red: 0, blue: 0 };
const PER_END = 6, ENDS = 4;
let turn = RED, phase = 'aim';  // aim | sliding | aiThink | settle
let aim = { angle: 0, power: 0.52, spin: 0, dragging: false, dragX: 0, dragY: 0 };
let sweeping = false, sweepTick = 0, message = '', messageT = 0;
let lastEnd = null, paused = false, aiTimer = 0, settleTimer = 0;
let particles = [], brushTrail = [];
let stats = { takeouts: 0, drawsInHouse: 0, bestShot: 0 };

function say(t) { statusEl.textContent = t; }
function toast(t) { message = t; messageT = 3.2; say(t); }

function resetMatch() { sfx.stopRumble(); paused = false;
  end = 1; score = { red: 0, blue: 0 }; hammer = RED;
  stats = { takeouts: 0, drawsInHouse: 0, bestShot: 0 };
  startEnd();
}
function startEnd() {
  stones = []; thrown = { red: 0, blue: 0 }; brushTrail = []; particles = [];
  // Hammer team throws last, so the other team opens the end.
  turn = hammer === RED ? BLUE : RED;
  phase = turn === RED ? 'aim' : 'aiThink'; aiTimer = 1.1;
  aim = { angle: 0, power: 0.52, spin: 0, dragging: false, dragX: 0, dragY: 0 };
  toast(`End ${end} — ${hammer === RED ? 'Aurora Red' : 'Glacier Blue'} has the hammer`);
}
function stonesLeft(team) { return PER_END - thrown[team]; }
function liveStones() { return stones.filter(s => !s.dead); }
function distToHouse(s) { return Math.hypot(s.x - HOUSE.x, s.y - HOUSE.y); }
function inHouse(s) { return distToHouse(s) <= HOUSE.rings[0] + R; }

// Who is counting right now, and how many.
function counting() {
  const live = liveStones().filter(inHouse).sort((a, b) => distToHouse(a) - distToHouse(b));
  if (!live.length) return { team: null, count: 0, best: null };
  const team = live[0].team;
  const oppBest = live.find(s => s.team !== team);
  const limit = oppBest ? distToHouse(oppBest) : Infinity;
  const count = live.filter(s => s.team === team && distToHouse(s) < limit).length;
  return { team, count, best: live[0] };
}

// ---- throwing -------------------------------------------------------------
function throwStone(team, angle, power, spin) {
  const speed = 175 + power * 385;             // px/s; ~0.52 draw weight stops in the house
  const s = {
    x: HACK.x, y: HACK.y, team, spin, moving: true, dead: false,
    vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
    rot: 0, touched: false, trail: [],
  };
  stones.push(s); thrown[team]++;
  phase = 'sliding'; sweeping = false;
  sfx.throwStone(); sfx.startRumble();
  return s;
}
function playerThrow() {
  if (phase !== 'aim' || turn !== RED) return;
  throwStone(RED, aim.angle, aim.power, aim.spin);
  toast(aim.power > 0.78 ? 'Takeout weight!' : aim.power < 0.42 ? 'Soft draw…' : 'On its way — hold SPACE to sweep!');
}

// AI picks a shot: take out the counting stone, guard, or draw to the house.
function aiShot() {
  const d = DIFF[difficulty];
  const c = counting();
  let target = null, power = 0.52, spin = 0, label = 'draw';
  const myBest = liveStones().filter(s => s.team === BLUE && inHouse(s)).sort((a, b) => distToHouse(a) - distToHouse(b))[0];
  if (c.team === RED && c.best && rnd() < 0.82) {
    target = { x: c.best.x, y: c.best.y }; power = 0.86; label = 'takeout';
  } else if (c.team === BLUE && myBest && stonesLeft(RED) > 0 && rnd() < 0.45) {
    target = { x: HOUSE.x - 215, y: HOUSE.y + (myBest.y > HOUSE.y ? 26 : -26) }; power = 0.36; label = 'guard';
  } else {
    const a = rnd() * Math.PI * 2, rr = 18 + rnd() * 62;
    target = { x: HOUSE.x + Math.cos(a) * rr * 0.7, y: HOUSE.y + Math.sin(a) * rr };
    power = 0.5 + (target.x - HOUSE.x) / 2600; label = 'draw';
  }
  spin = (rnd() < 0.5 ? -1 : 1) * (label === 'takeout' ? 0.35 : 0.8);
  // Aim a little wide of the target so the curl brings it back.
  const aimY = target.y - spin * 46;
  let angle = Math.atan2(aimY - HACK.y, target.x - HACK.x);
  angle += (rnd() * 2 - 1) * d.aiError;
  power += (rnd() * 2 - 1) * d.aiPower;
  power = Math.max(0.22, Math.min(0.98, power));
  toast(`Glacier Blue plays a ${label}…`);
  throwStone(BLUE, angle, power, spin);
}

// ---- physics --------------------------------------------------------------
function stepPhysics(dt) {
  let anyMoving = false;
  for (const s of stones) {
    if (s.dead || !s.moving) continue;
    anyMoving = true;
    const sp = Math.hypot(s.vx, s.vy);
    if (sp > 0) {
      // Curl: lateral acceleration, stronger as the stone slows.
      const curl = s.spin * 26 * Math.max(0, 1 - sp / 520);
      const px = -s.vy / sp, py = s.vx / sp;
      s.vx += px * curl * dt; s.vy += py * curl * dt;
      // Ice friction; sweeping polishes the ice and cuts it.
      const isSwept = sweeping && s.team === RED && s === stones[stones.length - 1];
      const fric = isSwept ? 52 : 86;
      const ns = Math.max(0, sp - fric * dt);
      s.vx *= ns / sp; s.vy *= ns / sp;
      s.rot += s.spin * dt * 1.6 + sp * dt * 0.004;
      s.trail.push({ x: s.x, y: s.y, a: 0.5 });
      if (s.trail.length > 90) s.trail.shift();
      if (isSwept) {
        brushTrail.push({ x: s.x + s.vx / sp * 34, y: s.y + s.vy / sp * 34, a: 0.85, w: 15 + Math.sin(performance.now() / 45) * 5 });
        if (brushTrail.length > 140) brushTrail.shift();
        if (++sweepTick % 9 === 0) sfx.sweep();
        for (let i = 0; i < 2; i++) particles.push({ x: s.x + 26, y: s.y + (rnd() * 36 - 18), vx: 60 + rnd() * 90, vy: rnd() * 60 - 30, life: 0.5, c: 'rgba(255,255,255,.9)' });
      }
    }
    s.x += s.vx * dt; s.y += s.vy * dt;
    if (Math.hypot(s.vx, s.vy) < 7) { s.vx = s.vy = 0; s.moving = false; }
    // Off the sheet: gone.
    if (s.x > SHEET.x + SHEET.w + 6 || s.y < SHEET.y - 4 || s.y > SHEET.y + SHEET.h + 4 || s.x < SHEET.x - 30) {
      s.dead = true; s.moving = false;
    }
  }
  // Stone-on-stone collisions (equal mass, near-elastic).
  const live = liveStones();
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const a = live[i], b = live[j];
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d === 0 || d >= R * 2) continue;
    const nx = dx / d, ny = dy / d, overlap = R * 2 - d;
    a.x -= nx * overlap / 2; a.y -= ny * overlap / 2;
    b.x += nx * overlap / 2; b.y += ny * overlap / 2;
    const rvx = b.vx - a.vx, rvy = b.vy - a.vy, vn = rvx * nx + rvy * ny;
    if (vn < 0) {
      const imp = -(1 + 0.92) * vn / 2;
      a.vx -= imp * nx; a.vy -= imp * ny;
      b.vx += imp * nx; b.vy += imp * ny;
      a.moving = b.moving = true; a.touched = b.touched = true;
      if (Math.abs(vn) > 60) {
        sfx.clack(Math.min(1, Math.abs(vn) / 420));
        for (let k = 0; k < 8; k++) particles.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, vx: rnd() * 160 - 80, vy: rnd() * 160 - 80, life: 0.4, c: 'rgba(210,235,255,.95)' });
        if (a.team !== b.team) stats.takeouts++;
      }
    }
  }
  return anyMoving || stones.some(s => s.moving && !s.dead);
}

function afterStoneStops() {
  sfx.stopRumble(); sweeping = false;
  // Hog-line rule: a stone that stops short without touching anything is removed.
  const last = stones[stones.length - 1];
  if (last && !last.dead && !last.touched && last.x < HOG_X) {
    last.dead = true; toast('Short of the hog line — stone removed.');
  } else if (last && !last.dead && inHouse(last) && last.team === RED) {
    stats.drawsInHouse++;
    const closeness = Math.max(0, 100 - Math.round(distToHouse(last) / 1.6));
    stats.bestShot = Math.max(stats.bestShot, closeness);
  }
  if (thrown.red >= PER_END && thrown.blue >= PER_END) return finishEnd();
  turn = turn === RED ? BLUE : RED;
  if (turn === RED) { phase = 'aim'; aim.power = 0.52; }
  else { phase = 'aiThink'; aiTimer = 1.0; }
  const c = counting();
  if (c.team) say(`${c.team === RED ? 'Red' : 'Blue'} counting ${c.count}.`);
}
function finishEnd() {
  const c = counting();
  lastEnd = { end, team: c.team, count: c.count };
  if (c.team) { score[c.team] += c.count; hammer = c.team === RED ? BLUE : RED; }
  if (c.team === RED) sfx.score(); else if (c.team === BLUE) sfx.lose();
  screen = end >= ENDS ? 'final' : 'endSummary';
  phase = 'settle';
  say(c.team ? `End ${end}: ${c.team} scores ${c.count}.` : `End ${end}: blank end.`);
}

// ---- input ----------------------------------------------------------------
function toGame(e) {
  const r = canvas.getBoundingClientRect();
  const px = (e.clientX - r.left) * (canvas.width / r.width);
  const py = (e.clientY - r.top) * (canvas.height / r.height);
  return { x: (px - ox) / scale, y: (py - oy) / scale };
}
let mouse = { x: HOUSE.x, y: HOUSE.y };
canvas.addEventListener('pointermove', e => {
  mouse = toGame(e);
  if (aim.dragging && phase === 'aim') {
    // Slingshot: throw direction is from the mouse back through the hack.
    const dx = HACK.x - mouse.x, dy = HACK.y - mouse.y;
    aim.power = Math.max(0.12, Math.min(1, Math.hypot(dx, dy) / 215));
    aim.angle = Math.max(-0.32, Math.min(0.32, Math.atan2(dy, Math.max(30, dx))));
  }
});
canvas.addEventListener('pointerdown', e => {
  mouse = toGame(e); sfx.click();
  if (screen === 'title') {
    for (let i = 0; i < 3; i++) if (hit(mouse, 440 + i * 150, 470, 130, 52)) { difficulty = i; return; }
    if (hit(mouse, 515, 545, 250, 58)) { screen = 'play'; resetMatch(); }
    return;
  }
  if (screen === 'endSummary') { if (hit(mouse, 515, 446, 250, 56)) { end++; screen = 'play'; startEnd(); } return; }
  if (screen === 'final') { if (hit(mouse, 500, 440, 280, 58)) { screen = 'play'; resetMatch(); } return; }
  if (phase === 'aim' && turn === RED && !paused) {
    const spins = [-1, 0, 1];
    for (let i = 0; i < 3; i++) if (hit(mouse, 640 + i * 168, 640, 156, 40)) { aim.spin = spins[i]; return; }
    aim.dragging = true; aim.dragX = mouse.x; aim.dragY = mouse.y;
  }
  else if (phase === 'sliding') sweeping = true;
});
addEventListener('pointerup', () => {
  if (aim.dragging) { aim.dragging = false; if (Math.hypot(mouse.x - aim.dragX, mouse.y - aim.dragY) > 24 && aim.power > 0.14) playerThrow(); }
  if (phase === 'sliding') sweeping = false;
});
function hit(p, x, y, w, h) { return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h; }
const keys = {};
addEventListener('keydown', e => {
  keys[e.key.toLowerCase()] = true;
  if (e.key === ' ') { e.preventDefault(); if (phase === 'sliding') sweeping = true; }
  if (e.key.toLowerCase() === 'q') aim.spin = -1;
  if (e.key.toLowerCase() === 'e') aim.spin = 1;
  if (e.key.toLowerCase() === 'w') aim.spin = 0;
  if (e.key.toLowerCase() === 'm') setMuted(!isMuted());
  if (e.key.toLowerCase() === 'p' && screen === 'play') paused = !paused;
  if (e.key.toLowerCase() === 'r' && screen === 'play') { resetMatch(); }
  if (e.key === 'Enter') {
    if (screen === 'title') { screen = 'play'; resetMatch(); }
    else if (screen === 'endSummary') { end++; screen = 'play'; startEnd(); }
    else if (screen === 'final') screen = 'title';
    else if (phase === 'aim') playerThrow();
  }
});
addEventListener('keyup', e => {
  keys[e.key.toLowerCase()] = false;
  if (e.key === ' ') sweeping = false;
});

// ---- drawing --------------------------------------------------------------
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function text(t, x, y, size, color = '#fff', align = 'center', weight = 700) {
  ctx.fillStyle = color; ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillText(t, x, y);
}
function drawBackground() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0a2e47'); g.addColorStop(0.55, '#0d3d5c'); g.addColorStop(1, '#071c2e');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // Aurora ribbons
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    for (let x = 0; x <= W; x += 24) {
      const y = 26 + i * 22 + Math.sin(x / 190 + i * 1.7 + performance.now() / 4200) * 15;
      x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.strokeStyle = [`rgba(80,255,190,.34)`, `rgba(90,200,255,.26)`, `rgba(190,120,255,.2)`][i];
    ctx.lineWidth = 13 - i * 3; ctx.lineCap = 'round'; ctx.stroke();
  }
  // Snow specks
  ctx.fillStyle = 'rgba(255,255,255,.55)';
  for (let i = 0; i < 70; i++) {
    const x = (i * 173) % W, y = (i * 97) % 108;
    ctx.fillRect(x, y, 2, 2);
  }
}
function drawSheet() {
  // Ice
  const g = ctx.createLinearGradient(SHEET.x, 0, SHEET.x + SHEET.w, 0);
  g.addColorStop(0, '#dceef8'); g.addColorStop(0.5, '#eef7fc'); g.addColorStop(1, '#d7eaf6');
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 26; ctx.shadowOffsetY = 10;
  rr(SHEET.x, SHEET.y, SHEET.w, SHEET.h, 26); ctx.fillStyle = g; ctx.fill();
  ctx.restore();
  ctx.save();
  rr(SHEET.x, SHEET.y, SHEET.w, SHEET.h, 26); ctx.clip();
  // Pebbled ice texture
  ctx.fillStyle = 'rgba(140,185,215,.20)';
  for (let i = 0; i < 260; i++) ctx.fillRect(SHEET.x + ((i * 389) % SHEET.w), SHEET.y + ((i * 211) % SHEET.h), 3, 2);
  // Centre line + hog line + tee line
  ctx.strokeStyle = 'rgba(70,130,180,.5)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(SHEET.x, HOUSE.y); ctx.lineTo(SHEET.x + SHEET.w, HOUSE.y); ctx.stroke();
  ctx.strokeStyle = 'rgba(226,59,59,.75)'; ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(HOG_X, SHEET.y); ctx.lineTo(HOG_X, SHEET.y + SHEET.h); ctx.stroke();
  text('HOG LINE', HOG_X, SHEET.y + 22, 15, 'rgba(160,40,40,.8)');
  ctx.strokeStyle = 'rgba(70,130,180,.55)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(HOUSE.x, SHEET.y); ctx.lineTo(HOUSE.x, SHEET.y + SHEET.h); ctx.stroke();
  // House rings
  const ringCols = ['#2f7fe0', '#ffffff', '#e23b3b', '#ffffff'];
  HOUSE.rings.forEach((r, i) => {
    ctx.beginPath(); ctx.arc(HOUSE.x, HOUSE.y, r, 0, Math.PI * 2);
    ctx.fillStyle = ringCols[i]; ctx.fill();
    ctx.strokeStyle = 'rgba(40,90,140,.35)'; ctx.lineWidth = 2; ctx.stroke();
  });
  ctx.beginPath(); ctx.arc(HOUSE.x, HOUSE.y, 5, 0, Math.PI * 2); ctx.fillStyle = '#123a5c'; ctx.fill();
  // Hack
  ctx.fillStyle = '#274b66';
  rr(HACK.x - 34, HACK.y - 26, 14, 52, 5); ctx.fill();
  rr(HACK.x - 34, HACK.y - 6, 44, 12, 5); ctx.fill();
  text('HACK', HACK.x - 4, HACK.y + 52, 14, 'rgba(40,90,140,.75)');
  ctx.restore();
  rr(SHEET.x, SHEET.y, SHEET.w, SHEET.h, 26);
  ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.lineWidth = 3; ctx.stroke();
}
function drawStone(s) {
  // Trail
  for (const t of s.trail) {
    ctx.beginPath(); ctx.arc(t.x, t.y, R * 0.82, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(120,170,210,${t.a * 0.16})`; ctx.fill();
  }
  ctx.save(); ctx.translate(s.x, s.y);
  ctx.beginPath(); ctx.ellipse(3, 6, R, R * 0.92, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(30,70,110,.28)'; ctx.fill();
  const g = ctx.createRadialGradient(-6, -7, 3, 0, 0, R);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.55, '#c9d6e2'); g.addColorStop(1, '#8fa6ba');
  ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(50,80,110,.55)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, R * 0.66, 0, Math.PI * 2);
  ctx.fillStyle = COL[s.team]; ctx.fill();
  ctx.save(); ctx.rotate(s.rot || 0);
  rr(-13, -4.5, 26, 9, 4.5); ctx.fillStyle = COL[s.team + 'Dark']; ctx.fill();
  ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  ctx.restore(); ctx.restore();
}
function drawBrush() {
  // Fading swept-ice trail
  for (const b of brushTrail) {
    ctx.beginPath(); ctx.ellipse(b.x, b.y, b.w, b.w * 0.55, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${b.a * 0.4})`; ctx.fill();
  }
  const moving = stones.find(s => s.moving && !s.dead && s.team === RED);
  if (!moving || phase !== 'sliding') return;
  const sp = Math.hypot(moving.vx, moving.vy) || 1;
  const bx = moving.x + moving.vx / sp * 46, by = moving.y + moving.vy / sp * 46 + Math.sin(performance.now() / 40) * (sweeping ? 17 : 5);
  ctx.save(); ctx.translate(bx, by); ctx.rotate(Math.atan2(moving.vy, moving.vx));
  // Brush head + handle
  rr(-6, -26, 34, 52, 8); ctx.fillStyle = sweeping ? '#ffb703' : '#8a6d3b'; ctx.fill();
  ctx.strokeStyle = 'rgba(90,60,20,.7)'; ctx.lineWidth = 2; ctx.stroke();
  for (let i = -20; i <= 20; i += 8) { ctx.beginPath(); ctx.moveTo(24, i); ctx.lineTo(38, i + 3); ctx.strokeStyle = 'rgba(255,240,200,.9)'; ctx.stroke(); }
  ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(-72, -34); ctx.strokeStyle = '#5b4632'; ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.stroke();
  ctx.restore();
  if (sweeping) text('SWEEPING!', bx, by - 52, 20, '#ffb703');
}
function drawAim() {
  if (phase !== 'aim' || turn !== RED || screen !== 'play') return;
  // Ghost stone at hack
  drawStone({ x: HACK.x, y: HACK.y, team: RED, rot: 0, trail: [] });
  // Predicted path with curl
  let x = HACK.x, y = HACK.y;
  const speed = 175 + aim.power * 385;
  let vx = Math.cos(aim.angle) * speed, vy = Math.sin(aim.angle) * speed;
  ctx.beginPath(); ctx.moveTo(x, y);
  for (let i = 0; i < 150; i++) {
    const dt = 0.045, sp = Math.hypot(vx, vy);
    if (sp < 8) break;
    const curl = aim.spin * 26 * Math.max(0, 1 - sp / 520);
    vx += -vy / sp * curl * dt; vy += vx / sp * curl * dt;
    const ns = Math.max(0, sp - 86 * dt); vx *= ns / sp; vy *= ns / sp;
    x += vx * dt; y += vy * dt; ctx.lineTo(x, y);
  }
  ctx.strokeStyle = 'rgba(226,59,59,.75)'; ctx.lineWidth = 4; ctx.setLineDash([10, 9]); ctx.stroke(); ctx.setLineDash([]);
  ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(226,59,59,.9)'; ctx.lineWidth = 3; ctx.stroke();
  text('✕', x, y, 20, '#e23b3b');
  // Power meter
  const mx = 150, my = 648, mw = 430;
  rr(mx, my, mw, 24, 12); ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.fill();
  const pg = ctx.createLinearGradient(mx, 0, mx + mw, 0);
  pg.addColorStop(0, '#37d67a'); pg.addColorStop(0.62, '#ffb703'); pg.addColorStop(1, '#e23b3b');
  rr(mx, my, mw * aim.power, 24, 12); ctx.fillStyle = pg; ctx.fill();
  text(`POWER ${Math.round(aim.power * 100)}%`, mx + mw / 2, my + 12, 16, '#fff');
  text('DRAW', mx + mw * 0.5, my - 16, 13, 'rgba(255,255,255,.75)');
  text('TAKEOUT', mx + mw * 0.88, my - 16, 13, 'rgba(255,255,255,.75)');
  // Spin selector
  const spins = [[-1, '↺ Left curl (Q)'], [0, 'Straight (W)'], [1, 'Right curl (E) ↻']];
  spins.forEach(([v, label], i) => {
    const bx = 640 + i * 168;
    rr(bx, 640, 156, 40, 20);
    ctx.fillStyle = aim.spin === v ? '#ffb703' : 'rgba(255,255,255,.16)'; ctx.fill();
    text(label, bx + 78, 660, 16, aim.spin === v ? '#17324a' : '#fff');
  });
  text('Drag back from the stone and release to throw — or ←/→ aim, ↑/↓ power, Enter throws', W / 2, 700, 17, 'rgba(255,255,255,.85)', 'center', 600);
}
function drawHUD() {
  // Top bar: end, hammer, score, stones left
  rr(90, 26, 1100, 72, 20); ctx.fillStyle = 'rgba(6,30,50,.78)'; ctx.fill();
  ctx.strokeStyle = 'rgba(140,220,255,.4)'; ctx.lineWidth = 2; ctx.stroke();
  text('AURORA CURLING CUP', 118, 62, 24, '#bfe9ff', 'left', 900);
  text(`END ${Math.min(end, ENDS)} / ${ENDS}`, 470, 48, 21, '#fff');
  text(hammer === RED ? '🔨 Hammer: Red' : '🔨 Hammer: Blue', 470, 78, 17, '#ffd166');
  // Score boxes
  const box = (x, team, name) => {
    rr(x, 36, 196, 52, 14); ctx.fillStyle = COL[team]; ctx.fill();
    text(name, x + 14, 62, 18, '#fff', 'left', 800);
    text(String(score[team]), x + 178, 62, 32, '#fff', 'right', 900);
  };
  box(612, RED, '● RED (You)');
  box(824, BLUE, '● BLUE (CPU)');
  // Stones remaining as dots
  const dots = (x, team) => {
    for (let i = 0; i < PER_END; i++) {
      ctx.beginPath(); ctx.arc(x + i * 24, 62, 9, 0, Math.PI * 2);
      ctx.fillStyle = i < stonesLeft(team) ? COL[team] : 'rgba(255,255,255,.18)'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 1.5; ctx.stroke();
    }
  };
  dots(1040, RED);
  if (isMuted()) text('🔇 M', 1150, 86, 15, '#ffd166');
  const c = counting();
  if (c.team && screen === 'play') {
    rr(150, 128, 240, 34, 17); ctx.fillStyle = 'rgba(6,30,50,.82)'; ctx.fill();
    text(`${c.team === RED ? '🔴 Red' : '🔵 Blue'} counting ${c.count}`, 270, 145, 18, c.team === RED ? '#ff9d9d' : '#9cc8ff');
  }
  if (messageT > 0 && screen === 'play') {
    const my = phase === 'aim' ? 186 : 650;
    rr(360, my - 19, 560, 38, 19); ctx.fillStyle = 'rgba(6,30,50,.85)'; ctx.fill();
    text(message, W / 2, my, 19, '#ffe9a8');
  }
  if (paused) { ctx.fillStyle = 'rgba(4,20,36,.6)'; ctx.fillRect(0, 0, W, H); text('PAUSED — P to resume', W / 2, H / 2, 44, '#fff', 'center', 900); }
}
function panel(w, h) {
  const x = (W - w) / 2, y = (H - h) / 2;
  ctx.fillStyle = 'rgba(4,22,40,.55)'; ctx.fillRect(0, 0, W, H);
  rr(x, y, w, h, 28); ctx.fillStyle = 'rgba(8,38,64,.94)'; ctx.fill();
  ctx.strokeStyle = 'rgba(120,230,200,.55)'; ctx.lineWidth = 3; ctx.stroke();
  return { x, y };
}
function drawTitle() {
  drawSheet();
  // Decorative stones in the house
  [[HOUSE.x - 30, HOUSE.y - 44, RED], [HOUSE.x + 52, HOUSE.y + 30, BLUE], [HOUSE.x + 8, HOUSE.y + 66, RED], [HOUSE.x - 120, HOUSE.y + 10, BLUE]]
    .forEach(([x, y, team]) => drawStone({ x, y, team, rot: x, trail: [] }));
  const p = panel(760, 560);
  text('🥌 AURORA', W / 2, p.y + 74, 58, '#bfe9ff', 'center', 900);
  text('CURLING CUP', W / 2, p.y + 132, 58, '#ffffff', 'center', 900);
  text('Four ends under the northern lights. Closest stone to the button counts —', W / 2, p.y + 184, 19, '#d7ecfa', 'center', 600);
  text('draw in, guard your shot, sweep it home, or blast theirs out.', W / 2, p.y + 212, 19, '#d7ecfa', 'center', 600);
  text('Drag back & release to throw · Q/W/E curl · hold SPACE to sweep', W / 2, p.y + 256, 18, '#ffd166');
  text('P pause · M mute · R restart', W / 2, p.y + 286, 16, 'rgba(255,255,255,.7)', 'center', 600);
  DIFF.forEach((d, i) => {
    const bx = 440 + i * 150;
    rr(bx, 470, 130, 52, 16);
    ctx.fillStyle = difficulty === i ? '#ffb703' : 'rgba(255,255,255,.14)'; ctx.fill();
    text(d.name, bx + 65, 496, 19, difficulty === i ? '#17324a' : '#fff', 'center', 800);
  });
  rr(515, 545, 250, 58, 29); ctx.fillStyle = '#e23b3b'; ctx.fill();
  text('▶  PLAY MATCH', W / 2, 574, 24, '#fff', 'center', 900);
}
function drawEndSummary() {
  const p = panel(640, 400);
  text(`END ${lastEnd.end} COMPLETE`, W / 2, p.y + 66, 36, '#bfe9ff', 'center', 900);
  if (lastEnd.team) {
    text(`${lastEnd.team === RED ? '🔴 Aurora Red' : '🔵 Glacier Blue'} scores ${lastEnd.count}!`, W / 2, p.y + 128, 30, lastEnd.team === RED ? '#ff9d9d' : '#9cc8ff', 'center', 900);
  } else text('Blank end — nobody scores.', W / 2, p.y + 128, 28, '#fff', 'center', 800);
  text(`RED  ${score.red}   —   ${score.blue}  BLUE`, W / 2, p.y + 190, 40, '#fff', 'center', 900);
  text(`Hammer next end: ${hammer === RED ? '🔨 Red (you throw last)' : '🔨 Blue'}`, W / 2, p.y + 244, 20, '#ffd166');
  rr(515, p.y + 286, 250, 56, 28); ctx.fillStyle = '#e23b3b'; ctx.fill();
  text(`▶  END ${end + 1}`, W / 2, p.y + 314, 23, '#fff', 'center', 900);
}
function drawFinal() {
  const p = panel(700, 460);
  const won = score.red > score.blue, tied = score.red === score.blue;
  text(won ? '🏆 YOU WIN THE CUP!' : tied ? '🤝 HONOURS EVEN' : '🥈 GLACIER BLUE TAKES IT', W / 2, p.y + 76, 40, won ? '#ffd166' : '#bfe9ff', 'center', 900);
  text(`RED  ${score.red}   —   ${score.blue}  BLUE`, W / 2, p.y + 150, 48, '#fff', 'center', 900);
  text(`Stones in the house: ${stats.drawsInHouse} · Big collisions: ${stats.takeouts} · Best draw: ${stats.bestShot}/100`, W / 2, p.y + 216, 19, '#d7ecfa', 'center', 600);
  text(won ? 'The aurora is doing a lap of honour for you.' : tied ? 'A rematch under the lights?' : 'So close — sweep harder next time.', W / 2, p.y + 262, 19, '#ffd166', 'center', 600);
  rr(500, p.y + 310, 280, 58, 29); ctx.fillStyle = '#e23b3b'; ctx.fill();
  text('▶  PLAY AGAIN', W / 2, p.y + 339, 23, '#fff', 'center', 900);
}

// ---- screenshot presets (real game state, deterministic) ------------------
function preset(kind) {
  screen = 'play'; end = 3; score = { red: 3, blue: 2 }; hammer = RED;
  thrown = { red: 4, blue: 4 }; turn = RED; phase = 'aim';
  const put = (x, y, team, rot = 0) => stones.push({ x, y, vx: 0, vy: 0, team, spin: 0, moving: false, dead: false, touched: true, rot, trail: [] });
  put(HOUSE.x - 26, HOUSE.y - 38, RED, 0.6);
  put(HOUSE.x + 58, HOUSE.y + 34, BLUE, 2.1);
  put(HOUSE.x + 18, HOUSE.y + 48, RED, 1.2);
  put(HOUSE.x - 132, HOUSE.y - 6, BLUE, 0.3);          // guard
  put(HOUSE.x - 196, HOUSE.y + 58, RED, 2.8);
  put(HOUSE.x + 118, HOUSE.y - 66, BLUE, 1.7);
  put(742, 300, BLUE, 0.9);
  if (kind === 'cover' || kind === 'sweep') {
    // A red stone mid-slide with a brush trail behind the brush.
    const s = { x: 806, y: 402, vx: 240, vy: -26, team: RED, spin: 1, moving: true, dead: false, touched: true, rot: 1.1, trail: [] };
    for (let i = 1; i <= 26; i++) s.trail.push({ x: s.x - i * 9, y: s.y + i * 1.15, a: 0.5 });
    stones.push(s); thrown.red = 5; phase = 'sliding'; sweeping = true;
    for (let i = 0; i < 34; i++) brushTrail.push({ x: 852 - i * 8, y: 398 + i * 1.1 + Math.sin(i / 2.4) * 12, a: 0.85 - i * 0.02, w: 16 });
    toast('Hold SPACE — sweeping it home!');
  } else if (kind === 'aim') {
    aim = { angle: -0.045, power: 0.56, spin: 1, dragging: false, dragX: 0, dragY: 0 };
    toast('End 3 — Red has the hammer. Drag back and release!');
  } else if (kind === 'end') {
    lastEnd = { end: 3, team: RED, count: 2 }; score = { red: 5, blue: 2 };
    thrown = { red: 6, blue: 6 }; hammer = BLUE;   // Red scored, so Blue gets hammer
    screen = 'endSummary';
  } else if (kind === 'title') {
    screen = 'title'; stones = [];
  }
  messageT = 99;
}
const shot = params.get('shot');
if (shot) preset(shot === 'start' ? 'aim' : shot);

// ---- main loop ------------------------------------------------------------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.033, (now - last) / 1000); last = now;
  if (shot) dt = 0;                       // frozen, deterministic screenshot state
  if (!paused && dt > 0) {
    if (messageT > 0) messageT -= dt;
    for (const b of brushTrail) b.a -= dt * 0.55;
    for (const s of stones) { for (const tr of s.trail) tr.a -= dt * 0.35; s.trail = s.trail.filter(tr => tr.a > 0); }
    brushTrail = brushTrail.filter(b => b.a > 0);
    particles = particles.filter(p => (p.life -= dt) > 0);
    for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; }
    if (screen === 'play') {
      if (phase === 'aim' && turn === RED) {
        if (keys['arrowleft']) aim.angle -= dt * 0.22;
        if (keys['arrowright']) aim.angle += dt * 0.22;
        if (keys['arrowup']) aim.power = Math.min(1, aim.power + dt * 0.5);
        if (keys['arrowdown']) aim.power = Math.max(0.12, aim.power - dt * 0.5);
        aim.angle = Math.max(-0.32, Math.min(0.32, aim.angle));
      } else if (phase === 'aiThink') {
        aiTimer -= dt; if (aiTimer <= 0) aiShot();
      } else if (phase === 'sliding') {
        // Sub-step for stable collisions at takeout speed.
        let moving = true;
        for (let i = 0; i < 3 && moving; i++) moving = stepPhysics(dt / 3);
        if (!moving) { settleTimer += dt; if (settleTimer > 0.45) { settleTimer = 0; afterStoneStops(); } }
        else settleTimer = 0;
      }
    }
  }
  // Draw
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#071522'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale, ox, oy);
  drawBackground();
  if (screen === 'title') { drawTitle(); return; }
  drawSheet();
  for (const s of liveStones()) drawStone(s);
  drawBrush();
  for (const p of particles) { ctx.beginPath(); ctx.arc(p.x, p.y, 2.6, 0, Math.PI * 2); ctx.fillStyle = p.c; ctx.fill(); }
  drawAim();
  drawHUD();
  if (screen === 'endSummary') drawEndSummary();
  if (screen === 'final') drawFinal();
}
requestAnimationFrame(frame);
say('Aurora Curling Cup. Press Enter or click Play Match.');
