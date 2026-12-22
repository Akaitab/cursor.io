// Pure, portable rules for Draw & Guess (skribbl.io-style).
// Zero DOM, Node-only, storage, or network code. Safe to run on Node or a phone host.
//
// Rules:
// - Everyone gets 1 turn to draw (80s drawing timer).
// - Drawer chooses 1 of 3 random words (auto-picks after 15s if idle).
// - Guessers see dashes (e.g. "_ _ _ _ _" for "paris").
// - At 40s elapsed and 60s elapsed, 1 random unrevealed letter is revealed.
// - Players submit guesses in the game chat; wrong guesses are visible to everyone.
// - Correct guess is hidden from others; that player earns points (N for 1st, N-1 for 2nd, ..., 1 for last)
//   and can no longer send guesses for the remainder of that drawing turn.
// - At the end of the turn, the word is revealed briefly before moving to the next drawer.
// - After everyone has drawn, players are ranked by score and the top 3 receive 3 / 2 / 1 lobby points.

import { DRAW_WORDS } from "./words.js";

export const DRAW_CONFIG = Object.freeze({
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 16,
  CHOOSE_DURATION_MS: 15_000,
  DRAW_DURATION_MS: 80_000,
  HINT_1_MS: 40_000,
  HINT_2_MS: 60_000,
  REVEAL_DURATION_MS: 4_500,
  MAX_STROKES: 400,
  MAX_GUESSES: 60,
});

export const DRAW_EVENTS = Object.freeze({
  CHOOSE_WORD: "choose_word",
  STROKE: "stroke",
  FILL: "fill",
  UNDO: "undo",
  CLEAR_CANVAS: "clear_canvas",
  GUESS: "guess",
});

function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

function randomInt(max, random = Math.random) {
  const raw = typeof random === "function" ? Number(random()) : 0;
  const safe = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 0.999999999) : 0;
  return Math.floor(safe * max);
}

function normalizeWord(v) {
  return String(v || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function pickWordChoices(usedWords, random) {
  const available = DRAW_WORDS.filter((w) => !usedWords.includes(w));
  const pool = available.length >= 3 ? available.slice() : DRAW_WORDS.slice();
  const choices = [];
  while (choices.length < 3 && pool.length > 0) {
    const idx = randomInt(pool.length, random);
    choices.push(pool.splice(idx, 1)[0]);
  }
  return choices;
}

function buildHintMask(word, revealedIndices) {
  const revealed = new Set(revealedIndices || []);
  let out = "";
  for (let i = 0; i < word.length; i += 1) {
    const ch = word[i];
    if (ch === " ") out += " ";
    else if (revealed.has(i)) out += ch;
    else out += "_";
  }
  return out;
}

function revealOneLetter(state, random) {
  const word = state.secretWord || "";
  const candidates = [];
  for (let i = 0; i < word.length; i += 1) {
    if (word[i] !== " " && !state.revealedIndices.includes(i)) {
      candidates.push(i);
    }
  }
  if (candidates.length <= 1) return false;
  const pick = candidates[randomInt(candidates.length, random)];
  state.revealedIndices.push(pick);
  return true;
}

function buildRankings(state) {
  const sorted = state.players
    .slice()
    .sort((a, b) => (b.score || 0) - (a.score || 0));
  return sorted.map((p, idx) => ({
    playerId: p.id,
    nickname: p.nickname,
    score: p.score || 0,
    rank: idx + 1,
  }));
}

function bumpSeq(state) {
  state.eventSeq = (state.eventSeq || 0) + 1;
  return state.eventSeq;
}

function startChoosing(state, at, random) {
  state.phase = "choosing";
  state.phaseStartedAt = at;
  state.phaseEndsAt = at + DRAW_CONFIG.CHOOSE_DURATION_MS;
  state.wordChoices = pickWordChoices(state.usedWords, random);
  state.secretWord = null;
  state.revealedIndices = [];
  state.hintsGiven = 0;
  state.ops = [];
  state.canvasFill = "#ffffff";
  state.canvasSeq = (state.canvasSeq || 0) + 1;
  state.guessedIds = [];
  state.lastAction = { seq: bumpSeq(state), type: "choosing", at };
}

function startDrawing(state, word, at) {
  state.phase = "drawing";
  state.secretWord = word;
  if (!state.usedWords.includes(word)) state.usedWords.push(word);
  state.wordChoices = [];
  state.revealedIndices = [];
  state.hintsGiven = 0;
  state.phaseStartedAt = at;
  state.phaseEndsAt = at + DRAW_CONFIG.DRAW_DURATION_MS;
  state.lastAction = { seq: bumpSeq(state), type: "drawing", at };
}

function endTurnReveal(state, at) {
  state.phase = "reveal";
  state.phaseStartedAt = at;
  state.phaseEndsAt = at + DRAW_CONFIG.REVEAL_DURATION_MS;
  state.lastAction = { seq: bumpSeq(state), type: "reveal", word: state.secretWord, at };
}

function advanceDrawerOrFinish(state, at, random) {
  let nextIdx = state.drawerIndex + 1;
  while (nextIdx < state.players.length && state.players[nextIdx].left) {
    nextIdx += 1;
  }
  if (nextIdx >= state.players.length) {
    state.phase = "finished";
    state.phaseEndsAt = null;
    state.rankings = buildRankings(state);
    state.lastAction = { seq: bumpSeq(state), type: "finished", at };
    return;
  }
  state.drawerIndex = nextIdx;
  startChoosing(state, at, random);
}

export function createInitialState(context = {}) {
  const inputPlayers = Array.isArray(context.players) ? context.players : [];
  if (inputPlayers.length < DRAW_CONFIG.MIN_PLAYERS || inputPlayers.length > DRAW_CONFIG.MAX_PLAYERS) {
    throw new Error(`Pictorial requires ${DRAW_CONFIG.MIN_PLAYERS} to ${DRAW_CONFIG.MAX_PLAYERS} players.`);
  }
  const now = typeof context.now === "number" ? context.now : Date.now();
  const random = typeof context.random === "function" ? context.random : Math.random;

  const players = inputPlayers.map((p) => ({
    id: p.id,
    nickname: p.nickname,
    connected: p.connected !== false,
    left: false,
    score: 0,
  }));

  const state = {
    phase: "choosing", // "choosing" | "drawing" | "reveal" | "finished"
    drawerIndex: 0,
    usedWords: [],
    wordChoices: [],
    secretWord: null,
    revealedIndices: [],
    hintsGiven: 0,
    phaseStartedAt: now,
    phaseEndsAt: now + DRAW_CONFIG.CHOOSE_DURATION_MS,
    ops: [],
    canvasFill: "#ffffff",
    canvasSeq: 0,
    guessedIds: [],
    guesses: [], // { id, playerId, nickname, text, correct, points }
    guessSeq: 0,
    rankings: [],
    players,
    eventSeq: 0,
    lastAction: null,
  };

  startChoosing(state, now, random);
  return state;
}

export function reduce(currentState, event, context = {}) {
  if (!currentState) throw new Error("Game state is missing.");
  if (!event || typeof event !== "object") throw new Error("Invalid game event.");

  const state = cloneState(currentState);
  const now = typeof context.now === "number" ? context.now : Date.now();
  const actor = state.players.find((p) => p.id === event.from);
  if (!actor || actor.left) throw new Error("Player is not in this game.");
  if (state.phase === "finished") throw new Error("The game has already ended.");

  const drawer = state.players[state.drawerIndex];
  const isDrawer = drawer && actor.id === drawer.id;

  if (event.name === DRAW_EVENTS.CHOOSE_WORD) {
    if (state.phase !== "choosing") throw new Error("You cannot choose a word right now.");
    if (!isDrawer) throw new Error("Only the current drawer can pick the word.");
    const word = event.data && typeof event.data.word === "string" ? event.data.word : "";
    if (!state.wordChoices.includes(word)) throw new Error("Choose one of the 3 offered words.");
    startDrawing(state, word, now);
    return { state, effects: [] };
  }

  if (event.name === DRAW_EVENTS.STROKE) {
    if (state.phase !== "drawing" || !isDrawer) return { state, effects: [] };
    const stroke = event.data && event.data.stroke;
    if (!stroke || !Array.isArray(stroke.points) || stroke.points.length < 1) return { state, effects: [] };
    if (state.ops.length >= DRAW_CONFIG.MAX_STROKES) state.ops.shift();
    state.ops.push({
      kind: "stroke",
      color: typeof stroke.color === "string" ? stroke.color.slice(0, 16) : "#000000",
      size: Math.min(Math.max(Number(stroke.size) || 4, 1), 40),
      points: stroke.points.slice(0, 120).map((pt) => ({
        x: Math.round(Math.min(Math.max(Number(pt.x) || 0, 0), 1) * 1000) / 1000,
        y: Math.round(Math.min(Math.max(Number(pt.y) || 0, 0), 1) * 1000) / 1000,
      })),
    });
    state.canvasSeq += 1;
    return { state, effects: [] };
  }

  if (event.name === DRAW_EVENTS.FILL) {
    if (state.phase !== "drawing" || !isDrawer) return { state, effects: [] };
    const color = event.data && typeof event.data.color === "string" ? event.data.color.slice(0, 16) : "#ffffff";
    const x = Math.min(Math.max(Number(event.data && event.data.x) || 0.5, 0), 1);
    const y = Math.min(Math.max(Number(event.data && event.data.y) || 0.5, 0), 1);
    if (state.ops.length >= DRAW_CONFIG.MAX_STROKES) state.ops.shift();
    state.ops.push({ kind: "fill", color, x, y });
    state.canvasSeq += 1;
    return { state, effects: [] };
  }

  if (event.name === DRAW_EVENTS.UNDO) {
    if (state.phase !== "drawing" || !isDrawer) return { state, effects: [] };
    if (state.ops.length > 0) {
      state.ops.pop();
      state.canvasSeq += 1;
    }
    return { state, effects: [] };
  }

  if (event.name === DRAW_EVENTS.CLEAR_CANVAS) {
    if (state.phase !== "drawing" || !isDrawer) return { state, effects: [] };
    state.canvasFill = "#ffffff";
    state.ops = [];
    state.canvasSeq += 1;
    return { state, effects: [] };
  }

  if (event.name === DRAW_EVENTS.GUESS) {
    if (state.phase !== "drawing") throw new Error("Guessing is only open while someone is drawing.");
    if (isDrawer) throw new Error("The drawer cannot guess their own word.");
    if (state.guessedIds.includes(actor.id)) {
      throw new Error("You already guessed the word!");
    }
    const rawText = event.data && typeof event.data.text === "string" ? event.data.text.trim().slice(0, 80) : "";
    if (!rawText) throw new Error("Type a guess first.");

    const isCorrect = normalizeWord(rawText) === normalizeWord(state.secretWord);
    state.guessSeq += 1;

    if (isCorrect) {
      // Score: N players total -> 1st guesser gets N pts, 2nd gets N-1, ..., last gets 1 pt.
      const orderIdx = state.guessedIds.length;
      const points = Math.max(1, state.players.length - orderIdx);
      actor.score = (actor.score || 0) + points;
      state.guessedIds.push(actor.id);
      state.guesses.push({
        id: `g${state.guessSeq}`,
        playerId: actor.id,
        nickname: actor.nickname,
        text: `${actor.nickname} guessed the word! (+${points})`,
        correct: true,
        points,
      });

      const activeGuessers = state.players.filter((p) => !p.left && p.id !== drawer.id);
      if (activeGuessers.length > 0 && activeGuessers.every((p) => state.guessedIds.includes(p.id))) {
        endTurnReveal(state, now);
      } else {
        state.lastAction = { seq: bumpSeq(state), type: "correct_guess", playerId: actor.id, at: now };
      }
    } else {
      state.guesses.push({
        id: `g${state.guessSeq}`,
        playerId: actor.id,
        nickname: actor.nickname,
        text: rawText,
        correct: false,
        points: 0,
      });
    }

    if (state.guesses.length > DRAW_CONFIG.MAX_GUESSES) {
      state.guesses = state.guesses.slice(state.guesses.length - DRAW_CONFIG.MAX_GUESSES);
    }
    return { state, effects: [] };
  }

  throw new Error(`Unknown Draw event: ${event.name}`);
}

export function tick(currentState, context = {}) {
  if (!currentState || currentState.phase === "finished") return null;
  const now = typeof context.now === "number" ? context.now : Date.now();
  const random = typeof context.random === "function" ? context.random : Math.random;

  if (currentState.phase === "choosing" && currentState.phaseEndsAt && now >= currentState.phaseEndsAt) {
    const state = cloneState(currentState);
    const word = state.wordChoices[0] || DRAW_WORDS[0];
    startDrawing(state, word, now);
    return { state, changed: true };
  }

  if (currentState.phase === "drawing") {
    const elapsed = now - currentState.phaseStartedAt;
    if (elapsed >= DRAW_CONFIG.DRAW_DURATION_MS) {
      const state = cloneState(currentState);
      endTurnReveal(state, now);
      return { state, changed: true };
    }
    if (elapsed >= DRAW_CONFIG.HINT_2_MS && currentState.hintsGiven < 2) {
      const state = cloneState(currentState);
      revealOneLetter(state, random);
      state.hintsGiven = 2;
      return { state, changed: true };
    }
    if (elapsed >= DRAW_CONFIG.HINT_1_MS && currentState.hintsGiven < 1) {
      const state = cloneState(currentState);
      revealOneLetter(state, random);
      state.hintsGiven = 1;
      return { state, changed: true };
    }
    return null;
  }

  if (currentState.phase === "reveal" && currentState.phaseEndsAt && now >= currentState.phaseEndsAt) {
    const state = cloneState(currentState);
    advanceDrawerOrFinish(state, now, random);
    return { state, changed: true };
  }

  return null;
}

export function onPlayerLeave(currentState, playerId, context = {}) {
  if (!currentState) return null;
  const now = typeof context.now === "number" ? context.now : Date.now();
  const random = typeof context.random === "function" ? context.random : Math.random;
  const state = cloneState(currentState);
  const idx = state.players.findIndex((p) => p.id === playerId);
  if (idx < 0 || state.players[idx].left) return null;

  state.players[idx].left = true;
  state.players[idx].connected = false;
  const remaining = state.players.filter((p) => !p.left);
  if (remaining.length < 2 && state.phase !== "finished") {
    state.phase = "finished";
    state.phaseEndsAt = null;
    state.rankings = buildRankings(state);
    state.lastAction = { seq: bumpSeq(state), type: "finished", at: now };
    return { state, changed: true };
  }
  if (idx === state.drawerIndex && state.phase !== "finished") {
    advanceDrawerOrFinish(state, now, random);
  }
  return { state, changed: true };
}

// Hidden-information boundary:
// - NEVER send `secretWord` to non-drawers before phase === "reveal" or "finished".
// - Only the current drawer receives `wordChoices` while choosing.
export function getPublicState(state, viewerId) {
  if (!state) return null;
  const drawer = state.players[state.drawerIndex];
  const isDrawer = Boolean(drawer && drawer.id === viewerId);
  const revealed = state.phase === "reveal" || state.phase === "finished";

  return {
    phase: state.phase,
    drawerId: drawer ? drawer.id : null,
    drawerName: drawer ? drawer.nickname : "Player",
    isDrawer,
    phaseEndsAt: state.phaseEndsAt,
    wordChoices: isDrawer && state.phase === "choosing" ? state.wordChoices.slice() : null,
    wordDisplay: isDrawer || revealed
      ? state.secretWord
      : state.secretWord
        ? buildHintMask(state.secretWord, state.revealedIndices)
        : null,
    canvasFill: state.canvasFill,
    ops: Array.isArray(state.ops) ? state.ops : [],
    canvasSeq: state.canvasSeq,
    players: state.players.map((p) => ({
      id: p.id,
      nickname: p.nickname,
      connected: p.connected,
      left: p.left,
      score: p.score || 0,
      hasGuessed: state.guessedIds.includes(p.id),
    })),
    hasGuessed: state.guessedIds.includes(viewerId),
    guesses: state.guesses.slice(-40),
    rankings: state.phase === "finished" ? state.rankings : [],
    lastAction: state.lastAction ? { ...state.lastAction } : null,
  };
}
