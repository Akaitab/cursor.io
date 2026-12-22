// Zero-dependency Web Audio synthesizer for Imposter sound effects.
// Works completely offline with no external audio files.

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
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  }

  function tone(freq, delay, duration, type = "triangle", volume = 0.14, endFreq = null) {
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime + delay;
    const osc = audio.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);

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
    playVote() {
      tone(520, 0, 0.07, "sine", 0.12, 660);
    },
    playStartVoting() {
      tone(330, 0, 0.14, "triangle", 0.15);
      tone(440, 0.12, 0.16, "triangle", 0.16);
      tone(554.37, 0.26, 0.24, "triangle", 0.16);
    },
    playRpsStart() {
      tone(293.66, 0, 0.12, "square", 0.07);
      tone(392.0, 0.12, 0.12, "square", 0.07);
      tone(523.25, 0.24, 0.2, "square", 0.08);
    },
    playRpsDraw() {
      tone(392.0, 0, 0.1, "triangle", 0.12);
      tone(349.23, 0.12, 0.14, "triangle", 0.12);
    },
    playVotedOut() {
      tone(220, 0, 0.22, "sawtooth", 0.1, 180);
      tone(164.81, 0.22, 0.35, "sawtooth", 0.1, 130.81);
    },
    playWin() {
      tone(523.25, 0.0, 0.14, "triangle", 0.16);
      tone(659.25, 0.11, 0.14, "triangle", 0.16);
      tone(783.99, 0.22, 0.16, "triangle", 0.17);
      tone(1046.5, 0.34, 0.38, "triangle", 0.18);
    },
    playLose() {
      tone(349.23, 0.0, 0.18, "sawtooth", 0.09, 329.63);
      tone(311.13, 0.2, 0.18, "sawtooth", 0.09, 293.66);
      tone(261.63, 0.4, 0.42, "sawtooth", 0.09, 220.0);
    },
  };
}

export const imposterSound = createSoundEngine();
