// All of Flipfall Isle's sound effects are synthesized here with WebAudio: no files, no network. The
// context is created on the first click or key (browsers require a gesture), then mined blocks thock,
// gems chime an arpeggio, placements click, the flip whooshes and the warning tone rises for three
// seconds. This module owns the context and the effects master; the score lives in music.js and
// borrows both through context() and master(), so there is only ever one audio clock.

export function createAudio() {
  let ctx = null;
  let master = null;
  let noise = null;
  let enabled = true;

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

  return {
    unlock,
    setEnabled(value) {
      enabled = value;
    },
    isEnabled() {
      return enabled;
    },
    /** The shared AudioContext (null before the first gesture), borrowed by music.js. */
    context() {
      return ctx;
    },
    /** The effects master: music connects its own bus under this, so both sit in one mix. */
    master() {
      return master;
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
