// Codenames game module entry point conforming to games/registry.js.

import {
  CODENAMES_CONFIG,
  CODENAMES_EVENTS,
  createInitialState,
  reduce,
  tick,
  onPlayerLeave,
  getPublicState,
} from "./rules.js";
import { codenamesUI } from "./ui.js";

export const codenamesGame = Object.freeze({
  id: "codenames",
  title: "Codenames",
  minPlayers: CODENAMES_CONFIG.MIN_PLAYERS,
  maxPlayers: CODENAMES_CONFIG.MAX_PLAYERS,
  events: Object.freeze(Object.values(CODENAMES_EVENTS)),
  createInitialState,
  reduce,
  tick,
  onPlayerLeave,
  getPublicState,
  ui: codenamesUI,
});
