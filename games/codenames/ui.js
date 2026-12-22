// Codenames client UI — simple, clean 2-team menu + responsive 5x5 board.
// Strict textContent only (zero innerHTML), offline-ready, mobile-friendly.

import { CODENAMES_CONFIG, CODENAMES_EVENTS } from "./rules.js";

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function teamLabel(team) {
  return team === "red" ? "Red Team" : "Blue Team";
}

function formatClueNumber(num) {
  return num === "unlimited" ? "∞" : String(num);
}

function winReasonText(state) {
  if (!state || !state.winner) return "";
  const winTeam = teamLabel(state.winner);
  if (state.winReason === "assassin") {
    const loser = state.winner === "red" ? "Blue Team" : "Red Team";
    return `${loser} contacted the Assassin — ${winTeam} wins!`;
  }
  if (state.winReason === "opponent_found") {
    return `All of ${winTeam}'s agents were revealed — ${winTeam} wins!`;
  }
  return `${winTeam} found all their agents!`;
}

export const codenamesUI = {
  _root: null,
  _send: null,
  _onBackToLobby: null,
  _state: null,
  _selectedClueNumber: 1,
  _clueInputValue: "",
  _timerInterval: 0,
  _logExpanded: false,
  _lastKey: "",

  mount(container, callbacks = {}) {
    this.unmount();
    this._send = callbacks.sendEvent || callbacks.onEvent || callbacks.send || (() => {});
    this._onBackToLobby = callbacks.onBackToLobby || callbacks.onStopGame || (() => {});
    this._selectedClueNumber = 1;
    this._clueInputValue = "";
    this._logExpanded = false;
    this._lastKey = "";

    const root = el("div", "cn-root");
    container.textContent = "";
    container.appendChild(root);
    this._root = root;

    this._timerInterval = window.setInterval(() => this._updateTimerText(), 250);

    const initial = typeof callbacks.getView === "function" ? callbacks.getView() : null;
    if (initial) {
      this.update(initial);
    }
  },

  showError(message) {
    if (!this._root) return;
    let err = this._root.querySelector(".cn-error");
    if (!err) {
      err = el("div", "cn-error", "");
      this._root.prepend(err);
    }
    err.textContent = String(message || "");
  },

  render(state) {
    return this.update(state);
  },

  update(state) {
    this._state = state;
    if (!this._root || !state) return;

    const root = this._root;
    root.dataset.phase = state.phase || "setup";
    root.dataset.team = state.currentTeam || "red";

    // Preserve clue input focus while typing if the state structure hasn't changed.
    const activeClueInput = root.querySelector(".cn-clue-input");
    const wasTypingClue = activeClueInput && document.activeElement === activeClueInput;
    if (activeClueInput) {
      this._clueInputValue = activeClueInput.value;
    }

    const structKey = [
      state.phase,
      state.currentTeam,
      state.roundNumber,
      state.youRole,
      state.youTeam,
      state.canGiveClue,
      state.canGuess,
      state.board ? state.board.map((c) => (c.revealed ? "1" : "0") + (c.color || "_")).join("") : "",
      state.players ? state.players.map((p) => `${p.id}:${p.team}:${p.role}:${p.disconnected ? 1 : 0}`).join(",") : "",
      state.options ? `${state.options.timerSeconds}:${state.options.startingTeam}` : "",
      state.winner || "",
      state.currentClue ? `${state.currentClue.word}:${state.currentClue.number}` : "",
      state.guessesUsed,
      state.errorText || "",
      this._logExpanded ? "1" : "0",
    ].join("|");

    if (wasTypingClue && structKey === this._lastKey) {
      this._updateTimerText();
      return;
    }
    this._lastKey = structKey;

    root.textContent = "";

    if (state.phase === "setup") {
      this._renderSetupMenu(root, state);
    } else {
      this._renderGameBoard(root, state);
    }

    if (wasTypingClue) {
      const nextInput = root.querySelector(".cn-clue-input");
      if (nextInput) {
        nextInput.focus();
        nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length);
      }
    }
    this._updateTimerText();
  },

  _renderSetupMenu(root, state) {
    const wrap = el("div", "cn-menu-wrap");

    // Header
    const header = el("header", "cn-menu-header");
    header.appendChild(el("div", "cn-menu-badge", state.coopMode ? "CO-OP (1 TEAM) · 5×5 GRID" : "2 TEAMS · 5×5 GRID"));
    header.appendChild(el("h1", "cn-title", "Codenames"));
    header.appendChild(
      el(
        "p",
        "cn-subtitle",
        "One Spymaster gives a one-word clue. Operatives find all their agents and avoid the Assassin."
      )
    );
    wrap.appendChild(header);

    // Two team cards
    const teamsGrid = el("div", "cn-teams-grid");
    for (const team of ["red", "blue"]) {
      const card = el("section", `cn-team-card is-${team}`);
      const head = el("div", "cn-team-head");
      const nameWrap = el("div", "cn-team-name-wrap");
      nameWrap.appendChild(el("span", `cn-team-dot is-${team}`));
      nameWrap.appendChild(el("h2", "cn-team-title", teamLabel(team)));
      head.appendChild(nameWrap);

      const members = state.players.filter((p) => p.team === team);
      head.appendChild(el("span", "cn-team-count", `${members.length}`));
      card.appendChild(head);

      // Spymaster slot
      const spyGroup = el("div", "cn-role-group");
      spyGroup.appendChild(el("div", "cn-role-label", "Spymaster"));
      const spyList = members.filter((p) => p.role === "spymaster");
      if (spyList.length === 0) {
        spyGroup.appendChild(el("div", "cn-empty-slot", "Open slot"));
      } else {
        for (const p of spyList) {
          spyGroup.appendChild(this._buildPlayerChip(p, state.youId, state.ownerId));
        }
      }
      card.appendChild(spyGroup);

      // Operatives slot
      const opsGroup = el("div", "cn-role-group");
      opsGroup.appendChild(el("div", "cn-role-label", "Operatives"));
      const opList = members.filter((p) => p.role === "operative");
      if (opList.length === 0) {
        opsGroup.appendChild(el("div", "cn-empty-slot", "No operatives yet"));
      } else {
        const listEl = el("div", "cn-player-list");
        for (const p of opList) {
          listEl.appendChild(this._buildPlayerChip(p, state.youId, state.ownerId));
        }
        opsGroup.appendChild(listEl);
      }
      card.appendChild(opsGroup);

      // Team action buttons
      const actions = el("div", "cn-team-actions");
      if (state.youTeam !== team) {
        const joinBtn = el("button", `cn-btn cn-btn-join is-${team}`, `Join ${team === "red" ? "Red" : "Blue"}`);
        joinBtn.type = "button";
        joinBtn.addEventListener("click", () => {
          this._send(CODENAMES_EVENTS.JOIN_TEAM, { team });
        });
        actions.appendChild(joinBtn);
      } else {
        const isSpy = state.youRole === "spymaster";
        const roleBtn = el(
          "button",
          `cn-btn cn-btn-role is-${team}`,
          isSpy ? "Switch to Operative" : "Become Spymaster"
        );
        roleBtn.type = "button";
        roleBtn.addEventListener("click", () => {
          this._send(CODENAMES_EVENTS.SET_ROLE, {
            role: isSpy ? "operative" : "spymaster",
          });
        });
        actions.appendChild(roleBtn);
      }
      card.appendChild(actions);
      teamsGrid.appendChild(card);
    }
    wrap.appendChild(teamsGrid);

    // Compact settings strip
    const settingsCard = el("div", "cn-settings-card");

    const startRow = el("div", "cn-setting-row");
    startRow.appendChild(el("span", "cn-setting-label", "First Turn"));
    const startPills = el("div", "cn-pill-group");
    for (const opt of [
      { value: "random", label: "Random" },
      { value: "red", label: "Red (9)" },
      { value: "blue", label: "Blue (9)" },
    ]) {
      const btn = el(
        "button",
        `cn-pill${state.options.startingTeam === opt.value ? " is-active" : ""}`,
        opt.label
      );
      btn.type = "button";
      btn.disabled = !state.isOwner;
      btn.addEventListener("click", () => {
        this._send(CODENAMES_EVENTS.SET_OPTIONS, { startingTeam: opt.value });
      });
      startPills.appendChild(btn);
    }
    startRow.appendChild(startPills);
    settingsCard.appendChild(startRow);

    const timerRow = el("div", "cn-setting-row");
    timerRow.appendChild(el("span", "cn-setting-label", "Turn Timer"));
    const timerPills = el("div", "cn-pill-group");
    for (const secs of CODENAMES_CONFIG.TIMER_OPTIONS) {
      const label = secs === 0 ? "Off" : `${secs}s`;
      const btn = el(
        "button",
        `cn-pill${state.options.timerSeconds === secs ? " is-active" : ""}`,
        label
      );
      btn.type = "button";
      btn.disabled = !state.isOwner;
      btn.addEventListener("click", () => {
        this._send(CODENAMES_EVENTS.SET_OPTIONS, { timerSeconds: secs });
      });
      timerPills.appendChild(btn);
    }
    timerRow.appendChild(timerPills);
    settingsCard.appendChild(timerRow);

    wrap.appendChild(settingsCard);

    // Bottom menu buttons
    const footer = el("div", "cn-menu-footer");
    if (state.isOwner) {
      const randBtn = el("button", "cn-btn cn-btn-secondary", "Shuffle Teams");
      randBtn.type = "button";
      randBtn.addEventListener("click", () => {
        this._send(CODENAMES_EVENTS.RANDOMIZE_TEAMS, {});
      });

      const startBtn = el("button", "cn-btn cn-btn-primary", "Start Game");
      startBtn.type = "button";
      startBtn.addEventListener("click", () => {
        this._send(CODENAMES_EVENTS.START_GAME, {});
      });

      footer.append(randBtn, startBtn);
    } else {
      footer.appendChild(
        el("div", "cn-waiting-note", "Waiting for the host to start the game…")
      );
    }
    wrap.appendChild(footer);

    root.appendChild(wrap);
  },

  _buildPlayerChip(player, youId, ownerId) {
    const chip = el(
      "div",
      `cn-player-chip${player.id === youId ? " is-you" : ""}${player.disconnected ? " is-disconnected" : ""}`
    );
    chip.appendChild(el("span", "cn-player-name", player.name));
    if (player.id === youId) {
      chip.appendChild(el("span", "cn-tag", "You"));
    } else if (player.id === ownerId) {
      chip.appendChild(el("span", "cn-tag is-host", "Host"));
    }
    return chip;
  },

  _renderGameBoard(root, state) {
    const game = el("div", "cn-game");

    // Top scoreboard bar
    const topbar = el("header", "cn-topbar");

    const redScore = el("div", `cn-score is-red${state.currentTeam === "red" && state.phase !== "ended" ? " is-turn" : ""}`);
    redScore.appendChild(el("span", "cn-score-label", "RED"));
    redScore.appendChild(el("span", "cn-score-num", String(state.remaining.red)));

    const center = el("div", "cn-turn-center");
    if (state.phase === "ended") {
      center.appendChild(
        el("div", `cn-turn-pill is-${state.winner || "neutral"}`, `${teamLabel(state.winner)} Wins · +3 pts`)
      );
    } else {
      const roleWord = state.phase === "clue" ? "Spymaster" : "Operatives";
      const actionWord = state.phase === "clue" ? "giving clue" : "guessing";
      center.appendChild(
        el(
          "div",
          `cn-turn-pill is-${state.currentTeam}`,
          `${teamLabel(state.currentTeam)} · ${roleWord} ${actionWord}`
        )
      );
      if (state.youRole) {
        center.appendChild(
          el(
            "span",
            `cn-my-role ${state.youRole === "spymaster" ? "is-spy" : "is-op"}`,
            state.youRole === "spymaster" ? "SPYMASTER" : "OPERATIVE"
          )
        );
      }
      if (state.turnDeadline) {
        const timerEl = el("span", "cn-timer", "");
        timerEl.dataset.cnTimer = "true";
        center.appendChild(timerEl);
      }
    }

    const blueScore = el("div", `cn-score is-blue${state.currentTeam === "blue" && state.phase !== "ended" ? " is-turn" : ""}`);
    blueScore.appendChild(el("span", "cn-score-num", String(state.remaining.blue)));
    blueScore.appendChild(el("span", "cn-score-label", "BLUE"));

    topbar.append(redScore, center, blueScore);
    game.appendChild(topbar);

    // Status / Clue banner or Win banner
    if (state.phase === "ended") {
      const winBanner = el("div", `cn-win-banner is-${state.winner}`);
      winBanner.appendChild(el("div", "cn-win-title", winReasonText(state)));
      const otherLabel = state.winner === "red" ? "Blue Team" : "Red Team";
      winBanner.appendChild(
        el(
          "div",
          "cn-win-points",
          state.coopMode
            ? `${teamLabel(state.winner)}: +3 pts each`
            : `${teamLabel(state.winner)}: +3 pts each · ${otherLabel}: 0 pts`
        )
      );
      const endBtns = el("div", "cn-end-actions");
      if (state.isOwner) {
        const replayBtn = el("button", "cn-btn cn-btn-primary", "Play Again");
        replayBtn.type = "button";
        replayBtn.addEventListener("click", () => {
          this._send(CODENAMES_EVENTS.PLAY_AGAIN, {});
        });

        const menuBtn = el("button", "cn-btn cn-btn-secondary", "Team Menu");
        menuBtn.type = "button";
        menuBtn.addEventListener("click", () => {
          this._send(CODENAMES_EVENTS.BACK_TO_MENU, {});
        });

        endBtns.append(replayBtn, menuBtn);
      }
      const lobbyBtn = el("button", "cn-btn cn-btn-ghost", "Back to Lobby");
      lobbyBtn.type = "button";
      lobbyBtn.addEventListener("click", () => this._onBackToLobby());
      endBtns.appendChild(lobbyBtn);
      winBanner.appendChild(endBtns);
      game.appendChild(winBanner);
    } else if (state.currentClue) {
      const clueBar = el("div", `cn-clue-banner is-${state.currentTeam}`);
      clueBar.appendChild(el("span", "cn-clue-tag", "CLUE"));
      clueBar.appendChild(el("span", "cn-clue-word", state.currentClue.word));
      clueBar.appendChild(
        el("span", "cn-clue-num", formatClueNumber(state.currentClue.number))
      );
      if (state.maxGuesses !== null) {
        const left = Math.max(0, state.maxGuesses - state.guessesUsed);
        clueBar.appendChild(el("span", "cn-clue-left", `${left} left`));
      } else {
        clueBar.appendChild(el("span", "cn-clue-left", "∞ guesses"));
      }
      game.appendChild(clueBar);
    } else if (state.youRole === "spymaster") {
      const spyNote = el("div", "cn-role-banner is-spy");
      spyNote.appendChild(
        el(
          "span",
          "",
          state.canGiveClue
            ? "Your turn! Give a one-word clue and a number below."
            : `Spymaster view active · Waiting for ${teamLabel(state.currentTeam)}'s Spymaster.`
        )
      );
      game.appendChild(spyNote);
    }

    // 5x5 Word Grid
    const board = el("div", "cn-board");
    const isSpyView = state.youRole === "spymaster" || state.phase === "ended";
    for (const card of state.board) {
      const classes = ["cn-card"];
      if (card.revealed) {
        classes.push("is-revealed", `is-${card.color}`);
      } else if (isSpyView && card.color) {
        classes.push("is-spy-key", `key-${card.color}`);
      }
      if (!card.revealed && state.canGuess) {
        classes.push("is-clickable");
      }

      const btn = el("button", classes.join(" "));
      btn.type = "button";
      btn.disabled = card.revealed || !state.canGuess;
      btn.setAttribute("aria-label", card.word);

      if (isSpyView && !card.revealed && card.color) {
        btn.appendChild(el("span", `cn-card-dot key-${card.color}`));
      }
      const wordEl = el("span", "cn-card-word", card.word);
      if (card.word.length >= 10) wordEl.classList.add("is-long");
      btn.appendChild(wordEl);

      if (card.revealed && card.color === "assassin") {
        btn.appendChild(el("span", "cn-card-badge", "ASSASSIN"));
      }

      btn.addEventListener("click", () => {
        if (card.revealed || !state.canGuess) return;
        this._send(CODENAMES_EVENTS.GUESS_CARD, { index: card.index });
      });

      board.appendChild(btn);
    }
    game.appendChild(board);

    // Action dock
    if (state.phase !== "ended") {
      const dock = el("div", "cn-dock");

      if (state.errorText) {
        dock.appendChild(el("div", "cn-error", state.errorText));
      }

      if (state.canGiveClue) {
        const form = el("form", "cn-clue-form");
        const input = el("input", "cn-clue-input");
        input.type = "text";
        input.placeholder = "One-word clue…";
        input.maxLength = CODENAMES_CONFIG.MAX_CLUE_LENGTH;
        input.autocomplete = "off";
        input.spellcheck = false;
        input.value = this._clueInputValue;
        input.addEventListener("input", () => {
          this._clueInputValue = input.value;
        });

        const numSelect = el("div", "cn-num-picker");
        const numChoices = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0, "unlimited"];
        for (const n of numChoices) {
          const b = el(
            "button",
            `cn-num-btn${this._selectedClueNumber === n ? " is-active" : ""}`,
            formatClueNumber(n)
          );
          b.type = "button";
          b.addEventListener("click", () => {
            this._selectedClueNumber = n;
            this.render(this._state);
          });
          numSelect.appendChild(b);
        }

        const sendBtn = el("button", "cn-btn cn-btn-primary cn-send-clue", "Give Clue");
        sendBtn.type = "submit";

        form.addEventListener("submit", (e) => {
          e.preventDefault();
          const val = input.value.trim();
          this._send(CODENAMES_EVENTS.GIVE_CLUE, {
            word: val,
            number: this._selectedClueNumber,
          });
          this._clueInputValue = "";
        });

        const topRow = el("div", "cn-clue-input-row");
        topRow.append(input, sendBtn);
        form.append(topRow, numSelect);
        dock.appendChild(form);
      } else if (state.canGuess) {
        const guessBar = el("div", "cn-guess-bar");
        const info = el(
          "span",
          "cn-guess-info",
          state.guessesUsed === 0
            ? "Tap a card to make your first guess."
            : `${state.guessesUsed} guessed — keep going or pass.`
        );
        const passBtn = el("button", "cn-btn cn-btn-secondary", "End Turn");
        passBtn.type = "button";
        passBtn.disabled = state.guessesUsed < 1;
        passBtn.addEventListener("click", () => {
          this._send(CODENAMES_EVENTS.END_TURN, {});
        });
        guessBar.append(info, passBtn);
        dock.appendChild(guessBar);
      } else {
        const statusMsg =
          state.phase === "clue"
            ? `Waiting for ${teamLabel(state.currentTeam)}'s Spymaster to give a clue…`
            : `${teamLabel(state.currentTeam)}'s Operatives are guessing…`;
        dock.appendChild(el("div", "cn-dock-status", statusMsg));
      }

      game.appendChild(dock);
    }

    // Compact Clue History toggle & list
    if (Array.isArray(state.history) && state.history.length > 0) {
      const logWrap = el("div", "cn-log-wrap");
      const toggleBtn = el(
        "button",
        "cn-log-toggle",
        `${this._logExpanded ? "Hide" : "Show"} Clue Log (${state.history.length})`
      );
      toggleBtn.type = "button";
      toggleBtn.addEventListener("click", () => {
        this._logExpanded = !this._logExpanded;
        this.render(this._state);
      });
      logWrap.appendChild(toggleBtn);

      if (this._logExpanded) {
        const list = el("div", "cn-log-list");
        for (let i = state.history.length - 1; i >= 0; i--) {
          const item = state.history[i];
          const row = el("div", `cn-log-row is-${item.team}`);
          row.appendChild(
            el("span", "cn-log-clue", `${item.word} ${formatClueNumber(item.number)}`)
          );
          const guessesWrap = el("div", "cn-log-guesses");
          for (const g of item.guesses || []) {
            guessesWrap.appendChild(
              el("span", `cn-log-guess is-${g.color}`, g.word)
            );
          }
          row.appendChild(guessesWrap);
          list.appendChild(row);
        }
        logWrap.appendChild(list);
      }
      game.appendChild(logWrap);
    }

    root.appendChild(game);
  },

  _updateTimerText() {
    if (!this._root || !this._state) return;
    const timerEl = this._root.querySelector('[data-cn-timer="true"]');
    if (!timerEl || !this._state.turnDeadline) return;
    const leftMs = Math.max(0, this._state.turnDeadline - Date.now());
    const secs = Math.ceil(leftMs / 1000);
    timerEl.textContent = `${secs}s`;
    timerEl.classList.toggle("is-low", secs <= 10);
  },

  unmount() {
    if (this._timerInterval) {
      window.clearInterval(this._timerInterval);
      this._timerInterval = 0;
    }
    this._root = null;
    this._state = null;
  },
};
