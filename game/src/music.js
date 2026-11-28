// Flipfall Isle's score, as a tiny software tracker: four voices (a round bass, a singing lead, a
// glassy arpeggio and a brushed noise hat) driven by 16-step patterns over a four-bar loop. Every
// note is synthesized on the fly in WebAudio; the game loads no audio files and makes no network
// request. Three songs share one clock — "groundlight", a warm C-major promenade for gravity
// pulling down; "skylight", a high, airy Em-C-G-D figure for the turned-over world; and
// "nightfall", a slow A-minor lantern song that takes over once the day cycle has gone dark. A
// flip crossfades between the first two without the phrase ever losing the beat, and the night
// arrangement is chosen on top of whichever gravity is running, so a night flip passes through the
// same clock in a different colour. A small mixer below the song table balances all three against
// each other, voice by voice.
//
// The scheduler wakes about a dozen times a second, looks a third of a second into the future and
// stamps every step it can reach onto the AudioContext's clock. That is the standard WebAudio
// lookahead pattern: setInterval alone is far too jittery to place notes, but a JavaScript timer is
// perfectly good at nudging a sample-accurate clock.
//
// The engine owns one gain bus under the game's effects master: 0.065 while both islands breathe,
// 0.026 while the win or loss jingle has the stage. The bus is opened on a slow ramp at the start of
// a run, closed at the end, and the physical M key toggles it without touching the sound effects.
// There is no reverb asset; each song gets a short feedback delay on its lead instead, which is what
// gives the sky song its sense of height.

import { MUSIC } from './config.js';

const STEPS_PER_BAR = 16;
const BARS = 4;
const LOOP_STEPS = STEPS_PER_BAR * BARS;

/** One eighth-note at roughly 107 bpm. Both songs walk on this same pulse. */
const STEP_SECONDS = 0.28;

/** How far ahead the scheduler writes, and how often it wakes to write it. */
const LOOKAHEAD = 0.34;
const SCHEDULER_MS = 80;

/** The flip's crossfade, in seconds. */
const CROSSFADE = 1.2;

/** The music bus's two resting levels, well under the sound effects. */
const LEVEL = { full: MUSIC.gain, soft: MUSIC.softGain };

/** MIDI note number to frequency in Hz. */
const toHz = (midi) => 440 * 2 ** ((midi - 69) / 12);

/** A deterministic stand-in for chance, so the same step always gets the same tiny push. */
function jitter(index, salt) {
  let h = Math.imul(index ^ salt, 2246822519);
  h = Math.imul(h ^ (h >>> 15), 3266489917);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/**
 * The two songs. Chords are [root, third, fifth] MIDI triads, one per bar. Bass and lead are tracker
 * rows: [step in the 64-step loop, note, length in steps, velocity]. The arpeggio and hat are step
 * lists with a shape that walks the chord in different orders, which keeps the four bars from
 * sounding mechanical.
 */
const SONGS = {
  ground: {
    label: 'groundlight',
    // C — Am — F — G, the old campfire turn, sitting warmly in the middle of the keyboard.
    chords: [
      { root: 48, triad: [0, 4, 7] },
      { root: 45, triad: [0, 3, 7] },
      { root: 41, triad: [0, 4, 7] },
      { root: 43, triad: [0, 4, 7] },
    ],
    bass: [
      [0, 36, 5, 0.95],
      [6, 36, 1.2, 0.5],
      [8, 43, 1.4, 0.7],
      [14, 48, 1.0, 0.45],
      [16, 33, 5, 0.95],
      [22, 33, 1.2, 0.5],
      [24, 40, 1.4, 0.7],
      [30, 45, 1.0, 0.45],
      [32, 29, 5, 0.95],
      [38, 29, 1.2, 0.5],
      [40, 36, 1.4, 0.7],
      [46, 41, 1.0, 0.45],
      [48, 31, 5, 0.95],
      [54, 31, 1.2, 0.5],
      [56, 38, 1.4, 0.7],
      [62, 43, 1.0, 0.45],
    ],
    lead: [
      [4, 76, 2, 0.72],
      [10, 79, 2, 0.6],
      [14, 81, 3, 0.55],
      [20, 79, 2, 0.62],
      [26, 76, 2, 0.5],
      [30, 74, 3, 0.52],
      [36, 72, 2, 0.68],
      [42, 74, 2, 0.55],
      [46, 76, 3, 0.6],
      [52, 74, 2, 0.5],
      [58, 71, 2, 0.48],
      [62, 67, 4, 0.6],
    ],
    arp: {
      steps: [0, 2, 4, 6, 8, 10, 12, 14],
      octave: 12,
      length: 1.5,
      volume: 0.05,
      shapes: [
        [0, 1, 2, 3, 2, 1, 2, 1],
        [0, 2, 1, 3, 2, 3, 1, 2],
        [0, 1, 3, 2, 1, 2, 3, 2],
        [0, 2, 3, 1, 2, 1, 3, 2],
      ],
    },
    hat: {
      steps: [2, 6, 10, 14, 18, 22, 26, 30, 34, 38, 42, 46, 50, 54, 58, 62],
      volume: 0.045,
      length: 0.05,
      accent: 0.7,
    },
    delay: { time: 0.42, feedback: 0.22, wet: 0.14 },
    level: { bass: 0.5, lead: 0.34, arp: 0.5, hat: 1 },
  },
  sky: {
    label: 'skylight',
    // Em — C — G — D, the same bones lifted and left full of air.
    chords: [
      { root: 52, triad: [0, 3, 7] },
      { root: 48, triad: [0, 4, 7] },
      { root: 55, triad: [0, 4, 7] },
      { root: 50, triad: [0, 4, 7] },
    ],
    bass: [
      [0, 40, 7, 0.8],
      [16, 36, 7, 0.7],
      [32, 43, 7, 0.72],
      [48, 38, 7, 0.7],
    ],
    lead: [
      [4, 83, 3, 0.62],
      [12, 79, 3, 0.5],
      [20, 88, 4, 0.58],
      [28, 86, 3, 0.46],
      [36, 83, 3, 0.55],
      [44, 79, 3, 0.44],
      [52, 78, 4, 0.55],
      [60, 76, 4, 0.42],
    ],
    arp: {
      steps: [0, 4, 8, 12, 20, 24, 32, 36, 40, 44, 52, 56],
      octave: 24,
      length: 2.6,
      volume: 0.04,
      shapes: [
        [0, 2, 1, 2],
        [2, 1, 0, 2],
        [0, 1, 2, 1],
        [1, 0, 1, 2],
      ],
    },
    hat: {
      steps: [12, 28, 44, 60],
      volume: 0.028,
      length: 0.07,
      accent: 1.2,
    },
    delay: { time: 0.56, feedback: 0.3, wet: 0.26 },
    level: { bass: 0.42, lead: 0.42, arp: 0.65, hat: 0.8 },
  },

  nightfall: {
    label: 'nightfall',
    // Am — F — C — G, the same four bars as a lantern on a windowsill: low, slow, unhurried.
    chords: [
      { root: 45, triad: [0, 3, 7] },
      { root: 41, triad: [0, 4, 7] },
      { root: 48, triad: [0, 4, 7] },
      { root: 43, triad: [0, 4, 7] },
    ],
    bass: [
      [0, 33, 11, 0.85],
      [13, 33, 2, 0.38],
      [16, 29, 11, 0.78],
      [29, 29, 2, 0.34],
      [32, 36, 11, 0.8],
      [45, 36, 2, 0.36],
      [48, 31, 11, 0.76],
      [61, 31, 2, 0.3],
      [62, 43, 1.5, 0.24],
    ],
    lead: [
      [4, 72, 5, 0.5],
      [12, 76, 4, 0.4],
      [20, 74, 5, 0.46],
      [28, 72, 3, 0.34],
      [36, 69, 6, 0.44],
      [44, 77, 3, 0.3],
      [48, 79, 5, 0.48],
      [56, 74, 7, 0.36],
    ],
    arp: {
      steps: [0, 6, 10, 16, 22, 26, 32, 38, 42, 48, 54, 58],
      octave: 12,
      length: 3.8,
      volume: 0.042,
      shapes: [
        [0, 2, 1, 3],
        [1, 3, 2, 0],
        [0, 1, 3, 2],
        [2, 0, 1, 3],
      ],
    },
    hat: {
      steps: [8, 24, 40, 56],
      volume: 0.02,
      length: 0.09,
      accent: 0.85,
    },
    delay: { time: 0.68, feedback: 0.36, wet: 0.3 },
    level: { bass: 0.55, lead: 0.3, arp: 0.55, hat: 0.6 },
  },
};

/**
 * The mixer. Every arrangement is authored at its own natural velocity, and this table is the one
 * place that decides how loud each of them sits next to the others: a master trim per song, then a
 * trim per voice so the night's bass can carry while its hat almost disappears. The scheduler reads
 * it on every row; `applyMood` reads the master trim when it crossfades, which keeps a fade from
 * landing three decibels off because the incoming song was written hotter.
 */
const MIXER = {
  ground: { master: 1.0, bass: 1.0, lead: 1.0, arp: 1.0, hat: 1.0 },
  sky: { master: 0.9, bass: 0.95, lead: 1.06, arp: 0.88, hat: 0.72 },
  nightfall: { master: 1.06, bass: 1.14, lead: 0.92, arp: 1.1, hat: 0.42 },
};

/**
 * Turn the readable patterns into 64 per-step event buckets, once, at module load. Every bucket is
 * touched by the scheduler a dozen times a second, so it must already know all four voices: this is
 * the tracker's "compiled row" and it is the only structure the hot path reads.
 */
function compileSongs() {
  const compiled = {};
  for (const [name, song] of Object.entries(SONGS)) {
    const rows = [];
    for (let step = 0; step < LOOP_STEPS; step += 1) rows.push([]);

    for (const [step, note, length, velocity] of song.bass) {
      rows[step].push({ voice: 'bass', note, length: length * STEP_SECONDS, velocity });
    }
    for (const [step, note, length, velocity] of song.lead) {
      rows[step].push({ voice: 'lead', note, length: length * STEP_SECONDS, velocity });
    }

    const arp = song.arp;
    for (let bar = 0; bar < BARS; bar += 1) {
      const chord = song.chords[bar];
      const shape = arp.shapes[bar];
      const tones = [0, 1, 2, 3].map((degree) => {
        if (degree === 3) return chord.root + 12;
        const interval = chord.triad[degree % 3];
        return chord.root + interval;
      });
      arp.steps.forEach((localStep, index) => {
        if (localStep < 0 || localStep >= STEPS_PER_BAR) return;
        const pick = shape[index % shape.length] % 4;
        const note = tones[pick] + arp.octave;
        rows[bar * STEPS_PER_BAR + localStep].push({
          voice: 'arp',
          note,
          length: arp.length * STEP_SECONDS,
          velocity: 0.6 + (index % 3) * 0.12,
        });
      });
    }

    const hats = new Set(song.hat.steps);
    for (const step of hats) {
      if (step < 0 || step >= LOOP_STEPS) continue;
      const accent = step % 8 === 2 ? 1 : song.hat.accent;
      rows[step].push({
        voice: 'hat',
        note: 0,
        length: song.hat.length,
        velocity: accent,
      });
    }

    compiled[name] = { rows, song };
  }
  return compiled;
}

const COMPILED = compileSongs();

/**
 * Create the music engine. It borrows the game's single AudioContext and effects master from
 * `audio`, so the score lives under the same headroom as every thock and chime.
 */
export function createMusic(audio) {
  let ctx = null;
  let songBuses = null;
  let musicGain = null;
  let noiseBuffer = null;
  let attached = false;

  let wanted = false;
  let muted = false;
  let soft = false;
  let playing = false;
  let mood = 'ground';
  let skyWanted = false;
  let nightWanted = false;
  let stepIndex = 0;
  let nextStepTime = 0;
  let timer = null;

  // ---------------------------------------------------------------- graph

  /** Build the noisy hat sample once: a short buffer of brusque white noise. */
  function makeNoise() {
    const frames = Math.max(1, Math.floor(ctx.sampleRate * 0.25));
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i += 1) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  /** A lead delay per song: dry signal into the bus, a quieter echo trailing behind it. */
  function makeDelay(song, bus) {
    const delay = ctx.createDelay(1.5);
    delay.delayTime.value = song.delay.time;
    const feedback = ctx.createGain();
    feedback.gain.value = song.delay.feedback;
    const wet = ctx.createGain();
    wet.gain.value = song.delay.wet;
    delay.connect(feedback).connect(delay);
    delay.connect(wet).connect(bus);
    return delay;
  }

  /**
   * Latch the graph onto the audio context. Everything is created exactly once; a second run reuses
   * the same nodes, so no oscillators or buffers accumulate across restarts.
   */
  function attach() {
    if (attached) return true;
    ctx = audio.context();
    const master = audio.master();
    if (ctx === null || master === null) return false;
    musicGain = ctx.createGain();
    musicGain.gain.value = 0.0001;
    musicGain.connect(master);

    songBuses = {};
    for (const name of Object.keys(COMPILED)) {
      const song = SONGS[name];
      const bus = ctx.createGain();
      bus.gain.value = name === mood ? MIXER[name].master : 0.0001;
      bus.connect(musicGain);
      songBuses[name] = {
        bus,
        leadDelay: makeDelay(song, bus),
      };
    }
    noiseBuffer = makeNoise();
    attached = true;
    return true;
  }

  // ---------------------------------------------------------------- voices

  function envelope(when, seconds, peak, attack) {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(peak, when + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + seconds);
    return gain;
  }

  /** Round triangle bass with a sine sub an octave below: felt more than heard. */
  function bass(when, midi, seconds, velocity, level, bus) {
    const frequency = toHz(midi);
    const gain = envelope(when, seconds, 0.16 * velocity * level, 0.02);
    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(frequency, when);
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(frequency / 2, when);
    sub.detune.value = -4;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.45;
    body.connect(gain);
    sub.connect(subGain).connect(gain);
    gain.connect(bus);
    body.start(when);
    sub.start(when);
    body.stop(when + seconds + 0.03);
    sub.stop(when + seconds + 0.03);
  }

  /** A soft two-oscillator lead, one voice a hair sharp, for a little width and shimmer. */
  function lead(when, midi, seconds, velocity, level, destination) {
    const frequency = toHz(midi);
    const gain = envelope(when, seconds, 0.09 * velocity * level, 0.07);
    const a = ctx.createOscillator();
    a.type = 'sine';
    a.frequency.setValueAtTime(frequency, when);
    const b = ctx.createOscillator();
    b.type = 'triangle';
    b.frequency.setValueAtTime(frequency, when);
    b.detune.value = 7;
    const blend = ctx.createGain();
    blend.gain.value = 0.3;
    a.connect(gain);
    b.connect(blend).connect(gain);
    gain.connect(destination);
    a.start(when);
    b.start(when);
    a.stop(when + seconds + 0.05);
    b.stop(when + seconds + 0.05);
  }

  /** A glassy plucked arpeggio: quick attack, long ringing decay. */
  function arp(when, midi, seconds, velocity, level, bus) {
    const frequency = toHz(midi);
    const gain = envelope(when, seconds, 0.035 * velocity * level, 0.012);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequency, when);
    const sparkle = ctx.createOscillator();
    sparkle.type = 'triangle';
    sparkle.frequency.setValueAtTime(frequency * 2, when);
    const sparkleGain = ctx.createGain();
    sparkleGain.gain.value = 0.18;
    osc.connect(gain);
    sparkle.connect(sparkleGain).connect(gain);
    gain.connect(bus);
    osc.start(when);
    sparkle.start(when);
    osc.stop(when + seconds + 0.04);
    sparkle.stop(when + seconds + 0.04);
  }

  /** The brushed hat: filtered noise with a very short, soft tail. */
  function hat(when, seconds, velocity, level, bus) {
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 6800;
    filter.Q.value = 0.6;
    const gain = envelope(when, seconds + 0.03, 0.022 * velocity * level, 0.004);
    source.connect(filter).connect(gain).connect(bus);
    source.start(when, Math.random() * 0.1, seconds + 0.05);
  }

  // ---------------------------------------------------------------- scheduling

  /** Stamp one 64-step row onto the audio clock, in both songs, in their own buses. */
  function playRow(step, when) {
    for (const name of Object.keys(COMPILED)) {
      const { rows, song } = COMPILED[name];
      const events = rows[step];
      if (events.length === 0) continue;
      const bus = songBuses[name];
      const mix = MIXER[name];
      // A different jitter salt per song, so the three do not breathe in step.
      const salt = name === 'ground' ? 11 : name === 'sky' ? 29 : 53;
      for (const event of events) {
        // A whisper of velocity drift keeps repeated patterns from sounding stamped.
        const human = 0.92 + jitter(step, salt) * 0.16;
        const velocity = event.velocity * human;
        if (event.voice === 'bass') {
          bass(when, event.note, event.length, velocity, song.level.bass * mix.bass, bus.bus);
        } else if (event.voice === 'lead') {
          lead(when, event.note, event.length, velocity, song.level.lead * mix.lead, bus.bus);
          lead(when + 0.012, event.note, event.length * 0.7, velocity * 0.4, song.level.lead * mix.lead, bus.leadDelay);
        } else if (event.voice === 'arp') {
          arp(when, event.note, event.length, velocity, song.level.arp * mix.arp, bus.bus);
        } else {
          hat(when, event.length, velocity, song.level.hat * mix.hat, bus.bus);
        }
      }
    }
  }

  /** Write every row that falls inside the lookahead window. */
  function pump() {
    if (!playing || ctx === null) return;
    if (nextStepTime < ctx.currentTime - 0.5) nextStepTime = ctx.currentTime + 0.05;
    const horizon = ctx.currentTime + LOOKAHEAD;
    let guard = 0;
    while (nextStepTime < horizon && guard < 12) {
      playRow(stepIndex, nextStepTime);
      nextStepTime += STEP_SECONDS;
      stepIndex = (stepIndex + 1) % LOOP_STEPS;
      guard += 1;
    }
  }

  function haltScheduler() {
    playing = false;
    if (timer !== null) clearInterval(timer);
    timer = null;
  }

  function ramp(param, value, seconds) {
    const now = ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(value, now + seconds);
  }

  function restLevel() {
    return soft ? LEVEL.soft : LEVEL.full;
  }

  function applyMood(seconds) {
    if (!attached) return;
    for (const name of Object.keys(songBuses)) {
      ramp(songBuses[name].bus.gain, name === mood ? MIXER[name].master : 0.0001, seconds);
    }
  }

  /**
   * The one place that decides which of the three phrases should be playing. Night wins over the
   * flipped sky, because the hour is a stronger colour than the gravity: once the isle is dark, the
   * lantern song is the score whether the player is standing on the turf or hanging underneath the
   * sky isle. The flip still crossfades the other two the rest of the day.
   */
  function pickMood() {
    if (nightWanted) return 'nightfall';
    return skyWanted ? 'sky' : 'ground';
  }

  function refreshMood(seconds) {
    const next = pickMood();
    if (next === mood) return;
    mood = next;
    if (attached) applyMood(seconds);
  }

  function begin() {
    if (!attach()) return;
    if (muted) return;
    if (playing) {
      ramp(musicGain.gain, restLevel(), 0.9);
      return;
    }
    playing = true;
    stepIndex = 0;
    nextStepTime = ctx.currentTime + 0.1;
    applyMood(0.02);
    ramp(musicGain.gain, restLevel(), 1.5);
    pump();
    timer = setInterval(pump, SCHEDULER_MS);
  }

  return {
    /** Resume after the first gesture if the music was asked for before the context existed. */
    onUnlock() {
      if (wanted) begin();
    },

    /** Start the loop on the ground phrase; safe to call on every run and every restart. */
    start() {
      wanted = true;
      // The context may still be waiting for a gesture: onUnlock finishes the job in that case.
      if (!attach()) return this;
      refreshMood(playing ? CROSSFADE : 0.02);
      begin();
      return this;
    },

    /** Fade out and stop scheduling. The next start() begins the phrase from its first row. */
    stop() {
      wanted = false;
      if (!attached) return;
      haltScheduler();
      ramp(musicGain.gain, 0.0001, 0.55);
    },

    /** Crossfade to the sky phrase (true) or back to the ground phrase (false). */
    setMood(sky) {
      skyWanted = !!sky;
      refreshMood(CROSSFADE);
    },

    /**
     * The day cycle's night switch. "nightfall" replaces whichever phrase the gravity asked for
     * while the isle is dark, and the earlier phrase returns when dawn comes back.
     */
    setNight(on) {
      nightWanted = !!on;
      refreshMood(CROSSFADE);
    },

    isNight() {
      return nightWanted;
    },

    /** Duck under the win and loss jingles, or lift back to the normal level. */
    setSoft(on) {
      const next = !!on;
      if (next === soft) return;
      soft = next;
      if (!attached || !playing) return;
      ramp(musicGain.gain, restLevel(), 0.8);
    },

    /** M: mute or unmute the music alone. Returns true when the music is now audible. */
    toggle() {
      muted = !muted;
      if (!attached) return !muted;
      if (muted) {
        haltScheduler();
        ramp(musicGain.gain, 0.0001, 0.25);
      } else if (wanted) {
        begin();
      }
      return !muted;
    },

    isMuted() {
      return muted;
    },

    isPlaying() {
      return playing;
    },

    currentMood() {
      return mood;
    },

    /** The mixer's balance, for the maker's console and the smoke test. */
    mixInfo() {
      const mix = MIXER[mood];
      return { song: mood, master: mix.master, bass: mix.bass, lead: mix.lead, arp: mix.arp, hat: mix.hat };
    },

    /** The level the bus is heading for; the maker's console and the smoke test read it. */
    level() {
      return restLevel();
    },
  };
}
