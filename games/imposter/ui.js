// Browser-only UI for Imposter (Word Imposter).
// Uses DOM APIs and textContent only (never innerHTML).

import { IMPOSTER_EVENTS } from "./rules.js";
import { imposterSound } from "./sound.js";
import { renderAvatarSvg } from "../../client/avatar.js";

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

const RPS_META = Object.freeze({
  rock: { label: "Rock", emoji: "✊" },
  paper: { label: "Paper", emoji: "✋" },
  scissors: { label: "Scissors", emoji: "✌️" },
});

function createImposterUI() {
  let root = null;
  let api = null;
  let currentView = null;
  let wordHidden = false;
  let lastActionSeq = 0;
  let refs = {};

  function handleActionSound(view) {
    const action = view.lastAction;
    if (!action || typeof action.seq !== "number" || action.seq <= lastActionSeq) return;
    lastActionSeq = action.seq;

    const youId = api.getYouId();
    if (action.type === "voting_started") imposterSound.playStartVoting();
    else if (action.type === "vote_cast") imposterSound.playVote();
    else if (action.type === "rps_start") imposterSound.playRpsStart();
    else if (action.type === "rps_draw") imposterSound.playRpsDraw();
    else if (action.type === "voted_out") imposterSound.playVotedOut();
    else if (action.type === "finished" && view.reveal) {
      const iAmImposter = youId === view.reveal.imposterId;
      const iWon = (view.reveal.winner === "imposter" && iAmImposter)
        || (view.reveal.winner === "everyone_else" && !iAmImposter);
      if (iWon) imposterSound.playWin();
      else imposterSound.playLose();
    }
  }

  function skinForPlayer(playerId) {
    const roomPlayers = api && typeof api.getPlayers === "function" ? api.getPlayers() : [];
    const found = roomPlayers.find((r) => r.id === playerId);
    return found ? found.skin : null;
  }

  function makeAvatarBadge(playerId, size = 34) {
    const wrap = el("span", "uc-player-avatar");
    wrap.append(renderAvatarSvg(skinForPlayer(playerId), size));
    return wrap;
  }

  function renderPanel(view) {
    const panel = refs.panel;
    panel.replaceChildren();
    const youId = api.getYouId();
    const isHost = api.isOwner();

    if (view.phase === "discussion") {
      panel.append(el("h3", "", "Discussion Time"));
      panel.append(el("p", "uc-sub", "Describe your word out loud or in chat without saying it directly. When everyone is ready, the host starts voting."));

      const list = el("div", "uc-vote-grid");
      for (const p of view.players) {
        const card = el("div", "uc-vote-btn uc-player-row");
        card.style.cursor = "default";
        const info = el("div", "uc-player-info");
        info.append(el("span", "uc-vote-name", p.nickname));
        info.append(el("span", "uc-vote-meta", p.connected ? "In discussion" : "Offline"));
        card.append(makeAvatarBadge(p.id, 56), info);
        list.append(card);
      }
      panel.append(list);

      const actions = el("div", "uc-actions");
      if (isHost) {
        const startVoteBtn = el("button", "uc-btn uc-btn--danger", "Start Voting");
        startVoteBtn.type = "button";
        startVoteBtn.addEventListener("click", () => {
          api.sendEvent(IMPOSTER_EVENTS.START_VOTING, {});
        });
        actions.append(startVoteBtn);
      } else {
        actions.append(el("span", "uc-word-hint", "Waiting for host to start voting..."));
      }
      panel.append(actions);
      return;
    }

    if (view.phase === "voting") {
      panel.append(el("h3", "", "Vote Out the Imposter"));
      panel.append(el("p", "uc-sub", `Cast your vote (${view.totalVotesCast} voted). 2-way tie = Rock-Paper-Scissors. 3+ way tie = back to discussion.`));

      const grid = el("div", "uc-vote-grid");
      for (const p of view.players) {
        if (p.status === "left") continue;
        const btn = el("button", `uc-vote-btn uc-player-row${view.myVote === p.id ? " is-voted" : ""}`);
        btn.type = "button";
        btn.disabled = p.id === youId;
        const info = el("div", "uc-player-info");
        info.append(el("span", "uc-vote-name", p.id === youId ? `${p.nickname} (You)` : p.nickname));
        info.append(el("span", "uc-vote-meta", `${p.voteCount} vote${p.voteCount === 1 ? "" : "s"}${p.hasVoted ? " • Voted" : ""}`));
        btn.append(makeAvatarBadge(p.id, 56), info);
        btn.addEventListener("click", () => {
          api.sendEvent(IMPOSTER_EVENTS.VOTE, { targetId: p.id });
        });
        grid.append(btn);
      }
      panel.append(grid);

      if (isHost) {
        const actions = el("div", "uc-actions");
        const endBtn = el("button", "uc-btn uc-btn--ghost", "End voting now");
        endBtn.type = "button";
        endBtn.addEventListener("click", () => {
          api.sendEvent(IMPOSTER_EVENTS.FINISH_VOTING, {});
        });
        actions.append(endBtn);
        panel.append(actions);
      }
      return;
    }

    if (view.phase === "rps" && view.rps) {
      const [idA, idB] = view.rps.playerIds;
      const pA = view.players.find((p) => p.id === idA);
      const pB = view.players.find((p) => p.id === idB);
      const nameA = pA ? pA.nickname : "Player A";
      const nameB = pB ? pB.nickname : "Player B";
      const isParticipant = view.rps.playerIds.includes(youId);

      panel.append(el("h3", "", `Tie-Breaker: Rock-Paper-Scissors (Round ${view.rps.round})`));
      const vs = el("div", "uc-rps-versus");
      const sideA = el("span", "uc-rps-side");
      sideA.append(makeAvatarBadge(idA, 52), el("span", "", nameA));
      const sideB = el("span", "uc-rps-side");
      sideB.append(el("span", "", nameB), makeAvatarBadge(idB, 52));
      vs.append(sideA, el("span", "", "VS"), sideB);
      panel.append(vs);

      if (view.rps.drawResult) {
        const cA = RPS_META[view.rps.drawResult[idA]] || { label: "?", emoji: "?" };
        panel.append(el("p", "uc-sub", `Draw! Both picked ${cA.emoji} ${cA.label}. Rematch starting...`));
        return;
      }

      if (isParticipant) {
        panel.append(el("p", "uc-sub", "Loser gets voted out! Pick your move:"));
        const choices = el("div", "uc-rps-choices");
        for (const key of ["rock", "paper", "scissors"]) {
          const meta = RPS_META[key];
          const btn = el("button", `uc-rps-btn${view.rps.myChoice === key ? " is-picked" : ""}`);
          btn.type = "button";
          btn.append(el("span", "uc-rps-emoji", meta.emoji));
          btn.append(el("span", "", meta.label));
          btn.addEventListener("click", () => {
            api.sendEvent(IMPOSTER_EVENTS.RPS_CHOICE, { choice: key });
          });
          choices.append(btn);
        }
        panel.append(choices);
      } else {
        const locked = view.rps.lockedInIds.length;
        panel.append(el("p", "uc-sub", `Watching the tie-breaker duel... (${locked}/2 players locked in)`));
      }
      return;
    }

    if (view.phase === "last_guess") {
      const votedOut = view.players.find((p) => p.id === view.votedOutId);
      const votedOutName = votedOut ? votedOut.nickname : "Player";
      const isMe = youId === view.votedOutId;

      panel.append(el("h3", "", `${votedOutName} is the Imposter!`));
      if (isMe) {
        panel.append(el("p", "uc-sub", "You were caught! You have 1 LAST CHANCE to guess the main word to steal the win."));
        const form = el("form", "uc-guess-form");
        const input = el("input", "uc-guess-input");
        input.type = "text";
        input.placeholder = "Type your guess...";
        input.autocomplete = "off";
        input.required = true;
        const submit = el("button", "uc-btn uc-btn--primary", "Submit Guess");
        submit.type = "submit";
        form.append(input, submit);
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          const guess = input.value.trim();
          if (guess) api.sendEvent(IMPOSTER_EVENTS.GUESS_WORD, { guess });
        });
        panel.append(form);
      } else {
        panel.append(el("p", "uc-sub", `Waiting for ${votedOutName} to make their final guess...`));
      }
      return;
    }

    if (view.phase === "finished" && view.reveal) {
      const rv = view.reveal;
      const imposter = view.players.find((p) => p.id === rv.imposterId);
      const votedOut = view.players.find((p) => p.id === view.votedOutId);
      const iAmImposter = youId === rv.imposterId;
      const iWon = (rv.winner === "imposter" && iAmImposter)
        || (rv.winner === "everyone_else" && !iAmImposter);

      const bannerText = rv.winner === "imposter"
        ? (rv.guessResult
          ? `${imposter ? imposter.nickname : "Imposter"} guessed the word and WINS!`
          : `Wrong vote (${votedOut ? votedOut.nickname : "Innocent"}) — Imposter WINS!`)
        : "Everyone else WINS!";

      panel.append(el(
        "div",
        `uc-winner-banner ${iWon ? "uc-winner-banner--win" : "uc-winner-banner--lose"}`,
        bannerText,
      ));

      const box = el("div", "uc-result-box");
      const row1 = el("div", "uc-result-row");
      const impTag = el("span", "uc-rps-side");
      if (imposter) impTag.append(makeAvatarBadge(imposter.id, 40));
      impTag.append(el("strong", "", imposter ? imposter.nickname : "?"));
      row1.append(el("span", "", "Imposter"), impTag);
      const row2 = el("div", "uc-result-row");
      row2.append(el("span", "", "Main word"), el("strong", "", rv.civilianWord));
      const row3 = el("div", "uc-result-row");
      row3.append(el("span", "", "Imposter's word"), el("strong", "", rv.imposterWord));
      box.append(row1, row2, row3);

      if (rv.guessResult) {
        const row4 = el("div", "uc-result-row");
        row4.append(
          el("span", "", "Final guess"),
          el("strong", "", `"${rv.guessResult.guess}" (${rv.guessResult.correct ? "Correct!" : "Wrong"})`),
        );
        box.append(row4);
      }
      panel.append(box);

      const actions = el("div", "uc-actions");
      const backBtn = el("button", "uc-btn uc-btn--ghost", "Back to lobby");
      backBtn.type = "button";
      backBtn.addEventListener("click", () => {
        if (api.onBackToLobby) api.onBackToLobby();
      });
      actions.append(backBtn);

      if (isHost) {
        const newBtn = el("button", "uc-btn uc-btn--primary", "New round");
        newBtn.type = "button";
        newBtn.addEventListener("click", () => {
          if (api.onStartNewRound) api.onStartNewRound();
        });
        actions.append(newBtn);
      }
      panel.append(actions);
    }
  }

  function render(view) {
    currentView = view;
    if (!root || !view) return;

    const phaseLabels = {
      discussion: "Discussion",
      voting: "Voting",
      rps: "RPS Tie-Breaker",
      last_guess: "Final Guess",
      finished: "Results",
    };
    refs.phaseBadge.textContent = phaseLabels[view.phase] || view.phase;
    refs.catBadge.textContent = `Category: ${view.category}`;

    refs.wordValue.textContent = view.myWord;
    refs.wordValue.classList.toggle("is-hidden", wordHidden);
    refs.toggleWordBtn.textContent = wordHidden ? "Show word" : "Hide word";

    if (view.lastAction && view.lastAction.type === "tie_discussion" && view.lastAction.message) {
      refs.notice.hidden = false;
      refs.notice.textContent = view.lastAction.message;
    } else {
      refs.notice.hidden = true;
    }

    renderPanel(view);
    handleActionSound(view);
  }

  return {
    mount(container, gameApi) {
      api = gameApi;
      wordHidden = false;
      lastActionSeq = 0;

      root = el("div", "uc-root");

      const topbar = el("div", "uc-topbar");
      const badges = el("div", "uc-badges");
      refs.phaseBadge = el("span", "uc-badge uc-badge--phase", "Discussion");
      refs.catBadge = el("span", "uc-badge uc-badge--cat", "Category");
      badges.append(refs.phaseBadge, refs.catBadge);

      refs.muteBtn = el("button", "uc-btn uc-btn--ghost", imposterSound.isMuted() ? "Muted" : "Sound");
      refs.muteBtn.type = "button";
      refs.muteBtn.style.padding = "5px 12px";
      refs.muteBtn.style.fontSize = "0.78rem";
      refs.muteBtn.addEventListener("click", () => {
        const isMuted = imposterSound.toggleMute();
        refs.muteBtn.textContent = isMuted ? "Muted" : "Sound";
        if (!isMuted) imposterSound.playVote();
      });

      topbar.append(badges, refs.muteBtn);

      refs.notice = el("div", "uc-notice");
      refs.notice.hidden = true;

      const wordCard = el("div", "uc-word-card");
      wordCard.append(el("span", "uc-word-label", "Your secret word"));
      refs.wordValue = el("div", "uc-word-value", "---");
      refs.toggleWordBtn = el("button", "uc-btn uc-btn--ghost", "Hide word");
      refs.toggleWordBtn.type = "button";
      refs.toggleWordBtn.style.padding = "5px 14px";
      refs.toggleWordBtn.style.fontSize = "0.8rem";
      refs.toggleWordBtn.addEventListener("click", () => {
        wordHidden = !wordHidden;
        refs.wordValue.classList.toggle("is-hidden", wordHidden);
        refs.toggleWordBtn.textContent = wordHidden ? "Show word" : "Hide word";
      });
      wordCard.append(refs.wordValue, refs.toggleWordBtn);

      refs.panel = el("div", "uc-panel");

      root.append(topbar, refs.notice, wordCard, refs.panel);
      root.addEventListener("pointerdown", () => imposterSound.unlock(), { passive: true });
      container.replaceChildren(root);

      const initial = api.getView();
      if (initial) render(initial);
    },

    update(view) {
      render(view);
    },

    unmount() {
      if (root) {
        root.remove();
        root = null;
      }
      refs = {};
      currentView = null;
    },
  };
}

export const imposterUI = createImposterUI();
