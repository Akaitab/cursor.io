// Game module registry.
//
// This file is deliberately empty: this version has no games. A game plugs in
// by creating a module that matches the shape in games/README.md and adding it
// here under its id, for example:
//
//   import { myGame } from "./my-game/index.js";
//   export const gameRegistry = Object.freeze({ [myGame.id]: myGame });
//
// No game, start button, or placeholder game belongs in the room system.

/**
 * @typedef {Object} GameModule
 * @property {string} id Stable id. It is stored in room.game.id when this game is active.
 * @property {string} title Short name shown to players.
 * @property {string[]} events Event names accepted by this game's rules.
 * @property {(context: {players: Array<{id: string, nickname: string}>, options?: unknown}) => unknown} createInitialState
 *   Return the first plain JSON-serializable game state. Called on the host.
 * @property {(state: unknown, event: {name: string, from: string, data?: unknown}, context: {players: Array<{id: string, nickname: string}>}) => {state: unknown, effects?: unknown[]}} reduce
 *   Pure shared rules. Validate the event, return the next state. Never call transport or DOM code.
 * @property {(state: unknown, viewerId: string) => unknown} getPublicState
 *   Return only the part of the state that this player may see. Sent to clients in room/game sync messages.
 * @property {{ mount: (container: HTMLElement, api: {sendEvent: (name: string, data?: unknown) => void, getView: () => unknown}) => void, update?: (view: unknown) => void, unmount?: () => void }} ui
 *   Browser-only UI hooks. Values shown to players must use plain text (textContent), never HTML strings.
 */

/** @type {Readonly<Record<string, GameModule>>} */
export const gameRegistry = Object.freeze({});
