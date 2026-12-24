/**
 * NDL Studio Pro — Multi-Camera EXIF Parser, Brand Watermark & Social Fit Frame Engine
 * Auto-detects camera brand from EXIF (Sony, Fujifilm, Canon, Nikon, Leica, Ricoh, DJI, Apple iPhone,
 * Xiaomi, Hasselblad) + supports 4:5 Instagram & 9:16 Story/Reels Fit Frames without cropping!
 */

window.WatermarkEngine = (() => {
  function readAscii(view, offset, length) {
    let str = "";
    for (let i = 0; i < length; i++) {
      const code = view.getUint8(offset + i);
      if (code === 0) break;
      str += String.fromCharCode(code);
    }
    return str.trim();
  }

  function readRational(view, offset, littleEndian) {
    const num = view.getUint32(offset, littleEndian);
    const den = view.getUint32(offset + 4, littleEndian);
    return den ? num / den : 0;
  }

  function parseExifFromArrayBuffer(buffer) {
    const meta = {};
    try {
      const view = new DataView(buffer);
      if (view.byteLength < 12 || view.getUint16(0, false) !== 0xffd8) return meta;
      let offset = 2;
      while (offset < view.byteLength - 4) {
        if (view.getUint8(offset) !== 0xff) break;
        const marker = view.getUint8(offset + 1);
        const segLen = view.getUint16(offset + 2, false);
        if (marker === 0xe1 && readAscii(view, offset + 4, 4) === "Exif") {
          const tiffStart = offset + 10;
          const little = view.getUint16(tiffStart, false) === 0x4949;
          const ifd0Offset = tiffStart + view.getUint32(tiffStart + 4, little);

          const parseIFD = (ifdOffset) => {
            const entries = view.getUint16(ifdOffset, little);
            let exifIfdPtr = 0;
            for (let i = 0; i < entries; i++) {
              const entry = ifdOffset + 2 + i * 12;
              if (entry + 12 > view.byteLength) break;
              const tag = view.getUint16(entry, little);
              const type = view.getUint16(entry + 2, little);
              const count = view.getUint32(entry + 4, little);
              const valOffset = entry + 8;

              const getValueOffset = () => {
                const typeSizes = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
                const byteLen = (typeSizes[type] || 1) * count;
                return byteLen > 4 ? tiffStart + view.getUint32(valOffset, little) : valOffset;
              };

              if (tag === 0x010f) meta.make = readAscii(view, getValueOffset(), count);
              else if (tag === 0x0110) meta.camera = readAscii(view, getValueOffset(), count);
              else if (tag === 0x8769) exifIfdPtr = tiffStart + view.getUint32(valOffset, little);
              else if (tag === 0x829a) {
                const et = readRational(view, getValueOffset(), little);
                if (et > 0 && et < 1) meta.shutter = `1/${Math.round(1 / et)}s`;
                else if (et >= 1) meta.shutter = `${et.toFixed(1)}s`;
              } else if (tag === 0x829d) {
                const fn = readRational(view, getValueOffset(), little);
                if (fn > 0) meta.aperture = `f/${fn.toFixed(1)}`;
              } else if (tag === 0x8827) {
                const iso = view.getUint16(valOffset, little);
                if (iso > 0) meta.iso = `ISO${iso}`;
              } else if (tag === 0x920a) {
                const fl = readRational(view, getValueOffset(), little);
                if (fl > 0) meta.focal = `${Math.round(fl)}mm`;
              } else if (tag === 0xa434) {
                meta.lens = readAscii(view, getValueOffset(), count);
              }
            }
            return exifIfdPtr;
          };

          const subPtr = parseIFD(ifd0Offset);
          if (subPtr && subPtr < view.byteLength - 2) parseIFD(subPtr);
          break;
        }
        offset += 2 + segLen;
      }
    } catch (_) {}
    return meta;
  }

  const BRAND_PRESETS = {
    sony:       { label: "SONY",       defaultModel: "ZV-E10",          font: "serif",  accent: null },
    fujifilm:   { label: "FUJIFILM",   defaultModel: "X100VI",          font: "sans",   accent: null },
    canon:      { label: "Canon",      defaultModel: "EOS R5",          font: "serif",  accent: "#dc2626" },
    nikon:      { label: "Nikon",      defaultModel: "Z6 III",          font: "italic", accent: "#facc15" },
    leica:      { label: "Leica",      defaultModel: "M11",             font: "leica",  accent: "#e11d48" },
    ricoh:      { label: "RICOH",      defaultModel: "GR IIIx",         font: "sans",   accent: null },
    apple:      { label: "Shot on iPhone", defaultModel: "16 Pro",      font: "apple",  accent: null },
    dji:        { label: "DJI",        defaultModel: "Osmo Pocket 3",   font: "italic", accent: null },
    hasselblad: { label: "HASSELBLAD", defaultModel: "X2D 100C",        font: "wide",   accent: "#f97316" },
    xiaomi:     { label: "Xiaomi",     defaultModel: "15 Ultra",        font: "leica",  accent: "#e11d48" },
  };

  function detectBrand(exif = {}) {
    const hay = `${exif.make || ""} ${exif.camera || ""}`.toLowerCase();
    if (hay.includes("fuji")) return "fujifilm";
    if (hay.includes("canon")) return "canon";
    if (hay.includes("nikon")) return "nikon";
    if (hay.includes("leica")) return "leica";
    if (hay.includes("ricoh") || hay.includes("gr iii")) return "ricoh";
    if (hay.includes("apple") || hay.includes("iphone")) return "apple";
    if (hay.includes("dji") || hay.includes("osmo") || hay.includes("fc")) return "dji";
    if (hay.includes("hasselblad")) return "hasselblad";
    if (hay.includes("xiaomi")) return "xiaomi";
    return "sony";
  }

  function cleanModelName(brandKey, rawCamera, overrideModel) {
    if (overrideModel && overrideModel.trim()) return overrideModel.trim();
    const preset = BRAND_PRESETS[brandKey] || BRAND_PRESETS.sony;
    let m = (rawCamera || "").trim();
    if (!m) return preset.defaultModel;
    m = m.replace(/^(SONY|FUJIFILM|CANON|NIKON CORPORATION|NIKON|LEICA CAMERA AG|LEICA|RICOH IMAGING COMPANY, LTD\.|RICOH|APPLE|IPHONE|DJI|HASSELBLAD|XIAOMI)\s*/i, "").trim();
    return m || preset.defaultModel;
  }

  function drawBrandText(ctx, brandKey, model, specsLine, centerX, centerY, barH, isLightText) {
    const preset = BRAND_PRESETS[brandKey] || BRAND_PRESETS.sony;
    const brandSize = Math.max(14, Math.round(barH * 0.25));
    const modelSize = Math.max(12, Math.round(barH * 0.21));
    const specSize = Math.max(10, Math.round(barH * 0.16));

    const primaryColor = isLightText ? "rgba(255,255,255,0.95)" : "rgba(18,20,26,0.94)";
    const modelColor = isLightText ? "rgba(255,255,255,0.72)" : "rgba(70,78,92,0.82)";
    const specColor = isLightText ? "rgba(255,255,255,0.62)" : "rgba(100,110,126,0.78)";

    const getBrandFont = () => {
      if (preset.font === "serif") return `700 ${brandSize}px Georgia, "Times New Roman", serif`;
      if (preset.font === "italic") return `800 italic ${brandSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      if (preset.font === "wide") return `700 ${Math.round(brandSize * 0.9)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      if (preset.font === "apple") return `600 ${Math.round(brandSize * 0.92)}px -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif`;
      return `800 ${brandSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    };

    ctx.save();
    ctx.textBaseline = "middle";

    const hasRedDot = preset.font === "leica";
    const dotR = hasRedDot ? Math.round(brandSize * 0.42) : 0;
    const dotGap = hasRedDot ? Math.round(brandSize * 0.35) : 0;

    ctx.font = getBrandFont();
    const brandW = ctx.measureText(preset.label).width;
    const gap = Math.round(brandSize * 0.5);
    ctx.font = `400 ${modelSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    const modelW = ctx.measureText(model).width;
    const totalW = (hasRedDot ? dotR * 2 + dotGap : 0) + brandW + gap + modelW;

    let x = centerX - totalW / 2;
    const line1Y = centerY - Math.round(barH * 0.13);
    const line2Y = centerY + Math.round(barH * 0.17);

    // Optional iconic Leica / Hasselblad dot
    if (hasRedDot) {
      ctx.beginPath();
      ctx.arc(x + dotR, line1Y, dotR, 0, Math.PI * 2);
      ctx.fillStyle = preset.accent || "#e11d48";
      ctx.fill();
      x += dotR * 2 + dotGap;
    }

    ctx.textAlign = "left";
    ctx.fillStyle = preset.font === "serif" && preset.accent && !isLightText ? preset.accent : primaryColor;
    ctx.font = getBrandFont();
    ctx.fillText(preset.label, x, line1Y);

    ctx.fillStyle = modelColor;
    ctx.font = `400 ${modelSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.fillText(model, x + brandW + gap, line1Y);

    // Line 2: Specs centered
    ctx.textAlign = "center";
    ctx.fillStyle = specColor;
    ctx.font = `400 ${specSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.fillText(specsLine, centerX, line2Y);
    ctx.restore();
  }

  /**
   * Apply Multi-Brand Watermark AND/OR Social Fit Frame (4:5 IG / 9:16 Story without cropping!)
   * opts: { style, fitFrame, brand, modelOverride, exif, author }
   */
  function applyWatermark(srcCanvas, opts = {}) {
    const style = opts.style || "none";
    const fitFrame = opts.fitFrame || "none";
    if (style === "none" && fitFrame === "none") return srcCanvas;

    const exif = opts.exif || {};
    const brandKey = opts.brand && opts.brand !== "auto" ? opts.brand : detectBrand(exif);
    const model = cleanModelName(brandKey, exif.camera, opts.modelOverride);
    const author = (opts.author || "").trim();

    const specParts = [];
    if (exif.focal) specParts.push(exif.focal);
    if (exif.aperture) specParts.push(exif.aperture);
    if (exif.shutter) specParts.push(exif.shutter);
    if (exif.iso) specParts.push(exif.iso.replace(/\s+/g, ""));
    let specsLine = specParts.length
      ? specParts.join("   ")
      : (brandKey === "sony" ? "16-50mm   f/3.5   1/250s   ISO100" : "35mm   f/1.8   1/250s   ISO100");
    if (author) specsLine += `   ·   ${author}`;

    // === MODE A: SOCIAL FIT FRAME (4:5 Instagram or 9:16 Story/Reels — ZERO CROPPING!) ===
    if (fitFrame !== "none") {
      const [ratioKey, bgStyle] = fitFrame.split("-"); // e.g. "45-blur", "45-white", "916-dark"
      const targetAspect = ratioKey === "916" ? 9 / 16 : 4 / 5;
      const baseLong = Math.max(srcCanvas.width, srcCanvas.height, 1440);
      const outW = ratioKey === "916" ? Math.round(Math.min(baseLong, 2160) * (9 / 16)) : Math.round(Math.min(baseLong, 2160));
      const outH = Math.round(outW / targetAspect);

      const out = document.createElement("canvas");
      out.width = outW;
      out.height = outH;
      const ctx = out.getContext("2d");

      const isBlurBg = bgStyle === "blur";
      const isDarkBg = bgStyle === "dark";

      if (isBlurBg) {
        ctx.save();
        const blurPx = Math.max(24, Math.round(outW * 0.032));
        ctx.filter = `blur(${blurPx}px) brightness(0.55) saturate(1.25)`;
        const bgScale = Math.max(outW / srcCanvas.width, outH / srcCanvas.height) * 1.15;
        const bw = srcCanvas.width * bgScale;
        const bh = srcCanvas.height * bgScale;
        ctx.drawImage(srcCanvas, (outW - bw) / 2, (outH - bh) / 2, bw, bh);
        ctx.restore();
      } else {
        ctx.fillStyle = isDarkBg ? "#0a0b0f" : "#ffffff";
        ctx.fillRect(0, 0, outW, outH);
      }

      // Compute inner photo placement leaving clean margins + space for watermark below
      const padX = Math.round(outW * 0.055);
      const topPad = Math.round(outH * 0.06);
      const bottomSpace = style !== "none" ? Math.round(outH * 0.14) : topPad;
      const availW = outW - padX * 2;
      const availH = outH - topPad - bottomSpace;

      const scale = Math.min(availW / srcCanvas.width, availH / srcCanvas.height);
      const dw = Math.round(srcCanvas.width * scale);
      const dh = Math.round(srcCanvas.height * scale);
      const dx = Math.round((outW - dw) / 2);
      const dy = Math.round(topPad + (availH - dh) / 2);

      // Soft drop shadow behind photo on blur/white background
      ctx.save();
      ctx.shadowColor = isDarkBg ? "rgba(0,0,0,0.7)" : "rgba(0,0,0,0.28)";
      ctx.shadowBlur = Math.round(outW * 0.035);
      ctx.shadowOffsetY = Math.round(outW * 0.012);
      ctx.drawImage(srcCanvas, dx, dy, dw, dh);
      ctx.restore();

      if (style !== "none") {
        const barH = Math.max(60, Math.round(outW * 0.105));
        const textY = Math.min(outH - barH * 0.55, dy + dh + (outH - (dy + dh)) * 0.52);
        drawBrandText(ctx, brandKey, model, specsLine, outW / 2, textY, barH, isBlurBg || isDarkBg);
      }
      return out;
    }

    // === MODE B: CLASSIC WATERMARK (Matches user's minimalist reference!) ===
    const W = srcCanvas.width;
    const H = srcCanvas.height;
    const shortSide = Math.min(W, H);

    if (style === "corner") {
      const out = document.createElement("canvas");
      out.width = W;
      out.height = H;
      const ctx = out.getContext("2d");
      ctx.drawImage(srcCanvas, 0, 0);

      const barH = Math.max(54, Math.round(shortSide * 0.088));
      const grad = ctx.createLinearGradient(0, H - barH * 1.4, 0, H);
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(1, "rgba(0,0,0,0.48)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, H - barH * 1.4, W, barH * 1.4);

      drawBrandText(ctx, brandKey, model, specsLine, W / 2, H - barH * 0.52, barH, true);
      return out;
    }

    const barH = Math.max(58, Math.round(shortSide * 0.095));
    const out = document.createElement("canvas");
    out.width = W;
    out.height = H + barH;
    const ctx = out.getContext("2d");
    ctx.drawImage(srcCanvas, 0, 0);

    if (style === "sony-glass") {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, H, W, barH);
      ctx.clip();
      const blurPx = Math.max(14, Math.round(shortSide * 0.025));
      ctx.filter = `blur(${blurPx}px) brightness(0.68) saturate(1.15)`;
      ctx.translate(0, H + barH);
      ctx.scale(1, -1);
      ctx.drawImage(
        srcCanvas,
        0, Math.max(0, H - barH * 2), W, Math.min(H, barH * 2),
        -blurPx, -blurPx, W + blurPx * 2, barH + blurPx * 2
      );
      ctx.restore();
      ctx.fillStyle = "rgba(18, 20, 26, 0.28)";
      ctx.fillRect(0, H, W, barH);
      drawBrandText(ctx, brandKey, model, specsLine, W / 2, H + barH / 2, barH, true);
    } else if (style === "sony-dark") {
      ctx.fillStyle = "#0b0c10";
      ctx.fillRect(0, H, W, barH);
      drawBrandText(ctx, brandKey, model, specsLine, W / 2, H + barH / 2, barH, true);
    } else {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, H, W, barH);
      drawBrandText(ctx, brandKey, model, specsLine, W / 2, H + barH / 2, barH, false);
    }

    return out;
  }

  return {
    parseExifFromArrayBuffer,
    applyWatermark,
    detectBrand,
    BRAND_PRESETS,
  };
})();
