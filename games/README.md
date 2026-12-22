# Game modules

This folder is only an interface in this version. It contains no games.

A game plugs into the room in four small pieces:

1. **Rules**: a shared plain-JS module under `games/<id>/rules.js`. It exports `createInitialState`, `reduce`, and `getPublicState` from the `GameModule` shape in `registry.js`. The same file runs on the Node host and can run on a phone host later. It must not use the DOM, Node-only APIs, storage, or a network.
2. **Initial state**: `createInitialState` receives the players and returns a plain JSON-serializable state. `reduce` takes the current state and one player event and returns the next state. The host is the only place that applies `reduce`.
3. **Events**: `events` lists the names the game accepts. A client sends `{ "type": "game:event", "event": { "name": "...", "data": ... } }`. The host checks that a game is active and that the sender is in the room, then passes the event to the game's `reduce`. A rejected event comes back as a normal `error` message.
4. **UI**: `ui` is a browser-only object with `mount`, `update`, and `unmount`. It receives a container and a small API with `sendEvent` and `getView`. The room owns the transport. The game UI never opens a WebSocket and never uses HTML strings.

Register a finished module in `registry.js`. The room does not import a game directly.

## Room state and transport already reserved for games

- Every room record has `game: { active, id, state }`. It starts as `{ active: false, id: null, state: null }`.
- `welcome` and full room sync messages include this `game` object.
- Client-to-host `game:event` and host-to-client `game:event` / `game:state` message names are reserved in `shared/protocol.js`. They use the same WebSocket JSON transport as chat.
- While `game.active` is false, the room host answers `game:event` with `GAME_NOT_ACTIVE`.

No game, start button, or mock game is included.
