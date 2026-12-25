/**
 * NDL Studio PRO — Cloudflare Worker
 * 1. Static Assets (./static)
 * 2. KV Cloud Sync (/api/sync*)
 * 3. Real Cloud LLM AI Director & Photo Colorist (/api/ai/template, /api/ai/grade) via Cloudflare Workers AI
 * 4. Multi-Source Safe Image Collector Proxy (/api/fetch-image?url=...)
 */

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Filename, X-Gemini-Key",
};

function jsonResp(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function extractJsonObject(text) {
  if (!text) return null;
  if (typeof text === "object") return text;
  const str = String(text).trim();
  const fenced = str.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : str;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch (_) {
    return null;
  }
}

async function runWorkersLLM(env, systemPrompt, userPrompt, maxTokens = 700) {
  if (!env.AI) return null;
  const models = [
    "@cf/meta/llama-3.1-8b-instruct-fast",
    "@cf/meta/llama-3.1-8b-instruct",
  ];
  for (const model of models) {
    try {
      const res = await env.AI.run(model, {
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        max_tokens: maxTokens,
        temperature: 0.45,
      });
      const raw = res?.response ?? res?.result?.response ?? (typeof res === "string" ? res : JSON.stringify(res));
      const parsed = extractJsonObject(raw);
      if (parsed) return { parsed, model };
    } catch (_) {}
  }
  return null;
}

// Tier 1: Google Gemini Frontier Multimodal Vision (Interactions API v1: gemini-helium -> gemini-4-neon)
async function runGeminiVision(apiKey, systemPrompt, userPrompt, imageBase64) {
  if (!apiKey) return null;
  const cleanB64 = imageBase64 ? String(imageBase64).replace(/^data:[^,]+,/, "") : "";
  const input = [{ type: "text", text: userPrompt }];
  if (cleanB64) {
    input.push({ type: "image", data: cleanB64, mime_type: "image/jpeg" });
  }
  const models = ["gemini-helium", "gemini-4-neon"];
  for (const model of models) {
    try {
      const resp = await fetch("https://generativelanguage.googleapis.com/v1/interactions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          model,
          system_instruction: systemPrompt,
          input,
          store: false,
          generation_config: { temperature: 0.35, max_output_tokens: 1100 },
        }),
      });
      if (!resp.ok) continue;
      const data = await resp.json();
      let text = data?.output_text || "";
      if (!text && Array.isArray(data?.steps)) {
        for (const st of data.steps) {
          if (st.type === "model_output" && Array.isArray(st.content)) {
            for (const c of st.content) {
              if (c.type === "text" && c.text) text += c.text;
            }
          }
        }
      }
      const parsed = extractJsonObject(text);
      if (parsed) return { parsed, model: `Google ${model} Vision` };
    } catch (_) {}
  }
  // Fallback to standard Gemini v1beta generateContent (gemini-2.5-flash)
  try {
    const parts = [{ text: userPrompt }];
    if (cleanB64) {
      parts.push({ inline_data: { mime_type: "image/jpeg", data: cleanB64 } });
    }
    const resp = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts }],
        generationConfig: { temperature: 0.35, maxOutputTokens: 1100, responseMimeType: "application/json" },
      }),
    });
    if (resp.ok) {
      const data = await resp.json();
      const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
      const parsed = extractJsonObject(text);
      if (parsed) return { parsed, model: "Google gemini-2.5-flash Vision" };
    }
  } catch (_) {}
  return null;
}

// Tier 2: Built-in Zero-Key Cloudflare Workers AI Multimodal Vision (Llama 4 Scout Vision -> Llama 3.2 Vision)
async function runWorkersVision(env, systemPrompt, userPrompt, imageBase64, maxTokens = 950) {
  if (!env.AI) return null;
  const cleanB64 = imageBase64 ? String(imageBase64).replace(/^data:[^,]+,/, "") : "";
  const dataUri = cleanB64 ? `data:image/jpeg;base64,${cleanB64}` : "";

  if (dataUri) {
    const visionModels = [
      "@cf/meta/llama-4-scout-17b-16e-instruct",
      "@cf/meta/llama-3.2-11b-vision-instruct",
    ];
    for (const model of visionModels) {
      try {
        const res = await env.AI.run(model, {
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content: [
                { type: "text", text: userPrompt },
                { type: "image_url", image_url: { url: dataUri } },
              ],
            },
          ],
          max_tokens: maxTokens,
          temperature: 0.35,
        });
        const raw = res?.response ?? res?.result?.response ?? (typeof res === "string" ? res : JSON.stringify(res));
        const parsed = extractJsonObject(raw);
        if (parsed) return { parsed, model };
      } catch (_) {}
    }
  }
  // Graceful fallback to fast text LLM with full pixel telemetry
  return runWorkersLLM(env, systemPrompt, userPrompt, maxTokens);
}

function isSafePublicHttpUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    if (
      h === "localhost" ||
      h.endsWith(".local") ||
      h.endsWith(".internal") ||
      /^127\./.test(h) ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^169\.254\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(h) ||
      h === "::1" ||
      h.startsWith("[::1]")
    ) {
      return false;
    }
    return true;
  } catch (_) {
    return false;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: JSON_HEADERS });
    }

    if (path === "/api/health" && request.method === "GET") {
      return jsonResp({ ok: true, app: "NDL Studio PRO", version: "3.5.0", luts: 449, presets: 300, logs: 16 });
    }

    // --- 0. CAPCUT AI AUTO-CAPTIONS (Cloudflare Workers AI @cf/openai/whisper) ---
    if (path === "/api/ai/transcribe" && request.method === "POST") {
      if (!env.AI) return jsonResp({ ok: false, error: "AI chưa sẵn sàng." }, 503);
      try {
        const ctype = (request.headers.get("content-type") || "").toLowerCase();
        let audioBytes = null;
        let durationSec = Number(url.searchParams.get("dur") || 0);
        if (ctype.includes("application/json")) {
          const body = await request.json().catch(() => ({}));
          durationSec = Number(body.duration || durationSec || 0);
          const b64 = String(body.audioBase64 || "").replace(/^data:[^,]+,/, "");
          if (b64) {
            const bin = atob(b64);
            audioBytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) audioBytes[i] = bin.charCodeAt(i);
          }
        } else {
          const buf = await request.arrayBuffer();
          if (buf.byteLength > 0 && buf.byteLength <= 12 * 1024 * 1024) {
            audioBytes = new Uint8Array(buf);
          }
        }
        if (!audioBytes || audioBytes.byteLength < 100) {
          return jsonResp({ ok: false, error: "Không có dữ liệu âm thanh để nhận diện." }, 400);
        }
        const res = await env.AI.run("@cf/openai/whisper", {
          audio: Array.from(audioBytes),
        });
        const fullText = String(res?.text || "").trim();
        const rawWords = Array.isArray(res?.words) ? res.words : [];
        let segments = [];
        if (rawWords.length > 0) {
          let cur = { start: rawWords[0].start || 0, end: rawWords[0].end || 1.2, words: [] };
          for (const w of rawWords) {
            const txt = String(w.word || "").trim();
            if (!txt) continue;
            if (cur.words.length >= 6 || (w.start - cur.start) > 2.8) {
              segments.push({ start: +cur.start.toFixed(2), end: +cur.end.toFixed(2), text: cur.words.join(" ") });
              cur = { start: w.start || cur.end, end: w.end || (cur.end + 1.2), words: [txt] };
            } else {
              cur.words.push(txt);
              cur.end = w.end || cur.end + 0.35;
            }
          }
          if (cur.words.length > 0) {
            segments.push({ start: +cur.start.toFixed(2), end: +cur.end.toFixed(2), text: cur.words.join(" ") });
          }
        } else if (fullText) {
          const chunks = fullText.split(/(?<=[.!?,;])\s+|\s+/).reduce((acc, word) => {
            if (!acc.length || acc[acc.length - 1].split(" ").length >= 6) acc.push(word);
            else acc[acc.length - 1] += " " + word;
            return acc;
          }, []);
          const totalDur = durationSec > 0.5 ? durationSec : Math.max(3, chunks.length * 2.2);
          const step = totalDur / Math.max(1, chunks.length);
          segments = chunks.map((t, i) => ({
            start: +(i * step).toFixed(2),
            end: +((i + 1) * step).toFixed(2),
            text: t.trim(),
          }));
        }
        return jsonResp({ ok: true, text: fullText, segments });
      } catch (err) {
        return jsonResp({ ok: false, error: "Lỗi nhận diện giọng nói AI: " + err.message }, 500);
      }
    }

    // --- 1. REAL CLOUD AI: GENERATIVE VIDEO TEMPLATE BLUEPRINT ---
    if (path === "/api/ai/template" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const prompt = String(body.prompt || "").trim().slice(0, 500);
      const mediaCount = Math.max(1, Math.min(20, Number(body.mediaCount) || 3));
      const mediaSummary = String(body.mediaSummary || "").slice(0, 300);

      const sys = `You are a master After Effects Motion Graphics Director for NDL Studio PRO.
Given ANY user video idea (in Vietnamese or English), design a bespoke, visually stunning motion video blueprint.
Return ONLY a single valid JSON object (no markdown prose) with these EXACT keys:
{
  "title": "Short impactful headline in UPPERCASE matching the user's language (max 28 chars)",
  "subtitle": "Concise secondary tagline in UPPERCASE (max 48 chars)",
  "footer": "Ticker or credit line (max 64 chars)",
  "badgeText": "Short 1-2 word badge (e.g. BẢN TIN, THỂ THAO, LIVE, CINEMA, REVIEW, VLOG, NEW 2026)",
  "backdropStyle": "one of: grid3d | aurora | spotlight | bokeh | cyber | minimal | sunburst | film",
  "overlayStyle": "one of: news-ticker | letterbox | viewfinder | magazine | live-badge | tech-hud | polaroid | none",
  "transitionStyle": "one of: laser-wipe | zoom-pop | crossfade | slide-left | glitch-flash | iris-glow",
  "fontStyle": "one of: broadcast | bold | serif | mono",
  "bg1": "#hex dark primary background",
  "bg2": "#hex darker edge background",
  "accent": "#hex primary vibrant theme color",
  "accent2": "#hex secondary highlight/glow color",
  "ratio": "one of: 16:9 | 9:16 | 1:1",
  "bgm": "one of: broadcast | epic | chill | beat | none",
  "sceneDur": number between 1.3 and 4.0,
  "sceneCaptions": ["array of ${Math.min(6, Math.max(3, mediaCount))} short punchy Vietnamese/matching scene captions"],
  "reason": "1 concise Vietnamese sentence explaining the exact visual style, colors, transitions & pacing you designed."
}
Choose colors, backdrop, overlay, transition and typography that genuinely match the user's requested domain (news/police -> red/gold grid3d + news-ticker; sports -> emerald/amber sunburst + zoom-pop; tech/gaming -> neon violet/cyan cyber + tech-hud + glitch-flash; luxury/real-estate -> navy/gold spotlight + serif; cafe/pastel/milk-tea -> warm cream/rose bokeh + polaroid; cinema/travel -> film/aurora + letterbox or viewfinder).`;

      const userMsg = `User request: "${prompt || "Tạo video chuyên nghiệp ấn tượng"}"
Uploaded media count: ${mediaCount}
Detected visual scenes in user's media: ${mediaSummary || "not specified"}`;

      const llm = await runWorkersLLM(env, sys, userMsg, 650);
      if (llm && llm.parsed) {
        return jsonResp({ ok: true, aiPowered: true, model: llm.model, blueprint: llm.parsed });
      }
      return jsonResp({ ok: false, aiPowered: false, error: "AI fallback" }, 200);
    }

    // --- 2. FRONTIER MULTIMODAL VISION AI COLORIST (Gemini Helium -> Llama 4 Scout Vision -> Llama 3.2 Vision) ---
    if (path === "/api/ai/grade" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const prompt = String(body.prompt || "").trim().slice(0, 400);
      const envInfo = body.env || {};
      const cameraHint = String(body.cameraHint || "auto").slice(0, 80);
      const imageBase64 = typeof body.imageBase64 === "string" && body.imageBase64.length < 350000 ? body.imageBase64 : "";
      const lutCatalog = Array.isArray(body.lutCatalog) ? body.lutCatalog.slice(0, 45) : [];
      const geminiKey = (request.headers.get("X-Gemini-Key") || env.GEMINI_API_KEY || "").trim();

      const sys = `You are a world-class Master Photo & Cinema Colorist (Lightroom PV6, DaVinci Resolve, Sony/Canon/Fujifilm/Leica/iPhone color science).
Inspect the actual photo (if attached) AND its measured optical telemetry, then AUTOMATICALLY choose the single BEST LUT + optimal LUT intensity + complete Lightroom-grade parameters + 3 distinct 1-tap curated look variants so the photographer gets studio-master results in 1 click without manually scrolling through hundreds of LUTs.
Return ONLY a single valid JSON object (no markdown) with this schema:
{
  "scene": "Concise Vietnamese diagnosis of what you see in the photo (subject, lighting, cast, mood; max 90 chars)",
  "lut": "exact lut id from lutCatalog or 'none'",
  "lutIntensity": integer 45..100,
  "deviceFix": "optional key from: none|sony|canon|fuji|nikon|iphone|iphone_raw|samsung|xiaomi|dji|lowlight|noon|overcast|tungsten|fluorescent|bloom|raw_punch",
  "exposure": number -0.8..0.8,
  "contrast": integer -20..35,
  "highlights": integer -60..25,
  "shadows": integer -20..55,
  "whites": integer -20..30,
  "blacks": integer -30..20,
  "temp": integer -32..32,
  "tint": integer -22..22,
  "vibrance": integer -15..35,
  "saturation": integer -25..20,
  "dehaze": integer -10..30,
  "clarity": integer -15..35,
  "sharpen": integer 0..50,
  "denoise": integer 0..60,
  "fade": integer 0..32,
  "mist": integer 0..38,
  "halation": integer 0..35,
  "ortonGlow": integer 0..35,
  "grain": integer 0..28,
  "vignette": integer -15..32,
  "sonySkinFix": boolean,
  "skinBright": integer 0..35,
  "skinRosy": integer 0..30,
  "skinSmooth": integer 0..40,
  "faceLight": integer 0..35,
  "eyeSparkle": integer 0..35,
  "skyExp": integer -45..15,
  "calRedHue": integer -25..25,
  "calBlueSat": integer -25..35,
  "splitShadowHue": integer 0..360,
  "splitShadowAmt": integer 0..30,
  "splitHighHue": integer 0..360,
  "splitHighAmt": integer 0..30,
  "reason": "1-2 concise Vietnamese sentences explaining why this LUT and grading parameters are ideal for this exact photo.",
  "variants": [
    { "label": "1. Tự nhiên chuẩn đẹp", "lut": "exact id from lutCatalog", "lutIntensity": 75, "note": "short Vietnamese note", "temp": 0, "contrast": 8, "fade": 0, "mist": 0, "grain": 0 },
    { "label": "2. Film / Điện ảnh", "lut": "exact id from lutCatalog", "lutIntensity": 86, "note": "short Vietnamese note", "temp": 6, "contrast": 14, "fade": 10, "mist": 14, "grain": 12 },
    { "label": "3. Sáng trong / Nổi bật", "lut": "exact id from lutCatalog", "lutIntensity": 78, "note": "short Vietnamese note", "temp": -4, "contrast": 6, "fade": 6, "mist": 16, "grain": 0 }
  ]
}
Strict rules:
- Always pick lut IDs strictly from lutCatalog (prefer Vietnamese LUTs or scene-matched LUTs that genuinely flatter this image).
- Protect skin tones: never over-expose faces or push saturation > 15 on portraits; if no person/face is present, set skinBright/skinRosy/skinSmooth/faceLight/eyeSparkle to 0.
- If no sky is visible (topSkyRatio < 0.15), set skyExp to 0.
- Make the 3 variants genuinely distinct and immediately usable.`;

      const userMsg = `User style request: "${prompt || "Tự động tối ưu toàn diện đẹp nhất cho bức ảnh này (chọn LUT tốt nhất + cân sáng, màu, da, chi tiết)"}"
Camera/device hint: ${cameraHint}
Measured optical telemetry: ${JSON.stringify(envInfo)}
Top candidate LUTs (pick strictly from these IDs): ${JSON.stringify(lutCatalog)}`;

      let llm = null;
      if (geminiKey) {
        llm = await runGeminiVision(geminiKey, sys, userMsg, imageBase64);
      }
      if (!llm) {
        llm = await runWorkersVision(env, sys, userMsg, imageBase64, 950);
      }
      if (llm && llm.parsed) {
        return jsonResp({
          ok: true,
          aiPowered: true,
          vision: !!imageBase64,
          model: llm.model,
          grade: llm.parsed,
        });
      }
      return jsonResp({ ok: false, aiPowered: false, error: "AI fallback" }, 200);
    }

    // --- 3. MULTI-SOURCE SAFE IMAGE COLLECTOR PROXY (CORS-FREE WEB/URL IMPORT) ---
    if (path === "/api/fetch-image" && request.method === "GET") {
      const target = url.searchParams.get("url") || "";
      if (!isSafePublicHttpUrl(target)) {
        return jsonResp({ ok: false, error: "URL ảnh không hợp lệ." }, 400);
      }
      try {
        const upstream = await fetch(target, {
          redirect: "follow",
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 NDLStudio/9.0",
            "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
          },
        });
        if (!upstream.ok) {
          return jsonResp({ ok: false, error: `Không tải được ảnh (HTTP ${upstream.status}).` }, 502);
        }
        const ctype = (upstream.headers.get("content-type") || "").toLowerCase();
        if (!ctype.startsWith("image/")) {
          return jsonResp({ ok: false, error: "Đường link không phải file ảnh trực tiếp." }, 400);
        }
        const len = Number(upstream.headers.get("content-length") || 0);
        if (len > 15 * 1024 * 1024) {
          return jsonResp({ ok: false, error: "Ảnh vượt quá giới hạn 15MB." }, 413);
        }
        return new Response(upstream.body, {
          status: 200,
          headers: {
            "Content-Type": ctype,
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "public, max-age=3600",
          },
        });
      } catch (err) {
        return jsonResp({ ok: false, error: "Lỗi kết nối nguồn ảnh: " + err.message }, 502);
      }
    }

    // --- 4. CLOUD SYNC API (Cloudflare KV: env.STUDIO_KV) ---
    if (path.startsWith("/api/sync")) {
      if (!env.STUDIO_KV) {
        return jsonResp({ ok: false, error: "KV not bound" }, 503);
      }

      if (path === "/api/sync" && request.method === "GET") {
        const [presetsRaw, favsRaw, settingsRaw, cubeListRaw] = await Promise.all([
          env.STUDIO_KV.get("presets"),
          env.STUDIO_KV.get("favs"),
          env.STUDIO_KV.get("settings"),
          env.STUDIO_KV.get("cube_index"),
        ]);
        const cubeNames = cubeListRaw ? JSON.parse(cubeListRaw) : [];
        const cubes = [];
        for (const fname of cubeNames) {
          const text = await env.STUDIO_KV.get("cube:" + fname);
          if (text) cubes.push({ filename: fname, text });
        }
        return jsonResp({
          ok: true,
          presets: presetsRaw ? JSON.parse(presetsRaw) : null,
          favs: favsRaw ? JSON.parse(favsRaw) : null,
          settings: settingsRaw ? JSON.parse(settingsRaw) : null,
          cubes,
        });
      }

      if (path === "/api/sync/state" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const ops = [];
        if (Array.isArray(body.presets)) ops.push(env.STUDIO_KV.put("presets", JSON.stringify(body.presets)));
        if (Array.isArray(body.favs)) ops.push(env.STUDIO_KV.put("favs", JSON.stringify(body.favs)));
        if (body.settings && typeof body.settings === "object") {
          ops.push(env.STUDIO_KV.put("settings", JSON.stringify(body.settings)));
        }
        await Promise.all(ops);
        return jsonResp({ ok: true });
      }

      if (path === "/api/sync/cube" && request.method === "POST") {
        const rawName = url.searchParams.get("name") || "custom.cube";
        const safeName = rawName.replace(/[^a-zA-Z0-9._\-\s()]/g, "_").slice(0, 80);
        const text = await request.text();
        if (!text.includes("LUT_3D_SIZE")) {
          return jsonResp({ ok: false, error: "Invalid .cube" }, 400);
        }
        await env.STUDIO_KV.put("cube:" + safeName, text);
        const existingRaw = await env.STUDIO_KV.get("cube_index");
        const list = existingRaw ? JSON.parse(existingRaw) : [];
        if (!list.includes(safeName)) {
          list.push(safeName);
          await env.STUDIO_KV.put("cube_index", JSON.stringify(list));
        }
        return jsonResp({ ok: true, filename: safeName });
      }

      if (path === "/api/sync/cube" && request.method === "DELETE") {
        const name = url.searchParams.get("name") || "";
        await env.STUDIO_KV.delete("cube:" + name);
        const existingRaw = await env.STUDIO_KV.get("cube_index");
        const list = (existingRaw ? JSON.parse(existingRaw) : []).filter((n) => n !== name);
        await env.STUDIO_KV.put("cube_index", JSON.stringify(list));
        return jsonResp({ ok: true });
      }
    }

    // Serve static files from ./static
    return env.ASSETS.fetch(request);
  },
};
