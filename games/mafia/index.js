// Mafia game module entry point conforming to games/registry.js.

import {
  MAFIA_CONFIG,
  MAFIA_EVENTS,
  createInitialState,
  reduce,
  tick,
  onPlayerLeave,
  getPublicState,
} from "./rules.js";
import { mafiaUI } from "./ui.js";

export const mafiaGame = Object.freeze({
  id: "mafia",
  title: "Mafia",
  minPlayers: MAFIA_CONFIG.MIN_PLAYERS,
  maxPlayers: MAFIA_CONFIG.MAX_PLAYERS,
  events: Object.freeze([
    MAFIA_EVENTS.MAFIA_KILL,
    MAFIA_EVENTS.DOCTOR_SAVE,
    MAFIA_EVENTS.START_VOTING,
    MAFIA_EVENTS.VOTE,
    MAFIA_EVENTS.FINISH_VOTING,
  ]),
  createInitialState,
  reduce,
  tick,
  onPlayerLeave,
  getPublicState,
  ui: mafiaUI,
});
