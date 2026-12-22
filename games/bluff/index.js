// Bluff game module entry point conforming to the GameModule shape in games/registry.js.

import {
  BLUFF_CONFIG,
  BLUFF_EVENTS,
  createInitialState,
  reduce,
  tick,
  onPlayerLeave,
  getPublicState,
} from "./rules.js";
import { bluffUI } from "./ui.js";

export const bluffGame = Object.freeze({
  id: "bluff",
  title: "Bluff",
  minPlayers: BLUFF_CONFIG.MIN_PLAYERS,
  maxPlayers: BLUFF_CONFIG.MAX_PLAYERS,
  events: Object.freeze([BLUFF_EVENTS.PLAY, BLUFF_EVENTS.CALL_BLUFF, BLUFF_EVENTS.PASS]),
  createInitialState,
  reduce,
  tick,
  onPlayerLeave,
  getPublicState,
  ui: bluffUI,
});
