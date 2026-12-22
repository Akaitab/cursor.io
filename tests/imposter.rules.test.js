import test from "node:test";
import assert from "node:assert/strict";

import {
  IMPOSTER_CONFIG,
  IMPOSTER_EVENTS,
  createInitialState,
  reduce,
  tick,
  onPlayerLeave,
  getPublicState,
} from "../games/imposter/rules.js";
import { imposterGame } from "../games/imposter/index.js";
import { createRoomHost } from "../shared/room.js";
import {
  makeCreate,
  makeJoin,
  makeGameStart,
  makeGameVote,
  makeGameEvent,
} from "../shared/protocol.js";

function makePlayers(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    nickname: `Player${i + 1}`,
    connected: true,
  }));
}

function fixedRandom(value = 0) {
  return () => value;
}

test("rejects invalid player counts for Imposter", () => {
  assert.throws(() => createInitialState({ players: makePlayers(1), now: 0 }));
  assert.throws(() => createInitialState({ players: makePlayers(17), now: 0 }));
  const valid2 = createInitialState({ players: makePlayers(2), now: 0 });
  assert.equal(valid2.players.length, 2);
  const valid16 = createInitialState({ players: makePlayers(16), now: 0 });
  assert.equal(valid16.players.length, 16);
});

test("assigns exactly 1 imposter with a different word in the same category", () => {
  const players = makePlayers(5);
  const state = createInitialState({ players, now: 1000, random: fixedRandom(0.4) });

  assert.equal(state.phase, "discussion");
  assert.ok(state.category);
  assert.notEqual(state.civilianWord, state.imposterWord);
  assert.ok(players.some((p) => p.id === state.imposterId));

  const wordsSeen = players.map((p) => getPublicState(state, p.id).myWord);
  const imposterMatches = wordsSeen.filter((w) => w === state.imposterWord).length;
  const civilianMatches = wordsSeen.filter((w) => w === state.civilianWord).length;
  assert.equal(imposterMatches, 1);
  assert.equal(civilianMatches, 4);
});

test("hides imposter identity and the other word before the game finishes", () => {
  const state = createInitialState({ players: makePlayers(4), now: 1000, random: fixedRandom(0.1) });

  for (const p of state.players) {
    const pub = getPublicState(state, p.id);
    assert.equal(pub.reveal, null);
    assert.equal(pub.imposterId, undefined);
    const serialized = JSON.stringify(pub);
    const otherWord = p.id === state.imposterId ? state.civilianWord : state.imposterWord;
    assert.equal(serialized.includes(otherWord), false);
    assert.equal(pub.myWord, p.id === state.imposterId ? state.imposterWord : state.civilianWord);
  }
});

test("only the host can start voting and finish voting early", () => {
  let state = createInitialState({ players: makePlayers(4), now: 1000, random: fixedRandom(0) });

  assert.throws(() =>
    reduce(state, { name: IMPOSTER_EVENTS.START_VOTING, from: "p2" }, { ownerId: "p1", now: 1100 })
  );

  state = reduce(
    state,
    { name: IMPOSTER_EVENTS.START_VOTING, from: "p1" },
    { ownerId: "p1", now: 1200 }
  ).state;
  assert.equal(state.phase, "voting");

  assert.throws(() =>
    reduce(state, { name: IMPOSTER_EVENTS.FINISH_VOTING, from: "p3" }, { ownerId: "p1", now: 1300 })
  );
});

test("prevents self-voting and moves single highest-voted player to last_guess", () => {
  let state = createInitialState({ players: makePlayers(4), now: 0, random: fixedRandom(0) });
  state = reduce(state, { name: IMPOSTER_EVENTS.START_VOTING, from: "p1" }, { ownerId: "p1", now: 10 }).state;

  assert.throws(() =>
    reduce(state, { name: IMPOSTER_EVENTS.VOTE, from: "p1", data: { targetId: "p1" } }, { now: 20 })
  );

  state = reduce(state, { name: IMPOSTER_EVENTS.VOTE, from: "p1", data: { targetId: "p2" } }, { now: 20 }).state;
  state = reduce(state, { name: IMPOSTER_EVENTS.VOTE, from: "p2", data: { targetId: "p3" } }, { now: 30 }).state;
  state = reduce(state, { name: IMPOSTER_EVENTS.VOTE, from: "p3", data: { targetId: "p2" } }, { now: 40 }).state;
  assert.equal(state.phase, "voting");

  state = reduce(state, { name: IMPOSTER_EVENTS.VOTE, from: "p4", data: { targetId: "p2" } }, { now: 50 }).state;
  assert.equal(state.phase, state.imposterId === "p2" ? "last_guess" : "finished");
  assert.equal(state.votedOutId, "p2");
});

test("2-way tie triggers RPS duel, draw triggers rematch via tick, loser goes to last_guess", () => {
  let state = createInitialState({ players: makePlayers(4), now: 0, random: fixedRandom(0) });
  state = reduce(state, { name: IMPOSTER_EVENTS.START_VOTING, from: "p1" }, { ownerId: "p1", now: 10 }).state;

  // p1 & p4 vote p2 (2 votes); p2 & p3 vote p1 (2 votes) -> 2-way tie between p1 and p2
  state = reduce(state, { name: IMPOSTER_EVENTS.VOTE, from: "p1", data: { targetId: "p2" } }, { now: 20 }).state;
  state = reduce(state, { name: IMPOSTER_EVENTS.VOTE, from: "p4", data: { targetId: "p2" } }, { now: 30 }).state;
  state = reduce(state, { name: IMPOSTER_EVENTS.VOTE, from: "p2", data: { targetId: "p1" } }, { now: 40 }).state;
  state = reduce(state, { name: IMPOSTER_EVENTS.VOTE, from: "p3", data: { targetId: "p1" } }, { now: 50 }).state;

  assert.equal(state.phase, "rps");
  assert.deepEqual([...state.rps.playerIds].sort(), ["p1", "p2"]);

  // Non-tied player cannot play RPS
  assert.throws(() =>
    reduce(state, { name: IMPOSTER_EVENTS.RPS_CHOICE, from: "p3", data: { choice: "rock" } }, { now: 60 })
  );

  // Opponent cannot see the other player's locked-in choice before reveal
  state = reduce(state, { name: IMPOSTER_EVENTS.RPS_CHOICE, from: "p1", data: { choice: "rock" } }, { now: 60 }).state;
  const p2Pub = getPublicState(state, "p2");
  assert.equal(p2Pub.rps.myChoice, null);
  assert.deepEqual(p2Pub.rps.lockedInIds, ["p1"]);

  // Draw on round 1
  state = reduce(state, { name: IMPOSTER_EVENTS.RPS_CHOICE, from: "p2", data: { choice: "rock" } }, { now: 70 }).state;
  assert.equal(state.phase, "rps");
  assert.ok(state.rps.drawResult);
  assert.equal(state.lastAction.type, "rps_draw");

  // Tick before delay does nothing
  assert.equal(tick(state, { now: 70 + IMPOSTER_CONFIG.RPS_DRAW_DELAY_MS - 1 }), null);

  // Tick at/after delay resets choices for round 2 rematch
  const ticked = tick(state, { now: 70 + IMPOSTER_CONFIG.RPS_DRAW_DELAY_MS });
  assert.ok(ticked && ticked.changed);
  state = ticked.state;
  assert.equal(state.rps.round, 2);
  assert.equal(state.rps.drawResult, null);
  assert.equal(state.lastAction.type, "rps_rematch");

  // Round 2: p1 plays paper, p2 plays rock -> p2 loses RPS and goes to last_guess
  state = reduce(state, { name: IMPOSTER_EVENTS.RPS_CHOICE, from: "p1", data: { choice: "paper" } }, { now: 3000 }).state;
  state = reduce(state, { name: IMPOSTER_EVENTS.RPS_CHOICE, from: "p2", data: { choice: "rock" } }, { now: 3010 }).state;
  assert.equal(state.phase, state.imposterId === "p2" ? "last_guess" : "finished");
  assert.equal(state.votedOutId, "p2");
});

test("3-way tie resumes discussion without elimination", () => {
  let state = createInitialState({ players: makePlayers(3), now: 0, random: fixedRandom(0) });
  state = reduce(state, { name: IMPOSTER_EVENTS.START_VOTING, from: "p1" }, { ownerId: "p1", now: 10 }).state;

  // p1->p2, p2->p3, p3->p1 (1 vote each -> 3-way tie)
  state = reduce(state, { name: IMPOSTER_EVENTS.VOTE, from: "p1", data: { targetId: "p2" } }, { now: 20 }).state;
  state = reduce(state, { name: IMPOSTER_EVENTS.VOTE, from: "p2", data: { targetId: "p3" } }, { now: 30 }).state;
  state = reduce(state, { name: IMPOSTER_EVENTS.VOTE, from: "p3", data: { targetId: "p1" } }, { now: 40 }).state;

  assert.equal(state.phase, "discussion");
  assert.equal(state.votedOutId, null);
  assert.equal(state.lastAction.type, "tie_discussion");
  assert.equal(state.lastAction.count, 3);
  assert.deepEqual(state.votes, {});
});

test("last_guess: correct guess wins for voted_out, wrong guess wins for everyone_else", () => {
  // Case 1: imposter voted out and guesses civilian word (case-insensitive + trimmed)
  let s1 = createInitialState({ players: makePlayers(3), now: 0, random: fixedRandom(0) });
  s1 = reduce(s1, { name: IMPOSTER_EVENTS.START_VOTING, from: "p1" }, { ownerId: "p1", now: 10 }).state;
  const impId = s1.imposterId;
  const others = s1.players.filter((p) => p.id !== impId);
  s1 = reduce(s1, { name: IMPOSTER_EVENTS.VOTE, from: others[0].id, data: { targetId: impId } }, { now: 20 }).state;
  s1 = reduce(s1, { name: IMPOSTER_EVENTS.VOTE, from: others[1].id, data: { targetId: impId } }, { now: 30 }).state;
  s1 = reduce(s1, { name: IMPOSTER_EVENTS.VOTE, from: impId, data: { targetId: others[0].id } }, { now: 40 }).state;

  assert.equal(s1.phase, "last_guess");
  assert.equal(s1.votedOutId, impId);

  // Non-voted-out player cannot submit guess
  assert.throws(() =>
    reduce(s1, { name: IMPOSTER_EVENTS.GUESS_WORD, from: others[0].id, data: { guess: s1.civilianWord } }, { now: 50 })
  );

  s1 = reduce(
    s1,
    { name: IMPOSTER_EVENTS.GUESS_WORD, from: impId, data: { guess: `  ${s1.civilianWord.toUpperCase()}!  ` } },
    { now: 60 }
  ).state;

  assert.equal(s1.phase, "finished");
  assert.equal(s1.winner, "imposter");
  assert.equal(s1.guessResult.correct, true);
  assert.equal(s1.guessResult.wasImposter, true);

  const pubEnd = getPublicState(s1, others[0].id);
  assert.ok(pubEnd.reveal);
  assert.equal(pubEnd.reveal.imposterId, impId);
  assert.equal(pubEnd.reveal.civilianWord, s1.civilianWord);
  assert.equal(pubEnd.reveal.imposterWord, s1.imposterWord);

  // Case 2: voted out player guesses wrongly -> everyone_else wins
  let s2 = createInitialState({ players: makePlayers(3), now: 0, random: fixedRandom(0) });
  s2 = reduce(s2, { name: IMPOSTER_EVENTS.START_VOTING, from: "p1" }, { ownerId: "p1", now: 10 }).state;
  const imp2 = s2.imposterId;
  const oth2 = s2.players.filter((p) => p.id !== imp2);
  s2 = reduce(s2, { name: IMPOSTER_EVENTS.VOTE, from: oth2[0].id, data: { targetId: imp2 } }, { now: 20 }).state;
  s2 = reduce(s2, { name: IMPOSTER_EVENTS.VOTE, from: oth2[1].id, data: { targetId: imp2 } }, { now: 30 }).state;
  s2 = reduce(s2, { name: IMPOSTER_EVENTS.VOTE, from: imp2, data: { targetId: oth2[0].id } }, { now: 40 }).state;
  s2 = reduce(
    s2,
    { name: IMPOSTER_EVENTS.GUESS_WORD, from: imp2, data: { guess: "definitelynottherightword123" } },
    { now: 50 }
  ).state;

  assert.equal(s2.phase, "finished");
  assert.equal(s2.winner, "everyone_else");
  assert.equal(s2.guessResult.correct, false);
});

test("onPlayerLeave ends the game when fewer than 2 active players remain", () => {
  let state = createInitialState({ players: makePlayers(3), now: 0, random: fixedRandom(0) });
  const leave1 = onPlayerLeave(state, "p2", { now: 100 });
  assert.ok(leave1 && leave1.changed);
  assert.equal(leave1.state.phase, "discussion");

  const leave2 = onPlayerLeave(leave1.state, "p3", { now: 200 });
  assert.ok(leave2 && leave2.changed);
  assert.equal(leave2.state.phase, "finished");
  assert.equal(leave2.state.winner, "everyone_else");
});

test("room integration: host starts Imposter and players receive scoped secret words", () => {
  const host = createRoomHost({ games: { [imposterGame.id]: imposterGame } });
  const createOut = host.handle("c1", makeCreate("Alice"));
  const roomCode = createOut.deliveries[0].message.room.code;

  host.handle("c2", makeJoin(roomCode, "Bob"));
  host.handle("c3", makeJoin(roomCode, "Carol"));

  const startOut = host.handle("c1", makeGameStart(imposterGame.id));
  const gameMsg = (out, connId) =>
    out.deliveries.find((d) => d.to === connId && d.message.type === "game:state");

  const g1 = gameMsg(startOut, "c1");
  const g2 = gameMsg(startOut, "c2");
  const g3 = gameMsg(startOut, "c3");
  assert.ok(g1 && g2 && g3);
  assert.equal(g1.message.game.id, "imposter");
  assert.equal(g1.message.game.state.phase, "discussion");

  const words = [
    g1.message.game.state.myWord,
    g2.message.game.state.myWord,
    g3.message.game.state.myWord,
  ];
  assert.equal(new Set(words).size, 2);

  // Non-host cannot start voting
  const badVoteOut = host.handle("c2", makeGameEvent({ name: IMPOSTER_EVENTS.START_VOTING, data: {} }));
  const errMsg = badVoteOut.deliveries.find((d) => d.to === "c2" && d.message.type === "error");
  assert.ok(errMsg);

  // Host starts voting
  const voteOut = host.handle("c1", makeGameEvent({ name: IMPOSTER_EVENTS.START_VOTING, data: {} }));
  assert.equal(gameMsg(voteOut, "c2").message.game.state.phase, "voting");
});


test("game upvotes: non-host toggles upvote, host rejected, votes clear on game start", () => {
  const host = createRoomHost({ games: { [imposterGame.id]: imposterGame } });
  const createOut = host.handle("c1", makeCreate("Alice"));
  const roomCode = createOut.deliveries[0].message.room.code;
  host.handle("c2", makeJoin(roomCode, "Bob"));
  host.handle("c3", makeJoin(roomCode, "Carol"));

  // Host cannot upvote
  const hostVoteOut = host.handle("c1", makeGameVote("imposter"));
  assert.ok(hostVoteOut.deliveries.find((d) => d.to === "c1" && d.message.type === "error"));

  // Bob upvotes Imposter
  const v1 = host.handle("c2", makeGameVote("imposter"));
  const msg1 = v1.deliveries.find((d) => d.to === "c1" && d.message.type === "game:votes");
  assert.ok(msg1);
  assert.equal(msg1.message.gameVotes.imposter.length, 1);

  // Carol also upvotes Imposter
  const v2 = host.handle("c3", makeGameVote("imposter"));
  const msg2 = v2.deliveries.find((d) => d.to === "c1" && d.message.type === "game:votes");
  assert.equal(msg2.message.gameVotes.imposter.length, 2);

  // Bob toggles his upvote off
  const v3 = host.handle("c2", makeGameVote("imposter"));
  const msg3 = v3.deliveries.find((d) => d.to === "c1" && d.message.type === "game:votes");
  assert.equal(msg3.message.gameVotes.imposter.length, 1);

  // Starting a game clears all upvotes
  const startOut = host.handle("c1", makeGameStart("imposter"));
  const cleared = startOut.deliveries.find((d) => d.to === "c1" && d.message.type === "game:votes");
  assert.ok(cleared);
  assert.deepEqual(cleared.message.gameVotes, {});
});


test("wrong player voted out -> Imposter immediately wins with no guess phase", () => {
  let state = createInitialState({ players: makePlayers(4), now: 0, random: () => 0 });
  const innocent = state.players.find((p) => p.id !== state.imposterId);
  state = reduce(state, { name: IMPOSTER_EVENTS.START_VOTING, from: "p1" }, { ownerId: "p1", now: 10 }).state;
  for (const p of state.players) {
    if (p.id === innocent.id) continue;
    state = reduce(state, { name: IMPOSTER_EVENTS.VOTE, from: p.id, data: { targetId: innocent.id } }, { now: 20 }).state;
  }
  state = reduce(state, { name: IMPOSTER_EVENTS.FINISH_VOTING, from: "p1" }, { ownerId: "p1", now: 30 }).state;
  assert.equal(state.phase, "finished");
  assert.equal(state.winner, "imposter");
  assert.equal(state.votedOutId, innocent.id);
  assert.equal(state.guessResult, null);
});

test("imposter selection is randomized across player seats", () => {
  const s0 = createInitialState({ players: makePlayers(4), now: 0, random: () => 0.0 });
  const s1 = createInitialState({ players: makePlayers(4), now: 0, random: () => 0.35 });
  const s2 = createInitialState({ players: makePlayers(4), now: 0, random: () => 0.65 });
  const s3 = createInitialState({ players: makePlayers(4), now: 0, random: () => 0.99 });
  const picked = new Set([s0.imposterId, s1.imposterId, s2.imposterId, s3.imposterId]);
  assert.equal(picked.size, 4);
});


test("points & skin: Imposter awards +3 to imposter on wrong vote and +1 to others when caught", () => {
  const host = createRoomHost({ games: { [imposterGame.id]: imposterGame }, random: () => 0 });
  const c1 = host.handle("c1", makeCreate("Alice", { color: 3, eyes: 2, mouth: 4 }));
  const code = c1.deliveries[0].message.room.code;
  const aliceSkin = c1.deliveries[0].message.room.players[0].skin;
  assert.deepEqual(aliceSkin, { color: 3, eyes: 2, mouth: 4 });

  host.handle("c2", makeJoin(code, "Bob", undefined, { color: 7, eyes: 1, mouth: 0 }));
  host.handle("c3", makeJoin(code, "Carol"));

  // Start Imposter (with random: () => 0, p1/Alice is the imposter)
  host.handle("c1", makeGameStart("imposter"));
  host.handle("c1", makeGameEvent({ name: IMPOSTER_EVENTS.START_VOTING, data: {} }));
  // Vote out innocent p2 (Bob) -> Imposter (Alice) gets +3 pts immediately!
  host.handle("c1", makeGameEvent({ name: IMPOSTER_EVENTS.VOTE, data: { targetId: "p2" } }));
  host.handle("c3", makeGameEvent({ name: IMPOSTER_EVENTS.VOTE, data: { targetId: "p2" } }));
  const endOut = host.handle("c1", makeGameEvent({ name: IMPOSTER_EVENTS.FINISH_VOTING, data: {} }));
  const playersMsg = [...endOut.deliveries].reverse().find((d) => d.message.type === "players");
  assert.ok(playersMsg);
  const byName = Object.fromEntries(playersMsg.message.players.map((p) => [p.nickname, p.points]));
  assert.equal(byName.Alice, 3);
  assert.equal(byName.Bob, 0);
  assert.equal(byName.Carol, 0);
});
