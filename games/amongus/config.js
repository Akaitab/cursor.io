// Among Us configuration & constants (shared by server and client).
// Plain JS, zero external dependencies, zero DOM/Node APIs.

// Development mode flags:
export const ENABLE_WIN_CONDITIONS = true;
export const TEST_MODE = false; // TEST_MODE: set to false to hide Test Tools and disable server test handlers

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 16;

export const SIM_TICK_MS = 50; // 20 Hz server simulation
export const SNAPSHOT_INTERVAL_MS = 66; // ~15 Hz snapshot cadence

export const PLAYER_RADIUS = 14;
export const BASE_MOVE_SPEED = 185; // px/sec at 1.0x speed
export const INTERACT_RADIUS = 72;

export const ROLES = Object.freeze([
  "crewmate",
  "engineer",
  "scientist",
  "tracker",
  "noisemaker",
  "guardian_angel",
  "impostor",
  "shapeshifter",
  "phantom",
  "viper",
]);

export const CREWMATE_ROLES = Object.freeze([
  "crewmate",
  "engineer",
  "scientist",
  "tracker",
  "noisemaker",
]);

export const IMPOSTOR_ROLES = Object.freeze([
  "impostor",
  "shapeshifter",
  "phantom",
  "viper",
]);

// TEST_MODE: roles selectable in the lobby dropdown
export const LOBBY_PICKABLE_ROLES = Object.freeze([
  "random",
  "crewmate",
  "engineer",
  "scientist",
  "tracker",
  "noisemaker",
  "impostor",
  "shapeshifter",
  "phantom",
  "viper",
]);

// TEST_MODE: roles selectable during an active match (includes Guardian Angel ghost role)
export const IN_GAME_PICKABLE_ROLES = Object.freeze([
  "crewmate",
  "engineer",
  "scientist",
  "tracker",
  "noisemaker",
  "guardian_angel",
  "impostor",
  "shapeshifter",
  "phantom",
  "viper",
]);

export const ROLE_LABELS = Object.freeze({
  random: "Random",
  crewmate: "Crewmate",
  engineer: "Engineer",
  scientist: "Scientist",
  tracker: "Tracker",
  noisemaker: "Noisemaker",
  guardian_angel: "Guardian Angel",
  impostor: "Impostor",
  shapeshifter: "Shapeshifter",
  phantom: "Phantom",
  viper: "Viper",
});

// 18 distinct colors so a full 16-player lobby always has unique colors.
export const COLORS = Object.freeze([
  { id: "red", label: "Red", main: "#c51111", shadow: "#7a0838" },
  { id: "blue", label: "Blue", main: "#132ed1", shadow: "#09158e" },
  { id: "green", label: "Green", main: "#117f2d", shadow: "#0a4d2e" },
  { id: "pink", label: "Pink", main: "#ed54ba", shadow: "#ab2bad" },
  { id: "orange", label: "Orange", main: "#ef7d0d", shadow: "#b33e15" },
  { id: "yellow", label: "Yellow", main: "#f5f557", shadow: "#c28722" },
  { id: "black", label: "Black", main: "#3f474e", shadow: "#1e1f26" },
  { id: "white", label: "White", main: "#d6e0f0", shadow: "#8394bf" },
  { id: "purple", label: "Purple", main: "#6b2fbb", shadow: "#3b177c" },
  { id: "brown", label: "Brown", main: "#71491e", shadow: "#5e2615" },
  { id: "cyan", label: "Cyan", main: "#38fedc", shadow: "#24a8be" },
  { id: "lime", label: "Lime", main: "#50ef39", shadow: "#15a742" },
  { id: "maroon", label: "Maroon", main: "#5f1d2e", shadow: "#3b0f1b" },
  { id: "rose", label: "Rose", main: "#ecc0d3", shadow: "#c985a3" },
  { id: "banana", label: "Banana", main: "#fffebe", shadow: "#d4ca73" },
  { id: "gray", label: "Gray", main: "#758593", shadow: "#465664" },
  { id: "tan", label: "Tan", main: "#918877", shadow: "#5c5343" },
  { id: "coral", label: "Coral", main: "#d76464", shadow: "#963636" },
]);

export const HATS = Object.freeze([
  { id: "none", label: "None" },
  { id: "cap", label: "Cap" },
  { id: "tophat", label: "Top Hat" },
  { id: "beanie", label: "Beanie" },
  { id: "crown", label: "Crown" },
  { id: "sprout", label: "Sprout" },
  { id: "horns", label: "Horns" },
  { id: "halo", label: "Halo" },
  { id: "wizard", label: "Wizard" },
]);

export const OUTFITS = Object.freeze([
  { id: "none", label: "None" },
  { id: "suit", label: "Suit & Tie" },
  { id: "labcoat", label: "Lab Coat" },
  { id: "vest", label: "Utility Vest" },
  { id: "badge", label: "Badge" },
  { id: "scarf", label: "Scarf" },
]);

export const KILL_DISTANCES = Object.freeze({
  short: 92,
  medium: 128,
  long: 168,
});

export const DEFAULT_SETTINGS = Object.freeze({
  // Core match options
  impostorCount: 1,
  playerSpeed: 1.25,
  crewmateVision: 1.0,
  impostorVision: 1.5,
  killCooldown: 22.5,
  killDistance: "short",
  commonTasks: 1,
  shortTasks: 3,
  longTasks: 1,
  emergencyMeetings: 1,
  emergencyCooldown: 15,
  discussionTime: 15,
  votingTime: 120,
  confirmEjects: true,
  anonymousVotes: false,
  taskBarUpdates: "always", // "always" | "meetings" | "never"
  visualTasks: true,

  // Crewmate role settings
  engineerCount: 0,
  engineerChance: 50,
  engineerCooldown: 30,
  engineerMaxVentTime: 15,

  scientistCount: 0,
  scientistChance: 50,
  scientistCooldown: 30,
  scientistBattery: 15,

  trackerCount: 0,
  trackerChance: 50,
  trackerCooldown: 30,
  trackerDuration: 30,
  trackerDelay: 1,
  trackerUses: 3,

  noisemakerCount: 0,
  noisemakerChance: 50,
  noisemakerAlertDuration: 5,
  noisemakerAlertImpostors: true,

  guardianAngelCount: 0,
  guardianAngelChance: 50,
  guardianAngelCooldown: 60,
  guardianAngelDuration: 10,
  guardianAngelVisibleToImpostors: true,

  // Impostor role settings
  shapeshifterCount: 0,
  shapeshifterChance: 50,
  shapeshifterCooldown: 15,
  shapeshifterDuration: 30,
  shapeshifterEvidence: true,

  phantomCount: 0,
  phantomChance: 50,
  phantomCooldown: 15,
  phantomDuration: 30,

  viperCount: 0,
  viperChance: 50,
  viperDissolveTime: 15,
});

export const SETTING_BOUNDS = Object.freeze({
  impostorCount: { min: TEST_MODE ? 0 : 1, max: 3, step: 1 },
  playerSpeed: { min: 0.5, max: 3.0, step: 0.25 },
  crewmateVision: { min: 0.25, max: 5.0, step: 0.25 },
  impostorVision: { min: 0.25, max: 5.0, step: 0.25 },
  killCooldown: { min: 10, max: 60, step: 2.5 },
  commonTasks: { min: 0, max: 2, step: 1 },
  shortTasks: { min: 0, max: 5, step: 1 },
  longTasks: { min: 0, max: 3, step: 1 },
  emergencyMeetings: { min: 0, max: 9, step: 1 },
  emergencyCooldown: { min: 0, max: 60, step: 5 },
  discussionTime: { min: 0, max: 120, step: 15 },
  votingTime: { min: 0, max: 300, step: 15 },

  engineerCount: { min: 0, max: 15, step: 1 },
  engineerChance: { min: 0, max: 100, step: 10 },
  engineerCooldown: { min: 5, max: 60, step: 5 },
  engineerMaxVentTime: { min: 0, max: 60, step: 5 }, // 0 = Indefinite

  scientistCount: { min: 0, max: 15, step: 1 },
  scientistChance: { min: 0, max: 100, step: 10 },
  scientistCooldown: { min: 5, max: 60, step: 5 },
  scientistBattery: { min: 5, max: 30, step: 5 },

  trackerCount: { min: 0, max: 15, step: 1 },
  trackerChance: { min: 0, max: 100, step: 10 },
  trackerCooldown: { min: 10, max: 120, step: 5 },
  trackerDuration: { min: 10, max: 120, step: 5 },
  trackerDelay: { min: 0, max: 3, step: 1 },
  trackerUses: { min: 1, max: 10, step: 1 },

  noisemakerCount: { min: 0, max: 15, step: 1 },
  noisemakerChance: { min: 0, max: 100, step: 10 },
  noisemakerAlertDuration: { min: 1, max: 15, step: 1 },

  guardianAngelCount: { min: 0, max: 15, step: 1 },
  guardianAngelChance: { min: 0, max: 100, step: 10 },
  guardianAngelCooldown: { min: 35, max: 120, step: 5 },
  guardianAngelDuration: { min: 5, max: 30, step: 5 },

  shapeshifterCount: { min: 0, max: 3, step: 1 },
  shapeshifterChance: { min: 0, max: 100, step: 10 },
  shapeshifterCooldown: { min: 5, max: 90, step: 5 },
  shapeshifterDuration: { min: 0, max: 30, step: 5 }, // 0 = Indefinite

  phantomCount: { min: 0, max: 3, step: 1 },
  phantomChance: { min: 0, max: 100, step: 10 },
  phantomCooldown: { min: 5, max: 60, step: 5 },
  phantomDuration: { min: 10, max: 90, step: 5 },

  viperCount: { min: 0, max: 3, step: 1 },
  viperChance: { min: 0, max: 100, step: 10 },
  viperDissolveTime: { min: 5, max: 60, step: 5 },
});

export function getColorById(colorId) {
  return COLORS.find((c) => c.id === colorId) || COLORS[0];
}

export function clampSetting(key, value) {
  const bounds = SETTING_BOUNDS[key];
  if (!bounds) return value;
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_SETTINGS[key];
  const stepped = Math.round(num / bounds.step) * bounds.step;
  const clamped = Math.max(bounds.min, Math.min(bounds.max, stepped));
  return Math.round(clamped * 100) / 100;
}

export function maxImpostorsForCount(playerCount) {
  if (TEST_MODE) return 3;
  if (playerCount >= 9) return 3;
  if (playerCount >= 7) return 2;
  return 1;
}

export function sanitizeSettings(raw = {}, playerCount = MAX_PLAYERS) {
  const out = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== "object") return out;

  for (const key of Object.keys(SETTING_BOUNDS)) {
    if (key in raw) out[key] = clampSetting(key, raw[key]);
  }
  const maxImp = maxImpostorsForCount(playerCount);
  if (out.impostorCount > maxImp) out.impostorCount = maxImp;

  if (raw.killDistance === "short" || raw.killDistance === "medium" || raw.killDistance === "long") {
    out.killDistance = raw.killDistance;
  }
  if (raw.taskBarUpdates === "always" || raw.taskBarUpdates === "meetings" || raw.taskBarUpdates === "never") {
    out.taskBarUpdates = raw.taskBarUpdates;
  }
  const boolKeys = [
    "confirmEjects",
    "anonymousVotes",
    "visualTasks",
    "noisemakerAlertImpostors",
    "guardianAngelVisibleToImpostors",
    "shapeshifterEvidence",
  ];
  for (const k of boolKeys) {
    if (typeof raw[k] === "boolean") out[k] = raw[k];
  }
  return out;
}
