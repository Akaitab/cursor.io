// Zero-dependency Web Audio synthesizer for Bluff sound effects.
// Works completely offline with no external MP3/WAV files.

function createSoundEngine() {
  let ctx = null;
  let muted = false;

  function ensureContext() {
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

  function playNoiseBurst(duration, freq, gainPeak, delay = 0) {
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime + delay;
    const sampleCount = Math.max(1, Math.floor(audio.sampleRate * duration));
    const buffer = audio.createBuffer(1, sampleCount, audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleCount * 0.35));
    }

    const src = audio.createBufferSource();
    src.buffer = buffer;

    const filter = audio.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.setValueAtTime(1.4, now);

    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(audio.destination);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  function playTone(freq, startDelay, duration, type = "triangle", volume = 0.14, endFreq = null) {
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime + startDelay;

    const osc = audio.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    }

    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  return {
    unlock() {
      ensureContext();
    },

    isMuted() {
      return muted;
    },

    toggleMute() {
      muted = !muted;
      return muted;
    },

    // Crisp card toss onto felt
    playCard() {
      playNoiseBurst(0.085, 1900, 0.24, 0);
      playTone(170, 0.01, 0.06, "sine", 0.08, 90);
    },

    // Soft slide/stack when cards are set aside into the 3D deck
    playSetAside() {
      playNoiseBurst(0.08, 1500, 0.18, 0);
      playNoiseBurst(0.08, 1750, 0.16, 0.09);
      playNoiseBurst(0.11, 1300, 0.2, 0.18);
    },

    // Bright happy fanfare for winning a bluff call
    playHappy() {
      playTone(523.25, 0.0, 0.14, "triangle", 0.15); // C5
      playTone(659.25, 0.11, 0.14, "triangle", 0.16); // E5
      playTone(783.99, 0.22, 0.16, "triangle", 0.17); // G5
      playTone(1046.5, 0.34, 0.34, "triangle", 0.18); // C6
    },

    // Gentle sad descending motif for losing a bluff call
    playSad() {
      playTone(349.23, 0.0, 0.18, "sawtooth", 0.09, 329.63); // F4 -> E4
      playTone(311.13, 0.2, 0.18, "sawtooth", 0.09, 293.66); // Eb4 -> D4
      playTone(261.63, 0.4, 0.42, "sawtooth", 0.09, 220.0); // C4 -> A3
    },

    // Subtle reveal ping for bystanders
    playRevealNeutral() {
      playTone(440, 0, 0.12, "triangle", 0.1);
      playTone(554.37, 0.1, 0.16, "triangle", 0.1);
    },
  };
}

export const bluffSound = createSoundEngine();
