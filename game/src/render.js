// Everything the player sees: a living sky that changes hue with gravity, both textured islands,
// swaying turf and drifting clouds and birds, the crack-and-spark of mining, particles, the little
// explorer, the HUD (hearts, gem pips, flip ring, hotbar) and the title, win and game-over screens.

import {
  AIR,
  BEACON,
  BLOCK_INFO,
  CRYSTAL,
  FLIP_PERIOD,
  FLIP_WARNING,
  GEM,
  GEM_TOTAL,
  HOTBAR,
  MAX_HEARTS,
  MODE,
  SKY_COLORS,
  STONE,
  TILE,
  TURF,
  VIEW,
  WOOD,
} from './config.js';
import { createRandom } from './random.js';
import { createAmbient } from './ambient.js';
import { tileHash } from './world.js';

const FONT = '"Avenir Next", "Segoe UI", "Trebuchet MS", system-ui, sans-serif';
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function hex(value) {
  return [1, 3, 5].map((i) => Number.parseInt(value.slice(i, i + 2), 16));
}

function mixColor(a, b, t) {
  const [r1, g1, b1] = hex(a);
  const [r2, g2, b2] = hex(b);
  return `rgb(${Math.round(lerp(r1, r2, t))}, ${Math.round(lerp(g1, g2, t))}, ${Math.round(lerp(b1, b2, t))})`;
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function starPath(ctx, cx, cy, outer, inner, points = 4, rotation = 0) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rotation + (i * Math.PI) / points - Math.PI / 2;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function heartPath(ctx, cx, cy, size) {
  const s = size / 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy + s * 0.85);
  ctx.bezierCurveTo(cx - s * 1.5, cy - s * 0.15, cx - s * 0.95, cy - s * 1.15, cx, cy - s * 0.45);
  ctx.bezierCurveTo(cx + s * 0.95, cy - s * 1.15, cx + s * 1.5, cy - s * 0.15, cx, cy + s * 0.85);
  ctx.closePath();
}

function timeText(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function makeDecor() {
  const random = createRandom(90210);
  const clouds = [];
  for (let i = 0; i < 13; i += 1) {
    clouds.push({
      x: random() * (VIEW.width + 500),
      y: 70 + random() * 300,
      w: 70 + random() * 130,
      h: 14 + random() * 18,
      speed: 3 + random() * 7,
      alpha: 0.08 + random() * 0.1,
    });
  }
  const motes = [];
  for (let i = 0; i < 70; i += 1) {
    motes.push({
      x: random() * VIEW.width,
      y: random() * VIEW.height,
      phase: random() * Math.PI * 2,
      speed: 2 + random() * 6,
      size: 0.8 + random() * 1.8,
    });
  }
  const stars = [];
  for (let i = 0; i < 55; i += 1) {
    stars.push({ x: random() * VIEW.width, y: random() * 380, r: 0.6 + random() * 1.4, phase: random() * 6.28 });
  }
  const rocks = [];
  for (let i = 0; i < 8; i += 1) {
    rocks.push({
      x: 80 + random() * (VIEW.width - 160),
      y: 120 + random() * 440,
      w: 16 + random() * 46,
      h: 8 + random() * 22,
      flip: random() < 0.5 ? 1 : -1,
      speed: 2 + random() * 5,
    });
  }
  return { clouds, motes, stars, rocks };
}

export function createRenderer(canvas) {
  canvas.width = VIEW.width;
  canvas.height = VIEW.height;
  const ctx = canvas.getContext('2d', { alpha: false });
  const decor = makeDecor();
  const textures = new Map();
  const button = { x: VIEW.width / 2 - 132, y: 524, w: 264, h: 60 };
  let ambient = null;
  let ambientWorld = null;

  function tileTexture(id, variant, face) {
    const key = `${id}:${variant}:${face}`;
    const cached = textures.get(key);
    if (cached !== undefined) return cached;
    const c = document.createElement('canvas');
    c.width = TILE;
    c.height = TILE;
    const g = c.getContext('2d');
    const pal = BLOCK_INFO[id].palette ?? { base: '#888', light: '#aaa', dark: '#555', speck: '#999' };
    g.fillStyle = pal.base;
    g.fillRect(0, 0, TILE, TILE);

    const shade = g.createLinearGradient(0, 0, TILE, TILE);
    shade.addColorStop(0, 'rgba(255,255,255,0.16)');
    shade.addColorStop(0.45, 'rgba(255,255,255,0.02)');
    shade.addColorStop(1, 'rgba(0,0,0,0.2)');
    g.fillStyle = shade;
    g.fillRect(0, 0, TILE, TILE);

    // Deterministic speckle: each variant repeats, so the grid reads as texture and never shimmers.
    let seed = (id * 733 + variant * 157 + 11) | 0;
    const rnd = () => {
      seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 1013904223) | 0;
      return ((seed ^ (seed >>> 13)) >>> 0) / 4294967296;
    };
    for (let i = 0; i < 5; i += 1) {
      const x = 2 + Math.floor(rnd() * (TILE - 4));
      const y = 2 + Math.floor(rnd() * (TILE - 4));
      const size = rnd() < 0.3 ? 2 : 1;
      g.fillStyle = rnd() < 0.45 ? pal.light : pal.speck;
      g.globalAlpha = 0.35 + rnd() * 0.35;
      g.fillRect(x, y, size, size);
    }
    g.globalAlpha = 1;

    if (id === TURF) {
      const band = 6;
      const y = face < 0 ? TILE - band : 0;
      g.fillStyle = pal.face;
      g.fillRect(0, y, TILE, band);
      g.fillStyle = pal.light;
      g.fillRect(0, face < 0 ? TILE - band : 0, TILE, 2);
      g.globalAlpha = 0.35;
      g.fillStyle = pal.dark;
      for (let i = 0; i < 3; i += 1) g.fillRect(2 + i * 6, y + 3, 3, 2);
      g.globalAlpha = 1;
    } else if (id === STONE) {
      g.strokeStyle = pal.dark;
      g.globalAlpha = 0.55;
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(2, 5 + (variant % 3) * 3);
      g.lineTo(8, 8 + (variant % 3) * 3);
      g.lineTo(13, 5);
      g.stroke();
      g.globalAlpha = 0.28;
      g.beginPath();
      g.moveTo(15, 16);
      g.lineTo(11, 12);
      g.lineTo(4, 15);
      g.stroke();
      g.globalAlpha = 1;
    } else if (id === WOOD) {
      g.strokeStyle = pal.dark;
      g.globalAlpha = 0.4;
      g.lineWidth = 1;
      for (let i = 0; i < 3; i += 1) {
        g.beginPath();
        g.moveTo(4 + i * 5 + (variant % 2), 1);
        g.lineTo(4 + i * 5 + (variant % 2), TILE - 1);
        g.stroke();
      }
      g.globalAlpha = 0.7;
      g.fillStyle = pal.light;
      g.beginPath();
      g.arc(8, 8, 2, 0, 6.28);
      g.fill();
      g.globalAlpha = 1;
    } else if (id === CRYSTAL) {
      g.globalAlpha = 0.65;
      g.fillStyle = pal.light;
      g.beginPath();
      g.moveTo(3, 6);
      g.lineTo(9, 3);
      g.lineTo(15, 9);
      g.lineTo(6, 12);
      g.closePath();
      g.fill();
      g.globalAlpha = 0.3;
      g.fillStyle = '#ffffff';
      g.fillRect(5, 5, 3, 2);
      g.globalAlpha = 1;
    } else if (id === BEACON) {
      g.strokeStyle = '#ffcf6e';
      g.globalAlpha = 0.7;
      g.lineWidth = 1.4;
      g.beginPath();
      g.arc(TILE / 2, TILE / 2, 5, 0, 6.28);
      g.stroke();
      g.beginPath();
      g.arc(TILE / 2, TILE / 2, 2, 0, 6.28);
      g.stroke();
      g.globalAlpha = 1;
    }

    g.strokeStyle = 'rgba(8, 12, 26, 0.24)';
    g.lineWidth = 1;
    g.strokeRect(0.5, 0.5, TILE - 1, TILE - 1);
    g.fillStyle = 'rgba(255,255,255,0.13)';
    g.fillRect(1, 1, TILE - 2, 1);

    textures.set(key, c);
    return c;
  }

  function sky(game) {
    const mix = game.skyMix;
    const top = mixColor(SKY_COLORS.down.top, SKY_COLORS.up.top, mix);
    const mid = mixColor(SKY_COLORS.down.mid, SKY_COLORS.up.mid, mix);
    const low = mixColor(SKY_COLORS.down.low, SKY_COLORS.up.low, mix);
    const horizon = mixColor(SKY_COLORS.down.horizon, SKY_COLORS.up.horizon, mix);
    const gradient = ctx.createLinearGradient(0, 0, 0, VIEW.height);
    gradient.addColorStop(0, top);
    gradient.addColorStop(0.38, mid);
    gradient.addColorStop(0.72, low);
    gradient.addColorStop(1, horizon);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);

    // The day cycle's hour: a wash of dawn, dusk or deep night over the base gradient, plus the
    // horizon rim that tells the player which quarter of the four minutes they are in.
    if (game.day !== undefined) game.day.sky(ctx, game);

    // A wide, soft celestial glow that warms the horizon.
    const glow = ctx.createRadialGradient(VIEW.width * 0.74, VIEW.height * 0.17, 10, VIEW.width * 0.74, VIEW.height * 0.17, 430);
    glow.addColorStop(0, mixColor('#ffe3ad', '#ffd0ef', mix));
    glow.addColorStop(0.25, 'rgba(255, 208, 160, 0.22)');
    glow.addColorStop(1, 'rgba(255, 208, 160, 0)');
    ctx.globalAlpha = 0.65;
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.globalAlpha = 1;

    const clock = game.run.clock;
    // Stars above the world; they lean violet when gravity is up.
    for (const s of decor.stars) {
      const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(clock * 1.2 + s.phase));
      ctx.globalAlpha = (0.16 + mix * 0.42) * twinkle;
      ctx.fillStyle = mix > 0.5 ? '#f3d9ff' : '#cfeaff';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, 6.28);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // The fixed sun/moon disc is the fallback for a game without the day cycle; the cycle draws its
    // own sun and moon on the arc in day.back(), so this one is skipped entirely when it is present.
    if (game.day === undefined) {
      ctx.save();
      ctx.globalAlpha = 0.75;
      const disc = ctx.createRadialGradient(VIEW.width * 0.74, VIEW.height * 0.17, 2, VIEW.width * 0.74, VIEW.height * 0.17, 54);
      disc.addColorStop(0, mixColor('#fff4d6', '#ffe4f5', mix));
      disc.addColorStop(0.55, mixColor('#fff5dc', '#ffe1f5', mix));
      disc.addColorStop(1, 'rgba(255,240,210,0)');
      ctx.fillStyle = disc;
      ctx.beginPath();
      ctx.arc(VIEW.width * 0.74, VIEW.height * 0.17, 54, 0, 6.28);
      ctx.fill();
      ctx.restore();
    }

    // Distant floating rock silhouettes, parallaxing slowest.
    for (const r of decor.rocks) {
      const x = ((r.x - game.camera.x * 0.14 + VIEW.width * 0.5) % (VIEW.width + 200) + VIEW.width + 200) % (VIEW.width + 200) - 100;
      const y = r.y + Math.sin(clock * 0.35 + r.x) * 6;
      ctx.globalAlpha = 0.1 + mix * 0.05;
      ctx.fillStyle = mix > 0.5 ? '#3a2354' : '#123a4a';
      ctx.beginPath();
      ctx.ellipse(x, y, r.w, r.h * 0.6, 0, 0, 6.28);
      ctx.fill();
      ctx.fillRect(x - r.w * 0.35, y - r.h * r.flip * 0.5, r.w * 0.7, r.h * 0.5);
      ctx.globalAlpha = 1;
    }

    // Drifting clouds: big soft blobs, wrapped around the view.
    for (const cloud of decor.clouds) {
      const span = VIEW.width + 560;
      const x = ((cloud.x + clock * cloud.speed - game.camera.x * 0.28) % span + span) % span - 280;
      const y = cloud.y + Math.sin(clock * 0.2 + cloud.x) * 3;
      ctx.globalAlpha = cloud.alpha * (1 - mix * 0.35);
      ctx.fillStyle = mix > 0.5 ? '#f4d7ff' : '#eaf7ff';
      for (let i = 0; i < 4; i += 1) {
        ctx.beginPath();
        ctx.ellipse(x + (i - 1.5) * cloud.w * 0.27, y + Math.sin(i * 2.1) * 4, cloud.w * (0.3 + (i % 2) * 0.08), cloud.h, 0, 0, 6.28);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    drawBirds(game, clock);
  }

  function drawBirds(game, clock) {
    const cycle = 30;
    const t = clock % cycle;
    const flock = Math.floor(clock / cycle);
    if (t > 9) return;
    const drift = (t / 9) * (VIEW.width + 320) - 160;
    const baseY = 190 + (flock % 3) * 60;
    ctx.strokeStyle = game.skyMix > 0.5 ? 'rgba(40, 20, 55, 0.55)' : 'rgba(18, 46, 58, 0.5)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 5; i += 1) {
      const x = drift - i * 42 - (i % 2) * 14;
      const y = baseY + Math.sin(clock * 2.1 + i) * 8 + i * 11;
      const flap = Math.sin(clock * 7 + i * 1.7) * 3;
      ctx.beginPath();
      ctx.moveTo(x - 7, y + flap);
      ctx.quadraticCurveTo(x - 3, y - 4 + flap, x, y);
      ctx.quadraticCurveTo(x + 3, y - 4 + flap, x + 7, y + flap);
      ctx.stroke();
    }
  }

  function drawMotes(game, foreground) {
    const clock = game.run.clock;
    for (let i = 0; i < decor.motes.length; i += 1) {
      if ((i % 2 === 0) !== foreground) continue;
      const m = decor.motes[i];
      const x = (m.x + Math.sin(clock * 0.25 + m.phase) * 24 - game.camera.x * 0.1 + VIEW.width) % VIEW.width;
      const y = (m.y - clock * m.speed + 10000) % VIEW.height;
      ctx.globalAlpha = 0.22 + 0.2 * (0.5 + 0.5 * Math.sin(clock * 1.4 + m.phase));
      ctx.fillStyle = game.skyMix > 0.5 ? '#ffd9f0' : '#ffe9b8';
      ctx.beginPath();
      ctx.arc(x, y, m.size, 0, 6.28);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawWorld(game) {
    const { world } = game;
    const cam = game.camera;
    const shake = cam.shake;
    const sx = (Math.random() - 0.5) * shake * 16;
    const sy = (Math.random() - 0.5) * shake * 16;
    ctx.save();
    ctx.translate(-cam.x + sx, -cam.y + sy);

    const x0 = Math.max(0, Math.floor(cam.x / TILE) - 1);
    const x1 = Math.min(world.width - 1, Math.ceil((cam.x + VIEW.width) / TILE) + 1);
    const y0 = Math.max(0, Math.floor(cam.y / TILE) - 1);
    const y1 = Math.min(world.height - 1, Math.ceil((cam.y + VIEW.height) / TILE) + 1);
    const clock = game.run.clock;
    // Night makes the isle's own lights carry: gems keep a halo and the beacon burns harder.
    const nightGlow = game.day !== undefined ? game.day.glow() : 0;

    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const id = world.get(x, y);
        if (id === AIR) continue;
        const variant = Math.floor(tileHash(x, y, 3) * 4);
        let face = 0;
        if (id === TURF) face = world.get(x, y - 1) !== AIR ? -1 : 1;
        const tex = tileTexture(id, variant, face);
        ctx.drawImage(tex, x * TILE, y * TILE);

        if (id === TURF && world.get(x, y - 1) === AIR) drawTufts(x * TILE + TILE / 2, y * TILE + 3, 1, clock, x);
        if (id === TURF && world.get(x, y + 1) === AIR) drawTufts(x * TILE + TILE / 2, y * TILE + TILE - 2, -1, clock, x);

        if (id === GEM) drawGem(ctx, x * TILE + TILE / 2, y * TILE + TILE / 2, clock, game.gravity, nightGlow);
        if (id === CRYSTAL && tileHash(x, y, 9) > 0.72) {
          const a = 0.35 + 0.35 * Math.sin(clock * 2.3 + x * 1.7 + y);
          ctx.globalAlpha = a;
          ctx.fillStyle = '#e9fffd';
          ctx.fillRect(x * TILE + 4 + (variant % 3) * 4, y * TILE + 4, 2, 2);
          ctx.globalAlpha = 1;
        }
      }
    }

    // The beacon's beam, and the shrine's answering rings once all eight are held.
    const shrine = world.shrine;
    const bx = shrine.x * TILE + TILE / 2;
    const by = (shrine.feetY - 1) * TILE + 6;
    const pulse = 0.5 + 0.5 * Math.sin(clock * 1.8);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const beam = ctx.createLinearGradient(0, by, 0, by - 300);
    const beamLift = 1 + nightGlow * 1.5;
    beam.addColorStop(0, `rgba(255, 190, 90, ${(0.2 + pulse * 0.12) * beamLift})`);
    beam.addColorStop(0.6, `rgba(120, 240, 220, ${(0.08 + pulse * 0.06) * beamLift})`);
    beam.addColorStop(1, 'rgba(120, 240, 220, 0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(bx - 8, by);
    ctx.lineTo(bx + 8, by);
    ctx.lineTo(bx + 34, by - 300);
    ctx.lineTo(bx - 34, by - 300);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = `rgba(255, 220, 150, ${(0.15 + pulse * 0.1) * beamLift})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(bx, by, (18 + pulse * 5) * (1 + nightGlow * 0.25), 0, 6.28);
    ctx.stroke();
    if (game.run.gems >= GEM_TOTAL) {
      for (let i = 0; i < 3; i += 1) {
        const r = 26 + ((clock * 30 + i * 34) % 90);
        ctx.globalAlpha = 0.5 * (1 - ((clock * 30 + i * 34) % 90) / 90);
        ctx.beginPath();
        ctx.arc(bx, by, r, 0, 6.28);
        ctx.strokeStyle = '#9dffe4';
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    drawMining(game);
    drawParticles(game);
    game.fx.draw(ctx, game);
    // The day cycle's fireflies live in the world, so they go inside the camera transform.
    if (game.day !== undefined) game.day.fireflies(ctx, game);
    drawPlayer(game);
    ctx.restore();
  }

  function drawTufts(x, y, dir, clock, seed) {
    const sway = Math.sin(clock * 1.9 + seed * 0.7) * 1.6;
    ctx.strokeStyle = 'rgba(150, 255, 218, 0.75)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (let i = -1; i <= 1; i += 1) {
      ctx.moveTo(x + i * 3, y);
      ctx.quadraticCurveTo(x + i * 3 + sway * 0.5, y - dir * 5, x + i * 3 + sway, y - dir * 8);
    }
    ctx.stroke();
  }

  function drawGem(g, cx, cy, clock, gravity, night = 0) {
    const pulse = 0.5 + 0.5 * Math.sin(clock * 2.4);
    const lift = 1 + night * 0.9;
    g.save();
    const glow = g.createRadialGradient(cx, cy, 1, cx, cy, (18 + pulse * 5) * lift);
    glow.addColorStop(0, `rgba(255, 233, 150, ${0.55 + night * 0.25})`);
    glow.addColorStop(0.55, `rgba(255, 216, 120, ${0.12 + night * 0.16})`);
    glow.addColorStop(1, 'rgba(255, 210, 100, 0)');
    g.globalAlpha = 1;
    g.fillStyle = glow;
    g.beginPath();
    g.arc(cx, cy, 24 * lift, 0, 6.28);
    g.fill();
    if (night > 0.35) {
      // At night a star-gem keeps a slow halo beyond its own light.
      g.globalAlpha = night * 0.4;
      g.strokeStyle = '#ffe9a8';
      g.lineWidth = 1;
      g.beginPath();
      g.arc(cx, cy, (12 + ((clock * 14) % 16)) * lift, 0, 6.28);
      g.stroke();
      g.globalAlpha = 1;
    }

    g.translate(cx, cy);
    g.rotate(clock * 0.5 + (gravity < 0 ? Math.PI : 0));
    g.fillStyle = '#ffe089';
    g.strokeStyle = '#8a5a18';
    g.lineWidth = 1;
    starPath(g, 0, 0, 9 + pulse, 3.8, 4, 0);
    g.fill();
    g.stroke();
    g.fillStyle = '#fff9dd';
    starPath(g, -1, -1, 3, 1.2, 4, 0);
    g.fill();
    g.restore();
  }

  function drawMining(game) {
    const mine = game.mining;
    if (!mine.active || mine.progress <= 0) return;
    const info = BLOCK_INFO[mine.id];
    const frac = clamp(mine.progress / info.hardness, 0, 1);
    const x = mine.x * TILE;
    const y = mine.y * TILE;
    ctx.save();
    ctx.globalAlpha = 0.75;
    ctx.strokeStyle = '#1b1028';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < Math.ceil(frac * 5); i += 1) {
      const hx = tileHash(mine.x, mine.y, i + 1);
      const hy = tileHash(mine.x, mine.y, i + 21);
      ctx.beginPath();
      ctx.moveTo(x + 3 + hx * (TILE - 6), y + 3 + hy * (TILE - 6));
      ctx.lineTo(x + 3 + ((hx + 0.35) % 1) * (TILE - 6), y + 3 + ((hy + 0.4) % 1) * (TILE - 6));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(8, 10, 22, 0.55)';
    roundRect(ctx, x + 2, y - 7, TILE - 4, 4, 2);
    ctx.fill();
    ctx.fillStyle = frac > 0.7 ? '#ffd166' : '#7df0cc';
    roundRect(ctx, x + 2, y - 7, (TILE - 4) * frac, 4, 2);
    ctx.fill();
    ctx.restore();
  }

  function drawParticles(game) {
    for (const p of game.particles) {
      const alpha = clamp(p.life / p.max, 0, 1);
      ctx.globalAlpha = alpha;
      if (p.glow) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x * TILE, p.y * TILE, p.size * (1 + (1 - alpha) * 1.5), 0, 6.28);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
      } else {
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x * TILE - p.size / 2, p.y * TILE - p.size / 2, p.size, p.size);
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawPlayer(game) {
    const p = game.player;
    const clock = game.run.clock;
    if (p.invuln > 0 && Math.floor(clock * 18) % 2 === 0) ctx.globalAlpha = 0.35;
    ctx.save();
    const cx = (p.x + p.w / 2) * TILE;
    // The body hangs from its feet: at the bottom of the box under down gravity, at the top of the
    // box under up gravity, where it stands on the sky island's underside.
    const feet = game.gravity < 0 ? p.y * TILE : (p.y + p.h) * TILE;
    const halo = ctx.createRadialGradient(cx, feet - 22, 2, cx, feet - 22, 40);
    halo.addColorStop(0, 'rgba(170, 255, 226, 0.2)');
    halo.addColorStop(1, 'rgba(170, 255, 226, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, feet - 22, 40, 0, 6.28);
    ctx.fill();
    ctx.translate(cx, feet);
    if (game.gravity < 0) ctx.scale(1, -1);
    ctx.scale(p.face * 1.38, 1.38);

    const swing = p.swing;
    const walking = Math.abs(p.vx) > 0.4 && p.grounded;
    const leg = walking ? Math.sin(p.walk) * 4 : 0;
    const airborne = !p.grounded;

    // scarf, trailing behind the run
    const scarf = Math.sin(clock * 5 + p.x) * 3;
    ctx.fillStyle = '#ffb45e';
    ctx.beginPath();
    ctx.moveTo(-6, -22);
    ctx.quadraticCurveTo(-13 - Math.abs(p.vx) * 0.6, -24 + scarf, -17 - Math.abs(p.vx), -18 + scarf * 0.4);
    ctx.quadraticCurveTo(-11, -19, -5, -19);
    ctx.closePath();
    ctx.fill();

    // legs and boots
    ctx.fillStyle = '#20404b';
    ctx.fillRect(-5 + leg * 0.3, -11, 4, 9);
    ctx.fillRect(1 - leg * 0.3, -11, 4, 9);
    ctx.fillStyle = '#f3a94e';
    ctx.fillRect(-6 + leg * 0.3, -3, 5, 3);
    ctx.fillRect(1 - leg * 0.3, -3, 5, 3);

    // backpack
    ctx.fillStyle = '#c98a45';
    roundRect(ctx, -11, -23, 7, 12, 2.5);
    ctx.fill();
    ctx.fillStyle = '#ffe2a6';
    starPath(ctx, -7.5, -18, 2.4, 1, 4, 0);
    ctx.fill();

    // cloak/torso
    ctx.fillStyle = '#2fbf9c';
    ctx.beginPath();
    ctx.moveTo(-7, -24);
    ctx.lineTo(7, -24);
    ctx.lineTo(8, -10);
    ctx.lineTo(-8, -10);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#8dffd4';
    ctx.fillRect(-7, -24, 14, 2);
    ctx.fillStyle = '#187a64';
    ctx.fillRect(-8, -12, 16, 2);

    // head + hair + goggles
    ctx.fillStyle = '#ffd9b0';
    ctx.beginPath();
    ctx.arc(0, -29, 7, 0, 6.28);
    ctx.fill();
    ctx.fillStyle = '#25364d';
    ctx.beginPath();
    ctx.arc(0, -30.5, 7, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#15303c';
    ctx.fillRect(-6, -31, 12, 2.4);
    ctx.fillStyle = '#7df0cc';
    ctx.fillRect(1, -31, 3.5, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.fillRect(3, -30.5, 1, 1);

    // pickaxe: a pale handle and a violet head, swinging while mining
    const angle = -0.4 - swing * 1.4 + (walking ? Math.sin(p.walk) * 0.1 : 0);
    ctx.save();
    ctx.translate(6, -16);
    ctx.rotate(angle);
    ctx.fillStyle = '#e3d0a4';
    ctx.fillRect(0, -1.2, 15, 2.6);
    ctx.fillStyle = '#a08ddb';
    ctx.beginPath();
    ctx.moveTo(13, -6);
    ctx.lineTo(18, -1.5);
    ctx.lineTo(13, 4);
    ctx.lineTo(12, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // a small dust puff under a running boot
    if (walking && Math.floor(clock * 10) % 3 === 0) {
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = '#ffe9c0';
      ctx.beginPath();
      ctx.arc(-7, -2, 2.6, 0, 6.28);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function hud(game) {
    const run = game.run;
    const clock = run.clock;
    const panel = (x, y, w, h) => {
      ctx.fillStyle = 'rgba(7, 14, 26, 0.44)';
      roundRect(ctx, x, y, w, h, 12);
      ctx.fill();
      ctx.strokeStyle = 'rgba(190, 255, 235, 0.12)';
      ctx.lineWidth = 1;
      ctx.stroke();
    };

    panel(24, 20, 186, 52);
    // The rotating objectives sit under the hearts, quiet enough not to fight the isle.
    if (game.quests !== undefined) game.quests.drawPanel(ctx, game);
    for (let i = 0; i < MAX_HEARTS; i += 1) {
      const x = 52 + i * 42;
      const y = 46;
      heartPath(ctx, x, y, 24);
      if (i < run.hearts) {
        const g = ctx.createLinearGradient(x, y - 12, x, y + 12);
        g.addColorStop(0, '#ff9b8a');
        g.addColorStop(1, '#e34a68');
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 220, 220, 0.55)';
        ctx.lineWidth = 1;
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(10, 18, 30, 0.55)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 190, 190, 0.28)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }

    // gem pips
    const pipY = 44;
    const startX = VIEW.width / 2 - (GEM_TOTAL - 1) * 14;
    panel(startX - 44, 20, (GEM_TOTAL - 1) * 28 + 88, 52);
    for (let i = 0; i < GEM_TOTAL; i += 1) {
      const x = startX + i * 28;
      if (i < run.gems) {
        ctx.fillStyle = '#ffd66e';
        starPath(ctx, x, pipY, 9, 4, 4, clock * 0.5 + i);
        ctx.fill();
        ctx.strokeStyle = '#fff3c4';
        ctx.lineWidth = 1;
        ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(255, 236, 180, 0.32)';
        ctx.lineWidth = 1.4;
        starPath(ctx, x, pipY, 8, 3.4, 4, 0);
        ctx.stroke();
      }
    }

    // score, gravity and the flip ring
    panel(VIEW.width - 242, 18, 218, 92);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(210, 245, 255, 0.65)';
    ctx.font = `600 11px ${FONT}`;
    ctx.letterSpacing = '2px';
    ctx.fillText('SCORE', VIEW.width - 28, 42);
    ctx.letterSpacing = '0px';
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 24px ${FONT}`;
    ctx.fillText(String(run.mode === MODE.WON ? run.finalScore : run.gems * 100 + run.blocksPlaced * 2), VIEW.width - 28, 69);
    ctx.fillStyle = game.gravity < 0 ? '#e3b6ff' : '#8dffd4';
    ctx.font = `600 11px ${FONT}`;
    ctx.fillText(game.gravity < 0 ? 'GRAVITY ↑' : 'GRAVITY ↓', VIEW.width - 28, 90);

    const ringX = VIEW.width - 204;
    const ringY = 56;
    const radius = 22;
    const left = clamp(run.flipTimer / (run.warned ? FLIP_WARNING : FLIP_PERIOD), 0, 1);
    const warn = run.flipTimer <= FLIP_WARNING;
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.beginPath();
    ctx.arc(ringX, ringY, radius, 0, 6.28);
    ctx.stroke();
    ctx.strokeStyle = warn ? `rgba(255, ${120 + Math.floor(80 * Math.sin(clock * 12))}, 90, 1)` : '#7df0cc';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(ringX, ringY, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - left));
    ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.textAlign = 'center';
    ctx.fillStyle = warn ? '#ffd9c9' : '#eafff8';
    ctx.font = `700 17px ${FONT}`;
    ctx.fillText(String(Math.max(0, Math.ceil(run.flipTimer))), ringX, ringY + 6);
    ctx.font = `600 8px ${FONT}`;
    ctx.letterSpacing = '1px';
    ctx.fillStyle = 'rgba(220, 250, 255, 0.6)';
    ctx.fillText('FLIP', ringX, ringY + 38);
    ctx.letterSpacing = '0px';

    // hotbar
    const slotW = 54;
    const gap = 8;
    const total = HOTBAR.length * slotW + (HOTBAR.length - 1) * gap;
    const start = VIEW.width / 2 - total / 2;
    const baseY = VIEW.height - 74;
    for (let i = 0; i < HOTBAR.length; i += 1) {
      const id = HOTBAR[i];
      const selected = i === game.slot;
      const x = start + i * (slotW + gap);
      const y = baseY - (selected ? 8 : 0);
      ctx.fillStyle = selected ? 'rgba(20, 50, 48, 0.9)' : 'rgba(7, 16, 28, 0.62)';
      roundRect(ctx, x, y, slotW, slotW, 10);
      ctx.fill();
      ctx.strokeStyle = selected ? '#8dffd4' : 'rgba(190, 230, 240, 0.2)';
      ctx.lineWidth = selected ? 2 : 1;
      ctx.stroke();
      if (selected) {
        ctx.shadowColor = 'rgba(120, 255, 215, 0.55)';
        ctx.shadowBlur = 14;
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
      const pal = BLOCK_INFO[id].palette;
      const icon = tileTexture(id, 1, 1);
      ctx.save();
      roundRect(ctx, x + 10, y + 9, 34, 34, 5);
      ctx.clip();
      ctx.drawImage(icon, x + 10, y + 9, 34, 34);
      ctx.restore();
      ctx.fillStyle = 'rgba(4, 10, 18, 0.55)';
      ctx.fillRect(x + 6, y + 6, 12, 12);
      ctx.fillStyle = 'rgba(220, 250, 255, 0.85)';
      ctx.font = `600 9px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(String(i + 1), x + 12, y + 15);
      const count = game.inventory[id] ?? 0;
      ctx.fillStyle = count > 0 ? '#ffffff' : 'rgba(255,255,255,0.35)';
      ctx.font = `700 13px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(String(count), x + slotW - 7, y + slotW - 7);
      ctx.fillStyle = pal.light;
      ctx.globalAlpha = 1;
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(225, 250, 245, 0.8)';
    ctx.font = `600 12px ${FONT}`;
    ctx.letterSpacing = '2px';
    ctx.fillText(BLOCK_INFO[HOTBAR[game.slot]].name.toUpperCase(), VIEW.width / 2, baseY - 18);
    ctx.letterSpacing = '0px';

    // hint line and toast
    if (run.hintT > 0 && run.mode === MODE.PLAY) {
      ctx.globalAlpha = Math.min(1, run.hintT / 3);
      ctx.fillStyle = 'rgba(220, 245, 250, 0.7)';
      ctx.font = `500 13px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.fillText('A/D move   •   W jump   •   hold click to mine   •   1-6 build   •   R restart', 28, VIEW.height - 22);
      ctx.globalAlpha = 1;
    }
    if (run.messageT > 0 && run.message !== '') {
      const alpha = Math.min(1, run.messageT / 0.6);
      ctx.globalAlpha = alpha;
      ctx.font = `600 17px ${FONT}`;
      ctx.textAlign = 'center';
      const w = ctx.measureText(run.message).width + 44;
      ctx.fillStyle = 'rgba(8, 16, 30, 0.6)';
      roundRect(ctx, VIEW.width / 2 - w / 2, 118, w, 38, 19);
      ctx.fill();
      ctx.fillStyle = '#fff3d2';
      ctx.fillText(run.message, VIEW.width / 2, 143);
      ctx.globalAlpha = 1;
    }

    // crosshair over the world
    drawCrosshair(game);
  }

  function drawCrosshair(game) {
    const m = game.mouse;
    const hover = game.hover;
    let valid = false;
    if (hover !== null) {
      const id = game.world.get(hover.x, hover.y);
      const c = { x: game.player.x + game.player.w / 2, y: game.player.y + game.player.h / 2 };
      valid = id !== AIR && id !== BEACON && Math.hypot(hover.x + 0.5 - c.x, hover.y + 0.5 - c.y) <= 5.4;
      if (valid) {
        const sx = hover.x * TILE - game.camera.x;
        const sy = hover.y * TILE - game.camera.y;
        ctx.strokeStyle = game.mining.active ? 'rgba(255, 210, 110, 0.95)' : 'rgba(255, 255, 255, 0.6)';
        ctx.lineWidth = 2;
        roundRect(ctx, sx + 1, sy + 1, TILE - 2, TILE - 2, 4);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = valid ? 'rgba(255, 213, 115, 0.95)' : 'rgba(220, 250, 245, 0.75)';
    ctx.lineWidth = 1.6;
    const r = 9;
    ctx.beginPath();
    ctx.moveTo(m.x - r, m.y);
    ctx.lineTo(m.x - 3, m.y);
    ctx.moveTo(m.x + 3, m.y);
    ctx.lineTo(m.x + r, m.y);
    ctx.moveTo(m.x, m.y - r);
    ctx.lineTo(m.x, m.y - 3);
    ctx.moveTo(m.x, m.y + 3);
    ctx.lineTo(m.x, m.y + r);
    ctx.stroke();
  }

  function warningOverlay(game) {
    const run = game.run;
    if (run.mode !== MODE.PLAY || run.flipTimer > FLIP_WARNING) return;
    const t = 1 - run.flipTimer / FLIP_WARNING;
    const pulse = 0.5 + 0.5 * Math.sin(run.clock * 12);
    const alpha = (0.22 + 0.3 * pulse) * (0.4 + t * 0.6);
    const edge = 230;
    const left = ctx.createLinearGradient(0, 0, edge, 0);
    left.addColorStop(0, `rgba(255, 150, 80, ${alpha})`);
    left.addColorStop(1, 'rgba(255, 150, 80, 0)');
    ctx.fillStyle = left;
    ctx.fillRect(0, 0, edge, VIEW.height);
    const right = ctx.createLinearGradient(VIEW.width, 0, VIEW.width - edge, 0);
    right.addColorStop(0, `rgba(255, 150, 80, ${alpha})`);
    right.addColorStop(1, 'rgba(255, 150, 80, 0)');
    ctx.fillStyle = right;
    ctx.fillRect(VIEW.width - edge, 0, edge, VIEW.height);

    ctx.textAlign = 'center';
    ctx.fillStyle = `rgba(255, 222, 180, ${0.55 + pulse * 0.45})`;
    ctx.font = `700 15px ${FONT}`;
    ctx.letterSpacing = '5px';
    ctx.fillText(game.gravity > 0 ? '▲  GRAVITY IS TURNING  ▲' : '▼  GRAVITY IS TURNING  ▼', VIEW.width / 2, 232);
    ctx.letterSpacing = '0px';
  }

  function flipFlash(game) {
    if (game.flipFlash <= 0) return;
    const a = game.flipFlash;
    ctx.fillStyle = game.gravity < 0 ? `rgba(190, 150, 255, ${a * 0.3})` : `rgba(255, 235, 200, ${a * 0.25})`;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  }

  function titleScreen(game) {
    const clock = game.run.clock;
    ctx.fillStyle = 'rgba(4, 11, 22, 0.46)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    const vignette = ctx.createRadialGradient(VIEW.width / 2, VIEW.height / 2, 180, VIEW.width / 2, VIEW.height / 2, 720);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(2, 6, 16, 0.7)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    const band = ctx.createLinearGradient(0, 86, 0, 432);
    band.addColorStop(0, 'rgba(4, 11, 22, 0)');
    band.addColorStop(0.22, 'rgba(4, 11, 22, 0.62)');
    band.addColorStop(0.78, 'rgba(4, 11, 22, 0.62)');
    band.addColorStop(1, 'rgba(4, 11, 22, 0)');
    ctx.fillStyle = band;
    ctx.fillRect(0, 86, VIEW.width, 346);

    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(180, 240, 230, 0.8)';
    ctx.font = `600 13px ${FONT}`;
    ctx.letterSpacing = '7px';
    ctx.fillText('A GRAVITY-TURNING BLOCK SANDBOX', VIEW.width / 2, 158);
    ctx.letterSpacing = '0px';

    const bob = Math.sin(clock * 1.1) * 4;
    ctx.save();
    ctx.translate(VIEW.width / 2, 248 + bob);
    ctx.shadowColor = 'rgba(20, 255, 210, 0.35)';
    ctx.shadowBlur = 34;
    const grad = ctx.createLinearGradient(0, -70, 0, 70);
    grad.addColorStop(0, '#eafff8');
    grad.addColorStop(0.45, '#8dffd4');
    grad.addColorStop(1, '#ffcf7a');
    ctx.fillStyle = grad;
    ctx.font = `800 84px ${FONT}`;
    ctx.letterSpacing = '8px';
    ctx.fillText('FLIPFALL', 0, 0);
    ctx.letterSpacing = '24px';
    ctx.font = `800 58px ${FONT}`;
    ctx.fillStyle = '#ffd88a';
    ctx.shadowColor = 'rgba(255, 180, 90, 0.35)';
    ctx.shadowBlur = 26;
    ctx.fillText('ISLE', 12, 70);
    ctx.letterSpacing = '0px';
    ctx.restore();

    // gem ornaments either side of the title
    for (let i = 0; i < 4; i += 1) {
      const side = i < 2 ? -1 : 1;
      const x = VIEW.width / 2 + side * (270 + (i % 2) * 42);
      const y = 228 + ((i % 2) * 46 - 18);
      ctx.globalAlpha = 0.5 + 0.4 * Math.sin(clock * 2 + i);
      ctx.fillStyle = '#ffd66e';
      starPath(ctx, x, y, 8, 3.4, 4, clock * 0.4 + i);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    ctx.fillStyle = 'rgba(228, 252, 246, 0.82)';
    ctx.font = `500 17px ${FONT}`;
    ctx.fillText('Two islands, one sky. Every 25 seconds the world turns over.', VIEW.width / 2, 368);
    ctx.fillStyle = 'rgba(200, 240, 240, 0.55)';
    ctx.font = `500 14px ${FONT}`;
    ctx.fillText('Dig out eight star-gems, ride the flip to the violet isle, and wake the shrine.', VIEW.width / 2, 394);

    const pulse = 0.5 + 0.5 * Math.sin(clock * 3);
    ctx.fillStyle = `rgba(20, 60, 52, ${0.65 + pulse * 0.2})`;
    roundRect(ctx, VIEW.width / 2 - 148, 430, 296, 58, 29);
    ctx.fill();
    ctx.strokeStyle = `rgba(141, 255, 212, ${0.55 + pulse * 0.4})`;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#eafff8';
    ctx.font = `700 19px ${FONT}`;
    ctx.letterSpacing = '4px';
    ctx.fillText('CLICK TO PLAY', VIEW.width / 2, 466);
    ctx.letterSpacing = '0px';

    ctx.fillStyle = 'rgba(4, 11, 22, 0.5)';
    roundRect(ctx, VIEW.width / 2 - 390, 510, 780, 88, 18);
    ctx.fill();
    ctx.strokeStyle = 'rgba(160, 230, 220, 0.1)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(210, 240, 240, 0.62)';
    ctx.font = `500 13px ${FONT}`;
    ctx.fillText('A / D  move     W  jump     HOLD CLICK  mine     1 - 6  build     R  restart', VIEW.width / 2, 540);
    ctx.fillStyle = game.music.isMuted() ? 'rgba(190, 220, 220, 0.32)' : 'rgba(190, 220, 220, 0.6)';
    ctx.font = `500 12px ${FONT}`;
    ctx.fillText(game.music.isMuted() ? 'M: music off' : 'M: music', VIEW.width / 2, 560);
    ctx.fillStyle = 'rgba(255, 214, 140, 0.7)';
    ctx.font = `600 12px ${FONT}`;
    ctx.letterSpacing = '3px';
    ctx.fillText('THE VOID TAKES A HEART — YOU HAVE THREE', VIEW.width / 2, 578);
    ctx.letterSpacing = '0px';
  }

  function endScreen(game) {
    const won = game.run.mode === MODE.WON;
    const clock = game.run.clock;
    ctx.fillStyle = won ? 'rgba(10, 6, 26, 0.72)' : 'rgba(6, 10, 20, 0.78)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    const panelGrad = ctx.createLinearGradient(0, 130, 0, 590);
    panelGrad.addColorStop(0, won ? 'rgba(43, 30, 72, 0.96)' : 'rgba(24, 32, 48, 0.96)');
    panelGrad.addColorStop(1, won ? 'rgba(17, 12, 36, 0.96)' : 'rgba(10, 15, 26, 0.96)');
    ctx.fillStyle = panelGrad;
    roundRect(ctx, VIEW.width / 2 - 300, 120, 600, 470, 24);
    ctx.fill();
    ctx.strokeStyle = won ? 'rgba(255, 214, 120, 0.55)' : 'rgba(150, 200, 230, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = won ? 'rgba(255, 226, 150, 0.85)' : 'rgba(180, 210, 235, 0.72)';
    ctx.font = `600 12px ${FONT}`;
    ctx.letterSpacing = '6px';
    ctx.fillText(won ? 'THE SHRINE WAKES' : 'THE VOID KEEPS WHAT FALLS', VIEW.width / 2, 176);
    ctx.letterSpacing = '0px';

    ctx.fillStyle = won ? '#ffe6a3' : '#d8ecff';
    ctx.font = `800 44px ${FONT}`;
    ctx.letterSpacing = '4px';
    ctx.fillText(won ? 'ISLE RESTORED' : 'LOST TO THE SKY', VIEW.width / 2, 234);
    ctx.letterSpacing = '0px';

    if (won) {
      const rows = [
        ['Star-gems', `${game.run.gems} × 100`],
        ['Blocks placed', `${game.run.blocksPlaced} × 2`],
        ['Time bonus', `+${game.run.timeBonus}`],
      ];
      ctx.font = `500 16px ${FONT}`;
      rows.forEach((row, i) => {
        const y = 290 + i * 32;
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(220, 240, 240, 0.7)';
        ctx.fillText(row[0], VIEW.width / 2 - 170, y);
        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(220, 240, 240, 0.55)';
        ctx.fillText(String(row[1]), VIEW.width / 2 + 170, y);
        ctx.textAlign = 'center';
      });
      ctx.strokeStyle = 'rgba(255, 226, 150, 0.25)';
      ctx.beginPath();
      ctx.moveTo(VIEW.width / 2 - 170, 388);
      ctx.lineTo(VIEW.width / 2 + 170, 388);
      ctx.stroke();
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fff4cf';
      ctx.font = `700 18px ${FONT}`;
      ctx.fillText('TOTAL', VIEW.width / 2 - 170, 420);
      ctx.textAlign = 'right';
      ctx.font = `800 30px ${FONT}`;
      ctx.fillText(String(game.run.finalScore), VIEW.width / 2 + 170, 424);
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(220, 240, 250, 0.55)';
      ctx.font = `500 13px ${FONT}`;
      ctx.fillText(
        `${timeText(game.run.elapsed)} in the isle   •   ${game.run.flips} gravity flips   •   ${game.run.hearts} hearts left`,
        VIEW.width / 2,
        454,
      );
    } else {
      ctx.fillStyle = 'rgba(220, 238, 250, 0.72)';
      ctx.font = `500 16px ${FONT}`;
      ctx.fillText('You gathered', VIEW.width / 2, 300);
      ctx.fillStyle = '#ffd66e';
      ctx.font = `800 54px ${FONT}`;
      ctx.fillText(`${game.run.gems} / ${GEM_TOTAL}`, VIEW.width / 2, 362);
      ctx.fillStyle = 'rgba(220, 238, 250, 0.72)';
      ctx.font = `500 16px ${FONT}`;
      ctx.fillText('star-gems before the void ran out of hearts.', VIEW.width / 2, 394);
      ctx.fillStyle = 'rgba(200, 225, 240, 0.5)';
      ctx.font = `500 13px ${FONT}`;
      ctx.fillText(`${game.run.blocksPlaced} blocks placed   •   ${timeText(game.run.elapsed)} survived`, VIEW.width / 2, 428);
    }

    const pulse = 0.5 + 0.5 * Math.sin(clock * 3);
    ctx.fillStyle = won ? `rgba(70, 58, 34, ${0.8})` : 'rgba(24, 44, 60, 0.85)';
    roundRect(ctx, button.x, button.y, button.w, button.h, 30);
    ctx.fill();
    ctx.strokeStyle = won ? `rgba(255, 214, 120, ${0.55 + pulse * 0.4})` : `rgba(150, 230, 230, ${0.4 + pulse * 0.3})`;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#f7fff9';
    ctx.font = `700 17px ${FONT}`;
    ctx.letterSpacing = '3px';
    ctx.fillText('PLAY AGAIN  [R]', VIEW.width / 2, button.y + 38);
    ctx.letterSpacing = '0px';
    ctx.fillStyle = 'rgba(210, 240, 240, 0.45)';
    ctx.font = `500 12px ${FONT}`;
    ctx.fillText(won ? 'The islands rebuild every run.' : 'The sky forgives. Try again.', VIEW.width / 2, 614);
  }

  function draw(game) {
    ctx.save();
    if (ambientWorld !== game.world) {
      ambientWorld = game.world;
      ambient = createAmbient(game.seed, game.world);
    }
    ambient.update(game);
    if (game.day !== undefined) game.day.update(game);
    if (game.weather !== undefined) game.weather.update(game);
    if (game.quests !== undefined) game.quests.update(game);
    // The night arrangement follows the hour; the flip still chooses between the other two.
    if (game.run.mode === MODE.PLAY) game.music.setNight(game.day.isNight());
    sky(game);
    if (game.day !== undefined) game.day.back(ctx, game);
    ambient.back(ctx, game);
    drawMotes(game, false);
    drawWorld(game);
    ambient.front(ctx, game);
    // Rain, star-snow and gust streaks sit in front of the islands and behind the HUD.
    if (game.weather !== undefined) game.weather.draw(ctx, game);
    drawMotes(game, true);
    if (game.day !== undefined) game.day.overlay(ctx, game);
    warningOverlay(game);
    flipFlash(game);
    if (game.hurtFlash > 0) {
      ctx.fillStyle = `rgba(255, 60, 80, ${game.hurtFlash * 0.22})`;
      ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    }
    if (game.run.mode === MODE.PLAY) hud(game);
    else if (game.run.mode === MODE.TITLE) {
      titleScreen(game);
    } else {
      endScreen(game);
    }
    // Toasts float over every screen; a record set at the end screen should still be readable.
    if (game.quests !== undefined) game.quests.drawToasts(ctx, game);
    ctx.restore();
  }

  return { draw, button };
}

export { timeText };
