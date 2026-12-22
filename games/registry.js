// Game module registry.
// Each registered module matches the GameModule shape documented in games/README.md.

import { bluffGame } from "./bluff/index.js";
import { imposterGame } from "./imposter/index.js";
import { mafiaGame } from "./mafia/index.js";
import { drawGame } from "./draw/index.js";
import { cambioGame } from "./cambio/index.js";
import { amongUsGame } from "./amongus/index.js";
import { convergenceGame } from "./convergence/index.js";
import { codenamesGame } from "./codenames/index.js";

/** @type {Readonly<Record<string, import("./README.md").GameModule>>} */
export const gameRegistry = Object.freeze({
  [bluffGame.id]: bluffGame,
  [imposterGame.id]: imposterGame,
  [mafiaGame.id]: mafiaGame,
  [drawGame.id]: drawGame,
  [cambioGame.id]: cambioGame,
  [amongUsGame.id]: amongUsGame,
  [convergenceGame.id]: convergenceGame,
  [codenamesGame.id]: codenamesGame,
});
