// Pure, portable rules for Imposter (Word Imposter).
// Zero DOM, Node-only, storage, or network code. Safe to run on Node or a phone host.
//
// Tie-breaker rules:
// - 2 players tied -> live Rock-Paper-Scissors duel (draw triggers instant rematch; loser is voted out).
// - 3 or more players tied -> no elimination; discussion resumes.

import { WORD_PAIRS } from "./words.js";

export const IMPOSTER_CONFIG = Object.freeze({
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 16,
  RPS_DRAW_DELAY_MS: 2_000,
});

export const IMPOSTER_EVENTS = Object.freeze({
  START_VOTING: "start_voting",
  VOTE: "vote",
  FINISH_VOTING: "finish_voting",
  RPS_CHOICE: "rps_choice",
  GUESS_WORD: "guess_word",
});

export const RPS_CHOICES = Object.freeze(["rock", "paper", "scissors"]);

function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

function randomInt(max, random = Math.random) {
  const raw = typeof random === "function" ? Number(random()) : 0;
  const safe = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 0.999999999) : 0;
  return Math.floor(safe * max);
}

function normalizeGuess(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ");
}

function bumpSeq(state) {
  state.eventSeq = (state.eventSeq || 0) + 1;
  return state.eventSeq;
}

function syncConnections(state, contextPlayers) {
  if (!Array.isArray(contextPlayers)) return;
  const byId = new Map();
  for (const cp of contextPlayers) byId.set(cp.id, cp);
  for (const p of state.players) {
    const cp = byId.get(p.id);
    if (!cp) continue;
    p.connected = cp.connected !== false;
    p.nickname = cp.nickname || p.nickname;
  }
}

function determineRpsLoser(idA, choiceA, idB, choiceB) {
  if (choiceA === choiceB) return null; // draw
  const aBeatsB =
    (choiceA === "rock" && choiceB === "scissors")
    || (choiceA === "paper" && choiceB === "rock")
    || (choiceA === "scissors" && choiceB === "paper");
  return aBeatsB ? idB : idA;
}

function startLastGuess(state, votedOutId, at) {
  const votedOut = state.players.find((p) => p.id === votedOutId);
  state.votedOutId = votedOutId;
  state.rps = null;

  // Wrong player voted out -> Imposter IMMEDIATELY wins!
  if (votedOutId !== state.imposterId) {
    state.guessResult = null;
    state.winner = "imposter";
    state.phase = "finished";
    state.lastAction = {
      seq: bumpSeq(state),
      type: "finished",
      winner: "imposter",
      reason: "wrong_vote",
      playerId: votedOutId,
      nickname: votedOut ? votedOut.nickname : "Player",
      at,
    };
    return;
  }

  // Imposter was caught -> only the imposter gets 1 last chance to guess the main word.
  state.phase = "last_guess";
  state.lastAction = {
    seq: bumpSeq(state),
    type: "voted_out",
    playerId: votedOutId,
    nickname: votedOut ? votedOut.nickname : "Player",
    at,
  };
}

function resolveVotes(state, at) {
  const counts = {};
  for (const p of state.players) {
    if (p.status === "active") counts[p.id] = 0;
  }
  for (const voterId of Object.keys(state.votes)) {
    const targetId = state.votes[voterId];
    if (counts[targetId] !== undefined) counts[targetId] += 1;
  }

  let maxVotes = 0;
  for (const count of Object.values(counts)) {
    if (count > maxVotes) maxVotes = count;
  }

  if (maxVotes === 0) {
    state.phase = "discussion";
    state.votes = {};
    state.lastAction = {
      seq: bumpSeq(state),
      type: "tie_discussion",
      message: "No votes were cast. Back to discussion!",
      at,
    };
    return;
  }

  const tiedIds = Object.keys(counts).filter((id) => counts[id] === maxVotes);
  if (tiedIds.length === 1) {
    startLastGuess(state, tiedIds[0], at);
    return;
  }

  if (tiedIds.length === 2) {
    // 2-way tie -> Rock-Paper-Scissors duel!
    state.phase = "rps";
    state.rps = {
      playerIds: [tiedIds[0], tiedIds[1]],
      choices: {},
      round: 1,
      drawResult: null,
      resetAt: null,
    };
    state.lastAction = {
      seq: bumpSeq(state),
      type: "rps_start",
      playerIds: [tiedIds[0], tiedIds[1]],
      at,
    };
    return;
  }

  // 3 or more players tied -> back to discussion!
  state.phase = "discussion";
  state.votes = {};
  state.lastAction = {
    seq: bumpSeq(state),
    type: "tie_discussion",
    count: tiedIds.length,
    message: `${tiedIds.length}-way tie! Back to discussion.`,
    at,
  };
}

export function createInitialState(context = {}) {
  const inputPlayers = Array.isArray(context.players) ? context.players : [];
  if (inputPlayers.length < IMPOSTER_CONFIG.MIN_PLAYERS || inputPlayers.length > IMPOSTER_CONFIG.MAX_PLAYERS) {
    throw new Error(`Imposter requires ${IMPOSTER_CONFIG.MIN_PLAYERS} to ${IMPOSTER_CONFIG.MAX_PLAYERS} players.`);
  }

  const now = typeof context.now === "number" ? context.now : Date.now();
  const random = typeof context.random === "function" ? context.random : Math.random;

  const pair = WORD_PAIRS[randomInt(WORD_PAIRS.length, random)];
  const flip = randomInt(2, random) === 1;
  const civilianWord = flip ? pair.words[1] : pair.words[0];
  const imposterWord = flip ? pair.words[0] : pair.words[1];

  const imposterIndex = randomInt(inputPlayers.length, random);
  const imposterId = inputPlayers[imposterIndex].id;

  const players = inputPlayers.map((p) => ({
    id: p.id,
    nickname: p.nickname,
    connected: p.connected !== false,
    status: "active",
  }));

  return {
    phase: "discussion", // "discussion" | "voting" | "rps" | "last_guess" | "finished"
    category: pair.category,
    civilianWord,
    imposterWord,
    imposterId,
    players,
    votes: {}, // voterId -> targetId
    rps: null,
    votedOutId: null,
    guessResult: null, // { guess, targetWord, correct }
    winner: null, // "imposter" | "everyone_else"
    eventSeq: 0,
    lastAction: {
      seq: 1,
      type: "started",
      at: now,
    },
  };
}

export function reduce(currentState, event, context = {}) {
  if (!currentState) throw new Error("Game state is missing.");
  if (!event || typeof event !== "object") throw new Error("Invalid game event.");

  const state = cloneState(currentState);
  const now = typeof context.now === "number" ? context.now : Date.now();
  syncConnections(state, context.players);

  const actor = state.players.find((p) => p.id === event.from);
  if (!actor || actor.status === "left") throw new Error("Player is not in this game.");

  if (state.phase === "finished") {
    throw new Error("The game has already ended.");
  }

  if (event.name === IMPOSTER_EVENTS.START_VOTING) {
    if (state.phase !== "discussion") throw new Error("Voting can only start from discussion.");
    if (context.ownerId && event.from !== context.ownerId) {
      throw new Error("Only the host can start voting.");
    }
    state.phase = "voting";
    state.votes = {};
    state.lastAction = {
      seq: bumpSeq(state),
      type: "voting_started",
      playerId: actor.id,
      at: now,
    };
    return { state, effects: [] };
  }

  if (event.name === IMPOSTER_EVENTS.VOTE) {
    if (state.phase !== "voting") throw new Error("Voting is not open right now.");
    const targetId = event.data && typeof event.data.targetId === "string" ? event.data.targetId : "";
    if (!targetId) throw new Error("Choose a player to vote for.");
    if (targetId === actor.id) throw new Error("You cannot vote for yourself.");
    const target = state.players.find((p) => p.id === targetId && p.status === "active");
    if (!target) throw new Error("Invalid player.");

    state.votes[actor.id] = targetId;
    state.lastAction = {
      seq: bumpSeq(state),
      type: "vote_cast",
      playerId: actor.id,
      at: now,
    };

    const eligibleVoters = state.players.filter((p) => p.status === "active" && p.connected);
    const allVoted = eligibleVoters.length > 0 && eligibleVoters.every((p) => Boolean(state.votes[p.id]));
    if (allVoted) {
      resolveVotes(state, now);
    }
    return { state, effects: [] };
  }

  if (event.name === IMPOSTER_EVENTS.FINISH_VOTING) {
    if (state.phase !== "voting") throw new Error("Voting is not open right now.");
    if (context.ownerId && event.from !== context.ownerId) {
      throw new Error("Only the host can end voting early.");
    }
    resolveVotes(state, now);
    return { state, effects: [] };
  }

  if (event.name === IMPOSTER_EVENTS.RPS_CHOICE) {
    if (state.phase !== "rps" || !state.rps) throw new Error("There is no Rock-Paper-Scissors duel right now.");
    if (state.rps.drawResult) throw new Error("Rematch starting in a moment...");
    if (!state.rps.playerIds.includes(actor.id)) {
      throw new Error("Only the two tied players play Rock-Paper-Scissors.");
    }
    const choice = event.data && typeof event.data.choice === "string" ? event.data.choice : "";
    if (!RPS_CHOICES.includes(choice)) throw new Error("Choose rock, paper, or scissors.");

    state.rps.choices[actor.id] = choice;
    const [idA, idB] = state.rps.playerIds;
    const cA = state.rps.choices[idA];
    const cB = state.rps.choices[idB];

    if (cA && cB) {
      const loserId = determineRpsLoser(idA, cA, idB, cB);
      if (loserId === null) {
        // Draw! Show the draw briefly then rematch.
        state.rps.drawResult = {
          [idA]: cA,
          [idB]: cB,
        };
        state.rps.resetAt = now + IMPOSTER_CONFIG.RPS_DRAW_DELAY_MS;
        state.lastAction = {
          seq: bumpSeq(state),
          type: "rps_draw",
          choice: cA,
          at: now,
        };
      } else {
        startLastGuess(state, loserId, now);
      }
    }
    return { state, effects: [] };
  }

  if (event.name === IMPOSTER_EVENTS.GUESS_WORD) {
    if (state.phase !== "last_guess") throw new Error("No one is guessing right now.");
    if (actor.id !== state.votedOutId) throw new Error("Only the voted-out player can guess the word.");

    const guess = event.data && typeof event.data.guess === "string" ? event.data.guess.trim() : "";
    if (!guess) throw new Error("Type your guess first.");

    const wasImposter = actor.id === state.imposterId;
    const targetWord = wasImposter ? state.civilianWord : state.imposterWord;
    const correct = normalizeGuess(guess) === normalizeGuess(targetWord);

    state.guessResult = {
      guess,
      targetWord,
      correct,
      wasImposter,
    };
    state.winner = correct ? "imposter" : "everyone_else";
    state.phase = "finished";
    state.lastAction = {
      seq: bumpSeq(state),
      type: "finished",
      winner: state.winner,
      correct,
      playerId: actor.id,
      at: now,
    };
    return { state, effects: [] };
  }

  throw new Error(`Unknown Imposter event: ${event.name}`);
}

export function tick(currentState, context = {}) {
  if (!currentState || currentState.phase !== "rps" || !currentState.rps) return null;
  const now = typeof context.now === "number" ? context.now : Date.now();
  if (currentState.rps.drawResult && currentState.rps.resetAt && now >= currentState.rps.resetAt) {
    const state = cloneState(currentState);
    state.rps.choices = {};
    state.rps.drawResult = null;
    state.rps.resetAt = null;
    state.rps.round += 1;
    state.lastAction = {
      seq: bumpSeq(state),
      type: "rps_rematch",
      round: state.rps.round,
      at: now,
    };
    return { state, changed: true };
  }
  return null;
}

export function onPlayerLeave(currentState, playerId, context = {}) {
  if (!currentState) return null;
  const now = typeof context.now === "number" ? context.now : Date.now();
  const state = cloneState(currentState);
  const player = state.players.find((p) => p.id === playerId);
  if (!player || player.status === "left") return null;

  player.status = "left";
  player.connected = false;
  delete state.votes[playerId];

  const remaining = state.players.filter((p) => p.status === "active");
  if (remaining.length < 2 && state.phase !== "finished") {
    state.phase = "finished";
    state.winner = "everyone_else";
    state.lastAction = {
      seq: bumpSeq(state),
      type: "finished",
      winner: state.winner,
      at: now,
    };
  }
  return { state, changed: true };
}

// Hidden-information boundary:
// - NEVER reveal who the imposter is or the other word before phase === "finished".
// - Each player receives ONLY their own secret word (`myWord`).
export function getPublicState(state, viewerId) {
  if (!state) return null;

  const isImposter = viewerId === state.imposterId;
  const finished = state.phase === "finished";
  const voteCounts = {};
  for (const p of state.players) voteCounts[p.id] = 0;
  for (const targetId of Object.values(state.votes)) {
    if (voteCounts[targetId] !== undefined) voteCounts[targetId] += 1;
  }

  const rps = state.phase === "rps" && state.rps
    ? {
      playerIds: state.rps.playerIds.slice(),
      round: state.rps.round,
      lockedInIds: Object.keys(state.rps.choices),
      drawResult: state.rps.drawResult ? { ...state.rps.drawResult } : null,
      myChoice: state.rps.choices[viewerId] || null,
    }
    : null;

  return {
    phase: state.phase,
    category: state.category,
    myWord: isImposter ? state.imposterWord : state.civilianWord,
    players: state.players.map((p) => ({
      id: p.id,
      nickname: p.nickname,
      connected: p.connected,
      status: p.status,
      hasVoted: Boolean(state.votes[p.id]),
      voteCount: state.phase === "voting" || state.phase === "rps" || finished ? voteCounts[p.id] : 0,
    })),
    myVote: state.votes[viewerId] || null,
    totalVotesCast: Object.keys(state.votes).length,
    rps,
    votedOutId: state.votedOutId,
    // Revealed ONLY after the game ends!
    reveal: finished
      ? {
        imposterId: state.imposterId,
        civilianWord: state.civilianWord,
        imposterWord: state.imposterWord,
        guessResult: state.guessResult,
        winner: state.winner,
      }
      : null,
    lastAction: state.lastAction ? { ...state.lastAction } : null,
  };
}
