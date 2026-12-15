// Vercel Serverless Function: /api/leaderboard
// Storage: Upstash Redis REST API (UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN)
//          or Vercel KV REST API (KV_REST_API_URL + KV_REST_API_TOKEN)
// Admin auth: ADMIN_SECRET environment variable

const REDIS_KEY = "cursorio:leaderboard";
const MAX_ENTRIES = 200;

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ""), token };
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
      const entries = await loadEntries(cfg);
      return res.status(200).json({ ok: true, mode: "redis", entries });
    }

    if (req.method === "POST") {
      const body = parseBody(req);
      const name = String(body.name || "").trim().slice(0, 20);
      const playerId = String(body.playerId || "").trim().slice(0, 40);
      const time = Number(body.time);
      const deaths = Number.isFinite(Number(body.deaths)) ? Math.max(0, Math.floor(Number(body.deaths))) : 0;
      const skin = String(body.skin || "Classic").trim().slice(0, 24);

      if (!name) {
        return res.status(400).json({ error: "Player name is required (1-20 characters)." });
      }
      if (!Number.isFinite(time) || time <= 0 || time > 864000) {
        return res.status(400).json({ error: "Invalid completion time." });
      }

      const entry = {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        playerId,
        name,
        time: Math.round(time * 100) / 100,
        deaths,
        skin,
        createdAt: Date.now(),
      };

      const existing = await loadEntries(cfg);
      const entries = await saveEntries(cfg, [...existing, entry]);
      return res.status(201).json({ ok: true, mode: "redis", entry, entries });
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
      return res.status(200).json({ ok: true, mode: "redis", updatedCount, entries });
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

      if (action === "verify") {
        return res.status(200).json({ ok: true, verified: true });
      }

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
        return res.status(200).json({ ok: true, mode: "redis", entries });
      }

      return res.status(400).json({ error: "Provide ?id=<runId> or ?action=clear." });
    }

    return res.status(405).json({ error: "Method not allowed." });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Internal server error." });
  }
};
