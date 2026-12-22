// Small localStorage wrapper for the player's reconnect token.
// Storage can be unavailable (private mode, blocked cookies), so every call
// fails quietly and the app still works for the current connection.

const STORAGE_KEY = "game-room.identity.v1";

function defaultStorage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

function isIdentity(value) {
  return Boolean(
    value
      && typeof value === "object"
      && typeof value.roomCode === "string"
      && value.roomCode.length > 0
      && typeof value.playerId === "string"
      && value.playerId.length > 0
      && typeof value.token === "string"
      && value.token.length > 0
      && typeof value.nickname === "string"
      && value.nickname.length > 0,
  );
}

export function loadIdentity(storage = defaultStorage()) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const identity = JSON.parse(raw);
    return isIdentity(identity) ? identity : null;
  } catch {
    return null;
  }
}

export function saveIdentity(identity, storage = defaultStorage()) {
  if (!storage || !isIdentity(identity)) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify({
      roomCode: identity.roomCode,
      playerId: identity.playerId,
      token: identity.token,
      nickname: identity.nickname,
    }));
    return true;
  } catch {
    return false;
  }
}

export function clearIdentity(storage = defaultStorage()) {
  if (!storage) return;
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clean up.
  }
}
