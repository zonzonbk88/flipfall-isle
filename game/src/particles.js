// The impact layer: the small, disposable flourishes that make mining and falling feel like they
// touch something. Block chips spray when a block gives way, gem pickups throw a spray of gold
// sparkles, every gravity flip cracks a shockwave ring across the screen, the player kicks up dust
// on landing, and the beacon throws confetti when the eight gems are home. Weather feeds the same
// pool: a raindrop meeting turf leaves a flat ripple and a handful of bright ticks, and a star-snow
// flake catching the light throws a tiny four-point sparkle that fades where it was born.
//
// One fixed pool of plain particle objects backs every effect. Nothing is allocated while the game
// runs: emit() walks a ring of preallocated slots and overwrites the oldest one when the pool is
// full, and update() integrates the same fields for every kind. Effects are authored in tile
// coordinates and drawn inside the renderer's world transform, so they stick to the islands as the
// camera pans, and they obey the live gravity: chips and confetti fall, dust settles, a flip's ring
// expands regardless of which way the world is pointing.
//
// Kinds are a small enum rather than classes on purpose. A hot loop that never branches on
// prototypes and never allocates is worth more here than any amount of shape.

import { TILE } from './config.js';
import { createRandom } from './random.js';

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Five hundred and sixty covers a gem burst, a flip ring, rain and a victory's confetti at once. */
const POOL = 560;

const KIND = { CHIP: 0, SPARK: 1, RING: 2, DUST: 3, CONFETTI: 4, RAIN_SPLASH: 5, SNOW_SPARKLE: 6 };

const GEM_COLORS = ['#ffe08a', '#ffc24d', '#fff6d0', '#9dffe4'];
const RAIN_COLORS = ['#d6f2ff', '#a9d8f5', '#eefaff'];
const SNOW_COLORS = ['#ffffff', '#dff2ff', '#ffefc9', '#c9f7ff'];
const CONFETTI_COLORS = ['#ffd166', '#9dffe4', '#f2a2c4', '#a08ddb', '#ffeec2', '#69d9d6'];
const DUST_COLORS = ['#e8c99a', '#c9a878', '#f1dfbb'];
const FLIP_COLORS = ['#e6c6ff', '#ffe0aa', '#9dffe4'];

export function createParticles(seed = 1) {
  const random = createRandom((seed ^ 0x85ebca6b) >>> 0);
  const items = [];
  for (let i = 0; i < POOL; i += 1) {
    items.push({
      active: false,
      kind: KIND.CHIP,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      drag: 0,
      gravity: 1,
      life: 0,
      maxLife: 1,
      size: 1,
      grow: 0,
      rotation: 0,
      spin: 0,
      color: '#fff',
      glow: false,
      alpha: 1,
      wobble: 0,
      width: 1,
    });
  }
  let cursor = 0;

  /** Take the next slot, active or not: the pool is a ring and the oldest effect loses. */
  function slot() {
    const p = items[cursor];
    cursor = (cursor + 1) % POOL;
    return p;
  }

  /**
   * Accept either the renderer's palette object ({ base, light, dark }) or a ready list of colours,
   * so a call site can hand over BLOCK_INFO[id].palette without building an array first.
   */
  function colorsOf(palette) {
    if (Array.isArray(palette) && palette.length > 0) return palette;
    if (palette !== null && typeof palette === 'object' && typeof palette.base === 'string') {
      return [palette.base, palette.light ?? palette.base, palette.dark ?? palette.base];
    }
    return DUST_COLORS;
  }

  /** Block chips: chunky squares in the block's own palette, thrown up and out. */
  function miningChips(x, y, palette, count = 10) {
    const colors = colorsOf(palette);
    for (let i = 0; i < count; i += 1) {
      const p = slot();
      const angle = random() * TAU;
      const speed = 2 + random() * 4.5;
      p.active = true;
      p.kind = KIND.CHIP;
      p.x = x + (random() - 0.5) * 0.7;
      p.y = y + (random() - 0.5) * 0.7;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - 1.4;
      p.drag = 1.6;
      p.gravity = 1;
      p.life = 0.35 + random() * 0.5;
      p.maxLife = p.life;
      p.size = 1.4 + random() * 2.2;
      p.color = colors[Math.floor(random() * colors.length)];
      p.rotation = random() * TAU;
      p.spin = (random() - 0.5) * 10;
      p.alpha = 1;
      p.glow = false;
      p.wobble = 0;
    }
  }

  /** A cracked block gives one larger puff of dust along with its chips. */
  function crackDust(x, y, palette, count = 4) {
    const colors = colorsOf(palette);
    for (let i = 0; i < count; i += 1) {
      const p = slot();
      const angle = random() * TAU;
      p.active = true;
      p.kind = KIND.DUST;
      p.x = x + (random() - 0.5) * 0.8;
      p.y = y + (random() - 0.5) * 0.8;
      p.vx = Math.cos(angle) * (0.5 + random());
      p.vy = Math.sin(angle) * (0.5 + random()) - 0.3;
      p.drag = 2.2;
      p.gravity = 0.08;
      p.life = 0.5 + random() * 0.4;
      p.maxLife = p.life;
      p.size = 2 + random() * 2.4;
      p.color = colors[Math.floor(random() * colors.length)];
      p.rotation = 0;
      p.spin = 0;
      p.alpha = 0.5;
      p.glow = false;
      p.wobble = random() * TAU;
    }
  }

  /** Gem pickup: a gold star burst and a slow, glittering trail that rises with the world. */
  function gemSparkle(x, y, count = 24) {
    for (let i = 0; i < count; i += 1) {
      const p = slot();
      const angle = random() * TAU;
      const speed = 1.4 + random() * 4.2;
      p.active = true;
      p.kind = KIND.SPARK;
      p.x = x + (random() - 0.5) * 0.5;
      p.y = y + (random() - 0.5) * 0.5;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed * 0.7;
      p.drag = 1.1;
      p.gravity = 0.08;
      p.life = 0.7 + random() * 0.9;
      p.maxLife = p.life;
      p.size = 1.1 + random() * 2.1;
      p.color = GEM_COLORS[Math.floor(random() * GEM_COLORS.length)];
      p.rotation = 0;
      p.spin = 0;
      p.alpha = 1;
      p.glow = true;
      p.wobble = random() * TAU;
    }
  }

  /** The flip: one bright ring opening from the rider, plus a halo of glints. */
  function flipWave(x, y) {
    const ring = slot();
    ring.active = true;
    ring.kind = KIND.RING;
    ring.x = x;
    ring.y = y;
    ring.vx = 0;
    ring.vy = 0;
    ring.drag = 0;
    ring.gravity = 0;
    ring.life = 0.85;
    ring.maxLife = 0.85;
    ring.size = 0.6;
    ring.grow = 9.5;
    ring.width = 3.2;
    ring.color = '#ffe9c2';
    ring.glow = true;
    ring.alpha = 0.9;
    ring.rotation = 0;
    ring.spin = 0;
    ring.wobble = 0;

    for (let i = 0; i < 18; i += 1) {
      const p = slot();
      const angle = (i / 18) * TAU + random() * 0.2;
      const speed = 3 + random() * 4;
      p.active = true;
      p.kind = KIND.SPARK;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed;
      p.drag = 1.8;
      p.gravity = 0;
      p.life = 0.45 + random() * 0.4;
      p.maxLife = p.life;
      p.size = 1 + random() * 1.8;
      p.color = FLIP_COLORS[Math.floor(random() * FLIP_COLORS.length)];
      p.rotation = 0;
      p.spin = 0;
      p.alpha = 1;
      p.glow = true;
      p.wobble = random() * TAU;
    }
  }

  /** Landing dust: a low, horizontal scuff where the player's feet met the island. */
  function landingDust(x, y, count = 9) {
    for (let i = 0; i < count; i += 1) {
      const p = slot();
      const side = random() < 0.5 ? -1 : 1;
      p.active = true;
      p.kind = KIND.DUST;
      p.x = x + (random() - 0.5) * 0.5;
      p.y = y;
      p.vx = side * (0.5 + random() * 1.5);
      p.vy = (random() - 0.5) * 0.4;
      p.drag = 2.6;
      p.gravity = 0.12;
      p.life = 0.4 + random() * 0.45;
      p.maxLife = p.life;
      p.size = 1.6 + random() * 2.2;
      p.color = DUST_COLORS[Math.floor(random() * DUST_COLORS.length)];
      p.rotation = 0;
      p.spin = 0;
      p.alpha = 0.55;
      p.glow = false;
      p.wobble = random() * TAU;
    }
  }

  /** Victory confetti: a long, tumbling shower over the beacon, buoyed by the live gravity. */
  function confetti(x, y, gravity, count = 110) {
    const direction = gravity < 0 ? -1 : 1;
    for (let i = 0; i < count; i += 1) {
      const p = slot();
      const angle = -Math.PI / 2 + (random() - 0.5) * 2.2;
      const speed = 2.5 + random() * 7;
      p.active = true;
      p.kind = KIND.CONFETTI;
      p.x = x + (random() - 0.5) * 2.4;
      p.y = y - direction * (0.2 + random() * 1.2);
      p.vx = Math.cos(angle) * speed * 0.7;
      p.vy = Math.sin(angle) * speed * direction;
      p.drag = 1.05;
      p.gravity = 0.45;
      p.life = 2.4 + random() * 2.6;
      p.maxLife = p.life;
      p.size = 1.3 + random() * 1.9;
      p.color = CONFETTI_COLORS[Math.floor(random() * CONFETTI_COLORS.length)];
      p.rotation = random() * TAU;
      p.spin = (random() - 0.5) * 9;
      p.alpha = 1;
      p.glow = false;
      p.wobble = random() * TAU;
    }
  }

  /**
   * A raindrop landing on turf: one flat ripple that widens and dies, and a few bright ticks
   * thrown up out of the impact. Strength scales with the shower's intensity.
   */
  function rainSplash(x, y, strength = 1) {
    const drop = clamp(strength, 0.3, 1.4);
    const ripple = slot();
    ripple.active = true;
    ripple.kind = KIND.RAIN_SPLASH;
    ripple.x = x;
    ripple.y = y;
    ripple.vx = 0;
    ripple.vy = 0;
    ripple.drag = 0;
    ripple.gravity = 0;
    ripple.life = 0.26 + drop * 0.24;
    ripple.maxLife = ripple.life;
    ripple.size = 0.18 + drop * 0.16;
    ripple.grow = 1.8 + drop * 2.6;
    ripple.width = 1;
    ripple.color = '#c6ecff';
    ripple.glow = false;
    ripple.alpha = 0.42 + drop * 0.2;
    ripple.rotation = 0;
    ripple.spin = 0;
    ripple.wobble = 0;

    const ticks = 2 + Math.floor(drop * 4);
    for (let i = 0; i < ticks; i += 1) {
      const p = slot();
      const side = random() < 0.5 ? -1 : 1;
      p.active = true;
      p.kind = KIND.RAIN_SPLASH;
      p.x = x + (random() - 0.5) * 0.24;
      p.y = y;
      p.vx = side * (0.5 + random() * 2.2) * drop;
      p.vy = -(1.1 + random() * 2.1) * drop;
      p.drag = 1.7;
      p.gravity = 1.25;
      p.life = 0.22 + random() * 0.28;
      p.maxLife = p.life;
      p.size = 0.45 + random() * 0.7;
      p.grow = 0;
      p.width = 0;
      p.color = RAIN_COLORS[Math.floor(random() * RAIN_COLORS.length)];
      p.glow = false;
      p.alpha = 0.7 + random() * 0.3;
      p.rotation = 0;
      p.spin = 0;
      p.wobble = 0;
    }
  }

  /** A star-snow flake catching the light: a tiny additive cross that drifts and fades. */
  function snowSparkle(x, y, strength = 1) {
    const amount = 1 + (random() < 0.5 ? 1 : 0);
    for (let i = 0; i < amount; i += 1) {
      const p = slot();
      p.active = true;
      p.kind = KIND.SNOW_SPARKLE;
      p.x = x + (random() - 0.5) * 0.5;
      p.y = y + (random() - 0.5) * 0.5;
      p.vx = (random() - 0.5) * 0.35;
      p.vy = 0.1 + random() * 0.24;
      p.drag = 0.6;
      p.gravity = 0;
      p.life = 0.45 + random() * 0.55;
      p.maxLife = p.life;
      p.size = (0.6 + random() * 1.1) * clamp(strength, 0.4, 1.5);
      p.grow = 0;
      p.width = 0;
      p.color = SNOW_COLORS[Math.floor(random() * SNOW_COLORS.length)];
      p.glow = true;
      p.alpha = 0.85;
      p.rotation = 0;
      p.spin = 0;
      p.wobble = random() * TAU;
    }
  }

  /** One fixed step. `gravity` is the game's signed gravity, +1 down, -1 up. */
  function update(dt, gravity) {
    if (dt <= 0) return;
    const g = gravity < 0 ? -1 : 1;
    for (let i = 0; i < items.length; i += 1) {
      const p = items[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.vy += g * 14 * p.gravity * dt;
      if (p.drag > 0) {
        const damping = 1 - Math.min(0.9, p.drag * dt);
        p.vx *= damping;
        p.vy *= damping;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === KIND.CONFETTI) {
        p.wobble += dt * 3.2;
        p.x += Math.sin(p.wobble) * 0.35 * dt;
        p.rotation += p.spin * dt;
      } else if (p.kind === KIND.CHIP) {
        p.rotation += p.spin * dt;
      } else if (p.kind === KIND.RING || (p.kind === KIND.RAIN_SPLASH && p.grow > 0)) {
        p.size += p.grow * dt;
      } else if (p.kind === KIND.SNOW_SPARKLE) {
        p.wobble += dt * 5;
        p.x += Math.sin(p.wobble) * 0.12 * dt;
      }
    }
  }

  /**
   * Draw in world space: render.js calls this inside the camera transform. Every string and colour
   * here was fixed at emit time; the loop only sets alpha and geometry.
   */
  function draw(ctx, game) {
    const clock = game.run.clock;
    let additive = false;
    for (let i = 0; i < items.length; i += 1) {
      const p = items[i];
      if (!p.active) continue;
      const alpha = clamp(p.life / p.maxLife, 0, 1) * p.alpha;
      const px = p.x * TILE;
      const py = p.y * TILE;
      if (p.kind === KIND.RING) {
        if (!additive) {
          ctx.globalCompositeOperation = 'lighter';
          additive = true;
        }
        ctx.globalAlpha = alpha * 0.6;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(0.6, p.width * alpha);
        ctx.beginPath();
        ctx.arc(px, py, p.size * TILE, 0, TAU);
        ctx.stroke();
        continue;
      }
      if (p.kind === KIND.SPARK) {
        if (!additive) {
          ctx.globalCompositeOperation = 'lighter';
          additive = true;
        }
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(px, py, p.size * (0.7 + (1 - alpha) * 1.2), 0, TAU);
        ctx.fill();
        continue;
      }
      if (p.kind === KIND.SNOW_SPARKLE) {
        if (!additive) {
          ctx.globalCompositeOperation = 'lighter';
          additive = true;
        }
        const arm = p.size * TILE * (0.6 + alpha * 0.9);
        ctx.globalAlpha = alpha * 0.9;
        ctx.fillStyle = p.color;
        ctx.fillRect(px - arm, py - 0.35, arm * 2, 0.7);
        ctx.fillRect(px - 0.35, py - arm, 0.7, arm * 2);
        ctx.globalAlpha = alpha * 0.55;
        ctx.beginPath();
        ctx.arc(px, py, p.size * 0.8, 0, TAU);
        ctx.fill();
        continue;
      }
      if (p.kind === KIND.RAIN_SPLASH && p.grow > 0) {
        // The ripple: a flat ellipse spreading along the ground, never a full circle. It is the one
        // splash element that is not additive, so put the compositor back before it draws.
        if (additive) {
          ctx.globalCompositeOperation = 'source-over';
          additive = false;
        }
        ctx.globalAlpha = alpha * 0.55;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.ellipse(px, py, p.size * TILE, p.size * TILE * 0.3, 0, 0, TAU);
        ctx.stroke();
        continue;
      }
      if (p.kind === KIND.RAIN_SPLASH) {
        if (!additive) {
          ctx.globalCompositeOperation = 'lighter';
          additive = true;
        }
        ctx.globalAlpha = alpha * 0.75;
        ctx.fillStyle = p.color;
        ctx.fillRect(px - 0.4, py - p.size * 1.6, 0.9, p.size * 1.8);
        continue;
      }
      if (additive) {
        ctx.globalCompositeOperation = 'source-over';
        additive = false;
      }
      if (p.kind === KIND.CHIP || p.kind === KIND.CONFETTI) {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        if (p.kind === KIND.CONFETTI) {
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(p.rotation + Math.sin(clock * 2 + p.wobble) * 0.4);
          ctx.fillRect(-p.size, -p.size * 0.55, p.size * 2, p.size * 1.1);
          ctx.restore();
        } else {
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(p.rotation);
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
          ctx.restore();
        }
      } else {
        // DUST: a soft, low-alpha puff that expands as it fades.
        ctx.globalAlpha = alpha * 0.5;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(px, py, p.size * (1 + (1 - alpha) * 1.4), 0, TAU);
        ctx.fill();
      }
    }
    if (additive) ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  return {
    update,
    draw,
    miningChips,
    crackDust,
    gemSparkle,
    flipWave,
    landingDust,
    confetti,
    rainSplash,
    snowSparkle,
    /** How much of the pool is in flight, for the smoke test and the maker's console. */
    count() {
      let n = 0;
      for (let i = 0; i < items.length; i += 1) if (items[i].active) n += 1;
      return n;
    },
    clear() {
      for (let i = 0; i < items.length; i += 1) items[i].active = false;
    },
  };
}
