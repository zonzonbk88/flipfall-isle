// Every number and colour of Flipfall Isle in one place: the two islands, the block set, the
// player's body under both gravities, the flip clock, the scoring and the palette the renderer paints
// from. Lengths are tiles and seconds, except the view, which is pixels.

/** The fixed simulation step, in seconds. */
export const STEP = 1 / 60;
/** The drawing surface, in pixels; the canvas is letterboxed to the window. */
export const VIEW = { width: 1280, height: 720 };
/** One tile on screen, in pixels. The whole 35-tile drop between islands fits one screen. */
export const TILE = 20;
/** The world, in tiles. */
export const WORLD = { width: 76, height: 48 };
/** Where the camera rests: both islands in frame, the void below. */
export const CAMERA_Y = 92;

/** A flip every 25 seconds, warned three seconds before it lands. */
export const FLIP_PERIOD = 25;
export const FLIP_WARNING = 3;

/** The goal: eight star-gems and the shrine. */
export const GEM_TOTAL = 8;
export const MAX_HEARTS = 3;

/** Movement, in tiles and tiles per second. Gravity is signed by the flip. */
export const PLAYER = {
  width: 0.74,
  height: 1.72,
  speed: 7.2,
  jump: 13.2,
  gravity: 42,
  maxFall: 28,
  reach: 5.4,
};
/** Sand falls one tile every this many seconds, toward the current gravity. */
export const SAND_STEP = 0.085;

/**
 * The background music's resting levels, synthesized in music.js: its own gain bus well under the
 * effects, and the ducked level the win and loss screens keep it at so their jingles still carry.
 * The sequencer's tempo and lookahead live with the patterns in music.js.
 */
export const MUSIC = { step: 0.3, lookahead: 0.22, gain: 0.065, softGain: 0.026 };

/** Window modes. */
export const MODE = {
  TITLE: 'title',
  PLAY: 'play',
  WON: 'won',
  LOST: 'lost',
};

export const AIR = 0;
export const TURF = 1;
export const DIRT = 2;
export const STONE = 3;
export const WOOD = 4;
export const SAND = 5;
export const CRYSTAL = 6;
export const GEM = 7;
export const BEACON = 8;

/** The block kinds, indexed by id. `drop` is what the hotbar gains when one breaks. */
export const BLOCK_INFO = [
  { name: 'Air', solid: false, hardness: 0, drop: null, loose: false },
  {
    name: 'Teal Turf',
    solid: true,
    hardness: 0.34,
    drop: TURF,
    loose: false,
    palette: { base: '#2fbd93', light: '#71edc2', dark: '#17765e', speck: '#51d8a8', face: '#8dffd4' },
  },
  {
    name: 'Amber Dirt',
    solid: true,
    hardness: 0.3,
    drop: DIRT,
    loose: false,
    palette: { base: '#c07d3f', light: '#e8a763', dark: '#7c4a24', speck: '#9a5f2e' },
  },
  {
    name: 'Violet Stone',
    solid: true,
    hardness: 1.05,
    drop: STONE,
    loose: false,
    palette: { base: '#6a5aa6', light: '#a08ddb', dark: '#3f326e', speck: '#8877c4' },
  },
  {
    name: 'Sky Wood',
    solid: true,
    hardness: 0.8,
    drop: WOOD,
    loose: false,
    palette: { base: '#e3d0a4', light: '#fdf2cd', dark: '#a78d60', speck: '#c9b383' },
  },
  {
    name: 'Sun Sand',
    solid: true,
    hardness: 0.4,
    drop: SAND,
    loose: true,
    palette: { base: '#dfb573', light: '#ffe0a3', dark: '#a87c41', speck: '#c69a59' },
  },
  {
    name: 'Glow Crystal',
    solid: true,
    hardness: 1.0,
    drop: CRYSTAL,
    loose: false,
    palette: { base: '#69d9d6', light: '#c9fffb', dark: '#2f8f96', speck: '#9ff2ee' },
  },
  {
    name: 'Star-Gem',
    solid: true,
    hardness: 1.8,
    drop: null,
    loose: false,
    palette: { base: '#5f5196', light: '#9a86cf', dark: '#372b5f', speck: '#8271bb' },
  },
  {
    name: 'Beacon',
    solid: true,
    hardness: 0,
    drop: null,
    loose: false,
    palette: { base: '#5a4a7a', light: '#a995c9', dark: '#33284a', speck: '#8d7aae' },
  },
];

/** The six placeable blocks, in hotbar order (keys 1 to 6). */
export const HOTBAR = [TURF, DIRT, STONE, SAND, WOOD, CRYSTAL];

/** Sky palettes for the two gravities, blended after every flip. */
export const SKY_COLORS = {
  down: { top: '#071a2c', mid: '#12525f', low: '#3f8f8a', horizon: '#e9ad78', glow: '#ffd9a0' },
  up: { top: '#140a2c', mid: '#412068', low: '#84418c', horizon: '#f2a2c4', glow: '#ffc4e0' },
};

/** The ground island sits at this row (its turf surface); the sky island hangs at SKY_BOTTOM. */
export const GROUND = { top: 28, half: 20 };
export const SKY_ISLAND = { bottom: 14, half: 17 };
