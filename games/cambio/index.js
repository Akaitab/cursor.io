// Cambio (Cabo) game module entry point conforming to games/registry.js.

import {
  CAMBIO_CONFIG,
  CAMBIO_EVENTS,
  createInitialState,
  reduce,
  tick,
  onPlayerLeave,
  getPublicState,
} from "./rules.js";
import { cambioUI } from "./ui.js";

export const cambioGame = Object.freeze({
  id: "cambio",
  title: "Cambio",
  minPlayers: CAMBIO_CONFIG.MIN_PLAYERS,
  maxPlayers: CAMBIO_CONFIG.MAX_PLAYERS,
  events: Object.freeze([
    CAMBIO_EVENTS.READY_PEEK,
    CAMBIO_EVENTS.DRAW,
    CAMBIO_EVENTS.SWAP,
    CAMBIO_EVENTS.DISCARD,
    CAMBIO_EVENTS.CALL_CAMBIO,
    CAMBIO_EVENTS.POWER_PEEK_SELF,
    CAMBIO_EVENTS.POWER_PEEK_OTHER,
    CAMBIO_EVENTS.POWER_BLIND_SWAP,
    CAMBIO_EVENTS.POWER_DISCARD_SELF,
    CAMBIO_EVENTS.POWER_SKIP,
    CAMBIO_EVENTS.STICK,
  ]),
  createInitialState,
  reduce,
  tick,
  onPlayerLeave,
  getPublicState,
  ui: cambioUI,
});
