// Boot and the one loop: input is read each frame, the world advances in fixed 1/60 s steps and the
// renderer paints it. Title, play, win and game-over screens. Clicking the title (or the restart
// button, or R, in play too) starts a fresh seeded world.
//
// ?seed=N fixes the world. ?shot=start|play|end (with &seed=N) stages that scene, paints it a few
// times and sets window.__shotReady for a screenshot; &pose=sky asks the play scene for the
// sky island's underside.

import { MODE, STEP } from './config.js';
import { createGame, startRun, stepGame } from './game.js';
import { createInput } from './input.js';
import { createRenderer } from './render.js';
import { stageShot } from './shots.js';

const MAX_FRAME = 0.12;
const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const pose = params.get('pose') ?? '';
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const game = createGame(seed);
// A small hook for the maker's own play-testing in the console; the game never needs it.
window.__flipfall = game;
const renderer = createRenderer(canvas);
const input = createInput(canvas);

function insideButton(x, y) {
  const b = renderer.button;
  return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
}

function unlockAudio() {
  game.audio.unlock();
  game.music.onUnlock();
}
window.addEventListener('pointerdown', unlockAudio, { once: true });
window.addEventListener('keydown', unlockAudio, { once: true });

function runShot(name) {
  stageShot(game, name, pose);
  let painted = 0;
  function paint() {
    renderer.draw(game);
    painted += 1;
    if (painted < 3) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  let accumulator = 0;
  let last = performance.now();
  // Edges wait for a fixed step: a frame whose accumulator is under one step must not eat the jump
  // or the click it carried.
  let pendingJump = false;
  let pendingClicks = 0;
  let pendingSlot = -1;
  let pendingWheel = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;

    const restart = input.consume('KeyR');
    // M mutes the music alone on any screen; the sound effects keep playing.
    if (input.consume('KeyM')) game.music.toggle();
    // Q folds the objectives panel down to a single line, or opens it again.
    if (input.consume('KeyQ') && game.quests !== undefined) game.quests.togglePanel();
    const run = game.run;

    // Title, win and loss screens: settle their small effects and wait for a start.
    if (run.mode !== MODE.PLAY) {
      const clicks = input.takeClicks();
      if (run.mode === MODE.TITLE) {
        if (clicks > 0 || restart) {
          unlockAudio();
          startRun(game);
        }
      } else if ((clicks > 0 && insideButton(input.mouse.x, input.mouse.y)) || restart) {
        unlockAudio();
        startRun(game);
      }
      pendingJump = false;
      pendingClicks = 0;
      pendingSlot = -1;
      pendingWheel = 0;
      stepGame(game, Math.min(accumulator || 1 / 60, 1 / 30), {
        move: 0,
        jump: false,
        digHeld: false,
        place: 0,
        slot: -1,
        wheel: 0,
        mouse: input.mouse,
      });
      accumulator = 0;
      renderer.draw(game);
      input.endStep();
      return;
    }

    // R also restarts mid-run.
    if (restart) {
      startRun(game);
      accumulator = 0;
      pendingJump = false;
      pendingClicks = 0;
      pendingSlot = -1;
      pendingWheel = 0;
      renderer.draw(game);
      input.endStep();
      return;
    }

    pendingJump = pendingJump || input.jumpPressed();
    pendingClicks += input.takeClicks();
    const slot = input.takeSlot();
    if (slot >= 0) pendingSlot = slot;
    pendingWheel += input.takeWheel();

    while (accumulator >= STEP && run.mode === MODE.PLAY) {
      stepGame(game, STEP, {
        move: input.axis(),
        jump: pendingJump,
        digHeld: input.mouse.down,
        place: pendingClicks,
        slot: pendingSlot,
        wheel: pendingWheel,
        mouse: input.mouse,
      });
      accumulator -= STEP;
      pendingJump = false;
      pendingClicks = 0;
      pendingSlot = -1;
      pendingWheel = 0;
    }
    input.endStep();
    renderer.draw(game);
  }

  requestAnimationFrame(frame);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    input.clearClicks();
    // A hidden tab should not keep a scheduler running; a visible one picks the loop back up.
    game.music.stop();
  } else if (game.run.mode === MODE.PLAY) {
    game.music.start();
  }
});

if (shot !== null) runShot(shot);
else runGame();
