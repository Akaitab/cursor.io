# Game Room

A phone-first multiplayer room foundation: create or join a room with a short code, manage players, and chat. This version has **no games** and no game start button. It contains only the room system, chat, and an empty interface for games to plug in later.

No build step, no npm dependencies, no CDNs, no external fonts, no analytics, no database, and no accounts.

## Limits and defaults

| Rule | Default |
| --- | --- |
| Room code | 5 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no `O`, `0`, `I` or `1`) |
| Players per room | 16 |
| Nickname | 1 to 20 characters, trimmed, unique in the room (case-insensitive) |
| Chat message | 1 to 300 characters |
| Chat rate limit | 5 messages per 5 seconds, per player |
| Chat history | Last 50 messages (chat and system messages together) |
| Disconnect grace | 60 seconds (`PLAYER_GRACE_MS` on the server) |
| WebSocket message cap | 8 KB |
| Server cleanup sweep | Every 1 second, plus before each event |
| Heartbeat | Every 30 seconds |

## Files

```text
.
├── index.html                 Home screen and lobby markup
├── styles.css                 Phone-first styles, all local
├── config.js                  The only server-address setting
├── manifest.webmanifest       PWA manifest
├── sw.js                      Service worker (caches the whole app shell)
├── icons/                     Local PNG icons (192, 512, maskable, Apple touch)
├── client/
│   ├── app.js                 Entry point: wires UI and controller
│   ├── ui.js                  Screen rendering, player list, dialogs
│   ├── chat.js                Chat log and message form (textContent only)
│   ├── room-controller.js     Client state, token handling, auto-reconnect
│   ├── transport.js           The only frontend file that creates a WebSocket
│   └── storage.js             Safe localStorage wrapper
├── shared/
│   ├── protocol.js            Message names, limits, error codes, builders
│   └── room.js                Pure room and chat rules (works in Node or browser)
├── games/
│   ├── README.md              How a game plugs in later
│   └── registry.js            Empty game registry and shape docs (no game code)
├── server/
│   └── server.js              Standalone Node WebSocket host (built-in modules only)
├── tests/                     Node built-in test runner checks
├── package.json               Scripts only; no dependencies
├── .vercelignore              Keeps server/tests/docs out of the static deploy
└── README.md
```

## Architecture

- **Host-authoritative.** `shared/room.js` has one host object that owns every room: players, owner, chat history, reconnect timers, and the reserved game slot. Clients send small JSON events and receive small JSON messages. Online, the host runs inside `server/server.js`. A phone can run the same object later.
- **Logic is separate from transport.** The room module never calls a WebSocket, timer, `document`, or Node API. It takes an event in and returns plain JSON deliveries and close orders. The browser transport implements `connect`, `send`, `onMessage`, and `disconnect` (plus open/close hooks for reconnect). A future phone-host transport can implement the same interface.
- **Pure shared logic.** Both the browser and the server import `shared/room.js`. State is plain in-memory objects: room code, owner id, players, messages, counters, and `game: { active, id, state }`. No database is used.
- **Tokens.** The host creates a secret token for each player and sends it only to that player in the `welcome` message. Tokens never appear in room state sent to other players. The browser keeps one identity in `localStorage`.
- **Small messages.**
  - Full state + history goes only to a joining or returning player (`welcome`).
  - Existing players get only the new chat/system message or the small player list (max 16).
  - On disconnect, a slot is held for the grace period. During that time the player shows as `Disconnected / Waiting to reconnect`.
  - The browser reconnects with backoff (0.4s, 0.8s, 1.6s, 3.2s, then 5s). A valid token gets the same player id, owner status, and history. After the grace period the slot is removed.
  - A new connection with the same token replaces the old socket (for example, a second tab). The old socket is closed with code `4001`.
- **Ownership.** The first player owns the room. When the owner leaves or expires, ownership goes to the next connected player in join order. If nobody is connected, it goes to the next slot in join order.
- **Chat safety.** Every dynamic value is written with `textContent`. No client file uses `innerHTML`, HTML strings, `eval`, or similar. A static test enforces this.
- **Room cleanup.** A room is deleted immediately when its last player leaves. If its last player disconnects, the room is kept for the grace period, then deleted by the sweep.
- **Server without packages.** `server/server.js` implements the needed part of the WebSocket protocol with Node built-ins: handshake, masked client frames, text frames, fragments, ping/pong, close frames, 8 KB limit, and a 30-second heartbeat.

### Why this is ready for a phone-only offline host later

- Room rules live in `shared/room.js` and have no server-only dependency.
- `client/transport.js` is the only network file in the frontend. `config.js` can point it at any origin, including a local phone.
- With no `serverUrl` set, the page connects to `location.host` using `ws://` on an HTTP page and `wss://` on an HTTPS page.
- A phone host would import `shared/room.js`, put it behind a local transport, and serve these static files on its hotspot. WebSockets would flow over the local network only.

This version does **not** host rooms from a phone. That offline mode is a later step. The online server can also serve the static files so you can test from a phone on the same Wi-Fi now.

## Run locally

Requirements: Node.js 22 or newer. There are no dependencies, so no install step is needed.

```bash
npm start
```

The server prints:

```text
This computer: http://localhost:3005
Phone (same Wi-Fi): http://192.168.x.x:3005
```

On the computer, open `http://localhost:3005`. On a phone connected to the same Wi-Fi, open the printed `Phone` address. If the phone cannot connect, allow port `3005` through the computer firewall.

Notes:

- The bundled server serves both the static site and `/ws`, so local phone testing needs no config change.
- Rooms live in memory. Restarting the server removes all rooms.
- Plain `http://192.168.x.x` is not a secure origin for service workers. The room and chat work there, but install/offline caching needs HTTPS (for example, the Vercel deployment) or `localhost`.
- Optional server settings: `PORT` (default `3005`), `HOST` (default `0.0.0.0`), `PLAYER_GRACE_MS` (default `60000`), `SERVE_STATIC=0` (WebSocket and `/health` only).

## How to test

Open two browser profiles (for example, a normal window and a private window), or use two phones on the same Wi-Fi. Use different profiles because each profile stores one player identity.

### 1. Create and owner

1. Enter a nickname and select **Create room**.
2. Check the lobby shows a 5-character code, the room code has no `O`, `0`, `I` or `1`, and you have the **Owner** and **You** markers.
3. Check the first system message says that you created the room.
4. Check the chat input, counter (`0 / 300`), and player count (`1 / 16`) are visible.

### 2. Join and duplicate nicknames

1. In the second profile, select **Join room**, enter the code in lowercase or with spaces, and use another nickname. Check that the code is accepted and you enter the lobby.
2. In the first profile, check the second player appears, the player count changes, and "X joined." appears.
3. In a third profile, join the same room with the same nickname but different letter case (for example `ALICE` when `Alice` exists).
4. Check the error says **"That nickname is already taken in this room."** The form stays open and keeps the code and nickname so you can edit the name and submit again.
5. Try a bad code such as `AAOAA` or `12345`. The form says room codes have 5 characters and never use `O`, `0`, `I` or `1`.
6. Try a valid-format code for a room that does not exist (for example `AAAAA` if unused). Check the error says **"Room not found. Check the code and try again."**

### 3. Chat, limits and safety

1. Send a short message from each player. Check both lobbies show it with the right nickname and time, and your own messages are right-aligned.
2. Send this as a message: `<b>hello</b> <img src=x onerror=alert(1)>`. Check that it appears as literal text, does not turn bold, adds no image, and shows no alert.
3. Send 6 messages quickly from one profile. Check the 6th gets **"You are sending messages too fast. Wait a moment."** and the other player does not receive it. Wait 5 seconds and check messages work again.
4. Leave and rejoin as a new player (or send enough messages over time to pass 50). Check the welcome chat shows only the last 50 messages, and a reconnecting player gets that history too.
5. Empty input cannot be sent. The input stops at 300 characters and the server rejects anything longer.

### 4. Reconnect and resume

**Quick socket drop (automatic reconnect):**

1. With two players in the room, drop the second player's connection without leaving: turn on Airplane Mode for about 5 seconds, or close the second tab completely.
2. Check the other player sees a **Disconnected** badge and "X disconnected.".
3. Restore the network, or reopen the page in the same browser profile.
4. Check the returning player gets the same slot, nickname, owner status, and chat history. The other player sees "X reconnected." and the Disconnected badge disappears.
5. Check the returning player's own page briefly shows **"Connection lost. Reconnecting..."**, a disabled chat input, and the **Reconnecting** pill during a socket drop, then returns to **Connected**.

**Grace period:**

1. Keep the second player away for more than 60 seconds (default).
2. Check the other player sees "X left." and the player is removed. If X was the owner, ownership passes.
3. Reopen the second player's page. The old token is rejected. The page returns home with a notice (room not found or nickname taken) instead of looping. If the room still exists and the name is free, that player can join again as a new player.
4. Tune the window with `PLAYER_GRACE_MS` if needed.

### 5. Kick and ownership

1. As the owner, check every other player row has a **Kick** button. Non-owners do not see Kick buttons.
2. Select **Kick** on a player and accept the confirmation.
3. Check the kicked player's browser returns home with **"You were kicked from the room by the owner."**. The kicked player's stored token is cleared.
4. Check remaining players see "X was kicked.", the player row disappears, and the count drops.
5. Check the kicked player's old token does not resume the slot. That browser can join again only as a new player, if there is room and the name is free.
6. As the owner, select **Leave room**. Check the next connected player gets the **Owner** badge and "X is now the room owner.", and can now kick.
7. Check a non-owner cannot kick anyone. The owner cannot see a Kick button on their own row.

### 6. Full room

- Automated check: `npm test` runs **"full room rejects the 17th player, but a valid token still resumes its slot"** and the WebSocket flow test. These join 16 players, check the 17th gets **"This room is full (16 players)."**, then check that a disconnected player's saved token still gets back in while the room is full.
- Manual check: join 16 separate private windows/profiles to one room. In a 17th, try to join. Check the error is **"This room is full (16 players)."**.
- While full, close one player's tab and reopen it in the same profile within 60 seconds. Check that player gets back into the same slot.
- Keep that slot disconnected past the grace period, then join from the 17th profile. Check the new player gets in and the old name is gone.

### 7. Leave and room cleanup

1. Have every player select **Leave room**. The owner leaving passes ownership as players remain.
2. After the last player leaves, try to join with that code from another profile. Check the error is **"Room not found. Check the code and try again."**
3. Disconnect the last player without leaving. Check the room survives for 60 seconds, then is removed. `http://localhost:3005/health` shows `{"ok":true,"rooms":0,"players":0}` when all rooms are gone. The WebSocket cleanup test also checks this automatically.

### Automated tests

```bash
npm test
```

The suite uses only Node's built-in test runner and runs without installing packages. It covers:

- Room codes, create/join, owner, limits, duplicate names, full room, kick, ownership transfer.
- Disconnect marking, grace expiry, token resume, stale close events, duplicate-tab replacement.
- Chat validation, history, rate limit, plain-text payloads, empty-room cleanup.
- Reserved game events and malformed messages.
- Real WebSocket server: static files, health, framing, invalid JSON, oversized messages, reconnect, kick, leave, sweep cleanup.
- Browser client: form errors, reconnect backoff, kicked/replaced handling, boot resume.
- Static checks: no HTML injection sinks, only transport uses WebSocket, local imports/assets, icons, service worker asset list, no game UI.

## Configure the server address

Edit only `config.js`:

```js
export const config = Object.freeze({
  serverUrl: "", // e.g. "wss://your-room-server.onrender.com"
  socketPath: "/ws",
});
```

- **Empty `serverUrl`:** use the page's own origin (`location.host`) and `/ws`. Use `wss://` on an HTTPS page and `ws://` on an HTTP page. This is what local Wi-Fi testing uses.
- **Online deployment:** put the WebSocket server origin here. If you leave out the scheme, the page protocol chooses `wss://` on HTTPS and `ws://` on HTTP. On an HTTPS page, the server must support `wss://`.
- A server deployed at `https://room-server.onrender.com` becomes `wss://room-server.onrender.com/ws`. Only the origin is needed.

When you change cached frontend files, bump `CACHE_VERSION` in `sw.js` so installed PWAs fetch the new files.

## Deploy the frontend to Vercel

1. Push this folder to GitHub.
2. Import the repository in Vercel.
3. Framework preset: **Other**. Build command: leave empty. Output directory: leave the default (repository root). This is plain static HTML/CSS/JS.
4. Deploy. Vercel serves `index.html`, `styles.css`, `config.js`, `client/`, `shared/`, `games/`, `icons/`, `manifest.webmanifest`, and `sw.js` with relative paths. `.vercelignore` keeps `server/`, `tests/`, and docs out of the static deploy.
5. Edit `config.js` with your WebSocket server address and redeploy.

## Deploy the room server to Render or Railway

Use the repository root as the service root. The server imports `../shared/room.js`, so deploying only the `server/` folder will not work.

- Build command: none needed. If the host requires one, `npm install` is harmless because there are no dependencies.
- Start command: `node server/server.js`.
- Health check path: `/health`.
- The host sets `PORT`; the server reads it. It binds `0.0.0.0` by default.
- Optional environment variables:
  - `PLAYER_GRACE_MS=60000` — reconnect grace window in milliseconds.
  - `SERVE_STATIC=0` — serve only `/ws` and `/health`; do not serve the static files from this host.
- Use the host's HTTPS address in `config.js` as `wss://...`.

Rooms are in memory on one server process. A restart clears rooms, and running several server instances would not share rooms. That is fine for this first version; a shared store can be added later if needed.

## Game modules

No game exists in this version. Read [games/README.md](games/README.md) for the plug-in contract. In short:

- `games/registry.js` is an empty, frozen registry with JSDoc for the module shape.
- A future module supplies shared rules (`createInitialState`, `reduce`, `getPublicState`), an accepted-event list, and browser-only UI hooks.
- Every room record already has `game: { active, id, state }`, which starts inactive and travels in full room syncs.
- `game:event` and `game:state` are reserved JSON message names in `shared/protocol.js` and use the same transport as chat. While no game is active, the host answers `game:event` with `GAME_NOT_ACTIVE`.
