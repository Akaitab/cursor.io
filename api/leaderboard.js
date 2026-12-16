// Vercel Serverless Function: /api/leaderboard
// Storage: Upstash Redis REST API (UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN)
//          or Vercel KV REST API (KV_REST_API_URL + KV_REST_API_TOKEN)
// Security: HMAC-SHA256 signed run-session tokens + 100-level checkpoint verification
// Admin auth: ADMIN_SECRET environment variable

const crypto = require("crypto");

const REDIS_KEY = "cursorio:leaderboard";
const MAX_ENTRIES = 200;
const TOTAL_LEVELS = 100;
const MIN_TOTAL_RUN_SEC = 60;

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ""), token };
}

function getSigningSecret() {
  return (
    process.env.LEADERBOARD_SECRET ||
    process.env.ADMIN_SECRET ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.KV_REST_API_TOKEN ||
    "cursorio-local-dev-secret"
  );
}

function signToken(payload) {
  const data = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getSigningSecret()).update(data).digest("base64url");
  return `${data}.${sig}`;
}

function verifyToken(token) {
  if (typeof token !== "string" || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expected = crypto.createHmac("sha256", getSigningSecret()).update(data).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function emptyMask() {
  return "0".repeat(25); // 25 hex chars = 100 bits
}

function hasBit(mask, idx) {
  const charIdx = Math.floor(idx / 4);
  const bit = 1 << (idx % 4);
  const val = parseInt(mask[charIdx] || "0", 16);
  return (val & bit) !== 0;
}

function setBit(mask, idx) {
  const chars = mask.split("");
  const charIdx = Math.floor(idx / 4);
  const bit = 1 << (idx % 4);
  const val = parseInt(chars[charIdx] || "0", 16) | bit;
  chars[charIdx] = val.toString(16);
  return chars.join("");
}

function countBits(mask) {
  let count = 0;
  for (let i = 0; i < TOTAL_LEVELS; i++) {
    if (hasBit(mask, i)) count++;
  }
  return count;
}

async function redisCommand(cfg, commandArray) {
  const res = await fetch(cfg.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(commandArray),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Redis error (${res.status}): ${text}`);
  }
  const data = await res.json();
  return data.result;
}

function sortEntries(entries) {
  return [...entries].sort((a, b) => {
    if (a.time !== b.time) return a.time - b.time;
    if (a.deaths !== b.deaths) return a.deaths - b.deaths;
    return (a.createdAt || 0) - (b.createdAt || 0);
  });
}

function sanitizePublicEntries(entries, viewerPlayerId) {
  return entries.map((e) => ({
    id: e.id,
    name: e.name,
    time: e.time,
    deaths: e.deaths,
    skin: e.skin,
    createdAt: e.createdAt,
    isMine: Boolean(viewerPlayerId && e.playerId && e.playerId === viewerPlayerId),
  }));
}

async function loadEntries(cfg) {
  const raw = await redisCommand(cfg, ["GET", REDIS_KEY]);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? sortEntries(parsed) : [];
  } catch {
    return [];
  }
}

async function saveEntries(cfg, entries) {
  const sorted = sortEntries(entries).slice(0, MAX_ENTRIES);
  await redisCommand(cfg, ["SET", REDIS_KEY, JSON.stringify(sorted)]);
  return sorted;
}

function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return req.body;
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-admin-secret");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  const cfg = getRedisConfig();
  if (!cfg) {
    return res.status(503).json({
      error: "Database not configured. Add Upstash Redis in Vercel Storage (UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN).",
    });
  }

  try {
    if (req.method === "GET") {
      const viewerId = String((req.query && req.query.playerId) || "").trim().slice(0, 40);
      const entries = await loadEntries(cfg);
      return res.status(200).json({
        ok: true,
        mode: "redis",
        entries: sanitizePublicEntries(entries, viewerId),
      });
    }

    if (req.method === "POST") {
      const body = parseBody(req);
      const action = String(body.action || "submit");

      if (action === "start") {
        const playerId = String(body.playerId || "").trim().slice(0, 40);
        const now = Date.now();
        const payload = {
          sid: `${now.toString(36)}-${crypto.randomBytes(6).toString("hex")}`,
          playerId,
          startedAt: now,
          lastAt: now,
          mask: emptyMask(),
          claimedMs: 0,
          claimedDeaths: 0,
        };
        return res.status(200).json({ ok: true, token: signToken(payload) });
      }

      if (action === "checkpoint") {
        const session = verifyToken(body.token);
        if (!session) {
          return res.status(403).json({ error: "Invalid run session token." });
        }
        const levelIndex = Number(body.levelIndex);
        const levelTime = Number(body.levelTime);
        const deathsDelta = Number.isFinite(Number(body.deathsDelta))
          ? Math.max(0, Math.floor(Number(body.deathsDelta)))
          : 0;

        if (!Number.isInteger(levelIndex) || levelIndex < 0 || levelIndex >= TOTAL_LEVELS) {
          return res.status(400).json({ error: "Invalid level index." });
        }
        if (!Number.isFinite(levelTime) || levelTime < 0.2 || levelTime > 86400) {
          return res.status(400).json({ error: "Invalid level time." });
        }
        if (hasBit(session.mask, levelIndex)) {
          return res.status(200).json({ ok: true, token: body.token });
        }

        const now = Date.now();
        const serverDeltaSec = (now - session.lastAt) / 1000;
        const activePlaySec = Math.max(0.2, levelTime - deathsDelta * 3.0);
        if (serverDeltaSec + 1.5 < activePlaySec * 0.8) {
          return res.status(403).json({ error: "Level clear rejected by server timer check." });
        }

        const nextPayload = {
          ...session,
          lastAt: now,
          mask: setBit(session.mask, levelIndex),
          claimedMs: session.claimedMs + Math.round(levelTime * 1000),
          claimedDeaths: session.claimedDeaths + deathsDelta,
        };
        return res.status(200).json({ ok: true, token: signToken(nextPayload) });
      }

      // Default: submit completed 100-level run
      const session = verifyToken(body.token);
      if (!session) {
        return res.status(403).json({ error: "Missing or invalid run verification token." });
      }

      const clearedCount = countBits(session.mask);
      if (clearedCount < TOTAL_LEVELS) {
        return res.status(400).json({
          error: `All ${TOTAL_LEVELS} levels must be completed (${clearedCount}/${TOTAL_LEVELS} verified).`,
        });
      }

      const name = String(body.name || "").trim().slice(0, 20);
      const playerId = String(body.playerId || session.playerId || "").trim().slice(0, 40);
      const skin = String(body.skin || "Classic").trim().slice(0, 24);
      const claimedTime = Number(body.time);
      const deaths = Number.isFinite(Number(body.deaths))
        ? Math.max(0, Math.floor(Number(body.deaths)))
        : session.claimedDeaths;

      if (!name) {
        return res.status(400).json({ error: "Player name is required (1-20 characters)." });
      }
      if (!Number.isFinite(claimedTime) || claimedTime < MIN_TOTAL_RUN_SEC || claimedTime > 864000) {
        return res.status(400).json({ error: "Invalid completion time." });
      }

      const verifiedTime = session.claimedMs / 1000;
      if (Math.abs(claimedTime - verifiedTime) > 5.0) {
        return res.status(403).json({ error: "Submitted time does not match verified level checkpoints." });
      }

      const serverElapsedSec = (Date.now() - session.startedAt) / 1000;
      const activeTotalSec = Math.max(MIN_TOTAL_RUN_SEC, claimedTime - deaths * 3.0);
      if (serverElapsedSec + 3.0 < activeTotalSec * 0.8) {
        return res.status(403).json({ error: "Run rejected by server elapsed time check." });
      }

      const existing = await loadEntries(cfg);
      if (existing.some((item) => item.sid && item.sid === session.sid)) {
        return res.status(409).json({ error: "This run has already been submitted." });
      }

      const entry = {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        sid: session.sid,
        playerId,
        name,
        time: Math.round(claimedTime * 100) / 100,
        deaths,
        skin,
        createdAt: Date.now(),
      };

      const prevMine = playerId ? existing.filter((item) => item.playerId && item.playerId === playerId) : [];
      if (prevMine.length > 0) {
        const bestPrev = sortEntries(prevMine)[0];
        const isBetter =
          entry.time < bestPrev.time ||
          (entry.time === bestPrev.time && entry.deaths < bestPrev.deaths);
        const others = existing.filter((item) => !item.playerId || item.playerId !== playerId);
        if (!isBetter) {
          const kept = { ...bestPrev, name };
          const entries = await saveEntries(cfg, [...others, kept]);
          return res.status(200).json({
            ok: true,
            mode: "redis",
            improved: false,
            entry: sanitizePublicEntries([kept], playerId)[0],
            entries: sanitizePublicEntries(entries, playerId),
          });
        }
        const entries = await saveEntries(cfg, [...others, entry]);
        return res.status(200).json({
          ok: true,
          mode: "redis",
          improved: true,
          entry: sanitizePublicEntries([entry], playerId)[0],
          entries: sanitizePublicEntries(entries, playerId),
        });
      }

      const entries = await saveEntries(cfg, [...existing, entry]);
      return res.status(201).json({
        ok: true,
        mode: "redis",
        improved: true,
        entry: sanitizePublicEntries([entry], playerId)[0],
        entries: sanitizePublicEntries(entries, playerId),
      });
    }

    if (req.method === "PATCH") {
      const body = parseBody(req);
      const playerId = String(body.playerId || "").trim().slice(0, 40);
      const name = String(body.name || "").trim().slice(0, 20);
      if (!playerId) {
        return res.status(400).json({ error: "playerId is required." });
      }
      if (!name) {
        return res.status(400).json({ error: "Player name is required (1-20 characters)." });
      }
      const existing = await loadEntries(cfg);
      let updatedCount = 0;
      const updated = existing.map((item) => {
        if (item.playerId && item.playerId === playerId) {
          updatedCount += 1;
          return { ...item, name };
        }
        return item;
      });
      const entries = updatedCount > 0 ? await saveEntries(cfg, updated) : existing;
      return res.status(200).json({
        ok: true,
        mode: "redis",
        updatedCount,
        entries: sanitizePublicEntries(entries, playerId),
      });
    }

    if (req.method === "DELETE") {
      const adminSecret = process.env.ADMIN_SECRET;
      if (!adminSecret) {
        return res.status(500).json({ error: "ADMIN_SECRET is not configured in Vercel Environment Variables." });
      }

      const authHeader = req.headers.authorization || "";
      const bearer = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
      const provided = String(req.headers["x-admin-secret"] || bearer || "").trim();

      if (!provided || provided !== adminSecret) {
        return res.status(401).json({ error: "Invalid admin secret." });
      }

      const body = parseBody(req);
      const action = (req.query && req.query.action) || body.action || "";
      const id = (req.query && req.query.id) || body.id || "";

      if (action === "clear") {
        const entries = await saveEntries(cfg, []);
        return res.status(200).json({ ok: true, mode: "redis", entries });
      }

      if (id) {
        const existing = await loadEntries(cfg);
        const filtered = existing.filter((item) => item.id !== id);
        if (filtered.length === existing.length) {
          return res.status(404).json({ error: "Run not found." });
        }
        const entries = await saveEntries(cfg, filtered);
        return res.status(200).json({ ok: true, mode: "redis", entries: sanitizePublicEntries(entries, "") });
      }

      return res.status(400).json({ error: "Provide ?id=<runId> or ?action=clear." });
    }

    return res.status(405).json({ error: "Method not allowed." });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Internal server error." });
  }
};
