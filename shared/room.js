// Pure room and chat rules. This file runs in Node and in the browser.
// It has no DOM, Node-only, network, timer, or storage code.
//
// The host keeps a plain JSON-serializable room record in memory.
// Callers pass events in and receive deliveries/closes out. A transport layer
// (WebSocket today, a phone hotspot host later) is responsible for moving them.

import {
  PROTOCOL,
  ERROR_CODES,
  ERROR_MESSAGES,
  CLIENT_MESSAGE_TYPES,
  SERVER_MESSAGE_TYPES,
  CLOSE_CODES,
} from "./protocol.js";

export class RoomError extends Error {
  constructor(code, message = ERROR_MESSAGES[code] || ERROR_MESSAGES[ERROR_CODES.INTERNAL]) {
    super(message);
    this.name = "RoomError";
    this.code = code;
  }
}

function fail(code, message) {
  throw new RoomError(code, message);
}

function defaultMakeToken() {
  const webCrypto = globalThis.crypto;
  if (webCrypto && typeof webCrypto.getRandomValues === "function") {
    const bytes = new Uint8Array(24);
    webCrypto.getRandomValues(bytes);
    let token = "";
    for (const byte of bytes) token += byte.toString(16).padStart(2, "0");
    return token;
  }
  let token = "t";
  for (let i = 0; i < 4; i += 1) token += Math.random().toString(36).slice(2);
  return token;
}

export function normalizeRoomCode(value) {
  if (typeof value !== "string") return "";
  return value.trim().toUpperCase().replace(/\s+/g, "");
}

export function isRoomCodeFormat(value) {
  const code = normalizeRoomCode(value);
  if (code.length !== PROTOCOL.ROOM_CODE_LENGTH) return false;
  for (const character of code) {
    if (!PROTOCOL.ROOM_CODE_ALPHABET.includes(character)) return false;
  }
  return true;
}

export function generateRoomCode(random = Math.random) {
  let code = "";
  for (let i = 0; i < PROTOCOL.ROOM_CODE_LENGTH; i += 1) {
    const value = typeof random === "function" ? Number(random()) : 0;
    const safeValue = Number.isFinite(value) ? Math.min(Math.max(value, 0), 0.999999999) : 0;
    const index = Math.floor(safeValue * PROTOCOL.ROOM_CODE_ALPHABET.length);
    code += PROTOCOL.ROOM_CODE_ALPHABET[index];
  }
  return code;
}

function cleanNickname(value) {
  if (typeof value !== "string") return null;
  const nickname = value.trim();
  const length = Array.from(nickname).length;
  if (length < 1 || length > PROTOCOL.MAX_NICKNAME_LENGTH) return null;
  // Names are plain text. Reject control characters so one name cannot break a list row.
  if (/[\u0000-\u001f\u007f]/.test(nickname)) return null;
  return nickname;
}

function makeOutput() {
  return { deliveries: [], closes: [] };
}

function deliver(out, to, message) {
  out.deliveries.push({ to, message });
}

function closeClient(out, to, code, reason) {
  out.closes.push({ to, code, reason });
}

function sanitizeSkin(skin) {
  if (!skin || typeof skin !== "object") return { color: 0, eyes: 0, mouth: 0 };
  const clamp = (val, max) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return 0;
    return ((Math.trunc(n) % max) + max) % max;
  };
  return {
    color: clamp(skin.color, 10),
    eyes: clamp(skin.eyes, 6),
    mouth: clamp(skin.mouth, 6),
  };
}

function publicPlayers(room) {
  return room.players.map((player) => ({
    id: player.id,
    nickname: player.nickname,
    connected: player.connected,
    isOwner: player.id === room.ownerId,
    points: Number.isFinite(player.points) ? player.points : 0,
    skin: sanitizeSkin(player.skin),
  }));
}

function publicGameForViewer(room, viewerId, games) {
  if (!room.game.active || !room.game.id) {
    return { active: false, id: null, state: null };
  }
  const mod = games && games[room.game.id];
  const view = mod && typeof mod.getPublicState === "function"
    ? mod.getPublicState(room.game.state, viewerId)
    : null;
  return {
    active: true,
    id: room.game.id,
    state: view === null || view === undefined ? null : JSON.parse(JSON.stringify(view)),
  };
}

function publicGameVotes(room) {
  const out = {};
  if (!room.gameVotes) return out;
  for (const gameId of Object.keys(room.gameVotes)) {
    const voters = room.gameVotes[gameId];
    if (Array.isArray(voters) && voters.length > 0) {
      out[gameId] = voters.slice();
    }
  }
  return out;
}

function publicRoom(room, viewerId, games) {
  return {
    code: room.code,
    ownerId: room.ownerId,
    players: publicPlayers(room),
    messages: room.messages.map((message) => ({ ...message })),
    game: publicGameForViewer(room, viewerId, games),
    gameVotes: publicGameVotes(room),
  };
}

function welcomeMessage(room, player, games) {
  return {
    type: SERVER_MESSAGE_TYPES.WELCOME,
    playerId: player.id,
    token: player.token,
    room: publicRoom(room, player.id, games),
  };
}

function playersMessage(room) {
  return {
    type: SERVER_MESSAGE_TYPES.PLAYERS,
    ownerId: room.ownerId,
    players: publicPlayers(room),
  };
}

export function createRoomHost(options = {}) {
  const graceMs = Number.isFinite(options.graceMs) && options.graceMs >= 0
    ? options.graceMs
    : PROTOCOL.PLAYER_GRACE_MS;
  const now = typeof options.now === "function" ? options.now : () => Date.now();
  const random = typeof options.random === "function" ? options.random : Math.random;
  const makeToken = typeof options.makeToken === "function" ? options.makeToken : defaultMakeToken;
  const games = options.games && typeof options.games === "object" ? options.games : {};

  // rooms and connections are plain objects. A room record can be serialized as JSON.
  const rooms = Object.create(null);
  const connections = Object.create(null);

  function createRoomRecord(code, createdAt) {
    return {
      code,
      ownerId: null,
      players: [],
      messages: [],
      gameVotes: Object.create(null),
      nextPlayerNumber: 1,
      nextMessageNumber: 1,
      createdAt,
      game: { active: false, id: null, state: null },
    };
  }

  function uniqueToken(room) {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const token = makeToken();
      if (typeof token === "string" && token.length > 0 && !room.players.some((p) => p.token === token)) {
        return token;
      }
    }
    return `${defaultMakeToken()}-${room.nextPlayerNumber}-${room.code}`;
  }

  function newPlayer(room, nickname, at, skin) {
    const player = {
      id: `p${room.nextPlayerNumber}`,
      nickname,
      token: uniqueToken(room),
      connected: false,
      clientId: null,
      disconnectedAt: null,
      joinedAt: at,
      chatTimes: [],
      points: 0,
      skin: sanitizeSkin(skin),
    };
    room.nextPlayerNumber += 1;
    room.players.push(player);
    return player;
  }

  function bindConnection(clientId, room, player) {
    connections[clientId] = { roomCode: room.code, playerId: player.id };
    player.clientId = clientId;
    player.connected = true;
    player.disconnectedAt = null;
  }

  function unbindConnection(room, player) {
    if (!player.clientId) return;
    const mapping = connections[player.clientId];
    if (mapping && mapping.roomCode === room.code && mapping.playerId === player.id) {
      delete connections[player.clientId];
    }
    player.clientId = null;
  }

  function removePlayer(room, player) {
    unbindConnection(room, player);
    room.players = room.players.filter((item) => item.id !== player.id);
  }

  function addMessage(room, message) {
    room.messages.push(message);
    while (room.messages.length > PROTOCOL.CHAT_HISTORY_LIMIT) room.messages.shift();
    return message;
  }

  function addSystemMessage(room, text, at) {
    const message = {
      id: `m${room.nextMessageNumber}`,
      kind: "system",
      text,
      at,
    };
    room.nextMessageNumber += 1;
    return addMessage(room, message);
  }

  function addChatMessage(room, player, text, at) {
    const message = {
      id: `m${room.nextMessageNumber}`,
      kind: "chat",
      playerId: player.id,
      nickname: player.nickname,
      text,
      at,
    };
    room.nextMessageNumber += 1;
    return addMessage(room, message);
  }

  function broadcastPlayers(room, out, exceptClientId = null) {
    if (room.players.length === 0) return;
    const message = playersMessage(room);
    for (const player of room.players) {
      if (player.connected && player.clientId && player.clientId !== exceptClientId) {
        deliver(out, player.clientId, message);
      }
    }
  }

  function broadcastMessage(room, message, out, exceptClientId = null) {
    for (const player of room.players) {
      if (player.connected && player.clientId && player.clientId !== exceptClientId) {
        deliver(out, player.clientId, message);
      }
    }
  }

  function maybeAwardPoints(room, out) {
    if (!room.game || !room.game.active || !room.game.state) return;
    const state = room.game.state;
    if (room.game.id === "codenames") {
      if (state.phase !== "ended" || !state.winner) return;
      if (room.game.pointsAwardedRound === state.roundNumber) return;
    } else if (room.game.id === "amongus") {
      if (room.game.pointsAwarded) return;
      if (state.phase !== "ended" || !state.winResult || !state.winResult.winner) return;
    } else {
      if (room.game.pointsAwarded) return;
      if (state.phase !== "finished") return;
    }

    const awards = [];
    if (room.game.id === "bluff" && Array.isArray(state.rankings)) {
      const ptsByRank = { 1: 3, 2: 2, 3: 1 };
      for (const entry of state.rankings) {
        const gain = ptsByRank[entry.rank] || 0;
        if (gain > 0) awards.push({ playerId: entry.playerId, gain });
      }
    } else if (room.game.id === "imposter") {
      if (state.winner === "imposter" && state.imposterId) {
        awards.push({ playerId: state.imposterId, gain: 3 });
      } else if (state.winner === "everyone_else") {
        for (const p of room.players) {
          if (p.id !== state.imposterId) awards.push({ playerId: p.id, gain: 1 });
        }
      }
    } else if (room.game.id === "mafia" && Array.isArray(state.players)) {
      if (state.winner === "mafia") {
        for (const p of state.players) {
          if (p.role === "mafia") awards.push({ playerId: p.id, gain: 3 });
        }
      } else if (state.winner === "citizens") {
        for (const p of state.players) {
          if (p.role !== "mafia") awards.push({ playerId: p.id, gain: 1 });
        }
      }
    } else if (room.game.id === "amongus" && Array.isArray(state.players)) {
      const impRoles = new Set(["impostor", "shapeshifter", "phantom"]);
      const isImpPlayer = (p) => Boolean(p.isImpostorTeam) || impRoles.has(p.role);
      const winTeam = state.winResult && state.winResult.winner;
      if (winTeam === "impostor") {
        for (const p of state.players) {
          if (isImpPlayer(p)) awards.push({ playerId: p.id, gain: 3 });
        }
      } else if (winTeam === "crew") {
        for (const p of state.players) {
          if (!isImpPlayer(p)) awards.push({ playerId: p.id, gain: 1 });
        }
      }
    } else if ((room.game.id === "draw" || room.game.id === "cambio") && Array.isArray(state.rankings)) {
      const ptsByRank = { 1: 3, 2: 2, 3: 1 };
      for (const entry of state.rankings) {
        const gain = ptsByRank[entry.rank] || 0;
        if (gain > 0) awards.push({ playerId: entry.playerId, gain });
      }
    } else if (room.game.id === "codenames" && state.winner) {
      for (const p of Object.values(state.players || {})) {
        if (p.team === state.winner) {
          awards.push({ playerId: p.id, gain: 3 });
        }
      }
    }

    if (room.game.id === "codenames") {
      room.game.pointsAwardedRound = state.roundNumber;
    } else {
      room.game.pointsAwarded = true;
    }
    if (awards.length === 0) return;

    const summary = [];
    for (const { playerId, gain } of awards) {
      const target = room.players.find((p) => p.id === playerId);
      if (target) {
        target.points = (Number.isFinite(target.points) ? target.points : 0) + gain;
        summary.push(`+${gain} ${target.nickname}`);
      }
    }

    if (summary.length > 0) {
      broadcastMessage(room, playersMessage(room), out);
      const note = addSystemMessage(room, `Points awarded: ${summary.join(", ")}.`, now());
      broadcastMessage(room, { type: SERVER_MESSAGE_TYPES.SYSTEM, message: note }, out);
    }
  }

  function broadcastGameState(room, out) {
    maybeAwardPoints(room, out);
    for (const player of room.players) {
      if (player.connected && player.clientId) {
        deliver(out, player.clientId, {
          type: SERVER_MESSAGE_TYPES.GAME_STATE,
          game: publicGameForViewer(room, player.id, games),
        });
      }
    }
  }

  function gameContext(room, at) {
    return {
      ownerId: room.ownerId,
      players: room.players.map((p) => ({
        id: p.id,
        nickname: p.nickname,
        connected: p.connected,
      })),
      now: at,
      random,
    };
  }

  function notifyGamePlayerLeave(room, playerId, at, out) {
    if (!room.game.active || !room.game.id) return;
    const mod = games[room.game.id];
    if (!mod || typeof mod.onPlayerLeave !== "function") return;
    const result = mod.onPlayerLeave(room.game.state, playerId, { now: at });
    if (result && result.changed) {
      room.game.state = result.state;
      broadcastGameState(room, out);
    }
  }

  function nextOwner(room) {
    if (room.players.length === 0) return null;
    // Prefer the next connected player in join order. If nobody is connected,
    // keep ownership with the next slot in join order so it can resume later.
    return room.players.find((player) => player.connected) || room.players[0];
  }

  function transferOwnership(room, at, out) {
    const owner = nextOwner(room);
    room.ownerId = owner ? owner.id : null;
    if (!owner) return;
    const note = addSystemMessage(room, `${owner.nickname} is now the host.`, at);
    broadcastMessage(room, { type: SERVER_MESSAGE_TYPES.SYSTEM, message: note }, out);
  }

  function forgetRoomIfEmpty(room) {
    if (room.players.length === 0) {
      delete rooms[room.code];
      return true;
    }
    return false;
  }

  // Remove players whose reconnect grace period has ended.
  function sweepExpired(at, out) {
    for (const code of Object.keys(rooms)) {
      const room = rooms[code];
      if (!room) continue;
      const expired = room.players.filter(
        (player) => !player.connected
          && player.disconnectedAt !== null
          && at - player.disconnectedAt >= graceMs,
      );

      for (const player of expired) {
        const wasOwner = room.ownerId === player.id;
        removePlayer(room, player);
        const note = addSystemMessage(room, `${player.nickname} left.`, at);
        broadcastMessage(room, { type: SERVER_MESSAGE_TYPES.SYSTEM, message: note }, out);

        if (wasOwner && room.players.length > 0) transferOwnership(room, at, out);
        if (forgetRoomIfEmpty(room)) continue;
        notifyGamePlayerLeave(room, player.id, at, out);
        broadcastPlayers(room, out);
      }
    }
  }

  function requireMembership(clientId) {
    const mapping = connections[clientId];
    if (!mapping) fail(ERROR_CODES.NOT_IN_ROOM);
    const room = rooms[mapping.roomCode];
    if (!room) {
      delete connections[clientId];
      fail(ERROR_CODES.NOT_IN_ROOM);
    }
    const player = room.players.find((item) => item.id === mapping.playerId);
    if (!player || player.clientId !== clientId) {
      delete connections[clientId];
      fail(ERROR_CODES.NOT_IN_ROOM);
    }
    return { room, player };
  }

  function handleCreate(clientId, message, at, out) {
    if (connections[clientId]) fail(ERROR_CODES.ALREADY_IN_ROOM);
    const nickname = cleanNickname(message.nickname);
    if (!nickname) fail(ERROR_CODES.INVALID_NICKNAME);

    let code = null;
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const candidate = generateRoomCode(random);
      if (!rooms[candidate]) {
        code = candidate;
        break;
      }
    }
    if (!code) fail(ERROR_CODES.ROOM_CODE_EXHAUSTED);

    const room = createRoomRecord(code, at);
    rooms[code] = room;
    const player = newPlayer(room, nickname, at, message.skin);
    room.ownerId = player.id;
    bindConnection(clientId, room, player);
    addSystemMessage(room, `${nickname} created the room.`, at);
    deliver(out, clientId, welcomeMessage(room, player, games));
  }

  function resumePlayer(clientId, room, player, at, out) {
    const wasConnected = player.connected;
    const oldClientId = player.clientId;

    if (oldClientId && oldClientId !== clientId) {
      const oldMapping = connections[oldClientId];
      if (oldMapping && oldMapping.roomCode === room.code && oldMapping.playerId === player.id) {
        delete connections[oldClientId];
      }
      closeClient(out, oldClientId, CLOSE_CODES.REPLACED, "Session resumed in another tab.");
    }

    bindConnection(clientId, room, player);

    if (!wasConnected) {
      const note = addSystemMessage(room, `${player.nickname} reconnected.`, at);
      deliver(out, clientId, welcomeMessage(room, player, games));
      broadcastMessage(room, { type: SERVER_MESSAGE_TYPES.SYSTEM, message: note }, out, clientId);
      broadcastPlayers(room, out, clientId);
      if (room.game.active && room.game.id) {
        const mod = games[room.game.id];
        if (mod && mod.tick) {
          const synced = mod.tick(room.game.state, gameContext(room, at));
          if (synced && synced.changed) room.game.state = synced.state;
        }
        broadcastGameState(room, out);
      }
    } else {
      // The player was still connected elsewhere (for example, a second tab).
      deliver(out, clientId, welcomeMessage(room, player, games));
    }
  }

  function handleJoin(clientId, message, at, out) {
    if (connections[clientId]) fail(ERROR_CODES.ALREADY_IN_ROOM);

    const code = normalizeRoomCode(message.roomCode);
    const room = isRoomCodeFormat(code) ? rooms[code] : null;
    if (!room) fail(ERROR_CODES.ROOM_NOT_FOUND);

    const token = typeof message.token === "string" && message.token.length > 0 ? message.token : null;
    const returning = token ? room.players.find((player) => player.token === token) : null;
    if (returning) {
      // A valid token keeps the player's slot, even when the room is full.
      resumePlayer(clientId, room, returning, at, out);
      return;
    }

    const nickname = cleanNickname(message.nickname);
    if (!nickname) fail(ERROR_CODES.INVALID_NICKNAME);
    if (room.players.length >= PROTOCOL.MAX_PLAYERS) fail(ERROR_CODES.ROOM_FULL);
    const lowerNickname = nickname.toLowerCase();
    if (room.players.some((player) => player.nickname.toLowerCase() === lowerNickname)) {
      fail(ERROR_CODES.NICKNAME_TAKEN);
    }

    const player = newPlayer(room, nickname, at, message.skin);
    bindConnection(clientId, room, player);
    const note = addSystemMessage(room, `${nickname} joined.`, at);
    deliver(out, clientId, welcomeMessage(room, player, games));
    broadcastMessage(room, { type: SERVER_MESSAGE_TYPES.SYSTEM, message: note }, out, clientId);
    broadcastPlayers(room, out, clientId);
  }

  function handleLeave(clientId, at, out) {
    const { room, player } = requireMembership(clientId);
    const wasOwner = room.ownerId === player.id;

    removePlayer(room, player);
    deliver(out, clientId, { type: SERVER_MESSAGE_TYPES.LEFT });
    const note = addSystemMessage(room, `${player.nickname} left.`, at);
    broadcastMessage(room, { type: SERVER_MESSAGE_TYPES.SYSTEM, message: note }, out);

    if (wasOwner && room.players.length > 0) transferOwnership(room, at, out);
    if (forgetRoomIfEmpty(room)) return;
    notifyGamePlayerLeave(room, player.id, at, out);
    broadcastPlayers(room, out);
  }

  function handleKick(clientId, message, at, out) {
    const { room, player: actor } = requireMembership(clientId);
    if (room.ownerId !== actor.id) fail(ERROR_CODES.NOT_OWNER);

    const targetId = typeof message.playerId === "string" ? message.playerId : "";
    const target = room.players.find((player) => player.id === targetId);
    if (!target) fail(ERROR_CODES.PLAYER_NOT_FOUND);
    if (target.id === actor.id) fail(ERROR_CODES.CANNOT_KICK_SELF);

    const targetClientId = target.clientId;
    removePlayer(room, target);
    const note = addSystemMessage(room, `${target.nickname} was kicked.`, at);

    if (targetClientId) {
      deliver(out, targetClientId, {
        type: SERVER_MESSAGE_TYPES.KICKED,
        message: "You were kicked from the room by the host.",
      });
      closeClient(out, targetClientId, CLOSE_CODES.KICKED, "Kicked from the room.");
    }

    broadcastMessage(room, { type: SERVER_MESSAGE_TYPES.SYSTEM, message: note }, out);
    notifyGamePlayerLeave(room, target.id, at, out);
    broadcastPlayers(room, out, targetClientId);
  }

  function handleChat(clientId, message, at, out) {
    const { room, player } = requireMembership(clientId);
    const text = typeof message.text === "string" ? message.text.trim() : "";
    if (text.length < 1 || text.length > PROTOCOL.MAX_CHAT_LENGTH) {
      fail(ERROR_CODES.INVALID_CHAT);
    }

    const cutoff = at - PROTOCOL.CHAT_RATE_WINDOW_MS;
    player.chatTimes = (Array.isArray(player.chatTimes) ? player.chatTimes : [])
      .filter((timestamp) => typeof timestamp === "number" && timestamp > cutoff);
    if (player.chatTimes.length >= PROTOCOL.CHAT_RATE_LIMIT) {
      fail(ERROR_CODES.RATE_LIMITED);
    }
    player.chatTimes.push(at);

    const note = addChatMessage(room, player, text, at);
    broadcastMessage(room, { type: SERVER_MESSAGE_TYPES.CHAT, message: note }, out);
  }

  function handleGameStart(clientId, message, at, out) {
    const { room, player } = requireMembership(clientId);
    if (room.ownerId !== player.id) fail(ERROR_CODES.NOT_OWNER, "Only the host can start a game.");

    const gameId = typeof message.gameId === "string" ? message.gameId : "";
    const mod = games[gameId];
    if (!mod) fail(ERROR_CODES.GAME_NOT_FOUND);

    const minPlayers = Number.isFinite(mod.minPlayers) ? mod.minPlayers : 2;
    const maxPlayers = Number.isFinite(mod.maxPlayers) ? mod.maxPlayers : PROTOCOL.MAX_PLAYERS;
    if (room.players.length < minPlayers || room.players.length > maxPlayers) {
      fail(
        ERROR_CODES.INVALID_PLAYER_COUNT,
        `${mod.title || gameId} requires ${minPlayers} to ${maxPlayers} players.`,
      );
    }

    const initialState = mod.createInitialState({
      ...gameContext(room, at),
      options: message.options,
    });
    room.game = { active: true, id: mod.id, state: initialState };

    const note = addSystemMessage(room, `${player.nickname} started ${mod.title || mod.id}.`, at);
    broadcastMessage(room, { type: SERVER_MESSAGE_TYPES.SYSTEM, message: note }, out);
    room.gameVotes = Object.create(null);
    broadcastMessage(room, { type: SERVER_MESSAGE_TYPES.GAME_VOTES, gameVotes: publicGameVotes(room) }, out);
    broadcastGameState(room, out);
  }

  function handleGameVote(clientId, message, out) {
    const { room, player } = requireMembership(clientId);
    if (room.ownerId === player.id) fail(ERROR_CODES.BAD_MESSAGE, "Only non-host players can upvote games.");

    const gameId = typeof message.gameId === "string" ? message.gameId : "";
    if (!games[gameId]) fail(ERROR_CODES.BAD_MESSAGE, "Unknown game.");

    if (!room.gameVotes) room.gameVotes = Object.create(null);
    const current = Array.isArray(room.gameVotes[gameId]) ? room.gameVotes[gameId] : [];
    const idx = current.indexOf(player.id);
    if (idx >= 0) {
      current.splice(idx, 1);
    } else {
      current.push(player.id);
    }
    if (current.length > 0) {
      room.gameVotes[gameId] = current;
    } else {
      delete room.gameVotes[gameId];
    }

    broadcastMessage(room, { type: SERVER_MESSAGE_TYPES.GAME_VOTES, gameVotes: publicGameVotes(room) }, out);
  }

  function handleGameStop(clientId, at, out) {
    const { room, player } = requireMembership(clientId);
    if (!room.game.active) fail(ERROR_CODES.GAME_NOT_ACTIVE);
    if (room.ownerId !== player.id && room.game.state?.phase !== "finished") {
      fail(ERROR_CODES.NOT_OWNER, "Only the host can end the game.");
    }
    const previousId = room.game.id;
    const mod = previousId ? games[previousId] : null;
    room.game = { active: false, id: null, state: null };

    const note = addSystemMessage(
      room,
      `${player.nickname} returned the room to the lobby${mod ? ` from ${mod.title}` : ""}.`,
      at,
    );
    broadcastMessage(room, { type: SERVER_MESSAGE_TYPES.SYSTEM, message: note }, out);
    broadcastGameState(room, out);
  }

  function handleGameEvent(clientId, message, at, out) {
    const { room, player } = requireMembership(clientId);
    if (!room.game.active || !room.game.id) fail(ERROR_CODES.GAME_NOT_ACTIVE);
    const mod = games[room.game.id];
    if (!mod || typeof mod.reduce !== "function") {
      fail(ERROR_CODES.GAME_NOT_ACTIVE, "Game integration is not installed.");
    }
    const ev = message.event;
    if (!ev || typeof ev !== "object" || typeof ev.name !== "string") {
      fail(ERROR_CODES.BAD_MESSAGE, "Invalid game event.");
    }
    if (Array.isArray(mod.events) && !mod.events.includes(ev.name)) {
      fail(ERROR_CODES.GAME_ERROR, `Unknown game event: ${ev.name}`);
    }

    let result;
    try {
      result = mod.reduce(
        room.game.state,
        { name: ev.name, from: player.id, data: ev.data },
        gameContext(room, at),
      );
    } catch (error) {
      fail(ERROR_CODES.GAME_ERROR, error && error.message ? error.message : "Invalid game action.");
    }
    room.game.state = result.state;
    if (!result.silent) broadcastGameState(room, out);
  }

  function handle(clientId, message, atOverride) {
    const at = typeof atOverride === "number" ? atOverride : now();
    const out = makeOutput();

    try {
      // Expire due slots before any event, so a late resume cannot take a slot
      // that should already be free and a new join sees the real player list.
      sweepExpired(at, out);

      if (!message || typeof message !== "object" || Array.isArray(message)) {
        fail(ERROR_CODES.BAD_MESSAGE);
      }

      switch (message.type) {
        case CLIENT_MESSAGE_TYPES.CREATE:
          handleCreate(clientId, message, at, out);
          break;
        case CLIENT_MESSAGE_TYPES.JOIN:
          handleJoin(clientId, message, at, out);
          break;
        case CLIENT_MESSAGE_TYPES.LEAVE:
          handleLeave(clientId, at, out);
          break;
        case CLIENT_MESSAGE_TYPES.CHAT:
          handleChat(clientId, message, at, out);
          break;
        case CLIENT_MESSAGE_TYPES.KICK:
          handleKick(clientId, message, at, out);
          break;
        case CLIENT_MESSAGE_TYPES.GAME_START:
          handleGameStart(clientId, message, at, out);
          break;
        case CLIENT_MESSAGE_TYPES.GAME_VOTE:
          handleGameVote(clientId, message, out);
          break;
        case CLIENT_MESSAGE_TYPES.GAME_STOP:
          handleGameStop(clientId, at, out);
          break;
        case CLIENT_MESSAGE_TYPES.GAME_EVENT:
          handleGameEvent(clientId, message, at, out);
          break;
        default:
          fail(ERROR_CODES.BAD_MESSAGE);
      }
    } catch (error) {
      if (error instanceof RoomError) {
        deliver(out, clientId, {
          type: SERVER_MESSAGE_TYPES.ERROR,
          code: error.code,
          message: error.message,
        });
      } else {
        if (typeof options.onError === "function") options.onError(error);
        deliver(out, clientId, {
          type: SERVER_MESSAGE_TYPES.ERROR,
          code: ERROR_CODES.INTERNAL,
          message: ERROR_MESSAGES[ERROR_CODES.INTERNAL],
        });
      }
    }

    return out;
  }

  // Called by the transport when a socket closes without an explicit leave.
  function disconnect(clientId, atOverride) {
    const at = typeof atOverride === "number" ? atOverride : now();
    const out = makeOutput();
    const mapping = connections[clientId];
    if (!mapping) return out;

    delete connections[clientId];
    const room = rooms[mapping.roomCode];
    if (!room) return out;
    const player = room.players.find((item) => item.id === mapping.playerId);
    if (!player || player.clientId !== clientId) return out;

    player.clientId = null;
    player.connected = false;
    player.disconnectedAt = at;

    const note = addSystemMessage(room, `${player.nickname} disconnected.`, at);
    broadcastMessage(room, { type: SERVER_MESSAGE_TYPES.SYSTEM, message: note }, out);
    broadcastPlayers(room, out);
    if (room.game.active && room.game.id) {
      broadcastGameState(room, out);
    }
    return out;
  }

  // Called on a timer (and before each event) to remove expired disconnected slots.
  function sweep(atOverride) {
    const at = typeof atOverride === "number" ? atOverride : now();
    const out = makeOutput();
    try {
      sweepExpired(at, out);
    } catch (error) {
      if (typeof options.onError === "function") options.onError(error);
    }
    return out;
  }

  function getRoomCount() {
    return Object.keys(rooms).length;
  }

  function getRoomCodes() {
    return Object.keys(rooms).sort();
  }

  // Read-only plain data for diagnostics and tests. Does not include tokens.
  function inspectRooms() {
    const result = {};
    for (const code of Object.keys(rooms)) {
      const room = rooms[code];
      result[code] = {
        code: room.code,
        ownerId: room.ownerId,
        players: room.players.map((player) => ({
          id: player.id,
          nickname: player.nickname,
          connected: player.connected,
          disconnectedAt: player.disconnectedAt,
          chatTimes: [...player.chatTimes],
        })),
        messages: room.messages.map((message) => ({ ...message })),
        game: { ...room.game },
        createdAt: room.createdAt,
      };
    }
    return result;
  }

  function tick(atOverride) {
    const at = typeof atOverride === "number" ? atOverride : now();
    const out = makeOutput();
    try {
      for (const code of Object.keys(rooms)) {
        const room = rooms[code];
        if (!room || !room.game.active || !room.game.id) continue;
        const mod = games[room.game.id];
        if (!mod || typeof mod.tick !== "function") continue;
        const result = mod.tick(room.game.state, gameContext(room, at));
        if (result && result.changed) {
          room.game.state = result.state;
          broadcastGameState(room, out);
        }
      }
    } catch (error) {
      if (typeof options.onError === "function") options.onError(error);
    }
    return out;
  }

  function tickRealtime(atOverride) {
    const at = typeof atOverride === "number" ? atOverride : now();
    const out = makeOutput();
    try {
      for (const code of Object.keys(rooms)) {
        const room = rooms[code];
        if (!room || !room.game.active || !room.game.id) continue;
        const mod = games[room.game.id];
        if (!mod || !mod.tickIntervalMs || typeof mod.tick !== "function") continue;
        const result = mod.tick(room.game.state, gameContext(room, at));
        if (result) {
          room.game.state = result.state;
          if (result.changed) broadcastGameState(room, out);
        }
      }
    } catch (error) {
      if (typeof options.onError === "function") options.onError(error);
    }
    return out;
  }

  return {
    handle,
    disconnect,
    sweep,
    tick,
    tickRealtime,
    getRoomCount,
    getRoomCodes,
    inspectRooms,
    graceMs,
  };
}
