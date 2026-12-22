// Pure, portable rules for Bluff (Cheat / I Doubt It).
// Zero DOM, Node-only, storage, or network code. Safe to run on Node or a phone host.

export const RANKS = Object.freeze([
  "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K",
]);

export const RANK_PLURALS = Object.freeze([
  "Aces", "2s", "3s", "4s", "5s", "6s", "7s", "8s", "9s", "10s", "Jacks", "Queens", "Kings",
]);

export const SUITS = Object.freeze(["S", "H", "D", "C"]);
export const SUIT_SYMBOLS = Object.freeze({
  S: "♠",
  H: "♥",
  D: "♦",
  C: "♣",
});

export const BLUFF_CONFIG = Object.freeze({
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 16,
  STARTING_HAND_SIZE: 10,
  MIN_PLAY_CARDS: 1,
  MAX_PLAY_CARDS: 4,
  TURN_DURATION_MS: 30_000,
  BLUFF_WINDOW_MS: 10_000,
  REVEAL_DURATION_MS: 3_200,
  DISCONNECT_SKIP_MS: 2_500,
});

export const BLUFF_EVENTS = Object.freeze({
  PLAY: "play",
  CALL_BLUFF: "call_bluff",
  PASS: "pass",
});

export function getDeckCount(playerCount) {
  return Math.max(1, Math.ceil((playerCount * BLUFF_CONFIG.STARTING_HAND_SIZE) / 52));
}

export function createDeck(deckCount) {
  const deck = [];
  for (let d = 0; d < deckCount; d += 1) {
    for (let s = 0; s < SUITS.length; s += 1) {
      const suit = SUITS[s];
      for (let rankIndex = 0; rankIndex < RANKS.length; rankIndex += 1) {
        deck.push({
          id: `d${d}-${suit}-${rankIndex}`,
          rankIndex,
          suit,
        });
      }
    }
  }
  return deck;
}

export function shuffle(cards, random = Math.random) {
  const copy = cards.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const raw = typeof random === "function" ? Number(random()) : 0;
    const safe = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 0.999999999) : 0;
    const j = Math.floor(safe * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

const SUIT_ORDER = Object.freeze({ S: 0, H: 1, D: 2, C: 3 });

export function sortHand(hand) {
  return hand.slice().sort((a, b) => {
    if (a.rankIndex !== b.rankIndex) return a.rankIndex - b.rankIndex;
    if (SUIT_ORDER[a.suit] !== SUIT_ORDER[b.suit]) return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
    return a.id.localeCompare(b.id);
  });
}

function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

function getInGameIndices(state) {
  const indices = [];
  for (let i = 0; i < state.turnOrder.length; i += 1) {
    const p = state.players[state.turnOrder[i]];
    if (p && (p.status === "active" || p.status === "pending_win")) {
      indices.push(i);
    }
  }
  return indices;
}

function findNextActiveIndex(state, fromIndex) {
  const len = state.turnOrder.length;
  for (let step = 1; step <= len; step += 1) {
    const idx = (fromIndex + step) % len;
    const p = state.players[state.turnOrder[idx]];
    if (p && p.status === "active" && p.hand.length > 0) {
      return idx;
    }
  }
  return fromIndex;
}

function bumpSeq(state) {
  state.eventSeq = (state.eventSeq || 0) + 1;
  return state.eventSeq;
}

function getNextFinishRank(state) {
  const wonCount = state.rankings.filter((r) => r.reason === "won").length;
  return wonCount + 1;
}

function syncConnections(state, contextPlayers) {
  if (!Array.isArray(contextPlayers)) return;
  const byId = new Map();
  for (const cp of contextPlayers) byId.set(cp.id, cp);
  for (const id of state.turnOrder) {
    const p = state.players[id];
    const cp = byId.get(id);
    if (!p || !cp) continue;
    p.connected = cp.connected !== false;
    p.nickname = cp.nickname || p.nickname;
  }
}

function finalizeGameIfOneLeft(state, at) {
  const remaining = getInGameIndices(state);
  if (remaining.length <= 1) {
    for (const idx of remaining) {
      const p = state.players[state.turnOrder[idx]];
      if (p && p.status !== "won" && p.status !== "left") {
        p.status = "lost";
        const rank = state.turnOrder.length - state.rankings.filter((r) => r.reason === "left").length;
        p.finishRank = rank;
        state.rankings.push({
          playerId: p.id,
          nickname: p.nickname,
          rank,
          reason: "lost",
        });
      }
    }
    state.rankings.sort((a, b) => a.rank - b.rank);
    state.phase = "finished";
    state.reveal = null;
    state.bluffWindowEndsAt = null;
    state.nextTurnAfterReveal = null;
    if (state.lastPlay) state.lastPlay.canCallBluff = false;
    state.lastAction = {
      seq: bumpSeq(state),
      type: "finish",
      at,
    };
    return true;
  }
  return false;
}

function confirmPendingWins(state, at) {
  let anyWon = false;
  for (const id of state.turnOrder) {
    const p = state.players[id];
    if (p && p.status === "pending_win" && p.hand.length === 0) {
      p.status = "won";
      const rank = getNextFinishRank(state);
      p.finishRank = rank;
      state.rankings.push({
        playerId: p.id,
        nickname: p.nickname,
        rank,
        reason: "won",
      });
      state.lastAction = {
        seq: bumpSeq(state),
        type: "win",
        playerId: p.id,
        at,
      };
      anyWon = true;
    }
  }
  if (anyWon) state.rankings.sort((a, b) => a.rank - b.rank);
  return anyWon;
}

function setPileAside(state, leaderId, at, reason = "set_aside") {
  const count = state.pile.length;
  for (const card of state.pile) {
    state.discardPile.push(card);
  }
  state.pile = [];
  state.lastPlay = null;
  state.bluffWindowEndsAt = null;

  confirmPendingWins(state, at);
  if (finalizeGameIfOneLeft(state, at)) {
    return;
  }

  // Fresh new turn starts from the same player (or next active player if they just won).
  const leaderIdx = state.turnOrder.indexOf(leaderId);
  const leader = leaderIdx >= 0 ? state.players[leaderId] : null;
  if (leader && leader.status === "active" && leader.hand.length > 0) {
    state.currentTurnIndex = leaderIdx;
  } else {
    state.currentTurnIndex = findNextActiveIndex(state, leaderIdx >= 0 ? leaderIdx : state.currentTurnIndex);
  }

  state.phase = "playing";
  state.turnStartedAt = at;
  state.turnDeadlineAt = at + BLUFF_CONFIG.TURN_DURATION_MS;
  state.lastAction = {
    seq: bumpSeq(state),
    type: reason,
    playerId: leaderId,
    nickname: leader ? leader.nickname : "Player",
    count,
    at,
  };
}

export function createInitialState(context = {}) {
  const inputPlayers = Array.isArray(context.players) ? context.players : [];
  if (inputPlayers.length < BLUFF_CONFIG.MIN_PLAYERS || inputPlayers.length > BLUFF_CONFIG.MAX_PLAYERS) {
    throw new Error(`Bluff requires ${BLUFF_CONFIG.MIN_PLAYERS} to ${BLUFF_CONFIG.MAX_PLAYERS} players.`);
  }

  const now = typeof context.now === "number" ? context.now : Date.now();
  const random = typeof context.random === "function" ? context.random : Math.random;

  const deckCount = getDeckCount(inputPlayers.length);
  const deck = shuffle(createDeck(deckCount), random);

  const turnOrder = inputPlayers.map((p) => p.id);
  const players = {};
  for (const p of inputPlayers) {
    players[p.id] = {
      id: p.id,
      nickname: p.nickname,
      connected: p.connected !== false,
      hand: [],
      status: "active",
      finishRank: null,
    };
  }

  let dealIndex = 0;
  for (let round = 0; round < BLUFF_CONFIG.STARTING_HAND_SIZE; round += 1) {
    for (let i = 0; i < turnOrder.length; i += 1) {
      players[turnOrder[i]].hand.push(deck[dealIndex]);
      dealIndex += 1;
    }
  }
  for (const id of turnOrder) {
    players[id].hand = sortHand(players[id].hand);
  }

  const rawStart = Number(random());
  const safeStart = Number.isFinite(rawStart) ? Math.min(Math.max(rawStart, 0), 0.999999999) : 0;
  const startingTurnIndex = Math.floor(safeStart * turnOrder.length);

  return {
    phase: "playing", // "playing" | "bluff_window" | "reveal" | "finished"
    deckCount,
    turnOrder,
    players,
    pile: [],
    discardPile: [],
    currentTurnIndex: startingTurnIndex,
    currentRankIndex: 0,
    turnStartedAt: now,
    turnDeadlineAt: now + BLUFF_CONFIG.TURN_DURATION_MS,
    bluffWindowEndsAt: null,
    lastPlay: null,
    reveal: null,
    nextTurnAfterReveal: null,
    rankings: [],
    eventSeq: 0,
    lastAction: null,
  };
}

function executePlay(state, player, cardIds, claimedRankIndex, at, autoPlayed = false) {
  // Check if turn came back around to the same player who made the last play.
  const isReturningLeader = Boolean(
    state.lastPlay
    && state.lastPlay.canCallBluff
    && state.lastPlay.playerId === player.id,
  );

  // Confirm any other player's pending win before this new play closes the previous bluff window.
  confirmPendingWins(state, at);
  if (finalizeGameIfOneLeft(state, at)) {
    return state;
  }

  const uniqueIds = Array.from(new Set(cardIds));
  if (uniqueIds.length !== cardIds.length) {
    throw new Error("Duplicate card selected.");
  }
  if (uniqueIds.length < BLUFF_CONFIG.MIN_PLAY_CARDS || uniqueIds.length > BLUFF_CONFIG.MAX_PLAY_CARDS) {
    throw new Error("You must play 1 to 4 cards.");
  }

  let rankIndex = state.currentRankIndex;
  if (claimedRankIndex !== undefined && claimedRankIndex !== null) {
    if (!Number.isInteger(claimedRankIndex) || claimedRankIndex < 0 || claimedRankIndex >= RANKS.length) {
      throw new Error("Invalid claimed rank.");
    }
    rankIndex = claimedRankIndex;
  }

  const handById = new Map(player.hand.map((c) => [c.id, c]));
  const playedCards = [];
  for (const id of uniqueIds) {
    const card = handById.get(id);
    if (!card) throw new Error("Selected card is not in your hand.");
    playedCards.push(card);
  }

  const selectedSet = new Set(uniqueIds);
  player.hand = player.hand.filter((c) => !selectedSet.has(c.id));

  for (const card of playedCards) {
    state.pile.push(card);
  }

  if (player.hand.length === 0) {
    player.status = "pending_win";
  }

  const playSeq = bumpSeq(state);
  state.lastPlay = {
    playSeq,
    playerId: player.id,
    nickname: player.nickname,
    rankIndex,
    count: playedCards.length,
    cards: playedCards,
    autoPlayed,
    canCallBluff: true,
    isFinalRoundPlay: isReturningLeader,
  };

  state.lastAction = {
    seq: playSeq,
    type: autoPlayed ? "auto_play" : "play",
    playerId: player.id,
    count: playedCards.length,
    rankIndex,
    at,
  };

  state.currentRankIndex = (rankIndex + 1) % RANKS.length;

  if (isReturningLeader) {
    // Rule 1: Do NOT pass the turn to another player.
    // Open a bluff-only window; if nobody calls, cards are set aside face down with NO reveal.
    state.phase = "bluff_window";
    state.bluffWindowEndsAt = at + BLUFF_CONFIG.BLUFF_WINDOW_MS;
    state.turnStartedAt = at;
    state.turnDeadlineAt = state.bluffWindowEndsAt;
  } else {
    state.currentTurnIndex = findNextActiveIndex(state, state.currentTurnIndex);
    state.turnStartedAt = at;
    state.turnDeadlineAt = at + BLUFF_CONFIG.TURN_DURATION_MS;
  }

  return state;
}

function executePass(state, player, at) {
  // Rule 1: If the turn returned to the player who made the last play and they skip,
  // set the cards aside face down (no reveal) and start a fresh new turn from the same player!
  if (state.lastPlay && state.lastPlay.playerId === player.id) {
    setPileAside(state, player.id, at, "set_aside");
    return state;
  }

  // Regular pass: check if skipping passes over a pending winner who made the last play
  // (e.g., 2-player game where A plays their last card and B skips, or 3+ players all skip around A).
  const nextActiveIdx = findNextActiveIndex(state, state.currentTurnIndex);
  if (state.lastPlay && state.lastPlay.canCallBluff) {
    const leaderId = state.lastPlay.playerId;
    const leader = state.players[leaderId];
    if (leader && leader.status === "pending_win") {
      const len = state.turnOrder.length;
      let passedOverLeader = false;
      for (let step = 1; step <= len; step += 1) {
        const idx = (state.currentTurnIndex + step) % len;
        if (state.turnOrder[idx] === leaderId) {
          passedOverLeader = true;
          break;
        }
        if (idx === nextActiveIdx) break;
      }
      if (passedOverLeader) {
        setPileAside(state, leaderId, at, "set_aside");
        return state;
      }
    }
  }

  // Do NOT close lastPlay.canCallBluff so others can still call Bluff!
  const seq = bumpSeq(state);
  state.lastAction = {
    seq,
    type: "pass",
    playerId: player.id,
    nickname: player.nickname,
    at,
  };

  state.currentTurnIndex = nextActiveIdx;
  state.turnStartedAt = at;
  state.turnDeadlineAt = at + BLUFF_CONFIG.TURN_DURATION_MS;
  return state;
}

function executeCallBluff(state, caller, at) {
  if (!state.lastPlay || !state.lastPlay.canCallBluff) {
    throw new Error("There is no play to call Bluff on right now.");
  }
  if (state.lastPlay.playerId === caller.id) {
    throw new Error("You cannot call Bluff on your own play.");
  }
  if (caller.status === "won") {
    throw new Error("Spectators cannot call Bluff.");
  }
  if (caller.status === "left") {
    throw new Error("You are no longer in this game.");
  }

  const playedBy = state.players[state.lastPlay.playerId];
  const claimedRankIndex = state.lastPlay.rankIndex;
  const revealedCards = state.lastPlay.cards.slice();

  const wasBluff = revealedCards.some((card) => card.rankIndex !== claimedRankIndex);
  const loser = wasBluff ? playedBy : caller;
  const pileCount = state.pile.length;

  if (loser && loser.status !== "left") {
    loser.hand = sortHand(loser.hand.concat(state.pile));
    if (loser.status === "pending_win") {
      loser.status = "active";
    }
  }
  state.pile = [];
  state.lastPlay.canCallBluff = false;
  state.bluffWindowEndsAt = null;

  confirmPendingWins(state, at);

  // Rules 1 & 2: Whoever wins the Bluff call gets the next turn!
  // - If player A lied and player B called Bluff correctly -> B's turn.
  // - If player A told the truth and player B called Bluff wrongly -> A's turn again (or next active if A won).
  const turnWinner = wasBluff ? caller : playedBy;
  const winnerIdx = turnWinner ? state.turnOrder.indexOf(turnWinner.id) : -1;
  const nextIndex = (() => {
    if (winnerIdx >= 0 && turnWinner && turnWinner.status === "active" && turnWinner.hand.length > 0) {
      return winnerIdx;
    }
    return findNextActiveIndex(state, winnerIdx >= 0 ? winnerIdx : state.currentTurnIndex);
  })();

  state.nextTurnAfterReveal = {
    currentTurnIndex: nextIndex,
    currentRankIndex: state.currentRankIndex,
  };

  const revealSeq = bumpSeq(state);
  state.reveal = {
    revealSeq,
    callerId: caller.id,
    callerNickname: caller.nickname,
    playedById: playedBy ? playedBy.id : state.lastPlay.playerId,
    playedByNickname: playedBy ? playedBy.nickname : state.lastPlay.nickname,
    claimedRankIndex,
    cards: revealedCards,
    wasBluff,
    loserId: loser ? loser.id : null,
    loserNickname: loser ? loser.nickname : "Player",
    pileCount,
    at,
    endsAt: at + BLUFF_CONFIG.REVEAL_DURATION_MS,
  };

  state.phase = "reveal";
  state.lastAction = {
    seq: revealSeq,
    type: "bluff_called",
    playerId: caller.id,
    targetId: loser ? loser.id : null,
    wasBluff,
    count: pileCount,
    rankIndex: claimedRankIndex,
    at,
  };

  return state;
}

export function reduce(currentState, event, context = {}) {
  if (!currentState) throw new Error("Game state is missing.");
  if (!event || typeof event !== "object") throw new Error("Invalid game event.");

  const state = cloneState(currentState);
  const now = typeof context.now === "number" ? context.now : Date.now();
  syncConnections(state, context.players);

  const actor = state.players[event.from];
  if (!actor) throw new Error("Player is not in this game.");

  if (state.phase === "finished") {
    throw new Error("The game has already ended.");
  }

  // Anyone (except the player who played, spectators, or players who left) can call Bluff
  // during either "playing" or "bluff_window" — even if it is not their turn!
  if (event.name === BLUFF_EVENTS.CALL_BLUFF) {
    if (state.phase !== "playing" && state.phase !== "bluff_window") {
      throw new Error("Cannot call Bluff right now.");
    }
    executeCallBluff(state, actor, now);
    return { state, effects: [] };
  }

  if (event.name === BLUFF_EVENTS.PASS) {
    if (state.phase !== "playing") {
      throw new Error("You cannot skip right now.");
    }
    const turnPlayerId = state.turnOrder[state.currentTurnIndex];
    if (event.from !== turnPlayerId) {
      throw new Error("It is not your turn.");
    }
    if (actor.status !== "active" || actor.hand.length === 0) {
      throw new Error("You cannot skip right now.");
    }
    executePass(state, actor, now);
    return { state, effects: [] };
  }

  if (event.name === BLUFF_EVENTS.PLAY) {
    if (state.phase !== "playing") {
      throw new Error(state.phase === "bluff_window"
        ? "Waiting to see if anyone calls Bluff."
        : "Wait for the reveal to finish before playing.");
    }
    const turnPlayerId = state.turnOrder[state.currentTurnIndex];
    if (event.from !== turnPlayerId) {
      throw new Error("It is not your turn.");
    }
    if (actor.status !== "active" || actor.hand.length === 0) {
      throw new Error("You cannot play right now.");
    }
    const cardIds = event.data && Array.isArray(event.data.cardIds) ? event.data.cardIds : null;
    if (!cardIds) throw new Error("Select 1 to 4 cards to play.");
    const claimedRankIndex = event.data && event.data.claimedRankIndex !== undefined
      ? event.data.claimedRankIndex
      : undefined;
    executePlay(state, actor, cardIds, claimedRankIndex, now, false);
    return { state, effects: [] };
  }

  throw new Error(`Unknown Bluff event: ${event.name}`);
}

export function tick(currentState, context = {}) {
  if (!currentState || currentState.phase === "finished") return null;

  const now = typeof context.now === "number" ? context.now : Date.now();
  const random = typeof context.random === "function" ? context.random : Math.random;
  const state = cloneState(currentState);
  syncConnections(state, context.players);

  if (state.phase === "bluff_window") {
    if (state.bluffWindowEndsAt && now >= state.bluffWindowEndsAt) {
      const leaderId = state.lastPlay ? state.lastPlay.playerId : state.turnOrder[state.currentTurnIndex];
      setPileAside(state, leaderId, now, "set_aside");
      return { state, changed: true };
    }
    return null;
  }

  if (state.phase === "reveal") {
    if (state.reveal && now >= state.reveal.endsAt) {
      const done = finalizeGameIfOneLeft(state, now);
      if (!done) {
        state.phase = "playing";
        if (state.nextTurnAfterReveal) {
          state.currentTurnIndex = state.nextTurnAfterReveal.currentTurnIndex;
          state.currentRankIndex = state.nextTurnAfterReveal.currentRankIndex;
        }
        const current = state.players[state.turnOrder[state.currentTurnIndex]];
        if (!current || current.status !== "active" || current.hand.length === 0) {
          state.currentTurnIndex = findNextActiveIndex(state, state.currentTurnIndex);
        }
        state.lastAction = {
          seq: bumpSeq(state),
          type: "pickup",
          playerId: state.reveal.loserId,
          count: state.reveal.pileCount,
          at: now,
        };
        state.reveal = null;
        state.nextTurnAfterReveal = null;
        state.turnStartedAt = now;
        state.turnDeadlineAt = now + BLUFF_CONFIG.TURN_DURATION_MS;
      }
      return { state, changed: true };
    }
    return null;
  }

  if (state.phase === "playing") {
    const turnPlayer = state.players[state.turnOrder[state.currentTurnIndex]];
    if (!turnPlayer || turnPlayer.status !== "active" || turnPlayer.hand.length === 0) {
      confirmPendingWins(state, now);
      if (!finalizeGameIfOneLeft(state, now)) {
        state.currentTurnIndex = findNextActiveIndex(state, state.currentTurnIndex);
        state.turnStartedAt = now;
        state.turnDeadlineAt = now + BLUFF_CONFIG.TURN_DURATION_MS;
      }
      return { state, changed: true };
    }

    const timedOut = now >= state.turnDeadlineAt;
    const disconnectedSkip = !turnPlayer.connected
      && now >= state.turnStartedAt + BLUFF_CONFIG.DISCONNECT_SKIP_MS;

    if (timedOut || disconnectedSkip) {
      const raw = typeof random === "function" ? Number(random()) : 0;
      const safe = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 0.999999999) : 0;
      const pickIndex = Math.floor(safe * turnPlayer.hand.length);
      const picked = turnPlayer.hand[pickIndex];
      executePlay(state, turnPlayer, [picked.id], state.currentRankIndex, now, true);
      return { state, changed: true };
    }
  }

  return null;
}

export function onPlayerLeave(currentState, playerId, context = {}) {
  if (!currentState) return null;
  const now = typeof context.now === "number" ? context.now : Date.now();
  const state = cloneState(currentState);
  const player = state.players[playerId];
  if (!player || player.status === "left") return null;

  const wasTurn = state.turnOrder[state.currentTurnIndex] === playerId;
  const hadWon = player.status === "won";

  if (!hadWon) {
    player.status = "left";
    player.connected = false;
    player.hand = [];
    if (state.lastPlay && state.lastPlay.playerId === playerId) {
      state.lastPlay.canCallBluff = false;
    }
    state.rankings.push({
      playerId: player.id,
      nickname: player.nickname,
      rank: state.turnOrder.length,
      reason: "left",
    });
  } else {
    player.connected = false;
  }

  if (state.phase === "playing" || state.phase === "reveal" || state.phase === "bluff_window") {
    if (!finalizeGameIfOneLeft(state, now) && wasTurn) {
      state.currentTurnIndex = findNextActiveIndex(state, state.currentTurnIndex);
      state.turnStartedAt = now;
      state.turnDeadlineAt = now + BLUFF_CONFIG.TURN_DURATION_MS;
    }
  }

  return { state, changed: true };
}

export function getPublicState(state, viewerId) {
  if (!state) return null;

  const viewer = state.players[viewerId];
  // Rule 4: Players who have finished ("won") enter spectator mode and can see everyone's cards.
  const spectatorMode = Boolean(viewer && viewer.status === "won");

  const players = state.turnOrder.map((id) => {
    const p = state.players[id];
    const base = {
      id: p.id,
      nickname: p.nickname,
      connected: p.connected,
      cardCount: p.hand.length,
      status: p.status,
      finishRank: p.finishRank,
    };
    if (spectatorMode) {
      base.hand = sortHand(p.hand).map((c) => ({ id: c.id, rankIndex: c.rankIndex, suit: c.suit }));
    }
    return base;
  });

  const currentTurnPlayerId = state.phase === "playing"
    ? state.turnOrder[state.currentTurnIndex]
    : null;

  const lastPlay = state.lastPlay
    ? {
      playSeq: state.lastPlay.playSeq,
      playerId: state.lastPlay.playerId,
      nickname: state.lastPlay.nickname,
      rankIndex: state.lastPlay.rankIndex,
      count: state.lastPlay.count,
      autoPlayed: Boolean(state.lastPlay.autoPlayed),
      canCallBluff: Boolean(state.lastPlay.canCallBluff),
      isFinalRoundPlay: Boolean(state.lastPlay.isFinalRoundPlay),
    }
    : null;

  const reveal = state.phase === "reveal" && state.reveal
    ? {
      revealSeq: state.reveal.revealSeq,
      callerId: state.reveal.callerId,
      callerNickname: state.reveal.callerNickname,
      playedById: state.reveal.playedById,
      playedByNickname: state.reveal.playedByNickname,
      claimedRankIndex: state.reveal.claimedRankIndex,
      cards: state.reveal.cards.map((c) => ({ id: c.id, rankIndex: c.rankIndex, suit: c.suit })),
      wasBluff: state.reveal.wasBluff,
      loserId: state.reveal.loserId,
      loserNickname: state.reveal.loserNickname,
      pileCount: state.reveal.pileCount,
      at: state.reveal.at,
      endsAt: state.reveal.endsAt,
    }
    : null;

  const myHand = viewer
    ? sortHand(viewer.hand).map((c) => ({ id: c.id, rankIndex: c.rankIndex, suit: c.suit }))
    : [];

  return {
    phase: state.phase,
    deckCount: state.deckCount,
    spectatorMode,
    players,
    pileCount: state.pile.length,
    discardCount: Array.isArray(state.discardPile) ? state.discardPile.length : 0,
    currentTurnPlayerId,
    currentRankIndex: state.currentRankIndex,
    turnStartedAt: state.turnStartedAt,
    turnDeadlineAt: state.turnDeadlineAt,
    bluffWindowEndsAt: state.bluffWindowEndsAt || null,
    lastPlay,
    reveal,
    rankings: state.rankings.map((r) => ({ ...r })),
    myHand,
    lastAction: state.lastAction ? { ...state.lastAction } : null,
  };
}
