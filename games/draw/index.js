// Draw & Guess game module entry point conforming to games/registry.js.

import {
  DRAW_CONFIG,
  DRAW_EVENTS,
  createInitialState,
  reduce,
  tick,
  onPlayerLeave,
  getPublicState,
} from "./rules.js";
import { drawUI } from "./ui.js";

export const drawGame = Object.freeze({
  id: "draw",
  title: "Pictorial",
  minPlayers: DRAW_CONFIG.MIN_PLAYERS,
  maxPlayers: DRAW_CONFIG.MAX_PLAYERS,
  events: Object.freeze([
    DRAW_EVENTS.CHOOSE_WORD,
    DRAW_EVENTS.STROKE,
    DRAW_EVENTS.FILL,
    DRAW_EVENTS.UNDO,
    DRAW_EVENTS.CLEAR_CANVAS,
    DRAW_EVENTS.GUESS,
  ]),
  createInitialState,
  reduce,
  tick,
  onPlayerLeave,
  getPublicState,
  ui: drawUI,
});
