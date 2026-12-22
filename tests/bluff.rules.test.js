import test from "node:test";
import assert from "node:assert/strict";

import {
  BLUFF_CONFIG,
  BLUFF_EVENTS,
  RANKS,
  getDeckCount,
  createInitialState,
  reduce,
  tick,
  getPublicState,
} from "../games/bluff/rules.js";
import { bluffGame } from "../games/bluff/index.js";
import { createRoomHost } from "../shared/room.js";
import {
  makeCreate,
  makeJoin,
  makeGameStart,
  makeGameEvent,
} from "../shared/protocol.js";

function makePlayers(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    nickname: `Player${i + 1}`,
    connected: true,
  }));
}

function fixedRandomSequence(values) {
  let i = 0;
  return () => {
    const v = values[i % values.length];
    i += 1;
    return v;
  };
}

test("deck scaling supplies enough decks for 10 cards per player", () => {
  for (const n of [2, 3, 4, 5]) assert.equal(getDeckCount(n), 1);
  for (const n of [6, 7, 8, 9, 10]) assert.equal(getDeckCount(n), 2);
  for (const n of [11, 12, 13, 14, 15]) assert.equal(getDeckCount(n), 3);
  assert.equal(getDeckCount(16), 4);
});

test("every player starts with exactly 10 cards", () => {
  for (const count of [2, 3, 5, 6, 10, 16]) {
    const s = createInitialState({ players: makePlayers(count), now: 0 });
    assert.deepEqual(
      s.turnOrder.map((id) => s.players[id].hand.length),
      Array(count).fill(10),
    );
  }
});

test("rejects invalid player counts", () => {
  assert.throws(() => createInitialState({ players: makePlayers(1) }));
  assert.throws(() => createInitialState({ players: makePlayers(17) }));
});

test("rank cycles A through K and wraps back to A", () => {
  let state = createInitialState({ players: makePlayers(3), now: 1000 });
  assert.equal(RANKS[state.currentRankIndex], "A");

  for (let i = 0; i < 14; i += 1) {
    const turnId = state.turnOrder[state.currentTurnIndex];
    const cardId = state.players[turnId].hand[0].id;
    const expectedNext = (i + 1) % 13;
    const out = reduce(state, { name: BLUFF_EVENTS.PLAY, from: turnId, data: { cardIds: [cardId] } }, { now: 1000 + i * 100 });
    state = out.state;
    assert.equal(state.currentRankIndex, expectedNext);
  }
  assert.equal(RANKS[state.currentRankIndex], "2");
});

test("validates turn order, hand ownership, and 1-4 card limits", () => {
  const state = createInitialState({ players: makePlayers(2), now: 0 });
  state.currentTurnIndex = 0;
  const p1 = state.players.p1;
  const p2 = state.players.p2;

  // Out of turn
  assert.throws(() => reduce(state, { name: BLUFF_EVENTS.PLAY, from: "p2", data: { cardIds: [p2.hand[0].id] } }));
  // 0 cards
  assert.throws(() => reduce(state, { name: BLUFF_EVENTS.PLAY, from: "p1", data: { cardIds: [] } }));
  // 5 cards
  assert.throws(() => reduce(state, { name: BLUFF_EVENTS.PLAY, from: "p1", data: { cardIds: p1.hand.slice(0, 5).map((c) => c.id) } }));
  // Duplicate card
  assert.throws(() => reduce(state, { name: BLUFF_EVENTS.PLAY, from: "p1", data: { cardIds: [p1.hand[0].id, p1.hand[0].id] } }));
  // Card not in hand
  assert.throws(() => reduce(state, { name: BLUFF_EVENTS.PLAY, from: "p1", data: { cardIds: [p2.hand[0].id] } }));
  // Bluff when no play yet
  assert.throws(() => reduce(state, { name: BLUFF_EVENTS.CALL_BLUFF, from: "p2", data: {} }));
});

test("truth resolution: caller picks up pile and nobody loses their turn", () => {
  const state = createInitialState({ players: makePlayers(3), now: 0 });
  state.currentTurnIndex = 0;
  // Give p1 a guaranteed Ace (rankIndex 0)
  const ace = { id: "test-ace", rankIndex: 0, suit: "S" };
  state.players.p1.hand = [ace, { id: "test-2", rankIndex: 1, suit: "H" }];
  state.players.p2.hand = [{ id: "test-3", rankIndex: 2, suit: "D" }, { id: "test-4", rankIndex: 3, suit: "C" }];
  state.players.p3.hand = [{ id: "test-5", rankIndex: 4, suit: "S" }];
  state.pile = [{ id: "pile-old", rankIndex: 12, suit: "C" }];

  // p1 plays Ace truthfully
  const afterPlay = reduce(state, { name: BLUFF_EVENTS.PLAY, from: "p1", data: { cardIds: ["test-ace"] } }, { now: 100 }).state;
  assert.equal(afterPlay.currentTurnIndex, 1); // p2's turn
  assert.equal(afterPlay.currentRankIndex, 1); // 2s next

  // Cannot call bluff on own play
  assert.throws(() => reduce(afterPlay, { name: BLUFF_EVENTS.CALL_BLUFF, from: "p1", data: {} }, { now: 200 }));

  // p2 calls bluff incorrectly
  const afterCall = reduce(afterPlay, { name: BLUFF_EVENTS.CALL_BLUFF, from: "p2", data: {} }, { now: 200 }).state;
  assert.equal(afterCall.phase, "reveal");
  assert.equal(afterCall.reveal.wasBluff, false);
  assert.equal(afterCall.reveal.loserId, "p2");
  assert.equal(afterCall.players.p2.hand.length, 4); // 2 + 2 pile cards
  assert.equal(afterCall.pile.length, 0);

  // After reveal ends, p1 (who told the truth) gets their turn again!
  const afterReveal = tick(afterCall, { now: 200 + BLUFF_CONFIG.REVEAL_DURATION_MS });
  assert.equal(afterReveal.state.phase, "playing");
  assert.equal(afterReveal.state.currentTurnIndex, 0);
  assert.equal(afterReveal.state.currentRankIndex, 1);
});

test("lie resolution: player who lied picks up pile and turn order continues", () => {
  const state = createInitialState({ players: makePlayers(3), now: 0 });
  state.currentTurnIndex = 0;
  state.players.p1.hand = [{ id: "lie-k", rankIndex: 12, suit: "S" }, { id: "keep-1", rankIndex: 5, suit: "H" }];
  state.players.p2.hand = [{ id: "p2-c1", rankIndex: 1, suit: "D" }];
  state.players.p3.hand = [{ id: "p3-c1", rankIndex: 2, suit: "C" }];
  state.pile = [];

  // p1 claims Ace with a King (lie)
  const afterPlay = reduce(state, { name: BLUFF_EVENTS.PLAY, from: "p1", data: { cardIds: ["lie-k"] } }, { now: 100 }).state;
  // p3 calls bluff correctly
  const afterCall = reduce(afterPlay, { name: BLUFF_EVENTS.CALL_BLUFF, from: "p3", data: {} }, { now: 200 }).state;
  assert.equal(afterCall.reveal.wasBluff, true);
  assert.equal(afterCall.reveal.loserId, "p1");
  assert.equal(afterCall.players.p1.hand.length, 2); // got the card back
  assert.equal(afterCall.players.p3.hand.length, 1);

  const afterReveal = tick(afterCall, { now: 200 + BLUFF_CONFIG.REVEAL_DURATION_MS });
  assert.equal(afterReveal.state.phase, "playing");
  assert.equal(afterReveal.state.currentTurnIndex, 2); // p3 (caller who caught the lie) gets the turn!
  assert.equal(afterReveal.state.currentRankIndex, 1);
});

test("win condition waits for bluff check; lied last play puts player back in game; last player loses", () => {
  const state = createInitialState({ players: makePlayers(2), now: 0 });
  state.currentTurnIndex = 0;
  state.players.p1.hand = [{ id: "last-lie", rankIndex: 12, suit: "S" }];
  state.players.p2.hand = [{ id: "p2-1", rankIndex: 1, suit: "H" }];
  state.pile = [];

  // p1 empties hand with a lie
  const s1 = reduce(state, { name: BLUFF_EVENTS.PLAY, from: "p1", data: { cardIds: ["last-lie"] } }, { now: 100 }).state;
  assert.equal(s1.players.p1.status, "pending_win");
  assert.equal(s1.phase, "playing");

  // p2 calls bluff -> p1 is caught and back in the game!
  const s2 = reduce(s1, { name: BLUFF_EVENTS.CALL_BLUFF, from: "p2", data: {} }, { now: 200 }).state;
  assert.equal(s2.players.p1.status, "active");
  assert.equal(s2.players.p1.hand.length, 1);

  // Now test truthful last play -> p1 wins #1 and p2 loses #2
  const winState = createInitialState({ players: makePlayers(2), now: 0 });
  winState.currentTurnIndex = 0;
  winState.players.p1.hand = [{ id: "last-ace", rankIndex: 0, suit: "S" }];
  winState.players.p2.hand = [{ id: "p2-1", rankIndex: 1, suit: "H" }];
  winState.pile = [];

  const w1 = reduce(winState, { name: BLUFF_EVENTS.PLAY, from: "p1", data: { cardIds: ["last-ace"] } }, { now: 100 }).state;
  const w2 = reduce(w1, { name: BLUFF_EVENTS.CALL_BLUFF, from: "p2", data: {} }, { now: 200 }).state;
  assert.equal(w2.players.p1.status, "won");
  assert.equal(w2.players.p1.finishRank, 1);

  const w3 = tick(w2, { now: 200 + BLUFF_CONFIG.REVEAL_DURATION_MS });
  assert.equal(w3.state.phase, "finished");
  assert.equal(w3.state.rankings.length, 2);
  assert.equal(w3.state.rankings[0].playerId, "p1");
  assert.equal(w3.state.rankings[0].reason, "won");
  assert.equal(w3.state.rankings[1].playerId, "p2");
  assert.equal(w3.state.rankings[1].reason, "lost");
});

test("hidden information is never leaked in getPublicState", () => {
  const state = createInitialState({ players: makePlayers(3), now: 0 });
  state.currentTurnIndex = 0;
  const p1Card = state.players.p1.hand[0].id;
  const afterPlay = reduce(state, { name: BLUFF_EVENTS.PLAY, from: "p1", data: { cardIds: [p1Card] } }, { now: 100 }).state;

  const viewForP2 = getPublicState(afterPlay, "p2");
  assert.equal("pile" in viewForP2, false);
  assert.equal("cards" in viewForP2.lastPlay, false);
  assert.equal(viewForP2.reveal, null);
  assert.equal(viewForP2.pileCount, 1);
  assert.equal(viewForP2.myHand.length, afterPlay.players.p2.hand.length);
  for (const p of viewForP2.players) {
    assert.equal("hand" in p, false);
    assert.equal(typeof p.cardCount, "number");
  }
  const serialized = JSON.stringify(viewForP2);
  assert.equal(serialized.includes(JSON.stringify(p1Card)), false);
});

test("turn timer auto-plays 1 card after 30s and disconnected player is auto-skipped", () => {
  const state = createInitialState({ players: makePlayers(2), now: 1000 });
  state.currentTurnIndex = 0;
  const beforeCount = state.players.p1.hand.length;

  assert.equal(tick(state, { now: 1000 + BLUFF_CONFIG.TURN_DURATION_MS - 1 }), null);
  const timed = tick(state, { now: 1000 + BLUFF_CONFIG.TURN_DURATION_MS, random: fixedRandomSequence([0]) });
  assert.ok(timed);
  assert.equal(timed.state.players.p1.hand.length, beforeCount - 1);
  assert.equal(timed.state.lastPlay.autoPlayed, true);
  assert.equal(timed.state.currentTurnIndex, 1);

  // Disconnect p2 -> auto-skip after DISCONNECT_SKIP_MS while keeping remaining cards
  const discCount = timed.state.players.p2.hand.length;
  const skipped = tick(timed.state, {
    now: timed.state.turnStartedAt + BLUFF_CONFIG.DISCONNECT_SKIP_MS,
    players: [
      { id: "p1", nickname: "Player1", connected: true },
      { id: "p2", nickname: "Player2", connected: false },
    ],
  });
  assert.ok(skipped);
  assert.equal(skipped.state.players.p2.hand.length, discCount - 1);
  assert.equal(skipped.state.currentTurnIndex, 0);
});

test("room integration starts Bluff and keeps each player's hand private", () => {
  const host = createRoomHost({ games: { [bluffGame.id]: bluffGame } });
  const createOut = host.handle("c1", makeCreate("Alice"));
  const welcome1 = createOut.deliveries[0].message;
  const code = welcome1.room.code;

  host.handle("c2", makeJoin(code, "Bob"));
  const startOut = host.handle("c1", makeGameStart("bluff"));

  const p1GameMsg = startOut.deliveries.find((d) => d.to === "c1" && d.message.type === "game:state");
  const p2GameMsg = startOut.deliveries.find((d) => d.to === "c2" && d.message.type === "game:state");
  assert.ok(p1GameMsg);
  assert.ok(p2GameMsg);

  const p1HandIds = new Set(p1GameMsg.message.game.state.myHand.map((c) => c.id));
  const p2HandIds = new Set(p2GameMsg.message.game.state.myHand.map((c) => c.id));
  assert.equal(p1HandIds.size, 10);
  assert.equal(p2HandIds.size, 10);
  for (const id of p1HandIds) {
    assert.equal(p2HandIds.has(id), false);
  }

  // Playing a card works for whichever player was randomly chosen to start first.
  const starterId = p1GameMsg.message.game.state.currentTurnPlayerId;
  const starterConn = starterId === welcome1.playerId ? "c1" : "c2";
  const starterMsg = starterConn === "c1" ? p1GameMsg : p2GameMsg;
  const otherConn = starterConn === "c1" ? "c2" : "c1";
  const firstCard = starterMsg.message.game.state.myHand[0].id;
  const playOut = host.handle(starterConn, makeGameEvent({ name: BLUFF_EVENTS.PLAY, data: { cardIds: [firstCard] } }));
  const updatedOther = playOut.deliveries.find((d) => d.to === otherConn && d.message.type === "game:state");
  assert.equal(updatedOther.message.game.state.pileCount, 1);
  assert.equal("cards" in updatedOther.message.game.state.lastPlay, false);
});


test("player can choose any claimed bluff rank", () => {
  const state = createInitialState({ players: makePlayers(2), now: 0 });
  state.currentTurnIndex = 0;
  state.players.p1.hand = [{ id: "card-k", rankIndex: 12, suit: "S" }, { id: "card-2", rankIndex: 1, suit: "H" }];
  const after = reduce(state, {
    name: BLUFF_EVENTS.PLAY,
    from: "p1",
    data: { cardIds: ["card-k"], claimedRankIndex: 12 },
  }, { now: 100 }).state;
  assert.equal(after.lastPlay.rankIndex, 12);

  // Calling bluff fails because it really is a King!
  const called = reduce(after, { name: BLUFF_EVENTS.CALL_BLUFF, from: "p2", data: {} }, { now: 200 }).state;
  assert.equal(called.reveal.wasBluff, false);
  assert.equal(called.reveal.loserId, "p2");
});

test("returning leader skip sets pile aside face down with no reveal and fresh turn", () => {
  const state = createInitialState({ players: makePlayers(3), now: 0 });
  state.currentTurnIndex = 0;
  const c1 = state.players.p1.hand[0].id;
  // p1 plays -> turn p2
  const s1 = reduce(state, { name: BLUFF_EVENTS.PLAY, from: "p1", data: { cardIds: [c1] } }, { now: 100 }).state;
  // p2 skips -> turn p3; p1's play can STILL be called Bluff by p3!
  const s2 = reduce(s1, { name: BLUFF_EVENTS.PASS, from: "p2", data: {} }, { now: 200 }).state;
  assert.equal(s2.currentTurnIndex, 2);
  assert.equal(s2.lastPlay.canCallBluff, true);
  // p3 skips -> turn returns to p1
  const s3 = reduce(s2, { name: BLUFF_EVENTS.PASS, from: "p3", data: {} }, { now: 300 }).state;
  assert.equal(s3.currentTurnIndex, 0);
  // p1 skips -> pile set aside face down, NO reveal, fresh turn still on p1!
  const s4 = reduce(s3, { name: BLUFF_EVENTS.PASS, from: "p1", data: {} }, { now: 400 }).state;
  assert.equal(s4.phase, "playing");
  assert.equal(s4.pile.length, 0);
  assert.equal(s4.discardPile.length, 1);
  assert.equal(s4.reveal, null);
  assert.equal(s4.currentTurnIndex, 0);
  assert.equal(s4.lastAction.type, "set_aside");
});

test("returning leader play opens bluff-only window without passing turn", () => {
  const state = createInitialState({ players: makePlayers(3), now: 0 });
  state.currentTurnIndex = 0;
  const [c1, c2] = state.players.p1.hand.map((c) => c.id);
  const s1 = reduce(state, { name: BLUFF_EVENTS.PLAY, from: "p1", data: { cardIds: [c1] } }, { now: 100 }).state;
  const s2 = reduce(s1, { name: BLUFF_EVENTS.PASS, from: "p2", data: {} }, { now: 200 }).state;
  const s3 = reduce(s2, { name: BLUFF_EVENTS.PASS, from: "p3", data: {} }, { now: 300 }).state;

  // p1 plays again -> enters bluff_window, turn does NOT pass
  const s4 = reduce(s3, { name: BLUFF_EVENTS.PLAY, from: "p1", data: { cardIds: [c2] } }, { now: 400 }).state;
  assert.equal(s4.phase, "bluff_window");
  assert.equal(s4.currentTurnIndex, 0);
  assert.throws(() => reduce(s4, { name: BLUFF_EVENTS.PLAY, from: "p2", data: { cardIds: [s4.players.p2.hand[0].id] } }, { now: 500 }));

  // Nobody calls -> after window expires, pile is set aside face down with NO reveal
  const after = tick(s4, { now: 400 + BLUFF_CONFIG.BLUFF_WINDOW_MS });
  assert.ok(after);
  assert.equal(after.state.phase, "playing");
  assert.equal(after.state.pile.length, 0);
  assert.equal(after.state.discardPile.length, 2);
  assert.equal(after.state.currentTurnIndex, 0);
});

test("3-player game keeps going when 1 finishes and winner becomes spectator seeing all hands", () => {
  const state = createInitialState({ players: makePlayers(3), now: 0 });
  state.currentTurnIndex = 0;
  state.players.p1.hand = [{ id: "win-ace", rankIndex: 0, suit: "S" }];
  state.players.p2.hand = [{ id: "p2-a", rankIndex: 1, suit: "H" }, { id: "p2-b", rankIndex: 2, suit: "D" }];
  state.players.p3.hand = [{ id: "p3-a", rankIndex: 3, suit: "C" }];

  // p1 plays last Ace truthfully; p2 plays next card -> confirms p1 win
  const s1 = reduce(state, { name: BLUFF_EVENTS.PLAY, from: "p1", data: { cardIds: ["win-ace"], claimedRankIndex: 0 } }, { now: 100 }).state;
  const s2 = reduce(s1, { name: BLUFF_EVENTS.PLAY, from: "p2", data: { cardIds: ["p2-a"], claimedRankIndex: 1 } }, { now: 200 }).state;

  // Match is NOT finished because 2 players still hold cards!
  assert.equal(s2.phase, "playing");
  assert.equal(s2.players.p1.status, "won");
  assert.equal(s2.players.p1.finishRank, 1);

  // Winner (p1) gets spectatorMode=true and sees everyone's real hands!
  const specView = getPublicState(s2, "p1");
  assert.equal(specView.spectatorMode, true);
  assert.equal(specView.players[1].hand.length, 1);
  assert.equal(specView.players[1].hand[0].id, "p2-b");
  assert.equal(specView.players[2].hand[0].id, "p3-a");

  // Active player (p2) still NEVER sees opponent hands!
  const activeView = getPublicState(s2, "p2");
  assert.equal(activeView.spectatorMode, false);
  assert.equal("hand" in activeView.players[2], false);

  // Spectator cannot call Bluff
  assert.throws(() => reduce(s2, { name: BLUFF_EVENTS.CALL_BLUFF, from: "p1", data: {} }, { now: 300 }));
});


test("starting player is chosen randomly from context.random", () => {
  const s0 = createInitialState({ players: makePlayers(4), now: 0, random: () => 0.0 });
  const s2 = createInitialState({ players: makePlayers(4), now: 0, random: () => 0.6 });
  const s3 = createInitialState({ players: makePlayers(4), now: 0, random: () => 0.99 });
  assert.equal(s0.currentTurnIndex, 0);
  assert.equal(s2.currentTurnIndex, 2);
  assert.equal(s3.currentTurnIndex, 3);
});


test("2-player game: when A plays their last card and B skips, A wins immediately", () => {
  const state = createInitialState({ players: makePlayers(2), now: 0 });
  state.currentTurnIndex = 0;
  state.players.p1.hand = [{ id: "last-card", rankIndex: 0, suit: "S" }];
  state.players.p2.hand = [{ id: "p2-1", rankIndex: 5, suit: "H" }];

  const afterPlay = reduce(state, { name: BLUFF_EVENTS.PLAY, from: "p1", data: { cardIds: ["last-card"] } }, { now: 100 }).state;
  assert.equal(afterPlay.players.p1.status, "pending_win");
  assert.equal(afterPlay.currentTurnIndex, 1);

  const afterSkip = reduce(afterPlay, { name: BLUFF_EVENTS.PASS, from: "p2", data: {} }, { now: 200 }).state;
  assert.equal(afterSkip.phase, "finished");
  assert.equal(afterSkip.players.p1.status, "won");
  assert.equal(afterSkip.players.p1.finishRank, 1);
  assert.equal(afterSkip.players.p2.status, "lost");
  assert.equal(afterSkip.players.p2.finishRank, 2);
});
