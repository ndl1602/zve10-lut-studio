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
  "Access-Control-Allow-Headers": "Content-Type, X-Filename",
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

    // --- 2. REAL CLOUD AI: ENVIRONMENT-MATCHED PHOTO COLORIST ---
    if (path === "/api/ai/grade" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const prompt = String(body.prompt || "").trim().slice(0, 400);
      const envInfo = body.env || {};
      const lutCatalog = Array.isArray(body.lutCatalog) ? body.lutCatalog.slice(0, 45) : [];

      const sys = `You are a world-class Adobe Lightroom & Sony ZV-E10 Colorist.
Analyze the photo's measured shooting environment AND the user's desired style prompt, then return ONLY a single valid JSON object with balanced, realistic, environment-matched color grading settings (never overexpose or destroy skin tones):
{
  "lut": "exact lut id from the provided lutCatalog or 'none'",
  "lutIntensity": integer 0..100,
  "exposure": number -0.8..0.8,
  "contrast": integer -20..35,
  "highlights": integer -55..25,
  "shadows": integer -20..50,
  "whites": integer -20..30,
  "blacks": integer -30..20,
  "temp": integer -30..30,
  "tint": integer -20..20,
  "vibrance": integer -15..35,
  "saturation": integer -25..20,
  "dehaze": integer -10..30,
  "clarity": integer -15..35,
  "sharpen": integer 0..50,
  "denoise": integer 0..60,
  "fade": integer 0..35,
  "mist": integer 0..40,
  "halation": integer 0..35,
  "ortonGlow": integer 0..35,
  "grain": integer 0..30,
  "vignette": integer -15..35,
  "sonySkinFix": boolean,
  "skinBright": integer 0..35,
  "skinRosy": integer 0..30,
  "skinSmooth": integer 0..40,
  "faceLight": integer 0..35,
  "skyExp": integer -45..15,
  "calRedHue": integer -25..25,
  "calBlueSat": integer -25..35,
  "splitShadowHue": integer 0..360,
  "splitShadowAmt": integer 0..30,
  "splitHighHue": integer 0..360,
  "splitHighAmt": integer 0..30,
  "reason": "1-2 concise Vietnamese sentences explaining how the grade matches this photo's real environment and the user's prompt."
}
Important: If isPortrait is false, keep skinBright/skinRosy/skinSmooth/faceLight at 0. If topSkyRatio < 0.15, keep skyExp at 0.`;

      const userMsg = `User style request: "${prompt || "Chỉnh đẹp tự nhiên khớp môi trường ánh sáng thực tế của ảnh"}"
Photo measured environment: ${JSON.stringify(envInfo)}
Candidate LUTs: ${JSON.stringify(lutCatalog)}`;

      const llm = await runWorkersLLM(env, sys, userMsg, 650);
      if (llm && llm.parsed) {
        return jsonResp({ ok: true, aiPowered: true, model: llm.model, grade: llm.parsed });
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
