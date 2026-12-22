// Pure DOM/SVG skribbl.io-style person bust avatar. Zero external assets, zero innerHTML.

const SVG_NS = "http://www.w3.org/2000/svg";

export const SKIN_COLORS = Object.freeze([
  "#ef4444", // Red
  "#4f46e5", // Indigo
  "#f97316", // Orange
  "#eab308", // Gold
  "#16a34a", // Green
  "#0d9488", // Teal
  "#0284c7", // Sky
  "#7c3aed", // Violet
  "#db2777", // Pink
  "#334155", // Slate
]);

export const EYE_NAMES = Object.freeze([
  "Dots",
  "Happy",
  "Wink",
  "Cool",
  "Wide",
  "Sleepy",
]);

export const MOUTH_NAMES = Object.freeze([
  "Smile",
  "Grin",
  "Line",
  "Oh!",
  "Smirk",
  "Tongue",
]);

export const SKIN_STORAGE_KEY = "gameroom:skin";

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

export function normalizeSkin(skin) {
  const src = skin && typeof skin === "object" ? skin : {};
  const clamp = (val, max) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return 0;
    return ((Math.trunc(n) % max) + max) % max;
  };
  return {
    color: clamp(src.color, SKIN_COLORS.length),
    eyes: clamp(src.eyes, EYE_NAMES.length),
    mouth: clamp(src.mouth, MOUTH_NAMES.length),
  };
}

export function randomSkin() {
  return {
    color: Math.floor(Math.random() * SKIN_COLORS.length),
    eyes: Math.floor(Math.random() * EYE_NAMES.length),
    mouth: Math.floor(Math.random() * MOUTH_NAMES.length),
  };
}

export function loadSavedSkin() {
  try {
    const raw = window.localStorage.getItem(SKIN_STORAGE_KEY);
    if (raw) return normalizeSkin(JSON.parse(raw));
  } catch {
    // ignore storage errors
  }
  return randomSkin();
}

export function saveSkin(skin) {
  try {
    window.localStorage.setItem(SKIN_STORAGE_KEY, JSON.stringify(normalizeSkin(skin)));
  } catch {
    // ignore storage errors
  }
}

export function renderAvatarSvg(rawSkin, size = 48) {
  const skin = normalizeSkin(rawSkin);
  const bodyColor = SKIN_COLORS[skin.color];

  const svg = svgEl("svg", {
    viewBox: "0 0 64 64",
    width: size,
    height: size,
    class: "skin-svg",
    "aria-hidden": "true",
  });

  // Shoulders / torso bust (exact shape from reference, NO shadow)
  svg.append(svgEl("path", {
    d: "M7 60 C7 49, 17 44, 32 44 C47 44, 57 49, 57 60 Z",
    fill: bodyColor,
    stroke: "#000000",
    "stroke-width": 4.2,
    "stroke-linejoin": "round",
  }));

  // Rounded oval head sitting on shoulders (exact silhouette from reference, NO shadow)
  svg.append(svgEl("ellipse", {
    cx: 32,
    cy: 25,
    rx: 18,
    ry: 19,
    fill: bodyColor,
    stroke: "#000000",
    "stroke-width": 4.2,
  }));

  // Eyes centered on head
  const eyeGroup = svgEl("g", {});
  switch (skin.eyes) {
    case 0: // Dots
      eyeGroup.append(svgEl("circle", { cx: 26, cy: 20, r: 3.3, fill: "#000000" }));
      eyeGroup.append(svgEl("circle", { cx: 38, cy: 20, r: 3.3, fill: "#000000" }));
      break;
    case 1: // Happy arcs
      eyeGroup.append(svgEl("path", { d: "M22 22 Q26 16 30 22", fill: "none", stroke: "#000000", "stroke-width": 3.4, "stroke-linecap": "round" }));
      eyeGroup.append(svgEl("path", { d: "M34 22 Q38 16 42 22", fill: "none", stroke: "#000000", "stroke-width": 3.4, "stroke-linecap": "round" }));
      break;
    case 2: // Wink
      eyeGroup.append(svgEl("circle", { cx: 26, cy: 20, r: 3.3, fill: "#000000" }));
      eyeGroup.append(svgEl("path", { d: "M34 20 Q38 16 42 20", fill: "none", stroke: "#000000", "stroke-width": 3.4, "stroke-linecap": "round" }));
      break;
    case 3: // Cool glasses
      eyeGroup.append(svgEl("rect", { x: 19, y: 15, width: 11.5, height: 8.5, rx: 2.5, fill: "#000000" }));
      eyeGroup.append(svgEl("rect", { x: 33.5, y: 15, width: 11.5, height: 8.5, rx: 2.5, fill: "#000000" }));
      eyeGroup.append(svgEl("line", { x1: 30.5, y1: 19, x2: 33.5, y2: 19, stroke: "#000000", "stroke-width": 2.8 }));
      break;
    case 4: // Wide surprised
      eyeGroup.append(svgEl("circle", { cx: 25.5, cy: 20, r: 4.8, fill: "#ffffff", stroke: "#000000", "stroke-width": 2.4 }));
      eyeGroup.append(svgEl("circle", { cx: 38.5, cy: 20, r: 4.8, fill: "#ffffff", stroke: "#000000", "stroke-width": 2.4 }));
      eyeGroup.append(svgEl("circle", { cx: 25.5, cy: 20, r: 2.1, fill: "#000000" }));
      eyeGroup.append(svgEl("circle", { cx: 38.5, cy: 20, r: 2.1, fill: "#000000" }));
      break;
    case 5: // Sleepy / furrowed brows
    default:
      eyeGroup.append(svgEl("rect", { x: 22.5, y: 16.5, width: 6.5, height: 7.5, rx: 1, fill: "#000000" }));
      eyeGroup.append(svgEl("rect", { x: 35, y: 16.5, width: 6.5, height: 7.5, rx: 1, fill: "#000000" }));
      break;
  }
  svg.append(eyeGroup);

  // Mouth centered on head
  const mouthGroup = svgEl("g", {});
  switch (skin.mouth) {
    case 0: // Smile
      mouthGroup.append(svgEl("path", { d: "M24 30 Q32 37 40 30", fill: "none", stroke: "#000000", "stroke-width": 3.2, "stroke-linecap": "round" }));
      break;
    case 1: // Grin
      mouthGroup.append(svgEl("path", { d: "M23 29 Q32 39 41 29 Z", fill: "#ffffff", stroke: "#000000", "stroke-width": 2.6, "stroke-linejoin": "round" }));
      break;
    case 2: // Neutral line
      mouthGroup.append(svgEl("line", { x1: 25, y1: 32, x2: 39, y2: 32, stroke: "#000000", "stroke-width": 3.2, "stroke-linecap": "round" }));
      break;
    case 3: // Oh!
      mouthGroup.append(svgEl("ellipse", { cx: 32, cy: 32, rx: 4.5, ry: 5, fill: "#000000" }));
      break;
    case 4: // Cheeky XD-style squiggle like reference
      mouthGroup.append(svgEl("path", { d: "M24 28 Q28 32 24 36 M26.5 32 L37.5 32 M40 28 Q36 32 40 36", fill: "none", stroke: "#000000", "stroke-width": 3.2, "stroke-linecap": "round", "stroke-linejoin": "round" }));
      break;
    case 5: // Tongue out
    default:
      mouthGroup.append(svgEl("path", { d: "M24 30 Q32 36 40 30", fill: "none", stroke: "#000000", "stroke-width": 3.2, "stroke-linecap": "round" }));
      mouthGroup.append(svgEl("path", { d: "M28.5 33 C28.5 40, 35.5 40, 35.5 33 Z", fill: "#ffffff", stroke: "#000000", "stroke-width": 2 }));
      break;
  }
  svg.append(mouthGroup);

  return svg;
}
