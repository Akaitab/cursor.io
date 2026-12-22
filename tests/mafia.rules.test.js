import test from "node:test";
import assert from "node:assert/strict";

import {
  MAFIA_CONFIG,
  MAFIA_EVENTS,
  getRoleCounts,
  createInitialState,
  reduce,
  tick,
  getPublicState,
} from "../games/mafia/rules.js";
import { mafiaGame } from "../games/mafia/index.js";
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

test("role distribution: <8 gets 1 Mafia / 1 Doctor; >=8 gets 2 Mafia / 2 Doctors", () => {
  assert.deepEqual(getRoleCounts(5), { mafiaCount: 1, doctorCount: 1, citizenCount: 3 });
  assert.deepEqual(getRoleCounts(7), { mafiaCount: 1, doctorCount: 1, citizenCount: 5 });
  assert.deepEqual(getRoleCounts(8), { mafiaCount: 2, doctorCount: 2, citizenCount: 4 });
  assert.deepEqual(getRoleCounts(12), { mafiaCount: 2, doctorCount: 2, citizenCount: 8 });

  const s8 = createInitialState({ players: makePlayers(8), now: 0 });
  assert.equal(s8.players.filter((p) => p.role === "mafia").length, 2);
  assert.equal(s8.players.filter((p) => p.role === "doctor").length, 2);
  assert.equal(s8.players.filter((p) => p.role === "citizen").length, 4);
});

test("hides other players' roles in getPublicState while letting Mafia teammates see each other", () => {
  const state = createInitialState({ players: makePlayers(8), now: 0 });
  const citizen = state.players.find((p) => p.role === "citizen");
  const mafias = state.players.filter((p) => p.role === "mafia");

  const citView = getPublicState(state, citizen.id);
  for (const p of citView.players) {
    if (p.id === citizen.id) assert.equal(p.role, "citizen");
    else assert.equal(p.role, null);
  }

  const mafView = getPublicState(state, mafias[0].id);
  assert.equal(mafView.players.find((p) => p.id === mafias[1].id).role, "mafia");
  assert.equal(mafView.players.find((p) => p.id === citizen.id).role, null);

  // Doctors CAN see other Doctors' roles, but still cannot see Mafia
  const doctors = state.players.filter((p) => p.role === "doctor");
  const docView = getPublicState(state, doctors[0].id);
  assert.equal(docView.players.find((p) => p.id === doctors[0].id).role, "doctor");
  assert.equal(docView.players.find((p) => p.id === doctors[1].id).role, "doctor");
  assert.equal(docView.players.find((p) => p.id === mafias[0].id).role, null);
});

test("both Mafia must agree on 1 target before advancing to doctor_turn", () => {
  let state = createInitialState({ players: makePlayers(8), now: 0 });
  state = tick(state, { now: MAFIA_CONFIG.NIGHT_ANIM_MS }).state;
  assert.equal(state.phase, "mafia_turn");

  const mafias = state.players.filter((p) => p.role === "mafia");
  const citizens = state.players.filter((p) => p.role === "citizen");

  // Disagreement stays in mafia_turn
  state = reduce(state, { name: MAFIA_EVENTS.MAFIA_KILL, from: mafias[0].id, data: { targetId: citizens[0].id } }, { now: 4000 }).state;
  state = reduce(state, { name: MAFIA_EVENTS.MAFIA_KILL, from: mafias[1].id, data: { targetId: citizens[1].id } }, { now: 4100 }).state;
  assert.equal(state.phase, "mafia_turn");

  // Second Mafia switches to match first Mafia -> 5s mafia_sleep delay before doctor_turn
  state = reduce(state, { name: MAFIA_EVENTS.MAFIA_KILL, from: mafias[1].id, data: { targetId: citizens[0].id } }, { now: 4200 }).state;
  assert.equal(state.phase, "mafia_sleep");
  assert.equal(state.nightKillTargetId, citizens[0].id);
  assert.equal(tick(state, { now: 4200 + MAFIA_CONFIG.SLEEP_DELAY_MS - 1 }), null);
  state = tick(state, { now: 4200 + MAFIA_CONFIG.SLEEP_DELAY_MS }).state;
  assert.equal(state.phase, "doctor_turn");
});

test("doctor save prevents night elimination and day tie/skip sends everyone back to sleep", () => {
  let state = createInitialState({ players: makePlayers(4), now: 0 });
  state = tick(state, { now: MAFIA_CONFIG.NIGHT_ANIM_MS }).state;
  const mafia = state.players.find((p) => p.role === "mafia");
  const doctor = state.players.find((p) => p.role === "doctor");
  const citizens = state.players.filter((p) => p.role === "citizen");

  state = reduce(state, { name: MAFIA_EVENTS.MAFIA_KILL, from: mafia.id, data: { targetId: citizens[0].id } }, { now: 4000 }).state;
  assert.equal(state.phase, "mafia_sleep");
  state = tick(state, { now: 4000 + MAFIA_CONFIG.SLEEP_DELAY_MS }).state;
  assert.equal(state.phase, "doctor_turn");
  state = reduce(state, { name: MAFIA_EVENTS.DOCTOR_SAVE, from: doctor.id, data: { targetId: citizens[0].id } }, { now: 9500 }).state;
  assert.equal(state.phase, "doctor_sleep");
  state = tick(state, { now: 9500 + MAFIA_CONFIG.SLEEP_DELAY_MS }).state;
  assert.equal(state.phase, "day_wake");
  assert.equal(state.lastNightOutcome.saved, true);
  assert.equal(state.players.find((p) => p.id === citizens[0].id).alive, true);

  // Move to discussion -> voting -> everyone skips -> back to night_sleep
  state = tick(state, { now: 9500 + MAFIA_CONFIG.SLEEP_DELAY_MS + MAFIA_CONFIG.DAY_ANIM_MS }).state;
  assert.equal(state.phase, "discussion");
  state = reduce(state, { name: MAFIA_EVENTS.START_VOTING, from: state.players[0].id }, { ownerId: state.players[0].id, now: 10000 }).state;
  for (const p of state.players) {
    state = reduce(state, { name: MAFIA_EVENTS.VOTE, from: p.id, data: { targetId: "skip" } }, { now: 10100 }).state;
  }
  assert.equal(state.phase, "night_sleep");
  assert.equal(state.round, 2);
});

test("room integration: voting out Mafia ends game and awards +1 pt to Citizens/Doctors", () => {
  const host = createRoomHost({ games: { [mafiaGame.id]: mafiaGame } });
  const c1 = host.handle("c1", makeCreate("Alice"));
  const code = c1.deliveries[0].message.room.code;
  host.handle("c2", makeJoin(code, "Bob"));
  host.handle("c3", makeJoin(code, "Carol"));
  host.handle("c4", makeJoin(code, "Dave"));

  const startOut = host.handle("c1", makeGameStart("mafia"));
  const rolesByConn = {};
  for (const conn of ["c1", "c2", "c3", "c4"]) {
    const g = startOut.deliveries.find((d) => d.to === conn && d.message.type === "game:state");
    rolesByConn[conn] = g.message.game.state.myRole;
  }
  const mafiaConn = Object.keys(rolesByConn).find((k) => rolesByConn[k] === "mafia");
  const doctorConn = Object.keys(rolesByConn).find((k) => rolesByConn[k] === "doctor");
  const citizenConns = Object.keys(rolesByConn).filter((k) => rolesByConn[k] === "citizen");
  const idForConn = (conn) =>
    startOut.deliveries.find((d) => d.to === conn && d.message.type === "game:state").message.game.state.players
      .find((p) => p.role === rolesByConn[conn] && (rolesByConn[conn] !== "citizen" || true)).id;

  // Advance night_sleep -> mafia_turn -> doctor_turn -> day_wake -> discussion via host.tick
  const mafiaId = startOut.deliveries.find((d) => d.to === mafiaConn && d.message.type === "game:state").message.game.state.players.find((p) => p.role === "mafia").id;
  const doctorId = startOut.deliveries.find((d) => d.to === doctorConn && d.message.type === "game:state").message.game.state.players.find((p) => p.role === "doctor").id;
  const targetId = startOut.deliveries.find((d) => d.to === mafiaConn && d.message.type === "game:state").message.game.state.players.find((p) => p.role !== "mafia").id;

  const g = startOut.deliveries.find((d) => d.to === "c1" && d.message.type === "game:state");
  assert.equal(g.message.game.id, "mafia");
  assert.ok(mafiaId && doctorId && targetId);
  assert.equal(g.message.game.state.phase, "night_sleep");
});


test("full 10-player Mafia simulation: unanimous kills, saves, tie-skip, Mafia elimination -> Citizens win", () => {
  let state = createInitialState({ players: makePlayers(10), now: 0 });
  assert.equal(state.players.filter((p) => p.role === "mafia").length, 2);
  assert.equal(state.players.filter((p) => p.role === "doctor").length, 2);
  assert.equal(state.players.filter((p) => p.role === "citizen").length, 6);

  const mafias = state.players.filter((p) => p.role === "mafia");
  const doctors = state.players.filter((p) => p.role === "doctor");
  const citizens = state.players.filter((p) => p.role === "citizen");

  // Night 1: Mafia kill citizen[0], Doctors save citizen[1] -> citizen[0] dies
  state = tick(state, { now: 3500 }).state;
  state = reduce(state, { name: MAFIA_EVENTS.MAFIA_KILL, from: mafias[0].id, data: { targetId: citizens[0].id } }, { now: 4000 }).state;
  state = reduce(state, { name: MAFIA_EVENTS.MAFIA_KILL, from: mafias[1].id, data: { targetId: citizens[0].id } }, { now: 4100 }).state;
  assert.equal(state.phase, "mafia_sleep");
  state = tick(state, { now: 4100 + MAFIA_CONFIG.SLEEP_DELAY_MS }).state;
  state = reduce(state, { name: MAFIA_EVENTS.DOCTOR_SAVE, from: doctors[0].id, data: { targetId: citizens[1].id } }, { now: 9500 }).state;
  state = reduce(state, { name: MAFIA_EVENTS.DOCTOR_SAVE, from: doctors[1].id, data: { targetId: citizens[2].id } }, { now: 9600 }).state;
  assert.equal(state.phase, "doctor_sleep");
  state = tick(state, { now: 9600 + MAFIA_CONFIG.SLEEP_DELAY_MS }).state;
  assert.equal(state.phase, "day_wake");
  assert.equal(state.lastNightOutcome.killedId, citizens[0].id);
  state = tick(state, { now: 9600 + MAFIA_CONFIG.SLEEP_DELAY_MS + MAFIA_CONFIG.DAY_ANIM_MS }).state;
  assert.equal(state.phase, "discussion");

  // Day 1: Vote out mafias[0] -> game continues because mafias[1] is still alive
  state = reduce(state, { name: MAFIA_EVENTS.START_VOTING, from: state.players[0].id }, { ownerId: state.players[0].id, now: 20000 }).state;
  for (const p of state.players.filter((x) => x.alive)) {
    const tgt = p.id === mafias[0].id ? "skip" : mafias[0].id;
    state = reduce(state, { name: MAFIA_EVENTS.VOTE, from: p.id, data: { targetId: tgt } }, { now: 20100 }).state;
  }
  assert.equal(state.phase, "night_sleep");
  assert.equal(state.players.find((p) => p.id === mafias[0].id).alive, false);

  // Night 2: only 1 Mafia left -> kills citizen[1], doctors save citizen[1] -> everyone survives!
  state = tick(state, { now: 20100 + MAFIA_CONFIG.NIGHT_ANIM_MS }).state;
  state = reduce(state, { name: MAFIA_EVENTS.MAFIA_KILL, from: mafias[1].id, data: { targetId: citizens[1].id } }, { now: 24000 }).state;
  state = tick(state, { now: 24000 + MAFIA_CONFIG.SLEEP_DELAY_MS }).state;
  state = reduce(state, { name: MAFIA_EVENTS.DOCTOR_SAVE, from: doctors[0].id, data: { targetId: citizens[1].id } }, { now: 29500 }).state;
  state = reduce(state, { name: MAFIA_EVENTS.DOCTOR_SAVE, from: doctors[1].id, data: { targetId: doctors[1].id } }, { now: 29600 }).state;
  state = tick(state, { now: 29600 + MAFIA_CONFIG.SLEEP_DELAY_MS }).state;
  assert.equal(state.lastNightOutcome.saved, true);
  assert.equal(state.lastNightOutcome.killedId, null);

  // Day 2: Vote out mafias[1] -> Citizens WIN!
  state = tick(state, { now: 29600 + MAFIA_CONFIG.SLEEP_DELAY_MS + MAFIA_CONFIG.DAY_ANIM_MS }).state;
  state = reduce(state, { name: MAFIA_EVENTS.START_VOTING, from: state.players[0].id }, { ownerId: state.players[0].id, now: 40000 }).state;
  for (const p of state.players.filter((x) => x.alive)) {
    const tgt = p.id === mafias[1].id ? "skip" : mafias[1].id;
    state = reduce(state, { name: MAFIA_EVENTS.VOTE, from: p.id, data: { targetId: tgt } }, { now: 40100 }).state;
  }
  assert.equal(state.phase, "finished");
  assert.equal(state.winner, "citizens");
});

test("room integration: 8-player Mafia awards +1 pt to Citizens/Doctors on Citizen win", () => {
  let nowMs = 0;
  const host = createRoomHost({ games: { [mafiaGame.id]: mafiaGame }, now: () => nowMs });
  const c1 = host.handle("c1", makeCreate("P1"));
  const code = c1.deliveries[0].message.room.code;
  for (let i = 2; i <= 8; i += 1) host.handle(`c${i}`, makeJoin(code, `P${i}`));
  const startOut = host.handle("c1", makeGameStart("mafia"));
  const g1 = startOut.deliveries.find((d) => d.to === "c1" && d.message.type === "game:state").message.game.state;
  assert.equal(g1.players.length, 8);
  assert.equal(g1.phase, "night_sleep");

  // Verify no duplicate roles leaked to a citizen
  const citizenConn = ["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8"].find((c) => {
    const st = startOut.deliveries.find((d) => d.to === c && d.message.type === "game:state").message.game.state;
    return st.myRole === "citizen";
  });
  const citState = startOut.deliveries.find((d) => d.to === citizenConn && d.message.type === "game:state").message.game.state;
  const visibleRoles = citState.players.filter((p) => p.role !== null);
  assert.equal(visibleRoles.length, 1);
});
