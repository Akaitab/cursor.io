// Pure, portable rules for Mafia.
// Zero DOM, Node-only, storage, or network code. Safe to run on Node or a phone host.
//
// Roles:
//   < 8 players:  1 Mafia, 1 Doctor, rest Citizens
//   >= 8 players: 2 Mafia, 2 Doctors, rest Citizens
//
// Phases:
//   night_sleep -> mafia_turn -> doctor_turn (if any doctor alive) -> day_wake
//   -> discussion -> voting -> (back to night_sleep or finished)

export const MAFIA_CONFIG = Object.freeze({
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 16,
  NIGHT_ANIM_MS: 3_500,
  SLEEP_DELAY_MS: 5_000,
  DAY_ANIM_MS: 4_000,
});

export const MAFIA_EVENTS = Object.freeze({
  MAFIA_KILL: "mafia_kill",
  DOCTOR_SAVE: "doctor_save",
  START_VOTING: "start_voting",
  VOTE: "vote",
  FINISH_VOTING: "finish_voting",
});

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

export function getRoleCounts(playerCount) {
  const mafiaCount = playerCount >= 8 ? 2 : 1;
  const doctorCount = playerCount >= 8 ? 2 : 1;
  const citizenCount = Math.max(0, playerCount - mafiaCount - doctorCount);
  return { mafiaCount, doctorCount, citizenCount };
}

function aliveByRole(state, role) {
  return state.players.filter((p) => p.alive && !p.left && p.role === role);
}

function alivePlayers(state) {
  return state.players.filter((p) => p.alive && !p.left);
}

function checkWinner(state) {
  const aliveMafia = aliveByRole(state, "mafia").length;
  const aliveGood = alivePlayers(state).length - aliveMafia;
  if (aliveMafia === 0) return "citizens";
  if (aliveMafia >= aliveGood) return "mafia";
  return null;
}

function enterDayWake(state, at) {
  const killTargetId = state.nightKillTargetId;
  const savedSet = new Set(Object.values(state.doctorChoices || {}));
  let killedId = null;
  if (killTargetId && !savedSet.has(killTargetId)) {
    const target = state.players.find((p) => p.id === killTargetId && p.alive);
    if (target) {
      target.alive = false;
      killedId = target.id;
    }
  }

  state.lastNightOutcome = {
    killedId,
    saved: Boolean(killTargetId && savedSet.has(killTargetId)),
  };

  const killedPlayer = killedId ? state.players.find((p) => p.id === killedId) : null;
  state.phase = "day_wake";
  state.phaseEndsAt = at + MAFIA_CONFIG.DAY_ANIM_MS;
  state.lastAction = {
    seq: bumpSeq(state),
    type: "day_wake",
    killedId,
    killedName: killedPlayer ? killedPlayer.nickname : null,
    narration: killedPlayer
      ? `Morning has arrived. ${killedPlayer.nickname} was eliminated during the night.`
      : "Morning has arrived. Everyone survived the night!",
    at,
  };
}

function startNightSleep(state, at) {
  state.round = (state.round || 0) + 1;
  state.phase = "night_sleep";
  state.phaseEndsAt = at + MAFIA_CONFIG.NIGHT_ANIM_MS;
  state.mafiaChoices = {};
  state.doctorChoices = {};
  state.nightKillTargetId = null;
  state.votes = {};
  state.lastDayOutcome = null;
  state.lastAction = {
    seq: bumpSeq(state),
    type: "night_sleep",
    narration: "Night falls. Everyone goes to sleep.",
    at,
  };
}

function resolveDayVotes(state, at) {
  const counts = {};
  for (const p of alivePlayers(state)) {
    counts[p.id] = 0;
  }
  let skipCount = 0;
  for (const voterId of Object.keys(state.votes)) {
    const choice = state.votes[voterId];
    if (choice === "skip") {
      skipCount += 1;
    } else if (counts[choice] !== undefined) {
      counts[choice] += 1;
    }
  }

  let maxVotes = skipCount;
  for (const c of Object.values(counts)) {
    if (c > maxVotes) maxVotes = c;
  }

  const topPlayers = Object.keys(counts).filter((id) => counts[id] === maxVotes);
  const skipTied = skipCount === maxVotes;

  if (maxVotes === 0 || skipTied || topPlayers.length !== 1) {
    state.lastDayOutcome = { eliminatedId: null, skipped: true };
    state.lastAction = {
      seq: bumpSeq(state),
      type: "vote_skip",
      narration: skipTied && topPlayers.length === 0
        ? "The vote was skipped. Nobody is eliminated."
        : "It's a tie! Vote skipped. Nobody is eliminated.",
      at,
    };
    startNightSleep(state, at);
    return;
  }

  const targetId = topPlayers[0];
  const target = state.players.find((p) => p.id === targetId);
  if (target) target.alive = false;
  state.lastDayOutcome = { eliminatedId: targetId, skipped: false };

  const winner = checkWinner(state);
  if (winner) {
    state.winner = winner;
    state.phase = "finished";
    state.phaseEndsAt = null;
    state.lastAction = {
      seq: bumpSeq(state),
      type: "finished",
      winner,
      eliminatedId: targetId,
      narration: `${target ? target.nickname : "A player"} was voted out. ${winner === "citizens" ? "Citizens win!" : "Mafia wins!"}`,
      at,
    };
    return;
  }

  startNightSleep(state, at);
  state.lastAction.narration = `${target ? target.nickname : "A player"} was voted out. Night falls. Everyone goes to sleep.`;
}

export function createInitialState(context = {}) {
  const inputPlayers = Array.isArray(context.players) ? context.players : [];
  if (inputPlayers.length < MAFIA_CONFIG.MIN_PLAYERS || inputPlayers.length > MAFIA_CONFIG.MAX_PLAYERS) {
    throw new Error(`Mafia requires ${MAFIA_CONFIG.MIN_PLAYERS} to ${MAFIA_CONFIG.MAX_PLAYERS} players.`);
  }

  const now = typeof context.now === "number" ? context.now : Date.now();
  const random = typeof context.random === "function" ? context.random : Math.random;

  const { mafiaCount, doctorCount, citizenCount } = getRoleCounts(inputPlayers.length);
  const roles = shuffle([
    ...Array(mafiaCount).fill("mafia"),
    ...Array(doctorCount).fill("doctor"),
    ...Array(citizenCount).fill("citizen"),
  ], random);

  const players = inputPlayers.map((p, idx) => ({
    id: p.id,
    nickname: p.nickname,
    connected: p.connected !== false,
    role: roles[idx],
    alive: true,
    left: false,
  }));

  return {
    phase: "night_sleep",
    round: 1,
    phaseEndsAt: now + MAFIA_CONFIG.NIGHT_ANIM_MS,
    players,
    mafiaChoices: {}, // mafiaPlayerId -> targetPlayerId
    doctorChoices: {}, // doctorPlayerId -> targetPlayerId
    nightKillTargetId: null,
    votes: {}, // voterId -> targetPlayerId | "skip"
    lastNightOutcome: null,
    lastDayOutcome: null,
    winner: null, // "citizens" | "mafia"
    eventSeq: 1,
    lastAction: {
      seq: 1,
      type: "night_sleep",
      narration: "Roles assigned. Night falls. Everyone goes to sleep.",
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
  if (!actor || actor.left) throw new Error("Player is not in this game.");
  if (state.phase === "finished") throw new Error("The game has already ended.");

  if (event.name === MAFIA_EVENTS.MAFIA_KILL) {
    if (state.phase !== "mafia_turn") throw new Error("It is not the Mafia's turn.");
    if (actor.role !== "mafia" || !actor.alive) throw new Error("Only alive Mafia can choose a target.");
    const targetId = event.data && typeof event.data.targetId === "string" ? event.data.targetId : "";
    const target = state.players.find((p) => p.id === targetId && p.alive && !p.left);
    if (!target) throw new Error("Choose an alive player.");
    if (target.role === "mafia") throw new Error("Mafia cannot eliminate a teammate.");

    state.mafiaChoices[actor.id] = targetId;
    const mafiaList = aliveByRole(state, "mafia");
    const chosenTargets = mafiaList.map((m) => state.mafiaChoices[m.id]).filter(Boolean);
    const allChosen = chosenTargets.length === mafiaList.length;
    const allAgree = allChosen && new Set(chosenTargets).size === 1;

    if (allAgree) {
      state.nightKillTargetId = chosenTargets[0];
      state.phase = "mafia_sleep";
      state.phaseEndsAt = now + MAFIA_CONFIG.SLEEP_DELAY_MS;
      state.lastAction = {
        seq: bumpSeq(state),
        type: "mafia_sleep",
        narration: "Mafia, go back to sleep.",
        at: now,
      };
    } else {
      state.lastAction = {
        seq: bumpSeq(state),
        type: "mafia_pick",
        narration: null,
        at: now,
      };
    }
    return { state, effects: [] };
  }

  if (event.name === MAFIA_EVENTS.DOCTOR_SAVE) {
    if (state.phase !== "doctor_turn") throw new Error("It is not the Doctors' turn.");
    if (actor.role !== "doctor" || !actor.alive) throw new Error("Only alive Doctors can save a player.");
    const targetId = event.data && typeof event.data.targetId === "string" ? event.data.targetId : "";
    const target = state.players.find((p) => p.id === targetId && p.alive && !p.left);
    if (!target) throw new Error("Choose an alive player to save.");

    state.doctorChoices[actor.id] = targetId;
    const doctors = aliveByRole(state, "doctor");
    const allSaved = doctors.every((d) => Boolean(state.doctorChoices[d.id]));

    if (allSaved) {
      state.phase = "doctor_sleep";
      state.phaseEndsAt = now + MAFIA_CONFIG.SLEEP_DELAY_MS;
      state.lastAction = {
        seq: bumpSeq(state),
        type: "doctor_sleep",
        narration: "Doctors, go back to sleep.",
        at: now,
      };
    } else {
      state.lastAction = {
        seq: bumpSeq(state),
        type: "doctor_pick",
        narration: null,
        at: now,
      };
    }
    return { state, effects: [] };
  }

  if (event.name === MAFIA_EVENTS.START_VOTING) {
    if (state.phase !== "discussion") throw new Error("Voting can only start during discussion.");
    if (context.ownerId && event.from !== context.ownerId) {
      throw new Error("Only the host can start voting.");
    }
    state.phase = "voting";
    state.votes = {};
    state.lastAction = {
      seq: bumpSeq(state),
      type: "voting_started",
      narration: "Discussion is over. Time to vote! You may also skip.",
      at: now,
    };
    return { state, effects: [] };
  }

  if (event.name === MAFIA_EVENTS.VOTE) {
    if (state.phase !== "voting") throw new Error("Voting is not open right now.");
    if (!actor.alive) throw new Error("Eliminated players cannot vote.");
    const targetId = event.data && typeof event.data.targetId === "string" ? event.data.targetId : "";
    if (targetId !== "skip") {
      if (targetId === actor.id) throw new Error("You cannot vote for yourself.");
      const target = state.players.find((p) => p.id === targetId && p.alive && !p.left);
      if (!target) throw new Error("Choose an alive player or skip.");
    }

    state.votes[actor.id] = targetId;
    state.lastAction = {
      seq: bumpSeq(state),
      type: "vote_cast",
      narration: null,
      at: now,
    };

    const eligible = alivePlayers(state).filter((p) => p.connected);
    if (eligible.length > 0 && eligible.every((p) => Boolean(state.votes[p.id]))) {
      resolveDayVotes(state, now);
    }
    return { state, effects: [] };
  }

  if (event.name === MAFIA_EVENTS.FINISH_VOTING) {
    if (state.phase !== "voting") throw new Error("Voting is not open right now.");
    if (context.ownerId && event.from !== context.ownerId) {
      throw new Error("Only the host can end voting early.");
    }
    resolveDayVotes(state, now);
    return { state, effects: [] };
  }

  throw new Error(`Unknown Mafia event: ${event.name}`);
}

export function tick(currentState, context = {}) {
  if (!currentState || currentState.phase === "finished") return null;
  const now = typeof context.now === "number" ? context.now : Date.now();

  if (currentState.phase === "night_sleep" && currentState.phaseEndsAt && now >= currentState.phaseEndsAt) {
    const state = cloneState(currentState);
    state.phase = "mafia_turn";
    state.phaseEndsAt = null;
    state.lastAction = {
      seq: bumpSeq(state),
      type: "mafia_turn",
      narration: "Mafia, wake up and agree on one person to eliminate.",
      at: now,
    };
    return { state, changed: true };
  }

  if (currentState.phase === "mafia_sleep" && currentState.phaseEndsAt && now >= currentState.phaseEndsAt) {
    const state = cloneState(currentState);
    const aliveDoctors = aliveByRole(state, "doctor");
    if (aliveDoctors.length > 0) {
      state.phase = "doctor_turn";
      state.phaseEndsAt = null;
      state.lastAction = {
        seq: bumpSeq(state),
        type: "doctor_turn",
        narration: "Doctors, wake up and choose someone to save.",
        at: now,
      };
    } else {
      enterDayWake(state, now);
    }
    return { state, changed: true };
  }

  if (currentState.phase === "doctor_sleep" && currentState.phaseEndsAt && now >= currentState.phaseEndsAt) {
    const state = cloneState(currentState);
    enterDayWake(state, now);
    return { state, changed: true };
  }

  if (currentState.phase === "day_wake" && currentState.phaseEndsAt && now >= currentState.phaseEndsAt) {
    const state = cloneState(currentState);
    const winner = checkWinner(state);
    if (winner) {
      state.winner = winner;
      state.phase = "finished";
      state.phaseEndsAt = null;
      state.lastAction = {
        seq: bumpSeq(state),
        type: "finished",
        winner,
        narration: winner === "citizens" ? "Citizens win!" : "Mafia wins!",
        at: now,
      };
    } else {
      state.phase = "discussion";
      state.phaseEndsAt = null;
      state.lastAction = {
        seq: bumpSeq(state),
        type: "discussion",
        narration: "Town, discuss who you think the Mafia is.",
        at: now,
      };
    }
    return { state, changed: true };
  }

  return null;
}

export function onPlayerLeave(currentState, playerId, context = {}) {
  if (!currentState) return null;
  const now = typeof context.now === "number" ? context.now : Date.now();
  const state = cloneState(currentState);
  const player = state.players.find((p) => p.id === playerId);
  if (!player || player.left) return null;

  player.left = true;
  player.alive = false;
  player.connected = false;
  delete state.votes[playerId];
  delete state.mafiaChoices[playerId];
  delete state.doctorChoices[playerId];

  const winner = checkWinner(state);
  if (winner && state.phase !== "finished") {
    state.winner = winner;
    state.phase = "finished";
    state.phaseEndsAt = null;
    state.lastAction = {
      seq: bumpSeq(state),
      type: "finished",
      winner,
      narration: winner === "citizens" ? "Citizens win!" : "Mafia wins!",
      at: now,
    };
  }
  return { state, changed: true };
}

// Hidden-information boundary:
// - Each player sees ONLY their own role (`myRole`).
// - Mafia teammates can see each other's roles & night choices.
// - Doctors can see each other's roles & save choices.
// - Everyone's role is revealed ONLY when phase === "finished".
export function getPublicState(state, viewerId) {
  if (!state) return null;
  const viewer = state.players.find((p) => p.id === viewerId);
  const myRole = viewer ? viewer.role : "citizen";
  const finished = state.phase === "finished";

  const voteCounts = {};
  let skipVotes = 0;
  for (const p of state.players) voteCounts[p.id] = 0;
  for (const target of Object.values(state.votes)) {
    if (target === "skip") skipVotes += 1;
    else if (voteCounts[target] !== undefined) voteCounts[target] += 1;
  }

  return {
    phase: state.phase,
    round: state.round,
    myRole,
    myAlive: viewer ? viewer.alive : false,
    players: state.players.map((p) => ({
      id: p.id,
      nickname: p.nickname,
      connected: p.connected,
      alive: p.alive,
      left: p.left,
      hasVoted: Boolean(state.votes[p.id]),
      voteCount: state.phase === "voting" || finished ? voteCounts[p.id] : 0,
      role: finished || p.id === viewerId || (myRole === "mafia" && p.role === "mafia") || (myRole === "doctor" && p.role === "doctor")
        ? p.role
        : null,
    })),
    myVote: state.votes[viewerId] || null,
    skipVotes: state.phase === "voting" || finished ? skipVotes : 0,
    totalVotesCast: Object.keys(state.votes).length,
    mafiaChoices: myRole === "mafia" ? { ...state.mafiaChoices } : null,
    doctorChoices: myRole === "doctor" && state.doctorChoices[viewerId] ? { [viewerId]: state.doctorChoices[viewerId] } : null,
    lastNightOutcome: state.phase === "day_wake" || state.phase === "discussion" || state.phase === "voting" || finished
      ? state.lastNightOutcome
      : null,
    winner: finished ? state.winner : null,
    lastAction: state.lastAction ? { ...state.lastAction } : null,
  };
}
