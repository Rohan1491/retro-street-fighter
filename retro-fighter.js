// --- Sprite contract -------------------------------------------------------
// Until real art is dropped in, fighters render as procedural placeholder
// silhouettes (see drawFighterPlaceholder). To swap in real sprite sheets,
// set `sprite` on a CHARACTERS entry to:
//   {
//     basePath: 'assets/sprites/<name>',
//     frameWidth: 64, frameHeight: 64,           // size of a single frame
//     animations: {
//       idle:   { frames: 4, fps: 6,  loop: true },
//       walk:   { frames: 6, fps: 10, loop: true },
//       jump:   { frames: 4, fps: 10, loop: false },
//       block:  { frames: 1, fps: 1,  loop: true },
//       punch:  { frames: 3, fps: 14, loop: false },
//       kick:   { frames: 3, fps: 12, loop: false },
//       special:{ frames: 4, fps: 12, loop: false },
//       hit:    { frames: 2, fps: 10, loop: false },
//       ko:     { frames: 3, fps: 6,  loop: false },
//       win:    { frames: 2, fps: 4,  loop: true },
//     },
//   }
// Each animation name above must have a matching image file:
//   <basePath>/<AnimName>.png  (e.g. assets/sprites/p1/Idle.png)
// as a horizontal strip of equal-size frames, frameWidth x frameHeight each.
// drawFighterSprite() will be used automatically once `sprite` is set and
// the image has finished loading.
// -----------------------------------------------------------------------------

const CANVAS_W = 384;
const CANVAS_H = 224;
const GROUND_Y = 188;
const STAGE_MIN_X = 48;
const STAGE_MAX_X = 336;
const MIN_GAP = 56;

const MOVE_SPEED = 95; // px/sec
const JUMP_DURATION = 0.5;
const JUMP_HEIGHT = 40;

const PUNCH_TOTAL = 0.32;
const PUNCH_HIT_AT = 0.1;
const PUNCH_COOLDOWN = 0.4;
const PUNCH_RANGE = 68; // must stay > MIN_GAP or punches can never land
const PUNCH_DMG = [4, 8];

const KICK_TOTAL = 0.42;
const KICK_HIT_AT = 0.16;
const KICK_COOLDOWN = 0.55;
const KICK_RANGE = 78; // must stay > MIN_GAP or kicks can never land
const KICK_DMG = [6, 11];

const SPECIAL_CAST = 0.3;
const SPECIAL_HIT_AT = 0.22; // must stay < SPECIAL_CAST or the state reverts before the hit-check runs
const SPECIAL_COOLDOWN = 2.2;
const FIREBALL_SPEED = 170;
const FIREBALL_DAMAGE = 14;
const FIREBALL_RANGE = 14;

// Chayanika's special is a fire-breath burst, not a thrown projectile:
// short fixed range right in front of her, hits instantly, no travel.
const BURST_RANGE = 95;
const BURST_DAMAGE = 20;

const BLOCK_REDUCTION = 0.75;
const HITSTUN = 0.25;
const ROUND_TIME = 99;
const ROUNDS_TO_WIN = 2;

// `images` maps a fighter state to either a single static pose image, or
// an array of pose images that get cycled through (e.g. a 2-frame walk
// cycle) at WALK_FPS. Any state left unmapped falls back to the
// procedural placeholder silhouette in drawFighterPlaceholder().
const CHARACTERS = {
  p1: {
    name: 'Rohan',
    color: '#37e1ff',
    accent: '#0a3d4d',
    icon: 'assets/sprites/p1/icon.png',
    yOffset: 0,
    facingBase: 1, // source art is drawn facing right
    images: {
      idle: 'assets/sprites/p1/idle.png',
      walk: ['assets/sprites/p1/walk.png', 'assets/sprites/p1/walk2.png', 'assets/sprites/p1/walk3.png'],
      punch: 'assets/sprites/p1/punch.png',
      jump: 'assets/sprites/p1/jump.png',
      kick: 'assets/sprites/p1/kick.png',
      block: 'assets/sprites/p1/block.png',
      win: 'assets/sprites/p1/win.png',
    },
    keys: { left: 'a', right: 'd', jump: 'w', block: 's', punch: 'f', kick: 'g', special: 'h' },
  },
  p2: {
    name: 'Chayanika',
    color: '#ff3d7f',
    accent: '#4d0a26',
    icon: 'assets/sprites/p2/icon.png',
    yOffset: 12,
    facingBase: -1, // source art is drawn facing left
    specialType: 'burst', // fire-breath burst instead of a thrown fireball
    images: {
      idle: 'assets/sprites/p2/idle.png',
      walk: 'assets/sprites/p2/idle.png', // no walk pose yet: same art, animated via bob/lean
      jump: 'assets/sprites/p2/idle.png', // same art, animated via stretch
      block: 'assets/sprites/p2/idle.png', // same art, animated via squash
      punch: 'assets/sprites/p2/punch.png',
      special: 'assets/sprites/p2/special.png',
    },
    keys: { left: 'arrowleft', right: 'arrowright', jump: 'arrowup', block: 'arrowdown', punch: 'k', kick: 'l', special: 'o' },
  },
};

const SPRITE_HEIGHT = 132; // canvas px each pose image is scaled to (preserving aspect ratio)
const PLACEHOLDER_SCALE = 2.75; // keeps the procedural silhouette sized to match real sprites
const WALK_FPS = 5; // frame swap rate for multi-frame walk cycles

function loadImage(src) {
  const img = new Image();
  img.src = src;
  return img;
}

function loadSpriteImages(images) {
  const loaded = {};
  for (const [state, src] of Object.entries(images)) {
    loaded[state] = Array.isArray(src) ? src.map(loadImage) : loadImage(src);
  }
  return loaded;
}

function isReady(img) {
  return img && img.complete && img.naturalWidth > 0;
}

function currentFrame(entry, animClock) {
  if (!Array.isArray(entry)) return entry;
  const frame = entry[Math.floor(animClock * WALK_FPS) % entry.length];
  return isReady(frame) ? frame : entry.find(isReady);
}

const otherKey = { p1: 'p2', p2: 'p1' };

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
// The canvas backing store (1152x672, set in the HTML) is 3x the logical
// game-space below (384x224). All gameplay constants and draw calls stay
// in logical units; this one scale call renders them at 3x pixel density
// for a sharp, desktop-sized picture instead of a small mobile-res canvas.
const RENDER_SCALE = 3;
ctx.scale(RENDER_SCALE, RENDER_SCALE);
// Smoothing must stay ON: sprites/background are downscaled photos, and
// nearest-neighbor sampling on a big downscale turns them into noise.
// The CSS `image-rendering: pixelated` on the <canvas> element is what
// gives the final retro blockiness when the whole frame is upscaled to
// display size, so disabling smoothing here is unnecessary and harmful.
ctx.imageSmoothingEnabled = true;
ctx.imageSmoothingQuality = 'high';

const statusEl = document.getElementById('status');
const overlayEl = document.getElementById('overlay');
const winnerTextEl = document.getElementById('winner-text');
const announcerEl = document.getElementById('announcer');
const timerEl = document.getElementById('timer');

function makeFighter(key, startX, facing) {
  const cfg = CHARACTERS[key];
  return {
    key,
    name: cfg.name,
    color: cfg.color,
    accent: cfg.accent,
    yOffset: cfg.yOffset || 0,
    facingBase: cfg.facingBase || 1,
    specialType: cfg.specialType || 'projectile',
    keys: cfg.keys,
    x: startX,
    facing,
    hp: 100,
    state: 'idle',
    stateTime: 0,
    stateDuration: 0,
    animClock: key === 'p2' ? 100 : 0,
    flashUntil: 0,
    nextPunch: 0,
    nextKick: 0,
    nextSpecial: 0,
    sprites: loadSpriteImages(cfg.images),
    hpEl: document.getElementById(`hp-${key}`),
    pipsEl: document.getElementById(`pips-${key}`),
    nameEl: document.getElementById(`name-${key}`),
  };
}

let fighters = {
  p1: makeFighter('p1', 110, 1),
  p2: makeFighter('p2', 274, -1),
};

const heldKeys = new Set();
let timers = [];
let projectiles = [];
let wins = { p1: 0, p2: 0 };
let round = 1;
let timeLeft = ROUND_TIME;
let roundActive = false;
let countdownId = null;
let lastFrame = performance.now();

function trackTimeout(fn, ms) {
  const id = setTimeout(fn, ms);
  timers.push(id);
  return id;
}

function clearAllTimers() {
  timers.forEach(clearTimeout);
  timers = [];
  if (countdownId) clearInterval(countdownId);
  countdownId = null;
}

function setState(f, state, duration) {
  f.state = state;
  f.stateTime = 0;
  f.stateDuration = duration;
}

for (const key of ['p1', 'p2']) {
  document.getElementById(`name-${key}`).textContent = CHARACTERS[key].name;
  const icon = CHARACTERS[key].icon;
  if (icon) document.getElementById(`icon-${key}`).src = icon;
}

function renderPips() {
  for (const key of ['p1', 'p2']) {
    const f = fighters[key];
    f.pipsEl.innerHTML = '';
    for (let i = 0; i < ROUNDS_TO_WIN; i++) {
      const pip = document.createElement('div');
      pip.className = 'pip' + (i < wins[key] ? ' filled' : '');
      f.pipsEl.appendChild(pip);
    }
  }
}

function renderHud() {
  for (const key of ['p1', 'p2']) {
    const f = fighters[key];
    const pct = Math.max(0, f.hp);
    f.hpEl.style.width = `${pct}%`;
    f.hpEl.style.background = pct > 50 ? '#4caf50' : pct > 20 ? '#ffd166' : '#e0102a';
  }
  timerEl.textContent = timeLeft;
}

function distanceBetween() {
  return Math.abs(fighters.p1.x - fighters.p2.x);
}

function updateFacing() {
  if (fighters.p1.x < fighters.p2.x) {
    fighters.p1.facing = 1;
    fighters.p2.facing = -1;
  } else {
    fighters.p1.facing = -1;
    fighters.p2.facing = 1;
  }
}

function clampX(key, x) {
  const other = fighters[otherKey[key]];
  let clamped = Math.min(STAGE_MAX_X, Math.max(STAGE_MIN_X, x));
  if (key === 'p1') clamped = Math.min(clamped, other.x - MIN_GAP);
  else clamped = Math.max(clamped, other.x + MIN_GAP);
  return Math.min(STAGE_MAX_X, Math.max(STAGE_MIN_X, clamped));
}

function updateMovement(dt) {
  for (const key of ['p1', 'p2']) {
    const f = fighters[key];
    if (!['idle', 'walk'].includes(f.state)) continue;
    let moving = false;
    if (heldKeys.has(f.keys.left)) {
      f.x = clampX(key, f.x - MOVE_SPEED * dt);
      moving = true;
    }
    if (heldKeys.has(f.keys.right)) {
      f.x = clampX(key, f.x + MOVE_SPEED * dt);
      moving = true;
    }
    f.state = moving ? 'walk' : 'idle';
  }
}

function startJump(key) {
  const f = fighters[key];
  if (!['idle', 'walk'].includes(f.state)) return;
  setState(f, 'jump', JUMP_DURATION);
}

function startBlock(key) {
  const f = fighters[key];
  if (['idle', 'walk'].includes(f.state)) setState(f, 'block', 0);
}

function endBlock(key) {
  const f = fighters[key];
  if (f.state === 'block') setState(f, 'idle', 0);
}

function punch(key) {
  const f = fighters[key];
  if (!['idle', 'walk'].includes(f.state) || performance.now() < f.nextPunch) return;
  setState(f, 'punch', PUNCH_TOTAL);
  f.nextPunch = performance.now() + PUNCH_COOLDOWN * 1000;
  trackTimeout(() => resolveHit(key, 'punch', PUNCH_RANGE, PUNCH_DMG, 'punches'), PUNCH_HIT_AT * 1000);
}

function kick(key) {
  const f = fighters[key];
  if (!['idle', 'walk'].includes(f.state) || performance.now() < f.nextKick) return;
  setState(f, 'kick', KICK_TOTAL);
  f.nextKick = performance.now() + KICK_COOLDOWN * 1000;
  trackTimeout(() => resolveHit(key, 'kick', KICK_RANGE, KICK_DMG, 'kicks'), KICK_HIT_AT * 1000);
}

function special(key) {
  const f = fighters[key];
  if (!['idle', 'walk'].includes(f.state) || performance.now() < f.nextSpecial) return;
  setState(f, 'special', SPECIAL_CAST);
  f.nextSpecial = performance.now() + SPECIAL_COOLDOWN * 1000;
  if (f.specialType === 'burst') {
    trackTimeout(() => resolveHit(key, 'special', BURST_RANGE, [BURST_DAMAGE, BURST_DAMAGE], 'scorches'), SPECIAL_HIT_AT * 1000);
  } else {
    trackTimeout(() => {
      if (f.hp <= 0) return;
      projectiles.push({ x: f.x, dir: f.facing, owner: key });
    }, SPECIAL_CAST * 1000);
  }
}

function resolveHit(attackerKey, requiredState, range, dmgRange, verb) {
  const attacker = fighters[attackerKey];
  const defenderKey = otherKey[attackerKey];
  const defender = fighters[defenderKey];
  if (attacker.hp <= 0 || defender.hp <= 0) return;
  if (attacker.state !== requiredState) return;
  if (distanceBetween() > range || defender.state === 'jump') {
    statusEl.textContent = `${attacker.name} ${verb} the air!`;
    return;
  }
  let damage = Math.floor(Math.random() * (dmgRange[1] - dmgRange[0] + 1)) + dmgRange[0];
  if (defender.state === 'block') damage = Math.round(damage * (1 - BLOCK_REDUCTION));
  applyDamage(defenderKey, damage, `${attacker.name} ${verb} ${defender.name} for ${damage}!`);
}

function updateProjectiles(dt) {
  projectiles = projectiles.filter((p) => {
    p.x += FIREBALL_SPEED * p.dir * dt;
    if (p.x < 0 || p.x > CANVAS_W) return false;

    const defenderKey = otherKey[p.owner];
    const defender = fighters[defenderKey];
    if (defender.hp > 0 && defender.state !== 'jump' && Math.abs(p.x - defender.x) < FIREBALL_RANGE) {
      let damage = FIREBALL_DAMAGE;
      if (defender.state === 'block') damage = Math.round(damage * (1 - BLOCK_REDUCTION));
      applyDamage(defenderKey, damage, `${fighters[p.owner].name}'s fireball hits ${defender.name} for ${damage}!`);
      return false;
    }
    return true;
  });
}

function applyDamage(defenderKey, damage, message) {
  const defender = fighters[defenderKey];
  if (defender.hp <= 0) return;
  defender.hp -= damage;
  defender.flashUntil = performance.now() + 150;
  statusEl.textContent = message;

  if (defender.hp <= 0) {
    defender.hp = 0;
    setState(defender, 'ko', 1);
    endRound(otherKey[defenderKey], false);
  } else if (defender.state !== 'block') {
    setState(defender, 'hit', HITSTUN);
  }
  renderHud();
}

function showAnnouncer(text, duration) {
  announcerEl.textContent = text;
  announcerEl.classList.remove('hidden');
  return new Promise((resolve) => {
    trackTimeout(() => {
      announcerEl.classList.add('hidden');
      resolve();
    }, duration);
  });
}

async function startRound() {
  for (const key of ['p1', 'p2']) {
    const f = fighters[key];
    f.hp = 100;
    setState(f, 'idle', 0);
    f.nextPunch = 0;
    f.nextKick = 0;
    f.nextSpecial = 0;
  }
  fighters.p1.x = 110;
  fighters.p2.x = 274;
  projectiles = [];
  heldKeys.clear();
  updateFacing();
  renderHud();
  renderPips();

  timeLeft = ROUND_TIME;
  roundActive = false;
  statusEl.textContent = `Round ${round}`;

  await showAnnouncer(`ROUND ${round}`, 1200);
  await showAnnouncer('FIGHT!', 700);

  roundActive = true;
  statusEl.textContent = 'FIGHT!';
  countdownId = setInterval(() => {
    timeLeft -= 1;
    renderHud();
    if (timeLeft <= 0) {
      clearInterval(countdownId);
      countdownId = null;
      timeUp();
    }
  }, 1000);
}

function timeUp() {
  if (!roundActive) return;
  let winnerKey = null;
  if (fighters.p1.hp > fighters.p2.hp) winnerKey = 'p1';
  else if (fighters.p2.hp > fighters.p1.hp) winnerKey = 'p2';
  endRound(winnerKey, true);
}

async function endRound(winnerKey, isTimeUp) {
  if (!roundActive) return;
  roundActive = false;
  if (countdownId) {
    clearInterval(countdownId);
    countdownId = null;
  }

  if (winnerKey) {
    if (isTimeUp) setState(fighters[otherKey[winnerKey]], 'idle', 0);
    setState(fighters[winnerKey], 'win', 1);
    statusEl.textContent = isTimeUp
      ? `Time's up! ${fighters[winnerKey].name} wins the round!`
      : `${fighters[winnerKey].name} wins the round!`;
    wins[winnerKey] += 1;
    renderPips();
    await showAnnouncer(isTimeUp ? "TIME'S UP" : 'K.O.!', 1600);
  } else {
    statusEl.textContent = "Time's up! It's a draw!";
    await showAnnouncer("TIME'S UP", 1600);
  }

  if (wins.p1 >= ROUNDS_TO_WIN || wins.p2 >= ROUNDS_TO_WIN) {
    endMatch(wins.p1 > wins.p2 ? 'p1' : 'p2');
  } else {
    round += 1;
    startRound();
  }
}

function endMatch(winnerKey) {
  const winner = fighters[winnerKey];
  statusEl.textContent = `${winner.name} wins the match!`;
  winnerTextEl.textContent = `${winner.name} WINS THE MATCH!`;
  overlayEl.classList.remove('hidden');
}

function resetMatch() {
  clearAllTimers();
  projectiles = [];
  heldKeys.clear();
  wins = { p1: 0, p2: 0 };
  round = 1;
  overlayEl.classList.add('hidden');
  startRound();
}

// --- Rendering ---------------------------------------------------------

const stageBackground = new Image();
stageBackground.src = 'assets/backgrounds/stage1.jpg';
const STAGE_BG_CROP_TOP = 70; // source px to skip: the art has its own baked-in HUD text there

function drawImageCover(img, cropTop, dx, dy, dw, dh) {
  let sx = 0;
  let sy = cropTop;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight - cropTop;
  const destAspect = dw / dh;
  const srcAspect = sw / sh;
  if (srcAspect > destAspect) {
    const newW = sh * destAspect;
    sx += (sw - newW) / 2;
    sw = newW;
  } else {
    const newH = sw / destAspect;
    sy += (sh - newH) / 2;
    sh = newH;
  }
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

function drawBackground(t) {
  const w = CANVAS_W;
  const h = CANVAS_H;

  if (stageBackground.complete && stageBackground.naturalWidth > 0) {
    drawImageCover(stageBackground, STAGE_BG_CROP_TOP, 0, 0, w, h);
    return;
  }
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#1a0b2e');
  grad.addColorStop(0.55, '#3a1257');
  grad.addColorStop(0.65, '#7a1f6b');
  grad.addColorStop(1, '#120524');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const sunY = h * 0.4;
  const sunX = w / 2;
  const sunR = 30;
  const sunGrad = ctx.createLinearGradient(0, sunY - sunR, 0, sunY + sunR);
  sunGrad.addColorStop(0, '#ffe66d');
  sunGrad.addColorStop(1, '#ff5e7a');
  ctx.fillStyle = sunGrad;
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1a0b2e';
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(sunX - sunR, sunY - sunR + sunR * 0.5 + i * 6, sunR * 2, 3);
  }

  const horizon = h * 0.56;
  ctx.fillStyle = '#0d0418';
  ctx.fillRect(0, horizon, w, h - horizon);

  ctx.strokeStyle = 'rgba(255,90,200,0.3)';
  ctx.lineWidth = 1;
  const vanishX = w / 2;
  for (let i = -6; i <= 6; i++) {
    ctx.beginPath();
    ctx.moveTo(vanishX + i * 16, horizon);
    ctx.lineTo(vanishX + i * 70, h);
    ctx.stroke();
  }
  for (let j = 0; j < 5; j++) {
    const yy = horizon + (h - horizon) * (j / 5);
    ctx.beginPath();
    ctx.moveTo(0, yy);
    ctx.lineTo(w, yy);
    ctx.stroke();
  }

  ctx.fillStyle = '#1a0b2e';
  ctx.fillRect(0, GROUND_Y, w, h - GROUND_Y);
  ctx.strokeStyle = '#ff3d9a';
  ctx.beginPath();
  ctx.moveTo(0, GROUND_Y);
  ctx.lineTo(w, GROUND_Y);
  ctx.stroke();
}

function getJumpOffset(f) {
  return f.state === 'jump' ? Math.sin(Math.min(1, f.stateTime / f.stateDuration) * Math.PI) * JUMP_HEIGHT : 0;
}

function drawFighterShadow(f) {
  const jumpOffset = getJumpOffset(f);
  const lift = jumpOffset / JUMP_HEIGHT; // 0 grounded -> 1 apex
  const rx = 22 * (1 - lift * 0.35);
  const ry = 7 * (1 - lift * 0.35);
  ctx.save();
  ctx.globalAlpha = 0.4 * (1 - lift * 0.4);
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.ellipse(f.x, GROUND_Y + f.yOffset + 2, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawFighterPlaceholder(f) {
  const jumpOffset = getJumpOffset(f);
  const crouch = f.state === 'block' ? 5 : 0;
  const legLen = 18 - crouch;
  const torsoH = 20 - crouch;
  const bob =
    f.state === 'idle' ? Math.sin(f.animClock * 3) * 1.2 : f.state === 'walk' ? Math.abs(Math.sin(f.animClock * 10)) * 2 : 0;
  const legSwing = f.state === 'walk' ? Math.sin(f.animClock * 10) * 6 : 0;
  const flashing = performance.now() < f.flashUntil;
  const skin = flashing ? '#ff5a5a' : f.color;

  ctx.save();
  ctx.translate(f.x, GROUND_Y + f.yOffset - jumpOffset - bob);
  ctx.scale(f.facing * PLACEHOLDER_SCALE, (f.state === 'ko' ? 0.55 : 1) * PLACEHOLDER_SCALE);

  ctx.fillStyle = f.accent;
  ctx.fillRect(-9 - legSwing * 0.15, -legLen, 6, legLen);
  ctx.fillRect(3 + legSwing * 0.15, -legLen, 6, legLen);
  if (f.state === 'kick') ctx.fillRect(2, -legLen - 4, 22, 7);

  ctx.fillStyle = skin;
  ctx.fillRect(-8, -legLen - torsoH, 16, torsoH);

  const armY = -legLen - torsoH + 3;
  ctx.fillStyle = f.accent;
  if (f.state === 'punch') {
    const reach = Math.min(1, f.stateTime / PUNCH_HIT_AT) * 16;
    ctx.fillRect(8, armY, 6 + reach, 5);
    ctx.fillRect(-13, armY, 6, 10);
  } else if (f.state === 'block') {
    ctx.fillRect(4, armY - 2, 10, 12);
  } else if (f.state === 'special') {
    ctx.fillRect(8, armY, 12, 5);
    ctx.fillRect(-13, armY, 6, 10);
  } else if (f.state === 'win') {
    ctx.fillRect(-15, armY - 8, 6, 12);
    ctx.fillRect(9, armY - 8, 6, 12);
  } else {
    ctx.fillRect(-13, armY, 6, 11);
    ctx.fillRect(7, armY, 6, 11);
  }

  ctx.fillStyle = skin;
  ctx.fillRect(-5, -legLen - torsoH - 10, 10, 10);

  ctx.restore();
}

function drawFighterSprite(f, img) {
  const jumpOffset = getJumpOffset(f);
  const scale = SPRITE_HEIGHT / img.naturalHeight;
  const w = img.naturalWidth * scale;
  const h = SPRITE_HEIGHT;

  // No walk-frame art for this state: fake a stride with a bounce + lean
  // cycle on the single static pose instead of leaving it dead-still.
  const walking = f.state === 'walk';
  const walkBob = walking ? Math.abs(Math.sin(f.animClock * 10)) * 5 : 0;
  const walkTilt = walking ? Math.sin(f.animClock * 10) * 0.05 : 0;

  // Same trick for jump (stretch taller around the apex) and block (squash
  // shorter, anchored at the feet) when there's no dedicated pose art.
  const jumpLift = jumpOffset / JUMP_HEIGHT;
  const stretchY = f.state === 'jump' ? 1 + jumpLift * 0.12 : 1;
  const squashY = f.state === 'block' ? 0.85 : 1;

  ctx.save();
  ctx.translate(f.x, GROUND_Y + f.yOffset - jumpOffset - walkBob);
  ctx.scale(f.facing * f.facingBase, stretchY * squashY);
  ctx.rotate(walkTilt);
  if (performance.now() < f.flashUntil) {
    ctx.filter = 'brightness(1.6) saturate(2) hue-rotate(-20deg)';
  }
  ctx.drawImage(img, -w / 2, -h, w, h);
  ctx.filter = 'none';
  ctx.restore();
}

function drawFighter(f) {
  const img = currentFrame(f.sprites[f.state], f.animClock);
  if (isReady(img)) {
    drawFighterSprite(f, img);
  } else {
    drawFighterPlaceholder(f);
  }
}

function drawProjectile(p) {
  const y = GROUND_Y - 40;
  const grad = ctx.createRadialGradient(p.x - 2, y - 2, 1, p.x, y, 8);
  grad.addColorStop(0, '#fff6c2');
  grad.addColorStop(0.6, '#ffb84c');
  grad.addColorStop(1, '#ff5e1a');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(p.x, y, 8, 0, Math.PI * 2);
  ctx.fill();
}

function render(t) {
  drawBackground(t);
  const order = fighters.p1.x < fighters.p2.x ? ['p1', 'p2'] : ['p2', 'p1'];
  for (const key of order) drawFighterShadow(fighters[key]);
  for (const key of order) drawFighter(fighters[key]);
  projectiles.forEach(drawProjectile);
}

// --- Main loop -----------------------------------------------------------

function loop(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;

  for (const key of ['p1', 'p2']) fighters[key].animClock += dt;

  if (roundActive) {
    for (const key of ['p1', 'p2']) {
      const f = fighters[key];
      if (['punch', 'kick', 'hit', 'special'].includes(f.state)) {
        f.stateTime += dt;
        if (f.stateTime >= f.stateDuration) setState(f, 'idle', 0);
      } else if (f.state === 'jump') {
        f.stateTime += dt;
        if (f.stateTime >= f.stateDuration) setState(f, 'idle', 0);
      }
    }
    updateMovement(dt);
    updateFacing();
    updateProjectiles(dt);
  }

  render(now / 1000);
  requestAnimationFrame(loop);
}

// --- Input -----------------------------------------------------------------

document.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if (heldKeys.has(key)) return;
  heldKeys.add(key);
  if (!roundActive) return;

  for (const fKey of ['p1', 'p2']) {
    const f = fighters[fKey];
    if (f.hp <= 0) continue;
    if (key === f.keys.jump) startJump(fKey);
    else if (key === f.keys.block) startBlock(fKey);
    else if (key === f.keys.punch) punch(fKey);
    else if (key === f.keys.kick) kick(fKey);
    else if (key === f.keys.special) special(fKey);
  }
});

document.addEventListener('keyup', (e) => {
  const key = e.key.toLowerCase();
  heldKeys.delete(key);
  for (const fKey of ['p1', 'p2']) {
    if (key === fighters[fKey].keys.block) endBlock(fKey);
  }
});

document.getElementById('reset').addEventListener('click', resetMatch);
document.getElementById('overlay-reset').addEventListener('click', resetMatch);

startRound();
requestAnimationFrame((t) => {
  lastFrame = t;
  loop(t);
});
