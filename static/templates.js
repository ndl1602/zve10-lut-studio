/**
 * NDL Studio PRO — Generative AI Motion Video Studio (v9.0)
 * Powered by Real Cloud LLM (/api/ai/template) + Unlimited Procedural Blueprint Renderer:
 *  - 8 Backdrops (grid3d, aurora, spotlight, bokeh, cyber, minimal, sunburst, film)
 *  - 8 Broadcast/Cinema Overlays (news-ticker, letterbox, viewfinder, magazine, live-badge, tech-hud, polaroid, none)
 *  - 6 Transitions (laser-wipe, zoom-pop, crossfade, slide-left, glitch-flash, iris-glow)
 *  - 4 Typography Styles (broadcast, bold, serif, mono)
 *  - Unlimited Custom Hex Palettes, Badge Text, Logo/Emblem, Multi-Media Scenes & Procedural AI BGM
 */

window.VideoTemplateStudio = (() => {
  const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t), 3);
  const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * clamp(t)));
  const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  // --- 8 QUICK-PICK PRO PRESETS (Each maps cleanly to the Generative Blueprint engine!) ---
  const TEMPLATES = [
    {
      id: "news-broadcast",
      name: "Intro Bản Tin / Tổng Kết",
      tag: "HOT · AE",
      ratio: "16:9",
      backdropStyle: "grid3d",
      overlayStyle: "news-ticker",
      transitionStyle: "laser-wipe",
      fontStyle: "broadcast",
      badgeText: "BẢN TIN",
      bg1: "#450a0a",
      bg2: "#050204",
      accent: "#dc2626",
      accent2: "#f59e0b",
      bgm: "broadcast",
      defaultTitle: "TỔNG KẾT 2026",
      defaultSub: "BẢN TIN CHUYÊN ĐỀ · VÌ DÂN PHỤC VỤ",
      defaultFooter: "CHƯƠNG TRÌNH TRUYỀN HÌNH ĐẶC BIỆT · NDL STUDIO PRO",
      sceneDur: 2.6,
      desc: "Nền lưới 3D đỏ ánh kim, tia quét laser, ghép ảnh/video bay, logo phát sáng & dòng chữ chạy bản tin.",
    },
    {
      id: "corporate-summit",
      name: "Hội Nghị / Sự Kiện Gold",
      tag: "PRO",
      ratio: "16:9",
      backdropStyle: "spotlight",
      overlayStyle: "live-badge",
      transitionStyle: "iris-glow",
      fontStyle: "broadcast",
      badgeText: "SỰ KIỆN 2026",
      bg1: "#172554",
      bg2: "#030612",
      accent: "#2563eb",
      accent2: "#fbbf24",
      bgm: "epic",
      defaultTitle: "HỘI NGHỊ TỔNG KẾT 2026",
      defaultSub: "ĐỔI MỚI · PHÁT TRIỂN · VỮNG BƯỚC TƯƠNG LAI",
      defaultFooter: "SỰ KIỆN CHÍNH THỨC · HD 60FPS",
      sceneDur: 2.8,
      desc: "Trang trọng, uy nghiêm với tông xanh hoàng gia, tia đèn sân khấu & hạt ánh sáng vàng gold 3D.",
    },
    {
      id: "cinema-trailer",
      name: "Trailer Điện Ảnh 2.39:1",
      tag: "CINEMA",
      ratio: "16:9",
      backdropStyle: "film",
      overlayStyle: "letterbox",
      transitionStyle: "crossfade",
      fontStyle: "serif",
      badgeText: "CINEMA",
      bg1: "#1c1917",
      bg2: "#040508",
      accent: "#f97316",
      accent2: "#38bdf8",
      bgm: "epic",
      defaultTitle: "HÀNH TRÌNH THANH XUÂN",
      defaultSub: "A FILM BY NGUYỄN ĐỨC LƯƠNG",
      defaultFooter: "SHOT ON SONY ZV-E10 · 4K CINEMA",
      sceneDur: 2.5,
      desc: "Khung điện ảnh 2.39:1, ánh sáng lens flare & bụi phim, chuyển cảnh mượt chuẩn Hollywood.",
    },
    {
      id: "sony-travel-reel",
      name: "Travel Vlog Sony ZV-E10",
      tag: "REELS",
      ratio: "9:16",
      backdropStyle: "aurora",
      overlayStyle: "viewfinder",
      transitionStyle: "slide-left",
      fontStyle: "bold",
      badgeText: "SONY ZV-E10",
      bg1: "#0f2937",
      bg2: "#04080f",
      accent: "#f59e0b",
      accent2: "#34d399",
      bgm: "chill",
      defaultTitle: "ĐÀ LẠT TRONG SƯƠNG",
      defaultSub: "SONY ZV-E10 · E PZ 16-50MM OSS",
      defaultFooter: "VIETNAM TRAVEL DIARY · 2026",
      sceneDur: 2.2,
      desc: "Dựng Reels/TikTok du lịch từ ảnh & clip ZV-E10: lia máy mượt, khung viewfinder REC 4K.",
    },
    {
      id: "portrait-magazine",
      name: "Chân Dung Tạp Chí Vogue",
      tag: "FASHION",
      ratio: "9:16",
      backdropStyle: "minimal",
      overlayStyle: "magazine",
      transitionStyle: "crossfade",
      fontStyle: "serif",
      badgeText: "ISSUE 2026",
      bg1: "#1f1423",
      bg2: "#07050a",
      accent: "#ec4899",
      accent2: "#f8fafc",
      bgm: "chill",
      defaultTitle: "ELEGANCE 2026",
      defaultSub: "PORTRAIT EDITORIAL COLLECTION",
      defaultFooter: "NDL STUDIO · FASHION ISSUE",
      sceneDur: 2.4,
      desc: "Bố cục tạp chí thời trang cao cấp, chữ serif thanh lịch, khung viền editorial sang trọng.",
    },
    {
      id: "product-launch",
      name: "Giới Thiệu Sản Phẩm / Tech",
      tag: "TECH",
      ratio: "16:9",
      backdropStyle: "cyber",
      overlayStyle: "tech-hud",
      transitionStyle: "laser-wipe",
      fontStyle: "mono",
      badgeText: "NEW GEN",
      bg1: "#0e1c2e",
      bg2: "#030712",
      accent: "#06b6d4",
      accent2: "#a855f7",
      bgm: "beat",
      defaultTitle: "THIẾT KẾ ĐỈNH CAO",
      defaultSub: "CHẤT LƯỢNG VƯỢT TRỘI · PHIÊN BẢN 2026",
      defaultFooter: "KHÁM PHÁ NGAY HÔM NAY",
      sceneDur: 2.0,
      desc: "Sân khấu công nghệ tương lai, khung Tech HUD sắc sảo, tôn bật sản phẩm & thông số.",
    },
    {
      id: "wedding-memory",
      name: "Kỷ Niệm / Cưới / Kỷ Yếu",
      tag: "ROMANTIC",
      ratio: "16:9",
      backdropStyle: "bokeh",
      overlayStyle: "polaroid",
      transitionStyle: "iris-glow",
      fontStyle: "serif",
      badgeText: "MEMORIES",
      bg1: "#2a121b",
      bg2: "#0b060a",
      accent: "#fb7185",
      accent2: "#fde68a",
      bgm: "chill",
      defaultTitle: "KHOẢNH KHẮC ĐẸP NHẤT",
      defaultSub: "LƯU GIỮ THANH XUÂN & YÊU THƯƠNG",
      defaultFooter: "FOREVER MEMORIES · 2026",
      sceneDur: 3.0,
      desc: "Bokeh vàng ấm bay nhẹ nhàng, khung kỷ niệm tinh tế và chuyển cảnh mượt đầy cảm xúc.",
    },
    {
      id: "tiktok-fast-cut",
      name: "TikTok Biến Hình / Thể Thao",
      tag: "TREND",
      ratio: "9:16",
      backdropStyle: "sunburst",
      overlayStyle: "live-badge",
      transitionStyle: "glitch-flash",
      fontStyle: "bold",
      badgeText: "TREND 2026",
      bg1: "#240a18",
      bg2: "#06040a",
      accent: "#f43f5e",
      accent2: "#22d3ee",
      bgm: "beat",
      defaultTitle: "BIẾN HÌNH 2026",
      defaultSub: "CỰC CHÁY · CHẤT LƯỢNG CAO",
      defaultFooter: "@NDLSTUDIO",
      sceneDur: 1.4,
      desc: "Nhịp cắt nhanh bắt beat cực cuốn, tia năng lượng sunburst & tách màu RGB glitch trendy.",
    },
  ];

  const VALID_BACKDROPS = new Set(["grid3d", "aurora", "spotlight", "bokeh", "cyber", "minimal", "sunburst", "film"]);
  const VALID_OVERLAYS = new Set(["news-ticker", "letterbox", "viewfinder", "magazine", "live-badge", "tech-hud", "polaroid", "none"]);
  const VALID_TRANSITIONS = new Set(["laser-wipe", "zoom-pop", "crossfade", "slide-left", "glitch-flash", "iris-glow"]);
  const VALID_FONTS = new Set(["broadcast", "bold", "serif", "mono"]);
  const VALID_RATIOS = new Set(["16:9", "9:16", "1:1"]);
  const VALID_BGMS = new Set(["broadcast", "epic", "chill", "beat", "none"]);

  function sanitizeHex(val, fallback) {
    return typeof val === "string" && /^#[0-9a-fA-F]{6}$/.test(val.trim()) ? val.trim() : fallback;
  }

  function sanitizeBlueprint(bp, fallback) {
    const f = fallback || TEMPLATES[0];
    return {
      templateId: bp.templateId || "ai-custom",
      title: String(bp.title || f.defaultTitle || "NDL STUDIO 2026").slice(0, 42),
      subtitle: String(bp.subtitle || f.defaultSub || "").slice(0, 72),
      footer: String(bp.footer || f.defaultFooter || "NDL STUDIO PRO").slice(0, 96),
      badgeText: String(bp.badgeText || f.badgeText || "PRO").slice(0, 18).toUpperCase(),
      backdropStyle: VALID_BACKDROPS.has(bp.backdropStyle) ? bp.backdropStyle : f.backdropStyle,
      overlayStyle: VALID_OVERLAYS.has(bp.overlayStyle) ? bp.overlayStyle : f.overlayStyle,
      transitionStyle: VALID_TRANSITIONS.has(bp.transitionStyle) ? bp.transitionStyle : f.transitionStyle,
      fontStyle: VALID_FONTS.has(bp.fontStyle) ? bp.fontStyle : f.fontStyle,
      bg1: sanitizeHex(bp.bg1, f.bg1 || "#121828"),
      bg2: sanitizeHex(bp.bg2, f.bg2 || "#05070c"),
      accent: sanitizeHex(bp.accent, f.accent || "#dc2626"),
      accent2: sanitizeHex(bp.accent2, f.accent2 || "#f59e0b"),
      ratio: VALID_RATIOS.has(bp.ratio) ? bp.ratio : f.ratio,
      bgm: VALID_BGMS.has(bp.bgm) ? bp.bgm : f.bgm,
      sceneDur: clamp(Number(bp.sceneDur) || f.sceneDur || 2.4, 1.2, 4.8),
      sceneCaptions: Array.isArray(bp.sceneCaptions) && bp.sceneCaptions.length > 0
        ? bp.sceneCaptions.map((s) => String(s || "").trim().slice(0, 44)).filter(Boolean)
        : buildAutoSceneCaptions(f.id, 4),
      reason: String(bp.reason || "AI đã thiết kế mẫu hiệu ứng riêng khớp với yêu cầu của bạn."),
      aiPowered: !!bp.aiPowered,
    };
  }

  // --- SMART LOCAL FALLBACK DIRECTOR (Instant, works offline too) ---
  function aiDirectVideo(promptText, mediaItems = []) {
    const raw = (promptText || "").trim();
    const low = raw.toLowerCase();
    const yearMatch = raw.match(/\b(202\d|203\d)\b/);
    const yr = yearMatch ? yearMatch[1] : "2026";

    let base = TEMPLATES[0];
    let bp = {};

    if (/bản tin|công an|tổng kết|quân đội|chính trị|thời sự|truyền hình|phóng sự|an ninh|cảnh sát|báo cáo/.test(low)) {
      base = TEMPLATES[0];
      bp = {
        templateId: "news-broadcast",
        title: /công an|an ninh/.test(low) ? `BẢN TIN CÔNG AN ${yr}` : /tổng kết/.test(low) ? `TỔNG KẾT ${yr}` : `BẢN TIN ĐẶC BIỆT ${yr}`,
        subtitle: /công an|an ninh/.test(low) ? "VÌ NƯỚC QUÊN THÂN · VÌ DÂN PHỤC VỤ" : "CHƯƠNG TRÌNH TỔNG KẾT & ĐIỂM TIN NỔI BẬT",
        badgeText: "BẢN TIN",
        accent: /xanh/.test(low) ? "#2563eb" : "#dc2626",
        reason: "AI thiết kế mẫu Intro Bản Tin trang trọng: nền lưới 3D, tia laser quét, khung kính phát sáng & nhạc bản tin.",
      };
    } else if (/thể thao|bóng đá|gym|chạy bộ|giải đấu|đua xe|sport/.test(low)) {
      base = TEMPLATES[7];
      bp = {
        backdropStyle: "sunburst", overlayStyle: "live-badge", transitionStyle: "zoom-pop", fontStyle: "bold",
        bg1: "#052e16", bg2: "#020b06", accent: "#22c55e", accent2: "#facc15",
        badgeText: "THỂ THAO", ratio: /dọc|9:16|tiktok/.test(low) ? "9:16" : "16:9", bgm: "beat", sceneDur: 1.6,
        title: `THỂ THAO BÙNG NỔ ${yr}`, subtitle: "TỐC ĐỘ · SỨC MẠNH · ĐỈNH CAO",
        sceneCaptions: ["KHỞI ĐỘNG NHỊP ĐẬP", "BỨT TỐC NGOẠN MỤC", "KHOẢNH KHẮC VINH QUANG", "CHINH PHỤC ĐỈNH CAO"],
        reason: "AI dựng mẫu Thể Thao năng lượng cao: tia sunburst xanh–vàng, cắt cảnh zoom-pop bắt nhịp beat sôi động.",
      };
    } else if (/game|gaming|esport|công nghệ|tech|ai|cyber|review|setup|máy tính/.test(low)) {
      base = TEMPLATES[5];
      bp = {
        backdropStyle: "cyber", overlayStyle: "tech-hud", transitionStyle: "glitch-flash", fontStyle: "mono",
        bg1: "#1e1038", bg2: "#05030d", accent: "#a855f7", accent2: "#22d3ee",
        badgeText: "TECH PRO", ratio: /dọc|9:16|tiktok/.test(low) ? "9:16" : "16:9", bgm: "beat", sceneDur: 1.8,
        title: /gaming|game/.test(low) ? `GAMING ARENA ${yr}` : `TECH REVIEW ${yr}`,
        subtitle: "HIỆU NĂNG ĐỈNH CAO · CÔNG NGHỆ TƯƠNG LAI",
        sceneCaptions: ["THIẾT KẾ TƯƠNG LAI", "HIỆU NĂNG VƯỢT TRỘI", "TRẢI NGHIỆM ĐỈNH CAO", "ĐÁNH GIÁ CHI TIẾT"],
        reason: "AI dựng mẫu Công Nghệ / Cyber HUD: lưới neon tím–cyan, chuyển cảnh glitch-flash & font kỹ thuật số.",
      };
    } else if (/trà sữa|cà phê|cafe|quán|khai trương|đồ ăn|ẩm thực|pastel|dễ thương|cute|bánh/.test(low)) {
      base = TEMPLATES[6];
      bp = {
        backdropStyle: "bokeh", overlayStyle: "polaroid", transitionStyle: "iris-glow", fontStyle: "serif",
        bg1: "#3b1d2a", bg2: "#14090e", accent: "#f472b6", accent2: "#fde68a",
        badgeText: "NEW OPEN", ratio: /ngang|16:9/.test(low) ? "16:9" : "9:16", bgm: "chill", sceneDur: 2.1,
        title: /khai trương/.test(low) ? `GRAND OPENING ${yr}` : "HƯƠNG VỊ NGỌT NGÀO",
        subtitle: "THƯỞNG THỨC TRỌN VẸN TỪNG KHOẢNH KHẮC",
        sceneCaptions: ["KHÔNG GIAN ẤM ÁP", "HƯƠNG VỊ ĐỘC ĐÁO", "ƯU ĐÃI ĐẶC BIỆT", "GHÉ THĂM NGAY HÔM NAY"],
        reason: "AI thiết kế mẫu Quán / Ẩm Thực ấm áp: hiệu ứng bokeh pastel hồng–vàng kem, khung ảnh Polaroid & nhạc chill.",
      };
    } else if (/bất động sản|nhà đất|biệt thự|khách sạn|resort|hội nghị|sự kiện|gala|doanh nghiệp|công ty/.test(low)) {
      base = TEMPLATES[1];
      bp = {
        backdropStyle: "spotlight", overlayStyle: "magazine", transitionStyle: "iris-glow", fontStyle: "serif",
        bg1: "#0f172a", bg2: "#020617", accent: "#d97706", accent2: "#fef08a",
        badgeText: "LUXURY", ratio: /dọc|9:16/.test(low) ? "9:16" : "16:9", bgm: "epic", sceneDur: 2.7,
        title: /bất động sản|biệt thự/.test(low) ? "KIẾN TRÚC ĐẲNG CẤP" : `SỰ KIỆN ${yr}`,
        subtitle: "TINH HOA GIÁ TRỊ · CHUẨN MỰC THƯỢNG LƯU",
        reason: "AI dựng mẫu Sang Trọng / Doanh Nghiệp với đèn spotlight, chữ serif vàng gold & nhịp chuyển mượt đẳng cấp.",
      };
    } else if (/du lịch|đà lạt|biển|phú quốc|nha trang|sa pa|hà giang|vlog|travel|chuyến đi/.test(low)) {
      base = TEMPLATES[3];
      const place = raw.match(/(đà lạt|phú quốc|nha trang|đà nẵng|sài gòn|hà nội|sa pa|hà giang|hội an|ninh bình|vũng tàu)/i);
      bp = {
        templateId: "sony-travel-reel",
        title: place ? `${place[1].toUpperCase()} ${yr}` : `NHẬT KÝ HÀNH TRÌNH ${yr}`,
        subtitle: "SHOT ON SONY ZV-E10 · CINEMATIC VLOG",
        ratio: /ngang|youtube|16:9/.test(low) ? "16:9" : "9:16",
        reason: "AI dựng mẫu Du Lịch Sony ZV-E10 với nền cực quang, khung máy ảnh viewfinder & chuyển cảnh trượt mượt.",
      };
    } else if (/cưới|wedding|kỷ yếu|kỷ niệm|tình yêu|cặp đôi|sinh nhật|gia đình/.test(low)) {
      base = TEMPLATES[6];
      bp = {
        templateId: "wedding-memory",
        title: /cưới|wedding/.test(low) ? "OUR WEDDING DAY" : /kỷ yếu/.test(low) ? `KỶ YẾU THANH XUÂN ${yr}` : "KHOẢNH KHẮC ĐÁNG NHỚ",
        ratio: /dọc|9:16|reels/.test(low) ? "9:16" : "16:9",
        reason: "AI dựng mẫu Kỷ Niệm / Cưới lãng mạn với bokeh vàng ấm & nhịp hòa tan sâu lắng.",
      };
    } else if (/tiktok|biến hình|trend|nhanh|cháy|giật|beat|reels/.test(low)) {
      base = TEMPLATES[7];
      bp = {
        templateId: "tiktok-fast-cut",
        title: `TREND ${yr}`,
        reason: "AI dựng mẫu TikTok bắt beat nhanh 1.4s với hiệu ứng glitch-flash cực cuốn.",
      };
    } else if (/tạp chí|thời trang|chân dung|mẫu|fashion|vogue|outfit/.test(low)) {
      base = TEMPLATES[4];
      bp = { templateId: "portrait-magazine", title: `EDITORIAL ${yr}`, reason: "AI dựng mẫu Tạp Chí Thời Trang tối giản sang trọng." };
    } else {
      base = TEMPLATES[2];
      bp = {
        templateId: "cinema-trailer",
        title: raw ? raw.slice(0, 28).toUpperCase() : `CINEMA STORY ${yr}`,
        ratio: /dọc|9:16|tiktok|reels/.test(low) ? "9:16" : "16:9",
        reason: "AI dựng mẫu Điện Ảnh 2.39:1 với lens flare & nhịp dựng chuyên nghiệp.",
      };
    }

    const quoted = raw.match(/["“”'«»]([^"“”'«»]{2,40})["“”'«»]/);
    if (quoted) bp.title = quoted[1].trim().toUpperCase();
    return sanitizeBlueprint({ ...base, ...bp, aiPowered: false }, base);
  }

  // --- REAL CLOUD LLM AI DIRECTOR (/api/ai/template -> Unlimited Custom Templates!) ---
  async function aiDirectVideoAsync(promptText, mediaItems = []) {
    const localFallback = aiDirectVideo(promptText, mediaItems);
    let mediaSummary = "";
    if (window.AIStudio && mediaItems.length > 0) {
      const labels = [];
      for (const m of mediaItems.slice(0, 5)) {
        try {
          const st = m.el ? window.AIStudio.analyzeSource(m.el) : null;
          if (st) labels.push(`${st.sceneLabel} (${st.envLabel})`);
        } catch (_) {}
      }
      mediaSummary = labels.join(", ");
    }

    try {
      const endpoint = window.ndlCloudApi ? window.ndlCloudApi("/api/ai/template") : "/api/ai/template";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: promptText || "",
          mediaCount: Math.max(1, mediaItems.length),
          mediaSummary,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.ok && data.blueprint) {
          return sanitizeBlueprint({ ...data.blueprint, templateId: "ai-custom", aiPowered: true }, localFallback);
        }
      }
    } catch (_) {}

    return localFallback;
  }

  function buildAutoSceneCaptions(tplId, count) {
    const banks = {
      "news-broadcast": ["DẤU ẤN NỔI BẬT", "NHỮNG CON SỐ ẤN TƯỢNG", "HÀNH ĐỘNG VÌ CỘNG ĐỒNG", "BỨT PHÁ & PHÁT TRIỂN", "TẦM NHÌN TƯƠNG LAI"],
      "corporate-summit": ["KHỞI ĐẦU ĐỔI MỚI", "THÀNH TỰU VƯỢT BẬC", "ĐOÀN KẾT VỮNG MẠNH", "HƯỚNG TỚI ĐỈNH CAO", "CHÀO ĐÓN CHƯƠNG MỚI"],
      "cinema-trailer": ["MỌI HÀNH TRÌNH...", "...ĐỀU BẮT ĐẦU TỪ MỘT KHOẢNH KHẮC", "ÁNH SÁNG & CẢM XÚC", "CHÂN THỰC TỪNG KHUNG HÌNH", "KHỞI CHIẾU"],
      "sony-travel-reel": ["CHẠM VÀO BÌNH MINH", "NHỮNG GÓC NHÌN MỚI", "SỐNG TRỌN TỪNG PHÚT GIÂY", "VẺ ĐẸP BẤT TẬN", "HẸN GẶP LẠI"],
      "portrait-magazine": ["TIMELESS BEAUTY", "NATURAL LIGHT", "PURE ELEGANCE", "SIGNATURE LOOK", "FINAL FRAME"],
      "product-launch": ["TINH XẢO TỪNG ĐƯỜNG NÉT", "HIỆU NĂNG VƯỢT TRỘI", "TRẢI NGHIỆM KHÁC BIỆT", "THIẾT KẾ DẪN ĐẦU", "SỞ HỮU NGAY"],
      "wedding-memory": ["NGÀY CHÚNG TA BÊN NHAU", "NỤ CƯỜI HẠNH PHÚC", "TỪNG PHÚT GIÂY ĐÁNG QUÝ", "MÃI MÃI VỀ SAU", "LOVE STORY"],
      "tiktok-fast-cut": ["READY?", "3 · 2 · 1", "BOOM!", "QUÁ CHẤT!", "FOLLOW NGAY"],
    };
    const list = banks[tplId] || banks["cinema-trailer"];
    return Array.from({ length: Math.max(1, count) }, (_, i) => list[i % list.length]);
  }

  // --- DRAWING HELPERS ---
  function hexToRgba(hex, alpha) {
    const clean = (hex || "#ef4444").replace("#", "");
    const n = parseInt(clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean, 16) || 0xef4444;
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return `rgba(${r},${g},${b},${clamp(alpha)})`;
  }

  function fontFamilyFor(fontStyle) {
    if (fontStyle === "serif") return 'Georgia, "Times New Roman", serif';
    if (fontStyle === "mono") return 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    return 'Inter, system-ui, -apple-system, sans-serif';
  }

  function drawMediaCover(ctx, el, W, H, scale = 1.0, panX = 0, panY = 0, alpha = 1) {
    if (!el) return;
    const sw = el.videoWidth || el.naturalWidth || el.width;
    const sh = el.videoHeight || el.naturalHeight || el.height;
    if (!sw || !sh) return;
    ctx.save();
    ctx.globalAlpha = clamp(alpha);
    const fit = Math.max(W / sw, H / sh) * scale;
    const dw = sw * fit, dh = sh * fit;
    ctx.drawImage(el, (W - dw) * 0.5 + panX * W, (H - dh) * 0.5 + panY * H, dw, dh);
    ctx.restore();
  }

  // --- 8 GENERATIVE BACKDROP RENDERERS ---
  function drawBackdrop(ctx, W, H, t, cfg) {
    const style = cfg.backdropStyle || "grid3d";
    const bg1 = cfg.bg1 || "#1b1024";
    const bg2 = cfg.bg2 || "#05060a";
    const accent = cfg.accent || "#dc2626";
    const accent2 = cfg.accent2 || "#f59e0b";

    const g = ctx.createRadialGradient(
      W * (0.5 + Math.sin(t * 0.45) * 0.14), H * 0.42, W * 0.04,
      W * 0.5, H * 0.5, Math.max(W, H) * 0.85
    );
    g.addColorStop(0, bg1);
    g.addColorStop(1, bg2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    if (style === "grid3d" || style === "cyber") {
      ctx.save();
      ctx.strokeStyle = hexToRgba(style === "cyber" ? accent2 : accent, 0.22);
      ctx.lineWidth = 1.25;
      const cy = H * 0.52;
      for (let i = -9; i <= 9; i++) {
        ctx.beginPath();
        ctx.moveTo(W * 0.5 + i * W * 0.04, cy);
        ctx.lineTo(W * 0.5 + i * W * 0.24, H);
        ctx.stroke();
      }
      const speed = (t * 0.65) % 1;
      for (let j = 0; j < 8; j++) {
        const p = Math.pow((j + speed) / 8, 1.75);
        const y = lerp(cy, H, p);
        ctx.beginPath();
        ctx.moveTo(0, y); ctx.lineTo(W, y);
        ctx.stroke();
      }
      if (style === "cyber") {
        // Upper neon horizon pulse
        const lg = ctx.createLinearGradient(0, cy - 30, 0, cy + 30);
        lg.addColorStop(0, "rgba(0,0,0,0)");
        lg.addColorStop(0.5, hexToRgba(accent, 0.45));
        lg.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = lg;
        ctx.fillRect(0, cy - 30, W, 60);
      }
      ctx.restore();
    } else if (style === "aurora") {
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      for (let k = 0; k < 3; k++) {
        const cx = W * (0.25 + k * 0.26 + Math.sin(t * 0.5 + k * 2) * 0.08);
        const cy = H * (0.32 + Math.cos(t * 0.4 + k) * 0.14);
        const ag = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(W, H) * 0.45);
        ag.addColorStop(0, hexToRgba(k % 2 === 0 ? accent : accent2, 0.32));
        ag.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = ag;
        ctx.fillRect(0, 0, W, H);
      }
      ctx.restore();
    } else if (style === "spotlight") {
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      const ang1 = Math.sin(t * 0.7) * 0.16;
      const ang2 = -Math.cos(t * 0.55) * 0.16;
      for (const [ox, ang, col] of [[W * 0.18, ang1, accent2], [W * 0.82, ang2, accent]]) {
        ctx.save();
        ctx.translate(ox, -20);
        ctx.rotate(ang);
        const sg = ctx.createLinearGradient(0, 0, 0, H * 1.1);
        sg.addColorStop(0, hexToRgba(col, 0.34));
        sg.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.moveTo(-20, 0); ctx.lineTo(20, 0); ctx.lineTo(W * 0.28, H * 1.15); ctx.lineTo(-W * 0.28, H * 1.15);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    } else if (style === "sunburst") {
      ctx.save();
      ctx.translate(W * 0.5, H * 0.5);
      ctx.rotate(t * 0.35);
      ctx.globalCompositeOperation = "screen";
      const rays = 14;
      const R = Math.max(W, H) * 0.9;
      for (let i = 0; i < rays; i++) {
        const a0 = (i / rays) * Math.PI * 2;
        const a1 = a0 + (Math.PI / rays) * 0.65;
        ctx.fillStyle = hexToRgba(i % 2 === 0 ? accent : accent2, 0.12);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, R, a0, a1);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    } else if (style === "film") {
      // Subtle animated 35mm dust & subtle warm halation band
      const fg = ctx.createLinearGradient(0, 0, W, H);
      fg.addColorStop(0, hexToRgba(accent, 0.16));
      fg.addColorStop(0.5, "rgba(0,0,0,0)");
      fg.addColorStop(1, hexToRgba(accent2, 0.14));
      ctx.fillStyle = fg;
      ctx.fillRect(0, 0, W, H);
    }

    drawParticles(ctx, W, H, t, style === "bokeh" ? accent2 : accent, style === "minimal" ? 10 : 26, style === "bokeh");
  }

  function drawParticles(ctx, W, H, t, color, count = 24, soft = false) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < count; i++) {
      const seed = i * 97.13;
      const x = ((Math.sin(seed) * 0.5 + 0.5) * W + Math.sin(t * 0.4 + seed) * 28 + W) % W;
      const y = (((Math.cos(seed * 1.3) * 0.5 + 0.5) * H - t * (16 + (i % 5) * 7)) % H + H) % H;
      const r = soft ? (14 + (i % 5) * 15) : (1.5 + (i % 4) * 1.4);
      const a = soft ? (0.07 + (i % 3) * 0.04) : (0.20 + Math.sin(t * 2 + i) * 0.14);
      const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, hexToRgba(color, a));
      rg.addColorStop(1, hexToRgba(color, 0));
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawSweepingFlare(ctx, W, H, progress, color, yPos = 0.5) {
    const x = lerp(-W * 0.25, W * 1.25, progress);
    const y = H * yPos;
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const g = ctx.createRadialGradient(x, y, 2, x, y, W * 0.36);
    g.addColorStop(0, "rgba(255,255,255,0.7)");
    g.addColorStop(0.22, hexToRgba(color, 0.4));
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    const sg = ctx.createLinearGradient(0, y, W, y);
    sg.addColorStop(0, "rgba(255,255,255,0)");
    sg.addColorStop(clamp(x / W), hexToRgba(color, 0.65));
    sg.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = sg;
    ctx.fillRect(0, y - 2, W, 4);
    ctx.restore();
  }

  // --- 8 GENERATIVE OVERLAY HUDs ---
  function drawPersistentOverlay(ctx, W, H, time, cfg) {
    const ov = cfg.overlayStyle || "none";
    const accent = cfg.accent || "#dc2626";
    const accent2 = cfg.accent2 || "#f59e0b";
    const badge = cfg.badgeText || "LIVE";

    if (ov === "letterbox") {
      const barH = H * 0.11;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, W, barH);
      ctx.fillRect(0, H - barH, W, barH);
    } else if (ov === "news-ticker") {
      const barH = Math.round(H * 0.068);
      ctx.fillStyle = "rgba(10, 4, 8, 0.88)";
      ctx.fillRect(0, H - barH, W, barH);
      ctx.fillStyle = accent;
      ctx.fillRect(0, H - barH, W, 2.5);
      const pillW = Math.round(Math.max(100, W * 0.15));
      ctx.fillStyle = accent;
      ctx.fillRect(0, H - barH, pillW, barH);
      ctx.fillStyle = "#fff";
      ctx.font = `800 ${Math.round(barH * 0.45)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(badge, pillW * 0.5, H - barH * 0.5 + 1, pillW - 10);

      const tickerStr = `${cfg.footer || "NDL STUDIO PRO"}   ●   ${cfg.title || ""}   ●   ${cfg.subtitle || ""}   ●   `;
      ctx.save();
      ctx.beginPath();
      ctx.rect(pillW + 10, H - barH, W - pillW - 14, barH);
      ctx.clip();
      ctx.font = `600 ${Math.round(barH * 0.43)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = "left";
      ctx.fillStyle = "#f8fafc";
      const tw = Math.max(400, ctx.measureText(tickerStr).width);
      const scrollX = pillW + 16 - ((time * 95) % tw);
      ctx.fillText(tickerStr, scrollX, H - barH * 0.5 + 1);
      ctx.fillText(tickerStr, scrollX + tw, H - barH * 0.5 + 1);
      ctx.restore();
    } else if (ov === "viewfinder" || ov === "tech-hud") {
      const pad = Math.round(Math.min(W, H) * 0.045);
      const len = Math.round(Math.min(W, H) * 0.042);
      ctx.strokeStyle = ov === "tech-hud" ? hexToRgba(accent2, 0.78) : "rgba(255,255,255,0.6)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pad, pad + len); ctx.lineTo(pad, pad); ctx.lineTo(pad + len, pad);
      ctx.moveTo(W - pad - len, pad); ctx.lineTo(W - pad, pad); ctx.lineTo(W - pad, pad + len);
      ctx.moveTo(pad, H - pad - len); ctx.lineTo(pad, H - pad); ctx.lineTo(pad + len, H - pad);
      ctx.moveTo(W - pad - len, H - pad); ctx.lineTo(W - pad, H - pad); ctx.lineTo(W - pad, H - pad - len);
      ctx.stroke();
      ctx.fillStyle = ov === "tech-hud" ? accent2 : "rgba(255,255,255,0.8)";
      ctx.font = `700 ${Math.round(Math.min(W, H) * 0.022)}px ui-monospace, monospace`;
      ctx.textAlign = "left";
      ctx.fillText(ov === "tech-hud" ? `[ ${badge} ]  SYS·60FPS` : `REC ● 4K 60FPS`, pad + 8, pad + 20);
      ctx.textAlign = "right";
      ctx.fillText(ov === "tech-hud" ? `NDL·AI` : badge, W - pad - 8, pad + 20);
    } else if (ov === "live-badge") {
      const pad = Math.round(Math.min(W, H) * 0.04);
      const bh = Math.round(Math.min(W, H) * 0.046);
      ctx.font = `800 ${Math.round(bh * 0.52)}px Inter, system-ui, sans-serif`;
      const bw = Math.max(82, ctx.measureText(badge).width + 32);
      ctx.fillStyle = accent;
      ctx.fillRect(pad, pad, bw, bh);
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`● ${badge}`, pad + bw * 0.5, pad + bh * 0.5 + 1);
    } else if (ov === "magazine") {
      const pad = Math.round(Math.min(W, H) * 0.036);
      ctx.strokeStyle = hexToRgba(accent2, 0.42);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);
      ctx.fillStyle = hexToRgba(accent2, 0.85);
      ctx.font = `700 ${Math.round(Math.min(W, H) * 0.022)}px Georgia, serif`;
      ctx.textAlign = "center";
      ctx.fillText(`${badge}  ·  ${cfg.footer || "NDL STUDIO"}`, W * 0.5, pad + 18, W - pad * 3);
    } else if (ov === "polaroid") {
      const m = Math.round(Math.min(W, H) * 0.032);
      const bot = Math.round(Math.min(W, H) * 0.082);
      ctx.fillStyle = "rgba(255, 252, 246, 0.94)";
      ctx.fillRect(0, 0, W, m);
      ctx.fillRect(0, 0, m, H);
      ctx.fillRect(W - m, 0, m, H);
      ctx.fillRect(0, H - bot, W, bot);
      ctx.fillStyle = "#1f2937";
      ctx.font = `600 ${Math.round(bot * 0.36)}px Georgia, serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(cfg.footer || cfg.title || "MEMORIES", W * 0.5, H - bot * 0.5, W - m * 3);
    }
  }

  // --- MAIN 60FPS GENERATIVE MOTION FRAME RENDERER ---
  function renderFrame(ctx, W, H, t, cfg) {
    const accent = cfg.accent || "#dc2626";
    const accent2 = cfg.accent2 || "#f59e0b";
    const items = cfg.media || [];
    const sceneDur = Math.max(1.0, cfg.sceneDur || 2.5);
    const introDur = cfg.transitionStyle === "glitch-flash" ? 1.5 : 2.6;
    const outroDur = 3.2;
    const midCount = Math.max(1, items.length);
    const totalDur = introDur + midCount * sceneDur + outroDur;
    const time = t % totalDur;

    // 1. Generative Backdrop
    drawBackdrop(ctx, W, H, time, cfg);

    // 2. Phase Dispatch: INTRO | MONTAGE SCENES | OUTRO
    if (time < introDur) {
      const p = time / introDur;
      if (items.length > 0) {
        drawMediaCover(ctx, items[0].el, W, H, lerp(1.22, 1.06, easeOutCubic(p)), 0, 0, 0.40);
      }
      renderIntroPhase(ctx, W, H, p, time, cfg, accent, accent2);
    } else if (time < introDur + midCount * sceneDur) {
      const mt = time - introDur;
      const idx = Math.min(midCount - 1, Math.floor(mt / sceneDur));
      const localP = (mt - idx * sceneDur) / sceneDur;
      const prevIdx = idx > 0 ? idx - 1 : -1;
      renderMontageScene(ctx, W, H, idx, prevIdx, localP, time, cfg, accent, accent2);
    } else {
      const op = (time - introDur - midCount * sceneDur) / outroDur;
      if (items.length > 0) {
        drawMediaCover(ctx, items[items.length - 1].el, W, H, lerp(1.05, 1.15, op), 0, 0, 0.28);
      }
      renderOutroPhase(ctx, W, H, op, time, cfg, accent, accent2);
    }

    // 3. Persistent Broadcast / Cinema / Magazine / Tech / Polaroid Overlay
    drawPersistentOverlay(ctx, W, H, time, cfg);

    // Subtle filmic vignette
    if (cfg.overlayStyle !== "polaroid") {
      const vg = ctx.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.35, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
      vg.addColorStop(0, "rgba(0,0,0,0)");
      vg.addColorStop(1, "rgba(0,0,0,0.45)");
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);
    }

    return totalDur;
  }

  function renderIntroPhase(ctx, W, H, p, t, cfg, accent, accent2) {
    const e = easeOutExpo(Math.min(1, p * 1.4));
    const fadeOut = p > 0.82 ? 1 - (p - 0.82) / 0.18 : 1;
    const isPlateStyle = cfg.backdropStyle === "grid3d" || cfg.backdropStyle === "spotlight" || cfg.backdropStyle === "cyber";

    // Subtle tinted glaze
    ctx.fillStyle = hexToRgba(cfg.bg1 || "#121828", 0.45);
    ctx.fillRect(0, 0, W, H);

    // Floating holographic mosaic tiles for broadcast / corporate / cyber styles
    if (isPlateStyle && (cfg.media || []).length > 0) {
      ctx.save();
      ctx.globalAlpha = 0.26 * fadeOut;
      const tiles = Math.min(4, cfg.media.length);
      for (let i = 0; i < tiles; i++) {
        const tx = ((i % 2 === 0 ? 0.13 : 0.61) + Math.sin(t + i) * 0.03) * W;
        const ty = ((i < 2 ? 0.14 : 0.54) + Math.cos(t * 0.8 + i) * 0.02) * H;
        const tw = W * 0.26, th = H * 0.24;
        ctx.strokeStyle = hexToRgba(accent2, 0.65);
        ctx.lineWidth = 2;
        ctx.strokeRect(tx, ty, tw, th);
        ctx.drawImage(cfg.media[i].el, tx, ty, tw, th);
      }
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha = clamp(e * fadeOut);
    const plateW = Math.min(W * 0.84, 960);
    const plateH = Math.min(H * 0.36, 265);
    const px = (W - plateW) * 0.5;
    const py = (H - plateH) * 0.5;

    if (isPlateStyle) {
      ctx.fillStyle = hexToRgba(cfg.bg1 || "#450a0a", 0.72);
      ctx.fillRect(px, py, plateW, plateH);
      ctx.strokeStyle = hexToRgba(accent2, 0.85);
      ctx.lineWidth = 2.5;
      ctx.strokeRect(px, py, plateW, plateH);
      const lw = plateW * easeOutCubic(Math.min(1, p * 1.8));
      ctx.fillStyle = accent2;
      ctx.fillRect((W - lw) * 0.5, py - 2, lw, 4);
      ctx.fillRect((W - lw) * 0.5, py + plateH - 2, lw, 4);
    }

    let titleOffsetY = 0;
    if (cfg.logoImg) {
      const lSize = Math.round(Math.min(W, H) * 0.12);
      ctx.save();
      ctx.shadowColor = hexToRgba(accent2, 0.75);
      ctx.shadowBlur = 18;
      ctx.drawImage(cfg.logoImg, (W - lSize) * 0.5, py + plateH - lSize * 0.55, lSize, lSize);
      ctx.restore();
      titleOffsetY = -lSize * 0.16;
    }

    const scale = lerp(1.18, 1.0, e);
    ctx.translate(W * 0.5, H * 0.5 + titleOffsetY);
    ctx.scale(scale, scale);

    const fam = fontFamilyFor(cfg.fontStyle);
    const baseFont = Math.round(Math.min(W * 0.072, H * 0.096));
    ctx.font = `${cfg.fontStyle === "serif" ? "700" : "900"} ${baseFont}px ${fam}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(0,0,0,0.88)";
    ctx.shadowBlur = 24;
    ctx.fillStyle = "#ffffff";
    ctx.fillText(cfg.title || "TỔNG KẾT 2026", 0, -baseFont * 0.18, plateW * 0.92);

    const subFont = Math.round(baseFont * 0.34);
    ctx.shadowBlur = 10;
    ctx.font = `700 ${subFont}px ${fam}`;
    ctx.fillStyle = accent2;
    ctx.fillText(cfg.subtitle || "", 0, baseFont * 0.48, plateW * 0.90);
    ctx.restore();

    drawSweepingFlare(ctx, W, H, p, accent2, 0.5);
  }

  function renderMontageScene(ctx, W, H, idx, prevIdx, p, t, cfg, accent, accent2) {
    const items = cfg.media || [];
    const cur = items[idx % Math.max(1, items.length)];
    const prev = prevIdx >= 0 ? items[prevIdx % Math.max(1, items.length)] : null;
    const tr = cfg.transitionStyle || "crossfade";
    const transP = clamp(p / 0.24);

    const dir = idx % 2 === 0 ? 1 : -1;
    const kbScale = idx % 3 === 0 ? lerp(1.04, 1.15, p) : lerp(1.14, 1.04, p);
    const kbPanX = dir * lerp(-0.025, 0.025, easeInOutCubic(p));

    if (prev && transP < 1) {
      const slidePrev = tr === "slide-left" ? -easeInOutCubic(transP) : 0;
      drawMediaCover(ctx, prev.el, W, H, 1.10, slidePrev, 0, tr === "slide-left" ? 1 : 1 - easeInOutCubic(transP));
    }

    if (cur) {
      if ((tr === "glitch-flash" || tr === "zoom-pop") && transP < 1) {
        const popScale = lerp(1.38, 1.06, easeOutExpo(transP));
        const jitterX = tr === "glitch-flash" && transP < 0.4 ? Math.sin(t * 90) * 0.02 : 0;
        drawMediaCover(ctx, cur.el, W, H, popScale, jitterX, 0, 1);
        ctx.fillStyle = hexToRgba(tr === "glitch-flash" ? accent2 : "#ffffff", (1 - transP) * 0.48);
        ctx.fillRect(0, 0, W, H);
      } else if (tr === "slide-left" && transP < 1) {
        drawMediaCover(ctx, cur.el, W, H, kbScale, lerp(1.0, 0, easeOutCubic(transP)), 0, 1);
      } else if (tr === "laser-wipe" && transP < 1) {
        const cutX = W * easeInOutCubic(transP);
        ctx.save();
        ctx.beginPath(); ctx.rect(0, 0, cutX, H); ctx.clip();
        drawMediaCover(ctx, cur.el, W, H, kbScale, kbPanX, 0, 1);
        ctx.restore();
        ctx.fillStyle = accent2;
        ctx.fillRect(cutX - 2, 0, 4, H);
      } else {
        drawMediaCover(ctx, cur.el, W, H, kbScale, kbPanX, 0, easeInOutCubic(transP));
      }
    }

    // Iris glow flash on cut
    if (tr === "iris-glow" && transP < 1) {
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      const ig = ctx.createRadialGradient(W * 0.5, H * 0.5, 0, W * 0.5, H * 0.5, Math.max(W, H) * 0.6);
      ig.addColorStop(0, hexToRgba(accent2, (1 - transP) * 0.55));
      ig.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = ig;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    // Scene Caption Lower-Third
    const capList = cfg.sceneCaptions || [];
    const cap = capList[idx] || "";
    if (cap) {
      const ce = easeOutCubic(clamp((p - 0.12) / 0.22));
      const cf = p > 0.85 ? clamp(1 - (p - 0.85) / 0.15) : 1;
      const fam = fontFamilyFor(cfg.fontStyle);
      ctx.save();
      ctx.globalAlpha = ce * cf;
      const fSize = Math.round(Math.min(W, H) * (tr === "glitch-flash" || tr === "zoom-pop" ? 0.058 : 0.042));
      ctx.font = `800 ${fSize}px ${fam}`;
      const tw = ctx.measureText(cap).width;
      const boxW = Math.min(W * 0.86, tw + 36);
      const boxH = fSize * 1.68;

      if (tr === "glitch-flash" || tr === "zoom-pop" || cfg.overlayStyle === "magazine") {
        const bx = (W - boxW) * 0.5;
        const by = H * 0.72 + lerp(20, 0, ce);
        ctx.fillStyle = "rgba(8, 10, 16, 0.76)";
        ctx.fillRect(bx, by, boxW, boxH);
        ctx.fillStyle = accent;
        ctx.fillRect(bx, by + boxH - 3, boxW, 3);
        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(cap, W * 0.5, by + boxH * 0.5, boxW - 18);
      } else {
        const bx = W * 0.055 + lerp(-28, 0, ce);
        const by = H * (cfg.overlayStyle === "news-ticker" ? 0.78 : cfg.overlayStyle === "polaroid" ? 0.76 : 0.80);
        ctx.fillStyle = "rgba(10, 12, 18, 0.80)";
        ctx.fillRect(bx, by, boxW, boxH);
        ctx.fillStyle = accent;
        ctx.fillRect(bx, by, 5, boxH);
        ctx.fillStyle = "#fff";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(cap, bx + 16, by + boxH * 0.5, boxW - 24);
      }
      ctx.restore();
    }

    if (transP < 0.85 && (tr === "laser-wipe" || tr === "slide-left")) {
      drawSweepingFlare(ctx, W, H, transP, accent2, 0.35 + (idx % 3) * 0.15);
    }
  }

  function renderOutroPhase(ctx, W, H, p, t, cfg, accent, accent2) {
    const e = easeOutExpo(Math.min(1, p * 1.5));
    ctx.fillStyle = hexToRgba(cfg.bg1 || "#121828", 0.76);
    ctx.fillRect(0, 0, W, H);
    drawParticles(ctx, W, H, t, accent2, 28, cfg.backdropStyle === "bokeh");

    ctx.save();
    ctx.globalAlpha = e;
    const fam = fontFamilyFor(cfg.fontStyle);
    const baseFont = Math.round(Math.min(W * 0.078, H * 0.102));
    const cy = H * 0.46;

    if (cfg.logoImg) {
      const lSize = Math.round(Math.min(W, H) * 0.14);
      ctx.save();
      ctx.shadowColor = hexToRgba(accent2, 0.8);
      ctx.shadowBlur = 22;
      ctx.drawImage(cfg.logoImg, (W - lSize) * 0.5, cy - baseFont * 1.35 - lSize * 0.35, lSize, lSize);
      ctx.restore();
    }

    const sc = lerp(0.88, 1.0, e);
    ctx.translate(W * 0.5, cy);
    ctx.scale(sc, sc);
    ctx.font = `${cfg.fontStyle === "serif" ? "700" : "900"} ${baseFont}px ${fam}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = hexToRgba(accent, 0.85);
    ctx.shadowBlur = 28;
    ctx.fillStyle = "#fff";
    ctx.fillText(cfg.title || "TỔNG KẾT 2026", 0, 0, W * 0.86);

    const lineW = W * 0.36 * e;
    ctx.fillStyle = accent2;
    ctx.fillRect(-lineW * 0.5, baseFont * 0.62, lineW, 3.5);

    ctx.shadowBlur = 8;
    ctx.font = `700 ${Math.round(baseFont * 0.32)}px ${fam}`;
    ctx.fillStyle = accent2;
    ctx.fillText(cfg.subtitle || "", 0, baseFont * 1.08, W * 0.84);
    ctx.restore();

    drawSweepingFlare(ctx, W, H, clamp(p * 1.3), accent2, 0.46);
  }

  // --- PROCEDURAL COPYRIGHT-FREE BROADCAST / EPIC / CHILL / BEAT BGM SYNTHESIZER ---
  function startProceduralBgm(audioCtx, destNode, style, durationSec) {
    if (!audioCtx || !destNode || style === "none") return () => {};
    const master = audioCtx.createGain();
    master.gain.setValueAtTime(0.001, audioCtx.currentTime);
    master.gain.linearRampToValueAtTime(0.28, audioCtx.currentTime + 0.4);
    master.gain.setValueAtTime(0.28, audioCtx.currentTime + Math.max(0.6, durationSec - 1.0));
    master.gain.linearRampToValueAtTime(0.001, audioCtx.currentTime + durationSec);
    master.connect(destNode);

    const stopList = [];
    const now = audioCtx.currentTime;
    const bpm = style === "beat" ? 124 : style === "broadcast" ? 116 : style === "epic" ? 96 : 86;
    const stepDur = 60 / bpm / 2;
    const totalSteps = Math.ceil(durationSec / stepDur);

    const chords =
      style === "broadcast" ? [[130.8, 196.0, 261.6], [146.8, 220.0, 293.7], [110.0, 164.8, 220.0], [130.8, 196.0, 261.6]] :
      style === "epic"      ? [[110.0, 164.8, 220.0], [87.3, 130.8, 174.6], [130.8, 196.0, 261.6], [98.0, 146.8, 196.0]] :
      style === "chill"     ? [[174.6, 220.0, 261.6], [146.8, 174.6, 220.0], [130.8, 164.8, 196.0], [196.0, 246.9, 293.7]] :
                              [[110.0, 130.8, 164.8], [98.0, 123.5, 146.8], [87.3, 110.0, 130.8], [130.8, 164.8, 196.0]];

    const barDur = stepDur * 8;
    const numBars = Math.ceil(durationSec / barDur);
    for (let b = 0; b < numBars; b++) {
      const t0 = now + b * barDur;
      for (const freq of chords[b % chords.length]) {
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = style === "broadcast" || style === "epic" ? "sawtooth" : "triangle";
        osc.frequency.setValueAtTime(freq, t0);
        const filt = audioCtx.createBiquadFilter();
        filt.type = "lowpass";
        filt.frequency.setValueAtTime(style === "chill" ? 650 : 1200, t0);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.11, t0 + 0.25);
        g.gain.linearRampToValueAtTime(0.001, t0 + barDur);
        osc.connect(filt); filt.connect(g); g.connect(master);
        osc.start(t0); osc.stop(t0 + barDur + 0.05);
        stopList.push(osc);
      }
    }

    for (let s = 0; s < totalSteps; s++) {
      const t0 = now + s * stepDur;
      if (t0 > now + durationSec) break;
      if ((style === "broadcast" || style === "beat" || style === "epic") && s % 2 === 0) {
        const k = audioCtx.createOscillator();
        const kg = audioCtx.createGain();
        k.type = "sine";
        k.frequency.setValueAtTime(style === "broadcast" ? 135 : 115, t0);
        k.frequency.exponentialRampToValueAtTime(42, t0 + 0.14);
        kg.gain.setValueAtTime(s % 4 === 0 ? 0.38 : 0.2, t0);
        kg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18);
        k.connect(kg); kg.connect(master);
        k.start(t0); k.stop(t0 + 0.2);
        stopList.push(k);
      }
      if (style === "broadcast" || style === "beat") {
        const notes = chords[Math.floor(s / 8) % chords.length];
        const p = audioCtx.createOscillator();
        const pg = audioCtx.createGain();
        p.type = "triangle";
        p.frequency.setValueAtTime(notes[s % notes.length] * 2, t0);
        pg.gain.setValueAtTime(0.08, t0);
        pg.gain.exponentialRampToValueAtTime(0.001, t0 + stepDur * 0.85);
        p.connect(pg); pg.connect(master);
        p.start(t0); p.stop(t0 + stepDur);
        stopList.push(p);
      }
    }

    return () => {
      stopList.forEach((o) => { try { o.stop(); } catch (_) {} });
      try { master.disconnect(); } catch (_) {}
    };
  }

  return {
    TEMPLATES,
    aiDirectVideo,
    aiDirectVideoAsync,
    buildAutoSceneCaptions,
    renderFrame,
    startProceduralBgm,
  };
})();
