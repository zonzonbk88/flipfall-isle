// The hour of the isle. A four-minute day runs behind the whole game: a slow dawn warms the violet
// ceiling, noon leaves the sky alone, dusk pours orange and plum over both islands, and night brings
// a field of stars, a moon on its arc and a deep indigo wash that makes every light in the world
// matter more. It is a pure visual layer: nothing here moves a block, changes gravity or touches a
// heart. The renderer paints the base sky exactly as before and then lets this module lay its hour
// over the top.
//
// The palette is a small list of keyframes that crossfade as the clock passes them, so there is no
// hard switch between dawn and day: each frame interpolates the two nearest frames into one colour
// set. The sun and the moon ride a single ellipse, one above the horizon while the other sleeps.
//
// Stars and fireflies are fixed pools allocated once with the seeded generator. Night pushes the
// beacon and the star-gems brighter through glow(), which render.js multiplies into their light, and
// exposes moteLight() so ambient.js can lift its fireflies at the same rate. Nothing allocates in the
// draw path.

import { TILE, VIEW } from './config.js';
import { createRandom } from './random.js';

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** A full day, in seconds. Four minutes is long enough to forget the last noon. */
export const DAY_LENGTH = 240;

/** Where a fresh run starts its clock: mid-morning, with the first dusk still a minute away. */
const INITIAL_PHASE = 0.44;

/** The keyframes of the palette, by fraction of the day, wrapping at 1. */
const KEYFRAMES = [
  {
    at: 0.0,
    name: 'night',
    wash: '#070c26',
    washAlpha: 0.42,
    star: 1,
    glow: 1,
    fire: 1,
    rim: '#9db9ff',
  },
  {
    at: 0.13,
    name: 'late night',
    wash: '#0b1435',
    washAlpha: 0.36,
    star: 0.86,
    glow: 0.94,
    fire: 0.9,
    rim: '#a9c0ff',
  },
  {
    at: 0.2,
    name: 'dawn',
    wash: '#ff9f72',
    washAlpha: 0.17,
    star: 0.3,
    glow: 0.4,
    fire: 0.28,
    rim: '#ffcf9d',
  },
  {
    at: 0.3,
    name: 'morning',
    wash: '#ffe4b5',
    washAlpha: 0.1,
    star: 0.05,
    glow: 0.12,
    fire: 0,
    rim: '#ffe9c2',
  },
  {
    at: 0.5,
    name: 'midday',
    wash: '#fff7e2',
    washAlpha: 0.08,
    star: 0,
    glow: 0,
    fire: 0,
    rim: '#fff3d2',
  },
  {
    at: 0.63,
    name: 'afternoon',
    wash: '#ffcf8e',
    washAlpha: 0.09,
    star: 0.04,
    glow: 0.16,
    fire: 0,
    rim: '#ffdca8',
  },
  {
    at: 0.72,
    name: 'dusk',
    wash: '#ff8a5c',
    washAlpha: 0.16,
    star: 0.4,
    glow: 0.5,
    fire: 0.5,
    rim: '#ffb683',
  },
  {
    at: 0.8,
    name: 'late dusk',
    wash: '#734a9c',
    washAlpha: 0.3,
    star: 0.85,
    glow: 0.88,
    fire: 0.9,
    rim: '#d0a8ff',
  },
  {
    at: 0.89,
    name: 'night',
    wash: '#080d29',
    washAlpha: 0.43,
    star: 1,
    glow: 1,
    fire: 1,
    rim: '#9db9ff',
  },
  {
    at: 1.0,
    name: 'night',
    wash: '#070c26',
    washAlpha: 0.42,
    star: 1,
    glow: 1,
    fire: 1,
    rim: '#9db9ff',
  },
];

const STAR_POOL = 130;
const FIREFLY_POOL = 36;

function hex(value) {
  return [1, 3, 5].map((i) => Number.parseInt(value.slice(i, i + 2), 16));
}

function mixColor(a, b, t) {
  const [r1, g1, b1] = hex(a);
  const [r2, g2, b2] = hex(b);
  return `rgb(${Math.round(r1 + (r2 - r1) * t)}, ${Math.round(g1 + (g2 - g1) * t)}, ${Math.round(b1 + (b2 - b1) * t)})`;
}

function rgba(color, alpha) {
  const value = color.startsWith('rgb') ? color.slice(color.indexOf('(') + 1, -1) : hex(color).join(', ');
  return `rgba(${value}, ${clamp(alpha, 0, 1)})`;
}

/** Normalise a phase into [0, 1). */
function wrap(phase) {
  return ((phase % 1) + 1) % 1;
}

/** The two keyframes around a phase, and how far between them it sits. */
function framePair(phase) {
  for (let i = 0; i < KEYFRAMES.length - 1; i += 1) {
    const a = KEYFRAMES[i];
    const b = KEYFRAMES[i + 1];
    if (phase >= a.at && phase < b.at) {
      const span = b.at - a.at;
      return { a, b, t: span <= 0 ? 0 : (phase - a.at) / span };
    }
  }
  return { a: KEYFRAMES[0], b: KEYFRAMES[1], t: 0 };
}

/** Blend the two nearest keyframes into one palette for this frame. */
function paletteAt(phase, out) {
  const { a, b, t } = framePair(phase);
  const ease = t * t * (3 - 2 * t);
  out.name = ease < 0.5 ? a.name : b.name;
  out.wash = mixColor(a.wash, b.wash, ease);
  out.washAlpha = a.washAlpha + (b.washAlpha - a.washAlpha) * ease;
  out.star = a.star + (b.star - a.star) * ease;
  out.glow = a.glow + (b.glow - a.glow) * ease;
  out.fire = a.fire + (b.fire - a.fire) * ease;
  out.rim = mixColor(a.rim, b.rim, ease);
  return out;
}

export function createDayCycle(seed = 1) {
  const random = createRandom((seed ^ 0x27d4eb2f) >>> 0);
  const state = {
    seed,
    clock: 0,
    lastClock: null,
    offset: INITIAL_PHASE,
    phase: INITIAL_PHASE,
    palette: {
      name: 'midday',
      wash: '#fff7e2',
      washAlpha: 0,
      star: 0,
      glow: 0,
      fire: 0,
      rim: '#fff3d2',
    },
    stars: [],
    fireflies: [],
    fireflyTimer: 0,
    meteors: [],
    meteorTimer: 7 + random() * 9,
  };

  for (let i = 0; i < STAR_POOL; i += 1) {
    state.stars.push({
      x: random() * VIEW.width,
      y: random() * VIEW.height * 0.72,
      r: 0.5 + random() * 1.5,
      phase: random() * TAU,
      speed: 0.4 + random() * 1.5,
      bright: random() < 0.14,
      drift: (random() - 0.5) * 0.6,
    });
  }

  // Three shooting stars at most: the night is a place to look at, not a fireworks show.
  for (let i = 0; i < 3; i += 1) {
    state.meteors.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, length: 40 });
  }

  for (let i = 0; i < FIREFLY_POOL; i += 1) {
    state.fireflies.push({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      phase: 0,
      speed: 0,
      size: 1,
      life: 0,
      maxLife: 1,
      warm: true,
      spin: 0,
    });
  }

  function setPhase(phase) {
    state.offset = wrap(phase);
    state.phase = state.offset;
    paletteAt(state.phase, state.palette);
    state.lastClock = null;
  }

  function reset(seedValue = state.seed) {
    state.seed = seedValue;
    state.clock = 0;
    state.lastClock = null;
    state.offset = INITIAL_PHASE;
    state.phase = INITIAL_PHASE;
    paletteAt(state.phase, state.palette);
    for (const fly of state.fireflies) fly.active = false;
    for (const meteor of state.meteors) meteor.active = false;
    state.fireflyTimer = 0;
    state.meteorTimer = 7 + random() * 9;
  }

  reset(seed);

  // ---------------------------------------------------------------- firefly spawning

  function islandAnchors(cam) {
    const world = state.world;
    if (world === undefined) return null;
    const left = Math.max(0, Math.floor(cam.x / TILE));
    const right = Math.min(world.width - 1, Math.ceil((cam.x + VIEW.width) / TILE));
    const skySide = random() < 0.5;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const x = left + Math.floor(random() * Math.max(1, right - left));
      if (skySide) {
        const bottom = world.skyBottomRow[x];
        if (bottom > 2) return { x: x + random(), y: bottom + 0.5 + random() * 4.5 };
      } else {
        const top = world.groundTop[x];
        if (top > 2) return { x: x + random(), y: top - 0.5 - random() * 4.5 };
      }
    }
    return { x: world.centerX + (random() - 0.5) * 22, y: 20 };
  }

  function spawnFirefly(cam) {
    for (const fly of state.fireflies) {
      if (fly.active) continue;
      const spot = islandAnchors(cam);
      if (spot === null) return;
      fly.active = true;
      fly.x = spot.x;
      fly.y = spot.y;
      fly.vx = (random() - 0.5) * 0.4;
      fly.vy = (random() - 0.5) * 0.25;
      fly.phase = random() * TAU;
      fly.speed = 0.7 + random() * 1.5;
      fly.size = 0.9 + random() * 1.5;
      fly.maxLife = 5 + random() * 7;
      fly.life = fly.maxLife;
      fly.warm = random() < 0.68;
      fly.spin = random() * TAU;
      return;
    }
  }

  // ---------------------------------------------------------------- per-frame step

  function update(game) {
    state.world = game.world;
    const clock = game.run.clock;
    if (state.lastClock === null || clock < state.lastClock - 1) {
      state.lastClock = clock;
      return;
    }
    let dt = clock - state.lastClock;
    state.lastClock = clock;
    if (dt <= 0) return;
    if (dt > 0.12) dt = 0.12;
    state.clock += dt;

    state.phase = wrap(state.clock / DAY_LENGTH + state.offset);
    paletteAt(state.phase, state.palette);

    // Fireflies only wake as the light goes; an empty dusk sky stays empty.
    const fire = state.palette.fire;
    if (fire > 0.18) {
      state.fireflyTimer -= dt;
      if (state.fireflyTimer <= 0) {
        spawnFirefly(game.camera);
        state.fireflyTimer = 0.3 + random() * 0.55;
      }
    }
    const gravity = game.gravity < 0 ? -1 : 1;
    for (const fly of state.fireflies) {
      if (!fly.active) continue;
      fly.life -= dt;
      if (fly.life <= 0 || fire < 0.08) {
        fly.active = false;
        continue;
      }
      fly.phase += dt * fly.speed;
      fly.x += (fly.vx + Math.sin(fly.phase * 0.8) * 0.16) * dt;
      fly.y += (fly.vy + Math.cos(fly.phase * 0.6) * 0.13 - gravity * 0.02) * dt;
      fly.spin += dt * 0.6;
      if (fly.life < 1.2) fly.size *= 1 - dt * 0.8;
    }

    // A rare meteor, only in the deep of the night. It is seeded like everything else here: the
    // same world gets its shooting stars on the same beats.
    if (state.palette.star > 0.72) {
      state.meteorTimer -= dt;
      if (state.meteorTimer <= 0) {
        for (const meteor of state.meteors) {
          if (meteor.active) continue;
          const fromLeft = random() < 0.5;
          meteor.active = true;
          meteor.x = fromLeft ? -40 : VIEW.width + 40;
          meteor.y = 30 + random() * VIEW.height * 0.4;
          meteor.vx = (fromLeft ? 1 : -1) * (520 + random() * 240);
          meteor.vy = 210 + random() * 150;
          meteor.life = 0.7 + random() * 0.5;
          meteor.maxLife = meteor.life;
          meteor.length = 46 + random() * 60;
          break;
        }
        state.meteorTimer = 13 + random() * 16;
      }
    }
    for (const meteor of state.meteors) {
      if (!meteor.active) continue;
      meteor.life -= dt;
      if (meteor.life <= 0) {
        meteor.active = false;
        continue;
      }
      meteor.x += meteor.vx * dt;
      meteor.y += meteor.vy * dt;
    }
  }

  // ---------------------------------------------------------------- sky layers

  /** A wash of the hour's colour over the base gradient, plus a soft horizon band. */
  function sky(ctx, game) {
    const p = state.palette;
    if (p.washAlpha > 0.002) {
      const wash = ctx.createLinearGradient(0, 0, 0, VIEW.height);
      wash.addColorStop(0, rgba(p.wash, p.washAlpha * 1.08));
      wash.addColorStop(0.5, rgba(p.wash, p.washAlpha * 0.62));
      wash.addColorStop(1, rgba(p.wash, p.washAlpha * 0.24));
      ctx.fillStyle = wash;
      ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    }

    // A thin rim of the hour's light along the horizon, where sun meets island.
    if (p.washAlpha > 0.04) {
      const band = ctx.createLinearGradient(0, VIEW.height * 0.62, 0, VIEW.height);
      band.addColorStop(0, rgba(p.rim, 0));
      band.addColorStop(1, rgba(p.rim, 0.1 + p.washAlpha * 0.22));
      ctx.fillStyle = band;
      ctx.fillRect(0, VIEW.height * 0.62, VIEW.width, VIEW.height * 0.38);
    }
  }

  /** Position of a body on the shared arc, `t` running 0 at the horizon to 1 and back. */
  function arcPoint(t) {
    const angle = Math.PI * (1 - clamp(t, 0, 1));
    const cx = VIEW.width * 0.5;
    const cy = VIEW.height + 90;
    const rx = VIEW.width * 0.46;
    const ry = VIEW.height * 1.0;
    return {
      x: cx + Math.cos(angle) * rx,
      y: cy - Math.sin(angle) * ry,
      lift: Math.sin(angle),
    };
  }

  /**
   * The sun's low light, split into three soft fans. Only visible while the disc is near a horizon,
   * which is what makes dawn and dusk read as moments rather than as palette swaps.
   */
  function lightShafts(ctx) {
    const phase = state.phase;
    const sunT = (phase - 0.19) / 0.6;
    if (sunT < 0 || sunT > 1) return;
    const at = arcPoint(sunT);
    if (at.lift > 0.3) return;
    const strength = (0.3 - at.lift) / 0.3;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i += 1) {
      const spread = (i - 1) * 0.24;
      const length = 420 + i * 120;
      const x = at.x;
      const y = at.y;
      const gradient = ctx.createLinearGradient(x, y, x + Math.cos(spread) * length, y - Math.sin(spread) * length);
      gradient.addColorStop(0, rgba(state.palette.rim, 0.16 * strength));
      gradient.addColorStop(0.55, rgba(state.palette.rim, 0.05 * strength));
      gradient.addColorStop(1, rgba(state.palette.rim, 0));
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(spread - 0.05) * length, y - Math.sin(spread - 0.05) * length);
      ctx.lineTo(x + Math.cos(spread + 0.05) * length, y - Math.sin(spread + 0.05) * length);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  /** The seeded star field, and the occasional meteor crossing it. */
  function back(ctx, game) {
    const phase = state.phase;
    const p = state.palette;
    const clock = game.run.clock;

    lightShafts(ctx);

    if (p.star > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const star of state.stars) {
        const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(clock * star.speed + star.phase));
        const alpha = p.star * twinkle * (star.bright ? 0.95 : 0.62);
        if (alpha <= 0.01) continue;
        const x = star.x + Math.sin(clock * 0.05 + star.phase) * 6 * star.drift;
        const y = star.y;
        ctx.fillStyle = '#ecf3ff';
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(x, y, star.r * (0.7 + p.star * 0.5), 0, TAU);
        ctx.fill();
        if (star.bright) {
          ctx.globalAlpha = alpha * 0.52;
          ctx.fillRect(x - star.r * 3.4, y - 0.4, star.r * 6.8, 0.8);
          ctx.fillRect(x - 0.4, y - star.r * 3.4, 0.8, star.r * 6.8);
        }
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    }

    for (const meteor of state.meteors) {
      if (!meteor.active) continue;
      const fade = clamp(meteor.life / meteor.maxLife, 0, 1);
      const magnitude = Math.hypot(meteor.vx, meteor.vy) || 1;
      const tx = meteor.x - (meteor.vx / magnitude) * meteor.length;
      const ty = meteor.y - (meteor.vy / magnitude) * meteor.length;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const trail = ctx.createLinearGradient(meteor.x, meteor.y, tx, ty);
      trail.addColorStop(0, rgba('#ffffff', fade));
      trail.addColorStop(0.4, rgba('#cfe2ff', fade * 0.5));
      trail.addColorStop(1, rgba('#9db9ff', 0));
      ctx.strokeStyle = trail;
      ctx.lineWidth = 1.7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(meteor.x, meteor.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.restore();
    }

    // The sun's day runs from phase 0.19 to 0.79; the moon takes the other half.
    const sunT = (phase - 0.19) / 0.6;
    if (sunT >= 0 && sunT <= 1) {
      const at = arcPoint(sunT);
      const low = 1 - at.lift;
      const radius = 26 + low * 12;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const halo = ctx.createRadialGradient(at.x, at.y, 2, at.x, at.y, radius * 5.4);
      halo.addColorStop(0, rgba('#fff2c8', 0.55));
      halo.addColorStop(0.25, rgba('#ffd49a', 0.2));
      halo.addColorStop(1, rgba('#ffb070', 0));
      ctx.globalAlpha = 0.5 + at.lift * 0.4;
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(at.x, at.y, radius * 5.4, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = mixColor('#fff4d8', '#ffb27a', low);
      ctx.beginPath();
      ctx.arc(at.x, at.y, radius, 0, TAU);
      ctx.fill();
      ctx.restore();
      ctx.globalAlpha = 1;
    }

    // The moon only takes the sky once the sun is properly down. Without this gate the two
    // bodies meet on the horizon for a few seconds and read as a pair of pale stamps; night should
    // belong to the moon alone, and dusk to the last of the sun.
    const moonT = (wrap(phase + 0.5) - 0.19) / 0.6;
    if (moonT >= 0 && moonT <= 1 && p.star > 0.6) {
      const at = arcPoint(moonT);
      const radius = p.star > 0.2 ? 22 : 18;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const halo = ctx.createRadialGradient(at.x, at.y, 2, at.x, at.y, radius * 4.6);
      halo.addColorStop(0, rgba('#e8f0ff', 0.34));
      halo.addColorStop(0.4, rgba('#b9ccff', 0.12));
      halo.addColorStop(1, rgba('#9db4ff', 0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(at.x, at.y, radius * 4.6, 0, TAU);
      ctx.fill();
      ctx.restore();
      ctx.globalAlpha = 0.72 + p.star * 0.22;
      ctx.fillStyle = '#f2f5ff';
      ctx.beginPath();
      ctx.arc(at.x, at.y, radius, 0, TAU);
      ctx.fill();
      // A crescent bite and three faint maria, so the moon is not a flat sticker.
      ctx.fillStyle = rgba('#b8c7ea', 0.3);
      ctx.beginPath();
      ctx.arc(at.x + radius * 0.42, at.y - radius * 0.3, radius * 0.2, 0, TAU);
      ctx.arc(at.x - radius * 0.28, at.y + radius * 0.34, radius * 0.15, 0, TAU);
      ctx.arc(at.x + radius * 0.1, at.y + radius * 0.55, radius * 0.11, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  /** Fireflies over both islands, drawn in world space; render calls this inside the camera. */
  function fireflies(ctx, game) {
    const cam = game.camera;
    const p = state.palette;
    if (p.fire < 0.05) return;
    let additive = false;
    for (const fly of state.fireflies) {
      if (!fly.active) continue;
      const x = fly.x * TILE - cam.x;
      const y = fly.y * TILE - cam.y;
      if (x < -30 || x > VIEW.width + 30 || y < -30 || y > VIEW.height + 30) continue;
      if (!additive) {
        ctx.globalCompositeOperation = 'lighter';
        additive = true;
      }
      const pulse = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(fly.phase * 2.3 + fly.spin));
      const fade = clamp(fly.life / 1.6, 0, 1) * p.fire;
      const glowAlpha = pulse * fade * 0.5;
      ctx.globalAlpha = glowAlpha;
      ctx.fillStyle = fly.warm ? '#ffe39a' : '#a9ffd6';
      ctx.beginPath();
      ctx.arc(x, y, fly.size * 3.6, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = Math.min(1, pulse * fade * 1.1);
      ctx.beginPath();
      ctx.arc(x, y, fly.size * 0.9, 0, TAU);
      ctx.fill();
    }
    if (additive) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
  }

  /** The last word on the frame: a vignette that deepens with the night, and a faint bloom. */
  function overlay(ctx, game) {
    const p = state.palette;
    const dark = p.star;
    if (dark > 0.02) {
      const vignette = ctx.createRadialGradient(
        VIEW.width / 2,
        VIEW.height / 2,
        VIEW.width * 0.24,
        VIEW.width / 2,
        VIEW.height / 2,
        VIEW.width * 0.78,
      );
      vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vignette.addColorStop(1, `rgba(2, 4, 16, ${0.16 + dark * 0.3})`);
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    }

    // A cool bloom over the middle of a darker frame, as if the moon were behind the scene.
    if (dark > 0.35) {
      const moon = arcPoint((wrap(state.phase + 0.5) - 0.19) / 0.6);
      if (moon.lift > 0) {
        const bloom = ctx.createRadialGradient(moon.x, moon.y, 10, moon.x, moon.y, 560);
        bloom.addColorStop(0, rgba('#b9ccff', 0.06 * dark));
        bloom.addColorStop(1, rgba('#b9ccff', 0));
        ctx.fillStyle = bloom;
        ctx.fillRect(0, 0, VIEW.width, VIEW.height);
      }
    }

    // Dusk gets a warm line along the bottom, the last light sitting on the void.
    if (p.washAlpha > 0.1 && p.star < 0.8) {
      const warm = ctx.createLinearGradient(0, VIEW.height * 0.86, 0, VIEW.height);
      warm.addColorStop(0, rgba(p.rim, 0));
      warm.addColorStop(1, rgba(p.rim, 0.07));
      ctx.fillStyle = warm;
      ctx.fillRect(0, VIEW.height * 0.86, VIEW.width, VIEW.height * 0.14);
    }
  }

  return {
    update,
    sky,
    back,
    fireflies,
    overlay,
    reset,
    setPhase,
    /** How strongly the beacon and star-gems should burn: 0 at noon, 1 at midnight. */
    glow() {
      return state.palette.glow;
    },
    /** The ambient layer's share of the dusk: motes warm and brighten as the sun goes. */
    moteLight() {
      return 0.35 + state.palette.fire * 0.75;
    },
    /** True once the hour has crossed into its dark half. */
    isNight() {
      return state.palette.star > 0.55;
    },
    phase() {
      return state.phase;
    },
    phaseName() {
      return state.palette.name;
    },
    /** A readout for the smoke test and the maker's console. */
    info() {
      let flies = 0;
      for (const fly of state.fireflies) flies += fly.active ? 1 : 0;
      return {
        phase: Number(state.phase.toFixed(3)),
        name: state.palette.name,
        glow: Number(state.palette.glow.toFixed(2)),
        stars: Number(state.palette.star.toFixed(2)),
        fireflies: flies,
      };
    },
  };
}
