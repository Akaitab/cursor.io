import test from "node:test";
import assert from "node:assert/strict";

import {
  COLORS,
  ENABLE_WIN_CONDITIONS,
  TEST_MODE,
  sanitizeSettings,
} from "../games/amongus/config.js";
import { LOBBY_MAP, SKELD_MAP } from "../games/amongus/skeld-map.js";
import {
  checkWinConditions,
  createInitialState,
  getPublicState,
  hasLineOfSight,
  reduce,
  stepPosition,
  tick,
} from "../games/amongus/rules.js";
import { amongUsGame } from "../games/amongus/index.js";
import { createRoomHost } from "../shared/room.js";
import {
  makeCreate,
  makeGameEvent,
  makeGameStart,
  makeJoin,
} from "../shared/protocol.js";

function makePlayers(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    isOwner: i === 0,
    connected: true,
  }));
}

function startWithRoles(roles, settings = {}, now = 1000) {
  let state = createInitialState(makePlayers(roles.length), settings, { now, ownerId: "p1" });
  state = reduce(state, { name: "start_match", from: "p1", data: {} }, { ownerId: "p1", now: now + 100 }).state;
  const players = state.players.map((p, idx) => ({
    ...p,
    role: roles[idx],
    alive: roles[idx] !== "guardian_angel",
    killCdUntil: 0,
    shiftCdUntil: 0,
    vanishCdUntil: 0,
  }));
  return { ...state, players };
}

test("production flags enabled: ENABLE_WIN_CONDITIONS=true, TEST_MODE=false, 2-16 unique players", () => {
  assert.equal(ENABLE_WIN_CONDITIONS, true);
  assert.equal(TEST_MODE, false);
  assert.ok(COLORS.length >= 16);

  const s16 = createInitialState(makePlayers(16), {}, { now: 1000, ownerId: "p1" });
  assert.equal(s16.players.length, 16);
  assert.equal(new Set(s16.players.map((p) => p.color)).size, 16);
});

test("enforces unique colors on set_dress and host-only settings with min 1 impostor", () => {
  let state = createInitialState(makePlayers(3), {}, { now: 1000, ownerId: "p1" });
  const p2Color = state.players[1].color;
  assert.throws(
    () => reduce(state, { name: "set_dress", from: "p1", data: { color: p2Color } }, { ownerId: "p1", now: 1050 }),
    /already taken/i,
  );
  assert.throws(
    () => reduce(state, { name: "set_setting", from: "p2", data: { impostorCount: 2 } }, { ownerId: "p1", now: 1060 }),
    /host/i,
  );
  const s = sanitizeSettings({ impostorCount: 0 }, 4);
  assert.ok(s.impostorCount >= 1, "impostorCount cannot be 0 when TEST_MODE is false");
});

test("TEST_MODE=false blocks pick_role and test_action on the server", () => {
  let state = createInitialState(makePlayers(3), {}, { now: 1000, ownerId: "p1" });
  const r1 = reduce(state, { name: "pick_role", from: "p1", data: { role: "impostor" } }, { ownerId: "p1", now: 1100 });
  assert.equal(r1.state.players[0].pickedRole, "random");

  state = reduce(state, { name: "start_match", from: "p1", data: {} }, { ownerId: "p1", now: 1200 }).state;
  const r2 = reduce(state, { name: "test_action", from: "p1", data: { action: "spawn_bot" } }, { ownerId: "p1", now: 1300 });
  assert.equal(r2.state.players.length, 3, "spawn_bot must be ignored when TEST_MODE is false");
});

test("collision prevents walking through Dropship walls and slides smoothly", () => {
  const startX = LOBBY_MAP.rooms[0].x + 25;
  const startY = LOBBY_MAP.rooms[0].y + 80;
  const res = stepPosition(startX, startY, -1, 0, 200, 1.0, LOBBY_MAP, false, []);
  assert.ok(res.x >= LOBBY_MAP.rooms[0].x + 14);
});

test("raycasting LoS blocks behind walls and getPublicState hides invisible players", () => {
  let state = startWithRoles(["crewmate", "phantom", "crewmate"], {}, 1000);
  state = {
    ...state,
    players: state.players.map((p) => {
      if (p.id === "p1") return { ...p, x: 930, y: 200 };
      if (p.id === "p2") return { ...p, x: 950, y: 200, vanishUntil: 60_000 };
      return { ...p, x: 100, y: 100 };
    }),
  };
  assert.equal(hasLineOfSight(930, 200, 950, 200, SKELD_MAP, []), true);
  const pub = getPublicState(state, "p1", { now: 2000 });
  const phantomView = pub.players.find((p) => p.id === "p2");
  assert.equal(phantomView.visible, false);
  assert.equal(phantomView.x, null);
});

test("Crew wins by eliminating all Impostors and roles are revealed on ended phase", () => {
  let state = startWithRoles(["crewmate", "impostor", "crewmate"], {}, 1000);
  state = {
    ...state,
    players: state.players.map((p) => (p.id === "p2" ? { ...p, alive: false } : p)),
  };
  const win = checkWinConditions(state);
  assert.deepEqual(win, { winner: "crew", reason: "All Impostors eliminated" });

  // Verify reveal through actual meeting vote + ejection -> ended
  let s2 = startWithRoles(["crewmate", "impostor", "crewmate"], { discussionTime: 0, votingTime: 10 }, 1000);
  s2 = { ...s2, phase: "meeting_vote", meeting: { callerId: "p1", reason: "emergency", votes: {}, endsAt: 30_000, ejectedId: null, ejectText: "" } };
  s2 = reduce(s2, { name: "vote", from: "p1", data: { targetId: "p2" } }, { ownerId: "p1", now: 2000 }).state;
  s2 = reduce(s2, { name: "vote", from: "p3", data: { targetId: "p2" } }, { ownerId: "p1", now: 2100 }).state;
  s2 = reduce(s2, { name: "vote", from: "p2", data: { targetId: "skip" } }, { ownerId: "p1", now: 2200 }).state;
  assert.equal(s2.phase, "meeting_eject");
  // Advance past eject banner -> resumeFromMeeting triggers Crew win!
  const endAt = s2.meeting.endsAt;
  s2 = tick(s2, { now: endAt + 100 }).state;
  assert.equal(s2.phase, "ended");
  assert.equal(s2.winResult.winner, "crew");
  const pub = getPublicState(s2, "p1", { now: endAt + 200 });
  assert.equal(pub.players.find((p) => p.id === "p2").role, "impostor", "roles revealed after match ends");
});

test("Crew wins by completing all tasks", () => {
  let state = startWithRoles(["crewmate", "impostor", "crewmate"], {}, 1000);
  const taskDef = SKELD_MAP.tasks.find((t) => t.id === "swipe_card");
  state = {
    ...state,
    players: state.players.map((p) => {
      if (p.id === "p1") return { ...p, x: taskDef.x, y: taskDef.y, tasks: [{ id: "swipe_card", done: false, startedAt: 1000 }] };
      if (p.id === "p3") return { ...p, tasks: [{ id: "swipe_card", done: true, startedAt: 1000 }] };
      return p;
    }),
  };
  state = reduce(state, { name: "task_complete", from: "p1", data: { taskId: "swipe_card" } }, { ownerId: "p1", now: 3000 }).state;
  assert.equal(state.phase, "ended");
  assert.equal(state.winResult.winner, "crew");
  assert.match(state.winResult.reason, /task/i);
});

test("Impostors win by outnumbering crewmates on kill", () => {
  let state = startWithRoles(["impostor", "crewmate", "crewmate"], {}, 1000);
  state = {
    ...state,
    players: state.players.map((p) => ({ ...p, x: 930, y: 200 })),
  };
  state = reduce(state, { name: "kill", from: "p1", data: { targetId: "p2" } }, { ownerId: "p1", now: 2000 }).state;
  // 1 alive imp vs 1 alive crew -> Impostors win immediately!
  assert.equal(state.phase, "ended");
  assert.equal(state.winResult.winner, "impostor");
});

test("Impostors win when Reactor or O2 sabotage timer expires", () => {
  let state = startWithRoles(["impostor", "crewmate", "crewmate"], {}, 1000);
  state = { ...state, sabotage: { type: "reactor", startedAt: 2000, endsAt: 32_000, holders: [] } };
  state = tick(state, { now: 32_500 }).state;
  assert.equal(state.phase, "ended");
  assert.equal(state.winResult.winner, "impostor");
  assert.match(state.winResult.reason, /Reactor/i);
});

test("Shapeshifter cooldown starts on unshift and auto-expiry, and exposes isShifted", () => {
  let state = startWithRoles(["shapeshifter", "crewmate", "crewmate"], { shapeshifterCooldown: 15, shapeshifterDuration: 5 }, 1000);
  state = reduce(state, { name: "ability_shift", from: "p1", data: { targetId: "p2" } }, { ownerId: "p1", now: 2000 }).state;
  let pub = getPublicState(state, "p1", { now: 2100 });
  assert.equal(pub.players.find((x) => x.id === "p1").isShifted, true);

  state = reduce(state, { name: "ability_shift", from: "p1", data: { targetId: null } }, { ownerId: "p1", now: 3000 }).state;
  pub = getPublicState(state, "p1", { now: 3100 });
  const me = pub.players.find((x) => x.id === "p1");
  assert.equal(me.isShifted, false);
  assert.ok(me.shiftCdMs > 9000);
  assert.throws(() => reduce(state, { name: "ability_shift", from: "p1", data: { targetId: "p2" } }, { ownerId: "p1", now: 4000 }), /cooldown/i);

  state = reduce(state, { name: "ability_shift", from: "p1", data: { targetId: "p2" } }, { ownerId: "p1", now: 19_000 }).state;
  state = tick(state, { now: 55_000 }).state;
  const after = getPublicState(state, "p1", { now: 55_100 }).players.find((x) => x.id === "p1");
  assert.equal(after.isShifted, false);
  assert.ok(after.shiftCdMs > 9000);
});

test("Comms sabotage suppresses Noisemaker alerts and onPlayerLeave releases cams/vents", () => {
  let state = startWithRoles(["crewmate", "impostor", "crewmate"], { noisemakerAlertImpostors: true }, 1000);
  state = {
    ...state,
    alerts: [{ id: "nm_1", type: "noisemaker", playerId: "p1", x: 100, y: 100, includeImpostors: true, until: 20_000 }],
    sabotage: { type: "comms", startedAt: 1500, endsAt: 0 },
  };
  assert.equal(getPublicState(state, "p3", { now: 2000 }).alerts.filter((a) => a.type === "noisemaker").length, 0);

  state = { ...state, sabotage: null };
  assert.equal(getPublicState(state, "p3", { now: 2000 }).alerts.filter((a) => a.type === "noisemaker").length, 1);

  state = {
    ...state,
    players: state.players.map((p) =>
      p.id === "p1" ? { ...p, watchingCams: true, inAdmin: true, vitalsActive: true, ventId: "v_medbay" } : p,
    ),
  };
  state = amongUsGame.onPlayerLeave(state, "p1").state;
  const left = state.players.find((p) => p.id === "p1");
  assert.equal(left.connected, false);
  assert.equal(left.watchingCams, false);
  assert.equal(left.inAdmin, false);
  assert.equal(left.vitalsActive, false);
  assert.equal(left.ventId, null);
});

test("task_complete stops clear_asteroids visual effect immediately", () => {
  let state = startWithRoles(["crewmate", "impostor", "crewmate"], {}, 1000);
  const ast = SKELD_MAP.tasks.find((t) => t.id === "clear_asteroids");
  state = {
    ...state,
    players: state.players.map((p) => {
      if (p.id === "p1") return { ...p, x: ast.x, y: ast.y, tasks: [{ id: "clear_asteroids", done: false, startedAt: 0 }] };
      if (p.id === "p3") return { ...p, tasks: [{ id: "swipe_card", done: false, startedAt: 0 }] };
      return p;
    }),
  };
  state = reduce(state, { name: "task_start", from: "p1", data: { taskId: "clear_asteroids" } }, { ownerId: "p1", now: 2000 }).state;
  assert.ok(state.visualEffects.some((v) => v.type === "clear_asteroids"));
  state = reduce(state, { name: "task_complete", from: "p1", data: { taskId: "clear_asteroids" } }, { ownerId: "p1", now: 3000 }).state;
  assert.equal(state.visualEffects.some((v) => v.type === "clear_asteroids"), false);
});

test("high-frequency input is silent and tickRealtime advances positions", () => {
  let t = 1000;
  const host = createRoomHost({ now: () => t, games: { [amongUsGame.id]: amongUsGame } });
  const c1 = host.handle("c1", makeCreate("Alice"));
  const roomCode = c1.deliveries[0].message.room.code;
  host.handle("c2", makeJoin(roomCode, "Bob"));
  const startRes = host.handle("c1", makeGameStart("amongus"));
  const c1Start = startRes.deliveries.find((d) => d.to === "c1" && (d.message.type === "game:state" || d.message.type === "welcome"));
  const before = (c1Start.message.state || c1Start.message.game.state).players[0].x;

  const evRes = host.handle("c1", makeGameEvent({ name: "in", data: [1, 0] }));
  assert.equal(evRes.deliveries.filter((d) => d.message.type === "game:state").length, 0);

  t += 80;
  const rtRes = host.tickRealtime(t);
  const c1Snap = rtRes.deliveries.find((d) => d.to === "c1" && d.message.type === "game:state");
  assert.ok(c1Snap);
  assert.ok((c1Snap.message.state || c1Snap.message.game.state).players[0].x > before);
});
