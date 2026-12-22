// Screens and rendering for the home screen and lobby.
// All dynamic values are written with textContent, never innerHTML.

import { createChatView } from "./chat.js";
import { PROTOCOL } from "../shared/protocol.js";
import { isRoomCodeFormat, normalizeRoomCode } from "../shared/room.js";
import { SKIN_COLORS, EYE_NAMES, MOUTH_NAMES, loadSavedSkin, saveSkin, randomSkin, renderAvatarSvg } from "./avatar.js";

function byId(id) {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing required element #${id}`);
  return element;
}

function nicknameLength(value) {
  return Array.from(value).length;
}

function avatarLetter(nickname) {
  const letters = Array.from(String(nickname || "").trim());
  return letters.length > 0 ? letters[0].toUpperCase() : "?";
}

export function createUI(handlers) {
  const elements = {
    homeScreen: byId("home-screen"),
    lobbyScreen: byId("lobby-screen"),
    leaveButton: byId("leave-button"),
    homeAlert: byId("home-alert"),
    tabCreate: byId("tab-create"),
    tabJoin: byId("tab-join"),
    createPanel: byId("create-panel"),
    joinPanel: byId("join-panel"),
    createForm: byId("create-form"),
    joinForm: byId("join-form"),
    createNickname: byId("create-nickname"),
    createSubmit: byId("create-submit"),
    joinCode: byId("join-code"),
    joinNickname: byId("join-nickname"),
    joinSubmit: byId("join-submit"),
    roomCode: byId("room-code"),
    connectionPill: byId("connection-pill"),
    reconnectBanner: byId("reconnect-banner"),
    playerCount: byId("player-count"),
    playerList: byId("player-list"),
    chatList: byId("chat-list"),
    chatForm: byId("chat-form"),
    chatInput: byId("chat-input"),
    chatSend: byId("chat-send"),
    chatCounter: byId("chat-counter"),
    chatError: byId("chat-error"),
    toast: byId("toast"),
    lobbyGameBar: byId("lobby-game-bar"),
    lobbyGameHint: byId("lobby-game-hint"),
    startBluffBtn: byId("start-bluff-btn"),
    startImposterBtn: byId("start-imposter-btn"),
    voteBluffBadge: byId("vote-bluff-badge"),
    voteImposterBadge: byId("vote-imposter-badge"),
    startMafiaBtn: byId("start-mafia-btn"),
    voteMafiaBadge: byId("vote-mafia-badge"),
    startDrawBtn: byId("start-draw-btn"),
    voteDrawBadge: byId("vote-draw-badge"),
    startCambioBtn: byId("start-cambio-btn"),
    voteCambioBadge: byId("vote-cambio-badge"),
    startAmongusBtn: byId("start-amongus-btn"),
    voteAmongusBadge: byId("vote-amongus-badge"),
    startConvergenceBtn: byId("start-convergence-btn"),
    voteConvergenceBadge: byId("vote-convergence-badge"),
    startCodenamesBtn: byId("start-codenames-btn"),
    voteCodenamesBadge: byId("vote-codenames-badge"),
    gameStageBar: byId("game-stage-bar"),
    activeGameBadge: byId("active-game-badge"),
    inGameSettingsBtn: byId("in-game-settings-btn"),
    inGameSettingsModal: byId("in-game-settings-modal"),
    inGameSettingsTitle: byId("in-game-settings-title"),
    inGameSettingsMeta: byId("in-game-settings-meta"),
    inGameSettingsClose: byId("in-game-settings-close"),
    inGameLeaveBtn: byId("in-game-leave-btn"),
    backToLobbyBtn: byId("back-to-lobby-btn"),
    gameHost: byId("game-host"),
    appRoot: document.querySelector(".app"),
    skinPreview: byId("skin-preview"),
    skinRandomBtn: byId("skin-random-btn"),
    skinColorPrev: byId("skin-color-prev"),
    skinColorNext: byId("skin-color-next"),
    skinEyesPrev: byId("skin-eyes-prev"),
    skinEyesNext: byId("skin-eyes-next"),
    skinMouthPrev: byId("skin-mouth-prev"),
    skinMouthNext: byId("skin-mouth-next"),
  };

  let homeMode = "create";
  let currentSkin = loadSavedSkin();

  function renderSkinBuilder() {
    if (!elements.skinPreview) return;
    elements.skinPreview.replaceChildren(renderAvatarSvg(currentSkin, 72));
    saveSkin(currentSkin);
  }

  function cycleSkin(key, delta, max) {
    currentSkin = {
      ...currentSkin,
      [key]: (currentSkin[key] + delta + max) % max,
    };
    renderSkinBuilder();
  }
  let busyScope = null;
  let currentYouId = null;
  let currentRoomPlayers = [];
  let connected = false;
  let toastTimer = null;
  let mountedGameId = null;
  let mountedGameModule = null;
  let currentGameView = null;
  let currentOwnerId = null;

  const chat = createChatView({
    list: elements.chatList,
    form: elements.chatForm,
    input: elements.chatInput,
    sendButton: elements.chatSend,
    counter: elements.chatCounter,
    errorElement: elements.chatError,
    onSend: (text) => handlers.onSendChat(text),
  });

  function clearHomeAlert() {
    elements.homeAlert.textContent = "";
    elements.homeAlert.hidden = true;
    elements.homeAlert.dataset.tone = "";
  }

  function setHomeAlert(text, tone = "info") {
    elements.homeAlert.textContent = text;
    elements.homeAlert.dataset.tone = tone;
    elements.homeAlert.hidden = !text;
  }

  function syncHomeControls() {
    const busy = busyScope !== null;
    const controls = elements.homeScreen.querySelectorAll("button, input");

    for (const control of controls) control.disabled = busy;

    if (!busy) {
      // Hidden tabs must not be reachable with the Tab key.
      elements.tabCreate.tabIndex = homeMode === "create" ? 0 : -1;
      elements.tabJoin.tabIndex = homeMode === "join" ? 0 : -1;
    }

    elements.createSubmit.disabled = busy;
    elements.joinSubmit.disabled = busy;
    elements.createSubmit.textContent = busyScope === "create" ? "Creating room..." : "Create room";
    elements.joinSubmit.textContent = busyScope === "join" ? "Joining room..." : "Join room";
  }

  function setHomeMode(mode, options = {}) {
    homeMode = mode === "join" ? "join" : "create";
    const creating = homeMode === "create";

    elements.tabCreate.setAttribute("aria-selected", String(creating));
    elements.tabJoin.setAttribute("aria-selected", String(!creating));
    elements.tabCreate.tabIndex = creating ? 0 : -1;
    elements.tabJoin.tabIndex = creating ? -1 : 0;
    elements.createPanel.hidden = !creating;
    elements.joinPanel.hidden = creating;

    if (!options.keepAlert) clearHomeAlert();

    if (options.focus) {
      (creating ? elements.createNickname : elements.joinCode).focus();
    }
  }

  function setHomeBusy(scope, busy) {
    if (busy) busyScope = scope;
    else if (busyScope === scope) busyScope = null;
    syncHomeControls();
  }

  function hideToast() {
    if (toastTimer !== null) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    elements.toast.hidden = true;
  }

  function showHome() {
    hideToast();
    elements.lobbyScreen.hidden = true;
    elements.homeScreen.hidden = false;
    if (elements.appRoot) elements.appRoot.classList.add("is-home");
    elements.leaveButton.hidden = true;
    unmountGame();
    currentYouId = null;
    currentOwnerId = null;
    connected = false;
    if (elements.inGameSettingsBtn) elements.inGameSettingsBtn.hidden = true;
    if (elements.inGameSettingsModal) elements.inGameSettingsModal.hidden = true;
    elements.lobbyScreen.classList.remove("is-in-game", "is-chat-open", "is-pictorial");
    chat.setEnabled(false);
    document.title = "Game Room";
  }

  function showHomeNotice(text, tone = "info") {
    showHome();
    setHomeAlert(text, tone);
  }

  function showFormError(text) {
    setHomeAlert(text, "error");
  }

  function showToast(text) {
    if (!text) return;
    elements.toast.textContent = text;
    elements.toast.hidden = false;
    if (toastTimer !== null) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastTimer = null;
      elements.toast.hidden = true;
    }, 4000);
  }

  function syncKickButtons() {
    const buttons = elements.playerList.querySelectorAll(".kick-button");
    for (const button of buttons) button.disabled = !connected;
  }

  function syncTileVotes(btn, badge, votes, youId) {
    const list = Array.isArray(votes) ? votes : [];
    const voted = list.includes(youId);
    btn.classList.toggle("is-upvoted", voted);
    if (badge) {
      badge.hidden = list.length === 0;
      badge.textContent = `▲ ${list.length}`;
      badge.classList.toggle("is-upvoted", voted);
    }
  }

  function syncGameBar(room, youId) {
    const isOwner = youId === room.ownerId;
    const count = Array.isArray(room.players) ? room.players.length : 0;
    const canStartBluff = isOwner && count >= 2 && count <= PROTOCOL.MAX_PLAYERS;
    const canStartImposter = isOwner && count >= 2 && count <= PROTOCOL.MAX_PLAYERS;
    const canStartMafia = isOwner && count >= 2 && count <= PROTOCOL.MAX_PLAYERS;
    const canStartDraw = isOwner && count >= 2 && count <= PROTOCOL.MAX_PLAYERS;
    const canStartCambio = isOwner && count >= 2 && count <= PROTOCOL.MAX_PLAYERS;
    const canStartAmongus = isOwner && count >= 2 && count <= PROTOCOL.MAX_PLAYERS;
    const canStartConvergence = isOwner && count >= 2 && count <= PROTOCOL.MAX_PLAYERS;
    const votes = room.gameVotes && typeof room.gameVotes === "object" ? room.gameVotes : {};

    elements.startBluffBtn.hidden = false;
    elements.startBluffBtn.disabled = isOwner ? (!canStartBluff || !connected) : !connected;
    elements.startBluffBtn.dataset.mode = isOwner ? "start" : "vote";

    elements.startImposterBtn.hidden = false;
    elements.startImposterBtn.disabled = isOwner ? (!canStartImposter || !connected) : !connected;
    elements.startImposterBtn.dataset.mode = isOwner ? "start" : "vote";

    elements.startMafiaBtn.hidden = false;
    elements.startMafiaBtn.disabled = isOwner ? (!canStartMafia || !connected) : !connected;
    elements.startMafiaBtn.dataset.mode = isOwner ? "start" : "vote";

    elements.startDrawBtn.hidden = false;
    elements.startDrawBtn.disabled = isOwner ? (!canStartDraw || !connected) : !connected;
    elements.startDrawBtn.dataset.mode = isOwner ? "start" : "vote";

    elements.startCambioBtn.hidden = false;
    elements.startCambioBtn.disabled = isOwner ? (!canStartCambio || !connected) : !connected;
    elements.startCambioBtn.dataset.mode = isOwner ? "start" : "vote";
    elements.startAmongusBtn.hidden = false;
    elements.startAmongusBtn.disabled = isOwner ? (!canStartAmongus || !connected) : !connected;
    elements.startAmongusBtn.dataset.mode = isOwner ? "start" : "vote";
    if (elements.startConvergenceBtn) {
      elements.startConvergenceBtn.hidden = false;
      elements.startConvergenceBtn.disabled = isOwner ? (!canStartConvergence || !connected) : !connected;
      elements.startConvergenceBtn.dataset.mode = isOwner ? "start" : "vote";
    }

    const bluffVotes = Array.isArray(votes.bluff) ? votes.bluff.length : 0;
    const imposterVotes = Array.isArray(votes.imposter) ? votes.imposter.length : 0;
    const mafiaVotes = Array.isArray(votes.mafia) ? votes.mafia.length : 0;
    const drawVotes = Array.isArray(votes.draw) ? votes.draw.length : 0;
    const cambioVotes = Array.isArray(votes.cambio) ? votes.cambio.length : 0;
    const amongusVotes = Array.isArray(votes.amongus) ? votes.amongus.length : 0;
    const convergenceVotes = Array.isArray(votes.convergence) ? votes.convergence.length : 0;
    const codenamesVotes = Array.isArray(votes.codenames) ? votes.codenames.length : 0;
    elements.startBluffBtn.style.order = String(-bluffVotes);
    elements.startImposterBtn.style.order = String(-imposterVotes);
    elements.startMafiaBtn.style.order = String(-mafiaVotes);
    elements.startDrawBtn.style.order = String(-drawVotes);
    elements.startCambioBtn.style.order = String(-cambioVotes);
    elements.startAmongusBtn.style.order = String(-amongusVotes);
    if (elements.startConvergenceBtn) elements.startConvergenceBtn.style.order = String(-convergenceVotes);
    if (elements.startCodenamesBtn) elements.startCodenamesBtn.style.order = String(-codenamesVotes);

    syncTileVotes(elements.startBluffBtn, elements.voteBluffBadge, votes.bluff, youId);
    syncTileVotes(elements.startImposterBtn, elements.voteImposterBadge, votes.imposter, youId);
    syncTileVotes(elements.startMafiaBtn, elements.voteMafiaBadge, votes.mafia, youId);
    syncTileVotes(elements.startDrawBtn, elements.voteDrawBadge, votes.draw, youId);
    syncTileVotes(elements.startCambioBtn, elements.voteCambioBadge, votes.cambio, youId);
    syncTileVotes(elements.startAmongusBtn, elements.voteAmongusBadge, votes.amongus, youId);
    if (elements.startConvergenceBtn && elements.voteConvergenceBadge) syncTileVotes(elements.startConvergenceBtn, elements.voteConvergenceBadge, votes.convergence, youId);
    if (elements.startCodenamesBtn && elements.voteCodenamesBadge) syncTileVotes(elements.startCodenamesBtn, elements.voteCodenamesBadge, votes.codenames, youId);

    elements.lobbyGameHint.textContent = isOwner
      ? "Choose a game to start"
      : "Tap a game to upvote · Waiting for host to start";
    elements.backToLobbyBtn.hidden = !isOwner;
  }

  function unmountGame() {
    if (mountedGameModule && mountedGameModule.ui && typeof mountedGameModule.ui.unmount === "function") {
      try {
        mountedGameModule.ui.unmount();
      } catch {
        // Ignore unmount errors when cleaning up.
      }
    }
    mountedGameId = null;
    mountedGameModule = null;
    currentGameView = null;
    elements.gameHost.replaceChildren();
    elements.gameHost.hidden = true;
    elements.gameStageBar.hidden = true;
    if (elements.inGameSettingsBtn) elements.inGameSettingsBtn.hidden = true;
    if (elements.inGameSettingsModal) elements.inGameSettingsModal.hidden = true;
    elements.lobbyScreen.classList.remove("is-in-game", "is-chat-open", "is-pictorial");
  }

  function updateGame(game, registry, room, youId) {
    currentYouId = youId;
    if (room) currentOwnerId = room.ownerId;
    if (room) syncGameBar(room, youId);

    if (!game || !game.active || !game.id) {
      unmountGame();
      if (room) document.title = `Room ${room.code} | Game Room`;
      return;
    }

    const mod = registry && registry[game.id];
    if (!mod || !mod.ui) {
      unmountGame();
      return;
    }

    currentGameView = game.state;
    elements.gameHost.hidden = false;
    elements.gameStageBar.hidden = false;
    elements.lobbyScreen.classList.add("is-in-game");
    elements.lobbyScreen.classList.toggle("is-pictorial", mod.id === "draw");
    elements.activeGameBadge.textContent = `Playing ${mod.title || mod.id}`;
    if (elements.inGameSettingsBtn) elements.inGameSettingsBtn.hidden = false;
    if (elements.inGameSettingsTitle) elements.inGameSettingsTitle.textContent = `${mod.title || mod.id} Settings`;
    if (elements.inGameSettingsMeta) {
      elements.inGameSettingsMeta.textContent = currentYouId === currentOwnerId
        ? "Host options: you can force-end the match for everyone or leave the room."
        : "Leave the room to return to the home screen.";
    }
    elements.backToLobbyBtn.hidden = currentYouId !== currentOwnerId;
    if (room) document.title = `${mod.title || mod.id} | Room ${room.code}`;

    if (mountedGameId !== mod.id) {
      unmountGame();
      elements.gameHost.hidden = false;
      elements.gameStageBar.hidden = false;
      elements.lobbyScreen.classList.add("is-in-game");
      elements.lobbyScreen.classList.toggle("is-pictorial", mod.id === "draw");
      mountedGameId = mod.id;
      mountedGameModule = mod;
      currentGameView = game.state;
      mod.ui.mount(elements.gameHost, {
        sendEvent: (name, data) => handlers.onGameEvent(name, data),
        getView: () => currentGameView,
        getYouId: () => currentYouId,
        getPlayers: () => currentRoomPlayers,
        isOwner: () => currentYouId === currentOwnerId,
        onBackToLobby: () => handlers.onStopGame(),
        onStartNewRound: () => handlers.onStartGame(mod.id),
      });
    } else if (typeof mod.ui.update === "function") {
      mod.ui.update(currentGameView);
    }
  }

  function renderPlayers(room, youId) {
    elements.playerCount.textContent = `${room.players.length} / ${PROTOCOL.MAX_PLAYERS}`;
    const fragment = document.createDocumentFragment();

    const sortedPlayers = [...room.players].sort((a, b) => (b.points || 0) - (a.points || 0));
    for (const player of sortedPlayers) {
      const item = document.createElement("li");
      item.className = "player";
      if (!player.connected) item.classList.add("player--offline");
      if (player.id === youId) item.classList.add("player--you");

      const avatar = document.createElement("span");
      avatar.className = "avatar avatar--skin";
      avatar.setAttribute("aria-hidden", "true");
      avatar.append(renderAvatarSvg(player.skin, 38));

      const info = document.createElement("div");
      info.className = "player-info";

      const nameLine = document.createElement("div");
      nameLine.className = "player-name-line";

      const name = document.createElement("span");
      name.className = "player-name";
      name.textContent = player.nickname;
      nameLine.append(name);

      if (player.id === room.ownerId || player.isOwner) {
        const ownerBadge = document.createElement("span");
        ownerBadge.className = "badge badge--owner";
        ownerBadge.textContent = "Host";
        nameLine.append(ownerBadge);
      }
      if (player.id === youId) {
        const youBadge = document.createElement("span");
        youBadge.className = "badge badge--you";
        youBadge.textContent = "You";
        nameLine.append(youBadge);
      }
      if (!player.connected) {
        const offlineBadge = document.createElement("span");
        offlineBadge.className = "badge badge--offline";
        offlineBadge.textContent = "Disconnected";
        nameLine.append(offlineBadge);
      }

      info.append(nameLine);

      if (player.id !== room.ownerId && !player.connected) {
        const sub = document.createElement("span");
        sub.className = "player-sub";
        sub.textContent = "Waiting to reconnect";
        info.append(sub);
      }

      const pts = Number.isFinite(player.points) ? player.points : 0;
      const ptsBadge = document.createElement("span");
      ptsBadge.className = "points-badge";
      ptsBadge.textContent = `${pts} pt${pts === 1 ? "" : "s"}`;

      item.append(avatar, info, ptsBadge);

      if (youId === room.ownerId && player.id !== youId) {
        const kickButton = document.createElement("button");
        kickButton.type = "button";
        kickButton.className = "btn btn-kick kick-button";
        kickButton.textContent = "Kick";
        kickButton.disabled = !connected;
        kickButton.setAttribute("aria-label", `Kick ${player.nickname} from the room`);
        kickButton.addEventListener("click", () => {
          handlers.onKick(player.id, player.nickname);
        });
        item.append(kickButton);
      }

      fragment.append(item);
    }

    elements.playerList.replaceChildren(fragment);
  }

  function updatePlayers(room, youId) {
    currentOwnerId = room.ownerId;
    currentRoomPlayers = Array.isArray(room.players) ? room.players : [];
    renderPlayers(room, youId);
    syncGameBar(room, youId);
  }

  function setConnectionState(status) {
    const online = status === "online";
    connected = online;

    elements.connectionPill.textContent = online ? "Connected" : "Reconnecting";
    elements.connectionPill.dataset.state = online ? "online" : "reconnecting";
    elements.reconnectBanner.hidden = online;
    chat.setEnabled(online);
    syncKickButtons();
  }

  function showLobby(room, youId) {
    hideToast();
    clearHomeAlert();
    elements.homeScreen.hidden = true;
    elements.lobbyScreen.hidden = false;
    if (elements.appRoot) elements.appRoot.classList.remove("is-home");
    elements.leaveButton.hidden = false;
    currentYouId = youId;
    currentOwnerId = room.ownerId;
    currentRoomPlayers = Array.isArray(room.players) ? room.players : [];
    elements.roomCode.textContent = room.code;
    renderPlayers(room, youId);
    syncGameBar(room, youId);
    chat.clearError();
    chat.render(room.messages, youId);
    setConnectionState("online");
    document.title = `Room ${room.code} | Game Room`;
  }

  function appendMessage(message, youId) {
    chat.append(message, youId);
  }

  function validateNickname(nickname) {
    if (nicknameLength(nickname) < 1) return "Enter a nickname.";
    if (nicknameLength(nickname) > PROTOCOL.MAX_NICKNAME_LENGTH) {
      return "Nickname must be 1 to 20 characters.";
    }
    return null;
  }

  elements.tabCreate.addEventListener("click", () => setHomeMode("create"));
  elements.tabJoin.addEventListener("click", () => setHomeMode("join"));
  elements.tabCreate.addEventListener("keydown", (event) => {
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      setHomeMode("join", { focus: true });
    }
  });
  elements.tabJoin.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      setHomeMode("create", { focus: true });
    }
  });

  elements.joinCode.addEventListener("input", () => {
    const cleaned = elements.joinCode.value.toUpperCase().replace(/\s+/g, "");
    if (elements.joinCode.value !== cleaned) elements.joinCode.value = cleaned;
  });

  elements.createForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busyScope !== null) return;

    const nickname = elements.createNickname.value.trim();
    const error = validateNickname(nickname);
    if (error) {
      setHomeAlert(error, "error");
      elements.createNickname.focus();
      return;
    }

    clearHomeAlert();
    handlers.onCreate(nickname, currentSkin);
  });

  elements.joinForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busyScope !== null) return;

    const code = normalizeRoomCode(elements.joinCode.value);
    const nickname = elements.joinNickname.value.trim();

    if (!isRoomCodeFormat(code)) {
      setHomeAlert("Room codes have 5 characters. They never use O, 0, I or 1.", "error");
      elements.joinCode.focus();
      return;
    }

    const error = validateNickname(nickname);
    if (error) {
      setHomeAlert(error, "error");
      elements.joinNickname.focus();
      return;
    }

    clearHomeAlert();
    handlers.onJoin(code, nickname, currentSkin);
  });

  renderSkinBuilder();
  if (elements.skinRandomBtn) {
    elements.skinRandomBtn.addEventListener("click", () => {
      currentSkin = randomSkin();
      renderSkinBuilder();
    });
  }
  if (elements.skinColorPrev) elements.skinColorPrev.addEventListener("click", () => cycleSkin("color", -1, SKIN_COLORS.length));
  if (elements.skinColorNext) elements.skinColorNext.addEventListener("click", () => cycleSkin("color", 1, SKIN_COLORS.length));
  if (elements.skinEyesPrev) elements.skinEyesPrev.addEventListener("click", () => cycleSkin("eyes", -1, EYE_NAMES.length));
  if (elements.skinEyesNext) elements.skinEyesNext.addEventListener("click", () => cycleSkin("eyes", 1, EYE_NAMES.length));
  if (elements.skinMouthPrev) elements.skinMouthPrev.addEventListener("click", () => cycleSkin("mouth", -1, MOUTH_NAMES.length));
  if (elements.skinMouthNext) elements.skinMouthNext.addEventListener("click", () => cycleSkin("mouth", 1, MOUTH_NAMES.length));

  elements.leaveButton.addEventListener("click", () => {
    handlers.onLeave();
  });

  elements.startBluffBtn.addEventListener("click", () => {
    if (elements.startBluffBtn.dataset.mode === "vote") {
      handlers.onVoteGame("bluff");
    } else {
      handlers.onStartGame("bluff");
    }
  });

  elements.startImposterBtn.addEventListener("click", () => {
    if (elements.startImposterBtn.dataset.mode === "vote") {
      handlers.onVoteGame("imposter");
    } else {
      handlers.onStartGame("imposter");
    }
  });

  elements.startMafiaBtn.addEventListener("click", () => {
    if (elements.startMafiaBtn.dataset.mode === "vote") {
      handlers.onVoteGame("mafia");
    } else {
      handlers.onStartGame("mafia");
    }
  });

  elements.startDrawBtn.addEventListener("click", () => {
    if (elements.startDrawBtn.dataset.mode === "vote") {
      handlers.onVoteGame("draw");
    } else {
      handlers.onStartGame("draw");
    }
  });

  elements.startCambioBtn.addEventListener("click", () => {
    if (elements.startCambioBtn.dataset.mode === "vote") {
      handlers.onVoteGame("cambio");
    } else {
      handlers.onStartGame("cambio");
    }
  });
  elements.startAmongusBtn.addEventListener("click", () => {
    if (elements.startAmongusBtn.dataset.mode === "vote") {
      handlers.onVoteGame("amongus");
    } else {
      handlers.onStartGame("amongus");
    }
  });
  if (elements.startConvergenceBtn) {
    elements.startConvergenceBtn.addEventListener("click", () => {
      if (elements.startConvergenceBtn.dataset.mode === "vote") {
        handlers.onVoteGame("convergence");
      } else {
        handlers.onStartGame("convergence");
      }
    });
  }
  if (elements.startCodenamesBtn) {
    elements.startCodenamesBtn.addEventListener("click", () => {
      if (elements.startCodenamesBtn.dataset.mode === "vote") {
        handlers.onVoteGame("codenames");
      } else {
        handlers.onStartGame("codenames");
      }
    });
  }

  const closeInGameSettings = () => {
    if (elements.inGameSettingsModal) elements.inGameSettingsModal.hidden = true;
  };
  if (elements.inGameSettingsBtn) {
    elements.inGameSettingsBtn.addEventListener("click", () => {
      if (elements.inGameSettingsModal) elements.inGameSettingsModal.hidden = false;
    });
  }
  if (elements.inGameSettingsClose) {
    elements.inGameSettingsClose.addEventListener("click", closeInGameSettings);
  }
  if (elements.inGameSettingsModal) {
    elements.inGameSettingsModal.addEventListener("click", (ev) => {
      if (ev.target === elements.inGameSettingsModal) closeInGameSettings();
    });
  }
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && elements.inGameSettingsModal && !elements.inGameSettingsModal.hidden) {
      closeInGameSettings();
    }
  });
  if (elements.inGameLeaveBtn) {
    elements.inGameLeaveBtn.addEventListener("click", () => {
      closeInGameSettings();
      handlers.onLeave();
    });
  }
  elements.backToLobbyBtn.addEventListener("click", () => {
    closeInGameSettings();
    handlers.onStopGame();
  });


  // Start on the home screen with the create tab selected.
  setHomeMode("create");
  syncHomeControls();
  showHome();

  return {
    showHome,
    showHomeNotice,
    showFormError,
    showLobby,
    updatePlayers,
    updateGame,
    appendMessage,
    setHomeBusy,
    setConnectionState,
    showToast,
    showChatError: (text) => chat.showError(text),
    clearChatError: () => chat.clearError(),
  };
}
