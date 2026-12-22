// Browser-only UI for Mafia. Pure DOM APIs + textContent only (never innerHTML).

import { MAFIA_EVENTS } from "./rules.js";
import { mafiaNarrator } from "./narrator.js";
import { renderAvatarSvg } from "../../client/avatar.js";

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

const ROLE_LABELS = Object.freeze({
  mafia: "Mafia",
  doctor: "Doctor",
  citizen: "Citizen",
});

function createMafiaUI() {
  let root = null;
  let api = null;
  let refs = {};
  let lastSpokenSeq = 0;
  let roleHidden = false;

  function skinForPlayer(playerId) {
    const roomPlayers = api && typeof api.getPlayers === "function" ? api.getPlayers() : [];
    const found = roomPlayers.find((r) => r.id === playerId);
    return found ? found.skin : null;
  }

  function makePlayerCard(player, metaText, opts = {}) {
    const btn = el(
      opts.clickable ? "button" : "div",
      `mf-player-card${!player.alive ? " is-dead" : ""}${opts.pickedClass ? ` ${opts.pickedClass}` : ""}`,
    );
    if (opts.clickable) {
      btn.type = "button";
      btn.disabled = Boolean(opts.disabled);
      if (opts.onClick) btn.addEventListener("click", opts.onClick);
    }
    const roleWrap = el("div", "mf-player-role-wrap");
    const avatarWrap = el("span", "mf-player-avatar");
    avatarWrap.append(renderAvatarSvg(skinForPlayer(player.id), 50));
    roleWrap.append(avatarWrap);
    if (player.role && (opts.showRole !== false)) {
      roleWrap.append(el("span", `mf-role-pill mf-role-pill--${player.role}`, ROLE_LABELS[player.role] || player.role));
    }
    const info = el("div", "mf-player-info");
    info.append(el("span", "mf-player-name", opts.label || player.nickname));
    if (metaText) info.append(el("span", "mf-player-meta", metaText));
    btn.append(roleWrap, info);
    return btn;
  }

  function makeNightScene(labelText) {
    const scene = el("div", "mf-scene mf-scene--night");
    const stars = el("div", "mf-stars");
    const positions = [
      [10, 20], [22, 55], [35, 18], [62, 24], [74, 48], [85, 15], [90, 62], [15, 75], [48, 72],
    ];
    for (let i = 0; i < positions.length; i += 1) {
      const s = el("span", "mf-star");
      s.style.left = `${positions[i][0]}%`;
      s.style.top = `${positions[i][1]}%`;
      s.style.animationDelay = `${(i * 0.25).toFixed(2)}s`;
      stars.append(s);
    }
    scene.append(stars, el("div", "mf-moon"), el("div", "mf-scene-label", labelText));
    return scene;
  }

  function makeDayScene(labelText) {
    const scene = el("div", "mf-scene mf-scene--day");
    scene.append(el("div", "mf-sun"), el("div", "mf-scene-label", labelText));
    return scene;
  }

  function maybeSpeak(view) {
    const action = view.lastAction;
    if (!action || typeof action.seq !== "number" || action.seq <= lastSpokenSeq) return;
    lastSpokenSeq = action.seq;
    if (action.narration) {
      mafiaNarrator.speak(action.narration);
    }
  }

  function renderPanel(view) {
    const panel = refs.panel;
    panel.replaceChildren();
    const youId = api.getYouId();
    const isHost = api.isOwner();

    if (view.phase === "night_sleep") {
      panel.append(makeNightScene("Everyone goes to sleep..."));
      panel.append(el("p", "mf-sub", "Close your eyes and wait for the narrator."));
      return;
    }

    if (view.phase === "mafia_sleep") {
      panel.append(makeNightScene("Mafia, go back to sleep..."));
      panel.append(el("p", "mf-sub", "Put your head back down. Doctors wake up in a moment."));
      return;
    }

    if (view.phase === "doctor_sleep") {
      panel.append(makeNightScene("Doctors, go back to sleep..."));
      panel.append(el("p", "mf-sub", "Put your head back down. Morning is coming."));
      return;
    }

    if (view.phase === "mafia_turn") {
      panel.append(el("h3", "", "Mafia Wake Up"));
      if (view.myRole === "mafia" && view.myAlive) {
        panel.append(el("p", "mf-sub", "All alive Mafia must agree on 1 player to eliminate."));
        const choices = view.mafiaChoices || {};
        const myPick = choices[youId] || null;
        const grid = el("div", "mf-grid");
        for (const p of view.players) {
          if (p.left) continue;
          const isTeammate = p.role === "mafia";
          const pickedByCount = Object.values(choices).filter((tid) => tid === p.id).length;
          const meta = !p.alive
            ? "Eliminated"
            : p.id === youId
              ? "You"
              : isTeammate
                ? "Mafia"
                : pickedByCount > 0
                  ? `${pickedByCount} Mafia picked`
                  : "Alive";
          grid.append(makePlayerCard(p, meta, {
            clickable: p.alive && !isTeammate,
            disabled: !p.alive || isTeammate,
            pickedClass: myPick === p.id ? "is-mafia-pick" : "",
            onClick: () => api.sendEvent(MAFIA_EVENTS.MAFIA_KILL, { targetId: p.id }),
          }));
        }
        panel.append(grid);
      } else {
        panel.append(makeNightScene("Everyone is asleep..."));
      }
      return;
    }

    if (view.phase === "doctor_turn") {
      panel.append(el("h3", "", "Doctors Wake Up"));
      if (view.myRole === "doctor" && view.myAlive) {
        panel.append(el("p", "mf-sub", "Choose 1 alive player to save tonight (you can save yourself)."));
        const choices = view.doctorChoices || {};
        const myPick = choices[youId] || null;
        const grid = el("div", "mf-grid");
        for (const p of view.players) {
          if (p.left) continue;
          const meta = !p.alive ? "Eliminated" : p.id === youId ? "You" : p.role === "doctor" ? "Doctor" : "Alive";
          grid.append(makePlayerCard(p, meta, {
            clickable: p.alive,
            disabled: !p.alive,
            pickedClass: myPick === p.id ? "is-picked" : "",
            onClick: () => api.sendEvent(MAFIA_EVENTS.DOCTOR_SAVE, { targetId: p.id }),
          }));
        }
        panel.append(grid);
      } else {
        panel.append(makeNightScene("Everyone is asleep..."));
      }
      return;
    }

    if (view.phase === "day_wake") {
      const outcome = view.lastNightOutcome;
      const killed = outcome && outcome.killedId
        ? view.players.find((p) => p.id === outcome.killedId)
        : null;
      const text = killed
        ? `Morning! ${killed.nickname} was eliminated tonight.`
        : "Good morning! Everyone survived the night!";
      panel.append(makeDayScene(text));
      return;
    }

    if (view.phase === "discussion") {
      panel.append(el("h3", "", `Day ${view.round} Discussion`));
      panel.append(el("p", "mf-sub", "Talk it out! When everyone is ready, the host starts voting."));
      const grid = el("div", "mf-grid");
      for (const p of view.players) {
        if (p.left) continue;
        grid.append(makePlayerCard(p, p.id === youId ? "You" : (p.alive ? "Alive" : "Eliminated")));
      }
      panel.append(grid);

      const actions = el("div", "mf-actions");
      if (isHost) {
        const startVoteBtn = el("button", "mf-btn mf-btn--danger", "Start Voting");
        startVoteBtn.type = "button";
        startVoteBtn.addEventListener("click", () => {
          api.sendEvent(MAFIA_EVENTS.START_VOTING, {});
        });
        actions.append(startVoteBtn);
      } else {
        actions.append(el("span", "mf-sub", "Waiting for host to start voting..."));
      }
      panel.append(actions);
      return;
    }

    if (view.phase === "voting") {
      panel.append(el("h3", "", "Vote Out the Mafia"));
      panel.append(el("p", "mf-sub", `Cast your vote (${view.totalVotesCast} voted). Ties or Skip = nobody eliminated.`));
      const grid = el("div", "mf-grid");
      for (const p of view.players) {
        if (p.left) continue;
        const canVote = view.myAlive && p.alive && p.id !== youId;
        const meta = !p.alive
          ? "Eliminated"
          : `${p.voteCount} vote${p.voteCount === 1 ? "" : "s"}${p.hasVoted ? " • Voted" : ""}`;
        grid.append(makePlayerCard(p, meta, {
          label: p.id === youId ? `${p.nickname} (You)` : p.nickname,
          clickable: canVote,
          disabled: !canVote,
          pickedClass: view.myVote === p.id ? "is-picked" : "",
          onClick: () => api.sendEvent(MAFIA_EVENTS.VOTE, { targetId: p.id }),
        }));
      }
      panel.append(grid);

      const actions = el("div", "mf-actions");
      if (view.myAlive) {
        const skipBtn = el("button", `mf-btn ${view.myVote === "skip" ? "mf-btn--primary" : "mf-btn--ghost"}`, `Skip Vote (${view.skipVotes})`);
        skipBtn.type = "button";
        skipBtn.addEventListener("click", () => {
          api.sendEvent(MAFIA_EVENTS.VOTE, { targetId: "skip" });
        });
        actions.append(skipBtn);
      }
      if (isHost) {
        const endBtn = el("button", "mf-btn mf-btn--danger", "End voting now");
        endBtn.type = "button";
        endBtn.addEventListener("click", () => {
          api.sendEvent(MAFIA_EVENTS.FINISH_VOTING, {});
        });
        actions.append(endBtn);
      }
      panel.append(actions);
      return;
    }

    if (view.phase === "finished") {
      const iWon = (view.winner === "mafia" && view.myRole === "mafia")
        || (view.winner === "citizens" && view.myRole !== "mafia");
      panel.append(el(
        "div",
        `mf-winner-banner ${iWon ? "mf-winner-banner--win" : "mf-winner-banner--lose"}`,
        view.winner === "mafia" ? "Mafia WINS!" : "Citizens WIN!",
      ));

      const grid = el("div", "mf-grid");
      for (const p of view.players) {
        const roleLabel = ROLE_LABELS[p.role] || "?";
        grid.append(makePlayerCard(p, `${roleLabel} • ${p.alive ? "Survived" : "Out"}`));
      }
      panel.append(grid);

      const actions = el("div", "mf-actions");
      const backBtn = el("button", "mf-btn mf-btn--ghost", "Back to lobby");
      backBtn.type = "button";
      backBtn.addEventListener("click", () => {
        if (api.onBackToLobby) api.onBackToLobby();
      });
      actions.append(backBtn);
      if (isHost) {
        const newBtn = el("button", "mf-btn mf-btn--primary", "New round");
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
    if (!root || !view) return;
    const isDay = view.phase === "day_wake" || view.phase === "discussion" || view.phase === "voting" || view.phase === "finished";
    root.classList.toggle("is-day", isDay);

    const phaseNames = {
      night_sleep: `Night ${view.round}`,
      mafia_turn: "Mafia Turn",
      mafia_sleep: "Mafia Sleeping",
      doctor_turn: "Doctors Turn",
      doctor_sleep: "Doctors Sleeping",
      day_wake: `Morning ${view.round}`,
      discussion: `Day ${view.round}`,
      voting: "Voting",
      finished: "Game Over",
    };
    refs.phaseBadge.textContent = phaseNames[view.phase] || view.phase;
    const roleLabel = ROLE_LABELS[view.myRole] || "Citizen";
    refs.roleBadge.textContent = roleHidden ? "Role: Hidden" : `Role: ${roleLabel}`;
    refs.roleBadge.className = `mf-badge${roleHidden ? "" : ` mf-role-pill mf-role-pill--${view.myRole}`}`;

    if (refs.subtitles) {
      const subText = (view.lastAction && view.lastAction.narration) ? view.lastAction.narration : "";
      if (subText) refs.subtitles.textContent = subText;
      refs.subtitles.hidden = !refs.subtitles.textContent;
    }
    maybeSpeak(view);
    renderPanel(view);
  }

  return {
    mount(container, hostApi) {
      api = hostApi;
      lastSpokenSeq = 0;
      roleHidden = false;

      root = el("div", "mf-root");
      const header = el("div", "mf-header");
      const badges = el("div", "mf-badges");
      refs.phaseBadge = el("span", "mf-badge", "Night 1");
      refs.roleBadge = el("span", "mf-badge", "Role: ?");
      badges.append(refs.phaseBadge, refs.roleBadge);

      const controls = el("div", "mf-actions");
      const hideBtn = el("button", "mf-btn mf-btn--ghost", "Hide role");
      hideBtn.type = "button";
      hideBtn.addEventListener("click", () => {
        roleHidden = !roleHidden;
        hideBtn.textContent = roleHidden ? "Show role" : "Hide role";
        render(api.getView());
      });
      const muteBtn = el("button", "mf-btn mf-btn--ghost", mafiaNarrator.isMuted() ? "Voice Off" : "Voice On");
      muteBtn.type = "button";
      muteBtn.addEventListener("click", () => {
        const muted = mafiaNarrator.toggleMute();
        muteBtn.textContent = muted ? "Voice Off" : "Voice On";
      });
      controls.append(hideBtn, muteBtn);

      header.append(badges, controls);
      refs.panel = el("div", "mf-panel");
      refs.subtitles = el("div", "mf-subtitles", "");
      root.append(header, refs.panel, refs.subtitles);
      container.replaceChildren(root);

      render(api.getView());
    },
    update(view) {
      render(view);
    },
    unmount() {
      mafiaNarrator.stop();
      if (root && root.parentNode) root.parentNode.removeChild(root);
      root = null;
      api = null;
      refs = {};
    },
  };
}

export const mafiaUI = createMafiaUI();
