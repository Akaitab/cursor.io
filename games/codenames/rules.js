// Pure, host-authoritative Codenames game rules (2 teams: Red & Blue).
// Zero external dependencies; conforms to shared/room.js game module contract.

import { CODENAMES_WORDS } from "./words.js";

export const CODENAMES_CONFIG = Object.freeze({
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 16,
  BOARD_SIZE: 25,
  STARTING_AGENTS: 9,
  SECOND_AGENTS: 8,
  BYSTANDERS: 7,
  ASSASSINS: 1,
  MAX_CLUE_LENGTH: 24,
  TIMER_OPTIONS: Object.freeze([0, 60, 90, 120]),
});

export const CODENAMES_EVENTS = Object.freeze({
  JOIN_TEAM: "codenames:join_team",
  SET_ROLE: "codenames:set_role",
  RANDOMIZE_TEAMS: "codenames:randomize_teams",
  SET_OPTIONS: "codenames:set_options",
  START_GAME: "codenames:start_game",
  GIVE_CLUE: "codenames:give_clue",
  GUESS_CARD: "codenames:guess_card",
  END_TURN: "codenames:end_turn",
  PLAY_AGAIN: "codenames:play_again",
  BACK_TO_MENU: "codenames:back_to_menu",
});

function otherTeam(team) {
  return team === "red" ? "blue" : "red";
}

function shuffle(arr, random = Math.random) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

export function normalizeWord(raw) {
  return String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

export function sanitizeClueWord(raw) {
  if (typeof raw !== "string") return "";
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9-]/g, "")
    .slice(0, CODENAMES_CONFIG.MAX_CLUE_LENGTH)
    .toUpperCase();
  return cleaned;
}

export function validateClue(rawWord, rawNumber, board) {
  const rawTrimmed = typeof rawWord === "string" ? rawWord.trim() : "";
  if (!rawTrimmed) {
    return { ok: false, error: "Enter a one-word clue." };
  }
  if (/\s/.test(rawTrimmed)) {
    return { ok: false, error: "Clue must be a single word (no spaces)." };
  }
  const word = sanitizeClueWord(rawTrimmed);
  if (!word) {
    return { ok: false, error: "Clue must contain letters or numbers." };
  }
  const normClue = normalizeWord(word);
  if (!normClue) {
    return { ok: false, error: "Clue must contain letters or numbers." };
  }

  // Official rule: clue cannot be or contain/be contained by an unrevealed board word.
  for (const card of board) {
    if (card.revealed) continue;
    const normCard = normalizeWord(card.word);
    if (!normCard) continue;
    if (normClue === normCard) {
      return { ok: false, error: `Clue cannot match "${card.word}" on the board.` };
    }
    if (normClue.length >= 3 && normCard.length >= 3) {
      if (normCard.includes(normClue) || normClue.includes(normCard)) {
        return { ok: false, error: `Clue is too close to "${card.word}" on the board.` };
      }
    }
  }

  let number;
  if (rawNumber === "unlimited" || rawNumber === "inf" || rawNumber === "∞") {
    number = "unlimited";
  } else {
    const parsed = Number(rawNumber);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 9) {
      return { ok: false, error: "Pick a clue number from 0–9 or ∞." };
    }
    number = parsed;
  }

  return { ok: true, word, number };
}

function buildBoard(startingTeam, random = Math.random) {
  const words = shuffle(CODENAMES_WORDS, random).slice(0, CODENAMES_CONFIG.BOARD_SIZE);
  const colors = [];
  for (let i = 0; i < CODENAMES_CONFIG.STARTING_AGENTS; i++) colors.push(startingTeam);
  for (let i = 0; i < CODENAMES_CONFIG.SECOND_AGENTS; i++) colors.push(otherTeam(startingTeam));
  for (let i = 0; i < CODENAMES_CONFIG.BYSTANDERS; i++) colors.push("neutral");
  for (let i = 0; i < CODENAMES_CONFIG.ASSASSINS; i++) colors.push("assassin");

  const shuffledColors = shuffle(colors, random);
  return words.map((word, index) => ({
    index,
    word,
    color: shuffledColors[index],
    revealed: false,
    revealedBy: null,
  }));
}

function countRemaining(board, color) {
  let count = 0;
  for (const card of board) {
    if (!card.revealed && card.color === color) count++;
  }
  return count;
}

function balanceTeams(playerOrder, players, random = Math.random) {
  const next = {};
  const shuffled = shuffle(playerOrder, random);
  shuffled.forEach((id, i) => {
    const base = players[id];
    if (!base) return;
    const team = i % 2 === 0 ? "red" : "blue";
    next[id] = { ...base, team, role: "operative" };
  });

  // Assign first player on each team as spymaster.
  for (const team of ["red", "blue"]) {
    const member = Object.values(next).find((p) => p.team === team);
    if (member) {
      next[member.id] = { ...member, role: "spymaster" };
    }
  }
  return next;
}

function ensureTeamRoles(players) {
  const next = {};
  for (const [id, p] of Object.entries(players)) {
    next[id] = { ...p };
  }
  const active = Object.values(next).filter((p) => !p.disconnected);
  const allList = active.length > 0 ? active : Object.values(next);

  // Move any unassigned players to whichever team is smaller.
  for (const p of allList) {
    if (p.team !== "red" && p.team !== "blue") {
      const redCount = allList.filter((x) => x.team === "red").length;
      const blueCount = allList.filter((x) => x.team === "blue").length;
      p.team = redCount <= blueCount ? "red" : "blue";
    }
  }

  // Keep single-team (co-op) mode intact when all players choose one team.

  // Ensure each non-empty team has exactly one spymaster.
  for (const team of ["red", "blue"]) {
    const members = Object.values(next).filter((p) => p.team === team && !p.disconnected);
    const pool = members.length > 0 ? members : Object.values(next).filter((p) => p.team === team);
    if (pool.length === 0) continue;
    const spymasters = pool.filter((p) => p.role === "spymaster");
    if (spymasters.length === 0) {
      next[pool[0].id].role = "spymaster";
    } else if (spymasters.length > 1) {
      for (let i = 1; i < spymasters.length; i++) {
        next[spymasters[i].id].role = "operative";
      }
    }
  }
  return next;
}

function getTeamOperatives(state, team) {
  return Object.values(state.players).filter(
    (p) => p.team === team && p.role === "operative" && !p.disconnected
  );
}

function canPlayerGuess(state, player) {
  if (!player || player.disconnected) return false;
  if (player.team !== state.currentTeam) return false;
  if (player.role === "operative") return true;
  // Allow solo-team spymaster to guess only if their team has no connected operative.
  const ops = getTeamOperatives(state, state.currentTeam);
  return ops.length === 0;
}

function getActiveTeamList(players) {
  const list = Object.values(players).filter((p) => !p.disconnected);
  const pool = list.length > 0 ? list : Object.values(players);
  const teams = new Set(pool.map((p) => p.team).filter((t) => t === "red" || t === "blue"));
  return Array.from(teams);
}

function startNewBoard(state, context = {}) {
  const now = typeof context.now === "number" ? context.now : Date.now();
  const random = typeof context.random === "function" ? context.random : Math.random;
  const players = ensureTeamRoles(state.players);
  const activeTeams = getActiveTeamList(players);
  const startingChoice = state.options.startingTeam;
  const startingTeam =
    activeTeams.length === 1
      ? activeTeams[0]
      : startingChoice === "red" || startingChoice === "blue"
        ? startingChoice
        : random() < 0.5
          ? "red"
          : "blue";
  const board = buildBoard(startingTeam, random);
  const timerMs = state.options.timerSeconds > 0 ? state.options.timerSeconds * 1000 : 0;

  return {
    ...state,
    players,
    phase: "clue",
    board,
    startingTeam,
    currentTeam: startingTeam,
    currentClue: null,
    guessesUsed: 0,
    maxGuesses: null,
    remaining: {
      red: countRemaining(board, "red"),
      blue: countRemaining(board, "blue"),
    },
    history: [],
    winner: null,
    winReason: null,
    turnDeadline: timerMs > 0 ? now + timerMs : null,
    roundNumber: (state.roundNumber || 0) + 1,
    lastError: null,
  };
}

function advanceTurn(state, now) {
  const activeTeams = getActiveTeamList(state.players);
  const nextTeam =
    activeTeams.length === 1 ? activeTeams[0] : otherTeam(state.currentTeam);
  const timerMs = state.options.timerSeconds > 0 ? state.options.timerSeconds * 1000 : 0;
  return {
    ...state,
    phase: "clue",
    currentTeam: nextTeam,
    currentClue: null,
    guessesUsed: 0,
    maxGuesses: null,
    turnDeadline: timerMs > 0 ? now + timerMs : null,
  };
}

export function createInitialState(params = {}) {
  const rawPlayers = Array.isArray(params.players) ? params.players : [];
  const ownerId = params.ownerId || (rawPlayers[0] ? rawPlayers[0].id : null);
  const random = typeof params.random === "function" ? params.random : Math.random;
  const opts = params.options || {};

  const timerSeconds = CODENAMES_CONFIG.TIMER_OPTIONS.includes(Number(opts.timerSeconds))
    ? Number(opts.timerSeconds)
    : 0;
  const startingTeam =
    opts.startingTeam === "red" || opts.startingTeam === "blue" ? opts.startingTeam : "random";

  const playersMap = {};
  const order = [];
  const defaultSingleTeam = rawPlayers.length <= 2;
  rawPlayers.forEach((p, idx) => {
    const id = String(p.id);
    order.push(id);
    playersMap[id] = {
      id,
      name: String(p.name || p.nickname || `Player ${idx + 1}`).slice(0, 24),
      team: defaultSingleTeam ? "red" : idx % 2 === 0 ? "red" : "blue",
      role: defaultSingleTeam ? (idx === 0 ? "spymaster" : "operative") : "operative",
      disconnected: Boolean(p.disconnected),
    };
  });

  // Ensure each team has one spymaster by default.
  const readyPlayers = ensureTeamRoles(playersMap);

  return {
    ownerId,
    playerOrder: order,
    players: readyPlayers,
    options: {
      timerSeconds,
      startingTeam,
    },
    phase: "setup",
    board: [],
    startingTeam: "red",
    currentTeam: "red",
    currentClue: null,
    guessesUsed: 0,
    maxGuesses: null,
    remaining: { red: 0, blue: 0 },
    history: [],
    winner: null,
    winReason: null,
    turnDeadline: null,
    roundNumber: 0,
    lastError: null,
  };
}

export function reduce(state, event, context = {}) {
  if (!state || !event || !event.name) return { state };
  const from = String(event.from || "");
  const data = event.data && typeof event.data === "object" ? event.data : {};
  const now = typeof context.now === "number" ? context.now : Date.now();
  const random = typeof context.random === "function" ? context.random : Math.random;
  const actor = state.players[from];
  const isOwner = from && from === state.ownerId;

  switch (event.name) {
    case CODENAMES_EVENTS.JOIN_TEAM: {
      if (state.phase !== "setup" || !actor) return { state };
      const team = data.team === "blue" ? "blue" : data.team === "red" ? "red" : null;
      if (!team || actor.team === team) return { state };

      const nextPlayers = { ...state.players };
      // If moving into a team that already has a spymaster, become operative.
      const teamHasSpymaster = Object.values(nextPlayers).some(
        (p) => p.team === team && p.role === "spymaster" && !p.disconnected
      );
      nextPlayers[from] = {
        ...actor,
        team,
        role: teamHasSpymaster ? "operative" : "spymaster",
      };
      return { state: { ...state, players: nextPlayers, lastError: null } };
    }

    case CODENAMES_EVENTS.SET_ROLE: {
      if (state.phase !== "setup" || !actor) return { state };
      const role = data.role === "spymaster" ? "spymaster" : "operative";
      if (actor.role === role) return { state };

      const nextPlayers = { ...state.players };
      if (role === "spymaster") {
        // Demote previous spymaster on the same team so only 1 exists per team.
        for (const [id, p] of Object.entries(nextPlayers)) {
          if (p.team === actor.team && p.role === "spymaster" && id !== from) {
            nextPlayers[id] = { ...p, role: "operative" };
          }
        }
      }
      nextPlayers[from] = { ...actor, role };
      return { state: { ...state, players: nextPlayers, lastError: null } };
    }

    case CODENAMES_EVENTS.RANDOMIZE_TEAMS: {
      if (state.phase !== "setup" || !isOwner) return { state };
      const nextPlayers = balanceTeams(state.playerOrder, state.players, random);
      return { state: { ...state, players: nextPlayers, lastError: null } };
    }

    case CODENAMES_EVENTS.SET_OPTIONS: {
      if (state.phase !== "setup" || !isOwner) return { state };
      const nextOptions = { ...state.options };
      if (data.timerSeconds !== undefined) {
        const t = Number(data.timerSeconds);
        if (CODENAMES_CONFIG.TIMER_OPTIONS.includes(t)) {
          nextOptions.timerSeconds = t;
        }
      }
      if (data.startingTeam !== undefined) {
        if (["random", "red", "blue"].includes(data.startingTeam)) {
          nextOptions.startingTeam = data.startingTeam;
        }
      }
      return { state: { ...state, options: nextOptions, lastError: null } };
    }

    case CODENAMES_EVENTS.START_GAME: {
      if (state.phase !== "setup" || !isOwner) return { state };
      return { state: startNewBoard(state, { now, random }) };
    }

    case CODENAMES_EVENTS.GIVE_CLUE: {
      if (state.phase !== "clue" || !actor || actor.disconnected) return { state };
      if (actor.team !== state.currentTeam || actor.role !== "spymaster") return { state };

      const check = validateClue(data.word, data.number, state.board);
      if (!check.ok) {
        return {
          state: { ...state, lastError: { to: from, text: check.error, at: now } },
        };
      }

      const maxGuesses = check.number === "unlimited" || check.number === 0 ? null : check.number + 1;
      const timerMs = state.options.timerSeconds > 0 ? state.options.timerSeconds * 1000 : 0;
      const entry = {
        team: state.currentTeam,
        word: check.word,
        number: check.number,
        by: actor.name,
        guesses: [],
      };

      return {
        state: {
          ...state,
          phase: "guess",
          currentClue: { word: check.word, number: check.number, by: actor.name },
          guessesUsed: 0,
          maxGuesses,
          history: [...state.history, entry],
          turnDeadline: timerMs > 0 ? now + timerMs : null,
          lastError: null,
        },
      };
    }

    case CODENAMES_EVENTS.GUESS_CARD: {
      if (state.phase !== "guess" || !canPlayerGuess(state, actor)) return { state };
      const idx = Number(data.index);
      if (!Number.isInteger(idx) || idx < 0 || idx >= state.board.length) return { state };
      const card = state.board[idx];
      if (!card || card.revealed) return { state };

      const nextBoard = state.board.slice();
      nextBoard[idx] = { ...card, revealed: true, revealedBy: state.currentTeam };

      const redRemaining = countRemaining(nextBoard, "red");
      const blueRemaining = countRemaining(nextBoard, "blue");
      const nextHistory = state.history.slice();
      if (nextHistory.length > 0) {
        const last = nextHistory[nextHistory.length - 1];
        nextHistory[nextHistory.length - 1] = {
          ...last,
          guesses: [...last.guesses, { word: card.word, color: card.color }],
        };
      }

      const base = {
        ...state,
        board: nextBoard,
        remaining: { red: redRemaining, blue: blueRemaining },
        history: nextHistory,
        lastError: null,
      };

      // Assassin ends the game immediately: guessing team loses.
      if (card.color === "assassin") {
        return {
          state: {
            ...base,
            phase: "ended",
            winner: otherTeam(state.currentTeam),
            winReason: "assassin",
            turnDeadline: null,
          },
        };
      }

      // Check if either team found all of their agents.
      if (redRemaining === 0) {
        return {
          state: {
            ...base,
            phase: "ended",
            winner: "red",
            winReason: state.currentTeam === "red" ? "all_found" : "opponent_found",
            turnDeadline: null,
          },
        };
      }
      if (blueRemaining === 0) {
        return {
          state: {
            ...base,
            phase: "ended",
            winner: "blue",
            winReason: state.currentTeam === "blue" ? "all_found" : "opponent_found",
            turnDeadline: null,
          },
        };
      }

      // Wrong team or bystander ends the turn immediately.
      if (card.color !== state.currentTeam) {
        return { state: advanceTurn(base, now) };
      }

      // Correct guess! Increment guessesUsed; end turn if max guesses reached.
      const nextGuessesUsed = state.guessesUsed + 1;
      if (state.maxGuesses !== null && nextGuessesUsed >= state.maxGuesses) {
        return { state: advanceTurn({ ...base, guessesUsed: nextGuessesUsed }, now) };
      }

      return {
        state: {
          ...base,
          guessesUsed: nextGuessesUsed,
        },
      };
    }

    case CODENAMES_EVENTS.END_TURN: {
      if (state.phase !== "guess" || !canPlayerGuess(state, actor)) return { state };
      // Official rule: team must make at least 1 guess before passing.
      if (state.guessesUsed < 1) {
        return {
          state: {
            ...state,
            lastError: { to: from, text: "Make at least 1 guess before ending your turn.", at: now },
          },
        };
      }
      return { state: advanceTurn({ ...state, lastError: null }, now) };
    }

    case CODENAMES_EVENTS.PLAY_AGAIN: {
      if (state.phase !== "ended" || !isOwner) return { state };
      return { state: startNewBoard(state, { now, random }) };
    }

    case CODENAMES_EVENTS.BACK_TO_MENU: {
      if (!isOwner) return { state };
      return {
        state: {
          ...state,
          phase: "setup",
          board: [],
          currentClue: null,
          guessesUsed: 0,
          maxGuesses: null,
          remaining: { red: 0, blue: 0 },
          history: [],
          winner: null,
          winReason: null,
          turnDeadline: null,
          lastError: null,
        },
      };
    }

    default:
      return { state };
  }
}

export function tick(state, context = {}) {
  if (!state) return { state, changed: false };
  if (state.phase !== "clue" && state.phase !== "guess") return { state, changed: false };
  if (!state.turnDeadline) return { state, changed: false };
  const now = typeof context.now === "number" ? context.now : Date.now();
  if (now >= state.turnDeadline) {
    return { state: advanceTurn(state, now), changed: true };
  }
  return { state, changed: false };
}

export function onPlayerLeave(state, playerId, context = {}) {
  if (!state) return { state, changed: false };
  const id = String(playerId || "");
  if (!state.players[id] || state.players[id].disconnected) {
    return { state, changed: false };
  }
  const nextPlayers = {
    ...state.players,
    [id]: { ...state.players[id], disconnected: true },
  };
  return { state: { ...state, players: nextPlayers }, changed: true };
}

export function getPublicState(state, viewerId) {
  const viewer = state.players[String(viewerId || "")] || null;
  const revealAll = state.phase === "ended" || Boolean(viewer && viewer.role === "spymaster");

  const board = state.board.map((card) => ({
    index: card.index,
    word: card.word,
    revealed: card.revealed,
    color: revealAll || card.revealed ? card.color : null,
    revealedBy: card.revealedBy,
  }));

  const players = state.playerOrder
    .map((id) => state.players[id])
    .filter(Boolean)
    .map((p) => ({
      id: p.id,
      name: p.name,
      team: p.team,
      role: p.role,
      disconnected: p.disconnected,
    }));

  const canGuess =
    state.phase === "guess" && viewer ? canPlayerGuess(state, viewer) : false;
  const canGiveClue =
    state.phase === "clue" &&
    Boolean(
      viewer &&
        !viewer.disconnected &&
        viewer.team === state.currentTeam &&
        viewer.role === "spymaster"
    );

  const errorText =
    state.lastError && state.lastError.to === String(viewerId || "")
      ? state.lastError.text
      : null;

  return {
    ownerId: state.ownerId,
    isOwner: String(viewerId || "") === state.ownerId,
    youId: String(viewerId || ""),
    youTeam: viewer ? viewer.team : null,
    youRole: viewer ? viewer.role : null,
    phase: state.phase,
    options: state.options,
    players,
    board,
    startingTeam: state.startingTeam,
    currentTeam: state.currentTeam,
    currentClue: state.currentClue,
    guessesUsed: state.guessesUsed,
    maxGuesses: state.maxGuesses,
    remaining: state.remaining,
    history: state.history,
    winner: state.winner,
    winReason: state.winReason,
    coopMode: getActiveTeamList(state.players).length === 1,
    turnDeadline: state.turnDeadline,
    roundNumber: state.roundNumber,
    canGuess,
    canGiveClue,
    errorText,
  };
}
