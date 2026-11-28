// Flipfall Isle's rules and one loop step: the 25-second gravity clock and its warning, mining with
// the mouse, placing from the six-slot hotbar, loose sand, particles, score, the shrine win, the void
// and three hearts. It also owns the camera, which is what turns the mouse into a tile.

import {
  AIR,
  BEACON,
  BLOCK_INFO,
  CAMERA_Y,
  FLIP_PERIOD,
  FLIP_WARNING,
  GEM,
  GEM_TOTAL,
  GROUND,
  HOTBAR,
  MAX_HEARTS,
  MODE,
  PLAYER,
  TILE,
  VIEW,
} from './config.js';
import { createRandom } from './random.js';
import { createPlayer, playerCenter, respawnPlayer, updatePlayer } from './player.js';
import { createAudio } from './audio.js';
import { createDayCycle } from './daycycle.js';
import { createMusic } from './music.js';
import { createParticles } from './particles.js';
import { createQuests } from './quests.js';
import { createWeather } from './weather.js';
import { createWorld } from './world.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** The score before a win's time bonus: gems and blocks placed. */
export function scoreOf(run) {
  return run.gems * 100 + run.blocksPlaced * 2;
}

export function createGame(seed) {
  const game = { seed, audio: createAudio() };
  game.music = createMusic(game.audio);
  // The three atmosphere systems share the run clock but never write to the simulation.
  game.day = createDayCycle(seed);
  game.weather = createWeather(seed);
  game.quests = createQuests(seed);
  resetGame(game, seed);
  return game;
}

function makeRun(mode) {
  return {
    mode,
    gems: 0,
    hearts: MAX_HEARTS,
    blocksPlaced: 0,
    elapsed: 0,
    clock: 0,
    flipTimer: FLIP_PERIOD,
    warned: false,
    flips: 0,
    timeBonus: 0,
    finalScore: 0,
    message: '',
    messageT: 0,
    hintT: 14,
  };
}

export function resetGame(game, seed = game.seed) {
  game.seed = seed;
  const random = createRandom(seed);
  game.world = createWorld(random);
  game.player = createPlayer(game.world.spawn);
  game.player.gravity = 1;
  game.gravity = 1;
  game.skyMix = 0;
  game.run = makeRun(MODE.TITLE);
  game.run.clock = 0;
  game.camera = { x: 0, y: CAMERA_Y, shake: 0 };
  game.camera.x = clamp(
    (game.player.x + game.player.w / 2) * TILE - VIEW.width / 2,
    0,
    game.world.width * TILE - VIEW.width,
  );
  game.inventory = { 1: 5, 2: 8, 3: 6, 4: 4, 5: 4, 6: 2 };
  game.slot = 0;
  game.particles = [];
  game.fx = createParticles(seed);
  game.mining = { x: -1, y: -1, progress: 0, active: false, id: 0 };
  game.mouse = { x: VIEW.width / 2, y: VIEW.height / 2 };
  game.hover = null;
  game.flipFlash = 0;
  game.hurtFlash = 0;
  game.winFlash = 0;
  game.thockT = 0;
  game.best = 0;
  game.day.reset(seed);
  game.weather.reset(seed);
  game.quests.reset(seed, game);
}

export function startRun(game) {
  resetGame(game, (game.seed * 1664525 + 1013904223) >>> 0);
  game.run.mode = MODE.PLAY;
  game.run.message = 'Ride the flip. Gather all eight.';
  game.run.messageT = 4.5;
  // Play starts the loop on the ground mood, and a fresh run brings it back up if it was ducked.
  game.music.start();
  game.music.setMood(false);
  game.music.setSoft(false);
  game.quests.beginRun();
}

/** The tile under a screen point, or null outside the world. */
export function tileUnderMouse(game, x, y) {
  const tx = Math.floor((game.camera.x + x) / TILE);
  const ty = Math.floor((game.camera.y + y) / TILE);
  if (tx < 0 || tx >= game.world.width || ty < 0 || ty >= game.world.height) return null;
  return { x: tx, y: ty };
}

function inReach(game, x, y) {
  const c = playerCenter(game.player);
  return Math.hypot(x + 0.5 - c.x, y + 0.5 - c.y) <= PLAYER.reach;
}

function spawnParticles(game, x, y, count, options = {}) {
  const { colors = ['#e8d6a8'], speed = 3, life = 0.6, size = 2, grav = 1, glow = 0, spread = 1 } = options;
  for (let i = 0; i < count; i += 1) {
    const a = Math.random() * Math.PI * 2;
    const s = speed * (0.3 + Math.random() * 0.7);
    game.particles.push({
      x: x + (Math.random() - 0.5) * 0.6 * spread,
      y: y + (Math.random() - 0.5) * 0.6 * spread,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s - (grav > 0 ? 1.2 : 0),
      life: life * (0.6 + Math.random() * 0.7),
      max: life,
      size: size * (0.6 + Math.random() * 0.8),
      color: colors[Math.floor(Math.random() * colors.length)],
      grav,
      glow,
    });
  }
}

/** Break a mined block: award it, burst it, and count a gem if it holds one. */
export function breakBlock(game, x, y) {
  const id = game.world.get(x, y);
  if (id === AIR || id === BEACON) return false;
  const info = BLOCK_INFO[id];
  if (info.hardness <= 0) return false;
  game.world.set(x, y, AIR);
  const pal = info.palette;
  spawnParticles(game, x + 0.5, y + 0.5, 12, {
    colors: [pal.base, pal.light, pal.dark],
    speed: 3.4,
    life: 0.55,
    size: 2.4,
    grav: 1,
  });
  game.audio.breakBlock();
  game.fx.miningChips(x + 0.5, y + 0.5, pal);
  game.fx.crackDust(x + 0.5, y + 0.5, pal);
  game.run.messageT = 0;
  game.quests.onBlock(game, id);
  if (id === GEM) {
    game.run.gems += 1;
    game.quests.onGem(game);
    game.audio.gem(game.run.gems - 1);
    game.fx.gemSparkle(x + 0.5, y + 0.5);
    game.winFlash = Math.max(game.winFlash, 0.35);
    spawnParticles(game, x + 0.5, y + 0.5, 26, {
      colors: ['#ffe08a', '#ffc24d', '#fff6d0'],
      speed: 5,
      life: 1.1,
      size: 2.6,
      grav: 0.1,
      glow: 1,
    });
    game.run.message = game.run.gems >= GEM_TOTAL ? 'All eight! Now stand at the shrine.' : `Star-gem ${game.run.gems} of ${GEM_TOTAL}`;
    game.run.messageT = 3.2;
  } else if (info.drop !== null) {
    game.inventory[info.drop] = (game.inventory[info.drop] ?? 0) + 1;
  }
  return true;
}

/** Place the selected hotbar block at a tile, if it is empty, adjacent and not inside the player. */
export function placeBlock(game, x, y) {
  const id = HOTBAR[game.slot];
  if (id === undefined || (game.inventory[id] ?? 0) <= 0) return false;
  if (game.world.get(x, y) !== AIR) return false;
  if (!inReach(game, x, y)) return false;
  const adjacent =
    game.world.isSolid(x - 1, y) ||
    game.world.isSolid(x + 1, y) ||
    game.world.isSolid(x, y - 1) ||
    game.world.isSolid(x, y + 1);
  if (!adjacent) return false;
  const p = game.player;
  const overlaps =
    x + 1 > p.x + 0.03 && x < p.x + p.w - 0.03 && y + 1 > p.y + 0.03 && y < p.y + p.h - 0.03;
  if (overlaps) return false;
  game.world.set(x, y, id);
  game.inventory[id] -= 1;
  game.run.blocksPlaced += 1;
  game.quests.onPlace(game);
  game.audio.place();
  const pal = BLOCK_INFO[id].palette;
  spawnParticles(game, x + 0.5, y + 0.5, 5, {
    colors: [pal.light, pal.base],
    speed: 1.4,
    life: 0.35,
    size: 1.6,
    grav: 0.4,
  });
  return true;
}

/** Break a tile immediately, at any distance: the scaffold the screenshot scenes build with. */
export function carve(game, x, y) {
  if (game.world.get(x, y) === AIR) return false;
  return breakBlock(game, x, y);
}

/** Place a block immediately, at any distance: the screenshot scenes' bridge and tower builder. */
export function setBlock(game, x, y, id) {
  if (id === AIR) {
    game.world.set(x, y, AIR);
    return true;
  }
  if (game.world.get(x, y) !== AIR) return false;
  game.world.set(x, y, id);
  if (id !== GEM) game.run.blocksPlaced += 1;
  return true;
}

function doFlip(game) {
  game.gravity *= -1;
  game.player.gravity = game.gravity;
  game.player.grounded = false;
  game.player.vy = game.gravity * 2.4;
  game.run.flips += 1;
  game.quests.onFlip(game);
  game.run.warned = false;
  game.run.flipTimer = FLIP_PERIOD;
  game.camera.shake = 1;
  game.flipFlash = 1;
  game.audio.flip(game.gravity);
  game.music.setMood(game.gravity < 0);
  const rider = playerCenter(game.player);
  game.fx.flipWave(rider.x, rider.y);
  game.run.message = game.gravity < 0 ? 'THE WORLD TURNS OVER — fall up to the violet isle' : 'GRAVITY FALLS BACK DOWN';
  game.run.messageT = 3;
  for (let i = 0; i < 40; i += 1) {
    game.particles.push({
      x: game.camera.x / TILE + Math.random() * (VIEW.width / TILE),
      y: game.camera.y / TILE + Math.random() * (VIEW.height / TILE),
      vx: (Math.random() - 0.5) * 2,
      vy: game.gravity * -(1 + Math.random() * 5),
      life: 0.9 + Math.random() * 0.8,
      max: 1.6,
      size: 1 + Math.random() * 2,
      color: game.gravity < 0 ? '#e6c6ff' : '#ffe0aa',
      grav: 0,
      glow: 1,
    });
  }
}

function hurt(game) {
  game.run.hearts -= 1;
  game.hurtFlash = 1;
  game.camera.shake = Math.max(game.camera.shake, 0.8);
  game.mining.active = false;
  game.quests.onHurt(game);
  if (game.run.hearts <= 0) {
    game.run.mode = MODE.LOST;
    game.run.finalScore = scoreOf(game.run);
    game.music.setSoft(true);
    game.audio.lose();
    game.quests.onLose(game);
    return;
  }
  game.audio.hurt();
  respawnPlayer(game.player, game.world.spawn);
  game.player.gravity = game.gravity;
  game.run.message = 'The void takes a heart. Back to the isle.';
  game.run.messageT = 3;
}

function updateCamera(game, dt, snap = false) {
  const target = clamp(
    (game.player.x + game.player.w / 2) * TILE - VIEW.width / 2,
    0,
    game.world.width * TILE - VIEW.width,
  );
  const y = clamp(CAMERA_Y, 0, game.world.height * TILE - VIEW.height);
  if (snap) game.camera.x = target;
  else game.camera.x += (target - game.camera.x) * Math.min(1, dt * 5.5);
  game.camera.y = y;
}

/** One fixed step of play. `controls` comes from the input each frame. */
export function stepGame(game, dt, controls) {
  const run = game.run;
  run.clock += dt;
  game.camera.shake = Math.max(0, game.camera.shake - dt * 2.4);
  game.flipFlash = Math.max(0, game.flipFlash - dt * 1.8);
  game.hurtFlash = Math.max(0, game.hurtFlash - dt * 1.5);
  game.winFlash = Math.max(0, game.winFlash - dt * 2);
  run.messageT = Math.max(0, run.messageT - dt);
  game.thockT = Math.max(0, game.thockT - dt);

  // Loose debris obeys gravity even on the title screen, so the diorama breathes.
  for (const p of game.particles) {
    p.life -= dt;
    p.vy += game.gravity * 12 * p.grav * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }
  game.particles = game.particles.filter((p) => p.life > 0);
  game.fx.update(dt, game.gravity);

  if (run.mode !== MODE.PLAY) {
    updateCamera(game, dt, false);
    game.skyMix += ((game.gravity < 0 ? 1 : 0) - game.skyMix) * Math.min(1, dt * 2);
    return;
  }

  run.elapsed += dt;
  run.hintT = Math.max(0, run.hintT - dt);

  // The first time the player actually stands on the hanging isle's underside, the sky-quest hook
  // fires once for the run; the quest module owns the flag, so this costs a comparison a step.
  if (game.gravity < 0 && game.player.grounded && game.player.y + game.player.h < GROUND.top - 3) {
    game.quests.onSky(game);
  }

  // The flip clock: a rising warning tone at three seconds, the flip itself at zero.
  run.flipTimer -= dt;
  if (run.flipTimer <= FLIP_WARNING && !run.warned) {
    run.warned = true;
    game.audio.warn(FLIP_WARNING);
  }
  if (run.flipTimer <= 0) doFlip(game);
  game.skyMix += ((game.gravity < 0 ? 1 : 0) - game.skyMix) * Math.min(1, dt * 1.7);

  game.player.gravity = game.gravity;
  const fallSpeed = Math.abs(game.player.vy);
  const wasGrounded = game.player.grounded;
  updatePlayer(game.player, game.world, { move: controls.move, jump: controls.jump }, dt);
  if (!wasGrounded && game.player.grounded && fallSpeed > 7) {
    const feet = game.gravity > 0 ? game.player.y + game.player.h : game.player.y;
    game.fx.landingDust(game.player.x + game.player.w / 2, feet);
  }
  if (controls.jump) game.audio.jump();
  game.world.updateSand(dt, game.gravity);

  // Wheel and number keys pick a hotbar slot.
  if (controls.slot >= 0) {
    game.slot = clamp(controls.slot, 0, HOTBAR.length - 1);
    game.audio.click();
  }
  if (controls.wheel !== 0) {
    game.slot = (game.slot + (controls.wheel > 0 ? 1 : -1) + HOTBAR.length) % HOTBAR.length;
    game.audio.click();
  }

  game.mouse.x = controls.mouse.x;
  game.mouse.y = controls.mouse.y;
  const target = tileUnderMouse(game, controls.mouse.x, controls.mouse.y);
  game.hover = target;
  const mine = game.mining;

  if (controls.digHeld && target !== null && inReach(game, target.x, target.y)) {
    const id = game.world.get(target.x, target.y);
    const info = BLOCK_INFO[id];
    if (id !== AIR && info.hardness > 0 && id !== BEACON) {
      if (mine.x !== target.x || mine.y !== target.y || mine.id !== id) {
        mine.x = target.x;
        mine.y = target.y;
        mine.progress = 0;
        mine.id = id;
      }
      mine.active = true;
      mine.progress += dt;
      game.player.swing = Math.max(game.player.swing, 0.55);
      if (game.thockT <= 0) {
        game.audio.mine(info.hardness);
        game.thockT = 0.16 + info.hardness * 0.05;
        const pal = info.palette;
        spawnParticles(game, target.x + 0.5 + (Math.random() - 0.5) * 0.7, target.y + 0.5, 2, {
          colors: [pal.light, pal.base],
          speed: 1.6,
          life: 0.35,
          size: 1.8,
          grav: 0.6,
        });
      }
      if (mine.progress >= info.hardness) {
        breakBlock(game, mine.x, mine.y);
        mine.active = false;
        mine.progress = 0;
        mine.x = -1;
        mine.y = -1;
      }
    } else {
      mine.active = false;
      mine.progress = 0;
    }
  } else {
    mine.active = false;
    mine.progress = 0;
  }

  if (controls.place > 0 && target !== null) {
    for (let i = 0; i < controls.place; i += 1) if (!placeBlock(game, target.x, target.y)) break;
  }

  updateCamera(game, dt, false);

  // Standing at the beacon with all eight gems wins the run.
  const shrine = game.world.shrine;
  const feetY = game.player.y + game.player.h;
  const dx = Math.abs(game.player.x + game.player.w / 2 - (shrine.x + 0.5));
  if (run.gems >= GEM_TOTAL && dx < 2.3 && Math.abs(feetY - shrine.feetY) < 2.4) {
    run.mode = MODE.WON;
    run.timeBonus = Math.max(0, 900 - Math.floor(run.elapsed) * 2);
    run.finalScore = scoreOf(run) + run.timeBonus;
    game.music.setSoft(true);
    game.audio.win();
    game.quests.onWin(game);
    game.fx.confetti(shrine.x + 0.5, shrine.feetY - 1.5, game.gravity);
    game.winFlash = 1;
  }

  if (game.player.y > game.world.height + 1.5 || game.player.y + game.player.h < -1.5) hurt(game);
}

