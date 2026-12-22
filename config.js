// The ONLY place that decides where the room server lives.
//
// When a friend opens the game from a phone hotspot (port 8080),
// automatically connect to that phone's local WebSocket server (port 8081).
// When the Android host app starts a local hotspot, it sets
// window.__LOCAL_WS_URL__ = "ws://127.0.0.1:8081".

export const config = Object.freeze({
  serverUrl: "wss://gameroomio.onrender.com",
  socketPath: "/ws",
});

export function buildWebSocketUrl(serverUrl, socketPath, locationLike) {
  if (!locationLike || !locationLike.host) {
    throw new Error("No page location is available.");
  }

  // Host phone running offline hotspot mode
  if (globalThis.__LOCAL_WS_URL__) {
    return String(globalThis.__LOCAL_WS_URL__);
  }

  // Friend connected to the host phone's hotspot (http://<host-ip>:8080)
  if (locationLike.protocol === "http:" && locationLike.port === "8080") {
    return `ws://${locationLike.hostname}:8081`;
  }

  const securePage = locationLike.protocol === "https:";
  const fallbackScheme = securePage ? "wss:" : "ws:";
  const path = socketPath || "/ws";
  const configured = String(serverUrl || "").trim();

  if (!configured) {
    return `${fallbackScheme}//${locationLike.host}${path}`;
  }

  let raw = configured;
  if (!/^wss?:\/\//i.test(raw)) {
    raw = `${securePage ? "wss://" : "ws://"}${raw.replace(/^https?:\/\//i, "")}`;
  }

  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("config.serverUrl is not a valid server address.");
  }

  // A bare origin such as wss://example.com gets the socket path appended.
  if (!url.pathname || url.pathname === "/") {
    url.pathname = path;
  }
  return url.toString();
}

export function getWebSocketUrl(locationLike = globalThis.location) {
  return buildWebSocketUrl(config.serverUrl, config.socketPath, locationLike);
}
