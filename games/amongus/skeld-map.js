// Plain JSON-like map data for Dropship Lobby and The Skeld.
// Zero DOM/Node dependencies — used on both server (collision/vision/anti-cheat) and client (rendering).
// SKELD_MAP uses the user's exact skeld.png (1677x938 -> 3354x1876 at SCALE=2.0) and pixel-extracted
// hitboxes from skeld (1).png via ./skeld-walls.js.

import {
  SKELD_LOW_OBSTACLES,
  SKELD_SOLID_WALLS,
  SKELD_VISION_SEGMENTS,
  SKELD_WORLD_H,
  SKELD_WORLD_W,
} from "./skeld-walls.js";

export const LOBBY_MAP = Object.freeze({
  id: "lobby",
  name: "Dropship Lobby",
  width: 960,
  height: 580,
  floorColor: "#3a4556",
  wallColor: "#1b2230",
  rooms: [
    { id: "dropship", name: "Dropship", x: 100, y: 80, w: 760, h: 420, color: "#434f63" },
  ],
  walls: [
    { x: 60, y: 40, w: 840, h: 40 },
    { x: 60, y: 500, w: 840, h: 40 },
    { x: 60, y: 40, w: 40, h: 500 },
    { x: 860, y: 40, w: 40, h: 500 },
    { x: 140, y: 120, w: 96, h: 64 },
    { x: 724, y: 120, w: 96, h: 64 },
    { x: 140, y: 396, w: 84, h: 68 },
    { x: 736, y: 396, w: 84, h: 68 },
    { x: 424, y: 106, w: 112, h: 44 },
  ],
  stations: [
    { id: "laptop", type: "rules_laptop", label: "Game Rules", x: 480, y: 162, radius: 78, color: "#38bdf8" },
    { id: "wardrobe", type: "dress_area", label: "Customize", x: 240, y: 290, radius: 82, color: "#f59e0b" },
  ],
  spawns: [
    { x: 380, y: 270 }, { x: 440, y: 270 }, { x: 520, y: 270 }, { x: 580, y: 270 },
    { x: 350, y: 330 }, { x: 410, y: 330 }, { x: 480, y: 330 }, { x: 550, y: 330 }, { x: 610, y: 330 },
    { x: 380, y: 390 }, { x: 440, y: 390 }, { x: 520, y: 390 }, { x: 580, y: 390 },
    { x: 410, y: 445 }, { x: 480, y: 445 }, { x: 550, y: 445 },
  ],
  doors: [],
  vents: [],
  cameras: [],
  tasks: [],
  wallSegments: [],
});

function rectToSegments(r) {
  return [
    { x1: r.x, y1: r.y, x2: r.x + r.w, y2: r.y },
    { x1: r.x + r.w, y1: r.y, x2: r.x + r.w, y2: r.y + r.h },
    { x1: r.x + r.w, y1: r.y + r.h, x2: r.x, y2: r.y + r.h },
    { x1: r.x, y1: r.y + r.h, x2: r.x, y2: r.y },
  ];
}

// ---------------------------------------------------------------------------
// THE SKELD — 1677 x 938 skeld.png scaled by 2.0 -> 3354 x 1876 world units
// ---------------------------------------------------------------------------
const SCALE = 2.0;
const sx = (v) => Math.round(v * SCALE);
const sRect = (x, y, w, h) => ({ x: sx(x), y: sx(y), w: sx(w), h: sx(h) });

// 14 room bounding boxes (for Admin map counts, room labels, and teleport destinations)
const SKELD_ROOM_DEFS = [
  { id: "cafeteria", name: "Cafeteria", ...sRect(750, 28, 402, 372), color: "#526072" },
  { id: "upper_engine", name: "Upper Engine", ...sRect(286, 114, 156, 174), color: "#4b5563" },
  { id: "lower_engine", name: "Lower Engine", ...sRect(286, 560, 156, 174), color: "#4b5563" },
  { id: "reactor", name: "Reactor", ...sRect(142, 266, 128, 286), color: "#3f4a5c" },
  { id: "security", name: "Security", ...sRect(466, 330, 88, 172), color: "#454f5e" },
  { id: "medbay", name: "MedBay", ...sRect(566, 290, 206, 160), color: "#3b5b6b" },
  { id: "electrical", name: "Electrical", ...sRect(618, 488, 168, 224), color: "#4d4638" },
  { id: "storage", name: "Storage", ...sRect(792, 536, 208, 314), color: "#5c4d3e" },
  { id: "admin", name: "Admin", ...sRect(1042, 444, 178, 160), color: "#3f524a" },
  { id: "o2", name: "O2", ...sRect(1132, 302, 120, 108), color: "#365345" },
  { id: "weapons", name: "Weapons", ...sRect(1254, 86, 164, 188), color: "#475569" },
  { id: "navigation", name: "Navigation", ...sRect(1522, 326, 116, 152), color: "#3c4c63" },
  { id: "shields", name: "Shields", ...sRect(1234, 558, 146, 200), color: "#4c5669" },
  { id: "communications", name: "Communications", ...sRect(1038, 728, 164, 130), color: "#434c5e" },
];

// Corridors (used for minimap fallback only; collision & vision come from skeld-walls.js)
const SKELD_CORRIDORS = [
  sRect(438, 176, 316, 56),  // Upper Engine <-> Cafeteria
  sRect(634, 226, 62, 68),   // MedBay neck
  sRect(1148, 174, 112, 58), // Cafeteria <-> Weapons
  sRect(338, 286, 60, 276),  // West spine
  sRect(268, 392, 74, 58),   // Reactor <-> West spine
  sRect(394, 392, 76, 58),   // Security <-> West spine
  sRect(438, 650, 164, 48),  // Lower Engine -> bend
  sRect(538, 652, 48, 114),  // bend down
  sRect(538, 724, 258, 48),  // bottom-left <-> Storage
  sRect(644, 706, 52, 24),   // Electrical -> bottom corridor
  sRect(924, 398, 50, 142),  // Central spine
  sRect(970, 452, 76, 48),   // Admin branch
  sRect(998, 668, 240, 52),  // Storage <-> Shields
  sRect(1148, 712, 54, 24),  // Comms branch
  sRect(1296, 268, 56, 132), // East spine top
  sRect(1248, 336, 70, 56),  // O2 junction
  sRect(1306, 344, 92, 100), // Nav junction
  sRect(1302, 442, 52, 122), // East spine down to Shields
  sRect(1396, 372, 130, 54), // Navigation branch
];

// 13 Sabotage Doors aligned to skeld.png doorways
const SKELD_DOORS = [
  { id: "door_cafe_w", room: "cafeteria", ...sRect(750, 161, 12, 64) },
  { id: "door_cafe_e", room: "cafeteria", ...sRect(1133, 167, 12, 60) },
  { id: "door_cafe_s", room: "cafeteria", ...sRect(920, 386, 50, 12) },
  { id: "door_medbay", room: "medbay", ...sRect(624, 250, 50, 12) },
  { id: "door_upper_e", room: "upper_engine", ...sRect(442, 162, 12, 60) },
  { id: "door_upper_s", room: "upper_engine", ...sRect(352, 286, 48, 12) },
  { id: "door_lower_n", room: "lower_engine", ...sRect(352, 545, 52, 12) },
  { id: "door_lower_e", room: "lower_engine", ...sRect(442, 607, 12, 58) },
  { id: "door_security", room: "security", ...sRect(460, 390, 12, 60) },
  { id: "door_electrical", room: "electrical", ...sRect(614, 700, 44, 12) },
  { id: "door_storage_w", room: "storage", ...sRect(789, 704, 12, 60) },
  { id: "door_storage_n", room: "storage", ...sRect(918, 532, 52, 12) },
  { id: "door_storage_e", room: "storage", ...sRect(991, 626, 12, 61) },
];

// 14 vents in the exact 6-loop Skeld network
const SKELD_VENTS = [
  // Loop 1: Reactor (N) <-> Upper Engine
  { id: "v_reactor_n", room: "reactor", x: sx(204), y: sx(346), links: ["v_upper_engine"] },
  { id: "v_upper_engine", room: "upper_engine", x: sx(422), y: sx(146), links: ["v_reactor_n"] },
  // Loop 2: Reactor (S) <-> Lower Engine
  { id: "v_reactor_s", room: "reactor", x: sx(242), y: sx(484), links: ["v_lower_engine"] },
  { id: "v_lower_engine", room: "lower_engine", x: sx(422), y: sx(710), links: ["v_reactor_s"] },
  // Loop 3: Electrical <-> MedBay <-> Security
  { id: "v_electrical", room: "electrical", x: sx(626), y: sx(516), links: ["v_medbay", "v_security"] },
  { id: "v_medbay", room: "medbay", x: sx(599), y: sx(386), links: ["v_electrical", "v_security"] },
  { id: "v_security", room: "security", x: sx(524), y: sx(480), links: ["v_electrical", "v_medbay"] },
  // Loop 4: Admin <-> Cafeteria <-> Hallway (East)
  { id: "v_admin", room: "admin", x: sx(1054), y: sx(588), links: ["v_cafeteria", "v_hallway_e"] },
  { id: "v_cafeteria", room: "cafeteria", x: sx(1084), y: sx(238), links: ["v_admin", "v_hallway_e"] },
  { id: "v_hallway_e", room: "east_hall", x: sx(1284), y: sx(472), links: ["v_admin", "v_cafeteria"] },
  // Loop 5: Nav (N) <-> Weapons
  { id: "v_nav_n", room: "navigation", x: sx(1524), y: sx(332), links: ["v_weapons"] },
  { id: "v_weapons", room: "weapons", x: sx(1272), y: sx(118), links: ["v_nav_n"] },
  // Loop 6: Nav (S) <-> Shields
  { id: "v_nav_s", room: "navigation", x: sx(1524), y: sx(444), links: ["v_shields"] },
  { id: "v_shields", room: "shields", x: sx(1290), y: sx(718), links: ["v_nav_s"] },
];

// 4 Hallway Security Cameras
const SKELD_CAMERAS = [
  { id: "cam_nw", label: "NW Hall (MedBay)", x: sx(716), y: sx(166) },
  { id: "cam_w", label: "W Hall (Security)", x: sx(346), y: sx(391) },
  { id: "cam_c", label: "Central (Admin)", x: sx(986), y: sx(449) },
  { id: "cam_e", label: "East Hall (Nav)", x: sx(1424), y: sx(371) },
];

// All official The Skeld task stations mapped to skeld.png
const SKELD_TASKS = [
  // Common (2) — Fix Wiring chains 3 random panels in wiki order:
  // Electrical -> Storage -> Admin -> Navigation -> Cafeteria -> Security
  { id: "swipe_card", title: "Swipe Card", kind: "common", room: "admin", x: sx(1182), y: sx(542) },
  { id: "wire_elec", title: "Fix Wiring", kind: "common", room: "electrical", x: sx(664), y: sx(512) },
  { id: "wire_stor", title: "Fix Wiring", kind: "stage", room: "storage", x: sx(884), y: sx(556) },
  { id: "wire_admin", title: "Fix Wiring", kind: "stage", room: "admin", x: sx(1092), y: sx(492) },
  { id: "wire_nav", title: "Fix Wiring", kind: "stage", room: "navigation", x: sx(1548), y: sx(398) },
  { id: "wire_cafe", title: "Fix Wiring", kind: "stage", room: "cafeteria", x: sx(786), y: sx(112) },
  { id: "wire_sec", title: "Fix Wiring", kind: "stage", room: "security", x: sx(490), y: sx(420) },

  // Short (10 on wiki: Calibrate, Chart Course, Clean O2, Clean Vent, Clear Asteroids,
  // Divert Power, Prime Shields, Stabilize Steering, Unlock Manifolds, Upload Data)
  { id: "calibrate_dist", title: "Calibrate Distributor", kind: "short", room: "electrical", x: sx(742), y: sx(518) },
  { id: "chart_course", title: "Chart Course", kind: "short", room: "navigation", x: sx(1608), y: sx(378) },
  { id: "clean_o2", title: "Clean O2 Filter", kind: "short", room: "o2", x: sx(1190), y: sx(336) },
  { id: "clean_vent", title: "Clean Vent", kind: "short", room: "medbay", x: sx(599), y: sx(386) },
  { id: "clear_asteroids", title: "Clear Asteroids", kind: "short", room: "weapons", x: sx(1306), y: sx(184), visual: true },
  { id: "prime_shields", title: "Prime Shields", kind: "short", room: "shields", x: sx(1272), y: sx(676), visual: true },
  { id: "stabilize_steer", title: "Stabilize Steering", kind: "short", room: "navigation", x: sx(1608), y: sx(420) },
  { id: "unlock_manifolds", title: "Unlock Manifolds", kind: "short", room: "reactor", x: sx(212), y: sx(316) },

  // Divert Power (Short): Electrical -> random 1 of 8 Accept Diverted Power rooms
  { id: "divert_power", title: "Divert Power", kind: "short", room: "electrical", x: sx(706), y: sx(518) },
  { id: "accept_power_comms", title: "Accept Diverted Power", kind: "stage", room: "communications", x: sx(1168), y: sx(812) },
  { id: "accept_power_lower", title: "Accept Diverted Power", kind: "stage", room: "lower_engine", x: sx(320), y: sx(620) },
  { id: "accept_power_nav", title: "Accept Diverted Power", kind: "stage", room: "navigation", x: sx(1558), y: sx(350) },
  { id: "accept_power_o2", title: "Accept Diverted Power", kind: "stage", room: "o2", x: sx(1148), y: sx(368) },
  { id: "accept_power_sec", title: "Accept Diverted Power", kind: "stage", room: "security", x: sx(526), y: sx(412) },
  { id: "accept_power_shields", title: "Accept Diverted Power", kind: "stage", room: "shields", x: sx(1322), y: sx(620) },
  { id: "accept_power_upper", title: "Accept Diverted Power", kind: "stage", room: "upper_engine", x: sx(320), y: sx(184) },
  { id: "accept_power_weapons", title: "Accept Diverted Power", kind: "stage", room: "weapons", x: sx(1348), y: sx(146) },

  // Download / Upload Data (Short on Skeld): random 1 of 5 download rooms -> Admin upload
  { id: "download_data", title: "Download Data", kind: "short", room: "cafeteria", x: sx(1072), y: sx(78) },
  { id: "download_comms", title: "Download Data", kind: "stage", room: "communications", x: sx(1082), y: sx(812) },
  { id: "download_elec", title: "Download Data", kind: "stage", room: "electrical", x: sx(764), y: sx(534) },
  { id: "download_nav", title: "Download Data", kind: "stage", room: "navigation", x: sx(1564), y: sx(368) },
  { id: "download_weapons", title: "Download Data", kind: "stage", room: "weapons", x: sx(1352), y: sx(166) },
  { id: "upload_data", title: "Upload Data (Admin)", kind: "stage", room: "admin", x: sx(1092), y: sx(492) },

  // Long (6 on wiki: Align Engine, Empty Garbage/Chute, Fuel Engines, Inspect Sample, Start Reactor, Submit Scan)
  { id: "align_engine", title: "Align Engine (1/2): Upper", kind: "long", room: "upper_engine", x: sx(368), y: sx(270) },
  { id: "align_engine_lower", title: "Align Engine (2/2): Lower", kind: "stage", room: "lower_engine", x: sx(368), y: sx(582) },
  { id: "empty_garbage_cafe", title: "Empty Garbage (1/2): Cafeteria", kind: "long", room: "cafeteria", x: sx(1122), y: sx(98) },
  { id: "empty_garbage", title: "Empty Garbage (2/2): Storage", kind: "stage", room: "storage", x: sx(972), y: sx(814), visual: true },
  { id: "empty_chute_o2", title: "Empty Chute (1/2): O2", kind: "long", room: "o2", x: sx(1196), y: sx(312) },
  { id: "empty_chute_storage", title: "Empty Chute (2/2): Storage", kind: "stage", room: "storage", x: sx(972), y: sx(814), visual: true },
  { id: "fuel_storage_1", title: "Fuel Engines (1/4): Storage", kind: "long", room: "storage", x: sx(952), y: sx(764) },
  { id: "fuel_lower", title: "Fuel Engines (2/4): Lower Engine", kind: "stage", room: "lower_engine", x: sx(368), y: sx(582) },
  { id: "fuel_storage_2", title: "Fuel Engines (3/4): Storage", kind: "stage", room: "storage", x: sx(952), y: sx(764) },
  { id: "fuel_upper", title: "Fuel Engines (4/4): Upper Engine", kind: "stage", room: "upper_engine", x: sx(368), y: sx(270) },
  { id: "inspect_sample", title: "Inspect Sample", kind: "long", room: "medbay", x: sx(736), y: sx(368) },
  { id: "start_reactor", title: "Start Reactor", kind: "long", room: "reactor", x: sx(212), y: sx(472) },
  { id: "submit_scan", title: "Submit Scan", kind: "long", room: "medbay", x: sx(706), y: sx(416), visual: true },
];

// Special consoles (Emergency Button, Security Cameras, Admin Map, Sabotage Fixes)
const SKELD_STATIONS = [
  { id: "emergency_btn", type: "emergency", label: "Emergency", room: "cafeteria", x: sx(940), y: sx(210), radius: 132, color: "#ef4444" },
  { id: "security_cam", type: "cameras", label: "Cameras", room: "security", x: sx(510), y: sx(372), radius: 84, color: "#38bdf8" },
  { id: "admin_map", type: "admin", label: "Admin Map", room: "admin", x: sx(1124), y: sx(542), radius: 112, color: "#22c55e" },
  // Sabotage fix consoles
  { id: "sab_lights", type: "fix_lights", label: "Fix Lights", room: "electrical", x: sx(676), y: sx(640), radius: 84, color: "#facc15" },
  { id: "sab_comms", type: "fix_comms", label: "Fix Comms", room: "communications", x: sx(1122), y: sx(826), radius: 84, color: "#a855f7" },
  { id: "sab_reactor_n", type: "fix_reactor", label: "Reactor N", room: "reactor", x: sx(224), y: sx(316), radius: 84, color: "#ef4444" },
  { id: "sab_reactor_s", type: "fix_reactor", label: "Reactor S", room: "reactor", x: sx(224), y: sx(516), radius: 84, color: "#ef4444" },
  { id: "sab_o2_o2", type: "fix_o2", label: "O2 Keypad", room: "o2", x: sx(1218), y: sx(380), radius: 84, color: "#0ea5e9" },
  { id: "sab_o2_admin", type: "fix_o2", label: "Admin O2", room: "admin", x: sx(1178), y: sx(494), radius: 84, color: "#0ea5e9" },
];

// 16 non-overlapping spawns arranged cleanly around the Cafeteria emergency table
const SKELD_SPAWNS = Array.from({ length: 16 }, (_, i) => {
  const angle = (i / 16) * Math.PI * 2;
  return {
    x: Math.round(sx(940) + Math.cos(angle) * 140),
    y: Math.round(sx(210) + Math.sin(angle) * 108),
  };
});

// Combine RED solid walls + GREEN walk-only obstacles into collision walls,
// while keeping ONLY RED perimeter edges in wallSegments (vision blockers)!
const trimmedObstacles = SKELD_LOW_OBSTACLES.map((o) => {
  // Give a tiny bit more breathing room around wide tables & Electrical/Engine props
  const pad = o.w > 120 && o.h > 100 ? 12 : 4;
  return { x: o.x + pad, y: o.y + pad, w: Math.max(8, o.w - pad * 2), h: Math.max(8, o.h - pad * 2) };
});
const allWalls = [...SKELD_SOLID_WALLS, ...trimmedObstacles];

export const SKELD_MAP = Object.freeze({
  id: "skeld",
  name: "The Skeld",
  width: SKELD_WORLD_W,
  height: SKELD_WORLD_H,
  backgroundImage: "./games/amongus/assets/skeld.png",
  floorColor: "#334155",
  wallColor: "#0f172a",
  rooms: SKELD_ROOM_DEFS,
  corridors: SKELD_CORRIDORS,
  walls: allWalls,
  wallSegments: SKELD_VISION_SEGMENTS,
  collisionSegments: SKELD_VISION_SEGMENTS,
  doors: SKELD_DOORS,
  vents: SKELD_VENTS,
  cameras: SKELD_CAMERAS,
  tasks: SKELD_TASKS,
  stations: SKELD_STATIONS,
  spawns: SKELD_SPAWNS,
  tableRect: sRect(894, 174, 86, 66),
});

export const SKELD_ROOMS = Object.freeze(
  SKELD_ROOM_DEFS.map((r) => ({
    id: r.id,
    name: r.name,
    cx: Math.round(r.x + r.w / 2),
    cy: Math.round(r.y + r.h / 2),
  })),
);

export function getRoomAt(map, x, y) {
  if (!map || !Array.isArray(map.rooms)) return null;
  for (const r of map.rooms) {
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r;
  }
  return null;
}

export function rectSegments(r) {
  return rectToSegments(r);
}
