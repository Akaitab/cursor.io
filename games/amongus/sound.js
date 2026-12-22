// Zero-dependency Web Audio synthesizer for local-only Among Us sound effects.
// Plays strictly on the viewer's device; works completely offline with no audio files.

function createAmongUsSound() {
  let ctx = null;
  let muted = false;
  let stepToggle = false;

  function ensureCtx() {
    if (muted) return null;
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) {
      try {
        ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function noiseBurst(duration, freq, q, gainPeak, type = "bandpass", delay = 0) {
    const audio = ensureCtx();
    if (!audio) return;
    const now = audio.currentTime + delay;
    const count = Math.max(1, Math.floor(audio.sampleRate * duration));
    const buf = audio.createBuffer(1, count, audio.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < count; i++) data[i] = Math.random() * 2 - 1;

    const src = audio.createBufferSource();
    src.buffer = buf;

    const filter = audio.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.value = q;

    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(audio.destination);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  function tone(fStart, fEnd, duration, gainPeak, wave = "sine", delay = 0) {
    const audio = ensureCtx();
    if (!audio) return;
    const now = audio.currentTime + delay;
    const osc = audio.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(fStart, now);
    if (fEnd !== fStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), now + duration);
    }
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  return {
    setMuted(v) { muted = Boolean(v); },
    isMuted() { return muted; },

    footstep() {
      stepToggle = !stepToggle;
      const f = stepToggle ? 210 : 175;
      noiseBurst(0.055, f + (Math.random() * 24 - 12), 1.6, 0.055, "lowpass");
    },

    use() {
      tone(520, 740, 0.09, 0.11, "triangle", 0);
      tone(740, 880, 0.08, 0.07, "sine", 0.045);
    },

    taskDone() {
      tone(587.33, 587.33, 0.11, 0.12, "triangle", 0);
      tone(880, 880, 0.18, 0.12, "triangle", 0.09);
    },

    ventIn() {
      // Metallic grate clank + downward hollow whoosh
      noiseBurst(0.14, 920, 2.2, 0.14, "bandpass", 0);
      tone(340, 95, 0.22, 0.16, "sawtooth", 0.02);
      noiseBurst(0.24, 380, 1.1, 0.11, "lowpass", 0.05);
    },

    ventOut() {
      // Upward whoosh + crisp grate pop
      noiseBurst(0.18, 420, 1.2, 0.11, "lowpass", 0);
      tone(120, 420, 0.19, 0.15, "sawtooth", 0.02);
      noiseBurst(0.12, 1100, 2.5, 0.14, "bandpass", 0.11);
    },

    kill() {
      // Heavy low punch thud + sharp quick metallic slash
      tone(135, 38, 0.28, 0.28, "triangle", 0);
      noiseBurst(0.16, 1800, 1.3, 0.20, "highpass", 0.01);
      tone(980, 190, 0.14, 0.12, "sawtooth", 0.015);
    },

    puff() {
      // Soft airy poof for Phantom Vanish/Appear & Shapeshifter Shift/Revert
      noiseBurst(0.32, 680, 0.9, 0.18, "bandpass", 0);
      tone(290, 560, 0.18, 0.09, "sine", 0);
      tone(420, 210, 0.22, 0.08, "triangle", 0.09);
    },

    meeting() {
      // Urgent Emergency Meeting horn blast (two-tone alarm)
      tone(520, 500, 0.28, 0.22, "sawtooth", 0);
      tone(390, 380, 0.28, 0.18, "square", 0);
      tone(520, 500, 0.34, 0.22, "sawtooth", 0.32);
      tone(390, 380, 0.34, 0.18, "square", 0.32);
    },

    report() {
      tone(660, 440, 0.22, 0.19, "sawtooth", 0);
      tone(440, 660, 0.26, 0.19, "sawtooth", 0.18);
    },
  };
}

export const auSound = createAmongUsSound();
