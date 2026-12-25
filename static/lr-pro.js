/**
 * NDL Studio PRO v3.5 — Lightroom Pro Suite
 * 1. Offline Spot Removal / Healing Brush (ring-sampled directional patch-blend on Canvas2D)
 * 2. Interactive Multi-Region Mask Overlay (Radial Spotlight & Linear Gradient drag handles + Invert)
 * 3. Selective Copy / Paste Settings (Lightroom Classic style)
 * 4. Filmstrip Star Rating (1-5★) & Pick / Reject Flags
 */

window.LRPro = (() => {
  // =========================================================================
  // 1. OFFLINE SPOT REMOVAL / HEALING BRUSH ENGINE (Zero server, 4K-safe!)
  // =========================================================================
  function applyHealStrokes(sourceEl, strokes) {
    if (!sourceEl || !Array.isArray(strokes) || strokes.length === 0) return sourceEl;
    const w = sourceEl.naturalWidth || sourceEl.videoWidth || sourceEl.width;
    const h = sourceEl.naturalHeight || sourceEl.videoHeight || sourceEl.height;
    if (!w || !h) return sourceEl;

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(sourceEl, 0, 0, w, h);

    const minDim = Math.min(w, h);
    const dirs = [
      [1, 0], [-1, 0], [0, 1], [0, -1],
      [0.707, 0.707], [-0.707, 0.707], [0.707, -0.707], [-0.707, -0.707],
    ];

    for (const st of strokes) {
      const cx = Math.round(st.x * w);
      const cy = Math.round(st.y * h);
      const rad = Math.max(4, Math.round((st.r || 0.025) * minDim));
      const pad = Math.round(rad * 1.35);

      const x0 = Math.max(0, cx - pad);
      const y0 = Math.max(0, cy - pad);
      const x1 = Math.min(w - 1, cx + pad);
      const y1 = Math.min(h - 1, cy + pad);
      const bw = x1 - x0 + 1;
      const bh = y1 - y0 + 1;
      if (bw < 6 || bh < 6) continue;

      const dstData = ctx.getImageData(x0, y0, bw, bh);
      const d = dstData.data;

      // Estimate target ring mean color around the blemish perimeter
      let ringR = 0, ringG = 0, ringB = 0, ringCnt = 0;
      for (let a = 0; a < 16; a++) {
        const ang = (a / 16) * Math.PI * 2;
        const sx = Math.round(cx + Math.cos(ang) * (rad * 1.15)) - x0;
        const sy = Math.round(cy + Math.sin(ang) * (rad * 1.15)) - y0;
        if (sx >= 0 && sx < bw && sy >= 0 && sy < bh) {
          const i = (sy * bw + sx) * 4;
          ringR += d[i]; ringG += d[i + 1]; ringB += d[i + 2]; ringCnt++;
        }
      }
      if (ringCnt > 0) { ringR /= ringCnt; ringG /= ringCnt; ringB /= ringCnt; }

      // Search 8 clean neighboring donor patches at ~1.9*rad offset and pick lowest color/seam error
      const distOff = Math.max(rad * 1.9, rad + 6);
      let bestSx = cx, bestSy = cy, bestScore = Infinity;
      for (const [dx, dy] of dirs) {
        const candX = Math.round(cx + dx * distOff);
        const candY = Math.round(cy + dy * distOff);
        if (candX - rad < 0 || candX + rad >= w || candY - rad < 0 || candY + rad >= h) continue;
        const sample = ctx.getImageData(candX - 2, candY - 2, 5, 5).data;
        let mr = 0, mg = 0, mb = 0;
        for (let k = 0; k < sample.length; k += 4) { mr += sample[k]; mg += sample[k + 1]; mb += sample[k + 2]; }
        mr /= 25; mg /= 25; mb /= 25;
        let varSum = 0;
        for (let k = 0; k < sample.length; k += 4) {
          varSum += Math.abs(sample[k] - mr) + Math.abs(sample[k + 1] - mg) + Math.abs(sample[k + 2] - mb);
        }
        const colorDiff = Math.abs(mr - ringR) + Math.abs(mg - ringG) + Math.abs(mb - ringB);
        const score = colorDiff * 1.8 + varSum * 0.15;
        if (score < bestScore) {
          bestScore = score;
          bestSx = candX;
          bestSy = candY;
        }
      }

      if (bestSx === cx && bestSy === cy) continue;

      // Read donor patch and luminosity-match its border to target ring for seamless healing
      const srcX0 = Math.max(0, Math.min(w - bw, bestSx - (cx - x0)));
      const srcY0 = Math.max(0, Math.min(h - bh, bestSy - (cy - y0)));
      const srcData = ctx.getImageData(srcX0, srcY0, bw, bh).data;

      let sR = 0, sG = 0, sB = 0, sCnt = 0;
      for (let a = 0; a < 12; a++) {
        const ang = (a / 12) * Math.PI * 2;
        const px = Math.round((cx - x0) + Math.cos(ang) * rad);
        const py = Math.round((cy - y0) + Math.sin(ang) * rad);
        if (px >= 0 && px < bw && py >= 0 && py < bh) {
          const i = (py * bw + px) * 4;
          sR += srcData[i]; sG += srcData[i + 1]; sB += srcData[i + 2]; sCnt++;
        }
      }
      const dR = sCnt > 0 && ringCnt > 0 ? Math.max(-28, Math.min(28, (ringR - sR / sCnt) * 0.65)) : 0;
      const dG = sCnt > 0 && ringCnt > 0 ? Math.max(-28, Math.min(28, (ringG - sG / sCnt) * 0.65)) : 0;
      const dB = sCnt > 0 && ringCnt > 0 ? Math.max(-28, Math.min(28, (ringB - sB / sCnt) * 0.65)) : 0;

      const lcx = cx - x0;
      const lcy = cy - y0;
      const outerR = rad * 1.18;
      for (let py = 0; py < bh; py++) {
        for (let px = 0; px < bw; px++) {
          const dist = Math.hypot(px - lcx, py - lcy);
          if (dist >= outerR) continue;
          const t = dist <= rad * 0.52
            ? 1.0
            : 0.5 * (1 + Math.cos(Math.PI * ((dist - rad * 0.52) / (outerR - rad * 0.52))));
          const i = (py * bw + px) * 4;
          const sr = Math.max(0, Math.min(255, srcData[i] + dR));
          const sg = Math.max(0, Math.min(255, srcData[i + 1] + dG));
          const sb = Math.max(0, Math.min(255, srcData[i + 2] + dB));
          d[i] = Math.round(d[i] * (1 - t) + sr * t);
          d[i + 1] = Math.round(d[i + 1] * (1 - t) + sg * t);
          d[i + 2] = Math.round(d[i + 2] * (1 - t) + sb * t);
        }
      }
      ctx.putImageData(dstData, x0, y0);
    }
    return canvas;
  }

  // =========================================================================
  // 2. MASKING PRESETS & OVERLAY RENDERER
  // =========================================================================
  function createDefaultMask(type = "radial", idx = 0) {
    if (type === "linear") {
      return {
        id: "m_" + Date.now() + "_" + idx,
        name: `Chuyển sắc ${idx + 1}`,
        type: "linear",
        enabled: true,
        invert: false,
        x: 0.5, y: 0.08,
        rx: 0.5, ry: 0.55,
        feather: 60,
        exposure: -0.45,
        contrast: 10,
        temp: -10,
        sat: 8,
      };
    }
    return {
      id: "m_" + Date.now() + "_" + idx,
      name: `Vùng tròn ${idx + 1}`,
      type: "radial",
      enabled: true,
      invert: false,
      x: 0.5, y: 0.44,
      rx: 0.28, ry: 0.34,
      feather: 58,
      exposure: 0.35,
      contrast: 8,
      temp: 6,
      sat: 6,
    };
  }

  function drawOverlay(overlayCanvas, mainCanvas, opts) {
    if (!overlayCanvas || !mainCanvas) return;
    const rect = mainCanvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(1, Math.round(rect.width * dpr));
    const ch = Math.max(1, Math.round(rect.height * dpr));
    if (overlayCanvas.width !== cw || overlayCanvas.height !== ch) {
      overlayCanvas.width = cw;
      overlayCanvas.height = ch;
    }
    const ctx = overlayCanvas.getContext("2d");
    ctx.clearRect(0, 0, cw, ch);

    // Draw Healing Brush cursor + healed pins
    if (opts.healMode) {
      const strokes = opts.healStrokes || [];
      ctx.save();
      for (const s of strokes) {
        const px = s.x * cw;
        const py = s.y * ch;
        const pr = Math.max(5 * dpr, (s.r || 0.025) * Math.min(cw, ch));
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(56, 189, 248, 0.72)";
        ctx.lineWidth = 1.5 * dpr;
        ctx.setLineDash([4 * dpr, 3 * dpr]);
        ctx.stroke();
      }
      if (opts.cursor && opts.cursor.visible) {
        const pr = Math.max(6 * dpr, (opts.healRadius || 0.025) * Math.min(cw, ch));
        ctx.beginPath();
        ctx.arc(opts.cursor.x * cw, opts.cursor.y * ch, pr, 0, Math.PI * 2);
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2 * dpr;
        ctx.setLineDash([]);
        ctx.stroke();
        ctx.fillStyle = "rgba(56, 189, 248, 0.18)";
        ctx.fill();
      }
      ctx.restore();
    }

    // Draw Active Multi-Region Mask handles
    if (opts.maskMode && opts.activeMask) {
      const m = opts.activeMask;
      ctx.save();
      if (m.type === "radial") {
        const cx = m.x * cw;
        const cy = m.y * ch;
        const rx = Math.max(12 * dpr, m.rx * cw);
        const ry = Math.max(12 * dpr, m.ry * ch);
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.strokeStyle = m.invert ? "#f472b6" : "#38bdf8";
        ctx.lineWidth = 2 * dpr;
        ctx.setLineDash([6 * dpr, 4 * dpr]);
        ctx.stroke();
        ctx.fillStyle = m.invert ? "rgba(244,114,182,0.08)" : "rgba(56,189,248,0.10)";
        ctx.fill();

        // Center pin & edge resize pin
        ctx.setLineDash([]);
        const drawPin = (px, py, fill) => {
          ctx.beginPath();
          ctx.arc(px, py, 7 * dpr, 0, Math.PI * 2);
          ctx.fillStyle = fill;
          ctx.fill();
          ctx.lineWidth = 2 * dpr;
          ctx.strokeStyle = "#fff";
          ctx.stroke();
        };
        drawPin(cx, cy, "#38bdf8");
        drawPin(cx + rx, cy, "#fbbf24");
        drawPin(cx, cy + ry, "#fbbf24");
      } else {
        // Linear gradient: (x, y) -> (rx, ry)
        const x0 = m.x * cw, y0 = m.y * ch;
        const x1 = m.rx * cw, y1 = m.ry * ch;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 2 * dpr;
        ctx.setLineDash([6 * dpr, 4 * dpr]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Perpendicular guide lines at start & end
        const dx = x1 - x0, dy = y1 - y0;
        const len = Math.hypot(dx, dy) || 1;
        const nx = (-dy / len) * 60 * dpr, ny = (dx / len) * 60 * dpr;
        ctx.beginPath();
        ctx.moveTo(x0 - nx, y0 - ny); ctx.lineTo(x0 + nx, y0 + ny);
        ctx.moveTo(x1 - nx, y1 - ny); ctx.lineTo(x1 + nx, y1 + ny);
        ctx.strokeStyle = "rgba(255,255,255,0.65)";
        ctx.lineWidth = 1.5 * dpr;
        ctx.stroke();

        const drawPin = (px, py, fill) => {
          ctx.beginPath();
          ctx.arc(px, py, 8 * dpr, 0, Math.PI * 2);
          ctx.fillStyle = fill;
          ctx.fill();
          ctx.lineWidth = 2 * dpr;
          ctx.strokeStyle = "#fff";
          ctx.stroke();
        };
        drawPin(x0, y0, "#22c55e");
        drawPin(x1, y1, "#f59e0b");
      }
      ctx.restore();
    }
  }

  // =========================================================================
  // 3. SELECTIVE COPY / PASTE SETTINGS (Lightroom Classic Style)
  // =========================================================================
  const SETTINGS_GROUPS = {
    lut: ["profile", "lut", "lutIntensity"],
    light: ["exposure", "contrast", "highlights", "shadows", "whites", "blacks", "dehaze"],
    color: ["temp", "tint", "vibrance", "saturation", "hsl", "calRedHue", "calBlueSat", "sonySkinFix"],
    curveGrading: ["curves", "splitShadowHue", "splitShadowAmt", "splitMidHue", "splitMidAmt", "splitHighHue", "splitHighAmt", "fade", "mist", "halation", "ortonGlow", "vignette", "grain"],
    portrait: ["bokehAmt", "bokehRadius", "bokehX", "bokehY", "bokehLight", "skinSmooth", "skinBright", "skinRosy", "faceLight", "eyeSparkle"],
    detail: ["sharpen", "clarity", "denoise"],
    geometry: ["straighten", "perspV", "perspH", "lensDistort", "flipH", "flipV", "kit1650Fix", "caFix", "crop", "rotation"],
    masks: ["skyExp", "skyTemp", "radialExp", "masks"],
  };

  let copiedClipboard = null;

  function copySelectedSettings(stateObj, selectedGroupKeys) {
    const out = {};
    for (const gk of selectedGroupKeys) {
      const fields = SETTINGS_GROUPS[gk] || [];
      for (const f of fields) {
        if (stateObj[f] !== undefined) {
          out[f] = JSON.parse(JSON.stringify(stateObj[f]));
        }
      }
    }
    copiedClipboard = { groups: [...selectedGroupKeys], patch: out, copiedAt: Date.now() };
    return copiedClipboard;
  }

  function getClipboard() {
    return copiedClipboard;
  }

  function applyClipboardToState(targetState) {
    if (!copiedClipboard || !copiedClipboard.patch) return targetState;
    return { ...targetState, ...JSON.parse(JSON.stringify(copiedClipboard.patch)) };
  }

  return {
    applyHealStrokes,
    createDefaultMask,
    drawOverlay,
    SETTINGS_GROUPS,
    copySelectedSettings,
    getClipboard,
    applyClipboardToState,
  };
})();
