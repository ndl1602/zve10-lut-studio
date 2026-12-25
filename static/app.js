/**
 * ZV-E10 Studio Pro — Complete Photo, Video, AI & 3D LUT Controller
 */

(() => {
  const DEFAULT_STATE = {
    profile: "none",
    lut: "none",
    lutIntensity: 100,
    exposure: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    whites: 0,
    blacks: 0,
    temp: 0,
    tint: 0,
    vibrance: 0,
    saturation: 0,
    dehaze: 0,
    clarity: 0,
    sharpen: 0,
    denoise: 0,
    fade: 0,
    grain: 0,
    vignette: 0,
    toneCurve: "linear",
    splitShadowHue: 210,
    splitShadowAmt: 0,
    splitMidHue: 32,
    splitMidAmt: 0,
    splitHighHue: 38,
    splitHighAmt: 0,
    sonySkinFix: false,
    calRedHue: 0,
    calBlueSat: 0,
    ortonGlow: 0,
    hsl: {
      red: { h: 0, s: 0, l: 0 },
      orange: { h: 0, s: 0, l: 0 },
      yellow: { h: 0, s: 0, l: 0 },
      green: { h: 0, s: 0, l: 0 },
      aqua: { h: 0, s: 0, l: 0 },
      blue: { h: 0, s: 0, l: 0 },
    },
    crop: "original",
    rotation: 0,
    straighten: 0,
    perspV: 0,
    perspH: 0,
    lensDistort: 0,
    flipH: false,
    flipV: false,
    masks: [],
    kit1650Fix: false,
    bokehAmt: 0,
    bokehRadius: 36,
    bokehX: 0.5,
    bokehY: 0.42,
    bokehLight: 35,
    mist: 0,
    halation: 0,
    skinSmooth: 0,
    skinBright: 0,
    skinRosy: 0,
    faceLight: 0,
    eyeSparkle: 0,
    caFix: 0,
    radialExp: 0,
    skyExp: 0,
    skyTemp: 0,
    curves: null,
  };

  function cloneDefaultState() {
    const s = JSON.parse(JSON.stringify(DEFAULT_STATE));
    s.curves = window.ToneCurveWidget.defaultCurves();
    return s;
  }

  let state = cloneDefaultState();
  let activeHslBand = "orange";
  let mode = "photo"; // "photo" | "video"
  let activeCategory = "all";
  let activeLrTheme = "all";
  let lutSearchQuery = "";
  let splitEnabled = false;
  let splitPos = 0.5;
  let showOriginal = false;
  let clippingWarn = false;
  let dualCompare = false;
  let compareLutId = "none";
  let filterPickedOnly = false;
  let zoomLevel = 1.0;

  // Undo / Redo History
  let history = [JSON.stringify(DEFAULT_STATE)];
  let historyIdx = 0;

  // Photo collection
  let photos = [];
  let activePhotoIdx = -1;

  // Video & Live Camera state
  let currentVideoName = "";
  let videoRafId = null;
  let videoAudioCtx = null;
  let videoMediaSource = null;
  let videoAudioDest = null;
  let activeRecorder = null;
  let cancelExportFlag = false;

  let camStream = null;
  let camFacing = "environment"; // "environment" (rear) | "user" (front selfie)
  let camSubMode = "photo"; // "photo" | "video"
  let camTargetRes = "1080p"; // "4k" | "1080p" | "720p"
  let camTargetFps = 30; // 24 | 30 | 60
  let camActualFps = 30;
  let camMirror = false;
  let camPoseId = "none";
  let camPoseFlipped = false;
  let camTimerOn = false;
  let camRecorder = null;
  let camRecChunks = [];
  let camRecStartMs = 0;
  let camRecTimerId = null;

  // AI analysis cache
  let lastAiStats = null;

  // Custom .cube LUTs + Favorites + Presets
  let customLuts = [];
  let favorites = new Set(JSON.parse(localStorage.getItem("zve10_favs") || "[]"));
  let presets = JSON.parse(localStorage.getItem("zve10_presets") || "[]");
  let serverInfo = null;

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  const mainCanvas = $("mainCanvas");
  const canvasWrap = $("canvasWrap");
  const dropzone = $("dropzone");
  const floatingBar = $("floatingBar");
  const videoBar = $("videoBar");
  const sourceVideo = $("sourceVideo");
  const splitLine = $("splitLine");
  const tagBefore = $("tagBefore");
  const tagAfter = $("tagAfter");
  const filmstrip = $("filmstrip");
  const exifPill = $("exifPill");
  const lutGrid = $("lutGrid");
  const lutDesc = $("lutDesc");
  const profileGrid = $("profileGrid");
  const profileHint = $("profileHint");
  const histCanvas = $("histCanvas");

  const renderer = new window.WebGLStudio.Renderer(mainCanvas);

  // Offscreen mini-renderer for ultra-fast single-pass LUT preview thumbnails
  const thumbCanvas = document.createElement("canvas");
  thumbCanvas.width = 128;
  thumbCanvas.height = 80;
  const thumbRenderer = new window.WebGLStudio.Renderer(thumbCanvas);
  let thumbSourceReady = false;

  // --- Toast & Loading ---
  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
  }

  function setLoading(show, text = "Đang xử lý...", progress = null) {
    $("loadingText").textContent = text;
    $("loadingOverlay").classList.toggle("visible", show);
    const pw = $("progressWrap");
    if (progress !== null) {
      pw.classList.add("visible");
      $("progressFill").style.width = `${Math.round(progress * 100)}%`;
    } else {
      pw.classList.remove("visible");
    }
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "00:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function isRawFilename(name) {
    return /\.(arw|dng|cr2|cr3|nef|raf|orf|rw2)$/i.test(name || "");
  }

  function isVideoFile(file) {
    return (file.type && file.type.startsWith("video/")) || /\.(mp4|mov|webm|m4v|mkv)$/i.test(file.name || "");
  }

  // --- Undo / Redo ---
  function pushHistory() {
    const snap = JSON.stringify(state);
    if (history[historyIdx] === snap) return;
    history = history.slice(0, historyIdx + 1);
    history.push(snap);
    if (history.length > 45) history.shift();
    historyIdx = history.length - 1;
    updateUndoRedoButtons();
  }

  function updateUndoRedoButtons() {
    $("btnUndo").disabled = historyIdx <= 0;
    $("btnRedo").disabled = historyIdx >= history.length - 1;
  }

  function applyStateSnapshot(snapStr) {
    const parsed = JSON.parse(snapStr);
    state = {
      ...cloneDefaultState(),
      ...parsed,
      hsl: { ...cloneDefaultState().hsl, ...(parsed.hsl || {}) },
      curves: parsed.curves || window.ToneCurveWidget.defaultCurves(),
    };
    renderer.setProfileLUT(getActiveProfileLUT());
    renderer.setCreativeLUT(getActiveCreativeLUT());
    syncCurveTexture();
    syncSlidersFromState();
    renderProfiles();
    renderLutGrid();
    renderNow();
    updateUndoRedoButtons();
  }

  $("btnUndo").onclick = () => {
    if (historyIdx > 0) {
      historyIdx--;
      applyStateSnapshot(history[historyIdx]);
    }
  };
  $("btnRedo").onclick = () => {
    if (historyIdx < history.length - 1) {
      historyIdx++;
      applyStateSnapshot(history[historyIdx]);
    }
  };

  // --- Active LUT Lookups ---
  function getActiveProfileLUT() {
    return window.LUTEngine.getProfileLUT(state.profile);
  }

  function getLutDataById(lutId) {
    if (!lutId || lutId === "none") return window.LUTEngine.IDENTITY_LUT;
    if (lutId.startsWith("custom:")) {
      const found = customLuts.find((c) => c.id === lutId);
      return found ? found.lutData : window.LUTEngine.IDENTITY_LUT;
    }
    return window.LUTEngine.getBuiltinLUT(lutId);
  }

  function getLutNameById(lutId) {
    if (!lutId || lutId === "none") return "Ảnh Gốc";
    const found =
      window.LUTEngine.BUILTIN_LUTS.find((l) => l.id === lutId) ||
      customLuts.find((c) => c.id === lutId);
    return found ? found.name : "Custom LUT";
  }

  function getActiveCreativeLUT() {
    return getLutDataById(state.lut);
  }

  // --- High-Speed rAF Coalesced Render Pipeline & Debounced Histogram (60-120fps) ---
  let renderRafPending = false;
  let pendingTimeSeed = 0;
  let histTimer = null;

  function getInteractiveProxyLimit() {
    if (window.NDL_TIER === "lite") return 1080;
    return window.innerWidth <= 980 ? 1600 : 2048;
  }

  function updateCameraHud() {
    if (mode !== "camera") return;
    const evStr = (state.exposure > 0 ? "+" : "") + Number(state.exposure || 0).toFixed(1);
    if ($("hudEv")) $("hudEv").textContent = evStr;
    if ($("val-camEv")) $("val-camEv").textContent = evStr;
    if ($("sl-camEv")) {
      $("sl-camEv").value = Math.max(-2, Math.min(2, Number(state.exposure || 0)));
      paintSliderTrack($("sl-camEv"));
    }
    let activeName = "";
    if (!state.lut || state.lut === "none") {
      if ($("hudLut")) $("hudLut").textContent = "REC.709";
    } else {
      const found =
        window.LUTEngine.BUILTIN_LUTS.find((l) => l.id === state.lut) ||
        customLuts.find((c) => c.id === state.lut);
      activeName = found ? found.name : "CUSTOM";
      if ($("hudLut")) $("hudLut").textContent = activeName;
    }
    if ($("camLookName")) {
      $("camLookName").textContent = activeName || "449 LUTs";
    }
    if ($("hudFps")) {
      $("hudFps").textContent = String(camActualFps || camTargetFps || 30);
    }
    if ($("hudRes")) {
      const vw = sourceVideo.videoWidth || 0;
      const vh = sourceVideo.videoHeight || 0;
      const maxD = Math.max(vw, vh);
      const minD = Math.min(vw, vh);
      if (maxD >= 3200 || minD >= 2000) $("hudRes").textContent = "4K";
      else if (maxD >= 1800 || minD >= 1000) $("hudRes").textContent = "1080P";
      else if (minD > 0) $("hudRes").textContent = `${minD}P`;
      else $("hudRes").textContent = camTargetRes.toUpperCase();
    }
  }

  function flushRenderNow(timeSeed = 0) {
    if (!renderer.hasImage) return;
    renderer.render(state, {
      splitEnabled,
      splitPos,
      showOriginal,
      clippingWarn: mode !== "camera" && clippingWarn,
      dualCompare: mode !== "camera" && dualCompare,
      compareLutActive: compareLutId !== "none",
      time: timeSeed,
    });
    if (mode === "camera") updateCameraHud();

    // Debounce histogram readback so slider dragging stays locked at 120fps with zero layout reflow!
    if (window.innerWidth > 980) {
      clearTimeout(histTimer);
      histTimer = setTimeout(() => {
        if (renderer.hasImage && mode !== "camera") drawHistogram();
      }, 150);
    }
  }

  // Zero-DOM-reflow fast path for 60fps Video Playback & Live Camera Recording!
  function renderVideoFrameFast(timeSeed = 0) {
    if (!renderer.hasImage) return;
    renderer.render(state, {
      splitEnabled: mode !== "camera" && splitEnabled,
      splitPos,
      showOriginal: mode !== "camera" && showOriginal,
      clippingWarn: false,
      dualCompare: mode !== "camera" && dualCompare,
      compareLutActive: compareLutId !== "none",
      time: timeSeed,
    });
  }

  function renderNow(timeSeed = 0) {
    if (!renderer.hasImage) return;
    if (mode === "video" || mode === "camera") {
      flushRenderNow(timeSeed);
      return;
    }
    pendingTimeSeed = timeSeed;
    if (renderRafPending) return;
    renderRafPending = true;
    requestAnimationFrame(() => {
      renderRafPending = false;
      flushRenderNow(pendingTimeSeed);
    });
  }

  function applyCanvasTransformVisual() {
    const rot = state.rotation % 360;
    const parts = [];
    if (zoomLevel !== 1.0) parts.push(`scale(${zoomLevel})`);
    if (mode === "camera" && camMirror) parts.push("scaleX(-1)");
    if (rot) parts.push(`rotate(${rot}deg)`);
    mainCanvas.style.transform = parts.join(" ");
  }

  // --- Zoom Controls ---
  function updateZoomUI() {
    $("btnZoomFit").textContent = `${Math.round(zoomLevel * 100)}%`;
    applyCanvasTransformVisual();
  }
  $("btnZoomIn").onclick = () => { zoomLevel = Math.min(3.0, +(zoomLevel + 0.25).toFixed(2)); updateZoomUI(); };
  $("btnZoomOut").onclick = () => { zoomLevel = Math.max(0.5, +(zoomLevel - 0.25).toFixed(2)); updateZoomUI(); };
  $("btnZoomFit").onclick = () => { zoomLevel = 1.0; updateZoomUI(); };

  // --- RGB Histogram ---
  const histOff = document.createElement("canvas");
  histOff.width = 128;
  histOff.height = 80;
  const histOffCtx = histOff.getContext("2d", { willReadFrequently: true });

  function drawHistogram() {
    if (!renderer.hasImage) return;
    histOffCtx.drawImage(mainCanvas, 0, 0, histOff.width, histOff.height);
    const imgData = histOffCtx.getImageData(0, 0, histOff.width, histOff.height).data;
    const rBins = new Uint32Array(64);
    const gBins = new Uint32Array(64);
    const bBins = new Uint32Array(64);
    let maxV = 1;

    for (let i = 0; i < imgData.length; i += 4) {
      rBins[imgData[i] >> 2]++;
      gBins[imgData[i + 1] >> 2]++;
      bBins[imgData[i + 2] >> 2]++;
    }
    for (let i = 1; i < 63; i++) {
      if (rBins[i] > maxV) maxV = rBins[i];
      if (gBins[i] > maxV) maxV = gBins[i];
      if (bBins[i] > maxV) maxV = bBins[i];
    }

    const ctx = histCanvas.getContext("2d");
    const W = histCanvas.width, H = histCanvas.height;
    ctx.clearRect(0, 0, W, H);

    ctx.strokeStyle = "rgba(255,255,255,0.06)";
    ctx.lineWidth = 1;
    for (let x = 1; x < 4; x++) {
      ctx.beginPath();
      ctx.moveTo((W * x) / 4, 0);
      ctx.lineTo((W * x) / 4, H);
      ctx.stroke();
    }

    const drawChannel = (bins, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let i = 0; i < 64; i++) {
        const x = (i / 63) * W;
        const y = H - Math.min(1, bins[i] / maxV) * (H - 4);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.fill();
    };

    ctx.globalCompositeOperation = "lighter";
    drawChannel(rBins, "rgba(239, 68, 68, 0.55)");
    drawChannel(gBins, "rgba(34, 197, 94, 0.55)");
    drawChannel(bBins, "rgba(59, 130, 246, 0.55)");
    ctx.globalCompositeOperation = "source-over";
  }

  // --- AI Studio Analysis & Smart Actions ---
  function runAiAnalysisOnCurrentMedia() {
    const src = mode === "video" ? sourceVideo : photos[activePhotoIdx]?.img;
    if (!src) return;
    lastAiStats = window.AIStudio.analyzeSource(src);
    if (!lastAiStats) return;

    const box = $("aiAnalysisBox");
    box.style.display = "block";
    $("aiTags").innerHTML = lastAiStats.tags.map((t) => `<span class="ai-tag">${t}</span>`).join("");

    const recWrap = $("aiRecLuts");
    recWrap.innerHTML = "";
    for (const lutId of lastAiStats.recommendedLuts) {
      const lutObj = window.LUTEngine.BUILTIN_LUTS.find((l) => l.id === lutId);
      if (!lutObj) continue;
      const chip = document.createElement("button");
      chip.className = "ai-rec-chip";
      chip.textContent = lutObj.name;
      chip.onclick = () => {
        state.lut = lutObj.id;
        state.lutIntensity = 88;
        renderer.setCreativeLUT(getActiveCreativeLUT());
        syncSlidersFromState();
        renderLutGrid();
        renderNow();
        pushHistory();
        showToast(`AI đã áp LUT: ${lutObj.name}`);
      };
      recWrap.appendChild(chip);
    }
  }

  function applyAiGradePatch(patch) {
    if (!patch) return;
    const clean = { ...patch };
    const devFix = clean.deviceFix;
    delete clean.deviceFix;
    Object.assign(state, clean);
    if (devFix && devFix !== "none" && window.LightroomPack) {
      window.LightroomPack.applyDeviceToolkitToState(devFix, state);
    }
    renderer.setProfileLUT(getActiveProfileLUT());
    renderer.setCreativeLUT(getActiveCreativeLUT());
    syncSlidersFromState();
    renderProfiles();
    renderLutGrid();
    renderNow();
    pushHistory();
  }

  function renderAiMasterCard(result, activeIdx = 0) {
    const card = $("aiMasterCard");
    if (!card || !result) return;
    card.style.display = "block";
    if ($("aiMasterBadge")) {
      $("aiMasterBadge").textContent = result.aiPowered
        ? (result.vision ? `👁 ${result.model}` : `🤖 ${result.model}`)
        : "⚡ AI 449-LUT";
    }
    if ($("aiMasterScene")) $("aiMasterScene").textContent = result.scene || "";
    if ($("aiMasterReason")) $("aiMasterReason").textContent = result.reason || "";
    const wrap = $("aiMasterVariants");
    if (!wrap) return;
    wrap.innerHTML = "";
    (result.variants || []).forEach((v, idx) => {
      const btn = document.createElement("button");
      btn.className = "ai-variant-btn" + (idx === activeIdx ? " active" : "");
      btn.innerHTML = `<div class="ai-variant-title"><span>${v.label}</span><span style="color:#6ee7b7;">${v.lutIntensity || 80}%</span></div><div class="ai-variant-sub">🎨 ${v.lutName || v.lut}${v.note ? " · " + v.note : ""}</div>`;
      btn.onclick = () => {
        applyAiGradePatch(v.patch);
        wrap.querySelectorAll(".ai-variant-btn").forEach((b, i) => b.classList.toggle("active", i === idx));
        showToast(`✨ Đã chuyển sang: ${v.label} (${v.lutName || v.lut})`);
      };
      wrap.appendChild(btn);
    });
  }

  let aiAutoRunSeq = 0;
  async function triggerAiAutoEnhance() {
    if (!renderer.hasImage) {
      showToast("Hãy mở ảnh hoặc video trước khi dùng AI Auto!");
      return;
    }
    const seq = ++aiAutoRunSeq;
    runAiAnalysisOnCurrentMedia();
    const src = mode === "video" ? sourceVideo : (photos[activePhotoIdx]?.img || mainCanvas);
    const camHint = $("expModel")?.value || $("exifPill")?.textContent || "auto";

    // Step 1 (0ms): Instant On-Device 449-LUT Auto-Master (zero waiting!)
    const instant = window.AIStudio.buildAutoMaster(lastAiStats, window.LUTEngine.BUILTIN_LUTS, "", camHint);
    applyAiGradePatch(instant.patch);
    renderAiMasterCard({ ...instant, aiPowered: false, model: "Đang quét Vision AI..." }, 0);
    if ($("aiMasterBadge")) $("aiMasterBadge").textContent = "⏳ Đang quét Vision AI...";
    showToast("✨ AI đã chọn LUT & cân sáng tức thì — đang tinh chỉnh bằng Vision AI...");

    // Step 2 (~1.5s): Upgrade via Frontier Multimodal Vision AI seeing the actual photo pixels!
    try {
      const cloud = await window.AIStudio.requestCloudAiGrade(
        "",
        lastAiStats,
        window.LUTEngine.BUILTIN_LUTS,
        { source: src, cameraHint: camHint }
      );
      if (seq !== aiAutoRunSeq) return;
      applyAiGradePatch(cloud.patch);
      renderAiMasterCard(cloud, 0);
      showToast(cloud.aiPowered ? `👁 ${cloud.model}: ${cloud.reason}` : `✨ ${cloud.reason}`);
    } catch (_) {
      if (seq === aiAutoRunSeq) renderAiMasterCard({ ...instant, aiPowered: false }, 0);
    }
  }

  $("btnAiAuto").onclick = triggerAiAutoEnhance;
  $("btnAiTop").onclick = triggerAiAutoEnhance;

  if ($("btnGeminiKey")) {
    const syncGemBtn = () => {
      const has = !!localStorage.getItem("ndl_gemini_key");
      $("btnGeminiKey").style.borderColor = has ? "rgba(16,185,129,0.65)" : "";
      $("btnGeminiKey").style.color = has ? "#6ee7b7" : "";
      $("btnGeminiKey").textContent = has ? "🔑 Gemini ✓" : "🔑 Gemini";
    };
    syncGemBtn();
    $("btnGeminiKey").onclick = () => {
      const cur = localStorage.getItem("ndl_gemini_key") || "";
      const val = prompt(
        "Nhập Google Gemini API Key (tùy chọn) để nâng cấp lên Gemini Helium Vision.\nĐể trống rồi bấm OK để dùng Cloudflare Vision AI miễn phí mặc định:",
        cur
      );
      if (val === null) return;
      if (val.trim()) {
        localStorage.setItem("ndl_gemini_key", val.trim());
        showToast("🔑 Đã lưu Gemini Key — AI sẽ dùng Google Gemini Helium Vision!");
      } else {
        localStorage.removeItem("ndl_gemini_key");
        showToast("Đã chuyển về Cloudflare Vision AI miễn phí mặc định.");
      }
      syncGemBtn();
    };
  }

  document.querySelectorAll("[data-aimode]").forEach((btn) => {
    btn.onclick = () => {
      if (!renderer.hasImage) {
        showToast("Hãy mở ảnh hoặc video trước!");
        return;
      }
      const modeKey = btn.dataset.aimode;
      const cfg = window.AIStudio.AI_PRESET_MODES[modeKey];
      if (!cfg) return;
      if (!lastAiStats) runAiAnalysisOnCurrentMedia();
      const patch = cfg.apply(lastAiStats);
      Object.assign(state, patch);
      renderer.setProfileLUT(getActiveProfileLUT());
      renderer.setCreativeLUT(getActiveCreativeLUT());
      syncSlidersFromState();
      renderProfiles();
      renderLutGrid();
      renderNow();
      pushHistory();
      showToast(`✨ Đã áp dụng: ${cfg.label}`);
    };
  });

  // --- Sony Picture Profiles UI ---
  function renderProfiles() {
    profileGrid.innerHTML = "";
    for (const p of window.LUTEngine.SONY_PROFILES) {
      const btn = document.createElement("button");
      btn.className = "profile-btn" + (state.profile === p.id ? " active" : "");
      btn.textContent = p.short;
      btn.title = p.name;
      btn.onclick = () => {
        state.profile = p.id;
        renderer.setProfileLUT(getActiveProfileLUT());
        thumbRenderer.setProfileLUT(getActiveProfileLUT());
        renderProfiles();
        renderNow();
        pushHistory();
        if (thumbSourceReady) renderLutGrid();
      };
      profileGrid.appendChild(btn);
    }
    const cur = window.LUTEngine.SONY_PROFILES.find((p) => p.id === state.profile);
    profileHint.textContent = cur ? cur.desc : "";
  }

  // --- Lazy + Cached LUT Thumbnail Engine (0ms UI Freeze even with 150 LUTs!) ---
  let thumbGenId = 0;
  const thumbCache = new Map();
  let thumbQueue = [];
  let thumbPumpActive = false;
  let thumbObserver = null;

  function updateThumbSource(mediaEl) {
    const w = mediaEl.naturalWidth || mediaEl.videoWidth || mediaEl.width;
    const h = mediaEl.naturalHeight || mediaEl.videoHeight || mediaEl.height;
    if (!w || !h) return;
    const mini = document.createElement("canvas");
    mini.width = 128;
    mini.height = 80;
    const mctx = mini.getContext("2d");
    const scale = Math.max(128 / w, 80 / h);
    const dw = w * scale;
    const dh = h * scale;
    mctx.drawImage(mediaEl, (128 - dw) / 2, (80 - dh) / 2, dw, dh);
    thumbRenderer.setImage(mini);
    thumbSourceReady = true;
    thumbGenId++;
    thumbCache.clear();
  }

  function getThumbDataUrlForLut(lutId, lutObj) {
    if (!thumbSourceReady) return null;
    const key = `${thumbGenId}:${state.profile}:${lutId}`;
    if (thumbCache.has(key)) return thumbCache.get(key);
    thumbRenderer.setProfileLUT(getActiveProfileLUT());
    thumbRenderer.setCreativeLUT(lutObj);
    // Single-pass turbo thumbnail render (skips Pass 1 completely!)
    thumbRenderer.render({
      ...DEFAULT_STATE,
      profile: state.profile,
      lut: "preview",
      lutIntensity: 100,
    }, { skipSpatial: true });
    const url = thumbCanvas.toDataURL("image/jpeg", 0.58);
    thumbCache.set(key, url);
    return url;
  }

  function pumpThumbQueue() {
    if (thumbPumpActive) return;
    thumbPumpActive = true;
    const step = () => {
      if (!thumbQueue.length) {
        thumbPumpActive = false;
        return;
      }
      // Render 6 visible turbo thumbnails per frame -> instant smooth scrolling!
      let budget = 6;
      while (budget-- > 0 && thumbQueue.length) {
        const job = thumbQueue.shift();
        if (!job.imgEl.isConnected) continue;
        const lutData =
          job.item.id === "none"
            ? window.LUTEngine.IDENTITY_LUT
            : job.item.isCustom
            ? customLuts.find((c) => c.id === job.item.id)?.lutData || window.LUTEngine.IDENTITY_LUT
            : window.LUTEngine.getBuiltinLUT(job.item.id);
        const url = getThumbDataUrlForLut(job.item.id, lutData);
        if (url) {
          job.imgEl.src = url;
          job.imgEl.style.opacity = "1";
        }
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function renderLutGrid() {
    thumbQueue = [];
    if (thumbObserver) thumbObserver.disconnect();
    lutGrid.innerHTML = "";
    const items = [
      {
        id: "none",
        name: "Gốc (Không LUT)",
        category: "all",
        badge: "Orig",
        accent: ["#272c38", "#161922"],
        desc: "Giữ màu gốc từ máy ảnh.",
      },
      ...window.LUTEngine.BUILTIN_LUTS,
      ...customLuts.map((c) => ({
        id: c.id,
        filename: c.filename,
        name: c.name,
        category: "custom",
        badge: ".cube",
        accent: ["#3b82f6", "#1e3a8a"],
        desc: `File 3D LUT tùy chỉnh: ${c.filename}`,
        isCustom: true,
      })),
    ];

    const q = lutSearchQuery.trim().toLowerCase();
    const recSet = new Set(lastAiStats?.recommendedLuts || []);
    const sceneType = lastAiStats?.sceneType || null;
    const purposeMeta = window.LUTEngine.PURPOSE_META || {};

    let filtered = items.filter((it) => {
      if (q) {
        const pLabel = purposeMeta[it.bestFor]?.label || "";
        const hay = `${it.name} ${it.badge || ""} ${it.lrGroup || ""} ${it.desc || ""} ${pLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (it.id === "none") return activeCategory === "all" && !q;
      if (activeCategory === "all") return true;
      if (activeCategory === "fav") return favorites.has(it.id);
      if (activeCategory === "lightroom") {
        if (!it.isLightroomPack) return false;
        return activeLrTheme === "all" || it.lrTheme === activeLrTheme;
      }
      if (activeCategory === "portrait") return it.category === "portrait" || it.bestFor === "portrait";
      if (activeCategory === "match") {
        if (!lastAiStats) return it.bestFor === "portrait";
        return recSet.has(it.id) || it.bestFor === sceneType;
      }
      return it.category === activeCategory;
    });

    if (activeCategory === "match" && lastAiStats) {
      filtered.sort((a, b) => (recSet.has(b.id) ? 1 : 0) - (recSet.has(a.id) ? 1 : 0));
    }

    if (!filtered.length) {
      lutGrid.innerHTML = `<div style="grid-column:1/-1; padding:16px; text-align:center; color:var(--text-2); font-size:12px;">
        Không tìm thấy LUT phù hợp.
      </div>`;
      return;
    }

    const pendingMap = new WeakMap();
    if (thumbSourceReady && "IntersectionObserver" in window) {
      const scrollRoot = document.querySelector("#panelLuts .panel-scroll") || null;
      thumbObserver = new IntersectionObserver(
        (entries) => {
          for (const en of entries) {
            if (!en.isIntersecting) continue;
            const job = pendingMap.get(en.target);
            if (job) {
              thumbObserver.unobserve(en.target);
              thumbQueue.push(job);
            }
          }
          if (thumbQueue.length) pumpThumbQueue();
        },
        { root: scrollRoot, rootMargin: "120px" }
      );
    }

    const frag = document.createDocumentFragment();
    for (const item of filtered) {
      const card = document.createElement("div");
      card.className = "lut-card" + (state.lut === item.id ? " active" : "");

      const thumbWrap = document.createElement("div");
      thumbWrap.className = "lut-thumb";
      thumbWrap.style.background = `linear-gradient(135deg, ${item.accent[0]}, ${item.accent[1]})`;

      if (thumbSourceReady) {
        const key = `${thumbGenId}:${state.profile}:${item.id}`;
        const imgEl = document.createElement("img");
        imgEl.className = "lut-thumb";
        imgEl.alt = item.name;
        if (thumbCache.has(key)) {
          imgEl.src = thumbCache.get(key);
        } else {
          imgEl.style.opacity = "0";
          imgEl.style.transition = "opacity 0.16s ease";
          if (thumbObserver) {
            pendingMap.set(card, { item, imgEl });
            thumbObserver.observe(card);
          } else {
            thumbQueue.push({ item, imgEl });
          }
        }
        thumbWrap.appendChild(imgEl);
      }
      card.appendChild(thumbWrap);

      const badge = document.createElement("span");
      badge.className = "lut-badge";
      badge.textContent = item.badge;
      card.appendChild(badge);

      if (item.id !== "none") {
        const favBtn = document.createElement("button");
        favBtn.className = "lut-fav" + (favorites.has(item.id) ? " is-fav" : "");
        favBtn.textContent = favorites.has(item.id) ? "★" : "☆";
        favBtn.onclick = (e) => {
          e.stopPropagation();
          if (favorites.has(item.id)) favorites.delete(item.id);
          else favorites.add(item.id);
          localStorage.setItem("zve10_favs", JSON.stringify([...favorites]));
          pushCloudState();
          renderLutGrid();
        };
        card.appendChild(favBtn);
      }

      if (item.isCustom) {
        const delBtn = document.createElement("button");
        delBtn.className = "lut-del";
        delBtn.textContent = "×";
        delBtn.onclick = async (e) => {
          e.stopPropagation();
          if (!confirm(`Xóa LUT "${item.name}"?`)) return;
          if (isLocalhostEnv()) {
            try { await fetch(`/api/luts/${encodeURIComponent(item.filename)}`, { method: "DELETE" }); } catch (_) {}
          }
          try { await fetch(window.ndlCloudApi(`/api/sync/cube?name=${encodeURIComponent(item.filename)}`), { method: "DELETE" }); } catch (_) {}
          removeLocalCube(item.filename);
          customLuts = customLuts.filter((c) => c.id !== item.id);
          if (state.lut === item.id) state.lut = "none";
          renderer.setCreativeLUT(getActiveCreativeLUT());
          renderLutGrid();
          renderNow();
          showToast("Đã xóa LUT tùy chỉnh.");
        };
        card.appendChild(delBtn);
      }

      if (recSet.has(item.id)) {
        const aiPill = document.createElement("span");
        aiPill.className = "lut-ai-match-pill";
        aiPill.textContent = "✨ Hợp ảnh";
        card.appendChild(aiPill);
      }

      const meta = document.createElement("div");
      meta.className = "lut-meta";
      const pm = item.bestFor ? purposeMeta[item.bestFor] : null;
      const purposeHtml = pm
        ? `<span class="lut-purpose" style="color:${pm.color}; background:${pm.bg};">${pm.label}</span>`
        : `<span class="lut-purpose" style="color:#94a3b8; background:rgba(255,255,255,0.08);">${item.isCustom ? "🧊 .cube" : "📷 Gốc"}</span>`;
      meta.innerHTML = `<span class="lut-name" title="${item.name}">${item.name}</span>${purposeHtml}`;
      card.appendChild(meta);

      card.onclick = () => {
        state.lut = item.id;
        renderer.setCreativeLUT(getActiveCreativeLUT());
        if (dualCompare) updateDualLutLabels();
        renderNow();
        updateCameraHud();
        pushHistory();
        document.querySelectorAll(".lut-card").forEach((el) => el.classList.remove("active"));
        card.classList.add("active");
        updateLutDescBox(item);
      };

      // Lightroom CC Hover Live Preview on PC (no click needed to preview LUTs!)
      card.addEventListener("mouseenter", () => {
        if (!renderer.hasImage || window.innerWidth <= 980) return;
        const previewLut =
          item.id === "none"
            ? window.LUTEngine.IDENTITY_LUT
            : item.isCustom
            ? customLuts.find((c) => c.id === item.id)?.lutData || window.LUTEngine.IDENTITY_LUT
            : window.LUTEngine.getBuiltinLUT(item.id);
        renderer.setCreativeLUT(previewLut);
        renderer.render({ ...state, lut: item.id }, { splitEnabled, splitPos, showOriginal });
      });
      card.addEventListener("mouseleave", () => {
        if (!renderer.hasImage || window.innerWidth <= 980) return;
        renderer.setCreativeLUT(getActiveCreativeLUT());
        renderNow();
      });

      frag.appendChild(card);
    }
    lutGrid.appendChild(frag);
    if (!thumbObserver && thumbQueue.length) pumpThumbQueue();

    const activeItem = items.find((i) => i.id === state.lut);
    updateLutDescBox(activeItem);
  }

  function updateLutDescBox(item) {
    if (!item || item.id === "none") {
      lutDesc.style.display = "none";
      return;
    }
    lutDesc.style.display = "block";
    lutDesc.innerHTML = `<strong>${item.name}</strong> — ${item.desc}`;
    if (item.isLightroomPack && item.lrPreset && window.LightroomPack) {
      const p = item.lrPreset;
      const bar = document.createElement("div");
      bar.className = "lut-desc-actions";
      const btnXmp = document.createElement("button");
      btnXmp.className = "btn btn-sm";
      btnXmp.style.cssText = "border-color:rgba(16,185,129,0.45); color:#6ee7b7;";
      btnXmp.textContent = "⬇ Tải .xmp Lightroom";
      btnXmp.onclick = async () => {
        const xml = window.LightroomPack.buildXmp(p);
        const res = await saveBlob(new Blob([xml], { type: "application/rdf+xml;charset=utf-8" }), `${p.sl}.xmp`);
        if (!res.cancelled) showToast(`Đã tải Preset Lightroom: ${p.sl}.xmp`);
      };
      const btnCube = document.createElement("button");
      btnCube.className = "btn btn-sm";
      btnCube.textContent = "⬇ Tải LUT .cube (33³)";
      btnCube.onclick = async () => {
        const cube = window.LightroomPack.buildCube(p, 33);
        const res = await saveBlob(new Blob([cube], { type: "text/plain;charset=utf-8" }), `${p.sl}.cube`);
        if (!res.cancelled) showToast(`Đã tải LUT 33³: ${p.sl}.cube`);
      };
      bar.appendChild(btnXmp);
      bar.appendChild(btnCube);
      lutDesc.appendChild(bar);
    }
  }

  // --- Sliders Binding ---
  const SLIDER_KEYS = [
    "lutIntensity", "exposure", "contrast", "highlights", "shadows",
    "whites", "blacks", "temp", "tint", "vibrance", "saturation",
    "dehaze", "clarity", "sharpen", "denoise", "fade", "grain", "vignette",
    "splitShadowHue", "splitShadowAmt", "splitMidHue", "splitMidAmt", "splitHighHue", "splitHighAmt",
    "calRedHue", "calBlueSat", "ortonGlow", "straighten",
    "perspV", "perspH", "lensDistort",
    "bokehAmt", "bokehRadius", "bokehLight", "mist", "halation",
    "skinSmooth", "skinBright", "skinRosy", "faceLight", "eyeSparkle",
    "caFix", "radialExp", "skyExp", "skyTemp",
  ];

  function formatSliderVal(key, val) {
    if (key === "lutIntensity") return `${Math.round(val)}%`;
    if (key === "splitShadowHue" || key === "splitMidHue" || key === "splitHighHue") return `${Math.round(val)}°`;
    if (key === "straighten") return `${val > 0 ? "+" : ""}${Number(val).toFixed(1)}°`;
    if (key === "exposure") return (val > 0 ? "+" : "") + Number(val).toFixed(2);
    return (val > 0 ? "+" : "") + Math.round(val);
  }

  function syncHslSliders() {
    const band = (state.hsl && state.hsl[activeHslBand]) || { h: 0, s: 0, l: 0 };
    $("sl-hslH").value = band.h;
    $("sl-hslS").value = band.s;
    $("sl-hslL").value = band.l;
    paintSliderTrack($("sl-hslH"));
    paintSliderTrack($("sl-hslS"));
    paintSliderTrack($("sl-hslL"));
    $("val-hslH").textContent = (band.h > 0 ? "+" : "") + Math.round(band.h);
    $("val-hslS").textContent = (band.s > 0 ? "+" : "") + Math.round(band.s);
    $("val-hslL").textContent = (band.l > 0 ? "+" : "") + Math.round(band.l);
    document.querySelectorAll("#hslSwatches .hsl-dot").forEach((b) => {
      b.classList.toggle("active", b.dataset.band === activeHslBand);
    });
  }

  function paintSliderTrack(sl) {
    if (!sl || sl.classList.contains("slider-temp") || sl.classList.contains("slider-tint") || sl.classList.contains("hue-slider")) return;
    const min = parseFloat(sl.min || 0);
    const max = parseFloat(sl.max || 100);
    const val = parseFloat(sl.value || 0);
    const pct = ((val - min) / (max - min)) * 100;
    if (min < 0 && max > 0) {
      const zeroPct = ((0 - min) / (max - min)) * 100;
      const lo = Math.min(zeroPct, pct);
      const hi = Math.max(zeroPct, pct);
      sl.style.background = `linear-gradient(90deg, #20242e 0%, #20242e ${lo}%, #3b82f6 ${lo}%, #3b82f6 ${hi}%, #20242e ${hi}%, #20242e 100%)`;
    } else {
      sl.style.background = `linear-gradient(90deg, #3b82f6 0%, #3b82f6 ${pct}%, #20242e ${pct}%, #20242e 100%)`;
    }
  }

  function syncSlidersFromState() {
    for (const k of SLIDER_KEYS) {
      const sl = $("sl-" + k);
      const vl = $("val-" + k);
      if (sl) {
        sl.value = state[k];
        paintSliderTrack(sl);
      }
      if (vl) {
        vl.textContent = formatSliderVal(k, state[k]);
        const isEdited = Math.abs((state[k] ?? 0) - (DEFAULT_STATE[k] ?? 0)) > 0.001;
        vl.classList.toggle("is-edited", isEdited);
      }
    }
    document.querySelectorAll("#cropGrid .profile-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.crop === state.crop);
    });
    document.querySelectorAll("#curveGrid .profile-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.curve === (state.toneCurve || "linear"));
    });
    const chkKit = $("chkKit1650");
    if (chkKit) chkKit.checked = !!state.kit1650Fix;
    const chkSonySkin = $("chkSonySkinFix");
    if (chkSonySkin) chkSonySkin.checked = !!state.sonySkinFix;
    document.querySelectorAll("#bokehPresets .profile-btn").forEach((btn) => {
      const target = parseInt(btn.dataset.bokeh, 10);
      btn.classList.toggle("active", Math.abs((state.bokehAmt || 0) - target) <= 6);
    });
    syncHslSliders();
    if ($("sl-camEv")) {
      const clampedEv = Math.max(-2, Math.min(2, Number(state.exposure || 0)));
      $("sl-camEv").value = clampedEv;
      paintSliderTrack($("sl-camEv"));
      if ($("val-camEv")) $("val-camEv").textContent = (clampedEv > 0 ? "+" : "") + clampedEv.toFixed(1);
    }
  }

  for (const k of SLIDER_KEYS) {
    const sl = $("sl-" + k);
    if (!sl) continue;
    sl.addEventListener("input", () => {
      state[k] = parseFloat(sl.value);
      paintSliderTrack(sl);
      const vl = $("val-" + k);
      if (vl) {
        vl.textContent = formatSliderVal(k, state[k]);
        vl.classList.toggle("is-edited", Math.abs((state[k] ?? 0) - (DEFAULT_STATE[k] ?? 0)) > 0.001);
      }
      renderNow();
    });
    sl.addEventListener("change", () => pushHistory());
  }

  document.querySelectorAll("[data-reset]").forEach((lbl) => {
    lbl.title = "Nhấn đúp để đặt lại về 0";
    lbl.addEventListener("dblclick", () => {
      const k = lbl.dataset.reset;
      state[k] = DEFAULT_STATE[k];
      syncSlidersFromState();
      renderNow();
      pushHistory();
    });
  });

  $("btnResetAll").onclick = () => {
    state = cloneDefaultState();
    renderer.setProfileLUT(getActiveProfileLUT());
    renderer.setCreativeLUT(getActiveCreativeLUT());
    syncCurveTexture();
    syncSlidersFromState();
    renderProfiles();
    renderLutGrid();
    renderNow();
    pushHistory();
    showToast("Đã đặt lại toàn bộ thông số.");
  };

  // --- Optical Portrait Bokeh Presets & Tap-to-Focus (Sony Eye-AF) ---
  document.querySelectorAll("#bokehPresets .profile-btn").forEach((btn) => {
    btn.onclick = () => {
      const amt = parseInt(btn.dataset.bokeh, 10);
      state.bokehAmt = amt;
      if (amt > 0 && state.sharpen < 18) state.sharpen = 20;
      syncSlidersFromState();
      renderNow();
      pushHistory();
      showToast(amt > 0 ? `👤 Đã bật Chân dung ${btn.textContent} — chạm vào ảnh để đổi điểm lấy nét!` : "Đã tắt hiệu ứng xóa phông.");
    };
  });

  // Tap-to-Focus works when Portrait Bokeh OR Face Relight OR Spotlight is active!
  let focusReticleTimer = null;
  mainCanvas.addEventListener("pointerdown", (e) => {
    const hasSpatialFocus =
      (state.bokehAmt || 0) > 0 || (state.faceLight || 0) > 0 || Math.abs(state.radialExp || 0) > 0;
    if (draggingSplit || !renderer.hasImage || !hasSpatialFocus) return;
    const rect = mainCanvas.getBoundingClientRect();
    const nx = Math.max(0.05, Math.min(0.95, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0.05, Math.min(0.95, (e.clientY - rect.top) / rect.height));
    state.bokehX = nx;
    state.bokehY = ny;
    renderNow();
    pushHistory();

    const ret = $("focusReticle");
    if (ret) {
      ret.style.left = `${nx * 100}%`;
      ret.style.top = `${ny * 100}%`;
      ret.classList.add("show");
      clearTimeout(focusReticleTimer);
      focusReticleTimer = setTimeout(() => ret.classList.remove("show"), 950);
    }
  });

  // --- Sony Kit 16-50mm OSS Optical Fix & Rule-of-Thirds Grid ---
  const chkKit1650 = $("chkKit1650");
  if (chkKit1650) {
    chkKit1650.onchange = () => {
      state.kit1650Fix = chkKit1650.checked;
      if (state.kit1650Fix) {
        if (state.sharpen < 18) state.sharpen = 22;
        state.clarity = Math.max(state.clarity, 10);
        state.caFix = Math.max(state.caFix, 38);
        syncSlidersFromState();
      }
      renderNow();
      pushHistory();
      showToast(state.kit1650Fix ? "📷 Đã bật Fix Lens Kit 16-50mm OSS + Khử viền tím!" : "Đã tắt Fix Lens Kit 16-50mm.");
    };
  }

  const chkSonySkinFix = $("chkSonySkinFix");
  if (chkSonySkinFix) {
    chkSonySkinFix.onchange = () => {
      state.sonySkinFix = chkSonySkinFix.checked;
      renderNow();
      pushHistory();
      showToast(state.sonySkinFix ? "Đã bật chuẩn màu da Sony ZV-E10 → Canon (khử ám xanh lá)!" : "Đã tắt chuẩn da Sony.");
    };
  }

  let gridPinned = false;
  function toggleGridOverlay() {
    gridPinned = !gridPinned;
    $("gridOverlay").classList.toggle("visible", gridPinned);
    $("btnGrid").classList.toggle("btn-active", gridPinned);
    if ($("btnCamGridHud")) $("btnCamGridHud").classList.toggle("btn-active", gridPinned);
  }
  $("btnGrid").onclick = toggleGridOverlay;
  const slStraight = $("sl-straighten");
  if (slStraight) {
    slStraight.addEventListener("pointerdown", () => $("gridOverlay").classList.add("visible"));
    slStraight.addEventListener("pointerup", () => { if (!gridPinned) $("gridOverlay").classList.remove("visible"); });
    slStraight.addEventListener("touchend", () => { if (!gridPinned) $("gridOverlay").classList.remove("visible"); });
  }

  // --- Mobile Adjust Sub-Tabs ---
  document.querySelectorAll("#mobAdjustTabs .mob-subtab").forEach((tab) => {
    tab.onclick = () => {
      const grp = tab.dataset.sub;
      document.querySelectorAll("#mobAdjustTabs .mob-subtab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      document.querySelectorAll("#panelAdjust .mob-group").forEach((el) => {
        const match = el.dataset.group === grp;
        el.classList.toggle("mob-group-active", match);
        if (match && el.tagName === "DETAILS") el.open = true;
      });
    };
  });

  // --- Interactive RGB Tone Curve Editor + Copy/Paste Settings ---
  let curveEditor = null;
  function syncCurveTexture() {
    if (!state.curves) state.curves = window.ToneCurveWidget.defaultCurves();
    const active = window.ToneCurveWidget.isCurveModified(state.curves);
    const data = window.ToneCurveWidget.buildCurveTextureData(state.curves);
    renderer.setCurveLUT(data, active);
    if (curveEditor) curveEditor.setCurves(state.curves);
  }

  const curveCanvasEl = $("curveCanvas");
  if (curveCanvasEl) {
    curveEditor = new window.ToneCurveWidget.Editor(
      curveCanvasEl,
      (curves) => {
        state.curves = JSON.parse(JSON.stringify(curves));
        const active = window.ToneCurveWidget.isCurveModified(state.curves);
        renderer.setCurveLUT(window.ToneCurveWidget.buildCurveTextureData(state.curves), active);
        renderNow();
      },
      () => pushHistory()
    );
  }

  document.querySelectorAll("#curveChannels .curve-ch").forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll("#curveChannels .curve-ch").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      if (curveEditor) curveEditor.setChannel(btn.dataset.ch);
    };
  });

  if ($("btnResetCurve")) {
    $("btnResetCurve").onclick = () => {
      if (curveEditor) curveEditor.resetChannel();
    };
  }

  // Copy / Paste Color Settings across multiple photos
  let copiedLookJson = null;
  if ($("btnCopyLook")) {
    $("btnCopyLook").onclick = () => {
      copiedLookJson = JSON.stringify(state);
      if ($("btnPasteLook")) $("btnPasteLook").disabled = false;
      showToast("📋 Đã sao chép toàn bộ công thức màu!");
    };
  }
  if ($("btnPasteLook")) {
    $("btnPasteLook").onclick = () => {
      if (!copiedLookJson) return;
      applyStateSnapshot(copiedLookJson);
      pushHistory();
      showToast("📌 Đã dán công thức màu sang ảnh này!");
    };
  }

  // --- Lightroom Pro: Tone Curve & HSL Mixer Listeners ---
  document.querySelectorAll("#curveGrid .profile-btn").forEach((btn) => {
    btn.onclick = () => {
      state.toneCurve = btn.dataset.curve;
      if (curveEditor) curveEditor.applyPreset(btn.dataset.curve);
      syncSlidersFromState();
      renderNow();
    };
  });

  document.querySelectorAll("#hslSwatches .hsl-dot").forEach((btn) => {
    btn.onclick = () => {
      activeHslBand = btn.dataset.band;
      syncHslSliders();
    };
  });

  [["sl-hslH", "h"], ["sl-hslS", "s"], ["sl-hslL", "l"]].forEach(([id, prop]) => {
    const el = $(id);
    el.addEventListener("input", () => {
      if (!state.hsl) state.hsl = cloneDefaultState().hsl;
      state.hsl[activeHslBand][prop] = parseFloat(el.value);
      syncHslSliders();
      renderNow();
    });
    el.addEventListener("change", () => pushHistory());
  });

  $("btnResetHslBand").onclick = () => {
    if (!state.hsl) state.hsl = cloneDefaultState().hsl;
    state.hsl[activeHslBand] = { h: 0, s: 0, l: 0 };
    syncHslSliders();
    renderNow();
    pushHistory();
  };

  // --- Live Interactive Crop Guide Overlay + Rotate ---
  function updateCropGuideOverlay() {
    const ov = $("cropGuideOverlay");
    const box = $("cropFrameBox");
    const badge = $("cropRatioBadge");
    if (!ov || !box) return;
    if (mode === "camera" || !renderer.hasImage || !state.crop || state.crop === "original") {
      ov.classList.remove("visible");
      return;
    }
    const ratios = { "1:1": 1, "4:5": 4 / 5, "3:2": 3 / 2, "16:9": 16 / 9, "9:16": 9 / 16 };
    const targetR = ratios[state.crop];
    const cw = mainCanvas.clientWidth;
    const ch = mainCanvas.clientHeight;
    if (!targetR || !cw || !ch) {
      ov.classList.remove("visible");
      return;
    }
    const curR = cw / ch;
    let bw = cw, bh = ch;
    if (curR > targetR) bw = ch * targetR;
    else bh = cw / targetR;
    const left = (cw - bw) * 0.5;
    const top = (ch - bh) * 0.5;
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
    box.style.width = `${bw}px`;
    box.style.height = `${bh}px`;
    if (badge) badge.textContent = state.crop;
    ov.classList.add("visible");
  }
  window.addEventListener("resize", () => updateCropGuideOverlay());

  document.querySelectorAll("#cropGrid .profile-btn").forEach((btn) => {
    btn.onclick = () => {
      state.crop = btn.dataset.crop;
      syncSlidersFromState();
      updateCropGuideOverlay();
      pushHistory();
      showToast(`Khung cắt trực quan: ${btn.textContent}`);
    };
  });

  $("btnRotate").onclick = () => {
    state.rotation = (state.rotation + 90) % 360;
    applyCanvasTransformVisual();
    pushHistory();
  };

  // --- Category Tabs & Search ---
  function renderLrThemeRow() {
    const row = $("lrThemeRow");
    if (!row || !window.LightroomPack) return;
    if (activeCategory !== "lightroom") {
      row.style.display = "none";
      return;
    }
    row.style.display = "flex";
    const themes = window.LightroomPack.THEMES.filter((t) => t.id !== "15");
    const shortMap = window.LightroomPack.THEME_SHORT || {};
    const pills = [
      { id: "all", label: "Tất cả (264)" },
      ...themes.map((t) => ({ id: t.id, label: (shortMap[t.id] && shortMap[t.id].short) || t.group })),
    ];
    row.innerHTML = pills
      .map(
        (p) =>
          `<button class="lr-theme-pill${activeLrTheme === p.id ? " active" : ""}" data-lrt="${p.id}">${p.label}</button>`
      )
      .join("");
    row.querySelectorAll(".lr-theme-pill").forEach((btn) => {
      btn.onclick = () => {
        activeLrTheme = btn.dataset.lrt;
        renderLrThemeRow();
        renderLutGrid();
      };
    });
  }

  document.querySelectorAll("#catTabs .cat-tab").forEach((tab) => {
    tab.onclick = () => {
      activeCategory = tab.dataset.cat;
      document.querySelectorAll("#catTabs .cat-tab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      renderLrThemeRow();
      renderLutGrid();
    };
  });

  $("lutSearch").addEventListener("input", (e) => {
    lutSearchQuery = e.target.value || "";
    renderLutGrid();
  });

  // --- Mode Switcher (Photo | Video | Live Camera) ---
  function setModeUI(newMode) {
    if (mode === "camera" && newMode !== "camera") stopLiveCamera();
    mode = newMode;
    document.body.classList.toggle("mode-camera", mode === "camera");
    $("modePhotoBtn").classList.toggle("active", mode === "photo");
    $("modeVideoBtn").classList.toggle("active", mode === "video");
    videoBar.classList.toggle("visible", mode === "video" && !!sourceVideo.src);
    if (typeof updateVideoTitlePreview === "function") updateVideoTitlePreview();
    if ($("cameraBar")) $("cameraBar").classList.toggle("visible", mode === "camera");
    filmstrip.classList.toggle("visible", mode === "photo" && photos.length > 1);
    if ($("filmTools")) $("filmTools").classList.toggle("visible", mode === "photo" && photos.length > 0);
    if (mode === "photo") {
      stopVideoLoop();
      if (!sourceVideo.paused) sourceVideo.pause();
    }
    updateCameraHud();
  }

  $("modePhotoBtn").onclick = () => {
    setModeUI("photo");
    if (photos.length > 0) selectPhoto(Math.max(0, activePhotoIdx));
  };
  $("modeVideoBtn").onclick = () => {
    if (!sourceVideo.src) {
      showToast("Chọn 1 file Video (MP4/MOV) hoặc bấm 'Video mẫu thử LUT'!");
      $("mediaInput").click();
      return;
    }
    setModeUI("video");
    startVideoLoop();
  };

  // --- Client-Side Sony .ARW Extractor ---
  function extractEmbeddedJpegFromRaw(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const len = bytes.length;
    let bestStart = -1, bestEnd = -1, pos = 0;
    while (pos < len - 4) {
      if (bytes[pos] === 0xff && bytes[pos + 1] === 0xd8 && bytes[pos + 2] === 0xff) {
        let end = -1;
        for (let j = pos + 2048; j < len - 1; j++) {
          if (bytes[j] === 0xff && bytes[j + 1] === 0xd9) { end = j + 2; break; }
        }
        if (end !== -1) {
          if (end - pos > bestEnd - bestStart) { bestStart = pos; bestEnd = end; }
          pos = end;
          continue;
        }
      }
      pos++;
    }
    return bestStart !== -1 && bestEnd - bestStart > 4096
      ? new Blob([bytes.subarray(bestStart, bestEnd)], { type: "image/jpeg" })
      : null;
  }

  function loadImageFromBlob(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => resolve({ img, url });
      img.onerror = () => reject(new Error("Không thể đọc file ảnh này."));
      img.src = url;
    });
  }

  // --- Unified Media Loader (Photos + RAW .ARW + Videos + .cube) ---
  async function handleFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;

    const cubeFiles = files.filter((f) => /\.cube$/i.test(f.name));
    const videoFiles = files.filter((f) => isVideoFile(f));
    const imgFiles = files.filter((f) => !/\.cube$/i.test(f.name) && !isVideoFile(f));

    for (const cf of cubeFiles) await importCubeFile(cf);

    if (videoFiles.length > 0) {
      loadVideoBlob(videoFiles[0], videoFiles[0].name);
      return;
    }

    if (!imgFiles.length) return;

    for (const file of imgFiles) {
      const raw = isRawFilename(file.name);
      try {
        let img, url, exif = {};
        if (raw) {
          setLoading(true, `Đang giải mã Sony RAW (${file.name})...`);
          let decoded = false;
          try {
            const res = await fetch("/api/decode-raw?max_dim=2600", {
              method: "POST",
              headers: { "X-Filename": encodeURIComponent(file.name) },
              body: file,
            });
            if (res.ok) {
              const exifHeader = res.headers.get("X-Exif-Json");
              if (exifHeader) { try { exif = JSON.parse(decodeURIComponent(exifHeader)); } catch (_) {} }
              const blob = await res.blob();
              ({ img, url } = await loadImageFromBlob(blob));
              decoded = true;
            }
          } catch (_) {}

          if (!decoded) {
            const buf = await file.arrayBuffer();
            const jpegBlob = extractEmbeddedJpegFromRaw(buf);
            if (!jpegBlob) throw new Error("Không tìm thấy ảnh xem trước trong file RAW này.");
            ({ img, url } = await loadImageFromBlob(jpegBlob));
            exif = { camera: "Sony RAW", width: img.naturalWidth, height: img.naturalHeight };
          }
        } else {
          ({ img, url } = await loadImageFromBlob(file));
          let parsedExif = {};
          try {
            const buf = await file.slice(0, 131072).arrayBuffer();
            parsedExif = window.WatermarkEngine.parseExifFromArrayBuffer(buf);
          } catch (_) {}
          exif = { ...parsedExif, width: img.naturalWidth, height: img.naturalHeight };
        }

        photos.push({
          id: Date.now() + "-" + Math.random().toString(36).slice(2, 7),
          name: file.name,
          isRaw: raw,
          img,
          thumbUrl: url,
          exif,
        });
      } catch (err) {
        showToast("Lỗi: " + err.message);
      } finally {
        setLoading(false);
      }
    }

    if (photos.length > 0) {
      setModeUI("photo");
      selectPhoto(photos.length - 1);
      renderFilmstrip();
    }
  }

  function selectPhoto(idx) {
    if (idx < 0 || idx >= photos.length) return;
    activePhotoIdx = idx;
    const item = photos[idx];

    dropzone.style.display = "none";
    canvasWrap.classList.add("visible");
    floatingBar.classList.add("visible");
    enterEditorView();

    // Use fast Retina proxy during interactive editing -> locked 60fps even on 24MP Sony photos!
    const healedSrc = (item.healStrokes && item.healStrokes.length && window.LRPro)
      ? window.LRPro.applyHealStrokes(item.img, item.healStrokes)
      : item.img;
    renderer.setImage(healedSrc, getInteractiveProxyLimit());
    renderer.setProfileLUT(getActiveProfileLUT());
    renderer.setCreativeLUT(getActiveCreativeLUT());
    updateThumbSource(item.img);

    const parts = [];
    if (item.exif.camera) parts.push(item.exif.camera);
    if (item.exif.focal) parts.push(item.exif.focal);
    if (item.exif.aperture) parts.push(item.exif.aperture);
    if (item.exif.shutter) parts.push(item.exif.shutter);
    if (item.exif.iso) parts.push(item.exif.iso);
    if (!parts.length && item.exif.width) parts.push(`${item.name} · ${item.exif.width}×${item.exif.height}`);
    if (parts.length) {
      exifPill.textContent = parts.join(" · ");
      exifPill.classList.add("visible");
    } else {
      exifPill.classList.remove("visible");
    }

    runAiAnalysisOnCurrentMedia();
    applyCanvasTransformVisual();
    renderNow();
    requestAnimationFrame(() => updateCropGuideOverlay());
    renderLutGrid();
    renderFilmstrip();
  }

  function renderFilmstrip() {
    const tools = $("filmTools");
    const pickedCount = photos.filter((p) => p.picked).length;
    if (tools) {
      tools.classList.toggle("visible", mode === "photo" && photos.length > 0);
      const cur = photos[activePhotoIdx];
      if ($("btnPickPhoto")) {
        $("btnPickPhoto").classList.toggle("btn-active", !!(cur && cur.picked));
        $("btnPickPhoto").textContent = cur && cur.picked ? "★ Đã chọn ảnh này" : "★ Chọn ảnh này";
      }
      if ($("btnFilterPicked")) {
        $("btnFilterPicked").textContent = `Lọc ★ (${pickedCount})`;
        $("btnFilterPicked").classList.toggle("btn-active", filterPickedOnly);
      }
      if ($("btnSyncAllLook")) {
        $("btnSyncAllLook").style.display = photos.length > 1 ? "inline-flex" : "none";
      }
    }
    if (mode !== "photo" || photos.length <= 1) {
      filmstrip.classList.remove("visible");
      return;
    }
    filmstrip.classList.add("visible");
    filmstrip.innerHTML = "";
    photos.forEach((p, idx) => {
      if (filterPickedOnly && !p.picked) return;
      const el = document.createElement("div");
      el.className = "film-item" + (idx === activePhotoIdx ? " active" : "");
      el.title = p.name;
      el.innerHTML = `<img src="${p.thumbUrl}" alt="" />${p.picked ? '<span class="film-pick-star">★</span>' : ""}${p.isRaw ? '<span class="film-raw-tag">RAW</span>' : ""}`;
      el.onclick = () => selectPhoto(idx);
      filmstrip.appendChild(el);
    });
  }

  function togglePickActivePhoto() {
    if (mode !== "photo" || activePhotoIdx < 0 || !photos[activePhotoIdx]) return;
    photos[activePhotoIdx].picked = !photos[activePhotoIdx].picked;
    renderFilmstrip();
    showToast(photos[activePhotoIdx].picked ? "★ Đã đánh dấu ảnh ưng (Lightroom Pick)!" : "Đã bỏ đánh dấu ảnh này.");
  }
  if ($("btnPickPhoto")) $("btnPickPhoto").onclick = togglePickActivePhoto;
  if ($("btnFilterPicked")) {
    $("btnFilterPicked").onclick = () => {
      const hasPicked = photos.some((p) => p.picked);
      if (!filterPickedOnly && !hasPicked) {
        showToast("Hãy bấm ★ chọn ít nhất 1 ảnh trước khi lọc!");
        return;
      }
      filterPickedOnly = !filterPickedOnly;
      renderFilmstrip();
    };
  }
  if ($("btnSyncAllLook")) {
    $("btnSyncAllLook").onclick = () => {
      if (photos.length <= 1) return;
      const snap = JSON.stringify(state);
      photos.forEach((p) => { p.savedState = snap; });
      showToast(`Đã đồng bộ công thức màu hiện tại cho toàn bộ ${photos.length} ảnh! Bấm Xuất để lưu hàng loạt.`);
    };
  }

  // --- VIDEO ENGINE (Live 60fps WebGL Grading + Trim + Export with Audio) ---
  function loadVideoBlob(blobOrFile, filename) {
    stopVideoLoop();
    currentVideoName = filename || "zve10_video.mp4";
    const url = URL.createObjectURL(blobOrFile);
    sourceVideo.src = url;
    sourceVideo.muted = false;
    sourceVideo.loop = false;
    sourceVideo.load();

    sourceVideo.onloadedmetadata = () => {
      const dur = sourceVideo.duration || 0;
      $("videoSeek").max = dur;
      $("videoSeek").value = 0;
      $("trimStart").value = "0.0";
      $("trimEnd").value = dur.toFixed(1);
      $("videoTime").textContent = `00:00 / ${formatTime(dur)}`;
      exifPill.textContent = `🎬 ${currentVideoName} · ${sourceVideo.videoWidth}×${sourceVideo.videoHeight} · ${formatTime(dur)}`;
      exifPill.classList.add("visible");

      dropzone.style.display = "none";
      canvasWrap.classList.add("visible");
      floatingBar.classList.add("visible");
      setModeUI("video");
      enterEditorView();

      sourceVideo.currentTime = Math.min(0.1, dur / 2);
    };

    sourceVideo.onseeked = () => {
      if (mode !== "video") return;
      if (renderer.updateVideoFrame(sourceVideo)) {
        if (!thumbSourceReady || sourceVideo.paused) {
          updateThumbSource(sourceVideo);
          runAiAnalysisOnCurrentMedia();
          renderLutGrid();
        }
        renderNow(sourceVideo.currentTime);
      }
    };

    sourceVideo.onended = () => {
      $("btnPlayPause").textContent = "▶ Phát";
    };
  }

  let videoVfcId = null;
  let lastSeekUiMs = 0;

  function startVideoLoop() {
    stopVideoLoop();
    const hasVfc = typeof sourceVideo.requestVideoFrameCallback === "function";
    const onFrame = (now) => {
      if (mode !== "video") return;
      if (!sourceVideo.paused && !sourceVideo.ended) {
        if (renderer.updateVideoFrame(sourceVideo)) {
          renderVideoFrameFast(sourceVideo.currentTime);
        }
        if (now - lastSeekUiMs > 100) {
          lastSeekUiMs = now;
          $("videoSeek").value = sourceVideo.currentTime;
          $("videoTime").textContent = `${formatTime(sourceVideo.currentTime)} / ${formatTime(sourceVideo.duration)}`;
        }
      }
      if (hasVfc) videoVfcId = sourceVideo.requestVideoFrameCallback(onFrame);
      else videoRafId = requestAnimationFrame(onFrame);
    };
    if (hasVfc) videoVfcId = sourceVideo.requestVideoFrameCallback(onFrame);
    else videoRafId = requestAnimationFrame(onFrame);
  }

  function stopVideoLoop() {
    if (videoRafId) {
      cancelAnimationFrame(videoRafId);
      videoRafId = null;
    }
    if (videoVfcId && typeof sourceVideo.cancelVideoFrameCallback === "function") {
      try { sourceVideo.cancelVideoFrameCallback(videoVfcId); } catch (_) {}
      videoVfcId = null;
    }
  }

  $("btnPlayPause").onclick = () => {
    if (!sourceVideo.src) return;
    if (sourceVideo.paused) {
      sourceVideo.play().then(() => {
        $("btnPlayPause").textContent = "⏸ Tạm dừng";
        startVideoLoop();
      }).catch(() => {});
    } else {
      sourceVideo.pause();
      $("btnPlayPause").textContent = "▶ Phát";
    }
  };

  $("videoSeek").addEventListener("input", (e) => {
    if (!sourceVideo.src) return;
    sourceVideo.currentTime = parseFloat(e.target.value);
    $("videoTime").textContent = `${formatTime(sourceVideo.currentTime)} / ${formatTime(sourceVideo.duration)}`;
  });

  $("btnMute").onclick = () => {
    sourceVideo.muted = !sourceVideo.muted;
    $("btnMute").textContent = sourceVideo.muted ? "🔇" : "🔊";
  };

  $("videoSpeed").onchange = (e) => {
    sourceVideo.playbackRate = parseFloat(e.target.value);
  };

  $("btnSetTrimIn").onclick = () => {
    $("trimStart").value = sourceVideo.currentTime.toFixed(1);
    showToast(`Đặt điểm bắt đầu tại ${formatTime(sourceVideo.currentTime)}`);
  };
  $("btnSetTrimOut").onclick = () => {
    $("trimEnd").value = sourceVideo.currentTime.toFixed(1);
    showToast(`Đặt điểm kết thúc tại ${formatTime(sourceVideo.currentTime)}`);
  };

  // Hardware-accelerated H.264 first (avoids sluggish software VP9 stutters!)
  function pickBestVideoMime() {
    if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
      return { mime: "", ext: "webm" };
    }
    const candidates = [
      "video/mp4;codecs=avc1.64002A,mp4a.40.2",
      "video/mp4;codecs=avc1.4D4028,mp4a.40.2",
      "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
      "video/mp4;codecs=h264,aac",
      "video/mp4",
      "video/webm;codecs=h264,opus",
      "video/webm;codecs=vp8,opus",
      "video/webm;codecs=vp9,opus",
      "video/webm",
    ];
    const mime = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || "";
    const ext = mime.includes("mp4") ? "mp4" : "webm";
    return { mime, ext };
  }

  function captureVideoFrame() {
    if (!renderer.hasImage) return;
    renderer.render(state, { splitEnabled: false, showOriginal: false });
    const out = renderer.exportCanvas(state.crop, state.rotation, false);
    out.toBlob(async (blob) => {
      const base = (currentVideoName || "zve10_video").replace(/\.[^.]+$/, "");
      const res = await saveBlob(blob, `${base}_Frame_LUT.jpg`);
      renderNow(sourceVideo.currentTime);
      showToast(res.where ? `Đã lưu ảnh khung hình vào ${res.where}!` : "Đã chụp ảnh từ khung hình Video!");
    }, "image/jpeg", 0.95);
  }
  $("btnSnapFrame").onclick = captureVideoFrame;

  // --- Pro Video Editing Controls (Title Overlay, Cinema 2.39:1, Fade, Custom MP3 BGM) ---
  let vidBgmFile = null;
  function updateVideoTitlePreview() {
    const ov = $("vidTitleOverlay");
    if (!ov) return;
    const txt = ($("vidTitleInput")?.value || "").trim();
    const st = $("vidTitleStyle")?.value || "news";
    if (mode !== "video" || !txt) {
      ov.classList.remove("visible");
      return;
    }
    ov.textContent = txt;
    ov.className = `vid-title-overlay visible st-${st}`;
  }
  if ($("vidTitleInput")) $("vidTitleInput").addEventListener("input", updateVideoTitlePreview);
  if ($("vidTitleStyle")) $("vidTitleStyle").addEventListener("change", updateVideoTitlePreview);
  if ($("chkVidCinema")) {
    $("chkVidCinema").onchange = (e) => {
      if ($("cinemaGuides")) $("cinemaGuides").classList.toggle("visible", e.target.checked);
    };
  }
  if ($("btnVidBgm") && $("vidBgmInput")) {
    $("btnVidBgm").onclick = () => $("vidBgmInput").click();
    $("vidBgmInput").onchange = (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      vidBgmFile = f;
      $("btnVidBgm").textContent = "🎵 " + f.name.slice(0, 12);
      $("btnVidBgm").classList.add("btn-active");
      showToast(`Đã gắn nhạc nền MP3: ${f.name} (sẽ tự động hòa trộn khi Xuất Video)`);
      e.target.value = "";
    };
  }

  function stampVideoOverlaysOnCtx(ctx, W, H, tRel, totalDur) {
    // 1. Cinema 2.39:1 Letterbox Bars
    if ($("chkVidCinema")?.checked) {
      const barH = Math.round(H * 0.115);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, W, barH);
      ctx.fillRect(0, H - barH, W, barH);
    }
    // 2. Title / Lower-Third Overlay
    const txt = ($("vidTitleInput")?.value || "").trim();
    if (txt) {
      const st = $("vidTitleStyle")?.value || "news";
      ctx.save();
      const baseF = Math.round(Math.min(W, H) * 0.042);
      if (st === "news") {
        ctx.font = `800 ${baseF}px Inter, system-ui, sans-serif`;
        const tw = Math.min(W * 0.84, ctx.measureText(txt).width + 34);
        const bh = baseF * 1.65;
        const bx = W * 0.04, by = H * 0.88 - bh;
        ctx.fillStyle = "rgba(10,12,18,0.84)";
        ctx.fillRect(bx, by, tw, bh);
        ctx.fillStyle = "#dc2626";
        ctx.fillRect(bx, by, 5, bh);
        ctx.fillStyle = "#fff";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(txt, bx + 16, by + bh * 0.5, tw - 24);
      } else if (st === "cinema") {
        ctx.font = `700 ${Math.round(baseF * 1.1)}px Inter, system-ui, sans-serif`;
        ctx.fillStyle = "#fde68a";
        ctx.shadowColor = "rgba(0,0,0,0.9)";
        ctx.shadowBlur = 14;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(txt.toUpperCase(), W * 0.5, H * 0.84, W * 0.88);
      } else if (st === "minimal") {
        ctx.font = `600 ${Math.round(baseF * 0.88)}px Inter, system-ui, sans-serif`;
        const tw = Math.min(W * 0.84, ctx.measureText(txt).width + 32);
        const bh = baseF * 1.45;
        const bx = (W - tw) * 0.5, by = H * 0.90 - bh;
        ctx.fillStyle = "rgba(15,18,26,0.72)";
        ctx.fillRect(bx, by, tw, bh);
        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(txt, W * 0.5, by + bh * 0.5, tw - 18);
      } else {
        ctx.font = `900 ${Math.round(baseF * 1.65)}px Inter, system-ui, sans-serif`;
        ctx.fillStyle = "#fff";
        ctx.shadowColor = "rgba(0,0,0,0.92)";
        ctx.shadowBlur = 22;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(txt.toUpperCase(), W * 0.5, H * 0.5, W * 0.88);
      }
      ctx.restore();
    }
    // 3. Smooth Fade In / Fade Out
    if ($("chkVidFade")?.checked) {
      const fadeDur = Math.min(0.65, totalDur * 0.2);
      let darkA = 0;
      if (tRel < fadeDur) darkA = 1 - tRel / fadeDur;
      else if (tRel > totalDur - fadeDur) darkA = 1 - (totalDur - tRel) / fadeDur;
      if (darkA > 0.005) {
        ctx.fillStyle = `rgba(0,0,0,${Math.min(1, Math.max(0, darkA))})`;
        ctx.fillRect(0, 0, W, H);
      }
    }
  }

  async function exportGradedVideo() {
    if (!sourceVideo.src) return;
    $("exportModal").classList.remove("visible");

    // Pre-verify folder permission inside user gesture before async render starts
    if (exportDestMode === "folder" && exportDirHandle) {
      await ensureDirPermission(exportDirHandle);
    }

    const dur = sourceVideo.duration || 1;
    let startT = Math.max(0, parseFloat($("trimStart").value) || 0);
    let endT = parseFloat($("trimEnd").value) || dur;
    if (endT <= startT || endT > dur) endT = dur;
    const playRate = parseFloat($("videoSpeed")?.value) || 1.0;

    const bitrate = parseInt($("expVideoBitrate").value, 10) || 18000000;
    const { mime: chosenMime, ext } = pickBestVideoMime();

    cancelExportFlag = false;
    // CRITICAL: Stop live playback loop so GPU does NOT double-render every frame!
    stopVideoLoop();
    $("btnCancelRender").style.display = "inline-flex";
    $("loadingOverlay").classList.add("render-lite");
    setLoading(true, "Đang Render Video mượt 60fps...", 0);

    const prevSplit = splitEnabled;
    const prevOrig = showOriginal;
    const prevDual = dualCompare;
    splitEnabled = false;
    showOriginal = false;
    dualCompare = false;

    let bgmSrcNode = null;
    try {
      const exportFps = parseInt($("expVideoFps")?.value, 10) || 60;
      const needsComposite =
        (state.crop && state.crop !== "original") ||
        (state.rotation % 360 !== 0) ||
        !!$("chkVidCinema")?.checked ||
        !!$("chkVidFade")?.checked ||
        !!($("vidTitleInput")?.value || "").trim();

      let captureEl = mainCanvas;
      let compCanvas = null, compCtx = null;
      let cropBox = { cx: 0, cy: 0, cw: mainCanvas.width, ch: mainCanvas.height };

      if (needsComposite) {
        const swap = Math.abs(state.rotation % 180) === 90;
        const rotW = swap ? mainCanvas.height : mainCanvas.width;
        const rotH = swap ? mainCanvas.width : mainCanvas.height;
        const ratios = { "1:1": 1, "4:5": 4 / 5, "3:2": 3 / 2, "16:9": 16 / 9, "9:16": 9 / 16 };
        const targetR = ratios[state.crop];
        let outW = rotW, outH = rotH;
        if (targetR) {
          const curR = rotW / rotH;
          if (curR > targetR) outW = Math.round(rotH * targetR);
          else outH = Math.round(rotW / targetR);
        }
        // Keep even dimensions for H.264 encoder compatibility
        outW = Math.max(2, outW - (outW % 2));
        outH = Math.max(2, outH - (outH % 2));
        cropBox = { cx: (rotW - outW) * 0.5, cy: (rotH - outH) * 0.5, cw: outW, ch: outH };
        compCanvas = document.createElement("canvas");
        compCanvas.width = outW;
        compCanvas.height = outH;
        compCtx = compCanvas.getContext("2d");
        captureEl = compCanvas;
      }

      const drawCompositeFrame = (tRel, totalSeg) => {
        if (!compCtx) return;
        const W = compCanvas.width, H = compCanvas.height;
        compCtx.save();
        compCtx.clearRect(0, 0, W, H);
        compCtx.translate(W * 0.5, H * 0.5);
        if (state.rotation % 360) compCtx.rotate(((state.rotation % 360) * Math.PI) / 180);
        compCtx.drawImage(mainCanvas, -mainCanvas.width * 0.5, -mainCanvas.height * 0.5);
        compCtx.restore();
        stampVideoOverlaysOnCtx(compCtx, W, H, tRel, totalSeg);
      };

      const stream = captureEl.captureStream(exportFps);
      const canvasTrack = stream.getVideoTracks()[0];

      // Attach original video audio + optional Custom MP3 BGM track via Web Audio API
      try {
        if (!videoAudioCtx) {
          videoAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
          videoMediaSource = videoAudioCtx.createMediaElementSource(sourceVideo);
          videoAudioDest = videoAudioCtx.createMediaStreamDestination();
          videoMediaSource.connect(videoAudioDest);
          videoMediaSource.connect(videoAudioCtx.destination);
        }
        if (videoAudioCtx.state === "suspended") await videoAudioCtx.resume();
        if (vidBgmFile) {
          const ab = await vidBgmFile.arrayBuffer();
          const audioBuf = await videoAudioCtx.decodeAudioData(ab.slice(0));
          bgmSrcNode = videoAudioCtx.createBufferSource();
          bgmSrcNode.buffer = audioBuf;
          bgmSrcNode.loop = true;
          const g = videoAudioCtx.createGain();
          g.gain.value = 0.45;
          bgmSrcNode.connect(g);
          g.connect(videoAudioDest);
          g.connect(videoAudioCtx.destination);
        }
        videoAudioDest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      } catch (_) {}

      const chunks = [];
      const recOpts = { videoBitsPerSecond: bitrate };
      if (chosenMime) recOpts.mimeType = chosenMime;
      activeRecorder = new MediaRecorder(stream, recOpts);
      activeRecorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };

      const donePromise = new Promise((resolve) => {
        activeRecorder.onstop = () => resolve();
      });

      sourceVideo.pause();
      sourceVideo.playbackRate = playRate;
      sourceVideo.currentTime = startT;
      await new Promise((r) => { sourceVideo.onseeked = r; });

      const totalSeg = Math.max(0.1, endT - startT);

      // Render exact first frame before starting encoder
      if (renderer.updateVideoFrame(sourceVideo)) {
        renderer.render(state, { splitEnabled: false, showOriginal: false, time: startT });
        if (compCtx) drawCompositeFrame(0, totalSeg);
        if (canvasTrack && typeof canvasTrack.requestFrame === "function") canvasTrack.requestFrame();
      }

      // 1000ms chunking prevents periodic 200ms micro-stutters!
      activeRecorder.start(1000);
      if (bgmSrcNode) { try { bgmSrcNode.start(0); } catch (_) {} }
      await sourceVideo.play();

      const hasVfc = typeof sourceVideo.requestVideoFrameCallback === "function";
      let lastUiUpdate = 0;

      await new Promise((resolve) => {
        const pump = (now) => {
          if (cancelExportFlag || sourceVideo.ended || sourceVideo.currentTime >= endT) {
            sourceVideo.pause();
            resolve();
            return;
          }
          if (renderer.updateVideoFrame(sourceVideo)) {
            renderer.render(state, { splitEnabled: false, showOriginal: false, time: sourceVideo.currentTime });
            if (compCtx) drawCompositeFrame(sourceVideo.currentTime - startT, totalSeg);
            if (canvasTrack && typeof canvasTrack.requestFrame === "function") canvasTrack.requestFrame();
          }
          // Throttle DOM progress updates to 4Hz (every 250ms) so zero layout jitter interrupts capture!
          const tMs = typeof now === "number" ? now : performance.now();
          if (tMs - lastUiUpdate > 250) {
            lastUiUpdate = tMs;
            const pct = Math.min(1, (sourceVideo.currentTime - startT) / totalSeg);
            setLoading(true, `Đang Render Video (${Math.round(pct * 100)}%)...`, pct);
          }
          if (hasVfc) sourceVideo.requestVideoFrameCallback(pump);
          else requestAnimationFrame(pump);
        };
        if (hasVfc) sourceVideo.requestVideoFrameCallback(pump);
        else requestAnimationFrame(pump);
      });

      if (bgmSrcNode) { try { bgmSrcNode.stop(); } catch (_) {} }
      if (activeRecorder && activeRecorder.state !== "inactive") {
        activeRecorder.stop();
      }
      await donePromise;

      if (!cancelExportFlag && chunks.length > 0) {
        const blob = new Blob(chunks, { type: chosenMime || "video/webm" });
        const base = (currentVideoName || "zve10_video").replace(/\.[^.]+$/, "");
        const res = await saveBlob(blob, `${base}_LUT.${ext}`);
        showToast(res.where ? `Đã xuất Video vào ${res.where} (.${ext})!` : `Đã xuất Video mượt (.${ext})!`);
      } else if (cancelExportFlag) {
        showToast("Đã hủy Render Video.");
      }
    } catch (err) {
      showToast("Lỗi Render Video: " + err.message);
    } finally {
      if (bgmSrcNode) { try { bgmSrcNode.stop(); } catch (_) {} }
      splitEnabled = prevSplit;
      showOriginal = prevOrig;
      dualCompare = prevDual;
      activeRecorder = null;
      $("btnCancelRender").style.display = "none";
      $("loadingOverlay").classList.remove("render-lite");
      setLoading(false);
      // Restore seek listener
      sourceVideo.onseeked = () => {
        if (mode === "video" && renderer.updateVideoFrame(sourceVideo)) renderNow(sourceVideo.currentTime);
      };
      renderNow(sourceVideo.currentTime);
    }
  }

  $("btnCancelRender").onclick = () => {
    cancelExportFlag = true;
    sourceVideo.pause();
  };

  // --- LIVE PRO CAMERA ENGINE (Shoot Photos & Record Live LUT Video on Phone & PC!) ---
  async function startLiveCamera(facing = camFacing) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast("Trình duyệt không hỗ trợ Camera trực tiếp (cần mở bằng HTTPS).");
      return;
    }
    stopLiveCamera();
    setLoading(true, `Đang mở Camera ${camTargetRes.toUpperCase()} ${camTargetFps}fps...`);
    try {
      const resMap = {
        "4k": { w: 3840, h: 2160 },
        "1080p": { w: 1920, h: 1080 },
        "720p": { w: 1280, h: 720 },
      };
      const dim = resMap[camTargetRes] || resMap["1080p"];
      const constraints = {
        video: {
          facingMode: { ideal: facing },
          width: { ideal: dim.w },
          height: { ideal: dim.h },
          frameRate: { ideal: camTargetFps, max: 60 },
        },
        audio: true,
      };
      try {
        camStream = await navigator.mediaDevices.getUserMedia(constraints);
      } catch (_) {
        // Retry without audio if mic permission denied
        camStream = await navigator.mediaDevices.getUserMedia({ video: constraints.video, audio: false });
      }
      camFacing = facing;
      camMirror = facing === "user";
      const vTrack = camStream.getVideoTracks()[0];
      const vSettings = vTrack && vTrack.getSettings ? vTrack.getSettings() : {};
      camActualFps = Math.round(vSettings.frameRate || camTargetFps);

      sourceVideo.srcObject = camStream;
      sourceVideo.muted = true;
      sourceVideo.playsInline = true;
      await sourceVideo.play();

      const realW = sourceVideo.videoWidth || vSettings.width || dim.w;
      const realH = sourceVideo.videoHeight || vSettings.height || dim.h;
      const realMax = Math.max(realW, realH);
      const isAchieved4K = realMax >= 3200;

      dropzone.style.display = "none";
      canvasWrap.classList.add("visible");
      floatingBar.classList.add("visible");
      setModeUI("camera");
      setCamSubMode(camSubMode);
      enterEditorView();

      if ($("btnCamMirror")) $("btnCamMirror").classList.toggle("btn-active", camMirror);
      syncLastShotThumb();

      exifPill.textContent = `LIVE CAMERA (${camFacing === "user" ? "Trước" : "Sau"}) · ${realW}×${realH} @ ${camActualFps}fps`;
      exifPill.classList.add("visible");

      // Capture 1 frame for LUT thumbnails + silent Live AI scene/LUT suggestion
      setTimeout(() => {
        if (mode === "camera" && sourceVideo.readyState >= 2) {
          updateThumbSource(sourceVideo);
          runCameraLiveAI(false);
          renderLutGrid();
          updateCameraHud();
        }
      }, 450);

      startCameraLoop();
      if (camTargetRes === "4k" && !isAchieved4K) {
        showToast(`Camera thiết bị đạt tối đa ${realW}×${realH} @ ${camActualFps}fps trên trình duyệt này.`);
      } else {
        showToast(`Pro Camera ${isAchieved4K ? "4K UHD" : `${Math.min(realW, realH)}P`} · ${camActualFps}fps đã sẵn sàng!`);
      }
    } catch (err) {
      showToast("Không thể mở Camera: " + (err.message || "Vui lòng cấp quyền Camera."));
    } finally {
      setLoading(false);
    }
  }

  function startCameraLoop() {
    stopVideoLoop();
    applyCanvasTransformVisual();
    updateCameraHud();
    const hasVfc = typeof sourceVideo.requestVideoFrameCallback === "function";
    const tick = (now) => {
      if (mode !== "camera" || !camStream) return;
      if (renderer.updateVideoFrame(sourceVideo)) {
        renderVideoFrameFast((typeof now === "number" ? now : performance.now()) * 0.001);
      }
      if (hasVfc) videoVfcId = sourceVideo.requestVideoFrameCallback(tick);
      else videoRafId = requestAnimationFrame(tick);
    };
    if (hasVfc) videoVfcId = sourceVideo.requestVideoFrameCallback(tick);
    else videoRafId = requestAnimationFrame(tick);
  }

  function syncLastShotThumb() {
    const imgEl = $("camLastThumbImg");
    const icoEl = $("camLastThumbIco");
    if (!imgEl || !icoEl) return;
    if (photos.length > 0 && photos[photos.length - 1].thumbUrl) {
      imgEl.src = photos[photos.length - 1].thumbUrl;
      imgEl.style.display = "block";
      icoEl.style.display = "none";
    } else {
      imgEl.style.display = "none";
      icoEl.style.display = "block";
    }
  }

  function setCamSubMode(sub) {
    if (camRecorder && camRecorder.state === "recording" && sub !== "video") {
      toggleCameraRecord();
    }
    camSubMode = sub === "video" ? "video" : "photo";
    if ($("camModePhoto")) $("camModePhoto").classList.toggle("active", camSubMode === "photo");
    if ($("camModeVideo")) $("camModeVideo").classList.toggle("active", camSubMode === "video");
    if ($("btnCamShutter")) $("btnCamShutter").classList.toggle("is-video-mode", camSubMode === "video");
  }

  function stopLiveCamera() {
    if (camRecorder && camRecorder.state !== "inactive") {
      try { camRecorder.stop(); } catch (_) {}
    }
    clearInterval(camRecTimerId);
    if ($("camRecBadge")) $("camRecBadge").classList.remove("visible");
    if ($("btnCamShutter")) $("btnCamShutter").classList.remove("is-recording");
    document.body.classList.remove("cam-lut-open", "cam-pose-open");
    if ($("btnCamLutDrawer")) $("btnCamLutDrawer").classList.remove("active");
    if ($("btnCamPose")) $("btnCamPose").classList.remove("btn-active");
    if ($("btnCamAI")) $("btnCamAI").classList.remove("btn-active");
    if ($("btnCamMirror")) $("btnCamMirror").classList.remove("btn-active");
    if ($("camAiBanner")) $("camAiBanner").classList.remove("visible");
    if ($("camPoseOverlay")) $("camPoseOverlay").classList.remove("visible");
    stopVideoLoop();
    if (camStream) {
      camStream.getTracks().forEach((t) => t.stop());
      camStream = null;
    }
    if (sourceVideo.srcObject) {
      sourceVideo.srcObject = null;
    }
    camMirror = false;
  }

  async function snapCameraPhoto() {
    if (mode !== "camera" || !renderer.hasImage) return;
    if (camTimerOn) {
      const cd = $("camCountdown");
      cd.classList.add("visible");
      for (let n = 3; n >= 1; n--) {
        cd.textContent = String(n);
        await new Promise((r) => setTimeout(r, 850));
        if (mode !== "camera") { cd.classList.remove("visible"); return; }
      }
      cd.classList.remove("visible");
    }

    // Visual shutter flash
    const fl = $("camFlash");
    if (fl) {
      fl.classList.add("flash");
      setTimeout(() => fl.classList.remove("flash"), 60);
    }

    // Render clean un-split frame
    renderer.render(state, { splitEnabled: false, showOriginal: false });
    const snap = document.createElement("canvas");
    snap.width = mainCanvas.width;
    snap.height = mainCanvas.height;
    const sctx = snap.getContext("2d");
    if (camMirror) {
      sctx.translate(snap.width, 0);
      sctx.scale(-1, 1);
    }
    sctx.drawImage(mainCanvas, 0, 0);

    // Save captured photo cleanly & also add to Photos list so user can edit/watermark it right away!
    snap.toBlob(async (blob) => {
      const ts = new Date().toISOString().replace(/[:.T-]/g, "").slice(0, 14);
      const fname = `NDL_Cam_${ts}.jpg`;
      const res = await saveBlob(blob, fname);
      try {
        const { img, url } = await loadImageFromBlob(blob);
        photos.push({
          id: "cam-" + Date.now(),
          name: fname,
          isRaw: false,
          img,
          thumbUrl: url,
          exif: {
            make: /iPhone|iPad/i.test(navigator.userAgent) ? "Apple" : "NDL Studio",
            camera: /iPhone/i.test(navigator.userAgent) ? "iPhone Camera" : "Live Camera",
            width: snap.width,
            height: snap.height,
          },
        });
        syncLastShotThumb();
      } catch (_) {}
      showToast(res.where ? `Đã chụp & lưu vào ${res.where}!` : "Đã chụp & lưu ảnh Live LUT!");
    }, "image/jpeg", 0.95);
  }

  function toggleCameraRecord() {
    if (mode !== "camera" || !camStream) return;
    if (camRecorder && camRecorder.state === "recording") {
      camRecorder.stop();
      clearInterval(camRecTimerId);
      if ($("camRecBadge")) $("camRecBadge").classList.remove("visible");
      if ($("btnCamShutter")) $("btnCamShutter").classList.remove("is-recording");
      return;
    }

    const { mime: chosenMime, ext } = pickBestVideoMime();

    const recFps = Math.max(24, Math.min(60, camActualFps || camTargetFps || 30));
    const is4K = Math.max(mainCanvas.width, mainCanvas.height) >= 3200;
    const recBps = is4K ? (recFps >= 50 ? 28000000 : 20000000) : (recFps >= 50 ? 16000000 : 10000000);
    const resTag = is4K ? "4K" : `${Math.min(mainCanvas.width, mainCanvas.height)}p`;

    const outStream = mainCanvas.captureStream(recFps);
    camStream.getAudioTracks().forEach((t) => outStream.addTrack(t));

    camRecChunks = [];
    const opts = { videoBitsPerSecond: recBps };
    if (chosenMime) opts.mimeType = chosenMime;
    camRecorder = new MediaRecorder(outStream, opts);
    camRecorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) camRecChunks.push(e.data); };
    camRecorder.onstop = async () => {
      clearInterval(camRecTimerId);
      if ($("camRecBadge")) $("camRecBadge").classList.remove("visible");
      if ($("btnCamShutter")) $("btnCamShutter").classList.remove("is-recording");
      if (camRecChunks.length > 0) {
        const blob = new Blob(camRecChunks, { type: chosenMime || "video/webm" });
        const ts = new Date().toISOString().replace(/[:.T-]/g, "").slice(0, 14);
        const res = await saveBlob(blob, `NDL_${resTag}${recFps}fps_${ts}.${ext}`);
        showToast(res.where ? `Đã lưu Video vào ${res.where}!` : `Đã lưu Video ${resTag} ${recFps}fps Live LUT (.${ext})!`);
      }
    };

    camRecorder.start(1000);
    camRecStartMs = Date.now();
    if ($("camRecBadge")) {
      $("camRecBadge").textContent = "● REC 00:00";
      $("camRecBadge").classList.add("visible");
    }
    if ($("btnCamShutter")) $("btnCamShutter").classList.add("is-recording");
    camRecTimerId = setInterval(() => {
      const sec = (Date.now() - camRecStartMs) / 1000;
      if ($("camRecBadge")) $("camRecBadge").textContent = `● REC ${formatTime(sec)}`;
    }, 300);
  }

  // --- PRO CAMERA: 10 POSE GUIDES + LIVE AI + LIVE LUT SUGGESTIONS ---
  const CAM_POSES = [
    {
      id: "none",
      name: "Tắt",
      tip: "Tắt khung hướng dẫn tạo dáng",
      icon: `<line x1="4" y1="4" x2="20" y2="20"/><circle cx="12" cy="12" r="8"/>`,
      svg: "",
    },
    {
      id: "portrait-close",
      name: "Chân dung",
      tip: "Đặt mắt ngang vạch vàng 1/3 trên, nghiêng nhẹ cằm 15° cho gương mặt thanh thoát.",
      icon: `<circle cx="12" cy="8" r="4"/><path d="M5 21c1-4 4-6 7-6s6 2 7 6"/>`,
      svg: `<line x1="25" y1="150" x2="275" y2="150" stroke="rgba(251,191,36,0.45)" stroke-width="1.2" stroke-dasharray="6 5"/>
            <ellipse cx="150" cy="155" rx="46" ry="60" stroke="rgba(255,255,255,0.82)" stroke-width="2.4" fill="none"/>
            <path d="M126 212 Q150 230 174 212" stroke="rgba(255,255,255,0.65)" stroke-width="2" fill="none"/>
            <path d="M44 375 C56 286 98 250 132 238 L168 238 C202 250 244 286 256 375" stroke="rgba(255,255,255,0.82)" stroke-width="2.4" fill="none" stroke-linecap="round"/>
            <circle cx="132" cy="150" r="3" fill="rgba(251,191,36,0.8)"/><circle cx="168" cy="150" r="3" fill="rgba(251,191,36,0.8)"/>`,
    },
    {
      id: "half-cafe",
      name: "Nửa người",
      tip: "Xoay vai 30°, một tay chạm nhẹ cằm hoặc cổ áo để tạo đường nét tự nhiên.",
      icon: `<circle cx="12" cy="6" r="3"/><path d="M7 21v-7l2-4h6l2 4v7"/><path d="M15 11l-3-1"/>`,
      svg: `<ellipse cx="152" cy="112" rx="34" ry="44" stroke="rgba(255,255,255,0.82)" stroke-width="2.3" fill="none"/>
            <path d="M78 390 L94 218 C100 185 124 170 152 170 C182 170 208 188 216 220 L226 390" stroke="rgba(255,255,255,0.82)" stroke-width="2.3" fill="none" stroke-linecap="round"/>
            <path d="M206 232 L182 184 L164 152" stroke="rgba(251,191,36,0.85)" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M94 238 L78 315 L126 330" stroke="rgba(255,255,255,0.72)" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
    },
    {
      id: "full-stand",
      name: "Toàn thân",
      tip: "Bước chân trước lên 1 nhịp, dồn trọng tâm chân sau, chừa khoảng trống nhỏ dưới mũi giày.",
      icon: `<circle cx="12" cy="4" r="2.2"/><path d="M9 12l3-4 3 4"/><path d="M10 12l-2 9M14 12l3 9"/>`,
      svg: `<line x1="30" y1="418" x2="270" y2="418" stroke="rgba(251,191,36,0.45)" stroke-width="1.2" stroke-dasharray="6 5"/>
            <circle cx="152" cy="84" r="22" stroke="rgba(255,255,255,0.82)" stroke-width="2.2" fill="none"/>
            <path d="M120 124 C135 112 169 112 182 126 L176 238 L126 238 Z" stroke="rgba(255,255,255,0.78)" stroke-width="2.2" fill="none" stroke-linejoin="round"/>
            <path d="M120 128 L98 186 L116 226" stroke="rgba(255,255,255,0.72)" stroke-width="2" fill="none" stroke-linecap="round"/>
            <path d="M182 128 L200 198 L184 236" stroke="rgba(255,255,255,0.72)" stroke-width="2" fill="none" stroke-linecap="round"/>
            <path d="M134 238 L126 330 L114 414" stroke="rgba(255,255,255,0.85)" stroke-width="2.3" fill="none" stroke-linecap="round"/>
            <path d="M168 238 L182 325 L198 412" stroke="rgba(251,191,36,0.85)" stroke-width="2.3" fill="none" stroke-linecap="round"/>`,
    },
    {
      id: "sit-cafe",
      name: "Ngồi Café",
      tip: "Ngồi hơi nghiêng về phía máy, lưng thẳng, tay đặt nhẹ gần ly cà phê tạo chiều sâu.",
      icon: `<circle cx="10" cy="5" r="2.2"/><path d="M9 10v6h7l2 5"/><path d="M9 12l5 1"/>`,
      svg: `<circle cx="128" cy="112" r="24" stroke="rgba(255,255,255,0.82)" stroke-width="2.2" fill="none"/>
            <path d="M104 150 C118 140 144 142 154 156 L160 256 L108 262 Z" stroke="rgba(255,255,255,0.8)" stroke-width="2.2" fill="none" stroke-linejoin="round"/>
            <path d="M150 162 L188 214 L216 220" stroke="rgba(251,191,36,0.85)" stroke-width="2.2" fill="none" stroke-linecap="round"/>
            <path d="M116 262 L188 274 L172 396" stroke="rgba(255,255,255,0.82)" stroke-width="2.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M150 260 L210 296 L220 392" stroke="rgba(255,255,255,0.68)" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
            <rect x="206" y="218" width="24" height="28" rx="4" stroke="rgba(251,191,36,0.65)" stroke-width="1.8" fill="none"/>`,
    },
    {
      id: "look-back",
      name: "Ngoảnh đầu",
      tip: "Quay lưng 3/4 rồi ngoảnh mặt nhìn qua vai — góc chụp đường phố & hoàng hôn cực hút.",
      icon: `<circle cx="14" cy="6" r="2.5"/><path d="M8 21l2-9 4-2 3 4 1 7"/><path d="M16 6l3 1"/>`,
      svg: `<circle cx="164" cy="116" r="26" stroke="rgba(251,191,36,0.88)" stroke-width="2.3" fill="none"/>
            <path d="M98 176 C126 154 176 156 196 184 L182 325 L106 325 Z" stroke="rgba(255,255,255,0.82)" stroke-width="2.3" fill="none" stroke-linejoin="round"/>
            <path d="M116 325 L108 410 M170 325 L186 410" stroke="rgba(255,255,255,0.75)" stroke-width="2.2" fill="none" stroke-linecap="round"/>
            <path d="M174 114 L208 114" stroke="rgba(251,191,36,0.7)" stroke-width="1.8" stroke-dasharray="4 3"/>`,
    },
    {
      id: "street-walk",
      name: "Bước đi",
      tip: "Bước đi thật tự nhiên, mắt nhìn lệch sang một bên, bấm chụp khi chân sau vừa nhấc.",
      icon: `<circle cx="12" cy="4" r="2.2"/><path d="M11 8l-3 5m3-5l4 4m-4-4v6l-4 7m4-7l5 7"/>`,
      svg: `<circle cx="156" cy="86" r="21" stroke="rgba(255,255,255,0.82)" stroke-width="2.2" fill="none"/>
            <path d="M132 122 L176 124 L168 232 L126 232 Z" stroke="rgba(255,255,255,0.8)" stroke-width="2.2" fill="none"/>
            <path d="M132 128 L96 182 M176 128 L212 178" stroke="rgba(255,255,255,0.72)" stroke-width="2.1" fill="none" stroke-linecap="round"/>
            <path d="M136 232 L98 320 L78 408" stroke="rgba(251,191,36,0.85)" stroke-width="2.3" fill="none" stroke-linecap="round"/>
            <path d="M164 232 L192 318 L218 404" stroke="rgba(255,255,255,0.82)" stroke-width="2.3" fill="none" stroke-linecap="round"/>`,
    },
    {
      id: "couple",
      name: "Cặp đôi",
      tip: "Đứng sát vai nhau, đầu hơi nghiêng nhẹ vào nhau tạo khung hình ấm áp cân đối.",
      icon: `<circle cx="9" cy="7" r="2.5"/><circle cx="16" cy="9" r="2.3"/><path d="M4 21c1-5 3-7 5-7s4 2 4 7M12 21c1-4 2-6 4-6s3 2 4 6"/>`,
      svg: `<circle cx="116" cy="118" r="24" stroke="rgba(255,255,255,0.82)" stroke-width="2.2" fill="none"/>
            <path d="M62 380 L76 196 C84 166 106 154 128 156 L146 174 L144 380" stroke="rgba(255,255,255,0.82)" stroke-width="2.2" fill="none" stroke-linecap="round"/>
            <circle cx="182" cy="138" r="22" stroke="rgba(251,191,36,0.86)" stroke-width="2.2" fill="none"/>
            <path d="M150 380 L152 192 C164 174 196 174 214 198 L230 380" stroke="rgba(251,191,36,0.86)" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
    },
    {
      id: "food-flat",
      name: "Đồ ăn / SP",
      tip: "Đặt chủ thể chính vào vòng tròn tâm, phụ kiện đặt góc chéo tạo bố cục tạp chí.",
      icon: `<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2.5"/><circle cx="19" cy="5" r="1.5"/>`,
      svg: `<circle cx="150" cy="225" r="88" stroke="rgba(255,255,255,0.82)" stroke-width="2.2" fill="none"/>
            <circle cx="150" cy="225" r="56" stroke="rgba(251,191,36,0.75)" stroke-width="1.6" stroke-dasharray="6 5" fill="none"/>
            <circle cx="226" cy="116" r="28" stroke="rgba(255,255,255,0.55)" stroke-width="1.8" fill="none"/>
            <line x1="150" y1="115" x2="150" y2="335" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>
            <line x1="40" y1="225" x2="260" y2="225" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>`,
    },
    {
      id: "landscape-3rd",
      name: "Phong cảnh",
      tip: "Căn đường chân trời đúng vạch vàng 1/3 dưới (nếu trời đẹp) hoặc 1/3 trên (nếu tiền cảnh đẹp).",
      icon: `<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 15l5-5 4 4 3-3 6 4"/>`,
      svg: `<line x1="16" y1="150" x2="284" y2="150" stroke="rgba(251,191,36,0.68)" stroke-width="1.6" stroke-dasharray="8 6"/>
            <line x1="16" y1="300" x2="284" y2="300" stroke="rgba(251,191,36,0.68)" stroke-width="1.6" stroke-dasharray="8 6"/>
            <path d="M24 300 L104 226 L158 272 L212 214 L276 300" stroke="rgba(255,255,255,0.65)" stroke-width="2" fill="none" stroke-linejoin="round"/>
            <circle cx="212" cy="110" r="18" stroke="rgba(255,255,255,0.55)" stroke-width="1.8" fill="none"/>`,
    },
  ];

  function renderPosePicker() {
    const list = $("camPoseList");
    if (!list) return;
    list.innerHTML = "";
    CAM_POSES.forEach((p) => {
      const btn = document.createElement("button");
      btn.className = "cam-pose-card" + (camPoseId === p.id ? " active" : "");
      btn.innerHTML = `<svg viewBox="0 0 24 24">${p.icon}</svg><span>${p.name}</span>`;
      btn.onclick = () => setCamPose(p.id);
      list.appendChild(btn);
    });
  }

  function setCamPose(id) {
    const found = CAM_POSES.find((p) => p.id === id) || CAM_POSES[0];
    camPoseId = found.id;
    const ov = $("camPoseOverlay");
    const svg = $("camPoseSvg");
    if (svg) svg.innerHTML = found.svg || "";
    if (ov) ov.classList.toggle("visible", camPoseId !== "none");
    if ($("camPoseTip")) $("camPoseTip").textContent = found.tip;
    if ($("btnCamPose")) $("btnCamPose").classList.toggle("btn-active", camPoseId !== "none");
    renderPosePicker();
  }

  function renderCameraAiBanner(stats, appliedAuto) {
    const banner = $("camAiBanner");
    const sceneEl = $("camAiScene");
    const tipEl = $("camAiTip");
    const chipsEl = $("camAiLutChips");
    if (!banner || !stats) return;

    const tagExtra = stats.isBacklit ? " · Ngược sáng" : stats.isNight ? " · Thiếu sáng" : stats.isHazy ? " · Hơi mờ" : "";
    if (sceneEl) sceneEl.textContent = `${appliedAuto ? "✨ AI Đã cân đẹp: " : "✨ AI Nhận diện: "}${stats.sceneLabel}${tagExtra}`;

    let tip = "Bấm chọn nhanh 1 màu LUT gợi ý bên dưới để áp trực tiếp lên khung ngắm.";
    if (stats.isPortrait && stats.isBacklit) tip = "Đang ngược sáng — AI đã bật sáng mặt & mịn da. Chọn dáng Chân dung hoặc Nửa người để đẹp nhất.";
    else if (stats.isPortrait) tip = "Phát hiện Chân dung — AI tối ưu da sáng hồng tự nhiên. Thử các LUT chân dung gợi ý bên dưới!";
    else if (stats.isNight) tip = "Cảnh đêm/thiếu sáng — giữ chắc tay 1 giây khi bấm chụp, thử LUT CineStill hoặc Night Glow.";
    else if (stats.isFood) tip = "Đồ ăn/Đồ uống — đặt chủ thể ngay tâm khung tròn để ảnh nổi khối hấp dẫn nhất.";
    else if (stats.isNature || stats.isSkySea) tip = "Phong cảnh/Trời biển — căn đường chân trời theo vạch 1/3 để khung hình có chiều sâu.";
    if (tipEl) tipEl.textContent = tip;

    if (chipsEl) {
      chipsEl.innerHTML = "";
      const allLuts = window.LUTEngine.BUILTIN_LUTS || [];
      (stats.recommendedLuts || []).slice(0, 4).forEach((lutId) => {
        const meta = allLuts.find((l) => l.id === lutId);
        if (!meta) return;
        const b = document.createElement("button");
        b.className = "cam-ai-chip" + (state.lut === lutId ? " active" : "");
        b.textContent = meta.name;
        b.onclick = () => {
          state.lut = lutId;
          renderer.setCreativeLUT(getActiveCreativeLUT());
          renderNow();
          updateCameraHud();
          renderLutGrid();
          chipsEl.querySelectorAll(".cam-ai-chip:not(.is-pose-chip)").forEach((x) => x.classList.remove("active"));
          b.classList.add("active");
        };
        chipsEl.appendChild(b);
      });

      // 1-tap scene-matched Pose suggestion chip!
      const suggestedPose =
        stats.isPortrait ? "portrait-close" :
        (stats.isFood || stats.sceneType === "object") ? "food-flat" :
        stats.isLandscape ? "landscape-3rd" :
        stats.isNight ? "look-back" : "street-walk";
      const poseObj = CAM_POSES.find((p) => p.id === suggestedPose);
      if (poseObj) {
        const pb = document.createElement("button");
        pb.className = "cam-ai-chip is-pose-chip";
        pb.textContent = `Dáng: ${poseObj.name}`;
        pb.onclick = () => {
          setCamPose(suggestedPose);
          document.body.classList.remove("cam-lut-open");
          if ($("btnCamLutDrawer")) $("btnCamLutDrawer").classList.remove("active");
          document.body.classList.add("cam-pose-open");
        };
        chipsEl.appendChild(pb);
      }
    }
    banner.classList.add("visible");
  }

  async function runCameraLiveAI(applyAuto = true) {
    const src = (sourceVideo && sourceVideo.videoWidth > 0) ? sourceVideo : mainCanvas;
    if (!src || (!src.videoWidth && !src.width)) return;

    // Bonus hardware FaceDetector check when supported by browser
    let faceBox = null;
    if (typeof window.FaceDetector === "function") {
      try {
        const fd = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 2 });
        const faces = await fd.detect(src);
        if (faces && faces.length > 0) {
          const b = faces[0].boundingBox;
          const sw = src.videoWidth || src.width;
          const sh = src.videoHeight || src.height;
          faceBox = { cx: (b.x + b.width * 0.5) / sw, cy: (b.y + b.height * 0.5) / sh };
        }
      } catch (_) {}
    }

    const stats = window.AIStudio.analyzeSource(src, { faceBox });
    if (!stats) return;
    lastAiStats = stats;

    if (applyAuto) {
      const patch = window.AIStudio.computeAutoEnhance(stats);
      Object.assign(state, patch);
      if ((!state.lut || state.lut === "none") && stats.recommendedLuts && stats.recommendedLuts.length > 0) {
        state.lut = stats.recommendedLuts[0];
        state.lutIntensity = 76;
      }
      renderer.setProfileLUT(getActiveProfileLUT());
      renderer.setCreativeLUT(getActiveCreativeLUT());
      syncSlidersFromState();
      renderLutGrid();
      renderNow();
      updateCameraHud();
      pushHistory();
      if ($("btnCamAI")) $("btnCamAI").classList.add("btn-active");
      showToast(`✨ AI Live (${stats.sceneLabel} · ${stats.lightingLabel})`);
    }
    renderCameraAiBanner(stats, applyAuto);
  }

  renderPosePicker();

  if ($("btnCamRes")) {
    $("btnCamRes").onclick = () => {
      if (camRecorder && camRecorder.state === "recording") {
        showToast("Hãy dừng quay trước khi đổi độ phân giải!");
        return;
      }
      const order = ["1080p", "4k", "720p"];
      camTargetRes = order[(order.indexOf(camTargetRes) + 1) % order.length];
      if ($("hudRes")) $("hudRes").textContent = camTargetRes.toUpperCase();
      if (camStream) startLiveCamera(camFacing);
      else showToast(`Độ phân giải mục tiêu: ${camTargetRes.toUpperCase()}`);
    };
  }
  if ($("btnCamFps")) {
    $("btnCamFps").onclick = () => {
      if (camRecorder && camRecorder.state === "recording") {
        showToast("Hãy dừng quay trước khi đổi FPS!");
        return;
      }
      const order = [30, 60, 24];
      camTargetFps = order[(order.indexOf(camTargetFps) + 1) % order.length];
      camActualFps = camTargetFps;
      if ($("hudFps")) $("hudFps").textContent = String(camTargetFps);
      if (camStream) startLiveCamera(camFacing);
      else showToast(`Tốc độ khung hình mục tiêu: ${camTargetFps} FPS`);
    };
  }

  if ($("btnLiveCamTop")) $("btnLiveCamTop").onclick = () => startLiveCamera(camFacing);
  if ($("btnDropCamera")) $("btnDropCamera").onclick = () => startLiveCamera("environment");
  if ($("btnCamClose")) $("btnCamClose").onclick = () => goBackHome(false);
  if ($("btnCamGridHud")) $("btnCamGridHud").onclick = toggleGridOverlay;
  if ($("btnCamFlip")) $("btnCamFlip").onclick = () => startLiveCamera(camFacing === "environment" ? "user" : "environment");
  if ($("camModePhoto")) $("camModePhoto").onclick = () => setCamSubMode("photo");
  if ($("camModeVideo")) $("camModeVideo").onclick = () => setCamSubMode("video");
  if ($("btnCamShutter")) {
    $("btnCamShutter").onclick = () => {
      if (camSubMode === "video") toggleCameraRecord();
      else snapCameraPhoto();
    };
  }
  if ($("btnCamMirror")) {
    $("btnCamMirror").onclick = () => {
      camMirror = !camMirror;
      $("btnCamMirror").classList.toggle("btn-active", camMirror);
      applyCanvasTransformVisual();
    };
  }
  if ($("btnCamPose")) {
    $("btnCamPose").onclick = () => {
      document.body.classList.remove("cam-lut-open");
      if ($("btnCamLutDrawer")) $("btnCamLutDrawer").classList.remove("active");
      const open = document.body.classList.toggle("cam-pose-open");
      if (open && camPoseId === "none") setCamPose("portrait-close");
    };
  }
  if ($("btnCamPoseFlip")) {
    $("btnCamPoseFlip").onclick = () => {
      camPoseFlipped = !camPoseFlipped;
      if ($("camPoseSvg")) $("camPoseSvg").classList.toggle("flipped", camPoseFlipped);
      $("btnCamPoseFlip").classList.toggle("btn-active", camPoseFlipped);
    };
  }
  if ($("btnCamPoseClose")) {
    $("btnCamPoseClose").onclick = () => document.body.classList.remove("cam-pose-open");
  }
  if ($("btnCamAI")) {
    $("btnCamAI").onclick = () => runCameraLiveAI(true);
  }
  if ($("btnCamAiClose")) {
    $("btnCamAiClose").onclick = () => {
      if ($("camAiBanner")) $("camAiBanner").classList.remove("visible");
    };
  }
  if ($("btnCamLutDrawer")) {
    $("btnCamLutDrawer").onclick = () => {
      document.body.classList.remove("cam-pose-open");
      const open = document.body.classList.toggle("cam-lut-open");
      $("btnCamLutDrawer").classList.toggle("active", open);
      if (open) {
        $("panelLuts").classList.add("mob-show-luts", "mobile-open");
        $("panelLuts").classList.remove("mob-show-log");
      }
    };
  }
  if ($("btnCamLastShot")) {
    $("btnCamLastShot").onclick = () => {
      if (photos.length > 0) {
        setModeUI("photo");
        selectPhoto(photos.length - 1);
      } else {
        $("mediaInput").click();
      }
    };
  }
  if ($("sl-camEv")) {
    $("sl-camEv").addEventListener("input", (e) => {
      const v = parseFloat(e.target.value);
      state.exposure = v;
      paintSliderTrack(e.target);
      const evStr = (v > 0 ? "+" : "") + v.toFixed(1);
      if ($("val-camEv")) $("val-camEv").textContent = evStr;
      if ($("sl-exposure")) {
        $("sl-exposure").value = v;
        paintSliderTrack($("sl-exposure"));
      }
      if ($("val-exposure")) {
        $("val-exposure").textContent = formatSliderVal("exposure", v);
        $("val-exposure").classList.toggle("is-edited", Math.abs(v) > 0.001);
      }
      renderNow();
    });
    $("sl-camEv").addEventListener("change", () => pushHistory());
  }
  // Tap on viewfinder dismisses open LUT or Pose drawer on mobile camera
  mainCanvas.addEventListener("click", () => {
    if (mode === "camera") {
      if (document.body.classList.contains("cam-lut-open")) {
        document.body.classList.remove("cam-lut-open");
        if ($("btnCamLutDrawer")) $("btnCamLutDrawer").classList.remove("active");
      }
      if (document.body.classList.contains("cam-pose-open")) {
        document.body.classList.remove("cam-pose-open");
      }
    }
  });
  if ($("btnCamTimer")) {
    $("btnCamTimer").onclick = () => {
      camTimerOn = !camTimerOn;
      $("btnCamTimer").textContent = camTimerOn ? "3s ON" : "3s";
      $("btnCamTimer").classList.toggle("btn-active", camTimerOn);
    };
  }
  if ($("btnCamCinema")) {
    $("btnCamCinema").onclick = () => {
      const on = $("cinemaGuides").classList.toggle("visible");
      $("btnCamCinema").classList.toggle("btn-active", on);
    };
  }

  // --- Mobile Double-Tap 2x Zoom & Fullscreen Focus Mode ---
  let lastTapMs = 0;
  mainCanvas.addEventListener("touchend", (e) => {
    if (draggingSplit || !renderer.hasImage) return;
    const now = Date.now();
    if (now - lastTapMs < 280) {
      zoomLevel = zoomLevel > 1.1 ? 1.0 : 2.0;
      updateZoomUI();
      showToast(zoomLevel > 1.1 ? "🔍 Phóng to 2× (chạm đúp để thu về)" : "Đã thu về 100%");
    }
    lastTapMs = now;
  });

  if ($("btnFullscreen")) {
    $("btnFullscreen").onclick = () => {
      const on = document.body.classList.toggle("mode-fullscreen");
      $("btnFullscreen").classList.toggle("btn-active", on);
    };
  }

  // --- Built-in Sample Photo & Sample Video Generators ---
  function loadSamplePhoto() {
    const c = document.createElement("canvas");
    c.width = 1440;
    c.height = 960;
    const ctx = c.getContext("2d");

    const sky = ctx.createLinearGradient(0, 0, 0, 560);
    sky.addColorStop(0, "#1d4e89");
    sky.addColorStop(0.55, "#5ea9d6");
    sky.addColorStop(0.85, "#f2b880");
    sky.addColorStop(1, "#e8885a");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 1440, 560);

    const sun = ctx.createRadialGradient(1040, 390, 20, 1040, 390, 280);
    sun.addColorStop(0, "rgba(255, 246, 214, 0.95)");
    sun.addColorStop(0.4, "rgba(255, 194, 120, 0.45)");
    sun.addColorStop(1, "rgba(255, 194, 120, 0)");
    ctx.fillStyle = sun;
    ctx.fillRect(720, 80, 640, 620);

    ctx.fillStyle = "#3a506b";
    ctx.beginPath();
    ctx.moveTo(0, 540); ctx.lineTo(260, 370); ctx.lineTo(540, 480);
    ctx.lineTo(860, 340); ctx.lineTo(1200, 460); ctx.lineTo(1440, 390);
    ctx.lineTo(1440, 600); ctx.lineTo(0, 600); ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#2d5a3c";
    ctx.beginPath();
    ctx.moveTo(0, 620); ctx.quadraticCurveTo(360, 490, 760, 580);
    ctx.quadraticCurveTo(1120, 640, 1440, 520);
    ctx.lineTo(1440, 960); ctx.lineTo(0, 960); ctx.closePath();
    ctx.fill();

    const ground = ctx.createLinearGradient(0, 640, 0, 960);
    ground.addColorStop(0, "#4a3728"); ground.addColorStop(1, "#1e1611");
    ctx.fillStyle = ground;
    ctx.fillRect(0, 690, 1440, 270);

    ctx.fillStyle = "#e0a988";
    ctx.beginPath(); ctx.arc(460, 450, 95, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#1f1a18";
    ctx.beginPath(); ctx.arc(460, 430, 102, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
    ctx.fillStyle = "#c84b31";
    ctx.beginPath(); ctx.ellipse(460, 720, 185, 210, 0, Math.PI, Math.PI * 2); ctx.fill();

    const swatches = ["#e63946", "#f4a261", "#e9c46a", "#2a9d8f", "#264653", "#a8dadc", "#f1faee", "#d4a373"];
    swatches.forEach((col, i) => { ctx.fillStyle = col; ctx.fillRect(920 + i * 56, 860, 48, 48); });
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.font = "600 22px system-ui, sans-serif";
    ctx.fillText("SONY ZV-E10 SAMPLE · 50+ LUTs & AI STUDIO", 56, 900);

    c.toBlob(async (blob) => {
      const { img, url } = await loadImageFromBlob(blob);
      photos.push({
        id: "sample-" + Date.now(),
        name: "ZV-E10_Sample.jpg",
        isRaw: false,
        img,
        thumbUrl: url,
        exif: { camera: "ZV-E10 (Mẫu)", focal: "35mm", aperture: "f/1.8", shutter: "1/500s", iso: "ISO 100" },
      });
      setModeUI("photo");
      selectPhoto(photos.length - 1);
      showToast("Đã tải ảnh mẫu! Hãy thử AI Auto hoặc 50 LUTs bên trái.");
    }, "image/jpeg", 0.95);
  }

  async function loadSampleVideo() {
    setLoading(true, "Đang tạo Video mẫu 4 giây (60fps)...");
    try {
      const c = document.createElement("canvas");
      c.width = 960;
      c.height = 540;
      const ctx = c.getContext("2d");
      const stream = c.captureStream(30);
      const rec = new MediaRecorder(stream);
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      const done = new Promise((r) => (rec.onstop = r));
      rec.start();

      const start = performance.now();
      await new Promise((resolve) => {
        const draw = (now) => {
          const t = (now - start) / 1000;
          if (t >= 3.5) { resolve(); return; }
          const sky = ctx.createLinearGradient(0, 0, 0, 360);
          sky.addColorStop(0, "#1d4e89");
          sky.addColorStop(0.7, "#f2b880");
          sky.addColorStop(1, "#e76f51");
          ctx.fillStyle = sky;
          ctx.fillRect(0, 0, 960, 540);

          // Moving sunset sun
          const sx = 220 + t * 140;
          const sy = 210 + Math.sin(t) * 25;
          const sun = ctx.createRadialGradient(sx, sy, 15, sx, sy, 140);
          sun.addColorStop(0, "#fff7d6");
          sun.addColorStop(0.45, "rgba(255,180,100,0.5)");
          sun.addColorStop(1, "rgba(255,180,100,0)");
          ctx.fillStyle = sun;
          ctx.fillRect(0, 0, 960, 540);

          // Parallax hills
          ctx.fillStyle = "#2b4c5e";
          ctx.beginPath();
          ctx.moveTo(0, 350);
          ctx.lineTo(300 - t * 25, 240);
          ctx.lineTo(660 - t * 25, 320);
          ctx.lineTo(960, 260);
          ctx.lineTo(960, 540); ctx.lineTo(0, 540); ctx.closePath();
          ctx.fill();

          ctx.fillStyle = "#2d5a3c";
          ctx.beginPath();
          ctx.moveTo(0, 420);
          ctx.quadraticCurveTo(480 - t * 40, 330, 960, 400);
          ctx.lineTo(960, 540); ctx.lineTo(0, 540); ctx.closePath();
          ctx.fill();

          ctx.fillStyle = "rgba(255,255,255,0.85)";
          ctx.font = "700 22px system-ui, sans-serif";
          ctx.fillText(`SONY ZV-E10 VIDEO TEST · ${t.toFixed(1)}s`, 36, 495);

          requestAnimationFrame(draw);
        };
        requestAnimationFrame(draw);
      });

      rec.stop();
      await done;
      const blob = new Blob(chunks, { type: rec.mimeType || "video/webm" });
      loadVideoBlob(blob, "ZV-E10_Sample_Clip.webm");
      showToast("🎬 Đã tạo Video mẫu! Bấm ▶ Phát rồi đổi LUT trực tiếp.");
    } catch (err) {
      showToast("Không thể tạo video mẫu: " + err.message);
    } finally {
      setLoading(false);
    }
  }

  // --- Cloud Sync (Cloudflare KV) + Local Persistence ---
  let userSettings = JSON.parse(
    localStorage.getItem("zve10_settings") ||
      '{"author":"","watermark":"sony-glass","fitFrame":"none","brand":"auto","modelOverride":""}'
  );

  function syncSettingsUI() {
    if ($("expAuthor")) $("expAuthor").value = userSettings.author || "";
    if ($("expWatermark")) $("expWatermark").value = userSettings.watermark || "sony-glass";
    if ($("expFitFrame")) $("expFitFrame").value = userSettings.fitFrame || "none";
    if ($("expBrand")) $("expBrand").value = userSettings.brand || "auto";
    if ($("expModel")) $("expModel").value = userSettings.modelOverride || "";
  }

  async function pushCloudState() {
    localStorage.setItem("zve10_presets", JSON.stringify(presets));
    localStorage.setItem("zve10_favs", JSON.stringify([...favorites]));
    localStorage.setItem("zve10_settings", JSON.stringify(userSettings));
    try {
      const res = await fetch(window.ndlCloudApi("/api/sync/state"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ presets, favs: [...favorites], settings: userSettings }),
      });
      if (res.ok && $("cloudBadge")) $("cloudBadge").textContent = "☁️ Đã lưu";
    } catch (_) {}
  }

  async function pullCloudSync() {
    try {
      const res = await fetch(window.ndlCloudApi("/api/sync"));
      if (!res.ok) return;
      const data = await res.json();
      if (!data.ok) return;
      if (Array.isArray(data.presets) && data.presets.length) {
        presets = data.presets;
        localStorage.setItem("zve10_presets", JSON.stringify(presets));
        renderPresets();
      }
      if (Array.isArray(data.favs) && data.favs.length) {
        favorites = new Set(data.favs);
        localStorage.setItem("zve10_favs", JSON.stringify([...favorites]));
      }
      if (data.settings) {
        userSettings = { ...userSettings, ...data.settings };
        localStorage.setItem("zve10_settings", JSON.stringify(userSettings));
        syncSettingsUI();
      }
      for (const c of data.cubes || []) {
        if (customLuts.some((x) => x.filename === c.filename)) continue;
        try {
          const parsed = window.LUTEngine.parseCubeLUT(c.text);
          customLuts.push({
            id: "custom:" + c.filename,
            filename: c.filename,
            name: parsed.title || c.filename.replace(/\.cube$/i, ""),
            lutData: parsed,
          });
          saveLocalCube(c.filename, c.text);
        } catch (_) {}
      }
      if ($("cloudBadge")) $("cloudBadge").textContent = "☁️ Cloud";
      renderLutGrid();
    } catch (_) {
      if ($("cloudBadge")) $("cloudBadge").style.display = "none";
    }
  }

  // --- Custom .cube LUT Persistence ---
  function saveLocalCube(filename, text) {
    try {
      const store = JSON.parse(localStorage.getItem("zve10_custom_cubes") || "{}");
      store[filename] = text;
      localStorage.setItem("zve10_custom_cubes", JSON.stringify(store));
    } catch (_) {}
  }

  function removeLocalCube(filename) {
    try {
      const store = JSON.parse(localStorage.getItem("zve10_custom_cubes") || "{}");
      delete store[filename];
      localStorage.setItem("zve10_custom_cubes", JSON.stringify(store));
    } catch (_) {}
  }

  function loadLocalCubes() {
    try {
      const store = JSON.parse(localStorage.getItem("zve10_custom_cubes") || "{}");
      for (const [filename, text] of Object.entries(store)) {
        if (customLuts.some((c) => c.filename === filename)) continue;
        try {
          const parsed = window.LUTEngine.parseCubeLUT(text);
          customLuts.push({
            id: "custom:" + filename,
            filename,
            name: parsed.title || filename.replace(/\.cube$/i, ""),
            lutData: parsed,
          });
        } catch (_) {}
      }
    } catch (_) {}
  }

  function isLocalhostEnv() {
    const h = window.location.hostname;
    return window.location.protocol === "http:" && (h === "localhost" || h === "127.0.0.1" || /^192\.168\.|^10\./.test(h));
  }

  async function loadServerCustomLuts() {
    loadLocalCubes();
    if (!isLocalhostEnv()) {
      renderLutGrid();
      return;
    }
    try {
      const res = await fetch("/api/luts");
      if (res.ok) {
        const data = await res.json();
        for (const item of data.luts || []) {
          if (customLuts.some((c) => c.filename === item.filename)) continue;
          const textRes = await fetch(`/api/luts/${encodeURIComponent(item.filename)}`);
          if (!textRes.ok) continue;
          const text = await textRes.text();
          try {
            const parsed = window.LUTEngine.parseCubeLUT(text);
            customLuts.push({
              id: "custom:" + item.filename,
              filename: item.filename,
              name: parsed.title || item.name,
              lutData: parsed,
            });
          } catch (_) {}
        }
      }
    } catch (_) {}
    renderLutGrid();
  }

  async function importCubeFile(file) {
    try {
      const text = await file.text();
      const parsed = window.LUTEngine.parseCubeLUT(text);
      let filename = file.name;
      saveLocalCube(filename, text);
      try {
        await fetch(window.ndlCloudApi(`/api/sync/cube?name=${encodeURIComponent(file.name)}`), { method: "POST", body: text });
      } catch (_) {}
      if (isLocalhostEnv()) {
        try {
          const res = await fetch(`/api/luts/upload?name=${encodeURIComponent(file.name)}`, { method: "POST", body: text });
          if (res.ok) filename = (await res.json()).filename;
        } catch (_) {}
      }

      const id = "custom:" + filename;
      customLuts = customLuts.filter((c) => c.id !== id);
      customLuts.push({ id, filename, name: parsed.title || filename.replace(/\.cube$/i, ""), lutData: parsed });
      state.lut = id;
      renderer.setCreativeLUT(parsed);
      renderLutGrid();
      renderNow();
      pushHistory();
      showToast(`Đã nạp LUT .cube: ${filename}`);
    } catch (err) {
      showToast("File .cube không hợp lệ: " + err.message);
    }
  }

  // --- Before / After Split, Dual LUT Compare, Clipping Alert & Hold Original ---
  function updateDualLutLabels() {
    const leftName = getLutNameById(compareLutId);
    const rightName = getLutNameById(state.lut);
    if ($("dualLeftName")) $("dualLeftName").textContent = leftName;
    if ($("dualRightName")) $("dualRightName").textContent = rightName;
    if (dualCompare) {
      tagBefore.textContent = leftName;
      tagAfter.textContent = rightName;
    } else {
      tagBefore.textContent = "GỐC";
      tagAfter.textContent = "SAU CHỈNH";
    }
  }

  function updateSplitUI() {
    const showDivider = splitEnabled || dualCompare;
    splitLine.classList.toggle("visible", showDivider);
    tagBefore.style.display = showDivider ? "block" : "none";
    tagAfter.style.display = showDivider ? "block" : "none";
    splitLine.style.left = `${splitPos * 100}%`;
    $("btnSplit").classList.toggle("btn-active", splitEnabled && !dualCompare);
    if ($("btnDualLut")) $("btnDualLut").classList.toggle("btn-active", dualCompare);
    if ($("dualLutBar")) $("dualLutBar").classList.toggle("visible", dualCompare);
    updateDualLutLabels();
    renderNow();
  }

  $("btnSplit").onclick = () => {
    dualCompare = false;
    splitEnabled = !splitEnabled;
    updateSplitUI();
  };

  if ($("btnDualLut")) {
    $("btnDualLut").onclick = () => {
      if (!renderer.hasImage) return;
      if (!dualCompare) {
        splitEnabled = false;
        dualCompare = true;
        compareLutId = state.lut || "none";
        renderer.setCompareLUT(getLutDataById(compareLutId));
        splitPos = 0.5;
        updateSplitUI();
        showToast("So sánh 2 LUT: Bên trái đã khóa màu cũ — hãy chọn 1 LUT khác để so bên phải!");
      } else {
        dualCompare = false;
        updateSplitUI();
      }
    };
  }
  if ($("btnDualSwap")) {
    $("btnDualSwap").onclick = () => {
      if (!dualCompare) return;
      const tmp = compareLutId;
      compareLutId = state.lut || "none";
      state.lut = tmp;
      renderer.setCompareLUT(getLutDataById(compareLutId));
      renderer.setCreativeLUT(getActiveCreativeLUT());
      renderLutGrid();
      updateSplitUI();
    };
  }
  if ($("btnDualClose")) {
    $("btnDualClose").onclick = () => {
      dualCompare = false;
      updateSplitUI();
    };
  }

  function toggleClippingWarn() {
    clippingWarn = !clippingWarn;
    if ($("btnClipping")) $("btnClipping").classList.toggle("btn-active", clippingWarn);
    renderNow();
    showToast(clippingWarn ? "Cảnh báo cháy sáng (Đỏ) & mất chi tiết tối (Xanh) — nhấn J để tắt." : "Đã tắt cảnh báo cháy sáng.");
  }
  if ($("btnClipping")) $("btnClipping").onclick = toggleClippingWarn;

  let draggingSplit = false;
  function updateSplitFromClientX(clientX) {
    const rect = canvasWrap.getBoundingClientRect();
    splitPos = Math.max(0.02, Math.min(0.98, (clientX - rect.left) / rect.width));
    splitLine.style.left = `${splitPos * 100}%`;
    renderNow();
  }
  splitLine.addEventListener("pointerdown", (e) => { draggingSplit = true; splitLine.setPointerCapture(e.pointerId); });
  window.addEventListener("pointermove", (e) => { if (draggingSplit) updateSplitFromClientX(e.clientX); });
  window.addEventListener("pointerup", () => (draggingSplit = false));

  const btnHold = $("btnHoldOrig");
  const startHold = () => {
    showOriginal = true;
    btnHold.classList.add("btn-active");
    if ($("tagOrigHold")) $("tagOrigHold").classList.add("visible");
    renderNow();
  };
  const endHold = () => {
    if (!showOriginal) return;
    showOriginal = false;
    btnHold.classList.remove("btn-active");
    if ($("tagOrigHold")) $("tagOrigHold").classList.remove("visible");
    renderNow();
  };
  btnHold.addEventListener("pointerdown", startHold);
  window.addEventListener("pointerup", endHold);
  window.addEventListener("pointercancel", endHold);

  // --- Personal Saved Presets ---
  function renderPresets() {
    const list = $("presetList");
    if (!presets.length) {
      list.innerHTML = `<div style="font-size:11.5px; color:var(--text-2);">Chưa có công thức nào được lưu.</div>`;
      return;
    }
    list.innerHTML = "";
    presets.forEach((p, idx) => {
      const row = document.createElement("div");
      row.className = "preset-row";
      row.innerHTML = `<span style="font-weight:600; font-size:12px;">${p.name}</span>
        <button class="btn btn-sm" style="padding:2px 6px;" title="Xóa">×</button>`;
      row.onclick = () => {
        state = { ...DEFAULT_STATE, ...p.state };
        renderer.setProfileLUT(getActiveProfileLUT());
        renderer.setCreativeLUT(getActiveCreativeLUT());
        syncSlidersFromState();
        renderProfiles();
        renderLutGrid();
        renderNow();
        pushHistory();
        showToast(`Đã áp dụng công thức: ${p.name}`);
      };
      row.querySelector("button").onclick = (e) => {
        e.stopPropagation();
        presets.splice(idx, 1);
        pushCloudState();
        renderPresets();
      };
      list.appendChild(row);
    });
  }

  $("btnSavePreset").onclick = () => {
    const name = prompt("Đặt tên công thức màu (VD: Chân dung Đà Lạt):");
    if (!name || !name.trim()) return;
    presets.unshift({ name: name.trim(), state: JSON.parse(JSON.stringify(state)) });
    pushCloudState();
    renderPresets();
    showToast("☁️ Đã lưu & đồng bộ công thức màu!");
  };

  // --- Export Modal ---
  $("expQuality").addEventListener("input", (e) => { $("expQualVal").textContent = e.target.value + "%"; });

  // --- Live Visual Export Watermark & Fit Frame Preview ---
  function updateExportPreview() {
    const prevCanvas = $("expPreviewCanvas");
    if (!prevCanvas || !renderer.hasImage || mode === "video") return;
    renderer.render(state, { splitEnabled: false, showOriginal: false });
    const rawOut = renderer.exportCanvas(state.crop, state.rotation, false);

    // Downscale to crisp fast preview (~520px long edge) before stamping watermark/fit frame
    const maxEdge = 520;
    const sc = Math.min(1, maxEdge / Math.max(rawOut.width, rawOut.height));
    const mini = document.createElement("canvas");
    mini.width = Math.max(1, Math.round(rawOut.width * sc));
    mini.height = Math.max(1, Math.round(rawOut.height * sc));
    mini.getContext("2d").drawImage(rawOut, 0, 0, mini.width, mini.height);

    const wmStyle = $("expWatermark") ? $("expWatermark").value : "none";
    const fitFrame = $("expFitFrame") ? $("expFitFrame").value : "none";
    const brand = $("expBrand") ? $("expBrand").value : "auto";
    const modelOverride = $("expModel") ? $("expModel").value.trim() : "";
    const author = $("expAuthor") ? $("expAuthor").value.trim() : "";

    const stamped =
      (wmStyle !== "none" || fitFrame !== "none") && window.WatermarkEngine
        ? window.WatermarkEngine.applyWatermark(mini, {
            style: wmStyle,
            fitFrame,
            brand,
            modelOverride,
            exif: photos[activePhotoIdx]?.exif || {},
            author,
          })
        : mini;

    prevCanvas.width = stamped.width;
    prevCanvas.height = stamped.height;
    prevCanvas.getContext("2d").drawImage(stamped, 0, 0);

    // Estimate real full-res dimensions & file size (from original native photo resolution!)
    const sizeBadge = $("expSizeInfo");
    if (sizeBadge) {
      const nativeImg = photos[activePhotoIdx]?.img;
      const fullW = nativeImg ? nativeImg.naturalWidth : rawOut.width;
      const fullH = nativeImg ? nativeImg.naturalHeight : rawOut.height;
      const upscale2x = $("expUpscale2x") && $("expUpscale2x").checked;
      const sc2 = upscale2x ? Math.min(2.0, 4096 / Math.max(fullW, fullH)) : 1.0;
      const outW = Math.round(fullW * Math.max(1, sc2));
      const outH = Math.round(fullH * Math.max(1, sc2));
      const fmt = $("expFormat") ? $("expFormat").value : "image/jpeg";
      const qual = ($("expQuality") ? parseInt($("expQuality").value, 10) : 95) / 100;
      const bpp = fmt === "image/png" ? 1.8 : fmt === "image/webp" ? 0.22 * qual : 0.34 * qual;
      const mb = Math.max(0.1, (outW * outH * bpp) / (1024 * 1024));
      sizeBadge.textContent = `${outW}×${outH} px · ~${mb.toFixed(1)} MB`;
    }
    renderNow();
  }

  ["expFitFrame", "expWatermark", "expBrand", "expFormat", "expUpscale2x"].forEach((id) => {
    if ($(id)) $(id).addEventListener("change", updateExportPreview);
  });
  ["expModel", "expAuthor", "expQuality"].forEach((id) => {
    if ($(id)) $(id).addEventListener("input", updateExportPreview);
  });

  $("btnExport").onclick = () => {
    if (!renderer.hasImage) {
      showToast("Hãy mở ảnh hoặc video trước khi xuất!");
      return;
    }
    const isVid = mode === "video";
    $("expPhotoSection").style.display = isVid ? "none" : "block";
    $("expVideoSection").style.display = isVid ? "block" : "none";
    $("exportModalTitle").textContent = isVid ? "Xuất Video đã áp 3D LUT" : "Xuất Ảnh & Khung Watermark";

    if (!isVid) {
      const batchBtn = $("btnDoExportBatch");
      const pickedPhotos = photos.filter((p) => p.picked);
      if (photos.length > 1) {
        batchBtn.style.display = "inline-flex";
        batchBtn.textContent = pickedPhotos.length > 0
          ? `★ Xuất hàng loạt ${pickedPhotos.length} ảnh đã chấm sao`
          : `📦 Xuất hàng loạt tất cả ${photos.length} ảnh`;
      } else {
        batchBtn.style.display = "none";
      }
      updateExportPreview();
    }
    $("exportModal").classList.add("visible");
  };
  $("btnCloseExport").onclick = () => $("exportModal").classList.remove("visible");

  // --- UNIVERSAL EXPORT DESTINATION ENGINE (PC Folder Picker + IndexedDB + iPhone/Android Share-to-Files) ---
  let exportDirHandle = null;
  let exportDestMode = localStorage.getItem("ndl_export_dest") || "download";

  function openFsDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error("no-idb")); return; }
      const req = indexedDB.open("ndl_studio_fs", 1);
      req.onupgradeneeded = () => { req.result.createObjectStore("handles"); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function idbSaveDirHandle(handle) {
    try {
      const db = await openFsDb();
      const tx = db.transaction("handles", "readwrite");
      tx.objectStore("handles").put(handle, "exportDir");
    } catch (_) {}
  }
  async function idbLoadDirHandle() {
    try {
      const db = await openFsDb();
      return await new Promise((resolve) => {
        const tx = db.transaction("handles", "readonly");
        const r = tx.objectStore("handles").get("exportDir");
        r.onsuccess = () => resolve(r.result || null);
        r.onerror = () => resolve(null);
      });
    } catch (_) { return null; }
  }
  async function idbClearDirHandle() {
    try {
      const db = await openFsDb();
      const tx = db.transaction("handles", "readwrite");
      tx.objectStore("handles").delete("exportDir");
    } catch (_) {}
  }

  async function ensureDirPermission(handle) {
    if (!handle) return false;
    try {
      if (handle.queryPermission && (await handle.queryPermission({ mode: "readwrite" })) === "granted") return true;
      if (handle.requestPermission && (await handle.requestPermission({ mode: "readwrite" })) === "granted") return true;
    } catch (_) {}
    return false;
  }

  function updateExportDestUI() {
    const sel = $("expDestMode");
    const badge = $("expDirBadge");
    const pickBtn = $("btnPickExportDir");
    const clearBtn = $("btnClearExportDir");
    const hint = $("expDestHint");
    if (sel) sel.value = exportDestMode;
    if (badge) {
      if (exportDestMode === "folder" && exportDirHandle) {
        badge.textContent = `📁 ${exportDirHandle.name}`;
        badge.classList.add("is-folder");
      } else if (exportDestMode === "folder") {
        badge.textContent = typeof window.showSaveFilePicker === "function" ? "Hỏi thư mục mỗi lần lưu" : "Chưa chọn thư mục";
        badge.classList.remove("is-folder");
      } else if (exportDestMode === "share") {
        badge.textContent = "📱 Lưu vào Tệp / Ảnh";
        badge.classList.add("is-folder");
      } else {
        badge.textContent = "Mặc định (Downloads)";
        badge.classList.remove("is-folder");
      }
    }
    if (clearBtn) clearBtn.style.display = exportDirHandle ? "inline-flex" : "none";
    if (pickBtn) {
      pickBtn.textContent = typeof window.showDirectoryPicker === "function"
        ? (exportDirHandle ? "Đổi thư mục" : "Chọn thư mục")
        : "Chọn nơi lưu (ĐT)";
    }
    if (hint) {
      if (exportDestMode === "folder" && exportDirHandle) {
        hint.textContent = `Mọi ảnh, video & xuất hàng loạt sẽ lưu thẳng vào thư mục "${exportDirHandle.name}" không cần hỏi lại.`;
      } else if (exportDestMode === "share") {
        hint.textContent = `Khi bấm Xuất trên iPhone/Android sẽ hiện bảng hệ thống: chọn "Lưu vào Tệp" (chọn bất kỳ thư mục nào) hoặc "Lưu hình ảnh" vào Album Ảnh.`;
      } else {
        hint.textContent = `Tự động tải nhanh vào thư mục Downloads của trình duyệt. Bấm "Chọn thư mục" để lưu vào vị trí riêng.`;
      }
    }
  }

  async function pickExportFolder() {
    if (typeof window.showDirectoryPicker === "function") {
      try {
        const handle = await window.showDirectoryPicker({ mode: "readwrite" });
        exportDirHandle = handle;
        exportDestMode = "folder";
        localStorage.setItem("ndl_export_dest", "folder");
        await idbSaveDirHandle(handle);
        updateExportDestUI();
        showToast(`📁 Đã chọn thư mục xuất: ${handle.name}`);
      } catch (err) {
        if (err && err.name !== "AbortError") showToast("Không thể chọn thư mục: " + err.message);
      }
      return;
    }
    // Mobile (iPhone Safari / iOS PWA / Android browsers without showDirectoryPicker) -> Native Share / Save to Files!
    if (typeof navigator.share === "function") {
      exportDestMode = "share";
      localStorage.setItem("ndl_export_dest", "share");
      updateExportDestUI();
      showToast('📱 Đã bật chế độ Chọn nơi lưu (Tệp / Album Ảnh) khi xuất file!');
      return;
    }
    if (typeof window.showSaveFilePicker === "function") {
      exportDestMode = "folder";
      localStorage.setItem("ndl_export_dest", "folder");
      updateExportDestUI();
      showToast("📁 Khi bấm Xuất sẽ mở hộp thoại chọn thư mục lưu file!");
      return;
    }
    showToast("Trình duyệt này chỉ hỗ trợ tải về thư mục Downloads mặc định.");
  }

  if ($("btnPickExportDir")) $("btnPickExportDir").onclick = pickExportFolder;
  if ($("btnClearExportDir")) {
    $("btnClearExportDir").onclick = async () => {
      exportDirHandle = null;
      exportDestMode = "download";
      localStorage.setItem("ndl_export_dest", "download");
      await idbClearDirHandle();
      updateExportDestUI();
      showToast("Đã đặt lại nơi lưu về Downloads mặc định.");
    };
  }
  if ($("expDestMode")) {
    $("expDestMode").onchange = async (e) => {
      exportDestMode = e.target.value;
      localStorage.setItem("ndl_export_dest", exportDestMode);
      updateExportDestUI();
      if (exportDestMode === "folder" && !exportDirHandle && typeof window.showDirectoryPicker === "function") {
        await pickExportFolder();
      }
    };
  }

  (async () => {
    const saved = await idbLoadDirHandle();
    if (saved) {
      exportDirHandle = saved;
      if (localStorage.getItem("ndl_export_dest") === "folder") exportDestMode = "folder";
    }
    updateExportDestUI();
  })();

  function downloadBlob(blob, filename) {
    if (typeof window.NDLSaveBlob === "function") {
      window.NDLSaveBlob(blob, filename).catch((err) => {
        showToast("Lỗi lưu tệp: " + (err?.message || err));
      });
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  async function saveBlob(blob, filename, opts = {}) {
    // 0. Native App Bridge (Android Gallery / iPhone Photos & Files / Windows Pictures)
    if (typeof window.NDLSaveBlob === "function") {
      await window.NDLSaveBlob(blob, filename, Boolean(opts.batchMode));
      return { saved: true, where: window.NDL_SAVE_LABEL || "Thư viện Ảnh (NDLStudio)" };
    }
    // 1. Direct write to chosen OS folder (PC Chrome/Edge/Opera & supported Android)
    if (exportDestMode === "folder" && !opts.forceDownload) {
      if (exportDirHandle) {
        const ok = await ensureDirPermission(exportDirHandle);
        if (ok) {
          try {
            const fh = await exportDirHandle.getFileHandle(filename, { create: true });
            const wr = await fh.createWritable();
            await wr.write(blob);
            await wr.close();
            return { saved: true, where: `📁 ${exportDirHandle.name}` };
          } catch (_) {}
        }
      } else if (typeof window.showSaveFilePicker === "function" && !opts.batchMode) {
        try {
          const fh = await window.showSaveFilePicker({ suggestedName: filename });
          const wr = await fh.createWritable();
          await wr.write(blob);
          await wr.close();
          return { saved: true, where: `📁 ${fh.name}` };
        } catch (err) {
          if (err && err.name === "AbortError") return { saved: false, cancelled: true };
        }
      }
    }

    // 2. Native Mobile Share Sheet (iPhone "Lưu vào Tệp" -> pick ANY folder, or "Lưu hình ảnh" -> Photos!)
    if (exportDestMode === "share" && !opts.forceDownload && !opts.batchMode && typeof navigator.share === "function") {
      try {
        const file = new File([blob], filename, { type: blob.type || "application/octet-stream" });
        if (!navigator.canShare || navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: filename });
          return { saved: true, where: "Tệp / Ảnh thiết bị" };
        }
      } catch (err) {
        if (err && err.name === "AbortError") return { saved: false, cancelled: true };
      }
    }

    // 3. Fallback standard browser download
    downloadBlob(blob, filename);
    return { saved: true, where: "" };
  }

  function renderCurrentPhotoToBlob() {
    const fmt = $("expFormat").value;
    const qual = parseInt($("expQuality").value, 10) / 100;
    const upscale2x = $("expUpscale2x").checked;
    const wmStyle = $("expWatermark") ? $("expWatermark").value : "none";
    const fitFrame = $("expFitFrame") ? $("expFitFrame").value : "none";
    const brand = $("expBrand") ? $("expBrand").value : "auto";
    const modelOverride = $("expModel") ? $("expModel").value.trim() : "";
    const author = $("expAuthor") ? $("expAuthor").value.trim() : "";

    // Remember watermark, fitFrame & brand preferences
    if (
      userSettings.author !== author ||
      userSettings.watermark !== wmStyle ||
      userSettings.fitFrame !== fitFrame ||
      userSettings.brand !== brand ||
      userSettings.modelOverride !== modelOverride
    ) {
      userSettings = { author, watermark: wmStyle, fitFrame, brand, modelOverride };
      pushCloudState();
    }

    const ext = fmt === "image/png" ? "png" : fmt === "image/webp" ? "webp" : "jpg";
    const activePhoto = photos[activePhotoIdx];
    const baseName = (activePhoto?.name || "NDL_Studio_Photo").replace(/\.[^.]+$/, "");
    const filename = `${baseName}${upscale2x ? "_AI2x" : "_NDL"}.${ext}`;

    // Temporarily promote to 100% NATIVE FULL RESOLUTION (e.g. 6000x4000) for razor-sharp export!
    const fullHealedSrc = (activePhoto?.img && activePhoto.healStrokes && activePhoto.healStrokes.length && window.LRPro)
      ? window.LRPro.applyHealStrokes(activePhoto.img, activePhoto.healStrokes)
      : activePhoto?.img;
    if (fullHealedSrc) {
      renderer.setImage(fullHealedSrc, 0);
    }
    renderer.render(state, { splitEnabled: false, showOriginal: false });
    let outCanvas = renderer.exportCanvas(state.crop, state.rotation, upscale2x);
    if ((wmStyle !== "none" || fitFrame !== "none") && window.WatermarkEngine) {
      outCanvas = window.WatermarkEngine.applyWatermark(outCanvas, {
        style: wmStyle,
        fitFrame,
        brand,
        modelOverride,
        exif: activePhoto?.exif || {},
        author,
      });
    }
    // Restore fast interactive proxy immediately after rendering export buffer
    if (fullHealedSrc) {
      renderer.setImage(fullHealedSrc, getInteractiveProxyLimit());
    }
    return new Promise((resolve) => {
      outCanvas.toBlob((blob) => {
        renderNow();
        resolve({ blob, filename });
      }, fmt, qual);
    });
  }

  async function exportCurrentPhoto(opts = {}) {
    const { blob, filename } = await renderCurrentPhotoToBlob();
    return await saveBlob(blob, filename, opts);
  }

  $("btnDoExportOne").onclick = async () => {
    $("exportModal").classList.remove("visible");
    if (exportDestMode === "folder" && exportDirHandle) await ensureDirPermission(exportDirHandle);
    if ($("expUpscale2x").checked) setLoading(true, "Đang xử lý AI 2× Siêu nét...");
    await new Promise((r) => setTimeout(r, 30));
    const res = await exportCurrentPhoto();
    setLoading(false);
    if (!res.cancelled) {
      showToast(res.where ? `Đã xuất ảnh vào ${res.where}!` : "Đã xuất ảnh thành công!");
    }
  };

  $("btnDoExportBatch").onclick = async () => {
    $("exportModal").classList.remove("visible");
    if (exportDestMode === "folder" && exportDirHandle) {
      await ensureDirPermission(exportDirHandle);
    }
    const savedIdx = activePhotoIdx;
    const pickedList = photos.map((p, idx) => ({ p, idx })).filter(({ p }) => p.picked);
    const targets = pickedList.length > 0 ? pickedList : photos.map((p, idx) => ({ p, idx }));
    setLoading(true, `Đang xuất hàng loạt ${targets.length} ảnh...`, 0);
    const shareFiles = [];
    try {
      for (let k = 0; k < targets.length; k++) {
        const { p, idx } = targets[k];
        setLoading(true, `Đang xuất ảnh ${k + 1}/${targets.length}...`, (k + 1) / targets.length);
        renderer.setImage(p.img);
        activePhotoIdx = idx;
        if (exportDestMode === "share" && typeof navigator.share === "function") {
          const { blob, filename } = await renderCurrentPhotoToBlob();
          shareFiles.push(new File([blob], filename, { type: blob.type || "image/jpeg" }));
        } else {
          await exportCurrentPhoto({ batchMode: true });
          await new Promise((r) => setTimeout(r, exportDestMode === "folder" && exportDirHandle ? 40 : 220));
        }
      }
      selectPhoto(savedIdx);
      if (shareFiles.length > 0) {
        setLoading(false);
        try {
          if (!navigator.canShare || navigator.canShare({ files: shareFiles })) {
            await navigator.share({ files: shareFiles, title: `NDL Studio (${shareFiles.length} ảnh)` });
            showToast(`Đã gửi ${shareFiles.length} ảnh tới Tệp / Album Ảnh!`);
            return;
          }
        } catch (err) {
          if (err && err.name === "AbortError") return;
        }
        // Fallback if multi-file share rejected
        for (const f of shareFiles) downloadBlob(f, f.name);
      }
      showToast(
        exportDestMode === "folder" && exportDirHandle
          ? `Đã lưu thẳng ${targets.length} ảnh vào 📁 ${exportDirHandle.name}!`
          : `Đã xuất xong ${targets.length} ảnh!`
      );
    } finally {
      setLoading(false);
    }
  };

  $("btnDoExportVideo").onclick = exportGradedVideo;
  $("btnDoExportFrame").onclick = () => {
    $("exportModal").classList.remove("visible");
    captureVideoFrame();
  };

  $("btnDoExportCube").onclick = async () => {
    const title = prompt("Đặt tên file .cube (VD: My_ZVE10_Film):", "My_ZVE10_Look");
    if (!title) return;
    const cubeText = renderer.bakeCubeFile(title, state, getActiveProfileLUT(), getActiveCreativeLUT(), 33);
    const fname = title.replace(/[^a-zA-Z0-9_-]/g, "_") + ".cube";
    const res = await saveBlob(new Blob([cubeText], { type: "text/plain;charset=utf-8" }), fname);
    $("exportModal").classList.remove("visible");
    if (!res.cancelled) showToast(res.where ? `Đã lưu .cube vào ${res.where}!` : "Đã xuất file 3D LUT (.cube)!");
  };

  // --- Export Current Look as Adobe Lightroom PV6 (.xmp) Preset ---
  if ($("btnDoExportXmp")) {
    $("btnDoExportXmp").onclick = async () => {
      if (!window.LightroomPack) return;
      const activeLutObj = window.LUTEngine.BUILTIN_LUTS.find((l) => l.id === state.lut) || null;
      const defaultName = activeLutObj ? activeLutObj.name : "Công Thức NDL Studio";
      const title = prompt("Đặt tên Preset Lightroom (.xmp):", defaultName);
      if (!title) return;
      const xmpText = window.LightroomPack.buildStateXmp(title, state, activeLutObj);
      const slug =
        title
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/đ/gi, "d")
          .replace(/[^a-zA-Z0-9_-]+/g, "_")
          .replace(/^_+|_+$/g, "") || "NDL_Studio_Preset";
      const res = await saveBlob(new Blob([xmpText], { type: "application/rdf+xml;charset=utf-8" }), `${slug}.xmp`);
      $("exportModal").classList.remove("visible");
      if (!res.cancelled) {
        showToast(res.where ? `Đã lưu Preset Lightroom (.xmp) vào ${res.where}!` : "Đã xuất file Preset Lightroom (.xmp)!");
      }
    };
  }

  // --- Kho 300 Preset Lightroom (.xmp) & 264 LUT (.cube) Tiếng Việt Modal ---
  let lrPackTab = "themes";
  let lrPackQuery = "";

  function renderLrPackModal() {
    const listEl = $("lrPackList");
    const pack = window.LightroomPack;
    if (!listEl || !pack) return;
    const q = lrPackQuery.trim().toLowerCase();
    listEl.innerHTML = "";

    if ($("btnLrTabThemes")) $("btnLrTabThemes").classList.toggle("btn-primary", lrPackTab === "themes");
    if ($("btnLrTabDevices")) $("btnLrTabDevices").classList.toggle("btn-primary", lrPackTab === "devices");

    if (lrPackTab === "themes") {
      const themes = pack.THEMES.filter((t) => t.id !== "15");
      const filtered = themes.filter((t) => {
        if (!q) return true;
        const looksInTheme = pack.CREATIVE_PRESETS.filter((p) => p.t === t.id)
          .map((p) => p.n)
          .join(" ");
        return `${t.group} ${looksInTheme}`.toLowerCase().includes(q);
      });
      if (!filtered.length) {
        listEl.innerHTML = `<div style="padding:14px; text-align:center; color:var(--text-2); font-size:12px;">Không tìm thấy chủ đề phù hợp.</div>`;
        return;
      }
      for (const th of filtered) {
        const count = pack.CREATIVE_PRESETS.filter((p) => p.t === th.id).length;
        const samples = pack.CREATIVE_PRESETS.filter((p) => p.t === th.id)
          .filter((_, idx) => idx % 3 === 0)
          .slice(0, 4)
          .map((p) => p.shortName.split("—")[0].trim())
          .join(" · ");
        const row = document.createElement("div");
        row.className = "lr-pack-row";
        row.innerHTML = `
          <div class="lr-pack-row-info">
            <div class="lr-pack-row-title">${th.group} <span style="color:var(--text-2); font-weight:500;">(${count} màu)</span></div>
            <div class="lr-pack-row-desc">${samples}...</div>
          </div>
          <div class="lr-pack-row-btns">
            <button class="btn btn-sm" data-act="browse">Xem màu</button>
            <button class="btn btn-sm" style="border-color:rgba(16,185,129,0.45); color:#6ee7b7;" data-act="xmp">.xmp</button>
            <button class="btn btn-sm" data-act="cube">.cube</button>
          </div>`;
        row.querySelector('[data-act="browse"]').onclick = () => {
          activeCategory = "lightroom";
          activeLrTheme = th.id;
          document.querySelectorAll("#catTabs .cat-tab").forEach((t) => t.classList.toggle("active", t.dataset.cat === "lightroom"));
          renderLrThemeRow();
          renderLutGrid();
          $("lrPackModal").classList.remove("visible");
          showToast(`Đang xem ${count} màu: ${th.group}`);
        };
        row.querySelector('[data-act="xmp"]').onclick = async () => {
          const blob = pack.buildAllPresetsZip(th.id);
          const res = await saveBlob(blob, `Preset_${th.folder}.zip`);
          if (!res.cancelled) showToast(`Đã tải ${count} Preset .xmp (${th.group})`);
        };
        row.querySelector('[data-act="cube"]').onclick = async () => {
          setLoading(true, `Đang đóng gói ${count} LUT .cube (17³)...`);
          setTimeout(async () => {
            try {
              const blob = pack.buildAllLutsZip(th.id, 17);
              const res = await saveBlob(blob, `LUT_${th.folder}_17x17x17.zip`);
              if (!res.cancelled) showToast(`Đã tải ${count} LUT .cube (${th.group})`);
            } finally {
              setLoading(false);
            }
          }, 30);
        };
        listEl.appendChild(row);
      }
    } else {
      const filtered = pack.DEVICE_PRESETS.filter((d) => {
        if (!q) return true;
        return `${d.n} ${d.d} ${d.b}`.toLowerCase().includes(q);
      });
      if (!filtered.length) {
        listEl.innerHTML = `<div style="padding:14px; text-align:center; color:var(--text-2); font-size:12px;">Không tìm thấy thiết bị phù hợp.</div>`;
        return;
      }
      for (const dev of filtered) {
        const row = document.createElement("div");
        row.className = "lr-pack-row";
        row.innerHTML = `
          <div class="lr-pack-row-info">
            <div class="lr-pack-row-title">${dev.n}</div>
            <div class="lr-pack-row-desc">${dev.d.replace(/^\[Cộng dồn\]\s*/, "")}</div>
          </div>
          <div class="lr-pack-row-btns">
            <button class="btn btn-primary btn-sm" data-act="apply">Áp live</button>
            <button class="btn btn-sm" style="border-color:rgba(16,185,129,0.45); color:#6ee7b7;" data-act="xmp">.xmp</button>
          </div>`;
        row.querySelector('[data-act="apply"]').onclick = () => {
          pack.applyDeviceToolkitToState(dev.dk, state);
          syncSlidersFromState();
          renderNow();
          pushHistory();
          $("lrPackModal").classList.remove("visible");
          showToast(`✨ Đã áp bộ cộng dồn: ${dev.shortName}`);
        };
        row.querySelector('[data-act="xmp"]').onclick = async () => {
          const xml = pack.buildXmp(dev);
          const res = await saveBlob(new Blob([xml], { type: "application/rdf+xml;charset=utf-8" }), `${dev.sl}.xmp`);
          if (!res.cancelled) showToast(`Đã tải Preset thiết bị: ${dev.sl}.xmp`);
        };
        listEl.appendChild(row);
      }
    }
  }

  function openLrPackModal() {
    if (!$("lrPackModal")) return;
    $("lrPackModal").classList.add("visible");
    renderLrPackModal();
  }

  if ($("btnLrPack")) $("btnLrPack").onclick = openLrPackModal;
  if ($("btnOpenLrPackFromExport")) {
    $("btnOpenLrPackFromExport").onclick = () => {
      $("exportModal").classList.remove("visible");
      openLrPackModal();
    };
  }
  if ($("btnCloseLrPack")) $("btnCloseLrPack").onclick = () => $("lrPackModal").classList.remove("visible");
  if ($("btnLrTabThemes")) {
    $("btnLrTabThemes").onclick = () => {
      lrPackTab = "themes";
      renderLrPackModal();
    };
  }
  if ($("btnLrTabDevices")) {
    $("btnLrTabDevices").onclick = () => {
      lrPackTab = "devices";
      renderLrPackModal();
    };
  }
  if ($("lrPackSearch")) {
    $("lrPackSearch").addEventListener("input", (e) => {
      lrPackQuery = e.target.value || "";
      renderLrPackModal();
    });
  }
  if ($("btnLrDlAllXmp")) {
    $("btnLrDlAllXmp").onclick = async () => {
      if (!window.LightroomPack) return;
      const blob = window.LightroomPack.buildAllPresetsZip("all");
      const res = await saveBlob(blob, "1_Bo_300_Preset_Lightroom_Tieng_Viet.zip");
      if (!res.cancelled) showToast("📦 Đã tải trọn bộ 300 Preset Lightroom (.zip)!");
    };
  }
  if ($("btnLrDlAllCube")) {
    $("btnLrDlAllCube").onclick = async () => {
      if (!window.LightroomPack) return;
      setLoading(true, "Đang tạo gói 264 LUT 3D (.cube 17³)...");
      setTimeout(async () => {
        try {
          const blob = window.LightroomPack.buildAllLutsZip("all", 17);
          const res = await saveBlob(blob, "2_Bo_264_LUT_Dien_Thoai_CapCut_17x17x17.zip");
          if (!res.cancelled) showToast("📦 Đã tải trọn bộ 264 LUT (.cube 17³)!");
        } finally {
          setLoading(false);
        }
      }, 40);
    };
  }

  // --- Phone QR Modal ---
  async function fetchServerInfo() {
    if (!isLocalhostEnv()) return;
    try {
      const res = await fetch("/api/info");
      if (res.ok) serverInfo = await res.json();
    } catch (_) {}
  }

  $("btnPhone").onclick = async () => {
    const isNativeShell = Boolean(window.NDL_NATIVE) || window.location.protocol === "ndlstudio:" || window.location.protocol === "file:";
    const isPublicWeb = !isNativeShell && (window.location.protocol === "https:" || (!window.location.hostname.includes("localhost") && !window.location.hostname.startsWith("127.")));
    if (!isPublicWeb && !isNativeShell && !serverInfo) await fetchServerInfo();
    const url = isNativeShell
      ? (window.NDL_CLOUD_ORIGIN || "https://ndlstudio.ndl16022001.workers.dev/")
      : (isPublicWeb ? window.location.href : (serverInfo?.mobile_url || window.location.origin));
    $("phoneUrlBox").textContent = url;
    $("qrWrap").innerHTML = `<img src="https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(url)}"
      width="180" height="180" alt="QR Code" onerror="this.parentElement.style.display='none'" />`;
    $("phoneModal").classList.add("visible");
  };
  $("btnClosePhone").onclick = () => $("phoneModal").classList.remove("visible");
  $("btnCopyUrl").onclick = async () => {
    const url = $("phoneUrlBox").textContent;
    try { await navigator.clipboard.writeText(url); showToast("Đã sao chép đường link!"); } catch (_) { showToast(url); }
  };

  // --- SONY ZV-E10 + KIT 16-50MM OSS PRO FIELD GUIDE ---
  const ZVE10_GUIDES = [
    {
      id: "portrait-out",
      label: "Chân dung ngoài trời",
      lut: "zve10-canon-skin",
      sonySkinFix: true,
      specs: [
        ["Chế độ chụp", "A (Ưu tiên khẩu độ) · RAW+JPEG"],
        ["Tiêu cự & Khẩu", "Zoom 45–50mm · Khẩu f/5.6 (xóa phông tốt nhất trên Kit)"],
        ["Tốc độ & ISO", "Tốc tối thiểu 1/250s · ISO Auto (100–800)"],
        ["Lấy nét & Đo sáng", "AF-C + Eye AF (Người) · Đo sáng Multi"],
        ["Cân bằng trắng", "AWB (Ưu tiên Trắng) · Shift B1 M1 (tránh ám xanh lá)"],
        ["Creative Style", "Portrait (Contrast -1, Sat 0, Sharp +1) · Soft Skin Low"],
      ],
      tip: "Mẹo vàng ZV-E10 + Kit 16-50mm: Luôn zoom lên 45–50mm và đứng cách mẫu ~2m, nền phía sau xa mẫu >3m để xóa phông tự nhiên nhất. Về app bật thêm Fix Lens 16-50mm + Xóa phông f/2.0 là ra chất ống G Master!",
    },
    {
      id: "sunset",
      label: "Ngược nắng / Hoàng hôn",
      lut: "zve10-saigon-golden-hour",
      sonySkinFix: true,
      specs: [
        ["Chế độ chụp", "A hoặc M · Bắt buộc bật RAW (.ARW) để cứu sáng"],
        ["Bù sáng EV", "Giảm -0.7 đến -1.0 EV để không cháy nắng vàng trên trời"],
        ["Tiêu cự & Khẩu", "35–50mm · f/5.6 · Bật chống rung OSS"],
        ["ISO & Tốc", "ISO 100 · Tốc 1/500s – 1/1600s"],
        ["Cân bằng trắng", "Daylight (5500K) hoặc Cloudy (6200K) để giữ trọn nắng vàng"],
        ["D-Range Opt", "DRO Lv3 (cứu tối khuôn mặt khi chụp ngược nắng)"],
      ],
      tip: "Mẹo chụp ngược nắng: Đừng dùng AWB (máy sẽ khử mất màu nắng vàng). Chụp tối hơn mặt 1 chút (-0.7 EV) để giữ trọn mây vàng, vào NDL Studio kéo Shadows +28 và Face Relight +25 là đẹp mê ly!",
    },
    {
      id: "cafe",
      label: "Quán Café / Đèn vàng",
      lut: "zve10-cafe-brown-film",
      sonySkinFix: true,
      specs: [
        ["Chế độ chụp", "A · Tiêu cự 16–24mm (để giữ khẩu lớn nhất f/3.5–f/4.0)"],
        ["Tốc độ & ISO", "Tốc min 1/60s (nhờ chống rung OSS) · ISO Auto (100–3200)"],
        ["Cân bằng trắng", "4200K – 4800K (hoặc AWB ưu tiên Trắng để da không ám cam)"],
        ["Lấy nét", "Flexible Spot S + Eye AF (chạm màn hình lấy nét ly/mặt)"],
        ["Ánh sáng", "Cho mẫu ngồi gần cửa sổ sáng tự nhiên, quay mặt hướng ra sáng"],
        ["Creative Style", "Standard hoặc Neutral (Contrast -1) dễ hậu kỳ LUT"],
      ],
      tip: "Ống Kit 16-50mm mở lớn nhất f/3.5 ở 16mm và khép f/5.6 ở 50mm. Trong quán tối, ưu tiên tiêu cự 18–28mm để thu sáng gấp đôi, về app dùng LUT ZV-E10 Quán Café hoặc Hàn Quốc Trong Veo + Khử nhiễu ISO ~25!",
    },
    {
      id: "night",
      label: "Chụp đêm / Phố đèn",
      lut: "zve10-night-clean-city",
      sonySkinFix: false,
      specs: [
        ["Chế độ chụp", "M hoặc S · Tốc 1/40s – 1/60s (giữ chắc tay, bật OSS)"],
        ["Khẩu & Tiêu cự", "16–24mm · f/3.5 – f/4.0 (ưu tiên khẩu mở tối đa)"],
        ["ISO", "ISO 1600 – 3200 (tránh vượt 6400 để giữ chi tiết sạch)"],
        ["Đo sáng", "Highlight (bảo vệ bảng hiệu đèn Neon không bị cháy trắng)"],
        ["Cân bằng trắng", "3600K – 4200K (tạo nền đêm xanh lạnh điện ảnh)"],
        ["Hậu kỳ NDL", "Bật Black Pro-Mist +22 & Film Halation +20 + Denoise 45"],
      ],
      tip: "Chế độ đo sáng Highlight trên Sony ZV-E10 là bí kíp chụp phố đêm: đèn biển hiệu giữ nguyên màu rực rỡ, nền tối không bị nhiễu hạt. Về app áp LUT Đêm Phố Cổ hoặc CineStill 800T!",
    },
    {
      id: "landscape",
      label: "Phong cảnh / Biển",
      lut: "zve10-beach-crystal-cyan",
      sonySkinFix: false,
      specs: [
        ["Chế độ chụp", "A · Tiêu cự 16–20mm (góc rộng nhất của ống Kit)"],
        ["Khẩu độ vàng", "f/7.1 – f/8.0 (điểm nét căng nhất từ tâm ra rìa của Kit 16-50)"],
        ["ISO & Tốc", "ISO 100 · Tốc tự động theo sáng (1/250s+)"],
        ["Bù sáng EV", "-0.3 EV để bảo vệ chi tiết mây trắng & mặt nước"],
        ["Lưới bố cục", "Bật Rule of Thirds (3×3) + thước cân bằng đường chân trời"],
        ["Hậu kỳ NDL", "Bật Fix Lens Kit 16-50mm + kéo Mặt nạ Bầu Trời -25"],
      ],
      tip: "Ống Kit Sony 16-50mm nét căng nhất ở f/7.1 – f/8.0! Nhớ bật công tắc 'Fix Lens Kit 16-50mm OSS' trong NDL Studio để tự động sửa méo góc rộng ở 16mm và khử viền tím.",
    },
    {
      id: "video4k",
      label: "Quay 4K / S-Log3",
      lut: "zve10-cinema-teal-orange",
      sonySkinFix: false,
      specs: [
        ["Định dạng quay", "XAVC S 4K · 24p/30p 100M (hoặc 1080p 60p/120p slow-mo)"],
        ["Quy tắc Tốc độ", "24p → 1/50s · 30p → 1/60s · 60p → 1/125s (mượt điện ảnh)"],
        ["Picture Profile", "PP8 (S-Log3 / S-Gamut3.Cine) — quay dư sáng +1.3 EV"],
        ["ISO gốc S-Log3", "ISO 500 (hoặc 800) — tuyệt đối không để thiếu sáng khi quay Log"],
        ["Chống rung", "Active SteadyShot (hoặc Standard + Catalyst Browse)"],
        ["Hậu kỳ NDL", "Bước 1: Chọn Input Log 'Sony S-Log3' → Bước 2: Chọn LUT"],
      ],
      tip: "Nếu mới quay chưa quen chỉnh Log, chọn PP10 (HLG3) hoặc Off (Creative Style Neutral) để màu đẹp ngay. Khi quay PP8 S-Log3, mở video vào NDL Studio chọn Input Log 'S-Log3' ở cột trái trước rồi mới chọn LUT màu!",
    },
  ];

  let activeZveGuideId = ZVE10_GUIDES[0].id;
  function renderZveGuide() {
    const tabsEl = $("zveGuideTabs");
    const bodyEl = $("zveGuideBody");
    if (!tabsEl || !bodyEl) return;
    tabsEl.innerHTML = "";
    ZVE10_GUIDES.forEach((g) => {
      const btn = document.createElement("button");
      btn.className = "zve-guide-tab" + (g.id === activeZveGuideId ? " active" : "");
      btn.textContent = g.label;
      btn.onclick = () => { activeZveGuideId = g.id; renderZveGuide(); };
      tabsEl.appendChild(btn);
    });
    const cur = ZVE10_GUIDES.find((g) => g.id === activeZveGuideId) || ZVE10_GUIDES[0];
    bodyEl.innerHTML = `
      <div class="zve-guide-grid">
        ${cur.specs.map(([k, v]) => `<div class="zve-spec-card"><div class="zve-spec-lbl">${k}</div><div class="zve-spec-val">${v}</div></div>`).join("")}
      </div>
      <div class="zve-tip-box"><strong>Mẹo thực chiến:</strong> ${cur.tip}</div>
    `;
  }
  function openZveGuide() {
    renderZveGuide();
    if ($("zveGuideModal")) $("zveGuideModal").classList.add("visible");
  }
  if ($("btnZveGuideHero")) $("btnZveGuideHero").onclick = openZveGuide;
  if ($("btnZveGuidePanel")) $("btnZveGuidePanel").onclick = openZveGuide;
  if ($("btnCloseZveGuide")) $("btnCloseZveGuide").onclick = () => $("zveGuideModal").classList.remove("visible");
  if ($("btnZveApplyLut")) {
    $("btnZveApplyLut").onclick = () => {
      const cur = ZVE10_GUIDES.find((g) => g.id === activeZveGuideId) || ZVE10_GUIDES[0];
      state.lut = cur.lut;
      state.lutIntensity = 82;
      state.sonySkinFix = !!cur.sonySkinFix;
      state.kit1650Fix = true;
      if (cur.id === "video4k") state.profile = "slog3";
      renderer.setProfileLUT(getActiveProfileLUT());
      renderer.setCreativeLUT(getActiveCreativeLUT());
      syncSlidersFromState();
      renderProfiles();
      renderLutGrid();
      renderNow();
      pushHistory();
      $("zveGuideModal").classList.remove("visible");
      showToast(`Đã áp màu gợi ý ZV-E10: ${getLutNameById(cur.lut)}!`);
    };
  }

  // --- Back to Home Navigation (Button + Logo + Phone Swipe-Back / Browser Back) ---
  let inEditorView = false;

  function enterEditorView() {
    document.body.classList.remove("state-home");
    $("btnBackHome").style.display = "inline-flex";
    if (!inEditorView) {
      inEditorView = true;
      try { window.history.pushState({ view: "editor" }, ""); } catch (_) {}
    }
  }

  function goBackHome(fromPopState = false) {
    if (!inEditorView && dropzone.style.display !== "none") return;
    stopLiveCamera();
    document.body.classList.remove("mode-fullscreen", "mode-camera", "cam-lut-open", "cam-pose-open");
    document.body.classList.add("state-home");
    if ($("btnCamLutDrawer")) $("btnCamLutDrawer").classList.remove("active");
    if ($("camAiBanner")) $("camAiBanner").classList.remove("visible");
    if ($("camPoseOverlay")) $("camPoseOverlay").classList.remove("visible");
    if ($("cinemaGuides")) $("cinemaGuides").classList.remove("visible");
    if ($("cameraBar")) $("cameraBar").classList.remove("visible");
    stopVideoLoop();
    if (!sourceVideo.paused) sourceVideo.pause();
    sourceVideo.removeAttribute("src");
    sourceVideo.load();

    photos = [];
    activePhotoIdx = -1;
    renderer.hasImage = false;
    thumbSourceReady = false;
    zoomLevel = 1.0;
    splitEnabled = false;
    dualCompare = false;
    clippingWarn = false;
    filterPickedOnly = false;
    showOriginal = false;
    if ($("btnClipping")) $("btnClipping").classList.remove("btn-active");
    if ($("cropGuideOverlay")) $("cropGuideOverlay").classList.remove("visible");
    if ($("filmTools")) $("filmTools").classList.remove("visible");
    updateSplitUI();
    updateZoomUI();

    canvasWrap.classList.remove("visible");
    floatingBar.classList.remove("visible");
    videoBar.classList.remove("visible");
    filmstrip.classList.remove("visible");
    exifPill.classList.remove("visible");
    $("aiAnalysisBox").style.display = "none";
    $("btnBackHome").style.display = "none";
    dropzone.style.display = "block";

    // Reset state cleanly for next media
    state = cloneDefaultState();
    renderer.setProfileLUT(getActiveProfileLUT());
    renderer.setCreativeLUT(getActiveCreativeLUT());
    syncCurveTexture();
    history = [JSON.stringify(state)];
    historyIdx = 0;
    updateUndoRedoButtons();
    syncSlidersFromState();
    renderProfiles();
    renderLutGrid();

    inEditorView = false;
    if (!fromPopState && window.history.state && window.history.state.view === "editor") {
      try { window.history.back(); } catch (_) {}
    }
  }

  $("btnBackHome").onclick = () => goBackHome(false);
  $("brandHome").onclick = () => { if (inEditorView) goBackHome(false); };

  window.addEventListener("popstate", () => {
    if (inEditorView) {
      goBackHome(true);
    }
  });

  // --- File Pickers & Drag/Drop ---
  $("btnOpen").onclick = () => $("mediaInput").click();
  $("btnDropOpen").onclick = () => $("mediaInput").click();
  if ($("btnDropVideo")) $("btnDropVideo").onclick = () => $("mediaInput").click();
  $("btnSample").onclick = loadSamplePhoto;
  $("btnSampleVideo").onclick = loadSampleVideo;
  if ($("btnToggleSearch")) {
    $("btnToggleSearch").onclick = () => {
      const el = $("lutSearch");
      el.classList.toggle("mob-search-open");
      if (el.classList.contains("mob-search-open")) el.focus();
    };
  }
  $("mediaInput").onchange = (e) => { handleFiles(e.target.files); e.target.value = ""; };

  $("btnImportCube").onclick = () => $("cubeInput").click();
  $("cubeInput").onchange = async (e) => {
    for (const f of Array.from(e.target.files || [])) await importCubeFile(f);
    e.target.value = "";
  };

  const stage = $("canvasStage");
  ["dragenter", "dragover"].forEach((ev) => {
    stage.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add("dragover"); });
  });
  ["dragleave", "drop"].forEach((ev) => {
    stage.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove("dragover"); });
  });
  stage.addEventListener("drop", (e) => handleFiles(e.dataTransfer.files));

  // --- Keyboard Shortcuts ---
  window.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) $("btnRedo").click();
      else $("btnUndo").click();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
      e.preventDefault();
      $("btnRedo").click();
    } else if (e.code === "Space" && mode === "video" && sourceVideo.src) {
      e.preventDefault();
      $("btnPlayPause").click();
    } else if (e.key === "\\") {
      // Iconic Adobe Lightroom shortcut: "\" toggles Before/After Original view
      e.preventDefault();
      showOriginal = !showOriginal;
      btnHold.classList.toggle("btn-active", showOriginal);
      renderNow();
    } else if (e.key.toLowerCase() === "f" && !e.ctrlKey && !e.metaKey && renderer.hasImage) {
      e.preventDefault();
      if ($("btnFullscreen")) $("btnFullscreen").click();
    } else if (e.key.toLowerCase() === "j" && !e.ctrlKey && !e.metaKey && renderer.hasImage) {
      e.preventDefault();
      toggleClippingWarn();
    } else if (e.key.toLowerCase() === "p" && !e.ctrlKey && !e.metaKey && mode === "photo" && photos.length > 0) {
      e.preventDefault();
      togglePickActivePhoto();
    } else if (e.key === "Escape") {
      if ($("exportModal").classList.contains("visible")) $("exportModal").classList.remove("visible");
      else if ($("tplStudioModal") && $("tplStudioModal").classList.contains("visible")) closeTplStudio();
      else if ($("phoneModal").classList.contains("visible")) $("phoneModal").classList.remove("visible");
      else if ($("zveGuideModal") && $("zveGuideModal").classList.contains("visible")) $("zveGuideModal").classList.remove("visible");
      else if (dualCompare) { dualCompare = false; updateSplitUI(); }
      else if (document.body.classList.contains("mode-fullscreen")) document.body.classList.remove("mode-fullscreen");
    }
  });

  // --- MULTI-SOURCE COLLECTOR (Folder, Clipboard Paste Ctrl+V, Web URL Proxy) & AI REFERENCE COLOR MATCH ---
  async function fetchImageFromWebUrl(rawUrl) {
    const clean = (rawUrl || "").trim();
    if (!clean) return null;
    setLoading(true, "Đang thu thập ảnh từ nguồn Web...");
    try {
      const res = await fetch(window.ndlCloudApi(`/api/fetch-image?url=${encodeURIComponent(clean)}`));
      if (!res.ok) {
        let msg = "Không tải được ảnh từ đường link này.";
        try { const j = await res.json(); if (j.error) msg = j.error; } catch (_) {}
        throw new Error(msg);
      }
      const blob = await res.blob();
      const { img, url } = await loadImageFromBlob(blob);
      const nameGuess = clean.split("/").pop().split("?")[0] || `Web_Photo_${Date.now()}.jpg`;
      return { blob, img, url, name: nameGuess.includes(".") ? nameGuess : nameGuess + ".jpg" };
    } finally {
      setLoading(false);
    }
  }

  async function importImageFromUrlPrompt() {
    const u = prompt("Dán đường link ảnh trực tiếp (Pinterest, Unsplash, web...) để mở chỉnh sửa:");
    if (!u || !u.trim()) return;
    try {
      const got = await fetchImageFromWebUrl(u);
      if (!got) return;
      photos.push({
        id: "url-" + Date.now(),
        name: got.name,
        isRaw: false,
        img: got.img,
        thumbUrl: got.url,
        exif: { width: got.img.naturalWidth, height: got.img.naturalHeight },
      });
      setModeUI("photo");
      selectPhoto(photos.length - 1);
      showToast("🌐 Đã thu thập & mở ảnh từ Link URL!");
    } catch (err) {
      showToast("Lỗi tải ảnh URL: " + err.message);
    }
  }

  async function readImageFromClipboard() {
    if (!navigator.clipboard || typeof navigator.clipboard.read !== "function") {
      showToast("Hãy nhấn Ctrl+V (hoặc Cmd+V) để dán trực tiếp ảnh đã Copy!");
      return null;
    }
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith("image/"));
        if (imgType) {
          const blob = await item.getType(imgType);
          const { img, url } = await loadImageFromBlob(blob);
          return { blob, img, url, name: `Clipboard_${Date.now()}.png` };
        }
      }
      showToast("Clipboard chưa có ảnh nào — hãy chuột phải 'Sao chép hình ảnh' trước!");
    } catch (_) {
      showToast("Hãy nhấn Ctrl+V trực tiếp trên bàn phím để dán ảnh!");
    }
    return null;
  }

  async function applyReferenceColorMatch(refImg, refUrl) {
    if (!renderer.hasImage) {
      showToast("Hãy mở ảnh cần chỉnh trước khi khớp màu từ ảnh mẫu!");
      return;
    }
    const targetSrc = mode === "video" ? sourceVideo : (photos[activePhotoIdx]?.img || mainCanvas);
    const stats = lastAiStats || window.AIStudio.analyzeSource(targetSrc);
    const result = window.AIStudio.matchReferenceColor(targetSrc, refImg, stats);
    if (!result) {
      showToast("Không đọc được thông số màu từ ảnh mẫu này.");
      return;
    }
    Object.assign(state, result.patch);
    renderer.setCreativeLUT(getActiveCreativeLUT());
    syncSlidersFromState();
    renderLutGrid();
    renderNow();
    pushHistory();
    if ($("refThumbImg")) $("refThumbImg").src = refUrl;
    if ($("refMatchText")) $("refMatchText").textContent = result.summary;
    if ($("refMatchResult")) $("refMatchResult").style.display = "flex";
    showToast("🎨 " + result.summary);
  }

  // Global Ctrl+V Paste Image (works anywhere when not typing in an input!)
  window.addEventListener("paste", async (e) => {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
    const files = Array.from(e.clipboardData?.files || []).filter((f) => f.type && f.type.startsWith("image/"));
    if (!files.length) return;
    e.preventDefault();
    await handleFiles(files);
    showToast("📋 Đã dán ảnh từ Clipboard vào NDL Studio!");
  });

  if ($("btnImportFolderHero") && $("folderInput")) {
    $("btnImportFolderHero").onclick = () => $("folderInput").click();
    $("folderInput").onchange = (e) => {
      const files = Array.from(e.target.files || []).filter((f) => !f.name.startsWith("."));
      if (files.length) {
        handleFiles(files);
        showToast(`📁 Đang nạp ${files.length} file từ thư mục thẻ nhớ!`);
      }
      e.target.value = "";
    };
  }
  if ($("btnPastePhotoHero")) {
    $("btnPastePhotoHero").onclick = async () => {
      const got = await readImageFromClipboard();
      if (!got) return;
      photos.push({
        id: "clip-" + Date.now(),
        name: got.name,
        isRaw: false,
        img: got.img,
        thumbUrl: got.url,
        exif: { width: got.img.naturalWidth, height: got.img.naturalHeight },
      });
      setModeUI("photo");
      selectPhoto(photos.length - 1);
      showToast("📋 Đã dán ảnh từ Clipboard!");
    };
  }
  if ($("btnImportUrlHero")) $("btnImportUrlHero").onclick = importImageFromUrlPrompt;

  // Reference Color Match buttons (Local File | Clipboard | Web URL)
  if ($("btnRefFile") && $("refColorInput")) {
    $("btnRefFile").onclick = () => $("refColorInput").click();
    $("refColorInput").onchange = async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        const { img, url } = await loadImageFromBlob(f);
        await applyReferenceColorMatch(img, url);
      } catch (err) {
        showToast("Lỗi ảnh mẫu: " + err.message);
      }
      e.target.value = "";
    };
  }
  if ($("btnRefPaste")) {
    $("btnRefPaste").onclick = async () => {
      const got = await readImageFromClipboard();
      if (got) await applyReferenceColorMatch(got.img, got.url);
    };
  }
  if ($("btnRefUrl")) {
    $("btnRefUrl").onclick = async () => {
      const u = prompt("Dán Link URL ảnh mẫu (từ Pinterest, Unsplash, web...) để AI sao chép màu:");
      if (!u || !u.trim()) return;
      try {
        const got = await fetchImageFromWebUrl(u);
        if (got) await applyReferenceColorMatch(got.img, got.url);
      } catch (err) {
        showToast("Lỗi tải ảnh mẫu URL: " + err.message);
      }
    };
  }

  // Real Cloud LLM AI Colorist Prompt Handler!
  if ($("btnAiPromptGrade")) {
    const runPromptGrade = async () => {
      if (!renderer.hasImage) {
        showToast("Hãy mở ảnh hoặc video trước khi ra lệnh cho AI chỉnh màu!");
        return;
      }
      const promptText = ($("aiColorPrompt")?.value || "").trim();
      const btn = $("btnAiPromptGrade");
      btn.disabled = true;
      btn.textContent = "Đang nghĩ...";
      try {
        const src = mode === "video" ? sourceVideo : (photos[activePhotoIdx]?.img || mainCanvas);
        const camHint = $("expModel")?.value || $("exifPill")?.textContent || "auto";
        const stats = lastAiStats || window.AIStudio.analyzeSource(src);
        const result = await window.AIStudio.requestCloudAiGrade(
          promptText,
          stats,
          window.LUTEngine.BUILTIN_LUTS,
          { source: src, cameraHint: camHint }
        );
        applyAiGradePatch(result.patch);
        renderAiMasterCard(result, 0);
        if ($("aiGradeReason")) {
          $("aiGradeReason").textContent = (result.aiPowered ? `👁 ${result.model}: ` : "✨ AI: ") + result.reason;
          $("aiGradeReason").style.display = "block";
        }
        showToast((result.aiPowered ? `👁 ${result.model}: ` : "✨ ") + result.reason);
      } finally {
        btn.disabled = false;
        btn.textContent = "Chỉnh";
      }
    };
    $("btnAiPromptGrade").onclick = runPromptGrade;
    if ($("aiColorPrompt")) {
      $("aiColorPrompt").addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); runPromptGrade(); }
      });
    }
  }

  // --- AI MOTION VIDEO TEMPLATE STUDIO CONTROLLER ---
  const tplState = {
    templateId: "news-broadcast",
    title: "TỔNG KẾT 2026",
    subtitle: "BẢN TIN CHUYÊN ĐỀ · VÌ DÂN PHỤC VỤ",
    footer: "CHƯƠNG TRÌNH TRUYỀN HÌNH ĐẶC BIỆT · NDL STUDIO PRO",
    badgeText: "BẢN TIN",
    backdropStyle: "grid3d",
    overlayStyle: "news-ticker",
    transitionStyle: "laser-wipe",
    fontStyle: "broadcast",
    bg1: "#450a0a",
    bg2: "#050204",
    sceneCaptions: ["DẤU ẤN NỔI BẬT", "NHỮNG CON SỐ ẤN TƯỢNG", "VÌ NHÂN DÂN PHỤC VỤ"],
    accent: "#dc2626",
    accent2: "#f59e0b",
    ratio: "16:9",
    bgm: "broadcast",
    sceneDur: 2.6,
    media: [], // [{ id, type: "image"|"video", el, url }]
    logoImg: null,
    customBgmFile: null,
    playing: true,
    curTime: 0,
    rafId: null,
    lastTs: 0,
    exporting: false,
  };

  function syncTplCanvasDim() {
    const c = $("tplCanvas");
    if (!c) return;
    const isMob = window.innerWidth <= 980;
    let nw = isMob ? 1280 : 1920;
    let nh = isMob ? 720 : 1080;
    if (tplState.ratio === "9:16") {
      nw = isMob ? 720 : 1080;
      nh = isMob ? 1280 : 1920;
    } else if (tplState.ratio === "1:1") {
      nw = 1080;
      nh = 1080;
    }
    if (c.width !== nw) c.width = nw;
    if (c.height !== nh) c.height = nh;
    if (window.VideoTemplateStudio) {
      window.VideoTemplateStudio.renderFrame(c.getContext("2d"), c.width, c.height, tplState.curTime, tplState);
    }
  }

  function syncTplInputsFromState() {
    if ($("tplTitle")) $("tplTitle").value = tplState.title;
    if ($("tplSub")) $("tplSub").value = tplState.subtitle;
    if ($("tplFooter")) $("tplFooter").value = tplState.footer;
    if ($("tplCaptions")) $("tplCaptions").value = (tplState.sceneCaptions || []).join(" | ");
    if ($("tplAccent")) $("tplAccent").value = tplState.accent;
    if ($("tplRatio")) $("tplRatio").value = tplState.ratio;
    if ($("tplBgmStyle")) $("tplBgmStyle").value = tplState.bgm;
    if ($("tplSceneDur")) $("tplSceneDur").value = tplState.sceneDur;
    if ($("tplDurVal")) $("tplDurVal").textContent = `${Number(tplState.sceneDur).toFixed(1)}s`;
    syncTplCanvasDim();
    renderTplGrid();
  }

  function renderTplGrid() {
    const grid = $("tplGrid");
    if (!grid || !window.VideoTemplateStudio) return;
    grid.innerHTML = "";
    window.VideoTemplateStudio.TEMPLATES.forEach((t) => {
      const card = document.createElement("button");
      card.className = "tpl-card" + (tplState.templateId === t.id ? " active" : "");
      card.innerHTML = `<div class="tpl-card-top"><strong>${t.name}</strong><span class="tpl-card-tag">${t.tag}</span></div><small>${t.desc}</small>`;
      card.onclick = () => {
        tplState.templateId = t.id;
        tplState.backdropStyle = t.backdropStyle;
        tplState.overlayStyle = t.overlayStyle;
        tplState.transitionStyle = t.transitionStyle;
        tplState.fontStyle = t.fontStyle;
        tplState.badgeText = t.badgeText;
        tplState.bg1 = t.bg1;
        tplState.bg2 = t.bg2;
        tplState.accent = t.accent;
        tplState.accent2 = t.accent2;
        tplState.ratio = t.ratio;
        tplState.bgm = t.bgm;
        tplState.sceneDur = t.sceneDur;
        if (!($("tplAiPrompt")?.value || "").trim()) {
          tplState.title = t.defaultTitle;
          tplState.subtitle = t.defaultSub;
          tplState.footer = t.defaultFooter;
        }
        tplState.sceneCaptions = window.VideoTemplateStudio.buildAutoSceneCaptions(t.id, Math.max(3, tplState.media.length));
        tplState.curTime = 0;
        syncTplInputsFromState();
      };
      grid.appendChild(card);
    });
  }

  function renderTplMediaStrip() {
    const strip = $("tplMediaStrip");
    if (!strip) return;
    if (!tplState.media.length && !tplState.logoImg) {
      strip.innerHTML = `<span style="font-size:11px; color:var(--text-2);">Chưa thêm ảnh/video — đang dùng nền 3D studio (hoặc bấm + Ảnh/Video để ghép cảnh của bạn).</span>`;
      return;
    }
    strip.innerHTML = "";
    tplState.media.forEach((m, idx) => {
      const box = document.createElement("div");
      box.className = "tpl-media-thumb";
      box.innerHTML = m.type === "video"
        ? `<video src="${m.url}" muted playsinline></video><button class="tpl-media-del" title="Xóa">×</button>`
        : `<img src="${m.url}" alt="" /><button class="tpl-media-del" title="Xóa">×</button>`;
      box.querySelector(".tpl-media-del").onclick = () => {
        tplState.media.splice(idx, 1);
        renderTplMediaStrip();
      };
      strip.appendChild(box);
    });
    if (tplState.logoImg) {
      const lb = document.createElement("div");
      lb.className = "tpl-media-thumb";
      lb.style.borderColor = "#fbbf24";
      lb.innerHTML = `<img src="${tplState.logoImg.src}" style="object-fit:contain; padding:3px;" /><button class="tpl-media-del" title="Xóa logo">×</button>`;
      lb.querySelector(".tpl-media-del").onclick = () => { tplState.logoImg = null; renderTplMediaStrip(); };
      strip.appendChild(lb);
    }
  }

  function startTplLoop() {
    stopTplLoop();
    const c = $("tplCanvas");
    if (!c || !window.VideoTemplateStudio) return;
    const ctx = c.getContext("2d");
    tplState.lastTs = performance.now();
    let lastTimeTextMs = 0;
    const tick = (now) => {
      if (!$("tplStudioModal")?.classList.contains("visible") || tplState.exporting) return;
      const dt = Math.min(0.05, (now - tplState.lastTs) / 1000);
      tplState.lastTs = now;
      if (tplState.playing) tplState.curTime += dt;
      const totalDur = window.VideoTemplateStudio.renderFrame(ctx, c.width, c.height, tplState.curTime, tplState);
      if (now - lastTimeTextMs > 120) {
        lastTimeTextMs = now;
        if ($("tplTimeLbl")) $("tplTimeLbl").textContent = `${formatTime(tplState.curTime % totalDur)} / ${formatTime(totalDur)}`;
      }
      tplState.rafId = requestAnimationFrame(tick);
    };
    tplState.rafId = requestAnimationFrame(tick);
  }

  function stopTplLoop() {
    if (tplState.rafId) {
      cancelAnimationFrame(tplState.rafId);
      tplState.rafId = null;
    }
  }

  function openTplStudio() {
    if (!$("tplStudioModal") || !window.VideoTemplateStudio) return;
    // Automatically pre-fill with any open editor photos if user hasn't added media yet!
    if (tplState.media.length === 0 && photos.length > 0) {
      photos.slice(0, 8).forEach((p) => {
        tplState.media.push({ id: p.id, type: "image", el: p.img, url: p.thumbUrl });
      });
    }
    tplState.curTime = 0;
    tplState.playing = true;
    if ($("btnTplPlay")) $("btnTplPlay").textContent = "⏸ Tạm dừng";
    syncTplInputsFromState();
    renderTplMediaStrip();
    $("tplStudioModal").classList.add("visible");
    startTplLoop();
  }

  function closeTplStudio() {
    stopTplLoop();
    tplState.media.forEach((m) => { if (m.type === "video" && m.el) { try { m.el.pause(); } catch (_) {} } });
    if ($("tplStudioModal")) $("tplStudioModal").classList.remove("visible");
  }

  if ($("btnDropTemplate")) $("btnDropTemplate").onclick = openTplStudio;
  if ($("btnTplTop")) $("btnTplTop").onclick = openTplStudio;
  if ($("btnCloseTplStudio")) $("btnCloseTplStudio").onclick = closeTplStudio;

  if ($("btnTplPlay")) {
    $("btnTplPlay").onclick = () => {
      tplState.playing = !tplState.playing;
      $("btnTplPlay").textContent = tplState.playing ? "⏸ Tạm dừng" : "▶ Phát";
      tplState.media.forEach((m) => {
        if (m.type === "video" && m.el) {
          if (tplState.playing) m.el.play().catch(() => {});
          else m.el.pause();
        }
      });
    };
  }

  // Bind live Essential Graphics text/style controls
  if ($("tplTitle")) $("tplTitle").addEventListener("input", (e) => { tplState.title = e.target.value; });
  if ($("tplSub")) $("tplSub").addEventListener("input", (e) => { tplState.subtitle = e.target.value; });
  if ($("tplFooter")) $("tplFooter").addEventListener("input", (e) => { tplState.footer = e.target.value; });
  if ($("tplCaptions")) {
    $("tplCaptions").addEventListener("input", (e) => {
      tplState.sceneCaptions = e.target.value.split("|").map((s) => s.trim()).filter(Boolean);
    });
  }
  if ($("tplAccent")) $("tplAccent").addEventListener("input", (e) => { tplState.accent = e.target.value; });
  if ($("tplRatio")) $("tplRatio").addEventListener("change", (e) => { tplState.ratio = e.target.value; syncTplCanvasDim(); });
  if ($("tplBgmStyle")) $("tplBgmStyle").addEventListener("change", (e) => { tplState.bgm = e.target.value; });
  if ($("tplSceneDur")) {
    $("tplSceneDur").addEventListener("input", (e) => {
      tplState.sceneDur = parseFloat(e.target.value);
      if ($("tplDurVal")) $("tplDurVal").textContent = `${tplState.sceneDur.toFixed(1)}s`;
    });
  }

  // Media / Logo / Custom MP3 Uploads inside AI Template Studio
  if ($("btnTplAddMedia") && $("tplMediaInput")) {
    $("btnTplAddMedia").onclick = () => $("tplMediaInput").click();
    $("tplMediaInput").onchange = async (e) => {
      for (const f of Array.from(e.target.files || [])) {
        if (isVideoFile(f)) {
          const url = URL.createObjectURL(f);
          const v = document.createElement("video");
          v.src = url; v.muted = true; v.loop = true; v.playsInline = true;
          await new Promise((r) => { v.onloadeddata = r; v.onerror = r; });
          v.play().catch(() => {});
          tplState.media.push({ id: "tv-" + Date.now() + Math.random(), type: "video", el: v, url });
        } else {
          try {
            const { img, url } = await loadImageFromBlob(f);
            tplState.media.push({ id: "ti-" + Date.now() + Math.random(), type: "image", el: img, url });
          } catch (_) {}
        }
      }
      renderTplMediaStrip();
      showToast(`Đã nạp ${tplState.media.length} cảnh ảnh/video vào mẫu!`);
      e.target.value = "";
    };
  }
  if ($("btnTplAddLogo") && $("tplLogoInput")) {
    $("btnTplAddLogo").onclick = () => $("tplLogoInput").click();
    $("tplLogoInput").onchange = async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        const { img } = await loadImageFromBlob(f);
        tplState.logoImg = img;
        renderTplMediaStrip();
        showToast("Đã gắn Logo / Huy hiệu vào giữa Intro!");
      } catch (_) {}
      e.target.value = "";
    };
  }
  if ($("btnTplAddBgm") && $("tplBgmInput")) {
    $("btnTplAddBgm").onclick = () => $("tplBgmInput").click();
    $("tplBgmInput").onchange = (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      tplState.customBgmFile = f;
      tplState.bgm = "custom";
      if ($("tplBgmStyle")) $("tplBgmStyle").value = "custom";
      showToast(`Đã nạp nhạc MP3 riêng: ${f.name}`);
      e.target.value = "";
    };
  }

  if ($("btnTplAddUrl")) {
    $("btnTplAddUrl").onclick = async () => {
      const u = prompt("Dán Link URL ảnh trực tiếp từ web để đưa vào Video AI:");
      if (!u || !u.trim()) return;
      try {
        const got = await fetchImageFromWebUrl(u);
        if (got) {
          tplState.media.push({ id: "tu-" + Date.now(), type: "image", el: got.img, url: got.url });
          renderTplMediaStrip();
          showToast("🌐 Đã thêm ảnh từ Link URL vào Video mẫu!");
        }
      } catch (err) {
        showToast("Lỗi tải ảnh URL: " + err.message);
      }
    };
  }

  // Real Cloud LLM Generative AI Director 1-Click Auto-Build!
  if ($("btnTplAiGen")) {
    const runTplAiDirector = async () => {
      if (!window.VideoTemplateStudio) return;
      const btn = $("btnTplAiGen");
      const promptText = $("tplAiPrompt")?.value || "";
      btn.disabled = true;
      btn.textContent = "🤖 AI đang thiết kế...";
      try {
        const plan = await window.VideoTemplateStudio.aiDirectVideoAsync(promptText, tplState.media);
        tplState.templateId = plan.templateId;
        tplState.title = plan.title;
        tplState.subtitle = plan.subtitle;
        tplState.footer = plan.footer;
        tplState.badgeText = plan.badgeText;
        tplState.backdropStyle = plan.backdropStyle;
        tplState.overlayStyle = plan.overlayStyle;
        tplState.transitionStyle = plan.transitionStyle;
        tplState.fontStyle = plan.fontStyle;
        tplState.bg1 = plan.bg1;
        tplState.bg2 = plan.bg2;
        tplState.accent = plan.accent;
        tplState.accent2 = plan.accent2;
        tplState.ratio = plan.ratio;
        tplState.bgm = plan.bgm;
        tplState.sceneDur = plan.sceneDur;
        tplState.sceneCaptions = plan.sceneCaptions;
        tplState.curTime = 0;
        syncTplInputsFromState();
        if ($("tplAiReason")) {
          const tag = plan.aiPowered ? "🤖 Cloud AI đã thiết kế riêng" : "✨ AI đã dựng";
          $("tplAiReason").textContent = `${tag} [${plan.backdropStyle} · ${plan.overlayStyle} · ${plan.transitionStyle}]: ${plan.reason}`;
          $("tplAiReason").style.display = "block";
        }
        showToast(plan.aiPowered ? "🤖 Cloud AI đã thiết kế mẫu Video độc quyền theo đúng ý bạn!" : "✨ AI đã dựng xong mẫu Video!");
      } finally {
        btn.disabled = false;
        btn.textContent = "✨ AI Tự Thiết Kế Mẫu";
      }
    };
    $("btnTplAiGen").onclick = runTplAiDirector;
    if ($("tplAiPrompt")) {
      $("tplAiPrompt").addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); runTplAiDirector(); }
      });
    }
  }

  // Export AI Motion Template to Silky H.264 MP4 + Audio straight into user's chosen folder!
  if ($("btnTplExport")) {
    $("btnTplExport").onclick = async () => {
      if (tplState.exporting || !window.VideoTemplateStudio) return;
      if (exportDestMode === "folder" && exportDirHandle) await ensureDirPermission(exportDirHandle);

      tplState.exporting = true;
      stopTplLoop();
      const c = $("tplCanvas");
      const ctx = c.getContext("2d");
      const introDur = tplState.templateId === "tiktok-fast-cut" ? 1.2 : 2.6;
      const outroDur = 3.2;
      const totalDur = introDur + Math.max(1, tplState.media.length) * tplState.sceneDur + outroDur;
      const fps = window.innerWidth <= 980 ? 30 : 60;
      const { mime: chosenMime, ext } = pickBestVideoMime();

      $("loadingOverlay").classList.add("render-lite");
      setLoading(true, `Đang xuất Video AI Mẫu (${fps}fps H.264)...`, 0);

      let audioCtx = null;
      let stopSynth = () => {};
      let customSrc = null;

      try {
        const stream = c.captureStream(fps);
        const track = stream.getVideoTracks()[0];

        // Attach AI Procedural BGM OR Custom MP3!
        if (tplState.bgm && tplState.bgm !== "none") {
          try {
            audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            if (audioCtx.state === "suspended") await audioCtx.resume();
            const dest = audioCtx.createMediaStreamDestination();
            if (tplState.bgm === "custom" && tplState.customBgmFile) {
              const ab = await tplState.customBgmFile.arrayBuffer();
              const buf = await audioCtx.decodeAudioData(ab.slice(0));
              customSrc = audioCtx.createBufferSource();
              customSrc.buffer = buf;
              customSrc.loop = true;
              const g = audioCtx.createGain();
              g.gain.value = 0.55;
              customSrc.connect(g);
              g.connect(dest);
              customSrc.start(0);
            } else {
              stopSynth = window.VideoTemplateStudio.startProceduralBgm(audioCtx, dest, tplState.bgm, totalDur);
            }
            dest.stream.getAudioTracks().forEach((at) => stream.addTrack(at));
          } catch (_) {}
        }

        const chunks = [];
        const recOpts = { videoBitsPerSecond: fps >= 50 ? 16000000 : 10000000 };
        if (chosenMime) recOpts.mimeType = chosenMime;
        const rec = new MediaRecorder(stream, recOpts);
        rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
        const doneP = new Promise((r) => { rec.onstop = r; });

        // Reset any video slides to 0s
        tplState.media.forEach((m) => { if (m.type === "video" && m.el) { m.el.currentTime = 0; m.el.play().catch(() => {}); } });

        window.VideoTemplateStudio.renderFrame(ctx, c.width, c.height, 0, tplState);
        if (track && typeof track.requestFrame === "function") track.requestFrame();
        rec.start(1000);

        const startMs = performance.now();
        let lastUi = 0;
        await new Promise((resolve) => {
          const step = (now) => {
            const elapsed = (now - startMs) / 1000;
            if (elapsed >= totalDur) { resolve(); return; }
            window.VideoTemplateStudio.renderFrame(ctx, c.width, c.height, elapsed, tplState);
            if (track && typeof track.requestFrame === "function") track.requestFrame();
            if (now - lastUi > 250) {
              lastUi = now;
              const pct = Math.min(1, elapsed / totalDur);
              setLoading(true, `Đang xuất Video AI Mẫu (${Math.round(pct * 100)}%)...`, pct);
            }
            requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        });

        rec.stop();
        await doneP;

        if (chunks.length > 0) {
          const blob = new Blob(chunks, { type: chosenMime || "video/webm" });
          const ts = new Date().toISOString().replace(/[:.T-]/g, "").slice(0, 14);
          const safeName = (tplState.title || "NDL_AI_Video").replace(/[^a-zA-Z0-9_\u00C0-\u024F\u1E00-\u1EFF]+/g, "_").slice(0, 28);
          const res = await saveBlob(blob, `${safeName}_${ts}.${ext}`);
          showToast(res.where ? `Đã xuất Video AI vào ${res.where}!` : `Đã xuất Video AI Mẫu mượt (.${ext})!`);
        }
      } catch (err) {
        showToast("Lỗi xuất Video AI: " + err.message);
      } finally {
        stopSynth();
        if (customSrc) { try { customSrc.stop(); } catch (_) {} }
        if (audioCtx) { try { audioCtx.close(); } catch (_) {} }
        tplState.exporting = false;
        $("loadingOverlay").classList.remove("render-lite");
        setLoading(false);
        startTplLoop();
      }
    };
  }

  // --- Mobile Bottom Nav (4 Crisp Lightroom Mobile Tabs: LUTs | AI | Chỉnh | Log) ---
  $("panelLuts").classList.add("mob-show-luts");
  function activateMobileAdjustGroup(grp) {
    document.querySelectorAll("#mobAdjustTabs .mob-subtab").forEach((t) => {
      t.classList.toggle("active", t.dataset.sub === grp);
    });
    document.querySelectorAll("#panelAdjust .mob-group").forEach((el) => {
      const match = el.dataset.group === grp;
      el.classList.toggle("mob-group-active", match);
      if (match && el.tagName === "DETAILS") el.open = true;
    });
  }

  document.querySelectorAll(".mobile-tab").forEach((tab) => {
    tab.onclick = () => {
      const target = tab.dataset.mob;
      document.querySelectorAll(".mobile-tab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");

      const showLeft = target === "luts" || target === "log";
      $("panelLuts").classList.toggle("mobile-open", showLeft);
      $("panelAdjust").classList.toggle("mobile-open", !showLeft);

      if (showLeft) {
        $("panelLuts").classList.toggle("mob-show-luts", target === "luts");
        $("panelLuts").classList.toggle("mob-show-log", target === "log");
      } else if (target === "ai") {
        activateMobileAdjustGroup("ai");
      } else if (target === "adjust") {
        activateMobileAdjustGroup("light");
      }
    };
  });

  // --- Init ---
  syncCurveTexture();
  syncSettingsUI();
  syncSlidersFromState();
  renderProfiles();
  renderLutGrid();
  renderPresets();
  updateUndoRedoButtons();
  // =========================================================================
  // LIGHTROOM PRO SUITE (Flip, Multi-Region Masks, Healing Brush, Selective Copy)
  // & CAPCUT MINI STUDIO WIRING (v3.5)
  // =========================================================================
  let lrHealMode = false;
  let lrHealRadius = 0.025;
  let lrMaskDragMode = false;
  let lrActiveMaskIdx = -1;
  let lrDragTarget = null; // { kind: 'center'|'rx'|'ry'|'p0'|'p1' }
  const lrCursor = { x: 0.5, y: 0.5, visible: false };
  const lrOverlay = $("lrOverlayCanvas");

  function syncFlipButtons() {
    if ($("btnFlipH")) $("btnFlipH").classList.toggle("btn-active", !!state.flipH);
    if ($("btnFlipV")) $("btnFlipV").classList.toggle("btn-active", !!state.flipV);
  }
  if ($("btnFlipH")) {
    $("btnFlipH").onclick = () => {
      state.flipH = !state.flipH;
      syncFlipButtons(); renderNow(); pushHistory();
    };
  }
  if ($("btnFlipV")) {
    $("btnFlipV").onclick = () => {
      state.flipV = !state.flipV;
      syncFlipButtons(); renderNow(); pushHistory();
    };
  }

  function redrawLrOverlay() {
    if (!lrOverlay || !window.LRPro) return;
    const activeMask = (Array.isArray(state.masks) && lrActiveMaskIdx >= 0) ? state.masks[lrActiveMaskIdx] : null;
    const curPhoto = photos[activePhotoIdx];
    const interactive = (lrHealMode || lrMaskDragMode) && mode === "photo" && renderer.hasImage;
    lrOverlay.style.pointerEvents = interactive ? "auto" : "none";
    lrOverlay.style.cursor = lrHealMode ? "none" : (lrMaskDragMode ? "move" : "default");
    window.LRPro.drawOverlay(lrOverlay, mainCanvas, {
      healMode: lrHealMode && mode === "photo",
      healStrokes: curPhoto?.healStrokes || [],
      healRadius: lrHealRadius,
      cursor: lrCursor,
      maskMode: lrMaskDragMode && mode === "photo",
      activeMask,
    });
  }

  function renderMaskUI() {
    if (!Array.isArray(state.masks)) state.masks = [];
    const chips = $("lrMaskChips");
    const ctrl = $("lrMaskControls");
    if (chips) {
      chips.innerHTML = "";
      state.masks.forEach((m, idx) => {
        const b = document.createElement("button");
        b.className = "btn btn-sm" + (idx === lrActiveMaskIdx ? " btn-primary" : "");
        b.textContent = `${m.type === "linear" ? "▤" : "◎"} ${m.name || ("Vùng " + (idx + 1))}${m.invert ? " (Đảo)" : ""}`;
        b.onclick = () => { lrActiveMaskIdx = idx; renderMaskUI(); redrawLrOverlay(); };
        chips.appendChild(b);
      });
    }
    const m = state.masks[lrActiveMaskIdx];
    if (ctrl) ctrl.style.display = m ? "block" : "none";
    if (m) {
      if ($("btnMaskInvert")) $("btnMaskInvert").classList.toggle("btn-active", !!m.invert);
      if ($("sl-maskExp")) { $("sl-maskExp").value = m.exposure || 0; $("val-maskExp").textContent = (m.exposure > 0 ? "+" : "") + Number(m.exposure || 0).toFixed(2); }
      if ($("sl-maskCon")) { $("sl-maskCon").value = m.contrast || 0; $("val-maskCon").textContent = Math.round(m.contrast || 0); }
      if ($("sl-maskTemp")) { $("sl-maskTemp").value = m.temp || 0; $("val-maskTemp").textContent = Math.round(m.temp || 0); }
      if ($("sl-maskSat")) { $("sl-maskSat").value = m.sat || 0; $("val-maskSat").textContent = Math.round(m.sat || 0); }
      if ($("sl-maskFeather")) { $("sl-maskFeather").value = m.feather ?? 58; $("val-maskFeather").textContent = Math.round(m.feather ?? 58); }
    }
    if ($("btnToggleMaskDrag")) $("btnToggleMaskDrag").classList.toggle("btn-active", lrMaskDragMode);
    redrawLrOverlay();
  }

  function addNewMask(type) {
    if (!window.LRPro) return;
    if (!Array.isArray(state.masks)) state.masks = [];
    if (state.masks.length >= 3) { showToast("Tối đa 3 vùng mặt nạ cùng lúc để giữ GPU 60fps!"); return; }
    state.masks.push(window.LRPro.createDefaultMask(type, state.masks.length));
    lrActiveMaskIdx = state.masks.length - 1;
    lrHealMode = false;
    lrMaskDragMode = true;
    if ($("btnToggleHeal")) $("btnToggleHeal").classList.remove("btn-active");
    renderMaskUI(); renderNow(); pushHistory();
    showToast(`🎯 Đã thêm Mặt nạ ${type === "linear" ? "Chuyển sắc" : "Vùng tròn"} — kéo trực tiếp trên ảnh để chỉnh vị trí!`);
  }
  if ($("btnAddRadialMask")) $("btnAddRadialMask").onclick = () => addNewMask("radial");
  if ($("btnAddLinearMask")) $("btnAddLinearMask").onclick = () => addNewMask("linear");
  if ($("btnToggleMaskDrag")) {
    $("btnToggleMaskDrag").onclick = () => {
      if (!state.masks || !state.masks.length) { addNewMask("radial"); return; }
      if (lrActiveMaskIdx < 0) lrActiveMaskIdx = 0;
      lrMaskDragMode = !lrMaskDragMode;
      if (lrMaskDragMode) { lrHealMode = false; if ($("btnToggleHeal")) $("btnToggleHeal").classList.remove("btn-active"); }
      renderMaskUI();
    };
  }
  if ($("btnMaskInvert")) {
    $("btnMaskInvert").onclick = () => {
      const m = state.masks?.[lrActiveMaskIdx];
      if (!m) return;
      m.invert = !m.invert;
      renderMaskUI(); renderNow(); pushHistory();
    };
  }
  if ($("btnMaskDelete")) {
    $("btnMaskDelete").onclick = () => {
      if (!state.masks || lrActiveMaskIdx < 0) return;
      state.masks.splice(lrActiveMaskIdx, 1);
      lrActiveMaskIdx = state.masks.length - 1;
      if (lrActiveMaskIdx < 0) lrMaskDragMode = false;
      renderMaskUI(); renderNow(); pushHistory();
    };
  }
  const bindMaskSlider = (slId, valId, field, fmt) => {
    const sl = $(slId);
    if (!sl) return;
    sl.oninput = () => {
      const m = state.masks?.[lrActiveMaskIdx];
      if (!m) return;
      m[field] = Number(sl.value);
      if ($(valId)) $(valId).textContent = fmt ? fmt(m[field]) : Math.round(m[field]);
      renderNow();
    };
    sl.onchange = () => pushHistory();
  };
  bindMaskSlider("sl-maskExp", "val-maskExp", "exposure", (v) => (v > 0 ? "+" : "") + v.toFixed(2));
  bindMaskSlider("sl-maskCon", "val-maskCon", "contrast");
  bindMaskSlider("sl-maskTemp", "val-maskTemp", "temp");
  bindMaskSlider("sl-maskSat", "val-maskSat", "sat");
  bindMaskSlider("sl-maskFeather", "val-maskFeather", "feather");

  // --- Healing / Spot Removal Brush ---
  function reapplyCurrentPhotoHeal() {
    const cur = photos[activePhotoIdx];
    if (!cur || !cur.img || !window.LRPro) return;
    const healed = (cur.healStrokes && cur.healStrokes.length)
      ? window.LRPro.applyHealStrokes(cur.img, cur.healStrokes)
      : cur.img;
    renderer.setImage(healed, getInteractiveProxyLimit());
    renderNow();
    if ($("healCountInfo")) {
      const cnt = cur.healStrokes?.length || 0;
      $("healCountInfo").textContent = cnt > 0
        ? `Đã xóa mịn ${cnt} vùng trên ảnh này (tự động áp dụng khi xuất ảnh 4K).`
        : "Chạm trực tiếp vào mụn, rác nền hoặc dây điện trên ảnh để tự động vá mịn offline.";
    }
    redrawLrOverlay();
  }
  if ($("btnToggleHeal")) {
    $("btnToggleHeal").onclick = () => {
      if (mode !== "photo" || !photos[activePhotoIdx]) { showToast("Hãy mở 1 ảnh để dùng Cọ Xóa Mụn / Vật Thể!"); return; }
      lrHealMode = !lrHealMode;
      if (lrHealMode) {
        lrMaskDragMode = false;
        if ($("btnToggleMaskDrag")) $("btnToggleMaskDrag").classList.remove("btn-active");
        showToast("🩹 Đã bật Cọ Xóa — chạm vào mụn hoặc vật thể nhỏ trên ảnh để xóa!");
      }
      $("btnToggleHeal").classList.toggle("btn-active", lrHealMode);
      $("btnToggleHeal").textContent = lrHealMode ? "🩹 Đang bật Cọ Xóa (Tắt)" : "🩹 Bật Cọ Xóa (Chạm vào ảnh)";
      redrawLrOverlay();
    };
  }
  if ($("sl-healSize")) {
    $("sl-healSize").oninput = (e) => {
      lrHealRadius = Number(e.target.value) / 1000;
      if ($("val-healSize")) $("val-healSize").textContent = (lrHealRadius * 100).toFixed(1) + "%";
      redrawLrOverlay();
    };
  }
  if ($("btnHealUndo")) {
    $("btnHealUndo").onclick = () => {
      const cur = photos[activePhotoIdx];
      if (!cur || !cur.healStrokes || !cur.healStrokes.length) return;
      cur.healStrokes.pop();
      reapplyCurrentPhotoHeal();
      showToast("↩ Đã hoàn tác chấm xóa cuối.");
    };
  }
  if ($("btnHealClear")) {
    $("btnHealClear").onclick = () => {
      const cur = photos[activePhotoIdx];
      if (!cur) return;
      cur.healStrokes = [];
      reapplyCurrentPhotoHeal();
      showToast("Đã xóa toàn bộ các chấm Healing.");
    };
  }

  // Interactive Pointer Handling on #lrOverlayCanvas (Healing + Mask Drag)
  if (lrOverlay) {
    const getNormPt = (ev) => {
      const r = mainCanvas.getBoundingClientRect();
      return {
        x: Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width))),
        y: Math.max(0, Math.min(1, (ev.clientY - r.top) / Math.max(1, r.height))),
      };
    };
    lrOverlay.addEventListener("pointerdown", (ev) => {
      const pt = getNormPt(ev);
      if (lrHealMode) {
        const cur = photos[activePhotoIdx];
        if (!cur) return;
        if (!Array.isArray(cur.healStrokes)) cur.healStrokes = [];
        cur.healStrokes.push({ x: pt.x, y: pt.y, r: lrHealRadius });
        reapplyCurrentPhotoHeal();
        return;
      }
      if (lrMaskDragMode) {
        const m = state.masks?.[lrActiveMaskIdx];
        if (!m) return;
        lrOverlay.setPointerCapture(ev.pointerId);
        if (m.type === "radial") {
          const dRx = Math.hypot(pt.x - (m.x + m.rx), pt.y - m.y);
          const dRy = Math.hypot(pt.x - m.x, pt.y - (m.y + m.ry));
          if (dRx < 0.06) lrDragTarget = { kind: "rx" };
          else if (dRy < 0.06) lrDragTarget = { kind: "ry" };
          else lrDragTarget = { kind: "center" };
        } else {
          const d0 = Math.hypot(pt.x - m.x, pt.y - m.y);
          const d1 = Math.hypot(pt.x - m.rx, pt.y - m.ry);
          lrDragTarget = { kind: d1 < d0 ? "p1" : "p0" };
        }
      }
    });
    lrOverlay.addEventListener("pointermove", (ev) => {
      const pt = getNormPt(ev);
      lrCursor.x = pt.x; lrCursor.y = pt.y; lrCursor.visible = true;
      if (lrMaskDragMode && lrDragTarget) {
        const m = state.masks?.[lrActiveMaskIdx];
        if (m) {
          if (lrDragTarget.kind === "center") { m.x = pt.x; m.y = pt.y; }
          else if (lrDragTarget.kind === "rx") { m.rx = Math.max(0.05, Math.abs(pt.x - m.x)); }
          else if (lrDragTarget.kind === "ry") { m.ry = Math.max(0.05, Math.abs(pt.y - m.y)); }
          else if (lrDragTarget.kind === "p0") { m.x = pt.x; m.y = pt.y; }
          else if (lrDragTarget.kind === "p1") { m.rx = pt.x; m.ry = pt.y; }
          renderNow();
        }
      }
      redrawLrOverlay();
    });
    lrOverlay.addEventListener("pointerup", () => {
      if (lrDragTarget) { lrDragTarget = null; pushHistory(); }
    });
    lrOverlay.addEventListener("pointerleave", () => {
      lrCursor.visible = false;
      redrawLrOverlay();
    });
    window.addEventListener("resize", () => redrawLrOverlay());
  }

  // --- Lightroom Selective Copy / Paste Settings ---
  if ($("btnLrCopySel")) {
    $("btnLrCopySel").onclick = () => $("copySelModal")?.classList.add("visible");
  }
  if ($("btnCloseCopySel")) {
    $("btnCloseCopySel").onclick = () => $("copySelModal")?.classList.remove("visible");
  }
  function getSelectedCopyGroups() {
    return Array.from(document.querySelectorAll("#copySelChecks input:checked")).map((i) => i.value);
  }
  if ($("btnDoCopySel")) {
    $("btnDoCopySel").onclick = () => {
      const groups = getSelectedCopyGroups();
      if (!groups.length || !window.LRPro) { showToast("Hãy chọn ít nhất 1 nhóm thông số!"); return; }
      window.LRPro.copySelectedSettings(state, groups);
      $("copySelModal")?.classList.remove("visible");
      if ($("btnLrPasteSel")) $("btnLrPasteSel").style.display = "inline-flex";
      showToast(`📋 Đã sao chép ${groups.length} nhóm thông số — mở ảnh khác rồi bấm "📥 Dán"!`);
    };
  }
  if ($("btnDoCopyAllPhotos")) {
    $("btnDoCopyAllPhotos").onclick = () => {
      const groups = getSelectedCopyGroups();
      if (!groups.length || !window.LRPro) { showToast("Hãy chọn ít nhất 1 nhóm thông số!"); return; }
      window.LRPro.copySelectedSettings(state, groups);
      $("copySelModal")?.classList.remove("visible");
      if ($("btnLrPasteSel")) $("btnLrPasteSel").style.display = "inline-flex";
      showToast(`✨ Đã lưu công thức chọn lọc (${groups.length} nhóm) cho toàn bộ ảnh đang mở!`);
    };
  }
  if ($("btnLrPasteSel")) {
    $("btnLrPasteSel").onclick = () => {
      if (!window.LRPro || !window.LRPro.getClipboard()) return;
      state = window.LRPro.applyClipboardToState(state);
      syncCurveTexture();
      syncSlidersFromState();
      syncFlipButtons();
      renderMaskUI();
      renderer.setProfileLUT(getActiveProfileLUT());
      renderer.setCreativeLUT(getActiveCreativeLUT());
      renderLutGrid();
      renderNow();
      pushHistory();
      showToast("📥 Đã dán thông số Lightroom chọn lọc!");
    };
  }

  // --- CapCut Mini Studio Integration ---
  if (window.CapCutStudio) {
    window.CapCutStudio.init({
      showToast,
      saveBlob,
      getStudioContext: () => ({
        activeLut: state.lut,
        lutIntensity: state.lutIntensity,
        photos,
        videoEl: mode === "video" ? sourceVideo : null,
        videoName: currentVideoName,
        videoFile: null,
      }),
    });
  }
  if ($("btnOpenCapCutHero")) $("btnOpenCapCutHero").onclick = () => window.CapCutStudio?.open(false);
  if ($("btnOpenCapCutVid")) $("btnOpenCapCutVid").onclick = () => window.CapCutStudio?.open(true);

  // Native back-button handler (Android & iOS shells)
  window.NDLOnBack = function () {
    const openModal = document.querySelector(".modal-backdrop.visible, .modal.visible");
    if (openModal) { openModal.classList.remove("visible"); return true; }
    const backBtn = $("btnBackHome");
    if (backBtn && backBtn.style.display !== "none") { backBtn.click(); return true; }
    return false;
  };

  fetchServerInfo();
  loadServerCustomLuts();
  pullCloudSync();
})();
