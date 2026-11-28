// The screenshot scenes behind ?shot=start|play|end&seed=N, plus &pose=sky for the underside view.
// Each one starts a fresh seeded world and then arranges real game state (mined tiles, placed blocks,
// the warning clock, gravity up) without running a simulated player, so the frame is repeatable.
// They leave the music alone: a shot is silent, and nothing here starts or stops the loop.

import { CRYSTAL, GEM, MODE, SAND, STONE, TILE, VIEW, WOOD } from './config.js';
import { carve, resetGame, setBlock } from './game.js';

function focus(game, tileX) {
  game.camera.x = Math.max(0, Math.min(game.world.width * TILE - VIEW.width, tileX * TILE - VIEW.width / 2));
  game.camera.shake = 0;
}

function sprinkle(game, x, y, count, colors, up = false) {
  for (let i = 0; i < count; i += 1) {
    game.particles.push({
      x: x + (Math.random() - 0.5) * 3,
      y: y + (Math.random() - 0.5) * 3,
      vx: (Math.random() - 0.5) * 1.5,
      vy: (up ? -1 : 1) * (1 + Math.random() * 3),
      life: 1 + Math.random() * 1.2,
      max: 2.2,
      size: 1.4 + Math.random() * 2.2,
      color: colors[Math.floor(Math.random() * colors.length)],
      grav: 0.1,
      glow: 1,
    });
  }
}

/** Stage the named scene on `game`; `pose` only refines the play shot. */
export function stageShot(game, name, pose = '') {
  const seed = game.seed;
  resetGame(game, seed);
  const world = game.world;
  const cx = world.centerX;

  // Each scene gets its own hour and weather, so the four stills between them show the day cycle
  // and both precipitation kinds without changing what the scene is about.
  if (name === 'start') {
    game.run.mode = MODE.TITLE;
    game.run.clock = 2.4;
    game.run.flipTimer = 17;
    game.day.setPhase(0.3);
    game.weather.force('clear');
    focus(game, cx);
    return;
  }

  game.run.mode = MODE.PLAY;
  game.run.hintT = 0;
  game.run.messageT = 0;

  if (name === 'play' && pose === 'sky') {
    game.day.setPhase(0.86);
    game.weather.force('snow', 0.55);
    game.gravity = -1;
    game.skyMix = 1;
    const p = game.player;
    p.gravity = -1;
    const x = cx - 5;
    const bottom = world.skyBottomRow[x];
    p.x = x + 0.12;
    p.y = bottom + 1;
    p.vy = 0;
    p.vx = 0;
    p.grounded = true;
    p.face = 1;
    game.run.gems = 5;
    game.run.blocksPlaced = 12;
    game.run.flips = 2;
    game.run.elapsed = 168;
    game.run.clock = 17.5;
    game.run.flipTimer = 12.5;

    // Two of the sky gems are already prized out; the third still glints in the underside.
    const sky = world.gemCells.slice(5);
    carve(game, sky[0][0], sky[0][1]);
    carve(game, sky[1][0], sky[1][1]);
    game.run.gems = 5;
    game.run.message = '';
    game.run.messageT = 0;

    // Loose sand drifting toward the violet ceiling, caught mid-fall.
    for (let i = 0; i < 7; i += 1) {
      const sx = cx - 6 + i;
      const sy = 20 + (i % 3) * 3;
      if (world.get(sx, sy) === 0) world.set(sx, sy, SAND);
    }
    // A short crystal landing built out from the island's rim.
    for (let i = 1; i <= 3; i += 1) setBlock(game, cx + 8 + i, bottom + 1, i === 3 ? CRYSTAL : STONE);

    // The last sky gem, still caught in the underside above the player's pick.
    world.set(x - 1, bottom, GEM);
    sprinkle(game, x - 0.5, bottom + 0.5, 8, ['#ffe08a', '#ffc24d', '#9ff2ee'], true);
    focus(game, x);
    game.mouse.x = (x - 1) * TILE - game.camera.x + TILE;
    game.mouse.y = bottom * TILE - game.camera.y + TILE / 2;
    game.hover = { x: x - 1, y: bottom };
    game.mining = { x: x - 1, y: bottom, progress: 0.5, active: true, id: GEM };
    return;
  }

  // The ground-level play still is the dusk one: a low orange hour under a passing shower.
  game.day.setPhase(name === 'play' ? 0.745 : 0.4);
  game.weather.force(name === 'play' ? 'rain' : 'clear', name === 'play' ? 0.58 : 0);
  game.gravity = 1;
  game.skyMix = 0;
  game.player.gravity = 1;
  game.player.x = cx - 11;
  game.player.y = world.groundTop[cx - 11] - 1.72;
  game.player.face = 1;
  game.player.grounded = true;
  game.run.gems = 7;
  game.run.blocksPlaced = 19;
  game.run.elapsed = 214;
  game.run.flipTimer = name === 'play' ? 2.15 : 18;
  game.run.warned = name === 'play';
  game.run.clock = name === 'play' ? 11.2 : 5.1;

  if (name === 'play') {
    // A deep shaft, and the pale-wood span the player has built across its lip.
    for (let x = cx - 9; x <= cx - 7; x += 1) {
      for (let y = world.groundTop[x]; y < world.groundTop[x] + 6; y += 1) world.set(x, y, 0);
    }
    setBlock(game, cx - 8, world.groundTop[cx - 10], STONE);
    setBlock(game, cx - 7, world.groundTop[cx - 10], WOOD);
    game.player.x = cx - 8.2;
    game.player.y = world.groundTop[cx - 10] - 1.72;
    const tx = cx - 6;
    const ty = world.groundTop[tx] + 1;
    // The eighth gem, exposed in the wall of the shaft the player has just opened.
    world.set(tx, ty, GEM);
    sprinkle(game, tx + 0.5, ty + 0.5, 7, ['#ffd66e', '#fff3c4', '#a08ddb']);
    focus(game, game.player.x + 3);
    game.run.message = '';
    game.run.messageT = 0;
    // A little real progress on the objectives panel, so the HUD still is not empty.
    for (let i = 0; i < 5; i += 1) game.quests.onBlock(game, 1);
    game.quests.onFlip(game);
    game.mouse.x = tx * TILE - game.camera.x + TILE / 2;
    game.mouse.y = ty * TILE - game.camera.y + TILE / 2;
    game.hover = { x: tx, y: ty };
    game.mining = { x: tx, y: ty, progress: 0.45, active: true, id: GEM };
    game.player.swing = 0.4;
  }

  if (name === 'end') {
    game.run.mode = MODE.WON;
    game.run.gems = 8;
    game.run.hearts = 2;
    game.run.blocksPlaced = 23;
    game.run.elapsed = 222;
    game.run.flips = 3;
    game.run.flipTimer = 9;
    game.run.warned = false;
    game.run.timeBonus = Math.max(0, 900 - Math.floor(game.run.elapsed) * 2);
    game.run.finalScore = game.run.gems * 100 + game.run.blocksPlaced * 2 + game.run.timeBonus;
    game.player.x = world.shrine.x - 1.2;
    game.player.y = world.shrine.feetY - 1.72;
    game.run.clock = 5.2;
    sprinkle(game, world.shrine.x + 0.5, world.shrine.feetY - 2, 30, ['#ffe08a', '#9dffe4', '#fff6d0'], false);
    game.fx.confetti(world.shrine.x + 0.5, world.shrine.feetY - 2, game.gravity, 90);
    focus(game, world.shrine.x + 2);
    return;
  }

  focus(game, game.player.x + 2);
}

export { resetGame };
