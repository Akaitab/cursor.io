// Among Us GameModule registration.

import { SIM_TICK_MS } from "./config.js";
import {
  AMONGUS_EVENTS,
  createInitialState,
  getPublicState,
  onPlayerLeave,
  reduce,
  tick,
} from "./rules.js";
import { amongUsUI } from "./ui.js";

export const amongUsGame = Object.freeze({
  id: "amongus",
  title: "Among Us",
  minPlayers: 2,
  maxPlayers: 16,
  tickIntervalMs: SIM_TICK_MS, // 20 Hz server simulation tick
  events: AMONGUS_EVENTS,
  createInitialState,
  reduce,
  tick,
  getPublicState,
  onPlayerLeave,
  ui: amongUsUI,
});
