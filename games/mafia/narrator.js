// Zero-dependency offline narrator voice using the browser's built-in Web Speech API.

function createNarrator() {
  let muted = false;

  function speak(text) {
    if (muted || !text) return;
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(String(text));
      utter.rate = 0.96;
      utter.pitch = 0.92;
      utter.volume = 1;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore if speech synthesis is blocked or unsupported
    }
  }

  function stop() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }

  return {
    speak,
    stop,
    isMuted: () => muted,
    toggleMute: () => {
      muted = !muted;
      if (muted) stop();
      return muted;
    },
  };
}

export const mafiaNarrator = createNarrator();
