// The player's body and the one physics that works under both gravities: an axis-separated tile
// collision box, a jump that always fires away from the live gravity, and a grounded probe that
// knows whether "ground" is the topside of the ground island or the underside of the sky island.
// The body is self-contained: it touches no audio, camera or screen state, only the world's solids.

import { PLAYER } from './config.js';

const EPS = 0.0001;

export function createPlayer(spawn) {
  return {
    x: spawn.x,
    y: spawn.y,
    w: PLAYER.width,
    h: PLAYER.height,
    vx: 0,
    vy: 0,
    grounded: false,
    gravity: 1,
    face: 1,
    walk: 0,
    swing: 0,
    invuln: 0,
  };
}

export function respawnPlayer(player, spawn) {
  player.x = spawn.x;
  player.y = spawn.y;
  player.vx = 0;
  player.vy = 0;
  player.grounded = false;
  player.invuln = 1.8;
  player.swing = 0;
}

function solidColumn(world, tx, y0, y1) {
  for (let ty = Math.floor(y0); ty <= Math.floor(y1); ty += 1) if (world.isSolid(tx, ty)) return true;
  return false;
}

function moveX(player, world, dx) {
  player.x += dx;
  const y0 = player.y + 0.04;
  const y1 = player.y + player.h - 0.04;
  if (dx > 0) {
    const tx = Math.floor(player.x + player.w);
    if (solidColumn(world, tx, y0, y1)) {
      player.x = tx - player.w - EPS;
      player.vx = 0;
    }
  } else if (dx < 0) {
    const tx = Math.floor(player.x);
    if (solidColumn(world, tx, y0, y1)) {
      player.x = tx + 1 + EPS;
      player.vx = 0;
    }
  }
}

function moveY(player, world, dt) {
  player.y += player.vy * dt;
  const x0 = player.x + 0.04;
  const x1 = player.x + player.w - 0.04;
  const hits = (ty) => world.isSolid(Math.floor(x0), ty) || world.isSolid(Math.floor(x1), ty);

  if (player.vy > 0) {
    const ty = Math.floor(player.y + player.h);
    if (hits(ty)) {
      player.y = ty - player.h;
      player.vy = 0;
      if (player.gravity > 0) player.grounded = true;
      return true;
    }
  } else if (player.vy < 0) {
    const ty = Math.floor(player.y);
    if (hits(ty)) {
      player.y = ty + 1;
      player.vy = 0;
      if (player.gravity < 0) player.grounded = true;
      return true;
    }
  }
  return false;
}

/**
 * Advance the body one fixed step. `controls` is { move: -1|0|1, jump: boolean }; jump is consumed by
 * the caller. The jump always fires opposite `player.gravity`, so W/Space lifts you on the ground
 * island and drops you from the sky island's underside after a flip.
 */
export function updatePlayer(player, world, controls, dt) {
  const gravity = player.gravity;
  const accel = player.grounded ? 52 : 30;
  const target = controls.move * PLAYER.speed;
  const delta = target - player.vx;
  const maxDelta = accel * dt;
  player.vx += Math.max(-maxDelta, Math.min(maxDelta, delta));
  if (controls.move !== 0) player.face = controls.move > 0 ? 1 : -1;

  if (controls.move !== 0 && player.grounded) player.walk += dt * 9;
  else player.walk *= 0.86;

  if (controls.jump && player.grounded) {
    player.vy = -gravity * PLAYER.jump;
    player.grounded = false;
    player.jumpFired = true;
  }

  player.vy += gravity * PLAYER.gravity * dt;
  player.vy = Math.max(-PLAYER.maxFall, Math.min(PLAYER.maxFall, player.vy));

  // Small horizontal steps keep a fast body from tunnelling through a one-tile wall.
  const dx = player.vx * dt;
  const steps = Math.max(1, Math.ceil(Math.abs(dx) / 0.4));
  for (let i = 0; i < steps; i += 1) moveX(player, world, dx / steps);
  moveY(player, world, dt);

  // A grounded probe along the live gravity's floor, so resting on either island reads as grounded.
  if (player.grounded) {
    const x0 = Math.floor(player.x + 0.06);
    const x1 = Math.floor(player.x + player.w - 0.06);
    const probeY = gravity > 0 ? Math.floor(player.y + player.h + 0.04) : Math.floor(player.y - 0.04);
    player.grounded = world.isSolid(x0, probeY) || world.isSolid(x1, probeY);
  } else if (player.vy === 0) {
    const x0 = Math.floor(player.x + 0.06);
    const x1 = Math.floor(player.x + player.w - 0.06);
    const probeY = gravity > 0 ? Math.floor(player.y + player.h + 0.04) : Math.floor(player.y - 0.04);
    if (world.isSolid(x0, probeY) || world.isSolid(x1, probeY)) player.grounded = true;
  }

  if (player.invuln > 0) player.invuln = Math.max(0, player.invuln - dt);
  if (player.swing > 0) player.swing = Math.max(0, player.swing - dt * 3.2);
}

/** The centre of the body, in tiles, for reach checks and the camera. */
export function playerCenter(player) {
  return { x: player.x + player.w / 2, y: player.y + player.h / 2 };
}
