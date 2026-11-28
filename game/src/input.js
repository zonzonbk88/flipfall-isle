// Keyboard and mouse, gathered in one place for the fixed-step loop: a movement axis, an edge-
// triggered jump, hotbar keys 1-6 and the wheel, one click queue for placing (and for the title and
// restart buttons), and the pointer held down to mine. R and M need no state here: the loop reads
// them with consume() on the frame they arrive.

import { VIEW } from './config.js';

const LEFT = ['KeyA', 'ArrowLeft'];
const RIGHT = ['KeyD', 'ArrowRight'];
const JUMP = ['KeyW', 'ArrowUp', 'Space'];

export function createInput(canvas) {
  const down = new Set();
  const pressed = new Set();
  const mouse = { x: VIEW.width / 2, y: VIEW.height / 2, down: false };
  let slot = -1;
  let clicks = 0;
  let wheel = 0;

  function toCanvas(event) {
    const rect = canvas.getBoundingClientRect();
    mouse.x = ((event.clientX - rect.left) / Math.max(1, rect.width)) * VIEW.width;
    mouse.y = ((event.clientY - rect.top) / Math.max(1, rect.height)) * VIEW.height;
  }

  window.addEventListener('keydown', (event) => {
    if (JUMP.includes(event.code) || LEFT.includes(event.code) || RIGHT.includes(event.code)) event.preventDefault();
    if (!event.repeat) {
      pressed.add(event.code);
      if (/^Digit[1-6]$/.test(event.code)) slot = Number(event.code.slice(5)) - 1;
    }
    down.add(event.code);
  });

  window.addEventListener('keyup', (event) => {
    down.delete(event.code);
  });

  window.addEventListener('blur', () => {
    down.clear();
    mouse.down = false;
  });

  canvas.addEventListener('pointermove', toCanvas);
  canvas.addEventListener('pointerdown', (event) => {
    toCanvas(event);
    if (event.button === 0) {
      mouse.down = true;
      clicks += 1;
    }
    try {
      canvas.setPointerCapture?.(event.pointerId);
    } catch {
      // Synthetic pointers (the maker's own tests) have no capture to take.
    }
  });
  window.addEventListener('pointerup', (event) => {
    if (event.button === 0) mouse.down = false;
  });
  canvas.addEventListener('pointerleave', () => {
    mouse.down = false;
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      wheel += event.deltaY > 0 ? 1 : -1;
    },
    { passive: false },
  );

  return {
    mouse,
    axis() {
      let move = 0;
      if (LEFT.some((code) => down.has(code))) move -= 1;
      if (RIGHT.some((code) => down.has(code))) move += 1;
      return move;
    },
    jumpPressed() {
      return JUMP.some((code) => pressed.has(code));
    },
    takeSlot() {
      const value = slot;
      slot = -1;
      return value;
    },
    takeClicks() {
      const value = clicks;
      clicks = 0;
      return value;
    },
    takeWheel() {
      const value = wheel;
      wheel = 0;
      return value;
    },
    consume(code) {
      return pressed.delete(code);
    },
    endStep() {
      pressed.clear();
    },
    clearClicks() {
      clicks = 0;
    },
  };
}
