// Among Us shared simulation rules (pure plain JS, zero DOM/Node/network APIs).
// Runs authoritatively on the Node server at 20 Hz and locally for client prediction.

import {
  BASE_MOVE_SPEED,
  COLORS,
  DEFAULT_SETTINGS,
  ENABLE_WIN_CONDITIONS,
  HATS,
  IMPOSTOR_ROLES,
  IN_GAME_PICKABLE_ROLES,
  KILL_DISTANCES,
  LOBBY_PICKABLE_ROLES,
  MAX_PLAYERS,
  MIN_PLAYERS,
  OUTFITS,
  PLAYER_RADIUS,
  SNAPSHOT_INTERVAL_MS,
  TEST_MODE,
  sanitizeSettings,
} from "./config.js";
import { LOBBY_MAP, SKELD_MAP, SKELD_ROOMS, getRoomAt, rectSegments } from "./skeld-map.js";

export const AMONGUS_EVENTS = Object.freeze([
  "in", // high-frequency movement input: [dx, dy]
  "set_setting", // host updates a single setting
  "set_dress", // player changes color/hat/outfit
  "pick_role", // TEST_MODE: lobby role dropdown
  "start_match", // host starts match on The Skeld
  "return_lobby", // host returns match to Dropship lobby
  "kill", // impostor kill { targetId }
  "report", // report body { bodyId }
  "emergency", // press emergency button
  "vote", // cast vote { targetId: id | "skip" }
  "task_start", // start task timer { taskId }
  "task_complete", // finish task { taskId }
  "vent_enter", // enter nearest vent
  "vent_exit", // exit current vent
  "vent_move", // move to connected vent { ventId }
  "sabotage", // impostor triggers sabotage { type, room? }
  "sabotage_fix", // fix sabotage { type, station?, code? }
  "watch_cams", // toggle security cameras { active }
  "watch_admin", // toggle admin map { active }
  "ability_vitals", // Scientist toggle vitals { active }
  "ability_track", // Tracker track player { targetId }
  "ability_protect", // Guardian Angel shield { targetId }
  "ability_shift", // Shapeshifter transform { targetId | null }
  "ability_vanish", // Phantom toggle invisible
  "meeting_chat", // alive-only or ghost-only chat message { text }
  // TEST_MODE events (ignored on server when TEST_MODE === false)
  "test_action",
]);

function shuffle(list, randomFn) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(randomFn() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function getActiveMap(state) {
  return state.phase === "lobby" ? LOBBY_MAP : SKELD_MAP;
}

// ---------------------------------------------------------------------------
// Collision & Movement (smooth wall-sliding + anti-tunneling sub-stepping)
// ---------------------------------------------------------------------------

export function resolveCircleRect(x, y, r, rect) {
  const closestX = Math.max(rect.x, Math.min(x, rect.x + rect.w));
  const closestY = Math.max(rect.y, Math.min(y, rect.y + rect.h));
  const dx = x - closestX;
  const dy = y - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq >= r * r) return { x, y, collided: false };
  if (distSq > 0.0001) {
    const dist = Math.sqrt(distSq);
    const push = r - dist;
    return { x: x + (dx / dist) * push, y: y + (dy / dist) * push, collided: true };
  }

  const left = x - rect.x;
  const right = rect.x + rect.w - x;
  const top = y - rect.y;
  const bottom = rect.y + rect.h - y;
  const m = Math.min(left, right, top, bottom);
  if (m === left) return { x: rect.x - r, y, collided: true };
  if (m === right) return { x: rect.x + rect.w + r, y, collided: true };
  if (m === top) return { x, y: rect.y - r, collided: true };
  return { x, y: rect.y + rect.h + r, collided: true };
}


export function resolveCircleSegment(x, y, r, seg) {
  const sx = seg.x2 - seg.x1;
  const sy = seg.y2 - seg.y1;
  const lenSq = sx * sx + sy * sy;
  if (lenSq < 0.0001) return { x, y, collided: false };
  const t = Math.max(0, Math.min(1, ((x - seg.x1) * sx + (y - seg.y1) * sy) / lenSq));
  const closestX = seg.x1 + t * sx;
  const closestY = seg.y1 + t * sy;
  const dx = x - closestX;
  const dy = y - closestY;
  const distSq = dx * dx + dy * dy;
  if (distSq >= r * r) return { x, y, collided: false };
  if (distSq > 0.0001) {
    const dist = Math.sqrt(distSq);
    const push = r - dist;
    return { x: x + (dx / dist) * push, y: y + (dy / dist) * push, collided: true };
  }
  // Exactly on segment: push along normal
  const len = Math.sqrt(lenSq);
  return { x: x + (-sy / len) * r, y: y + (sx / len) * r, collided: true };
}

export function getClosedDoorRects(map, doorTimers = {}, now = 0) {
  if (!map || !Array.isArray(map.doors)) return [];
  return map.doors.filter((d) => (doorTimers[d.id] || 0) > now);
}

export function stepPosition(x, y, dx, dy, speedPx, dtSec, map, noclip = false, closedDoors = []) {
  const len = Math.hypot(dx, dy);
  if (len < 0.001) return { x, y, moving: false };
  if (len > 1) {
    dx /= len;
    dy /= len;
  }

  const totalDist = Math.hypot(dx * speedPx * dtSec, dy * speedPx * dtSec);
  const steps = Math.max(1, Math.ceil(totalDist / (PLAYER_RADIUS * 0.5)));
  const stepX = (dx * speedPx * dtSec) / steps;
  const stepY = (dy * speedPx * dtSec) / steps;

  let nx = x;
  let ny = y;
  const blockers = noclip ? [] : [...(map.walls || []), ...closedDoors];
  const segBlockers = noclip ? [] : (map.collisionSegments || []);

  for (let s = 0; s < steps; s++) {
    nx += stepX;
    ny += stepY;
    if (blockers.length > 0) {
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < blockers.length; i++) {
          const w = blockers[i];
          // Quick AABB reject before exact circle test
          if (
            nx + PLAYER_RADIUS < w.x ||
            nx - PLAYER_RADIUS > w.x + w.w ||
            ny + PLAYER_RADIUS < w.y ||
            ny - PLAYER_RADIUS > w.y + w.h
          ) {
            continue;
          }
          const res = resolveCircleRect(nx, ny, PLAYER_RADIUS, w);
          if (res.collided) {
            nx = res.x;
            ny = res.y;
          }
        }
      }
    }
    if (segBlockers.length > 0) {
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < segBlockers.length; i++) {
          const seg = segBlockers[i];
          const minX = seg.x1 < seg.x2 ? seg.x1 : seg.x2;
          const maxX = seg.x1 > seg.x2 ? seg.x1 : seg.x2;
          const minY = seg.y1 < seg.y2 ? seg.y1 : seg.y2;
          const maxY = seg.y1 > seg.y2 ? seg.y1 : seg.y2;
          if (
            nx + PLAYER_RADIUS < minX ||
            nx - PLAYER_RADIUS > maxX ||
            ny + PLAYER_RADIUS < minY ||
            ny - PLAYER_RADIUS > maxY
          ) {
            continue;
          }
          const res = resolveCircleSegment(nx, ny, PLAYER_RADIUS, seg);
          if (res.collided) {
            nx = res.x;
            ny = res.y;
          }
        }
      }
    }
  }

  nx = Math.max(PLAYER_RADIUS, Math.min(map.width - PLAYER_RADIUS, nx));
  ny = Math.max(PLAYER_RADIUS, Math.min(map.height - PLAYER_RADIUS, ny));

  return { x: Math.round(nx * 10) / 10, y: Math.round(ny * 10) / 10, moving: true };
}

// ---------------------------------------------------------------------------
// 2D Raycasting & Line-of-Sight (used by server anti-cheat & client fog mask)
// ---------------------------------------------------------------------------

export function getActiveWallSegments(map, closedDoors = []) {
  const segs = map.wallSegments ? [...map.wallSegments] : [];
  for (const d of closedDoors) {
    segs.push(...rectSegments(d));
  }
  return segs;
}

export function segmentIntersects(ax, ay, bx, by, cx, cy, dx, dy) {
  const rx = bx - ax;
  const ry = by - ay;
  const sx = dx - cx;
  const sy = dy - cy;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-8) return false;
  const t = ((cx - ax) * sy - (cy - ay) * sx) / denom;
  const u = ((cx - ax) * ry - (cy - ay) * rx) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

export function hasLineOfSight(x1, y1, x2, y2, segments) {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (
      Math.max(s.x1, s.x2) < minX ||
      Math.min(s.x1, s.x2) > maxX ||
      Math.max(s.y1, s.y2) < minY ||
      Math.min(s.y1, s.y2) > maxY
    ) {
      continue;
    }
    if (segmentIntersects(x1, y1, x2, y2, s.x1, s.y1, s.x2, s.y2)) {
      return false;
    }
  }
  return true;
}

export function getVisionRadiusPx(viewer, settings, sabotage) {
  if (!viewer || !viewer.alive) return 9999; // Ghosts see whole map
  const isImp = IMPOSTOR_ROLES.includes(viewer.role);
  const base = isImp ? settings.impostorVision : settings.crewmateVision;
  if (!isImp && sabotage && sabotage.type === "lights") {
    return 105; // tight circle during Lights sabotage
  }
  return Math.max(110, Math.min(900, 210 * base));
}

// ---------------------------------------------------------------------------
// Roles & Task Assignment
// ---------------------------------------------------------------------------

function firstAvailableColor(takenSet) {
  for (const c of COLORS) {
    if (!takenSet.has(c.id)) return c.id;
  }
  return COLORS[0].id;
}

export function assignRoles(players, settings, randomFn = Math.random) {
  const result = new Map();
  const remaining = [];
  let pickedImpostors = 0;

  if (TEST_MODE) {
    for (const p of players) {
      const pick = p.pickedRole || "random";
      if (pick !== "random" && LOBBY_PICKABLE_ROLES.includes(pick)) {
        result.set(p.id, pick);
        if (IMPOSTOR_ROLES.includes(pick)) pickedImpostors++;
      } else {
        remaining.push(p);
      }
    }
  } else {
    remaining.push(...players);
  }

  const shuffled = shuffle(remaining, randomFn);
  const targetImpostors = Math.max(0, settings.impostorCount - pickedImpostors);
  const maxImpAllowed = Math.min(targetImpostors, shuffled.length);

  const impRolePool = [];
  for (const [role, count, chance] of [
    ["shapeshifter", settings.shapeshifterCount, settings.shapeshifterChance],
    ["phantom", settings.phantomCount, settings.phantomChance],
    ["viper", settings.viperCount, settings.viperChance],
  ]) {
    for (let i = 0; i < count; i++) {
      if (randomFn() * 100 < chance) impRolePool.push(role);
    }
  }
  const shuffledImpRoles = shuffle(impRolePool, randomFn);
  for (let i = 0; i < maxImpAllowed; i++) {
    result.set(shuffled[i].id, shuffledImpRoles[i] || "impostor");
  }

  const crewPlayers = shuffled.slice(maxImpAllowed);
  const crewRolePool = [];
  for (const [role, count, chance] of [
    ["engineer", settings.engineerCount, settings.engineerChance],
    ["scientist", settings.scientistCount, settings.scientistChance],
    ["tracker", settings.trackerCount, settings.trackerChance],
    ["noisemaker", settings.noisemakerCount, settings.noisemakerChance],
  ]) {
    for (let i = 0; i < count; i++) {
      if (randomFn() * 100 < chance) crewRolePool.push(role);
    }
  }
  const shuffledCrewRoles = shuffle(crewRolePool, randomFn);
  for (let i = 0; i < crewPlayers.length; i++) {
    result.set(crewPlayers[i].id, shuffledCrewRoles[i] || "crewmate");
  }
  return result;
}

const WIRE_ORDER = ["wire_elec", "wire_stor", "wire_admin", "wire_nav", "wire_cafe", "wire_sec"];
const DOWNLOAD_STARTS = ["download_data", "download_comms", "download_elec", "download_nav", "download_weapons"];
const DIVERT_TARGETS = [
  "accept_power_comms", "accept_power_lower", "accept_power_nav", "accept_power_o2",
  "accept_power_sec", "accept_power_shields", "accept_power_upper", "accept_power_weapons",
];

function pickRandom(arr, randomFn) {
  return arr[Math.floor(randomFn() * arr.length) % arr.length];
}

function buildPlayerTasks(settings, sharedCommonIds, randomFn) {
  const shortPool = shuffle(SKELD_MAP.tasks.filter((t) => t.kind === "short"), randomFn);
  const longPool = shuffle(SKELD_MAP.tasks.filter((t) => t.kind === "long"), randomFn);
  const picked = [
    ...sharedCommonIds.map((id) => SKELD_MAP.tasks.find((t) => t.id === id)).filter(Boolean),
    ...shortPool.slice(0, settings.shortTasks),
    ...longPool.slice(0, settings.longTasks),
  ];
  return picked.map((t) => {
    if (t.id === "wire_elec") {
      const chosenIdxs = shuffle([0, 1, 2, 3, 4, 5], randomFn).slice(0, 3).sort((a, b) => a - b);
      const chain = chosenIdxs.map((i) => WIRE_ORDER[i]);
      return { id: chain[0], done: false, startedAt: 0, chain: chain.slice(1) };
    }
    if (t.id === "download_data") {
      const startId = pickRandom(DOWNLOAD_STARTS, randomFn);
      return { id: startId, done: false, startedAt: 0, chain: ["upload_data"] };
    }
    if (t.id === "divert_power") {
      const targetId = pickRandom(DIVERT_TARGETS, randomFn);
      return { id: "divert_power", done: false, startedAt: 0, chain: [targetId] };
    }
    if (t.id === "clean_vent") {
      const v = pickRandom(SKELD_MAP.vents, randomFn);
      return { id: "clean_vent", done: false, startedAt: 0, ventId: v.id };
    }
    return { id: t.id, done: false, startedAt: 0 };
  });
}

function computeTaskProgress(players) {
  let total = 0;
  let done = 0;
  for (const p of players) {
    if (IMPOSTOR_ROLES.includes(p.role)) continue;
    if (p.isBot || p.connected === false) continue;
    for (const t of p.tasks || []) {
      total++;
      if (t.done) done++;
    }
  }
  return { total, done, ratio: total > 0 ? done / total : 0 };
}

export function checkWinConditions(state) {
  if (!ENABLE_WIN_CONDITIONS || !state || state.phase === "lobby" || state.phase === "ended") {
    return null;
  }
  const active = (state.players || []).filter((p) => p.connected !== false);
  const aliveImps = active.filter((p) => p.alive && IMPOSTOR_ROLES.includes(p.role)).length;
  const aliveCrew = active.filter((p) => p.alive && !IMPOSTOR_ROLES.includes(p.role)).length;

  // Crew wins if all Impostors are eliminated
  if (aliveImps === 0 && active.some((p) => IMPOSTOR_ROLES.includes(p.role))) {
    return { winner: "crew", reason: "All Impostors eliminated" };
  }
  // Crew wins if all tasks are completed
  const prog = computeTaskProgress(state.players || []);
  if (prog.total > 0 && prog.done >= prog.total) {
    return { winner: "crew", reason: "All tasks completed" };
  }
  // Impostors win if living Impostors equal or outnumber living Crewmates
  if (aliveImps > 0 && aliveImps >= aliveCrew) {
    return { winner: "impostor", reason: "Impostors outnumbered the Crew" };
  }
  return null;
}

function applyWinIfNeeded(state, overrideWin = null) {
  if (!ENABLE_WIN_CONDITIONS) return state;
  const win = overrideWin || checkWinConditions(state);
  if (!win) return state;
  return {
    ...state,
    phase: "ended",
    winResult: win,
    sabotage: null,
    meeting: null,
    doorTimers: {},
    bannerText: "",
    bannerUntil: 0,
    players: state.players.map((p) => ({
      ...p,
      moving: false,
      vx: 0,
      vy: 0,
      ventId: null,
      ventUntil: 0,
      watchingCams: false,
      inAdmin: false,
      vitalsActive: false,
    })),
    dirty: true,
  };
}

function makeFreshMatchPlayer(p, idx, role, tasks, settings, now) {
  const spawn = SKELD_MAP.spawns[idx % SKELD_MAP.spawns.length];
  return {
    ...p,
    role,
    alive: true,
    x: spawn.x,
    y: spawn.y,
    facing: 1,
    vx: 0,
    vy: 0,
    moving: false,
    ventId: null,
    ventUntil: 0,
    ventCdUntil: 0,
    killCdUntil: IMPOSTOR_ROLES.includes(role) ? now + settings.killCooldown * 1000 : 0,
    emergencyLeft: settings.emergencyMeetings,
    tasks,
    watchingCams: false,
    inAdmin: false,
    vitalsActive: false,
    vitalsBattery: settings.scientistBattery,
    vitalsCdUntil: 0,
    trackTargetId: null,
    trackUntil: 0,
    trackCdUntil: 0,
    trackUsesLeft: settings.trackerUses,
    shieldedUntil: 0,
    protectCdUntil: 0,
    shiftTargetId: null,
    shiftUntil: 0,
    shiftCdUntil: 0,
    vanishUntil: 0,
    vanishCdUntil: 0,
    noclip: false,
  };
}

// ---------------------------------------------------------------------------
// State Lifecycle
// ---------------------------------------------------------------------------

export function createInitialState(input, maybeOptions = {}, maybeContext = {}) {
  const isContextObj = input && !Array.isArray(input) && Array.isArray(input.players);
  const players = isContextObj ? input.players : input;
  const options = isContextObj ? (input.options || maybeOptions || {}) : (maybeOptions || {});
  const context = isContextObj ? input : (maybeContext || {});
  if (!Array.isArray(players) || players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) {
    throw new Error(`Among Us requires ${MIN_PLAYERS} to ${MAX_PLAYERS} players.`);
  }

  const now = typeof context.now === "number" ? context.now : Date.now();
  const takenColors = new Set();

  const gamePlayers = players.map((p, idx) => {
    const spawn = LOBBY_MAP.spawns[idx % LOBBY_MAP.spawns.length];
    const color = firstAvailableColor(takenColors);
    takenColors.add(color);
    return {
      id: p.id,
      name: p.name || p.nickname || p.displayName || `Player ${idx + 1}`,
      connected: p.connected !== false,
      isBot: false,
      x: spawn.x,
      y: spawn.y,
      facing: 1,
      vx: 0,
      vy: 0,
      moving: false,
      color,
      hat: "none",
      outfit: "none",
      alive: true,
      role: "crewmate",
      pickedRole: "random",
      tasks: [],
      noclip: false,
    };
  });

  const ownerId =
    players.find((p) => p.isOwner)?.id ||
    context.ownerId ||
    gamePlayers[0].id;

  return {
    phase: "lobby", // "lobby" | "playing" | "meeting_discuss" | "meeting_vote" | "meeting_eject"
    ownerId,
    settings: sanitizeSettings(options.settings || DEFAULT_SETTINGS, gamePlayers.length),
    players: gamePlayers,
    inputs: {},
    bodies: [], // { id, playerId, color, x, y, acid, dissolveAt, createdAt }
    evidence: [], // shapeshifter evidence blobs
    alerts: [], // noisemaker / shield flash alerts
    visualEffects: [], // { id, type, x, y, until }
    sabotage: null, // { type, endsAt?, code?, o2Fixed?, reactorHolders? }
    sabotageCdUntil: 0,
    doorTimers: {}, // doorId -> reopenAtMs
    emergencyCdUntil: 0,
    meeting: null, // { callerId, bodyId, votes, endsAt, ejectedId, ejectText, result }
    chat: [], // { id, from, name, ghost, text, at }
    taskBarAtMeeting: { total: 0, done: 0, ratio: 0 },
    bannerText: "",
    bannerUntil: 0,
    matchNumber: 0,
    botCounter: 0,
    lastTickAt: now,
    lastSnapshotAt: now,
    dirty: true,
  };
}

function startMeeting(state, callerId, bodyId, now) {
  const discussMs = state.settings.discussionTime * 1000;
  const voteMs = state.settings.votingTime * 1000;
  const nextPlayers = state.players.map((p, idx) => {
    const sp = SKELD_MAP.spawns[idx % SKELD_MAP.spawns.length];
    return {
      ...p,
      x: sp.x,
      y: sp.y,
      moving: false,
      vx: 0,
      vy: 0,
      ventId: null,
      watchingCams: false,
      vitalsActive: false,
      vanishUntil: 0,
      shiftTargetId: null,
      shiftUntil: 0,
    };
  });

  // Pre-cast skip votes for bots
  const votes = {};
  for (const p of nextPlayers) {
    if (p.isBot && p.alive) votes[p.id] = "skip";
  }

  return {
    ...state,
    phase: discussMs > 0 ? "meeting_discuss" : "meeting_vote",
    players: nextPlayers,
    inputs: {},
    bodies: [],
    sabotage: null,
    taskBarAtMeeting: computeTaskProgress(nextPlayers),
    meeting: {
      callerId,
      bodyId: bodyId || null,
      votes,
      endsAt: discussMs > 0 ? now + discussMs : voteMs > 0 ? now + voteMs : 0,
      ejectedId: null,
      ejectText: "",
      tally: null,
    },
    bannerText: bodyId ? "DEAD BODY REPORTED!" : "EMERGENCY MEETING!",
    bannerUntil: now + 2600,
    dirty: true,
  };
}

function finalizeVotes(state, now) {
  const m = state.meeting;
  if (!m) return state;
  const counts = {};
  for (const target of Object.values(m.votes)) {
    counts[target] = (counts[target] || 0) + 1;
  }

  let bestTarget = null;
  let bestCount = 0;
  let tied = false;
  for (const [target, count] of Object.entries(counts)) {
    if (count > bestCount) {
      bestTarget = target;
      bestCount = count;
      tied = false;
    } else if (count === bestCount) {
      tied = true;
    }
  }

  let ejectedId = null;
  let ejectText = "No one was ejected. (Skipped)";
  let nextPlayers = state.players;

  if (tied) {
    ejectText = "No one was ejected. (Tie)";
  } else if (bestTarget && bestTarget !== "skip") {
    const targetPlayer = state.players.find((p) => p.id === bestTarget);
    if (targetPlayer) {
      ejectedId = targetPlayer.id;
      const wasImp = IMPOSTOR_ROLES.includes(targetPlayer.role);
      ejectText = state.settings.confirmEjects
        ? `${targetPlayer.name} was ${wasImp ? "An Impostor" : "not An Impostor"}.`
        : `${targetPlayer.name} was ejected.`;
      nextPlayers = state.players.map((p) =>
        p.id === ejectedId ? { ...p, alive: false } : p,
      );
    }
  }

  // Note: ENABLE_WIN_CONDITIONS is false, so game always continues after ejection!
  return {
    ...state,
    phase: "meeting_eject",
    players: nextPlayers,
    meeting: { ...m, ejectedId, ejectText, tally: counts, endsAt: now + 5200 },
    dirty: true,
  };
}

function resumeFromMeeting(state, now) {
  const nextPlayers = state.players.map((p) => ({
    ...p,
    killCdUntil: IMPOSTOR_ROLES.includes(p.role) ? now + state.settings.killCooldown * 1000 : p.killCdUntil,
  }));
  return applyWinIfNeeded({
    ...state,
    phase: "playing",
    players: nextPlayers,
    meeting: null,
    emergencyCdUntil: now + state.settings.emergencyCooldown * 1000,
    sabotageCdUntil: now + 10_000,
    dirty: true,
  });
}

// ---------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------

export function reduce(state, event, context = {}) {
  if (!state || typeof event !== "object") throw new Error("Invalid game event.");
  const actor = state.players.find((p) => p.id === event.from);
  if (!actor) throw new Error("Player not in game.");
  const now = typeof context.now === "number" ? context.now : Date.now();
  const randomFn = typeof context.random === "function" ? context.random : Math.random;
  const isHost = (context.ownerId || state.ownerId) === actor.id;
  const data = event.data || {};

  // High-frequency movement input
  if (event.name === "in") {
    let dx = 0;
    let dy = 0;
    if (Array.isArray(data) && data.length >= 2) {
      dx = Number(data[0]) || 0;
      dy = Number(data[1]) || 0;
    } else if (typeof data === "object") {
      dx = Number(data.dx) || 0;
      dy = Number(data.dy) || 0;
    }
    dx = Math.max(-1, Math.min(1, dx));
    dy = Math.max(-1, Math.min(1, dy));
    return { state: { ...state, inputs: { ...state.inputs, [actor.id]: [dx, dy] } }, silent: true };
  }

  if (event.name === "set_setting") {
    if (!isHost) throw new Error("Only the host can edit game settings.");
    if (state.phase !== "lobby") throw new Error("Settings can only be changed in the lobby.");
    if (typeof data.key !== "string" || !(data.key in DEFAULT_SETTINGS)) {
      throw new Error(`Unknown setting: ${data.key}`);
    }
    const nextSettings = sanitizeSettings({ ...state.settings, [data.key]: data.value }, state.players.length);
    return { state: { ...state, settings: nextSettings, dirty: true } };
  }

  if (event.name === "set_dress") {
    const nextPlayers = state.players.map((p) => {
      if (p.id !== actor.id) return p;
      const updated = { ...p };
      if (typeof data.color === "string" && COLORS.some((c) => c.id === data.color)) {
        if (state.players.some((o) => o.id !== actor.id && o.color === data.color)) {
          throw new Error("That color is already taken by another player.");
        }
        updated.color = data.color;
      }
      if (typeof data.hat === "string" && HATS.some((h) => h.id === data.hat)) updated.hat = data.hat;
      if (typeof data.outfit === "string" && OUTFITS.some((o) => o.id === data.outfit)) updated.outfit = data.outfit;
      return updated;
    });
    return { state: { ...state, players: nextPlayers, dirty: true } };
  }

  // TEST_MODE lobby role picker
  if (event.name === "pick_role") {
    if (!TEST_MODE) return { state, silent: true };
    const role = String(data.role || "random");
    if (!LOBBY_PICKABLE_ROLES.includes(role)) throw new Error(`Invalid role pick: ${role}`);
    return {
      state: {
        ...state,
        players: state.players.map((p) => (p.id === actor.id ? { ...p, pickedRole: role } : p)),
        dirty: true,
      },
    };
  }

  if (event.name === "start_match") {
    if (!isHost) throw new Error("Only the host can start the match.");
    if (state.phase !== "lobby") throw new Error("Match already started.");
    if (state.players.length < MIN_PLAYERS || state.players.length > MAX_PLAYERS) {
      throw new Error(`Need ${MIN_PLAYERS}-${MAX_PLAYERS} players to start.`);
    }

    const roleMap = assignRoles(state.players, state.settings, randomFn);
    const commonPool = shuffle(SKELD_MAP.tasks.filter((t) => t.kind === "common"), randomFn);
    const sharedCommonIds = commonPool.slice(0, state.settings.commonTasks).map((t) => t.id);

    const nextPlayers = state.players.map((p, idx) =>
      makeFreshMatchPlayer(
        p,
        idx,
        roleMap.get(p.id) || "crewmate",
        buildPlayerTasks(state.settings, sharedCommonIds, randomFn),
        state.settings,
        now,
      ),
    );

    return {
      state: {
        ...state,
        phase: "playing",
        matchNumber: state.matchNumber + 1,
        players: nextPlayers,
        inputs: {},
        bodies: [],
        evidence: [],
        alerts: [],
        visualEffects: [],
        sabotage: null,
        sabotageCdUntil: now + 10_000,
        doorTimers: {},
        emergencyCdUntil: now + state.settings.emergencyCooldown * 1000,
        meeting: null,
        chat: [],
        taskBarAtMeeting: { total: 0, done: 0, ratio: 0 },
        bannerText: "",
        bannerUntil: 0,
        dirty: true,
      },
    };
  }

  if (event.name === "return_lobby") {
    if (!isHost) throw new Error("Only the host can return to the lobby.");
    const nextPlayers = state.players.map((p, idx) => {
      const sp = LOBBY_MAP.spawns[idx % LOBBY_MAP.spawns.length];
      return {
        ...p,
        alive: true,
        x: sp.x,
        y: sp.y,
        vx: 0,
        vy: 0,
        moving: false,
        ventId: null,
        watchingCams: false,
        vitalsActive: false,
        shiftTargetId: null,
        vanishUntil: 0,
        noclip: false,
      };
    });
    return {
      state: {
        ...state,
        phase: "lobby",
        players: nextPlayers,
        inputs: {},
        bodies: [],
        evidence: [],
        alerts: [],
        visualEffects: [],
        sabotage: null,
        doorTimers: {},
        meeting: null,
        bannerText: "",
        dirty: true,
      },
    };
  }

  // Kill (Impostor / Shapeshifter / Phantom / Viper)
  if (event.name === "kill") {
    if (state.phase !== "playing") throw new Error("Cannot kill now.");
    if (!actor.alive || !IMPOSTOR_ROLES.includes(actor.role)) throw new Error("Only alive Impostors can kill.");
    if (actor.ventId) throw new Error("Cannot kill from inside a vent.");
    if (actor.role === "phantom" && (actor.vanishUntil || 0) > now) throw new Error("Cannot kill while invisible. Appear first.");
    if ((actor.killCdUntil || 0) > now) throw new Error("Kill is on cooldown.");

    const target = state.players.find((p) => p.id === data.targetId);
    if (!target || !target.alive || target.id === actor.id) throw new Error("Invalid kill target.");
    if (IMPOSTOR_ROLES.includes(target.role)) throw new Error("Cannot kill another Impostor.");
    if (target.ventId) throw new Error("Target is inside a vent.");

    const range = KILL_DISTANCES[state.settings.killDistance] || KILL_DISTANCES.short;
    if (Math.hypot(target.x - actor.x, target.y - actor.y) > range + 14) {
      throw new Error("Target is out of kill range.");
    }

    // Guardian Angel shield block!
    if ((target.shieldedUntil || 0) > now) {
      const nextPlayers = state.players.map((p) => {
        if (p.id === actor.id) return { ...p, killCdUntil: now + Math.round(state.settings.killCooldown * 500), vanishUntil: 0 };
        if (p.id === target.id) return { ...p, shieldedUntil: 0 };
        return p;
      });
      return {
        state: {
          ...state,
          players: nextPlayers,
          alerts: [...state.alerts, { id: `sh_${now}`, type: "shield_flash", playerId: target.id, x: target.x, y: target.y, until: now + 2000 }],
          dirty: true,
        },
      };
    }

    const isViper = actor.role === "viper";
    const body = {
      id: `b_${target.id}_${now}`,
      playerId: target.id,
      color: target.color,
      x: target.x,
      y: target.y,
      acid: isViper,
      dissolveAt: isViper ? now + state.settings.viperDissolveTime * 1000 : 0,
      createdAt: now,
    };

    const alerts = [...state.alerts];
    if (target.role === "noisemaker") {
      alerts.push({
        id: `nm_${now}`,
        type: "noisemaker",
        bodyId: body.id,
        x: target.x,
        y: target.y,
        includeImpostors: state.settings.noisemakerAlertImpostors,
        until: now + state.settings.noisemakerAlertDuration * 1000,
      });
    }

    const nextPlayers = state.players.map((p) => {
      if (p.id === actor.id) {
        return {
          ...p,
          x: target.x,
          y: target.y,
          killCdUntil: now + state.settings.killCooldown * 1000,
          vanishUntil: 0, // attacking breaks Phantom invisibility
        };
      }
      if (p.id === target.id) return { ...p, alive: false, watchingCams: false, vitalsActive: false, ventId: null };
      return p;
    });

    const killEffects = [
      ...(state.visualEffects || []),
      {
        id: `kill_${target.id}_${now}`,
        type: "kill_anim",
        x: target.x,
        y: target.y,
        color: target.color,
        attackerId: actor.id,
        targetId: target.id,
        until: now + 550,
      },
    ];
    return {
      state: applyWinIfNeeded({
        ...state,
        players: nextPlayers,
        bodies: [...state.bodies, body],
        alerts,
        visualEffects: killEffects,
        dirty: true,
      }),
    };
  }

  // Report dead body
  if (event.name === "report") {
    if (state.phase !== "playing" || !actor.alive) throw new Error("Cannot report now.");
    const body = state.bodies.find((b) => b.id === data.bodyId) ||
      state.bodies.find((b) => Math.hypot(b.x - actor.x, b.y - actor.y) <= 105);
    if (!body) throw new Error("No dead body in range.");
    if (Math.hypot(body.x - actor.x, body.y - actor.y) > 120) throw new Error("Body is too far away.");
    return { state: startMeeting(state, actor.id, body.id, now) };
  }

  // Emergency button
  if (event.name === "emergency") {
    if (state.phase !== "playing" || !actor.alive) throw new Error("Cannot call meeting now.");
    if (state.sabotage) throw new Error("Cannot call meeting during a sabotage.");
    if ((state.emergencyCdUntil || 0) > now) throw new Error("Emergency button is on cooldown.");
    if ((actor.emergencyLeft || 0) <= 0) throw new Error("No emergency meetings left.");
    const btn = SKELD_MAP.stations.find((s) => s.id === "emergency_btn");
    if (Math.hypot(btn.x - actor.x, btn.y - actor.y) > 95) throw new Error("Walk to the Cafeteria button.");

    const nextPlayers = state.players.map((p) =>
      p.id === actor.id ? { ...p, emergencyLeft: Math.max(0, (p.emergencyLeft || 1) - 1) } : p,
    );
    return { state: startMeeting({ ...state, players: nextPlayers }, actor.id, null, now) };
  }

  // Voting
  if (event.name === "vote") {
    if (state.phase !== "meeting_vote") throw new Error("Voting is not open right now.");
    if (!actor.alive) throw new Error("Ghosts cannot vote.");
    const targetId = String(data.targetId || "skip");
    if (targetId !== "skip") {
      const target = state.players.find((p) => p.id === targetId && p.alive);
      if (!target) throw new Error("Invalid vote target.");
    }
    const votes = { ...state.meeting.votes, [actor.id]: targetId };
    let nextState = { ...state, meeting: { ...state.meeting, votes }, dirty: true };
    const alivePlayers = nextState.players.filter((p) => p.alive);
    if (alivePlayers.every((p) => votes[p.id])) {
      nextState = finalizeVotes(nextState, now);
    }
    return { state: nextState };
  }

  // Meeting chat (alive speaks to alive; ghosts speak to ghosts only)
  if (event.name === "meeting_chat") {
    const text = String(data.text || "").trim().slice(0, 200);
    if (!text) return { state, silent: true };
    const msg = {
      id: `m_${now}_${Math.floor(randomFn() * 9999)}`,
      from: actor.id,
      name: actor.name,
      ghost: !actor.alive,
      text,
      at: now,
    };
    return { state: { ...state, chat: [...state.chat.slice(-60), msg], dirty: true } };
  }

  // Tasks (server checks proximity + minimum plausible duration)
  if (event.name === "task_start") {
    if (state.phase !== "playing") throw new Error("Not in match.");
    if (IMPOSTOR_ROLES.includes(actor.role)) throw new Error("Impostors cannot do tasks.");
    const taskDef = SKELD_MAP.tasks.find((t) => t.id === data.taskId);
    if (!taskDef) throw new Error("Unknown task.");
    const taskObj = (actor.tasks || []).find((t) => t.id === data.taskId);
    let targetX = taskDef.x;
    let targetY = taskDef.y;
    let assignedVentId = null;
    if (data.taskId === "clean_vent" && taskObj && taskObj.ventId) {
      const vDef = SKELD_MAP.vents.find((v) => v.id === taskObj.ventId);
      if (vDef) { targetX = vDef.x; targetY = vDef.y; assignedVentId = vDef.id; }
    }
    if (Math.hypot(targetX - actor.x, targetY - actor.y) > 95) throw new Error("Move closer to the task.");

    let kickedAny = false;
    const nextPlayers = state.players.map((p) => {
      if (assignedVentId && p.ventId === assignedVentId) {
        kickedAny = true;
        return { ...p, ventId: null, ventUntil: 0 };
      }
      if (p.id !== actor.id) return p;
      return {
        ...p,
        tasks: (p.tasks || []).map((t) => (t.id === data.taskId ? { ...t, startedAt: now } : t)),
      };
    });
    let visualEffects = state.visualEffects;
    let dirty = kickedAny;
    let bannerText = kickedAny ? "VENT OCCUPIED — PLAYER EJECTED!" : state.bannerText;
    let bannerUntil = kickedAny ? now + 2200 : state.bannerUntil;
    if (state.settings.visualTasks && taskDef.visual) {
      visualEffects = [
        ...state.visualEffects.filter((v) => !(v.playerId === actor.id && v.type === taskDef.id)),
        { id: `ve_${actor.id}_${taskDef.id}_${now}`, type: taskDef.id, playerId: actor.id, x: targetX, y: targetY, until: now + 15000 },
      ];
      dirty = true;
    }
    return { state: { ...state, players: nextPlayers, visualEffects, bannerText, bannerUntil, dirty: dirty || state.dirty }, silent: !dirty };
  }

  if (event.name === "task_cancel") {
    const visualEffects = state.visualEffects.filter((v) => v.playerId !== actor.id);
    if (visualEffects.length === state.visualEffects.length) return { state, silent: true };
    return { state: { ...state, visualEffects, dirty: true } };
  }

  const TASK_CHAINS = {
    wire_elec: "wire_stor",
    wire_stor: "wire_cafe",
    download_data: "upload_data",
    divert_power: "accept_power",
    align_engine: "align_engine_lower",
    empty_garbage_cafe: "empty_garbage",
    empty_chute_o2: "empty_chute_storage",
    fuel_storage_1: "fuel_lower",
    fuel_lower: "fuel_storage_2",
    fuel_storage_2: "fuel_upper",
  };
  if (event.name === "task_complete") {
    if (state.phase !== "playing") throw new Error("Not in match.");
    if (IMPOSTOR_ROLES.includes(actor.role)) throw new Error("Impostors cannot complete tasks.");
    const taskDef = SKELD_MAP.tasks.find((t) => t.id === data.taskId);
    if (!taskDef) throw new Error("Unknown task.");
    const taskObj = (actor.tasks || []).find((t) => t.id === data.taskId);
    if (!taskObj) throw new Error("Task not assigned to you.");
    let targetX = taskDef.x;
    let targetY = taskDef.y;
    if (data.taskId === "clean_vent" && taskObj.ventId) {
      const vDef = SKELD_MAP.vents.find((v) => v.id === taskObj.ventId);
      if (vDef) { targetX = vDef.x; targetY = vDef.y; }
    }
    if (Math.hypot(targetX - actor.x, targetY - actor.y) > 110) throw new Error("Too far from task station.");
    if (taskObj.done) return { state, silent: true };
    if (taskObj.startedAt && now - taskObj.startedAt < 400) {
      throw new Error("Task completed too fast.");
    }

    const nextPlayers = state.players.map((p) => {
      if (data.taskId === "clean_vent" && taskObj.ventId && p.ventId === taskObj.ventId) {
        return { ...p, ventId: null, ventUntil: 0 };
      }
      if (p.id !== actor.id) return p;
      const nextBattery = p.role === "scientist" ? state.settings.scientistBattery : p.vitalsBattery;
      return {
        ...p,
        vitalsBattery: nextBattery,
        tasks: p.tasks.map((t) => {
          if (t.id !== data.taskId) return t;
          if (Array.isArray(t.chain) && t.chain.length > 0) {
            return { id: t.chain[0], done: false, startedAt: 0, chain: t.chain.slice(1), showArrow: true };
          }
          const nextId = TASK_CHAINS[t.id];
          if (nextId) return { id: nextId, done: false, startedAt: 0, showArrow: true };
          return { ...t, done: true, showArrow: false };
        }),
      };
    });
    const visualEffects = state.visualEffects.filter((v) => !(v.playerId === actor.id && v.type === taskDef.id));
    const stopOnComplete = new Set([
      "clear_asteroids",
      "empty_garbage",
      "empty_garbage_cafe",
      "empty_chute_o2",
      "empty_chute_storage",
    ]);
    if (state.settings.visualTasks && taskDef.visual && !stopOnComplete.has(taskDef.id)) {
      const dur = taskDef.id === "prime_shields" ? 6000 : 2500;
      visualEffects.push({ id: `ve_${actor.id}_${taskDef.id}_${now}`, type: taskDef.id, playerId: actor.id, x: taskDef.x, y: taskDef.y, until: now + dur });
    }
    return { state: applyWinIfNeeded({ ...state, players: nextPlayers, visualEffects, dirty: true }) };
  }

  // Vents (Impostors + Engineers; blocked for Engineers during Comms)
  if (event.name === "vent_enter") {
    if (state.phase !== "playing" || !actor.alive) throw new Error("Cannot vent now.");
    const isImp = IMPOSTOR_ROLES.includes(actor.role);
    const isEng = actor.role === "engineer";
    if (!isImp && !isEng) throw new Error("You cannot use vents.");
    if (isEng && state.sabotage && state.sabotage.type === "comms") {
      throw new Error("Comms sabotage disables Engineer vents.");
    }
    if (isEng && (actor.ventCdUntil || 0) > now) throw new Error("Vent is on cooldown.");
    const vent = SKELD_MAP.vents.find((v) => Math.hypot(v.x - actor.x, v.y - actor.y) <= 70);
    if (!vent) throw new Error("No vent nearby.");
    const dirtyVentTask = (actor.tasks || []).find((t) => t.id === "clean_vent" && !t.done && t.ventId === vent.id);
    if (dirtyVentTask) throw new Error("Clean this vent before using it.");
    const ventUntil =
      isEng && state.settings.engineerMaxVentTime > 0
        ? now + state.settings.engineerMaxVentTime * 1000
        : 0;
    const nextPlayers = state.players.map((p) =>
      p.id === actor.id ? { ...p, x: vent.x, y: vent.y, ventId: vent.id, ventUntil, moving: false } : p,
    );
    const vjIn = [
      ...(state.visualEffects || []),
      {
        id: `vj_in_${actor.id}_${now}`,
        type: "vent_jump",
        x: vent.x,
        y: vent.y,
        color: actor.color,
        hat: actor.hat,
        outfit: actor.outfit,
        dir: "in",
        until: now + 450,
      },
    ];
    return { state: { ...state, players: nextPlayers, visualEffects: vjIn, dirty: true } };
  }

  if (event.name === "vent_exit") {
    if (!actor.ventId) return { state, silent: true };
    const isEng = actor.role === "engineer";
    const exitVent = SKELD_MAP.vents.find((v) => v.id === actor.ventId);
    const nextPlayers = state.players.map((p) =>
      p.id === actor.id
        ? { ...p, ventId: null, ventUntil: 0, ventCdUntil: isEng ? now + state.settings.engineerCooldown * 1000 : 0 }
        : p,
    );
    const vjOut = exitVent
      ? [
          ...(state.visualEffects || []),
          {
            id: `vj_out_${actor.id}_${now}`,
            type: "vent_jump",
            x: exitVent.x,
            y: exitVent.y,
            color: actor.color,
            hat: actor.hat,
            outfit: actor.outfit,
            dir: "out",
            until: now + 450,
          },
        ]
      : state.visualEffects || [];
    return { state: { ...state, players: nextPlayers, visualEffects: vjOut, dirty: true } };
  }

  if (event.name === "vent_move") {
    if (!actor.ventId) throw new Error("Not in a vent.");
    const cur = SKELD_MAP.vents.find((v) => v.id === actor.ventId);
    if (!cur || !cur.links.includes(data.ventId)) throw new Error("Vent not connected.");
    const dest = SKELD_MAP.vents.find((v) => v.id === data.ventId);
    const nextPlayers = state.players.map((p) =>
      p.id === actor.id ? { ...p, x: dest.x, y: dest.y, ventId: dest.id } : p,
    );
    return { state: { ...state, players: nextPlayers, dirty: true } };
  }

  // Sabotages
  if (event.name === "sabotage") {
    if (state.phase !== "playing" || !IMPOSTOR_ROLES.includes(actor.role)) {
      throw new Error("Only Impostors can sabotage.");
    }
    if (actor.ventId) throw new Error("Cannot sabotage while inside a vent.");
    const type = String(data.type || "");
    if (type === "doors") {
      const room = String(data.room || "cafeteria");
      const nextDoors = { ...state.doorTimers };
      for (const d of SKELD_MAP.doors) {
        if (d.room === room) nextDoors[d.id] = now + 10_000;
      }
      return { state: { ...state, doorTimers: nextDoors, dirty: true } };
    }
    if (state.sabotage) throw new Error("A sabotage is already active.");
    if ((state.sabotageCdUntil || 0) > now) throw new Error("Sabotage is on cooldown.");
    const sab = createSabotage(type, now, randomFn);
    return { state: { ...state, sabotage: sab, sabotageCdUntil: now + 30_000, dirty: true } };
  }

  if (event.name === "sabotage_fix") {
    if (state.phase !== "playing" || !state.sabotage) return { state, silent: true };
    const sab = state.sabotage;
    if (data.type && data.type !== sab.type) return { state, silent: true };
    if (sab.type === "lights" || sab.type === "comms") {
      return { state: { ...state, sabotage: null, bannerText: `${sab.type.toUpperCase()} RESTORED`, bannerUntil: now + 1800, dirty: true } };
    }
    if (sab.type === "o2") {
      const fixed = { ...(sab.o2Fixed || {}) };
      if (data.station === "sab_o2_o2" || data.station === "sab_o2_admin") {
        fixed[data.station] = true;
      }
      if (fixed.sab_o2_o2 && fixed.sab_o2_admin) {
        return { state: { ...state, sabotage: null, bannerText: "O2 RESTORED", bannerUntil: now + 1800, dirty: true } };
      }
      return { state: { ...state, sabotage: { ...sab, o2Fixed: fixed }, dirty: true } };
    }
    if (sab.type === "reactor") {
      const aliveActive = state.players.filter((p) => p.alive && !p.isBot).length;
      const needed = aliveActive < 3 ? 1 : 2; // 1-person fix when < 3 living active players
      const holders = new Set(sab.reactorHolders || []);
      if (data.hold === false) holders.delete(actor.id);
      else holders.add(actor.id);
      if (holders.size >= needed) {
        return { state: { ...state, sabotage: null, bannerText: "REACTOR STABILIZED", bannerUntil: now + 1800, dirty: true } };
      }
      return { state: { ...state, sabotage: { ...sab, reactorHolders: [...holders] }, dirty: true } };
    }
    return { state, silent: true };
  }

  // Security cameras toggle
  if (event.name === "watch_cams") {
    const active = Boolean(data.active) && !(state.sabotage && state.sabotage.type === "comms");
    return {
      state: {
        ...state,
        players: state.players.map((p) => (p.id === actor.id ? { ...p, watchingCams: active, moving: false } : p)),
        inputs: active ? { ...state.inputs, [actor.id]: [0, 0] } : state.inputs,
        dirty: true,
      },
    };
  }

  if (event.name === "watch_admin") {
    const active = Boolean(data.active) && !(state.sabotage && state.sabotage.type === "comms");
    return {
      state: {
        ...state,
        players: state.players.map((p) => (p.id === actor.id ? { ...p, inAdmin: active, moving: false } : p)),
        dirty: true,
      },
      silent: true,
    };
  }

  // Role abilities
  if (event.name === "ability_vitals") {
    if (actor.role !== "scientist" || !actor.alive) throw new Error("Scientist only.");
    if (state.sabotage && state.sabotage.type === "comms") throw new Error("Disabled during Comms sabotage.");
    const active = Boolean(data.active) && actor.vitalsBattery > 0 && (actor.vitalsCdUntil || 0) <= now;
    return {
      state: {
        ...state,
        players: state.players.map((p) => (p.id === actor.id ? { ...p, vitalsActive: active } : p)),
        dirty: true,
      },
    };
  }

  if (event.name === "ability_track") {
    if (actor.role !== "tracker" || !actor.alive) throw new Error("Tracker only.");
    if ((actor.trackCdUntil || 0) > now) throw new Error("Track on cooldown.");
    if ((actor.trackUsesLeft || 0) <= 0) throw new Error("No track uses left.");
    const target = state.players.find((p) => p.id === data.targetId && p.alive && p.id !== actor.id);
    if (!target) throw new Error("Invalid track target.");
    return {
      state: {
        ...state,
        players: state.players.map((p) =>
          p.id === actor.id
            ? {
                ...p,
                trackTargetId: target.id,
                trackUntil: now + state.settings.trackerDuration * 1000,
                trackCdUntil: now + state.settings.trackerCooldown * 1000,
                trackUsesLeft: Math.max(0, (p.trackUsesLeft || 1) - 1),
              }
            : p,
        ),
        dirty: true,
      },
    };
  }

  if (event.name === "ability_protect") {
    if (actor.role !== "guardian_angel" || actor.alive) throw new Error("Guardian Angel ghost only.");
    if (state.sabotage && state.sabotage.type === "comms") throw new Error("Disabled during Comms sabotage.");
    if ((actor.protectCdUntil || 0) > now) throw new Error("Protect on cooldown.");
    const target = state.players.find((p) => p.id === data.targetId && p.alive);
    if (!target) throw new Error("Invalid protect target.");
    return {
      state: {
        ...state,
        players: state.players.map((p) => {
          if (p.id === actor.id) return { ...p, protectCdUntil: now + state.settings.guardianAngelCooldown * 1000 };
          if (p.id === target.id) return { ...p, shieldedUntil: now + state.settings.guardianAngelDuration * 1000 };
          return p;
        }),
        dirty: true,
      },
    };
  }

  if (event.name === "ability_shift") {
    if (actor.role !== "shapeshifter" || !actor.alive) throw new Error("Shapeshifter only.");
    if (!data.targetId) {
      const fx = [
        ...(state.visualEffects || []),
        { id: `sh_rev_${actor.id}_${now}`, type: "color_splash", x: actor.x, y: actor.y, color: actor.color, until: now + 900 },
      ];
      return {
        state: {
          ...state,
          visualEffects: fx,
          players: state.players.map((p) =>
            p.id === actor.id
              ? { ...p, shiftTargetId: null, shiftUntil: 0, shiftCdUntil: now + state.settings.shapeshifterCooldown * 1000 }
              : p,
          ),
          dirty: true,
        },
      };
    }
    if ((actor.shiftCdUntil || 0) > now) throw new Error("Shapeshift on cooldown.");
    const target = state.players.find((p) => p.id === data.targetId && p.id !== actor.id);
    if (!target) throw new Error("Invalid shapeshift target.");
    const evList = state.settings.shapeshifterEvidence
      ? [...state.evidence, { id: `ev_${now}`, x: actor.x, y: actor.y, color: actor.color, until: now + 35_000 }]
      : state.evidence;
    const shiftFx = [
      ...(state.visualEffects || []),
      { id: `sh_go_${actor.id}_${now}`, type: "color_splash", x: actor.x, y: actor.y, color: actor.color, until: now + 900 },
    ];
    return {
      state: {
        ...state,
        evidence: evList,
        visualEffects: shiftFx,
        players: state.players.map((p) =>
          p.id === actor.id
            ? {
                ...p,
                shiftTargetId: target.id,
                shiftUntil: state.settings.shapeshifterDuration > 0 ? now + state.settings.shapeshifterDuration * 1000 : 0,
                shiftCdUntil: now + state.settings.shapeshifterCooldown * 1000,
              }
            : p,
        ),
        dirty: true,
      },
    };
  }

  if (event.name === "ability_vanish") {
    if (actor.role !== "phantom" || !actor.alive) throw new Error("Phantom only.");
    const isVanished = (actor.vanishUntil || 0) > now;
    const wantAppear = data.mode === "appear" || (!data.mode && isVanished);
    if (wantAppear) {
      if (!isVanished) return { state, silent: true };
      return {
        state: {
          ...state,
          players: state.players.map((p) => (p.id === actor.id ? { ...p, vanishUntil: 0 } : p)),
          visualEffects: [
            ...state.visualEffects,
            { id: `pa_${actor.id}_${now}`, type: "phantom_appear", playerId: actor.id, color: actor.color, x: actor.x, y: actor.y, until: now + 900 },
          ],
          dirty: true,
        },
      };
    }
    if (isVanished) return { state, silent: true };
    if ((actor.vanishCdUntil || 0) > now) throw new Error("Vanish on cooldown.");
    return {
      state: {
        ...state,
        players: state.players.map((p) =>
          p.id === actor.id
            ? {
                ...p,
                vanishUntil: now + state.settings.phantomDuration * 1000,
                vanishCdUntil: now + state.settings.phantomCooldown * 1000,
              }
            : p,
        ),
        visualEffects: [
          ...state.visualEffects,
          { id: `pv_${actor.id}_${now}`, type: "phantom_vanish", playerId: actor.id, color: actor.color, x: actor.x, y: actor.y, until: now + 900 },
        ],
        dirty: true,
      },
    };
  }

  // TEST_MODE actions (strictly validated; ignored when TEST_MODE === false)
  if (event.name === "test_action") {
    if (!TEST_MODE) return { state, silent: true };
    return handleTestAction(state, actor, data, now, randomFn);
  }

  throw new Error(`Unknown event: ${event.name}`);
}

function createSabotage(type, now, randomFn) {
  if (type === "reactor") return { type: "reactor", endsAt: now + 30_000, reactorHolders: [] };
  if (type === "o2") {
    const code = String(10000 + Math.floor(randomFn() * 90000));
    return { type: "o2", endsAt: now + 30_000, code, o2Fixed: {} };
  }
  if (type === "lights") return { type: "lights", endsAt: 0 };
  if (type === "comms") return { type: "comms", endsAt: 0 };
  throw new Error(`Unknown sabotage type: ${type}`);
}

// TEST_MODE: server-side handlers for the collapsible Test Tools panel
function handleTestAction(state, actor, data, now, randomFn) {
  const act = String(data.action || "");
  if (act === "role") {
    const role = String(data.role || "crewmate");
    if (!IN_GAME_PICKABLE_ROLES.includes(role)) throw new Error("Invalid role.");
    const alive = role === "guardian_angel" ? false : actor.alive;
    return {
      state: {
        ...state,
        players: state.players.map((p) =>
          p.id === actor.id
            ? {
                ...p,
                role,
                alive,
                killCdUntil: 0,
                ventCdUntil: 0,
                shiftCdUntil: 0,
                vanishCdUntil: 0,
                trackCdUntil: 0,
                protectCdUntil: 0,
                vitalsBattery: state.settings.scientistBattery,
              }
            : p,
        ),
        dirty: true,
      },
    };
  }
  if (act === "revive") {
    return { state: { ...state, players: state.players.map((p) => (p.id === actor.id ? { ...p, alive: true } : p)), dirty: true } };
  }
  if (act === "kill_self") {
    const body = { id: `b_${actor.id}_${now}`, playerId: actor.id, color: actor.color, x: actor.x, y: actor.y, acid: false, dissolveAt: 0, createdAt: now };
    return {
      state: {
        ...state,
        players: state.players.map((p) => (p.id === actor.id ? { ...p, alive: false, watchingCams: false, vitalsActive: false, ventId: null } : p)),
        bodies: [...state.bodies, body],
        dirty: true,
      },
    };
  }
  if (act === "reset_cd") {
    return {
      state: {
        ...state,
        sabotageCdUntil: 0,
        emergencyCdUntil: 0,
        players: state.players.map((p) =>
          p.id === actor.id
            ? {
                ...p,
                killCdUntil: 0,
                ventCdUntil: 0,
                vitalsCdUntil: 0,
                vitalsBattery: state.settings.scientistBattery,
                trackCdUntil: 0,
                trackUsesLeft: state.settings.trackerUses,
                protectCdUntil: 0,
                shiftCdUntil: 0,
                vanishCdUntil: 0,
              }
            : p,
        ),
        dirty: true,
      },
    };
  }
  if (act === "finish_tasks") {
    return {
      state: {
        ...state,
        players: state.players.map((p) =>
          p.id === actor.id ? { ...p, tasks: (p.tasks || []).map((t) => ({ ...t, done: true })) } : p,
        ),
        dirty: true,
      },
    };
  }
  if (act === "reset_tasks") {
    return {
      state: {
        ...state,
        players: state.players.map((p) => ({ ...p, tasks: (p.tasks || []).map((t) => ({ ...t, done: false })) })),
        dirty: true,
      },
    };
  }
  if (act === "teleport") {
    const rm = SKELD_ROOMS.find((r) => r.id === data.room);
    if (!rm) throw new Error("Unknown room.");
    return {
      state: {
        ...state,
        players: state.players.map((p) => (p.id === actor.id ? { ...p, x: rm.cx, y: rm.cy, ventId: null } : p)),
        dirty: true,
      },
    };
  }
  if (act === "noclip") {
    return {
      state: {
        ...state,
        players: state.players.map((p) => (p.id === actor.id ? { ...p, noclip: !p.noclip } : p)),
        dirty: true,
      },
    };
  }
  if (act === "spawn_bot") {
    if (state.players.length >= MAX_PLAYERS) throw new Error("Room already at 16 players.");
    const taken = new Set(state.players.map((p) => p.color));
    const idx = state.botCounter + 1;
    const bot = {
      id: `bot_${idx}_${now}`,
      name: `Bot ${idx}`,
      connected: true,
      isBot: true,
      x: actor.x + 36,
      y: actor.y,
      facing: 1,
      vx: 0,
      vy: 0,
      moving: false,
      color: firstAvailableColor(taken),
      hat: "none",
      outfit: "none",
      alive: true,
      role: "crewmate",
      pickedRole: "crewmate",
      tasks: [],
      noclip: false,
    };
    return { state: { ...state, botCounter: idx, players: [...state.players, bot], dirty: true } };
  }
  if (act === "remove_bots") {
    return { state: { ...state, players: state.players.filter((p) => !p.isBot), dirty: true } };
  }
  if (act === "meeting") {
    return { state: startMeeting(state, actor.id, null, now) };
  }
  if (act === "sabotage") {
    const sab = createSabotage(String(data.type || "lights"), now, randomFn);
    return { state: { ...state, sabotage: sab, dirty: true } };
  }
  throw new Error(`Unknown test action: ${act}`);
}

// ---------------------------------------------------------------------------
// 20 Hz Simulation Tick
// ---------------------------------------------------------------------------

export function tick(state, context = {}) {
  const now = typeof context.now === "number" ? context.now : Date.now();
  const rawDt = (now - (state.lastTickAt || now)) / 1000;
  const dtSec = Math.max(0, Math.min(0.1, rawDt));

  let dirty = state.dirty;
  let phase = state.phase;
  let meeting = state.meeting;
  let sabotage = state.sabotage;
  let bannerText = state.bannerText;
  let bannerUntil = state.bannerUntil;

  // Meeting phase timers
  if (phase === "meeting_discuss" && meeting && meeting.endsAt > 0 && now >= meeting.endsAt) {
    phase = "meeting_vote";
    const voteMs = state.settings.votingTime * 1000;
    meeting = { ...meeting, endsAt: voteMs > 0 ? now + voteMs : 0 };
    dirty = true;
  } else if (phase === "meeting_vote" && meeting && meeting.endsAt > 0 && now >= meeting.endsAt) {
    const finalized = finalizeVotes({ ...state, phase, meeting }, now);
    return { state: { ...finalized, lastTickAt: now, lastSnapshotAt: now, dirty: false }, changed: true };
  } else if (phase === "meeting_eject" && meeting && now >= meeting.endsAt) {
    const resumed = resumeFromMeeting({ ...state, phase, meeting }, now);
    return { state: { ...resumed, lastTickAt: now, lastSnapshotAt: now, dirty: false }, changed: true };
  }

  // Sabotage timer expiry (ends game for Impostors when ENABLE_WIN_CONDITIONS is true)
  if (sabotage && sabotage.endsAt > 0 && now >= sabotage.endsAt) {
    const expiredType = sabotage.type;
    if (ENABLE_WIN_CONDITIONS && (expiredType === "reactor" || expiredType === "o2")) {
      const reason = expiredType === "reactor" ? "Reactor melted down" : "Oxygen depleted";
      return { state: applyWinIfNeeded({ ...state, sabotage: null }, { winner: "impostor", reason }), changed: true };
    }
    sabotage = null;
    bannerText = "Sabotage timer expired";
    bannerUntil = now + 3500;
    dirty = true;
  }

  // Viper dissolving bodies
  const bodies = state.bodies.filter((b) => !b.dissolveAt || now < b.dissolveAt);
  if (bodies.length !== state.bodies.length) dirty = true;

  // Expire alerts, evidence, visual effects
  const alerts = state.alerts.filter((a) => now < a.until);
  const evidence = state.evidence.filter((e) => now < e.until);
  const visualEffects = state.visualEffects.filter((v) => now < v.until);
  if (alerts.length !== state.alerts.length || evidence.length !== state.evidence.length || visualEffects.length !== state.visualEffects.length) {
    dirty = true;
  }

  // Clear expired banner
  if (bannerText && bannerUntil > 0 && now >= bannerUntil) {
    bannerText = "";
    bannerUntil = 0;
    dirty = true;
  }

  // Reopen expired doors
  let doorTimers = state.doorTimers;
  let doorsChanged = false;
  for (const [id, until] of Object.entries(doorTimers)) {
    if (until <= now) {
      if (!doorsChanged) doorTimers = { ...doorTimers };
      delete doorTimers[id];
      doorsChanged = true;
    }
  }
  if (doorsChanged) dirty = true;

  const map = getActiveMap({ phase });
  const closedDoors = getClosedDoorRects(map, doorTimers, now);
  const speedPx = BASE_MOVE_SPEED * (state.settings.playerSpeed || 1.25);

  let movedAny = false;
  const nextPlayers = state.players.map((p) => {
    let updated = p;

    // Pause kill cooldown while Impostor is inside a vent or using cams/admin/vitals
    if (IMPOSTOR_ROLES.includes(updated.role) && updated.killCdUntil > now && (updated.ventId || updated.watchingCams || updated.inAdmin || updated.vitalsActive)) {
      updated = { ...updated, killCdUntil: updated.killCdUntil + dt * 1000 };
    }
    // Auto-expire shapeshift, vanish, engineer vent timer, tracker
    if (p.shiftUntil && now >= p.shiftUntil) {
      updated = { ...updated, shiftTargetId: null, shiftUntil: 0, shiftCdUntil: now + state.settings.shapeshifterCooldown * 1000 };
      movedAny = true;
    }
    if (p.vanishUntil && now >= p.vanishUntil) {
      updated = { ...updated, vanishUntil: 0 };
      movedAny = true;
    }
    if (p.ventUntil && p.ventId && now >= p.ventUntil) {
      updated = { ...updated, ventId: null, ventUntil: 0, ventCdUntil: now + state.settings.engineerCooldown * 1000 };
      movedAny = true;
    }
    if (p.trackUntil && now >= p.trackUntil) {
      updated = { ...updated, trackTargetId: null, trackUntil: 0 };
      movedAny = true;
    }
    // Scientist battery drain / recharge
    if (p.role === "scientist" && phase === "playing") {
      if (p.vitalsActive) {
        const nb = Math.max(0, (p.vitalsBattery || 0) - dtSec);
        if (nb <= 0) {
          updated = { ...updated, vitalsBattery: 0, vitalsActive: false, vitalsCdUntil: now + state.settings.scientistCooldown * 1000 };
          movedAny = true;
        } else {
          updated = { ...updated, vitalsBattery: Math.round(nb * 10) / 10 };
        }
      } else if ((p.vitalsCdUntil || 0) <= now && (p.vitalsBattery || 0) < state.settings.scientistBattery) {
        updated = { ...updated, vitalsBattery: Math.min(state.settings.scientistBattery, (p.vitalsBattery || 0) + dtSec * 1.5) };
      }
    }

    // Movement simulation (lobby + playing only; locked when in vent / watching cams / bot)
    const canMove = (phase === "lobby" || phase === "playing") && !updated.ventId && !updated.watchingCams && !updated.isBot;
    const inp = canMove ? state.inputs[p.id] : null;
    const dx = inp ? inp[0] : 0;
    const dy = inp ? inp[1] : 0;

    if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
      if (updated.moving || updated.vx !== 0 || updated.vy !== 0) {
        updated = { ...updated, moving: false, vx: 0, vy: 0 };
        movedAny = true;
      }
      return updated;
    }

    const res = stepPosition(
      updated.x,
      updated.y,
      dx,
      dy,
      speedPx,
      dtSec,
      map,
      Boolean((TEST_MODE && updated.noclip) || !updated.alive),
      closedDoors,
    );
    const facing = dx < -0.05 ? -1 : dx > 0.05 ? 1 : updated.facing;
    if (res.x !== updated.x || res.y !== updated.y || !updated.moving || facing !== updated.facing) {
      movedAny = true;
      updated = {
        ...updated,
        x: res.x,
        y: res.y,
        facing,
        vx: Math.round(dx * speedPx),
        vy: Math.round(dy * speedPx),
        moving: true,
      };
    }
    return updated;
  });

  const nextState = {
    ...state,
    phase,
    meeting,
    sabotage,
    bodies,
    alerts,
    evidence,
    visualEffects,
    doorTimers,
    bannerText,
    bannerUntil,
    players: movedAny ? nextPlayers : state.players,
    lastTickAt: now,
    dirty: dirty || movedAny,
  };

  const sinceSnap = now - (state.lastSnapshotAt || 0);
  if (nextState.dirty && sinceSnap >= SNAPSHOT_INTERVAL_MS) {
    nextState.lastSnapshotAt = now;
    nextState.dirty = false;
    return { state: nextState, changed: true };
  }
  return { state: nextState, changed: false };
}

// ---------------------------------------------------------------------------
// Server-Side Visibility Filtering & Anti-Cheat Snapshot Builder
// ---------------------------------------------------------------------------

export function getPublicState(state, viewerId) {
  const now = state.lastTickAt || Date.now();
  const viewer = state.players.find((p) => p.id === viewerId);
  const viewerAlive = viewer ? viewer.alive : true;
  const viewerIsImpostor = Boolean(viewer && IMPOSTOR_ROLES.includes(viewer.role));
  const map = getActiveMap(state);
  const closedDoors = getClosedDoorRects(map, state.doorTimers, now);
  const segs = state.phase === "playing" ? getActiveWallSegments(map, closedDoors) : [];
  const visionRadius = getVisionRadiusPx(viewer, state.settings, state.sabotage);

  const canSeePoint = (x, y, pad = 0) => {
    if (state.phase !== "playing" || !viewer || !viewerAlive) return true;
    const dist = Math.hypot(x - viewer.x, y - viewer.y);
    if (dist > visionRadius + pad) return false;
    return hasLineOfSight(viewer.x, viewer.y, x, y, segs);
  };

  // Cameras feed visibility (allows seeing entities near any of the 4 hallway cameras)
  const canSeeViaCams = (x, y) => {
    if (!viewer || !viewer.watchingCams || (state.sabotage && state.sabotage.type === "comms")) return false;
    return SKELD_MAP.cameras.some((c) => Math.hypot(x - c.x, y - c.y) <= 560);
  };

  // Admin map room counts + colored dots (alive players incl. vents; no dead bodies; disabled during Comms)
  const adminCounts = {};
  const adminDots = {};
  if (state.phase === "playing" && !(state.sabotage && state.sabotage.type === "comms")) {
    for (const p of state.players) {
      if (!p.alive) continue;
      const rm = getRoomAt(SKELD_MAP, p.x, p.y);
      if (rm) {
        adminCounts[rm.id] = (adminCounts[rm.id] || 0) + 1;
        adminDots[rm.id] = adminDots[rm.id] || [];
        adminDots[rm.id].push(p.color);
      }
    }
  }

  // Visible players (anti-cheat: omit hidden player positions completely!)
  const publicPlayers = state.players.map((p) => {
    const isSelf = p.id === viewerId;
    const isImp = IMPOSTOR_ROLES.includes(p.role);
    const isGhost = !p.alive;
    const isInvisible = Boolean(p.vanishUntil && p.vanishUntil > now);
    const inMeeting = state.phase.startsWith("meeting_");

    let visible = true;
    if (state.phase === "playing" && !isSelf) {
      if (isGhost && viewerAlive) visible = false;
      else if (isInvisible && !viewerIsImpostor && viewerAlive) visible = false;
      else if (p.ventId && viewerAlive) visible = false;
      else if (!canSeePoint(p.x, p.y, 34) && !canSeeViaCams(p.x, p.y)) visible = false;
    }

    // Shapeshift disguise
    const disguise = p.shiftTargetId ? state.players.find((o) => o.id === p.shiftTargetId) : null;
    const showDisguise = Boolean(disguise && (isSelf || !(viewerIsImpostor && isImp)));

    return {
      id: p.id,
      name: showDisguise ? disguise.name : p.name,
      connected: p.connected,
      isBot: Boolean(p.isBot),
      color: showDisguise ? disguise.color : p.color,
      hat: showDisguise ? disguise.hat : p.hat,
      outfit: showDisguise ? disguise.outfit : p.outfit,
      alive: p.alive,
      visible,
      // Only send coordinates when visible (or during meetings/lobby/vitals)
      x: visible || inMeeting || state.phase === "lobby" ? p.x : null,
      y: visible || inMeeting || state.phase === "lobby" ? p.y : null,
      vx: visible ? p.vx || 0 : 0,
      vy: visible ? p.vy || 0 : 0,
      facing: p.facing,
      moving: visible ? p.moving : false,
      inVent: Boolean(p.ventId),
      invisible: isInvisible,
      shielded: Boolean(p.shieldedUntil > now && (!viewerIsImpostor || state.settings.guardianAngelVisibleToImpostors || isSelf)),
      role: state.phase !== "lobby" && (state.phase === "ended" || isSelf || (viewerIsImpostor && isImp)) ? p.role : null,
      isImpostorTeam: state.phase !== "lobby" && viewerIsImpostor && isImp,
      // Self-only private fields
      pickedRole: TEST_MODE && isSelf ? p.pickedRole : undefined,
      ventId: isSelf ? p.ventId : undefined,
      ventCdMs: isSelf ? Math.max(0, (p.ventCdUntil || 0) - now) : 0,
      ventRemainMs: isSelf && p.ventUntil ? Math.max(0, p.ventUntil - now) : 0,
      killCdMs: isSelf ? Math.max(0, (p.killCdUntil || 0) - now) : 0,
      emergencyLeft: isSelf ? p.emergencyLeft || 0 : 0,
      watchingCams: isSelf ? Boolean(p.watchingCams) : false,
      vitalsActive: isSelf ? Boolean(p.vitalsActive) : false,
      vitalsBattery: isSelf ? Math.round((p.vitalsBattery || 0) * 10) / 10 : 0,
      vitalsCdMs: isSelf ? Math.max(0, (p.vitalsCdUntil || 0) - now) : 0,
      trackUsesLeft: isSelf ? p.trackUsesLeft || 0 : 0,
      trackCdMs: isSelf ? Math.max(0, (p.trackCdUntil || 0) - now) : 0,
      protectCdMs: isSelf ? Math.max(0, (p.protectCdUntil || 0) - now) : 0,
      isShifted: isSelf ? Boolean(p.shiftTargetId) : false,
      shiftCdMs: isSelf ? Math.max(0, (p.shiftCdUntil || 0) - now) : 0,
      vanishCdMs: isSelf ? Math.max(0, (p.vanishCdUntil || 0) - now) : 0,
      noclip: TEST_MODE && isSelf ? Boolean(p.noclip) : false,
    };
  });

  // Tracker live ping (even outside LoS!)
  let trackPing = null;
  if (viewer && viewer.trackTargetId && (viewer.trackUntil || 0) > now) {
    const tgt = state.players.find((p) => p.id === viewer.trackTargetId);
    if (tgt && tgt.alive) {
      trackPing = { id: tgt.id, name: tgt.name, x: tgt.x, y: tgt.y };
    }
  }

  // Visible dead bodies (anti-cheat filtered!)
  const visibleBodies = state.bodies.filter((b) => canSeePoint(b.x, b.y) || canSeeViaCams(b.x, b.y));

  // Task bar update rule
  const realProgress = computeTaskProgress(state.players);
  const taskProgress =
    state.settings.taskBarUpdates === "never"
      ? null
      : state.settings.taskBarUpdates === "meetings"
        ? state.taskBarAtMeeting
        : realProgress;

  // Hide task list during Comms sabotage for Crewmates
  const commsDown = Boolean(state.sabotage && state.sabotage.type === "comms");
  const myTasks =
    !viewer || (commsDown && !viewerIsImpostor) ? [] : viewer.tasks || [];

  // Visible chat (living players never see ghost messages!)
  const visibleChat = state.chat.filter((m) => !m.ghost || !viewerAlive);

  // Anonymous voting hide
  let publicMeeting = null;
  if (state.meeting) {
    publicMeeting = {
      ...state.meeting,
      votes:
        state.settings.anonymousVotes && state.phase !== "meeting_eject"
          ? Object.fromEntries(Object.keys(state.meeting.votes).map((k) => [k, "voted"]))
          : state.meeting.votes,
      votedIds: Object.keys(state.meeting.votes),
      remainMs: state.meeting.endsAt > 0 ? Math.max(0, state.meeting.endsAt - now) : 0,
    };
  }

  return {
    phase: state.phase,
    ownerId: state.ownerId,
    testMode: TEST_MODE,
    enableWinConditions: ENABLE_WIN_CONDITIONS,
    winResult: state.winResult || null,
    settings: state.settings,
    matchNumber: state.matchNumber,
    youId: viewerId,
    visionRadius,
    serverNow: now,
    players: publicPlayers,
    bodies: visibleBodies,
    evidence: state.evidence.filter((e) => canSeePoint(e.x, e.y)),
    alerts: state.alerts.filter((a) => {
      if (a.type !== "noisemaker") return true;
      if (commsDown) return false;
      return !viewerIsImpostor || a.includeImpostors;
    }),
    visualEffects: state.visualEffects,
    sabotage: state.sabotage
      ? {
          ...state.sabotage,
          remainMs: state.sabotage.endsAt > 0 ? Math.max(0, state.sabotage.endsAt - now) : 0,
        }
      : null,
    sabotageCdMs: Math.max(0, (state.sabotageCdUntil || 0) - now),
    emergencyCdMs: Math.max(0, (state.emergencyCdUntil || 0) - now),
    closedDoorIds: closedDoors.map((d) => d.id),
    camsActive: state.players.some((p) => p.watchingCams),
    adminCounts,
    adminDots,
    tasks: myTasks,
    taskProgress,
    trackPing,
    meeting: publicMeeting,
    chat: visibleChat,
    bannerText: state.bannerText,
  };
}

export function onPlayerLeave(state, playerId) {
  const nextInputs = { ...state.inputs };
  delete nextInputs[playerId];
  return {
    state: applyWinIfNeeded({
      ...state,
      inputs: nextInputs,
      players: state.players.map((p) =>
        p.id === playerId
          ? {
              ...p,
              connected: false,
              moving: false,
              vx: 0,
              vy: 0,
              ventId: null,
              ventUntil: 0,
              watchingCams: false,
              inAdmin: false,
              vitalsActive: false,
            }
          : p,
      ),
      dirty: true,
    }),
  };
}
