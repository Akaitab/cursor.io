// HTML5 Canvas renderer for Among Us (uses local Skeld map artwork + procedural sprites/effects).
// Draws Dropship Lobby, The Skeld (14 rooms), doors, vents, cameras, bodies, raycasted vision mask,
// procedural bean crewmates, ghosts, shields, arrows, and minimap.

import { getColorById } from "./config.js";

const _mapImages = new Map();
function getMapImage(url) {
  if (!url || typeof Image === "undefined") return null;
  let img = _mapImages.get(url);
  if (!img) {
    img = new Image();
    img.src = url;
    _mapImages.set(url, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

let _lightCanvas = null;
function getLightCanvas(w, h) {
  if (typeof document === "undefined") return null;
  if (!_lightCanvas) _lightCanvas = document.createElement("canvas");
  if (_lightCanvas.width !== w || _lightCanvas.height !== h) {
    _lightCanvas.width = w;
    _lightCanvas.height = h;
  }
  return _lightCanvas;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export function drawCrewmate(ctx, x, y, opts = {}) {
  const scale = opts.scale || 1;
  const facing = opts.facing === -1 ? -1 : 1;
  const moving = Boolean(opts.moving);
  const animT = opts.animT || 0;
  const color = getColorById(opts.color || "red");
  const hat = opts.hat || "none";
  const outfit = opts.outfit || "none";
  const isGhost = Boolean(opts.isGhost);
  const alpha = isGhost ? 0.45 : (opts.alpha ?? 1);

  const bob = isGhost
    ? Math.sin(animT * 3.5 + x * 0.01) * 4.5
    : moving
      ? Math.abs(Math.sin(animT * 11)) * 3.2
      : 0;
  const legSwing = !isGhost && moving ? Math.sin(animT * 11) * 4.2 : 0;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);

  if (opts.shielded) {
    ctx.strokeStyle = "rgba(56, 189, 248, 0.85)";
    ctx.fillStyle = "rgba(56, 189, 248, 0.14)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, -2, 26 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  if (!isGhost) {
    ctx.fillStyle = "rgba(0,0,0,0.34)";
    ctx.beginPath();
    ctx.ellipse(0, 20 * scale, 16 * scale, 5.2 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.translate(0, -bob * scale);
  ctx.scale(scale * facing, scale);

  const outline = "#05070b";
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = outline;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  // Helper: authentic curved bean body + integrated stubby legs
  const traceBeanPath = () => {
    ctx.beginPath();
    if (isGhost) {
      ctx.moveTo(-12.5, 11);
      ctx.bezierCurveTo(-13.5, -2, -12, -20.5, -1, -21.5);
      ctx.bezierCurveTo(9, -22, 13.5, -13, 13.5, -1);
      ctx.lineTo(13.5, 11);
      ctx.quadraticCurveTo(7, 6.5, 1, 12.5);
      ctx.quadraticCurveTo(-5.5, 6.5, -12.5, 11);
      ctx.closePath();
    } else {
      const bl = legSwing * 0.65;
      const fl = -legSwing * 0.65;
      // Top dome crown flowing down front face
      ctx.moveTo(-1.5, -21.5);
      ctx.bezierCurveTo(8.5, -22, 13.5, -15, 13.8, -5);
      // Front leg (slightly wider, straighter)
      ctx.lineTo(13.5 + fl, 17.5);
      ctx.quadraticCurveTo(9 + fl, 19.6, 3.8 + fl, 18.8);
      ctx.lineTo(2.6 + fl, 9.2);
      // Inner crotch arch
      ctx.quadraticCurveTo(-1.2, 6.2, -3.5 + bl, 9.4);
      // Back leg
      ctx.lineTo(-4.4 + bl, 18.8);
      ctx.quadraticCurveTo(-9.5 + bl, 19.8, -13.2 + bl, 17.6);
      // Smooth curved back & dome rise
      ctx.bezierCurveTo(-14.6, 5, -14.2, -7.5, -10.5, -15.5);
      ctx.bezierCurveTo(-8.2, -20, -5, -21.3, -1.5, -21.5);
      ctx.closePath();
    }
  };

  // Chunky tall backpack on the back side
  const tracePack = () => {
    ctx.beginPath();
    ctx.moveTo(-12.5, -7);
    ctx.quadraticCurveTo(-17.8, -7.5, -19.2, -4.5);
    ctx.bezierCurveTo(-20.4, -0.5, -20.5, 6.5, -18.8, 10.5);
    ctx.quadraticCurveTo(-17.5, 12.2, -12.5, 11.5);
    ctx.closePath();
  };
  ctx.fillStyle = color.shadow;
  tracePack();
  ctx.fill();
  ctx.save();
  tracePack();
  ctx.clip();
  // Bright top highlight band on backpack
  ctx.fillStyle = color.main;
  ctx.fillRect(-22, -9, 12, 8.2);
  ctx.restore();
  tracePack();
  ctx.stroke();

  // Body fill + bold crescent shadow + outfit clipped inside
  ctx.fillStyle = color.shadow;
  traceBeanPath();
  ctx.fill();

  ctx.save();
  traceBeanPath();
  ctx.clip();
  ctx.fillStyle = color.main;
  ctx.beginPath();
  // Large smooth main highlight covering crown, chest, and right side (leaves classic crescent shadow along back & bottom)
  ctx.ellipse(2.5, -6.5, 14.5, 17.2, -0.14, 0, Math.PI * 2);
  ctx.fill();
  if (!isGhost) {
    // Inner dark thigh crease shadow right under the crotch arch
    ctx.fillStyle = outline;
    ctx.beginPath();
    ctx.moveTo(0.8 - legSwing * 0.65, 8.2);
    ctx.quadraticCurveTo(5.2 - legSwing * 0.65, 9.8, 7.6 - legSwing * 0.65, 7.6);
    ctx.quadraticCurveTo(4.2 - legSwing * 0.65, 12.2, 0.8 - legSwing * 0.65, 11.2);
    ctx.closePath();
    ctx.fill();
  }
  drawOutfit(ctx, outfit);
  ctx.restore();

  traceBeanPath();
  ctx.stroke();

  // Iconic large curved glass visor extending slightly past front edge
  const traceVisor = () => {
    ctx.beginPath();
    ctx.moveTo(1.5, -13.2);
    ctx.bezierCurveTo(10.5, -13.8, 16.5, -11.8, 17.2, -5.8);
    ctx.bezierCurveTo(17.7, -0.5, 13.5, 1.5, 5.2, 1.4);
    ctx.bezierCurveTo(-1.2, 1.3, -3.6, -1.6, -3.4, -6.2);
    ctx.bezierCurveTo(-3.2, -10.8, -1.6, -13.0, 1.5, -13.2);
    ctx.closePath();
  };
  ctx.fillStyle = "#4d6775";
  traceVisor();
  ctx.fill();
  ctx.save();
  traceVisor();
  ctx.clip();
  // Bright sky-blue upper-right glass fill
  ctx.fillStyle = "#9ecde2";
  ctx.beginPath();
  ctx.ellipse(7.5, -7.8, 12.2, 7.4, -0.05, 0, Math.PI * 2);
  ctx.fill();
  // Bold white glossy specular oval highlight
  ctx.fillStyle = "rgba(255,255,255,0.95)";
  ctx.beginPath();
  ctx.ellipse(9.4, -9.2, 4.9, 2.3, -0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  traceVisor();
  ctx.stroke();

  drawHat(ctx, hat, color);
  ctx.restore();

  if (opts.name) {
    ctx.save();
    ctx.font = `700 ${Math.round(12 * Math.max(0.9, scale * 0.9))}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    const ty = y - 31 * scale - bob * scale - (hat !== "none" ? 9 * scale : 0);
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "rgba(10, 14, 22, 0.88)";
    ctx.strokeText(opts.name, x, ty);
    ctx.fillStyle = opts.nameColor || "#f8fafc";
    ctx.fillText(opts.name, x, ty);
    ctx.restore();
  }
}

export function drawDeadBody(ctx, b, now) {
  const color = getColorById(b.color);
  // Viper acid kill: 3 distinct decay stages (0 = slightly dissolved, 1 = very dissolved, 2 = bone only)
  let stage = -1;
  if (b.acid && b.dissolveAt) {
    const remain = Math.max(0, b.dissolveAt - now);
    const total = Math.max(1, b.dissolveAt - b.createdAt);
    const frac = 1 - remain / total; // 0 -> 1 over dissolveTime
    stage = frac < 0.34 ? 0 : frac < 0.68 ? 1 : 2;
  }
  ctx.save();
  ctx.translate(b.x, b.y);

  // Viper kill: bubbling green acid puddle under the body
  if (b.acid) {
    ctx.save();
    ctx.fillStyle = "rgba(34, 197, 94, 0.55)";
    ctx.strokeStyle = "#166534";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 10, 26, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(134, 239, 172, 0.72)";
    ctx.beginPath();
    ctx.ellipse(-7, 8, 6, 3, -0.2, 0, Math.PI * 2);
    ctx.ellipse(9, 12, 4.5, 2.2, 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  if (stage < 2) {
    // Lower half body (shrinks/fades during stage 1)
    ctx.save();
    if (stage === 0) ctx.globalAlpha = 0.92;
    else if (stage === 1) { ctx.globalAlpha = 0.58; ctx.scale(0.82, 0.72); }
    ctx.fillStyle = stage === 1 ? "#6b7280" : color.shadow;
    ctx.strokeStyle = "#12151c";
    ctx.lineWidth = 2.4;
    roundRectPath(ctx, -16, -2, 30, 16, 7);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // White bone (always visible; lies flat alone in final stage 2!)
  ctx.save();
  if (stage === 2) {
    ctx.translate(-2, 4);
    ctx.rotate(Math.PI * 0.48);
  }
  ctx.fillStyle = "#f1f5f9";
  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth = 1.8;
  roundRectPath(ctx, -4, -14, 7, 14, 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(-4, -14, 4, 0, Math.PI * 2);
  ctx.arc(3, -14, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

function drawOutfit(ctx, outfit) {
  if (outfit === "suit") {
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(-13, 2, 26, 12);
    ctx.fillStyle = "#f8fafc";
    ctx.beginPath();
    ctx.moveTo(-4, 2); ctx.lineTo(5, 2); ctx.lineTo(2, 10); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#dc2626";
    ctx.beginPath();
    ctx.moveTo(0.5, 2); ctx.lineTo(2.5, 2); ctx.lineTo(3, 9); ctx.lineTo(1.5, 11); ctx.lineTo(0, 9); ctx.closePath();
    ctx.fill();
  } else if (outfit === "labcoat") {
    ctx.fillStyle = "#f1f5f9";
    ctx.fillRect(-13, 1, 26, 12);
    ctx.fillStyle = "#334155";
    ctx.fillRect(-1, 1, 4, 12);
  } else if (outfit === "vest") {
    ctx.fillStyle = "#f59e0b";
    ctx.fillRect(-13, 1, 26, 12);
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(-13, 5, 26, 2.5);
    ctx.fillRect(-13, 9.5, 26, 2);
  } else if (outfit === "badge") {
    ctx.fillStyle = "#1d4ed8";
    ctx.fillRect(-13, 2, 26, 12);
    ctx.fillStyle = "#facc15";
    ctx.beginPath();
    ctx.arc(6, 7, 3.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (outfit === "scarf") {
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(-13, 0, 26, 5.5);
    ctx.fillRect(4, 3, 4.5, 9);
  }
}

function drawHat(ctx, hat, color) {
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = "#12151c";
  if (hat === "cap") {
    ctx.fillStyle = color.main;
    ctx.beginPath(); ctx.arc(0, -16, 11, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = color.shadow;
    ctx.beginPath(); ctx.ellipse(9, -15.5, 8, 2.6, 0.1, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (hat === "tophat") {
    ctx.fillStyle = "#1e293b";
    roundRectPath(ctx, -14, -19, 28, 4, 2); ctx.fill(); ctx.stroke();
    roundRectPath(ctx, -9, -33, 18, 15, 2.5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#dc2626";
    ctx.fillRect(-9, -22, 18, 3);
  } else if (hat === "beanie") {
    ctx.fillStyle = "#334155";
    ctx.beginPath(); ctx.arc(0, -15, 12, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#e2e8f0";
    ctx.beginPath(); ctx.arc(0, -28, 3.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (hat === "crown") {
    ctx.fillStyle = "#facc15";
    ctx.beginPath();
    ctx.moveTo(-10, -16); ctx.lineTo(-11, -27); ctx.lineTo(-4, -22);
    ctx.lineTo(0, -29); ctx.lineTo(4, -22); ctx.lineTo(11, -27); ctx.lineTo(10, -16);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (hat === "sprout") {
    ctx.strokeStyle = "#16a34a"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, -17); ctx.lineTo(0, -26); ctx.stroke();
    ctx.fillStyle = "#4ade80"; ctx.strokeStyle = "#12151c"; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(-6, -26, 6, 3, -0.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(6, -26, 6, 3, 0.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (hat === "horns") {
    ctx.fillStyle = "#dc2626";
    ctx.beginPath(); ctx.moveTo(-9, -15); ctx.lineTo(-13, -29); ctx.lineTo(-4, -18); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(9, -15); ctx.lineTo(13, -29); ctx.lineTo(4, -18); ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (hat === "halo") {
    ctx.strokeStyle = "#facc15"; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.ellipse(0, -27, 11, 3.5, 0, 0, Math.PI * 2); ctx.stroke();
  } else if (hat === "wizard") {
    ctx.fillStyle = "#4f46e5";
    ctx.beginPath(); ctx.moveTo(-14, -16); ctx.lineTo(0, -36); ctx.lineTo(14, -16); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#facc15";
    ctx.beginPath(); ctx.arc(0, -24, 2.2, 0, Math.PI * 2); ctx.fill();
  }
}

// Fast radial raycast visibility polygon against wall segments (72 rays = smooth & cheap on phones)
function computeVisibilityPolygon(ox, oy, radius, segments) {
  const numRays = 96;
  const pts = [];
  const minX = ox - radius;
  const maxX = ox + radius;
  const minY = oy - radius;
  const maxY = oy + radius;

  // Filter nearby segments once per frame
  const near = [];
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (
      Math.max(s.x1, s.x2) < minX ||
      Math.min(s.x1, s.x2) > maxX ||
      Math.max(s.y1, s.y2) < minY ||
      Math.min(s.y1, s.y2) > maxY
    ) {
      continue;
    }
    near.push(s);
  }

  for (let r = 0; r < numRays; r++) {
    const angle = (r / numRays) * Math.PI * 2;
    const dx = Math.cos(angle) * radius;
    const dy = Math.sin(angle) * radius;
    let bestT = 1;

    for (let i = 0; i < near.length; i++) {
      const s = near[i];
      const sx = s.x2 - s.x1;
      const sy = s.y2 - s.y1;
      const denom = dx * sy - dy * sx;
      if (Math.abs(denom) < 1e-7) continue;
      const t = ((s.x1 - ox) * sy - (s.y1 - oy) * sx) / denom;
      const u = ((s.x1 - ox) * dy - (s.y1 - oy) * dx) / denom;
      if (t >= 0 && t < bestT && u >= 0 && u <= 1) {
        bestT = t;
      }
    }
    pts.push({ x: ox + dx * bestT, y: oy + dy * bestT });
  }
  return pts;
}


function drawSkeldProps(ctx, map, animT) {
  if (map.id !== "skeld") return;
  const glow = 0.55 + 0.45 * Math.sin(animT * 3.2);

  // Cafeteria round emergency table with glass dome button
  if (map.tableRect) {
    const t = map.tableRect;
    const cx = t.x + t.w / 2;
    const cy = t.y + t.h / 2;
    ctx.fillStyle = "rgba(0,0,0,0.32)";
    ctx.beginPath(); ctx.ellipse(cx, cy + 10, 56, 42, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#64748b";
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(cx, cy, 52, 38, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#94a3b8";
    ctx.beginPath(); ctx.ellipse(cx, cy - 3, 44, 30, 0, 0, Math.PI * 2); ctx.fill();
    // Red emergency button under glass box
    ctx.fillStyle = "#cbd5e1";
    roundRectPath(ctx, cx - 14, cy - 12, 28, 20, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#ef4444";
    ctx.beginPath(); ctx.arc(cx, cy - 2, 8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(224,242,254,0.85)";
    ctx.fillStyle = "rgba(186,230,253,0.22)";
    roundRectPath(ctx, cx - 13, cy - 15, 26, 20, 5); ctx.fill(); ctx.stroke();
  }

  // Cafeteria side tables
  for (const [tx, ty] of [[1205, 210], [1205, 345], [1485, 210], [1485, 345]]) {
    ctx.fillStyle = "#475569"; ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 2;
    roundRectPath(ctx, tx - 30, ty - 18, 60, 36, 8); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#94a3b8";
    roundRectPath(ctx, tx - 24, ty - 13, 48, 26, 5); ctx.fill();
  }

  // Reactor glowing cyan core
  ctx.save();
  const rCoreGrad = ctx.createRadialGradient(165, 680, 6, 165, 680, 54);
  rCoreGrad.addColorStop(0, `rgba(56, 189, 248, ${0.75 + glow * 0.25})`);
  rCoreGrad.addColorStop(0.55, "rgba(14, 165, 233, 0.3)");
  rCoreGrad.addColorStop(1, "rgba(14, 165, 233, 0)");
  ctx.fillStyle = rCoreGrad;
  ctx.beginPath(); ctx.arc(165, 680, 54, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#0f172a"; ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(165, 680, 26, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#7dd3fc";
  ctx.beginPath(); ctx.arc(165, 680, 14, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  // Upper & Lower Engine thrusters
  for (const [ex, ey] of [[420, 240], [420, 1100]]) {
    ctx.fillStyle = "#334155"; ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 3;
    roundRectPath(ctx, ex - 44, ey - 32, 88, 64, 10); ctx.fill(); ctx.stroke();
    ctx.fillStyle = `rgba(251, 146, 60, ${0.6 + glow * 0.3})`;
    ctx.beginPath(); ctx.arc(ex - 16, ey, 16, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fef08a";
    ctx.beginPath(); ctx.arc(ex - 16, ey, 7, 0, Math.PI * 2); ctx.fill();
  }

  // MedBay scanner pad + medical beds
  ctx.strokeStyle = `rgba(74, 222, 128, ${0.45 + glow * 0.4})`;
  ctx.fillStyle = "rgba(34, 197, 94, 0.16)";
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(895, 365, 24, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  for (const by of [255, 305, 355]) {
    ctx.fillStyle = "#cbd5e1"; ctx.strokeStyle = "#475569"; ctx.lineWidth = 2;
    roundRectPath(ctx, 775, by, 42, 20, 5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#e2e8f0";
    roundRectPath(ctx, 779, by + 3, 12, 14, 3); ctx.fill();
  }

  // Weapons turret chair
  ctx.fillStyle = "#1e293b"; ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(1850, 245, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = "rgba(56,189,248,0.5)";
  ctx.beginPath(); ctx.moveTo(1850, 223); ctx.lineTo(1850, 267); ctx.moveTo(1828, 245); ctx.lineTo(1872, 245); ctx.stroke();

  // Admin glowing map table
  ctx.fillStyle = "#1e293b"; ctx.strokeStyle = "#22c55e"; ctx.lineWidth = 2.5;
  roundRectPath(ctx, 1480, 705, 80, 48, 6); ctx.fill(); ctx.stroke();
  ctx.fillStyle = `rgba(34, 197, 94, ${0.25 + glow * 0.2})`;
  ctx.fillRect(1488, 713, 64, 32);

  // Storage cargo crates
  for (const [cx, cy, cw, ch, col] of [
    [1140, 1000, 44, 44, "#92400e"],
    [1310, 960, 50, 38, "#78350f"],
    [1160, 1140, 48, 42, "#a16207"],
    [1300, 1110, 42, 42, "#713f12"],
  ]) {
    ctx.fillStyle = col; ctx.strokeStyle = "#1c1917"; ctx.lineWidth = 2;
    roundRectPath(ctx, cx, cy, cw, ch, 5); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.18)";
    ctx.beginPath(); ctx.moveTo(cx + 6, cy + 6); ctx.lineTo(cx + cw - 6, cy + ch - 6); ctx.stroke();
  }

  // O2 indoor green trees
  for (const [tx, ty] of [[1655, 535], [1765, 485]]) {
    ctx.fillStyle = "#78350f";
    ctx.beginPath(); ctx.arc(tx, ty, 14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#16a34a";
    ctx.beginPath(); ctx.arc(tx - 6, ty - 4, 12, 0, Math.PI * 2); ctx.arc(tx + 7, ty - 2, 11, 0, Math.PI * 2); ctx.arc(tx, ty + 6, 11, 0, Math.PI * 2); ctx.fill();
  }

  // Electrical breaker banks
  ctx.fillStyle = "#1f2937"; ctx.strokeStyle = "#facc15"; ctx.lineWidth = 2;
  roundRectPath(ctx, 750, 705, 190, 26, 4); ctx.fill(); ctx.stroke();
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i % 2 === 0 ? "#22c55e" : "#facc15";
    ctx.beginPath(); ctx.arc(770 + i * 28, 718, 3.2, 0, Math.PI * 2); ctx.fill();
  }

  // Security CRT monitor bank
  ctx.fillStyle = "#0f172a"; ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 2;
  roundRectPath(ctx, 485, 625, 80, 26, 4); ctx.fill(); ctx.stroke();
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = `rgba(56, 189, 248, ${0.4 + 0.3 * Math.sin(animT * 5 + i)})`;
    ctx.fillRect(492 + i * 18, 631, 13, 14);
  }

  // Shields honeycomb glow
  ctx.strokeStyle = `rgba(250, 204, 21, ${0.4 + glow * 0.4})`;
  ctx.lineWidth = 2.5;
  for (const [hx, hy] of [[1905, 1085], [1935, 1065], [1965, 1085], [1935, 1105]]) {
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const px = hx + Math.cos(a) * 12;
      const py = hy + Math.sin(a) * 12;
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.stroke();
  }
}

export function drawWorld(ctx, canvas, map, state, renderPlayers, camera, animT, opts = {}) {
  const cw = canvas.width;
  const ch = canvas.height;
  const isLobby = map.id === "lobby";
  const now = opts.now || Date.now();
  const you = renderPlayers.find((p) => p.id === state.youId);
  const myTasksPending = (state.tasks || []).filter((t) => !t.done);
  const myTaskById = new Map(myTasksPending.map((t) => [t.id, t]));
  const myTaskIds = new Set(myTasksPending.map((t) => t.id));
  const closedSet = new Set(state.closedDoorIds || []);

  // Starfield backdrop
  ctx.fillStyle = "#060b14";
  ctx.fillRect(0, 0, cw, ch);
  ctx.fillStyle = "rgba(226, 232, 240, 0.5)";
  for (let i = 0; i < 65; i++) {
    const sx = ((i * 251 + 47) % (cw + 120)) - 60;
    const sy = ((i * 389 + 29) % (ch + 120)) - 60;
    ctx.beginPath();
    ctx.arc(sx, sy, i % 5 === 0 ? 1.8 : 1.1, 0, Math.PI * 2);
    ctx.fill();
  }

  const zoom = opts.zoom || 1;
  ctx.save();
  ctx.translate(cw / 2, ch / 2);
  if (zoom !== 1) ctx.scale(zoom, zoom);
  ctx.translate(-camera.x, -camera.y);

  const bgImg = map.backgroundImage ? getMapImage(map.backgroundImage) : null;
  if (bgImg) {
    // 1:1 Skeld map artwork
    ctx.drawImage(bgImg, 0, 0, map.width, map.height);
  } else {
    // Corridors
    for (const c of map.corridors || []) {
      ctx.fillStyle = c.color || "#334155";
      ctx.fillRect(c.x, c.y, c.w, c.h);
    }

    // Rooms + labels
    for (const room of map.rooms) {
      ctx.fillStyle = room.color;
      roundRectPath(ctx, room.x, room.y, room.w, room.h, 12);
      ctx.fill();
      ctx.strokeStyle = "rgba(15, 23, 42, 0.25)";
      ctx.lineWidth = 2;
      for (let gx = room.x + 80; gx < room.x + room.w; gx += 80) {
        ctx.beginPath(); ctx.moveTo(gx, room.y); ctx.lineTo(gx, room.y + room.h); ctx.stroke();
      }
      ctx.font = "800 18px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "rgba(248, 250, 252, 0.22)";
      ctx.fillText(room.name.toUpperCase(), room.x + room.w / 2, room.y + room.h / 2);
    }

    // Walls
    for (const w of map.walls) {
      ctx.fillStyle = map.wallColor;
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(w.x, w.y, w.w, w.h);
    }

    // Rich room interiors & props fallback
    drawSkeldProps(ctx, map, animT);

  }

  // Crisp "EMERGENCY" text on the center Cafeteria emergency table (always visible over skeld.png!)
  if (map.id === "skeld") {
    const emSt = (map.stations || []).find((s) => s.type === "emergency");
    if (emSt) {
      ctx.save();
      ctx.font = "900 15px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(10, 14, 22, 0.95)";
      ctx.strokeText("EMERGENCY", emSt.x, emSt.y + 38);
      ctx.fillStyle = "#f8fafc";
      ctx.fillText("EMERGENCY", emSt.x, emSt.y + 38);
      ctx.restore();
    }
  }

  // Closed Sabotage Doors
  for (const d of map.doors || []) {
    const isClosed = closedSet.has(d.id);
    if (!isClosed) continue;
    ctx.fillStyle = "#64748b";
    ctx.strokeStyle = "#f87171";
    ctx.lineWidth = 2.5;
    ctx.fillRect(d.x, d.y, d.w, d.h);
    ctx.strokeRect(d.x, d.y, d.w, d.h);
  }

  // Vents (on Skeld artwork, the metal vent grates are already drawn in skeld.png)
  if (!isLobby && !bgImg) {
    for (const v of map.vents || []) {
      ctx.save();
      ctx.fillStyle = "#334155";
      ctx.strokeStyle = opts.highlightId === v.id ? "#facc15" : "#94a3b8";
      ctx.lineWidth = opts.highlightId === v.id ? 3 : 2;
      roundRectPath(ctx, v.x - 18, v.y - 11, 36, 22, 4);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2.2;
      for (let sx = -10; sx <= 10; sx += 5) {
        ctx.beginPath(); ctx.moveTo(v.x + sx, v.y - 7); ctx.lineTo(v.x + sx, v.y + 7); ctx.stroke();
      }
      ctx.restore();
    }
  }

  // Cameras (blink red directly on the baked-in Skeld camera artwork when watched)
  for (const cam of map.cameras || []) {
    ctx.save();
    if (!bgImg) {
      ctx.fillStyle = "#1e293b";
      ctx.strokeStyle = "#090d14";
      ctx.lineWidth = 1.8;
      roundRectPath(ctx, cam.x - 11, cam.y - 6, 22, 12, 3);
      ctx.fill();
      ctx.stroke();
    }
    const pulseOn = state.camsActive ? (0.5 + 0.5 * Math.sin(animT * 2.4)) : 0;
    if (state.camsActive && pulseOn > 0.22) {
      const glow = ctx.createRadialGradient(cam.x, cam.y, 1, cam.x, cam.y, 14);
      glow.addColorStop(0, `rgba(239, 68, 68, ${0.92 * pulseOn})`);
      glow.addColorStop(1, "rgba(239, 68, 68, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cam.x, cam.y, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 58, 58, ${0.5 + 0.5 * pulseOn})`;
      ctx.beginPath();
      ctx.arc(cam.x, cam.y, 3.6, 0, Math.PI * 2);
      ctx.fill();
    } else if (!bgImg) {
      ctx.fillStyle = "#334155";
      ctx.beginPath();
      ctx.arc(cam.x, cam.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Task Stations: pulsing yellow circle shown ONLY for the viewer's own remaining tasks (never for Impostors)
  const viewerIsImp = Boolean(you && you.role && ["impostor", "shapeshifter", "phantom", "viper"].includes(you.role));
  if (!isLobby && !viewerIsImp) {
    for (const t of map.tasks || []) {
      const assigned = myTaskById.get(t.id);
      const isMine = Boolean(assigned);
      if (!isMine && bgImg) continue;
      let tx = t.x;
      let ty = t.y;
      if (t.id === "clean_vent" && assigned && assigned.ventId) {
        const vDef = (map.vents || []).find((v) => v.id === assigned.ventId);
        if (vDef) { tx = vDef.x; ty = vDef.y; }
      }
      const isNear = opts.highlightId === t.id;
      ctx.save();
      const pulse = isMine ? 0.65 + 0.35 * Math.sin(animT * 5) : 0.35;
      ctx.fillStyle = isMine ? `rgba(250, 204, 21, ${pulse * 0.34})` : "rgba(148, 163, 184, 0.22)";
      ctx.strokeStyle = isNear ? "#ffffff" : isMine ? "#facc15" : "#64748b";
      ctx.lineWidth = isMine || isNear ? 3 : 1.5;
      ctx.beginPath();
      ctx.arc(tx, ty, isMine ? (isNear ? 20 : 17) : 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // Stations (circles & labels visible in Dropship Lobby; hidden on Skeld except urgent sabotage alert glow)
  for (const st of map.stations || []) {
    const isNear = opts.highlightId === st.id;
    const isSabMatch =
      state.sabotage &&
      ((st.type === "fix_lights" && state.sabotage.type === "lights") ||
        (st.type === "fix_comms" && state.sabotage.type === "comms") ||
        (st.type === "fix_reactor" && state.sabotage.type === "reactor") ||
        (st.type === "fix_o2" && state.sabotage.type === "o2"));

    if (!isLobby && bgImg && !isSabMatch) continue;

    ctx.save();
    ctx.fillStyle = isSabMatch
      ? `rgba(239, 68, 68, ${0.35 + 0.25 * Math.sin(animT * 8)})`
      : isNear
        ? "rgba(250, 204, 21, 0.28)"
        : "rgba(15, 23, 42, 0.3)";
    ctx.strokeStyle = isSabMatch ? "#ef4444" : isNear ? "#facc15" : st.color;
    ctx.lineWidth = isSabMatch || isNear ? 3.5 : 2;
    ctx.beginPath();
    ctx.arc(st.x, st.y, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.font = "700 11px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = isSabMatch ? "#fca5a5" : "#f8fafc";
    ctx.fillText(st.label, st.x, st.y + 32);
    ctx.restore();
  }

  // Shapeshifter evidence blobs
  for (const ev of state.evidence || []) {
    const c = getColorById(ev.color);
    ctx.fillStyle = c.main;
    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    ctx.ellipse(ev.x, ev.y + 10, 11, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Visual task effects (visible to EVERYONE in real time!)
  for (const ve of state.visualEffects || []) {
    ctx.save();
    if (ve.type === "submit_scan") {
      // MedBay Scan: glowing lime-green holographic scanner pad + sweeping rings
      const glow = 0.55 + 0.35 * Math.sin(animT * 6);
      const grad = ctx.createRadialGradient(ve.x, ve.y + 4, 4, ve.x, ve.y + 4, 48);
      grad.addColorStop(0, `rgba(74, 222, 128, ${glow * 0.55})`);
      grad.addColorStop(1, "rgba(74, 222, 128, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(ve.x, ve.y + 4, 48, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "#4ade80";
      ctx.lineWidth = 3;
      const ringY = ve.y + 18 - ((animT * 42) % 44);
      ctx.beginPath();
      ctx.ellipse(ve.x, ringY, 26, 9, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = "rgba(134, 239, 172, 0.85)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(ve.x, ve.y + 16, 28, 11, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (ve.type === "clear_asteroids") {
      // Weapons: twin laser turrets firing pink/red bolts outward into space!
      const turretX = ve.x + 250;
      const turretY = ve.y;
      const flash = Math.sin(animT * 24) > 0;
      const bolt1X = turretX + 34 + ((animT * 420) % 210);
      const bolt2X = turretX + 34 + (((animT * 420) + 105) % 210);
      ctx.strokeStyle = "#fb7185";
      ctx.lineWidth = 6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(bolt1X, turretY - 12);
      ctx.lineTo(bolt1X + 44, turretY - 12);
      ctx.moveTo(bolt2X, turretY + 12);
      ctx.lineTo(bolt2X + 44, turretY + 12);
      ctx.stroke();

      ctx.strokeStyle = "#ffe4e6";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(bolt1X + 4, turretY - 12);
      ctx.lineTo(bolt1X + 40, turretY - 12);
      ctx.moveTo(bolt2X + 4, turretY + 12);
      ctx.lineTo(bolt2X + 40, turretY + 12);
      ctx.stroke();

      if (flash) {
        ctx.fillStyle = "rgba(251, 113, 133, 0.7)";
        ctx.beginPath();
        ctx.arc(turretX + 22, turretY - 12, 12, 0, Math.PI * 2);
        ctx.arc(ve.x, ve.y, 18, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (ve.type === "empty_garbage" || ve.type === "empty_chute_storage") {
      // Storage Chute: hatch blasting tumbling trash debris into space!
      const chuteX = ve.x;
      const chuteY = ve.y + 84;
      ctx.fillStyle = "rgba(250, 204, 21, 0.25)";
      ctx.fillRect(chuteX - 30, chuteY - 10, 60, 22);
      ctx.strokeStyle = "#facc15";
      ctx.lineWidth = 2.5;
      ctx.strokeRect(chuteX - 30, chuteY - 10, 60, 22);

      const colors = ["#94a3b8", "#4ade80", "#facc15", "#e2e8f0", "#cbd5e1", "#a3e635"];
      for (let i = 0; i < 12; i++) {
        const phase = (animT * 1.8 + i * 0.19) % 1;
        const dx = Math.sin(i * 2.7 + animT * 4) * (18 + phase * 55);
        const dy = phase * 185;
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - phase * 0.85);
        ctx.translate(chuteX + dx, chuteY + 12 + dy);
        ctx.rotate(animT * 5 + i);
        ctx.fillStyle = colors[i % colors.length];
        ctx.fillRect(-6, -5, 12, 10);
        ctx.restore();
      }
    } else if (ve.type === "prime_shields") {
      // Shields: bright pulsing golden-white exterior shield lights
      const pulse = 0.65 + 0.35 * Math.sin(animT * 8);
      const grad = ctx.createRadialGradient(ve.x, ve.y, 10, ve.x, ve.y, 110);
      grad.addColorStop(0, `rgba(254, 240, 138, ${pulse * 0.45})`);
      grad.addColorStop(1, "rgba(254, 240, 138, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(ve.x, ve.y, 110, 0, Math.PI * 2);
      ctx.fill();
    } else if (ve.type === "kill_anim") {
      // Short punchy kill impact: red flash ring + crisp diagonal slash lines + droplets
      const rem = Math.max(0, Math.min(1, (ve.until - (now || Date.now())) / 550));
      const p = 1 - rem; // 0 -> 1 over 550ms
      // Red impact flash halo
      const grad = ctx.createRadialGradient(ve.x, ve.y, 2, ve.x, ve.y, 24 + p * 54);
      grad.addColorStop(0, `rgba(239, 68, 68, ${0.85 * rem})`);
      grad.addColorStop(0.55, `rgba(220, 38, 38, ${0.4 * rem})`);
      grad.addColorStop(1, "rgba(220, 38, 38, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(ve.x, ve.y, 24 + p * 54, 0, Math.PI * 2);
      ctx.fill();
      // Expanding shockwave ring
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.85 * rem})`;
      ctx.lineWidth = 4 * rem + 1;
      ctx.beginPath();
      ctx.arc(ve.x, ve.y, 12 + p * 44, 0, Math.PI * 2);
      ctx.stroke();
      // Crisp comic X slash
      const sLen = 22 + p * 26;
      ctx.strokeStyle = `rgba(255, 240, 240, ${rem})`;
      ctx.lineWidth = 5 * rem + 1;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(ve.x - sLen, ve.y - sLen * 0.7);
      ctx.lineTo(ve.x + sLen, ve.y + sLen * 0.7);
      ctx.moveTo(ve.x + sLen * 0.8, ve.y - sLen * 0.8);
      ctx.lineTo(ve.x - sLen * 0.8, ve.y + sLen * 0.8);
      ctx.stroke();
      // Spilled blood splash puddles + flying crimson droplets
      ctx.fillStyle = `rgba(185, 28, 28, ${0.85 * rem})`;
      ctx.beginPath();
      ctx.ellipse(ve.x, ve.y + 8, 16 + p * 26, 9 + p * 14, 0, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2 + 0.28;
        const d = 10 + p * (36 + (i % 3) * 14);
        ctx.fillStyle = i % 3 === 0 ? "#991b1b" : "#ef4444";
        ctx.globalAlpha = rem;
        ctx.beginPath();
        ctx.arc(ve.x + Math.cos(ang) * d, ve.y + Math.sin(ang) * d, 5.5 * rem + 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (ve.type === "vent_jump") {
      // Quick vent grate flip + crewmate hopping into or out of the vent
      const rem = Math.max(0, Math.min(1, (ve.until - (now || Date.now())) / 450));
      const p = 1 - rem; // 0 -> 1 over 450ms
      const isIn = ve.dir !== "out";
      const hopArc = Math.sin(p * Math.PI); // 0 -> 1 -> 0
      const flap = Math.sin(p * Math.PI);
      // Dark open vent shaft hole
      ctx.fillStyle = `rgba(9, 13, 20, ${0.85 * flap})`;
      roundRectPath(ctx, ve.x - 16, ve.y - 9, 32, 18, 4);
      ctx.fill();
      // Expanding puff ring
      ctx.strokeStyle = `rgba(226, 232, 240, ${0.65 * rem})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(ve.x, ve.y, 12 + p * 22, 0, Math.PI * 2);
      ctx.stroke();
      // Flipped metal vent grate lid
      ctx.save();
      ctx.translate(ve.x - 16, ve.y - 9 - flap * 8);
      ctx.rotate(-flap * 0.95);
      ctx.fillStyle = "#64748b";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2;
      roundRectPath(ctx, 0, 0, 32, 12, 3);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      // Hopping shrinking/growing mini crewmate
      const sc = isIn ? Math.max(0.22, 1.25 * (1 - p)) : Math.max(0.22, 1.25 * p);
      const oy = -hopArc * 42;
      ctx.globalAlpha = isIn ? Math.max(0.15, rem) : Math.min(1, p + 0.25);
      drawCrewmate(ctx, ve.x, ve.y + oy, {
        scale: sc,
        color: ve.color,
        hat: ve.hat,
        outfit: ve.outfit,
        facing: 1,
        moving: true,
        animT,
      });
    } else if (ve.type === "phantom_vanish" || ve.type === "phantom_appear" || ve.type === "color_splash") {
      // Colored Phantom Vanish / Appear puff visible to anyone looking
      const c = getColorById(ve.color || "purple");
      const age = Math.max(0, Math.min(1, ((ve.until - (now || Date.now())) / 900)));
      const rad = ve.type === "phantom_vanish" ? 36 * (1 - age * 0.5) : 14 + age * 26;
      ctx.globalAlpha = 0.25 + age * 0.65;
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + animT * 4;
        ctx.fillStyle = i % 2 === 0 ? c.main : "#f8fafc";
        ctx.beginPath();
        ctx.arc(ve.x + Math.cos(ang) * rad * 0.55, ve.y + Math.sin(ang) * rad * 0.45, 9 * age + 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = c.main;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ve.x, ve.y, rad, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.strokeStyle = "#22d3ee";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(ve.x, ve.y, 22 + 12 * Math.sin(animT * 10), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Dead Bodies
  for (const b of state.bodies || []) {
    drawDeadBody(ctx, b, now);
  }

  // Players (sorted by Y for natural overlap)
  const sorted = [...renderPlayers]
    .filter((p) => p.visible !== false && p.x !== null && p.y !== null)
    .sort((a, b) => a.y - b.y);
  for (const p of sorted) {
    if (p.inVent) continue;
    const isSelf = p.id === state.youId;
    const alpha = p.invisible ? (isSelf || p.isImpostorTeam ? 0.32 : 0) : (p.connected === false ? 0.5 : 1);
    if (alpha <= 0) continue;
    drawCrewmate(ctx, p.x, p.y, {
      color: p.color,
      hat: p.hat,
      outfit: p.outfit,
      facing: p.facing,
      moving: p.moving,
      animT,
      isGhost: !p.alive,
      shielded: p.shielded,
      name: p.isBot ? `${p.name} [BOT]` : p.name,
      nameColor: p.isImpostorTeam ? "#f87171" : "#f8fafc",
      alpha: p.inVent ? 0.25 : alpha,
    });
  }

  ctx.restore();

  // 2D Raycasting Vision Mask — soft room lighting (camera zoom controls viewing distance)
  if (!isLobby && state.phase === "playing" && you && you.alive && opts.activeSegments) {
    const lightsOut = state.sabotage && state.sabotage.type === "lights" && !you.isImpostorTeam;
    const baseR = state.visionRadius || 210;
    const r = Math.min(baseR * 1.15, Math.hypot(cw, ch));
    const poly = computeVisibilityPolygon(camera.x, camera.y, r, opts.activeSegments);
    const lc = getLightCanvas(cw, ch);
    const cx = cw / 2 + (you.x - camera.x) * zoom;
    const cy = ch / 2 + (you.y - camera.y) * zoom;

    if (lc) {
      const lctx = lc.getContext("2d");
      lctx.clearRect(0, 0, cw, ch);
      lctx.globalCompositeOperation = "source-over";
      lctx.fillStyle = lightsOut ? "rgba(4, 7, 14, 0.84)" : "rgba(8, 12, 22, 0.48)";
      lctx.fillRect(0, 0, cw, ch);

      if (poly.length > 2) {
        lctx.save();
        lctx.beginPath();
        lctx.moveTo(cw / 2 + (poly[0].x - camera.x) * zoom, ch / 2 + (poly[0].y - camera.y) * zoom);
        for (let i = 1; i < poly.length; i++) {
          lctx.lineTo(cw / 2 + (poly[i].x - camera.x) * zoom, ch / 2 + (poly[i].y - camera.y) * zoom);
        }
        lctx.closePath();
        lctx.clip();

        lctx.globalCompositeOperation = "destination-out";
        const sr = r * zoom;
        const grad = lctx.createRadialGradient(cx, cy, sr * 0.08, cx, cy, sr);
        grad.addColorStop(0, "rgba(0, 0, 0, 1)");
        grad.addColorStop(0.55, "rgba(0, 0, 0, 0.96)");
        grad.addColorStop(0.78, "rgba(0, 0, 0, 0.52)");
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");
        lctx.fillStyle = grad;
        lctx.fillRect(0, 0, cw, ch);
        lctx.restore();
      }
      ctx.drawImage(lc, 0, 0);
    }
  }

  // Directional arrows around viewer for Noisemaker alerts & Tracker ping
  if (!isLobby && you) {
    const drawArrow = (tx, ty, color) => {
      const ang = Math.atan2(ty - you.y, tx - you.x);
      const ax = cw / 2 + Math.cos(ang) * 78;
      const ay = ch / 2 + Math.sin(ang) * 78;
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(ang);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-8, -8);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-8, 8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };
    // Yellow-green notched chevron arrows for active multi-step task next stages
    const commsOut = state.sabotage && state.sabotage.type === "comms";
    const isImpRole = you.role && ["impostor", "shapeshifter", "phantom", "viper"].includes(you.role);
    if (!commsOut && !isImpRole) {
      const pulse = 1 + Math.sin(animT * 5.2) * 0.08;
      for (const t of state.tasks || []) {
        if (t.done || !t.showArrow) continue;
        const def = (map.tasks || []).find((d) => d.id === t.id);
        if (!def) continue;
        let tx = def.x;
        let ty = def.y;
        if (t.id === "clean_vent" && t.ventId) {
          const vDef = (map.vents || []).find((v) => v.id === t.ventId);
          if (vDef) { tx = vDef.x; ty = vDef.y; }
        }
        const dist = Math.hypot(tx - you.x, ty - you.y);
        if (dist < 100) continue; // Already at the target station
        const ang = Math.atan2(ty - you.y, tx - you.x);
        const orbitR = Math.min(Math.min(cw, ch) * 0.36, 175);
        const ax = cw / 2 + Math.cos(ang) * orbitR;
        const ay = ch / 2 + Math.sin(ang) * orbitR;
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(ang);
        ctx.scale(pulse, pulse);
        ctx.beginPath();
        ctx.moveTo(22, 0);
        ctx.lineTo(-14, -15);
        ctx.lineTo(-6, 0);
        ctx.lineTo(-14, 15);
        ctx.closePath();
        const ag = ctx.createLinearGradient(-14, 0, 22, 0);
        ag.addColorStop(0, "#65a30d");
        ag.addColorStop(0.55, "#bef264");
        ag.addColorStop(1, "#eaff7b");
        ctx.fillStyle = ag;
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#1a2e05";
        ctx.lineJoin = "round";
        ctx.stroke();
        ctx.restore();
      }
    }
    // Tracker ping is now displayed as a live pin on the blueprint map screen
    for (const a of state.alerts || []) {
      if (a.type === "noisemaker") drawArrow(a.x, a.y, "#ef4444");
    }
  }
}

export function drawMinimap(canvas, map, state, selfPos) {
  if (!canvas || !map) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  const sx = w / map.width;
  const sy = h / map.height;

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "rgba(10, 16, 28, 0.92)";
  ctx.fillRect(0, 0, w, h);

  const bgImg = map.backgroundImage ? getMapImage(map.backgroundImage) : null;
  if (bgImg) {
    ctx.globalAlpha = 0.88;
    ctx.drawImage(bgImg, 0, 0, w, h);
    ctx.globalAlpha = 1;
  } else {
    // Corridors
    ctx.fillStyle = "#475569";
    for (const c of map.corridors || []) {
      ctx.fillRect(c.x * sx, c.y * sy, c.w * sx, c.h * sy);
    }
    // Rooms
    for (const r of map.rooms) {
      ctx.fillStyle = "#64748b";
      ctx.fillRect(r.x * sx, r.y * sy, r.w * sx, r.h * sy);
    }
  }

  // Yellow task dots (hidden during Comms for Crewmates)
  const myTasksPending = (state.tasks || []).filter((t) => !t.done);
  const myTaskById = new Map(myTasksPending.map((t) => [t.id, t]));
  const myTaskIds = new Set(myTasksPending.map((t) => t.id));
  for (const t of map.tasks || []) {
    const assigned = myTaskById.get(t.id);
    if (!assigned) continue;
    let tx = t.x;
    let ty = t.y;
    if (t.id === "clean_vent" && assigned.ventId) {
      const vDef = (map.vents || []).find((v) => v.id === assigned.ventId);
      if (vDef) { tx = vDef.x; ty = vDef.y; }
    }
    ctx.fillStyle = "#facc15";
    ctx.beginPath();
    ctx.arc(tx * sx, ty * sy, 3.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Self dot
  if (selfPos) {
    ctx.fillStyle = "#22c55e";
    ctx.beginPath();
    ctx.arc(selfPos.x * sx, selfPos.y * sy, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawCharacterPreview(canvas, appearance, animT = 0) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawCrewmate(ctx, canvas.width / 2, canvas.height / 2 + 12, {
    scale: 1.9,
    color: appearance.color,
    hat: appearance.hat,
    outfit: appearance.outfit,
    facing: 1,
    moving: false,
    animT,
  });
}
