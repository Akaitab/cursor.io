// Standalone room host for online play.
//
// - Uses only Node built-in modules. No npm dependencies.
// - Implements the small part of RFC 6455 (WebSocket) this app needs.
// - Moves JSON messages between sockets and shared/room.js.
// - Serves the static frontend too, which makes local phone testing one command.
//
// Deploy this from the repository root: node server/server.js

import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import { createRoomHost } from "../shared/room.js";
import { gameRegistry } from "../games/registry.js";
import {
  PROTOCOL,
  ERROR_CODES,
  ERROR_MESSAGES,
  SERVER_MESSAGE_TYPES,
} from "../shared/protocol.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "..");

const WS_PATH = "/ws";
const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_MESSAGE_BYTES = 128 * 1024;
const HEARTBEAT_MS = 30_000;
const SWEEP_MS = 1_000;
const REALTIME_TICK_MS = 50; // 20 Hz for real-time game modules

const MIME_TYPES = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml; charset=utf-8",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
});

function parseNonNegativeInt(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function sendHttpText(res, status, text, extraHeaders = {}) {
  const body = Buffer.from(text, "utf8");
  res.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": body.length,
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders,
  });
  res.end(body);
}

function sendHttpJson(res, status, value) {
  const body = Buffer.from(JSON.stringify(value), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

function rejectUpgrade(socket, status, reason) {
  if (socket.destroyed) return;
  socket.write(
    `HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
  );
  socket.destroy();
}

// Minimal WebSocket connection. Client frames must be masked. Text messages only.
function createSocketConnection(clientId, socket, initialData, callbacks) {
  let buffer = Buffer.alloc(0);
  let fragments = [];
  let fragmentOpcode = null;
  let fragmentedLength = 0;
  let closeSent = false;
  let stopped = false;
  let notified = false;
  let alive = true;

  function writeFrame(opcode, payload = Buffer.alloc(0)) {
    if (socket.destroyed || !socket.writable) return false;
    const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
    let header;
    if (data.length < 126) {
      header = Buffer.alloc(2);
      header[1] = data.length;
    } else if (data.length <= 0xffff) {
      header = Buffer.alloc(4);
      header[1] = 126;
      header.writeUInt16BE(data.length, 2);
    } else {
      header = Buffer.alloc(10);
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(data.length), 2);
    }
    header[0] = 0x80 | opcode;
    try {
      socket.write(Buffer.concat([header, data]));
      return true;
    } catch {
      return false;
    }
  }

  function sendJson(message) {
    if (closeSent || stopped) return false;
    let text;
    try {
      text = JSON.stringify(message);
    } catch {
      return false;
    }
    return writeFrame(0x1, Buffer.from(text, "utf8"));
  }

  function close(code = 1000, reason = "") {
    if (closeSent) return;
    closeSent = true;
    stopped = true;
    const reasonBuffer = Buffer.from(String(reason), "utf8").subarray(0, 123);
    const payload = Buffer.alloc(2 + reasonBuffer.length);
    payload.writeUInt16BE(code, 0);
    reasonBuffer.copy(payload, 2);
    writeFrame(0x8, payload);
    socket.end();
  }

  function protocolClose(code, reason) {
    close(code, reason);
  }

  function echoClose(payload) {
    stopped = true;
    if (!closeSent) {
      closeSent = true;
      writeFrame(0x8, payload.length <= 125 ? payload : Buffer.alloc(0));
    }
    socket.end();
  }

  function notifyClosed() {
    if (notified) return;
    notified = true;
    callbacks.onClose();
  }

  function handleControlFrame(opcode, payload) {
    if (opcode === 0x8) {
      if (payload.length === 1) {
        protocolClose(1002, "Invalid close frame");
        return;
      }
      echoClose(payload);
      return;
    }
    if (opcode === 0x9) {
      writeFrame(0xa, payload);
      return;
    }
    // Opcode 0xA is a pong. Receiving it already marked the connection alive.
  }

  function processBuffer() {
    while (!stopped && buffer.length >= 2) {
      const first = buffer[0];
      const second = buffer[1];
      const fin = (first & 0x80) !== 0;
      const rsv = first & 0x70;
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let length = second & 0x7f;
      let offset = 2;

      if (rsv !== 0) {
        protocolClose(1002, "Reserved bits set");
        return;
      }
      if (!masked) {
        protocolClose(1002, "Client frames must be masked");
        return;
      }

      if (length === 126) {
        if (buffer.length < 4) return;
        length = buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (buffer.length < 10) return;
        const large = buffer.readBigUInt64BE(2);
        if (large > BigInt(MAX_MESSAGE_BYTES)) {
          protocolClose(1009, "Message too big");
          return;
        }
        length = Number(large);
        offset = 10;
      }

      const isControl = opcode >= 0x8;
      if (isControl && (!fin || length > 125)) {
        protocolClose(1002, "Invalid control frame");
        return;
      }
      if (length > MAX_MESSAGE_BYTES) {
        protocolClose(1009, "Message too big");
        return;
      }
      if (buffer.length < offset + 4 + length) return;

      const mask = buffer.subarray(offset, offset + 4);
      offset += 4;
      const payload = Buffer.allocUnsafe(length);
      for (let i = 0; i < length; i += 1) payload[i] = buffer[offset + i] ^ mask[i & 3];
      buffer = buffer.subarray(offset + length);

      if (isControl) {
        handleControlFrame(opcode, payload);
        if (opcode === 0x8) return;
        continue;
      }

      if (opcode === 0x1 || opcode === 0x2) {
        if (fragmentOpcode !== null) {
          protocolClose(1002, "Unexpected data frame");
          return;
        }
        if (opcode === 0x2) {
          protocolClose(1003, "Text messages only");
          return;
        }
        fragments = [payload];
        fragmentedLength = payload.length;
        fragmentOpcode = 0x1;
        if (fin) {
          const complete = payload;
          fragments = [];
          fragmentOpcode = null;
          fragmentedLength = 0;
          if (stopped || closeSent) return;
          callbacks.onText(complete.toString("utf8"));
        }
        continue;
      }

      if (opcode === 0x0) {
        if (fragmentOpcode === null) {
          protocolClose(1002, "Unexpected continuation frame");
          return;
        }
        fragmentedLength += payload.length;
        if (fragmentedLength > MAX_MESSAGE_BYTES) {
          protocolClose(1009, "Message too big");
          return;
        }
        fragments.push(payload);
        if (fin) {
          const complete = Buffer.concat(fragments, fragmentedLength);
          fragments = [];
          fragmentOpcode = null;
          fragmentedLength = 0;
          if (stopped || closeSent) return;
          callbacks.onText(complete.toString("utf8"));
        }
        continue;
      }

      protocolClose(1002, "Unknown opcode");
      return;
    }
  }

  socket.on("data", (chunk) => {
    if (stopped || socket.destroyed) return;
    alive = true;
    buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk]);
    try {
      processBuffer();
    } catch {
      protocolClose(1011, "Server error");
    }
  });

  socket.on("close", notifyClosed);
  socket.on("error", () => {
    socket.destroy();
  });

  if (initialData && initialData.length > 0) {
    // Let the caller finish registering this connection before any frame runs.
    queueMicrotask(() => {
      if (stopped || socket.destroyed) return;
      buffer = Buffer.concat([Buffer.from(initialData), buffer]);
      try {
        processBuffer();
      } catch {
        protocolClose(1011, "Server error");
      }
    });
  }

  return {
    clientId,
    sendJson,
    close,
    ping() {
      if (!closeSent && !socket.destroyed) writeFrame(0x9, Buffer.alloc(0));
    },
    terminate() {
      stopped = true;
      closeSent = true;
      socket.destroy();
    },
    get alive() {
      return alive;
    },
    set alive(value) {
      alive = Boolean(value);
    },
    get open() {
      return !closeSent && !stopped && !socket.destroyed;
    },
  };
}

export async function startServer(options = {}) {
  const envPort = Number.parseInt(process.env.PORT ?? "", 10);
  const requestedPort = options.port !== undefined
    ? options.port
    : (Number.isFinite(envPort) ? envPort : 3005);
  const listenHost = options.host ?? process.env.HOST ?? "0.0.0.0";
  const graceMs = options.graceMs
    ?? parseNonNegativeInt(process.env.PLAYER_GRACE_MS, PROTOCOL.PLAYER_GRACE_MS);
  const serveStatic = options.serveStatic ?? process.env.SERVE_STATIC !== "0";
  const staticRoot = path.resolve(options.staticRoot ?? PROJECT_ROOT);
  const quiet = options.quiet ?? false;
  const log = (...args) => { if (!quiet) console.log(...args); };

  const clients = new Map();
  const roomHost = createRoomHost({
    graceMs,
    games: gameRegistry,
    random: () => crypto.randomBytes(4).readUInt32BE(0) / 0x100000000,
    makeToken: () => crypto.randomBytes(24).toString("hex"),
    onError: (error) => {
      if (!quiet) console.error("[room] internal error:", error);
    },
  });
  let nextClientNumber = 1;
  let stopped = false;

  function deliver(result) {
    if (!result) return;
    for (const item of result.deliveries) {
      const client = clients.get(item.to);
      if (client) client.sendJson(item.message);
    }
    for (const item of result.closes) {
      const client = clients.get(item.to);
      if (client) client.close(item.code, item.reason);
    }
  }

  function handleClientText(client, text) {
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      client.sendJson({
        type: SERVER_MESSAGE_TYPES.ERROR,
        code: ERROR_CODES.BAD_MESSAGE,
        message: ERROR_MESSAGES[ERROR_CODES.BAD_MESSAGE],
      });
      return;
    }
    deliver(roomHost.handle(client.clientId, message));
  }

  async function serveStaticFile(req, res, pathname) {
    let decoded;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      sendHttpText(res, 400, "Bad request.");
      return;
    }

    if (decoded.includes("\0")) {
      sendHttpText(res, 400, "Bad request.");
      return;
    }
    if (decoded === "/") decoded = "/index.html";

    const relativePath = decoded.replace(/^\/+/, "");
    const segments = relativePath.split("/");
    if (segments.some((segment) => segment === ".." || segment.startsWith(".") || segment === "node_modules")) {
      sendHttpText(res, 404, "Not found.");
      return;
    }

    let filePath = path.resolve(staticRoot, relativePath);
    if (filePath !== staticRoot && !filePath.startsWith(`${staticRoot}${path.sep}`)) {
      sendHttpText(res, 403, "Forbidden.");
      return;
    }

    let stat;
    try {
      stat = await fsp.stat(filePath);
      if (stat.isDirectory()) {
        filePath = path.join(filePath, "index.html");
        stat = await fsp.stat(filePath);
      }
    } catch {
      sendHttpText(res, 404, "Not found.");
      return;
    }
    if (!stat.isFile()) {
      sendHttpText(res, 404, "Not found.");
      return;
    }

    const extension = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[extension] || "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": stat.size,
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }

    const stream = fs.createReadStream(filePath);
    stream.on("error", () => res.destroy());
    stream.pipe(res);
  }

  const server = http.createServer((req, res) => {
    let url;
    try {
      url = new URL(req.url || "/", "http://localhost");
    } catch {
      sendHttpText(res, 400, "Bad request.");
      return;
    }

    if (url.pathname === "/health") {
      if (req.method !== "GET" && req.method !== "HEAD") {
        sendHttpText(res, 405, "Method not allowed.", { Allow: "GET, HEAD" });
        return;
      }
      sendHttpJson(res, 200, {
        ok: true,
        rooms: roomHost.getRoomCount(),
        players: Object.values(roomHost.inspectRooms())
          .reduce((total, room) => total + room.players.length, 0),
      });
      return;
    }

    if (!serveStatic) {
      sendHttpText(res, 404, "Not found.");
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      sendHttpText(res, 405, "Method not allowed.", { Allow: "GET, HEAD" });
      return;
    }
    serveStaticFile(req, res, url.pathname).catch(() => {
      if (!res.headersSent) sendHttpText(res, 500, "Server error.");
      else res.destroy();
    });
  });

  server.on("clientError", (_error, socket) => {
    if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
  });

  server.on("upgrade", (req, socket, head) => {
    let url;
    try {
      url = new URL(req.url || "/", "http://localhost");
    } catch {
      rejectUpgrade(socket, 400, "Bad Request");
      return;
    }
    if (url.pathname !== WS_PATH) {
      rejectUpgrade(socket, 404, "Not Found");
      return;
    }

    const upgradeHeader = String(req.headers.upgrade || "").toLowerCase();
    const key = req.headers["sec-websocket-key"];
    const version = String(req.headers["sec-websocket-version"] || "");
    if (upgradeHeader !== "websocket" || typeof key !== "string" || key.length === 0 || version !== "13") {
      rejectUpgrade(socket, 400, "Bad Request");
      return;
    }

    const accept = crypto.createHash("sha1").update(`${key}${WS_GUID}`).digest("base64");
    socket.setNoDelay(true);
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\n"
      + "Upgrade: websocket\r\n"
      + "Connection: Upgrade\r\n"
      + `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );

    const clientId = `c${nextClientNumber}`;
    nextClientNumber += 1;
    let client;
    client = createSocketConnection(clientId, socket, head, {
      onText: (text) => handleClientText(client, text),
      onClose: () => {
        if (clients.get(clientId) === client) clients.delete(clientId);
        deliver(roomHost.disconnect(clientId));
      },
    });
    clients.set(clientId, client);
  });

  await new Promise((resolve, reject) => {
    const onError = (error) => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(requestedPort, listenHost);
  });

  const address = server.address();
  const actualPort = address && typeof address === "object" ? address.port : requestedPort;

  const sweepTimer = setInterval(() => {
    if (!stopped) {
      deliver(roomHost.sweep());
      deliver(roomHost.tick());
    }
  }, SWEEP_MS);
  if (typeof sweepTimer.unref === "function") sweepTimer.unref();

  const realtimeTimer = setInterval(() => {
    if (!stopped && typeof roomHost.tickRealtime === "function") {
      deliver(roomHost.tickRealtime());
    }
  }, REALTIME_TICK_MS);
  if (typeof realtimeTimer.unref === "function") realtimeTimer.unref();

  const heartbeatTimer = setInterval(() => {
    if (stopped) return;
    for (const client of clients.values()) {
      if (!client.alive) {
        client.terminate();
        continue;
      }
      client.alive = false;
      client.ping();
    }
  }, HEARTBEAT_MS);
  if (typeof heartbeatTimer.unref === "function") heartbeatTimer.unref();

  async function close() {
    if (stopped) return;
    stopped = true;
    clearInterval(sweepTimer);
    clearInterval(realtimeTimer);
    clearInterval(heartbeatTimer);
    for (const client of [...clients.values()]) client.terminate();
    clients.clear();
    await new Promise((resolve) => {
      server.close(() => resolve());
      if (typeof server.closeAllConnections === "function") server.closeAllConnections();
    });
  }

  if (!quiet) {
    console.log("");
    console.log("Game Room server is running.");
    console.log(`  This computer: http://localhost:${actualPort}`);
    if (listenHost === "0.0.0.0" || listenHost === "::") {
      const lanAddresses = [];
      for (const entries of Object.values(os.networkInterfaces())) {
        for (const entry of entries || []) {
          if (entry.family === "IPv4" && !entry.internal) lanAddresses.push(entry.address);
        }
      }
      for (const lanAddress of lanAddresses) {
        console.log(`  Phone (same Wi-Fi): http://${lanAddress}:${actualPort}`);
      }
    }
    console.log(`  WebSocket path: ${WS_PATH}`);
    console.log(`  Reconnect grace: ${Math.round(graceMs / 1000)} seconds`);
    console.log("");
  }

  return {
    server,
    port: actualPort,
    host: listenHost,
    wsPath: WS_PATH,
    roomHost,
    close,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  startServer().then((instance) => {
    const shutdown = () => {
      instance.close().finally(() => process.exit(0));
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  }).catch((error) => {
    console.error("Could not start the room server:", error.message);
    process.exitCode = 1;
  });
}
