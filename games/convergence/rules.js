// Convergence — pure, host-authoritative game rules (runs in Node and browser).
// Zero external dependencies. Never trusts client words, clocks, or round numbers.

export const CONVERGENCE_CONFIG = Object.freeze({
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 16,
  ROUND_MS: 25_000,
  EARLY_REVEAL_MS: 4_000,
  GRACE_MS: 300,
  RATE_LIMIT_MS: 950,
  MAX_WORD_LEN: 20,
});

export const CONVERGENCE_EVENTS = Object.freeze({
  SUBMIT_WORD: "submit",
  PLAY_AGAIN: "play_again",
});

// Small built-in profanity blocklist (checked against normalized tokens).
const PROFANITY_BLOCKLIST = new Set([
  "fuck", "fucking", "fucker", "shit", "shitty", "bitch", "asshole",
  "bastard", "dick", "cock", "pussy", "cunt", "whore", "slut", "nigger",
  "nigga", "faggot", "fag", "retard", "motherfucker", "bullshit", "piss",
]);

const SINGULAR_EXCEPTIONS = new Set([
  "is", "as", "us", "was", "has", "his", "this", "yes", "bus", "gas",
  "plus", "thus", "lens", "news", "series", "species", "chaos", "canvas",
  "bonus", "virus", "focus", "minus", "status", "campus", "circus",
]);

/**
 * Strip disallowed characters (keep letters, numbers, spaces, hyphens),
 * collapse whitespace, trim, and cap at MAX_WORD_LEN (20).
 */
export function sanitizeDisplayWord(raw) {
  if (typeof raw !== "string") return "";
  const cleaned = raw
    .replace(/[^A-Za-z0-9 \-]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, CONVERGENCE_CONFIG.MAX_WORD_LEN).trim();
}

/**
 * Normalize a word for matching:
 * lowercase, collapse spaces, strip punctuation/hyphens, simple plural folding.
 */
export function normalizeWord(raw) {
  if (typeof raw !== "string") return "";
  const base = raw
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!base) return "";
  return base
    .split(" ")
    .map((tok) => {
      if (tok.length <= 3 || SINGULAR_EXCEPTIONS.has(tok)) return tok;
      if (tok.endsWith("ies") && tok.length > 4) return `${tok.slice(0, -3)}y`;
      if (/(ches|shes|xes|zes|ses)$/.test(tok) && tok.length > 4) return tok.slice(0, -2);
      if (tok.endsWith("s") && !tok.endsWith("ss") && !tok.endsWith("us")) return tok.slice(0, -1);
      return tok;
    })
    .join(" ");
}

export function isProfane(raw) {
  if (typeof raw !== "string") return false;
  const compact = raw.toLowerCase().replace(/[^a-z0-9 ]/g, " ").trim();
  if (!compact) return false;
  const tokens = compact.split(/\s+/);
  for (const tok of tokens) {
    if (PROFANITY_BLOCKLIST.has(tok)) return true;
    const norm = normalizeWord(tok);
    if (PROFANITY_BLOCKLIST.has(norm)) return true;
  }
  return false;
}

function getPlayerName(p) {
  return p.nickname || p.name || p.displayName || "Player";
}

function computeEarlyRevealAt(players, submissions, now) {
  const connected = players.filter((p) => p.connected !== false);
  if (connected.length === 0) return 0;
  for (const p of connected) {
    if (!submissions[p.id]) return 0;
  }
  return now + CONVERGENCE_CONFIG.EARLY_REVEAL_MS;
}

export function createInitialState(playersOrCtx = [], options = {}, context = {}) {
  const isCtx = playersOrCtx && !Array.isArray(playersOrCtx) && typeof playersOrCtx === "object";
  const ctx = isCtx ? playersOrCtx : (context || {});
  const list = isCtx
    ? (Array.isArray(playersOrCtx.players) ? playersOrCtx.players : [])
    : (Array.isArray(playersOrCtx) ? playersOrCtx : []);
  const now = Number(ctx.now) || Date.now();
  if (list.length < CONVERGENCE_CONFIG.MIN_PLAYERS || list.length > CONVERGENCE_CONFIG.MAX_PLAYERS) {
    throw new Error(`Convergence requires ${CONVERGENCE_CONFIG.MIN_PLAYERS} to ${CONVERGENCE_CONFIG.MAX_PLAYERS} players.`);
  }
  const ownerId = ctx.ownerId || (list.find((p) => p.isOwner) || list[0]).id;
  return {
    phase: "playing", // "playing" | "converged"
    ownerId,
    round: 1,
    players: list.map((p) => ({
      id: p.id,
      name: getPlayerName(p),
      connected: p.connected !== false,
    })),
    rounds: [], // [{ round, entries: { [id]: { word, norm, matched } | null }, matchedAll, matchedWord }]
    submissions: {}, // current round ONLY: { [playerId]: { word, norm } }
    lastSubmitByPlayer: {}, // { [playerId]: timestampMs }
    roundStartedAt: now,
    roundEndsAt: now + CONVERGENCE_CONFIG.ROUND_MS,
    earlyRevealAt: 0,
    convergedWord: null,
  };
}

function revealRound(state, now) {
  const entries = {};
  const counts = {};
  let submittedCount = 0;

  for (const p of state.players) {
    const sub = state.submissions[p.id];
    if (sub && sub.word && sub.norm) {
      entries[p.id] = { word: sub.word, norm: sub.norm, matched: false };
      counts[sub.norm] = (counts[sub.norm] || 0) + 1;
      submittedCount++;
    } else {
      entries[p.id] = null;
    }
  }

  for (const p of state.players) {
    const entry = entries[p.id];
    if (entry && counts[entry.norm] >= 2) {
      entry.matched = true;
    }
  }

  const distinctNorms = Object.keys(counts);
  const connectedCount = state.players.filter((p) => p.connected !== false).length;
  const minNeeded = connectedCount >= 2 ? 2 : 1;
  const matchedAll = submittedCount >= minNeeded && distinctNorms.length === 1;
  const matchedWord = matchedAll
    ? (Object.values(entries).find((e) => e && e.norm === distinctNorms[0])?.word || distinctNorms[0])
    : null;

  const revealedRow = {
    round: state.round,
    entries,
    matchedAll,
    matchedWord,
  };

  const nextRounds = [...state.rounds, revealedRow];
  if (matchedAll) {
    return {
      state: {
        ...state,
        phase: "converged",
        rounds: nextRounds,
        submissions: {},
        earlyRevealAt: 0,
        convergedWord: matchedWord,
      },
    };
  }

  return {
    state: {
      ...state,
      phase: "playing",
      round: state.round + 1,
      rounds: nextRounds,
      submissions: {},
      roundStartedAt: now,
      roundEndsAt: now + CONVERGENCE_CONFIG.ROUND_MS,
      earlyRevealAt: 0,
    },
  };
}

export function reduce(state, event, context = {}) {
  const now = Number(context.now) || Date.now();
  if (!event || !event.name) return { state };
  const actorId = event.from;
  const data = event.data || {};
  const ownerId = context.ownerId || state.ownerId;

  // Keep player connected status fresh if host passes active player info
  let players = state.players;
  const actor = players.find((p) => p.id === actorId);
  if (!actor) throw new Error("Unknown player.");

  if (event.name === CONVERGENCE_EVENTS.SUBMIT_WORD) {
    if (state.phase !== "playing") {
      throw new Error("Round already ended.");
    }
    if (data.round !== undefined && Number(data.round) !== state.round) {
      throw new Error("Cannot submit for a different round.");
    }
    if (data.playerId !== undefined && data.playerId !== actorId) {
      throw new Error("Cannot submit for another player.");
    }
    if (now > state.roundEndsAt + CONVERGENCE_CONFIG.GRACE_MS) {
      throw new Error("Round timer has ended.");
    }
    const lastAt = state.lastSubmitByPlayer[actorId] || 0;
    if (now - lastAt < CONVERGENCE_CONFIG.RATE_LIMIT_MS) {
      throw new Error("Please wait a second before submitting again.");
    }

    const rawWord = data.word;
    if (typeof rawWord !== "string") throw new Error("Invalid word.");
    if (rawWord.trim().length > CONVERGENCE_CONFIG.MAX_WORD_LEN) {
      throw new Error(`Word must be ${CONVERGENCE_CONFIG.MAX_WORD_LEN} characters or fewer.`);
    }
    const displayWord = sanitizeDisplayWord(rawWord);
    const norm = normalizeWord(displayWord);
    if (!displayWord || !norm) {
      throw new Error("Use letters, numbers, spaces, or hyphens only.");
    }
    if (isProfane(displayWord)) {
      throw new Error("That word is not allowed.");
    }

    // Reconnect actor implicitly if they just sent a valid word
    if (actor.connected === false) {
      players = players.map((p) => (p.id === actorId ? { ...p, connected: true } : p));
    }

    const nextSubmissions = {
      ...state.submissions,
      [actorId]: { word: displayWord, norm },
    };
    const nextLastSubmit = {
      ...state.lastSubmitByPlayer,
      [actorId]: now,
    };
    const earlyRevealAt = computeEarlyRevealAt(players, nextSubmissions, now);

    return {
      state: {
        ...state,
        players,
        submissions: nextSubmissions,
        lastSubmitByPlayer: nextLastSubmit,
        earlyRevealAt,
      },
    };
  }

  if (event.name === CONVERGENCE_EVENTS.PLAY_AGAIN) {
    if (actorId !== ownerId) throw new Error("Only the host can start a new game.");
    return {
      state: {
        ...state,
        phase: "playing",
        round: 1,
        rounds: [],
        submissions: {},
        lastSubmitByPlayer: {},
        roundStartedAt: now,
        roundEndsAt: now + CONVERGENCE_CONFIG.ROUND_MS,
        earlyRevealAt: 0,
        convergedWord: null,
      },
    };
  }

  return { state };
}

export function tick(state, context = {}) {
  if (state.phase !== "playing") return { state, changed: false };
  const now = Number(context.now) || Date.now();
  const hitDeadline = now >= state.roundEndsAt;
  const hitEarly = state.earlyRevealAt > 0 && now >= state.earlyRevealAt;
  if (!hitDeadline && !hitEarly) return { state, changed: false };
  return { ...revealRound(state, now), changed: true };
}

export function onPlayerLeave(state, playerId, context = {}) {
  const now = Number(context.now) || Date.now();
  const nextPlayers = state.players.map((p) =>
    p.id === playerId ? { ...p, connected: false } : p,
  );
  const earlyRevealAt = state.phase === "playing"
    ? (state.earlyRevealAt > 0
      ? state.earlyRevealAt
      : computeEarlyRevealAt(nextPlayers, state.submissions, now))
    : 0;
  return {
    state: {
      ...state,
      players: nextPlayers,
      earlyRevealAt,
    },
    changed: true,
  };
}

/**
 * Strictly hides every other player's current-round word before reveal.
 * Exposes only `hasSubmitted` booleans for the header dot and `...` cell.
 */
export function getPublicState(state, viewerId, context = {}) {
  const now = Number(context.now) || Date.now();
  const mySub = state.submissions[viewerId] || null;
  return {
    phase: state.phase,
    ownerId: state.ownerId,
    youId: viewerId,
    round: state.round,
    roundStartedAt: state.roundStartedAt,
    roundEndsAt: state.roundEndsAt,
    earlyRevealAt: state.earlyRevealAt,
    serverNow: now,
    convergedWord: state.convergedWord,
    maxWordLen: CONVERGENCE_CONFIG.MAX_WORD_LEN,
    players: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      connected: p.connected !== false,
      hasSubmitted: Boolean(state.submissions[p.id]),
    })),
    rounds: state.rounds,
    mySubmission: mySub ? { word: mySub.word } : null,
  };
}
