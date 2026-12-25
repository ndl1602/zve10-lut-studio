/**
 * ZV-E10 LUT Studio — 3D LUT Engine & Built-in Sony ZV-E10 LUT Library
 * Generates true 17x17x17 3D LUTs (RGBA Float32/Uint8 2D-strip atlas for WebGL)
 * and parses external .cube files (17 / 33 / 65).
 */

window.NDL_CLOUD_ORIGIN = window.NDL_CLOUD_ORIGIN || "https://ndlstudio.ndl16022001.workers.dev";
window.ndlCloudApi = window.ndlCloudApi || function (path) {
  const clean = path.startsWith("/") ? path : "/" + path;
  if (typeof location === "undefined") return window.NDL_CLOUD_ORIGIN + clean;
  const host = (location.hostname || "").toLowerCase();
  const isWorkerOrigin =
    !window.NDL_NATIVE &&
    location.protocol === "https:" &&
    (host === "ndlstudio.ndl16022001.workers.dev" || host.endsWith(".workers.dev"));
  return isWorkerOrigin ? clean : window.NDL_CLOUD_ORIGIN + clean;
};

window.LUTEngine = (() => {
  const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
  const mix = (a, b, t) => a + (b - a) * t;
  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };

  // --- Color Space Helpers ---
  function rgbToHsl(r, g, b) {
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) * 0.5;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = (g - b) / d + (g < b ? 6 : 0); break;
        case g: h = (b - r) / d + 2; break;
        case b: h = (r - g) / d + 4; break;
      }
      h /= 6;
    }
    return [h, s, l];
  }

  function hslToRgb(h, s, l) {
    h = ((h % 1) + 1) % 1;
    if (s === 0) return [l, l, l];
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return [hue2rgb(p, q, h + 1 / 3), hue2rgb(p, q, h), hue2rgb(p, q, h - 1 / 3)];
  }

  // --- Sony Picture Profile Inverse Curves (Log -> Rec.709) ---
  function slog3ToLinear(v) {
    // Official Sony S-Log3 OETF inverse approximation
    if (v >= 171.2102946929 / 1023.0) {
      return Math.pow(10.0, ((v * 1023.0 - 420.0) / 261.5)) * (0.18 + 0.01) - 0.01;
    }
    return (v * 1023.0 - 95.0) * 0.01125 / (171.2102946929 - 95.0);
  }

  function slog2ToLinear(v) {
    // Sony S-Log2 inverse approximation
    const scaled = (v - 0.030001222851889303) / 0.9699987771481107;
    if (scaled < 0.0) return 0;
    return (Math.pow(10.0, (scaled - 0.616596 - 0.03) / 0.432699) - 0.037584) * 0.9;
  }

  function linearToRec709Filmic(x) {
    // ACES-like filmic roll-off for pleasing Sony highlights
    x = Math.max(0, x * 1.15);
    const a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
    const mapped = clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0, 1);
    return Math.pow(mapped, 1 / 2.2);
  }

  // S-Gamut3.Cine -> Rec.709 approximate color matrix
  function applyMatrix(r, g, b, m) {
    return [
      r * m[0] + g * m[1] + b * m[2],
      r * m[3] + g * m[4] + b * m[5],
      r * m[6] + g * m[7] + b * m[8],
    ];
  }

  const SGAMUT3_TO_REC709 = [
     1.6218, -0.4470, -0.1748,
    -0.0374,  1.0598, -0.0224,
    -0.0265, -0.0806,  1.1071,
  ];

  // --- Sony Input Picture Profiles (Stage 1) ---
  const SONY_PROFILES = [
    {
      id: "none",
      name: "Chuẩn (JPEG / RAW thường)",
      short: "Standard",
      desc: "Không áp dụng chuyển đổi Log. Dùng cho ảnh JPEG Creative Style hoặc RAW đã giải mã.",
      transform: (r, g, b) => [r, g, b],
    },
    {
      id: "slog3",
      name: "Sony S-Log3 → Rec.709",
      short: "S-Log3",
      desc: "Chuyển ảnh/frame quay S-Log3 (PP8 / S-Gamut3.Cine) trên ZV-E10 về màu chuẩn tự nhiên.",
      transform: (r, g, b) => {
        let lr = slog3ToLinear(r), lg = slog3ToLinear(g), lb = slog3ToLinear(b);
        [lr, lg, lb] = applyMatrix(lr, lg, lb, SGAMUT3_TO_REC709);
        return [
          linearToRec709Filmic(lr * 1.35),
          linearToRec709Filmic(lg * 1.35),
          linearToRec709Filmic(lb * 1.35),
        ];
      },
    },
    {
      id: "slog2",
      name: "Sony S-Log2 → Rec.709",
      short: "S-Log2",
      desc: "Chuyển ảnh/frame S-Log2 (PP7) về tương phản chuẩn, giữ chi tiết vùng sáng tốt.",
      transform: (r, g, b) => {
        let lr = slog2ToLinear(r), lg = slog2ToLinear(g), lb = slog2ToLinear(b);
        [lr, lg, lb] = applyMatrix(lr, lg, lb, [
           1.38, -0.28, -0.10,
          -0.05,  1.10, -0.05,
          -0.02, -0.08,  1.10,
        ]);
        return [
          linearToRec709Filmic(lr * 1.25),
          linearToRec709Filmic(lg * 1.25),
          linearToRec709Filmic(lb * 1.25),
        ];
      },
    },
    {
      id: "hlg3",
      name: "Sony HLG3 → Rec.709",
      short: "HLG3",
      desc: "Chuyển màu HLG3 (PP10) về Rec.709 trong trẻo, giảm độ bệt vùng tối.",
      transform: (r, g, b) => {
        const curve = (v) => {
          const x = Math.pow(clamp(v), 1.22);
          return clamp((x - 0.03) * 1.12);
        };
        let rr = curve(r), gg = curve(g), bb = curve(b);
        const luma = 0.2126 * rr + 0.7152 * gg + 0.0722 * bb;
        return [
          clamp(mix(luma, rr, 1.16)),
          clamp(mix(luma, gg, 1.16)),
          clamp(mix(luma, bb, 1.16)),
        ];
      },
    },
    {
      id: "cine4",
      name: "Sony Cine4 → Natural",
      short: "Cine4",
      desc: "Cân bằng độ tương phản và da người cho Picture Profile Cine4 trên Sony.",
      transform: (r, g, b) => {
        const sCurve = (v) => clamp(mix(v, smoothstep(0.02, 0.98, v), 0.35));
        let rr = sCurve(r), gg = sCurve(g), bb = sCurve(b);
        const luma = 0.2126 * rr + 0.7152 * gg + 0.0722 * bb;
        return [
          clamp(mix(luma, rr, 1.12) * 1.02),
          clamp(mix(luma, gg, 1.12) * 1.00),
          clamp(mix(luma, bb, 1.12) * 0.99),
        ];
      },
    },
    {
      id: "apple-log",
      name: "Apple Log → Rec.709 (iPhone Pro)",
      short: "Apple Log",
      desc: "Chuyển màu video/ảnh Apple Log (iPhone 15/16/17 Pro) về Rec.709 trong trẻo, giữ da tự nhiên.",
      transform: (r, g, b) => {
        const inv = (v) => {
          const x = Math.max(0, (v - 0.0928) / 0.9072);
          return Math.pow(2.0, x * 6.2 - 3.6);
        };
        let lr = inv(r), lg = inv(g), lb = inv(b);
        [lr, lg, lb] = applyMatrix(lr, lg, lb, [
           1.32, -0.24, -0.08,
          -0.06,  1.12, -0.06,
          -0.02, -0.10,  1.12,
        ]);
        return [
          linearToRec709Filmic(lr * 1.15),
          linearToRec709Filmic(lg * 1.15),
          linearToRec709Filmic(lb * 1.15),
        ];
      },
    },
    {
      id: "dji-dlogm",
      name: "DJI D-Log M → Rec.709",
      short: "DJI D-Log M",
      desc: "Phục hồi màu chuẩn cho DJI Osmo Pocket 3, Action 4/5 và Flycam Mavic quay D-Log M.",
      transform: (r, g, b) => {
        const curve = (v) => {
          const x = clamp((v - 0.04) * 1.12);
          return clamp(mix(x, smoothstep(0.0, 1.0, x), 0.58));
        };
        let rr = curve(r), gg = curve(g), bb = curve(b);
        const luma = 0.2126 * rr + 0.7152 * gg + 0.0722 * bb;
        return [
          clamp(mix(luma, rr, 1.32)),
          clamp(mix(luma, gg, 1.30)),
          clamp(mix(luma, bb, 1.34)),
        ];
      },
    },
    {
      id: "canon-clog3",
      name: "Canon C-Log3 → Rec.709",
      short: "C-Log3",
      desc: "Chuyển Canon Log 3 (EOS R5/R6/R7/R8/C70) về Rec.709 với sắc da hồng hào đặc trưng Canon.",
      transform: (r, g, b) => {
        const inv = (v) => Math.max(0, (Math.pow(10.0, (v - 0.125) / 0.367) - 1.0) / 14.98);
        let lr = inv(r), lg = inv(g), lb = inv(b);
        [lr, lg, lb] = applyMatrix(lr, lg, lb, [
           1.45, -0.32, -0.13,
          -0.04,  1.08, -0.04,
          -0.02, -0.06,  1.08,
        ]);
        return [
          linearToRec709Filmic(lr * 1.28),
          linearToRec709Filmic(lg * 1.24),
          linearToRec709Filmic(lb * 1.26),
        ];
      },
    },
    {
      id: "fuji-flog2",
      name: "Fujifilm F-Log2 → Rec.709",
      short: "F-Log2",
      desc: "Chuyển Fujifilm F-Log2 (X-T5 / X-H2S / X-S20 / X100VI) về màu điện ảnh Eterna/Rec.709.",
      transform: (r, g, b) => {
        const inv = (v) => Math.max(0, (Math.pow(10.0, (v - 0.384) / 0.245) - 0.064) / 5.555);
        let lr = inv(r), lg = inv(g), lb = inv(b);
        [lr, lg, lb] = applyMatrix(lr, lg, lb, [
           1.50, -0.36, -0.14,
          -0.05,  1.10, -0.05,
          -0.02, -0.08,  1.10,
        ]);
        return [
          linearToRec709Filmic(lr * 1.22),
          linearToRec709Filmic(lg * 1.22),
          linearToRec709Filmic(lb * 1.22),
        ];
      },
    },
    {
      id: "nikon-nlog",
      name: "Nikon N-Log → Rec.709",
      short: "N-Log",
      desc: "Chuyển Nikon N-Log (Z6 III / Z8 / Z9 / Zf) về dải tương phản sâu và màu trung thực.",
      transform: (r, g, b) => {
        const inv = (v) => (v > 0.328 ? Math.exp((v - 0.619) / 0.15) : Math.pow(Math.max(0, v) / 0.65, 3.0) * 0.14);
        let lr = inv(r), lg = inv(g), lb = inv(b);
        [lr, lg, lb] = applyMatrix(lr, lg, lb, [
           1.42, -0.30, -0.12,
          -0.04,  1.09, -0.05,
          -0.02, -0.07,  1.09,
        ]);
        return [
          linearToRec709Filmic(lr * 1.25),
          linearToRec709Filmic(lg * 1.25),
          linearToRec709Filmic(lb * 1.25),
        ];
      },
    },
    {
      id: "gopro-gplog",
      name: "GoPro GP-Log → Rec.709",
      short: "GP-Log",
      desc: "Chuyển màu GoPro Hero 12/13 quay GP-Log về màu hành động trong nét, giữ trời xanh không gắt.",
      transform: (r, g, b) => {
        const curve = (v) => clamp(mix(clamp((v - 0.03) * 1.10), smoothstep(0.0, 1.0, v), 0.62));
        let rr = curve(r), gg = curve(g), bb = curve(b);
        const l = 0.2126 * rr + 0.7152 * gg + 0.0722 * bb;
        return [clamp(mix(l, rr, 1.38)), clamp(mix(l, gg, 1.34)), clamp(mix(l, bb, 1.36))];
      },
    },
    {
      id: "insta360-ilog",
      name: "Insta360 I-Log → Rec.709",
      short: "I-Log",
      desc: "Phục hồi màu cho Insta360 Ace Pro / X4 / GO 3S quay I-Log sáng trong & rực rỡ.",
      transform: (r, g, b) => {
        const curve = (v) => clamp(mix(clamp((v - 0.04) * 1.12), smoothstep(0.0, 1.0, v), 0.56));
        let rr = curve(r), gg = curve(g), bb = curve(b);
        const l = 0.2126 * rr + 0.7152 * gg + 0.0722 * bb;
        return [clamp(mix(l, rr, 1.30)), clamp(mix(l, gg, 1.28)), clamp(mix(l, bb, 1.32))];
      },
    },
    {
      id: "panasonic-vlog",
      name: "Panasonic V-Log → Rec.709",
      short: "V-Log",
      desc: "Chuyển Panasonic LUMIX V-Log (S5II / GH7 / S9) về màu chuẩn giàu chiều sâu & da mượt.",
      transform: (r, g, b) => {
        const inv = (v) => (v >= 0.181 ? Math.pow(10.0, (v - 0.598206) / 0.241514) - 0.00873 : (v - 0.125) / 5.6);
        let lr = Math.max(0, inv(r)), lg = Math.max(0, inv(g)), lb = Math.max(0, inv(b));
        [lr, lg, lb] = applyMatrix(lr, lg, lb, [
           1.52, -0.38, -0.14,
          -0.05,  1.10, -0.05,
          -0.02, -0.08,  1.10,
        ]);
        return [linearToRec709Filmic(lr * 1.3), linearToRec709Filmic(lg * 1.3), linearToRec709Filmic(lb * 1.3)];
      },
    },
    {
      id: "bmd-gen5",
      name: "Blackmagic Film Gen5 → Rec.709",
      short: "BMD Gen5",
      desc: "Chuyển Blackmagic Pocket Cinema (BMPCC 4K/6K / Cinema 6K) Gen5 về chuẩn điện ảnh Rec.709.",
      transform: (r, g, b) => {
        const inv = (v) => Math.max(0, Math.exp((v - 0.406) / 0.0869) - 0.0055);
        let lr = inv(r), lg = inv(g), lb = inv(b);
        [lr, lg, lb] = applyMatrix(lr, lg, lb, [
           1.48, -0.34, -0.14,
          -0.04,  1.09, -0.05,
          -0.02, -0.07,  1.09,
        ]);
        return [linearToRec709Filmic(lr * 1.24), linearToRec709Filmic(lg * 1.24), linearToRec709Filmic(lb * 1.24)];
      },
    },
    {
      id: "arri-logc4",
      name: "ARRI LogC4 → Rec.709",
      short: "ARRI LogC4",
      desc: "Chuyển chuẩn điện ảnh ARRI Alexa LogC4 về Rec.709 với highlight mềm mượt huyền thoại.",
      transform: (r, g, b) => {
        const inv = (v) => Math.max(0, (Math.pow(2.0, 14.0 * ((v - 0.0928) / 0.9072) - 6.0) - 0.01) * 0.45);
        let lr = inv(r), lg = inv(g), lb = inv(b);
        return [linearToRec709Filmic(lr * 1.35), linearToRec709Filmic(lg * 1.32), linearToRec709Filmic(lb * 1.32)];
      },
    },
    {
      id: "red-log3g10",
      name: "RED Log3G10 → Rec.709",
      short: "RED Log3G10",
      desc: "Chuyển RED IPP2 / Log3G10 (Komodo / V-Raptor) về tương phản điện ảnh đậm sâu.",
      transform: (r, g, b) => {
        const inv = (v) => Math.max(0, (Math.pow(10.0, v / 0.224282) - 1.0) / 155.975 - 0.01);
        let lr = inv(r), lg = inv(g), lb = inv(b);
        return [linearToRec709Filmic(lr * 1.32), linearToRec709Filmic(lg * 1.30), linearToRec709Filmic(lb * 1.32)];
      },
    },
  ];

  // --- Recipe-based Color Grading Transform ---
  function applyRecipe(r, g, b, cfg) {
    // 1. Optional exposure/gamma
    if (cfg.exposure) {
      const mul = Math.pow(2, cfg.exposure);
      r *= mul; g *= mul; b *= mul;
    }

    // 2. Contrast S-curve
    if (cfg.contrast) {
      const c = cfg.contrast;
      const sc = (v) => {
        const x = clamp(v);
        const s = x * x * (3 - 2 * x);
        return c >= 0 ? mix(x, s, c) : mix(x, 0.5 + (x - 0.5) * (1 + c * 0.7), 1);
      };
      r = sc(r); g = sc(g); b = sc(b);
    }

    // 3. Highlight rolloff & shadow lift (film matte look)
    if (cfg.fade) {
      const f = cfg.fade;
      r = f + r * (1 - f * 1.15);
      g = f + g * (1 - f * 1.15);
      b = f + b * (1 - f * 1.15);
    }
    if (cfg.highlightRoll) {
      const roll = (v) => v > 0.75 ? 0.75 + (v - 0.75) * (1 - cfg.highlightRoll) : v;
      r = roll(r); g = roll(g); b = roll(b);
    }

    // 4. Temperature & Tint
    if (cfg.temp) {
      r += cfg.temp * 0.12;
      b -= cfg.temp * 0.12;
    }
    if (cfg.tint) {
      g += cfg.tint * 0.10;
      r -= cfg.tint * 0.04;
      b -= cfg.tint * 0.04;
    }

    // 5. Split toning (shadows / midtones / highlights)
    const luma = clamp(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const shW = Math.pow(1 - luma, 2.0);
    const hiW = Math.pow(luma, 2.0);
    const midW = 1 - Math.abs(luma - 0.5) * 2;

    if (cfg.shadows) {
      r += cfg.shadows[0] * shW;
      g += cfg.shadows[1] * shW;
      b += cfg.shadows[2] * shW;
    }
    if (cfg.midtones) {
      r += cfg.midtones[0] * midW;
      g += cfg.midtones[1] * midW;
      b += cfg.midtones[2] * midW;
    }
    if (cfg.highlights) {
      r += cfg.highlights[0] * hiW;
      g += cfg.highlights[1] * hiW;
      b += cfg.highlights[2] * hiW;
    }

    r = clamp(r); g = clamp(g); b = clamp(b);

    // 6. Selective HSL shifts (skin, foliage, sky, reds)
    if (cfg.hsl || cfg.sat !== undefined) {
      let [h, s, l] = rgbToHsl(r, g, b);
      const deg = h * 360;

      if (cfg.hsl) {
        for (const rule of cfg.hsl) {
          let dist = Math.abs(deg - rule.center);
          if (dist > 180) dist = 360 - dist;
          if (dist < rule.width) {
            const w = Math.cos((dist / rule.width) * Math.PI * 0.5);
            if (rule.h) h += (rule.h / 360) * w;
            if (rule.s) s = clamp(s * (1 + rule.s * w));
            if (rule.l) l = clamp(l + rule.l * w);
          }
        }
      }

      if (cfg.sat !== undefined) {
        s = clamp(s * cfg.sat);
      }
      [r, g, b] = hslToRgb(h, s, l);
    }

    // 7. Monochrome / B&W channel mixer
    if (cfg.bw) {
      const [wr, wg, wb] = cfg.bw;
      let gray = clamp(r * wr + g * wg + b * wb);
      if (cfg.bwTone) {
        r = clamp(gray + cfg.bwTone[0] * (1 - Math.abs(gray - 0.5) * 2));
        g = clamp(gray + cfg.bwTone[1] * (1 - Math.abs(gray - 0.5) * 2));
        b = clamp(gray + cfg.bwTone[2] * (1 - Math.abs(gray - 0.5) * 2));
      } else {
        r = g = b = gray;
      }
    }

    return [clamp(r), clamp(g), clamp(b)];
  }

  // --- 24 Curated Built-in LUTs for Sony ZV-E10 ---
  const BUILTIN_LUTS = [
    // === FILM EMULATION ===
    {
      id: "kodak-portra-400",
      name: "Kodak Portra 400",
      category: "film",
      badge: "Film",
      accent: ["#E6B88A", "#8B6F56"],
      desc: "Da người ấm mịn, highlight kem dịu, cực hợp chân dung Sony ZV-E10.",
      recipe: {
        exposure: 0.08, contrast: 0.16, fade: 0.04, highlightRoll: 0.18,
        temp: 0.22, tint: 0.04, sat: 0.96,
        shadows: [0.02, 0.01, -0.01],
        midtones: [0.03, 0.01, -0.02],
        highlights: [0.04, 0.02, -0.03],
        hsl: [
          { center: 30, width: 35, h: -4, s: 0.08, l: 0.03 },
          { center: 120, width: 45, h: -10, s: -0.22, l: -0.02 },
          { center: 215, width: 45, h: -8, s: -0.10, l: 0.02 },
        ],
      },
    },
    {
      id: "kodak-gold-200",
      name: "Kodak Gold 200",
      category: "film",
      badge: "Film",
      accent: ["#F2B84B", "#A65D2E"],
      desc: "Ánh nắng vàng hoài niệm, ấm áp rực rỡ cho du lịch & đường phố ban ngày.",
      recipe: {
        exposure: 0.05, contrast: 0.24, fade: 0.03, highlightRoll: 0.15,
        temp: 0.42, tint: -0.04, sat: 1.08,
        shadows: [0.03, 0.01, -0.03],
        highlights: [0.06, 0.03, -0.05],
        hsl: [
          { center: 45, width: 40, h: -6, s: 0.18, l: 0.02 },
          { center: 115, width: 45, h: -18, s: -0.12, l: -0.02 },
          { center: 210, width: 45, h: -12, s: -0.12, l: 0.0 },
        ],
      },
    },
    {
      id: "kodak-ektar-100",
      name: "Kodak Ektar 100",
      category: "film",
      badge: "Film",
      accent: ["#D94E3B", "#2B6CB0"],
      desc: "Màu phim đậm, tương phản sắc nét, xanh trời và đỏ rất nổi bật.",
      recipe: {
        contrast: 0.34, fade: 0.01, temp: 0.10, sat: 1.20,
        shadows: [-0.01, 0.00, 0.02],
        highlights: [0.03, 0.01, -0.01],
        hsl: [
          { center: 5, width: 30, h: 4, s: 0.22, l: -0.02 },
          { center: 210, width: 45, h: -6, s: 0.18, l: -0.03 },
        ],
      },
    },
    {
      id: "fuji-classic-chrome",
      name: "Fuji Classic Chrome",
      category: "film",
      badge: "Fuji",
      accent: ["#5C7A74", "#C29B70"],
      desc: "Tone màu phóng sự trứ danh của Fujifilm: xanh lá trầm, trời ngả cyan nhẹ.",
      recipe: {
        contrast: 0.28, fade: 0.03, highlightRoll: 0.20,
        temp: 0.06, tint: -0.03, sat: 0.84,
        shadows: [-0.02, 0.01, 0.02],
        highlights: [0.03, 0.02, -0.02],
        hsl: [
          { center: 120, width: 50, h: 14, s: -0.35, l: -0.04 },
          { center: 210, width: 50, h: -16, s: -0.15, l: 0.01 },
          { center: 15, width: 35, h: 5, s: -0.10, l: 0.01 },
        ],
      },
    },
    {
      id: "fuji-classic-neg",
      name: "Fuji Classic Neg",
      category: "film",
      badge: "Fuji",
      accent: ["#3E7C7A", "#D4644E"],
      desc: "Shadow xanh lam cổ điển, màu đỏ-cam bật mạnh, cực chất ảnh đời thường.",
      recipe: {
        contrast: 0.36, fade: 0.02, highlightRoll: 0.14,
        temp: 0.04, sat: 0.94,
        shadows: [-0.04, 0.02, 0.03],
        midtones: [0.02, -0.01, -0.01],
        highlights: [0.04, 0.01, -0.03],
        hsl: [
          { center: 10, width: 35, h: 8, s: 0.20, l: -0.02 },
          { center: 125, width: 45, h: 20, s: -0.25, l: -0.05 },
        ],
      },
    },
    {
      id: "fuji-astia-soft",
      name: "Fuji Astia Portrait",
      category: "film",
      badge: "Fuji",
      accent: ["#F2B6B6", "#8CC4E8"],
      desc: "Chuyển sắc da mềm mại, hồng hào tự nhiên, giữ bầu trời xanh trong.",
      recipe: {
        exposure: 0.06, contrast: 0.12, fade: 0.02, highlightRoll: 0.12,
        temp: 0.04, tint: -0.08, sat: 1.04,
        highlights: [0.02, 0.01, 0.02],
        hsl: [
          { center: 20, width: 35, h: -3, s: 0.06, l: 0.04 },
          { center: 210, width: 45, h: -6, s: 0.10, l: 0.02 },
        ],
      },
    },
    {
      id: "cinestill-800t",
      name: "CineStill 800T",
      category: "film",
      badge: "Night",
      accent: ["#28A9B8", "#E85D4A"],
      desc: "Phim chụp đêm huyền thoại: bóng tối xanh teal, ánh đèn đường cam đỏ rực.",
      recipe: {
        contrast: 0.30, fade: 0.04,
        temp: -0.35, tint: 0.04, sat: 1.06,
        shadows: [-0.05, 0.02, 0.06],
        highlights: [0.07, 0.01, -0.04],
        hsl: [
          { center: 20, width: 40, h: -6, s: 0.25, l: 0.03 },
          { center: 200, width: 50, h: -12, s: 0.15, l: -0.02 },
        ],
      },
    },
    {
      id: "ilford-hp5-bw",
      name: "Ilford HP5 B&W",
      category: "film",
      badge: "B&W",
      accent: ["#A0A0A0", "#2A2A2A"],
      desc: "Trắng đen phim cổ điển, dải xám mịn màng, tương phản vừa phải.",
      recipe: {
        contrast: 0.32, fade: 0.04,
        bw: [0.34, 0.56, 0.10],
        bwTone: [0.008, 0.005, -0.005],
      },
    },

    // === ASIAN / JAPAN / KOREA / LIFESTYLE ===
    {
      id: "tokyo-airy",
      name: "Tokyo Airy Blue",
      category: "asian",
      badge: "Japan",
      accent: ["#9BD7F0", "#F0F5FA"],
      desc: "Trong trẻo kiểu Nhật: sáng nhẹ, xanh da trời pastel, tối nâng nhẹ mềm mắt.",
      recipe: {
        exposure: 0.16, contrast: 0.06, fade: 0.05, highlightRoll: 0.12,
        temp: -0.18, tint: 0.04, sat: 0.92,
        shadows: [-0.02, 0.01, 0.04],
        highlights: [0.00, 0.02, 0.03],
        hsl: [
          { center: 210, width: 50, h: -14, s: 0.14, l: 0.05 },
          { center: 120, width: 45, h: 12, s: -0.18, l: 0.02 },
          { center: 25, width: 35, h: 0, s: -0.06, l: 0.04 },
        ],
      },
    },
    {
      id: "seoul-soft-portrait",
      name: "Seoul Soft Portrait",
      category: "asian",
      badge: "Korea",
      accent: ["#F5CFC7", "#DCD6E8"],
      desc: "Tone Hàn Quốc nịnh da: trắng hồng tự nhiên, tương phản dịu, sạch mắt.",
      recipe: {
        exposure: 0.14, contrast: 0.08, fade: 0.04, highlightRoll: 0.14,
        temp: 0.05, tint: -0.10, sat: 0.94,
        shadows: [0.01, 0.00, 0.02],
        highlights: [0.02, 0.01, 0.01],
        hsl: [
          { center: 22, width: 35, h: -4, s: -0.05, l: 0.06 },
          { center: 55, width: 35, h: -8, s: -0.18, l: 0.02 },
        ],
      },
    },
    {
      id: "kyoto-matcha",
      name: "Kyoto Matcha",
      category: "asian",
      badge: "Japan",
      accent: ["#567D5B", "#D9CBB5"],
      desc: "Xanh lá trà xanh dịu mắt, nắng ấm nhẹ, hợp chụp thiên nhiên, công viên, quán trà.",
      recipe: {
        exposure: 0.04, contrast: 0.18, fade: 0.04,
        temp: 0.14, tint: 0.08, sat: 0.92,
        shadows: [-0.02, 0.02, 0.00],
        highlights: [0.03, 0.03, -0.02],
        hsl: [
          { center: 115, width: 50, h: 10, s: -0.15, l: -0.04 },
          { center: 60, width: 35, h: 12, s: -0.18, l: 0.0 },
        ],
      },
    },
    {
      id: "dalat-misty",
      name: "Đà Lạt Misty Pine",
      category: "asian",
      badge: "VN",
      accent: ["#466B6B", "#C9B39B"],
      desc: "Sương mù lành lạnh, rừng thông xanh trầm, da ấm nổi bật giữa nền mờ.",
      recipe: {
        exposure: -0.04, contrast: 0.22, fade: 0.06, highlightRoll: 0.18,
        temp: -0.14, tint: 0.03, sat: 0.85,
        shadows: [-0.03, 0.02, 0.03],
        highlights: [0.02, 0.01, -0.01],
        hsl: [
          { center: 120, width: 50, h: 22, s: -0.30, l: -0.06 },
          { center: 30, width: 35, h: -2, s: 0.12, l: 0.02 },
        ],
      },
    },
    {
      id: "cafe-warm-cozy",
      name: "Cafe Warm Cozy",
      category: "asian",
      badge: "Cafe",
      accent: ["#B87B4B", "#5E3F2B"],
      desc: "Nâu cà phê ấm cúng, hợp chụp đồ ăn, góc quán, nội thất ánh đèn vàng.",
      recipe: {
        exposure: 0.02, contrast: 0.22, fade: 0.04,
        temp: 0.34, tint: -0.05, sat: 0.92,
        shadows: [0.03, 0.01, -0.02],
        midtones: [0.03, 0.01, -0.02],
        highlights: [0.03, 0.02, -0.03],
        hsl: [
          { center: 35, width: 40, h: -6, s: 0.14, l: -0.01 },
          { center: 210, width: 50, h: 0, s: -0.35, l: 0.0 },
        ],
      },
    },
    {
      id: "pastel-summer",
      name: "Pastel Summer",
      category: "asian",
      badge: "Bright",
      accent: ["#F7B267", "#7FD1AE"],
      desc: "Mùa hè rạng rỡ, màu pastel nhẹ nhàng, cực hợp chụp biển & du lịch.",
      recipe: {
        exposure: 0.14, contrast: 0.10, fade: 0.03,
        temp: 0.12, tint: 0.02, sat: 1.06,
        shadows: [-0.01, 0.02, 0.02],
        highlights: [0.03, 0.02, -0.01],
        hsl: [
          { center: 195, width: 45, h: -12, s: 0.18, l: 0.04 },
          { center: 35, width: 35, h: 4, s: 0.12, l: 0.03 },
        ],
      },
    },

    // === CINEMATIC & MOODY ===
    {
      id: "teal-and-orange",
      name: "Teal & Orange Cinema",
      category: "cinematic",
      badge: "Cinema",
      accent: ["#1E8A9C", "#E87A35"],
      desc: "Phong cách điện ảnh Hollywood: vùng tối xanh ngọc, da & ánh sáng cam ấm.",
      recipe: {
        contrast: 0.34, fade: 0.02, highlightRoll: 0.15,
        temp: 0.08, sat: 1.08,
        shadows: [-0.06, 0.02, 0.05],
        midtones: [0.02, 0.00, -0.02],
        highlights: [0.06, 0.02, -0.04],
        hsl: [
          { center: 30, width: 40, h: -4, s: 0.18, l: 0.01 },
          { center: 205, width: 55, h: -18, s: 0.22, l: -0.03 },
          { center: 115, width: 45, h: 25, s: -0.25, l: -0.04 },
        ],
      },
    },
    {
      id: "moody-forest",
      name: "Moody Dark Forest",
      category: "cinematic",
      badge: "Moody",
      accent: ["#2F5241", "#8A6D4D"],
      desc: "Tối sâu điện ảnh, xanh rừng trầm, cực hợp chụp ngoại cảnh âm u & chân dung.",
      recipe: {
        exposure: -0.10, contrast: 0.36, fade: 0.05, highlightRoll: 0.22,
        temp: -0.04, tint: 0.04, sat: 0.78,
        shadows: [-0.02, 0.02, 0.01],
        highlights: [0.02, 0.01, -0.02],
        hsl: [
          { center: 120, width: 55, h: 16, s: -0.28, l: -0.09 },
          { center: 32, width: 35, h: -4, s: 0.14, l: 0.01 },
        ],
      },
    },
    {
      id: "golden-hour",
      name: "Golden Hour Glow",
      category: "cinematic",
      badge: "Sunset",
      accent: ["#F59E3D", "#8F3D5A"],
      desc: "Ánh hoàng hôn rực rỡ, highlight vàng mật ong, bóng tím nhẹ lãng mạn.",
      recipe: {
        exposure: 0.06, contrast: 0.22, fade: 0.03, highlightRoll: 0.16,
        temp: 0.45, tint: -0.08, sat: 1.10,
        shadows: [0.03, -0.01, 0.03],
        highlights: [0.08, 0.03, -0.06],
      },
    },
    {
      id: "cyberpunk-night",
      name: "Cyberpunk Neon",
      category: "cinematic",
      badge: "Night",
      accent: ["#E03E9D", "#25C2D4"],
      desc: "Đường phố đêm Sài Gòn/Tokyo rực rỡ ánh neon hồng tím & xanh cyan.",
      recipe: {
        contrast: 0.40, fade: 0.02,
        temp: -0.24, tint: -0.14, sat: 1.24,
        shadows: [-0.04, 0.01, 0.07],
        highlights: [0.06, -0.02, 0.05],
        hsl: [
          { center: 320, width: 55, h: 0, s: 0.28, l: 0.02 },
          { center: 195, width: 55, h: -10, s: 0.28, l: 0.01 },
        ],
      },
    },
    {
      id: "noir-dramatic",
      name: "Noir Dramatic B&W",
      category: "cinematic",
      badge: "B&W",
      accent: ["#E0E0E0", "#111111"],
      desc: "Trắng đen tương phản cao kiểu phim Noir, sâu lắng và sắc nét.",
      recipe: {
        exposure: -0.05, contrast: 0.58, fade: 0.01,
        bw: [0.40, 0.48, 0.12],
      },
    },
    {
      id: "vintage-70s",
      name: "Vintage 1970s",
      category: "cinematic",
      badge: "Retro",
      accent: ["#D49B54", "#6B705C"],
      desc: "Màu cổ điển thập niên 70: fade đen rõ, ám vàng xanh nhẹ như ảnh rửa giấy cũ.",
      recipe: {
        contrast: 0.14, fade: 0.09, highlightRoll: 0.24,
        temp: 0.30, tint: 0.06, sat: 0.80,
        shadows: [0.02, 0.03, -0.02],
        highlights: [0.05, 0.03, -0.05],
      },
    },

    // === SONY ZV-E10 VLOG & PRO ===
    {
      id: "sony-clean-vlog",
      name: "ZV-E10 Clean Vlog",
      category: "sony",
      badge: "ZV-E10",
      accent: ["#38BDF8", "#F97316"],
      desc: "Khử nhẹ ám xanh lá đặc trưng của Sony, da hồng tự nhiên, ảnh trong & nét.",
      recipe: {
        exposure: 0.04, contrast: 0.20, highlightRoll: 0.10,
        temp: 0.06, tint: -0.08, sat: 1.06,
        hsl: [
          { center: 28, width: 35, h: -5, s: 0.06, l: 0.02 },
          { center: 110, width: 45, h: 6, s: -0.08, l: 0.0 },
        ],
      },
    },
    {
      id: "sony-vivid-travel",
      name: "ZV-E10 Vivid Travel",
      category: "sony",
      badge: "ZV-E10",
      accent: ["#0EA5E9", "#10B981"],
      desc: "Màu du lịch sống động, trời biển xanh mướt, cỏ cây tươi mà không gắt da.",
      recipe: {
        exposure: 0.04, contrast: 0.26, highlightRoll: 0.12,
        temp: 0.04, tint: -0.04, sat: 1.18,
        hsl: [
          { center: 205, width: 50, h: -4, s: 0.20, l: -0.02 },
          { center: 120, width: 45, h: 4, s: 0.12, l: -0.01 },
          { center: 25, width: 32, h: -3, s: -0.08, l: 0.02 },
        ],
      },
    },
    {
      id: "sony-product-crisp",
      name: "ZV-E10 Product Crisp",
      category: "sony",
      badge: "Studio",
      accent: ["#E2E8F0", "#475569"],
      desc: "Chụp sản phẩm / review cực sạch, trắng trung tính, tương phản sắc sảo.",
      recipe: {
        exposure: 0.06, contrast: 0.28,
        temp: -0.02, tint: -0.03, sat: 1.04,
        shadows: [-0.01, -0.01, 0.00],
        highlights: [0.01, 0.01, 0.01],
      },
    },
    {
      id: "sony-street-grit",
      name: "Sony Street Grit",
      category: "sony",
      badge: "Street",
      accent: ["#64748B", "#D97706"],
      desc: "Chụp đường phố cá tính: giảm bão hòa màu phụ, giữ ấm cam vàng & tương phản mạnh.",
      recipe: {
        contrast: 0.40, fade: 0.03, highlightRoll: 0.15,
        temp: 0.08, sat: 0.82,
        shadows: [-0.02, 0.00, 0.02],
        hsl: [
          { center: 35, width: 35, h: -4, s: 0.28, l: 0.01 },
          { center: 215, width: 50, h: -10, s: -0.25, l: -0.03 },
        ],
      },
    },

    // === EXTRA PRO FILM LUTs ===
    {
      id: "kodak-portra-800",
      name: "Kodak Portra 800",
      category: "film",
      badge: "Film",
      accent: ["#F0A875", "#5E453B"],
      desc: "Phim chân dung thiếu sáng: da vàng ấm mật ong, shadow sâu nhẹ, rất đẹp chụp chiều tà & trong nhà.",
      recipe: {
        exposure: 0.06, contrast: 0.22, fade: 0.04, highlightRoll: 0.20,
        temp: 0.28, tint: -0.04, sat: 1.04,
        shadows: [0.02, 0.00, -0.02],
        midtones: [0.04, 0.01, -0.03],
        highlights: [0.05, 0.02, -0.04],
        hsl: [
          { center: 28, width: 35, h: -3, s: 0.14, l: 0.02 },
          { center: 120, width: 45, h: -8, s: -0.18, l: -0.03 },
        ],
      },
    },
    {
      id: "kodak-ultramax-400",
      name: "Kodak Ultramax 400",
      category: "film",
      badge: "35mm",
      accent: ["#F59E0B", "#2563EB"],
      desc: "Màu phim 35mm quốc dân: xanh dương tươi, vàng nắng rực rỡ, ảnh đời thường sống động.",
      recipe: {
        exposure: 0.04, contrast: 0.28, fade: 0.02, highlightRoll: 0.12,
        temp: 0.16, tint: -0.02, sat: 1.14,
        shadows: [-0.01, 0.01, 0.03],
        highlights: [0.04, 0.02, -0.03],
        hsl: [
          { center: 215, width: 45, h: -6, s: 0.20, l: -0.01 },
          { center: 45, width: 35, h: -4, s: 0.16, l: 0.02 },
        ],
      },
    },
    {
      id: "fuji-pro-400h",
      name: "Fuji Pro 400H",
      category: "film",
      badge: "Fuji",
      accent: ["#8BD3C7", "#F2D7D5"],
      desc: "Huyền thoại ảnh cưới & chân dung: sáng trong, highlight ánh xanh ngọc pastel cực sang.",
      recipe: {
        exposure: 0.14, contrast: 0.10, fade: 0.04, highlightRoll: 0.18,
        temp: -0.06, tint: 0.06, sat: 0.92,
        shadows: [-0.01, 0.02, 0.02],
        highlights: [-0.01, 0.02, 0.02],
        hsl: [
          { center: 140, width: 50, h: 16, s: -0.18, l: 0.04 },
          { center: 24, width: 35, h: -4, s: 0.04, l: 0.04 },
        ],
      },
    },
    {
      id: "fuji-velvia-50",
      name: "Fuji Velvia 50",
      category: "film",
      badge: "Slide",
      accent: ["#10B981", "#7C3AED"],
      desc: "Phim dương bản phong cảnh huyền thoại: màu sâu đậm, tương phản mạnh, xanh lá & trời cực đã mắt.",
      recipe: {
        contrast: 0.40, fade: 0.0, highlightRoll: 0.10,
        temp: 0.02, tint: -0.06, sat: 1.28,
        shadows: [0.01, -0.01, 0.02],
        hsl: [
          { center: 120, width: 45, h: 4, s: 0.22, l: -0.03 },
          { center: 210, width: 45, h: 4, s: 0.24, l: -0.04 },
          { center: 350, width: 30, h: 0, s: 0.20, l: -0.02 },
        ],
      },
    },
    {
      id: "fuji-eterna-cinema",
      name: "Fuji Eterna Cinema",
      category: "film",
      badge: "Fuji",
      accent: ["#64748B", "#94A3B8"],
      desc: "Giả lập giả lập phim điện ảnh Fuji Eterna: tương phản êm dịu, màu trầm tinh tế, không gắt highlight.",
      recipe: {
        contrast: 0.12, fade: 0.06, highlightRoll: 0.26,
        temp: -0.04, tint: 0.03, sat: 0.80,
        shadows: [-0.02, 0.01, 0.02],
        highlights: [0.02, 0.01, -0.01],
      },
    },
    {
      id: "kodak-trix-400",
      name: "Kodak Tri-X 400 B&W",
      category: "film",
      badge: "B&W",
      accent: ["#D4D4D8", "#18181B"],
      desc: "Phim đen trắng đường phố kinh điển: tương phản khỏe, vùng tối sâu, nổi khối cực tốt.",
      recipe: {
        contrast: 0.48, fade: 0.02, highlightRoll: 0.12,
        bw: [0.38, 0.50, 0.12],
      },
    },

    // === EXTRA ASIAN & LIFESTYLE LUTs ===
    {
      id: "hanoi-autumn",
      name: "Hà Nội Autumn",
      category: "asian",
      badge: "VN",
      accent: ["#D97706", "#78350F"],
      desc: "Nắng thu vàng dịu, tường vàng cổ điển, lá chuyển nâu cam trầm ấm đầy chất thơ.",
      recipe: {
        exposure: 0.04, contrast: 0.20, fade: 0.04, highlightRoll: 0.16,
        temp: 0.32, tint: -0.02, sat: 0.95,
        shadows: [0.02, 0.01, -0.02],
        highlights: [0.05, 0.03, -0.04],
        hsl: [
          { center: 95, width: 45, h: -32, s: -0.10, l: -0.02 },
          { center: 35, width: 35, h: -4, s: 0.18, l: 0.01 },
        ],
      },
    },
    {
      id: "saigon-street-dusk",
      name: "Sài Gòn Street Dusk",
      category: "asian",
      badge: "VN",
      accent: ["#F97316", "#312E81"],
      desc: "Chiều tà phố thị: ánh đèn xe & hoàng hôn cam ấm hòa quyện bóng tối xanh tím hiện đại.",
      recipe: {
        contrast: 0.30, fade: 0.03,
        temp: 0.10, tint: -0.08, sat: 1.08,
        shadows: [-0.02, -0.01, 0.05],
        highlights: [0.06, 0.02, -0.03],
        hsl: [
          { center: 28, width: 38, h: -4, s: 0.22, l: 0.02 },
          { center: 220, width: 50, h: -8, s: 0.15, l: -0.03 },
        ],
      },
    },
    {
      id: "okinawa-clear-sea",
      name: "Okinawa Clear Sea",
      category: "asian",
      badge: "Beach",
      accent: ["#06B6D4", "#FEF3C7"],
      desc: "Biển xanh ngọc bích trong vắt, cát trắng sáng, bầu trời xanh mát kiểu du lịch Nhật.",
      recipe: {
        exposure: 0.12, contrast: 0.16, fade: 0.02, highlightRoll: 0.12,
        temp: -0.12, tint: 0.03, sat: 1.10,
        highlights: [0.01, 0.02, 0.03],
        hsl: [
          { center: 195, width: 50, h: -10, s: 0.26, l: 0.04 },
          { center: 42, width: 35, h: 4, s: 0.08, l: 0.03 },
        ],
      },
    },
    {
      id: "jeju-cream-peach",
      name: "Jeju Cream Peach",
      category: "asian",
      badge: "Korea",
      accent: ["#FDBA74", "#FBCFE8"],
      desc: "Tông kem đào ngọt ngào chuẩn Hàn: sáng dịu, da hồng đào mịn màng, cực hợp chụp ngoại cảnh.",
      recipe: {
        exposure: 0.14, contrast: 0.08, fade: 0.05, highlightRoll: 0.18,
        temp: 0.14, tint: -0.08, sat: 0.96,
        shadows: [0.02, 0.01, 0.01],
        highlights: [0.04, 0.02, 0.01],
        hsl: [
          { center: 22, width: 38, h: -4, s: 0.06, l: 0.05 },
          { center: 120, width: 45, h: 12, s: -0.22, l: 0.02 },
        ],
      },
    },
    {
      id: "creamy-milky-skin",
      name: "Creamy Milky Skin",
      category: "asian",
      badge: "Portrait",
      accent: ["#FFE4E6", "#CBD5E1"],
      desc: "Nịnh da trắng sáng trong trẻo, giảm gắt vùng tối, chụp chân dung mẫu bằng ZV-E10 cực đẹp.",
      recipe: {
        exposure: 0.16, contrast: 0.06, fade: 0.04, highlightRoll: 0.16,
        temp: -0.02, tint: -0.09, sat: 0.90,
        shadows: [0.01, 0.01, 0.02],
        hsl: [
          { center: 24, width: 36, h: -5, s: -0.10, l: 0.07 },
          { center: 50, width: 35, h: -8, s: -0.22, l: 0.03 },
        ],
      },
    },
    {
      id: "minimalist-clean-white",
      name: "Minimalist Clean IG",
      category: "asian",
      badge: "IG",
      accent: ["#F8FAFC", "#94A3B8"],
      desc: "Phong cách tối giản Instagram: nền trắng tinh khiết, giảm bão hòa màu thừa, sạch và sang.",
      recipe: {
        exposure: 0.12, contrast: 0.14, fade: 0.02,
        temp: -0.06, tint: -0.02, sat: 0.78,
        highlights: [0.02, 0.02, 0.02],
      },
    },

    // === EXTRA CINEMATIC & HOLLYWOOD LUTs ===
    {
      id: "kodak-2383-print",
      name: "Kodak 2383 Cinema Print",
      category: "cinematic",
      badge: "2383",
      accent: ["#0F766E", "#EA580C"],
      desc: "Màu phim chiếu rạp Hollywood kinh điển (Kodak 2383 D65): tương phản giàu chiều sâu, da ấm, tối xanh sâu.",
      recipe: {
        contrast: 0.38, fade: 0.02, highlightRoll: 0.22,
        temp: 0.10, tint: -0.02, sat: 1.06,
        shadows: [-0.04, 0.01, 0.04],
        midtones: [0.02, 0.00, -0.01],
        highlights: [0.04, 0.02, -0.03],
        hsl: [
          { center: 26, width: 36, h: -4, s: 0.14, l: 0.01 },
          { center: 120, width: 45, h: 16, s: -0.22, l: -0.04 },
          { center: 210, width: 45, h: -12, s: 0.14, l: -0.03 },
        ],
      },
    },
    {
      id: "wong-kar-wai-90s",
      name: "Wong Kar-wai 90s",
      category: "cinematic",
      badge: "HK 90s",
      accent: ["#15803D", "#B91C1C"],
      desc: "Phong cách phim Hồng Kông thập niên 90 (Trùng Khánh Sâm Lâm): ánh đèn xanh lục bảo & đỏ trầm ma mị.",
      recipe: {
        exposure: -0.04, contrast: 0.34, fade: 0.05, highlightRoll: 0.18,
        temp: 0.08, tint: 0.22, sat: 1.08,
        shadows: [-0.03, 0.04, 0.01],
        highlights: [0.05, 0.03, -0.05],
        hsl: [
          { center: 0, width: 35, h: 4, s: 0.28, l: -0.03 },
          { center: 140, width: 55, h: 10, s: 0.18, l: -0.04 },
        ],
      },
    },
    {
      id: "wes-anderson-pastel",
      name: "Wes Anderson Pastel",
      category: "cinematic",
      badge: "Art",
      accent: ["#FACC15", "#5EEAD4"],
      desc: "Màu cổ tích đối xứng kiểu Wes Anderson: vàng mù tạt ấm áp kết hợp xanh bạc hà pastel.",
      recipe: {
        exposure: 0.10, contrast: 0.14, fade: 0.04, highlightRoll: 0.14,
        temp: 0.24, tint: 0.04, sat: 1.04,
        shadows: [-0.01, 0.02, 0.02],
        highlights: [0.04, 0.03, -0.02],
        hsl: [
          { center: 48, width: 35, h: -4, s: 0.24, l: 0.03 },
          { center: 180, width: 45, h: -8, s: 0.20, l: 0.04 },
        ],
      },
    },
    {
      id: "dune-desert-amber",
      name: "Dune Desert Amber",
      category: "cinematic",
      badge: "Sci-Fi",
      accent: ["#D97706", "#451A03"],
      desc: "Tông cát vàng đồng sử thi: đơn sắc ấm sang trọng, tương phản mượt, cực ngầu cho cảnh rộng & nắng gắt.",
      recipe: {
        contrast: 0.32, fade: 0.04, highlightRoll: 0.24,
        temp: 0.44, tint: -0.04, sat: 0.78,
        shadows: [0.02, 0.00, -0.03],
        highlights: [0.06, 0.03, -0.05],
        hsl: [
          { center: 205, width: 60, h: -10, s: -0.45, l: -0.02 },
          { center: 35, width: 40, h: -4, s: 0.22, l: 0.0 },
        ],
      },
    },
    {
      id: "nordic-cold-blue",
      name: "Nordic Cold Blue",
      category: "cinematic",
      badge: "Cold",
      accent: ["#38BDF8", "#1E293B"],
      desc: "Phong cách Bắc Âu lạnh sâu: xanh thép điện ảnh, hợp chụp ngày mưa, sương mù, kiến trúc hiện đại.",
      recipe: {
        exposure: -0.04, contrast: 0.30, fade: 0.04, highlightRoll: 0.16,
        temp: -0.34, tint: 0.02, sat: 0.80,
        shadows: [-0.04, 0.00, 0.05],
        highlights: [-0.01, 0.01, 0.03],
      },
    },
    {
      id: "a24-indie-film",
      name: "A24 Indie Film",
      category: "cinematic",
      badge: "Indie",
      accent: ["#84A98C", "#D4A373"],
      desc: "Màu phim độc lập A24: chân thực, có chiều sâu cảm xúc, đen hơi mờ, highlight mềm tự nhiên.",
      recipe: {
        contrast: 0.20, fade: 0.06, highlightRoll: 0.22,
        temp: 0.12, tint: 0.04, sat: 0.88,
        shadows: [-0.01, 0.02, 0.01],
        highlights: [0.03, 0.02, -0.02],
        hsl: [
          { center: 120, width: 50, h: 12, s: -0.22, l: -0.03 },
          { center: 28, width: 35, h: -2, s: 0.08, l: 0.01 },
        ],
      },
    },
    {
      id: "anamorphic-sunset",
      name: "Anamorphic Sunset",
      category: "cinematic",
      badge: "Cinema",
      accent: ["#F43F5E", "#6366F1"],
      desc: "Hoàng hôn ống kính Anamorphic: bầu trời tím hồng mộng mơ kết hợp ánh nắng cam rực rỡ.",
      recipe: {
        contrast: 0.28, fade: 0.03, highlightRoll: 0.16,
        temp: 0.22, tint: -0.18, sat: 1.14,
        shadows: [0.02, -0.02, 0.06],
        highlights: [0.07, 0.01, -0.03],
      },
    },
    {
      id: "blade-runner-rain",
      name: "Blade Runner Rain",
      category: "cinematic",
      badge: "Night",
      accent: ["#0EA5E9", "#F59E0B"],
      desc: "Đêm mưa tương lai: xanh lam sâu thẳm tương phản mạnh với ánh đèn vàng cam hổ phách.",
      recipe: {
        exposure: -0.06, contrast: 0.42, fade: 0.03,
        temp: -0.22, tint: 0.02, sat: 1.12,
        shadows: [-0.06, 0.01, 0.07],
        highlights: [0.08, 0.03, -0.05],
        hsl: [
          { center: 35, width: 35, h: -6, s: 0.30, l: 0.02 },
          { center: 205, width: 55, h: -10, s: 0.24, l: -0.04 },
        ],
      },
    },

    // === EXTRA SONY ZV-E10 & PRO CAMERA LOOKS ===
    {
      id: "sony-skin-fix-pro",
      name: "Sony Skin Fix Pro",
      category: "sony",
      badge: "Skin",
      accent: ["#FDA4AF", "#FDE68A"],
      desc: "Khử triệt để ám vàng/xanh lá đặc trưng của cảm biến Sony APS-C, giúp da người hồng hào trong trẻo.",
      recipe: {
        exposure: 0.06, contrast: 0.14, highlightRoll: 0.14,
        temp: 0.02, tint: -0.12, sat: 1.02,
        hsl: [
          { center: 48, width: 30, h: -12, s: -0.16, l: 0.03 },
          { center: 22, width: 32, h: -4, s: 0.06, l: 0.03 },
          { center: 105, width: 40, h: 10, s: -0.10, l: 0.0 },
        ],
      },
    },
    {
      id: "leica-look-m11",
      name: "Leica Look (M11)",
      category: "sony",
      badge: "Leica",
      accent: ["#DC2626", "#1F2937"],
      desc: "Chất màu Leica sang trọng: khối nổi sâu, màu đỏ-xanh trầm đậm quý phái, highlight sạch sẽ.",
      recipe: {
        contrast: 0.36, fade: 0.01, highlightRoll: 0.16,
        temp: 0.06, tint: -0.04, sat: 0.96,
        shadows: [-0.02, -0.01, 0.01],
        highlights: [0.02, 0.02, 0.00],
        hsl: [
          { center: 5, width: 30, h: -2, s: 0.22, l: -0.03 },
          { center: 120, width: 45, h: 12, s: -0.20, l: -0.05 },
          { center: 215, width: 45, h: -4, s: 0.08, l: -0.04 },
        ],
      },
    },
    {
      id: "ricoh-gr-positive",
      name: "Ricoh GR Positive Film",
      category: "sony",
      badge: "GR III",
      accent: ["#334155", "#EA580C"],
      desc: "Giả lập Positive Film huyền thoại của Ricoh GR III: tương phản gắt nhẹ, màu đường phố cực chất.",
      recipe: {
        contrast: 0.42, fade: 0.02, highlightRoll: 0.12,
        temp: 0.06, tint: -0.02, sat: 1.12,
        shadows: [-0.02, 0.00, 0.02],
        highlights: [0.02, 0.01, -0.01],
        hsl: [
          { center: 210, width: 45, h: -8, s: 0.16, l: -0.05 },
          { center: 120, width: 45, h: 8, s: -0.14, l: -0.04 },
        ],
      },
    },
    {
      id: "hasselblad-natural",
      name: "Hasselblad Natural Color",
      category: "sony",
      badge: "Pro",
      accent: ["#3B82F6", "#F59E0B"],
      desc: "Chuyển sắc màu siêu mượt chuẩn Medium Format: trung thực, cân bằng hài hòa mọi dải màu.",
      recipe: {
        exposure: 0.04, contrast: 0.18, fade: 0.01, highlightRoll: 0.18,
        temp: 0.02, tint: -0.04, sat: 1.03,
        hsl: [
          { center: 30, width: 35, h: -3, s: 0.04, l: 0.02 },
          { center: 210, width: 45, h: -4, s: 0.06, l: 0.0 },
        ],
      },
    },
    {
      id: "lowlight-clean-night",
      name: "Low-Light Clean Night",
      category: "sony",
      badge: "Night",
      accent: ["#4F46E5", "#F59E0B"],
      desc: "Tối ưu ảnh chụp đêm trên ZV-E10: giữ nền đen sạch, giảm bệt vùng tối, ánh đèn trong trẻo.",
      recipe: {
        exposure: 0.18, contrast: 0.24, fade: 0.0, highlightRoll: 0.20,
        temp: -0.08, tint: -0.04, sat: 1.04,
        shadows: [-0.02, 0.00, 0.02],
        highlights: [0.03, 0.02, -0.02],
      },
    },
    {
      id: "food-coffee-pop",
      name: "Food & Coffee Pop",
      category: "sony",
      badge: "Food",
      accent: ["#D97706", "#16A34A"],
      desc: "Làm nổi bật đồ ăn, bánh ngọt và cà phê: ấm áp ngon mắt, giữ màu rau tươi & độ nét cao.",
      recipe: {
        exposure: 0.08, contrast: 0.24, highlightRoll: 0.12,
        temp: 0.20, tint: -0.03, sat: 1.16,
        hsl: [
          { center: 30, width: 40, h: -3, s: 0.20, l: 0.02 },
          { center: 115, width: 40, h: 4, s: 0.14, l: 0.0 },
        ],
      },
    },

    // === PRO PHOTOGRAPHER & EDITORIAL MAGAZINE ===
    {
      id: "vogue-editorial",
      name: "Vogue Editorial",
      category: "editorial",
      badge: "Vogue",
      accent: ["#1E293B", "#E2E8F0"],
      desc: "Màu tạp chí thời trang cao cấp: tương phản sắc sảo, da sạch sang trọng, khử ám màu thừa.",
      recipe: {
        contrast: 0.34, fade: 0.02, highlightRoll: 0.16,
        temp: 0.02, tint: -0.06, sat: 0.88,
        shadows: [-0.01, -0.01, 0.01],
        highlights: [0.02, 0.02, 0.01],
        hsl: [
          { center: 26, width: 32, h: -3, s: 0.06, l: 0.02 },
          { center: 120, width: 50, h: 12, s: -0.35, l: -0.04 },
        ],
      },
    },
    {
      id: "kinfolk-minimalist",
      name: "Kinfolk Minimalist",
      category: "editorial",
      badge: "Mag",
      accent: ["#D6CFC7", "#78716C"],
      desc: "Phong cách tạp chí Kinfolk: trung tính ấm, bóng mờ dịu nhẹ, tối giản tinh tế kiểu châu Âu.",
      recipe: {
        exposure: 0.08, contrast: 0.12, fade: 0.06, highlightRoll: 0.22,
        temp: 0.10, tint: -0.02, sat: 0.72,
        shadows: [0.01, 0.01, 0.00],
        highlights: [0.02, 0.02, 0.00],
      },
    },
    {
      id: "national-geographic",
      name: "National Geographic",
      category: "editorial",
      badge: "NatGeo",
      accent: ["#FACC15", "#0369A1"],
      desc: "Màu phóng sự du lịch & thiên nhiên trứ danh: giàu chi tiết, chiều sâu mạnh, màu chân thực sống động.",
      recipe: {
        contrast: 0.34, fade: 0.0, highlightRoll: 0.12,
        temp: 0.08, tint: -0.02, sat: 1.16,
        shadows: [-0.01, 0.00, 0.01],
        hsl: [
          { center: 42, width: 35, h: -2, s: 0.18, l: 0.01 },
          { center: 210, width: 45, h: -4, s: 0.18, l: -0.03 },
          { center: 120, width: 45, h: 2, s: 0.08, l: -0.02 },
        ],
      },
    },
    {
      id: "harpers-bazaar-warm",
      name: "Harper's Bazaar Warm",
      category: "editorial",
      badge: "Fashion",
      accent: ["#C28E68", "#3F2E26"],
      desc: "Thời trang nâu đồng sang trọng: da bánh mật óng ả, nền trầm ấm đậm chất studio cao cấp.",
      recipe: {
        contrast: 0.28, fade: 0.03, highlightRoll: 0.18,
        temp: 0.24, tint: -0.05, sat: 0.88,
        shadows: [0.02, 0.00, -0.02],
        highlights: [0.04, 0.02, -0.03],
        hsl: [
          { center: 30, width: 38, h: -4, s: 0.14, l: 0.01 },
          { center: 210, width: 55, h: 0, s: -0.35, l: -0.03 },
        ],
      },
    },
    {
      id: "monocle-documentary",
      name: "Monocle Documentary",
      category: "editorial",
      badge: "Docu",
      accent: ["#475569", "#B45309"],
      desc: "Màu ảnh tài liệu báo chí sắc nét: xanh lam trầm, cam nâu nổi khối, sạch sẽ chuyên nghiệp.",
      recipe: {
        contrast: 0.26, fade: 0.02, highlightRoll: 0.16,
        temp: 0.06, tint: 0.02, sat: 0.86,
        shadows: [-0.02, 0.00, 0.02],
        hsl: [
          { center: 120, width: 45, h: 14, s: -0.28, l: -0.03 },
          { center: 35, width: 35, h: -3, s: 0.12, l: 0.0 },
        ],
      },
    },
    {
      id: "gq-crisp-contrast",
      name: "GQ Crisp Portrait",
      category: "editorial",
      badge: "GQ",
      accent: ["#0F172A", "#64748B"],
      desc: "Chân dung nam tính & sắc lạnh: tương phản cao, da gọn gàng không bóng dầu, nền tối sâu.",
      recipe: {
        contrast: 0.42, fade: 0.01, highlightRoll: 0.14,
        temp: -0.08, tint: -0.04, sat: 0.84,
        shadows: [-0.02, -0.01, 0.02],
        highlights: [0.01, 0.01, 0.02],
      },
    },

    // === WEDDING & LUXURY PORTRAIT ===
    {
      id: "mastin-portra-wedding",
      name: "Mastin Portra Wedding",
      category: "wedding",
      badge: "Wedding",
      accent: ["#FDE8D7", "#9CA3AF"],
      desc: "Preset cưới nổi tiếng của giới nhiếp ảnh Mỹ: váy trắng tinh khôi, da hồng đào mịn, xanh lá dịu.",
      recipe: {
        exposure: 0.14, contrast: 0.10, fade: 0.04, highlightRoll: 0.22,
        temp: 0.10, tint: -0.06, sat: 0.92,
        shadows: [0.01, 0.01, 0.01],
        highlights: [0.02, 0.02, 0.00],
        hsl: [
          { center: 24, width: 34, h: -4, s: 0.04, l: 0.05 },
          { center: 118, width: 48, h: 14, s: -0.28, l: 0.03 },
          { center: 210, width: 45, h: -8, s: -0.10, l: 0.03 },
        ],
      },
    },
    {
      id: "ethereal-white-wedding",
      name: "Ethereal Airy Wedding",
      category: "wedding",
      badge: "Airy",
      accent: ["#FFFFFF", "#E2E8F0"],
      desc: "Sáng trong bồng bềnh kiểu ảnh cưới Hàn Quốc: trắng sạch, bóng tối mềm, cực nịnh da cô dâu.",
      recipe: {
        exposure: 0.22, contrast: 0.06, fade: 0.05, highlightRoll: 0.18,
        temp: -0.02, tint: -0.08, sat: 0.88,
        shadows: [0.01, 0.01, 0.02],
        hsl: [
          { center: 24, width: 36, h: -4, s: -0.06, l: 0.06 },
          { center: 120, width: 45, h: 10, s: -0.25, l: 0.04 },
        ],
      },
    },
    {
      id: "warm-honey-bride",
      name: "Warm Honey Bride",
      category: "wedding",
      badge: "Honey",
      accent: ["#F5C087", "#A16207"],
      desc: "Ảnh cưới ngoại cảnh nắng vàng mật ong: lãng mạn, ấm áp, giữ chi tiết váy cưới không bị cháy.",
      recipe: {
        exposure: 0.08, contrast: 0.18, fade: 0.04, highlightRoll: 0.24,
        temp: 0.30, tint: -0.04, sat: 0.96,
        shadows: [0.02, 0.01, -0.02],
        highlights: [0.05, 0.03, -0.04],
        hsl: [
          { center: 115, width: 48, h: -16, s: -0.24, l: -0.02 },
          { center: 28, width: 34, h: -2, s: 0.08, l: 0.03 },
        ],
      },
    },
    {
      id: "dark-moody-elopement",
      name: "Moody Elopement",
      category: "wedding",
      badge: "Moody",
      accent: ["#57534E", "#92400E"],
      desc: "Ảnh cưới ngoại cảnh rừng/núi trầm lắng kiểu Pinterest: nâu đất sang, xanh lá trầm, da ấm nổi bật.",
      recipe: {
        exposure: -0.06, contrast: 0.30, fade: 0.05, highlightRoll: 0.22,
        temp: 0.18, tint: -0.02, sat: 0.78,
        shadows: [0.01, 0.01, -0.01],
        highlights: [0.03, 0.02, -0.03],
        hsl: [
          { center: 115, width: 55, h: -22, s: -0.38, l: -0.08 },
          { center: 28, width: 35, h: -4, s: 0.18, l: 0.02 },
        ],
      },
    },
    {
      id: "airy-film-wedding",
      name: "Contax 645 Wedding",
      category: "wedding",
      badge: "645",
      accent: ["#D1FAE5", "#FDE68A"],
      desc: "Giả lập máy phim Medium Format Contax 645 chụp cưới: pastel dịu, dải sáng rộng, cực kỳ thơ.",
      recipe: {
        exposure: 0.14, contrast: 0.10, fade: 0.04, highlightRoll: 0.20,
        temp: 0.04, tint: 0.04, sat: 0.90,
        shadows: [-0.01, 0.02, 0.01],
        highlights: [0.02, 0.02, 0.01],
        hsl: [
          { center: 135, width: 45, h: 12, s: -0.18, l: 0.03 },
          { center: 24, width: 32, h: -3, s: 0.04, l: 0.04 },
        ],
      },
    },
    {
      id: "timeless-editorial-bw",
      name: "Timeless Wedding B&W",
      category: "wedding",
      badge: "B&W",
      accent: ["#F1F5F9", "#334155"],
      desc: "Trắng đen ảnh cưới vượt thời gian: dải da sáng mịn, tương phản mềm giàu cảm xúc.",
      recipe: {
        exposure: 0.08, contrast: 0.28, fade: 0.04, highlightRoll: 0.16,
        bw: [0.42, 0.48, 0.10],
        bwTone: [0.004, 0.003, -0.002],
      },
    },

    // === FAMOUS PHOTOGRAPHER & CAMERA SIGNATURES ===
    {
      id: "peter-mckinnon-moody",
      name: "Peter McKinnon Moody",
      category: "editorial",
      badge: "PM",
      accent: ["#0E7490", "#B45309"],
      desc: "Phong cách YouTuber nhiếp ảnh triệu sub: đen sâu, cam cháy nổi bật, xanh dương ngả teal điện ảnh.",
      recipe: {
        exposure: -0.04, contrast: 0.38, fade: 0.04, highlightRoll: 0.18,
        temp: 0.12, tint: -0.02, sat: 0.90,
        shadows: [-0.03, 0.01, 0.03],
        highlights: [0.04, 0.02, -0.03],
        hsl: [
          { center: 32, width: 38, h: -6, s: 0.26, l: 0.01 },
          { center: 205, width: 50, h: -18, s: 0.12, l: -0.05 },
          { center: 120, width: 50, h: 16, s: -0.35, l: -0.06 },
        ],
      },
    },
    {
      id: "brandon-woelfel-neon",
      name: "Brandon Woelfel Bokeh",
      category: "cinematic",
      badge: "Neon",
      accent: ["#38BDF8", "#F472B6"],
      desc: "Tông xanh cyan mộng mơ kết hợp ánh đèn fairy light hồng tím huyền ảo cho chụp đêm chân dung.",
      recipe: {
        exposure: 0.06, contrast: 0.22, fade: 0.05,
        temp: -0.28, tint: -0.14, sat: 1.12,
        shadows: [-0.04, 0.03, 0.07],
        highlights: [0.05, 0.00, 0.05],
        hsl: [
          { center: 190, width: 50, h: -8, s: 0.28, l: 0.03 },
          { center: 325, width: 45, h: 0, s: 0.25, l: 0.03 },
        ],
      },
    },
    {
      id: "sam-kolder-tropical",
      name: "Sam Kolder Travel",
      category: "cinematic",
      badge: "Travel",
      accent: ["#06B6D4", "#F97316"],
      desc: "Màu phim du lịch biển nhiệt đới đỉnh cao: nước biển ngọc lam rực rỡ, da rám nắng cam đồng.",
      recipe: {
        contrast: 0.34, fade: 0.02, highlightRoll: 0.14,
        temp: 0.14, tint: -0.02, sat: 1.10,
        shadows: [-0.05, 0.02, 0.04],
        highlights: [0.05, 0.02, -0.04],
        hsl: [
          { center: 195, width: 55, h: -14, s: 0.30, l: -0.01 },
          { center: 30, width: 38, h: -6, s: 0.24, l: 0.01 },
          { center: 115, width: 45, h: 20, s: -0.22, l: -0.03 },
        ],
      },
    },
    {
      id: "teal-gold-travel",
      name: "Teal & Gold Luxury",
      category: "editorial",
      badge: "Travel",
      accent: ["#0F766E", "#EAB308"],
      desc: "Sang trọng kiểu resort 5 sao: xanh ngọc đậm quý phái hòa cùng ánh nắng vàng kim.",
      recipe: {
        contrast: 0.28, fade: 0.03, highlightRoll: 0.16,
        temp: 0.18, sat: 0.96,
        shadows: [-0.04, 0.02, 0.03],
        highlights: [0.06, 0.04, -0.05],
        hsl: [
          { center: 46, width: 36, h: -4, s: 0.24, l: 0.02 },
          { center: 200, width: 50, h: -16, s: 0.16, l: -0.04 },
        ],
      },
    },
    {
      id: "contax-t2-35mm",
      name: "Contax T2 35mm",
      category: "film",
      badge: "T2",
      accent: ["#E7A977", "#475569"],
      desc: "Chất màu máy phim point-and-shoot huyền thoại Contax T2: ấm nhẹ, nổi khối, flash & nắng rất đẹp.",
      recipe: {
        exposure: 0.06, contrast: 0.26, fade: 0.04, highlightRoll: 0.18,
        temp: 0.16, tint: 0.02, sat: 0.98,
        shadows: [0.01, 0.02, 0.00],
        highlights: [0.04, 0.02, -0.03],
      },
    },
    {
      id: "mamiya-7-medium",
      name: "Mamiya 7 Medium Format",
      category: "film",
      badge: "120mm",
      accent: ["#93C5FD", "#FCD34D"],
      desc: "Độ chuyển sắc mượt mà như phim khổ trung 120mm: trong trẻo, chi tiết shadow cực giàu.",
      recipe: {
        exposure: 0.06, contrast: 0.18, fade: 0.02, highlightRoll: 0.20,
        temp: 0.08, tint: -0.02, sat: 1.02,
        hsl: [
          { center: 210, width: 45, h: -6, s: 0.12, l: 0.02 },
          { center: 35, width: 35, h: -2, s: 0.08, l: 0.02 },
        ],
      },
    },
    {
      id: "canon-warm-skin-r5",
      name: "Canon Color Science (R5)",
      category: "sony",
      badge: "Canon",
      accent: ["#FB7185", "#FBBF24"],
      desc: "Mang chất màu da hồng hào rực rỡ đặc trưng của Canon EOS R5 lên thẳng máy Sony ZV-E10 của bạn!",
      recipe: {
        exposure: 0.06, contrast: 0.20, highlightRoll: 0.14,
        temp: 0.08, tint: -0.12, sat: 1.08,
        hsl: [
          { center: 22, width: 34, h: -5, s: 0.12, l: 0.03 },
          { center: 50, width: 32, h: -10, s: -0.10, l: 0.02 },
          { center: 115, width: 45, h: 6, s: 0.04, l: 0.0 },
        ],
      },
    },
    {
      id: "nikon-z-natural",
      name: "Nikon Z Natural Depth",
      category: "sony",
      badge: "Nikon",
      accent: ["#FACC15", "#1D4ED8"],
      desc: "Chất màu sâu khối, dải tương phản rộng và màu vàng-xanh trung thực chuẩn dòng Nikon Z.",
      recipe: {
        contrast: 0.24, fade: 0.01, highlightRoll: 0.16,
        temp: 0.04, tint: -0.03, sat: 1.06,
        shadows: [-0.01, 0.00, 0.01],
        hsl: [
          { center: 212, width: 45, h: -2, s: 0.12, l: -0.02 },
          { center: 46, width: 34, h: -2, s: 0.10, l: 0.01 },
        ],
      },
    },

    // === PRO CINEMA FILM STOCKS ===
    {
      id: "kodak-vision3-500t",
      name: "Kodak Vision3 500T",
      category: "film",
      badge: "500T",
      accent: ["#0284C7", "#F97316"],
      desc: "Phim nhựa điện ảnh chụp đêm thực thụ: cân bằng tungsten mát mắt, highlight đèn đường ấm mịn.",
      recipe: {
        contrast: 0.26, fade: 0.04, highlightRoll: 0.22,
        temp: -0.26, tint: 0.03, sat: 0.96,
        shadows: [-0.04, 0.02, 0.05],
        highlights: [0.06, 0.02, -0.03],
      },
    },
    {
      id: "kodak-vision3-250d",
      name: "Kodak Vision3 250D",
      category: "film",
      badge: "250D",
      accent: ["#F59E0B", "#15803D"],
      desc: "Phim nhựa Hollywood quay ban ngày: dải sáng rộng, màu da chân thực, nắng vàng dịu tự nhiên.",
      recipe: {
        exposure: 0.04, contrast: 0.22, fade: 0.03, highlightRoll: 0.24,
        temp: 0.16, tint: 0.02, sat: 0.98,
        shadows: [-0.01, 0.01, 0.00],
        highlights: [0.04, 0.02, -0.03],
      },
    },
    {
      id: "agfa-vista-400",
      name: "Agfa Vista 400",
      category: "film",
      badge: "Agfa",
      accent: ["#EF4444", "#22C55E"],
      desc: "Phim Agfa huyền thoại đã ngừng sản xuất: đỏ tươi, xanh lá đậm, cực cá tính cho ảnh street Nhật Bản.",
      recipe: {
        contrast: 0.30, fade: 0.03, highlightRoll: 0.14,
        temp: 0.06, tint: 0.04, sat: 1.12,
        hsl: [
          { center: 4, width: 32, h: 2, s: 0.28, l: -0.02 },
          { center: 125, width: 45, h: 6, s: 0.16, l: -0.02 },
        ],
      },
    },
    {
      id: "lomography-800",
      name: "Lomography 800",
      category: "film",
      badge: "Lomo",
      accent: ["#A855F7", "#F59E0B"],
      desc: "Màu phim Lomo rực rỡ pha chút tím hồng ở bóng tối, cực vui mắt cho ảnh tiệc & đêm phố.",
      recipe: {
        contrast: 0.32, fade: 0.03,
        temp: 0.12, tint: -0.10, sat: 1.22,
        shadows: [0.02, -0.01, 0.04],
        highlights: [0.05, 0.02, -0.03],
      },
    },
    {
      id: "fuji-superia-400",
      name: "Fuji Superia X-Tra 400",
      category: "film",
      badge: "Fuji",
      accent: ["#10B981", "#EC4899"],
      desc: "Phim quốc dân của Fuji: bóng tối hơi ánh xanh lá đặc trưng, màu hồng-đỏ nổi nhẹ rất hoài niệm.",
      recipe: {
        contrast: 0.24, fade: 0.04, highlightRoll: 0.16,
        temp: -0.04, tint: 0.08, sat: 0.96,
        shadows: [-0.02, 0.03, 0.01],
        highlights: [0.02, 0.01, 0.01],
      },
    },
    {
      id: "leica-monochrom-silver",
      name: "Leica Monochrom Silver",
      category: "editorial",
      badge: "Leica",
      accent: ["#F8FAFC", "#09090B"],
      desc: "Trắng đen sắc bạc cao cấp kiểu Leica M11 Monochrom: chuyển xám siêu mịn, đen sâu như nhung.",
      recipe: {
        contrast: 0.44, fade: 0.01, highlightRoll: 0.18,
        bw: [0.30, 0.56, 0.14],
        bwTone: [-0.004, 0.000, 0.008],
      },
    },

    // === LANDSCAPE & ARCHITECTURE PRO ===
    {
      id: "alpine-crisp-blue",
      name: "Alpine Crisp Landscape",
      category: "editorial",
      badge: "Land",
      accent: ["#38BDF8", "#0F172A"],
      desc: "Phong cảnh núi non & tuyết sắc lạnh: không khí trong vắt, xanh trời sâu, chi tiết sắc nét.",
      recipe: {
        contrast: 0.30, fade: 0.01,
        temp: -0.16, tint: -0.02, sat: 1.06,
        hsl: [
          { center: 210, width: 48, h: -6, s: 0.20, l: -0.03 },
          { center: 125, width: 45, h: 12, s: -0.15, l: -0.04 },
        ],
      },
    },
    {
      id: "autumn-maple-rich",
      name: "Autumn Maple Rich",
      category: "editorial",
      badge: "Autumn",
      accent: ["#DC2626", "#D97706"],
      desc: "Mùa thu lá đỏ Nhật Bản/Hàn Quốc rực rỡ: đẩy mạnh đỏ phong & vàng cam, giữ bầu trời xanh sâu.",
      recipe: {
        contrast: 0.28, fade: 0.02,
        temp: 0.22, sat: 1.12,
        hsl: [
          { center: 15, width: 35, h: -4, s: 0.30, l: -0.01 },
          { center: 60, width: 40, h: -22, s: 0.18, l: 0.0 },
          { center: 210, width: 45, h: -4, s: 0.14, l: -0.03 },
        ],
      },
    },
    {
      id: "desert-clay-minimal",
      name: "Desert Clay Minimal",
      category: "editorial",
      badge: "Clay",
      accent: ["#D6A27C", "#7C5E48"],
      desc: "Tông đất nung tối giản siêu hot trên Instagram: ấm dịu, sạch mắt, hợp chụp kiến trúc & thời trang.",
      recipe: {
        exposure: 0.06, contrast: 0.16, fade: 0.05, highlightRoll: 0.20,
        temp: 0.26, tint: -0.04, sat: 0.80,
        hsl: [
          { center: 28, width: 40, h: -4, s: 0.16, l: 0.01 },
          { center: 120, width: 50, h: -15, s: -0.40, l: -0.02 },
        ],
      },
    },
    {
      id: "architectural-steel",
      name: "Architectural Steel",
      category: "editorial",
      badge: "Arch",
      accent: ["#94A3B8", "#1E293B"],
      desc: "Kiến trúc hiện đại & xe cộ: giảm màu thừa, tôn sắc thép xanh lạnh và ánh sáng sắc cạnh.",
      recipe: {
        contrast: 0.38, fade: 0.01,
        temp: -0.18, tint: 0.0, sat: 0.70,
        shadows: [-0.02, 0.00, 0.03],
        highlights: [0.01, 0.02, 0.02],
      },
    },

    // === 20 RARE & HOT TREND PRO LUTs (BRINGING TOTAL TO 100!) ===
    {
      id: "fuji-nostalgic-neg",
      name: "Fuji Nostalgic Neg",
      category: "film",
      badge: "GFX",
      accent: ["#D97706", "#334155"],
      desc: "Giả lập màu phim cao cấp nhất dòng Fujifilm GFX: highlight hổ phách ấm, bóng tối giàu chi tiết.",
      recipe: {
        exposure: 0.04, contrast: 0.24, fade: 0.03, highlightRoll: 0.22,
        temp: 0.24, tint: -0.02, sat: 0.94,
        shadows: [-0.01, 0.01, 0.02],
        highlights: [0.06, 0.03, -0.04],
        hsl: [
          { center: 35, width: 38, h: -6, s: 0.16, l: 0.01 },
          { center: 210, width: 48, h: -10, s: -0.12, l: -0.02 },
        ],
      },
    },
    {
      id: "fuji-acros-100",
      name: "Fuji Acros 100 B&W",
      category: "film",
      badge: "Acros",
      accent: ["#E2E8F0", "#0F172A"],
      desc: "Trắng đen Fuji Acros huyền thoại: sắc nét mượt mà, đen sâu không bệt, chuyển xám đỉnh cao.",
      recipe: {
        contrast: 0.40, fade: 0.01, highlightRoll: 0.18,
        bw: [0.32, 0.56, 0.12],
      },
    },
    {
      id: "kodak-portra-160",
      name: "Kodak Portra 160",
      category: "film",
      badge: "Film",
      accent: ["#FDE2C8", "#94A3B8"],
      desc: "Phim chân dung ban ngày siêu mịn: màu dịu nhẹ hơn Portra 400, da trắng hồng tự nhiên tuyệt đẹp.",
      recipe: {
        exposure: 0.10, contrast: 0.10, fade: 0.03, highlightRoll: 0.20,
        temp: 0.12, tint: -0.04, sat: 0.92,
        highlights: [0.03, 0.02, -0.01],
        hsl: [
          { center: 24, width: 34, h: -4, s: 0.04, l: 0.04 },
          { center: 120, width: 45, h: 8, s: -0.22, l: 0.02 },
        ],
      },
    },
    {
      id: "cinestill-400d",
      name: "CineStill 400D",
      category: "film",
      badge: "400D",
      accent: ["#F59E0B", "#0EA5E9"],
      desc: "Phim điện ảnh ban ngày cực hot: màu ấm rực rỡ, highlight vàng kem mềm, hợp mọi ánh sáng.",
      recipe: {
        exposure: 0.06, contrast: 0.24, fade: 0.03, highlightRoll: 0.20,
        temp: 0.20, tint: -0.04, sat: 1.08,
        shadows: [-0.02, 0.01, 0.02],
        highlights: [0.05, 0.02, -0.04],
      },
    },
    {
      id: "ricoh-hi-contrast-bw",
      name: "Ricoh Hi-Contrast B&W",
      category: "sony",
      badge: "GR B&W",
      accent: ["#FFFFFF", "#000000"],
      desc: "Chế độ trắng đen đường phố Daido Moriyama trên Ricoh GR: tương phản cực gắt, đầy nghệ thuật.",
      recipe: {
        contrast: 0.66, fade: 0.0,
        bw: [0.42, 0.46, 0.12],
      },
    },
    {
      id: "sony-scinetone-pro",
      name: "Sony S-Cinetone Pro",
      category: "sony",
      badge: "FX3",
      accent: ["#F97316", "#334155"],
      desc: "Mang trực tiếp profile màu điện ảnh S-Cinetone của Sony FX3/FX30 lên ZV-E10: da mượt, highlight mềm.",
      recipe: {
        contrast: 0.20, fade: 0.02, highlightRoll: 0.24,
        temp: 0.06, tint: -0.06, sat: 0.96,
        shadows: [-0.01, 0.00, 0.01],
        highlights: [0.02, 0.01, -0.01],
        hsl: [
          { center: 25, width: 34, h: -4, s: 0.08, l: 0.02 },
          { center: 120, width: 45, h: 8, s: -0.14, l: -0.02 },
        ],
      },
    },
    {
      id: "hasselblad-x2d-portrait",
      name: "Hasselblad X2D Portrait",
      category: "editorial",
      badge: "X2D",
      accent: ["#FDBA74", "#475569"],
      desc: "Chân dung Medium Format 100MP: màu da tinh khiết, chiều sâu 3D sang trọng không bị bệt màu.",
      recipe: {
        exposure: 0.05, contrast: 0.22, fade: 0.01, highlightRoll: 0.20,
        temp: 0.04, tint: -0.06, sat: 1.00,
        hsl: [
          { center: 24, width: 34, h: -3, s: 0.06, l: 0.03 },
          { center: 210, width: 45, h: -4, s: 0.08, l: -0.02 },
        ],
      },
    },
    {
      id: "paris-cafe-film",
      name: "Paris Cafe Film",
      category: "editorial",
      badge: "Paris",
      accent: ["#B45309", "#1E293B"],
      desc: "Chất phim lãng mạn Paris: nâu bánh sừng bò, vàng đèn quán cổ điển, tương phản êm ái.",
      recipe: {
        exposure: 0.04, contrast: 0.20, fade: 0.05, highlightRoll: 0.20,
        temp: 0.28, tint: -0.02, sat: 0.88,
        shadows: [0.02, 0.01, -0.01],
        highlights: [0.05, 0.03, -0.04],
      },
    },
    {
      id: "seoul-night-rain",
      name: "Seoul Night Rain",
      category: "asian",
      badge: "Seoul",
      accent: ["#38BDF8", "#F43F5E"],
      desc: "Phố đêm Seoul sau mưa: mặt đường phản chiếu ánh xanh lam & bảng hiệu hồng đỏ cực điện ảnh.",
      recipe: {
        contrast: 0.36, fade: 0.03,
        temp: -0.26, tint: -0.10, sat: 1.14,
        shadows: [-0.04, 0.02, 0.06],
        highlights: [0.06, -0.01, 0.03],
      },
    },
    {
      id: "hongkong-neon-2046",
      name: "Hong Kong Neon 2046",
      category: "cinematic",
      badge: "2046",
      accent: ["#10B981", "#E11D48"],
      desc: "Đậm chất điện ảnh Hồng Kông: xanh lục bảo sâu thẳm hòa cùng ánh đèn đỏ neon ma mị.",
      recipe: {
        exposure: -0.04, contrast: 0.38, fade: 0.04,
        temp: -0.04, tint: 0.18, sat: 1.16,
        shadows: [-0.04, 0.05, 0.02],
        highlights: [0.06, 0.01, -0.04],
      },
    },
    {
      id: "kyoto-rainy-shrine",
      name: "Kyoto Rainy Shrine",
      category: "asian",
      badge: "Kyoto",
      accent: ["#DC2626", "#14532D"],
      desc: "Cổng Torii đỏ thẫm nổi bật giữa rừng cây xanh trầm ngày mưa dịu ở cố đô Kyoto.",
      recipe: {
        exposure: -0.04, contrast: 0.26, fade: 0.04,
        temp: -0.06, tint: 0.04, sat: 0.94,
        hsl: [
          { center: 4, width: 32, h: 0, s: 0.30, l: -0.02 },
          { center: 125, width: 50, h: 14, s: -0.18, l: -0.06 },
        ],
      },
    },
    {
      id: "bali-sunset-glow",
      name: "Bali Tropical Sunset",
      category: "cinematic",
      badge: "Bali",
      accent: ["#FB923C", "#0D9488"],
      desc: "Hoàng hôn nhiệt đới ấm rực, nước biển xanh ngọc, da rám nắng khỏe khoắn kiểu resort Bali.",
      recipe: {
        exposure: 0.06, contrast: 0.24, fade: 0.03, highlightRoll: 0.18,
        temp: 0.34, tint: -0.06, sat: 1.08,
        shadows: [-0.03, 0.02, 0.02],
        highlights: [0.07, 0.03, -0.05],
      },
    },
    {
      id: "swiss-alps-summer",
      name: "Swiss Alps Summer",
      category: "editorial",
      badge: "Alps",
      accent: ["#0284C7", "#16A34A"],
      desc: "Đồng cỏ xanh mướt, hồ nước xanh ngọc và trời trong vắt chuẩn ảnh du lịch Thụy Sĩ.",
      recipe: {
        exposure: 0.06, contrast: 0.22, fade: 0.01,
        temp: -0.06, sat: 1.12,
        hsl: [
          { center: 115, width: 45, h: 4, s: 0.14, l: -0.01 },
          { center: 205, width: 48, h: -6, s: 0.20, l: -0.01 },
        ],
      },
    },
    {
      id: "newyork-street-35mm",
      name: "New York Street 35mm",
      category: "editorial",
      badge: "NYC",
      accent: ["#FACC15", "#1E293B"],
      desc: "Ảnh đường phố New York: bê tông xám lạnh, taxi vàng rực nổi bật, tương phản mạnh mẽ.",
      recipe: {
        contrast: 0.42, fade: 0.03, highlightRoll: 0.14,
        temp: -0.04, sat: 0.86,
        shadows: [-0.02, 0.00, 0.03],
        hsl: [
          { center: 46, width: 32, h: -2, s: 0.38, l: 0.02 },
          { center: 215, width: 50, h: -6, s: -0.20, l: -0.04 },
        ],
      },
    },
    {
      id: "london-foggy-moody",
      name: "London Foggy Moody",
      category: "cinematic",
      badge: "UK",
      accent: ["#64748B", "#991B1B"],
      desc: "Sương mù London lạnh trầm, tôn nổi sắc đỏ đậm của bốt điện thoại & xe bus 2 tầng.",
      recipe: {
        exposure: -0.04, contrast: 0.26, fade: 0.06,
        temp: -0.18, sat: 0.76,
        hsl: [{ center: 4, width: 30, h: 0, s: 0.36, l: -0.02 }],
      },
    },
    {
      id: "milan-fashion-warm",
      name: "Milan Fashion Warm",
      category: "editorial",
      badge: "Milan",
      accent: ["#D4A373", "#27272A"],
      desc: "Thời trang đường phố Milan: màu be-nâu xa xỉ, đen sạch, da mượt cực kỳ sang chảnh.",
      recipe: {
        contrast: 0.26, fade: 0.03, highlightRoll: 0.18,
        temp: 0.18, tint: -0.04, sat: 0.84,
        highlights: [0.03, 0.02, -0.02],
      },
    },
    {
      id: "saigon-coffee-morning",
      name: "Sài Gòn Cafe Sáng",
      category: "asian",
      badge: "VN",
      accent: ["#D97706", "#65A30D"],
      desc: "Nắng sớm vỉa hè Sài Gòn: sáng ấm rạng rỡ, màu cà phê nâu đậm và lá cây xanh dịu mắt.",
      recipe: {
        exposure: 0.10, contrast: 0.18, fade: 0.03,
        temp: 0.22, tint: 0.02, sat: 1.02,
        highlights: [0.04, 0.02, -0.03],
      },
    },
    {
      id: "phuquoc-turquoise",
      name: "Phú Quốc Turquoise",
      category: "asian",
      badge: "Beach",
      accent: ["#06B6D4", "#F59E0B"],
      desc: "Biển đảo Việt Nam xanh ngọc bích rực rỡ, nắng vàng trong trẻo, cực đẹp chụp biển & flycam.",
      recipe: {
        exposure: 0.10, contrast: 0.20, fade: 0.01,
        temp: -0.04, sat: 1.14,
        hsl: [
          { center: 192, width: 50, h: -10, s: 0.28, l: 0.03 },
          { center: 35, width: 36, h: -2, s: 0.12, l: 0.02 },
        ],
      },
    },
    {
      id: "sapa-cloud-mist",
      name: "Sa Pa Cloud Mist",
      category: "asian",
      badge: "VN",
      accent: ["#475569", "#15803D"],
      desc: "Mây núi Tây Bắc bảng lảng: xanh đại ngàn sâu lắng, mây trắng dịu nhẹ đầy chất điện ảnh.",
      recipe: {
        exposure: 0.02, contrast: 0.22, fade: 0.06, highlightRoll: 0.22,
        temp: -0.14, tint: 0.03, sat: 0.82,
        hsl: [{ center: 120, width: 50, h: 16, s: -0.22, l: -0.05 }],
      },
    },
    {
      id: "polaroid-sx70",
      name: "Polaroid SX-70 Instant",
      category: "film",
      badge: "Instant",
      accent: ["#E9C46A", "#2A9D8F"],
      desc: "Ảnh chụp lấy liền Polaroid cổ điển: bóng tối xanh cổ vịt nhẹ, highlight kem vàng hoài niệm.",
      recipe: {
        contrast: 0.16, fade: 0.08, highlightRoll: 0.24,
        temp: 0.18, tint: 0.04, sat: 0.86,
        shadows: [-0.02, 0.03, 0.02],
        highlights: [0.05, 0.04, -0.04],
      },
    },

    // === 25 MULTI-CAMERA SIGNATURES & HOT-TREND 2026 LUTs (TOTAL 125!) ===
    {
      id: "fuji-reala-ace",
      name: "Fuji Reala Ace (X100VI)",
      category: "film",
      badge: "X100VI",
      accent: ["#38BDF8", "#F4A261"],
      desc: "Giả lập màu phim mới nhất trên Fujifilm X100VI / GFX100 II: màu trung thực sắc nét, tương phản có lực.",
      recipe: {
        exposure: 0.04, contrast: 0.26, fade: 0.01, highlightRoll: 0.16,
        temp: 0.04, tint: -0.02, sat: 1.00,
        shadows: [-0.01, 0.00, 0.01],
        highlights: [0.02, 0.02, 0.00],
        hsl: [
          { center: 26, width: 34, h: -3, s: 0.06, l: 0.02 },
          { center: 120, width: 45, h: 6, s: -0.10, l: -0.02 },
          { center: 210, width: 45, h: -6, s: 0.10, l: -0.01 },
        ],
      },
    },
    {
      id: "fuji-pro-neg-hi",
      name: "Fuji Pro Neg. Hi",
      category: "film",
      badge: "Fuji",
      accent: ["#F5B7B1", "#5D6D7E"],
      desc: "Chân dung studio Fujifilm: bóng đổ có chiều sâu hơn Astia, giữ làn da mịn màng cực nịnh.",
      recipe: {
        exposure: 0.04, contrast: 0.24, fade: 0.02, highlightRoll: 0.18,
        temp: 0.04, tint: -0.06, sat: 0.94,
        hsl: [{ center: 24, width: 34, h: -4, s: 0.04, l: 0.04 }],
      },
    },
    {
      id: "fuji-pro-neg-std",
      name: "Fuji Pro Neg. Std",
      category: "film",
      badge: "Fuji",
      accent: ["#FADBD8", "#AEB6BF"],
      desc: "Tương phản cực êm cho chân dung mềm mại, dải sáng rộng không bao giờ bị gắt highlight.",
      recipe: {
        exposure: 0.08, contrast: 0.06, fade: 0.04, highlightRoll: 0.24,
        temp: 0.02, tint: -0.05, sat: 0.88,
        hsl: [{ center: 24, width: 34, h: -3, s: 0.02, l: 0.04 }],
      },
    },
    {
      id: "fuji-bleach-bypass",
      name: "Fuji Eterna Bleach Bypass",
      category: "cinematic",
      badge: "Bleach",
      accent: ["#64748B", "#0F172A"],
      desc: "Kỹ thuật rửa phim bỏ tẩy bạc trên máy Fuji: bão hòa cực thấp, tương phản gắt đầy kịch tính.",
      recipe: {
        exposure: -0.04, contrast: 0.52, fade: 0.02, highlightRoll: 0.14,
        temp: -0.06, sat: 0.48,
        shadows: [-0.02, 0.00, 0.02],
      },
    },
    {
      id: "ricoh-gr-negative",
      name: "Ricoh GR Negative Film",
      category: "sony",
      badge: "GR Neg",
      accent: ["#85A894", "#E6B89C"],
      desc: "Công thức Negative Film siêu hot của Ricoh GR IIIx: tông xanh dịu cổ điển, bóng tối mềm rất đời thường.",
      recipe: {
        exposure: 0.04, contrast: 0.18, fade: 0.05, highlightRoll: 0.20,
        temp: 0.06, tint: 0.05, sat: 0.88,
        shadows: [-0.02, 0.02, 0.01],
        highlights: [0.03, 0.02, -0.02],
        hsl: [{ center: 120, width: 48, h: 14, s: -0.20, l: -0.02 }],
      },
    },
    {
      id: "leica-chrome",
      name: "Leica Chrome Look",
      category: "sony",
      badge: "Leica",
      accent: ["#B91C1C", "#334155"],
      desc: "Leica Look chính hãng trên Leica Q3 / SL3: ấm nhẹ thanh lịch, xanh trầm sang, đỏ cực sâu.",
      recipe: {
        contrast: 0.30, fade: 0.02, highlightRoll: 0.18,
        temp: 0.10, tint: -0.02, sat: 0.90,
        hsl: [
          { center: 4, width: 30, h: -2, s: 0.24, l: -0.03 },
          { center: 210, width: 48, h: -10, s: -0.14, l: -0.03 },
        ],
      },
    },
    {
      id: "leica-contemporary",
      name: "Leica Contemporary",
      category: "sony",
      badge: "Leica",
      accent: ["#475569", "#F59E0B"],
      desc: "Màu Leica đương đại: tương phản mượt, vùng tối trong veo, hợp chụp kiến trúc & đời sống châu Âu.",
      recipe: {
        contrast: 0.26, fade: 0.02, highlightRoll: 0.16,
        temp: -0.04, tint: -0.02, sat: 0.92,
        shadows: [-0.01, 0.00, 0.02],
      },
    },
    {
      id: "leica-eternal",
      name: "Leica Eternal",
      category: "sony",
      badge: "Leica",
      accent: ["#0F766E", "#EA580C"],
      desc: "Tông màu điện ảnh trầm đậm Leica Eternal: xanh lục-lam sâu kết hợp sắc cam ấm nổi khối.",
      recipe: {
        contrast: 0.34, fade: 0.03, highlightRoll: 0.20,
        temp: 0.08, sat: 0.94,
        shadows: [-0.03, 0.01, 0.03],
        highlights: [0.04, 0.02, -0.02],
      },
    },
    {
      id: "hasselblad-xpan",
      name: "Hasselblad XPan Cinema",
      category: "cinematic",
      badge: "XPan",
      accent: ["#1E3A8A", "#D97706"],
      desc: "Cảm hứng phim toàn cảnh Hasselblad XPan: giàu chiều sâu điện ảnh, highlight mềm mượt không gắt.",
      recipe: {
        contrast: 0.30, fade: 0.03, highlightRoll: 0.22,
        temp: 0.08, sat: 0.94,
        shadows: [-0.02, 0.01, 0.03],
        highlights: [0.04, 0.02, -0.03],
      },
    },
    {
      id: "dji-pocket3-clean",
      name: "DJI Pocket 3 Natural",
      category: "sony",
      badge: "DJI",
      accent: ["#38BDF8", "#FB923C"],
      desc: "Màu vlog trong trẻo, da tươi tắn, cân bằng sáng thông minh tối ưu cho DJI Pocket 3 & Vlog hàng ngày.",
      recipe: {
        exposure: 0.06, contrast: 0.20, highlightRoll: 0.14,
        temp: 0.06, tint: -0.06, sat: 1.06,
        hsl: [{ center: 24, width: 34, h: -4, s: 0.08, l: 0.03 }],
      },
    },
    {
      id: "apple-style-amber",
      name: "iPhone Photographic Amber",
      category: "sony",
      badge: "iPhone",
      accent: ["#F59E0B", "#FEF3C7"],
      desc: "Giả lập Photographic Style 'Amber' mới trên iPhone 16/17 Pro: nắng mật ong sang trọng, giữ chi tiết HDR.",
      recipe: {
        exposure: 0.05, contrast: 0.18, highlightRoll: 0.16,
        temp: 0.24, tint: -0.04, sat: 1.04,
        highlights: [0.04, 0.02, -0.03],
      },
    },
    {
      id: "canon-eos-portrait",
      name: "Canon EOS Portrait Studio",
      category: "sony",
      badge: "Canon",
      accent: ["#FDA4AF", "#FDE047"],
      desc: "Chế độ Portrait trứ danh của Canon: da trắng hồng sáng khỏe, màu váy áo tươi sạch.",
      recipe: {
        exposure: 0.08, contrast: 0.14, highlightRoll: 0.16,
        temp: 0.04, tint: -0.10, sat: 1.06,
        hsl: [{ center: 22, width: 34, h: -5, s: 0.08, l: 0.05 }],
      },
    },
    {
      id: "xiaohongshu-milky",
      name: "Tiểu Hồng Thư Milky",
      category: "asian",
      badge: "XHS",
      accent: ["#FFF1F2", "#BAE6FD"],
      desc: "Tone hot nhất Tiểu Hồng Thư: trắng sữa trong veo, xanh trời nhẹ, da bật tone sáng mịn cực xinh.",
      recipe: {
        exposure: 0.20, contrast: 0.04, fade: 0.05, highlightRoll: 0.16,
        temp: -0.08, tint: -0.08, sat: 0.90,
        shadows: [0.01, 0.02, 0.03],
        hsl: [
          { center: 24, width: 36, h: -4, s: -0.08, l: 0.08 },
          { center: 205, width: 48, h: -10, s: 0.14, l: 0.05 },
        ],
      },
    },
    {
      id: "threads-clean-film",
      name: "Threads Clean Film",
      category: "asian",
      badge: "Trend",
      accent: ["#E2E8F0", "#D4A373"],
      desc: "Tone film sạch đang trend trên Threads/IG: ánh sáng tự nhiên, chút hạt ấm, không quá rực.",
      recipe: {
        exposure: 0.06, contrast: 0.18, fade: 0.04, highlightRoll: 0.18,
        temp: 0.12, tint: -0.02, sat: 0.90,
        shadows: [0.00, 0.01, 0.01],
        highlights: [0.03, 0.02, -0.02],
      },
    },
    {
      id: "douyin-night-glow",
      name: "Douyin Night Glow",
      category: "asian",
      badge: "Night",
      accent: ["#818CF8", "#FB7185"],
      desc: "Chụp đêm chân dung kiểu Douyin: nền tối xanh tím lạnh sâu, da người sáng hồng nổi bật lung linh.",
      recipe: {
        exposure: 0.04, contrast: 0.30, fade: 0.02,
        temp: -0.18, tint: -0.12, sat: 1.08,
        shadows: [-0.03, 0.00, 0.06],
        hsl: [{ center: 24, width: 36, h: -5, s: 0.08, l: 0.06 }],
      },
    },
    {
      id: "hoian-golden-lantern",
      name: "Hội An Golden Lantern",
      category: "asian",
      badge: "VN",
      accent: ["#F59E0B", "#B91C1C"],
      desc: "Tường vàng phố cổ Hội An & ánh đèn lồng đỏ cam rực rỡ đầy hoài niệm.",
      recipe: {
        exposure: 0.02, contrast: 0.24, fade: 0.04, highlightRoll: 0.18,
        temp: 0.36, tint: -0.04, sat: 1.04,
        highlights: [0.06, 0.03, -0.05],
        hsl: [
          { center: 42, width: 36, h: -4, s: 0.24, l: 0.02 },
          { center: 4, width: 30, h: 2, s: 0.22, l: -0.01 },
        ],
      },
    },
    {
      id: "danang-coastal-blue",
      name: "Đà Nẵng Coastal Blue",
      category: "asian",
      badge: "VN",
      accent: ["#0EA5E9", "#FDE68A"],
      desc: "Biển xanh nắng gió miền Trung: bầu trời xanh mát, cát vàng sáng sạch, cực đẹp chụp du lịch.",
      recipe: {
        exposure: 0.08, contrast: 0.20, fade: 0.01,
        temp: -0.04, sat: 1.12,
        hsl: [
          { center: 204, width: 50, h: -8, s: 0.24, l: 0.02 },
          { center: 40, width: 35, h: 2, s: 0.10, l: 0.03 },
        ],
      },
    },
    {
      id: "hagiang-epic-green",
      name: "Hà Giang Epic Green",
      category: "asian",
      badge: "VN",
      accent: ["#166534", "#94A3B8"],
      desc: "Đèo núi hùng vĩ Tây Bắc: xanh đại ngàn sâu thẳm, đá tai mèo sắc nét, không khí điện ảnh.",
      recipe: {
        contrast: 0.32, fade: 0.03, highlightRoll: 0.18,
        temp: -0.08, tint: 0.04, sat: 0.92,
        hsl: [
          { center: 118, width: 50, h: 12, s: -0.10, l: -0.06 },
          { center: 210, width: 45, h: -8, s: 0.10, l: -0.03 },
        ],
      },
    },
    {
      id: "nhatrang-sunburst",
      name: "Nha Trang Sunburst",
      category: "asian",
      badge: "Summer",
      accent: ["#38BDF8", "#FB923C"],
      desc: "Nắng hè rực rỡ tươi trẻ, biển xanh trong và da rám nắng đầy sức sống.",
      recipe: {
        exposure: 0.10, contrast: 0.22, fade: 0.01,
        temp: 0.16, sat: 1.16,
        highlights: [0.04, 0.02, -0.02],
      },
    },
    {
      id: "film-flash-90s",
      name: "90s Direct Flash Film",
      category: "film",
      badge: "Flash",
      accent: ["#FDE047", "#312E81"],
      desc: "Phong cách chụp đêm đánh đèn Flash máy phim thập niên 90: sáng bật chủ thể, nền tối ngả xanh retro.",
      recipe: {
        exposure: 0.08, contrast: 0.34, fade: 0.05, highlightRoll: 0.16,
        temp: 0.06, tint: 0.04, sat: 0.96,
        shadows: [-0.02, 0.03, 0.03],
        highlights: [0.05, 0.04, -0.02],
      },
    },
    {
      id: "ccd-digicam-2005",
      name: "CCD Digicam 2005",
      category: "film",
      badge: "CCD",
      accent: ["#60A5FA", "#F472B6"],
      desc: "Giả lập máy ảnh kỹ thuật số nhỏ gọn CCD năm 2005 (Canon IXUS / Sony Cyber-shot): lạnh nhẹ, hoài cổ Y2K.",
      recipe: {
        exposure: 0.06, contrast: 0.22, fade: 0.04,
        temp: -0.18, tint: 0.05, sat: 1.06,
        shadows: [-0.02, 0.02, 0.04],
        highlights: [0.01, 0.02, 0.03],
      },
    },
    {
      id: "y2k-soft-dream",
      name: "Y2K Soft Dream",
      category: "asian",
      badge: "Y2K",
      accent: ["#F9A8D4", "#93C5FD"],
      desc: "Mộng mơ pastel Y2K: ánh hồng nhẹ ở vùng sáng, xanh nhạt ở bóng tối, cực hợp chụp cùng Pro-Mist.",
      recipe: {
        exposure: 0.12, contrast: 0.08, fade: 0.06,
        temp: -0.06, tint: -0.12, sat: 0.96,
        shadows: [-0.01, 0.01, 0.04],
        highlights: [0.04, 0.01, 0.03],
      },
    },
    {
      id: "dark-academia",
      name: "Dark Academia",
      category: "editorial",
      badge: "Art",
      accent: ["#78350F", "#1C1917"],
      desc: "Phong cách thư viện cổ điển châu Âu: nâu gỗ trầm, xanh rêu cổ, tương phản sâu đầy tri thức.",
      recipe: {
        exposure: -0.08, contrast: 0.34, fade: 0.05, highlightRoll: 0.22,
        temp: 0.24, tint: 0.02, sat: 0.72,
        shadows: [0.02, 0.01, -0.02],
        highlights: [0.04, 0.02, -0.04],
      },
    },
    {
      id: "matcha-latte-soft",
      name: "Matcha Latte Soft",
      category: "asian",
      badge: "Cafe",
      accent: ["#86EFAC", "#FEF9C3"],
      desc: "Mềm mại kiểu quán cà phê Nhật: xanh matcha dịu mắt kết hợp tông kem sữa sáng sạch.",
      recipe: {
        exposure: 0.12, contrast: 0.08, fade: 0.05, highlightRoll: 0.18,
        temp: 0.08, tint: 0.06, sat: 0.88,
        hsl: [{ center: 115, width: 48, h: 10, s: -0.12, l: 0.04 }],
      },
    },
    {
      id: "anamorphic-teal-pro",
      name: "Anamorphic Cinema Teal",
      category: "cinematic",
      badge: "2.39:1",
      accent: ["#0891B2", "#F97316"],
      desc: "Màu phim màn ảnh rộng Anamorphic: xanh lam ngọc sâu lắng ở bóng tối, ánh da ấm rực rỡ.",
      recipe: {
        contrast: 0.36, fade: 0.03, highlightRoll: 0.20,
        temp: 0.06, sat: 1.04,
        shadows: [-0.05, 0.02, 0.05],
        highlights: [0.05, 0.02, -0.04],
      },
    },

    // === 15 DEDICATED PORTRAIT & PEOPLE BEAUTY LUTs (TOTAL 140!) ===
    {
      id: "peach-milk-portrait",
      name: "Peach Milk Da Trắng Hồng",
      category: "portrait",
      bestFor: "portrait",
      badge: "Da đẹp",
      accent: ["#FFE4E6", "#FDBA74"],
      desc: "Màu chân dung hot nhất cho người châu Á: da trắng hồng đào trong veo, khử sạch ám vàng.",
      recipe: {
        exposure: 0.16, contrast: 0.08, fade: 0.04, highlightRoll: 0.18,
        temp: 0.02, tint: -0.12, sat: 0.94,
        shadows: [0.01, 0.01, 0.02],
        highlights: [0.03, 0.01, 0.01],
        hsl: [
          { center: 22, width: 34, h: -6, s: -0.06, l: 0.08 },
          { center: 48, width: 32, h: -12, s: -0.24, l: 0.04 },
          { center: 120, width: 45, h: 10, s: -0.18, l: 0.02 },
        ],
      },
    },
    {
      id: "korean-studio-soft",
      name: "Korean Studio Profile",
      category: "portrait",
      bestFor: "portrait",
      badge: "Hàn",
      accent: ["#F8FAFC", "#FBCFE8"],
      desc: "Chuẩn studio chụp ảnh profile / thẻ / chân dung Hàn Quốc: sáng sạch, da mịn, trung tính sang trọng.",
      recipe: {
        exposure: 0.14, contrast: 0.10, fade: 0.03, highlightRoll: 0.18,
        temp: -0.04, tint: -0.08, sat: 0.90,
        hsl: [
          { center: 24, width: 34, h: -4, s: -0.08, l: 0.07 },
          { center: 50, width: 32, h: -8, s: -0.22, l: 0.03 },
        ],
      },
    },
    {
      id: "japanese-film-girl",
      name: "Nàng Thơ Phim Nhật",
      category: "portrait",
      bestFor: "portrait",
      badge: "Nhật",
      accent: ["#BAE6FD", "#FDE2E4"],
      desc: "Trong trẻo nhẹ nhàng kiểu ảnh chân dung Nhật Bản: trời xanh pastel, da sáng mịn, tương phản dịu.",
      recipe: {
        exposure: 0.18, contrast: 0.06, fade: 0.05, highlightRoll: 0.18,
        temp: -0.10, tint: -0.04, sat: 0.92,
        shadows: [-0.01, 0.01, 0.03],
        hsl: [
          { center: 24, width: 34, h: -4, s: -0.06, l: 0.06 },
          { center: 206, width: 48, h: -10, s: 0.14, l: 0.04 },
        ],
      },
    },
    {
      id: "golden-skin-glow",
      name: "Golden Skin Nắng Chiều",
      category: "portrait",
      bestFor: "portrait",
      badge: "Nắng",
      accent: ["#FDBA74", "#F43F5E"],
      desc: "Tôn da rạng rỡ dưới nắng chiều: da ánh vàng mật ong óng ả, tóc bắt sáng ấm áp cực thơ.",
      recipe: {
        exposure: 0.08, contrast: 0.16, fade: 0.03, highlightRoll: 0.20,
        temp: 0.24, tint: -0.08, sat: 1.02,
        highlights: [0.06, 0.03, -0.03],
        hsl: [{ center: 24, width: 34, h: -4, s: 0.08, l: 0.04 }],
      },
    },
    {
      id: "porcelain-fair-skin",
      name: "Porcelain Da Sứ Mịn",
      category: "portrait",
      bestFor: "portrait",
      badge: "Trắng",
      accent: ["#FFF5F7", "#E2E8F0"],
      desc: "Khử triệt để sắc vàng xỉn trên da, nâng da trắng sứ sáng mịn mà vẫn giữ màu môi đỏ hồng tự nhiên.",
      recipe: {
        exposure: 0.18, contrast: 0.08, fade: 0.03, highlightRoll: 0.16,
        temp: -0.08, tint: -0.10, sat: 0.92,
        hsl: [
          { center: 26, width: 32, h: -6, s: -0.16, l: 0.09 },
          { center: 0, width: 18, h: 0, s: 0.16, l: 0.01 },
          { center: 50, width: 30, h: -10, s: -0.28, l: 0.04 },
        ],
      },
    },
    {
      id: "cafe-portrait-warm",
      name: "Chân Dung Quán Cafe",
      category: "portrait",
      bestFor: "portrait",
      badge: "Cafe",
      accent: ["#D4A373", "#6B4423"],
      desc: "Chụp người trong quán cà phê đèn vàng: giữ nền nâu ấm sang trọng nhưng tách da sáng đẹp không bị vàng khè.",
      recipe: {
        exposure: 0.08, contrast: 0.18, fade: 0.04, highlightRoll: 0.18,
        temp: 0.14, tint: -0.08, sat: 0.94,
        hsl: [
          { center: 24, width: 32, h: -5, s: -0.04, l: 0.05 },
          { center: 46, width: 32, h: -10, s: -0.18, l: 0.02 },
        ],
      },
    },
    {
      id: "street-fashion-chic",
      name: "Street Fashion Lookbook",
      category: "portrait",
      bestFor: "portrait",
      badge: "Outfit",
      accent: ["#334155", "#F97316"],
      desc: "Chụp ảnh OOTD / thời trang đường phố: nền phố trầm gọn, da & trang phục sắc nét nổi bật hẳn lên.",
      recipe: {
        exposure: 0.04, contrast: 0.28, fade: 0.02, highlightRoll: 0.16,
        temp: 0.04, tint: -0.06, sat: 0.92,
        hsl: [
          { center: 24, width: 34, h: -4, s: 0.06, l: 0.03 },
          { center: 120, width: 48, h: 12, s: -0.32, l: -0.04 },
        ],
      },
    },
    {
      id: "night-flash-portrait",
      name: "Chân Dung Đêm Sáng Mặt",
      category: "portrait",
      bestFor: "night",
      badge: "Đêm",
      accent: ["#312E81", "#FDA4AF"],
      desc: "Chụp người ban đêm ngoài phố: giữ nền đêm xanh sâu sạch sẽ, kéo sáng hồng khuôn mặt không bị ám vàng đèn đường.",
      recipe: {
        exposure: 0.14, contrast: 0.24, fade: 0.02, highlightRoll: 0.20,
        temp: -0.12, tint: -0.10, sat: 1.00,
        shadows: [-0.02, 0.00, 0.04],
        hsl: [{ center: 24, width: 34, h: -6, s: 0.04, l: 0.07 }],
      },
    },
    {
      id: "sunlight-backlit-hair",
      name: "Ngược Nắng Tóc Phát Sáng",
      category: "portrait",
      bestFor: "portrait",
      badge: "Backlit",
      accent: ["#FEF08A", "#FB923C"],
      desc: "Cứu ảnh chụp người ngược nắng: nâng sáng khuôn mặt trong bóng tối, giữ ánh nắng viền tóc vàng mơ màng.",
      recipe: {
        exposure: 0.14, contrast: 0.12, fade: 0.06, highlightRoll: 0.24,
        temp: 0.22, tint: -0.06, sat: 0.96,
        shadows: [0.02, 0.01, 0.00],
        highlights: [0.06, 0.04, -0.03],
        hsl: [{ center: 24, width: 34, h: -4, s: 0.06, l: 0.05 }],
      },
    },
    {
      id: "soft-pink-sakura",
      name: "Sakura Ánh Hồng Dịu",
      category: "portrait",
      bestFor: "portrait",
      badge: "Hồng",
      accent: ["#FBCFE8", "#F9A8D4"],
      desc: "Chân dung ánh hồng nhẹ nhàng lãng mạn, cực kỳ nịnh da khi chụp vườn hoa, công viên & mùa xuân.",
      recipe: {
        exposure: 0.14, contrast: 0.08, fade: 0.04, highlightRoll: 0.18,
        temp: 0.02, tint: -0.14, sat: 0.96,
        highlights: [0.04, 0.01, 0.03],
        hsl: [{ center: 22, width: 34, h: -5, s: 0.04, l: 0.05 }],
      },
    },
    {
      id: "bronze-sunkissed",
      name: "Bronze Da Nâu Biển Hè",
      category: "portrait",
      bestFor: "portrait",
      badge: "Summer",
      accent: ["#C27849", "#0EA5E9"],
      desc: "Tông da rám nắng khỏe khoắn kiểu châu Âu chụp biển & bikini, giữ nước biển xanh ngọc sống động.",
      recipe: {
        exposure: 0.04, contrast: 0.24, fade: 0.02, highlightRoll: 0.16,
        temp: 0.22, tint: -0.04, sat: 1.06,
        hsl: [
          { center: 28, width: 34, h: -4, s: 0.16, l: -0.01 },
          { center: 200, width: 48, h: -10, s: 0.20, l: 0.0 },
        ],
      },
    },
    {
      id: "editorial-skin-true",
      name: "Editorial Da Chân Thực",
      category: "portrait",
      bestFor: "portrait",
      badge: "Pro",
      accent: ["#E2B89B", "#1E293B"],
      desc: "Tái tạo màu da trung thực 100% chuẩn máy ảnh cao cấp: không làm giả màu, khối mặt sâu & sắc nét.",
      recipe: {
        exposure: 0.04, contrast: 0.22, fade: 0.01, highlightRoll: 0.18,
        temp: 0.02, tint: -0.06, sat: 0.96,
        hsl: [
          { center: 25, width: 32, h: -3, s: 0.02, l: 0.02 },
          { center: 48, width: 30, h: -8, s: -0.10, l: 0.01 },
        ],
      },
    },
    {
      id: "classic-bw-portrait",
      name: "Chân Dung Trắng Đen Pro",
      category: "portrait",
      bestFor: "portrait",
      badge: "B&W",
      accent: ["#F1F5F9", "#18181B"],
      desc: "Trắng đen chuyên chụp người: dùng kênh Đỏ cao giúp da sáng mịn tự động, che khuyết điểm và nổi khối mắt.",
      recipe: {
        exposure: 0.06, contrast: 0.34, fade: 0.03, highlightRoll: 0.18,
        bw: [0.52, 0.38, 0.10],
      },
    },
    {
      id: "warm-indoor-tungsten",
      name: "Chân Dung Trong Nhà Đèn Vàng",
      category: "portrait",
      bestFor: "portrait",
      badge: "Indoor",
      accent: ["#FDE68A", "#60A5FA"],
      desc: "Trung hòa ánh đèn sợi đốt / đèn trần vàng gắt trong nhà để da người trở lại tươi sáng tự nhiên.",
      recipe: {
        exposure: 0.10, contrast: 0.14, fade: 0.02, highlightRoll: 0.16,
        temp: -0.20, tint: -0.08, sat: 0.94,
        hsl: [
          { center: 46, width: 36, h: -10, s: -0.22, l: 0.03 },
          { center: 24, width: 32, h: -4, s: -0.04, l: 0.04 },
        ],
      },
    },
    {
      id: "dreamy-pastel-muse",
      name: "Dreamy Pastel Nàng Thơ",
      category: "portrait",
      bestFor: "portrait",
      badge: "Muse",
      accent: ["#E9D5FF", "#FED7AA"],
      desc: "Mơ màng dịu ngọt, bóng tối nâng mềm, da trắng hồng nhẹ — kết hợp thêm Pro-Mist 25% là hết nước chấm!",
      recipe: {
        exposure: 0.16, contrast: 0.06, fade: 0.06, highlightRoll: 0.22,
        temp: 0.06, tint: -0.10, sat: 0.90,
        shadows: [0.01, 0.01, 0.03],
        highlights: [0.04, 0.02, 0.02],
        hsl: [{ center: 24, width: 36, h: -5, s: -0.04, l: 0.06 }],
      },
    },

    // === 10 MASTER COLLECTION LUTs (TOTAL 150 PRO 3D LUTs!) ===
    {
      id: "arri-alexa-natural",
      name: "ARRI Alexa Natural",
      category: "cinematic",
      bestFor: "cinema",
      badge: "ARRI",
      accent: ["#E2E8F0", "#0F766E"],
      desc: "Chuẩn màu máy quay điện ảnh đắt nhất thế giới ARRI Alexa: highlight mượt như lụa, da hoàn hảo.",
      recipe: {
        exposure: 0.04, contrast: 0.20, fade: 0.02, highlightRoll: 0.26,
        temp: 0.04, tint: -0.04, sat: 0.96,
        shadows: [-0.01, 0.01, 0.01],
        highlights: [0.02, 0.02, 0.00],
        hsl: [{ center: 24, width: 34, h: -3, s: 0.06, l: 0.02 }],
      },
    },
    {
      id: "kodak-2383-warm-d55",
      name: "Kodak 2383 Warm (D55)",
      category: "cinematic",
      bestFor: "cinema",
      badge: "D55",
      accent: ["#D97706", "#0E7490"],
      desc: "Bản phim chiếu rạp Kodak 2383 điểm trắng ấm D55: ánh vàng cổ điển sâu lắng cực sang cho phim & ảnh.",
      recipe: {
        contrast: 0.36, fade: 0.02, highlightRoll: 0.22,
        temp: 0.26, tint: -0.02, sat: 1.02,
        shadows: [-0.03, 0.01, 0.03],
        highlights: [0.06, 0.03, -0.05],
      },
    },
    {
      id: "kodak-2383-cool-d65",
      name: "Kodak 2383 Cool Cinema",
      category: "cinematic",
      bestFor: "cinema",
      badge: "Cool",
      accent: ["#0284C7", "#EA580C"],
      desc: "Bản 2383 thiên lạnh điện ảnh kiểu phim trinh thám / Christopher Nolan: xanh thép sâu, da ấm nổi khối.",
      recipe: {
        contrast: 0.38, fade: 0.02, highlightRoll: 0.20,
        temp: -0.14, tint: 0.02, sat: 0.92,
        shadows: [-0.05, 0.01, 0.05],
        highlights: [0.03, 0.01, -0.02],
        hsl: [{ center: 28, width: 34, h: -4, s: 0.16, l: 0.01 }],
      },
    },
    {
      id: "cinestill-50d-daylight",
      name: "CineStill 50D Daylight",
      category: "film",
      bestFor: "street",
      badge: "50D",
      accent: ["#F59E0B", "#38BDF8"],
      desc: "Phim nhựa ban ngày hạt siêu mịn (ISO 50): độ nét cực cao, màu sắc rực rỡ tự nhiên đầy nắng.",
      recipe: {
        exposure: 0.06, contrast: 0.22, fade: 0.02, highlightRoll: 0.18,
        temp: 0.14, tint: -0.02, sat: 1.10,
        highlights: [0.04, 0.02, -0.03],
      },
    },
    {
      id: "fuji-velvia-100f",
      name: "Fuji Velvia 100F",
      category: "film",
      bestFor: "landscape",
      badge: "Slide",
      accent: ["#059669", "#2563EB"],
      desc: "Phim dương bản phong cảnh tinh khiết hơn Velvia 50: bầu trời và núi non đậm sâu không ám tím.",
      recipe: {
        contrast: 0.34, fade: 0.0, highlightRoll: 0.14,
        temp: 0.02, sat: 1.22,
        hsl: [
          { center: 120, width: 45, h: 4, s: 0.18, l: -0.02 },
          { center: 210, width: 45, h: -2, s: 0.22, l: -0.03 },
        ],
      },
    },
    {
      id: "korean-wedding-film",
      name: "Korean Wedding Film",
      category: "wedding",
      bestFor: "portrait",
      badge: "Wedding",
      accent: ["#FFF1F2", "#94A3B8"],
      desc: "Màu phim cưới Hàn Quốc trong trẻo: váy cưới trắng muốt, da hồng sáng mịn, xanh cây dịu nhẹ.",
      recipe: {
        exposure: 0.18, contrast: 0.08, fade: 0.04, highlightRoll: 0.20,
        temp: 0.02, tint: -0.08, sat: 0.90,
        hsl: [
          { center: 24, width: 34, h: -4, s: -0.04, l: 0.06 },
          { center: 120, width: 48, h: 12, s: -0.26, l: 0.04 },
        ],
      },
    },
    {
      id: "clean-commercial-skin",
      name: "Clean Commercial Skin",
      category: "portrait",
      bestFor: "portrait",
      badge: "Studio",
      accent: ["#FDE68A", "#E2E8F0"],
      desc: "Màu quảng cáo mỹ phẩm / lookbook cao cấp: cân bằng trắng chuẩn tuyệt đối, da đều màu rạng rỡ.",
      recipe: {
        exposure: 0.08, contrast: 0.16, fade: 0.01, highlightRoll: 0.16,
        temp: 0.02, tint: -0.07, sat: 0.98,
        hsl: [
          { center: 24, width: 32, h: -4, s: 0.02, l: 0.04 },
          { center: 48, width: 30, h: -10, s: -0.14, l: 0.02 },
        ],
      },
    },
    {
      id: "saigon-mua-dem",
      name: "Sài Gòn Mưa Đêm",
      category: "asian",
      bestFor: "night",
      badge: "VN Night",
      accent: ["#0EA5E9", "#F59E0B"],
      desc: "Phố Sài Gòn mưa đêm lãng mạn: mặt đường bóng loáng ánh xanh ngọc và đèn xe vàng ấm.",
      recipe: {
        contrast: 0.34, fade: 0.03,
        temp: -0.18, tint: 0.02, sat: 1.12,
        shadows: [-0.04, 0.02, 0.05],
        highlights: [0.06, 0.03, -0.04],
      },
    },
    {
      id: "dalat-nang-som",
      name: "Đà Lạt Nắng Sớm",
      category: "asian",
      bestFor: "landscape",
      badge: "VN",
      accent: ["#FDE047", "#15803D"],
      desc: "Ánh bình minh xuyên sương thông Đà Lạt: vàng nắng dịu ấm, bóng râm mát trong cực kỳ thơ.",
      recipe: {
        exposure: 0.08, contrast: 0.18, fade: 0.05, highlightRoll: 0.20,
        temp: 0.20, tint: 0.02, sat: 0.94,
        shadows: [-0.02, 0.02, 0.02],
        highlights: [0.06, 0.04, -0.04],
      },
    },
    {
      id: "cyber-tokyo-2077",
      name: "Cyber Tokyo 2077",
      category: "cinematic",
      bestFor: "night",
      badge: "2077",
      accent: ["#EC4899", "#06B6D4"],
      desc: "Phố đêm Shinjuku tương lai: ánh đèn tím hồng & xanh điện tử cực cháy, đen sâu sắc nét.",
      recipe: {
        contrast: 0.44, fade: 0.02,
        temp: -0.26, tint: -0.16, sat: 1.26,
        shadows: [-0.04, 0.01, 0.08],
        highlights: [0.07, -0.02, 0.06],
      },
    },

    // === SONY ZV-E10 MASTER COLLECTION (15 LUTs Độc Quyền Cho Cảm Biến Sony APS-C) ===
    {
      id: "zve10-canon-skin",
      name: "ZV-E10 → Canon Skin Pro",
      category: "zve10",
      bestFor: "portrait",
      badge: "ZV-E10",
      accent: ["#FDA4AF", "#FDE68A"],
      desc: "Khử triệt để ám xanh lá đặc trưng cảm biến Sony ZV-E10, chuyển màu da sang hồng đào mịn trong chuẩn Canon R6.",
      recipe: {
        exposure: 0.06, contrast: 0.10, highlightRoll: 0.22,
        temp: 0.08, tint: -0.14, sat: 1.04,
        shadows: [0.01, -0.01, 0.01],
        highlights: [0.04, 0.01, 0.00],
      },
    },
    {
      id: "zve10-fuji-classic-neg",
      name: "ZV-E10 → Fuji Classic Neg",
      category: "zve10",
      bestFor: "street",
      badge: "ZV-E10",
      accent: ["#34D399", "#F59E0B"],
      desc: "Giả lập giả lập phim Fujifilm Classic Negative trên Sony ZV-E10: xanh rêu cổ điển, da ấm phim, tương phản nổi khối.",
      recipe: {
        contrast: 0.28, fade: 0.05, highlightRoll: 0.26,
        temp: 0.12, tint: 0.04, sat: 0.90,
        shadows: [-0.03, 0.03, 0.02],
        highlights: [0.06, 0.03, -0.04],
      },
    },
    {
      id: "zve10-fuji-nc-portrait",
      name: "ZV-E10 → Fuji Soft Astia",
      category: "zve10",
      bestFor: "portrait",
      badge: "ZV-E10",
      accent: ["#F9A8D4", "#93C5FD"],
      desc: "Màu chân dung Fuji Astia/Pro Neg Hi cho Sony ZV-E10: da trắng mịn trong trẻo, bầu trời xanh dịu tự nhiên.",
      recipe: {
        exposure: 0.08, contrast: 0.08, fade: 0.03, highlightRoll: 0.25,
        temp: -0.02, tint: -0.10, sat: 0.96,
        shadows: [0.00, 0.01, 0.03],
        highlights: [0.03, 0.02, 0.01],
      },
    },
    {
      id: "zve10-leica-q3-editorial",
      name: "ZV-E10 → Leica Q3 Luxe",
      category: "zve10",
      bestFor: "street",
      badge: "ZV-E10",
      accent: ["#EF4444", "#1F2937"],
      desc: "Chất ảnh Leica Q3 đắt giá cho ZV-E10: tương phản sâu 3D, đỏ sang trọng, vùng tối sạch trong đậm chất tạp chí.",
      recipe: {
        contrast: 0.34, fade: 0.02, highlightRoll: 0.20,
        temp: 0.04, tint: -0.05, sat: 0.94,
        shadows: [-0.02, -0.01, 0.02],
        highlights: [0.04, 0.02, -0.02],
      },
    },
    {
      id: "zve10-dalat-clear-morning",
      name: "ZV-E10 Đà Lạt Sáng Trong",
      category: "zve10",
      bestFor: "portrait",
      badge: "ZV-E10",
      accent: ["#6EE7B7", "#FDE047"],
      desc: "Chuyên chụp chân dung ngoài trời & rừng thông Đà Lạt bằng ZV-E10: da sáng trong veo, lá thông xanh ngọc không bị gắt.",
      recipe: {
        exposure: 0.10, contrast: 0.12, fade: 0.04, highlightRoll: 0.24,
        temp: 0.04, tint: -0.06, sat: 0.96,
        shadows: [-0.01, 0.03, 0.03],
        highlights: [0.04, 0.03, -0.01],
      },
    },
    {
      id: "zve10-saigon-golden-hour",
      name: "ZV-E10 Nắng Chiều Vàng Mật",
      category: "zve10",
      bestFor: "portrait",
      badge: "ZV-E10",
      accent: ["#F59E0B", "#FB7185"],
      desc: "Tối ưu chụp ngược nắng hoàng hôn trên ZV-E10 Kit 16-50: giữ trọn nắng mật ong mượt mà, không gắt cháy da.",
      recipe: {
        exposure: 0.05, contrast: 0.16, fade: 0.05, highlightRoll: 0.30,
        temp: 0.26, tint: -0.08, sat: 1.04,
        shadows: [0.02, -0.01, 0.02],
        highlights: [0.08, 0.04, -0.05],
      },
    },
    {
      id: "zve10-korea-studio-glass",
      name: "ZV-E10 Hàn Quốc Trong Veo",
      category: "zve10",
      bestFor: "portrait",
      badge: "ZV-E10",
      accent: ["#FBCFE8", "#E0F2FE"],
      desc: "Tone trắng sứ Hàn Quốc / Tiểu Hồng Thư tinh chỉnh cho cảm biến Sony: triệt hoàn toàn ám vàng đèn trong nhà.",
      recipe: {
        exposure: 0.14, contrast: 0.04, fade: 0.05, highlightRoll: 0.26,
        temp: -0.10, tint: -0.14, sat: 0.90,
        shadows: [0.02, 0.01, 0.04],
        highlights: [0.03, 0.02, 0.04],
      },
    },
    {
      id: "zve10-cafe-brown-film",
      name: "ZV-E10 Quán Café Nâu Ấm",
      category: "zve10",
      bestFor: "food",
      badge: "ZV-E10",
      accent: ["#B45309", "#FDE68A"],
      desc: "Dành riêng cho chụp café, đồ uống và chân dung trong quán đèn vàng bằng ZV-E10: nâu gỗ sang, da sáng không ám cam.",
      recipe: {
        exposure: 0.04, contrast: 0.20, fade: 0.06, highlightRoll: 0.22,
        temp: 0.16, tint: -0.06, sat: 0.92,
        shadows: [0.03, 0.01, -0.02],
        highlights: [0.06, 0.03, -0.03],
      },
    },
    {
      id: "zve10-japan-35mm-air",
      name: "ZV-E10 Nhật Bản Film 35mm",
      category: "zve10",
      bestFor: "portrait",
      badge: "ZV-E10",
      accent: ["#93C5FD", "#FCA5A5"],
      desc: "Màu phim Nhật thanh mát kiểu Hideaki Hamada cho ZV-E10: xanh dương nhẹ trong trẻo, vùng sáng thoáng đãng.",
      recipe: {
        exposure: 0.12, contrast: 0.06, fade: 0.07, highlightRoll: 0.28,
        temp: -0.12, tint: -0.04, sat: 0.92,
        shadows: [-0.01, 0.03, 0.06],
        highlights: [0.02, 0.03, 0.04],
      },
    },
    {
      id: "zve10-night-clean-city",
      name: "ZV-E10 Đêm Phố Cổ Sạch Nhiễu",
      category: "zve10",
      bestFor: "night",
      badge: "ZV-E10",
      accent: ["#818CF8", "#FB923C"],
      desc: "Chụp đêm ISO cao trên ZV-E10: giữ đen nền sạch sâu không bệt màu, ánh đèn đường vàng ấm tách nổi xanh đêm.",
      recipe: {
        exposure: 0.08, contrast: 0.28, fade: 0.01, highlightRoll: 0.26,
        temp: -0.10, tint: -0.04, sat: 1.08,
        shadows: [-0.03, -0.01, 0.05],
        highlights: [0.07, 0.03, -0.03],
      },
    },
    {
      id: "zve10-beach-crystal-cyan",
      name: "ZV-E10 Biển Xanh Ngọc Bích",
      category: "zve10",
      bestFor: "landscape",
      badge: "ZV-E10",
      accent: ["#06B6D4", "#FEF08A"],
      desc: "Kéo nước biển Phú Quốc / Nha Trang / Đà Nẵng trong xanh ngọc bích, giữ màu da mẫu rạng rỡ không bị ám xanh.",
      recipe: {
        exposure: 0.06, contrast: 0.18, highlightRoll: 0.24,
        temp: -0.06, tint: 0.02, sat: 1.12,
        shadows: [-0.02, 0.03, 0.05],
        highlights: [0.05, 0.04, -0.02],
      },
    },
    {
      id: "zve10-vlog-clean-709",
      name: "ZV-E10 Vlog Rec.709 Sắc Nét",
      category: "zve10",
      bestFor: "object",
      badge: "ZV-E10",
      accent: ["#38BDF8", "#F8FAFC"],
      desc: "Màu chuẩn sạch trong trẻo cho quay Vlog, review công nghệ & chụp sản phẩm bằng ZV-E10: trắng tinh khiết, màu thật.",
      recipe: {
        exposure: 0.04, contrast: 0.18, highlightRoll: 0.18,
        temp: -0.02, tint: -0.06, sat: 1.04,
        shadows: [0.00, 0.00, 0.01],
        highlights: [0.02, 0.02, 0.02],
      },
    },
    {
      id: "zve10-cinema-teal-orange",
      name: "ZV-E10 Điện Ảnh Hollywood",
      category: "zve10",
      bestFor: "cinema",
      badge: "ZV-E10",
      accent: ["#0EA5E9", "#F97316"],
      desc: "Teal & Orange cân chỉnh chuẩn phim chiếu rạp cho S-Log3 / JPEG trên ZV-E10: da cam đồng điện ảnh, bóng xanh lục lam.",
      recipe: {
        contrast: 0.32, fade: 0.03, highlightRoll: 0.24,
        temp: 0.10, tint: -0.04, sat: 1.06,
        shadows: [-0.05, 0.02, 0.06],
        highlights: [0.08, 0.03, -0.05],
      },
    },
    {
      id: "zve10-bw-leica-mono",
      name: "ZV-E10 Đen Trắng Leica Mono",
      category: "zve10",
      bestFor: "street",
      badge: "ZV-E10",
      accent: ["#E5E7EB", "#111827"],
      desc: "Đen trắng tương phản nghệ thuật kiểu Leica Monochrom: chuyển xám mượt mà, chi tiết ánh sáng sắc lẹm.",
      recipe: {
        contrast: 0.38, fade: 0.02, highlightRoll: 0.18,
        sat: 0.0,
        shadows: [-0.01, -0.01, 0.00],
        highlights: [0.03, 0.03, 0.02],
      },
    },
    {
      id: "zve10-wedding-luxury",
      name: "ZV-E10 Cưới & Kỷ Yếu Sang Trọng",
      category: "zve10",
      bestFor: "portrait",
      badge: "ZV-E10",
      accent: ["#FDE68A", "#F8FAFC"],
      desc: "Váy trắng tinh khôi không cháy sáng, da sáng mịn dịu mắt, lá cây xanh trầm thanh lịch chuẩn ảnh phóng sự cưới.",
      recipe: {
        exposure: 0.10, contrast: 0.12, fade: 0.04, highlightRoll: 0.32,
        temp: 0.06, tint: -0.08, sat: 0.94,
        shadows: [0.01, 0.01, 0.01],
        highlights: [0.04, 0.03, 0.01],
      },
    },
  ];

  // --- Sony ZV-E10 Calibrated Custom & Themed Looks Engine (Exact port of ZVE10-Custom-Looks & ZVE10-Themed-Looks-VN) ---
  function srgbToLin(x) {
    return x <= 0.04045 ? x / 12.92 : Math.pow(clamp((x + 0.055) / 1.055), 2.4);
  }
  function linToSrgb(x) {
    x = clamp(x);
    return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  }
  function smoothToneVal(x, blackLift, whiteCap, contrast, midLift, hiRoll) {
    let y = clamp(x);
    if (Math.abs(midLift) > 1e-6) {
      y = x <= 0 ? 0 : Math.pow(Math.max(y, 1e-6), Math.pow(2, -midLift));
    }
    if (Math.abs(contrast) > 1e-6) {
      y = y - (contrast * Math.sin(2 * Math.PI * y)) / (2 * Math.PI);
    }
    if (hiRoll > 1e-6) {
      y = (y - hiRoll * y * y * y * (1 - 0.5 * y)) / (1 - 0.5 * hiRoll);
    }
    return clamp(blackLift + (whiteCap - blackLift) * clamp(y));
  }
  function applyZve10CalibratedLook(r, g, b, cfg) {
    const evScale = cfg.ev ? Math.pow(2, cfg.ev) : 1;
    const wb = cfg.wb || [1, 1, 1];
    let lr = srgbToLin(clamp(r)) * evScale * wb[0];
    let lg = srgbToLin(clamp(g)) * evScale * wb[1];
    let lb = srgbToLin(clamp(b)) * evScale * wb[2];
    if (cfg.mat) {
      const m = cfg.mat;
      const nr = lr * m[0][0] + lg * m[0][1] + lb * m[0][2];
      const ng = lr * m[1][0] + lg * m[1][1] + lb * m[1][2];
      const nb = lr * m[2][0] + lg * m[2][1] + lb * m[2][2];
      lr = nr; lg = ng; lb = nb;
    }
    const bl = cfg.bl || 0, wc = cfg.wc == null ? 1 : cfg.wc;
    const ct = cfg.ct || 0, ml = cfg.ml || 0, hr = cfg.hr || 0;
    let or = smoothToneVal(linToSrgb(lr), bl, wc, ct, ml, hr);
    let og = smoothToneVal(linToSrgb(lg), bl, wc, ct, ml, hr);
    let ob = smoothToneVal(linToSrgb(lb), bl, wc, ct, ml, hr);

    const luma = 0.2126 * or + 0.7152 * og + 0.0722 * ob;
    const wSh = Math.pow(1 - luma, 2) * (0.25 + 0.75 * luma);
    const wMd = 4 * luma * (1 - luma);
    const wHi = Math.pow(luma, 1.8) * (1 - 0.35 * Math.pow(luma, 4));
    const sh = cfg.sh || [0, 0, 0], md = cfg.md || [0, 0, 0], hi = cfg.hi || [0, 0, 0];
    or = clamp(or + wSh * sh[0] + wMd * md[0] + wHi * hi[0]);
    og = clamp(og + wSh * sh[1] + wMd * md[1] + wHi * hi[1]);
    ob = clamp(ob + wSh * sh[2] + wMd * md[2] + wHi * hi[2]);

    let [h, s, l] = rgbToHsl(or, og, ob);
    let hDeg = h * 360;
    const satG = cfg.sat == null ? 1 : cfg.sat;
    const vib = cfg.vib || 0;
    s = s * (satG + vib * (1 - s));
    if (cfg.bands) {
      for (let i = 0; i < cfg.bands.length; i++) {
        const [center, width, dh, smul, dl] = cfg.bands[i];
        const diff = Math.abs((((hDeg - center + 180) % 360) + 360) % 360 - 180);
        const w = Math.exp(-0.5 * (diff / width) * (diff / width)) * clamp(s * 3);
        hDeg = (((hDeg + dh * w) % 360) + 360) % 360;
        s = s * (1 + (smul - 1) * w);
        l = l + dl * w * (1 - Math.abs(2 * l - 1));
      }
    }
    const [fr, fg, fb] = hslToRgb(hDeg / 360, clamp(s), clamp(l));
    return [clamp(fr), clamp(fg), clamp(fb)];
  }

  const ZVE10_CALIBRATED_PACK = [
    // 12 Sony ZV-E10 Custom Looks (ZVE10-Custom-Looks)
    { id: "zve10-pack-seoul-cream", name: "ZV-E10 Seoul Cream", bestFor: "portrait", badge: "ZV-E10 Pack", accent: ["#F7E5D8", "#9EC5AB"], desc: "Màu kem sữa Hàn Quốc hiệu chỉnh riêng cho cảm biến Sony ZV-E10: da sáng mịn, lá xanh pastel nhẹ.", cfg: { ev: 0.14, wb: [1.02, 1.01, 0.985], bl: 0.02, wc: 0.995, ct: -0.06, ml: 0.12, hr: 0.05, sh: [0.008, 0.006, 0.012], hi: [0.016, 0.01, -0.004], sat: 0.93, vib: 0.06, bands: [[24, 22, -3, 0.92, 0.035], [110, 38, 10, 0.80, 0.02], [210, 32, -8, 0.90, 0.025]] } },
    { id: "zve10-pack-tokyo-airy", name: "ZV-E10 Tokyo Airy", bestFor: "portrait", badge: "ZV-E10 Pack", accent: ["#DBEAFE", "#93C5FD"], desc: "Trong trẻo Nhật Bản chuẩn ZV-E10: bầu trời xanh cyan nhẹ, bóng dịu và làn da sứ tinh khiết.", cfg: { ev: 0.16, wb: [0.975, 1.005, 1.045], bl: 0.018, wc: 0.995, ct: -0.08, ml: 0.14, hr: 0.04, sh: [-0.008, 0.006, 0.022], hi: [-0.004, 0.005, 0.014], sat: 0.90, vib: 0.08, bands: [[26, 22, -4, 0.90, 0.038], [115, 38, 18, 0.82, 0.018], [205, 35, -10, 1.08, 0.02]] } },
    { id: "zve10-pack-matcha-mint", name: "ZV-E10 Matcha Mint", bestFor: "portrait", badge: "ZV-E10 Pack", accent: ["#A7F3D0", "#6EE7B7"], desc: "Tông xanh trà Matcha bạc hà thanh mát cho chân dung ngoại cảnh & quán cà phê sáng.", cfg: { ev: 0.10, wb: [0.985, 1.02, 1.01], bl: 0.022, wc: 0.99, ct: -0.04, ml: 0.10, hr: 0.06, sh: [-0.01, 0.014, 0.01], hi: [0.006, 0.01, -0.004], sat: 0.92, vib: 0.05, bands: [[25, 22, -3, 0.94, 0.03], [105, 40, 22, 0.88, 0.015], [210, 32, -14, 0.92, 0.015]] } },
    { id: "zve10-pack-rose-milk", name: "ZV-E10 Rose Milk", bestFor: "portrait", badge: "ZV-E10 Pack", accent: ["#FBCFE8", "#F9A8D4"], desc: "Chân dung trắng hồng sữa dịu mắt: khử ám vàng Sony, nâng sáng da hồng hào tự nhiên.", cfg: { ev: 0.14, wb: [1.03, 0.992, 1.018], bl: 0.016, wc: 0.995, ct: -0.05, ml: 0.12, hr: 0.05, sh: [0.012, 0.002, 0.014], hi: [0.018, 0.004, 0.01], sat: 0.95, vib: 0.06, bands: [[28, 24, -7, 0.94, 0.042], [50, 22, -10, 0.80, 0.02], [350, 22, 2, 1.06, 0.015], [115, 36, 12, 0.82, 0.01]] } },
    { id: "zve10-pack-peach-glow", name: "ZV-E10 Peach Glow", bestFor: "portrait", badge: "ZV-E10 Pack", accent: ["#FDBA74", "#FED7AA"], desc: "Sắc đào ấm áp rạng rỡ dưới nắng: da căng bóng hồng đào, lá nắng dịu mềm.", cfg: { ev: 0.12, wb: [1.045, 1.005, 0.97], bl: 0.018, wc: 0.992, ct: -0.03, ml: 0.10, hr: 0.06, sh: [0.014, 0.004, 0.008], hi: [0.024, 0.01, -0.006], sat: 0.97, vib: 0.07, bands: [[26, 24, -5, 0.96, 0.036], [48, 22, -8, 0.90, 0.015], [115, 38, -6, 0.84, 0.008]] } },
    { id: "zve10-pack-nang-tho", name: "ZV-E10 Nàng Thơ Soft", bestFor: "portrait", badge: "ZV-E10 Pack", accent: ["#F5D0FE", "#E9D5FF"], desc: "Chân dung nàng thơ mơ màng: nâng bóng nhẹ, tương phản mềm, da hồng phấn trong veo.", cfg: { ev: 0.15, wb: [1.015, 1.005, 1.015], bl: 0.026, wc: 0.988, ct: -0.09, ml: 0.13, hr: 0.07, sh: [0.012, 0.008, 0.016], hi: [0.014, 0.008, 0.004], sat: 0.89, vib: 0.07, bands: [[26, 24, -6, 0.92, 0.04], [115, 38, 8, 0.78, 0.018], [215, 35, -6, 0.86, 0.02]] } },
    { id: "zve10-pack-portra-400", name: "ZV-E10 Portra 400 Chuẩn", bestFor: "portrait", badge: "ZV-E10 Pack", accent: ["#E8C7A8", "#8BA6B5"], desc: "Portra 400 hiệu chỉnh ma trận tuyến tính 3x3 cho Sony ZV-E10: da mật ong chuẩn film & lá olive.", cfg: { ev: 0.08, wb: [1.035, 1.008, 0.965], mat: [[1.02, -0.01, -0.01], [-0.01, 1.01, 0], [0.01, -0.01, 1]], bl: 0.018, wc: 0.985, ct: 0.03, ml: 0.08, hr: 0.09, sh: [-0.004, 0.008, 0.006], md: [0.01, 0.004, -0.006], hi: [0.018, 0.012, -0.008], sat: 0.96, vib: 0.08, bands: [[26, 22, -2, 0.98, 0.022], [55, 24, -8, 0.95, 0.01], [115, 38, 10, 0.82, -0.008], [215, 34, -10, 0.90, 0.008]] } },
    { id: "zve10-pack-gold-200", name: "ZV-E10 Gold 200 Chuẩn", bestFor: "street", badge: "ZV-E10 Pack", accent: ["#FCD34D", "#D97706"], desc: "Kodak Gold 200 hiệu chỉnh ma trận 3x3 cho ZV-E10: nắng vàng hoài niệm không bị cháy cam da.", cfg: { ev: 0.05, wb: [1.06, 1.018, 0.925], mat: [[1.04, -0.02, -0.02], [0, 1.01, -0.01], [-0.01, 0.02, 0.99]], bl: 0.015, wc: 0.988, ct: 0.07, ml: 0.04, hr: 0.08, sh: [0.008, 0.005, -0.006], hi: [0.026, 0.018, -0.014], sat: 1.05, vib: 0.06, bands: [[25, 20, -2, 0.94, 0.012], [52, 24, -10, 1.08, 0.008], [115, 38, -12, 0.88, -0.01], [215, 34, -12, 0.95, -0.005]] } },
    { id: "zve10-pack-cine-800t", name: "ZV-E10 CineStill 800T", bestFor: "night", badge: "ZV-E10 Pack", accent: ["#0EA5E9", "#EF4444"], desc: "CineStill 800T đèn đêm chuẩn cảm biến Sony: bóng xanh ngọc lạnh, đèn neon đỏ-cam rực rỡ.", cfg: { ev: 0.02, wb: [0.935, 1.005, 1.085], bl: 0.016, wc: 0.992, ct: 0.11, ml: 0.02, hr: 0.06, sh: [-0.018, 0.014, 0.026], hi: [0.02, 0.004, -0.012], sat: 1.04, vib: 0.08, bands: [[0, 22, 2, 1.16, 0.01], [32, 22, -5, 1.06, 0.012], [195, 38, -8, 1.12, -0.008]] } },
    { id: "zve10-pack-dalat-pine", name: "ZV-E10 Đà Lạt Pine", bestFor: "landscape", badge: "ZV-E10 Pack", accent: ["#3F6212", "#A3E635"], desc: "Rừng thông Đà Lạt trầm sương: xanh thông sâu lắng, vùng sáng cổ điển mịn màng.", cfg: { ev: -0.02, wb: [1.015, 1.012, 0.97], bl: 0.028, wc: 0.975, ct: 0.04, ml: 0.02, hr: 0.10, sh: [-0.01, 0.012, 0.012], hi: [0.018, 0.014, -0.006], sat: 0.88, vib: 0.04, bands: [[26, 22, -3, 0.95, 0.018], [115, 42, 20, 0.84, -0.025], [55, 24, -12, 0.88, -0.008], [215, 35, -8, 0.80, 0.005]] } },
    { id: "zve10-pack-cafe-chieu", name: "ZV-E10 Cafe Chiều", bestFor: "food", badge: "ZV-E10 Pack", accent: ["#92400E", "#F59E0B"], desc: "Tông nâu caramel quán cà phê chiều ấm cúng: gỗ trầm, ly espresso đậm vị & da tự nhiên.", cfg: { ev: 0.0, wb: [1.055, 1.008, 0.935], bl: 0.024, wc: 0.97, ct: 0.05, ml: 0.03, hr: 0.10, sh: [0.014, 0.006, -0.004], md: [0.012, 0.006, -0.008], hi: [0.022, 0.014, -0.01], sat: 0.90, vib: 0.04, bands: [[28, 24, -3, 0.96, 0.016], [50, 24, -10, 0.92, -0.005], [115, 38, -8, 0.72, -0.02], [215, 36, -10, 0.76, -0.01]] } },
    { id: "zve10-pack-golden-sunset", name: "ZV-E10 Golden Sunset", bestFor: "landscape", badge: "ZV-E10 Pack", accent: ["#F97316", "#A855F7"], desc: "Hoàng hôn rực vàng hổ phách & mây hồng tím lãng mạn, giữ da sáng dịu không cháy cam.", cfg: { ev: 0.04, wb: [1.075, 1.008, 0.915], bl: 0.016, wc: 0.985, ct: 0.08, ml: 0.04, hr: 0.09, sh: [0.006, -0.002, 0.014], hi: [0.03, 0.014, -0.016], sat: 1.04, vib: 0.08, bands: [[24, 22, -4, 0.96, 0.018], [46, 24, -12, 1.12, 0.01], [350, 22, 4, 1.08, 0.008], [220, 35, 6, 0.92, -0.01]] } },
    // 8 Sony ZV-E10 Vietnamese Themed Looks (ZVE10-Themed-Looks-VN)
    { id: "zve10-vn-bien-ngoc", name: "VN Biển Ngọc", bestFor: "landscape", badge: "VN Theme", accent: ["#2DD4BF", "#38BDF8"], desc: "Biển nhiệt đới xanh ngọc bích trong vắt: khử xanh đục Sony, cát sáng sạch & da đi biển tươi.", cfg: { ev: 0.10, wb: [0.985, 1.01, 1.03], bl: 0.012, wc: 0.995, ct: 0.03, ml: 0.09, hr: 0.06, sh: [-0.008, 0.01, 0.014], hi: [0.008, 0.006, 0], sat: 1.04, vib: 0.08, bands: [[25, 22, -3, 0.94, 0.025], [185, 28, 0, 1.18, 0.02], [215, 30, -14, 1.14, 0.015], [48, 22, -4, 0.88, 0.018]] } },
    { id: "zve10-vn-bien-xanh-sau", name: "VN Biển Xanh Sâu", bestFor: "landscape", badge: "VN Theme", accent: ["#0284C7", "#0EA5E9"], desc: "Đại dương xanh thẳm & bầu trời mùa hè sắc nét, tán dừa ven biển xanh gọn mắt.", cfg: { ev: 0.06, wb: [0.98, 1.0, 1.035], bl: 0.01, wc: 0.995, ct: 0.06, ml: 0.05, hr: 0.06, sh: [-0.006, 0.004, 0.014], hi: [0.006, 0.004, 0.002], sat: 1.06, vib: 0.07, bands: [[25, 22, -3, 0.95, 0.02], [212, 34, -5, 1.18, -0.012], [180, 24, 4, 1.12, 0.008], [115, 36, 6, 0.94, -0.006]] } },
    { id: "zve10-vn-hoang-hon-bien", name: "VN Hoàng Hôn Biển", bestFor: "landscape", badge: "VN Theme", accent: ["#FB923C", "#F472B6"], desc: "Sóng biển ánh vàng mật ong & mây chân trời hồng san hô lãng mạn lúc chiều tà.", cfg: { ev: 0.04, wb: [1.07, 1.005, 0.935], bl: 0.016, wc: 0.988, ct: 0.06, ml: 0.04, hr: 0.09, sh: [0.008, 0, 0.018], hi: [0.028, 0.01, -0.008], sat: 1.05, vib: 0.08, bands: [[22, 22, -4, 0.96, 0.018], [42, 24, -10, 1.12, 0.012], [345, 26, 6, 1.14, 0.012], [218, 36, 8, 0.96, -0.008]] } },
    { id: "zve10-vn-nui-rung-xanh", name: "VN Núi Rừng Xanh", bestFor: "landscape", badge: "VN Theme", accent: ["#15803D", "#22C55E"], desc: "Rừng núi xanh lục bảo có chiều sâu: khử lá xanh chanh gắt của Sony, trời núi trong xanh.", cfg: { ev: 0.03, wb: [0.995, 1.012, 1.005], bl: 0.012, wc: 0.992, ct: 0.06, ml: 0.03, hr: 0.07, sh: [-0.006, 0.008, 0.006], hi: [0.008, 0.006, -0.002], sat: 1.03, vib: 0.08, bands: [[110, 42, 12, 1.04, -0.012], [72, 24, 14, 0.92, -0.008], [212, 34, -6, 1.12, -0.006], [26, 22, -2, 0.96, 0.012]] } },
    { id: "zve10-vn-do-an-tuoi", name: "VN Đồ Ăn Tươi", bestFor: "food", badge: "VN Theme", accent: ["#EF4444", "#F59E0B"], desc: "Chụp ẩm thực bắt mắt: thịt đỏ cá hồi tươi rực, rau thơm xanh giòn & đĩa sứ trắng sạch không ám xanh.", cfg: { ev: 0.10, wb: [1.032, 1.002, 0.972], mat: [[1.03, -0.01, -0.02], [-0.01, 1.02, -0.01], [0, -0.01, 1.01]], bl: 0.01, wc: 0.995, ct: 0.06, ml: 0.08, hr: 0.05, sh: [0.004, 0.002, 0], hi: [0.008, 0.004, -0.002], sat: 1.08, vib: 0.08, bands: [[4, 22, -2, 1.16, 0.012], [32, 22, -3, 1.12, 0.016], [112, 34, 8, 1.10, 0.006], [210, 40, 0, 0.84, 0.01]] } },
    { id: "zve10-vn-do-nuong-am", name: "VN Đồ Nướng Ấm", bestFor: "food", badge: "VN Theme", accent: ["#EA580C", "#B45309"], desc: "Đồ nướng BBQ & món chiên giòn nâu cánh gián hấp dẫn, khử bóng xanh lạnh trong quán ăn.", cfg: { ev: 0.05, wb: [1.058, 1.006, 0.938], bl: 0.014, wc: 0.988, ct: 0.08, ml: 0.04, hr: 0.07, sh: [0.01, 0.003, -0.004], hi: [0.018, 0.01, -0.008], sat: 1.06, vib: 0.06, bands: [[6, 22, -2, 1.14, 0.008], [34, 24, -5, 1.14, 0.01], [115, 34, 6, 1.04, -0.006], [215, 40, 0, 0.78, 0]] } },
    { id: "zve10-vn-banh-ngot-sang", name: "VN Bánh Ngọt Sáng", bestFor: "food", badge: "VN Theme", accent: ["#FDE68A", "#F9A8D4"], desc: "Tiệm bánh & latte sáng trong trẻo: bánh sừng bò vàng bơ, dâu hồng tươi & bàn trắng tinh tế.", cfg: { ev: 0.16, wb: [1.022, 1.006, 0.988], bl: 0.02, wc: 0.996, ct: -0.05, ml: 0.14, hr: 0.04, sh: [0.008, 0.006, 0.008], hi: [0.012, 0.008, 0], sat: 0.98, vib: 0.08, bands: [[10, 24, -2, 1.10, 0.018], [35, 24, -4, 1.04, 0.024], [110, 36, 14, 0.96, 0.014], [215, 40, -4, 0.82, 0.015]] } },
    { id: "zve10-vn-sai-gon-chieu", name: "VN Phố Nắng Chiều", bestFor: "street", badge: "VN Theme", accent: ["#F59E0B", "#3B82F6"], desc: "Đường phố Việt Nam nắng chiều ấm: tường vàng cổ điển nổi bật trên nền bóng đổ mát dịu.", cfg: { ev: 0.03, wb: [1.045, 1.004, 0.952], bl: 0.016, wc: 0.986, ct: 0.08, ml: 0.02, hr: 0.08, sh: [-0.006, 0.004, 0.012], hi: [0.022, 0.012, -0.01], sat: 0.98, vib: 0.07, bands: [[26, 22, -3, 0.96, 0.015], [48, 24, -10, 1.08, 0.008], [115, 38, 14, 0.84, -0.015], [210, 36, -8, 0.96, -0.008]] } },
  ];

  for (const item of ZVE10_CALIBRATED_PACK) {
    const cfg = item.cfg;
    BUILTIN_LUTS.push({
      id: item.id,
      name: item.name,
      category: "zve10",
      bestFor: item.bestFor,
      badge: item.badge,
      accent: item.accent,
      desc: item.desc,
      transform: (r, g, b) => applyZve10CalibratedLook(r, g, b, cfg),
    });
  }

  // --- Smart Photo-Type Classifier for every LUT (so user immediately sees what each LUT is best for!) ---
  const PURPOSE_META = {
    portrait:  { label: "👤 Chân dung", color: "#f472b6", bg: "rgba(244,114,182,0.22)" },
    landscape: { label: "🏔 Phong cảnh", color: "#38bdf8", bg: "rgba(56,189,248,0.22)" },
    street:    { label: "🏙 Đường phố", color: "#fbbf24", bg: "rgba(251,191,36,0.22)" },
    night:     { label: "🌙 Chụp đêm",  color: "#a78bfa", bg: "rgba(167,139,250,0.24)" },
    food:      { label: "☕ Đồ ăn/Cafe", color: "#fb923c", bg: "rgba(251,146,60,0.22)" },
    object:    { label: "📦 Vật thể",   color: "#34d399", bg: "rgba(52,211,153,0.22)" },
    cinema:    { label: "🎬 Điện ảnh",  color: "#f87171", bg: "rgba(248,113,113,0.22)" },
  };

  function inferBestFor(lut) {
    if (lut.bestFor) return lut.bestFor;
    const hay = `${lut.id} ${lut.name} ${lut.category} ${lut.desc || ""}`.toLowerCase();
    if (lut.category === "portrait" || lut.category === "wedding" || /portrait|skin|da |chân dung|bride|wedding|seoul|astia|portra|pro-400h|pro-neg|canon-warm|canon-eos|xiaohongshu|milky|jeju|sakura/.test(hay)) {
      return "portrait";
    }
    if (/night|đêm|800t|500t|neon|cyberpunk|blade|lowlight|woelfel|douyin|flash|2046/.test(hay)) {
      return "night";
    }
    if (/food|coffee|cafe|matcha|cà phê|đồ ăn/.test(hay)) {
      return "food";
    }
    if (/product|crisp|minimal|arch|steel|clay|object|kinfolk|milan|studio/.test(hay)) {
      return "object";
    }
    if (/sea|beach|biển|alps|alpine|forest|dalat|sapa|hagiang|velvia|okinawa|phuquoc|danang|nhatrang|autumn|maple|desert|bali|swiss|natgeo|landscape|hanoi|hoian/.test(hay)) {
      return "landscape";
    }
    if (/street|grit|ricoh|newyork|nyc|london|monocle|trix|hp5|leica|contax|agfa|superia|ccd|saigon|chrome|neg|gold|ultramax|threads/.test(hay)) {
      return "street";
    }
    return "cinema";
  }

  for (const lut of BUILTIN_LUTS) {
    lut.bestFor = inferBestFor(lut);
  }

  // --- Generate 3D LUT Texture Data (Uint8Array of width=size*size, height=size, RGBA) ---
  function buildLUTData(transformFn, size = 17) {
    const data = new Uint8Array(size * size * size * 4);
    const inv = 1 / (size - 1);
    // 2D Atlas Layout: width = size * size (X = b * size + r), height = size (Y = g)
    for (let g = 0; g < size; g++) {
      for (let b = 0; b < size; b++) {
        for (let r = 0; r < size; r++) {
          const [or, og, ob] = transformFn(r * inv, g * inv, b * inv);
          const x = b * size + r;
          const y = g;
          const idx = (y * size * size + x) * 4;
          data[idx] = Math.round(clamp(or) * 255);
          data[idx + 1] = Math.round(clamp(og) * 255);
          data[idx + 2] = Math.round(clamp(ob) * 255);
          data[idx + 3] = 255;
        }
      }
    }
    return { size, data };
  }

  // Identity LUT (neutral)
  const IDENTITY_LUT = buildLUTData((r, g, b) => [r, g, b], 17);

  // Cache generated LUTs
  const lutCache = new Map();

  function getProfileLUT(profileId) {
    const key = "profile:" + profileId;
    if (lutCache.has(key)) return lutCache.get(key);
    const prof = SONY_PROFILES.find((p) => p.id === profileId);
    if (!prof || prof.id === "none") return IDENTITY_LUT;
    const built = buildLUTData(prof.transform, 17);
    lutCache.set(key, built);
    return built;
  }

  function getBuiltinLUT(lutId) {
    if (!lutId || lutId === "none") return IDENTITY_LUT;
    const key = "builtin:" + lutId;
    if (lutCache.has(key)) return lutCache.get(key);
    const item = BUILTIN_LUTS.find((l) => l.id === lutId);
    if (!item) return IDENTITY_LUT;
    const built =
      typeof item.transform === "function"
        ? buildLUTData(item.transform, 17)
        : buildLUTData((r, g, b) => applyRecipe(r, g, b, item.recipe), 17);
    lutCache.set(key, built);
    return built;
  }

  // --- Parse Standard .cube 3D LUT File ---
  function parseCubeLUT(text) {
    const lines = text.split(/\r?\n/);
    let size = 0;
    let title = "";
    const values = [];

    for (let raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      if (line.startsWith("TITLE")) {
        title = line.replace(/^TITLE\s+/, "").replace(/^"|"$/g, "");
        continue;
      }
      if (line.startsWith("LUT_3D_SIZE")) {
        size = parseInt(line.split(/\s+/)[1], 10);
        continue;
      }
      if (line.startsWith("DOMAIN_MIN") || line.startsWith("DOMAIN_MAX") || line.startsWith("LUT_1D_SIZE")) {
        continue;
      }
      const parts = line.split(/\s+/);
      if (parts.length >= 3) {
        const r = parseFloat(parts[0]);
        const g = parseFloat(parts[1]);
        const b = parseFloat(parts[2]);
        if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
          values.push(r, g, b);
        }
      }
    }

    if (!size || values.length < size * size * size * 3) {
      throw new Error("File .cube không đúng chuẩn 3D LUT.");
    }

    // Standard .cube order: R fastest, then G, then B slowest
    const data = new Uint8Array(size * size * size * 4);
    let ptr = 0;
    for (let b = 0; b < size; b++) {
      for (let g = 0; g < size; g++) {
        for (let r = 0; r < size; r++) {
          const or = values[ptr++];
          const og = values[ptr++];
          const ob = values[ptr++];
          const x = b * size + r;
          const y = g;
          const idx = (y * size * size + x) * 4;
          data[idx] = Math.round(clamp(or) * 255);
          data[idx + 1] = Math.round(clamp(og) * 255);
          data[idx + 2] = Math.round(clamp(ob) * 255);
          data[idx + 3] = 255;
        }
      }
    }
    return { size, data, title };
  }

  // --- Export Current Look as Standard 33x33x33 .cube File ---
  function exportCubeLUT(title, samplePixelFn, size = 33) {
    const out = [
      `# Created by Sony ZV-E10 LUT Studio`,
      `TITLE "${title.replace(/"/g, "'")}"`,
      `LUT_3D_SIZE ${size}`,
      `DOMAIN_MIN 0.0 0.0 0.0`,
      `DOMAIN_MAX 1.0 1.0 1.0`,
      ``,
    ];
    const inv = 1 / (size - 1);
    for (let b = 0; b < size; b++) {
      for (let g = 0; g < size; g++) {
        for (let r = 0; r < size; r++) {
          const [or, og, ob] = samplePixelFn(r * inv, g * inv, b * inv);
          out.push(`${or.toFixed(6)} ${og.toFixed(6)} ${ob.toFixed(6)}`);
        }
      }
    }
    return out.join("\n");
  }

  return {
    SONY_PROFILES,
    BUILTIN_LUTS,
    PURPOSE_META,
    IDENTITY_LUT,
    getProfileLUT,
    getBuiltinLUT,
    parseCubeLUT,
    exportCubeLUT,
    buildLUTData,
  };
})();
