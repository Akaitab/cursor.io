import test from "node:test";
import assert from "node:assert/strict";

import {
  CAMBIO_CONFIG,
  CAMBIO_EVENTS,
  cardValue,
  createInitialState,
  reduce,
  tick,
  getPublicState,
} from "../games/cambio/rules.js";
import { cambioGame } from "../games/cambio/index.js";
import { createRoomHost } from "../shared/room.js";
import { makeCreate, makeJoin, makeGameStart, makeGameEvent } from "../shared/protocol.js";

function makePlayers(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    nickname: `Player${i + 1}`,
    connected: true,
  }));
}

test("card values follow classic Cambio scoring", () => {
  assert.equal(cardValue({ rank: "JK", suit: "R" }), -1);
  assert.equal(cardValue({ rank: "K", suit: "H" }), 0);
  assert.equal(cardValue({ rank: "K", suit: "D" }), 0);
  assert.equal(cardValue({ rank: "A", suit: "S" }), 1);
  assert.equal(cardValue({ rank: "7", suit: "C" }), 7);
  assert.equal(cardValue({ rank: "J", suit: "H" }), 10);
  assert.equal(cardValue({ rank: "Q", suit: "D" }), 10);
  assert.equal(cardValue({ rank: "K", suit: "S" }), 13);
  assert.equal(cardValue({ rank: "K", suit: "C" }), 13);
});

test("peek phase reveals ONLY viewer's bottom 2 cards and transitions when all ready", () => {
  let state = createInitialState({ players: makePlayers(3), now: 0 });
  assert.equal(state.phase, "peek");

  const v1 = getPublicState(state, "p1");
  const me = v1.players.find((p) => p.id === "p1");
  assert.equal(me.cards[0], null);
  assert.equal(me.cards[1], null);
  assert.ok(me.cards[2]);
  assert.ok(me.cards[3]);
  assert.ok(v1.players.find((p) => p.id === "p2").cards.every((c) => c === null));

  state = reduce(state, { name: CAMBIO_EVENTS.READY_PEEK, from: "p1" }).state;
  assert.equal(state.phase, "peek");
  state = reduce(state, { name: CAMBIO_EVENTS.READY_PEEK, from: "p2" }).state;
  assert.equal(state.phase, "peek");
  state = reduce(state, { name: CAMBIO_EVENTS.READY_PEEK, from: "p3" }).state;
  assert.equal(state.phase, "playing");
});

test("scaled decks (>=2), powers (10/J/Q/K), plain 7, and stick matching", () => {
  let state = createInitialState({ players: makePlayers(2), now: 0, random: () => 0 });
  assert.ok(state.deckCount >= 2);
  assert.ok(state.drawPile.length >= 90);
  state = reduce(state, { name: CAMBIO_EVENTS.READY_PEEK, from: "p1" }).state;
  state = reduce(state, { name: CAMBIO_EVENTS.READY_PEEK, from: "p2" }).state;
  const starter = state.players[state.turnIndex].id;
  const oppId = state.players.find((p) => p.id !== starter).id;

  // 7 is just a normal number card (no power)
  state.drawPile.push({ id: "test7", rank: "7", suit: "S" });
  state = reduce(state, { name: CAMBIO_EVENTS.DRAW, from: starter, data: { source: "draw" } }).state;
  state = reduce(state, { name: CAMBIO_EVENTS.DISCARD, from: starter }).state;
  assert.equal(state.turnStage, "draw");
  assert.equal(state.players[state.turnIndex].id, oppId);

  // Q = peek_self
  state.drawPile.push({ id: "testQ", rank: "Q", suit: "H" });
  state = reduce(state, { name: CAMBIO_EVENTS.DRAW, from: oppId, data: { source: "draw" } }).state;
  assert.equal(getPublicState(state, starter).drawnCard, null);
  state = reduce(state, { name: CAMBIO_EVENTS.DISCARD, from: oppId }).state;
  assert.equal(state.pendingPower, "peek_self");
  state = reduce(state, { name: CAMBIO_EVENTS.POWER_PEEK_SELF, from: oppId, data: { slotIndex: 0 } }, { now: 100 }).state;
  assert.ok(getPublicState(state, oppId).activePeek);
  assert.equal(getPublicState(state, starter).activePeek, null);
  assert.ok(tick(state, { now: 100 + CAMBIO_CONFIG.POWER_PEEK_MS }).changed);

  // K = discard_self (removes 1 card from hand)
  state.drawPile.push({ id: "testK", rank: "K", suit: "H" });
  state = reduce(state, { name: CAMBIO_EVENTS.DRAW, from: starter, data: { source: "draw" } }).state;
  state = reduce(state, { name: CAMBIO_EVENTS.DISCARD, from: starter }).state;
  assert.equal(state.pendingPower, "discard_self");
  state = reduce(state, { name: CAMBIO_EVENTS.POWER_DISCARD_SELF, from: starter, data: { slotIndex: 0 } }).state;
  assert.equal(state.players.find((p) => p.id === starter).cards.length, 3);

  // 10 = peek_other
  state.drawPile.push({ id: "test10", rank: "10", suit: "D" });
  state = reduce(state, { name: CAMBIO_EVENTS.DRAW, from: oppId, data: { source: "draw" } }).state;
  state = reduce(state, { name: CAMBIO_EVENTS.DISCARD, from: oppId }).state;
  assert.equal(state.pendingPower, "peek_other");
  state = reduce(state, { name: CAMBIO_EVENTS.POWER_PEEK_OTHER, from: oppId, data: { targetPlayerId: starter, slotIndex: 0 } }, { now: 200 }).state;
  assert.ok(getPublicState(state, oppId).activePeek);

  // J = blind_swap
  state.drawPile.push({ id: "testJ", rank: "J", suit: "S" });
  state = reduce(state, { name: CAMBIO_EVENTS.DRAW, from: starter, data: { source: "draw" } }).state;
  state = reduce(state, { name: CAMBIO_EVENTS.DISCARD, from: starter }).state;
  assert.equal(state.pendingPower, "blind_swap");
  const sCardBefore = state.players.find((p) => p.id === starter).cards[0].id;
  const oCardBefore = state.players.find((p) => p.id === oppId).cards[0].id;
  state = reduce(state, { name: CAMBIO_EVENTS.POWER_BLIND_SWAP, from: starter, data: { mySlotIndex: 0, targetPlayerId: oppId, targetSlotIndex: 0 } }).state;
  assert.equal(state.players.find((p) => p.id === starter).cards[0].id, oCardBefore);
  assert.equal(state.players.find((p) => p.id === oppId).cards[0].id, sCardBefore);

  // Stick match reduces hand size
  const top = state.discardPile.at(-1);
  const actor = state.players.find((p) => p.id === oppId);
  actor.cards[0] = { id: "match1", rank: top.rank, suit: "H" };
  const beforeLen = actor.cards.length;
  state = reduce(state, { name: CAMBIO_EVENTS.STICK, from: oppId, data: { slotIndex: 0 } }).state;
  assert.equal(state.players.find((p) => p.id === oppId).cards.length, beforeLen - 1);
});

test("calling Cambio gives everyone else 1 final turn then ranks lowest score #1", () => {
  let state = createInitialState({ players: makePlayers(3), now: 0, random: () => 0 });
  for (const id of ["p1", "p2", "p3"]) {
    state = reduce(state, { name: CAMBIO_EVENTS.READY_PEEK, from: id }).state;
  }

  const p1 = state.players[state.turnIndex];
  state = reduce(state, { name: CAMBIO_EVENTS.CALL_CAMBIO, from: p1.id }).state;
  assert.equal(state.cambioCallerId, p1.id);

  // Next 2 players take their final turns
  for (let i = 0; i < 2; i += 1) {
    const cur = state.players[state.turnIndex].id;
    state = reduce(state, { name: CAMBIO_EVENTS.DRAW, from: cur, data: { source: "draw" } }).state;
    state = reduce(state, { name: CAMBIO_EVENTS.SWAP, from: cur, data: { slotIndex: 0 } }).state;
  }
  assert.equal(state.phase, "finished");
  assert.equal(state.rankings.length, 3);
  assert.ok(state.rankings[0].score <= state.rankings[1].score);
  assert.ok(state.rankings[1].score <= state.rankings[2].score);
});

test("room integration: Cambio starts cleanly and awards 3/2/1 lobby points", () => {
  const fastCambio = {
    ...cambioGame,
    reduce(state, event, ctx) {
      const res = cambioGame.reduce(state, event, ctx);
      if (event.name === CAMBIO_EVENTS.CALL_CAMBIO) {
        res.state.phase = "finished";
        res.state.rankings = [
          { playerId: "p2", nickname: "Bob", score: 2, rank: 1 },
          { playerId: "p3", nickname: "Carol", score: 6, rank: 2 },
          { playerId: "p1", nickname: "Alice", score: 12, rank: 3 },
        ];
      }
      return res;
    },
  };
  const host = createRoomHost({ games: { [fastCambio.id]: fastCambio }, now: () => 0 });
  const c1 = host.handle("c1", makeCreate("Alice"));
  const code = c1.deliveries[0].message.room.code;
  host.handle("c2", makeJoin(code, "Bob"));
  host.handle("c3", makeJoin(code, "Carol"));

  const startOut = host.handle("c1", makeGameStart("cambio"));
  const starterId = startOut.deliveries.find((d) => d.to === "c1" && d.message.type === "game:state").message.game.state.turnPlayerId;
  const connById = { p1: "c1", p2: "c2", p3: "c3" };
  host.handle("c1", makeGameEvent({ name: CAMBIO_EVENTS.READY_PEEK, data: {} }));
  host.handle("c2", makeGameEvent({ name: CAMBIO_EVENTS.READY_PEEK, data: {} }));
  host.handle("c3", makeGameEvent({ name: CAMBIO_EVENTS.READY_PEEK, data: {} }));
  const endOut = host.handle(connById[starterId], makeGameEvent({ name: CAMBIO_EVENTS.CALL_CAMBIO, data: {} }));
  const playersMsg = endOut.deliveries.find((d) => d.message.type === "players");
  assert.ok(playersMsg);
  const byId = Object.fromEntries(playersMsg.message.players.map((p) => [p.id, p.points]));
  assert.equal(byId.p2, 3);
  assert.equal(byId.p3, 2);
  assert.equal(byId.p1, 1);
});
