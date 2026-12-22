// Client-side room connection manager.
//
// It uses only the transport interface from transport.js. It keeps the token,
// handles automatic reconnect after a dropped socket, and turns small server
// messages into changes for the UI.

import { getWebSocketUrl } from "../config.js";
import { createWebSocketTransport } from "./transport.js";
import { loadIdentity, saveIdentity, clearIdentity } from "./storage.js";
import { normalizeRoomCode } from "../shared/room.js";
import {
  PROTOCOL,
  CLOSE_CODES,
  SERVER_MESSAGE_TYPES,
  makeCreate,
  makeJoin,
  makeLeave,
  makeChat,
  makeKick,
  makeGameStart,
  makeGameVote,
  makeGameStop,
  makeGameEvent,
} from "../shared/protocol.js";

const DEFAULT_STORAGE = {
  load: () => loadIdentity(),
  save: (identity) => saveIdentity(identity),
  clear: () => clearIdentity(),
};

const CONNECTION_ERROR_MESSAGE = "Cannot reach the room server. Check your connection and try again.";
const RESUME_ERROR_MESSAGE = "Could not reconnect to your room. Check your connection and try again.";
const RECONNECT_BASE_MS = 400;
const RECONNECT_MAX_MS = 5000;
const KNOWN_EVENTS = ["busy", "joined", "players", "message", "game", "error", "exit", "notice", "connection"];

export function createRoomController(options = {}) {
  const transportFactory = options.createTransport
    || ((url) => createWebSocketTransport(url));
  const resolveUrl = options.getUrl || (() => getWebSocketUrl());
  const storage = options.storage || DEFAULT_STORAGE;
  const setTimer = options.setTimeout || ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = options.clearTimeout || ((id) => clearTimeout(id));

  const listeners = Object.create(null);
  for (const event of KNOWN_EVENTS) listeners[event] = [];

  let phase = "home"; // "home" | "joining" | "inRoom"
  let session = null; // { roomCode, nickname, playerId, token, room }
  let pending = null; // { kind: "create" | "join" | "resume", nickname, roomCode?, token? }
  let transport = null;
  let generation = 0;
  let reconnectTimer = null;
  let reconnectAttempt = 0;

  function on(event, handler) {
    if (!Array.isArray(listeners[event])) throw new Error(`Unknown controller event: ${event}`);
    if (typeof handler !== "function") throw new TypeError("Handler must be a function.");
    listeners[event].push(handler);
    return () => {
      const index = listeners[event].indexOf(handler);
      if (index !== -1) listeners[event].splice(index, 1);
    };
  }

  function emit(event, payload) {
    for (const handler of [...listeners[event]]) handler(payload);
  }

  function clearReconnectTimer() {
    if (reconnectTimer !== null) {
      clearTimer(reconnectTimer);
      reconnectTimer = null;
    }
  }

  // Invalidate every handler that belongs to an older socket, then close it.
  function invalidateTransport() {
    generation += 1;
    const old = transport;
    transport = null;
    if (old) {
      try {
        old.disconnect(CLOSE_CODES.NORMAL, "Client closed the connection.");
      } catch {
        // The old transport may already be closed.
      }
    }
    return generation;
  }

  function finishToHome({ reason, tone = "info", message = "", clearStoredIdentity = false, emitBusy = null }) {
    invalidateTransport();
    clearReconnectTimer();
    phase = "home";
    session = null;
    pending = null;
    reconnectAttempt = 0;
    if (clearStoredIdentity) storage.clear();
    if (emitBusy) emit("busy", { scope: emitBusy, busy: false });
    emit("exit", { reason, tone, message });
  }

  function handleFormConnectionError() {
    const kind = pending && (pending.kind === "create" || pending.kind === "join") ? pending.kind : null;
    invalidateTransport();
    clearReconnectTimer();
    phase = "home";
    pending = null;
    reconnectAttempt = 0;
    if (kind) emit("busy", { scope: kind, busy: false });
    emit("error", {
      code: "CONNECTION_FAILED",
      message: CONNECTION_ERROR_MESSAGE,
      context: "form",
    });
  }

  function handleJoinConnectionLost() {
    // A boot-time resume gets one attempt. The stored token stays so a reload
    // or a join can try again while the grace period is still open.
    if (pending && pending.kind === "resume") {
      invalidateTransport();
      phase = "home";
      pending = null;
      emit("busy", { scope: "resume", busy: false });
      emit("notice", { tone: "info", message: RESUME_ERROR_MESSAGE });
      return;
    }
    handleFormConnectionError();
  }

  function scheduleReconnect() {
    if (phase !== "inRoom" || !session || reconnectTimer !== null) return;
    const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * (2 ** reconnectAttempt));
    reconnectAttempt += 1;
    emit("connection", { status: "reconnecting" });
    reconnectTimer = setTimer(() => {
      reconnectTimer = null;
      if (phase !== "inRoom" || !session) return;
      pending = {
        kind: "resume",
        roomCode: session.roomCode,
        nickname: session.nickname,
        token: session.token,
      };
      openConnection(makeJoin(session.roomCode, session.nickname, session.token));
    }, delay);
  }

  function handleRoomConnectionLost(event) {
    if (event && event.code === CLOSE_CODES.REPLACED) {
      finishToHome({
        reason: "replaced",
        tone: "error",
        message: "This room was opened in another tab.",
        clearStoredIdentity: false,
      });
      return;
    }
    if (event && event.code === CLOSE_CODES.KICKED) {
      finishToHome({
        reason: "kicked",
        tone: "error",
        message: "You were kicked from the room by the owner.",
        clearStoredIdentity: true,
      });
      return;
    }
    pending = null;
    scheduleReconnect();
  }

  function handleTransportClosed(event) {
    transport = null;
    if (phase === "joining") handleJoinConnectionLost();
    else if (phase === "inRoom") handleRoomConnectionLost(event);
  }

  function handleSocketFailure() {
    transport = null;
    if (phase === "joining") handleJoinConnectionLost();
    else if (phase === "inRoom") handleRoomConnectionLost({ code: 1006 });
  }

  function openConnection(payload) {
    const myGeneration = invalidateTransport();

    let nextTransport;
    try {
      const url = resolveUrl();
      nextTransport = transportFactory(url);
    } catch {
      handleSocketFailure();
      return;
    }

    transport = nextTransport;

    nextTransport.onOpen(() => {
      if (myGeneration !== generation) return;
      nextTransport.send(payload);
    });
    nextTransport.onMessage((message) => {
      if (myGeneration !== generation) return;
      handleMessage(message);
    });
    nextTransport.onClose((event) => {
      if (myGeneration !== generation) return;
      handleTransportClosed(event || { code: 1006 });
    });
    nextTransport.onError(() => {
      // A close event follows and drives reconnect behavior.
    });

    try {
      nextTransport.connect();
    } catch {
      if (myGeneration === generation) {
        transport = null;
        handleSocketFailure();
      }
    }
  }

  function handleWelcome(message) {
    if (!message.room || typeof message.room.code !== "string" || !Array.isArray(message.room.players)) return;
    if (typeof message.playerId !== "string" || typeof message.token !== "string") return;

    const player = message.room.players.find((item) => item.id === message.playerId);
    if (!player) return;

    const priorPending = pending;
    const scope = priorPending && (priorPending.kind === "create" || priorPending.kind === "join" || priorPending.kind === "resume")
      ? priorPending.kind
      : null;

    clearReconnectTimer();
    reconnectAttempt = 0;
    pending = null;
    phase = "inRoom";
    session = {
      roomCode: message.room.code,
      nickname: player.nickname,
      playerId: message.playerId,
      token: message.token,
      room: message.room,
    };

    storage.save({
      roomCode: session.roomCode,
      playerId: session.playerId,
      token: session.token,
      nickname: session.nickname,
    });

    if (scope) emit("busy", { scope, busy: false });
    emit("joined", {
      room: message.room,
      youId: message.playerId,
      nickname: player.nickname,
      resumed: Boolean(priorPending && priorPending.kind === "resume"),
    });
  }

  function handleServerError(message) {
    const code = typeof message.code === "string" ? message.code : "INTERNAL";
    const text = typeof message.message === "string" && message.message
      ? message.message
      : "Something went wrong. Try again.";

    // This error rejected a stored-token resume, during boot or during reconnect.
    if (pending && pending.kind === "resume") {
      const wasBootResume = phase === "joining";
      invalidateTransport();
      clearReconnectTimer();
      phase = "home";
      session = null;
      pending = null;
      reconnectAttempt = 0;
      storage.clear();
      if (wasBootResume) emit("busy", { scope: "resume", busy: false });
      emit("notice", { tone: "error", message: text });
      return;
    }

    if (phase === "joining" && pending) {
      const scope = pending.kind;
      invalidateTransport();
      clearReconnectTimer();
      phase = "home";
      pending = null;
      if (scope === "create" || scope === "join") emit("busy", { scope, busy: false });
      emit("error", { code, message: text, context: "form" });
      return;
    }

    if (phase === "inRoom") {
      emit("error", { code, message: text, context: "room" });
    }
  }

  function handleMessage(message) {
    if (!message || typeof message !== "object") return;

    switch (message.type) {
      case SERVER_MESSAGE_TYPES.WELCOME:
        handleWelcome(message);
        break;

      case SERVER_MESSAGE_TYPES.PLAYERS:
        if (phase !== "inRoom" || !session) return;
        if (Array.isArray(message.players)) session.room.players = message.players;
        if (typeof message.ownerId === "string" || message.ownerId === null) session.room.ownerId = message.ownerId;
        emit("players", { room: session.room, youId: session.playerId });
        break;

      case SERVER_MESSAGE_TYPES.GAME_VOTES:
        if (phase !== "inRoom" || !session) return;
        session.room.gameVotes = message.gameVotes && typeof message.gameVotes === "object" ? message.gameVotes : {};
        emit("players", { room: session.room, youId: session.playerId });
        break;

      case SERVER_MESSAGE_TYPES.CHAT:
      case SERVER_MESSAGE_TYPES.SYSTEM: {
        if (phase !== "inRoom" || !session) return;
        const entry = message.message;
        if (!entry || typeof entry !== "object" || typeof entry.id !== "string" || typeof entry.text !== "string") return;
        if (!Array.isArray(session.room.messages)) session.room.messages = [];
        if (session.room.messages.some((item) => item.id === entry.id)) return;
        session.room.messages.push(entry);
        while (session.room.messages.length > PROTOCOL.CHAT_HISTORY_LIMIT) session.room.messages.shift();
        emit("message", { message: entry, youId: session.playerId });
        break;
      }

      case SERVER_MESSAGE_TYPES.KICKED:
        if (phase !== "inRoom") return;
        finishToHome({
          reason: "kicked",
          tone: "error",
          message: typeof message.message === "string" && message.message
            ? message.message
            : "You were kicked from the room by the owner.",
          clearStoredIdentity: true,
        });
        break;

      case SERVER_MESSAGE_TYPES.LEFT:
        if (phase !== "inRoom") return;
        finishToHome({
          reason: "left",
          tone: "info",
          message: "You left the room.",
          clearStoredIdentity: true,
        });
        break;

      case SERVER_MESSAGE_TYPES.ERROR:
        handleServerError(message);
        break;

      case SERVER_MESSAGE_TYPES.GAME_EVENT:
        break;

      case SERVER_MESSAGE_TYPES.GAME_STATE:
        if (phase !== "inRoom" || !session) return;
        if (message.game && typeof message.game === "object") {
          session.room.game = message.game;
          emit("game", {
            game: message.game,
            room: session.room,
            youId: session.playerId,
          });
        }
        break;

      default:
        break;
    }
  }

  function boot() {
    if (phase !== "home") return false;
    const identity = storage.load();
    if (!identity) return false;

    phase = "joining";
    session = null;
    pending = {
      kind: "resume",
      roomCode: identity.roomCode,
      nickname: identity.nickname,
      token: identity.token,
    };
    emit("busy", { scope: "resume", busy: true });
    openConnection(makeJoin(identity.roomCode, identity.nickname, identity.token));
    return true;
  }

  function createRoom(nickname, skin) {
    if (phase !== "home") return false;
    phase = "joining";
    session = null;
    pending = { kind: "create", nickname: String(nickname ?? ""), skin };
    emit("busy", { scope: "create", busy: true });
    openConnection(makeCreate(pending.nickname, skin));
    return true;
  }

  function joinRoom(roomCode, nickname, skin) {
    if (phase !== "home") return false;
    const code = normalizeRoomCode(String(roomCode ?? ""));
    const name = String(nickname ?? "");
    phase = "joining";
    session = null;
    pending = { kind: "join", roomCode: code, nickname: name, skin };
    emit("busy", { scope: "join", busy: true });
    openConnection(makeJoin(code, name, undefined, skin));
    return true;
  }

  function leaveRoom() {
    if (phase === "joining") {
      const scope = pending && (pending.kind === "create" || pending.kind === "join" || pending.kind === "resume")
        ? pending.kind
        : null;
      invalidateTransport();
      clearReconnectTimer();
      phase = "home";
      pending = null;
      reconnectAttempt = 0;
      if (scope) emit("busy", { scope, busy: false });
      return true;
    }
    if (phase !== "inRoom" || !session) return false;

    // Send leave before closing. WebSocket preserves order, so the host gets
    // "leave" first. The UI returns home right away and does not wait.
    if (transport && transport.isOpen()) {
      try {
        transport.send(makeLeave());
      } catch {
        // The slot will expire through the normal grace timer.
      }
    }

    finishToHome({
      reason: "left",
      tone: "info",
      message: "You left the room.",
      clearStoredIdentity: true,
    });
    return true;
  }

  function sendChat(text) {
    if (phase !== "inRoom" || !session) return false;
    if (!transport || !transport.isOpen()) {
      emit("error", {
        code: "NOT_CONNECTED",
        message: "You are not connected. Wait for the connection to return.",
        context: "room",
      });
      return false;
    }
    let sent = false;
    try {
      sent = transport.send(makeChat(String(text ?? "")));
    } catch {
      sent = false;
    }
    if (!sent) {
      emit("error", {
        code: "NOT_CONNECTED",
        message: "You are not connected. Wait for the connection to return.",
        context: "room",
      });
    }
    return sent;
  }

  function kick(playerId) {
    if (phase !== "inRoom" || !session) return false;
    if (!transport || !transport.isOpen()) {
      emit("error", {
        code: "NOT_CONNECTED",
        message: "You are not connected. Wait for the connection to return.",
        context: "room",
      });
      return false;
    }
    let sent = false;
    try {
      sent = transport.send(makeKick(String(playerId ?? "")));
    } catch {
      sent = false;
    }
    if (!sent) {
      emit("error", {
        code: "NOT_CONNECTED",
        message: "You are not connected. Wait for the connection to return.",
        context: "room",
      });
    }
    return sent;
  }

  function getState() {
    return {
      phase,
      reconnecting: reconnectTimer !== null || (pending !== null && pending.kind === "resume" && phase === "inRoom"),
      session: session
        ? {
          roomCode: session.roomCode,
          nickname: session.nickname,
          playerId: session.playerId,
          room: JSON.parse(JSON.stringify(session.room)),
        }
        : null,
    };
  }

  function destroy() {
    invalidateTransport();
    clearReconnectTimer();
    phase = "home";
    session = null;
    pending = null;
  }

  function sendWhenOpen(payload) {
    if (phase !== "inRoom" || !session) return false;
    if (!transport || !transport.isOpen()) {
      emit("error", {
        code: "NOT_CONNECTED",
        message: "You are not connected. Wait for the connection to return.",
        context: "room",
      });
      return false;
    }
    let sent = false;
    try {
      sent = transport.send(payload);
    } catch {
      sent = false;
    }
    if (!sent) {
      emit("error", {
        code: "NOT_CONNECTED",
        message: "You are not connected. Wait for the connection to return.",
        context: "room",
      });
    }
    return sent;
  }

  function startGame(gameId, options) {
    return sendWhenOpen(makeGameStart(String(gameId ?? ""), options));
  }

  function voteGame(gameId) {
    return sendWhenOpen(makeGameVote(String(gameId ?? "")));
  }

  function stopGame() {
    return sendWhenOpen(makeGameStop());
  }

  function sendGameEvent(name, data) {
    return sendWhenOpen(makeGameEvent({ name: String(name ?? ""), data }));
  }

  return {
    on,
    boot,
    createRoom,
    joinRoom,
    leaveRoom,
    sendChat,
    kick,
    startGame,
    voteGame,
    stopGame,
    sendGameEvent,
    getState,
    destroy,
  };
}
