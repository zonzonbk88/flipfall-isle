// The world and both islands. A Uint8Array tile grid holds the ground island at the bottom of the
// map and the violet sky island hanging upside-down at the top, with open sky and void between them.
// Generation plants the five buried ground gems, the three sky gems, crystal veins, sand pockets, a
// pale-wood shrine and its beacon. Sand is the only loose block: it falls toward the live gravity.
// The world is plain data once built — the renderer and the music's two moods only read it, and only
// the sand ever moves on its own.

import {
  AIR,
  BEACON,
  BLOCK_INFO,
  CRYSTAL,
  DIRT,
  GEM,
  GROUND,
  SAND,
  SAND_STEP,
  SKY_ISLAND,
  STONE,
  TURF,
  WOOD,
  WORLD,
} from './config.js';

const W = WORLD.width;
const H = WORLD.height;
const at = (x, y) => y * W + x;

/** A seeded number in [0, 1) from a tile, so a tile's texture never changes between frames. */
export function tileHash(x, y, salt = 0) {
  let h = (x * 374761393 + y * 668265263 + salt * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function createWorld(random) {
  const cells = new Uint8Array(W * H);
  const groundTop = new Int16Array(W).fill(-1);
  const skyBottomRow = new Int16Array(W).fill(-1);
  let sandClock = 0;

  function get(x, y) {
    if (x < 0 || x >= W || y < 0 || y >= H) return AIR;
    return cells[at(x, y)];
  }

  function set(x, y, id) {
    if (x < 0 || x >= W || y < 0 || y >= H) return;
    cells[at(x, y)] = id;
  }

  function isSolid(x, y) {
    return BLOCK_INFO[get(x, y)].solid;
  }

  // ---------------------------------------------------------------- ground island
  const cx = Math.floor(W / 2);
  for (let x = cx - GROUND.half; x <= cx + GROUND.half; x += 1) {
    const dx = x - cx;
    const hump = Math.round(1.2 * Math.sin(dx * 0.38) + 0.85 * Math.sin(dx * 0.17 + 1.7));
    const top = GROUND.top + hump;
    groundTop[x] = top;
    const t = 1 - (dx / GROUND.half) ** 2;
    const depth = Math.max(4, Math.round(3 + 8 * t));
    for (let y = top; y < top + depth && y < H; y += 1) {
      let id = STONE;
      if (y === top) id = TURF;
      else if (y <= top + 2) id = DIRT;
      set(x, y, id);
    }
  }

  // ---------------------------------------------------------------- sky island, upside-down
  for (let x = cx - SKY_ISLAND.half; x <= cx + SKY_ISLAND.half; x += 1) {
    const dx = x - cx;
    const wobble = Math.round(0.8 * Math.sin(dx * 0.5 + 0.4) + 0.4 * Math.sin(dx * 0.21));
    const bottom = SKY_ISLAND.bottom + wobble;
    skyBottomRow[x] = bottom;
    const t = 1 - (dx / SKY_ISLAND.half) ** 2;
    const depth = Math.max(3, Math.round(2 + 7 * t));
    for (let y = bottom - depth + 1; y <= bottom; y += 1) {
      let id = STONE;
      if (y === bottom) id = TURF;
      else if (y >= bottom - 2) id = DIRT;
      set(x, y, id);
    }
  }


  // ---------------------------------------------------------------- crystal veins
  function vein(x, y, steps) {
    for (let i = 0; i < steps; i += 1) {
      if (get(x, y) === STONE) set(x, y, CRYSTAL);
      x += random() < 0.5 ? (random() < 0.5 ? -1 : 1) : 0;
      y += random() < 0.5 ? 1 : 0;
    }
  }
  for (let i = 0; i < 6; i += 1) vein(cx - 3 + Math.floor(random() * 6), GROUND.top + 5 + Math.floor(random() * 4), 5);
  for (let i = 0; i < 5; i += 1) vein(cx - 5 + Math.floor(random() * 10), SKY_ISLAND.bottom - 5 - Math.floor(random() * 2), 4);

  // ---------------------------------------------------------------- loose sand on the ground's back
  for (let x = cx - 11; x <= cx - 8; x += 1) {
    const top = groundTop[x];
    if (top < 0) continue;
    set(x, top, SAND);
    if (get(x, top + 1) === DIRT && random() < 0.55) set(x, top + 1, SAND);
  }
  // A wind-blown sand shelf on the sky island's underside, so a flip sends it falling up.
  for (let x = cx + 3; x <= cx + 6; x += 1) {
    const bottom = skyBottomRow[x];
    if (bottom > 0) set(x, bottom - 3, SAND);
  }

  // ---------------------------------------------------------------- gems, five buried + three above
  const groundGems = [
    [-13, 5],
    [11, 8],
    [-3, 10],
    [5, 9],
    [15, 4],
  ];
  const gemCells = [];
  for (const [dx, dy] of groundGems) {
    const x = cx + dx;
    const top = groundTop[x];
    if (top < 0) continue;
    set(x, top + dy, GEM);
    gemCells.push([x, top + dy]);
  }
  const skyGems = [
    [-10, 12],
    [1, 13],
    [9, 11],
  ];
  for (const [dx, y] of skyGems) {
    const x = cx + dx;
    set(x, y, GEM);
    gemCells.push([x, y]);
  }

  // ---------------------------------------------------------------- trees and the beacon shrine
  function tree(x) {
    const top = groundTop[x];
    if (top < 0) return;
    for (let y = top - 1; y >= top - 3; y -= 1) set(x, y, WOOD);
    set(x - 1, top - 4, CRYSTAL);
    set(x + 1, top - 4, CRYSTAL);
    set(x, top - 4, CRYSTAL);
    set(x, top - 5, CRYSTAL);
    set(x - 1, top - 3, CRYSTAL);
    set(x + 1, top - 3, CRYSTAL);
  }
  tree(cx - 16);
  tree(cx + 16);

  const shrineX = cx + 9;
  const shrineTop = groundTop[shrineX];
  const shrine = { x: shrineX, feetY: shrineTop };
  for (let x = shrineX - 3; x <= shrineX + 3; x += 1) {
    if (x === shrineX - 3 || x === shrineX + 3) {
      for (let y = shrineTop - 3; y <= shrineTop - 1; y += 1) set(x, y, WOOD);
    }
    set(x, shrineTop - 4, WOOD);
  }
  set(shrineX - 2, shrineTop - 4, CRYSTAL);
  set(shrineX + 2, shrineTop - 4, CRYSTAL);
  set(shrineX, shrineTop - 1, BEACON);

  // ---------------------------------------------------------------- helpers
  function surfaceTop(x) {
    for (let y = 0; y < H; y += 1) if (isSolid(x, y)) return y;
    return H;
  }

  function findSpawn() {
    const x = cx - 6;
    return { x: x + 0.13, y: groundTop[x] - 1.72 };
  }

  /** One pass of the loose blocks toward `gravity` (+1 down, -1 up), at most one tile each. */
  function stepSand(gravity) {
    if (gravity > 0) {
      for (let y = H - 2; y >= 0; y -= 1) {
        for (let x = 0; x < W; x += 1) {
          if (get(x, y) !== SAND) continue;
          if (get(x, y + 1) === AIR) {
            set(x, y, AIR);
            set(x, y + 1, SAND);
          }
        }
      }
    } else {
      for (let y = 1; y < H; y += 1) {
        for (let x = 0; x < W; x += 1) {
          if (get(x, y) !== SAND) continue;
          if (get(x, y - 1) === AIR) {
            set(x, y, AIR);
            set(x, y - 1, SAND);
          }
        }
      }
    }
  }

  function updateSand(dt, gravity) {
    sandClock += dt;
    let guard = 0;
    while (sandClock >= SAND_STEP && guard < 4) {
      sandClock -= SAND_STEP;
      stepSand(gravity);
      guard += 1;
    }
  }

  return {
    width: W,
    height: H,
    cells,
    groundTop,
    skyBottomRow,
    shrine,
    spawn: findSpawn(),
    gemCells,
    centerX: cx,
    get,
    set,
    isSolid,
    surfaceTop,
    updateSand,
  };
}
