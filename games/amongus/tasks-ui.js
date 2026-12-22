// Illustrated, animated interactive mini-games for Skeld tasks + sabotage panels.
// Uses HTML5 Canvas + pure DOM (zero innerHTML, zero external assets) and features the player's own avatar!

import { drawCrewmate } from "./renderer.js";

function el(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

export function renderTaskMiniGame(container, taskDef, onComplete, onClose, avatar = null) {
  container.textContent = "";
  const modal = el("div", "au-modal au-task-modal");
  const header = el("div", "au-modal-header");
  header.appendChild(el("h3", "au-modal-title", taskDef.title));
  const closeBtn = el("button", "au-btn", "Close");
  closeBtn.type = "button";
  closeBtn.addEventListener("click", onClose);
  header.appendChild(closeBtn);
  modal.appendChild(header);

  const body = el("div", "au-modal-body au-task-body");
  modal.appendChild(body);
  container.appendChild(modal);

  let closed = false;
  closeBtn.addEventListener("click", () => { closed = true; });
  const isClosed = () => closed || !body.isConnected;

  const finish = () => {
    closed = true;
    body.textContent = "";
    const msg = el("div", "au-task-done", "✓ TASK COMPLETED!");
    body.appendChild(msg);
    setTimeout(() => onComplete(taskDef.id), 450);
  };

  const id = taskDef.id;
  if (id === "swipe_card") buildSwipeCard(body, avatar, finish);
  else if (id.startsWith("wire_")) buildCanvasWiring(body, finish);
  else if (id.startsWith("download_") || id === "upload_data") buildDataTransfer(body, id.startsWith("download_"), isClosed, finish);
  else if (id === "empty_garbage" || id === "empty_garbage_cafe" || id === "empty_chute_o2" || id === "empty_chute_storage") buildGarbageChute(body, isClosed, finish);
  else if (id === "clean_o2") buildO2Leaves(body, finish);
  else if (id === "clean_vent") buildCleanVent(body, avatar, isClosed, finish);
  else if (id.startsWith("fuel_")) buildFuelTank(body, id, isClosed, finish);
  else if (id === "align_engine" || id === "align_engine_lower") buildAlignEngine(body, finish);
  else if (id === "calibrate_dist") buildCalibrateDials(body, isClosed, finish);
  else if (id === "divert_power") buildDivertSlider(body, isClosed, finish);
  else if (id.startsWith("accept_power")) buildAcceptPower(body, isClosed, finish);
  else if (id === "inspect_sample") buildInspectSample(body, finish);
  else if (id === "prime_shields") buildHexShields(body, isClosed, finish);
  else if (id === "stabilize_steer") buildSteeringCrosshair(body, finish);
  else if (id === "start_reactor") buildStartReactor(body, isClosed, finish);
  else if (id === "unlock_manifolds") buildUnlockManifolds(body, finish);
  else if (id === "clear_asteroids") buildAsteroidsCanvas(body, isClosed, finish);
  else if (id === "chart_course") buildChartCourseCanvas(body, finish);
  else if (id === "submit_scan") buildMedBayScan(body, avatar, isClosed, finish);
  else buildAcceptPower(body, finish);
}

export function renderSabotageFix(container, sab, stationId, onFix, onClose) {
  container.textContent = "";
  const modal = el("div", "au-modal au-task-modal");
  const header = el("div", "au-modal-header");
  const titles = {
    lights: "Fix Lights (Electrical)",
    comms: "Restore Comms",
    o2: "O2 Depletion Keypad",
    reactor: "Reactor Meltdown Stabilizer",
  };
  header.appendChild(el("h3", "au-modal-title", titles[sab.type] || "Sabotage"));
  let closed = false;
  const closeBtn = el("button", "au-btn", "Close");
  closeBtn.type = "button";
  closeBtn.addEventListener("click", () => {
    closed = true;
    if (sab.type === "reactor") onFix({ type: "reactor", hold: false });
    onClose();
  });
  header.appendChild(closeBtn);
  modal.appendChild(header);
  const body = el("div", "au-modal-body au-task-body");
  modal.appendChild(body);
  container.appendChild(modal);

  if (sab.type === "lights") {
    body.appendChild(el("p", "au-task-hint", "Flip all 5 breaker switches ON (green LEDs)."));
    const row = el("div", "au-switch-row");
    const states = [false, true, false, false, true];
    states.forEach((on, i) => {
      const b = el("button", `au-light-switch${on ? " is-on" : ""}`, on ? "ON" : "OFF");
      b.type = "button";
      b.addEventListener("click", () => {
        states[i] = !states[i];
        b.className = `au-light-switch${states[i] ? " is-on" : ""}`;
        b.textContent = states[i] ? "ON" : "OFF";
        if (states.every(Boolean)) { onFix({ type: "lights" }); onClose(); }
      });
      row.appendChild(b);
    });
    body.appendChild(row);
  } else if (sab.type === "comms") {
    buildCommsWave(body, () => closed || !body.isConnected, () => { onFix({ type: "comms" }); onClose(); });
  } else if (sab.type === "o2") {
    const code = sab.code || "12345";
    body.appendChild(el("p", "au-task-hint", `Today's backup code: ${code}`));
    const display = el("div", "au-code-display", "");
    let entered = "";
    const pad = el("div", "au-numpad");
    for (const d of ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "OK"]) {
      const b = el("button", "au-btn au-numpad-btn", d);
      b.type = "button";
      b.addEventListener("click", () => {
        if (d === "C") entered = "";
        else if (d === "OK") {
          if (entered === code) { onFix({ type: "o2", station: stationId, code: entered }); onClose(); }
          else { entered = ""; display.textContent = "WRONG"; return; }
        } else if (entered.length < 5) entered += d;
        display.textContent = entered;
      });
      pad.appendChild(b);
    }
    body.append(display, pad);
  } else if (sab.type === "reactor") {
    body.appendChild(el("p", "au-task-hint", "Hold the biometric scanner! (1 player if <3 alive, else 2.)"));
    const holdBtn = el("button", "au-btn au-btn-danger au-reactor-pad", "✋ HOLD TO STABILIZE");
    holdBtn.type = "button";
    const startHold = () => { holdBtn.classList.add("is-holding"); onFix({ type: "reactor", hold: true }); };
    const endHold = () => { holdBtn.classList.remove("is-holding"); onFix({ type: "reactor", hold: false }); };
    holdBtn.addEventListener("pointerdown", startHold);
    holdBtn.addEventListener("pointerup", endHold);
    holdBtn.addEventListener("pointerleave", endHold);
    body.appendChild(holdBtn);
  }
}

// 1. SWIPE CARD (illustrated ID card with YOUR avatar!)
function buildSwipeCard(body, avatar, done) {
  const status = el("p", "au-task-hint", "Drag your ID card smoothly across the slot.");
  const cv = document.createElement("canvas");
  cv.width = 380; cv.height = 175; cv.style.width = "100%"; cv.style.borderRadius = "10px"; cv.style.touchAction = "none";
  const ctx = cv.getContext("2d");

  let cardX = 16;
  let dragging = false;
  let startAt = 0;
  let ledColor = "#facc15";

  const draw = () => {
    ctx.fillStyle = "#1e293b"; ctx.fillRect(0, 0, cv.width, cv.height);
    // Card reader top bar
    ctx.fillStyle = "#475569"; ctx.fillRect(0, 0, cv.width, 46);
    ctx.fillStyle = "#0f172a"; ctx.fillRect(10, 38, cv.width - 20, 12);
    // LED light
    ctx.fillStyle = ledColor;
    ctx.beginPath(); ctx.arc(cv.width - 26, 22, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#e2e8f0"; ctx.font = "700 12px system-ui"; ctx.fillText("ADMIN CARD READER", 16, 26);

    // ID Card body
    ctx.fillStyle = "#f8fafc"; ctx.strokeStyle = "#334155"; ctx.lineWidth = 2;
    ctx.fillRect(cardX, 46, 130, 86); ctx.strokeRect(cardX, 46, 130, 86);
    ctx.fillStyle = "#0284c7"; ctx.fillRect(cardX, 46, 130, 18);
    ctx.fillStyle = "#fff"; ctx.font = "700 10px system-ui"; ctx.fillText("CREW ID PASS", cardX + 10, 59);
    // Avatar portrait on ID card
    drawCrewmate(ctx, cardX + 34, 102, {
      scale: 0.95,
      color: (avatar && avatar.color) || "red",
      hat: (avatar && avatar.hat) || "none",
      outfit: (avatar && avatar.outfit) || "none",
    });
    ctx.fillStyle = "#334155"; ctx.font = "700 10px system-ui";
    ctx.fillText((avatar && avatar.name) || "CREW", cardX + 64, 92);
    ctx.fillStyle = "#64748b"; ctx.fillRect(cardX + 64, 100, 54, 6); ctx.fillRect(cardX + 64, 112, 40, 6);
  };
  draw();

  const getX = (e) => {
    const r = cv.getBoundingClientRect();
    return ((e.clientX - r.left) / r.width) * cv.width;
  };
  cv.addEventListener("pointerdown", (e) => {
    dragging = true; startAt = performance.now(); ledColor = "#facc15";
    cv.setPointerCapture(e.pointerId);
    cardX = Math.max(8, Math.min(cv.width - 138, getX(e) - 65));
    draw();
  });
  cv.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    cardX = Math.max(8, Math.min(cv.width - 138, getX(e) - 65));
    draw();
  });
  cv.addEventListener("pointerup", () => {
    if (!dragging) return;
    dragging = false;
    const dt = performance.now() - startAt;
    if (cardX < cv.width - 150) {
      status.textContent = "Bad read — swipe all the way right."; ledColor = "#ef4444"; cardX = 16;
    } else if (dt < 520) {
      status.textContent = "Too fast! Try a steady pace."; ledColor = "#ef4444"; cardX = 16;
    } else if (dt > 980) {
      status.textContent = "Too slow! Try a steady pace."; ledColor = "#ef4444"; cardX = 16;
    } else {
      status.textContent = "ACCEPTED. THANK YOU!"; ledColor = "#22c55e"; draw(); done(); return;
    }
    draw();
  });
  body.append(status, cv);
}

// 2. FIX WIRING (real interactive canvas wire dragging!)
function buildCanvasWiring(body, done) {
  body.appendChild(el("p", "au-task-hint", "Drag each glowing wire across to its matching color!"));
  const cv = document.createElement("canvas");
  cv.width = 360; cv.height = 220; cv.style.width = "100%"; cv.style.borderRadius = "10px"; cv.style.touchAction = "none";
  const ctx = cv.getContext("2d");

  const colors = ["#ef4444", "#3b82f6", "#facc15", "#ec4899"];
  const ys = [38, 86, 134, 182];
  const rightOrder = [2, 0, 3, 1];
  const connected = new Map(); // leftIdx -> rightIdx
  let dragFrom = null;
  let dragX = 0; let dragY = 0;

  const draw = () => {
    ctx.fillStyle = "#111827"; ctx.fillRect(0, 0, cv.width, cv.height);
    // Socket panels
    ctx.fillStyle = "#334155"; ctx.fillRect(0, 0, 48, cv.height); ctx.fillRect(cv.width - 48, 0, 48, cv.height);

    // Connected wires
    for (const [li, ri] of connected.entries()) {
      ctx.strokeStyle = colors[li]; ctx.lineWidth = 10; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(46, ys[li]); ctx.lineTo(cv.width - 46, ys[ri]); ctx.stroke();
    }
    // Dragging wire
    if (dragFrom !== null) {
      ctx.strokeStyle = colors[dragFrom]; ctx.lineWidth = 10; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(46, ys[dragFrom]); ctx.lineTo(dragX, dragY); ctx.stroke();
    }
    // Left terminals
    ys.forEach((y, i) => {
      ctx.fillStyle = colors[i]; ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 3;
      ctx.fillRect(6, y - 11, 42, 22); ctx.strokeRect(6, y - 11, 42, 22);
    });
    // Right terminals
    rightOrder.forEach((colorIdx, ri) => {
      ctx.fillStyle = colors[colorIdx]; ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 3;
      ctx.fillRect(cv.width - 48, ys[ri] - 11, 42, 22); ctx.strokeRect(cv.width - 48, ys[ri] - 11, 42, 22);
    });
  };
  draw();

  const pt = (e) => {
    const r = cv.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * cv.width, ((e.clientY - r.top) / r.height) * cv.height];
  };
  cv.addEventListener("pointerdown", (e) => {
    const [x, y] = pt(e);
    if (x < 68) {
      const idx = ys.findIndex((yy) => Math.abs(y - yy) < 22);
      if (idx !== -1 && !connected.has(idx)) {
        dragFrom = idx; dragX = x; dragY = y;
        cv.setPointerCapture(e.pointerId); draw();
      }
    }
  });
  cv.addEventListener("pointermove", (e) => {
    if (dragFrom === null) return;
    [dragX, dragY] = pt(e); draw();
  });
  cv.addEventListener("pointerup", (e) => {
    if (dragFrom === null) return;
    const [x, y] = pt(e);
    if (x > cv.width - 78) {
      const ri = ys.findIndex((yy) => Math.abs(y - yy) < 22);
      if (ri !== -1 && rightOrder[ri] === dragFrom) {
        connected.set(dragFrom, ri);
      }
    }
    dragFrom = null; draw();
    if (connected.size === 4) done();
  });
  body.appendChild(cv);
}

// 3. MEDBAY SUBMIT SCAN (YOUR animated avatar under glowing green bio-scanner!)
function buildMedBayScan(body, avatar, isClosed, done) {
  body.appendChild(el("p", "au-task-hint", "Bio-scan running — stand still!"));
  const cv = document.createElement("canvas");
  cv.width = 320; cv.height = 190; cv.style.width = "100%"; cv.style.borderRadius = "10px";
  const ctx = cv.getContext("2d");
  const start = performance.now();
  const dur = 3200;

  const loop = () => {
    if (isClosed()) return;
    const t = Math.min(1, (performance.now() - start) / dur);
    ctx.fillStyle = "#0b1526"; ctx.fillRect(0, 0, cv.width, cv.height);
    // Floor pad
    ctx.fillStyle = "rgba(34,197,94,0.22)"; ctx.strokeStyle = "#4ade80"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(160, 145, 70, 20, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    drawCrewmate(ctx, 160, 112, {
      scale: 1.55,
      color: (avatar && avatar.color) || "cyan",
      hat: (avatar && avatar.hat) || "none",
      outfit: (avatar && avatar.outfit) || "none",
    });

    // Sweeping laser ring
    const sy = 140 - Math.sin(t * Math.PI * 4) * 44 - 40;
    ctx.strokeStyle = "#4ade80"; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(160, sy, 48, 12, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = "rgba(74,222,128,0.18)";
    ctx.fillRect(112, sy, 96, 14);

    // Progress text
    ctx.fillStyle = "#86efac"; ctx.font = "800 13px monospace"; ctx.textAlign = "center";
    ctx.fillText(`SCANNING ${Math.round(t * 100)}%`, 160, 24);
    if (t >= 1) done();
    else window.requestAnimationFrame(loop);
  };
  window.requestAnimationFrame(loop);
  body.appendChild(cv);
}

// 4. CLEAR ASTEROIDS (live space radar canvas with laser beams!)
function buildAsteroidsCanvas(body, isClosed, done) {
  const hint = el("p", "au-task-hint", "Blast 8 asteroids!");
  const cv = document.createElement("canvas");
  cv.width = 360; cv.height = 200; cv.style.width = "100%"; cv.style.borderRadius = "10px";
  const ctx = cv.getContext("2d");

  let left = 8;
  let laser = null;
  const rocks = Array.from({ length: 4 }, (_, i) => ({
    x: 80 + i * 70, y: 40 + Math.random() * 120,
    vx: -0.7 - Math.random() * 0.8, vy: (Math.random() - 0.5) * 0.6, r: 19,
  }));

  cv.addEventListener("pointerdown", (e) => {
    const r = cv.getBoundingClientRect();
    const mx = ((e.clientX - r.left) / r.width) * cv.width;
    const my = ((e.clientY - r.top) / r.height) * cv.height;
    laser = { x: mx, y: my, until: performance.now() + 140 };
    for (const rock of rocks) {
      if (Math.hypot(rock.x - mx, rock.y - my) <= rock.r + 12) {
        rock.x = cv.width + 20; rock.y = 30 + Math.random() * 140;
        left--;
        hint.textContent = `Blast ${left} asteroids left!`;
        if (left <= 0) { done(); return; }
      }
    }
  });

  const loop = () => {
    if (isClosed()) return;
    ctx.fillStyle = "#040d0c"; ctx.fillRect(0, 0, cv.width, cv.height);
    // Radar grid
    ctx.strokeStyle = "rgba(34,197,94,0.18)"; ctx.lineWidth = 1;
    for (let x = 0; x < cv.width; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, cv.height); ctx.stroke(); }
    for (let y = 0; y < cv.height; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cv.width, y); ctx.stroke(); }
    // Rocks
    for (const rock of rocks) {
      rock.x += rock.vx; rock.y += rock.vy;
      if (rock.x < -25) { rock.x = cv.width + 25; rock.y = 30 + Math.random() * 140; }
      ctx.fillStyle = "#78716c"; ctx.strokeStyle = "#44403c"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(rock.x, rock.y, rock.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#57534e"; ctx.beginPath(); ctx.arc(rock.x - 5, rock.y - 4, 5, 0, Math.PI * 2); ctx.fill();
    }
    if (laser && performance.now() < laser.until) {
      ctx.strokeStyle = "#4ade80"; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(0, cv.height); ctx.lineTo(laser.x, laser.y);
      ctx.moveTo(cv.width, cv.height); ctx.lineTo(laser.x, laser.y); ctx.stroke();
    }
    window.requestAnimationFrame(loop);
  };
  window.requestAnimationFrame(loop);
  body.append(hint, cv);
}

// 5. CALIBRATE DISTRIBUTOR (3 spinning circular dials!)
function buildCalibrateDials(body, isClosed, done) {
  body.appendChild(el("p", "au-task-hint", "Tap LOCK when each spinning dot hits the right notch!"));
  const cv = document.createElement("canvas");
  cv.width = 340; cv.height = 130; cv.style.width = "100%"; cv.style.borderRadius = "10px";
  const ctx = cv.getContext("2d");
  let step = 0;
  const angles = [0, 1, 2];

  const btn = el("button", "au-btn au-btn-primary", "LOCK DIAL 1 / 3");
  btn.type = "button";
  btn.addEventListener("click", () => {
    const a = angles[step] % (Math.PI * 2);
    if (a < 0.55 || a > Math.PI * 2 - 0.55) {
      step++;
      if (step >= 3) done();
      else btn.textContent = `LOCK DIAL ${step + 1} / 3`;
    } else {
      step = 0;
      btn.textContent = "MISSED! LOCK DIAL 1 / 3";
    }
  });

  const loop = () => {
    if (isClosed()) return;
    ctx.fillStyle = "#111827"; ctx.fillRect(0, 0, cv.width, cv.height);
    for (let i = 0; i < 3; i++) {
      if (i >= step) angles[i] += 0.045 + i * 0.014;
      else angles[i] = 0;
      const cx = 65 + i * 105; const cy = 65;
      ctx.strokeStyle = i < step ? "#22c55e" : "#475569"; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(cx, cy, 36, 0, Math.PI * 2); ctx.stroke();
      // Target notch at angle 0 (right side)
      ctx.fillStyle = "#4ade80"; ctx.fillRect(cx + 30, cy - 8, 12, 16);
      // Spinning node
      const px = cx + Math.cos(angles[i]) * 36;
      const py = cy + Math.sin(angles[i]) * 36;
      ctx.fillStyle = i === step ? "#facc15" : "#94a3b8";
      ctx.beginPath(); ctx.arc(px, py, 8, 0, Math.PI * 2); ctx.fill();
    }
    window.requestAnimationFrame(loop);
  };
  window.requestAnimationFrame(loop);
  body.append(cv, btn);
}

// 6. DOWNLOAD / UPLOAD DATA (animated flying file packets)
function buildDataTransfer(body, isDown, isClosed, done) {
  const label = isDown ? "Downloading..." : "Uploading...";
  const btn = el("button", "au-btn au-btn-primary", isDown ? "DOWNLOAD" : "UPLOAD");
  btn.type = "button";
  const cv = document.createElement("canvas");
  cv.width = 340; cv.height = 110; cv.style.width = "100%"; cv.style.borderRadius = "10px";
  const ctx = cv.getContext("2d");
  let started = false;
  let startAt = 0;

  const draw = (pct) => {
    ctx.fillStyle = "#1e293b"; ctx.fillRect(0, 0, cv.width, cv.height);
    // Two tablets
    ctx.fillStyle = "#475569"; ctx.fillRect(24, 22, 54, 42); ctx.fillRect(262, 22, 54, 42);
    ctx.fillStyle = "#38bdf8"; ctx.fillRect(28, 26, 46, 34); ctx.fillRect(266, 26, 46, 34);
    if (started) {
      const fx = 86 + ((performance.now() * 0.22) % 160);
      ctx.fillStyle = "#facc15"; ctx.fillRect(fx, 36, 18, 13);
    }
    ctx.fillStyle = "#0f172a"; ctx.fillRect(24, 78, 292, 18);
    ctx.fillStyle = "#22c55e"; ctx.fillRect(24, 78, 292 * pct, 18);
    ctx.fillStyle = "#fff"; ctx.font = "700 11px monospace"; ctx.textAlign = "center";
    const rem = Math.max(0, Math.ceil((1 - pct) * 10));
    ctx.fillText(started ? `${label} ${Math.round(pct * 100)}% (${rem}s left)` : "READY (10s)", 170, 91);
  };
  draw(0);

  btn.addEventListener("click", () => {
    if (started) return;
    started = true; btn.disabled = true; startAt = performance.now();
    const loop = () => {
      if (isClosed()) return;
      const elapsed = performance.now() - startAt;
      const pct = Math.min(1, elapsed / 10000);
      draw(pct);
      if (pct >= 1) done();
      else window.requestAnimationFrame(loop);
    };
    window.requestAnimationFrame(loop);
  });
  body.append(cv, btn);
}

// 7. COMMS SABOTAGE (live sine wave oscilloscope)
function buildCommsWave(body, isClosed, done) {
  body.appendChild(el("p", "au-task-hint", "Tune the dial until yellow matches green and HOLD steady for 2s!"));
  const cv = document.createElement("canvas");
  cv.width = 340; cv.height = 126; cv.style.width = "100%"; cv.style.borderRadius = "10px";
  const ctx = cv.getContext("2d");
  const slider = document.createElement("input");
  slider.type = "range"; slider.min = "1"; slider.max = "100"; slider.value = "18"; slider.className = "au-range";
  const targetFreq = 64;
  let holdStart = 0;

  const loop = () => {
    if (isClosed()) return;
    const f = Number(slider.value);
    const nowMs = performance.now();
    const t = nowMs * 0.004;
    ctx.fillStyle = "#040d0c"; ctx.fillRect(0, 0, cv.width, cv.height);
    const drawWave = (freq, color) => {
      ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.beginPath();
      for (let x = 0; x < cv.width; x += 4) {
        const y = 48 + Math.sin(x * (0.02 + freq * 0.0012) + t) * 28;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    const aligned = Math.abs(f - targetFreq) <= 2;
    drawWave(targetFreq, "#22c55e");
    drawWave(f, aligned ? "#86efac" : "#facc15");

    let holdPct = 0;
    if (aligned) {
      if (!holdStart) holdStart = nowMs;
      holdPct = Math.min(1, (nowMs - holdStart) / 2000);
    } else {
      holdStart = 0;
    }

    // Hold stability bar
    ctx.fillStyle = "#0f172a"; ctx.fillRect(20, 96, 300, 18);
    ctx.fillStyle = aligned ? "#22c55e" : "#475569";
    ctx.fillRect(20, 96, 300 * holdPct, 18);
    ctx.fillStyle = "#f8fafc"; ctx.font = "700 11px monospace"; ctx.textAlign = "center";
    ctx.fillText(aligned ? `LOCKING... ${Math.round(holdPct * 100)}%` : "ALIGN WAVE & HOLD 2s", 170, 109);

    if (holdPct >= 1) { done(); return; }
    window.requestAnimationFrame(loop);
  };
  window.requestAnimationFrame(loop);
  body.append(cv, slider);
}

// 8. EMPTY GARBAGE (animated chute with falling trash + direct draggable red lever!)
function buildGarbageChute(body, isClosed, done) {
  const hint = el("p", "au-task-hint", "Drag the red lever down and hold it there to dump all trash!");
  const cv = document.createElement("canvas");
  cv.width = 340; cv.height = 175; cv.style.width = "100%"; cv.style.borderRadius = "10px";
  cv.style.touchAction = "none";
  cv.style.cursor = "grab";
  const ctx = cv.getContext("2d");

  let dragging = false;
  let leverPos = 0; // 0 = top, 1 = bottom
  let pct = 0;
  const pieces = Array.from({ length: 18 }, (_, i) => ({
    x: 34 + (i * 37) % 210,
    y: 45 + (i * 29) % 105,
    r: 6 + (i % 4) * 2.5,
    c: ["#16a34a", "#a16207", "#f8fafc", "#ef4444", "#eab308", "#94a3b8"][i % 6],
    vy: 1.8 + (i % 3) * 0.9,
  }));

  const toCanvas = (ev) => {
    const r = cv.getBoundingClientRect();
    return {
      x: ((ev.clientX - r.left) / r.width) * cv.width,
      y: ((ev.clientY - r.top) / r.height) * cv.height,
    };
  };

  cv.addEventListener("pointerdown", (ev) => {
    const pt = toCanvas(ev);
    if (pt.x >= 258 && pt.x <= 336 && pt.y >= 16 && pt.y <= 162) {
      dragging = true;
      cv.style.cursor = "grabbing";
      try { cv.setPointerCapture(ev.pointerId); } catch {}
      leverPos = Math.max(0, Math.min(1, (pt.y - 41) / 96));
    }
  });
  cv.addEventListener("pointermove", (ev) => {
    if (!dragging) return;
    const pt = toCanvas(ev);
    leverPos = Math.max(0, Math.min(1, (pt.y - 41) / 96));
  });
  const release = (ev) => {
    if (!dragging) return;
    dragging = false;
    cv.style.cursor = "grab";
    try { cv.releasePointerCapture(ev.pointerId); } catch {}
  };
  cv.addEventListener("pointerup", release);
  cv.addEventListener("pointercancel", release);

  const loop = () => {
    if (isClosed()) return;
    if (!dragging && leverPos > 0) {
      leverPos = Math.max(0, leverPos - 0.14);
    }
    const dumping = dragging && leverPos >= 0.78;
    if (dumping) {
      pct = Math.min(1, pct + 0.012);
    }
    ctx.fillStyle = "#1e293b"; ctx.fillRect(0, 0, cv.width, cv.height);
    // Outer space opening at bottom
    ctx.fillStyle = "#030712"; ctx.fillRect(18, 128, 240, 34);
    // Chute chamber
    const shake = dumping ? (Math.random() - 0.5) * 4 : 0;
    ctx.save(); ctx.translate(shake, 0);
    ctx.fillStyle = "#334155"; ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 4;
    ctx.fillRect(18, 14, 240, 124); ctx.strokeRect(18, 14, 240, 124);
    for (const p of pieces) {
      if (dumping) p.y += p.vy * 2.2;
      if (p.y > 165) p.y = dumping && pct < 0.85 ? 20 : 190;
      if (p.y <= 156) {
        ctx.fillStyle = p.c;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();

    // Right lever track
    ctx.fillStyle = "#0f172a"; ctx.fillRect(286, 26, 20, 122);
    ctx.strokeStyle = dumping ? "#22c55e" : "#475569";
    ctx.lineWidth = 2;
    ctx.strokeRect(286, 26, 20, 122);
    const handleY = 30 + leverPos * 96;
    ctx.fillStyle = dumping ? "#22c55e" : "#ef4444";
    ctx.fillRect(272, handleY, 48, 22);
    ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 2;
    ctx.strokeRect(272, handleY, 48, 22);
    // Grip lines on lever handle
    ctx.fillStyle = "rgba(255,255,255,0.65)";
    ctx.fillRect(282, handleY + 7, 28, 2);
    ctx.fillRect(282, handleY + 13, 28, 2);
    // Down arrow cue when not pulled
    if (!dumping) {
      ctx.fillStyle = "rgba(248, 250, 252, 0.7)";
      ctx.font = "700 13px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("▼", 296, 162);
    }
    ctx.fillStyle = "#fff"; ctx.font = "700 10px monospace"; ctx.textAlign = "center";
    ctx.fillText(`${Math.round(pct * 100)}%`, 138, 152);

    if (pct >= 1) { done(); return; }
    window.requestAnimationFrame(loop);
  };
  window.requestAnimationFrame(loop);

  body.append(hint, cv);
}

// 9. FUEL ENGINES (4-stage animated jerrycan: Storage -> Lower -> Storage -> Upper!)
function buildFuelTank(body, taskId, isClosed, done) {
  const isFill = taskId === "fuel_storage_1" || taskId === "fuel_storage_2";
  const stageLabel =
    taskId === "fuel_storage_1" ? "Stage 1/4: Fill fuel can in Storage"
    : taskId === "fuel_lower" ? "Stage 2/4: Pour into Lower Engine"
    : taskId === "fuel_storage_2" ? "Stage 3/4: Refill fuel can in Storage"
    : "Stage 4/4: Pour into Upper Engine";
  body.appendChild(el("p", "au-task-hint", stageLabel));

  const cv = document.createElement("canvas");
  cv.width = 320; cv.height = 160; cv.style.width = "100%"; cv.style.borderRadius = "10px";
  const ctx = cv.getContext("2d");
  let holding = false;
  let pct = 0;

  const loop = () => {
    if (isClosed()) return;
    if (holding) pct = Math.min(1, pct + 0.015);
    ctx.fillStyle = "#0f172a"; ctx.fillRect(0, 0, cv.width, cv.height);

    // Tank outline
    ctx.fillStyle = "#1e293b"; ctx.strokeStyle = isFill ? "#ef4444" : "#f59e0b"; ctx.lineWidth = 4;
    ctx.fillRect(96, 22, 128, 114); ctx.strokeRect(96, 22, 128, 114);
    // Animated fuel level
    const fh = Math.round(106 * pct);
    ctx.fillStyle = "#facc15";
    ctx.fillRect(100, 132 - fh, 120, fh);
    if (holding && pct < 1) {
      ctx.fillStyle = "#fef08a";
      ctx.fillRect(154, 0, 12, 132 - fh);
    }
    ctx.fillStyle = "#fff"; ctx.font = "800 13px monospace"; ctx.textAlign = "center";
    ctx.fillText(isFill ? `FILLING ${Math.round(pct * 100)}%` : `FUELING ${Math.round(pct * 100)}%`, 160, 82);

    if (pct >= 1) { done(); return; }
    window.requestAnimationFrame(loop);
  };
  window.requestAnimationFrame(loop);

  const btn = el("button", "au-btn au-btn-accent au-reactor-pad", isFill ? "⛽ HOLD TO FILL CAN" : "🔥 HOLD TO FUEL ENGINE");
  btn.type = "button";
  btn.addEventListener("pointerdown", () => { holding = true; });
  const stop = () => { holding = false; };
  btn.addEventListener("pointerup", stop); btn.addEventListener("pointerleave", stop);
  body.append(cv, btn);
}

function buildO2Leaves(body, done) {
  body.appendChild(el("p", "au-task-hint", "Tap all 6 leaves to pull them out of the O2 vent!"));
  const row = el("div", "au-chip-grid");
  let left = 6;
  for (const em of ["🍂", "🍃", "🍂", "🍃", "🍂", "🍃"]) {
    const b = el("button", "au-btn au-clear-item", em); b.type = "button";
    b.addEventListener("click", () => {
      if (b.disabled) return;
      b.disabled = true; b.style.opacity = "0.18";
      if (--left <= 0) done();
    });
    row.appendChild(b);
  }
  body.appendChild(row);
}

// 10. CLEAN VENT (animated vent shaft with avatar + puff bursts!)
function buildCleanVent(body, avatar, isClosed, done) {
  const hint = el("p", "au-task-hint", "Tap all 5 debris spots inside the vent shaft!");
  const cv = document.createElement("canvas");
  cv.width = 340; cv.height = 175; cv.style.width = "100%"; cv.style.borderRadius = "10px";
  const ctx = cv.getContext("2d");

  const items = [
    { x: 92, y: 118, kind: "leaf", c: "#16a34a", alive: true },
    { x: 165, y: 132, kind: "slime", c: "#a855f7", alive: true },
    { x: 242, y: 120, kind: "rock", c: "#94a3b8", alive: true },
    { x: 128, y: 146, kind: "paper", c: "#f8fafc", alive: true },
    { x: 210, y: 148, kind: "bug", c: "#f59e0b", alive: true },
  ];
  const puffs = [];

  cv.addEventListener("pointerdown", (e) => {
    const r = cv.getBoundingClientRect();
    const mx = ((e.clientX - r.left) / r.width) * cv.width;
    const my = ((e.clientY - r.top) / r.height) * cv.height;
    for (const it of items) {
      if (it.alive && Math.hypot(it.x - mx, it.y - my) < 26) {
        it.alive = false;
        for (let k = 0; k < 7; k++) {
          puffs.push({ x: it.x, y: it.y, vx: (Math.random() - 0.5) * 4, vy: -1 - Math.random() * 2.5, life: 1, c: it.c });
        }
        const left = items.filter((x) => x.alive).length;
        hint.textContent = left > 0 ? `${left} debris items left!` : "Vent sparkling clean!";
        if (left === 0) setTimeout(done, 250);
        break;
      }
    }
  });

  const loop = () => {
    if (isClosed()) return;
    ctx.fillStyle = "#0f172a"; ctx.fillRect(0, 0, cv.width, cv.height);
    // Steel vent walls & grate rim
    ctx.fillStyle = "#334155"; ctx.fillRect(28, 76, 284, 88);
    ctx.strokeStyle = "#64748b"; ctx.lineWidth = 5; ctx.strokeRect(28, 76, 284, 88);
    // Your avatar peering in from top
    drawCrewmate(ctx, 170, 54, {
      scale: 1.15,
      color: (avatar && avatar.color) || "green",
      hat: (avatar && avatar.hat) || "none",
      outfit: (avatar && avatar.outfit) || "none",
    });
    // Debris
    const t = performance.now() * 0.004;
    for (const it of items) {
      if (!it.alive) continue;
      ctx.fillStyle = it.c; ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(it.x, it.y + Math.sin(t + it.x) * 2.5, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    // Dust puffs
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i]; p.x += p.vx; p.y += p.vy; p.life -= 0.04;
      if (p.life <= 0) { puffs.splice(i, 1); continue; }
      ctx.globalAlpha = p.life; ctx.fillStyle = p.c;
      ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
    window.requestAnimationFrame(loop);
  };
  window.requestAnimationFrame(loop);
  body.append(hint, cv);
}

function buildAlignEngine(body, done) {
  body.appendChild(el("p", "au-task-hint", "Line up the thruster angle to 0°!"));
  const cv = document.createElement("canvas");
  cv.width = 300; cv.height = 120; cv.style.borderRadius = "10px";
  const ctx = cv.getContext("2d");
  const slider = document.createElement("input");
  slider.type = "range"; slider.min = "-40"; slider.max = "40"; slider.value = "-34"; slider.className = "au-range";
  const draw = () => {
    const ang = Number(slider.value);
    ctx.fillStyle = "#0b1220"; ctx.fillRect(0, 0, 300, 120);
    ctx.strokeStyle = "#22c55e"; ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.moveTo(0, 60); ctx.lineTo(300, 60); ctx.stroke(); ctx.setLineDash([]);
    ctx.save(); ctx.translate(150, 60); ctx.rotate((ang * Math.PI) / 180);
    ctx.fillStyle = "#64748b"; ctx.fillRect(-45, -18, 90, 36);
    ctx.fillStyle = "#f97316"; ctx.fillRect(-52, -12, 10, 24);
    ctx.restore();
  };
  draw();
  slider.addEventListener("input", () => { draw(); if (Math.abs(Number(slider.value)) <= 3) done(); });
  body.append(cv, slider);
}

// 11. DIVERT POWER (real 8-slider Electrical breaker board — drag NAV switch directly UP!)
function buildDivertSlider(body, isClosed, done) {
  body.appendChild(el("p", "au-task-hint", "Drag the highlighted NAV switch straight UP!"));
  const cv = document.createElement("canvas");
  cv.width = 360; cv.height = 155; cv.style.width = "100%"; cv.style.borderRadius = "10px";
  cv.style.touchAction = "none";
  cv.style.cursor = "grab";
  const ctx = cv.getContext("2d");
  const labels = ["WEP", "SHD", "NAV", "COM", "O2", "L.EN", "U.EN", "SEC"];
  const targetIdx = 2; // NAV
  const tx = 14 + targetIdx * 42;
  let val = 0; // 0 = bottom (y=116), 1 = top (y=80)
  let dragging = false;
  let completed = false;

  const toCanvas = (ev) => {
    const r = cv.getBoundingClientRect();
    return {
      x: ((ev.clientX - r.left) / r.width) * cv.width,
      y: ((ev.clientY - r.top) / r.height) * cv.height,
    };
  };

  const updateFromY = (y) => {
    val = Math.max(0, Math.min(1, (122 - y) / 36));
    if (val >= 0.92 && !completed) {
      completed = true;
      val = 1;
      done();
    }
  };

  cv.addEventListener("pointerdown", (ev) => {
    const pt = toCanvas(ev);
    if (pt.x >= tx - 10 && pt.x <= tx + 40 && pt.y >= 70 && pt.y <= 140) {
      dragging = true;
      cv.style.cursor = "grabbing";
      try { cv.setPointerCapture(ev.pointerId); } catch {}
      updateFromY(pt.y);
    }
  });
  cv.addEventListener("pointermove", (ev) => {
    if (!dragging) return;
    updateFromY(toCanvas(ev).y);
  });
  const release = (ev) => {
    if (!dragging) return;
    dragging = false;
    cv.style.cursor = "grab";
    try { cv.releasePointerCapture(ev.pointerId); } catch {}
  };
  cv.addEventListener("pointerup", release);
  cv.addEventListener("pointercancel", release);

  const loop = () => {
    if (isClosed()) return;
    const pulse = 0.55 + 0.45 * Math.sin(performance.now() * 0.008);
    ctx.fillStyle = "#1e293b"; ctx.fillRect(0, 0, cv.width, cv.height);
    for (let i = 0; i < labels.length; i++) {
      const x = 14 + i * 42;
      const isT = i === targetIdx;
      const lv = isT ? Math.max(0.2, val) : 0.35 + (i % 3) * 0.1;
      // Glowing power bar
      ctx.fillStyle = "#0f172a"; ctx.fillRect(x, 16, 30, 54);
      ctx.fillStyle = isT ? `rgba(250, 204, 21, ${0.7 + pulse * 0.3})` : "#f59e0b";
      ctx.fillRect(x + 3, 68 - 48 * lv, 24, 48 * lv);
      // Slider track
      ctx.fillStyle = "#0f172a"; ctx.fillRect(x + 11, 80, 8, 50);
      if (isT) {
        ctx.strokeStyle = `rgba(250, 204, 21, ${0.5 + pulse * 0.5})`;
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, 78, 28, 54);
      }
      ctx.fillStyle = isT ? "#facc15" : "#64748b";
      const handleY = isT ? 116 - val * 36 : 104;
      ctx.fillRect(x + 3, handleY, 24, 12);
      if (isT && val < 0.92) {
        ctx.fillStyle = "#fef08a";
        ctx.font = "700 10px sans-serif"; ctx.textAlign = "center";
        ctx.fillText("▲", x + 15, handleY - 4);
      }
      ctx.fillStyle = isT ? "#facc15" : "#cbd5e1";
      ctx.font = "700 9px monospace"; ctx.textAlign = "center";
      ctx.fillText(labels[i], x + 15, 146);
    }
    window.requestAnimationFrame(loop);
  };
  window.requestAnimationFrame(loop);
  body.append(cv);
}

// 12. ACCEPT DIVERTED POWER (illuminated fuse connector!)
function buildAcceptPower(body, isClosed, done) {
  body.appendChild(el("p", "au-task-hint", "Tap the central metal fuse switch to route power!"));
  const cv = document.createElement("canvas");
  cv.width = 320; cv.height = 150; cv.style.width = "100%"; cv.style.borderRadius = "10px";
  const ctx = cv.getContext("2d");
  let flipped = false;

  const draw = () => {
    ctx.fillStyle = "#1e293b"; ctx.fillRect(0, 0, cv.width, cv.height);
    // Horizontal power conduits
    ctx.strokeStyle = flipped ? "#facc15" : "#475569"; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.moveTo(0, 75); ctx.lineTo(118, 75); ctx.moveTo(202, 75); ctx.lineTo(320, 75); ctx.stroke();
    // Central rotatable fuse
    ctx.save(); ctx.translate(160, 75); ctx.rotate(flipped ? 0 : Math.PI / 2);
    ctx.fillStyle = flipped ? "#22c55e" : "#94a3b8"; ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 4;
    ctx.fillRect(-48, -14, 96, 28); ctx.strokeRect(-48, -14, 96, 28);
    ctx.restore();
    ctx.fillStyle = flipped ? "#86efac" : "#facc15"; ctx.font = "800 12px monospace"; ctx.textAlign = "center";
    ctx.fillText(flipped ? "POWER ROUTED!" : "TAP SWITCH", 160, 134);
  };
  draw();
  cv.addEventListener("pointerdown", () => {
    if (flipped) return;
    flipped = true; draw(); setTimeout(done, 350);
  });
  body.appendChild(cv);
}

function buildInspectSample(body, finish) {
  const hint = el("p", "au-task-hint", "Tap START, then select the RED abnormal vial!");
  const row = el("div", "au-switch-row");
  const startBtn = el("button", "au-btn au-btn-accent", "Start Reagent"); startBtn.type = "button";
  startBtn.addEventListener("click", () => {
    startBtn.disabled = true;
    const redIdx = Math.floor(Math.random() * 5);
    for (let i = 0; i < 5; i++) {
      const b = el("button", "au-vial", String(i + 1)); b.type = "button";
      b.style.background = i === redIdx ? "#ef4444" : "#38bdf8";
      b.addEventListener("click", () => { if (i === redIdx) finish(); else hint.textContent = "Wrong vial — pick the RED one!"; });
      row.appendChild(b);
    }
  });
  body.append(hint, startBtn, row);
}

// 13. PRIME SHIELDS (illuminated Canvas honeycomb of 7 hexagons!)
function buildHexShields(body, isClosed, done) {
  body.appendChild(el("p", "au-task-hint", "Tap all red hexagons to charge the shields!"));
  const cv = document.createElement("canvas");
  cv.width = 320; cv.height = 190; cv.style.width = "100%"; cv.style.borderRadius = "10px";
  const ctx = cv.getContext("2d");

  const hexes = [
    { x: 160, y: 95, on: false },
    { x: 160, y: 42, on: false },
    { x: 160, y: 148, on: false },
    { x: 112, y: 68, on: false },
    { x: 112, y: 122, on: true },
    { x: 208, y: 68, on: false },
    { x: 208, y: 122, on: true },
  ];

  cv.addEventListener("pointerdown", (e) => {
    const r = cv.getBoundingClientRect();
    const mx = ((e.clientX - r.left) / r.width) * cv.width;
    const my = ((e.clientY - r.top) / r.height) * cv.height;
    for (const h of hexes) {
      if (!h.on && Math.hypot(h.x - mx, h.y - my) < 28) {
        h.on = true;
        if (hexes.every((x) => x.on)) setTimeout(done, 250);
        break;
      }
    }
  });

  const drawHex = (cx, cy, rad) => {
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const px = cx + Math.cos(a) * rad;
      const py = cy + Math.sin(a) * rad;
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  const loop = () => {
    if (isClosed()) return;
    ctx.fillStyle = "#0b1220"; ctx.fillRect(0, 0, cv.width, cv.height);
    const pulse = 0.6 + 0.4 * Math.sin(performance.now() * 0.006);
    for (const h of hexes) {
      drawHex(h.x, h.y, 26);
      ctx.fillStyle = h.on ? `rgba(56, 189, 248, ${0.7 + pulse * 0.3})` : "#dc2626";
      ctx.strokeStyle = h.on ? "#bae6fd" : "#7f1d1d";
      ctx.lineWidth = 3;
      ctx.fill(); ctx.stroke();
    }
    window.requestAnimationFrame(loop);
  };
  window.requestAnimationFrame(loop);
  body.appendChild(cv);
}

function buildSteeringCrosshair(body, done) {
  body.appendChild(el("p", "au-task-hint", "Tap the center target ring to lock steering!"));
  const b = el("button", "au-btn au-btn-accent au-steer-target", "◎ LOCK STEERING"); b.type = "button";
  b.addEventListener("click", done);
  body.appendChild(b);
}

// 14. START REACTOR (real dual-panel Simon Says, growing 1 -> 5 steps!)
function buildStartReactor(body, isClosed, done) {
  const hint = el("p", "au-task-hint", "Watch the left screen, then repeat the pattern (5 rounds)!");
  const cv = document.createElement("canvas");
  cv.width = 360; cv.height = 190; cv.style.width = "100%"; cv.style.borderRadius = "10px";
  const ctx = cv.getContext("2d");

  const fullSeq = Array.from({ length: 5 }, () => Math.floor(Math.random() * 9));
  let round = 1;
  let userIdx = 0;
  let showing = true;
  let flashCell = -1;
  let tappedCell = -1;
  let errorFlash = false;

  const playRound = () => {
    showing = true; userIdx = 0; flashCell = -1;
    for (let i = 0; i < round; i++) {
      setTimeout(() => { if (!isClosed()) flashCell = fullSeq[i]; }, 380 + i * 520);
      setTimeout(() => { if (!isClosed()) flashCell = -1; }, 760 + i * 520);
    }
    setTimeout(() => { if (!isClosed()) showing = false; }, 450 + round * 520);
  };
  playRound();

  const rightOrigin = [212, 46];
  const cellSz = 38;
  const gap = 6;

  cv.addEventListener("pointerdown", (e) => {
    if (showing) return;
    const r = cv.getBoundingClientRect();
    const mx = ((e.clientX - r.left) / r.width) * cv.width;
    const my = ((e.clientY - r.top) / r.height) * cv.height;
    for (let i = 0; i < 9; i++) {
      const cx = rightOrigin[0] + (i % 3) * (cellSz + gap);
      const cy = rightOrigin[1] + Math.floor(i / 3) * (cellSz + gap);
      if (mx >= cx && mx <= cx + cellSz && my >= cy && my <= cy + cellSz) {
        tappedCell = i;
        setTimeout(() => { if (tappedCell === i) tappedCell = -1; }, 160);
        if (i === fullSeq[userIdx]) {
          userIdx++;
          if (userIdx >= round) {
            if (round >= 5) { hint.textContent = "Reactor started!"; setTimeout(done, 250); }
            else { round++; hint.textContent = `Good! Round ${round} / 5...`; playRound(); }
          }
        } else {
          errorFlash = true;
          hint.textContent = "Wrong tile! Watch carefully...";
          setTimeout(() => { errorFlash = false; playRound(); }, 500);
        }
        break;
      }
    }
  });

  const loop = () => {
    if (isClosed()) return;
    ctx.fillStyle = "#111827"; ctx.fillRect(0, 0, cv.width, cv.height);
    // Top LED progress pips on both panels
    for (let p = 0; p < 5; p++) {
      ctx.fillStyle = p < round - 1 ? "#22c55e" : "#334155";
      ctx.beginPath(); ctx.arc(42 + p * 22, 24, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = p < userIdx ? "#22c55e" : "#334155";
      ctx.beginPath(); ctx.arc(228 + p * 22, 24, 6, 0, Math.PI * 2); ctx.fill();
    }
    // Left display panel
    for (let i = 0; i < 9; i++) {
      const cx = 22 + (i % 3) * (cellSz + gap);
      const cy = 46 + Math.floor(i / 3) * (cellSz + gap);
      ctx.fillStyle = flashCell === i ? "#38bdf8" : "#0b1220";
      ctx.fillRect(cx, cy, cellSz, cellSz);
    }
    // Right interactive keypad
    for (let i = 0; i < 9; i++) {
      const cx = rightOrigin[0] + (i % 3) * (cellSz + gap);
      const cy = rightOrigin[1] + Math.floor(i / 3) * (cellSz + gap);
      ctx.fillStyle = errorFlash ? "#dc2626" : tappedCell === i ? "#38bdf8" : showing ? "#334155" : "#475569";
      ctx.fillRect(cx, cy, cellSz, cellSz);
    }
    window.requestAnimationFrame(loop);
  };
  window.requestAnimationFrame(loop);
  body.append(hint, cv);
}

// 15. UNLOCK MANIFOLDS (click 1 to 10 in order, Reactor!)
function buildUnlockManifolds(body, done) {
  const hint = el("p", "au-task-hint", "Tap numbers 1 to 10 in order!");
  const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].sort(() => Math.random() - 0.5);
  let next = 1;
  const grid = el("div", "au-manifold-grid");
  const btns = [];
  for (const n of nums) {
    const b = el("button", "au-btn", String(n)); b.type = "button";
    b.addEventListener("click", () => {
      if (n === next) {
        b.disabled = true; b.classList.add("au-btn-primary");
        if (++next > 10) done();
      } else {
        next = 1; hint.textContent = "Wrong number! Reset to 1.";
        btns.forEach((x) => { x.disabled = false; x.classList.remove("au-btn-primary"); });
      }
    });
    btns.push(b); grid.appendChild(b);
  }
  body.append(hint, grid);
}

function buildChartCourseCanvas(body, done) {
  body.appendChild(el("p", "au-task-hint", "Drag the ship along the zig-zag dotted line to the final node!"));
  const cv = document.createElement("canvas");
  cv.width = 380; cv.height = 190; cv.style.width = "100%"; cv.style.borderRadius = "10px";
  cv.style.touchAction = "none";
  cv.style.cursor = "grab";
  const ctx = cv.getContext("2d");

  // 5-node zig-zag waypoints (alternating high/low across the chart)
  const xs = [36, 114, 190, 266, 344];
  const baseHigh = Math.random() < 0.5;
  const nodes = xs.map((x, i) => {
    const up = (i % 2 === 0) ? baseHigh : !baseHigh;
    const jitter = (Math.random() - 0.5) * 18;
    return { x, y: (up ? 52 : 138) + jitter };
  });

  // Fixed stars for atmosphere
  const stars = Array.from({ length: 28 }, (_, i) => ({
    x: (i * 73 + 19) % cv.width,
    y: (i * 41 + 13) % cv.height,
    r: (i % 3 === 0) ? 1.6 : 0.9,
  }));

  let reached = 0; // index of last reached node (0..4)
  let segT = 0; // progress along segment [reached -> reached + 1]
  let dragging = false;
  let completed = false;

  const shipPos = () => {
    if (reached >= nodes.length - 1) return { x: nodes[nodes.length - 1].x, y: nodes[nodes.length - 1].y };
    const a = nodes[reached];
    const b = nodes[reached + 1];
    return { x: a.x + (b.x - a.x) * segT, y: a.y + (b.y - a.y) * segT };
  };

  const draw = () => {
    // Deep blue star chart backdrop
    ctx.fillStyle = "#0b1930";
    ctx.fillRect(0, 0, cv.width, cv.height);

    // Subtle navigation grid
    ctx.strokeStyle = "rgba(56, 189, 248, 0.14)";
    ctx.lineWidth = 1;
    for (let gx = 0; gx <= cv.width; gx += 38) {
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, cv.height); ctx.stroke();
    }
    for (let gy = 0; gy <= cv.height; gy += 38) {
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(cv.width, gy); ctx.stroke();
    }

    // Stars
    ctx.fillStyle = "rgba(226, 232, 240, 0.55)";
    for (const s of stars) {
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
    }

    // Remaining dashed zig-zag guide path
    ctx.save();
    ctx.strokeStyle = "rgba(148, 163, 184, 0.7)";
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 7]);
    ctx.beginPath();
    ctx.moveTo(nodes[0].x, nodes[0].y);
    for (let i = 1; i < nodes.length; i++) ctx.lineTo(nodes[i].x, nodes[i].y);
    ctx.stroke();
    ctx.restore();

    // Completed solid glowing line
    const sp = shipPos();
    ctx.save();
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(nodes[0].x, nodes[0].y);
    for (let i = 1; i <= reached; i++) ctx.lineTo(nodes[i].x, nodes[i].y);
    ctx.lineTo(sp.x, sp.y);
    ctx.stroke();
    ctx.restore();

    // Waypoint circles
    nodes.forEach((n, i) => {
      const doneNode = i <= reached;
      const isNext = i === reached + 1;
      ctx.beginPath();
      ctx.arc(n.x, n.y, isNext ? 11 : 9, 0, Math.PI * 2);
      ctx.fillStyle = doneNode ? "#22c55e" : isNext ? "#facc15" : "#1e293b";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = doneNode ? "#86efac" : isNext ? "#fef08a" : "#94a3b8";
      ctx.stroke();
    });

    // Mini spaceship rotated toward the next waypoint
    const nextNode = nodes[Math.min(reached + 1, nodes.length - 1)];
    const prevNode = nodes[Math.max(0, Math.min(reached, nodes.length - 2))];
    const ang = Math.atan2(nextNode.y - prevNode.y, nextNode.x - prevNode.x);
    ctx.save();
    ctx.translate(sp.x, sp.y);
    ctx.rotate(ang);
    ctx.fillStyle = "#f8fafc";
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(15, 0);
    ctx.lineTo(-10, -9);
    ctx.lineTo(-5, 0);
    ctx.lineTo(-10, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Cockpit visor
    ctx.fillStyle = "#38bdf8";
    ctx.beginPath();
    ctx.arc(2, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  draw();

  const toCanvas = (ev) => {
    const r = cv.getBoundingClientRect();
    return {
      x: ((ev.clientX - r.left) / r.width) * cv.width,
      y: ((ev.clientY - r.top) / r.height) * cv.height,
    };
  };

  cv.addEventListener("pointerdown", (ev) => {
    if (completed) return;
    const pt = toCanvas(ev);
    const sp = shipPos();
    if (Math.hypot(pt.x - sp.x, pt.y - sp.y) <= 32) {
      dragging = true;
      cv.style.cursor = "grabbing";
      try { cv.setPointerCapture(ev.pointerId); } catch {}
    }
  });

  cv.addEventListener("pointermove", (ev) => {
    if (!dragging || completed) return;
    const pt = toCanvas(ev);
    while (reached < nodes.length - 1) {
      const a = nodes[reached];
      const b = nodes[reached + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lenSq = dx * dx + dy * dy;
      const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
      // Distance perpendicular from the zig-zag track
      const px = a.x + dx * t;
      const py = a.y + dy * t;
      if (Math.hypot(pt.x - px, pt.y - py) > 36) break;
      segT = t;
      if (t >= 0.96) {
        reached++;
        segT = 0;
        if (reached >= nodes.length - 1) {
          completed = true;
          dragging = false;
          draw();
          done();
          return;
        }
      } else {
        break;
      }
    }
    draw();
  });

  const release = (ev) => {
    if (!dragging) return;
    dragging = false;
    cv.style.cursor = "grab";
    segT = 0; // Snap back to last reached waypoint if let go mid-segment
    try { cv.releasePointerCapture(ev.pointerId); } catch {}
    draw();
  };
  cv.addEventListener("pointerup", release);
  cv.addEventListener("pointercancel", release);

  body.appendChild(cv);
}
