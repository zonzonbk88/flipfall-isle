// Flipfall Isle's hand-in.
//
// This script packages the playable game for the bounty: it copies game/ (the static page and its
// ES modules, which need no build step) and screenshots/ (the JPEG renders of the finished isle)
// into the output directory, then asks the vendored make.fun library to describe everything in
// dossier.json. The dossier is what the judge reads, so this is the one place that must agree
// exactly with the gate's limits.
//
// Run it with:   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// Node 22+ runs the .ts file directly; the only imports are Node's standard library and the
// make.fun dossier builder under vendor/, which is vendored byte for byte and never edited.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

/** The limits the bounty's gate applies to an entry, passed through untouched. */
const CAPS = {
  text_max_bytes: 163_840,
  screenshots: { max: 4, max_bytes: 262_144 },
  game_max_files: 993,
  game_max_bytes: 50_331_648,
  game_path_max_bytes: 1000,
};

/** The repository root: this file sits at the top of it beside game/ and screenshots/. */
const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)));
const GAME_DIR = join(ROOT, 'game');
const SHOTS_DIR = join(ROOT, 'screenshots');
const OUT_DIR = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

/** Walk a directory and total its regular files and bytes; for the report, not the dossier. */
function measure(dir: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      const inner = measure(path);
      files += inner.files;
      bytes += inner.bytes;
    } else if (entry.isFile()) {
      files += 1;
      bytes += statSync(path).size;
    }
  }
  return { files, bytes };
}

/** Fail the hand-in with a message a person can act on, rather than a stack trace. */
function require(condition: boolean, message: string): void {
  if (!condition) {
    console.error(`main.ts: ${message}`);
    process.exit(1);
  }
}

/** Replace a directory in the output, so a second run never leaves stale files behind. */
function replaceDir(source: string, destination: string): { files: number; bytes: number } {
  rmSync(destination, { recursive: true, force: true });
  cpSync(source, destination, { recursive: true });
  return measure(destination);
}

const started = Date.now();
console.log('Flipfall Isle — packaging the entry');
console.log(`  repository : ${ROOT}`);
console.log(`  output     : ${OUT_DIR}`);

require(existsSync(GAME_DIR), `no game/ directory at ${GAME_DIR}`);
require(statSync(GAME_DIR).isDirectory(), `game is not a directory at ${GAME_DIR}`);
require(existsSync(join(GAME_DIR, 'index.html')), `game/index.html is missing at ${join(GAME_DIR, 'index.html')}`);

// The page must actually load its boot module, and the dossier builder walks that import graph, so
// check the one file main.js needs before copying anything.
const page = readFileSync(join(GAME_DIR, 'index.html'), 'utf8');
require(page.includes('src/main.js'), 'game/index.html does not load ./src/main.js');
require(existsSync(join(GAME_DIR, 'src', 'main.js')), 'game/src/main.js is missing');
require(resolve(OUT_DIR) !== GAME_DIR, 'the output directory cannot be game/ itself');
require(!existsSync(OUT_DIR) || statSync(OUT_DIR).isDirectory(), `output path is not a directory: ${OUT_DIR}`);

mkdirSync(OUT_DIR, { recursive: true });

console.log('  copying game/');
const game = replaceDir(GAME_DIR, join(OUT_DIR, 'game'));

let shots = { files: 0, bytes: 0 };
if (existsSync(SHOTS_DIR)) {
  if (statSync(SHOTS_DIR).isDirectory()) {
    console.log('  copying screenshots/');
    shots = replaceDir(SHOTS_DIR, join(OUT_DIR, 'screenshots'));
  } else {
    console.warn('  screenshots is not a directory; skipping it');
  }
} else {
  console.log('  no screenshots/ directory; the dossier will carry the game alone');
}

const dossierPath = join(OUT_DIR, 'dossier.json');
let dossierBytes = 0;
try {
  const dossier = buildDossier(OUT_DIR, CAPS);
  dossierBytes = Buffer.byteLength(dossier);
  writeFileSync(dossierPath, dossier);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  const limit = (error as { limit?: string }).limit;
  console.error(`main.ts: buildDossier refused the entry${limit ? ` (limit: ${limit})` : ''}: ${message}`);
  process.exit(1);
}

require(existsSync(dossierPath) && statSync(dossierPath).size === dossierBytes, 'dossier.json was not written');

console.log('  build report');
console.log(`    game files copied      : ${game.files} (${game.bytes} bytes)`);
console.log(`    screenshots found      : ${shots.files} (${shots.bytes} bytes)`);
console.log(`    dossier.json written   : ${dossierBytes} bytes`);
console.log(`    dossier path           : ${dossierPath}`);
console.log(`    finished in            : ${((Date.now() - started) / 1000).toFixed(2)} s`);
console.log('  entry ready');
