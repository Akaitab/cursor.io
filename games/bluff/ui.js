import { renderAvatarSvg } from "../../client/avatar.js";
// Browser-only UI for Bluff.
// Uses DOM APIs and textContent only (never innerHTML). All images are local offline assets.

import {
  RANKS,
  RANK_PLURALS,
  SUIT_SYMBOLS,
  BLUFF_CONFIG,
  BLUFF_EVENTS,
} from "./rules.js";
import { bluffSound } from "./sound.js";

const COURT_IMAGES = Object.freeze({
  10: "./games/bluff/assets/card-jack.jpg",
  11: "./games/bluff/assets/card-queen.jpg",
  12: "./games/bluff/assets/card-king.jpg",
});

function hashSeed(index) {
  let x = (index + 1) * 2654435761;
  x ^= x >>> 13;
  x *= 1274126177;
  x ^= x >>> 16;
  return ((x >>> 0) % 10000) / 10000; // 0..1
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function isRedSuit(suit) {
  return suit === "H" || suit === "D";
}

function rankLabel(rankIndex, count) {
  if (count === 1) {
    const map = ["Ace", "2", "3", "4", "5", "6", "7", "8", "9", "10", "Jack", "Queen", "King"];
    return map[rankIndex] || RANKS[rankIndex] || "?";
  }
  return RANK_PLURALS[rankIndex] || RANKS[rankIndex] || "?";
}

// Classic playing-card pip positions as [leftPct, topPct, flipped?] inside .bluff-pips.
const PIP_LAYOUTS = Object.freeze({
  1: [[50, 14, false], [50, 86, true]],
  2: [[50, 14, false], [50, 50, false], [50, 86, true]],
  3: [[24, 14, false], [76, 14, false], [24, 86, true], [76, 86, true]],
  4: [[24, 14, false], [76, 14, false], [50, 50, false], [24, 86, true], [76, 86, true]],
  5: [
    [24, 14, false], [76, 14, false],
    [24, 50, false], [76, 50, false],
    [24, 86, true], [76, 86, true],
  ],
  6: [
    [24, 14, false], [76, 14, false],
    [50, 32, false],
    [24, 50, false], [76, 50, false],
    [24, 86, true], [76, 86, true],
  ],
  7: [
    [24, 14, false], [76, 14, false],
    [50, 31, false],
    [24, 50, false], [76, 50, false],
    [50, 69, true],
    [24, 86, true], [76, 86, true],
  ],
  8: [
    [24, 12, false], [76, 12, false],
    [24, 37, false], [76, 37, false],
    [50, 50, false],
    [24, 63, true], [76, 63, true],
    [24, 88, true], [76, 88, true],
  ],
  9: [
    [24, 12, false], [76, 12, false],
    [50, 26, false],
    [24, 37, false], [76, 37, false],
    [24, 63, true], [76, 63, true],
    [50, 74, true],
    [24, 88, true], [76, 88, true],
  ],
});

function buildCardFace(card, extraClass = "") {
  const suitChar = SUIT_SYMBOLS[card.suit] || "";
  const rankText = RANKS[card.rankIndex] || "?";
  const node = el("div", `bluff-card${isRedSuit(card.suit) ? " bluff-card--red" : ""}${extraClass ? ` ${extraClass}` : ""}`);
  node.dataset.cardId = card.id;

  const tl = el("div", "bluff-card-corner bluff-card-corner--tl");
  tl.append(el("span", "bluff-card-rank", rankText), el("span", "bluff-card-suit-sm", suitChar));

  const br = el("div", "bluff-card-corner bluff-card-corner--br");
  br.append(el("span", "bluff-card-rank", rankText), el("span", "bluff-card-suit-sm", suitChar));

  node.append(tl, br);

  if (card.rankIndex === 0) {
    const pips = el("div", "bluff-pips");
    pips.append(el("span", "bluff-pip bluff-pip--ace", suitChar));
    node.append(pips);
  } else if (card.rankIndex >= 1 && card.rankIndex <= 9) {
    const pips = el("div", "bluff-pips");
    const coords = PIP_LAYOUTS[card.rankIndex] || [];
    for (const [x, y, flip] of coords) {
      const pip = el("span", `bluff-pip${flip ? " bluff-pip--flip" : ""}`, suitChar);
      pip.style.left = `${x}%`;
      pip.style.top = `${y}%`;
      pips.append(pip);
    }
    node.append(pips);
  } else {
    // Full-card-face J, Q, K custom portrait images with crisp corner badges on top
    node.classList.add("bluff-card--court");
    const img = document.createElement("img");
    img.src = COURT_IMAGES[card.rankIndex];
    img.alt = `${rankText}`;
    img.draggable = false;
    img.className = "bluff-court-art-full";
    node.prepend(img);
  }

  return node;
}

function buildOpponentFan(cardCount, centerAngleDeg, totalPlayers) {
  const fan = el("div", "bluff-opp-fan");
  if (cardCount <= 0) return fan;

  const crowded = totalPlayers >= 11 || cardCount > 16;
  const cardW = crowded ? 14 : (cardCount > 12 ? 18 : 22);
  const cardH = crowded ? 22 : (cardCount > 12 ? 27 : 33);

  const fanWidth = Math.min(crowded ? 110 : 185, Math.max(cardW, cardCount * (crowded ? 7 : 13)));
  const maxSpreadDeg = Math.min(62, Math.max(12, cardCount * (crowded ? 3 : 4.5)));
  const startDeg = -maxSpreadDeg / 2;
  const stepDeg = cardCount > 1 ? maxSpreadDeg / (cardCount - 1) : 0;

  fan.style.width = `${fanWidth}px`;
  fan.style.height = `${cardH + 10}px`;
  fan.style.transform = `rotate(${Math.round(centerAngleDeg)}deg)`;

  for (let i = 0; i < cardCount; i += 1) {
    const back = el("span", "bluff-opp-back");
    back.style.width = `${cardW}px`;
    back.style.height = `${cardH}px`;
    const xOffset = cardCount > 1 ? ((i / (cardCount - 1)) - 0.5) * (fanWidth - cardW) : 0;
    const angle = startDeg + stepDeg * i;
    back.style.transform = `translateX(${xOffset.toFixed(1)}px) rotate(${angle.toFixed(1)}deg)`;
    back.style.zIndex = String(i + 1);
    fan.append(back);
  }

  return fan;
}

function buildSpectatorFaceFan(hand) {
  const wrap = el("div", "bluff-spectator-fan");
  for (let i = 0; i < hand.length; i += 1) {
    const card = buildCardFace(hand[i], "bluff-card--mini");
    card.style.marginLeft = i === 0 ? "0" : "-18px";
    wrap.append(card);
  }
  return wrap;
}

function computeSeatPosition(opponentIndex, opponentCount) {
  if (opponentCount === 1) {
    return { xPct: 50, yPct: 14, angleToCenterDeg: 180 };
  }
  const startDeg = 148;
  const endDeg = 392;
  const step = (endDeg - startDeg) / (opponentCount - 1);
  const deg = startDeg + step * opponentIndex;
  const rad = (deg * Math.PI) / 180;

  const rx = opponentCount >= 10 ? 45 : 42;
  const ry = opponentCount >= 10 ? 39 : 37;
  const xPct = 50 + Math.cos(rad) * rx;
  const yPct = 52 + Math.sin(rad) * ry;

  const dx = 50 - xPct;
  const dy = 52 - yPct;
  const angleToCenterDeg = (Math.atan2(dy, dx) * 180) / Math.PI - 90;

  return { xPct, yPct, angleToCenterDeg };
}

function createBluffUI() {
  let root = null;
  let api = null;
  let currentView = null;
  let selectedIds = [];
  let selectionNotice = "";
  let lastPointerType = "mouse";
  let lastAnimatedSeq = 0;
  let timerInterval = null;
  let fxLayer = null;
  let rankModalOverlay = null;
  let chosenClaimRank = 0;
  let popupTimer = null;
  let refs = {};

  function getSeatElement(playerId) {
    if (!root) return null;
    if (playerId === api.getYouId()) return refs.handArea;
    return refs.seatsLayer.querySelector(`[data-player-id="${CSS.escape(playerId)}"]`);
  }

  function showActionPopup(text, tone = "play") {
    if (!refs.actionPopup || !text) return;
    if (popupTimer !== null) {
      clearTimeout(popupTimer);
      popupTimer = null;
    }
    refs.actionPopup.textContent = text;
    refs.actionPopup.className = `bluff-action-popup bluff-action-popup--${tone}`;
    refs.actionPopup.hidden = false;
    // Restart animation cleanly
    void refs.actionPopup.offsetWidth;
    refs.actionPopup.classList.add("is-visible");
    popupTimer = setTimeout(() => {
      if (refs.actionPopup) {
        refs.actionPopup.classList.remove("is-visible");
        refs.actionPopup.classList.add("is-hiding");
      }
      popupTimer = setTimeout(() => {
        if (refs.actionPopup) refs.actionPopup.hidden = true;
        popupTimer = null;
      }, 280);
    }, 2400);
  }

  function animateCards(fromEl, toEl, count) {
    if (!fxLayer || !fromEl || !toEl) return;
    const fromRect = fromEl.getBoundingClientRect();
    const toRect = toEl.getBoundingClientRect();
    const fromX = fromRect.left + fromRect.width / 2;
    const fromY = fromRect.top + fromRect.height / 2;
    const toX = toRect.left + toRect.width / 2;
    const toY = toRect.top + toRect.height / 2;

    const animCount = Math.min(Math.max(count, 1), 12);
    for (let i = 0; i < animCount; i += 1) {
      const card = el("div", "bluff-flying-card");
      const jitterX = (i - (animCount - 1) / 2) * 5;
      const jitterY = ((i % 3) - 1) * 4;
      card.style.left = `${fromX + jitterX}px`;
      card.style.top = `${fromY + jitterY}px`;
      card.style.transitionDelay = `${i * 38}ms`;
      card.style.transform = `translate(-50%, -50%) rotate(${(i - 2) * 5}deg)`;
      fxLayer.append(card);

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          card.style.left = `${toX + jitterX * 0.4}px`;
          card.style.top = `${toY + jitterY * 0.4}px`;
          card.style.transform = `translate(-50%, -50%) rotate(${(i % 2 === 0 ? 1 : -1) * 8}deg) scale(0.92)`;
          card.style.opacity = "0.95";
        });
      });

      setTimeout(() => {
        card.remove();
      }, 650 + i * 40);
    }
  }

  function closeRankModal() {
    if (rankModalOverlay) {
      rankModalOverlay.remove();
      rankModalOverlay = null;
    }
  }

  function openRankModal() {
    if (!currentView || selectedIds.length === 0) return;
    closeRankModal();

    chosenClaimRank = currentView.currentRankIndex;
    const count = selectedIds.length;

    const overlay = el("div", "bluff-modal-overlay");
    const modal = el("div", "bluff-modal bluff-modal--cards");
    modal.append(el("h3", "", `Claim ${count} card${count === 1 ? "" : "s"} as...`));
    modal.append(el("p", "bluff-modal-sub", "Pick the card rank you want to claim:"));

    const grid = el("div", "bluff-rank-card-grid");
    const buttons = [];

    for (let r = 0; r < RANKS.length; r += 1) {
      const btn = el("button", `bluff-rank-card-btn${r === chosenClaimRank ? " is-selected" : ""}`);
      btn.type = "button";
      btn.setAttribute("aria-label", RANK_PLURALS[r]);
      // Use actual playing-card visuals (spade pips for A-10, royal portrait images for J/Q/K)
      const suitForPreview = r % 2 === 0 ? "S" : "H";
      const miniCard = buildCardFace({ id: `pick-${r}`, rankIndex: r, suit: suitForPreview }, "bluff-card--picker");
      btn.append(miniCard);
      btn.addEventListener("click", () => {
        chosenClaimRank = r;
        for (let i = 0; i < buttons.length; i += 1) {
          buttons[i].classList.toggle("is-selected", i === r);
        }
        confirmBtn.textContent = `Play as ${RANK_PLURALS[chosenClaimRank].toUpperCase()}`;
      });
      buttons.push(btn);
      grid.append(btn);
    }

    const actions = el("div", "bluff-modal-actions");
    const cancelBtn = el("button", "bluff-btn bluff-btn--cancel", "Cancel");
    cancelBtn.type = "button";
    cancelBtn.addEventListener("click", closeRankModal);

    const confirmBtn = el("button", "bluff-btn bluff-btn--play", `Play as ${RANK_PLURALS[chosenClaimRank].toUpperCase()}`);
    confirmBtn.type = "button";
    confirmBtn.addEventListener("click", () => {
      const toPlay = selectedIds.slice();
      const claim = chosenClaimRank;
      selectedIds = [];
      selectionNotice = "";
      closeRankModal();
      api.sendEvent(BLUFF_EVENTS.PLAY, { cardIds: toPlay, claimedRankIndex: claim });
    });

    actions.append(cancelBtn, confirmBtn);
    modal.append(grid, actions);
    overlay.append(modal);

    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) closeRankModal();
    });

    rankModalOverlay = overlay;
    document.body.append(overlay);
  }

  function updateTimerText() {
    if (!refs.timerChip || !currentView) return;
    if (currentView.phase === "bluff_window" && currentView.bluffWindowEndsAt) {
      const sec = Math.max(0, Math.ceil((currentView.bluffWindowEndsAt - Date.now()) / 1000));
      refs.timerChip.textContent = `${sec}s`;
      refs.timerChip.classList.toggle("is-urgent", sec <= 5);
      return;
    }
    if (currentView.phase !== "playing" || !currentView.turnDeadlineAt) {
      refs.timerChip.textContent = currentView.phase === "reveal" ? "Reveal" : "--";
      refs.timerChip.classList.remove("is-urgent");
      return;
    }
    const remainingSec = Math.max(0, Math.ceil((currentView.turnDeadlineAt - Date.now()) / 1000));
    refs.timerChip.textContent = `${remainingSec}s`;
    refs.timerChip.classList.toggle("is-urgent", remainingSec <= 7);
  }

  function clearSelection() {
    closeRankModal();
    selectedIds = [];
    selectionNotice = "";
    if (currentView) {
      renderHand();
      renderActions();
    }
  }

  function selectCard(cardId) {
    if (selectedIds.includes(cardId)) return;
    if (selectedIds.length >= BLUFF_CONFIG.MAX_PLAY_CARDS) {
      selectionNotice = "You can select at most 4 cards.";
      renderActions();
      return;
    }
    selectionNotice = "";
    selectedIds.push(cardId);
    renderHand();
    renderActions();
  }

  function deselectCard(cardId) {
    const idx = selectedIds.indexOf(cardId);
    if (idx === -1) return;
    selectedIds.splice(idx, 1);
    selectionNotice = "";
    renderHand();
    renderActions();
  }

  function toggleCard(cardId) {
    if (selectedIds.includes(cardId)) deselectCard(cardId);
    else selectCard(cardId);
  }

  function renderInfoBar() {
    const view = currentView;
    const youId = api.getYouId();
    const isMyTurn = view.phase === "playing" && view.currentTurnPlayerId === youId;
    const turnPlayer = view.players.find((p) => p.id === view.currentTurnPlayerId);

    refs.rankChip.textContent = view.spectatorMode
      ? "Spectator Mode"
      : `Suggested: ${RANK_PLURALS[view.currentRankIndex] || "Aces"}`;
    refs.pileChip.textContent = view.discardCount > 0
      ? `Pile: ${view.pileCount} • Aside: ${view.discardCount}`
      : `Pile: ${view.pileCount}`;

    if (view.phase === "finished") {
      refs.turnChip.textContent = "Game over";
      refs.turnChip.classList.remove("bluff-chip--you");
    } else if (view.phase === "bluff_window") {
      refs.turnChip.textContent = "Call Bluff now!";
      refs.turnChip.classList.remove("bluff-chip--you");
    } else if (view.phase === "reveal") {
      refs.turnChip.textContent = "Checking bluff...";
      refs.turnChip.classList.remove("bluff-chip--you");
    } else if (isMyTurn) {
      const returnedToMe = view.lastPlay && view.lastPlay.playerId === youId;
      refs.turnChip.textContent = returnedToMe ? "Back to you! Play or skip" : "Your turn!";
      refs.turnChip.classList.add("bluff-chip--you");
    } else {
      refs.turnChip.textContent = turnPlayer ? `${turnPlayer.nickname}'s turn` : "Waiting...";
      refs.turnChip.classList.remove("bluff-chip--you");
    }

    updateTimerText();

    if (view.lastAction && view.lastAction.type === "set_aside") {
      refs.lastClaim.textContent = `${view.lastAction.count || 0} card${view.lastAction.count === 1 ? "" : "s"} set aside face down. Fresh turn for ${view.lastAction.nickname || "leader"}.`;
    } else if (view.lastAction && view.lastAction.type === "pass") {
      refs.lastClaim.textContent = `${view.lastAction.nickname || "A player"} skipped their turn.`;
    } else if (view.lastPlay) {
      const lp = view.lastPlay;
      const autoTag = lp.autoPlayed ? " (auto)" : "";
      refs.lastClaim.textContent = `${lp.nickname} played ${lp.count} card${lp.count === 1 ? "" : "s"} as ${rankLabel(lp.rankIndex, lp.count)}${autoTag}`;
    } else {
      refs.lastClaim.textContent = `${view.deckCount} deck${view.deckCount === 1 ? "" : "s"} • 10 cards each`;
    }
  }

  function renderPileAndReveal() {
    const view = currentView;
    const stack = refs.pileStack;
    stack.replaceChildren();

    if (view.pileCount === 0) {
      stack.append(el("div", "bluff-pile-empty", "Empty"));
    } else {
      const layers = Math.min(view.pileCount, 12);
      for (let i = 0; i < layers; i += 1) {
        const card = el("div", "bluff-pile-card");
        // Imperfect randomized throw: ±30 deg rotation & slight X/Y scatter
        const rx = (hashSeed(i * 3 + 1) * 2 - 1) * 12;
        const ry = (hashSeed(i * 3 + 2) * 2 - 1) * 8 - i * 0.8;
        const rot = (hashSeed(i * 3 + 3) * 2 - 1) * 30;
        card.style.transform = `translate(${rx.toFixed(1)}px, ${ry.toFixed(1)}px) rotate(${rot.toFixed(1)}deg)`;
        card.style.zIndex = String(i + 1);
        stack.append(card);
      }
    }
    refs.pileBadge.textContent = `${view.pileCount} card${view.pileCount === 1 ? "" : "s"}`;

    // 3D stacked set-aside deck (NO text label)
    if (view.discardCount > 0) {
      refs.discardZone.hidden = false;
      const thickness = Math.min(22, Math.max(4, Math.round(view.discardCount * 0.9)));
      refs.discardDeck.style.setProperty("--deck-depth", `${thickness}px`);
    } else {
      refs.discardZone.hidden = true;
    }

    if (view.phase === "reveal" && view.reveal) {
      const rv = view.reveal;
      refs.revealOverlay.hidden = false;
      refs.revealCards.replaceChildren();
      for (let i = 0; i < rv.cards.length; i += 1) {
        const wrap = el("div", "bluff-reveal-card-wrap");
        wrap.style.animationDelay = `${i * 90}ms`;
        wrap.append(buildCardFace(rv.cards[i], "bluff-card--reveal"));
        refs.revealCards.append(wrap);
      }
      refs.revealBanner.textContent = rv.wasBluff ? "Bluff!" : "Truth!";
      refs.revealBanner.className = `bluff-reveal-banner bluff-bounce-settle ${rv.wasBluff ? "bluff-reveal-banner--bluff" : "bluff-reveal-banner--truth"}`;
      refs.revealDetail.textContent = `${rv.callerNickname} called ${rv.playedByNickname}'s ${rankLabel(rv.claimedRankIndex, rv.cards.length)} — ${rv.loserNickname} takes ${rv.pileCount} card${rv.pileCount === 1 ? "" : "s"}.`;
    } else {
      refs.revealOverlay.hidden = true;
    }
  }

  function renderSeats() {
    const view = currentView;
    const youId = api.getYouId();
    const myIdx = view.players.findIndex((p) => p.id === youId);

    const opponents = [];
    if (myIdx >= 0) {
      for (let step = 1; step < view.players.length; step += 1) {
        opponents.push(view.players[(myIdx + step) % view.players.length]);
      }
    } else {
      for (const p of view.players) opponents.push(p);
    }

    const fragment = document.createDocumentFragment();
    for (let i = 0; i < opponents.length; i += 1) {
      const opp = opponents[i];
      const pos = computeSeatPosition(i, opponents.length);
      const seat = el("div", "bluff-seat");
      seat.dataset.playerId = opp.id;
      seat.style.left = `${pos.xPct.toFixed(2)}%`;
      seat.style.top = `${pos.yPct.toFixed(2)}%`;

      if (!opp.connected) seat.classList.add("bluff-seat--offline");
      if (opp.status === "won") seat.classList.add("bluff-seat--won");
      if (view.phase === "playing" && view.currentTurnPlayerId === opp.id) {
        seat.classList.add("bluff-seat--turn");
      }

      const roomPlayers = api && typeof api.getPlayers === "function" ? api.getPlayers() : [];
      const rp = roomPlayers.find((r) => r.id === opp.id);
      const seatAvatar = el("div", "bluff-seat-avatar");
      seatAvatar.append(renderAvatarSvg(rp ? rp.skin : null, 58));
      seat.append(seatAvatar);

      const pill = el("div", "bluff-seat-pill");
      pill.append(el("span", "bluff-seat-name", opp.nickname));
      pill.append(el("span", "bluff-seat-count", `${opp.cardCount} cards`));
      seat.append(pill);

      if (opp.status === "won" && opp.finishRank) {
        seat.append(el("span", "bluff-seat-tag", `#${opp.finishRank} Out (Spectating)`));
      } else if (opp.status === "pending_win") {
        seat.append(el("span", "bluff-seat-tag", "0 cards!"));
      } else if (!opp.connected) {
        seat.append(el("span", "bluff-seat-tag", "Offline"));
      }

      if (opp.cardCount > 0) {
        if (view.spectatorMode && Array.isArray(opp.hand)) {
          seat.append(buildSpectatorFaceFan(opp.hand));
        } else {
          seat.append(buildOpponentFan(opp.cardCount, pos.angleToCenterDeg, view.players.length));
        }
      }

      fragment.append(seat);
    }

    refs.seatsLayer.replaceChildren(fragment);
  }

  function renderActions() {
    const view = currentView;
    const youId = api.getYouId();
    const isMyTurn = view.phase === "playing" && view.currentTurnPlayerId === youId;
    const me = view.players.find((p) => p.id === youId);
    const isSpectator = Boolean(view.spectatorMode || (me && me.status === "won"));
    const iAmLeft = me && me.status === "left";
    const canCallBluff = Boolean(
      (view.phase === "playing" || view.phase === "bluff_window")
      && view.lastPlay
      && view.lastPlay.canCallBluff
      && view.lastPlay.playerId !== youId
      && !isSpectator
      && !iAmLeft,
    );

    const bar = refs.actionsBar;
    bar.replaceChildren();

    if (canCallBluff) {
      const bluffBtn = el("button", "bluff-bluff-btn", "BLUFF!");
      bluffBtn.type = "button";
      bluffBtn.addEventListener("click", () => {
        api.sendEvent(BLUFF_EVENTS.CALL_BLUFF, {});
      });
      bar.append(bluffBtn);
    }

    if (isMyTurn && !isSpectator) {
      if (selectedIds.length > 0) {
        const playBtn = el(
          "button",
          "bluff-btn bluff-btn--play",
          `Play ${selectedIds.length} card${selectedIds.length === 1 ? "" : "s"}...`,
        );
        playBtn.type = "button";
        playBtn.addEventListener("click", openRankModal);
        bar.append(playBtn);

        const clearBtn = el("button", "bluff-btn bluff-btn--clear", "Clear");
        clearBtn.type = "button";
        clearBtn.addEventListener("click", clearSelection);
        bar.append(clearBtn);
      }

      const returnedToMe = view.lastPlay && view.lastPlay.playerId === youId;
      const skipBtn = el(
        "button",
        "bluff-btn bluff-btn--skip",
        returnedToMe ? "Skip & set pile aside" : "Skip turn",
      );
      skipBtn.type = "button";
      skipBtn.addEventListener("click", () => {
        clearSelection();
        api.sendEvent(BLUFF_EVENTS.PASS, {});
      });
      bar.append(skipBtn);
    } else if (selectedIds.length > 0 && !isSpectator) {
      const clearBtn = el("button", "bluff-btn bluff-btn--clear", `Clear selection (${selectedIds.length})`);
      clearBtn.type = "button";
      clearBtn.addEventListener("click", clearSelection);
      bar.append(clearBtn);
    }

    if (selectionNotice) {
      bar.append(el("span", "bluff-select-msg", selectionNotice));
    }
  }

  function renderHand() {
    const view = currentView;
    const youId = api.getYouId();
    const me = view.players.find((p) => p.id === youId);
    const hand = Array.isArray(view.myHand) ? view.myHand : [];

    const validIds = new Set(hand.map((c) => c.id));
    selectedIds = selectedIds.filter((id) => validIds.has(id));

    if (me && me.status === "won") {
      refs.handCountText.textContent = `You finished #${me.finishRank}! Spectator Mode — you can see everyone's cards.`;
    } else {
      refs.handCountText.textContent = `Your hand (${hand.length} card${hand.length === 1 ? "" : "s"}) — Left-click select • Right-click deselect • Tap to toggle`;
    }

    if (hand.length === 0) {
      refs.handFan.replaceChildren(
        el("div", "bluff-hand-empty", me && me.status === "pending_win"
          ? "No cards left! Waiting to see if anyone calls Bluff..."
          : "Spectating the rest of the match!"),
      );
      return;
    }

    const total = hand.length;
    const maxFanDeg = Math.min(26, Math.max(6, total * 1.6));
    const startDeg = -maxFanDeg / 2;
    const stepDeg = total > 1 ? maxFanDeg / (total - 1) : 0;

    const overlapPx = total > 20 ? -36 : (total > 14 ? -28 : (total > 10 ? -20 : -8));
    const groupGapPx = overlapPx + 14;

    const fragment = document.createDocumentFragment();
    let prevRank = null;

    for (let i = 0; i < total; i += 1) {
      const card = hand[i];
      const isSelected = selectedIds.includes(card.id);
      const isGroupStart = prevRank !== null && card.rankIndex !== prevRank;
      prevRank = card.rankIndex;

      const angle = startDeg + stepDeg * i;
      const norm = total > 1 ? (i / (total - 1)) * 2 - 1 : 0;
      const drop = (norm * norm) * Math.min(14, total * 0.8);

      const cardEl = buildCardFace(
        card,
        `bluff-card--in-hand${isGroupStart ? " bluff-card--group-start" : ""}${isSelected ? " bluff-card--selected" : ""}`,
      );
      cardEl.style.setProperty("--fan-angle", `${angle.toFixed(1)}deg`);
      cardEl.style.setProperty("--fan-drop", `${drop.toFixed(1)}px`);
      cardEl.style.setProperty("--card-overlap", `${overlapPx}px`);
      cardEl.style.setProperty("--group-gap", `${groupGapPx}px`);
      cardEl.setAttribute("role", "button");
      cardEl.setAttribute("tabindex", "0");
      cardEl.setAttribute("aria-pressed", String(isSelected));
      cardEl.setAttribute("aria-label", `${RANKS[card.rankIndex]} of ${card.suit}`);

      cardEl.addEventListener("pointerdown", (e) => {
        lastPointerType = e.pointerType || "mouse";
      });

      cardEl.addEventListener("click", (e) => {
        e.preventDefault();
        if (lastPointerType === "touch" || lastPointerType === "pen") {
          toggleCard(card.id);
        } else {
          selectCard(card.id);
        }
      });

      cardEl.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        deselectCard(card.id);
      });

      cardEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggleCard(card.id);
        }
      });

      fragment.append(cardEl);
    }

    refs.handFan.replaceChildren(fragment);
  }

  function renderFinishOverlay() {
    const view = currentView;
    if (view.phase !== "finished") {
      refs.finishOverlay.hidden = true;
      return;
    }

    refs.finishOverlay.hidden = false;
    const list = refs.rankingsList;
    list.replaceChildren();

    const sorted = view.rankings.slice().sort((a, b) => a.rank - b.rank);
    const total = sorted.length;
    for (let i = 0; i < sorted.length; i += 1) {
      const r = sorted[i];
      const row = el("li", "bluff-ranking-row");
      if (r.rank === 1) row.classList.add("bluff-ranking-row--first");
      if (r.reason === "lost") row.classList.add("bluff-ranking-row--loser");

      const left = el("span", "", `${r.rank}. ${r.nickname}`);
      const badgeText = r.reason === "lost"
        ? "Loser"
        : (r.reason === "left" ? "Left" : (r.rank === 1 ? "Winner!" : `Safe (${r.rank}/${total})`));
      row.append(left, el("span", "", badgeText));
      list.append(row);
    }

    refs.newRoundBtn.hidden = !api.isOwner();
  }

  function triggerAnimations(view) {
    const action = view.lastAction;
    if (!action || typeof action.seq !== "number") return;
    if (action.seq <= lastAnimatedSeq) return;
    lastAnimatedSeq = action.seq;

    const youId = api.getYouId();
    const actor = view.players.find((p) => p.id === action.playerId);
    const actorName = actor ? actor.nickname : (action.nickname || "Player");

    if (action.type === "play" || action.type === "auto_play") {
      const fromEl = getSeatElement(action.playerId);
      animateCards(fromEl, refs.pileStack, action.count || 1);
      bluffSound.playCard();
      const count = action.count || 1;
      const autoTag = action.type === "auto_play" ? " (auto)" : "";
      showActionPopup(
        `${actorName} played ${count} card${count === 1 ? "" : "s"} as ${rankLabel(action.rankIndex, count)}${autoTag}`,
        "play",
      );
    } else if (action.type === "pass") {
      showActionPopup(`${actorName} skipped`, "skip");
    } else if (action.type === "set_aside") {
      bluffSound.playSetAside();
      animateCards(refs.pileStack, refs.discardZone, Math.min(action.count || 1, 6));
      showActionPopup(`Set aside • Fresh turn for ${actorName}`, "aside");
    } else if (action.type === "bluff_called") {
      const rv = view.reveal;
      if (rv) {
        const iLost = youId === rv.loserId;
        const iWonCall = (youId === rv.callerId && rv.wasBluff) || (youId === rv.playedById && !rv.wasBluff);
        if (iLost) bluffSound.playSad();
        else if (iWonCall) bluffSound.playHappy();
        else bluffSound.playRevealNeutral();
      } else {
        bluffSound.playRevealNeutral();
      }
    } else if (action.type === "pickup") {
      const toEl = getSeatElement(action.playerId);
      animateCards(refs.pileStack, toEl, action.count || 1);
      bluffSound.playSetAside();
    }
  }

  function render(view) {
    currentView = view;
    if (!root || !view) return;
    renderInfoBar();
    renderPileAndReveal();
    renderSeats();
    renderActions();
    renderHand();
    renderFinishOverlay();
    triggerAnimations(view);
  }

  return {
    mount(container, gameApi) {
      api = gameApi;
      selectedIds = [];
      selectionNotice = "";
      lastAnimatedSeq = 0;

      root = el("div", "bluff-root");

      const infoBar = el("div", "bluff-info-bar");
      const chips = el("div", "bluff-info-chips");
      refs.rankChip = el("span", "bluff-chip bluff-chip--rank", "Suggested: Aces");
      refs.turnChip = el("span", "bluff-chip bluff-chip--turn", "Waiting...");
      refs.timerChip = el("span", "bluff-chip bluff-chip--timer", "30s");
      refs.pileChip = el("span", "bluff-chip", "Pile: 0");
      chips.append(refs.rankChip, refs.turnChip, refs.timerChip, refs.pileChip);
      refs.lastClaim = el("span", "bluff-last-claim", "");
      const deckInfoBtn = el("button", "bluff-mute-btn bluff-info-btn", "ℹ Cards");
      deckInfoBtn.type = "button";
      deckInfoBtn.setAttribute("aria-label", "Show total card counts");

      const deckInfoModal = el("div", "bluff-deck-modal");
      deckInfoModal.hidden = true;
      deckInfoModal.addEventListener("click", (e) => {
        if (e.target === deckInfoModal) deckInfoModal.hidden = true;
      });

      function openDeckInfo() {
        const view = api ? api.getView() : null;
        const decks = (view && Number.isFinite(view.deckCount) && view.deckCount > 0) ? view.deckCount : 1;
        const perRank = decks * 4;
        const ranks = [
          ["A", "Aces"], ["2", "2s"], ["3", "3s"], ["4", "4s"], ["5", "5s"],
          ["6", "6s"], ["7", "7s"], ["8", "8s"], ["9", "9s"], ["10", "10s"],
          ["J", "Jacks"], ["Q", "Queens"], ["K", "Kings"],
        ];
        const card = el("div", "bluff-deck-card");
        const head = el("div", "bluff-deck-head");
        head.append(el("h3", "", `Deck Breakdown (${decks} deck${decks === 1 ? "" : "s"} • ${decks * 52} cards)`));
        const closeBtn = el("button", "bluff-deck-close", "✕");
        closeBtn.type = "button";
        closeBtn.addEventListener("click", () => { deckInfoModal.hidden = true; });
        head.append(closeBtn);
        card.append(head);

        const grid = el("div", "bluff-deck-grid");
        for (const [sym, label] of ranks) {
          const cell = el("div", "bluff-deck-cell");
          cell.append(el("span", "bluff-deck-rank", sym));
          cell.append(el("span", "bluff-deck-label", label));
          cell.append(el("strong", "bluff-deck-count", `×${perRank}`));
          grid.append(cell);
        }
        card.append(grid);
        card.append(el("p", "bluff-deck-note", `Each deck has 4 of every card (1 per suit). With ${decks} deck${decks === 1 ? "" : "s"}, there are ${perRank} of each rank in total.`));
        deckInfoModal.replaceChildren(card);
        deckInfoModal.hidden = false;
      }

      deckInfoBtn.addEventListener("click", () => {
        if (deckInfoModal.hidden) openDeckInfo();
        else deckInfoModal.hidden = true;
      });

      refs.muteBtn = el("button", "bluff-mute-btn", bluffSound.isMuted() ? "Muted" : "Sound");
      refs.muteBtn.type = "button";
      refs.muteBtn.addEventListener("click", () => {
        const isMuted = bluffSound.toggleMute();
        refs.muteBtn.textContent = isMuted ? "Muted" : "Sound";
        if (!isMuted) bluffSound.playCard();
      });
      infoBar.append(chips, refs.lastClaim, deckInfoBtn, refs.muteBtn);
      root.append(deckInfoModal);

      const stage = el("div", "bluff-stage");
      const tableWrap = el("div", "bluff-table-wrap");
      const table = el("div", "bluff-table");
      const felt = el("div", "bluff-felt");

      const centerPiles = el("div", "bluff-center-piles");
      const pileZone = el("div", "bluff-pile-zone");
      refs.pileStack = el("div", "bluff-pile-stack");
      refs.pileBadge = el("span", "bluff-pile-badge", "0 cards");
      pileZone.append(refs.pileStack, refs.pileBadge);

      refs.discardZone = el("div", "bluff-discard-zone");
      refs.discardZone.hidden = true;
      refs.discardZone.setAttribute("aria-label", "Set aside deck");
      refs.discardDeck = el("div", "bluff-deck-3d");
      refs.discardDeck.append(el("div", "bluff-deck-3d-top"));
      refs.discardZone.append(refs.discardDeck);

      centerPiles.append(pileZone, refs.discardZone);

      refs.revealOverlay = el("div", "bluff-reveal-overlay");
      refs.revealOverlay.hidden = true;
      refs.revealCards = el("div", "bluff-reveal-cards");
      refs.revealBanner = el("div", "bluff-reveal-banner", "");
      refs.revealDetail = el("div", "bluff-reveal-detail", "");
      refs.revealOverlay.append(refs.revealCards, refs.revealBanner, refs.revealDetail);

      felt.append(centerPiles, refs.revealOverlay);
      table.append(felt);

      refs.seatsLayer = el("div", "bluff-seats-layer");
      tableWrap.append(table, refs.seatsLayer);

      refs.actionsBar = el("div", "bluff-actions-bar");

      refs.handArea = el("div", "bluff-hand-area");
      const handLabel = el("div", "bluff-hand-label");
      refs.handCountText = el("span", "", "Your hand");
      handLabel.append(refs.handCountText);
      refs.handFan = el("div", "bluff-hand-fan");
      refs.handArea.append(handLabel, refs.handFan);

      refs.actionPopup = el("div", "bluff-action-popup");
      refs.actionPopup.hidden = true;
      refs.actionPopup.setAttribute("role", "status");
      stage.append(tableWrap, refs.actionPopup, refs.actionsBar, refs.handArea);

      refs.finishOverlay = el("div", "bluff-finish-overlay");
      refs.finishOverlay.hidden = true;
      const finishCard = el("div", "bluff-finish-card");
      finishCard.append(el("h3", "", "Final Rankings"));
      refs.rankingsList = el("ol", "bluff-rankings");
      const finishActions = el("div", "bluff-finish-actions");
      refs.backBtn = el("button", "btn btn-ghost", "Back to lobby");
      refs.backBtn.type = "button";
      refs.backBtn.addEventListener("click", () => {
        if (api.onBackToLobby) api.onBackToLobby();
      });
      refs.newRoundBtn = el("button", "btn btn-primary", "New round");
      refs.newRoundBtn.type = "button";
      refs.newRoundBtn.addEventListener("click", () => {
        if (api.onStartNewRound) api.onStartNewRound();
      });
      finishActions.append(refs.backBtn, refs.newRoundBtn);
      finishCard.append(refs.rankingsList, finishActions);
      refs.finishOverlay.append(finishCard);

      fxLayer = el("div", "bluff-fx-layer");
      document.body.append(fxLayer);

      root.append(infoBar, stage, refs.finishOverlay);
      root.addEventListener("pointerdown", () => bluffSound.unlock(), { passive: true });
      container.replaceChildren(root);

      const initial = api.getView();
      if (initial) render(initial);

      timerInterval = setInterval(updateTimerText, 250);
    },

    update(view) {
      render(view);
    },

    unmount() {
      closeRankModal();
      if (popupTimer !== null) {
        clearTimeout(popupTimer);
        popupTimer = null;
      }
      if (timerInterval !== null) {
        clearInterval(timerInterval);
        timerInterval = null;
      }
      if (fxLayer) {
        fxLayer.remove();
        fxLayer = null;
      }
      if (root) {
        root.remove();
        root = null;
      }
      refs = {};
      currentView = null;
      selectedIds = [];
      selectionNotice = "";
    },
  };
}

export const bluffUI = createBluffUI();
