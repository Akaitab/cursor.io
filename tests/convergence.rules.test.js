import { createRoomHost } from "../shared/room.js";
import { makeCreate, makeJoin, makeGameStart, makeGameEvent } from "../shared/protocol.js";
import { gameRegistry } from "../games/registry.js";
import test from "node:test";
import assert from "node:assert/strict";

import {
  CONVERGENCE_CONFIG,
  CONVERGENCE_EVENTS,
  createInitialState,
  getPublicState,
  isProfane,
  normalizeWord,
  onPlayerLeave,
  reduce,
  sanitizeDisplayWord,
  tick,
} from "../games/convergence/rules.js";

function makePlayers(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    nickname: `Player ${i + 1}`,
    isOwner: i === 0,
    connected: true,
  }));
}

test("normalization, punctuation stripping, and simple plural matching", () => {
  assert.equal(normalizeWord("  Dog! "), "dog");
  assert.equal(normalizeWord("DOGS"), "dog");
  assert.equal(normalizeWord("boxes"), "box");
  assert.equal(normalizeWord("cities"), "city");
  assert.equal(normalizeWord("ice-cream!!"), "ice cream");
  assert.equal(normalizeWord("bus"), "bus");
  assert.equal(normalizeWord("glass"), "glass");
  assert.equal(normalizeWord("is"), "is");
  assert.equal(sanitizeDisplayWord("  hi!@# there-2 "), "hi there-2");
  assert.equal(isProfane("hello"), false);
  assert.equal(isProfane("shit"), true);
});

test("rejects >20 char words, disallowed chars, profanity, wrong player, and wrong round", () => {
  let state = createInitialState(makePlayers(2), {}, { now: 1000, ownerId: "p1" });

  assert.throws(
    () => reduce(state, { name: CONVERGENCE_EVENTS.SUBMIT_WORD, from: "p1", data: { word: "a".repeat(21) } }, { now: 1500 }),
    /20/,
  );
  assert.throws(
    () => reduce(state, { name: CONVERGENCE_EVENTS.SUBMIT_WORD, from: "p1", data: { word: "!!!" } }, { now: 1500 }),
    /letters/i,
  );
  assert.throws(
    () => reduce(state, { name: CONVERGENCE_EVENTS.SUBMIT_WORD, from: "p1", data: { word: "shit" } }, { now: 1500 }),
    /not allowed/i,
  );
  assert.throws(
    () => reduce(state, { name: CONVERGENCE_EVENTS.SUBMIT_WORD, from: "p1", data: { word: "cat", playerId: "p2" } }, { now: 1500 }),
    /another player/i,
  );
  assert.throws(
    () => reduce(state, { name: CONVERGENCE_EVENTS.SUBMIT_WORD, from: "p1", data: { word: "cat", round: 9 } }, { now: 1500 }),
    /different round/i,
  );
});

test("overwriting word replaces previous word, rate-limits, and hides words before reveal", () => {
  let state = createInitialState(makePlayers(2), {}, { now: 1000, ownerId: "p1" });

  state = reduce(state, { name: CONVERGENCE_EVENTS.SUBMIT_WORD, from: "p1", data: { word: "apple" } }, { now: 2000 }).state;
  // Immediate second submit rejected by ~1s rate limit
  assert.throws(
    () => reduce(state, { name: CONVERGENCE_EVENTS.SUBMIT_WORD, from: "p1", data: { word: "pear" } }, { now: 2300 }),
    /wait a second/i,
  );

  // Other player must NOT see p1's word before reveal
  const pubP2 = getPublicState(state, "p2", { now: 2500 });
  assert.equal(pubP2.players.find((p) => p.id === "p1").hasSubmitted, true);
  assert.equal(pubP2.mySubmission, null);
  assert.equal(JSON.stringify(pubP2).includes("apple"), false);

  // Overwrite after 1s
  state = reduce(state, { name: CONVERGENCE_EVENTS.SUBMIT_WORD, from: "p1", data: { word: "orange" } }, { now: 3100 }).state;
  const pubP1 = getPublicState(state, "p1", { now: 3200 });
  assert.equal(pubP1.mySubmission.word, "orange");

  // p2 submits different word -> timer expires -> reveals ONLY last word ("orange")
  state = reduce(state, { name: CONVERGENCE_EVENTS.SUBMIT_WORD, from: "p2", data: { word: "grape" } }, { now: 3500 }).state;
  state = tick(state, { now: state.roundEndsAt + 1 }).state;
  assert.equal(state.phase, "playing");
  assert.equal(state.round, 2);
  assert.equal(state.rounds[0].entries.p1.word, "orange");
  assert.equal(state.rounds[0].entries.p2.word, "grape");
});

test("early reveal waits 4 seconds after all connected submit and resets on change", () => {
  let state = createInitialState(makePlayers(2), {}, { now: 1000, ownerId: "p1" });
  state = reduce(state, { name: CONVERGENCE_EVENTS.SUBMIT_WORD, from: "p1", data: { word: "dog" } }, { now: 2000 }).state;
  assert.equal(state.earlyRevealAt, 0);

  state = reduce(state, { name: CONVERGENCE_EVENTS.SUBMIT_WORD, from: "p2", data: { word: "dogs" } }, { now: 3000 }).state;
  assert.equal(state.earlyRevealAt, 3000 + CONVERGENCE_CONFIG.EARLY_REVEAL_MS);

  // Before 4s, p1 changes word -> resets the 4s wait!
  state = reduce(state, { name: CONVERGENCE_EVENTS.SUBMIT_WORD, from: "p1", data: { word: "puppy" } }, { now: 5000 }).state;
  assert.equal(state.earlyRevealAt, 5000 + CONVERGENCE_CONFIG.EARLY_REVEAL_MS);

  // Tick at old deadline (7000) must NOT reveal yet
  state = tick(state, { now: 7000 }).state;
  assert.equal(state.round, 1);

  // Tick at new deadline (9000) reveals!
  state = tick(state, { now: 9000 }).state;
  assert.equal(state.round, 2);
  assert.equal(state.rounds[0].entries.p1.word, "puppy");
});

test("convergence detection matches plurals and ends game; Play again is owner-only", () => {
  let state = createInitialState(makePlayers(3), {}, { now: 1000, ownerId: "p1" });
  state = reduce(state, { name: CONVERGENCE_EVENTS.SUBMIT_WORD, from: "p1", data: { word: "Dog" } }, { now: 2000 }).state;
  state = reduce(state, { name: CONVERGENCE_EVENTS.SUBMIT_WORD, from: "p2", data: { word: "dogs!" } }, { now: 2500 }).state;
  // p3 skips (disconnects) -> does not block early reveal or convergence!
  state = onPlayerLeave(state, "p3", { now: 3000 }).state;
  assert.ok(state.earlyRevealAt > 0);

  state = tick(state, { now: state.earlyRevealAt }).state;
  assert.equal(state.phase, "converged");
  assert.equal(state.rounds[0].matchedAll, true);
  assert.equal(state.rounds[0].entries.p3, null);

  assert.throws(
    () => reduce(state, { name: CONVERGENCE_EVENTS.PLAY_AGAIN, from: "p2", data: {} }, { now: 9000, ownerId: "p1" }),
    /host/i,
  );
  state = reduce(state, { name: CONVERGENCE_EVENTS.PLAY_AGAIN, from: "p1", data: {} }, { now: 9000, ownerId: "p1" }).state;
  assert.equal(state.phase, "playing");
  assert.equal(state.round, 1);
  assert.equal(state.rounds.length, 0);
});

test("rejects late submissions beyond grace period and allows within grace period", () => {
  let state = createInitialState(makePlayers(2), {}, { now: 1000, ownerId: "p1" });
  const deadline = state.roundEndsAt;

  // Within 300ms grace period -> allowed
  state = reduce(state, { name: CONVERGENCE_EVENTS.SUBMIT_WORD, from: "p1", data: { word: "moon" } }, { now: deadline + 200 }).state;
  assert.equal(state.submissions.p1.word, "moon");

  // Past 300ms grace period -> rejected
  assert.throws(
    () => reduce(state, { name: CONVERGENCE_EVENTS.SUBMIT_WORD, from: "p2", data: { word: "star" } }, { now: deadline + 350 }),
    /ended/i,
  );
});

test("room integration: host starts Convergence, hides words, reveals early, and converges", () => {
  let t = 1000;
  const host = createRoomHost({ now: () => t, games: gameRegistry });
  const c1 = host.handle("c1", makeCreate("Alice"));
  const code = c1.deliveries[0].message.room.code;
  host.handle("c2", makeJoin(code, "Bob"));

  const startRes = host.handle("c1", makeGameStart("convergence"));
  const err = startRes.deliveries.find((d) => d.message.type === "error");
  assert.equal(err, undefined, `Start should succeed, got error: ${err && err.message.message}`);

  const c1Start = startRes.deliveries.find((d) => d.to === "c1" && d.message.type === "game:state");
  assert.ok(c1Start);
  assert.equal(c1Start.message.game.id, "convergence");
  assert.equal(c1Start.message.game.state.phase, "playing");

  // Both players submit matching plurals
  t = 2000;
  const s1 = host.handle("c1", makeGameEvent({ name: "submit", data: { word: "Dog", round: 1 } }));
  const c2Seen = s1.deliveries.find((d) => d.to === "c2" && d.message.type === "game:state");
  assert.equal(JSON.stringify(c2Seen.message.game.state).includes("Dog"), false, "c2 must not see Dog before reveal");

  t = 2500;
  host.handle("c2", makeGameEvent({ name: "submit", data: { word: "dogs", round: 1 } }));

  // Advance past 4s early reveal
  t = 7000;
  const tickRes = host.tick(t);
  const c1End = tickRes.deliveries.find((d) => d.to === "c1" && d.message.type === "game:state");
  assert.ok(c1End, "tick should broadcast reveal when changed: true");
  assert.equal(c1End.message.game.state.phase, "converged");
});
