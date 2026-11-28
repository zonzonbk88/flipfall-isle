// The living layer of Flipfall Isle. The renderer paints the islands; this module paints the life
// that keeps them from feeling like a diorama: birds crossing the high sky, leaves letting go of the
// ground island's turf, fireflies and spark motes drifting under the sky island, a chimney's soft
// smoke, wild grass and little flowers swaying in the wind, and a second, slower bank of clouds
// behind the renderer's own. Everything is procedural — no images, no files, no network — and
// everything is seeded from the world seed, so the same island always grows the same blades in the
// same places and the same birds arrive on the same beat.
//
// Cost control is the whole design. Each kind of life is a fixed pool of plain objects, allocated
// once when the world is built and then recycled forever; the hot loop only writes numbers into
// existing fields, never creates arrays, closures or colour strings per frame. World-anchored life
// lives in tile coordinates and is converted through the camera once, screen-anchored life (clouds,
// birds) lives in pixels. Gravity is a signed scalar here as everywhere else in the game: leaves
// fall toward it, motes and smoke rise against it, and the grass leans away from the wind, not from
// the flip.
//
// Two neighbours feed this layer. weather.js publishes a gust, a wetness and a snowfall: the wind
// leans the grass and throws the leaves further, rain shortens the leaf fall and lights a new pool
// of blue-white motes along the ground, and star-snow leaves pale specks turning in the air. The day
// cycle publishes its hour: at dusk and night the ordinary motes warm and brighten, and the ones
// that were already green become the fireflies the isle is known for.

import { TILE, VIEW } from './config.js';
import { createRandom } from './random.js';
import { tileHash } from './world.js';

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Pool sizes. Small on purpose: the scene reads as alive without a particle budget. */
const LEAF_POOL = 42;
const MOTE_POOL = 56;
const SMOKE_POOL = 26;
const BIRD_POOL = 12;
const CLOUD_POOL = 9;
/** Weather-lit motes: rain sparks near the turf, pale snow specks near the hanging isle. */
const DRIFT_POOL = 34;

/** How many seconds of ambience a single frame may advance, even after a stall. */
const MAX_STEP = 0.05;

/** A small seeded generator, separate from the world's so ambience never disturbs generation. */
function ambienceRandom(seed) {
  return createRandom((seed ^ 0x9e3779b9) >>> 0);
}

export function createAmbient(seed, world) {
  const random = ambienceRandom(seed);
  const state = {
    seed,
    world,
    clock: 0,
    lastClock: null,
    leafTimer: 0,
    smokeTimer: 0,
    flockTimer: 5,
    gust: 0,
    wind: 0,
    rain: false,
    snow: false,
    night: false,
    moteLight: 1,
    driftTimer: 0,
    driftKind: 0,
  };

  // ---------------------------------------------------------------- pools

  const leaves = [];
  for (let i = 0; i < LEAF_POOL; i += 1) {
    leaves.push({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      spin: 0,
      spinRate: 0,
      phase: 0,
      sway: 0,
      life: 0,
      fade: 1,
      size: 1,
      hue: 0,
    });
  }

  const motes = [];
  for (let i = 0; i < MOTE_POOL; i += 1) {
    motes.push({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      phase: 0,
      speed: 0,
      size: 1,
      green: false,
      life: 0,
      maxLife: 1,
    });
  }

  const smoke = [];
  for (let i = 0; i < SMOKE_POOL; i += 1) {
    smoke.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 1, drift: 0 });
  }

  const birds = [];
  for (let i = 0; i < BIRD_POOL; i += 1) {
    birds.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, flap: 0, size: 1, lean: 0, life: 0 });
  }

  // Weather motes live in the same tile space as leaves and grass, but they belong to the air
  // rather than to a surface: rain sparks hover just above the turf, snow specks turn under the
  // sky isle. One pool, two palettes, decided at spawn time and never re-read from the weather.
  const drift = [];
  for (let i = 0; i < DRIFT_POOL; i += 1) {
    drift.push({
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
      kind: 0,
    });
  }

  const clouds = [];
  for (let i = 0; i < CLOUD_POOL; i += 1) {
    clouds.push({
      x: random() * (VIEW.width + 620),
      y: 48 + random() * 330,
      w: 120 + random() * 210,
      h: 16 + random() * 26,
      speed: 2.2 + random() * 4.5,
      parallax: 0.08 + random() * 0.22,
      alpha: 0.035 + random() * 0.05,
      wobble: random() * TAU,
    });
  }

  // ---------------------------------------------------------------- grass, built once per world

  const tufts = [];
  const vents = [];

  function buildTufts() {
    tufts.length = 0;
    const w = world.width;
    for (let x = 0; x < w; x += 1) {
      const top = world.groundTop[x];
      if (top >= 1 && world.get(x, top - 1) === 0) {
        tufts.push({
          x: x + 0.2 + tileHash(x, 7, 31) * 0.6,
          y: top,
          dir: 1,
          phase: tileHash(x, 3, 5) * TAU,
          blades: 2 + Math.floor(tileHash(x, 5, 7) * 3),
          height: 4 + tileHash(x, 9, 11) * 5,
          flower: tileHash(x, 13, 17) > 0.87,
          flowerHue: tileHash(x, 19, 23),
          lean: tileHash(x, 29, 37) - 0.5,
        });
      }
      const bottom = world.skyBottomRow[x];
      if (bottom > 0 && bottom + 1 < world.height && world.get(x, bottom + 1) === 0) {
        tufts.push({
          x: x + 0.2 + tileHash(x, 41, 43) * 0.6,
          y: bottom + 1,
          dir: -1,
          phase: tileHash(x, 47, 53) * TAU,
          blades: 2 + Math.floor(tileHash(x, 59, 61) * 3),
          height: 3 + tileHash(x, 67, 71) * 4,
          flower: tileHash(x, 73, 79) > 0.9,
          flowerHue: tileHash(x, 83, 89),
          lean: tileHash(x, 97, 101) - 0.5,
        });
      }
    }

    // Three hearths: the shrine's crown and the two crystal-canopied trees. Smoke is emitted from
    // whichever of them is actually visible, which makes the isle feel inhabited even after mining.
    const shrine = world.shrine;
    vents.length = 0;
    if (shrine !== undefined) {
      const top = world.groundTop[shrine.x];
      if (top >= 0) vents.push({ x: shrine.x + 0.5, y: top - 4.4 });
    }
    for (const dx of [-16, 16]) {
      const x = world.centerX + dx;
      const top = world.groundTop[x];
      if (top >= 0) vents.push({ x: x + 0.5, y: top - 5.2 });
    }
    if (vents.length === 0) vents.push({ x: world.centerX + 0.5, y: 18 });
  }

  buildTufts();

  /**
   * Put a little life on screen before the first update. A staged screenshot paints three frames
   * against a frozen clock, so without priming it would catch an empty, waiting world; a real run
   * simply sees these first leaves, motes and birds carry on from where they started.
   */
  function primeScene() {
    const cx = world.centerX;
    for (let i = 0; i < 16; i += 1) {
      const x = cx - 18 + random() * 36;
      const top = world.groundTop[Math.floor(x)];
      if (top < 2) continue;
      const leaf = leaves[i];
      leaf.active = true;
      leaf.x = x;
      leaf.y = top - 0.4 - random() * 6;
      leaf.vx = (random() - 0.5) * 0.4;
      leaf.vy = 0.2 + random() * 0.3;
      leaf.spin = random() * TAU;
      leaf.spinRate = (random() - 0.5) * 2.2;
      leaf.phase = random() * TAU;
      leaf.sway = 0.25 + random() * 0.5;
      leaf.life = 5 + random() * 5;
      leaf.fade = 1;
      leaf.size = 1.3 + random() * 1.4;
      leaf.hue = random();
    }
    for (let i = 0; i < 34; i += 1) {
      const x = cx - 16 + random() * 32;
      const bottom = world.skyBottomRow[Math.floor(x)];
      const mote = motes[i];
      mote.active = true;
      mote.x = x;
      mote.y = (bottom > 2 ? bottom + 0.5 : 16) + random() * 7;
      mote.vx = (random() - 0.5) * 0.3;
      mote.phase = random() * TAU;
      mote.speed = 0.6 + random() * 1.3;
      mote.size = 0.9 + random() * 1.6;
      mote.green = random() < 0.4;
      mote.maxLife = 7 + random() * 6;
      mote.life = mote.maxLife;
    }
    // A flock already halfway across the high sky.
    for (let i = 0; i < 5; i += 1) {
      const bird = birds[i];
      bird.active = true;
      bird.x = VIEW.width * 0.22 + i * 44 + random() * 10;
      bird.y = 150 + i * 9 + random() * 24;
      bird.vx = 96 + random() * 24;
      bird.vy = (random() - 0.5) * 6;
      bird.flap = random() * TAU;
      bird.size = 0.85 + random() * 0.5;
      bird.lean = (random() - 0.5) * 0.3;
      bird.life = 30;
    }
    // A few puffs already climbing from the hearths.
    for (let i = 0; i < 5 && i < vents.length * 2; i += 1) {
      const puff = smoke[i];
      const vent = vents[i % vents.length];
      puff.active = true;
      puff.x = vent.x + (random() - 0.5) * 0.4;
      puff.y = vent.y - 0.5 - random() * 2.4;
      puff.vx = (random() - 0.5) * 0.15;
      puff.vy = -0.2 - random() * 0.15;
      puff.life = 1.2 + random() * 2.4;
      puff.maxLife = puff.life;
      puff.size = 1.2 + random() * 1.4;
      puff.drift = random() * TAU;
    }
  }

  primeScene();

  // ---------------------------------------------------------------- spawning helpers

  function visibleSurfaceColumn() {
    const cam = state.worldCamera;
    const left = Math.floor((cam.x + 20) / TILE);
    const right = Math.ceil((cam.x + VIEW.width - 20) / TILE);
    const width = Math.max(1, right - left);
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const x = left + Math.floor(random() * width);
      const top = world.groundTop[x];
      if (top > 2) return { x: x + random(), y: top - 0.1 };
    }
    return null;
  }

  function spawnLeaf(cam, gravity) {
    const spot = visibleSurfaceColumn();
    if (spot === null) return;
    for (let i = 0; i < LEAF_POOL; i += 1) {
      const leaf = leaves[i];
      if (leaf.active) continue;
      leaf.active = true;
      leaf.x = spot.x;
      leaf.y = spot.y;
      leaf.vx = (random() - 0.5) * 0.5;
      leaf.vy = gravity * (0.15 + random() * 0.25);
      leaf.spin = random() * TAU;
      leaf.spinRate = (random() - 0.5) * 2.4;
      leaf.phase = random() * TAU;
      leaf.sway = 0.25 + random() * 0.55;
      leaf.life = 5 + random() * 6;
      leaf.fade = 1;
      leaf.size = 1.3 + random() * 1.5;
      leaf.hue = random();
      return;
    }
  }

  function skyAnchor() {
    const cam = state.worldCamera;
    const left = Math.floor(cam.x / TILE);
    const right = Math.ceil((cam.x + VIEW.width) / TILE);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const x = left + Math.floor(random() * Math.max(1, right - left));
      const bottom = world.skyBottomRow[x];
      if (bottom > 2) {
        return { x: x + random(), y: bottom + 0.2 + random() * 5 };
      }
    }
    return { x: world.centerX + (random() - 0.5) * 24, y: 17 + random() * 6 };
  }

  function spawnMote() {
    for (let i = 0; i < MOTE_POOL; i += 1) {
      const mote = motes[i];
      if (mote.active) continue;
      const at = skyAnchor();
      mote.active = true;
      mote.x = at.x;
      mote.y = at.y;
      mote.vx = (random() - 0.5) * 0.35;
      mote.vy = 0.1 + random() * 0.28;
      mote.phase = random() * TAU;
      mote.speed = 0.6 + random() * 1.4;
      mote.size = 0.9 + random() * 1.7;
      mote.green = random() < 0.4;
      mote.maxLife = 6 + random() * 8;
      mote.life = mote.maxLife;
      return;
    }
  }

  /** One weather-lit mote: `kind` 0 is rain, 1 is star-snow. */
  function spawnDrift(kind) {
    for (let i = 0; i < DRIFT_POOL; i += 1) {
      const mote = drift[i];
      if (mote.active) continue;
      const cam = state.worldCamera;
      const left = Math.floor(cam.x / TILE);
      const right = Math.ceil((cam.x + VIEW.width) / TILE);
      const x = left + random() * Math.max(1, right - left);
      if (kind === 0) {
        // A rain spark sits low over the ground isle, close enough to read as reflected lamp-light.
        const top = world.groundTop[clamp(Math.floor(x), 0, world.width - 1)];
        if (top < 2) return;
        mote.x = x;
        mote.y = top - 0.2 - random() * 2.2;
        mote.vy = -0.1 - random() * 0.3;
      } else {
        const bottom = world.skyBottomRow[clamp(Math.floor(x), 0, world.width - 1)];
        mote.x = x;
        mote.y = (bottom > 2 ? bottom : 17) + 0.4 + random() * 4.5;
        mote.vy = 0.08 + random() * 0.22;
      }
      mote.active = true;
      mote.vx = (random() - 0.5) * 0.4;
      mote.phase = random() * TAU;
      mote.speed = 0.7 + random() * 1.6;
      mote.size = 0.7 + random() * 1.3;
      mote.maxLife = 2.4 + random() * 3.2;
      mote.life = mote.maxLife;
      mote.kind = kind;
      return;
    }
  }

  function spawnSmoke(gravity) {
    for (let i = 0; i < SMOKE_POOL; i += 1) {
      const puff = smoke[i];
      if (puff.active) continue;
      const vent = vents[Math.floor(random() * vents.length)];
      puff.active = true;
      puff.x = vent.x + (random() - 0.5) * 0.5;
      puff.y = vent.y;
      puff.vx = (random() - 0.5) * 0.2;
      puff.vy = -gravity * (0.22 + random() * 0.28);
      puff.life = 3.2 + random() * 2.4;
      puff.maxLife = puff.life;
      puff.size = 1.1 + random() * 1.3;
      puff.drift = random() * TAU;
      return;
    }
  }

  function spawnFlock() {
    const count = 3 + Math.floor(random() * 4);
    const fromLeft = random() < 0.5;
    const baseY = 120 + random() * 190;
    const speed = 80 + random() * 60;
    let placed = 0;
    for (let i = 0; i < BIRD_POOL && placed < count; i += 1) {
      const bird = birds[i];
      if (bird.active) continue;
      bird.active = true;
      bird.x = (fromLeft ? -60 : VIEW.width + 60) - (fromLeft ? 1 : -1) * placed * (34 + random() * 30);
      bird.y = baseY + (random() - 0.5) * 46 + placed * (random() - 0.5) * 12;
      bird.vx = (fromLeft ? 1 : -1) * (speed + random() * 30);
      bird.vy = (random() - 0.5) * 8;
      bird.flap = random() * TAU;
      bird.size = 0.8 + random() * 0.7;
      bird.lean = (random() - 0.5) * 0.35;
      bird.life = 30;
      placed += 1;
    }
    // Flocks return at a lazy, irregular interval, but always on the seeded sequence. Rain keeps
    // them on the ground longer; a clear hour is when the sky belongs to them.
    state.flockTimer = (11 + random() * 15) * (state.rain ? 1.9 : 1);
  }

  // ---------------------------------------------------------------- update

  /** One ambience step. The renderer has no delta, so the game clock is differenced here. */
  function update(game) {
    const clock = game.run.clock;
    state.worldCamera = game.camera;
    if (state.lastClock === null || clock < state.lastClock - 1) {
      state.lastClock = clock;
      return;
    }
    let dt = clock - state.lastClock;
    state.lastClock = clock;
    if (dt <= 0) return;
    if (dt > MAX_STEP) dt = MAX_STEP;
    state.clock += dt;

    const gravity = game.gravity < 0 ? -1 : 1;
    // Two detuned sines make a slow, irregular gust that never grows with time; the weather adds
    // its own running gust and wetness on top, read once per frame so the hot loop stays scalar.
    state.gust = Math.sin(state.clock * 0.19) * 1.4 + Math.sin(state.clock * 0.47 + 1.3) * 0.6;
    const weather = game.weather;
    if (weather !== undefined) {
      state.wind = weather.bend();
      state.rain = weather.raining();
      state.snow = weather.snowing();
    }
    const day = game.day;
    if (day !== undefined) {
      state.night = day.isNight();
      state.moteLight = day.moteLight();
    }
    const windAbs = Math.min(1.4, Math.abs(state.wind));

    // Leaves: let go every fraction of a second, then tumble with the live gravity. Wind hurries
    // them off the turf and rain weighs the fall down; a calm hour is the slow, patient version.
    state.leafTimer -= dt;
    if (state.leafTimer <= 0) {
      if (!state.rain || random() < 0.55) spawnLeaf(state.worldCamera, gravity);
      const hurry = 1 - windAbs * 0.34;
      state.leafTimer = (0.28 + random() * 0.5) * Math.max(0.35, hurry);
    }
    for (let i = 0; i < leaves.length; i += 1) {
      const leaf = leaves[i];
      if (!leaf.active) continue;
      leaf.life -= dt;
      if (leaf.life <= 0) {
        leaf.active = false;
        continue;
      }
      leaf.phase += dt * 1.8;
      leaf.spin += leaf.spinRate * dt;
      leaf.vx += (Math.sin(leaf.phase) * leaf.sway + state.wind * 1.6) * dt;
      leaf.vy += state.wind * 0.12 * gravity * dt;
      leaf.vx *= 1 - dt * 0.7;
      leaf.vy += gravity * 1.4 * dt;
      leaf.x += leaf.vx * dt;
      leaf.y += leaf.vy * dt;
      leaf.fade = clamp(leaf.life, 0, 1);
    }

    // Motes: fireflies that climb against gravity and loop back to the sky isle when they stray.
    let motesActive = 0;
    for (let i = 0; i < motes.length; i += 1) if (motes[i].active) motesActive += 1;
    // Wet air carries more light; a clear noon carries least. Night lifts the count again.
    const moteRate = dt * (3.4 + (state.rain ? 3.2 : 0) + (state.night ? 1.8 : 0));
    if (motesActive < MOTE_POOL - 4) {
      if (random() < moteRate) spawnMote();
      if (state.rain && random() < dt * 2.4) spawnMote();
    }
    for (let i = 0; i < motes.length; i += 1) {
      const mote = motes[i];
      if (!mote.active) continue;
      mote.life -= dt;
      if (mote.life <= 0) {
        mote.active = false;
        continue;
      }
      mote.phase += dt * mote.speed;
      mote.vy = (0.08 + 0.16 * (0.5 + 0.5 * Math.sin(mote.phase))) * -gravity;
      mote.x += (mote.vx + Math.sin(mote.phase * 0.7) * 0.12 + state.wind * 0.22) * dt;
      mote.y += mote.vy * dt;
      if (mote.life < 1) mote.size *= 1 - dt * 1.5;
    }

    // Smoke: a slow chimney column above each hearth, leaning with the gust and thinned by rain.
    state.smokeTimer -= dt;
    if (state.smokeTimer <= 0) {
      if (!state.rain || random() < 0.5) spawnSmoke(gravity);
      state.smokeTimer = (0.55 + random() * 0.75) * (state.rain ? 1.5 : 1);
    }
    for (let i = 0; i < smoke.length; i += 1) {
      const puff = smoke[i];
      if (!puff.active) continue;
      puff.life -= dt;
      if (puff.life <= 0) {
        puff.active = false;
        continue;
      }
      puff.drift += dt * 0.6;
      puff.x += (puff.vx + Math.sin(puff.drift) * 0.08 + state.wind * 0.46) * dt;
      puff.y += puff.vy * dt;
      puff.size += dt * 0.9;
      puff.vy *= 1 - dt * 0.15;
    }

    // Weather motes: rain sparks low over the turf, star-snow specks under the sky isle. They are
    // deliberately short-lived, so a spell ending empties the air within a couple of seconds.
    const weatherKind = state.snow ? 1 : state.rain ? 0 : -1;
    if (weatherKind >= 0) {
      state.driftTimer -= dt;
      if (state.driftTimer <= 0) {
        state.driftKind = weatherKind;
        spawnDrift(state.driftKind);
        state.driftTimer = 0.12 + random() * 0.28;
      }
    }
    for (let i = 0; i < drift.length; i += 1) {
      const mote = drift[i];
      if (!mote.active) continue;
      mote.life -= dt;
      if (mote.life <= 0 || (mote.kind === 0 && !state.rain) || (mote.kind === 1 && !state.snow)) {
        mote.active = false;
        continue;
      }
      mote.phase += dt * mote.speed;
      mote.x += (mote.vx + Math.sin(mote.phase * 0.8) * 0.16 + state.wind * 0.3) * dt;
      mote.y += motyDirection(mote, dt, gravity);
    }

    // Birds: long, straight crossings, a beat apart, with no reaction to the flip at all.
    state.flockTimer -= dt;
    if (state.flockTimer <= 0) spawnFlock();
    for (let i = 0; i < birds.length; i += 1) {
      const bird = birds[i];
      if (!bird.active) continue;
      bird.life -= dt;
      bird.x += bird.vx * dt;
      bird.y += bird.vy * dt;
      bird.flap += dt * 8.5;
      if (bird.x < -160 || bird.x > VIEW.width + 160 || bird.life <= 0) bird.active = false;
    }
  }

  /** Weather motes rise against the live gravity, and rain sparks sink slowly beside them. */
  function motyDirection(mote, dt, gravity) {
    if (mote.kind === 0) return mote.vy * dt;
    return (0.1 + 0.2 * (0.5 + 0.5 * Math.sin(mote.phase))) * -gravity * dt;
  }

  // ---------------------------------------------------------------- drawing

  function worldX(tileX, cam) {
    return tileX * TILE - cam.x;
  }

  function worldY(tileY, cam) {
    return tileY * TILE - cam.y;
  }

  /** Clouds and birds: everything that belongs behind the islands. */
  function back(ctx, game) {
    const cam = game.camera;
    const clock = game.run.clock;
    const mix = game.skyMix;

    // A second cloud bank, slower and fainter than the renderer's, for depth.
    for (let i = 0; i < clouds.length; i += 1) {
      const cloud = clouds[i];
      const span = VIEW.width + 760;
      const x = (((cloud.x + clock * cloud.speed - cam.x * cloud.parallax) % span) + span) % span - 380;
      const y = cloud.y + Math.sin(clock * 0.11 + cloud.wobble) * 4 - mix * 14;
      ctx.globalAlpha = cloud.alpha * (1 - mix * 0.25) * (state.night ? 0.5 : 1);
      ctx.fillStyle = state.night ? '#b9c4ea' : mix > 0.5 ? '#e6c8ff' : '#d9efff';
      ctx.beginPath();
      ctx.ellipse(x, y, cloud.w * 0.34, cloud.h, 0, 0, TAU);
      ctx.ellipse(x - cloud.w * 0.22, y + cloud.h * 0.3, cloud.w * 0.24, cloud.h * 0.8, 0, 0, TAU);
      ctx.ellipse(x + cloud.w * 0.24, y + cloud.h * 0.24, cloud.w * 0.27, cloud.h * 0.75, 0, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Birds: small dark chevrons, wings beating, very slightly shifted by the camera.
    const ink = state.night ? 'rgba(18, 24, 56, 0.62)' : mix > 0.5 ? 'rgba(38, 20, 54, 0.6)' : 'rgba(14, 40, 52, 0.52)';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    for (let i = 0; i < birds.length; i += 1) {
      const bird = birds[i];
      if (!bird.active) continue;
      const x = bird.x - cam.x * 0.06;
      const y = bird.y;
      const flap = Math.sin(bird.flap) * 2.6 * bird.size;
      const wing = 5.5 * bird.size;
      const lean = bird.lean * 3;
      ctx.beginPath();
      ctx.moveTo(x - wing, y + flap + lean);
      ctx.quadraticCurveTo(x - wing * 0.4, y - 2.2 - flap * 0.3, x, y);
      ctx.quadraticCurveTo(x + wing * 0.4, y - 2.2 - flap * 0.3, x + wing, y + flap - lean);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }

  /** Grass, leaves, smoke and motes: everything that lives in front of the islands. */
  function front(ctx, game) {
    const cam = game.camera;
    const clock = game.run.clock;

    // Wild grass on the turf edges of both islands. A tall, thin fan, leaning on the gust.
    ctx.lineCap = 'round';
    for (let i = 0; i < tufts.length; i += 1) {
      const tuft = tufts[i];
      const px = tuft.x * TILE - cam.x;
      if (px < -40 || px > VIEW.width + 40) continue;
      const py = tuft.y * TILE - cam.y;
      if (py < -20 || py > VIEW.height + 20) continue;
      const wind = Math.sin(clock * 1.25 + tuft.phase + tuft.x * 0.09) * 1.5 + state.gust + state.wind * 6;
      const lean = wind * 0.55 + tuft.lean * 2;
      const base = tuft.dir > 0 ? py + 2 : py - 2;
      const sign = -tuft.dir;
      ctx.strokeStyle = 'rgba(126, 235, 186, 0.6)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let b = 0; b < tuft.blades; b += 1) {
        const offset = (b - (tuft.blades - 1) / 2) * 2.3;
        const sway = lean + Math.sin(clock * 2 + tuft.phase + b) * 0.7;
        ctx.moveTo(px + offset, base);
        ctx.quadraticCurveTo(
          px + offset + sway * 0.5,
          base + sign * tuft.height * 0.55,
          px + offset + sway,
          base + sign * tuft.height,
        );
      }
      ctx.stroke();
      if (tuft.flower) {
        const fx = px + lean;
        const fy = base + sign * tuft.height;
        ctx.fillStyle = tuft.flowerHue > 0.5 ? 'rgba(255, 210, 130, 0.8)' : 'rgba(255, 158, 186, 0.8)';
        ctx.beginPath();
        ctx.arc(fx, fy, 1.4, 0, TAU);
        ctx.fill();
      }
    }
    ctx.lineCap = 'butt';

    // Leaves. Under the flipped gravity they let go upward, toward the violet ceiling.
    for (let i = 0; i < leaves.length; i += 1) {
      const leaf = leaves[i];
      if (!leaf.active) continue;
      const x = worldX(leaf.x, cam);
      const y = worldY(leaf.y, cam);
      if (x < -20 || x > VIEW.width + 20 || y < -20 || y > VIEW.height + 20) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(leaf.spin);
      ctx.globalAlpha = 0.28 + leaf.fade * 0.55;
      // At night a leaf catches only the isle's own light; in rain it is darker and heavier.
      const shade = state.rain ? 0.72 : state.night ? 0.66 : 0.9;
      ctx.fillStyle =
        leaf.hue > 0.62
          ? `rgba(255, 190, 112, ${shade})`
          : leaf.hue > 0.3
            ? `rgba(120, 226, 166, ${shade})`
            : `rgba(206, 238, 156, ${shade})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, leaf.size * 1.35, leaf.size * 0.62, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    // Chimney smoke: soft, expanding, near-white puffs that lean as they climb.
    for (let i = 0; i < smoke.length; i += 1) {
      const puff = smoke[i];
      if (!puff.active) continue;
      const x = worldX(puff.x, cam);
      const y = worldY(puff.y, cam);
      if (x < -60 || x > VIEW.width + 60 || y < -60 || y > VIEW.height + 60) continue;
      const t = puff.life / puff.maxLife;
      ctx.globalAlpha = 0.13 * t;
      ctx.fillStyle = game.skyMix > 0.5 ? '#f1e3ff' : '#f4efe4';
      ctx.beginPath();
      ctx.arc(x, y, puff.size * TILE * 0.5, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Motes and fireflies. Additive, so they read as light rather than paint.
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < motes.length; i += 1) {
      const mote = motes[i];
      if (!mote.active) continue;
      const x = worldX(mote.x, cam);
      const y = worldY(mote.y, cam);
      if (x < -20 || x > VIEW.width + 20 || y < -20 || y > VIEW.height + 20) continue;
      const pulse = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(mote.phase * 2.1));
      const fade = clamp(mote.life * 0.7, 0, 1);
      // By day motes are dust; at night the green ones turn into fireflies and the warm ones into
      // lantern specks. Rain adds a cool halo without washing the hour's colour away.
      const green = mote.green;
      ctx.globalAlpha = pulse * fade * 0.85 * state.moteLight;
      ctx.fillStyle = green ? (state.night ? '#a8ffcf' : '#b9f0d5') : state.rain ? '#d8f2ff' : '#ffe7a8';
      ctx.beginPath();
      ctx.arc(x, y, mote.size * (1 + pulse * 0.4) * (state.night ? 1.15 : 1), 0, TAU);
      ctx.fill();
      ctx.globalAlpha = pulse * fade * state.moteLight * (state.night ? 0.26 : 0.16);
      ctx.beginPath();
      ctx.arc(x, y, mote.size * (state.night ? 5 : 4.2), 0, TAU);
      ctx.fill();
    }

    // Weather motes last: rain sparks are blue-white and close to the ground, snow specks are pale
    // and turn slowly. Both fade with the spell, so the air clears when the shower passes.
    for (let i = 0; i < drift.length; i += 1) {
      const mote = drift[i];
      if (!mote.active) continue;
      const x = worldX(mote.x, cam);
      const y = worldY(mote.y, cam);
      if (x < -20 || x > VIEW.width + 20 || y < -20 || y > VIEW.height + 20) continue;
      const t = clamp(mote.life / mote.maxLife, 0, 1);
      const pulse = 0.5 + 0.5 * Math.sin(mote.phase * 2.4);
      ctx.globalAlpha = (0.22 + pulse * 0.5) * Math.min(1, t * 1.8);
      ctx.fillStyle = mote.kind === 0 ? '#cfeaff' : '#eaf4ff';
      ctx.beginPath();
      ctx.arc(x, y, mote.size * (0.7 + pulse * 0.5), 0, TAU);
      ctx.fill();
      if (mote.kind === 1) {
        ctx.globalAlpha *= 0.6;
        ctx.fillRect(x - mote.size * 2.2, y - 0.3, mote.size * 4.4, 0.6);
        ctx.fillRect(x - 0.3, y - mote.size * 2.2, 0.6, mote.size * 4.4);
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  return {
    /** Advance the ambience; call once per drawn frame with the live game. */
    update,
    back,
    front,
    /** A tiny readout for the maker's console and the smoke test. */
    counts() {
      let leafCount = 0;
      let moteCount = 0;
      let birdCount = 0;
      let driftCount = 0;
      for (let i = 0; i < leaves.length; i += 1) leafCount += leaves[i].active ? 1 : 0;
      for (let i = 0; i < motes.length; i += 1) moteCount += motes[i].active ? 1 : 0;
      for (let i = 0; i < birds.length; i += 1) birdCount += birds[i].active ? 1 : 0;
      for (let i = 0; i < drift.length; i += 1) driftCount += drift[i].active ? 1 : 0;
      return {
        leaves: leafCount,
        motes: moteCount,
        birds: birdCount,
        drift: driftCount,
        tufts: tufts.length,
        clouds: clouds.length,
        wind: Number(state.wind.toFixed(2)),
      };
    },
  };
}
