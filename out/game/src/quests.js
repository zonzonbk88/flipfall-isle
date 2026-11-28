// The isle's little ledger. Three rotating objectives sit in a small HUD panel and change as they
// are finished: break a run of blocks, prize out star-gems, ride the gravity flips, build outward,
// stand on the sky island, last ninety seconds, or wake the shrine. Achievements are the longer
// marks — the first ascent, a shrine woken without a scratch, a quick pilgrimage, a run of flips,
// the eight gems — and each one announces itself once per run.
//
// This module is pure bookkeeping: it listens to progress from game.js and never changes a heart,
// a gem, a block or the clock. The only numbers it owns are its own counters and the best-run
// records kept in memory for the session: best score, gems, blocks, time, flips and the win/loss
// tally. A restart clears the active quests and starts the rotation again, but the records stay,
// because that is the point of a best.
//
// All drawing is in screen space and deliberately quiet: a narrow panel down the left under the
// hearts, a stack of toasts fading in beneath the score, and nothing that covers the isle.

import { VIEW } from './config.js';

const FONT = '"Avenir Next", "Segoe UI", "Trebuchet MS", system-ui, sans-serif';
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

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

/** The rotating objectives. `event` names the hook that advances them. */
const TEMPLATES = [
  { key: 'mine', title: 'Break 12 blocks', short: 'MINE', target: 12, event: 'block' },
  { key: 'gems', title: 'Prize out 2 star-gems', short: 'GEMS', target: 2, event: 'gem' },
  { key: 'flips', title: 'Ride 2 gravity flips', short: 'FLIPS', target: 2, event: 'flip' },
  { key: 'build', title: 'Place 8 blocks', short: 'BUILD', target: 8, event: 'place' },
  { key: 'sky', title: 'Stand on the sky isle', short: 'ASCEND', target: 1, event: 'sky' },
  { key: 'survive', title: 'Survive 90 seconds', short: 'ENDURE', target: 90, event: 'time' },
  { key: 'shrine', title: 'Wake the beacon shrine', short: 'SHRINE', target: 1, event: 'win' },
];

/** The once-a-run achievements, checked against the same counters. */
const ACHIEVEMENTS = [
  { key: 'ascent', title: 'FIRST ASCENT', note: 'stood on the sky isle' },
  { key: 'flipwright', title: 'FLIPWRIGHT', note: 'four flips in a single run' },
  { key: 'hoard', title: 'ALL EIGHT', note: 'every star-gem in one run' },
  { key: 'swift', title: 'SWIFT PILGRIM', note: 'shrine woken under three minutes' },
  { key: 'unbroken', title: 'UNBROKEN', note: 'the shrine woken without losing a heart' },
];

function makeRecord() {
  return { score: 0, gems: 0, blocks: 0, time: 0, flips: 0, wins: 0, losses: 0, runs: 0, objectives: 0 };
}

export function createQuests(seed = 1) {
  const state = {
    seed,
    clock: 0,
    lastClock: null,
    lastElapsed: 0,
    deck: [],
    deckIndex: 0,
    active: [],
    replaceQueue: [],
    toasts: [],
    unlocked: new Set(),
    records: makeRecord(),
    panelOpen: true,
    counters: { mined: 0, gems: 0, flips: 0, placed: 0, sky: 0, damaged: false, won: false },
    runSeconds: 0,
  };

  // ---------------------------------------------------------------- deck, quests, records

  function shuffledDeck() {
    const keys = TEMPLATES.map((_, index) => index);
    let salt = (seed ^ 0x1b873593) >>> 0;
    const next = () => {
      salt = (Math.imul(salt ^ (salt >>> 15), 2246822519) + 1013904223) >>> 0;
      return (salt ^ (salt >>> 13)) / 4294967296;
    };
    for (let i = keys.length - 1; i > 0; i -= 1) {
      const j = Math.floor(next() * (i + 1));
      const value = keys[i];
      keys[i] = keys[j];
      keys[j] = value;
    }
    return keys;
  }

  function nextTemplate() {
    if (state.deckIndex >= state.deck.length) {
      state.deck = shuffledDeck();
      state.deckIndex = 0;
    }
    const index = state.deck[state.deckIndex % state.deck.length];
    state.deckIndex += 1;
    return TEMPLATES[index];
  }

  function makeQuest(template) {
    return {
      key: template.key,
      title: template.title,
      short: template.short,
      event: template.event,
      target: template.target,
      progress: 0,
      done: false,
      flash: 0,
    };
  }

  function fillActive() {
    state.active = [];
    const used = new Set();
    while (state.active.length < 3) {
      const template = nextTemplate();
      if (used.has(template.key)) continue;
      used.add(template.key);
      state.active.push(makeQuest(template));
    }
  }

  function resetForRun(game) {
    state.deck = shuffledDeck();
    state.deckIndex = 0;
    state.replaceQueue = [];
    state.toasts = [];
    state.unlocked = new Set();
    state.counters = { mined: 0, gems: 0, flips: 0, placed: 0, sky: 0, damaged: false, won: false };
    state.runSeconds = 0;
    state.lastElapsed = game !== undefined ? game.run.elapsed : 0;
    state.lastClock = null;
    fillActive();
  }

  /** Called once when a real run leaves the title screen, so the tally counts played runs only. */
  function beginRun() {
    state.records.runs += 1;
  }

  function reset(seedValue = state.seed, game) {
    state.seed = seedValue;
    state.clock = 0;
    resetForRun(game);
  }

  reset(seed);

  // ---------------------------------------------------------------- toasts

  function toast(title, note, tone = 'quest') {
    // Keep the stack short: the oldest toast makes way for the newest.
    if (state.toasts.length >= 3) state.toasts.shift();
    state.toasts.push({ title, note, tone, life: 3.8, maxLife: 3.8, age: 0 });
  }

  function unlock(achievement) {
    if (state.unlocked.has(achievement.key)) return;
    state.unlocked.add(achievement.key);
    toast(achievement.title, achievement.note, 'achievement');
  }

  function checkAchievements(game) {
    const c = state.counters;
    if (c.sky > 0) unlock(ACHIEVEMENTS[0]);
    if (c.flips >= 4) unlock(ACHIEVEMENTS[1]);
    if (c.gems >= 8) unlock(ACHIEVEMENTS[2]);
  }

  // ---------------------------------------------------------------- progress hooks

  function advance(event, amount) {
    for (const quest of state.active) {
      if (quest.done || quest.event !== event) continue;
      quest.progress = Math.min(quest.target, quest.progress + amount);
      quest.flash = 0.5;
      if (quest.progress >= quest.target) {
        quest.done = true;
        quest.flash = 1;
        state.records.objectives += 1;
        toast('OBJECTIVE MET', quest.title, 'complete');
        state.replaceQueue.push({ quest, timer: 2.4 });
      }
    }
  }

  function replaceTimer(dt) {
    for (const entry of state.replaceQueue) {
      entry.timer -= dt;
      if (entry.timer > 0) continue;
      const index = state.active.indexOf(entry.quest);
      if (index === -1) continue;
      const used = new Set(state.active.map((quest) => quest.key));
      let template = nextTemplate();
      for (let attempts = 0; attempts < TEMPLATES.length && used.has(template.key); attempts += 1) {
        template = nextTemplate();
      }
      state.active[index] = makeQuest(template);
      state.replaceQueue = state.replaceQueue.filter((other) => other !== entry);
    }
  }

  function onBlock(game, id) {
    state.counters.mined += 1;
    advance('block', 1);
    void game;
    void id;
  }

  function onPlace(game) {
    state.counters.placed += 1;
    advance('place', 1);
    void game;
  }

  function onGem(game) {
    state.counters.gems += 1;
    advance('gem', 1);
    if (state.counters.gems >= 8) unlock(ACHIEVEMENTS[2]);
    void game;
  }

  function onFlip(game) {
    state.counters.flips += 1;
    advance('flip', 1);
    if (state.counters.flips >= 4) unlock(ACHIEVEMENTS[1]);
    void game;
  }

  function onSky(game) {
    if (state.counters.sky > 0) return;
    state.counters.sky += 1;
    advance('sky', 1);
    unlock(ACHIEVEMENTS[0]);
    void game;
  }

  function onHurt(game) {
    state.counters.damaged = true;
    void game;
  }

  function onWin(game) {
    if (state.counters.won) return;
    state.counters.won = true;
    advance('win', 1);
    const run = game.run;
    const records = state.records;
    if (run.elapsed < 180) unlock(ACHIEVEMENTS[3]);
    if (!state.counters.damaged) unlock(ACHIEVEMENTS[4]);
    records.wins += 1;
    records.score = Math.max(records.score, run.finalScore);
    records.gems = Math.max(records.gems, run.gems);
    records.blocks = Math.max(records.blocks, run.blocksPlaced);
    records.flips = Math.max(records.flips, run.flips);
    records.time = records.time === 0 ? run.elapsed : Math.min(records.time, run.elapsed);
    toast('SHRINE WOKEN', `best score ${records.score}`, 'record');
  }

  function onLose(game) {
    state.records.losses += 1;
    const run = game.run;
    const records = state.records;
    records.gems = Math.max(records.gems, run.gems);
    records.blocks = Math.max(records.blocks, run.blocksPlaced);
    records.flips = Math.max(records.flips, run.flips);
  }

  // ---------------------------------------------------------------- per-frame step

  /** Advance timers; the renderer calls this once per painted frame with the live game. */
  function update(game) {
    const clock = game.run.clock;
    if (state.lastClock === null || clock < state.lastClock - 1) {
      state.lastClock = clock;
      return;
    }
    let dt = clock - state.lastClock;
    state.lastClock = clock;
    if (dt <= 0) return;
    if (dt > 0.12) dt = 0.12;

    for (const entry of state.toasts) {
      entry.age += dt;
      entry.life -= dt;
    }
    state.toasts = state.toasts.filter((entry) => entry.life > 0);

    for (const quest of state.active) quest.flash = Math.max(0, quest.flash - dt * 1.8);
    replaceTimer(dt);

    // The survival objective reads the run clock, which only moves while playing.
    const elapsed = game.run.elapsed;
    if (game.run.mode === 'play' && elapsed > state.lastElapsed) {
      const gain = elapsed - state.lastElapsed;
      state.runSeconds += gain;
      advance('time', gain);
    }
    state.lastElapsed = elapsed;
  }

  // ---------------------------------------------------------------- drawing

  function drawPanel(ctx, game) {
    const active = state.active;
    if (active.length === 0) return;
    const x = 24;
    const y = 84;
    const w = 232;
    const rows = state.panelOpen ? active.length : 1;
    const h = 30 + rows * 26 + (state.panelOpen ? 34 : 18);

    ctx.save();
    ctx.fillStyle = 'rgba(7, 14, 26, 0.46)';
    roundRect(ctx, x, y, w, h, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(190, 255, 235, 0.12)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(190, 240, 230, 0.62)';
    ctx.font = `600 10px ${FONT}`;
    ctx.letterSpacing = '2px';
    ctx.fillText('OBJECTIVES', x + 12, y + 19);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(190, 240, 230, 0.32)';
    ctx.font = `500 9px ${FONT}`;
    ctx.fillText(state.panelOpen ? 'Q  hide' : 'Q  show', x + w - 12, y + 19);
    ctx.letterSpacing = '0px';

    if (!state.panelOpen) {
      const done = active.filter((quest) => quest.done).length;
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(225, 250, 245, 0.8)';
      ctx.font = `600 12px ${FONT}`;
      ctx.fillText(`${done} of ${active.length} met this run`, x + 12, y + 40);
      ctx.restore();
      return;
    }

    for (let i = 0; i < active.length; i += 1) {
      const quest = active[i];
      const ry = y + 30 + i * 26;
      const ratio = clamp(quest.progress / quest.target, 0, 1);
      const done = quest.done;

      // The progress line under each objective, quietly warm once the quest is met.
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      roundRect(ctx, x + 12, ry + 16, w - 56, 3, 2);
      ctx.fill();
      ctx.fillStyle = done ? 'rgba(255, 214, 120, 0.85)' : `rgba(141, 255, 212, ${0.4 + quest.flash * 0.5})`;
      roundRect(ctx, x + 12, ry + 16, (w - 56) * ratio, 3, 2);
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.fillStyle = done ? 'rgba(255, 230, 165, 0.92)' : 'rgba(230, 250, 245, 0.82)';
      ctx.font = `500 11px ${FONT}`;
      const title = quest.title.length > 27 ? `${quest.title.slice(0, 26)}…` : quest.title;
      ctx.fillText(title, x + 12, ry + 11);

      ctx.textAlign = 'right';
      ctx.fillStyle = done ? 'rgba(255, 214, 120, 0.9)' : 'rgba(200, 240, 235, 0.6)';
      ctx.font = `600 10px ${FONT}`;
      ctx.fillText(done ? 'OK' : `${Math.floor(quest.progress)}/${quest.target}`, x + w - 12, ry + 11);
    }

    const r = state.records;
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(185, 225, 225, 0.42)';
    ctx.font = `500 9px ${FONT}`;
    const bestTime = r.time > 0 ? `  ·  ${Math.floor(r.time / 60)}:${String(Math.floor(r.time % 60)).padStart(2, '0')} best` : '';
    const recordLine = r.runs > 0 ? `BEST  ${r.score} pts  ·  ${r.gems} gems${bestTime}` : 'no runs yet';
    ctx.fillText(recordLine, x + 12, y + h - 20);

    // One pip per achievement, filled for the ones this run has claimed. It is the quietest
    // possible trophy shelf, but it makes a good run feel different from an empty one.
    for (let i = 0; i < ACHIEVEMENTS.length; i += 1) {
      const px = x + 13 + i * 13;
      const py = y + h - 8;
      const got = state.unlocked.has(ACHIEVEMENTS[i].key);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.PI / 4);
      if (got) {
        ctx.fillStyle = 'rgba(255, 214, 120, 0.9)';
        ctx.fillRect(-3, -3, 6, 6);
      } else {
        ctx.strokeStyle = 'rgba(200, 235, 240, 0.22)';
        ctx.lineWidth = 1;
        ctx.strokeRect(-3, -3, 6, 6);
      }
      ctx.restore();
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(185, 225, 225, 0.35)';
    ctx.font = `500 9px ${FONT}`;
    ctx.fillText(`${r.objectives} met  ·  ${r.wins}W/${r.losses}L`, x + w - 12, y + h - 5);
    ctx.restore();
    void game;
  }

  function drawToasts(ctx, game) {
    const width = 262;
    const x = VIEW.width - width - 26;
    let y = 126;
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    for (const entry of state.toasts) {
      const appear = clamp(entry.age / 0.28, 0, 1);
      const leave = clamp(entry.life / 0.5, 0, 1);
      const alpha = Math.min(appear, leave);
      const slide = (1 - appear) * 24;
      const height = entry.note === '' ? 34 : 46;
      const tone =
        entry.tone === 'achievement'
          ? { edge: 'rgba(255, 214, 120, 0.65)', text: '#ffe9b8', label: '#ffcf7a' }
          : entry.tone === 'complete'
            ? { edge: 'rgba(141, 255, 212, 0.6)', text: '#eafff8', label: '#8dffd4' }
            : entry.tone === 'record'
              ? { edge: 'rgba(255, 160, 210, 0.6)', text: '#ffe6f4', label: '#ff9ed0' }
              : { edge: 'rgba(190, 230, 240, 0.4)', text: '#e6f7ff', label: '#bcd8e8' };

      ctx.globalAlpha = alpha;
      ctx.translate(0, 0);
      ctx.fillStyle = 'rgba(8, 15, 28, 0.78)';
      roundRect(ctx, x + slide, y, width, height, 10);
      ctx.fill();
      ctx.strokeStyle = tone.edge;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = tone.label;
      ctx.font = `700 9px ${FONT}`;
      ctx.letterSpacing = '2px';
      ctx.fillText(entry.tone === 'achievement' ? 'ACHIEVEMENT' : entry.tone === 'record' ? 'RECORD' : 'QUEST', x + 12 + slide, y + 15);
      ctx.letterSpacing = '0px';
      ctx.fillStyle = tone.text;
      ctx.font = `700 13px ${FONT}`;
      ctx.fillText(entry.title, x + 12 + slide, y + 31);
      if (entry.note !== '') {
        ctx.fillStyle = 'rgba(220, 240, 245, 0.55)';
        ctx.font = `500 10px ${FONT}`;
        ctx.fillText(entry.note, x + 12 + slide, y + 44);
      }
      ctx.globalAlpha = 1;
      y += height + 8;
    }
    ctx.restore();
    void game;
  }

  return {
    update,
    reset,
    beginRun,
    drawPanel,
    drawToasts,
    onBlock,
    onPlace,
    onGem,
    onFlip,
    onSky,
    onHurt,
    onWin,
    onLose,
    togglePanel() {
      state.panelOpen = !state.panelOpen;
    },
    isPanelOpen() {
      return state.panelOpen;
    },
    records() {
      return { ...state.records };
    },
    /** A readout for the smoke test and the maker's console. */
    info() {
      return {
        active: state.active.map((quest) => `${quest.key} ${Math.floor(quest.progress)}/${quest.target}${quest.done ? ' ✓' : ''}`),
        unlocked: [...state.unlocked],
        toasts: state.toasts.length,
        records: { ...state.records },
      };
    },
  };
}
