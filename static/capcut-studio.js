/**
 * NDL Studio PRO v3.5 — CapCut Mini Studio
 * Multi-Clip Timeline Editor · Transitions · Speed Ramp · Keyframe Motion ·
 * 6 Kinetic Caption Styles + AI Vietnamese Auto-Captions (@cf/openai/whisper) ·
 * Procedural Video Overlays (VHS/Light Leak/Film Burn/Dust/Bokeh/Rain) ·
 * PIP Logo Overlay · Audio Mixer + BGM + Beat Sync · 449 GPU 3D LUTs Export
 */

window.CapCutStudio = (() => {
  const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
  const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  let modalEl = null;
  let canvas = null;
  let ctx = null;
  let lutCanvas = null;
  let lutRenderer = null;

  let clips = []; // { id, type:'video'|'image', name, el, url, srcDur, trimIn, trimOut, speed, speedCurve, motion, transition, transDur, thumbUrl, file }
  let captions = []; // { id, start, end, text, style, pos, size }
  let activeClipIdx = -1;
  let playhead = 0;
  let isPlaying = false;
  let rafId = null;
  let lastTick = 0;
  let isExporting = false;
  let cancelExport = false;

  // Global project settings
  const proj = {
    ratio: "9:16",
    res: "1080",
    lutId: "none",
    lutIntensity: 85,
    overlay: "none",
    origVol: 85,
    bgmPreset: "none",
    bgmVol: 55,
    bgmFadeOut: true,
    bgmBuffer: null,
    bgmName: "",
    bgmUrl: "",
    pipImg: null,
    pipPos: "tr",
    pipScale: 22,
    pipOpacity: 90,
  };

  let audioCtx = null;
  let bgmAudioEl = null;
  let activeClipVideoEl = null;
  let toastFn = (m) => console.log("[CapCut]", m);
  let saveBlobFn = null;
  let getStudioContextFn = null;

  function fmtTime(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const m = Math.floor(s / 60);
    const r = (s % 60).toFixed(1).padStart(4, "0");
    return `${String(m).padStart(2, "0")}:${r}`;
  }

  function getClipDuration(c) {
    if (!c) return 0;
    if (c.type === "image") return Math.max(0.5, Number(c.trimOut) || 2.5);
    const raw = Math.max(0.2, (c.trimOut || c.srcDur || 3) - (c.trimIn || 0));
    const spd = Math.max(0.25, Math.min(4, Number(c.speed) || 1));
    return raw / spd;
  }

  function getTotalDuration() {
    let total = 0;
    for (let i = 0; i < clips.length; i++) {
      total += getClipDuration(clips[i]);
    }
    return total;
  }

  function getClipAtTime(t) {
    let acc = 0;
    for (let i = 0; i < clips.length; i++) {
      const dur = getClipDuration(clips[i]);
      if (t < acc + dur || i === clips.length - 1) {
        return { index: i, clip: clips[i], localT: clamp(t - acc, 0, dur), clipDur: dur, clipStart: acc };
      }
      acc += dur;
    }
    return null;
  }

  function getCanvasDims() {
    const hBase = proj.res === "720" ? 720 : 1080;
    if (proj.ratio === "16:9") return { w: Math.round(hBase * 16 / 9), h: hBase };
    if (proj.ratio === "1:1") return { w: hBase, h: hBase };
    return { w: Math.round(hBase * 9 / 16), h: hBase }; // 9:16 default (Reels/TikTok)
  }

  // --- Speed Curve Mapping (u in [0,1] -> source progress in [0,1]) ---
  function evalSpeedCurve(u, curve) {
    u = clamp(u);
    if (curve === "montage") {
      // Fast intro -> smooth slow middle -> fast outro
      return clamp(u + 0.14 * Math.sin(u * Math.PI * 2));
    }
    if (curve === "bullet") {
      // Dramatic slow-mo dip in center
      return clamp(u - 0.16 * Math.sin(u * Math.PI * 2));
    }
    if (curve === "hero") {
      // Fast ramp up then smooth slow finish
      return Math.pow(u, 0.72);
    }
    return u;
  }

  // --- GPU 3D LUT Helper (uses WebGLStudio for all 449 LUTs at 60fps!) ---
  function ensureLutRenderer() {
    if (lutRenderer || !window.WebGLStudio) return lutRenderer;
    try {
      lutCanvas = document.createElement("canvas");
      lutCanvas.width = 640;
      lutCanvas.height = 640;
      lutRenderer = new window.WebGLStudio.Renderer(lutCanvas);
    } catch (_) {
      lutRenderer = null;
    }
    return lutRenderer;
  }

  function syncLutSelection() {
    const r = ensureLutRenderer();
    if (!r || !window.LUTEngine) return;
    const lutData = proj.lutId && proj.lutId !== "none"
      ? window.LUTEngine.getBuiltinLUT(proj.lutId)
      : window.LUTEngine.IDENTITY_LUT;
    r.setCreativeLUT(lutData);
  }

  // --- Draw Single Media Source with Keyframe Motion + Optional 449 GPU LUT ---
  function drawClipFrame(targetCtx, clip, localT, clipDur, W, H, extraTransform = {}) {
    if (!clip || !clip.el) return;
    let src = clip.el;
    const sw = src.videoWidth || src.naturalWidth || src.width;
    const sh = src.videoHeight || src.naturalHeight || src.height;
    if (!sw || !sh) return;

    // Apply GPU 3D LUT if selected
    if (proj.lutId && proj.lutId !== "none" && proj.lutIntensity > 0) {
      const r = ensureLutRenderer();
      if (r) {
        if (clip.type === "video") r.updateVideoFrame(src);
        else r.setImage(src, 1440);
        r.render({
          profile: "none",
          lut: proj.lutId,
          lutIntensity: proj.lutIntensity,
        }, { skipSpatial: true });
        src = lutCanvas;
      }
    }

    const u = clamp(localT / Math.max(clipDur, 0.01));
    const eu = easeInOutCubic(u);
    let scale = 1.0, panX = 0, panY = 0;
    if (clip.motion === "zoom-in") scale = 1.0 + 0.18 * eu;
    else if (clip.motion === "zoom-out") scale = 1.18 - 0.18 * eu;
    else if (clip.motion === "pan-right") { scale = 1.14; panX = -0.06 + 0.12 * eu; }
    else if (clip.motion === "pan-left") { scale = 1.14; panX = 0.06 - 0.12 * eu; }
    else if (clip.motion === "pulse") { scale = 1.03 + 0.05 * Math.abs(Math.sin(localT * Math.PI * 2.2)); }

    scale *= extraTransform.scale || 1;
    panX += extraTransform.panX || 0;
    panY += extraTransform.panY || 0;
    const alpha = extraTransform.alpha == null ? 1 : clamp(extraTransform.alpha);

    const fsw = src.videoWidth || src.naturalWidth || src.width;
    const fsh = src.videoHeight || src.naturalHeight || src.height;
    const fit = Math.max(W / fsw, H / fsh) * scale;
    const dw = fsw * fit;
    const dh = fsh * fit;

    targetCtx.save();
    targetCtx.globalAlpha = alpha;
    if (extraTransform.filter) targetCtx.filter = extraTransform.filter;
    targetCtx.drawImage(src, (W - dw) * 0.5 + panX * W, (H - dh) * 0.5 + panY * H, dw, dh);
    targetCtx.restore();
  }

  // --- Procedural CapCut Overlays (Light Leak, Film Burn, Dust, VHS REC, Bokeh, Rain, Shake) ---
  function drawOverlayEffect(c, W, H, t) {
    const ov = proj.overlay;
    if (!ov || ov === "none") return;
    c.save();
    if (ov === "light-leak") {
      const gx = W * (0.2 + 0.6 * (0.5 + 0.5 * Math.sin(t * 1.1)));
      const gy = H * (0.25 + 0.4 * Math.cos(t * 0.8));
      const g = c.createRadialGradient(gx, gy, 10, gx, gy, Math.max(W, H) * 0.72);
      g.addColorStop(0, "rgba(255, 130, 50, 0.36)");
      g.addColorStop(0.45, "rgba(255, 65, 110, 0.18)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      c.globalCompositeOperation = "screen";
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
    } else if (ov === "film-burn") {
      const pulse = 0.5 + 0.5 * Math.sin(t * 3.1);
      const g = c.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, `rgba(255, 70, 20, ${0.14 + 0.24 * pulse})`);
      g.addColorStop(0.5, `rgba(255, 190, 60, ${0.06 + 0.16 * pulse})`);
      g.addColorStop(1, `rgba(220, 30, 80, ${0.12 + 0.18 * (1 - pulse)})`);
      c.globalCompositeOperation = "screen";
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
    } else if (ov === "dust") {
      c.fillStyle = "rgba(255,248,235,0.45)";
      const seed = Math.floor(t * 14);
      for (let i = 0; i < 28; i++) {
        const px = ((Math.sin(seed * 19.1 + i * 78.233) * 43758.5453) % 1 + 1) % 1 * W;
        const py = ((Math.sin(seed * 31.7 + i * 12.989) * 23421.631) % 1 + 1) % 1 * H;
        c.fillRect(px, py, 2 + (i % 3), 2 + (i % 2));
      }
      c.strokeStyle = "rgba(255,255,255,0.12)";
      c.lineWidth = 1.2;
      const sx = ((Math.sin(seed * 9.3) * 9182.3) % 1 + 1) % 1 * W;
      c.beginPath(); c.moveTo(sx, 0); c.lineTo(sx, H); c.stroke();
    } else if (ov === "vhs-rec") {
      // Subtle scanlines + red REC dot + live timecode
      c.fillStyle = "rgba(0,0,0,0.08)";
      for (let y = 0; y < H; y += 6) c.fillRect(0, y, W, 2);
      const pad = Math.round(W * 0.045);
      const fs = Math.max(16, Math.round(W * 0.03));
      c.font = `700 ${fs}px ui-monospace, monospace`;
      if (Math.floor(t * 2) % 2 === 0) {
        c.fillStyle = "#ef4444";
        c.beginPath(); c.arc(pad + 8, pad + 8, 7, 0, Math.PI * 2); c.fill();
      }
      c.fillStyle = "#ffffff";
      c.fillText("REC", pad + 24, pad + 14);
      const hh = "00";
      const mm = String(Math.floor(t / 60)).padStart(2, "0");
      const ss = String(Math.floor(t % 60)).padStart(2, "0");
      const ff = String(Math.floor((t % 1) * 30)).padStart(2, "0");
      c.fillText(`SP ${hh}:${mm}:${ss}:${ff}`, pad, H - pad);
      // Corner viewfinder brackets
      c.strokeStyle = "rgba(255,255,255,0.55)";
      c.lineWidth = 2.5;
      const bl = 26;
      c.beginPath();
      c.moveTo(pad, pad + bl); c.lineTo(pad, pad); c.lineTo(pad + bl, pad);
      c.moveTo(W - pad - bl, pad); c.lineTo(W - pad, pad); c.lineTo(W - pad, pad + bl);
      c.moveTo(pad, H - pad - bl); c.lineTo(pad, H - pad); c.lineTo(pad + bl, H - pad);
      c.moveTo(W - pad - bl, H - pad); c.lineTo(W - pad, H - pad); c.lineTo(W - pad, H - pad - bl);
      c.stroke();
    } else if (ov === "bokeh") {
      c.globalCompositeOperation = "screen";
      for (let i = 0; i < 16; i++) {
        const bx = ((i * 0.173 + t * (0.02 + (i % 4) * 0.008)) % 1.2 - 0.1) * W;
        const by = ((i * 0.291 - t * (0.015 + (i % 3) * 0.006)) % 1.2 + 1.2) % 1.2 * H - 0.1 * H;
        const br = (22 + (i % 5) * 16) * (W / 720);
        const g = c.createRadialGradient(bx, by, 1, bx, by, br);
        const hue = (i * 38 + 30) % 360;
        g.addColorStop(0, `hsla(${hue}, 95%, 78%, 0.34)`);
        g.addColorStop(1, `hsla(${hue}, 95%, 78%, 0)`);
        c.fillStyle = g;
        c.beginPath(); c.arc(bx, by, br, 0, Math.PI * 2); c.fill();
      }
    } else if (ov === "rain") {
      c.strokeStyle = "rgba(210, 235, 255, 0.38)";
      c.lineWidth = 1.6;
      for (let i = 0; i < 65; i++) {
        const rx = ((i * 73.1 + t * 90) % (W + 80)) - 40;
        const ry = ((i * 139.7 + t * 880) % (H + 80)) - 40;
        c.beginPath(); c.moveTo(rx, ry); c.lineTo(rx - 6, ry + 26); c.stroke();
      }
    }
    c.restore();
  }

  // --- Draw PIP Logo / Image Overlay ---
  function drawPipOverlay(c, W, H) {
    if (!proj.pipImg) return;
    const iw = proj.pipImg.naturalWidth || proj.pipImg.width;
    const ih = proj.pipImg.naturalHeight || proj.pipImg.height;
    if (!iw || !ih) return;
    const dw = Math.round(W * (proj.pipScale / 100));
    const dh = Math.round(dw * (ih / iw));
    const pad = Math.round(W * 0.04);
    let x = W - dw - pad, y = pad;
    if (proj.pipPos === "tl") { x = pad; y = pad; }
    else if (proj.pipPos === "bl") { x = pad; y = H - dh - pad; }
    else if (proj.pipPos === "br") { x = W - dw - pad; y = H - dh - pad; }
    else if (proj.pipPos === "center") { x = Math.round((W - dw) / 2); y = Math.round((H - dh) / 2); }
    c.save();
    c.globalAlpha = clamp(proj.pipOpacity / 100);
    c.drawImage(proj.pipImg, x, y, dw, dh);
    c.restore();
  }

  // --- Draw CapCut Kinetic Captions / Subtitles ---
  function drawCaptions(c, W, H, t) {
    const active = captions.filter((cap) => t >= cap.start && t <= cap.end && cap.text.trim());
    if (!active.length) return;

    for (const cap of active) {
      const prog = clamp((t - cap.start) / Math.max(0.15, cap.end - cap.start));
      const popIn = Math.min(1, (t - cap.start) / 0.16);
      const scaleAnim = 0.86 + 0.14 * easeInOutCubic(popIn);
      const fontSize = Math.round((cap.size || 42) * (W / 720));
      let y = H * 0.80;
      if (cap.pos === "top") y = H * 0.16;
      else if (cap.pos === "center") y = H * 0.50;

      c.save();
      c.translate(W * 0.5, y);
      c.scale(scaleAnim, scaleAnim);
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.font = `900 ${fontSize}px Inter, system-ui, -apple-system, sans-serif`;

      const text = cap.text.trim();
      const words = text.split(/\s+/);
      const maxW = W * 0.86;

      if (cap.style === "karaoke") {
        const hiIdx = Math.min(words.length - 1, Math.floor(prog * words.length));
        const fullW = c.measureText(text).width;
        const scaleFit = fullW > maxW ? maxW / fullW : 1;
        c.scale(scaleFit, scaleFit);
        let cursorX = -fullW / 2;
        const spaceW = c.measureText(" ").width;
        for (let i = 0; i < words.length; i++) {
          const wStr = words[i];
          const ww = c.measureText(wStr).width;
          c.textAlign = "left";
          c.lineWidth = Math.max(5, fontSize * 0.16);
          c.strokeStyle = "rgba(0,0,0,0.92)";
          c.lineJoin = "round";
          c.strokeText(wStr, cursorX, 0);
          c.fillStyle = i === hiIdx ? "#facc15" : (i < hiIdx ? "#ffffff" : "rgba(255,255,255,0.84)");
          c.fillText(wStr, cursorX, 0);
          cursorX += ww + spaceW;
        }
      } else if (cap.style === "tiktok") {
        const tw = c.measureText(text).width;
        if (tw > maxW) c.scale(maxW / tw, maxW / tw);
        c.lineWidth = Math.max(6, fontSize * 0.18);
        c.strokeStyle = "#000000";
        c.lineJoin = "round";
        c.strokeText(text, 0, 0);
        c.fillStyle = "#ffffff";
        c.fillText(text, 0, 0);
      } else if (cap.style === "neon") {
        const tw = c.measureText(text).width;
        if (tw > maxW) c.scale(maxW / tw, maxW / tw);
        c.shadowColor = "#38bdf8";
        c.shadowBlur = 18;
        c.strokeStyle = "#0284c7";
        c.lineWidth = 4;
        c.strokeText(text, 0, 0);
        c.fillStyle = "#e0f2fe";
        c.fillText(text, 0, 0);
      } else if (cap.style === "news") {
        const tw = Math.min(maxW, c.measureText(text).width + 36);
        c.fillStyle = "rgba(220, 38, 38, 0.92)";
        c.fillRect(-tw / 2, -fontSize * 0.72, tw, fontSize * 1.44);
        c.fillStyle = "#facc15";
        c.fillRect(-tw / 2, fontSize * 0.62, tw, 4);
        const realTw = c.measureText(text).width;
        if (realTw > maxW - 24) c.scale((maxW - 24) / realTw, (maxW - 24) / realTw);
        c.fillStyle = "#ffffff";
        c.fillText(text.toUpperCase(), 0, 0);
      } else if (cap.style === "pastel") {
        const tw = Math.min(maxW, c.measureText(text).width + 34);
        const rh = fontSize * 1.42;
        c.fillStyle = "rgba(255, 241, 242, 0.92)";
        c.beginPath();
        c.roundRect(-tw / 2, -rh / 2, tw, rh, 14);
        c.fill();
        const realTw = c.measureText(text).width;
        if (realTw > maxW - 24) c.scale((maxW - 24) / realTw, (maxW - 24) / realTw);
        c.fillStyle = "#881337";
        c.fillText(text, 0, 0);
      } else {
        // Cinema clean subtitle
        const tw = Math.min(maxW, c.measureText(text).width + 28);
        c.fillStyle = "rgba(0, 0, 0, 0.56)";
        c.fillRect(-tw / 2, -fontSize * 0.68, tw, fontSize * 1.36);
        const realTw = c.measureText(text).width;
        if (realTw > maxW - 20) c.scale((maxW - 20) / realTw, (maxW - 20) / realTw);
        c.font = `600 ${fontSize}px Georgia, serif`;
        c.fillStyle = "#fef9c3";
        c.fillText(text, 0, 0);
      }
      c.restore();
    }
  }

  // --- Main Composite Frame Renderer ---
  function renderFrameAt(t) {
    if (!canvas || !ctx) return;
    const { w: W, h: H } = getCanvasDims();
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    ctx.fillStyle = "#05060a";
    ctx.fillRect(0, 0, W, H);

    if (clips.length === 0) {
      ctx.fillStyle = "rgba(255,255,255,0.45)";
      ctx.font = `600 ${Math.round(W * 0.04)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText("Bấm + Thêm Video / Ảnh để dựng Timeline CapCut", W / 2, H / 2);
      return;
    }

    const info = getClipAtTime(t);
    if (!info) return;
    const { index, clip, localT, clipDur } = info;

    // Beat shake offset if overlay === "beat-shake"
    let shakeX = 0, shakeY = 0;
    if (proj.overlay === "beat-shake") {
      const beatPhase = (t * 2.0) % 1;
      const kick = Math.exp(-beatPhase * 8);
      shakeX = Math.sin(t * 42) * 0.012 * kick;
      shakeY = Math.cos(t * 37) * 0.012 * kick;
    }

    // Handle transition into next clip near end of current clip
    const nextClip = clips[index + 1];
    const trType = clip.transition || "none";
    const trDur = Math.min(clip.transDur || 0.5, clipDur * 0.45);
    const inTrans = nextClip && trType !== "none" && localT >= clipDur - trDur;

    if (inTrans) {
      const p = clamp((localT - (clipDur - trDur)) / Math.max(0.05, trDur));
      const ep = easeInOutCubic(p);
      if (trType === "crossfade") {
        drawClipFrame(ctx, clip, localT, clipDur, W, H, { alpha: 1, panX: shakeX, panY: shakeY });
        drawClipFrame(ctx, nextClip, 0, getClipDuration(nextClip), W, H, { alpha: ep, panX: shakeX, panY: shakeY });
      } else if (trType === "zoom-pop") {
        drawClipFrame(ctx, clip, localT, clipDur, W, H, { scale: 1 + 0.38 * ep, alpha: 1 - ep });
        drawClipFrame(ctx, nextClip, 0, getClipDuration(nextClip), W, H, { scale: 1.32 - 0.32 * ep, alpha: ep });
      } else if (trType === "whip-pan") {
        drawClipFrame(ctx, clip, localT, clipDur, W, H, { panX: -ep });
        drawClipFrame(ctx, nextClip, 0, getClipDuration(nextClip), W, H, { panX: 1 - ep });
      } else if (trType === "film-burn" || trType === "light-leak") {
        const showNext = p > 0.5;
        drawClipFrame(ctx, showNext ? nextClip : clip, showNext ? 0 : localT, clipDur, W, H, {});
        const flash = Math.sin(p * Math.PI);
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        const g = ctx.createRadialGradient(W * 0.5, H * 0.5, 10, W * 0.5, H * 0.5, Math.max(W, H) * 0.8);
        g.addColorStop(0, trType === "film-burn" ? `rgba(255,140,40,${0.95 * flash})` : `rgba(255,230,190,${0.9 * flash})`);
        g.addColorStop(1, "rgba(255,40,80,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      } else if (trType === "glitch") {
        const showNext = p > 0.5;
        drawClipFrame(ctx, showNext ? nextClip : clip, showNext ? 0 : localT, clipDur, W, H, {
          panX: (Math.random() - 0.5) * 0.08 * Math.sin(p * Math.PI),
        });
        ctx.save();
        ctx.fillStyle = `rgba(56, 189, 248, ${0.28 * Math.sin(p * Math.PI)})`;
        ctx.fillRect(0, H * Math.random(), W, H * 0.14);
        ctx.restore();
      }
    } else {
      drawClipFrame(ctx, clip, localT, clipDur, W, H, { panX: shakeX, panY: shakeY });
    }

    drawOverlayEffect(ctx, W, H, t);
    drawPipOverlay(ctx, W, H);
    drawCaptions(ctx, W, H, t);
  }

  // --- Seek Video Element cleanly for Playback or Scrub ---
  function syncVideoTimeForPlayhead(t, playing) {
    const info = getClipAtTime(t);
    for (let i = 0; i < clips.length; i++) {
      const c = clips[i];
      if (c.type !== "video" || !c.el) continue;
      if (!info || info.index !== i) {
        if (!c.el.paused) c.el.pause();
        c.el.muted = true;
      }
    }
    if (!info || info.clip.type !== "video") {
      activeClipVideoEl = null;
      return;
    }
    const c = info.clip;
    const v = c.el;
    activeClipVideoEl = v;
    const u = clamp(info.localT / Math.max(0.01, info.clipDur));
    const mappedU = evalSpeedCurve(u, c.speedCurve || "normal");
    const targetSrcT = (c.trimIn || 0) + mappedU * Math.max(0.1, (c.trimOut || c.srcDur) - (c.trimIn || 0));
    v.playbackRate = clamp(Number(c.speed) || 1, 0.25, 4);
    v.volume = clamp(proj.origVol / 100);
    v.muted = proj.origVol <= 0;

    if (playing) {
      if (Math.abs(v.currentTime - targetSrcT) > 0.32) {
        try { v.currentTime = targetSrcT; } catch (_) {}
      }
      if (v.paused) v.play().catch(() => {});
    } else {
      if (!v.paused) v.pause();
      if (Math.abs(v.currentTime - targetSrcT) > 0.05) {
        try { v.currentTime = targetSrcT; } catch (_) {}
      }
    }
  }

  function startPlayback() {
    if (clips.length === 0) { toastFn("Hãy thêm ít nhất 1 video hoặc ảnh!"); return; }
    const total = getTotalDuration();
    if (playhead >= total - 0.05) playhead = 0;
    isPlaying = true;
    lastTick = performance.now();
    if (bgmAudioEl && proj.bgmUrl) {
      bgmAudioEl.currentTime = playhead % Math.max(1, bgmAudioEl.duration || 60);
      bgmAudioEl.volume = clamp(proj.bgmVol / 100);
      bgmAudioEl.play().catch(() => {});
    }
    updatePlayBtn();
    const tick = (now) => {
      if (!isPlaying) return;
      const dt = Math.min(0.1, (now - lastTick) / 1000);
      lastTick = now;
      playhead += dt;
      const tot = getTotalDuration();
      if (playhead >= tot) {
        playhead = 0;
        stopPlayback();
        renderFrameAt(0);
        updatePlayheadUI();
        return;
      }
      syncVideoTimeForPlayhead(playhead, true);
      renderFrameAt(playhead);
      updatePlayheadUI();
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  function stopPlayback() {
    isPlaying = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    for (const c of clips) {
      if (c.type === "video" && c.el && !c.el.paused) c.el.pause();
    }
    if (bgmAudioEl && !bgmAudioEl.paused) bgmAudioEl.pause();
    updatePlayBtn();
  }

  // --- Extract Audio -> 16kHz Mono PCM WAV for Cloudflare Whisper AI Auto-Captions ---
  function encodeWav16kMono(floatSamples, sampleRate = 16000) {
    const numSamples = floatSamples.length;
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);
    const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, numSamples * 2, true);
    let offset = 44;
    for (let i = 0; i < numSamples; i++, offset += 2) {
      const s = Math.max(-1, Math.min(1, floatSamples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Blob([buffer], { type: "audio/wav" });
  }

  async function runAiAutoCaptions() {
    const targetClip = clips[activeClipIdx]?.type === "video" ? clips[activeClipIdx] : clips.find((c) => c.type === "video");
    if (!targetClip || !targetClip.file) {
      toastFn("Hãy thêm ít nhất 1 clip Video có giọng nói để AI tạo phụ đề tự động!");
      return;
    }
    toastFn("🎙️ Đang trích xuất âm thanh & nhận diện giọng nói AI Whisper...");
    try {
      const arrBuf = await targetClip.file.arrayBuffer();
      const AC = window.AudioContext || window.webkitAudioContext;
      const decCtx = new AC();
      const decoded = await decCtx.decodeAudioData(arrBuf.slice(0));
      decCtx.close().catch(() => {});

      const maxSec = Math.min(decoded.duration, 90);
      const targetSR = 16000;
      const offCtx = new OfflineAudioContext(1, Math.ceil(maxSec * targetSR), targetSR);
      const src = offCtx.createBufferSource();
      src.buffer = decoded;
      src.connect(offCtx.destination);
      src.start(0);
      const rendered = await offCtx.startRendering();
      const wavBlob = encodeWav16kMono(rendered.getChannelData(0), targetSR);

      const endpoint = window.ndlCloudApi
        ? window.ndlCloudApi(`/api/ai/transcribe?dur=${maxSec.toFixed(1)}`)
        : `/api/ai/transcribe?dur=${maxSec.toFixed(1)}`;

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "audio/wav" },
        body: wavBlob,
      });
      const data = await res.json();
      if (!data.ok || !Array.isArray(data.segments) || !data.segments.length) {
        throw new Error(data.error || "Không phát hiện lời thoại rõ ràng trong video.");
      }

      // Compute clip start offset on timeline
      let clipStartOffset = 0;
      for (const c of clips) {
        if (c === targetClip) break;
        clipStartOffset += getClipDuration(c);
      }

      const styleSel = modalEl.querySelector("#ccCapStyle")?.value || "karaoke";
      const posSel = modalEl.querySelector("#ccCapPos")?.value || "bottom";
      for (const seg of data.segments) {
        captions.push({
          id: "cap_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
          start: +(clipStartOffset + Number(seg.start || 0)).toFixed(2),
          end: +(clipStartOffset + Number(seg.end || 2)).toFixed(2),
          text: String(seg.text || "").trim(),
          style: styleSel,
          pos: posSel,
          size: 42,
        });
      }
      renderCaptionsList();
      renderFrameAt(playhead);
      toastFn(`✨ AI đã tạo ${data.segments.length} câu phụ đề tự động!`);
    } catch (err) {
      toastFn("Lỗi AI phụ đề: " + (err.message || err));
    }
  }

  // --- Audio Beat Detection (Auto Beat Sync for Photo Clips!) ---
  async function runBeatSync() {
    if (!proj.bgmBuffer) {
      toastFn("Hãy nạp 1 file nhạc nền MP3/WAV trước khi dùng Khớp Nhịp Beat!");
      return;
    }
    const imgClips = clips.filter((c) => c.type === "image");
    if (!imgClips.length) {
      toastFn("Khớp Nhịp Beat áp dụng cho các clip ảnh trên Timeline!");
      return;
    }
    const data = proj.bgmBuffer.getChannelData(0);
    const sr = proj.bgmBuffer.sampleRate;
    const win = Math.floor(sr * 0.05); // 50ms energy windows
    const energies = [];
    for (let i = 0; i < data.length - win; i += win) {
      let sum = 0;
      for (let j = 0; j < win; j += 4) sum += data[i + j] * data[i + j];
      energies.push(sum / (win / 4));
    }
    const avgE = energies.reduce((a, b) => a + b, 0) / Math.max(1, energies.length);
    const beats = [0];
    let lastBeat = 0;
    for (let i = 1; i < energies.length - 1; i++) {
      const t = i * 0.05;
      if (energies[i] > avgE * 1.45 && energies[i] > energies[i - 1] && energies[i] >= energies[i + 1] && t - lastBeat >= 0.75) {
        beats.push(t);
        lastBeat = t;
      }
    }
    if (beats.length < 2) {
      imgClips.forEach((c) => { c.trimOut = 1.6; });
    } else {
      imgClips.forEach((c, idx) => {
        const b0 = beats[idx % (beats.length - 1)];
        const b1 = beats[(idx % (beats.length - 1)) + 1];
        c.trimOut = +clamp(b1 - b0, 0.7, 3.2).toFixed(2);
        if (c.transition === "none") c.transition = idx % 2 === 0 ? "zoom-pop" : "whip-pan";
      });
    }
    renderTimeline();
    renderInspector();
    renderFrameAt(playhead);
    toastFn(`🎵 Đã khớp nhịp beat tự động cho ${imgClips.length} ảnh (phát hiện ${beats.length} nhịp mạnh)!`);
  }

  // --- Procedural Synth BGM Generator (for built-in CapCut music presets) ---
  function startProceduralBgm(ac, destNode, preset, totalDur) {
    if (!preset || preset === "none") return null;
    const gain = ac.createGain();
    gain.gain.value = clamp(proj.bgmVol / 100) * 0.25;
    gain.connect(destNode);
    const bpm = preset === "upbeat" ? 124 : preset === "epic" ? 96 : 84;
    const beatSec = 60 / bpm;
    const chords = preset === "epic"
      ? [[130.81, 196, 261.63], [116.54, 174.61, 233.08], [146.83, 220, 293.66], [130.81, 196, 261.63]]
      : [[220, 261.63, 329.63], [174.61, 220, 261.63], [130.81, 196, 261.63], [196, 246.94, 293.66]];
    const now = ac.currentTime;
    const steps = Math.ceil(totalDur / beatSec);
    for (let s = 0; s < steps; s++) {
      const t0 = now + s * beatSec;
      // Soft kick drum on beat
      const kick = ac.createOscillator();
      const kg = ac.createGain();
      kick.frequency.setValueAtTime(115, t0);
      kick.frequency.exponentialRampToValueAtTime(38, t0 + 0.14);
      kg.gain.setValueAtTime(0.65, t0);
      kg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18);
      kick.connect(kg); kg.connect(gain);
      kick.start(t0); kick.stop(t0 + 0.2);

      // Warm chord pad every 4 beats
      if (s % 4 === 0) {
        const ch = chords[Math.floor(s / 4) % chords.length];
        for (const freq of ch) {
          const osc = ac.createOscillator();
          const og = ac.createGain();
          osc.type = preset === "upbeat" ? "triangle" : "sine";
          osc.frequency.value = freq;
          og.gain.setValueAtTime(0.001, t0);
          og.gain.linearRampToValueAtTime(0.18, t0 + 0.12);
          og.gain.exponentialRampToValueAtTime(0.001, t0 + beatSec * 3.8);
          osc.connect(og); og.connect(gain);
          osc.start(t0); osc.stop(t0 + beatSec * 3.9);
        }
      }
    }
    return gain;
  }

  // --- Full Multi-Clip Video Export (with LUT + Transitions + Captions + Mixed Audio!) ---
  async function exportTimelineVideo() {
    if (clips.length === 0) { toastFn("Chưa có clip nào trên Timeline!"); return; }
    if (isExporting) { cancelExport = true; return; }
    stopPlayback();
    isExporting = true;
    cancelExport = false;

    const btnExp = modalEl.querySelector("#ccBtnExport");
    const progBar = modalEl.querySelector("#ccExportProg");
    if (btnExp) btnExp.textContent = "⏹ Hủy xuất...";

    const total = getTotalDuration();
    const { w: W, h: H } = getCanvasDims();
    canvas.width = W;
    canvas.height = H;

    const AC = window.AudioContext || window.webkitAudioContext;
    const expAc = new AC();
    const dest = expAc.createMediaStreamDestination();

    // Attach BGM audio if uploaded or procedural
    let bgmSrcNode = null;
    if (proj.bgmBuffer && proj.bgmVol > 0) {
      bgmSrcNode = expAc.createBufferSource();
      bgmSrcNode.buffer = proj.bgmBuffer;
      bgmSrcNode.loop = true;
      const g = expAc.createGain();
      g.gain.setValueAtTime(clamp(proj.bgmVol / 100), expAc.currentTime);
      if (proj.bgmFadeOut && total > 1.5) {
        g.gain.setValueAtTime(clamp(proj.bgmVol / 100), expAc.currentTime + total - 1.2);
        g.gain.linearRampToValueAtTime(0.001, expAc.currentTime + total);
      }
      bgmSrcNode.connect(g);
      g.connect(dest);
      bgmSrcNode.start(0);
    } else if (proj.bgmPreset !== "none" && proj.bgmVol > 0) {
      startProceduralBgm(expAc, dest, proj.bgmPreset, total);
    }

    const canvasStream = canvas.captureStream(30);
    const tracks = [...canvasStream.getVideoTracks(), ...dest.stream.getAudioTracks()];
    const mixedStream = new MediaStream(tracks);

    const mimeCandidates = [
      "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
      "video/mp4",
      "video/webm;codecs=vp9,opus",
      "video/webm;codecs=vp8,opus",
      "video/webm",
    ];
    let chosenMime = "";
    for (const m of mimeCandidates) {
      if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) {
        chosenMime = m;
        break;
      }
    }

    const chunks = [];
    const rec = new MediaRecorder(mixedStream, {
      mimeType: chosenMime || undefined,
      videoBitsPerSecond: proj.res === "720" ? 8000000 : 14000000,
    });
    rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
    const doneP = new Promise((resolve) => { rec.onstop = resolve; });

    rec.start(250);
    const startWall = performance.now();

    try {
      while (!cancelExport) {
        const elapsed = (performance.now() - startWall) / 1000;
        if (elapsed >= total) break;
        playhead = elapsed;
        syncVideoTimeForPlayhead(elapsed, true);
        renderFrameAt(elapsed);
        if (progBar) progBar.style.width = `${Math.min(100, (elapsed / total) * 100).toFixed(1)}%`;
        await new Promise((r) => requestAnimationFrame(r));
      }
    } finally {
      for (const c of clips) {
        if (c.type === "video" && c.el && !c.el.paused) c.el.pause();
      }
      try { if (bgmSrcNode) bgmSrcNode.stop(); } catch (_) {}
      try { rec.stop(); } catch (_) {}
      await doneP;
      expAc.close().catch(() => {});
      isExporting = false;
      if (btnExp) btnExp.textContent = "🎬 Xuất Video CapCut";
      if (progBar) progBar.style.width = "0%";
    }

    if (!cancelExport && chunks.length > 0) {
      const ext = (chosenMime || "").includes("mp4") ? "mp4" : "webm";
      const blob = new Blob(chunks, { type: chosenMime || "video/webm" });
      const fname = `NDLStudio_CapCut_${Date.now()}.${ext}`;
      if (saveBlobFn) {
        const res = await saveBlobFn(blob, fname);
        toastFn(res?.where ? `🎬 Đã lưu Video vào ${res.where} (.${ext})!` : `🎬 Đã xuất Video CapCut (.${ext})!`);
      } else if (window.NDLSaveBlob) {
        await window.NDLSaveBlob(blob, fname);
        toastFn(`🎬 Đã lưu Video CapCut (.${ext})!`);
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = fname;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        toastFn(`🎬 Đã xuất Video CapCut (.${ext})!`);
      }
    } else if (cancelExport) {
      toastFn("Đã hủy xuất Video.");
    }
  }

  // --- Media Import Helpers ---
  async function addFiles(fileList) {
    for (const file of Array.from(fileList || [])) {
      const isVid = file.type.startsWith("video/") || /\.(mp4|mov|webm|m4v)$/i.test(file.name);
      const url = URL.createObjectURL(file);
      if (isVid) {
        const v = document.createElement("video");
        v.src = url;
        v.playsInline = true;
        v.preload = "auto";
        v.crossOrigin = "anonymous";
        await new Promise((res) => {
          v.onloadedmetadata = res;
          v.onerror = res;
          setTimeout(res, 2500);
        });
        const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 4;
        clips.push({
          id: "clip_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
          type: "video",
          name: file.name,
          el: v,
          url,
          file,
          srcDur: dur,
          trimIn: 0,
          trimOut: dur,
          speed: 1,
          speedCurve: "normal",
          motion: "none",
          transition: "crossfade",
          transDur: 0.5,
          thumbUrl: "",
        });
      } else {
        const img = new Image();
        img.src = url;
        await new Promise((res) => { img.onload = res; img.onerror = res; });
        clips.push({
          id: "clip_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
          type: "image",
          name: file.name,
          el: img,
          url,
          file,
          srcDur: 2.5,
          trimIn: 0,
          trimOut: 2.5,
          speed: 1,
          speedCurve: "normal",
          motion: "zoom-in",
          transition: "crossfade",
          transDur: 0.5,
          thumbUrl: url,
        });
      }
    }
    if (activeClipIdx < 0 && clips.length > 0) activeClipIdx = 0;
    renderTimeline();
    renderInspector();
    syncVideoTimeForPlayhead(playhead, false);
    renderFrameAt(playhead);
  }

  function importFromMainStudio() {
    if (!getStudioContextFn) return;
    const sc = getStudioContextFn();
    if (!sc) return;
    if (sc.activeLut && sc.activeLut !== "none") {
      proj.lutId = sc.activeLut;
      proj.lutIntensity = sc.lutIntensity ?? 85;
      syncLutSelection();
      const sel = modalEl?.querySelector("#ccLutSelect");
      if (sel) sel.value = proj.lutId;
    }
    let added = 0;
    if (Array.isArray(sc.photos) && sc.photos.length > 0) {
      for (const ph of sc.photos) {
        if (!ph.img) continue;
        clips.push({
          id: "clip_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
          type: "image",
          name: ph.name || "Photo",
          el: ph.img,
          url: ph.thumbUrl || "",
          file: ph.file || null,
          srcDur: 2.4,
          trimIn: 0,
          trimOut: 2.4,
          speed: 1,
          speedCurve: "normal",
          motion: added % 2 === 0 ? "zoom-in" : "pan-right",
          transition: "crossfade",
          transDur: 0.5,
          thumbUrl: ph.thumbUrl || "",
        });
        added++;
      }
    }
    if (sc.videoEl && sc.videoEl.src && sc.videoEl.readyState >= 1) {
      const dur = sc.videoEl.duration || 5;
      clips.push({
        id: "clip_" + Date.now() + "_vid",
        type: "video",
        name: sc.videoName || "Studio Video",
        el: sc.videoEl,
        url: sc.videoEl.src,
        file: sc.videoFile || null,
        srcDur: dur,
        trimIn: 0,
        trimOut: dur,
        speed: 1,
        speedCurve: "normal",
        motion: "none",
        transition: "crossfade",
        transDur: 0.5,
        thumbUrl: "",
      });
      added++;
    }
    if (added > 0) {
      if (activeClipIdx < 0) activeClipIdx = 0;
      renderTimeline();
      renderInspector();
      renderFrameAt(playhead);
      toastFn(`Đã nạp ${added} clip từ NDL Studio vào CapCut Timeline!`);
    } else {
      toastFn("Chưa có ảnh/video mở sẵn — hãy bấm + Thêm Video/Ảnh!");
    }
  }

  // --- UI Construction ---
  function updatePlayBtn() {
    const b = modalEl?.querySelector("#ccBtnPlay");
    if (b) b.textContent = isPlaying ? "⏸ Tạm dừng" : "▶ Phát";
  }

  function updatePlayheadUI() {
    const tot = getTotalDuration();
    const sc = modalEl?.querySelector("#ccScrub");
    const lbl = modalEl?.querySelector("#ccTimeLabel");
    if (sc) {
      sc.max = String(Math.max(0.1, tot));
      sc.value = String(clamp(playhead, 0, tot));
    }
    if (lbl) lbl.textContent = `${fmtTime(playhead)} / ${fmtTime(tot)}`;
  }

  function renderTimeline() {
    const strip = modalEl?.querySelector("#ccTimelineStrip");
    if (!strip) return;
    strip.innerHTML = "";
    if (!clips.length) {
      strip.innerHTML = `<div style="color:#9ca3af;font-size:12px;padding:12px;">Chưa có clip — bấm <b>+ Thêm Video / Ảnh</b> để bắt đầu dựng.</div>`;
      updatePlayheadUI();
      return;
    }
    clips.forEach((c, idx) => {
      const item = document.createElement("div");
      item.className = "cc-clip" + (idx === activeClipIdx ? " active" : "");
      const dur = getClipDuration(c).toFixed(1);
      item.innerHTML = `
        <div class="cc-clip-badge">${c.type === "video" ? "🎬" : "🖼"} ${dur}s${c.speed !== 1 ? ` · ${c.speed}x` : ""}</div>
        <div class="cc-clip-name">${c.name}</div>
        <div class="cc-clip-sub">${c.transition !== "none" && idx < clips.length - 1 ? "⚡ " + c.transition : "Clip #" + (idx + 1)}</div>
      `;
      item.onclick = () => {
        activeClipIdx = idx;
        let acc = 0;
        for (let k = 0; k < idx; k++) acc += getClipDuration(clips[k]);
        playhead = acc;
        syncVideoTimeForPlayhead(playhead, false);
        renderTimeline();
        renderInspector();
        renderFrameAt(playhead);
      };
      strip.appendChild(item);
    });
    updatePlayheadUI();
  }

  function renderInspector() {
    const box = modalEl?.querySelector("#ccClipInspector");
    if (!box) return;
    const c = clips[activeClipIdx];
    if (!c) {
      box.innerHTML = `<div style="color:#9ca3af;font-size:12px;">Chọn 1 clip trên Timeline để chỉnh Cắt, Tốc độ, Keyframe & Chuyển cảnh.</div>`;
      return;
    }
    box.innerHTML = `
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
        <button class="btn btn-sm" id="ccMoveL">◀ Trái</button>
        <button class="btn btn-sm" id="ccMoveR">Phải ▶</button>
        <button class="btn btn-sm" id="ccSplit">✂️ Tách đôi</button>
        <button class="btn btn-sm" id="ccDup">📋 Nhân đôi</button>
        <button class="btn btn-sm" id="ccDel" style="color:#fca5a5;">🗑 Xóa</button>
      </div>
      <div class="cc-grid2">
        ${c.type === "video" ? `
          <label>Điểm đầu (s)<input id="ccTrimIn" type="number" step="0.1" min="0" max="${c.srcDur.toFixed(1)}" value="${c.trimIn.toFixed(1)}" class="cc-in" /></label>
          <label>Điểm cuối (s)<input id="ccTrimOut" type="number" step="0.1" min="0.2" max="${c.srcDur.toFixed(1)}" value="${c.trimOut.toFixed(1)}" class="cc-in" /></label>
          <label>Tốc độ (${c.speed}x)
            <select id="ccSpeed" class="cc-in">
              ${[0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4].map((v) => `<option value="${v}" ${c.speed == v ? "selected" : ""}>${v}x</option>`).join("")}
            </select>
          </label>
          <label>Speed Curve
            <select id="ccSpeedCurve" class="cc-in">
              <option value="normal" ${c.speedCurve === "normal" ? "selected" : ""}>Đều (Normal)</option>
              <option value="montage" ${c.speedCurve === "montage" ? "selected" : ""}>Montage (Nhanh-Chậm-Nhanh)</option>
              <option value="bullet" ${c.speedCurve === "bullet" ? "selected" : ""}>Bullet Time (Chậm giữa)</option>
              <option value="hero" ${c.speedCurve === "hero" ? "selected" : ""}>Hero Ramp</option>
            </select>
          </label>
        ` : `
          <label>Thời lượng ảnh (s)<input id="ccImgDur" type="number" step="0.1" min="0.5" max="15" value="${c.trimOut.toFixed(1)}" class="cc-in" /></label>
        `}
        <label>Keyframe Motion
          <select id="ccMotion" class="cc-in">
            <option value="none" ${c.motion === "none" ? "selected" : ""}>Tĩnh (Không)</option>
            <option value="zoom-in" ${c.motion === "zoom-in" ? "selected" : ""}>Zoom In mượt</option>
            <option value="zoom-out" ${c.motion === "zoom-out" ? "selected" : ""}>Zoom Out mượt</option>
            <option value="pan-right" ${c.motion === "pan-right" ? "selected" : ""}>Pan Trái → Phải</option>
            <option value="pan-left" ${c.motion === "pan-left" ? "selected" : ""}>Pan Phải → Trái</option>
            <option value="pulse" ${c.motion === "pulse" ? "selected" : ""}>Nhịp Beat Zoom</option>
          </select>
        </label>
        <label>Chuyển cảnh kế tiếp
          <select id="ccTrans" class="cc-in">
            <option value="none" ${c.transition === "none" ? "selected" : ""}>Cắt thẳng</option>
            <option value="crossfade" ${c.transition === "crossfade" ? "selected" : ""}>Crossfade mờ</option>
            <option value="zoom-pop" ${c.transition === "zoom-pop" ? "selected" : ""}>Zoom Pop</option>
            <option value="whip-pan" ${c.transition === "whip-pan" ? "selected" : ""}>Whip Pan lướt</option>
            <option value="film-burn" ${c.transition === "film-burn" ? "selected" : ""}>Film Burn cháy phim</option>
            <option value="light-leak" ${c.transition === "light-leak" ? "selected" : ""}>Light Leak chói nắng</option>
            <option value="glitch" ${c.transition === "glitch" ? "selected" : ""}>Glitch Flash</option>
          </select>
        </label>
      </div>
    `;

    const bind = (id, ev, fn) => { const el = box.querySelector("#" + id); if (el) el[ev] = fn; };
    bind("ccMoveL", "onclick", () => {
      if (activeClipIdx <= 0) return;
      [clips[activeClipIdx - 1], clips[activeClipIdx]] = [clips[activeClipIdx], clips[activeClipIdx - 1]];
      activeClipIdx--; renderTimeline(); renderInspector(); renderFrameAt(playhead);
    });
    bind("ccMoveR", "onclick", () => {
      if (activeClipIdx >= clips.length - 1) return;
      [clips[activeClipIdx + 1], clips[activeClipIdx]] = [clips[activeClipIdx], clips[activeClipIdx + 1]];
      activeClipIdx++; renderTimeline(); renderInspector(); renderFrameAt(playhead);
    });
    bind("ccDup", "onclick", () => {
      const clone = { ...c, id: "clip_" + Date.now() };
      clips.splice(activeClipIdx + 1, 0, clone);
      activeClipIdx++; renderTimeline(); renderInspector();
    });
    bind("ccDel", "onclick", () => {
      clips.splice(activeClipIdx, 1);
      activeClipIdx = Math.min(activeClipIdx, clips.length - 1);
      playhead = 0; renderTimeline(); renderInspector(); renderFrameAt(0);
    });
    bind("ccSplit", "onclick", () => {
      const info = getClipAtTime(playhead);
      if (!info || info.index !== activeClipIdx) {
        toastFn("Hãy kéo thanh thời gian vào giữa clip đang chọn rồi bấm Tách đôi!");
        return;
      }
      if (c.type === "video") {
        const splitSrc = c.trimIn + (info.localT * c.speed);
        if (splitSrc <= c.trimIn + 0.15 || splitSrc >= c.trimOut - 0.15) {
          toastFn("Điểm cắt quá sát mép clip."); return;
        }
        const second = { ...c, id: "clip_" + Date.now(), trimIn: splitSrc, trimOut: c.trimOut };
        c.trimOut = splitSrc;
        clips.splice(activeClipIdx + 1, 0, second);
      } else {
        const half = +(c.trimOut / 2).toFixed(1);
        c.trimOut = Math.max(0.5, half);
        clips.splice(activeClipIdx + 1, 0, { ...c, id: "clip_" + Date.now(), trimOut: Math.max(0.5, half) });
      }
      renderTimeline(); renderInspector();
      toastFn("✂️ Đã tách đôi clip!");
    });
    bind("ccTrimIn", "onchange", (e) => { c.trimIn = clamp(Number(e.target.value), 0, c.trimOut - 0.2); renderTimeline(); renderFrameAt(playhead); });
    bind("ccTrimOut", "onchange", (e) => { c.trimOut = clamp(Number(e.target.value), c.trimIn + 0.2, c.srcDur); renderTimeline(); renderFrameAt(playhead); });
    bind("ccImgDur", "onchange", (e) => { c.trimOut = clamp(Number(e.target.value), 0.5, 15); renderTimeline(); renderFrameAt(playhead); });
    bind("ccSpeed", "onchange", (e) => { c.speed = Number(e.target.value) || 1; renderTimeline(); renderInspector(); });
    bind("ccSpeedCurve", "onchange", (e) => { c.speedCurve = e.target.value; });
    bind("ccMotion", "onchange", (e) => { c.motion = e.target.value; renderFrameAt(playhead); });
    bind("ccTrans", "onchange", (e) => { c.transition = e.target.value; renderTimeline(); });
  }

  function renderCaptionsList() {
    const list = modalEl?.querySelector("#ccCapList");
    if (!list) return;
    list.innerHTML = "";
    if (!captions.length) {
      list.innerHTML = `<div style="color:#9ca3af;font-size:11px;">Chưa có chữ / phụ đề. Bấm "+ Thêm Chữ" hoặc "🎙️ AI Tạo Phụ Đề".</div>`;
      return;
    }
    captions.forEach((cap, idx) => {
      const row = document.createElement("div");
      row.className = "cc-cap-row";
      row.innerHTML = `
        <input class="cc-in cc-cap-txt" value="${cap.text.replace(/"/g, "&quot;")}" />
        <div style="display:flex;gap:4px;margin-top:4px;align-items:center;">
          <input class="cc-in" style="width:58px;" type="number" step="0.1" value="${cap.start}" data-f="start" />
          <span style="color:#9ca3af;font-size:11px;">→</span>
          <input class="cc-in" style="width:58px;" type="number" step="0.1" value="${cap.end}" data-f="end" />
          <button class="btn btn-sm" data-del="1" style="color:#fca5a5;margin-left:auto;">✕</button>
        </div>
      `;
      row.querySelector(".cc-cap-txt").oninput = (e) => { cap.text = e.target.value; renderFrameAt(playhead); };
      row.querySelectorAll("[data-f]").forEach((inp) => {
        inp.onchange = (e) => { cap[inp.dataset.f] = Math.max(0, Number(e.target.value) || 0); renderFrameAt(playhead); };
      });
      row.querySelector("[data-del]").onclick = () => { captions.splice(idx, 1); renderCaptionsList(); renderFrameAt(playhead); };
      list.appendChild(row);
    });
  }

  function buildModalDOM() {
    if (modalEl) return modalEl;
    const style = document.createElement("style");
    style.textContent = `
      .cc-modal-card { width: min(1160px, 96vw); max-height: 94vh; display:flex; flex-direction:column; gap:10px; padding:14px; overflow:auto; }
      .cc-body { display:grid; grid-template-columns: minmax(260px, 1.15fr) minmax(290px, 1fr); gap:12px; align-items:start; }
      @media (max-width: 860px) { .cc-body { grid-template-columns: 1fr; } }
      .cc-preview-box { background:#05060a; border:1px solid rgba(255,255,255,0.12); border-radius:12px; display:flex; flex-direction:column; align-items:center; padding:10px; gap:8px; }
      #ccCanvas { max-width:100%; max-height:46vh; border-radius:8px; background:#000; object-fit:contain; }
      .cc-timeline-strip { display:flex; gap:8px; overflow-x:auto; padding:8px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.1); border-radius:10px; min-height:70px; }
      .cc-clip { flex:0 0 132px; background:linear-gradient(135deg,#1e1b4b,#312e81); border:1.5px solid rgba(255,255,255,0.14); border-radius:8px; padding:6px 8px; cursor:pointer; user-select:none; }
      .cc-clip.active { border-color:#38bdf8; box-shadow:0 0 0 2px rgba(56,189,248,0.35); background:linear-gradient(135deg,#0f172a,#1e3a8a); }
      .cc-clip-badge { font-size:10px; color:#7dd3fc; font-weight:700; }
      .cc-clip-name { font-size:11px; font-weight:700; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-top:2px; }
      .cc-clip-sub { font-size:10px; color:#cbd5e1; margin-top:2px; }
      .cc-panel { background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.1); border-radius:10px; padding:10px; display:flex; flex-direction:column; gap:8px; }
      .cc-tabs { display:flex; gap:6px; flex-wrap:wrap; }
      .cc-tab-pane { display:none; flex-direction:column; gap:8px; }
      .cc-tab-pane.active { display:flex; }
      .cc-grid2 { display:grid; grid-template-columns:1fr 1fr; gap:8px; font-size:11.5px; color:#cbd5e1; }
      .cc-grid2 label { display:flex; flex-direction:column; gap:3px; }
      .cc-in { background:#0f172a; color:#fff; border:1px solid rgba(255,255,255,0.16); border-radius:7px; padding:5px 8px; font-size:12px; width:100%; box-sizing:border-box; }
      .cc-cap-row { background:rgba(255,255,255,0.04); padding:6px; border-radius:8px; border:1px solid rgba(255,255,255,0.08); }
      .cc-prog-wrap { height:6px; width:100%; background:rgba(255,255,255,0.08); border-radius:99px; overflow:hidden; }
      #ccExportProg { height:100%; width:0%; background:linear-gradient(90deg,#38bdf8,#a855f7,#ec4899); transition:width 0.1s; }
    `;
    document.head.appendChild(style);

    modalEl = document.createElement("div");
    modalEl.id = "capcutModal";
    modalEl.className = "modal-backdrop";
    const lutOpts = [`<option value="none">Không dùng LUT</option>`].concat(
      (window.LUTEngine?.BUILTIN_LUTS || []).map((l) => `<option value="${l.id}">${l.name}</option>`)
    ).join("");

    modalEl.innerHTML = `
      <div class="modal cc-modal-card">
        <div class="modal-head" style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <h3 style="margin:0;font-size:15px;">✂️ CapCut Mini Studio — Timeline · Transitions · AI Phụ Đề · Nhạc Beat</h3>
          <div style="display:flex;gap:6px;align-items:center;">
            <button id="ccBtnImportStudio" class="btn btn-sm">📥 Lấy từ NDL Studio</button>
            <button id="ccBtnAddMedia" class="btn btn-primary btn-sm">+ Thêm Video / Ảnh</button>
            <button id="ccBtnClose" class="btn btn-sm">✕</button>
            <input id="ccMediaInput" type="file" accept="video/*,image/*" multiple hidden />
            <input id="ccBgmInput" type="file" accept="audio/*" hidden />
            <input id="ccPipInput" type="file" accept="image/*" hidden />
          </div>
        </div>

        <div class="cc-body">
          <div class="cc-preview-box">
            <canvas id="ccCanvas" width="608" height="1080"></canvas>
            <div style="display:flex;align-items:center;gap:8px;width:100%;">
              <button id="ccBtnPlay" class="btn btn-primary btn-sm">▶ Phát</button>
              <input id="ccScrub" type="range" min="0" max="1" step="0.02" value="0" style="flex:1;" />
              <span id="ccTimeLabel" style="font-size:11px;font-family:monospace;color:#cbd5e1;">00:00.0 / 00:00.0</span>
            </div>
            <div class="cc-prog-wrap"><div id="ccExportProg"></div></div>
            <div style="display:flex;gap:6px;width:100%;flex-wrap:wrap;">
              <select id="ccRatio" class="cc-in" style="width:auto;">
                <option value="9:16" selected>9:16 Reels / TikTok</option>
                <option value="16:9">16:9 YouTube</option>
                <option value="1:1">1:1 Vuông</option>
              </select>
              <select id="ccRes" class="cc-in" style="width:auto;">
                <option value="1080" selected>1080p Full HD</option>
                <option value="720">720p Nhẹ nhanh</option>
              </select>
              <button id="ccBtnExport" class="btn btn-primary btn-sm" style="margin-left:auto;">🎬 Xuất Video CapCut</button>
            </div>
          </div>

          <div class="cc-panel">
            <div class="cc-tabs">
              <button class="btn btn-primary btn-sm cc-tab-btn" data-tab="clip">✂️ Clip &amp; Speed</button>
              <button class="btn btn-sm cc-tab-btn" data-tab="text">💬 Chữ &amp; AI Phụ Đề</button>
              <button class="btn btn-sm cc-tab-btn" data-tab="fx">✨ Hiệu ứng &amp; LUT</button>
              <button class="btn btn-sm cc-tab-btn" data-tab="audio">🎵 Nhạc &amp; Beat</button>
            </div>

            <div class="cc-tab-pane active" data-pane="clip">
              <div id="ccClipInspector"></div>
            </div>

            <div class="cc-tab-pane" data-pane="text">
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button id="ccBtnAddCap" class="btn btn-sm">+ Thêm Chữ / Phụ Đề</button>
                <button id="ccBtnAiCap" class="btn btn-primary btn-sm" style="background:linear-gradient(135deg,#0ea5e9,#8b5cf6);">🎙️ AI Tạo Phụ Đề Tiếng Việt</button>
              </div>
              <div class="cc-grid2">
                <label>Kiểu chữ CapCut
                  <select id="ccCapStyle" class="cc-in">
                    <option value="karaoke">Karaoke Vàng Nổi</option>
                    <option value="tiktok">Chữ Nổi Viền Đen (TikTok)</option>
                    <option value="cinema">Phụ Đề Điện Ảnh</option>
                    <option value="neon">Neon Cyber</option>
                    <option value="news">Bản Tin TV</option>
                    <option value="pastel">Pastel Bo Góc</option>
                  </select>
                </label>
                <label>Vị trí
                  <select id="ccCapPos" class="cc-in">
                    <option value="bottom">Dưới cùng (Chuẩn)</option>
                    <option value="center">Giữa màn hình</option>
                    <option value="top">Phía trên</option>
                  </select>
                </label>
              </div>
              <div id="ccCapList" style="display:flex;flex-direction:column;gap:6px;max-height:200px;overflow:auto;"></div>
            </div>

            <div class="cc-tab-pane" data-pane="fx">
              <div class="cc-grid2">
                <label>Màu 3D LUT (449 LUTs)
                  <select id="ccLutSelect" class="cc-in">${lutOpts}</select>
                </label>
                <label>Cường độ LUT (<span id="ccLutIntVal">85</span>%)
                  <input id="ccLutInt" type="range" min="0" max="100" value="85" />
                </label>
                <label>Hiệu ứng Video Overlay
                  <select id="ccOverlay" class="cc-in">
                    <option value="none">Không dùng</option>
                    <option value="light-leak">Light Leak (Nắng film)</option>
                    <option value="film-burn">Film Burn (Cháy phim)</option>
                    <option value="dust">Bụi &amp; Xước Film cổ</option>
                    <option value="vhs-rec">Máy quay VHS / DV REC</option>
                    <option value="bokeh">Bokeh Ánh sáng bay</option>
                    <option value="rain">Mưa rơi điện ảnh</option>
                    <option value="beat-shake">Rung nhẹ theo nhịp Beat</option>
                  </select>
                </label>
                <label>Logo / Ảnh PIP góc
                  <button id="ccBtnPip" class="btn btn-sm" style="margin-top:2px;">🖼 Chọn Logo / PIP</button>
                </label>
                <label>Vị trí PIP
                  <select id="ccPipPos" class="cc-in">
                    <option value="tr">Góc Trên Phải</option>
                    <option value="tl">Góc Trên Trái</option>
                    <option value="br">Góc Dưới Phải</option>
                    <option value="bl">Góc Dưới Trái</option>
                    <option value="center">Giữa</option>
                  </select>
                </label>
                <label>Cỡ PIP (<span id="ccPipScaleVal">22</span>%)
                  <input id="ccPipScale" type="range" min="10" max="60" value="22" />
                </label>
              </div>
            </div>

            <div class="cc-tab-pane" data-pane="audio">
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button id="ccBtnBgm" class="btn btn-sm">🎵 Nạp nhạc MP3 / WAV</button>
                <button id="ccBtnBeatSync" class="btn btn-primary btn-sm">⚡ Tự Khớp Nhịp Beat</button>
              </div>
              <div id="ccBgmName" style="font-size:11px;color:#6ee7b7;">Chưa chọn file nhạc riêng.</div>
              <div class="cc-grid2">
                <label>Nhạc Synth có sẵn
                  <select id="ccBgmPreset" class="cc-in">
                    <option value="none">Không dùng</option>
                    <option value="chill">Chill Lo-fi Beat</option>
                    <option value="upbeat">Upbeat Reels (124 BPM)</option>
                    <option value="epic">Epic Cinema</option>
                  </select>
                </label>
                <label>Âm lượng gốc (<span id="ccOrigVolVal">85</span>%)
                  <input id="ccOrigVol" type="range" min="0" max="100" value="85" />
                </label>
                <label>Âm lượng nhạc nền (<span id="ccBgmVolVal">55</span>%)
                  <input id="ccBgmVol" type="range" min="0" max="100" value="55" />
                </label>
                <label style="flex-direction:row;align-items:center;gap:6px;margin-top:14px;">
                  <input id="ccFadeOut" type="checkbox" checked /> Nhỏ dần cuối video (Fade Out)
                </label>
              </div>
            </div>
          </div>
        </div>

        <div id="ccTimelineStrip" class="cc-timeline-strip"></div>
      </div>
    `;
    document.body.appendChild(modalEl);

    canvas = modalEl.querySelector("#ccCanvas");
    ctx = canvas.getContext("2d");

    // Wire events
    modalEl.querySelector("#ccBtnClose").onclick = () => { stopPlayback(); modalEl.classList.remove("visible"); };
    modalEl.querySelector("#ccBtnAddMedia").onclick = () => modalEl.querySelector("#ccMediaInput").click();
    modalEl.querySelector("#ccMediaInput").onchange = (e) => { addFiles(e.target.files); e.target.value = ""; };
    modalEl.querySelector("#ccBtnImportStudio").onclick = importFromMainStudio;
    modalEl.querySelector("#ccBtnPlay").onclick = () => (isPlaying ? stopPlayback() : startPlayback());
    modalEl.querySelector("#ccBtnExport").onclick = exportTimelineVideo;
    modalEl.querySelector("#ccScrub").oninput = (e) => {
      stopPlayback();
      playhead = Number(e.target.value) || 0;
      syncVideoTimeForPlayhead(playhead, false);
      renderFrameAt(playhead);
      updatePlayheadUI();
    };
    modalEl.querySelector("#ccRatio").onchange = (e) => { proj.ratio = e.target.value; renderFrameAt(playhead); };
    modalEl.querySelector("#ccRes").onchange = (e) => { proj.res = e.target.value; renderFrameAt(playhead); };

    // Tabs
    modalEl.querySelectorAll(".cc-tab-btn").forEach((btn) => {
      btn.onclick = () => {
        const t = btn.dataset.tab;
        modalEl.querySelectorAll(".cc-tab-btn").forEach((b) => b.classList.toggle("btn-primary", b === btn));
        modalEl.querySelectorAll(".cc-tab-pane").forEach((p) => p.classList.toggle("active", p.dataset.pane === t));
      };
    });

    // Captions
    modalEl.querySelector("#ccBtnAddCap").onclick = () => {
      const style = modalEl.querySelector("#ccCapStyle").value;
      const pos = modalEl.querySelector("#ccCapPos").value;
      captions.push({
        id: "cap_" + Date.now(),
        start: +playhead.toFixed(1),
        end: +(playhead + 2.5).toFixed(1),
        text: "NDL Studio PRO ✨",
        style,
        pos,
        size: 42,
      });
      renderCaptionsList();
      renderFrameAt(playhead);
    };
    modalEl.querySelector("#ccBtnAiCap").onclick = runAiAutoCaptions;
    modalEl.querySelector("#ccCapStyle").onchange = (e) => {
      captions.forEach((c) => { c.style = e.target.value; });
      renderFrameAt(playhead);
    };
    modalEl.querySelector("#ccCapPos").onchange = (e) => {
      captions.forEach((c) => { c.pos = e.target.value; });
      renderFrameAt(playhead);
    };

    // FX & LUT
    modalEl.querySelector("#ccLutSelect").onchange = (e) => { proj.lutId = e.target.value; syncLutSelection(); renderFrameAt(playhead); };
    modalEl.querySelector("#ccLutInt").oninput = (e) => {
      proj.lutIntensity = Number(e.target.value);
      modalEl.querySelector("#ccLutIntVal").textContent = proj.lutIntensity;
      renderFrameAt(playhead);
    };
    modalEl.querySelector("#ccOverlay").onchange = (e) => { proj.overlay = e.target.value; renderFrameAt(playhead); };
    modalEl.querySelector("#ccBtnPip").onclick = () => modalEl.querySelector("#ccPipInput").click();
    modalEl.querySelector("#ccPipInput").onchange = (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const img = new Image();
      img.onload = () => { proj.pipImg = img; renderFrameAt(playhead); toastFn("Đã gắn Logo/PIP!"); };
      img.src = URL.createObjectURL(f);
      e.target.value = "";
    };
    modalEl.querySelector("#ccPipPos").onchange = (e) => { proj.pipPos = e.target.value; renderFrameAt(playhead); };
    modalEl.querySelector("#ccPipScale").oninput = (e) => {
      proj.pipScale = Number(e.target.value);
      modalEl.querySelector("#ccPipScaleVal").textContent = proj.pipScale;
      renderFrameAt(playhead);
    };

    // Audio & BGM
    modalEl.querySelector("#ccBtnBgm").onclick = () => modalEl.querySelector("#ccBgmInput").click();
    modalEl.querySelector("#ccBgmInput").onchange = async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      proj.bgmName = f.name;
      proj.bgmUrl = URL.createObjectURL(f);
      if (!bgmAudioEl) bgmAudioEl = new Audio();
      bgmAudioEl.src = proj.bgmUrl;
      bgmAudioEl.loop = true;
      modalEl.querySelector("#ccBgmName").textContent = `🎵 Đã nạp: ${f.name}`;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        const ac = new AC();
        proj.bgmBuffer = await ac.decodeAudioData(await f.arrayBuffer());
        ac.close().catch(() => {});
        toastFn(`🎵 Đã nạp nhạc nền ${f.name} — sẵn sàng Khớp Nhịp Beat!`);
      } catch (_) {
        toastFn("Đã nạp nhạc nền!");
      }
      e.target.value = "";
    };
    modalEl.querySelector("#ccBtnBeatSync").onclick = runBeatSync;
    modalEl.querySelector("#ccBgmPreset").onchange = (e) => { proj.bgmPreset = e.target.value; };
    modalEl.querySelector("#ccOrigVol").oninput = (e) => {
      proj.origVol = Number(e.target.value);
      modalEl.querySelector("#ccOrigVolVal").textContent = proj.origVol;
    };
    modalEl.querySelector("#ccBgmVol").oninput = (e) => {
      proj.bgmVol = Number(e.target.value);
      modalEl.querySelector("#ccBgmVolVal").textContent = proj.bgmVol;
      if (bgmAudioEl) bgmAudioEl.volume = clamp(proj.bgmVol / 100);
    };
    modalEl.querySelector("#ccFadeOut").onchange = (e) => { proj.bgmFadeOut = e.target.checked; };

    renderTimeline();
    renderInspector();
    renderCaptionsList();
    renderFrameAt(0);
    return modalEl;
  }

  function init(opts = {}) {
    if (opts.showToast) toastFn = opts.showToast;
    if (opts.saveBlob) saveBlobFn = opts.saveBlob;
    if (opts.getStudioContext) getStudioContextFn = opts.getStudioContext;
  }

  function open(autoImport = false) {
    buildModalDOM();
    modalEl.classList.add("visible");
    if (autoImport && clips.length === 0) importFromMainStudio();
    renderFrameAt(playhead);
  }

  return { init, open };
})();
