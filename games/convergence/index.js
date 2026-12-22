// Convergence game module entry point conforming to games/registry.js.

import {
  CONVERGENCE_CONFIG,
  CONVERGENCE_EVENTS,
  createInitialState,
  reduce,
  tick,
  onPlayerLeave,
  getPublicState,
} from "./rules.js";
import { convergenceUI } from "./ui.js";

export const convergenceGame = Object.freeze({
  id: "convergence",
  title: "Convergence",
  minPlayers: CONVERGENCE_CONFIG.MIN_PLAYERS,
  maxPlayers: CONVERGENCE_CONFIG.MAX_PLAYERS,
  events: Object.freeze([
    CONVERGENCE_EVENTS.SUBMIT_WORD,
    CONVERGENCE_EVENTS.PLAY_AGAIN,
  ]),
  createInitialState,
  reduce,
  tick,
  onPlayerLeave,
  getPublicState,
  ui: convergenceUI,
});
