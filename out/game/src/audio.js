// All of Flipfall Isle's sound is synthesized here with WebAudio: no files, no network. The context
// is created on the first click or key (browsers require a gesture), then mined blocks thock, gems
// chime an arpeggio, placements click, the flip whooshes and the warning tone rises for three seconds.
//
// The music is built the same way: a small chiptune loop of a bass pulse, a quiet arpeggio and a soft
// lead, in two moods — a warm C-major promenade while gravity pulls down, a lighter and sparser air
// while the world hangs upside-down. Each mood has its own bus, so a flip crossfades between them, and
// the whole thing sits on its own gain well under the effects. M mutes the music alone.

import { MUSIC } from './config.js';

const STEPS_PER_BAR = 16;
const BARS = 4;
const LOOP_STEPS = STEPS_PER_BAR * BARS;

/** MIDI note number to Hz. */
const toHz = (midi) => 440 * 2 ** ((midi - 69) / 12);

/** The two loops: one chord per bar (root, third), a bass pulse, an arpeggio and a sparse melody. */
const MOODS = {
  ground: {
    chords: [
      [48, 4], // C
      [45, 3], // Am
      [41, 4], // F
      [43, 4], // G
    ],
    bassSteps: [0, 8],
    bassLength: 1.25,
    bassVolume: 0.4,
    octaveVolume: 0.12,
    arpSteps: [0, 2, 4, 6, 8, 10, 12, 14],
    arpOctave: 12,
    arpLength: 0.55,
    arpVolume: 0.07,
    leadVolume: 0.14,
    lead: [
      [2, 76, 1.0],
      [6, 79, 0.7],
      [10, 81, 1.3],
      [18, 79, 0.7],
      [22, 76, 0.9],
      [26, 74, 1.2],
      [34, 72, 0.8],
      [38, 74, 0.7],
      [42, 76, 1.3],
      [50, 74, 0.8],
      [54, 71, 0.7],
      [58, 67, 1.8],
    ],
  },
  sky: {
    chords: [
      [52, 3], // Em
      [48, 4], // C
      [55, 4], // G
      [50, 4], // D
    ],
    bassSteps: [0],
    bassLength: 2.2,
    bassVolume: 0.24,
    octaveVolume: 0,
    arpSteps: [0, 4, 8, 12],
    arpOctave: 24,
    arpLength: 0.9,
    arpVolume: 0.05,
    leadVolume: 0.085,
    lead: [
      [4, 88, 1.6],
      [12, 83, 1.0],
      [18, 84, 1.4],
      [26, 79, 1.0],
      [36, 86, 1.4],
      [44, 83, 1.2],
      [52, 81, 1.2],
      [56, 86, 1.4],
    ],
  },
};

export function createAudio() {
  let ctx = null;
  let master = null;
  let noise = null;
  let enabled = true;

  // The music's own chain: two mood buses into one music gain, well under the effects.
  let musicGain = null;
  let groundBus = null;
  let skyBus = null;
  let musicTimer = null;
  let musicPlaying = false;
  let musicWanted = false;
  let musicMuted = false;
  let musicSoft = false;
  let musicMood = 'ground';
  let musicStep = 0;
  let musicNext = 0;

  function unlock() {
    if (ctx !== null) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.22;
    master.connect(ctx.destination);
    const frames = Math.floor(ctx.sampleRate * 0.5);
    noise = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = noise.getChannelData(0);
    let last = 0;
    for (let i = 0; i < frames; i += 1) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.5;
    }
    musicGain = ctx.createGain();
    musicGain.gain.value = 0.0001;
    musicGain.connect(master);
    groundBus = ctx.createGain();
    skyBus = ctx.createGain();
    groundBus.gain.value = 1;
    skyBus.gain.value = 0.0001;
    groundBus.connect(musicGain);
    skyBus.connect(musicGain);
    if (musicWanted) startMusic();
  }

  function tone(freq, when, length, type = 'sine', volume = 0.3, slideTo = null) {
    if (ctx === null || !enabled) return;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + length);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(gain).connect(master);
    osc.start(t);
    osc.stop(t + length + 0.02);
  }

  function burst(when, length, filterFrom, filterTo, volume, q = 1.2) {
    if (ctx === null || !enabled) return;
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(filterFrom, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(30, filterTo), t + length);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    src.connect(filter).connect(gain).connect(master);
    src.start(t);
    src.stop(t + length + 0.03);
  }

  // ------------------------------------------------------------------ music

  function rampTo(param, value, seconds) {
    const now = ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(value, now + seconds);
  }

  /** Where the music gain rests: ducked on the win and loss screens, full otherwise. */
  function restLevel() {
    return musicSoft ? MUSIC.softGain : MUSIC.gain;
  }

  function applyMood(seconds) {
    if (groundBus === null) return;
    rampTo(groundBus.gain, musicMood === 'ground' ? 1 : 0.0001, seconds);
    rampTo(skyBus.gain, musicMood === 'sky' ? 1 : 0.0001, seconds);
  }

  function musicNote(freq, when, length, type, volume, bus) {
    if (ctx === null || !enabled) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, when);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(volume, when + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + length);
    osc.connect(gain).connect(bus);
    osc.start(when);
    osc.stop(when + length + 0.05);
  }

  /** Both loops share one 16-step clock, so a crossfade swaps phrases without a seam. */
  function playStep(step, when) {
    const bar = Math.floor(step / STEPS_PER_BAR) % BARS;
    const inBar = step % STEPS_PER_BAR;
    for (const name of ['ground', 'sky']) {
      const mood = MOODS[name];
      const bus = name === 'ground' ? groundBus : skyBus;
      const [root, third] = mood.chords[bar];
      if (mood.bassSteps.includes(inBar)) {
        musicNote(toHz(root), when, mood.bassLength, 'triangle', mood.bassVolume, bus);
        if (mood.octaveVolume > 0) {
          musicNote(toHz(root + 12), when, mood.bassLength * 0.6, 'sine', mood.octaveVolume, bus);
        }
      }
      const arp = mood.arpSteps.indexOf(inBar);
      if (arp >= 0) {
        const tones = [0, third, 7, 12];
        musicNote(toHz(root + mood.arpOctave + tones[arp % 4]), when, mood.arpLength, 'sine', mood.arpVolume, bus);
      }
      for (const [at, note, length] of mood.lead) {
        if (at === step) musicNote(toHz(note), when, length, 'sine', mood.leadVolume, bus);
      }
    }
  }

  /** Keep a fifth of a second of music scheduled; the timer wakes about a dozen times a second. */
  function pump() {
    if (ctx === null || !musicPlaying) return;
    if (musicNext < ctx.currentTime - 0.5) musicNext = ctx.currentTime + 0.05;
    const horizon = ctx.currentTime + MUSIC.lookahead;
    let guard = 0;
    while (musicNext < horizon && guard < 8) {
      playStep(musicStep, musicNext);
      musicNext += MUSIC.step;
      musicStep = (musicStep + 1) % LOOP_STEPS;
      guard += 1;
    }
  }

  function haltScheduler() {
    musicPlaying = false;
    if (musicTimer !== null) clearInterval(musicTimer);
    musicTimer = null;
  }

  function startMusic() {
    musicWanted = true;
    if (ctx === null || musicMuted) return;
    if (musicPlaying) {
      rampTo(musicGain.gain, restLevel(), 1);
      return;
    }
    musicPlaying = true;
    musicStep = 0;
    musicNext = ctx.currentTime + 0.08;
    applyMood(0.01);
    rampTo(musicGain.gain, restLevel(), 1.4);
    pump();
    musicTimer = setInterval(pump, 80);
  }

  function stopMusic() {
    musicWanted = false;
    if (ctx === null || !musicPlaying) return;
    haltScheduler();
    rampTo(musicGain.gain, 0.0001, 0.6);
  }

  function setMusicMood(sky) {
    const mood = sky ? 'sky' : 'ground';
    if (mood === musicMood) return;
    musicMood = mood;
    if (ctx === null) return;
    applyMood(1.2);
  }

  function softenMusic(on) {
    musicSoft = !!on;
    if (ctx === null || !musicPlaying) return;
    rampTo(musicGain.gain, restLevel(), 0.8);
  }

  function toggleMusic() {
    musicMuted = !musicMuted;
    if (ctx === null || !musicWanted) return !musicMuted;
    if (musicMuted) {
      haltScheduler();
      rampTo(musicGain.gain, 0.0001, 0.3);
    } else {
      startMusic();
    }
    return !musicMuted;
  }

  return {
    unlock,
    setEnabled(value) {
      enabled = value;
    },
    isEnabled() {
      return enabled;
    },
    /** Start (or resume) the loop after the audio gesture; safe to call on every run. */
    startMusic,
    /** Fade the loop out and stop scheduling it. */
    stopMusic,
    /** Swap loops: the sky mood is the higher, sparser one; a flip crossfades over about a second. */
    setMusicMood,
    /** Duck the loop under the win and loss jingles, or bring it back. */
    softenMusic,
    /** M: mute or unmute the music alone, leaving the sound effects as they are. */
    toggleMusic,
    isMusicMuted() {
      return musicMuted;
    },
    /** A soft, pitched thock: the harder the block, the lower and shorter the knock. */
    mine(hardness) {
      const pitch = 220 - Math.min(140, hardness * 90);
      tone(pitch, 0, 0.07, 'triangle', 0.16, pitch * 0.6);
      burst(0, 0.05, 900, 300, 0.07);
    },
    /** The block gives way: a crunch and a little falling debris. */
    breakBlock() {
      burst(0, 0.16, 1500, 220, 0.14, 0.8);
      tone(120, 0, 0.12, 'sine', 0.12, 70);
    },
    place() {
      tone(180, 0, 0.06, 'square', 0.055, 110);
      burst(0, 0.04, 700, 400, 0.04);
    },
    jump() {
      tone(260, 0, 0.12, 'sine', 0.07, 420);
    },
    /** Gems get a bright three-note arpeggio, one step higher for each gem already held. */
    gem(index = 0) {
      const base = 660 * 2 ** (Math.min(index, 7) / 12);
      [1, 1.5, 2].forEach((ratio, i) => tone(base * ratio, i * 0.075, 0.42, 'sine', 0.2));
      tone(base * 3, 0.16, 0.5, 'triangle', 0.05);
    },
    warn(duration) {
      if (ctx === null || !enabled) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(170, t);
      osc.frequency.exponentialRampToValueAtTime(880, t + duration);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.09, t + 0.25);
      gain.gain.setValueAtTime(0.09, t + duration - 0.2);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      osc.connect(gain).connect(master);
      osc.start(t);
      osc.stop(t + duration + 0.02);
      tone(340, 0, 0.12, 'triangle', 0.06);
    },
    /** A wide filtered whoosh, sweeping the way the world is about to fall. */
    flip(newGravity) {
      const up = newGravity < 0;
      burst(0, 0.75, up ? 140 : 1800, up ? 2400 : 120, 0.3, 0.7);
      tone(up ? 90 : 300, 0, 0.5, 'sine', 0.14, up ? 300 : 70);
    },
    hurt() {
      tone(300, 0, 0.3, 'sawtooth', 0.12, 70);
      burst(0, 0.2, 600, 100, 0.12);
    },
    win() {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(f, i * 0.12, 0.9, 'sine', 0.18));
    },
    lose() {
      [392, 329.63, 261.63, 196].forEach((f, i) => tone(f, i * 0.16, 0.7, 'triangle', 0.13));
    },
    click() {
      tone(520, 0, 0.07, 'sine', 0.08);
    },
  };
}
