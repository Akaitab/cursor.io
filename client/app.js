// Browser entry point. Connects the room controller to the UI.
// The UI never touches a WebSocket. The controller never touches the DOM.

import { createRoomController } from "./room-controller.js";
import { createUI } from "./ui.js";
import { gameRegistry } from "../games/registry.js";
import { initLocalHost } from "./local-host.js";

const controller = createRoomController();
let ui = null;

ui = createUI({
  onCreate: (nickname, skin) => controller.createRoom(nickname, skin),
  onJoin: (roomCode, nickname, skin) => controller.joinRoom(roomCode, nickname, skin),
  onLeave: () => controller.leaveRoom(),
  onKick: (playerId, nickname) => {
    const agreed = window.confirm(`Kick ${nickname} from the room?`);
    if (agreed) controller.kick(playerId);
  },
  onSendChat: (text) => {
    ui.clearChatError();
    return controller.sendChat(text);
  },
  onStartGame: (gameId) => controller.startGame(gameId),
  onVoteGame: (gameId) => controller.voteGame(gameId),
  onStopGame: () => controller.stopGame(),
  onGameEvent: (name, data) => controller.sendGameEvent(name, data),
});

controller.on("busy", ({ scope, busy }) => {
  if (scope === "resume" && busy) {
    ui.showHomeNotice("Reconnecting to your room...", "info");
  }
  ui.setHomeBusy(scope, busy);
});

controller.on("joined", ({ room, youId }) => {
  ui.showLobby(room, youId);
  ui.updateGame(room.game, gameRegistry, room, youId);
});

controller.on("players", ({ room, youId }) => {
  ui.updatePlayers(room, youId);
});

controller.on("game", ({ game, room, youId }) => {
  ui.updateGame(game, gameRegistry, room, youId);
});

controller.on("message", ({ message, youId }) => {
  ui.appendMessage(message, youId);
});

controller.on("connection", ({ status }) => {
  ui.setConnectionState(status);
});

controller.on("error", ({ code, message, context }) => {
  if (context === "form") {
    ui.showFormError(message);
    return;
  }
  if (code === "RATE_LIMITED" || code === "INVALID_CHAT") {
    ui.showChatError(message);
    return;
  }
  ui.showToast(message);
});

controller.on("exit", ({ tone, message }) => {
  ui.showHome();
  if (message) ui.showHomeNotice(message, tone);
});

controller.on("notice", ({ tone, message }) => {
  ui.showHomeNotice(message, tone);
});

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const secure = window.location.protocol === "https:"
    || window.location.hostname === "localhost"
    || window.location.hostname === "127.0.0.1";
  if (!secure) return;

  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // The app still works without the service worker.
    });
  });
}

registerServiceWorker();

// If this browser has a saved room token, try to resume that player.
// Otherwise the home screen is already visible.
controller.boot();
initLocalHost();
