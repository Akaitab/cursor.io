// Imposter game module entry point conforming to games/registry.js.

import {
  IMPOSTER_CONFIG,
  IMPOSTER_EVENTS,
  createInitialState,
  reduce,
  tick,
  onPlayerLeave,
  getPublicState,
} from "./rules.js";
import { imposterUI } from "./ui.js";

export const imposterGame = Object.freeze({
  id: "imposter",
  title: "Imposter",
  minPlayers: IMPOSTER_CONFIG.MIN_PLAYERS,
  maxPlayers: IMPOSTER_CONFIG.MAX_PLAYERS,
  events: Object.freeze([
    IMPOSTER_EVENTS.START_VOTING,
    IMPOSTER_EVENTS.VOTE,
    IMPOSTER_EVENTS.FINISH_VOTING,
    IMPOSTER_EVENTS.RPS_CHOICE,
    IMPOSTER_EVENTS.GUESS_WORD,
  ]),
  createInitialState,
  reduce,
  tick,
  onPlayerLeave,
  getPublicState,
  ui: imposterUI,
});
