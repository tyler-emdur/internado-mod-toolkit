// The sandbox layer.
//
// The game underneath is never touched. For the first couple of minutes this
// module does nothing visible, so the page plays like the plain 2009 game. Then
// the picture starts to glitch, and at UNLOCK_MS it "breaks open": an item bar
// appears and the player can launch fireworks, drop trucks, blow things up, glide
// the camera and switch gravity off, all drawn on a transparent canvas laid over
// the page. Nothing is scripted after that: the world just keeps misbehaving on
// its own (ambient events) and reacts to whatever the player does.
//
// Every visual here is drawn in code. No art, sound or names from other games.
//
//   ?chaos=on   skip the slow build-up; unlock as soon as the game is running
//   ?chaos=off  never unlock; plain game
//   `           unlock now (secret), then show/hide the sandbox

const P = new URLSearchParams(location.search);
const MODE = (P.get('chaos') || '').toLowerCase();
const UNLOCK_MS = 150_000;     // normal play before it breaks open
const CREEP_MS = 45_000;       // first hint that something is off
const MAX_BODIES = 45;
const BODY_LIFE = 40;          // seconds before a dropped thing fades away

const ITEMS = [
  { id: 'rocket', name: 'Firework',   every: 150 },
  { id: 'truck',  name: 'Dump truck', every: 450 },
  { id: 'crate',  name: 'Blocks',     every: 90 },
  { id: 'boom',   name: 'Boom',       every: 260 },
  { id: 'glide',  name: 'Glide',      toggle: true },
  { id: 'float',  name: 'Zero-G',     toggle: true },
  { id: 'mayhem', name: 'Mayhem',     every: 1600 },
];

const SPLASHES = [
  ['ROUND 2', 'FIGHT!', 'fight'],
  ['LEVEL UP', '+1 chaos', 'rpg'],
  ['LAP 2 / 3', 'keep it floored', 'race'],
  ['PERFECT', 'on beat', 'rhythm'],
  ['AREA DISCOVERED', 'Laguna Negra outskirts', 'world'],
  ['CRITICAL HIT', 'it was super effective', 'rpg'],
  ['CHECKPOINT', 'progress saved (it was not)', 'race'],
  ['NEW HIGH SCORE', 'enter your initials', 'arcade'],
  ['ACHIEVEMENT', 'Physics is optional', 'arcade'],
  ['BOSS INCOMING', 'a very large truck', 'boss'],
];

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (xs) => xs[(Math.random() * xs.length) | 0];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const TAU = Math.PI * 2;

export function attachChaos() {
  if (MODE === 'off') return { arm() {} };

  const S = {
    armed: false, unlocked: false, enabled: true,
    slot: 0, bodies: [], parts: [], rockets: [], rings: [],
    flash: 0, shake: 0, heat: 0, calm: 0, maxedOnce: false,
    score: 0, combo: 0, lastHit: 0,
    glide: false, float: false,
    cam: { p: 0, r: 0, s: 1 },
    held: new Set(), ptr: null,
    glitchUntil: 0, glitchPower: 0,
    W: 0, H: 0, dpr: 1, t: 0, last: 0,
    timers: [],
  };

  // ------------------------------------------------------------ DOM
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const root = el('div', 'chaos');
  const fx = el('canvas', 'chaos-fx');
  const ctx = fx.getContext('2d');
  const hud = el('div', 'chaos-hud');
  hud.hidden = true;

  const wanted = el('div', 'wanted');
  const stars = Array.from({ length: 5 }, () => wanted.appendChild(el('span', 'star', '\u2605')));
  const scoreEl = el('div', 'score', '0');
  const top = el('div', 'chaos-top');
  top.append(wanted, scoreEl);

  const itemName = el('div', 'item-name');
  const hotbar = el('div', 'hotbar');
  const slots = ITEMS.map((it, i) => {
    const s = el('button', 'slot');
    s.type = 'button';
    s.title = `${it.name} (${i + 1})`;
    const c = el('canvas');
    c.width = c.height = 64;
    drawIcon(c.getContext('2d'), it.id, 64);
    s.append(c, el('span', 'slot-n', String(i + 1)));
    s.addEventListener('click', () => select(i));
    hotbar.append(s);
    return s;
  });
  const held = el('canvas', 'held');
  held.width = held.height = 160;

  const splashEl = el('div', 'splash');
  const toastEl = el('div', 'toast');
  hud.append(top, held, itemName, hotbar, splashEl, toastEl);
  root.append(fx, hud);
  document.body.append(root);

  // EmulatorJS fullscreens its own wrapper, and only that element is drawn while
  // fullscreen, so the layer has to move inside it and back out again.
  for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) {
    document.addEventListener(ev, () => {
      const host = document.fullscreenElement || document.webkitFullscreenElement || document.body;
      host.append(root);
      resize();
    });
  }

  const gameCanvas = () => document.querySelector('#game canvas.ejs_canvas') || document.querySelector('#game canvas');
  const gameRect = () => {
    const c = gameCanvas();
    const r = c?.getBoundingClientRect();
    return r && r.width ? r : { left: S.W * 0.35, top: S.H * 0.1, width: S.W * 0.3, height: S.H * 0.8 };
  };
  const unit = () => gameRect().height / 384;   // one DS pixel, on screen

  function resize() {
    S.dpr = Math.min(2, devicePixelRatio || 1);
    S.W = innerWidth; S.H = innerHeight;
    fx.width = Math.round(S.W * S.dpr);
    fx.height = Math.round(S.H * S.dpr);
  }
  addEventListener('resize', resize);
  resize();

  // ------------------------------------------------------------ input
  // Registered before keys.js (play.js calls us first), because keys.js swallows
  // the game keys; we only watch WASD for steering and never stop it.
  const typing = (t) => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  let repeat = null;

  addEventListener('keydown', (e) => {
    if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
    S.held.add(e.code);
    if (e.code === 'Backquote') {
      e.preventDefault();
      if (!e.repeat) (S.unlocked ? toggleEnabled() : unlock(!reduced));
      return;
    }
    if (!live()) return;
    const n = /^Digit([1-7])$/.exec(e.code);
    if (n) { e.preventDefault(); select(+n[1] - 1); return; }
    if (e.code === 'KeyG') {
      e.preventDefault();
      if (!e.repeat) startUsing();
    }
  }, true);
  addEventListener('keyup', (e) => {
    S.held.delete(e.code);
    if (e.code === 'KeyG') stopUsing();
  }, true);
  addEventListener('blur', () => { S.held.clear(); stopUsing(); });

  addEventListener('mousemove', (e) => { S.ptr = { x: e.clientX, y: e.clientY }; }, true);

  const outside = (t) => t?.closest?.('.playbar, .controls, .hotbar');
  addEventListener('mousedown', (e) => {
    if (e.button !== 2 || !live() || outside(e.target)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    S.ptr = { x: e.clientX, y: e.clientY };
    startUsing();
  }, true);
  addEventListener('mouseup', (e) => { if (e.button === 2) stopUsing(); }, true);
  addEventListener('contextmenu', (e) => {
    if (!live() || outside(e.target)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  addEventListener('wheel', (e) => {
    if (!live() || e.target?.closest?.('.controls')) return;
    e.preventDefault();
    select((S.slot + (e.deltaY > 0 ? 1 : -1) + ITEMS.length) % ITEMS.length);
  }, { passive: false, capture: true });

  const live = () => S.unlocked && S.enabled;

  function startUsing() {
    stopUsing();
    const it = ITEMS[S.slot];
    use(it);
    if (!it.toggle) repeat = setInterval(() => use(ITEMS[S.slot]), it.every);
  }
  function stopUsing() { clearInterval(repeat); repeat = null; }

  function target() {
    if (S.ptr) return S.ptr;
    const r = gameRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  function select(i) {
    S.slot = i;
    slots.forEach((s, j) => s.classList.toggle('on', j === i));
    const it = ITEMS[i];
    itemName.textContent = it.toggle ? `${it.name}: ${S[it.id] ? 'on' : 'off'}` : it.name;
    itemName.classList.remove('show');
    void itemName.offsetWidth;
    itemName.classList.add('show');
    const h = held.getContext('2d');
    h.clearRect(0, 0, 160, 160);
    drawIcon(h, it.id, 160);
  }

  function use(it) {
    const { x, y } = target();
    switch (it.id) {
      case 'rocket': launch(x, y); hit(50, x, y, 0.05); break;
      case 'truck':  dropTruck(x); hit(150, x, y, 0.25); break;
      case 'crate':  dropCrate(x + rand(-20, 20), -40 - rand(0, 80)); hit(20, x, y, 0.03); break;
      case 'boom':   boom(x, y, 1); hit(300, x, y, 0.55); break;
      case 'glide':
        S.glide = !S.glide;
        toast(S.glide ? 'Glide on: steer with WASD' : 'Glide off');
        select(S.slot);
        break;
      case 'float':
        S.float = !S.float;
        for (const b of S.bodies) { b.vy -= rand(100, 400) * unit(); b.va += rand(-3, 3); }
        toast(S.float ? 'Gravity switched off' : 'Gravity is back');
        select(S.slot);
        break;
      case 'mayhem': mayhem(x, y); break;
    }
  }

  // ------------------------------------------------------------ world
  function dropTruck(x, scale = 1) {
    const u = unit() * scale;
    addBody({ kind: 'truck', x, y: -60 * u, w: 84 * u, h: 50 * u, vx: rand(-60, 60) * u, vy: 200 * u, va: rand(-2, 2) });
  }
  function dropCrate(x, y) {
    const u = unit(), s = rand(16, 26) * u;
    addBody({ kind: 'crate', x, y, w: s, h: s, vx: rand(-80, 80) * u, vy: rand(0, 200) * u, va: rand(-5, 5), tex: pick(TEXTURES) });
  }
  function driveBus() {
    const u = unit(), w = 150 * u, h = 46 * u, left = Math.random() < 0.5;
    addBody({ kind: 'bus', x: left ? -w : S.W + w, y: S.H - h / 2, w, h, vx: 0, vy: 0, va: 0,
      drive: (left ? 1 : -1) * 520 * u, flip: !left });
    toast('Something is coming down the road');
  }
  function addBody(b) {
    b.a = b.a ?? 0; b.va = b.va ?? 0; b.age = 0;
    b.m = b.w * b.h;
    b.r = (b.w + b.h) / 4 * 0.9;
    S.bodies.push(b);
    const alive = S.bodies.filter((o) => !o.dying);
    if (alive.length > MAX_BODIES) alive[0].dying = 1;
  }

  function launch(tx, ty) {
    const x0 = clamp(tx + rand(-80, 80), 0, S.W), y0 = S.H + 10;
    const d = Math.hypot(tx - x0, ty - y0) || 1, sp = rand(1100, 1400);
    S.rockets.push({ x: x0, y: y0, vx: (tx - x0) / d * sp, vy: (ty - y0) / d * sp, tx, ty, hue: rand(0, 360) });
  }

  function burst(x, y, hue) {
    for (let i = 0; i < 90; i++) {
      const a = rand(0, TAU), v = rand(120, 560);
      S.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.8, 1.6), max: 1.6,
        size: rand(1.5, 3.2), color: `hsl(${(hue + rand(-25, 25)) | 0} 95% ${rand(55, 75) | 0}%)`, grav: 0.25, drag: 0.97, twinkle: true });
    }
    S.rings.push({ x, y, r: 0, max: 90, life: 0.35, age: 0, color: `hsl(${hue | 0} 90% 70%)` });
    kick(4);
  }

  function boom(x, y, p = 1) {
    const u = unit(), R = 150 * u * p;
    S.rings.push({ x, y, r: 0, max: R * 1.2, life: 0.45, age: 0, color: '#fff3c4' });
    S.flash = Math.max(S.flash, 0.3 * p);
    kick(22 * p);
    for (let i = 0; i < 34; i++) {
      const a = rand(0, TAU), v = rand(250, 900) * p;
      S.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.3, 0.8), max: 0.8,
        size: rand(2, 5) * u, color: pick(['#ffd35c', '#ff9b2f', '#ff5a1f', '#fff1b8']), grav: 0.1, drag: 0.9 });
    }
    for (let i = 0; i < 14; i++) {
      S.parts.push({ x: x + rand(-20, 20), y: y + rand(-20, 20), vx: rand(-60, 60), vy: rand(-160, -40), life: rand(1, 2), max: 2,
        size: rand(8, 18) * u, grow: 22 * u, color: '#3b3a37', grav: -0.02, drag: 0.98, smoke: true });
    }
    for (let i = 0; i < 12; i++) {
      const a = rand(-Math.PI, 0), v = rand(300, 800);
      S.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(1, 1.8), max: 1.8,
        size: rand(2, 5) * u, color: '#2a2622', grav: 1, drag: 0.995, square: true, spin: rand(-10, 10) });
    }
    for (const b of S.bodies) {
      const dx = b.x - x, dy = b.y - y, d = Math.hypot(dx, dy);
      if (d > R * 1.6) continue;
      const f = (1 - d / (R * 1.6)) * 1500 * p * u / Math.sqrt(b.m / (40 * 40 * u * u) + 0.5);
      b.vx += (dx / (d || 1)) * f;
      b.vy += (dy / (d || 1)) * f - 300 * u;
      b.va += rand(-9, 9);
      b.drive = 0;
    }
  }

  async function mayhem(x, y) {
    const [t, sub, cls] = pick(SPLASHES);
    splash(t, sub, cls);
    if (cls === 'boss') { dropTruck(clamp(x, 100, S.W - 100), 2.6); hit(1000, x, y, 1.2); return; }
    hit(800, x, y, 1);
    for (let i = 0; i < 3; i++) dropTruck(x + rand(-160, 160));
    for (let i = 0; i < 12; i++) dropCrate(x + rand(-220, 220), -rand(40, 400));
    for (let i = 0; i < 6; i++) { launch(rand(0, S.W), rand(S.H * 0.1, S.H * 0.5)); await wait(90); }
    await wait(450);
    boom(x + rand(-80, 80), y + rand(-60, 60), 1.3);
  }

  function kick(n) { S.shake = Math.min(40, S.shake + (reduced ? n * 0.25 : n)); }

  function hit(pts, x, y, heat) {
    const now = performance.now();
    S.combo = now - S.lastHit < 1400 ? S.combo + 1 : 1;
    S.lastHit = now;
    S.calm = 0;
    const gain = pts * Math.min(S.combo, 10);
    S.score += gain;
    scoreEl.textContent = S.score.toLocaleString();
    S.parts.push({ x, y: y - 10, vx: rand(-20, 20), vy: -90, life: 0.9, max: 0.9,
      text: S.combo > 1 ? `+${gain}  x${S.combo}` : `+${gain}`, grav: 0, drag: 1, color: '#fff' });
    if (S.combo === 8 || S.combo === 20 || S.combo === 50) splash(...pick(SPLASHES.filter((s) => s[2] !== 'boss')));
    S.heat = Math.min(5, S.heat + heat);
    if (S.heat >= 5 && !S.maxedOnce) { S.maxedOnce = true; splash('MAXIMUM HEAT', 'they know it was you', 'crime'); }
  }

  // ------------------------------------------------------------ HUD text
  let splashT, toastT;
  function splash(title, sub = '', cls = 'arcade') {
    splashEl.className = `splash ${cls}`;
    splashEl.replaceChildren(el('b', '', title), el('small', '', sub));
    void splashEl.offsetWidth;
    splashEl.classList.add('show');
    clearTimeout(splashT);
    splashT = setTimeout(() => splashEl.classList.remove('show'), 1700);
  }
  function toast(msg, ms = 2600) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => toastEl.classList.remove('show'), ms);
  }

  // ------------------------------------------------------------ the build-up
  function later(ms, fn) { S.timers.push(setTimeout(fn, ms)); }

  function arm() {
    if (S.armed) return;
    S.armed = true;
    if (MODE === 'on') { unlock(false); return; }
    // Quiet at first; the glitches get closer together as the unlock nears.
    const creep = (at) => {
      if (at >= UNLOCK_MS || S.unlocked) return;
      later(at, () => {
        if (S.unlocked) return;
        const k = at / UNLOCK_MS;
        glitch(90 + k * 200, 0.2 + k * 0.6);
        if (k > 0.6 && Math.random() < 0.5) {
          const r = gameRect();
          addBody({ kind: 'crate', ghost: true, x: rand(r.left, r.left + r.width), y: -30, w: 18 * unit(), h: 18 * unit(),
            vx: 0, vy: 300, va: rand(-2, 2), tex: pick(TEXTURES) });
        }
        creep(at + rand(9000, 22000) * (1.2 - k));
      });
    };
    creep(CREEP_MS);
    later(UNLOCK_MS, () => unlock(!reduced));
  }

  function glitch(ms, power) {
    S.glitchUntil = performance.now() + ms;
    S.glitchPower = power;
  }

  async function unlock(dramatic) {
    if (S.unlocked) return;
    S.unlocked = true;
    S.enabled = true;
    S.timers.forEach(clearTimeout);
    if (dramatic) {
      for (let i = 0; i < 7; i++) { glitch(160, 0.4 + i * 0.1); kick(4 + i); await wait(230); }
      S.flash = 1;
      kick(30);
    }
    const r = gameRect();
    dropTruck(r.left + r.width * 0.5);
    later(700, () => boom(r.left + r.width * 0.5, r.top + r.height * 0.75, 1.2));
    hud.hidden = false;
    document.body.classList.add('sandbox');
    document.querySelector('#sandbox-help')?.removeAttribute('hidden');
    select(0);
    splash('SANDBOX UNLOCKED', 'the game is still in there', 'world');
    later(1900, () => toast('Right-click or G to use  \u00b7  1\u20137 or scroll to switch  \u00b7  ` hides it', 6000));
    ambient();
  }

  function toggleEnabled() {
    S.enabled = !S.enabled;
    hud.hidden = !S.enabled;
    document.body.classList.toggle('sandbox', S.enabled);
    if (!S.enabled) {
      stopUsing();
      S.bodies = []; S.parts = []; S.rockets = []; S.rings = [];
      S.glide = S.float = false; S.heat = 0;
    } else {
      select(S.slot);
      toast('Sandbox back on');
    }
  }

  // The world misbehaves on its own every so often, so it feels alive even when
  // the player is just walking around the school.
  function ambient() {
    later(rand(30000, 70000), () => {
      if (live() && !document.hidden) {
        const r = gameRect();
        pick([
          () => { dropTruck(rand(40, S.W - 40)); toast('Incoming from the sky'); },
          driveBus,
          () => { for (let i = 0; i < 14; i++) dropCrate(rand(0, S.W), -rand(40, 600)); },
          async () => { for (let i = 0; i < 7; i++) { launch(rand(0, S.W), rand(S.H * .08, S.H * .45)); await wait(260); } },
          () => boom(rand(r.left, r.left + r.width), r.top + r.height * rand(0.2, 0.9), 0.8),
        ])();
      }
      ambient();
    });
  }

  // ------------------------------------------------------------ simulation
  function step(dt) {
    const u = unit();
    const g = 2000 * u * (S.float ? -0.05 : 1);
    const floor = S.H, B = S.bodies;

    for (const b of B) {
      b.age += dt;
      if (b.dying) b.dying = Math.max(0, b.dying - dt);
      else if (b.age > BODY_LIFE) b.dying = 1;
      if (b.drive) b.vx = b.drive;
      b.vy += g * dt;
      if (S.float) { b.vx *= 0.995; b.vy *= 0.99; }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.a += b.va * dt;
      if (b.ghost) continue;

      const c = Math.abs(Math.cos(b.a)), s = Math.abs(Math.sin(b.a));
      const ex = c * b.w / 2 + s * b.h / 2, ey = s * b.w / 2 + c * b.h / 2;
      if (b.y + ey > floor) {
        b.y = floor - ey;
        if (b.vy > 0) b.vy = b.vy > 120 * u ? -b.vy * 0.3 : 0;
        if (!b.drive) b.vx *= 0.86;
        // Settle flat. Blocks can land on any face; vehicles only on wheels or roof,
        // never balanced on a bumper.
        const q = b.kind === 'crate' ? Math.PI / 2 : Math.PI, rest = Math.round(b.a / q) * q;
        b.a += (rest - b.a) * 0.2;
        b.va *= 0.6;
      }
      if (S.float && b.y - ey < 0) { b.y = ey; b.vy = Math.abs(b.vy) * 0.4; }
      if (!b.drive) {
        if (b.x - ex < 0) { b.x = ex; b.vx = Math.abs(b.vx) * 0.5; }
        if (b.x + ex > S.W) { b.x = S.W - ex; b.vx = -Math.abs(b.vx) * 0.5; }
      }
    }

    for (let i = 0; i < B.length; i++) {
      const a = B[i];
      if (a.ghost) continue;
      for (let j = i + 1; j < B.length; j++) {
        const b = B[j];
        if (b.ghost) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), rs = a.r + b.r;
        if (d >= rs || d === 0) continue;
        const nx = dx / d, ny = dy / d, over = rs - d;
        const ia = 1 / a.m, ib = 1 / b.m, it = ia + ib;
        a.x -= nx * over * ia / it; a.y -= ny * over * ia / it;
        b.x += nx * over * ib / it; b.y += ny * over * ib / it;
        const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (vn < 0) {
          const j2 = -(1.25) * vn / it;
          a.vx -= j2 * ia * nx; a.vy -= j2 * ia * ny;
          b.vx += j2 * ib * nx; b.vy += j2 * ib * ny;
          if (-vn > 300 * u) { a.va += rand(-3, 3); b.va += rand(-3, 3); if (a.drive || b.drive) kick(3); }
        }
      }
    }
    S.bodies = B.filter((b) => !(b.dying === 0 && b.age > 0.01) &&
      !(b.drive && (b.x < -b.w * 2 || b.x > S.W + b.w * 2)) && b.y < S.H * 3);

    for (const p of S.parts) {
      p.vx *= p.drag; p.vy *= p.drag;
      p.vy += 2000 * u * p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.life -= dt;
      if (p.grow) p.size += p.grow * dt;
      if (p.spin) p.rot = (p.rot || 0) + p.spin * dt;
    }
    S.parts = S.parts.filter((p) => p.life > 0);
    if (S.parts.length > 1400) S.parts.splice(0, S.parts.length - 1400);

    for (const r of S.rockets) {
      r.x += r.vx * dt; r.y += r.vy * dt;
      r.vx += rand(-40, 40);
      S.parts.push({ x: r.x, y: r.y, vx: rand(-30, 30), vy: rand(20, 80), life: 0.4, max: 0.4, size: 2, color: '#ffd9a0', grav: 0.1, drag: 0.95 });
      if ((r.ty - r.y) * Math.sign(r.vy) <= 0 || r.y < -50) { r.done = true; burst(r.x, r.y, r.hue); }
    }
    S.rockets = S.rockets.filter((r) => !r.done);

    for (const r of S.rings) { r.age += dt; r.r = r.max * Math.min(1, r.age / r.life); }
    S.rings = S.rings.filter((r) => r.age < r.life);

    if (S.glide) {
      const cx = S.W / 2, cy = S.H / 2;
      for (let i = 0; i < 2; i++) {
        const a = rand(0, TAU), d = rand(S.H * 0.25, S.H * 0.5);
        S.parts.push({ x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, vx: Math.cos(a) * 1400, vy: Math.sin(a) * 1400,
          life: 0.35, max: 0.35, size: 1.5, color: '#ffffff', grav: 0, drag: 1, line: true });
      }
    }

    S.flash = Math.max(0, S.flash - dt * 2.5);
    S.shake *= Math.pow(0.002, dt);
    S.calm += dt;
    if (S.calm > 6) S.heat = Math.max(0, S.heat - dt * 0.25);
  }

  // ------------------------------------------------------------ drawing
  function draw() {
    const { W, H } = S;
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const sx = rand(-1, 1) * S.shake, sy = rand(-1, 1) * S.shake;
    ctx.translate(sx, sy);

    for (const r of S.rings) {
      ctx.globalAlpha = 1 - r.age / r.life;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    for (const b of S.bodies) {
      ctx.save();
      ctx.globalAlpha = b.dying != null ? clamp(b.dying, 0, 1) : 1;
      if (b.ghost) ctx.globalAlpha = 0.8;
      ctx.translate(b.x, b.y);
      ctx.rotate(b.a);
      if (b.flip) ctx.scale(-1, 1);
      if (b.kind === 'truck') drawTruck(ctx, b.w, b.h);
      else if (b.kind === 'bus') drawBus(ctx, b.w, b.h);
      else drawCrate(ctx, b.w, b.tex);
      ctx.restore();
    }

    for (const p of S.parts) {
      const k = clamp(p.life / p.max, 0, 1);
      if (p.text) {
        ctx.globalAlpha = k;
        ctx.font = `800 ${Math.round(14 + 4 * (1 - k))}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.lineWidth = 4; ctx.strokeStyle = '#000';
        ctx.strokeText(p.text, p.x, p.y);
        ctx.fillStyle = p.color; ctx.fillText(p.text, p.x, p.y);
        continue;
      }
      ctx.globalAlpha = p.smoke ? k * 0.5 : (p.twinkle && Math.random() < 0.15 ? 0.2 : k);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.color;
      if (p.line) {
        ctx.lineWidth = p.size;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04); ctx.stroke();
      } else if (p.square) {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot || 0);
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size); ctx.restore();
      } else {
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, TAU); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    for (const r of S.rockets) {
      ctx.save();
      ctx.translate(r.x, r.y);
      ctx.rotate(Math.atan2(r.vy, r.vx) + Math.PI / 2);
      drawRocket(ctx, 10, 26);
      ctx.restore();
    }

    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    if (S.heat >= 4 && live()) {
      const blue = Math.floor(S.t * 3) % 2;
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
      g.addColorStop(0, 'transparent');
      g.addColorStop(1, blue ? 'rgba(40,90,255,.35)' : 'rgba(255,40,40,.35)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    if (S.flash > 0) {
      ctx.globalAlpha = S.flash;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    return [sx, sy];
  }

  // The game picture itself: shaken, tilted while gliding, bobbing without gravity,
  // and tinted while glitching. Applied to the canvas, not its wrapper, because the
  // browser ignores transforms on a fullscreen element.
  let lastStyle = '';
  function camera(sx, sy, now) {
    const c = gameCanvas();
    if (!c) return;
    const k = (code) => S.held.has(code);
    const up = k('KeyW') || k('ArrowUp'), dn = k('KeyS') || k('ArrowDown');
    const lf = k('KeyA') || k('ArrowLeft'), rt = k('KeyD') || k('ArrowRight');
    const want = S.glide
      ? { p: 34 + (up ? 14 : 0) - (dn ? 20 : 0), r: (rt ? 12 : 0) - (lf ? 12 : 0), s: 1.1 }
      : { p: 0, r: 0, s: 1 };
    const cam = S.cam, f = 0.08;
    cam.p += (want.p - cam.p) * f; cam.r += (want.r - cam.r) * f; cam.s += (want.s - cam.s) * f;

    let bob = 0, roll = 0;
    if (S.float) { bob = Math.sin(S.t * 1.3) * 6; roll = Math.sin(S.t * 0.9) * 2; }
    let filter = '', gx = 0;
    if (now < S.glitchUntil) {
      const p = S.glitchPower;
      gx = rand(-1, 1) * 10 * p;
      filter = pick([
        `hue-rotate(${(rand(60, 300)) | 0}deg) saturate(${(1 + p * 3).toFixed(1)})`,
        `drop-shadow(${(4 * p).toFixed(1)}px 0 #ff0040) drop-shadow(${(-4 * p).toFixed(1)}px 0 #00e5ff)`,
        `contrast(${(1 + p * 2).toFixed(1)}) invert(${p > 0.6 && Math.random() < 0.3 ? 1 : 0})`,
      ]);
    }
    const moving = Math.abs(cam.p) > 0.05 || Math.abs(cam.r) > 0.05 || Math.abs(cam.s - 1) > 0.002 ||
      Math.abs(sx) + Math.abs(sy) > 0.3 || bob || gx;
    const transform = moving
      ? `translate(${(sx + gx).toFixed(1)}px, ${(sy + bob).toFixed(1)}px) perspective(560px) ` +
        `rotateX(${cam.p.toFixed(2)}deg) rotateZ(${(cam.r + roll).toFixed(2)}deg) scale(${cam.s.toFixed(3)})`
      : '';
    const style = transform + '|' + filter;
    if (style !== lastStyle) {
      lastStyle = style;
      c.style.transform = transform;
      c.style.filter = filter;
    }

    // The held item bobs as you walk.
    const walking = up || dn || lf || rt;
    held.style.transform = `translate(${walking ? Math.sin(S.t * 9) * 6 : 0}px, ${walking ? Math.abs(Math.cos(S.t * 9)) * 8 : Math.sin(S.t * 2) * 2}px) rotate(-14deg)`;
  }

  function frame(now) {
    const dt = Math.min(0.033, (now - (S.last || now)) / 1000);
    S.last = now;
    S.t += dt;
    if (S.W !== innerWidth || S.H !== innerHeight) resize();
    const busy = S.bodies.length || S.parts.length || S.rockets.length || S.rings.length || S.flash || S.shake > 0.2 ||
      S.glide || S.float || now < S.glitchUntil;
    if (busy || S.unlocked) {
      step(dt);
      const [sx, sy] = draw();
      camera(sx, sy, now);
      const n = Math.floor(S.heat + 0.001);
      stars.forEach((s, i) => s.classList.toggle('on', i < n));
      wanted.classList.toggle('flash', S.heat >= 4);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return { arm };
}

// ------------------------------------------------------------ art, all drawn in code
function drawTruck(c, w, h) {
  const wr = h * 0.26;
  c.fillStyle = '#2f2f2f';
  c.fillRect(-w * 0.48, -h * 0.02, w * 0.96, h * 0.16);
  c.fillStyle = '#f2b632';
  c.strokeStyle = '#8c5d0c';
  c.lineWidth = Math.max(1, h * 0.04);
  c.beginPath();
  c.moveTo(-w * 0.5, -h * 0.5); c.lineTo(w * 0.16, -h * 0.5);
  c.lineTo(w * 0.1, -h * 0.02); c.lineTo(-w * 0.44, -h * 0.02);
  c.closePath(); c.fill(); c.stroke();
  for (let i = 1; i < 4; i++) {
    const x = -w * 0.5 + i * w * 0.165;
    c.beginPath(); c.moveTo(x, -h * 0.46); c.lineTo(x + w * 0.01, -h * 0.06); c.stroke();
  }
  c.fillStyle = '#e8a41f';
  c.fillRect(w * 0.18, -h * 0.4, w * 0.32, h * 0.4);
  c.strokeRect(w * 0.18, -h * 0.4, w * 0.32, h * 0.4);
  c.fillStyle = '#9fd3e6';
  c.fillRect(w * 0.3, -h * 0.34, w * 0.16, h * 0.15);
  for (const x of [-w * 0.3, w * 0.3]) {
    c.fillStyle = '#161616';
    c.beginPath(); c.arc(x, h * 0.2, wr, 0, TAU); c.fill();
    c.fillStyle = '#c9a227';
    c.beginPath(); c.arc(x, h * 0.2, wr * 0.45, 0, TAU); c.fill();
  }
}

function drawBus(c, w, h) {
  c.fillStyle = '#e9e6da';
  roundRect(c, -w / 2, -h / 2, w, h * 0.82, h * 0.14);
  c.fill();
  c.fillStyle = '#2c5aa0';
  c.fillRect(-w / 2, h * 0.02, w, h * 0.12);
  c.fillStyle = '#23323f';
  for (let i = 0; i < 7; i++) c.fillRect(-w * 0.44 + i * w * 0.12, -h * 0.36, w * 0.09, h * 0.24);
  c.fillRect(w * 0.4, -h * 0.36, w * 0.08, h * 0.3);
  for (const x of [-w * 0.32, w * 0.3]) {
    c.fillStyle = '#161616';
    c.beginPath(); c.arc(x, h * 0.32, h * 0.18, 0, TAU); c.fill();
    c.fillStyle = '#9a9a9a';
    c.beginPath(); c.arc(x, h * 0.32, h * 0.08, 0, TAU); c.fill();
  }
}

function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}

function drawRocket(c, w, h) {
  c.fillStyle = '#d8312b';
  c.fillRect(-w / 2, -h / 2 + w * 0.6, w, h - w * 0.6);
  c.fillStyle = '#f4efe6';
  for (let y = -h / 2 + w; y < h / 2; y += w * 0.9) c.fillRect(-w / 2, y, w, w * 0.35);
  c.fillStyle = '#8a8a8a';
  c.beginPath(); c.moveTo(-w / 2, -h / 2 + w * 0.6); c.lineTo(0, -h / 2 - w * 0.3); c.lineTo(w / 2, -h / 2 + w * 0.6); c.fill();
}

// Little 16x16 block textures, scaled up with smoothing off for the chunky look.
const TEXTURES = (() => {
  const kinds = [
    ['#7b7f86', 'stone'], ['#a5492f', 'brick'], ['#9a6b3c', 'plank'],
    ['#d9b13b', 'stone'], ['#3fa7a0', 'gem'], ['#7a4fa8', 'gem'],
  ];
  return kinds.map(([base, kind]) => {
    const t = document.createElement('canvas');
    t.width = t.height = 16;
    const c = t.getContext('2d');
    const shade = (hex, k) => {
      const n = parseInt(hex.slice(1), 16);
      const f = (v) => clamp(Math.round(v * k), 0, 255);
      return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
    };
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      let k = rand(0.86, 1.12);
      if (kind === 'brick' && (y % 4 === 0 || (x + (y >> 2) * 4) % 8 === 0)) k = 0.55;
      if (kind === 'plank' && y % 4 === 0) k = 0.6;
      if (kind === 'gem' && (x + y) % 5 === 0) k = 1.45;
      c.fillStyle = shade(base, k);
      c.fillRect(x, y, 1, 1);
    }
    c.fillStyle = 'rgba(0,0,0,.35)';
    c.fillRect(0, 15, 16, 1); c.fillRect(15, 0, 1, 16);
    c.fillStyle = 'rgba(255,255,255,.18)';
    c.fillRect(0, 0, 16, 1); c.fillRect(0, 0, 1, 16);
    return t;
  });
})();

function drawCrate(c, s, tex) {
  c.imageSmoothingEnabled = false;
  c.drawImage(tex || TEXTURES[0], -s / 2, -s / 2, s, s);
}

function drawIcon(c, id, size) {
  c.save();
  c.clearRect(0, 0, size, size);
  c.translate(size / 2, size / 2);
  const k = size / 64;
  c.scale(k, k);
  switch (id) {
    case 'rocket': c.rotate(0.6); drawRocket(c, 14, 42); break;
    case 'truck': drawTruck(c, 52, 32); break;
    case 'crate': drawCrate(c, 36, TEXTURES[2]); break;
    case 'boom':
      c.fillStyle = '#1c1c1f';
      c.beginPath(); c.arc(-2, 4, 17, 0, TAU); c.fill();
      c.fillStyle = '#4a4a52'; c.beginPath(); c.arc(-8, -2, 5, 0, TAU); c.fill();
      c.strokeStyle = '#a58a5a'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(8, -10); c.quadraticCurveTo(14, -20, 20, -18); c.stroke();
      c.fillStyle = '#ffcf4a'; c.beginPath(); c.arc(21, -19, 4, 0, TAU); c.fill();
      break;
    case 'glide':
      c.fillStyle = '#d9dde4'; c.strokeStyle = '#6d7686'; c.lineWidth = 2;
      for (const s of [-1, 1]) {
        c.beginPath(); c.moveTo(0, -4); c.lineTo(s * 26, -16); c.lineTo(s * 22, 6); c.lineTo(s * 6, 14); c.closePath();
        c.fill(); c.stroke();
      }
      break;
    case 'float':
      c.fillStyle = '#7fb0ff'; c.beginPath(); c.arc(0, 0, 13, 0, TAU); c.fill();
      c.strokeStyle = '#e8d38a'; c.lineWidth = 3;
      c.beginPath(); c.ellipse(0, 0, 25, 7, -0.35, 0, TAU); c.stroke();
      break;
    case 'mayhem':
      c.fillStyle = '#ff3b30';
      c.beginPath();
      for (let i = 0; i < 16; i++) {
        const r = i % 2 ? 11 : 24, a = (i / 16) * TAU;
        c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      c.closePath(); c.fill();
      c.fillStyle = '#fff'; c.font = '900 16px system-ui, sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('!', 0, 1);
      break;
  }
  c.restore();
}
