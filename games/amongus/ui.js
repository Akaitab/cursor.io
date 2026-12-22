// Browser-only UI for Among Us (zero innerHTML, pure DOM creation).
// Full Milestones 2–9: smooth deadband prediction + remote velocity extrapolation,
// Dropship Lobby, Rules Laptop, Dress Area, The Skeld, 2D raycast vision, all 18 tasks,
// vents, cameras, Admin map, sabotages, meetings/voting, all 10 roles, and TEST_MODE Test Tools.

import {
  BASE_MOVE_SPEED,
  COLORS,
  HATS,
  IMPOSTOR_ROLES,
  IN_GAME_PICKABLE_ROLES,
  KILL_DISTANCES,
  LOBBY_PICKABLE_ROLES,
  OUTFITS,
  ROLE_LABELS,
  SETTING_BOUNDS,
  TEST_MODE,
} from "./config.js";
import { LOBBY_MAP, SKELD_MAP, SKELD_ROOMS } from "./skeld-map.js";
import { getActiveWallSegments, stepPosition } from "./rules.js";
import { drawCharacterPreview, drawCrewmate, drawMinimap, drawWorld } from "./renderer.js";
import { auSound } from "./sound.js";
import { renderSabotageFix, renderTaskMiniGame } from "./tasks-ui.js";

const DRESS_STORAGE_KEY = "gameroomio_amongus_dress_v1";

function svgIcon(paths, viewBox = "0 0 64 64", cls = "au-btn-svg") {
  const ns = "http://www.w3.org/2000/svg";
  const s = document.createElementNS(ns, "svg");
  s.setAttribute("viewBox", viewBox);
  s.setAttribute("class", cls);
  s.setAttribute("aria-hidden", "true");
  for (const p of paths) {
    const node = document.createElementNS(ns, p.tag || "path");
    for (const [k, v] of Object.entries(p)) {
      if (k !== "tag") node.setAttribute(k, v);
    }
    s.appendChild(node);
  }
  return s;
}

function el(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

function loadSavedDress() {
  try {
    const raw = window.localStorage.getItem(DRESS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveDress(d) {
  try {
    window.localStorage.setItem(DRESS_STORAGE_KEY, JSON.stringify(d));
  } catch {
    // ignore
  }
}

function activeMapFor(state) {
  return state && state.phase !== "lobby" ? SKELD_MAP : LOBBY_MAP;
}

const BLUEPRINT_ROOMS = {
  cafeteria:      { label: "Cafeteria",      x: 53.5, y: 23.0 },
  upper_engine:   { label: "Upper Engine",   x: 15.0, y: 24.0 },
  lower_engine:   { label: "Lower Engine",   x: 15.0, y: 74.0 },
  reactor:        { label: "Reactor",        x: 5.5,  y: 48.0 },
  security:       { label: "Security",       x: 24.5, y: 47.0 },
  medbay:         { label: "MedBay",         x: 35.5, y: 40.5 },
  electrical:     { label: "Electrical",     x: 36.0, y: 66.5 },
  storage:        { label: "Storage",        x: 50.5, y: 80.5 },
  admin:          { label: "Admin",          x: 65.5, y: 61.5 },
  o2:             { label: "O2",             x: 69.5, y: 41.5 },
  weapons:        { label: "Weapons",        x: 76.5, y: 21.0 },
  navigation:     { label: "Navigation",     x: 94.5, y: 46.0 },
  shields:        { label: "Shields",        x: 76.5, y: 78.0 },
  communications: { label: "Comms",          x: 64.5, y: 90.0 },
};

function worldToBlueprintPct(wx, wy) {
  // Find nearest room in SKELD_MAP and map offset smoothly to blueprint coords
  let bestRoom = null;
  let bestDist = Infinity;
  for (const r of SKELD_MAP.rooms) {
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const inside = wx >= r.x && wx <= r.x + r.w && wy >= r.y && wy <= r.y + r.h;
    const d = inside ? 0 : Math.hypot(wx - cx, wy - cy);
    if (d < bestDist) { bestDist = d; bestRoom = r; }
  }
  if (bestRoom && BLUEPRINT_ROOMS[bestRoom.id]) {
    const bp = BLUEPRINT_ROOMS[bestRoom.id];
    const cx = bestRoom.x + bestRoom.w / 2;
    const cy = bestRoom.y + bestRoom.h / 2;
    const ox = Math.max(-1, Math.min(1, (wx - cx) / Math.max(1, bestRoom.w * 0.6))) * 3.5;
    const oy = Math.max(-1, Math.min(1, (wy - cy) / Math.max(1, bestRoom.h * 0.6))) * 3.5;
    return { x: bp.x + ox, y: bp.y + oy };
  }
  return { x: (wx / SKELD_MAP.width) * 100, y: (wy / SKELD_MAP.height) * 100 };
}

export const amongUsUI = {
  _root: null,
  _canvas: null,
  _ctx: null,
  _api: null,
  _state: null,
  _rafId: null,
  _lastFrameAt: 0,
  _animT: 0,
  _keys: new Set(),
  _joyVec: [0, 0],
  _lastSentInput: [0, 0],
  _lastInputSentAt: 0,
  _predPos: new Map(), // id -> { x, y, vx, vy, facing, moving }
  _openModal: null, // null | "settings" | "dress" | "task" | "sab_fix" | "sab_pick" | "cams" | "admin" | "map" | "vitals" | "ability" | "meeting"
  _modalPayload: null,
  _settingsTab: "game",
  _testDrawerOpen: false,
  _appliedSavedDress: false,
  _lastPhase: null,
  _ejectRafId: null,
  _ejectStartAt: 0,
  _ejectKey: null,
  _introTimer: null,
  _introOverlay: null,
  _nextStepAt: 0,
  _refs: {},

  mount(container, api) {
    this.unmount();
    this._api = api;
    this._appliedSavedDress = false;
    this._lastPhase = null;
    if (typeof document !== "undefined" && document.body) {
      document.body.classList.add("au-active");
    }

    const root = el("div", "au-root");
    const canvas = el("canvas", "au-canvas");
    root.appendChild(canvas);

    // Top HUD
    const hudTop = el("div", "au-hud-top");
    const leftGroup = el("div", "au-hud-group");
    const phasePill = el("span", "au-pill", "Dropship Lobby");
    const taskbarWrap = el("div", "au-taskbar-wrap au-hidden");
    const taskbarFill = el("div", "au-taskbar-fill");
    const taskbarLabel = el("span", "au-taskbar-label", "TASKS");
    taskbarWrap.append(taskbarFill, taskbarLabel);
    leftGroup.append(phasePill, taskbarWrap);

    const rightGroup = el("div", "au-hud-group");
    let testPickerWrap = null;
    let roleSelect = null;
    if (TEST_MODE) {
      testPickerWrap = el("label", "au-test-picker");
      testPickerWrap.appendChild(el("span", "", "TEST Role:"));
      roleSelect = el("select", "au-test-select");
      for (const r of LOBBY_PICKABLE_ROLES) {
        const o = el("option", "", ROLE_LABELS[r] || r);
        o.value = r;
        roleSelect.appendChild(o);
      }
      roleSelect.addEventListener("change", () => this._send("pick_role", { role: roleSelect.value }));
      testPickerWrap.appendChild(roleSelect);
      rightGroup.appendChild(testPickerWrap);
    }

    const rulesBtn = el("button", "au-btn", "Rules");
    rulesBtn.type = "button";
    rulesBtn.addEventListener("click", () => this._toggleModal("settings"));

    const dressBtn = el("button", "au-btn", "Customize");
    dressBtn.type = "button";
    dressBtn.addEventListener("click", () => this._toggleModal("dress"));

    const mapBtn = el("button", "au-btn au-map-icon-btn au-hidden");
    mapBtn.type = "button";
    mapBtn.title = "Map (M)";
    mapBtn.appendChild(svgIcon([
      { d: "M8 14 L24 8 L40 16 L56 10 L56 48 L40 54 L24 46 L8 52 Z", fill: "#e2e8f0", stroke: "#0f172a", "stroke-width": "3.5", "stroke-linejoin": "round" },
      { d: "M24 8 L24 46", stroke: "#475569", "stroke-width": "3" },
      { d: "M40 16 L40 54", stroke: "#475569", "stroke-width": "3" },
      { tag: "circle", cx: "32", cy: "30", r: "4", fill: "#ef4444" },
    ], "0 0 64 64", "au-map-svg"));
    mapBtn.addEventListener("click", () => this._toggleModal("map"));

    const testToggleBtn = TEST_MODE ? el("button", "au-btn au-btn-warn au-hidden", "Test Tools") : null;
    if (testToggleBtn) {
      testToggleBtn.type = "button";
      testToggleBtn.addEventListener("click", () => {
        this._testDrawerOpen = !this._testDrawerOpen;
        this._refs.testDrawer.classList.toggle("au-hidden", !this._testDrawerOpen);
      });
    }

    const startBtn = el("button", "au-btn au-btn-primary", "Start Game");
    startBtn.type = "button";
    startBtn.addEventListener("click", () => this._send("start_match", {}));

    const returnLobbyBtn = el("button", "au-btn au-btn-danger au-hidden", "Return to lobby");
    returnLobbyBtn.type = "button";
    returnLobbyBtn.addEventListener("click", () => this._send("return_lobby", {}));

    rightGroup.append(rulesBtn, dressBtn, mapBtn);
    if (testToggleBtn) rightGroup.appendChild(testToggleBtn);
    rightGroup.append(startBtn, returnLobbyBtn);
    hudTop.append(leftGroup, rightGroup);
    root.appendChild(hudTop);

    // Floating Task List + Sabotage Banner
    const taskList = el("div", "au-tasklist au-hidden");
    const sabBanner = el("div", "au-sab-banner au-hidden");
    root.append(taskList, sabBanner);

    // Collapsible TEST_MODE drawer
    const testDrawer = el("div", "au-test-drawer au-hidden");
    if (TEST_MODE) this._buildTestDrawer(testDrawer);
    root.appendChild(testDrawer);

    // Vent hop bar
    const ventBar = el("div", "au-vent-bar au-hidden");
    root.appendChild(ventBar);

    // Bottom HUD: virtual joystick + action buttons
    const hudBottom = el("div", "au-hud-bottom");
    const joystick = el("div", "au-joystick");
    const knob = el("div", "au-joystick-knob");
    joystick.appendChild(knob);
    this._bindJoystick(joystick, knob);

    const actionBtns = el("div", "au-action-btns");
    const mkBtn = (label, cls, fn) => {
      const b = el("button", `au-btn au-act-btn ${cls || ""}`, label);
      b.type = "button";
      b.addEventListener("click", fn);
      return b;
    };
    const abilityBtn = mkBtn("ABILITY", "au-btn-accent au-hidden", () => this._onAbility());
    const appearBtn = mkBtn("APPEAR", "au-btn-accent au-hidden", () => (auSound.puff(), this._send("ability_vanish", { mode: "appear" })));
    const sabBtn = mkBtn("SABOTAGE", "au-btn-warn au-hidden", () => this._toggleModal("sab_pick"));
    const ventBtn = mkBtn("VENT", "au-hidden", () => this._onVent());
    const killBtn = el("button", "au-icon-act au-kill-act au-hidden");
    killBtn.type = "button";
    killBtn.addEventListener("click", () => this._onKill());
    killBtn.appendChild(svgIcon([
      { d: "M32 10 C18 10 12 20 12 31 C12 39 17 44 21 46 L21 53 L43 53 L43 46 C47 44 52 39 52 31 C52 20 46 10 32 10 Z", fill: "#ef4444", stroke: "#090d14", "stroke-width": "4", "stroke-linejoin": "round" },
      { tag: "circle", cx: "24", cy: "31", r: "5.2", fill: "#090d14" },
      { tag: "circle", cx: "40", cy: "31", r: "5.2", fill: "#090d14" },
      { d: "M29 41 L32 36 L35 41 Z", fill: "#090d14" },
      { d: "M27 47 V53 M32 47 V53 M37 47 V53", stroke: "#090d14", "stroke-width": "3" },
    ]));
    const killLabel = el("span", "au-icon-act-label", "KILL");
    killBtn.appendChild(killLabel);
    const reportBtn = el("button", "au-icon-act au-report-act au-hidden");
    reportBtn.type = "button";
    reportBtn.addEventListener("click", () => this._onReport());
    reportBtn.appendChild(svgIcon([
      { d: "M12 26 L24 26 L46 12 L46 50 L24 36 L12 36 Z", fill: "#ef4444", stroke: "#090d14", "stroke-width": "4", "stroke-linejoin": "round" },
      { d: "M18 36 L22 50 L15 51 L12 36 Z", fill: "#b91c1c", stroke: "#090d14", "stroke-width": "3.5", "stroke-linejoin": "round" },
      { d: "M51 22 L58 18 M52 31 L60 31 M51 40 L58 44", stroke: "#fef08a", "stroke-width": "3.5", "stroke-linecap": "round" },
    ]));
    const reportLabel = el("span", "au-icon-act-label", "REPORT");
    reportBtn.appendChild(reportLabel);

    const useBtn = el("button", "au-icon-act au-use-act");
    useBtn.type = "button";
    useBtn.addEventListener("click", () => this._tryInteract());
    useBtn.appendChild(svgIcon([
      { tag: "circle", cx: "32", cy: "32", r: "14", fill: "#38bdf8", stroke: "#090d14", "stroke-width": "4" },
      { tag: "circle", cx: "32", cy: "32", r: "6", fill: "#0f172a" },
      { d: "M28 8 H36 V16 H28 Z M28 48 H36 V56 H28 Z M8 28 H16 V36 H8 Z M48 28 H56 V36 H48 Z", fill: "#38bdf8", stroke: "#090d14", "stroke-width": "3.5", "stroke-linejoin": "round" },
      { d: "M15 15 L21 21 M43 43 L49 49 M49 15 L43 21 M21 43 L15 49", stroke: "#38bdf8", "stroke-width": "8", "stroke-linecap": "round" },
      { d: "M15 15 L21 21 M43 43 L49 49 M49 15 L43 21 M21 43 L15 49", stroke: "#090d14", "stroke-width": "2.2", "stroke-linecap": "round" },
    ]));
    const useLabel = el("span", "au-icon-act-label", "USE");
    useBtn.appendChild(useLabel);
    useBtn.disabled = true;

    actionBtns.append(appearBtn, abilityBtn, sabBtn, ventBtn, killBtn, reportBtn, useBtn);
    hudBottom.append(joystick, actionBtns);
    root.appendChild(hudBottom);

    const modalBackdrop = el("div", "au-modal-backdrop au-hidden");
    modalBackdrop.addEventListener("click", (e) => {
      if (e.target === modalBackdrop && this._openModal !== "meeting") this._closeModal();
    });
    root.appendChild(modalBackdrop);

    container.appendChild(root);

    this._root = root;
    this._canvas = canvas;
    this._ctx = canvas.getContext("2d");
    this._refs = {
      phasePill, taskbarWrap, taskbarFill, taskbarLabel,
      testPickerWrap, roleSelect, rulesBtn, dressBtn, mapBtn,
      testToggleBtn, startBtn, returnLobbyBtn,
      taskList, sabBanner, testDrawer, ventBar,
      appearBtn, abilityBtn, sabBtn, ventBtn, killBtn, reportBtn, useBtn,
      modalBackdrop,
    };

    this._resizeCanvas();
    this._resizeHandler = () => this._resizeCanvas();
    window.addEventListener("resize", this._resizeHandler);

    this._keyDownHandler = (e) => {
      if (e.target && ["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)) return;
      const k = e.key.toLowerCase();
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d"].includes(k)) {
        this._keys.add(k);
        if (k.startsWith("arrow")) e.preventDefault();
      } else if (e.code === "Space" || k === " ") {
        e.preventDefault();
        this._trySpaceUse();
      } else if (k === "e") this._tryInteract();
      else if (k === "r") this._onReport();
      else if (k === "q") this._onKill();
      else if (k === "m" && this._state && this._state.phase === "playing") this._toggleModal("map");
      else if (k === "escape" && this._openModal && this._openModal !== "meeting") this._closeModal();
    };
    this._keyUpHandler = (e) => this._keys.delete(e.key.toLowerCase());
    window.addEventListener("keydown", this._keyDownHandler);
    window.addEventListener("keyup", this._keyUpHandler);

    const view = api && typeof api.getView === "function" ? api.getView() : null;
    if (view && view.game && view.game.state) this.update(view.game.state);

    this._lastFrameAt = performance.now();
    const loop = (ts) => {
      this._onFrame(ts);
      this._rafId = window.requestAnimationFrame(loop);
    };
    this._rafId = window.requestAnimationFrame(loop);
  },

  update(state) {
    if (!state || !this._root) return;
    const prevPhase = this._lastPhase;
    this._lastPhase = state.phase;
    this._state = state;

    const phaseChanged = prevPhase && prevPhase !== state.phase;

    // Seed / smooth-reconcile positions (prevents jitter & rubber-banding!)
    for (const p of state.players) {
      if (p.x === null || p.y === null) continue;
      const existing = this._predPos.get(p.id);
      if (!existing || phaseChanged) {
        this._predPos.set(p.id, {
          x: p.x,
          y: p.y,
          targetX: p.x,
          targetY: p.y,
          vx: p.vx || 0,
          vy: p.vy || 0,
          facing: p.facing,
          moving: p.moving,
        });
      } else if (p.id === state.youId) {
        const dist = Math.hypot(p.x - existing.x, p.y - existing.y);
        // Only hard-snap on teleport/spawn mismatch (> 140px).
        // Gentle nudge above 45px keeps local prediction silky smooth.
        if (dist > 140) {
          existing.x = p.x;
          existing.y = p.y;
        } else if (dist > 45) {
          existing.x += (p.x - existing.x) * 0.08;
          existing.y += (p.y - existing.y) * 0.08;
        }
      } else {
        existing.targetX = p.x;
        existing.targetY = p.y;
        existing.vx = p.vx || 0;
        existing.vy = p.vy || 0;
        existing.facing = p.facing;
        existing.moving = p.moving;
      }
    }

    // Trigger classic SHHHHH! -> Role Reveal intro when match starts
    if (prevPhase === "lobby" && state.phase === "playing") {
      this._showRoleIntro(state);
    } else if (state.phase !== "playing" && this._introOverlay) {
      this._hideRoleIntro();
    }

    // Apply saved dress once on lobby entry
    if (!this._appliedSavedDress && state.phase === "lobby") {
      this._appliedSavedDress = true;
      const saved = loadSavedDress();
      if (saved) {
        const patch = {};
        const taken = state.players.some((o) => o.id !== state.youId && o.color === saved.color);
        if (saved.color && !taken && COLORS.some((c) => c.id === saved.color)) patch.color = saved.color;
        if (saved.hat && HATS.some((h) => h.id === saved.hat)) patch.hat = saved.hat;
        if (saved.outfit && OUTFITS.some((o) => o.id === saved.outfit)) patch.outfit = saved.outfit;
        if (Object.keys(patch).length > 0) this._send("set_dress", patch);
      }
    }

    const isHost = state.ownerId === state.youId;
    const isLobby = state.phase === "lobby";
    const isMeeting = state.phase.startsWith("meeting_");
    const you = state.players.find((p) => p.id === state.youId);
    const myRole = (you && you.role) || "crewmate";
    const isImp = IMPOSTOR_ROLES.includes(myRole);

    if (isLobby) {
      this._refs.phasePill.textContent = `Dropship Lobby (${state.players.length}/16)`;
      this._refs.phasePill.className = "au-pill";
      this._refs.taskbarWrap.classList.add("au-hidden");
      this._refs.taskList.classList.add("au-hidden");
      this._refs.rulesBtn.classList.remove("au-hidden");
      this._refs.dressBtn.classList.remove("au-hidden");
      this._refs.mapBtn.classList.add("au-hidden");
      this._refs.startBtn.classList.toggle("au-hidden", !isHost);
      this._refs.startBtn.disabled = !isHost || state.players.length < 2;
      this._refs.returnLobbyBtn.classList.add("au-hidden");
      if (this._refs.testToggleBtn) this._refs.testToggleBtn.classList.add("au-hidden");
      this._refs.testDrawer.classList.add("au-hidden");
      if (this._refs.testPickerWrap) {
        this._refs.testPickerWrap.classList.remove("au-hidden");
        if (you && you.pickedRole && this._refs.roleSelect.value !== you.pickedRole) {
          this._refs.roleSelect.value = you.pickedRole;
        }
      }
    } else {
      this._refs.phasePill.textContent = `${ROLE_LABELS[myRole] || myRole}${you && !you.alive ? " (Ghost)" : ""}`;
      this._refs.phasePill.className = isImp ? "au-pill au-pill-role-imp" : "au-pill au-pill-role-crew";
      this._refs.rulesBtn.classList.add("au-hidden");
      this._refs.dressBtn.classList.add("au-hidden");
      this._refs.mapBtn.classList.remove("au-hidden");
      this._refs.startBtn.classList.add("au-hidden");
      this._refs.returnLobbyBtn.classList.toggle("au-hidden", !isHost);
      if (this._refs.testPickerWrap) this._refs.testPickerWrap.classList.add("au-hidden");
      if (this._refs.testToggleBtn) this._refs.testToggleBtn.classList.remove("au-hidden");

      // Task bar
      if (state.taskProgress) {
        this._refs.taskbarWrap.classList.remove("au-hidden");
        const pct = Math.round(state.taskProgress.ratio * 100);
        this._refs.taskbarFill.style.width = `${pct}%`;
        this._refs.taskbarLabel.textContent = `TASKS ${pct}%`;
      } else {
        this._refs.taskbarWrap.classList.add("au-hidden");
      }

      // Floating task list
      this._renderTaskList(state, isImp);
    }

    // Sabotage or system banner
    if (state.sabotage) {
      const rem = state.sabotage.endsAt > 0 ? ` (${Math.ceil(state.sabotage.remainMs / 1000)}s)` : "";
      this._refs.sabBanner.textContent = `SABOTAGE: ${state.sabotage.type.toUpperCase()}${rem}`;
      this._refs.sabBanner.classList.remove("au-hidden");
    } else if (state.bannerText) {
      this._refs.sabBanner.textContent = state.bannerText;
      this._refs.sabBanner.classList.remove("au-hidden");
    } else {
      this._refs.sabBanner.classList.add("au-hidden");
    }

    // Meeting auto-open / auto-close
    if (isMeeting && state.meeting) {
      if (this._openModal !== "meeting") auSound.meeting();
      this._openModal = "meeting";
      this._refs.modalBackdrop.classList.remove("au-hidden");
      this._renderMeetingModal();
    } else if (this._openModal === "meeting") {
      this._closeModal();
    } else if (this._openModal === "settings") {
      this._renderSettingsModal();
    } else if (this._openModal === "dress") {
      this._renderDressModal();
    } else if (this._openModal === "admin") {
      this._renderAdminModal();
    } else if (this._openModal === "vitals") {
      this._renderVitalsModal();
    }

    // Vent hop bar
    this._renderVentBar(you);
  },

  unmount() {
    if (this._rafId) window.cancelAnimationFrame(this._rafId);
    this._rafId = null;
    if (this._ejectRafId) window.cancelAnimationFrame(this._ejectRafId);
    this._ejectRafId = null;
    this._ejectKey = null;
    if (typeof document !== "undefined" && document.body) {
      document.body.classList.remove("au-active");
    }
    if (this._keyDownHandler) window.removeEventListener("keydown", this._keyDownHandler);
    if (this._keyUpHandler) window.removeEventListener("keyup", this._keyUpHandler);
    if (this._resizeHandler) window.removeEventListener("resize", this._resizeHandler);
    this._keys.clear();
    this._joyVec = [0, 0];
    this._predPos.clear();
    this._openModal = null;
    this._hideRoleIntro();
    if (this._root && this._root.parentNode) this._root.parentNode.removeChild(this._root);
    this._root = null;
  },

  _send(name, data) {
    if (this._api && typeof this._api.sendEvent === "function") {
      this._api.sendEvent(name, data);
    }
  },

  _resizeCanvas() {
    if (!this._canvas || !this._root) return;
    const r = this._root.getBoundingClientRect();
    const w = Math.max(320, Math.floor(r.width));
    const h = Math.max(300, Math.floor(r.height));
    if (this._canvas.width !== w || this._canvas.height !== h) {
      this._canvas.width = w;
      this._canvas.height = h;
    }
  },

  _bindJoystick(joystick, knob) {
    let activeId = null;
    const maxR = 36;
    const update = (cx, cy) => {
      const r = joystick.getBoundingClientRect();
      let dx = cx - (r.left + r.width / 2);
      let dy = cy - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy);
      if (d > maxR) { dx = (dx / d) * maxR; dy = (dy / d) * maxR; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this._joyVec = [dx / maxR, dy / maxR];
    };
    const reset = () => { activeId = null; knob.style.transform = "translate(0px,0px)"; this._joyVec = [0, 0]; };
    joystick.addEventListener("pointerdown", (e) => { activeId = e.pointerId; joystick.setPointerCapture(e.pointerId); update(e.clientX, e.clientY); });
    joystick.addEventListener("pointermove", (e) => { if (e.pointerId === activeId) update(e.clientX, e.clientY); });
    joystick.addEventListener("pointerup", reset);
    joystick.addEventListener("pointercancel", reset);
  },

  _currentInput() {
    if (this._openModal && this._openModal !== "map") return [0, 0];
    let dx = this._joyVec[0];
    let dy = this._joyVec[1];
    if (this._keys.has("a") || this._keys.has("arrowleft")) dx -= 1;
    if (this._keys.has("d") || this._keys.has("arrowright")) dx += 1;
    if (this._keys.has("w") || this._keys.has("arrowup")) dy -= 1;
    if (this._keys.has("s") || this._keys.has("arrowdown")) dy += 1;
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    return [Math.round(dx * 100) / 100, Math.round(dy * 100) / 100];
  },

  _onFrame(ts) {
    const dt = Math.min(0.05, Math.max(0.001, (ts - this._lastFrameAt) / 1000));
    this._lastFrameAt = ts;
    this._animT += dt;
    if (!this._state || !this._ctx || !this._canvas) return;

    const state = this._state;
    const map = activeMapFor(state);
    const you = state.players.find((p) => p.id === state.youId);
    const [dx, dy] = this._currentInput();
    const isMoving = Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01;
    const canMove = (state.phase === "lobby" || state.phase === "playing") && (!you || (!you.ventId && !you.watchingCams));

    // Send input only when changed (or light 250ms heartbeat while moving)
    const changed = Math.abs(dx - this._lastSentInput[0]) > 0.05 || Math.abs(dy - this._lastSentInput[1]) > 0.05;
    if (canMove && (changed || (isMoving && ts - this._lastInputSentAt > 250))) {
      this._lastSentInput = [dx, dy];
      this._lastInputSentAt = ts;
      this._send("in", [dx, dy]);
    }

    const closedDoors = state.closedDoorIds
      ? (map.doors || []).filter((d) => state.closedDoorIds.includes(d.id))
      : [];
    const activeSegments = state.phase === "playing" ? getActiveWallSegments(map, closedDoors) : [];
    const speedPx = BASE_MOVE_SPEED * (state.settings.playerSpeed || 1.25);

    const renderPlayers = state.players.map((p) => {
      if (p.x === null || p.y === null) return p;
      let pos = this._predPos.get(p.id);
      if (!pos) {
        pos = { x: p.x, y: p.y, targetX: p.x, targetY: p.y, vx: 0, vy: 0, facing: p.facing, moving: p.moving };
        this._predPos.set(p.id, pos);
      }

      if (p.id === state.youId) {
        if (canMove && isMoving) {
          const step = stepPosition(pos.x, pos.y, dx, dy, speedPx, dt, map, Boolean((TEST_MODE && p.noclip) || !p.alive), closedDoors);
          pos.x = step.x;
          pos.y = step.y;
          pos.facing = dx < -0.05 ? -1 : dx > 0.05 ? 1 : pos.facing;
          pos.moving = true;
          if (p.alive && !p.ventId && ts >= this._nextStepAt) {
            auSound.footstep();
            this._nextStepAt = ts + 270;
          }
        } else {
          pos.moving = false;
        }
      } else {
        // Smooth exponential interpolation without overshoot jitter
        const tx = pos.targetX ?? p.x;
        const ty = pos.targetY ?? p.y;
        const alpha = 1 - Math.exp(-12 * Math.min(dt, 0.05));
        pos.x += (tx - pos.x) * alpha;
        pos.y += (ty - pos.y) * alpha;
        pos.facing = p.facing;
        pos.moving = p.moving;
      }
      return { ...p, x: pos.x, y: pos.y, facing: pos.facing, moving: pos.moving };
    });

    const selfPos = this._predPos.get(state.youId) || { x: map.width / 2, y: map.height / 2 };
    const near = this._findNearestInteractable(map, state, you, selfPos);
    this._updateActionButtons(state, you, selfPos, near);

    const frameNow = Date.now();
    drawWorld(this._ctx, this._canvas, map, state, renderPlayers, selfPos, this._animT, {
      highlightId: near ? near.id : null,
      activeSegments,
      now: frameNow,
      zoom: (() => {
        const diag = Math.hypot(this._canvas.width, this._canvas.height);
        const refDiag = state.phase === "playing" && map.id === "skeld"
          ? Math.hypot(860, 560)
          : Math.hypot(1120, 720);
        return Math.min(3.0, Math.max(0.55, diag / refDiag));
      })(),
    });

    // Keep open Security Cameras feeds truly LIVE with moving players!
    if (this._openModal === "cams" && this._camFeeds && !(state.sabotage && state.sabotage.type === "comms")) {
      for (const f of this._camFeeds) {
        if (!f.cv.isConnected) continue;
        drawWorld(f.ctx, f.cv, SKELD_MAP, state, renderPlayers, { x: f.cam.x, y: f.cam.y }, this._animT, { now: frameNow, zoom: 0.56 });
      }
    }
  },

  _findNearestInteractable(map, state, you, selfPos) {
    if (!you) return null;
    let best = null;
    let bestD = Infinity;
    const consider = (item, distLimit, kind) => {
      const d = Math.hypot(item.x - selfPos.x, item.y - selfPos.y);
      if (d <= distLimit && d < bestD) { best = { ...item, interactKind: kind }; bestD = d; }
    };
    if (state.phase === "lobby") {
      for (const st of map.stations) consider(st, st.radius, "station");
      return best;
    }
    if (state.phase !== "playing") return null;

    // Tasks assigned to viewer (Impostors cannot open or do tasks; Fake Tasks list stays in HUD)
    const isImp = IMPOSTOR_ROLES.includes(you.role);
    if (!isImp) {
      const pendingById = new Map((state.tasks || []).filter((t) => !t.done).map((t) => [t.id, t]));
      for (const t of map.tasks || []) {
        const assigned = pendingById.get(t.id);
        if (!assigned) continue;
        if (t.id === "clean_vent" && assigned.ventId) {
          const vDef = SKELD_MAP.vents.find((v) => v.id === assigned.ventId);
          if (vDef) {
            consider({ ...t, x: vDef.x, y: vDef.y, ventId: vDef.id }, 76, "task");
            continue;
          }
        }
        consider(t, 76, "task");
      }
    }
    // Stations (emergency, cams, admin, sabotage fix)
    for (const st of map.stations || []) {
      const isSab =
        state.sabotage &&
        ((st.type === "fix_lights" && state.sabotage.type === "lights") ||
          (st.type === "fix_comms" && state.sabotage.type === "comms") ||
          (st.type === "fix_reactor" && state.sabotage.type === "reactor") ||
          (st.type === "fix_o2" && state.sabotage.type === "o2"));
      if (isSab || st.type === "emergency" || st.type === "cameras" || st.type === "admin") {
        consider(st, st.radius, "station");
      }
    }
    return best;
  },

  _updateActionButtons(state, you, selfPos, near) {
    const isPlaying = state.phase === "playing";
    const myRole = (you && you.role) || "crewmate";
    const isImp = IMPOSTOR_ROLES.includes(myRole);

    this._refs.useBtn.disabled = !near;
    const _ul = this._refs.useBtn.querySelector(".au-icon-act-label");
    if (_ul) _ul.textContent = near ? (near.label || near.title || "USE").toUpperCase() : "USE";

    this._refs.killBtn.classList.toggle("au-hidden", !(isPlaying && isImp && you && you.alive));
    this._refs.sabBtn.classList.toggle("au-hidden", !(isPlaying && isImp));
    this._refs.ventBtn.classList.toggle("au-hidden", !(isPlaying && you && you.alive && (isImp || myRole === "engineer")));
    this._refs.reportBtn.classList.toggle("au-hidden", !(isPlaying && you && you.alive));

    const isPhantomVanished = myRole === "phantom" && Boolean(you && you.invisible);
    const hasAbility = isPlaying && you && ["scientist", "tracker", "guardian_angel", "shapeshifter", "phantom"].includes(myRole);
    this._refs.abilityBtn.classList.toggle("au-hidden", !hasAbility);
    this._refs.appearBtn.classList.toggle("au-hidden", !(isPlaying && isPhantomVanished));

    if (isPlaying && you) {
      // Kill range check + cooldown label (Phantom cannot kill while invisible)
      const killRange = KILL_DISTANCES[state.settings.killDistance] || 92;
      const hasTarget = state.players.some(
        (p) => p.alive && p.id !== you.id && !p.isImpostorTeam && p.x !== null && Math.hypot(p.x - selfPos.x, p.y - selfPos.y) <= killRange + 14,
      );
      const kcd = Math.ceil((you.killCdMs || 0) / 1000);
      this._refs.killBtn.disabled = kcd > 0 || !hasTarget || Boolean(you.ventId) || isPhantomVanished;
      const _kl = this._refs.killBtn.querySelector(".au-icon-act-label");
      if (_kl) _kl.textContent = kcd > 0 ? `KILL (${kcd}s)` : "KILL";

      // Report check
      const hasBody = (state.bodies || []).some((b) => Math.hypot(b.x - selfPos.x, b.y - selfPos.y) <= 115);
      this._refs.reportBtn.disabled = !hasBody;

      // Vent check (blocked if player has unfinished Clean Vent on that vent)
      const cleanVentTask = (state.tasks || []).find((t) => t.id === "clean_vent" && !t.done && t.ventId);
      const nearVentObj = SKELD_MAP.vents.find((v) => Math.hypot(v.x - selfPos.x, v.y - selfPos.y) <= 72);
      const ventBlocked = Boolean(nearVentObj && cleanVentTask && cleanVentTask.ventId === nearVentObj.id);
      const vcd = Math.ceil((you.ventCdMs || 0) / 1000);
      this._refs.ventBtn.disabled = !you.ventId && (!nearVentObj || vcd > 0 || ventBlocked);
      this._refs.ventBtn.textContent = you.ventId ? "EXIT VENT" : vcd > 0 ? `VENT (${vcd}s)` : "VENT";

      // Ability label & Phantom VANISH cooldown
      const labels = { scientist: "VITALS", tracker: "TRACK", guardian_angel: "SHIELD", shapeshifter: "SHIFT", phantom: "VANISH" };
      if (myRole === "phantom") {
        const vanCd = Math.ceil((you.vanishCdMs || 0) / 1000);
        this._refs.abilityBtn.disabled = isPhantomVanished || vanCd > 0;
        this._refs.abilityBtn.textContent = vanCd > 0 && !isPhantomVanished ? `VANISH (${vanCd}s)` : "VANISH";
      } else if (myRole === "shapeshifter") {
        const shCd = Math.ceil((you.shiftCdMs || 0) / 1000);
        const shifted = Boolean(you.isShifted);
        this._refs.abilityBtn.disabled = !shifted && shCd > 0;
        this._refs.abilityBtn.textContent = shifted ? "UNSHIFT" : shCd > 0 ? `SHIFT (${shCd}s)` : "SHIFT";
      } else {
        this._refs.abilityBtn.disabled = false;
        this._refs.abilityBtn.textContent = labels[myRole] || "ABILITY";
      }
    }
  },

  _tryInteract() {
    if (!this._state || !this._refs.useBtn || this._refs.useBtn.disabled) return;
    const map = activeMapFor(this._state);
    const you = this._state.players.find((p) => p.id === this._state.youId);
    const selfPos = this._predPos.get(this._state.youId);
    if (!you || !selfPos) return;
    const near = this._findNearestInteractable(map, this._state, you, selfPos);
    if (!near) return;

    if (near.interactKind === "task") {
      if (IMPOSTOR_ROLES.includes(you.role)) return;
      auSound.use();
      this._send("task_start", { taskId: near.id });
      this._openModal = "task";
      this._modalPayload = near;
      this._refs.modalBackdrop.classList.remove("au-hidden");
      renderTaskMiniGame(
        this._refs.modalBackdrop,
        near,
        (taskId) => { auSound.taskDone(); this._send("task_complete", { taskId }); this._closeModal(true); },
        () => this._closeModal(),
        { color: you.color, hat: you.hat, outfit: you.outfit, name: you.name },
      );
      return;
    }

    auSound.use();
    if (near.type === "rules_laptop") this._toggleModal("settings");
    else if (near.type === "dress_area") this._toggleModal("dress");
    else if (near.type === "emergency") this._toggleModal("emergency_confirm");
    else if (near.type === "cameras") { this._send("watch_cams", { active: true }); this._toggleModal("cams"); }
    else if (near.type === "admin") { this._send("watch_admin", { active: true }); this._toggleModal("admin"); }
    else if (near.type && near.type.startsWith("fix_") && this._state.sabotage) {
      this._openModal = "sab_fix";
      this._refs.modalBackdrop.classList.remove("au-hidden");
      renderSabotageFix(
        this._refs.modalBackdrop,
        this._state.sabotage,
        near.id,
        (payload) => this._send("sabotage_fix", payload),
        () => this._closeModal(),
      );
    }
  },

  _onKill() {
    const state = this._state;
    const selfPos = this._predPos.get(state.youId);
    if (!selfPos) return;
    const range = KILL_DISTANCES[state.settings.killDistance] || 92;
    const target = state.players.find(
      (p) => p.alive && p.id !== state.youId && !p.isImpostorTeam && p.x !== null && Math.hypot(p.x - selfPos.x, p.y - selfPos.y) <= range + 14,
    );
    if (target) { auSound.kill(); this._send("kill", { targetId: target.id }); }
  },

  _onReport() {
    const state = this._state;
    const selfPos = this._predPos.get(state.youId);
    if (!selfPos) return;
    const body = (state.bodies || []).find((b) => Math.hypot(b.x - selfPos.x, b.y - selfPos.y) <= 115);
    if (body) { auSound.report(); this._send("report", { bodyId: body.id }); }
  },

  _trySpaceUse() {
    if (!this._state) return;
    if (this._openModal) {
      if (this._openModal === "emergency_confirm") return;
      return;
    }
    const state = this._state;
    const map = activeMapFor(state);
    const you = state.players.find((p) => p.id === state.youId);
    const selfPos = this._predPos.get(state.youId);
    if (!you || !selfPos) return;

    if (state.phase === "lobby") {
      this._tryInteract();
      return;
    }
    if (state.phase !== "playing") return;

    const myRole = you.role || "crewmate";
    const canVent = you.alive && (IMPOSTOR_ROLES.includes(myRole) || myRole === "engineer");

    // Inside a vent? Space exits vent.
    if (you.ventId) {
      auSound.ventOut();
      this._send("vent_exit", {});
      return;
    }

    // Near a task (non-impostors), Emergency button, Cameras, Admin, or Sabotage fix?
    const near = this._findNearestInteractable(map, state, you, selfPos);
    if (near) {
      this._tryInteract();
      return;
    }

    // Near a vent (Impostors & Engineers ONLY)? Space enters vent.
    if (canVent) {
      const cleanVentTask = (state.tasks || []).find((t) => t.id === "clean_vent" && !t.done && t.ventId);
      const nearVentObj = SKELD_MAP.vents.find((v) => Math.hypot(v.x - selfPos.x, v.y - selfPos.y) <= 72);
      const ventBlocked = Boolean(nearVentObj && cleanVentTask && cleanVentTask.ventId === nearVentObj.id);
      const vcd = Math.ceil((you.ventCdMs || 0) / 1000);
      if (nearVentObj && !ventBlocked && vcd <= 0) { auSound.ventIn(); this._send("vent_enter", {}); }
    }
  },

  _onVent() {
    const you = this._state.players.find((p) => p.id === this._state.youId);
    if (!you) return;
    if (you.ventId) { auSound.ventOut(); this._send("vent_exit", {}); }
    else { auSound.ventIn(); this._send("vent_enter", {}); }
  },

  _onAbility() {
    const you = this._state.players.find((p) => p.id === this._state.youId);
    if (!you) return;
    if (you.role === "scientist") {
      this._send("ability_vitals", { active: true });
      this._toggleModal("vitals");
    } else if (you.role === "phantom") {
      { auSound.puff(); this._send("ability_vanish", { mode: "vanish" }); }
    } else {
      this._toggleModal("ability");
    }
  },

  _renderVentBar(you) {
    const bar = this._refs.ventBar;
    bar.textContent = "";
    if (!you || !you.ventId || this._state.phase !== "playing") {
      bar.classList.add("au-hidden");
      return;
    }
    const cur = SKELD_MAP.vents.find((v) => v.id === you.ventId);
    if (!cur) return;
    bar.classList.remove("au-hidden");
    for (const lid of cur.links) {
      const dest = SKELD_MAP.vents.find((v) => v.id === lid);
      const b = el("button", "au-btn au-btn-accent", `→ ${dest ? dest.room.replace("_", " ") : lid}`);
      b.type = "button";
      b.addEventListener("click", () => this._send("vent_move", { ventId: lid }));
      bar.appendChild(b);
    }
  },

  _renderTaskList(state, isImp) {
    const box = this._refs.taskList;
    box.textContent = "";
    if (state.phase !== "playing") { box.classList.add("au-hidden"); return; }
    box.classList.remove("au-hidden");
    if (state.sabotage && state.sabotage.type === "comms" && !isImp) {
      box.appendChild(el("div", "", "Comms Sabotaged!"));
      return;
    }
    box.appendChild(el("div", "au-role-section-title", isImp ? "Fake Tasks" : "Tasks"));
    for (const t of state.tasks || []) {
      const def = SKELD_MAP.tasks.find((d) => d.id === t.id);
      if (!def) continue;
      let roomName = def.room;
      if (t.id === "clean_vent" && t.ventId) {
        const vDef = SKELD_MAP.vents.find((v) => v.id === t.ventId);
        if (vDef && vDef.room) roomName = vDef.room;
      }
      box.appendChild(el("div", `au-tasklist-item${t.done ? " is-done" : ""}`, `${roomName.replace("_", " ")}: ${def.title}`));
    }
  },


  _hideRoleIntro() {
    if (this._introTimer) {
      window.clearTimeout(this._introTimer);
      this._introTimer = null;
    }
    if (this._introOverlay && this._introOverlay.parentNode) {
      this._introOverlay.parentNode.removeChild(this._introOverlay);
    }
    this._introOverlay = null;
  },

  _showRoleIntro(state) {
    this._hideRoleIntro();
    if (!this._root) return;
    const you = (state.players || []).find((p) => p.id === state.youId);
    if (!you) return;
    const role = you.role || "crewmate";
    const isImp = IMPOSTOR_ROLES.includes(role);
    const teamTitle = isImp ? "IMPOSTOR" : "CREWMATE";
    const roleName = ROLE_LABELS[role] || role;
    const roleTips = {
      crewmate: "Finish all tasks or vote out every Impostor.",
      engineer: "You can use vents to move around the ship.",
      scientist: "Check Vitals remotely to spot dead bodies early.",
      noisemaker: "Your death sends an urgent alert arrow to everyone.",
      tracker: "Plant a tracking beacon on a suspect player.",
      detective: "Inspect clues and interrogate players at meetings.",
      impostor: "Sabotage systems and eliminate the Crew.",
      shapeshifter: "Disguise yourself as another player to frame them.",
      phantom: "Turn invisible briefly to escape or set up kills.",
    };

    const overlay = el("div", `au-intro-overlay ${isImp ? "is-imp" : "is-crew"}`);
    overlay.setAttribute("role", "dialog");

    const shh = el("div", "au-intro-shh", "SHHHHH!");
    const roleStage = el("div", "au-intro-stage au-hidden");
    const glow = el("div", `au-intro-glow ${isImp ? "is-imp" : "is-crew"}`);
    const big = el("h1", `au-intro-title ${isImp ? "is-imp" : "is-crew"}`, teamTitle);
    const rolePill = el("div", `au-intro-role-pill ${isImp ? "is-imp" : "is-crew"}`, roleName);
    const tip = el("p", "au-intro-tip", roleTips[role] || (isImp ? "Eliminate the Crew." : "Complete your tasks."));

    // Draw your bean (plus fellow Impostors if you are on the Impostor team)
    const lineup = isImp
      ? (state.players || []).filter((p) => IMPOSTOR_ROLES.includes(p.role) || p.id === you.id)
      : [you];
    const cv = el("canvas", "au-intro-canvas");
    const count = Math.max(1, lineup.length);
    cv.width = Math.min(640, Math.max(260, count * 130 + 60));
    cv.height = 175;
    const ctx = cv.getContext("2d");
    const spacing = count === 1 ? 0 : Math.min(125, (cv.width - 100) / Math.max(1, count - 1));
    const startX = cv.width / 2 - (spacing * (count - 1)) / 2;
    lineup.forEach((p, idx) => {
      const bx = startX + idx * spacing;
      const scale = p.id === you.id ? 1.75 : 1.4;
      drawCrewmate(ctx, bx, 108, {
        color: p.color || "red",
        hat: p.hat || "none",
        outfit: p.outfit || "none",
        facing: idx > count / 2 ? -1 : 1,
        moving: false,
        scale,
      });
      ctx.font = "800 14px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = p.id === you.id ? "#fef08a" : "#e2e8f0";
      ctx.fillText(p.name || p.nickname || "Player", bx, 162);
    });

    const skipHint = el("div", "au-intro-skip", "Tap anywhere to continue");
    roleStage.append(glow, big, rolePill, cv, tip, skipHint);
    overlay.append(shh, roleStage);

    let canSkip = false;
    overlay.addEventListener("click", () => {
      if (canSkip) this._hideRoleIntro();
    });

    this._root.appendChild(overlay);
    this._introOverlay = overlay;

    this._introTimer = window.setTimeout(() => {
      if (!this._introOverlay) return;
      shh.classList.add("au-hidden");
      roleStage.classList.remove("au-hidden");
      canSkip = true;
      this._introTimer = window.setTimeout(() => {
        this._hideRoleIntro();
      }, 3400);
    }, 1050);
  },

  _renderEndedModal(state) {
    this._hideRoleIntro();
    const backdrop = this._refs.modalBackdrop;
    backdrop.classList.remove("au-hidden");
    backdrop.textContent = "";
    const win = state.winResult || { winner: "crew", reason: "Match ended" };
    const you = (state.players || []).find((p) => p.id === state.youId);
    const youIsImp = Boolean(you && IMPOSTOR_ROLES.includes(you.role));
    const youWon = (win.winner === "impostor" && youIsImp) || (win.winner === "crew" && !youIsImp);

    const card = el("div", `au-modal au-ended-card ${youWon ? "is-win" : "is-loss"}`);
    const title = el("h2", `au-ended-title ${youWon ? "is-win" : "is-loss"}`, youWon ? "VICTORY" : "DEFEAT");
    const sub = el(
      "p",
      "au-ended-reason",
      `${win.winner === "impostor" ? "Impostors Win" : "Crewmates Win"} — ${win.reason}`
    );

    // Winning team bean lineup canvas
    const winners = (state.players || []).filter((p) => {
      const pIsImp = IMPOSTOR_ROLES.includes(p.role);
      return win.winner === "impostor" ? pIsImp : !pIsImp;
    });
    const cv = el("canvas", "au-ended-canvas");
    const count = Math.max(1, winners.length);
    cv.width = Math.min(680, Math.max(260, count * 92 + 50));
    cv.height = 128;
    const ctx = cv.getContext("2d");
    const spacing = count === 1 ? 0 : Math.min(88, (cv.width - 76) / Math.max(1, count - 1));
    const startX = cv.width / 2 - (spacing * (count - 1)) / 2;
    winners.forEach((p, idx) => {
      const bx = startX + idx * spacing;
      drawCrewmate(ctx, bx, 72, {
        color: p.color || "red",
        hat: p.hat || "none",
        outfit: p.outfit || "none",
        facing: idx > count / 2 ? -1 : 1,
        moving: false,
        scale: p.id === state.youId ? 1.35 : 1.15,
      });
      ctx.font = "700 12px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = p.id === state.youId ? "#fef08a" : "#f1f5f9";
      const label = String(p.name || p.nickname || "Player").slice(0, 12);
      ctx.fillText(label, bx, 118);
    });

    const list = el("div", "au-ended-roles");
    for (const p of state.players || []) {
      const row = el("div", "au-ended-role-row");
      const dot = el("span", "au-ended-dot");
      const col = COLORS.find((c) => c.id === p.color) || COLORS[0];
      dot.style.background = col.main;
      const name = el("span", "au-ended-name", p.name || p.nickname || "Player");
      const role = el(
        "span",
        `au-ended-role ${IMPOSTOR_ROLES.includes(p.role) ? "is-imp" : "is-crew"}`,
        ROLE_LABELS[p.role] || p.role || "Unknown"
      );
      row.append(dot, name, role);
      list.appendChild(row);
    }

    card.append(title, sub, cv, list);
    if (state.youId === state.ownerId) {
      const btn = el("button", "au-btn au-btn-primary au-ended-btn", "Return to Lobby");
      btn.type = "button";
      btn.addEventListener("click", () => this._send("return_lobby", {}));
      card.appendChild(btn);
    } else {
      card.appendChild(el("p", "au-ended-wait", "Waiting for host to return to lobby..."));
    }
    backdrop.appendChild(card);
  },

  _buildTestDrawer(drawer) {
    drawer.textContent = "";
    drawer.appendChild(el("div", "au-role-section-title", "TEST_MODE Tools"));

    const roleSel = el("select", "au-test-select");
    for (const r of IN_GAME_PICKABLE_ROLES) {
      const o = el("option", "", ROLE_LABELS[r] || r);
      o.value = r;
      roleSel.appendChild(o);
    }
    const roleBtn = el("button", "au-btn au-btn-warn", "Set My Role");
    roleBtn.type = "button";
    roleBtn.addEventListener("click", () => this._send("test_action", { action: "role", role: roleSel.value }));
    drawer.append(roleSel, roleBtn);

    const grid = el("div", "au-test-grid");
    const add = (label, payload) => {
      const b = el("button", "au-btn", label);
      b.type = "button";
      b.addEventListener("click", () => this._send("test_action", payload));
      grid.appendChild(b);
    };
    add("Revive Me", { action: "revive" });
    add("Kill Me", { action: "kill_self" });
    add("Reset CDs", { action: "reset_cd" });
    add("Finish Tasks", { action: "finish_tasks" });
    add("Reset Tasks", { action: "reset_tasks" });
    add("Noclip", { action: "noclip" });
    add("Spawn Bot", { action: "spawn_bot" });
    add("Remove Bots", { action: "remove_bots" });
    add("Call Meeting", { action: "meeting" });
    add("Lights Sab", { action: "sabotage", type: "lights" });
    add("Reactor Sab", { action: "sabotage", type: "reactor" });
    add("O2 Sab", { action: "sabotage", type: "o2" });
    add("Comms Sab", { action: "sabotage", type: "comms" });
    drawer.appendChild(grid);

    const tpSel = el("select", "au-test-select");
    for (const rm of SKELD_ROOMS) {
      const o = el("option", "", rm.name);
      o.value = rm.id;
      tpSel.appendChild(o);
    }
    const tpBtn = el("button", "au-btn au-btn-accent", "Teleport to Room");
    tpBtn.type = "button";
    tpBtn.addEventListener("click", () => this._send("test_action", { action: "teleport", room: tpSel.value }));
    drawer.append(tpSel, tpBtn);
  },

  _toggleModal(which) {
    if (this._openModal === which) { this._closeModal(); return; }
    this._openModal = which;
    this._send("in", [0, 0]);
    this._lastSentInput = [0, 0];
    this._refs.modalBackdrop.classList.remove("au-hidden");
    if (which === "settings") this._renderSettingsModal();
    else if (which === "dress") this._renderDressModal();
    else if (which === "sab_pick") this._renderSabPickModal();
    else if (which === "cams") this._renderCamsModal();
    else if (which === "admin") this._renderAdminModal();
    else if (which === "map") this._renderMapModal();
    else if (which === "vitals") this._renderVitalsModal();
    else if (which === "ability") this._renderAbilityModal();
    else if (which === "emergency_confirm") this._renderEmergencyConfirmModal();
  },

  _closeModal(completed = false) {
    if (this._ejectRafId) { window.cancelAnimationFrame(this._ejectRafId); this._ejectRafId = null; }
    this._ejectKey = null;
    if (!completed && this._openModal === "task") this._send("task_cancel", {});
    if (this._openModal === "cams") { this._camFeeds = null; this._send("watch_cams", { active: false }); }
    if (this._openModal === "admin") this._send("watch_admin", { active: false });
    if (this._openModal === "vitals") this._send("ability_vitals", { active: false });
    this._openModal = null;
    this._refs.modalBackdrop.classList.add("au-hidden");
    this._refs.modalBackdrop.textContent = "";
  },

  _renderEmergencyConfirmModal() {
    const state = this._state;
    const you = state.players.find((p) => p.id === state.youId);
    const bd = this._refs.modalBackdrop;
    bd.textContent = "";
    const modal = el("div", "au-modal au-task-modal");
    const h = el("div", "au-modal-header");
    h.appendChild(el("h3", "au-modal-title", "Emergency Meeting"));
    const c = el("button", "au-btn", "Close");
    c.type = "button";
    c.addEventListener("click", () => this._closeModal());
    h.appendChild(c);
    modal.appendChild(h);

    const body = el("div", "au-modal-body au-task-body");
    const left = you ? (you.emergencyLeft ?? state.settings.emergencyMeetings ?? 0) : 0;
    const cdSec = Math.ceil(Math.max(0, (state.emergencyCdMs || 0)) / 1000);
    const sabActive = Boolean(state.sabotage);
    const canCall = Boolean(you && you.alive && left > 0 && cdSec <= 0 && !sabActive);

    const icon = el("div", "au-emerg-icon", "🚨");
    body.appendChild(icon);
    const info = sabActive
      ? "Cannot call a meeting during an active sabotage!"
      : !you || !you.alive
        ? "Ghosts cannot call an emergency meeting."
        : left <= 0
          ? "You have no emergency meetings left."
          : cdSec > 0
            ? `Emergency button is cooling down (${cdSec}s remaining).`
            : `Meetings remaining: ${left}`;
    body.appendChild(el("p", "au-task-hint", info));

    const callBtn = el("button", "au-btn au-btn-danger au-emerg-call-btn", "CALL EMERGENCY MEETING");
    callBtn.type = "button";
    callBtn.disabled = !canCall;
    callBtn.addEventListener("click", () => {
      this._send("emergency", {});
      this._closeModal();
    });
    const cancelBtn = el("button", "au-btn", "Cancel");
    cancelBtn.type = "button";
    cancelBtn.addEventListener("click", () => this._closeModal());

    const row = el("div", "au-emerg-actions");
    row.append(callBtn, cancelBtn);
    body.appendChild(row);
    modal.appendChild(body);
    bd.appendChild(modal);
  },

  _renderSabPickModal() {
    const bd = this._refs.modalBackdrop;
    bd.textContent = "";
    const modal = el("div", "au-modal au-map-modal");
    const h = el("div", "au-modal-header au-sab-modal-header");
    h.appendChild(el("h3", "au-modal-title", "Sabotage Map"));
    const c = el("button", "au-btn", "Close"); c.type = "button"; c.addEventListener("click", () => this._closeModal());
    h.appendChild(c); modal.appendChild(h);

    const body = el("div", "au-modal-body");
    body.appendChild(el("p", "au-task-hint", "Click a system icon to trigger sabotage, or 🔒 to lock room doors for 10s."));

    const wrap = el("div", "au-bp-wrap");
    const img = el("img", "au-bp-img");
    img.src = "./games/amongus/assets/skeld-blueprint-red.png";
    img.alt = "Sabotage Map";
    wrap.appendChild(img);

    // Subtle room labels
    for (const [id, rm] of Object.entries(BLUEPRINT_ROOMS)) {
      const lbl = el("span", "au-bp-room-label", rm.label);
      lbl.style.left = `${rm.x}%`;
      lbl.style.top = `${rm.y}%`;
      wrap.appendChild(lbl);
    }

    // 4 System Sabotage Buttons placed accurately on the red map
    const sysBtns = [
      { type: "reactor", icon: "☢", label: "Reactor", x: 5.5, y: 48.0 },
      { type: "o2",      icon: "💨", label: "O2",      x: 69.5, y: 41.5 },
      { type: "lights",  icon: "⚡", label: "Lights",  x: 36.0, y: 65.5 },
      { type: "comms",   icon: "📡", label: "Comms",   x: 64.5, y: 90.0 },
    ];
    for (const sb of sysBtns) {
      const b = el("button", "au-sab-map-btn", `${sb.icon}`);
      b.type = "button";
      b.title = `Sabotage ${sb.label}`;
      b.style.left = `${sb.x}%`;
      b.style.top = `${sb.y}%`;
      b.addEventListener("click", () => { this._send("sabotage", { type: sb.type }); this._closeModal(); });
      wrap.appendChild(b);
    }

    // 7 Door Sabotage Buttons placed on the exact rooms
    const doorBtns = [
      { room: "cafeteria",    x: 53.5, y: 35.5 },
      { room: "upper_engine", x: 15.0, y: 14.5 },
      { room: "lower_engine", x: 15.0, y: 83.5 },
      { room: "security",     x: 24.5, y: 39.0 },
      { room: "medbay",       x: 35.5, y: 31.5 },
      { room: "electrical",   x: 36.0, y: 76.5 },
      { room: "storage",      x: 50.5, y: 68.5 },
    ];
    for (const db of doorBtns) {
      const b = el("button", "au-sab-door-btn", "🔒");
      b.type = "button";
      b.title = `Close ${db.room.replace("_", " ")} doors`;
      b.style.left = `${db.x}%`;
      b.style.top = `${db.y}%`;
      b.addEventListener("click", () => { this._send("sabotage", { type: "doors", room: db.room }); this._closeModal(); });
      wrap.appendChild(b);
    }

    body.appendChild(wrap);
    modal.appendChild(body);
    bd.appendChild(modal);
  },

  _renderAdminModal() {
    const bd = this._refs.modalBackdrop;
    bd.textContent = "";
    const modal = el("div", "au-modal");
    const h = el("div", "au-modal-header");
    h.appendChild(el("h3", "au-modal-title", "Admin Map (Room Counts)"));
    const c = el("button", "au-btn", "Close"); c.type = "button"; c.addEventListener("click", () => this._closeModal());
    h.appendChild(c); modal.appendChild(h);
    const body = el("div", "au-modal-body");
    if (this._state.sabotage && this._state.sabotage.type === "comms") {
      body.appendChild(el("div", "au-sab-comms-msg", "Comms Sabotaged — Admin Map offline."));
    } else {
      const grid = el("div", "au-admin-grid");
      for (const rm of SKELD_ROOMS) {
        const dotColors = (this._state.adminDots && this._state.adminDots[rm.id]) || [];
        const cell = el("div", "au-admin-cell");
        cell.appendChild(el("div", "", rm.name));
        const dotsWrap = el("div", "au-admin-dots");
        if (dotColors.length === 0) {
          dotsWrap.textContent = "—";
        } else {
          for (const cid of dotColors) {
            const col = COLORS.find((x) => x.id === cid) || COLORS[0];
            const dot = el("span", "au-admin-dot");
            dot.style.background = col.main;
            dot.title = col.name || cid;
            dotsWrap.appendChild(dot);
          }
        }
        cell.appendChild(dotsWrap);
        grid.appendChild(cell);
      }
      body.appendChild(grid);
    }
    modal.appendChild(body);
    bd.appendChild(modal);
  },

  _renderCamsModal() {
    const bd = this._refs.modalBackdrop;
    bd.textContent = "";
    const modal = el("div", "au-modal");
    const h = el("div", "au-modal-header");
    h.appendChild(el("h3", "au-modal-title", "Security Cameras (LIVE)"));
    const c = el("button", "au-btn", "Close"); c.type = "button"; c.addEventListener("click", () => this._closeModal());
    h.appendChild(c); modal.appendChild(h);
    const body = el("div", "au-modal-body");
    if (this._state.sabotage && this._state.sabotage.type === "comms") {
      body.appendChild(el("div", "au-sab-comms-msg", "Comms Sabotaged — Cameras offline."));
      modal.appendChild(body);
      bd.appendChild(modal);
      return;
    }
    const grid = el("div", "au-cam-grid");
    this._camFeeds = [];
    for (const cam of SKELD_MAP.cameras) {
      const card = el("div", "au-cam-card");
      card.appendChild(el("div", "au-cam-title", `🔴 ${cam.label}`));
      const cv = el("canvas"); cv.width = 360; cv.height = 220; cv.style.width = "100%"; cv.style.borderRadius = "6px";
      const ctx = cv.getContext("2d");
      drawWorld(ctx, cv, SKELD_MAP, this._state, this._state.players, { x: cam.x, y: cam.y }, this._animT, { now: Date.now(), zoom: 0.56 });
      this._camFeeds.push({ cam, cv, ctx });
      card.appendChild(cv);
      grid.appendChild(card);
    }
    body.appendChild(grid);
    modal.appendChild(body);
    bd.appendChild(modal);
  },

  _renderMapModal() {
    const state = this._state;
    const you = state.players.find((p) => p.id === state.youId);
    const isImp = you && IMPOSTOR_ROLES.includes(you.role);
    const bd = this._refs.modalBackdrop;
    bd.textContent = "";
    const modal = el("div", "au-modal au-map-modal");
    const h = el("div", "au-modal-header");
    h.appendChild(el("h3", "au-modal-title", isImp ? "The Skeld Map" : "The Skeld Map ( ! = Remaining Tasks )"));
    const c = el("button", "au-btn", "Close"); c.type = "button"; c.addEventListener("click", () => this._closeModal());
    h.appendChild(c); modal.appendChild(h);

    const body = el("div", "au-modal-body");
    const wrap = el("div", "au-bp-wrap");
    const img = el("img", "au-bp-img");
    img.src = "./games/amongus/assets/skeld-blueprint-blue.png";
    img.alt = "The Skeld Map";
    wrap.appendChild(img);

    // Subtle room labels
    for (const [id, rm] of Object.entries(BLUEPRINT_ROOMS)) {
      const lbl = el("span", "au-bp-room-label", rm.label);
      lbl.style.left = `${rm.x}%`;
      lbl.style.top = `${rm.y}%`;
      wrap.appendChild(lbl);
    }

    // Yellow "!" pins ONLY for incomplete tasks (completed tasks never shown!)
    const commsOut = state.sabotage && state.sabotage.type === "comms" && !isImp;
    if (!commsOut) {
      const pending = (state.tasks || []).filter((t) => !t.done);
      const perRoom = {};
      for (const t of pending) {
        const def = SKELD_MAP.tasks.find((d) => d.id === t.id);
        if (!def) continue;
        let roomId = def.room;
        if (t.id === "clean_vent" && t.ventId) {
          const vDef = SKELD_MAP.vents.find((v) => v.id === t.ventId);
          if (vDef && vDef.room) roomId = vDef.room;
        }
        if (!BLUEPRINT_ROOMS[roomId]) continue;
        perRoom[roomId] = perRoom[roomId] || [];
        perRoom[roomId].push(def);
      }
      for (const [roomId, list] of Object.entries(perRoom)) {
        const bp = BLUEPRINT_ROOMS[roomId];
        list.forEach((def, idx) => {
          const offset = (idx - (list.length - 1) / 2) * 3.8;
          const pin = el("span", "au-bp-task-pin", "!");
          pin.title = `${bp.label}: ${def.title}`;
          pin.style.left = `${bp.x + offset}%`;
          pin.style.top = `${Math.max(8, bp.y - 5.5)}%`;
          wrap.appendChild(pin);
        });
      }
    }

    // Tracker live ping pin on the blueprint map
    if (state.trackPing && state.trackPing.x !== undefined && state.trackPing.y !== undefined) {
      const tPct = worldToBlueprintPct(state.trackPing.x, state.trackPing.y);
      const tPin = el("span", "au-bp-track-pin", "◎");
      tPin.title = `Tracked: ${state.trackPing.name}`;
      tPin.style.left = `${tPct.x}%`;
      tPin.style.top = `${tPct.y}%`;
      wrap.appendChild(tPin);
    }

    // Player live marker matching their avatar color
    const selfPos = this._predPos.get(state.youId);
    if (selfPos && you) {
      const pPct = worldToBlueprintPct(selfPos.x, selfPos.y);
      const col = COLORS.find((x) => x.id === you.color) || COLORS[0];
      const dot = el("span", "au-bp-you-dot");
      dot.title = `You (${you.name})`;
      dot.style.left = `${pPct.x}%`;
      dot.style.top = `${pPct.y}%`;
      dot.style.background = col.main;
      wrap.appendChild(dot);
    }

    body.appendChild(wrap);
    modal.appendChild(body);
    bd.appendChild(modal);
  },

  _renderVitalsModal() {
    const bd = this._refs.modalBackdrop;
    bd.textContent = "";
    const you = this._state.players.find((p) => p.id === this._state.youId);
    const modal = el("div", "au-modal au-task-modal");
    const h = el("div", "au-modal-header");
    h.appendChild(el("h3", "au-modal-title", `Portable Vitals (${you ? you.vitalsBattery : 0}s battery)`));
    const c = el("button", "au-btn", "Close"); c.type = "button"; c.addEventListener("click", () => this._closeModal());
    h.appendChild(c); modal.appendChild(h);
    const body = el("div", "au-modal-body");
    for (const p of this._state.players) {
      const row = el("div", "au-setting-row");
      row.appendChild(el("span", "", p.name));
      row.appendChild(el("span", p.alive ? "au-pill-role-crew" : "au-pill-role-imp", p.alive ? "ALIVE" : "DEAD"));
      body.appendChild(row);
    }
    modal.appendChild(body);
    bd.appendChild(modal);
  },

  _renderAbilityModal() {
    const state = this._state;
    const you = state.players.find((p) => p.id === state.youId);
    if (!you) return;
    const bd = this._refs.modalBackdrop;
    bd.textContent = "";
    const modal = el("div", "au-modal au-task-modal");
    const h = el("div", "au-modal-header");
    h.appendChild(el("h3", "au-modal-title", `${ROLE_LABELS[you.role]} Target`));
    const c = el("button", "au-btn", "Close"); c.type = "button"; c.addEventListener("click", () => this._closeModal());
    h.appendChild(c); modal.appendChild(h);
    const body = el("div", "au-modal-body");

    if (you.role === "shapeshifter") {
      const revert = el("button", "au-btn au-btn-warn", "Revert to Myself");
      revert.type = "button";
      revert.addEventListener("click", () => { auSound.puff(); this._send("ability_shift", { targetId: null }); this._closeModal(); });
      body.appendChild(revert);
    }

    for (const p of state.players) {
      if (p.id === you.id || !p.alive) continue;
      const b = el("button", "au-btn", p.name);
      b.type = "button";
      b.addEventListener("click", () => {
        if (you.role === "tracker") this._send("ability_track", { targetId: p.id });
        else if (you.role === "guardian_angel") this._send("ability_protect", { targetId: p.id });
        else if (you.role === "shapeshifter") auSound.puff(); this._send("ability_shift", { targetId: p.id });
        this._closeModal();
      });
      body.appendChild(b);
    }
    modal.appendChild(body);
    bd.appendChild(modal);
  },

  _renderMeetingModal() {
    const state = this._state;
    const m = state.meeting;
    if (!m) return;
    const you = state.players.find((p) => p.id === state.youId);
    const bd = this._refs.modalBackdrop;
    bd.textContent = "";
    const modal = el("div", "au-modal");
    const h = el("div", "au-modal-header");
    const phaseLabel =
      state.phase === "meeting_discuss"
        ? `Discussion (${Math.ceil(m.remainMs / 1000)}s)`
        : state.phase === "meeting_vote"
          ? `Voting (${m.remainMs > 0 ? `${Math.ceil(m.remainMs / 1000)}s` : "∞"})`
          : "Ejection";
    h.appendChild(el("h3", "au-modal-title", phaseLabel));
    modal.appendChild(h);

    const body = el("div", "au-modal-body");
    if (state.phase === "ended") {
      this._renderEndedModal(state);
      return;
    }
    if (state.phase === "meeting_eject") {
      const ejectKey = `${m.ejectedId || "none"}_${m.ejectText}`;
      const existingCanvas = bd.querySelector(".au-eject-canvas");
      if (existingCanvas && this._ejectKey === ejectKey) {
        return;
      }
      this._ejectKey = ejectKey;
      this._ejectStartAt = performance.now();
      if (this._ejectRafId) window.cancelAnimationFrame(this._ejectRafId);

      const canvas = el("canvas", "au-eject-canvas");
      canvas.width = 620;
      canvas.height = 290;
      body.appendChild(canvas);
      const textEl = el("div", "au-eject-banner", "");
      body.appendChild(textEl);
      modal.appendChild(body);
      bd.appendChild(modal);

      const ejected = m.ejectedId ? state.players.find((p) => p.id === m.ejectedId) : null;
      const fullText = String(m.ejectText || "No one was ejected.");
      const stars = Array.from({ length: 90 }, (_, i) => ({
        x: ((i * 197.3) % 620),
        y: ((i * 89.7) % 290),
        r: (i % 3) * 0.7 + 0.8,
        spd: 12 + (i % 5) * 9,
      }));

      const drawEject = (nowMs) => {
        if (!canvas.isConnected) { this._ejectRafId = null; return; }
        const elapsed = Math.max(0, (nowMs - this._ejectStartAt) / 1000);
        const ctx = canvas.getContext("2d");
        const w = canvas.width;
        const h = canvas.height;

        // Deep space backdrop
        ctx.fillStyle = "#03060f";
        ctx.fillRect(0, 0, w, h);

        // Twinkling drifting starfield
        for (const s of stars) {
          const sx = (s.x - elapsed * s.spd) % w;
          const drawX = sx < 0 ? sx + w : sx;
          const tw = 0.5 + 0.5 * Math.sin(elapsed * 3.5 + s.x);
          ctx.fillStyle = `rgba(226, 232, 240, ${0.4 + 0.55 * tw})`;
          ctx.beginPath();
          ctx.arc(drawX, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();
        }

        // Tumbling ejected crewmate flying across space
        if (ejected) {
          const progress = Math.min(1, elapsed / 4.8);
          const px = -55 + progress * (w + 130);
          const py = h * 0.48 + Math.sin(elapsed * 2.2) * 18;
          const rot = elapsed * 2.6;
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(rot);
          drawCrewmate(ctx, 0, 0, {
            scale: 1.55,
            color: ejected.color,
            hat: ejected.hat,
            outfit: ejected.outfit,
            facing: 1,
            moving: false,
            animT: elapsed,
          });
          ctx.restore();
        }

        // Typewriter text reveal
        const startType = 0.9;
        const chars = Math.max(0, Math.floor((elapsed - startType) * 26));
        textEl.textContent = fullText.slice(0, chars);

        this._ejectRafId = window.requestAnimationFrame(drawEject);
      };
      this._ejectRafId = window.requestAnimationFrame(drawEject);
      return;
    }

    const canVote = state.phase === "meeting_vote" && you && you.alive && !m.votedIds.includes(you.id);
    const grid = el("div", "au-meeting-grid");
    for (const p of state.players) {
      const card = el("div", `au-vote-card au-vote-row${!p.alive ? " is-dead" : ""}`);
      const avCv = el("canvas", "au-vote-avatar");
      avCv.width = 46;
      avCv.height = 50;
      const avCtx = avCv.getContext("2d");
      drawCrewmate(avCtx, 23, 27, {
        scale: 0.92,
        color: p.color,
        hat: p.hat,
        outfit: p.outfit,
        facing: 1,
        isGhost: !p.alive,
        animT: 0,
      });
      const info = el("div", "au-vote-info");
      info.appendChild(el("strong", "au-vote-name", `${p.name || p.id}${p.isBot ? " [BOT]" : ""}${!p.alive ? " (Dead)" : ""}`));
      if (m.votedIds.includes(p.id)) info.appendChild(el("span", "au-pill au-voted-pill", "I Voted"));
      card.append(avCv, info);
      if (canVote && p.alive) {
        const vb = el("button", "au-btn au-btn-primary au-vote-side-btn", "Vote");
        vb.type = "button";
        vb.addEventListener("click", () => this._send("vote", { targetId: p.id }));
        card.appendChild(vb);
      }
      grid.appendChild(card);
    }
    body.appendChild(grid);

    if (canVote) {
      const skipBtn = el("button", "au-btn au-btn-warn", "Skip Vote");
      skipBtn.type = "button";
      skipBtn.addEventListener("click", () => this._send("vote", { targetId: "skip" }));
      body.appendChild(skipBtn);
    }

    // Meeting chat (alive ↔ alive, ghost ↔ ghost)
    const chatBox = el("div", "au-chat-box");
    for (const msg of state.chat || []) {
      chatBox.appendChild(el("div", "", `${msg.ghost ? "[Ghost] " : ""}${msg.name}: ${msg.text}`));
    }
    body.appendChild(chatBox);
    const row = el("div", "au-chat-row");
    const input = el("input", "au-chat-input");
    input.placeholder = you && !you.alive ? "Ghost chat..." : "Discuss...";
    const sendBtn = el("button", "au-btn au-btn-accent", "Send");
    sendBtn.type = "button";
    const sendMsg = () => {
      if (!input.value.trim()) return;
      this._send("meeting_chat", { text: input.value });
      input.value = "";
    };
    sendBtn.addEventListener("click", sendMsg);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") sendMsg(); });
    row.append(input, sendBtn);
    body.appendChild(row);

    modal.appendChild(body);
    bd.appendChild(modal);
  },

  _renderSettingsModal() {
    const state = this._state;
    const isHost = state.ownerId === state.youId;
    const s = state.settings;
    const bd = this._refs.modalBackdrop;
    bd.textContent = "";
    const modal = el("div", "au-modal");
    const h = el("div", "au-modal-header");
    h.appendChild(el("h3", "au-modal-title", isHost ? "Game Rules (Host)" : "Game Rules (Read-Only)"));
    const c = el("button", "au-btn", "Close"); c.type = "button"; c.addEventListener("click", () => this._closeModal());
    h.appendChild(c); modal.appendChild(h);

    const tabs = el("div", "au-tabs");
    for (const [id, label] of [["game", "Match"], ["crew", "Crew Roles"], ["imp", "Impostor Roles"]]) {
      const t = el("button", `au-tab${this._settingsTab === id ? " is-active" : ""}`, label);
      t.type = "button";
      t.addEventListener("click", () => { this._settingsTab = id; this._renderSettingsModal(); });
      tabs.appendChild(t);
    }
    modal.appendChild(tabs);

    const body = el("div", "au-modal-body");
    const addStep = (label, key, fmt = (v) => String(v)) => {
      const b = SETTING_BOUNDS[key];
      const row = el("div", "au-setting-row");
      row.appendChild(el("span", "", label));
      const ctrl = el("div", "au-stepper");
      const m = el("button", "au-step-btn", "−"); m.type = "button"; m.disabled = !isHost || s[key] <= b.min;
      m.addEventListener("click", () => this._send("set_setting", { key, value: s[key] - b.step }));
      const p = el("button", "au-step-btn", "+"); p.type = "button"; p.disabled = !isHost || s[key] >= b.max;
      p.addEventListener("click", () => this._send("set_setting", { key, value: s[key] + b.step }));
      ctrl.append(m, el("span", "au-step-val", fmt(s[key])), p);
      row.appendChild(ctrl); body.appendChild(row);
    };
    const addTog = (label, key) => {
      const row = el("div", "au-setting-row");
      row.appendChild(el("span", "", label));
      const b = el("button", `au-btn${s[key] ? " au-btn-primary" : ""}`, s[key] ? "On" : "Off");
      b.type = "button"; b.disabled = !isHost;
      b.addEventListener("click", () => this._send("set_setting", { key, value: !s[key] }));
      row.appendChild(b); body.appendChild(row);
    };
    const addCyc = (label, key, choices) => {
      const row = el("div", "au-setting-row");
      row.appendChild(el("span", "", label));
      const b = el("button", "au-btn au-btn-accent", s[key]);
      b.type = "button"; b.disabled = !isHost;
      b.addEventListener("click", () => this._send("set_setting", { key, value: choices[(choices.indexOf(s[key]) + 1) % choices.length] }));
      row.appendChild(b); body.appendChild(row);
    };

    if (this._settingsTab === "game") {
      addStep(TEST_MODE ? "# Impostors (TEST: 0–3)" : "# Impostors", "impostorCount");
      addStep("Player Speed", "playerSpeed", (v) => `${v}x`);
      addStep("Crewmate Vision", "crewmateVision", (v) => `${v}x`);
      addStep("Impostor Vision", "impostorVision", (v) => `${v}x`);
      addStep("Kill Cooldown", "killCooldown", (v) => `${v}s`);
      addCyc("Kill Distance", "killDistance", ["short", "medium", "long"]);
      addStep("Common Tasks", "commonTasks");
      addStep("Short Tasks", "shortTasks");
      addStep("Long Tasks", "longTasks");
      addStep("Emergency Meetings", "emergencyMeetings");
      addStep("Emergency Cooldown", "emergencyCooldown", (v) => `${v}s`);
      addStep("Discussion Time", "discussionTime", (v) => `${v}s`);
      addStep("Voting Time", "votingTime", (v) => (v === 0 ? "∞" : `${v}s`));
      addTog("Confirm Ejects", "confirmEjects");
      addTog("Anonymous Votes", "anonymousVotes");
      addCyc("Task Bar Updates", "taskBarUpdates", ["always", "meetings", "never"]);
      addTog("Visual Tasks", "visualTasks");
    } else if (this._settingsTab === "crew") {
      body.appendChild(el("div", "au-role-section-title", "Engineer"));
      addStep("Count", "engineerCount"); addStep("Chance", "engineerChance", (v) => `${v}%`);
      addStep("Vent Cooldown", "engineerCooldown", (v) => `${v}s`); addStep("Max Vent Time", "engineerMaxVentTime", (v) => (v === 0 ? "∞" : `${v}s`));
      body.appendChild(el("div", "au-role-section-title", "Scientist"));
      addStep("Count", "scientistCount"); addStep("Chance", "scientistChance", (v) => `${v}%`);
      addStep("Vitals Cooldown", "scientistCooldown", (v) => `${v}s`); addStep("Battery", "scientistBattery", (v) => `${v}s`);
      body.appendChild(el("div", "au-role-section-title", "Tracker"));
      addStep("Count", "trackerCount"); addStep("Chance", "trackerChance", (v) => `${v}%`);
      addStep("Track Cooldown", "trackerCooldown", (v) => `${v}s`); addStep("Duration", "trackerDuration", (v) => `${v}s`);
      addStep("Delay", "trackerDelay", (v) => `${v}s`); addStep("Uses/Round", "trackerUses");
      body.appendChild(el("div", "au-role-section-title", "Noisemaker"));
      addStep("Count", "noisemakerCount"); addStep("Chance", "noisemakerChance", (v) => `${v}%`);
      addStep("Alert Duration", "noisemakerAlertDuration", (v) => `${v}s`); addTog("Impostors Alert", "noisemakerAlertImpostors");
      body.appendChild(el("div", "au-role-section-title", "Guardian Angel"));
      addStep("Count", "guardianAngelCount"); addStep("Chance", "guardianAngelChance", (v) => `${v}%`);
      addStep("Protect Cooldown", "guardianAngelCooldown", (v) => `${v}s`); addStep("Duration", "guardianAngelDuration", (v) => `${v}s`);
      addTog("Visible to Impostors", "guardianAngelVisibleToImpostors");
    } else {
      body.appendChild(el("div", "au-role-section-title", "Shapeshifter"));
      addStep("Count", "shapeshifterCount"); addStep("Chance", "shapeshifterChance", (v) => `${v}%`);
      addStep("Shift Cooldown", "shapeshifterCooldown", (v) => `${v}s`); addStep("Duration", "shapeshifterDuration", (v) => (v === 0 ? "∞" : `${v}s`));
      addTog("Leave Evidence", "shapeshifterEvidence");
      body.appendChild(el("div", "au-role-section-title", "Phantom"));
      addStep("Count", "phantomCount"); addStep("Chance", "phantomChance", (v) => `${v}%`);
      addStep("Vanish Cooldown", "phantomCooldown", (v) => `${v}s`); addStep("Duration", "phantomDuration", (v) => `${v}s`);
      body.appendChild(el("div", "au-role-section-title", "Viper"));
      addStep("Count", "viperCount"); addStep("Chance", "viperChance", (v) => `${v}%`);
      addStep("Dissolve Time", "viperDissolveTime", (v) => `${v}s`);
    }
    modal.appendChild(body);
    bd.appendChild(modal);
  },

  _renderDressModal() {
    const state = this._state;
    const you = state.players.find((p) => p.id === state.youId);
    if (!you) return;
    const taken = new Set(state.players.filter((p) => p.id !== state.youId).map((p) => p.color));
    const bd = this._refs.modalBackdrop;
    bd.textContent = "";
    const modal = el("div", "au-modal");
    const h = el("div", "au-modal-header");
    h.appendChild(el("h3", "au-modal-title", "Customize Crewmate"));
    const c = el("button", "au-btn", "Done"); c.type = "button"; c.addEventListener("click", () => this._closeModal());
    h.appendChild(c); modal.appendChild(h);
    const body = el("div", "au-modal-body");
    const layout = el("div", "au-dress-layout");
    const pvBox = el("div", "au-preview-box");
    const pvCanvas = el("canvas"); pvCanvas.width = 140; pvCanvas.height = 170;
    drawCharacterPreview(pvCanvas, you, this._animT);
    pvBox.appendChild(pvCanvas);

    const ctrls = el("div", ""); ctrls.style.display = "flex"; ctrls.style.flexDirection = "column"; ctrls.style.gap = "10px";
    ctrls.appendChild(el("div", "au-role-section-title", "Color (Unique per room)"));
    const sg = el("div", "au-swatch-grid");
    for (const col of COLORS) {
      const b = el("button", `au-swatch${you.color === col.id ? " is-selected" : ""}`);
      b.type = "button"; b.title = taken.has(col.id) ? `${col.label} (taken)` : col.label;
      b.style.background = `linear-gradient(135deg, ${col.main} 60%, ${col.shadow} 100%)`;
      b.disabled = taken.has(col.id);
      b.addEventListener("click", () => { saveDress({ color: col.id, hat: you.hat, outfit: you.outfit }); this._send("set_dress", { color: col.id }); });
      sg.appendChild(b);
    }
    ctrls.appendChild(sg);

    ctrls.appendChild(el("div", "au-role-section-title", "Hat"));
    const hg = el("div", "au-chip-grid");
    for (const ht of HATS) {
      const b = el("button", `au-chip${you.hat === ht.id ? " is-selected" : ""}`, ht.label);
      b.type = "button";
      b.addEventListener("click", () => { saveDress({ color: you.color, hat: ht.id, outfit: you.outfit }); this._send("set_dress", { hat: ht.id }); });
      hg.appendChild(b);
    }
    ctrls.appendChild(hg);

    ctrls.appendChild(el("div", "au-role-section-title", "Outfit"));
    const og = el("div", "au-chip-grid");
    for (const ofit of OUTFITS) {
      const b = el("button", `au-chip${you.outfit === ofit.id ? " is-selected" : ""}`, ofit.label);
      b.type = "button";
      b.addEventListener("click", () => { saveDress({ color: you.color, hat: you.hat, outfit: ofit.id }); this._send("set_dress", { outfit: ofit.id }); });
      og.appendChild(b);
    }
    ctrls.appendChild(og);
    layout.append(pvBox, ctrls);
    body.appendChild(layout);
    modal.appendChild(body);
    bd.appendChild(modal);
  },
};
