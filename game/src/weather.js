// The weather over the isle. A seeded, cheap state machine picks a spell every twenty-odd seconds:
// a gentle rain shower that turns to steam on the ground island's turf, a drift of star-snow that
// falls upward around the hanging sky island when gravity is turned, a gust that runs the length of
// the scene and leans everything that can bend, or a clear spell that lets the hour's own light show
// through untouched. Each spell ramps in and out over a few seconds, so weather arrives as a change
// in the air rather than a switch.
//
// Nothing here is random at run time. `createRandom(seed ^ salt)` drives the entire schedule, the
// drop positions and the gust pattern, so seed 7 is the same squall on every replay and a staged
// screenshot can freeze a specific spell. All three precipitation pools are allocated once and
// recycled; the hot loop only moves numbers.
//
// The module publishes its state through `get()` for ambient.js and particles.js: the ambient layer
// leans its leaves and grass on the gust and recolours its motes in the rain, while the impact layer
// turns rain landing on turf into a splash and a twinkling flake into a sparkle. Rain and snow are
// drawn here, in front of the islands but behind the HUD.

import { TILE, VIEW } from './config.js';
import { createRandom } from './random.js';

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const RAIN_POOL = 170;
const SNOW_POOL = 96;

/** The spells the generator can choose, with their relative weights. */
const SPELLS = [
  { kind: 'clear', weight: 24, target: 0 },
  { kind: 'rain', weight: 32, target: 0.62 },
  { kind: 'snow', weight: 26, target: 0.54 },
  { kind: 'wind', weight: 18, target: 0.48 },
];

const TOTAL_WEIGHT = SPELLS.reduce((sum, spell) => sum + spell.weight, 0);

const RAIN_COLORS = ['rgba(186, 226, 255, 0.55)', 'rgba(160, 208, 244, 0.45)', 'rgba(210, 240, 255, 0.62)'];
const SNOW_COLORS = ['#ffffff', '#d9ecff', '#ffe9c2', '#c8f6ff'];

export function createWeather(seed = 1) {
  const random = createRandom((seed ^ 0x5bd1e995) >>> 0);
  const state = {
    seed,
    clock: 0,
    lastClock: null,
    kind: 'clear',
    target: 0,
    intensity: 0,
    timer: 14 + random() * 10,
    wind: 0,
    gust: 0,
    wetness: 0,
    snowfall: 0,
    windPhase: random() * TAU,
    windPhase2: random() * TAU,
    sparkleTimer: 0,
    spellCount: 0,
  };

  const rain = [];
  for (let i = 0; i < RAIN_POOL; i += 1) {
    rain.push({
      active: false,
      x: 0,
      y: 0,
      vy: 0,
      len: 14,
      alpha: 0.5,
      color: RAIN_COLORS[0],
      thick: 1,
      land: 0,
    });
  }

  const snow = [];
  for (let i = 0; i < SNOW_POOL; i += 1) {
    snow.push({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      phase: 0,
      speed: 0,
      size: 1,
      alpha: 0.7,
      color: SNOW_COLORS[0],
      twinkle: 0,
      sparkle: false,
    });
  }

  const streaks = [];
  for (let i = 0; i < 14; i += 1) {
    streaks.push({ x: random() * VIEW.width, y: random() * VIEW.height, len: 40 + random() * 130, phase: random() * TAU, speed: 90 + random() * 160 });
  }

  function reset(seedValue = state.seed) {
    state.seed = seedValue;
    state.clock = 0;
    state.lastClock = null;
    state.kind = 'clear';
    state.target = 0;
    state.intensity = 0;
    state.timer = 12 + random() * 9;
    state.wind = 0;
    state.gust = 0;
    state.wetness = 0;
    state.snowfall = 0;
    state.spellCount = 0;
    for (const drop of rain) drop.active = false;
    for (const flake of snow) flake.active = false;
  }

  reset(seed);

  // ---------------------------------------------------------------- scheduling

  function chooseSpell() {
    let roll = random() * TOTAL_WEIGHT;
    for (const spell of SPELLS) {
      roll -= spell.weight;
      if (roll <= 0) return spell;
    }
    return SPELLS[0];
  }

  /** Jump straight to a spell at full strength: the screenshot scenes and the smoke test use this. */
  function force(kind, intensity = 0.6) {
    const known = SPELLS.some((spell) => spell.kind === kind);
    state.kind = known ? kind : 'clear';
    state.target = state.kind === 'clear' ? 0 : clamp(intensity, 0, 1);
    state.intensity = state.target;
    state.timer = 26 + random() * 8;
    if (state.kind === 'rain') state.wetness = 0.7;
    if (state.kind === 'snow') state.snowfall = 0.7;
    primePrecipitation();
  }

  function setTimer() {
    const base = state.kind === 'clear' ? 16 : 22;
    state.timer = base + random() * 14;
  }

  // ---------------------------------------------------------------- particles

  function primePrecipitation() {
    for (const drop of rain) {
      drop.active = state.kind === 'rain';
      if (!drop.active) continue;
      drop.x = random() * VIEW.width;
      drop.y = random() * VIEW.height;
      drop.vy = 900 + random() * 460;
      drop.len = 12 + random() * 16;
      drop.alpha = 0.28 + random() * 0.36;
      drop.color = RAIN_COLORS[Math.floor(random() * RAIN_COLORS.length)];
      drop.thick = 0.7 + random() * 0.9;
      drop.land = 0;
    }
    for (const flake of snow) {
      flake.active = state.kind === 'snow';
      if (!flake.active) continue;
      flake.x = random() * VIEW.width;
      flake.y = random() * VIEW.height;
      flake.vx = (random() - 0.5) * 24;
      flake.vy = 18 + random() * 30;
      flake.phase = random() * TAU;
      flake.speed = 0.6 + random() * 1.4;
      flake.size = 0.9 + random() * 1.8;
      flake.alpha = 0.4 + random() * 0.5;
      flake.color = SNOW_COLORS[Math.floor(random() * SNOW_COLORS.length)];
      flake.twinkle = random() * TAU;
      flake.sparkle = random() < 0.4;
    }
  }

  /** A drop that met the ground: place a splash through the normal world-space particle system. */
  function splash(game, drop) {
    const tileX = (drop.x + game.camera.x) / TILE;
    const tileY = (drop.y + game.camera.y) / TILE;
    if (game.fx !== undefined && game.fx.rainSplash !== undefined) {
      game.fx.rainSplash(tileX, tileY, 0.7 + state.intensity * 0.6);
    }
  }

  // ---------------------------------------------------------------- per-frame step

  function update(game) {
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

    // The schedule only turns while the world is being played; a title diorama keeps its weather.
    state.timer -= dt;
    if (state.timer <= 0) {
      const spell = chooseSpell();
      state.kind = spell.kind;
      state.target = spell.kind === 'clear' ? 0 : spell.target * (0.7 + random() * 0.5);
      state.spellCount += 1;
      setTimer();
    }

    const toward = state.target;
    const rate = toward > state.intensity ? 0.34 : 0.2;
    if (Math.abs(toward - state.intensity) < 0.005) state.intensity = toward;
    else state.intensity += Math.sign(toward - state.intensity) * rate * dt;

    const kind = state.kind;
    const intensity = state.intensity;

    // Wind: two detuned waves plus the spell's own bias, so a gust grows and lets go.
    state.windPhase += dt * 0.62;
    state.windPhase2 += dt * 1.37;
    const gustWave =
      Math.sin(state.windPhase) * 0.55 + Math.sin(state.windPhase2 + 1.2) * 0.3 + Math.sin(state.windPhase * 2.3) * 0.15;
    const stormy = kind === 'rain' ? 0.45 : kind === 'wind' ? 0.85 : kind === 'snow' ? 0.25 : 0.08;
    state.wind = gustWave * (0.35 + stormy * intensity);
    state.gust = state.wind * (0.5 + intensity * 1.2);

    // Wetness and snowfall ease in and out rather than snapping.
    const wetTarget = kind === 'rain' ? intensity : 0;
    const snowTarget = kind === 'snow' ? intensity : 0;
    state.wetness += (wetTarget - state.wetness) * Math.min(1, dt * 0.8);
    state.snowfall += (snowTarget - state.snowfall) * Math.min(1, dt * 1.1);
    if (kind !== 'rain' && state.wetness < 0.01) state.wetness = 0;
    if (kind !== 'snow' && state.snowfall < 0.01) state.snowfall = 0;

    // Rain: recycle each drop from the top of the view, and splash where it meets the turf.
    const cam = game.camera;
    if (state.wetness > 0.02) {
      const count = Math.ceil(RAIN_POOL * state.wetness);
      for (let i = 0; i < count; i += 1) {
        const drop = rain[i];
        if (!drop.active) {
          drop.active = true;
          drop.x = random() * VIEW.width;
          drop.y = -20;
          drop.vy = 900 + random() * 460;
          drop.len = 12 + random() * 16;
          drop.alpha = 0.28 + random() * 0.36;
          drop.color = RAIN_COLORS[Math.floor(random() * RAIN_COLORS.length)];
          drop.thick = 0.7 + random() * 0.9;
        }
        drop.y += drop.vy * dt;
        drop.x += state.wind * 90 * dt;
        if (drop.x < -30) drop.x += VIEW.width + 60;
        else if (drop.x > VIEW.width + 30) drop.x -= VIEW.width + 60;
        const tileX = Math.floor((cam.x + drop.x) / TILE);
        const top = game.world.groundTop[tileX];
        const surfaceY = top >= 0 ? top * TILE - cam.y : VIEW.height + 40;
        if (drop.y >= surfaceY) {
          // Only a share of the drops claim a splash: the pool behind it is shared with the
          // player's own effects, and a hundred ripples a second would starve the pick-swing.
          if (random() < 0.3) splash(game, drop);
          drop.y = -20 - random() * 80;
          drop.x = random() * VIEW.width;
        }
      }
      for (let i = count; i < RAIN_POOL; i += 1) rain[i].active = false;
    } else {
      for (const drop of rain) drop.active = false;
    }

    // Snow: star-snow drifts around the hanging island, slow and glittering.
    if (state.snowfall > 0.02) {
      const count = Math.ceil(SNOW_POOL * state.snowfall);
      for (let i = 0; i < count; i += 1) {
        const flake = snow[i];
        if (!flake.active) {
          flake.active = true;
          flake.x = random() * VIEW.width;
          flake.y = -20;
          flake.vx = (random() - 0.5) * 24;
          flake.vy = 18 + random() * 30;
          flake.phase = random() * TAU;
          flake.speed = 0.6 + random() * 1.4;
          flake.size = 0.9 + random() * 1.8;
          flake.alpha = 0.4 + random() * 0.5;
          flake.color = SNOW_COLORS[Math.floor(random() * SNOW_COLORS.length)];
          flake.twinkle = random() * TAU;
          flake.sparkle = random() < 0.4;
        }
        flake.phase += dt * flake.speed;
        flake.twinkle += dt * 3.4;
        flake.x += (flake.vx + Math.sin(flake.phase) * 16 + state.wind * 34) * dt;
        flake.y += flake.vy * dt;
        if (flake.x < -30) flake.x += VIEW.width + 60;
        else if (flake.x > VIEW.width + 30) flake.x -= VIEW.width + 60;
        if (flake.y > VIEW.height + 30) {
          flake.y = -20 - random() * 60;
          flake.x = random() * VIEW.width;
        }
        // A flake that catches the light throws a tiny sparkle into the impact layer.
        if (flake.sparkle && flake.y > 60 && flake.y < VIEW.height - 80) {
          state.sparkleTimer -= dt;
          if (state.sparkleTimer <= 0) {
            state.sparkleTimer = 0.16 + random() * 0.3;
            const wx = (cam.x + flake.x) / TILE;
            const wy = (cam.y + flake.y) / TILE;
            if (game.fx !== undefined && game.fx.snowSparkle !== undefined) game.fx.snowSparkle(wx, wy);
          }
        }
      }
      for (let i = count; i < SNOW_POOL; i += 1) snow[i].active = false;
    } else {
      for (const flake of snow) flake.active = false;
    }
  }

  // ---------------------------------------------------------------- drawing

  function drawRain(ctx) {
    ctx.save();
    ctx.lineCap = 'round';
    const wind = state.wind;
    for (const drop of rain) {
      if (!drop.active) continue;
      const x = drop.x;
      const y = drop.y;
      const slant = wind * 0.24;
      ctx.globalAlpha = drop.alpha * (0.5 + state.intensity * 0.7);
      ctx.strokeStyle = drop.color;
      ctx.lineWidth = drop.thick;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + drop.len * slant, y + drop.len);
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function drawSheen(ctx, game) {
    const cam = game.camera;
    const world = game.world;
    const clock = game.run.clock;
    const left = Math.max(0, Math.floor(cam.x / TILE) - 1);
    const right = Math.min(world.width - 1, Math.ceil((cam.x + VIEW.width) / TILE) + 1);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let x = left; x <= right; x += 1) {
      const top = world.groundTop[x];
      if (top < 2) continue;
      const sx = x * TILE - cam.x;
      const sy = top * TILE - cam.y;
      if (sy < -20 || sy > VIEW.height + 20) continue;
      const shimmer = 0.5 + 0.5 * Math.sin(clock * 2.1 + x * 0.9);
      ctx.globalAlpha = state.wetness * (0.05 + shimmer * 0.09);
      ctx.fillStyle = '#aee8ff';
      ctx.fillRect(sx, sy - 3, TILE, 2);
      if (x % 5 === 0) {
        ctx.globalAlpha = state.wetness * 0.05;
        ctx.fillRect(sx + 4, sy - 8, 1, 5);
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function drawSnow(ctx) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const flake of snow) {
      if (!flake.active) continue;
      const pulse = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(flake.twinkle));
      ctx.globalAlpha = flake.alpha * pulse * (0.5 + state.intensity * 0.7);
      ctx.fillStyle = flake.color;
      ctx.beginPath();
      ctx.arc(flake.x, flake.y, flake.size, 0, TAU);
      ctx.fill();
      if (flake.sparkle && pulse > 0.8) {
        ctx.globalAlpha *= 0.7;
        ctx.fillRect(flake.x - flake.size * 3, flake.y - 0.4, flake.size * 6, 0.8);
        ctx.fillRect(flake.x - 0.4, flake.y - flake.size * 3, 0.8, flake.size * 6);
      }
    }
    ctx.restore();
  }

  function drawWind(ctx, clock) {
    if (state.intensity < 0.22) return;
    ctx.save();
    ctx.lineCap = 'round';
    for (const streak of streaks) {
      const span = VIEW.width + 300;
      const drift = (clock * streak.speed + streak.x) % span;
      const x = drift - 150;
      const y = streak.y + Math.sin(clock * 0.9 + streak.phase) * 18;
      ctx.globalAlpha = 0.05 + state.intensity * 0.07;
      ctx.strokeStyle = '#dff4ff';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + streak.len * 0.5, y - 8, x + streak.len, y + 3);
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /** Rain, snow and gust streaks, painted in screen space over the islands. */
  function draw(ctx, game) {
    const clock = game.run.clock;
    if (state.wetness > 0.02) drawRain(ctx);
    if (state.wetness > 0.26) drawSheen(ctx, game);
    if (state.snowfall > 0.02) drawSnow(ctx);
    if (state.kind === 'wind' && state.intensity > 0.1) drawWind(ctx, clock);
  }

  return {
    update,
    draw,
    reset,
    force,
    /** A frozen snapshot for ambient.js, particles.js and the smoke test. */
    get() {
      return {
        kind: state.kind,
        intensity: state.intensity,
        wind: state.wind,
        gust: state.gust,
        wetness: state.wetness,
        snow: state.snowfall,
      };
    },
    /** Convenience predicates, so call sites do not build an object just to ask one question. */
    is(kind) {
      return state.kind === kind;
    },
    raining() {
      return state.wetness > 0.12;
    },
    snowing() {
      return state.snowfall > 0.12;
    },
    gust() {
      return state.gust;
    },
    /** How hard the wind leans the grass, leaves and ambient motes. */
    bend() {
      return state.wind * (0.45 + state.intensity * 0.9);
    },
    info() {
      return {
        kind: state.kind,
        intensity: Number(state.intensity.toFixed(2)),
        wind: Number(state.wind.toFixed(2)),
        wetness: Number(state.wetness.toFixed(2)),
        snow: Number(state.snowfall.toFixed(2)),
        spells: state.spellCount,
      };
    },
  };
}

/** Exported for the smoke test: a short human label for each spell. */
export const WEATHER_LABELS = {
  clear: 'clear skies',
  rain: 'a gentle rain',
  snow: 'star-snow',
  wind: 'a running gust',
};
