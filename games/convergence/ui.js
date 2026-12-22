// Convergence client UI — mobile-first dark table, strict textContent only, zero innerHTML.

import { CONVERGENCE_CONFIG, CONVERGENCE_EVENTS } from "./rules.js";

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

export const convergenceUI = {
  _root: null,
  _refs: null,
  _send: null,
  _onStopGame: null,
  _state: null,
  _lastRound: 0,
  _lastRevealedCount: 0,
  _clockOffsetMs: 0,
  _rafId: 0,
  _popup: null,
  _popupAnchor: null,
  _lastPrefillRound: 0,
  _outsideClickBound: null,

  mount(container, callbacks = {}) {
    this.unmount();
    this._send = callbacks.sendEvent || callbacks.onEvent || callbacks.send || (() => {});
    this._onStopGame = callbacks.onBackToLobby || callbacks.onStopGame || (() => {});

    const root = el("div", "cv-root");

    // Top bar
    const header = el("div", "cv-header");
    const titleWrap = el("div", "cv-title-wrap");
    titleWrap.appendChild(el("h2", "cv-title", "Convergence"));
    const roundBadge = el("span", "cv-round-badge", "Round 1");
    titleWrap.appendChild(roundBadge);
    const hint = el("p", "cv-subtitle", "Type a word that connects everyone's words.");
    header.append(titleWrap, hint);

    // Converged end banner (shown only when everyone matched)
    const banner = el("div", "cv-banner cv-hidden");
    const bannerText = el("div", "cv-banner-text", "");
    const bannerActions = el("div", "cv-banner-actions");
    const playAgainBtn = el("button", "cv-btn cv-btn-accent", "Play again");
    playAgainBtn.type = "button";
    playAgainBtn.addEventListener("click", () => {
      this._send(CONVERGENCE_EVENTS.PLAY_AGAIN, {});
    });
    const backBtn = el("button", "cv-btn cv-btn-ghost", "Back to lobby");
    backBtn.type = "button";
    backBtn.addEventListener("click", () => {
      if (this._onStopGame) this._onStopGame();
    });
    bannerActions.append(playAgainBtn, backBtn);
    banner.append(bannerText, bannerActions);

    // Scrollable fixed-layout table container
    const tableWrap = el("div", "cv-table-wrap");
    const table = el("table", "cv-table");
    const thead = el("thead");
    const tbody = el("tbody");
    table.append(thead, tbody);
    tableWrap.appendChild(table);

    // Floating full-word popup (strictly textContent)
    const popup = el("div", "cv-popup cv-hidden");
    popup.setAttribute("role", "tooltip");
    root.appendChild(popup);
    this._popup = popup;

    // Fixed bottom timer + input bar
    const bottom = el("div", "cv-bottom");
    const timerMeta = el("div", "cv-timer-meta");
    const timerLabel = el("span", "cv-timer-label", "25s");
    const timerStatus = el("span", "cv-timer-status", "");
    timerMeta.append(timerLabel, timerStatus);

    const timerTrack = el("div", "cv-timer-track");
    const timerFill = el("div", "cv-timer-fill");
    timerTrack.appendChild(timerFill);

    const form = el("form", "cv-form");
    form.noValidate = true;
    const input = el("input", "cv-input");
    input.type = "text";
    input.maxLength = CONVERGENCE_CONFIG.MAX_WORD_LEN;
    input.placeholder = "Type one word...";
    input.autocomplete = "off";
    input.autocapitalize = "none";
    input.spellcheck = false;
    input.enterKeyHint = "send";
    const sendBtn = el("button", "cv-btn cv-btn-accent", "Send");
    sendBtn.type = "submit";
    form.append(input, sendBtn);

    const sentLine = el("div", "cv-sent-line", "");
    const errorLine = el("div", "cv-error-line", "");

    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      if (!this._state || this._state.phase !== "playing") return;
      const raw = input.value;
      const trimmed = raw.trim();
      if (!trimmed) {
        errorLine.textContent = "Type a word first.";
        return;
      }
      if (trimmed.length > CONVERGENCE_CONFIG.MAX_WORD_LEN) {
        errorLine.textContent = `Max ${CONVERGENCE_CONFIG.MAX_WORD_LEN} characters.`;
        return;
      }
      errorLine.textContent = "";
      this._send(CONVERGENCE_EVENTS.SUBMIT_WORD, {
        word: trimmed,
        round: this._state.round,
      });
    });

    bottom.append(timerMeta, timerTrack, form, sentLine, errorLine);
    root.append(header, banner, tableWrap, bottom);
    container.replaceChildren(root);

    this._root = root;
    this._refs = {
      roundBadge,
      hint,
      banner,
      bannerText,
      playAgainBtn,
      backBtn,
      tableWrap,
      thead,
      tbody,
      timerLabel,
      timerStatus,
      timerFill,
      input,
      sendBtn,
      sentLine,
      errorLine,
    };

    // Close popup on any outside tap/click
    this._outsideClickBound = (ev) => {
      if (!this._popup || this._popup.classList.contains("cv-hidden")) return;
      if (ev.target && ev.target.closest && ev.target.closest(".cv-has-popup")) return;
      this._hidePopup();
    };
    document.addEventListener("click", this._outsideClickBound);

    this._startTimerLoop();
    if (typeof callbacks.getView === "function" && callbacks.getView()) {
      this.update(callbacks.getView(), typeof callbacks.getYouId === "function" ? callbacks.getYouId() : undefined);
    }
  },

  unmount() {
    if (this._rafId) {
      window.cancelAnimationFrame(this._rafId);
      this._rafId = 0;
    }
    if (this._outsideClickBound) {
      document.removeEventListener("click", this._outsideClickBound);
      this._outsideClickBound = null;
    }
    if (this._root && this._root.parentNode) {
      this._root.parentNode.removeChild(this._root);
    }
    this._root = null;
    this._refs = null;
    this._state = null;
    this._popup = null;
    this._popupAnchor = null;
    this._lastRound = 0;
    this._lastRevealedCount = 0;
    this._lastPrefillRound = 0;
  },

  showError(message) {
    if (this._refs && this._refs.errorLine) {
      this._refs.errorLine.textContent = String(message || "");
    }
  },

  update(state, youId) {
    if (!this._refs || !state) return;
    const prevRevealed = this._lastRevealedCount;
    const prevRound = this._lastRound;
    this._state = state;
    this._clockOffsetMs = (Number(state.serverNow) || Date.now()) - Date.now();
    const effectiveYouId = state.youId || youId;
    const isOwner = effectiveYouId === state.ownerId;
    const isConverged = state.phase === "converged";

    // Header & status
    this._refs.roundBadge.textContent = isConverged ? "Finished" : `Round ${state.round}`;
    this._refs.hint.textContent = isConverged
      ? "Every player matched the same word."
      : state.round === 1
        ? "Round 1: type any starting word."
        : "Type a word that connects the words on the table.";

    // End banner
    this._refs.banner.classList.toggle("cv-hidden", !isConverged);
    if (isConverged) {
      this._refs.bannerText.textContent = `Everyone matched! "${state.convergedWord || ""}"`;
      this._refs.playAgainBtn.hidden = !isOwner;
      this._refs.backBtn.hidden = false;
    }

    // Input state: stays active all round even after sending; locked only when ended
    this._refs.input.disabled = isConverged;
    this._refs.sendBtn.disabled = isConverged;
    if (state.round !== this._lastPrefillRound) {
      this._refs.input.value = state.mySubmission ? state.mySubmission.word : "";
      this._refs.errorLine.textContent = "";
      this._lastPrefillRound = state.round;
    } else if (state.mySubmission && document.activeElement !== this._refs.input) {
      this._refs.input.value = state.mySubmission.word;
    }

    if (isConverged) {
      this._refs.sentLine.textContent = "Game over — locked.";
    } else if (state.mySubmission && state.mySubmission.word) {
      this._refs.sentLine.textContent = `Sent: ${state.mySubmission.word}. You can change it until the timer ends.`;
    } else {
      this._refs.sentLine.textContent = "";
    }

    // Render table header
    const players = Array.isArray(state.players) ? state.players : [];
    const headerRow = el("tr");
    const hashTh = el("th", "cv-col-round", "#");
    headerRow.appendChild(hashTh);

    for (const p of players) {
      const th = el("th", "cv-col-player cv-has-popup");
      if (p.id === effectiveYouId) th.classList.add("is-me");
      if (!p.connected) th.classList.add("is-disconnected");

      const inner = el("div", "cv-head-inner");
      const dot = el("span", "cv-status-dot");
      if (!p.connected) dot.classList.add("is-off");
      else if (p.hasSubmitted && !isConverged) dot.classList.add("is-submitted");
      const nameSpan = el("span", "cv-head-name", p.name);
      inner.append(dot, nameSpan);
      th.appendChild(inner);

      this._attachPopupHandlers(th, p.name);
      headerRow.appendChild(th);
    }
    this._refs.thead.replaceChildren(headerRow);

    // Render revealed rows + current running row
    const frag = document.createDocumentFragment();
    const rounds = Array.isArray(state.rounds) ? state.rounds : [];
    rounds.forEach((rowData, idx) => {
      const tr = el("tr", "cv-row");
      if (rowData.matchedAll) tr.classList.add("is-converged-row");
      if (idx >= prevRevealed) tr.classList.add("cv-row-fade");

      const numTd = el("td", "cv-col-round", String(rowData.round));
      tr.appendChild(numTd);

      for (const p of players) {
        const entry = rowData.entries ? rowData.entries[p.id] : null;
        const text = entry && entry.word ? entry.word : "-";
        const td = el("td", "cv-col-player cv-cell");
        if (p.id === effectiveYouId) td.classList.add("is-me");
        if (entry && entry.matched) td.classList.add("is-match");
        if (!entry) td.classList.add("is-empty");
        td.textContent = text;

        if (entry && entry.word) {
          td.classList.add("cv-has-popup");
          this._attachPopupHandlers(td, entry.word);
        }
        tr.appendChild(td);
      }
      frag.appendChild(tr);
    });

    // Current active round row (words stay hidden until reveal)
    if (!isConverged) {
      const curTr = el("tr", "cv-row is-current");
      curTr.appendChild(el("td", "cv-col-round", String(state.round)));
      for (const p of players) {
        const td = el("td", "cv-col-player cv-cell");
        if (p.id === effectiveYouId) td.classList.add("is-me");
        td.textContent = p.hasSubmitted ? "..." : "";
        if (p.hasSubmitted) td.classList.add("is-pending");
        curTr.appendChild(td);
      }
      frag.appendChild(curTr);
    }

    this._refs.tbody.replaceChildren(frag);

    // Auto-scroll table to newest row when a new round is revealed
    if (rounds.length > prevRevealed || state.round > prevRound) {
      this._refs.tableWrap.scrollTop = this._refs.tableWrap.scrollHeight;
      this._hidePopup();
    }
    this._lastRevealedCount = rounds.length;
    this._lastRound = state.round;
  },

  _attachPopupHandlers(node, fullText) {
    node.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (this._popupAnchor === node && this._popup && !this._popup.classList.contains("cv-hidden")) {
        this._hidePopup();
        return;
      }
      this._showPopup(node, fullText);
    });
    node.addEventListener("mouseenter", () => {
      this._showPopup(node, fullText);
    });
    node.addEventListener("mouseleave", () => {
      if (this._popupAnchor === node) this._hidePopup();
    });
  },

  _showPopup(anchor, text) {
    if (!this._popup || !this._root || !anchor) return;
    this._popup.textContent = String(text || "");
    this._popup.classList.remove("cv-hidden");
    const rootRect = this._root.getBoundingClientRect();
    const rect = anchor.getBoundingClientRect();
    const popupRect = this._popup.getBoundingClientRect();
    const left = Math.max(8, Math.min(rootRect.width - popupRect.width - 8, rect.left - rootRect.left + rect.width / 2 - popupRect.width / 2));
    const top = Math.max(8, rect.top - rootRect.top - popupRect.height - 6);
    this._popup.style.left = `${left}px`;
    this._popup.style.top = `${top}px`;
    this._popupAnchor = anchor;
  },

  _hidePopup() {
    if (this._popup) this._popup.classList.add("cv-hidden");
    this._popupAnchor = null;
  },

  _startTimerLoop() {
    const tickUi = () => {
      if (!this._refs) return;
      const st = this._state;
      if (st && st.phase === "playing") {
        const now = Date.now() + this._clockOffsetMs;
        const hasEarly = st.earlyRevealAt > 0;
        const targetEnd = hasEarly ? Math.min(st.roundEndsAt, st.earlyRevealAt) : st.roundEndsAt;
        const totalMs = hasEarly ? CONVERGENCE_CONFIG.EARLY_REVEAL_MS : CONVERGENCE_CONFIG.ROUND_MS;
        const remainMs = Math.max(0, targetEnd - now);
        const pct = Math.max(0, Math.min(1, remainMs / totalMs));

        this._refs.timerFill.style.width = `${(pct * 100).toFixed(1)}%`;
        this._refs.timerFill.classList.toggle("is-early", hasEarly);
        this._refs.timerLabel.textContent = `${Math.ceil(remainMs / 1000)}s`;
        this._refs.timerStatus.textContent = hasEarly ? "All submitted — revealing soon..." : "";
      } else {
        this._refs.timerFill.style.width = "0%";
        this._refs.timerFill.classList.remove("is-early");
        this._refs.timerLabel.textContent = "—";
        this._refs.timerStatus.textContent = "";
      }
      this._rafId = window.requestAnimationFrame(tickUi);
    };
    this._rafId = window.requestAnimationFrame(tickUi);
  },
};
