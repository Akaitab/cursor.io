// Small JSON protocol shared by the browser client and the room host.
// No DOM, Node, or network code belongs in this file.

export const PROTOCOL = Object.freeze({
  MAX_PLAYERS: 16,
  MAX_NICKNAME_LENGTH: 20,
  MAX_CHAT_LENGTH: 300,
  CHAT_HISTORY_LIMIT: 50,
  CHAT_RATE_LIMIT: 5,
  CHAT_RATE_WINDOW_MS: 5000,
  ROOM_CODE_LENGTH: 5,
  ROOM_CODE_ALPHABET: "ABCDEFGHJKLMNPQRSTUVWXYZ23456789",
  PLAYER_GRACE_MS: 60000,
});

export const CLIENT_MESSAGE_TYPES = Object.freeze({
  CREATE: "create",
  JOIN: "join",
  LEAVE: "leave",
  CHAT: "chat",
  KICK: "kick",
  GAME_START: "game:start",
  GAME_VOTE: "game:vote",
  GAME_STOP: "game:stop",
  GAME_EVENT: "game:event",
});

export const SERVER_MESSAGE_TYPES = Object.freeze({
  WELCOME: "welcome",
  PLAYERS: "players",
  SYSTEM: "system",
  CHAT: "chat",
  KICKED: "kicked",
  LEFT: "left",
  ERROR: "error",
  GAME_EVENT: "game:event",
  GAME_STATE: "game:state",
  GAME_VOTES: "game:votes",
});

export const ERROR_CODES = Object.freeze({
  BAD_MESSAGE: "BAD_MESSAGE",
  ROOM_NOT_FOUND: "ROOM_NOT_FOUND",
  ROOM_FULL: "ROOM_FULL",
  NICKNAME_TAKEN: "NICKNAME_TAKEN",
  INVALID_NICKNAME: "INVALID_NICKNAME",
  ALREADY_IN_ROOM: "ALREADY_IN_ROOM",
  NOT_IN_ROOM: "NOT_IN_ROOM",
  NOT_OWNER: "NOT_OWNER",
  CANNOT_KICK_SELF: "CANNOT_KICK_SELF",
  PLAYER_NOT_FOUND: "PLAYER_NOT_FOUND",
  INVALID_CHAT: "INVALID_CHAT",
  RATE_LIMITED: "RATE_LIMITED",
  ROOM_CODE_EXHAUSTED: "ROOM_CODE_EXHAUSTED",
  GAME_NOT_ACTIVE: "GAME_NOT_ACTIVE",
  GAME_ALREADY_ACTIVE: "GAME_ALREADY_ACTIVE",
  GAME_NOT_FOUND: "GAME_NOT_FOUND",
  INVALID_PLAYER_COUNT: "INVALID_PLAYER_COUNT",
  GAME_ERROR: "GAME_ERROR",
  INTERNAL: "INTERNAL",
});

export const ERROR_MESSAGES = Object.freeze({
  [ERROR_CODES.BAD_MESSAGE]: "Invalid message.",
  [ERROR_CODES.ROOM_NOT_FOUND]: "Room not found. Check the code and try again.",
  [ERROR_CODES.ROOM_FULL]: "This room is full (16 players).",
  [ERROR_CODES.NICKNAME_TAKEN]: "That nickname is already taken in this room.",
  [ERROR_CODES.INVALID_NICKNAME]: "Nickname must be 1 to 20 characters.",
  [ERROR_CODES.ALREADY_IN_ROOM]: "You are already in a room.",
  [ERROR_CODES.NOT_IN_ROOM]: "You are not in a room.",
  [ERROR_CODES.NOT_OWNER]: "Only the host can do that.",
  [ERROR_CODES.CANNOT_KICK_SELF]: "You cannot kick yourself. Use Leave room instead.",
  [ERROR_CODES.PLAYER_NOT_FOUND]: "That player is no longer in the room.",
  [ERROR_CODES.INVALID_CHAT]: "Message must be 1 to 300 characters.",
  [ERROR_CODES.RATE_LIMITED]: "You are sending messages too fast. Wait a moment.",
  [ERROR_CODES.ROOM_CODE_EXHAUSTED]: "Could not create a room. Try again.",
  [ERROR_CODES.GAME_NOT_ACTIVE]: "No game is active in this room.",
  [ERROR_CODES.GAME_ALREADY_ACTIVE]: "A game is already active in this room.",
  [ERROR_CODES.GAME_NOT_FOUND]: "That game is not available.",
  [ERROR_CODES.INVALID_PLAYER_COUNT]: "Wrong number of players to start this game.",
  [ERROR_CODES.GAME_ERROR]: "Invalid game action.",
  [ERROR_CODES.INTERNAL]: "Something went wrong. Try again.",
});

// WebSocket close codes used by the room transport.
export const CLOSE_CODES = Object.freeze({
  NORMAL: 1000,
  REPLACED: 4001,
  KICKED: 4003,
});

// Client -> host messages. Keep these small and JSON-serializable.
export function makeCreate(nickname, skin) {
  const message = { type: CLIENT_MESSAGE_TYPES.CREATE, nickname };
  if (skin && typeof skin === "object") message.skin = skin;
  return message;
}

export function makeJoin(roomCode, nickname, token, skin) {
  const message = { type: CLIENT_MESSAGE_TYPES.JOIN, roomCode, nickname };
  if (token) message.token = token;
  if (skin && typeof skin === "object") message.skin = skin;
  return message;
}

export function makeLeave() {
  return { type: CLIENT_MESSAGE_TYPES.LEAVE };
}

export function makeChat(text) {
  return { type: CLIENT_MESSAGE_TYPES.CHAT, text };
}

export function makeKick(playerId) {
  return { type: CLIENT_MESSAGE_TYPES.KICK, playerId };
}

export function makeGameStart(gameId, options) {
  const message = { type: CLIENT_MESSAGE_TYPES.GAME_START, gameId };
  if (options !== undefined) message.options = options;
  return message;
}

export function makeGameVote(gameId) {
  return { type: CLIENT_MESSAGE_TYPES.GAME_VOTE, gameId };
}

export function makeGameStop() {
  return { type: CLIENT_MESSAGE_TYPES.GAME_STOP };
}

export function makeGameEvent(event) {
  return { type: CLIENT_MESSAGE_TYPES.GAME_EVENT, event };
}
