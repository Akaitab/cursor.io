// Offline Android Hotspot host bridge.
// Runs only when loaded inside the Capacitor Android app.
import { createRoomHost } from "../shared/room.js";
import { gameRegistry } from "../games/registry.js";
import { PROTOCOL, ERROR_CODES, ERROR_MESSAGES, SERVER_MESSAGE_TYPES } from "../shared/protocol.js";

function randomFloat() {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return arr[0] / 0x100000000;
}

function makeToken() {
  const arr = new Uint8Array(24);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function initLocalHost() {
  const plugin = globalThis.Capacitor?.Plugins?.LocalHost;
  if (!plugin) return; // Normal browser — do nothing

  // Hide the APK download link when already running inside the Android app.
  document.getElementById("download-apk-link")?.setAttribute("hidden", "");

  let roomHost = null;
  let sweepTimer = null;
  let realtimeTimer = null;
  let active = false;

  const bar = document.createElement("div");
  bar.style.cssText = [
    "position:fixed",
    "left:12px",
    "right:12px",
    "bottom:12px",
    "z-index:9999",
    "background:#111827",
    "color:#f9fafb",
    "border:1px solid #374151",
    "border-radius:14px",
    "padding:10px 12px",
    "font-family:system-ui,sans-serif",
    "font-size:13px",
    "box-shadow:0 8px 24px rgba(0,0,0,0.4)",
    "display:flex",
    "flex-direction:column",
    "gap:6px",
  ].join(";");

  const row = document.createElement("div");
  row.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;";

  const statusText = document.createElement("span");
  statusText.textContent = "Offline Hotspot: Off";

  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.textContent = "Start Hotspot";
  toggleBtn.style.cssText = [
    "background:#2563eb",
    "color:#fff",
    "border:none",
    "border-radius:10px",
    "padding:8px 12px",
    "font-weight:600",
    "font-size:13px",
    "cursor:pointer",
  ].join(";");

  const info = document.createElement("div");
  info.style.cssText = "display:none;line-height:1.4;color:#d1d5db;word-break:break-all;";

  const lineWifi = document.createElement("div");
  const linePass = document.createElement("div");
  const lineUrl = document.createElement("div");
  info.append(lineWifi, linePass, lineUrl);

  row.append(statusText, toggleBtn);
  bar.append(row, info);
  document.body.appendChild(bar);

  function deliver(result) {
    if (!result) return;
    for (const item of result.deliveries || []) {
      plugin.sendToClient({ clientId: item.to, data: JSON.stringify(item.message) });
    }
    for (const item of result.closes || []) {
      plugin.closeClient({ clientId: item.to });
    }
  }

  function startRoomEngine() {
    if (roomHost) return;
    roomHost = createRoomHost({
      graceMs: PROTOCOL.PLAYER_GRACE_MS,
      games: gameRegistry,
      random: randomFloat,
      makeToken,
      onError: (err) => console.error("[local-host]", err),
    });

    sweepTimer = setInterval(() => {
      if (roomHost) {
        deliver(roomHost.sweep());
        deliver(roomHost.tick());
      }
    }, 1000);

    realtimeTimer = setInterval(() => {
      if (roomHost && typeof roomHost.tickRealtime === "function") {
        deliver(roomHost.tickRealtime());
      }
    }, 50);
  }

  function stopRoomEngine() {
    if (sweepTimer) { clearInterval(sweepTimer); sweepTimer = null; }
    if (realtimeTimer) { clearInterval(realtimeTimer); realtimeTimer = null; }
    roomHost = null;
  }

  plugin.addListener("wsMessage", ({ clientId, data }) => {
    if (!roomHost) return;
    let message;
    try {
      message = JSON.parse(data);
    } catch {
      plugin.sendToClient({
        clientId,
        data: JSON.stringify({
          type: SERVER_MESSAGE_TYPES.ERROR,
          code: ERROR_CODES.BAD_MESSAGE,
          message: ERROR_MESSAGES[ERROR_CODES.BAD_MESSAGE],
        }),
      });
      return;
    }
    deliver(roomHost.handle(clientId, message));
  });

  plugin.addListener("wsClose", ({ clientId }) => {
    if (roomHost) deliver(roomHost.disconnect(clientId));
  });

  async function waitForIp(initialIp) {
    if (initialIp) return initialIp;
    for (let i = 0; i < 10; i += 1) {
      await new Promise((r) => setTimeout(r, 400));
      try {
        const res = await plugin.getHotspotIp();
        if (res && res.ip) return res.ip;
      } catch {}
    }
    return "";
  }

  toggleBtn.addEventListener("click", async () => {
    toggleBtn.disabled = true;
    try {
      if (!active) {
        statusText.textContent = "Starting hotspot...";
        const res = await plugin.startHotspot();
        const ip = await waitForIp(res.ip);
        startRoomEngine();
        globalThis.__LOCAL_WS_URL__ = `ws://127.0.0.1:${res.wsPort || 8081}`;
        active = true;
        statusText.textContent = "Offline Hotspot: ON";
        toggleBtn.textContent = "Stop Hotspot";
        toggleBtn.style.background = "#dc2626";
        lineWifi.textContent = `Wi-Fi: ${res.ssid || "(unknown)"}`;
        linePass.textContent = `Password: ${res.password || "(none)"}`;
        lineUrl.textContent = ip
          ? `Friends open: http://${ip}:${res.httpPort || 8080}`
          : "IP not found yet — check hotspot settings";
        info.style.display = "block";
      } else {
        await plugin.stopHotspot();
        stopRoomEngine();
        delete globalThis.__LOCAL_WS_URL__;
        active = false;
        statusText.textContent = "Offline Hotspot: Off";
        toggleBtn.textContent = "Start Hotspot";
        toggleBtn.style.background = "#2563eb";
        info.style.display = "none";
      }
    } catch (err) {
      statusText.textContent = err?.message || "Could not start hotspot";
    } finally {
      toggleBtn.disabled = false;
    }
  });
}
