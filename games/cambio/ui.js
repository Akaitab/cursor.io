// Browser-only UI for Cambio (Cabo). Pure DOM APIs + textContent only (never innerHTML).

import { CAMBIO_EVENTS, cardValue } from "./rules.js";
import { renderAvatarSvg } from "../../client/avatar.js";

const SUIT_SYMBOLS = { S: "♠", H: "♥", D: "♦", C: "♣", R: "★", B: "★" };
const FACE_ART = {
  J: "./games/bluff/assets/card-jack.jpg",
  Q: "./games/bluff/assets/card-queen.jpg",
  K: "./games/bluff/assets/card-king.jpg",
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function isRedCard(card) {
  return Boolean(card && (card.suit === "H" || card.suit === "D" || card.suit === "R"));
}

// Standard playing card pip coordinates on a 3x5 grid (col 1..3, row 1..5).
const PIP_LAYOUTS = {
  A: [[2, 3]],
  2: [[2, 1], [2, 5]],
  3: [[2, 1], [2, 3], [2, 5]],
  4: [[1, 1], [3, 1], [1, 5], [3, 5]],
  5: [[1, 1], [3, 1], [2, 3], [1, 5], [3, 5]],
  6: [[1, 1], [3, 1], [1, 3], [3, 3], [1, 5], [3, 5]],
  7: [[1, 1], [3, 1], [2, 2], [1, 3], [3, 3], [1, 5], [3, 5]],
  8: [[1, 1], [3, 1], [2, 2], [1, 3], [3, 3], [2, 4], [1, 5], [3, 5]],
  9: [[1, 1], [3, 1], [1, 2], [3, 2], [2, 3], [1, 4], [3, 4], [1, 5], [3, 5]],
  10: [[1, 1], [3, 1], [2, 2], [1, 2], [3, 2], [1, 4], [3, 4], [2, 4], [1, 5], [3, 5]],
};

// Deterministic pseudo-random jitter from card ID so every player sees the same scatter.
function scatterForId(id) {
  const str = String(id || "c0");
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const u1 = ((h >>> 0) % 1000) / 1000;
  h = Math.imul(h ^ (h >>> 13), 1597334677);
  const u2 = ((h >>> 0) % 1000) / 1000;
  h = Math.imul(h ^ (h >>> 11), 2246822507);
  const u3 = ((h >>> 0) % 1000) / 1000;
  return {
    deg: (u1 * 60) - 30, // -30° to +30°
    dx: (u2 * 30) - 15,  // -15px to +15px
    dy: (u3 * 22) - 11,  // -11px to +11px
  };
}

function renderCard(card, opts = {}) {
  const btn = el(opts.clickable ? "button" : "div", "cb-card");
  if (opts.clickable) {
    btn.type = "button";
    btn.disabled = Boolean(opts.disabled);
    if (opts.onClick) btn.addEventListener("click", opts.onClick);
  }
  if (!card) {
    btn.classList.add("cb-card--back");
    btn.textContent = "?";
  } else {
    if (isRedCard(card)) btn.classList.add("cb-card--red");
    const faceSrc = FACE_ART[card.rank];
    if (faceSrc) {
      btn.classList.add("cb-card--face");
      const corner = el("span", "cb-card-corner", `${card.rank}${SUIT_SYMBOLS[card.suit] || ""}`);
      const img = document.createElement("img");
      img.className = "cb-card-art";
      img.src = faceSrc;
      img.alt = card.rank;
      img.draggable = false;
      const val = el("span", "cb-card-val cb-card-val--face", `${cardValue(card)}`);
      btn.append(corner, img, val);
    } else if (card.rank === "JK") {
      btn.append(el("span", "cb-card-main", "★"));
      btn.append(el("span", "cb-card-val", "Joker -1"));
    } else {
      const suitChar = SUIT_SYMBOLS[card.suit] || "";
      btn.classList.add("cb-card--pip");
      btn.append(el("span", "cb-card-corner", `${card.rank}`));
      const pips = el("div", `cb-pip-grid${card.rank === "A" ? " is-ace" : ""}`);
      const coords = PIP_LAYOUTS[card.rank] || [[2, 3]];
      for (const [col, row] of coords) {
        const pip = el("span", "cb-pip", suitChar);
        pip.style.gridColumn = String(col);
        pip.style.gridRow = String(row);
        if (row >= 4) pip.classList.add("is-flipped");
        pips.append(pip);
      }
      btn.append(pips);
    }
  }
  if (opts.selected) btn.classList.add("cb-card--selected");
  if (opts.peek) btn.classList.add("cb-card--peek");
  if (opts.animateSlide) btn.classList.add("cb-card--slide-in");
  return btn;
}

function createCambioUI() {
  let root = null;
  let api = null;
  let refs = {};
  let blindSwapMySlot = null;
  let stickMode = false;
  let lastActionSeq = 0;

  function skinForPlayer(playerId) {
    const list = api && typeof api.getPlayers === "function" ? api.getPlayers() : [];
    const found = list.find((p) => p.id === playerId);
    return found ? found.skin : null;
  }

  function render(view) {
    if (!root || !view) return;
    const youId = api.getYouId();
    const isHost = api.isOwner();
    const me = view.players.find((p) => p.id === youId);
    const seq = view.lastAction ? view.lastAction.seq : 0;
    const isNewAction = seq > lastActionSeq;
    lastActionSeq = seq;

    if (view.phase === "peek") {
      refs.turnPill.textContent = "Peek Phase";
    } else if (view.phase === "finished") {
      refs.turnPill.textContent = "Round Over";
    } else {
      refs.turnPill.textContent = view.isMyTurn ? "Your Turn" : `${view.turnPlayerName}'s Turn`;
    }

    refs.cambioPill.hidden = !view.cambioCallerId;
    if (view.cambioCallerId) {
      const caller = view.players.find((p) => p.id === view.cambioCallerId);
      refs.cambioPill.textContent = `CAMBIO: ${caller ? caller.nickname : "?"}`;
    }

    if (view.isMyTurn && view.turnStage === "act") {
      refs.status.textContent = view.drawnSource === "draw"
        ? "Play Card or swap for one of your cards."
        : "Swap for one of your cards.";
    } else {
      refs.status.textContent = (view.lastAction && view.lastAction.text) ? view.lastAction.text : "";
    }

    // Center table: Deck + Scattered Played Pile + Drawn Card preview
    refs.center.replaceChildren();
    if (view.phase === "finished") {
      const rankList = el("div", "cb-rank-list");
      const medals = { 1: "🥇", 2: "🥈", 3: "🥉" };
      for (const r of view.rankings || []) {
        const row = el("div", `cb-rank-row${r.rank === 1 ? " is-rank-1" : ""}`);
        row.append(el("span", "", medals[r.rank] || `#${r.rank}`));
        row.append(renderAvatarSvg(skinForPlayer(r.playerId), 30));
        row.append(el("span", "", `${r.nickname}${r.calledCambio ? " (Cambio)" : ""}`));
        const sc = el("strong", "", `${r.score} pts`);
        sc.style.marginLeft = "auto";
        row.append(sc);
        rankList.append(row);
      }
      refs.center.append(rankList);
    } else {
      const drawBox = el("div", "cb-pile-box");
      drawBox.append(el("span", "cb-pile-label", `Deck (${view.drawPileCount})`));
      drawBox.append(renderCard(null, {
        clickable: view.isMyTurn && view.turnStage === "draw",
        disabled: !(view.isMyTurn && view.turnStage === "draw"),
        onClick: () => {
          stickMode = false;
          api.sendEvent(CAMBIO_EVENTS.DRAW, { source: "draw" });
        },
      }));
      refs.center.append(drawBox);

      // Scattered played pile (no "Discard" label on top)
      const playedWrap = el("div", "cb-played-pile");
      const pile = Array.isArray(view.playedPile) && view.playedPile.length > 0
        ? view.playedPile
        : (view.topDiscard ? [view.topDiscard] : []);
      pile.forEach((card, idx) => {
        const isTop = idx === pile.length - 1;
        const { deg, dx, dy } = scatterForId(card.id);
        const node = renderCard(card, {
          clickable: isTop && view.isMyTurn && view.turnStage === "draw",
          disabled: !(isTop && view.isMyTurn && view.turnStage === "draw"),
          animateSlide: isTop && isNewAction,
          onClick: isTop
            ? () => {
              stickMode = false;
              api.sendEvent(CAMBIO_EVENTS.DRAW, { source: "discard" });
            }
            : null,
        });
        node.classList.add("cb-played-card");
        node.style.setProperty("--cb-deg", `${deg.toFixed(1)}deg`);
        node.style.setProperty("--cb-dx", `${dx.toFixed(1)}px`);
        node.style.setProperty("--cb-dy", `${dy.toFixed(1)}px`);
        node.style.zIndex = String(idx + 1);
        playedWrap.append(node);
      });
      refs.center.append(playedWrap);

      if (view.isMyTurn && view.drawnCard) {
        const drawnBox = el("div", "cb-pile-box");
        drawnBox.append(el("span", "cb-pile-label", "Drawn"));
        drawnBox.append(renderCard(view.drawnCard, { selected: true, animateSlide: isNewAction }));
        refs.center.append(drawnBox);
      }
    }

    // Action buttons
    refs.actions.replaceChildren();
    if (view.phase === "peek" && me && !me.peekReady) {
      const readyBtn = el("button", "cb-btn cb-btn--primary", "Ready (Memorized!)");
      readyBtn.type = "button";
      readyBtn.addEventListener("click", () => api.sendEvent(CAMBIO_EVENTS.READY_PEEK, {}));
      refs.actions.append(readyBtn);
    } else if (view.phase === "playing") {
      if (view.isMyTurn && view.turnStage === "draw" && !view.cambioCallerId) {
        const cambioBtn = el("button", "cb-btn cb-btn--danger", "Call CAMBIO!");
        cambioBtn.type = "button";
        cambioBtn.addEventListener("click", () => api.sendEvent(CAMBIO_EVENTS.CALL_CAMBIO, {}));
        refs.actions.append(cambioBtn);
      }
      if (view.isMyTurn && view.turnStage === "act" && view.drawnSource === "draw") {
        const playBtn = el("button", "cb-btn cb-btn--primary", "Play Card");
        playBtn.type = "button";
        playBtn.addEventListener("click", () => api.sendEvent(CAMBIO_EVENTS.DISCARD, {}));
        refs.actions.append(playBtn);
      }
      if (view.isMyTurn && view.turnStage === "power") {
        const labels = {
          peek_self: "Queen: Tap 1 of YOUR cards to look at it",
          peek_other: "10: Tap 1 OPPONENT card to look at it",
          discard_self: "King: Tap 1 of YOUR cards to play away",
          blind_swap: blindSwapMySlot === null
            ? "Jack: Tap 1 of YOUR cards to blindly swap"
            : "Jack: Now tap 1 OPPONENT card to swap",
        };
        refs.actions.append(el("span", "cb-pill", labels[view.pendingPower] || "Use power"));
        const skipBtn = el("button", "cb-btn cb-btn--ghost", "Skip Power");
        skipBtn.type = "button";
        skipBtn.addEventListener("click", () => {
          blindSwapMySlot = null;
          api.sendEvent(CAMBIO_EVENTS.POWER_SKIP, {});
        });
        refs.actions.append(skipBtn);
      }
      if (view.topDiscard && (!view.isMyTurn || view.turnStage === "draw")) {
        const stickBtn = el("button", `cb-btn ${stickMode ? "cb-btn--primary" : "cb-btn--ghost"}`, stickMode ? "Cancel Stick" : `Stick ${view.topDiscard.rank}`);
        stickBtn.type = "button";
        stickBtn.addEventListener("click", () => {
          stickMode = !stickMode;
          render(api.getView());
        });
        refs.actions.append(stickBtn);
      }
    } else if (view.phase === "finished") {
      const backBtn = el("button", "cb-btn cb-btn--ghost", "Back to lobby");
      backBtn.type = "button";
      backBtn.addEventListener("click", () => api.onBackToLobby && api.onBackToLobby());
      refs.actions.append(backBtn);
      if (isHost) {
        const againBtn = el("button", "cb-btn cb-btn--primary", "New round");
        againBtn.type = "button";
        againBtn.addEventListener("click", () => api.onStartNewRound && api.onStartNewRound());
        refs.actions.append(againBtn);
      }
    }

    // Round table seat placement: viewer sits at bottom (90°), others evenly around the circle
    refs.seats.replaceChildren();
    const activePlayers = view.players.filter((p) => !p.left);
    const myIdx = Math.max(0, activePlayers.findIndex((p) => p.id === youId));
    const ordered = [
      ...activePlayers.slice(myIdx),
      ...activePlayers.slice(0, myIdx),
    ];
    const total = ordered.length;
    ordered.forEach((p, idx) => {
      const isMe = p.id === youId;
      const isTurn = view.phase === "playing" && view.turnPlayerId === p.id;
      const seat = el("div", `cb-seat${isTurn ? " is-turn" : ""}${isMe ? " is-me" : ""}`);

      const angleDeg = 90 + (idx * 360) / Math.max(1, total);
      const rad = (angleDeg * Math.PI) / 180;
      const rx = 42;
      const ry = 35;
      seat.style.left = `${(50 + Math.cos(rad) * rx).toFixed(2)}%`;
      seat.style.top = `${(50 + Math.sin(rad) * ry).toFixed(2)}%`;

      const head = el("div", "cb-seat-head");
      head.append(renderAvatarSvg(skinForPlayer(p.id), 34));
      head.append(el("span", "", `${p.nickname}${isMe ? " (You)" : ""}`));
      if (view.phase === "finished" && Number.isFinite(p.score)) {
        head.append(el("span", "cb-pill", `${p.score} pts`));
      } else if (view.phase === "peek" && p.peekReady) {
        head.append(el("span", "cb-pill", "Ready"));
      }
      seat.append(head);

      const grid = el("div", "cb-hand-grid");
      p.cards.forEach((card, slotIdx) => {
        const isActivePeek = Boolean(
          view.activePeek && view.activePeek.targetPlayerId === p.id && view.activePeek.slotIndex === slotIdx,
        );
        const canSwapSelf = isMe && view.isMyTurn && view.turnStage === "act";
        const canStickSelf = isMe && stickMode && view.phase === "playing";
        const canPeekSelf = isMe && view.isMyTurn && view.turnStage === "power" && view.pendingPower === "peek_self";
        const canDiscardSelf = isMe && view.isMyTurn && view.turnStage === "power" && view.pendingPower === "discard_self";
        const canBlindSwapSelf = isMe && view.isMyTurn && view.turnStage === "power" && view.pendingPower === "blind_swap";
        const canPeekOther = !isMe && view.isMyTurn && view.turnStage === "power" && view.pendingPower === "peek_other";
        const canBlindSwapOther = !isMe && view.isMyTurn && view.turnStage === "power"
          && view.pendingPower === "blind_swap" && blindSwapMySlot !== null;

        const clickable = canSwapSelf || canStickSelf || canPeekSelf || canDiscardSelf || canBlindSwapSelf || canPeekOther || canBlindSwapOther;
        grid.append(renderCard(card, {
          clickable,
          peek: isActivePeek,
          selected: canBlindSwapSelf && blindSwapMySlot === slotIdx,
          onClick: () => {
            if (canStickSelf) {
              stickMode = false;
              api.sendEvent(CAMBIO_EVENTS.STICK, { slotIndex: slotIdx });
            } else if (canSwapSelf) {
              api.sendEvent(CAMBIO_EVENTS.SWAP, { slotIndex: slotIdx });
            } else if (canPeekSelf) {
              api.sendEvent(CAMBIO_EVENTS.POWER_PEEK_SELF, { slotIndex: slotIdx });
            } else if (canDiscardSelf) {
              api.sendEvent(CAMBIO_EVENTS.POWER_DISCARD_SELF, { slotIndex: slotIdx });
            } else if (canBlindSwapSelf) {
              blindSwapMySlot = slotIdx;
              render(api.getView());
            } else if (canPeekOther) {
              api.sendEvent(CAMBIO_EVENTS.POWER_PEEK_OTHER, { targetPlayerId: p.id, slotIndex: slotIdx });
            } else if (canBlindSwapOther) {
              const mySlot = blindSwapMySlot;
              blindSwapMySlot = null;
              api.sendEvent(CAMBIO_EVENTS.POWER_BLIND_SWAP, {
                mySlotIndex: mySlot,
                targetPlayerId: p.id,
                targetSlotIndex: slotIdx,
              });
            }
          },
        }));
      });
      seat.append(grid);
      refs.seats.append(seat);
    });
  }

  return {
    mount(container, hostApi) {
      api = hostApi;
      blindSwapMySlot = null;
      stickMode = false;
      lastActionSeq = 0;

      root = el("div", "cb-root");
      const header = el("div", "cb-header");
      refs.turnPill = el("span", "cb-pill", "Cambio");
      refs.cambioPill = el("span", "cb-pill cb-pill--cambio", "CAMBIO!");
      refs.cambioPill.hidden = true;
      header.append(refs.turnPill, refs.cambioPill);

      refs.status = el("div", "cb-status", "");
      refs.actions = el("div", "cb-actions");

      const tableWrap = el("div", "cb-table-wrap");
      const table = el("div", "cb-table");
      refs.center = el("div", "cb-center");
      refs.seats = el("div", "cb-seats");
      table.append(refs.center, refs.seats);
      tableWrap.append(table);

      const legend = el(
        "div",
        "cb-rules-chip",
        "Goal: LOWEST score • Joker -1 • Red K 0 • A 1 • J/Q 10 • Black K 13 • Play Powers: 10 Look Other · J Blind Swap · Q Look Self · K Remove Own Card",
      );

      root.append(header, refs.status, refs.actions, tableWrap, legend);
      container.replaceChildren(root);
      render(api.getView());
    },
    update(view) {
      render(view);
    },
    unmount() {
      if (root && root.parentNode) root.parentNode.removeChild(root);
      root = null;
      api = null;
      refs = {};
    },
  };
}

export const cambioUI = createCambioUI();
