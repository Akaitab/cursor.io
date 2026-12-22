// Browser-only UI for Draw & Guess (skribbl.io-style). Pure DOM + Canvas APIs, zero innerHTML.

import { DRAW_EVENTS } from "./rules.js";
import { renderAvatarSvg } from "../../client/avatar.js";

const PALETTE = [
  "#000000", "#ffffff", "#ef4444", "#f97316", "#facc15",
  "#22c55e", "#06b6d4", "#3b82f6", "#8b5cf6", "#ec4899", "#78350f",
];

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function hexToRgb(hex) {
  const clean = String(hex || "#000000").replace("#", "");
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  const num = parseInt(clean.padEnd(6, "0").slice(0, 6), 16);
  if (!Number.isFinite(num)) return [0, 0, 0];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

// Fast iterative scanline flood fill with tolerance so anti-aliased edges stay sealed.
function floodFill(ctx, w, h, normX, normY, fillHex) {
  const sx = Math.min(Math.max(Math.round(normX * (w - 1)), 0), w - 1);
  const sy = Math.min(Math.max(Math.round(normY * (h - 1)), 0), h - 1);
  const img = ctx.getImageData(0, 0, w, h);
  const data = img.data;
  const [fr, fg, fb] = hexToRgb(fillHex);

  const startIdx = (sy * w + sx) * 4;
  const tr = data[startIdx];
  const tg = data[startIdx + 1];
  const tb = data[startIdx + 2];

  if (Math.abs(tr - fr) <= 2 && Math.abs(tg - fg) <= 2 && Math.abs(tb - fb) <= 2) {
    return;
  }

  const tolerance = 32;
  const visited = new Uint8Array(w * h);

  function matches(pixelIndex) {
    const o = pixelIndex * 4;
    return Math.abs(data[o] - tr) <= tolerance
      && Math.abs(data[o + 1] - tg) <= tolerance
      && Math.abs(data[o + 2] - tb) <= tolerance;
  }

  const stack = [sy * w + sx];
  while (stack.length > 0) {
    const p = stack.pop();
    if (visited[p] || !matches(p)) continue;

    const y = Math.floor(p / w);
    let left = p - y * w;
    let right = left;

    while (left > 0 && !visited[y * w + left - 1] && matches(y * w + left - 1)) {
      left -= 1;
    }
    while (right < w - 1 && !visited[y * w + right + 1] && matches(y * w + right + 1)) {
      right += 1;
    }

    for (let x = left; x <= right; x += 1) {
      const idx = y * w + x;
      visited[idx] = 1;
      const o = idx * 4;
      data[o] = fr;
      data[o + 1] = fg;
      data[o + 2] = fb;
      data[o + 3] = 255;

      if (y > 0) {
        const up = (y - 1) * w + x;
        if (!visited[up] && matches(up)) stack.push(up);
      }
      if (y < h - 1) {
        const down = (y + 1) * w + x;
        if (!visited[down] && matches(down)) stack.push(down);
      }
    }
  }

  ctx.putImageData(img, 0, 0);
}

function createDrawUI() {
  let root = null;
  let api = null;
  let refs = {};
  let timerId = null;
  let currentColor = "#000000";
  let currentSize = 6;
  let currentTool = "brush"; // "brush" | "eraser" | "fill"
  let isDrawing = false;
  let activePoints = [];
  let lastCanvasSeq = -1;

  function skinForPlayer(playerId) {
    const list = api && typeof api.getPlayers === "function" ? api.getPlayers() : [];
    const found = list.find((p) => p.id === playerId);
    return found ? found.skin : null;
  }

  function redrawCanvas(view) {
    const canvas = refs.canvas;
    if (!canvas || !view) return;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = view.canvasFill || "#ffffff";
    ctx.fillRect(0, 0, w, h);

    const ops = Array.isArray(view.ops) ? view.ops : [];
    for (const op of ops) {
      if (!op) continue;
      if (op.kind === "fill") {
        floodFill(ctx, w, h, op.x, op.y, op.color || "#ffffff");
        continue;
      }
      if (!Array.isArray(op.points) || op.points.length === 0) continue;
      ctx.strokeStyle = op.color || "#000000";
      ctx.fillStyle = op.color || "#000000";
      ctx.lineWidth = op.size || 4;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (op.points.length === 1) {
        ctx.beginPath();
        ctx.arc(op.points[0].x * w, op.points[0].y * h, (op.size || 4) / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(op.points[0].x * w, op.points[0].y * h);
        for (let i = 1; i < op.points.length; i += 1) {
          ctx.lineTo(op.points[i].x * w, op.points[i].y * h);
        }
        ctx.stroke();
      }
    }
  }

  function round3(n) {
    return Math.round(n * 1000) / 1000;
  }

  function getNormPoint(e) {
    const rect = refs.canvas.getBoundingClientRect();
    return {
      x: round3(Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1)),
      y: round3(Math.min(Math.max((e.clientY - rect.top) / rect.height, 0), 1)),
    };
  }

  function updateTimer() {
    const view = api ? api.getView() : null;
    if (!view || !refs.timerPill) return;
    if (!view.phaseEndsAt) {
      refs.timerPill.textContent = "--s";
      return;
    }
    const left = Math.max(0, Math.ceil((view.phaseEndsAt - Date.now()) / 1000));
    refs.timerPill.textContent = `${left}s`;
  }

  function render(view) {
    if (!root || !view) return;

    refs.drawerPill.textContent = view.phase === "finished"
      ? "Game Over"
      : `${view.drawerName} drawing`;
    refs.wordDisplay.textContent = view.wordDisplay
      ? view.wordDisplay
      : view.phase === "choosing"
        ? "Picking word..."
        : "";
    updateTimer();

    // Redraw canvas only when sequence changed
    if (view.canvasSeq !== lastCanvasSeq) {
      lastCanvasSeq = view.canvasSeq;
      redrawCanvas(view);
    }

    // Toolbar visible only when I am drawing
    refs.toolbar.hidden = !(view.isDrawer && view.phase === "drawing");
    if (refs.undoBtn) {
      refs.undoBtn.disabled = !(Array.isArray(view.ops) && view.ops.length > 0);
    }

    // Overlay for choosing / reveal / finished
    refs.overlay.replaceChildren();
    if (view.phase === "choosing") {
      refs.overlay.hidden = false;
      if (view.isDrawer && Array.isArray(view.wordChoices)) {
        refs.overlay.append(el("h3", "", "Choose a word to draw!"));
        const row = el("div", "dr-word-choices");
        for (const w of view.wordChoices) {
          const btn = el("button", "dr-choice-btn", w);
          btn.type = "button";
          btn.addEventListener("click", () => api.sendEvent(DRAW_EVENTS.CHOOSE_WORD, { word: w }));
          row.append(btn);
        }
        refs.overlay.append(row);
      } else {
        refs.overlay.append(el("h3", "", `${view.drawerName} is choosing a word...`));
      }
    } else if (view.phase === "reveal") {
      refs.overlay.hidden = false;
      refs.overlay.append(el("p", "", "The word was:"));
      refs.overlay.append(el("div", "dr-word-display", view.wordDisplay || ""));
    } else if (view.phase === "finished") {
      refs.overlay.hidden = false;
      const card = el("div", "dr-rankings-card");
      card.append(el("h3", "dr-rankings-title", "🏆 Final Rankings"));
      const list = el("div", "dr-rankings-list");
      const medals = { 1: "🥇", 2: "🥈", 3: "🥉" };
      const lobbyPts = { 1: "+3 lobby", 2: "+2 lobby", 3: "+1 lobby" };
      for (const r of view.rankings || []) {
        const row = el("div", `dr-rank-row${r.rank <= 3 ? ` is-rank-${r.rank}` : ""}`);
        row.append(el("span", "dr-rank-medal", medals[r.rank] || `#${r.rank}`));
        const av = el("span", "dr-rank-avatar");
        av.append(renderAvatarSvg(skinForPlayer(r.playerId), 34));
        row.append(av);
        row.append(el("span", "dr-rank-name", r.nickname));
        const right = el("span", "dr-rank-scores");
        right.append(el("strong", "dr-rank-pts", `${r.score} pts`));
        if (lobbyPts[r.rank]) {
          right.append(el("span", "dr-rank-lobby", lobbyPts[r.rank]));
        }
        row.append(right);
        list.append(row);
      }
      card.append(list);
      refs.overlay.append(card);
      const actions = el("div", "dr-word-choices");
      const back = el("button", "dr-tool-btn", "Back to lobby");
      back.type = "button";
      back.addEventListener("click", () => api.onBackToLobby && api.onBackToLobby());
      actions.append(back);
      if (api.isOwner()) {
        const again = el("button", "dr-choice-btn", "New round");
        again.type = "button";
        again.addEventListener("click", () => api.onStartNewRound && api.onStartNewRound());
        actions.append(again);
      }
      refs.overlay.append(actions);
    } else {
      refs.overlay.hidden = true;
    }

    // Players scoreboard
    const sorted = [...view.players].sort((a, b) => (b.score || 0) - (a.score || 0));
    const pFrag = document.createDocumentFragment();
    for (const p of sorted) {
      const row = el("div", `dr-player-row${p.hasGuessed ? " is-guessed" : ""}`);
      row.append(renderAvatarSvg(skinForPlayer(p.id), 30));
      row.append(el("span", "dr-player-name", p.nickname));
      row.append(el("strong", "", `${p.score} pts`));
      pFrag.append(row);
    }
    refs.players.replaceChildren(pFrag);

    // Guesses feed
    const gFrag = document.createDocumentFragment();
    for (const g of view.guesses || []) {
      const line = el("div", `dr-guess-line${g.correct ? " is-correct" : ""}`);
      line.textContent = g.correct ? g.text : `${g.nickname}: ${g.text}`;
      gFrag.append(line);
    }
    refs.guesses.replaceChildren(gFrag);
    refs.guesses.scrollTop = refs.guesses.scrollHeight;

    // Disable guessing if drawer, already guessed correctly, or not drawing phase
    const canGuess = view.phase === "drawing" && !view.isDrawer && !view.hasGuessed;
    refs.guessInput.disabled = !canGuess;
    refs.guessBtn.disabled = !canGuess;
    refs.guessInput.placeholder = view.isDrawer
      ? "You are drawing!"
      : view.hasGuessed
        ? "You guessed it!"
        : "Type your guess...";
  }

  return {
    mount(container, hostApi) {
      api = hostApi;
      lastCanvasSeq = -1;
      currentColor = "#000000";
      currentSize = 6;
      currentTool = "brush";

      root = el("div", "dr-root");
      const header = el("div", "dr-header");
      refs.drawerPill = el("span", "dr-pill", "Drawing");
      refs.wordDisplay = el("div", "dr-word-display", "");
      refs.timerPill = el("span", "dr-pill", "--s");
      header.append(refs.drawerPill, refs.wordDisplay, refs.timerPill);

      const layout = el("div", "dr-layout");
      const stage = el("div", "dr-stage");
      const canvasWrap = el("div", "dr-canvas-wrap");
      refs.canvas = el("canvas", "dr-canvas");
      refs.canvas.width = 800;
      refs.canvas.height = 600;
      refs.overlay = el("div", "dr-overlay");
      refs.overlay.hidden = true;
      canvasWrap.append(refs.canvas, refs.overlay);

      // Drawing toolbar (colors, brush, fill, eraser, size, undo, clear)
      refs.toolbar = el("div", "dr-toolbar");
      const colorsDiv = el("div", "dr-colors");
      const swatchBtns = [];
      for (const hex of PALETTE) {
        const sw = el("button", `dr-swatch${hex === currentColor ? " is-active" : ""}`);
        sw.type = "button";
        sw.style.background = hex;
        sw.setAttribute("aria-label", `Color ${hex}`);
        sw.addEventListener("click", () => {
          currentColor = hex;
          if (currentTool === "eraser") currentTool = "brush";
          for (const b of swatchBtns) b.classList.remove("is-active");
          sw.classList.add("is-active");
          syncToolBtns();
        });
        swatchBtns.push(sw);
        colorsDiv.append(sw);
      }

      const brushBtn = el("button", "dr-tool-btn is-active", "Brush");
      brushBtn.type = "button";
      const fillBtn = el("button", "dr-tool-btn", "Fill");
      fillBtn.type = "button";
      const eraseBtn = el("button", "dr-tool-btn", "Eraser");
      eraseBtn.type = "button";
      refs.undoBtn = el("button", "dr-tool-btn", "Undo");
      refs.undoBtn.type = "button";
      const clearBtn = el("button", "dr-tool-btn", "Clear");
      clearBtn.type = "button";
      const sizeInput = el("input", "dr-size");
      sizeInput.type = "range";
      sizeInput.min = "2";
      sizeInput.max = "30";
      sizeInput.value = String(currentSize);
      sizeInput.addEventListener("input", () => {
        currentSize = Number(sizeInput.value) || 6;
      });

      function syncToolBtns() {
        brushBtn.classList.toggle("is-active", currentTool === "brush");
        fillBtn.classList.toggle("is-active", currentTool === "fill");
        eraseBtn.classList.toggle("is-active", currentTool === "eraser");
      }

      brushBtn.addEventListener("click", () => { currentTool = "brush"; syncToolBtns(); });
      fillBtn.addEventListener("click", () => { currentTool = "fill"; syncToolBtns(); });
      eraseBtn.addEventListener("click", () => { currentTool = "eraser"; syncToolBtns(); });
      refs.undoBtn.addEventListener("click", () => api.sendEvent(DRAW_EVENTS.UNDO, {}));
      clearBtn.addEventListener("click", () => api.sendEvent(DRAW_EVENTS.CLEAR_CANVAS, {}));

      refs.toolbar.append(colorsDiv, brushBtn, fillBtn, eraseBtn, sizeInput, refs.undoBtn, clearBtn);
      stage.append(canvasWrap, refs.toolbar);

      // Canvas pointer events
      refs.canvas.addEventListener("pointerdown", (e) => {
        const view = api.getView();
        if (!view || !view.isDrawer || view.phase !== "drawing") return;
        const pt = getNormPoint(e);
        if (currentTool === "fill") {
          const ctx = refs.canvas.getContext("2d", { willReadFrequently: true });
          floodFill(ctx, refs.canvas.width, refs.canvas.height, pt.x, pt.y, currentColor);
          api.sendEvent(DRAW_EVENTS.FILL, { color: currentColor, x: pt.x, y: pt.y });
          return;
        }
        isDrawing = true;
        activePoints = [pt];
        refs.canvas.setPointerCapture(e.pointerId);
      });
      refs.canvas.addEventListener("pointermove", (e) => {
        if (!isDrawing) return;
        const pt = getNormPoint(e);
        const prev = activePoints[activePoints.length - 1];
        if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) < 0.004) return;
        activePoints.push(pt);
        // Local immediate preview
        const ctx = refs.canvas.getContext("2d");
        ctx.strokeStyle = currentTool === "eraser" ? "#ffffff" : currentColor;
        ctx.lineWidth = currentSize;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(prev.x * refs.canvas.width, prev.y * refs.canvas.height);
        ctx.lineTo(pt.x * refs.canvas.width, pt.y * refs.canvas.height);
        ctx.stroke();
        // Flush long drags as compact connected segments so WS frames stay tiny
        if (activePoints.length >= 80) {
          api.sendEvent(DRAW_EVENTS.STROKE, {
            stroke: {
              color: currentTool === "eraser" ? "#ffffff" : currentColor,
              size: currentSize,
              points: activePoints,
            },
          });
          activePoints = [pt];
        }
      });
      const finishStroke = () => {
        if (!isDrawing) return;
        isDrawing = false;
        if (activePoints.length > 0) {
          api.sendEvent(DRAW_EVENTS.STROKE, {
            stroke: {
              color: currentTool === "eraser" ? "#ffffff" : currentColor,
              size: currentSize,
              points: activePoints,
            },
          });
        }
        activePoints = [];
      };
      refs.canvas.addEventListener("pointerup", finishStroke);
      refs.canvas.addEventListener("pointercancel", finishStroke);

      // Sidebar: player scores + guesses chat
      const sidebar = el("div", "dr-sidebar");
      refs.players = el("div", "dr-players");
      refs.guesses = el("div", "dr-guesses");
      const form = el("form", "dr-guess-form");
      refs.guessInput = el("input", "dr-guess-input");
      refs.guessInput.type = "text";
      refs.guessInput.maxLength = 80;
      refs.guessInput.autocomplete = "off";
      refs.guessBtn = el("button", "dr-guess-btn", "Guess");
      refs.guessBtn.type = "submit";
      form.append(refs.guessInput, refs.guessBtn);
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const text = refs.guessInput.value.trim();
        if (!text) return;
        refs.guessInput.value = "";
        api.sendEvent(DRAW_EVENTS.GUESS, { text });
      });

      sidebar.append(refs.players, refs.guesses, form);
      layout.append(stage, sidebar);
      root.append(header, layout);
      container.replaceChildren(root);

      timerId = window.setInterval(updateTimer, 500);
      render(api.getView());
    },
    update(view) {
      render(view);
    },
    unmount() {
      if (timerId) window.clearInterval(timerId);
      timerId = null;
      if (root && root.parentNode) root.parentNode.removeChild(root);
      root = null;
      api = null;
      refs = {};
    },
  };
}

export const drawUI = createDrawUI();
