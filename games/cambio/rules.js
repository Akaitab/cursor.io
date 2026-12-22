// Pure, portable rules for Cambio (Cabo).
// Zero DOM, Node-only, network, or storage code.
//
// Goal: finish with the LOWEST total card value.
// Card values:
//   Joker = -1, Red King (H/D) = 0, A = 1, 2-10 = face value,
//   J/Q = 10, Black King (S/C) = 13.
// Powers (only when a drawn card from the draw pile is discarded directly):
//   10 = Peek one opponent's card
//   J  = Blind swap 1 of your cards with 1 opponent card
//   Q  = Peek one of your own cards
//   K  = Discard one of your own cards
//   All other cards (A, 2-9, Joker) have no power.

export const CAMBIO_CONFIG = Object.freeze({
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 16,
  INITIAL_CARDS: 4,
  INITIAL_PEEK_SLOTS: Object.freeze([2, 3]),
  POWER_PEEK_MS: 3_500,
});

export const CAMBIO_EVENTS = Object.freeze({
  READY_PEEK: "ready_peek",
  DRAW: "draw",
  SWAP: "swap",
  DISCARD: "discard",
  CALL_CAMBIO: "call_cambio",
  POWER_PEEK_SELF: "power_peek_self",
  POWER_PEEK_OTHER: "power_peek_other",
  POWER_BLIND_SWAP: "power_blind_swap",
  POWER_DISCARD_SELF: "power_discard_self",
  POWER_SKIP: "power_skip",
  STICK: "stick",
});

const SUITS = ["S", "H", "D", "C"];
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

function randomInt(max, random = Math.random) {
  const raw = typeof random === "function" ? Number(random()) : 0;
  const safe = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 0.999999999) : 0;
  return Math.floor(safe * max);
}

function shuffle(items, random = Math.random) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1, random);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function cardValue(card) {
  if (!card) return 0;
  if (card.rank === "JK") return -1;
  if (card.rank === "A") return 1;
  if (card.rank === "J" || card.rank === "Q") return 10;
  if (card.rank === "K") return (card.suit === "H" || card.suit === "D") ? 0 : 13;
  const n = Number(card.rank);
  return Number.isFinite(n) ? n : 0;
}

export function getDeckCount(playerCount) {
  return Math.max(2, Math.ceil(playerCount / 2));
}

export function createDeck(deckCount) {
  const deck = [];
  let seq = 1;
  for (let d = 0; d < deckCount; d += 1) {
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        deck.push({ id: `c${seq}`, rank, suit });
        seq += 1;
      }
    }
    // 2 Jokers per deck (-1 point each)
    deck.push({ id: `c${seq}`, rank: "JK", suit: "R" });
    seq += 1;
    deck.push({ id: `c${seq}`, rank: "JK", suit: "B" });
    seq += 1;
  }
  return deck;
}

function powerForCard(card) {
  if (!card) return null;
  if (card.rank === "10") return "peek_other";
  if (card.rank === "J") return "blind_swap";
  if (card.rank === "Q") return "peek_self";
  if (card.rank === "K") return "discard_self";
  return null;
}

function drawFromDeck(state, random) {
  if (state.drawPile.length === 0) {
    if (state.discardPile.length <= 1) return null;
    const top = state.discardPile.pop();
    state.drawPile = shuffle(state.discardPile, random);
    state.discardPile = [top];
  }
  return state.drawPile.pop() || null;
}

function playerScore(player) {
  let total = 0;
  for (const c of player.cards) total += cardValue(c);
  return total;
}

function buildRankings(state) {
  const scored = state.players.map((p) => ({
    playerId: p.id,
    nickname: p.nickname,
    score: playerScore(p),
    calledCambio: p.id === state.cambioCallerId,
  }));
  scored.sort((a, b) => a.score - b.score);
  return scored.map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
  }));
}

function bumpSeq(state) {
  state.eventSeq = (state.eventSeq || 0) + 1;
  return state.eventSeq;
}

function advanceTurn(state, now) {
  state.drawnCard = null;
  state.drawnSource = null;
  state.pendingPower = null;
  state.turnStage = "draw"; // "draw" | "act" | "power"

  const activeCount = state.players.filter((p) => !p.left).length;
  if (activeCount < 2) {
    state.phase = "finished";
    state.rankings = buildRankings(state);
    state.lastAction = { seq: bumpSeq(state), text: "Game ended.", at: now };
    return;
  }

  let next = state.turnIndex;
  for (let i = 0; i < state.players.length; i += 1) {
    next = (next + 1) % state.players.length;
    if (!state.players[next].left) break;
  }

  // If Cambio was called and we rotated back to the caller, finish the game!
  if (state.cambioCallerId && state.players[next].id === state.cambioCallerId) {
    state.phase = "finished";
    state.rankings = buildRankings(state);
    state.lastAction = {
      seq: bumpSeq(state),
      text: "Cambio round complete! Cards revealed.",
      at: now,
    };
    return;
  }

  state.turnIndex = next;
}

export function createInitialState(context = {}) {
  const inputPlayers = Array.isArray(context.players) ? context.players : [];
  if (inputPlayers.length < CAMBIO_CONFIG.MIN_PLAYERS || inputPlayers.length > CAMBIO_CONFIG.MAX_PLAYERS) {
    throw new Error(`Cambio requires ${CAMBIO_CONFIG.MIN_PLAYERS} to ${CAMBIO_CONFIG.MAX_PLAYERS} players.`);
  }

  const now = typeof context.now === "number" ? context.now : Date.now();
  const random = typeof context.random === "function" ? context.random : Math.random;

  const deckCount = getDeckCount(inputPlayers.length);
  const drawPile = shuffle(createDeck(deckCount), random);

  const players = inputPlayers.map((p) => {
    const cards = [];
    for (let i = 0; i < CAMBIO_CONFIG.INITIAL_CARDS; i += 1) {
      cards.push(drawPile.pop());
    }
    return {
      id: p.id,
      nickname: p.nickname,
      connected: p.connected !== false,
      left: false,
      peekReady: false,
      cards,
    };
  });

  const firstDiscard = drawPile.pop();
  const turnIndex = randomInt(players.length, random);

  return {
    phase: "peek", // "peek" | "playing" | "finished"
    deckCount,
    drawPile,
    discardPile: firstDiscard ? [firstDiscard] : [],
    players,
    turnIndex,
    turnStage: "draw", // "draw" | "act" | "power"
    drawnCard: null,
    drawnSource: null, // "draw" | "discard"
    pendingPower: null, // "peek_self" | "peek_other" | "blind_swap" | "king_peek_swap"
    cambioCallerId: null,
    // Ephemeral private peek reveal: { viewerId, targetPlayerId, slotIndex, card, expiresAt }
    lastPeek: null,
    rankings: [],
    eventSeq: 1,
    lastAction: { seq: 1, text: "Look at your bottom 2 cards, then tap Ready!", at: now },
  };
}

export function reduce(currentState, event, context = {}) {
  if (!currentState) throw new Error("Game state is missing.");
  if (!event || typeof event !== "object") throw new Error("Invalid game event.");

  const state = cloneState(currentState);
  const now = typeof context.now === "number" ? context.now : Date.now();
  const random = typeof context.random === "function" ? context.random : Math.random;

  const actor = state.players.find((p) => p.id === event.from);
  if (!actor || actor.left) throw new Error("Player is not in this game.");
  if (state.phase === "finished") throw new Error("The game has already ended.");

  if (state.phase === "peek") {
    if (event.name === CAMBIO_EVENTS.READY_PEEK) {
      actor.peekReady = true;
      const allReady = state.players.filter((p) => !p.left).every((p) => p.peekReady);
      if (allReady) {
        state.phase = "playing";
        state.lastAction = {
          seq: bumpSeq(state),
          text: `${state.players[state.turnIndex].nickname} starts!`,
          at: now,
        };
      }
      return { state, effects: [] };
    }
    throw new Error("Wait for all players to finish peeking.");
  }

  // Stick / Snap is allowed by ANY player during playing phase when a discard card exists
  if (event.name === CAMBIO_EVENTS.STICK) {
    const topDiscard = state.discardPile[state.discardPile.length - 1];
    if (!topDiscard) throw new Error("No card on the discard pile.");
    const slotIndex = Number(event.data && event.data.slotIndex);
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= actor.cards.length) {
      throw new Error("Choose one of your cards.");
    }
    const card = actor.cards[slotIndex];
    if (card.rank === topDiscard.rank) {
      actor.cards.splice(slotIndex, 1);
      state.discardPile.push(card);
      state.lastAction = {
        seq: bumpSeq(state),
        text: `${actor.nickname} stuck a matching ${card.rank}!`,
        at: now,
      };
    } else {
      const penalty = drawFromDeck(state, random);
      if (penalty) actor.cards.push(penalty);
      state.lastAction = {
        seq: bumpSeq(state),
        text: `${actor.nickname} missed a Stick and drew a penalty card!`,
        at: now,
      };
    }
    return { state, effects: [] };
  }

  const currentPlayer = state.players[state.turnIndex];
  if (!currentPlayer || currentPlayer.id !== actor.id) {
    throw new Error("It is not your turn.");
  }

  if (event.name === CAMBIO_EVENTS.CALL_CAMBIO) {
    if (state.turnStage !== "draw") throw new Error("Call Cambio before drawing a card.");
    if (state.cambioCallerId) throw new Error("Cambio was already called.");
    state.cambioCallerId = actor.id;
    state.lastAction = {
      seq: bumpSeq(state),
      text: `${actor.nickname} called CAMBIO! Final round!`,
      at: now,
    };
    advanceTurn(state, now);
    return { state, effects: [] };
  }

  if (event.name === CAMBIO_EVENTS.DRAW) {
    if (state.turnStage !== "draw") throw new Error("You already drew a card.");
    const source = event.data && event.data.source === "discard" ? "discard" : "draw";
    let card = null;
    if (source === "discard") {
      if (state.discardPile.length === 0) throw new Error("Discard pile is empty.");
      card = state.discardPile.pop();
    } else {
      card = drawFromDeck(state, random);
      if (!card) throw new Error("No cards left to draw.");
    }
    state.drawnCard = card;
    state.drawnSource = source;
    state.turnStage = "act";
    state.lastAction = {
      seq: bumpSeq(state),
      text: `${actor.nickname} drew from the ${source === "discard" ? "discard pile" : "deck"}.`,
      at: now,
    };
    return { state, effects: [] };
  }

  if (event.name === CAMBIO_EVENTS.SWAP) {
    if (state.turnStage !== "act" || !state.drawnCard) throw new Error("Draw a card first.");
    const slotIndex = Number(event.data && event.data.slotIndex);
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= actor.cards.length) {
      throw new Error("Choose one of your cards to swap.");
    }
    const oldCard = actor.cards[slotIndex];
    actor.cards[slotIndex] = state.drawnCard;
    state.discardPile.push(oldCard);
    state.lastAction = {
      seq: bumpSeq(state),
      text: `${actor.nickname} swapped a card.`,
      at: now,
    };
    advanceTurn(state, now);
    return { state, effects: [] };
  }

  if (event.name === CAMBIO_EVENTS.DISCARD) {
    if (state.turnStage !== "act" || !state.drawnCard) throw new Error("Draw a card first.");
    if (state.drawnSource === "discard") throw new Error("You must swap a card taken from the discard pile.");
    const card = state.drawnCard;
    state.discardPile.push(card);
    state.drawnCard = null;
    state.drawnSource = null;

    const power = powerForCard(card);
    if (power) {
      state.turnStage = "power";
      state.pendingPower = power;
      state.lastAction = {
        seq: bumpSeq(state),
        text: `${actor.nickname} discarded ${card.rank} (Power!).`,
        at: now,
      };
      return { state, effects: [] };
    }

    state.lastAction = {
      seq: bumpSeq(state),
      text: `${actor.nickname} discarded ${card.rank}.`,
      at: now,
    };
    advanceTurn(state, now);
    return { state, effects: [] };
  }

  if (state.turnStage === "power") {
    if (event.name === CAMBIO_EVENTS.POWER_SKIP) {
      state.lastAction = { seq: bumpSeq(state), text: `${actor.nickname} skipped their card power.`, at: now };
      advanceTurn(state, now);
      return { state, effects: [] };
    }

    if (event.name === CAMBIO_EVENTS.POWER_PEEK_SELF) {
      if (state.pendingPower !== "peek_self") throw new Error("You cannot peek your own card right now.");
      const slotIndex = Number(event.data && event.data.slotIndex);
      if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= actor.cards.length) {
        throw new Error("Choose one of your cards.");
      }
      state.lastPeek = {
        viewerId: actor.id,
        targetPlayerId: actor.id,
        slotIndex,
        card: actor.cards[slotIndex],
        expiresAt: now + CAMBIO_CONFIG.POWER_PEEK_MS,
      };
      state.lastAction = { seq: bumpSeq(state), text: `${actor.nickname} peeked at one of their cards.`, at: now };
      advanceTurn(state, now);
      return { state, effects: [] };
    }

    if (event.name === CAMBIO_EVENTS.POWER_DISCARD_SELF) {
      if (state.pendingPower !== "discard_self") throw new Error("You cannot discard one of your cards right now.");
      const slotIndex = Number(event.data && event.data.slotIndex);
      if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= actor.cards.length) {
        throw new Error("Choose one of your cards to discard.");
      }
      const removed = actor.cards.splice(slotIndex, 1)[0];
      state.discardPile.push(removed);
      state.lastAction = {
        seq: bumpSeq(state),
        text: `${actor.nickname} discarded one of their cards (${removed.rank})!`,
        at: now,
      };
      advanceTurn(state, now);
      return { state, effects: [] };
    }

    if (event.name === CAMBIO_EVENTS.POWER_PEEK_OTHER) {
      if (state.pendingPower !== "peek_other") {
        throw new Error("You cannot peek an opponent's card right now.");
      }
      const targetId = String((event.data && event.data.targetPlayerId) || "");
      const target = state.players.find((p) => p.id === targetId && !p.left && p.id !== actor.id);
      if (!target) throw new Error("Choose an opponent.");
      const slotIndex = Number(event.data && event.data.slotIndex);
      if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= target.cards.length) {
        throw new Error("Choose a valid opponent card.");
      }
      state.lastPeek = {
        viewerId: actor.id,
        targetPlayerId: target.id,
        slotIndex,
        card: target.cards[slotIndex],
        expiresAt: now + CAMBIO_CONFIG.POWER_PEEK_MS,
      };
      state.lastAction = { seq: bumpSeq(state), text: `${actor.nickname} peeked at ${target.nickname}'s card.`, at: now };
      advanceTurn(state, now);
      return { state, effects: [] };
    }

    if (event.name === CAMBIO_EVENTS.POWER_BLIND_SWAP) {
      if (state.pendingPower !== "blind_swap") throw new Error("You cannot swap cards right now.");
      const mySlot = Number(event.data && event.data.mySlotIndex);
      const targetId = String((event.data && event.data.targetPlayerId) || "");
      const targetSlot = Number(event.data && event.data.targetSlotIndex);
      const target = state.players.find((p) => p.id === targetId && !p.left && p.id !== actor.id);
      if (!target) throw new Error("Choose an opponent.");
      if (!Number.isInteger(mySlot) || mySlot < 0 || mySlot >= actor.cards.length) {
        throw new Error("Choose one of your cards.");
      }
      if (!Number.isInteger(targetSlot) || targetSlot < 0 || targetSlot >= target.cards.length) {
        throw new Error("Choose an opponent card.");
      }
      const temp = actor.cards[mySlot];
      actor.cards[mySlot] = target.cards[targetSlot];
      target.cards[targetSlot] = temp;
      state.lastAction = {
        seq: bumpSeq(state),
        text: `${actor.nickname} swapped a card with ${target.nickname}!`,
        at: now,
      };
      advanceTurn(state, now);
      return { state, effects: [] };
    }
  }

  throw new Error(`Invalid Cambio action: ${event.name}`);
}

export function tick(currentState, context = {}) {
  if (!currentState) return null;
  const now = typeof context.now === "number" ? context.now : Date.now();
  if (currentState.lastPeek && currentState.lastPeek.expiresAt && now >= currentState.lastPeek.expiresAt) {
    const state = cloneState(currentState);
    state.lastPeek = null;
    return { state, changed: true };
  }
  return null;
}

export function onPlayerLeave(currentState, playerId, context = {}) {
  if (!currentState) return null;
  const now = typeof context.now === "number" ? context.now : Date.now();
  const state = cloneState(currentState);
  const idx = state.players.findIndex((p) => p.id === playerId);
  if (idx < 0 || state.players[idx].left) return null;
  state.players[idx].left = true;
  state.players[idx].connected = false;
  const remaining = state.players.filter((p) => !p.left);
  if (remaining.length < 2 && state.phase !== "finished") {
    state.phase = "finished";
    state.rankings = buildRankings(state);
    state.lastAction = { seq: bumpSeq(state), text: "Not enough players left.", at: now };
    return { state, changed: true };
  }
  if (idx === state.turnIndex && state.phase === "playing") {
    advanceTurn(state, now);
  }
  return { state, changed: true };
}

// Hidden-information boundary:
// - During "peek": viewer sees ONLY their own bottom 2 cards (slots 2 & 3).
// - During "playing": viewer sees drawnCard ONLY if they are the current player.
// - During "playing": viewer sees lastPeek ONLY if viewerId === lastPeek.viewerId.
// - During "finished": all cards are revealed.
export function getPublicState(state, viewerId) {
  if (!state) return null;
  const finished = state.phase === "finished";
  const current = state.players[state.turnIndex];
  const isMyTurn = Boolean(current && current.id === viewerId && state.phase === "playing");
  const topDiscard = state.discardPile.length > 0 ? state.discardPile[state.discardPile.length - 1] : null;
  const activePeek = state.lastPeek && state.lastPeek.viewerId === viewerId ? state.lastPeek : null;

  return {
    phase: state.phase,
    deckCount: state.deckCount,
    drawPileCount: state.drawPile.length,
    topDiscard,
    playedPile: state.discardPile.slice(-14),
    turnPlayerId: current ? current.id : null,
    turnPlayerName: current ? current.nickname : "",
    isMyTurn,
    turnStage: state.turnStage,
    drawnCard: isMyTurn ? state.drawnCard : null,
    drawnSource: isMyTurn ? state.drawnSource : null,
    pendingPower: isMyTurn ? state.pendingPower : null,
    cambioCallerId: state.cambioCallerId,
    activePeek: activePeek
      ? { targetPlayerId: activePeek.targetPlayerId, slotIndex: activePeek.slotIndex, card: activePeek.card }
      : null,
    players: state.players.map((p) => {
      const isMe = p.id === viewerId;
      return {
        id: p.id,
        nickname: p.nickname,
        connected: p.connected,
        left: p.left,
        peekReady: p.peekReady,
        cardCount: p.cards.length,
        score: finished ? playerScore(p) : null,
        cards: p.cards.map((c, idx) => {
          if (finished) return c;
          if (state.phase === "peek" && isMe && CAMBIO_CONFIG.INITIAL_PEEK_SLOTS.includes(idx)) return c;
          if (activePeek && activePeek.targetPlayerId === p.id && activePeek.slotIndex === idx) return c;
          return null;
        }),
      };
    }),
    rankings: finished ? state.rankings : [],
    lastAction: state.lastAction ? { ...state.lastAction } : null,
  };
}
